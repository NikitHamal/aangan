// Sakhiya with a start time for every word. Runs in the browser's voice worker and in the native core.
globalThis.openVoice = async ({ config, session, frontend, lexicon, rules }) => {
  await SK.load(frontend);
  if (rules && SK.setLinguisticRules) {
    const parsed = typeof rules === 'string' ? await (await fetch(rules)).json() : rules;
    SK.setLinguisticRules(parsed);
  }
  if (lexicon) await SK.loadEnLexicon(lexicon);
  const tts = new SakhiyaWeb();
  let parts = [];
  tts.cfg = config; tts.bi = tts.laya = true; tts.variant = 'int8';
  tts.sess = {
    laya_gguf: {
      synthesizeChunk(options) {
        const out = session.synthesizeChunk(options);
        parts.push({ tokens: Array.from(options.tokens), durations: Array.from(out.durations), size: out.wav.length, lone: options.hidFrom >= 0 });
        return out;
      },
      masterAudio: (wav, options) => session.masterAudio(wav, options),
    },
  };
  const gap = config.symbols.indexOf('|');
  const spoken = word => /[\p{L}\p{N}]/u.test(word);

  // The engine puts a "|" between words. Where the count does not match the text, as with numbers, time is shared by length.
  function marks(text, total, rate) {
    const words = text.split(/\s+/).filter(Boolean), starts = [], pause = Math.round(75 * rate * config.sample_rate / 1000);
    let at = 0;
    if (!parts.some(p => p.lone)) for (const part of parts) {
      const frames = part.durations.reduce((a, b) => a + b, 0) || 1, unit = part.size / frames;
      let frame = 0, open = true;
      part.tokens.forEach((token, i) => {
        if (token === gap || i === 0) open = true;
        else if (open && token > 8) { starts.push(Math.round(at + frame * unit)); open = false; }
        frame += part.durations[i];
      });
      at += part.size + pause;
    }
    const voiced = words.filter(spoken);
    if (starts.length === voiced.length) {
      let n = 0, last = 0;
      return words.map(word => (spoken(word) ? last = starts[n++] : last));
    }
    const weights = words.map(word => [...word].length + 1), sum = weights.reduce((a, b) => a + b, 0) || 1;
    let passed = 0;
    return weights.map(w => { const start = Math.round(total * passed / sum); passed += w; return start; });
  }
  return {
    async say(text, { lang = 'ne', rate = 1 } = {}) {
      parts = [];
      const clean = text.replace(/[“”"«»‘’()[\]…*_~]/g, ' ').replace(/[–—]/g, ', ').replace(/\s+/g, ' ').trim();
      if (!spoken(clean)) return { wav: new Float32Array(0), rate: config.sample_rate, marks: [] };
      const { wav, sr } = await tts.say(clean, { lang, rate });
      return { wav, rate: sr, marks: marks(text, wav.length, 1) };
    },
  };
};
