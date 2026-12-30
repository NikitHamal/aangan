// The drawing of the lesson, made here from shapes. It starts as one-ink print. wake('sea') floods a part with colour and sets it moving.
// Two arrangements of the same parts: a wide one, and a tall one for phones. The parts are drawn once, around their own origin.
const NS = 'http://www.w3.org/2000/svg';
const ORDER = ['far', 'snow', 'hill', 'river', 'field', 'tree', 'pond', 'sea', 'house', 'soil', 'under', 'cloud', 'vapour', 'drops', 'rain'];

const PLACE = {
  wide: {
    box: [1440, 560], far: [1000, 458, 1], hill: [850, 440, 1], house: [330, 474, 1.08], tower: [600, 424, 1], cloud: [900, 118, 1], vapour: [1190, 440, 1], drops: [1050, 190, 1], rain: [900, 168, 1], snow: [1015, 276, 1], pond: [640, 478, 1], under: [860, 536, 1],
    trees: [[92, 468, 1.25], [168, 478, .9], [770, 446, .7]], reader: [506, 482, 1.08],
    field: 'M-10 426C120 404 260 412 400 418C560 424 700 426 840 428C960 430 1086 436 1160 454C1124 464 1092 478 1112 500L1112 600L-10 600Z',
    river: 'M970 326C962 346 1006 354 996 376C986 398 950 402 962 424C972 444 930 446 934 462C940 484 1030 472 1118 480L1118 502C1030 500 906 508 902 468C900 440 946 440 938 424C926 400 966 392 972 374C978 354 946 346 960 326Z',
    sea: [960, 452, 520], soil: 'M-10 512C200 502 420 520 640 510C840 502 960 516 1120 518C1260 520 1360 512 1450 516L1450 600L-10 600Z',
  },
  tall: {
    box: [480, 460], far: [236, 360, .72], hill: [150, 340, .66], house: [84, 384, .78], tower: [30, 330, .62], cloud: [176, 72, .78], vapour: [372, 344, .72], drops: [286, 128, .72], rain: [176, 112, .74], snow: [247, 226, .72], pond: [300, 402, .46], under: [170, 440, .8],
    trees: [[262, 350, .46]], reader: [194, 392, .86],
    field: 'M-10 332C60 318 130 322 200 330C270 334 330 342 376 356C354 366 342 380 354 398L354 500L-10 500Z',
    river: 'M230 264C222 280 252 286 245 300C238 316 214 318 222 333C230 346 204 350 208 360C214 374 280 364 358 371L358 387C290 385 192 392 186 364C184 346 212 344 206 332C198 316 224 312 229 299C233 286 212 280 220 264Z',
    sea: [280, 354, 240], soil: 'M-10 412C60 404 150 418 230 410C320 404 400 416 490 410L490 520L-10 520Z',
  },
};

const at = ([x, y, s = 1]) => `transform="translate(${x} ${y}) scale(${s})"`;
/** One part: its print, and its colours behind a circle that grows. */
const part = (id, print, colour, [x, y], extra = '') => `<g class="part ${id}" data-part="${id}"><g class="print">${print}</g><g clip-path="url(#flood-${id})"><g class="paint">${colour}</g></g>${extra}</g><clipPath id="flood-${id}"><circle cx="${x}" cy="${y}" r="0"/></clipPath>`;

const FAR = 'M-250 0C-226 -52 -196 -70 -168 -108C-140 -146 -92 -214 -22 -216C40 -218 66 -160 104 -128C146 -92 176 -60 226 0Z';
const DUST = [[-22, -204, 26, 6], [-58, -184, 17, 5], [18, -188, 20, 5], [52, -170, 15, 4.5], [-26, -170, 15, 4.5], [-88, -160, 13, 4], [6, -154, 11, 3.5], [78, -146, 10, 3.5]];
const HILL = 'M-250 10C-214 -30 -186 -46 -150 -78C-108 -116 -66 -128 -26 -112C8 -98 22 -78 52 -74C96 -68 142 -40 190 10Z';
const CLOUD = 'M-112 26C-140 24 -150 -10 -122 -20C-118 -52 -76 -62 -58 -40C-42 -78 22 -82 36 -44C58 -60 92 -46 92 -18C122 -18 126 24 96 26Z';
const DROP = 'M0 -9C3.4 -4 6 -1 6 2.6A6 6 0 0 1 -6 2.6C-6 -1 -3.4 -4 0 -9Z';
const tree = `<path class="trunk" d="M-4 2C-3 -14 -4 -26 -2 -40L3 -40C4 -26 4 -14 5 2Z"/><path class="leaf" d="M0 -98C22 -100 34 -84 30 -70C44 -60 36 -38 18 -38C8 -30 -10 -31 -18 -39C-38 -38 -42 -60 -29 -69C-34 -86 -18 -98 0 -98Z"/>`;

