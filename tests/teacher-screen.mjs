// Regression tests for incremental reply block patching, Set reconciliation,
// direct field checks, and read-before-write scroll handling in web/js/screens/chat.js.
// Run: node tests/teacher-screen.mjs
import assert from 'node:assert/strict';

let domMutatedInTick = false;
let readAfterWriteCount = 0;
let createElementCount = 0;
let createTextNodeCount = 0;
let counting = false;

class TextNode {
  constructor(val) {
    this.nodeType = 3;
    this.nodeValue = String(val);
    this.parentNode = null;
  }
  get textContent() { return this.nodeValue; }
  set textContent(v) { this.nodeValue = String(v); if (counting) domMutatedInTick = true; }
  remove() {
    if (!this.parentNode) return;
    const i = this.parentNode.childNodes.indexOf(this);
    if (i >= 0) this.parentNode.childNodes.splice(i, 1);
    this.parentNode = null;
    if (counting) domMutatedInTick = true;
  }
}

class Element {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.attrs = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.style = { setProperty() {} };
    this.classList = { add() {}, remove() {}, toggle() {} };
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.width = 0;
    this.height = 0;
    this.listeners = new Map();
  }
  get className() { return this.attrs.get('class') || ''; }
  set className(v) { this.attrs.set('class', String(v)); if (counting) domMutatedInTick = true; }
  get isConnected() { return !!this.parentNode; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get children() { return this.childNodes.filter(c => c.nodeType === 1); }
  get textContent() { return this.childNodes.map(c => c.textContent).join(''); }
  set textContent(v) {
    const s = String(v);
    this.childNodes.forEach(c => { c.parentNode = null; });
    this.childNodes = s ? [new TextNode(s)] : [];
    if (this.childNodes[0]) this.childNodes[0].parentNode = this;
    if (counting) domMutatedInTick = true;
  }
  setAttribute(k, v) { this.attrs.set(k, String(v)); if (counting) domMutatedInTick = true; }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  removeAttribute(k) { this.attrs.delete(k); if (counting) domMutatedInTick = true; }
  addEventListener(k, fn) { (this.listeners.get(k) || this.listeners.set(k, []).get(k)).push(fn); }
  removeEventListener() {}
  getContext() {
    return { setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, bezierCurveTo() {}, closePath() {}, fill() {}, stroke() {}, save() {}, restore() {} };
  }
  _toNode(x) {
    if (x instanceof Element || x instanceof TextNode) {
      if (x.parentNode) x.remove();
      return x;
    }
    if (counting) createTextNodeCount++;
    return new TextNode(x);
  }
  append(...items) {
    for (const it of items) {
      const n = this._toNode(it);
      n.parentNode = this;
      this.childNodes.push(n);
    }
    if (counting) domMutatedInTick = true;
  }
  prepend(...items) {
    const nodes = items.map(it => this._toNode(it));
    for (const n of nodes) n.parentNode = this;
    this.childNodes.unshift(...nodes);
    if (counting) domMutatedInTick = true;
  }
  replaceChildren(...items) {
    this.childNodes.forEach(c => { c.parentNode = null; });
    this.childNodes = [];
    this.append(...items);
  }
  replaceChild(next, old) {
    const i = this.childNodes.indexOf(old);
    if (i < 0) throw new Error('old child not found');
    const n = this._toNode(next);
    old.parentNode = null;
    n.parentNode = this;
    this.childNodes[i] = n;
    if (counting) domMutatedInTick = true;
    return old;
  }
  after(...items) {
    if (!this.parentNode) return;
    const i = this.parentNode.childNodes.indexOf(this);
    const nodes = items.map(it => this._toNode(it));
    for (const n of nodes) n.parentNode = this.parentNode;
    this.parentNode.childNodes.splice(i + 1, 0, ...nodes);
    if (counting) domMutatedInTick = true;
  }
  before(...items) {
    if (!this.parentNode) return;
    const i = this.parentNode.childNodes.indexOf(this);
    const nodes = items.map(it => this._toNode(it));
    for (const n of nodes) n.parentNode = this.parentNode;
    this.parentNode.childNodes.splice(i, 0, ...nodes);
    if (counting) domMutatedInTick = true;
  }
  remove() {
    if (!this.parentNode) return;
    const i = this.parentNode.childNodes.indexOf(this);
    if (i >= 0) this.parentNode.childNodes.splice(i, 1);
    this.parentNode = null;
    if (counting) domMutatedInTick = true;
  }
  querySelector(sel) {
    const cls = sel.startsWith('.') ? sel.slice(1) : null;
    for (const c of this.childNodes) {
      if (c.nodeType !== 1) continue;
      if (cls && c.className.split(/\s+/).includes(cls)) return c;
      const found = c.querySelector(sel);
      if (found) return found;
    }
    return null;
  }
  get innerHTML() {
    return this.childNodes.map(c => (c.nodeType === 3 ? c.nodeValue : c.outerHTML)).join('');
  }
  get outerHTML() {
    const attrs = [...this.attrs.entries()].map(([k, v]) => ` ${k}="${v}"`).join('');
    const tag = this.tagName.toLowerCase();
    return `<${tag}${attrs}>${this.innerHTML}</${tag}>`;
  }
}

