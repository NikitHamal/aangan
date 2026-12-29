// Practice: six questions made from the book that was read. The score only moves the bridge; no one else sees it.
import * as shelf from '../books.js';
import * as tools from '../tools.js';
import * as sound from '../sound.js';
import { nextBridge, practice, seedOf } from '../lesson.js';
import { button, calm, ease, el, icon, iconButton, move, stagger } from '../ui.js';
import { note, number, progress, set, state, t } from '../state.js';
import { bookCard, titleOf } from './library.js';
import { homeOf, schoolOf } from './reader.js';

export default async function practise({ id, extra, go, back }) {
  if (!id) {
    const mine = shelf.books().filter(b => shelf.isHere(b.id));
    return { title: t('nav.practise'), view: el('div', { class: 'page' }, el('header', { class: 'top' }, el('h1', {}, t('nav.practise'))),
      mine.length ? [el('p', { class: 'lead' }, t('practice.pick')), el('div', { class: 'grid' }, mine.map(b => bookCard(b, { onopen: () => go('practise/' + b.id) })))]
        : el('div', { class: 'empty' }, el('p', { class: 'lead' }, t('practice.first')), button(t('nav.read'), () => go('read'), { kind: 'gold' }))) };
  }
  const info = shelf.book(id), book = await shelf.open(id), home = homeOf(info), school = schoolOf(info);
  const pages = book.pages.map((_, n) => ({ text: { [home]: shelf.textOf(book, n, home), [school]: shelf.textOf(book, n, school) } }));
  let list, at, right;
  const body = el('div', { class: 'quiz' }), dots = el('div', { class: 'dots' });

  const hear = async text => { if ((school === 'ne' || school === 'en') && await tools.has('voice')) try { await sound.playSpeech(await tools.say(text, school, .92)); } catch { /* the question still works without sound */ } };
  const answered = (ok, first) => { if (ok && first) right++; dots.children[at].dataset.on = ok && first ? 'yes' : 'later'; };

  function ask() {
    if (at >= list.length) return result();
    const q = list[at];
    let tries = 0;
    const word = el('p', { class: 'reply', 'aria-live': 'polite' }), forward = button(t('next'), () => { at++; ask(); }, { kind: 'gold', disabled: true });
    const win = () => { answered(true, !tries); word.textContent = t('practice.right'); word.dataset.ok = 'yes'; forward.disabled = false; forward.focus({ preventScroll: true }); };
    const miss = () => { tries++; answered(false); word.textContent = t('practice.wrong'); word.dataset.ok = 'no'; };
    const wrongShake = n => { if (!calm()) n.animate([{ transform: 'none' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 260 }); };
    const options = (view, right, kind) => el('div', { class: 'options ' + kind }, q.options.map((o, i) => {
      const b = el('button', { type: 'button', onclick: () => {
        if (!forward.disabled) return;
        if (i === right) { b.dataset.ok = 'yes'; win(); if (q.kind === 'meaning') hear(o); } else { b.dataset.ok = 'no'; b.disabled = true; miss(); wrongShake(b); }
      } }, view(o));
      return b;
    }));
    let task;
    if (q.kind === 'picture') task = options(o => el('img', { src: book.picture(o), alt: '' }), q.answer, 'pictures');
    else if (q.kind === 'meaning') task = options(o => o, q.answer, 'lines');
    else {
      const chosen = [], line = el('div', { class: 'built', lang: school }), bank = el('div', { class: 'bank', lang: school });
      const tiles = q.options.map(w => el('button', { type: 'button', class: 'tile', onclick() { put(this); } }, w));
      const slide = (tile, to) => { const a = tile.getBoundingClientRect(); to.append(tile); const b = tile.getBoundingClientRect(); if (!calm()) tile.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` }, { transform: 'none' }], { duration: 320, easing: ease }); };
      const put = tile => {
        if (!forward.disabled) return;
        const i = chosen.indexOf(tile);
        if (i >= 0) { chosen.splice(i, 1); slide(tile, bank); return; }
        chosen.push(tile); slide(tile, line);
        if (chosen.length < tiles.length) return;
        if (chosen.every((x, n) => x.textContent === q.words[n])) { line.dataset.ok = 'yes'; win(); hear(q.words.join(' ')); }
        else { miss(); wrongShake(line); const keep = chosen.findIndex((x, n) => x.textContent !== q.words[n]); chosen.splice(keep).forEach(x => slide(x, bank)); }
      };
      bank.append(...tiles);
      task = el('div', {}, line, bank);
    }
    body.replaceChildren(el('small', {}, t('practice.' + q.kind, { lang: t(school) })), el('p', { class: 'asked', lang: home }, q.text), task, el('div', { class: 'after' }, word, forward));
    stagger(body.children, 60);
  }
  function result() {
    const old = state.bridge, step = nextBridge(old, right, list.length), p = progress(id);
    note(id, { rounds: p.rounds + 1, best: Math.max(p.best || 0, right) });
    set({ bridge: step });
    const ring = el('div', { class: 'score', role: 'img', 'aria-label': t('practice.score', { n: right, total: list.length }) }, list.map((_, i) => el('i', { 'data-on': i < right })), el('b', {}, number(right)));
    body.replaceChildren(ring, el('h1', {}, t('practice.score', { n: right, total: list.length })), el('p', { class: 'lead' }, step > old ? t('practice.up', { lang: t(school) }) : step < old ? t('practice.down', { lang: t(home) }) : t('practice.stay')),
      el('div', { class: 'actions' }, button(t('practice.more'), begin, { kind: 'gold' }), button(t('book.open'), () => go('book/' + id)), button(t('nav.read'), () => go('read'), { kind: 'quiet' })));
    stagger(body.children, 80);
  }
  function begin() {
    list = practice(pages, home, school, seedOf(id, progress(id).rounds)); at = 0; right = 0;
    dots.replaceChildren(...list.map(() => el('i')));
    if (!list.length) return body.replaceChildren(el('p', { class: 'lead' }, t('practice.few')), button(t('nav.read'), () => go('read'), { kind: 'gold' }));
    ask();
  }
  const view = el('div', { class: 'practice' }, el('header', {}, iconButton('close', t('close'), () => back('practise')), el('strong', {}, titleOf(info)), dots), body);
  return { view, full: true, title: titleOf(info), shown() {
    if (extra !== 'end') return begin();
    // The end of a book: a moment for the child before any question
    body.replaceChildren(el('img', { class: 'end-art', src: book.picture(book.pages.length - 1), alt: '' }), el('h1', {}, t('reader.end')), el('div', { class: 'actions' }, button(t('book.practise'), begin, { kind: 'gold' }), button(t('nav.read'), () => go('read'))));
    stagger(body.children, 90);
  }, close() { sound.stop(); book.close(); } };
}
