// The dictionary on the device. A line is: word, tab, kind (w written by people, m by machine), tab, part of speech, tab, meanings split by ;
import * as tools from './tools.js';
let rows = null, back = null;

async function open() {
  if (rows) return;
  const text = new TextDecoder().decode(await tools.fileOf('dict', 'words.tsv'));
  rows = new Map(); back = new Map();
  const turned = [];
  for (const line of text.split('\n')) {
    const [word, kind, part, all] = line.split('\t');
    if (!all) continue;
    const row = { word, kind, part, means: all.split('; ') };
    rows.has(word) ? rows.get(word).push(row) : rows.set(word, [row]);
    if (/[\u0900-\u097F]/.test(word)) for (const m of row.means) { const k = m.toLowerCase().replace(/^(to|a|an|the) /, ''); if (/^[a-z' -]{2,24}$/.test(k)) back.has(k) ? back.get(k).push(row) : back.set(k, [row]); }
    else if (/^[\u0900-\u097F]+$/.test(all)) turned.push([all, word]);
  }
  // What English words turned into is a second source for words that nobody has described
  for (const [ne, en] of turned) { const r = rows.get(ne); if (!r) rows.set(ne, [{ word: ne, kind: 'm', part: '', means: [en] }]); else if (r[0].kind === 'm' && !r[0].means.includes(en) && r[0].means.length < 4) r[0].means.push(en); }
}
export const here = () => tools.has('dict');

// Nepali adds its small words to the end of a noun and its tenses to the end of a verb. The longest match wins.
const TAILS = ['हरूलाई', 'हरूले', 'हरूको', 'हरूका', 'हरूमा', 'हरूबाट', 'हरू', 'लाई', 'बाट', 'सँग', 'को', 'का', 'की', 'ले', 'मा', 'नै', 'चाहिँ', 'भन्दा', 'सम्म'];
const VERBS = ['नुहुन्छ', 'नुहोस्', 'नुपर्छ', 'िन्छ', 'न्छन्', 'न्छ', 'छन्', 'छ', 'एको', 'एका', 'एकी', 'ने', 'न', 'यो', 'ए', 'दै', 'ेर', 'ेको', 'ेका', 'े', 'नु'];
export const clean = w => w.replace(/^[^\u0900-\u097FA-Za-z]+|[^\u0900-\u097FA-Za-z]+$/g, '').replace(/[।॥]/g, '');

/** { word, rows } for a word as it stands in a text, or null. */
export async function look(raw) {
  await open();
  const w = clean(raw);
  if (!w) return null;
  if (/^[A-Za-z]/.test(w)) {
    const k = w.toLowerCase();
    for (const f of [k, k.replace(/ies$/, 'y'), k.replace(/es$/, ''), k.replace(/s$/, ''), k.replace(/ied$/, 'y'), k.replace(/ed$/, ''), k.replace(/ed$/, 'e'), k.replace(/ing$/, ''), k.replace(/ing$/, 'e'), k.replace(/(.)\1(ing|ed)$/, '$1')]) if (rows.has(f) || back.has(f)) return { word: f, rows: [...(rows.get(f) || []), ...(back.get(f) || []).slice(0, 6)] };
    return null;
  }
  const tries = [w];
  for (const t of TAILS) if (w.length > t.length + 1 && w.endsWith(t)) tries.push(w.slice(0, -t.length));
  for (const s of [...tries]) for (const t of VERBS) if (s.length > t.length && s.endsWith(t)) tries.push(s.slice(0, -t.length) + 'नु', s.slice(0, -t.length) + '्नु');
  const found = tries.filter(x => rows.has(x));
  const hand = found.find(x => rows.get(x).some(r => r.kind === 'w')), word = hand || found[0];
  return word ? { word, rows: [...rows.get(word)].sort((a, b) => (a.kind === 'w' ? 0 : 1) - (b.kind === 'w' ? 0 : 1)) } : null;
}
/** Words that begin with what was typed, for search. */
export async function find(typed, most = 30) {
  await open();
  const q = typed.trim().toLowerCase(), out = [];
  if (!q) return out;
  const exact = await look(q);
  if (exact) out.push(...exact.rows);
  const from = /^[a-z]/.test(q) ? [...back.keys()].filter(k => k.startsWith(q)).sort((a, b) => a.length - b.length).slice(0, most).flatMap(k => back.get(k).slice(0, 2)) : [];
  if (!from.length) for (const [w, r] of rows) { if (w.startsWith(q)) from.push(...r); if (from.length > most) break; }
  return [...new Set([...out, ...from])].slice(0, most);
}
