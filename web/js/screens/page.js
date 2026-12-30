// A page: read it, hear it, see it in the other language, look up its words, and read it back.
import * as docs from '../docs.js';
import * as bring from '../bring.js';
import * as tools from '../tools.js';
import * as sound from '../sound.js';
import { translate, tool, way, target } from '../translate.js';
import { langOf, sentences, typed, words } from '../../engine/shared/page.js';
import { buttonOf, idle, playback } from '../../engine/shared/playback.js';
import { button, calm, el, icon, iconButton, move, say, sheet, saveFile } from '../ui.js';
import { need } from '../tool-card.js';
import { writing } from '../writing.js';
import { wordCard } from '../word-card.js';
import { playWords } from '../samples.js';
import * as jobs from '../jobs.js';
import * as hands from '../hands.js';
import { set, site, sizeText, state, t } from '../state.js';

hands.app.canTranslate = canTranslate;

/** Lets the reader choose how to translate, the first time. */
export async function canTranslate(from, patient) {
  if (await way(from)) return true;
  const info = (await tools.list()).find(x => x.id === tool(from));
  let ok = false;
  const box = sheet(t('tr.title'), el('div', { class: 'two-ways' },
    el('button', { type: 'button', onclick: async () => { box.close(); ok = await need(tool(from), patient); done(); } }, icon('download'), el('strong', {}, t('tr.device')), el('span', {}, t('tr.device.text', { size: sizeText(info.size) }))),
    el('button', { type: 'button', onclick: () => { set({ online: true }); ok = true; box.close(); done(); } }, icon('link'), el('strong', {}, t('tr.net')), el('span', {}, t('tr.net.text')))));
  let done;
  const chosen = new Promise(r => { done = r; });
  box.addEventListener('close', () => setTimeout(() => { if (!document.querySelector('dialog[open]') && !jobs.find('download', tool(from))) done(); }, 50));
  await chosen;
  return ok;
}

