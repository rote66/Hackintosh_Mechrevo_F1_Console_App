#pragma once

namespace f1 {
template<class Read,class Write> bool pixartLamp(bool lit,Read read,Write write) {
    unsigned char expected=lit?0:3;
    unsigned char b[2]={7,0xff};
    if (!read(b) || b[0]!=7 || (b[1]!=0 && b[1]!=3)) return false;
    if (b[1]==expected) return true;
    b[1]=expected;
    if (!write(b)) return false;
    b[0]=7;b[1]=0xff;
    return read(b) && b[0]==7 && b[1]==expected;
}
// A successful toggle means both the Voodoo input gate and the OEM LED agreed.
// Never leave input disabled just because a lamp write or reply failed.
template<class P> class Touchpad {
    P &p;
    bool primed=false, ownOff=false;
    unsigned last=0;
public:
    explicit Touchpad(P &port):p(port) {}
    void prime(unsigned packet) { last=packet; primed=true; }
    bool recover() {
        if (!ownOff) return true;
        bool ok=false;
        if (p.padOpen()) {
            bool on=false;
            ok=p.padSet(true) && p.padRead(on) && on && p.padLED(false);
            if (ok) ownOff=false;
        }
        p.padClose();
        return ok;
    }
    void tick(unsigned packet) {
        if (!primed) { last=packet; primed=true; return; }
        if (last==packet) return;
        unsigned delta=(packet>>2)-(last>>2); last=packet;
        unsigned action=packet&3;
        if (action==3 || (!action && (delta&0x3fffffff)!=1)) return;
        bool old=false;
        if (!p.padOpen() || !p.padRead(old)) { p.padClose(); p.padNotice("pad-error"); return; }
        bool on=action ? action==1 : !old;
        bool check=!on;
        bool ok=(on==old || p.padSet(on)) && p.padRead(check) && check==on;
        if (ok) ok=p.padLED(!on);
        if (!ok && (!on && (old || ownOff))) {
            bool restored=false;
            bool input=p.padSet(true) && p.padRead(restored) && restored;
            bool device=p.padLED(false);
            ownOff=!(input && device);
        } else if (ok) ownOff=!on && (old || ownOff);
        p.padClose(); p.padNotice(ok?(on?"pad-on":"pad-off"):"pad-error");
    }
    void suspend() {
        primed=false;
        (void)recover();
    }
};
}
