#pragma once
/*
 * Glyph OCR v1 GGUF v3 + WASM SIMD128 Inference Engine
 * Supports:
 *   1. GlyphCore (glyph-core.q8_0.gguf): NHWC Residual CNN backbone + 5-layer Conformer + CTC head
 *   2. GlyphDet  (det.f16.gguf):         NHWC Folded DBNet MobileNetV3 + FPN + DBHead text detector
 *
 * Pure C++17, zero external dependencies. Compiles natively (g++/clang++) and to
 * Emscripten WebAssembly with -msimd128.
 */

#include <functional>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <limits>
#include <string>
#include <unordered_map>
#include <vector>

#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
#if defined(__wasm_simd128__)
#include <wasm_simd128.h>
#endif
#endif

namespace glyph {

// ---------------------------------------------------------------------------
// Constants & GGUF v3 Parser
// ---------------------------------------------------------------------------

static constexpr uint32_t GGUF_MAGIC = 0x46554747u;  // "GGUF"
static constexpr uint32_t GGUF_VERSION = 3u;
static constexpr size_t   GGUF_ALIGN = 32u;

static constexpr uint32_t GGUF_TYPE_UINT32  = 4u;
static constexpr uint32_t GGUF_TYPE_INT32   = 5u;
static constexpr uint32_t GGUF_TYPE_FLOAT32 = 6u;
static constexpr uint32_t GGUF_TYPE_STRING  = 8u;

static constexpr uint32_t GGML_TYPE_F32 = 0u;
static constexpr uint32_t GGML_TYPE_F16 = 1u;
static constexpr uint32_t GGML_TYPE_I8  = 24u;

inline float f16_to_f32(uint16_t h) {
    uint32_t sign = (uint32_t)(h & 0x8000u) << 16;
    uint32_t exp  = (h >> 10) & 0x1Fu;
    uint32_t mant = h & 0x03FFu;
    uint32_t bits;
    if (exp == 0) {
        if (mant == 0) {
            bits = sign;
        } else {
            exp = 127 - 14;
            while ((mant & 0x0400u) == 0) {
                mant <<= 1;
                exp--;
            }
            mant &= 0x03FFu;
            bits = sign | (exp << 23) | (mant << 13);
        }
    } else if (exp == 31) {
        bits = sign | 0x7F800000u | (mant << 13);
    } else {
        bits = sign | ((exp + (127 - 15)) << 23) | (mant << 13);
    }
    float out;
    std::memcpy(&out, &bits, 4);
    return out;
}

struct TensorInfo {
    std::string name;
    std::vector<uint64_t> dims;  // GGML order (ne[0] = innermost)
    uint32_t type = 0;
    uint64_t offset = 0;
    size_t n_elems = 0;
    size_t n_bytes = 0;
    const uint8_t* data = nullptr;
};

struct GGUFFile {
    std::unordered_map<std::string, std::string> kv_str;
    std::unordered_map<std::string, uint32_t>    kv_u32;
    std::unordered_map<std::string, int32_t>     kv_i32;
    std::unordered_map<std::string, float>       kv_f32;
    std::unordered_map<std::string, TensorInfo>  tensors;
    std::string error;

    bool parse(const uint8_t* buf, size_t len) {
        if (!buf || len < 24) { error = "Buffer too small for GGUF header"; return false; }
        size_t pos = 0;
        auto read_u32 = [&](uint32_t& out) -> bool {
            if (pos + 4 > len) return false;
            std::memcpy(&out, buf + pos, 4);
            pos += 4;
            return true;
        };
        auto read_i32 = [&](int32_t& out) -> bool {
            if (pos + 4 > len) return false;
            std::memcpy(&out, buf + pos, 4);
            pos += 4;
            return true;
        };
        auto read_f32 = [&](float& out) -> bool {
            if (pos + 4 > len) return false;
            std::memcpy(&out, buf + pos, 4);
            pos += 4;
            return true;
        };
        auto read_u64 = [&](uint64_t& out) -> bool {
            if (pos + 8 > len) return false;
            std::memcpy(&out, buf + pos, 8);
            pos += 8;
            return true;
        };
        auto read_str = [&](std::string& out) -> bool {
            uint64_t n = 0;
            if (!read_u64(n) || n > (1ull << 24) || pos + n > len) return false;
            out.assign(reinterpret_cast<const char*>(buf + pos), static_cast<size_t>(n));
            pos += static_cast<size_t>(n);
            return true;
        };

        uint32_t magic = 0, version = 0;
        uint64_t n_tensors = 0, n_kv = 0;
        if (!read_u32(magic) || !read_u32(version) || !read_u64(n_tensors) || !read_u64(n_kv)) {
            error = "Truncated GGUF header";
            return false;
        }
        if (magic != GGUF_MAGIC || version != GGUF_VERSION) {
            error = "Invalid GGUF magic or version";
            return false;
        }
        if (n_tensors > 100000 || n_kv > 100000) {
            error = "Unreasonable GGUF tensor/kv count";
            return false;
        }

        for (uint64_t i = 0; i < n_kv; ++i) {
            std::string key;
            uint32_t vt = 0;
            if (!read_str(key) || !read_u32(vt)) { error = "Truncated GGUF KV"; return false; }
            if (vt == GGUF_TYPE_STRING) {
                std::string s;
                if (!read_str(s)) { error = "Truncated GGUF string KV"; return false; }
                kv_str[key] = std::move(s);
            } else if (vt == GGUF_TYPE_UINT32) {
                uint32_t v = 0;
                if (!read_u32(v)) { error = "Truncated GGUF u32 KV"; return false; }
                kv_u32[key] = v;
            } else if (vt == GGUF_TYPE_INT32) {
                int32_t v = 0;
                if (!read_i32(v)) { error = "Truncated GGUF i32 KV"; return false; }
                kv_i32[key] = v;
            } else if (vt == GGUF_TYPE_FLOAT32) {
                float v = 0;
                if (!read_f32(v)) { error = "Truncated GGUF f32 KV"; return false; }
                kv_f32[key] = v;
            } else {
                error = "Unsupported GGUF KV type";
                return false;
            }
        }

        std::vector<TensorInfo> list;
        list.reserve(static_cast<size_t>(n_tensors));
        for (uint64_t i = 0; i < n_tensors; ++i) {
            TensorInfo ti;
            uint32_t ndims = 0;
            if (!read_str(ti.name) || !read_u32(ndims) || ndims > 8) {
                error = "Truncated/invalid tensor info";
                return false;
            }
            ti.dims.resize(ndims);
            uint64_t ne = 1;
            for (uint32_t d = 0; d < ndims; ++d) {
                if (!read_u64(ti.dims[d]) || ti.dims[d] == 0 || ti.dims[d] > (1ull << 30)) {
                    error = "Invalid tensor dim";
                    return false;
                }
                if (ne > (1ull << 30) / ti.dims[d]) { error = "Tensor dim overflow"; return false; }
                ne *= ti.dims[d];
            }
            if (!read_u32(ti.type) || !read_u64(ti.offset)) {
                error = "Truncated tensor type/offset";
                return false;
            }
            size_t esz = 0;
            if (ti.type == GGML_TYPE_F32) esz = 4;
            else if (ti.type == GGML_TYPE_F16) esz = 2;
            else if (ti.type == GGML_TYPE_I8) esz = 1;
            else { error = "Unsupported tensor ggml type"; return false; }
            ti.n_elems = static_cast<size_t>(ne);
            ti.n_bytes = ti.n_elems * esz;
            list.push_back(std::move(ti));
        }

        size_t rem = pos % GGUF_ALIGN;
        if (rem) pos += (GGUF_ALIGN - rem);
        if (pos > len) { error = "Truncated GGUF padding"; return false; }

        size_t data_base = pos;
        for (auto& ti : list) {
            if (ti.offset > len - data_base || ti.n_bytes > (len - data_base - ti.offset)) {
                error = "Tensor data out of bounds: " + ti.name;
                return false;
            }
            ti.data = buf + data_base + ti.offset;
            tensors[ti.name] = std::move(ti);
        }
        return true;
    }

    const TensorInfo* get(const std::string& name) const {
        auto it = tensors.find(name);
        return it == tensors.end() ? nullptr : &it->second;
    }

    bool copy_f32(const std::string& name, std::vector<float>& dst) const {
        const TensorInfo* t = get(name);
        if (!t) return false;
        dst.resize(t->n_elems);
        if (t->type == GGML_TYPE_F32) {
            std::memcpy(dst.data(), t->data, t->n_bytes);
            return true;
        }
        if (t->type == GGML_TYPE_F16) {
            const uint16_t* src = reinterpret_cast<const uint16_t*>(t->data);
            for (size_t i = 0; i < t->n_elems; ++i) dst[i] = f16_to_f32(src[i]);
            return true;
        }
        return false;
    }

    bool copy_i8(const std::string& name, std::vector<int8_t>& dst) const {
        const TensorInfo* t = get(name);
        if (!t || t->type != GGML_TYPE_I8) return false;
        dst.resize(t->n_elems);
        std::memcpy(dst.data(), t->data, t->n_bytes);
        return true;
    }
};

// ---------------------------------------------------------------------------
// SIMD128 Fast Math & Activations (< 2e-7 accuracy)
// ---------------------------------------------------------------------------

#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
inline v128_t exp_f32x4(v128_t x) {
    x = wasm_f32x4_max(wasm_f32x4_min(x, wasm_f32x4_splat(88.3762626647949f)), wasm_f32x4_splat(-88.3762626647949f));
    const v128_t log2e = wasm_f32x4_splat(1.44269504088896341f);
    const v128_t ln2_hi = wasm_f32x4_splat(0.693359375f);
    const v128_t ln2_lo = wasm_f32x4_splat(-2.12194440e-4f);
    v128_t fx = wasm_f32x4_nearest(wasm_f32x4_mul(x, log2e));
    v128_t r = wasm_f32x4_sub(x, wasm_f32x4_mul(fx, ln2_hi));
    r = wasm_f32x4_sub(r, wasm_f32x4_mul(fx, ln2_lo));
    v128_t p = wasm_f32x4_splat(1.9875691500e-4f);
    p = wasm_f32x4_add(wasm_f32x4_mul(p, r), wasm_f32x4_splat(1.3981999507e-3f));
    p = wasm_f32x4_add(wasm_f32x4_mul(p, r), wasm_f32x4_splat(8.3334519073e-3f));
    p = wasm_f32x4_add(wasm_f32x4_mul(p, r), wasm_f32x4_splat(4.1665795894e-2f));
    p = wasm_f32x4_add(wasm_f32x4_mul(p, r), wasm_f32x4_splat(1.6666665459e-1f));
    p = wasm_f32x4_add(wasm_f32x4_mul(p, r), wasm_f32x4_splat(5.0000001201e-1f));
    p = wasm_f32x4_add(wasm_f32x4_mul(p, wasm_f32x4_mul(r, r)), wasm_f32x4_add(r, wasm_f32x4_splat(1.0f)));
    v128_t emm = wasm_i32x4_shl(wasm_i32x4_add(wasm_i32x4_trunc_sat_f32x4(fx), wasm_i32x4_splat(127)), 23);
    return wasm_f32x4_mul(p, emm);
}

__attribute__((noinline)) static v128_t sigmoid_f32x4(v128_t x) {
    v128_t one = wasm_f32x4_splat(1.0f);
    return wasm_f32x4_div(one, wasm_f32x4_add(one, exp_f32x4(wasm_f32x4_neg(x))));
}

__attribute__((noinline)) static v128_t gelu_f32x4(v128_t x) {
    const v128_t inv_s2 = wasm_f32x4_splat(0.70710678118654752440f);
    v128_t z = wasm_f32x4_mul(x, inv_s2);
    v128_t az = wasm_f32x4_abs(z);
    v128_t t = wasm_f32x4_div(wasm_f32x4_splat(1.0f), wasm_f32x4_add(wasm_f32x4_splat(1.0f), wasm_f32x4_mul(wasm_f32x4_splat(0.3275911f), az)));
    v128_t poly = wasm_f32x4_splat(1.061405429f);
    poly = wasm_f32x4_add(wasm_f32x4_mul(poly, t), wasm_f32x4_splat(-1.453152027f));
    poly = wasm_f32x4_add(wasm_f32x4_mul(poly, t), wasm_f32x4_splat(1.421413741f));
    poly = wasm_f32x4_add(wasm_f32x4_mul(poly, t), wasm_f32x4_splat(-0.284496736f));
    poly = wasm_f32x4_add(wasm_f32x4_mul(poly, t), wasm_f32x4_splat(0.254829592f));
    v128_t erfc_az = wasm_f32x4_mul(wasm_f32x4_mul(poly, t), exp_f32x4(wasm_f32x4_neg(wasm_f32x4_mul(az, az))));
    v128_t erf_az = wasm_f32x4_sub(wasm_f32x4_splat(1.0f), erfc_az);
    v128_t sign_mask = wasm_i32x4_splat(0x80000000);
    v128_t erf_z = wasm_v128_or(wasm_v128_and(z, sign_mask), erf_az);
    return wasm_f32x4_mul(wasm_f32x4_mul(wasm_f32x4_splat(0.5f), x), wasm_f32x4_add(wasm_f32x4_splat(1.0f), erf_z));
}

inline v128_t apply_act_v128(v128_t v, int act) {
    if (act == 1) return wasm_f32x4_max(v, wasm_f32x4_splat(0.0f));
    if (act == 2) {
        const v128_t t = wasm_f32x4_min(wasm_f32x4_max(wasm_f32x4_add(v, wasm_f32x4_splat(3.0f)), wasm_f32x4_splat(0.0f)), wasm_f32x4_splat(6.0f));
        return wasm_f32x4_mul(wasm_f32x4_mul(v, t), wasm_f32x4_splat(1.0f / 6.0f));
    }
    if (act == 3) {
        return wasm_f32x4_min(wasm_f32x4_max(wasm_f32x4_add(wasm_f32x4_mul(v, wasm_f32x4_splat(0.2f)), wasm_f32x4_splat(0.5f)), wasm_f32x4_splat(0.0f)), wasm_f32x4_splat(1.0f));
    }
    if (act == 4) return sigmoid_f32x4(v);
    if (act == 5) return gelu_f32x4(v);
    return v;
}
#endif

inline float fast_sigmoid(float x) {
    if (x >= 0.0f) { float e = std::exp(-x); return 1.0f / (1.0f + e); }
    float e = std::exp(x); return e / (1.0f + e);
}

inline float exact_gelu(float x) {
    constexpr float inv_s2 = 0.70710678118654752440f;
    return 0.5f * x * (1.0f + std::erff(x * inv_s2));
}

inline float apply_act_scalar(float x, int act) {
    if (act == 1) return x > 0.0f ? x : 0.0f;
    if (act == 2) return x * std::min(6.0f, std::max(0.0f, x + 3.0f)) * (1.0f / 6.0f);
    if (act == 3) return std::min(1.0f, std::max(0.0f, 0.2f * x + 0.5f));
    if (act == 4) return fast_sigmoid(x);
    if (act == 5) return exact_gelu(x);
    return x;
}

inline void apply_act_inplace(float* y, size_t n, int act) {
    if (act == 0) return;
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
    size_t i = 0;
    for (; i + 4 <= n; i += 4)
        wasm_v128_store(y + i, apply_act_v128(wasm_v128_load(y + i), act));
    for (; i < n; ++i) y[i] = apply_act_scalar(y[i], act);
#else
    for (size_t i = 0; i < n; ++i) y[i] = apply_act_scalar(y[i], act);
#endif
}

inline void vec_add_inplace(float* dst, const float* src, size_t n) {
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
    size_t i = 0;
    for (; i + 4 <= n; i += 4)
        wasm_v128_store(dst + i, wasm_f32x4_add(wasm_v128_load(dst + i), wasm_v128_load(src + i)));
    for (; i < n; ++i) dst[i] += src[i];
#else
    for (size_t i = 0; i < n; ++i) dst[i] += src[i];
#endif
}

inline void vec_add_gelu_inplace(float* dst, const float* src, size_t n) {
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
    size_t i = 0;
    for (; i + 4 <= n; i += 4)
        wasm_v128_store(dst + i, gelu_f32x4(wasm_f32x4_add(wasm_v128_load(dst + i), wasm_v128_load(src + i))));
    for (; i < n; ++i) dst[i] = exact_gelu(dst[i] + src[i]);
#else
    for (size_t i = 0; i < n; ++i) dst[i] = exact_gelu(dst[i] + src[i]);
#endif
}

// ---------------------------------------------------------------------------
// NHWC Pre-Packed Conv2d Weights & XNNPACK-Style Zero-Copy Indirect GEMM
// ---------------------------------------------------------------------------

struct Conv2dWeights {
    int cout = 0, cin = 0, kh = 0, kw = 0;
    bool is_dw = false;
    bool is_convt = false;
    std::vector<float> b;
    // Standard conv (groups==1):
    //   w_pack8: [cout/8][kh*kw*cin][8]  (index k = ks * cin + ic)
    //   w_pack4: [((cout%8)/4)][kh*kw*cin][4]
    //   w_tail:  [cout%4][kh*kw*cin]
    std::vector<float> w_pack8;
    std::vector<float> w_pack4;
    std::vector<float> w_tail;
    // Depthwise conv (groups==cin==cout):
    //   w_dw: [kh*kw][cout]
    std::vector<float> w_dw;
    // ConvTranspose2d (2x2 stride 2, pad 0): packed as 1x1 conv Cin -> Cout*4
    int ct_cin = 0, ct_cout = 0;
    std::vector<float> ct_b4;

