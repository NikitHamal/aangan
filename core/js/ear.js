// Follows a child reading a known sentence. Input is Shrota's log-probabilities, one row of `size` per 40 ms.
// Judges are kind on purpose: the model was trained on adults, so a word counts as said when either the free
// transcript has something close to it or the sounds fit it nearly as well as the best guess.
globalThis.followReading = (() => {
  const BLANK = 0, SPACE = '\u2581';
  // Spelling differences that are not heard in Nepali
  const sound = word => word.normalize('NFC').replace(/[^\u0900-\u097F]/g, '').replace(/[ीई]/g, m => (m === 'ी' ? 'ि' : 'इ'))
    .replace(/[ूऊ]/g, m => (m === 'ू' ? 'ु' : 'उ')).replace(/[शष]/g, 'स').replace(/व/g, 'ब').replace(/[ँंङञण]/g, 'न').replace(/्/g, '').replace(/ः/g, '');
  const closeness = (a, b) => {
    if (!a.length || !b.length) return 0;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return 1 - row[b.length] / Math.max(a.length, b.length);
  };
  const freely = (rows, steps, size, pieces) => {
    let text = '', before = -1;
    for (let t = 0; t < steps; t++) {
      let best = 0;
      for (let v = 1, o = t * size; v < size; v++) if (rows[o + v] > rows[o + best]) best = v;
      if (best !== before && best !== BLANK) text += pieces[best];
      before = best;
    }
    return text.replaceAll(SPACE, ' ').replace(/\s+/g, ' ').trim();
  };
  // Longest piece first, as close to the model's own spelling as a plain vocabulary allows
  const spell = (word, table, longest) => {
    const ids = [];
    for (let rest = SPACE + word; rest;) {
      let take = Math.min(longest, rest.length);
      while (take > 1 && !table.has(rest.slice(0, take))) take--;
      const id = table.get(rest.slice(0, take));
      if (id !== undefined) ids.push(id);
      rest = rest.slice(take);
    }
    return ids;
  };
  // Best placing of all the words in order (Viterbi over CTC), and per word how far it falls short of the free guess
  const fit = (rows, steps, size, words) => {
    const states = [[BLANK, -1]];
    words.forEach((ids, w) => ids.forEach(id => states.push([id, w], [BLANK, -1])));
    const n = states.length;
    if (steps < n >> 1) return words.map(() => -9);
    let score = new Float32Array(n).fill(-1e30);
    const back = new Uint8Array(steps * n);
    score[0] = rows[BLANK]; if (n > 1) score[1] = rows[states[1][0]];
    for (let t = 1; t < steps; t++) {
      const next = new Float32Array(n).fill(-1e30), o = t * size;
      for (let s = 0; s < n; s++) {
        let best = score[s], from = 0;
        if (s > 0 && score[s - 1] > best) { best = score[s - 1]; from = 1; }
        if (s > 1 && states[s][0] !== BLANK && states[s][0] !== states[s - 2][0] && score[s - 2] > best) { best = score[s - 2]; from = 2; }
        next[s] = best + rows[o + states[s][0]]; back[t * n + s] = from;
      }
      score = next;
    }
    const lost = words.map(() => 0), used = words.map(() => 0);
    for (let t = steps - 1, s = n > 1 && score[n - 2] > score[n - 1] ? n - 2 : n - 1; t >= 0; t--) {
      const w = states[s][1];
      if (w >= 0) {
        const o = t * size;
        let top = -1e30;
        for (let v = 0; v < size; v++) if (rows[o + v] > top) top = rows[o + v];
        lost[w] += rows[o + states[s][0]] - top; used[w]++;
      }
      s -= back[t * n + s];
    }
    return lost.map((l, w) => (used[w] ? l / used[w] : -9));
  };
  return ({ rows, steps, size, pieces, expected }) => {
    const table = followReading.table ??= new Map(pieces.map((p, i) => [p, i]));
    const longest = followReading.longest ??= Math.max(...pieces.map(p => p.length));
    const words = expected.split(/\s+/).filter(Boolean);
    const text = freely(rows, steps, size, pieces), said = text.split(' ').filter(Boolean).map(sound);
    const asked = words.map(w => w.normalize('NFC').replace(/[^\u0900-\u097F]|[।॥]/g, ''));
    const slips = fit(rows, steps, size, asked.map(w => (w ? spell(w, table, longest) : [])));
    // Line the free transcript up with the sentence, letting one written word match two heard ones and the reverse
    const A = asked.map(sound), n = A.length, m = said.length, best = Array.from({ length: n + 1 }, () => new Float32Array(m + 1)), way = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      const options = [[best[i - 1][j], 1], [best[i][j - 1], 2], [best[i - 1][j - 1] + closeness(A[i - 1], said[j - 1]), 3]];
      if (j > 1) options.push([best[i - 1][j - 2] + closeness(A[i - 1], said[j - 2] + said[j - 1]), 4]);
      if (i > 1) options.push([best[i - 2][j - 1] + 2 * closeness(A[i - 2] + A[i - 1], said[j - 1]) - .01, 5]);
      [best[i][j], way[i][j]] = options.reduce((a, b) => (b[0] > a[0] ? b : a));
    }
    const near = new Array(n).fill(0);
    for (let i = n, j = m; i > 0 && j > 0;) {
      const w = way[i][j];
      if (w === 1) i--;
      else if (w === 2) j--;
      else if (w === 3) { near[i - 1] = closeness(A[i - 1], said[j - 1]); i--; j--; }
      else if (w === 4) { near[i - 1] = closeness(A[i - 1], said[j - 2] + said[j - 1]); i--; j -= 2; }
      else { near[i - 1] = near[i - 2] = closeness(A[i - 2] + A[i - 1], said[j - 1]); i -= 2; j--; }
    }
    const heard = words.map((_, i) => {
      if (!asked[i]) return 100;                                   // a number or a sign: nothing to judge
      const byEar = Math.max(0, Math.min(1, 1 + slips[i] / 6));    // 0 lost is a perfect fit, 6 nats a poor one
      return Math.round(100 * Math.max(near[i], .55 * near[i] + .45 * byEar, m ? byEar - .25 : 0));
    });
    return { heard, text };
  };
})();
