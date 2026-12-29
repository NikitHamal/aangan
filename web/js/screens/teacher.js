// The teacher's screen: setting up the key, and then the conversation. Calls are on call.js.
import * as teacher from '../teacher.js';
import * as bring from '../bring.js';
import { rows } from '../found.js';
import { avatar } from '../avatar-view.js';
import { boardView } from '../board-view.js';
import { shrink } from '../call-sound.js';
import { marks } from '../../engine/shared/teacher.js';
import { langOf } from '../../engine/shared/page.js';
import { button, choice, el, icon, iconButton, move, pickFile, say, sheet } from '../ui.js';
import { sayIt } from '../word-card.js';
import { writing } from '../writing.js';
import { number, set, state, t } from '../state.js';
const KEYS = 'https://aistudio.google.com/apikey', LIMITS = 'https://aistudio.google.com/usage';

function setup(done) {
  const field = el('input', { type: 'password', autocomplete: 'off', spellcheck: false, 'aria-label': t('teacher.key'), placeholder: t('teacher.key') }), adult = el('input', { type: 'checkbox' }), wrong = el('p', { class: 'wrong', role: 'alert' });
  const save = el('button', { type: 'submit', class: 'button gold', disabled: true }, el('span', {}, t('teacher.save')));
  const can = () => { save.disabled = !(adult.checked && field.value.trim()); };
  field.oninput = adult.onchange = can;
  const form = el('form', { class: 'form', onsubmit: async e => {
    e.preventDefault(); save.disabled = true; wrong.textContent = ''; save.firstChild.textContent = t('teacher.checking');
    const bad = await teacher.saveKey(field.value);
    save.firstChild.textContent = t('teacher.save'); can();
    if (bad) wrong.textContent = t('teacher.error.' + bad); else { box.close(); say(t('teacher.ready')); done(); }
  } }, field, wrong, el('label', { class: 'tick' }, adult, el('span', {}, t('teacher.adult'))), el('p', { class: 'fine' }, t('teacher.privacy')), save);
  const box = sheet(t('teacher.setup.start'), el('ol', { class: 'guide' },
    el('li', {}, el('div', {}, el('p', {}, t('teacher.step1')), el('a', { class: 'button', href: KEYS, target: '_blank', rel: 'noopener noreferrer' }, icon('link'), el('span', {}, t('teacher.step1.open'))))),
    el('li', {}, el('div', {}, el('p', {}, t('teacher.step2')), el('div', { class: 'mock', 'aria-hidden': 'true', lang: 'en' }, el('span', {}, icon('plus'), 'Create API key'), icon('next'), el('span', {}, icon('copy'), 'Copy')))),
    el('li', {}, el('div', {}, el('p', {}, t('teacher.step3')), form))));
}
function options(redraw) {
  const u = teacher.usage(), list = Object.entries(u.models), name = id => teacher.MODELS.find(m => m.id === id)?.name || t('teacher.call');
  const at = new Date(u.next), clock = `${number(at.getHours())}:${number(String(at.getMinutes()).padStart(2, '0'))}`;
  const row = (label, all, key) => el('div', { class: 'setting' }, el('span', {}, label), choice(all.map(([value, x]) => ({ value, label: x, name: x })), state[key], v => set({ [key]: v }), { label }));
  const box = sheet(t('teacher.options'), el('div', { class: 'form wide' },
    row(t('teacher.voice'), teacher.voices.map(v => [v, v]), 'voice'), row(t('teacher.model'), teacher.MODELS.map(m => [m.id, m.name.split(' ').pop()]), 'model'),
    el('section', { class: 'used' }, el('h3', {}, t('teacher.used')), list.length ? el('dl', {}, list.flatMap(([id, m]) => [el('dt', {}, name(id)), el('dd', {}, [m.seconds ? t('teacher.used.call', { n: Math.max(1, Math.round(m.seconds / 60)) }) : t('teacher.used.chat', { n: m.requests }), t('teacher.used.tokens', { n: m.tokens })].join(' · '), m.full && el('strong', {}, t('teacher.used.full')))])) : el('p', {}, t('teacher.used.none')),
      el('p', { class: 'fine' }, t('teacher.used.next', { time: clock })), el('a', { class: 'fine', href: LIMITS, target: '_blank', rel: 'noopener noreferrer' }, t('teacher.limits'))),
    el('div', { class: 'actions' }, button(t('teacher.new'), async () => { await teacher.clear(); box.close(); redraw(); }), button(t('teacher.key.remove'), async () => { await teacher.forget(); box.close(); say(t('teacher.key.removed')); redraw(); }, { kind: 'quiet' }))));
}
export const blocks = text => marks(text).map(b => el('p', { class: b.kind, lang: langOf(b.runs.map(r => r.t).join('')) }, b.kind === 'li' && el('i', {}, b.n ? b.n + '.' : '–'), el('span', {}, b.runs.map(r => (r.b ? el('b', {}, r.t) : r.t)))));

