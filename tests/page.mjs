// The article function on Cloudflare fetches only real web pages, and only for this site: node tests/page.mjs
import assert from 'node:assert';
import { onRequestGet } from '../functions/api/page.js';

const ask = (u, headers) => onRequestGet({ request: new Request('https://aangan.example/api/page?u=' + encodeURIComponent(u), { headers }) });
for (const bad of ['', 'file:///etc/passwd', 'http://127.0.0.1/', 'http://localhost/', 'http://192.168.1.1/', 'http://10.0.0.1/', 'http://[::1]/', 'https://example.com:8443/']) assert.equal((await ask(bad)).status, 400, bad);
assert.equal((await ask('https://example.com/', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
console.log('ok page');