    static void pack_nhwc_standard(const float* src, int Cout, int Cin, int KS,
                                   std::vector<float>& p8, std::vector<float>& p4, std::vector<float>& tail) {
        // src is ONNX [Cout, Cin, KS]
        const int K = KS * Cin;
        const int n8 = Cout / 8;
        const int rem8 = Cout - n8 * 8;
        const int n4 = rem8 / 4;
        const int n1 = rem8 - n4 * 4;

        p8.resize((size_t)n8 * K * 8);
        for (int b = 0; b < n8; ++b) {
            float* dst = p8.data() + (size_t)b * K * 8;
            for (int ks = 0; ks < KS; ++ks) {
                for (int ic = 0; ic < Cin; ++ic) {
                    float* d = dst + (size_t)(ks * Cin + ic) * 8;
                    for (int r = 0; r < 8; ++r) {
                        d[r] = src[((size_t)(b * 8 + r) * Cin + ic) * KS + ks];
                    }
                }
            }
        }
        p4.resize((size_t)n4 * K * 4);
        if (n4 > 0) {
            int oc0 = n8 * 8;
            float* dst = p4.data();
            for (int ks = 0; ks < KS; ++ks) {
                for (int ic = 0; ic < Cin; ++ic) {
                    float* d = dst + (size_t)(ks * Cin + ic) * 4;
                    for (int r = 0; r < 4; ++r) {
                        d[r] = src[((size_t)(oc0 + r) * Cin + ic) * KS + ks];
                    }
                }
            }
        }
        tail.resize((size_t)n1 * K);
        int oc_t = n8 * 8 + n4 * 4;
        for (int r = 0; r < n1; ++r) {
            float* dst = tail.data() + (size_t)r * K;
            for (int ks = 0; ks < KS; ++ks) {
                for (int ic = 0; ic < Cin; ++ic) {
                    dst[ks * Cin + ic] = src[((size_t)(oc_t + r) * Cin + ic) * KS + ks];
                }
            }
        }
    }

