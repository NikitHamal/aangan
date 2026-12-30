// Starts the app, keeps the address and the screen in step, and draws the navigation.
import { apply, loadTexts, set, site, state, t, watch } from './state.js';
import { calm, ease, el, icon, loadIcons, move, say } from './ui.js';
import { listen } from './menu.js';
import * as tools from './tools.js';
import * as docs from './docs.js';
import * as words from './words.js';
import { openSample } from './samples.js';
import { stop } from './sound.js';
import { brand, ready as styled } from './look.js';
import * as teacher from './teacher.js';
import * as hands from './hands.js';
import { drawDock } from './dock.js';

const SCREENS = {
  start: () => import('./screens/start.js'), pages: () => import('./screens/pages.js'), page: () => import('./screens/page.js'), scan: () => import('./screens/scan.js'),
  write: () => import('./screens/write.js'), words: () => import('./screens/words.js'), settings: () => import('./screens/settings.js'),
  teacher: () => import('./screens/teacher.js'), chat: () => import('./screens/chat.js'), call: () => import('./screens/call.js'),
};
const TABS = ['pages', 'words', 'teacher', 'settings'];
const main = document.getElementById('main'), nav = document.getElementById('nav');
let current = null, turn = 0;

export const go = (path, replace) => { if (replace) { history.replaceState(history.state, '', '#/' + path); show(); } else if (location.hash === '#/' + path) show(); else location.hash = '#/' + path; };
// An entry that was reached from inside the app is marked, so that Back never leaves the app
export const back = path => (history.state?.inside ? history.back() : go(path, true));

function drawNav(name, full) {
  nav.hidden = full;
  document.body.classList.toggle('full', full);
  const skip = document.querySelector('.skip');
  if (skip) skip.textContent = t('skip');
  if (nav.dataset.app !== state.app) {
    nav.replaceChildren(el('a', { href: '#/pages', class: 'brand', 'aria-label': t('app'), tabIndex: -1 }, brand()), ...TABS.filter(tab => tab !== 'teacher' || site.teacher).map(tab => el('a', { href: '#/' + tab, 'data-tab': tab }, el('span', {}, icon(tab)), el('b', {}, t('nav.' + tab)))));
    nav.dataset.app = state.app;
  }
  for (const a of nav.children) a.toggleAttribute('data-on', a.dataset.tab === name), a.dataset.tab === name ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
}

async function show() {
  if (location.hash === '#main') { main.focus(); return; }
  const mine = ++turn, [name = 'pages', id, extra] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  if (name === 'demo') {
    const doc = await openSample(id);
    if (mine !== turn) return;
    history.replaceState(history.state, '', '#/page/' + doc.id);
    if (!state.ready || !state.both) { set({ ready: true, both: true }); return; }
    return show();
  }
  if (name === 'call' && !teacher.call && state.ready) return go('teacher', true);
  const wanted = state.ready ? (SCREENS[name] && name !== 'start' ? name : 'pages') : 'start';
  stop();
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  let screen;
  try { screen = await (await SCREENS[wanted]()).default({ id, extra, go, back }); } catch (e) { console.error(e); if (mine === turn) { if (id) go('pages', true); else say(t('error.net')); } return; }
  if (mine !== turn) { screen.close?.(); return; }
  const old = current;
  current = { name: wanted, ...screen, page: screen.page };
  drawDock(wanted, go);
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

hands.app.go = go;
hands.app.screen = () => current || { name: 'pages' };
/** A question that starts somewhere else in the app. */
hands.app.ask = async text => { if (teacher.call) return teacher.write2(text); if (!teacher.ready()) return go('teacher'); await teacher.fresh(); go('chat'); teacher.ask(text); };

(async () => {
  apply();
  const root = new URL('../data/', import.meta.url);
  await Promise.all([styled, loadTexts(), loadIcons(new URL('icons.json', root)), docs.load(), words.load(), teacher.load()]);
  listen(() => { const dark = document.documentElement.dataset.theme === 'dark', row = (i, label, run) => ({ icon: icon(i), label, run }); return [
    state.ready && history.state?.inside && row('back', t('back'), () => history.back()), state.ready && row('camera', t('bring.scan'), () => go('scan')), state.ready && row('write', t('bring.text'), () => go('write')),
    row('eye', t(dark ? 'menu.light' : 'menu.dark'), () => set({ theme: dark ? 'light' : 'dark' })), state.ready && row('settings', t('nav.settings'), () => go('settings'))]; });
  addEventListener('hashchange', () => { if (!history.state) history.replaceState({ inside: true }, ''); show(); });
  watch(change => { if ('app' in change || 'server' in change || 'ready' in change) show(); });
  await show();
  document.body.classList.remove('loading');
  navigator.storage?.persist?.();
  setTimeout(() => tools.retire().catch(() => {}), 3000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {});
})();
export { set };
