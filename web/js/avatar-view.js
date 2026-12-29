// Draws Habre on a canvas. The shapes come from core/js/avatar.js; the colours of the ground come from the theme.
import { makeAvatar } from '../engine/shared/avatar.js';
import { calm, el } from './ui.js';
const TONES = { rest: 'surface-2', 'rest-far': 'surface-1', listen: 'voice-tide', 'listen-far': 'voice', think: 'indigo-tide', 'think-far': 'indigo', speak: 'recognition-tide', 'speak-far': 'recognition', happy: 'translit-tide', 'happy-far': 'translit', mark: 'ink-secondary' };

/** mood() names the face, level() gives { mic, voice, bright }. It draws only while it can be seen. */
export function avatar(size, mood, level = () => ({ mic: 0, voice: 0, bright: .5 })) {
  const canvas = el('canvas', { class: 'avatar', 'aria-hidden': 'true', style: { width: size + 'px', height: size + 'px' } }), c = canvas.getContext('2d'), frame = makeAvatar();
  let last = 0, shown = false, was = '', tones = {}, theme = '';
  const draw = now => {
    if (!canvas.isConnected) { if (shown) return; requestAnimationFrame(draw); return; }  // taken away: stop
    shown = true; requestAnimationFrame(draw);
    const m = mood(), still = calm(), look = document.documentElement.dataset.theme;
    if (now - last < 24 || (still && was === m && theme === look)) return;
    const dt = (now - last) / 1000; last = now; was = m;
    if (theme !== look) { theme = look; const s = getComputedStyle(document.documentElement); tones = Object.fromEntries(Object.entries(TONES).map(([k, v]) => [k, s.getPropertyValue('--cs-' + v).trim()])); }
    const px = Math.round((canvas.clientWidth || size) * Math.min(2, devicePixelRatio || 1));
    if (canvas.width !== px) canvas.width = canvas.height = px;
    c.setTransform(px / 200, 0, 0, px / 200, 0, 0); c.clearRect(0, 0, 200, 200); c.lineCap = c.lineJoin = 'round';
    const l = level(), talks = m === 'speaking' || m === 'happy';
    for (const [fill, line, width, x, y, ...d] of frame(dt, { mood: m, loud: talks ? l.voice : l.mic, bright: l.bright, still })) {
      c.beginPath(); c.moveTo(x, y);
      for (let i = 0; i < d.length; i += 6) c.bezierCurveTo(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5]);
      if (fill) { c.fillStyle = tones[fill] || fill; c.fill(); }
      if (line) { c.strokeStyle = tones[line] || line; c.lineWidth = width; c.stroke(); }
    }
  };
  requestAnimationFrame(draw);
  return canvas;
}
