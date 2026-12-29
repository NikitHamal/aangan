// Words a reader saved, and when to ask for them again. Right answers push a word further away; a miss brings it back tomorrow.
import { kept } from './net.js';
let all = [];
const DAY = 864e5, STEPS = [0, 1, 3, 7, 16, 35];
const save = () => kept.put('words.json', JSON.stringify(all));
export async function load() { const b = await kept.get('words.json').catch(() => null); all = b ? JSON.parse(new TextDecoder().decode(b)) : []; }
export const list = () => [...all].sort((a, b) => b.at - a.at);
export const has = word => all.some(w => w.word === word);
export async function add(entry) { if (!has(entry.word)) { all.push({ step: 0, due: 0, at: Date.now(), ...entry }); await save(); } }
export async function remove(word) { all = all.filter(w => w.word !== word); await save(); }
export const due = () => all.filter(w => w.due <= Date.now()).sort((a, b) => a.due - b.due || a.at - b.at).slice(0, 12);
export const cram = () => [...all].sort((a, b) => a.due - b.due || a.at - b.at).slice(0, 12);
export async function answer(word, right, isCram = false) {
  const w = all.find(x => x.word === word);
  if (!w) return;
  const now = Date.now();
  if (isCram && w.due > now) return;
  w.step = right ? Math.min(STEPS.length - 1, w.step + 1) : 0;
  w.due = now + (right ? STEPS[w.step] * DAY - DAY / 4 : 0);
  await save();
}
