// The board: what the teacher asks for must come out whole. Run: node tests/board.mjs
import assert from 'node:assert/strict';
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
draws('numberline', '0 10 -2', ['0', '10']); draws('numberline', '0 10\njump 3 7 +4\ndot 3 start', ['0', '10', '+4', 'start']); draws('numberline', '-5 5\nshade -2 3', ['−5']);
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
  const r = change(null, 'board', { title: 'Area', lines: '1. Find r\n= x = (-b ± sqrt(b^2-4ac))/(2a)\n! 78.5\n? Why\n- a point' }, 326); assert.match(r.said, /^On the board\. Now there: .*"78.5"/);
  for (const x of ['Find r', '2a', '78.5', 'Why', 'a point']) assert(texts(r).includes(x), x); assert.equal(r.board.title, 'Area');
  const more = change(r.board, 'board', { lines: 'more' }); assert(more.add.every(m => m.k !== 'words' || m.y > r.board.y)); assert.equal(more.gone.length, 0);
  const wiped = change(more.board, 'draw', { clear: true, kind: 'flow', rows: 'A -> B' }); assert.equal(wiped.gone, 'all'); assert.equal(wiped.board.turn, 1); assert(!texts(wiped).includes('more'));
  assert.match(spoken(r.board), /^Area\. .*Find r/);
}
{ // The reader's pen
  let r = change(null, 'ink', { p: [10, 10, 30, 40, 60, 20], ink: 'red' }, 326); assert.equal(r.add.length, 1); assert(r.add[0].mine); assert.equal(r.add[0].ms, 0);
  r = change(r.board, 'board', { lines: 'below it' }); assert(r.add.filter(m => m.k === 'words')[0].y > 45, 'nothing is written over the reader\'s strokes');
  const kept = JSON.parse(JSON.stringify(r.board)); assert.deepEqual(paint(kept).add.map(m => m.d || m.text), paint(r.board).add.map(m => m.d || m.text)); assert.equal(change(kept, 'rub', { x: 200, y: 200, r: 5 }).gone.length, 0);
  assert.equal(change(kept, 'rub', { x: 30, y: 40, r: 5 }).gone.length, 1); const back = change(kept, 'undo'); assert.equal(back.gone.length, 1); assert.equal(change(back.board, 'undo').gone.length, 0);
}
{ // He writes and draws over what is there, changes it and takes parts of it away
  const words = b => b.els.filter(e => e.t === 'words').map(e => e.lines.join(' ')).join(' | ');
  /** Follows the marks as a screen does, and checks that they are those of the board. */
  const follow = w => { let b = null, on = []; return (what, given) => { const r = change(b, what, given, w); on = r.gone === 'all' ? [] : on.filter(m => !r.gone.includes(m.e)); on.push(...r.add); const ids = b2 => new Set(b2.els.filter(e => e.t !== 'words' || e.lines.join('')).map(e => e.id)); b = r.board; assert.deepEqual([...new Set(on.map(m => m.e))].sort(), [...ids(b)].sort()); const [x0, y0, x1] = bounds(b.els); assert(x0 > -10 && x1 < w + 10 && y0 > -14, `${what} ${given.rows}: ${[x0, y0, x1]}`); JSON.parse(excalidraw(b)); return r; }; };
  for (const w of WIDE) {
    let go = follow(w), r = go('draw', { kind: 'cycle', rows: '(sun) Sun -> Sea -> Vapour -> (cloud) Cloud -> (rain) Rain' }); assert.match(r.said, /Now there: "Sun", "Sea"/); const before = r.board, copy = JSON.stringify(before);
    r = go('mark', { rows: 'circle Vapour\nnote the Cloud: water gathers here\narrow Rain -> River: runs down\ntick Sea\nunderline Sun' });
    assert.match(r.said, /^Done: circled "Vapour"; wrote .* at "Cloud"; joined "Rain" to "River"/); assert.doesNotMatch(r.said, /Not done/); assert.equal(r.gone.length, 0, 'what was there stays'); assert(JSON.stringify(before) === copy, "the board before is left as it was");
    for (const x of ['water gathers', 'River', 'runs down', 'Vapour']) assert(words(r.board).includes(x), x);
    const box = name => bounds(r.board.els.filter(e => e.t === 'words' && e.lines.join(' ').includes(name))), over = (a, c) => a[0] < c[2] && a[2] > c[0] && a[1] < c[3] && a[3] > c[1]; for (const e of r.board.els.filter(e => e.w && e.group)) assert(!over(box('water gathers'), bounds([e])), 'a note covers nothing');
    r = go('mark', { rows: 'change Cloud: Dark heavy cloud\ncolour Sea red\nerase Sun -> Sea\nmove River: left' }); assert.match(r.said, /changed "Cloud".*made "Sea" red.*line from "Sun" to "Sea".*moved "River"/); assert(!/Not done/.test(r.said), r.said); assert(words(r.board).includes('water gathers'), 'a note stays with its thing');
    r = go('mark', { rows: 'erase Rain' }); assert(!/Rain|runs down/.test(words(r.board))); assert(!r.board.els.some(e => /rain$/.test(e.from + '') || /rain$/.test(e.to + '')), 'its arrows go with it');
    r = go('mark', { rows: 'erase marks' }); assert(!words(r.board).includes('water gathers')); assert(words(r.board).includes('Vapour'));
    r = go('mark', { rows: 'circle Zebra\ncircle Sea' }); assert.match(r.said, /Done: circled "Sea"\. Not done: there is no "Zebra"/); r = go('mark', { rows: 'circle Zebra' }); assert.match(r.said.error, /no "Zebra".*Now there: "Sun"/); assert.equal(r.add.length, 0);
    go = follow(w); go('board', { lines: '1. Find r\n= A = π × r^2\n! 78.5' }); r = go('mark', { rows: 'note A = π × r^2: r is half the width\nchange 78.5: 78.5 square centimetres is the whole of it\ncircle Find r' }); assert(!/Not done/.test(r.said), r.said); assert.match(words(r.board), /square/);
    go('draw', { kind: 'graph', rows: 'y = x' }); go('board', { lines: 'after it' }); r = go('draw', { kind: 'graph', rows: 'y = x^2', instead: true }); assert.match(r.said, /^Drawn in the place/); assert(!/y = x \|/.test(words(r.board) + ' |')); assert(words(r.board).includes('after it')); go('board', { lines: 'more' });
    go = follow(w); go('draw', { kind: 'shape', rows: 'triangle ABC\nAB = 3 cm\nBC = 4 cm' }); r = go('mark', { rows: 'circle B\nline A -- C\nnote 3 cm: this side' }); assert(!/Not done/.test(r.said), r.said);
  }
  assert.match(change(null, 'mark', { rows: 'circle Sea' }, 326).said.error, /empty/); const n = follow(326); n('draw', { kind: 'flow', rows: 'समुद्र -> वाफ -> बादल' }); assert.match(n('mark', { rows: 'circle वाफ\nnote बादल: यहाँ पानी जम्मा हुन्छ\nchange समुद्र: महासागर' }).said, /महासागर/);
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
  const from = Date.now(); for (let i = 0; i < 2600; i++) { const rows = Array.from({ length: 1 + i % 14 }, () => pick(bits)).join(' '), r = change(null, i % 3 ? 'draw' : 'board', { kind: pick(Object.keys(HOW)), rows, lines: i % 3 ? '' : '= ' + rows }, pick(WIDE)); assert(r.said, rows); JSON.parse(excalidraw(r.board)); if (i % 9 === 0) { let b = r.board; for (let k = 0; k < 3; k++) { const m = change(b, 'mark', { rows: Array.from({ length: 3 }, () => pick(['circle ', 'note ', 'arrow ', 'change ', 'move ', 'erase ', 'colour ', 'line ', '']) + Array.from({ length: 1 + k * 2 }, () => pick([...bits, ':', 'below', 'left', 'red'])).join(' ')).join('\n') }); assert(m.said); b = m.board; assert.equal(new Set(b.els.map(e => e.id)).size, b.els.length); JSON.parse(excalidraw(b)); assert(m.add.every(x => x.k === 'words' ? Number.isFinite(x.x + x.y) : x.d.flat().every(Number.isFinite))); } } }
  assert(Date.now() - from < 40000);
}
console.log('ok the board');
