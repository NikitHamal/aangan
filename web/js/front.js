// The front page. The lesson is read aloud and its picture wakes up with the words. The voice is Sakhiya's, made with the app's own
// engine and kept in art/lesson-*.mp3, so that it speaks at once and also without a network. The page opens in English.
import { calm, el } from './ui.js';
import { copy, listen } from './menu.js';
import { state } from './state.js';
import { avatar } from './avatar-view.js';
import { en, means, ne } from './front-ne.js';

const page = document.documentElement, $ = id => document.getElementById(id), all = (q, n = document) => [...n.querySelectorAll(q)];
const at = p => new URL('../' + p, import.meta.url), json = async p => (await fetch(at(p))).json();
const wait = ms => new Promise(r => setTimeout(r, ms)), clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
const still = matchMedia('(prefers-reduced-motion: reduce)'), retell = [];

// ---- English and Nepali. One of them at a time, the lesson and the pictures included.
const marked = all('[data-t]'), labelled = all('[data-t-label]');
for (const n of marked) en[n.dataset.t] ??= n.textContent;
for (const n of labelled) en[n.dataset.tLabel] ??= n.getAttribute('aria-label');
let lang = page.lang === 'ne' ? 'ne' : 'en';
const digits = s => (lang === 'ne' ? String(s).replace(/\d/g, d => '०१२३४५६७८९'[d]) : String(s));
const t = (key, n) => ((lang === 'ne' && ne[key]) || en[key] || key).replace('{n}', digits(n ?? ''));
const plates = () => { for (const c of all('canvas[data-plate]')) c.dataset.plate = c.dataset.plate.replace(/:(en|ne)\b/, ':' + lang); const tall = page.dataset.shape === 'tall' ? ':tall' : ''; lesson.dataset.plate = `lesson:${lang}${tall}`; yard.dataset.plate = 'yard' + tall; };
const lesson = document.querySelector('canvas.lesson'), yard = document.querySelector('.yard canvas');
function tell() {
  state.app = lang; document.title = t('title');
  for (const n of marked) n.textContent = t(n.dataset.t);
  for (const n of labelled) n.setAttribute('aria-label', t(n.dataset.tLabel));
  plates(); page.lang = lang;
  const other = document.querySelector('.tongue'); other.textContent = lang === 'ne' ? 'English' : 'नेपाली'; other.lang = lang === 'ne' ? 'en' : 'ne';
  retell.forEach(f => f());
}
document.querySelector('.tongue').onclick = () => { rest(); lang = lang === 'ne' ? 'en' : 'ne'; try { localStorage.setItem('aangan-front', lang); } catch { /* it lasts for this visit */ } tell(); };
const shape = matchMedia('(max-width: 699px)'), reshape = () => { page.dataset.shape = shape.matches ? 'tall' : 'wide'; plates(); page.dataset.shape = page.dataset.shape; };
shape.addEventListener('change', reshape);

// ---- Light and dark. The app reads the same choice, and on a first visit it opens in the language of this page.
const saved = () => { try { return JSON.parse(localStorage.getItem('aangan') || '{}'); } catch { return {}; } };
const keep = more => { try { localStorage.setItem('aangan', JSON.stringify({ ...saved(), ...more })); } catch { /* it lasts for this visit */ } };
const modes = all('[data-mode]'), dark = () => page.dataset.theme === 'dark';
function paint() {
  for (const b of modes) { const on = (b.dataset.mode === 'dark') === dark(); b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }
  document.querySelector('.theme').setAttribute('aria-label', t(dark() ? 'theme.light' : 'theme.dark'));
  document.querySelector('meta[name=theme-color]').content = dark() ? '#0b0c10' : '#ffffff';
}
const setTheme = mode => { page.dataset.theme = mode; page.style.colorScheme = mode; keep({ theme: mode }); paint(); };
document.querySelector('.theme').onclick = () => setTheme(dark() ? 'light' : 'dark');
for (const b of modes) { b.onclick = () => setTheme(b.dataset.mode); b.onkeydown = e => { const to = { ArrowLeft: 'light', Home: 'light', ArrowRight: 'dark', End: 'dark' }[e.key]; if (to) { e.preventDefault(); setTheme(to); b.parentNode.querySelector(`[data-mode=${to}]`).focus(); } }; }
retell.push(paint);
addEventListener('click', e => { if (e.target.closest('a[href^="app/"]') && !saved().app) keep({ app: lang, theme: page.dataset.theme }); });

