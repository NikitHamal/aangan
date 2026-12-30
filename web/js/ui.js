// Small pieces every screen uses. They match ui.kt on Android and ui.rs on Windows by name and by behaviour.
import { state, t } from './state.js';

let fieldSeq = 0;

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const k in props) {
    const v = props[k];
    if (k.startsWith('aria-') && typeof v === 'boolean') { node.setAttribute(k, v ? 'true' : 'false'); continue; }
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class' || k === 'role' || k.includes('-') || k === 'for' || k === 'lang') node.setAttribute(k, v === true ? '' : v);
    else if (k === 'style') Object.entries(v).forEach(([a, b]) => node.style.setProperty(a, b));
    else node[k] = v;
  }
  node.append(...children.flat(3).filter(c => c != null && c !== false));
  return node;
}

let icons = {};
export const loadIcons = async url => { icons = (await (await fetch(url)).json()).icons; };
const NS = 'http://www.w3.org/2000/svg';
export function icon(name) {
  const svg = document.createElementNS(NS, 'svg'), at = (cx, cy, r, a) => [cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)];
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'icon');
  const line = d => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.append(p); };
  for (const [kind, ...n] of icons[name] || []) {
    if (kind === 'L') line('M' + n[0] + ' ' + n[1] + 'L' + n.slice(2).join(' '));
    else if (kind === 'B') line(`M${n[0]} ${n[1]}C${n.slice(2).join(' ')}`);
    else if (kind === 'C') line(`M${n[0] - n[2]} ${n[1]}a${n[2]} ${n[2]} 0 1 0 ${n[2] * 2} 0a${n[2]} ${n[2]} 0 1 0 ${-n[2] * 2} 0`);
    else if (kind === 'R') { const [x, y, w, h, r] = n; line(`M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`); }
    else if (kind === 'A') { const [cx, cy, r, a, b] = n, p = at(cx, cy, r, a), q = at(cx, cy, r, b); line(`M${p.join(' ')}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${q.join(' ')}`); }
  }
  return svg;
}

export const button = (label, onclick, { kind = 'plain', icon: i, ...rest } = {}) =>
  el('button', { type: 'button', class: 'button ' + kind, onclick, ...rest }, i && icon(i), el('span', {}, label));
export const iconButton = (i, label, onclick, rest = {}) =>
  el('button', { type: 'button', class: 'icon-button', 'aria-label': label, title: label, onclick, ...rest }, icon(i));

export const uid = (prefix = 'f') => `${prefix}-${++fieldSeq}`;
/** Labeled form field with explicit label[for] -> input[id] binding. */
export function field(label, input, { id, note, class: cls = '' } = {}) {
  const fid = id || input.id || uid('f');
  input.id = fid;
  return el('div', { class: cls ? 'field ' + cls : 'field' }, el('label', { for: fid }, label), input, note && el('p', { class: 'fine' }, note));
}

/** One choice out of a few. The chosen one is filled and rounder. */
export function choice(options, chosen, onpick, { label, kind = 'segments' } = {}) {
  const group = el('div', { class: kind, role: 'radiogroup', 'aria-label': label });
  const pick = (value, focus) => {
    [...group.children].forEach((b, i) => { const on = options[i].value === value; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
    onpick(value);
  };
  options.forEach((o, i) => group.append(el('button', {
    type: 'button', role: 'radio', 'aria-checked': String(o.value === chosen), tabIndex: o.value === chosen || (i === 0 && !options.some(x => x.value === chosen)) ? 0 : -1, 'aria-label': o.name, title: o.name, lang: o.lang,
    onclick: () => pick(o.value),
    onkeydown: e => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (step) { e.preventDefault(); e.stopPropagation(); pick(options[(i + step + options.length) % options.length].value, true); }
    },
  }, o.view ? o.view() : o.label)));
  group.pick = value => [...group.children].forEach((b, i) => { b.setAttribute('aria-checked', String(options[i].value === value)); b.tabIndex = options[i].value === value ? 0 : -1; });
  return group;
}

export const calm = () => !!state.calm || matchMedia('(prefers-reduced-motion:reduce)').matches;
export const ease = 'cubic-bezier(.2,.8,.2,1)';
export const move = (node, frames, ms = 450, options = {}) => (calm() || !node.animate ? { finished: Promise.resolve() } : node.animate(frames, { duration: ms, easing: ease, fill: 'both', ...options }));
/** Lets children come in one after the other. */
export const stagger = (nodes, ms = 40) => [...nodes].forEach((n, i) => move(n, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], 500, { delay: Math.min(i, 12) * ms, fill: 'backwards' }));

