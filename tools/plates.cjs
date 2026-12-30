// Makes the ready pictures in web/art/plates from the drawings in web/ink, so that a page shows its art before any script has drawn it.
// Run it after a change to web/ink:  npm install --prefix /tmp/plates @napi-rs/canvas && NODE_PATH=/tmp/plates/node_modules node tools/plates.cjs
// then python3 tools/plates.py, which packs them as lossless WebP.
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas'), fs = require('fs'), path = require('path'), vm = require('vm');
const web = path.join(__dirname, '../web'), out = process.argv[2] || '/tmp/plates-out', only = process.argv[3];
for (const f of fs.readdirSync(web + '/fonts').filter(f => /latin/.test(f) && !/hand/.test(f))) GlobalFonts.registerFromPath(`${web}/fonts/${f}`, 'Aangan Sans');
for (const f of fs.readdirSync(web + '/fonts').filter(f => /nagari/.test(f) && !/hand/.test(f))) GlobalFonts.registerFromPath(`${web}/fonts/${f}`, 'Noto Sans Devanagari');
globalThis.OffscreenCanvas = class { constructor(w, h) { return createCanvas(w, h); } };
const doc = { createElement: () => createCanvas(10, 10), getElementById: () => null };
for (const f of ['press', 'parts', 'flora', 'bloom', 'plate-lesson', 'plate-steps', 'plate-tools', 'plate-yard', 'plate-app']) vm.runInThisContext(fs.readFileSync(`${web}/ink/${f}.js`, 'utf8'), { filename: f });
const P = globalThis.InkPress; P.bloom.sow({ slug: 'sakhiya', kind: 'Text to speech', ink: 'pink' }, 1);
const LANGS = ['en', 'ne'], both = n => LANGS.map(l => `${n}:${l}`);
// scene, width in dots, and whether it moves on the page
const list = [...both('lesson').map(s => [s, 1440, 1]), ...LANGS.map(l => [`lesson:${l}:tall`, 720, 1]), ['yard', 1440, 1], ['yard:tall', 720, 1], ['bloom:sakhiya', 300, 1],
  ...['capture', 'word', 't-eye'].flatMap(both).map(s => [s, 800, 1]), ...both('growing').map(s => [s, 800, 1]), ...['mic', 't-voice', 't-ear', 't-turn', 't-dict'].map(s => [s, 800, 1]),
  ...both('growing').map(s => [s, 320, 0]), ['t-dict', 320, 0], ['b-scan', 800, 0], ['b-scan', 420, 0], ...['b-file', 'b-link', 'b-write', 'c-water', 'c-place', 'c-parts'].flatMap(s => [[s, 480, 0], [s, 240, 0]])];
fs.mkdirSync(out, { recursive: true });
const small = (s, w) => w <= 420 && s !== 'bloom:sakhiya';
for (const [scene, width, moves] of list) for (const dark of [false, true]) {
  if (only && !scene.startsWith(only)) continue;
  const spec = P.scenes[scene], height = Math.round(width * spec.h / spec.w), c = createCanvas(10, 10); c.ownerDocument = doc; c.dataset = { plate: scene };
  if (moves) { const at = spec.still ?? 5.2, paint = P.createPainter(c, { scene, dark, width, height }); for (let i = 40; i >= 0; i--) paint(at - i * .05); }
  else { const p = P.renderStillPixels({ scene, dark, width, height }), g = createCanvas(p.W, p.H); c.width = p.W; c.height = p.H; const im = c.getContext('2d').createImageData(p.W, p.H); im.data.set(new Uint8ClampedArray(p.pixels.buffer)); c.getContext('2d').putImageData(im, 0, 0); }
  fs.writeFileSync(`${out}/${scene.replace(/:/g, '-')}${small(scene, width) ? '-s' : ''}-${dark ? 'dark' : 'light'}.png`, c.toBuffer('image/png'));
}
