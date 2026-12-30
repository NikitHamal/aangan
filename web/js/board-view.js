// The board on the screen: the teacher's drawings come in stroke by stroke, and the reader can draw on them, zoom and keep them.
import { calm, el, iconButton, move, sheet, button } from './ui.js';
import { langOf } from '../engine/shared/page.js';
import { photo } from './board.js';
import { t } from './state.js';
const NS = 'http://www.w3.org/2000/svg', COLOURS = ['', 'red', 'blue', 'green'];
const svg = (tag, props) => { const n = document.createElementNS(NS, tag); for (const k in props) n.setAttribute(k, props[k]); return n; };
const path = d => d.map(s => `M${s[0]} ${s[1]}C${s.slice(2).join(' ')}`).join('');
const reach = d => { let n = 0; for (let i = 2; i + 5 < d.length; i += 6) n += Math.hypot(d[i] - d[i - 2], d[i + 1] - d[i - 1]) + Math.hypot(d[i + 2] - d[i], d[i + 3] - d[i + 1]) + Math.hypot(d[i + 4] - d[i + 2], d[i + 5] - d[i + 3]); return n; };

function draw(m, live) {
  const tone = m.c ? ' c-' + m.c : '';
  if (m.k === 'words') {
    const n = svg('text', { x: m.x, y: m.y, 'font-size': m.size, 'text-anchor': m.al ? (m.al === 1 ? 'end' : 'middle') : 'start', class: 'b-words' + tone, lang: langOf(m.text) }); n.textContent = m.text;
    if (live) move(n, [{ opacity: 0, clipPath: 'inset(-30% 100% -30% -10%)' }, { opacity: 1, clipPath: 'inset(-30% -10% -30% -10%)' }], m.ms, { delay: m.at, fill: 'backwards', easing: 'linear' });
    return n;
  }
  const n = svg('path', { d: path(m.d), class: (m.k === 'fill' ? (m.tone ? 'b-tone' : 'b-full') : 'b-line') + tone, ...(m.w && { 'stroke-width': m.w }), ...(m.dash && { 'stroke-dasharray': '5 6' }) });
  if (!live) return n;
  if (m.k === 'fill' || m.dash) { if (m.ms) move(n, [{ opacity: 0 }, { opacity: 1 }], m.ms, { delay: m.at, fill: 'backwards' }); return n; }
  const long = Math.ceil(Math.max(...m.d.map(reach))) + 2;  // the strokes of one thing are drawn at the same time
  n.style.strokeDasharray = `${long} ${long}`;
  const done = () => { n.style.strokeDasharray = ''; }, a = move(n, [{ strokeDashoffset: long, opacity: 0, offset: 0 }, { opacity: 1, offset: .01 }, { strokeDashoffset: 0, opacity: 1, offset: 1 }], m.ms, { delay: m.at, fill: 'backwards', easing: 'ease-in-out' });
  a.finished.then(done, done); return n;
}
/**
 * The board. hands: { drawn(), look(), big() } are given in a call, where the reader may draw. drawn is told when they paused,
 * look asks the teacher to look, and big() makes the board fill the screen or not.
 */
