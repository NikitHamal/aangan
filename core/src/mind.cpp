// The scripts that the web app runs in the browser, for the native apps.
#include "core.hpp"

#include <cstring>
#include <stdexcept>

using namespace aangan;

namespace {
struct Mind final : an_handle {
    std::unique_ptr<Script> js;
    JSValue mind = JS_UNDEFINED;
    std::string out;
    bool board = false;
    ~Mind() override { if (js) { js->enter(); JS_FreeValue(js->ctx, mind); } }
};
}  // namespace

extern "C" {
an_handle* an_mind_open(const char* dir, char* err, int err_len) {
    try {
        auto m = std::make_unique<Mind>();
        m->js = std::make_unique<Script>(dir);
        m->js->run_module(an_js_mind, "mind.js");
        m->mind = m->js->global("mind");
        return m.release();
    } catch (const std::exception& e) { fail(err, err_len, e.what()); return nullptr; }
}
const char* an_mind_ask(an_handle* h, const char* name, const char* given) {
    auto* m = static_cast<Mind*>(h);
    try {
        m->js->enter();
        if (!m->board && !std::strncmp(name, "board.", 6)) {
            m->js->run_module("import * as board from './board.js'; globalThis.board = board;", "load.js");
            m->board = true;
        }
        JSContext* c = m->js->ctx;
        JSValue r = m->js->call(m->mind, "ask", {JS_NewString(c, name), JS_NewString(c, given)});
        m->out = m->js->str(r);
        JS_FreeValue(c, r);
        return m->out.c_str();
    } catch (const std::exception& e) { m->error = e.what(); return nullptr; }
}
}
