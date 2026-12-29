// The ways in: photos, a PDF, a link, or text. Each makes a document; reading print waits until a page is opened.
import * as docs from './docs.js';
import { place } from './net.js';
import * as tools from './tools.js';
import { chunks, langOf, paragraphs, short, titleOf, typed } from '../engine/shared/page.js';
import { article } from '../engine/shared/article.js';
import { front } from '../engine/shared/online.js';
import { decodeBlob, flatten, jpeg } from './scan.js';
import { makeItem, reflattenItem, releaseItem, reviewSheet } from './review.js';
import { pickFile } from './ui.js';

const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

async function photoItem(file) {
  const img = await decodeBlob(file);
  try {
    return await makeItem(img, img.width || img.naturalWidth, img.height || img.naturalHeight);
  } finally { img.close?.(); }
}

export async function photos(files, { review = true } = {}) {
  const items = [];
  try {
    for (const f of files) items.push(await photoItem(f));
    if (!items.length) return null;
    if (review) {
      const ok = await reviewSheet({
        items,
        index: 0,
        mode: 'import',
        onRetake: async () => {
          const replacement = await pickFile('image/*');
          return replacement ? photoItem(replacement) : null;
        },
      });
      if (!ok || !items.length) return null;
    }
    for (const item of items) await reflattenItem(item);
    const pages = items.map(({ w, h }) => ({ w, h, state: 'new' }));
    const pictures = items.map(x => x.picture);
    return docs.add({ title: '', from: 'scan', pages, pictures });
  } finally {
    items.forEach(releaseItem);
  }
}
export const text = (title, body) => docs.add({ title: title || short(typed(body)[0]?.t || ''), from: 'text', pages: chunks(typed(body)).map(paras => ({ paras, state: 'read' })) });

