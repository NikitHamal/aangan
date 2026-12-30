// A call with Habre: the face, the board, what is being said, and the few things a call needs.
import * as teacher from '../teacher.js';
import { avatar, avatarControl } from '../avatar-view.js';
import { makeBoard } from '../board.js';
import { boardView } from '../board-view.js';
import { langOf } from '../../engine/shared/page.js';
import { button, el, icon, iconButton, isShortcut, sheet } from '../ui.js';
import { writing } from '../writing.js';
import '../look.js';
import { t } from '../state.js';

export default async function screen({ go, back }) {
  const face = avatar(320, teacher.mood, () => teacher.call?.audio?.level() || { mic: 0, voice: 0, bright: .5 }), board = boardView(teacher.call?.board || makeBoard(), { drawn: () => teacher.showBoard(false), look: () => teacher.showBoard(true), big: on => view.classList.toggle('big-board', on) }), eye = el('div', { class: 'eye', hidden: true });
  const state = el('span', { class: 'state', 'aria-live': 'polite' }), clock = el('span', { class: 'count' }), me = el('p', { class: 'mine' }), you = el('p', { class: 'theirs', 'aria-live': 'polite' }), captions = el('div', { class: 'captions' }, me, you);
  const act = (i, key, f, kind = '') => el('button', { type: 'button', class: 'act ' + kind, onclick: f }, el('span', {}, icon(i)), el('b', {}, t(key)));
  const mic = act('mic', 'call.mic', () => teacher.mute(!teacher.call?.muted)), cam = act('camera', 'call.camera', () => teacher.camera(!teacher.call?.camera));
  const write = act('write', 'call.write', () => {
    let text = ''; const send = () => { if (text.trim()) teacher.write2(text.trim()); box.close(); };
    const field = writing('', x => { text = x; }, { rows: 2, label: t('teacher.write') }), box = sheet(t('teacher.write'), el('div', { class: 'form' }, field, button(t('teacher.send'), send, { kind: 'gold', icon: 'send' })));
    box.done.then(field.close); field.box.focus();
  });
  const slate = act('board', 'call.board', () => { const c = teacher.call; if (!c) return; c.open = !c.open; if (c.open && !c.board.had) board.pen(); draw(); });
  const end = act('phone-end', 'call.end', teacher.hangUp, 'end');
  const view = el('div', { class: 'call-view' }, el('header', {}, iconButton('down', t('call.away'), () => back('pages')), el('h1', {}, t('teacher.name')), state, clock),
    el('div', { class: 'stage-of' }, el('div', { class: 'who' }, face, avatarControl(face), eye), captions), board, el('footer', {}, mic, cam, write, slate, end));
  board.dataset.theme = 'dark';  // his board is a blackboard, by day too
  let over = false;
  const draw = () => {
    const c = teacher.call;
    if (!c?.view) { if (!c && !over) { over = true; if (history.state?.inside) back('teacher'); else go('chat', true); } return; }
    const mood = teacher.mood(), busy = c.view.busy[0]?.name, last = c.view.lines.slice(-3), theirs = last.filter(l => l.who === 'teacher').pop(), mine = last.filter(l => l.who === 'me').pop();
    state.textContent = busy ? t('did.' + busy) : t('state.' + (mood === 'happy' ? c.view.state : mood));
    view.dataset.state = mood; view.classList.toggle('has-board', !!c.open); slate.setAttribute('aria-pressed', !!c.open);
    me.textContent = mine?.text || ''; if (mine) me.lang = langOf(mine.text);
    if (you.textContent !== (theirs?.text || '')) { you.textContent = theirs?.text || ''; you.lang = langOf(you.textContent); captions.scrollTop = captions.scrollHeight; }
    mic.setAttribute('aria-pressed', c.muted); mic.setAttribute('aria-label', t(c.muted ? 'call.unmute' : 'call.mute')); mic.firstChild.replaceChildren(icon(c.muted ? 'mic-off' : 'mic'));
    cam.setAttribute('aria-pressed', !!c.camera);
    if (eye.of !== c.camera) { eye.of = c.camera; eye.hidden = !c.camera; eye.replaceChildren(...(c.camera ? [c.camera.video, iconButton('flip', t('call.flip'), () => teacher.camera(true, c.camera.facing === 'user' ? 'environment' : 'user'))] : [])); c.camera?.video.play().catch(() => {}); }
  };
  const tick = setInterval(() => { clock.textContent = teacher.time(); }, 500), unwatch = teacher.watch(draw);
  const keys = e => { if (e.target.closest?.('input,textarea,dialog')) return; if (e.key === 'Escape') back('pages'); else if (isShortcut(e, 'KeyM')) { e.preventDefault(); teacher.mute(!teacher.call?.muted); } };
  addEventListener('keydown', keys); clock.textContent = teacher.time(); draw();
  return { view, full: true, title: t('teacher.name'), close() { clearInterval(tick); unwatch(); board.close(); removeEventListener('keydown', keys); if (teacher.call?.camera) teacher.camera(false); } };
}
