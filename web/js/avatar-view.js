// Draws Habre on a canvas. The shapes come from core/js/avatar.js; the colours of the ground come from the theme.
import { makeAvatar } from '../engine/shared/avatar.js';
import { t, watch } from './state.js';
import { calm, el, icon, iconButton } from './ui.js';
const TONES = { rest: 'surface-2', 'rest-far': 'surface-1', listen: 'voice-tide', 'listen-far': 'voice', think: 'indigo-tide', 'think-far': 'indigo', speak: 'recognition-tide', 'speak-far': 'recognition', happy: 'translit-tide', 'happy-far': 'translit', mark: 'ink-secondary' };

/** mood() names the face, level() gives { mic, voice, bright }. It draws only while it can be seen and stops rAF when calm or paused. */
export function avatar(size, mood, level = () => ({ mic: 0, voice: 0, bright: .5 })) {
  const canvas = el('canvas', { class: 'avatar', 'aria-hidden': 'true', style: { width: size + 'px', height: size + 'px' } }), c = canvas.getContext('2d'), frame = makeAvatar();
  const motionQuery = matchMedia('(prefers-reduced-motion:reduce)');
  const listeners = new Set();
  let last = 0, shown = false, was = '', tones = {}, theme = '', raf = 0, paused = false, drawnStill = false, disposed = false;

  const isStill = () => paused || calm();
  const notify = () => listeners.forEach(fn => fn());
  const stop = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } };
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    stop();
    unwatch();
    motionQuery.removeEventListener?.('change', sync);
    observer?.disconnect();
    listeners.clear();
  };

  const paint = (now, still) => {
    const m = mood(), look = document.documentElement.dataset.theme;
    const dt = still || !last ? 0 : (now - last) / 1000;
    last = now; was = m; drawnStill = still;
    if (theme !== look) { theme = look; const s = getComputedStyle(document.documentElement); tones = Object.fromEntries(Object.entries(TONES).map(([k, v]) => [k, s.getPropertyValue('--cs-' + v).trim()])); }
    const px = Math.round((canvas.clientWidth || size) * Math.min(2, devicePixelRatio || 1));
    if (canvas.width !== px || canvas.height !== px) canvas.width = canvas.height = px;
    c.setTransform(px / 200, 0, 0, px / 200, 0, 0); c.clearRect(0, 0, 200, 200); c.lineCap = c.lineJoin = 'round';
    const l = level(), talks = m === 'speaking' || m === 'happy';
    for (const [fill, line, width, x, y, ...d] of frame(dt, { mood: m, loud: talks ? l.voice : l.mic, bright: l.bright, still })) {
      c.beginPath(); c.moveTo(x, y);
      for (let i = 0; i < d.length; i += 6) c.bezierCurveTo(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5]);
      if (fill) { c.fillStyle = tones[fill] || fill; c.fill(); }
      if (line) { c.strokeStyle = tones[line] || line; c.lineWidth = width; c.stroke(); }
    }
  };

  const schedule = () => { if (!raf && !disposed) raf = requestAnimationFrame(draw); };
  const draw = now => {
    raf = 0;
    if (!canvas.isConnected) { if (shown) { cleanup(); return; } schedule(); return; }
    shown = true;
    const still = isStill(), m = mood(), look = document.documentElement.dataset.theme;
    if (still) {
      if (!drawnStill || was !== m || theme !== look) paint(now, true);
      return;
    }
    if (drawnStill || !last || now - last >= 24) paint(now, false);
    schedule();
  };

  const sync = () => {
    if (disposed) return;
    if (isStill()) {
      stop();
      if (canvas.isConnected) paint(performance.now(), true);
      else drawnStill = false;
    } else {
      drawnStill = false;
      last = 0;
      schedule();
    }
    notify();
  };

  const unwatch = watch(sync);
  motionQuery.addEventListener?.('change', sync);
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(sync) : null;
  observer?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-motion'] });

  Object.defineProperty(canvas, 'paused', { get: () => paused });
  canvas.setPaused = on => { const next = !!on; if (paused === next) return; paused = next; sync(); };
  canvas.pause = () => canvas.setPaused(true);
  canvas.play = () => canvas.setPaused(false);
  canvas.toggle = () => canvas.setPaused(!paused);
  canvas.onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };

  schedule();
  return canvas;
}

/** Shared 44px quiet pause/play toggle for a persistent Habre avatar. */
export function avatarControl(face, { label = off => t(off ? 'avatar.play' : 'avatar.pause') } = {}) {
  const btn = iconButton('pause', label(false), () => { if (!calm()) face.toggle(); }, { class: 'icon-button avatar-pause', 'aria-pressed': 'false' });
  const sync = () => {
    const forced = calm(), off = forced || face.paused, text = label(off);
    btn.replaceChildren(icon(off ? 'play' : 'pause'));
    btn.setAttribute('aria-label', text);
    btn.title = text;
    btn.setAttribute('aria-pressed', String(off));
    btn.disabled = forced;
  };
  face.onChange(sync);
  btn.sync = sync;
  sync();
  return btn;
}

/** Wraps a persistent Habre avatar with its shared 44px pause/play control. */
export function avatarStage(face, opts) {
  return el('div', { class: 'avatar-box' }, face, avatarControl(face, opts));
}
