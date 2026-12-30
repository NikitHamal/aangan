// What a tapped word opens: its sound, its meaning, and a way to keep it.
import * as dict from './dict.js';
import * as saved from './words.js';
import * as tools from './tools.js';
import * as sound from './sound.js';
import { translate, target, way } from './translate.js';
import { langOf } from '../engine/shared/page.js';
import { button, el, icon, iconButton, sheet } from './ui.js';
import { need } from './tool-card.js';
import { app } from './hands.js';
import { site, t } from './state.js';
import { lookupSampleWord } from './samples.js';

export const sayIt = async text => { sound.unlock(); const v = await tools.activeVoice(); if (await need(v)) await sound.playSpeech(await tools.say(text, langOf(text))); };
export const meaning = row => el('li', {}, el('span', { lang: langOf(row.means[0]) }, row.means.slice(0, 5).join('; ')), el('small', {}, [row.part && t('part.' + row.part), row.kind === 'm' && t('dict.machine')].filter(Boolean).join(' · ')));

export function wordCard({ word, sentence, onclose, hear, aloud, edit, demo = false }) {
  const plain = dict.clean(word), lang = langOf(plain || word), body = el('div', { class: 'meaning' }), keep = button(t('word.save'), () => {}, { icon: 'plus' });
  const box = sheet(plain || word, body, el('div', { class: 'menu' },
    hear && el('button', { type: 'button', onclick: () => { box.close(); hear(); } }, icon('play'), el('span', {}, t('word.from'))),
    aloud && el('button', { type: 'button', onclick: () => { box.close(); aloud(); } }, icon('mic'), el('span', {}, t('word.aloud'))),
    site.teacher && sentence && el('button', { type: 'button', onclick: () => { box.close(); app.ask(t('ask.word', { word: plain || word, sentence })); } }, icon('teacher'), el('span', {}, t('page.ask'))),
    edit && el('button', { type: 'button', onclick: () => { box.close(); edit(); } }, icon('write'), el('span', {}, t('page.correct')))));
  box.classList.add('word-sheet'); box.querySelector('h2').lang = lang;
  box.querySelector('header h2').after(iconButton('speaker', t('reader.listen'), () => sayIt(plain || word), { class: 'icon-button hear' }));
  box.done.then(() => onclose?.());
  const draw = async () => {
    const hasDict = await dict.here();
    const mine = saved.list().find(w => w.word === (plain || word));
    if (!hasDict && !demo && mine?.means) {  // a kept word brings its own meaning along
      const mark = () => { const on = saved.has(mine.word); keep.setAttribute('aria-pressed', on); keep.replaceChildren(icon(on ? 'check' : 'plus'), el('span', {}, t(on ? 'word.saved' : 'word.save'))); };
      keep.onclick = async () => { saved.has(mine.word) ? await saved.remove(mine.word) : await saved.add(mine); mark(); };
      body.replaceChildren(el('ul', {}, el('li', {}, el('span', { lang: langOf(mine.means) }, mine.means))), keep); mark(); return;
    }
    if (!hasDict && !demo) { body.replaceChildren(button(t('dict.get'), async () => { if (await need('dict')) draw(); }, { icon: 'download' })); return; }
    const found = (hasDict ? await dict.look(word) : null) || (demo ? await lookupSampleWord(word) : null);
    let line = found?.rows.flatMap(r => r.means).slice(0, 3).join('; ');
    const entry = found?.word || plain;
    const mark = () => { const on = saved.has(entry); keep.setAttribute('aria-pressed', on); keep.replaceChildren(icon(on ? 'check' : 'plus'), el('span', {}, t(on ? 'word.saved' : 'word.save'))); };
    keep.onclick = async () => { saved.has(entry) ? await saved.remove(entry) : await saved.add({ word: entry, means: line || '', sentence, lang }); mark(); };
    if (found) body.replaceChildren(found.word !== plain.toLowerCase() && found.word !== plain && el('p', { class: 'root', lang }, found.word) || '', el('ul', {}, found.rows.slice(0, 5).map(r => (lang === 'en' && langOf(r.word) === 'ne' ? el('li', {}, el('span', { lang: 'ne' }, r.word), el('small', {}, r.kind === 'm' ? t('dict.machine') : '')) : meaning(r)))), keep);
    if (found && lang === 'en') line = found.rows.map(r => (langOf(r.word) === 'ne' ? r.word : r.means[0])).slice(0, 3).join('; ');
    if (!found) {
      if (!hasDict && demo) body.replaceChildren(button(t('dict.get'), async () => { if (await need('dict')) draw(); }, { icon: 'download' }));
      else if (await way(lang)) { body.replaceChildren(el('p', { class: 'lead' }, '…')); try { line = (await translate(plain, lang)).text; body.replaceChildren(el('ul', {}, el('li', {}, el('span', { lang: target(lang) }, line), el('small', {}, t('dict.machine')))), keep); } catch { body.replaceChildren(el('p', { class: 'lead' }, t('dict.none'))); } }
      else body.replaceChildren(el('p', { class: 'lead' }, t('dict.none')));
    }
    mark();
  };
  draw();
  return box;
}