// ---- Our own menu on a right click. The buttons of the page lend it their names, signs and work.
const sign = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.classList.add('glyph'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); s.append(p); return s; };
listen(() => { const go = document.querySelector('.action.primary'), other = document.querySelector('.tongue'), away = document.querySelector('.theme'); return [
  { icon: sign('M5 12h14m-6-6 6 6-6 6'), label: go.textContent, run: () => go.click() }, { icon: sign('M7 5v14l11-7z'), label: $('play-label').textContent, run: () => { scrollTo({ top: 0 }); $('play').click(); } },
  { icon: sign('M4 6h9M8.5 4v2c0 4-2 7-4.5 8.500M6 10c1.500 2.500 3.500 4 6 5M12.500 20 16.500 10l4 10M14 17h5'), label: other.textContent, run: () => other.click() }, { icon: sign('M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z'), label: away.getAttribute('aria-label'), run: () => away.click() },
  { icon: sign('M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.700 5.700l1-1'), label: t('link.copy'), run: () => copy(location.href.split('#')[0]).catch(() => {}) }]; });

// ---- The header steps aside on the way down; on a phone the menu fills the screen
const head = document.querySelector('.head'), menu = document.querySelector('.menu');
let lastY = scrollY;
addEventListener('scroll', () => { const y = scrollY, moved = y - lastY; lastY = y; if (y < 80 || moved < -3) head.removeAttribute('data-away'); else if (moved > 3 && !menu.open && !head.contains(document.activeElement)) head.setAttribute('data-away', ''); }, { passive: true });
menu.addEventListener('toggle', () => { page.toggleAttribute('data-menu', menu.open); $('main').inert = document.querySelector('.foot').inert = menu.open; });
menu.addEventListener('click', e => { if (e.target.closest('a')) menu.open = false; });
addEventListener('keydown', e => { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.firstElementChild.focus(); } });
matchMedia('(min-width: 901px)').addEventListener('change', e => { if (e.matches) menu.open = false; });

// ---- The voice
const files = {}, ready = {};
const bytes = l => (files[l] ??= fetch(at(`art/lesson-${l}.mp3`)).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).catch(e => { delete files[l]; throw e; }));
let audio, playing = null;
const decoded = l => (ready[l] ??= bytes(l).then(b => new Promise((ok, no) => audio.decodeAudioData(b.slice(0), ok, no))).catch(e => { delete ready[l]; throw e; }));
function hush() { const p = playing; playing = null; if (p) { try { p.source?.stop(); } catch { /* already over */ } p.end(false); } }
/** Plays a piece of the recording and tells tick() the time in it. Resolves true when it was heard to the end. */
async function speak(from, to, tick = () => {}) {
  hush();
  const me = (playing = {}), over = new Promise(r => { me.end = r; }), l = lang;
  audio ??= new (self.AudioContext || self.webkitAudioContext)();
  audio.resume();  // in the same moment as the tap, or iPhones stay silent
  let sound;
  try { sound = await decoded(l); } catch (e) { console.warn(e); }
  if (sound && audio.state !== 'running') { await Promise.race([audio.resume(), wait(600)]); if (audio.state !== 'running') sound = null; }
  if (playing !== me) return over;
  const clock = sound ? () => audio.currentTime : () => performance.now() / 1000, start = clock() + .02;
  if (sound) {
    const s = (me.source = audio.createBufferSource());
    s.buffer = sound; s.connect(audio.destination); s.start(start, from, to - from);
    s.onended = () => { if (playing === me) { playing = null; me.end(true); } };
  } else setTimeout(() => { if (playing === me) { playing = null; me.end(true); } }, (to - from) * 1000);  // no sound could be had: the words still go by
  const follow = () => { if (playing !== me) return; tick(from + Math.max(0, clock() - start)); requestAnimationFrame(follow); };
  follow();
  return over;
}

