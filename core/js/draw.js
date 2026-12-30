// What the teacher can draw. He says what a drawing is about and this file finds the places: a model that talks is bad at
// coordinates. Each kind takes rows of text and gives { els, w, h, said, bad }: things to put on the board, how much room they
// take, what was drawn in words, and the rows that made no sense. The things look like those of Excalidraw; board.js turns
// them into strokes and into an Excalidraw file.
//   { t: 'box' | 'oval' | 'diamond', x, y, w, h }   { t: 'line', p: [x, y, …], arrow?, curve? }   { t: 'area', p: [x, y, …] }
//   { t: 'words', x, y, lines, size, al: 0 | .5 | 1 }   { t: 'pic', name, x, y, size }
// with ink (a colour), fill (a colour), shade ('lines' instead of a flat fill), dash, fine (a thin line) and calm (a straighter line).
import * as dagre from './dagre.js';
import { COLOURS, label, picture, plain, wide, wrap } from './chalk.js';
// The layout library wants two things that older browsers and the small engine in the native apps do not have
globalThis.structuredClone ??= v => JSON.parse(JSON.stringify(v));
Object.hasOwn ??= (o, k) => Object.prototype.hasOwnProperty.call(o, k);
export const KINDS = ['flow', 'cycle', 'tree', 'sentence', 'table', 'timeline', 'numberline', 'graph', 'bars', 'pie', 'fraction', 'shape', 'sketch'];
const LINE = 1.36, tone = i => COLOURS[i % 4], round = v => Math.round(v * 10) / 10, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const words = (x, y, text, size = 18, more = {}) => ({ t: 'words', x, y, lines: Array.isArray(text) ? text : [text], size, al: 0, ...more });
const line = (p, more = {}) => ({ t: 'line', p, ...more }), area = (p, more = {}) => ({ t: 'area', p, ...more });
const num = s => parseFloat(String(s).replace(/[०-९]/g, d => d.charCodeAt(0) - 0x966).replace(/−/g, '-').replace(/,(?=\d{3})/g, ''));
const figure = n => String(Math.round(n * 1000) / 1000).replace('-', '−');
/** Words in the middle of a place. */
const middle = (x, y, lines, size, more) => words(x, y - (lines.length - 1) * size * LINE / 2 + size * .3, lines, size, { al: .5, ...more });

/** A label with its picture and its frame, and the room it needs. */
export function node(l, { size = 18, most = 150, shape = 'box', bare = false } = {}) {
  const lines = wrap(l.text, size, shape === 'diamond' ? most * .8 : most), tw = Math.max(0, ...lines.map(s => wide(s, size))), pic = l.pic ? 40 : 0, th = lines.length * size * LINE;
  let w = Math.max(tw + 28, pic + 24, 46), h = th + 16 + (pic ? pic + 4 : 0);
  if (shape === 'diamond') { w = tw * 1.5 + 34; h = h * 1.55 + 12; } else if (shape === 'oval') { w = tw * 1.2 + 38; h = h * 1.2 + 8; }
  return { w, h, shape, l, at: (x, y, group) => [
    ...(bare ? [] : [{ t: shape, x: x - w / 2, y: y - h / 2, w, h, ink: l.ink, fill: l.ink, group }]),
    ...(pic ? [{ t: 'pic', name: l.pic, x: x - pic / 2, y: y - (th + pic + 4) / 2, size: pic, ink: l.ink, group }] : []),
    ...(lines.length ? [middle(x, y + (pic ? (pic + 4) / 2 : 0), lines, size, { group })] : []),
  ] };
}
const names = all => all.map(n => n.l.text).filter(Boolean).join(', ');

const ARROW = /\s*(?:<?[-=]{1,3}\s*\|\s*([^|]*?)\s*\|\s*[-=]*>?|<?-{1,2}\s+([^-<>|]+?)\s+-{1,2}>|(<?)[-=]{0,3}(?:\.-)?(?:>|→|⇒|↔)\s*(?:\|\s*([^|]*?)\s*\|)?)\s*/;
/** Rows such as "A -> B -> C", "A ->|why| B", and Mermaid's A[Name] --> B{Question?}. */
function links(rows) {
  const nodes = new Map(), edges = [], order = [];
  const take = raw => {
    let s = raw.trim().replace(/;$/, ''), shape = 'box';
    const m = s.match(/^([\p{L}\p{M}\w-]+)\s*(\[+\(?|\(+|\{+|>)(.+?)(\)?\]+|\)+|\}+)$/u);
    let id = s; if (m && !/^\s*$/.test(m[3])) { id = m[1]; s = m[3]; shape = m[2][0] === '{' ? 'diamond' : m[2].startsWith('((') || m[2] === '([' ? 'oval' : 'box'; }
    const l = label(s); id = (m ? id : l.text).toLowerCase(); if (!l.text && !l.pic) return null;
    if (!m && /\?$/.test(l.text) && l.text.length < 60) shape = 'diamond';
    if (!nodes.has(id)) { nodes.set(id, { l, shape }); order.push(id); } else if (m || l.pic || l.ink) { const n = nodes.get(id); if (m) Object.assign(n, { l, shape }); else { n.l.pic ||= l.pic; n.l.ink ||= l.ink; } }
    return id;
  };
  for (const row of rows) {
    if (/^(graph|flowchart|subgraph|end|style|class|direction)\b/i.test(row) && !ARROW.test(row)) continue;
    let rest = row, from = null, why = '', two = false;
    for (;;) {
      const m = rest.match(ARROW), part = m ? rest.slice(0, m.index) : rest;
      const ids = part.split(/\s+&\s+|\s*\|\s*/).map(take).filter(Boolean);
      if (from) for (const a of from) for (const b of ids) if (a !== b) edges.push({ a, b, why, two });
      if (!m) break;
      from = ids; why = plain(m[1] ?? m[2] ?? m[4] ?? ''); two = m[3] === '<' || /↔/.test(m[0]); rest = rest.slice(m.index + m[0].length);
    }
  }
  return { nodes, edges, order };
}
/** Where a line from inside a frame to a point outside crosses the frame. */
export function border(n, x, y, to, gap = 3) {
  const dx = to[0] - x, dy = to[1] - y, len = Math.hypot(dx, dy) || 1, a = n.w / 2 + gap, b = n.h / 2 + gap;
  const k = n.shape === 'oval' ? 1 / Math.hypot(dx / a, dy / b) : n.shape === 'diamond' ? 1 / (Math.abs(dx) / a + Math.abs(dy) / b) : Math.min(a / (Math.abs(dx) || 1e-6), b / (Math.abs(dy) || 1e-6));
  return [x + dx * Math.min(k, 1 - 1 / len), y + dy * Math.min(k, 1 - 1 / len)];
}
function placed(nodes, edges, W, way, size, most) {
  const g = new dagre.graphlib.Graph({ multigraph: true }), all = new Map();
  g.setGraph({ rankdir: way, nodesep: 22, ranksep: way === 'LR' ? 38 : 34, edgesep: 14 }); g.setDefaultEdgeLabel(() => ({}));
  for (const [id, { l, shape }] of nodes) { const n = node(l, { size, most, shape }); all.set(id, n); g.setNode(id, { width: n.w, height: n.h }); }
  edges.forEach((e, i) => { const lines = e.why ? wrap(e.why, 15, 110) : []; e.lines = lines; g.setEdge(e.a, e.b, lines.length ? { width: Math.max(...lines.map(s => wide(s, 15))) + 10, height: lines.length * 21, labelpos: 'c' } : {}, 'e' + i); });
  dagre.layout(g);
  const { width, height } = g.graph();
  return { w: width, h: height, all, g };
}
function flow(rows, W) {
  const { nodes, edges, order } = links(rows); if (!nodes.size) return null;
  if (nodes.size > 24) return null;
  let i = 0; for (const id of order) { const n = nodes.get(id); n.l.ink ||= n.shape === 'diamond' ? 'gold' : tone(i++); if (n.shape !== 'diamond' && COLOURS.indexOf(n.l.ink) === 1 && nodes.size > 4) i += 0; }
  if (!edges.length) {  // nothing leads anywhere: a row of them
    const all = order.map(id => node(nodes.get(id).l, { most: Math.min(170, W - 40) })), els = []; let x = 0, y = 0, high = 0, start = 0, w = 0;
    const centre = () => { for (const e of els.slice(start)) e.x += (W - x + 14) / 2; start = els.length; };
    for (const n of all) { if (x && x + n.w > W) { centre(); x = 0; y += high + 14; high = 0; } els.push(...n.at(x + n.w / 2, y + n.h / 2, 'n' + start + x)); x += n.w + 14; high = Math.max(high, n.h); w = Math.max(w, x); }
    centre(); return { els, w: W, h: y + high, said: `${all.length} boxes: ${names(all)}` };
  }
  // A chain that is too long for one row goes back and forth
  const chain = edges.length === order.length - 1 && order.length > 2 && edges.every((e, i) => e.a === order[i] && e.b === order[i + 1] && !e.why);
  if (chain) {
    const all = order.map(id => node(nodes.get(id).l, { most: 118, shape: nodes.get(id).shape })), nw = Math.max(...all.map(n => n.w)), per = Math.min(all.length, Math.floor((W + 32) / (nw + 32)));
    if (all.reduce((a, n) => a + n.w + 32, -32) > W && per > 1) {
      const step = (W - nw) / (per - 1), gap = Math.min(step, nw + 70), x0 = (W - gap * (per - 1)) / 2, at = [], high = []; all.forEach((n, i) => { const k = Math.floor(i / per); high[k] = Math.max(high[k] || 0, n.h); });
      all.forEach((n, i) => { const k = Math.floor(i / per), c = k % 2 ? per - 1 - i % per : i % per; at.push([x0 + c * gap, high.slice(0, k).reduce((a, b) => a + b + 36, 0) + high[k] / 2]); });
      const els = all.flatMap((n, i) => n.at(...at[i], order[i])); edges.forEach((e, i) => els.push(line([...border(all[i], ...at[i], at[i + 1]), ...border(all[i + 1], ...at[i + 1], at[i], 5)], { arrow: e.two ? 'both' : 'end', from: e.a, to: e.b })));
      return { els, w: W, h: high.reduce((a, b) => a + b + 36, -36), said: `${all.length} boxes in a chain: ${names(all)}` };
    }
  }
  // Beside each other if there is room, else under each other; smaller only if neither fits
  let best = null;
  for (const [way, size, most] of [['LR', 18, 120], ['TB', 18, 150], ['TB', 16, 100], ['TB', 14, 76]]) { const p = placed(nodes, edges, W, way, size, most); if (!best || p.w < best.w) best = { ...p, size, way }; if (p.w <= W) { best = { ...p, size, way }; break; } }
  const k = Math.min(1, W / best.w), els = [], off = (W / k - best.w) / 2, at = {};
  for (const id of order) { const n = best.g.node(id); at[id] = [n.x + off, n.y]; els.push(...best.all.get(id).at(n.x + off, n.y, id)); }
  const arrows = [];
  edges.forEach((e, i) => {
    const d = best.g.edge(e.a, e.b, 'e' + i), p = d.points.map(q => [q.x + off, q.y]), a = best.all.get(e.a), b = best.all.get(e.b);
    p[0] = border(a, ...at[e.a], p[1] || at[e.b]); p[p.length - 1] = border(b, ...at[e.b], p[p.length - 2] || at[e.a], 5);
    const straight = p.length < 4 && Math.abs(p[0][best.way === 'LR' ? 1 : 0] - p[p.length - 1][best.way === 'LR' ? 1 : 0]) < 3;
    arrows.push(line((straight ? [p[0], p[p.length - 1]] : p).flat(), { arrow: e.two ? 'both' : 'end', curve: !straight, from: e.a, to: e.b }));
    if (e.lines.length) { const w = Math.max(...e.lines.map(s => wide(s, 15))) + 8, h = e.lines.length * 15 * LINE; const tie = e.a + '>' + e.b; arrows.push({ t: 'blank', x: d.x + off - w / 2, y: d.y - h / 2, w, h, tie }, middle(d.x + off, d.y, e.lines, 15, { ink: 'grey', tie })); }
  });
  const all = [...els, ...arrows]; if (k < 1) scale(all, k);
  return { els: all, w: W, h: best.h * k, said: `${nodes.size} boxes (${order.map(id => nodes.get(id).l.text).join(', ')}) and ${edges.length} arrows` };
}
function scale(els, k, dx = 0, dy = 0) {
  for (const e of els) { for (const f of ['x', 'w']) if (e[f] !== undefined) e[f] = e[f] * k + (f === 'x' ? dx : 0); for (const f of ['y', 'h']) if (e[f] !== undefined) e[f] = e[f] * k + (f === 'y' ? dy : 0); if (e.size) e.size *= k; if (e.p) e.p = e.p.map((v, i) => v * k + (i % 2 ? dy : dx)); }
  return els;
}

