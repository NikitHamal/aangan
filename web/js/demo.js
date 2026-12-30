// The demo page. Each model is downloaded when it is first tried, runs in its own worker on this device, and is timed as it runs.
import { langOf } from '../engine/shared/page.js';
import { el } from './ui.js';
import { begin, digits, lang, retell, sign, t, tell } from './site.js';
import * as sound from './sound.js';
import * as tools from './tools.js';
import { en, lines, ne } from './demo-ne.js';

const $ = id => document.getElementById(id), all = (q, n = document) => [...n.querySelectorAll(q)], at = p => new URL('../' + p, import.meta.url);
const mb = n => digits((n / 1e6).toFixed(1)) + ' MB', secs = ms => t('took', (ms / 1000).toFixed(ms < 9950 ? 1 : 0)), css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const plates = () => { for (const c of all('canvas[data-plate]')) c.dataset.plate = c.dataset.plate.replace(/:(en|ne)\b/, ':' + lang); };
begin({ en, ne, first: plates, leave: () => { sound.stop(); mic?.drop(); }, rows: () => [{ icon: sign('M5 12h14m-6-6 6 6-6 6'), label: t('open'), run: () => document.querySelector('.onward a').click() }] });

/** A main button: it brings the model the first time, says how far it is, and then does the work. work() may give what the note says. */
const makers = {};
function main(id, key, work) {
  const b = $(id + '-go'), name = b.querySelector('span'), size = b.querySelector('small'), note = $(id + '-note'), tool = async () => (id === 'voice' ? tools.activeVoice() : id);
  const me = (makers[id] = { state: '', busy: false, say: () => {}, note: f => { me.say = f; note.textContent = f(); } });
  const show = (text, part) => { me.state = text; name.textContent = text ? text() : t(key); b.style.setProperty('--p', part ?? 0); b.classList.toggle('coming', part !== undefined); };
  const weigh = async () => { const it = await tool(), found = (await tools.list()).find(x => x.id === it); size.textContent = !found || await tools.has(it) ? '' : mb(found.size); };
  me.open = async () => {
    const it = await tool();
    me.fresh = !await tools.has(it); if (me.fresh) { size.textContent = ''; show(() => t('getting', 0), 0); await tools.get(it, p => show(() => t('getting', Math.round(p * 100)), p)); navigator.storage?.persist?.().catch(() => {}); }
  };
  me.run = async (what = work) => {
    if (me.busy) return; me.busy = true; b.setAttribute('aria-busy', 'true'); me.note(() => '');
    try { await me.open(); show(() => t('busy')); await what({ show, note: me.note }); }
    catch (e) { console.error(e); const kind = e?.kind ? 'fail.' + e.kind : e?.name === 'NotAllowedError' || e?.name === 'NotFoundError' ? 'ear.denied' : 'fail'; me.note(() => t(kind)); }
    finally { me.busy = false; b.removeAttribute('aria-busy'); show(''); weigh().catch(() => {}); }
  };
  b.onclick = () => { sound.unlock(); if (me.press?.()) return; me.run(); };
  retell.push(() => { name.textContent = me.state ? me.state() : t(key); note.textContent = me.say?.() ?? ''; weigh().catch(() => {}); });
  me.show = show; return me;
}

