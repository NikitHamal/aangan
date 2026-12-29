/* The WebAssembly SIMD operations the engines use, for processors with SSE2 or NEON.
 * The engines were written and tuned as WebAssembly; this lets the same fast paths run in the native apps,
 * on 32- and 64-bit phones and PCs alike. Results match WebAssembly for the finite values the engines use. */
#pragma once
#if !defined(__wasm_simd128__)

#include <cmath>
#include <cstdint>
#include <cstring>

#if defined(__SSE2__)
#include <emmintrin.h>
#elif defined(__ARM_NEON)
#include <arm_neon.h>
#endif

#if (defined(__SSE2__) || defined(__ARM_NEON)) && (defined(__GNUC__) || defined(__clang__))
#define AANGAN_SIMD 1

namespace wasm_on_native {

typedef float f32 __attribute__((vector_size(16), aligned(16)));
typedef int32_t i32 __attribute__((vector_size(16), aligned(16)));
typedef uint32_t u32 __attribute__((vector_size(16), aligned(16)));
typedef int16_t i16 __attribute__((vector_size(16), aligned(16)));
typedef uint16_t u16 __attribute__((vector_size(16), aligned(16)));
typedef int8_t i8 __attribute__((vector_size(16), aligned(16)));
typedef uint8_t u8 __attribute__((vector_size(16), aligned(16)));
typedef i32 v128_t;

#define AN_OP static inline __attribute__((always_inline))

AN_OP v128_t wasm_v128_load(const void* p) { v128_t v; std::memcpy(&v, p, 16); return v; }
AN_OP void wasm_v128_store(void* p, v128_t v) { std::memcpy(p, &v, 16); }
AN_OP v128_t wasm_v128_load32_splat(const void* p) { int32_t x; std::memcpy(&x, p, 4); return v128_t{x, x, x, x}; }
AN_OP v128_t wasm_v128_and(v128_t a, v128_t b) { return a & b; }
AN_OP v128_t wasm_v128_or(v128_t a, v128_t b) { return a | b; }
AN_OP v128_t wasm_v128_xor(v128_t a, v128_t b) { return a ^ b; }
AN_OP v128_t wasm_v128_bitselect(v128_t a, v128_t b, v128_t m) { return (a & m) | (b & ~m); }

AN_OP v128_t wasm_f32x4_splat(float x) { return (v128_t)f32{x, x, x, x}; }
AN_OP v128_t wasm_i32x4_splat(int32_t x) { return v128_t{x, x, x, x}; }
#define wasm_f32x4_extract_lane(v, n) (((::wasm_on_native::f32)(v))[n])
#define wasm_i32x4_extract_lane(v, n) (((::wasm_on_native::i32)(v))[n])
AN_OP v128_t wasm_f32x4_add(v128_t a, v128_t b) { return (v128_t)((f32)a + (f32)b); }
AN_OP v128_t wasm_f32x4_sub(v128_t a, v128_t b) { return (v128_t)((f32)a - (f32)b); }
AN_OP v128_t wasm_f32x4_mul(v128_t a, v128_t b) { return (v128_t)((f32)a * (f32)b); }
AN_OP v128_t wasm_f32x4_div(v128_t a, v128_t b) { return (v128_t)((f32)a / (f32)b); }
AN_OP v128_t wasm_f32x4_neg(v128_t a) { return a ^ v128_t{INT32_MIN, INT32_MIN, INT32_MIN, INT32_MIN}; }
AN_OP v128_t wasm_f32x4_abs(v128_t a) { return a & v128_t{INT32_MAX, INT32_MAX, INT32_MAX, INT32_MAX}; }
AN_OP v128_t wasm_f32x4_gt(v128_t a, v128_t b) { return (v128_t)((f32)a > (f32)b); }
AN_OP v128_t wasm_f32x4_lt(v128_t a, v128_t b) { return (v128_t)((f32)a < (f32)b); }
AN_OP v128_t wasm_f32x4_pmin(v128_t a, v128_t b) { v128_t m = (v128_t)((f32)b < (f32)a); return (b & m) | (a & ~m); }
AN_OP v128_t wasm_f32x4_pmax(v128_t a, v128_t b) { v128_t m = (v128_t)((f32)a < (f32)b); return (b & m) | (a & ~m); }

AN_OP v128_t wasm_i32x4_add(v128_t a, v128_t b) { return (v128_t)((u32)a + (u32)b); }
AN_OP v128_t wasm_i32x4_sub(v128_t a, v128_t b) { return (v128_t)((u32)a - (u32)b); }
AN_OP v128_t wasm_i32x4_shl(v128_t a, int n) { return (v128_t)((u32)a << (uint32_t)n); }
AN_OP v128_t wasm_i32x4_min(v128_t a, v128_t b) { v128_t m = (v128_t)(a < b); return (a & m) | (b & ~m); }
AN_OP v128_t wasm_i32x4_max(v128_t a, v128_t b) { v128_t m = (v128_t)(a > b); return (a & m) | (b & ~m); }

#if defined(__SSE2__)
AN_OP v128_t wasm_f32x4_min(v128_t a, v128_t b) { return (v128_t)_mm_min_ps((__m128)a, (__m128)b); }
AN_OP v128_t wasm_f32x4_max(v128_t a, v128_t b) { return (v128_t)_mm_max_ps((__m128)a, (__m128)b); }
AN_OP v128_t wasm_f32x4_convert_i32x4(v128_t a) { return (v128_t)_mm_cvtepi32_ps((__m128i)a); }
AN_OP v128_t wasm_i32x4_trunc_sat_f32x4(v128_t a) {
    // cvttps gives INT32_MIN when out of range; flip it to INT32_MAX for large positive values, and NaN to 0
    __m128 x = (__m128)a;
    __m128i r = _mm_cvttps_epi32(x);
    r = _mm_xor_si128(r, _mm_castps_si128(_mm_cmpge_ps(x, _mm_set1_ps(2147483648.0f))));
    return (v128_t)_mm_and_si128(r, _mm_castps_si128(_mm_cmpord_ps(x, x)));
}
AN_OP v128_t wasm_f32x4_nearest(v128_t a) {
    __m128 x = (__m128)a, big = _mm_set1_ps(8388608.0f), sign = _mm_and_ps(x, _mm_set1_ps(-0.0f));
    __m128 b = _mm_or_ps(big, sign), r = _mm_or_ps(_mm_sub_ps(_mm_add_ps(x, b), b), sign);
    __m128 small = _mm_cmplt_ps(_mm_andnot_ps(_mm_set1_ps(-0.0f), x), big);
    return (v128_t)_mm_or_ps(_mm_and_ps(small, r), _mm_andnot_ps(small, x));
}
AN_OP v128_t wasm_i32x4_dot_i16x8(v128_t a, v128_t b) { return (v128_t)_mm_madd_epi16((__m128i)a, (__m128i)b); }
AN_OP v128_t wasm_i16x8_extend_low_i8x16(v128_t a) { return (v128_t)_mm_srai_epi16(_mm_unpacklo_epi8((__m128i)a, (__m128i)a), 8); }
AN_OP v128_t wasm_i16x8_extend_high_i8x16(v128_t a) { return (v128_t)_mm_srai_epi16(_mm_unpackhi_epi8((__m128i)a, (__m128i)a), 8); }
AN_OP v128_t wasm_u16x8_extend_low_u8x16(v128_t a) { return (v128_t)_mm_unpacklo_epi8((__m128i)a, _mm_setzero_si128()); }
AN_OP v128_t wasm_u16x8_extend_high_u8x16(v128_t a) { return (v128_t)_mm_unpackhi_epi8((__m128i)a, _mm_setzero_si128()); }
AN_OP v128_t wasm_i16x8_load8x8(const void* p) { return wasm_i16x8_extend_low_i8x16((v128_t)_mm_loadl_epi64((const __m128i*)p)); }
AN_OP v128_t wasm_u16x8_load8x8(const void* p) { return wasm_u16x8_extend_low_u8x16((v128_t)_mm_loadl_epi64((const __m128i*)p)); }
AN_OP v128_t wasm_i16x8_narrow_i32x4(v128_t a, v128_t b) { return (v128_t)_mm_packs_epi32((__m128i)a, (__m128i)b); }
AN_OP v128_t wasm_u16x8_narrow_i32x4(v128_t a, v128_t b) {
    v128_t zero = wasm_i32x4_splat(0), top = wasm_i32x4_splat(65535), half = wasm_i32x4_splat(32768);
    a = wasm_i32x4_sub(wasm_i32x4_min(wasm_i32x4_max(a, zero), top), half);
    b = wasm_i32x4_sub(wasm_i32x4_min(wasm_i32x4_max(b, zero), top), half);
    return (v128_t)_mm_xor_si128(_mm_packs_epi32((__m128i)a, (__m128i)b), _mm_set1_epi16(-32768));
}
AN_OP v128_t wasm_u8x16_narrow_i16x8(v128_t a, v128_t b) { return (v128_t)_mm_packus_epi16((__m128i)a, (__m128i)b); }
#else
AN_OP v128_t wasm_f32x4_min(v128_t a, v128_t b) { return (v128_t)vminq_f32((float32x4_t)a, (float32x4_t)b); }
AN_OP v128_t wasm_f32x4_max(v128_t a, v128_t b) { return (v128_t)vmaxq_f32((float32x4_t)a, (float32x4_t)b); }
AN_OP v128_t wasm_f32x4_convert_i32x4(v128_t a) { return (v128_t)vcvtq_f32_s32((int32x4_t)a); }
AN_OP v128_t wasm_i32x4_trunc_sat_f32x4(v128_t a) { return (v128_t)vcvtq_s32_f32((float32x4_t)a); }
AN_OP v128_t wasm_f32x4_nearest(v128_t a) {
#if defined(__aarch64__)
    return (v128_t)vrndnq_f32((float32x4_t)a);
#else
    float32x4_t x = (float32x4_t)a, big = vdupq_n_f32(8388608.0f);
    uint32x4_t top = vdupq_n_u32(0x80000000u), sign = vandq_u32((uint32x4_t)a, top);
    float32x4_t b = vreinterpretq_f32_u32(vorrq_u32(vreinterpretq_u32_f32(big), sign));
    float32x4_t r = vreinterpretq_f32_u32(vorrq_u32(vreinterpretq_u32_f32(vsubq_f32(vaddq_f32(x, b), b)), sign));
    return (v128_t)vbslq_f32(vcltq_f32(vabsq_f32(x), big), r, x);
#endif
}
AN_OP v128_t wasm_i32x4_dot_i16x8(v128_t a, v128_t b) {
    int16x8_t x = (int16x8_t)a, y = (int16x8_t)b;
#if defined(__aarch64__)
    return (v128_t)vpaddq_s32(vmull_s16(vget_low_s16(x), vget_low_s16(y)), vmull_high_s16(x, y));
#else
    int32x4_t lo = vmull_s16(vget_low_s16(x), vget_low_s16(y)), hi = vmull_s16(vget_high_s16(x), vget_high_s16(y));
    return (v128_t)vcombine_s32(vpadd_s32(vget_low_s32(lo), vget_high_s32(lo)), vpadd_s32(vget_low_s32(hi), vget_high_s32(hi)));
#endif
}
AN_OP v128_t wasm_i16x8_extend_low_i8x16(v128_t a) { return (v128_t)vmovl_s8(vget_low_s8((int8x16_t)a)); }
AN_OP v128_t wasm_i16x8_extend_high_i8x16(v128_t a) { return (v128_t)vmovl_s8(vget_high_s8((int8x16_t)a)); }
AN_OP v128_t wasm_u16x8_extend_low_u8x16(v128_t a) { return (v128_t)vmovl_u8(vget_low_u8((uint8x16_t)a)); }
AN_OP v128_t wasm_u16x8_extend_high_u8x16(v128_t a) { return (v128_t)vmovl_u8(vget_high_u8((uint8x16_t)a)); }
AN_OP v128_t wasm_i16x8_load8x8(const void* p) { return (v128_t)vmovl_s8(vld1_s8((const int8_t*)p)); }
AN_OP v128_t wasm_u16x8_load8x8(const void* p) { return (v128_t)vmovl_u8(vld1_u8((const uint8_t*)p)); }
AN_OP v128_t wasm_i16x8_narrow_i32x4(v128_t a, v128_t b) { return (v128_t)vcombine_s16(vqmovn_s32((int32x4_t)a), vqmovn_s32((int32x4_t)b)); }
AN_OP v128_t wasm_u16x8_narrow_i32x4(v128_t a, v128_t b) { return (v128_t)vcombine_u16(vqmovun_s32((int32x4_t)a), vqmovun_s32((int32x4_t)b)); }
AN_OP v128_t wasm_u8x16_narrow_i16x8(v128_t a, v128_t b) { return (v128_t)vcombine_u8(vqmovun_s16((int16x8_t)a), vqmovun_s16((int16x8_t)b)); }
#endif

template <int A, int B, int C, int D> AN_OP v128_t shuffle32(v128_t a, v128_t b) {
#if defined(__clang__)
    return __builtin_shufflevector(a, b, A, B, C, D);
#else
    return __builtin_shuffle(a, b, v128_t{A, B, C, D});
#endif
}
#define wasm_i32x4_shuffle(a, b, c0, c1, c2, c3) (::wasm_on_native::shuffle32<c0, c1, c2, c3>((a), (b)))
#define wasm_i64x2_shuffle(a, b, c0, c1) \
    (::wasm_on_native::shuffle32<(c0) * 2, (c0) * 2 + 1, (c1) * 2, (c1) * 2 + 1>((a), (b)))

}  // namespace wasm_on_native
using namespace wasm_on_native;
#endif
#endif
