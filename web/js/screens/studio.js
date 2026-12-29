// Studio: people add their language to a book, page by page, in writing or in their own voice.
import * as shelf from '../books.js';
import * as tools from '../tools.js';
import * as sound from '../sound.js';
import { button, choice, el, icon, iconButton, pickFile, saveFile, say, sheet as sheetOf, stagger } from '../ui.js';
import { need } from '../tool-card.js';
import { sizeText, state, t } from '../state.js';
import { download, place } from '../net.js';
import { bookCard, cover, fetchBook, titleOf } from './library.js';

const LANGS = ['thl', 'thr', 'dty', 'bho', 'mai', 'mgp'];
const field = (label, input) => el('label', { class: 'field' }, el('span', {}, label), input);
const doneIn = l => Object.values(l.pages).filter(p => p.text || p.audio).length;

export default async function studio({ id, extra, go, back }) {
  if (id === 'pick') return pick(go, back);
  if (id === 'photo') return photo(go, back);
  if (id === 'new') return begin(extra, location.hash.split('/')[4], go, back);
  const layer = shelf.allLayers().find(l => l.id === id);
  return layer ? edit(layer, +(extra || 1) - 1, go, back) : home(go);
}

function home(go) {
  const work = shelf.allLayers().filter(l => shelf.book(l.book));
  const open = async () => {
    const f = await pickFile('.aangan,application/zip');
    if (!f) return;
    try { const book = await shelf.openShared(await f.arrayBuffer()); say(t('studio.opened')); if (!shelf.isHere(book)) await fetchBook(shelf.book(book)); go('studio', true); } catch (e) { console.error(e); say(t('studio.badfile')); }
  };
  const ways = el('div', { class: 'ways' }, [['read', 'studio.new', () => go('studio/pick')], ['camera', 'studio.photo', () => go('studio/photo')], ['open', 'studio.open', open]].map(([i, k, f]) => el('button', { type: 'button', onclick: f }, icon(i), el('strong', {}, t(k)))));
  const view = el('div', { class: 'page' }, el('header', { class: 'top' }, el('h1', {}, t('studio.title'))), el('p', { class: 'lead' }, t('studio.text')), ways,
    work.length > 0 && el('section', {}, el('h2', {}, t('studio.mine')), el('div', { class: 'list' }, work.map(l => { const b = shelf.book(l.book); return el('button', { type: 'button', onclick: () => go('studio/' + l.id) }, cover(b), el('span', {}, el('strong', {}, titleOf(b)), el('small', {}, `${t(l.lang)} · ${t('studio.progress', { n: doneIn(l), total: b.pages })}`)), icon('next')); }))));
  if (place.school) shared(go).then(list => list && view.append(list));
  return { view, title: t('nav.studio'), shown: () => stagger(ways.children) };
}

/** What teachers have accepted on the school server and this device does not have yet. */
async function shared(go) {
  let rows;
  try { rows = (await (await fetch(new URL('api/layers', place.base))).json()).layers; } catch { return null; }
  rows = rows.filter(r => !shelf.allLayers().some(l => l.id === r.id));
  return rows.length > 0 && el('section', {}, el('h2', {}, t('studio.shared')), el('div', { class: 'list' }, rows.map(r => {
    const b = shelf.book(r.book);
    return el('button', { type: 'button', onclick: async e => {
      e.currentTarget.disabled = true;
      try { await shelf.openShared((await download({ parts: [r.file], size: r.size, sha256: r.sha256 })).buffer); go('studio', true); } catch (x) { console.error(x); say(t('error.net')); }
    } }, b && cover(b), el('span', {}, el('strong', {}, b ? titleOf(b) : r.book), el('small', {}, `${t(r.lang)} · ${r.by} · ${sizeText(r.size)}`)), icon('download'));
  })));
}

function pick(go, back) {
  const books = [...shelf.books()].sort((a, b) => shelf.isHere(b.id) - shelf.isHere(a.id));
  return { title: t('studio.new'), view: el('div', { class: 'page' }, el('header', { class: 'top' }, iconButton('back', t('back'), () => back('studio')), el('h1', {}, t('studio.new'))),
    el('div', { class: 'grid' }, books.map(b => bookCard(b, { direct: true, onopen: () => go('studio/new/' + b.id) })))) };
}

