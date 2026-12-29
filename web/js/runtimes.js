// Runtime files each downloaded tool needs to run offline: workers, helpers, metadata, and WASM engines.
// Shared as plain JS by both web/sw.js (importScripts) and web/js/tools.js (side-effect import).
globalThis.TOOL_RUNTIME_CACHE = 'tools-runtime-1';
globalThis.TOOL_RUNTIMES = {
  voice: [
    'js/tools/voice-worker.js',
    'engine/sakhiya/gguf_session.js',
    'engine/sakhiya/g2p.js',
    'engine/sakhiya/voca_frontend.js',
    'engine/sakhiya/prosody.js',
    'engine/sakhiya/mixed.js',
    'engine/sakhiya/tts.js',
    'engine/sakhiya/wasm/sakhiya_laya_wasm.js',
    'engine/sakhiya/wasm/sakhiya_laya_wasm.wasm',
    'engine/sakhiya/wasm/sakhiya_laya_wasm_relaxed.js',
    'engine/sakhiya/wasm/sakhiya_laya_wasm_relaxed.wasm',
    'engine/shared/voice.js',
    'engine/shared/voice.json',
  ],
  ear: [
    'js/tools/ear-worker.js',
    'engine/shrota/js/gguf_session.js',
    'engine/shrota/js/features.js',
    'engine/shrota/wasm/shrota_wasm.js',
    'engine/shrota/wasm/shrota_wasm.wasm',
    'engine/shared/ear.js',
    'engine/shared/cmvn.json',
    'engine/shared/tokenizer.json',
  ],
  eye: [
    'js/tools/eye-worker.js',
    'engine/glyph/glyph_wasm.js',
    'engine/glyph/glyph_wasm.wasm',
    'engine/shared/charset.json',
  ],
  keys: [
    'js/tools/keys-worker.js',
    'engine/tlm/js/gguf-session.js',
    'engine/tlm/wasm/tlm_wasm.js',
    'engine/tlm/wasm/tlm_wasm.wasm',
    'engine/shared/keys.js',
    'engine/shared/tlm.js',
  ],
  'ne-en': [
    'js/tools/translate-worker.js',
    'engine/onnx/ort.wasm.min.mjs',
    'engine/onnx/ort-wasm-simd-threaded.mjs',
  ],
  'en-ne': [
    'js/tools/translate-worker.js',
    'engine/onnx/ort.wasm.min.mjs',
    'engine/onnx/ort-wasm-simd-threaded.mjs',
  ],
  dict: [],
};