export default async function page({ id, extra, go, back }) {
  const doc = docs.find(id);
  if (!doc) throw new Error('no such document');
  let n = Math.max(0, Math.min(doc.pages.length - 1, (extra ? +extra : (doc.page || 0) + 1) - 1)), blocks = [], playing = 0, url = '', over = false, stopWalk = null;
  const now = () => doc.pages[n];
  const picture = el('div', { class: 'picture' }), text = el('div', { class: 'text', tabIndex: -1 }), count = el('span', { class: 'count', 'aria-live': 'polite' }), title = el('strong', {}, bring.nameOf(doc));
  const act = (i, key, f) => el('button', { type: 'button', class: 'act', onclick: f }, el('span', {}, icon(i)), el('b', {}, t(key)));

  // Hearing
  let pb = idle(), cached = null, remain = Infinity;
  const syncListen = () => { const b = buttonOf(pb); listen.classList.toggle('on', b.active); listen.querySelector('span').replaceChildren(icon(b.icon)); listen.lastChild.textContent = t(b.label); };
  const clearMarks = () => { view.querySelectorAll('.now,.paused,.paused-sent').forEach(x => x.classList.remove('now', 'paused', 'paused-sent')); };
  const stop = () => { playing++; stopWalk?.(); stopWalk = null; sound.stop(); cached = null; remain = Infinity; pb = playback(pb, { type: 'reset' }); syncListen(); clearMarks(); };
  const mark = (b = null, span = null) => { clearMarks(); span?.classList.add('now'); if (b) { b.box?.classList.add('now'); (span || b.view).scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); } };
  const markPaused = (sentenceIndex, wordIndex) => {
    clearMarks();
    const s = blocks.flatMap(b => b.sents.map(x => ({ b, ...x })))[sentenceIndex];
    if (!s) return;
    s.spans.forEach(x => x.classList.add('paused-sent'));
    s.spans[Math.max(0, Math.min(wordIndex, s.spans.length - 1))]?.classList.add('paused');
    s.b.box?.classList.add('paused');
  };
  const pause = () => {
    if (pb.status !== 'playing') return;
    playing++; stopWalk?.(); stopWalk = null; sound.stop();
    pb = playback(pb, { type: 'pause' });
    syncListen();
    if (pb.cursor && pb.cursor.pageIndex === n) markPaused(pb.cursor.sentenceIndex, pb.cursor.wordIndex);
    else clearMarks();
  };
  /** Reads aloud from a sentence on. The next sentence is made while this one is heard. */
  async function hear(from = 0, only = false, startWord = 0) {
    const hasVoice = await tools.has('voice');
    if (!hasVoice && !doc.demo && !await need('voice')) return false;
    playing++; stopWalk?.(); stopWalk = null; sound.stop();
    const me = playing, bounded = !!only;
    let sentenceAt = from, wordAt = startWord;
    remain = only ? (+only || 1) : Infinity;
    pb = playback(pb, { type: 'start', pageIndex: n, sentenceIndex: sentenceAt, wordIndex: wordAt, bounded });
    syncListen();
    while (me === playing) {
      const all = blocks.flatMap(b => b.sents.map(s => ({ b, ...s })));
      const line = all.slice(sentenceAt, Number.isFinite(remain) ? sentenceAt + remain : undefined);
      if (line.length) {
        if (!hasVoice && doc.demo) {
          for (let i = 0; i < line.length && me === playing; i++) {
            const s = line[i], idx = sentenceAt + i, w0 = i === 0 ? wordAt : 0;
            if (Number.isFinite(remain)) remain = line.length - i;
            pb = playback(pb, { type: 'progress', pageIndex: n, sentenceIndex: idx, wordIndex: w0 });
            mark(s.b, s.spans[Math.max(0, Math.min(w0, s.spans.length - 1))]);
            await new Promise(resolve => {
              stopWalk = playWords(s.spans, s.text, {
                lang: langOf(s.text),
                slow: !!state.slow,
                start: w0,
                onWord: (w, span) => {
                  if (me === playing) {
                    const k = Math.max(0, Math.min(w, s.spans.length - 1));
                    pb = playback(pb, { type: 'progress', pageIndex: n, sentenceIndex: idx, wordIndex: k });
                    mark(s.b, span);
                  }
                },
                onEnd: resolve,
              });
            });
            stopWalk = null;
          }
        } else {
          const slow = !!state.slow;
          const make = (s, idx) => s && (cached && cached.pageIndex === n && cached.sentenceIndex === idx && cached.slow === slow
            ? Promise.resolve(cached.speech)
            : tools.say(s.text, langOf(s.text), slow ? .8 : 1).catch(e => { console.error(e); return null; }));
          let ready = make(line[0], sentenceAt);
          for (let i = 0; i < line.length && me === playing; i++) {
            const s = line[i], idx = sentenceAt + i, w0 = i === 0 ? wordAt : 0;
            if (Number.isFinite(remain)) remain = line.length - i;
            pb = playback(pb, { type: 'progress', pageIndex: n, sentenceIndex: idx, wordIndex: w0 });
            const speech = await ready;
            if (me !== playing) return false;
            cached = speech ? { pageIndex: n, sentenceIndex: idx, slow, speech } : null;
            ready = make(line[i + 1], idx + 1);
            mark(s.b, s.spans[Math.max(0, Math.min(w0, s.spans.length - 1))]);
            if (speech) await sound.playSpeech(speech, w => {
              if (me === playing) {
                const k = Math.max(0, Math.min(w, s.spans.length - 1));
                pb = playback(pb, { type: 'progress', pageIndex: n, sentenceIndex: idx, wordIndex: k });
                s.spans.forEach((x, j) => x.classList.toggle('now', j === k));
              }
            }, w0);
          }
        }
      }
      if (me !== playing) return false;
      cached = null;
      pb = playback(pb, { type: 'pageEnded', pageIndex: n, pageCount: doc.pages.length });
      if (pb.status !== 'playing' || !pb.cursor) { stop(); return true; }
      n = pb.cursor.pageIndex;
      history.replaceState(history.state, '', `#/page/${doc.id}/${n + 1}`);
      if (!calm()) move(text, [{ opacity: 0, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }], 350);
      const ok = await (ready = drawNow({ auto: true }));
      if (me !== playing || over) return false;
      if (!ok) {
        pb = playback(pb, { type: 'ocrBlocked', pageIndex: n });
        syncListen(); clearMarks();
        return false;
      }
      sentenceAt = 0; wordAt = 0; remain = Infinity;
    }
    return false;
  }
  const toggle = () => {
    if (pb.status === 'playing') return pause();
    const next = playback(pb, { type: 'toggle', pageIndex: n, hasText: blocks.length > 0 });
    if (next.status === 'playing' && next.cursor) {
      if (!blocks.length) { if (now().state !== 'read') draw(); return; }
      hear(next.cursor.sentenceIndex, next.bounded ? remain : false, next.cursor.wordIndex);
    }
  };
  const speak = async x => { if (await need('voice')) { stop(); const s = await tools.say(x, langOf(x)); await sound.playSpeech(s); } };

  // Reading back
  const back2 = el('div', { class: 'message', 'aria-live': 'polite' });
  let recorder = null;
  async function aloud(index) {
    if (recorder) return;
    if (!await need('ear')) return;
    stop(); tools.warm('ear');
    const all = blocks.flatMap(b => b.sents), s = all[index], list = words(s.text);
    view.querySelectorAll('.good,.soft,.ask').forEach(x => x.classList.remove('good', 'soft', 'ask'));
    s.spans.forEach(x => x.classList.add('ask')); s.spans[0].scrollIntoView({ block: 'center' });
    const end = button(t('page.finish'), () => finish(), { icon: 'stop' }); end.className = 'button aloud on';
    back2.replaceChildren(end);
    const finish = async () => {
      if (!recorder) return;
      const wave = recorder.stop(); recorder = null; end.disabled = true;
      const r = await tools.follow(wave, list.join(' ').replace(/\u00a0/g, ' ')).catch(e => { console.error(e); return null; });
      s.spans.forEach(x => x.classList.remove('ask'));
      if (over) return;
      const again = button(t('again'), () => aloud(index), { icon: 'again' });
      if (!r?.text) return back2.replaceChildren(el('p', {}, t('ear.none')), again);
      let at = 0;
      const good = list.map(w => { const k = w.split('\u00a0').length; return Math.max(...r.heard.slice(at, (at += k)), 0) >= 60; }), right = good.filter(Boolean).length;
      s.spans.forEach((x, i) => setTimeout(() => x.classList.add(good[i] ? 'good' : 'soft'), calm() ? 0 : i * 60));
      back2.replaceChildren(el('p', {}, right === list.length ? t('ear.all') : t('ear.result', { n: right, total: list.length })), el('div', { class: 'actions' }, again, index + 1 < all.length && button(t('reader.nextsentence'), () => aloud(index + 1), { icon: 'mic' }), iconButton('close', t('close'), () => { back2.replaceChildren(); view.querySelectorAll('.good,.soft').forEach(x => x.classList.remove('good', 'soft')); })));
    };
    try { recorder = await sound.record({ onLevel: v => end.style.setProperty('--loud', v), onQuiet: finish, most: 22 }); } catch { back2.replaceChildren(); s.spans.forEach(x => x.classList.remove('ask')); say(t('mic.denied')); }
  }

  // Translation
  async function drawTranslation() {
    trans.setAttribute('aria-pressed', !!state.both);
    text.classList.toggle('both', !!state.both);
    if (!state.both || !blocks.length) return;
    const mine = n, p = now(), from = langOf(docs.textOf(p));
    if (p.paras.some(x => !x.tr) && !await canTranslate(from)) { set({ both: false }); trans.setAttribute('aria-pressed', false); text.classList.remove('both'); return; }
    for (const b of blocks) {
      if (over || mine !== n || !state.both) return;
      if (!b.para.tr) {
        if (!await way(langOf(b.para.t))) continue;  // a line in the other language, for which nothing was chosen
        b.tr.classList.add('coming');
        try { const r = await translate(b.para.t, langOf(b.para.t), x => { b.show(x); }); b.para.tr = r.text; b.para.by = r.by; }
        catch (e) { console.error(e); b.tr.classList.remove('coming'); say(t(e.message === 'limit' ? 'tr.limit' : 'error.net')); break; }
        b.tr.classList.remove('coming');
      }
      b.show(b.para.tr);
    }
    if (now() === p) docs.save(doc);
  }

  // The page
  function drawText() {
    const p = now();
    blocks = []; back2.replaceChildren();
    const nodes = (p.paras || []).map((para, i) => {
      const b = { para, sents: [] }, node = el('p', { lang: langOf(para.t) });
      for (const s of sentences(para.t)) {
        const spans = words(s).map(w => el('span', { class: 'word' }, w)), at = blocks.reduce((a, x) => a + x.sents.length, 0) + b.sents.length;
        spans.forEach(x => { x.onclick = () => { stop(); x.classList.add('now'); wordCard({ word: x.textContent, sentence: s, doc: doc.id, demo: Boolean(doc.demo), onclose: () => x.classList.remove('now'), hear: () => hear(at), aloud: () => aloud(at), edit: () => correct(para) }); }; });
        node.append(...spans.flatMap(x => [x, ' ']));
        b.sents.push({ text: s, spans });
      }
      const words2 = el('p', { lang: target(langOf(para.t)) });
      b.tr = el('div', { class: 'tr' }, iconButton('speaker', t('reader.listen'), () => speak(b.para.tr || words2.textContent)), words2);
      b.show = x => { words2.textContent = x; };
      b.view = el('div', { class: 'para' + (para.t.length < 34 && !/[।?.]$/.test(para.t) && i < 2 ? ' head' : '') }, node, b.tr);
      if (para.tr) b.show(para.tr);
      if (para.b) picture.firstChild?.append(b.box = el('i', { style: { left: para.b[0] / p.w * 100 + '%', top: para.b[1] / p.h * 100 + '%', width: para.b[2] / p.w * 100 + '%', height: para.b[3] / p.h * 100 + '%' }, onclick: () => { stop(); mark(b, b.sents[0]?.spans[0]); view.classList.remove('photo-first'); } }));
      blocks.push(b);
      return b.view;
    });
    text.replaceChildren(...nodes, ...(nodes.length ? [] : [el('p', { class: 'lead' }, t('page.empty'))]),
      p.note && el('button', { type: 'button', class: 'my-note', onclick: note }, icon('write'), el('span', {}, p.note)) || '');
  }
  let ready = null;
  const draw = () => (ready = drawNow());
  async function drawNow({ auto = false } = {}) {
    const mine = n, p = now(); hands.opened(doc, n);
    if (!auto) stop(); else clearMarks();
    blocks = []; picture.replaceChildren(); text.replaceChildren(); back2.replaceChildren(); text.scrollTop = 0;
    count.textContent = t('page.of', { n: n + 1, total: doc.pages.length });
    before.disabled = n === 0; after.disabled = n === doc.pages.length - 1;
    doc.page = n; doc.open = Date.now();
    const photo = async () => {
      const b = await docs.picture(doc.id, mine);
      if (mine !== n || over || !b || picture.firstChild) return;
      URL.revokeObjectURL(url); url = URL.createObjectURL(b);
      picture.append(el('div', { class: 'sheet-of', style: { '--w': p.w, '--h': p.h } }, el('img', { src: url, alt: t('page.photo', { n: mine + 1 }) })));
    };
    await photo();
    if (p.state !== 'read') {
      view.classList.add('reading');
      const status = el('p', { class: 'lead' }, t('page.opening')), sofar = el('div');
      text.replaceChildren(status, sofar);
      if (doc.from !== 'pdf' && !(auto ? await tools.has('eye') : await need('eye'))) { waiting(); return false; }
      let done = null;
      const begin = () => bring.read(doc, mine, photo, (lines, total, at) => { if (mine === n) { status.textContent = t('page.reading', { n: at, total }); sofar.replaceChildren(...lines.map(l => el('p', { class: 'raw' }, l.t))); } });
      try { done = await begin(); if (!done && !auto && await need('eye')) done = await begin(); } catch (e) { console.error(e); if (mine === n) { view.classList.remove('reading'); text.replaceChildren(el('p', { class: 'lead' }, t('page.failed')), button(t('again'), draw, { icon: 'again' })); } return false; }
      if (mine !== n || over) return false;
      if (!done) { waiting(); return false; }
      title.textContent = bring.nameOf(doc);
    }
    view.classList.remove('reading');
    await photo();
    drawText(); docs.save(doc); drawTranslation();
    return true;
  }
  const waiting = () => { view.classList.remove('reading'); text.replaceChildren(el('p', { class: 'lead' }, t('page.need')), button(t('page.read'), draw, { kind: 'gold' })); };
  const correct = para => {
    let value = para.t;
    const field = writing(value, x => { value = x; }, { label: t('page.correct'), lang: langOf(value) }), box = sheet(t('page.correct'), el('div', { class: 'form' }, field, button(t('save'), async () => {
      stop();
      const p = now(), at = p.paras.indexOf(para), fresh = typed(value).map((x, i) => (i ? x : { ...x, b: para.b }));
      p.paras.splice(at, 1, ...fresh); await docs.save(doc); box.close(); picture.querySelectorAll('i').forEach(x => x.remove()); drawText(); drawTranslation();
    }, { kind: 'gold' })));
    box.done.then(field.close);
  };
  const note = () => {
    const p = now();
    const field = writing(p.note || '', x => { p.note = x.trim() ? x : ''; clearTimeout(note.timer); note.timer = setTimeout(() => docs.save(doc), 400); }, { label: t('page.note'), rows: 6 }), box = sheet(t('page.note'), field);
    box.done.then(() => { field.close(); docs.save(doc); if (p === now()) drawText2(); });
  };
  const drawText2 = () => { const at = text.scrollTop; picture.querySelectorAll('i').forEach(x => x.remove()); drawText(); drawTranslation(); text.scrollTop = at; };
  const turn = way => { if (n + way < 0 || n + way >= doc.pages.length) return; n += way; history.replaceState(history.state, '', `#/page/${doc.id}/${n + 1}`); draw(); if (!calm()) move(text, [{ opacity: 0, transform: `translateX(${way * 30}px)` }, { opacity: 1, transform: 'none' }], 350); };
  const more = () => {
    const out = () => doc.pages.map(p => (p.paras || []).map(x => x.t + (state.both && x.tr ? '\n' + x.tr : '')).join('\n\n') + (p.note ? `\n\n[${p.note}]` : '')).join('\n\n\n');
    const work = (label, i, make) => el('button', { type: 'button', onclick: async () => { box.close(); if (doc.from !== 'pdf' && doc.pages.some(p => p.state !== 'read') && !await need('eye', true)) return; if (!await make()) say(t('job.nothing')); } }, icon(i), t(label));
    const box = sheet(bring.nameOf(doc), el('div', { class: 'menu' },
      site.teacher && el('button', { type: 'button', onclick: () => { box.close(); hands.app.ask(t('ask.page', { name: bring.nameOf(doc) })); } }, icon('teacher'), t('page.ask')),
      doc.pages.some(p => p.state !== 'read') && doc.pages.length > 1 && work('page.readall', 'text', () => jobs.readAll(doc)),
      doc.pages.length > 1 && work('page.translateall', 'translate', async () => await canTranslate(langOf(docs.textOf(doc.pages.find(p => p.paras?.length) || {})), true) ? jobs.translateAll(doc) : true),
      el('button', { type: 'button', onclick: () => { box.close(); const input = el('input', { type: 'text', value: doc.title, maxLength: 80, 'aria-label': t('page.rename') }), b = sheet(t('page.rename'), el('form', { class: 'form', onsubmit: async e => { e.preventDefault(); doc.title = input.value.trim(); await docs.save(doc); title.textContent = bring.nameOf(doc); b.close(); } }, input, el('button', { type: 'submit', class: 'button gold' }, el('span', {}, t('save'))))); input.focus(); } }, icon('write'), t('page.rename')),
      doc.from === 'scan' && el('button', { type: 'button', onclick: () => { box.close(); go('scan/' + doc.id); } }, icon('camera'), t('page.more')),
      el('button', { type: 'button', onclick: async () => { await navigator.clipboard?.writeText(out()).then(() => say(t('page.copied')), () => {}); box.close(); } }, icon('copy'), t('page.copy')),
      el('button', { type: 'button', onclick: () => { saveFile(new Blob([out()], { type: 'text/plain;charset=utf-8' }), bring.nameOf(doc).replace(/[\\/:*?"<>|\s]+/g, '-') + '.txt'); box.close(); } }, icon('share'), t('page.export')),
      doc.source && el('a', { href: doc.source, target: '_blank', rel: 'noopener noreferrer' }, icon('link'), t('page.source')),
      el('button', { type: 'button', class: 'danger', onclick: async () => { box.close(); const b = sheet(t('page.delete'), el('p', { class: 'lead' }, bring.nameOf(doc)), el('div', { class: 'actions' }, button(t('delete'), async () => { b.close(); await docs.remove(doc.id); go('pages', true); }, { kind: 'danger' }), button(t('cancel'), () => b.close()))); } }, icon('trash'), t('page.delete'))));
  };

  const before = iconButton('back', t('page.before'), () => turn(-1)), after = iconButton('next', t('page.after'), () => turn(1));
  const listen = act('speaker', 'page.listen', toggle); listen.classList.add('main');
  const trans = act('translate', 'page.translate', () => { set({ both: !state.both }); drawTranslation(); });
  const read = act('mic', 'reader.aloud', () => { if (!blocks.length) return; aloud(0); });
  const notes = act('write', 'page.note', note);
  const swap = doc.from === 'scan' || doc.from === 'pdf' ? el('button', { type: 'button', class: 'icon-button swap', 'aria-label': t('page.swap'), title: t('page.swap'), onclick: () => { view.classList.toggle('photo-first'); swap.replaceChildren(icon(view.classList.contains('photo-first') ? 'text' : 'image')); } }, icon('image')) : null;
  const view = el('div', { class: 'doc-view' + (swap ? '' : ' no-picture') },
    el('header', {}, iconButton('close', t('close'), () => back('pages')), title, swap, doc.pages.length > 1 && el('div', { class: 'turn' }, before, count, after), iconButton('more', t('page.menu'), more)),
    picture, el('div', { class: 'words' }, text, back2), el('footer', {}, trans, read, listen, notes));
  const keys = e => { if (e.target.closest?.('input,textarea,dialog')) return; if (e.key === 'ArrowRight') turn(1); else if (e.key === 'ArrowLeft') turn(-1); else if (e.key === 'Escape') back('pages'); else if (e.key === ' ' && !e.target.closest?.('button')) { e.preventDefault(); listen.click(); } };
  addEventListener('keydown', keys);
  const unwatch = jobs.watch(() => { for (const j of jobs.list()) if (j.doc === doc) blocks.forEach(b => b.para.tr && b.show(b.para.tr)); });
  /** What the teacher may do with the open page. */
  const api = {
    doc, get n() { return n; }, get ready() { return ready; }, stop, redraw: () => { title.textContent = bring.nameOf(doc); if (now().state === 'read') drawText2(); },
    show(i, some) {
      stop(); view.classList.remove('photo-first'); view.querySelectorAll('.pointed').forEach(x => x.classList.remove('pointed'));
      const b = blocks[i], spans = b.sents.flatMap(s => s.spans), bare = s => s.replace(/[^\p{L}\p{M}\p{N}]+/gu, '').toLowerCase(), want = (some || '').split(/\s+/).map(bare).filter(Boolean), have = spans.map(x => bare(x.textContent));
      const at = want.length ? have.findIndex((_, k) => want.every((w, j) => have[k + j] === w)) : -1;
      mark(b, spans[Math.max(0, at)]);
      if (at < 0) { spans[0]?.classList.remove('now'); b.view.classList.add('pointed'); } else spans.slice(at, at + want.length).forEach(x => x.classList.add('now'));
      return !want.length || at >= 0;
    },
    hear: (i, only) => { const from = blocks.slice(0, i).reduce((a, b) => a + b.sents.length, 0); return hear(from, only ? blocks[i].sents.length : false); },
    both: on => { set({ both: on }); return drawTranslation(); },
  };
  ready = new Promise(r => setTimeout(() => r(draw())));
  return { view, full: true, title: bring.nameOf(doc), page: api, close() { over = true; unwatch(); stop(); recorder?.stop(); removeEventListener('keydown', keys); URL.revokeObjectURL(url); } };
}
