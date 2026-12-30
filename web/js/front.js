// The front page. A lesson is read aloud and its drawing comes alive with the words. The voice is Sakhiya's, made with the app's own
// engine and kept in art/lesson-*.mp3, so that it speaks at once and also without a network.
import { calm, el } from './ui.js';
import { loadTexts, state, t as appText } from './state.js';
import { lookupSampleWord } from './samples.js';
import { avatar } from './avatar-view.js';
import { scene } from './scene.js';
import { en, ne } from './front-ne.js';

const at = p => new URL('../' + p, import.meta.url), json = async p => (await fetch(at(p))).json(), $ = id => document.getElementById(id);
const wait = ms => new Promise(r => setTimeout(r, ms)), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Calls f once, when the node is well in sight. */
const seen = (node, f, part = .35) => { if (!self.IntersectionObserver) return f(); const o = new IntersectionObserver(r => { if (r.some(x => x.isIntersecting)) { o.disconnect(); f(); } }, { threshold: part }); o.observe(node); };

// ---- Nepali and English
const marked = [...document.querySelectorAll('[data-t]')], retell = [];
for (const n of marked) en[n.dataset.t] ??= n.textContent;
let lang = 'en';
try { lang = localStorage.getItem('aangan-site') || (/^ne\b/.test(navigator.language) ? 'ne' : 'en'); } catch { /* no storage: English */ }
const t = (key, fill = {}) => { let s = (lang === 'ne' && ne[key]) || en[key] || key; for (const k in fill) s = s.replace(`{${k}}`, lang === 'ne' && k === 'n' ? String(fill[k]).replace(/\d/g, d => '०१२३४५६७८९'[d]) : fill[k]); return s; };
const tell = () => {
  document.documentElement.lang = state.app = lang;
  for (const n of marked) n.textContent = t(n.dataset.t);
  $('tongue').textContent = lang === 'ne' ? 'In English' : 'नेपालीमा'; $('tongue').lang = lang === 'ne' ? 'en' : 'ne';
  $('back').setAttribute('aria-label', t('back')); $('next').setAttribute('aria-label', t('next'));
  retell.forEach(f => f());
};
$('tongue').onclick = () => { lang = lang === 'ne' ? 'en' : 'ne'; try { localStorage.setItem('aangan-site', lang); } catch { /* it lasts for this visit */ } tell(); };

// ---- The voice
const files = {}, ready = {};
const bytes = l => (files[l] ??= fetch(at(`art/lesson-${l}.mp3`)).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).catch(e => { delete files[l]; throw e; }));
let audio, meter, playing = null;
const decoded = l => (ready[l] ??= bytes(l).then(b => new Promise((ok, no) => audio.decodeAudioData(b.slice(0), ok, no))).catch(e => { delete ready[l]; throw e; }));
function hush() { const p = playing; playing = null; if (p) { try { p.source?.stop(); } catch { /* already over */ } p.end(false); } }
/** Plays a piece of the recording. tick(time, loudness) follows it. Resolves true when it was heard to the end. */
async function speak(l, from, to, tick = () => {}) {
  hush();
  const me = (playing = {}), over = new Promise(r => { me.end = r; });
  if (!audio) { audio = new (self.AudioContext || self.webkitAudioContext)(); meter = audio.createAnalyser(); meter.fftSize = 512; meter.connect(audio.destination); }
  audio.resume();  // in the same moment as the tap, or iPhones stay silent
  let sound;
  try { sound = await decoded(l); } catch (e) { console.warn(e); }
  if (sound && audio.state !== 'running') { await Promise.race([audio.resume(), wait(600)]); if (audio.state !== 'running') sound = null; }
  if (playing !== me) return over;
  const clock = sound ? () => audio.currentTime : () => performance.now() / 1000;
  const waves = new Uint8Array(512), start = clock() + .02;
  if (sound) {
    const s = (me.source = audio.createBufferSource());
    s.buffer = sound; s.connect(meter); s.start(start, from, to - from);
    s.onended = () => { if (playing === me) { playing = null; me.end(true); } };
  } else setTimeout(() => { if (playing === me) { playing = null; me.end(true); } }, (to - from) * 1000);  // no sound could be had: the words still go by
  const follow = () => {
    if (playing !== me) return;
    meter.getByteTimeDomainData(waves);
    let sum = 0; for (const v of waves) sum += (v - 128) ** 2;
    tick(from + Math.max(0, clock() - start), Math.min(1, Math.sqrt(sum / waves.length) / 26));
    requestAnimationFrame(follow);
  };
  follow();
  return over;
}

