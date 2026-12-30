// The look of the app, version 2: its stylesheet, the logo, the plants of the word garden and the printed pictures. Every screen that
// needs css/look.css imports this file, so an old copy of the app never meets the new styles, or the other way round.
import { el } from './ui.js';
const NS = 'http://www.w3.org/2000/svg';

const sheet = el('link', { rel: 'stylesheet', href: new URL('../css/look.css', import.meta.url).href });
/** Settles when the styles are here. */
export const ready = new Promise(r => { sheet.onload = sheet.onerror = r; document.head ? document.head.append(sheet) : r(); });

/** The logo: the letter a, made of a yard wall, an open book and the sun. */
export function brand() {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'logo');
  for (const [part, d] of [
    ['wall', 'M26 59V41A15 15 0 0 1 41 26H59A15 15 0 0 1 74 41V59H90V40A30 30 0 0 0 60 10H40A30 30 0 0 0 10 40V59Z'], ['sun', 'M38.5 43.5a11.5 11.5 0 1 0 23 0a11.5 11.5 0 1 0 -23 0z'],
    ['book', 'M10 56C25 51.5 42 52.5 48.7 63.3V90H40A30 30 0 0 1 10 60ZM90 56C75 51.5 58 52.5 51.3 63.3V90H84A6 6 0 0 0 90 84Z']]) { const p = document.createElementNS(NS, 'path'); p.setAttribute('class', 'm-' + part); p.setAttribute('d', d); svg.append(p); }
  return svg;
}
/** How often a saved word was remembered, as a plant: a seed, then a leaf more each time, then a flower. */
export function sprout(step) {
  const svg = document.createElementNS(NS, 'svg'), add = (part, d) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('class', 'p-' + part); p.setAttribute('d', d); svg.append(p); };
  svg.setAttribute('viewBox', '0 0 48 64'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'sprout');
  const top = 42 - step * 6.4;
  add('stem', `M24 46Q${step % 2 ? 21 : 27} ${(46 + top) / 2} 24 ${top}`);
  for (let i = 0; i <= Math.min(step, 4); i++) { const y = 41 - i * 6.2, s = i % 2 ? 1 : -1, r = 11 - i; add('leaf', `M24 ${y}q${s * r * .3} ${-r * .8} ${s * r} ${-r * .72}q${-s * r * .1} ${r * .86} ${-s * r} ${r * .72}z`); }
  if (step === 5) for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, x = 24 + 4.6 * Math.cos(a), y = top + 4.6 * Math.sin(a); add('petal', `M${x - 3.4} ${y}a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0z`); }
  if (step > 3) add('heart', `M21 ${top}a3 3 0 1 0 6 0a3 3 0 1 0 -6 0z`);
  add('pot', 'M12 45h24v5h-2l-2.4 12h-15.2l-2.4-12h-2z');
  return svg;
}

// ---- Printed pictures
// The printed pictures of the app. One worker draws them, once each, at the size they are shown, and goes away when it has nothing
// left to do. Where no worker can run, the coloured ground stays empty: a picture here never carries anything that the words do not say.
const base = new URL('../ink/', import.meta.url), SCRIPTS = ['press', 'parts', 'flora', 'plate-steps', 'plate-tools', 'plate-app'];
const waiting = new Map(), done = new Map();
let worker, rest, seq = 0, broken = false;

function draw(job) {
  const key = Object.values(job).join();
  if (done.has(key)) return done.get(key);
  const made = new Promise((yes, no) => {
    if (broken || !self.Worker) return no();
    clearTimeout(rest);
    if (!worker) {
      worker = new Worker(new URL('worker.js', base));
      const stop = () => { broken = true; waiting.forEach(w => w[1]()); waiting.clear(); };
      worker.onerror = stop;
      worker.onmessage = ({ data }) => {
        if (data.type === 'init') return data.ok || stop();
        const w = waiting.get(data.id); waiting.delete(data.id);
        data.ok ? w[0](data) : w[1]();
        if (!waiting.size) rest = setTimeout(() => { worker.terminate(); worker = null; }, 15000);
      };
      worker.postMessage({ type: 'init', models: [], scripts: SCRIPTS.map(n => new URL(n + '.js', base).href) });
    }
    waiting.set(++seq, [yes, no]);
    worker.postMessage({ type: 'render', id: seq, ...job });
  });
  if (done.size > 24) done.delete(done.keys().next().value);
  done.set(key, made); made.catch(() => done.delete(key));
  return made;
}

// Each picture is also kept ready, in two sizes (tools/plates.cjs makes them). It lies under the canvas and is there at once; the drawing
// for the exact size takes its place when it is done.
const KEPT = new URL('../art/plates/', import.meta.url), SMALL = { 'b-scan': 500, 'growing-en': 380, 'growing-ne': 380, 't-dict': 380 };
const isDark = () => document.documentElement.dataset?.theme === 'dark';
const keptUrl = (scene, width) => { const name = scene.replace(':', '-'); return new URL(`${name}${width <= (SMALL[name] || 280) ? '-s' : ''}-${isDark() ? 'dark' : 'light'}.webp`, KEPT).href; };
if (self.Image && self.innerWidth) for (const [scene, part] of [['b-scan', innerWidth < 761 ? .6 : .3], ...['b-file', 'b-link', 'b-write', 'c-water', 'c-place', 'c-parts'].map(s => [s, innerWidth < 761 ? .23 : .13])]) new Image().src = keptUrl(scene, innerWidth * part * Math.min(2, self.devicePixelRatio || 1));

/** A canvas with one of the pictures. It is drawn again when its size or the theme changes. */
export function plate(scene, tall = 640 / 720) {
  const canvas = el('canvas', { class: 'plate', 'aria-hidden': 'true', style: { 'aspect-ratio': String(1 / tall) } });
  let had = '';
  const show = async () => {
    const dpr = Math.min(2, self.devicePixelRatio || 1), width = Math.round(canvas.clientWidth * dpr), height = Math.round(canvas.clientHeight * dpr), dark = isDark();
    const now = [width, height, dark].join();
    if (width < 40 || height < 40 || now === had) return;
    if (!had || had.endsWith('true') !== dark) { canvas.classList.remove('ready'); canvas.width = canvas.width; canvas.style.backgroundImage = `url("${keptUrl(scene, width)}")`; }
    had = now;
    try {
      const p = await draw({ scene, dark, width, height, dot: Math.max(1, Math.min(Math.round(dpr), Math.floor(width / 520))) }), cell = p.dot;
      if (had !== now) return;
      const print = new ImageData(new Uint8ClampedArray(p.pixels), p.width, p.height), c = canvas.getContext('2d');
      canvas.width = p.width * cell; canvas.height = p.height * cell;
      if (cell === 1) c.putImageData(print, 0, 0);
      else { const small = el('canvas', { width: p.width, height: p.height }); small.getContext('2d').putImageData(print, 0, 0); c.imageSmoothingEnabled = false; c.drawImage(small, 0, 0, canvas.width, canvas.height); }
      canvas.classList.add('ready');
    } catch { /* the ground stays plain */ }
  };
  let first = true, wait;
  const later = () => { if (first) { first = false; show(); } else { clearTimeout(wait); wait = setTimeout(show, 160); } };
  if (self.ResizeObserver) new ResizeObserver(later).observe(canvas); else setTimeout(show, 100);
  if (self.MutationObserver) new MutationObserver(show).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return canvas;
}
