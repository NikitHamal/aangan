// Preloaded Nepal curriculum sample pages: instant offline demo with word highlighting, glossary and translations.
import * as docs from './docs.js';
import { clean } from '../engine/shared/meaning.js';

const TAILS = ['हरूलाई', 'हरूले', 'हरूको', 'हरूका', 'हरूमा', 'हरूबाट', 'हरू', 'लाई', 'बाट', 'सँग', 'को', 'का', 'की', 'ले', 'मा', 'नै', 'चाहिँ', 'भन्दा', 'सम्म', 'बारे', 'मध्ये'];
const VERBS = ['नुहुन्छ', 'नुहोस्', 'नुपर्छ', 'िन्छ', 'न्छन्', 'न्छ', 'छन्', 'छ', 'एको', 'एका', 'एकी', 'ने', 'न', 'यो', 'ए', 'दै', 'ेर', 'ेको', 'ेका', 'े', 'नु'];

let cache;
export const loadSamples = () => (cache ??= fetch(new URL('../data/samples.json', import.meta.url)).then(r => r.json()));

/** Looks up a word in the preloaded offline sample glossary. */
export async function lookupSampleWord(raw) {
  const w = clean(raw);
  if (!w) return null;
  const { glossary = {} } = await loadSamples();
  const tries = [w];
  for (const t of TAILS) if (w.length > t.length + 1 && w.endsWith(t)) tries.push(w.slice(0, -t.length));
  for (const s of [...tries]) for (const t of VERBS) if (s.length > t.length && s.endsWith(t)) tries.push(s.slice(0, -t.length) + 'नु', s.slice(0, -t.length) + '्नु');
  for (const key of tries) {
    const entry = glossary[key];
    if (entry) return { word: entry.root || key, rows: [{ word: entry.root || key, kind: 'w', part: entry.part || '', means: entry.means }] };
  }
  return null;
}

/** Opens or creates a preloaded curriculum sample document ready for offline demo use. */
export async function openSample(id) {
  const { pages } = await loadSamples();
  const s = pages.find(p => p.id === id) || pages[0];
  const old = docs.list().find(d => d.demo === s.id);
  if (old) return old;
  let picture = null;
  if (s.image) {
    try { picture = await (await fetch(new URL('../' + s.image, import.meta.url))).blob(); } catch { picture = null; }
  }
  const page = {
    state: 'read',
    ...(s.w && s.h ? { w: s.w, h: s.h } : {}),
    paras: s.paras.map(({ t, b, en }) => ({ t, ...(b ? { b } : {}), ...(en ? { tr: en } : {}) })),
  };
  const doc = await docs.add({
    title: s.title,
    from: picture ? 'scan' : 'text',
    pages: [page],
    pictures: picture ? [picture] : [],
  });
  doc.demo = s.id;
  await docs.save(doc);
  return doc;
}

/** Word-by-word read-aloud highlighting that works immediately offline without waiting on model downloads. */
export function playWords(spans, text, { lang = 'ne', slow = false, onWord, onEnd } = {}) {
  let stopped = false, timer = 0;
  const finish = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    spans.forEach(s => { s.classList.remove('now'); s.removeAttribute('aria-current'); });
    try { self.speechSynthesis?.cancel(); } catch { /* ignore */ }
    onEnd?.();
  };
  try {
    if (self.speechSynthesis && typeof SpeechSynthesisUtterance === 'function') {
      self.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang === 'ne' ? 'ne-NP' : 'en-US';
      u.rate = slow ? 0.8 : 0.95;
      self.speechSynthesis.speak(u);
    }
  } catch { /* fallback to visual highlighting only */ }
  const step = i => {
    if (stopped) return;
    if (i >= spans.length) return finish();
    spans.forEach((s, k) => { const on = k === i; s.classList.toggle('now', on); if (on) s.setAttribute('aria-current', 'true'); else s.removeAttribute('aria-current'); });
    onWord?.(i, spans[i]);
    const len = (spans[i]?.dataset.word || spans[i]?.textContent || '').length;
    const ms = Math.round((slow ? 360 : 250) + Math.min(len, 12) * (slow ? 28 : 18));
    timer = setTimeout(() => step(i + 1), ms);
  };
  step(0);
  return finish;
}
