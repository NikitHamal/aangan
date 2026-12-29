// What the teacher does in the app when it uses a tool. Every answer is short text or data for the model.
// The names and their meaning stand in core/js/teacher.js. Deleting and downloading always ask the reader.
import * as docs from './docs.js';
import * as bring from './bring.js';
import * as dict from './dict.js';
import * as words from './words.js';
import * as tools from './tools.js';
import * as jobs from './jobs.js';
import { shrink } from './call-sound.js';
import { langOf, matched, sentences, typed, words as wordsOf } from '../engine/shared/page.js';
import { found, places } from '../engine/shared/online.js';
import { translate, way } from './translate.js';
import * as list from './found.js';
import * as sound from './sound.js';
import { button, el, sheet } from './ui.js';
import { need } from './tool-card.js';
import { set, state, t } from './state.js';

/** app.js fills these in: go(path) opens a screen, screen() is what is open: { name, page? }. */
export const app = { go: () => {}, screen: () => ({ name: 'pages' }) };
let last = null;  // the page that was open last, so that "this page" still means something on another screen
export const opened = (doc, n) => { last = { id: doc.id, n }; };
const pageNow = () => { const p = app.screen().page; if (p) return { doc: p.doc, n: p.n, api: p }; const doc = last && docs.find(last.id); return doc ? { doc, n: Math.min(last.n, doc.pages.length - 1) } : null; };
const cut = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);
const numbered = (p, most = 9000) => { let left = most; return (p.paras || []).map((x, i) => { const s = left > 0 ? cut(x.t, left) : ''; left -= s.length; return s && { paragraph: i + 1, text: s, ...(x.tr && { translation: cut(x.tr, 600) }) }; }).filter(Boolean); };
const about = (doc, n) => ({ id: doc.id, title: bring.nameOf(doc), kind: { scan: 'scan', pdf: 'PDF', link: 'web article', text: 'text' }[doc.from] || doc.from, page: n + 1, pages: doc.pages.length });

/** One line for the start of a conversation. */
export function now() {
  const p = pageNow(), d = new Date();
  return `${d.toDateString()}, ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}. The reader is on the screen "${app.screen().name}".` + (p ? ` ${p.api ? 'Open' : 'Last opened'}: "${bring.nameOf(p.doc)}", page ${p.n + 1} of ${p.doc.pages.length}, id ${p.doc.id}.` : ' No page was opened yet.') + ` ${docs.list().length} documents, ${words.list().length} saved words.`;
}
class Sorry extends Error {}
const which = (id, page) => {
  const here = pageNow(), doc = id ? docs.find(id) : here?.doc;
  if (!doc) throw new Sorry(id ? 'No document has this id. Use list_pages.' : 'No page is open. Use list_pages and open_page.');
  const n = page ? page - 1 : here?.doc === doc ? here.n : doc.page || 0;
  if (!doc.pages[n]) throw new Sorry(`It has ${doc.pages.length} pages.`);
  return { doc, n };
};
/** Shows a page and waits until its text is there. */
async function onScreen(id, page) {
  const { doc, n } = which(id, page);
  let p = app.screen().page;
  if (p?.doc !== doc || p.n !== n) { app.go(`page/${doc.id}/${n + 1}`); for (let i = 0; i < 60 && !((p = app.screen().page)?.doc === doc && p.n === n); i++) await new Promise(r => setTimeout(r, 50)); }
  if (p?.doc !== doc) throw new Sorry('The page did not open.');
  if (await Promise.race([p.ready, new Promise(r => setTimeout(r, 25000, 'slow'))]) === 'slow') throw new Sorry('The page is still being read. Try again in a moment.');
  if (doc.pages[p.n].state !== 'read') throw new Sorry('The page is open but not read yet. It needs the page reader (get_tool eye).');
  return p;
}
const para = (p, i) => { const x = p.doc.pages[p.n].paras[i - 1]; if (!x) throw new Sorry(`The page has ${p.doc.pages[p.n].paras.length} paragraphs.`); return x; };
const confirm = (title, body, yes) => { let ok = false; const b = sheet(title, el('p', { class: 'lead' }, body), el('div', { class: 'actions' }, button(yes, () => { ok = true; b.close(); }, { kind: 'danger' }), button(t('cancel'), () => b.close()))); return b.done.then(() => ok); };
const TOOLS = ['eye', 'voice', 'ear', 'keys', 'ne-en', 'en-ne', 'dict'];
/** Makes sure that one of our own models is here, or says honestly why not. */
async function own(id) {
  if (await tools.has(id)) return;
  try { await tools.list(); } catch { throw new Sorry('It could not be downloaded: the site that Aangan downloads from does not answer. Tell the reader that, and help without it.'); }
  if (!await need(id)) throw new Sorry('It is not downloaded yet: the reader closed the question, or the download did not finish. Without it this cannot be done.');
}
/** Asks for files. A browser opens its file window only after a tap, so there is a button to press. */
async function choose(title, accept, multiple) {
  let files = [];
  const input = el('input', { type: 'file', accept, multiple, hidden: true, onchange: () => { files = [...input.files]; if (files.length) box.close(); } }), box = sheet(title, input, el('div', { class: 'actions' }, button(t('ask.choose'), () => input.click(), { kind: 'gold', icon: accept === 'image/*' ? 'image' : 'file' }), button(t('cancel'), () => box.close())));
  await box.done;
  return files;
}
let offered = [];  // what was found last, so that one can be opened by its number
const offer = (r, hands) => { if (r.results?.length) { offered = r.results; hands.found(offered); } return r; };
const running = () => jobs.list().map(j => ({ work: j.kind, of: j.name(), done: j.kind === 'download' ? Math.round(j.done * 100) + '%' : `${Math.floor(j.done)} of ${j.total}`, state: j.state }));

