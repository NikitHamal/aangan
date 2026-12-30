// One conversation with Habre, on a screen of its own. The way in is teacher.js; calls are on call.js.
import * as teacher from '../teacher.js';
import * as bring from '../bring.js';
import { rows } from '../found.js';
import { avatar } from '../avatar-view.js';
import { boardView } from '../board-view.js';
import { shrink } from '../call-sound.js';
import { marks } from '../../engine/shared/teacher.js';
import { langOf } from '../../engine/shared/page.js';
import { button, el, icon, iconButton, move, pickFile, say, sheet } from '../ui.js';
import { menu } from '../menu.js';
import { sayIt } from '../word-card.js';
import { writing } from '../writing.js';
import '../look.js';
import { state, t } from '../state.js';

const LIST_ITEM = /^(?:[-*•]|\d+[.)])\s+/;
const blockNode = b => el('p', { class: b.kind, lang: langOf(b.runs.map(r => r.t).join('')) }, b.kind === 'li' && el('i', {}, b.n ? b.n + '.' : '–'), el('span', {}, b.runs.map(r => (r.b ? el('b', {}, r.t) : r.t))));
export const blocks = text => marks(text).map(blockNode);

function settledEnd(tail) {
  let cut = 0, from = 0;
  for (let nl = tail.indexOf('\n'); nl !== -1; nl = tail.indexOf('\n', from)) {
    const s = tail.slice(from, nl).trim();
    if (!s || LIST_ITEM.test(s)) cut = nl + 1;
    from = nl + 1;
  }
  return cut;
}
function patchRuns(span, runs) {
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i], cur = span.childNodes[i];
    if (r.b) {
      if (cur && cur.nodeType === 1 && cur.tagName.toUpperCase() === 'B') { if (cur.textContent !== r.t) cur.textContent = r.t; }
      else { const b = el('b', {}, r.t); if (cur) span.replaceChild(b, cur); else span.append(b); }
    } else if (cur && cur.nodeType === 3) {
      if (cur.nodeValue !== r.t) cur.nodeValue = r.t;
    } else {
      const n = document.createTextNode(r.t);
      if (cur) span.replaceChild(n, cur); else span.append(n);
    }
  }
  while (span.childNodes.length > runs.length) span.lastChild.remove();
}
function patchBlocks(words, from, list) {
  for (let i = 0; i < list.length; i++) {
    const b = list[i], cur = words.childNodes[from + i];
    if (cur && cur.className === b.kind) {
      const lang = langOf(b.runs.map(r => r.t).join(''));
      if (cur.getAttribute('lang') !== lang) cur.setAttribute('lang', lang);
      if (b.kind === 'li') {
        const mark = b.n ? b.n + '.' : '–';
        if (cur.firstChild.textContent !== mark) cur.firstChild.textContent = mark;
        patchRuns(cur.lastChild, b.runs);
      } else patchRuns(cur.firstChild, b.runs);
    } else {
      const next = blockNode(b);
      if (cur) words.replaceChild(next, cur); else words.append(next);
    }
  }
  while (words.childNodes.length > from + list.length) words.lastChild.remove();
}

