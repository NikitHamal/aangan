// Shrota in the browser: 16 kHz sound in, how surely each expected word was heard out.
import { createShrotaConformerSession } from '../../engine/shrota/js/gguf_session.js';
import { logMel } from '../../engine/shrota/js/features.js';
import '../../engine/shared/ear.js';
const read = async name => (await fetch(new URL('../../engine/shared/' + name, import.meta.url))).json();
let model, cmvn, pieces;
self.onmessage = async ({ data: { id, open, wave, expected } }) => {
  try {
    if (open) {
      cmvn = await read('cmvn.json');
      pieces = (await read('tokenizer.json')).pieces;
      model = await createShrotaConformerSession(new Uint8Array(open['model.q8_0.gguf']));
      return self.postMessage({ id });
    }
    const { data, frames } = logMel(wave.subarray(0, 22 * 16000), cmvn), size = pieces.length;
    let rows = new Float32Array(size).fill(-20), steps = 1;
    rows[0] = 0;
    if (frames >= 16) { const out = model.runOffline(data, frames); rows = out.lp; steps = out.T; }
    self.postMessage({ id, result: followReading({ rows, steps, size, pieces, expected }) });
  } catch (e) { self.postMessage({ id, error: String((e && e.message) || e) }); }
};
