// The front page: the wall that drifts, the page that crosses, and the shelf that never quite stops.
import { frieze } from './frieze.js';
import { bridge, el, loadIcons } from './ui.js';
import { loadTexts, state } from './state.js';
import { pair } from './pair.js';
import { playSpeech } from './sound.js';
import * as tools from './tools.js';

const at = p => new URL('../' + p, import.meta.url), json = async p => (await fetch(at(p))).json(), $ = id => document.getElementById(id);
state.app = 'en';
document.documentElement.lang = 'en';

frieze({ eager: 2 }).then(wall => { $('wall').replaceChildren(wall); wall.drift(26); });

(async () => {
  const [leaf] = await Promise.all([json('data/leaf.json'), loadTexts(), loadIcons(at('data/icons.json'))]);
  const lines = pair({ home: leaf.thl, school: leaf.ne, homeLang: 'thl', schoolLang: 'ne', step: 1 });
  let touched = false, step = 1;
  const steps = bridge(1, n => { touched = true; lines.step(n); });
  $('lines').append(lines.view); $('steps').append(steps);
  // Shows the crossing once by itself, until someone takes over
  new IntersectionObserver((e, me) => {
    if (!e[0].isIntersecting) return;
    me.disconnect();
    const next = () => { if (!touched && step < 4) { step++; steps.pick(step); lines.step(step); setTimeout(next, 2200); } };
    setTimeout(next, 1400);
  }, { threshold: .5 }).observe($('lines'));

  const hear = $('hear'), label = hear.textContent;
  hear.addEventListener('click', async () => {
    hear.disabled = true;
    try {
      if (!await tools.has('voice')) await tools.get('voice', p => { hear.textContent = `Downloading ${Math.round(p * 100)}%`; });
      hear.textContent = 'Speaking';
      await playSpeech(await tools.say('नमस्ते ! आँगनमा स्वागत छ ।', 'ne', .95));
      hear.textContent = 'Hear it again';
    } catch { hear.textContent = label; }
    hear.disabled = false;
  });
})();

(async () => {
  const { books } = await json('content/catalog.json');
  $('count').textContent = books.length; $('pages').textContent = books.reduce((a, b) => a + b.pages, 0).toLocaleString('en');
  const rows = [books.filter((_, i) => i % 2), books.filter((_, i) => !(i % 2))];
  const card = (b, copy) => el('a', { href: 'app/#/read', tabIndex: copy ? -1 : 0, 'aria-hidden': copy, 'aria-label': b.title.en || b.title.ne }, el('img', { src: at('content/' + b.cover).href, alt: '', loading: 'lazy', decoding: 'async' }));
  $('covers').append(...rows.map(r => el('div', {}, r.map(b => card(b)), r.map(b => card(b, 'true')))));
})();

(async () => {
  const ua = navigator.userAgent, mine = /Android/.test(ua) ? 'android' : /Windows/.test(ua) ? 'windows' : null;
  document.querySelector(mine ? `[data-app=${mine}]` : '#apps a').classList.add('mine');
  try {
    const list = await json('downloads/downloads.json');
    for (const a of document.querySelectorAll('[data-app]')) { const f = list[a.dataset.app], s = a.querySelector('span'); if (f && s) s.textContent += `, ${(f.size / 1e6).toFixed(1)} MB`; }
    $('sums').textContent = `Version ${list.version}`;
  } catch { /* the site works before the apps are built */ }
})();
