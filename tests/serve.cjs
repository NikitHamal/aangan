// Serves web/ as Cloudflare Pages does, with the article function: node tests/serve.cjs [port]
const http = require('http'), fs = require('fs'), path = require('path'), { Readable } = require('stream');
const web = path.join(__dirname, '..', 'web'), page = import(path.join(__dirname, '..', 'functions/api/page.js'));
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json', wasm: 'application/wasm', woff2: 'font/woff2', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml' };
const port = +process.argv[2] || 8000;

http.createServer(async (q, r) => {
  const url = new URL(q.url, 'http://x');
  if (url.pathname === '/api/page') {
    const out = await (await page).onRequestGet({ request: new Request(`http://${q.headers.host}${q.url}`, { headers: q.headers }) });
    r.writeHead(out.status, Object.fromEntries(out.headers));
    if (!out.body) return r.end();
    const stream = Readable.fromWeb(out.body);
    stream.on('error', () => r.destroy());
    return stream.pipe(r);
  }
  let file = path.join(web, path.normalize(decodeURIComponent(url.pathname)));
  if (!file.startsWith(web)) file = web;
  try {
    if (fs.statSync(file).isDirectory()) {
      if (!url.pathname.endsWith('/')) return r.writeHead(302, { Location: url.pathname + '/' }).end();
      file = path.join(file, 'index.html');
    }
    const size = fs.statSync(file).size, kind = path.extname(file).slice(1);
    if (path.basename(file).startsWith('_')) throw new Error('not served');
    // The last two let the translator use every core
    r.writeHead(200, { 'Content-Type': TYPES[kind] || 'application/octet-stream', 'Content-Length': size, 'Cache-Control': 'no-cache', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' });
    fs.createReadStream(file).pipe(r);
  } catch { r.writeHead(404).end(); }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
