#define F1_IDLE_HOST_TEST
#include "../src/HardwareIdle.hpp"
#include <cassert>

struct IdleMock {
    uint32_t level=2;
    unsigned writes=0;
    static bool read(void *ctx, uint32_t &value) {
        auto *self=static_cast<IdleMock *>(ctx);
        value=self->level; return true;
    }
    static bool write(void *ctx, uint32_t value) {
        auto *self=static_cast<IdleMock *>(ctx);
        ++self->writes; self->level=value; return true;
    }
};

int main() {
    IdleMock mock;
    f1::hardware::IdleBacklight idle;
    assert(idle.configure(15,IdleMock::read,IdleMock::write,&mock));
    assert(idle.tickSample(14ULL*1000000000ULL) && mock.writes==0);
    assert(idle.tickSample(15ULL*1000000000ULL) && idle.armed() && mock.level==0);

    // An acknowledged manual edit cancels only this owned dim; later cycles
    // remain enabled and can dim again.
    idle.noteManualLevel(0);
    assert(idle.enabled() && !idle.armed() && !idle.foreignState());
    mock.level=2;
    assert(idle.tickSample(15ULL*1000000000ULL) && idle.armed());

    // An unannounced level change is foreign and disables restoration until
    // the user explicitly configures the feature again.
    mock.level=2;
    assert(!idle.tickSample(1ULL*1000000000ULL) && idle.foreignState() && !idle.enabled());
    assert(idle.configure(15,IdleMock::read,IdleMock::write,&mock));
    mock.level=2;
    assert(idle.tickSample(15ULL*1000000000ULL) && idle.armed());
    mock.level=0;
    assert(idle.tickSample(1ULL*1000000000ULL) && mock.level==2 && !idle.armed());
    assert(idle.configure(0,IdleMock::read,IdleMock::write,&mock));
    assert(!idle.enabled() && !idle.tickSample(30ULL*1000000000ULL));
    return 0;
}
