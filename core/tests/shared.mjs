// Checks the scripts that all three apps share: node core/tests/shared.mjs
import assert from 'node:assert/strict';
import * as page from '../js/page.js';
import { article, attribute } from '../js/article.js';
import { found, front, join, places, when } from '../js/online.js';
import { digits, phrases, plain } from '../js/phrase.js';
import { openWords } from '../js/meaning.js';
import { readFileSync } from 'node:fs';

const line = (t, x, y, w = 700, h = 30) => ({ t, c: 1, b: [x, y, w, h] });
assert.deepEqual(page.paragraphs([line('पानीको', 80, 60, 200, 50), line('घामले खोला र समुद्रको पानी', 80, 160), line('बाफ बन्छा', 80, 205, 200), line('(क)', 80, 300, 40), line('बादल कसरी बन्छ?', 200, 300)]).map(p => p.t), ['पानीको', 'घामले खोला र समुद्रको पानी बाफ बन्छ।', '(क) बादल कसरी बन्छ?']);
assert.deepEqual(page.sentences('डा. राम आए । सीता गइन्! १. के हो? 3.5 is a number. "Yes." No'), ['डा. राम आए ।', 'सीता गइन्!', '१. के हो?', '3.5 is a number.', '"Yes."', 'No']);
assert.deepEqual(page.words('पानी पर्छ ।'), ['पानी', 'पर्छ\u00a0।']);
assert.deepEqual(phrases('(क) पानी पर्छ। ठीक?'), [['(क) ', 'पानी पर्छ।'], ['', 'ठीक?']]);
assert.equal(plain('र स-साना थोपा', 'ne'), 'र साना थोपा');
assert.equal(digits('२०२०', 'en') + digits('15', 'ne'), '2020१५');
const text = 'Snow melts in spring, and it fills the rivers of the hills &amp; valleys.';
assert.deepEqual(article(`<!doctype html><title>Site</title><meta property="og:title" content="Rivers &#38; snow"><nav><p>Home, sport, politics and all the other things we have for you today</p></nav><div class=main><h1>Rivers</h1><section><p>${text}<sup class="reference">[1]</sup><p>${text}</section><section><h2>More</h2><p>${text}</p><script>if (a < b) "<p>no</p>"</script><ul><li>One<li>Two</ul></section></div><footer><p>Contact</p></footer>`),
  { title: 'Rivers & snow', paras: [...Array(2).fill('Snow melts in spring, and it fills the rivers of the hills & valleys.'), 'More', 'Snow melts in spring, and it fills the rivers of the hills & valleys.', 'One', 'Two'] });
