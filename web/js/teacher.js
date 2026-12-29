// Habre in the web app: the key, the conversation, the call and the written answers. All of it lives here and not in a
// screen, so a call goes on while the reader looks around. core/js/teacher.js decides what is said and when.
import { count, failure, frame, LIVE, makeAnswer, makeCall, MODELS, SOCKET, sound } from '../engine/shared/teacher.js';
import { makeBoard, photo } from './board.js';
import { openCamera, openSound } from './call-sound.js';
import { act, now } from './hands.js';
import { kept } from './net.js';
import { say } from './ui.js';
import { state, t } from './state.js';

const read = async name => { const b = await kept.get(name).catch(() => null); return b ? JSON.parse(new TextDecoder().decode(b)) : null; };
let key = '', used = null, saving = 0;
/** The conversation: { who: 'me' | 'teacher', text, photo?, used?, board?, spoken? }. */
export let thread = [];
export const voices = ['Leda', 'Kore', 'Aoede', 'Puck', 'Charon'];
export { LIVE, MODELS };

const watchers = new Set();
export const watch = f => { watchers.add(f); return () => watchers.delete(f); };
let soon = 0;
export const tell = () => { soon ||= setTimeout(() => { soon = 0; watchers.forEach(f => f()); }, 40); };

export async function load() {
  key = (await read('teacher/key.json'))?.key || ''; used = await read('teacher/used.json'); thread = ((await read('teacher/thread.json')) || []).map(m => (m.board ? { ...m, board: makeBoard(m.board) } : m));
}
const keep = () => { clearTimeout(saving); saving = setTimeout(() => kept.put('teacher/thread.json', JSON.stringify(thread.slice(-120))), 400); };
export const ready = () => !!key;
export const usage = () => (used = count(used, Date.now()));
const spend = add => { used = count(used, Date.now(), add); kept.put('teacher/used.json', JSON.stringify(used)); tell(); };
export async function forget() { hangUp(); answer?.stop(); key = ''; await kept.remove('teacher/key.json'); }
export async function clear() { answer?.stop(); thread = []; await kept.put('teacher/thread.json', '[]'); tell(); }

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

// The call
export let call = null;
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export const time = () => clock(call ? Math.floor((Date.now() - call.from) / 1000) : 0);
export async function startCall() {
  if (call || !key) return !!call;
  answer?.stop();
  const me = { from: Date.now(), muted: false, held: 0, board: makeBoard(null, innerWidth >= 900 ? innerWidth * .6 - 110 : innerWidth - 72), camera: null, view: null, audio: null };
  call = me;  // taken before the first wait, so that two taps make one call
  try { me.audio = await openSound({ onPiece: b => { if (me.ready()) me.ws.send(sound(b)); }, onSounding: on => run(me.machine.sounding(on)) }); }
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
    call = null;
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
}
/** Shows Habre the board as it is, and asks what he thinks of it if ask is set. */
export async function showBoard(ask) {
  const me = call; if (!me?.board.had) return;
  const c = await photo(me.board, 1024); if (call === me) me.run(me.machine.seen(c.toDataURL('image/jpeg', .85).split(',')[1], ask));
}
/** What the tools may do to the conversation they are used in. */
const hands = me => ({
  board: (what, x) => me.board.change(what, x).then(said => { me.open = true; tell(); return said; }),
  /** The app's own voice speaks: the microphone waits, or the teacher would hear it. */
  hold: async f => { me.held++; try { return await f(); } finally { me.held--; } },
  end: () => setTimeout(() => { const wait = setInterval(() => { if (call !== me) clearInterval(wait); else if (me.view.state !== 'speaking') { clearInterval(wait); hangUp(); } }, 300); }, 600),
  live: true,
});
// Leaving the app ends the call. A file dialog or a glance at another window is given a moment.
let away = 0;
document.addEventListener('visibilitychange', () => { clearTimeout(away); if (!call?.audio) return; call.audio.mute(document.hidden || call.muted); if (document.hidden) { camera(false); away = setTimeout(() => { hangUp(); say(t('call.left')); }, 20000); } });
addEventListener('pagehide', hangUp);

// Written answers
export let answer = null;
export async function ask(text, photo = '') {
  if (!key || answer || !(text.trim() || photo)) return;
  const before = thread.map(m => ({ who: m.who, text: m.text })), mine = { who: 'me', text: text.trim() || t('teacher.photo.added'), ...(photo && { photo: true }) }, reply = { who: 'teacher', text: '', used: [] };
  thread.push(mine, reply); keep();
  const machine = makeAnswer({ model: state.model, app: state.app, now: now(), before, ask: mine.text, image: photo }), stopper = new AbortController();
  const me = answer = { view: machine.view, reply, stop: () => run(machine.stop()) };
  const slate = makeBoard(null, Math.min(innerWidth - 96, 560));  // one for the whole answer, also when he writes and draws at once
  const mine2 = { board: async (what, x) => { const said = await slate.change(what, x); if (slate.had) reply.board = slate; tell(); return said; }, hold: f => f(), end: () => {}, live: false };
  function run(list) {
    for (const x of list) {
      if (x.fetch) send(x.fetch);
      else if (x.tool) act(x.tool.name, x.tool.args, mine2).then(r => { if (answer === me) run(machine.done(x.tool.id, r.result, r.image)); });
      else if ('over' in x && answer === me) {
        answer = null; stopper.abort();
        spend({ model: state.model, requests: machine.view.requests, tokens: machine.view.tokens, full: x.over === 'limit' });
        if (x.over) reply.error = x.over;
        if (!reply.text && !reply.error && !reply.board) thread.splice(thread.indexOf(reply), 1);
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
