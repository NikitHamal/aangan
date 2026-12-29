// Listening: Shrota's sound front end (80 log-mel bands, 25 ms windows every 10 ms) and its Conformer, then js/ear.js.
#include "core.hpp"
#include "engines/simd_from_wasm.h"
#include "engines/shrota_gguf.hpp"

#include <stdexcept>
#include <thread>

using namespace aangan;

namespace {

constexpr int RATE = 16000, WINDOW = 400, HOP = 160, BANDS = 80, BINS = WINDOW / 2 + 1;
constexpr double PI = 3.14159265358979323846;

struct Mel {
    std::vector<double> window, cosine, sine;
    struct Band { int first; std::vector<float> weight; };
    std::vector<Band> bands;
    std::vector<float> mean, scale;

    Mel() : window(WINDOW), cosine(WINDOW), sine(WINDOW) {
        for (int i = 0; i < WINDOW; i++) {
            const double a = 2 * PI * i / WINDOW;
            window[size_t(i)] = 0.5 - 0.5 * std::cos(a);
            cosine[size_t(i)] = std::cos(a);
            sine[size_t(i)] = -std::sin(a);
        }
        auto to_mel = [](double f) { return 2595.0 * std::log10(1.0 + f / 700.0); };
        auto to_hz = [](double m) { return 700.0 * std::pow(10.0, m / 2595.0) - 700.0; };
        const double low = to_mel(20), high = to_mel(7600);
        std::vector<double> edge(BANDS + 2);
        for (int i = 0; i < BANDS + 2; i++) edge[size_t(i)] = to_hz(low + (high - low) * i / (BANDS + 1));
        for (int b = 0; b < BANDS; b++) {
            const double l = edge[size_t(b)], c = edge[size_t(b) + 1], r = edge[size_t(b) + 2], area = 2.0 / std::max(r - l, 1e-8);
            Band band{-1, {}};
            for (int k = 0; k < BINS; k++) {
                const double f = double(k) * RATE / 2 / (BINS - 1);
                const double v = std::max(0.0, std::min((f - l) / std::max(c - l, 1e-8), (r - f) / std::max(r - c, 1e-8))) * area;
                if (v > 0) { if (band.first < 0) band.first = k; band.weight.push_back(float(v)); }
            }
            bands.push_back(std::move(band));
        }
    }

    // 400 = 16 * 25: sixteen interleaved 25-point transforms, joined by the usual twiddles
    void power(const float* x, double* out) const {
        double re[16][25], im[16][25];
        for (int s = 0; s < 16; s++)
            for (int k = 0; k < 25; k++) {
                double a = 0, b = 0;
                for (int n = 0; n < 25; n++) {
                    const int at = s + 16 * n, turn = (16 * n * k) % WINDOW;
                    const double v = x[at] * window[size_t(at)];
                    a += v * cosine[size_t(turn)];
                    b += v * sine[size_t(turn)];
                }
                re[s][k] = a;
                im[s][k] = b;
            }
        for (int k = 0; k < BINS; k++) {
            double a = 0, b = 0;
            for (int s = 0; s < 16; s++) {
                const int turn = (s * k) % WINDOW, m = k % 25;
                a += re[s][m] * cosine[size_t(turn)] - im[s][m] * sine[size_t(turn)];
                b += re[s][m] * sine[size_t(turn)] + im[s][m] * cosine[size_t(turn)];
            }
            out[k] = a * a + b * b;
        }
    }

    std::vector<float> run(const float* pcm, int samples, int& frames) const {
        std::vector<float> x(size_t(WINDOW - HOP), 0.0f);
        x.insert(x.end(), pcm, pcm + samples);
        frames = int(x.size()) >= WINDOW ? (int(x.size()) - WINDOW) / HOP + 1 : 0;
        std::vector<float> out(size_t(frames) * BANDS);
        double p[BINS];
        for (int f = 0; f < frames; f++) {
            power(x.data() + size_t(f) * HOP, p);
            for (int b = 0; b < BANDS; b++) {
                double sum = 0;
                const Band& band = bands[size_t(b)];
                for (size_t j = 0; j < band.weight.size(); j++) sum += p[size_t(band.first) + j] * band.weight[j];
                out[size_t(f) * BANDS + size_t(b)] = (float(std::log(std::max(sum, 1e-10))) - mean[size_t(b)]) * scale[size_t(b)];
            }
        }
        return out;
    }
};

struct Ear final : an_handle {
    std::unique_ptr<Script> js;
    JSValue pieces = JS_UNDEFINED;
    shrota::ConformerModel model;
    Mel mel;
    std::vector<uint8_t> heard;
    std::string text;

