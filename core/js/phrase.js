// What surrounds the translator: which part of a paragraph it gets, and how its answer is put back.
import { decode } from './article.js';
import { sentences } from './page.js';
const LEAD = /^\(?\s*(?:[क-ह]|[०-९0-9]{1,3}|[a-zA-Z]|[ivx]{1,4})\s*[).।]\s*/;
/** The sentences of a paragraph as [mark, sentence]. A mark such as (क) or 3. is not translated. */
export const phrases = text => sentences(text).map(s => { const lead = s.match(LEAD)?.[0] || ''; return [lead, s.slice(lead.length)]; });
/** Spelling that the translator does not know. स-साना, "tiny ones", is साना said with weight. */
export const plain = (s, from) => (from === 'ne' ? s.replace(/(^|\s)([क-ह])-(?=\2)/g, '$1') : s);
/** Numbers in the digits of the language they now stand in. */
export const digits = (s, to) => (to === 'ne' ? s.replace(/\d/g, d => '०१२३४५६७८९'[d]) : s.replace(/[०-९]/g, d => d.charCodeAt(0) - 0x966));

const utf8Bytes = s => {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.codePointAt(i);
    if (c <= 0x7f) n += 1;
    else if (c <= 0x7ff) n += 2;
    else if (c <= 0xffff) n += 3;
    else { n += 4; i++; }
  }
  return n;
};
/** The online service takes 500 bytes at a time and Nepali letters are three bytes each. */
export function fits(text) {
  const out = [];
  let line = '';
  for (const w of String(text).split(' ')) {
    const more = line ? line + ' ' + w : w;
    if (utf8Bytes(more) > 480 && line) { out.push(line); line = w; }
    else line = more;
  }
  return line ? [...out, line] : out;
}
const MYMEMORY = 'https://api.mymemory.translated.net/get';
/** The MyMemory address for one chunk of text. */
export const onlineUrl = (text, from, base) => `${base || MYMEMORY}?langpair=${encodeURIComponent(`${from}|${from === 'ne' ? 'en' : 'ne'}`)}&q=${encodeURIComponent(text)}`;
/** Reads a MyMemory HTTP status and JSON body into { text } or { error: 'limit' | 'net' }. */
export function onlineRead(status, body) {
  if (+status === 429) return { error: 'limit' };
  let data;
  try { data = JSON.parse(body); } catch { return { error: 'net' }; }
  const code = +data?.responseStatus;
  if (code === 429) return { error: 'limit' };
  const text = typeof data?.responseData?.translatedText === 'string' ? data.responseData.translatedText : '';
  if (+status !== 200 || code !== 200 || !text) return { error: 'net' };
  return { text: decode(text) };
}
