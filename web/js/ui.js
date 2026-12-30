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

/** Labeled form field with explicit label[for] -> input[id] binding. */
export function field(label, input, { id, note } = {}) {
  const fid = id || input.id || ('f-' + ++fieldSeq);
  input.id = fid;
  return el('div', { class: 'field' }, el('label', { for: fid }, label), input, note && el('p', { class: 'fine' }, note));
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

const HOTSPOT_MIN = 24, HOTSPOT_GAP = 0.5;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const hitTarget = node => {
  const raw = parseFloat(getComputedStyle(node).getPropertyValue('--cs-hit'));
  return Number.isFinite(raw) && raw >= HOTSPOT_MIN ? raw : 44;
};

/**
 * Shared accessible hotspot overlay for scanned textbook pages.
 * Renders semantic <button type="button" class="hotspot"> targets with separated
 * visual highlights (.hotspot-mark), >=24x24 CSS px hit areas, symmetric vertical
 * collision spacing, and expansion toward --cs-hit (44px) when vertical room allows.
 */
export function pageHotspots(container, { w, h, items = [], label, onpick } = {}) {
  if (!container || !w || !h) return { nodes: new Map(), layout() {}, destroy() {} };
  const entries = [], nodes = new Map();
  items.forEach((item, index) => {
    const b = item?.b;
    if (!b || b.length < 4) return;
    const mark = el('span', { class: 'hotspot-mark', 'aria-hidden': 'true' });
    const aria = typeof label === 'function' ? label(item, index) : (item.label || t('page.hotspot.n', { n: index + 1 }));
    const btn = el('button', {
      type: 'button',
      class: 'hotspot',
      'aria-label': aria,
      style: {
        left: b[0] / w * 100 + '%',
        top: b[1] / h * 100 + '%',
        width: b[2] / w * 100 + '%',
        height: b[3] / h * 100 + '%',
      },
      onclick: () => onpick?.(item, btn, index),
    }, mark);
    container.append(btn);
    entries.push({ item, index, b, btn, mark });
    nodes.set(item, btn);
  });

  const layout = () => {
    const W = container.clientWidth, H = container.clientHeight;
    if (!W || !H || !entries.length) return;
    const ideal = hitTarget(container);
    const boxes = entries.map(e => {
      const vx = e.b[0] / w * W, vy = e.b[1] / h * H, vw = e.b[2] / w * W, vh = e.b[3] / h * H;
      const hitW = Math.min(W, Math.max(vw, HOTSPOT_MIN));
      const hitLeft = clamp(vx + vw / 2 - hitW / 2, 0, Math.max(0, W - hitW));
      const minH = Math.max(vh, HOTSPOT_MIN);
      const top = clamp(vy + vh / 2 - minH / 2, 0, Math.max(0, H - minH));
      return { e, vx, vy, vw, vh, hitLeft, hitW, hitRight: hitLeft + hitW, minH, top, bottom: top + minH };
    }).sort((a, b) => (a.vy + a.vh / 2) - (b.vy + b.vh / 2) || a.vx - b.vx);

    const overlapX = (a, b) => a.hitLeft < b.hitRight && b.hitLeft < a.hitRight;

    // 1. Symmetric pairwise relaxation to distribute vertical offsets evenly when crowded.
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          if (!overlapX(a, b)) continue;
          const overlap = (a.bottom + HOTSPOT_GAP) - b.top;
          if (overlap > 0) {
            const shift = overlap / 2;
            a.top -= shift; a.bottom -= shift;
            b.top += shift; b.bottom += shift;
            moved = true;
          }
        }
      }
      if (!moved) break;
    }

    // 2. Clamp within [0, H] and enforce strict non-overlap with forward/backward sweeps.
    for (let i = 0; i < boxes.length; i++) {
      const cur = boxes[i];
      if (cur.top < 0) { cur.top = 0; cur.bottom = cur.minH; }
      for (let j = 0; j < i; j++) {
        if (!overlapX(boxes[j], cur)) continue;
        const limit = boxes[j].bottom + HOTSPOT_GAP;
        if (cur.top < limit) { cur.top = limit; cur.bottom = cur.top + cur.minH; }
      }
    }
    for (let i = boxes.length - 1; i >= 0; i--) {
      const cur = boxes[i];
      if (cur.bottom > H) { cur.bottom = H; cur.top = cur.bottom - cur.minH; }
      for (let k = i + 1; k < boxes.length; k++) {
        if (!overlapX(cur, boxes[k])) continue;
        const limit = boxes[k].top - HOTSPOT_GAP;
        if (cur.bottom > limit) { cur.bottom = limit; cur.top = cur.bottom - cur.minH; }
      }
    }
    for (let i = 0; i < boxes.length; i++) {
      const cur = boxes[i];
      if (cur.top < 0) { cur.top = 0; cur.bottom = cur.minH; }
      for (let j = 0; j < i; j++) {
        if (!overlapX(boxes[j], cur)) continue;
        const limit = boxes[j].bottom + HOTSPOT_GAP;
        if (cur.top < limit) { cur.top = limit; cur.bottom = cur.top + cur.minH; }
      }
    }

    // 3. Expand uncrowded targets symmetrically toward --cs-hit (44px) within neighbor midpoints.
    const snap = boxes.map(b => ({ top: b.top, bottom: b.bottom }));
    for (let i = 0; i < boxes.length; i++) {
      const cur = boxes[i], wantH = Math.max(cur.minH, ideal);
      let prevB = 0, nextT = H, hasPrev = false, hasNext = false;
      for (let j = 0; j < i; j++) if (overlapX(boxes[j], cur) && snap[j].bottom > prevB) { prevB = snap[j].bottom; hasPrev = true; }
      for (let k = i + 1; k < boxes.length; k++) if (overlapX(cur, boxes[k]) && snap[k].top < nextT) { nextT = snap[k].top; hasNext = true; }
      const minTop = hasPrev ? (prevB + snap[i].top + HOTSPOT_GAP) / 2 : 0;
      const maxBottom = hasNext ? (snap[i].bottom + nextT - HOTSPOT_GAP) / 2 : H;
      const extra = Math.max(0, wantH - cur.minH);
      const roomUp = Math.max(0, snap[i].top - minTop), roomDown = Math.max(0, maxBottom - snap[i].bottom);
      const up = Math.min(roomUp, extra / 2 + Math.max(0, extra / 2 - roomDown));
      const down = Math.min(roomDown, extra / 2 + Math.max(0, extra / 2 - roomUp));
      const finalTop = snap[i].top - up, finalH = cur.minH + up + down;

      const s = cur.e.btn.style;
      s.left = cur.hitLeft + 'px';
      s.top = finalTop + 'px';
      s.width = cur.hitW + 'px';
      s.height = finalH + 'px';

      const ms = cur.e.mark.style;
      ms.left = (cur.vx - cur.hitLeft) + 'px';
      ms.top = (cur.vy - finalTop) + 'px';
      ms.width = cur.vw + 'px';
      ms.height = cur.vh + 'px';
    }
  };

  let ro = null, timer = 0;
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => { timer = 0; layout(); }, 60);
  };
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(layout);
    ro.observe(container);
  } else {
    addEventListener('resize', schedule);
  }
  layout();

  return {
    nodes,
    layout,
    destroy() {
      ro?.disconnect();
      if (!ro) removeEventListener('resize', schedule);
      clearTimeout(timer);
      entries.forEach(e => e.btn.remove());
    },
  };
}
