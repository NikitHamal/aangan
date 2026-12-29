// Drives the web app the way a child and a teacher do. Run: node tests/web.cjs   (needs Playwright with Chromium)
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), port = 8300 + Math.floor(Math.random() * 500), at = `http://127.0.0.1:${port}/`, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aangan-'));
const server = spawn('python3', ['-m', 'http.server', port, '--bind', '127.0.0.1', '-d', path.join(root, 'web')], { stdio: 'ignore' });
const wav = path.join(tmp, 'mic.wav'), problems = [];
let offline = false;
const wait = ms => new Promise(r => setTimeout(r, ms));
const watch = p => { p.on('pageerror', e => problems.push(e.message)); p.on('console', m => m.type() === 'error' && !offline && !/404/.test(m.text()) && problems.push(m.text())); };

(async () => {
  for (let i = 0; i < 50; i++) try { await fetch(at); break; } catch { await wait(100); }
  // Sakhiya reads a line of the book; that sound is then the child's microphone in the second browser
  let b = await chromium.launch(), p = await b.newPage();
  watch(p);
  await p.goto(at + 'app/');
  await p.waitForSelector('.step');
  const speech = await p.evaluate(async () => {
    const tools = await import('/js/tools.js'), { toWav } = await import('/js/sound.js');
    await tools.get('voice');
    const { wav, rate } = await tools.say('नानी घर जान्छिन् ।', 'ne', .95), out = new Float32Array(rate * 6);
    out.set(wav, rate * 1.2);
    return [...toWav(out, rate)];
  });
  fs.writeFileSync(wav, Buffer.from(speech));
  await b.close();

  b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required'] });
  const c = await b.newContext({ viewport: { width: 390, height: 800 }, permissions: ['microphone'], acceptDownloads: true });
  p = await c.newPage();
  p.setDefaultTimeout(10000);
  watch(p);
  const step = async (name, f) => { const t = Date.now(); await f(); console.log('ok', name, Date.now() - t + ' ms'); };

  await step('getting started, first book', async () => {
    await p.goto(at + 'app/');
    for (let i = 0; i < 4; i++) await p.click('.start > footer .gold');
    await p.click('.step .book');
    await p.waitForSelector('.reader');
  });
  await step('reading: pages, bridge, keys', async () => {
    await p.click('footer .round.gold');
    const seen = async () => p.evaluate(() => [...document.querySelectorAll('.line')].filter(x => x.offsetParent).map(x => x.className.includes('home') ? 'home' : 'school').join());
    await p.keyboard.press('1'); assert.equal(await seen(), 'home');
    await p.keyboard.press('4'); assert.equal(await seen(), 'school');
    await p.click('.peek'); assert.equal(await seen(), 'home,school');
    await p.keyboard.press('3'); assert.equal(await seen(), 'home,school');
  });
  await step('listening to the page', async () => {
    await p.click('.line.school .hear');
    await p.click('.sheet .gold');
    await p.waitForSelector('.word.now', { timeout: 60000 });
    await p.waitForFunction(() => !document.querySelector('.playing'), null, { timeout: 60000 });
  });
  await step('Tharu is never read by a machine', async () => { await p.click('.line.home .hear'); await p.waitForSelector('.message .button'); });
  await step('a page from Roman typing, a recording and a check', async () => {
    await p.goto(at + 'app/#/studio/new/' + (await p.evaluate(() => location.hash.split('/')[2])) + '/dty');
    await p.fill('input[type=text] >> visible=true', 'Test Speaker');
    await p.check('.tick input');
    await p.click('.form .gold');
    await p.waitForSelector('.writing');
    await p.click('.under .small'); await p.click('.sheet .gold');
    await p.waitForSelector('.under [aria-pressed=true]', { timeout: 60000 });
    await p.locator('textarea').pressSequentially('hamro ', { delay: 60 });
    await p.waitForFunction(() => document.querySelector('textarea').value.startsWith('हाम्रो'), null, { timeout: 30000 });
    await p.click('.desk .aloud'); await wait(1500); await p.click('.desk .aloud');
    await p.click('.desk .actions .button:has-text("सुन") >> visible=true').catch(() => {});
    await p.click('.desk .small:not(.under *) >> visible=true');
    await p.fill('.sheet input', 'Test Speaker'); await p.click('.sheet .gold');
    assert(await p.isVisible('.sheet'), 'the speaker cannot check their own page');
    await p.fill('.sheet input', 'Second Person'); await p.click('.sheet .gold');
    await p.waitForSelector('.status[data-ok=yes]');
  });
  await step('sharing a layer and opening it again', async () => {
    const [file] = await Promise.all([p.waitForEvent('download'), p.click('footer .actions .button')]);
    const saved = path.join(tmp, 'layer.aangan'); await file.saveAs(saved);
    await p.click('header .icon-button[title]:nth-of-type(2)').catch(() => {});
    await p.click('.sheet .danger');
    await p.waitForSelector('.ways'); assert.equal(await p.locator('.list button').count(), 0);
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('.ways button:nth-child(3)')]);
    await chooser.setFiles(saved);
    await p.waitForSelector('.list button');
    const n = await p.evaluate(async () => { const s = await import('/js/books.js'), l = s.allLayers()[0]; return [(await s.readSound(l, 0)).byteLength ?? (await s.readSound(l, 0)).length, l.pages[0].checkedBy]; });
    assert(n[0] > 5000); assert.equal(n[1], 'Second Person');
  });
  await step('reading aloud', async () => {
    // A lesson made on this device, with the line the fake microphone says
    const id = await p.evaluate(async () => { const s = await import('/js/books.js'), c = document.createElement('canvas'); c.width = c.height = 40; const blob = await new Promise(r => c.toBlob(r, 'image/jpeg')); return s.addOwn({ title: 'पाठ', picture: new Uint8Array(await blob.arrayBuffer()), w: 40, h: 40, text: 'नानी घर जान्छिन् ।' }); });
    await p.evaluate(id => { location.hash = '#/book/' + id; }, id);
    await p.waitForSelector('.aloud'); await p.click('.aloud'); await p.click('.sheet .gold');
    await p.waitForSelector('.aloud.on', { timeout: 60000 });
    await p.waitForSelector('.message p:not(.fine)', { timeout: 60000 });
    await wait(400);
    const got = await p.locator('.word.good').count();
    console.log('   words heard:', got, 'of', await p.locator('.word').count(), '|', await p.textContent('.message'));
    assert(got >= 2);
  });
  await step('practice to the end', async () => {
    const id = '603230bd';
    await p.evaluate(async id => { await (await import('/js/books.js')).get(id); location.hash = '#/practise/' + id; }, id);
    const answers = await p.evaluate(async id => {
      const s = await import('/js/books.js'), l = await import('/js/lesson.js'), b = await s.open(id);
      return l.practice(b.pages, 'thl', 'ne', l.seedOf(id, 0)).map(q => q.words || q.answer);
    }, id);
    assert.equal(answers.length, 6);
    for (const a of answers) {
      await p.waitForSelector('.quiz .after .gold[disabled]');
      if (Array.isArray(a)) for (const w of a) await p.locator('.bank .tile').filter({ hasText: new RegExp('^' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') }).first().click();
      else await p.locator('.options button').nth(a).click();
      await p.click('.quiz .after .gold:not([disabled])');
    }
    await p.waitForSelector('.score');
    assert.equal(await p.textContent('.score b'), '६');
  });
  await step('without a network', async () => {
    await p.evaluate(() => navigator.serviceWorker.ready);
    await wait(500);
    offline = true;  // covers that were never seen cannot load, and that is fine
    await c.setOffline(true); server.kill();
    await p.goto(at + 'app/#/read'); await p.reload();
    await p.click('.book.here:has-text("कैलारी")'); await p.click('.sheet .gold'); await p.waitForSelector('.reader .picture img');
    assert(await p.evaluate(() => { const i = document.querySelector('.picture img'); return i.decode().then(() => i.naturalWidth > 100); }));
  });
  await b.close();
  assert.deepEqual(problems, []);
  console.log('web: all good');
})().catch(e => { console.error('FAILED', e.message, problems); process.exitCode = 1; }).finally(() => { server.kill(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(); });
