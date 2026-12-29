// The board of a call or of an answer: what is on it, and what the teacher and the reader do to it. core/js/board.js does the
// drawing; it is large, so it is fetched when a board is first needed.
let kit = null;
export const load = () => (kit ??= Promise.all([import('../engine/shared/board.js'), document.fonts?.load("20px 'Aangan Hand'", 'aक').catch(() => {})]).then(([m]) => m).catch(e => { kit = null; throw e; }));
/** saved: a board kept in a conversation. wide: how wide a new one is laid out. */
export function makeBoard(saved = null, wide = 340) {
  let line = Promise.resolve(), all = [];
  const watchers = new Set(), me = {
    data: saved, marks: [], h: 0, w: saved?.w || wide, had: !!saved, spoken: '',
    toJSON: () => me.data,
    watch(f) { watchers.add(f); return () => watchers.delete(f); },
    /** Changes come one after the other, whoever makes them. Gives what the teacher is told. */
    change: (what, given) => (line = line.catch(() => {}).then(async () => {
      const k = await load(), r = k.change(me.data, what, given, wide), gone = r.gone;
      all = gone === 'all' ? [] : gone.length ? all.filter(m => !gone.includes(m.e)) : all;
      take(k, r, [...all, ...r.add]);
      watchers.forEach(f => f(r));
      return r.said;
    })),
    /** Brings back the marks of a board that was kept. */
    ready: () => (line = line.catch(() => {}).then(async () => { if (!me.data || me.marks.length) return; const k = await load(), r = k.paint(me.data, wide); take(k, r, r.add); watchers.forEach(f => f({ add: r.add, gone: 'all', old: true })); })),
    file: async () => (await load()).excalidraw(me.data),
  };
  const take = (k, r, marks) => { me.data = r.board; me.marks = all = marks; me.h = r.h; me.w = r.board.w; me.had = marks.length > 0; me.spoken = k.spoken(r.board); };
  return me;
}
const LIGHT = { '': ['#16120e', '#f6f6f8'], red: ['#a3384e', '#fbe5e6'], green: ['#2c6741', '#e4f0e3'], blue: ['#1c3276', '#dde5f8'], gold: ['#9a5e08', '#fcf0d5'], grey: ['#676873'], faint: ['#dedfe5'], ground: ['#ffffff'] };
/** The board as a picture on white, at most `most` pixels on a side. */
export async function photo(board, most, h = board.h) {
  await load(); const pad = 24, w = board.w + 2 * pad, top = board.data?.title ? 44 : 0, high = h + top + 2 * pad, k = Math.min(3, most / Math.max(w, high)), c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = Math.round(w * k); c.height = Math.round(high * k); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.setTransform(k, 0, 0, k, pad * k, (pad + top) * k); g.lineCap = g.lineJoin = 'round'; g.textBaseline = 'alphabetic';
  if (top) { g.font = "28px 'Aangan Hand'"; g.fillStyle = LIGHT[''][0]; g.fillText(board.data.title, 0, -18, board.w); }
  for (const m of board.marks) {
    const [ink, tone] = LIGHT[m.c] || LIGHT[''];
    if (m.k === 'words') { g.fillStyle = ink; g.font = `${m.size}px 'Aangan Hand'`; g.textAlign = { 0: 'left', .5: 'center', 1: 'right' }[m.al]; g.fillText(m.text, m.x, m.y); continue; }
    g.beginPath(); for (const d of m.d) { g.moveTo(d[0], d[1]); for (let i = 2; i + 5 < d.length; i += 6) g.bezierCurveTo(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5]); }
    if (m.k === 'fill') { g.fillStyle = m.tone ? tone : ink; g.fill(); } else { g.strokeStyle = ink; g.lineWidth = m.w; g.setLineDash(m.dash ? [5, 6] : []); g.stroke(); }
  }
  return c;
}