    bool load(const GGUFFile& f, const std::string& p, bool depthwise = false, bool convt = false) {
        const TensorInfo* wt = f.get(p + ".w");
        if (!wt || wt->dims.size() != 4) return false;
        kw = static_cast<int>(wt->dims[0]);
        kh = static_cast<int>(wt->dims[1]);
        cin = static_cast<int>(wt->dims[2]);
        cout = static_cast<int>(wt->dims[3]);
        std::vector<float> raw_w;
        if (!f.copy_f32(p + ".w", raw_w) || !f.copy_f32(p + ".b", b)) return false;

        is_dw = depthwise;
        is_convt = convt;
        const int KS = kh * kw;

        if (convt) {
            // ONNX ConvTranspose weight is [Cin_w, Cout_w, kh, kw] => dims[3]=Cin_w, dims[2]=Cout_w
            ct_cin = cout;
            ct_cout = cin;
            if (kh == 2 && kw == 2) {
                const int M4 = ct_cout * 4;
                std::vector<float> w1x1((size_t)M4 * ct_cin);
                ct_b4.resize(M4);
                for (int rkh = 0; rkh < 2; ++rkh) {
                    for (int rkw = 0; rkw < 2; ++rkw) {
                        int sub = rkh * 2 + rkw;
                        for (int oc = 0; oc < ct_cout; ++oc) {
                            int out_idx = sub * ct_cout + oc;
                            ct_b4[out_idx] = b[oc];
                            float* dst = w1x1.data() + (size_t)out_idx * ct_cin;
                            for (int ic = 0; ic < ct_cin; ++ic) {
                                dst[ic] = raw_w[((size_t)ic * ct_cout + oc) * 4 + sub];
                            }
                        }
                    }
                }
                pack_nhwc_standard(w1x1.data(), M4, ct_cin, 1, w_pack8, w_pack4, w_tail);
            } else {
                w_tail = std::move(raw_w);
            }
            return true;
        }

        if (depthwise) {
            // ONNX depthwise weight is [C, 1, kh, kw] -> pack as [KS, C]
            w_dw.resize((size_t)KS * cout);
            for (int c = 0; c < cout; ++c)
                for (int ks = 0; ks < KS; ++ks)
                    w_dw[(size_t)ks * cout + c] = raw_w[(size_t)c * KS + ks];
            return true;
        }

        pack_nhwc_standard(raw_w.data(), cout, cin, KS, w_pack8, w_pack4, w_tail);
        return true;
    }
};

struct ConvScratch {
    std::vector<const float*> ind;
    std::vector<float> zero_row;
    std::vector<float> tmp;
};

// ---------------------------------------------------------------------------
// NHWC 1x1 Conv2d (ZERO im2col, ZERO pack_b, register-fused activation!)
//   X: [P, Cin] (with optional pixel stride x_stride >= Cin, or indirection)
//   Y: [P, Cout]
// ---------------------------------------------------------------------------

inline void conv2d_1x1_nhwc_f32(
    const float* __restrict__ X, int Cin, int H, int W, int sH, int sW,
    const Conv2dWeights& cw,
    float* __restrict__ Y, int& OH, int& OW,
    int act = 0
) {
    OH = (H - 1) / sH + 1;
    OW = (W - 1) / sW + 1;
    const int P = OH * OW;
    const int Cout = cw.cout;
    const float* __restrict__ bias = cw.b.data();

    const int n8 = Cout / 8;
    const int rem8 = Cout - n8 * 8;
    const int n4 = rem8 / 4;
    const int n1 = rem8 - n4 * 4;
    const int oc4_base = n8 * 8;
    const int oc1_base = oc4_base + n4 * 4;

    const bool contiguous_x = (sH == 1 && sW == 1);
    auto x_ptr = [&](int p) -> const float* {
        if (contiguous_x) return X + (size_t)p * Cin;
        int oh = p / OW, ow = p - oh * OW;
        return X + ((size_t)(oh * sH) * W + (size_t)(ow * sW)) * Cin;
    };

#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
    constexpr int P_BLK = 64;
    for (int p0 = 0; p0 < P; p0 += P_BLK) {
        const int p_end = std::min(P, p0 + P_BLK);

        // 8-channel strips (4 pixels x 8 out-channels = 8 accumulators)
        for (int b = 0; b < n8; ++b) {
            const int oc = b * 8;
            const float* __restrict__ wp_base = cw.w_pack8.data() + (size_t)b * Cin * 8;
            const v128_t vb0 = wasm_v128_load(bias + oc);
            const v128_t vb1 = wasm_v128_load(bias + oc + 4);

            int p = p0;
            for (; p + 4 <= p_end; p += 4) {
                const float* __restrict__ x0 = x_ptr(p + 0);
                const float* __restrict__ x1 = x_ptr(p + 1);
                const float* __restrict__ x2 = x_ptr(p + 2);
                const float* __restrict__ x3 = x_ptr(p + 3);
                v128_t a00 = vb0, a01 = vb1;
                v128_t a10 = vb0, a11 = vb1;
                v128_t a20 = vb0, a21 = vb1;
                v128_t a30 = vb0, a31 = vb1;
                const float* __restrict__ wp = wp_base;
                int ic = 0;
                for (; ic + 2 <= Cin; ic += 2, wp += 16) {
                    v128_t w0 = wasm_v128_load(wp), w1 = wasm_v128_load(wp + 4), vx;
                    vx = wasm_v128_load32_splat(x0 + ic); a00 = wasm_f32x4_add(a00, wasm_f32x4_mul(vx, w0)); a01 = wasm_f32x4_add(a01, wasm_f32x4_mul(vx, w1));
                    vx = wasm_v128_load32_splat(x1 + ic); a10 = wasm_f32x4_add(a10, wasm_f32x4_mul(vx, w0)); a11 = wasm_f32x4_add(a11, wasm_f32x4_mul(vx, w1));
                    vx = wasm_v128_load32_splat(x2 + ic); a20 = wasm_f32x4_add(a20, wasm_f32x4_mul(vx, w0)); a21 = wasm_f32x4_add(a21, wasm_f32x4_mul(vx, w1));
                    vx = wasm_v128_load32_splat(x3 + ic); a30 = wasm_f32x4_add(a30, wasm_f32x4_mul(vx, w0)); a31 = wasm_f32x4_add(a31, wasm_f32x4_mul(vx, w1));

                    w0 = wasm_v128_load(wp + 8); w1 = wasm_v128_load(wp + 12);
                    vx = wasm_v128_load32_splat(x0 + ic + 1); a00 = wasm_f32x4_add(a00, wasm_f32x4_mul(vx, w0)); a01 = wasm_f32x4_add(a01, wasm_f32x4_mul(vx, w1));
                    vx = wasm_v128_load32_splat(x1 + ic + 1); a10 = wasm_f32x4_add(a10, wasm_f32x4_mul(vx, w0)); a11 = wasm_f32x4_add(a11, wasm_f32x4_mul(vx, w1));
                    vx = wasm_v128_load32_splat(x2 + ic + 1); a20 = wasm_f32x4_add(a20, wasm_f32x4_mul(vx, w0)); a21 = wasm_f32x4_add(a21, wasm_f32x4_mul(vx, w1));
                    vx = wasm_v128_load32_splat(x3 + ic + 1); a30 = wasm_f32x4_add(a30, wasm_f32x4_mul(vx, w0)); a31 = wasm_f32x4_add(a31, wasm_f32x4_mul(vx, w1));
                }
                for (; ic < Cin; ++ic, wp += 8) {
                    v128_t w0 = wasm_v128_load(wp), w1 = wasm_v128_load(wp + 4), vx;
                    vx = wasm_v128_load32_splat(x0 + ic); a00 = wasm_f32x4_add(a00, wasm_f32x4_mul(vx, w0)); a01 = wasm_f32x4_add(a01, wasm_f32x4_mul(vx, w1));
                    vx = wasm_v128_load32_splat(x1 + ic); a10 = wasm_f32x4_add(a10, wasm_f32x4_mul(vx, w0)); a11 = wasm_f32x4_add(a11, wasm_f32x4_mul(vx, w1));
                    vx = wasm_v128_load32_splat(x2 + ic); a20 = wasm_f32x4_add(a20, wasm_f32x4_mul(vx, w0)); a21 = wasm_f32x4_add(a21, wasm_f32x4_mul(vx, w1));
                    vx = wasm_v128_load32_splat(x3 + ic); a30 = wasm_f32x4_add(a30, wasm_f32x4_mul(vx, w0)); a31 = wasm_f32x4_add(a31, wasm_f32x4_mul(vx, w1));
                }
                if (act != 0) {
                    a00 = apply_act_v128(a00, act); a01 = apply_act_v128(a01, act);
                    a10 = apply_act_v128(a10, act); a11 = apply_act_v128(a11, act);
                    a20 = apply_act_v128(a20, act); a21 = apply_act_v128(a21, act);
                    a30 = apply_act_v128(a30, act); a31 = apply_act_v128(a31, act);
                }
                float* y0 = Y + (size_t)(p + 0) * Cout + oc;
                float* y1 = Y + (size_t)(p + 1) * Cout + oc;
                float* y2 = Y + (size_t)(p + 2) * Cout + oc;
                float* y3 = Y + (size_t)(p + 3) * Cout + oc;
                wasm_v128_store(y0, a00); wasm_v128_store(y0 + 4, a01);
                wasm_v128_store(y1, a10); wasm_v128_store(y1 + 4, a11);
                wasm_v128_store(y2, a20); wasm_v128_store(y2 + 4, a21);
                wasm_v128_store(y3, a30); wasm_v128_store(y3 + 4, a31);
            }
            for (; p < p_end; ++p) {
                const float* __restrict__ x0 = x_ptr(p);
                v128_t a0 = vb0, a1 = vb1;
                const float* __restrict__ wp = wp_base;
                for (int ic = 0; ic < Cin; ++ic, wp += 8) {
                    v128_t vx = wasm_v128_load32_splat(x0 + ic);
                    a0 = wasm_f32x4_add(a0, wasm_f32x4_mul(vx, wasm_v128_load(wp)));
                    a1 = wasm_f32x4_add(a1, wasm_f32x4_mul(vx, wasm_v128_load(wp + 4)));
                }
                if (act != 0) { a0 = apply_act_v128(a0, act); a1 = apply_act_v128(a1, act); }
                float* y0 = Y + (size_t)p * Cout + oc;
                wasm_v128_store(y0, a0); wasm_v128_store(y0 + 4, a1);
            }
        }

        // 4-channel strip (if Cout % 8 >= 4)
        if (n4 > 0) {
            const float* __restrict__ wp_base = cw.w_pack4.data();
            const v128_t vb = wasm_v128_load(bias + oc4_base);
            int p = p0;
            for (; p + 4 <= p_end; p += 4) {
                const float* x0 = x_ptr(p + 0); const float* x1 = x_ptr(p + 1);
                const float* x2 = x_ptr(p + 2); const float* x3 = x_ptr(p + 3);
                v128_t a0 = vb, a1 = vb, a2 = vb, a3 = vb;
                const float* wp = wp_base;
                for (int ic = 0; ic < Cin; ++ic, wp += 4) {
                    v128_t w = wasm_v128_load(wp);
                    a0 = wasm_f32x4_add(a0, wasm_f32x4_mul(wasm_v128_load32_splat(x0 + ic), w));
                    a1 = wasm_f32x4_add(a1, wasm_f32x4_mul(wasm_v128_load32_splat(x1 + ic), w));
                    a2 = wasm_f32x4_add(a2, wasm_f32x4_mul(wasm_v128_load32_splat(x2 + ic), w));
                    a3 = wasm_f32x4_add(a3, wasm_f32x4_mul(wasm_v128_load32_splat(x3 + ic), w));
                }
                if (act != 0) {
                    a0 = apply_act_v128(a0, act); a1 = apply_act_v128(a1, act);
                    a2 = apply_act_v128(a2, act); a3 = apply_act_v128(a3, act);
                }
                wasm_v128_store(Y + (size_t)(p + 0) * Cout + oc4_base, a0);
                wasm_v128_store(Y + (size_t)(p + 1) * Cout + oc4_base, a1);
                wasm_v128_store(Y + (size_t)(p + 2) * Cout + oc4_base, a2);
                wasm_v128_store(Y + (size_t)(p + 3) * Cout + oc4_base, a3);
            }
            for (; p < p_end; ++p) {
                const float* x0 = x_ptr(p);
                v128_t a0 = vb;
                const float* wp = wp_base;
                for (int ic = 0; ic < Cin; ++ic, wp += 4)
                    a0 = wasm_f32x4_add(a0, wasm_f32x4_mul(wasm_v128_load32_splat(x0 + ic), wasm_v128_load(wp)));
                if (act != 0) a0 = apply_act_v128(a0, act);
                wasm_v128_store(Y + (size_t)p * Cout + oc4_base, a0);
            }
        }

        // Scalar tail (1..3 channels)
        for (int r = 0; r < n1; ++r) {
            const int oc = oc1_base + r;
            const float* wt = cw.w_tail.data() + (size_t)r * Cin;
            const float bv = bias[oc];
            for (int p = p0; p < p_end; ++p) {
                const float* x0 = x_ptr(p);
                float acc = bv;
                for (int ic = 0; ic < Cin; ++ic) acc += x0[ic] * wt[ic];
                Y[(size_t)p * Cout + oc] = apply_act_scalar(acc, act);
            }
        }
    }
#else
    for (int p = 0; p < P; ++p) {
        const float* x0 = x_ptr(p);
        float* yp = Y + (size_t)p * Cout;
        for (int b = 0; b < n8; ++b) {
            const float* wp = cw.w_pack8.data() + (size_t)b * Cin * 8;
            float a[8];
            for (int r = 0; r < 8; ++r) a[r] = bias[b * 8 + r];
            for (int ic = 0; ic < Cin; ++ic, wp += 8) {
                float xv = x0[ic];
                for (int r = 0; r < 8; ++r) a[r] += xv * wp[r];
            }
            for (int r = 0; r < 8; ++r) yp[b * 8 + r] = apply_act_scalar(a[r], act);
        }
        if (n4 > 0) {
            const float* wp = cw.w_pack4.data();
            float a[4];
            for (int r = 0; r < 4; ++r) a[r] = bias[oc4_base + r];
            for (int ic = 0; ic < Cin; ++ic, wp += 4) {
                float xv = x0[ic];
                for (int r = 0; r < 4; ++r) a[r] += xv * wp[r];
            }
            for (int r = 0; r < 4; ++r) yp[oc4_base + r] = apply_act_scalar(a[r], act);
        }
        for (int r = 0; r < n1; ++r) {
            const float* wt = cw.w_tail.data() + (size_t)r * Cin;
            float a = bias[oc1_base + r];
            for (int ic = 0; ic < Cin; ++ic) a += x0[ic] * wt[ic];
            yp[oc1_base + r] = apply_act_scalar(a, act);
        }
    }
#endif
}

// ---------------------------------------------------------------------------
// NHWC Depthwise Conv2d (Full SIMD128 over C for BOTH stride-1 and stride-2!)
// ---------------------------------------------------------------------------

inline void conv2d_dw_nhwc_f32(
    const float* __restrict__ X, int C, int H, int W,
    const Conv2dWeights& cw,
    int sH, int sW, int pH, int pW,
    float* __restrict__ Y, int& OH, int& OW,
    int act = 0, int from = 0, int to = -1
) {
    const int kH = cw.kh, kW = cw.kw;
    OH = (H + 2 * pH - kH) / sH + 1;
    OW = (W + 2 * pW - kW) / sW + 1;
    const float* __restrict__ w_dw = cw.w_dw.data();
    const float* __restrict__ bias = cw.b.data();

    if (to < 0) to = OH;
    for (int oh = from; oh < to; ++oh) {
        const int ih0 = oh * sH - pH;
        for (int ow = 0; ow < OW; ++ow) {
            const int iw0 = ow * sW - pW;
            float* __restrict__ yp = Y + ((size_t)oh * OW + ow) * C;
            std::memcpy(yp, bias, sizeof(float) * C);

            for (int kh = 0; kh < kH; ++kh) {
                const int ih = ih0 + kh;
                if (ih < 0 || ih >= H) continue;
                const float* x_row = X + (size_t)ih * W * C;
                const int ks_row = kh * kW;
                for (int kw = 0; kw < kW; ++kw) {
                    const int iw = iw0 + kw;
                    if (iw < 0 || iw >= W) continue;
                    const float* __restrict__ xp = x_row + (size_t)iw * C;
                    const float* __restrict__ wp = w_dw + (size_t)(ks_row + kw) * C;
                    int c = 0;
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
                    for (; c + 8 <= C; c += 8) {
                        v128_t y0 = wasm_v128_load(yp + c);
                        v128_t y1 = wasm_v128_load(yp + c + 4);
                        wasm_v128_store(yp + c,     wasm_f32x4_add(y0, wasm_f32x4_mul(wasm_v128_load(xp + c),     wasm_v128_load(wp + c))));
                        wasm_v128_store(yp + c + 4, wasm_f32x4_add(y1, wasm_f32x4_mul(wasm_v128_load(xp + c + 4), wasm_v128_load(wp + c + 4))));
                    }
                    for (; c + 4 <= C; c += 4) {
                        v128_t y0 = wasm_v128_load(yp + c);
                        wasm_v128_store(yp + c, wasm_f32x4_add(y0, wasm_f32x4_mul(wasm_v128_load(xp + c), wasm_v128_load(wp + c))));
                    }
#endif
                    for (; c < C; ++c) yp[c] += xp[c] * wp[c];
                }
            }
            if (act != 0) apply_act_inplace(yp, C, act);
        }
    }
}

// ---------------------------------------------------------------------------
// NHWC General kH x kW Conv2d (XNNPACK Indirect 4x8 GEMM, ZERO im2col copy!)
// ---------------------------------------------------------------------------

inline void conv2d_nhwc_f32(
    const float* __restrict__ X, int Cin, int H, int W,
    const Conv2dWeights& cw,
    int sH, int sW, int pH, int pW, int groups,
    float* __restrict__ Y, int& OH, int& OW,
    ConvScratch& sc,
    int act = 0, int from = 0, int to = -1
) {
    if (cw.kh == 1 && cw.kw == 1 && pH == 0 && pW == 0 && groups == 1) {
        conv2d_1x1_nhwc_f32(X, Cin, H, W, sH, sW, cw, Y, OH, OW, act);
        return;
    }
    if (groups == Cin && groups == cw.cout) {
        conv2d_dw_nhwc_f32(X, Cin, H, W, cw, sH, sW, pH, pW, Y, OH, OW, act, from, to);
        return;
    }

    const int kH = cw.kh, kW = cw.kw, KS = kH * kW;
    const int Cout = cw.cout;
    const int K = KS * Cin;
    OH = (H + 2 * pH - kH) / sH + 1;
    OW = (W + 2 * pW - kW) / sW + 1;
    if (to < 0) to = OH;
    const int P = (to - from) * OW;
    Y += (size_t)from * OW * Cout;

    if (static_cast<int>(sc.zero_row.size()) < Cin) sc.zero_row.assign(Cin, 0.0f);
    const float* zptr = sc.zero_row.data();

    // Build indirection table: ind[p * KS + ks] -> pointer to Cin contiguous floats
    sc.ind.resize((size_t)P * KS);
    const float** ind = sc.ind.data();
    for (int oh = from; oh < to; ++oh) {
        const int ih0 = oh * sH - pH;
        for (int ow = 0; ow < OW; ++ow) {
            const int iw0 = ow * sW - pW;
            const float** ip = ind + ((size_t)(oh - from) * OW + ow) * KS;
            for (int kh = 0; kh < kH; ++kh) {
                const int ih = ih0 + kh;
                if (ih < 0 || ih >= H) {
                    for (int kw = 0; kw < kW; ++kw) ip[kh * kW + kw] = zptr;
                } else {
                    const float* x_row = X + (size_t)ih * W * Cin;
                    for (int kw = 0; kw < kW; ++kw) {
                        const int iw = iw0 + kw;
                        ip[kh * kW + kw] = (iw >= 0 && iw < W) ? (x_row + (size_t)iw * Cin) : zptr;
                    }
                }
            }
        }
    }

    const float* __restrict__ bias = cw.b.data();
    const int n8 = Cout / 8;
    const int rem8 = Cout - n8 * 8;
    const int n4 = rem8 / 4;
    const int n1 = rem8 - n4 * 4;
    const int oc4_base = n8 * 8;
    const int oc1_base = oc4_base + n4 * 4;

#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
    constexpr int P_BLK = 64;
    for (int p0 = 0; p0 < P; p0 += P_BLK) {
        const int p_end = std::min(P, p0 + P_BLK);

        for (int b = 0; b < n8; ++b) {
            const int oc = b * 8;
            const float* __restrict__ wp_base = cw.w_pack8.data() + (size_t)b * K * 8;
            const v128_t vb0 = wasm_v128_load(bias + oc);
            const v128_t vb1 = wasm_v128_load(bias + oc + 4);

            int p = p0;
            for (; p + 4 <= p_end; p += 4) {
                const float** ip0 = ind + (size_t)(p + 0) * KS;
                const float** ip1 = ind + (size_t)(p + 1) * KS;
                const float** ip2 = ind + (size_t)(p + 2) * KS;
                const float** ip3 = ind + (size_t)(p + 3) * KS;
                v128_t a00 = vb0, a01 = vb1;
                v128_t a10 = vb0, a11 = vb1;
                v128_t a20 = vb0, a21 = vb1;
                v128_t a30 = vb0, a31 = vb1;
                const float* __restrict__ wp = wp_base;

                if (Cin == 1) {
                    for (int ks = 0; ks < KS; ++ks, wp += 8) {
                        v128_t w0 = wasm_v128_load(wp), w1 = wasm_v128_load(wp + 4), vx;
                        vx = wasm_v128_load32_splat(ip0[ks]); a00 = wasm_f32x4_add(a00, wasm_f32x4_mul(vx, w0)); a01 = wasm_f32x4_add(a01, wasm_f32x4_mul(vx, w1));
                        vx = wasm_v128_load32_splat(ip1[ks]); a10 = wasm_f32x4_add(a10, wasm_f32x4_mul(vx, w0)); a11 = wasm_f32x4_add(a11, wasm_f32x4_mul(vx, w1));
                        vx = wasm_v128_load32_splat(ip2[ks]); a20 = wasm_f32x4_add(a20, wasm_f32x4_mul(vx, w0)); a21 = wasm_f32x4_add(a21, wasm_f32x4_mul(vx, w1));
                        vx = wasm_v128_load32_splat(ip3[ks]); a30 = wasm_f32x4_add(a30, wasm_f32x4_mul(vx, w0)); a31 = wasm_f32x4_add(a31, wasm_f32x4_mul(vx, w1));
                    }
                } else if (Cin == 3) {
                    for (int ks = 0; ks < KS; ++ks, wp += 24) {
                        const float* x0 = ip0[ks]; const float* x1 = ip1[ks];
                        const float* x2 = ip2[ks]; const float* x3 = ip3[ks];
                        for (int ic = 0; ic < 3; ++ic) {
                            v128_t w0 = wasm_v128_load(wp + ic * 8), w1 = wasm_v128_load(wp + ic * 8 + 4), vx;
                            vx = wasm_v128_load32_splat(x0 + ic); a00 = wasm_f32x4_add(a00, wasm_f32x4_mul(vx, w0)); a01 = wasm_f32x4_add(a01, wasm_f32x4_mul(vx, w1));
                            vx = wasm_v128_load32_splat(x1 + ic); a10 = wasm_f32x4_add(a10, wasm_f32x4_mul(vx, w0)); a11 = wasm_f32x4_add(a11, wasm_f32x4_mul(vx, w1));
                            vx = wasm_v128_load32_splat(x2 + ic); a20 = wasm_f32x4_add(a20, wasm_f32x4_mul(vx, w0)); a21 = wasm_f32x4_add(a21, wasm_f32x4_mul(vx, w1));
                            vx = wasm_v128_load32_splat(x3 + ic); a30 = wasm_f32x4_add(a30, wasm_f32x4_mul(vx, w0)); a31 = wasm_f32x4_add(a31, wasm_f32x4_mul(vx, w1));
                        }
                    }
                } else {
                    for (int ks = 0; ks < KS; ++ks) {
                        const float* __restrict__ x0 = ip0[ks];
                        const float* __restrict__ x1 = ip1[ks];
                        const float* __restrict__ x2 = ip2[ks];
                        const float* __restrict__ x3 = ip3[ks];
                        int ic = 0;
                        for (; ic + 2 <= Cin; ic += 2, wp += 16) {
                            v128_t w0 = wasm_v128_load(wp), w1 = wasm_v128_load(wp + 4), vx;
                            vx = wasm_v128_load32_splat(x0 + ic); a00 = wasm_f32x4_add(a00, wasm_f32x4_mul(vx, w0)); a01 = wasm_f32x4_add(a01, wasm_f32x4_mul(vx, w1));
                            vx = wasm_v128_load32_splat(x1 + ic); a10 = wasm_f32x4_add(a10, wasm_f32x4_mul(vx, w0)); a11 = wasm_f32x4_add(a11, wasm_f32x4_mul(vx, w1));
                            vx = wasm_v128_load32_splat(x2 + ic); a20 = wasm_f32x4_add(a20, wasm_f32x4_mul(vx, w0)); a21 = wasm_f32x4_add(a21, wasm_f32x4_mul(vx, w1));
                            vx = wasm_v128_load32_splat(x3 + ic); a30 = wasm_f32x4_add(a30, wasm_f32x4_mul(vx, w0)); a31 = wasm_f32x4_add(a31, wasm_f32x4_mul(vx, w1));

                            w0 = wasm_v128_load(wp + 8); w1 = wasm_v128_load(wp + 12);
                            vx = wasm_v128_load32_splat(x0 + ic + 1); a00 = wasm_f32x4_add(a00, wasm_f32x4_mul(vx, w0)); a01 = wasm_f32x4_add(a01, wasm_f32x4_mul(vx, w1));
                            vx = wasm_v128_load32_splat(x1 + ic + 1); a10 = wasm_f32x4_add(a10, wasm_f32x4_mul(vx, w0)); a11 = wasm_f32x4_add(a11, wasm_f32x4_mul(vx, w1));
                            vx = wasm_v128_load32_splat(x2 + ic + 1); a20 = wasm_f32x4_add(a20, wasm_f32x4_mul(vx, w0)); a21 = wasm_f32x4_add(a21, wasm_f32x4_mul(vx, w1));
                            vx = wasm_v128_load32_splat(x3 + ic + 1); a30 = wasm_f32x4_add(a30, wasm_f32x4_mul(vx, w0)); a31 = wasm_f32x4_add(a31, wasm_f32x4_mul(vx, w1));
                        }
                        for (; ic < Cin; ++ic, wp += 8) {
                            v128_t w0 = wasm_v128_load(wp), w1 = wasm_v128_load(wp + 4), vx;
                            vx = wasm_v128_load32_splat(x0 + ic); a00 = wasm_f32x4_add(a00, wasm_f32x4_mul(vx, w0)); a01 = wasm_f32x4_add(a01, wasm_f32x4_mul(vx, w1));
                            vx = wasm_v128_load32_splat(x1 + ic); a10 = wasm_f32x4_add(a10, wasm_f32x4_mul(vx, w0)); a11 = wasm_f32x4_add(a11, wasm_f32x4_mul(vx, w1));
                            vx = wasm_v128_load32_splat(x2 + ic); a20 = wasm_f32x4_add(a20, wasm_f32x4_mul(vx, w0)); a21 = wasm_f32x4_add(a21, wasm_f32x4_mul(vx, w1));
                            vx = wasm_v128_load32_splat(x3 + ic); a30 = wasm_f32x4_add(a30, wasm_f32x4_mul(vx, w0)); a31 = wasm_f32x4_add(a31, wasm_f32x4_mul(vx, w1));
                        }
                    }
                }
                if (act != 0) {
                    a00 = apply_act_v128(a00, act); a01 = apply_act_v128(a01, act);
                    a10 = apply_act_v128(a10, act); a11 = apply_act_v128(a11, act);
                    a20 = apply_act_v128(a20, act); a21 = apply_act_v128(a21, act);
                    a30 = apply_act_v128(a30, act); a31 = apply_act_v128(a31, act);
                }
                float* y0 = Y + (size_t)(p + 0) * Cout + oc;
                float* y1 = Y + (size_t)(p + 1) * Cout + oc;
                float* y2 = Y + (size_t)(p + 2) * Cout + oc;
                float* y3 = Y + (size_t)(p + 3) * Cout + oc;
                wasm_v128_store(y0, a00); wasm_v128_store(y0 + 4, a01);
                wasm_v128_store(y1, a10); wasm_v128_store(y1 + 4, a11);
                wasm_v128_store(y2, a20); wasm_v128_store(y2 + 4, a21);
                wasm_v128_store(y3, a30); wasm_v128_store(y3 + 4, a31);
            }
            for (; p < p_end; ++p) {
                const float** ip0 = ind + (size_t)p * KS;
                v128_t a0 = vb0, a1 = vb1;
                const float* __restrict__ wp = wp_base;
                for (int ks = 0; ks < KS; ++ks) {
                    const float* x0 = ip0[ks];
                    for (int ic = 0; ic < Cin; ++ic, wp += 8) {
                        v128_t vx = wasm_v128_load32_splat(x0 + ic);
                        a0 = wasm_f32x4_add(a0, wasm_f32x4_mul(vx, wasm_v128_load(wp)));
                        a1 = wasm_f32x4_add(a1, wasm_f32x4_mul(vx, wasm_v128_load(wp + 4)));
                    }
                }
                if (act != 0) { a0 = apply_act_v128(a0, act); a1 = apply_act_v128(a1, act); }
                float* y0 = Y + (size_t)p * Cout + oc;
                wasm_v128_store(y0, a0); wasm_v128_store(y0 + 4, a1);
            }
        }

        if (n4 > 0) {
            const float* __restrict__ wp_base = cw.w_pack4.data();
            const v128_t vb = wasm_v128_load(bias + oc4_base);
            for (int p = p0; p < p_end; ++p) {
                const float** ip0 = ind + (size_t)p * KS;
                v128_t a0 = vb;
                const float* wp = wp_base;
                for (int ks = 0; ks < KS; ++ks) {
                    const float* x0 = ip0[ks];
                    for (int ic = 0; ic < Cin; ++ic, wp += 4)
                        a0 = wasm_f32x4_add(a0, wasm_f32x4_mul(wasm_v128_load32_splat(x0 + ic), wasm_v128_load(wp)));
                }
                if (act != 0) a0 = apply_act_v128(a0, act);
                wasm_v128_store(Y + (size_t)p * Cout + oc4_base, a0);
            }
        }

        for (int r = 0; r < n1; ++r) {
            const int oc = oc1_base + r;
            const float* wt = cw.w_tail.data() + (size_t)r * K;
            const float bv = bias[oc];
            for (int p = p0; p < p_end; ++p) {
                const float** ip0 = ind + (size_t)p * KS;
                float acc = bv;
                const float* wp = wt;
                for (int ks = 0; ks < KS; ++ks) {
                    const float* x0 = ip0[ks];
                    for (int ic = 0; ic < Cin; ++ic) acc += x0[ic] * (*wp++);
                }
                Y[(size_t)p * Cout + oc] = apply_act_scalar(acc, act);
            }
        }
    }
#else
    for (int p = 0; p < P; ++p) {
        const float** ip0 = ind + (size_t)p * KS;
        float* yp = Y + (size_t)p * Cout;
        for (int b = 0; b < n8; ++b) {
            const float* wp = cw.w_pack8.data() + (size_t)b * K * 8;
            float a[8];
            for (int r = 0; r < 8; ++r) a[r] = bias[b * 8 + r];
            for (int ks = 0; ks < KS; ++ks) {
                const float* x0 = ip0[ks];
                for (int ic = 0; ic < Cin; ++ic, wp += 8) {
                    float xv = x0[ic];
                    for (int r = 0; r < 8; ++r) a[r] += xv * wp[r];
                }
            }
            for (int r = 0; r < 8; ++r) yp[b * 8 + r] = apply_act_scalar(a[r], act);
        }
        if (n4 > 0) {
            const float* wp = cw.w_pack4.data();
            float a[4];
            for (int r = 0; r < 4; ++r) a[r] = bias[oc4_base + r];
            for (int ks = 0; ks < KS; ++ks) {
                const float* x0 = ip0[ks];
                for (int ic = 0; ic < Cin; ++ic, wp += 4) {
                    float xv = x0[ic];
                    for (int r = 0; r < 4; ++r) a[r] += xv * wp[r];
                }
            }
            for (int r = 0; r < 4; ++r) yp[oc4_base + r] = apply_act_scalar(a[r], act);
        }
        for (int r = 0; r < n1; ++r) {
            const float* wp = cw.w_tail.data() + (size_t)r * K;
            float a = bias[oc1_base + r];
            for (int ks = 0; ks < KS; ++ks) {
                const float* x0 = ip0[ks];
                for (int ic = 0; ic < Cin; ++ic) a += x0[ic] * (*wp++);
            }
            yp[oc1_base + r] = apply_act_scalar(a, act);
        }
    }
#endif
}

// NHWC Pre-Packed ConvTranspose2d (2x2 stride 2, pad 0)
inline void conv_transpose2d_nhwc_f32(
    const float* __restrict__ X, int H, int W,
    const Conv2dWeights& cw,
    int sH, int sW, int pH, int pW,
    float* __restrict__ Y, int& OH, int& OW,
    ConvScratch& sc,
    int act = 0
) {
    const int Cin = cw.ct_cin, Cout = cw.ct_cout;
    OH = (H - 1) * sH - 2 * pH + cw.kh;
    OW = (W - 1) * sW - 2 * pW + cw.kw;

    if (cw.kh == 2 && cw.kw == 2 && sH == 2 && sW == 2 && pH == 0 && pW == 0) {
        const int M4 = Cout * 4;
        const int Pin = H * W;
        sc.tmp.resize((size_t)Pin * M4);
        // Reuse 1x1 NHWC GEMM with pre-packed ct weights & 4x repeated bias
        Conv2dWeights view;
        view.cout = M4; view.cin = Cin; view.kh = 1; view.kw = 1;
        // Run directly using cw.w_pack8, cw.w_pack4, cw.w_tail, cw.ct_b4 without copying!
        const float* __restrict__ bias = cw.ct_b4.data();
        const int n8 = M4 / 8;
        const int rem8 = M4 - n8 * 8;
        const int n4 = rem8 / 4;
        const int n1 = rem8 - n4 * 4;
        const int oc4_base = n8 * 8;
        const int oc1_base = oc4_base + n4 * 4;
        float* __restrict__ Tbuf = sc.tmp.data();

#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
        constexpr int P_BLK = 64;
        for (int p0 = 0; p0 < Pin; p0 += P_BLK) {
            const int p_end = std::min(Pin, p0 + P_BLK);
            for (int b = 0; b < n8; ++b) {
                const int oc = b * 8;
                const float* __restrict__ wp_base = cw.w_pack8.data() + (size_t)b * Cin * 8;
                const v128_t vb0 = wasm_v128_load(bias + oc);
                const v128_t vb1 = wasm_v128_load(bias + oc + 4);
                int p = p0;
                for (; p + 4 <= p_end; p += 4) {
                    const float* x0 = X + (size_t)(p + 0) * Cin;
                    const float* x1 = X + (size_t)(p + 1) * Cin;
                    const float* x2 = X + (size_t)(p + 2) * Cin;
                    const float* x3 = X + (size_t)(p + 3) * Cin;
                    v128_t a00 = vb0, a01 = vb1, a10 = vb0, a11 = vb1;
                    v128_t a20 = vb0, a21 = vb1, a30 = vb0, a31 = vb1;
                    const float* wp = wp_base;
                    for (int ic = 0; ic < Cin; ++ic, wp += 8) {
                        v128_t w0 = wasm_v128_load(wp), w1 = wasm_v128_load(wp + 4), vx;
                        vx = wasm_v128_load32_splat(x0 + ic); a00 = wasm_f32x4_add(a00, wasm_f32x4_mul(vx, w0)); a01 = wasm_f32x4_add(a01, wasm_f32x4_mul(vx, w1));
                        vx = wasm_v128_load32_splat(x1 + ic); a10 = wasm_f32x4_add(a10, wasm_f32x4_mul(vx, w0)); a11 = wasm_f32x4_add(a11, wasm_f32x4_mul(vx, w1));
                        vx = wasm_v128_load32_splat(x2 + ic); a20 = wasm_f32x4_add(a20, wasm_f32x4_mul(vx, w0)); a21 = wasm_f32x4_add(a21, wasm_f32x4_mul(vx, w1));
                        vx = wasm_v128_load32_splat(x3 + ic); a30 = wasm_f32x4_add(a30, wasm_f32x4_mul(vx, w0)); a31 = wasm_f32x4_add(a31, wasm_f32x4_mul(vx, w1));
                    }
                    if (act != 0) {
                        a00 = apply_act_v128(a00, act); a01 = apply_act_v128(a01, act);
                        a10 = apply_act_v128(a10, act); a11 = apply_act_v128(a11, act);
                        a20 = apply_act_v128(a20, act); a21 = apply_act_v128(a21, act);
                        a30 = apply_act_v128(a30, act); a31 = apply_act_v128(a31, act);
                    }
                    wasm_v128_store(Tbuf + (size_t)(p + 0) * M4 + oc, a00); wasm_v128_store(Tbuf + (size_t)(p + 0) * M4 + oc + 4, a01);
                    wasm_v128_store(Tbuf + (size_t)(p + 1) * M4 + oc, a10); wasm_v128_store(Tbuf + (size_t)(p + 1) * M4 + oc + 4, a11);
                    wasm_v128_store(Tbuf + (size_t)(p + 2) * M4 + oc, a20); wasm_v128_store(Tbuf + (size_t)(p + 2) * M4 + oc + 4, a21);
                    wasm_v128_store(Tbuf + (size_t)(p + 3) * M4 + oc, a30); wasm_v128_store(Tbuf + (size_t)(p + 3) * M4 + oc + 4, a31);
                }
                for (; p < p_end; ++p) {
                    const float* x0 = X + (size_t)p * Cin;
                    v128_t a0 = vb0, a1 = vb1;
                    const float* wp = wp_base;
                    for (int ic = 0; ic < Cin; ++ic, wp += 8) {
                        v128_t vx = wasm_v128_load32_splat(x0 + ic);
                        a0 = wasm_f32x4_add(a0, wasm_f32x4_mul(vx, wasm_v128_load(wp)));
                        a1 = wasm_f32x4_add(a1, wasm_f32x4_mul(vx, wasm_v128_load(wp + 4)));
                    }
                    if (act != 0) { a0 = apply_act_v128(a0, act); a1 = apply_act_v128(a1, act); }
                    wasm_v128_store(Tbuf + (size_t)p * M4 + oc, a0); wasm_v128_store(Tbuf + (size_t)p * M4 + oc + 4, a1);
                }
            }
            if (n4 > 0) {
                const float* __restrict__ wp_base = cw.w_pack4.data();
                const v128_t vb = wasm_v128_load(bias + oc4_base);
                int p = p0;
                for (; p + 4 <= p_end; p += 4) {
                    const float* x0 = X + (size_t)(p + 0) * Cin; const float* x1 = X + (size_t)(p + 1) * Cin;
                    const float* x2 = X + (size_t)(p + 2) * Cin; const float* x3 = X + (size_t)(p + 3) * Cin;
                    v128_t a0 = vb, a1 = vb, a2 = vb, a3 = vb;
                    const float* wp = wp_base;
                    for (int ic = 0; ic < Cin; ++ic, wp += 4) {
                        v128_t w = wasm_v128_load(wp);
                        a0 = wasm_f32x4_add(a0, wasm_f32x4_mul(wasm_v128_load32_splat(x0 + ic), w));
                        a1 = wasm_f32x4_add(a1, wasm_f32x4_mul(wasm_v128_load32_splat(x1 + ic), w));
                        a2 = wasm_f32x4_add(a2, wasm_f32x4_mul(wasm_v128_load32_splat(x2 + ic), w));
                        a3 = wasm_f32x4_add(a3, wasm_f32x4_mul(wasm_v128_load32_splat(x3 + ic), w));
                    }
                    if (act != 0) {
                        a0 = apply_act_v128(a0, act); a1 = apply_act_v128(a1, act);
                        a2 = apply_act_v128(a2, act); a3 = apply_act_v128(a3, act);
                    }
                    wasm_v128_store(Tbuf + (size_t)(p + 0) * M4 + oc4_base, a0);
                    wasm_v128_store(Tbuf + (size_t)(p + 1) * M4 + oc4_base, a1);
                    wasm_v128_store(Tbuf + (size_t)(p + 2) * M4 + oc4_base, a2);
                    wasm_v128_store(Tbuf + (size_t)(p + 3) * M4 + oc4_base, a3);
                }
                for (; p < p_end; ++p) {
                    const float* x0 = X + (size_t)p * Cin;
                    v128_t a0 = vb;
                    const float* wp = wp_base;
                    for (int ic = 0; ic < Cin; ++ic, wp += 4)
                        a0 = wasm_f32x4_add(a0, wasm_f32x4_mul(wasm_v128_load32_splat(x0 + ic), wasm_v128_load(wp)));
                    if (act != 0) a0 = apply_act_v128(a0, act);
                    wasm_v128_store(Tbuf + (size_t)p * M4 + oc4_base, a0);
                }
            }
            for (int r = 0; r < n1; ++r) {
                const int oc = oc1_base + r;
                const float* wt = cw.w_tail.data() + (size_t)r * Cin;
                for (int p = p0; p < p_end; ++p) {
                    const float* x0 = X + (size_t)p * Cin;
                    float acc = bias[oc];
                    for (int ic = 0; ic < Cin; ++ic) acc += x0[ic] * wt[ic];
                    Tbuf[(size_t)p * M4 + oc] = apply_act_scalar(acc, act);
                }
            }
        }
#else
        for (int p = 0; p < Pin; ++p) {
            const float* x0 = X + (size_t)p * Cin;
            float* tp = Tbuf + (size_t)p * M4;
            for (int b = 0; b < n8; ++b) {
                const float* wp = cw.w_pack8.data() + (size_t)b * Cin * 8;
                float a[8];
                for (int r = 0; r < 8; ++r) a[r] = bias[b * 8 + r];
                for (int ic = 0; ic < Cin; ++ic, wp += 8) {
                    float xv = x0[ic];
                    for (int r = 0; r < 8; ++r) a[r] += xv * wp[r];
                }
                for (int r = 0; r < 8; ++r) tp[b * 8 + r] = apply_act_scalar(a[r], act);
            }
            if (n4 > 0) {
                const float* wp = cw.w_pack4.data();
                float a[4];
                for (int r = 0; r < 4; ++r) a[r] = bias[oc4_base + r];
                for (int ic = 0; ic < Cin; ++ic, wp += 4) {
                    float xv = x0[ic];
                    for (int r = 0; r < 4; ++r) a[r] += xv * wp[r];
                }
                for (int r = 0; r < 4; ++r) tp[oc4_base + r] = apply_act_scalar(a[r], act);
            }
            for (int r = 0; r < n1; ++r) {
                const float* wt = cw.w_tail.data() + (size_t)r * Cin;
                float a = bias[oc1_base + r];
                for (int ic = 0; ic < Cin; ++ic) a += x0[ic] * wt[ic];
                tp[oc1_base + r] = apply_act_scalar(a, act);
            }
        }
#endif
        // Scatter [H, W, 2, 2, Cout] -> [2H, 2W, Cout] (just 2 memcpys of 2*Cout floats per pixel!)
        const size_t row_bytes = sizeof(float) * 2 * Cout;
        for (int ih = 0; ih < H; ++ih) {
            float* y_r0 = Y + (size_t)(ih * 2 + 0) * OW * Cout;
            float* y_r1 = Y + (size_t)(ih * 2 + 1) * OW * Cout;
            const float* t_row = Tbuf + (size_t)ih * W * M4;
            for (int iw = 0; iw < W; ++iw) {
                const float* tp = t_row + (size_t)iw * M4;
                std::memcpy(y_r0 + (size_t)(iw * 2) * Cout, tp,            row_bytes);
                std::memcpy(y_r1 + (size_t)(iw * 2) * Cout, tp + 2 * Cout, row_bytes);
            }
        }
        return;
    }

    // Fallback general ConvTranspose2d in NHWC
    const int P = OH * OW;
    for (int p = 0; p < P; ++p) std::memcpy(Y + (size_t)p * Cout, cw.b.data(), sizeof(float) * Cout);
    for (int ih = 0; ih < H; ++ih) {
        for (int iw = 0; iw < W; ++iw) {
            const float* xp = X + ((size_t)ih * W + iw) * Cin;
            for (int kh = 0; kh < cw.kh; ++kh) {
                int oh = ih * sH - pH + kh;
                if (oh < 0 || oh >= OH) continue;
                for (int kw = 0; kw < cw.kw; ++kw) {
                    int ow = iw * sW - pW + kw;
                    if (ow < 0 || ow >= OW) continue;
                    float* yp = Y + ((size_t)oh * OW + ow) * Cout;
                    for (int ic = 0; ic < Cin; ++ic) {
                        float xv = xp[ic];
                        for (int oc = 0; oc < Cout; ++oc)
                            yp[oc] += xv * cw.w_tail[((size_t)ic * Cout + oc) * cw.kh * cw.kw + kh * cw.kw + kw];
                    }
                }
            }
        }
    }
    if (act != 0) apply_act_inplace(Y, (size_t)P * Cout, act);
}

// ---------------------------------------------------------------------------
// SIMD128 DynamicQuantizeLinear + 4x2 / 1x4 i16xi8 Linear
// ---------------------------------------------------------------------------

struct QLinear {
    int in_dim = 0;
    int out_dim = 0;
    float w_scale = 1.0f;
    std::vector<int8_t>  w;
    std::vector<int32_t> w_rsum;
    std::vector<float>   b;

