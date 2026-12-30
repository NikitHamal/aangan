// Cloudflare Pages Function: /api/page?u=https://...  Fetches an article for the app, because a web page may not read other sites.
// It answers only this site, only web pages, feeds and PDFs, and keeps no log of what was read.
const MOST = 20e6;
const MAX_REDIRECTS = 5;
const FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; AanganReader/1.0)',
  Accept: 'text/html,application/pdf,application/rss+xml,application/xml',
  'Accept-Language': 'ne,en;q=0.8',
};

let dnsLookupPromise;
function getDefaultLookup() {
  if (dnsLookupPromise !== undefined) return dnsLookupPromise;
  if (typeof process === 'undefined' || !process.versions?.node) {
    dnsLookupPromise = Promise.resolve(null);
    return dnsLookupPromise;
  }
  const mod = 'node:' + 'dns/promises';
  dnsLookupPromise = import(mod).then(m => m.lookup, () => null);
  return dnsLookupPromise;
}

function sameOriginHeader(value, expectedOrigin) {
  if (!value || !expectedOrigin || expectedOrigin === 'null') return false;
  try { return new URL(value).origin === expectedOrigin; } catch { return false; }
}

function isSameOriginRequest(request, reqUrl) {
  const sfs = request.headers.get('Sec-Fetch-Site');
  if (sfs !== null) return sfs === 'same-origin';
  const origin = request.headers.get('Origin');
  if (origin !== null) return sameOriginHeader(origin, reqUrl.origin);
  const referer = request.headers.get('Referer');
  if (referer !== null) return sameOriginHeader(referer, reqUrl.origin);
  return false;
}

function parseIpv4(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const out = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    out.push(n);
  }
  return out;
}

function isBlockedIpv4Bytes(a, b, c) {
  if (a === 0) return true;                          // 0.0.0.0/8 unspecified
  if (a === 10) return true;                         // 10.0.0.0/8 private
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 shared/CGNAT
  if (a === 127) return true;                        // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true;           // 169.254.0.0/16 link-local & metadata
  if (a === 172 && b >= 16 && b <= 31) return true;  // 172.16.0.0/12 private
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24, TEST-NET-1
  if (a === 192 && b === 168) return true;           // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true;  // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true;   // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true;                         // multicast, reserved, broadcast
  return false;
}

function parseIpv6(raw) {
  const ip = raw.split('%')[0].toLowerCase();
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const parseSide = (side) => {
    if (!side) return [];
    const tokens = side.split(':');
    const nums = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.includes('.')) {
        if (i !== tokens.length - 1) return null;
        const v4 = parseIpv4(t);
        if (!v4) return null;
        nums.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(t)) return null;
        nums.push(parseInt(t, 16));
      }
    }
    return nums;
  };
  const left = parseSide(halves[0]);
  const right = halves.length === 2 ? parseSide(halves[1]) : [];
  if (!left || !right) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array(missing).fill(0), ...right];
}

