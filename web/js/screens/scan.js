// The scanner: point at a page and hold still. It finds the sheet, takes it, and waits for the next one.
import * as docs from '../docs.js';
import { capture, closeWorker, corners } from '../scan.js';
import { button, calm, el, icon, iconButton, move, say } from '../ui.js';
import { number, t } from '../state.js';

export default async function scan({ id, go, back }) {
  const doc = id && docs.find(id), taken = [], NS = 'http://www.w3.org/2000/svg';
  const video = el('video', { playsInline: true, muted: true, autoplay: true }), svg = document.createElementNS(NS, 'svg'), shape = document.createElementNS(NS, 'polygon');
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none'); svg.append(shape);
  const frame = el('div', { class: 'finder' }, video, svg), stack = el('div', { class: 'stack', 'aria-live': 'polite' });
  let over = false, busy = false, stream, last = null, still = 0, wait = 0, auto = true, seen = null;

  const take = async (byItself, quad) => {
    if (busy || !video.videoWidth) return;
    busy = true;
    wait = performance.now() + 1200; still = 0;
    try {
      const res = await capture(video, { quad: byItself === true ? quad : undefined, check: byItself === true, seen, wantGlance: true });
      if (over || !res || res.skipped) return;
      seen = res.seen;
      wait = performance.now() + 1200;
      move(frame, [{ opacity: .25 }, { opacity: 1 }], 350);
      navigator.vibrate?.(30);
      const picture = res.picture, src = URL.createObjectURL(picture), one = { picture, w: res.w, h: res.h, state: 'new' };
      taken.push(one);
      const small = el('button', { type: 'button', 'aria-label': t('scan.remove', { n: taken.length }), onclick: () => { taken.splice(taken.indexOf(one), 1); small.remove(); URL.revokeObjectURL(src); count(); } }, el('img', { src, alt: '' }), icon('close'));
      stack.append(small); small.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', inline: 'end' });
      move(small, [{ transform: 'translateY(-60px) scale(1.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], 450);
      count();
    } finally {
      busy = false;
    }
  };
  const done = button(t('scan.done', { n: 0 }), async () => {
    done.disabled = true;
    const pages = taken.map(({ w, h }) => ({ w, h, state: 'new' })), pictures = taken.map(x => x.picture);
    if (doc) { const from = doc.pages.length; for (let i = 0; i < pages.length; i++) await docs.addPage(doc, pages[i], pictures[i]); go(`page/${doc.id}/${from + 1}`, true); } else go('page/' + (await docs.add({ title: '', from: 'scan', pages, pictures })).id, true);
  }, { kind: 'gold' });
  const count = () => { done.style.visibility = taken.length ? 'visible' : 'hidden'; done.lastChild.textContent = t('scan.done', { n: taken.length }); };
  const shutter = el('button', { type: 'button', class: 'shutter', 'aria-label': t('scan.take'), onclick: () => take(false) });
  const toggle = el('button', { type: 'button', class: 'button small', 'aria-pressed': 'true', onclick: () => { auto = !auto; toggle.setAttribute('aria-pressed', auto); } }, t('scan.auto'));

  const watch = () => {
    if (over) return;
    if (video.videoWidth && frame.clientWidth) {
      const now = corners(video, video.videoWidth, video.videoHeight), k = Math.max(frame.clientWidth / video.videoWidth, frame.clientHeight / video.videoHeight);
      const lx = (video.videoWidth * k - frame.clientWidth) / 2, ly = (video.videoHeight * k - frame.clientHeight) / 2;
      shape.setAttribute('points', now ? now.map(([x, y]) => `${(x * video.videoWidth * k - lx) / frame.clientWidth * 100},${(y * video.videoHeight * k - ly) / frame.clientHeight * 100}`).join(' ') : '');
      const moved = now && last ? Math.max(...now.map((p, i) => Math.hypot(p[0] - last[i][0], p[1] - last[i][1]))) : 1;
      still = moved < .018 ? still + 1 : 0; last = now;
      shape.style.setProperty('--sure', Math.min(1, still / 6));
      if (auto && !busy && still >= 6 && performance.now() > wait) take(true, now);
    }
    setTimeout(watch, 130);
  };
  const view = el('div', { class: 'scanner' }, el('header', {}, iconButton('close', t('close'), () => back('pages')), toggle), frame, stack, el('footer', {}, el('span', {}), shutter, done));
  count();
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1920 } } });
    video.srcObject = stream; await video.play().catch(() => {}); watch();
  } catch { say(t('scan.denied')); go('pages', true); }
  return { view, full: true, title: t('bring.scan'), close() { over = true; stream?.getTracks().forEach(x => x.stop()); closeWorker(); } };
}
