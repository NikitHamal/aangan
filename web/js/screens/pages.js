// Home: bring something in, or go on with what is here.
import * as docs from '../docs.js';
import * as bring from '../bring.js';
import { button, choice, el, field as formField, icon, iconButton, move, say, sheet, stagger } from '../ui.js';
import { menu } from '../menu.js';
import * as acts from '../doc-acts.js';
import { writing } from '../writing.js';
import { set, state, t } from '../state.js';
import { loadSamples, openSample } from '../samples.js';
import { brand, plate } from '../look.js';
import { filterDocs, langOf } from '../../engine/shared/page.js';

/** The picture on the cover of each sample. */
const COVER = { 'water-cycle': 'c-water', sudurpashchim: 'c-place', fractions: 'c-parts' };
const pick = (accept, multiple) => new Promise(done => el('input', { type: 'file', accept, multiple, onchange: e => done([...e.target.files]) }).click());
const busy = async (work, node) => { node?.classList.add('busy'); try { return await work(); } catch (e) { console.error(e); say(t('bring.' + (['nolink', 'empty'].includes(e.message) ? e.message : 'bad'))); } finally { node?.classList.remove('busy'); } };

export async function openFile(file, go) {
  const doc = await bring.files([file]);
  if (doc) go('page/' + doc.id);
}

