// Pre-save review sheet shared by the camera scanner and photo import:
// 4-corner crop, 90-degree clockwise rotate, page reorder, retake, and confirmed delete.
import { bound, corners, decodeBlob, flatten, fullQuad, jpeg, rotateCanvas, rotateQuad } from './scan.js';
import { button, el, icon, iconButton, sheet } from './ui.js';
import { t } from './state.js';

const MOST = 1700;
const NS = 'http://www.w3.org/2000/svg';

/** Prepares a pending page with a memory-bounded pre-flatten frame (<=1700px), detected quad, and initial flattened JPEG. */
export async function makeItem(source, sw, sh) {
  const pre = bound(source, sw, sh, MOST);
  const detected = corners(pre, pre.width, pre.height);
  const quad = detected || fullQuad();
  const flat = flatten(pre, pre.width, pre.height, detected, MOST);
  const rawBlob = await jpeg(pre, .86);
  const picture = await jpeg(flat);
  return {
    rawBlob, rawW: pre.width, rawH: pre.height,
    quad, turns: 0, dirty: false,
    picture, w: flat.width, h: flat.height,
    thumbUrl: URL.createObjectURL(picture),
  };
}

/** Re-flattens a pending page from its bounded pre-flatten frame using its current rotation and 4-corner quad. */
export async function reflattenItem(item) {
  if (!item.dirty) return item;
  const img = await decodeBlob(item.rawBlob);
  try {
    const sw = img.width || img.naturalWidth, sh = img.height || img.naturalHeight;
    const oriented = item.turns ? rotateCanvas(img, sw, sh, item.turns) : img;
    const ow = oriented.width || oriented.naturalWidth, oh = oriented.height || oriented.naturalHeight;
    const flat = flatten(oriented, ow, oh, item.quad, MOST);
    const picture = await jpeg(flat);
    if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
    item.picture = picture;
    item.w = flat.width;
    item.h = flat.height;
    item.thumbUrl = URL.createObjectURL(picture);
    item.dirty = false;
  } finally { img.close?.(); }
  return item;
}

/** Releases temporary ObjectURLs held by a pending page. */
export function releaseItem(item) {
  if (item?.thumbUrl) { URL.revokeObjectURL(item.thumbUrl); item.thumbUrl = ''; }
}

/**
 * Opens the pre-save review sheet for a list of pending pages.
 * mode: 'scan' (editing within scanner) | 'import' (confirming photo import before saving).
 * Resolves to true when the user confirms with Done, or false when dismissed/cancelled.
 */
