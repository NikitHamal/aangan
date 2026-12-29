// The ways in: photos, a PDF, a link, or text. Each makes a document; reading print waits until a page is opened.
import * as docs from './docs.js';
import { place } from './net.js';
import * as tools from './tools.js';
import { langOf, paragraphs, typed } from './page.js';
import { corners, flatten, jpeg } from './scan.js';

const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const short = s => (s.length > 60 ? s.slice(0, 57).replace(/\s+\S*$/, '') + '…' : s);

export async function photos(files) {
  const pictures = [], pages = [];
  for (const f of files) {
    const map = await createImageBitmap(f, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(f));
    const flat = flatten(map, map.width, map.height, corners(map, map.width, map.height));
    pictures.push(await jpeg(flat)); pages.push({ w: flat.width, h: flat.height, state: 'new' });
  }
  return pages.length ? docs.add({ title: '', from: 'scan', pages, pictures }) : null;
}
export const text = (title, body) => docs.add({ title: title || short(typed(body)[0]?.t || ''), from: 'text', pages: chunks(typed(body)).map(paras => ({ paras, state: 'read' })) });

/** Long articles are cut into pages that fit a sitting. */
function chunks(paras) {
  const out = [[]];
  let size = 0;
  for (const p of paras) { if (size > 1400) { out.push([]); size = 0; } out[out.length - 1].push(p); size += p.t.length; }
  return out;
}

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
  const page = doc.pages[n];
  if (page.state === 'read') return page;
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
  if (!doc.title && page.paras.length) doc.title = short((page.paras.find(p => p.t.length > 8) || page.paras[0]).t);
  await docs.save(doc);
  return page;
}
export const nameOf = doc => doc.title || today();

/** An article: the site around it is left out. A web page may not read other sites, so this site's own small service fetches it. */
export async function link(address) {
  let url; try { url = new URL(/^https?:\/\//i.test(address) ? address : 'https://' + address).href; } catch { throw new Error('nolink'); }
  const ask = new URL('api/page', place.base);
  ask.searchParams.set('u', url);
  const r = await fetch(ask);
  if (!r.ok) throw new Error('nolink');
  if (/pdf/.test(r.headers.get('Content-Type') || '')) return fromPdf(new File([await r.blob()], decodeURIComponent(url.split(/[?#]/)[0].split('/').pop()) || 'file.pdf'));
  const page = new DOMParser().parseFromString(await r.text(), 'text/html');
  page.querySelectorAll('script,style,noscript,nav,header,footer,aside,form,iframe,svg,button,figure,[role=navigation],[aria-hidden=true],.reference,.mw-editsection,.navbox,.infobox').forEach(n => n.remove());
  const score = new Map();
  for (const p of page.querySelectorAll('p')) { const size = p.textContent.trim().length; if (size > 40) for (let n = p.parentElement, k = 1; n && k > .2; n = n.parentElement, k /= 2.2) score.set(n, (score.get(n) || 0) + size * k); }
  let main = [...score].sort((a, b) => b[1] - a[1])[0]?.[0];
  // The article may be cut into sections: go up as long as that adds real text
  const sum = n => [...n.querySelectorAll('p')].reduce((a, p) => a + p.textContent.trim().length, 0);
  for (let n = main; n && n !== page.body && (n = n.parentElement);) if (sum(n) > sum(main) * 1.15) main = n;
  const paras = main ? [...main.querySelectorAll('h2,h3,p,li,blockquote')].filter(n => !n.parentElement.closest('li,p')).map(n => n.textContent.replace(/\[\s*[\d०-९]+\s*\]/g, '').replace(/\s+/g, ' ').trim()).filter(t => t.length > 1) : [];
  if (paras.join('').length < 80) throw new Error('empty');
  const title = page.querySelector('meta[property="og:title"]')?.content || page.querySelector('h1')?.textContent || page.title;
  return docs.add({ title: short(title.trim()), from: 'link', source: url, pages: chunks(paras.map(t => ({ t }))).map(paras => ({ paras, state: 'read' })) });
}
