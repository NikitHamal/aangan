// The rules of a call and of a written answer, without a network. Run: node tests/teacher.mjs
import assert from 'node:assert/strict';
import { canRetry, count, failure, handoff, makeAnswer, makeCall, makeQueue, marks, pacific, TOOLS } from '../core/js/teacher.js';
import { makeAvatar } from '../core/js/avatar.js';
const msg = (c, m) => c.message(JSON.stringify(m)), has = (list, k) => list.find(x => k in x);

{ // A call from hello to goodbye
  const c = makeCall({ app: 'en' });
  assert(has(c.start(), 'open'));
  const setup = JSON.parse(has(c.opened(), 'send').send).setup;
  assert.equal(setup.model, 'models/gemini-4-live'); assert.equal(setup.tools[0].functionDeclarations.length, TOOLS.length); assert.deepEqual(setup.sessionResumption, {});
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
{ // Retryable errors, single-slot queue, handoff routing, and call reconnection write queueing
  for (const kind of ['net', 'busy', 'limit', 'empty', 'ended', 'refused']) assert.equal(canRetry(kind), true, kind);
  for (const kind of ['key', 'place', 'model', 'blocked', '']) assert.equal(canRetry(kind), false, kind);
  const q = makeQueue();
  assert.equal(q.has(), false); assert.equal(q.peek(), '');
  assert.equal(q.put('   '), ''); assert.equal(q.has(), false);
  assert.equal(q.put('First question'), 'First question'); assert.equal(q.has(), true);
  assert.equal(q.put('  Second question  '), 'Second question'); assert.equal(q.peek(), 'Second question');
  assert.equal(q.take(), 'Second question'); assert.equal(q.has(), false); assert.equal(q.take(), '');
  q.put('Drop me'); q.clear(); assert.equal(q.has(), false);
  assert.equal(handoff({ text: '   ' }), 'ignore');
  assert.equal(handoff({ calling: true, ready: true, text: 'Explain' }), 'call');
  assert.equal(handoff({ calling: false, ready: false, text: 'Explain' }), 'setup');
  assert.equal(handoff({ calling: false, ready: true, busy: true, text: 'Explain' }), 'queue');
  assert.equal(handoff({ calling: false, ready: true, busy: false, text: 'Explain' }), 'ask');
  // Write during call reconnection is queued and sent once setupComplete arrives
  const c = makeCall({ app: 'en' });
  c.start(); c.opened(); msg(c, { setupComplete: {} });
  msg(c, { sessionResumptionUpdate: { newHandle: 'H2', resumable: true } });
  assert(has(c.closed({ close: 1006 }), 'wake'));
  assert.deepEqual(c.write('First while reconnecting'), []);
  assert.deepEqual(c.write('Latest while reconnecting'), []);
  c.woke(); c.opened();
  const flushed = has(msg(c, { setupComplete: {} }), 'send');
  assert(flushed, 'queued prompt sent on reconnect');
  assert.equal(JSON.parse(flushed.send).realtimeInput.text, 'Latest while reconnecting');
  assert.equal(c.view.lines[c.view.lines.length - 1].text, 'Latest while reconnecting');
  assert.equal(c.view.state, 'thinking');
}
console.log('ok the teacher');
