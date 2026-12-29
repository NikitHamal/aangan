// IndicTrans2 (200M, 8 bit) without a framework: the same weights that the web app gives to ONNX Runtime.
// The first opening turns the matrices around, so that a row can be multiplied in one sweep, and keeps them in fast.bin.
#include "core.hpp"
#include "pool.hpp"
#include "engines/simd_from_wasm.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <sstream>
#include <stdexcept>
#include <unordered_map>

#ifdef _WIN32
#include <windows.h>
#else
#include <fcntl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
#endif
#if defined(__SSE2__)
#include <immintrin.h>
#elif defined(__ARM_NEON)
#include <arm_neon.h>
#if defined(__aarch64__) && defined(__linux__)
#include <sys/auxv.h>
#endif
#endif

using namespace aangan;

namespace {

constexpr int D = 512, FF = 2048, HEADS = 8, HEAD = 64, LAYERS = 18, LONGEST = 256;

// ---- files ----
struct Mapped {
    const uint8_t* data = nullptr;
    size_t size = 0;
    Mapped() = default;
    Mapped(const Mapped&) = delete;
    bool open(const std::string& path) {
#ifdef _WIN32
        int n = MultiByteToWideChar(CP_UTF8, 0, path.c_str(), -1, nullptr, 0);
        std::wstring wide(size_t(n > 0 ? n : 1), L'\0');
        MultiByteToWideChar(CP_UTF8, 0, path.c_str(), -1, &wide[0], n);
        HANDLE f = CreateFileW(wide.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, 0, nullptr);
        if (f == INVALID_HANDLE_VALUE) return false;
        LARGE_INTEGER s;
        GetFileSizeEx(f, &s);
        HANDLE m = CreateFileMappingW(f, nullptr, PAGE_READONLY, 0, 0, nullptr);
        CloseHandle(f);
        if (!m) return false;
        data = static_cast<const uint8_t*>(MapViewOfFile(m, FILE_MAP_READ, 0, 0, 0));
        CloseHandle(m);
        size = size_t(s.QuadPart);
        return data != nullptr;
#else
        const int f = ::open(path.c_str(), O_RDONLY | O_CLOEXEC);
        struct stat s;
        if (f < 0) return false;
        void* p = fstat(f, &s) || !s.st_size ? MAP_FAILED : mmap(nullptr, size_t(s.st_size), PROT_READ, MAP_SHARED, f, 0);
        ::close(f);
        if (p == MAP_FAILED) return false;
        data = static_cast<const uint8_t*>(p);
        size = size_t(s.st_size);
        return true;
#endif
    }
    void close() {
        if (!data) return;
#ifdef _WIN32
        UnmapViewOfFile(data);
#else
        munmap(const_cast<uint8_t*>(data), size);
#endif
        data = nullptr;
    }
    ~Mapped() { close(); }
};

// ---- arithmetic ----
using Dot = int32_t (*)(const int8_t*, const int8_t*, int);
int32_t dot_plain(const int8_t* a, const int8_t* b, int n) { int32_t s = 0; for (int i = 0; i < n; i++) s += int32_t(a[i]) * b[i]; return s; }
#if defined(__SSE2__)
int32_t sum4(__m128i v) { v = _mm_add_epi32(v, _mm_shuffle_epi32(v, 0x4E)); return _mm_cvtsi128_si32(_mm_add_epi32(v, _mm_shuffle_epi32(v, 0xB1))); }
int32_t dot_sse2(const int8_t* a, const int8_t* b, int n) {
    __m128i s = _mm_setzero_si128();
    for (int i = 0; i < n; i += 16) {
        const __m128i x = _mm_loadu_si128(reinterpret_cast<const __m128i*>(a + i)), y = _mm_loadu_si128(reinterpret_cast<const __m128i*>(b + i));
        s = _mm_add_epi32(s, _mm_madd_epi16(_mm_srai_epi16(_mm_unpacklo_epi8(x, x), 8), _mm_srai_epi16(_mm_unpacklo_epi8(y, y), 8)));
        s = _mm_add_epi32(s, _mm_madd_epi16(_mm_srai_epi16(_mm_unpackhi_epi8(x, x), 8), _mm_srai_epi16(_mm_unpackhi_epi8(y, y), 8)));
    }
    return sum4(s);
}
// Two products of at most 127 x 127 fit in 16 bits, so nothing is lost
__attribute__((target("ssse3"))) int32_t dot_ssse3(const int8_t* a, const int8_t* b, int n) {
    __m128i s = _mm_setzero_si128();
    const __m128i one = _mm_set1_epi16(1);
    for (int i = 0; i < n; i += 16) {
        const __m128i x = _mm_loadu_si128(reinterpret_cast<const __m128i*>(a + i)), y = _mm_loadu_si128(reinterpret_cast<const __m128i*>(b + i));
        s = _mm_add_epi32(s, _mm_madd_epi16(_mm_maddubs_epi16(_mm_abs_epi8(x), _mm_sign_epi8(y, x)), one));
    }
    return sum4(s);
}
__attribute__((target("avx2"))) int32_t dot_avx2(const int8_t* a, const int8_t* b, int n) {
    __m256i s = _mm256_setzero_si256();
    const __m256i one = _mm256_set1_epi16(1);
    for (int i = 0; i < n; i += 32) {
        const __m256i x = _mm256_loadu_si256(reinterpret_cast<const __m256i*>(a + i)), y = _mm256_loadu_si256(reinterpret_cast<const __m256i*>(b + i));
        s = _mm256_add_epi32(s, _mm256_madd_epi16(_mm256_maddubs_epi16(_mm256_abs_epi8(x), _mm256_sign_epi8(y, x)), one));
    }
    __m128i v = _mm_add_epi32(_mm256_castsi256_si128(s), _mm256_extracti128_si256(s, 1));
    v = _mm_add_epi32(v, _mm_shuffle_epi32(v, 0x4E));
    return _mm_cvtsi128_si32(_mm_add_epi32(v, _mm_shuffle_epi32(v, 0xB1)));
}
#elif defined(__ARM_NEON)
int32_t dot_neon(const int8_t* a, const int8_t* b, int n) {
    int32x4_t s = vdupq_n_s32(0);
    for (int i = 0; i < n; i += 16) {
        const int8x16_t x = vld1q_s8(a + i), y = vld1q_s8(b + i);
        s = vpadalq_s16(s, vmlal_s8(vmull_s8(vget_low_s8(x), vget_low_s8(y)), vget_high_s8(x), vget_high_s8(y)));
    }
    const int32x2_t v = vadd_s32(vget_low_s32(s), vget_high_s32(s));
    return vget_lane_s32(vpadd_s32(v, v), 0);
}
#if defined(__aarch64__) && defined(__linux__)
__attribute__((target("dotprod"))) int32_t dot_arm82(const int8_t* a, const int8_t* b, int n) {
    int32x4_t s = vdupq_n_s32(0), t = vdupq_n_s32(0);
    for (int i = 0; i < n; i += 32) { s = vdotq_s32(s, vld1q_s8(a + i), vld1q_s8(b + i)); t = vdotq_s32(t, vld1q_s8(a + i + 16), vld1q_s8(b + i + 16)); }
    return vaddvq_s32(vaddq_s32(s, t));
}
#endif
#endif
Dot best_dot() {
#if defined(__SSE2__)
    __builtin_cpu_init();
    return __builtin_cpu_supports("avx2") ? dot_avx2 : __builtin_cpu_supports("ssse3") ? dot_ssse3 : dot_sse2;
#elif defined(__ARM_NEON)
#if defined(__aarch64__) && defined(__linux__)
    if (getauxval(AT_HWCAP) & (1UL << 20)) return dot_arm82;
#endif
    return dot_neon;
#else
    return dot_plain;
#endif
}
const Dot dot8 = best_dot();

#ifdef AANGAN_SIMD
using namespace wasm_on_native;
float dot(const float* a, const float* b, int n) {
    v128_t s = wasm_f32x4_splat(0), t = s;
    for (int i = 0; i < n; i += 8) {
        s = wasm_f32x4_add(s, wasm_f32x4_mul(wasm_v128_load(a + i), wasm_v128_load(b + i)));
        t = wasm_f32x4_add(t, wasm_f32x4_mul(wasm_v128_load(a + i + 4), wasm_v128_load(b + i + 4)));
    }
    s = wasm_f32x4_add(s, t);
    return wasm_f32x4_extract_lane(s, 0) + wasm_f32x4_extract_lane(s, 1) + wasm_f32x4_extract_lane(s, 2) + wasm_f32x4_extract_lane(s, 3);
}
#else
float dot(const float* a, const float* b, int n) { float s = 0; for (int i = 0; i < n; i++) s += a[i] * b[i]; return s; }
#endif

// gelu(x) = max(x, 0) - bump(|x|), and the bump is smooth and small: a table is exact enough
struct Gelu {
    float bump[2050];
    Gelu() { for (int i = 0; i < 2050; i++) { const double x = i / 256.0; bump[i] = float(x * 0.5 * std::erfc(x / std::sqrt(2.0))); } }
    float operator()(float x) const {
        const float a = std::fabs(x) * 256.0f, up = x > 0 ? x : 0;
        if (!(a < 2048.0f)) return up;
        const int i = int(a);
        const float f = a - float(i);
        return up - (bump[i] + (bump[i + 1] - bump[i]) * f);
    }
};
const Gelu gelu;

struct Matrix { int in = 0, out = 0; const int8_t* w = nullptr; const float* scale = nullptr; const int32_t* sum = nullptr; const float* bias = nullptr; };
struct Norm { const float *w = nullptr, *b = nullptr; };
struct Table { int rows = 0; const uint8_t* w = nullptr; float scale = 0; int zero = 0; };
struct Attention { Matrix q, k, v, o; Norm norm; };
struct Layer { Attention self, cross; Matrix fc1, fc2; Norm norm; };
struct Side { Table words, places; Norm first, last; Layer layer[LAYERS]; };
struct Heard { std::vector<float> k, v; int n = 0; };  // keys and values, head by head: [HEADS][LONGEST][HEAD]

struct Translator final : an_handle {
    Mapped file;
    Side e, d;
    Matrix head;
    std::unordered_map<std::string, int> rank;  // the joined piece, and how early it is joined
    std::vector<int> ids, tags;
    std::vector<std::string> pieces;
    Pool pool{cores()};
    std::vector<int8_t> small;
    std::string out;