function isBlockedIpv6(ip) {
  const g = parseIpv6(ip);
  if (!g) return true;
  const allZeroPrefix = (n) => g.slice(0, n).every(x => x === 0);
  if (allZeroPrefix(6)) {
    // ::/128, ::1/128, and deprecated ::/96 IPv4-compatible
    if (g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
    return isBlockedIpv4Bytes(g[6] >> 8, g[6] & 0xff, g[7] >> 8);
  }
  if (allZeroPrefix(5) && g[5] === 0xffff) {
    // ::ffff:0:0/96 IPv4-mapped IPv6
    return isBlockedIpv4Bytes(g[6] >> 8, g[6] & 0xff, g[7] >> 8);
  }
  if (allZeroPrefix(4) && g[4] === 0xffff && g[5] === 0) {
    // ::ffff:0:0:0/96 IPv4-translated
    return isBlockedIpv4Bytes(g[6] >> 8, g[6] & 0xff, g[7] >> 8);
  }
  if (g[0] === 0x0064 && g[1] === 0xff9b) return true; // 64:ff9b::/96 & 64:ff9b:1::/48 NAT64
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // 100::/64 discard
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // 2001:db8::/32 documentation
  if (g[0] === 0x2002) {
    // 2002::/16 6to4
    return isBlockedIpv4Bytes(g[1] >> 8, g[1] & 0xff, g[2] >> 8);
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

export function isBlockedIp(ip) {
  if (typeof ip !== 'string' || !ip) return true;
  if (ip.includes(':')) return isBlockedIpv6(ip);
  const v4 = parseIpv4(ip);
  return v4 ? isBlockedIpv4Bytes(v4[0], v4[1], v4[2]) : true;
}

function isIpLiteral(host) {
  if (host.includes(':') || host.startsWith('[') || host.endsWith(']')) return true;
  const parts = host.split('.');
  return parts.every(p => /^(?:\d+|0x[0-9a-f]+)$/i.test(p));
}

export function isValidPublicUrl(url) {
  if (!(url instanceof URL)) return false;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.port || url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host || !host.includes('.') || host.startsWith('.') || host.includes('..')) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (isIpLiteral(host)) return false;
  return true;
}

async function validateTarget(url, lookup) {
  if (!isValidPublicUrl(url)) return { ok: false, status: 400, message: 'Bad address' };
  const resolve = lookup ?? await getDefaultLookup();
  if (resolve) {
    const host = url.hostname.toLowerCase().replace(/\.+$/, '');
    let addrs;
    try { addrs = await resolve(host, { all: true, verbatim: true }); } catch { return { ok: false, status: 502, message: 'No answer' }; }
    const list = Array.isArray(addrs) ? addrs : (addrs ? [addrs] : []);
    if (!list.length) return { ok: false, status: 502, message: 'No answer' };
    if (list.some(a => isBlockedIp(typeof a === 'string' ? a : a?.address))) {
      return { ok: false, status: 400, message: 'Bad address' };
    }
  }
  return { ok: true };
}

function limitBody(body, max) {
  if (!body) return null;
  const reader = body.getReader();
  let total = 0;
  return new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) { controller.close(); return; }
        total += value.byteLength;
        if (total > max) {
          await reader.cancel().catch(() => {});
          controller.error(new Error('Too large'));
          return;
        }
        controller.enqueue(value);
      } catch (err) {
        controller.error(err);
      }
    },
    cancel(reason) {
      return reader.cancel(reason).catch(() => {});
    },
  });
}

export async function onRequestGet({ request, fetch: fetcher = fetch, lookup }) {
  const reqUrl = new URL(request.url);
  if (!isSameOriginRequest(request, reqUrl)) return new Response('This service is for Aangan only', { status: 403 });
  let url;
  try { url = new URL(reqUrl.searchParams.get('u')); } catch { return new Response('Bad address', { status: 400 }); }
  const initialCheck = await validateTarget(url, lookup);
  if (!initialCheck.ok) return new Response(initialCheck.message, { status: initialCheck.status });

  const signal = AbortSignal.timeout(12000);
  let r;
  for (let hops = 0; ; hops++) {
    try { r = await fetcher(url, { headers: FETCH_HEADERS, redirect: 'manual', signal }); } catch { return new Response('No answer', { status: 502 }); }
    if (r.status >= 300 && r.status < 400) {
      r.body?.cancel?.().catch(() => {});
      const loc = r.headers.get('Location');
      if (!loc) return new Response('Not an article', { status: 502 });
      if (hops >= MAX_REDIRECTS) return new Response('Too many redirects', { status: 502 });
      let next;
      try { next = new URL(loc, url); } catch { return new Response('Bad address', { status: 400 }); }
      const hopCheck = await validateTarget(next, lookup);
      if (!hopCheck.ok) return new Response(hopCheck.message, { status: hopCheck.status });
      url = next;
      continue;
    }
    break;
  }

  const type = r.headers.get('Content-Type') || '';
  if (!r.ok || !/text\/html|application\/xhtml|application\/pdf|text\/plain|text\/xml|application\/(rss\+)?xml/.test(type)) {
    r.body?.cancel?.().catch(() => {});
    return new Response('Not an article', { status: 502 });
  }
  if (+r.headers.get('Content-Length') > MOST) {
    r.body?.cancel?.().catch(() => {});
    return new Response('Too large', { status: 502 });
  }
  // Sent as an attachment under a closed policy: the page's own scripts can never run on this site
  return new Response(limitBody(r.body, MOST), {
    headers: {
      'Content-Type': type,
      'Content-Disposition': 'attachment',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}
