// Whole-number dot products for processors with wider or special instructions. They give the same sums as the plain ones.
#pragma once
#include <cstdint>
#if defined(__x86_64__) || defined(__i386__)
#include <immintrin.h>
#elif defined(__aarch64__)
#include <arm_neon.h>
#include <sys/auxv.h>
#endif

namespace aangan {

// Four rows of n values from 0 to 255, k apart, against two rows of weights: out[row * 2 + weight].
using Dots = void (*)(const int16_t* q, const int8_t* w, const int32_t* sums, int k, int32_t* out);

#if defined(__x86_64__) || defined(__i386__)
__attribute__((target("avx2"))) inline void dots_avx2(const int16_t* q, const int8_t* w, const int32_t*, int k, int32_t* out) {
    __m256i a[4][2];
    for (auto& r : a) r[0] = r[1] = _mm256_setzero_si256();
    int i = 0;
    for (; i + 16 <= k; i += 16) {
        const __m256i w0 = _mm256_cvtepi8_epi16(_mm_loadu_si128(reinterpret_cast<const __m128i*>(w + i)));
        const __m256i w1 = _mm256_cvtepi8_epi16(_mm_loadu_si128(reinterpret_cast<const __m128i*>(w + k + i)));
        for (int r = 0; r < 4; r++) {
            const __m256i x = _mm256_loadu_si256(reinterpret_cast<const __m256i*>(q + r * k + i));
            a[r][0] = _mm256_add_epi32(a[r][0], _mm256_madd_epi16(x, w0));
            a[r][1] = _mm256_add_epi32(a[r][1], _mm256_madd_epi16(x, w1));
        }
    }
    for (int r = 0; r < 4; r++) for (int j = 0; j < 2; j++) {
        __m128i s = _mm_add_epi32(_mm256_castsi256_si128(a[r][j]), _mm256_extracti128_si256(a[r][j], 1));
        s = _mm_add_epi32(s, _mm_shuffle_epi32(s, 0x4E));
        s = _mm_add_epi32(s, _mm_shuffle_epi32(s, 0xB1));
        int32_t sum = _mm_cvtsi128_si32(s);
        for (int t = i; t < k; t++) sum += q[r * k + t] * w[j * k + t];
        out[r * 2 + j] = sum;
    }
}
#elif defined(__aarch64__)
// The instruction takes signed bytes, so 128 is taken off each value and put back through the sum of the weights.
__attribute__((target("dotprod"))) inline void dots_arm82(const int16_t* q, const int8_t* w, const int32_t* sums, int k, int32_t* out) {
    int32x4_t a[4][2];
    for (auto& r : a) r[0] = r[1] = vdupq_n_s32(0);
    int i = 0;
    for (; i + 16 <= k; i += 16) {
        const int8x16_t w0 = vld1q_s8(w + i), w1 = vld1q_s8(w + k + i);
        for (int r = 0; r < 4; r++) {
            const uint8x16_t x = vuzp1q_u8(vreinterpretq_u8_s16(vld1q_s16(q + r * k + i)), vreinterpretq_u8_s16(vld1q_s16(q + r * k + i + 8)));
            const int8x16_t s = vreinterpretq_s8_u8(veorq_u8(x, vdupq_n_u8(0x80)));
            a[r][0] = vdotq_s32(a[r][0], s, w0);
            a[r][1] = vdotq_s32(a[r][1], s, w1);
        }
    }
    for (int r = 0; r < 4; r++) for (int j = 0; j < 2; j++) {
        int32_t sum = vaddvq_s32(a[r][j]) + 128 * sums[j];
        for (int t = i; t < k; t++) sum += (q[r * k + t] - 128) * w[j * k + t];
        out[r * 2 + j] = sum;
    }
}
#endif

inline Dots best_dots() {
#if defined(__x86_64__) || defined(__i386__)
    __builtin_cpu_init();
    return __builtin_cpu_supports("avx2") ? dots_avx2 : nullptr;
#elif defined(__aarch64__)
    return getauxval(AT_HWCAP) & (1UL << 20) ? dots_arm82 : nullptr;
#else
    return nullptr;
#endif
}

}  // namespace aangan
