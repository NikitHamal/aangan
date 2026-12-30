// Getting started: one printed page, and what Aangan does with it.
import * as docs from '../docs.js';
import { button, calm, choice, ease, el, icon, iconButton, moveFocus, stagger } from '../ui.js';
import { brand, plate } from '../look.js';
import { set, state, t } from '../state.js';
let at = 0;

/** The sample page: its picture and its lines, made with the same page reader. */
export const sample = async () => (await fetch(new URL('../../data/sample.json', import.meta.url))).json();
export async function addSample() {
  const s = await sample(), old = docs.list().find(d => d.sample);
  if (old) return old;
  const picture = await (await fetch(new URL('../../art/sample.jpg', import.meta.url))).blob(), doc = await docs.add({ title: s.title, from: 'scan', pages: [{ state: 'read', w: s.w, h: s.h, paras: s.paras.map(({ t, b }) => ({ t, b })) }], pictures: [picture] });
  doc.sample = true; await docs.save(doc);
  return doc;
}

export default async function start({ go }) {
  const s = await sample(), first = s.paras[1];
  const box = b => ({ left: b[0] / s.w * 100 + '%', top: b[1] / s.h * 100 + '%', width: b[2] / s.w * 100 + '%', height: b[3] / s.h * 100 + '%' });
  const lines = s.lines.map((b, i) => el('i', { style: { ...box(b), '--n': i } })), beam = el('span', { class: 'beam' });
  const paper = el('div', { class: 'paper' }, el('img', { src: '../art/sample.jpg', alt: '', width: s.w, height: s.h }), lines, beam);
  const spoken = el('p', { lang: 'ne', class: 'spoken' }, first.t.split(' ').map((w, i) => [el('span', { class: 'word', style: { '--n': i } }, w), ' ']));
  const english = el('p', { lang: 'en', class: 'english' }, first.en);
  const stage = el('div', { class: 'stage' }, paper, plate('b-scan', 2 / 3), el('div', { class: 'beside' }, spoken, english)), body = el('div', { class: 'step' }), dots = el('div', { class: 'dots', 'aria-hidden': 'true' }, Array.from({ length: 3 }, () => el('i')));
  const status = el('p', { class: 'sr-only', role: 'status', 'aria-atomic': 'true' });
  const nextButton = button('', () => (at < 2 ? show(at + 1, true) : own()), { kind: 'gold' }), backButton = iconButton('back', t('back'), () => show(at - 1, true));
  const language = choice([{ value: 'ne', label: 'नेपाली', name: 'नेपाली', lang: 'ne' }, { value: 'en', label: 'English', name: 'English', lang: 'en' }], state.app, app => set({ app }), { label: t('set.app'), kind: 'segments small' });
  const own = () => { at = 0; history.replaceState(history.state, '', '#/pages'); set({ ready: true }); };
  const names = ['hello', 'two', 'four'];
  function show(n, changed = false) {
    at = Math.max(0, n);
    stage.dataset.at = at;
    const heading = el('h1', {}, t(names[at] + '.title'));
    body.replaceChildren(heading, at < 2 ? el('p', { class: 'lead' }, t(names[at] + '.text')) : button(t('four.sample'), async () => { const doc = await addSample(); at = 0; history.replaceState(history.state, '', '#/page/' + doc.id); set({ ready: true }); }, { kind: 'gold' }));
    stagger(body.children, 70);
    [...dots.children].forEach((d, i) => d.toggleAttribute('data-on', i === at));
    status.textContent = t('page.of', { n: at + 1, total: names.length });
    nextButton.lastChild.textContent = t(at === 0 ? 'hello.start' : at === 2 ? 'four.own' : 'next');
    nextButton.className = 'button ' + (at === 2 ? 'plain' : 'gold');
    backButton.style.visibility = at ? 'visible' : 'hidden';
    if (changed) moveFocus(heading);
  }
  show(at);
  return { view: el('div', { class: 'start' }, el('header', {}, el('b', { class: 'mark' }, brand(), t('app')), language), stage, body, el('footer', {}, backButton, dots, nextButton, status)), full: true, title: '' };
}
