// Shared by the four engines: the handle, file reading and the script runner.
#pragma once
#include "aangan.h"

#include <cstring>
#include <memory>
#include <string>
#include <vector>

extern "C" {
#include "quickjs.h"
}

struct an_handle {
    std::string error;
    virtual ~an_handle() = default;
};

namespace aangan {

bool read_file(const std::string& path, std::vector<uint8_t>& out);
void fail(char* err, int err_len, const std::string& why);

// One small JavaScript context. Scripts come from the binary, never from a download.
class Script {
public:
    explicit Script(std::string dir);
    ~Script();
    Script(const Script&) = delete;

    void run(const char* source, size_t size, const char* name);
    void run_module(const char* source, const char* name);
    void add(const char* name, JSCFunction* fn, int args);
    void set(const char* name, JSValue value);
    // Calls object.name(args), waits for promises, and frees the arguments. Throws std::runtime_error on a script error.
    JSValue call(JSValueConst object, const char* name, std::vector<JSValue> args);
    JSValue global(const char* name);
    void enter() { JS_UpdateStackTop(rt); }  // a handle may be used from a different thread each time

    std::string str(JSValueConst v);
    JSValue floats(const float* data, size_t n);
    JSValue typed(const void* data, size_t bytes, JSTypedArrayEnum type);
    template <typename T> std::vector<T> copy(JSValueConst array);  // from a typed array

    JSContext* ctx = nullptr;
    JSRuntime* rt = nullptr;
    std::string dir;
    void* owner = nullptr;

private:
    [[noreturn]] void raise();
};

inline Script* script_of(JSContext* ctx) { return static_cast<Script*>(JS_GetContextOpaque(ctx)); }

template <typename T> std::vector<T> Script::copy(JSValueConst array) {
    size_t offset = 0, bytes = 0, unit = 0, whole = 0;
    JSValue buffer = JS_GetTypedArrayBuffer(ctx, array, &offset, &bytes, &unit);
    std::vector<T> out;
    if (!JS_IsException(buffer)) {
        const uint8_t* p = JS_GetArrayBuffer(ctx, &whole, buffer);
        if (p && unit == sizeof(T) && offset + bytes <= whole) {
            out.resize(bytes / sizeof(T));
            if (bytes) std::memcpy(out.data(), p + offset, bytes);
        }
    }
    JS_FreeValue(ctx, buffer);
    return out;
}

}  // namespace aangan

#define AN_SCRIPT(symbol) extern "C" const char an_js_##symbol[], an_js_##symbol##_end[];
AN_SCRIPT(host) AN_SCRIPT(voice) AN_SCRIPT(ear) AN_SCRIPT(keys) AN_SCRIPT(g2p) AN_SCRIPT(voca) AN_SCRIPT(prosody)
AN_SCRIPT(mixed) AN_SCRIPT(tts) AN_SCRIPT(tlm) AN_SCRIPT(voice_config) AN_SCRIPT(linguistic_rules) AN_SCRIPT(tokenizer) AN_SCRIPT(cmvn) AN_SCRIPT(charset)
AN_SCRIPT(mind) AN_SCRIPT(page) AN_SCRIPT(phrase) AN_SCRIPT(article) AN_SCRIPT(online) AN_SCRIPT(meaning) AN_SCRIPT(teacher) AN_SCRIPT(board) AN_SCRIPT(avatar)
AN_SCRIPT(draw) AN_SCRIPT(chalk) AN_SCRIPT(hand) AN_SCRIPT(pictures) AN_SCRIPT(how) AN_SCRIPT(rough) AN_SCRIPT(dagre) AN_SCRIPT(freehand)
#define AN_RUN(script, symbol) (script).run(an_js_##symbol, size_t(an_js_##symbol##_end - an_js_##symbol) - 1, #symbol)