export function boardView(board, hands = null) {
  const title = el('h2'), art = svg('svg', { class: 'b-art', role: 'img' }), sheetOf = el('div', { class: 'b-sheet' }, art), scroll = el('div', { class: 'b-scroll', tabIndex: 0 }, sheetOf), bar = el('div', { class: 'b-bar' }), view = el('div', { class: 'board' }, el('header', {}, title, bar), scroll);
  let zoom = 1, tool = '', ink = '', most = 0, pause = 0, big = false;
  // As large as its place allows, all of it in sight if that needs no shrinking. It keeps its size while the pen is out.
  let kept = 1;
  const base = () => {
    const across = (scroll.clientWidth ? scroll.clientWidth - 18 : board.w) / board.w;
    if (!tool || kept > across) kept = Math.max(.4, Math.min(hands ? 1.7 : 1.35, across, hands && scroll.clientHeight ? Math.max(1, (scroll.clientHeight - 12) / (board.h + 6)) : 9));
    return kept;
  }, scale = () => base() * zoom;
  const size = () => {
    const k = scale(), room = tool ? Math.max(board.h + 160, scroll.clientHeight / k - 2) : board.h + 6; most = Math.max(tool ? most : 0, room);
    art.setAttribute('viewBox', `0 0 ${board.w} ${most}`); art.style.width = board.w * k + 'px'; art.style.height = most * k + 'px';
  };
  const watch = new ResizeObserver(size); watch.observe(scroll);
  let zoomOutBtn = null, zoomInBtn = null;
  const clampScroll = () => {
    const maxLeft = Math.max(0, scroll.scrollWidth - scroll.clientWidth), maxTop = Math.max(0, scroll.scrollHeight - scroll.clientHeight);
    scroll.scrollLeft = Math.max(0, Math.min(maxLeft, scroll.scrollLeft));
    scroll.scrollTop = Math.max(0, Math.min(maxTop, scroll.scrollTop));
  };
  const syncZoomButtons = () => {
    if (zoomOutBtn) zoomOutBtn.disabled = zoom <= 1.001;
    if (zoomInBtn) zoomInBtn.disabled = zoom >= 4.999;
  };
  const setZoom = (next, cx = scroll.clientWidth / 2, cy = scroll.clientHeight / 2) => {
    const clamped = Math.max(1, Math.min(5, Math.round(next * 1000) / 1000));
    if (clamped === zoom) { clampScroll(); syncZoomButtons(); return; }
    const was = scale(), px = (scroll.scrollLeft + cx) / was, py = (scroll.scrollTop + cy) / was;
    zoom = clamped; size();
    const now = scale();
    scroll.scrollLeft = px * now - cx; scroll.scrollTop = py * now - cy;
    clampScroll(); syncZoomButtons();
  };
  const zoomBy = k => setZoom(zoom * k);
  const show = r => {
    const live = !r.old && !calm(), name = board.data?.title || '';
    if (title.textContent !== name) { title.textContent = name; if (name) title.lang = langOf(name); }
    if (r.gone === 'all') { art.replaceChildren(); most = 0; } else for (const id of r.gone || []) art.querySelectorAll(`[data-e="${id}"]`).forEach(n => n.remove());
    for (const m of r.add) { const n = draw(m, live); n.dataset.e = m.e; art.append(n); }
    view.classList.toggle('empty', !board.had);
    art.setAttribute('aria-label', (board.spoken || '').trim() || t(board.had ? 'board.drawing' : 'board.empty'));
    size();
    const mine = r.add[0]?.mine;
    if (live && r.add.length && !mine) requestAnimationFrame(() => { const y = Math.min(...r.add.map(m => (m.k === 'words' ? m.y - m.size : Math.min(...m.d.map(d => d[1]))))) * scale(); const end = board.h * scale() - scroll.clientHeight + 10; scroll.scrollTo?.({ top: Math.max(0, Math.min(end, y - 12)), left: 0, behavior: 'smooth' }); });
  };
  const paused = () => { clearTimeout(pause); pause = setTimeout(() => hands?.drawn(), 1200); };

  // The pen. Two fingers zoom and move the board, also while the pen is out.
  const at = e => { const b = art.getBoundingClientRect(), k = scale(); return [Math.round((e.clientX - b.left) / k * 10) / 10, Math.round((e.clientY - b.top) / k * 10) / 10]; };
  let stroke = null, wet = null, fingers = new Map(), pinch = null;
  const drop = () => { wet?.remove(); stroke = wet = null; };
  scroll.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') { fingers.set(e.pointerId, e); if (fingers.size === 2) { drop(); const [a, b] = [...fingers.values()], r = scroll.getBoundingClientRect(), x = (a.clientX + b.clientX) / 2 - r.left, y = (a.clientY + b.clientY) / 2 - r.top; pinch = { far: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), zoom, x: (scroll.scrollLeft + x) / scale(), y: (scroll.scrollTop + y) / scale() }; return; } }
    const kind = tool || (hands && e.pointerType === 'pen' && 'pen'); if (!kind || e.button || pinch) return;
    e.preventDefault(); if (!tool) choose('pen'); try { scroll.setPointerCapture(e.pointerId); } catch { /* it went already */ }
    stroke = { id: e.pointerId, p: at(e), rub: kind === 'rub' };
    if (stroke.rub) board.change('rub', { x: stroke.p[0], y: stroke.p[1], r: 12 / scale() }); else { wet = svg('polyline', { class: 'b-line' + (ink ? ' c-' + ink : ''), 'stroke-width': 3.6, points: stroke.p.join(' ') }); art.append(wet); }
  });
  scroll.addEventListener('pointermove', e => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, e);
    if (pinch && fingers.size > 1) { const [a, b] = [...fingers.values()], r = scroll.getBoundingClientRect(); zoom = Math.max(1, Math.min(5, pinch.zoom * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.far)); size(); scroll.scrollLeft = pinch.x * scale() - (a.clientX + b.clientX) / 2 + r.left; scroll.scrollTop = pinch.y * scale() - (a.clientY + b.clientY) / 2 + r.top; clampScroll(); syncZoomButtons(); return; }
    if (stroke?.id !== e.pointerId) return;
    for (const x of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const [a, b] = at(x), p = stroke.p, n = p.length; if (Math.hypot(a - p[n - 2], b - p[n - 1]) < 1.2) continue; p.push(a, b); if (stroke.rub) board.change('rub', { x: a, y: b, r: 12 / scale() }); }
    wet?.setAttribute('points', stroke.p.join(' '));
  });
  const up = e => {
    fingers.delete(e.pointerId); if (!fingers.size) pinch = null;
    if (stroke?.id !== e.pointerId) return;
    const { p, rub } = stroke, was = wet; stroke = wet = null;
    if (e.type === 'pointercancel') was?.remove(); else { if (!rub) board.change('ink', { p, ink, w: 3.4 }).then(() => was.remove(), () => was.remove()); paused(); }
  };
  scroll.addEventListener('pointerup', up); scroll.addEventListener('pointercancel', up);
  scroll.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); const r = scroll.getBoundingClientRect(); setZoom(zoom * Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  scroll.addEventListener('keydown', e => {
    if (hands && (e.ctrlKey || e.metaKey) && !e.altKey && e.key === 'z') { e.preventDefault(); board.change('undo'); paused(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target?.closest?.('input,textarea,dialog,[contenteditable="true"]')) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.25); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(1 / 1.25); }
    else if (e.key === '0') { e.preventDefault(); setZoom(1); }
  });

  const give = (blob, name) => { const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  const keep = () => {
    const name = (board.data?.title || t('call.board')).replace(/[\\/:*?"<>|]+/g, ' ').trim();
    const box = sheet(t('board.save'), el('div', { class: 'form' },
      button(t('board.picture'), async () => { box.close(); (await photo(board, 2400)).toBlob(b => give(b, name + '.png'), 'image/png'); }, { icon: 'image' }),
      button(t('board.file'), async () => { box.close(); give(new Blob([await board.file()], { type: 'application/json' }), name + '.excalidraw'); }, { icon: 'shapes' })));
  };
  const choose = to => { tool = to; view.dataset.tool = to; if (!to) most = 0; size(); bars(); };
  const bars = () => {
    const pick = (i, key, f, on) => iconButton(i, t(key), f, on === undefined ? {} : { 'aria-pressed': on });
    zoomOutBtn = iconButton('zoom-out', t('board.zoom.out'), () => zoomBy(1 / 1.25));
    zoomInBtn = iconButton('zoom-in', t('board.zoom.in'), () => zoomBy(1.25));
    const zoomControls = [zoomOutBtn, zoomInBtn];
    bar.replaceChildren(...(!hands ? [pick('download', 'board.save', keep), ...zoomControls] : !tool ? [pick('pen', 'board.pen', () => choose('pen')), ...(board.had ? [pick('eye', 'board.look', () => hands.look()), pick('download', 'board.save', keep)] : []), pick(big ? 'smaller' : 'bigger', big ? 'board.smaller' : 'board.bigger', () => { big = !big; hands.big(big); bars(); }), ...zoomControls]
      : [...COLOURS.map(c => el('button', { type: 'button', class: 'b-dot' + (c ? ' c-' + c : ''), 'aria-label': t('board.ink.' + (c || 'dark')), 'aria-pressed': tool === 'pen' && ink === c, onclick: () => { ink = c; choose('pen'); } }, el('i'))), pick('rub', 'board.rub', () => choose('rub'), tool === 'rub'), pick('undo', 'board.undo', () => { board.change('undo'); paused(); }), pick('check', 'board.done', () => choose('')), ...zoomControls]));
    syncZoomButtons();
  };
  let had = null;
  const unwatch = board.watch(r => { show(r); if (had !== board.had) { had = board.had; if (!tool) bars(); } });
  show({ add: board.marks, gone: 'all', old: true }); if (!board.marks.length) board.ready().catch(() => {}); bars();
  view.pen = () => choose('pen'); view.close = () => { unwatch(); watch.disconnect(); clearTimeout(pause); };
  return view;
}
