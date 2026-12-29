// Cloudflare Pages Function: /api/page?u=https://...  Fetches an article for the app, because a web page may not read other sites.
// It answers only this site, only web pages, feeds and PDFs, and keeps no log of what was read.
const MOST = 20e6;
function limit(body) {
  if (!body) return null;
  const reader = body.getReader();
  let seen = 0;
  return new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) { controller.close(); return; }
        seen += value.byteLength;
        if (seen > MOST) {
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

export async function onRequestGet({ request }) {
  const from = request.headers.get('Sec-Fetch-Site');
  if (from && from !== 'same-origin') return new Response('This service is for Aangan only', { status: 403 });
  let url;
  try { url = new URL(new URL(request.url).searchParams.get('u')); } catch { return new Response('Bad address', { status: 400 }); }
  if (!/^https?:$/.test(url.protocol) || url.port || /^(localhost|\d+\.\d+\.\d+\.\d+|\[.*\])$/.test(url.hostname) || !url.hostname.includes('.')) return new Response('Bad address', { status: 400 });
  let r;
  try { r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AanganReader/1.0)', Accept: 'text/html,application/pdf,application/rss+xml,application/xml', 'Accept-Language': 'ne,en;q=0.8' }, signal: AbortSignal.timeout(12000) }); } catch { return new Response('No answer', { status: 502 }); }
  const type = r.headers.get('Content-Type') || '';
  if (!r.ok || !/text\/html|application\/xhtml|application\/pdf|text\/plain|text\/xml|application\/(rss\+)?xml/.test(type)) { r.body?.cancel().catch(() => {}); return new Response('Not an article', { status: 502 }); }
  if (+r.headers.get('Content-Length') > MOST) { r.body?.cancel().catch(() => {}); return new Response('Too large', { status: 502 }); }
  // Sent as an attachment under a closed policy: the page's own scripts can never run on this site
  return new Response(limit(r.body), { headers: { 'Content-Type': type, 'Content-Disposition': 'attachment', 'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } });
}
