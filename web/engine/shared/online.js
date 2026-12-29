// Finding something to read: the newspapers' own feeds, Wikipedia, and the links on a page. No network here: places() says
// what to fetch and found() understands what came. The papers are only asked when the reader wants news from Habre.
import { article, attribute, decode, tidy } from './article.js';

const PAPERS = {
  ne: [['गोरखापत्र', 'https://gorkhapatraonline.com/rss'], ['अनलाइनखबर', 'https://www.onlinekhabar.com/feed'], ['सेतोपाटी', 'https://www.setopati.com/feed'], ['रातोपाटी', 'https://www.ratopati.com/feed'], ['BBC नेपाली', 'https://feeds.bbci.co.uk/nepali/rss.xml']],
  en: [['The Rising Nepal', 'https://risingnepaldaily.com/rss'], ['Onlinekhabar', 'https://english.onlinekhabar.com/feed'], ['The Himalayan Times', 'https://thehimalayantimes.com/rssFeed/15'], ['Nepali Times', 'https://nepalitimes.com/feed']],
};
const lang = l => (l === 'en' ? 'en' : 'ne');

/** What to fetch: [{ name, url, or? }]. or is another address to try when url gives nothing. */
export function places({ from, about = '', language }) {
  const l = lang(language), q = encodeURIComponent(String(about).trim());
  if (from === 'wikipedia') return q ? [{ name: 'Wikipedia', url: `https://${l}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&srlimit=8&format=xml&origin=*`, or: `https://${l}.wikipedia.org/w/index.php?search=${q}&ns0=1&fulltext=1&limit=8` }] : [];
  const all = PAPERS[l].map(([name, url]) => ({ name, url }));
  // This paper also searches everything it ever wrote
  if (l === 'en' && q) all.push({ name: 'Onlinekhabar', url: `https://english.onlinekhabar.com/?s=${q}&feed=rss2` });
  return all;
}

