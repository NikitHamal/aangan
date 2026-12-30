// The teacher's screen: setting up the key, and then the conversation. Calls are on call.js.
import * as teacher from '../teacher.js';
import * as bring from '../bring.js';
import { rows } from '../found.js';
import { avatar } from '../avatar-view.js';
import { boardView } from '../board-view.js';
import { shrink } from '../call-sound.js';
import { marks } from '../../engine/shared/teacher.js';
import { langOf } from '../../engine/shared/page.js';
import { button, choice, el, field as labeledField, icon, iconButton, move, pickFile, say, sheet } from '../ui.js';
import { sayIt } from '../word-card.js';
import { writing } from '../writing.js';
import { number, set, state, t } from '../state.js';
const KEYS = 'https://aistudio.google.com/apikey', LIMITS = 'https://aistudio.google.com/usage';

function setup(done) {
  const keyInput = el('input', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: t('teacher.key') }), adult = el('input', { type: 'checkbox' }), wrong = el('p', { class: 'wrong', role: 'alert' });
  const save = el('button', { type: 'submit', class: 'button gold', disabled: true }, el('span', {}, t('teacher.save')));
  const can = () => { save.disabled = !(adult.checked && keyInput.value.trim()); };
  keyInput.oninput = adult.onchange = can;
  const form = el('form', { class: 'form', onsubmit: async e => {
    e.preventDefault(); save.disabled = true; wrong.textContent = ''; save.firstChild.textContent = t('teacher.checking');
    const bad = await teacher.saveKey(keyInput.value);
    save.firstChild.textContent = t('teacher.save'); can();
    if (bad) wrong.textContent = t('teacher.error.' + bad); else { box.close(); say(t('teacher.ready')); done(); }
  } }, labeledField(t('teacher.key'), keyInput), wrong, el('label', { class: 'tick' }, adult, el('span', {}, t('teacher.adult'))), el('p', { class: 'fine' }, t('teacher.privacy')), save);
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
    el('div', { class: 'actions' }, button(t('teacher.new'), async () => { await teacher.clear(); box.close(); redraw(); }), button(t('teacher.key.remove'), async () => { await teacher.forget(); box.close(); say(t('teacher.key.removed')); redraw(); }, { kind: 'quiet' }))));
  const unwatch = teacher.watch(sync);
  box.done.then(() => { unwatch(); teacher.stopPreview(); teacher.clearPreviewError(); });
}
const runsNode = runs => el('span', {}, runs.map(r => (r.b ? el('b', {}, r.t) : r.t)));
const liNode = item => el('li', { class: 'li', lang: langOf(item.runs.map(r => r.t).join('')), ...(item.n ? { value: Number(item.n) } : {}) }, runsNode(item.runs));
function groupBlocks(list) {
  const out = [];
  for (const b of list) {
    if (b.kind === 'li') {
      const kind = b.n ? 'ol' : 'ul', last = out[out.length - 1];
      if (last?.kind === kind) last.items.push(b);
      else out.push({ kind, ...(kind === 'ol' ? { start: Number(b.n) || 1 } : {}), items: [b] });
    } else out.push(b);
  }
  return out;
}
const groupNode = g => {
  if (g.kind === 'p') return el('p', { class: 'p', lang: langOf(g.runs.map(r => r.t).join('')) }, runsNode(g.runs));
  return el(g.kind, g.kind === 'ol' && g.start > 1 ? { start: g.start } : {}, g.items.map(liNode));
};
export const blocks = text => groupBlocks(marks(text)).map(groupNode);

