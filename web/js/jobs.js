// Long work that goes on while the reader does something else: reading or translating a whole document, and downloads.
// Reading and translating wait for each other, because they share the processor. Downloads run beside them.
import * as docs from './docs.js';
import * as bring from './bring.js';
import * as tools from './tools.js';
import { translate, way } from './translate.js';
import { langOf } from '../engine/shared/page.js';
import { say } from './ui.js';
import { need } from './tool-card.js';
import { state, t } from './state.js';

const all = [], watchers = new Set();
export const list = () => all.filter(j => j.state !== 'done');
export const watch = f => { watchers.add(f); return () => watchers.delete(f); };
let soon = 0;
const tell = () => { soon ||= requestAnimationFrame(() => { soon = 0; watchers.forEach(f => f()); }); if (document.hidden) { cancelAnimationFrame(soon); soon = 0; watchers.forEach(f => f()); } };
class Cancelled extends Error {}

const notify = (key, name) => {
  if (document.hidden && state.notify && self.Notification?.permission === 'granted') new Notification(t('app'), { body: t(key, { name }), icon: new URL('../art/icon-192.png', import.meta.url).href });
  else say(t(key, { name }));
};
function add(job, work) {
  const j = { done: 0, total: 1, state: 'waiting', ...job, id: job.kind + ':' + job.of };
  /** Waits here while the job is paused. Ends the work when it was cancelled. */
  j.gate = async () => { while (j.state === 'paused') await new Promise(r => { j.go = r; }); if (j.state === 'cancelled') throw new Cancelled(); };
  j.pause = () => { if (j.state === 'running' || j.state === 'waiting') { j.was = j.state; j.state = 'paused'; tell(); } };
  j.resume = () => { if (j.state === 'paused') { j.state = j.was; j.go?.(); tell(); } };
  j.cancel = () => { j.state = 'cancelled'; j.go?.(); all.splice(all.indexOf(j) >>> 0, 1); tell(); };
  j.step = (done, total = j.total) => { j.done = done; j.total = total; tell(); };
  all.push(j); tell();
  const run = async () => {
    try {
      await j.gate(); j.state = 'running'; tell();
      const out = await work(j);
      await j.gate();
      j.state = 'done'; all.splice(all.indexOf(j), 1); tell();
      if (!j.quiet) notify('job.done.' + j.kind, j.name());
      return out;
    } catch (e) {
      if (all.includes(j)) all.splice(all.indexOf(j), 1);
      tell();
      if (e instanceof Cancelled || j.state === 'cancelled') return null;
      j.state = 'failed'; console.error(e);
      if (!j.quiet) notify('job.failed', j.name());
      throw e;
    }
  };
  const lane = job.kind === 'download' ? null : 'work';
  j.end = lane ? (busy = busy.then(run, run)) : run();
  j.end.catch(() => {});
  return j;
}
let busy = Promise.resolve();
export const find = (kind, of) => all.find(j => j.id === kind + ':' + of);

/** Downloads a tool. Asking twice gives the same download. onProgress gets 0 to 1. Resolves to true when the tool is here. */
export function download(id, onProgress = () => {}) {
  const j = find('download', id) || add({ kind: 'download', of: id, name: () => t('tool.' + id), quiet: true }, async j => { await tools.get(id, p => j.step(p), j.gate); return true; });
  const stop = watch(() => onProgress(j.done));
  return j.end.finally(stop);
}
async function readOrAsk(j, doc, i, onLines) {
  if (await bring.read(doc, i, undefined, onLines)) return true;
  if (!await need('eye', true)) throw new Cancelled();
  await j.gate();
  if (!docs.find(doc.id)) return false;
  if (!await bring.read(doc, i, undefined, onLines)) throw new Error('no page reader');
  return true;
}
/** Reads every page of a document that is not read yet. */
export function readAll(doc) {
  const left = doc.pages.map((p, i) => i).filter(i => doc.pages[i].state !== 'read');
  return !left.length ? null : find('read', doc.id) || add({ kind: 'read', of: doc.id, doc, total: left.length, name: () => bring.nameOf(doc) }, async j => {
    for (const [k, i] of left.entries()) {
      await j.gate();
      if (!docs.find(doc.id)) return;
      if (!await readOrAsk(j, doc, i, (lines, total, at) => j.step(k + at / total))) return;
      j.step(k + 1);
    }
  });
}
/** Translates every page of a document, reading it first where that is needed. */
export function translateAll(doc) {
  const paras = () => doc.pages.flatMap(p => (p.paras || []).filter(x => !x.tr));
  if (!doc.pages.some(p => p.state !== 'read') && !paras().length) return null;
  return find('translate', doc.id) || add({ kind: 'translate', of: doc.id, doc, total: doc.pages.length, name: () => bring.nameOf(doc) }, async j => {
    for (const [k, p] of doc.pages.entries()) {
      await j.gate();
      if (!docs.find(doc.id)) return;
      if (!await readOrAsk(j, doc, k)) return;
      const todo = p.paras.filter(x => !x.tr);
      for (const [i, x] of todo.entries()) { await j.gate(); if (await way(langOf(x.t))) { const r = await translate(x.t, langOf(x.t)); x.tr = r.text; x.by = r.by; } j.step(k + (i + 1) / todo.length); }
      j.step(k + 1);
      await docs.save(doc);
    }
  });
}
