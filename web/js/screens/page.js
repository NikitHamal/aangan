// A page: read it, hear it, see it in the other language, look up its words, and read it back.
import * as docs from '../docs.js';
import * as bring from '../bring.js';
import * as tools from '../tools.js';
import * as sound from '../sound.js';
import { translate, way, target } from '../translate.js';
import { langOf, sentences, typed, words } from '../../engine/shared/page.js';
import { button, calm, el, hotspot, icon, iconButton, isShortcut, move, say, sheet } from '../ui.js';
import { menu } from '../menu.js';
import * as acts from '../doc-acts.js';
import { need } from '../tool-card.js';
import { writing } from '../writing.js';
import { wordCard } from '../word-card.js';
import { playWords } from '../samples.js';
import * as jobs from '../jobs.js';
import * as hands from '../hands.js';
import { plate } from '../look.js';
import { number, set, site, state, t } from '../state.js';

hands.app.canTranslate = canTranslate;
const COVER = { sudurpashchim: 'c-place', fractions: 'c-parts' };

/** Asks once before the first translation, because the text goes to a service on the internet. */
export async function canTranslate(from) {
  if (await way(from)) return true;
  const box = sheet(t('tr.title'), el('p', { class: 'lead' }, t('tr.ask')), el('div', { class: 'actions' },
    button(t('tr.yes'), () => { set({ online: true }); box.close(); }, { kind: 'gold', icon: 'translate' }), button(t('tr.no'), () => box.close())));
  await box.done;
  return !!state.online;
}

