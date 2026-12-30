// Habre in the web app: the key, the conversation, the call and the written answers. All of it lives here and not in a
// screen, so a call goes on while the reader looks around. core/js/teacher.js decides what is said and when.
import { count, failure, frame, LIVE, makeAnswer, makeCall, makeSample, MODELS, SOCKET, sound, VOICES } from '../engine/shared/teacher.js';
import { makeBoard, photo } from './board.js';
import { openCamera, openSound } from './call-sound.js';
import { act, app, now } from './hands.js';
import * as found from './found.js';
import { ending, playPcm, record, stop as silent } from './sound.js';
import { kept } from './net.js';
import { say } from './ui.js';
import { state, t } from './state.js';

const parse = b => (b ? JSON.parse(new TextDecoder().decode(b)) : null);
let key = '', used = null, saving = 0;
/** The conversation: { who: 'me' | 'teacher', text, photo?, used?, board?, spoken? }. */
export let thread = [];
let past = [], here = 1;  // the chats before this one, newest first: { id, thread }, and the number of this one
const MOST = 30;
export { LIVE, MODELS, VOICES };

const watchers = new Set();
export const watch = f => { watchers.add(f); return () => watchers.delete(f); };
let soon = 0;
export const tell = () => { soon ||= setTimeout(() => { soon = 0; watchers.forEach(f => f()); }, 40); };

const alive = list => list.map(m => (m.board ? { ...m, board: makeBoard(m.board) } : m));
export async function load() {
  const [k, u, th, old] = (await kept.getMany(['teacher/key.json', 'teacher/used.json', 'teacher/thread.json', 'teacher/chats.json']).catch(() => [null, null, null, null])).map(parse);
  key = k?.key || ''; used = u; thread = alive(th || []); past = old || []; here = Math.max(0, ...past.map(c => c.id)) + 1;
}
const keep = () => { clearTimeout(saving); saving = setTimeout(() => kept.put('teacher/thread.json', JSON.stringify(thread.slice(-120))), 400); };
export const ready = () => !!key;
export const usage = () => (used = count(used, Date.now()));
const spend = add => { used = count(used, Date.now(), add); kept.put('teacher/used.json', JSON.stringify(used)); tell(); };
export async function forget() { stopPreview(); hangUp(); answer?.stop(); key = ''; sampleCache.clear(); await kept.remove('teacher/key.json'); }
/** Takes this chat away for good. */
export async function clear() { answer?.stop(); clearTimeout(saving); thread = []; await kept.put('teacher/thread.json', '[]'); tell(); }

// Every chat has its own thread. The open one is kept in thread.json, those before it in chats.json.
export const titleOf = list => (list.find(m => m.who === 'me' && m.text) || list.find(m => m.text))?.text.replace(/\*\*/g, '').slice(0, 120) || t('teacher.name');
const about = (id, list) => ({ id, title: titleOf(list), last: list.findLast?.(m => m.who === 'teacher' && m.text)?.text.replace(/\*\*/g, '').replace(/\s+/g, ' ').slice(0, 160) || '', spoken: !!list[0]?.spoken });
/** All chats, the open one first. */
export const chats = () => [...(thread.length ? [about(here, thread)] : []), ...past.map(c => about(c.id, c.thread))];
async function swap(next, id) {
  answer?.stop(); clearTimeout(saving);
  if (thread.length) past.unshift({ id: here, thread: JSON.parse(JSON.stringify(thread.slice(-120))) });
  past = past.filter(c => c.id !== id).slice(0, MOST);
  thread = alive(next); here = id;
  await kept.put('teacher/chats.json', JSON.stringify(past)); await kept.put('teacher/thread.json', JSON.stringify(next));
  tell();
}
/** Starts an empty chat. The one before it stays in the list. While a call goes on, its own chat stays open. */
export async function fresh() { if (!call && thread.length) await swap([], Math.max(here, ...past.map(c => c.id)) + 1); }
export async function openChat(id) { const c = past.find(x => x.id === id); if (!call && c) await swap(c.thread, id); }

