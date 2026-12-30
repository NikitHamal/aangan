// The dictionary. A line is: word, tab, kind (w written by people, m by machine), tab, part of speech, tab, meanings split by ;
const byKey = (a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0);

function buildIndex(map) {
  const list = new Array(map.size);
  let o = 0;
  for (const [k, r] of map) { list[o] = { k, o, r }; o++; }
  list.sort(byKey);
  return list;
}

function prefixRange(index, q) {
  let lo = 0, hi = index.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (index[mid].k < q) lo = mid + 1;
    else hi = mid;
  }
  if (lo === index.length || !index[lo].k.startsWith(q)) return [lo, lo];
  let end = lo, r = index.length;
  while (end < r) {
    const mid = (end + r) >>> 1;
    if (index[mid].k.startsWith(q)) end = mid + 1;
    else r = mid;
  }
  return [lo, end];
}

/** Opens the word list and gives { look, find }. */
export function openWords(text) {
  const rows = new Map(), back = new Map();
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
  const backIndex = buildIndex(back), rowsIndex = buildIndex(rows);
  return { look: w => look(rows, back, w), find: (q, most) => find(rows, back, backIndex, rowsIndex, q, most) };
}

// Nepali adds its small words to the end of a noun and its tenses to the end of a verb. The longest match wins.
const TAILS = ['हरूलाई', 'हरूले', 'हरूको', 'हरूका', 'हरूमा', 'हरूबाट', 'हरू', 'लाई', 'बाट', 'सँग', 'को', 'का', 'की', 'ले', 'मा', 'नै', 'चाहिँ', 'भन्दा', 'सम्म'];
const VERBS = ['नुहुन्छ', 'नुहोस्', 'नुपर्छ', 'िन्छ', 'न्छन्', 'न्छ', 'छन्', 'छ', 'एको', 'एका', 'एकी', 'ने', 'न', 'यो', 'ए', 'दै', 'ेर', 'ेको', 'ेका', 'े', 'नु'];
export const clean = w => w.replace(/^[^\u0900-\u097FA-Za-z]+|[^\u0900-\u097FA-Za-z]+$/g, '').replace(/[।॥]/g, '');

/** { word, rows } for a word as it stands in a text, or null. */
function look(rows, back, raw) {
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
function find(rows, back, backIndex, rowsIndex, typed, most = 30) {
  const q = typed.trim().toLowerCase(), out = [];
  if (!q) return out;
  const exact = look(rows, back, q);
  if (exact) out.push(...exact.rows);
  const from = [];
  if (/^[a-z]/.test(q)) {
    const [lo, end] = prefixRange(backIndex, q);
    if (lo < end) {
      const matched = backIndex.slice(lo, end).sort((a, b) => (a.k.length - b.k.length) || (a.o - b.o));
      for (let i = 0, lim = Math.min(matched.length, most); i < lim; i++) {
        const r = matched[i].r;
        for (let j = 0; j < r.length && j < 2; j++) from.push(r[j]);
      }
    }
  }
  if (!from.length) {
    const [lo, end] = prefixRange(rowsIndex, q);
    if (lo < end) {
      const matched = rowsIndex.slice(lo, end).sort((a, b) => a.o - b.o);
      for (const e of matched) {
        from.push(...e.r);
        if (from.length > most) break;
      }
    }
  }
  return [...new Set([...out, ...from])].slice(0, most);
}
