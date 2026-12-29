// node core/tests/words.mjs build/core/aangan-words models/keys/lex_ne.tsv
// The word list in C++ (src/words.hpp) and in JavaScript (tlm.js) must give every word the same keys.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dkey, hdkey } from '../third_party/transliteration/tlm.js';
const words = readFileSync(process.argv[3], 'utf8').trim().split('\n').map(l => l.split('\t')[0]).concat(['क़लम', 'ज़मीन', 'पढ़ाइ', 'ऩ', 'संभव', 'अङ्क']);
const got = execFileSync(process.argv[2], { input: words.join('\n') + '\n', maxBuffer: 1 << 26 }).toString().trimEnd().split('\n');
const wrong = words.filter((w, i) => got[i] !== `${dkey(w)}\t${hdkey(w)}`);
console.log(`${words.length} words, ${wrong.length} different`, wrong.slice(0, 10));
process.exit(wrong.length ? 1 : 0);
