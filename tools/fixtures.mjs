// Writes spec/lesson-fixtures.json from the web rules: node tools/fixtures.mjs. With --check, compares instead.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { sentences, words, practice, nextBridge, seedOf } from '../web/js/lesson.js';

const root = new URL('..', import.meta.url).pathname;
const catalog = JSON.parse(readFileSync(root + 'web/content/catalog.json'));
const book = id => JSON.parse(execFileSync('unzip', ['-p', `${root}web/content/books/${id}.aangan`, 'book.json'], { maxBuffer: 1 << 24 }));
const lines = ['एक दिन, राम घर गयो । "आऊ !" आमाले भनिन् ।', 'Hello there. "Come in!" she said', 'के ? ... हो!!', '', '“टाङ ! टाङ !” घण्टी बज्यो', '- राम\n- सीता'];
const pick = ['603230bd', ...catalog.books.filter((b, i) => i % 9 === 4).map(b => b.id)];
const books = pick.map(id => {
  const b = book(id), home = b.langs.includes('thl') ? 'thl' : 'thr';
  const pages = b.pages.map(p => ({ text: Object.fromEntries([home, 'ne'].filter(l => p.text[l]).map(l => [l, p.text[l]])) }));
  return { id, home, school: 'ne', pages, rounds: [0, 1].map(r => ({ seed: seedOf(id, r), questions: practice(pages, home, 'ne', seedOf(id, r)) })) };
});
const bridge = [];
for (let s = 1; s <= 4; s++) for (let r = 0; r <= 6; r++) bridge.push([s, r, 6, nextBridge(s, r, 6)]);
const text = JSON.stringify({ sentences: lines.map(t => [t, sentences(t)]), words: lines.map(t => [t, words(t)]), bridge, books });
const path = root + 'spec/lesson-fixtures.json';
if (process.argv.includes('--check')) {
  if (readFileSync(path, 'utf8') !== text) { console.error('lesson.js no longer matches spec/lesson-fixtures.json'); process.exit(1); }
  console.log('lesson rules match the fixtures');
} else writeFileSync(path, text);
if (process.argv.includes('--count')) {
  const n = {};
  for (const { id, langs } of catalog.books) { const b = book(id), q = practice(b.pages, langs.includes('thl') ? 'thl' : 'thr', 'ne', seedOf(id, 0)); n[q.length] = (n[q.length] || 0) + 1; if (q.length < 3) console.log(id, q.length); }
  console.log('questions per book', n);
}
