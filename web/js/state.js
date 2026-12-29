// What this device remembers: choices, reading progress and nothing about who is reading.
import { place } from './net.js';
const KEY = 'aangan', here = place.base;
const start = { app: 'ne', home: 'thl', school: 'ne', level: 0, theme: 'auto', bridge: 2, server: '', ready: false, books: {} };
export const state = { ...start };
try { Object.assign(state, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* storage is off: start fresh each time */ }

const watchers = new Set();
export const watch = f => { watchers.add(f); return () => watchers.delete(f); };
export function set(change) {
  Object.assign(state, change);
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* see above */ }
  apply();
  watchers.forEach(f => f(change));
}
export const progress = id => state.books[id] || { page: 0, done: false, rounds: 0, best: 0 };
export const note = (id, change) => set({ books: { ...state.books, [id]: { ...progress(id), ...change, at: Date.now() } } });

export function apply() {
  const dark = state.theme === 'dark' || (state.theme === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.lang = state.app;
  place.base = state.server ? state.server.replace(/\/*$/, '/') : here;
}
matchMedia('(prefers-color-scheme:dark)').addEventListener?.('change', apply);

let texts = { en: {}, ne: {} };
export const loadTexts = async () => { texts = await (await fetch(new URL('data/strings.json', here))).json(); };
const digits = s => String(s).replace(/\d/g, d => '०१२३४५६७८९'[d]);
/** The text for a key in the app's language, with {blanks} filled. Unknown keys come back as they are, such as the name of an added language. */
export function t(key, fill = {}) {
  let s = (texts[state.app] || {})[key] ?? key;
  for (const k in fill) s = s.replace(`{${k}}`, state.app === 'ne' && typeof fill[k] === 'number' ? digits(fill[k]) : fill[k]);
  return s;
}
export const sizeText = n => (n < 1e6 ? t('kb', { n: Math.max(1, Math.round(n / 1e3)) }) : t('mb', { n: Math.round(n / 1e5) / 10 }));
export const number = n => (state.app === 'ne' ? digits(n) : String(n));
