// Words: look one up, keep it, and meet it again when it is due.
import * as dict from '../dict.js';
import * as saved from '../words.js';
import { button, el, icon, iconButton, move, moveFocus, stagger } from '../ui.js';
import { langOf } from '../../engine/shared/page.js';
import { menu } from '../menu.js';
import { copied } from '../doc-acts.js';
import { need } from '../tool-card.js';
import { writing } from '../writing.js';
import { sayIt, meaning, wordCard } from '../word-card.js';
import { plate, sprout } from '../look.js';
import { state, t } from '../state.js';

export default async function words({ id, go }) {
  if (id === 'practise') return practise(go);
  const results = el('div', { class: 'list results', 'aria-live': 'polite' }), mine = el('div', { class: 'list garden' }), due = el('div');
  let ticket = 0;
  const row = (i, key, run, rest) => ({ icon: icon(i), label: t(key), run, ...rest });
  const rowsOf = (node, w, kept) => [row('words', 'words.show', () => node.click()), row('speaker', 'reader.listen', () => sayIt(w.word)), row('copy', 'menu.copy', () => copied(w.word)), kept && row('trash', 'word.remove', async () => { await saved.remove(w.word); draw(); }, { danger: true })];
  const withMenu = (node, w, kept) => menu(node, () => rowsOf(node, w, kept));
  const search = async q => {
    const me = ++ticket;
    if (!q.trim()) { results.replaceChildren(); home.hidden = false; return; }
    if (!await dict.here()) { if (me !== ticket) return; home.hidden = true; results.replaceChildren(button(t('dict.get'), async () => { if (await need('dict')) search(q); }, { icon: 'download' })); return; }
    const rows = await dict.find(q);
    if (me !== ticket) return;
    home.hidden = true;
    results.replaceChildren(...rows.map(r => withMenu(el('button', { type: 'button', onclick: () => wordCard({ word: r.word, onclose: draw }) }, el('span', {}, el('strong', { lang: langOf(r.word) }, r.word), el('small', {}, r.means.slice(0, 4).join('; '))), r.kind === 'm' && el('small', { class: 'by' }, t('dict.machine'))), r)), ...(rows.length ? [] : [el('p', { class: 'lead' }, t('dict.none'))]));
  };
  const draw = (focusAt = -1) => {
    const all = saved.list(), ready = saved.due().length;
    due.replaceChildren(ready ? el('button', { type: 'button', class: 'scan-now words-due fold', 'aria-label': t('words.due', { n: ready }), onclick: () => go('words/practise') }, el('strong', {}, t('words.practise', { n: ready })), el('span', { class: 'disc' }, icon('play')), plate('growing:' + state.app, 640 / 1200)) : '');
    mine.replaceChildren(...all.map(w => withMenu(el('button', { type: 'button', class: 'kept', onclick: () => wordCard({ word: w.word, sentence: w.sentence, onclose: draw }) }, sprout(w.step || 0), el('strong', { lang: w.lang }, w.word), el('small', {}, w.means)), w, true)));
    mine.classList.toggle('none', !all.length); if (!all.length) mine.append(plate('t-dict', 760 / 960), el('p', { class: 'lead' }, t('words.none')));
    if (focusAt >= 0) {
      const target = mine.children[focusAt] || field.box;
      moveFocus(target);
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
      const finishBtn = button(t('done'), () => go('words', true), { kind: 'gold' });
      body.classList.add('over');
      body.replaceChildren(plate('growing:' + state.app, 640 / 1200), el('h1', {}, t('words.over')), finishBtn);
      if (focus) moveFocus(finishBtn);
      return;
    }
    dots.children[at].dataset.on = '';
    let answered = false;  // a quick second tap must not answer for the next word
    const answer = async right => { if (answered) return; answered = true; await saved.answer(w.word, right); dots.children[at].dataset.on = right ? 'yes' : 'later'; at++; show(true); };
    const noBtn = button(t('words.no'), () => answer(false));
    const yesBtn = button(t('words.yes'), () => answer(true), { kind: 'gold' });
    const back = el('div', { class: 'back', hidden: true }, el('p', { class: 'means' }, w.means), w.sentence && el('p', { class: 'lead', lang: w.lang }, w.sentence), el('div', { class: 'actions' }, noBtn, yesBtn));
    const turn = button(t('words.show'), () => { back.hidden = false; turn.hidden = true; move(back, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], 350); moveFocus(yesBtn); }, { kind: 'gold' });
    body.replaceChildren(el('div', { class: 'big-word' }, el('h1', { lang: w.lang }, w.word), iconButton('speaker', `${t('reader.listen')}: ${w.word}`, () => sayIt(w.word), { class: 'icon-button round' })), back, turn);
    move(body, [{ opacity: 0, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }], 350);
    if (focus) moveFocus(turn);
  };
  show();
  return { view: el('div', { class: 'practice' }, el('header', {}, iconButton('close', t('close'), () => go('words', true)), el('strong', {}), dots), body), full: true, title: t('nav.words') };
}