// ---- The lesson
const stage = $('stage'), sun = $('sun'), land = scene($('land'), calm);
sun.querySelector('.rays').innerHTML = '<g class="wheel">' + Array.from({ length: 12 }, (_, i) => `<g transform="rotate(${i * 30})"><path d="M0 -69V-${i % 2 ? 80 : 88}"/></g>`).join('') + '</g>';
/** What a word wakes in the drawing: the sentence, then the word in it. */
const CUES = { '0.0': ['field', 'house', 'tree', 'soil', 'reader'], '0.2': ['river'], '0.3': ['pond'], '0.5': ['sea'], '0.7': ['vapour'], '1.6': ['drops'], '2.2': ['+gather'], '2.3': ['cloud'], '3.5': ['rain'], '4.0': ['far', 'hill'], '4.4': ['snow'], '6.2': ['under'] };
/** Parts of the picture that say their own word when they are touched. */
const NAMES = { river: [0, 2], pond: [0, 3], sea: [0, 5], vapour: [0, 7], cloud: [2, 3], rain: [5, 0], hill: [4, 0], far: [4, 0], snow: [4, 4], under: [6, 2] };
let beats = [], beat = 0, words = [], played = false, finished = false, step = 0;

const cue = key => {
  for (const id of CUES[key] || []) id === '+gather' ? $('land').querySelector('.beads').classList.add('gather') : land.wake(id);
};
const light = () => stage.classList.add('lit');
/** Everything that the sentences before this one have woken. */
const upTo = n => { light(); played = true; for (const key in CUES) if (+key.split('.')[0] < n) cue(key); };
const placeSky = () => { const p = $('stage').querySelector('.pin').getBoundingClientRect(), s = sun.getBoundingClientRect(), fall = parseFloat(sun.style.getPropertyValue('--fall') || 0) * p.height / 100; if (!p.width) return; stage.style.setProperty('--sun-x', s.left + s.width / 2 - p.left + 'px'); stage.style.setProperty('--sun-y', s.top + s.height / 2 - p.top - fall + 'px'); };

const label = () => { $('sun-label').textContent = t(playing?.lesson ? 'sun.stop' : finished ? 'sun.again' : played && beat ? 'sun.on' : 'sun.play'); sun.classList.toggle('playing', !!playing?.lesson); };
const mark = (list, i) => list.forEach((w, k) => w.classList.toggle('now', k === i));
const current = (marks, time) => { let w = -1; while (w + 1 < marks.length && marks[w + 1] <= time + .04) w++; return w; };

function show(n) {
  beat = clamp(n, 0, beats.length - 1);
  const b = beats[beat];
  words = b.ne.split(' ').map((w, i) => el('button', { type: 'button', class: 'word', 'aria-expanded': 'false', onclick: e => { e.stopPropagation(); explain(words[i], beat, i); } }, w));
  $('line-ne').replaceChildren(...words.flatMap(w => [w, ' ']));
  $('line-en').textContent = b.en;
  $('back').disabled = beat === 0; $('next').disabled = beat === beats.length - 1;
  hide();
}
async function read() {
  if (finished) { finished = false; show(0); }
  light(); played = true;
  for (;;) {
    const mine = beat, b = beats[mine], [from, to, marks] = b.neAt;
    let last = -1;
    upTo(mine);
    const done = speak('ne', from, to, (time, loud) => {
      sun.style.setProperty('--loud', loud.toFixed(2));
      const w = current(marks, time);
      if (w !== last) { for (let i = last + 1; i <= w; i++) cue(mine + '.' + i); mark(words, last = w); }
    });
    playing.lesson = true; label();
    const heard = await done;
    mark(words, -1); sun.style.setProperty('--loud', 0);
    if (!heard) return label();
    for (const key in CUES) if (+key.split('.')[0] === mine) cue(key);
    if (mine === beats.length - 1) { finished = true; label(); ending(); return; }
    show(mine + 1);
  }
}
const ending = () => { if (!$('open')) { const a = el('a', { class: 'hint', id: 'open', href: 'app/#/demo/water-cycle' }, t('hero.open')); retell.push(() => { a.textContent = t('hero.open'); }); $('tip').replaceWith(a); } };
sun.onclick = () => { if (playing?.lesson) { hush(); label(); } else read(); };
const turn = by => { const going = playing?.lesson; hush(); finished = false; show(beat + by); if (played) upTo(beat); label(); if (going) read(); };
$('back').onclick = () => turn(-1); $('next').onclick = () => turn(1);
$('english').onclick = async () => {
  const [from, to] = beats[beat].enAt;
  hush(); label();
  await speak('en', from, to, (_, loud) => sun.style.setProperty('--loud', loud.toFixed(2)));
  sun.style.setProperty('--loud', 0);
};

