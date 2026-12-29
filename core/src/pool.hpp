// A few helper threads that share out a loop. They wait awake for a moment between loops, because the next one comes at once.
#pragma once
#include <atomic>
#include <condition_variable>
#include <functional>
#include <mutex>
#include <thread>
#include <vector>

namespace aangan {

class Pool {
public:
    explicit Pool(int threads) { for (int i = 1; i < threads; i++) helpers.emplace_back([this] { work(); }); }
    ~Pool() {
        { std::lock_guard<std::mutex> l(m); over = true; turn++; }
        wake.notify_all();
        for (auto& t : helpers) t.join();
    }
    // f(from, to) for the parts of 0..n. Whoever is free takes the next part, so a slow core does not hold up the others.
    void share(int n, int part, const std::function<void(int, int)>& f) {
        if (helpers.empty() || n <= part) return f(0, n);
        job = &f; total = n; step = part; next = 0; busy = int(helpers.size());
        { std::lock_guard<std::mutex> l(m); turn++; }
        if (asleep) wake.notify_all();
        take();
        while (busy) std::this_thread::yield();
    }

private:
    void take() { for (int at; (at = next.fetch_add(step)) < total;) (*job)(at, at + step < total ? at + step : total); }
    void work() {
        for (unsigned seen = 0;;) {
            for (int i = 0; i < 3000 && turn == seen; i++) if (i > 200) std::this_thread::yield();
            if (turn == seen) {
                std::unique_lock<std::mutex> l(m);
                asleep++;
                wake.wait(l, [&] { return turn != seen; });
                asleep--;
            }
            seen = turn;
            if (over) return;
            take();
            busy--;
        }
    }
    std::vector<std::thread> helpers;
    std::mutex m;
    std::condition_variable wake;
    std::atomic<unsigned> turn{0};
    std::atomic<int> next{0}, busy{0}, asleep{0};
    std::atomic<bool> over{false};
    const std::function<void(int, int)>* job = nullptr;
    int total = 0, step = 1;
};

inline int cores() { const int n = int(std::thread::hardware_concurrency()); return n >= 8 ? 4 : n >= 4 ? n - 1 : n > 1 ? n : 1; }

}  // namespace aangan
