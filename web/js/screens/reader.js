// Reading a book: one picture, two languages, and the bridge between them.
import * as shelf from '../books.js';
import * as tools from '../tools.js';
import * as sound from '../sound.js';
import { sentences, words } from '../lesson.js';
import { bridge, button, calm, ease, el, icon, iconButton, say } from '../ui.js';
import { need } from '../tool-card.js';
import { note, progress, set, state, t } from '../state.js';
import { pair } from '../pair.js';
import { titleOf } from './library.js';

/** The home language to show: the chosen one, or the one this book has. */
export const homeOf = b => { const all = shelf.langsOf(b); return all.includes(state.home) ? state.home : all.find(l => l === 'thl' || l === 'thr') || all.find(l => l !== state.school) || ''; };
export const schoolOf = b => (shelf.langsOf(b).includes(state.school) && state.school !== homeOf(b) ? state.school : 'ne');

export default async function reader({ id, extra, go, back }) {
  const info = shelf.book(id), book = await shelf.open(id), home = homeOf(info), school = schoolOf(info);
  let page = Math.min(book.pages.length - 1, extra ? +extra - 1 : progress(id).done ? 0 : progress(id).page), lines, recording = null, busy = 0, sentence = 0, over = false;

  const picture = el('div', { class: 'picture' }), text = el('div', { class: 'text' }), message = el('div', { class: 'message', 'aria-live': 'polite' });
  const count = el('span', { class: 'count' }), meter = el('i', { class: 'line-part' });
  const steps = bridge(state.bridge, n => { set({ bridge: n }); lines.step(n); drawAloud(); });
  const before = iconButton('back', t('back'), () => turn(-1), { class: 'icon-button round' }), after = iconButton('next', t('next'), () => turn(1), { class: 'icon-button round gold' });
  const aloud = button(t('reader.aloud'), listen, { icon: 'mic', class: undefined });
  aloud.className = 'button aloud';

  const quiet = () => { busy++; sound.stop(); lines?.clear(); if (recording) { recording.stop(); recording = null; } aloud.classList.remove('on'); aloud.lastChild.textContent = t('reader.aloud'); };
  const target = () => (school === 'ne' ? 'school' : home === 'ne' ? 'home' : '');  // the helper hears Nepali only
  const visible = which => lines[which] && (lines[which].node.offsetParent !== null);
  function drawAloud() { aloud.hidden = !target() || !visible(target()); }

  function draw(way) {
    quiet();
    message.replaceChildren(); sentence = 0;
    const src = book.picture(page), p = book.pages[page], old = picture.firstChild;
    const img = src ? el('img', { src, alt: '', width: p.w, height: p.h }) : el('span');
    view.style.setProperty('--shape', Math.max(1.05, Math.min(2.4, p.w / p.h || 1.33)));
    picture.append(img);
    if (old) {
      if (calm() || !way || !img.animate) old.remove();
      else {
        [...picture.children].slice(0, -2).forEach(x => x.remove());
        old.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${-way * 18}%) scale(.94)`, opacity: 0 }], { duration: 380, easing: ease, fill: 'both' }).onfinish = () => old.remove();
        img.animate([{ transform: `translateX(${way * 34}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 460, easing: ease });
      }
    }
    if (page + 1 < book.pages.length) new Image().src = book.picture(page + 1);
    lines = pair({ home: shelf.textOf(book, page, home), school: shelf.textOf(book, page, school), homeLang: home, schoolLang: school, step: state.bridge, hear, word: sayWord });
    text.replaceChildren(lines.view);
    text.scrollTop = 0;
    if (way && !calm() && lines.view.animate) lines.view.animate([{ opacity: 0, transform: `translateX(${way * 40}px)` }, { opacity: 1, transform: 'none' }], { duration: 460, easing: ease });
    count.textContent = t('reader.page', { n: page + 1, total: book.pages.length });
    meter.style.setProperty('--part', (page + 1) / book.pages.length);
    before.style.visibility = page ? 'visible' : 'hidden';
    drawAloud();
    note(id, { page, done: progress(id).done });
  }
  function turn(way) {
    if (page + way < 0) return;
    if (page + way >= book.pages.length) return finish();
    page += way;
    draw(way);
  }
  function finish() {
    quiet();
    note(id, { page: 0, done: true });
    go('practise/' + id + '/end', true);
  }

  async function hear(which) {
    const lang = which === 'home' ? home : school, on = lines[which].node.classList.contains('playing'), shown = lines;
    quiet();
    text.querySelectorAll('.playing').forEach(x => x.classList.remove('playing'));
    if (on) return;
    const mine = busy, end = () => shown[which].node.classList.remove('playing');
    shown[which].node.classList.add('playing');
    try {
      const layer = shelf.soundOf(id, page, lang);
      if (layer) await sound.playFile(await shelf.readSound(layer, page));
      else if (lang === 'ne' || lang === 'en') {
        if (!await need('voice') || mine !== busy) return end();
        const made = await tools.say(lines[which].list.join(' '), lang, .92);
        const owner = shown[which].list.flatMap((w, i) => w.split(' ').map(() => i));  // "word ।" is one word here and two to the voice
        if (mine === busy) await sound.playSpeech(made, i => shown.mark(which, owner[i]));
      } else message.replaceChildren(el('p', {}, t('reader.nospeech')), button(t('reader.record'), () => go(`studio/new/${id}/${lang}`), { icon: 'mic' }));
    } catch (e) { console.error(e); }
    end();
    if (mine === busy) shown.clear();
  }
  async function sayWord(which, i) {
    const lang = which === 'home' ? home : school;
    if ((lang !== 'ne' && lang !== 'en') || recording) return;
    if (!await tools.has('voice')) return hear(which);
    busy++; sound.stop();
    const mine = busy, shown = lines;
    const made = await tools.say(lines[which].list[i], lang, .85);
    if (mine !== busy) return;
    shown.mark(which, i);
    await sound.playSpeech(made);
    shown.mark(which, -1);
  }

  async function listen() {
    if (recording) return heard();
    const which = target(), all = sentences(which === 'school' ? shelf.textOf(book, page, school) : shelf.textOf(book, page, home));
    if (!all.length || !await need('ear')) return;
    quiet();
    const mine = busy, line = all[Math.min(sentence, all.length - 1)], from = all.slice(0, Math.min(sentence, all.length - 1)).reduce((n, s) => n + words(s).length, 0), many = words(line).length;
    lines[which].spans.forEach((s, i) => s.classList.toggle('ask', i >= from && i < from + many));
    tools.warm('ear');
    try { recording = await sound.record({ onLevel: v => aloud.style.setProperty('--loud', v), onQuiet: () => heard(), most: 20 }); } catch { say(t('mic.denied')); lines.clear(); return; }
    if (mine !== busy || over) { recording?.stop(); recording = null; return; }
    recording.context = { which, line, from, many, last: sentence >= all.length - 1 };
    aloud.classList.add('on');
    aloud.lastChild.textContent = t('ear.listening');
    message.replaceChildren(el('p', { class: 'fine' }, t('ear.note')));
  }
  async function heard() {
    const { which, line, from, many, last } = recording.context, wave = recording.stop(), mine = busy, shown = lines;
    recording = null;
    aloud.classList.remove('on');
    aloud.disabled = true;
    aloud.lastChild.textContent = t('tool.opening');
    let result;
    try { result = await tools.follow(wave, words(line).join(' ')); } catch (e) { console.error(e); }
    aloud.disabled = false;
    aloud.lastChild.textContent = t('reader.aloud');
    if (mine !== busy || shown !== lines) return;
    shown.clear();
    // Joined signs such as "word ।" count as one word on the page, so the scores are shared out again
    const spans = [...shown[which].spans].slice(from, from + many), parts = words(line).map(w => w.split(' ').length);
    let at = 0;
    const scores = parts.map(n => Math.max(...(result?.heard || [0]).slice(at, (at += n)), 0)), good = scores.filter(s => s >= 60).length;
    if (!result || !result.text) { message.replaceChildren(el('p', {}, t('ear.none'))); return; }
    spans.forEach((s, i) => setTimeout(() => s.classList.add(scores[i] >= 60 ? 'good' : 'soft'), calm() ? 0 : i * 70));
    message.replaceChildren(el('p', {}, good === many ? t('ear.all') : t('ear.result', { n: good, total: many })), !last && good * 3 >= many * 2 && button(t('reader.nextsentence'), () => { sentence++; listen(); }, { icon: 'mic' }) || '');
  }

  const keys = e => {
    if (e.target.closest?.('input,textarea,dialog,[role=radio]')) return;
    if (e.key === 'ArrowRight') turn(1); else if (e.key === 'ArrowLeft') turn(-1); else if (e.key === 'Escape') back('read');
    else if (e.key >= '1' && e.key <= '4') { steps.pick(+e.key); set({ bridge: +e.key }); lines.step(+e.key); drawAloud(); }
  };
  addEventListener('keydown', keys);
  let touch = null;
  picture.addEventListener('pointerdown', e => { touch = [e.clientX, e.clientY]; });
  picture.addEventListener('pointerup', e => { if (touch) { const dx = e.clientX - touch[0], dy = e.clientY - touch[1]; if (Math.abs(dx) > 44 && Math.abs(dx) > 1.5 * Math.abs(dy)) turn(dx < 0 ? 1 : -1); } touch = null; });

  const view = el('div', { class: 'reader' },
    el('header', {}, iconButton('close', t('close'), () => back('read')), el('strong', {}, titleOf(info)), count, meter),
    picture, el('div', { class: 'words' }, text, message, el('div', { class: 'aloud-row' }, aloud)),
    el('footer', {}, before, steps, after));
  return { view, full: true, title: titleOf(info), shown: () => draw(0), close() { over = true; quiet(); removeEventListener('keydown', keys); book.close(); } };
}
