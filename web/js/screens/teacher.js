// Habre's own screen: setting up the key, then a call, a new chat, three things to start with and the chats so far.
// A conversation is on chat.js, calls are on call.js.
import * as teacher from '../teacher.js';
import { avatar } from '../avatar-view.js';
import { langOf } from '../../engine/shared/page.js';
import { button, choice, el, field as formField, icon, iconButton, say, sheet, stagger } from '../ui.js';
import { menu } from '../menu.js';
import { plate } from '../look.js';
import { number, set, state, t } from '../state.js';
const KEYS = 'https://aistudio.google.com/apikey', LIMITS = 'https://aistudio.google.com/usage';

function setup(done) {
  const wrong = el('p', { id: 'teacher-key-err', class: 'wrong', role: 'alert' });
  const keyInput = el('input', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: t('teacher.key'), 'aria-describedby': 'teacher-key-err' }), adult = el('input', { type: 'checkbox' });
  const save = el('button', { type: 'submit', class: 'button gold', disabled: true }, el('span', {}, t('teacher.save')));
  const can = () => { save.disabled = !(adult.checked && keyInput.value.trim()); };
  keyInput.oninput = adult.onchange = can;
  const form = el('form', { class: 'form', onsubmit: async e => {
    e.preventDefault(); save.disabled = true; wrong.textContent = ''; save.firstChild.textContent = t('teacher.checking');
    const bad = await teacher.saveKey(keyInput.value);
    save.firstChild.textContent = t('teacher.save'); can();
    if (bad) wrong.textContent = t('teacher.error.' + bad); else { box.close(); say(t('teacher.ready')); done(); }
  } }, formField(t('teacher.key'), keyInput, { id: 'teacher-api-key' }), wrong, el('label', { class: 'tick' }, adult, el('span', {}, t('teacher.adult'))), el('p', { class: 'fine' }, t('teacher.privacy')), save);
  const box = sheet(t('teacher.setup.start'), el('ol', { class: 'guide' },
    el('li', {}, el('div', {}, el('p', {}, t('teacher.step1')), el('a', { class: 'button', href: KEYS, target: '_blank', rel: 'noopener noreferrer' }, icon('link'), el('span', {}, t('teacher.step1.open'))))),
    el('li', {}, el('div', {}, el('p', {}, t('teacher.step2')), el('div', { class: 'mock', 'aria-hidden': 'true', lang: 'en' }, el('span', {}, icon('plus'), 'Create API key'), icon('next'), el('span', {}, icon('copy'), 'Copy')))),
    el('li', {}, el('div', {}, el('p', {}, t('teacher.step3')), form))));
}
function options(redraw) {
  const u = teacher.usage(), list = Object.entries(u.models);
  const name = id => { const m = teacher.MODELS.find(x => x.id === id); return m ? t(m.label) : t('teacher.call'); };
  const at = new Date(u.next), clock = `${number(at.getHours())}:${number(String(at.getMinutes()).padStart(2, '0'))}`;
  const voiceOf = () => teacher.VOICES.find(v => v.id === state.voice) || teacher.VOICES[0];
  const modelOf = () => teacher.MODELS.find(m => m.id === state.model) || teacher.MODELS[0];
  const voiceDesc = el('p', { class: 'fine setting-desc' }), modelDesc = el('p', { class: 'fine setting-desc' });
  const previewErr = el('p', { class: 'wrong setting-error', role: 'alert' });
  const listen = button(t('teacher.voice.listen'), () => {
    if (teacher.preview.status !== 'idle') teacher.stopPreview();
    else teacher.previewVoice(state.voice);
  }, { icon: 'speaker', kind: 'ring small' });
  const sync = () => {
    const v = voiceOf(), m = modelOf(), p = teacher.preview;
    voiceDesc.textContent = `${t(v.about)} ${t('teacher.voice.next')}`;
    modelDesc.textContent = `${t(m.about)} ${t('teacher.model.next')}`;
    const busy = p.status !== 'idle';
    const label = p.status === 'playing' ? t('teacher.voice.stop') : p.status === 'loading' ? t('teacher.voice.loading') : t('teacher.voice.listen');
    listen.replaceChildren(icon(busy ? 'stop' : 'speaker'), el('span', {}, label));
    listen.setAttribute('aria-pressed', String(p.status === 'playing'));
    previewErr.textContent = p.error ? t('teacher.error.' + p.error) : '';
  };
  const voiceRow = el('div', { class: 'setting-group' },
    el('div', { class: 'setting' }, el('span', {}, t('teacher.voice')), choice(teacher.VOICES.map(v => ({ value: v.id, label: t(v.label), name: t(v.label) })), state.voice, v => { set({ voice: v }); teacher.stopPreview(); teacher.clearPreviewError(); sync(); }, { label: t('teacher.voice') })),
    el('div', { class: 'setting-detail' }, voiceDesc, listen),
    previewErr);
  const modelRow = el('div', { class: 'setting-group' },
    el('div', { class: 'setting' }, el('span', {}, t('teacher.model')), choice(teacher.MODELS.map(m => ({ value: m.id, label: t(m.label), name: t(m.label) })), state.model, v => { set({ model: v }); sync(); }, { label: t('teacher.model') })),
    modelDesc);
  sync();
  const box = sheet(t('teacher.options'), el('div', { class: 'form wide' },
    voiceRow, modelRow,
    el('section', { class: 'used' }, el('h3', {}, t('teacher.used')), list.length ? el('dl', {}, list.flatMap(([id, m]) => [el('dt', {}, name(id)), el('dd', {}, [m.seconds ? t('teacher.used.call', { n: Math.max(1, Math.round(m.seconds / 60)) }) : t('teacher.used.chat', { n: m.requests }), t('teacher.used.tokens', { n: m.tokens })].join(' · '), m.full && el('strong', {}, t('teacher.used.full')))])) : el('p', {}, t('teacher.used.none')),
      el('p', { class: 'fine' }, t('teacher.used.next', { time: clock })), el('a', { class: 'fine', href: LIMITS, target: '_blank', rel: 'noopener noreferrer' }, t('teacher.limits'))),
    el('div', { class: 'actions' }, button(t('teacher.key.remove'), async () => { await teacher.forget(); box.close(); say(t('teacher.key.removed')); redraw(); }, { kind: 'quiet' }))));
  const unwatch = teacher.watch(sync);
  box.done.then(() => { unwatch(); teacher.stopPreview(); teacher.clearPreviewError(); });
}
export default async function screen({ go }) {
  const again = () => go('teacher', true);
  if (!teacher.ready()) {
    const big = avatar(220, () => 'happy');
    return { title: t('nav.teacher'), view: el('div', { class: 'page meet' }, el('div', { class: 'desk' }, el('div', {}, el('h1', {}, t('teacher.setup')), el('p', { class: 'lead' }, t('teacher.setup.text')), button(t('teacher.setup.start'), () => setup(again), { kind: 'gold' }), el('p', { class: 'fine' }, t('teacher.adults'))), big)) };
  }
  const chat = async text => { await teacher.fresh(); go('chat'); if (text) teacher.ask(text); };
  const disc = (i, label, f, kind = '') => el('button', { type: 'button', class: 'disc ' + kind, title: label, 'aria-label': label, onclick: f }, icon(i));
  const call = disc('phone', t('teacher.call'), async () => {
    if (!teacher.call) { call.disabled = true; await teacher.fresh(); const ok = await teacher.startCall(); call.disabled = false; if (!ok) return; }
    go('call');
  }, 'call-him');
  const talk = el('div', { class: 'scan-now habre' }, el('span', { class: 'why' }, t('teacher.hello')), avatar(200, () => 'idle'), el('div', { class: 'discs' }, call, disc('chat', t('teacher.new'), () => chat(), 'new-chat')));
  const starts = [['c-water', 'file'], ['growing:' + state.app, 'write'], ['c-parts', 'link']].map(([picture, tint], n) => el('button', { type: 'button', class: 'fold way-' + tint, title: t('teacher.ask' + (n + 1)), onclick: () => chat(t('teacher.ask' + (n + 1))) }, plate(picture, picture[0] === 'g' ? 640 / 1200 : undefined), el('span', {}, t('teacher.do' + (n + 1)))));
  const list = el('div', { class: 'chats' }), past = el('section', {}, el('h2', {}, t('teacher.chats')), list);
  const dropChat = c => { const b = sheet(t('teacher.chat.delete'), el('p', { class: 'lead' }, c.title), el('div', { class: 'actions' }, button(t('delete'), async () => { b.close(); await teacher.dropChat(c.id); draw(); }, { kind: 'danger' }), button(t('cancel'), () => b.close()))); };
  const draw = () => {
    const all = teacher.chats(); past.hidden = !all.length;
    list.replaceChildren(...all.map(c => menu(el('button', { type: 'button', onclick: async () => { await teacher.openChat(c.id); go('chat'); } }, el('i', { 'aria-hidden': 'true' }, icon(c.spoken ? 'phone' : 'chat')), el('span', {}, el('strong', { lang: langOf(c.title) }, c.title), c.last && el('small', { lang: langOf(c.last) }, c.last))), () => [{ icon: icon('chat'), label: t('menu.open'), run: async () => { await teacher.openChat(c.id); go('chat'); } }, !teacher.call && { icon: icon('trash'), label: t('teacher.chat.delete'), danger: true, run: () => dropChat(c) }])));
  };
  draw();
  const view = el('div', { class: 'page habre-home' }, el('header', { class: 'top' }, el('h1', {}, t('nav.teacher')), iconButton('settings', t('teacher.options'), () => options(again))), el('div', { class: 'bring starts' }, talk, starts), past);
  return { view, title: t('nav.teacher'), shown: () => stagger(list.children) };
}
