// Nepali and English, both ways. On the device with IndicTrans2, or through MyMemory when the reader allows the network.
import * as tools from './tools.js';
import { digits, fits, onlineRead, onlineUrl, phrases, plain } from '../engine/shared/phrase.js';
import { state } from './state.js';

const known = new Map(), other = { ne: 'en', en: 'ne' };
export const target = lang => other[lang] || 'en';
export const tool = from => `${from}-${other[from]}`;
/** 'device', 'net', or null when the reader has to choose first. */
export async function way(from) { return (await tools.has(tool(from))) ? 'device' : state.online ? 'net' : null; }

async function online(text, from) {
  const r = await fetch(onlineUrl(text, from), { referrerPolicy: 'no-referrer' });
  const got = onlineRead(r.status, await r.text().catch(() => ''));
  if (got.error) throw new Error(got.error);
  return got.text;
}

/** Translates one paragraph, sentence by sentence. A number in front such as (क) or 3. stays as it is. onPart gets what there is so far. */
export async function translate(text, from, onPart = () => {}) {
  const by = await way(from);
  if (!by) throw new Error('choose');
  const out = [];
  for (const [lead, whole] of phrases(text)) {
    const s = plain(whole, from), key = by + from + s;
    if (!s) { out.push(lead); continue; }
    if (!known.has(key)) known.set(key, digits(by === 'device' ? await tools.translate(tool(from), s) : (await Promise.all(fits(s).map(p => online(p, from)))).join(' '), other[from]));
    out.push(digits(lead, other[from]) + known.get(key));
    onPart(out.join(' '));
  }
  return { text: out.join(' '), by };
}
