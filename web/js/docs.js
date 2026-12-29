// Everything a reader brings in: scans, photos, PDFs, articles and typed text. One document has pages; a page has paragraphs.
//   doc/<id>/doc.json   { id, title, from, at, open, source, pages: [{ paras: [{ t, b?, tr? }], w, h, picture, note, state }] }
//   doc/<id>/p0.jpg     the picture of a page        doc/<id>/file.pdf   the PDF whose pages are read when they are opened
import { kept } from './net.js';
let all = [];
const json = bytes => JSON.parse(new TextDecoder().decode(bytes));
export async function load() {
  all = [];
  let skipped = 0;
  for (const n of await kept.names().catch(() => [])) {
    if (!/^doc\/[^/]+\/doc\.json$/.test(n)) continue;
    try {
      const raw = await kept.get(n);
      const doc = raw && json(raw);
      if (!doc || typeof doc !== 'object' || !doc.id || !Array.isArray(doc.pages) || !doc.pages.length) throw new Error('invalid doc');
      all.push(doc);
    } catch (e) {
      skipped++;
      console.warn('skipping unreadable document', n, e);
    }
  }
  return skipped;
}
export const list = () => [...all].sort((a, b) => (b.open || b.at) - (a.open || a.at));
export const find = id => all.find(d => d.id === id);
export const save = doc => kept.put(`doc/${doc.id}/doc.json`, JSON.stringify(doc));
export async function add({ title, from, source, pages, pictures = [], file }) {
  const doc = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), title, from, source, at: Date.now(), page: 0, pages };
  for (let i = 0; i < pictures.length; i++) if (pictures[i]) await kept.put(`doc/${doc.id}/p${i}.jpg`, pictures[i]);
  if (file) await kept.put(`doc/${doc.id}/file.pdf`, file);
  await save(doc);
  all.push(doc);
  return doc;
}
export async function addPage(doc, page, picture) {
  if (picture) await kept.put(`doc/${doc.id}/p${doc.pages.length}.jpg`, picture);
  doc.pages.push(page);
  await save(doc);
}
export async function remove(id) {
  for (const n of await kept.names()) if (n.startsWith(`doc/${id}/`)) await kept.remove(n);
  all = all.filter(d => d.id !== id);
}
export const picture = async (id, n) => { const b = await kept.get(`doc/${id}/p${n}.jpg`); return b && new Blob([b], { type: 'image/jpeg' }); };
export const setPicture = (id, n, blob) => kept.put(`doc/${id}/p${n}.jpg`, blob);
export const file = id => kept.get(`doc/${id}/file.pdf`);
export const textOf = page => (page.paras || []).map(p => p.t).join('\n');
