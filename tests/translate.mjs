// Unit tests and benchmark for bounded parallel online translation on web: node tests/translate.mjs
import assert from 'node:assert/strict';
import http from 'node:http';

// Minimal browser globals so web/js/translate.js can be imported directly in Node.
globalThis.location = { href: 'http://127.0.0.1/' };
globalThis.matchMedia = () => ({ matches: false });
globalThis.localStorage = { getItem: () => null, setItem: () => {} };

const { state } = await import('../web/js/state.js');
const { translate } = await import('../web/js/translate.js');
state.online = true;

function startMockServer(handler) {
  let connections = 0, requests = 0, inFlight = 0, maxInFlight = 0;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const q = u.searchParams.get('q') || '';
    const seq = requests++;
    inFlight++;
    if (inFlight > maxInFlight) maxInFlight = inFlight;
    const { status = 200, body = '', delay = 0 } = handler(seq, q);
    const finish = () => {
      inFlight--;
      res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'keep-alive' });
      res.end(body);
    };
    if (delay > 0) setTimeout(finish, delay);
    else finish();
  });
  server.on('connection', () => { connections++; });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}/get`,
        stats: () => ({ connections, requests, maxInFlight }),
        close: () => new Promise(r => server.close(r)),
      });
    });
  });
}

const okJson = text => JSON.stringify({ responseStatus: 200, responseData: { translatedText: text } });

// 1. Out-of-order responses produce identical ordered text and monotonic onPart updates.
{
  const delays = new Map([
    ['पहिलो वाक्य हो।', 180],
    ['दोस्रो वाक्य हो।', 120],
    ['तेस्रो वाक्य हो।', 60],
    ['चौथो वाक्य हो।', 10],
  ]);
  const answers = new Map([
    ['पहिलो वाक्य हो।', 'First sentence.'],
    ['दोस्रो वाक्य हो।', 'Second sentence.'],
    ['तेस्रो वाक्य हो।', 'Third sentence.'],
    ['चौथो वाक्य हो।', 'Fourth sentence.'],
  ]);
  const srv = await startMockServer((_, q) => ({ status: 200, body: okJson(answers.get(q) || q), delay: delays.get(q) ?? 20 }));
  globalThis.AANGAN_TRANSLATE = srv.url;
  const parts = [];
  const res = await translate('१. पहिलो वाक्य हो। २. दोस्रो वाक्य हो। ३. तेस्रो वाक्य हो। ४. चौथो वाक्य हो।', 'ne', p => parts.push(p));
  await srv.close();

  assert.equal(res.by, 'net');
  assert.equal(res.text, '1. First sentence. 2. Second sentence. 3. Third sentence. 4. Fourth sentence.');
  assert(parts.length >= 1, 'should emit onPart updates');
  assert.equal(parts[parts.length - 1], res.text);
  for (let i = 1; i < parts.length; i++) {
    assert(parts[i].startsWith(parts[i - 1]) && parts[i].length > parts[i - 1].length, `non-monotonic: ${parts[i - 1]} -> ${parts[i]}`);
  }
  assert(parts[0].startsWith('1. First sentence.'), `first emitted part must start with sentence 1, got ${parts[0]}`);
  console.log('ok web out-of-order & monotonic onPart');
}

// 2. Simulated HTTP 429 stops queued chunks and throws Error('limit').
{
  const srv = await startMockServer((seq, q) =>
    seq === 0
      ? { status: 429, body: JSON.stringify({ responseStatus: 429 }), delay: 10 }
      : { status: 200, body: okJson('T:' + q), delay: 80 }
  );
  globalThis.AANGAN_TRANSLATE = srv.url;
  const para = Array.from({ length: 12 }, (_, i) => `वाक्य नम्बर ${i + 1} यहाँ छ।`).join(' ');
  let err = null;
  try { await translate(para, 'ne'); } catch (e) { err = e; }
  await new Promise(r => setTimeout(r, 120));
  const st = srv.stats();
  await srv.close();

  assert.equal(err?.message, 'limit', `expected limit error, got ${err}`);
  assert(st.requests <= 4, `expected queued chunks to stop on 429, got ${st.requests}`);
  console.log('ok web HTTP 429 aborts queued chunks');
}

// 3. Mid-paragraph cancellation via AbortController prevents queued chunks from reaching server.
{
  const srv = await startMockServer((_, q) => ({ status: 200, body: okJson('T:' + q), delay: 120 }));
  globalThis.AANGAN_TRANSLATE = srv.url;
  const para = Array.from({ length: 12 }, (_, i) => `रद्द गर्ने वाक्य ${i + 1} हो।`).join(' ');
  const ac = new AbortController();
  const p = translate(para, 'ne', () => {}, ac.signal).catch(e => e);
  await new Promise(r => setTimeout(r, 25));
  ac.abort();
  const err = await p;
  await new Promise(r => setTimeout(r, 200));
  const st = srv.stats();
  await srv.close();

  assert.equal(err?.name, 'AbortError', `expected AbortError, got ${err}`);
  assert(st.requests <= 4, `expected queued chunks to stop on cancel, got ${st.requests}`);
  console.log('ok web mid-paragraph cancel aborts queued chunks');
}

// 4. Before-and-after benchmark on a 12-sentence paragraph (including multi-chunk Nepali > 480 bytes) @ 150ms delay.
{
  const longA = 'नेपालको हिमाल पहाड तराईमा पानी पर्छ'.repeat(7) + '।';
  const longB = 'विद्यार्थीहरूले किताब पढेर नयाँ कुरा सिक्छन्'.repeat(6) + '।';
  assert(new TextEncoder().encode(longA).length > 480);
  assert(new TextEncoder().encode(longB).length > 480);
  const sents = Array.from({ length: 10 }, (_, i) => `यो परीक्षण वाक्य नम्बर ${i + 1} हो।`);
  sents.splice(3, 0, longA);
  sents.splice(8, 0, longB);
  const para = sents.join(' ');

  const delay = 150;
  const srv = await startMockServer((_, q) => {
    assert(new TextEncoder().encode(q).length <= 480, `chunk exceeded 480 bytes`);
    return { status: 200, body: okJson(`EN[${q}]`), delay };
  });
  globalThis.AANGAN_TRANSLATE = srv.url;
  const t0 = performance.now();
  const res = await translate(para, 'ne');
  const parallelMs = Math.round(performance.now() - t0);
  const st = srv.stats();
  await srv.close();

  const baselineMs = st.requests * delay;
  console.log(`Web benchmark (12 sentences, ${st.requests} chunks @ ${delay}ms): baseline_seq~${baselineMs}ms, patched=${parallelMs}ms, max_in_flight=${st.maxInFlight}, tcp_conns=${st.connections}`);
  assert(st.requests >= 14, `expected >=14 chunks, got ${st.requests}`);
  assert(st.maxInFlight <= 4, `concurrency exceeded 4: ${st.maxInFlight}`);
  assert(st.maxInFlight >= 2, `expected parallel execution, got ${st.maxInFlight}`);
  assert(parallelMs * 2 <= baselineMs, `expected >=50% speedup: patched=${parallelMs}ms vs baseline=${baselineMs}ms`);
  assert(res.text.length > 0);
}

console.log('ok translate');
