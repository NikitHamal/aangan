// Checks IndexedDB transaction batching, key caching, >32 MiB chunked round-trips, and cache recovery. Run: node tests/storage.cjs
const { chromium } = require('playwright'), { spawn } = require('child_process'), path = require('path'), assert = require('assert');
const port = 8850 + Math.floor(Math.random() * 400), at = `http://127.0.0.1:${port}/`;
const server = spawn(process.execPath, [path.join(__dirname, 'serve.cjs'), port], { stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const step = async (name, f) => { const t = Date.now(); await f(); console.log('ok', name, Date.now() - t + ' ms'); };

(async () => {
  for (let i = 0; i < 80; i++) try { await fetch(at); break; } catch { await wait(100); }
  const b = await chromium.launch(), c = await b.newContext({ serviceWorkers: 'block' }), p = await c.newPage();
  const problems = [];
  p.on('pageerror', e => problems.push(e.message));
  p.on('console', m => m.type() === 'error' && problems.push(m.text()));

  await p.addInitScript(() => {
    window.__txLog = [];
    window.__abortNextWrite = false;
    const orig = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function(stores, mode = 'readonly', ...rest) {
      window.__txLog.push({ stores: Array.isArray(stores) ? stores : [stores], mode });
      const t = orig.call(this, stores, mode, ...rest);
      if (mode === 'readwrite' && window.__abortNextWrite) {
        window.__abortNextWrite = false;
        queueMicrotask(() => { try { t.abort(); } catch {} });
      }
      return t;
    };
    window.__resetTx = () => { window.__txLog = []; };
    window.__getTx = () => ({
      total: window.__txLog.length,
      readonly: window.__txLog.filter(x => x.mode === 'readonly').length,
      readwrite: window.__txLog.filter(x => x.mode === 'readwrite').length,
    });
  });

  try {
    await p.goto(at + 'index.html');

    await step('seed pre-existing data (100 docs, teacher, 6-chunk eye tool)', async () => {
      await p.evaluate(async () => {
        const db = await new Promise((ok, no) => {
          const r = indexedDB.open('aangan', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('files');
          r.onsuccess = () => ok(r.result);
          r.onerror = () => no(r.error);
        });
        const enc = new TextEncoder(), PIECE = 1 << 25;
        const manifest = await (await fetch('/models/models.json')).json();
        const big = manifest.tools.find(t => t.id === 'eye');
        const webFiles = big.files.filter(f => f.for !== 'app');
        await new Promise((ok, no) => {
          const t = db.transaction('files', 'readwrite'), s = t.objectStore('files');
          for (let i = 0; i < 100; i++) {
            const id = `seed${String(i).padStart(3, '0')}`;
            const doc = { id, title: `Doc ${i}`, from: 'typed', at: 1700000000000 + i, page: 0, pages: [{ paras: [{ t: `Paragraph ${i}` }] }] };
            s.put(enc.encode(JSON.stringify(doc)), `doc/${id}/doc.json`);
          }
          s.put(new Uint8Array([1, 2, 3, 4]), 'doc/seed000/p0.jpg');
          s.put(enc.encode(JSON.stringify({ key: 'AIza-test-key-0000000000000000' })), 'teacher/key.json');
          s.put(enc.encode(JSON.stringify({ day: '2026-12-29', tokens: 100 })), 'teacher/used.json');
          s.put(enc.encode(JSON.stringify([{ who: 'me', text: 'Hello' }, { who: 'teacher', text: 'Hi!' }])), 'teacher/thread.json');
          s.put(enc.encode(JSON.stringify(manifest)), 'models.json');
          for (const f of webFiles) {
            const key = `tool/eye/${f.sha256.slice(0, 16)}/${f.name}`;
            if (f.name === 'det.f16.gguf') {
              for (let j = 0; j < 6; j++) s.put(new Uint8Array(1024).fill(j + 1), `${key}\n${j}`);
              s.put({ pieces: 6, size: 5 * PIECE + 1024 }, key);
            } else {
              s.put(new Uint8Array(512).fill(7), key);
            }
          }
          t.oncomplete = ok;
          t.onerror = t.onabort = () => no(t.error);
        });
        db.close();
      });
    });

    // Reload so all module caches start cold
    await p.reload();

    await step('cold startup (100 docs + teacher) uses <= 3 transactions and preserves pre-existing data', async () => {
      const r = await p.evaluate(async () => {
        const docs = await import('/js/docs.js'), teacher = await import('/js/teacher.js');
        window.__resetTx();
        const t0 = performance.now();
        await Promise.all([docs.load(), teacher.load()]);
        const ms = +(performance.now() - t0).toFixed(2), tx = window.__getTx();
        const list = docs.list();
        const pic = await docs.picture('seed000', 0);
        const picBytes = pic ? [...new Uint8Array(await pic.arrayBuffer())] : null;
        // Edit and re-save a pre-existing doc
        const d0 = docs.find('seed000');
        d0.title = 'Edited Doc 0';
        await docs.save(d0);
        await docs.load();
        const editedTitle = docs.find('seed000')?.title;
        return { ms, tx, count: list.length, firstId: list[0]?.id, lastId: list[99]?.id, ready: teacher.ready(), threadLen: teacher.thread.length, picBytes, editedTitle };
      });
      console.log('  startup:', JSON.stringify({ ms: r.ms, tx: r.tx }));
      assert(r.tx.total <= 3, `expected <= 3 startup transactions, got ${r.tx.total}`);
      assert.equal(r.count, 100);
      assert.equal(r.firstId, 'seed099');
      assert.equal(r.lastId, 'seed000');
      assert.equal(r.ready, true);
      assert.equal(r.threadLen, 2);
      assert.deepEqual(r.picBytes, [1, 2, 3, 4]);
      assert.equal(r.editedTitle, 'Edited Doc 0');
    });

    await step('docs.add and docs.remove for a 20-page scan each use 1 readwrite transaction', async () => {
      const r = await p.evaluate(async () => {
        const docs = await import('/js/docs.js'), { kept } = await import('/js/net.js');
        const pictures = Array.from({ length: 20 }, (_, i) => new Blob([new Uint8Array(2048).fill(i + 10)], { type: 'image/jpeg' }));
        const pdf = new Blob([new Uint8Array(4096).fill(42)], { type: 'application/pdf' });
        const pages = Array.from({ length: 20 }, (_, i) => ({ paras: [{ t: `Page ${i + 1}` }], picture: true }));

        window.__resetTx();
        let t0 = performance.now();
        const doc = await docs.add({ title: '20-page scan', from: 'scan', pages, pictures, file: pdf });
        const addMs = +(performance.now() - t0).toFixed(2), addTx = window.__getTx();

        // Verify stored picture and pdf bytes
        const p19 = new Uint8Array(await (await docs.picture(doc.id, 19)).arrayBuffer());
        const pdfOut = new Uint8Array(await docs.file(doc.id));
        const storedOk = p19.length === 2048 && p19[0] === 29 && p19[2047] === 29 && pdfOut.length === 4096 && pdfOut[0] === 42;

        window.__resetTx();
        t0 = performance.now();
        await docs.remove(doc.id);
        const remMs = +(performance.now() - t0).toFixed(2), remTx = window.__getTx();

        const namesLeft = (await kept.names()).filter(n => n.startsWith(`doc/${doc.id}/`)).length;
        const db = await new Promise((ok, no) => { const q = indexedDB.open('aangan', 1); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
        const rawLeft = await new Promise((ok, no) => {
          const t = db.transaction('files', 'readonly'), q = t.objectStore('files').getAllKeys();
          t.oncomplete = () => ok(q.result.filter(n => n.startsWith(`doc/${doc.id}/`)).length);
          t.onerror = () => no(t.error);
        });
        db.close();
        return { addMs, addTx, storedOk, remMs, remTx, namesLeft, rawLeft, stillInList: !!docs.find(doc.id) };
      });
      console.log('  docs.add:', JSON.stringify({ ms: r.addMs, tx: r.addTx }), 'docs.remove:', JSON.stringify({ ms: r.remMs, tx: r.remTx }));
      assert.equal(r.addTx.total, 1, `expected 1 transaction for docs.add, got ${r.addTx.total}`);
      assert.equal(r.addTx.readwrite, 1);
      assert.equal(r.storedOk, true);
      assert.equal(r.remTx.total, 1, `expected 1 transaction for docs.remove, got ${r.remTx.total}`);
      assert.equal(r.remTx.readwrite, 1);
      assert.equal(r.namesLeft, 0);
      assert.equal(r.rawLeft, 0);
      assert.equal(r.stillInList, false);
    });

    await step('tools.open uses <= 2 transactions, 100 tools.has calls use 0, and tools.remove uses 1', async () => {
      const r = await p.evaluate(async () => {
        window.Worker = class FakeWorker {
          constructor() { this.onmessage = null; this.onerror = null; }
          postMessage(msg) {
            if (msg.open) window.__openedFiles = Object.fromEntries(Object.entries(msg.open).map(([k, v]) => [k, v.byteLength]));
            setTimeout(() => this.onmessage?.({ data: { id: msg.id, result: 'ok' } }), 0);
          }
          terminate() {}
        };
        const tools = await import('/js/tools.js');
        await tools.list();
        const runtime = await caches.open(globalThis.TOOL_RUNTIME_CACHE);  // the code that the tool runs on
        for (const f of globalThis.TOOL_RUNTIMES.eye) await runtime.put(new URL('/' + f, location.href).href, new Response(''));
        window.__resetTx();
        let t0 = performance.now();
        await tools.warm('eye'); // opens its files
        const openMs = +(performance.now() - t0).toFixed(2), openTx = window.__getTx();
        tools.close('eye');

        await tools.has('eye');
        window.__resetTx();
        t0 = performance.now();
        let allTrue = true;
        for (let i = 0; i < 100; i++) if (!await tools.has('eye')) allTrue = false;
        const hasMs = +(performance.now() - t0).toFixed(2), hasTx = window.__getTx();

        window.__resetTx();
        t0 = performance.now();
        await tools.remove('eye');
        const remMs = +(performance.now() - t0).toFixed(2), remTx = window.__getTx();
        const hasAfterRemove = await tools.has('eye');

        const db = await new Promise((ok, no) => { const q = indexedDB.open('aangan', 1); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
        const rawLeft = await new Promise((ok, no) => {
          const t = db.transaction('files', 'readonly'), q = t.objectStore('files').getAllKeys();
          t.oncomplete = () => ok(q.result.filter(n => n.startsWith('tool/eye/')).length);
          t.onerror = () => no(t.error);
        });
        db.close();
        return { openMs, openTx, openedFiles: window.__openedFiles, hasMs, hasTx, allTrue, remMs, remTx, hasAfterRemove, rawLeft };
      });
      console.log('  tools.open:', JSON.stringify({ ms: r.openMs, tx: r.openTx }), 'tools.has x100:', JSON.stringify({ ms: r.hasMs, tx: r.hasTx }));
      assert(r.openTx.total <= 2, `expected <= 2 transactions for tools.open, got ${r.openTx.total}`);
      assert.equal(r.openedFiles['det.f16.gguf'], 5 * (1 << 25) + 1024);
      assert.equal(r.openedFiles['glyph-core.q8_0.gguf'], 512);
      assert.equal(r.hasTx.total, 0, `expected 0 extra transactions for 100 tools.has calls, got ${r.hasTx.total}`);
      assert.equal(r.allTrue, true);
      assert.equal(r.remTx.total, 1, `expected 1 transaction for tools.remove, got ${r.remTx.total}`);
      assert.equal(r.hasAfterRemove, false);
      assert.equal(r.rawLeft, 0);
    });

    await step('chunked file > 32 MiB round-trips identically through put, get, and removePrefix', async () => {
      const r = await p.evaluate(async () => {
        const { kept } = await import('/js/net.js');
        const PIECE = 1 << 25, len = PIECE + 131072 + 77;
        const src = new Uint8Array(len);
        // Fill deterministic pattern across chunk boundary
        for (let i = 0; i < 4096; i++) src[i] = (i * 13 + 7) & 255;
        for (let i = PIECE - 4096; i < PIECE + 4096; i++) src[i] = (i * 29 + 3) & 255;
        for (let i = len - 4096; i < len; i++) src[i] = (i * 17 + 11) & 255;

        window.__resetTx();
        await kept.put('big/model.bin', src);
        const putTx = window.__getTx();

        const names = await kept.names();
        const hasPrimary = names.includes('big/model.bin');
        const hasChunkInNames = names.some(n => n.includes('\n'));

        window.__resetTx();
        const gotBuf = await kept.get('big/model.bin');
        const getTx = window.__getTx();
        const got = new Uint8Array(gotBuf);
        let match = got.byteLength === src.byteLength;
        if (match) for (let i = 0; i < src.length; i++) if (got[i] !== src[i]) { match = false; break; }

        window.__resetTx();
        await kept.removePrefix('big/');
        const remTx = window.__getTx();
        const afterGet = await kept.get('big/model.bin');
        const afterNames = (await kept.names()).filter(n => n.startsWith('big/')).length;

        const db = await new Promise((ok, no) => { const q = indexedDB.open('aangan', 1); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
        const rawLeft = await new Promise((ok, no) => {
          const t = db.transaction('files', 'readonly'), q = t.objectStore('files').getAllKeys();
          t.oncomplete = () => ok(q.result.filter(n => n.startsWith('big/')).length);
          t.onerror = () => no(t.error);
        });
        db.close();
        return { putTx, hasPrimary, hasChunkInNames, getTx, match, remTx, afterGet, afterNames, rawLeft };
      });
      assert.equal(r.putTx.total, 1, `expected 1 tx for chunked put, got ${r.putTx.total}`);
      assert.equal(r.hasPrimary, true);
      assert.equal(r.hasChunkInNames, false);
      assert.equal(r.getTx.total, 1, `expected 1 tx for chunked get, got ${r.getTx.total}`);
      assert.equal(r.match, true, 'chunked file bytes must match identically');
      assert.equal(r.remTx.total, 1, `expected 1 tx for removePrefix, got ${r.remTx.total}`);
      assert.equal(r.afterGet, null);
      assert.equal(r.afterNames, 0);
      assert.equal(r.rawLeft, 0);
    });

    await step('key cache clears on transaction abort and recovers cleanly', async () => {
      const r = await p.evaluate(async () => {
        const { kept } = await import('/js/net.js');
        await kept.names(); // ensure cache is warm
        window.__abortNextWrite = true;
        let failed = false;
        try { await kept.put('abort/item', 'should-fail'); } catch { failed = true; }
        window.__resetTx();
        const names = await kept.names();
        const reloadTx = window.__getTx();
        window.__resetTx();
        await kept.names();
        const cachedTx = window.__getTx();
        return { failed, reloadTx, cachedTx, hasAborted: names.includes('abort/item') };
      });
      assert.equal(r.failed, true, 'aborted transaction must reject');
      assert.equal(r.reloadTx.total, 1, 'next names() after abort must reload from IndexedDB');
      assert.equal(r.cachedTx.total, 0, 'subsequent names() must be cached again');
      assert.equal(r.hasAborted, false);
    });
  } finally {
    await b.close();
    server.kill();
  }
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
})();
