// The front page: the sample page works here the way it does in the app.
import { button, calm, el, icon, loadIcons } from './ui.js';
import { loadTexts, state, t } from './state.js';
import { playSpeech, stop } from './sound.js';
import * as tools from './tools.js';
import { loadSamples, lookupSampleWord, playWords } from './samples.js';
import { avatar } from './avatar-view.js';

const at = p => new URL('../' + p, import.meta.url), json = async p => (await fetch(at(p))).json(), $ = id => document.getElementById(id);
state.app = 'en';
document.documentElement.lang = 'en';

(async () => {
  const [bundle] = await Promise.all([loadSamples(), loadTexts(), loadIcons(at('data/icons.json'))]);
  const pages = bundle.pages || [];
  if (!pages.length) return;
  let page = pages[0], now = -1, touched = false, turn = 0, stopWalk = null, boxes = [];
  const cta = document.querySelector('.hero .actions .gold');
  const clearWalk = () => { stopWalk?.(); stopWalk = null; stop(); };

  const renderPaper = () => {
    const paper = $('paper');
    if (page.image && page.w && page.h) {
      paper.classList.remove('paper-text');
      const img = el('img', { src: at(page.image).href, width: page.w, height: page.h, alt: `${page.titleEn} (${page.title})` });
      boxes = page.paras.map(({ b, t: text }, i) => el('button', {
        type: 'button',
        'aria-label': text,
        style: { left: b[0] / page.w * 100 - 1 + '%', top: b[1] / page.h * 100 - .8 + '%', width: b[2] / page.w * 100 + 2 + '%', height: b[3] / page.h * 100 + 1.6 + '%' },
        onclick: () => { touched = true; show(i); },
      }));
      paper.replaceChildren(img, el('span', { class: 'beam' }), ...boxes);
    } else {
      paper.classList.add('paper-text');
      boxes = page.paras.map(({ t: text }, i) => el('button', {
        type: 'button',
        class: i === 0 ? 'paper-para paper-title' : 'paper-para',
        lang: 'ne',
        onclick: () => { touched = true; show(i); },
      }, text));
      paper.replaceChildren(el('div', { class: 'paper-page' }, el('span', { class: 'paper-meta' }, page.subject.en), ...boxes));
    }
  };

  const show = i => {
    now = i; turn++; clearWalk();
    boxes.forEach((b, k) => b.toggleAttribute('data-on', k === i));
    const para = page.paras[i];
    const tip = el('div', { class: 'word-tip', hidden: true, role: 'status' });
    const spans = para.t.split(' ').map(w => el('button', {
      type: 'button',
      class: 'word',
      onclick: async () => {
        touched = true;
        spans.forEach(s => s.classList.remove('picked'));
        const hit = await lookupSampleWord(w);
        if (hit && hit.rows.length) {
          tip.hidden = false;
          tip.replaceChildren(
            el('strong', { lang: 'ne' }, hit.word),
            hit.rows[0].part ? el('em', {}, ` (${hit.rows[0].part})`) : '',
            ' — ',
            hit.rows[0].means.join(', '),
          );
        } else {
          tip.hidden = false;
          tip.textContent = `${w.replace(/[।?!,.;:"'()]+$/g, '')} — open the full sample page to look up every word offline.`;
        }
      },
    }, w));
    const setLabel = label => { hear.lastChild.textContent = label; };
    const hear = button('Listen', async () => {
      touched = true;
      if (stopWalk) { clearWalk(); setLabel('Listen'); return; }
      const me = ++turn;
      if (await tools.has('voice')) {
        hear.disabled = true;
        try {
          const speech = await tools.say(para.t, 'ne', .95);
          if (me !== turn) return;
          hear.disabled = false; setLabel('Listen');
          await playSpeech(speech, w => spans.forEach((s, k) => s.classList.toggle('now', k === w)));
        } catch (e) { console.error(e); }
        hear.disabled = false; spans.forEach(s => s.classList.remove('now'));
        return;
      }
      setLabel('Stop');
      stopWalk = playWords(spans, para.t, {
        lang: 'ne',
        onEnd: () => { stopWalk = null; setLabel('Listen'); },
      });
    }, { icon: 'speaker' });
    $('said').replaceChildren(
      el('p', { lang: 'ne', class: 'ne' }, spans.flatMap(s => [s, ' '])),
      tip,
      el('p', { class: 'en' }, para.en),
      el('div', { class: 'said-bar' }, hear, el('span', { class: 'fine' }, 'Tap any word for its meaning')),
    );
    if (!calm()) [...$('said').children].forEach((n, k) => n.animate?.([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 480, delay: k * 90, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
  };

  const selectPage = nextPage => {
    page = nextPage;
    if (cta) cta.href = `app/#/demo/${page.id}`;
    tabs.forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.id === page.id)));
    renderPaper();
    show(page.paras.length > 1 ? 1 : 0);
  };

  const tabs = pages.map(p => el('button', {
    type: 'button',
    role: 'tab',
    class: 'sample-tab',
    'data-id': p.id,
    'aria-selected': String(p.id === page.id),
    onclick: () => { touched = true; selectPage(p); },
  }, el('strong', {}, p.titleEn), el('span', {}, p.subject.en)));
  $('sample-tabs')?.replaceChildren(...tabs);

  selectPage(pages[0]);
  const next = () => {
    if (touched || calm() || page.id !== pages[0].id) return;
    if (!document.hidden) show(now === 1 ? 2 : now === 2 ? 5 : 1);
    setTimeout(next, 5200);
  };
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
