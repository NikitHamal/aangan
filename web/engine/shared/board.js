// The teacher's board: lines of writing and simple drawings. The apps draw what comes out of here, stroke after stroke.
const COLOURS = ['red', 'green', 'blue', 'gold'], K = .5523;
export const newBoard = () => ({ title: '', items: [], turn: 0 });

/** Puts what the teacher sent on the board. Items: { kind: 'text' | 'step' | 'sum' | 'answer' | 'ask', n?, text } or { kind: 'drawing', shapes }. */
export function write(board, { clear, title, lines = '', drawing = '' }) {
  const b = clear ? { ...newBoard(), turn: board.turn + 1 } : { ...board, items: [...board.items] };
  if (title) b.title = String(title);
  for (const raw of String(lines).split(/\n|\\n/)) {
    const s = raw.trim(), step = s.match(/^(\d+)[.)]\s+(.*)$/);
    if (!s) continue;
    if (step) b.items.push({ kind: 'step', n: step[1], text: step[2] });
    else if (/^[=!?]\s/.test(s)) b.items.push({ kind: { '=': 'sum', '!': 'answer', '?': 'ask' }[s[0]], text: s.slice(1).trim() });
    else b.items.push({ kind: 'text', text: s.replace(/^-\s+/, '') });
  }
  const shapes = String(drawing).split(/\n|\\n|;/).map(shape).filter(Boolean);
  if (shapes.length) b.items.push({ kind: 'drawing', shapes, h: Math.min(120, Math.max(24, ...shapes.map(s => s.low))) + 4 });
  if (b.items.length > 60) b.items = b.items.slice(-60);
  return b;
}
const ring = (x, y, rx, ry) => [x + rx, y, x + rx, y + K * ry, x + K * rx, y + ry, x, y + ry, x - K * rx, y + ry, x - rx, y + K * ry, x - rx, y, x - rx, y - K * ry, x - K * rx, y - ry, x, y - ry, x + K * rx, y - ry, x + rx, y - K * ry, x + rx, y];
const third = (a, b, t) => a + (b - a) * t;
const straight = pts => { const d = [pts[0], pts[1]]; for (let i = 2; i < pts.length; i += 2) { const [a, b, c, e] = [pts[i - 2], pts[i - 1], pts[i], pts[i + 1]]; d.push(third(a, c, 1 / 3), third(b, e, 1 / 3), third(a, c, 2 / 3), third(b, e, 2 / 3), c, e); } return d; };
/** One row of a drawing as { colour, dash?, d: [strokes], text?, x?, y?, low }. A stroke is a start point and then cubic curves of six numbers each. */
function shape(row) {
  let w = row.trim().replace(/[(),:]/g, ' ').split(/\s+/), colour = '';
  if (COLOURS.includes(w[0]?.toLowerCase())) colour = w.shift().toLowerCase();
  const kind = (w.shift() || '').toLowerCase(), n = [];
  while (w.length && n.length < 40 && /^-?\d*\.?\d+$/.test(w[0]) && !(kind === 'text' && n.length === 2)) n.push(Math.max(-10, Math.min(130, +w.shift())));
  const need = { line: 4, arrow: 4, dash: 4, circle: 3, oval: 4, box: 4, poly: 6, arc: 5, curve: 6, dot: 2, text: 2 }[kind];
  if (!need || n.length < need) return null;
  const [a, b, c, e, f, g] = n, out = (d, low) => ({ colour, d, low });
  if (kind === 'line') return out([straight(n.slice(0, n.length & ~1))], Math.max(b, e));
  if (kind === 'dash') return { ...out([straight(n.slice(0, 4))], Math.max(b, e)), dash: true };
  if (kind === 'arrow') { const t = Math.atan2(e - b, c - a), h = s => [c - 4 * Math.cos(t + s), e - 4 * Math.sin(t + s)]; return out([straight([a, b, c, e]), straight([...h(.5), c, e, ...h(-.5)])], Math.max(b, e) + 2); }
  if (kind === 'circle') return out([ring(a, b, c, c)], b + c);
  if (kind === 'oval') return out([ring(a, b, c, e)], b + e);
  if (kind === 'box') return out([straight([a, b, a + c, b, a + c, b + e, a, b + e, a, b])], b + e);
  if (kind === 'poly') return out([straight([...n.slice(0, n.length & ~1), a, b])], Math.max(...n.filter((_, i) => i % 2)));
  if (kind === 'curve') return out([[a, b, third(a, c, 2 / 3), third(b, e, 2 / 3), third(f, c, 2 / 3), third(g, e, 2 / 3), f, g]], Math.max(b, g, ...[.25, .5, .75].map(t => (1 - t) ** 2 * b + 2 * t * (1 - t) * e + t * t * g)));
  if (kind === 'dot') return { ...out([ring(a, b, 1.1, 1.1)], b + 2), full: true };
  if (kind === 'arc') { const pts = [], at = v => [a + c * Math.cos(v * Math.PI / 180), b + c * Math.sin(v * Math.PI / 180)]; for (let i = 0; i <= 16; i++) pts.push(...at(third(e, f, i / 16))); return out([straight(pts)], b + c); }
  return { colour, d: [], text: w.join(' '), x: a, y: b, low: b + 3 };
}