// ---- The lesson. While it is read, the sentence stands where the headline was and each word wakes its part of the picture.
const hero = $('hero'), reader = $('reader'), tale = globalThis.InkPress?.tale || {}, goal = { sun: 1, vapour: 1, cloud: 1, rain: 1, river: 1, under: 1 };
/** Which word wakes what: sentence.word. */
const WAKE = { en: { '0.1': 'sun', '0.13': 'vapour', '2.5': 'cloud', '3.8': 'rain', '5.3': 'river', '6.4': 'under' }, ne: { '0.0': 'sun', '0.7': 'vapour', '2.3': 'cloud', '3.5': 'rain', '5.2': 'river', '6.2': 'under' } };
const ORDER = ['0', '1', '2', '3', '5', '6'];  // the sentences of the recording that this page reads
let beats = [], beat = 0, words = [], over = false, easing = 0, was = 0;
const ease = now => { easing = 0; const dt = Math.min(.05, (now - was) / 1000); was = now; let busy = false; for (const k in goal) { const d = goal[k] - tale[k]; if (Math.abs(d) < .004) tale[k] = goal[k]; else { tale[k] += Math.sign(d) * Math.min(Math.abs(d), dt * .9); busy = true; } } if (busy) easing = requestAnimationFrame(ease); };
const wake = (k, v = 1) => { goal[k] = v; if (still.matches) tale[k] = 1; else if (!easing) { was = performance.now(); easing = requestAnimationFrame(ease); } };
/** The picture as it stands when sentence n begins. */
const upTo = n => { for (const [key, k] of Object.entries(WAKE[lang])) wake(k, ORDER.indexOf(key.split('.')[0]) < n ? 1 : 0); };
const label = () => { const going = !!playing?.lesson; hero.classList.toggle('going', going); hero.classList.toggle('paused', !going); $('play-label').textContent = t(going ? 'stop' : hero.classList.contains('reading') ? (over ? 'again' : 'on') : over ? 'again' : 'play'); };
const pips = $('pips');
function show(n) {
  beat = clamp(n, 0, ORDER.length - 1);
  const id = ORDER[beat], known = means[lang];
  words = beats[id][lang].split(' ').map((w, i) => el('button', { type: 'button', class: known[`${id}.${i}`] ? 'has' : '', onclick: () => explain(i) }, w));
  const box = $('sentence'); box.lang = lang; box.replaceChildren(...words.flatMap(w => [w, ' ']));
  $('mean').textContent = t('tap');
  [...pips.children].forEach((p, i) => (i === beat ? p.setAttribute('aria-current', 'true') : p.removeAttribute('aria-current')));
}
const open = on => { hero.classList.toggle('reading', on); reader.inert = pips.inert = !on; document.querySelector('.front').inert = on; };
async function read() {
  if (over) { over = false; show(0); }
  open(true);
  for (;;) {
    const mine = beat, id = ORDER[mine], [from, to, marks] = beats[id][lang + 'At'];
    let last = -1; upTo(mine); words.forEach(w => { w.className = w.className.replace(/said|now|asked/g, ''); });
    const done = speak(from, to, time => {
      let w = last; while (w + 1 < marks.length && marks[w + 1] <= time + .04) w++;
      while (last < w) { words[last]?.classList.remove('now'); words[++last].classList.add('said', 'now'); const k = WAKE[lang][`${id}.${last}`]; if (k) wake(k); }
    });
    playing.lesson = true; label();
    const heard = await done;
    words[last]?.classList.remove('now');
    if (!heard) return label();
    for (const key in WAKE[lang]) if (key.startsWith(id + '.')) wake(WAKE[lang][key]);
    await wait(260); if (playing || !hero.classList.contains('reading') || beat !== mine) return label();
    if (mine === ORDER.length - 1) { over = true; label(); await wait(1500); if (over && !playing) { open(false); label(); } return; }
    show(mine + 1);
  }
}
/** Back to the headline, with the whole picture awake. */
function rest() { hush(); over = false; open(false); show(0); for (const k in goal) wake(k); label(); }
$('play').onclick = () => { if (playing?.lesson) { hush(); label(); } else read(); };
async function explain(i) {
  const id = ORDER[beat], [, to, marks] = beats[id][lang + 'At'], hit = means[lang][`${id}.${i}`], k = WAKE[lang][`${id}.${i}`];
  hush(); label(); words.forEach((w, n) => w.classList.toggle('asked', n === i));
  $('mean').replaceChildren(...(hit ? [el('b', {}, hit[0]), ': ' + hit[1]] : [t('tap')]));
  if (k) wake(k);
  await speak(marks[i], marks[i + 1] ?? to); label();
}
retell.push(() => { if (!beats.length) return; pips.replaceChildren(...ORDER.map((_, i) => el('button', { type: 'button', 'aria-label': t('pip', i + 1), onclick: () => { const going = playing?.lesson; hush(); over = false; show(i); upTo(i); label(); if (going) read(); } }, el('i')))); show(beat); label(); });