export default async function screen({ go, back }) {
  if (!teacher.ready()) { go('teacher', true); return { view: el('div') }; }
  const nodes = new Map(), list = el('div', { class: 'talked', 'aria-live': 'polite' });
  let photo = '', text = '';
  const message = m => {
    const node = el('div', { class: 'msg ' + m.who }), words = el('div', { class: 'said' }), used = el('p', { class: 'fine did' }), extra = el('div', { class: 'drawn' });
    let drawn = false, prevText = null, prevError, prevUsed, prevBusy, prevBoard, prevFound, board = null, wrong = null, tools = false, frozen = 0, frozenNodes = 0;
    node.append(words, extra, used);
    // On a phone a long press selects the text, and Habre's answers have their buttons
    menu(words, (_, touch) => (touch || !m.text ? null : [{ icon: icon('speaker'), label: t('reader.listen'), run: () => sayIt(m.text.replace(/\*\*/g, '')) }, { icon: icon('copy'), label: t('page.copy'), run: () => navigator.clipboard?.writeText(m.text).then(() => say(t('page.copied')), () => {}) }, { icon: icon('plus'), label: t('page.keep'), run: async () => { const d = await bring.text('', m.text.replace(/\*\*/g, '')); go('page/' + d.id); } }]));
    node.draw = () => {
      const busy = teacher.answer?.reply === m, usedLen = m.used?.length, hasBoard = !!m.board, hasFound = !!m.found;
      if (drawn && m.text === prevText && m.error === prevError && usedLen === prevUsed && busy === prevBusy && hasBoard === prevBoard && hasFound === prevFound) return;
      const textChanged = !drawn || m.text !== prevText, errorChanged = !drawn || m.error !== prevError;
      drawn = true; prevError = m.error; prevUsed = usedLen; prevBusy = busy; prevBoard = hasBoard; prevFound = hasFound;
      if (textChanged) {
        if (m.who === 'me') words.replaceChildren(m.photo ? icon('image') : '', el('span', { lang: langOf(m.text) }, m.text));
        else if (prevText !== null && m.text.startsWith(prevText)) {
          const tail = m.text.slice(frozen), cut = settledEnd(tail);
          if (cut > 0) {
            const settled = marks(tail.slice(0, cut)), active = cut < tail.length ? marks(tail.slice(cut)) : [];
            patchBlocks(words, frozenNodes, settled.concat(active));
            frozen += cut; frozenNodes += settled.length;
          } else patchBlocks(words, frozenNodes, marks(tail));
        } else {
          words.replaceChildren(...blocks(m.text));
          frozen = 0; frozenNodes = 0;
        }
        prevText = m.text;
      }
      if (m.board && !board) { extra.append(board = boardView(m.board)); board.dataset.theme = 'dark'; node.close = board.close; }
      if (m.found && node.found !== m.found) { node.querySelector('.found')?.remove(); extra.before(rows(node.found = m.found, go)); }
      const did = busy && teacher.answer.view.state === 'working' ? t('did.' + m.used[m.used.length - 1]) : '';
      if (used.textContent !== did) used.textContent = did; used.hidden = !did;
      if (errorChanged) { wrong?.remove(); wrong = m.error ? el('p', { class: 'wrong' }, t('teacher.error.' + m.error)) : null; if (wrong) words.after(wrong); }
      if (m.who === 'teacher' && !busy && m.text && !tools) { tools = true; node.append(el('div', { class: 'tools' },
        iconButton('speaker', t('reader.listen'), () => sayIt(m.text.replace(/\*\*/g, ''))), iconButton('copy', t('page.copy'), () => navigator.clipboard?.writeText(m.text).then(() => say(t('page.copied')), () => {})),
        iconButton('plus', t('page.keep'), async () => { const d = await bring.text('', m.text.replace(/\*\*/g, '')); go('page/' + d.id); }))); }
    };
    return node;
  };
  const thinking = el('div', { class: 'msg teacher' }, avatar(44, teacher.mood));
  const hello = el('div', { class: 'hello' }, avatar(112, () => 'idle'), el('h2', {}, t('teacher.hello')));
  let count = -1, wasBusy = null, lastTail = null, scrollFrame = 0;
  const pin = () => { if (!scrollFrame) scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; scrollTo(0, 1e7); }); };
  const draw = () => {
    const near = innerHeight + scrollY > document.documentElement.scrollHeight - 260;
    const tail = teacher.thread[teacher.thread.length - 1];
    if (nodes.size !== teacher.thread.length || tail !== lastTail) {
      const live = new Set(teacher.thread);
      for (const [m, n] of nodes) if (!live.has(m)) { n.close?.(); n.remove(); nodes.delete(m); }
    }
    lastTail = tail;
    for (const m of teacher.thread) { let n = nodes.get(m); if (!n) { nodes.set(m, n = message(m)); list.append(n); if (count >= 0) move(n, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], 380, { fill: 'backwards' }); } n.draw(); }
    hello.hidden = teacher.thread.length > 0;
    const busy = !!teacher.answer;
    if (busy) { if (!thinking.isConnected) list.append(thinking); } else thinking.remove();
    if (busy !== wasBusy) { wasBusy = busy; send.replaceChildren(icon(busy ? 'stop' : 'send')); send.setAttribute('aria-label', t(busy ? 'teacher.stop' : 'teacher.send')); can(); }
    const on = !!teacher.call; composer.hidden = on; resume.hidden = !on; call.hidden = on; bin.hidden = on || !teacher.thread.length;
    if (count < 0 || near || teacher.thread.length !== count) pin();
    count = teacher.thread.length;
  };
  const can = () => { const some = !!(teacher.answer || text.trim() || photo); send.disabled = !some; composer.classList.toggle('typed', some); };
  const drop = () => { photo = ''; shot.replaceChildren(); can(); };
  const go2 = () => { if (teacher.answer) return teacher.answer.stop(); const words = text, p = photo; text = ''; field.box.value = ''; drop(); teacher.ask(words, p); };
  const send = iconButton('send', t('teacher.send'), go2, { class: 'icon-button gold send' });
  const field = writing('', x => { text = x; can(); }, { rows: 1, label: t('teacher.write'), lang: state.app });
  field.box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); if (!send.disabled && !teacher.answer) go2(); } });
  const shot = el('div', { class: 'shot' });
  const add = iconButton('camera', t('teacher.photo'), async () => {
    const f = await pickFile('image/*'); if (!f) return;
    try { const map = await createImageBitmap(f); photo = await shrink(map, map.width, map.height, 1600); shot.replaceChildren(el('img', { src: 'data:image/jpeg;base64,' + photo, alt: t('teacher.photo.added') }), iconButton('close', t('delete'), drop)); can(); } catch { say(t('bring.bad')); }
  });
  const under = field.querySelector('.under'); under.prepend(add); under.append(send);
  const composer = el('div', { class: 'composer' }, shot, field), resume = el('div', { class: 'composer' }, button(t('call.back'), () => go('call'), { icon: 'phone' }));
  const call = iconButton('phone', t('teacher.call'), async () => { call.disabled = true; const ok = await teacher.startCall(); call.disabled = false; if (ok) go('call'); }, { class: 'icon-button ring' });
  const bin = iconButton('trash', t('teacher.chat.delete'), () => { const b = sheet(t('teacher.chat.delete'), el('p', { class: 'lead' }, teacher.titleOf(teacher.thread)), el('div', { class: 'actions' }, button(t('delete'), async () => { b.close(); await teacher.clear(); back('teacher'); }, { kind: 'danger' }), button(t('cancel'), () => b.close()))); });
  const view = el('div', { class: 'teach chat-view' }, el('header', {}, iconButton('back', t('back'), () => back('teacher')), el('h1', {}, t('teacher.name')), bin, call), hello, list, composer, resume);
  const unwatch = teacher.watch(draw);
  draw();
  return { view, full: true, title: t('teacher.name'), shown: () => scrollTo(0, teacher.thread.length ? 1e7 : 0), close() { unwatch(); if (scrollFrame) { cancelAnimationFrame(scrollFrame); scrollFrame = 0; } nodes.forEach(n => n.close?.()); field.close(); } };
}