let pdf;
const pdfjs = () => (pdf ??= import('../engine/pdf/pdf.min.mjs').then(m => { m.GlobalWorkerOptions.workerSrc = new URL('../engine/pdf/pdf.worker.min.mjs', import.meta.url).href; return m; }));
const opened = new Map();
async function openPdf(id) {
  if (!opened.has(id)) { opened.clear(); opened.set(id, (async () => (await pdfjs()).getDocument({ data: new Uint8Array(await docs.file(id)), isEvalSupported: false }).promise)()); }
  return opened.get(id);
}
export async function fromPdf(file) {
  const data = await file.arrayBuffer(), book = await (await pdfjs()).getDocument({ data: new Uint8Array(data.slice(0)), isEvalSupported: false }).promise;
  return docs.add({ title: short(file.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ')), from: 'pdf', file: new Uint8Array(data), pages: Array.from({ length: book.numPages }, () => ({ state: 'new' })) });
}

const COMMON = /\b(the|and|of|to|in|is|are|for|that|with|this|you|on|as)\b/gi;
/** The text inside a PDF page, if it can be trusted. Nepali typed in old fonts such as Preeti looks like English letters and is not. */
async function insideText(page, view) {
  const { items } = await page.getTextContent(), lines = [];
  for (const i of items) {
    if (!i.str.trim()) continue;
    const [, , , d, x, y] = i.transform, h = Math.abs(d) || i.height || 10, top = view.height / view.scale - y - h * .8, last = lines[lines.length - 1];
    if (last && Math.abs(last.b[1] - top) < h * .5 && x >= last.b[0]) { last.t += (x - (last.b[0] + last.b[2]) > h * .2 ? ' ' : '') + i.str; last.b[2] = x + i.width - last.b[0]; } else lines.push({ t: i.str, c: 1, b: [x, top, i.width, h] });
  }
  const all = lines.map(l => l.t).join(' ');
  if (all.length < 40) return null;
  const good = langOf(all) === 'ne' ? !/[\uE000-\uF8FF]/.test(all) : (all.match(COMMON) || []).length / all.split(/\s+/).length > .08;
  return good ? lines.map(l => ({ ...l, b: l.b.map(v => v * view.scale) })) : null;
}

/** Gives a page its picture and its text. Returns the page, or null when the page reader is needed and is not here. */
export async function read(doc, n, onPicture = () => {}, onLines = () => {}) {
  if (doc.pages[n].state === 'read') return doc.pages[n];
  // Asked twice, by the open page and by work in the background, it is read once and both hear of it
  const key = doc.id + '/' + n, now = (reading[key] ??= { who: [], page: null });
  now.who.push({ onPicture, onLines });
  now.page ??= readNow(doc, n, () => now.who.forEach(w => w.onPicture()), (...x) => now.who.forEach(w => w.onLines(...x))).finally(() => { delete reading[key]; });
  return now.page;
}
const reading = {};
async function readNow(doc, n, onPicture, onLines) {
  const page = doc.pages[n];
  let canvas, lines = null;
  if (doc.from === 'pdf') {
    const p = await (await openPdf(doc.id)).getPage(n + 1), one = p.getViewport({ scale: 1 }), view = p.getViewport({ scale: 1700 / Math.max(one.width, one.height) });
    canvas = document.createElement('canvas'); canvas.width = Math.round(view.width); canvas.height = Math.round(view.height);
    await p.render({ canvasContext: canvas.getContext('2d', { willReadFrequently: true }), viewport: view }).promise;
    page.w = canvas.width; page.h = canvas.height;
    if (!await docs.picture(doc.id, n)) await docs.setPicture(doc.id, n, await jpeg(canvas));
    lines = await insideText(p, view);
  }
  onPicture();
  if (!lines) {
    if (!await tools.has('eye')) return null;
    if (!canvas) { const map = await createImageBitmap(await docs.picture(doc.id, n)); canvas = flatten(map, map.width, map.height); page.w = canvas.width; page.h = canvas.height; }
    lines = await tools.readPage(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.buffer, canvas.width, canvas.height, onLines);
  }
  page.paras = paragraphs(lines);
  page.state = 'read';
  if (!doc.title && page.paras.length) doc.title = titleOf(page.paras);
  await docs.save(doc);
  return page;
}
/** Files of any kind that can be read. Several photos become one document. Gives the last one. */
export async function files(all) {
  if (all.length && all.every(f => /^image\//.test(f.type))) return photos(all);
  let doc = null;
  for (const f of all) doc = /pdf$/i.test(f.type || f.name) ? await fromPdf(f) : /^image\//.test(f.type) ? await photos([f]) : await text(f.name.replace(/\.\w+$/, ''), await f.text());
  return doc;
}
export const nameOf = doc => doc.title || today();

/** A web page may not read other sites, so this site's own small service fetches the page. Wikipedia lets itself be read. */
const ask = url => { if (/^https:\/\/\w+\.wikipedia\.org\/.*origin=\*/.test(url)) return fetch(url, { referrerPolicy: 'no-referrer' }); const to = new URL('api/page', place.base); to.searchParams.set('u', url); return fetch(to); };
/** The text at each of these places, or '' where nothing answered in time: core/js/online.js says which. */
export const gather = places => Promise.all(places.map(async p => {
  for (const url of [p.url, p.or]) if (url) try { const text = await Promise.race([ask(url).then(r => (r.ok ? r.text() : '')), new Promise(r => setTimeout(r, 12000, ''))]); if (text) return { name: p.name, url, text: text.slice(0, 4e5) }; } catch (e) { console.warn(e); }
  return { name: p.name, url: p.url, text: '' };
}));
/** An article: the site around it is left out. With onFront, a page that only leads to articles gives its headlines to that, and makes no document. */
export async function link(address, onFront) {
  let url; try { url = new URL(/^https?:\/\//i.test(address) ? address : 'https://' + address).href; } catch { throw new Error('nolink'); }
  const r = await ask(url);
  if (!r.ok) throw new Error('nolink');
  if (/pdf/.test(r.headers.get('Content-Type') || '')) return fromPdf(new File([await r.blob()], decodeURIComponent(url.split(/[?#]/)[0].split('/').pop()) || 'file.pdf'));
  const html = await r.text(), list = onFront && front(html, url), found = !list && article(html);
  if (list) { onFront(list); return null; }
  if (!found) throw new Error('empty');
  return docs.add({ title: short(found.title), from: 'link', source: url, pages: chunks(found.paras.map(t => ({ t }))).map(paras => ({ paras, state: 'read' })) });
}