const inside = (xml, tag) => { const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i')); return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() : ''; };
const bare = s => tidy(decode(s).replace(/<[^>]*>/g, ' '));
const short = (s, n) => (s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '…' : s);
const MONTHS = 'janfebmaraprmayjunjulaugsepoctnovdec';
/** The time in a feed, as milliseconds. Written out, because not every engine reads these dates. */
export function when(s) {
  const m = String(s).match(/(\d{1,2})\s+([A-Za-z]{3})\w*\s+(\d{4})(?:\s+(\d{1,2}):(\d\d)(?::(\d\d))?\s*([+-]\d{4})?)?/);
  if (!m) return Date.parse(s) || 0;
  const zone = m[7] ? (m[7][0] === '-' ? -1 : 1) * (+m[7].slice(1, 3) * 60 + +m[7].slice(3)) : 0;
  return Date.UTC(+m[3], MONTHS.indexOf(m[2].toLowerCase()) / 3, +m[1], +m[4] || 0, +m[5] || 0, +m[6] || 0) - zone * 6e4;
}
const nepal = ms => new Date(ms + 345 * 6e4).toISOString().slice(0, 16).replace('T', ' ');

function feed(name, xml) {
  return (xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || []).slice(0, 60).map(x => ({ title: bare(inside(x, 'title')), address: decode(inside(x, 'link')), paper: name, at: when(inside(x, 'pubDate')), about: bare(inside(x, 'description')), kinds: (x.match(/<category[\s\S]*?<\/category>/gi) || []).map(c => bare(inside(c, 'category'))).join(' ') })).filter(x => x.title && /^https?:/.test(x.address));
}
function wiki(url, text) {
  const home = root(url) + '/wiki/', out = [];
  for (const m of text.matchAll(/<p\s[^>]*?>/g)) { const title = attribute(m[0], 'title'); if (title && /\sns=/.test(m[0])) out.push({ title, address: home + encodeURIComponent(title.replace(/ /g, '_')), about: short(bare(attribute(m[0], 'snippet')), 160) }); }
  if (!out.length) for (const m of text.matchAll(/mw-search-result-heading[^>]*>\s*(<a\s[^>]*>)[\s\S]*?searchresult"[^>]*>([\s\S]*?)<\/div>/g)) out.push({ title: attribute(m[1], 'title'), address: join(url, attribute(m[1], 'href')), about: short(bare(m[2]), 160) });
  return out.filter(x => x.title).slice(0, 8);
}

/** What was found, for the teacher. got: [{ name, url, text }], with an empty text for what did not answer. */
export function found({ from, about = '' }, got) {
  const came = got.filter(g => g.text);
  if (!came.length) return { error: from === 'wikipedia' && !String(about).trim() ? 'Say what to look for.' : 'There was no answer. The reader may have no internet.' };
  if (from === 'wikipedia') { const results = came.flatMap(g => wiki(g.url, g.text)); return results.length ? { results: numbered(results) } : { results, note: 'Nothing was found. Try other words or the other language.' }; }
  const seen = new Set(), all = came.flatMap(g => feed(g.name, g.text)).filter(x => !seen.has(x.address) && seen.add(x.address));
  const want = String(about).toLowerCase().split(/[\s,।]+/).filter(w => w.length > 1), points = x => { const t = x.title.toLowerCase(), rest = (x.about + ' ' + x.kinds).toLowerCase(); return want.reduce((n, w) => n + (t.includes(w) ? 3 : rest.includes(w) ? 1 : 0), 0); };
  let list = all.map(x => ({ ...x, n: points(x) })), note;
  if (want.length) { const hit = list.filter(x => x.n); if (hit.length) list = hit; else note = 'None of the newest articles is about that. These are the newest ones.'; }
  list.sort((a, b) => b.n - a.n || b.at - a.at);
  // The newest of each paper in turn, so that one that writes much does not hide the others
  if (!want.length || note) { const turn = new Map(); list.forEach(x => { x.k = turn.get(x.paper) || 0; turn.set(x.paper, x.k + 1); }); list.sort((a, b) => a.k - b.k || b.at - a.at); }
  return { results: numbered(list.slice(0, 12).map(x => ({ title: x.title, paper: x.paper, ...(x.at && { time: nepal(x.at) }), ...(x.about && { about: short(x.about, 140) }), address: x.address }))), ...(note && { note }) };
}

/** An address that can be read and said again: Nepali letters instead of percent signs. */
const plain = url => url.replace(/(?:%[89a-f][\da-f])+/gi, x => { try { return decodeURIComponent(x); } catch { return x; } });
const numbered = list => list.map((x, i) => ({ result: i + 1, ...x, address: plain(x.address) }));

const root = url => (url.match(/^https?:\/\/[^/?#]+/i) || [''])[0];
/** An address on a page, made whole. */
export function join(base, href) {
  const h = href.trim();
  if (/^https?:\/\//i.test(h)) return h;
  if (h.startsWith('//')) return base.match(/^https?:/i)[0] + h;
  if (!h || /^[a-z][\w+.-]*:|^#/i.test(h)) return '';
  if (h.startsWith('/')) return root(base) + h;
  if (h.startsWith('?')) return base.split(/[?#]/)[0] + h;
  const parts = (base.split(/[?#]/)[0].slice(root(base).length) || '/').split('/').slice(0, -1);
  for (const p of h.split('/')) if (p === '..') { if (parts.length > 1) parts.pop(); } else if (p !== '.') parts.push(p);
  return root(base) + parts.join('/');
}
/** The links of a page that read like headlines. */
export function links(html, url) {
  const out = new Map(), site = root(url).replace(/^https?:\/\/(www\.)?/i, '');
  for (const m of html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const title = bare(m[2]), to = join(url, attribute(' ' + m[1], 'href')).split('#')[0];
    if (title.length < 20 || title.length > 240 || !root(to).toLowerCase().endsWith(site.toLowerCase())) continue;
    if (!out.has(to)) out.set(to, title);
  }
  out.delete(url.split('#')[0]);
  return numbered([...out].slice(0, 25).map(([address, title]) => ({ title, address })));
}
/** The headlines of a page that leads to articles and is none itself, such as the front of a newspaper. Else null. */
export function front(html, url) {
  const all = links(html, url), path = url.slice(root(url).length).split(/[?#]/)[0];
  if (all.length < 5) return null;
  return (all.length >= 12 && path.length < 20 && !/\d{3}/.test(path)) || !article(html) ? { results: all } : null;
}
