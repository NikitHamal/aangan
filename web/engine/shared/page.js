// What a page of print means once it is read: its paragraphs, sentences, words and language.
const NAGARI = /[\u0900-\u097F]/g, LATIN = /[A-Za-z]/g;
export const langOf = text => ((text.match(NAGARI) || []).length >= (text.match(LATIN) || []).length ? 'ne' : 'en');

const MARK = /^[(\['‘]?\s*(?:[क-ह]{1,2}|[०-९0-9]{1,3}|[a-zA-Z]|[ivx]{1,4})\s*[).।\]]*$/, ITEM = /^[(\['‘]?\s*(?:[क-ह]|[०-९0-9]{1,3}|[a-zA-Z]|[ivx]{1,4})\s*[).।\]]/, END = /[।॥?!:.;]["'’”)]?\s*$/;

/** Joins the lines that a page reader found into paragraphs. Each keeps the box of its lines, so that both views can point at it. */
export function paragraphs(lines) {
  const out = [], right = Math.max(1, ...lines.map(l => l.b[0] + l.b[2]));
  for (const l of lines) {
    const text = l.t.trim().replace(/(न्छ|र्छ|ँछ|उछ|ैछ|न्छन्|गर्छ|हो|थ्यो|्यो)ा(?=\s|$)/g, '$1।');  // a full stop that touches its word looks like the sign ा
    if (!/[\u0900-\u097FA-Za-z0-9]/.test(text) || (text.length < 3 && l.c < .6 && !MARK.test(text))) continue;
    const [x, y, w, h] = l.b, last = out[out.length - 1], end = last && last.end;
    // A number that stands apart from its line, as in "(ग)      कम्प्युटरले…"
    if (last && MARK.test(last.t) && x > end[0] + end[2] * .5 && Math.abs(y + h / 2 - end[1] - end[3] / 2) < Math.max(h, end[3]) * .6) { last.t += ' ' + text; last.b = [last.b[0], Math.min(last.b[1], y), x + w - last.b[0], Math.max(last.b[1] + last.b[3], y + h) - Math.min(last.b[1], y)]; last.end = l.b; continue; }
    const flows = last && y - (end[1] + end[3]) < Math.max(h, end[3]) * 1.05 && y > end[1] + end[3] * .4 && Math.abs(h - end[3]) < Math.max(h, end[3]) * .5
      && end[0] + end[2] > right * .72 && x < last.b[0] + h * 2.5 && !ITEM.test(text) && !(END.test(last.t) && end[0] + end[2] < right * .9);
    if (flows) {
      last.t += ' ' + text; last.end = l.b;
      const [a, b, c, d] = last.b, x0 = Math.min(a, x), y0 = Math.min(b, y);
      last.b = [x0, y0, Math.max(a + c, x + w) - x0, Math.max(b + d, y + h) - y0];
    } else out.push({ t: text, b: [x, y, w, h], end: l.b });
  }
  return out.map(({ t, b }) => ({ t, b }));
}
export const typed = text => text.split(/\n+/).map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean).map(t => ({ t }));

