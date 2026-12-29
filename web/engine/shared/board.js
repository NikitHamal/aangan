// The board. It keeps things the way Excalidraw does, as a list of boxes, lines, words and pen strokes, and draws them in the same
// hand with Rough.js and perfect-freehand. The apps get finished strokes to paint one after the other. No screen here.
//   board: { v, title, turn, w, y, n, a, els }: w is the width it was made for, y where the next thing goes. It is plain JSON.
//   mark:  { e, k: 'line' | 'fill' | 'words', c, at, ms, … }: e is the thing it belongs to, c its colour, at and ms when it is drawn.
//          line: d (strokes: a start point and then cubic curves of six numbers), w, dash.  fill: d, tone (pale) or not.  words: x, y, text, size, al.
import rough from './rough.js';
import { getStroke } from './freehand.js';
import pictures from './pictures.js';
import { isSum, label, plain, setSum, wide, wrap } from './chalk.js';
import { bounds, draw, KINDS } from './draw.js';
import { HOW } from './how.js';
const LINE = 1.36, FULL = 900, round = v => Math.round(v * 10) / 10;
export const newBoard = (wide = 340) => ({ v: 2, title: '', turn: 0, w: Math.round(Math.max(270, Math.min(720, wide))), y: 0, n: 0, a: 0, els: [] });

