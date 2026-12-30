// Keeps the app's own files so that it opens without a network. Pages and tools are saved by the app itself, not here.
const SHELL = 'shell-10';
const FILES = ['app/', 'app.webmanifest', 'css/fonts.css', 'css/tokens.css', 'css/app.css', 'data/strings.json', 'data/icons.json', 'data/site.json', 'data/sample.json', 'data/samples.json', 'art/sample.jpg', 'engine/shared/linguistic-rules.v1.json',
  ...['app', 'avatar-view', 'board', 'board-view', 'bring', 'call-sound', 'dict', 'dock', 'docs', 'found', 'hands', 'jobs', 'net', 'samples', 'scan', 'sound', 'state', 'teacher', 'theme', 'tool-card', 'tools', 'translate', 'ui', 'word-card', 'words', 'writing'].map(n => `js/${n}.js`),
  ...['call', 'page', 'pages', 'scan', 'settings', 'start', 'teacher', 'words', 'write'].map(n => `js/screens/${n}.js`),
  ...['page', 'phrase', 'article', 'online', 'meaning', 'teacher', 'board', 'how', 'draw', 'chalk', 'hand', 'pictures', 'rough', 'dagre', 'freehand', 'avatar'].map(n => `engine/shared/${n}.js`),
  ...['light', 'regular', 'medium', 'hand'].flatMap(w => ['nagari', 'latin'].map(s => `fonts/aangan-${w}-${s}.woff2`))];

self.addEventListener('install', e => e.waitUntil((async () => {
  const shell = await caches.open(SHELL);
  await Promise.all(FILES.map(f => shell.add(new Request(f, { cache: 'reload' }))));
  self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('shell-') && name !== SHELL) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url), root = new URL('./', self.location).href;
  if (e.request.method !== 'GET' || !url.href.startsWith(root)) return;
  const path = url.href.slice(root.length).split(/[?#]/)[0];
  if (/^(models|downloads|api)\b/.test(path)) return;
  e.respondWith((async () => {
    const shell = await caches.open(SHELL), saved = await shell.match(e.request, { ignoreSearch: true });
    if (saved && /^(fonts|art)\//.test(path)) return saved;  // these change only with a new SHELL
    const fresh = fetch(e.request).then(r => { if (r.ok && r.type === 'basic') shell.put(e.request, r.clone()); return r; });
    if (e.request.mode === 'navigate') return Promise.race([fresh, new Promise((_, no) => setTimeout(no, 2500))]).catch(() => saved || fresh);
    if (saved) { fresh.catch(() => {}); return saved; }
    return fresh;
  })());
});