function settledEnd(tail) {
  let cut = 0, from = 0;
  for (let nl = tail.indexOf('\n'); nl !== -1; nl = tail.indexOf('\n', from)) {
    if (!tail.slice(from, nl).trim()) cut = nl + 1;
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
function patchBlocks(words, from, groups) {
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i], cur = words.childNodes[from + i];
    if (cur && cur.tagName?.toLowerCase() === g.kind) {
      if (g.kind === 'p') {
        const lang = langOf(g.runs.map(r => r.t).join(''));
        if (cur.getAttribute('lang') !== lang) cur.setAttribute('lang', lang);
        patchRuns(cur.firstChild, g.runs);
      } else {
        if (g.kind === 'ol') {
          if (g.start > 1) cur.start = g.start;
          else cur.removeAttribute('start');
        }
        for (let j = 0; j < g.items.length; j++) {
          const item = g.items[j], li = cur.childNodes[j];
          if (li && li.tagName?.toLowerCase() === 'li') {
            const lang = langOf(item.runs.map(r => r.t).join(''));
            if (li.getAttribute('lang') !== lang) li.setAttribute('lang', lang);
            if (item.n) { if (li.value !== Number(item.n)) li.value = Number(item.n); }
            else li.removeAttribute('value');
            patchRuns(li.firstChild, item.runs);
          } else {
            const nextLi = liNode(item);
            if (li) cur.replaceChild(nextLi, li); else cur.append(nextLi);
          }
        }
        while (cur.childNodes.length > g.items.length) cur.lastChild.remove();
      }
    } else {
      const next = groupNode(g);
      if (cur) words.replaceChild(next, cur); else words.append(next);
    }
  }
  while (words.childNodes.length > from + groups.length) words.lastChild.remove();
}

export default async function screen({ go }) {
  const again = () => go('teacher', true);
  if (!teacher.ready()) {
    const big = avatar(220, () => 'happy');
    return { title: t('nav.teacher'), view: el('div', { class: 'page narrow meet' }, big, el('h1', {}, t('teacher.setup')), el('p', { class: 'lead' }, t('teacher.setup.text')), button(t('teacher.setup.start'), () => setup(again), { kind: 'gold' }), el('p', { class: 'fine' }, t('teacher.adults'))) };
  }
  const nodes = new Map(), list = el('div', { class: 'talked', 'aria-live': 'polite' });
  let photo = '', text = '';
  const message = m => {
    const node = el('div', { class: 'msg ' + m.who }), words = el('div', { class: 'said' }), used = el('p', { class: 'fine did' }), extra = el('div', { class: 'drawn' });
    let drawn = false, prevText = null, prevError, prevUsed, prevBusy, prevBoard, prevFound, board = null, wrong = null, tools = false, frozen = 0, frozenNodes = 0;
    node.append(words, extra, used);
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
            const settled = groupBlocks(marks(tail.slice(0, cut))), active = cut < tail.length ? groupBlocks(marks(tail.slice(cut))) : [];
            patchBlocks(words, frozenNodes, settled.concat(active));
            frozen += cut; frozenNodes += settled.length;
          } else patchBlocks(words, frozenNodes, groupBlocks(marks(tail)));
        } else {
          words.replaceChildren(...blocks(m.text));
          frozen = 0; frozenNodes = 0;
        }
        prevText = m.text;
      }
      if (m.board && !board) { extra.append(board = boardView(m.board)); node.close = board.close; }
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
  const thinking = el('div', { class: 'msg teacher' }, avatar(72, teacher.mood));
  const hello = el('div', { class: 'hello' }, avatar(190, () => 'idle'), el('h2', {}, t('teacher.hello')), el('p', { class: 'lead' }, t('teacher.hello.text')), el('div', { class: 'chips wrap' }, [1, 2, 3].map(n => el('button', { type: 'button', onclick: () => teacher.ask(t('teacher.ask' + n)) }, t('teacher.ask' + n)))));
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
    const on = !!teacher.call; composer.hidden = on; back.hidden = !on; call.hidden = on;
    if (count < 0 || near || teacher.thread.length !== count) pin();
    count = teacher.thread.length;
  };
  const can = () => { send.disabled = !teacher.answer && !(text.trim() || photo); };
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
  const composer = el('div', { class: 'composer' }, shot, field), back = el('div', { class: 'composer' }, button(t('call.back'), () => go('call'), { icon: 'phone' }));
  const call = button(t('teacher.call'), async () => { call.disabled = true; const ok = await teacher.startCall(); call.disabled = false; if (ok) go('call'); }, { icon: 'phone', kind: 'ring' });
  const view = el('div', { class: 'page narrow teach' }, el('header', { class: 'top' }, el('h1', {}, t('teacher.name')), el('div', { class: 'actions' }, call, iconButton('settings', t('teacher.options'), () => options(again)))), hello, list, composer, back);
  const unwatch = teacher.watch(draw);
  draw();
  return { view, title: t('nav.teacher'), shown: () => scrollTo(0, teacher.thread.length ? 1e7 : 0), close() { unwatch(); if (scrollFrame) { cancelAnimationFrame(scrollFrame); scrollFrame = 0; } nodes.forEach(n => n.close?.()); field.close(); } };
}