const rows = v => (Array.isArray(v) ? v.join('\n') : String(v ?? '')).replace(/```\w*/g, '').split(/\n|\\n|;(?=\s|$)/).filter(r => r.trim());
const put = (b, els, dx = 0, dy = 0) => { for (const e of els) { const id = 'e' + b.n++; for (const k of ['group', 'from', 'to']) if (e[k]) e[k] = b.a + ':' + e[k]; b.els.push({ ...e, id, a: b.a, s: 1 + (b.n * 7919) % 100003, ...(e.p ? { p: e.p.map((v, i) => round(v + (i % 2 ? dy : dx))) } : { x: round(e.x + dx), y: round(e.y + dy) }) }); } };
const words = (x, y, lines, size, more) => ({ t: 'words', x, y, lines, size, al: 0, ...more });

/** Words or a sum from x on, at most `most` wide. Gives the things and how high they are. */
function written(text, x, y, size, most, ink = '') {
  if (!isSum(text)) { const l = wrap(text, size, most); return { els: [words(x, y + size, l, size, { ink })], h: l.length * size * LINE + size * .1 }; }
  const els = []; let at = y;
  for (const row of setSum(text, size, most)) {
    const base = at + Math.max(row.up, size * .82) + size * .12;
    for (const p of row.parts) els.push(p.line ? { t: 'line', p: p.line.map((v, i) => v + (i % 2 ? base : x)), calm: true, fine: true, ink } : words(x + p.x, base + p.y, [p.text], p.size, { ink }));
    at = base + Math.max(row.down, size * .3) + size * .22;
  }
  els.filter(e => e.t === 'words').forEach((e, i) => { e.say = i ? '' : text; });  // read out as one sum
  return { els, h: at - y };
}
function row(raw, W, y) {
  const s = raw.trim(), step = s.match(/^([\d०-९]{1,2})[.)।]\s+(.*)$/), sign = s.match(/^([=!?])\s*(.+)$/);
  if (step) { const r = written(plain(step[2]), 42, y, 20, W - 42); return { els: [{ t: 'oval', x: 0, y: y - 1, w: 30, h: 30, ink: 'blue', fill: 'blue' }, words(15, y + 20, [step[1]], 17, { al: .5, ink: 'blue' }), ...r.els], h: Math.max(31, r.h) }; }
  if (sign?.[1] === '=') { const text = plain(sign[2]); return written(text, 8, y, 25, W - 8); }
  if (sign) {
    const good = sign[1] === '!', ink = good ? 'green' : 'gold', r = written(plain(sign[2]), 48, y + 10, 21, W - 62, ink), h = Math.max(46, r.h + 20), right = Math.max(...bounds(r.els).slice(2, 3)) + 16, down = (h - 20 - r.h) / 2;
    for (const e of r.els) { if (e.p) e.p = e.p.map((v, i) => v + (i % 2 ? down : 0)); else e.y += down; }
    const m = y + h / 2; return { els: [{ t: 'box', x: 0, y, w: Math.min(W, Math.max(120, right)), h, ink, fill: ink }, good ? { t: 'line', p: [15, m, 22, m + 7, 35, m - 9], ink, calm: true, bold: true } : words(25, m + 9, ['?'], 27, { al: .5, ink, say: '' }), ...r.els], h };
  }
  const l = label(s.replace(/^[-*•]\s+/, '')), dot = /^[-*•]\s/.test(s), r = written(l.text, l.pic ? 44 : dot ? 20 : 0, y, 20, W - (l.pic ? 44 : dot ? 20 : 0), l.ink);
  return { els: [...(l.pic ? [{ t: 'pic', name: l.pic, x: 0, y: y - 4, size: 34, ink: l.ink }] : dot ? [{ t: 'oval', x: 3, y: y + 10, w: 7, h: 7, ink: l.ink || 'red', fill: l.ink || 'red', solid: true }] : []), ...r.els], h: Math.max(l.pic ? 32 : 0, r.h) };
}
const low = b => b.els.filter(e => e.t === 'ink').reduce((y, e) => Math.max(y, ...e.p.filter((_, i) => i % 2).map(v => v + 10)), b.y);

/**
 * Changes a board and gives { board, add, gone, said }: the new marks, the ids of things that went ('all' for every one), and what
 * the teacher is told. what: board (clear, title, lines), draw (clear, title, kind, rows), ink (p, ink, w), rub (x, y, r), undo.
 */
export function change(was, what, given = {}, wide) {
  let b = was?.v === 2 ? { ...was, els: [...was.els] } : newBoard(wide), gone = [], says = '';
  if (what === 'ink') {
    const p = given.p.map(round); if (p.length < 2) return { board: b, add: [], gone, said: '', h: low(b) };
    put(b, [{ t: 'ink', p, ink: given.ink || '', w: given.w || 3.4 }]); const e = b.els[b.els.length - 1]; b.a++;
    return { board: b, add: time(marks(e), 0, 0), gone, said: '', h: low(b) };
  }
  if (what === 'rub' || what === 'undo') {
    const mine = b.els.filter(e => e.t === 'ink'), out = what === 'undo' ? mine.slice(-1) : mine.filter(e => near(e.p, given.x, given.y, (given.r || 10) + e.w));
    gone = out.map(e => e.id); b.els = b.els.filter(e => !gone.includes(e.id)); return { board: b, add: [], gone, said: '', h: low(b) };
  }
  const clear = given.clear === true || given.clear === 'true', first = b.els.length;
  if (clear || !was) { b = { ...newBoard(wide || b.w), turn: clear ? b.turn + 1 : b.turn, n: b.n, a: b.a }; if (clear) gone = 'all'; }
  if (b.els.length > FULL) return { board: b, add: [], gone, said: { error: 'The board is full. Clear it first.' }, h: low(b) };
  const start = clear ? 0 : first, title = label(given.title).text;
  b.y = b.els.length ? low(b) : 0; if (b.y) b.y += 18;
  if (title && (!b.title || what === 'board')) b.title = title;
  else if (title && title !== b.title) { const r = written(title, 0, b.y, 21, b.w); put(b, r.els); b.y += r.h + 8; }
  for (const raw of rows(given.lines)) { const r = row(raw, b.w, b.y); put(b, r.els); b.y += r.h + 13; }
  const pictured = rows(given.rows ?? given.drawing);
  if (pictured.length) {
    const kind = String(given.kind || (given.drawing ? 'sketch' : '')).toLowerCase(), r = draw(kind, pictured, b.w);
    if (r) { if (rows(given.lines).length) b.y += 6; put(b, r.els, 0, b.y); b.y += r.h + 13; says = `Drawn: ${r.said}.${r.bad.length ? ` These rows made no sense and are missing: ${r.bad.slice(0, 4).join(' / ')}. ${r.kind}: ${HOW[r.kind]}.` : ''}`; }
    else says = { error: `Nothing was drawn, the rows made no sense. ${HOW[kind] ? kind + ': ' + HOW[kind] : 'Kinds: ' + KINDS.join(', ')}.` };
  } else if (what === 'draw') says = { error: 'Nothing was drawn: rows was empty.' };
  b.y = b.els.length ? round(Math.max(0, b.y - 13)) : 0; b.a++;
  let at = 0; const add = [];
  for (const e of b.els.slice(start)) { const m = marks(e); add.push(...time(m, at, 0)); at = m.reduce((t, x) => Math.max(t, x.at + x.ms * (x.k === 'words' ? .55 : .8)), at); }
  // A long drawing is drawn faster, so that he does not talk past it
  const last = Math.max(1, ...add.map(m => m.at + m.ms)), k = Math.min(1, 4600 / last); for (const m of add) { m.at = Math.round(m.at * k); m.ms = Math.round(m.ms * k); }
  return { board: b, add, gone, said: says || 'On the board.', h: low(b) };
}
/** What stands on a board, for someone who hears it instead of seeing it. */
export const spoken = b => [b.title, ...b.els.filter(e => e.t === 'words').map(e => e.say ?? e.lines.join(' '))].filter(Boolean).join('. ');
/** Every mark of a board that was made before, all there at once. Boards of the first version only had lines of words. */
export function paint(b, wide) {
  if (b?.v !== 2) { const r = change(null, 'board', { title: b?.title, lines: (b?.items || []).filter(i => i.text).map(i => ({ step: i.n + '. ', sum: '= ', answer: '! ', ask: '? ' }[i.kind] || '') + i.text).join('\n') }, wide); return { board: r.board, add: r.add.map(m => ({ ...m, at: 0, ms: 0 })), h: r.h }; }
  return { board: b, add: b.els.flatMap(e => marks(e).map(m => ({ ...m, at: 0, ms: 0 }))), h: low(b) };
}
function near(p, x, y, r) { for (let i = 0; i < p.length; i += 2) { const [a, b, c, d] = [p[i], p[i + 1], p[i + 2] ?? p[i], p[i + 3] ?? p[i + 1]], n = (c - a) ** 2 + (d - b) ** 2, t = n ? Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / n)) : 0; if (Math.hypot(x - a - t * (c - a), y - b - t * (d - b)) < r) return true; } return false; }

// How a thing becomes marks
const gen = rough.generator(), K = .5523;
const ring = (x, y, rx, ry) => [x + rx, y, x + rx, y + K * ry, x + K * rx, y + ry, x, y + ry, x - K * rx, y + ry, x - rx, y + K * ry, x - rx, y, x - rx, y - K * ry, x - K * rx, y - ry, x, y - ry, x + K * rx, y - ry, x + rx, y - K * ry, x + rx, y];
const straight = p => { const d = [p[0], p[1]]; for (let i = 2; i < p.length; i += 2) { const [a, b, c, e] = [p[i - 2], p[i - 1], p[i], p[i + 1]]; d.push(a + (c - a) / 3, b + (e - b) / 3, a + (c - a) * 2 / 3, b + (e - b) * 2 / 3, c, e); } return d; };
const shut = p => straight([...p, p[0], p[1]]);
const two = p => { const o = []; for (let i = 0; i < p.length; i += 2) o.push([p[i], p[i + 1]]); return o; };
function strokes(drawable, type = 'path') {
  const out = [];
  for (const set of drawable.sets) if (set.type === type) for (const { op, data } of set.ops) {
    if (op === 'move') out.push(data.slice(0, 2)); else { const s = out[out.length - 1], n = s.length; if (op === 'bcurveTo') s.push(...data); else s.push(...straight([s[n - 2], s[n - 1], ...data]).slice(2)); }
  }
  return out.filter(s => s.length > 2).map(s => s.map(round));
}
const corner = e => (e.sharp ? 0 : Math.min(12, e.w / 4, e.h / 4));
const rounded = ({ x, y, w, h }, r) => `M${x + r} ${y}L${x + w - r} ${y}C${x + w - r * .45} ${y} ${x + w} ${y + r * .45} ${x + w} ${y + r}L${x + w} ${y + h - r}C${x + w} ${y + h - r * .45} ${x + w - r * .45} ${y + h} ${x + w - r} ${y + h}L${x + r} ${y + h}C${x + r * .45} ${y + h} ${x} ${y + h - r * .45} ${x} ${y + h - r}L${x} ${y + r}C${x} ${y + r * .45} ${x + r * .45} ${y} ${x + r} ${y}Z`;
const roundedFill = ({ x, y, w, h }, r) => { const l = (a, b, c, d) => straight([a, b, c, d]).slice(2); return [x + r, y, ...l(x + r, y, x + w - r, y), x + w - r * .45, y, x + w, y + r * .45, x + w, y + r, ...l(x + w, y + r, x + w, y + h - r), x + w, y + h - r * .45, x + w - r * .45, y + h, x + w - r, y + h, ...l(x + w - r, y + h, x + r, y + h), x + r * .45, y + h, x, y + h - r * .45, x, y + h - r, ...l(x, y + h - r, x, y + r), x, y + r * .45, x + r * .45, y, x + r, y]; };
const points = e => (e.t === 'diamond' ? [e.x + e.w / 2, e.y, e.x + e.w, e.y + e.h / 2, e.x + e.w / 2, e.y + e.h, e.x, e.y + e.h / 2] : [e.x, e.y, e.x + e.w, e.y, e.x + e.w, e.y + e.h, e.x, e.y + e.h]);
const flat = e => (e.t === 'oval' ? ring(e.x + e.w / 2, e.y + e.h / 2, e.w / 2, e.h / 2) : e.t === 'box' && corner(e) ? roundedFill(e, corner(e)) : shut(e.p || points(e))).map(round);

function marks(e) {
  const o = { seed: e.s, roughness: e.calm ? .45 : 1, bowing: e.calm ? .6 : 1, strokeWidth: 1, disableMultiStroke: !!e.fine }, c = e.ink || '', w = e.bold ? 2.7 : e.fine ? 1.05 : 1.7, out = [], add = (k, x) => out.push({ e: e.id, k, c, ...x });
  if (e.t === 'words') { e.lines.forEach((text, i) => add('words', { x: e.x, y: round(e.y + i * e.size * LINE), text, size: e.size, al: e.al })); return out; }
  if (e.t === 'blank') { add('fill', { c: 'ground', d: [flat(e)] }); return out; }
  if (e.t === 'ink') { add('fill', { d: [inked(e)], mine: true }); return out; }
  if (e.t === 'pic') { const k = e.size / 24; add('line', { w: Math.max(1.2, Math.min(2.4, k * 1.15)), d: pictures[e.name].flatMap((s, i) => strokes(gen.path('M' + s.map((v, j) => (j === 2 ? 'C' : ' ') + round(v * k + (j % 2 ? e.y : e.x))).join(''), { ...o, seed: e.s + i, roughness: .5, disableMultiStroke: true }))) }); return out; }
  if (e.t === 'line') {
    const p = two(e.p), curve = e.curve && p.length > 2; add('line', { w, d: strokes(curve ? gen.curve(p, { ...o, roughness: o.roughness * .5 }) : gen.linearPath(p, o)), ...(e.dash && { dash: true, d: strokes(curve ? gen.curve(p, { ...o, roughness: .3, disableMultiStroke: true }) : gen.linearPath(p, { ...o, roughness: .3, disableMultiStroke: true })) }) });
    const n = p.length, long = Math.hypot(p[n - 1][0] - p[0][0], p[n - 1][1] - p[0][1]), head = Math.min(11, Math.max(6, long * .45)), tip = (a, b) => { const t = Math.atan2(b[1] - a[1], b[0] - a[0]), h = s => [b[0] - head * Math.cos(t + s), b[1] - head * Math.sin(t + s)]; add('line', { w, d: strokes(gen.linearPath([h(.44), b, h(-.44)], { ...o, roughness: .5, disableMultiStroke: true })) }); };
    if (e.arrow) { tip(p[n - 2], p[n - 1]); if (e.arrow === 'both') tip(p[1], p[0]); }
    return out;
  }
  if (e.fill && e.shade !== 'lines') add('fill', { c: e.fill === 'ink' ? '' : e.fill, d: [flat(e)], ...(!e.solid && { tone: true }) });
  if (e.fill && e.shade === 'lines') { add('fill', { c: e.fill, d: [flat(e)], tone: true }); add('line', { c: e.fill, w: 1.1, d: strokes(gen.polygon(two(e.p || points(e)), { ...o, fill: '#000', fillStyle: 'hachure', hachureGap: 6.5, fillWeight: 1, stroke: 'none', hachureAngle: -45 }), 'fillSketch') }); }
  if (!e.plain && !(e.solid && e.w < 16)) add('line', { w, d: strokes(e.t === 'oval' ? gen.ellipse(e.x + e.w / 2, e.y + e.h / 2, e.w, e.h, o) : e.t === 'box' && corner(e) ? gen.path(rounded(e, corner(e)), { ...o, preserveVertices: true, roughness: o.roughness * .75 }) : gen.polygon(two(e.p || points(e)), { ...o, roughness: Math.min(o.roughness, .8) })) });
  return out;
}
/** A pen stroke that is thinner where the hand is fast, as one outline. */
function inked(e) {
  const p = getStroke(two(e.p), { size: e.w * 1.5, thinning: .55, smoothing: .5, streamline: .4, simulatePressure: true, last: true }); if (p.length < 3) return ring(e.p[0], e.p[1], e.w * .7, e.w * .7).map(round);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; let at = mid(p[p.length - 1], p[0]); const d = [...at];
  p.forEach((q, i) => { const to = mid(q, p[(i + 1) % p.length]); d.push(at[0] + (q[0] - at[0]) * 2 / 3, at[1] + (q[1] - at[1]) * 2 / 3, to[0] + (q[0] - to[0]) * 2 / 3, to[1] + (q[1] - to[1]) * 2 / 3, ...to); at = to; });
  return d.map(round);
}
const long = d => { let n = 0; for (let i = 2; i + 5 < d.length; i += 6) n += Math.hypot(d[i + 4] - d[i - 2], d[i + 5] - d[i - 1]); return n; };
function time(all, from, ink) {
  let at = from; for (const m of all) { if (m.k === 'words') { m.at = at; m.ms = Math.min(520, 120 + m.text.length * 17); at += m.ms * .6; } else if (m.k === 'line') { m.at = at; m.ms = Math.min(620, 90 + m.d.reduce((n, d) => n + long(d), 0) * .9); at += m.ms * .8; } else { m.at = at; m.ms = m.mine ? 0 : 260; at += m.mine ? 0 : 40; } }
  return all;
}

/** The board as a file that Excalidraw opens, with every box, arrow and word as its own thing. */
export function excalidraw(b) {
  const INK = { '': '#1e1e1e', red: '#a3384e', green: '#2c6741', blue: '#1c3276', gold: '#9a5e08', grey: '#676873', faint: '#dedfe5' }, TONE = { red: '#fbe5e6', green: '#e4f0e3', blue: '#dde5f8', gold: '#fcf0d5' }, out = [], first = {}, frames = {};
  for (const e of b.els) if (e.group && e.t !== 'words' && e.t !== 'pic') frames[e.group] = e.id;
  const base = (e, type, x, y, width, height) => { const o = { id: e.id, type, x: round(x), y: round(y), width: round(width), height: round(height), angle: 0, strokeColor: INK[e.ink || ''], backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: e.bold ? 2 : 1, strokeStyle: e.dash ? 'dashed' : 'solid', roughness: e.calm ? 0 : 1, opacity: 100, seed: e.s, version: 1, versionNonce: e.s, index: null, isDeleted: false, groupIds: [], frameId: null, roundness: null, boundElements: [], updated: 1, link: null, locked: false }; out.push(o); return o; };
  const lines = (e, type, p, more) => { const x = p[0], y = p[1], q = two(p).map(([a, c]) => [round(a - x), round(c - y)]), xs = q.map(v => v[0]), ys = q.map(v => v[1]); return Object.assign(base(e, type, x, y, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)), { points: q, ...more }); };
  const curve = { type: 2 }, ends = { lastCommittedPoint: null, startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: null };
  for (const e of [...(b.title ? [words(0, -26, [b.title], 28, { id: 'title', s: 7 })] : []), ...b.els]) {
    const fill = e.fill && { backgroundColor: e.solid ? INK[e.fill] || INK[''] : e.shade ? INK[e.fill] : TONE[e.fill] || 'transparent', fillStyle: e.shade ? 'hachure' : 'solid' };
    if (e.t === 'words') {
      // Its letters are wider than ours
      const text = e.lines.join('\n'), w = Math.max(...e.lines.map(l => wide(l, e.size))) * 1.12, h = e.lines.length * e.size * LINE, box = frames[e.group];
      Object.assign(base(e, 'text', e.x - w * e.al, e.y - e.size * .98, w, h), { fontSize: round(e.size * .88), fontFamily: 5, text, originalText: text, textAlign: { 0: 'left', .5: 'center', 1: 'right' }[e.al], verticalAlign: box ? 'middle' : 'top', containerId: box || null, autoResize: true, lineHeight: LINE / .88 });
      if (box) out.find(o => o.id === box).boundElements.push({ id: e.id, type: 'text' });
    } else if (e.t === 'blank') Object.assign(base(e, 'rectangle', e.x, e.y, e.w, e.h), { strokeColor: 'transparent', backgroundColor: '#ffffff' });
    else if (e.t === 'box' || e.t === 'oval' || e.t === 'diamond') { Object.assign(base(e, { box: 'rectangle', oval: 'ellipse', diamond: 'diamond' }[e.t], e.x, e.y, e.w, e.h), fill, e.t === 'box' && !e.sharp && { roundness: { type: 3 } }); if (e.group) first[e.group] = e.id; }
    else if (e.t === 'line') { const a = first[e.from] || null, z = first[e.to] || null, o = lines(e, e.arrow ? 'arrow' : 'line', e.p, { ...ends, roundness: e.curve ? curve : null, ...(e.arrow && { endArrowhead: 'arrow', startArrowhead: e.arrow === 'both' ? 'arrow' : null, elbowed: false }) }); if (e.arrow) { const bind = id => (id ? { elementId: id, focus: 0, gap: 4 } : null); o.startBinding = bind(a); o.endBinding = bind(z); for (const id of [a, z]) if (id) out.find(x => x.id === id).boundElements.push({ id: e.id, type: 'arrow' }); } }
    else if (e.t === 'area') lines(e, 'line', [...e.p, e.p[0], e.p[1]], { ...ends, ...fill, ...(e.plain && { strokeColor: 'transparent' }) });
    else if (e.t === 'ink') lines(e, 'freedraw', e.p, { pressures: [], simulatePressure: true, lastCommittedPoint: null });
    else if (e.t === 'pic') { const k = e.size / 24; pictures[e.name].forEach((s, i) => { const p = s.slice(0, 2); for (let j = 2; j < s.length; j += 6) for (const t of [.34, .67, 1]) { const u = 1 - t, at = o => u ** 3 * s[j - 2 + o] + 3 * u * u * t * s[j + o] + 3 * u * t * t * s[j + 2 + o] + t ** 3 * s[j + 4 + o]; p.push(at(0), at(1)); } const o = lines({ ...e, id: e.id + 'p' + i, calm: true }, 'line', p.map((v, j) => v * k + (j % 2 ? e.y : e.x)), ends); o.groupIds = [e.id]; }); }
  }
  return JSON.stringify({ type: 'excalidraw', version: 2, source: 'https://excalidraw.com', elements: out.map(({ index, ...o }) => o), appState: { gridSize: null, viewBackgroundColor: '#ffffff' }, files: {} });
}
