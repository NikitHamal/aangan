// Settings: languages, look and downloads.
import * as docs from '../docs.js';
import * as tools from '../tools.js';
import * as jobs from '../jobs.js';
import { button, choice, el, icon, say } from '../ui.js';
import { set, sizeText, state, t } from '../state.js';

export default async function settings() {
  const pick = (label, options, key, change) => el('div', { class: 'setting' }, el('span', {}, label), choice(options.map(([value, name]) => ({ value, label: name, name })), state[key], v => set(change ? change(v) : { [key]: v }), { label, kind: 'segments' }));
  const list = await tools.list().catch(() => []);
  const bundle = el('div', { class: 'tool-bundle', hidden: true });
  const starters = new Map();
  let bundleTurn = 0;
  const drawBundle = async () => {
    const mine = ++bundleTurn;
    const missing = await tools.missingEssentials();
    if (mine !== bundleTurn) return;
    if (!missing || !missing.length) { bundle.hidden = true; bundle.replaceChildren(); return; }
    bundle.hidden = false;
    const names = missing.map(tool => t('tool.' + tool.id)).join(', ');
    const total = missing.reduce((a, tool) => a + tool.size, 0);
    const busy = missing.every(tool => jobs.find('download', tool.id));
    const act = button(t('tools.essentials.get', { size: sizeText(total) }), () => {
      act.disabled = true;
      for (const tool of missing) starters.get(tool.id)?.();
    }, { kind: 'gold', icon: 'download', disabled: busy });
    bundle.replaceChildren(el('div', {}, el('strong', {}, t('tools.essentials')), el('p', {}, t('tools.essentials.text', { tools: names }))), act);
  };
  const rows = await Promise.all(list.map(async tool => {
    const row = el('div', { class: 'tool' });
    let start = null;
    const draw = async () => {
      const here = await tools.has(tool.id);
      const act = here ? button(t('tool.remove'), async () => { await tools.remove(tool.id); await draw(); drawBundle(); }, { kind: 'quiet' }) : button(t('tool.get', { size: sizeText(tool.size) }), async () => {
        if (act.disabled) return;
        act.disabled = true; row.classList.add('coming');
        try { await jobs.download(tool.id, p => { row.style.setProperty('--part', p); act.lastChild.textContent = t('downloading', { p: Math.round(p * 100) }); }); } catch (e) { say(t('error.' + (e.kind || 'net'))); }
        row.classList.remove('coming'); await draw(); drawBundle();
      });
      start = here ? null : () => act.click();
      starters.set(tool.id, start);
      row.replaceChildren(el('div', {}, el('strong', {}, t('tool.' + tool.id), here && icon('check')), el('p', {}, t(`tool.${tool.id}.text`)), el('a', { class: 'fine', href: tool.link, target: '_blank', rel: 'noopener' }, tool.credit)), act);
    };
    await draw();
    if (jobs.find('download', tool.id)) start?.();
    return row;
  }));
  await drawBundle();
  const stopWatching = jobs.watch(() => drawBundle());
  const view = el('div', { class: 'page narrow settings' }, el('header', { class: 'top' }, el('h1', {}, t('nav.settings'))),
    pick(t('set.app'), [['ne', 'नेपाली'], ['en', 'English']], 'app'),
    pick(t('set.theme'), [['auto', t('set.auto')], ['light', t('set.light')], ['dark', t('set.dark')]], 'theme'),
    pick(t('set.speed'), [[false, t('set.normal')], [true, t('set.slow')]], 'slow'),
    'Notification' in self && pick(t('set.notify'), [[true, t('set.on')], [false, t('set.off')]], 'notify', v => { if (v && Notification.permission !== 'granted') Notification.requestPermission().then(r => { if (r !== 'granted') set({ notify: false }); }); return { notify: v }; }),
    pick(t('set.online'), [[true, t('set.on')], [false, t('set.off')]], 'online'),
    el('section', {}, el('h2', {}, t('set.tools')), bundle, rows, el('p', { class: 'fine' }, t('set.voice.note'))),
    el('section', {}, el('h2', {}, t('set.storage')), el('p', {}, t('set.storage.text', { n: docs.list().length }))),
    el('section', {}, el('h2', {}, t('set.about')), el('p', {}, t('set.about.text')), el('p', { class: 'fine' }, el('a', { href: '../', target: '_blank' }, 'Aangan'))));
  return { view, title: t('nav.settings'), close: stopWatching };
}
