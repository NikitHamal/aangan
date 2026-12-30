// Finds the sheet of paper in a camera picture and lays it flat. The same steps as web/js/scan.js.
#include "aangan.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <utility>
#include <vector>

namespace {
struct Point { double x, y; };

// The 8 numbers that carry four points onto four others
void solve(const Point from[4], const Point to[4], double k[8]) {
    double m[8][9];
    for (int i = 0; i < 4; i++) {
        const double x = from[i].x, y = from[i].y, u = to[i].x, v = to[i].y;
        const double a[9] = {x, y, 1, 0, 0, 0, -u * x, -u * y, u}, b[9] = {0, 0, 0, x, y, 1, -v * x, -v * y, v};
        std::memcpy(m[i * 2], a, sizeof a);
        std::memcpy(m[i * 2 + 1], b, sizeof b);
    }
    for (int c = 0; c < 8; c++) {
        int p = c;
        for (int r = c; r < 8; r++) if (std::fabs(m[r][c]) > std::fabs(m[p][c])) p = r;
        if (p != c) std::swap_ranges(m[c], m[c] + 9, m[p]);
        for (int r = 0; r < 8; r++) if (r != c) { const double f = m[c][c] ? m[r][c] / m[c][c] : 0; for (int j = c; j < 9; j++) m[r][j] -= f * m[c][j]; }
    }
    for (int i = 0; i < 8; i++) k[i] = m[i][i] ? m[i][8] / m[i][i] : 0;
}
double length(Point a, Point b) { return std::hypot(a.x - b.x, a.y - b.y); }
}  // namespace

extern "C" {

int an_paper_corners(const uint8_t* rgba, int sw, int sh, float corners[8]) {
    if (!rgba || sw < 16 || sh < 16) return 0;
    const int w = 240, h = std::max(16, int(std::lround(240.0 * sh / sw))), n = w * h;
    std::vector<uint8_t> light(static_cast<size_t>(n));
    std::vector<double> bins(256, 0.0);
    for (int y = 0; y < h; y++) {
        const int y0 = int(int64_t(y) * sh / h), y1 = std::max(y0 + 1, int(int64_t(y + 1) * sh / h));
        for (int x = 0; x < w; x++) {
            const int x0 = int(int64_t(x) * sw / w), x1 = std::max(x0 + 1, int(int64_t(x + 1) * sw / w));
            double c[3] = {0, 0, 0};
            const int hop = std::max(1, (x1 - x0) / 4), down = std::max(1, (y1 - y0) / 4);
            int count = 0;
            for (int v = y0; v < y1; v += down) for (int u = x0; u < x1; u += hop, count++) for (int t = 0; t < 3; t++) c[t] += rgba[(size_t(v) * size_t(sw) + size_t(u)) * 4 + size_t(t)];
            for (double& t : c) t /= count;
            const double grey = .3 * c[0] + .5 * c[1] + .2 * c[2] - .5 * (std::max({c[0], c[1], c[2]}) - std::min({c[0], c[1], c[2]}));
            bins[light[size_t(y * w + x)] = uint8_t(std::max(0.0, std::min(255.0, grey)))]++;
        }
    }
    // Otsu: the brightness that best parts paper from table
    double sum = 0, below = 0, under = 0, best = -1;
    int cut = 128;
    for (int i = 0; i < 256; i++) sum += i * bins[size_t(i)];
    for (int i = 0; i < 256; i++) {
        below += bins[size_t(i)];
        if (below == 0 || below == n) continue;
        under += i * bins[size_t(i)];
        const double apart = (sum - under) / (n - below) - under / below, v = below * (n - below) * apart * apart;
        if (v > best) { best = v; cut = i; }
    }
    // Close the gaps that letters make, then keep the largest bright area
    std::vector<uint8_t> mask(static_cast<size_t>(n), 0), seen(mask);
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) if (light[size_t(y * w + x)] > cut) for (int k = -3; k <= 3; k++) {
        if (x + k >= 0 && x + k < w) mask[size_t(y * w + x + k)] = 1;
        if (y + k >= 0 && y + k < h) mask[size_t((y + k) * w + x)] = 1;
    }
    std::vector<int> area, q;
    for (int s = 0; s < n; s++) {
        if (!mask[size_t(s)] || seen[size_t(s)]) continue;
        q.assign(1, s);
        seen[size_t(s)] = 1;
        for (size_t i = 0; i < q.size(); i++) {
            const int p = q[i], x = p % w, near[4] = {x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w};
            for (int o : near) if (o >= 0 && o < n && mask[size_t(o)] && !seen[size_t(o)]) { seen[size_t(o)] = 1; q.push_back(o); }
        }
        if (q.size() > area.size()) area = q;
    }
    if (double(area.size()) < n * .18) return 0;
    static const int way[4][2] = {{1, 1}, {-1, 1}, {-1, -1}, {1, -1}};
    Point ends[4];
    for (int i = 0; i < 4; i++) {
        int low = INT32_MAX, at = 0;
        for (int p : area) { const int v = way[i][0] * (p % w) + way[i][1] * (p / w); if (v < low) { low = v; at = p; } }
        ends[i] = {double(at % w), double(at / w)};
    }
    double size = 0;
    for (int i = 0; i < 4; i++) { const Point a = ends[i], b = ends[(i + 1) % 4]; size += a.x * b.y - b.x * a.y; }
    size = std::fabs(size) / 2;
    if (size < n * .18 || double(area.size()) < size * .82) return 0;  // not a four-sided sheet
    for (int i = 0; i < 4; i++) { corners[i * 2] = float(std::min(1.0, (ends[i].x + .5) / w)); corners[i * 2 + 1] = float(std::min(1.0, (ends[i].y + .5) / h)); }
    return 1;
}

