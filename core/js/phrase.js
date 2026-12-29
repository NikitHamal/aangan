// What surrounds the translator: which part of a paragraph it gets, and how its answer is put back.
import { sentences } from './page.js';
const LEAD = /^\(?\s*(?:[क-ह]|[०-९0-9]{1,3}|[a-zA-Z]|[ivx]{1,4})\s*[).।]\s*/;
/** The sentences of a paragraph as [mark, sentence]. A mark such as (क) or 3. is not translated. */
export const phrases = text => sentences(text).map(s => { const lead = s.match(LEAD)?.[0] || ''; return [lead, s.slice(lead.length)]; });
/** Spelling that the translator does not know. स-साना, "tiny ones", is साना said with weight. */
export const plain = (s, from) => (from === 'ne' ? s.replace(/(^|\s)([क-ह])-(?=\2)/g, '$1') : s);
/** Numbers in the digits of the language they now stand in. */
export const digits = (s, to) => (to === 'ne' ? s.replace(/\d/g, d => '०१२३४५६७८९'[d]) : s.replace(/[०-९]/g, d => d.charCodeAt(0) - 0x966));