function begin(bookId, asked, go, back) {
  const b = shelf.book(bookId), free = LANGS.filter(l => !b.langs.includes(l));
  let lang = asked || free[0] || LANGS[0];
  const other = el('input', { type: 'text', maxLength: 40, autocomplete: 'off' }), by = el('input', { type: 'text', maxLength: 60, autocomplete: 'name' }), consent = el('input', { type: 'checkbox' });
  const otherField = field(t('studio.langname'), other);
  otherField.hidden = true;
  const check = () => { start.disabled = !(by.value.trim() && consent.checked && (lang !== 'other' || other.value.trim())); };
  const start = button(t('studio.begin'), async () => {
    const layer = { id: 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), book: bookId, lang: lang === 'other' ? other.value.trim() : lang, by: by.value.trim(), consent: true, made: new Date().toISOString().slice(0, 10), pages: {} };
    await shelf.saveLayer(layer);
    go('studio/' + layer.id, true);
  }, { kind: 'gold', disabled: true });
  // A book that already has the language can still be given a voice, so every language is offered
  const langs = choice([...LANGS, 'other'].map(l => ({ value: l, label: l === 'other' ? t('studio.other') : t(l), name: l === 'other' ? t('studio.other') : t(l) })), lang, v => { lang = v; otherField.hidden = v !== 'other'; check(); }, { label: t('studio.language'), kind: 'chips wrap' });
  const form = el('form', { class: 'form', oninput: check, onsubmit: e => { e.preventDefault(); if (!start.disabled) start.click(); } }, el('div', { class: 'field' }, el('span', {}, t('studio.language')), langs), otherField, field(t('studio.speaker'), by), el('label', { class: 'tick' }, consent, el('span', {}, t('studio.consent'))), start);
  return { title: titleOf(b), view: el('div', { class: 'page narrow' }, el('header', { class: 'top' }, iconButton('back', t('back'), () => back('studio')), el('h1', {}, titleOf(b))), form) };
}

/** A text box that can turn Roman letters into Devanagari as each word ends. */
export function writing(value, lang, onchange) {
  let roman = false;
  const choices = el('div', { class: 'choices' });
  const box = el('textarea', { rows: 3, value, lang, 'aria-label': t('studio.write', { lang: t(lang) }), spellcheck: false });
  let ticket = 0;
  box.addEventListener('input', async () => {
    onchange(box.value);
    if (!roman) return;
    const mine = ++ticket, head = box.value.slice(0, box.selectionStart), now = head.match(/[A-Za-z']+$/), ended = head.match(/([A-Za-z']+)([\s.,!?।]+)$/);
    if (ended) {
      const word = await tools.convert(ended[1]).catch(() => ended[1]);
      const from = head.length - ended[0].length;
      if (box.value.slice(from, from + ended[1].length) !== ended[1]) return;
      const caret = box.selectionStart + word.length - ended[1].length;
      box.value = box.value.slice(0, from) + word + box.value.slice(from + ended[1].length);
      box.setSelectionRange(caret, caret);
      choices.replaceChildren(); onchange(box.value);
    } else if (now) {
      const list = await tools.choices(now[0]).catch(() => []);
      if (mine !== ticket) return;
      choices.replaceChildren(...list.map(w => el('button', { type: 'button', lang, onclick: () => {
        const from = box.value.lastIndexOf(now[0], box.selectionStart);
        if (from < 0) return;
        box.value = box.value.slice(0, from) + w + ' ' + box.value.slice(from + now[0].length);
        box.focus(); box.setSelectionRange(from + w.length + 1, from + w.length + 1);
        choices.replaceChildren(); onchange(box.value);
      } }, w)));
    } else choices.replaceChildren();
  });
  const toggle = el('button', { type: 'button', class: 'button small', 'aria-pressed': 'false', onclick: async () => {
    if (!roman && !await need('keys')) return;
    roman = !roman; toggle.setAttribute('aria-pressed', roman); choices.replaceChildren(); if (roman) tools.warm('keys'); box.focus();
  } }, t('studio.roman'));
  return el('div', { class: 'writing' }, box, el('div', { class: 'under' }, choices, toggle));
}