// ---- TransliterationLM. After the first press it writes along with every letter.
{
  const box = $('keys-in'), out = $('keys-out'), others = $('keys-others'), chosen = new Map(); let live = false, turn = 0, later = 0;
  const grow = () => { box.style.height = 'auto'; box.style.height = box.scrollHeight + 'px'; };
  const write = async note => {
    const me = ++turn, text = box.value.trim(), from = performance.now(), whole = text ? await Promise.all(text.split('\n').map(l => (l.trim() ? tools.convert(l) : ''))) : []; if (me !== turn) return;
    const took = Math.max(1, Math.round(performance.now() - from)), romans = text.split(/\s+/), words = whole.join(' ').split(/\s+/).filter(Boolean), even = romans.length === words.length;
    others.replaceChildren(); out.replaceChildren(...words.flatMap((w, i) => [even && /[a-z]/i.test(romans[i]) ? el('button', { type: 'button', onclick: e => spell(e.currentTarget, romans[i]) }, chosen.get(romans[i]) ?? w) : w, ' ']));
    if (text) note(() => t('keys.done', took));
  };
  const spell = async (b, roman) => {
    const word = roman.replace(/[^a-z']+$/i, ''), end = roman.slice(word.length).replace('.', '।'), was = b.getAttribute('aria-expanded') === 'true';
    all('[aria-expanded]', out).forEach(x => x.removeAttribute('aria-expanded')); others.replaceChildren(); if (was) return;
    b.setAttribute('aria-expanded', 'true'); const list = await tools.choices(word); if (b.getAttribute('aria-expanded') !== 'true') return;
    others.replaceChildren(...list.slice(0, 6).map(w => el('button', { type: 'button', lang: 'ne', 'aria-pressed': String(w + end === b.textContent), onclick: e => { b.textContent = w + end; chosen.set(roman, w + end); [...others.children].forEach(x => x.setAttribute('aria-pressed', String(x === e.currentTarget))); } }, w)));
  };
  const me = main('keys', 'keys.go', async ({ note }) => { await tools.warm('keys'); await write(note); live = true; $('keys-go').hidden = true; });
  box.oninput = () => { grow(); clearTimeout(later); if (live) later = setTimeout(() => write(me.note).catch(e => { console.error(e); me.note(() => t('fail')); }), 90); };
  box.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !live) { e.preventDefault(); me.run(); } };
  document.fonts?.ready.then(grow); addEventListener('resize', grow, { passive: true });
  tools.has('keys').then(yes => { if (yes) new IntersectionObserver((r, o) => { if (r.some(x => x.isIntersecting)) { o.disconnect(); me.run(); } }).observe(box); });
}

// ---- Glyph OCR. A box is drawn round each line as it is read; pointing at a line shows where it stands.
{
  const photo = $('eye-photo'), list = $('eye-lines'), svg = $('eye-boxes'), NS = svg.namespaceURI; let own = null;
  const mark = (i, on) => { svg.children[i]?.classList.toggle('on', on); list.children[i]?.classList.toggle('on', on); };
  const read = async ({ show, note }) => {
    own ??= await createImageBitmap(await (await fetch(at('art/sample.jpg'))).blob());
    const sw = own.width, sh = own.height, k = Math.min(1, 1700 / Math.max(sw, sh)), w = Math.round(sw * k), h = Math.round(sh * k);
    const c = el('canvas', { width: w, height: h }), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(own, 0, 0, w, h);
    svg.replaceChildren(); list.replaceChildren(); svg.setAttribute('viewBox', `0 0 ${w} ${h}`); show(() => t('starting')); await tools.warm('eye'); show(() => t('busy'));
    const from = performance.now(), seen = new Set();
    const put = found => found.forEach((l, i) => {
      if (seen.has(l)) return; seen.add(l);
      const [bx, by, bw, bh] = l.b, r = document.createElementNS(NS, 'rect'), pad = bh * .06; for (const [n, v] of Object.entries({ x: bx - pad, y: by - pad, width: bw + pad * 2, height: bh + pad * 2, rx: bh * .22 })) r.setAttribute(n, v);
      svg.insertBefore(r, svg.children[i] || null);
      list.insertBefore(el('li', { onpointerenter: e => mark([...list.children].indexOf(e.currentTarget), true), onpointerleave: e => mark([...list.children].indexOf(e.currentTarget), false) }, l.t), list.children[i] || null);
    });
    const all = await tools.readPage(x.getImageData(0, 0, w, h).data.buffer, w, h, (found, total, done) => { put(found); show(() => t('eye.busy', done + '/' + total), done / total); });
    put(all); const took = performance.now() - from; note(all.length ? () => t('eye.done', all.length) + secs(took) : () => t('eye.none'));
  };
  const me = main('eye', 'eye.go', read);
  $('eye-file').onchange = async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file || me.busy) return;
    try { own = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { return me.note(() => t('eye.none')); }
    const c = el('canvas', { width: own.width, height: own.height }), k = Math.min(1, 1200 / Math.max(own.width, own.height)); c.width = own.width * k; c.height = own.height * k; c.getContext('2d').drawImage(own, 0, 0, c.width, c.height);
    photo.querySelector('img,canvas').replaceWith(c); me.run();
  };
  retell.push(() => { const i = photo.querySelector('img'); if (i) i.alt = t('eye.alt'); });
}

