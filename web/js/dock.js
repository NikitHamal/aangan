// What goes on while the reader is somewhere else: long work, and a call or an answer from Habre. It stands above the tabs.
import * as jobs from './jobs.js';
import * as teacher from './teacher.js';
import { avatar } from './avatar-view.js';
import { announce, el, icon, iconButton, move, setProgress } from './ui.js';
import { t } from './state.js';

const dock = el('div', { id: 'dock', role: 'region' });
let screen = '', go = () => {}, face = null;
const rows = new Map();

function jobRow(j) {
  const name = el('strong'), note = el('small'), pause = iconButton('pause', t('job.pause'), () => (j.state === 'paused' ? j.resume() : j.pause()));
  const row = el('div', { class: 'job' }, icon({ read: 'text', translate: 'translate', download: 'download' }[j.kind]), el('div', { class: 'what' }, name, note), pause, iconButton('close', t('job.cancel'), j.cancel));
  let was = '';
  row.draw = () => {
    const label = j.name();
    name.textContent = label;
    note.textContent = j.state === 'paused' ? t('job.paused') : j.state === 'waiting' ? t('job.waiting') : j.kind === 'download' ? t('downloading', { p: Math.round(j.done * 100) }) : `${t('job.' + j.kind)} · ${t('job.of', { n: Math.min(j.total, Math.floor(j.done) + 1), total: j.total })}`;
    setProgress(row, j.total ? j.done / j.total : 0, `${t('job.' + j.kind)} · ${label}`);
    if (was !== j.state) {
      if (was) {
        if (j.state === 'paused') announce(`${label}: ${t('job.paused')}`);
        else if (was === 'paused') announce(`${label}: ${t('job.' + j.kind)}`);
      }
      was = j.state; pause.replaceChildren(icon(j.state === 'paused' ? 'play' : 'pause')); const pauseLabel = t(j.state === 'paused' ? 'job.continue' : 'job.pause'); pause.setAttribute('aria-label', pauseLabel); pause.title = pauseLabel;
    }
  };
  return row;
}
function faceRow() {
  const words = el('span', { class: 'said' }), pill = el('button', { type: 'button', class: 'open', onclick: () => go(teacher.call ? 'call' : 'teacher') }, avatar(56, teacher.mood, () => teacher.call?.audio?.level() || { mic: 0, voice: 0, bright: .5 }), words), buttons = el('div', { class: 'ends' });
  const row = el('div', { class: 'talk' }, pill, buttons);
  let was = '';
  row.draw = () => {
    const c = teacher.call, a = teacher.answer, line = c?.view?.lines.slice(-1)[0], state = teacher.mood();
    const busy = c?.view?.busy[0]?.name || (state === 'working' && a?.view.used.slice(-1)[0]);
    words.textContent = busy ? t('did.' + busy) : c && line?.who === 'teacher' && line.text ? line.text.slice(-120) : a?.reply.text ? a.reply.text.slice(-120) : t('state.' + (state === 'happy' ? 'speaking' : state === 'idle' ? 'listening' : state));
    pill.setAttribute('aria-label', t(c ? 'call.back' : 'nav.teacher'));
    const now = c ? 'call' + c.muted : 'answer';
    if (was !== now) { was = now; buttons.replaceChildren(...(c ? [iconButton(c.muted ? 'mic-off' : 'mic', t(c.muted ? 'call.unmute' : 'call.mute'), () => teacher.mute(!teacher.call.muted), { 'aria-pressed': String(c.muted) }), iconButton('phone-end', t('call.end'), teacher.hangUp, { class: 'icon-button end' })] : [iconButton('stop', t('teacher.stop'), () => teacher.answer?.stop())])); }
  };
  return row;
}
export function drawDock(name, open) {
  if (name) { screen = name; go = open; }
  dock.setAttribute('aria-label', t('dock.label'));
  if (!dock.isConnected) { document.body.append(dock); jobs.watch(draw); teacher.watch(draw); if (self.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty('--dock', dock.offsetHeight ? dock.offsetHeight + 12 + 'px' : '0px')).observe(dock); }
  draw();
}
function draw() {
  dock.setAttribute('aria-label', t('dock.label'));
  const list = jobs.list(), talk = (teacher.call && screen !== 'call') || (teacher.answer && screen !== 'teacher' && !teacher.call);
  for (const [j, row] of rows) if (!list.includes(j)) {
    if (j.state === 'done' && j.quiet) announce(t('job.done.' + j.kind, { name: j.name() }));
    row.remove(); rows.delete(j);
  }
  for (const j of list) { if (!rows.has(j)) { const r = jobRow(j); rows.set(j, r); dock.prepend(r); enter(r); } rows.get(j).draw(); }
  if (talk && !face) { dock.append(face = faceRow()); enter(face); } else if (!talk && face) { face.remove(); face = null; }
  face?.draw();
}
const enter = r => move(r, [{ opacity: 0, transform: 'translateY(24px)' }, { opacity: 1, transform: 'none' }], 420, { fill: 'backwards' });