const docEl = {
  get scrollHeight() {
    if (counting && domMutatedInTick) readAfterWriteCount++;
    return 4000;
  },
  setAttribute() {},
  classList: { toggle() {} },
  dataset: { theme: 'light' },
};

globalThis.document = {
  documentElement: docEl,
  body: new Element('body'),
  hidden: false,
  createElement(tag) {
    if (counting) createElementCount++;
    return new Element(tag);
  },
  createElementNS(_ns, tag) {
    if (counting) createElementCount++;
    return new Element(tag);
  },
  createTextNode(s) {
    if (counting) createTextNodeCount++;
    return new TextNode(s);
  },
  addEventListener() {},
  querySelector() { return null; },
};
globalThis.window = globalThis;
globalThis.self = globalThis;
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#000' });
globalThis.devicePixelRatio = 1;
globalThis.innerHeight = 800;
globalThis.innerWidth = 390;
globalThis.scrollY = 3400;
let scrollCalls = 0;
globalThis.scrollTo = () => { scrollCalls++; };
globalThis.addEventListener = () => {};

const idbStore = new Map();
globalThis.indexedDB = {
  open() {
    const req = {};
    queueMicrotask(() => {
      const db = {
        objectStoreNames: { contains: () => true },
        createObjectStore() {},
        transaction() {
          const tx = {
            objectStore() {
              return {
                get(k) { const r = {}; queueMicrotask(() => { r.result = idbStore.get(k); r.onsuccess?.(); }); return r; },
                put(v, k) { idbStore.set(k, v); const r = {}; queueMicrotask(() => { r.onsuccess?.(); tx.oncomplete?.(); }); return r; },
                delete(k) { idbStore.delete(k); const r = {}; queueMicrotask(() => { r.onsuccess?.(); tx.oncomplete?.(); }); return r; },
                getAllKeys() { const r = {}; queueMicrotask(() => { r.result = [...idbStore.keys()]; r.onsuccess?.(); }); return r; },
              };
            },
          };
          return tx;
        },
      };
      req.result = db;
      req.onsuccess?.();
    });
    return req;
  },
};

let rafQueue = [];
let rafId = 1;
globalThis.requestAnimationFrame = fn => {
  const id = rafId++;
  rafQueue.push({ id, fn });
  return id;
};
globalThis.cancelAnimationFrame = id => {
  rafQueue = rafQueue.filter(x => x.id !== id);
};
const drainRaf = () => {
  const q = rafQueue;
  rafQueue = [];
  for (const item of q) item.fn();
};

let pendingFlush = null;
const origSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms) => {
  if (ms === 40) { pendingFlush = fn; return 1; }
  return origSetTimeout(fn, ms);
};
const flushTell = () => {
  teacher.tell();
  if (pendingFlush) {
    const f = pendingFlush;
    pendingFlush = null;
    f();
  }
};

globalThis.fetch = async () => ({ ok: true, json: async () => ({ icons: {} }), text: async () => '{}' });
const teacher = await import('../web/js/teacher.js');
await teacher.saveKey('AIza-test-key-0123456789abcdefghij');
if (pendingFlush) { const f = pendingFlush; pendingFlush = null; f(); }