// The Voice card says a sentence of its own
const hear = $('hear'), hearing = () => { hear.textContent = t(playing?.card ? 'hush' : 'hear'); };
hear.onclick = async () => { if (playing?.card) { hush(); return hearing(); } const [from, to] = beats[2][lang + 'At']; label(); const done = speak(from, to); playing.card = true; label(); hearing(); await done; hearing(); };
retell.push(hearing);

// ---- The tools: five textbooks on a shelf. One is open at a time.
const books = all('.book');
const pull = b => books.forEach(o => { const on = o === b; o.classList.toggle('open', on); o.querySelector('.spine').setAttribute('aria-expanded', String(on)); o.querySelector('.inside').inert = !on; });
for (const b of books) b.querySelector('.spine').onclick = () => { pull(b); };

// ---- Habre: his own face, and his own board
async function habre() {
  if (!(await json('data/site.json')).teacher) return;
  const box = $('habre'), chalk = $('chalk'), asks = [...$('asks').children]; box.hidden = false; if (location.hash === '#habre') box.scrollIntoView();
  let mood = 'idle', turn = 0, asked = 'cloud', begun = false;
  $('face').append(avatar(230, () => mood, () => ({ mic: 0, voice: mood === 'happy' ? .12 : 0, bright: .5 })));
  const act = async what => {
    const me = ++turn; asked = what; asks.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ask === what)));
    const [{ change }, { boardView }] = await Promise.all([import('../engine/shared/board.js'), import('./board-view.js')]);
    if (me !== turn) return;
    chalk.replaceChildren(); mood = 'thinking'; if (!calm()) await wait(700); if (me !== turn) return;
    const wide = clamp(chalk.clientWidth, 260, 760), r = change(null, 'draw', { kind: what === 'cloud' ? 'cycle' : wide > 520 ? 'flow' : 'cycle', rows: t('draw.' + what) }, Math.min(wide, 640));
    let give = () => {};
    chalk.append(boardView({ w: r.board.w, h: r.h ?? r.board.y, data: { title: '' }, marks: [], had: true, spoken: t('draw.' + what).replace(/\(\w+\) /g, '').replaceAll(' ->', ','), watch: f => { give = f; return () => {}; }, ready: async () => {} }));
    mood = 'working'; give({ add: r.add, gone: [] });
    await wait(Math.max(1600, ...r.add.map(m => m.at + m.ms))); if (me !== turn) return;
    mood = 'happy'; await wait(2400); if (me === turn) mood = 'idle';
  };
  asks.forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.ask === asked)); b.onclick = () => { begun = true; act(b.dataset.ask); }; });
  retell.push(() => { if (begun) act(asked); });
  new IntersectionObserver((r, o) => { if (r.some(x => x.isIntersecting)) { o.disconnect(); if (!begun) { begun = true; act(asked); } } }, { threshold: .4 }).observe(chalk);
}