    ~Ear() override {
        if (js) { js->enter(); JS_FreeValue(js->ctx, pieces); }
    }
};

std::vector<float> numbers(JSContext* ctx, JSValueConst o, const char* name) {
    std::vector<float> out;
    JSValue a = JS_GetPropertyStr(ctx, o, name);
    int64_t n = 0;
    if (!JS_GetLength(ctx, a, &n))
        for (int64_t i = 0; i < n; i++) {
            JSValue v = JS_GetPropertyUint32(ctx, a, uint32_t(i));
            double d = 0;
            JS_ToFloat64(ctx, &d, v);
            JS_FreeValue(ctx, v);
            out.push_back(float(d));
        }
    JS_FreeValue(ctx, a);
    return out;
}

}  // namespace

extern "C" {

an_handle* an_ear_open(const char* dir, char* err, int err_len) {
    try {
        auto e = std::make_unique<Ear>();
        {
            std::vector<uint8_t> data;
            shrota::GGUFFile file;
            std::string why;
            if (!read_file(std::string(dir) + "/model.q8_0.gguf", data) || !file.load_buffer(data.data(), data.size(), why))
                throw std::runtime_error("the listening file is missing or damaged");
            std::vector<uint8_t>().swap(data);
            if (!e->model.load(std::move(file), why)) throw std::runtime_error(why);
        }
        e->model.set_threads(int(std::max(1u, std::min(4u, std::thread::hardware_concurrency() / 2))));
        e->js = std::make_unique<Script>(dir);
        Script& js = *e->js;
        JSContext* ctx = js.ctx;
        AN_RUN(js, ear);
        JSValue cmvn = JS_ParseJSON(ctx, an_js_cmvn, std::strlen(an_js_cmvn), "cmvn.json");
        e->mel.mean = numbers(ctx, cmvn, "mean");
        e->mel.scale = numbers(ctx, cmvn, "std");
        for (float& s : e->mel.scale) s = 1.0f / std::max(s, 1e-5f);
        JS_FreeValue(ctx, cmvn);
        JSValue tokens = JS_ParseJSON(ctx, an_js_tokenizer, std::strlen(an_js_tokenizer), "tokenizer.json");
        e->pieces = JS_GetPropertyStr(ctx, tokens, "pieces");
        JS_FreeValue(ctx, tokens);
        if (e->mel.mean.size() != BANDS || e->mel.scale.size() != BANDS) throw std::runtime_error("bad sound settings");
        return e.release();
    } catch (const std::exception& e) {
        fail(err, err_len, e.what());
        return nullptr;
    }
}

int an_ear_follow(an_handle* h, const float* pcm, int samples, const char* expected, const uint8_t** heard) {
    auto* e = static_cast<Ear*>(h);
    e->heard.clear();
    e->text.clear();
    try {
        samples = std::min(samples, 22 * RATE);
        int frames = 0;
        std::vector<float> feats = e->mel.run(pcm, samples, frames);
        std::vector<float> rows;
        int steps = 0;
        const int size = e->model.vocab_size;
        if (frames >= 16) {
            rows.resize(size_t(e->model.offline_out_len(frames)) * size_t(size));
            steps = e->model.run_offline(feats.data(), frames, rows.data());
            if (steps < 0) throw std::runtime_error("listening failed");
        }
        Script& js = *e->js;
        JSContext* ctx = js.ctx;
        js.enter();
        JSValue o = JS_NewObject(ctx);
        if (!steps) rows.assign(size_t(size), -20.0f), rows[0] = 0.0f, steps = 1;
        JS_SetPropertyStr(ctx, o, "rows", js.floats(rows.data(), size_t(steps) * size_t(size)));
        JS_SetPropertyStr(ctx, o, "steps", JS_NewInt32(ctx, steps));
        JS_SetPropertyStr(ctx, o, "size", JS_NewInt32(ctx, size));
        JS_SetPropertyStr(ctx, o, "pieces", JS_DupValue(ctx, e->pieces));
        JS_SetPropertyStr(ctx, o, "expected", JS_NewString(ctx, expected));
        JSValue g = JS_GetGlobalObject(ctx), r = JS_UNDEFINED;
        try { r = js.call(g, "followReading", {o}); } catch (...) { JS_FreeValue(ctx, g); throw; }
        JS_FreeValue(ctx, g);
        for (float x : numbers(ctx, r, "heard")) e->heard.push_back(uint8_t(x));
        JSValue t = JS_GetPropertyStr(ctx, r, "text");
        e->text = js.str(t);
        JS_FreeValue(ctx, t);
        JS_FreeValue(ctx, r);
        *heard = e->heard.data();
        return int(e->heard.size());
    } catch (const std::exception& x) {
        e->error = x.what();
        return -1;
    }
}

const char* an_ear_text(const an_handle* h) { return static_cast<const Ear*>(h)->text.c_str(); }
}