    bool load(const GGUFFile& f, const std::string& prefix) {
        const TensorInfo* wt = f.get(prefix + ".w");
        if (!wt || wt->dims.size() != 2) return false;
        in_dim  = static_cast<int>(wt->dims[0]);
        out_dim = static_cast<int>(wt->dims[1]);
        std::vector<float> s;
        if (!f.copy_i8(prefix + ".w", w) || !f.copy_f32(prefix + ".s", s) || !f.copy_f32(prefix + ".b", b))
            return false;
        if (s.empty() || static_cast<int>(b.size()) != out_dim) return false;
        w_scale = s[0];
        w_rsum.resize(out_dim);
        for (int n = 0; n < out_dim; ++n) {
            int32_t acc = 0;
            const int8_t* wn = w.data() + (size_t)n * in_dim;
            for (int k = 0; k < in_dim; ++k) acc += wn[k];
            w_rsum[n] = acc;
        }
        return true;
    }
};

struct QuantAct {
    std::vector<int16_t> q;
    float scale = 1.0f;
    int32_t zp = 0;
};

inline void dynamic_quantize_tensor(const float* x, int n, QuantAct& qa) {
    qa.q.resize(n);
    float mn = 0.0f, mx = 0.0f;
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
    v128_t vmn = wasm_f32x4_splat(0.0f), vmx = wasm_f32x4_splat(0.0f);
    int i = 0;
    for (; i + 4 <= n; i += 4) {
        v128_t v = wasm_v128_load(x + i);
        vmn = wasm_f32x4_min(vmn, v);
        vmx = wasm_f32x4_max(vmx, v);
    }
    float tmp_mn[4], tmp_mx[4];
    wasm_v128_store(tmp_mn, vmn); wasm_v128_store(tmp_mx, vmx);
    mn = std::min({tmp_mn[0], tmp_mn[1], tmp_mn[2], tmp_mn[3]});
    mx = std::max({tmp_mx[0], tmp_mx[1], tmp_mx[2], tmp_mx[3]});
    for (; i < n; ++i) { if (x[i] < mn) mn = x[i]; if (x[i] > mx) mx = x[i]; }
#else
    for (int i = 0; i < n; ++i) { if (x[i] < mn) mn = x[i]; if (x[i] > mx) mx = x[i]; }
#endif
    float scale = (mx - mn) / 255.0f;
    if (scale <= 0.0f) scale = 1.0f;
    float inv_scale = 1.0f / scale;
    float zp_f = std::nearbyintf(-mn * inv_scale);
    if (zp_f < 0.0f) zp_f = 0.0f;
    if (zp_f > 255.0f) zp_f = 255.0f;
    qa.scale = scale;
    qa.zp = static_cast<int32_t>(zp_f);

#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
    const v128_t vinv = wasm_f32x4_splat(inv_scale), vzp = wasm_f32x4_splat(zp_f);
    const v128_t v0 = wasm_f32x4_splat(0.0f), v255 = wasm_f32x4_splat(255.0f);
    i = 0;
    for (; i + 8 <= n; i += 8) {
        v128_t a = wasm_f32x4_nearest(wasm_f32x4_add(wasm_f32x4_mul(wasm_v128_load(x + i), vinv), vzp));
        v128_t b = wasm_f32x4_nearest(wasm_f32x4_add(wasm_f32x4_mul(wasm_v128_load(x + i + 4), vinv), vzp));
        a = wasm_f32x4_min(wasm_f32x4_max(a, v0), v255);
        b = wasm_f32x4_min(wasm_f32x4_max(b, v0), v255);
        wasm_v128_store(qa.q.data() + i, wasm_i16x8_narrow_i32x4(wasm_i32x4_trunc_sat_f32x4(a), wasm_i32x4_trunc_sat_f32x4(b)));
    }
    for (; i < n; ++i) {
        float v = std::nearbyintf(x[i] * inv_scale + zp_f);
        qa.q[i] = static_cast<int16_t>(std::min(255.0f, std::max(0.0f, v)));
    }
#else
    for (int i = 0; i < n; ++i) {
        float v = std::nearbyintf(x[i] * inv_scale + zp_f);
        qa.q[i] = static_cast<int16_t>(std::min(255.0f, std::max(0.0f, v)));
    }
#endif
}

#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
inline int32_t hsum_i32x4(v128_t v) {
    v128_t s = wasm_i32x4_add(v, wasm_i32x4_shuffle(v, v, 2, 3, 0, 1));
    s = wasm_i32x4_add(s, wasm_i32x4_shuffle(s, s, 1, 0, 3, 2));
    return wasm_i32x4_extract_lane(s, 0);
}
inline float hsum_f32x4(v128_t v) {
    v128_t s = wasm_f32x4_add(v, wasm_i32x4_shuffle(v, v, 2, 3, 0, 1));
    s = wasm_f32x4_add(s, wasm_i32x4_shuffle(s, s, 1, 0, 3, 2));
    return wasm_f32x4_extract_lane(s, 0);
}
#endif

// Set by the host when the processor has something faster for this. Four rows against two; the sums must be the same.
inline void (*fast_dots)(const int16_t* q, const int8_t* w, const int32_t* rsum, int K, int32_t* out) = nullptr;

inline void qlinear_forward(const QLinear& lin, const QuantAct& qa, int T, float* Y) {
    const int K = lin.in_dim;
    const int N = lin.out_dim;
    const float sc = qa.scale * lin.w_scale;
    const int32_t zp = qa.zp;
    const int16_t* Q = qa.q.data();
    const int8_t*  W = lin.w.data();
    const int32_t* rsum = lin.w_rsum.data();
    const float*   B = lin.b.data();

#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
    int t = 0;
    for (; t + 4 <= T; t += 4) {
        const int16_t* q0 = Q + (size_t)(t + 0) * K;
        const int16_t* q1 = Q + (size_t)(t + 1) * K;
        const int16_t* q2 = Q + (size_t)(t + 2) * K;
        const int16_t* q3 = Q + (size_t)(t + 3) * K;
        float* y0 = Y + (size_t)(t + 0) * N;
        float* y1 = Y + (size_t)(t + 1) * N;
        float* y2 = Y + (size_t)(t + 2) * N;
        float* y3 = Y + (size_t)(t + 3) * N;

        int n = 0;
        if (fast_dots) for (; n + 2 <= N; n += 2) {
            int32_t s[8];
            fast_dots(q0, W + (size_t)n * K, rsum + n, K, s);
            const int32_t z0 = zp * rsum[n + 0], z1 = zp * rsum[n + 1];
            const float b0 = B[n + 0], b1 = B[n + 1];
            y0[n + 0] = static_cast<float>(s[0] - z0) * sc + b0; y0[n + 1] = static_cast<float>(s[1] - z1) * sc + b1;
            y1[n + 0] = static_cast<float>(s[2] - z0) * sc + b0; y1[n + 1] = static_cast<float>(s[3] - z1) * sc + b1;
            y2[n + 0] = static_cast<float>(s[4] - z0) * sc + b0; y2[n + 1] = static_cast<float>(s[5] - z1) * sc + b1;
            y3[n + 0] = static_cast<float>(s[6] - z0) * sc + b0; y3[n + 1] = static_cast<float>(s[7] - z1) * sc + b1;
        }
        for (; n + 2 <= N; n += 2) {
            const int8_t* w0 = W + (size_t)(n + 0) * K;
            const int8_t* w1 = W + (size_t)(n + 1) * K;
            v128_t c00 = wasm_i32x4_splat(0), c01 = wasm_i32x4_splat(0);
            v128_t c10 = wasm_i32x4_splat(0), c11 = wasm_i32x4_splat(0);
            v128_t c20 = wasm_i32x4_splat(0), c21 = wasm_i32x4_splat(0);
            v128_t c30 = wasm_i32x4_splat(0), c31 = wasm_i32x4_splat(0);
            int k = 0;
            for (; k + 16 <= K; k += 16) {
                v128_t vw0a = wasm_i16x8_load8x8(w0 + k), vw1a = wasm_i16x8_load8x8(w1 + k), vq;
                vq = wasm_v128_load(q0 + k); c00 = wasm_i32x4_add(c00, wasm_i32x4_dot_i16x8(vq, vw0a)); c01 = wasm_i32x4_add(c01, wasm_i32x4_dot_i16x8(vq, vw1a));
                vq = wasm_v128_load(q1 + k); c10 = wasm_i32x4_add(c10, wasm_i32x4_dot_i16x8(vq, vw0a)); c11 = wasm_i32x4_add(c11, wasm_i32x4_dot_i16x8(vq, vw1a));
                vq = wasm_v128_load(q2 + k); c20 = wasm_i32x4_add(c20, wasm_i32x4_dot_i16x8(vq, vw0a)); c21 = wasm_i32x4_add(c21, wasm_i32x4_dot_i16x8(vq, vw1a));
                vq = wasm_v128_load(q3 + k); c30 = wasm_i32x4_add(c30, wasm_i32x4_dot_i16x8(vq, vw0a)); c31 = wasm_i32x4_add(c31, wasm_i32x4_dot_i16x8(vq, vw1a));

                v128_t vw0b = wasm_i16x8_load8x8(w0 + k + 8), vw1b = wasm_i16x8_load8x8(w1 + k + 8);
                vq = wasm_v128_load(q0 + k + 8); c00 = wasm_i32x4_add(c00, wasm_i32x4_dot_i16x8(vq, vw0b)); c01 = wasm_i32x4_add(c01, wasm_i32x4_dot_i16x8(vq, vw1b));
                vq = wasm_v128_load(q1 + k + 8); c10 = wasm_i32x4_add(c10, wasm_i32x4_dot_i16x8(vq, vw0b)); c11 = wasm_i32x4_add(c11, wasm_i32x4_dot_i16x8(vq, vw1b));
                vq = wasm_v128_load(q2 + k + 8); c20 = wasm_i32x4_add(c20, wasm_i32x4_dot_i16x8(vq, vw0b)); c21 = wasm_i32x4_add(c21, wasm_i32x4_dot_i16x8(vq, vw1b));
                vq = wasm_v128_load(q3 + k + 8); c30 = wasm_i32x4_add(c30, wasm_i32x4_dot_i16x8(vq, vw0b)); c31 = wasm_i32x4_add(c31, wasm_i32x4_dot_i16x8(vq, vw1b));
            }
            int32_t s00 = hsum_i32x4(c00), s01 = hsum_i32x4(c01);
            int32_t s10 = hsum_i32x4(c10), s11 = hsum_i32x4(c11);
            int32_t s20 = hsum_i32x4(c20), s21 = hsum_i32x4(c21);
            int32_t s30 = hsum_i32x4(c30), s31 = hsum_i32x4(c31);
            for (; k < K; ++k) {
                int32_t kw0 = w0[k], kw1 = w1[k];
                s00 += q0[k] * kw0; s01 += q0[k] * kw1;
                s10 += q1[k] * kw0; s11 += q1[k] * kw1;
                s20 += q2[k] * kw0; s21 += q2[k] * kw1;
                s30 += q3[k] * kw0; s31 += q3[k] * kw1;
            }
            const int32_t z0 = zp * rsum[n + 0], z1 = zp * rsum[n + 1];
            const float b0 = B[n + 0], b1 = B[n + 1];
            y0[n + 0] = static_cast<float>(s00 - z0) * sc + b0; y0[n + 1] = static_cast<float>(s01 - z1) * sc + b1;
            y1[n + 0] = static_cast<float>(s10 - z0) * sc + b0; y1[n + 1] = static_cast<float>(s11 - z1) * sc + b1;
            y2[n + 0] = static_cast<float>(s20 - z0) * sc + b0; y2[n + 1] = static_cast<float>(s21 - z1) * sc + b1;
            y3[n + 0] = static_cast<float>(s30 - z0) * sc + b0; y3[n + 1] = static_cast<float>(s31 - z1) * sc + b1;
        }
        for (; n < N; ++n) {
            const int8_t* w0 = W + (size_t)n * K;
            v128_t c0 = wasm_i32x4_splat(0), c1 = wasm_i32x4_splat(0);
            v128_t c2 = wasm_i32x4_splat(0), c3 = wasm_i32x4_splat(0);
            int k = 0;
            for (; k + 8 <= K; k += 8) {
                v128_t vw = wasm_i16x8_load8x8(w0 + k);
                c0 = wasm_i32x4_add(c0, wasm_i32x4_dot_i16x8(wasm_v128_load(q0 + k), vw));
                c1 = wasm_i32x4_add(c1, wasm_i32x4_dot_i16x8(wasm_v128_load(q1 + k), vw));
                c2 = wasm_i32x4_add(c2, wasm_i32x4_dot_i16x8(wasm_v128_load(q2 + k), vw));
                c3 = wasm_i32x4_add(c3, wasm_i32x4_dot_i16x8(wasm_v128_load(q3 + k), vw));
            }
            int32_t s0 = hsum_i32x4(c0), s1 = hsum_i32x4(c1), s2 = hsum_i32x4(c2), s3 = hsum_i32x4(c3);
            for (; k < K; ++k) { int32_t kw = w0[k]; s0 += q0[k]*kw; s1 += q1[k]*kw; s2 += q2[k]*kw; s3 += q3[k]*kw; }
            const int32_t z0 = zp * rsum[n]; const float b0 = B[n];
            y0[n] = static_cast<float>(s0 - z0) * sc + b0;
            y1[n] = static_cast<float>(s1 - z0) * sc + b0;
            y2[n] = static_cast<float>(s2 - z0) * sc + b0;
            y3[n] = static_cast<float>(s3 - z0) * sc + b0;
        }
    }
    for (; t < T; ++t) {
        const int16_t* q0 = Q + (size_t)t * K;
        float* y0 = Y + (size_t)t * N;
        int n = 0;
        for (; n + 4 <= N; n += 4) {
            const int8_t* w0 = W + (size_t)(n + 0) * K;
            const int8_t* w1 = W + (size_t)(n + 1) * K;
            const int8_t* w2 = W + (size_t)(n + 2) * K;
            const int8_t* w3 = W + (size_t)(n + 3) * K;
            v128_t c0 = wasm_i32x4_splat(0), c1 = wasm_i32x4_splat(0);
            v128_t c2 = wasm_i32x4_splat(0), c3 = wasm_i32x4_splat(0);
            int k = 0;
            for (; k + 8 <= K; k += 8) {
                v128_t vq = wasm_v128_load(q0 + k);
                c0 = wasm_i32x4_add(c0, wasm_i32x4_dot_i16x8(vq, wasm_i16x8_load8x8(w0 + k)));
                c1 = wasm_i32x4_add(c1, wasm_i32x4_dot_i16x8(vq, wasm_i16x8_load8x8(w1 + k)));
                c2 = wasm_i32x4_add(c2, wasm_i32x4_dot_i16x8(vq, wasm_i16x8_load8x8(w2 + k)));
                c3 = wasm_i32x4_add(c3, wasm_i32x4_dot_i16x8(vq, wasm_i16x8_load8x8(w3 + k)));
            }
            int32_t s0 = hsum_i32x4(c0), s1 = hsum_i32x4(c1), s2 = hsum_i32x4(c2), s3 = hsum_i32x4(c3);
            for (; k < K; ++k) { int32_t qv = q0[k]; s0 += qv*w0[k]; s1 += qv*w1[k]; s2 += qv*w2[k]; s3 += qv*w3[k]; }
            y0[n + 0] = static_cast<float>(s0 - zp * rsum[n + 0]) * sc + B[n + 0];
            y0[n + 1] = static_cast<float>(s1 - zp * rsum[n + 1]) * sc + B[n + 1];
            y0[n + 2] = static_cast<float>(s2 - zp * rsum[n + 2]) * sc + B[n + 2];
            y0[n + 3] = static_cast<float>(s3 - zp * rsum[n + 3]) * sc + B[n + 3];
        }
        for (; n < N; ++n) {
            const int8_t* w0 = W + (size_t)n * K;
            int32_t s0 = 0;
            for (int k = 0; k < K; ++k) s0 += q0[k] * w0[k];
            y0[n] = static_cast<float>(s0 - zp * rsum[n]) * sc + B[n];
        }
    }
#else
    for (int t = 0; t < T; ++t) {
        const int16_t* q0 = Q + (size_t)t * K;
        float* y0 = Y + (size_t)t * N;
        for (int n = 0; n < N; ++n) {
            const int8_t* wn = W + (size_t)n * K;
            int32_t s = 0;
            for (int k = 0; k < K; ++k) s += q0[k] * wn[k];
            y0[n] = static_cast<float>(s - zp * rsum[n]) * sc + B[n];
        }
    }
#endif
}

inline void layernorm(const float* x, const float* w, const float* b, int T, int D, float* y) {
    const float eps = 1e-5f;
    const float invD = 1.0f / static_cast<float>(D);
    for (int t = 0; t < T; ++t) {
        const float* xt = x + (size_t)t * D;
        float* yt = y + (size_t)t * D;
        float sum = 0.0f, vs = 0.0f;
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
        v128_t vsum = wasm_f32x4_splat(0.0f);
        int d = 0;
        for (; d + 4 <= D; d += 4) vsum = wasm_f32x4_add(vsum, wasm_v128_load(xt + d));
        sum = hsum_f32x4(vsum);
        for (; d < D; ++d) sum += xt[d];
        float mean = sum * invD;
        v128_t vm = wasm_f32x4_splat(mean), vvs = wasm_f32x4_splat(0.0f);
        d = 0;
        for (; d + 4 <= D; d += 4) {
            v128_t diff = wasm_f32x4_sub(wasm_v128_load(xt + d), vm);
            vvs = wasm_f32x4_add(vvs, wasm_f32x4_mul(diff, diff));
        }
        vs = hsum_f32x4(vvs);
        for (; d < D; ++d) { float diff = xt[d] - mean; vs += diff * diff; }
        float inv = 1.0f / std::sqrt(vs * invD + eps);
        const v128_t vi = wasm_f32x4_splat(inv);
        d = 0;
        for (; d + 4 <= D; d += 4) {
            v128_t vx = wasm_f32x4_mul(wasm_f32x4_sub(wasm_v128_load(xt + d), vm), vi);
            wasm_v128_store(yt + d, wasm_f32x4_add(wasm_f32x4_mul(vx, wasm_v128_load(w + d)), wasm_v128_load(b + d)));
        }
        for (; d < D; ++d) yt[d] = (xt[d] - mean) * inv * w[d] + b[d];
#else
        for (int d = 0; d < D; ++d) sum += xt[d];
        float mean = sum * invD;
        for (int d = 0; d < D; ++d) { float diff = xt[d] - mean; vs += diff * diff; }
        float inv = 1.0f / std::sqrt(vs * invD + eps);
        for (int d = 0; d < D; ++d) yt[d] = (xt[d] - mean) * inv * w[d] + b[d];
#endif
    }
}

// ---------------------------------------------------------------------------
// 1. GlyphCore Recognizer Model (NHWC CNN Backbone + Conformer + CTC Head)
// ---------------------------------------------------------------------------

struct LNWeights {
    std::vector<float> w, b;
    bool load(const GGUFFile& f, const std::string& p) {
        return f.copy_f32(p + ".w", w) && f.copy_f32(p + ".b", b);
    }
};

struct ConformerBlock {
    LNWeights n1, n2, n3;
    QLinear qkv, proj, pw1, pw2, ff0, ff3;
    std::vector<float> dw_w_kt, dw_b;
    int dw_k = 7;