    void norm(const Norm& n, const float* x, float* y, int rows) {
        for (int r = 0; r < rows; r++, x += D, y += D) {
            float mean = 0, var = 0;
            for (int i = 0; i < D; i++) mean += x[i];
            mean /= D;
            for (int i = 0; i < D; i++) var += (x[i] - mean) * (x[i] - mean);
            const float k = 1.0f / std::sqrt(var / D + 1e-5f);
            for (int i = 0; i < D; i++) y[i] = (x[i] - mean) * k * n.w[i] + n.b[i];
        }
    }
    // y = x W + bias. The input becomes 8 bit row by row, with its own scale and zero.
    void times(const Matrix& m, const float* x, float* y, int rows) {
        small.resize(size_t(rows) * size_t(m.in));
        std::vector<float> scale(static_cast<size_t>(rows));
        std::vector<int> zero(static_cast<size_t>(rows));
        for (int r = 0; r < rows; r++) {
            const float* a = x + size_t(r) * size_t(m.in);
            float low = 0, high = 0;
            for (int i = 0; i < m.in; i++) { low = std::min(low, a[i]); high = std::max(high, a[i]); }
            const float s = high > low ? (high - low) / 254.0f : 1.0f;
            const int z = int(std::lround(-127.0f - low / s));
            int8_t* q = &small[size_t(r) * size_t(m.in)];
            const float per = 1.0f / s, half = float(z) + 256.5f;
            for (int i = 0; i < m.in; i++) { const int v = int(a[i] * per + half) - 256; q[i] = int8_t(v < -127 ? -127 : v > 127 ? 127 : v); }
            scale[size_t(r)] = s;
            zero[size_t(r)] = z;
        }
        pool.share(m.out, std::max(16, 65536 / std::max(1, m.in * rows)), [&](int from, int to) {
            for (int o = from; o < to; o++) {
                const int8_t* w = m.w + size_t(o) * size_t(m.in);
                const float bias = m.bias ? m.bias[o] : 0, k = m.scale[o];
                for (int r = 0; r < rows; r++)
                    y[size_t(r) * size_t(m.out) + size_t(o)] = float(dot8(&small[size_t(r) * size_t(m.in)], w, m.in) - zero[size_t(r)] * m.sum[o]) * scale[size_t(r)] * k + bias;
            }
        });
    }
    static void keep(Heard& h, const float* k, const float* v, int rows) {
        for (int r = 0; r < rows; r++) for (int a = 0; a < HEADS; a++) {
            const size_t to = (size_t(a) * LONGEST + size_t(h.n + r)) * HEAD;
            std::memcpy(&h.k[to], k + size_t(r) * D + size_t(a) * HEAD, HEAD * 4);
            std::memcpy(&h.v[to], v + size_t(r) * D + size_t(a) * HEAD, HEAD * 4);
        }
        h.n += rows;
    }
    void attend(const Attention& at, const Heard& h, const float* x, float* y, int rows) {
        std::vector<float> q(size_t(rows) * D), mix(size_t(rows) * D, 0.0f);
        times(at.q, x, q.data(), rows);
        pool.share(HEADS, rows * h.n > 64 ? 1 : HEADS, [&](int from, int to) {
            std::vector<float> w(static_cast<size_t>(h.n));
            for (int a = from; a < to; a++) for (int r = 0; r < rows; r++) {
                const float* one = &q[size_t(r) * D + size_t(a) * HEAD];
                const float *k = &h.k[size_t(a) * LONGEST * HEAD], *v = &h.v[size_t(a) * LONGEST * HEAD];
                float top = -1e30f, all = 0;
                for (int i = 0; i < h.n; i++) { w[size_t(i)] = dot(one, k + i * HEAD, HEAD) * 0.125f; top = std::max(top, w[size_t(i)]); }
                for (float& s : w) { s = std::exp(s - top); all += s; }
                float* sum = &mix[size_t(r) * D + size_t(a) * HEAD];
                for (int i = 0; i < h.n; i++) { const float s = w[size_t(i)] / all; for (int j = 0; j < HEAD; j++) sum[j] += s * v[i * HEAD + j]; }
            }
        });
        times(at.o, mix.data(), y, rows);
    }
    void think(const Layer& l, std::vector<float>& x, int rows) {
        std::vector<float> a(size_t(rows) * D), b(size_t(rows) * FF);
        norm(l.norm, x.data(), a.data(), rows);
        times(l.fc1, a.data(), b.data(), rows);
        for (float& v : b) v = gelu(v);
        times(l.fc2, b.data(), a.data(), rows);
        for (size_t i = 0; i < a.size(); i++) x[i] += a[i];
    }
    static Heard room() { Heard h; h.k.resize(size_t(HEADS) * LONGEST * HEAD); h.v.resize(h.k.size()); return h; }
    void begin(const Side& s, const std::vector<int>& t, int from, std::vector<float>& x) {
        std::vector<float> raw(t.size() * D);
        for (size_t r = 0; r < t.size(); r++) {
            const uint8_t *w = s.words.w + size_t(t[r]) * D, *p = s.places.w + (size_t(from) + r + 2) * D;
            for (int i = 0; i < D; i++) raw[r * D + size_t(i)] = float(w[i] - s.words.zero) * s.words.scale * 22.627416998f + float(p[i] - s.places.zero) * s.places.scale;
        }
        x.resize(raw.size());
        norm(s.first, raw.data(), x.data(), int(t.size()));
    }

