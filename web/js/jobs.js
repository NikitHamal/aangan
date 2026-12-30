// Long work that goes on while the reader does something else: reading or translating a whole document, and downloads.
// Reading and translating wait for each other, because they share the processor. Downloads run beside them.
import * as docs from './docs.js';
import * as bring from './bring.js';
import * as tools from './tools.js';
import { translate, way } from './translate.js';
import { langOf } from '../engine/shared/page.js';
import { say } from './ui.js';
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
function reasonKey(e) {
  if (e?.kind === 'file') return 'error.file';
  if (e?.kind === 'net' || e?.message === 'net' || e instanceof TypeError) return 'error.net';
  if (e?.message === 'limit') return 'tr.limit';
  if (e?.message === 'no page reader') return 'job.no.reader';
  return 'job.stopped';
}
const drop = j => { const i = all.indexOf(j); if (i >= 0) all.splice(i, 1); };
function add(job, work) {
  const id = job.kind + ':' + job.of;
  for (let i = all.length - 1; i >= 0; i--) if (all[i].id === id && all[i].state === 'failed') all.splice(i, 1);
  const j = { done: 0, total: 1, state: 'waiting', reason: null, abort: new AbortController(), ...job, id };
  /** Waits here while the job is paused. Ends the work when it was cancelled. */
  j.gate = async () => { while (j.state === 'paused') await new Promise(r => { j.go = r; }); if (j.state === 'cancelled') throw new Cancelled(); };
  j.pause = () => { if (j.state === 'running' || j.state === 'waiting') { j.was = j.state; j.state = 'paused'; tell(); } };
  j.resume = () => { if (j.state === 'paused') { j.state = j.was; j.go?.(); tell(); } };
  j.dismiss = () => { if (j.state === 'failed') { drop(j); tell(); } };
  j.cancel = () => { if (j.state === 'failed') return j.dismiss(); j.state = 'cancelled'; j.abort.abort(); j.go?.(); drop(j); tell(); };
  j.step = (done, total = j.total) => { j.done = done; j.total = total; tell(); };
  const run = async () => {
    try {
      await j.gate(); j.state = 'running'; tell();
      const out = await work(j);
      await j.gate();
      j.state = 'done'; drop(j); tell();
      if (!j.quiet) notify('job.done.' + j.kind, j.name());
      return out;
    } catch (e) {
      if (e instanceof Cancelled || j.state === 'cancelled') { drop(j); tell(); return null; }
      const key = reasonKey(e);
      j.state = 'failed'; j.reason = () => t(key); console.error(e); tell();
      if (!j.quiet) notify('job.failed', j.name());
      throw e;
    }
  };
  const lane = job.kind === 'download' ? null : 'work';
  const enqueue = () => { j.end = lane ? (busy = busy.then(run, run)) : run(); j.end.catch(() => {}); };
  j.retry = () => { if (j.state !== 'failed') return; j.state = 'waiting'; j.done = 0; j.reason = null; j.abort = new AbortController(); tell(); enqueue(); };
  all.push(j); tell();
  enqueue();
  return j;
}
let busy = Promise.resolve();
export const find = (kind, of) => all.find(j => j.id === kind + ':' + of && j.state !== 'failed');

/** Downloads a tool. Asking twice gives the same download. onProgress gets 0 to 1. Resolves to true when the tool is here. */
export function download(id, onProgress = () => {}) {
  const j = find('download', id) || add({ kind: 'download', of: id, name: () => t('tool.' + id), quiet: true }, async j => { await tools.get(id, p => j.step(p), j.gate); return true; });
  const stop = watch(() => onProgress(j.done));
  return j.end.finally(stop);
}
/** Reads every page of a document that is not read yet. */
export function readAll(doc) {
  const unread = () => doc.pages.map((p, i) => i).filter(i => doc.pages[i].state !== 'read');
  const first = unread();
  return !first.length ? null : find('read', doc.id) || add({ kind: 'read', of: doc.id, doc, total: first.length, name: () => bring.nameOf(doc) }, async j => {
    const left = unread();
    j.step(0, left.length || 1);
    for (const [k, i] of left.entries()) {
      await j.gate();
      if (!docs.find(doc.id)) return;
      if (!await bring.read(doc, i, undefined, (lines, total, at) => j.step(k + at / total))) throw new Error('no page reader');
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
      if (!await bring.read(doc, k)) throw new Error('no page reader');
      const todo = p.paras.filter(x => !x.tr);
      for (const [i, x] of todo.entries()) { await j.gate(); if (await way(langOf(x.t))) { const r = await translate(x.t, langOf(x.t), undefined, j.abort.signal); x.tr = r.text; x.by = r.by; } j.step(k + (i + 1) / todo.length); }
      j.step(k + 1);
      await docs.save(doc);
    }
  });
}