/** Guard for Alt+Shift keyboard shortcuts (WCAG 2.1.4). */
export function isShortcut(e, key) {
  if (!e || e.isComposing || !e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return false;
  if (e.target?.closest?.('input,textarea,select,[contenteditable="true"],dialog')) return false;
  return (e.code === key || e.key.toLowerCase() === key.toLowerCase());
}

/** Moves focus reliably to a dynamic target without jumping scroll unexpectedly. */
export function moveFocus(node) {
  if (!node || typeof node.focus !== 'function') return;
  if (!node.hasAttribute?.('tabindex') && !/^(BUTTON|A|INPUT|TEXTAREA|SELECT)$/.test(node.tagName || '')) node.setAttribute('tabindex', '-1');
  requestAnimationFrame(() => { if (node.isConnected) node.focus({ preventScroll: true }); });
}

let livePolite, liveAssertive;
function ensureLive() {
  if (!livePolite && typeof document !== 'undefined' && document.body) {
    livePolite = el('div', { class: 'sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    liveAssertive = el('div', { class: 'sr-only', role: 'alert', 'aria-live': 'assertive', 'aria-atomic': 'true' });
    document.body.append(livePolite, liveAssertive);
  }
}
/** Announces a status message via persistent polite/assertive live regions. */
export function announce(text, assertive = false) {
  ensureLive();
  const region = assertive ? liveAssertive : livePolite;
  if (!region) return;
  region.textContent = '';
  requestAnimationFrame(() => { region.textContent = text; });
}

let note;
/** A short message at the bottom of the screen. */
export function say(text, assertive = false) {
  announce(text, assertive);
  note?.remove();
  const me = note = el('div', { class: 'note', 'aria-hidden': 'true' }, text);
  document.body.append(me);
  move(me, [{ opacity: 0, transform: 'translate(-50%,20px)' }, { opacity: 1, transform: 'translate(-50%,0)' }], 350);
  setTimeout(() => me.remove(), 5000);
}

/** Updates a progressbar element with WCAG 4.1.2 value attributes. */
export function setProgress(node, fraction, label) {
  if (!node) return;
  const pct = Math.max(0, Math.min(100, Math.round((fraction || 0) * 100)));
  node.setAttribute('role', 'progressbar');
  node.setAttribute('aria-valuemin', '0');
  node.setAttribute('aria-valuemax', '100');
  node.setAttribute('aria-valuenow', String(pct));
  if (label) node.setAttribute('aria-label', label);
  node.style.setProperty('--part', fraction || 0);
}

/** Shared accessible hotspot overlay button for scanned pages (>=24px target). */
export function hotspot(box, w, h, label, onclick) {
  return el('button', {
    type: 'button',
    class: 'hotspot',
    'aria-label': label,
    style: { left: box[0] / w * 100 + '%', top: box[1] / h * 100 + '%', width: box[2] / w * 100 + '%', height: box[3] / h * 100 + '%' },
    onclick,
  });
}

/** A panel over the page. Focuses its primary input on open and restores opener focus on close. */
export function sheet(title, ...content) {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const box = el('dialog', { class: 'sheet', 'aria-label': title }, el('header', {}, el('h2', {}, title), iconButton('close', t('close'), () => box.close())), ...content);
  box.addEventListener('click', e => { if (e.target === box) box.close(); });
  document.body.append(box);
  box.showModal ? box.showModal() : box.setAttribute('open', '');
  const primary = box.querySelector('input:not([type=hidden]),textarea');
  if (primary) primary.focus();
  box.done = new Promise(r => box.addEventListener('close', () => {
    box.remove();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    r();
  }));
  return box;
}

export function saveFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer:coarse)').matches) return navigator.share({ files: [file] }).catch(() => {});
  const url = URL.createObjectURL(blob), a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export const pickFile = accept => new Promise(resolve => {
  const input = el('input', { type: 'file', accept, onchange: () => resolve(input.files[0]) });
  input.click();
});