const { default: screen, blocks } = await import('../web/js/screens/chat.js');

function countElements(el) {
  let n = 0;
  for (const c of el.childNodes) if (c.nodeType === 1) n += 1 + countElements(c);
  return n;
}

{ // 1. Incremental patching reuses finalized <p> nodes and never calls replaceChildren during streaming
  teacher.thread.length = 0;
  const reply = { who: 'teacher', text: '', used: [] };
  teacher.thread.push({ who: 'me', text: 'Tell me about rain' }, reply);
  const scr = await screen({ go: () => {} });
  const talked = scr.view.querySelector('.talked');
  const said = talked.childNodes[1].querySelector('.said');

  let replaceChildrenCalls = 0;
  const origReplace = said.replaceChildren.bind(said);
  said.replaceChildren = (...args) => { replaceChildrenCalls++; return origReplace(...args); };

  // Stream paragraph 1, blank line, list items, and paragraph 2
  reply.text = 'नमस्ते! **जलचक्र** बुझौं।';
  flushTell();
  const p0 = said.childNodes[0];
  assert.equal(p0.className, 'p');
  assert.equal(p0.getAttribute('lang'), 'ne');

  reply.text = 'नमस्ते! **जलचक्र** बुझौं।\n\n1. **Evaporation** happens first.';
  flushTell();
  assert.strictEqual(said.childNodes[0], p0, 'paragraph 1 <p> node must be reused after blank line');
  const ol0 = said.childNodes[1];
  assert.equal(ol0.tagName, 'OL');
  const li0 = ol0.childNodes[0];
  assert.equal(li0.tagName, 'LI');
  assert.equal(li0.className, 'li');
  assert.equal(li0.getAttribute('lang'), 'en');

  reply.text = 'नमस्ते! **जलचक्र** बुझौं।\n\n1. **Evaporation** happens first.\n2. **Condensation** forms clouds.\n- पानी पर्छ';
  flushTell();
  assert.strictEqual(said.childNodes[0], p0, 'paragraph 1 <p> node must remain untouched');
  assert.strictEqual(said.childNodes[1], ol0, 'ordered list <ol> node must be reused');
  assert.strictEqual(ol0.childNodes[0], li0, 'list item 1 <li> node must remain untouched');
  const li1 = ol0.childNodes[1];
  const ul0 = said.childNodes[2];
  assert.equal(ul0.tagName, 'UL');

  reply.text += ' र नदी बग्छ।';
  flushTell();
  assert.strictEqual(said.childNodes[0], p0);
  assert.strictEqual(said.childNodes[1], ol0);
  assert.strictEqual(ol0.childNodes[0], li0);
  assert.strictEqual(ol0.childNodes[1], li1);
  assert.strictEqual(said.childNodes[2], ul0);
  assert.equal(replaceChildrenCalls, 0, 'monotonic streaming must not call replaceChildren on .said');

  // Compare against one-shot blocks()
  const ref = document.createElement('div');
  ref.replaceChildren(...blocks(reply.text));
  assert.equal(said.innerHTML, ref.innerHTML);

  // Non-monotonic edit falls back cleanly to full rebuild
  reply.text = 'Edited **answer**\n\n- fresh item';
  flushTell();
  assert.equal(replaceChildrenCalls, 1, 'non-monotonic edit should fall back to replaceChildren');
  ref.replaceChildren(...blocks(reply.text));
  assert.equal(said.innerHTML, ref.innerHTML);

  // Monotonic streaming after non-monotonic edit resumes incremental patching
  const editedP0 = said.childNodes[0];
  reply.text += '\n- second item';
  flushTell();
  assert.strictEqual(said.childNodes[0], editedP0);
  assert.equal(replaceChildrenCalls, 1);
  ref.replaceChildren(...blocks(reply.text));
  assert.equal(said.innerHTML, ref.innerHTML);

  scr.close();
}

