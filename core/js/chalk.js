// Writing on the board: how wide words are, where a line breaks, and how sums are set with real fractions, roots and powers.
// Widths come from the font itself, so the same board comes out in the browser, on Android and on Windows.
import WIDE from './hand.js';
import pictures from './pictures.js';
export const COLOURS = ['blue', 'green', 'gold', 'red'];

/** How wide a text is, in units, at a letter size. */
export function wide(text, size) {
  let sum = 0, before = 0;
  for (const c of text) {
    const w = WIDE[c] ?? 600;
    if (c === '\u094d') { sum -= before * .3; continue; }  // the letter before it is halved
    sum += w; before = w;
  }
  return sum * size / 1000;
}
/** Breaks a text into lines no wider than `most`. A word that is longer is cut. */
export function wrap(text, size, most) {
  const out = []; let line = '';
  for (let word of String(text).split(/\s+/).filter(Boolean)) {
    if (line && wide(line + ' ' + word, size) > most) { out.push(line); line = ''; }
    while (!line && wide(word, size) > most && word.length > 3) {
      const signs = word.match(/[^\u0900-\u0903\u093a-\u094f\u0962\u0963](?:[\u0900-\u0903\u093a-\u094c\u094e\u094f\u0962\u0963]|\u094d[\u0915-\u0939]?)*/g) || [...word];
      let cut = ''; while (signs.length > 1 && wide(cut + signs[0], size) <= most) cut += signs.shift();
      if (!cut || !signs.length) break;
      out.push(cut); word = signs.join('');
    }
    line += (line ? ' ' : '') + word;
  }
  if (line) out.push(line);
  return out;
}