const DO = {
  async look() {
    const p = pageNow(), s = app.screen(), here = [];
    for (const id of TOOLS) if (await tools.has(id)) here.push(id);
    return { screen: s.name, ...(p && { [p.api ? 'open_page' : 'last_page']: { ...about(p.doc, p.n), read: p.doc.pages[p.n].state === 'read', paragraphs: numbered(p.doc.pages[p.n], 3500), ...(p.doc.pages[p.n].note && { note: p.doc.pages[p.n].note }) } }), work: running(), downloaded: here, not_downloaded: TOOLS.filter(x => !here.includes(x)), words_due: words.due().length, settings: { language: state.app, theme: state.theme, slow_voice: state.slow, online_translation: state.online } };
  },
  async go({ screen }) { app.go({ practice: 'words/practise' }[screen] || screen); return 'Opened.'; },
  async list_pages({ search }) {
    const want = (search || '').toLowerCase().split(/\s+/).filter(Boolean);
    const all = docs.list().filter(d => { const s = (bring.nameOf(d) + ' ' + d.pages.map(docs.textOf).join(' ')).toLowerCase(); return want.every(w => s.includes(w)); });
    return { documents: all.slice(0, 30).map(d => ({ ...about(d, d.page || 0), starts: cut(docs.textOf(d.pages[0] || {}), 90) })), total: all.length };
  },
  async open_page({ id, page }) { const p = await onScreen(id, page); return { ...about(p.doc, p.n), paragraphs: numbered(p.doc.pages[p.n], 5000) }; },
  async read_page({ id, page }) {
    const { doc, n } = which(id, page);
    if (!await bring.read(doc, n)) throw new Sorry('This page is not read yet. It needs the page reader (get_tool eye).');
    return { ...about(doc, n), paragraphs: numbered(doc.pages[n]), ...(doc.pages[n].note && { note: doc.pages[n].note }) };
  },
  async see_page() {
    const { doc, n } = which(), b = await docs.picture(doc.id, n);
    if (!b) throw new Sorry('This page has text only.');
    const map = await createImageBitmap(b);
    return { result: 'The picture follows.', image: await shrink(map, map.width, map.height, 1024) };
  },
  async show({ paragraph, words }) { const p = await onScreen(); para(p, paragraph); return p.show(paragraph - 1, words) ? 'Marked.' : 'Marked the paragraph. Those words are not in it.'; },
  async read_aloud({ from = 1, only, stop }, hands) {
    if (stop) { app.screen().page?.stop(); return 'Stopped.'; }
    const p = await onScreen(); para(p, from);
    await own('voice');
    return (await hands.hold(() => p.hear(from - 1, !!only))) ? 'Done.' : 'It was stopped.';
  },
  async translate_page({ on }) { const p = await onScreen(); await p.both(!!on); return on ? { translations: numbered(p.doc.pages[p.n]).map(x => x.translation || '') } : 'Hidden.'; },
  async new_page({ title, text }) { const d = await bring.text(String(title), String(text)); app.go('page/' + d.id); return about(d, 0); },
  async find_online(x, hands) { return offer(found(x, await bring.gather(places(x))), hands); },
  async open_link({ address, result }, hands) {
    const to = result ? offered[result - 1]?.address : address;
    if (!to) throw new Sorry(result ? `There are ${offered.length} results. Use find_online first.` : 'Give an address or the number of a result.');
    let front, d;
    try { d = await bring.link(String(to), x => { front = x; }); } catch (e) { console.warn(e); throw new Sorry(e.message === 'empty' ? 'The page came, but there is no article on it that can be read.' : 'This address did not answer.'); }
    if (front) return { note: 'This page only leads to articles. These are its headlines; open one of them.', ...offer(front, hands) };
    list.hide(); app.go('page/' + d.id);
    return { ...about(d, 0), paragraphs: numbered(d.pages[0], 4000) };
  },
  async scan(_, hands) {
    await own('eye');
    const seen = await hands.picture(), files = seen ? [seen] : await choose(t('ask.photo'), 'image/*', true);
    if (!files.length) return 'The reader chose no photo.';
    const d = await bring.photos(files, { review: !seen });
    if (!d) return 'The reader chose no photo.';
    const p = await bring.read(d, 0);
    if (!p.paras.length) { await docs.remove(d.id); throw new Sorry('No print could be read in the picture. Ask them to come closer, hold still and use more light.'); }
    // While the camera is on the call stays on the screen, or the camera would close
    if (!(seen && hands.live)) app.go('page/' + d.id); else opened(d, 0);
    return { ...about(d, 0), paragraphs: numbered(p), ...(seen && hands.live && { note: 'It is kept as a page. open_page shows it.' }) };
  },
  async add_file() {
    const files = await choose(t('ask.file'), 'application/pdf,image/*,text/plain,.txt,.md', true);
    if (!files.length) return 'The reader chose nothing.';
    let d; try { d = await bring.files(files); } catch (e) { console.warn(e); throw new Sorry('This file could not be read.'); }
    if (!d) return 'The reader chose nothing.';
    app.go('page/' + d.id);
    return { ...about(d, 0), ...(d.pages[0].state === 'read' ? { paragraphs: numbered(d.pages[0], 4000) } : { note: 'It is open. read_page gives its text.' }) };
  },
  async say({ text, slow }, hands) {
    await own('voice');
    const all = typed(cut(String(text), 3000)).flatMap(x => sentences(x.t)), make = s => s && tools.say(s, langOf(s), slow || state.slow ? .8 : 1);
    if (!all.length) throw new Sorry('There was nothing to say.');
    // The next sentence is made while this one is heard
    return (await hands.hold(async () => { let next = make(all[0]); for (let i = 0; i < all.length; i++) { const now = await next; next = make(all[i + 1]); next?.catch?.(() => {}); if (!await sound.playSpeech(now)) return false; } return true; })) ? 'Said.' : 'It was stopped.';
  },
  async listen({ expected }, hands) {
    await own('ear'); tools.warm('ear');
    const wave = await hands.listen();
    if (typeof wave === 'string') throw new Sorry(wave);
    const list = wordsOf(String(expected || '')), r = wave.length > 5000 ? await tools.follow(wave, list.join(' ').replace(/\u00a0/g, ' ')) : null;
    if (!r?.text) return 'Nothing could be heard.';
    if (!list.length) return { heard: r.text };
    return { heard: r.text, ...matched(list, r.heard) };
  },
  async translate_text({ text }) {
    const from = langOf(String(text));
    if (!await way(from)) { try { await tools.list(); } catch { throw new Sorry('The translator could not be downloaded: the site that Aangan downloads from does not answer. Translate it yourself and say so.'); } if (!await app.canTranslate(from)) throw new Sorry('The reader chose no way to translate. Translate it yourself and say so.'); }
    const out = []; for (const x of typed(cut(String(text), 4000))) out.push((await translate(x.t, langOf(x.t))).text);
    return { translation: out.join('\n\n') };
  },
  async to_nepali({ text }) { await own('keys'); const out = []; for (const line of cut(String(text), 2000).split('\n')) out.push(line.trim() ? await tools.convert(line) : ''); return { nepali: out.join('\n') }; },
  async camera({ on }, hands) {
    if (!on) { await hands.camera(false); return 'The camera is off.'; }
    let ok = false; const box = sheet(t('ask.camera'), el('div', { class: 'actions' }, button(t('ask.camera.on'), () => { ok = true; box.close(); }, { kind: 'gold', icon: 'camera' }), button(t('cancel'), () => box.close())));
    await box.done;
    if (!ok) return 'The reader kept the camera off.';
    if (app.screen().name !== 'call') { app.go('call'); await new Promise(r => setTimeout(r, 600)); }
    return (await hands.camera(true)) ? 'The camera is on. A picture comes to you every second.' : 'The camera could not be opened.';
  },
  async note({ text, add }) { const { doc, n } = which(), p = doc.pages[n]; p.note = add && p.note ? p.note + '\n' + text : String(text); await docs.save(doc); app.screen().page?.redraw(); return 'Written.'; },
  async correct({ paragraph, text }) { const p = await onScreen(), x = para(p, paragraph), all = p.doc.pages[p.n].paras; all.splice(paragraph - 1, 1, ...typed(String(text)).map((y, i) => (i ? y : { ...y, b: x.b }))); await docs.save(p.doc); p.redraw(); return 'Corrected.'; },
  async look_up({ word }) {
    if (!await dict.here()) throw new Sorry('The dictionary is not downloaded (get_tool dict). Explain it yourself.');
    const r = await dict.look(String(word));
    return r ? { word: r.word, meanings: r.rows.slice(0, 6).map(x => ({ word: x.word, part: x.part, means: x.means.slice(0, 5) })) } : 'Not in the dictionary.';
  },
  async save_word({ word, meaning, sentence }) { await words.add({ word: String(word), means: String(meaning || ''), sentence: sentence || '', lang: langOf(String(word)) }); return 'Saved.'; },
  async forget_word({ word }) { if (!words.has(word)) throw new Sorry('It is not among the saved words.'); await words.remove(word); return 'Removed.'; },
  async list_words() { return { words: words.list().slice(0, 80).map(w => ({ word: w.word, meaning: w.means })), due: words.due().map(w => w.word) }; },
  async work({ do: what, id }) {
    if (what === 'read_all' || what === 'translate_all') {
      const { doc } = which(id);
      if (doc.from !== 'pdf' && doc.pages.some(p => p.state !== 'read') && !await need('eye', true)) return 'The reader did not download the page reader.';
      if (what === 'translate_all' && !await app.canTranslate(langOf(docs.textOf(doc.pages.find(p => p.paras?.length) || {})), true)) return 'The reader chose no way to translate.';
      return (what === 'read_all' ? jobs.readAll(doc) : jobs.translateAll(doc)) ? 'Started. It goes on in the background.' : 'Nothing was left to do.';
    }
    const all = jobs.list(); if (!all.length) return 'Nothing is running.';
    all.forEach(j => ({ pause: j.pause, continue: j.resume, cancel: j.cancel }[what] || (() => {}))());
    return running();
  },
  async get_tool({ tool }) { if (!TOOLS.includes(tool)) throw new Sorry('There is no such tool.'); await own(tool); return 'Downloaded.'; },
  async set({ setting, value }) {
    const on = /^(on|true|yes)$/i.test(value), change = { language: { app: value }, theme: { theme: value }, slow_voice: { slow: on }, online_translation: { online: on } }[setting];
    if (!change || (setting === 'language' && !['ne', 'en'].includes(value)) || (setting === 'theme' && !['auto', 'light', 'dark'].includes(value))) throw new Sorry('There is no such setting or value.');
    set(change); return 'Changed.';
  },
  async rename_page({ title }) { const { doc } = which(); doc.title = cut(String(title), 80); await docs.save(doc); app.screen().page?.redraw(); return 'Renamed.'; },
  async delete_page({ id }) { const { doc } = which(id); if (!await confirm(t('page.delete'), bring.nameOf(doc), t('delete'))) return 'The reader kept it.'; const open = app.screen().page?.doc === doc; await docs.remove(doc.id); if (last?.id === doc.id) last = null; if (open) app.go('pages'); return 'Deleted.'; },
  async board(x, hands) { return hands.board('board', x); },
  async draw(x, hands) { return hands.board('draw', x); },
  async end_call(_, hands) { hands.end(); return 'Say goodbye.'; },
};
/** Uses a tool. Always answers, also when something went wrong: { result, image? }. */
export async function act(name, args, hands) {
  try { if (!DO[name]) throw new Sorry('There is no such tool.'); const r = await DO[name](args || {}, hands); return r?.image ? r : { result: r }; }
  catch (e) { if (!(e instanceof Sorry)) console.error(e); return { result: { error: e instanceof Sorry ? e.message : 'It did not work.' } }; }
}
