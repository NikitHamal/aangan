// Settings: languages, look and downloads.
import * as docs from '../docs.js';
import * as tools from '../tools.js';
import * as jobs from '../jobs.js';
import { button, choice, el, icon, say, setProgress } from '../ui.js';
import '../look.js';
import { set, sizeText, state, t } from '../state.js';

const FACE = { voice: 'speaker', 'voice-hq': 'speaker', ear: 'mic', eye: 'camera', keys: 'write', 'ne-en': 'translate', 'en-ne': 'translate', dict: 'words', pdf: 'file' };

export default async function settings() {
  const pick = (label, options, key, change) => el('div', { class: 'setting' }, el('span', {}, label), choice(options.map(([value, name, lang]) => ({ value, label: name, name, lang })), state[key], v => set(change ? change(v) : { [key]: v }), { label, kind: 'segments' }));
  const list = await tools.list().catch(() => []);
  const rows = await Promise.all(list.map(async tool => {
    const row = el('div', { class: 'tool', 'data-tool': tool.id }), titleId = `tool-title-${tool.id}`, actId = `tool-act-${tool.id}`, draw = async () => {
      const here = await tools.has(tool.id), toolName = t('tool.' + tool.id);
      const act = here ? button(t('tool.remove'), async () => { await tools.remove(tool.id); draw(); }, { kind: 'quiet', id: actId, 'aria-labelledby': `${actId} ${titleId}` }) : button(t('tool.get', { size: sizeText(tool.size) }), async () => {
        act.disabled = true; act.setAttribute('aria-busy', 'true'); row.classList.add('coming'); setProgress(row, 0, toolName);
        try { await jobs.download(tool.id, p => { row.style.setProperty('--part', p); setProgress(row, p, toolName); act.lastChild.textContent = t('downloading', { p: Math.round(p * 100) }); }); } catch (e) { say(t('error.' + (e.kind || 'net')), true); }
        row.classList.remove('coming'); row.removeAttribute('role'); draw();
      }, { id: actId, 'aria-labelledby': `${actId} ${titleId}` });
      row.classList.toggle('here', here);
      row.replaceChildren(el('i', { 'aria-hidden': 'true' }, icon(FACE[tool.id] || 'download')), el('div', {}, el('strong', { id: titleId }, toolName, here && icon('check')), el('p', {}, t(`tool.${tool.id}.text`)), el('a', { class: 'fine', href: tool.link, target: '_blank', rel: 'noopener' }, tool.credit)), act);
    };
    await draw();
    if (jobs.find('download', tool.id)) row.querySelector('.button').click();
    return row;
  }));
  const view = el('div', { class: 'page narrow settings' }, el('header', { class: 'top' }, el('h1', {}, t('nav.settings'))),
    el('div', { class: 'prefs' }, pick(t('set.app'), [['ne', 'नेपाली', 'ne'], ['en', 'English', 'en']], 'app'),
    pick(t('set.theme'), [['auto', t('set.auto')], ['light', t('set.light')], ['dark', t('set.dark')]], 'theme'),
    pick(t('set.motion'), [[false, t('set.off')], [true, t('set.on')]], 'calm'),
    pick(t('set.speed'), [[false, t('set.normal')], [true, t('set.slow')]], 'slow'),
    pick(t('set.voice.model'), [['voice', t('set.voice.lite')], ['voice-hq', t('set.voice.hq')]], 'voiceModel'),
    'Notification' in self && pick(t('set.notify'), [[true, t('set.on')], [false, t('set.off')]], 'notify', v => { if (v && Notification.permission !== 'granted') Notification.requestPermission().then(r => { if (r !== 'granted') set({ notify: false }); }); return { notify: v }; }),
    pick(t('set.online'), [[true, t('set.on')], [false, t('set.off')]], 'online')),
    el('section', {}, el('h2', {}, t('set.tools')), el('div', { class: 'toolbox' }, rows), el('p', { class: 'fine' }, t('set.voice.note'))),
    el('div', { class: 'prefs' }, el('section', {}, el('h2', {}, t('set.storage')), el('p', {}, t('set.storage.text', { n: docs.list().length }))),
    el('section', {}, el('h2', {}, t('set.about')), el('p', {}, t('set.about.text')), el('p', { class: 'fine' }, el('a', { href: '../', target: '_blank' }, 'Aangan')))));
  return { view, title: t('nav.settings') };
}
