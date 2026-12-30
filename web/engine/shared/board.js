// The board. It keeps things the way Excalidraw does, as a list of boxes, lines, words and pen strokes, and draws them in the same
// hand with Rough.js and perfect-freehand. The apps get finished strokes to paint one after the other. No screen here.
//   board: { v, title, turn, w, y, n, a, els }: w is the width it was made for, y where the next thing goes. It is plain JSON.
//   mark:  { e, k: 'line' | 'fill' | 'words', c, at, ms, … }: e is the thing it belongs to, c its colour, at and ms when it is drawn.
//          line: d (strokes: a start point and then cubic curves of six numbers), w, dash.  fill: d, tone (pale) or not.  words: x, y, text, size, al.
import rough from './rough.js';
import { getStroke } from './freehand.js';
import pictures from './pictures.js';
import { COLOURS, isSum, label, plain, setSum, wide, wrap } from './chalk.js';
import { border, bounds, draw, KINDS, node } from './draw.js';
import { HOW } from './how.js';
const LINE = 1.36, FULL = 900, round = v => Math.round(v * 10) / 10;
export const newBoard = (wide = 340) => ({ v: 2, title: '', turn: 0, w: Math.round(Math.max(270, Math.min(720, wide))), y: 0, n: 0, a: 0, els: [] });

