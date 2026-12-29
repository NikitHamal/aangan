// Checks the scripts that all three apps share: node core/tests/shared.mjs
import assert from 'node:assert/strict';
import * as page from '../js/page.js';
import { article } from '../js/article.js';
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
console.log('ok');