{ // 2. Equivalence across Nepali, English, bold, unclosed **, lists, line wraps, headings, CRLF
  const samples = [
    'सूर्यको तापले **पानी** बाफ बन्छ।\nयो अर्को लाइन हो।\n\n- पहिलो\n- दोस्रो **मुख्य** बुँदा\n• तेस्रो\n* चौथो',
    '1. First step\n2) Second **bold** step\n3. Third `code` step\n\n## Heading line\nNext line merges.\n\nFinal **unclosed bold',
    'Line A\r\n\r\n- item with *star* and ***triple***\r\n- another\r\n\r\nEnglish paragraph with नेपाली mix.',
    'Start\n- becoming a list item\nNext paragraph after list.',
  ];
  for (const chunkSize of [1, 3, 7, 19]) {
    for (const full of samples) {
      teacher.thread.length = 0;
      const reply = { who: 'teacher', text: '', used: [] };
      teacher.thread.push(reply);
      const scr = await screen({ go: () => {} });
      const said = scr.view.querySelector('.talked').childNodes[0].querySelector('.said');
      for (let i = chunkSize; i <= full.length + chunkSize; i += chunkSize) {
        reply.text = full.slice(0, i).trim();
        flushTell();
      }
      const ref = document.createElement('div');
      ref.replaceChildren(...blocks(full.trim()));
      assert.equal(said.innerHTML, ref.innerHTML, `mismatch for chunkSize=${chunkSize}`);
      scr.close();
    }
  }
}

{ // 3. Performance invariants: 120 messages, 150 ticks -> 0 includes, 0 key joins, <2x DOM amplification, 0 read-after-write
  teacher.thread.length = 0;
  for (let i = 0; i < 119; i++) {
    teacher.thread.push({ who: i % 2 ? 'teacher' : 'me', text: `Message ${i}: **नमस्ते** hello world` });
  }
  const reply = { who: 'teacher', text: '', used: [] };
  teacher.thread.push(reply);

  const finalReply = [
    'नमस्ते! आज हामी **जलचक्र (Water Cycle)** र नेपालका नदीहरूको बारेमा सरल भाषामा बुझौं।',
    '',
    'सूर्यको तापले समुद्र, नदी र तालको पानी तातेर **बाफ (vapour)** बन्छ। यो बाफ आकाशतिर उड्छ र चिसो भएपछि **बादल** बन्छ।',
    '',
    '1. **बाष्पीकरण (Evaporation):** पानी बाफ बन्ने प्रक्रिया।',
    '2. **सङ्घनन (Condensation):** बाफ चिसो भएर बादल बन्ने प्रक्रिया।',
    '3. **वर्षा (Precipitation):** बादलबाट पानी वा हिउँ खस्ने प्रक्रिया।',
    '4. **सङ्कलन (Collection):** वर्षाको पानी नदी र समुद्रमा फर्किने प्रक्रिया।',
    '',
    '- खेतीपातीको लागि **सिँचाइ** उपलब्ध हुन्छ।',
    '- **कोशी**, **गण्डकी**, र **कर्णाली** सधैँ बगिरहन्छन्।',
    '- पिउने पानीको स्रोत जोगिन्छ।',
    '',
    'In English, remember: **evaporation**, **condensation**, **precipitation**, and **collection**. Every drop of rain returns to the sea.',
  ].join('\n');

  const scr = await screen({ go: () => {} });
  drainRaf();

  let threadIncludes = 0;
  let keyJoins = 0;
  const origIncludes = Array.prototype.includes;
  const origJoin = Array.prototype.join;
  Array.prototype.includes = function (...a) {
    if (counting && this === teacher.thread) threadIncludes++;
    return origIncludes.apply(this, a);
  };
  Array.prototype.join = function (sep) {
    if (counting && sep === '\n' && this.length === 6) keyJoins++;
    return origJoin.call(this, sep);
  };

  createElementCount = 0;
  createTextNodeCount = 0;
  readAfterWriteCount = 0;
  counting = true;
  const TICKS = 150;
  for (let tick = 1; tick <= TICKS; tick++) {
    domMutatedInTick = false;
    reply.text = finalReply.slice(0, Math.round((finalReply.length * tick) / TICKS)).trim();
    flushTell();
    drainRaf();
  }
  counting = false;
  Array.prototype.includes = origIncludes;
  Array.prototype.join = origJoin;

  const talked = scr.view.querySelector('.talked');
  const said = talked.childNodes[119].querySelector('.said');
  const finalEls = countElements(said);
  assert.equal(threadIncludes, 0, 'zero Array.prototype.includes scans on thread during streaming');
  assert.equal(keyJoins, 0, 'zero 6-element key joins during streaming');
  assert.equal(readAfterWriteCount, 0, 'zero read-after-write scrollHeight reflows');
  assert(createElementCount < finalEls * 2, `element amplification too high: ${createElementCount} / ${finalEls}`);

  // Removal reconciliation (splice and clear)
  teacher.thread.pop();
  flushTell();
  assert.equal(talked.childNodes.length, 119);
  teacher.thread.length = 0;
  flushTell();
  assert.equal(talked.childNodes.length, 0);

  scr.close();
}