    bool load(const GGUFFile& f, int idx, int dim) {
        std::string p = "b." + std::to_string(idx);
        const TensorInfo* dwt = f.get(p + ".dw.w");
        if (!dwt || dwt->dims.size() != 2) return false;
        dw_k = static_cast<int>(dwt->dims[0]);
        std::vector<float> raw_dw;
        if (!n1.load(f, p + ".n1") || !n2.load(f, p + ".n2") || !n3.load(f, p + ".n3") ||
            !qkv.load(f, p + ".qkv") || !proj.load(f, p + ".proj") ||
            !pw1.load(f, p + ".pw1") || !pw2.load(f, p + ".pw2") ||
            !ff0.load(f, p + ".ff0") || !ff3.load(f, p + ".ff3") ||
            !f.copy_f32(p + ".dw.w", raw_dw) || !f.copy_f32(p + ".dw.b", dw_b))
            return false;
        dw_w_kt.resize((size_t)dw_k * dim);
        for (int d = 0; d < dim; ++d)
            for (int kk = 0; kk < dw_k; ++kk)
                dw_w_kt[(size_t)kk * dim + d] = raw_dw[(size_t)d * dw_k + kk];
        return true;
    }
};

struct CoreScratch {
    std::vector<float> norm_in;
    std::vector<float> buf_a, buf_b, buf_c;
    ConvScratch conv_sc;
    std::vector<float> seq_x, seq_ln, qkv, attn_out, attn_scores, pw1_out, glu, dw_out, ff_mid, tmp;
    QuantAct qa;
};

struct GlyphCoreModel {
    int height = 64;
    int dim = 256;
    int depth = 5;
    int heads = 4;
    int num_classes = 281;

