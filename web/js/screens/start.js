// Getting started: five steps along the painted wall.
import * as shelf from '../books.js';
import { frieze } from '../frieze.js';
import { bridge, button, choice, el, iconButton, stagger } from '../ui.js';
import { pair } from '../pair.js';
import { bookCard } from './library.js';
import { set, state, t } from '../state.js';

let at = 0;

export default async function start({ go }) {
  // Two printed lines from the books, not written for this screen
  const demo = await (await fetch(new URL('../../data/demo.json', import.meta.url))).json();
  const wall = await frieze({ eager: 2 }), body = el('div', { class: 'step' }), dots = el('div', { class: 'dots', 'aria-hidden': 'true' }, Array.from({ length: 5 }, () => el('i')));
  const nextButton = button('', () => (at < 4 ? show(at + 1) : finish()), { kind: 'gold' }), backButton = iconButton('back', t('back'), () => show(at - 1));
  const language = choice([{ value: 'ne', label: 'नेपाली', name: 'नेपाली' }, { value: 'en', label: 'English', name: 'English' }], state.app, app => set({ app }), { label: t('set.app'), kind: 'segments small' });
  const finish = () => { at = 0; set({ ready: true }); go('read', true); };

  const steps = [
    () => [el('h1', {}, t('hello.title')), el('p', { class: 'lead' }, t('hello.text'))],
    () => [el('h1', {}, t('home.title')), choice(['thl', 'thr', 'ne'].map(v => ({ value: v, label: t(v === 'ne' ? 'home.ne' : v), name: t(v === 'ne' ? 'home.ne' : v) })), state.home,
      home => set({ home, school: home === 'ne' ? 'en' : 'ne' }), { label: t('home.title'), kind: 'rows' }),
    el('details', { class: 'quiet' }, el('summary', {}, t('home.other')), el('p', {}, t('home.other.text')))],
    () => [el('h1', {}, t('class.title')), choice([1, 2, 3, 4, 0].map(v => ({ value: v, label: t(v ? 'class.' + v : 'class.any'), name: t(v ? 'class.' + v : 'class.any') })), state.level, level => set({ level }), { label: t('class.title'), kind: 'rows two' })],
    () => {
      const [home, school] = demo[state.home] || demo.thl, lines = pair({ home, school, homeLang: state.home, schoolLang: state.school, step: state.bridge });
      return [el('h1', {}, t('bridge.title')), el('p', { class: 'lead' }, t('bridge.text')), el('div', { class: 'demo' }, lines.view), bridge(state.bridge, n => { set({ bridge: n }); lines.step(n); })];
    },
    () => {
      const mine = shelf.books().filter(b => b.langs.includes(state.home) && !b.id.startsWith('603230'));
      const fit = mine.filter(b => !state.level || b.level === state.level).sort((a, b) => a.size - b.size).slice(0, 3);
      const cards = (fit.length ? fit : mine.slice(0, 3)).map(b => bookCard(b, { onopen: () => { at = 0; set({ ready: true }); go('book/' + b.id, true); }, direct: true }));
      return [el('h1', {}, t('first.title')), el('p', { class: 'lead' }, t('first.text')), cards.length ? el('div', { class: 'grid three' }, cards) : el('p', {}, t('error.catalog'))];
    },
  ];
  function show(n) {
    at = Math.max(0, n);
    body.replaceChildren(...steps[at]());
    stagger(body.children, 70);
    wall.go(at);
    [...dots.children].forEach((d, i) => d.toggleAttribute('data-on', i === at));
    nextButton.lastChild.textContent = t(at === 0 ? 'hello.start' : at === 4 ? 'skip' : 'next');
    nextButton.className = 'button ' + (at === 4 ? 'plain' : 'gold');
    backButton.style.visibility = at ? 'visible' : 'hidden';
  }
  const view = el('div', { class: 'start' }, el('header', {}, el('b', { class: 'mark' }, 'आँगन'), language), wall, body, el('footer', {}, backButton, dots, nextButton));
  show(at);
  return { view, full: true, title: '' };
}
