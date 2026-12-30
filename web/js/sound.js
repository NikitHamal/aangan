// Playing and recording. One sound at a time, and the microphone is only open while a button says so.
let audio, playing;
const context = () => (audio ??= new (self.AudioContext || self.webkitAudioContext)());
/** Unlocks the audio context synchronously inside a user gesture so playback works after async downloads. */
export function unlock() { try { const c = context(); if (c.state === 'suspended') c.resume().catch(() => {}); } catch { /* ignore */ } }
export function stop() { if (playing) { const p = playing; playing = null; try { p.source.stop(); } catch { /* already over */ } p.done(false); } }

async function start(buffer, onTime) {
  stop();
  const c = context();
  if (c.state === 'suspended') await Promise.race([c.resume().catch(() => {}), new Promise(r => setTimeout(r, 800))]);
  return new Promise(resolve => {
    const source = c.createBufferSource(), from = c.currentTime + .03;
    source.buffer = buffer; source.connect(c.destination);
    const me = (playing = { source, done: resolve });
    source.onended = () => { if (playing === me) { playing = null; resolve(true); } };
    source.start(from);
    const tick = () => { if (playing === me) { onTime?.(Math.max(0, c.currentTime - from)); requestAnimationFrame(tick); } };
    tick();
  });
}
/** Plays Sakhiya's samples. Calls onWord with the index of the word being said. */
export function playSpeech({ wav, rate, marks }, onWord) {
  if (!wav.length) return Promise.resolve(true);
  const buffer = context().createBuffer(1, wav.length, rate);
  buffer.copyToChannel(wav, 0);
  let last = -1;
  return start(buffer, time => {
    let w = -1;
    while (w + 1 < marks.length && marks[w + 1] <= time * rate) w++;
    if (w !== last) onWord?.(last = w);
  });
}
export const playFile = async bytes => start(await new Promise((ok, no) => context().decodeAudioData(bytes.slice(0), ok, no)));
/** Plays 16-bit mono PCM samples (such as a 24 kHz voice preview) without requesting microphone access. */
export function playPcm(samples, rate = 24000) {
  if (!samples.length) return Promise.resolve(true);
  const buffer = context().createBuffer(1, samples.length, rate), d = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) d[i] = samples[i] / 32768;
  return start(buffer);
}

/** Hears when somebody has finished: true after a pause that follows speech. Given how loud each moment is and how long. */
export function ending() {
  let spoke = 0, quiet = 0, floor = .006;
  return (loud, step) => {
    floor = Math.min(floor * 1.02, Math.max(.0015, loud));
    if (loud > Math.max(.005, floor * 2.5)) { spoke += step; quiet = 0; } else quiet += step;
    return (spoke > .45 && quiet > 1.4) || (spoke < .2 && quiet > 12);
  };
}
/** Records 16 kHz mono. stop() gives the samples. onLevel gets 0 to 1; onQuiet is called after a pause that follows speech. */
export async function record({ onLevel = () => {}, onQuiet, most = 60 } = {}) {
  stop();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  }
  const c = context();
  if (c.state === 'suspended') await Promise.race([c.resume().catch(() => {}), new Promise(r => setTimeout(r, 800))]);
  const source = c.createMediaStreamSource(stream), node = c.createScriptProcessor(4096, 1, 1), mute = c.createGain(), parts = [];
  mute.gain.value = 0;
  const ended = ending();
  let size = 0, over = false;
  node.onaudioprocess = e => {
    if (over) return;
    const data = e.inputBuffer.getChannelData(0).slice();
    parts.push(data); size += data.length;
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const loud = Math.sqrt(sum / data.length), done = ended(loud, data.length / c.sampleRate);
    onLevel(Math.min(1, loud * 6));
    if ((onQuiet && done) || size / c.sampleRate > most) { over = true; onQuiet?.(); }
  };
  source.connect(node); node.connect(mute); mute.connect(c.destination);
  return {
    stop() {
      over = true;
      node.disconnect(); mute.disconnect(); source.disconnect();
      stream.getTracks().forEach(t => t.stop());
      const whole = new Float32Array(size);
      let at = 0;
      for (const p of parts) { whole.set(p, at); at += p.length; }
      return resample(whole, c.sampleRate, 16000);
    },
  };
}
function resample(x, from, to) {
  if (from === to) return x;
  const step = from / to, out = new Float32Array(Math.floor(x.length / step));
  for (let i = 0; i < out.length; i++) {  // average over the step, so that high sounds do not fold back
    const a = i * step, b = Math.min(x.length, a + step);
    let sum = 0;
    for (let j = Math.floor(a); j < b; j++) sum += x[j] * (Math.min(b, j + 1) - Math.max(a, j));
    out[i] = sum / (b - a);
  }
  return out;
}
export function toWav(samples, rate = 16000) {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2)), word = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  word(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, samples.length * 2, true);
  let peak = .05;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.round(samples[i] / peak * 29000), true);  // even loudness across speakers
  return new Uint8Array(v.buffer);
}