const LETTER = /[\u0900-\u0963\u0966-\u097FA-Za-z0-9]/, SHORT = /(?:^|[\s(])(?:डा|प्रा|वि|सं|नं|रु|ई|पू|श्री|इ|Mr|Mrs|Ms|Dr|St|No|vs|etc|e\.g|i\.e|[A-Zक-ह]|[(]?[०-९0-9]{1,3})$/;
/** Sentences of a paragraph. A dot after a number or a short form such as डा. does not end one. */
export function sentences(text) {
  const out = [];
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (!'।॥!?.'.includes(c)) continue;
    while (i + 1 < text.length && '।॥!?.'.includes(text[i + 1])) i++;
    if (c === '.' && (SHORT.test(text.slice(from, i)) || (text[i + 1] && !/[\s"'’”)]/.test(text[i + 1])))) continue;
    while (i + 1 < text.length && /["'’”)]/.test(text[i + 1])) i++;
    // A lone sign that follows after a space, as in "जान्छ । ", belongs here too
    out.push(text.slice(from, i + 1)); from = i + 1;
  }
  out.push(text.slice(from));
  const all = [];
  for (const s of out.map(x => x.trim()).filter(Boolean)) LETTER.test(s) || !all.length ? all.push(s) : (all[all.length - 1] += ' ' + s);
  return all.filter(s => LETTER.test(s));
}
/** Words as a finger would point at them: loose signs belong to the word before. */
export function words(text) {  // the space before a full stop never breaks a line
  const out = [];
  for (const w of text.split(/\s+/)) if (w) LETTER.test(w) || !out.length ? out.push(w) : (out[out.length - 1] += '\u00a0' + w);
  return out;
}
export const short = s => (s.length > 60 ? s.slice(0, 57).replace(/\s+\S*$/, '') + '…' : s);
/** Long texts are cut into pages that fit a sitting. */
export function chunks(paras) {
  const out = [[]];
  let size = 0;
  for (const p of paras) { if (size > 1400) { out.push([]); size = 0; } out[out.length - 1].push(p); size += p.t.length; }
  return out;
}
const WORD_LETTER = /[\u0904-\u0939\u0958-\u0961A-Za-z]/, WORD_ALNUM = /[\u0904-\u0939\u0958-\u0961A-Za-z0-9\u0966-\u096F]/g;
/** A name for a page without one: its first meaningful OCR line, including short headings such as chapter numbers. */
export function titleOf(paras) {
  const lines = (paras || []).map(p => String(p?.t || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!lines.length) return '';
  const good = lines.find(t => WORD_LETTER.test(t) && (t.match(WORD_ALNUM) || []).length >= 2);
  const fallback = lines.find(t => LETTER.test(t)) || lines[0];
  return short(good || fallback);
}
/** Filters and sorts library documents by search query, source type, and sort order. */
export function filterDocs(docs, { query = '', from = 'all', sort = 'recent', idsOnly = false } = {}) {
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const kind = from && from !== 'all' ? String(from) : '';
  const bodyOf = d => (typeof d.text === 'string' ? d.text : (d.pages || []).flatMap(p => (p.paras || []).map(x => x.t || '')).join('\n'));
  const labelOf = d => String(d.name || d.title || '').trim();
  const recentOf = d => Math.max(Number(d.open) || 0, Number(d.at) || 0);
  const matched = (docs || []).filter(d => {
    if (kind && d.from !== kind) return false;
    if (!terms.length) return true;
    const hay = [labelOf(d), d.title || '', d.source || '', bodyOf(d)].join('\n').toLowerCase();
    return terms.every(w => hay.includes(w));
  });
  matched.sort((a, b) => {
    if (sort === 'az') {
      const la = labelOf(a).toLowerCase(), lb = labelOf(b).toLowerCase();
      if (la !== lb) return la < lb ? -1 : 1;
      const ra = labelOf(a), rb = labelOf(b);
      if (ra !== rb) return ra < rb ? -1 : 1;
    }
    const dt = recentOf(b) - recentOf(a);
    if (dt !== 0) return dt;
    const ia = String(a.id || ''), ib = String(b.id || '');
    return ia === ib ? 0 : ia < ib ? -1 : 1;
  });
  return idsOnly ? matched.map(d => d.id) : matched;
}
/** What was heard of the words that were asked for. marks are the ear's 0 to 100 for each part; a word with a space inside has several. */
export function matched(list, marks) {
  let at = 0;
  const clear = list.map(w => { const from = at; at += w.split('\u00a0').length; return Math.max(0, ...marks.slice(from, at)) >= 60; });
  return { clear: list.filter((_, i) => clear[i]).join(' '), not_clear: list.filter((_, i) => !clear[i]) };
}
