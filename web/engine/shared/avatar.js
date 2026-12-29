// Habre, the red panda who teaches. One drawing for all three apps: frame() gives the shapes of this moment, back to front, as
//   [fill, line, width, start x, start y, then six numbers for every curve]   on a field of 200 by 200
// fill and line are colours, "" for none. Names such as "stage" are colours of the app's theme; the app looks them up.
const FUR = '#c9572c', DEEP = '#a8421f', DARK = '#3b2019', CREAM = '#fff4e4', TIDE = '#f0b27a', RED = '#c8283f', GREEN = '#1f7a58', GOLD = '#f2b33d', PINK = '#e98a86';
const K = .5523, PI = Math.PI, sin = Math.sin, cos = Math.cos;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const MOODS = {  //         ears  open  lookX lookY tilt  brow  smile lean  paw   book
  asleep:    { ears: -14, open: 0, x: 0, y: .3, tilt: 7, brow: 0, smile: .5, lean: 5, paw: 0, book: 0 },
  idle:      { ears: 0, open: 1, x: 0, y: 0, tilt: 0, brow: 0, smile: .8, lean: 0, paw: 0, book: 0 },
  listening: { ears: 10, open: 1.06, x: 0, y: -.05, tilt: -4, brow: .5, smile: .7, lean: -2, paw: 0, book: 0 },
  hearing:   { ears: 15, open: 1.12, x: 0, y: 0, tilt: -8, brow: .9, smile: .6, lean: -4, paw: 0, book: 0 },
  thinking:  { ears: -3, open: .92, x: .75, y: -.8, tilt: 6, brow: .7, smile: .2, lean: 1, paw: 1, book: 0 },
  speaking:  { ears: 3, open: 1, x: 0, y: 0, tilt: 0, brow: .3, smile: 1, lean: -1, paw: 0, book: 0 },
  working:   { ears: -4, open: .86, x: -.1, y: .95, tilt: 2, brow: -.3, smile: .4, lean: 3, paw: 0, book: 1 },
  happy:     { ears: 8, open: -1, x: 0, y: 0, tilt: -5, brow: .8, smile: 1.4, lean: -5, paw: 2, book: 0 },
};
const SAME = { connecting: 'asleep', again: 'asleep', over: 'asleep', muted: 'idle', writing: 'speaking' };
const STAGE = { listening: 'listen', hearing: 'listen', thinking: 'think', working: 'think', speaking: 'speak', writing: 'speak', happy: 'happy' };