/** Draws bars of sound, bright up to `part`. */
function bars(canvas, values, part = 1, ink = '--ink') {
  const k = Math.min(devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight, c = canvas.getContext('2d'), step = 5, n = Math.floor(w / step);
  if (!w) return; if (canvas.width !== Math.round(w * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); }
  c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, w, h); const on = css(ink), off = css('--ink3');
  for (let i = 0; i < n; i++) { const v = values(i / n, i, n), y = Math.max(2, v * (h - 4)); c.globalAlpha = i / n < part ? 1 : .38; c.fillStyle = i / n < part ? on : off; c.beginPath(); c.roundRect ? c.roundRect(i * step, (h - y) / 2, 3, y, 1.5) : c.rect(i * step, (h - y) / 2, 3, y); c.fill(); }
}
/** How loud a sound is along its length, from 0 to 1. */
function loudness(wave, many = 240) { const out = new Float32Array(many), size = wave.length / many; let top = 1e-4; for (let i = 0; i < many; i++) { let s = 0, n = 0; for (let j = Math.floor(i * size); j < (i + 1) * size; j += 4) { s += wave[j] * wave[j]; n++; } out[i] = Math.sqrt(s / Math.max(1, n)); top = Math.max(top, out[i]); } return p => out[Math.min(many - 1, Math.floor(p * many))] / top; }

// ---- Sakhiya
{
  const box = $('voice-in'), words = $('voice-words'), wave = $('voice-wave'), picks = [...$('voice-picks').children]; let pick = '', shape = () => .06, playing = false;
  const flat = () => { shape = () => .06; bars(wave, shape, 0); };
  const choose = (k, focus) => { pick = k; picks.forEach(b => { const on = b.dataset.say === k; b.setAttribute('aria-checked', String(on)); b.tabIndex = on || (!k && b === picks[0]) ? 0 : -1; if (on && focus) b.focus(); }); if (k) { box.value = lines[k]; box.lang = k === 'en' ? 'en' : 'ne'; } flat(); };
  picks.forEach((b, i) => { b.onclick = () => { sound.stop(); choose(b.dataset.say); }; b.onkeydown = e => { const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1 }[e.key]; if (to !== undefined) { e.preventDefault(); sound.stop(); choose(picks[(to + picks.length) % picks.length].dataset.say, true); } }; });
  box.oninput = () => choose('');
  const shut = () => { playing = false; words.hidden = true; box.hidden = false; };
  const me = main('voice', 'voice.go', async ({ show, note }) => {
    const text = box.value.trim().replace(/\s+/g, ' '); if (!text) return box.focus();
    show(() => t('starting')); await tools.warm(await tools.activeVoice()); show(() => t('busy'));
    const from = performance.now(), s = await tools.say(text, langOf(text), $('voice-slow').checked ? .8 : 1), took = performance.now() - from; if (!s.wav.length) return;
    const all = text.split(' ').map(w => el('span', {}, w)), long = s.wav.length / s.rate; words.lang = box.lang; words.replaceChildren(...all.flatMap(w => [w, ' '])); words.hidden = false; box.hidden = true;
    shape = loudness(s.wav); note(() => t('voice.done', long.toFixed(1)) + secs(took)); playing = true; show(() => t('stop'));
    const begun = performance.now(), run = () => { if (!playing) return; bars(wave, shape, (performance.now() - begun) / 1000 / long); requestAnimationFrame(run); }; run();
    try { await sound.playSpeech(s, w => all.forEach((x, i) => { x.className = i === w ? 'now' : i < w ? 'said' : ''; })); } finally { shut(); bars(wave, shape, 1); }
  });
  me.press = () => { if (playing) { sound.stop(); return true; } };
  words.onclick = () => { sound.stop(); };
  let last = ''; retell.push(() => { if (last !== lang && (!last || pick === last)) choose(lang); last = lang; bars(wave, shape, playing ? 0 : 1); });
  new ResizeObserver(() => { if (!playing) bars(wave, shape, 1); }).observe(wave);
}

