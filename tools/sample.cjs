// Prints spec/sample/page.html to web/art/sample.jpg. Needs Playwright.
const { chromium } = require('playwright'), path = require('path'), root = path.join(__dirname, '..');
(async () => { const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 900, height: 1070 } }); await p.goto('file://' + root + '/spec/sample/page.html'); await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: root + '/web/art/sample.jpg', type: 'jpeg', quality: 82 }); await b.close(); })();