export function makeAvatar() {
  let time = 0, blink = 2.5, glance = 1.5, gx = 0, gy = 0, mouth = 0, wide = .5, pulse = 0, twitch = 0, twitchAt = 4, turn = 0;
  const pose = { ...MOODS.asleep }, speed = Object.fromEntries(Object.keys(pose).map(k => [k, 0]));

  /** dt in seconds; mood is the state of a call or a chat; loud and bright, 0 to 1, follow the voice that is heard; still keeps it calm. */
  return function frame(dt, { mood = 'idle', loud = 0, bright = .5, still = false } = {}) {
    dt = clamp(dt, 0, .05); time += dt;
    const goal = MOODS[SAME[mood] || mood] || MOODS.idle, awake = goal !== MOODS.asleep;
    for (const k in pose) {
      if (still) { pose[k] = goal[k]; continue; }
      const stiff = k === 'ears' ? 190 : k === 'open' ? 150 : 90;  // a spring each, a little loose, so that nothing stops dead
      speed[k] += ((goal[k] - pose[k]) * stiff - speed[k] * 2 * Math.sqrt(stiff) * .62) * dt; pose[k] += speed[k] * dt;
    }
    const talk = mood === 'speaking' || mood === 'happy' ? clamp(loud * 1.35, 0, 1) : 0;
    mouth += (talk - mouth) * (1 - Math.exp(-dt * (talk > mouth ? 34 : 16)));
    wide += (bright - wide) * (1 - Math.exp(-dt * 14));
    const near = mood === 'hearing' || mood === 'listening' || mood === 'speaking' || mood === 'happy' ? loud : 0;
    pulse += (near - pulse) * (1 - Math.exp(-dt * (near > pulse ? 18 : 5)));
    if ((blink -= dt) < -.16) blink = 1.8 + Math.random() * 3.6;
    if ((glance -= dt) < 0) { glance = .8 + Math.random() * 2.6; const far = mood === 'speaking' ? .35 : .55; gx = Math.random() < .55 ? 0 : (Math.random() - .5) * 2 * far; gy = Math.random() < .6 ? 0 : (Math.random() - .5) * far; }
    if ((twitchAt -= dt) < 0) { twitchAt = 3 + Math.random() * 5; twitch = 1; } twitch *= Math.exp(-dt * 9);
    turn += ((awake ? gx : 0) - turn) * (1 - Math.exp(-dt * 9));

    const t = still ? 0 : time, shut = still ? 0 : awake && blink < 0 ? 1 - Math.abs(blink + .08) / .08 : 0;
    const breath = sin(t * (awake ? 2 : 1.3)), bob = still ? 0 : mouth * 2.6 + breath * .9, out = [];
    // Drawing: everything is points and curves, moved by the frame that is set
    let m = [1, 0, 0, 1, 0, 0];
    const at = (x, y) => [Math.round((m[0] * x + m[2] * y + m[4]) * 10) / 10, Math.round((m[1] * x + m[3] * y + m[5]) * 10) / 10];
    const place = (x, y, turned = 0, f, sx = 1, sy = 1) => { const o = m, a = turned * PI / 180, c = cos(a), s = sin(a), n = [c * sx, s * sx, -s * sy, c * sy, x, y]; m = [o[0] * n[0] + o[2] * n[1], o[1] * n[0] + o[3] * n[1], o[0] * n[2] + o[2] * n[3], o[1] * n[2] + o[3] * n[3], o[0] * x + o[2] * y + o[4], o[1] * x + o[3] * y + o[5]]; f(); m = o; };
    const put = (fill, line, width, p) => { const d = [fill, line, width]; for (let i = 0; i < p.length; i += 2) d.push(...at(p[i], p[i + 1])); out.push(d); };
    const oval = (x, y, rx, ry, fill, line = '', width = 0) => put(fill, line, width, [x + rx, y, x + rx, y + K * ry, x + K * rx, y + ry, x, y + ry, x - K * rx, y + ry, x - rx, y + K * ry, x - rx, y, x - rx, y - K * ry, x - K * rx, y - ry, x, y - ry, x + K * rx, y - ry, x + rx, y - K * ry, x + rx, y]);
    /** A soft closed shape through points, or an open line when shut is false. */
    const soft = (p, fill, line = '', width = 0, closed = true, tension = 6) => {
      const n = p.length / 2, q = i => (closed ? (i + n) % n : clamp(i, 0, n - 1)) * 2, d = [p[0], p[1]];
      for (let i = 0; i < (closed ? n : n - 1); i++) { const [a, b, c, e] = [q(i - 1), q(i), q(i + 1), q(i + 2)]; d.push(p[b] + (p[c] - p[a]) / tension, p[b + 1] + (p[c + 1] - p[a + 1]) / tension, p[c] - (p[e] - p[b]) / tension, p[c + 1] - (p[e + 1] - p[b + 1]) / tension, p[c], p[c + 1]); }
      put(fill, line, width, d);
    };
    const sharp = (p, fill) => { const d = [p[0], p[1]]; for (let i = 2; i <= p.length; i += 2) { const j = i % p.length; d.push(p[i - 2], p[i - 1], p[j], p[j + 1], p[j], p[j + 1]); } put(fill, '', 0, d); };

    // The ground behind: a round field whose edge answers the voice
    const edge = [];
    for (let i = 0; i < 20; i++) { const a = i / 20 * 2 * PI, r = 86 + (still ? 0 : breath * .8 + pulse * (5 + 6 * sin(a * 3 + t * 5) * cos(a * 2 - t * 3.4))); edge.push(100 + r * cos(a), 104 + r * sin(a)); }
    const stage = STAGE[mood] || 'rest';
    if (pulse > .02 && !still) { const r = 87 + pulse * 11; oval(100, 104, r, r, stage + '-far'); }
    soft(edge, stage);

    // Tail, with its rings, swaying behind
    const sway = still ? 0 : sin(t * (awake ? 1.7 : .8)) * (awake ? 7 : 3), tail = u => { const a = -.35 + u * 2.15; return [144 + 38 * sin(a) + sway * u * u * .8, 164 - 60 * u + 9 * cos(a * 1.4) + sway * u * .3]; };
    const across = u => { const [x, y] = tail(u), [a, b] = tail(u + .02), l = Math.hypot(a - x, b - y) || 1, w = 13.4 - u * 1.5; return [x, y, -(b - y) / l * w, (a - x) / l * w]; };
    const band = (a, b, colour) => { const one = [], two = []; for (let i = 0; i <= 5; i++) { const [x, y, dx, dy] = across(a + (b - a) * i / 5); one.push(x + dx, y + dy); two.unshift(x - dx, y - dy); } sharp([...one, ...two], colour); };
    band(.07, 1, FUR); for (const u of [.2, .43, .66]) band(u, u + .11, TIDE);
    { const [x, y] = tail(1), [p, q] = tail(.84); soft([x, y - .1, p, q], '', DARK, 24.6, false); }

    // Body, following the round field at the bottom
    const lean = pose.lean, body = [62, 150 + lean * .6, 78, 137 + lean, 100, 134 + lean, 122, 137 + lean, 138, 150 + lean * .6, 146, 168];
    for (let i = 0; i <= 6; i++) { const a = (.33 + i / 6 * .34) * PI; body.push(100 + 85.5 * cos(a), 104 + 85.5 * sin(a)); } body.push(54, 168);
    soft(body, FUR);
    soft([82, 142 + lean, 100, 139 + lean, 118, 142 + lean, 122, 164, 114, 184, 100, 188.5, 86, 184, 78, 164], DARK);
    // Arms: one resting, one that thinks, waves or holds a book
    const paw = clamp(pose.paw, 0, 1), wave = clamp(pose.paw - 1, 0, 1), book = clamp(pose.book, 0, 1), flap = still ? 0 : sin(t * 11) * 9 * wave;
    if (!(book > .5)) soft([66, 152, 63, 164, 72, 174], '', DARK, 17, false);

    // Head
    place(100 + turn * 1.4, 128 + lean - bob, pose.tilt + (still ? 0 : sin(t * 1.1) * .8 + sin(t * 6.3) * mouth * 1.4), () => {
      const g = turn * 5 + pose.x * 2.4, h = pose.y * 2;   // features slide a little over the round head
      for (const s of [-1, 1]) place(s * 40, -66, s * (30 - pose.ears * .9 + (s > 0 ? twitch * 16 * sin(time * 30) : 0)), () => {
        soft([-17, 14, -15, -8, -5, -21, 5, -21, 15, -8, 17, 14], CREAM);
        soft([-11, 14, -9.5, -4, -2.5, -13, 2.5, -13, 9.5, -4, 11, 14], DARK);
      });
      soft([-56, -26, -51, -50, -30, -66, 0, -71, 30, -66, 51, -50, 56, -26, 48, -4, 27, 9, 0, 12, -27, 9, -48, -4], FUR);
      // Topi, a band of Dhaka weave
      place(g * .3, -58, 0, () => {
        soft([-35, 3, -32, -20, -23, -35, 2, -38, 23, -32, 32, -18, 35, 3, 18, 8, 0, 9.5, -18, 8], CREAM, '', 0, true, 7);
        for (let i = -3; i <= 3; i++) { const x = i * 9.6, y = 6 - x * x * .0032, c = i % 2 ? GREEN : RED; sharp([x - 4.6, y - 3, x, y - 13, x + 4.6, y - 3], c); sharp([x - 4.6, y - 15, x, y - 24, x + 4.6, y - 15], i % 2 ? RED : DARK); if (i > -3 && i < 3) sharp([x - 2.3, y - 28, x, y - 32, x + 2.3, y - 28], GOLD); }
        soft([-35, 3, -18, 8, 0, 9.5, 18, 8, 35, 3], '', DARK, 3, false);
      });
      // Face: pale cheeks and brows, dark tears
      for (const s of [-1, 1]) {
        soft([s * 53, -20, s * 40, -21, s * 29, -9, s * 30, 5, s * 43, -2, s * 52, -12], CREAM);
        soft([s * 24 + g, -23 + h, s * 34 + g, -20 + h, s * 35 + g * .7, -4, s * 27 + g * .5, 6, s * 21 + g * .6, -4], DEEP);
        const lift = pose.brow * 4;
        place(s * 25 + g, -44 - lift + h * .5, s * (8 - pose.brow * 5), () => oval(0, 0, 10.5, 6, CREAM));
      }
      soft([-23 + g, -8 + h, -11 + g, -19 + h, 0 + g, -21 + h, 11 + g, -19 + h, 23 + g, -8 + h, 17 + g, 6, 0 + g * .8, 9.5 + mouth * 4, -17 + g, 6], CREAM);
      // Eyes
      const lid = clamp(pose.open, 0, 1.2) * (1 - shut);
      for (const s of [-1, 1]) {
        const x = s * 24 + g, y = -27 + h;
        if (pose.open < -.3) soft([x - 7, y + 2, x, y - 5, x + 7, y + 2], '', DARK, 4, false);
        else if (lid < .16) soft([x - 7.5, y, x, y + 3.6, x + 7.5, y], '', DARK, 4, false);
        else {
          oval(x, y, 8, 9.8 * lid, DARK);
          const lx = turn * 1.6 + pose.x * 2.6, ly = gy * 1.4 + pose.y * 3;
          oval(x + 2.4 + lx, y - 3.4 * lid + ly * lid, 2.9, 2.9 * Math.min(1, lid), '#ffffff'); oval(x - 2.6 + lx, y + 3.6 * lid + ly * lid * .6, 1.3, 1.3 * Math.min(1, lid), '#ffffff');
        }
      }
      // Nose and mouth
      const my = -2.5 + h, open = mouth;
      if (open > .05) {
        const w = 6 + wide * 4.6 + open * 2, d = 2.5 + open * 11;
        soft([g - w, my, g, my - 1.2, g + w, my, g + w * .72, my + d * .72, g, my + d, g - w * .72, my + d * .72], '#7a2430');
        if (d > 6) soft([g - w * .5, my + d * .72, g, my + d * .52, g + w * .5, my + d * .72, g, my + d * .95], PINK);
      } else { const w = 8 * (.7 + pose.smile * .3), c = 3.2 * pose.smile; put('', DARK, 2.6, [g - w, my - c * .25, g - w * .85, my + c * 1.35, g - w * .12, my + c * 1.45, g, my - .5, g + w * .12, my + c * 1.45, g + w * .85, my + c * 1.35, g + w, my - c * .25]); }
      soft([g - 6.4, -14.5 + h, g, -16.5 + h, g + 6.4, -14.5 + h, g + 3, -8.6 + h, g, -7 + h, g - 3, -8.6 + h], DARK);
    });

    // In front of the head: the arm that moves, and the book
    if (book > .5) {
      const y = 194 - book * 32 + breath;
      sharp([58, y, 99, y + 6, 99, y + 32, 60, y + 24], GREEN); sharp([142, y, 101, y + 6, 101, y + 32, 140, y + 24], GREEN);
      sharp([63, y - 3, 99.5, y + 3, 99.5, y + 26, 64, y + 19], '#ffffff'); sharp([137, y - 3, 100.5, y + 3, 100.5, y + 26, 136, y + 19], '#ffffff');
      for (let i = 0; i < 3; i++) { const u = clamp(((t * .8) % 1.6) * 3 - i, 0, 1), yy = y + 5 + i * 5.4; if (u > .02) soft([107, yy + 1.4, 107 + 24 * u, yy + 1.4 - 4 * u], '', TIDE, 2, false); soft([69, yy - 2.6, 93, yy + 1.4], '', TIDE, 2, false); }
      oval(60, y + 14, 8.5, 9.5, DARK); oval(140, y + 14 + (still ? 0 : sin(t * 9) * 1.3), 8.5, 9.5, DARK);
    } else {
      const x = 128 - paw * 9 + wave * 33 + flap * .8, y = 174 - paw * 34 - wave * 42;
      soft([134, 152, 139 + paw * 5 + wave * 8, 164 - paw * 6 - wave * 12, x, y], '', DARK, 17, false);
      if (wave > .4) { oval(x, y - 1, 10.5, 10.5, DARK); oval(x, y + 1.5, 4.6, 4, PINK); for (const s of [-1, 0, 1]) oval(x + s * 5.4, y - 5 + Math.abs(s) * 1.6, 1.9, 2.1, PINK); }
    }
    if (mood === 'thinking' && !still) for (let i = 0; i < 3; i++) { const u = (t * 1.1 - i * .22) % 1.4, s = u > 0 && u < 1 ? sin(u * PI) : 0; oval(150 + i * 13, 52 - i * 10, 3 + s * 2.4, 3 + s * 2.4, 'mark'); }
    if (SAME[mood] === 'asleep' && mood !== 'over' && !still) for (let i = 0; i < 3; i++) { const u = (t * .42 + i / 3) % 1, a = sin(u * PI), x = 150 + u * 22, y = 66 - u * 40, z = 3 + u * 5; if (a > .15) soft([x, y, x + z * 2 * .9, y, x, y + z * 1.6, x + z * 1.8, y + z * 1.6], '', 'mark', 2.6 * a, false, 60); }
    return out;
  };
}
