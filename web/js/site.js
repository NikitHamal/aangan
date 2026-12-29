// The front page: the sample page works here the way it does in the app.
import { button, calm, el, icon, loadIcons } from './ui.js';
import { loadTexts, state, t } from './state.js';
import { playSpeech, stop } from './sound.js';
import * as tools from './tools.js';
import { avatar } from './avatar-view.js';

const at = p => new URL('../' + p, import.meta.url), json = async p => (await fetch(at(p))).json(), $ = id => document.getElementById(id);
state.app = 'en';
document.documentElement.lang = 'en';

(async () => {
  const [page] = await Promise.all([json('data/sample.json'), loadTexts(), loadIcons(at('data/icons.json'))]);
  let now = -1, touched = false, turn = 0;
  const boxes = page.paras.map(({ b, t: text }, i) => el('button', { type: 'button', 'aria-label': text, style: { left: b[0] / page.w * 100 - 1 + '%', top: b[1] / page.h * 100 - .8 + '%', width: b[2] / page.w * 100 + 2 + '%', height: b[3] / page.h * 100 + 1.6 + '%' }, onclick: () => { touched = true; show(i); } }));
  $('paper').append(...boxes);
  const show = i => {
    now = i; turn++; stop();
    boxes.forEach((b, k) => b.toggleAttribute('data-on', k === i));
    const para = page.paras[i], spans = para.t.split(' ').map(w => el('span', { class: 'word' }, w));
    const hear = button('Listen', async () => {
      const me = ++turn; touched = true; hear.disabled = true;
      try {
        if (!await tools.has('voice')) await tools.get('voice', p => { hear.lastChild.textContent = t('downloading', { p: Math.round(p * 100) }); });
        const speech = await tools.say(para.t, 'ne', .95);
        if (me !== turn) return;
        hear.disabled = false; hear.lastChild.textContent = 'Listen';
        await playSpeech(speech, w => spans.forEach((s, k) => s.classList.toggle('now', k === w)));
      } catch (e) { console.error(e); hear.lastChild.textContent = t('error.net'); }
      hear.disabled = false; spans.forEach(s => s.classList.remove('now'));
    }, { icon: 'speaker' });
    $('said').replaceChildren(el('p', { lang: 'ne', class: 'ne' }, spans.flatMap(s => [s, ' '])), el('p', { class: 'en' }, para.en), hear);
    if (!calm()) [...$('said').children].forEach((n, k) => n.animate?.([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 480, delay: k * 90, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
  };
  show(1);
  const next = () => { if (touched || calm()) return; if (!document.hidden) show(now === 1 ? 2 : now === 2 ? 5 : 1); setTimeout(next, 5200); };
  setTimeout(next, 5200);
})();

(async () => {
  await loadTexts();
  const list = (await json('models/models.json')).tools.map(x => ({ ...x, size: x.files.reduce((a, f) => a + (f.for === 'app' ? 0 : f.size), 0) }));
  $('tools').append(...list.map(x => el('tr', {}, el('th', { scope: 'row' }, t('tool.' + x.id)), el('td', {}, t(`tool.${x.id}.text`)), el('td', {}, `${x.size < 1e6 ? (x.size / 1e6).toFixed(1) : (x.size / 1e6).toFixed(x.size < 1e8 ? 1 : 0)} MB`))));
})();

(async () => {
  if (!(await json('data/site.json')).teacher) return;
  $('teacher').hidden = false;
  const moods = ['happy', 'listening', 'thinking', 'speaking'], from = performance.now();
  $('habre').append(avatar(360, () => moods[Math.floor((performance.now() - from) / 3600) % 4], () => ({ mic: .4, voice: .3 + .3 * Math.sin(performance.now() / 90), bright: .5 })));
})();

(async () => {
  const ua = navigator.userAgent, mine = /Android/.test(ua) ? 'android' : /Windows/.test(ua) ? 'windows' : null;
  if (mine) document.querySelector(`[data-app=${mine}]`).classList.add('mine');
  try {
    const list = await json('downloads/downloads.json');
    for (const a of document.querySelectorAll('[data-app]')) { const f = list[a.dataset.app], s = a.querySelector('span'); if (f && s) s.textContent += `, ${(f.size / 1e6).toFixed(1)} MB`; }
    $('sums').textContent = `Version ${list.version}`;
  } catch { /* the site works before the apps are built */ }
})();