function cycle(rows, W) {
  const { nodes, order } = links(rows); if (order.length < 2) return null;
  if (order.length > 10) return flow(rows, W);
  const n = order.length, size = W < 420 || n > 6 ? 16 : 18, all = order.map((id, i) => { const x = nodes.get(id); x.l.ink ||= tone(i); return node(x.l, { size, most: clamp(W * .3, 84, 140) }); });
  const nw = Math.max(...all.map(a => a.w)), nh = Math.max(...all.map(a => a.h)), rx = Math.min((W - nw) / 2, 230); let ry = Math.max(70, nh * .9), at;
  // Round enough that no two of them touch
  for (; ry < 700; ry += 10) {
    at = all.map((_, i) => { const t = -Math.PI / 2 + i * 2 * Math.PI / n; return [W / 2 + rx * Math.cos(t), ry * Math.sin(t)]; });
    if (!all.some((a, i) => all.some((b, j) => j > i && Math.abs(at[i][0] - at[j][0]) < (a.w + b.w) / 2 + 20 && Math.abs(at[i][1] - at[j][1]) < (a.h + b.h) / 2 + 26))) break;
  }
  const top = Math.min(...at.map((p, i) => p[1] - all[i].h / 2)), els = all.flatMap((a, i) => a.at(at[i][0], at[i][1] - top, order[i]));
  const inside = (a, i, x, y) => Math.abs(x - at[i][0]) < a.w / 2 + 6 && Math.abs(y - at[i][1]) < a.h / 2 + 6;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, p = [];
    for (let s = 0; s <= 40; s++) { const t = -Math.PI / 2 + (i + s / 40) * 2 * Math.PI / n, x = W / 2 + rx * Math.cos(t), y = ry * Math.sin(t); if (!inside(all[i], i, x, y) && !inside(all[j], j, x, y)) p.push([x, y - top]); }
    if (p.length > 2) els.push(line([p[0], p[Math.floor(p.length / 3)], p[Math.floor(p.length * 2 / 3)], p[p.length - 1]].flat(), { arrow: 'end', curve: true, from: order[i], to: order[j] }));
  }
  return { els, w: W, h: Math.max(...at.map((p, i) => p[1] + all[i].h / 2)) - top, said: `a cycle of ${n}: ${names(all)}` };
}

function tree(rows, W) {
  // By how far a row is moved in, by "Parent: child, child", or by arrows
  if (rows.some(r => ARROW.test(r))) { const l = links(rows), kids = {}, has = new Set(l.edges.map(e => e.b)); l.edges.forEach(e => (kids[e.a] ||= []).push(e.b)); const out = [], go = (id, d) => { if (out.length > 40) return; out.push('  '.repeat(d) + `(${l.nodes.get(id).l.ink || l.nodes.get(id).l.pic || '-'}) ` + l.nodes.get(id).l.text); (kids[id] || []).forEach(k => go(k, d + 1)); }; l.order.filter(id => !has.has(id)).forEach(id => go(id, 0)); rows = out.map(r => r.replace('(-) ', '')); }
  else if (!rows.some(r => /^\s/.test(r)) && rows.some(r => /:\s*\S.*,/.test(r) || /:\s*\S/.test(r))) { const seen = new Map(), roots = []; for (const r of rows) { const [a, ...b] = r.split(':'), list = b.join(':').split(/[,|]/).map(x => x.trim()).filter(Boolean), k = a.trim(); if (!seen.has(k)) { seen.set(k, []); if (![...seen.values()].some(v => v.includes(k))) roots.push(k); } seen.get(k).push(...list); } const out = [], go = (id, d) => { if (out.length > 40) return; out.push('  '.repeat(d) + id); (seen.get(id) || []).forEach(k => go(k, d + 1)); }; roots.forEach(r => go(r, 0)); rows = out; }
  const all = [], path = [];
  for (const r of rows) {
    const depth = r.match(/^\s*/)[0].replace(/\t/g, '  ').length, l = label(r.trim().replace(/^[-*•├└─│]+\s*/, '')); if (!l.text && !l.pic) continue;
    while (path.length && path[path.length - 1].depth >= depth) path.pop();
    const up = path[path.length - 1], n = { l, depth, up, kids: [], level: up ? up.level + 1 : 0 }; up?.kids.push(n); all.push(n); path.push(n);
  }
  if (!all.length || all.length > 40) return null;
  const roots = all.filter(n => !n.up); roots.forEach((r, i) => { r.l.ink ||= roots.length > 1 ? tone(i) : 'gold'; r.kids.forEach((k, j) => { k.l.ink ||= tone(roots.length > 1 ? i : j); }); }); for (const n of all) n.l.ink ||= n.up.l.ink;
  const said = `a tree with ${names(all)}`;
  // From the top down if it fits
  for (const [size, most] of [[18, 130], [16, 96], [15, 80]]) {
    const wideOf = n => { n.n = node(n.l, { size, most }); const k = n.kids.map(wideOf); n.wide = Math.max(n.n.w, k.reduce((a, b) => a + b, 0) + 14 * Math.max(0, k.length - 1)); return n.wide; };
    const total = roots.reduce((a, r) => a + wideOf(r), 0) + 24 * (roots.length - 1); if (total > W) continue;
    const high = []; for (const n of all) high[n.level] = Math.max(high[n.level] || 0, n.n.h);
    const top = high.map((_, i) => high.slice(0, i).reduce((a, b) => a + b + 34, 0)), els = [], lines = [];
    const put = (n, x) => {
      const cy = top[n.level] + n.n.h / 2; n.x = x + n.wide / 2; els.push(...n.n.at(n.x, cy, 't' + all.indexOf(n)));
      let kx = x + (n.wide - n.kids.reduce((a, k) => a + k.wide, 0) - 14 * Math.max(0, n.kids.length - 1)) / 2;
      for (const k of n.kids) { put(k, kx); kx += k.wide + 14; const y0 = top[n.level] + n.n.h + 2, y1 = top[k.level] - 2; lines.push(line(bend(n.x, y0, k.x, y1), { calm: true, curve: Math.abs(k.x - n.x) >= 3, from: 't' + all.indexOf(n), to: 't' + all.indexOf(k) })); }
    };
    let x = (W - total) / 2; for (const r of roots) { put(r, x); x += r.wide + 24; }
    return { els: [...els, ...lines], w: W, h: top[top.length - 1] + high[high.length - 1], said };
  }
  // Else from the side, one under the other
  const els = [], lines = [], step = Math.min(30, W * .08); let y = 0;
  for (const n of all) {
    n.x = n.level * step; n.n = node(n.l, { size: 16, most: W - n.x - 34 }); n.y = y + n.n.h / 2; els.push(...n.n.at(n.x + n.n.w / 2, n.y, 't' + all.indexOf(n))); y += n.n.h + 12;
    if (n.up) lines.push(line([n.up.x + 14, n.up.y + n.up.n.h / 2 + 1, n.up.x + 14, n.y, n.x - 3, n.y], { calm: true }));
  }
  return { els: [...els, ...lines], w: W, h: y - 12, said };
}

/** From one place down to another, leaving and arriving upright. */
const bend = (x0, y0, x1, y1) => { if (Math.abs(x1 - x0) < 3) return [x0, y0, x1, y1]; const p = []; for (let i = 0; i <= 6; i++) { const t = i / 6; p.push(x0 + (x1 - x0) * t * t * (3 - 2 * t), y0 + (y1 - y0) * (t + (t - .5) * t * (1 - t) * -1.2)); } return p; };

/** The parts of a sentence: each part in a box, and under it what it is. */
function sentence(rows, W) {
  const cells = rows.join('|').split('|').map(s => s.trim()).filter(Boolean); if (!cells.length) return null;
  const kinds = {}, all = cells.map(c => { const m = c.match(/^(.*?)\s*(?:=|:|→|->)\s*(.*)$/), a = label(m ? m[1] : c), b = m ? label(m[2]) : { text: '' }; const key = b.text.toLowerCase() || a.text; kinds[key] ??= a.ink || b.ink || tone(Object.keys(kinds).length); a.ink = a.ink || b.ink || kinds[key]; return { n: node({ ...a, pic: a.pic || b.pic }, { size: 21, most: W - 34 }), role: b.text }; });
  const els = [], gap = 12; let line0 = [], x = 0, y = 0;
  const put = () => { if (!line0.length) return; const high = Math.max(...line0.map(c => c.n.h)); let at = (W - x + gap) / 2, low = 0; for (const c of line0) { const cx = at + c.w / 2; els.push(...c.n.at(cx, y + high / 2, 's' + els.length)); if (c.role) { els.push(line([cx, y + high + 4, cx, y + high + 16], { ink: c.n.l.ink, calm: true })); els.push(words(cx, y + high + 34, c.lines, 16, { al: .5, ink: c.n.l.ink })); low = Math.max(low, 26 + c.lines.length * 16 * LINE); } at += c.w + gap; } y += high + low + 14; line0 = []; x = 0; };
  for (const c of all) { c.lines = wrap(c.role, 16, Math.max(c.n.w, 90)); c.w = Math.max(c.n.w, ...c.lines.map(s => wide(s, 16))); if (x && x + c.w > W) put(); line0.push(c); x += c.w + gap; }
  put();
  return { els, w: W, h: y - 14, said: `the sentence in ${all.length} parts: ${all.map(c => c.n.l.text + (c.role ? ' (' + c.role + ')' : '')).join(', ')}` };
}

