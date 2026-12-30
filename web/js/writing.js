// The text box used everywhere: type Nepali with Roman letters, or say it.
import * as tools from './tools.js';
import * as sound from './sound.js';
import { el, iconButton, say } from './ui.js';
import { need } from './tool-card.js';
import { t } from './state.js';

/** Listens once and gives the words. The button shows that the microphone is open. */
export function dictation(onText) {
  let recorder = null;
  const end = async () => {
    const r = recorder; recorder = null; b.classList.remove('on');
    const wave = r.stop();
    if (wave.length < 5000) return;
    b.disabled = true;
    try { const text = await tools.dictate(wave); text ? onText(text) : say(t('ear.none')); } catch (e) { console.error(e); say(t('ear.none')); }
    b.disabled = false;
  };
  const b = iconButton('mic', t('write.speak'), async () => {
    if (recorder) return end();
    sound.unlock();
    if (!await need('ear')) return;
    tools.warm('ear');
    try { recorder = await sound.record({ onLevel: v => b.style.setProperty('--loud', v), onQuiet: () => recorder && end(), most: 20 }); b.classList.add('on'); } catch { say(t('mic.denied')); }
  }, { class: 'icon-button speak' });
  b.quiet = () => { recorder?.stop(); recorder = null; b.classList.remove('on'); };
  return b;
}

export function writing(value, onchange, { rows = 3, label = t('bring.text'), line = false, lang = 'ne' } = {}) {
  let roman = false, ticket = 0;
  const waiting = new Set();
  const choices = el('div', { class: 'choices' });
  const box = el(line ? 'input' : 'textarea', { ...(line ? { type: 'text' } : { rows }), value, lang, placeholder: label, 'aria-label': label, spellcheck: false, autocomplete: 'off' });
  const put = (from, to, text) => { box.value = box.value.slice(0, from) + text + box.value.slice(to); box.setSelectionRange(from + text.length, from + text.length); onchange(box.value); };
  box.addEventListener('input', async () => {
    onchange(box.value);
    if (!roman) return;
    const mine = ++ticket, head = box.value.slice(0, box.selectionStart), now = head.match(/[A-Za-z']+$/), ended = head.match(/([A-Za-z']+)([\s.,!?।]+)$/);
    if (ended) {
      // Words may wait here while the model opens. One that is replaced moves the places of those after it
      const mine = { from: head.length - ended[0].length }; waiting.add(mine);
      const word = await tools.convert(ended[1]).catch(() => ended[1]), { from } = mine;
      waiting.delete(mine);
      if (box.value.slice(from, from + ended[1].length) !== ended[1]) return;
      const more = word.length - ended[1].length, caret = box.selectionStart + (box.selectionStart > from ? more : 0);
      for (const w of waiting) if (w.from > from) w.from += more;
      put(from, from + ended[1].length, word); box.setSelectionRange(caret, caret); choices.replaceChildren();
    } else if (now) {
      const list = await tools.choices(now[0]).catch(() => []);
      if (mine === ticket) choices.replaceChildren(...list.map(w => el('button', { type: 'button', lang: 'ne', onclick: () => { const from = box.value.lastIndexOf(now[0], box.selectionStart); if (from < 0) return; put(from, from + now[0].length, line ? w : w + ' '); box.focus(); choices.replaceChildren(); } }, w)));
    } else choices.replaceChildren();
  });
  const toggle = el('button', { type: 'button', class: 'button small', 'aria-pressed': 'false', onclick: async () => {
    if (!roman && !await need('keys')) return;
    roman = !roman; toggle.setAttribute('aria-pressed', roman); choices.replaceChildren(); if (roman) tools.warm('keys'); box.focus();
  } }, t('write.roman'));
  const mic = dictation(text => { const at = box.selectionStart ?? box.value.length, gap = at && !/\s$/.test(box.value.slice(0, at)) ? ' ' : ''; line ? put(0, box.value.length, text) : put(at, at, gap + text + ' '); });
  const view = el('div', { class: 'writing' }, box, el('div', { class: 'under' }, choices, toggle, mic));
  view.box = box; view.close = mic.quiet;
  return view;
}
