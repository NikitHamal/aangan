// Roman typing: the TransliterationLM pipeline from the web, with its C++ network underneath.
#include "core.hpp"
#include "words.hpp"
#include "engines/simd_from_wasm.h"
#include "engines/tlm_gguf.hpp"

#include <map>
#include <stdexcept>

using namespace aangan;

namespace {

struct Keys final : an_handle {
    std::unique_ptr<Script> js;
    JSValue engine = JS_UNDEFINED;
    tlm::Seq2SeqModel model;
    std::map<int, std::unique_ptr<tlm::EncState>> encoded;
    int next = 1;
    std::unique_ptr<Words> words;
    std::string out;

    ~Keys() override {
        if (js) { js->enter(); JS_FreeValue(js->ctx, engine); }
    }
};

Keys* self(JSContext* ctx) { return static_cast<Keys*>(script_of(ctx)->owner); }

tlm::EncState* state(JSContext* ctx, JSValueConst v) {
    int id = 0;
    JS_ToInt32(ctx, &id, v);
    auto it = self(ctx)->encoded.find(id);
    return it == self(ctx)->encoded.end() ? nullptr : it->second.get();
}

JSValue encode(JSContext* ctx, JSValueConst, int, JSValueConst* argv) {
    Keys* k = self(ctx);
    std::vector<int32_t> ids = script_of(ctx)->copy<int32_t>(argv[0]);
    if (ids.empty()) return JS_ThrowRangeError(ctx, "nothing to read");
    k->encoded[k->next] = std::make_unique<tlm::EncState>(k->model.encode(ids.data(), int(ids.size())));
    return JS_NewInt32(ctx, k->next++);
}

JSValue release(JSContext* ctx, JSValueConst, int, JSValueConst* argv) {
    int id = 0;
    JS_ToInt32(ctx, &id, argv[0]);
    self(ctx)->encoded.erase(id);
    return JS_UNDEFINED;
}

JSValue score(JSContext* ctx, JSValueConst, int, JSValueConst* argv) {
    Script* js = script_of(ctx);
    tlm::EncState* e = state(ctx, argv[0]);
    std::vector<int32_t> ids = js->copy<int32_t>(argv[1]), offsets = js->copy<int32_t>(argv[2]);
    if (!e || offsets.size() < 2 || offsets.back() != int32_t(ids.size())) return JS_ThrowRangeError(ctx, "bad scoring call");
    std::vector<float> out(offsets.size() - 1);
    self(ctx)->model.score_flat(*e, ids.data(), offsets.data(), int(out.size()), out.data());
    return js->floats(out.data(), out.size());
}

JSValue beam(JSContext* ctx, JSValueConst, int, JSValueConst* argv) {
    tlm::EncState* e = state(ctx, argv[0]);
    int width = 5;
    JS_ToInt32(ctx, &width, argv[1]);
    if (!e) return JS_ThrowRangeError(ctx, "bad search call");
    JSValue list = JS_NewArray(ctx);
    uint32_t n = 0;
    for (const auto& r : self(ctx)->model.beam(*e, width, 34)) {
        JSValue pair = JS_NewArray(ctx);
        JS_SetPropertyUint32(ctx, pair, 0, script_of(ctx)->typed(r.ids.data(), r.ids.size() * 4, JS_TYPED_ARRAY_INT32));
        JS_SetPropertyUint32(ctx, pair, 1, JS_NewFloat64(ctx, r.score));
        JS_SetPropertyUint32(ctx, list, n++, pair);
    }
    return list;
}

// __words(kind, key): the count for kind 0, else the words that have this key, or undefined
JSValue words(JSContext* ctx, JSValueConst, int, JSValueConst* argv) {
    const Words& all = *self(ctx)->words;
    int kind = 0;
    JS_ToInt32(ctx, &kind, argv[0]);
    size_t n = 0;
    const char* key = JS_ToCStringLen(ctx, &n, argv[1]);
    if (!key) return JS_EXCEPTION;
    const std::vector<uint32_t> found = all.find(Words::Kind(kind & 3), {key, n});
    JS_FreeCString(ctx, key);
    if (found.empty()) return JS_UNDEFINED;
    const auto text = [&](uint32_t i) { const std::string_view w = all.word(i); return JS_NewStringLen(ctx, w.data(), w.size()); };
    if (kind == Words::Freq) return JS_NewInt32(ctx, all.count(found[0]));
    if (kind == Words::Snap) return text(found[0]);
    JSValue list = JS_NewArray(ctx);
    for (uint32_t i = 0; i < found.size(); i++) JS_SetPropertyUint32(ctx, list, i, text(found[i]));
    return list;
}

// The same shape as GgufSeq2Seq in the web build, over the functions above
const char* const GLUE = R"JS(
import { openKeys } from './keys.js';
const model = (vocab, cfg) => {
  const source = new Map(vocab.src.map((c, i) => [c, i])), target = new Map(vocab.tgt.map((c, i) => [c, i]));
  const lower = vocab.src.length < 50, known = new Map();
  return {
    lower, maxSrc: cfg.max_src, rev: !!cfg.rev,
    async encode(word, lang) {
      const text = lower ? word.toLowerCase() : word, ids = [source.get(`<${lang}>`)];
      for (const c of text) if (source.has(c)) ids.push(source.get(c));
      ids.length = Math.min(ids.length, cfg.max_src);
      const id = __encode(Int32Array.from(ids));
      return { id, ids, S: ids.length, word: text, lang, dispose() { __release(id); } };
    },
    async score(e, words) {
      const key = w => `${e.lang}\u0001${e.word}\u0001${w}`;
      const fresh = [...new Set(words)].filter(w => !known.has(key(w)) && [...w].length <= 32 && [...w].every(c => target.has(c)));
      if (fresh.length) {
        const ids = [], at = [0];
        for (const w of fresh) { ids.push(1, ...[...w].map(c => target.get(c)), 2); at.push(ids.length); }
        const got = __score(e.id, Int32Array.from(ids), Int32Array.from(at));
        fresh.forEach((w, i) => known.set(key(w), got[i]));
        if (known.size > 20000) known.clear(), fresh.forEach((w, i) => known.set(key(w), got[i]));
      }
      return words.map(w => known.get(key(w)) ?? -1e9);
    },
    async beam(e, width = 5) {
      return __beam(e.id, width).map(([ids, s]) => [Array.from(ids, i => vocab.tgt[i] || '').join(''), s]).filter(([w]) => w);
    },
    dispose() {},
  };
};
globalThis.startKeys = async () => {
  const files = { 'lex_ne.tsv': '', 'lex_hi.tsv': '' };
  for (const name of ['config.json', 'vocab.json', 'direct_ne.tsv']) files[name] = __text(name);
  const [freq, full, nn, snap] = [0, 1, 2, 3].map(kind => ({ get: key => __words(kind, key), has: key => __words(kind, key) !== undefined }));
  return openKeys({ files, model, words: { freq, full, nn, snap } });
};
)JS";

