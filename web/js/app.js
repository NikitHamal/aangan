// Starts the app, keeps the address and the screen in step, and draws the navigation.
import { apply, loadTexts, set, state, t, watch } from './state.js';
import { calm, ease, el, icon, loadIcons, move, say } from './ui.js';
import * as shelf from './books.js';
import { stop } from './sound.js';

const SCREENS = {
  start: () => import('./screens/start.js'), read: () => import('./screens/library.js'), book: () => import('./screens/reader.js'),
  practise: () => import('./screens/practice.js'), studio: () => import('./screens/studio.js'), settings: () => import('./screens/settings.js'),
};
const TABS = ['read', 'practise', 'studio', 'settings'];
const main = document.getElementById('main'), nav = document.getElementById('nav');
let current = null, turn = 0, depth = 0;

export const go = (path, replace) => { if (replace) { history.replaceState(null, '', '#/' + path); show(); } else location.hash = '#/' + path; };
export const back = path => (depth > 1 ? history.back() : go(path, true));

function drawNav(name, full) {
  nav.hidden = full;
  document.body.classList.toggle('full', full);
  if (nav.dataset.app !== state.app) {
    nav.replaceChildren(...TABS.map(tab => el('a', { href: '#/' + tab, 'data-tab': tab }, el('span', {}, icon(tab)), el('b', {}, t('nav.' + tab)))));
    nav.dataset.app = state.app;
  }
  for (const a of nav.children) a.toggleAttribute('data-on', a.dataset.tab === name), a.dataset.tab === name ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
}

async function show() {
  const mine = ++turn, [name = 'read', id, extra] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const wanted = state.ready ? (SCREENS[name] && name !== 'start' ? name : 'read') : 'start';
  stop();
  let screen;
  try { screen = await (await SCREENS[wanted]()).default({ id, extra, go, back }); } catch (e) { console.error(e); if (mine === turn) { if (id) go('read', true); else say(t('error.net')); } return; }
  if (mine !== turn) { screen.close?.(); return; }
  depth++;
  const old = current;
  current = screen;
  drawNav(wanted, !!screen.full);
  document.title = screen.title ? screen.title + ' · ' + t('app') : t('app');
  main.replaceChildren(screen.view);
  scrollTo(0, 0);
  if (old) {
    old.close?.();
    if (!calm()) move(screen.view, [{ opacity: 0, transform: `translateY(${screen.full ? 28 : 10}px)` }, { opacity: 1, transform: 'none' }], 420, { fill: 'backwards', easing: ease });
    main.focus({ preventScroll: true });
  }
  screen.shown?.();
}

(async () => {
  apply();
  const root = new URL('../data/', import.meta.url);
  await Promise.all([loadTexts(), loadIcons(new URL('icons.json', root)), shelf.load()]);
  addEventListener('hashchange', show);
  watch(change => { if ('app' in change || 'server' in change || 'ready' in change) show(); });
  await show();
  document.body.classList.remove('loading');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {});
})();
export { set };