// ---- The sizes of the tools, to scale
async function sizes() {
  const KEY = { ear: 'ear', eye: 'eye', voice: 'voice', dict: 'dict' }, tools = (await json('models/models.json')).tools.map(x => ({ id: x.id, size: x.files.reduce((a, f) => a + (f.for === 'app' ? 0 : f.size), 0) }));
  const size = id => tools.find(x => x.id === id).size, list = Object.keys(KEY).map(id => ({ key: id, size: size(id) })).sort((a, b) => b.size - a.size);
  const small = Math.round((size('eye') + size('voice') + size('dict')) / 1e6), mb = n => (n < 1e6 ? (n / 1e6).toFixed(1) : (n / 1e6).toFixed(n < 1e8 ? 1 : 0)) + ' MB', box = $('list'), stage = $('stage'); let chosen = 1;
  stage.replaceChildren(...list.map(x => el('i', { style: { '--s': Math.sqrt(x.size / list[0].size).toFixed(4) } })));
  const pick = (i, focus) => { chosen = i; [...box.children].forEach((b, n) => { b.setAttribute('aria-checked', String(n === i)); b.tabIndex = n === i ? 0 : -1; if (n === i && focus) b.focus(); }); [...stage.children].forEach((s, n) => s.classList.toggle('on', n === i)); $('size-say').textContent = t('sizes.say', small) + ' ' + t('sizes.scale'); };
  const make = () => { box.replaceChildren(...list.map((x, i) => el('button', { type: 'button', role: 'radio', onclick: () => pick(i), onkeydown: e => { const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[e.key]; if (to !== undefined) { e.preventDefault(); pick((to + list.length) % list.length, true); } } }, el('span', {}, t(x.key)), el('b', {}, digits(mb(x.size))), el('small', {}, t(x.key + '.kind'))))); pick(chosen); };
  retell.push(make); make();
}
async function downloads() {
  const list = await json('downloads/downloads.json').catch(() => null); if (!list) return;
  const say = () => { for (const a of all('[data-app]')) { const f = list[a.dataset.app]; if (f) a.querySelector('small').textContent = digits((f.size / 1e6).toFixed(1)) + ' MB'; } $('version').textContent = t('version', list.version); };
  retell.push(say); say();
}

// ---- The headline is read like a page: a marker goes over it word by word and stays on the word that matters.
const big = $('big'); en.hero = 'Making Nepal’s textbooks *speak*'; let round = 0;
retell.push(async () => {
  if (big.dataset.is === lang) return; big.dataset.is = lang; const me = ++round;
  const parts = t('hero').split(/ (?![^*]*\*(?: |$))/).map(w => el('span', { class: /^\*/.test(w) ? 'rest' : '' }, w.replaceAll('*', '')));
  big.replaceChildren(...parts.flatMap(w => [w, ' '])); if (still.matches) return;
  const last = big.querySelector('.rest'); last.classList.remove('rest'); await wait(900);
  for (const w of parts) { if (me !== round) return; w.classList.add('now'); await wait(150 + w.textContent.length * 38); w.classList.remove('now'); }
  if (me === round) last.classList.add('rest');
});

// ---- Start. The words first, then the pictures: InkPress draws every canvas[data-plate] in workers.
pips.inert = true; plates(); globalThis.InkPress.mount(); tell();
(async () => {
  beats = (await json('art/lesson.json')).beats; show(0);
  await Promise.all([habre(), sizes(), downloads()].map(p => p.catch(e => console.error(e))));
  tell();
  bytes(lang).catch(() => {});  // so that the page speaks when the internet goes
})();
