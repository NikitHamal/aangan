// TransliterationLM in the browser: Roman letters in, Devanagari out.
import { GgufSeq2Seq } from '../../engine/tlm/js/gguf-session.js';
import { openKeys } from '../../engine/shared/keys.js';
let keys;
self.onmessage = async ({ data: { id, open, text, word } }) => {
  try {
    if (open) {
      const files = { 'lex_hi.tsv': '' };
      for (const name in open) if (!name.endsWith('.gguf')) files[name] = new TextDecoder().decode(open[name]);
      keys = await openKeys({ files, model: (vocab, cfg) => GgufSeq2Seq.create(new Uint8Array(open['model.q8_0.gguf']), vocab, cfg) });
      return self.postMessage({ id });
    }
    self.postMessage({ id, result: word !== undefined ? await keys.choices(word) : await keys.convert(text) });
  } catch (e) { self.postMessage({ id, error: String((e && e.message) || e) }); }
};
