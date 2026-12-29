// What the native apps ask of the shared scripts. Everything goes in and comes out as JSON.
import * as page from './page.js';
import { digits, phrases, plain } from './phrase.js';
import { article } from './article.js';
import { clean, openWords } from './meaning.js';
let book = null;
const know = {
  ...page, digits, phrases, plain, article, clean,
  /** A paragraph as the reader shows it: its sentences, each with its words. */
  read: text => page.sentences(text).map(s => ({ text: s, lang: page.langOf(s), words: page.words(s) })),
  open: () => { book = openWords(__text('words.tsv')); return true; },
  look: word => book.look(word), find: typed => book.find(typed),
};
globalThis.mind = { ask: (name, given) => JSON.stringify(know[name](...JSON.parse(given)) ?? null) };
