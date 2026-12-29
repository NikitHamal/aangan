// The article function on Cloudflare fetches only real web pages, and only for this site: node tests/page.mjs
import assert from 'node:assert';
import { onRequestGet, isBlockedIp, isValidPublicUrl } from '../functions/api/page.js';

const SAME_ORIGIN = { 'Sec-Fetch-Site': 'same-origin' };
const PUBLIC_DNS = async () => [{ address: '93.184.216.34', family: 4 }];
const ask = (u, headers = SAME_ORIGIN, extra = {}) =>
  onRequestGet({
    request: new Request('https://aangan.example/api/page?u=' + encodeURIComponent(u), { headers }),
    ...extra,
  });

// 1. Origin / Fetch Metadata checks (fail closed)
assert.equal((await onRequestGet({
  request: new Request('https://aangan.example/api/page?u=' + encodeURIComponent('https://example.com/')),
  fetch: async () => { throw new Error('should not fetch'); },
})).status, 403, 'omitted headers');
for (const headers of [
  {},
  { 'Sec-Fetch-Site': 'cross-site' },
  { 'Sec-Fetch-Site': 'same-site' },
  { 'Sec-Fetch-Site': 'none' },
  { 'Sec-Fetch-Site': '' },
  { Origin: 'https://evil.example' },
  { Origin: 'null' },
  { Referer: 'https://evil.example/page' },
  { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://aangan.example' },
  { Origin: 'https://evil.example', Referer: 'https://aangan.example/page' },
]) {
  assert.equal((await ask('https://example.com/', headers, {
    fetch: async () => { throw new Error('should not fetch'); },
  })).status, 403, JSON.stringify(headers));
}

// Fallback Origin / Referer when Sec-Fetch-Site is absent (older browsers / plain HTTP)
assert.equal((await ask('http://localhost/', { Origin: 'https://aangan.example' })).status, 400);
assert.equal((await ask('http://localhost/', { Referer: 'https://aangan.example/app/' })).status, 400);

// 2. Syntactic URL validation
const badUrls = [
  '',
  'file:///etc/passwd',
  'ftp://example.com/file',
  'javascript:alert(1)',
  'http://127.0.0.1/',
  'http://127.0.0.1./',
  'http://127.0.0.1../',
  'http://localhost/',
  'http://localhost./',
  'http://LOCALHOST./',
  'http://sub.localhost/',
  'http://sub.localhost./',
  'http://printer.local/',
  'http://metadata.internal/',
  'http://intranet/',
  'http://192.168.1.1/',
  'http://10.0.0.1/',
  'http://[::1]/',
  'http://[::ffff:127.0.0.1]/',
  'http://2130706433/',
  'http://0x7f000001/',
  'http://0177.0.0.1/',
  'http://0x7f.0.0.1/',
  'https://example.com:8443/',
  'https://user:pass@example.com/',
  'https://user@example.com/',
  'https://:pass@example.com/',
];
for (const bad of badUrls) {
  assert.equal((await ask(bad)).status, 400, bad);
}
assert.equal(isValidPublicUrl(new URL('https://example.com/article')), true);
assert.equal(isValidPublicUrl(new URL('https://example.com:443/article')), true);

// 3. Resolved IP range checks (Node DNS resolution)
for (const ip of [
  '0.0.0.0',
  '10.0.0.5',
  '100.64.0.1',
  '127.0.0.1',
  '169.254.169.254',
  '172.16.0.1',
  '192.168.1.10',
  '224.0.0.1',
  '255.255.255.255',
  '::',
  '::1',
  '::ffff:127.0.0.1',
  '::ffff:169.254.169.254',
  'fc00::1',
  'fd12:3456::1',
  'fe80::1',
  'ff02::1',
]) {
  assert.equal(isBlockedIp(ip), true, ip);
  const res = await ask('https://rebind.example/page', SAME_ORIGIN, {
    lookup: async () => [{ address: ip, family: ip.includes(':') ? 6 : 4 }],
    fetch: async () => { throw new Error('should not fetch blocked IP'); },
  });
  assert.equal(res.status, 400, `DNS resolved to ${ip}`);
}
assert.equal(isBlockedIp('93.184.216.34'), false);
assert.equal(isBlockedIp('2606:2800:220:1:248:1893:25c8:1946'), false);

// Mixed DNS records (public + private) must still be blocked
{
  const res = await ask('https://mixed.example/page', SAME_ORIGIN, {
    lookup: async () => [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }],
    fetch: async () => { throw new Error('should not fetch mixed IP'); },
  });
  assert.equal(res.status, 400);
}

