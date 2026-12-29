// Keeps the app's own files so that it opens without a network. Books and tools are saved by the app itself, not here.
const SHELL = 'shell-1';
const FILES = ['app/', 'app.webmanifest', 'css/fonts.css', 'css/tokens.css', 'css/app.css', 'data/strings.json', 'data/icons.json', 'data/demo.json', 'art/frieze.json',
  ...['app', 'books', 'frieze', 'lesson', 'net', 'pair', 'sound', 'state', 'tool-card', 'tools', 'ui', 'zip'].map(n => `js/${n}.js`),
  ...['library', 'practice', 'reader', 'settings', 'start', 'studio'].map(n => `js/screens/${n}.js`),
  ...['light', 'regular', 'medium'].flatMap(w => ["nagari", "latin"].map(s => `fonts/aangan-${w}-${s}.woff2`))];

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
  if (/^(content\/books|models|downloads|api|studio|admin)\b/.test(path) || path === 'content/catalog.json') return;
  e.respondWith((async () => {
    const shell = await caches.open(SHELL), saved = await shell.match(e.request, { ignoreSearch: true });
    if (saved && /^(content|fonts|art|engine)\//.test(path)) return saved;  // these change only with a new SHELL
    const fresh = fetch(e.request).then(r => { if (r.ok && r.type === 'basic') shell.put(e.request, r.clone()); return r; });
    if (e.request.mode === 'navigate') return Promise.race([fresh, new Promise((_, no) => setTimeout(no, 2500))]).catch(() => saved || fresh);
    if (saved) { fresh.catch(() => {}); return saved; }
    return fresh;
  })());
});
