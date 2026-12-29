// The learning rules, with no screen and no storage. Android (Lesson.kt) and Windows (lesson.rs) hold the same
// rules, and spec/lesson-fixtures.json checks that all three give the same answers. See docs/lesson.md.

/** mulberry32: the same small random sequence on every platform. */
export function random(seed) {
  let a = seed >>> 0;
  return n => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor(((t ^ (t >>> 14)) >>> 0) * n / 4294967296);
  };
}

export function shuffle(list, pick) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const LETTER = /[\u0900-\u0963\u0966-\u097FA-Za-z0-9]/;
const END = '।!?.\n', CLOSE = '"\'”’»)';

/** Splits a page into sentences. A closing quote stays with its sentence. */
export function sentences(text) {
  const out = [];
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (!END.includes(text[i])) continue;
    let to = i + 1;
    while (to < text.length && (END.includes(text[to]) || CLOSE.includes(text[to]) || (text[to] === ' ' && to + 1 < text.length && (END + CLOSE).includes(text[to + 1]) && !'"“'.includes(text[to + 1])))) to++;
    out.push(text.slice(from, to));
    from = to;
    i = to - 1;
  }
  out.push(text.slice(from));
  return out.map(s => s.replace(/\s+/g, ' ').trim()).filter(s => LETTER.test(s));
}

/** Words as a child would point at them: loose punctuation belongs to the word before it. */
export function words(text) {
  const out = [];
  let lead = '';
  for (const t of text.split(/\s+/)) {
    if (!t) continue;
    if (LETTER.test(t)) { out.push(lead ? lead + ' ' + t : t); lead = ''; }
    else if (out.length) out[out.length - 1] += ' ' + t;
    else lead = lead ? lead + ' ' + t : t;
  }
  return out;
}

const size = s => [...s].length;

/** Six questions made from the book itself: match the picture, find the meaning, put the words in order. */
export function practice(pages, home, school, seed) {
  const pick = random(seed);
  const pictures = [], meanings = [], orders = [];
  pages.forEach((p, n) => {
    const h = p.text[home], s = p.text[school];
    if (!h || !s) return;
    if (size(h) <= 140) pictures.push({ page: n, text: h });
    const a = sentences(h), b = sentences(s);
    if (a.length !== b.length) return;
    a.forEach((line, i) => {
      if (words(line).length >= 2 && words(b[i]).length >= 2 && size(line) <= 70 && size(b[i]) <= 70) meanings.push({ page: n, home: line, school: b[i] });
      const w = words(b[i]);
      if (w.length >= 3 && w.length <= 7 && new Set(w).size === w.length) orders.push({ page: n, home: line, words: w });
    });
  });
  const P = shuffle(pictures, pick), M = shuffle(meanings, pick), O = shuffle(orders, pick);
  const out = [];
  for (let round = 0; round < 2; round++) {
    const p = P[round];
    if (p && pages.length >= 3) {
      const others = shuffle(pages.map((_, i) => i).filter(i => i !== p.page), pick).slice(0, 2);
      const options = shuffle([p.page, ...others], pick);
      out.push({ kind: 'picture', page: p.page, text: p.text, options, answer: options.indexOf(p.page) });
    }
    const m = M[round];
    if (m) {
      const others = [];
      for (const o of shuffle(meanings, pick)) if (others.length < 2 && o.school !== m.school && o.home !== m.home && !others.includes(o.school)) others.push(o.school);
      if (others.length === 2) {
        const options = shuffle([m.school, ...others], pick);
        out.push({ kind: 'meaning', page: m.page, text: m.home, options, answer: options.indexOf(m.school) });
      }
    }
    const o = O[round];
    if (o) {
      let options = shuffle(o.words, pick);
      if (options.every((w, i) => w === o.words[i])) options = [...options.slice(1), options[0]];
      out.push({ kind: 'order', page: o.page, text: o.home, options, words: o.words });
    }
  }
  return out;
}

/** Bridge steps: 1 home language, 2 home first, 3 school language first, 4 school language. */
export function nextBridge(step, right, total) {
  if (!total) return step;
  if (right * 6 >= total * 5) return Math.min(4, step + 1);
  if (right * 6 <= total * 2) return Math.max(1, step - 1);
  return step;
}

/** The seed of a practice round: the same book gives new questions each time, and the same ones on every device. */
export function seedOf(bookId, round) {
  let h = 2166136261;
  for (const c of bookId) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h + round) >>> 0;
}
