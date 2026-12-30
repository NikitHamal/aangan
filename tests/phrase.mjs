// Shared translation chunking and MyMemory protocol helpers, without a network. Run: node tests/phrase.mjs
import assert from 'node:assert/strict';
import { fits, onlineRead, onlineUrl } from '../core/js/phrase.js';

{ // 480-byte UTF-8 splitting on Devanagari, ASCII, 4-byte emoji, empty input, and >480-byte single word
  const bytes = s => Buffer.byteLength(s, 'utf8');
  assert.deepEqual(fits(''), []);
  assert.deepEqual(fits('hello world'), ['hello world']);

  const long = 'नमस्ते '.repeat(100).trim();
  const chunks = fits(long);
  assert(chunks.length > 1);
  assert(chunks.every(c => c.length > 0 && bytes(c) <= 480));
  assert.equal(chunks.join(' '), long);

  // Surrogate pair (4-byte UTF-8) counting
  const emoji = '😀 '.repeat(120).trim();
  const emojiChunks = fits(emoji);
  assert(emojiChunks.length > 1);
  assert(emojiChunks.every(c => bytes(c) <= 480));
  assert.equal(emojiChunks.join(' '), emoji);

  // Empty-line guard: a single word longer than 480 bytes does not emit an empty chunk
  const huge = 'क'.repeat(200);
  assert.deepEqual(fits(huge), [huge]);
  assert.deepEqual(fits(`hi ${huge} bye`), ['hi', huge, 'bye']);
}

{ // MyMemory URL creation with encodeURIComponent
  assert.equal(
    onlineUrl('नमस्ते & hi', 'ne'),
    'https://api.mymemory.translated.net/get?langpair=ne%7Cen&q=%E0%A4%A8%E0%A4%AE%E0%A4%B8%E0%A5%8D%E0%A4%A4%E0%A5%87%20%26%20hi',
  );
  assert.equal(
    onlineUrl('Water = life?', 'en'),
    'https://api.mymemory.translated.net/get?langpair=en%7Cne&q=Water%20%3D%20life%3F',
  );
  assert.equal(
    onlineUrl('hello', 'en', 'http://127.0.0.1:8080/get'),
    'http://127.0.0.1:8080/get?langpair=en%7Cne&q=hello',
  );
}

{ // HTTP and JSON status handling plus named and numeric HTML entity decoding
  const ok = (translatedText, responseStatus = 200) => JSON.stringify({ responseStatus, responseData: { translatedText } });

  assert.deepEqual(
    onlineRead(200, ok('Ram &amp; Sita&#39;s &mdash; &ldquo;hi&rdquo;&hellip; &ndash; &nbsp; &unknown; A&B &#x915;')),
    { text: "Ram & Sita's — “hi”… –   &unknown; A&B क" },
  );
  assert.deepEqual(onlineRead(200, ok('Hello', '200')), { text: 'Hello' });

  // Rate limit via HTTP 429 or JSON responseStatus 429 (number or string)
  assert.deepEqual(onlineRead(429, ''), { error: 'limit' });
  assert.deepEqual(onlineRead(429, 'Too Many Requests'), { error: 'limit' });
  assert.deepEqual(onlineRead(200, ok('MYMEMORY WARNING', 429)), { error: 'limit' });
  assert.deepEqual(onlineRead(200, ok('MYMEMORY WARNING', '429')), { error: 'limit' });

  // Non-200 HTTP, non-200 JSON, malformed JSON, or empty translatedText
  assert.deepEqual(onlineRead(500, ok('Hello')), { error: 'net' });
  assert.deepEqual(onlineRead(503, ''), { error: 'net' });
  assert.deepEqual(onlineRead(200, 'not json'), { error: 'net' });
  assert.deepEqual(onlineRead(200, 'null'), { error: 'net' });
  assert.deepEqual(onlineRead(200, ok('Hello', 403)), { error: 'net' });
  assert.deepEqual(onlineRead(200, ok('')), { error: 'net' });
  assert.deepEqual(onlineRead(200, JSON.stringify({ responseStatus: 200, responseData: {} })), { error: 'net' });
}

console.log('ok phrase');
