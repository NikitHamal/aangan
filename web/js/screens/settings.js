// Settings: languages, look, downloads and the school server.
import * as docs from '../docs.js';
import * as tools from '../tools.js';
import * as jobs from '../jobs.js';
import { button, choice, el, icon, say } from '../ui.js';
import { set, sizeText, state, t } from '../state.js';

export default async function settings() {
  const pick = (label, options, key, change) => el('div', { class: 'setting' }, el('span', {}, label), choice(options.map(([value, name]) => ({ value, label: name, name })), state[key], v => set(change ? change(v) : { [key]: v }), { label, kind: 'segments' }));
  const list = await tools.list().catch(() => []);
  const rows = await Promise.all(list.map(async tool => {
    const row = el('div', { class: 'tool' }), draw = async () => {
      const here = await tools.has(tool.id);
      const act = here ? button(t('tool.remove'), async () => { await tools.remove(tool.id); draw(); }, { kind: 'quiet' }) : button(t('tool.get', { size: sizeText(tool.size) }), async () => {
        act.disabled = true; row.classList.add('coming');
        try { await jobs.download(tool.id, p => { row.style.setProperty('--part', p); act.lastChild.textContent = t('downloading', { p: Math.round(p * 100) }); }); } catch (e) { say(t('error.' + (e.kind || 'net'))); }
        row.classList.remove('coming'); draw();
      });
      row.replaceChildren(el('div', {}, el('strong', {}, t('tool.' + tool.id), here && icon('check')), el('p', {}, t(`tool.${tool.id}.text`)), el('a', { class: 'fine', href: tool.link, target: '_blank', rel: 'noopener' }, tool.credit)), act);
    };
    await draw();
    if (jobs.find('download', tool.id)) row.querySelector('.button').click();
    return row;
  }));
  const address = el('input', { type: 'url', value: state.server, placeholder: 'http://192.168.1.10:8000', autocomplete: 'off', 'aria-label': t('set.server') });
  const connect = el('form', { class: 'connect', onsubmit: async e => {
    e.preventDefault();
    const url = address.value.trim().replace(/\/+$/, '');
    if (!url) return set({ server: '' });
    try { const r = await fetch(url + '/models/models.json'); if (!r.ok) throw new Error(r.status); await r.json(); set({ server: url }); say(t('set.server.ok')); } catch { say(t('set.server.bad')); }
  } }, address, el('button', { type: 'submit', class: 'button' }, t('save')));
  const view = el('div', { class: 'page narrow settings' }, el('header', { class: 'top' }, el('h1', {}, t('nav.settings'))),
    pick(t('set.app'), [['ne', 'नेपाली'], ['en', 'English']], 'app'),
    pick(t('set.theme'), [['auto', t('set.auto')], ['light', t('set.light')], ['dark', t('set.dark')]], 'theme'),
    pick(t('set.speed'), [[false, t('set.normal')], [true, t('set.slow')]], 'slow'),
    'Notification' in self && pick(t('set.notify'), [[true, t('set.on')], [false, t('set.off')]], 'notify', v => { if (v && Notification.permission !== 'granted') Notification.requestPermission().then(r => { if (r !== 'granted') set({ notify: false }); }); return { notify: v }; }),
    pick(t('set.online'), [[true, t('set.on')], [false, t('set.off')]], 'online'),
    el('section', {}, el('h2', {}, t('set.tools')), rows, el('p', { class: 'fine' }, t('set.voice.note'))),
    el('section', {}, el('h2', {}, t('set.storage')), el('p', {}, t('set.storage.text', { n: docs.list().length }))),
    // A page on https may not call a plain http address, so the public site cannot offer this; the apps can
    location.protocol === 'http:' && el('section', {}, el('h2', {}, t('set.server')), el('p', {}, t('set.server.text')), connect),
    el('section', {}, el('h2', {}, t('set.about')), el('p', {}, t('set.about.text')), el('p', { class: 'fine' }, el('a', { href: '../', target: '_blank' }, 'Aangan'))));
  return { view, title: t('nav.settings') };
}