function table(rows, W) {
  const cells = rows.filter(r => !/^[\s|:+-]+$/.test(r)).map(r => r.trim().replace(/^\||\|$/g, '').split(/\s*\|\s*|\t+/).map(c => label(c))); if (!cells.length) return null;
  const n = Math.max(...cells.map(r => r.length)); if (n > 8 || cells.length > 30) return null;
  if (n === 1) return null;
  for (const r of cells) while (r.length < n) r.push({ text: '' });
  let size = 17, w; const pad = 10;
  for (; ; size--) {
    const natural = Array.from({ length: n }, (_, c) => Math.max(34, ...cells.map(r => wide(r[c].text, size) + 2 * pad + (r[c].pic ? 28 : 0)))), least = Array.from({ length: n }, (_, c) => Math.max(34, ...cells.map(r => Math.max(0, ...r[c].text.split(' ').map(x => wide(x, size))) + 2 * pad + (r[c].pic ? 28 : 0)))), sum = a => a.reduce((x, y) => x + y, 0);
    if (sum(natural) <= W) { const k = Math.min(1.5, W / sum(natural)); w = natural.map(v => v * (sum(natural) < W * .75 ? Math.max(1, k * .9) : k)); const s = sum(w); if (s > W) w = w.map(v => v * W / s); break; }
    if (sum(least) <= W) { const room = W - sum(least), want = natural.map((v, i) => v - least[i]); w = least.map((v, i) => v + room * want[i] / sum(want)); break; }
    if (size <= 11) { w = least.map(v => v * W / sum(least)); break; }
  }
  const total = w.reduce((a, b) => a + b, 0), x0 = (W - total) / 2, xs = w.map((_, i) => x0 + w.slice(0, i).reduce((a, b) => a + b, 0)), els = [], lines = []; let y = 0;
  cells.forEach((r, i) => {
    const text = r.map((c, k) => wrap(c.text, size, w[k] - 2 * pad - (c.pic ? 28 : 0) + 1)), h = Math.max(...text.map(t => t.length), 1) * size * LINE + 14;
    if (!i) els.push(area([x0, 0, x0 + total, 0, x0 + total, h, x0, h], { fill: 'blue', plain: true }));
    else lines.push(line([x0, y, x0 + total, y], { calm: true, fine: i > 1 }));
    r.forEach((c, k) => { if (c.pic) lines.push({ t: 'pic', name: c.pic, x: xs[k] + pad, y: y + h / 2 - 12, size: 24, ink: c.ink }); if (text[k].length) lines.push({ ...middle(0, y + h / 2, text[k], size, { ink: c.ink || (!i ? 'blue' : '') }), x: xs[k] + pad + (c.pic ? 30 : 0), al: 0 }); });
    y += h;
  });
  const down = xs.slice(1).map(x => line([x, 0, x, y], { calm: true, fine: true }));
  return { els: [...els, { t: 'box', x: x0, y: 0, w: total, h: y, sharp: true, calm: true }, ...down, ...lines], w: W, h: y, said: `a table with ${cells.length} rows and ${n} columns` };
}

function timeline(rows, W) {
  const all = rows.map(r => r.trim().match(/^(.{1,28}?)\s*(?::\s|\||=|—|–|\s-\s)\s*(.+)$/)).map((m, i) => (m ? [label(m[1]), label(m[2])] : [label(''), label(rows[i])])).filter(r => r[0].text || r[1].text); if (!all.length) return null;
  const left = Math.min(W * .34, Math.max(0, ...all.map(r => wide(r[0].text, 19)))) + 14, els = [], rail = []; let y = 0;
  all.forEach(([when, what], i) => {
    const ink = what.ink || when.ink || tone(i), pic = what.pic || when.pic, a = wrap(when.text, 19, left - 12), b = wrap(what.text, 18, W - left - 34 - (pic ? 44 : 0)), h = Math.max(a.length * 19, b.length * 18, pic ? 30 : 0) * LINE, cy = y + 12;
    if (i) rail.push(line([left + 8, rail.last + 9, left + 8, cy - 9], { calm: true }));
    rail.last = cy; els.push({ t: 'oval', x: left + 1, y: cy - 7, w: 14, h: 14, ink, fill: ink, solid: true });
    if (a.length) els.push(words(left - 10, y + 18, a, 19, { al: 1, ink }));
    if (pic) els.push({ t: 'pic', name: pic, x: left + 28, y, size: 34, ink });
    els.push(words(left + 30 + (pic ? 44 : 0), y + 18, b, 18)); y += h + 18;
  });
  return { els: [...rail, ...els], w: W, h: y - 14, said: `a timeline with ${all.length} points: ${all.map(r => r[0].text || r[1].text).join(', ')}` };
}

const nice = (span, most) => { const raw = span / most, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 5, 10].map(k => k * p).find(s => s >= raw - 1e-9); };
const value = s => { const m = String(s).replace(/[०-९]/g, d => d.charCodeAt(0) - 0x966).match(/^([-−]?)(?:(\d+)\s+)?(\d+)\/(\d+)$/); return m ? (m[1] ? -1 : 1) * (+(m[2] || 0) + m[3] / m[4]) : num(s); };
function numberline(rows, W) {
  let from = 0, to = 10, step = 0, set = false; const marks = [], bad = [];
  for (const raw of rows) {
    const { text, ink } = label(raw), w = text.replace(/[(),]/g, ' ').replace(/(\d)\s*(?:\.\.+|→|–)\s*(?=[-−\d])/g, '$1 ').split(/\s+/).filter(Boolean); let kind = '';
    if (/^[a-z]+:?$/i.test(w[0])) kind = w.shift().toLowerCase().replace(':', '');
    const n = []; while (w.length) { if (/^(to|by|and|step)$/i.test(w[0])) { w.shift(); continue; } if (!/^[-−+]?[\d०-९.]+(\/[\d०-९]+)?$/.test(w[0]) || (n.length >= ({ dot: 1, point: 1, mark: 1, jump: 2, hop: 2, shade: 2 }[kind] || 3))) break; n.push(value(w.shift())); }
    const rest = w.join(' ');
    if (n.length >= 2 && !/^(jump|hop|shade|dot|point|mark)$/.test(kind)) { [from, to] = n; step = Math.abs(n[2]) || 0; set = true; } else if (/^(jump|hop|shade)$/.test(kind) && n.length > 1) marks.push({ kind: kind === 'shade' ? kind : 'jump', a: n[0], b: n[1], rest, ink }); else if (n.length) marks.push({ kind: 'dot', a: n[0], rest, ink }); else bad.push(raw);
  }
  if (!set) { const v = marks.flatMap(m => [m.a, m.b ?? m.a]); if (!v.length) return null; from = Math.min(0, ...v); to = Math.max(...v); to += Math.max(1, (to - from) * .1); from = Math.floor(from); to = Math.ceil(to); }
  if (!(to > from)) return null;
  step ||= to - from <= 20 && (W - 50) / (to - from) > 15 ? 1 : nice(to - from, W / 40); while ((to - from) / step > 60) step *= 2;
  const x = v => 24 + (v - from) / (to - from) * (W - 48), jumps = marks.filter(m => m.kind === 'jump'), tall = jumps.length ? 34 + Math.min(46, Math.max(...jumps.map(j => Math.abs(x(j.a) - x(j.b)) * .32))) + 20 : marks.some(m => m.rest) ? 44 : 14, els = [];
  for (const m of marks) if (m.kind === 'shade') els.push(area([x(m.a), tall - 7, x(m.b), tall - 7, x(m.b), tall + 7, x(m.a), tall + 7], { fill: m.ink || 'green', plain: true, shade: 'lines' }));
  els.push(line([2, tall, W - 2, tall], { arrow: 'both', calm: true }));
  const every = Math.max(1, Math.ceil(Math.max(...[from, to, from + step].map(v => wide(figure(v), 15))) * 1.35 / (step / (to - from) * (W - 48))));
  for (let i = 0; from + i * step <= to + 1e-9; i++) { const v = from + i * step, big = i % every === 0; els.push(line([x(v), tall - (big ? 7 : 4), x(v), tall + (big ? 7 : 4)], { calm: true, fine: !big })); if (big) els.push(words(x(v), tall + 26, figure(v), 15, { al: .5 })); }
  let low = tall + 30;
  jumps.forEach((j, i) => { const a = x(j.a), b = x(j.b), high = 20 + Math.min(46, Math.abs(a - b) * .32), ink = j.ink || tone(i), curve = []; for (let k = 0; k <= 6; k++) curve.push(a + (b - a) * k / 6, tall - 10 - high * Math.sin(Math.PI * k / 6)); els.push(line(curve, { curve: true, arrow: 'end', ink })); els.push(words((a + b) / 2, tall - 16 - high, j.rest || (j.b > j.a ? '+' : '−') + figure(Math.abs(j.b - j.a)), 16, { al: .5, ink })); });
  marks.filter(m => m.kind === 'dot').forEach((m, i) => { const ink = m.ink || 'red'; els.push({ t: 'oval', x: x(m.a) - 6, y: tall - 6, w: 12, h: 12, ink, fill: ink, solid: true }); if (m.rest) { const half = wide(m.rest, 16) / 2, at = clamp(x(m.a), half, W - half), up = !jumps.length; if (!up) low = tall + 50; els.push(words(at, up ? tall - 16 - (i % 2 ? 18 : 0) : tall + 46, m.rest, 16, { al: .5, ink })); } });
  return { els, w: W, h: low, bad, said: `a number line from ${figure(from)} to ${figure(to)}${marks.length ? ' with ' + marks.length + ' marks' : ''}` };
}