function queuedBar(labelKey) {
  const words = el('span');
  const bar = el('div', { class: 'queued', role: 'status' }, el('div', {}, el('small', {}, t(labelKey)), words), iconButton('close', t('cancel'), () => { teacher.clearQueue(); bar.draw(); }));
  bar.draw = () => { const q = teacher.queued(); words.textContent = q; bar.hidden = !q; };
  bar.draw();
  return bar;
}

export default async function screen({ go }) {
  const again = () => go('teacher', true);
  if (!teacher.ready()) {
    const big = avatar(220, () => 'happy'), saved = queuedBar('teacher.saved');
    const unwatch = teacher.watch(() => saved.draw());
    return { title: t('nav.teacher'), view: el('div', { class: 'page narrow meet' }, big, el('h1', {}, t('teacher.setup')), el('p', { class: 'lead' }, t('teacher.setup.text')), saved, button(t('teacher.setup.start'), () => setup(again), { kind: 'gold' }), el('p', { class: 'fine' }, t('teacher.adults'))), close() { unwatch(); } };
  }
  const nodes = new Map(), list = el('div', { class: 'talked', 'aria-live': 'polite' });
  let photo = '', text = '';
  const showPhoto = p => {
    photo = p || '';
    if (photo) shot.replaceChildren(el('img', { src: 'data:image/jpeg;base64,' + photo, alt: t('teacher.photo.added') }), iconButton('close', t('delete'), drop));
    else shot.replaceChildren();
    can();
  };
  const editTurn = m => {
    const p = teacher.payloadOf(m);
    if (!p) return;
    text = p.text;
    field.box.value = p.text;
    showPhoto(p.photo);
    field.box.focus();
  };
  const message = m => {
    const node = el('div', { class: 'msg ' + m.who }), words = el('div', { class: 'said' }), used = el('p', { class: 'fine did' }), extra = el('div', { class: 'drawn' });
    let had = null, board = null;
    node.append(words, extra, used);
    node.draw = () => {
      const busy = teacher.answer?.reply === m, locked = !!teacher.answer || !!teacher.call;
      const key = [m.text, m.error, m.used?.length, busy, locked, !!m.board, !!m.found].join('\n');
      if (key === had) return; had = key;
      words.replaceChildren(...(m.who === 'me' ? [m.photo ? icon('image') : '', el('span', { lang: langOf(m.text) }, m.text)] : blocks(m.text)));
      if (m.board && !board) { extra.append(board = boardView(m.board)); node.close = board.close; }
      else if (!m.board && board) { board.close?.(); board.remove(); board = null; node.close = null; }
      if (m.found && node.found !== m.found) { node.querySelector('.found')?.remove(); extra.before(rows(node.found = m.found, go)); }
      else if (!m.found && node.found) { node.querySelector('.found')?.remove(); node.found = null; }
      used.textContent = busy && teacher.answer.view.state === 'working' ? t('did.' + m.used[m.used.length - 1]) : ''; used.hidden = !used.textContent;
      node.querySelector('.wrong')?.remove(); node.querySelector('.retry-row')?.remove();
      if (m.error) {
        const wrong = el('p', { class: 'wrong' }, t('teacher.error.' + m.error));
        words.after(wrong);
        if (!busy && teacher.canRetry(m.error)) wrong.after(el('div', { class: 'retry-row' },
          button(t('again'), () => teacher.retry(m), { kind: 'plain', icon: 'again', disabled: locked }),
          button(t('teacher.edit'), () => editTurn(m), { kind: 'quiet', icon: 'write' })));
      }
      if (m.who === 'teacher' && !busy && m.text && !node.querySelector('.tools')) node.append(el('div', { class: 'tools' },
        iconButton('speaker', t('reader.listen'), () => sayIt(m.text.replace(/\*\*/g, ''))), iconButton('copy', t('page.copy'), () => navigator.clipboard?.writeText(m.text).then(() => say(t('page.copied')), () => {})),
        iconButton('plus', t('page.keep'), async () => { const d = await bring.text('', m.text.replace(/\*\*/g, '')); go('page/' + d.id); })));
    };
    return node;
  };
  const thinking = el('div', { class: 'msg teacher' }, avatar(72, teacher.mood));
  const hello = el('div', { class: 'hello' }, avatar(190, () => 'idle'), el('h2', {}, t('teacher.hello')), el('p', { class: 'lead' }, t('teacher.hello.text')), el('div', { class: 'chips wrap' }, [1, 2, 3].map(n => el('button', { type: 'button', onclick: () => teacher.ask(t('teacher.ask' + n)) }, t('teacher.ask' + n)))));
  const nextBar = queuedBar('teacher.queued');
  let count = -1, wasBusy = null;
  const draw = () => {
    for (const [m, n] of nodes) if (!teacher.thread.includes(m)) { n.close?.(); n.remove(); nodes.delete(m); }
    for (const m of teacher.thread) { let n = nodes.get(m); if (!n) { nodes.set(m, n = message(m)); list.append(n); if (count >= 0) move(n, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], 380, { fill: 'backwards' }); } n.draw(); }
    hello.hidden = teacher.thread.length > 0;
    const busy = !!teacher.answer;
    if (busy) { if (!thinking.isConnected) list.append(thinking); } else thinking.remove();
    if (busy !== wasBusy) { wasBusy = busy; send.replaceChildren(icon(busy ? 'stop' : 'send')); send.setAttribute('aria-label', t(busy ? 'teacher.stop' : 'teacher.send')); can(); }
    nextBar.draw();
    const on = !!teacher.call; composer.hidden = on; back.hidden = !on; call.hidden = on;
    const near = innerHeight + scrollY > document.documentElement.scrollHeight - 260;
    if (count < 0 || near || teacher.thread.length !== count) requestAnimationFrame(() => scrollTo(0, 1e7));
    count = teacher.thread.length;
  };
  const can = () => { send.disabled = !teacher.answer && !(text.trim() || photo); };
  const drop = () => showPhoto('');
  const go2 = () => { if (teacher.answer) return teacher.answer.stop(); const words = text, p = photo; text = ''; field.box.value = ''; drop(); teacher.ask(words, p); };
  const send = iconButton('send', t('teacher.send'), go2, { class: 'icon-button gold send' });
  const field = writing('', x => { text = x; can(); }, { rows: 1, label: t('teacher.write'), lang: state.app });
  field.box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); if (!send.disabled && !teacher.answer) go2(); } });
  const shot = el('div', { class: 'shot' });
  const add = iconButton('camera', t('teacher.photo'), async () => {
    const f = await pickFile('image/*'); if (!f) return;
    try { const map = await createImageBitmap(f); showPhoto(await shrink(map, map.width, map.height, 1600)); } catch { say(t('bring.bad')); }
  });
  const under = field.querySelector('.under'); under.prepend(add); under.append(send);
  const composer = el('div', { class: 'composer' }, nextBar, shot, field), back = el('div', { class: 'composer' }, button(t('call.back'), () => go('call'), { icon: 'phone' }));
  const call = button(t('teacher.call'), async () => { call.disabled = true; const ok = await teacher.startCall(); call.disabled = false; if (ok) go('call'); }, { icon: 'phone', kind: 'ring' });
  const view = el('div', { class: 'page narrow teach' }, el('header', { class: 'top' }, el('h1', {}, t('teacher.name')), el('div', { class: 'actions' }, call, iconButton('settings', t('teacher.options'), () => options(again)))), hello, list, composer, back);
  const unwatch = teacher.watch(draw);
  draw();
  return { view, title: t('nav.teacher'), shown: () => scrollTo(0, teacher.thread.length ? 1e7 : 0), close() { unwatch(); nodes.forEach(n => n.close?.()); field.close(); } };
}
