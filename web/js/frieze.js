// The painted wall: five scenes from Kailari side by side between two triangle borders, seen through a window that
// pans from scene to scene. Used in getting started and on the front page.
import { el, calm } from './ui.js';
const base = new URL('../art/', import.meta.url);

export async function frieze({ eager = 1 } = {}) {
  const { scenes } = await (await fetch(new URL('frieze.json', base))).json();
  const strip = el('div', { class: 'strip' }, scenes.map((s, i) => el('img', { src: new URL(s.name + '.webp', base).href, width: s.w, height: s.h, alt: '', draggable: false, loading: i < eager ? 'eager' : 'lazy', decoding: 'async' })));
  const view = el('div', { class: 'frieze', 'aria-hidden': 'true' }, el('div', { class: 'border top' }), strip, el('div', { class: 'border' }));
  let at = 0;
  const place = () => {
    const h = strip.clientHeight || 1;
    let x = 0;
    for (let i = 0; i < at; i++) x += scenes[i].w * h / scenes[i].h;
    x += scenes[at].w * h / scenes[at].h * scenes[at].focus / 1000 - view.clientWidth / 2;
    const whole = scenes.reduce((a, s) => a + s.w * h / s.h, 0);
    view.style.setProperty('--x', -Math.max(0, Math.min(whole - view.clientWidth, x)) + 'px');
  };
  if (self.ResizeObserver) new ResizeObserver(() => { view.classList.add('still'); place(); requestAnimationFrame(() => requestAnimationFrame(() => view.classList.remove('still'))); }).observe(view);
  view.go = n => { at = Math.max(0, Math.min(scenes.length - 1, n)); place(); };
  /** Drifts slowly from one end to the other and back. */
  view.drift = (speed = 14) => {
    if (calm()) return view.go(0);
    view.classList.add('still');
    let x = 0, dir = 1, last = 0, seen = true;
    new IntersectionObserver(e => { seen = e[0].isIntersecting; if (seen) requestAnimationFrame(step); }).observe(view);
    const step = now => {
      const dt = Math.min(50, now - last) / 1000, most = strip.scrollWidth - view.clientWidth;
      last = now;
      x += dir * speed * dt;
      if (x >= most) dir = -1; else if (x <= 0) dir = 1;
      view.style.setProperty('--x', -x + 'px');
      if (seen) requestAnimationFrame(step);
    };
  };
  return view;
}