const rows = v => (Array.isArray(v) ? v.join('\n') : String(v ?? '')).replace(/```\w*/g, '').split(/\n|\\n|;(?=\s|$)/).filter(r => r.trim());
/** Lays things on the board as they are, and gives them. */
const lay = (b, els, dx = 0, dy = 0) => els.map(e => { const id = 'e' + b.n++, o = { ...e, id, a: b.a, s: 1 + (b.n * 7919) % 100003, ...(e.p ? { p: e.p.map((v, i) => round(v + (i % 2 ? dy : dx))) } : { x: round(e.x + dx), y: round(e.y + dy) }) }; b.els.push(o); return o; });
/** The same for things that were made together: their names for each other hold on this board only. */
const put = (b, els, dx = 0, dy = 0) => lay(b, els.map(e => { const o = { ...e }; for (const k of ['group', 'from', 'to', 'tie', 'row']) if (o[k] !== undefined) o[k] = b.a + ':' + o[k]; return o; }), dx, dy);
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
 * the teacher is told. what: board (clear, title, lines), draw (clear, title, kind, rows, instead), mark (rows, see DEEDS), ink (p, ink, w), rub (x, y, r), undo.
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
  if (what === 'mark') return mark(b, rows(given.rows ?? given.lines));
  const yes = v => v === true || v === 'true', clear = yes(given.clear), first = b.els.length;
  if (clear || !was) { b = { ...newBoard(wide || b.w), turn: clear ? b.turn + 1 : b.turn, n: b.n, a: b.a }; if (clear) gone = 'all'; }
  if (b.els.length > FULL) return { board: b, add: [], gone, said: { error: 'The board is full. Clear it first.' }, h: low(b) };
  if (what === 'draw' && yes(given.instead) && !clear) { const x = instead(b, given); if (x) return x; }
  const start = clear ? 0 : first, title = label(given.title).text;
  b.y = b.els.length ? low(b) : 0; if (b.y) b.y += 18;
  if (title && (!b.title || what === 'board')) b.title = title;
  else if (title && title !== b.title) { const r = written(title, 0, b.y, 21, b.w); put(b, r.els); b.y += r.h + 8; }
  rows(given.lines).forEach((raw, i) => { b.y += written1(b, raw, b.y, i) + 13; });
  const pictured = rows(given.rows ?? given.drawing);
  if (pictured.length) {
    const kind = String(given.kind || (given.drawing ? 'sketch' : '')).toLowerCase(), r = draw(kind, pictured, b.w);
    if (r) { if (rows(given.lines).length) b.y += 6; put(b, r.els.map(e => ({ ...e, drawn: true })), 0, b.y); b.y += r.h + 13; says = `Drawn: ${r.said}.${r.bad.length ? ` These rows made no sense and are missing: ${r.bad.slice(0, 4).join(' / ')}. ${r.kind}: ${HOW[r.kind]}.` : ''}`; }
    else says = { error: `Nothing was drawn, the rows made no sense. ${HOW[kind] ? kind + ': ' + HOW[kind] : 'Kinds: ' + KINDS.join(', ')}.` };
  } else if (what === 'draw') says = { error: 'Nothing was drawn: rows was empty.' };
  b.y = b.els.length ? round(Math.max(0, b.y - 13)) : 0; b.a++;
  let at = 0; const add = [];
  for (const e of b.els.slice(start)) { const m = marks(e); add.push(...time(m, at, 0)); at = m.reduce((t, x) => Math.max(t, x.at + x.ms * (x.k === 'words' ? .55 : .8)), at); }
  // A long drawing is drawn faster, so that he does not talk past it
  const last = Math.max(1, ...add.map(m => m.at + m.ms)), k = Math.min(1, 4600 / last); for (const m of add) { m.at = Math.round(m.at * k); m.ms = Math.round(m.ms * k); }
  return { board: b, add, gone, said: says.error ? says : (says || 'On the board.') + there(b), h: low(b) };
}
/** One line of writing. Its parts keep together, and remember how they were asked for. */
function written1(b, raw, y, i = 0) {
  const r = row(raw, b.w, y), lead = raw.trim().match(/^(?:[\d०-९]{1,2}[.)।]\s+|[=!?]\s*|[-*•]\s+)?/)[0];
  put(b, r.els.map((e, n) => ({ ...e, row: 'r' + i + '_' + b.n, ...(!n && { lead, top: round(y), high: round(r.h) }) }))); return r.h;
}

// Changing what is there. The teacher names a thing by the words on it, and this finds it and the places around it.
const same = s => String(s ?? '').toLowerCase().normalize('NFC').replace(/^\s*\([a-z ,]+\)\s*/, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const keyOf = e => e.group || e.row || e.id, shapeOf = els => els.find(e => e.t === 'box' || e.t === 'oval' || e.t === 'diamond');
/** Everything on the board that has words or is a picture: { key, els, text, box }. */
function things(b) {
  const all = new Map();
  for (const e of b.els) if (e.t !== 'ink' && e.t !== 'blank' && !(e.t === 'line' && !e.row)) { const k = keyOf(e); if (!all.has(k)) all.set(k, []); all.get(k).push(e); }
  const out = [];
  for (const [key, els] of all) { const text = els.filter(e => e.t === 'words').map(e => e.say ?? e.lines.join(' ')).filter(Boolean).join(' ') || els.find(e => e.t === 'pic')?.name; if (text) out.push({ key, els, text: plain(text), box: bounds(els) }); }
  return out;
}
function find(b, name) {
  const want = same(plain(name)) || same(name); if (!want) return null;
  const all = things(b).reverse().map(x => ({ x, is: same(x.text) })), bare = s => s.replace(/^[\d०-९]{1,2} /, '');
  return (all.find(a => a.is === want) || all.find(a => bare(a.is) === want) || (want.length > 2 && (all.find(a => (' ' + a.is + ' ').includes(' ' + want + ' ')) || all.find(a => a.is.includes(want)) || all.find(a => a.is.length > 2 && (' ' + want + ' ').includes(' ' + a.is + ' ')))) || {}).x || null;
}
/** The names of what is there, for the teacher. */
const there = b => { const all = [...new Set(things(b).map(x => x.text.slice(0, 40)))]; return all.length ? ` Now there: ${all.slice(-40).map(s => `"${s}"`).join(', ')}.` : ''; };

/** What is in the way: rooms of words, shapes and pictures, and points along the lines. */
function inTheWay(b, but = []) {
  const out = [];
  for (const e of b.els) {
    if (but.includes(e) || e.t === 'blank') continue;
    if (e.t !== 'line' && e.t !== 'ink') { out.push(bounds([e])); continue; }
    for (let i = 0; i + 3 < e.p.length; i += 2) { const n = Math.min(Math.ceil(Math.hypot(e.p[i + 2] - e.p[i], e.p[i + 3] - e.p[i + 1]) / 9), 200) || 1; for (let k = 0; k <= n; k++) { const x = e.p[i] + (e.p[i + 2] - e.p[i]) * k / n, y = e.p[i + 1] + (e.p[i + 3] - e.p[i + 1]) * k / n; out.push([x, y, x, y]); } }
  }
  return out;
}
const apart = (a, c) => Math.hypot(Math.max(0, a[0] - c[2], c[0] - a[2]), Math.max(0, a[1] - c[3], c[1] - a[3]));
/** The free place of w by h that is nearest to a box, but at least `gap` away. There is always one below everything. */
function free(b, w, h, box, gap = 8, pad = 5) {
  const way = inTheWay(b), end = low(b) + gap + pad, mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]; let best = [clamp(mid[0] - w / 2, 0, b.w - w), end], cost = apart([best[0], end, best[0] + w, end + h], box) + 60;
  const xs = [clamp(box[2] + gap, 0, b.w - w), clamp(box[0] - gap - w, 0, b.w - w), clamp(mid[0] - w / 2, 0, b.w - w)], ys = [mid[1] - h / 2, box[3] + gap, box[1] - gap - h]; for (let x = 0; x <= b.w - w; x += 12) xs.push(x); for (let y = 0; y <= end; y += 12) ys.push(y);
  for (const y of ys) if (y >= 0) for (const x of xs) {
    const at = [x, y, x + w, y + h], far = apart(at, box); if (far < gap - .5) continue;
    const c = far + .16 * Math.hypot(x + w / 2 - mid[0], y + h / 2 - mid[1]); if (c >= cost) continue;
    if (!way.some(o => o[0] < at[2] + pad && o[2] > at[0] - pad && o[1] < at[3] + pad && o[3] > at[1] - pad)) { best = [x, y]; cost = c; }
  }
  return best;
}
const clamp = (v, a, c) => Math.max(a, Math.min(Math.max(a, c), v)), centre = x => [(x[0] + x[2]) / 2, (x[1] + x[3]) / 2];
/** The frame of a thing as draw.js wants it. */
const frame = els => { const e = shapeOf(els), x = e ? [e.x, e.y, e.x + e.w, e.y + e.h] : bounds(els); return { n: { w: x[2] - x[0] + (e ? 0 : 6), h: x[3] - x[1] + (e ? 0 : 4), shape: e?.t || 'box' }, c: centre(x) }; };
/** A way from one thing to another that runs through as little as possible. */
function route(b, from, to, straight) {
  const A = frame(from.els), B = frame(to.els), way = inTheWay(b, [...from.els, ...to.els]), dx = B.c[0] - A.c[0], dy = B.c[1] - A.c[1], long = Math.hypot(dx, dy) || 1; let best = null;
  for (const bend of straight ? [0] : [0, .16, -.16, .3, -.3, .45, -.45]) {
    const m = [(A.c[0] + B.c[0]) / 2 - dy * bend, (A.c[1] + B.c[1]) / 2 + dx * bend], p = border(A.n, ...A.c, bend ? m : B.c), q = border(B.n, ...B.c, bend ? m : A.c, 5); let hits = Math.abs(bend) * 2.5 + (m[0] < 0 || m[0] > b.w || m[1] < 0 ? 9 : 0);
    for (let i = 1; i < 24; i++) { const t = i / 24, u = 1 - t, x = bend ? u * u * p[0] + 2 * u * t * (2 * m[0] - (p[0] + q[0]) / 2) + t * t * q[0] : p[0] + (q[0] - p[0]) * t, y = bend ? u * u * p[1] + 2 * u * t * (2 * m[1] - (p[1] + q[1]) / 2) + t * t * q[1] : p[1] + (q[1] - p[1]) * t; if (way.some(o => x > o[0] - 3 && x < o[2] + 3 && y > o[1] - 3 && y < o[3] + 3)) hits++; }
    if (!best || hits < best.hits) best = { hits, p: bend ? [...p, ...m, ...q] : [...p, ...q], curve: !!bend, m: bend ? m : [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], long };
  }
  return best;
}
const LINK = /\s*(<-+>|↔|-+>|→|⇒|=>|--+)\s*(?:\|\s*([^|]*?)\s*\|\s*)?/;

/** Does what the rows say to things that are on the board. */
function mark(b, list) {
  const did = [], bad = [], drawnNew = new Set(), again = new Set(), out = new Set(), lost = [];
  const none = name => { bad.push(`there is no "${String(name).trim()}"`); return null; }, need = name => (name?.key ? name : find(b, name) || none(name));
  const add = els => { const all = lay(b, els); all.forEach(e => drawnNew.add(e.id)); return all; };
  const drop = test => { b.els = b.els.filter(e => { if (!test(e)) return true; out.add(e.id); return false; }); };
  /** Puts changed copies in the place of things, so that a board that is kept elsewhere stays as it was. */
  const alter = (test, f) => { b.els = b.els.map(e => { if (!test(e)) return e; again.add(e.id); return f({ ...e }); }); };
  const shift = (e, dx, dy) => { if (e.p) e.p = e.p.map((v, i) => round(v + (i % 2 ? dy : dx))); else { e.x = round(e.x + dx); e.y = round(e.y + dy); } if (e.top !== undefined) e.top = round(e.top + dy); return e; };
  const tieOf = e => e.from + '>' + (/^\d+:/.test(e.from) && e.to.split(':')[0] === e.from.split(':')[0] ? e.to.slice(e.to.indexOf(':') + 1) : e.to);
  const joins = (e, key) => e.t === 'line' && e.from && (e.from === key || e.to === key);
  /** After a thing has moved or grown, its arrows are laid again. */
  const rejoin = key => { for (const l of b.els.filter(e => joins(e, key))) { const all = things(b), from = all.find(x => x.key === l.from), to = all.find(x => x.key === l.to); if (!from || !to) continue; const r = route(b, from, to, !l.arrow), tie = tieOf(l), tag = b.els.find(e => e.tie === tie && e.t === 'words'); alter(e => e.id === l.id, e => ({ ...e, p: r.p.map(round), curve: r.curve }));
    if (tag) { drop(e => e.tie === tie && e.t === 'blank'); const x = bounds([tag]), rest = { ...b, els: b.els.filter(e => e.tie !== tie) }, at = free(rest, x[2] - x[0], x[3] - x[1], [...r.m, ...r.m], 3, 2); alter(e => e.tie === tie, e => shift(e, at[0] - x[0], at[1] - x[1])); } } };
  /** What was marked on a thing or written beside it is done again, now that the thing looks or lies otherwise. */
  const refit = (was, key = was) => { const on = b.els.filter(e => e.on === was && e.deed), x = things(b).find(t => t.key === key); drop(e => e.on === was); if (x) for (const e of on) DO[e.deed]({ ...x, words: e.given }); };
  const redraw = key => alter(e => keyOf(e) === key || e.on === key, e => e);
  /** "name: words", where the name may hold such signs itself: the first cut whose left side is on the board. */
  const cut = (s, signs = /\s*(?::|->|→|=)\s*|\s+(?:to|with|as)\s+/g) => { let first = null; for (const m of s.matchAll(signs)) { const x = [s.slice(0, m.index), s.slice(m.index + m[0].length).trim()]; if (!first || /^\s*:/.test(m[0]) && !first[2]) first = [...x, /^\s*:/.test(m[0])]; if (x[1] && find(b, x[0])) return x; } return first || [s, '']; };

  const DO = {
    circle(s) { const x = need(s); if (!x) return; const [x0, y0, x1, y1] = x.box, w = Math.max(30, x1 - x0 + 20), h = Math.max(26, y1 - y0 + 16), l = Math.max(-4, (x0 + x1 - w) / 2); add([{ t: 'oval', x: l, y: (y0 + y1 - h) / 2, w: Math.min(w, b.w + 4 - l), h, ink: 'red', bold: true, on: x.key, deed: 'circle' }]); return `circled "${x.text}"`; },
    underline(s) { const x = need(s); if (!x) return; const [x0, , x1, y1] = bounds(x.els.filter(e => e.t === 'words').slice(0).concat(x.els.some(e => e.t === 'words') ? [] : x.els)); add([{ t: 'line', p: [x0 - 2, y1 + 3, x1 + 2, y1 + 3], ink: 'red', bold: true, on: x.key, deed: 'underline' }]); return `underlined "${x.text}"`; },
    cross(s) { const x = need(s); if (!x) return; const [x0, y0, x1, y1] = x.box; add([{ t: 'line', p: [x0 - 4, y1 - 2, x1 + 4, y0 + 2], ink: 'red', bold: true, on: x.key, deed: 'cross' }]); return `crossed out "${x.text}"`; },
    tick(s) { const x = need(s); if (!x) return; const [, y0, x1] = x.box, l = Math.min(x1 + 5, b.w - 20); add([{ t: 'line', p: [l, y0 + 8, l + 6, y0 + 15, l + 18, y0 - 2], ink: 'green', calm: true, bold: true, on: x.key, deed: 'tick' }]); return `ticked "${x.text}"`; },
    note(s) {
      const [name, text] = s.key ? [s, s.words] : cut(s), x = need(name), l = label(text); if (!x) return; if (!l.text && !l.pic) return bad.push(`no words for the note at "${x.text}"`) && null;
      const size = 16, side = Math.max(x.box[0], b.w - x.box[2]) - 14, set = wrap(l.text, size, clamp(side, 90, 170)), pic = l.pic ? 30 : 0, w = Math.max(pic, ...set.map(v => wide(v, size))) + 2, h = set.length * size * LINE + (pic ? pic + 2 : 0), at = free(b, w, h, x.box, 9), box = [at[0], at[1], at[0] + w, at[1] + h], ink = l.ink || 'red';
      const group = b.a + ':note' + b.n, els = [...(pic ? [{ t: 'pic', name: l.pic, x: at[0] + (w - pic) / 2, y: at[1], size: pic, ink, on: x.key, group, deed: 'note', given: text }] : []), ...(l.text ? [words(at[0], at[1] + (pic ? pic + 2 : 0) + size * .98, set, size, { ink, on: x.key, group, ...(!pic && { deed: 'note', given: text }) })] : [])];
      if (apart(box, x.box) > 20) { const A = { w, h, shape: 'box' }, F = frame(x.els), c = centre(box); els.push({ t: 'line', p: [...border(A, ...c, F.c), ...border(F.n, ...F.c, c, 4)], arrow: 'end', fine: true, calm: true, ink, on: x.key }); }
      add(els); return `wrote "${l.text || l.pic}" at "${x.text}"`;
    },
    arrow(s, kind) {
      const part = s.split(new RegExp(LINK.source)); if (part.length < 4) { const [a, c] = cut(s, /\s+(?:to|and)\s+/g); if (!c) return bad.push(`"${s}" needs two names: A -> B`) && null; part.splice(0, part.length, a, kind === 'line' ? '--' : '->', '', c); }
      const got = [], ends = [];
      for (let i = 0; i < part.length; i += 3) { let name = part[i].trim(), why = ''; if (i && same(find(b, name)?.text) !== same(name)) { const m = name.match(/^(.+?)\s*:\s*(.+)$/); if (m) { name = m[1]; why = m[2]; } } ends.push({ name, sign: part[i + 1], why: part[i + 2] || '', tail: why }); }
      ends.forEach((e, i) => { if (i) ends[i - 1].why ||= e.tail; });
      if (!ends.some(e => find(b, e.name))) return none(ends[0].name);
      const known = ends.map(e => find(b, e.name)), made = i => { if (known[i]) return known[i]; const by = known[i - 1] || known[i + 1]; if (!by) return null; const l = label(ends[i].name); l.ink ||= COLOURS[b.n % 4]; const n = node(l, { size: 16, most: 120 }), at = free(b, n.w, n.h, by.box, ends[Math.min(i, i ? i - 1 : 0)].why ? 58 : 36, 7), key = b.a + ':new' + b.n; add(n.at(at[0] + n.w / 2, at[1] + n.h / 2, key)); got.push(l.text || l.pic); return (known[i] = things(b).find(x => x.key === key)); };
      const from = known.findIndex(Boolean); for (let i = from + 1; i < ends.length; i++) made(i); for (let i = from - 1; i >= 0; i--) made(i);
      for (let i = 0; i + 1 < ends.length; i++) {
        const A = known[i], B = known[i + 1]; if (!A || !B || A.key === B.key) { bad.push(`"${ends[i].name}" and "${ends[i + 1].name}" are the same thing`); continue; }
        const sign = ends[i].sign, plainLine = kind === 'line' || /^--+$/.test(sign), r = route(b, A, B, plainLine), l = { t: 'line', p: r.p, curve: r.curve, from: A.key, to: B.key, ...(!plainLine && { arrow: /<|↔/.test(sign) ? 'both' : 'end' }) }; add([l]);
        const why = plain(ends[i].why); if (why) { const set = wrap(why, 15, 110), w = Math.max(...set.map(v => wide(v, 15))) + 2, h = set.length * 15 * LINE, at = free(b, w, h, [r.m[0], r.m[1], r.m[0], r.m[1]], 3, 2); add([words(at[0], at[1] + 14.6, set, 15, { ink: 'grey', tie: tieOf(l) })]); }
        got.push(`"${A.text}" to "${B.text}"`);
      }
      return got.length ? 'joined ' + got.filter(g => g[0] === '"').join(', ') : null;
    },
    colour(s) {
      const m = s.match(/^(.+?)(?:\s*(?::|->|→|=)\s*|\s+)\(?([a-z]+)\)?$/i), ink = m && ({ black: 'none', dark: 'none' }[m[2].toLowerCase()] || label(`(${m[2]}) x`).ink || { yellow: 'gold', orange: 'gold', brown: 'gold', purple: 'blue', pink: 'red' }[m[2].toLowerCase()]); if (!ink) return bad.push(`"${s}" needs a name and one of ${COLOURS.join(', ')}`) && null;
      const x = need(m[1]), c = ink === 'none' ? '' : ink; if (!x) return; const framed = !!shapeOf(x.els); redraw(x.key); alter(e => keyOf(e) === x.key, e => { if (e.t === 'words') { if (!framed) e.ink = c; } else { e.ink = c; if (e.fill) e.fill = c; if (!c) delete e.fill; else if (framed && !e.row) e.fill = c; } return e; }); return `made "${x.text}" ${m[2].toLowerCase()}`;
    },
    change(s) {
      const [name, text] = cut(s), x = need(name); if (!x) return; const l = label(text), to = l.text; if (!to) return bad.push(`no new words for "${x.text}"`) && null;
      const old = x.text, first = x.els.find(e => e.top !== undefined);
      if (first) {
        const lead = /^(?:[\d०-९]{1,2}[.)।]\s|[=!?-]\s)/.test(text) ? '' : first.lead, y = first.top; drop(e => keyOf(e) === x.key); const before = b.els.length, h = written1(b, lead + text, y, 'c'), fresh = b.els.slice(before), key = fresh[0].row, more = round(h - first.high); fresh.forEach(e => drawnNew.add(e.id));
        if (more > 0) { alter(e => !fresh.includes(e) && bounds([e])[1] >= y + first.high - 4, e => shift(e, 0, more)); b.y += more; }
        refit(x.key, key); return `changed "${old}" to "${to}"`;
      }
      const f = shapeOf(x.els), word = x.els.find(e => e.t === 'words'), size = word?.size || 16; redraw(x.key);
      if (!f) { if (!word) return bad.push(`"${old}" has no words`) && null; const set = wrap(to, size, Math.max(120, x.box[2] - x.box[0])); let gone = false; alter(e => keyOf(e) === x.key && e.t === 'words', e => { if (e.id !== word.id) { gone = true; return { ...e, lines: [''], say: '' }; } const o = { ...e, lines: set }; delete o.say; const w = Math.max(...set.map(v => wide(v, size))); o.x = round(clamp(o.x, w * o.al, b.w - w * (1 - o.al))); return o; }); if (gone) drop(e => keyOf(e) === x.key && e.t === 'words' && e.lines[0] === '' && e.say === ''); rejoin(x.key); refit(x.key); return `changed "${old}" to "${to}"`; }
      const pic = x.els.find(e => e.t === 'pic'), c = [f.x + f.w / 2, f.y + f.h / 2], fit = (z, most) => node({ ...l, ink: l.ink || f.ink, pic: l.pic || pic?.name || '' }, { size: z, most, shape: f.t }), n = [[size, f.w - 28], [size, 110], [14, f.w], [14, 130]].map(([z, m]) => fit(Math.min(z, size), Math.max(60, m))).find((v, i) => i === 3 || (v.w < f.w + 24 && v.h < f.h + 24)), w = Math.max(f.w, n.w), h = Math.max(f.h, n.h);
      let cx = clamp(c[0], w / 2, b.w - w / 2), cy = Math.max(h / 2, c[1]);
      { const rest = { ...b, els: b.els.filter(e => keyOf(e) !== x.key && e.on !== x.key && !joins(e, x.key) && !e.tie) }, hit = o => o[0] < cx + w / 2 + 3 && o[2] > cx - w / 2 - 3 && o[1] < cy + h / 2 + 3 && o[3] > cy - h / 2 - 3; if ((w > f.w || h > f.h) && inTheWay(rest).some(hit)) { const at = free(rest, w, h, [cx, cy, cx, cy], 0, 12); cx = at[0] + w / 2; cy = at[1] + h / 2; } }
      const fresh = n.at(cx, cy, 'x'), at = b.els.findIndex(e => e.id === f.id);
      Object.assign(fresh[0], { x: cx - w / 2, y: cy - h / 2, w, h }); drop(e => keyOf(e) === x.key); const made = add(fresh.map(e => ({ ...e, group: x.key, ...(f.drawn && { drawn: true, a: f.a }) }))); b.els = b.els.filter(e => !made.includes(e)); b.els.splice(at, 0, ...made); for (const e of made) if (f.a !== undefined && f.drawn) e.a = f.a;
      if (w > f.w + 4 || h > f.h + 4 || cx !== c[0] || cy !== c[1]) { rejoin(x.key); refit(x.key); } return `changed "${old}" to "${to}"`;
    },
    move(s) {
      const [name, where] = cut(s, /\s*(?::|->|→)\s*|\s+(?:to the|to|(?=(?:left|right|up|down|above|below|under|over|near|beside)\b))\s*/g), x = need(name); if (!x) return;
      const m = where.match(/^(left|right|up|down|above|below|under|over|near|beside)(?:\s+(?:of|to))?\s*(.*)$/i); if (!m) return bad.push(`"${s}": say left, right, up or down, or below another name`) && null;
      const way = { under: 'below', over: 'above', beside: 'near' }[m[1].toLowerCase()] || m[1].toLowerCase(), by = m[2] && !/^\d+$/.test(m[2]) ? need(m[2]) : null; if (m[2] && !/^\d+$/.test(m[2]) && !by) return;
      const w = x.box[2] - x.box[0], h = x.box[3] - x.box[1]; let at;
      if (by) { const [x0, y0, x1, y1] = by.box, c = centre(by.box), g = 32; at = { left: [x0 - g - w, c[1] - h / 2], right: [x1 + g, c[1] - h / 2], below: [c[0] - w / 2, y1 + g], down: [c[0] - w / 2, y1 + g], above: [c[0] - w / 2, y0 - g - h], up: [c[0] - w / 2, y0 - g - h] }[way] || null; } else { const n = Math.min(400, +m[2] || 60); at = { left: [x.box[0] - n, x.box[1]], right: [x.box[0] + n, x.box[1]], up: [x.box[0], x.box[1] - n], above: [x.box[0], x.box[1] - n] }[way] || [x.box[0], x.box[1] + n]; }
      const mine = b.els.filter(e => keyOf(e) === x.key || e.on === x.key || joins(e, x.key) || (e.tie && b.els.some(l => joins(l, x.key) && tieOf(l) === e.tie))), rest = { ...b, els: b.els.filter(e => !mine.includes(e)) };
      if (at) at = [clamp(at[0], 0, b.w - w), clamp(at[1], 0, low(b) + 40)];
      if (!at || inTheWay(rest).some(o => o[0] < at[0] + w + 4 && o[2] > at[0] - 4 && o[1] < at[1] + h + 4 && o[3] > at[1] - 4)) at = free(rest, w, h, at ? [at[0] + w / 2, at[1] + h / 2, at[0] + w / 2, at[1] + h / 2] : by.box, at ? 0 : 30, 16);
      const dx = at[0] - x.box[0], dy = at[1] - x.box[1]; alter(e => keyOf(e) === x.key, e => shift(e, dx, dy)); rejoin(x.key); refit(x.key); return `moved "${x.text}"`;
    },
    erase(s) {
      if (/^(?:all\s+)?(?:the\s+)?(?:marks|notes|circles)$/i.test(s)) { drop(e => e.on); return 'took the marks away'; }
      if (same(s) && same(s) === same(b.title) && !find(b, s)) { b.title = ''; return 'took the title away'; }
      const p = s.split(new RegExp(LINK.source)), whole = find(b, s);
      if (p.length === 4 && !(whole && same(whole.text) === same(s))) { const A = need(p[0]), B = need(p[3]); if (!A || !B) return; const l = b.els.filter(e => joins(e, A.key) && joins(e, B.key)); if (!l.length) return bad.push(`nothing joins "${A.text}" and "${B.text}"`) && null; const ties = l.map(tieOf); drop(e => l.includes(e) || (e.tie && ties.includes(e.tie))); return `took the line from "${A.text}" to "${B.text}" away`; }
      const x = need(s); if (!x) return; const ties = b.els.filter(e => joins(e, x.key)).map(tieOf); drop(e => keyOf(e) === x.key || e.on === x.key || joins(e, x.key) || (e.tie && ties.includes(e.tie))); return `took "${x.text}" away`;
    },
  };
  const NAMES = { ring: 'circle', highlight: 'circle', 'cross out': 'cross', strike: 'cross', check: 'tick', label: 'note', write: 'note', add: 'arrow', connect: 'arrow', join: 'arrow', link: 'arrow', line: 'arrow', color: 'colour', rename: 'change', replace: 'change', remove: 'erase', delete: 'erase', rub: 'erase' };
  for (const raw of list.slice(0, 30)) {
    const s = raw.trim().replace(/^[-*•]\s+/, ''), m = s.match(/^(cross out|[a-z]+)\b\s*:?\s*(.*)$/i), verb = m?.[1].toLowerCase(), deed = m && (DO[verb] ? verb : NAMES[verb]);
    const said = deed && m[2] ? DO[deed](m[2].trim(), verb) : LINK.test(s) ? DO.arrow(s) : /:/.test(s) && find(b, cut(s)[0]) ? DO.note(s) : (bad.push(`"${s}" makes no sense`), null);
    if (said) did.push(said);
  }
  b.a++; const mineToo = e => drawnNew.has(e.id) || again.has(e.id), fresh = b.els.filter(mineToo);
  if (fresh.length) { const low1 = bounds(fresh)[3]; if (low1 > b.y) b.y = round(low1); }
  // What only changed is there again at once; what is new is drawn
  const old = fresh.filter(e => !drawnNew.has(e.id)).flatMap(e => marks(e).map(x => ({ ...x, at: 0, ms: 0 }))), add2 = time(fresh.filter(e => drawnNew.has(e.id)).flatMap(marks), 0, 0), last = Math.max(1, ...add2.map(x => x.at + x.ms)), k = Math.min(1, 3000 / last); for (const x of add2) { x.at = Math.round(x.at * k); x.ms = Math.round(x.ms * k); }
  const gone = [...new Set([...out, ...again])], wrong = bad.length ? ` Not done: ${bad.join('; ')}.` : '';
  return { board: b, add: [...old, ...add2], gone, said: did.length ? `Done: ${did.join('; ')}.${wrong}${there(b)}` : { error: (b.els.length ? 'Nothing changed.' + wrong : 'The board is empty. Use draw or board.') + there(b) }, h: low(b) };
}
/** Draws again in the place of the last drawing. Null if there is none, or the new one makes no sense. */
function instead(b, given) {
  const a = Math.max(-1, ...b.els.filter(e => e.drawn).map(e => e.a)), was = b.els.filter(e => e.drawn && e.a === a), pictured = rows(given.rows); if (!was.length || !pictured.length) return null;
  const r = draw(String(given.kind || '').toLowerCase(), pictured, b.w); if (!r) return null;
  const old = bounds(was), keys = new Set(was.map(keyOf)), out = b.els.filter(e => was.includes(e) || keys.has(e.on) || (e.from && (keys.has(e.from) || keys.has(e.to)))), y = Math.max(0, old[1]), more = round(r.h - (old[3] - y)), moved = b.els.filter(e => !out.includes(e) && bounds([e])[1] >= old[3] - 2);
  b.els = b.els.filter(e => !out.includes(e)).map(e => { if (!moved.includes(e)) return e; const o = { ...e }; if (o.p) o.p = o.p.map((v, i) => round(v + (i % 2 ? more : 0))); else o.y = round(o.y + more); if (o.top !== undefined) o.top = round(o.top + more); return o; });
  const fresh = put(b, r.els.map(e => ({ ...e, drawn: true })), 0, y); b.a++; b.y = round(Math.max(...b.els.filter(e => e.t !== 'ink').map(e => bounds([e])[3])));
  const add = time(fresh.flatMap(marks), 0, 0), last = Math.max(1, ...add.map(m => m.at + m.ms)), k = Math.min(1, 4600 / last); for (const m of add) { m.at = Math.round(m.at * k); m.ms = Math.round(m.ms * k); }
  const ids = moved.map(e => e.id), stay = b.els.filter(e => ids.includes(e.id)).flatMap(e => marks(e).map(m => ({ ...m, at: 0, ms: 0 })));
  return { board: b, add: [...stay, ...add], gone: [...out.map(e => e.id), ...ids], said: `Drawn in the place of the last drawing: ${r.said}.${r.bad.length ? ` These rows made no sense and are missing: ${r.bad.slice(0, 4).join(' / ')}.` : ''}${there(b)}`, h: low(b) };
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
