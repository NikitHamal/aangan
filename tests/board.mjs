// The board: what the teacher asks for must come out whole. Run: node tests/board.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { change, excalidraw, paint, spoken } from '../web/engine/shared/board.js';
import { bounds, rule } from '../web/engine/shared/draw.js';
import { HOW } from '../web/engine/shared/how.js';
globalThis.AANGAN_STRICT = true;
const WIDE = [270, 326, 640], texts = r => r.add.filter(m => m.k === 'words').map(m => m.text).join(' ');
/** Draws at three widths and checks the marks. words must all be on the board. */
function draws(kind, rows, words, said = /^Drawn/) {
  let r;
  for (const w of WIDE) {
    r = change(null, 'draw', { kind, rows }, w); const all = texts(r).replace(/\s+/g, ' ');
    assert.match(String(r.said?.error || r.said), said, `${kind}: ${rows}`);
    for (const x of words) assert(all.includes(x), `${kind} at ${w}: "${x}" is not in "${all}"`);
    for (const m of r.add) { assert(m.k === 'words' ? Number.isFinite(m.x + m.y) : m.d.every(d => (d.length - 2) % 6 === 0 && d.every(Number.isFinite)), kind); assert(m.at >= 0 && m.at + m.ms < 5200); }
    const [x0, y0, x1, y1] = bounds(r.board.els); assert(x0 > -8 && x1 < w + 8 && y0 > -12 && y1 < r.board.y + 16, `${kind} at ${w} leaves the board: ${[x0, y0, x1, y1, r.board.y]}`);
    const file = JSON.parse(excalidraw(r.board)); assert(file.elements.length >= words.length); assert.equal(new Set(file.elements.map(e => e.id)).size, file.elements.length);
  }
  return r;
}
draws('flow', 'Subject -> Verb -> Object', ['Subject', 'Verb', 'Object']);
draws('flow', 'A[Read] --> B{Sure?}\nB -->|yes| C(Write)\nB -- no --> A', ['Read', 'Sure?', 'yes', 'no', 'Write']);
draws('flow', 'Subject | Verb | Object', ['Subject', 'Verb', 'Object']);
draws('flow', '(sun) Sun -> (plant) Grass -> (rabbit) Rabbit -> Fox -> Eagle', ['Sun', 'Eagle']);
draws('cycle', 'समुद्र -> वाफ -> बादल -> वर्षा', ['समुद्र', 'वाफ', 'बादल', 'वर्षा']);
draws('tree', 'Living\n  Animals\n    Fish\n  Plants', ['Living', 'Animals', 'Fish', 'Plants']); draws('tree', 'A: B, C\nB: D', ['A', 'B', 'C', 'D']);
draws('sentence', 'उनीहरू = Subject | भात = Object | खान्छन् = Verb', ['उनीहरू', 'Subject', 'भात', 'Object', 'खान्छन्', 'Verb']);
draws('table', '| | Plant | Animal |\n|---|---|---|\n| Wall | yes | no |', ['Plant', 'Animal', 'Wall', 'yes', 'no']);
draws('timeline', '2007 BS: Rana rule ends\n2072 BS: The constitution', ['2007 BS', 'Rana', '2072 BS']);
draws('numberline', '0 10\njump 3 7 +4\ndot 3 start', ['0', '10', '+4', 'start']); draws('numberline', '-5 5\nshade -2 3', ['−5']);
draws('graph', 'y = x^2 - 3\npoint 0 -3 A', ['y = x² − 3', 'A']); draws('graph', 'y = 1/x\nx = 2', ['y = 1/x']);
draws('bars', 'Mon: 5\nTue: 8 kg', ['Mon', '5', '8 kg']); draws('pie', 'Sleep: 8\nSchool: 6', ['Sleep 8', 'School 6']);
draws('fraction', '3/4 | 1 1/2 | 17/20', ['3', '4', '17', '20']);
draws('shape', 'triangle ABC\nAB = 3 cm\nBC = 4 cm\nB = 90°', ['A', 'B', 'C', '3 cm', '4 cm']);
for (const s of ['rectangle ABCD 8 cm 5 cm', 'square 5 cm', 'parallelogram 8 4', 'trapezium 10 6 4', 'circle O\nradius = 7 cm', 'semicircle d = 10', 'angle ABC 60°', 'cube 3 cm', 'cuboid 5 3 2', 'cylinder r = 7 h = 10', 'cone r = 3 h = 4', 'sphere r = 3', 'hexagon', 'right triangle PQR', 'triangle 1 2 9']) draws('shape', s, []);
// What a voice model really sends: several shapes in a row, brackets, labels in boxes, the same place three times, another scale
draws('sketch', 'box 10 20 20 15 Subject box 40 20 20 15 Verb box 70 20 20 15 Object', ['Subject', 'Verb', 'Object']);
draws('sketch', 'rect(10, 10, 80, 40, "Subject"); rect(10, 10, 80, 40, "Verb"); rect(10, 10, 80, 40, "Object")', ['Subject', 'Verb', 'Object']);
draws('sketch', 'box 100 100 200 100 Heart\nbox 500 100 200 100 Lungs\narrow 300 150 500 150 blood', ['Heart', 'Lungs', 'blood']);
draws('box', 'Subject -> Verb', ['Subject', 'Verb']); draws('', 'y = 2x + 1', ['y = 2x + 1']); draws('graph', 'Mon: 5\nTue: 8', ['Mon', 'Tue']);
{ // He is told what went wrong, and never that a drawing is there when it is not
  assert.match(change(null, 'draw', { kind: 'sketch', rows: 'box 10 10' }, 326).said?.error || change(null, 'draw', { kind: 'sketch', rows: 'box 10 10' }, 326).said, /box/i);
  assert.match(change(null, 'draw', { kind: 'graph', rows: 'y = ???' }, 326).said.error || '', /Nothing was drawn/); assert.match(change(null, 'draw', { kind: 'flow', rows: '' }, 326).said.error, /empty/);
  assert.match(change(null, 'draw', { kind: 'graph', rows: 'y = x\nhello there' }, 326).said, /missing: hello there/);
}
{ // Lines and sums
  const r = change(null, 'board', { title: 'Area', lines: '1. Find r\n= x = (-b ± sqrt(b^2-4ac))/(2a)\n! 78.5\n? Why\n- a point' }, 326); assert.equal(r.said, 'On the board.');
  for (const x of ['Find r', '2a', '78.5', 'Why', 'a point']) assert(texts(r).includes(x), x); assert.equal(r.board.title, 'Area');
  const more = change(r.board, 'board', { lines: 'more' }); assert(more.add.every(m => m.k !== 'words' || m.y > r.board.y)); assert.equal(more.gone.length, 0);
  const wiped = change(more.board, 'draw', { clear: true, kind: 'flow', rows: 'A -> B' }); assert.equal(wiped.gone, 'all'); assert.equal(wiped.board.turn, 1); assert(!texts(wiped).includes('more'));
  assert.match(spoken(r.board), /^Area\. .*Find r/);
}
{ // The reader's pen
  let r = change(null, 'ink', { p: [10, 10, 30, 40, 60, 20], ink: 'red' }, 326); assert.equal(r.add.length, 1); assert(r.add[0].mine); assert.equal(r.add[0].ms, 0);
  assert.equal(spoken(r.board), '', 'ink-only board has empty spoken text and relies on UI fallback label');
  r = change(r.board, 'board', { lines: 'below it' }); assert(r.add.filter(m => m.k === 'words')[0].y > 45, 'nothing is written over the reader\'s strokes');
  const kept = JSON.parse(JSON.stringify(r.board)); assert.deepEqual(paint(kept).add.map(m => m.d || m.text), paint(r.board).add.map(m => m.d || m.text)); assert.equal(change(kept, 'rub', { x: 200, y: 200, r: 5 }).gone.length, 0);
  assert.equal(change(kept, 'rub', { x: 30, y: 40, r: 5 }).gone.length, 1); const back = change(kept, 'undo'); assert.equal(back.gone.length, 1); assert.equal(change(back.board, 'undo').gone.length, 0);
}
{ // Synced board accessibility strings and zoom icons
  const strings = JSON.parse(fs.readFileSync(new URL('../web/data/strings.json', import.meta.url), 'utf8'));
  const icons = JSON.parse(fs.readFileSync(new URL('../web/data/icons.json', import.meta.url), 'utf8')).icons;
  for (const lang of ['en', 'ne']) {
    for (const key of ['board.empty', 'board.drawing', 'board.zoom.in', 'board.zoom.out']) {
      assert.equal(typeof strings[lang][key], 'string', `${lang}.${key}`);
      assert(strings[lang][key].trim().length > 0, `${lang}.${key} is non-empty`);
    }
  }
  for (const name of ['zoom-in', 'zoom-out']) assert(Array.isArray(icons[name]) && icons[name].length > 0, `icon ${name}`);
}
{ // A board of the first version
  const r = paint({ title: 'Old', turn: 0, items: [{ kind: 'step', n: '1', text: 'x' }, { kind: 'drawing', shapes: [], h: 5 }, { kind: 'answer', text: '5' }] }, 326); assert.equal(r.board.v, 2); assert(r.add.length > 3);
}
{ // Rules, and nothing in them is run
  for (const [s, x, y] of [['2x^2 - 3', 2, 5], ['-x²', 3, -9], ['sin(x)/2', 0, 0], ['3(x+1)', 1, 6], ['|x|', -2, 2], ['√x', 9, 3], ['2^x', 3, 8], ['x(x-1)', 3, 6]]) assert.equal(rule(s)(x), y, s);
  for (const s of ['alert(1)', 'x;y', 'constructor', '', '(x', 'x'.repeat(200)]) assert.equal(rule(s), null, s);
}
{ // Nonsense never breaks it or takes long
  globalThis.AANGAN_STRICT = false; let seed = 5; const pick = a => a[(seed = seed * 48271 % 2147483647) % a.length], bits = ['A', '->', '|', '=', '3/4', ':', '-5', '1e9', '0', 'box', 'triangle ABC', 'नेपाल', '(sun)', '{', ']', 'y = x', '\n', '\n  ', '^2', 'AB = 0 cm', 'x', '"', 'jump', '99999999', '°', '\\frac{', 'Infinity', 'NaN'];
  const from = Date.now(); for (let i = 0; i < 2600; i++) { const rows = Array.from({ length: 1 + i % 14 }, () => pick(bits)).join(' '), r = change(null, i % 3 ? 'draw' : 'board', { kind: pick(Object.keys(HOW)), rows, lines: i % 3 ? '' : '= ' + rows }, pick(WIDE)); assert(r.said, rows); JSON.parse(excalidraw(r.board)); }
  assert(Date.now() - from < 40000);
}
console.log('ok the board');
