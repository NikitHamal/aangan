// The rules of a call and of a written answer, without a network. Run: node tests/teacher.mjs
import assert from 'node:assert/strict';
import { count, failure, makeAnswer, makeCall, makeSample, marks, MODELS, pacific, TOOLS, VOICES } from '../core/js/teacher.js';
import { makeAvatar } from '../core/js/avatar.js';
const msg = (c, m) => c.message(JSON.stringify(m)), has = (list, k) => list.find(x => k in x);

{ // A call from hello to goodbye
  const c = makeCall({ app: 'en' });
  assert(has(c.start(), 'open'));
  const setup = JSON.parse(has(c.opened(), 'send').send).setup;
  assert.equal(setup.model, 'models/gemini-4-live'); assert.equal(setup.tools[0].functionDeclarations.length, TOOLS.length); assert.deepEqual(setup.sessionResumption, {});
  assert.deepEqual(setup.tools[0].functionDeclarations.filter(t => t.behavior === 'NON_BLOCKING').map(t => t.name).sort(), ['board', 'draw', 'mark', 'show']); assert(!TOOLS.some(t => t.behavior), 'a written answer has no such field');
  assert.match(JSON.parse(has(msg(c, { setupComplete: {} }), 'send').send).realtimeInput.text, /Greet/);
  assert.equal(c.view.state, 'thinking');
  assert.equal(has(msg(c, { serverContent: { modelTurn: { parts: [{ inlineData: { data: 'AAAA' } }] }, outputTranscription: { text: 'Hello' } } }), 'play').play, 'AAAA');
  c.sounding(true); assert.equal(c.view.state, 'speaking');
  msg(c, { serverContent: { outputTranscription: { text: ' there' } } }); assert.equal(c.view.lines[0].text, 'Hello there');
  assert(has(msg(c, { serverContent: { interrupted: true } }), 'hush')); assert.equal(c.view.lines[0].cut, true);
  msg(c, { serverContent: { interimInputTranscription: { text: 'what is' } } }); assert.equal(c.view.state, 'hearing');
  msg(c, { serverContent: { inputTranscription: { text: 'what is this' } } }); assert.equal(c.view.lines[1].text, 'what is this'); assert.equal(c.view.state, 'thinking');
  const call = has(msg(c, { toolCall: { functionCalls: [{ id: 'a', name: 'look', args: {} }] } }), 'tool').tool;
  assert.equal(c.view.state, 'working');
  const sent = c.done(call.id, { screen: 'page' }, 'PIC').map(x => JSON.parse(x.send));
  assert.equal(sent[0].realtimeInput.video.data, 'PIC'); assert.deepEqual(sent[1].toolResponse.functionResponses[0], { id: 'a', name: 'look', response: { result: { screen: 'page' } } });
  assert.deepEqual(c.done('a', 1), [], 'an answer goes back once');
  // The line drops: it calls again and goes on with the handle, without a second greeting
  msg(c, { sessionResumptionUpdate: { newHandle: 'H', resumable: true } });
  assert(has(c.closed({ close: 1006 }), 'wake').wake > 0); assert.equal(c.view.state, 'again');
  assert(has(c.woke(), 'open')); assert.deepEqual(JSON.parse(has(c.opened(), 'send').send).setup.sessionResumption, { handle: 'H' });
  assert.equal(has(msg(c, { setupComplete: {} }), 'send'), undefined);
  // The server announces that it will leave: the change waits until the teacher has finished the sentence
  c.sounding(true); assert.equal(has(msg(c, { goAway: { timeLeft: '50s' } }), 'wake'), undefined);
  c.sounding(false); assert.equal(has(msg(c, { serverContent: { turnComplete: true } }), 'wake').wake, 0);
  c.woke(); c.opened(); msg(c, { setupComplete: {} });
  let silence = 0; for (let i = 0; i < 60; i++) silence += c.second(true).length; assert.equal(silence, 3);
  assert.equal(has(c.end(), 'over').over, ''); assert.equal(c.view.state, 'over'); assert.deepEqual(msg(c, { serverContent: { interrupted: true } }), []);
}
{ // He explains a drawing once: its answer waits for the end of the turn, and is quiet if he has explained it by then
  const live = () => { const c = makeCall({ app: 'en' }); c.start(); c.opened(); msg(c, { setupComplete: {} }); return c; };
  const talk = (c, text) => msg(c, { serverContent: { outputTranscription: { text } } }), draw = (c, id = 'd') => msg(c, { toolCall: { functionCalls: [{ id, name: 'draw', args: {} }] } });
  const answers = list => list.filter(x => x.send).map(x => JSON.parse(x.send).toolResponse?.functionResponses[0]).filter(Boolean), over = c => answers(msg(c, { serverContent: { turnComplete: true } }));
  const long = 'the sun warms the water and it rises as vapour then it cools and makes a cloud and the drops fall as rain and run back to the sea ';
  let c = live(); talk(c, long); draw(c); assert.deepEqual(answers(c.done('d', 'Drawn')), []); let [a] = over(c); assert.equal(a.scheduling, 'SILENT'); assert.equal(a.response.result, 'Drawn'); assert.deepEqual(over(c), []); assert.notEqual(c.view.state, 'thinking');
  c = live(); draw(c); c.done('d', 'Drawn'); talk(c, long); assert.equal(over(c)[0].scheduling, 'SILENT', 'explained while it was drawn');
  c = live(); talk(c, 'Look at the board.'); draw(c); c.done('d', 'Drawn'); [a] = over(c); assert.equal(a.scheduling, 'WHEN_IDLE'); assert.match(a.response.note, /Look at the board/); assert.equal(c.view.state, 'thinking');
  c = live(); talk(c, long); draw(c); c.done('d', { error: 'No room' }); assert.equal(over(c)[0].scheduling, 'WHEN_IDLE', 'he hears that it failed');
  c = live(); talk(c, long); draw(c); assert.deepEqual(over(c), []); c.done('d', 'Drawn'); c.second(false); assert.equal(answers(c.second(false))[0].scheduling, 'SILENT', 'a slow drawing');
  c = live(); draw(c); c.done('d', 'Drawn'); c.second(false); assert.equal(answers(c.second(false))[0].scheduling, 'WHEN_IDLE', 'the turn waits for the answer');
  c = live(); draw(c); c.done('d', 'Drawn'); assert.equal(answers(msg(c, { serverContent: { inputTranscription: { text: 'wait' } } }))[0].scheduling, 'SILENT', 'the reader speaks');
}
{ // A refusal in the middle of a call, such as of a field in an answer, makes it call again instead of ending
  const c = makeCall(); c.start(); c.opened(); msg(c, { setupComplete: {} }); const list = c.closed({ close: 1007, message: 'Invalid JSON payload' }); assert(has(list, 'wake')); assert.equal(has(list, 'over'), undefined);
}
{ // What ends a call at once, and what is tried again
  const c = makeCall(); c.start(); assert.equal(has(c.closed({ close: 1008, message: 'API key not valid' }), 'over').over, 'key');
  const d = makeCall(); d.start(); let n = 0; while (!has(d.closed({ close: 1006 }), 'over')) { n++; d.woke(); } assert.equal(n, 6);
  assert.equal(failure({ http: 400, message: 'API key not valid. Please pass a valid API key.' }).kind, 'key'); assert.equal(failure({ http: 429 }).kind, 'limit'); assert.equal(failure({ close: 1011, message: 'You exceeded your current quota' }).kind, 'limit');
}
{ // A written answer that uses tools
  const a = makeAnswer({ before: [{ who: 'teacher', text: 'left over' }, { who: 'me', text: 'hi' }, { who: 'me', text: 'there' }, { who: 'teacher', text: 'hello' }], ask: 'what is this', app: 'en' });
  const first = JSON.parse(a.start()[0].fetch.body); assert.deepEqual(first.contents.map(c => c.role), ['user', 'model', 'user']); assert(!first.tools[0].functionDeclarations.some(t => t.name === 'end_call'));
  const chunk = part => a.line('data: ' + JSON.stringify({ candidates: [{ content: { parts: [part] } }], usageMetadata: { totalTokenCount: 10 } }));
  chunk({ text: 'Let me look.' }); chunk({ functionCall: { name: 'look', args: {} }, thoughtSignature: 'SIG' }); chunk({ functionCall: { name: 'see_page', args: {} } });
  const tools = a.ended(); assert.deepEqual(tools.map(t => t.tool.name), ['look', 'see_page']);
  assert.deepEqual(a.done(tools[1].tool.id, 'x', 'PIC'), []);
  const second = JSON.parse(a.done(tools[0].tool.id, { screen: 'pages' })[0].fetch.body), [asked, back] = second.contents.slice(-2);
  assert.equal(asked.parts[1].thoughtSignature, 'SIG'); assert.deepEqual(back.parts.map(p => Object.keys(p)[0]), ['functionResponse', 'functionResponse', 'inlineData']); assert.equal(back.parts[0].functionResponse.name, 'look');
  chunk({ text: 'It is a **cloud**.' }); assert.equal(a.ended()[0].over, ''); assert.equal(a.view.text, 'Let me look.\n\nIt is a **cloud**.'); assert.equal(a.view.requests, 2); assert.equal(a.view.tokens, 20);
}
{ // The day of the count starts at midnight in California, in winter and in summer
  assert.deepEqual(pacific(Date.UTC(2026, 11, 30, 7, 59)), { day: '2026-12-29', next: Date.UTC(2026, 11, 30, 8) }); assert.equal(pacific(Date.UTC(2026, 6, 1, 7)).day, '2026-07-01');
  assert.equal(pacific(Date.UTC(2027, 2, 14, 9, 59)).next, Date.UTC(2027, 2, 15, 8)); assert.equal(pacific(Date.UTC(2027, 2, 14, 10)).next, Date.UTC(2027, 2, 15, 7));
  let log = count(null, Date.UTC(2026, 11, 29, 12), { model: 'm', requests: 1, tokens: 5 }); log = count(log, Date.UTC(2026, 11, 29, 13), { model: 'm', requests: 2, full: true });
  assert.deepEqual(log.models.m, { requests: 3, tokens: 5, seconds: 0, full: true }); assert.deepEqual(count(log, Date.UTC(2026, 11, 30, 9)).models, {});
}
{ // A picture of the board, with and without a question
  const c = makeCall(); c.start(); assert.deepEqual(c.seen('QQ==', true), []); c.opened(); c.message('{"setupComplete":{}}');
  assert.equal(c.seen('QQ==', false).length, 1); assert.match(c.seen('QQ==', true)[1].send, /asks you to look/); assert.equal(c.view.state, 'thinking');
}
{ // Marks and the face
  assert.deepEqual(marks('One **two**\n\n- a\n2. b'), [{ kind: 'p', runs: [{ t: 'One ' }, { t: 'two', b: true }] }, { kind: 'li', n: '', runs: [{ t: 'a' }] }, { kind: 'li', n: '2', runs: [{ t: 'b' }] }]);
  for (const mood of ['connecting', 'listening', 'thinking', 'speaking', 'working', 'happy', 'nothing']) { const f = makeAvatar(); for (let i = 0; i < 90; i++) for (const s of f(.033, { mood, loud: Math.random() })) { assert.equal((s.length - 5) % 6, 0); assert(s.slice(3).every(v => v > -40 && v < 260), mood); } }
}
{ // Shared voice and writing-model metadata, and receive-only voice preview
  assert.deepEqual(VOICES.map(v => v.id), ['Leda', 'Kore', 'Aoede', 'Puck', 'Charon']);
  for (const v of VOICES) { assert.match(v.label, /^teacher\.voice\./); assert.match(v.about, /^teacher\.voice\..*\.about$/); }
  assert.deepEqual(MODELS.map(m => m.id), ['gemini-helium', 'gemini-4-hydrogen']);
  for (const m of MODELS) { assert.match(m.label, /^teacher\.model\./); assert.match(m.about, /^teacher\.model\..*\.about$/); }
  const s = makeSample({ voice: 'Kore', app: 'en' });
  assert(has(s.start(), 'open'));
  const setup = JSON.parse(has(s.opened(), 'send').send).setup;
  assert.equal(setup.model, 'models/gemini-4-live');
  assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Kore');
  assert.equal(setup.tools, undefined, 'voice preview requests no tools');
  assert.match(JSON.parse(has(msg(s, { setupComplete: {} }), 'send').send).realtimeInput.text, /Greet/);
  assert.equal(has(msg(s, { serverContent: { modelTurn: { parts: [{ inlineData: { data: 'AAAA' } }] } } }), 'chunk').chunk, 'AAAA');
  const done = msg(s, { serverContent: { turnComplete: true }, usageMetadata: { totalTokenCount: 42 } });
  assert(has(done, 'close')); assert.equal(has(done, 'over').over, ''); assert.equal(s.view.tokens, 42);
  // Quota limit and empty audio failures end cleanly with an error kind
  const limited = makeSample({ voice: 'Puck', app: 'ne' });
  limited.start(); limited.opened();
  assert.equal(has(msg(limited, { error: { code: 429, message: 'quota exceeded' } }), 'over').over, 'limit');
  const empty = makeSample({ voice: 'Aoede', app: 'en' });
  empty.start(); empty.opened(); msg(empty, { setupComplete: {} });
  assert.equal(has(msg(empty, { serverContent: { turnComplete: true } }), 'over').over, 'empty');
  const dropped = makeSample({ voice: 'Charon', app: 'en' });
  dropped.start();
  assert.equal(has(dropped.closed({ close: 1006 }), 'over').over, 'net');
}
console.log('ok the teacher');