async function edit(layer, page, go, back) {
  const info = shelf.book(layer.book);
  if (!shelf.isHere(layer.book) && !await fetchBook(info)) { go('studio', true); return home(go); }
  const book = await shelf.open(layer.book), total = book.pages.length, body = el('div', { class: 'edit' }), langName = t(layer.lang);
  let recorder = null, timer = 0, draft = null;
  const flush = async () => { clearTimeout(timer); if (draft) { draft = null; await shelf.saveLayer(layer); } };
  const put = change => { layer.pages[page] = { ...(layer.pages[page] || { text: '', audio: false }), state: 'draft', checkedBy: '', ...change }; };
  const count = el('span', { class: 'count' }), meter = el('i', { class: 'line-part' });

  function draw() {
    const p = book.pages[page], mine = layer.pages[page] || {}, given = p.text[layer.lang];
    count.textContent = t('reader.page', { n: page + 1, total }); meter.style.setProperty('--part', doneIn(layer) / total);
    const status = el('small', { class: 'status' }), drawStatus = () => { const m = layer.pages[page]; status.textContent = !m || (!m.text && !m.audio) ? '' : m.state === 'checked' ? t('studio.checked', { name: m.checkedBy }) : t('studio.draft'); status.dataset.ok = m?.state === 'checked' ? 'yes' : ''; tick.hidden = !m || (!m.text && !m.audio) || m.state === 'checked'; };
    const tick = button(t('studio.check'), () => {
      const who = el('input', { type: 'text', maxLength: 60 }), ok = button(t('save'), async () => {
        const name = who.value.trim();
        if (!name) return;
        if (name.toLowerCase() === layer.by.toLowerCase()) return say(t('studio.same'));
        await flush();
        layer.pages[page] = { ...layer.pages[page], state: 'checked', checkedBy: name };
        await shelf.saveLayer(layer); box.close(); drawStatus();
      }, { kind: 'gold' });
      const box = sheetOf(t('studio.check'), field(t('studio.checker'), who), el('div', { class: 'actions' }, ok));
    }, { icon: 'check' });
    tick.className = 'button small';
    const play = button(t('studio.play'), async () => sound.playFile(await shelf.readSound(layer, page)), { icon: 'play' });
    play.hidden = !mine.audio;
    const record = button(t(mine.audio ? 'studio.rerecord' : 'studio.record'), async () => {
      if (recorder) {
        const wave = recorder.stop(), here = page;
        recorder = null;
        record.classList.remove('on');
        if (wave.length > 4000) { await shelf.saveSound(layer, here, sound.toWav(wave)); put({ audio: true }); await shelf.saveLayer(layer); }
        play.hidden = !layer.pages[page]?.audio; record.lastChild.textContent = t(play.hidden ? 'studio.record' : 'studio.rerecord'); drawStatus();
        return;
      }
      try { recorder = await sound.record({ onLevel: v => record.style.setProperty('--loud', v) }); } catch { return say(t('mic.denied')); }
      record.classList.add('on'); record.lastChild.textContent = t('studio.stop');
    }, { icon: 'mic' });
    record.className = 'button aloud';
    const src = book.picture(page);
    body.replaceChildren(src && el('img', { src, alt: '' }) || '', el('div', { class: 'desk' },
      Object.entries(p.text).filter(([l]) => l !== layer.lang).map(([l, x]) => el('div', { class: 'given', lang: l }, el('small', {}, t(l)), el('p', {}, x))),
      given ? el('div', { class: 'given strong', lang: layer.lang }, el('small', {}, langName), el('p', {}, given))
        : el('div', {}, el('small', {}, t('studio.write', { lang: langName })), writing(mine.text || '', layer.lang, text => { put({ text: text.trim() ? text : '' }); draft = true; drawStatus(); clearTimeout(timer); timer = setTimeout(flush, 500); })),
      el('div', { class: 'actions' }, record, play), el('div', { class: 'actions' }, status, tick)));
    drawStatus();
    before.style.visibility = page ? 'visible' : 'hidden'; after.style.visibility = page < total - 1 ? 'visible' : 'hidden';
  }
  const turn = async way => { if (page + way < 0 || page + way >= total) return; if (recorder) { recorder.stop(); recorder = null; } sound.stop(); await flush(); page += way; draw(); };
  const before = iconButton('back', t('back'), () => turn(-1), { class: 'icon-button round' }), after = iconButton('next', t('next'), () => turn(1), { class: 'icon-button round' });
  const share = button(t('studio.save'), async () => { await flush(); saveFile(await shelf.shareLayer(layer), `${titleOf(info).replace(/[\\/:*?"<>|\s]+/g, '-')}-${layer.lang}.aangan`); }, { icon: 'share' });
  const send = place.school && button(t('studio.send'), async () => {
    await flush();
    try { const r = await fetch(new URL('api/layers', place.base), { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: await shelf.shareLayer(layer) }); if (!r.ok) throw new Error(r.status); say(t('studio.sent')); } catch { say(t('set.server.bad')); }
  }, { icon: 'share' });
  const remove = iconButton('trash', t('studio.delete'), () => {
    const box = sheetOf(t('studio.delete'), el('p', { class: 'lead' }, `${titleOf(info)} · ${langName}`), el('div', { class: 'actions' }, button(t('studio.delete'), async () => { draft = null; clearTimeout(timer); await shelf.removeLayer(layer.id); box.close(); go('studio', true); }, { kind: 'danger' }), button(t('cancel'), () => box.close())));
  });
  const view = el('div', { class: 'studio' }, el('header', {}, iconButton('close', t('close'), () => back('studio')), el('strong', {}, `${titleOf(info)} · ${langName}`), count, remove, meter), body, el('footer', {}, before, el('div', { class: 'actions' }, share, send), after));
  draw();
  return { view, full: true, title: titleOf(info), close() { recorder?.stop(); recorder = null; sound.stop(); flush(); book.close(); } };
}

