#include "core.hpp"

#include <cstdio>
#include <stdexcept>

#ifdef _WIN32
#include <windows.h>
#endif

namespace aangan {

bool read_file(const std::string& path, std::vector<uint8_t>& out) {
#ifdef _WIN32
    int n = MultiByteToWideChar(CP_UTF8, 0, path.c_str(), -1, nullptr, 0);
    std::wstring wide(size_t(n > 0 ? n : 1), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, path.c_str(), -1, &wide[0], n);
    FILE* f = _wfopen(wide.c_str(), L"rb");
#else
    FILE* f = std::fopen(path.c_str(), "rb");
#endif
    if (!f) return false;
    std::fseek(f, 0, SEEK_END);
    long size = std::ftell(f);
    std::fseek(f, 0, SEEK_SET);
    bool ok = size >= 0;
    if (ok) {
        out.resize(size_t(size));
        ok = size == 0 || std::fread(out.data(), 1, size_t(size), f) == size_t(size);
    }
    std::fclose(f);
    return ok;
}

void fail(char* err, int err_len, const std::string& why) {
    if (err && err_len > 0) std::snprintf(err, size_t(err_len), "%s", why.c_str());
}

static JSValue js_bytes(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    Script* s = script_of(ctx);
    std::vector<uint8_t> data;
    std::string name = argc ? s->str(argv[0]) : "";
    if (name.find_first_of("/\\") != std::string::npos || !read_file(s->dir + "/" + name, data))
        return JS_ThrowReferenceError(ctx, "missing file %s", name.c_str());
    return JS_NewArrayBufferCopy(ctx, data.data(), data.size());
}

static JSValue js_text(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
    Script* s = script_of(ctx);
    std::vector<uint8_t> data;
    std::string name = argc ? s->str(argv[0]) : "";
    if (name.find_first_of("/\\") != std::string::npos || !read_file(s->dir + "/" + name, data))
        return JS_ThrowReferenceError(ctx, "missing file %s", name.c_str());
    return JS_NewStringLen(ctx, reinterpret_cast<const char*>(data.data()), data.size());
}

// Scripts may only import each other, and all of them ship in the binary.
static JSModuleDef* load_module(JSContext* ctx, const char* name, void*) {
    static const struct { const char *name, *begin, *end; } known[] = {
        {"tlm.js", an_js_tlm, an_js_tlm_end}, {"keys.js", an_js_keys, an_js_keys_end}, {"page.js", an_js_page, an_js_page_end}, {"playback.js", an_js_playback, an_js_playback_end},
        {"phrase.js", an_js_phrase, an_js_phrase_end}, {"article.js", an_js_article, an_js_article_end}, {"online.js", an_js_online, an_js_online_end}, {"meaning.js", an_js_meaning, an_js_meaning_end},
        {"teacher.js", an_js_teacher, an_js_teacher_end}, {"board.js", an_js_board, an_js_board_end}, {"avatar.js", an_js_avatar, an_js_avatar_end},
        {"draw.js", an_js_draw, an_js_draw_end}, {"chalk.js", an_js_chalk, an_js_chalk_end}, {"hand.js", an_js_hand, an_js_hand_end},
        {"pictures.js", an_js_pictures, an_js_pictures_end}, {"how.js", an_js_how, an_js_how_end}, {"rough.js", an_js_rough, an_js_rough_end}, {"dagre.js", an_js_dagre, an_js_dagre_end}, {"freehand.js", an_js_freehand, an_js_freehand_end}};
    const char *begin = nullptr, *end = nullptr;
    for (const auto& k : known) if (std::strcmp(name + (std::strncmp(name, "./", 2) ? 0 : 2), k.name) == 0) { begin = k.begin; end = k.end - 1; }
    if (!begin) { JS_ThrowReferenceError(ctx, "no module %s", name); return nullptr; }
    JSValue f = JS_Eval(ctx, begin, size_t(end - begin), name, JS_EVAL_TYPE_MODULE | JS_EVAL_FLAG_COMPILE_ONLY);
    if (JS_IsException(f)) return nullptr;
    auto* m = static_cast<JSModuleDef*>(JS_VALUE_GET_PTR(f));
    JS_FreeValue(ctx, f);
    return m;
}

Script::Script(std::string folder) : dir(std::move(folder)) {
    rt = JS_NewRuntime();
    if (!rt) throw std::runtime_error("out of memory");
    JS_SetMaxStackSize(rt, 768 * 1024);
    JS_SetModuleLoaderFunc(rt, nullptr, load_module, nullptr);
    ctx = JS_NewContext(rt);
    if (!ctx) { JS_FreeRuntime(rt); throw std::runtime_error("out of memory"); }
    JS_SetContextOpaque(ctx, this);
    add("__bytes", js_bytes, 1);
    add("__text", js_text, 1);
    AN_RUN(*this, host);
}

Script::~Script() {
    enter();
    JS_FreeContext(ctx);
    JS_FreeRuntime(rt);
}

void Script::raise() {
    JSValue e = JS_GetException(ctx);
    std::string why = str(e);
    JSValue stack = JS_GetPropertyStr(ctx, e, "stack");
    if (JS_IsString(stack)) why += " " + str(stack);
    JS_FreeValue(ctx, stack);
    JS_FreeValue(ctx, e);
    throw std::runtime_error(why);
}

void Script::run(const char* source, size_t size, const char* name) {
    JSValue v = JS_Eval(ctx, source, size, name, JS_EVAL_TYPE_GLOBAL);
    if (JS_IsException(v)) raise();
    JS_FreeValue(ctx, v);
}

void Script::run_module(const char* source, const char* name) {
    JSValue v = JS_Eval(ctx, source, std::strlen(source), name, JS_EVAL_TYPE_MODULE);
    if (JS_IsException(v)) raise();
    JSContext* c;
    while (JS_ExecutePendingJob(rt, &c) > 0) {}
    if (JS_PromiseState(ctx, v) == JS_PROMISE_REJECTED) {
        JSValue why = JS_PromiseResult(ctx, v);
        JS_FreeValue(ctx, v);
        JS_Throw(ctx, why);
        raise();
    }
    JS_FreeValue(ctx, v);
}

void Script::add(const char* name, JSCFunction* fn, int args) { set(name, JS_NewCFunction(ctx, fn, name, args)); }

void Script::set(const char* name, JSValue value) {
    JSValue g = JS_GetGlobalObject(ctx);
    JS_SetPropertyStr(ctx, g, name, value);
    JS_FreeValue(ctx, g);
}

JSValue Script::global(const char* name) {
    JSValue g = JS_GetGlobalObject(ctx), v = JS_GetPropertyStr(ctx, g, name);
    JS_FreeValue(ctx, g);
    return v;
}

JSValue Script::call(JSValueConst object, const char* name, std::vector<JSValue> args) {
    enter();
    JSValue f = JS_GetPropertyStr(ctx, object, name);
    JSValue v = JS_Call(ctx, f, object, int(args.size()), args.data());
    JS_FreeValue(ctx, f);
    for (JSValue a : args) JS_FreeValue(ctx, a);
    if (JS_IsException(v)) raise();
    JSContext* c;
    int more;
    while ((more = JS_ExecutePendingJob(rt, &c)) > 0) {}
    if (more < 0) { JS_FreeValue(ctx, v); raise(); }
    const JSPromiseStateEnum state = JS_PromiseState(ctx, v);
    if (state == JS_PROMISE_FULFILLED || state == JS_PROMISE_REJECTED) {
        JSValue result = JS_PromiseResult(ctx, v);
        JS_FreeValue(ctx, v);
        if (state == JS_PROMISE_REJECTED) { JS_Throw(ctx, result); raise(); }
        return result;
    }
    if (state == JS_PROMISE_PENDING) { JS_FreeValue(ctx, v); throw std::runtime_error("the script did not finish"); }
    return v;
}

std::string Script::str(JSValueConst v) {
    size_t n = 0;
    const char* s = JS_ToCStringLen(ctx, &n, v);
    if (!s) { JS_FreeValue(ctx, JS_GetException(ctx)); return ""; }
    std::string out(s, n);
    JS_FreeCString(ctx, s);
    return out;
}

JSValue Script::typed(const void* data, size_t bytes, JSTypedArrayEnum type) {
    JSValue buffer = JS_NewArrayBufferCopy(ctx, static_cast<const uint8_t*>(data), bytes);
    JSValue args[3] = {buffer, JS_UNDEFINED, JS_UNDEFINED};  // it reads the offset and length even when argc is 1
    JSValue view = JS_NewTypedArray(ctx, 3, args, type);
    JS_FreeValue(ctx, buffer);
    return view;
}

JSValue Script::floats(const float* data, size_t n) { return typed(data, n * sizeof(float), JS_TYPED_ARRAY_FLOAT32); }

}  // namespace aangan

extern "C" {
void an_close(an_handle* h) { delete h; }
const char* an_error(const an_handle* h) { return h ? h->error.c_str() : "not open"; }
}