export default async function pages({ go }) {
  const here = docs.list();
  const sampleData = await loadSamples().catch(() => ({ pages: [] }));
  const camera = async () => {
    if (navigator.mediaDevices?.getUserMedia && isSecureContext) return go('scan');
    const files = await pick('image/*', true), doc = files.length && await busy(() => bring.photos(files), big);
    if (doc) go('page/' + doc.id);
  };
  const file = async () => { const files = await pick('application/pdf,image/*,text/plain,.txt,.md', true); const d = files.length && await busy(() => bring.files(files), big); if (d) go('page/' + d.id); };
  const link = () => {
    const input = el('input', { type: 'text', inputMode: 'url', placeholder: 'https://', autocomplete: 'off' });
    const ok = el('button', { type: 'submit', class: 'button gold' }, el('span', {}, t('bring.read')));
    const form = el('form', { class: 'form', onsubmit: async e => { e.preventDefault(); if (!input.value.trim()) return; ok.disabled = true; const doc = await busy(() => bring.link(input.value.trim())); ok.disabled = false; if (doc) { box.close(); go('page/' + doc.id); } } }, formField(t('bring.link'), input, { id: 'bring-link-url' }), ok);
    const box = sheet(t('bring.link'), form); input.focus();
  };
  const write = () => go('write');
  const big = el('button', { type: 'button', class: 'scan-now', title: t('bring.scan'), 'aria-label': t('bring.scan'), onclick: camera }, el('span', { class: 'why' }, t('hello.text')), plate('b-scan', 2 / 3), el('span', { class: 'disc' }, icon('camera')));
  const ways = el('div', { class: 'bring' }, big, [['file', 'bring.file', file], ['link', 'bring.link', link], ['write', 'bring.text', write]].map(([i, k, f]) => el('button', { type: 'button', class: 'fold way-' + i, title: t(k), onclick: f }, plate('b-' + i), el('span', {}, t(k)))));

  const openDemo = async sampleId => {
    const doc = await openSample(sampleId);
    set({ both: true });
    go('page/' + doc.id);
  };
  const demoCards = (sampleData.pages || []).map(p => { const [grade, subject] = (p.subject?.[state.app] || p.subject?.en || '').split(' · '); return menu(el('button', {
    type: 'button',
    class: 'demo-card',
    'data-sample': p.id,
    onclick: () => openDemo(p.id),
  },
    el('span', { class: 'cover' }, el('strong', { lang: state.app === 'ne' ? 'ne' : 'en' }, state.app === 'ne' ? p.title : p.titleEn), el('small', {}, el('i', {}, grade + ' · '), subject)),
    el('span', { class: 'face' }, COVER[p.id] ? plate(COVER[p.id]) : null),
  ), () => [{ icon: icon('pages'), label: t('menu.open'), run: () => openDemo(p.id) }, { icon: icon('link'), label: t('menu.tab'), href: '#/demo/' + p.id }]); });
  const demoSection = demoCards.length ? el('section', { class: 'demo-shelf', 'aria-label': t('demo.pick') },
    el('div', { class: 'demo-head' }, el('h2', {}, t('demo.try')), el('p', { class: 'fine' }, t('demo.note'))),
    el('div', { class: 'demo-grid' }, demoCards),
  ) : null;

  const onShelf = d => { const again = () => go('pages', true), row = (i, key, run, rest) => ({ icon: icon(i), label: t(key), run, ...rest }), read = d.pages.some(p => p.paras?.length); return [
    row('pages', 'menu.open', () => go('page/' + d.id)), row('link', 'menu.tab', null, { href: '#/page/' + d.id }),
    row('write', 'page.rename', () => acts.rename(d, again)), read && row('copy', 'page.copy', () => acts.copied(acts.textOf(d))), read && row('share', 'page.export', () => acts.saveText(d)), row('trash', 'page.delete', () => acts.remove(d, again), { danger: true })]; };
  const cards = new Map(here.map(d => {
    const lines = d.pages[0]?.paras?.slice(0, 5).map(p => p.t).join(' ').slice(0, 260);
    const face = el('div', { class: 'thumb' }, COVER[d.demo] && d.demo !== 'water-cycle' ? plate(COVER[d.demo]) : lines ? el('p', { lang: langOf(lines) }, lines) : icon({ pdf: 'file', link: 'link', text: 'write' }[d.from] || 'camera'));
    docs.picture(d.id, 0).then(b => { if (!b) return; const src = URL.createObjectURL(b); face.replaceChildren(el('img', { src, alt: '', onload: () => URL.revokeObjectURL(src) })); });
    const name = bring.nameOf(d);
    return [d.id, menu(el('a', { class: 'doc', href: '#/page/' + d.id }, face, el('span', {}, el('strong', { lang: langOf(name) }, name), el('small', {}, t('book.pages', { n: d.pages.length })))), () => onShelf(d))];
  }));
  let query = '', filter = 'all', sort = 'recent', field = null, grid = null, library = null;
  if (here.length) {
    const items = here.map(d => ({ ...d, name: bring.nameOf(d) }));
    grid = el('div', { class: 'docs' });
    const reset = () => {
      query = ''; filter = 'all'; sort = 'recent';
      field.box.value = ''; chips.pick('all'); sortCtrl.pick('recent');
      render();
    };
    const empty = el('div', { class: 'empty', hidden: true }, el('p', { class: 'lead' }, t('pages.none')), button(t('pages.reset'), reset));
    const render = () => {
      const shown = filterDocs(items, { query, from: filter, sort });
      grid.hidden = !shown.length;
      empty.hidden = !!shown.length;
      grid.replaceChildren(...shown.map(d => cards.get(d.id)));
    };
    field = writing('', q => { query = q; render(); }, { line: true, label: t('pages.search') });
    const chips = choice([['all', 'pages.filter.all'], ['scan', 'pages.filter.scan'], ['pdf', 'pages.filter.pdf'], ['link', 'pages.filter.link']].map(([value, k]) => ({ value, label: t(k), name: t(k) })), filter, v => { filter = v; render(); }, { label: t('pages.filter'), kind: 'chips' });
    const sortCtrl = choice([['recent', 'pages.sort.recent'], ['az', 'pages.sort.az']].map(([value, k]) => ({ value, label: t(k), name: t(k) })), sort, v => { sort = v; render(); }, { label: t('pages.sort'), kind: 'segments' });
    render();
    // Looking through the shelf waits behind one sign, so that a short shelf stays quiet
    const bar = el('div', { class: 'library-bar', hidden: true }, field, chips, sortCtrl);
    const find = iconButton('search', t('pages.search'), () => { bar.hidden = !bar.hidden; find.setAttribute('aria-expanded', !bar.hidden); if (bar.hidden) reset(); else { move(bar, [{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], 320); field.box.focus(); } }, { 'aria-expanded': 'false' });
    library = el('section', { class: 'library' }, el('div', { class: 'demo-head' }, el('h2', {}, t('pages.mine')), find), bar, grid, empty);
  }
  const view = el('div', { class: 'page' }, el('header', { class: 'top' }, el('h1', {}, brand(), t('nav.pages'))), ways, demoSection, library);
  // Files can also be dropped or pasted anywhere on this screen
  const over = e => e.preventDefault(), drop = e => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f) busy(() => openFile(f, go), big); };
  const paste = async e => { if (e.target.closest?.('input,textarea')) return; const f = e.clipboardData?.files?.[0], s = e.clipboardData?.getData('text').trim(); if (f) busy(() => openFile(f, go), big); else if (/^https?:\/\/\S+$/.test(s)) { const d = await busy(() => bring.link(s), big); if (d) go('page/' + d.id); } else if (s) go('page/' + (await bring.text('', s)).id); };
  addEventListener('dragover', over); addEventListener('drop', drop); addEventListener('paste', paste);
  return { view, title: t('nav.pages'), shown: () => grid && stagger(grid.children), close() { field?.close(); removeEventListener('dragover', over); removeEventListener('drop', drop); removeEventListener('paste', paste); } };
}
