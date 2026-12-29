// The shelf: catalog, downloaded packs, and the layers (texts and recordings) that people add to them.
import { download, kept, place } from './net.js';
import { pack, unpack } from './zip.js';

let shelf = { themes: [], books: [] }, own = [], layers = [], have = new Set();
const json = bytes => JSON.parse(new TextDecoder().decode(bytes));
const file = id => `book/${id}.aangan`;

/** Loads the catalog, from the network when there is one. Returns false when only saved books are known. */
export async function load() {
  let fresh = true;
  try {
    const r = await fetch(new URL('content/catalog.json', place.base), { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    const text = await r.text();
    shelf = JSON.parse(text);
    kept.put('catalog.json', text).catch(() => {});
  } catch {
    fresh = false;
    const saved = await kept.get('catalog.json').catch(() => null);
    if (saved) shelf = json(saved);
  }
  const names = await kept.names().catch(() => []);
  have = new Set(names.filter(n => n.startsWith('book/')).map(n => n.slice(5, -7)));
  own = [];
  for (const n of names) if (n.startsWith('own/')) own.push(json(await kept.get(n)));
  layers = [];
  for (const n of names) if (/^layer\/[^/]+\/layer\.json$/.test(n)) layers.push(json(await kept.get(n)));
  return fresh;
}

export const themes = () => shelf.themes;
export const books = () => [...own, ...shelf.books];
export const book = id => books().find(b => b.id === id);
export const isHere = id => have.has(id);
export const coverOf = b => (b.own ? null : new URL('content/' + b.cover, place.base).href);
export const layersOf = id => layers.filter(l => l.book === id);
export const allLayers = () => layers;

const jobs = new Map();
/** Downloads a book once, however many places ask. */
export function get(id, onProgress = () => {}) {
  if (have.has(id)) return Promise.resolve();
  const job = jobs.get(id) || { listeners: new Set(), part: 0 };
  job.listeners.add(onProgress);
  if (!jobs.has(id)) {
    jobs.set(id, job);
    const b = book(id);
    job.promise = download({ parts: ['content/' + b.file], size: b.size, sha256: b.sha256 }, n => { job.part = n / b.size; job.listeners.forEach(f => f(job.part)); })
      .then(async data => { await kept.put(file(id), data); have.add(id); navigator.storage?.persist?.(); })
      .finally(() => jobs.delete(id));
  }
  return job.promise;
}
export const downloading = id => jobs.get(id)?.part;

export async function open(id) {
  const data = await kept.get(file(id));
  if (!data) throw new Error('not here');
  const files = unpack(data), info = json(files.get('book.json')), urls = new Map();
  return {
    ...info,
    picture(n) {
      const name = info.pages[n]?.image;
      if (!name) return '';
      if (!urls.has(name)) urls.set(name, URL.createObjectURL(new Blob([files.get(name)], { type: name.endsWith('.webp') ? 'image/webp' : 'image/jpeg' })));
      return urls.get(name);
    },
    close() { urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); },
  };
}

export async function remove(id) {
  await kept.remove(file(id));
  have.delete(id);
  if (own.some(b => b.id === id)) { await kept.remove(`own/${id}.json`); own = own.filter(b => b.id !== id); }
}

/** A lesson made on this device from a photo. */
export async function addOwn({ title, picture, w, h, text }) {
  const id = 'own-' + Date.now().toString(36);
  const info = { format: 1, kind: 'book', id, title: { ne: title }, level: 0, theme: 0, langs: ['ne'], licence: '', source: '', credits: {}, pages: [{ image: 'p01.jpg', w, h, text: { ne: text } }] };
  await saveOwn(info, [['book.json', new TextEncoder().encode(JSON.stringify(info))], ['p01.jpg', picture]]);
  return id;
}
async function saveOwn(info, entries) {
  const blob = pack(entries), row = { id: info.id, title: info.title, level: info.level, theme: info.theme, langs: info.langs, licence: info.licence, pages: info.pages.length, size: blob.size, own: true };
  await kept.put(file(info.id), blob);
  await kept.put(`own/${info.id}.json`, JSON.stringify(row));
  own = [...own.filter(b => b.id !== info.id), row];
  have.add(info.id);
}

// Layers: { id, book, lang, by, consent, pages: { "0": { text, audio, state, checkedBy } } }
export async function saveLayer(layer) {
  await kept.put(`layer/${layer.id}/layer.json`, JSON.stringify(layer));
  layers = [...layers.filter(l => l.id !== layer.id), layer];
}
export const saveSound = (layer, n, wav) => kept.put(`layer/${layer.id}/${sound(n)}`, wav);
export const readSound = (layer, n) => kept.get(`layer/${layer.id}/${sound(n)}`);
const sound = n => `p${String(+n + 1).padStart(2, '0')}.wav`;
export async function removeLayer(id) {
  for (const n of await kept.names()) if (n.startsWith(`layer/${id}/`)) await kept.remove(n);
  layers = layers.filter(l => l.id !== id);
}

/** One file to send to another phone, a school computer or the school server. A lesson from a photo travels with its layer. */
export async function shareLayer(layer) {
  const entries = [];
  for (const n in layer.pages) if (layer.pages[n].audio) entries.push([sound(n), new Uint8Array(await readSound(layer, n))]);
  if (book(layer.book)?.own) entries.push(['book.aangan', new Uint8Array(await kept.get(file(layer.book)))]);
  return pack([['layer.json', new TextEncoder().encode(JSON.stringify({ format: 1, kind: 'layer', ...layer }))], ...entries]);
}

/** Adds a shared file. Returns the id of the book it belongs to. */
export async function openShared(buffer) {
  const files = unpack(buffer);
  if (files.has('book.json')) {
    const info = json(files.get('book.json'));
    if (info.kind !== 'book' || !/^[\w-]{1,40}$/.test(info.id)) throw new Error('not a pack');
    await saveOwn(info, [...files]);
    return info.id;
  }
  const { format, kind, ...layer } = json(files.get('layer.json'));
  if (kind !== 'layer' || !/^[\w-]{1,40}$/.test(layer.id) || !/^[\w-]{1,40}$/.test(layer.book) || typeof layer.pages !== 'object') throw new Error('not a pack');
  if (files.has('book.aangan') && !have.has(layer.book)) await openShared(files.get('book.aangan').slice().buffer);
  for (const n in layer.pages) if (layer.pages[n].audio) {
    if (files.has(sound(n))) await saveSound(layer, n, files.get(sound(n)));
    else layer.pages[n].audio = false;
  }
  await saveLayer(layer);
  return layer.book;
}

/** Page text in a language: the book's own, or else the layer that has gone furthest. */
export function textOf(open, n, lang) {
  const own = open.pages[n].text[lang];
  if (own) return own;
  const all = layersOf(open.id).filter(l => l.lang === lang && l.pages[n]?.text);
  return (all.find(l => l.pages[n].state === 'checked') || all[0])?.pages[n].text || '';
}
export function soundOf(id, n, lang) {
  const all = layersOf(id).filter(l => l.lang === lang && l.pages[n]?.audio);
  return all.find(l => l.pages[n].state === 'checked') || all[0];
}
export const langsOf = b => [...new Set([...b.langs, ...layersOf(b.id).map(l => l.lang)])];
