// The models that run on the device. Each downloads when asked for, runs in its own worker, and answers with a promise.
import { DownloadError, download, kept, place } from './net.js';
import { state } from './state.js';
import './runtimes.js';

const WORKERS = { voice: { type: 'classic' }, 'voice-hq': { type: 'classic' }, ear: { type: 'module' }, eye: { type: 'module' }, keys: { type: 'module' } };
const FILE = { 'voice-hq': 'voice' };
// Tools that are no longer offered. Their files are taken off devices that still have them.
const GONE = ['ne-en', 'en-ne'], GONE_FILES = ['js/tools/translate-worker.js', 'engine/onnx/ort.wasm.min.mjs', 'engine/onnx/ort-wasm-simd-threaded.mjs'];
const RUNTIME_CACHE = globalThis.TOOL_RUNTIME_CACHE;
const RUNTIMES = globalThis.TOOL_RUNTIMES;
const runtimeFiles = id => RUNTIMES[id] || RUNTIMES[FILE[id]] || [];
const runtimeUrl = file => new URL(file, place.base).href;
const hasCaches = () => 'caches' in self && !!self.caches;
let manifest = null;
const running = {};

export async function list() {
  if (!manifest) {
    try {
      const r = await fetch(new URL('models/models.json', place.base));
      if (!r.ok) throw new Error(r.status);
      const text = await r.text();
      manifest = forWeb(JSON.parse(text).tools);
      await kept.put('models.json', text);
    } catch (e) {
      const saved = await kept.get('models.json');
      if (!saved) throw e;
      manifest = forWeb(JSON.parse(new TextDecoder().decode(saved)).tools);
    }
  }
  return manifest;
}
const name = (tool, file) => `tool/${tool.id}/${file.sha256.slice(0, 16)}/${file.name}`;

/** The files that a browser needs. The rest are for the apps. */
export const forWeb = tools => tools.map(t => { const files = t.files.filter(f => f.for !== 'app'); return { ...t, files, size: files.reduce((a, f) => a + f.size, 0) }; });

export async function has(id) {
  try {
    const tool = (await list()).find(t => t.id === id), names = new Set(await kept.names());
    if (!tool || !tool.files.every(f => names.has(name(tool, f)))) return false;
    const files = runtimeFiles(id);
    if (!files.length || !hasCaches()) return true;
    const cache = await caches.open(RUNTIME_CACHE);
    for (const f of files) if (!await cache.match(runtimeUrl(f), { ignoreSearch: true })) return false;
    return true;
  } catch { return false; }
}

export async function get(id, onProgress = () => {}, gate) {
  const tool = (await list()).find(t => t.id === id);
  let before = 0;
  const names = new Set(await kept.names());
  for (const file of tool.files) {
    if (!names.has(name(tool, file))) {
      const data = await download({ ...file, parts: file.parts.map(p => (p.startsWith('engine/') ? p : 'models/' + p)) }, n => onProgress((before + n) / tool.size), gate);
      await kept.put(name(tool, file), data);
    }
    before += file.size;
    onProgress(before / tool.size);
  }
  const files = runtimeFiles(id);
  if (files.length && hasCaches()) {
    const cache = await caches.open(RUNTIME_CACHE);
    for (const f of files) {
      if (gate) await gate();
      const url = runtimeUrl(f);
      if (await cache.match(url, { ignoreSearch: true })) continue;
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error(r.status);
        await cache.put(url, r);
      } catch (e) { throw e instanceof DownloadError ? e : new DownloadError('net'); }
    }
  }
}

export async function remove(id) {
  close(id);
  await kept.removePrefix(`tool/${id}/`);
  const files = runtimeFiles(id);
  if (!files.length || !hasCaches()) return;
  const candidates = new Set(files), keep = new Set();
  for (const other of Object.keys(WORKERS)) {
    const list = runtimeFiles(other);
    if (other !== id && list.some(f => candidates.has(f)) && await has(other)) for (const f of list) keep.add(f);
  }
  const cache = await caches.open(RUNTIME_CACHE);
  for (const f of files) if (!keep.has(f)) await cache.delete(runtimeUrl(f), { ignoreSearch: true });
}

