// Dedicated full-screen note-taking and writing workspace with Roman-to-Nepali transliteration and voice dictation.
import * as bring from '../bring.js';
import { button, el, field as labeledField, iconButton } from '../ui.js';
import '../look.js';
import { t } from '../state.js';
import { writing } from '../writing.js';

export default async function write({ go, back }) {
  let titleText = '', body = '', saving = false;

  const titleInput = el('input', {
    type: 'text',
    class: 'write-title',
    maxLength: 100,
    placeholder: t('write.title'),
    oninput: e => { titleText = e.target.value; },
  });

  const count = el('span', { class: 'fine write-count', 'aria-live': 'polite' }, t('write.words', { n: 0 }));
  const hint = el('span', { class: 'fine write-hint' }, t('write.hint'));

  const updateCount = text => {
    body = text;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    count.textContent = t('write.words', { n: words });
    saveBtn.disabled = saving || !text.trim();
  };

  const save = async () => {
    if (saving || !body.trim()) return;
    saving = true;
    saveBtn.disabled = true;
    try {
      const doc = await bring.text(titleText.trim(), body);
      go('page/' + doc.id, true);
    } finally {
      saving = false;
      saveBtn.disabled = !body.trim();
    }
  };

  const saveBtn = button(t('bring.read'), save, { kind: 'gold' });
  saveBtn.disabled = true;

  const field = writing('', updateCount, {
    rows: 12,
    label: t('write.placeholder'),
    full: true,
  });

  const view = el('div', { class: 'full-screen write-view' },
    el('header', {},
      iconButton('back', t('back'), () => back('pages')),
      el('h1', {}, t('bring.text')),
      saveBtn,
    ),
    el('div', { class: 'write-body' },
      labeledField(t('write.title'), titleInput),
      field,
    ),
    el('footer', { class: 'write-foot' },
      hint,
      count,
    ),
  );

  return {
    view,
    full: true,
    title: t('bring.text'),
    shown: () => field.box.focus(),
    close: () => field.close(),
  };
}