assert.equal(article('<p>Short'), null);
// Raw-text tags: mixed-case closing tags, multiple titles, unclosed raw-text tags, and repeated attribute() calls
assert.deepEqual(
  article(`<!doctype html><title>  </title><TITLE>Hills &amp; Rivers</TiTlE><title>Ignored</title><div class=main><STYLE>body { color: red; } <p>fake</p></StYlE><p>${text}</p><SCRIPT>var x = "<p>not a para</p>";</ScRiPt><p>${text}</p><textarea><p>inside textarea</p></TeXtArEa><noscript><p>no js</p></NoScRiPt><template><p>tpl</p></TeMpLaTe></div>`),
  { title: 'Hills & Rivers', paras: Array(2).fill('Snow melts in spring, and it fills the rivers of the hills & valleys.') }
);
assert.deepEqual(
  article(`<title>Unclosed Title &amp; More`),
  null
);
assert.deepEqual(
  article(`<title>Fallback Title</title><div class=main><p>${text}</p><p>${text}</p><script>if (a < b) "<p>never closes</p>"`),
  { title: 'Fallback Title', paras: Array(2).fill('Snow melts in spring, and it fills the rivers of the hills & valleys.') }
);
assert.equal(attribute(' href="/a?x=1&amp;y=2" title=\'One\' data-k=val', 'href'), '/a?x=1&y=2');
assert.equal(attribute(' href="/b" HREF="/c"', 'href'), '/b');
assert.equal(attribute(' title=\'One\'', 'title'), 'One');
assert.equal(attribute(' data-k=val', 'data-k'), 'val');
assert.equal(attribute(' href="/a"', 'missing'), '');
for (let i = 0; i < 80; i++) assert.equal(attribute(` data-a${i}="v${i}"`, `data-a${i}`), `v${i}`);
assert.equal(attribute(' href="/still-works"', 'href'), '/still-works');
const dictText = readFileSync(new URL('../../web/models/dict/words.tsv', import.meta.url), 'utf8');
const book = openWords(dictText);
for (const [w, m] of [['समुद्रको', 'sea'], ['घरहरूमा', 'house'], ['clouds', 'cloud']]) assert(JSON.stringify(book.look(w)).includes(m), w);
{ // Indexed find() matches baseline full-scan output and stays sub-linear on misses/rare prefixes
  const rows = new Map(), back = new Map(), turned = [];
  for (const line of dictText.split('\n')) {
    const [word, kind, part, all] = line.split('\t');
    if (!all) continue;
    const row = { word, kind, part, means: all.split('; ') };
    rows.has(word) ? rows.get(word).push(row) : rows.set(word, [row]);
    if (/[\u0900-\u097F]/.test(word)) for (const m of row.means) { const k = m.toLowerCase().replace(/^(to|a|an|the) /, ''); if (/^[a-z' -]{2,24}$/.test(k)) back.has(k) ? back.get(k).push(row) : back.set(k, [row]); }
    else if (/^[\u0900-\u097F]+$/.test(all)) turned.push([all, word]);
  }
  for (const [ne, en] of turned) { const r = rows.get(ne); if (!r) rows.set(ne, [{ word: ne, kind: 'm', part: '', means: [en] }]); else if (r[0].kind === 'm' && !r[0].means.includes(en) && r[0].means.length < 4) r[0].means.push(en); }
  const TAILS = ['हरूलाई', 'हरूले', 'हरूको', 'हरूका', 'हरूमा', 'हरूबाट', 'हरू', 'लाई', 'बाट', 'सँग', 'को', 'का', 'की', 'ले', 'मा', 'नै', 'चाहिँ', 'भन्दा', 'सम्म'];
  const VERBS = ['नुहुन्छ', 'नुहोस्', 'नुपर्छ', 'िन्छ', 'न्छन्', 'न्छ', 'छन्', 'छ', 'एको', 'एका', 'एकी', 'ने', 'न', 'यो', 'ए', 'दै', 'ेर', 'ेको', 'ेका', 'े', 'नु'];
  const cleanWord = w => w.replace(/^[^\u0900-\u097FA-Za-z]+|[^\u0900-\u097FA-Za-z]+$/g, '').replace(/[।॥]/g, '');
  const baselineLook = raw => {
    const w = cleanWord(raw);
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
  };
  const baselineFind = (typed, most = 30) => {
    const q = typed.trim().toLowerCase(), out = [];
    if (!q) return out;
    const exact = baselineLook(q);
    if (exact) out.push(...exact.rows);
    const from = /^[a-z]/.test(q) ? [...back.keys()].filter(k => k.startsWith(q)).sort((a, b) => a.length - b.length).slice(0, most).flatMap(k => back.get(k).slice(0, 2)) : [];
    if (!from.length) for (const [w, r] of rows) { if (w.startsWith(q)) from.push(...r); if (from.length > most) break; }
    return [...new Set([...out, ...from])].slice(0, most);
  };
  for (const [q, most] of [
    ['a', 30], ['w', 30], ['wa', 30], ['in', 30], ['water', 30], ['house', 30], ['zz', 30],
    ['ने', 30], ['पा', 30], ['स', 30], ['क्ष्', 30], ['ज्ञ', 30],
    ['', 30], ['   ', 30], ['  Water ', 30], ['WATER', 30], ['a', 5], ['ने', 10], ['water', 1], ['a', 50],
  ]) assert.deepEqual(book.find(q, most), baselineFind(q, most), `find(${JSON.stringify(q)}, ${most})`);

  // Regression guard: miss/rare prefix lookups must scale sub-linearly (O(log N)), not linearly (O(N))
  const makeDict = n => {
    const lines = new Array(n);
    for (let i = 0; i < n; i++) lines[i] = `ने${String(i).padStart(5, '0')}\tw\tn\tword${String(i).padStart(5, '0')}`;
    return openWords(lines.join('\n'));
  };
  const small = makeDict(500), large = makeDict(50000);
  const measure = (dict, q) => {
    for (let i = 0; i < 50; i++) dict.find(q);
    const t0 = performance.now();
    for (let i = 0; i < 400; i++) dict.find(q);
    return performance.now() - t0;
  };
  for (const q of ['zz', 'क्ष्']) {
    const ratio = measure(large, q) / Math.max(measure(small, q), 0.01);
    assert(ratio < 15, `expected sub-linear scaling for find(${JSON.stringify(q)}) across 100x size, got ${ratio.toFixed(1)}x`);
  }
}
assert.deepEqual(page.matched(['पानी', 'पर्छ\u00a0।', 'अब'], [90, 10, 70, 20]), { clear: 'पानी पर्छ\u00a0।', not_clear: ['अब'] });
{ // Finding something to read
  const item = (title, link, date, about = '') => `<item><title>${title}</title>\n<link> ${link} </link><category><![CDATA[समाज]]></category><pubDate>${date}</pubDate><description><![CDATA[<p><img src="x">${about}</p>]]></description></item>`;
  const a = item('<![CDATA[विद्यालयमा नयाँ पुस्तकालय]]>', '<![CDATA[https://a.np/1?x=1&amp;y=2]]>', 'Tue, 29 Dec 2026 20:42:06 +0545', 'धनगढी । पुस्तक आए'), b = item('Snow &#038; roads', 'https://b.np/2', 'Tue, 29 Dec 2026 15:36:50 +0000'), c = item('Bad', 'javascript:alert(1)', '');
  const got = [{ name: 'A', url: '', text: a + b }, { name: 'B', url: '', text: b + c }, { name: 'C', url: '', text: '' }];
  assert.deepEqual(found({ from: 'news' }, got).results.map(x => [x.result, x.title, x.address, x.time]), [[1, 'Snow & roads', 'https://b.np/2', '2026-12-29 21:21'], [2, 'विद्यालयमा नयाँ पुस्तकालय', 'https://a.np/1?x=1&y=2', '2026-12-29 20:42']]);
  const one = found({ from: 'news', about: 'विद्यालय' }, got); assert.equal(one.results.length, 1); assert.equal(one.results[0].about, 'धनगढी । पुस्तक आए'); assert.equal(one.note, undefined);
  assert.match(found({ from: 'news', about: 'football' }, got).note, /None of the newest/); assert.match(found({ from: 'news' }, [{ text: '' }]).error, /no answer/);
  assert.equal(when('Tue, 29 Dec 2026 08:10:16 GMT'), Date.UTC(2026, 11, 29, 8, 10, 16)); assert.equal(when('what'), 0);
  const [w] = places({ from: 'wikipedia', about: 'पानी', language: 'ne' }); assert.match(w.url, /^https:\/\/ne\.wikipedia.*%E0%A4%AA/); assert.equal(places({ from: 'wikipedia' }).length, 0); assert(places({ from: 'news', language: 'en', about: 'x' }).length > places({ from: 'news', language: 'en' }).length);
  const same = { result: 1, title: 'पानी चक्र', about: 'पानी घुम्छ', address: 'https://ne.wikipedia.org/wiki/पानी_चक्र' };
  assert.deepEqual(found({ from: 'wikipedia', about: 'x' }, [{ ...w, text: '<api><query><searchinfo totalhits="1" /><search><p ns="0" title="पानी चक्र" snippet="&lt;span class=&quot;searchmatch&quot;&gt;पानी&lt;/span&gt; घुम्छ" /></search></query></api>' }]).results, [same]);
  assert.deepEqual(found({ from: 'wikipedia', about: 'x' }, [{ ...w, text: `<div class="mw-search-result-heading"><a href="/wiki/${encodeURIComponent('पानी_चक्र')}" title="पानी चक्र">x</a> </div><div class="searchresult">पानी <span>घुम्छ</span></div>` }]).results, [same]);
  assert.deepEqual(['b', '/c', '../d', '//x.np/e', '?q=1', 'mailto:a@b', '#top', 'https://y.np'].map(h => join('https://a.np/one/two?z', h)), ['https://a.np/one/b', 'https://a.np/c', 'https://a.np/d', 'https://x.np/e', 'https://a.np/one/two?q=1', '', '', 'https://y.np']);
  const page = Array.from({ length: 14 }, (_, i) => `<a class="x" href="/2026/${i}"><h2>A headline that is long enough ${i}</h2></a>`).join('') + '<a href="/login">Log in</a><a href="https://ads.example/1">Buy the newest phone today, very cheap</a>' + `<p>${text}</p>`.repeat(4);
  assert.equal(front(page, 'https://www.a.np/').results.length, 14); assert.equal(front(page, 'https://www.a.np/2026/12/29/a-long-story-about-rivers'), null); assert.equal(front('<p>Short', 'https://a.np'), null);
}
console.log('ok');
