// Keeps the app's own files so that it opens without a network. Tool runtimes are saved when each tool is downloaded.
importScripts('js/runtimes.js');
const SHELL = 'shell-27';
const RUNTIMES = globalThis.TOOL_RUNTIME_CACHE;
const PAGES = /^(css\/(front|models)\.css|js\/(front|front-ne|front-theme|models|models-ne|reel|site)\.js)$/;  // the front page and the demo page: never older than their HTML
const RUNTIME_FILES = new Set(Object.values(globalThis.TOOL_RUNTIMES).flat());
const FILES = ['app/', 'app.webmanifest', 'css/fonts.css', 'css/tokens.css', 'css/app.css', 'css/look.css', 'ink/worker.js', 'data/strings.json', 'data/icons.json', 'data/site.json', 'data/sample.json', 'data/samples.json', 'art/sample.jpg', 'engine/shared/linguistic-rules.v1.json',
  'engine/pdf/pdf.min.mjs', 'engine/pdf/pdf.worker.min.mjs',
  ...['app', 'avatar-view', 'board', 'board-view', 'bring', 'call-sound', 'dict', 'doc-acts', 'dock', 'docs', 'found', 'hands', 'jobs', 'look', 'menu', 'net', 'runtimes', 'samples', 'scan', 'sound', 'state', 'teacher', 'theme', 'tool-card', 'tools', 'translate', 'ui', 'word-card', 'words', 'writing'].map(n => `js/${n}.js`),
  ...['call', 'chat', 'page', 'pages', 'scan', 'settings', 'start', 'teacher', 'words', 'write'].map(n => `js/screens/${n}.js`),
  ...['page', 'phrase', 'article', 'online', 'meaning', 'teacher', 'board', 'how', 'draw', 'chalk', 'hand', 'pictures', 'rough', 'dagre', 'freehand', 'avatar'].map(n => `engine/shared/${n}.js`),
  ...['press', 'parts', 'flora', 'plate-steps', 'plate-tools', 'plate-app'].map(n => `ink/${n}.js`),
  ...['b-scan', 'b-file', 'b-link', 'b-write', 'c-water', 'c-place', 'c-parts', 'growing-en', 'growing-ne', 't-dict'].flatMap(n => ['light', 'dark'].map(m => `art/plates/${n}-s-${m}.webp`)),
  ...['light', 'regular', 'medium', 'hand'].flatMap(w => ['nagari', 'latin'].map(s => `fonts/aangan-${w}-${s}.woff2`))];

self.addEventListener('install', e => e.waitUntil((async () => {
  const shell = await caches.open(SHELL);
  await Promise.all(FILES.map(f => shell.add(new Request(f, { cache: 'reload' }))));
  self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const names = await caches.keys();
  let bumped = false;
  for (const name of names) if (name.startsWith('shell-') && name !== SHELL) { bumped = true; await caches.delete(name); }
  const oldRuntimes = names.filter(n => n.startsWith('tools-runtime-') && n !== RUNTIMES);
  if (bumped || oldRuntimes.length) {
    const urls = new Set();
    for (const name of [RUNTIMES, ...oldRuntimes]) {
      if (!names.includes(name)) continue;
      const cache = await caches.open(name);
      for (const req of await cache.keys()) urls.add(req.url);
    }
    if (urls.size) {
      const runtime = await caches.open(RUNTIMES);
      await Promise.all([...urls].map(async url => {
        try { const r = await fetch(new Request(url, { cache: 'reload' })); if (r.ok) await runtime.put(url, r); } catch {}
      }));
    }
    for (const name of oldRuntimes) await caches.delete(name);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url), root = new URL('./', self.location).href;
  if (e.request.method !== 'GET' || !url.href.startsWith(root)) return;
  const path = url.href.slice(root.length).split(/[?#]/)[0];
  if (/^(models|downloads|api|film)\b/.test(path)) return;
  const isRuntime = RUNTIME_FILES.has(path);
  e.respondWith((async () => {
    const shell = await caches.open(SHELL);
    const runtime = isRuntime ? await caches.open(RUNTIMES) : null;
    const saved = (runtime && await runtime.match(e.request, { ignoreSearch: true })) || await shell.match(e.request, { ignoreSearch: true });
    if (saved && /^(fonts|art)\//.test(path)) return saved;  // these change only with a new SHELL
    const fresh = fetch(e.request).then(r => { if (r.ok && r.type === 'basic') (isRuntime ? runtime : shell).put(e.request, r.clone()); return r; });
    if (e.request.mode === 'navigate' || PAGES.test(path)) return Promise.race([fresh, new Promise((_, no) => setTimeout(no, 2500))]).catch(() => saved || fresh);
    if (saved) { fresh.catch(() => {}); return saved; }
    return fresh;
  })());
});
