// The sound of a call: the microphone as 16 kHz pieces, and the teacher's voice, 24 kHz, as it arrives.
const bytes = b64 => { const s = atob(b64), out = new Uint8Array(s.length & ~1); for (let i = 0; i < out.length; i++) out[i] = s.charCodeAt(i); return new Int16Array(out.buffer); };
export const base64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };

/** Opens the microphone, or throws. onPiece gets base64 PCM; onSounding says when the voice starts and stops. */
export async function openSound({ onPiece, onSounding }) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const c = new AudioContext();
  try {
    await c.resume();
    await c.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url));
  } catch (e) { stream.getTracks().forEach(t => t.stop()); c.close(); throw e; }
  const source = c.createMediaStreamSource(stream), node = new AudioWorkletNode(c, 'mic-capture', { numberOfInputs: 1, numberOfOutputs: 0 }), voice = c.createAnalyser(), wave = new Uint8Array(voice.fftSize = 512);
  voice.connect(c.destination);
  let mic = 0, next = 0, playing = new Set(), sounding = false, timer = 0, muted = false;
  const step = c.sampleRate / 16000;
  let rest = new Float32Array(0), at = 0;
  node.port.onmessage = ({ data: x }) => {
    let top = 0; for (let i = 0; i < x.length; i += 4) top = Math.max(top, Math.abs(x[i]));
    mic = muted ? 0 : Math.min(1, top * 2.6);
    if (muted) { rest = new Float32Array(0); at = 0; return; }
    // Averaged down to 16 kHz; what does not fill a sample waits for the next piece
    const all = new Float32Array(rest.length + x.length); all.set(rest); all.set(x, rest.length);
    const out = new Int16Array(Math.max(0, Math.floor((all.length - at) / step)));
    for (let i = 0; i < out.length; i++, at += step) { let sum = 0, n = 0; for (let j = Math.floor(at); j < at + step && j < all.length; j++) { sum += all[j]; n++; } out[i] = Math.max(-1, Math.min(1, sum / n)) * 32767; }
    const used = Math.min(all.length, Math.floor(at)); rest = all.slice(used); at -= used;
    onPiece(base64(new Uint8Array(out.buffer)));
  };
  source.connect(node);
  const quiet = () => { clearTimeout(timer); timer = setTimeout(() => { if (!playing.size && sounding) { sounding = false; onSounding(false); } }, 180); };
  return {
    play(b64) {
      const x = bytes(b64); if (!x.length) return;
      const b = c.createBuffer(1, x.length, 24000), d = b.getChannelData(0); for (let i = 0; i < x.length; i++) d[i] = x[i] / 32768;
      const s = c.createBufferSource(); s.buffer = b; s.connect(voice);
      next = Math.max(next, c.currentTime + (playing.size ? 0 : .06)); s.start(next); next += b.duration;
      playing.add(s); s.onended = () => { playing.delete(s); if (!playing.size) quiet(); };
      if (!sounding) { sounding = true; onSounding(true); }
    },
    hush() { for (const s of playing) { s.onended = null; try { s.stop(); } catch { /* not started */ } } playing.clear(); next = 0; if (sounding) { sounding = false; onSounding(false); } },
    mute(on) { muted = on; stream.getAudioTracks().forEach(t => { t.enabled = !on; }); if (on) mic = 0; },
    /** How loud the reader and the teacher are now, and how bright the teacher's sound is, 0 to 1. */
    level() {
      voice.getByteTimeDomainData(wave);
      let sum = 0, cross = 0; for (let i = 1; i < wave.length; i++) { const v = wave[i] - 128; sum += v * v; if ((v >= 0) !== (wave[i - 1] >= 128)) cross++; }
      return { mic, voice: Math.min(1, Math.sqrt(sum / wave.length) / 26), bright: Math.min(1, cross / 60) };
    },
    close() { node.port.onmessage = null; node.port.postMessage('stop'); node.port.close(); node.disconnect(); source.disconnect(); this.hush(); clearTimeout(timer); stream.getTracks().forEach(t => t.stop()); c.close(); },
  };
}

/** A camera for the call: a picture a second. */
export async function openCamera(onFrame, facing = 'environment') {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 } } }), video = document.createElement('video');
  Object.assign(video, { srcObject: stream, muted: true, playsInline: true }); await video.play();
  const timer = setInterval(() => shrink(video, video.videoWidth, video.videoHeight).then(onFrame), 1000);
  return { video, facing, close() { clearInterval(timer); stream.getTracks().forEach(t => t.stop()); video.remove(); } };
}
/** A picture as base64 JPEG, small enough to send. */
export async function shrink(source, w, h, most = 768) {
  const k = Math.min(1, most / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .76).split(',')[1];
}
