// Two lines, one page: the home language and the school language, sized by the bridge step.
import { el, ease, calm, iconButton } from './ui.js';
import { t } from './state.js';
import { words } from './lesson.js';

/** actions: hear(which), word(which, index). Lines without text are left out. */
export function pair({ home, school, homeLang, schoolLang, step, hear, word }) {
  const line = (which, text, lang) => {
    const list = words(text);
    const p = el('p', { lang: { thl: 'thl', thr: 'thr' }[lang] || lang }, list.map((w, i) => [i ? ' ' : '', el('span', { class: 'word', onclick: word && (() => word(which, i)) }, w)]));
    const node = el('div', { class: 'line ' + which }, hear && iconButton('speaker', t('reader.listen') + ', ' + t(lang), () => hear(which), { class: 'icon-button hear' }), el('div', {}, el('small', {}, t(lang)), p));
    return { node, list, spans: p.querySelectorAll('.word') };
  };
  const H = home ? line('home', home, homeLang) : null, S = school ? line('school', school, schoolLang) : null;
  const peek = el('button', { type: 'button', class: 'peek', onclick: () => view.classList.toggle('open') }, t('reader.peek', { lang: t(homeLang) }));
  const view = el('div', { class: 'pair' }, H?.node, S?.node, H && S && peek);
  const show = n => { view.dataset.step = !H ? 4 : !S ? 1 : n; view.classList.remove('open'); };
  show(step);
  return {
    view, home: H, school: S,
    step(n) {
      if (calm() || !view.animate) return show(n);
      const nodes = [H, S].filter(Boolean).map(x => x.node.querySelector('p')), was = nodes.map(p => [p.getBoundingClientRect(), parseFloat(getComputedStyle(p).fontSize), p.offsetParent !== null]);
      show(n);
      nodes.forEach((p, i) => {
        const a = was[i][0], b = p.getBoundingClientRect(), k = was[i][1] / parseFloat(getComputedStyle(p).fontSize);
        if (p.offsetParent === null) return;
        if (!was[i][2]) p.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: ease });
        else p.animate([{ transformOrigin: '0 0', transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${k})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 520, easing: ease });
      });
    },
    mark(which, i, kind = 'now') {
      const spans = (which === 'home' ? H : S)?.spans || [];
      spans.forEach((s, n) => s.classList.toggle(kind, n === i));
    },
    clear() { view.querySelectorAll('.word').forEach(s => (s.className = 'word')); },
  };
}