// A word: it is said, its part of the drawing answers, and its meaning opens
const card = $('meaning');
const hide = () => { card.hidden = true; words.forEach(w => w.setAttribute('aria-expanded', 'false')); };
const say = (b, i) => { const [, to, marks] = beats[b].neAt; return speak('ne', marks[i], marks[i + 1] ?? to); };
async function explain(node, b, i, spoken = beats[b].ne.split(' ')[i]) {
  const again = node.getAttribute?.('aria-expanded') === 'true';
  hide(); label(); if (again) return hush();
  light(); played = true; cue(b + '.' + i); say(b, i); label();
  const hit = await lookupSampleWord(spoken);
  card.replaceChildren(el('strong', { lang: 'ne' }, hit?.word || spoken.replace(/[।,?!.]+$/, '')), el('p', {}, hit?.rows.length ? hit.rows[0].means.join(', ') : t('word.none')));
  card.hidden = false; card.style.left = card.style.top = '0';
  node.setAttribute?.('aria-expanded', 'true');
  const r = node.getBoundingClientRect(), c = card.getBoundingClientRect(), wide = document.documentElement.clientWidth, x = clamp(r.left + r.width / 2 - 40, 12, wide - c.width - 12), under = r.top - c.height - 12 < 8;
  card.classList.toggle('under', under);
  card.style.left = x + scrollX + 'px'; card.style.top = (under ? r.bottom + 12 : r.top - c.height - 12) + scrollY + 'px'; card.style.setProperty('--tail', clamp(r.left + r.width / 2 - x - 8, 10, c.width - 26) + 'px');
}
addEventListener('click', e => { if (!card.hidden && !card.contains(e.target) && !e.target.closest('.word,[data-part]')) hide(); });
addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });

// ---- Day, evening, night
const lesson = $('lesson');
const scrolled = () => {
  const r = stage.getBoundingClientRect(), p = clamp(-r.top / Math.max(1, r.height - innerHeight), 0, 1), next = p < .24 ? 0 : p < .63 ? 1 : 2;
  if (r.bottom > 0) sun.style.setProperty('--fall', (clamp((p - .06) / .24, 0, 1) * 85).toFixed(1));
  if (next === step) return;
  const was = step; step = next; stage.dataset.step = step; lesson.inert = step > 0; $('night').inert = step !== 2;
  hide();
  if (playing) { hush(); label(); }
  if (step) { light(); land.all(was ? 0 : 900); } else if (!played) { stage.classList.remove('lit'); land.sleep(); }
};
let queued = false;
addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; scrolled(); }); } }, { passive: true });
addEventListener('resize', () => { land.resize(); placeSky(); hide(); scrolled(); });
$('night').inert = true;

const network = () => { const gone = navigator.onLine === false; stage.classList.toggle('off', gone); $('dare').classList.toggle('gone', gone); $('dare').textContent = t(gone ? 'night.gone' : 'night.dare'); };
addEventListener('online', network); addEventListener('offline', network); retell.push(network);
const lampLine = el('p', { class: 'lead lamp-line', lang: 'ne' }); $('lamp').after(lampLine);
$('lamp').onclick = async () => {
  if (playing?.lamp) return hush();
  const b = beats[5], [from, to, marks] = b.neAt, spans = b.ne.split(' ').map(w => el('span', { class: 'word' }, w));
  lampLine.replaceChildren(...spans.flatMap(s => [s, ' ']));
  stage.classList.add('speaking');
  const done = speak('ne', from, to, time => mark(spans, current(marks, time)));
  playing.lamp = true; await done;
  mark(spans, -1); if (!playing?.lamp) stage.classList.remove('speaking');
};

