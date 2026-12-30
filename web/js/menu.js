// Our own menu on a right click, on Shift+F10, and on a long press. The browser's menu stays where it does more:
// in text boxes, on links, on selected text, and whenever Shift is held.
const makers = new WeakMap(), HOLD = 480;
let open = null, touch = false, hadText = false, swallow = 0;

/** Gives a part of the screen a menu. make(target, touch) returns the rows, or nothing for the browser's own menu.
 *  A row is { label, run } or { label, href } for a new tab, with icon (a node) and danger when it takes something away. */
export function menu(node, make) { makers.set(node, make); node.setAttribute('data-menu', ''); return node; }
export const copy = text => navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'));

export function closeMenu(back) { if (!open) return; const { box, from } = open; open = null; box.remove(); if (back && from?.isConnected) from.focus({ preventScroll: true }); }

function show(x, y, rows) {
  closeMenu();
  const from = document.activeElement, box = document.createElement('div');
  box.className = 'at-hand'; box.setAttribute('role', 'menu');
  for (const row of rows) {
    const b = document.createElement(row.href ? 'a' : 'button'), name = document.createElement('span');
    if (row.href) { b.href = row.href; b.target = '_blank'; b.rel = 'noopener'; } else b.type = 'button';
    b.setAttribute('role', 'menuitem'); b.tabIndex = -1; if (row.danger) b.className = 'danger';
    name.textContent = row.label; if (row.icon) b.append(row.icon); b.append(name);
    b.addEventListener('click', () => { closeMenu(true); row.run?.(); });
    box.append(b);
  }
  box.addEventListener('keydown', e => {
    const all = [...box.children], i = all.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); all[(to + all.length) % all.length].focus(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(true); }
    e.stopPropagation();
  });
  document.body.append(box);
  const w = box.offsetWidth, h = box.offsetHeight, edge = 8;
  box.style.left = Math.max(edge, x + w + edge > innerWidth ? x - w : x) + 'px';
  box.style.top = Math.max(edge, Math.min(y, innerHeight - h - edge)) + 'px';
  open = { box, from, at: performance.now() };
  box.firstChild.focus({ preventScroll: true });
}

function rowsAt(target, fallback) {
  if (target.closest('input,textarea,select,video,[contenteditable="true"]')) return null;
  for (let n = target; n && n !== document; n = n.parentElement) {
    if (makers.has(n)) return makers.get(n)(target, touch)?.filter(Boolean);
    if (n.matches('a[href],dialog')) return null;
  }
  return touch ? null : fallback?.()?.filter(Boolean);
}

/** Listens on the whole page. fallback() gives the rows where nothing else has a menu. */
export function listen(fallback) {
  let timer = 0, at = null;
  const stop = () => { clearTimeout(timer); timer = 0; };
  addEventListener('pointerdown', e => {
    if (open && !open.box.contains(e.target)) closeMenu();
    touch = e.pointerType === 'touch'; hadText = !!String(getSelection() || '').trim(); stop();
    if (!touch || !e.isPrimary || !e.target.closest?.('[data-menu]')) return;
    at = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => { const rows = rowsAt(e.target); if (rows?.length) { swallow = Date.now() + 1500; navigator.vibrate?.(8); show(at.x, at.y, rows); } }, HOLD);
  }, true);
  addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 10) stop(); }, true);
  for (const name of ['pointerup', 'pointercancel']) addEventListener(name, stop, true);
  addEventListener('keydown', () => { touch = false; hadText = false; }, true);
  // The click that ends a long press is not a tap
  addEventListener('click', e => { if (swallow > Date.now() && !open?.box.contains(e.target)) { e.preventDefault(); e.stopPropagation(); } swallow = 0; }, true);
  addEventListener('contextmenu', e => {
    if (open?.box.contains(e.target) || (touch && swallow > Date.now())) { e.preventDefault(); return; }
    if (e.shiftKey && e.button === 2 || hadText || e.defaultPrevented) return;
    const rows = rowsAt(e.target, fallback);
    if (!rows?.length) return;
    stop(); e.preventDefault(); if (touch) swallow = Date.now() + 1500;
    const r = e.target.getBoundingClientRect();
    e.clientX || e.clientY ? show(e.clientX, e.clientY, rows) : show(r.left + 12, r.bottom, rows);
  });
  addEventListener('scroll', e => { if (open && e.target !== open.box && performance.now() - open.at > 250) closeMenu(); },  // a scroll that was still running does not count
    { capture: true, passive: true });
  for (const name of ['resize', 'blur', 'hashchange']) addEventListener(name, () => closeMenu());
}