const char* answer(Keys* k, const char* name, const char* text, bool list) {
    try {
        Script& js = *k->js;
        js.enter();
        JSValue r = js.call(k->engine, name, {JS_NewString(js.ctx, text)});
        if (list) {
            JSValue j = JS_JSONStringify(js.ctx, r, JS_UNDEFINED, JS_UNDEFINED);
            JS_FreeValue(js.ctx, r);
            r = j;
        }
        k->out = js.str(r);
        JS_FreeValue(js.ctx, r);
        k->encoded.clear();
        return k->out.c_str();
    } catch (const std::exception& e) {
        k->error = e.what();
        return nullptr;
    }
}

}  // namespace

extern "C" {

an_handle* an_keys_open(const char* dir, char* err, int err_len) {
    try {
        auto k = std::make_unique<Keys>();
        std::vector<uint8_t> data;
        std::string why;
        if (!read_file(std::string(dir) + "/model.q8_0.gguf", data) || !k->model.load_from_buffer(data.data(), data.size(), why))
            throw std::runtime_error("the typing file is missing or damaged");
        k->js = std::make_unique<Script>(dir);
        Script& js = *k->js;
        js.owner = k.get();
        js.add("__encode", encode, 1);
        js.add("__release", release, 1);
        js.add("__score", score, 3);
        js.add("__beam", beam, 2);
        js.add("__words", words, 2);
        std::vector<uint8_t> list;
        if (!read_file(std::string(dir) + "/lex_ne.tsv", list)) throw std::runtime_error("the typing file is missing or damaged");
        k->words = std::make_unique<Words>(std::string(list.begin(), list.end()));
        js.run_module(GLUE, "glue.js");
        JSValue g = JS_GetGlobalObject(js.ctx);
        try { k->engine = js.call(g, "startKeys", {}); } catch (...) { JS_FreeValue(js.ctx, g); throw; }
        JS_FreeValue(js.ctx, g);
        JS_RunGC(js.rt);
        return k.release();
    } catch (const std::exception& e) {
        fail(err, err_len, e.what());
        return nullptr;
    }
}

const char* an_keys_convert(an_handle* h, const char* text) { return answer(static_cast<Keys*>(h), "convert", text, false); }
const char* an_keys_choices(an_handle* h, const char* word) { return answer(static_cast<Keys*>(h), "choices", word, true); }
}
