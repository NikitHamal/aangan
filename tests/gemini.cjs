// Stands in for Google's Gemini service in the tests: the same messages over the same kind of connection, with answers
// that are written here. It needs no key and no network. start({ port }) gives { live, chat, seen, say, close }.
const http = require('http'), crypto = require('crypto');

function frames(socket, onText) {  // the little of WebSocket that is needed
  let rest = Buffer.alloc(0), parts = [];
  socket.on('data', d => {
    rest = Buffer.concat([rest, d]);
    for (;;) {
      if (rest.length < 2) return;
      let n = rest[1] & 127, at = 2;
      if (n === 126) { if (rest.length < 4) return; n = rest.readUInt16BE(2); at = 4; } else if (n === 127) { if (rest.length < 10) return; n = Number(rest.readBigUInt64BE(2)); at = 10; }
      const masked = rest[1] & 128, need = at + (masked ? 4 : 0) + n;
      if (rest.length < need) return;
      const key = rest.subarray(at, at + 4), body = Buffer.from(rest.subarray(need - n, need)), op = rest[0] & 15, last = rest[0] & 128;
      if (masked) for (let i = 0; i < n; i++) body[i] ^= key[i & 3];
      rest = rest.subarray(need);
      if (op === 8) return socket.end();
      if (op === 9) { socket.write(pack(body, 10)); continue; }
      parts.push(body);
      if (last) { onText(Buffer.concat(parts).toString()); parts = []; }
    }
  });
}
const pack = (body, op = 1) => { const b = Buffer.from(body), h = b.length < 126 ? Buffer.from([128 | op, b.length]) : b.length < 65536 ? Buffer.from([128 | op, 126, b.length >> 8, b.length & 255]) : Buffer.concat([Buffer.from([128 | op, 127]), (() => { const x = Buffer.alloc(8); x.writeBigUInt64BE(BigInt(b.length)); return x; })()]); return Buffer.concat([h, b]); };
/** Speech that is not speech: a hum that opens and closes like syllables, 24 kHz. */
const hum = seconds => { const n = Math.round(24000 * seconds), b = Buffer.alloc(n * 2); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin(i * .045) * Math.abs(Math.sin(i / 24000 * 9))), i * 2); return b.toString('base64'); };