const waves = (x, y, w, dy, amp = 6) => { let d = `M${x} ${y + dy}`; for (let i = 0; i < w / 40 + 2; i++) d += `q10 ${-amp} 20 0t20 0`; return d; };
const house = `
  <path class="wall" d="M-84 0L-84 -72L84 -72L84 0Z"/>
  <path class="roof" d="M-108 -66C-96 -84 -84 -102 -74 -122C-26 -127 28 -126 74 -122C86 -102 96 -86 108 -66C40 -72 -38 -72 -108 -66Z"/>
  <path class="tile" d="M-84 -84C-30 -89 30 -89 86 -84M-78 -103C-28 -108 28 -108 80 -103"/>
  <path class="hem" d="M-84 0V-13H84V0Z"/><path class="hem-red" d="${Array.from({ length: 12 }, (_, i) => `M${-84 + i * 14} 0l7 -11l7 11z`).join('')}"/>
  <path class="door" d="M-46 -13V-52H-18V-13Z"/><rect class="window" x="22" y="-52" width="34" height="26"/><path class="bars" d="M33.5 -52V-26M44.5 -52V-26"/>`;
// Someone reading in the yard, under the bulb that hangs from a pole
const reader = `
  <path class="pool" d="M2 -86L-62 4C-30 12 40 12 72 4Z"/>
  <path class="mat" d="M-60 3L58 3L68 11L-50 11Z"/>
  <path class="pole" d="M44 6V-104H2"/><path class="wire" d="M2 -104V-94"/><circle class="bulb" cx="2" cy="-88" r="6"/>
  <path class="shirt" d="M-34 2C-36 -20 -28 -34 -14 -34C-2 -34 4 -20 4 2Z"/><path class="skin" d="M-19 -40h9v9h-9z"/>
  <circle class="skin" cx="-13" cy="-48" r="11"/><path class="hair" d="M-25 -45C-28 -62 -10 -66 -3 -55C-9 -56 -17 -55 -19 -45Z"/><path class="hair" d="M-24 -52C-32 -50 -32 -36 -28 -28C-24 -34 -23 -42 -22 -47Z"/>
  <path class="legs" d="M-40 5C-34 -9 2 -10 26 -2C32 0 30 6 24 6L-36 7Z"/><path class="sleeve" d="M-16 -26C-8 -14 2 -12 12 -13"/>
  <g class="book"><path d="M6 -12L20 -9L34 -14L31 -24L19 -19L4 -22Z"/><path class="bars" d="M20 -9L19 -19"/></g>
  <g class="says"><path d="M30 -34q9 -7 6 -18"/><path d="M41 -28q16 -13 10 -33"/><path d="M52 -22q23 -19 14 -48"/></g>`;
const tower = `<path class="mast" d="M-13 0L-3 -98H3L13 0M-10 -26H10M-8 -50H8M-5 -74H5M-10 -26L8 -50M10 -26L-8 -50M-8 -50L5 -74M8 -50L-5 -74"/><circle class="beacon" cx="0" cy="-104" r="4.5"/>
  <g class="signal"><path d="M9 -112a12 12 0 0 1 0 16M-9 -112a12 12 0 0 0 0 16"/><path d="M17 -120a23 23 0 0 1 0 32M-17 -120a23 23 0 0 0 0 32"/><path d="M25 -128a35 35 0 0 1 0 48M-25 -128a35 35 0 0 0 0 48"/></g>`;

