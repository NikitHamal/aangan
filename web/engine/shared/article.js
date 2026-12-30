// The article inside a web page, without the site around it. Works on the text of the page, so it needs no browser.
const EMPTY = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
const LEAVE = new Set('script style noscript nav header footer aside form iframe svg button figure template select textarea object video audio table'.split(' '));
const CLOSES = { p: ['p'], li: ['li'], h2: ['p'], h3: ['p'], div: ['p'], ul: ['p'], ol: ['p'], section: ['p'], article: ['p'], blockquote: ['p'], table: ['p'], dd: ['dt', 'dd'], dt: ['dt', 'dd'] };
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', zwj: '\u200d', zwnj: '\u200c', shy: '', copy: '©', times: '×', middot: '·', bull: '•', deg: '°' };
const RAW_END = Object.assign(Object.create(null), { script: /<\/script/gi, style: /<\/style/gi, textarea: /<\/textarea/gi, noscript: /<\/noscript/gi, template: /<\/template/gi, title: /<\/title/gi });
const ATTR_RE = new Map(), ATTR_LIMIT = 64;
export const decode = s => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, d, x, name) => { const n = d ? +d : x ? parseInt(x, 16) : 0; return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : name ? NAMED[name.toLowerCase()] ?? all : ''; });
export const attribute = (s, name) => {
  let re = ATTR_RE.get(name);
  if (!re) {
    re = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
    if (ATTR_RE.size >= ATTR_LIMIT) ATTR_RE.delete(ATTR_RE.keys().next().value);
    ATTR_RE.set(name, re);
  }
  const m = re.exec(s);
  return m ? decode(m[1] ?? m[2] ?? m[3]) : '';
};

function tree(html) {
  const root = { tag: '#', kids: [], up: null }, TAG = /<(?:!--[\s\S]*?(?:-->|$)|!\[CDATA\[[\s\S]*?\]\]>|[!?][^>]*>|(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>)/g;
  let at = root, from = 0, title = '', m;
  const text = s => { if (s) at.kids.push(s); };
  while ((m = TAG.exec(html))) {
    text(html.slice(from, m.index)); from = TAG.lastIndex;
    if (!m[2]) continue;
    const tag = m[2].toLowerCase(), rest = m[3] || '';
    if (m[1]) { let n = at; while (n && n.tag !== tag) n = n.up; if (n && n.up) at = n.up; continue; }
    if (tag === 'meta' && /og:title/i.test(rest)) title ||= attribute(rest, 'content');
    const close = RAW_END[tag];
    if (close) {  // what is inside is not markup
      close.lastIndex = from;
      const hit = close.exec(html), to = hit ? hit.index : html.length;
      if (tag === 'title' && !root.title) root.title = decode(html.slice(from, to)).trim();
      from = TAG.lastIndex = to;
      if (!hit) break;
      continue;
    }
    if (CLOSES[tag]) while (at.up && CLOSES[tag].includes(at.tag)) at = at.up;
    if (EMPTY.has(tag)) { if (tag === 'br') text(' '); continue; }
    const hidden = LEAVE.has(tag) || /role=["']?navigation|aria-hidden=["']?true|class=["'](?:[^"']*\s)?(?:reference|mw-editsection|navbox|infobox|toc|hatnote)["'\s]/i.test(rest), node = { tag, kids: [], up: at, hidden };
    at.kids.push(node);
    if (!rest.endsWith('/')) at = node;
  }
  text(html.slice(from));
  root.og = title;
  return root;
}
const ENDS = /^(references|external links|see also|notes|further reading|bibliography|सन्दर्भ|सन्दर्भहरू|सन्दर्भ सामग्री|सन्दर्भ सूची|बाह्य लिङ्क|बाह्य लिङ्कहरू|यो पनि हेर्नुहोस्|यी पनि हेर्नुहोस्|थप पढाइ)$/i;
const words = n => (typeof n === 'string' ? n : n.hidden ? '' : n.kids.map(words).join(''));
export const tidy = s => decode(s).replace(/\[\s*[\d०-९]+\s*\]/g, '').replace(/\s+/g, ' ').trim();

/** { title, paras: [text] }, or null when the page holds no article. */
export function article(html) {
  const root = tree(html), score = new Map(), sum = new Map(), pText = new Map();
  let first = '';
  (function walk(n) {
    if (typeof n === 'string' || n.hidden) return;
    if (n.tag === 'h1') first ||= tidy(words(n));
    if (n.tag === 'p') {
      const t = tidy(words(n)), size = t.length;
      pText.set(n, t);
      for (let up = n.up, k = 1; up; up = up.up, k /= 2.2) { sum.set(up, (sum.get(up) || 0) + size); if (size > 40 && k > .2) score.set(up, (score.get(up) || 0) + size * k); }
    }
    n.kids.forEach(walk);
  })(root);
  let main, best = -Infinity;
  for (const [node, pts] of score) if (pts > best) { best = pts; main = node; }
  if (!main) return null;
  // The article may be cut into sections: go up as long as that adds real text
  for (let n = main.up; n; n = n.up) if (sum.get(n) > sum.get(main) * 1.15) main = n;
  const paras = [];
  let over = false;
  (function walk(n) {
    if (typeof n === 'string' || n.hidden) return;
    if (/^(h2|h3|p|li|blockquote)$/.test(n.tag) && !(n.tag === 'blockquote' && n.kids.some(k => k.tag === 'p'))) { const t = pText.get(n) ?? tidy(words(n)); if (ENDS.test(t) && /^h/.test(n.tag)) over = true; if (t.length > 1 && !over) paras.push(t); } else n.kids.forEach(walk);
  })(main);
  return paras.join('').length < 80 ? null : { title: tidy(root.og) || first || root.title || '', paras };
}
