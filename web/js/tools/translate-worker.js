// IndicTrans2 (200M, 8 bit) in the browser: a sentence in, its translation out. The words of other languages were taken out of the model.
import * as ort from '../../engine/onnx/ort.wasm.min.mjs';
let encoder, cross, next, rank, ids, target, tags;
const cores = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));

// Byte-pair splitting: the two neighbours that rank best are joined first
function split(text) {
  const out = [];
  for (const word of text.split(' ')) {
    const c = [...('▁' + word)];
    for (;;) {
      let best = Infinity, at = -1;
      for (let i = 0; i + 1 < c.length; i++) { const r = rank.get(c[i] + c[i + 1]); if (r < best) { best = r; at = i; } }
      if (at < 0) break;
      c.splice(at, 2, c[at] + c[at + 1]);
    }
    for (const p of c) out.push(rank.has(p) ? ids[rank.get(p)] : 3);
  }
  return out;
}
const longs = (a, dims) => new ort.Tensor('int64', BigInt64Array.from(a, BigInt), dims);

async function translate(text) {
  const clean = text.replace(/([।,.?!;:()"'’‘“”])/g, ' $1 ').replace(/\s+/g, ' ').trim(), input = [...tags, ...split(clean).slice(0, 200), 2], n = input.length;
  const mask = longs(input.map(() => 1), [1, n]);
  const hidden = (await encoder.run({ input_ids: longs(input, [1, n]), attention_mask: mask })).last_hidden_state;
  const past = {}, fixed = await cross.run({ encoder_hidden_states: hidden });
  for (const k in fixed) past[k.replace('present', 'past_key_values')] = fixed[k];
  for (const k of next.inputNames) if (k.includes('.decoder.')) past[k] = new ort.Tensor('float32', new Float32Array(0), [1, 8, 0, 64]);
  const out = [], most = Math.min(220, n * 3 + 12);
  for (let token = 2; out.length < most;) {
    const r = await next.run({ input_ids: longs([token], [1, 1]), encoder_attention_mask: mask, ...past }), row = r.logits.data;
    token = 0;
    for (let i = 1; i < row.length; i++) if (row[i] > row[token]) token = i;
    if (token === 2) break;
    out.push(token);
    for (const k in r) if (k.includes('.decoder.')) past[k.replace('present', 'past_key_values')] = r[k];
  }
  return out.map(i => target[i]).join('').replace(/▁/g, ' ').trim().replace(/ ([.,?!।;:)’'])/g, '$1').replace(/\( /g, '(');
}

self.onmessage = async ({ data: { id, open, text } }) => {
  try {
    if (!open) return self.postMessage({ id, result: await translate(text) });
    ort.env.wasm.numThreads = self.crossOriginIsolated ? cores : 1;
    ort.env.wasm.wasmPaths = new URL('../../engine/onnx/', import.meta.url).href;
    ort.env.wasm.wasmBinary = open['ort-wasm-simd-threaded.wasm'];
    const pieces = JSON.parse(new TextDecoder().decode(open['pieces.json'])), data = new Uint8Array(open['weights.bin']);
    rank = new Map(pieces.source.ranked.map((p, i) => [p, i])); ids = pieces.source.ids; target = pieces.target; tags = pieces.tags;
    const make = name => ort.InferenceSession.create(new Uint8Array(open[name]), { executionProviders: ['wasm'], externalData: [{ path: 'weights.bin', data }] });
    encoder = await make('encoder.onnx'); cross = await make('cross.onnx'); next = await make('next.onnx');
    self.postMessage({ id });
  } catch (e) { self.postMessage({ id, error: String((e && e.message) || e) }); }
};