    std::vector<int> run(const std::vector<int>& input) {
        const int n = int(input.size());
        std::vector<float> x, a(size_t(n) * D), k(a.size()), v(a.size());
        begin(e, input, 0, x);
        for (const Layer& l : e.layer) {
            Heard h = room();
            norm(l.self.norm, x.data(), a.data(), n);
            times(l.self.k, a.data(), k.data(), n);
            times(l.self.v, a.data(), v.data(), n);
            keep(h, k.data(), v.data(), n);
            attend(l.self, h, a.data(), k.data(), n);
            for (size_t i = 0; i < x.size(); i++) x[i] += k[i];
            think(l, x, n);
        }
        norm(e.last, x.data(), a.data(), n);
        std::vector<Heard> source, before;
        for (const Layer& l : d.layer) {
            source.push_back(room());
            before.push_back(room());
            times(l.cross.k, a.data(), k.data(), n);
            times(l.cross.v, a.data(), v.data(), n);
            keep(source.back(), k.data(), v.data(), n);
        }
        std::vector<int> said;
        std::vector<float> y(D), odds(static_cast<size_t>(head.out));
        const int most = std::min(220, n * 3 + 12);
        for (int token = 2; int(said.size()) < most;) {
            begin(d, {token}, int(said.size()), x);
            for (size_t i = 0; i < LAYERS; i++) {
                const Layer& l = d.layer[i];
                norm(l.self.norm, x.data(), a.data(), 1);
                times(l.self.k, a.data(), k.data(), 1);
                times(l.self.v, a.data(), v.data(), 1);
                keep(before[i], k.data(), v.data(), 1);
                attend(l.self, before[i], a.data(), y.data(), 1);
                for (int j = 0; j < D; j++) x[size_t(j)] += y[size_t(j)];
                norm(l.cross.norm, x.data(), a.data(), 1);
                attend(l.cross, source[i], a.data(), y.data(), 1);
                for (int j = 0; j < D; j++) x[size_t(j)] += y[size_t(j)];
                think(l, x, 1);
            }
            norm(d.last, x.data(), a.data(), 1);
            times(head, a.data(), odds.data(), 1);
            token = int(std::max_element(odds.begin(), odds.end()) - odds.begin());
            if (token == 2) break;
            said.push_back(token);
        }
        return said;
    }