{ // 4. Scroll behavior: near bottom auto-scrolls & coalesces rAF, scrolled up pauses, new message scrolls
  teacher.thread.length = 0;
  const reply = { who: 'teacher', text: 'One', used: [] };
  teacher.thread.push(reply);
  globalThis.scrollY = 3400; // within 260px of 4000 - 800 = 3200
  const scr = await screen({ go: () => {} });
  drainRaf();
  scrollCalls = 0;

  // Multiple ticks before rAF drains -> coalesced to 1 scrollTo
  reply.text = 'One two';
  flushTell();
  reply.text = 'One two three';
  flushTell();
  drainRaf();
  assert.equal(scrollCalls, 1, 'multiple ticks in one frame should coalesce to a single scrollTo');

  // Scroll up far from bottom -> streaming pauses auto-scroll
  globalThis.scrollY = 100;
  reply.text = 'One two three four';
  flushTell();
  drainRaf();
  assert.equal(scrollCalls, 1, 'streaming must not scroll when user scrolled up');

  // New message added while scrolled up -> scrolls to bottom
  teacher.thread.push({ who: 'me', text: 'New question' });
  flushTell();
  drainRaf();
  assert.equal(scrollCalls, 2, 'adding a new message must scroll to bottom');

  scr.close();
}

{ // 5. Error node and post-stream tool buttons render in expected DOM order
  teacher.thread.length = 0;
  const reply = { who: 'teacher', text: 'Answer text', error: 'limit', used: [] };
  teacher.thread.push(reply);
  const scr = await screen({ go: () => {} });
  const msgNode = scr.view.querySelector('.talked').childNodes[0];
  const classes = msgNode.children.map(c => c.className);
  assert.deepEqual(classes, ['said', 'wrong', 'drawn', 'fine did', 'tools']);
  assert.equal(msgNode.querySelector('.tools').children.length, 3, 'listen, copy, keep buttons');
  scr.close();
}

globalThis.setTimeout = origSetTimeout;
{ // Chats: a new one keeps the one before it, an old one can be opened again, and one can be taken away
  teacher.thread.length = 0; await teacher.clear();
  const base = teacher.chats().length;
  teacher.thread.push({ who: 'me', text: 'First question' }, { who: 'teacher', text: 'First **answer**' });
  await teacher.fresh();
  assert.equal(teacher.thread.length, 0);
  await teacher.fresh();  // an empty chat is not kept
  teacher.thread.push({ who: 'me', text: 'Second question', spoken: true });
  let all = teacher.chats();
  assert.deepEqual(all.slice(0, 2).map(c => [c.title, c.last, c.spoken]), [['Second question', '', true], ['First question', 'First answer', false]]);
  assert.equal(all.length, base + 2);
  await teacher.openChat(all[1].id);
  assert.equal(teacher.thread[0].text, 'First question');
  all = teacher.chats();
  assert.deepEqual(all.slice(0, 2).map(c => c.title), ['First question', 'Second question']);
  assert.equal(new Set(all.map(c => c.id)).size, all.length);
  await teacher.clear();
  assert.equal(teacher.chats().length, base + 1);
  assert.equal(JSON.parse(idbStore.get('teacher/chats.json') ? new TextDecoder().decode(idbStore.get('teacher/chats.json')) : '[]').length, base + 1);
}

console.log('ok teacher-screen');
