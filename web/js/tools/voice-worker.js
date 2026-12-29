// Sakhiya in the browser. A classic worker, because the text rules are plain scripts.
const base = new URL('../../engine/', self.location.href).href;
self.window = self;
self.SAKHIYA_BASE = base + 'sakhiya/';
importScripts(...['sakhiya/gguf_session.js', 'sakhiya/g2p.js', 'sakhiya/voca_frontend.js', 'sakhiya/prosody.js', 'sakhiya/mixed.js', 'sakhiya/tts.js', 'shared/voice.js'].map(f => base + f));
let voice = null;
const url = bytes => URL.createObjectURL(new Blob([bytes]));
self.onmessage = async ({ data: { id, open, text, lang, rate } }) => {
  try {
    if (open) {
      const config = await (await fetch(base + 'shared/voice.json')).json();
      const session = await self.SakhiyaGGUF.createLayaSession(new Uint8Array(open['model.q8_0.gguf']));
      voice = await openVoice({ config, session, frontend: url(open['frontend.json']), lexicon: url(open['en_lexicon.bin']) });
      return self.postMessage({ id });
    }
    const { wav, rate: hz, marks } = await voice.say(text, { lang, rate });
    self.postMessage({ id, result: { wav, rate: hz, marks: Array.from(marks) } }, [wav.buffer]);
  } catch (e) { self.postMessage({ id, error: String((e && e.message) || e) }); }
};
