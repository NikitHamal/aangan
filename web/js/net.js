// Downloads. Everything the app fetches on request goes through here: it reports progress and checks SHA-256.
/** Where tools come from: the site that this page is on. */
export const place = {
  base: new URL('../', import.meta.url).href,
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
  // crypto.subtle needs https or localhost. On plain http there is still the length check.
  if (at !== size || (self.crypto && crypto.subtle && hex(await crypto.subtle.digest('SHA-256', whole)) !== sha256)) throw new DownloadError('file');
  return whole;
}

// IndexedDB, because it also works on a plain http address, where the Cache API is missing
let store, known = null, loading = null, gen = 0;
const open = () => (store ??= new Promise((ok, no) => {
  const r = indexedDB.open('aangan', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('files');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { store = null; no(r.error); };
}));
const resetKeys = () => { known = null; loading = null; gen++; };
const tx = async (mode, f) => {
  const files = (await open()).transaction('files', mode);
  return new Promise((ok, no) => {
    let out, done = false;
    const fail = err => { if (done) return; done = true; resetKeys(); no(err || files.error); };
    files.oncomplete = () => { if (done) return; done = true; ok(typeof out === 'function' ? out() : out); };
    files.onerror = files.onabort = () => fail(files.error);
    try { out = f(files.objectStore('files')); } catch (e) { fail(e); }
  });
};
const bytes = async data => (typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data);
const toBuffer = b => (b instanceof ArrayBuffer ? b : b.byteLength === b.buffer.byteLength ? b.buffer : b.slice().buffer);
const toView = b => (b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength));
// A browser takes at most about 128 MB in one entry, so a large file is kept in pieces: its own entry then says how many
const PIECE = 1 << 25;
const putOne = (s, name, b) => {
  if (typeof IDBKeyRange !== 'undefined') s.delete(IDBKeyRange.bound(name + '\n', name + '\n\uffff'));
  if (b.byteLength <= PIECE) { s.put(b, name); return; }
  const n = Math.ceil(b.byteLength / PIECE);
  for (let i = 0; i < n; i++) s.put(b.slice(i * PIECE, (i + 1) * PIECE), `${name}\n${i}`);
  s.put({ pieces: n, size: b.byteLength }, name);
};
export const kept = {
  async putMany(entries) {
    const list = Symbol.iterator in entries ? [...entries] : Object.entries(entries);
    if (!list.length) return;
    const ready = await Promise.all(list.map(async ([name, data]) => [name, await bytes(data)]));
    gen++; loading = null;
    await tx('readwrite', s => { for (const [name, b] of ready) putOne(s, name, b); });
    if (known) for (const [name] of ready) if (!name.includes('\n')) known.add(name);
  },
  put: (name, data) => kept.putMany([[name, data]]),
  /** ArrayBuffers (or null for missing keys) in the same order as names, read in one transaction. */
  async getMany(names) {
    if (!names.length) return [];
    return tx('readonly', s => {
      const out = new Array(names.length).fill(null);
      for (let i = 0; i < names.length; i++) {
        const name = names[i], r = s.get(name);
        r.onsuccess = () => {
          const b = r.result;
          if (!b) return;
          if (b.pieces) {
            const whole = new Uint8Array(b.size);
            let missing = false;
            out[i] = whole.buffer;
            for (let j = 0; j < b.pieces; j++) {
              const pr = s.get(`${name}\n${j}`);
              pr.onsuccess = () => {
                if (!pr.result) { missing = true; out[i] = null; }
                else if (!missing) whole.set(toView(pr.result), j * PIECE);
              };
            }
          } else {
            out[i] = toBuffer(b);
          }
        };
      }
      return () => out;
    });
  },
  /** An ArrayBuffer of its own, or null. */
  get: async name => (await kept.getMany([name]))[0],
  async remove(name) {
    gen++; loading = null;
    await tx('readwrite', s => { if (typeof IDBKeyRange !== 'undefined') s.delete(IDBKeyRange.bound(name + '\n', name + '\n\uffff')); s.delete(name); });
    known?.delete(name);
  },
  async removePrefix(prefix) {
    if (!prefix) return;
    gen++; loading = null;
    await tx('readwrite', s => { if (typeof IDBKeyRange !== 'undefined') s.delete(IDBKeyRange.bound(prefix, prefix + '\uffff')); });
    if (known) for (const k of known) if (k.startsWith(prefix)) known.delete(k);
  },
  async names() {
    if (known) return [...known];
    if (loading) return [...await loading];
    const g = gen;
    const p = tx('readonly', s => {
      const r = s.getAllKeys();
      return () => new Set(r.result.filter(n => !n.includes('\n')));
    }).then(s => {
      if (gen === g) known = s;
      if (loading === p) loading = null;
      return s;
    }, e => {
      if (loading === p) loading = null;
      throw e;
    });
    loading = p;
    return [...await p];
  },
};
