// What every page of the site shares: English and Nepali, light and dark, the menu at hand and the header. The front page and the
// demo page each bring their own words.
import { copy, listen } from './menu.js';
import { state } from './state.js';

const page = document.documentElement, all = (q, n = document) => [...n.querySelectorAll(q)];
/** Called again whenever the language changes. */
export const retell = [];
const marked = all('[data-t]'), labelled = all('[data-t-label]');
let en = {}, ne = {}, first = () => {}, leave = () => {};
/** The language of the page. One at a time, the lesson and the pictures included. */
export let lang = page.lang === 'ne' ? 'ne' : 'en';
export const digits = s => (lang === 'ne' ? String(s).replace(/\d/g, d => '०१२३४५६७८९'[d]) : String(s));
export const t = (key, n) => ((lang === 'ne' && ne[key]) || en[key] || key).replace('{n}', digits(n ?? ''));
export function tell() {
  state.app = lang; document.title = t('title');
  for (const n of marked) n.textContent = t(n.dataset.t);
  for (const n of labelled) n.setAttribute('aria-label', t(n.dataset.tLabel));
  first(); page.lang = lang;
  const other = document.querySelector('.tongue'); other.textContent = lang === 'ne' ? 'English' : 'नेपाली'; other.lang = lang === 'ne' ? 'en' : 'ne';
  retell.forEach(f => f());
}

// ---- Light and dark. The app reads the same choice, and on a first visit it opens in the language of this page.
const saved = () => { try { return JSON.parse(localStorage.getItem('aangan') || '{}'); } catch { return {}; } };
const keep = more => { try { localStorage.setItem('aangan', JSON.stringify({ ...saved(), ...more })); } catch { /* it lasts for this visit */ } };
const modes = all('[data-mode]'), dark = () => page.dataset.theme === 'dark';
function paint() {
  for (const b of modes) { const on = (b.dataset.mode === 'dark') === dark(); b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }
  document.querySelector('.theme').setAttribute('aria-label', t(dark() ? 'theme.light' : 'theme.dark'));
  document.querySelector('meta[name=theme-color]').content = dark() ? '#0b0c10' : '#ffffff';
}
const setTheme = mode => { page.dataset.theme = mode; page.style.colorScheme = mode; keep({ theme: mode }); paint(); };

/** A sign for a row of the menu at hand. */
export const sign = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.classList.add('glyph'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); s.append(p); return s; };

/** Starts the shared parts. en and ne hold the words by their data-t marks; the English of the marks stands in the page itself.
 *  first() runs before the words of a new language are shown, leave() before it changes, rows() gives the menu its own first rows. */
export function begin(own) {
  ({ en, ne } = own); first = own.first || first; leave = own.leave || leave;
  for (const n of marked) en[n.dataset.t] ??= n.textContent;
  for (const n of labelled) en[n.dataset.tLabel] ??= n.getAttribute('aria-label');
  const other = document.querySelector('.tongue'), away = document.querySelector('.theme');
  other.onclick = () => { leave(); lang = lang === 'ne' ? 'en' : 'ne'; try { localStorage.setItem('aangan-front', lang); } catch { /* it lasts for this visit */ } tell(); };
  away.onclick = () => setTheme(dark() ? 'light' : 'dark');
  for (const b of modes) { b.onclick = () => setTheme(b.dataset.mode); b.onkeydown = e => { const to = { ArrowLeft: 'light', Home: 'light', ArrowRight: 'dark', End: 'dark' }[e.key]; if (to) { e.preventDefault(); setTheme(to); b.parentNode.querySelector(`[data-mode=${to}]`).focus(); } }; }
  retell.push(paint);
  addEventListener('click', e => { if (e.target.closest('a[href*="app/"]') && !saved().app) keep({ app: lang, theme: page.dataset.theme }); });

  // Our own menu on a right click. The buttons of the page lend it their names, signs and work.
  listen(() => [...(own.rows?.() || []),
    { icon: sign('M4 6h9M8.500 4v2c0 4-2 7-4.500 8.500M6 10c1.500 2.500 3.500 4 6 5M12.500 20 16.500 10l4 10M14 17h5'), label: other.textContent, run: () => other.click() }, { icon: sign('M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z'), label: away.getAttribute('aria-label'), run: () => away.click() },
    { icon: sign('M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.700 5.700l1-1'), label: t('link.copy'), run: () => copy(location.href.split('#')[0]).catch(() => {}) }]);

  // The header steps aside on the way down; on a phone the menu fills the screen
  const head = document.querySelector('.head'), menu = document.querySelector('.menu');
  let lastY = scrollY;
  addEventListener('scroll', () => { const y = scrollY, moved = y - lastY; lastY = y; if (y < 80 || moved < -3) head.removeAttribute('data-away'); else if (moved > 3 && !menu.open && !head.contains(document.activeElement)) head.setAttribute('data-away', ''); }, { passive: true });
  menu.addEventListener('toggle', () => { page.toggleAttribute('data-menu', menu.open); document.getElementById('main').inert = document.querySelector('.foot').inert = menu.open; });
  menu.addEventListener('click', e => { if (e.target.closest('a')) menu.open = false; });
  addEventListener('keydown', e => { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.firstElementChild.focus(); } });
  matchMedia('(min-width: 901px)').addEventListener('change', e => { if (e.matches) menu.open = false; });
}