export default async function page({ id, extra, go, back }) {
  const doc = docs.find(id);
  if (!doc) throw new Error('no such document');
  let n = Math.max(0, Math.min(doc.pages.length - 1, (extra ? +extra : (doc.page || 0) + 1) - 1)), blocks = [], playing = 0, url = '', over = false, stopWalk = null;
  const now = () => doc.pages[n];
  const picture = el('div', { class: 'picture' }), text = el('div', { class: 'text', tabIndex: -1 }), count = el('span', { class: 'count', 'aria-live': 'polite' }), title = el('h1', { class: 'doc-title', lang: langOf(bring.nameOf(doc)) }, bring.nameOf(doc));
  const act = (i, key, f) => el('button', { type: 'button', class: 'act', title: t(key), onclick: f }, el('span', {}, icon(i)), el('b', {}, t(key)));

  // Hearing
  const stop = () => { playing++; stopWalk?.(); stopWalk = null; sound.stop(); listen.classList.remove('on'); listen.querySelector('span').replaceChildren(icon('speaker')); listen.lastChild.textContent = listen.title = t('page.listen'); mark(); };
  const mark = (b = null, span = null) => { view.querySelectorAll('.now').forEach(x => { x.classList.remove('now'); x.removeAttribute('aria-current'); }); if (span) { span.classList.add('now'); span.setAttribute('aria-current', 'true'); } if (b) { b.box?.classList.add('now'); (span || b.view).scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); } };
  /** Reads aloud from a sentence on. The next sentence is made while this one is heard. */
  async function hear(from = 0, only = false) {
    sound.unlock();
    const voiceId = await tools.activeVoice();
    const hasVoice = await tools.has(voiceId);
    const offlineDemo = !hasVoice && doc.demo && navigator.onLine === false;
    if (!hasVoice && !offlineDemo && !await need(voiceId)) return false;
    stop();
    const me = playing, line = blocks.flatMap(b => b.sents.map(s => ({ b, ...s }))).slice(from, only ? from + (+only || 1) : undefined);
    if (!line.length) return false;
    listen.classList.add('on'); listen.querySelector('span').replaceChildren(icon('stop')); listen.lastChild.textContent = listen.title = t('reader.stop');
    if (offlineDemo) {
      for (let i = 0; i < line.length && me === playing; i++) {
        const s = line[i];
        mark(s.b, s.spans[0]);
        await new Promise(resolve => {
          stopWalk = playWords(s.spans, s.text, {
            lang: langOf(s.text),
            slow: !!state.slow,
            onWord: (_, span) => { if (me === playing) mark(s.b, span); },
            onEnd: resolve,
          });
        });
        stopWalk = null;
      }
      if (me !== playing) return false;
      stop();
      return true;
    }
    const make = s => s && tools.say(s.text, langOf(s.text), state.slow ? .8 : 1).catch(e => { console.error(e); return null; });
    let ready = make(line[0]);
    for (let i = 0; i < line.length && me === playing; i++) {
      const s = line[i], speech = await ready;
      if (me !== playing) return false;
      ready = make(line[i + 1]);
      mark(s.b, s.spans[0]);
      if (speech) await sound.playSpeech(speech, w => { if (me === playing) { s.spans.forEach((x, k) => { x.classList.toggle('now', k === w); if (k === w) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); }); } });
    }
    if (me !== playing) return false;
    stop();
    return true;
  }
  const speak = async x => { sound.unlock(); const v = await tools.activeVoice(); if (await need(v)) { stop(); const s = await tools.say(x, langOf(x)); await sound.playSpeech(s); } };

  // Reading back
  const back2 = el('div', { class: 'message', 'aria-live': 'polite' });
  let recorder = null;
  async function aloud(index) {
    if (recorder) return;
    sound.unlock();
    if (!await need('ear')) return;
    stop(); tools.warm('ear');
    const all = blocks.flatMap(b => b.sents), s = all[index], list = words(s.text);
    view.querySelectorAll('.good,.soft,.ask').forEach(x => { x.classList.remove('good', 'soft', 'ask'); x.removeAttribute('aria-label'); });
    s.spans.forEach(x => x.classList.add('ask')); s.spans[0].scrollIntoView({ block: 'center' });
    const end = button(t('page.finish'), () => finish(), { icon: 'stop' }); end.className = 'button aloud on';
    back2.replaceChildren(end);
    const finish = async () => {
      if (!recorder) return;
      const wave = recorder.stop(); recorder = null; end.disabled = true;
      let r;
      try { r = await tools.follow(wave, list.join(' ').replace(/\u00a0/g, ' ')); }
      catch (e) { console.error(e); s.spans.forEach(x => x.classList.remove('ask')); if (!over) { back2.replaceChildren(); say(e?.message || String(e), true); } return; }
      s.spans.forEach(x => x.classList.remove('ask'));
      if (over) return;
      const again = button(t('again'), () => aloud(index), { icon: 'again' });
      if (!r?.text) return back2.replaceChildren(el('p', {}, t('ear.none')), again);
      let at = 0;
      const good = list.map(w => { const k = w.split('\u00a0').length; return Math.max(...r.heard.slice(at, (at += k)), 0) >= 60; }), right = good.filter(Boolean).length;
      s.spans.forEach((x, i) => setTimeout(() => { x.classList.add(good[i] ? 'good' : 'soft'); x.setAttribute('aria-label', `${x.textContent} (${t(good[i] ? 'word.heard' : 'word.retry')})`); }, calm() ? 0 : i * 60));
      back2.replaceChildren(el('p', {}, right === list.length ? t('ear.all') : t('ear.result', { n: right, total: list.length })), el('div', { class: 'actions' }, again, index + 1 < all.length && button(t('reader.nextsentence'), () => aloud(index + 1), { icon: 'mic' }), iconButton('close', t('close'), () => { back2.replaceChildren(); view.querySelectorAll('.good,.soft').forEach(x => { x.classList.remove('good', 'soft'); x.removeAttribute('aria-label'); }); })));
    };
    try { recorder = await sound.record({ onLevel: v => end.style.setProperty('--loud', v), onQuiet: finish, most: 22 }); } catch { back2.replaceChildren(); s.spans.forEach(x => x.classList.remove('ask')); say(t('mic.denied'), true); }
  }

  // Translation
  let transAbort = null;
  async function drawTranslation() {
    transAbort?.abort(); transAbort = null;
    trans.setAttribute('aria-pressed', !!(state.both && blocks.length));
    text.classList.toggle('both', !!state.both);
    if (!state.both || !blocks.length) return;
    const ac = transAbort = new AbortController();
    const mine = n, p = now(), from = langOf(docs.textOf(p));
    if (p.paras.some(x => !x.tr) && !await canTranslate(from)) { set({ both: false }); trans.setAttribute('aria-pressed', false); text.classList.remove('both'); return; }
    for (const b of blocks) {
      if (over || mine !== n || !state.both || ac.signal.aborted) return;
      if (!b.para.tr) {
        if (!await way(langOf(b.para.t))) continue;  // a line in the other language, for which nothing was chosen
        b.tr.classList.add('coming');
        try { const r = await translate(b.para.t, langOf(b.para.t), x => { if (!ac.signal.aborted) b.show(x); }, ac.signal); b.para.tr = r.text; b.para.by = r.by; }
        catch (e) { b.tr.classList.remove('coming'); if (ac.signal.aborted || e.name === 'AbortError') return; console.error(e); say(t(e.message === 'limit' ? 'tr.limit.day' : 'error.net'), true); break; }
        b.tr.classList.remove('coming');
      }
      b.show(b.para.tr);
    }
    if (now() === p) docs.save(doc);
  }

  // The page
  const said = new Map();  // where each word stands
  function drawText() {
    const p = now();
    blocks = []; back2.replaceChildren(); said.clear();
    const nodes = (p.paras || []).map((para, i) => {
      const b = { para, sents: [] }, node = el('p', { lang: langOf(para.t) });
      for (const s of sentences(para.t)) {
        const spans = words(s).map(w => el('button', { type: 'button', class: 'word' }, w)), at = blocks.reduce((a, x) => a + x.sents.length, 0) + b.sents.length;
        spans.forEach(x => { x.onclick = () => { stop(); x.classList.add('now'); x.setAttribute('aria-current', 'true'); wordCard({ word: x.textContent, sentence: s, doc: doc.id, demo: Boolean(doc.demo), onclose: () => { x.classList.remove('now'); x.removeAttribute('aria-current'); }, hear: () => hear(at), aloud: () => aloud(at), edit: () => correct(para) }); }; });
        spans.forEach(x => said.set(x, { s, at, para }));
        node.append(...spans.flatMap(x => [x, ' ']));
        b.sents.push({ text: s, spans });
      }
      const words2 = el('p', { lang: target(langOf(para.t)) });
      b.tr = el('div', { class: 'tr' }, iconButton('speaker', t('reader.listen'), () => speak(b.para.tr || words2.textContent)), words2);
      b.show = x => { words2.textContent = x; };
      b.view = el('div', { class: 'para' + (para.t.length < 34 && !/[।?.]$/.test(para.t) && i < 2 ? ' head' : '') }, node, b.tr);
      if (para.tr) b.show(para.tr);
      if (para.b) picture.firstChild?.append(b.box = hotspot(para.b, p.w, p.h, t('page.para', { n: i + 1 }), () => { stop(); mark(b, b.sents[0]?.spans[0]); view.classList.remove('photo-first'); }));
      blocks.push(b);
      return b.view;
    });
    text.replaceChildren(...nodes, ...(nodes.length ? [] : [el('p', { class: 'lead' }, t('page.empty'))]),
      p.note && el('button', { type: 'button', class: 'my-note', onclick: note }, icon('write'), el('span', {}, p.note)) || '');
    syncActs();
  }
  const narrow = matchMedia('(max-width:359px)');
  const showCount = () => { count.textContent = narrow.matches ? `${number(n + 1)}/${number(doc.pages.length)}` : t('page.of', { n: n + 1, total: doc.pages.length }); };
  narrow.addEventListener?.('change', showCount);
  let ready = null;
  const draw = () => (ready = drawNow());
  async function drawNow() {
    transAbort?.abort(); transAbort = null;
    const mine = n, p = now(); hands.opened(doc, n);
    stop(); blocks = []; syncActs(); picture.replaceChildren(); text.replaceChildren(); back2.replaceChildren(); text.scrollTop = 0;
    showCount();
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
      if (doc.from !== 'pdf' && !await need('eye')) return waiting();
      let done = null;
      const begin = () => bring.read(doc, mine, photo, (lines, total, at) => { if (mine === n) { status.textContent = t('page.reading', { n: at, total }); sofar.replaceChildren(...lines.map(l => el('p', { class: 'raw' }, l.t))); } });
      try { done = await begin(); if (!done && await need('eye')) done = await begin(); } catch (e) { console.error(e); if (mine === n) { view.classList.remove('reading'); text.replaceChildren(el('p', { class: 'lead' }, t('page.failed')), button(t('again'), draw, { icon: 'again' })); } return; }
      if (mine !== n || over) return;
      if (!done) return waiting();
      title.textContent = bring.nameOf(doc); title.lang = langOf(title.textContent);
    }
    view.classList.remove('reading');
    await photo();
    drawText(); docs.save(doc); drawTranslation();
  }
  const waiting = () => { view.classList.remove('reading'); text.replaceChildren(el('p', { class: 'lead' }, t('page.need')), button(t('page.read'), draw, { kind: 'gold' })); };
  const correct = para => {
    let value = para.t;
    const field = writing(value, x => { value = x; }, { label: t('page.correct'), lang: langOf(value) }), box = sheet(t('page.correct'), el('div', { class: 'form' }, field, button(t('save'), async () => {
      const p = now(), at = p.paras.indexOf(para), fresh = typed(value).map((x, i) => (i ? x : { ...x, b: para.b }));
      p.paras.splice(at, 1, ...fresh); await docs.save(doc); box.close(); picture.querySelectorAll('i,.hotspot').forEach(x => x.remove()); drawText(); drawTranslation();
    }, { kind: 'gold' })));
    box.done.then(field.close);
  };
  const note = () => {
    const p = now();
    const field = writing(p.note || '', x => { p.note = x.trim() ? x : ''; clearTimeout(note.timer); note.timer = setTimeout(() => docs.save(doc), 400); }, { label: t('page.note'), rows: 6 }), box = sheet(t('page.note'), field);
    box.done.then(() => { field.close(); docs.save(doc); if (p === now()) drawText2(); });
  };
  const drawText2 = () => { const at = text.scrollTop; picture.querySelectorAll('i,.hotspot').forEach(x => x.remove()); drawText(); drawTranslation(); text.scrollTop = at; };
  const turn = way => { if (n + way < 0 || n + way >= doc.pages.length) return; n += way; history.replaceState(history.state, '', `#/page/${doc.id}/${n + 1}`); draw(); if (!calm()) move(text, [{ opacity: 0, transform: `translateX(${way * 30}px)` }, { opacity: 1, transform: 'none' }], 350); };
  const named = () => { title.textContent = bring.nameOf(doc); title.lang = langOf(title.textContent); };
  const more = () => {
    const work = (label, i, make) => el('button', { type: 'button', onclick: async () => { box.close(); if (doc.from !== 'pdf' && doc.pages.some(p => p.state !== 'read') && !await need('eye', true)) return; if (!await make()) say(t('job.nothing')); } }, icon(i), el('span', {}, t(label)));
    const box = sheet(bring.nameOf(doc), el('div', { class: 'menu' },
      site.teacher && el('button', { type: 'button', onclick: () => { box.close(); hands.app.ask(t('ask.page', { name: bring.nameOf(doc) })); } }, icon('teacher'), el('span', {}, t('page.ask'))),
      doc.pages.some(p => p.state !== 'read') && doc.pages.length > 1 && work('page.readall', 'text', () => jobs.readAll(doc)),
      doc.pages.length > 1 && work('page.translateall', 'translate', async () => await canTranslate(langOf(docs.textOf(doc.pages.find(p => p.paras?.length) || {})), true) ? jobs.translateAll(doc) : true),
      el('button', { type: 'button', onclick: () => { box.close(); acts.rename(doc, named); } }, icon('write'), el('span', {}, t('page.rename'))),
      doc.from === 'scan' && el('button', { type: 'button', onclick: () => { box.close(); go('scan/' + doc.id); } }, icon('camera'), el('span', {}, t('page.more'))),
      el('button', { type: 'button', onclick: () => { acts.copied(acts.textOf(doc)); box.close(); } }, icon('copy'), el('span', {}, t('page.copy'))),
      el('button', { type: 'button', onclick: () => { acts.saveText(doc); box.close(); } }, icon('share'), el('span', {}, t('page.export'))),
      doc.source && el('a', { href: doc.source, target: '_blank', rel: 'noopener noreferrer' }, icon('link'), el('span', {}, t('page.source'))),
      el('button', { type: 'button', class: 'danger', onclick: () => { box.close(); acts.remove(doc, () => go('pages', true)); } }, icon('trash'), el('span', {}, t('page.delete')))));
  };

  const before = iconButton('back', t('page.before'), () => turn(-1)), after = iconButton('next', t('page.after'), () => turn(1));
  const listen = act('speaker', 'page.listen', () => (listen.classList.contains('on') ? stop() : hear()));
  const trans = act('translate', 'page.translate', () => { set({ both: !state.both }); drawTranslation(); });
  const read = act('mic', 'reader.aloud', () => { if (!blocks.length) return; aloud(0); });
  const notes = act('write', 'page.note', note);
  const syncActs = () => {
    const hasText = blocks.length > 0;
    listen.classList.toggle('main', hasText);
    listen.disabled = !hasText;
    read.disabled = !hasText;
    trans.disabled = !hasText;
    if (!hasText) trans.setAttribute('aria-pressed', false);
  };
  syncActs();
  const swap = doc.from === 'scan' || doc.from === 'pdf' ? el('button', { type: 'button', class: 'icon-button swap', 'aria-label': t('page.swap'), title: t('page.swap'), onclick: () => { view.classList.toggle('photo-first'); swap.replaceChildren(icon(view.classList.contains('photo-first') ? 'text' : 'image')); } }, icon('image')) : null;
  const cover = !swap && doc.demo && COVER[doc.demo] ? el('div', { class: 'cover-side' }, plate(COVER[doc.demo])) : null;
  const view = el('div', { class: 'doc-view' + (swap ? '' : cover ? ' no-picture has-cover' : ' no-picture') },
    el('header', {}, iconButton('close', t('close'), () => back('pages')), title, swap, doc.pages.length > 1 && el('div', { class: 'turn' }, before, count, after), iconButton('more', t('page.menu'), more)),
    picture, cover, el('div', { class: 'words' }, text, back2), el('footer', {}, trans, read, listen, notes));
  // The menu at hand: on a word, on a translation, or on the page
  menu(view, target => {
    if (target.closest('header,footer,.message')) return null;
    const word = target.closest('.word'), w = said.get(word), tr = target.closest('.tr'), row = (i, key, run, rest) => ({ icon: icon(i), label: t(key), run, ...rest });
    if (w) return [row('words', 'words.show', () => word.click()), row('play', 'word.from', () => hear(w.at)), row('mic', 'word.aloud', () => aloud(w.at)), row('copy', 'menu.sentence', () => acts.copied(w.s)),
      site.teacher && row('teacher', 'page.ask', () => hands.app.ask(t('ask.word', { word: word.textContent, sentence: w.s }))), row('write', 'page.correct', () => correct(w.para))];
    const line = tr && tr.querySelector('p').textContent;
    if (line) return [row('speaker', 'reader.listen', () => speak(line)), row('copy', 'menu.translation', () => acts.copied(line))];
    if (!blocks.length) return [row('more', 'page.menu', more)];
    const on = listen.classList.contains('on');
    return [row(on ? 'stop' : 'speaker', on ? 'reader.stop' : 'page.listen', () => listen.click()), row('translate', 'page.translate', () => trans.click()), row('write', 'page.note', note), row('copy', 'page.copy', () => acts.copied(acts.textOf(doc))),
      site.teacher && row('teacher', 'page.ask', () => hands.app.ask(t('ask.page', { name: bring.nameOf(doc) }))), row('more', 'page.menu', more)];
  });
  const keys = e => { if (e.target.closest?.('input,textarea,dialog')) return; if (e.key === 'ArrowRight') turn(1); else if (e.key === 'ArrowLeft') turn(-1); else if (e.key === 'Escape') back('pages'); else if (isShortcut(e, 'Space') && !e.target.closest?.('button')) { e.preventDefault(); listen.click(); } };
  addEventListener('keydown', keys);
  const unwatch = jobs.watch(() => { for (const j of jobs.list()) if (j.doc === doc) blocks.forEach(b => b.para.tr && b.show(b.para.tr)); });
  /** What the teacher may do with the open page. */
  const api = {
    doc, get n() { return n; }, get ready() { return ready; }, stop, redraw: () => { named(); if (now().state === 'read') drawText2(); },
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
  return { view, full: true, title: bring.nameOf(doc), page: api, close() { over = true; transAbort?.abort(); unwatch(); stop(); recorder?.stop(); removeEventListener('keydown', keys); narrow.removeEventListener?.('change', showCount); URL.revokeObjectURL(url); } };
}