    Conv2dWeights bb0, bb1;
    struct ResWeights { Conv2dWeights c1, sc, c2; } res[4];
    LNWeights proj_ln, final_ln;
    QLinear proj_fc, head;
    std::vector<ConformerBlock> blocks;
    CoreScratch scratch;
    std::string error;

    bool load(const uint8_t* buf, size_t len) {
        GGUFFile f;
        if (!f.parse(buf, len)) { error = f.error; return false; }
        auto it = f.kv_str.find("general.architecture");
        if (it == f.kv_str.end() || it->second != "glyph_core") {
            error = "Not a glyph_core GGUF file";
            return false;
        }
        height      = static_cast<int>(f.kv_u32["glyph.height"]);
        dim         = static_cast<int>(f.kv_u32["glyph.dim"]);
        depth       = static_cast<int>(f.kv_u32["glyph.depth"]);
        heads       = static_cast<int>(f.kv_u32["glyph.heads"]);
        num_classes = static_cast<int>(f.kv_u32["glyph.num_classes"]);
        if (height <= 0 || height % 16 != 0 || dim <= 0 || depth <= 0 || heads <= 0 || dim % heads != 0) {
            error = "Invalid glyph_core metadata";
            return false;
        }
        if (!bb0.load(f, "bb.0") || !bb1.load(f, "bb.1")) { error = "Missing backbone stem"; return false; }
        for (int i = 0; i < 4; ++i) {
            std::string p = "bb.r" + std::to_string(i);
            if (!res[i].c1.load(f, p + ".c1") || !res[i].sc.load(f, p + ".sc") || !res[i].c2.load(f, p + ".c2")) {
                error = "Missing backbone res block " + std::to_string(i);
                return false;
            }
        }
        if (!proj_ln.load(f, "proj.ln") || !proj_fc.load(f, "proj.fc") ||
            !final_ln.load(f, "norm") || !head.load(f, "head")) {
            error = "Missing proj/head weights";
            return false;
        }
        blocks.resize(depth);
        for (int i = 0; i < depth; ++i) {
            if (!blocks[i].load(f, i, dim)) { error = "Missing conformer block " + std::to_string(i); return false; }
        }
        return true;
    }

