// The article function on Cloudflare fetches only real web pages, and only for this site: node tests/page.mjs
import assert from 'node:assert';
import { onRequestGet } from '../functions/api/page.js';

const ask = (u, headers) => onRequestGet({ request: new Request('https://aangan.example/api/page?u=' + encodeURIComponent(u), { headers }) });
for (const bad of ['', 'file:///etc/passwd', 'http://127.0.0.1/', 'http://localhost/', 'http://192.168.1.1/', 'http://10.0.0.1/', 'http://[::1]/', 'https://example.com:8443/']) assert.equal((await ask(bad)).status, 400, bad);
assert.equal((await ask('https://example.com/', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);

const MOST = 20e6;
const realFetch = globalThis.fetch;
const chunkedBody = (total, chunkSize = 1e6) => {
  let sent = 0, cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      if (sent >= total) { controller.close(); return; }
      const n = Math.min(chunkSize, total - sent);
      sent += n;
      controller.enqueue(new Uint8Array(n));
    },
    cancel() { cancelled = true; },
  });
  return { body, isCancelled: () => cancelled };
};

try {
  // Declared Content-Length > MOST is rejected immediately with 502 and upstream body is cancelled
  {
    const { body, isCancelled } = chunkedBody(1024);
    globalThis.fetch = async () => new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': String(MOST + 1) },
    });
    const res = await ask('https://example.com/too-large', { 'Sec-Fetch-Site': 'same-origin' });
    assert.equal(res.status, 502);
    assert.equal(isCancelled(), true, 'declared oversized upstream body should be cancelled');
  }

  // Chunked response without Content-Length exceeding MOST aborts before delivering > MOST bytes
  {
    const { body, isCancelled } = chunkedBody(25e6, 1e6);
    globalThis.fetch = async () => new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
    const res = await ask('https://example.com/chunked', { 'Sec-Fetch-Site': 'same-origin' });
    assert.equal(res.status, 200);
    const reader = res.body.getReader();
    let received = 0, failed = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
      }
    } catch { failed = true; }
    assert.equal(failed, true, 'oversized chunked stream should error');
    assert.ok(received <= MOST, `received ${received} bytes, expected <= ${MOST}`);
    assert.equal(isCancelled(), true, 'oversized chunked upstream body should be cancelled');
  }

  // Forged small Content-Length with oversized actual body still aborts at MOST
  {
    const { body, isCancelled } = chunkedBody(25e6, 1e6);
    globalThis.fetch = async () => new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': '100' },
    });
    const res = await ask('https://example.com/forged', { 'Sec-Fetch-Site': 'same-origin' });
    assert.equal(res.status, 200);
    const reader = res.body.getReader();
    let received = 0, failed = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
      }
    } catch { failed = true; }
    assert.equal(failed, true, 'forged Content-Length oversized stream should error');
    assert.ok(received <= MOST, `received ${received} bytes, expected <= ${MOST}`);
    assert.equal(isCancelled(), true, 'forged Content-Length upstream body should be cancelled');
  }

  // Response at exact MOST boundary streams completely with expected security headers
  {
    const { body } = chunkedBody(MOST, 1e6);
    globalThis.fetch = async () => new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    const res = await ask('https://example.com/exact', { 'Sec-Fetch-Site': 'same-origin' });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Content-Disposition'), 'attachment');
    assert.equal(res.headers.get('Content-Security-Policy'), "default-src 'none'; sandbox");
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    const reader = res.body.getReader();
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
    }
    assert.equal(received, MOST);
  }

  // Null body returns empty 200 response safely
  {
    globalThis.fetch = async () => new Response(null, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
    const res = await ask('https://example.com/empty', { 'Sec-Fetch-Site': 'same-origin' });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '');
  }
} finally {
  globalThis.fetch = realFetch;
}

console.log('ok page');
