// Lightweight core shell bridge: shared callbacks, last opened page, call state, and on-demand dock activation.
export const app = { go: () => {}, screen: () => ({ name: 'pages' }), ask: () => {}, canTranslate: async () => false };

let last = null;
export const opened = (doc, n) => { last = { id: doc.id, n }; };
export const lastPage = () => last;
export const clearOpened = id => { if (!id || last?.id === id) last = null; };

let calling = false;
export const hasCall = () => calling;
export const setCall = on => { calling = !!on; };

let wake = null, woke = false, wokeTeacher = false;
export const onWakeDock = f => { wake = f; if (woke) wake(wokeTeacher); };
export const wakeDock = kind => { woke = true; if (kind === 'teacher') wokeTeacher = true; wake?.(wokeTeacher); };
