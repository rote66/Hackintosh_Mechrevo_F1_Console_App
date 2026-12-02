#pragma once

namespace f1 {
using Byte = unsigned char;
struct Image {
    Byte b[50];
    bool operator==(const Image &r) const {
        for (unsigned i=0; i<50; ++i) if (b[i]!=r.b[i]) return false;
        return true;
    }
};

// Port supplies read(), safe(), step() and pause(). No generic EC write is exposed.
template<class Port> const char *toggle(Port &p, const Image &gaming, const Image &office,
                                       Image &before, Image &after, bool &latched) {
    Image check = {};
    if (!p.read(before)) return "read-failed";
    p.pause();
    if (!p.read(check) || !(check==before)) return "unstable";
    after = before;
    if (!p.safe()) return "ac-or-protection";
    const bool toOffice = before==gaming;
    if (!toOffice && !(before==office)) return "unknown-profile";
    const Image &target = toOffice ? office : gaming;
    // Reduce power before easing cooling; increase power only after cooling is ready.
    // Walk threshold/duty arrays from opposite ends to preserve their ordering.
    Byte order[50]; unsigned n=0;
    if (toOffice) { order[n++]=1; order[n++]=2; }
    for (unsigned i=0;i<16;++i) order[n++]=toOffice ? 18-i : 3+i;
    for (unsigned i=0;i<15;++i) order[n++]=toOffice ? 33-i : 19+i;
    for (unsigned i=0;i<16;++i) order[n++]=toOffice ? 34+i : 49-i;
    order[n++]=0;
    if (!toOffice) { order[n++]=2; order[n++]=1; }

    Byte attempted[50]; unsigned count=0;
    Image partial=before;
    bool ok=true;
    for (unsigned k=0;k<n;++k) {
        unsigned i=order[k];
        if (before.b[i]==target.b[i]) continue;
        attempted[count++]=i;
        if (!p.step(i,toOffice)) { ok=false; break; }
        partial.b[i]=target.b[i];
        p.pause();
    }
    if (ok && p.read(after) && after==target) {
        p.pause();
        if (p.read(check) && check==target && p.safe()) return toOffice ? "office" : "gaming";
    }
    // Never roll over a change made by firmware, power loss or a boost override.
    latched=true;
    if (!count || !p.safe() || !p.read(after)) return "fault-latched";
    Image possible=partial;
    possible.b[attempted[count-1]]=target.b[attempted[count-1]];
    if (!(after==partial) && !(after==possible)) return "external-change";
    while (count) {
        unsigned i=attempted[--count];
        if (after.b[i]==before.b[i]) continue;
        if (!p.step(i,!toOffice)) return "rollback-incomplete";
        after.b[i]=before.b[i];
        p.pause();
    }
    return p.read(after) && after==before ? "rolled-back" : "rollback-incomplete";
}
}
