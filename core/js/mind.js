// What the native apps ask of the shared scripts. Everything goes in and comes out as JSON.
import * as page from './page.js';
import { digits, phrases, plain } from './phrase.js';
import { article } from './article.js';
import { found, front, places } from './online.js';
import { clean, openWords } from './meaning.js';
import * as teacher from './teacher.js';
import { makeAvatar } from './avatar.js';
let book = null, last = 0;
const talks = new Map(), faces = new Map();
/** What a call or an answer wants done now, and what a screen shows. The words come whole only at the end. */
const told = (talk, todo) => ({ do: todo, ready: talk.ready?.() ?? false, view: { ...talk.view, ...(talk.view.lines && { lines: todo.some(x => 'over' in x) ? talk.view.lines : talk.view.lines.slice(-4) }) } });
const know = {
  ...page, digits, phrases, plain, article, clean, places, found, front,
  /** A paragraph as the reader shows it: its sentences, each with its words. */
  read: text => page.sentences(text).map(s => ({ text: s, lang: page.langOf(s), words: page.words(s) })),
  /** A paragraph as the reader lays it out: its sentences, language, and whether it is a heading. */
  block: (text, i) => ({ sents: know.read(text), lang: page.langOf(text), head: page.isHeading(text, i) }),
  about: () => ({ live: teacher.LIVE, models: teacher.MODELS, socket: teacher.SOCKET, sound: teacher.sound('\n').split('\n'), frame: teacher.frame('\n').split('\n') }),
  /** Begins a call or an answer and gives its number; talk(number, what, ...) then feeds it. */
  begin: (kind, given) => { talks.set(++last, kind === 'call' ? teacher.makeCall(given) : teacher.makeAnswer(given)); return last; },
  talk: (n, what, ...given) => { const talk = talks.get(n); if (!talk) return null; const r = told(talk, talk[what](...given)); if (r.do.some(x => 'over' in x)) talks.delete(n); return r; },
  failure: teacher.failure, marks: teacher.marks,
  count: (log, now, add) => teacher.count(log, now, add || {}),
  /** The avatar as short text: fill|line|width|ten times each number, and ; between shapes. */
  face: (n, dt, given) => { if (!faces.has(n)) faces.set(n, makeAvatar()); return faces.get(n)(dt, given).map(([fill, line, width, ...d]) => `${fill}|${line}|${Math.round(width * 10)}|${d.map(v => Math.round(v * 10)).join(' ')}`).join(';'); },
  open: () => { book = openWords(__text('words.tsv')); return true; },
  look: word => book.look(word), find: typed => book.find(typed),
};
// What begins with "board." is the board. Its scripts are large, so mind.cpp loads them when they are first asked for.
globalThis.mind = { ask: (name, given) => JSON.stringify((name.startsWith('board.') ? globalThis.board[name.slice(6)] : know[name])(...JSON.parse(given)) ?? null) };
