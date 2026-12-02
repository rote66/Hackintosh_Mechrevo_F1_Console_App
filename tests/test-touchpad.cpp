#include "../src/resident/Touchpad.hpp"
#include <cassert>

struct Pad {
    bool enabled=true, lamp=false, failRead=false, failSet=false, failLamp=false;
    unsigned sets=0;
    const char *notice="";
    bool padOpen() { return true; }
    void padClose() {}
    bool padRead(bool &on) { if (failRead) return false; on=enabled; return true; }
    bool padSet(bool on) { ++sets; if (failSet) return false; enabled=on; return true; }
    bool padLED(bool on) { if (failLamp) return false; lamp=on; return true; }
    void padNotice(const char *s) { notice=s; }
};

int main() {
    Pad p;
    f1::Touchpad<Pad> touch(p);
    touch.tick(0);
    touch.tick(4); // disable and own the off state
    assert(!p.enabled && p.lamp);
    touch.prime(8); // a disabled hotkey event is consumed
    touch.tick(8);
    assert(!p.enabled && p.sets==1);
    assert(touch.recover() && p.enabled && !p.lamp);

    p.enabled=true; p.lamp=false; p.failLamp=false;
    touch.prime(12); touch.tick(16);
    assert(!p.enabled && p.lamp);
    p.failLamp=true;
    assert(!touch.recover() && p.enabled);
    return 0;
}
