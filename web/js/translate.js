// Nepali and English, both ways. On the device with IndicTrans2, or through MyMemory when the reader allows the network.
import * as tools from './tools.js';
import { digits, fits, onlineRead, onlineUrl, phrases, plain } from '../engine/shared/phrase.js';
import { state } from './state.js';

const MAX_IN_FLIGHT = 4;
const known = new Map(), other = { ne: 'en', en: 'ne' };
export const target = lang => other[lang] || 'en';
export const tool = from => `${from}-${other[from]}`;
/** 'device', 'net', or null when the reader has to choose first. */
export async function way(from) { return (await tools.has(tool(from))) ? 'device' : state.online ? 'net' : null; }

const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
let active = 0;
const waiters = [];
function acquire(signal) {
  if (signal?.aborted) return Promise.reject(abortError());
  if (active < MAX_IN_FLIGHT) { active++; return Promise.resolve(); }
  return new Promise((resolve, reject) => {
    const entry = { resolve: null, reject };
    const onAbort = () => {
      const i = waiters.indexOf(entry);
      if (i >= 0) waiters.splice(i, 1);
      reject(abortError());
    };
    entry.resolve = () => { signal?.removeEventListener('abort', onAbort); active++; resolve(); };
    signal?.addEventListener('abort', onAbort, { once: true });
    waiters.push(entry);
  });
}
function release() {
  active--;
  const next = waiters.shift();
  if (next) next.resolve();
}

async function online(text, from, signal) {
  const r = await fetch(onlineUrl(text, from, globalThis.AANGAN_TRANSLATE), { referrerPolicy: 'no-referrer', signal });
  const got = onlineRead(r.status, await r.text().catch(() => ''));
  if (got.error) throw new Error(got.error);
  return got.text;
}

/** Translates one paragraph, sentence by sentence. A number in front such as (क) or 3. stays as it is. onPart gets what there is so far. */
export async function translate(text, from, onPart = () => {}, signal) {
  const by = await way(from);
  if (!by) throw new Error('choose');
  const parts = phrases(text);

  // Offline IndicTrans2 remains strictly sequential because it shares local CPU and model state.
  if (by === 'device') {
    const out = [];
    for (const [lead, whole] of parts) {
      if (signal?.aborted) throw abortError();
      const s = plain(whole, from), key = by + from + s;
      if (!s) { out.push(lead); continue; }
      if (!known.has(key)) known.set(key, digits(await tools.translate(tool(from), s), other[from]));
      out.push(digits(lead, other[from]) + known.get(key));
      onPart(out.join(' '));
    }
    return { text: out.join(' '), by };
  }

  // Online path: pre-split sentences and 480-byte chunks, check cache, and dispatch through bounded concurrency.
  const total = parts.length, done = new Array(total), nonEmpty = new Array(total).fill(false);
  const groups = [], byKey = new Map(), jobs = [];

  for (let i = 0; i < total; i++) {
    const [lead, whole] = parts[i], s = plain(whole, from);
    if (!s) { done[i] = lead; continue; }
    nonEmpty[i] = true;
    const leadDigits = digits(lead, other[from]), key = by + from + s;
    if (known.has(key)) { done[i] = leadDigits + known.get(key); continue; }
    if (byKey.has(key)) { groups[byKey.get(key)].slots.push([i, leadDigits]); continue; }
    const pieces = fits(s);
    if (!pieces.length) {
      const translated = digits('', other[from]);
      known.set(key, translated);
      done[i] = leadDigits + translated;
      continue;
    }
    const g = groups.length;
    groups.push({ key, chunks: new Array(pieces.length), left: pieces.length, slots: [[i, leadDigits]] });
    byKey.set(key, g);
    for (let c = 0; c < pieces.length; c++) jobs.push({ group: g, chunk: c, text: pieces[c] });
  }

  let emitted = 0;
  const flush = () => {
    const start = emitted;
    while (emitted < total && done[emitted] !== undefined) emitted++;
    if (emitted > start && nonEmpty.slice(start, emitted).some(Boolean)) onPart(done.slice(0, emitted).join(' '));
  };
  flush();

  if (jobs.length) {
    const ac = new AbortController();
    let failed = null;
    const onCallerAbort = () => ac.abort(abortError());
    if (signal) {
      if (signal.aborted) throw abortError();
      signal.addEventListener('abort', onCallerAbort, { once: true });
    }
    let nextIdx = 0;
    const worker = async () => {
      while (!ac.signal.aborted) {
        const idx = nextIdx++;
        if (idx >= jobs.length) break;
        const job = jobs[idx];
        try { await acquire(ac.signal); } catch { break; }
        let translated;
        try {
          if (ac.signal.aborted) break;
          translated = await online(job.text, from, ac.signal);
        } catch (e) {
          if (!failed) failed = e;
          ac.abort(e);
          break;
        } finally {
          release();
        }
        if (ac.signal.aborted) break;
        const grp = groups[job.group];
        grp.chunks[job.chunk] = translated;
        grp.left--;
        if (grp.left === 0) {
          const textOut = digits(grp.chunks.join(' '), other[from]);
          known.set(grp.key, textOut);
          for (const [slot, leadDigits] of grp.slots) done[slot] = leadDigits + textOut;
          flush();
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(jobs.length, MAX_IN_FLIGHT) }, worker));
      if (failed) throw failed;
      if (ac.signal.aborted) throw abortError();
    } finally {
      signal?.removeEventListener('abort', onCallerAbort);
    }
  }

  return { text: done.join(' '), by };
}