    // Byte-pair splitting: the two neighbours that rank best are joined first
    void split(const std::string& word, std::vector<int>& to) const {
        std::vector<std::string> c;
        for (size_t i = 0; i < word.size();) { size_t j = i + 1; while (j < word.size() && (word[j] & 0xC0) == 0x80) j++; c.push_back(word.substr(i, j - i)); i = j; }
        while (c.size() > 1) {
            int best = INT32_MAX;
            size_t at = 0;
            for (size_t i = 0; i + 1 < c.size(); i++) { const auto f = rank.find(c[i] + c[i + 1]); if (f != rank.end() && f->second < best) { best = f->second; at = i; } }
            if (best == INT32_MAX) break;
            c[at] += c[at + 1];
            c.erase(c.begin() + long(at) + 1);
        }
        for (const auto& p : c) { const auto f = rank.find(p); to.push_back(f == rank.end() ? 3 : ids[size_t(f->second)]); }
    }
};

const char* const MARKS[] = {"।", ",", ".", "?", "!", ";", ":", "(", ")", "\"", "'", "’", "‘", "“", "”"};
size_t mark_at(const std::string& s, size_t i) { for (const char* m : MARKS) { const size_t n = std::strlen(m); if (!s.compare(i, n, m)) return n; } return 0; }

void turn_around(const std::string& folder) {
    std::vector<uint8_t> index;
    Mapped raw;
    if (!read_file(folder + "/index.txt", index) || !raw.open(folder + "/weights.bin")) throw std::runtime_error("the translation files are missing");
#ifdef _WIN32
    auto wide = [](const std::string& p) { std::wstring w(size_t(MultiByteToWideChar(CP_UTF8, 0, p.c_str(), -1, nullptr, 0)), L'\0'); MultiByteToWideChar(CP_UTF8, 0, p.c_str(), -1, &w[0], int(w.size())); return w; };
    FILE* f = _wfopen(wide(folder + "/fast.part").c_str(), L"wb");
#else
    FILE* f = std::fopen((folder + "/fast.part").c_str(), "wb");
#endif
    if (!f) throw std::runtime_error("no room for the translation files");
    bool ok = true;
    auto put = [&](const void* p, size_t n) { static const char none[64] = {}; ok = ok && std::fwrite(p, 1, n, f) == n && (n % 64 == 0 || std::fwrite(none, 1, 64 - n % 64, f) == 64 - n % 64); };
    auto from = [&](size_t at, size_t n) { if (at > raw.size || n > raw.size - at) { std::fclose(f); throw std::runtime_error("the translation files are damaged"); } return raw.data + at; };
    std::istringstream lines(std::string(index.begin(), index.end()));
    std::string kind, name;
    std::vector<int8_t> turned;
    while (lines >> kind >> name) {
        size_t a = 0, b = 0, at = 0, s = 0;
        if (kind == "m") {
            lines >> a >> b >> at >> s;
            const auto* w = reinterpret_cast<const int8_t*>(from(at, a * b));
            turned.resize(a * b);
            std::vector<int32_t> sums(b, 0);
            for (size_t j0 = 0; j0 < b; j0 += 64) for (size_t i = 0; i < a; i++) for (size_t j = j0; j < std::min(b, j0 + 64); j++) { const int8_t v = std::max<int8_t>(-127, w[i * b + j]); turned[j * a + i] = v; sums[j] += v; }
            put(turned.data(), turned.size());
            put(from(s, b * 4), b * 4);
            put(sums.data(), b * 4);
        } else if (kind == "f") { lines >> a >> at; put(from(at, a * 4), a * 4); }
        else { std::string scale, zero; lines >> a >> b >> at >> scale >> zero; put(from(at, a * b), a * b); }
    }
    ok = std::fclose(f) == 0 && ok;
    raw.close();
#ifdef _WIN32
    ok = ok && MoveFileExW(wide(folder + "/fast.part").c_str(), wide(folder + "/fast.bin").c_str(), MOVEFILE_REPLACE_EXISTING);
    if (ok) DeleteFileW(wide(folder + "/weights.bin").c_str()); else DeleteFileW(wide(folder + "/fast.part").c_str());
#else
    ok = ok && !std::rename((folder + "/fast.part").c_str(), (folder + "/fast.bin").c_str());
    std::remove((folder + (ok ? "/weights.bin" : "/fast.part")).c_str());
#endif
    if (!ok) throw std::runtime_error("no room for the translation files");
}

void load(Translator& t, const std::string& folder) {
    if (!t.file.open(folder + "/fast.bin")) { turn_around(folder); if (!t.file.open(folder + "/fast.bin")) throw std::runtime_error("the translation files are missing"); }
    std::vector<uint8_t> index;
    if (!read_file(folder + "/index.txt", index)) throw std::runtime_error("the translation files are missing");
    std::istringstream lines(std::string(index.begin(), index.end()));
    size_t at = 0;
    auto take = [&](size_t n) { const uint8_t* p = t.file.data + at; at += (n + 63) / 64 * 64; if (at > t.file.size) throw std::runtime_error("the translation files are damaged"); return p; };
    std::unordered_map<std::string, Matrix> m;
    std::unordered_map<std::string, const float*> f;
    std::unordered_map<std::string, Table> e;
    std::string kind, name;
    while (lines >> kind >> name) {
        size_t a = 0, b = 0, skip = 0;
        if (kind == "m") {
            lines >> a >> b >> skip >> skip;
            Matrix& x = m[name];
            x.in = int(a); x.out = int(b);
            x.w = reinterpret_cast<const int8_t*>(take(a * b));
            x.scale = reinterpret_cast<const float*>(take(b * 4));
            x.sum = reinterpret_cast<const int32_t*>(take(b * 4));
        } else if (kind == "f") { lines >> a >> skip; f[name] = reinterpret_cast<const float*>(take(a * 4)); }
        else { Table& x = e[name]; lines >> a >> b >> skip >> x.scale >> x.zero; x.rows = int(a); x.w = take(a * b); }
    }
    auto matrix = [&](const std::string& n, int in, int out) { Matrix x = m.at(n); if (x.in != in || (out && x.out != out)) throw std::runtime_error("the translation files do not match this version"); const auto b = f.find(n + ".bias"); if (b != f.end()) x.bias = b->second; return x; };
    auto norm = [&](const std::string& n) { return Norm{f.at(n + ".weight"), f.at(n + ".bias")}; };
    auto attention = [&](const std::string& n) { return Attention{matrix(n + ".q", D, D), matrix(n + ".k", D, D), matrix(n + ".v", D, D), matrix(n + ".o", D, D), norm(n + ".norm")}; };
    for (Side* s : {&t.e, &t.d}) {
        const std::string p = s == &t.e ? "e." : "d.";
        s->words = e.at(p + "table");
        s->places = e.at(p + "places");
        s->first = norm(p + "layernorm_embedding");
        s->last = norm(p + "layer_norm");
        for (int i = 0; i < LAYERS; i++) {
            const std::string l = p + std::to_string(i);
            Layer& x = s->layer[i];
            x.self = attention(l + ".self");
            if (s == &t.d) x.cross = attention(l + ".cross");
            x.fc1 = matrix(l + ".fc1", D, FF);
            x.fc2 = matrix(l + ".fc2", FF, D);
            x.norm = norm(l + ".ff.norm");
        }
    }
    t.head = matrix("d.head", D, 0);

    Script s(folder);
    const char get[] = "globalThis.words = { get(part) { const p = (this.all ??= JSON.parse(__text('pieces.json'))); return part === 0 ? p.source.ranked.join('\\n') : part === 1 ? p.target.join('\\n') : [...p.tags, ...p.source.ids].join('\\n'); } };";
    s.run(get, sizeof get - 1, "pieces");
    JSValue words = s.global("words");
    auto list = [&](int part) {
        JSValue v = s.call(words, "get", {JS_NewInt32(s.ctx, part)});
        std::string all = s.str(v), one;
        JS_FreeValue(s.ctx, v);
        std::vector<std::string> out;
        std::istringstream in(all);
        while (std::getline(in, one)) out.push_back(one);
        return out;
    };
    const auto ranked = list(0), numbers = list(2);
    t.pieces = list(1);
    JS_FreeValue(s.ctx, words);
    t.rank.reserve(ranked.size() * 2);
    for (size_t i = 0; i < ranked.size(); i++) t.rank.emplace(ranked[i], int(i));
    for (size_t i = 0; i < numbers.size(); i++) (i < 2 ? t.tags : t.ids).push_back(std::atoi(numbers[i].c_str()));
    if (t.ids.size() != ranked.size() || int(t.pieces.size()) != t.head.out) throw std::runtime_error("the translation files do not match this version");
    for (int i : t.ids) if (i < 0 || i >= t.e.words.rows) throw std::runtime_error("the translation files are damaged");
}

}  // namespace

