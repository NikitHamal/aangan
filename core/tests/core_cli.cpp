// Drives the core from a terminal: aangan-core say|follow|read|type|translate|ask <model dir> ...
#include "aangan.h"

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iterator>
#include <string>
#include <vector>

static double now() { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

static std::vector<char> slurp(const char* path) {
    std::ifstream f(path, std::ios::binary);
    return {std::istreambuf_iterator<char>(f), {}};
}

int main(int argc, char** argv) {
    if (argc < 4) return std::fputs("aangan-core say|follow|read|type|translate|ask <dir> ...\n", stderr), 2;
    // "@name" stands for the text in that file, for terminals that cannot pass Devanagari on
    std::vector<std::string> texts(argc);
    for (int i = 3; i < argc; i++) if (argv[i][0] == '@') { const auto d = slurp(argv[i] + 1); texts[i].assign(d.begin(), d.end()); argv[i] = &texts[i][0]; }
    const std::string what = argv[1];
    char err[512] = "";
    const double t0 = now();
    an_handle* h = what == "say" ? an_voice_open(argv[2], err, sizeof err) : what == "follow" ? an_ear_open(argv[2], err, sizeof err)
        : what == "read" ? an_eye_open(argv[2], err, sizeof err) : what == "translate" ? an_translate_open(argv[2], err, sizeof err)
        : what == "ask" ? an_mind_open(argv[2], err, sizeof err) : an_keys_open(argv[2], err, sizeof err);
    if (!h) return std::fprintf(stderr, "%s\n", err), 1;
    const double t1 = now();
    int bad = 0;
    if (what == "say") {  // say dir "text" lang rate out.raw
        const int n = an_voice_say(h, argv[3], argc > 4 ? argv[4] : "ne", argc > 5 ? float(std::atof(argv[5])) : 1.0f);
        const int32_t* marks = nullptr;
        const int m = an_voice_marks(h, &marks);
        bad = n < 0;
        std::printf("samples %d words %d:", n, m);
        for (int i = 0; i < m; i++) std::printf(" %d", marks[i]);
        std::puts("");
        if (argc > 6 && n > 0) std::ofstream(argv[6], std::ios::binary).write(reinterpret_cast<const char*>(an_voice_pcm(h)), n * 2);
    } else if (what == "follow") {  // follow dir pcm16k.raw "expected"
        std::vector<char> raw = slurp(argv[3]);
        std::vector<float> pcm(raw.size() / 2);
        for (size_t i = 0; i < pcm.size(); i++) { int16_t s; std::memcpy(&s, &raw[i * 2], 2); pcm[i] = float(s) / 32768.0f; }
        const uint8_t* heard = nullptr;
        const int n = an_ear_follow(h, pcm.data(), int(pcm.size()), argv[4], &heard);
        bad = n < 0;
        for (int i = 0; i < n; i++) std::printf("%d ", heard[i]);
        std::printf("| %s\n", an_ear_text(h));
    } else if (what == "read") {  // read dir page.rgba width height
        std::vector<char> raw = slurp(argv[3]);
        const char* json = an_eye_read(h, reinterpret_cast<const uint8_t*>(raw.data()), std::atoi(argv[4]), std::atoi(argv[5]));
        bad = !json;
        if (json) std::puts(json);
    } else if (what == "translate") {  // translate dir "sentence"...
        for (int i = 3; i < argc && !bad; i++) { const double t = now(); const char* out = an_translate(h, argv[i]); bad = !out; if (out) std::puts(out); std::fprintf(stderr, "%.0f ms\n", now() - t); }
    } else if (what == "ask") {  // ask dir name '[arguments]' ...
        for (int i = 3; i + 1 < argc && !bad; i += 2) { const char* out = an_mind_ask(h, argv[i], argv[i + 1]); bad = !out; if (out) std::puts(out); }
    } else for (int i = 3; i < argc; i++) {
        const char* line = an_keys_convert(h, argv[i]);
        if (!line) { bad = 1; break; }
        std::printf("%s\t%s", argv[i], line);
        const char* more = std::strchr(argv[i], ' ') ? nullptr : an_keys_choices(h, argv[i]);
        std::printf("\t%s\n", more ? more : "");
    }
    if (bad) std::fprintf(stderr, "%s\n", an_error(h));
    std::fprintf(stderr, "open %.0f ms, work %.0f ms\n", t1 - t0, now() - t1);
    an_close(h);
    return bad;
}
