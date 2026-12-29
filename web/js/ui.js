// Small pieces every screen uses. They match ui.kt on Android and ui.rs on Windows by name and by behaviour.
import { t } from './state.js';

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const k in props) {
    const v = props[k];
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

/** The four steps from home language to school language, drawn as two bars that trade places. */
export function bridge(step, onpick) {
  const bars = n => () => el('span', { class: 'bars s' + n }, el('i'), el('i'));
  return choice([1, 2, 3, 4].map(n => ({ value: n, name: t('step.' + n), view: bars(n) })), step, onpick, { label: t('bridge.title'), kind: 'segments bridge' });
}

export const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
export const ease = 'cubic-bezier(.2,.8,.2,1)';
export const move = (node, frames, ms = 450, options = {}) => (calm() || !node.animate ? { finished: Promise.resolve() } : node.animate(frames, { duration: ms, easing: ease, fill: 'both', ...options }));
/** Lets children come in one after the other. */
export const stagger = (nodes, ms = 40) => [...nodes].forEach((n, i) => move(n, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], 500, { delay: Math.min(i, 12) * ms, fill: 'backwards' }));

let note, noteTimer;
/** A short message at the bottom of the screen, with an optional action button. */
export function say(text, action) {
  clearTimeout(noteTimer);
  note?.remove();
  let done = false;
  const me = note = el('div', { class: 'note' + (action ? ' has-action' : ''), role: 'status', 'aria-live': 'polite' },
    action ? el('span', {}, text) : text,
    action && el('button', { type: 'button', class: 'note-action', onclick: () => {
      if (done) return;
      done = true;
      clearTimeout(noteTimer);
      me.remove();
      if (note === me) note = null;
      action.on();
    } }, action.label));
  document.body.append(me);
  move(me, [{ opacity: 0, transform: 'translate(-50%,20px)' }, { opacity: 1, transform: 'translate(-50%,0)' }], 350);
  noteTimer = setTimeout(() => { if (note === me) { me.remove(); note = null; } }, 5000);
}

/** A panel over the page. Resolves when it closes. */
export function sheet(title, ...content) {
  const box = el('dialog', { class: 'sheet', 'aria-label': title }, el('header', {}, el('h2', {}, title), iconButton('close', t('close'), () => box.close())), ...content);
  box.addEventListener('click', e => { if (e.target === box) box.close(); });
  document.body.append(box);
  box.showModal ? box.showModal() : box.setAttribute('open', '');
  box.done = new Promise(r => box.addEventListener('close', () => { box.remove(); r(); }));
  return box;
}

/** Asks before doing something that cannot be undone. Resolves true only on confirmation. */
export function confirm(title, body, yes) {
  let ok = false;
  const b = sheet(title, el('p', { class: 'lead' }, body), el('div', { class: 'actions' }, button(yes, () => { ok = true; b.close(); }, { kind: 'danger' }), button(t('cancel'), () => b.close())));
  return b.done.then(() => ok);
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
