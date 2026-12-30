// What can be done with a document as a whole, from its own screen and from the shelf.
import * as docs from './docs.js';
import * as bring from './bring.js';
import { button, el, saveFile, say, sheet } from './ui.js';
import { copy } from './menu.js';
import { state, t } from './state.js';

export const textOf = doc => doc.pages.map(p => (p.paras || []).map(x => x.t + (state.both && x.tr ? '\n' + x.tr : '')).join('\n\n') + (p.note ? `\n\n[${p.note}]` : '')).join('\n\n\n');
export const copied = text => copy(text).then(() => say(t('page.copied')), () => {});
export const saveText = doc => saveFile(new Blob([textOf(doc)], { type: 'text/plain;charset=utf-8' }), bring.nameOf(doc).replace(/[\\/:*?"<>|\s]+/g, '-') + '.txt');
export function rename(doc, after) {
  const input = el('input', { type: 'text', value: doc.title, maxLength: 80, 'aria-label': t('page.rename') });
  const box = sheet(t('page.rename'), el('form', { class: 'form', onsubmit: async e => { e.preventDefault(); doc.title = input.value.trim(); await docs.save(doc); after(); box.close(); } }, input, el('button', { type: 'submit', class: 'button gold' }, el('span', {}, t('save')))));
  input.focus();
}
export function remove(doc, after) {
  const box = sheet(t('page.delete'), el('p', { class: 'lead' }, bring.nameOf(doc)), el('div', { class: 'actions' }, button(t('delete'), async () => { box.close(); await docs.remove(doc.id); after(); }, { kind: 'danger' }), button(t('cancel'), () => box.close())));
}
