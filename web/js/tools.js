// The four on-device models. Each downloads when asked for, runs in its own worker, and answers with a promise.
import { download, kept, place } from './net.js';

const WORKERS = { voice: { type: 'classic' }, ear: { type: 'module' }, eye: { type: 'module' }, keys: { type: 'module' } };
let manifest = null;
const running = {};

export async function list() {
  if (!manifest) {
    try {
      const r = await fetch(new URL('models/models.json', place.base));
      if (!r.ok) throw new Error(r.status);
      const text = await r.text();
      manifest = JSON.parse(text).tools;
      await kept.put('models.json', text);
    } catch (e) {
      const saved = await kept.get('models.json');
      if (!saved) throw e;
      manifest = JSON.parse(new TextDecoder().decode(saved)).tools;
    }
  }
  return manifest;
}
const name = (tool, file) => `tool/${tool.id}/${file.sha256.slice(0, 16)}/${file.name}`;

export async function has(id) {
  try {
    const tool = (await list()).find(t => t.id === id), names = new Set(await kept.names());
    return tool.files.every(f => names.has(name(tool, f)));
  } catch { return false; }
}

export async function get(id, onProgress = () => {}) {
  const tool = (await list()).find(t => t.id === id);
  let before = 0;
  const names = new Set(await kept.names());
  for (const file of tool.files) {
    if (!names.has(name(tool, file))) {
      const data = await download({ ...file, parts: file.parts.map(p => 'models/' + p) }, n => onProgress((before + n) / tool.size));
      await kept.put(name(tool, file), data);
    }
    before += file.size;
    onProgress(before / tool.size);
  }
}

export async function remove(id) {
  close(id);
  for (const n of await kept.names()) if (n.startsWith(`tool/${id}/`)) await kept.remove(n);
}

export function close(id) {
  if (!running[id]) return;
  running[id].then(r => r.worker.terminate(), () => {});
  delete running[id];
}

function open(id) {
  return running[id] ??= (async () => {
    const tool = (await list()).find(t => t.id === id), files = {};
    for (const f of tool.files) {
      files[f.name] = await kept.get(name(tool, f));
      if (!files[f.name]) throw new Error('not downloaded');
    }
    const worker = new Worker(new URL(`./tools/${id}-worker.js`, import.meta.url), WORKERS[id]);
    const waiting = new Map();
    let last = 0;
    worker.onmessage = ({ data }) => {
      const job = waiting.get(data.id);
      waiting.delete(data.id);
      if (job) data.error ? job.reject(new Error(data.error)) : job.resolve(data.result);
    };
    worker.onerror = e => { for (const job of waiting.values()) job.reject(new Error(e.message || 'tool stopped')); waiting.clear(); delete running[id]; };
    const ask = (message, move = []) => new Promise((resolve, reject) => { waiting.set(++last, { resolve, reject }); worker.postMessage({ ...message, id: last }, move); });
    await ask({ open: files }, Object.values(files));
    return { worker, ask };
  })().catch(e => { delete running[id]; throw e; });
}

export const warm = id => open(id).then(() => {}, () => {});
export const say = async (text, lang, rate = 1) => (await open('voice')).ask({ text, lang, rate });
export const follow = async (wave, expected) => (await open('ear')).ask({ wave, expected }, [wave.buffer]);
export const readPage = async (rgba, w, h) => (await open('eye')).ask({ rgba, w, h }, [rgba]);
export const convert = async text => (await open('keys')).ask({ text });
export const choices = async word => (await open('keys')).ask({ word });
