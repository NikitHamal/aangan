// Regression tests for an_paper_corners, an_paper_size, and an_paper_flatten.
#include "aangan.h"

#include <cassert>
#include <cstdint>
#include <cstdio>
#include <utility>

int main() {
    // 1-pixel width/height and 1x1 heap-allocated RGBA buffers must not read out of bounds.
    const std::pair<int, int> thin[] = {{1, 1}, {1, 4}, {4, 1}};
    for (auto [sw, sh] : thin) {
        const size_t n = size_t(sw) * size_t(sh) * 4;
        uint8_t* rgba = new uint8_t[n];
        for (size_t i = 0; i < size_t(sw) * size_t(sh); i++) {
            rgba[i * 4 + 0] = uint8_t(40 + i * 30);
            rgba[i * 4 + 1] = uint8_t(80 + i * 20);
            rgba[i * 4 + 2] = uint8_t(120 + i * 10);
            rgba[i * 4 + 3] = 255;
        }

        float corners[8] = {};
        assert(an_paper_corners(rgba, sw, sh, corners) == 0);

        int ow = 0, oh = 0;
        an_paper_size(sw, sh, nullptr, 1700, &ow, &oh);
        assert(ow == sw && oh == sh);

        uint8_t* out = new uint8_t[size_t(ow) * size_t(oh) * 4]();
        an_paper_flatten(rgba, sw, sh, nullptr, out, ow, oh);
        for (size_t i = 0; i < size_t(ow) * size_t(oh); i++) {
            assert(out[i * 4 + 0] == rgba[i * 4 + 0]);
            assert(out[i * 4 + 1] == rgba[i * 4 + 1]);
            assert(out[i * 4 + 2] == rgba[i * 4 + 2]);
            assert(out[i * 4 + 3] == 255);
        }

        // Also exercise an explicit quad (rotated/cropped) and upscaled output.
        const float quad[8] = {0.0f, 0.0f, 1.0f, 0.0f, 1.0f, 1.0f, 0.0f, 1.0f};
        uint8_t* scaled = new uint8_t[size_t(4) * size_t(4) * 4]();
        an_paper_flatten(rgba, sw, sh, quad, scaled, 4, 4);
        for (size_t i = 0; i < 16; i++) assert(scaled[i * 4 + 3] == 255);

        delete[] scaled;
        delete[] out;
        delete[] rgba;
    }

    // Standard >= 2x2 image preserves constant color and alpha.
    {
        const int sw = 4, sh = 4;
        uint8_t* rgba = new uint8_t[size_t(sw) * size_t(sh) * 4];
        for (size_t i = 0; i < size_t(sw) * size_t(sh); i++) {
            rgba[i * 4 + 0] = 17;
            rgba[i * 4 + 1] = 123;
            rgba[i * 4 + 2] = 240;
            rgba[i * 4 + 3] = 255;
        }
        uint8_t* out = new uint8_t[size_t(sw) * size_t(sh) * 4]();
        an_paper_flatten(rgba, sw, sh, nullptr, out, sw, sh);
        for (size_t i = 0; i < size_t(sw) * size_t(sh); i++) {
            assert(out[i * 4 + 0] == 17);
            assert(out[i * 4 + 1] == 123);
            assert(out[i * 4 + 2] == 240);
            assert(out[i * 4 + 3] == 255);
        }
        delete[] out;
        delete[] rgba;
    }

    // Invalid pointers and non-positive dimensions must return safely without crashing.
    {
        uint8_t dummy[4] = {10, 20, 30, 255};
        uint8_t out[4] = {1, 2, 3, 4};
        an_paper_flatten(nullptr, 1, 1, nullptr, out, 1, 1);
        an_paper_flatten(dummy, 1, 1, nullptr, nullptr, 1, 1);
        an_paper_flatten(dummy, 0, 1, nullptr, out, 1, 1);
        an_paper_flatten(dummy, 1, 0, nullptr, out, 1, 1);
        an_paper_flatten(dummy, -2, 4, nullptr, out, 1, 1);
        an_paper_flatten(dummy, 1, 1, nullptr, out, 0, 1);
        an_paper_flatten(dummy, 1, 1, nullptr, out, 1, -3);
        assert(out[0] == 1 && out[1] == 2 && out[2] == 3 && out[3] == 4);
    }

    std::puts("ok paper");
    return 0;
}