extern "C" {

an_handle* an_translate_open(const char* dir, char* err, int err_len) {
    try {
        auto t = std::make_unique<Translator>();
        load(*t, dir);
        return t.release();
    } catch (const std::exception& x) { fail(err, err_len, x.what()); return nullptr; }
}

const char* an_translate(an_handle* handle, const char* text) {
    auto* t = static_cast<Translator*>(handle);
    try {
        std::string clean;
        const std::string s = text;
        for (size_t i = 0; i < s.size();) {
            if (const size_t n = mark_at(s, i)) { clean += ' '; clean.append(s, i, n); clean += ' '; i += n; }
            else { const char c = s[i++]; clean += c == '\n' || c == '\t' || c == '\r' ? ' ' : c; }
        }
        std::vector<int> input;
        std::istringstream words(clean);
        for (std::string w; words >> w;) t->split("\xE2\x96\x81" + w, input);
        if (input.empty()) { t->out.clear(); return t->out.c_str(); }
        input.resize(std::min<size_t>(input.size(), 200));
        input.insert(input.begin(), t->tags.begin(), t->tags.end());
        input.push_back(2);
        std::string raw;
        for (int i : t->run(input)) raw += t->pieces[size_t(i)];
        std::string& o = t->out;
        o.clear();
        for (size_t i = 0; i < raw.size();) {
            if (!raw.compare(i, 3, "\xE2\x96\x81")) {
                i += 3;
                static const char* const TIGHT[] = {"।", ".", ",", "?", "!", ";", ":", ")", "’", "'"};
                bool tight = o.empty() || o.back() == '(';
                for (const char* m : TIGHT) tight = tight || !raw.compare(i, std::strlen(m), m);
                if (!tight) o += ' ';
            } else o += raw[i++];
        }
        while (!o.empty() && o.back() == ' ') o.pop_back();
        return o.c_str();
    } catch (const std::exception& x) { t->error = x.what(); return nullptr; }
}
}