/** Reads a rule such as 2x² − 3 or sin(x)/2 and gives a function of x, or null. Nothing of it is run as code. */
export function rule(text) {
  const s = plain(text).toLowerCase().replace(/[०-९]/g, d => d.charCodeAt(0) - 0x966).replace(/−/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/[⁰¹²³⁴-⁹⁻]+/g, m => '^' + [...m].map(c => (c === '⁻' ? '-' : '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c))).join('')).replace(/\s+/g, '');
  let i = 0; const F = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs, log: Math.log10, ln: Math.log, exp: Math.exp };
  const add = () => { let a = mul(); while (s[i] === '+' || s[i] === '-') { const o = s[i++], l = a, r = mul(); a = o === '+' ? x => l(x) + r(x) : x => l(x) - r(x); } return a; };
  const mul = () => { let a = neg(); while (i < s.length && !/[+\-)|]/.test(s[i])) { const o = s[i] === '*' || s[i] === '/' ? s[i++] : '*', l = a, r = neg(); a = o === '/' ? x => l(x) / r(x) : x => l(x) * r(x); } return a; };
  const neg = () => { if (s[i] === '-') { i++; const a = neg(); return x => -a(x); } if (s[i] === '+') i++; return power(); };
  const power = () => { const a = one(); if (s[i] === '^') { i++; const b = neg(); return x => a(x) ** b(x); } return a; };
  const one = () => {
    const n = s.slice(i).match(/^\d*\.?\d+/); if (n) { i += n[0].length; return () => +n[0]; }
    if (s[i] === '(') { i++; const a = add(); if (s[i++] !== ')') throw 0; return a; }
    if (s[i] === '|') { i++; const a = add(); if (s[i++] !== '|') throw 0; return x => Math.abs(a(x)); }
    if (s[i] === '√') { i++; const a = one(); return x => Math.sqrt(a(x)); }
    const f = s.slice(i).match(/^(sin|cos|tan|sqrt|abs|log|ln|exp)/); if (f) { i += f[0].length; const a = power(); return x => F[f[0]](a(x)); }
    if (s[i] === 'x' || s[i] === 't') { i++; return x => x; } if (s[i] === 'π') { i++; return () => Math.PI; } if (s.startsWith('pi', i)) { i += 2; return () => Math.PI; } if (s[i] === 'e') { i++; return () => Math.E; }
    throw 0;
  };
  try { if (!s || s.length > 120) return null; const f = add(); return i === s.length ? f : null; } catch { return null; }
}
function graph(rows, W) {
  let xr = null, yr = null; const rules = [], points = [], paths = [], bad = [];
  for (const raw of rows) {
    const { text, ink } = label(raw), range = text.match(/^([xy])\s*(?::|=|from|∈)?\s*([-−]?[\d.]+)\s*(?:to|,|\.\.+|→|\s)\s*([-−]?[\d.]+)$/i);
    if (range) { const r = [num(range[2]), num(range[3])].sort((a, b) => a - b); if (r[0] < r[1]) { if (range[1].toLowerCase() === 'x') xr = r; else yr = r; } continue; }
    const p = text.match(/^(points|point|dot|line)?\s*[:(]?\s*(.*)$/i), v = (p[2].match(/[-−]?\d+(?:\.\d+)?(?=[\s,()]|$)/g) || []).map(num);
    if (/^(line|points)$/i.test(p[1] || '') && v.length > 3) { paths.push({ v: v.slice(0, v.length & ~1), ink }); continue; }
    if (p[1] || /^\(?\s*[-−]?[\d.]+\s*[, ]\s*[-−]?[\d.]+\s*\)?/.test(text)) { if (v.length > 1) points.push({ x: v[0], y: v[1], name: p[2].replace(/^[\s(]*[-−]?[\d.]+[\s,]+[-−]?[\d.]+[\s):,]*/, ''), ink }); else bad.push(raw); continue; }
    const up = text.match(/^x\s*=\s*([-−]?[\d.]+)$/i); if (up) { rules.push({ at: num(up[1]), text, ink }); continue; }
    const f = rule(text.replace(/^\s*(?:y|f\s*\(\s*x\s*\)|[a-z]\s*\(\s*x\s*\))\s*=\s*/i, '')); if (f) rules.push({ f, text, ink }); else bad.push(raw);
  }
  if (!rules.length && !points.length && !paths.length) return null;
  const px = [...points.map(p => p.x), ...paths.flatMap(p => p.v.filter((_, i) => !(i % 2))), ...rules.filter(r => !r.f).map(r => r.at)], py = [...points.map(p => p.y), ...paths.flatMap(p => p.v.filter((_, i) => i % 2))];
  xr ||= rules.some(r => r.f) ? (rules.some(r => /sin|cos|tan/.test(r.text)) ? [-6.5, 6.5] : [Math.min(-5, ...px.map(v => v - 1)), Math.max(5, ...px.map(v => v + 1))]) : [Math.min(0, ...px) - .6, Math.max(1, ...px) * 1.12 + .2];
  if (!yr) {
    const seen = [...py]; for (const r of rules) if (r.f) { const v = []; for (let i = 0; i <= 80; i++) { const y = r.f(xr[0] + (xr[1] - xr[0]) * i / 80); if (Number.isFinite(y)) v.push(y); } v.sort((a, b) => a - b); if (v.length) { const near = xr[1] - xr[0]; seen.push(Math.max(v[0], v[v.length >> 1] - near * 1.4), Math.min(v[v.length - 1], v[0] + near * 1.4)); } }
    const lo = Math.min(0, ...seen), hi = Math.max(0, ...seen), air = Math.max(1e-6, hi - lo) * .1; yr = [lo - air, hi + air]; if (hi - lo < 1e-6) yr = [-1, 1];
  }
  const w = Math.min(W, 480), h = Math.round(w * .8), x0 = (W - w) / 2, X = v => x0 + 8 + (v - xr[0]) / (xr[1] - xr[0]) * (w - 16), Y = v => 8 + (yr[1] - v) / (yr[1] - yr[0]) * (h - 16), els = [];
  const ax = clamp(0, xr[0], xr[1]), ay = clamp(0, yr[0], yr[1]), sx = nice(xr[1] - xr[0], w / 34), sy = nice(yr[1] - yr[0], h / 32);
  for (let v = Math.ceil(xr[0] / sx) * sx; v <= xr[1]; v += sx) els.push(line([X(v), 8, X(v), h - 8], { ink: 'faint', fine: true, calm: true }));
  for (let v = Math.ceil(yr[0] / sy) * sy; v <= yr[1]; v += sy) els.push(line([x0 + 8, Y(v), x0 + w - 8, Y(v)], { ink: 'faint', fine: true, calm: true }));
  els.push(line([x0, Y(ay), x0 + w, Y(ay)], { arrow: 'both', calm: true }), line([X(ax), h, X(ax), 0], { arrow: 'both', calm: true }), words(x0 + w - 6, Y(ay) - 9, 'x', 17, { al: 1 }), words(X(ax) + 10, 14, 'y', 17));
  const everyX = Math.ceil(Math.max(...[xr[0], xr[1]].map(v => wide(figure(Math.round(v / sx) * sx), 13))) * 1.3 / (X(sx) - X(0)));
  for (let i = Math.ceil(xr[0] / sx); i * sx <= xr[1]; i++) if (i && i % everyX === 0 && X(i * sx) < x0 + w - 18 && X(i * sx) > x0 + 12) els.push(words(X(i * sx), Y(ay) + 17, figure(i * sx), 13, { al: .5, ink: 'grey' }));
  for (let i = Math.ceil(yr[0] / sy); i * sy <= yr[1]; i++) if (i && Y(i * sy) > 24 && Y(i * sy) < h - 14) els.push(words(X(ax) - 7, Y(i * sy) + 4, figure(i * sy), 13, { al: 1, ink: 'grey' }));
  const taken = [];
  rules.forEach((r, i) => {
    const ink = r.ink || tone(i); r.ink = ink;
    if (!r.f) { els.push(line([X(r.at), 8, X(r.at), h - 8], { ink, calm: true })); return; }
    let run = [], last = null; const end = () => { if (run.length > 3) els.push(line(run, { ink, curve: true, calm: true, bold: true })); run = []; };
    const N = 64; for (let k = 0; k <= N; k++) { const x = xr[0] + (xr[1] - xr[0]) * k / N, y = r.f(x), ok = Number.isFinite(y) && y >= yr[0] && y <= yr[1]; if (last !== null && ok && Math.abs(y - last) > (yr[1] - yr[0]) * .8) end(); if (ok) { if (!run.length && k) { const a = edge(r.f, x - (xr[1] - xr[0]) / N, x, yr); if (a) run.push(X(a[0]), Y(a[1])); } run.push(X(x), Y(y)); } else { if (run.length) { const a = edge(r.f, x, x - (xr[1] - xr[0]) / N, yr); if (a) run.push(X(a[0]), Y(a[1])); } end(); } last = ok ? y : null; }
    end();
  });
  paths.forEach((p, i) => els.push(line(p.v.map((v, k) => (k % 2 ? Y(v) : X(v))), { ink: p.ink || tone(i + rules.length), bold: true })));
  for (const p of points) { const ink = p.ink || 'red'; els.push({ t: 'oval', x: X(p.x) - 5, y: Y(p.y) - 5, w: 10, h: 10, ink, fill: ink, solid: true }); const name = p.name || `(${figure(p.x)}, ${figure(p.y)})`, right = X(p.x) + 10 + wide(name, 16) < x0 + w; let y = Y(p.y) - 9; if (taken.some(t => Math.abs(t[0] - X(p.x)) < 50 && Math.abs(t[1] - y) < 16)) y += 28; taken.push([X(p.x), y]); els.push(words(X(p.x) + (right ? 9 : -9), y, name, 16, { ink, al: right ? 0 : 1 })); }
  let y = h + 22; for (const r of rules) { els.push(line([x0 + 8, y - 5, x0 + 34, y - 5], { ink: r.ink, bold: true, calm: true }), words(x0 + 44, y, r.text, 17, { ink: r.ink })); y += 26; }
  return { els, w: W, h: y - 18, bad, said: `a graph${rules.length ? ' of ' + rules.map(r => r.text).join(' and ') : ''}${points.length ? ' with ' + points.length + ' points' : ''}` };
}
/** Where a curve leaves the picture, between a place outside and one inside. */
function edge(f, out, inn, yr) { let a = out, b = inn; for (let i = 0; i < 24; i++) { const m = (a + b) / 2, y = f(m); if (Number.isFinite(y) && y >= yr[0] && y <= yr[1]) b = m; else a = m; } const y = f(b); return Number.isFinite(y) && (y - yr[0] < (yr[1] - yr[0]) * .06 || yr[1] - y < (yr[1] - yr[0]) * .06) ? [b, y] : null; }

const pairs = rows => rows.map(r => { const l = label(r), m = l.text.match(/^(.*?)\s*[:=|]?\s*([-−]?[\d०-९][\d०-९,.]*)\s*([^\d०-९:=|]*)$/); return m && m[1] ? { ...l, name: m[1].replace(/[:=|]\s*$/, '').trim(), v: num(m[2]), unit: m[3].trim(), shown: (m[2] + (m[3] ? (m[3][0] === '%' ? '' : ' ') + m[3].trim() : '')).trim() } : null; });
function bars(rows, W) {
  const all = pairs(rows), bad = rows.filter((_, i) => !all[i]), list = all.filter(Boolean); if (!list.length || list.length > 16) return null;
  const most = Math.max(...list.map(b => Math.abs(b.v))) || 1, els = []; list.forEach((b, i) => { b.ink ||= tone(i); });
  const said = `a bar chart: ${list.map(b => b.name + ' ' + b.shown).join(', ')}`, slot = Math.min(92, W / list.length);
  if (list.every(b => Math.max(...wrap(b.name, 15, slot - 6).map(s => wide(s, 15)), wide(b.shown, 15)) <= slot - 2) && slot > 34) {
    const x0 = (W - slot * list.length) / 2, h = Math.min(190, W * .55);
    list.forEach((b, i) => { const bh = Math.max(3, Math.abs(b.v) / most * h), x = x0 + i * slot + slot * .16, w = slot * .68; els.push({ t: 'box', x, y: 24 + h - bh, w, h: bh, ink: b.ink, fill: b.ink, shade: 'lines', sharp: true }, words(x + w / 2, 17 + h - bh, b.shown, 15, { al: .5, ink: b.ink })); });
    els.push(line([x0 - 2, 24 + h, x0 + slot * list.length + 2, 24 + h], { calm: true }));
    const names = list.map(b => wrap(b.name, 15, slot - 6)); names.forEach((n, i) => els.push(words(x0 + (i + .5) * slot, h + 44, n, 15, { al: .5 })));
    return { els, w: W, h: h + 30 + Math.max(...names.map(n => n.length)) * 15 * LINE, bad, said };
  }
  const left = Math.min(W * .4, Math.max(...list.map(b => wide(b.name, 16)))) + 12, right = Math.max(...list.map(b => wide(b.shown, 15))) + 14; let y = 0;
  for (const b of list) { const n = wrap(b.name, 16, left - 10), h = Math.max(28, n.length * 16 * LINE), w = Math.max(3, Math.abs(b.v) / most * (W - left - right)); els.push({ ...middle(0, y + h / 2, n, 16), x: left - 8, al: 1 }, { t: 'box', x: left, y: y + (h - 24) / 2, w, h: 24, ink: b.ink, fill: b.ink, shade: 'lines', sharp: true }, words(left + w + 8, y + h / 2 + 5, b.shown, 15, { ink: b.ink })); y += h + 10; }
  els.push(line([left, -4, left, y - 6], { calm: true }));
  return { els, w: W, h: y - 8, bad, said };
}
const slice = (cx, cy, r, a, b) => { const p = [cx, cy], n = Math.max(3, Math.ceil(Math.abs(b - a) / .16)); for (let i = 0; i <= n; i++) { const t = a + (b - a) * i / n; p.push(cx + r * Math.cos(t), cy + r * Math.sin(t)); } return p; };
function pie(rows, W) {
  const all = pairs(rows), bad = rows.filter((_, i) => !all[i]), list = all.filter(b => b && b.v > 0); if (!list.length || list.length > 10) return null;
  const total = list.reduce((a, b) => a + b.v, 0), r = Math.min(92, W * .27), beside = W > 2 * r + 24 + Math.max(...list.map(b => wide(`${b.name}  ${b.shown}`, 16))) + 26, cx = beside ? r + 4 + Math.max(0, (W - 2 * r - 230) / 2) : W / 2, els = []; let a = -Math.PI / 2;
  list.forEach((b, i) => { b.ink ||= tone(i); const to = a + b.v / total * 2 * Math.PI; els.push(list.length === 1 ? { t: 'oval', x: cx - r, y: 4, w: 2 * r, h: 2 * r, ink: b.ink, fill: b.ink } : area(slice(cx, r + 4, r, a, to), { ink: b.ink, fill: b.ink, ...(i > 3 && { shade: 'lines' }) })); const share = b.v / total; if (share > .07 && i < 4) { const m = (a + to) / 2; els.push(words(cx + r * .64 * Math.cos(m), r + 9 + r * .64 * Math.sin(m), Math.round(share * 100) + '%', 15, { al: .5, ink: b.ink })); } a = to; });
  let y = beside ? Math.max(18, r + 4 - list.length * 13 + 14) : 2 * r + 34; const x = beside ? cx + r + 24 : Math.max(0, W / 2 - 100);
  list.forEach((b, i) => { els.push({ t: 'box', x, y: y - 13, w: 15, h: 15, ink: b.ink, fill: b.ink, sharp: true, ...(i > 3 && { shade: 'lines' }) }, words(x + 24, y, `${b.name}  ${b.shown}`, 16)); y += 26; });
  return { els, w: W, h: Math.max(2 * r + 8, y - 16), bad, said: `a pie chart: ${list.map(b => b.name + ' ' + b.shown).join(', ')}` };
}
/** Fractions as cut circles, and as bars when there are many parts. */
function fraction(rows, W) {
  const all = [], bad = [];
  for (const raw of rows.join('|').split(/[|,]|\s+(?:and|vs|र)\s+|(?=[+=<>])/)) { const s = raw.trim(); if (!s) continue; const l = label(s), sign = l.text.match(/^[+=<>−-]\s*/)?.[0].trim() || '', m = l.text.replace(/^[+=<>−-]\s*/, '').match(/^(?:([\d०-९]+)\s+)?([\d०-९]+)\s*\/\s*([\d०-९]+)\s*(.*)$/); if (m && num(m[3]) > 0 && num(m[3]) <= 100) all.push({ sign, whole: num(m[1] || 0), a: num(m[2]), b: num(m[3]), more: m[4], ink: l.ink || tone(all.length) }); else if (l.text) bad.push(raw); }
  if (!all.length) return null;
  const els = [], r = Math.min(46, W * .13); let x = 0, y = 0, high = 0, start = 0; const centre = () => { for (const e of els.slice(start)) { const d = (W - x + 18) / 2; if (e.p) e.p = e.p.map((v, i) => (i % 2 ? v : v + d)); else e.x += d; } start = els.length; };
  for (const f of all) {
    const full = f.whole * f.b + f.a, n = Math.min(6, Math.max(1, Math.ceil(full / f.b))), bar = f.b > 12, w = bar ? Math.min(W, 200) : n * (2 * r + 10) - 10, lead = f.sign ? 26 : 0;
    if (x && x + lead + w > W) { centre(); x = 0; y += high + 20; high = 0; }
    if (f.sign) { els.push(words(x + 6, y + r + 6, f.sign, 24, { al: .5 })); x += lead; }
    if (bar) { const c = Math.ceil(Math.sqrt(f.b * 2.2)), s = w / c; for (let i = 0; i < f.b * n; i++) els.push({ t: 'box', x: x + i % c * s, y: y + Math.floor(i / c) * s, w: s, h: s, ink: f.ink, ...(i < full && { fill: f.ink }), sharp: true, calm: true, fine: true }); high = Math.max(high, Math.ceil(f.b * n / c) * s + 40); }
    else for (let k = 0; k < n; k++) {
      const cx = x + r + k * (2 * r + 10), cy = y + r;
      for (let i = 0; i < f.b; i++) if (k * f.b + i < full) els.push(f.b === 1 ? { t: 'oval', x: cx - r, y, w: 2 * r, h: 2 * r, ink: f.ink, fill: f.ink } : area(slice(cx, cy, r, -Math.PI / 2 + i * 2 * Math.PI / f.b, -Math.PI / 2 + (i + 1) * 2 * Math.PI / f.b), { fill: f.ink, shade: 'lines', plain: true, ink: f.ink }));
      els.push({ t: 'oval', x: cx - r, y, w: 2 * r, h: 2 * r, ink: f.ink });
      if (f.b > 1) for (let i = 0; i < f.b; i++) { const t = -Math.PI / 2 + i * 2 * Math.PI / f.b; els.push(line([cx, cy, cx + r * Math.cos(t), cy + r * Math.sin(t)], { ink: f.ink, calm: true, fine: true })); }
      high = Math.max(high, 2 * r + 62);
    }
    const cx = x + w / 2, top = y + (bar ? high - 40 : 2 * r) + 20, lead2 = f.whole ? wide(String(f.whole), 20) + 6 : 0, half = Math.max(wide(String(f.a), 18), wide(String(f.b), 18)) / 2 + 3;
    if (f.whole) els.push(words(cx - half - 7, top + 14, String(f.whole), 20, { al: 1, ink: f.ink }));
    els.push(words(cx, top, String(f.a), 18, { al: .5, ink: f.ink }), line([cx - half, top + 6, cx + half, top + 6], { ink: f.ink, calm: true, fine: true }), words(cx, top + 24, String(f.b), 18, { al: .5, ink: f.ink }));
    if (f.more) { els.push(words(cx + half + 8, top + 13, f.more, 16)); } void lead2;
    x += w + 18;
  }
  centre();
  return { els, w: W, h: y + high, bad, said: `the fractions ${all.map(f => (f.whole ? f.whole + ' ' : '') + f.a + '/' + f.b).join(', ')}` };
}

// Shapes of geometry. Sides and angles that are given set the shape, and are written on it.
const RAD = Math.PI / 180, SHAPE = /^(right(?:-angled)?\s+triangle|triangle|square|rectangle|rhombus|parallelogram|trapezium|trapezoid|circle|semicircle|angle|cube|cuboid|cylinder|cone|sphere|pentagon|hexagon|heptagon|octagon|polygon)\b\s*(.*)$/i;
const sizes = s => [...s.matchAll(/([a-z]+)?\s*=?\s*([\d०-९]+(?:\.[\d०-९]+)?)\s*(cm|mm|km|m|ft|in|°|units?|मि|से\.?मि\.?|degrees?)?(?![\w])/gi)].map(m => ({ k: (m[1] || '').toLowerCase(), v: num(m[2]), text: m[2] + (m[3] ? (/^(°|deg)/.test(m[3]) ? '°' : ' ' + m[3]) : '') }));
function shape(rows, W) {
  const all = [], bad = [];
  for (const raw of rows) {
    const l = label(raw), m = l.text.match(SHAPE), at = l.text.match(/^(?:angle\s+|side\s+|∠\s*)?([\p{Lu}]{1,3}|height|radius|diameter|base|r|d|h|[\p{Ll}])\s*(?:=|:|\s)\s*(.+)$/u);
    if (m && !(m[1].toLowerCase() === 'angle' && all.length && /^[A-Z]\s*=/.test(m[2]))) { const name = m[2].match(/^([A-Z](?:\s?[A-Z]){0,5})(?![a-z])/)?.[1].replace(/\s/g, '') || ''; all.push({ kind: m[1].toLowerCase().replace('-angled', '').replace('trapezoid', 'trapezium'), name, n: sizes(m[2].slice(name ? m[2].indexOf(name[name.length - 1]) + 1 : 0)), ink: l.ink || tone(all.length), says: {} }); }
    else if (at && all.length) { const s = all[all.length - 1], key = at[1]; if (/^angle|^∠/i.test(l.text) && key.length === 3) s.says[key[1]] = at[2]; else s.says[key] = at[2]; } else bad.push(raw);
  }
  if (!all.length) return null;
  const made = all.map(s => SHAPES[s.kind] ? SHAPES[s.kind](s, W) : polygon(s)), els = []; let x = 0, y = 0, high = 0, row = [];
  const put = () => { let at = (W - x + 26) / 2; for (const m of row) { els.push(...scale(m.els, 1, at - m.box[0], y - m.box[1])); at += m.box[2] - m.box[0] + 26; } y += high + 24; x = 0; high = 0; row = []; };
  for (const m of made) { m.box = bounds(m.els); const k = Math.min(1, W / (m.box[2] - m.box[0])); if (k < 1) { scale(m.els, k); m.box = bounds(m.els); } const w = m.box[2] - m.box[0]; if (x && x + w > W) put(); row.push(m); x += w + 26; high = Math.max(high, m.box[3] - m.box[1]); }
  put();
  return { els, w: W, h: y - 24, bad, said: all.map(s => `a ${s.kind}${s.name ? ' ' + s.name : ''}`).join(', ') };
}
/** The room that things take: [left, top, right, bottom]. */
export function bounds(els) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const at = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const e of els) { if (e.p) for (let i = 0; i < e.p.length; i += 2) at(e.p[i], e.p[i + 1]); else if (e.t === 'words') { const w = Math.max(...e.lines.map(s => wide(s, e.size))); at(e.x - w * e.al, e.y - e.size * .85); at(e.x + w * (1 - e.al), e.y + (e.lines.length - 1) * e.size * LINE + e.size * .32); } else { at(e.x, e.y); at(e.x + (e.w ?? e.size), e.y + (e.h ?? e.size)); } }
  return els.length ? [x0, y0, x1, y1] : [0, 0, 0, 0];
}
/** A closed shape with its corners named outside, its sides labelled and its angles marked. p: corners as [x, y], going round. */
function corners(p, { names = '', sides = [], angles = [], ink }) {
  const n = p.length, c = p.reduce((a, q) => [a[0] + q[0] / n, a[1] + q[1] / n], [0, 0]), els = [area(p.flat(), { ink, fill: ink })];
  p.forEach((q, i) => {
    const a = p[(i + n - 1) % n], b = p[(i + 1) % n], u = Math.atan2(a[1] - q[1], a[0] - q[0]), v = Math.atan2(b[1] - q[1], b[0] - q[0]); let d = v - u; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    const m = u + d / 2, say = angles[i];
    if (names[i]) els.push(words(q[0] - 17 * Math.cos(m), q[1] - 17 * Math.sin(m) + 6, names[i], 19, { al: .5 }));
    if (say !== undefined) { if (Math.abs(Math.abs(d) - Math.PI / 2) < .02) { const s = 13, A = [Math.cos(u) * s, Math.sin(u) * s], B = [Math.cos(v) * s, Math.sin(v) * s]; els.push(line([q[0] + A[0], q[1] + A[1], q[0] + A[0] + B[0], q[1] + A[1] + B[1], q[0] + B[0], q[1] + B[1]], { calm: true, fine: true })); if (say && !/^90/.test(say)) els.push(words(q[0] + 32 * Math.cos(m), q[1] + 32 * Math.sin(m) + 5, say, 15, { al: .5 })); } else { const arc = []; for (let k = 0; k <= 5; k++) arc.push(q[0] + 20 * Math.cos(u + d * k / 5), q[1] + 20 * Math.sin(u + d * k / 5)); els.push(line(arc, { calm: true, fine: true, curve: true })); if (say) { const far = 34 + Math.max(0, 40 - Math.abs(d) / RAD) * .5; els.push(words(q[0] + far * Math.cos(m), q[1] + far * Math.sin(m) + 5, say, 15, { al: .5 })); } } }
    if (sides[i]) { const mx = (q[0] + b[0]) / 2, my = (q[1] + b[1]) / 2; let nx = b[1] - q[1], ny = q[0] - b[0]; const len = Math.hypot(nx, ny) || 1; nx /= len; ny /= len; if ((mx + nx - c[0]) ** 2 + (my + ny - c[1]) ** 2 < (mx - nx - c[0]) ** 2 + (my - ny - c[1]) ** 2) { nx = -nx; ny = -ny; } els.push(words(mx + nx * 11, my + ny * 15 + 5, sides[i], 17, { al: nx > .5 ? 0 : nx < -.5 ? 1 : .5 })); }
  });
  return els;
}
const fit = (p, w, h) => { const xs = p.map(q => q[0]), ys = p.map(q => q[1]), k = Math.min(w / (Math.max(...xs) - Math.min(...xs) || 1), h / (Math.max(...ys) - Math.min(...ys) || 1)); return p.map(q => [(q[0] - Math.min(...xs)) * k, (q[1] - Math.min(...ys)) * k]); };
const said = (s, a, b) => s.says[a + b] ?? s.says[b + a];
function triangle(s) {
  const N = (s.name || '').padEnd(3).slice(0, 3), [A, B, C] = N, right = s.kind.startsWith('right'), given = s.n.filter(x => !/°/.test(x.text)).map(x => x.text);
  // Three numbers go round from A: AB, BC, CA. The legs of a right triangle meet in B.
  const text = [said(s, A, B) ?? given[0], said(s, B, C) ?? given[1] ?? s.says.base, said(s, C, A) ?? given[2]], say = [s.says[A], s.says[B], s.says[C]];
  if (right && !say.some(x => num(x) === 90)) say[1] = '90°';
  const L = text.map(x => { const v = num(x); return v > 0 ? v : 0; }), G = say.map(x => { const v = num(x); return v > 0 && v < 180 ? v * RAD : 0; }), was = L.some(Boolean);
  // L[i] goes from corner i to i+1 and lies across from corner i+2
  if (!was && G.filter(Boolean).length < 2) { if (G.some(g => Math.abs(g - Math.PI / 2) < .01)) { const i = G.findIndex(g => Math.abs(g - Math.PI / 2) < .01); L[i] = 4; L[(i + 2) % 3] = 3; } else if (!G.some(Boolean)) L.splice(0, 3, 6, 7, 5.4); } if (!L.some(Boolean)) L[1] = 5;
  for (let r = 0; r < 9; r++) for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3, k = (i + 2) % 3, a = L[j], b = L[k], c = L[i];  // c lies across from corner k; a across from i; b across from j
    if (!G[i] && G[j] && G[k]) G[i] = Math.PI - G[j] - G[k];
    if (a && b && c && !G[k]) G[k] = Math.acos(clamp((a * a + b * b - c * c) / (2 * a * b), -1, 1));
    if (a && b && G[k] && !c) L[i] = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(G[k]));
    if (a && G[i] && G[j] && !b) L[k] = a * Math.sin(G[j]) / Math.sin(G[i]);
    if (a && G[i] && G[k] && !c) L[i] = a * Math.sin(G[k]) / Math.sin(G[i]);
    if (a && b && G[i] && !G[j]) { const v = b * Math.sin(G[i]) / a; if (v <= 1) G[j] = Math.asin(v); }
    if (r === 5 && !(L[0] && L[1] && L[2])) { const v = L.find(Boolean) || 5; if (!G[1]) G[1] = 1.05; else if (!L[1]) L[1] = v * 1.1; else if (!L[0]) L[0] = v * .9; }
  }
  let [c, a] = L, angle = G[1]; if (!(c > 0 && a > 0 && angle > .05 && angle < 3.1)) { c = 6; a = 7; angle = .9; }
  const p = fit([[c * Math.cos(angle), -c * Math.sin(angle)], [0, 0], [a, 0]], 210, 160), els = corners(p, { names: N.trim() && N, sides: text, angles: say, ink: s.ink });
  const h = s.says.height ?? s.says.h; if (h) { const foot = p[1][1]; els.push(line([p[0][0], p[0][1], p[0][0], foot], { dash: true, calm: true }), words(p[0][0] + (p[0][0] > p[2][0] / 2 ? -7 : 7), (p[0][1] + foot) / 2 + 22, h, 16, { ink: 'red', al: p[0][0] > p[2][0] / 2 ? 1 : 0 })); }
  return { els };
}
function box4(s, slant = 0, top = 1) {
  const text = s.n.map(x => x.text), N = s.name, square = /square|rhombus/.test(s.kind), get = (i, j) => (N.length > 3 ? said(s, N[i], N[j]) : undefined), w0 = get(3, 2) ?? get(0, 1) ?? s.says.base ?? s.says.length ?? s.says.l ?? text[0], h0 = square ? get(1, 2) : get(1, 2) ?? get(3, 0) ?? s.says.height ?? s.says.h ?? s.says.b ?? text[s.kind === 'trapezium' ? 2 : 1];
  const w = num(w0) || (square ? 5 : 8), h = square ? w : num(h0) || w * .6, k = Math.min(200 / w, 140 / h), W = Math.max(56, w * k), H = Math.max(40, h * k), d = slant * H, second = s.kind === 'trapezium' ? num(text[1]) / w : top, t = second > 0 ? clamp(second, .2, 1.6) : .6;
  const p = s.kind === 'trapezium' ? [[W * (1 - t) / 2, 0], [W * (1 + t) / 2, 0], [W, H], [0, H]] : [[d, 0], [W + d, 0], [W, H], [0, H]];
  const straight = !slant && s.kind !== 'trapezium', els = corners(p, { names: N, sides: s.kind === 'trapezium' ? [text[1], '', w0, ''] : ['', square && !get(1, 2) ? w0 : straight ? h0 : '', w0, ''], angles: [0, 1, 2, 3].map(i => s.says[N[i]] ?? (straight ? '' : undefined)), ink: s.ink });
  if (!straight && s.kind !== 'rhombus' && h0) els.push(line([p[0][0], 0, p[0][0], H], { dash: true, calm: true }), words(p[0][0] + 7, H / 2 + 6, h0, 16, { ink: 'red' }));
  return { els };
}
function ring(s, half) {
  const text = s.says.radius ?? s.says.r, wide_ = s.says.diameter ?? s.says.d ?? s.n.find(x => /^d/.test(x.k))?.text, r0 = text ?? (wide_ ? undefined : s.n[0]?.text), r = 78, els = [];
  if (half) { const p = []; for (let i = 0; i <= 24; i++) p.push(r - r * Math.cos(Math.PI * i / 24), r - r * Math.sin(Math.PI * i / 24)); els.push(area(p, { ink: s.ink, fill: s.ink })); } else els.push({ t: 'oval', x: 0, y: 0, w: 2 * r, h: 2 * r, ink: s.ink, fill: s.ink });
  els.push({ t: 'oval', x: r - 4, y: r - 4, w: 8, h: 8, ink: 'red', fill: 'red', solid: true });
  if (r0) els.push(line([r, r, 2 * r - 1, r], { ink: 'red', calm: true }), words(r * 1.48, r - 9, /=/.test(r0) ? r0 : `r = ${r0}`, Math.min(17, 17 * r * .84 / wide(`r = ${r0}`, 17)), { al: .5, ink: 'red' }));
  if (wide_) els.push(line([1, r, 2 * r - 1, r], { ink: 'red', calm: true, arrow: 'both' }), words(r, r - 11, /=/.test(wide_) ? wide_ : `d = ${wide_}`, 17, { al: .5, ink: 'red' }));
  if (s.name) els.push(words(r - 10, r + 22, s.name[0], 18, { al: .5 }));
  return { els };
}
const polygon = s => { const n = { pentagon: 5, hexagon: 6, heptagon: 7, octagon: 8 }[s.kind] || clamp(Math.round(s.n.shift()?.v || 6), 3, 12), p = []; for (let i = 0; i < n; i++) { const t = -Math.PI / 2 + (i + (n % 2 ? 0 : .5)) * 2 * Math.PI / n; p.push([78 + 78 * Math.cos(t), 78 + 78 * Math.sin(t)]); } return { els: corners(p, { names: s.name, sides: s.n[0] ? Array.from({ length: n }, (_, i) => (i === Math.floor(n / 2) ? s.n[0].text : '')) : [], ink: s.ink }) }; };
const half = (cx, cy, rx, ry, a, b) => { const p = []; for (let i = 0; i <= 16; i++) { const t = (a + (b - a) * i / 16) * RAD; p.push(cx + rx * Math.cos(t), cy + ry * Math.sin(t)); } return p; };
const get = (s, i, ...keys) => { for (const k of keys) if (s.says[k]) return s.says[k]; return s.n[i]?.text; };
const SHAPES = {
  triangle, 'right triangle': triangle, rectangle: s => box4(s), square: s => box4(s), parallelogram: s => box4(s, .35), rhombus: s => box4(s, .35), trapezium: s => box4(s), circle: s => ring(s), semicircle: s => ring(s, true),
  angle(s) {
    const v = clamp(s.n[0]?.v || num(Object.values(s.says)[0]) || 60, 1, 359), t = -v * RAD, L = 130, [a, b, c] = s.name.length === 3 ? s.name : ['', s.name[0] || '', ''], x = L * Math.cos(t), y = L * Math.sin(t), els = [line([0, 0, L, 0], { arrow: 'end', calm: true, ink: s.ink }), line([0, 0, x, y], { arrow: 'end', calm: true, ink: s.ink })];
    if (v === 90) els.push(line([18, 0, 18, -18, 0, -18], { calm: true, ink: 'red' })); else els.push(line(half(0, 0, 34, 34, 0, -v), { curve: true, calm: true, ink: 'red' }));
    els.push(words(58 * Math.cos(t / 2), 58 * Math.sin(t / 2) + 6, figure(v) + '°', 19, { al: .5, ink: 'red' }));
    if (b) els.push(words(-12, 16, b, 19, { al: .5 })); if (a) els.push(words(x + 14 * Math.sin(-t) * (x < 0 ? -1 : 1), y - 6, a, 19, { al: .5 })); if (c) els.push(words(L, 24, c, 19, { al: .5 }));
    return { els };
  },
  cube: s => SHAPES.cuboid({ ...s, n: s.n[0] ? [s.n[0], { ...s.n[0], text: '' }, { ...s.n[0], text: '' }] : [] }),
  cuboid(s) {
    const t = [get(s, 0, 'l', 'length'), get(s, 1, 'b', 'w', 'breadth', 'width'), get(s, 2, 'h', 'height')], v = t.map((x, i) => s.n[i]?.v || num(x) || 0), eq = s.kind === 'cube' || !v[0], w0 = eq ? 1 : v[0], d0 = eq ? (s.kind === 'cube' ? 1 : .6) : v[1] || w0, h0 = eq ? (s.kind === 'cube' ? 1 : .6) : v[2] || w0, k = Math.min(150 / w0, 120 / h0), w = w0 * k, h = Math.max(34, h0 * k), d = clamp(d0 * k * .45, 22, 70), y = d * .7, c = { ink: s.ink };
    return { els: [area([0, y, w, y, w, y + h, 0, y + h], { ...c, fill: s.ink }), area([0, y, d, 0, w + d, 0, w, y], { ...c, fill: s.ink }), area([w, y, w + d, 0, w + d, h, w, y + h], { ...c, fill: s.ink }), line([0, y + h, d, h, d, 0], { dash: true, calm: true, fine: true }), line([d, h, w + d, h], { dash: true, calm: true, fine: true }),
      ...(t[0] ? [words(w / 2, y + h + 21, t[0], 17, { al: .5 })] : []), ...(t[1] ? [words(w + d / 2 + 9, y / 2 + h + 14, t[1], 17)] : []), ...(t[2] ? [words(w + d + 9, h / 2 + 5, t[2], 17)] : [])] };
  },
  cylinder(s) { const r = 58, e = 17, h = 120, a = get(s, 0, 'r', 'radius'), b = get(s, 1, 'h', 'height'), c = { ink: s.ink }; return { els: [area([...half(r, e, r, e, 180, 360), ...half(r, h, r, e, 0, 180)], { ...c, fill: s.ink }), { t: 'oval', x: 0, y: 0, w: 2 * r, h: 2 * e, ...c, fill: s.ink }, line(half(r, h, r, e, 180, 360), { dash: true, curve: true, calm: true, fine: true }), ...(a ? [line([r, e, 2 * r, e], { ink: 'red', calm: true }), words(2 * r + 8, e + 4, `r = ${a}`, 17, { ink: 'red' })] : []), ...(b ? [words(2 * r + 8, h / 2 + 16, `h = ${b}`, 17)] : [])] }; },
  cone(s) { const r = 62, e = 17, h = 128, a = get(s, 0, 'r', 'radius'), b = get(s, 1, 'h', 'height'); return { els: [area([r, 0, ...half(r, h, r, e, 0, 180)], { ink: s.ink, fill: s.ink }), line(half(r, h, r, e, 180, 360), { dash: true, curve: true, calm: true, fine: true }), ...(b ? [line([r, 2, r, h], { dash: true, calm: true }), words(r + 5, h * .78, `h = ${b}`, 15)] : []), ...(a ? [line([r, h, 2 * r, h], { ink: 'red', calm: true }), words(2 * r + 8, h + 5, `r = ${a}`, 17, { ink: 'red' })] : [])] }; },
  sphere(s) { const r = 74, a = get(s, 0, 'r', 'radius'), c = { ink: s.ink, calm: true }; return { els: [{ t: 'oval', x: 0, y: 0, w: 2 * r, h: 2 * r, ink: s.ink, fill: s.ink }, line(half(r, r, r, 20, 0, 180), { ...c, curve: true }), line(half(r, r, r, 20, 180, 360), { ...c, curve: true, dash: true, fine: true }), ...(a ? [line([r, r, 2 * r, r], { ink: 'red', calm: true }), words(2 * r + 8, r + 5, `r = ${a}`, 17, { ink: 'red' })] : [])] }; },
};