export async function retire() {
  const names = await kept.names();
  for (const id of GONE) if (names.some(n => n.startsWith(`tool/${id}/`))) await kept.removePrefix(`tool/${id}/`);
  if (!hasCaches() || !await caches.has(RUNTIME_CACHE)) return;
  const cache = await caches.open(RUNTIME_CACHE);
  for (const f of GONE_FILES) await cache.delete(runtimeUrl(f), { ignoreSearch: true });
}

export function close(id) {
  for (const key in running) if (key.split('#')[0] === id) { running[key].then(r => r.worker.terminate(), () => {}); delete running[key]; }
}

function open(id, copy = '') {
  return running[id + copy] ??= (async () => {
    const tool = (await list()).find(t => t.id === id), files = {};
    const data = await kept.getMany(tool.files.map(f => name(tool, f)));
    for (let i = 0; i < tool.files.length; i++) {
      if (!data[i]) throw new Error('not downloaded');
      files[tool.files[i].name] = data[i];
    }
    const worker = new Worker(new URL(`./tools/${FILE[id] || id}-worker.js`, import.meta.url), WORKERS[id]);
    const waiting = new Map();
    let last = 0;
    worker.onmessage = ({ data }) => {
      const job = waiting.get(data.id);
      waiting.delete(data.id);
      if (job) data.error ? job.reject(new Error(data.error)) : job.resolve(data.result);
    };
    worker.onerror = e => { for (const job of waiting.values()) job.reject(new Error(e.message || 'tool stopped')); waiting.clear(); delete running[id + copy]; };
    const ask = (message, move = []) => new Promise((resolve, reject) => { waiting.set(++last, { resolve, reject }); worker.postMessage({ ...message, id: last }, move); });
    await ask({ open: files }, Object.values(files));
    return { worker, ask };
  })().catch(e => { delete running[id + copy]; throw e; });
}

export const warm = id => open(id, id === 'eye' ? '#0' : '').then(() => {}, () => {});
export async function activeVoice() {
  const pref = state.voiceModel === 'voice-hq' ? 'voice-hq' : 'voice';
  const alt = pref === 'voice-hq' ? 'voice' : 'voice-hq';
  if (await has(pref)) return pref;
  if (await has(alt)) return alt;
  return pref;
}
export const say = async (text, lang, rate = 1) => (await open(await activeVoice())).ask({ text, lang, rate });
export const follow = async (wave, expected) => (await open('ear')).ask({ wave, expected }, [wave.buffer]);
const READERS = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
let reading = Promise.resolve();
/** Reads a page. Lines are shared out between a few workers; onLine gets the lines so far, in order, and how many there will be. */
export function readPage(rgba, w, h, onLine = () => {}) {
  const job = async () => {
    const crew = Array.from({ length: READERS }, (_, i) => open('eye', '#' + i)), first = await crew[0];
    const boxes = await first.ask({ rgba, w, h, look: true }), out = new Array(boxes.length).fill(null);
    let next = 0, done = 0;
    await Promise.all(crew.map(async (ready, i) => {
      const { ask } = await ready;
      if (i) await ask({ rgba, w, h });
      while (next < boxes.length) { const n = next++; out[n] = await ask({ box: boxes[n] }); onLine(out.filter(Boolean), boxes.length, ++done); }
    }));
    return out.filter(Boolean);
  };
  return (reading = reading.then(job, job));
}
export const convert = async text => (await open('keys')).ask({ text });
export const choices = async word => (await open('keys')).ask({ word });
/** A downloaded file of a tool that needs no worker, such as the dictionary. */
export const fileOf = async (id, which) => { const tool = (await list()).find(t => t.id === id); return kept.get(name(tool, tool.files.find(f => f.name === which))); };
/** Speech to text, for notes and search. */
export const dictate = async wave => (await (await open('ear')).ask({ wave, expected: '' }, [wave.buffer])).text;
