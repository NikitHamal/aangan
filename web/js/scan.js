// Finds the sheet of paper in a camera picture and lays it flat.
const W = 240;

const makeCanvas = (w, h) => {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
};

/** The four corners of the page in a picture (0 to 1, clockwise from top left), or null when no page stands out. */
export function corners(source, sw, sh) {
  const w = W, h = Math.round(W * sh / sw), canvas = corners.canvas ??= makeCanvas(w, h);
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.drawImage(source, 0, 0, w, h);
  const d = c.getImageData(0, 0, w, h).data, n = w * h, light = new Uint8Array(n), bins = new Uint32Array(256);
  for (let i = 0; i < n; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; light[i] = Math.max(0, Math.min(255, .3 * r + .5 * g + .2 * b - .5 * (Math.max(r, g, b) - Math.min(r, g, b)))); bins[light[i]]++; }
  // Otsu: the brightness that best parts paper from table
  let sum = 0, below = 0, under = 0, best = -1, cut = 128;
  for (let i = 0; i < 256; i++) sum += i * bins[i];
  for (let i = 0; i < 256; i++) {
    below += bins[i]; if (!below || below === n) continue;
    under += i * bins[i];
    const apart = (sum - under) / (n - below) - under / below, v = below * (n - below) * apart * apart;
    if (v > best) { best = v; cut = i; }
  }
  // Close the gaps that letters make, then keep the largest bright area
  const mask = new Uint8Array(n), R = 3;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (light[y * w + x] > cut) for (let k = -R; k <= R; k++) { const a = x + k, b = y + k; if (a >= 0 && a < w) mask[y * w + a] = 1; if (b >= 0 && b < h) mask[b * w + x] = 1; }
  const seen = new Uint8Array(n);
  let area = null;
  for (let s = 0; s < n; s++) {
    if (!mask[s] || seen[s]) continue;
    const q = [s]; seen[s] = 1;
    for (let i = 0; i < q.length; i++) { const p = q[i], x = p % w; for (const o of [x && p - 1, x < w - 1 && p + 1, p - w, p + w]) if (o !== false && o >= 0 && o < n && mask[o] && !seen[o]) { seen[o] = 1; q.push(o); } }
    if (!area || q.length > area.length) area = q;
  }
  if (!area || area.length < n * .18) return null;
  const ends = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => { let low = 1e9, at = 0; for (const p of area) { const v = a * (p % w) + b * Math.floor(p / w); if (v < low) { low = v; at = p; } } return [at % w, Math.floor(at / w)]; });
  let size = 0;
  for (let i = 0; i < 4; i++) { const [a, b] = ends[i], [c2, d2] = ends[(i + 1) % 4]; size += a * d2 - c2 * b; }
  size = Math.abs(size) / 2;
  if (size < n * .18 || area.length < size * .82) return null;  // not a four-sided sheet
  return ends.map(([x, y]) => [Math.min(1, (x + .5) / w), Math.min(1, (y + .5) / h)]);
}

const solve = (from, to) => {  // the 8 numbers that carry four points onto four others
  const m = [];
  for (let i = 0; i < 4; i++) { const [x, y] = from[i], [u, v] = to[i]; m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); }
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const k = m[r][c] / m[c][c]; for (let j = c; j < 9; j++) m[r][j] -= k * m[c][j]; }
  }
  return m.map((r, i) => r[8] / r[i]);
};

/** A canvas with the page laid flat, at most `most` pixels on its long side. */
export function flatten(source, sw, sh, quad, most = 1700) {
  if (!quad) {
    const k = Math.min(1, most / Math.max(sw, sh));
    const canvas = makeCanvas(Math.round(sw * k), Math.round(sh * k));
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  const q = quad.map(([x, y]) => [x * sw, y * sh]), len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let w = Math.max(len(q[0], q[1]), len(q[3], q[2])), h = Math.max(len(q[0], q[3]), len(q[1], q[2]));
  const k = Math.min(1, most / Math.max(w, h));
  w = Math.round(w * k); h = Math.round(h * k);
  const [a, b, d, e, f, g, i, j] = solve([[0, 0], [w, 0], [w, h], [0, h]], q);
  const from = makeCanvas(sw, sh);
  const s = from.getContext('2d', { willReadFrequently: true }); s.drawImage(source, 0, 0, sw, sh);
  const S = s.getImageData(0, 0, sw, sh).data, out = new ImageData(w, h), O = out.data;
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    const z = i * x + j * y + 1, u = Math.max(0, Math.min(sw - 1.001, (a * x + b * y + d) / z)), v = Math.max(0, Math.min(sh - 1.001, (e * x + f * y + g) / z));
    const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, p = (y0 * sw + x0) * 4, r = p + sw * 4;
    for (let t = 0; t < 3; t++) O[o + t] = (S[p + t] * (1 - fx) + S[p + 4 + t] * fx) * (1 - fy) + (S[r + t] * (1 - fx) + S[r + 4 + t] * fx) * fy;
    O[o + 3] = 255;
  }
  const canvas = makeCanvas(w, h);
  canvas.getContext('2d', { willReadFrequently: true }).putImageData(out, 0, 0);
  return canvas;
}
export const jpeg = (canvas, quality = .82) =>
  canvas.convertToBlob ? canvas.convertToBlob({ type: 'image/jpeg', quality }) : new Promise(r => canvas.toBlob(r, 'image/jpeg', quality));