/** Takes one chat of the list away for good. */
export async function dropChat(id) { if (id === here) return clear(); past = past.filter(c => c.id !== id); await kept.put('teacher/chats.json', JSON.stringify(past)); tell(); }

/** Asks Google whether the key works and keeps it if it does. Returns '' or what went wrong. */
export async function saveKey(typed) {
  const k = typed.replace(/[^\x21-\x7e]/g, '');
  if (k.length < 20) return 'key';
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': k }, referrerPolicy: 'no-referrer' });
    if (!r.ok) return failure({ http: r.status, message: await r.text() }).kind.replace('refused', 'key');
  } catch { return 'net'; }
  key = k; await kept.put('teacher/key.json', JSON.stringify({ key })); tell();
  return '';
}

// Receive-only voice preview with session-level in-memory cache
const sampleCache = new Map();
const decodePcm = b64 => { const s = atob(b64), out = new Uint8Array(s.length & ~1); for (let i = 0; i < out.length; i++) out[i] = s.charCodeAt(i); return new Int16Array(out.buffer); };
export const preview = { status: 'idle', voice: '', error: '' };
let previewJob = null;

export function stopPreview() {
  const job = previewJob;
  previewJob = null;
  if (job) {
    job.cancelled = true;
    clearTimeout(job.timer);
    if (job.ws) { job.ws.onopen = job.ws.onmessage = job.ws.onclose = job.ws.onerror = null; try { job.ws.close(1000); } catch { /* closing */ } }
    if (job.playing) silent();
  }
  if (preview.status !== 'idle' || preview.voice) { preview.status = 'idle'; preview.voice = ''; tell(); }
}
export function clearPreviewError() { if (preview.error) { preview.error = ''; tell(); } }

export async function previewVoice(voice = state.voice) {
  if (preview.status !== 'idle' && preview.voice === voice) { stopPreview(); return; }
  stopPreview();
  if (!key) { preview.error = 'key'; tell(); return; }
  const cacheKey = `${voice}:${state.app}`;
  const playCached = async (job, pcm) => {
    if (previewJob !== job || job.cancelled) return;
    job.playing = true; preview.status = 'playing'; preview.voice = voice; preview.error = ''; tell();
    try { await playPcm(pcm, 24000); } catch { if (previewJob === job && !job.cancelled) preview.error = 'empty'; }
    if (previewJob === job) { previewJob = null; preview.status = 'idle'; preview.voice = ''; tell(); }
  };
  const cached = sampleCache.get(cacheKey);
  if (cached) { const job = previewJob = { cancelled: false, playing: false }; await playCached(job, cached); return; }
  const job = previewJob = { cancelled: false, playing: false, ws: null, timer: 0 };
  const machine = makeSample({ voice, app: state.app }), parts = [];
  let total = 0;
  preview.status = 'loading'; preview.voice = voice; preview.error = ''; tell();
  const fail = why => {
    if (previewJob !== job || job.cancelled) return;
    clearTimeout(job.timer);
    if (job.ws) { job.ws.onopen = job.ws.onmessage = job.ws.onclose = job.ws.onerror = null; try { job.ws.close(1000); } catch { /* closing */ } job.ws = null; }
    previewJob = null; preview.status = 'idle'; preview.voice = ''; preview.error = why; tell();
  };
  const run = list => {
    if (previewJob !== job || job.cancelled) return;
    for (const x of list) {
      if (x.open) {
        try {
          const w = job.ws = new WebSocket(`${self.AANGAN_LIVE || SOCKET}?key=${encodeURIComponent(key)}`);
          w.binaryType = 'arraybuffer';
          w.onopen = () => { if (previewJob === job && job.ws === w) run(machine.opened()); };
          w.onmessage = e => { if (previewJob === job && job.ws === w) run(machine.message(typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data))); };
          w.onclose = e => { if (previewJob === job && job.ws === w) { job.ws = null; run(machine.closed({ close: e.code, message: e.reason })); } };
        } catch { fail('net'); return; }
      } else if (x.close) { const w = job.ws; job.ws = null; if (w) { w.onopen = w.onmessage = w.onclose = w.onerror = null; try { w.close(1000); } catch { /* closing */ } } }
      else if (x.send) { if (job.ws?.readyState === 1) job.ws.send(x.send); }
      else if (x.chunk) { const c = decodePcm(x.chunk); if (c.length) { parts.push(c); total += c.length; } }
      else if ('over' in x) {
        clearTimeout(job.timer);
        if (machine.view.tokens > 0) spend({ model: LIVE, requests: 1, tokens: machine.view.tokens, full: x.over === 'limit' });
        if (x.over) { fail(x.over); return; }
        const pcm = new Int16Array(total); let at = 0; for (const p of parts) { pcm.set(p, at); at += p.length; }
        if (!pcm.length) { fail('empty'); return; }
        sampleCache.set(cacheKey, pcm);
        playCached(job, pcm);
        return;
      }
    }
  };
  job.timer = setTimeout(() => fail('net'), 15000);
  run(machine.start());
}