const UP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻', '+': '⁺', n: 'ⁿ' }, DOWN = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', n: 'ₙ' };
const SIGNS = { times: '×', cdot: '·', div: '÷', pm: '±', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', pi: 'π', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', lambda: 'λ', mu: 'μ', omega: 'ω', sigma: 'σ', Sigma: 'Σ', sum: '∑', infty: '∞', angle: '∠', circ: '°', degree: '°', triangle: '△', therefore: '∴', because: '∵', rightarrow: '→', to: '→', Rightarrow: '⇒', implies: '⇒', leftrightarrow: '↔', approx: '≈', in: '∈', cup: '∪', cap: '∩', perp: '⊥', parallel: '∥', int: '∫', quad: ' ', left: '', right: '' };
/** Takes out marks of LaTeX and Markdown and writes signs the way a person does. */
export const plain = text => String(text ?? '')
  .replace(/<br\s*\/?>/gi, ' ').replace(/\*\*|__|`|\$/g, '').replace(/\\[()[\],;!]/g, ' ')
  .replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
  .replace(/\\d?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, a, b) => (/^\w+$/.test(a) ? a : `(${a})`) + '/' + (/^\w+$/.test(b) ? b : `(${b})`))
  .replace(/\\(?:text|mathrm|mathbf)\s*\{([^{}]*)\}/g, '$1').replace(/\\([A-Za-z]+)/g, (all, w) => SIGNS[w] ?? w)
  .replace(/\bsqrt\s*(?=[(\d\w])/gi, '√').replace(/√\((\w+)\)/g, '√$1')
  .replace(/\^\{([^{}]*)\}/g, '^($1)').replace(/_\{([^{}]*)\}/g, '_$1')
  .replace(/\^(?:\(([-+]?[\dn]{1,3})\)|([-+]?(?:\d{1,3}|n)))(?![\w(])/g, (_, a, b) => [...(a ?? b)].map(c => UP[c]).join('')).replace(/([A-Za-z)])_([\dn]+)/g, (_, a, d) => a + [...d].map(c => DOWN[c]).join(''))
  .replace(/<=(?!>)/g, '≤').replace(/>=/g, '≥').replace(/!=/g, '≠').replace(/<-+>/g, '↔').replace(/[-=]+>/g, m => (m[0] === '=' ? '⇒' : '→')).replace(/(\d|\)|\s)\*(?=\s?[\d(a-z])/g, '$1×').replace(/(^|[\s(=])-(?=[\d.a-z(√]|\s[\d(√a-z²])/g, '$1−')
  .replace(/[{}]/g, '').replace(/^.*[=√²³].*$/, s => s.replace(/([\d)²³]|\b[a-z])-(?=[\d(√]|[a-z]\b)/gi, '$1−')).replace(/\s+/g, ' ').trim();

// Sums. A box is { w, up, down, parts }: how far it reaches over and under its line, and its pieces: words, or a line to draw.
const join = (a, b) => {
  const last = a.parts[a.parts.length - 1], first = b.parts[0];
  if (a.parts.length && b.parts.length === 1 && last.text !== undefined && first.text !== undefined && last.y === 0 && first.y === 0 && last.size === first.size && a.tail) return { ...a, w: a.w + b.w, parts: [...a.parts.slice(0, -1), { ...last, text: last.text + first.text }], tail: true };
  return { w: a.w + b.w, up: Math.max(a.up, b.up), down: Math.max(a.down, b.down), parts: [...a.parts, ...moved(b, a.w, 0)], tail: b.parts.length === 1 && b.parts[0].text !== undefined && b.parts[0].y === 0 };
};
const moved = (box, x, y) => box.parts.map(p => (p.line ? { line: p.line.map((v, i) => v + (i % 2 ? y : x)) } : { ...p, x: p.x + x, y: p.y + y }));
const nothing = { w: 0, up: 0, down: 0, parts: [], tail: false };
const words = (text, size) => ({ w: wide(text, size), up: size * .82, down: size * .3, parts: [{ x: 0, y: 0, text, size }], tail: true });
const UNIT = /^(?:k?m|cm|mm|k?g|mg|m?l|rs|रु|मि|कि\.?मि|के\.?जी)[²³]?$/i;
function sum(s, size) {
  let i = 0;
  const piece = size => {
    const c = s[i];
    if (c === '(') { i++; const inner = row(size, ')'); i++; const b = [words('(', size), ...inner.map(x => x.box), words(')', size)].reduce(join, nothing); return { box: b, bare: inner.map(x => x.box).reduce(join, nothing), solid: true }; }
    if (c === '√') {
      i++; const arg = i < s.length ? piece(size) : { box: nothing }, a = arg.bare || arg.box, k = size * .5, up = a.up + size * .12;
      return { solid: true, box: { w: a.w + k + size * .1, up: up + 2, down: a.down, tail: false, parts: [{ line: [0, -size * .28, k * .28, -size * .36, k * .58, a.down * .6, k * .95, -up, a.w + k + size * .06, -up] }, ...moved(a, k, 0)] } };
    }
    const run = s.slice(i).match(/^(?:[\d०-९]+(?:[.,][\d०-९]+)*|[\p{L}\p{M}\u200c\u200d']+)[⁰¹²³⁴-⁹⁺⁻ⁿ₀-₉ₙ°]*/u);
    const text = run ? run[0] : String.fromCodePoint(s.codePointAt(i)); i += text.length;
    return { box: words(text, size), text, solid: !!run };
  };
  const row = (size, end = '') => {
    const out = [];
    while (i < s.length && s[i] !== end) {
      if (s[i] === '^' && out.length && i + 1 < s.length) { i++; const p = piece(size * .66), b = p.bare || p.box, last = out[out.length - 1]; last.box = join(last.box, { w: b.w + 1, up: b.up + size * .42, down: 0, parts: moved(b, 0, -size * .42), tail: false }); last.bare = null; continue; }
      if (s[i] === '/' && out.length && out[out.length - 1].solid && i + 1 < s.length && s[i + 1] !== ' ' && s[i + 1] !== end) {
        const top = []; while (out.length && out[out.length - 1].solid) top.unshift(out.pop());
        i++; const low = [];
        while (i < s.length && s[i] !== end && s[i] !== ' ' && s[i] !== '/' && s[i] !== '^') { const was = i, p = piece(size * .84); if (!p.solid) { if (!low.length) low.push(p); else i = was; break; } low.push(p); }
        if (top.length === 1 && top[0].text && low.length === 1 && low[0].text && /^\D+$/.test(top[0].text + low[0].text) && (UNIT.test(top[0].text) || low[0].text.length > 2)) { out.push(...top, { box: words('/', size), text: '/' }, { box: words(low[0].text, size), text: low[0].text, solid: true }); continue; }
        const k = .84, a = shrink(top.length === 1 && top[0].bare ? top[0].bare : top.map(x => x.box).reduce(join, nothing), k), b = low.length === 1 && low[0].bare ? low[0].bare : low.map(x => x.box).reduce(join, nothing);
        const w = Math.max(a.w, b.w) + size * .3, mid = -size * .3;
        out.push({ solid: true, box: { w: w + size * .16, up: a.up + a.down + size * .1 - mid, down: b.up + b.down + size * .1 + mid, tail: false, parts: [...moved(a, size * .08 + (w - a.w) / 2, mid - a.down - size * .08), { line: [size * .08, mid, size * .08 + w, mid] }, ...moved(b, size * .08 + (w - b.w) / 2, mid + b.up + size * .06)] } });
        continue;
      }
      out.push(piece(size));
    }
    return out;
  };
  return row(size);
}
const shrink = (b, k) => ({ w: b.w * k, up: b.up * k, down: b.down * k, tail: b.tail, parts: b.parts.map(p => (p.line ? { line: p.line.map(v => v * k) } : { x: p.x * k, y: p.y * k, text: p.text, size: p.size * k })) });
/** Whether a text needs more than plain lines of words. */
export const isSum = s => /√|\^|[\d०-९)a-z²³]\/[\d०-९(a-z√]/i.test(s) && !/https?:|\w{3,}\/\w{3,}/.test(s);
/** Sets a sum in lines no wider than `most`: [{ w, up, down, parts }]. */
export function setSum(text, size, most) {
  const out = []; let line = nothing, gap = nothing;
  // Pieces between two spaces stay together
  for (const p of [...sum(text, size), null]) {
    if (p && p.text !== ' ') { gap = join(gap, p.box); continue; }
    const space = line.parts.length ? words(' ', size) : nothing;
    if (line.parts.length && line.w + space.w + gap.w > most) { out.push(line); line = gap; } else line = join(join(line, space), gap);
    gap = nothing;
  }
  if (line.parts.length) out.push(line);
  // A piece does not begin or end with a space, which some screens would leave out
  for (const l of out) for (const p of l.parts) if (p.text) { const t = p.text.trimStart(); p.x += (p.text.length - t.length) * wide(' ', p.size); p.text = t.trimEnd(); }
  for (const l of out) l.parts = l.parts.filter(p => p.line || p.text);
  const widest = Math.max(...out.map(l => l.w));
  return widest > most ? out.map(l => shrink(l, Math.max(.55, most / widest))) : out;
}

const EMOJI = { '☀': 'sun', '🌞': 'sun', '🌙': 'moon', '⭐': 'star', '☁': 'cloud', '🌧': 'rain', '⛈': 'storm', '❄': 'snow', '💨': 'wind', '🌈': 'rainbow', '💧': 'drop', '🌊': 'water', '🏔': 'mountain', '⛰': 'mountain', '🌳': 'tree', '🌲': 'pine', '🍃': 'leaf', '🌿': 'leaf', '🌱': 'plant', '🌸': 'flower', '🌾': 'wheat', '🐟': 'fish', '🐦': 'bird', '🐱': 'cat', '🐶': 'dog', '🐇': 'rabbit', '🐛': 'worm', '🥚': 'egg', '🏠': 'house', '🏫': 'school', '🏥': 'hospital', '🚗': 'car', '🚌': 'bus', '👤': 'person', '🧑': 'person', '👥': 'people', '❤': 'heart', '🧠': 'brain', '👁': 'eye', '📖': 'book', '📚': 'book', '✏': 'pencil', '🌍': 'earth', '🌏': 'earth', '💡': 'bulb', '🔋': 'battery', '⚡': 'lightning', '🔥': 'fire', '🌡': 'thermometer', '🧲': 'magnet', '⚛': 'atom', '🧪': 'tube', '🔬': 'microscope', '⚖': 'scale', '⚙': 'gear', '🔑': 'key', '💰': 'coins', '🍎': 'apple', '🥕': 'carrot', '🥛': 'milk', '🍚': 'bowl' };
const ALIAS = { sunlight: 'sun', clouds: 'cloud', raindrop: 'drop', river: 'water', sea: 'water', ocean: 'water', lake: 'water', wave: 'water', waves: 'water', hill: 'mountain', grass: 'plant', seed: 'plant', crop: 'wheat', rice: 'bowl', food: 'bowl', animal: 'rabbit', man: 'person', woman: 'person', girl: 'person', boy: 'person', child: 'baby', student: 'person', teacher: 'person', family: 'people', home: 'house', world: 'earth', globe: 'earth', light: 'bulb', electricity: 'lightning', heat: 'fire', money: 'coins', market: 'shop', computer: 'laptop', mobile: 'phone', insect: 'bug', time: 'clock', plug: 'plug', factory: 'factory' };
/** The name of a drawing we have, or ''. */
export const picture = word => { const w = String(word).toLowerCase(), one = w.replace(/s$/, ''); return Object.hasOwn?.(pictures, w) || pictures[w] ? w : pictures[one] ? one : ALIAS[w] || ALIAS[one] || ''; };
/** What stands before a label in round brackets is its picture or its colour: (cloud) Clouds, (red) Verb, (blue drop) Water. */
export function label(raw, colour = '') {
  let ink = colour, pic = '', text = String(raw ?? '');
  text = text.replace(/(\p{Extended_Pictographic})[\u{FE0F}\u{1F3FB}-\u{1F3FF}\u200d]*/gu, (_, e) => { if (/[↔→←⇒]/.test(e)) return e; pic ||= EMOJI[e] || ''; return ' '; }).replace(/^["']|["']$/g, '');
  const m = text.match(/^\s*[([]\s*([a-z]+(?:[\s,]+[a-z]+)?)\s*[)\]]\s*:?\s*(.*)$/i), known = m?.[1].toLowerCase().split(/[\s,]+/);
  if (known?.every(w => COLOURS.includes(w) || picture(w))) { for (const w of known) if (COLOURS.includes(w)) ink = w; else pic = picture(w); text = m[2]; }
  return { text: plain(text), ink, pic };
}
