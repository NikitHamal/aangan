// Getting started: one printed page, and what Aangan does with it.
import * as docs from '../docs.js';
import * as tools from '../tools.js';
import * as jobs from '../jobs.js';
import { button, choice, el, iconButton, say, stagger } from '../ui.js';
import { set, sizeText, state, t } from '../state.js';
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
  const [s, initialMissing] = await Promise.all([sample(), tools.missingEssentials()]);
  let missing = initialMissing, turn = 0;
  const first = s.paras[1];
  const box = b => ({ left: b[0] / s.w * 100 + '%', top: b[1] / s.h * 100 + '%', width: b[2] / s.w * 100 + '%', height: b[3] / s.h * 100 + '%' });
  const lines = s.lines.map((b, i) => el('i', { style: { ...box(b), '--n': i } })), beam = el('span', { class: 'beam' });
  const paper = el('div', { class: 'paper' }, el('img', { src: '../art/sample.jpg', alt: '', width: s.w, height: s.h }), lines, beam);
  const spoken = el('p', { lang: 'ne', class: 'spoken' }, first.t.split(' ').map((w, i) => [el('span', { class: 'word', style: { '--n': i } }, w), ' ']));
  const english = el('p', { lang: 'en', class: 'english' }, first.en);
  const stage = el('div', { class: 'stage' }, paper, el('div', { class: 'beside' }, spoken, english)), body = el('div', { class: 'step' }), dots = el('div', { class: 'dots', 'aria-hidden': 'true' }, Array.from({ length: 4 }, () => el('i')));
  const nextButton = button('', () => (at < 3 ? show(at + 1) : own()), { kind: 'gold' }), backButton = iconButton('back', t('back'), () => show(at - 1));
  const language = choice([{ value: 'ne', label: 'नेपाली', name: 'नेपाली' }, { value: 'en', label: 'English', name: 'English' }], state.app, app => set({ app }), { label: t('set.app'), kind: 'segments small' });
  const own = () => { at = 0; history.replaceState(history.state, '', '#/pages'); set({ ready: true }); };
  const names = ['hello', 'two', 'three', 'four'];
  function show(n) {
    at = Math.max(0, Math.min(3, n));
    stage.dataset.at = at;
    if (at < 2) {
      body.replaceChildren(el('h1', {}, t(names[at] + '.title')), el('p', { class: 'lead' }, t(names[at] + '.text')));
      nextButton.lastChild.textContent = t(at === 0 ? 'hello.start' : 'next');
      nextButton.className = 'button gold';
    } else if (at === 2) {
      if (missing && missing.length) {
        const list = missing.map(tool => t('tool.' + tool.id)).join(', ');
        const total = missing.reduce((a, tool) => a + tool.size, 0);
        body.replaceChildren(
          el('h1', {}, t('three.title')),
          el('p', { class: 'lead' }, t('three.text', { tools: list, size: sizeText(total) })),
          button(t('three.get'), () => {
            for (const tool of missing) jobs.download(tool.id).catch(e => say(t('error.' + (e.kind || 'net'))));
            show(3);
          }, { kind: 'gold', icon: 'download' })
        );
        nextButton.lastChild.textContent = t('three.skip');
        nextButton.className = 'button plain';
      } else {
        body.replaceChildren(el('h1', {}, t('three.title')), el('p', { class: 'lead' }, t(missing === null ? 'error.net' : 'three.ready')));
        nextButton.lastChild.textContent = t('next');
        nextButton.className = 'button gold';
      }
      const mine = ++turn;
      tools.missingEssentials().then(next => {
        if (mine !== turn || at !== 2) return;
        const same = (!next && !missing) || (next && missing && next.length === missing.length && next.every((x, i) => x.id === missing[i].id));
        if (!same) { missing = next; show(2); }
      });
    } else {
      body.replaceChildren(el('h1', {}, t('four.title')), button(t('four.sample'), async () => { const doc = await addSample(); at = 0; history.replaceState(history.state, '', '#/page/' + doc.id); set({ ready: true }); }, { kind: 'gold' }));
      nextButton.lastChild.textContent = t('four.own');
      nextButton.className = 'button plain';
    }
    stagger(body.children, 70);
    [...dots.children].forEach((d, i) => d.toggleAttribute('data-on', i === at));
    backButton.style.visibility = at ? 'visible' : 'hidden';
  }
  show(at);
  return { view: el('div', { class: 'start' }, el('header', {}, el('b', { class: 'mark' }, t('app')), language), stage, body, el('footer', {}, backButton, dots, nextButton)), full: true, title: '' };
}
