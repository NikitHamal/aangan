// The teacher's board. New lines and strokes are drawn in one after the other; what is there stays still.
import { calm, el, icon, move } from './ui.js';
import { langOf } from '../engine/shared/page.js';
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, props) => { const n = document.createElementNS(NS, tag); for (const k in props) n.setAttribute(k, props[k]); return n; };

function drawing({ shapes, h }, live) {
  const s = svg('svg', { viewBox: `-2 -2 104 ${h + 4}`, class: 'drawn' });
  let wait = 0;
  for (const x of shapes) {
    const tone = x.colour ? ' ' + x.colour : '';
    for (const d of x.d) {
      const p = svg('path', { d: `M${d[0]} ${d[1]}C${d.slice(2).join(' ')}`, class: (x.full ? 'full' : x.dash ? 'dash' : '') + tone });
      s.append(p);
      if (live && !calm()) {
        const long = x.dash || x.full ? 0 : Math.max(1, p.getTotalLength?.() || 60), ms = Math.min(700, 160 + long * 5);
        if (long) { p.style.strokeDasharray = long; const a = p.animate([{ strokeDashoffset: long }, { strokeDashoffset: 0 }], { duration: ms, delay: wait, fill: 'backwards', easing: 'ease-in-out' }); a.onfinish = () => { p.style.strokeDasharray = ''; }; } else move(p, [{ opacity: 0 }, { opacity: 1 }], 250, { delay: wait, fill: 'backwards' });
        wait += ms * .8;
      }
    }
    if (x.text) { const w = svg('text', { x: x.x, y: x.y, class: tone.trim() }); w.textContent = x.text; s.append(w); if (live) move(w, [{ opacity: 0 }, { opacity: 1 }], 300, { delay: wait, fill: 'backwards' }); wait += 90; }
  }
  return s;
}
export function boardView() {
  const title = el('h2'), list = el('div', { class: 'lines' }), view = el('div', { class: 'board' }, title, list);
  let had = null, count = 0;
  /** Shows the board as it is now. live is false for one that was written earlier. */
  view.show = (board, live = true) => {
    if (board === had) return;
    if (!had || board.turn !== had.turn || board.items.length < count) { list.replaceChildren(); count = 0; }
    title.textContent = board.title; title.hidden = !board.title; if (board.title) title.lang = langOf(board.title);
    board.items.slice(count).forEach((x, i) => {
      const row = x.kind === 'drawing' ? drawing(x, live) : el('p', { class: 'line on-' + x.kind, lang: langOf(x.text) }, x.kind === 'step' ? el('b', {}, x.n) : x.kind === 'answer' ? icon('check') : null, el('span', {}, x.text));
      list.append(row);
      if (live && x.kind !== 'drawing') move(row, [{ opacity: 0, transform: 'translateY(12px)', clipPath: 'inset(0 100% 0 0)' }, { opacity: 1, transform: 'none', clipPath: 'inset(0 0 0 0)' }], 620, { delay: i * 260, fill: 'backwards' });
    });
    count = board.items.length; had = board;
    if (live) requestAnimationFrame(() => view.scrollTo?.({ top: view.scrollHeight, behavior: calm() ? 'auto' : 'smooth' }));
  };
  return view;
}