// ---- What it reads: the beam turns a raw page into one that can be read
{
  const bench = $('bench'), beam = $('beam'), picks = [...$('picks').children], cut = v => { bench.style.setProperty('--cut', v); beam.value = v; };
  let kind = 'scan', sweep = 0;
  const run = () => {
    const me = ++sweep, from = performance.now();
    const rest = innerWidth < 900 ? 96 : 55;
    if (calm()) return cut(rest);
    const go = now => { if (me !== sweep) return; const u = clamp((now - from - 350) / 1500, 0, 1); cut(((1 - (1 - u) ** 3) * rest).toFixed(2)); if (u < 1) requestAnimationFrame(go); };
    cut(0); requestAnimationFrame(go);
  };
  const note = () => { $('bring-note').textContent = t(`bring.${kind}.note`); };
  const pick = (b, focus) => { kind = b.dataset.pick; bench.dataset.pick = kind; picks.forEach(x => { x.setAttribute('aria-checked', x === b); x.tabIndex = x === b ? 0 : -1; }); if (focus) b.focus(); note(); run(); };
  picks.forEach((b, i) => { b.tabIndex = i ? -1 : 0; b.onclick = () => pick(b); b.onkeydown = e => { const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (by) { e.preventDefault(); pick(picks[(i + by + picks.length) % picks.length], true); } }; });
  beam.oninput = () => { sweep++; bench.style.setProperty('--cut', beam.value); };
  retell.push(note); seen(bench, run, .5);
}

// ---- Reading aloud: words that were heard turn green, the missed one is offered again
async function reading() {
  const b = beats[5], MISSED = 3, box = $('reading'), list = b.ne.split(' ').map((w, i) => el('button', { type: 'button', onclick: async e => { const me = e.currentTarget; me.classList.add('now'); await say(5, i); me.classList.remove('now'); if (i === MISSED && me.classList.contains('missed')) { me.classList.replace('missed', 'heard'); done = true; note(); } } }, w));
  let done = false;
  const note = () => { $('reading-note').textContent = t(done ? 'yours.done' : 'yours.note'); };
  retell.push(note); box.replaceChildren(...list.flatMap(w => [w, ' ']));
  const days = () => $('days').replaceChildren(...[[0, 0], [1, .14], [3, .3], [7, .5], [16, .74], [35, 1]].map(([d, x], n) => el('li', { style: { '--x': x, '--n': n } }, el('b', { lang: 'ne' }, 'समुद्र'), el('span', {}, d === 0 ? t('day.now') : d === 1 ? t('day.one') : t('day', { n: d })))));
  retell.push(days); days();
  seen($('days'), () => $('days').parentNode.classList.add('go'), .6);
  seen(box, async () => { for (const [i, w] of list.entries()) { if (!calm()) await wait(330); w.classList.add(i === MISSED ? 'missed' : 'heard'); } }, .9);
}

// ---- Habre: his own drawing, and his own board
async function habre() {
  if (!(await json('data/site.json')).teacher) return;
  $('habre').hidden = false;
  let mood = 'asleep', busy = false, shown = false;
  $('face').append(avatar(360, () => mood, () => ({ mic: 0, voice: mood === 'happy' ? .12 : 0, bright: .5 })));
  const call = $('call'), chalk = $('chalk'), name = () => { call.textContent = t(shown ? 'habre.again' : 'habre.call'); }; retell.push(name);
  const act = async () => {
    if (busy) return; busy = true;
    const [{ change }, { boardView }] = await Promise.all([import('../engine/shared/board.js'), import('./board-view.js')]);
    chalk.replaceChildren(); mood = 'happy'; await wait(1500);
    mood = 'thinking'; await wait(1300);
    const wide = clamp(chalk.clientWidth, 270, 620), r = change(null, 'draw', { kind: wide > 480 ? 'flow' : 'cycle', rows: '(sun) घाम -> समुद्र -> बाफ -> (cloud) बादल -> (rain) वर्षा' }, wide);
    let give = () => {};
    const view = boardView({ w: r.board.w, h: r.h ?? r.board.y, data: { title: '' }, marks: [], had: true, spoken: 'घाम, समुद्र, बाफ, बादल, वर्षा', watch: f => { give = f; return () => {}; }, ready: async () => {} });
    chalk.append(view); mood = 'working'; give({ add: r.add, gone: [] });
    await wait(Math.max(2600, ...r.add.map(m => m.at + m.ms)));
    mood = 'happy'; shown = true; busy = false; name(); await wait(2600); if (!busy) mood = 'idle';
  };
  call.onclick = $('face').onclick = act;
}

