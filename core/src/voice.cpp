// Speech: the text rules are the ones the Sakhiya web SDK runs; the sound comes from its C++ engine.
#include "core.hpp"
#include "engines/sakhiya_laya.hpp"
#include "pool.hpp"

#include <stdexcept>

using namespace aangan;

namespace {

struct Voice final : an_handle {
    std::unique_ptr<Script> js;
    JSValue speaker = JS_UNDEFINED;
    sakhiya_laya::SakhiyaLayaEngine engine;
    int threads = cores();
    std::vector<int16_t> pcm;
    std::vector<int32_t> marks;

    ~Voice() override {
        if (js) { js->enter(); JS_FreeValue(js->ctx, speaker); }
    }
};

double number(JSContext* ctx, JSValueConst o, const char* name, double other) {
    JSValue v = JS_GetPropertyStr(ctx, o, name);
    double d = other;
    if (!JS_IsNumber(v) || JS_ToFloat64(ctx, &d, v)) d = other;
    JS_FreeValue(ctx, v);
    return d;
}

std::vector<int32_t> ints(JSContext* ctx, JSValueConst array) {
    std::vector<int32_t> out;
    int64_t n = 0;
    if (JS_GetLength(ctx, array, &n) || n < 0 || n > 1 << 20) return out;
    out.resize(size_t(n));
    for (int64_t i = 0; i < n; i++) {
        JSValue v = JS_GetPropertyUint32(ctx, array, uint32_t(i));
        JS_ToInt32(ctx, &out[size_t(i)], v);
        JS_FreeValue(ctx, v);
    }
    return out;
}

JSValue synthesize(JSContext* ctx, JSValueConst, int, JSValueConst* argv) {
    Script* js = script_of(ctx);
    auto* self = static_cast<Voice*>(js->owner);
    JSValue t = JS_GetPropertyStr(ctx, argv[0], "tokens"), s = JS_GetPropertyStr(ctx, argv[0], "stress");
    std::vector<int32_t> tokens = ints(ctx, t), stress = ints(ctx, s);
    JS_FreeValue(ctx, t);
    JS_FreeValue(ctx, s);
    stress.resize(tokens.size(), 0);
    auto num = [&](const char* name, double other) { return number(ctx, argv[0], name, other); };
    sakhiya_laya::ChunkResult out;
    if (!self->engine.synthesize_chunk(tokens.data(), stress.data(), int(tokens.size()), float(num("speed", 1)),
                                       float(num("pauseScale", 1)), float(num("pitchRange", 1)), uint32_t(num("seed", 42)),
                                       int(num("hidFrom", -1)), int(num("hidTo", -1)), int(num("hidLeast", 0)), out, self->threads))
        return JS_ThrowInternalError(ctx, "speech failed");
    JSValue r = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, r, "wav", js->floats(out.wav.data(), out.wav.size()));
    JS_SetPropertyStr(ctx, r, "durations", js->typed(out.durations.data(), out.durations.size() * 4, JS_TYPED_ARRAY_INT32));
    JS_SetPropertyStr(ctx, r, "hiss", js->typed(out.hiss.data(), out.hiss.size(), JS_TYPED_ARRAY_UINT8));
    return r;
}

JSValue master(JSContext* ctx, JSValueConst, int, JSValueConst* argv) {
    size_t offset = 0, bytes = 0, unit = 0, whole = 0;
    JSValue buffer = JS_GetTypedArrayBuffer(ctx, argv[0], &offset, &bytes, &unit);
    if (JS_IsException(buffer)) return buffer;
    uint8_t* p = JS_GetArrayBuffer(ctx, &whole, buffer);
    std::vector<int32_t> ranges;
    JSValue h = JS_GetPropertyStr(ctx, argv[1], "hisses");
    int64_t n = 0;
    if (!JS_GetLength(ctx, h, &n))
        for (int64_t i = 0; i < n; i++) {
            JSValue pair = JS_GetPropertyUint32(ctx, h, uint32_t(i));
            std::vector<int32_t> two = ints(ctx, pair);
            JS_FreeValue(ctx, pair);
            if (two.size() == 2) ranges.insert(ranges.end(), two.begin(), two.end());
        }
    JS_FreeValue(ctx, h);
    auto flag = [&](const char* name) {
        JSValue v = JS_GetPropertyStr(ctx, argv[1], name);
        bool b = JS_ToBool(ctx, v) > 0;
        JS_FreeValue(ctx, v);
        return b;
    };
    const bool ok = p && unit == 4 &&
        sakhiya_laya::master_audio(reinterpret_cast<float*>(p + offset), int(bytes / 4), int(number(ctx, argv[1], "sampleRate", 24000)),
                                   ranges.data(), int(ranges.size() / 2), flag("level"), flag("cleanFloor"), flag("roomTone"),
                                   flag("isLong"), flag("clearSpeech"), flag("deess"));
    JS_FreeValue(ctx, buffer);
    return ok ? JS_UNDEFINED : JS_ThrowInternalError(ctx, "mastering failed");
}

}  // namespace

