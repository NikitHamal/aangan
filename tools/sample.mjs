// Lines up the known text of the sample page with the boxes the page reader found: sample.mjs <reader output.json>
import { paragraphs } from '../core/js/page.js';
import fs from 'fs';
const r = JSON.parse(fs.readFileSync(process.argv[2])), p = paragraphs(r.lines);
const T = ['पानीको चक्र', 'घामले तताएपछि खोला, पोखरी र समुद्रको पानी बाफ बन्छ। बाफ माथि गएर चिसिन्छ र स-साना थोपा बन्छन्। धेरै थोपा मिलेर बादल बन्छ।', 'थोपा ठूलो र गह्रौँ भएपछि पानी पर्छ। पहाडमा धेरै चिसो भए हिउँ पर्छ। वर्षाको पानी खोला हुँदै फेरि समुद्रमा पुग्छ। केही पानी जमिनमुनि पनि जान्छ।', 'अभ्यास', '१. बादल कसरी बन्छ?', '२. तपाईंको गाउँमा पानी कहाँबाट आउँछ? साथीसँग कुरा गर्नुहोस्।'];
const E = ['The water cycle', 'The sun warms rivers, ponds and the sea, and the water turns to vapour. The vapour rises, cools and becomes tiny drops. Many drops together make a cloud.', 'When the drops grow big and heavy, it rains. In the mountains, where it is very cold, it snows. Rainwater runs through rivers and reaches the sea again. Some water also goes underground.', 'Exercise', '1. How is a cloud made?', '2. Where does the water in your village come from? Talk about it with a friend.'];
if (p.length !== T.length) throw new Error('paragraphs: ' + JSON.stringify(p.map(x => x.t), null, 1));
fs.writeFileSync(new URL('../spec/sample/sample.json', import.meta.url), JSON.stringify({ title: T[0], w: r.w, h: r.h, lines: r.lines.map(l => l.b), paras: p.map((x, i) => ({ t: T[i], b: x.b, ...(E[i] ? { en: E[i] } : {}) })) }) + '\n');
