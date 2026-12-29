// Nepali and English, both ways. On the device with IndicTrans2, or through MyMemory when the reader allows the network.
import * as tools from './tools.js';
import { sentences } from './page.js';
import { state } from './state.js';

const known = new Map(), other = { ne: 'en', en: 'ne' };
export const target = lang => other[lang] || 'en';
export const tool = from => `${from}-${other[from]}`;
/** 'device', 'net', or null when the reader has to choose first. */
export async function way(from) { return (await tools.has(tool(from))) ? 'device' : state.online ? 'net' : null; }

async function online(text, from) {
  const url = new URL('https://api.mymemory.translated.net/get');
  url.search = new URLSearchParams({ q: text, langpair: `${from}|${other[from]}` });
  const r = await fetch(url, { referrerPolicy: 'no-referrer' }), d = await r.json().catch(() => ({}));
  if (!r.ok || +d.responseStatus !== 200 || !d.responseData?.translatedText) throw new Error(+d.responseStatus === 429 ? 'limit' : 'net');
  return new DOMParser().parseFromString(d.responseData.translatedText, 'text/html').body.textContent;
}
// The service takes 500 bytes at a time and Nepali letters are three bytes each
const fits = text => { const out = []; let line = ''; for (const w of text.split(' ')) { if (new TextEncoder().encode(line + ' ' + w).length > 480) { out.push(line); line = w; } else line = line ? line + ' ' + w : w; } return line ? [...out, line] : out; };

const digits = (s, to) => (to === 'ne' ? s.replace(/\d/g, d => '०१२३४५६७८९'[d]) : s);
/** Translates one paragraph, sentence by sentence. A number in front such as (क) or 3. stays as it is. onPart gets what there is so far. */
export async function translate(text, from, onPart = () => {}) {
  const by = await way(from);
  if (!by) throw new Error('choose');
  const out = [];
  for (const whole of sentences(text)) {
    const lead = whole.match(/^\(?\s*(?:[क-ह]|[०-९0-9]{1,3}|[a-zA-Z]|[ivx]{1,4})\s*[).।]\s*/)?.[0] || '', s = whole.slice(lead.length), key = by + from + s;
    if (!s) { out.push(lead); continue; }
    if (!known.has(key)) known.set(key, digits(by === 'device' ? await tools.translate(tool(from), s) : (await Promise.all(fits(s).map(p => online(p, from)))).join(' '), other[from]));
    out.push(digits(lead, other[from]) + known.get(key));
    onPart(out.join(' '));
  }
  return { text: out.join(' '), by };
}
