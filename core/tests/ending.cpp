// Parity tests for the shared C ABI silence detector (an_ending_init / an_ending_over).
#include "aangan.h"

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>
#include <string>
#include <utility>
#include <vector>

struct Case {
    std::string name;
    int rate = 0;
    int chunk = 0;
    int expected = -1;
    std::vector<std::pair<int, float>> runs;
};

static std::vector<Case> load(const std::string& path) {
    std::ifstream in(path);
    if (!in) {
        std::fprintf(stderr, "cannot open %s\n", path.c_str());
        std::exit(1);
    }
    std::vector<Case> cases;
    Case cur;
    bool open = false;
    std::string line;
    while (std::getline(in, line)) {
        if (line.empty() || line[0] == '#') continue;
        std::istringstream ss(line);
        std::string kind;
        ss >> kind;
        if (kind == "case") {
            cur = Case{};
            ss >> cur.name >> cur.rate >> cur.chunk >> cur.expected;
            open = true;
        } else if (kind == "run" && open) {
            int count = 0;
            float loud = 0.0f;
            ss >> count >> loud;
            cur.runs.emplace_back(count, loud);
        } else if (kind == "end" && open) {
            cases.push_back(std::move(cur));
            open = false;
        }
    }
    return cases;
}

int main(int argc, char** argv) {
    an_ending_init(nullptr);
    if (an_ending_over(nullptr, 0.1f, 0.1f) != 0) {
        std::fprintf(stderr, "expected 0 for null state\n");
        return 1;
    }

    const std::string path = argc > 1 ? argv[1] : "tests/ending_parity.txt";
    const auto cases = load(path);
    if (cases.empty()) {
        std::fprintf(stderr, "no parity cases loaded from %s\n", path.c_str());
        return 1;
    }

    for (const auto& c : cases) {
        an_ending e;
        an_ending_init(&e);
        const float step = float(c.chunk) / float(c.rate);
        int idx = 0;
        int stopped = -1;
        for (const auto& r : c.runs) {
            for (int i = 0; i < r.first; i++, idx++) {
                const int over = an_ending_over(&e, r.second, step);
                if (over && stopped < 0) stopped = idx;
                if (c.expected < 0 && over) {
                    std::fprintf(stderr, "FAIL %s: stopped unexpectedly at step %d\n", c.name.c_str(), idx);
                    return 1;
                }
                if (c.expected >= 0 && idx < c.expected && over) {
                    std::fprintf(stderr, "FAIL %s: stopped early at step %d (expected %d)\n", c.name.c_str(), idx, c.expected);
                    return 1;
                }
            }
        }
        if (stopped != c.expected) {
            std::fprintf(stderr, "FAIL %s: stopped at %d, expected %d\n", c.name.c_str(), stopped, c.expected);
            return 1;
        }
    }
    std::printf("ok ending (%zu cases)\n", cases.size());
    return 0;
}