// ---- The tools as drops, drawn to size
async function drops() {
  const list = (await json('models/models.json')).tools.map(x => ({ id: x.id, size: x.files.reduce((a, f) => a + (f.for === 'app' ? 0 : f.size), 0) / 1e6 })).filter(x => x.id !== 'pdf').sort((a, b) => a.size - b.size);
  const small = Math.round(list.filter(x => ['eye', 'voice', 'dict'].includes(x.id)).reduce((a, x) => a + x.size, 0));
  let chosen = null;
  const note = () => { $('drop-note').textContent = chosen ? appText(`tool.${chosen}.text`) : t('tools.sum', { n: small }); };
  const make = () => $('drops').replaceChildren(...list.map((x, n) => {
    const b = el('button', { type: 'button', class: 'drop', 'aria-pressed': String(chosen === x.id), style: { '--r': Math.sqrt(x.size).toFixed(2), '--n': n }, onclick: () => { chosen = chosen === x.id ? null : x.id; [...$('drops').children].forEach(d => d.setAttribute('aria-pressed', String(d === b && !!chosen))); note(); } }, el('i'), el('span', {}, el('b', {}, appText('tool.' + x.id)), el('small', {}, `${x.size.toFixed(x.size < 100 ? 1 : 0)} MB`)));
    b.firstChild.outerHTML = '<svg viewBox="0 0 100 132" aria-hidden="true"><path d="M50 0C62 26 100 52 100 82A50 50 0 0 1 0 82C0 52 38 26 50 0Z"/></svg>';
    return b;
  }));
  retell.push(() => { make(); note(); }); make(); note();
  seen($('drops'), () => $('drops').classList.add('go'), .3);
}

// ---- The apps
async function apps() {
  const ua = navigator.userAgent, mine = /Android/.test(ua) ? 'android' : /Windows NT/.test(ua) ? 'windows' : 'web', list = await json('downloads/downloads.json').catch(() => null);
  document.querySelector(`#doors [data-app=${mine}]`).classList.add('mine');
  const sizes = () => { if (!list) return; for (const a of document.querySelectorAll('[data-app]')) { const f = list[a.dataset.app], s = a.querySelector('span') || a; if (f) s.textContent += `, ${(f.size / 1e6).toFixed(1)} MB`; } $('version').textContent = `. ${t('version')} ${list.version}`; };
  retell.push(sizes); sizes();
  const get = $('get'), half = get.querySelector('.half-sun');
  if (!calm() && self.IntersectionObserver) { const rise = () => { const r = get.getBoundingClientRect(); half.style.setProperty('--rise', clamp((innerHeight - r.top) / Math.min(r.height, innerHeight) * 1.25 - .25, .12, 1).toFixed(3)); }; addEventListener('scroll', rise, { passive: true }); rise(); }
}

(async () => {
  const [{ beats: b }] = await Promise.all([json('art/lesson.json'), loadTexts()]);
  beats = b; show(0); placeSky(); scrolled(); retell.push(label);
  $('land').addEventListener('click', e => { const id = e.target.closest('[data-part]')?.dataset.part, w = NAMES[id]; if (step || !w) return; e.stopPropagation(); hush(); label(); explain(e.target.closest('[data-part]'), w[0], w[1]); });
  await Promise.all([reading(), habre(), drops(), apps()]);
  tell();
  bytes('ne').then(() => bytes('en')).catch(() => {});  // so that the page speaks when the internet goes
})();
