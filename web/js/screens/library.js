// The shelf: every book, by class and curriculum theme. A cover fades while its book downloads and fills with colour as it arrives.
import * as shelf from '../books.js';
import { button, choice, el, icon, say, sheet, stagger } from '../ui.js';
import { progress, sizeText, state, t } from '../state.js';

export const titleOf = (b, lang = state.home) => b.title[lang] || b.title[b.langs.find(l => l === 'thl' || l === 'thr')] || b.title.ne || Object.values(b.title)[0];
export const subtitleOf = b => { const s = b.title[state.school] || b.title.ne; return s === titleOf(b) ? '' : s; };

export function cover(b) {
  const src = shelf.coverOf(b);
  if (!src) return el('div', { class: 'cover blank' }, icon('read'));
  const img = () => el('img', { src, alt: '', loading: 'lazy', decoding: 'async' });
  return el('div', { class: 'cover' }, img(), el('div', { class: 'ink' }, img()));
}

export async function fetchBook(b, card) {
  if (shelf.isHere(b.id)) return true;
  card?.classList.add('coming');
  try {
    await shelf.get(b.id, p => { card?.style.setProperty('--part', p); card?.querySelector('.state')?.replaceChildren(t('downloading', { p: Math.round(p * 100) })); });
    card?.classList.add('here');
    return true;
  } catch (e) { say(t('error.' + (e.kind || 'net'))); return false; } finally { card?.classList.remove('coming'); if (!shelf.isHere(b.id)) card?.querySelector('.state')?.replaceChildren(sizeText(b.size)); }
}

export function bookCard(b, { onopen, direct } = {}) {
  const here = shelf.isHere(b.id), p = progress(b.id);
  const card = el('button', { type: 'button', class: 'book' + (here ? ' here' : ''), onclick: async () => { if (direct) { if (await fetchBook(b, card)) onopen(b); } else onopen(b, card); } },
    cover(b), el('strong', { lang: state.home }, titleOf(b)), el('span', {}, subtitleOf(b)),
    el('small', { class: 'state' }, here ? (p.page && !p.done ? t('reader.page', { n: p.page + 1, total: b.pages }) : t('book.pages', { n: b.pages })) : sizeText(b.size)));
  if (shelf.downloading(b.id) !== undefined) fetchBook(b, card);
  return card;
}

export function bookSheet(b, go) {
  const theme = shelf.themes().find(x => x.id === b.theme), here = shelf.isHere(b.id);
  const row = (k, v) => v && [el('dt', {}, k), el('dd', {}, v)];
  const art = el('div', { class: 'book big' + (here ? ' here' : '') }, cover(b));
  const label = el('span', {}, here ? t('book.open') : t('book.get', { size: sizeText(b.size) }));
  const open = el('button', { type: 'button', class: 'button gold', onclick: async () => {
    if (!shelf.isHere(b.id)) {
      art.classList.add('coming');
      open.disabled = true;
      try { await shelf.get(b.id, p => { art.style.setProperty('--part', p); label.textContent = t('downloading', { p: Math.round(p * 100) }); }); art.classList.add('here'); }
      catch (e) { say(t('error.' + (e.kind || 'net'))); label.textContent = t('book.get', { size: sizeText(b.size) }); return; } finally { art.classList.remove('coming'); open.disabled = false; }
    }
    box.close(); go('book/' + b.id);
  } }, label);
  const credits = el('dl', {}, row(t('book.theme'), theme && theme[state.app]), row(t('book.level'), b.level ? t('class.' + b.level) : ''), row(t('book.langs'), shelf.langsOf(b).map(l => t(l)).join(', ')));
  const box = sheet(titleOf(b), el('div', { class: 'about' }, art, el('div', {}, el('p', { class: 'lead' }, subtitleOf(b)), credits,
    el('div', { class: 'actions' }, open, here && button(t('book.practise'), () => { box.close(); go('practise/' + b.id); }), here && button(t('book.remove'), async () => { await shelf.remove(b.id); box.close(); go('read', true); }, { kind: 'quiet' })))));
  // Who made the book is inside the pack; before the download the shelf shows where it comes from
  if (here && !b.own) shelf.open(b.id).then(o => {
    const c = o.credits, who = Object.entries(c.translators || {}).filter(x => x[1].length).map(([l, n]) => `${t(l)}: ${n.join(', ')}`).join('; ');
    credits.append(...[row(t('book.by'), (c.authors || []).join(', ')), row(t('book.art'), (c.illustrators || []).join(', ')), row(t('book.translated'), who), [el('dt', {}, o.licence), el('dd', {}, el('a', { href: o.source, target: '_blank', rel: 'noopener' }, t('book.source')))]].flat().filter(Boolean));
    o.close();
  }).catch(() => {});
  return box;
}

const filter = { theme: 0 };
export default async function library({ go }) {
  let level = state.level;
  const list = el('div', { class: 'shelves' });
  const draw = first => {
    const all = shelf.books(), fits = all.filter(b => (!level || b.level === level || b.own) && (!filter.theme || b.theme === filter.theme || (b.own && !filter.theme)));
    const speaks = b => shelf.langsOf(b).includes(state.home) || b.own, mine = fits.filter(speaks), others = fits.filter(b => !speaks(b));
    const last = !filter.theme && all.filter(b => shelf.isHere(b.id) && progress(b.id).at && !progress(b.id).done).sort((a, b) => progress(b.id).at - progress(a.id).at)[0];
    const shelfOf = (name, books) => books.length && el('section', {}, name && el('h2', {}, name), el('div', { class: 'grid' }, books.map(b => bookCard(b, { onopen: x => bookSheet(x, go) }))));
    list.replaceChildren(...[
      last && el('section', {}, el('button', { type: 'button', class: 'continue', onclick: () => go('book/' + last.id) }, cover(last), el('span', {}, el('small', {}, t('read.continue')), el('strong', { lang: state.home }, titleOf(last)), el('i', { class: 'line-part', style: { '--part': (progress(last.id).page + 1) / last.pages } })), icon('next'))),
      shelfOf('', mine), ['thl', 'thr'].filter(l => l !== state.home).map(l => shelfOf(t('read.others', { lang: t(l) }), others.filter(b => b.langs.includes(l) && !(l === 'thr' && b.langs.includes('thl'))))),
      !fits.length && el('p', { class: 'empty' }, t('read.none')),
    ].flat().filter(Boolean));
    if (first) stagger(list.querySelectorAll('.book, .continue'), 28);
  };
  const levels = choice([0, 1, 2, 3, 4].map(v => ({ value: v, label: t(v ? 'class.' + v : 'class.any'), name: t(v ? 'class.' + v : 'class.any') })), level, v => { level = v; draw(true); }, { label: t('set.class') });
  const themes = choice([{ id: 0, [state.app]: t('theme.any') }, ...shelf.themes()].map(x => ({ value: x.id, label: x[state.app], name: x[state.app] })), filter.theme, v => { filter.theme = v; draw(true); }, { label: t('book.theme'), kind: 'chips' });
  draw(true);
  return { view: el('div', { class: 'page' }, el('header', { class: 'top' }, el('h1', {}, t('nav.read')), levels), themes, list), title: t('nav.read') };
}
