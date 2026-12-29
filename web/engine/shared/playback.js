// Shared playback state model for Listen / Pause / Resume and automatic page advance across Web, Android and Windows.

/** Initial idle playback state. */
export const idle = () => ({ status: 'idle', cursor: null, bounded: false });

const cursorOf = (pageIndex, sentenceIndex = 0, wordIndex = 0) => ({
  pageIndex: Math.max(0, Math.floor(Number(pageIndex) || 0)),
  sentenceIndex: Math.max(0, Math.floor(Number(sentenceIndex) || 0)),
  wordIndex: Math.max(0, Math.floor(Number(wordIndex) || 0)),
});

const normalize = state => {
  if (!state || typeof state !== 'object') return idle();
  const status = state.status === 'playing' || state.status === 'paused' ? state.status : 'idle';
  if (status === 'idle') return idle();
  const c = state.cursor && typeof state.cursor === 'object'
    ? cursorOf(state.cursor.pageIndex, state.cursor.sentenceIndex, state.cursor.wordIndex)
    : cursorOf(0, 0, 0);
  return { status, cursor: c, bounded: !!state.bounded };
};

/** Pure state transition for playback: (state, event) => nextState. */
export function playback(state, event) {
  const s = normalize(state);
  if (!event || typeof event !== 'object') return s;
  switch (event.type) {
    case 'start':
      return {
        status: 'playing',
        cursor: cursorOf(event.pageIndex, event.sentenceIndex, event.wordIndex),
        bounded: !!event.bounded,
      };
    case 'progress':
      if (s.status !== 'playing') return s;
      return {
        status: 'playing',
        cursor: cursorOf(event.pageIndex, event.sentenceIndex, event.wordIndex),
        bounded: s.bounded,
      };
    case 'pause':
      if (s.status !== 'playing' || !s.cursor) return s;
      return { status: 'paused', cursor: { ...s.cursor }, bounded: s.bounded };
    case 'resume':
      if (s.status !== 'paused' || !s.cursor) return s;
      return { status: 'playing', cursor: { ...s.cursor }, bounded: s.bounded };
    case 'toggle': {
      const pageIndex = Math.max(0, Math.floor(Number(event.pageIndex) || 0));
      if (s.status === 'playing') return { status: 'paused', cursor: s.cursor ? { ...s.cursor } : cursorOf(pageIndex), bounded: s.bounded };
      if (s.status === 'paused' && s.cursor && s.cursor.pageIndex === pageIndex) return { status: 'playing', cursor: { ...s.cursor }, bounded: s.bounded };
      if (event.hasText === false) return idle();
      return { status: 'playing', cursor: cursorOf(pageIndex, 0, 0), bounded: false };
    }
    case 'pageEnded': {
      if (s.status !== 'playing') return s;
      const pageIndex = Math.max(0, Math.floor(Number(event.pageIndex) || 0));
      const pageCount = Math.max(0, Math.floor(Number(event.pageCount) || 0));
      if (s.bounded || pageIndex + 1 >= pageCount) return idle();
      return { status: 'playing', cursor: cursorOf(pageIndex + 1, 0, 0), bounded: false };
    }
    case 'ocrBlocked': {
      const pageIndex = Math.max(0, Math.floor(Number(event.pageIndex) || 0));
      return { status: 'paused', cursor: cursorOf(pageIndex, 0, 0), bounded: false };
    }
    case 'reset':
      return idle();
    default:
      return s;
  }
}

/** Primary Listen button presentation for the current playback state. */
export function buttonOf(state) {
  const s = normalize(state);
  if (s.status === 'playing') return { icon: 'pause', label: 'reader.pause', active: true };
  if (s.status === 'paused') return { icon: 'play', label: 'reader.resume', active: false };
  return { icon: 'speaker', label: 'page.listen', active: false };
}
