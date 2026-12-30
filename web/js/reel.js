// The films. Nothing of one is fetched before it comes near the screen. It then plays without sound, and stops when it leaves.
import { retell, t } from './site.js';

export function films() {
  const saving = navigator.connection?.saveData, still = matchMedia('(prefers-reduced-motion: reduce)'), narrow = matchMedia('(max-width: 699px)');
  for (const box of document.querySelectorAll('[data-film]')) {
    const video = box.querySelector('video'); if (!video) continue;
    const go = box.querySelector('.reel-go'), loud = box.querySelector('.reel-sound'), name = box.dataset.film; let held = saving || still.matches, near = false;
    // The film of the front page has an upright cut for phones and two sizes for the rest; the short ones have one of 720p.
    const at = file => new URL('../film/' + file, import.meta.url).href, upright = () => 'tall' in box.dataset && narrow.matches;
    const cut = () => name + (!('tall' in box.dataset) ? '' : upright() ? '-tall' : box.clientWidth * Math.min(devicePixelRatio || 1, 2) > 1300 ? '-1080p' : '-720p') + '.mp4';
    const fetchIt = () => { if (!video.src) video.src = at(cut()); }, picture = () => { video.poster = at(name + (upright() ? '-tall' : '') + '.webp'); };
    new IntersectionObserver((r, o) => { if (r.some(x => x.isIntersecting)) { o.disconnect(); picture(); narrow.addEventListener('change', () => { picture(); if (video.src && 'tall' in box.dataset) { video.src = at(cut()); if (near && !held) play(); } }); } }, { rootMargin: '900px' }).observe(box);
    const play = () => { fetchIt(); video.play().catch(() => {}); };
    const label = () => { const on = !video.paused; box.classList.toggle('on', on); box.classList.toggle('loud', !video.muted); go.setAttribute('aria-label', t(on ? 'film.stop' : 'film.play')); loud?.setAttribute('aria-label', t(video.muted ? 'film.loud' : 'film.hush')); };  // a film without sound has no key for it
    video.muted = true; for (const e of ['play', 'pause', 'volumechange']) video.addEventListener(e, label);
    go.onclick = () => { held = !video.paused; if (held) video.pause(); else play(); };
    video.onclick = () => go.click();
    if (loud) loud.onclick = () => { video.muted = !video.muted; if (video.paused) { held = false; play(); } };
    new IntersectionObserver(r => { near = r.at(-1).isIntersecting; if (!near) video.pause(); else if (!held) play(); }, { threshold: .35 }).observe(box);
    document.addEventListener('visibilitychange', () => { if (document.hidden) video.pause(); else if (near && !held) play(); });
    retell.push(label);
  }
}
