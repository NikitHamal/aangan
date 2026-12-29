// What Habre found on the internet, for the reader to choose from: in a written answer, or on a sheet in a call.
import * as bring from './bring.js';
import { el, icon, say, sheet } from './ui.js';
import { t } from './state.js';

/** Rows for what was found. open(path) goes to the page that a row became. */
export const rows = (results, open) => el('div', { class: 'found' }, results.slice(0, 8).map(x => el('button', { type: 'button', onclick: async e => {
  const me = e.currentTarget; me.classList.add('busy');
  try { const d = await bring.link(x.address); open('page/' + d.id); } catch (e) { console.warn(e); say(t('bring.' + (['nolink', 'empty'].includes(e.message) ? e.message : 'bad'))); } finally { me.classList.remove('busy'); }
} }, icon('link'), el('span', {}, el('strong', {}, x.title), (x.paper || x.about) && el('small', {}, x.paper ? [x.paper, x.time?.slice(5)].filter(Boolean).join(' · ') : x.about)))));
let open;
export function show(results, go) { open?.close(); const box = open = sheet(t('found.title'), rows(results, path => { box.close(); go(path); })); box.done.then(() => { if (open === box) open = null; }); }
export const hide = () => open?.close();
