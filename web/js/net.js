// Downloads. Everything the app fetches on request goes through here: it reports progress and checks SHA-256.
const FILES = 'aangan-files-v1';

/** Where books, tools and the catalog come from: this site, or a school server set in Settings. */
export const place = { base: new URL('../', import.meta.url).href };

const hex = buffer => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');
export class DownloadError extends Error { constructor(kind) { super(kind); this.kind = kind; } }

/** Fetches the parts of a file, joins them and checks them. Kind is 'net' or 'file' when it fails. */
export async function download({ parts, size, sha256 }, onBytes = () => {}) {
  const whole = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    let body;
    try {
      const response = await fetch(new URL(part, place.base));
      if (!response.ok) throw new Error(response.status);
      if (response.body && response.body.getReader) {
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (at + value.length > size) throw new DownloadError('file');
          whole.set(value, at); at += value.length; onBytes(at);
        }
        continue;
      }
      body = new Uint8Array(await response.arrayBuffer());
    } catch (e) { throw e instanceof DownloadError ? e : new DownloadError('net'); }
    if (at + body.length > size) throw new DownloadError('file');
    whole.set(body, at); at += body.length; onBytes(at);
  }
  // crypto.subtle needs https or localhost. A school server on plain http still gets the length check.
  if (at !== size || (self.crypto && crypto.subtle && hex(await crypto.subtle.digest('SHA-256', whole)) !== sha256)) throw new DownloadError('file');
  return whole;
}

const key = name => new URL('kept/' + name, location.origin).href;
export const kept = {
  async put(name, data) { await (await caches.open(FILES)).put(key(name), new Response(data)); },
  async get(name) { const hit = await (await caches.open(FILES)).match(key(name)); return hit ? hit.arrayBuffer() : null; },
  async remove(name) { return (await caches.open(FILES)).delete(key(name)); },
  async names() { return (await (await caches.open(FILES)).keys()).map(r => decodeURIComponent(r.url.slice(key('').length))); },
};