export function reviewSheet({ items, index = 0, mode = 'scan', onChange = () => {}, onRetake }) {
  let at = Math.max(0, Math.min(items.length - 1, index));
  let confirmed = false, askingDelete = false, previewUrl = '', busy = false;

  const title = el('span', {});
  const previewImg = el('img', { alt: '', draggable: false });
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  const poly = document.createElementNS(NS, 'polygon');
  svg.append(poly);

  const stage = el('div', { class: 'review-stage' }, previewImg, svg);
  const handles = [0, 1, 2, 3].map(i => {
    const h = el('button', {
      type: 'button',
      class: 'review-handle',
      'aria-label': t('scan.corner', { n: i + 1 }),
      onkeydown: e => {
        const step = e.shiftKey ? .05 : .015;
        const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (!delta || !items[at]) return;
        e.preventDefault();
        const q = items[at].quad;
        q[i] = [Math.max(0, Math.min(1, q[i][0] + delta[0])), Math.max(0, Math.min(1, q[i][1] + delta[1]))];
        items[at].dirty = true;
        drawQuad();
      },
    }, el('i', {}));
    const moveTo = e => {
      const r = stage.getBoundingClientRect();
      if (!r.width || !r.height || !items[at]) return;
      const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      items[at].quad[i] = [x, y];
      items[at].dirty = true;
      drawQuad();
    };
    h.addEventListener('pointerdown', e => {
      e.preventDefault();
      h.setPointerCapture?.(e.pointerId);
      moveTo(e);
    });
    h.addEventListener('pointermove', e => {
      if (e.buttons || e.pointerType === 'touch') moveTo(e);
    });
    stage.append(h);
    return h;
  });

  const drawQuad = () => {
    const item = items[at];
    if (!item) return;
    poly.setAttribute('points', item.quad.map(([x, y]) => `${x * 100},${y * 100}`).join(' '));
    handles.forEach((h, i) => {
      h.style.left = item.quad[i][0] * 100 + '%';
      h.style.top = item.quad[i][1] * 100 + '%';
    });
  };

  let renderSeq = 0;
  const renderPreview = async () => {
    const item = items[at];
    if (!item) return;
    const seq = ++renderSeq;
    const ow = item.turns % 2 ? item.rawH : item.rawW;
    const oh = item.turns % 2 ? item.rawW : item.rawH;
    stage.style.setProperty('--w', ow);
    stage.style.setProperty('--h', oh);
    drawQuad();
    if (!item.turns) {
      const nextUrl = URL.createObjectURL(item.rawBlob);
      if (seq !== renderSeq) { URL.revokeObjectURL(nextUrl); return; }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = nextUrl;
      previewImg.src = previewUrl;
      return;
    }
    const img = await decodeBlob(item.rawBlob);
    let blob;
    try {
      const sw = img.width || img.naturalWidth, sh = img.height || img.naturalHeight;
      blob = await jpeg(rotateCanvas(img, sw, sh, item.turns), .86);
    } finally { img.close?.(); }
    if (seq !== renderSeq) return;
    const nextUrl = URL.createObjectURL(blob);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = nextUrl;
    previewImg.src = previewUrl;
  };

  const count = el('span', { class: 'count', 'aria-live': 'polite' });
  const prevBtn = iconButton('back', t('page.before'), async () => {
    if (at <= 0 || busy) return;
    await commitCurrent();
    at--; askingDelete = false; sync();
  });
  const nextBtn = iconButton('next', t('page.after'), async () => {
    if (at >= items.length - 1 || busy) return;
    await commitCurrent();
    at++; askingDelete = false; sync();
  });
  const nav = el('div', { class: 'review-nav' }, prevBtn, count, nextBtn);

  const earlierBtn = button(t('scan.earlier'), () => {
    if (at <= 0 || busy) return;
    [items[at - 1], items[at]] = [items[at], items[at - 1]];
    at--; askingDelete = false;
    onChange(); sync();
  }, { icon: 'back' });
  const laterBtn = button(t('scan.later'), () => {
    if (at >= items.length - 1 || busy) return;
    [items[at], items[at + 1]] = [items[at + 1], items[at]];
    at++; askingDelete = false;
    onChange(); sync();
  }, { icon: 'next' });
  const rotateBtn = button(t('scan.rotate'), () => {
    if (!items[at] || busy) return;
    items[at].turns = (items[at].turns + 1) % 4;
    items[at].quad = rotateQuad(items[at].quad, 1);
    items[at].dirty = true;
    askingDelete = false;
    renderPreview();
  }, { icon: 'again' });
  const retakeBtn = onRetake ? button(t('scan.retake'), async () => {
    if (busy) return;
    askingDelete = false;
    if (mode === 'scan') {
      await commitCurrent();
      box.close();
      onRetake(at);
    } else {
      busy = true;
      try {
        const replaced = await onRetake(at);
        if (replaced) {
          releaseItem(items[at]);
          items[at] = replaced;
          onChange(); sync();
        }
      } finally { busy = false; }
    }
  }, { icon: 'camera' }) : null;
  const deleteBtn = button(t('delete'), () => {
    if (busy) return;
    askingDelete = true;
    syncConfirm();
  }, { icon: 'trash', kind: 'quiet' });

  const confirmText = el('p', { class: 'lead' });
  const confirmYes = button(t('delete'), () => {
    if (busy) return;
    const removed = items.splice(at, 1)[0];
    releaseItem(removed);
    askingDelete = false;
    onChange();
    if (!items.length) { box.close(); return; }
    at = Math.min(at, items.length - 1);
    sync();
  }, { kind: 'danger' });
  const confirmNo = button(t('cancel'), () => { askingDelete = false; syncConfirm(); });
  const confirmBar = el('div', { class: 'review-confirm' }, confirmText, el('div', { class: 'actions' }, confirmYes, confirmNo));

  const doneBtn = button(mode === 'import' ? t('scan.done', { n: items.length }) : t('done'), async () => {
    if (busy) return;
    busy = true; doneBtn.disabled = true;
    try {
      for (const item of items) await reflattenItem(item);
      onChange();
      confirmed = true;
      box.close();
    } finally { busy = false; doneBtn.disabled = false; }
  }, { kind: 'gold' });

  const commitCurrent = async () => {
    if (!items[at]?.dirty) return;
    busy = true;
    try { await reflattenItem(items[at]); onChange(); } finally { busy = false; }
  };

  const syncConfirm = () => {
    confirmText.textContent = t('scan.delete.ask', { n: at + 1 });
    confirmBar.hidden = !askingDelete;
  };

  const sync = () => {
    const many = items.length > 1;
    nav.hidden = !many;
    title.textContent = t('scan.review.page', { n: at + 1 });
    count.textContent = t('page.of', { n: at + 1, total: items.length });
    prevBtn.disabled = at <= 0;
    nextBtn.disabled = at >= items.length - 1;
    earlierBtn.hidden = !many; laterBtn.hidden = !many;
    earlierBtn.disabled = at <= 0;
    laterBtn.disabled = at >= items.length - 1;
    if (mode === 'import') doneBtn.lastChild.textContent = t('scan.done', { n: items.length });
    syncConfirm();
    renderPreview();
  };

  const controls = el('div', { class: 'review-controls' }, rotateBtn, earlierBtn, laterBtn, retakeBtn, deleteBtn);
  const body = el('div', { class: 'review-body' }, nav, el('div', { class: 'review-canvas' }, stage), controls, confirmBar, el('div', { class: 'review-foot' }, doneBtn));
  const box = sheet(t('scan.review'), body);
  box.classList.add('review-sheet');
  box.querySelector('header h2').replaceChildren(title);
  sync();

  return box.done.then(async () => {
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = ''; }
    if (mode === 'scan' && !confirmed && items[at]?.dirty) {
      await reflattenItem(items[at]);
      onChange();
    }
    return confirmed;
  });
}
