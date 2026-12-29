// The few browser features the shared scripts expect, for QuickJS. The browser never loads this file.
globalThis.window = globalThis.self = globalThis;
globalThis.navigator = { onLine: false, hardwareConcurrency: 1 };
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.console = { log() {}, warn() {}, error() {}, info() {}, debug() {} };
globalThis.setTimeout = () => 0;      // only used for time limits on downloads, and nothing is downloaded here
globalThis.clearTimeout = () => {};
globalThis.fetch = async name => {
  const file = String(name).split('/').pop();
  return { ok: true, json: async () => JSON.parse(__text(file)), text: async () => __text(file), arrayBuffer: async () => __bytes(file) };
};