extern "C" {

an_handle* an_voice_open(const char* dir, char* err, int err_len) {
    try {
        auto v = std::make_unique<Voice>();
        std::vector<uint8_t> model;
        if (!read_file(std::string(dir) + "/model.q8_0.gguf", model) || !v->engine.load_from_buffer(model.data(), model.size()))
            throw std::runtime_error("the voice file is missing or damaged");
        v->js = std::make_unique<Script>(dir);
        Script& js = *v->js;
        js.owner = v.get();
        JSContext* ctx = js.ctx;
        AN_RUN(js, g2p); AN_RUN(js, voca); AN_RUN(js, prosody); AN_RUN(js, mixed); AN_RUN(js, tts); AN_RUN(js, voice);
        JSValue session = JS_NewObject(ctx), options = JS_NewObject(ctx);
        JS_SetPropertyStr(ctx, session, "synthesizeChunk", JS_NewCFunction(ctx, synthesize, "synthesizeChunk", 1));
        JS_SetPropertyStr(ctx, session, "masterAudio", JS_NewCFunction(ctx, master, "masterAudio", 2));
        JS_SetPropertyStr(ctx, options, "session", session);
        JS_SetPropertyStr(ctx, options, "config", JS_ParseJSON(ctx, an_js_voice_config, std::strlen(an_js_voice_config), "voice.json"));
        JS_SetPropertyStr(ctx, options, "rules", JS_ParseJSON(ctx, an_js_linguistic_rules, std::strlen(an_js_linguistic_rules), "linguistic-rules.v1.json"));
        JS_SetPropertyStr(ctx, options, "frontend", JS_NewString(ctx, "frontend.json"));
        JS_SetPropertyStr(ctx, options, "lexicon", JS_NewString(ctx, "en_lexicon.bin"));
        JSValue g = JS_GetGlobalObject(ctx);
        try { v->speaker = js.call(g, "openVoice", {options}); } catch (...) { JS_FreeValue(ctx, g); throw; }
        JS_FreeValue(ctx, g);
        return v.release();
    } catch (const std::exception& e) {
        fail(err, err_len, e.what());
        return nullptr;
    }
}

int an_voice_say(an_handle* h, const char* text, const char* lang, float rate) {
    auto* v = static_cast<Voice*>(h);
    v->pcm.clear();
    v->marks.clear();
    try {
        Script& js = *v->js;
        JSContext* ctx = js.ctx;
        js.enter();
        JSValue options = JS_NewObject(ctx);
        JS_SetPropertyStr(ctx, options, "lang", JS_NewString(ctx, lang));
        JS_SetPropertyStr(ctx, options, "rate", JS_NewFloat64(ctx, rate));
        JSValue r = js.call(v->speaker, "say", {JS_NewString(ctx, text), options});
        JSValue wav = JS_GetPropertyStr(ctx, r, "wav"), marks = JS_GetPropertyStr(ctx, r, "marks");
        std::vector<float> samples = js.copy<float>(wav);
        v->marks = ints(ctx, marks);
        JS_FreeValue(ctx, wav);
        JS_FreeValue(ctx, marks);
        JS_FreeValue(ctx, r);
        v->pcm.reserve(samples.size());
        for (float x : samples) v->pcm.push_back(int16_t(std::lrintf(std::max(-1.0f, std::min(1.0f, x)) * 32767.0f)));
        return int(v->pcm.size());
    } catch (const std::exception& e) {
        v->error = e.what();
        return -1;
    }
}

const int16_t* an_voice_pcm(const an_handle* h) { return static_cast<const Voice*>(h)->pcm.data(); }

int an_voice_marks(const an_handle* h, const int32_t** marks) {
    auto* v = static_cast<const Voice*>(h);
    *marks = v->marks.data();
    return int(v->marks.size());
}
}
