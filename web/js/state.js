// What this device remembers: choices, reading progress and nothing about who is reading.
import { place } from './net.js';
const KEY = 'aangan', here = place.base;
const start = { app: 'ne', theme: 'auto', both: false, online: false, rate: 1, notify: false, voice: 'Leda', model: 'gemini-helium', ready: false };
export const state = { ...start };
export const RATES = [0.75, 1, 1.25, 1.5];
export const nextRate = r => RATES.find(x => x > r + 0.001) ?? RATES[0];
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  if (!(typeof saved.rate === 'number' && Number.isFinite(saved.rate) && saved.rate > 0)) {
    saved.rate = saved.slow === true ? 0.8 : start.rate;
  }
  delete saved.slow;
  Object.assign(state, saved);
} catch { /* storage is off: start fresh each time */ }

const watchers = new Set();
export const watch = f => { watchers.add(f); return () => watchers.delete(f); };
export function set(change) {
  Object.assign(state, change);
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* see above */ }
  apply();
  watchers.forEach(f => f(change));
}
export function apply() {
  const dark = state.theme === 'dark' || (state.theme === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.lang = state.app;
}
matchMedia('(prefers-color-scheme:dark)').addEventListener?.('change', apply);

let texts = { en: {}, ne: {} };
/** What this site offers: { teacher }. */
export const site = {};
export const loadTexts = async () => { [texts] = await Promise.all([fetch(new URL('data/strings.json', here)).then(r => r.json()), fetch(new URL('data/site.json', here)).then(r => r.json()).then(s => Object.assign(site, s), () => {})]); };
const digits = s => String(s).replace(/\d/g, d => '०१२३४५६७८९'[d]);
/** The text for a key in the app's language, with {blanks} filled. Unknown keys come back as they are, such as the name of an added language. */
export function t(key, fill = {}) {
  const all = texts[state.app] || {};
  let s = (fill.n === 1 && all[key + '.one']) || (all[key] ?? key);
  for (const k in fill) s = s.replace(`{${k}}`, state.app === 'ne' && typeof fill[k] === 'number' ? digits(fill[k]) : fill[k]);
  return s;
}
export const sizeText = n => (n < 1e6 ? t('kb', { n: Math.max(1, Math.round(n / 1e3)) }) : t('mb', { n: Math.round(n / 1e5) / 10 }));
export const number = n => (state.app === 'ne' ? digits(n) : String(n));
export const rateText = r => number(r) + '×';
