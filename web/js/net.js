// Downloads. Everything the app fetches on request goes through here: it reports progress and checks SHA-256.
/** Where books, tools and the catalog come from: this site, or a school server set in Settings. */
export const place = {
  base: new URL('../', import.meta.url).href,
  /** A school server also takes and shares what people make. It runs on plain http; the public site never does. */
  get school() { return new URL(this.base).protocol === 'http:'; },
};

const hex = buffer => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');
export class DownloadError extends Error { constructor(kind) { super(kind); this.kind = kind; } }

/** Fetches the parts of a file, joins them and checks them. Kind is 'net' or 'file' when it fails. gate waits while the reader paused it. */
export async function download({ parts, size, sha256 }, onBytes = () => {}, gate = async () => {}) {
  const whole = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    await gate();
    let body, held = null;
    try {
      const response = await fetch(new URL(part, place.base));
      if (!response.ok) throw new Error(response.status);
      if (response.body && response.body.getReader) {
        const reader = response.body.getReader();
        for (;;) {
          await gate().catch(e => { held = e; reader.cancel(); throw e; });
          const { done, value } = await reader.read();
          if (done) break;
          if (at + value.length > size) throw new DownloadError('file');
          whole.set(value, at); at += value.length; onBytes(at);
        }
        continue;
      }
      body = new Uint8Array(await response.arrayBuffer());
    } catch (e) { throw held || e instanceof DownloadError ? e : new DownloadError('net'); }
    if (at + body.length > size) throw new DownloadError('file');
    whole.set(body, at); at += body.length; onBytes(at);
  }
  // crypto.subtle needs https or localhost. A school server on plain http still gets the length check.
  if (at !== size || (self.crypto && crypto.subtle && hex(await crypto.subtle.digest('SHA-256', whole)) !== sha256)) throw new DownloadError('file');
  return whole;
}

// IndexedDB, because it also works on the plain http address of a school server, where the Cache API is missing
let store;
const open = () => (store ??= new Promise((ok, no) => {
  const r = indexedDB.open('aangan', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('files');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { store = null; no(r.error); };
}));
const act = async (mode, f) => {
  const files = (await open()).transaction('files', mode);
  return new Promise((ok, no) => { const r = f(files.objectStore('files')); files.oncomplete = () => ok(r.result); files.onerror = files.onabort = () => no(files.error); });
};
const bytes = async data => (typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data);
// A browser takes at most about 128 MB in one entry, so a large file is kept in pieces: its own entry then says how many
const PIECE = 1 << 25;
export const kept = {
  async put(name, data) {
    const b = await bytes(data);
    if (b.byteLength <= PIECE) return void await act('readwrite', s => s.put(b, name));
    const n = Math.ceil(b.byteLength / PIECE);
    for (let i = 0; i < n; i++) await act('readwrite', s => s.put(b.slice(i * PIECE, (i + 1) * PIECE), `${name}\n${i}`));
    await act('readwrite', s => s.put({ pieces: n, size: b.byteLength }, name));
  },
  /** An ArrayBuffer of its own, or null. */
  async get(name) {
    const b = await act('readonly', s => s.get(name));
    if (!b) return null;
    if (b.pieces) { const whole = new Uint8Array(b.size); for (let i = 0; i < b.pieces; i++) whole.set(new Uint8Array(await act('readonly', s => s.get(`${name}\n${i}`))), i * PIECE); return whole.buffer; }
    return b instanceof ArrayBuffer ? b : b.byteLength === b.buffer.byteLength ? b.buffer : b.slice().buffer;
  },
  remove: name => act('readwrite', s => { s.delete(IDBKeyRange.bound(name + '\n', name + '\n\uffff')); return s.delete(name); }),
  names: async () => (await act('readonly', s => s.getAllKeys())).filter(n => !n.includes('\n')),
};
