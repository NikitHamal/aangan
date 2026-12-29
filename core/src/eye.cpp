// Reading print: Glyph OCR's detector and recogniser, with the page work of the web version (shadows, line boxes, crops).
#include "core.hpp"
#include "dots.hpp"
#include "pool.hpp"

// Glyph's fast paths are written for WebAssembly SIMD. SIMDe maps them to NEON or SSE one to one.
#include "engines/simd_from_wasm.h"
#include "engines/glyph_gguf.hpp"

#include <algorithm>
#include <cmath>
#include <stdexcept>

using namespace aangan;

namespace {

struct Box { double x, y, w, h; };
using Plane = std::vector<float>;

Plane box_mean(const Plane& a, int w, int h, int r) {
    std::vector<double> sum(size_t(w + 1) * size_t(h + 1), 0.0);
    const size_t W = size_t(w) + 1;
    for (int y = 0; y < h; y++) {
        double row = 0;
        for (int x = 0; x < w; x++) {
            row += a[size_t(y) * size_t(w) + size_t(x)];
            sum[size_t(y + 1) * W + size_t(x) + 1] = sum[size_t(y) * W + size_t(x) + 1] + row;
        }
    }
    Plane out(size_t(w) * size_t(h));
    for (int y = 0; y < h; y++) {
        const size_t y0 = size_t(std::max(0, y - r)), y1 = size_t(std::min(h, y + r + 1));
        for (int x = 0; x < w; x++) {
            const size_t x0 = size_t(std::max(0, x - r)), x1 = size_t(std::min(w, x + r + 1));
            out[size_t(y) * size_t(w) + size_t(x)] =
                float((sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / double((x1 - x0) * (y1 - y0)));
        }
    }
    return out;
}

// Brightness relative to the paper around it: shadows go, paper is about 250, ink stays dark
Plane flatten(const uint8_t* rgba, int w, int h) {
    const size_t n = size_t(w) * size_t(h);
    Plane gray(n);
    for (size_t i = 0; i < n; i++) gray[i] = 0.299f * rgba[i * 4] + 0.587f * rgba[i * 4 + 1] + 0.114f * rgba[i * 4 + 2];
    const int r = std::max(12, int(std::lround(std::max(w, h) / 40.0)));
    Plane up = box_mean(gray, w, h, r);
    for (size_t i = 0; i < n; i++) up[i] = std::max(gray[i], up[i]);
    const Plane paper = box_mean(up, w, h, r);
    for (size_t i = 0; i < n; i++) gray[i] = std::max(0.0f, std::min(255.0f, gray[i] / std::max(20.0f, paper[i]) * 250.0f));
    return gray;
}

// Area-averaged crop to W x H, 0..1, with white beyond the page
Plane crop(const Plane& src, int sw, int sh, const Box& b, int W, int H) {
    Plane out(size_t(W) * size_t(H));
    const double sx = b.w / W, sy = b.h / H;
    std::vector<double> row(size_t(W), 0.0);
    for (int v = 0; v < H; v++) {
        std::fill(row.begin(), row.end(), 0.0);
        const double ya = b.y + v * sy, yb = ya + sy;
        for (int iy = int(std::floor(ya)); iy < std::max(std::floor(ya) + 1, std::ceil(yb)); iy++) {
            const double wy = std::min(yb, iy + 1.0) - std::max(ya, double(iy));
            if (wy <= 0) continue;
            const float* line = iy >= 0 && iy < sh ? src.data() + size_t(iy) * size_t(sw) : nullptr;
            for (int u = 0; u < W; u++) {
                const double xa = b.x + u * sx, xb = xa + sx;
                double sum = 0;
                for (int ix = int(std::floor(xa)); ix < std::max(std::floor(xa) + 1, std::ceil(xb)); ix++) {
                    const double wx = std::min(xb, ix + 1.0) - std::max(xa, double(ix));
                    if (wx > 0) sum += wx * (line && ix >= 0 && ix < sw ? line[ix] : 250.0f);
                }
                row[size_t(u)] += sum * wy;
            }
        }
        for (int u = 0; u < W; u++) out[size_t(v) * size_t(W) + size_t(u)] = float(row[size_t(u)] / (sx * sy * 255.0));
    }
    return out;
}

std::vector<Box> merge(std::vector<Box> a) {
    for (bool changed = true; changed;) {
        changed = false;
        std::sort(a.begin(), a.end(), [](const Box& p, const Box& q) { return p.y != q.y ? p.y < q.y : p.x < q.x; });
        for (size_t i = 0; i < a.size(); i++)
            for (size_t j = i + 1; j < a.size();) {
                Box &p = a[i], q = a[j];
                if (q.y >= p.y + p.h) break;
                const double low = std::min(p.h, q.h), high = std::max(p.h, q.h);
                const double over = std::min(p.y + p.h, q.y + q.h) - std::max(p.y, q.y);
                const double gap = std::max(p.x, q.x) - std::min(p.x + p.w, q.x + q.w);
                if (low > 0.55 * high && over > 0.6 * low && gap < 0.9 * high) {
                    const double x1 = std::max(p.x + p.w, q.x + q.w), y1 = std::max(p.y + p.h, q.y + q.h);
                    p.x = std::min(p.x, q.x);
                    p.y = std::min(p.y, q.y);
                    p.w = x1 - p.x;
                    p.h = y1 - p.y;
                    a.erase(a.begin() + long(j));
                    changed = true;
                    j = i + 1;
                } else j++;
            }
    }
    return a;
}

std::vector<Box> reading_order(std::vector<Box> a) {
    auto middle = [](const Box& b) { return b.y + b.h / 2; };
    std::sort(a.begin(), a.end(), [&](const Box& p, const Box& q) { return middle(p) < middle(q); });
    std::vector<Box> out;
    for (size_t i = 0; i < a.size();) {
        size_t j = i + 1;
        while (j < a.size() && std::fabs(middle(a[j]) - middle(a[i])) < 0.5 * a[j].h) j++;
        std::sort(a.begin() + long(i), a.begin() + long(j), [](const Box& p, const Box& q) { return p.x < q.x; });
        out.insert(out.end(), a.begin() + long(i), a.begin() + long(j));
        i = j;
    }
    return out;
}

// Boxes around the connected patches of a text map
std::vector<Box> boxes(const std::vector<float>& map, int mh, int mw, int w, int h) {
    constexpr float INK = 0.3f, SURE = 0.55f;
    const double sx = double(mw) / w, sy = double(mh) / h;
    std::vector<uint8_t> seen(map.size(), 0);
    std::vector<int> queue;
    std::vector<Box> out;
    for (int start = 0; start < mw * mh; start++) {
        if (seen[size_t(start)] || map[size_t(start)] <= INK) continue;
        queue.assign(1, start);
        seen[size_t(start)] = 1;
        int x0 = mw, y0 = mh, x1 = 0, y1 = 0;
        double total = 0;
        for (size_t q = 0; q < queue.size(); q++) {
            const int p = queue[q], y = p / mw, x = p % mw;
            total += map[size_t(p)];
            x0 = std::min(x0, x); x1 = std::max(x1, x); y0 = std::min(y0, y); y1 = std::max(y1, y);
            for (int yy = std::max(0, y - 1); yy <= std::min(mh - 1, y + 1); yy++)
                for (int xx = std::max(0, x - 1); xx <= std::min(mw - 1, x + 1); xx++) {
                    const int n = yy * mw + xx;
                    if (!seen[size_t(n)] && map[size_t(n)] > INK) { seen[size_t(n)] = 1; queue.push_back(n); }
                }
        }
        const int bw = x1 - x0 + 1, bh = y1 - y0 + 1, area = int(queue.size());
        if (bw < 3 || bh < 3 || area < 12 || total / area < SURE) continue;
        const double grow = area * 1.6 / (2.0 * (bw + bh));
        const double ax = std::max(0.0, std::floor((x0 - grow) / sx)), ay = std::max(0.0, std::floor((y0 - grow) / sy));
        const double bx = std::min(double(w), std::ceil((x0 + bw + grow) / sx)), by = std::min(double(h), std::ceil((y0 + bh + grow) / sy));
        if (bx - ax >= 6 && by - ay >= 6) out.push_back({ax, ay, bx - ax, by - ay});
    }
    return reading_order(merge(std::move(out)));
}

struct Eye final : an_handle {
    glyph::GlyphDetModel finder;
    std::vector<glyph::GlyphCoreModel> readers;  // one for each core, because a reader has its own working memory
    Pool pool{cores()};
    std::mutex turn;
    std::vector<glyph::GlyphCoreModel*> free;
    std::vector<char32_t> letters;
    double stretch = 1;
    int widest = 896;
    std::string out;
};

struct Reading { std::string text; double sure = 0, score = -1e9; };

void put(std::string& s, char32_t c) {
    if (c < 0x80) s += char(c);
    else if (c < 0x800) { s += char(0xC0 | (c >> 6)); s += char(0x80 | (c & 63)); }
    else { s += char(0xE0 | (c >> 12)); s += char(0x80 | ((c >> 6) & 63)); s += char(0x80 | (c & 63)); }
}

bool is_matra(char32_t c) { return (c >= 0x93E && c <= 0x94D); }
bool is_sign(char32_t c) { return c >= 0x901 && c <= 0x903; }
bool is_vowel(char32_t c) { return c >= 0x904 && c <= 0x914; }

// Best letter per step, skipping spellings that cannot be written, such as a vowel sign with nothing to hold it
Reading decode(const Eye& e, const std::vector<float>& d, int steps, int size) {
    Reading r;
    double sure = 0, total = 0;
    int count = 0, before = 0;
    char32_t last = ' ';
    for (int t = 0; t < steps; t++) {
        const float* row = d.data() + size_t(t) * size_t(size);
        double top = -1e30;
        for (int k = 0; k < size; k++) top = std::max(top, double(row[k]));
        double z = 0;
        for (int k = 0; k < size; k++) z += std::exp(row[k] - top);
        int best = 0;
        double value = -1e30;
        for (int k = 0; k < size; k++) {
            if (row[k] <= value) continue;
            if (k && k != before) {
                const char32_t c = e.letters[size_t(k) - 1];
                if ((is_matra(c) && (last == ' ' || is_matra(last) || is_vowel(last))) || (is_sign(c) && last == ' ')) continue;
            }
            value = row[k];
            best = k;
        }
        const double lp = value - top - std::log(z);
        total += lp;
        if (best && best != before) {
            last = e.letters[size_t(best) - 1];
            put(r.text, last);
            sure += std::exp(lp);
            count++;
        }
        before = best;
    }
    r.sure = count ? sure / count : 0;
    r.score = total / std::max(1, steps);
    const size_t a = r.text.find_first_not_of(' '), b = r.text.find_last_not_of(' ');
    r.text = a == std::string::npos ? "" : r.text.substr(a, b - a + 1);
    return r;
}

Reading read_box(const Eye& e, glyph::GlyphCoreModel& reader, const Plane& page, int w, int h, const Box& b) {
    const int high = reader.height;
    auto once = [&](const Box& c) {
        const int width = std::max(16, std::min(e.widest, int(std::lround(c.w * high / std::max(1.0, c.h) * e.stretch))));
        std::vector<float> logits;
        const Plane in = crop(page, w, h, c, width, high);
        const int steps = reader.forward(in.data(), width, logits);
        if (steps < 0) throw std::runtime_error("reading failed");
        return decode(e, logits, steps, reader.num_classes);
    };
    Reading r = once(b);
    if (r.sure < 0.94) {  // look again with more room around the line
        Reading again = once({b.x - b.h * 0.5, b.y - b.h * 0.25, b.w + b.h, b.h * 1.5});
        if (!again.text.empty() && (r.text.empty() || again.score > r.score)) r = again;
    }
    return r;
}

// A line too long for the reader is cut where a clear white column runs through it
std::vector<Box> cut(const Eye& e, const Plane& page, int w, int h, const Box& b) {
    const int most = int(b.h * e.widest / (e.readers[0].height * e.stretch));
    std::vector<Box> out;
    int left = int(std::max(0.0, b.x));
    const int end = int(std::min(double(w), b.x + b.w)), top = int(std::max(0.0, b.y)), bottom = int(std::min(double(h), b.y + b.h));
    while (most >= 20 && end - left > most && out.size() < 20) {
        int gap = -1, at = -1;
        for (int x = left + most / 2; x < std::min(end, left + most); x++) {
            bool ink = false;
            for (int y = top; y < bottom && !ink; y++) ink = page[size_t(y) * size_t(w) + size_t(x)] < 180;
            if (ink) gap = -1;
            else {
                if (gap < 0) gap = x;
                if (x - gap >= std::max(2.0, b.h * 0.08)) at = (gap + x) / 2;
            }
        }
        if (at <= left) break;
        out.push_back({double(left), b.y, double(at - left), b.h});
        left = at;
    }
    out.push_back({double(left), b.y, double(end - left), b.h});
    return out;
}

void quote(std::string& out, const std::string& s) {
    out += '"';
    for (char c : s) {
        if (c == '"' || c == '\\') out += '\\';
        out += c;
    }
    out += '"';
}

}  // namespace

static std::atomic<int> lines_read{0}, lines_found{0};

extern "C" {
int an_eye_progress(int* total) { *total = lines_found; return lines_read; }

an_handle* an_eye_open(const char* dir, char* err, int err_len) {
    try {
        auto e = std::make_unique<Eye>();
        glyph::fast_dots = best_dots();
        std::vector<uint8_t> data;
        const std::string folder = dir;
        if (!read_file(folder + "/det.f16.gguf", data) || !e->finder.load(data.data(), data.size()) ||
            !read_file(folder + "/glyph-core.q8_0.gguf", data) || (e->readers.resize(1), !e->readers[0].load(data.data(), data.size())))
            throw std::runtime_error("the reading files are missing or damaged");
        // charset.json: {"chars": "...", "geometry": {"wstretch": 1.25, "wmax": 1536, ...}}
        JSRuntime* rt = JS_NewRuntime();
        JSContext* ctx = JS_NewContext(rt);
        JSValue root = JS_ParseJSON(ctx, an_js_charset, std::strlen(an_js_charset), "charset.json");
        JSValue chars = JS_GetPropertyStr(ctx, root, "chars"), geometry = JS_GetPropertyStr(ctx, root, "geometry");
        const char* s = JS_ToCString(ctx, chars);
        for (const unsigned char* p = reinterpret_cast<const unsigned char*>(s); p && *p;) {
            char32_t c = *p++;
            int more = c >= 0xE0 ? 2 : c >= 0xC0 ? 1 : 0;
            if (more) c &= more == 2 ? 0x0F : 0x1F;
            while (more--) c = (c << 6) | (*p++ & 63);
            e->letters.push_back(c);
        }
        JSValue a = JS_GetPropertyStr(ctx, geometry, "wstretch"), b = JS_GetPropertyStr(ctx, geometry, "wmax");
        JS_ToFloat64(ctx, &e->stretch, a);
        JS_ToInt32(ctx, &e->widest, b);
        JS_FreeCString(ctx, s);
        for (JSValue v : {a, b, chars, geometry, root}) JS_FreeValue(ctx, v);
        JS_FreeContext(ctx);
        JS_FreeRuntime(rt);
        if (int(e->letters.size()) + 1 != e->readers[0].num_classes) throw std::runtime_error("the reading files do not match this version");
        e->readers.resize(size_t(cores()), e->readers[0]);
        for (auto& r : e->readers) e->free.push_back(&r);
        return e.release();
    } catch (const std::exception& x) {
        fail(err, err_len, x.what());
        return nullptr;
    }
}

const char* an_eye_read(an_handle* handle, const uint8_t* rgba, int w, int h) {
    auto* e = static_cast<Eye*>(handle);
    try {
        if (!rgba || w < 16 || h < 16 || double(w) * h > 24e6) throw std::runtime_error("the picture is too small or too large");
        double s = 1;
        if (std::max(h, w) > 1280) s = 1280.0 / std::max(h, w);
        else if (std::min(h, w) < 640) s = std::min(640.0 / std::min(h, w), 1280.0 / std::max(h, w));
        const int mh = std::max(32, int(std::lround(h * s / 32)) * 32), mw = std::max(32, int(std::lround(w * s / 32)) * 32);
        std::vector<float> in(size_t(3) * size_t(mh) * size_t(mw)), map;
        static const float MEAN[3] = {0.485f, 0.456f, 0.406f}, STD[3] = {0.229f, 0.224f, 0.225f};
        for (int y = 0; y < mh; y++) {
            const double fy = std::min(h - 1.0, std::max(0.0, (y + 0.5) * h / mh - 0.5));
            const int y0 = int(fy), y1 = std::min(h - 1, y0 + 1);
            const float wy = float(fy - y0);
            for (int x = 0; x < mw; x++) {
                const double fx = std::min(w - 1.0, std::max(0.0, (x + 0.5) * w / mw - 0.5));
                const int x0 = int(fx), x1 = std::min(w - 1, x0 + 1);
                const float wx = float(fx - x0);
                for (int c = 0; c < 3; c++) {
                    auto at = [&](int yy, int xx) { return float(rgba[(size_t(yy) * size_t(w) + size_t(xx)) * 4 + size_t(c)]); };
                    const float v = (at(y0, x0) * (1 - wx) + at(y0, x1) * wx) * (1 - wy) + (at(y1, x0) * (1 - wx) + at(y1, x1) * wx) * wy;
                    in[(size_t(c) * size_t(mh) + size_t(y)) * size_t(mw) + size_t(x)] = (v / 255 - MEAN[c]) / STD[c];
                }
            }
        }
        e->finder.share = [e](int n, const std::function<void(int, int)>& f) { e->pool.share(n, std::max(1, n / 24), f); };
        if (!e->finder.forward(in.data(), mh, mw, map)) throw std::runtime_error("finding the text failed");
        const std::vector<Box> lines = boxes(map, mh, mw, w, h);
        const Plane page = flatten(rgba, w, h);
        std::vector<Reading> read(lines.size());
        std::vector<size_t> letters(lines.size(), 0);
        std::atomic<bool> bad{false};
        lines_read = 0;
        lines_found = int(lines.size());
        e->pool.share(int(lines.size()), 1, [&](int from, int to) {
            glyph::GlyphCoreModel* reader;
            { std::lock_guard<std::mutex> l(e->turn); reader = e->free.back(); e->free.pop_back(); }
            try {
                for (int i = from; i < to; i++) for (const Box& part : cut(*e, page, w, h, lines[size_t(i)])) {
                    const Reading r = read_box(*e, *reader, page, w, h, part);
                    if (r.text.empty()) continue;
                    Reading& line = read[size_t(i)];
                    if (!line.text.empty()) line.text += ' ';
                    line.text += r.text;
                    line.sure += r.sure * double(r.text.size());
                    letters[size_t(i)] += r.text.size();
                }
            } catch (const std::exception&) { bad = true; }
            lines_read += to - from;
            std::lock_guard<std::mutex> l(e->turn);
            e->free.push_back(reader);
        });
        if (bad) throw std::runtime_error("reading failed");
        e->out = "[";
        for (size_t i = 0; i < lines.size(); i++) {
            const Box& b = lines[i];
            const Reading& line = read[i];
            if (line.text.empty()) continue;
            if (e->out.size() > 1) e->out += ',';
            char rest[96];
            std::snprintf(rest, sizeof rest, ",\"c\":%.3f,\"b\":[%d,%d,%d,%d]}", line.sure / double(std::max<size_t>(1, letters[i])), int(b.x), int(b.y), int(b.w), int(b.h));
            e->out += "{\"t\":";
            quote(e->out, line.text);
            e->out += rest;
        }
        e->out += "]";
        return e->out.c_str();
    } catch (const std::exception& x) {
        e->error = x.what();
        return nullptr;
    }
}
}