// 4. Manual redirect handling with per-hop validation
// 302 redirect to loopback -> blocked (400)
{
  const calls = [];
  const res = await ask('https://public.example/start', SAME_ORIGIN, {
    lookup: PUBLIC_DNS,
    fetch: async (url, init) => {
      assert.equal(init.redirect, 'manual');
      calls.push(url.href);
      return new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/admin' } });
    },
  });
  assert.equal(res.status, 400);
  assert.deepEqual(calls, ['https://public.example/start']);
}

// 302 redirect to non-standard port -> blocked (400)
{
  const calls = [];
  const res = await ask('https://public.example/start', SAME_ORIGIN, {
    lookup: PUBLIC_DNS,
    fetch: async (url, init) => {
      assert.equal(init.redirect, 'manual');
      calls.push(url.href);
      return new Response(null, { status: 302, headers: { Location: 'https://public.example:8443/secret' } });
    },
  });
  assert.equal(res.status, 400);
  assert.deepEqual(calls, ['https://public.example/start']);
}

// 302 redirect to hostname resolving to private IP -> blocked (400)
{
  const res = await ask('https://public.example/start', SAME_ORIGIN, {
    lookup: async (host) => [{ address: host === 'private.example' ? '10.0.0.1' : '93.184.216.34', family: 4 }],
    fetch: async () => new Response(null, { status: 302, headers: { Location: 'https://private.example/internal' } }),
  });
  assert.equal(res.status, 400);
}

// Public-to-public 301/302 redirect chain (including relative Location) succeeds
{
  const seen = [];
  const res = await ask('http://public.example/old', SAME_ORIGIN, {
    lookup: PUBLIC_DNS,
    fetch: async (url, init) => {
      assert.equal(init.redirect, 'manual');
      seen.push(url.href);
      if (url.href === 'http://public.example/old') return new Response(null, { status: 301, headers: { Location: 'https://public.example/mid' } });
      if (url.href === 'https://public.example/mid') return new Response(null, { status: 302, headers: { Location: '/final' } });
      return new Response('<article>Hello Aangan</article>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    },
  });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '<article>Hello Aangan</article>');
  assert.equal(res.headers.get('Content-Disposition'), 'attachment');
  assert.equal(res.headers.get('Content-Security-Policy'), "default-src 'none'; sandbox");
  assert.deepEqual(seen, ['http://public.example/old', 'https://public.example/mid', 'https://public.example/final']);
}

// Exceeding redirect hop limit -> 502
{
  let count = 0;
  const res = await ask('https://public.example/hop/0', SAME_ORIGIN, {
    lookup: PUBLIC_DNS,
    fetch: async () => {
      count++;
      return new Response(null, { status: 302, headers: { Location: `https://public.example/hop/${count}` } });
    },
  });
  assert.equal(res.status, 502);
  assert.equal(count, 6); // initial request + 5 followed redirects, 6th redirect rejected
}

// 5. Response size cap (Content-Length and chunked streaming without Content-Length)
{
  const res = await ask('https://public.example/big-cl', SAME_ORIGIN, {
    lookup: PUBLIC_DNS,
    fetch: async () => new Response('x', { status: 200, headers: { 'Content-Type': 'text/html', 'Content-Length': String(20e6 + 1) } }),
  });
  assert.equal(res.status, 502);
}

{
  const chunk = new Uint8Array(1024 * 1024); // 1 MiB reused
  let emitted = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (emitted < 25) {
        emitted++;
        controller.enqueue(chunk);
      } else {
        controller.close();
      }
    },
  });
  const res = await ask('https://public.example/big-chunked', SAME_ORIGIN, {
    lookup: PUBLIC_DNS,
    fetch: async () => new Response(stream, { status: 200, headers: { 'Content-Type': 'text/html' } }),
  });
  assert.equal(res.status, 200);
  const reader = res.body.getReader();
  let received = 0;
  await assert.rejects(async () => {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
    }
  }, /Too large/);
  assert(received <= 20e6, `received ${received} bytes (> 20 MB)`);
  assert(emitted < 25, `stopped reading early after ${emitted} chunks`);
}

console.log('ok page');
