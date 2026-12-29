// Starts the app, keeps the address and the screen in step, and draws the navigation.
import { apply, loadTexts, set, site, state, t, watch } from './state.js';
import { calm, ease, el, icon, loadIcons, move, say } from './ui.js';
import * as docs from './docs.js';
import * as words from './words.js';
import { stop } from './sound.js';
import * as bridge from './bridge.js';

const SCREENS = {
  start: () => import('./screens/start.js'), pages: () => import('./screens/pages.js'), page: () => import('./screens/page.js'), scan: () => import('./screens/scan.js'),
  words: () => import('./screens/words.js'), settings: () => import('./screens/settings.js'),
  teacher: () => import('./screens/teacher.js'), call: () => import('./screens/call.js'),
};
const TABS = ['pages', 'words', 'teacher', 'settings'];
const main = document.getElementById('main'), nav = document.getElementById('nav');
let current = null, turn = 0, dock = null, dockLoad = null, dockTeacher = false;
function mountDock(withTeacher = false) {
  if (withTeacher) dockTeacher = true;
  if (dock) { dock.drawDock(current?.name || 'pages', go, dockTeacher); return; }
  dockLoad ||= import('./dock.js').then(m => { dock = m; dock.drawDock(current?.name || 'pages', go, dockTeacher); return m; });
}

export const go = (path, replace) => { if (replace) { history.replaceState(history.state, '', '#/' + path); show(); } else if (location.hash === '#/' + path) show(); else location.hash = '#/' + path; };
// An entry that was reached from inside the app is marked, so that Back never leaves the app
export const back = path => (history.state?.inside ? history.back() : go(path, true));

function drawNav(name, full) {
  nav.hidden = full;
  document.body.classList.toggle('full', full);
  if (nav.dataset.app !== state.app) {
    nav.replaceChildren(...TABS.filter(tab => tab !== 'teacher' || site.teacher).map(tab => el('a', { href: '#/' + tab, 'data-tab': tab }, el('span', {}, icon(tab)), el('b', {}, t('nav.' + tab)))));
    nav.dataset.app = state.app;
  }
  for (const a of nav.children) a.toggleAttribute('data-on', a.dataset.tab === name), a.dataset.tab === name ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
}

async function show() {
  const mine = ++turn, [name = 'pages', id, extra] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  if (name === 'call' && !bridge.hasCall() && state.ready) return go('teacher', true);
  const wanted = state.ready ? (SCREENS[name] && name !== 'start' ? name : 'pages') : 'start';
  stop();
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  let screen;
  try { screen = await (await SCREENS[wanted]()).default({ id, extra, go, back }); } catch (e) { console.error(e); if (mine === turn) { if (id) go('pages', true); else say(t('error.net')); } return; }
  if (mine !== turn) { screen.close?.(); return; }
  const old = current;
  current = { name: wanted, ...screen, page: screen.page };
  if (dock) dock.drawDock(wanted, go, dockTeacher);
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

bridge.app.go = go;
bridge.app.screen = () => current || { name: 'pages' };
bridge.app.canTranslate = async (from, patient) => (await SCREENS.page()).canTranslate(from, patient);
/** A question that starts somewhere else in the app. */
bridge.app.ask = async text => {
  const teacher = await import('./teacher.js');
  await teacher.load();
  if (teacher.call) return teacher.write2(text);
  go('teacher');
  if (teacher.ready()) teacher.ask(text);
};
bridge.onWakeDock(mountDock);

(async () => {
  apply();
  const root = new URL('../data/', import.meta.url);
  await Promise.all([loadTexts(), loadIcons(new URL('icons.json', root)), docs.load(), words.load()]);
  addEventListener('hashchange', () => { if (!history.state) history.replaceState({ inside: true }, ''); show(); });
  watch(change => { if ('app' in change || 'server' in change || 'ready' in change) show(); });
  await show();
  document.body.classList.remove('loading');
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {});
})();
export { set };