    int forward(const float* img, int W, std::vector<float>& out_logits) {
        if (W <= 0) { out_logits.clear(); return 0; }
        auto& S = scratch;
        const int H = height;
        const int N_pix = H * W;

        // 1. Per-image z-score normalize (already NHWC since C=1!)
        S.norm_in.resize(N_pix);
        double sum = 0.0;
        for (int i = 0; i < N_pix; ++i) sum += img[i];
        float mean = static_cast<float>(sum / static_cast<double>(N_pix));
        double sq = 0.0;
        for (int i = 0; i < N_pix; ++i) {
            double d = static_cast<double>(img[i]) - static_cast<double>(mean);
            sq += d * d;
        }
        float sd = (N_pix > 1) ? static_cast<float>(std::sqrt(sq / static_cast<double>(N_pix - 1))) : 0.0f;
        if (sd < 0.05f) sd = 0.05f;
        float inv_sd = 1.0f / sd;
        for (int i = 0; i < N_pix; ++i) {
            float v = (img[i] - mean) * inv_sd;
            if (v < -4.0f) v = -4.0f;
            if (v >  4.0f) v =  4.0f;
            S.norm_in[i] = v;
        }

        // 2. NHWC Backbone CNN (register-fused GELU!)
        int curH = H, curW = W, nextH = 0, nextW = 0;
        S.buf_a.resize((size_t)bb0.cout * curH * curW);
        conv2d_nhwc_f32(S.norm_in.data(), 1, curH, curW, bb0, 1, 1, 1, 1, 1, S.buf_a.data(), nextH, nextW, S.conv_sc, 5);
        curH = nextH; curW = nextW;

        S.buf_b.resize((size_t)bb1.cout * ((curH + 1) / 2) * ((curW + 1) / 2));
        conv2d_nhwc_f32(S.buf_a.data(), bb1.cin, curH, curW, bb1, 2, 2, 1, 1, 1, S.buf_b.data(), nextH, nextW, S.conv_sc, 5);
        curH = nextH; curW = nextW;

        const int r_sh[4] = {2, 1, 2, 2};
        const int r_sw[4] = {2, 1, 1, 1};
        for (int r = 0; r < 4; ++r) {
            const auto& rb = res[r];
            int sh = r_sh[r], sw = r_sw[r];
            int oh = (curH + 2 - 3) / sh + 1;
            int ow = (curW + 2 - 3) / sw + 1;
            S.buf_a.resize((size_t)rb.c1.cout * oh * ow);
            conv2d_nhwc_f32(S.buf_b.data(), rb.c1.cin, curH, curW, rb.c1, sh, sw, 1, 1, 1, S.buf_a.data(), nextH, nextW, S.conv_sc, 5);
            S.buf_c.resize((size_t)rb.sc.cout * oh * ow);
            int scH = 0, scW = 0;
            conv2d_nhwc_f32(S.buf_b.data(), rb.sc.cin, curH, curW, rb.sc, sh, sw, 0, 0, 1, S.buf_c.data(), scH, scW, S.conv_sc, 0);
            S.buf_b.resize((size_t)rb.c2.cout * nextH * nextW);
            int c2H = 0, c2W = 0;
            conv2d_nhwc_f32(S.buf_a.data(), rb.c2.cin, nextH, nextW, rb.c2, 1, 1, 1, 1, 1, S.buf_b.data(), c2H, c2W, S.conv_sc, 0);
            vec_add_gelu_inplace(S.buf_b.data(), S.buf_c.data(), (size_t)rb.c2.cout * c2H * c2W);
            curH = c2H; curW = c2W;
        }

        // 3. Permute NHWC (curH=4, T, C=160) -> (T, C*4=640) matching NCHW (c*4 + h)
        const int C = res[3].c2.cout;
        const int T = curW;
        const int flat_d = C * curH;
        S.buf_a.resize((size_t)T * flat_d);
        for (int h = 0; h < curH; ++h) {
            for (int t = 0; t < T; ++t) {
                const float* src = S.buf_b.data() + ((size_t)h * T + t) * C;
                float* dst = S.buf_a.data() + (size_t)t * flat_d + h;
                for (int c = 0; c < C; ++c) dst[c * curH] = src[c];
            }
        }

        // 4. Projection
        S.seq_ln.resize((size_t)T * flat_d);
        layernorm(S.buf_a.data(), proj_ln.w.data(), proj_ln.b.data(), T, flat_d, S.seq_ln.data());
        dynamic_quantize_tensor(S.seq_ln.data(), T * flat_d, S.qa);
        S.seq_x.resize((size_t)T * dim);
        qlinear_forward(proj_fc, S.qa, T, S.seq_x.data());

        // 5. Conformer blocks
        const int hd = dim / heads;
        const float attn_scale = 1.0f / std::sqrt(static_cast<float>(hd));
        S.seq_ln.resize((size_t)T * dim);
        S.qkv.resize((size_t)T * 3 * dim);
        S.attn_out.resize((size_t)T * dim);
        S.attn_scores.resize((size_t)T * T);
        S.pw1_out.resize((size_t)T * 2 * dim);
        S.glu.resize((size_t)T * dim);
        S.dw_out.resize((size_t)T * dim);
        S.ff_mid.resize((size_t)T * blocks[0].ff0.out_dim);
        S.tmp.resize((size_t)T * dim);

        for (int bi = 0; bi < depth; ++bi) {
            const auto& blk = blocks[bi];

            // (a) Self-Attention
            layernorm(S.seq_x.data(), blk.n1.w.data(), blk.n1.b.data(), T, dim, S.seq_ln.data());
            dynamic_quantize_tensor(S.seq_ln.data(), T * dim, S.qa);
            qlinear_forward(blk.qkv, S.qa, T, S.qkv.data());

            for (int h = 0; h < heads; ++h) {
                const int q_off = (0 * heads + h) * hd;
                const int k_off = (1 * heads + h) * hd;
                const int v_off = (2 * heads + h) * hd;
                const int stride = 3 * dim;

                for (int i = 0; i < T; ++i) {
                    const float* qi = S.qkv.data() + (size_t)i * stride + q_off;
                    float* row = S.attn_scores.data() + (size_t)i * T;
                    float mx = -std::numeric_limits<float>::infinity();
                    for (int j = 0; j < T; ++j) {
                        const float* kj = S.qkv.data() + (size_t)j * stride + k_off;
                        float dot = 0.0f;
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
                        v128_t acc = wasm_f32x4_splat(0.0f);
                        int d = 0;
                        for (; d + 4 <= hd; d += 4)
                            acc = wasm_f32x4_add(acc, wasm_f32x4_mul(wasm_v128_load(qi + d), wasm_v128_load(kj + d)));
                        dot = hsum_f32x4(acc);
                        for (; d < hd; ++d) dot += qi[d] * kj[d];
#else
                        for (int d = 0; d < hd; ++d) dot += qi[d] * kj[d];
#endif
                        float s = dot * attn_scale;
                        row[j] = s;
                        if (s > mx) mx = s;
                    }
                    float esum = 0.0f;
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
                    v128_t vmx = wasm_f32x4_splat(mx), vesum = wasm_f32x4_splat(0.0f);
                    int j = 0;
                    for (; j + 4 <= T; j += 4) {
                        v128_t e = exp_f32x4(wasm_f32x4_sub(wasm_v128_load(row + j), vmx));
                        wasm_v128_store(row + j, e);
                        vesum = wasm_f32x4_add(vesum, e);
                    }
                    esum = hsum_f32x4(vesum);
                    for (; j < T; ++j) { float e = std::exp(row[j] - mx); row[j] = e; esum += e; }
                    float inv_e = 1.0f / esum;
                    v128_t vinve = wasm_f32x4_splat(inv_e);
                    j = 0;
                    for (; j + 4 <= T; j += 4)
                        wasm_v128_store(row + j, wasm_f32x4_mul(wasm_v128_load(row + j), vinve));
                    for (; j < T; ++j) row[j] *= inv_e;
#else
                    for (int j = 0; j < T; ++j) { float e = std::exp(row[j] - mx); row[j] = e; esum += e; }
                    float inv_e = 1.0f / esum;
                    for (int j = 0; j < T; ++j) row[j] *= inv_e;
#endif

                    float* oi = S.attn_out.data() + (size_t)i * dim + h * hd;
                    std::memset(oi, 0, sizeof(float) * hd);
                    for (int j = 0; j < T; ++j) {
                        const float aij = row[j];
                        const float* vj = S.qkv.data() + (size_t)j * stride + v_off;
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
                        v128_t va = wasm_f32x4_splat(aij);
                        int d = 0;
                        for (; d + 4 <= hd; d += 4) {
                            v128_t vo = wasm_v128_load(oi + d);
                            wasm_v128_store(oi + d, wasm_f32x4_add(vo, wasm_f32x4_mul(va, wasm_v128_load(vj + d))));
                        }
                        for (; d < hd; ++d) oi[d] += aij * vj[d];
#else
                        for (int d = 0; d < hd; ++d) oi[d] += aij * vj[d];
#endif
                    }
                }
            }

            dynamic_quantize_tensor(S.attn_out.data(), T * dim, S.qa);
            qlinear_forward(blk.proj, S.qa, T, S.tmp.data());
            vec_add_inplace(S.seq_x.data(), S.tmp.data(), (size_t)T * dim);

            // (b) Gated Depthwise Conv Module
            layernorm(S.seq_x.data(), blk.n2.w.data(), blk.n2.b.data(), T, dim, S.seq_ln.data());
            dynamic_quantize_tensor(S.seq_ln.data(), T * dim, S.qa);
            qlinear_forward(blk.pw1, S.qa, T, S.pw1_out.data());

            for (int t = 0; t < T; ++t) {
                const float* src = S.pw1_out.data() + (size_t)t * 2 * dim;
                float* dst = S.glu.data() + (size_t)t * dim;
                int d = 0;
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
                for (; d + 4 <= dim; d += 4) {
                    v128_t a = wasm_v128_load(src + d);
                    v128_t b = wasm_v128_load(src + dim + d);
                    wasm_v128_store(dst + d, wasm_f32x4_mul(a, sigmoid_f32x4(b)));
                }
#endif
                for (; d < dim; ++d) dst[d] = src[d] * fast_sigmoid(src[dim + d]);
            }

            const int K7 = blk.dw_k;
            const int pad = K7 / 2;
            for (int t = 0; t < T; ++t) {
                float* dst = S.dw_out.data() + (size_t)t * dim;
                std::memcpy(dst, blk.dw_b.data(), sizeof(float) * dim);
                for (int kk = 0; kk < K7; ++kk) {
                    int st = t + kk - pad;
                    if (st < 0 || st >= T) continue;
                    const float* src = S.glu.data() + (size_t)st * dim;
                    const float* wk  = blk.dw_w_kt.data() + (size_t)kk * dim;
                    int d = 0;
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
                    for (; d + 4 <= dim; d += 4) {
                        v128_t vd = wasm_v128_load(dst + d);
                        wasm_v128_store(dst + d, wasm_f32x4_add(vd, wasm_f32x4_mul(wasm_v128_load(src + d), wasm_v128_load(wk + d))));
                    }
#endif
                    for (; d < dim; ++d) dst[d] += src[d] * wk[d];
                }
                int d = 0;
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
                for (; d + 4 <= dim; d += 4) {
                    v128_t vx = wasm_v128_load(dst + d);
                    wasm_v128_store(dst + d, wasm_f32x4_mul(vx, sigmoid_f32x4(vx)));
                }
#endif
                for (; d < dim; ++d) dst[d] = dst[d] * fast_sigmoid(dst[d]);
            }

            dynamic_quantize_tensor(S.dw_out.data(), T * dim, S.qa);
            qlinear_forward(blk.pw2, S.qa, T, S.tmp.data());
            vec_add_inplace(S.seq_x.data(), S.tmp.data(), (size_t)T * dim);

            // (c) FFN
            layernorm(S.seq_x.data(), blk.n3.w.data(), blk.n3.b.data(), T, dim, S.seq_ln.data());
            dynamic_quantize_tensor(S.seq_ln.data(), T * dim, S.qa);
            qlinear_forward(blk.ff0, S.qa, T, S.ff_mid.data());
            apply_act_inplace(S.ff_mid.data(), (size_t)T * blk.ff0.out_dim, 5);
            dynamic_quantize_tensor(S.ff_mid.data(), T * blk.ff0.out_dim, S.qa);
            qlinear_forward(blk.ff3, S.qa, T, S.tmp.data());
            vec_add_inplace(S.seq_x.data(), S.tmp.data(), (size_t)T * dim);
        }

        // 6. Final LayerNorm + CTC Head
        layernorm(S.seq_x.data(), final_ln.w.data(), final_ln.b.data(), T, dim, S.seq_ln.data());
        dynamic_quantize_tensor(S.seq_ln.data(), T * dim, S.qa);
        out_logits.resize((size_t)T * num_classes);
        qlinear_forward(head, S.qa, T, out_logits.data());
        return T;
    }
};

// ---------------------------------------------------------------------------
// 2. GlyphDet NHWC Folded DBNet MobileNetV3 with Liveness Buffer Reuse
// ---------------------------------------------------------------------------

enum class DetOpKind : uint8_t {
    CONV = 0, CONVT, RELU, HARDSWISH, HARDSIGMOID, SIGMOID, ADD, MUL, GAP, RESIZE, CONCAT
};

struct DetOp {
    DetOpKind kind = DetOpKind::CONV;
    int in[4] = {-1, -1, -1, -1};
    int n_in = 0;
    int out = -1;
    int wi = -1;
    int stride = 1;
    int pad = 0;
    int group = 1;
    int act = 0;
    int scale = 1;
};

struct DetTensor {
    int c = 0, h = 0, w = 0;
    std::vector<float> data;  // NHWC [h, w, c]
};

struct GlyphDetModel {
    int num_slots = 0;
    int out_slot = 0;
    int num_phys = 0;
    std::vector<Conv2dWeights> convs;
    std::vector<DetOp> ops;
    std::vector<int> slot_to_phys;
    std::vector<DetTensor> pool;
    ConvScratch conv_sc;
    std::string error;