exports.start = ({ port = 0, answer, sample } = {}) => new Promise(ready => {
  const seen = { setups: [], sound: 0, pictures: 0, texts: [], tools: [], chats: [] };
  let socket = null;
  const send = m => socket?.write(pack(JSON.stringify(m), 2));  // Google sends its text as binary frames
  const say = { send, drop: () => socket?.destroy(), close: (code, why) => { const b = Buffer.concat([Buffer.from([code >> 8, code & 255]), Buffer.from(why)]); socket?.write(pack(b, 8)); socket?.end(); },
    speak(text, seconds = 1.2) { send({ serverContent: { outputTranscription: { text } } }); for (let i = 0; i < seconds * 5; i++) send({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: hum(.2) } }] } } }); send({ serverContent: { turnComplete: true }, usageMetadata: { totalTokenCount: 900 } }); },
    hear(text) { send({ serverContent: { inputTranscription: { text } } }); },
    use: (name, args = {}, id = 'c' + Math.random().toString(36).slice(2, 7)) => { send({ toolCall: { functionCalls: [{ id, name, args }] } }); return id; } };
  const server = http.createServer((q, r) => {
    const head = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' };
    if (q.method === 'OPTIONS') { r.writeHead(204, head); return r.end(); }
    if (q.method === 'GET') { const ok = /^AIza/.test(q.headers['x-goog-api-key']); r.writeHead(ok ? 200 : 400, head); return r.end(ok ? '{}' : JSON.stringify({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } })); }  // is this key good?
    let body = ''; q.on('data', d => { body += d; }); q.on('end', () => {
      const ask = JSON.parse(body || '{}'), parts = (answer || (() => [{ text: 'Hello.' }]))(ask, seen.chats.push({ ...ask, key: q.headers['x-goog-api-key'] }));
      if (parts.status) { r.writeHead(parts.status, head); return r.end(JSON.stringify({ error: { code: parts.status, message: parts.message } })); }
      r.writeHead(200, { ...head, 'Content-Type': 'text/event-stream' });
      let i = 0; const next = () => { if (i < parts.length) { r.write(`data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [parts[i++]] } }], usageMetadata: { totalTokenCount: 120 } })}\r\n\r\n`); setTimeout(next, 30); } else r.end(); }; next();
    });
  });
  server.on('upgrade', (q, s) => {
    s.on('error', () => {}); socket = s;
    s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
    seen.key = new URL(q.url, 'http://x').searchParams.get('key');
    let previewSetup = null;
    frames(s, raw => {
      const m = JSON.parse(raw);
      if (m.setup) {
        seen.setups.push(m.setup);
        if (!m.setup.tools) previewSetup = m.setup;
        send({ setupComplete: {} });
        if (m.setup.tools) send({ sessionResumptionUpdate: { newHandle: 'h' + seen.setups.length, resumable: true } });
      }
      if (m.realtimeInput?.audio) seen.sound++; if (m.realtimeInput?.video) seen.pictures++;
      if (m.realtimeInput?.text) {
        seen.texts.push(m.realtimeInput.text);
        if (previewSetup) {
          const voice = previewSetup.generationConfig?.speechConfig?.voiceConfig?.prebuiltVoiceConfig?.voiceName || '';
          const reply = sample ? sample(voice, m.realtimeInput.text) : { speak: 'Hello, I am Habre.', seconds: 0.6 };
          if (reply?.error) send({ error: reply.error });
          else if (reply?.close) say.close(reply.close, reply.why || '');
          else if (reply?.drop) say.drop();
          else say.speak(reply?.speak || 'Hello, I am Habre.', reply?.seconds || 0.6);
        }
      }
      if (m.toolResponse) seen.tools.push(...m.toolResponse.functionResponses);
    });
  });
  server.listen(port, '0.0.0.0', () => { const p = server.address().port; ready({ port: p, live: `ws://127.0.0.1:${p}/live`, chat: `http://127.0.0.1:${p}/chat`, seen, say, close: () => { server.close(); server.closeAllConnections?.(); socket?.destroy(); } }); });
});
// By itself, for the tests of the native apps: node tests/gemini.cjs <port>. A line on stdin such as ["speak","Hello",1] makes the
// teacher do that, and ["seen"] prints what has arrived. The chat first uses the board, then answers.
const lesson = ask => (ask.contents[ask.contents.length - 1].parts[0].functionResponse ? [{ text: 'It is about **rain**.\n\n- Water rises' }, { text: ' as vapour\n- It cools and falls\n\nWhich part is hard?' }]
  : [{ functionCall: { name: 'look', args: {} }, thoughtSignature: 'c2ln' }, { functionCall: { name: 'board', args: { title: 'x² + 3x = 10', lines: '1. x² + 3x − 10 = 0\n2. (x + 5)(x − 2) = 0\n! x = 2 or x = −5', drawing: 'arrow 5 50 95 50\narrow 50 58 50 5\nblue curve 20 10 50 100 80 10\nred dot 68 50\ntext 70 47 x = 2' } } }]);
if (require.main === module) exports.start({ port: +(process.argv[2] ?? 8130), answer: lesson }).then(g => {
  console.log(JSON.stringify({ live: g.live, chat: g.chat }));
  require('readline').createInterface({ input: process.stdin }).on('line', d => { try { const [f, ...a] = JSON.parse(d); f === 'seen' ? console.log(JSON.stringify(g.seen)) : g.say[f](...a); } catch (e) { console.log(String(e)); } }).on('close', () => process.exit());
});
