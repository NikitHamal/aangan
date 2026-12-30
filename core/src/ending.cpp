// Hears when somebody has finished: after a pause that follows speech, or when nobody says anything.
#include "aangan.h"

#include <algorithm>

extern "C" {

void an_ending_init(an_ending* e) {
    if (!e) return;
    e->spoke = 0.0f;
    e->quiet = 0.0f;
    e->floor = 0.01f;
}

int an_ending_over(an_ending* e, float loud, float seconds) {
    if (!e) return 0;
    e->floor = std::min(e->floor * (1.0f + seconds * 0.08f), std::max(0.002f, loud));
    if (loud > std::max(0.012f, e->floor * 3.0f)) {
        e->spoke += seconds;
        e->quiet = 0.0f;
    } else {
        e->quiet += seconds;
    }
    return (e->spoke > 0.5f && e->quiet > 1.4f) || (e->spoke < 0.2f && e->quiet > 12.0f) ? 1 : 0;
}

}
