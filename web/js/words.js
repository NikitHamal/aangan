// Words a reader saved, and when to ask for them again. Right answers push a word further away; a miss brings it back tomorrow.
import { kept } from './net.js';
import { dueWords, nextReview } from '../engine/shared/words.js';
let all = [];
const save = () => kept.put('words.json', JSON.stringify(all));
export async function load() { const b = await kept.get('words.json').catch(() => null); all = b ? JSON.parse(new TextDecoder().decode(b)) : []; }
export const list = () => [...all].sort((a, b) => b.at - a.at);
export const has = word => all.some(w => w.word === word);
export async function add(entry) { if (!has(entry.word)) { all.push({ step: 0, due: 0, at: Date.now(), ...entry }); await save(); } }
export async function remove(word) { all = all.filter(w => w.word !== word); await save(); }
export const due = () => dueWords(all, Date.now());
export async function answer(word, right) {
  const w = all.find(x => x.word === word);
  if (!w) return;
  Object.assign(w, nextReview(w.step, right, Date.now()));
  await save();
}
