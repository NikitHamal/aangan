// The dictionary on this device. The words are opened once, when they are first needed.
import * as tools from './tools.js';
import { openWords } from '../engine/shared/meaning.js';
export { clean } from '../engine/shared/meaning.js';
let words;
const open = () => (words ??= tools.fileOf('dict', 'words.tsv').then(b => openWords(new TextDecoder().decode(b))).catch(e => { words = null; throw e; }));
export const here = () => tools.has('dict');
export const look = async word => (await open()).look(word);
export const find = async typed => (await open()).find(typed);