// A free drawing, on a field 100 wide and about 60 high. Rows are read kindly: brackets, commas, quotes and several shapes in a row are fine.
const NEED = { line: 4, arrow: 4, dash: 4, circle: 3, oval: 4, box: 4, diamond: 4, poly: 6, arc: 5, curve: 6, dot: 2, text: 2 }, SAME = { rect: 'box', rectangle: 'box', square: 'box', ellipse: 'oval', polygon: 'poly', triangle: 'poly', polyline: 'line', path: 'line', dashed: 'dash', dashline: 'dash', point: 'dot', label: 'text', write: 'text', word: 'text', words: 'text' };
const TINT = Object.fromEntries(Object.entries({ gold: 'sun star bulb lightning coins wheat egg rainbow', green: 'tree pine leaf plant bug turtle', blue: 'water drop rain cloud snow fish wind earth', red: 'fire heart apple flower' }).flatMap(([c, w]) => w.split(' ').map(x => [x, c])));
function sketch(rows, W) {
  const all = [], bad = [], colour = COLOURS.join('|'), known = w => NEED[w] || SAME[w] || picture(w);
  const split = rows.flatMap(r => r.replace(/[a-z_]\w*\s*=\s*(?=[-\d"'])/gi, ' ').replace(new RegExp(`(\\s|;|\\))((?:(?:${colour})\\s+)?([a-z]+))(?=[\\s(:]*-?\\d+(?:\\.\\d+)?[\\s,]+-?\\d)`, 'gi'), (m, a, b, w) => (known(w.toLowerCase()) ? '\n' + b : m)).split('\n')).reduce((all, x) => { const last = all[all.length - 1]; if (last !== undefined && COLOURS.includes(last.trim().toLowerCase())) all[all.length - 1] = last + ' ' + x; else all.push(x); return all; }, []);
  for (const raw of split) {
    let s = raw.trim(); if (!s) continue;
    const quoted = s.match(/["“']([^"”']+)["”']/)?.[1]; if (quoted) s = s.replace(/["“'][^"”']+["”']/, ' ');
    let w = s.replace(/[(),:[\]{}]/g, ' ').split(/\s+/).filter(Boolean), ink = '', fill = false;
    for (let k = 0; k < 2; k++) { if (COLOURS.includes(w[0]?.toLowerCase())) ink = w.shift().toLowerCase(); if (/^(black|grey|gray|filled)$/i.test(w[0])) fill = /filled/i.test(w.shift()); }
    const first = (w.shift() || '').toLowerCase(), kind = NEED[first] ? first : SAME[first] || (picture(first) ? 'pic' : ''), n = [], need = kind === 'pic' ? 2 : NEED[kind];
    while (w.length && !(kind === 'text' && n.length === 0 && !/^-?\d/.test(w[0]) && !quoted && w.slice(-2).every(x => /^-?\d/.test(x))) && /^-?\d*\.?\d+%?$/.test(w[0]) && n.length < ({ line: 60, poly: 60, pic: 3 }[kind] || need || 0)) n.push(parseFloat(w.shift()));
    if (kind === 'text' && !n.length && w.length > 2) { n.push(...w.splice(-2).map(Number)); }
    const rest = []; while (w.length) { const x = w.shift(); if (COLOURS.includes(x.toLowerCase()) && !w.length && !ink && rest.length === 0 && kind !== 'text') ink = x.toLowerCase(); else rest.push(x); }
    if (!kind || n.length < need) { bad.push(raw.trim()); continue; }
    all.push({ kind, name: kind === 'pic' ? picture(first) : '', n, ink, fill, text: label(quoted || rest.join(' ')).text });
  }
  if (!all.length) return null;
  // The room it was drawn in, whatever scale the teacher thought in
  const at = [], add = (...p) => at.push(...p);
  for (const { kind, n } of all) { const [a, b, c, d] = n; if (kind === 'circle' || kind === 'arc') add([a - c, b - c], [a + c, b + c]); else if (kind === 'oval') add([a - c, b - d], [a + c, b + d]); else if (kind === 'box' || kind === 'diamond') add([a, b], [a + c, b + d]); else if (kind === 'pic') { const s = c || 14; add([a - s / 2, b - s / 2], [a + s / 2, b + s / 2]); } else for (let i = 0; i + 1 < n.length; i += 2) add([n[i], n[i + 1]]); }
  const x0 = Math.min(...at.map(p => p[0])), x1 = Math.max(...at.map(p => p[0])), y0 = Math.min(...at.map(p => p[1])), y1 = Math.max(...at.map(p => p[1])), wide0 = Math.max(x1 - x0, 1), high0 = Math.max(y1 - y0, 1);
  const k = Math.min((W - 24) / wide0, 330 / high0, wide0 <= 130 ? W / 58 : Infinity), X = v => (v - x0) * k, Y = v => (v - y0) * k, els = [], late = [], holds = [];
  for (const s of all) {
    const { kind, n, ink, text } = s, [a, b, c, d, e, f] = n, more = { ink, ...(s.fill && { fill: ink || 'gold' }) };
    if (kind === 'box' || kind === 'oval' || kind === 'circle' || kind === 'diamond') {
      let q = kind === 'circle' ? [X(a - c), Y(b - c), 2 * c * k, 2 * c * k] : kind === 'oval' ? [X(a - c), Y(b - d), 2 * c * k, 2 * d * k] : [X(a), Y(b), c * k, d * k]; const t = kind === 'circle' ? 'oval' : kind;
      if (text) {  // it grows until its words fit
        let size = 17, room = t === 'box' ? 1 : .72, lines; for (; size > 13; size--) { lines = wrap(text, size, q[2] * room - 12); if (Math.max(...lines.map(l => wide(l, size))) <= q[2] * room - 10 && lines.length * size * LINE <= q[3] * room) break; }
        lines = wrap(text, size, Math.max(q[2] * room - 12, 64)); const w = Math.max(q[2], (Math.max(...lines.map(l => wide(l, size))) + 14) / room), h = Math.max(q[3], (lines.length * size * LINE + 8) / room); q = [q[0] - (w - q[2]) / 2, q[1] - (h - q[3]) / 2, w, h]; holds.push({ q, t, lines, size, more: { ...more, fill: more.fill || ink || tone(holds.length), ink: ink || tone(holds.length) } });
      } else els.push({ t, x: q[0], y: q[1], w: q[2], h: q[3], ...more, ...(kind === 'box' && { sharp: true }) });
      continue;
    }
    if (kind === 'pic') { const g = Math.max(26, (c || 14) * k); els.push({ t: 'pic', name: s.name, x: X(a) - g / 2, y: Y(b) - g / 2, size: g, ink: ink || TINT[s.name] || '' }); if (text) late.push([X(a), Y(b) + g / 2 + 14, text, ink, .5]); continue; }
    if (kind === 'dot') { els.push({ t: 'oval', x: X(a) - 5, y: Y(b) - 5, w: 10, h: 10, ink, fill: ink || 'ink', solid: true }); if (text) late.push([X(a) + 9, Y(b) - 6, text, ink, 0]); continue; }
    if (kind === 'text') { if (text) late.push([X(a), Y(b), text, ink, 0]); else bad.push('text ' + n.join(' ')); continue; }
    if (kind === 'poly') { els.push(area(n.slice(0, n.length & ~1).map((v, i) => (i % 2 ? Y(v) : X(v))), more)); if (text) { const m = n.length >> 1; late.push([X(n.reduce((p, v, i) => p + (i % 2 ? 0 : v), 0) / m), Y(n.reduce((p, v, i) => p + (i % 2 ? v : 0), 0) / m) + 5, text, ink, .5]); } continue; }
    let p; if (kind === 'curve') { p = []; for (let i = 0; i <= 6; i++) { const t = i / 6, u = 1 - t; p.push(X(u * u * a + 2 * u * t * c + t * t * e), Y(u * u * b + 2 * u * t * d + t * t * f)); } } else if (kind === 'arc') p = half(X(a), Y(b), c * k, c * k, d, e); else p = n.slice(0, kind === 'line' ? n.length & ~1 : 4).map((v, i) => (i % 2 ? Y(v) : X(v)));
    els.push(line(p, { ink, ...(kind === 'arrow' && { arrow: 'end' }), ...(kind === 'dash' && { dash: true }), ...((kind === 'curve' || kind === 'arc') && { curve: true }) }));
    if (text) {  // beside the middle of the line, on its upper side
      const m = p.length === 4 ? 0 : Math.max(0, (p.length >> 2) * 2 - 2), x = p.length === 4 ? (p[0] + p[2]) / 2 : p[m + 2], y = p.length === 4 ? (p[1] + p[3]) / 2 : p[m + 3]; let nx = p[m + 3] - p[m + 1], ny = p[m] - p[m + 2]; const len = Math.hypot(nx, ny) || 1; nx /= len; ny /= len; if (ny > 0 || (ny === 0 && nx < 0)) { nx = -nx; ny = -ny; }
      late.push([x + nx * 10, y + ny * 12 + 5, text, ink, Math.abs(nx) < .35 ? .5 : nx > 0 ? 0 : 1]);
    }
  }
  // Boxes with words in them do not lie on each other, unless one holds the other
  // Several in the same place shrink to their words first
  const small = new Set(holds.filter(a => holds.some(b => a !== b && Math.max(...a.q.map((v, i) => Math.abs(v - b.q[i]))) < 12))); for (const { q, lines, size } of small) { const w = Math.min(q[2], Math.max(...lines.map(l => wide(l, size))) + 34), h = Math.min(q[3], lines.length * size * LINE + 18); q[0] += (q[2] - w) / 2; q[1] += (q[3] - h) / 2; q[2] = w; q[3] = h; }
  for (let r = 0; r < 30; r++) { let moved = false; holds.forEach((a, i) => holds.slice(i + 1).forEach(b => { const [p, q] = [a.q, b.q], ox = Math.min(p[0] + p[2], q[0] + q[2]) - Math.max(p[0], q[0]) + 8, oy = Math.min(p[1] + p[3], q[1] + q[3]) - Math.max(p[1], q[1]) + 8; if (ox <= 0 || oy <= 0) return; moved = true; const side = ox < oy ? 0 : 1, by = (side ? oy : ox) / 2 + .5, back = p[side] + p[side + 2] / 2 <= q[side] + q[side + 2] / 2 ? 1 : -1; p[side] -= by * back; q[side] += by * back; })); if (!moved) break; }
  for (const { q, t, lines, size, more } of holds) els.push({ t, x: q[0], y: q[1], w: q[2], h: q[3], ...more, group: 'k' + els.length }, middle(q[0] + q[2] / 2, q[1] + q[3] / 2, lines, size, { group: 'k' + els.length }));
  // Loose words look for a free place near theirs
  const taken = [...holds.map(h => [h.q[0], h.q[1], h.q[0] + h.q[2], h.q[1] + h.q[3]])];
  for (const [x, y, text, ink, al] of late) { const lines = wrap(text, 16, Math.min(170, W * .6)), w = Math.max(...lines.map(l => wide(l, 16))), h = lines.length * 16 * LINE, box = (dx, dy) => [x - w * al + dx, y - 14 + dy, x - w * al + w + dx, y - 14 + h + dy], free = b => !taken.some(t => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]), way = [[0, 0], [0, -20], [0, 20], [14, 0], [-14, 0], [0, -38], [0, 38], [w / 2 + 8, 0], [-w / 2 - 8, 0], [0, 56]].find(([dx, dy]) => free(box(dx, dy))) || [0, 0]; taken.push(box(...way)); els.push(words(x + way[0], y + way[1], lines, 16, { ink, al })); }
  const b = bounds(els), q = Math.min(1, W / (b[2] - b[0])); scale(els, q, (W - (b[2] - b[0]) * q) / 2 - b[0] * q, -b[1] * q);
  const texts = [...holds.map(h => h.lines.join(' ')), ...late.map(l => l[2])];
  return { els, w: W, h: (b[3] - b[1]) * q, bad, said: `${all.length} shapes${texts.length ? ' with the words ' + texts.join(', ') : ''}` };
}
const MAKE = { flow, cycle, tree, sentence, table, timeline, numberline, graph, bars, pie, fraction, shape, sketch };
/** Which kind rows are, when the teacher did not say or said the wrong one. */
export function guess(rows) {
  const all = rows.join('\n');
  if (/(?:^|\n)\s*(?:\w+\s+)?(?:box|circle|line|arrow|dash|dot|text|poly|curve|oval|arc)[\s(:]+-?\d+[\s,]+-?\d/i.test(all)) return 'sketch';
  if (rows.some(r => ARROW.test(r))) return 'flow';
  if (rows.some(r => SHAPE.test(r.trim()))) return 'shape';
  if (rows.some(r => /^\s*(y|f\(x\))\s*=/.test(r))) return 'graph';
  if (rows.filter(r => /\|/.test(r)).length > 1) return 'table';
  if (rows.length === 1 && /\|/.test(all)) return /[=:]/.test(all) ? 'sentence' : 'flow';
  if (rows.every(r => /^\s*(\d+\s+)?\d+\/\d+/.test(r))) return 'fraction';
  if (rows.every(r => /[:=]\s*-?[\d.]+\s*\S{0,8}$/.test(r))) return 'bars';
  if (rows.some(r => /^\s+\S/.test(r))) return 'tree';
  return rows.every(r => /:/.test(r)) ? 'timeline' : 'flow';
}
/** Draws rows of a kind for a board W wide. Null if nothing came of it. */
export function draw(kind, rows, W) {
  const other = guess(rows), sure = other !== 'flow' || rows.some(r => ARROW.test(r) || /\|/.test(r));  // plain words are no reason to draw boxes instead of a graph
  for (const k of new Set(MAKE[kind] ? [kind, ...(sure ? [other] : [])] : [other])) { let r = null; try { r = MAKE[k](rows, W); } catch (e) { r = null; if (globalThis.AANGAN_STRICT) throw e; } if (r?.els.length && r.els.every(e => [e.x ?? 0, e.y ?? 0, ...(e.p || [])].every(Number.isFinite))) { for (const e of r.els) { for (const f of ['x', 'y', 'w', 'h', 'size']) if (e[f] !== undefined) e[f] = round(e[f]); if (e.p) e.p = e.p.map(round); } return { ...r, kind: k, bad: r.bad || [] }; } }
  return null;
}