// A small grey picture of the page, to tell whether it is the one that was just taken
export function glance(page) {
  const tiny = glance.canvas ??= makeCanvas(24, 32), c = tiny.getContext('2d', { willReadFrequently: true });
  c.drawImage(page, 0, 0, 24, 32);
  const d = c.getImageData(0, 0, 24, 32).data, g = Float32Array.from({ length: 768 }, (_, i) => d[i * 4 + 1]), m = g.reduce((a, b) => a + b) / 768;
  return g.map(v => v - m);
}
export const differs = (a, b) => !a || !b || a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / 768 > 7;

/** Runs corner detection (when quad is undefined), optional duplicate check, perspective warp, and JPEG encoding. */
export async function processFrame(source, sw, sh, { quad, check = false, seen = null, wantGlance = false, most = 1700, quality = .82 } = {}) {
  const found = quad === undefined ? corners(source, sw, sh) : quad;
  if (check && !found) return { skipped: true };
  let next = null;
  if (found && (check || wantGlance)) {
    const sk = Math.min(1, 320 / Math.max(sw, sh)), lw = Math.round(sw * sk), lh = Math.round(sh * sk);
    const small = makeCanvas(lw, lh);
    small.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0, lw, lh);
    next = glance(flatten(small, lw, lh, found, 320));
    if (check && seen && !differs(next, seen)) return { skipped: true };
  }
  const flat = flatten(source, sw, sh, found, most);
  const picture = await jpeg(flat, quality);
  return { picture, w: flat.width, h: flat.height, seen: wantGlance ? next : null, skipped: false };
}

export const canWorker = () =>
  typeof Worker === 'function' &&
  typeof OffscreenCanvas === 'function' &&
  typeof OffscreenCanvas.prototype?.convertToBlob === 'function' &&
  typeof createImageBitmap === 'function';

let running = null, idle = null;
function openWorker() {
  clearTimeout(idle);
  if (running) return running;
  const worker = new Worker(new URL('./scan-worker.js', import.meta.url), { type: 'module' });
  const waiting = new Map();
  let last = 0;
  worker.onmessage = ({ data }) => {
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    if (!waiting.size) idle = setTimeout(closeWorker, 15000);
    if (job) data.error ? job.reject(new Error(data.error)) : job.resolve(data.result);
  };
  worker.onerror = e => {
    clearTimeout(idle);
    for (const job of waiting.values()) job.reject(new Error(e.message || 'scan worker stopped'));
    waiting.clear();
    running = null;
  };
  const ask = (message, move = []) => new Promise((resolve, reject) => {
    clearTimeout(idle);
    waiting.set(++last, { resolve, reject });
    worker.postMessage({ ...message, id: last }, move);
  });
  return (running = { worker, waiting, ask });
}

export function closeWorker() {
  clearTimeout(idle);
  if (!running) return;
  const { worker, waiting } = running;
  running = null;
  worker.terminate();
  for (const job of waiting.values()) job.resolve({ skipped: true });
  waiting.clear();
}

const dims = s => [s.videoWidth || s.naturalWidth || s.width, s.videoHeight || s.naturalHeight || s.height];

/** Offloads page flattening and JPEG encoding to a Web Worker when supported, or falls back to the 2D canvas path. */
export async function capture(source, opts = {}) {
  if (canWorker()) {
    const owned = !(typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap);
    const bitmap = owned ? await createImageBitmap(source) : source;
    try {
      return await openWorker().ask({ bitmap, ...opts }, [bitmap]);
    } catch (e) {
      try { bitmap.close(); } catch {}
      throw e;
    }
  }
  try {
    const [sw, sh] = dims(source);
    return await processFrame(source, sw, sh, opts);
  } finally {
    if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) source.close();
  }
}
