// Parity tests for the web silence detector against the shared traces. Run: node tests/ending.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ending } from '../web/js/sound.js';

const text = fs.readFileSync(new URL('./ending_parity.txt', import.meta.url), 'utf8');
const cases = [];
let cur = null;
for (const raw of text.split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const parts = line.split(/\s+/);
  if (parts[0] === 'case') cur = { name: parts[1], rate: +parts[2], chunk: +parts[3], expected: +parts[4], runs: [] };
  else if (parts[0] === 'run' && cur) cur.runs.push([+parts[1], +parts[2]]);
  else if (parts[0] === 'end' && cur) { cases.push(cur); cur = null; }
}

assert(cases.length > 0, 'parity cases loaded');
for (const c of cases) {
  const over = ending();
  const step = c.chunk / c.rate;
  let idx = 0, stopped = -1;
  for (const [count, loud] of c.runs) {
    for (let i = 0; i < count; i++, idx++) {
      const done = over(loud, step);
      if (done && stopped < 0) stopped = idx;
      if (c.expected < 0) assert.equal(done, false, `${c.name} stopped at ${idx}`);
      else if (idx < c.expected) assert.equal(done, false, `${c.name} stopped early at ${idx}`);
    }
  }
  assert.equal(stopped, c.expected, c.name);
}
console.log(`ok ending (${cases.length} cases)`);
