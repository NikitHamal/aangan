// Roman letters to Devanagari with TransliterationLM. `model` has encode, score and beam from the native or wasm engine.
import { Transliterator } from './tlm.js';

export async function openKeys({ files, model, words }) {
  const loader = async name => files[name.split('/').pop()] ?? '';
  const config = JSON.parse(files['config.json']);
  // The context model and the subword language model are left out: they cost 9 MB and matter for long prose, not for a line in a book.
  files['config.json'] = JSON.stringify({ ...config, ctx: false, lm_file: null, ensemble: [], subword_ctx: null });
  const engine = await Transliterator.create({ gguf: { GgufSeq2Seq: { create: async (_, vocab, cfg) => model(vocab, cfg) } }, loader, useCtx: false, chatKeep: false });
  if (words) engine.lex.ne = words;
  return {
    convert: text => engine.transliterate(text, { lang: 'ne' }),
    choices: word => engine.candidates(word, { lang: 'ne', n: 5 }),
  };
}
