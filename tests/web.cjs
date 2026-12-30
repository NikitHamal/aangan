// Uses the web app the way a student does, with the real models. Run: node tests/web.cjs   (needs Playwright with Chromium)
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const gemini = require('./gemini.cjs'), shots = process.env.SHOTS;
const root = path.join(__dirname, '..'), port = 8300 + Math.floor(Math.random() * 500), at = `http://127.0.0.1:${port}/`, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aangan-'));
const server = spawn(process.execPath, [path.join(__dirname, 'serve.cjs'), port], { stdio: 'ignore' }), problems = [], wait = ms => new Promise(r => setTimeout(r, ms));
const watch = (p, name) => { p.setDefaultTimeout(15000); p.on('pageerror', e => problems.push(name + ': ' + e.message)); p.on('console', m => m.type() === 'error' && !/ERR_INTERNET|Failed to fetch|status of 4(00|29)/.test(m.text()) && problems.push(name + ': ' + m.text())); };
const step = async (name, f) => { const t = Date.now(); await f(); console.log('ok', name, Date.now() - t + ' ms'); };
const SAID = 'पानी समुद्रमा पुग्छ ।';
const text = p => p.innerText('.text');
const ready = { ready: true, app: 'en' };
const open = async (b, name, state = ready, more = {}) => {
  const c = await b.newContext({ viewport: { width: 390, height: 780 }, serviceWorkers: 'block', ...more }), p = await c.newPage();
  watch(p, name);
  if (state) await p.addInitScript(s => { localStorage.aangan ??= s; }, JSON.stringify(state));
  await p.goto(at + 'app/');
  return p;
};

