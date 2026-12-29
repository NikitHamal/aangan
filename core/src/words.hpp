// The word list of Roman typing: which words sound like some Roman letters, and how often each is used.
// It does what `Lexicon` in tlm.js does, without a JavaScript object for each of 147,000 words.
// The keys must stay the same as `dkey` and `hdkey` there. core/tests/words.mjs compares them for every word.
#pragma once
#include <algorithm>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace aangan {

class Words {
public:
    enum Kind { Freq, Full, NoNasal, Snap };

    explicit Words(std::string list) : text(std::move(list)) {
        for (size_t at = 0; at < text.size();) {
            size_t end = text.find('\n', at);
            if (end == std::string::npos) end = text.size();
            const size_t tab = text.find('\t', at);
            if (tab != std::string::npos && tab < end) rows.push_back({uint32_t(at), uint16_t(std::min<size_t>(tab - at, 65535)), std::atoi(text.c_str() + tab + 1)});
            at = end + 1;
        }
        std::stable_sort(rows.begin(), rows.end(), [this](const Row& a, const Row& b) { return a.count != b.count ? a.count > b.count : word(a) < word(b); });
        for (auto& index : all) index.reserve(rows.size());
        for (uint32_t i = 0; i < rows.size(); i++) {
            const std::vector<uint32_t> cs = letters(word(rows[i]));
            const std::string key = sound(cs);
            all[Freq].push_back({hash(word(rows[i])), i});
            all[Full].push_back({hash(key), i});
            all[NoNasal].push_back({hash(plain(key)), i});
            all[Snap].push_back({hash(spelling(cs)), i});
        }
        for (auto& index : all) std::sort(index.begin(), index.end());
    }

    /// Rows with this key, the most used first.
    std::vector<uint32_t> find(Kind kind, std::string_view key) const {
        const uint64_t h = hash(key);
        std::vector<uint32_t> out;
        for (auto it = std::lower_bound(all[kind].begin(), all[kind].end(), std::make_pair(h, 0u)); it != all[kind].end() && it->first == h; ++it) out.push_back(it->second);
        return out;
    }
    size_t size() const { return rows.size(); }
    std::string_view word(uint32_t i) const { return word(rows[i]); }
    int count(uint32_t i) const { return rows[i].count; }

    static std::string sound_of(std::string_view w) { return sound(letters(w)); }
    static std::string spelling_of(std::string_view w) { return spelling(letters(w)); }

private:
    struct Row { uint32_t at; uint16_t length; int count; };
    std::string text;
    std::vector<Row> rows;
    std::vector<std::pair<uint64_t, uint32_t>> all[4];

    std::string_view word(const Row& r) const { return {text.data() + r.at, r.length}; }

    static uint64_t hash(std::string_view s) {
        uint64_t h = 1469598103934665603ull;
        for (unsigned char c : s) h = (h ^ c) * 1099511628211ull;
        return h ^ h >> 32;
    }

    /// Code points in the normal form (NFC) as far as Devanagari has one.
    static std::vector<uint32_t> letters(std::string_view s) {
        std::vector<uint32_t> out;
        out.reserve(s.size() / 3 + 1);
        for (size_t i = 0; i < s.size();) {
            const unsigned char c = s[i];
            const int n = c < 0x80 ? 1 : c < 0xE0 ? 2 : c < 0xF0 ? 3 : 4;
            uint32_t v = n == 1 ? c : c & (0x7F >> n);
            for (int k = 1; k < n && i + k < s.size(); k++) v = v << 6 | (s[i + k] & 0x3F);
            i += n;
            static const uint32_t bases[] = {0x915, 0x916, 0x917, 0x91C, 0x921, 0x922, 0x92B, 0x92F};
            if (v >= 0x958 && v <= 0x95F) { out.push_back(bases[v - 0x958]); out.push_back(0x93C); }
            else if (v == 0x93C && !out.empty() && (out.back() == 0x928 || out.back() == 0x930 || out.back() == 0x933)) out.back()++;
            else out.push_back(v);
        }
        return out;
    }

    static const char* consonant(uint32_t c) {
        static const char* const t[] = {"k", "K", "g", "G", "n", "C", "C", "j", "Z", "n", "t", "T", "d", "D", "n", "t", "T", "d", "D", "n", nullptr, "p", "P", "b", "B", "m", "y", "r", nullptr, "l", "l", nullptr, "b", "s", "s", "s", "h"};
        return c >= 0x915 && c <= 0x939 ? t[c - 0x915] : nullptr;
    }
    static const char* vowel(uint32_t c) {
        switch (c) {
            case 0x905: case 0x906: case 0x93E: return "a";
            case 0x907: case 0x908: case 0x93F: case 0x940: return "i";
            case 0x909: case 0x90A: case 0x941: case 0x942: return "u";
            case 0x90B: case 0x943: return "ri";
            case 0x90F: case 0x947: return "e";
            case 0x910: case 0x948: return "ai";
            case 0x913: case 0x94B: case 0x949: return "o";
            case 0x914: case 0x94C: return "au";
            default: return nullptr;
        }
    }

    static std::string sound(const std::vector<uint32_t>& cs) {
        std::string raw;
        for (size_t i = 0; i < cs.size(); i++) {
            const auto at = [&](size_t k) { return i + k < cs.size() ? cs[i + k] : 0; };
            const uint32_t c = cs[i];
            if (at(1) == 0x94D && ((c == 0x915 && at(2) == 0x937) || (c == 0x91C && at(2) == 0x91E))) { raw += c == 0x915 ? 'C' : 'J'; i += 2; }
            else if (const char* s = consonant(c)) raw += s;
            else if (const char* v = vowel(c)) raw += v;
            else if (c == 0x901 || c == 0x902) raw += at(1) >= 0x92A && at(1) <= 0x92E ? 'm' : 'n';
            else if (c == 0x903) raw += 'h';
        }
        std::string out;
        for (size_t i = 0; i < raw.size(); i++) if ((i == 0 || raw[i] != 'a') && (out.empty() || out.back() != raw[i])) out += raw[i];
        return out;
    }
    static std::string plain(std::string key) { key.erase(std::remove(key.begin(), key.end(), 'n'), key.end()); return key; }

    static std::string spelling(const std::vector<uint32_t>& cs) {
        std::string out;
        for (size_t i = 0; i < cs.size(); i++) {
            uint32_t c = cs[i];
            if ((c == 0x919 || c == 0x91E || c == 0x923 || c == 0x928) && i + 1 < cs.size() && cs[i + 1] == 0x94D) { c = 0x902; i++; }
            else if (c == 0x940) c = 0x93F; else if (c == 0x942) c = 0x941; else if (c == 0x908) c = 0x907; else if (c == 0x90A) c = 0x909;
            else if (c == 0x901) c = 0x902; else if (c == 0x936 || c == 0x937) c = 0x938;
            if (c < 0x80) out += char(c);
            else if (c < 0x800) { out += char(0xC0 | c >> 6); out += char(0x80 | (c & 63)); }
            else if (c < 0x10000) { out += char(0xE0 | c >> 12); out += char(0x80 | (c >> 6 & 63)); out += char(0x80 | (c & 63)); }
            else { out += char(0xF0 | c >> 18); out += char(0x80 | (c >> 12 & 63)); out += char(0x80 | (c >> 6 & 63)); out += char(0x80 | (c & 63)); }
        }
        return out;
    }
};

}  // namespace aangan
