// Words: look one up, keep it, and meet it again when it is due.
import * as dict from '../dict.js';
import * as saved from '../words.js';
import { button, choice, el, icon, iconButton, move, moveFocus, say, stagger } from '../ui.js';
import { langOf } from '../../engine/shared/page.js';
import { need } from '../tool-card.js';
import { writing } from '../writing.js';
import { sayIt, meaning, wordCard } from '../word-card.js';
import { t } from '../state.js';

export default async function words({ id, go }) {
  if (id === 'practise') return practise(go);
  const results = el('div', { class: 'list results', 'aria-live': 'polite' }), mine = el('div', { class: 'list' }), due = el('div');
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
  const draw = (focusAt = -1) => {
    const all = saved.list(), ready = saved.due().length;
    due.replaceChildren(ready ? el('button', { type: 'button', class: 'scan-now words-due', onclick: () => go('words/practise') }, icon('again'), el('strong', {}, t('words.due', { n: ready }))) : '');
    mine.replaceChildren(...all.map((w, i) => el('div', { class: 'kept' }, iconButton('speaker', t('reader.listen'), () => sayIt(w.word)), el('button', { type: 'button', onclick: () => wordCard({ word: w.word, sentence: w.sentence, onclose: () => draw() }) }, el('span', {}, el('strong', { lang: w.lang }, w.word), el('small', {}, w.means))), iconButton('trash', t('word.remove'), async () => { await saved.remove(w.word); draw(i); }))));
    if (!all.length) {
      const empty = el('p', { class: 'lead' }, t('words.none'));
      mine.append(empty);
      if (focusAt >= 0) moveFocus(empty);
    } else if (focusAt >= 0) {
      const row = mine.children[Math.min(focusAt, all.length - 1)];
      moveFocus(row?.children[1] || row?.querySelector('button'));
    }
  };
  const home = el('div', { class: 'stackd' }, due, el('section', {}, el('h2', {}, t('words.mine')), mine));
  const field = writing('', search, { line: true, label: t('words.search') });
  draw();
  return { view: el('div', { class: 'page narrow' }, el('header', { class: 'top' }, el('h1', {}, t('nav.words'))), field, results, home), title: t('nav.words'), shown: () => stagger(mine.children), close: field.close };
}

function practise(go) {
  const round = saved.due(), total = round.length, body = el('div', { class: 'card-of' }), dots = el('div', { class: 'dots', 'aria-hidden': 'true' }, round.map(() => el('i')));
  let at = 0;
  const show = (focus = false) => {
    const w = round[at];
    if (!w) {
      const heading = el('h1', {}, t('words.over'));
      body.replaceChildren(heading, button(t('done'), () => go('words', true), { kind: 'gold' }));
      if (focus) moveFocus(heading);
      return;
    }
    dots.children[at].dataset.on = '';
    let answered = false;  // a quick second tap must not answer for the next word
    const answer = async right => { if (answered) return; answered = true; await saved.answer(w.word, right); dots.children[at].dataset.on = right ? 'yes' : 'later'; at++; show(true); };
    const no = button(t('words.no'), () => answer(false));
    const yes = button(t('words.yes'), () => answer(true), { kind: 'gold' });
    const back = el('div', { class: 'back', hidden: true }, el('p', { class: 'means' }, w.means), w.sentence && el('p', { class: 'lead', lang: w.lang }, w.sentence), el('div', { class: 'actions' }, no, yes));
    const turn = button(t('words.show'), () => { back.hidden = false; turn.hidden = true; moveFocus(no); move(back, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], 350); }, { kind: 'gold' });
    const heading = el('h1', { lang: w.lang }, w.word);
    body.replaceChildren(el('div', { class: 'big-word' }, heading, iconButton('speaker', t('reader.listen'), () => sayIt(w.word), { class: 'icon-button round' })), back, turn);
    move(body, [{ opacity: 0, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }], 350);
    if (focus) moveFocus(heading);
  };
  show();
  return { view: el('div', { class: 'practice' }, el('header', {}, iconButton('close', t('close'), () => go('words', true)), el('strong', {}), dots), body), full: true, title: t('nav.words') };
}