// The call
export let call = null;
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export const time = () => clock(call ? Math.floor((Date.now() - call.from) / 1000) : 0);
export async function startCall() {
  if (call || !key) return !!call;
  stopPreview();
  answer?.stop();
  const me = { from: Date.now(), muted: false, held: 0, board: makeBoard(null, innerWidth >= 900 ? innerWidth * .6 - 110 : innerWidth - 72), camera: null, view: null, audio: null };
  call = me;  // taken before the first wait, so that two taps make one call
  try { me.audio = await openSound({ onPiece: b => { if (me.ear) me.ear(b); else if (me.ready()) me.ws.send(sound(b)); }, onSounding: on => { me.sounding = on; run(me.machine.sounding(on)); } }); }
  catch (e) { console.warn(e); if (call === me) call = null; say(t('call.nomic')); tell(); return false; }
  if (call !== me) { me.audio.close(); return false; }
  me.machine = makeCall({ voice: state.voice, app: state.app, now: now(), before: thread.slice(-12) });
  me.view = me.machine.view;
  me.ready = () => !me.muted && !me.held && me.machine.ready() && me.ws?.readyState === 1;
  let seen = 0;
  const drop = why => { const w = me.ws; me.ws = null; if (w) { w.onclose = w.onerror = w.onmessage = null; } run(me.machine.closed(why)); };
  function run(list) {
    for (const x of list) {
      if (x.open) {
        const w = me.ws = new WebSocket(`${self.AANGAN_LIVE || SOCKET}?key=${encodeURIComponent(key)}`);
        w.binaryType = 'arraybuffer';
        w.onopen = () => run(me.machine.opened());
        w.onmessage = e => run(me.machine.message(typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data)));
        w.onclose = e => { if (me.ws === w) drop({ close: e.code, message: e.reason }); };
      } else if (x.close) { const w = me.ws; me.ws = null; if (w) { w.onclose = w.onmessage = null; w.close(1000); } }
      else if (x.send) { if (me.ws?.readyState === 1) me.ws.send(x.send); }
      else if (x.play) { if (!me.glad) me.glad = Date.now() + 2200; me.audio.play(x.play); }
      else if (x.hush) me.audio.hush();
      else if (x.tool) useTool(x.tool);
      else if ('wake' in x) me.timer = setTimeout(() => run(me.machine.woke()), x.wake);
      else if ('over' in x) finish(x.over);
    }
    if (me.view.tokens > seen) { spend({ model: LIVE, tokens: me.view.tokens - seen }); seen = me.view.tokens; }
    tell();
  }
  async function useTool({ id, name, args }) {
    const r = await act(name, args, hands(me));
    if (name === 'save_word') me.glad = Date.now() + 1500;
    if (call === me) run(me.machine.done(id, r.result, r.image));
  }
  function finish(why) {
    if (call !== me) return;
    if (me.held) silent();
    call = null; me.ear?.(null);
    clearInterval(me.tick); clearTimeout(me.timer); me.camera?.close(); me.audio.close(); me.awake?.release?.();
    const s = Math.round((Date.now() - me.from) / 1000);
    spend({ model: LIVE, seconds: s, requests: 1, full: why === 'limit' });
    thread.push(...me.view.lines.filter(l => l.text.trim()).map(l => ({ who: l.who, text: l.text.trim(), spoken: true })));
    if (me.board.had) thread.push({ who: 'teacher', text: '', board: me.board, spoken: true });
    keep(); say(why ? t('teacher.error.' + why) : t('call.ended', { time: clock(s) })); tell();
  }
  me.run = run;
  me.tick = setInterval(() => { run(me.machine.second(me.muted || me.held > 0)); }, 1000);
  navigator.wakeLock?.request('screen').then(l => { me.awake = l; if (call !== me) l.release(); }, () => {});
  run(me.machine.start());
  return true;
}
/** The face Habre makes now. */
export const mood = () => (call ? (call.glad > Date.now() ? 'happy' : call.muted && call.view?.state === 'listening' ? 'muted' : call.view?.state || 'connecting') : answer ? answer.view.state : 'idle');
export const hangUp = () => { if (call?.machine) call.run(call.machine.end()); else call = null; };
export const mute = on => { if (!call) return; call.muted = on; call.audio?.mute(on); tell(); };
export const write2 = text => call?.run(call.machine.write(text));
export async function camera(on, facing) {
  const me = call; if (!me) return;
  me.camera?.close(); me.camera = null;
  if (on) try { const c = await openCamera(b => { if (me.machine.ready() && me.ws?.readyState === 1) me.ws.send(frame(b)); }, facing); if (call !== me) return c.close(); me.camera = c; } catch { say(t('camera.denied')); }
  tell();
  return !!me.camera;
}
/** Shows Habre the board as it is, and asks what he thinks of it if ask is set. */
export async function showBoard(ask) {
  const me = call; if (!me?.board.had) return;
  const c = await photo(me.board, 1024); if (call === me) me.run(me.machine.seen(c.toDataURL('image/jpeg', .85).split(',')[1], ask));
}
/** Waits until Habre has finished what he was saying. */
const silence = async me => { for (let i = 0; i < 150 && call === me && me.sounding; i++) await new Promise(r => setTimeout(r, 100)); };
/** What the tools may do to the conversation they are used in. */
const hands = me => ({
  board: (what, x) => me.board.change(what, x).then(said => { me.open = true; tell(); return said; }),
  /** The app's own voice speaks: the microphone waits, or the teacher would hear it. */
  hold: async f => { me.held++; try { await silence(me); return await f(); } finally { me.held--; } },
  /** The call's own microphone, for our own ear: samples of 16 kHz, or why not. Google does not hear this part. */
  listen: async () => {
    if (me.muted) return 'The microphone is off. Ask the reader to turn it on.';
    me.held++; await silence(me);
    const parts = [], done = ending(); let size = 0;
    try {
      await new Promise(over => {
        const late = setTimeout(over, 24000), stop = () => { clearTimeout(late); over(); };
        me.ear = b => {
          if (!b || call !== me) return stop();
          const s = atob(b), x = new Float32Array(s.length >> 1); let sum = 0;
          for (let i = 0; i < x.length; i++) { const v = (s.charCodeAt(2 * i) | s.charCodeAt(2 * i + 1) << 8) << 16 >> 16; x[i] = v / 32768; sum += x[i] * x[i]; }
          parts.push(x); size += x.length;
          if (done(Math.sqrt(sum / x.length), x.length / 16000) || size > 22 * 16000) stop();
        };
      });
    } finally { me.ear = null; me.held--; }
    const all = new Float32Array(size); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
    return all;
  },
  /** What the camera sees now, as large as it gives it. */
  picture: async () => { const v = me.camera?.video; if (!v?.videoWidth) return null; const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); return new Promise(r => c.toBlob(r, 'image/jpeg', .92)); },
  camera: on => camera(on),
  found: list => found.show(list, app.go),
  end: () => setTimeout(() => { const wait = setInterval(() => { if (call !== me) clearInterval(wait); else if (me.view.state !== 'speaking') { clearInterval(wait); hangUp(); } }, 300); }, 600),
  live: true,
});
// Leaving the app ends the call. A file dialog or a glance at another window is given a moment.
let away = 0;
document.addEventListener('visibilitychange', () => { clearTimeout(away); if (!call?.audio) return; call.audio.mute(document.hidden || call.muted); if (document.hidden) { camera(false); away = setTimeout(() => { hangUp(); say(t('call.left')); }, 20000); } });
addEventListener('pagehide', hangUp);