    bool parse_ops_json(const std::string& js) {
        size_t pos = 0, n = js.size();
        auto skip_ws = [&]() { while (pos < n && (js[pos] == ' ' || js[pos] == '\n' || js[pos] == '\r' || js[pos] == '\t')) ++pos; };
        auto parse_str = [&](std::string& out) -> bool {
            skip_ws();
            if (pos >= n || js[pos] != '"') return false;
            ++pos;
            out.clear();
            while (pos < n && js[pos] != '"') out.push_back(js[pos++]);
            if (pos >= n) return false;
            ++pos;
            return true;
        };
        auto parse_int = [&](int& out) -> bool {
            skip_ws();
            bool neg = false;
            if (pos < n && js[pos] == '-') { neg = true; ++pos; }
            if (pos >= n || js[pos] < '0' || js[pos] > '9') return false;
            int v = 0;
            while (pos < n && js[pos] >= '0' && js[pos] <= '9') v = v * 10 + (js[pos++] - '0');
            out = neg ? -v : v;
            return true;
        };

        skip_ws();
        if (pos >= n || js[pos++] != '[') return false;
        while (pos < n) {
            skip_ws();
            if (js[pos] == ']') { ++pos; return true; }
            if (js[pos] == ',') { ++pos; continue; }
            if (js[pos++] != '{') return false;
            DetOp op;
            while (pos < n) {
                skip_ws();
                if (js[pos] == '}') { ++pos; break; }
                if (js[pos] == ',') { ++pos; continue; }
                std::string k;
                if (!parse_str(k)) return false;
                skip_ws();
                if (pos >= n || js[pos++] != ':') return false;
                if (k == "op") {
                    std::string v;
                    if (!parse_str(v)) return false;
                    if (v == "CONV") op.kind = DetOpKind::CONV;
                    else if (v == "CONVT") op.kind = DetOpKind::CONVT;
                    else if (v == "RELU") op.kind = DetOpKind::RELU;
                    else if (v == "HARDSWISH") op.kind = DetOpKind::HARDSWISH;
                    else if (v == "HARDSIGMOID") op.kind = DetOpKind::HARDSIGMOID;
                    else if (v == "SIGMOID") op.kind = DetOpKind::SIGMOID;
                    else if (v == "ADD") op.kind = DetOpKind::ADD;
                    else if (v == "MUL") op.kind = DetOpKind::MUL;
                    else if (v == "GAP") op.kind = DetOpKind::GAP;
                    else if (v == "RESIZE") op.kind = DetOpKind::RESIZE;
                    else if (v == "CONCAT") op.kind = DetOpKind::CONCAT;
                    else return false;
                } else if (k == "in") {
                    skip_ws();
                    if (pos >= n || js[pos++] != '[') return false;
                    op.n_in = 0;
                    while (pos < n) {
                        skip_ws();
                        if (js[pos] == ']') { ++pos; break; }
                        if (js[pos] == ',') { ++pos; continue; }
                        int v = 0;
                        if (!parse_int(v) || op.n_in >= 4) return false;
                        op.in[op.n_in++] = v;
                    }
                } else if (k == "out") { if (!parse_int(op.out)) return false; }
                else if (k == "wi")    { if (!parse_int(op.wi)) return false; }
                else if (k == "s")     { if (!parse_int(op.stride)) return false; }
                else if (k == "p")     { if (!parse_int(op.pad)) return false; }
                else if (k == "g")     { if (!parse_int(op.group)) return false; }
                else if (k == "act")   { if (!parse_int(op.act)) return false; }
                else if (k == "sc")    { if (!parse_int(op.scale)) return false; }
                else return false;
            }
            ops.push_back(op);
        }
        return false;
    }

    void build_liveness_pool() {
        std::vector<int> last_use(num_slots, -1);
        last_use[out_slot] = static_cast<int>(ops.size());
        for (int i = 0; i < static_cast<int>(ops.size()); ++i) {
            for (int k = 0; k < ops[i].n_in; ++k) {
                if (ops[i].in[k] >= 0 && ops[i].in[k] < num_slots)
                    last_use[ops[i].in[k]] = std::max(last_use[ops[i].in[k]], i);
            }
        }
        slot_to_phys.assign(num_slots, -1);
        std::vector<int> free_list;
        num_phys = 0;
        slot_to_phys[0] = num_phys++;
        for (int i = 0; i < static_cast<int>(ops.size()); ++i) {
            int phys = -1;
            if (!free_list.empty()) { phys = free_list.back(); free_list.pop_back(); }
            else { phys = num_phys++; }
            slot_to_phys[ops[i].out] = phys;
            for (int k = 0; k < ops[i].n_in; ++k) {
                int s = ops[i].in[k];
                if (s >= 0 && last_use[s] == i) {
                    free_list.push_back(slot_to_phys[s]);
                    last_use[s] = -2;
                }
            }
        }
        pool.resize(num_phys);
    }

    bool load(const uint8_t* buf, size_t len) {
        GGUFFile f;
        if (!f.parse(buf, len)) { error = f.error; return false; }
        auto it = f.kv_str.find("general.architecture");
        if (it == f.kv_str.end() || it->second != "glyph_det") {
            error = "Not a glyph_det GGUF file";
            return false;
        }
        num_slots = static_cast<int>(f.kv_u32["det.num_slots"]);
        out_slot  = static_cast<int>(f.kv_u32["det.out_slot"]);
        int n_convs = static_cast<int>(f.kv_u32["det.num_convs"]);
        if (num_slots <= 0 || out_slot < 0 || out_slot >= num_slots || n_convs <= 0) {
            error = "Invalid glyph_det metadata";
            return false;
        }
        ops.clear();
        if (!parse_ops_json(f.kv_str["det.ops_json"])) {
            error = "Failed to parse det.ops_json";
            return false;
        }
        std::vector<bool> is_dw(n_convs, false);
        std::vector<bool> is_ct(n_convs, false);
        for (const auto& op : ops) {
            if (op.wi >= 0 && op.wi < n_convs) {
                if (op.kind == DetOpKind::CONV && op.group > 1) is_dw[op.wi] = true;
                if (op.kind == DetOpKind::CONVT) is_ct[op.wi] = true;
            }
        }
        convs.resize(n_convs);
        for (int i = 0; i < n_convs; ++i) {
            if (!convs[i].load(f, "d." + std::to_string(i), is_dw[i], is_ct[i])) {
                error = "Missing det conv " + std::to_string(i);
                return false;
            }
        }
        build_liveness_pool();
        return true;
    }

    // Shares out the rows of a layer. Left empty, one thread does them all.
    std::function<void(int, const std::function<void(int, int)>&)> share;
    template <class F> void rows(int n, F f) {
        auto part = [&](int from, int to) { static thread_local ConvScratch sc; f(from, to, sc); };
        if (share) share(n, part); else part(0, n);
    }

    bool forward(const float* img, int H, int W, std::vector<float>& out_prob) {
        if (H <= 0 || W <= 0 || num_slots <= 0) return false;
        // Convert input NCHW [3, H, W] -> NHWC [H, W, 3] once
        auto& s0 = pool[slot_to_phys[0]];
        s0.c = 3; s0.h = H; s0.w = W;
        const int P0 = H * W;
        s0.data.resize((size_t)3 * P0);
        const float* c0 = img;
        const float* c1 = img + P0;
        const float* c2 = img + 2 * P0;
        float* d0 = s0.data.data();
        for (int p = 0; p < P0; ++p) {
            d0[p * 3 + 0] = c0[p];
            d0[p * 3 + 1] = c1[p];
            d0[p * 3 + 2] = c2[p];
        }

        for (const auto& op : ops) {
            auto& dst = pool[slot_to_phys[op.out]];
            switch (op.kind) {
                case DetOpKind::CONV: {
                    const auto& x = pool[slot_to_phys[op.in[0]]];
                    const auto& cw = convs[op.wi];
                    int oh = (x.h + 2 * op.pad - cw.kh) / op.stride + 1;
                    int ow = (x.w + 2 * op.pad - cw.kw) / op.stride + 1;
                    dst.c = cw.cout; dst.h = oh; dst.w = ow;
                    dst.data.resize((size_t)cw.cout * oh * ow);
                    const bool point = cw.kh == 1 && cw.kw == 1 && op.pad == 0 && op.group == 1;
                    rows(oh, [&](int from, int to, ConvScratch& sc) {
                        int rH = 0, rW = 0;
                        if (point)
                            conv2d_1x1_nhwc_f32(x.data.data() + (size_t)from * op.stride * x.w * x.c, x.c, (to - from - 1) * op.stride + 1, x.w,
                                                op.stride, op.stride, cw, dst.data.data() + (size_t)from * ow * cw.cout, rH, rW, op.act);
                        else
                            conv2d_nhwc_f32(x.data.data(), x.c, x.h, x.w, cw, op.stride, op.stride, op.pad, op.pad, op.group,
                                            dst.data.data(), rH, rW, sc, op.act, from, to);
                    });
                    break;
                }
                case DetOpKind::CONVT: {
                    const auto& x = pool[slot_to_phys[op.in[0]]];
                    const auto& cw = convs[op.wi];
                    int oh = (x.h - 1) * op.stride - 2 * op.pad + cw.kh;
                    int ow = (x.w - 1) * op.stride - 2 * op.pad + cw.kw;
                    dst.c = cw.ct_cout; dst.h = oh; dst.w = ow;
                    dst.data.resize((size_t)cw.ct_cout * oh * ow);
                    const bool twice = cw.kh == 2 && cw.kw == 2 && op.stride == 2 && op.pad == 0;
                    auto part = [&](int from, int to, ConvScratch& sc) {
                        int rH = 0, rW = 0;
                        conv_transpose2d_nhwc_f32(x.data.data() + (size_t)from * x.w * x.c, to - from, x.w, cw, op.stride, op.stride, op.pad, op.pad,
                                                  dst.data.data() + (size_t)from * 2 * ow * cw.ct_cout, rH, rW, sc, op.act);
                    };
                    if (twice) rows(x.h, part); else part(0, x.h, conv_sc);
                    break;
                }
                case DetOpKind::RELU:
                case DetOpKind::HARDSWISH:
                case DetOpKind::HARDSIGMOID:
                case DetOpKind::SIGMOID: {
                    const auto& x = pool[slot_to_phys[op.in[0]]];
                    dst.c = x.c; dst.h = x.h; dst.w = x.w;
                    dst.data = x.data;
                    int a = (op.kind == DetOpKind::RELU) ? 1 :
                            (op.kind == DetOpKind::HARDSWISH) ? 2 :
                            (op.kind == DetOpKind::HARDSIGMOID) ? 3 : 4;
                    apply_act_inplace(dst.data.data(), dst.data.size(), a);
                    break;
                }
                case DetOpKind::ADD: {
                    const auto& a = pool[slot_to_phys[op.in[0]]];
                    const auto& b = pool[slot_to_phys[op.in[1]]];
                    dst.c = a.c; dst.h = a.h; dst.w = a.w;
                    dst.data.resize(a.data.size());
                    const size_t N = a.data.size();
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
                    size_t i = 0;
                    for (; i + 4 <= N; i += 4)
                        wasm_v128_store(dst.data.data() + i,
                                        wasm_f32x4_add(wasm_v128_load(a.data.data() + i),
                                                       wasm_v128_load(b.data.data() + i)));
                    for (; i < N; ++i) dst.data[i] = a.data[i] + b.data[i];
#else
                    for (size_t i = 0; i < N; ++i) dst.data[i] = a.data[i] + b.data[i];
#endif
                    break;
                }
                case DetOpKind::MUL: {
                    const auto& a = pool[slot_to_phys[op.in[0]]];
                    const auto& b = pool[slot_to_phys[op.in[1]]];
                    const DetTensor* full = (a.h * a.w >= b.h * b.w) ? &a : &b;
                    const DetTensor* scal = (a.h * a.w >= b.h * b.w) ? &b : &a;
                    dst.c = full->c; dst.h = full->h; dst.w = full->w;
                    const int P = full->h * full->w;
                    const int C = full->c;
                    dst.data.resize((size_t)P * C);
                    if (scal->h == 1 && scal->w == 1) {
                        const float* sc_p = scal->data.data();
                        for (int p = 0; p < P; ++p) {
                            const float* src = full->data.data() + (size_t)p * C;
                            float* outp = dst.data.data() + (size_t)p * C;
                            int c = 0;
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
                            for (; c + 4 <= C; c += 4)
                                wasm_v128_store(outp + c, wasm_f32x4_mul(wasm_v128_load(src + c), wasm_v128_load(sc_p + c)));
#endif
                            for (; c < C; ++c) outp[c] = src[c] * sc_p[c];
                        }
                    } else {
                        for (size_t i = 0; i < dst.data.size(); ++i) dst.data[i] = a.data[i] * b.data[i];
                    }
                    break;
                }
                case DetOpKind::GAP: {
                    const auto& x = pool[slot_to_phys[op.in[0]]];
                    dst.c = x.c; dst.h = 1; dst.w = 1;
                    dst.data.assign(x.c, 0.0f);
                    const int P = x.h * x.w;
                    const int C = x.c;
                    float* outp = dst.data.data();
                    for (int p = 0; p < P; ++p) {
                        const float* xp = x.data.data() + (size_t)p * C;
                        int c = 0;
#if defined(__wasm_simd128__) || defined(AANGAN_SIMD)
                        for (; c + 4 <= C; c += 4)
                            wasm_v128_store(outp + c, wasm_f32x4_add(wasm_v128_load(outp + c), wasm_v128_load(xp + c)));
#endif
                        for (; c < C; ++c) outp[c] += xp[c];
                    }
                    const float invP = 1.0f / static_cast<float>(P);
                    for (int c = 0; c < C; ++c) outp[c] *= invP;
                    break;
                }
                case DetOpKind::RESIZE: {
                    const auto& x = pool[slot_to_phys[op.in[0]]];
                    const int sc = op.scale;
                    const int C = x.c;
                    const int oh = x.h * sc, ow = x.w * sc;
                    dst.c = C; dst.h = oh; dst.w = ow;
                    dst.data.resize((size_t)oh * ow * C);
                    const size_t pix_bytes = sizeof(float) * C;
                    const size_t out_row_bytes = sizeof(float) * ow * C;
                    for (int iy = 0; iy < x.h; ++iy) {
                        const float* xr = x.data.data() + (size_t)iy * x.w * C;
                        float* yr0 = dst.data.data() + (size_t)(iy * sc) * ow * C;
                        for (int ix = 0; ix < x.w; ++ix) {
                            const float* xp = xr + (size_t)ix * C;
                            for (int rx = 0; rx < sc; ++rx)
                                std::memcpy(yr0 + (size_t)(ix * sc + rx) * C, xp, pix_bytes);
                        }
                        for (int ry = 1; ry < sc; ++ry)
                            std::memcpy(dst.data.data() + (size_t)(iy * sc + ry) * ow * C, yr0, out_row_bytes);
                    }
                    break;
                }
                case DetOpKind::CONCAT: {
                    int totC = 0;
                    const int h = pool[slot_to_phys[op.in[0]]].h, w = pool[slot_to_phys[op.in[0]]].w;
                    const int P = h * w;
                    for (int k = 0; k < op.n_in; ++k) totC += pool[slot_to_phys[op.in[k]]].c;
                    dst.c = totC; dst.h = h; dst.w = w;
                    dst.data.resize((size_t)P * totC);
                    int c_off = 0;
                    for (int k = 0; k < op.n_in; ++k) {
                        const auto& s = pool[slot_to_phys[op.in[k]]];
                        const int sc_k = s.c;
                        const size_t cbytes = sizeof(float) * sc_k;
                        for (int p = 0; p < P; ++p) {
                            std::memcpy(dst.data.data() + (size_t)p * totC + c_off,
                                        s.data.data() + (size_t)p * sc_k, cbytes);
                        }
                        c_off += sc_k;
                    }
                    break;
                }
            }
        }
        // Final output has c==1, so NHWC [H, W, 1] == NCHW [1, H, W]!
        out_prob = pool[slot_to_phys[out_slot]].data;
        return true;
    }
};

}  // namespace glyph
