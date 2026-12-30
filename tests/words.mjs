// Spaced-repetition word scheduling rules: node tests/words.mjs
import assert from 'node:assert/strict';
import { DAY, STEPS, LIMIT, dueWords, nextReview } from '../core/js/words.js';

assert.equal(DAY, 86_400_000);
assert.deepEqual(STEPS, [0, 1, 3, 7, 16, 35]);
assert.equal(LIMIT, 12);

// Due filtering and (due, at) sorting without mutating input
const now = 1_700_000_000_000;
const sample = [
  { word: 'future', due: now + 1, at: 1 },
  { word: 'later-due', due: now, at: 5 },
  { word: 'tie-second', due: now - 100, at: 20 },
  { word: 'tie-first', due: now - 100, at: 10 },
  { word: 'earliest', due: 0, at: 30 },
];
const snapshot = JSON.stringify(sample);
assert.deepEqual(
  dueWords(sample, now).map(w => w.word),
  ['earliest', 'tie-first', 'tie-second', 'later-due'],
);
assert.equal(JSON.stringify(sample), snapshot, 'dueWords must not mutate input');

// 12-word round cap
const many = Array.from({ length: 20 }, (_, i) => ({ word: `w${i}`, due: (20 - i) * 10, at: i }));
const picked = dueWords(many, 1000);
assert.equal(picked.length, 12);
assert.deepEqual(
  picked.map(w => w.word),
  ['w19', 'w18', 'w17', 'w16', 'w15', 'w14', 'w13', 'w12', 'w11', 'w10', 'w9', 'w8'],
);

// Step progression with quarter-day grace offset and clamping at STEPS.length - 1
let step = 0;
for (let i = 1; i < STEPS.length; i++) {
  const r = nextReview(step, true, now);
  assert.equal(r.step, i);
  assert.equal(r.due, now + STEPS[i] * DAY - DAY / 4);
  step = r.step;
}
const clamped = nextReview(STEPS.length - 1, true, now);
assert.equal(clamped.step, STEPS.length - 1);
assert.equal(clamped.due, now + STEPS[STEPS.length - 1] * DAY - DAY / 4);

const over = nextReview(STEPS.length + 5, true, now);
assert.equal(over.step, STEPS.length - 1);
assert.equal(over.due, now + STEPS[STEPS.length - 1] * DAY - DAY / 4);

// Miss resets step to 0 and makes word due immediately at now
for (const s of [0, 1, 3, 5]) {
  assert.deepEqual(nextReview(s, false, now), { step: 0, due: now });
}

console.log('ok words');
