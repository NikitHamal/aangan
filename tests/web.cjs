// Uses the web app the way a student does, with the real models. Run: node tests/web.cjs   (needs Playwright with Chromium, and server/requirements.txt)
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), port = 8300 + Math.floor(Math.random() * 500), at = `http://127.0.0.1:${port}/`, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aangan-'));
const server = spawn('python3', [path.join(root, 'server/run.py'), port], { stdio: 'ignore' }), problems = [], wait = ms => new Promise(r => setTimeout(r, ms));
const watch = (p, name) => { p.setDefaultTimeout(15000); p.on('pageerror', e => problems.push(name + ': ' + e.message)); p.on('console', m => m.type() === 'error' && !/ERR_INTERNET|Failed to fetch/.test(m.text()) && problems.push(name + ': ' + m.text())); };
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

const tests = {
  async start(b) {
    const p = await open(b, 'start', null);
    await step('getting started, then the sample page', async () => {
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
      await p.click('.meaning .button'); await p.keyboard.press('Escape');
      await p.goto(at + 'app/#/words'); await p.click('.words-due'); await p.click('.card-of > .gold'); await p.click('.card-of .actions .gold');
      await p.click('.card-of .gold');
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
  },
  async photo(b) {
    const p = await open(b, 'photo');
    await step('a photo is read', async () => {
      const pick = p.waitForEvent('filechooser'); await p.click('.bring button >> nth=1'); await (await pick).setFiles(path.join(root, 'web/art/sample.jpg'));
      await p.click('.sheet .gold'); await p.waitForSelector('.para', { timeout: 40000 });
      const got = await text(p), want = JSON.parse(fs.readFileSync(path.join(root, 'web/data/sample.json'))).paras.flatMap(x => x.t.split(/\s+/));
      const right = want.filter(w => got.includes(w)).length / want.length;
      assert(right > .9, `only ${Math.round(right * 100)}% of the words`);
    });
    await step('translated on the device, and again without internet', async () => {
      await p.click('.act >> nth=0'); await p.click('.two-ways button >> nth=0'); await p.click('.sheet .gold');
      await p.waitForFunction(() => /cloud/i.test(document.querySelector('.tr')?.closest('.text').innerText || ''), null, { timeout: 60000 });
      await p.context().setOffline(true);
      await p.evaluate(async () => { const { translate } = await import('/js/translate.js'); window.out = (await translate('हाम्रो विद्यालय ठूलो छ ।', 'ne')).text; });
      assert.match(await p.evaluate(() => window.out), /school/i);
    });
  },
  async pdf(b) {
    const c = await b.newContext(), q = await c.newPage(), file = path.join(tmp, 'lesson.pdf');
    await q.setContent('<body style="font:20px sans-serif"><p>Water falls from the clouds as rain.</p><p>Rivers carry the water to the sea.</p>'); await q.pdf({ path: file }); await c.close();
    const p = await open(b, 'pdf', ready, { viewport: { width: 1280, height: 800 } });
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
  },
  async speaking() {
    // Sakhiya reads a sentence; that sound is then the microphone of a second browser
    const wav = path.join(tmp, 'mic.wav'); let b = await chromium.launch(), p = await open(b, 'voice');
    fs.writeFileSync(wav, Buffer.from(await p.evaluate(async said => {
      const tools = await import('/js/tools.js'), { toWav } = await import('/js/sound.js');
      await tools.get('voice');
      const { wav, rate } = await tools.say(said, 'ne', .95), out = new Float32Array(rate * 7);
      out.set(wav, rate);
      return [...toWav(out, rate)];
    }, SAID)));
    await b.close();
    b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`] });
    p = await open(b, 'speaking', ready, { permissions: ['microphone', 'camera'] });
    await step('Roman typing', async () => {
      await p.click('.bring button >> nth=3'); await p.click('.sheet .button.small'); await p.click('.sheet[aria-label="Roman typing"] .gold');
      await p.waitForSelector('.under [aria-pressed=true]', { timeout: 30000 });
      await p.locator('.sheet textarea').pressSequentially('hamro ghar ', { delay: 90 });
      await p.waitForFunction(() => document.querySelector('.sheet textarea').value === 'हाम्रो घर ');
    });
    await step('voice to text', async () => {
      await p.fill('.sheet textarea', ''); await p.click('.sheet .speak'); await p.click('.sheet[aria-label="Speech to text"] .gold');
      await p.waitForFunction(() => /समुद्र/.test(document.querySelector('.sheet textarea').value), null, { timeout: 50000 });
    });
    await step('reading aloud', async () => {
      await p.fill('.sheet textarea', SAID.replace(' ।', '।')); await p.click('.sheet .form > .gold'); await p.waitForSelector('.para');
      await p.click('.act >> nth=1');
      await p.waitForSelector('.word.good', { timeout: 40000 });
      assert((await p.locator('.word.good').count()) >= 2, 'most words are followed');
    });
    await b.close();
  },
  async looks(b) {
    await step('fits small and large screens', async () => {
      for (const [width, height] of [[340, 600], [390, 844], [1280, 800]]) for (const app of ['ne', 'en']) {
        const p = await open(b, 'looks', { ready: true, app }, { viewport: { width, height } });
        for (const where of ['app/#/pages', 'app/#/words', 'app/#/settings', '']) {
          await p.goto(at + where); await wait(350);
          const { wide, small } = await p.evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('button,.button,#nav a')].filter(x => x.offsetParent && !x.closest('.paper,p') && x.offsetHeight < 43).map(x => x.outerHTML.slice(0, 90)) }));
          assert(wide <= 0, `${where} is ${wide} pixels too wide at ${width} (${app})`);
          assert.deepEqual(small, [], `small targets on ${where} at ${width}`);
        }
        await p.context().close();
      }
    });
  },
};

(async () => {
  for (let i = 0; i < 80; i++) try { await fetch(at); break; } catch { await wait(100); }
  const only = process.argv[2], b = await chromium.launch(), failed = [];
  for (const group of only ? [[only]] : [['start', 'photo'], ['pdf', 'speaking'], ['looks']]) await Promise.all(group.map(n => tests[n](b).catch(e => { failed.push(n); console.log('FAILED', n, e.message.slice(0, 900)); })));
  if (problems.length) console.log([...new Set(problems)].join('\n'));
  await b.close(); server.kill(); fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(failed.length || problems.length ? 1 : 0);
})();