/** Writes a sentence in Sakhiya's voice as the microphone of another browser. */
async function spoken(p, wav) {
  fs.writeFileSync(wav, Buffer.from(await p.evaluate(async said => {
    const tools = await import('/js/tools.js'), { toWav } = await import('/js/sound.js');
    await tools.get('voice');
    const { wav, rate } = await tools.say(said, 'ne', .95), out = new Float32Array(rate * 7);
    out.set(wav, rate);
    return [...toWav(out, rate)];
  }, SAID)));
}
const tests = {
  async start(b) {
    await step('getting started fits 340x600 in Nepali and English', async () => {
      for (const app of ['ne', 'en']) {
        const q = await open(b, 'start-' + app, { ready: false, app }, { viewport: { width: 340, height: 600 } });
        await q.waitForSelector('.start footer .gold');
        await q.click('.start footer .gold');
        await q.waitForSelector('.stage[data-at="1"]');
        await wait(700);
        const step1 = await q.evaluate(() => {
          const st = document.querySelector('.stage'), s = st.getBoundingClientRect();
          const sp = document.querySelector('.spoken').getBoundingClientRect();
          const en = document.querySelector('.english').getBoundingClientRect();
          return {
            wide: document.documentElement.scrollWidth - innerWidth,
            topClip: Math.round(s.top - sp.top),
            bottomClip: Math.round(en.bottom - s.bottom),
            scrollDiff: st.scrollHeight - st.clientHeight,
          };
        });
        assert(step1.wide <= 0, `onboarding step 1 (${app}) overflows horizontally by ${step1.wide}px`);
        assert(step1.topClip <= 1, `onboarding step 1 (${app}) .spoken clips top by ${step1.topClip}px`);
        assert(step1.bottomClip <= 1, `onboarding step 1 (${app}) .english clips bottom by ${step1.bottomClip}px`);
        assert(step1.scrollDiff <= 1, `onboarding step 1 (${app}) .stage overflows vertically by ${step1.scrollDiff}px`);
        await q.click('.start footer .gold');
        await q.waitForSelector('.stage[data-at="2"]');
        await wait(400);
        const step2 = await q.evaluate(() => {
          const btn = document.querySelector('.start > footer .button'), back = document.querySelector('.start > footer .icon-button');
          const cs = getComputedStyle(btn), lh = parseFloat(cs.lineHeight);
          const chrome = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
          return {
            wide: document.documentElement.scrollWidth - innerWidth,
            btnH: btn.getBoundingClientRect().height,
            maxTwoLines: Math.ceil(lh * 2 + chrome + 2),
            backW: back.getBoundingClientRect().width,
            backH: back.getBoundingClientRect().height,
          };
        });
        assert(step2.wide <= 0, `onboarding step 2 (${app}) overflows horizontally by ${step2.wide}px`);
        assert(step2.btnH <= step2.maxTwoLines, `onboarding step 2 (${app}) footer button height ${step2.btnH}px exceeds two lines (${step2.maxTwoLines}px)`);
        assert(step2.backW >= 44 && step2.backH >= 44, `onboarding step 2 (${app}) back button is smaller than 44px`);
        await q.context().close();
      }
    });
    const p = await open(b, 'start', null);
    try {
      await step('getting started, then the sample page', async () => {
        await p.waitForSelector('.start footer .gold');
        while (await p.isVisible('.start footer .gold')) { await p.click('.start footer .gold'); await wait(500); }
        await p.click('.step .gold');
        await p.waitForSelector('.para');
      });
      await step('listening, word by word', async () => {
        await p.click('.act.main'); await p.click('.sheet .gold');
        await p.waitForSelector('.word.now', { timeout: 40000 });
        const first = await p.innerText('.word.now');
        await p.waitForFunction(x => { const w = document.querySelector('.word.now'); return w && w.textContent !== x; }, first, { timeout: 20000 });
        await p.click('.act.main');
        assert.equal(await p.locator('.word.now').count(), 0);
      });
      await step('a word: meaning, saving, practice', async () => {
        await p.locator('.word', { hasText: 'बादल' }).first().click();
        await p.click('.meaning .button'); await p.click('.sheet .gold');
        await p.waitForSelector('.meaning li');
        assert.match(await p.innerText('.meaning'), /cloud/);
        await p.click('.meaning .button'); await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached' });
        for (const w of ['पानी', 'हिउँ']) {
          await p.locator('.word', { hasText: w }).first().click();
          await p.waitForSelector('.meaning li');
          await p.click('.meaning .button'); await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached' });
        }
        const dots = () => p.evaluate(() => [...document.querySelectorAll('.practice .dots i')].map(d => d.getAttribute('data-on')));
        await p.goto(at + 'app/#/words'); await p.click('.words-due'); await p.waitForSelector('.card-of > .gold');
        assert.deepEqual(await dots(), ['', null, null]);
        await p.click('.card-of > .gold'); await p.click('.card-of .actions .gold'); await p.waitForSelector('.card-of > .gold');
        assert.deepEqual(await dots(), ['yes', '', null]);
        await p.click('.card-of > .gold'); await p.click('.card-of .actions button >> nth=0'); await p.waitForSelector('.card-of > .gold');
        assert.deepEqual(await dots(), ['yes', 'later', '']);
        await p.click('.card-of > .gold'); await p.click('.card-of .actions .gold'); await p.waitForSelector('.card-of > .gold');
        assert.deepEqual(await dots(), ['yes', 'later', 'yes']);
        await p.click('.card-of .gold');
        await p.waitForSelector('.words-due');
        await p.click('.words-due'); await p.click('.card-of > .gold'); await p.click('.card-of .actions .gold'); await p.click('.card-of .gold');
        await p.waitForSelector('.kept');
        assert.equal(await p.locator('.words-due').count(), 0, 'a known word comes back later, not now');
      });
      await step('dictionary, both directions', async () => {
        for (const [q, a] of [['cloud', 'बादल'], ['पानी', 'water']]) { await p.fill('.writing input', q); await p.waitForFunction(a => document.querySelector('.results')?.innerText.includes(a), a); }
      });
      await step('deleting a page', async () => {
        await p.goto(at + 'app/#/pages'); await p.click('.doc'); await p.waitForSelector('.para');
        await p.click('header .icon-button >> nth=-1'); await p.click('.menu .danger'); await p.click('.sheet .danger >> nth=-1');
        await p.waitForSelector('.docs, .page'); await wait(300);
        assert.equal(await p.locator('.doc').count(), 0);
      });
    } finally { await p.context().close().catch(() => {}); }
  },
  async photo(b) {
    const p = await open(b, 'photo');
    try {
      await step('a photo is read', async () => {
        const pick = p.waitForEvent('filechooser'); await p.click('.bring button >> nth=1'); await (await pick).setFiles(path.join(root, 'web/art/sample.jpg'));
        await p.click('.sheet .gold'); await p.waitForSelector('.para', { timeout: 40000 });
        const got = await text(p), want = JSON.parse(fs.readFileSync(path.join(root, 'web/data/sample.json'))).paras.flatMap(x => x.t.split(/\s+/));
        const right = want.filter(w => got.includes(w)).length / want.length;
        assert(right > .9, `only ${Math.round(right * 100)}% of the words`);
      });
      await step('translated on the device, and again without internet', async () => {
        await p.evaluate(async () => { const { need } = await import('/js/tool-card.js'); window.dl = need('ne-en', true); });
        await p.click('.sheet .gold');
        await p.evaluate(() => window.dl);
        await p.click('.act >> nth=0');
        await p.waitForFunction(() => /cloud/i.test(document.querySelector('.tr')?.closest('.text').innerText || ''), null, { timeout: 60000 });
        await p.context().setOffline(true);
        await p.evaluate(async () => { const { translate } = await import('/js/translate.js'); window.out = (await translate('हाम्रो विद्यालय ठूलो छ ।', 'ne')).text; });
        assert.match(await p.evaluate(() => window.out), /school/i);
      });
    } finally { await p.context().close().catch(() => {}); }
  },
  async pdf(b) {
    const c = await b.newContext(), q = await c.newPage(), file = path.join(tmp, 'lesson.pdf');
    await q.setContent('<body style="font:20px sans-serif"><p>Water falls from the clouds as rain.</p><p>Rivers carry the water to the sea.</p>'); await q.pdf({ path: file }); await c.close();
    const p = await open(b, 'pdf', ready, { viewport: { width: 1280, height: 800 } });
    try {
      await step('a PDF', async () => {
        const pick = p.waitForEvent('filechooser'); await p.click('.bring button >> nth=1'); await (await pick).setFiles(file);
        await p.waitForSelector('.para, .sheet .gold'); if (await p.isVisible('.sheet .gold')) await p.click('.sheet .gold');
        await p.waitForSelector('.para', { timeout: 40000 });
        assert.match(await text(p), /Rivers carry the water to the sea/);
      });
      await step('a web article, without its menus', async () => {
        const body = ['Snow melts in spring and fills the rivers of the hills.', 'Farmers lead the water through small canals to their fields.', 'In dry years the villages agree on whose turn it is.'].map(x => `<p>${x} ${x}</p>`).join('');
        await p.route('**/api/page?*', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: `<title>Canals</title><nav><p>Home Sport Politics Login</p></nav><article><h1>Canals</h1><section>${body}</section></article><aside><p>Buy a phone today</p></aside>` }));
        await p.goto(at + 'app/#/pages'); await p.click('.bring button >> nth=2'); await p.fill('.sheet input', 'example.com/canals'); await p.click('.sheet .gold');
        await p.waitForFunction(() => /Farmers lead/.test(document.querySelector('.text')?.innerText || ''));
        assert.doesNotMatch(await text(p), /Sport|phone/);
      });
      await step('a note', async () => {
        await p.click('.act >> nth=3'); await p.fill('.sheet textarea', 'Ask about canals'); await p.keyboard.press('Escape');
        await p.waitForSelector('.my-note'); await p.reload(); await p.waitForSelector('.my-note');
      });
    } finally { await p.context().close().catch(() => {}); }
  },
  async speaking() {
    // Sakhiya reads a sentence; that sound is then the microphone of a second browser
    const wav = path.join(tmp, 'mic.wav'); let b = await chromium.launch(), p = await open(b, 'voice');
    await spoken(p, wav);
    await b.close();
    b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`] });
    p = await open(b, 'speaking', ready, { permissions: ['microphone', 'camera'] });
    await step('Roman typing', async () => {
      await p.click('.bring button >> nth=3'); await p.waitForSelector('.write-view');
      await p.click('.write-view .button.small'); await p.click('.sheet[aria-label="Roman typing"] .gold');
      await p.waitForSelector('.under [aria-pressed=true]', { timeout: 30000 });
      await p.locator('.write-view textarea').pressSequentially('hamro ghar ', { delay: 90 });
      await p.waitForFunction(() => document.querySelector('.write-view textarea').value === 'हाम्रो घर ', null, { timeout: 40000 });
    });
    await step('voice to text', async () => {
      await p.fill('.write-view textarea', ''); await p.click('.write-view .speak'); await p.click('.sheet[aria-label="Speech to text"] .gold');
      await p.waitForFunction(() => /समुद्र/.test(document.querySelector('.write-view textarea').value), null, { timeout: 50000 });
    });
    await step('reading aloud', async () => {
      await p.fill('.write-view textarea', SAID.replace(' ।', '।')); await p.click('.write-view header .gold'); await p.waitForSelector('.para');
      await p.click('.act >> nth=1');
      await p.waitForSelector('.word.good', { timeout: 40000 });
      assert((await p.locator('.word.good').count()) >= 2, 'most words are followed');
    });
    await b.close();
  },
  async teacher() {
    // A stand-in for Google's service answers here: tests/gemini.cjs
    const g = await gemini.start({ answer: (ask, n) => {
      const last = ask.contents[ask.contents.length - 1].parts;
      if (last[0].text === 'too much') return { status: 429, message: 'quota' };
      if (last[0].functionResponse) return [{ text: 'It is about **rain**.\n\n- clouds\n- rivers' }];
      return [{ text: 'Let me look. ' }, { functionCall: { name: 'list_pages', args: { search: 'cloud' } }, thoughtSignature: 'S' }, { functionCall: { name: 'board', args: { title: 'Rain', lines: '1. The sun warms the sea\n2. Clouds form\n! Rain falls', drawing: 'gold circle 20 14 8\nblue curve 0 50 25 40 50 50\narrow 40 44 60 20\ntext 60 14 cloud' } } }, { functionCall: { name: 'draw', args: { kind: 'cycle', rows: '(sun) Sun warms the sea -> (water) Vapour rises -> (cloud) Clouds form -> (rain) Rain falls' } } }];
    } });
    const wav = path.join(tmp, 'say.wav');
    const film = path.join(tmp, 'page.mjpeg'), one = fs.readFileSync(path.join(__dirname, '../web/art/sample.jpg')); fs.writeFileSync(film, Buffer.concat([one, one, one, one]));  // a printed page lies in front of the camera
    let b = await chromium.launch(), first = await open(b, 'say'); await spoken(first, wav); await b.close();
    b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, `--use-file-for-fake-video-capture=${film}`] });
    const p = await open(b, 'teacher', ready, { permissions: ['microphone', 'camera', 'clipboard-write'], viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1 }), shot = async n => { if (shots) { await wait(700); await p.screenshot({ path: `${shots}/${n}.png` }); } };
    await p.addInitScript(([live, chat]) => { self.AANGAN_LIVE = live; self.AANGAN_CHAT = chat; }, [g.live, g.chat]);
    let good = false;
    await p.route('https://generativelanguage.googleapis.com/**', r => r.fulfill({ status: r.request().method() === 'OPTIONS' ? 204 : good ? 200 : 400, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: good ? '{}' : '{"error":{"message":"API key not valid"}}' }));
    await p.reload();
    try {
      await step('setting up the key', async () => {
        await p.click('.bring button >> nth=3'); await p.fill('.sheet textarea', 'Clouds carry water.\n\nRain falls on the hills and rivers grow.'); await p.click('.sheet .form > .gold'); await p.waitForSelector('.para');
        await p.goto(at + 'app/#/teacher'); await p.waitForSelector('.meet'); await shot('t1-meet'); await p.click('.meet .gold');
        await p.fill('.sheet input[type=password]', 'AIza-not-a-real-key-for-tests-000000'); assert(await p.isDisabled('.sheet .gold'), 'only after the age is confirmed');
        await p.check('.sheet input[type=checkbox]'); await shot('t2-key'); await p.click('.sheet .gold'); await p.waitForSelector('.wrong:not(:empty)');
        good = true; await p.click('.sheet .gold'); await p.waitForSelector('.composer');
      });
      await shot('t3-hello');
      await step('a written question, with tools and the board', async () => {
        await p.fill('.composer textarea', 'What is my page about?'); await p.click('.composer .send');
        await p.waitForSelector('.msg.teacher .li'); await p.waitForSelector('.msg .board .b-words'); assert.match(await p.getAttribute('.msg .b-art', 'aria-label'), /^Rain\. .*Rain falls.*cloud.*Vapour/);
        assert.match(await p.innerText('.msg.teacher'), /It is about rain/); assert.equal(g.seen.chats.length, 2); assert.equal(g.seen.chats[0].key.slice(0, 4), 'AIza');
        const back = g.seen.chats[1].contents.slice(-1)[0].parts[0].functionResponse; assert.equal(back.response.result.total, 1); assert.match(back.response.result.documents[0].starts, /Clouds carry/);
        await p.fill('.composer textarea', 'too much'); await p.click('.composer .send'); await p.waitForSelector('.msg .wrong');
      });
      await shot('t4-chat');
      const did = async (name, args) => { const id = g.say.use(name, args); for (let i = 0; i < 400; i++) { const r = g.seen.tools.find(x => x.id === id); if (r) return r.response.result; await wait(100); } throw new Error('no answer from ' + name); };
      await step('a call: speaking, the board, writing', async () => {
        await p.click('.button.ring'); await p.waitForSelector('.call-view'); for (let i = 0; i < 50 && !g.seen.texts.length; i++) await wait(100);
        assert.equal(g.seen.setups.length, 1); await wait(600); assert(g.seen.sound > 3, 'the microphone is sent');
        g.say.speak('Hello! What are you working on today?', 2); await p.waitForFunction(() => /working on/.test(document.querySelector('.theirs').textContent)); await wait(500); await shot('t5-call');
        assert.equal(await did('board', { title: 'Area of a circle', lines: '1. Write the rule\n= A = π × r²\n2. Put in r = 5\n= A = 3.14 × 25\n! 78.5 cm²', }), 'On the board.');
        assert.match(await did('draw', { kind: 'shape', rows: 'circle O\nradius = 5 cm' }), /a circle O/); assert.match((await did('draw', { kind: 'graph', rows: '???' })).error, /Nothing was drawn/);
        await p.waitForSelector('.board .b-full.c-red'); await wait(1800); g.say.hear('So I multiply five by five first?'); g.say.speak('Exactly. Five times five is twenty five. Now multiply it by pi.', 2); await wait(400); await shot('t6-board'); if (shots) { await p.setViewportSize({ width: 1280, height: 800 }); await shot('t6-wide'); await p.setViewportSize({ width: 390, height: 844 }); }
        const seen = g.seen.pictures; await p.click('.b-bar button >> nth=0'); await p.click('.b-dot.c-red'); const box = await p.locator('.b-scroll').boundingBox();
        await p.mouse.move(box.x + 60, box.y + 60); await p.mouse.down(); for (let i = 0; i < 30; i++) await p.mouse.move(box.x + 60 + i * 5, box.y + 60 + 25 * Math.sin(i / 4)); await p.mouse.up();
        const mine = '.b-art [data-e].b-full.c-red >> nth=-1'; await p.waitForSelector(mine); await shot('t6-pen'); for (let i = 0; i < 40 && g.seen.pictures === seen; i++) await wait(100); assert(g.seen.pictures > seen, 'he sees what was drawn');
        const all = await p.locator('.b-art [data-e]').count(); await p.click('.b-bar button >> nth=5'); await p.waitForFunction(n => document.querySelectorAll('.b-art [data-e]').length === n - 1, all); await p.click('.b-bar button >> nth=6');
        await p.click('.b-bar button >> nth=1'); for (let i = 0; i < 40 && !g.seen.texts.some(x => /asks you to look/.test(x)); i++) await wait(100); assert(g.seen.texts.some(x => /asks you to look/.test(x)));
        await p.click('.b-bar button >> nth=2'); let file = p.waitForEvent('download'); await p.click('.sheet .form .button >> nth=1'); file = await file; assert.equal(file.suggestedFilename(), 'Area of a circle.excalidraw'); assert(JSON.parse(fs.readFileSync(await file.path(), 'utf8')).elements.length > 8);
        await p.click('.b-bar button >> nth=3'); await wait(200); assert(!await p.isVisible('.stage-of')); await shot('t6-big'); await p.click('.b-bar button >> nth=3');
        await p.click('.act >> nth=1'); for (let i = 0; i < 40 && !g.seen.pictures; i++) await wait(100); assert(g.seen.pictures > 0, 'the camera is sent'); await p.click('.act >> nth=1');
      });
      await step('Habre uses the app while the call goes on', async () => {
        const list = await did('list_pages', {}); const page = await did('open_page', { id: list.documents[0].id }); assert.equal(page.paragraphs.length, 2);
        assert.equal(await did('show', { paragraph: 2, words: 'rivers grow' }), 'Marked.'); assert.equal(await p.locator('.word.now').count(), 2); assert(await p.isVisible('#dock .talk'));
        g.say.speak('Look at the end of this sentence. The rivers grow because the rain runs down.', 2); await shot('t7-page'); if (shots) { await p.setViewportSize({ width: 1280, height: 800 }); await shot('t7-wide'); await p.setViewportSize({ width: 390, height: 844 }); }
        assert.equal(await did('note', { text: 'Rain feeds rivers' }), 'Written.'); await p.waitForSelector('.my-note');
        assert.equal(await did('save_word', { word: 'river', meaning: 'नदी' }), 'Saved.'); assert.equal((await did('list_words')).words[0].word, 'river');
        assert.equal(await did('set', { setting: 'theme', value: 'dark' }), 'Changed.'); await shot('t8-dark'); await did('set', { setting: 'theme', value: 'light' });
        assert.match((await did('correct', { paragraph: 9, text: 'x' })).error, /2 paragraphs/); assert.match((await did('made_up')).error, /no such tool/);
        assert.equal((await did('look')).screen, 'page');
        const gone = did('delete_page', {}); await p.click('.sheet .actions .button >> nth=1'); assert.equal(await gone, 'The reader kept it.');
        const made = await did('new_page', { title: 'Summary', text: 'One.\n\nTwo.' }); assert.equal(made.title, 'Summary');
        await did('go', { screen: 'words' }); assert(await p.isVisible('#dock .talk'));
      });
      await step('Habre uses our own voice, ear, reader and translator', async () => {
        const get = async (name, args, n = 1) => { const r = did(name, args); for (let i = 0; i < n; i++) { await p.waitForSelector('.sheet .gold', { timeout: 15000 }); await p.click('.sheet .gold'); await p.waitForSelector('.sheet', { state: 'detached', timeout: 90000 }); } return r; };
        assert.equal(await get('say', { text: 'नमस्ते। Good morning.' }), 'Said.');
        await did('go', { screen: 'pages' }); const sent = g.seen.sound, r = await get('listen', { expected: SAID }); assert(r.heard && r.clear, JSON.stringify(r)); assert(r.clear.split(/\s+/).every(w => SAID.includes(w)), r.clear);  // the recording goes round, so any part of it may be heard
         assert(g.seen.sound - sent < 260, 'our ear listens, not Google');
        assert.match((await get('to_nepali', { text: 'mero ghar' })).nepali, /घर/);
        await p.route('**/api/page?*', q => { const u = new URL(q.request().url()).searchParams.get('u'); const item = (t, n) => `<item><title>${t}</title><link>https://paper.example/news/${n}</link><pubDate>Tue, 29 Dec 2026 20:4${n}:06 +0545</pubDate></item>`;
          if (/setopati/.test(u)) return q.fulfill({ contentType: 'application/rss+xml; charset=utf-8', body: `<rss><channel>${item('धनगढीका विद्यालयमा नयाँ पुस्तकालय', 1)}${item('नदीमा नयाँ पुल', 2)}</channel></rss>` });
          if (/paper\.example\/news/.test(u)) return q.fulfill({ contentType: 'text/html; charset=utf-8', body: `<title>पुस्तकालय</title><article><h1>नयाँ पुस्तकालय</h1>${'<p>धनगढीका पाँच विद्यालयमा नयाँ पुस्तकालय खोलिएको छ। विद्यार्थीहरूले किताब घर लैजान पाउँछन्।</p>'.repeat(3)}</article>` });
          if (/paper\.example/.test(u)) return q.fulfill({ contentType: 'text/html', body: Array.from({ length: 14 }, (_, i) => `<a href="/news/${i}">A headline long enough to read ${i}</a>`).join('') });
          return q.fulfill({ contentType: 'text/plain', body: '' }); });
        const news = await did('find_online', { from: 'news', about: 'विद्यालय', language: 'ne' }); assert.equal(news.results.length, 1); await p.waitForSelector('.sheet .found button'); await shot('t8-found');
        const page = await did('open_link', { result: 1 }); assert.match(page.paragraphs[0].text, /पुस्तकालय/); assert(!await p.isVisible('.sheet')); assert.match((await did('open_link', { result: 9 })).error, /1 results/);
        assert.equal((await did('open_link', { address: 'paper.example' })).results.length, 14); await p.click('.sheet .found button >> nth=1'); await p.waitForSelector('.sheet', { state: 'detached' }); await wait(600); await p.waitForFunction(() => /घर लैजान/.test(document.querySelector('.para')?.textContent));
        const file = did('add_file', {}), chooser = p.waitForEvent('filechooser'); await p.waitForSelector('.sheet .gold'); await shot('t8-file'); await p.click('.sheet .gold'); await (await chooser).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('My own notes.') }); assert.equal((await file).paragraphs[0].text, 'My own notes.');
        const cam = did('camera', { on: true }); await p.waitForSelector('.sheet .gold'); await shot('t8-camera'); await p.click('.sheet .gold'); assert.match(await cam, /camera is on/); await wait(500);
        const live = await get('scan', {}); assert.match(JSON.stringify(live.paragraphs), /पोखरी/); assert.match(live.note, /open_page/); assert(await p.isVisible('.eye video')); assert.equal(await did('camera', { on: false }), 'The camera is off.');
        const photo = did('scan', {}), chooser2 = p.waitForEvent('filechooser'); await p.click('.sheet .gold'); await (await chooser2).setFiles(path.join(__dirname, '../web/art/sample.jpg')); const read = await photo; assert(read.paragraphs.length > 1, JSON.stringify(read)); await wait(600); await shot('t8-scan');
        const translated = did('translate_text', { text: 'Water is life.' }); await p.click('.sheet >> text=On this device'); await p.click('.sheet .gold'); assert.match((await translated).translation, /पानी|जल/);
      });
      await step('a lost connection comes back, and the call ends', async () => {
        g.say.drop(); for (let i = 0; i < 80 && g.seen.setups.length < 2; i++) await wait(100);
        assert.equal(g.seen.setups[1].sessionResumption.handle, 'h1'); await p.click('#dock .open'); await p.waitForSelector('.call-view');
        await p.click('.act.end'); await p.waitForSelector('.composer textarea'); assert.match(await p.innerText('.talked'), /Exactly\. Five times five/);
        await p.click('.top .icon-button'); await p.waitForSelector('.used dl'); await shot('t9-usage'); assert.match(await p.innerText('.used'), /minute/);
        await p.click('.sheet .quiet'); await p.waitForSelector('.meet');
        assert.equal(await p.evaluate(async () => { const { kept } = await import('/js/net.js'); return (await kept.names()).includes('teacher/key.json'); }), false);
      });
    } catch (e) { if (shots) await p.screenshot({ path: shots + '/fail.png' }); throw e; } finally { await b.close(); g.close(); }
  },
  async work(b) {
    const c = await b.newContext(), q = await c.newPage(), file = path.join(tmp, 'long.pdf');
    await q.setContent('<body style="font:20px sans-serif">' + Array.from({ length: 16 }, (_, i) => i + 1).map(n => `<div style="page-break-after:always"><p>Page number ${n} tells that water falls from the clouds.</p><p>It runs to the sea.</p></div>`).join('')); await q.pdf({ path: file }); await c.close();
    const p = await open(b, 'work');
    try {
      await step('a whole document is translated while the reader is elsewhere, with pause', async () => {
        const pick = p.waitForEvent('filechooser'); await p.click('.bring button >> nth=1'); await (await pick).setFiles(file); await p.waitForSelector('.para', { timeout: 40000 });
        await p.evaluate(async () => { const { get } = await import('/js/tools.js'); await get('en-ne'); });
        await p.click('header .icon-button >> nth=-1'); await p.locator('.menu button', { hasText: 'Translate everything' }).click();
        await p.waitForSelector('#dock .job', { timeout: 60000 }); await p.goto(at + 'app/#/words'); assert(await p.isVisible('#dock .job'));
        await p.waitForFunction(() => /Translating/.test(document.querySelector('#dock')?.innerText || ''), null, { timeout: 60000 }); if (shots) { await wait(500); await p.screenshot({ path: shots + '/w1-job.png' }); }
        await p.click('#dock .job .icon-button >> nth=0'); await p.waitForFunction(() => /Paused/.test(document.querySelector('#dock .job')?.innerText));
        const count = () => p.evaluate(async () => { const d = (await import('/js/docs.js')).list()[0]; return d.pages.flatMap(x => (x.paras || []).filter(y => y.tr)).length; });
        const n = await count(); await wait(5000); const m = await count(); assert(m <= n + 1, `only the paragraph in hand is finished after a pause: ${n}, then ${m}`);
        await wait(2500); assert.equal(await count(), m, 'nothing moves while it is paused');
        await p.click('#dock .job .icon-button >> nth=0'); await p.waitForSelector('#dock .job', { state: 'detached', timeout: 60000 });
        assert.equal(await p.evaluate(async () => { const d = (await import('/js/docs.js')).list()[0]; return d.pages.every(x => x.paras.every(y => y.tr)); }), true);
      });
      await step('a download can be cancelled', async () => {
        await p.route('**/models/voice/**', async r => { await wait(700); await r.continue().catch(() => {}); });
        await p.goto(at + 'app/#/settings'); await p.locator('.tool', { hasText: 'Reads aloud' }).or(p.locator('.tool').first()).first().scrollIntoViewIfNeeded();
        const row = p.locator('.tool:has(.button:not(.quiet))').first(); await row.locator('.button').click(); await p.waitForSelector('#dock .job'); await p.click('#dock .job .icon-button >> nth=1');
        await p.waitForSelector('#dock .job', { state: 'detached' });
        await p.unroute('**/models/voice/**');
      });
    } finally { await p.context().close().catch(() => {}); }
  },
  async offline(b) {
    const c = await b.newContext(), q = await c.newPage(), pdfFile = path.join(tmp, 'offline.pdf');
    await q.setContent('<body style="font:20px sans-serif"><p>Water falls from the clouds as rain.</p><p>Rivers carry the water to the sea.</p>'); await q.pdf({ path: pdfFile }); await c.close();
    const p = await open(b, 'offline', ready, { serviceWorkers: 'allow' });
    try {
      await step('the app opens without a network and precaches PDF.js only', async () => {
        await p.waitForFunction(() => navigator.serviceWorker.ready.then(() => navigator.serviceWorker.controller || caches.keys().then(k => k.length)), null, { timeout: 20000 });
        await p.reload(); await p.waitForSelector('.bring');
        const cached = await p.evaluate(async () => {
          const urls = [];
          for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) urls.push(new URL(r.url).pathname);
          return urls;
        });
        assert(cached.includes('/engine/pdf/pdf.min.mjs') && cached.includes('/engine/pdf/pdf.worker.min.mjs'), 'PDF.js is precached');
        assert(!cached.some(u => /^\/engine\/(sakhiya|shrota|glyph|tlm|onnx)\//.test(u)), 'unused tool engines are not precached: ' + cached.filter(u => u.startsWith('/engine/')).join(', '));
        await p.context().setOffline(true); await p.reload(); await p.waitForSelector('.bring'); await p.goto(at + 'app/#/teacher'); await p.waitForSelector('.meet');
      });
      await step('a local PDF opens offline on first use', async () => {
        await p.goto(at + 'app/#/pages'); await p.waitForSelector('.bring');
        const pick = p.waitForEvent('filechooser'); await p.click('.bring button >> nth=1'); await (await pick).setFiles(pdfFile);
        await p.waitForSelector('.para', { timeout: 40000 });
        assert.match(await text(p), /Rivers carry the water to the sea/);
        if (shots) { await wait(300); await p.screenshot({ path: `${shots}/offline-pdf.png` }); }
      });
      await step('runtime caching failure leaves tool not ready', async () => {
        await p.context().setOffline(false);
        await p.context().route('**/engine/glyph/glyph_wasm.wasm', r => r.fulfill({ status: 400 }));
        const res = await p.evaluate(async () => {
          const tools = await import('/js/tools.js');
          let failed = false;
          try { await tools.get('eye'); } catch { failed = true; }
          return { failed, has: await tools.has('eye') };
        });
        await p.context().unroute('**/engine/glyph/glyph_wasm.wasm');
        assert.equal(res.failed, true, 'tools.get fails when runtime caching fails');
        assert.equal(res.has, false, 'tools.has is false when runtime files are missing');
      });
      await step('downloaded tools run offline on first use', async () => {
        await p.goto(at + 'app/#/settings'); await p.waitForSelector('.tool');
        // Download one tool through Settings UI to verify ready state appears only after weights + runtime cache
        const keysRow = p.locator('.tool', { hasText: 'Roman typing' });
        await keysRow.locator('.button').click();
        await keysRow.locator('.button.quiet').waitFor({ timeout: 40000 });
        if (shots) { await wait(300); await p.screenshot({ path: `${shots}/offline-settings.png` }); }
        await p.evaluate(async () => {
          const tools = await import('/js/tools.js');
          for (const id of ['voice', 'ear', 'eye']) await tools.get(id);
        });
        await p.context().setOffline(true);
        const first = await p.evaluate(async () => {
          const tools = await import('/js/tools.js');
          const voiced = await tools.say('नमस्ते।', 'ne', 1);
          const heard = await tools.follow(new Float32Array(16000), 'पानी');
          const img = await createImageBitmap(await (await fetch('/art/sample.jpg')).blob());
          const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
          cv.getContext('2d').drawImage(img, 0, 0);
          const rgba = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data.buffer;
          const lines = await tools.readPage(rgba, cv.width, cv.height);
          const typed = await tools.convert('hamro ghar');
          for (const id of ['voice', 'ear', 'eye', 'keys']) await tools.remove(id);
          return { wav: voiced.wav.length, heard: typeof heard.text === 'string', lines: lines.length, typed };
        });
        assert(first.wav > 0, 'voice synthesized offline');
        assert.equal(first.heard, true, 'ear ran offline');
        assert(first.lines > 0, 'eye read page offline');
        assert.match(first.typed, /घर/, 'keys transliterated offline: ' + first.typed);
        await p.context().setOffline(false);
        await p.evaluate(async () => {
          const tools = await import('/js/tools.js');
          for (const id of ['ne-en', 'en-ne']) await tools.get(id);
        });
        await p.context().setOffline(true);
        const second = await p.evaluate(async () => {
          const tools = await import('/js/tools.js');
          const en = await tools.translate('ne-en', 'हाम्रो विद्यालय ठूलो छ ।');
          const ne = await tools.translate('en-ne', 'Water is life.');
          return { en, ne };
        });
        assert.match(second.en, /school/i, 'ne-en translated offline: ' + second.en);
        assert.match(second.ne, /पानी|जल/, 'en-ne translated offline: ' + second.ne);
      });
      await step('removing ne-en keeps shared ONNX runtime for en-ne offline', async () => {
        const res = await p.evaluate(async () => {
          const tools = await import('/js/tools.js');
          await tools.remove('ne-en');
          tools.close('en-ne');
          const cache = await caches.open(globalThis.TOOL_RUNTIME_CACHE);
          const afterOne = (await cache.keys()).map(r => new URL(r.url).pathname);
          const hasNeEn = await tools.has('ne-en'), hasEnNe = await tools.has('en-ne');
          const ne = await tools.translate('en-ne', 'Water is life.');
          await tools.remove('en-ne');
          const afterBoth = (await cache.keys()).map(r => new URL(r.url).pathname);
          return { hasNeEn, hasEnNe, ne, afterOne, afterBoth };
        });
        assert.equal(res.hasNeEn, false);
        assert.equal(res.hasEnNe, true);
        assert(res.afterOne.includes('/js/tools/translate-worker.js') && res.afterOne.includes('/engine/onnx/ort.wasm.min.mjs') && res.afterOne.includes('/engine/onnx/ort-wasm-simd-threaded.mjs'));
        assert.match(res.ne, /पानी|जल/);
        assert(!res.afterBoth.includes('/js/tools/translate-worker.js') && !res.afterBoth.includes('/engine/onnx/ort.wasm.min.mjs') && !res.afterBoth.includes('/engine/onnx/ort-wasm-simd-threaded.mjs'));
      });
      await step('plain HTTP without Cache API skips cache without errors', async () => {
        const p2 = await open(b, 'plain-http', ready, { serviceWorkers: 'block' });
        let res;
        try {
          res = await p2.evaluate(async () => {
            delete self.caches;
            const tools = await import('/js/tools.js');
            await tools.get('keys');
            const has = await tools.has('keys');
            await tools.remove('keys');
            const after = await tools.has('keys');
            return { hasCaches: 'caches' in self, has, after };
          });
        } finally { await p2.context().close().catch(() => {}); }
        assert.equal(res.hasCaches, false);
        assert.equal(res.has, true);
        assert.equal(res.after, false);
      });
    } finally { await p.context().close().catch(() => {}); }
  },
  async looks(b) {
    await step('fits small and large screens', async () => {
      for (const [width, height] of [[340, 600], [390, 844], [1280, 800]]) for (const app of ['ne', 'en']) {
        const p = await open(b, 'looks', { ready: true, app }, { viewport: { width, height } });
        try {
          for (const where of ['app/#/pages', 'app/#/words', 'app/#/teacher', 'app/#/settings', '']) {
            await p.goto(at + where); await wait(350);
            const { wide, small } = await p.evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('button,.button,#nav a')].filter(x => x.offsetParent && !x.closest('.paper,p') && x.offsetHeight < 43).map(x => x.outerHTML.slice(0, 90)) }));
            assert(wide <= 0, `${where} is ${wide} pixels too wide at ${width} (${app})`);
            assert.deepEqual(small, [], `small targets on ${where} at ${width}`);
          }
        } finally { await p.context().close().catch(() => {}); }
      }
    });
  },
  async csp(b) {
    const raw = fs.readFileSync(path.join(root, 'web/_headers'), 'utf8');
    const csp = raw.match(/^\s*Content-Security-Policy:\s*(.+)$/m)?.[1]?.trim();
    assert(csp, 'web/_headers sets Content-Security-Policy');
    const dir = Object.fromEntries(csp.split(';').map(s => s.trim()).filter(Boolean).map(s => { const [k, ...v] = s.split(/\s+/); return [k, v]; }));
    await step('web/_headers enforces a strict CSP', async () => {
      assert(!dir['script-src'].includes("'unsafe-inline'"), 'script-src omits unsafe-inline');
      assert(!dir['script-src'].includes("'unsafe-eval'"), 'script-src omits unsafe-eval');
      assert(dir['script-src'].includes("'self'") && dir['script-src'].includes("'wasm-unsafe-eval'"), 'script-src keeps self and wasm-unsafe-eval');
      for (const wild of ['http:', 'https:', 'ws:', 'wss:']) assert(!dir['connect-src'].includes(wild), `connect-src omits ${wild}`);
      for (const need of ["'self'", 'data:', 'blob:', 'https://generativelanguage.googleapis.com', 'wss://generativelanguage.googleapis.com', 'https://api.mymemory.translated.net', 'https://*.wikipedia.org']) assert(dir['connect-src'].includes(need), `connect-src allows ${need}`);
    });
    await step('/ and /app/ load cleanly under CSP while eval and inline scripts are blocked', async () => {
      const c = await b.newContext({ viewport: { width: 390, height: 780 }, serviceWorkers: 'block' });
      const p = await c.newPage();
      const errs = [];
      p.on('pageerror', e => errs.push(e.message));
      p.on('console', m => m.type() === 'error' && errs.push(m.text()));
      await p.route(at + '**', async r => { const res = await r.fetch(); await r.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': csp } }); });
      await p.addInitScript(s => { localStorage.aangan ??= s; }, JSON.stringify({ ...ready, theme: 'dark' }));
      for (const where of ['', 'app/']) {
        await p.goto(at + where, { waitUntil: 'networkidle' });
        assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'dark', `${where || '/'} applies theme from js/theme.js`);
      }
      assert.deepEqual(errs, [], 'no runtime or CSP errors on / or /app/');
      await p.route(at + '__csp_probe.js', r => r.fulfill({ contentType: 'text/javascript', body: `
        window.__csp_probe = { evalAllowed: false, inlineAllowed: false, evalErr: null };
        try { window.__csp_probe.evalAllowed = (eval('1 + 1') === 2); } catch (e) { window.__csp_probe.evalErr = e.name; }
        window.__csp_inline_marker = 'blocked';
        const el = document.createElement('script');
        el.textContent = "window.__csp_inline_marker = 'allowed';";
        document.head.appendChild(el);
        window.__csp_probe.inlineAllowed = (window.__csp_inline_marker === 'allowed');
      ` }));
      await p.evaluate(src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }), at + '__csp_probe.js');
      const probe = await p.evaluate(() => window.__csp_probe);
      assert.equal(probe.evalAllowed, false, 'eval() is blocked');
      assert.equal(probe.evalErr, 'EvalError', 'eval() throws EvalError');
      assert.equal(probe.inlineAllowed, false, 'inline script is blocked');
      await c.close();
    });
  },
  async a11y(b) {
    const g = await gemini.start({ answer: ask => {
      const last = ask.contents[ask.contents.length - 1].parts;
      if (last[0].text === 'fail') return { status: 429, message: 'quota' };
      return [{ text: 'Hello from Habre.' }];
    } });
    try {
      for (const [app, theme] of [['en', 'light'], ['en', 'dark'], ['ne', 'light'], ['ne', 'dark']]) {
        await step(`ARIA primitives and live regions (${app}, ${theme})`, async () => {
          const p = await open(b, `a11y-${app}-${theme}`, { ready: true, app, theme, online: true }, { viewport: { width: 390, height: 780 } });
          await p.addInitScript(([live, chat]) => { self.AANGAN_LIVE = live; self.AANGAN_CHAT = chat; }, [g.live, g.chat]);
          await p.reload();
          try {
            await p.waitForSelector('.bring');
            assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), theme);
            assert.equal(await p.evaluate(() => document.documentElement.lang), app);

            // 1. Persistent live regions & repeat say() announcements
            const live = await p.evaluate(async () => {
              const { say } = await import('/js/ui.js');
              const politeNodes = document.querySelectorAll('[data-live="polite"][role="status"][aria-live="polite"]');
              const assertiveNodes = document.querySelectorAll('[data-live="assertive"][role="alert"][aria-live="assertive"]');
              const polite = politeNodes[0], assertive = assertiveNodes[0];
              const seen = [];
              const obs = new MutationObserver(() => seen.push(polite.textContent));
              obs.observe(polite, { childList: true, characterData: true, subtree: true });
              const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
              say('Repeat check');
              await frame();
              const afterFirst = polite.textContent;
              const noteInfo = { ariaHidden: document.querySelector('.note')?.getAttribute('aria-hidden'), role: document.querySelector('.note')?.getAttribute('role') };
              say('Repeat check');
              await frame();
              const afterSecond = polite.textContent;
              obs.disconnect();
              say('Urgent check', { urgent: true });
              await frame();
              return {
                politeCount: politeNodes.length,
                assertiveCount: assertiveNodes.length,
                afterFirst,
                afterSecond,
                seen,
                urgentText: assertive.textContent,
                noteInfo,
              };
            });
            assert.equal(live.politeCount, 1, 'exactly one persistent polite live region');
            assert.equal(live.assertiveCount, 1, 'exactly one persistent assertive live region');
            assert.equal(live.afterFirst, 'Repeat check');
            assert.equal(live.afterSecond, 'Repeat check');
            assert(live.seen.filter(x => x === 'Repeat check').length >= 2, 'repeat say() clears and re-inserts text: ' + JSON.stringify(live.seen));
            assert.equal(live.urgentText, 'Urgent check');
            assert.equal(live.noteInfo.ariaHidden, 'true');
            assert.equal(live.noteInfo.role, null);

            // 2. #dock localized region landmark
            const dockInfo = await p.evaluate(() => {
              const d = document.getElementById('dock');
              return { role: d?.getAttribute('role'), label: d?.getAttribute('aria-label') };
            });
            assert.equal(dockInfo.role, 'region');
            assert.equal(dockInfo.label, app === 'ne' ? 'चलिरहेका काम' : 'Background work');

            // 3. Progressbar semantics in settings.js, dock.js, and tool-card.js + dock pause announcement
            await p.route('**/models/keys/**', async r => { await wait(500); await r.continue().catch(() => {}); });
            await p.goto(at + 'app/#/settings');
            await p.waitForSelector('.tool');
            const keysRow = p.locator('.tool', { hasText: app === 'ne' ? 'रोमन टाइपिङ' : 'Roman typing' });
            await keysRow.locator('.button').click();
            await p.waitForSelector('#dock .job');
            const progSettings = await keysRow.evaluate(el => ({
              role: el.getAttribute('role'),
              min: el.getAttribute('aria-valuemin'),
              max: el.getAttribute('aria-valuemax'),
              now: el.getAttribute('aria-valuenow'),
              label: el.getAttribute('aria-label'),
            }));
            assert.equal(progSettings.role, 'progressbar');
            assert.equal(progSettings.min, '0');
            assert.equal(progSettings.max, '100');
            assert(/^\d+$/.test(progSettings.now || ''), 'valid settings aria-valuenow');
            assert(progSettings.label && progSettings.label.length > 0, 'settings progressbar has label');

            const progDock = await p.locator('#dock .job').first().evaluate(el => ({
              role: el.getAttribute('role'),
              min: el.getAttribute('aria-valuemin'),
              max: el.getAttribute('aria-valuemax'),
              now: el.getAttribute('aria-valuenow'),
              label: el.getAttribute('aria-label'),
            }));
            assert.equal(progDock.role, 'progressbar');
            assert.equal(progDock.min, '0');
            assert.equal(progDock.max, '100');
            assert(/^\d+$/.test(progDock.now || ''), 'valid dock aria-valuenow');
            assert(progDock.label && progDock.label.length > 0, 'dock progressbar has label');

            await p.click('#dock .job .icon-button >> nth=0');
            await p.waitForFunction(want => (document.querySelector('[data-live="polite"]')?.textContent || '').includes(want), app === 'ne' ? 'रोकिएको' : 'Paused');
            await p.click('#dock .job .icon-button >> nth=1');
            await p.waitForSelector('#dock .job', { state: 'detached' });

            await p.evaluate(async () => { const { need } = await import('/js/tool-card.js'); window.__card = need('keys'); });
            await p.waitForSelector('.sheet .gold');
            await p.click('.sheet .gold');
            const progCard = await p.locator('.sheet .meter').evaluate(el => ({
              role: el.getAttribute('role'),
              min: el.getAttribute('aria-valuemin'),
              max: el.getAttribute('aria-valuemax'),
              now: el.getAttribute('aria-valuenow'),
              label: el.getAttribute('aria-label'),
            }));
            assert.equal(progCard.role, 'progressbar');
            assert.equal(progCard.min, '0');
            assert.equal(progCard.max, '100');
            assert(/^\d+$/.test(progCard.now || ''), 'valid tool-card aria-valuenow');
            assert(progCard.label && progCard.label.length > 0, 'tool-card progressbar has label');
            await p.keyboard.press('Escape');
            await p.waitForSelector('.sheet', { state: 'detached' });
            await p.click('#dock .job .icon-button >> nth=1');
            await p.waitForSelector('#dock .job', { state: 'detached' });
            await p.unroute('**/models/keys/**');

            // 4. Dictation aria-pressed in writing.js & swap aria-pressed + OCR role="status"/role="alert" in page.js
            await p.goto(at + 'app/#/write');
            await p.waitForSelector('.write-view .speak');
            assert.equal(await p.getAttribute('.write-view .speak', 'aria-pressed'), 'false');

            await p.route('**/engine/glyph/glyph_wasm.wasm', r => r.fulfill({ status: 500 }));
            const scanId = await p.evaluate(async () => {
              const docs = await import('/js/docs.js');
              const d = await docs.add({ from: 'scan', title: 'Scan', pages: [{ state: 'raw', w: 100, h: 100, paras: [] }] });
              return d.id;
            });
            await p.goto(at + 'app/#/page/' + scanId);
            await p.waitForSelector('.swap');
            // OCR progress status node
            assert.equal(await p.getAttribute('.text .lead[role="status"]', 'aria-live'), 'polite');
            // Dismiss eye download sheet if open so .swap is clickable
            if (await p.isVisible('.sheet')) { await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached' }); }
            assert.equal(await p.getAttribute('.swap', 'aria-pressed'), 'false');
            await p.click('.swap');
            assert.equal(await p.getAttribute('.swap', 'aria-pressed'), 'true');
            await p.click('.swap');
            assert.equal(await p.getAttribute('.swap', 'aria-pressed'), 'false');
            await p.unroute('**/engine/glyph/glyph_wasm.wasm');

            await p.route('**/engine/pdf/pdf.min.mjs', r => r.fulfill({ status: 400 }));
            const badPdfId = await p.evaluate(async () => {
              const docs = await import('/js/docs.js');
              const d = await docs.add({ from: 'pdf', title: 'Broken PDF', pages: [{ state: 'raw', w: 100, h: 100, paras: [] }], file: new Uint8Array([1, 2, 3]) });
              return d.id;
            });
            await p.goto(at + 'app/#/page/' + badPdfId);
            await p.waitForSelector('.text .lead[role="alert"]');
            await p.unroute('**/engine/pdf/pdf.min.mjs');

            // 5. aria-busy in pages.js, found.js, and word-card.js
            await p.route('**/api/page?*', async r => { await wait(300); await r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<title>Test</title><article><h1>Test</h1><p>Water flows to the sea and feeds the hills and valleys.</p><p>Water flows to the sea and feeds the hills and valleys.</p></article>' }); });
            await p.goto(at + 'app/#/pages');
            await p.waitForSelector('.bring');
            await p.click('.bring button >> nth=2');
            await p.fill('.sheet input', 'example.com/a11y');
            const submitPromise = p.click('.sheet .gold');
            await p.waitForFunction(() => document.querySelector('.sheet .gold')?.getAttribute('aria-busy') === 'true');
            await submitPromise;
            await p.waitForSelector('.para');

            const foundBusy = await p.evaluate(async () => {
              const { rows } = await import('/js/found.js');
              const box = rows([{ title: 'Result', address: 'https://example.com/found' }], () => {});
              document.body.append(box);
              const btn = box.querySelector('button');
              btn.click();
              const during = { busy: btn.getAttribute('aria-busy'), disabled: btn.disabled };
              await new Promise(r => setTimeout(r, 450));
              const after = { busy: btn.getAttribute('aria-busy'), disabled: btn.disabled };
              box.remove();
              return { during, after };
            });
            assert.equal(foundBusy.during.busy, 'true');
            assert.equal(foundBusy.during.disabled, true);
            assert.equal(foundBusy.after.busy, 'false');
            assert.equal(foundBusy.after.disabled, false);
            await p.unroute('**/api/page?*');

            await p.route('https://api.mymemory.translated.net/**', async r => { await wait(300); await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ responseStatus: 200, responseData: { translatedText: 'पानी' } }) }); });
            const wordBusy = await p.evaluate(async () => {
              const { wordCard } = await import('/js/word-card.js');
              const box = wordCard({ word: 'water', sentence: 'Water flows.', demo: true });
              const meaning = box.querySelector('.meaning');
              const liveAttr = meaning.getAttribute('aria-live');
              const during = meaning.getAttribute('aria-busy');
              await new Promise(r => setTimeout(r, 500));
              const after = meaning.getAttribute('aria-busy');
              box.close();
              return { liveAttr, during, after };
            });
            assert.equal(wordBusy.liveAttr, 'polite');
            assert.equal(wordBusy.during, 'true');
            assert.equal(wordBusy.after, 'false');
            await p.unroute('https://api.mymemory.translated.net/**');

            // 6. teacher.js API key error linkage, chat .wrong role="alert", thinking .sr-only, and call.js .captions role="log"
            let goodKey = false;
            await p.route('https://generativelanguage.googleapis.com/**', r => r.fulfill({ status: r.request().method() === 'OPTIONS' ? 204 : goodKey ? 200 : 400, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: goodKey ? '{}' : '{"error":{"message":"API key not valid"}}' }));
            await p.goto(at + 'app/#/teacher');
            await p.waitForSelector('.meet .gold');
            await p.click('.meet .gold');
            await p.fill('.sheet input[type=password]', 'AIza-invalid-key-000000');
            await p.check('.sheet input[type=checkbox]');
            await p.click('.sheet .gold');
            await p.waitForSelector('.wrong:not(:empty)');
            const keyErr = await p.evaluate(() => {
              const input = document.querySelector('.sheet input[type=password]');
              const err = document.querySelector('.sheet .wrong');
              return {
                invalid: input?.getAttribute('aria-invalid'),
                describedBy: input?.getAttribute('aria-describedby'),
                errId: err?.id,
                errRole: err?.getAttribute('role'),
              };
            });
            assert.equal(keyErr.invalid, 'true');
            assert.equal(keyErr.describedBy, keyErr.errId);
            assert(keyErr.errId && keyErr.errId.length > 0);
            assert.equal(keyErr.errRole, 'alert');

            goodKey = true;
            await p.fill('.sheet input[type=password]', 'AIza-valid-key-000000');
            assert.equal(await p.getAttribute('.sheet input[type=password]', 'aria-invalid'), null);
            await p.click('.sheet .gold');
            await p.waitForSelector('.composer textarea');

            await p.route(g.chat + '**', async r => { await wait(350); await r.continue().catch(() => {}); });
            await p.fill('.composer textarea', 'fail');
            await p.click('.composer .send');
            await p.waitForSelector('.msg.teacher .sr-only', { state: 'attached' });
            assert.equal(await p.locator('.msg.teacher .sr-only').textContent(), app === 'ne' ? 'हाब्रे सोच्दै छ' : 'Habre is thinking');
            await p.waitForSelector('.msg .wrong[role="alert"]');
            await p.unroute(g.chat + '**');

            // Check call.js .captions role="log" and aria-live="polite"
            const callCaps = await p.evaluate(async () => {
              const screen = (await import('/js/screens/call.js')).default;
              const s = await screen({ go() {}, back() {} });
              const c = s.view.querySelector('.captions');
              const info = { role: c?.getAttribute('role'), live: c?.getAttribute('aria-live') };
              s.close();
              return info;
            });
            assert.equal(callCaps.role, 'log');
            assert.equal(callCaps.live, 'polite');
          } finally {
            await p.context().close().catch(() => {});
          }
        });
      }
    } finally {
      g.close();
    }
  },
};

(async () => {
  for (let i = 0; i < 80; i++) try { await fetch(at); break; } catch { await wait(100); }
  const only = process.argv[2], b = await chromium.launch(), failed = [];
  for (const group of only ? [[only]] : [['start', 'photo'], ['pdf', 'speaking'], ['offline'], ['teacher'], ['work'], ['looks', 'csp', 'a11y']]) await Promise.all(group.map(n => tests[n](b).catch(e => { failed.push(n); console.log('FAILED', n, e.message.slice(0, 900)); })));
  if (problems.length) console.log([...new Set(problems)].join('\n'));
  const closeWithTimeout = p => Promise.race([p.catch(() => {}), wait(5000)]);
  await closeWithTimeout(Promise.all(b.contexts().map(c => c.close().catch(() => {}))));
  await closeWithTimeout(b.close());
  try { server.kill('SIGKILL'); } catch {}
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(failed.length || problems.length ? 1 : 0);
})();