/** A photo of a textbook page becomes a lesson that a teacher can then write in the home language. */
function photo(go, back) {
  const body = el('div', { class: 'form' });
  const choose = async () => {
    const file = await pickFile('image/*');
    if (!file || !await need('eye')) return;
    let bitmap;
    try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file)); } catch { return say(t('studio.photo.none')); }
    const k = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height)), w = Math.round(bitmap.width * k), h = Math.round(bitmap.height * k);
    const canvas = el('canvas', { width: w, height: h }), c = canvas.getContext('2d', { willReadFrequently: true });
    c.drawImage(bitmap, 0, 0, w, h);
    const frame = el('div', { class: 'scan busy' }, canvas), status = el('p', { class: 'lead', 'aria-live': 'polite' }, t('studio.photo.reading'));
    body.replaceChildren(frame, status);
    let lines = [];
    try { lines = await tools.readPage(c.getImageData(0, 0, w, h).data.buffer, w, h); } catch (e) { console.error(e); }
    frame.classList.remove('busy');
    if (!lines.length) { status.textContent = t('studio.photo.none'); body.append(button(t('studio.photo.pick'), choose, { icon: 'camera', kind: 'gold' })); return; }
    frame.append(...lines.map((l, i) => el('i', { style: { left: l.b[0] / w * 100 + '%', top: l.b[1] / h * 100 + '%', width: l.b[2] / w * 100 + '%', height: l.b[3] / h * 100 + '%', '--n': i } })));
    const title = el('input', { type: 'text', maxLength: 80, value: lines[0].t.slice(0, 80) });
    let text = lines.map(l => l.t).join('\n');
    const save = button(t('studio.photo.save'), async () => {
      const jpeg = await new Promise(r => canvas.toBlob(r, 'image/jpeg', .8));
      const id = await shelf.addOwn({ title: title.value.trim() || t('studio.photo'), picture: new Uint8Array(await jpeg.arrayBuffer()), w, h, text });
      go('studio/new/' + id, true);
    }, { kind: 'gold' });
    body.replaceChildren(frame, el('div', { class: 'form' }, field(t('studio.photo.title'), title), writing(text, 'ne', x => { text = x; }), save));
  };
  body.append(el('p', { class: 'lead' }, t('tool.eye.text')), button(t('studio.photo.pick'), choose, { icon: 'camera', kind: 'gold' }));
  return { title: t('studio.photo'), view: el('div', { class: 'page narrow' }, el('header', { class: 'top' }, iconButton('back', t('back'), () => back('studio')), el('h1', {}, t('studio.photo'))), body) };
}
