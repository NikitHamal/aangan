// Glyph OCR in the browser. The same page work as core/src/eye.cpp, over the WebAssembly engine.
import createGlyph from '../../engine/glyph/glyph_wasm.js';
let wasm, finder, reader, letters, stretch, widest, high, classes, page;

const load = (bytes, make) => {
  const p = wasm._glyph_alloc(bytes.byteLength);
  wasm.HEAPU8.set(new Uint8Array(bytes), p);
  const handle = make(p, bytes.byteLength);
  wasm._glyph_free(p);
  if (!handle) throw new Error('The page reader files are damaged');
  return handle;
};
const withInput = (input, run) => {
  const p = wasm._glyph_alloc(input.length * 4);
  if (!p) throw new Error('Not enough memory');
  try { wasm.HEAPF32.set(input, p >> 2); return run(p); } finally { wasm._glyph_free(p); }
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function mean(a, w, h, r) {
  const W = w + 1, sum = new Float64Array(W * (h + 1)), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) { row += a[y * w + x]; sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row; }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      out[y * w + x] = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

function flatten(rgba, w, h) {
  const n = w * h, gray = new Float32Array(n), r = Math.max(12, Math.round(Math.max(w, h) / 40));
  for (let i = 0; i < n; i++) gray[i] = .299 * rgba[i * 4] + .587 * rgba[i * 4 + 1] + .114 * rgba[i * 4 + 2];
  const up = mean(gray, w, h, r);
  for (let i = 0; i < n; i++) up[i] = Math.max(gray[i], up[i]);
  const paper = mean(up, w, h, r);
  for (let i = 0; i < n; i++) gray[i] = clamp(gray[i] / Math.max(20, paper[i]) * 250, 0, 255);
  return gray;
}

function crop(src, sw, sh, b, W, H) {
  const out = new Float32Array(W * H), sx = b.w / W, sy = b.h / H, row = new Float64Array(W);
  for (let v = 0; v < H; v++) {
    row.fill(0);
    const ya = b.y + v * sy, yb = ya + sy;
    for (let iy = Math.floor(ya); iy < Math.max(Math.floor(ya) + 1, Math.ceil(yb)); iy++) {
      const wy = Math.min(yb, iy + 1) - Math.max(ya, iy);
      if (wy <= 0) continue;
      const inside = iy >= 0 && iy < sh;
      for (let u = 0; u < W; u++) {
        const xa = b.x + u * sx, xb = xa + sx;
        let sum = 0;
        for (let ix = Math.floor(xa); ix < Math.max(Math.floor(xa) + 1, Math.ceil(xb)); ix++) {
          const wx = Math.min(xb, ix + 1) - Math.max(xa, ix);
          if (wx > 0) sum += wx * (inside && ix >= 0 && ix < sw ? src[iy * sw + ix] : 250);
        }
        row[u] += sum * wy;
      }
    }
    for (let u = 0; u < W; u++) out[v * W + u] = row[u] / (sx * sy * 255);
  }
  return out;
}

function boxes(map, mh, mw, w, h) {
  const seen = new Uint8Array(map.length), sx = mw / w, sy = mh / h;
  let out = [];
  for (let start = 0; start < map.length; start++) {
    if (seen[start] || map[start] <= .3) continue;
    const queue = [start];
    seen[start] = 1;
    let x0 = mw, y0 = mh, x1 = 0, y1 = 0, total = 0;
    for (let q = 0; q < queue.length; q++) {
      const p = queue[q], y = Math.floor(p / mw), x = p % mw;
      total += map[p];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let yy = Math.max(0, y - 1); yy <= Math.min(mh - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(mw - 1, x + 1); xx++) {
        const n = yy * mw + xx;
        if (!seen[n] && map[n] > .3) { seen[n] = 1; queue.push(n); }
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, area = queue.length;
    if (bw < 3 || bh < 3 || area < 12 || total / area < .55) continue;
    const grow = area * 1.6 / (2 * (bw + bh));
    const ax = Math.max(0, Math.floor((x0 - grow) / sx)), ay = Math.max(0, Math.floor((y0 - grow) / sy));
    const bx = Math.min(w, Math.ceil((x0 + bw + grow) / sx)), by = Math.min(h, Math.ceil((y0 + bh + grow) / sy));
    if (bx - ax >= 6 && by - ay >= 6) out.push({ x: ax, y: ay, w: bx - ax, h: by - ay });
  }
  // Pieces of one line are joined, then lines are read from top to bottom and left to right
  for (let changed = true; changed;) {
    changed = false;
    out.sort((a, b) => a.y - b.y || a.x - b.x);
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length;) {
      const p = out[i], q = out[j];
      if (q.y >= p.y + p.h) break;
      const low = Math.min(p.h, q.h), tall = Math.max(p.h, q.h);
      const over = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y), gap = Math.max(p.x, q.x) - Math.min(p.x + p.w, q.x + q.w);
      if (low > .55 * tall && over > .6 * low && gap < .9 * tall) {
        const right = Math.max(p.x + p.w, q.x + q.w), bottom = Math.max(p.y + p.h, q.y + q.h);
        p.x = Math.min(p.x, q.x); p.y = Math.min(p.y, q.y); p.w = right - p.x; p.h = bottom - p.y;
        out.splice(j, 1); changed = true; j = i + 1;
      } else j++;
    }
  }
  const middle = b => b.y + b.h / 2;
  out.sort((a, b) => middle(a) - middle(b));
  const lines = [];
  for (let i = 0; i < out.length;) {
    let j = i + 1;
    while (j < out.length && Math.abs(middle(out[j]) - middle(out[i])) < .5 * out[j].h) j++;
    lines.push(...out.slice(i, j).sort((a, b) => a.x - b.x));
    i = j;
  }
  return lines;
}

const matra = c => c >= '\u093E' && c <= '\u094D', sign = c => c >= '\u0901' && c <= '\u0903', vowel = c => c >= '\u0904' && c <= '\u0914';
function decode(d, at, steps) {
  let text = '', last = ' ', before = 0, sure = 0, count = 0, total = 0;
  for (let t = 0; t < steps; t++) {
    const o = at + t * classes;
    let top = -Infinity, z = 0, best = 0, value = -Infinity;
    for (let k = 0; k < classes; k++) if (d[o + k] > top) top = d[o + k];
    for (let k = 0; k < classes; k++) z += Math.exp(d[o + k] - top);
    for (let k = 0; k < classes; k++) {
      if (d[o + k] <= value) continue;
      if (k && k !== before) { const c = letters[k - 1]; if ((matra(c) && (last === ' ' || matra(last) || vowel(last))) || (sign(c) && last === ' ')) continue; }
      value = d[o + k]; best = k;
    }
    const lp = value - top - Math.log(z);
    total += lp;
    if (best && best !== before) { last = letters[best - 1]; text += last; sure += Math.exp(lp); count++; }
    before = best;
  }
  return { text: text.trim(), sure: count ? sure / count : 0, score: total / Math.max(1, steps) };
}

function readBox(page, w, h, b) {
  const once = c => {
    const width = clamp(Math.round(c.w * high / Math.max(1, c.h) * stretch), 16, widest);
    const steps = withInput(crop(page, w, h, c, width, high), p => wasm._glyph_core_forward(reader, p, width));
    if (steps < 0) throw new Error('Reading failed');
    return decode(wasm.HEAPF32, wasm._glyph_core_out_ptr(reader) >> 2, steps);
  };
  let r = once(b);
  if (r.sure < .94) {
    const again = once({ x: b.x - b.h * .5, y: b.y - b.h * .25, w: b.w + b.h, h: b.h * 1.5 });
    if (again.text && (!r.text || again.score > r.score)) r = again;
  }
  return r;
}

function cut(page, w, h, b) {
  const most = Math.floor(b.h * widest / (high * stretch)), out = [];
  let left = Math.max(0, b.x);
  const end = Math.min(w, b.x + b.w), top = Math.max(0, b.y), bottom = Math.min(h, b.y + b.h);
  while (most >= 20 && end - left > most && out.length < 20) {
    let gap = -1, at = -1;
    for (let x = left + (most >> 1); x < Math.min(end, left + most); x++) {
      let ink = false;
      for (let y = top; y < bottom && !ink; y++) ink = page[y * w + x] < 180;
      if (ink) gap = -1;
      else { if (gap < 0) gap = x; if (x - gap >= Math.max(2, b.h * .08)) at = (gap + x) >> 1; }
    }
    if (at <= left) break;
    out.push({ x: left, y: b.y, w: at - left, h: b.h });
    left = at;
  }
  out.push({ x: left, y: b.y, w: end - left, h: b.h });
  return out;
}

/** Where the lines are, in reading order. */
function find(rgba, w, h) {
  let s = 1;
  if (Math.max(h, w) > 1280) s = 1280 / Math.max(h, w); else if (Math.min(h, w) < 640) s = Math.min(640 / Math.min(h, w), 1280 / Math.max(h, w));
  const mh = Math.max(32, Math.round(h * s / 32) * 32), mw = Math.max(32, Math.round(w * s / 32) * 32), n = mh * mw, input = new Float32Array(3 * n);
  const M = [.485, .456, .406], S = [.229, .224, .225];
  for (let y = 0; y < mh; y++) {
    const fy = clamp((y + .5) * h / mh - .5, 0, h - 1), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < mw; x++) {
      const fx = clamp((x + .5) * w / mw - .5, 0, w - 1), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), wx = fx - x0;
      for (let c = 0; c < 3; c++) {
        const v = (rgba[(y0 * w + x0) * 4 + c] * (1 - wx) + rgba[(y0 * w + x1) * 4 + c] * wx) * (1 - wy) + (rgba[(y1 * w + x0) * 4 + c] * (1 - wx) + rgba[(y1 * w + x1) * 4 + c] * wx) * wy;
        input[c * n + y * mw + x] = (v / 255 - M[c]) / S[c];
      }
    }
  }
  if (withInput(input, p => wasm._glyph_det_forward(finder, p, mh, mw)) !== n) throw new Error('Finding the text failed');
  const at = wasm._glyph_det_out_ptr(finder) >> 2;
  return boxes(wasm.HEAPF32.slice(at, at + n), mh, mw, w, h);
}
function line(b) {
  const { data, w, h } = page, parts = cut(data, w, h, b).map(part => readBox(data, w, h, part)).filter(r => r.text);
  return parts.length ? { t: parts.map(p => p.text).join(' '), c: parts.reduce((a, p) => a + p.sure, 0) / parts.length, b: [b.x, b.y, b.w, b.h] } : null;
}

self.onmessage = async ({ data: { id, open, rgba, w, h, look, box } }) => {
  try {
    if (open) {
      const set = await (await fetch(new URL('../../engine/shared/charset.json', import.meta.url))).json();
      letters = [...set.chars]; stretch = set.geometry.wstretch; widest = set.geometry.wmax;
      wasm = await createGlyph({ locateFile: f => new URL('../../engine/glyph/' + f, import.meta.url).href });
      finder = load(open['det.f16.gguf'], (p, n) => wasm._glyph_det_load(p, n));
      reader = load(open['glyph-core.q8_0.gguf'], (p, n) => wasm._glyph_core_load(p, n));
      high = wasm._glyph_core_height(reader); classes = wasm._glyph_core_num_classes(reader);
      return self.postMessage({ id });
    }
    if (box) return self.postMessage({ id, result: line(box) });
    // Every worker gets the page; one of them looks for the lines, then all of them read
    const pixels = new Uint8ClampedArray(rgba);
    page = { data: flatten(pixels, w, h), w, h };
    self.postMessage({ id, result: look ? find(pixels, w, h) : null });
  } catch (e) { self.postMessage({ id, error: String((e && e.message) || e) }); }
};
