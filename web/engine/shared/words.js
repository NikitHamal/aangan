// Spaced-repetition scheduling shared by web, Android and Windows. Right answers push a word further away; a miss brings it back.
export const DAY = 864e5;
export const STEPS = [0, 1, 3, 7, 16, 35];
export const LIMIT = 12;

/** Up to 12 due words, earliest due then earliest added. */
export const dueWords = (all, now = Date.now()) => all.filter(w => w.due <= now).sort((a, b) => a.due - b.due || a.at - b.at).slice(0, LIMIT);

/** Next step and due timestamp after an answer. */
export function nextReview(step, right, now = Date.now()) {
  const next = right ? Math.min(STEPS.length - 1, Math.max(0, step + 1)) : 0;
  return { step: next, due: now + (right ? STEPS[next] * DAY - DAY / 4 : 0) };
}