// ---- Shrota. The microphone is open only while the button says so.
let mic = null;
{
  const strip = $('ear-strip'), out = $('ear-out'), said = $('ear-said'), MOST = 20; let shape = () => .06, live = [], next = 0;
  const idle = () => bars(strip, shape, 1);
  const hear = async (wave, note, show) => {
    show(() => t('starting')); await tools.warm('ear'); show(() => t('busy')); shape = loudness(wave); idle();
    const long = wave.length / 16000, from = performance.now(), text = long > .3 ? (await tools.dictate(wave)).trim() : '', took = performance.now() - from;
    out.textContent = text; note(text ? () => t('ear.done', long.toFixed(1)) + secs(took) : () => t('ear.empty'));
  };
  const me = main('ear', 'ear.go', async ({ show, note }) => {
    if (me.fresh) return note(() => t('ear.ready'));  // the download took a while: they say when to begin
    sound.stop(); out.textContent = ''; said.hidden = true; live = [];
    let end; const over = new Promise(r => { end = r; }), rec = await sound.record({ most: MOST, onQuiet: () => end(true), onLevel: v => { live.push(Math.min(1, .06 + v * 1.4)); bars(strip, (p, i, n) => live[live.length - n + i] ?? .06, 1); } });
    mic = { end: () => end(true), drop: () => end(false) }; show(() => t('ear.stop')); note(() => t('ear.listening'));
    const use = await over; mic = null; const wave = rec.stop(); if (use) await hear(wave, note, show); else { shape = () => .06; idle(); note(() => ''); }
  });
  me.press = () => { if (mic) { mic.end(); return true; } };
  // A sentence of the lesson that the front page reads, played while it is being heard. The next press takes the next one.
  $('ear-sample').onclick = () => { sound.unlock(); if (mic || me.busy) return; me.run(async ({ show, note }) => {
    said.hidden = true; out.textContent = '';
    const [beats, file] = await Promise.all([fetch(at('art/lesson.json')).then(r => r.json()), fetch(at('art/lesson-ne.mp3')).then(r => r.arrayBuffer())]), { ne: words, neAt: [a, b] } = beats.beats[next++ % beats.beats.length];
    const whole = await new OfflineAudioContext(1, 16000, 16000).decodeAudioData(file), wave = whole.getChannelData(0).slice(Math.max(0, Math.round((a - .05) * 16000)), Math.round((b + .1) * 16000)), copy = wave.slice();
    shape = loudness(wave); idle(); sound.playSpeech({ wav: copy, rate: 16000, marks: [] });
    await hear(wave, note, show); said.replaceChildren(el('span', {}, t('ear.said')), el('span', { lang: 'ne' }, words), ' ', el('small', {}, t('ear.synthetic'))); said.hidden = false;
  }); };
  retell.push(() => { said.hidden = true; idle(); }); new ResizeObserver(() => { if (!mic) idle(); }).observe(strip);
  addEventListener('pagehide', () => mic?.drop()); document.addEventListener('visibilitychange', () => { if (document.hidden) mic?.drop(); });
}

globalThis.InkPress.mount(); tell(); document.querySelector('.theme').addEventListener('click', () => setTimeout(() => retell.forEach(f => f())));
fetch(at('downloads/downloads.json')).then(r => r.json()).then(d => { const say = () => { $('version').textContent = t('version', d.version); }; retell.push(say); say(); }).catch(() => {});
