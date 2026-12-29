// Checks the scripts that all three apps share: node core/tests/shared.mjs
import assert from 'node:assert/strict';
import * as page from '../js/page.js';
import { idle, playback, buttonOf } from '../js/playback.js';
import { article } from '../js/article.js';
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
const book = openWords(readFileSync(new URL('../../web/models/dict/words.tsv', import.meta.url), 'utf8'));
for (const [w, m] of [['समुद्रको', 'sea'], ['घरहरूमा', 'house'], ['clouds', 'cloud']]) assert(JSON.stringify(book.look(w)).includes(m), w);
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
{ // Playback state machine: pause/resume, auto-advance, bounded narration, OCR pause
  let s = idle();
  assert.deepEqual(s, { status: 'idle', cursor: null, bounded: false });
  assert.deepEqual(buttonOf(s), { icon: 'speaker', label: 'page.listen', active: false });
  s = playback(s, { type: 'start', pageIndex: 0, sentenceIndex: 1, wordIndex: 2 });
  assert.deepEqual(s, { status: 'playing', cursor: { pageIndex: 0, sentenceIndex: 1, wordIndex: 2 }, bounded: false });
  assert.deepEqual(buttonOf(s), { icon: 'pause', label: 'reader.pause', active: true });
  s = playback(s, { type: 'progress', pageIndex: 0, sentenceIndex: 1, wordIndex: 4 });
  assert.deepEqual(s.cursor, { pageIndex: 0, sentenceIndex: 1, wordIndex: 4 });
  s = playback(s, { type: 'toggle', pageIndex: 0 });
  assert.deepEqual(s, { status: 'paused', cursor: { pageIndex: 0, sentenceIndex: 1, wordIndex: 4 }, bounded: false });
  assert.deepEqual(buttonOf(s), { icon: 'play', label: 'reader.resume', active: false });
  s = playback(s, { type: 'toggle', pageIndex: 0 });
  assert.deepEqual(s, { status: 'playing', cursor: { pageIndex: 0, sentenceIndex: 1, wordIndex: 4 }, bounded: false });
  // Auto-advance across pages
  s = playback(s, { type: 'pageEnded', pageIndex: 0, pageCount: 3 });
  assert.deepEqual(s, { status: 'playing', cursor: { pageIndex: 1, sentenceIndex: 0, wordIndex: 0 }, bounded: false });
  // Unread page without OCR pauses cleanly
  const blocked = playback(s, { type: 'ocrBlocked', pageIndex: 1 });
  assert.deepEqual(blocked, { status: 'paused', cursor: { pageIndex: 1, sentenceIndex: 0, wordIndex: 0 }, bounded: false });
  // Last page ends cleanly to idle
  s = playback(s, { type: 'pageEnded', pageIndex: 2, pageCount: 3 });
  assert.deepEqual(s, idle());
  // Bounded Habre paragraph never auto-advances
  let b = playback(idle(), { type: 'start', pageIndex: 0, sentenceIndex: 2, wordIndex: 0, bounded: true });
  assert.deepEqual(playback(b, { type: 'pageEnded', pageIndex: 0, pageCount: 3 }), idle());
  // Reset clears saved cursor
  assert.deepEqual(playback(blocked, { type: 'reset' }), idle());
}
console.log('ok');
