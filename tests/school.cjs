// The school server on a plain http address that is not localhost: apps there have no Cache API, no crypto.subtle, no microphone.
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const ip = Object.values(os.networkInterfaces()).flat().find(a => a.family === 'IPv4' && !a.internal)?.address || '127.0.0.1', port = 8900 + Math.floor(Math.random() * 90);
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'school-')), root = path.join(__dirname, '../server');
const server = spawn('python3', ['run.py', port], { cwd: root, env: { ...process.env, AANGAN_DATA: data }, stdio: ['ignore', 'pipe', 'inherit'] });
(async () => {
  await new Promise(r => server.stdout.once('data', r));
  const at = `http://${ip}:${port}/`, b = await chromium.launch({ args: ['--no-proxy-server'] }), problems = [];
  const open = async () => { const p = await (await b.newContext({ viewport: { width: 1100, height: 760 } })).newPage(); p.setDefaultTimeout(10000); p.on('pageerror', e => problems.push(e.message)); for (let i = 0; i < 30; i++) try { await p.goto(at + 'app/'); break; } catch { await new Promise(r => setTimeout(r, 200)); } await p.waitForSelector('.step'); await p.click('.start > footer .gold'); return p; };
  const p = await open();
  assert.equal(await p.evaluate(() => isSecureContext), ip === '127.0.0.1');
  await p.evaluate(async () => {
    const s = await import('/js/books.js'), st = await import('/js/state.js');
    await s.get('603230bd'); st.set({ ready: true });
    await s.saveLayer({ id: 'ltest', book: '603230bd', lang: 'dty', by: 'Speaker', consent: true, pages: { 0: { text: 'x', state: 'checked', checkedBy: 'Other' } } });
    location.hash = '#/studio/ltest';
  });
  await p.click('.studio footer .actions .button:nth-child(2)');
  await p.waitForSelector('.note');
  assert.equal((await (await fetch(at + 'api/layers')).json()).layers.length, 0);
  // The teacher accepts it, and a second device finds it
  await new Promise(r => spawn('python3', ['manage.py', 'shell', '-c', "from shelf.models import Layer; Layer.objects.update(state='shared')"], { cwd: root, env: { ...process.env, AANGAN_DATA: data }, stdio: 'ignore' }).on('exit', r));
  const q = await open();
  await q.evaluate(async () => { (await import('/js/state.js')).set({ ready: true }); location.hash = '#/studio'; });
  await q.click('.list button');
  await q.waitForFunction(async () => (await import('/js/books.js')).allLayers().length === 1);
  await b.close();
  assert.deepEqual(problems, []);
  console.log('school server: all good on', ip);
})().catch(e => { console.error('FAILED', e.message); process.exitCode = 1; }).finally(() => { server.kill(); fs.rmSync(data, { recursive: true, force: true }); process.exit(); });