void an_paper_size(int w, int h, const float* c, int most, int* out_w, int* out_h) {
    double a = w, b = h;
    if (c) {
        const Point q[4] = {{c[0] * double(w), c[1] * double(h)}, {c[2] * double(w), c[3] * double(h)}, {c[4] * double(w), c[5] * double(h)}, {c[6] * double(w), c[7] * double(h)}};
        a = std::max(length(q[0], q[1]), length(q[3], q[2]));
        b = std::max(length(q[0], q[3]), length(q[1], q[2]));
    }
    const double k = std::min(1.0, most / std::max(1.0, std::max(a, b)));
    *out_w = std::max(1, int(std::lround(a * k)));
    *out_h = std::max(1, int(std::lround(b * k)));
}

void an_paper_flatten(const uint8_t* rgba, int sw, int sh, const float* c, uint8_t* out, int w, int h) {
    if (!rgba || !out || sw <= 0 || sh <= 0 || w <= 0 || h <= 0) return;
    static const float whole[8] = {0, 0, 1, 0, 1, 1, 0, 1};
    if (!c) c = whole;
    Point to[4];
    for (int i = 0; i < 4; i++) to[i] = {c[i * 2] * double(sw), c[i * 2 + 1] * double(sh)};
    const Point from[4] = {{0, 0}, {double(w), 0}, {double(w), double(h)}, {0, double(h)}};
    double k[8];
    solve(from, to, k);
    // Where many pixels fall on one, some of them are averaged so that thin strokes stay whole
    const int side = std::max(1, std::min(3, int(std::lround(length(to[0], to[1]) / w))));
    const size_t row = size_t(sw) * 4;
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++, out += 4) {
        float s[3] = {0, 0, 0};
        for (int j = 0; j < side; j++) for (int i = 0; i < side; i++) {
            const double X = x + (i + .5) / side, Y = y + (j + .5) / side, z = k[6] * X + k[7] * Y + 1;
            const double u = std::max(0.0, std::min(double(sw - 1), (k[0] * X + k[1] * Y + k[2]) / z - .5));
            const double v = std::max(0.0, std::min(double(sh - 1), (k[3] * X + k[4] * Y + k[5]) / z - .5));
            const int x0 = int(u), y0 = int(v);
            const int x1 = std::min(sw - 1, x0 + 1), y1 = std::min(sh - 1, y0 + 1);
            const float fx = float(u - x0), fy = float(v - y0);
            const uint8_t *p00 = rgba + size_t(y0) * row + size_t(x0) * 4;
            const uint8_t *p10 = rgba + size_t(y0) * row + size_t(x1) * 4;
            const uint8_t *p01 = rgba + size_t(y1) * row + size_t(x0) * 4;
            const uint8_t *p11 = rgba + size_t(y1) * row + size_t(x1) * 4;
            for (int t = 0; t < 3; t++) s[t] += (float(p00[t]) * (1 - fx) + float(p10[t]) * fx) * (1 - fy) + (float(p01[t]) * (1 - fx) + float(p11[t]) * fx) * fy;
        }
        for (int t = 0; t < 3; t++) out[t] = uint8_t(s[t] / float(side * side) + .5f);
        out[3] = 255;
    }
}
}