function draw(p) {
  const [w, h] = p.box, [sx, sy, sw] = p.sea, seaShape = `${waves(sx, sy, sw, 0)}L${sx + sw + 80} ${sy + 90}L${sx + 40} ${sy + 90}Z`;
  const rain = Array.from({ length: 11 }, (_, i) => `<path style="--i:${(i * 7) % 11}" d="M${-86 + i * 17} ${i % 2 * 9}l-6 17"/>`).join('');
  const flakes = Array.from({ length: 9 }, (_, i) => `<circle style="--i:${(i * 5) % 9}" cx="${-86 + i * 18}" cy="${-34 - (i % 3) * 12}" r="${2.6 + i % 2}"/>`).join('');
  const steam = [-58, -8, 44].map((x, i) => `<path style="--i:${i}" d="M${x} -8c-14 -22 14 -34 0 -58s14 -36 0 -60"/>`).join('');
  const drops = [[-60, 8], [-36, -20], [-20, 14], [0, -8], [18, 22], [34, -18], [52, 6], [-44, 34], [70, -14]].map(([x, y], i) => `<g transform="translate(${x} ${y})"><path style="--i:${i};--x:${-x * .8 - 150}px;--y:${-y - 72}px" d="${DROP}"/></g>`).join('');
  const seep = [-30, 14, 52].map((x, i) => `<g transform="translate(${x} -34)"><path style="--i:${i}" d="${DROP}"/></g>`).join('');
  return `<svg xmlns="${NS}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false"><defs>
    <pattern id="p-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(38)"><path class="tint" d="M0 0V7"/></pattern>
    <pattern id="p-fine" width="4.5" height="4.5" patternUnits="userSpaceOnUse" patternTransform="rotate(-32)"><path class="tint" d="M0 0V4.5"/></pattern>
    <pattern id="p-dots" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(20)"><circle class="dot" cx="2" cy="2" r="1.1"/></pattern>
    <pattern id="p-water" width="40" height="9" patternUnits="userSpaceOnUse"><path class="tint" d="M0 5q10 -5 20 0t20 0"/></pattern></defs>
  ${part('far', `<g ${at(p.far)}><path d="${FAR}"/><path class="dots" d="${FAR}"/></g>`, `<g ${at(p.far)}><path class="c-far" d="${FAR}"/></g>`, p.far)}
  ${part('snow', '', `<g ${at(p.far)}>${DUST.map(([x, y, a, b]) => `<ellipse class="c-snow" cx="${x}" cy="${y}" rx="${a}" ry="${b}"/>`).join('')}</g>`, [p.snow[0], p.snow[1] - 30], `<g class="flakes" ${at(p.snow)}>${flakes}</g>`)}
  <g class="tower" ${at(p.tower)}>${tower}</g>
  ${part('hill', `<g ${at(p.hill)}><path d="${HILL}"/><path class="hatch" d="${HILL}"/></g>`, `<g ${at(p.hill)}><path class="c-hill" d="${HILL}"/></g>`, p.hill)}
  ${part('sea', `<path d="${seaShape}"/><path class="water" d="${seaShape}"/>`, `<g class="drift"><path class="c-sea" d="${seaShape}"/></g><path class="crest" d="${waves(sx + 60, sy, sw, 20, 5)}"/><path class="crest slow" d="${waves(sx + 40, sy, sw, 38, 5)}"/>`, [sx + 120, sy + 20])}
  ${part('field', `<path d="${p.field}"/>`, `<path class="c-field" d="${p.field}"/>`, [p.house[0], p.house[1]])}
  ${part('river', `<path class="water" d="${p.river}"/>`, `<path class="c-river" d="${p.river}"/><path class="flow" d="${p.river.split('C').slice(0, 1)}C${p.river.split('C').slice(1, 4).join('C').replace(/L.*/, '')}"/>`, [p.hill[0] + 50 * p.hill[2], p.hill[1] - 100 * p.hill[2]])}
  ${part('tree', p.trees.map(t => `<g ${at(t)}>${tree}</g>`).join(''), p.trees.map(t => `<g class="c-tree" ${at(t)}>${tree}</g>`).join(''), p.trees[0])}
  ${part('house', `<g ${at(p.house)}>${house}</g>`, `<g class="c-house" ${at(p.house)}>${house}</g>`, [p.house[0], p.house[1] - 40])}
  ${part('pond', `<ellipse class="water" cx="${p.pond[0]}" cy="${p.pond[1]}" rx="${78 * p.pond[2]}" ry="${15 * p.pond[2]}"/>`, `<ellipse class="c-pond" cx="${p.pond[0]}" cy="${p.pond[1]}" rx="${78 * p.pond[2]}" ry="${15 * p.pond[2]}"/><g ${at(p.pond)}><ellipse class="ring" rx="22" ry="4"/><ellipse class="ring late" cx="26" cy="2" rx="18" ry="3.5"/></g>`, p.pond)}
  ${part('reader', `<g ${at(p.reader)}>${reader}</g>`, `<g class="c-reader" ${at(p.reader)}>${reader}</g>`, [p.reader[0], p.reader[1] - 40])}
  ${part('soil', `<path d="${p.soil}"/><path class="dots" d="${p.soil}"/>`, `<path class="c-soil" d="${p.soil}"/>`, [p.house[0], h - 20])}
  ${part('under', `<g ${at(p.under)}><path class="water" d="M-150 0C-120 -15 -40 -10 20 -13C90 -16 140 -10 156 2C120 16 -110 18 -150 0Z"/></g>`, `<g ${at(p.under)}><path class="c-under" d="M-150 0C-120 -15 -40 -10 20 -13C90 -16 140 -10 156 2C120 16 -110 18 -150 0Z"/></g>`, p.under, `<g class="seep" ${at(p.under)}>${seep}</g>`)}
  <g class="part vapour" data-part="vapour" ${at(p.vapour)}>${steam}</g>
  <g class="part beads" data-part="drops" ${at(p.drops)}>${drops}</g>
  <g class="part rain" data-part="rain" ${at(p.rain)}>${rain}</g>
  ${part('cloud', `<g ${at(p.cloud)}><path d="${CLOUD}"/><path class="fine" d="${CLOUD}"/></g>`, `<g ${at(p.cloud)}><path class="c-cloud" d="${CLOUD}"/></g>`, p.cloud)}
  </svg>`;
}