// Written answers
export let answer = null;
let shown = '';  // the photo that was sent last, so that it can still be read a question later
export async function ask(text, photo = '') {
  if (!key || answer || !(text.trim() || photo)) return;
  if (photo) shown = photo;
  const before = thread.map(m => ({ who: m.who, text: m.text })), mine = { who: 'me', text: text.trim() || t('teacher.photo.added'), ...(photo && { photo: true }) }, reply = { who: 'teacher', text: '', used: [] };
  thread.push(mine, reply); keep();
  const machine = makeAnswer({ model: state.model, app: state.app, now: now(), before, ask: mine.text, image: photo }), stopper = new AbortController();
  const me = answer = { view: machine.view, reply, stop: () => run(machine.stop()) };
  let slate = makeBoard(null, Math.min(innerWidth - 96, 560));  // one for the whole answer, also when he writes and draws at once
  const earlier = thread.findLast?.(m => m.board)?.board;
  const mine2 = { board: async (what, x) => {
    // To mark an earlier drawing he gets a copy of it, so that the one above stays as it was
    if (!slate.had && earlier?.data && (what === 'mark' || x.instead)) { slate = makeBoard(JSON.parse(JSON.stringify(earlier.data))); await slate.ready(); }
    const said = await slate.change(what, x); if (slate.had) reply.board = slate; tell(); return said; }, hold: async f => { stopper.signal.addEventListener('abort', silent); try { return await f(); } finally { stopper.signal.removeEventListener('abort', silent); } }, end: () => {}, live: false,
    picture: async () => (shown ? (await fetch('data:image/jpeg;base64,' + shown)).blob() : null), found: list => { reply.found = list.slice(0, 8); tell(); }, camera: () => false,
    listen: async () => {
      let quiet; const over = new Promise(r => { quiet = r; });
      try { me.ear = await record({ onQuiet: quiet, most: 22 }); } catch { return 'The microphone is not allowed.'; }
      stopper.signal.addEventListener('abort', quiet); await over;
      return me.ear.stop();
    } };
  function run(list) {
    for (const x of list) {
      if (x.fetch) send(x.fetch);
      else if (x.tool) act(x.tool.name, x.tool.args, mine2).then(r => { if (answer === me) run(machine.done(x.tool.id, r.result, r.image)); });
      else if ('over' in x && answer === me) {
        answer = null; stopper.abort();
        spend({ model: state.model, requests: machine.view.requests, tokens: machine.view.tokens, full: x.over === 'limit' });
        if (x.over) reply.error = x.over;
        if (!reply.text && !reply.error && !reply.board && !reply.found) thread.splice(thread.indexOf(reply), 1);
        keep();
      }
    }
    Object.assign(reply, { text: machine.view.text.trim(), used: machine.view.used });
    tell();
  }
  async function send({ url, body }) {
    try {
      const r = await fetch(self.AANGAN_CHAT || url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body, signal: stopper.signal, referrerPolicy: 'no-referrer' });
      if (!r.ok) return run(machine.failed({ http: r.status, message: await r.text() }));
      const reader = r.body.getReader(), text = new TextDecoder();
      let rest = '';
      for (;;) {
        const { done, value } = await reader.read();
        const lines = (rest + (value ? text.decode(value, { stream: true }) : '') + (done ? '\n' : '')).split(/\r?\n/); rest = lines.pop();
        for (const l of lines) run(machine.line(l));
        if (done) break;
      }
      run(machine.ended());
    } catch (e) { if (answer === me) { console.warn(e); run(machine.failed({ message: '' })); } }
  }
  run(machine.start());
}
