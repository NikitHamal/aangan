// The front page. The lesson is read aloud and its picture wakes up with the words. The voice is Sakhiya's, made with the app's own
// engine and kept in art/lesson-*.mp3, so that it speaks at once and also without a network. The page opens in English.
import { calm, el } from './ui.js';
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
const plates = () => { for (const c of all('canvas[data-plate]')) c.dataset.plate = c.dataset.plate.replace(/:(en|ne)\b/, ':' + lang); lesson.dataset.plate = `lesson:${lang}${page.dataset.shape === 'tall' ? ':tall' : ''}`; };
const lesson = document.querySelector('canvas.lesson');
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

// ---- The header steps aside on the way down; on a phone the menu fills the screen
const head = document.querySelector('.head'), menu = document.querySelector('.menu');
let lastY = scrollY;
addEventListener('scroll', () => { const y = scrollY, moved = y - lastY; lastY = y; gust = Math.min(1, gust + Math.abs(moved) / 900); if (y < 80 || moved < -3) head.removeAttribute('data-away'); else if (moved > 3 && !menu.open && !head.contains(document.activeElement)) head.setAttribute('data-away', ''); }, { passive: true });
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

// ---- The tools. A tide of the card's own colour rises in printed dots, and the cards slide when they are sifted.
const CELL = 7, bayer = (x, y) => { let v = 0; for (let b = 4, w = 1; b; b >>= 1, w *= 4) v += w * ((x & b ? 2 : 0) ^ (y & b ? 3 : 0)); return v; };
const dots = Float32Array.from({ length: 64 }, (_, i) => (bayer(i & 7, i >> 3) + .5) / 64);
function flood(card) {
  const c = card.querySelector('.flood'), f = c.getContext('2d'); let level = 0, to = 0, frame = 0, last = 0, fill = '';
  const draw = now => {
    frame = 0; const by = Math.min(.05, (now - last) / 1000) / .5; last = now; level = still.matches ? to : to > level ? Math.min(to, level + by) : Math.max(to, level - by);
    const w = Math.max(1, Math.ceil(c.clientWidth / CELL)), h = Math.max(1, Math.ceil(c.clientHeight / CELL)); c.width = w; c.height = h; c.style.visibility = level ? 'visible' : 'hidden'; f.fillStyle = fill;
    if (level >= 1) f.fillRect(0, 0, w, h); else for (let y = 0; y < h; y++) { const far = (h - 1 - y) / h * .7; for (let x = 0; x < w; x++) if (far + dots[(y & 7) * 8 + (x & 7)] * .3 < level) f.fillRect(x, y, 1, 1); }
    if (level !== to) frame = requestAnimationFrame(draw); else if (!level) c.width = c.height = 1;
  };
  const go = v => { to = v; fill = getComputedStyle(card).getPropertyValue('--deep').trim(); if (!frame) { last = performance.now(); frame = requestAnimationFrame(draw); } };
  card.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') go(1); }); card.addEventListener('pointerleave', () => go(0)); card.addEventListener('focusin', () => go(1)); card.addEventListener('focusout', () => go(0));
}
const grid = document.querySelector('.grid'), cards = all('.card'), more = document.querySelector('.all'), want = { from: '', to: '' };
const fits = (c, w = want) => (!w.from || c.dataset.from === w.from) && (!w.to || c.dataset.to === w.to);
function sift(slide = true) {
  const before = new Map([...cards, more].filter(c => !c.hidden).map(c => [c, c.getBoundingClientRect()])), hits = cards.filter(c => fits(c));
  cards.forEach(c => { c.hidden = !hits.includes(c); c.classList.toggle('lead', c === hits[0]); }); grid.dataset.n = hits.length;
  for (const b of all('.pick button')) { const side = b.closest('.pick').dataset.side; b.setAttribute('aria-pressed', String(want[side] === b.dataset.want)); b.disabled = !cards.some(c => fits(c, { ...want, [side]: b.dataset.want })); }
  if (!slide || still.matches) return;
  for (const c of [...hits, more]) { const a = before.get(c), b = c.getBoundingClientRect(), how = { duration: 560, easing: 'cubic-bezier(.2,.8,.2,1)' }; if (!a) c.animate([{ opacity: 0, transform: 'translateY(40px)' }, { opacity: 1, transform: 'none' }], how); else if (Math.abs(a.left - b.left) + Math.abs(a.top - b.top) > 1) c.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` }, { transform: 'none' }], how); }
}
cards.forEach(flood); all('.pick').forEach(p => p.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { want[p.dataset.side] = b.dataset.want; sift(); } })); sift(false);

// ---- The steps: the one you point at, tap or tab to opens its picture
const rows = all('.row'), openRow = r => rows.forEach(o => { o.classList.toggle('open', o === r); o.setAttribute('aria-expanded', String(o === r)); });
for (const r of rows) { r.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') openRow(r); }); r.addEventListener('focus', () => openRow(r)); r.addEventListener('click', () => openRow(r)); }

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
  const KEY = { eye: 'eye', voice: 'voice', ear: 'ear', dict: 'dict' }, tools = (await json('models/models.json')).tools.map(x => ({ id: x.id, size: x.files.reduce((a, f) => a + (f.for === 'app' ? 0 : f.size), 0) }));
  const size = id => tools.find(x => x.id === id).size, list = [{ key: 'turn', size: size('ne-en') + size('en-ne') }, ...Object.keys(KEY).map(id => ({ key: id, size: size(id) }))].sort((a, b) => b.size - a.size);
  const small = Math.round((size('eye') + size('voice') + size('dict')) / 1e6), mb = n => (n < 1e6 ? (n / 1e6).toFixed(1) : (n / 1e6).toFixed(n < 1e8 ? 1 : 0)) + ' MB', box = $('list'), stage = $('stage'); let chosen = 1;
  stage.replaceChildren(...list.map(x => el('i', { style: { '--s': Math.sqrt(x.size / list[0].size).toFixed(4) } })));
  const pick = (i, focus) => { chosen = i; [...box.children].forEach((b, n) => { b.setAttribute('aria-checked', String(n === i)); b.tabIndex = n === i ? 0 : -1; if (n === i && focus) b.focus(); }); [...stage.children].forEach((s, n) => s.classList.toggle('on', n === i)); $('size-say').textContent = (i ? t('sizes.say', small) : t('sizes.big')) + ' ' + t('sizes.scale'); };
  const make = () => { box.replaceChildren(...list.map((x, i) => el('button', { type: 'button', role: 'radio', onclick: () => pick(i), onkeydown: e => { const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[e.key]; if (to !== undefined) { e.preventDefault(); pick((to + list.length) % list.length, true); } } }, el('span', {}, t(x.key)), el('b', {}, digits(mb(x.size))), el('small', {}, t(x.key + '.kind'))))); pick(chosen); };
  retell.push(make); make();
}
async function downloads() {
  const list = await json('downloads/downloads.json').catch(() => null); if (!list) return;
  const say = () => { for (const a of all('[data-app]')) { const f = list[a.dataset.app]; if (f) a.querySelector('small').textContent = digits((f.size / 1e6).toFixed(1)) + ' MB'; } $('version').textContent = t('version', list.version); };
  retell.push(say); say();
}

// ---- The end: a fan of kites. They climb as you reach it, then hang in a light wind.
let gust = 0;
const sheet = document.querySelector('.kites'), paper = sheet.getContext('2d'), end = { seen: false, near: false, up: 0, t: 20, last: 0, cost: 8, frame: 0, p: null, img: null };
const FANS = [[[0, .31, .205], [-.175, .36, .155], [.175, .36, .155], [-.32, .47, .125], [.32, .47, .125], [-.435, .63, .098], [.435, .63, .098]], [[0, .31, .205], [-.215, .38, .15], [.215, .38, .15], [-.4, .57, .112], [.4, .57, .112]], [[0, .30, .20], [-.325, .47, .135], [.325, .47, .135]]];
const crew = ['red', 'amber', 'pink', 'blue', 'green', 'red', 'amber'].map((ink, i) => globalThis.ConsicaKites.design('m' + i, i, ink));
function hang() {
  if (!end.near) return; const cw = sheet.clientWidth, ch = sheet.clientHeight; if (!cw || !ch) return;
  const cell = Math.max(1, Math.round(Math.sqrt(cw * ch / 9e5))), W = Math.round(cw / cell), H = Math.round(ch / cell), night = dark();
  if (end.p && end.W === W && end.H === H && end.dark === night) return;
  Object.assign(end, { W, H, dark: night }); sheet.width = W; sheet.height = H; end.img = paper.createImageData(W, H); end.p = globalThis.ConsicaKites.painter(W, H, night, new Uint32Array(end.img.data.buffer)); end.fresh = true; fly();
}
function flight(now) {
  end.frame = 0; if (!end.p || !end.seen || document.hidden) return; if (!end.fresh && now - end.last < Math.max(48, end.cost * 4)) { end.frame = requestAnimationFrame(flight); return; }
  const dt = end.last ? Math.min(.1, (now - end.last) / 1000) : 0, b = sheet.getBoundingClientRect(), { W, H, p } = end; end.last = now; end.fresh = false; end.t += dt;
  const to = clamp((innerHeight - b.top) / (b.height * .85)); end.up = still.matches ? 1 : Math.max(end.up, end.up + (to - end.up) * (1 - Math.exp(-dt * 3)));
  const time = still.matches ? 21 : end.t, fan = FANS[b.width >= 1000 ? 0 : b.width >= 640 ? 1 : 2], size = Math.min(H, W * .92), t0 = performance.now(); p.clear();
  for (let i = fan.length - 1; i >= 0; i--) { const [x, y, r] = fan[i], s = i * 1.9, rise = 1 - (1 - clamp((end.up - .05 * i) / (1 - .05 * i))) ** 2; p.kite(crew[i], { x: W * (.5 + x * mix(.55, 1, rise)) + size * .008 * Math.sin(time * .6 + s), y: H * (y + (1 - rise) * 1.05) + size * .012 * Math.sin(time * .83 + s), r: size * r, lean: x * .75 + .06 * Math.sin(time * .6 + s + .9), yaw: .25 * Math.sin(time * .4 + s), t: time + i * 5, blow: .3 + .5 * gust, tie: [W / 2, H * 1.04], sag: x * H * .12, fade: .72 }); }
  paper.putImageData(end.img, 0, 0); end.cost = mix(end.cost, performance.now() - t0, .2); gust *= .95; if (!still.matches) end.frame = requestAnimationFrame(flight);
}
const fly = () => { if (!end.frame) end.frame = requestAnimationFrame(flight); };
new ResizeObserver(hang).observe(sheet); new MutationObserver(hang).observe(page, { attributes: true, attributeFilter: ['data-theme'] }); document.addEventListener('visibilitychange', fly);
new IntersectionObserver(([e]) => { end.seen = e.isIntersecting; if (end.seen) { end.last = 0; fly(); } }).observe(sheet);
new IntersectionObserver(([e]) => { end.near = e.isIntersecting; if (end.near) return hang(); end.p = end.img = null; sheet.width = sheet.height = 1; }, { rootMargin: '100% 0px' }).observe(sheet);

// ---- Start. The words first, then the pictures: InkPress draws every canvas[data-plate] in workers.
pips.inert = true; plates(); globalThis.InkPress.mount(); tell();
(async () => {
  beats = (await json('art/lesson.json')).beats; show(0);
  await Promise.all([habre(), sizes(), downloads()].map(p => p.catch(e => console.error(e))));
  tell();
  bytes(lang).catch(() => {});  // so that the page speaks when the internet goes
})();
