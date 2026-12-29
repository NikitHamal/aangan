// Words: look one up, keep it, and meet it again when it is due.
import * as dict from '../dict.js';
import * as saved from '../words.js';
import { button, choice, el, icon, iconButton, move, say, stagger } from '../ui.js';
import { langOf } from '../../engine/shared/page.js';
import { need } from '../tool-card.js';
import { writing } from '../writing.js';
import { sayIt, meaning, wordCard } from '../word-card.js';
import { t } from '../state.js';

export default async function words({ id, extra, go }) {
  if (id === 'practise') return practise(go, extra === 'cram' ? 'cram' : 'scheduled');
  const results = el('div', { class: 'list results', 'aria-live': 'polite' }), mine = el('div', { class: 'list' }), due = el('div', { class: 'words-practice' });
  let ticket = 0;
  const search = async q => {
    const me = ++ticket;
    if (!q.trim()) { results.replaceChildren(); home.hidden = false; return; }
    if (!await dict.here()) { if (me !== ticket) return; home.hidden = true; results.replaceChildren(button(t('dict.get'), async () => { if (await need('dict')) search(q); }, { icon: 'download' })); return; }
    const rows = await dict.find(q);
    if (me !== ticket) return;
    home.hidden = true;
    results.replaceChildren(...rows.map(r => el('button', { type: 'button', onclick: () => wordCard({ word: r.word, onclose: draw }) }, el('span', {}, el('strong', { lang: langOf(r.word) }, r.word), el('small', {}, r.means.slice(0, 4).join('; '))), r.kind === 'm' && el('small', { class: 'by' }, t('dict.machine')))), ...(rows.length ? [] : [el('p', { class: 'lead' }, t('dict.none'))]));
  };
  const draw = () => {
    const all = saved.list(), ready = saved.due().length;
    due.hidden = !all.length;
    if (ready) {
      due.replaceChildren(
        el('button', { type: 'button', class: 'scan-now words-due', onclick: () => go('words/practise/scheduled') }, icon('again'), el('strong', {}, t('words.due', { n: ready }))),
        button(t('words.all'), () => go('words/practise/cram'), { icon: 'again' }),
      );
    } else if (all.length) {
      due.replaceChildren(el('button', { type: 'button', class: 'scan-now words-all', onclick: () => go('words/practise/cram') }, icon('again'), el('strong', {}, t('words.all'))));
    } else {
      due.replaceChildren();
    }
    mine.replaceChildren(...all.map(w => el('div', { class: 'kept' }, iconButton('speaker', t('reader.listen'), () => sayIt(w.word)), el('button', { type: 'button', onclick: () => wordCard({ word: w.word, sentence: w.sentence, onclose: draw }) }, el('span', {}, el('strong', { lang: w.lang }, w.word), el('small', {}, w.means))), iconButton('trash', t('word.remove'), async () => { await saved.remove(w.word); draw(); }))));
    if (!all.length) mine.append(el('p', { class: 'lead' }, t('words.none')));
  };
  const home = el('div', { class: 'stackd' }, due, el('section', {}, el('h2', {}, t('words.mine')), mine));
  const field = writing('', search, { line: true, label: t('words.search') });
  draw();
  return { view: el('div', { class: 'page narrow' }, el('header', { class: 'top' }, el('h1', {}, t('nav.words'))), field, results, home), title: t('nav.words'), shown: () => stagger(mine.children), close: field.close };
}

function practise(go, mode = 'scheduled') {
  const isCram = mode === 'cram';
  const initial = isCram ? saved.cram() : saved.due();
  const queue = initial.map((word, slot) => ({ word, slot }));
  const repeats = Array(initial.length).fill(0);
  const states = Array(initial.length).fill('');
  const body = el('div', { class: 'card-of' }), dots = el('div', { class: 'dots', 'aria-hidden': 'true' }, initial.map(() => el('i')));
  let at = 0;
  const drawDots = active => [...dots.children].forEach((d, i) => {
    if (i === active) d.dataset.on = '';
    else if (states[i]) d.dataset.on = states[i];
    else delete d.dataset.on;
  });
  const show = () => {
    const item = queue[at];
    if (!item) { drawDots(-1); body.replaceChildren(el('h1', {}, t(isCram ? 'words.over.all' : 'words.over')), button(t('done'), () => go('words', true), { kind: 'gold' })); return; }
    const { word: w, slot } = item;
    drawDots(slot);
    let answered = false;  // a quick second tap must not answer for the next word
    const answer = async right => {
      if (answered) return;
      answered = true;
      await saved.answer(w.word, right, isCram);
      states[slot] = right ? 'yes' : 'later';
      if (!right && repeats[slot] < 2) { repeats[slot]++; queue.push({ word: w, slot }); }
      at++;
      show();
    };
    const back = el('div', { class: 'back', hidden: true }, el('p', { class: 'means' }, w.means), w.sentence && el('p', { class: 'lead', lang: w.lang }, w.sentence), el('div', { class: 'actions' }, button(t('words.no'), () => answer(false)), button(t('words.yes'), () => answer(true), { kind: 'gold' })));
    const turn = button(t('words.show'), () => { back.hidden = false; turn.hidden = true; move(back, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], 350); }, { kind: 'gold' });
    body.replaceChildren(el('div', { class: 'big-word' }, el('h1', { lang: w.lang }, w.word), iconButton('speaker', t('reader.listen'), () => sayIt(w.word), { class: 'icon-button round' })), back, turn);
    move(body, [{ opacity: 0, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }], 350);
  };
  show();
  return { view: el('div', { class: 'practice' }, el('header', {}, iconButton('close', t('close'), () => go('words', true)), el('strong', {}), dots), body), full: true, title: t('nav.words') };
}