/** Puts the scene in a box and gives { wake, sleep, all, resize }. */
export function scene(box, still = () => false) {
  const awake = new Set();
  let shape = '', svg;
  const grow = (id, to, ms) => {
    const c = svg.querySelector(`#flood-${id} circle`);
    if (!c) return;
    cancelAnimationFrame(c.frame);
    const from = +c.getAttribute('r');
    if (!ms) return c.setAttribute('r', to);
    const start = performance.now(), step = now => {
      const u = Math.min(1, Math.max(0, (now - start) / ms)), e = to > from ? u * u * (3 - 2 * u) : u;
      c.setAttribute('r', from + (to - from) * e);
      if (u < 1) c.frame = requestAnimationFrame(step);
    };
    c.frame = requestAnimationFrame(step);
  };
  const reach = { far: 480, hill: 440, field: 1300, sea: 640, soil: 1500, tree: 1500, under: 220, house: 210, river: 330, pond: 110, cloud: 230, snow: 170, reader: 190 };
  const set = (id, on, ms) => {
    svg.querySelector(`[data-part="${id}"]`)?.classList.toggle('on', on);
    grow(id, on ? reach[id] || 0 : 0, still() ? 0 : ms);
  };
  const api = {
    wake(id, ms = 1100) { if (awake.has(id)) return; awake.add(id); set(id, true, ms); },
    sleep(ms = 500) { for (const id of awake) set(id, false, ms); awake.clear(); },
    all(ms = 900) { [...ORDER, 'reader'].forEach(id => api.wake(id, ms)); },
    resize() {
      const next = box.clientWidth / box.clientHeight < 1.35 ? 'tall' : 'wide';
      if (next === shape) return;
      shape = next; box.dataset.shape = next; box.innerHTML = draw(PLACE[next]); svg = box.firstElementChild;
      for (const id of awake) set(id, true, 0);
    },
  };
  api.resize();
  return api;
}
