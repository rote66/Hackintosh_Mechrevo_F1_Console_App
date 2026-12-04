#pragma once
#include "../Profile.hpp"

namespace f1 {
enum class Mode { unknown, coldStart, empty80, empty00, emptyA0, office, gaming, perfLow, perfMed, perfHigh, zen20, zen30, zen40 };
inline bool blank(Mode m) { return m==Mode::empty80 || m==Mode::empty00 || m==Mode::emptyA0; }
inline const char *name(Mode m) {
    return m==Mode::coldStart?"cold-start":m==Mode::empty80?"empty80":m==Mode::empty00?"empty00":m==Mode::emptyA0?"emptyA0":
           m==Mode::office?"office":m==Mode::gaming?"gaming":
           m==Mode::perfLow?"perf-low":m==Mode::perfMed?"perf-med":m==Mode::perfHigh?"perf-high":
           m==Mode::zen20?"zen-20":m==Mode::zen30?"zen-30":m==Mode::zen40?"zen-40":"unknown";
}
struct Context {
    Byte board,cap,gate,protect,ram;
    Image image;
    Byte ramLo,ramHi,gateLo,gateHi,ac;
    bool paired() const {
        return ramLo==ram && (ramHi==0 || ramHi==0x22) && gateLo==gate && gateHi==0x22;
    }
    bool matches(const Context &v) const {
        return paired() && v.paired() && board==v.board && cap==v.cap && gate==v.gate &&
               protect==v.protect && ram==v.ram && ramHi==v.ramHi && image==v.image && ac==v.ac;
    }
};
static_assert(sizeof(Context)==60, "CTXT wire layout");
inline bool blankColdImage(const Image &image) {
    if (image.b[0]!=0 && image.b[0]!=0x80 && image.b[0]!=0xa0) return false;
    for (unsigned i=3;i<sizeof(image.b);++i) if (image.b[i]) return false;
    return true; // F10, not represented by Image, is checked independently in AML.
}
struct Markers {
    Byte b[12];
    bool matches(const Context &v) const {
        const Byte expect[]={v.board,v.image.b[0],v.image.b[1],v.image.b[2],v.image.b[3],v.image.b[49]};
        for (unsigned i=0;i<sizeof(expect);++i)
            if (b[2*i]!=expect[i] || (b[2*i]==0xfe && b[2*i+1]==0xfe)) return false;
        return true;
    }
    bool fullMatches(const Context &v) const {
        const Byte expect[]={v.board,v.gate,v.image.b[0],v.cap,v.image.b[1],v.image.b[2],
            v.image.b[2],0,v.image.b[3],v.image.b[4],v.image.b[49],0};
        for (unsigned i=0;i<sizeof(expect);++i) if (b[i]!=expect[i]) return false;
        return true;
    }
    bool borrowedMatches(const Context &v) const { return fullMatches(v); }
    bool a0BlankMatches(const Context &v) const { return fullMatches(v); }
    bool coldMatches(const Image &image) const {
        const Byte selector=image.b[0], pl1=image.b[1], pl2=image.b[2];
        if (!blankColdImage(image)) return false;
        const Byte expect[]={0x12,0x01,selector,0x6c,pl1,pl2,pl2,0x00,0x00,0x00,0x00,0x00};
        for (unsigned i=0;i<sizeof(expect);++i) if (b[i]!=expect[i]) return false;
        return true;
    }
};
struct Tables {
    Image coldStart{{0x80,0x3c,0x3c}}, coldStart00{{0x00,0x3c,0x3c}}, coldZen{{0xa0,0x1e,0x28}}, coldA060{{0xa0,0x3c,0x3c}},
          empty80{{0x80}},empty00{},emptyA0{{0xA0}},office{},gaming{},perfLow{},perfMed{},perfHigh{},zen20{},zen30{},zen40{};
    Mode coldAnchor(const Image &v) const {
        if (!blankColdImage(v) || !v.b[1] || !v.b[2]) return Mode::unknown;
        const Mode profiles[]={Mode::office,Mode::gaming,Mode::zen20,Mode::zen40,Mode::perfLow,Mode::perfMed};
        for (Mode m:profiles) {
            const Image &ref=image(m);
            if (v.b[1]==ref.b[1] && v.b[2]==ref.b[2]) return m;
        }
        return Mode::unknown;
    }
    bool cleanColdContext(const Context &v,int supply) const {
        return (supply==0 || supply==1) && v.ac==supply && v.board==0x12 && v.cap==0x6c && v.paired() &&
            v.gate==1 && !v.protect && !v.ram && !v.ramHi && blankColdImage(v.image);
    }
    Mode mode(const Context &v,int supply=1) const {
        if ((supply!=0 && supply!=1) || !v.paired() || v.ac!=supply || v.board!=0x12 || v.cap!=0x6c)
            return Mode::unknown;
        // A cold candidate is not authorization: the independent AML probe is required.
        if (supply==1 && v.gate==1 && v.ram==0 && v.ramHi==0 && v.image==coldZen &&
            v.protect==0x10) return Mode::coldStart;
        if (v.protect!=0) return Mode::unknown;
        if (cleanColdContext(v,supply) && coldAnchor(v.image)!=Mode::unknown)
            return Mode::coldStart;
        if (v.gate!=0) return Mode::unknown;
        if (v.ram==0 && v.image==empty80) return Mode::empty80;
        if (v.ram==0 && v.image==empty00) return Mode::empty00;
        if (v.ram==0 && v.ramLo==0 && v.ramHi==0 && v.image==emptyA0) return Mode::emptyA0;
        if (v.ram==4 && v.image==office) return Mode::office;
        if (v.ram==4 && v.image==gaming) return Mode::gaming;
        if (v.ram==4 && v.image==perfLow) return Mode::perfLow;
        if (v.ram==4 && v.image==perfMed) return Mode::perfMed;
        if (v.ram==4 && v.image==perfHigh) return Mode::perfHigh;
        if (v.ram==4 && v.image==zen20) return Mode::zen20;
        if (v.ram==4 && v.image==zen30) return Mode::zen30;
        if (v.ram==4 && v.image==zen40) return Mode::zen40;
        return Mode::unknown;
    }
    Mode borrowedMode(const Context &v) const {
        if (!v.paired() || v.ac>1 || v.board!=0x12 || v.cap!=0x6c || v.protect!=0 ||
            v.gate!=1 || v.gateLo!=1 || v.gateHi!=0x22) {
            // The mode byte may carry only the independently verified boost bit.
            return Mode::unknown;
        }
        Image base=v.image;
        base.b[0]&=0xBF;
        if (v.ram==0 && v.ramHi==0 && coldAnchor(base)!=Mode::unknown) return Mode::coldStart;
        if (v.ram!=4) return Mode::unknown;
        if (base==gaming) return Mode::gaming;
        if (base==office) return Mode::office;
        if (base==perfLow) return Mode::perfLow;
        if (base==perfMed) return Mode::perfMed;
        if (base==perfHigh) return Mode::perfHigh;
        if (base==zen20) return Mode::zen20;
        if (base==zen30) return Mode::zen30;
        if (base==zen40) return Mode::zen40;
        return Mode::unknown;
    }
    const Image &image(Mode m) const {
        return m==Mode::coldStart?coldStart:m==Mode::empty80?empty80:m==Mode::empty00?empty00:m==Mode::emptyA0?emptyA0:m==Mode::office?office:
            m==Mode::gaming?gaming:m==Mode::perfLow?perfLow:m==Mode::perfMed?perfMed:
            m==Mode::perfHigh?perfHigh:m==Mode::zen20?zen20:m==Mode::zen30?zen30:zen40;
    }
};

enum class FanProtectionRecovery { attempted, verified, refused, readbackFailed };

// Only an observed original, the last confirmed image, or the result of the single
// last attempted CAS is ours. Never roll over an unaccounted firmware change.
template<class P> class Resident;
template<class P> class Session {
    friend class Resident<P>;
    P &p;
    const Tables &t;
    Context original{}, shadow{}, possible{};
    bool pending=false, cleanup=false, borrowed=false;
    bool lastCaptureVerified=false;
    const char *why="not-started";
    bool fail(const char *s) { why=s; return false; }
    bool two(Context &out,const char *a=nullptr,const char *b=nullptr) {
        Context x{},y{};
        bool first=p.read(x); if (a) p.save(a,first?&x:nullptr);
        p.delay(120);
        bool second=p.read(y); if (b) p.save(b,second?&y:nullptr);
        out=y;
        return first && second && x.matches(y);
    }
    bool same() {
        Context x{};
        return p.read(x) && shadow.matches(x);
    }
    bool sameCurrent() {
        if (!borrowed) return same();
        Context x{};
        return p.borrowedRead(x) && shadow.board==x.board && shadow.cap==x.cap && shadow.gate==x.gate &&
            shadow.protect==x.protect && shadow.ram==x.ram && shadow.image==x.image && shadow.ac==x.ac;
    }
    bool a0BlankContext(const Context &v) const {
        if (!v.paired() || v.board!=0x12 || v.cap!=0x6c || v.protect!=0 || v.ac>1 ||
            v.ram!=0 || v.ramHi!=0 || (v.gate!=0 && v.gate!=1) || v.gateHi!=0x22) return false;
        Image base=v.image;
        if (base.b[0]!=0xA0 && base.b[0]!=0xE0) return false;
        base.b[0]=0xA0;
        return base==t.emptyA0;
    }
    bool protectedA0RecoveryCandidate(const Context &v) const {
        return v.paired() && v.board==0x12 && v.cap==0x6c && v.gate==0 &&
            v.gateLo==0 && v.gateHi==0x22 && v.protect==0x10 && v.ram==0 &&
            v.ramLo==0 && v.ramHi==0 && v.ac==1 && v.image==t.emptyA0;
    }
    bool verifiedMarks(const Context &v,const char *tag) {
        return a0BlankContext(v)?p.a0Marks(v,tag):p.marks(v,tag);
    }
    bool prove(const char *tag) {
        Context x{};
        if (!two(x,nullptr,tag) || !shadow.matches(x)) return false;
        if (!borrowed) return verifiedMarks(x,tag);
        return markPair(x,tag) && p.borrowedCheck();
    }
    bool markPair(const Context &x,const char *tag) {
        // The port samples MARK twice and checks both complete replies.
        return p.borrowedMarks(x,tag);
    }
    bool change(unsigned i,Byte dest) {
        const Byte old=i==50?shadow.ram:shadow.image.b[i];
        if (old==dest) return true;
        if (!p.power() || (!cleanup && p.aborted())) return fail("power-or-cancel");
        if (borrowed && (!sameCurrent() || !p.borrowedCheck())) return fail("borrowed-state-before-write");
        possible=shadow;
        if (i==50) possible.ram=possible.ramLo=dest;
        else possible.image.b[i]=dest;
        pending=true;
        if (!p.cas(i,old,dest)) return fail("compare-or-readback");
        if (borrowed && i==50) {
            Context actual{},expected=possible;
            if (!two(actual,nullptr,"F1BorrowedSelector")) return fail("borrowed-selector-pair-unverified");
            if (!dest && actual.ramHi!=0) return fail("borrowed-selector-pair-unverified");
            expected.ramHi=actual.ramHi;
            if (!expected.matches(actual) || !p.borrowedMarks(actual,"F1BorrowedSelector"))
                return fail("borrowed-selector-pair-unverified");
            possible.ramHi=actual.ramHi;
        }
        shadow=possible; pending=false;
        if (borrowed && (!sameCurrent() || !p.borrowedCheck())) return fail("borrowed-state-after-write");
        return true;
    }
    bool move(Mode m) {
        if (m==Mode::coldStart) return restoreCold();
        auto dst=t.image(m);
        dst.b[0] |= shadow.image.b[0] & 0x40;
        const Byte ram=blank(m)?0:4;
        if (!sameCurrent()) return fail("external-change");
        if (shadow.image==dst && shadow.ram==ram) return true;
        // Lower a known nonzero limit before changing cooling. Zero is the
        // firmware/default encoding, not a measured zero-watt limit.
        const Image &ceiling=blank(m)?t.office:dst;
        if (borrowed && (ceiling.b[1]!=shadow.image.b[1] || ceiling.b[2]!=shadow.image.b[2]) &&
            !prove("F1BorrowedBeforePower")) return fail("borrowed-power-boundary-unverified");
        for (unsigned i=1;i<=2;++i)
            if (ceiling.b[i]<shadow.image.b[i] && !change(i,ceiling.b[i])) return false;
        // If power changed after enabling the target curve, finish its limits
        // without disabling and enabling the same cooling table a second time.
        Image curve=shadow.image;
        curve.b[1]=dst.b[1]; curve.b[2]=dst.b[2];
        if (ram!=4 || shadow.ram!=4 || !(curve==dst)) {
            if (!change(50,0)) return false;
            if (!sameCurrent()) return fail("table-not-disabled");
            if (blank(m) && (!change(0,dst.b[0]) || !change(1,0) || !change(2,0))) return false;
            for (unsigned i=3;i<50;++i) if (!change(i,dst.b[i])) return false;
            if (!change(0,dst.b[0])) return false;
            if (!sameCurrent()) return fail("staged-image-mismatch");
            if (borrowed && !prove("F1BorrowedCurveReady")) return fail("borrowed-curve-unverified");
            if (!change(50,ram)) return false;
        }
        if (borrowed && (dst.b[1]>shadow.image.b[1] || dst.b[2]>shadow.image.b[2]) &&
            !prove("F1BorrowedModeEnabled")) return fail("borrowed-power-enable-unverified");
        if (!change(2,dst.b[2]) || !change(1,dst.b[1])) return false;
        return sameCurrent() || fail("target-mismatch");
    }
    bool restoreCold() {
        const Mode anchor=t.coldAnchor(original.image);
        if (anchor==Mode::unknown) return fail("cold-origin-unverified");
        Image dst=original.image;
        dst.b[0] |= shadow.image.b[0]&0x40;
        if (shadow.ram==0 && shadow.image==dst) return sameCurrent() || fail("cold-restore-noop-unverified");
        if (borrowed && !prove("F1BorrowedBeforeColdRestore")) return fail("cold-restore-boundary-unverified");
        // Restore the original limits with a known active curve before disabling RAM.
        Image ceiling=t.image(anchor);
        ceiling.b[0]|=shadow.image.b[0]&0x40;
        if (!move(anchor) || shadow.ram!=4 || !(shadow.image==ceiling) ||
            shadow.image.b[1]!=dst.b[1] || shadow.image.b[2]!=dst.b[2])
            return fail("cold-restore-ceiling-unverified");
        if (!sameCurrent()) return fail("external-change");
        if (!change(50,0) || !sameCurrent()) return fail("cold-restore-disable-unverified");
        if (!change(0,dst.b[0])) return false;
        for (unsigned i=3;i<50;++i) if (!change(i,dst.b[i])) return false;
        return sameCurrent() || fail("cold-restore-image-unverified");
    }
    bool key(unsigned &count,const char *phase) {
        unsigned now=0;
        if (!p.count(now) || now!=count) return fail("extra-key");
        p.phase(phase);
        const auto begin=p.ms();
        for (unsigned i=0;i<150;++i) {
            p.delay(200);
            if (p.ms()-begin>=30000) return fail("key-timeout");
            if (p.aborted() || !p.power()) return fail("power-or-cancel");
            if (i%5==0 && !sameCurrent()) return fail("changed-while-waiting");
            if (!p.count(now)) return fail("counter-read");
            if (now==count) continue;
            if (now!=count+1) return fail("extra-key");
            count=now;
            return true;
        }
        return fail("key-timeout");
    }
    bool exercise(Mode base) {
        const Mode first=base==Mode::gaming?Mode::gaming:Mode::office;
        const Mode other=first==Mode::office?Mode::gaming:Mode::office;
        unsigned count=0, end=0;
        if (!move(first) || !prove("F1Baseline")) return failUnless("baseline-unverified");
        if (!p.count(count)) return fail("counter-read");
        p.event("F1Count0",count);
        if (!key(count,"press-1")) return false;
        p.event("F1Count1",count);
        p.phase("switch-1");
        if (!move(other) || !prove("F1After1")) return failUnless("first-unverified");
        if (!key(count,"press-2")) return false;
        p.event("F1Count2",count);
        p.phase("switch-2");
        if (!move(first) || !prove("F1After2")) return failUnless("second-unverified");
        return (p.count(end) && count==end) || fail("extra-key");
    }
    bool failUnless(const char *s) { if (why[0]=='-') why=s; return false; }
    bool journalMatches(const Context &actual,Byte source) const {
        Context expected=shadow;
        expected.ac=source;
        if (expected.matches(actual)) return true;
        if (!pending) return false;
        expected=possible; expected.ac=source;
        if (borrowed && possible.ram!=shadow.ram) {
            if (!possible.ram && actual.ramHi!=0) return false;
            expected.ramHi=actual.ramHi; // matches() still requires a valid pair.
        }
        return expected.matches(actual);
    }
    bool recover(Mode m,const char *tag,bool *powerEdge=nullptr) {
        Context actual{};
        for (unsigned n=0;n<2;++n) {
            if (!two(actual)) { p.note("recovery-read-failed"); continue; }
            if (powerEdge && (!p.power() || (actual.ac<=1 && actual.ac!=shadow.ac))) {
                *powerEdge=true; return false;
            }
            if (!journalMatches(actual,shadow.ac)) {
                p.note("state-not-owned"); return false;
            }
            const bool marked=borrowed?markPair(actual,"F1Recovery")&&p.borrowedCheck():verifiedMarks(actual,"F1Recovery");
            if (!marked) { p.note("recovery-rkbc-mismatch"); continue; }
            shadow=actual; pending=false;
            const char *cause=why;
            bool ok=move(m) && prove(tag);
            if (!ok) p.note(why);
            why=cause;
            if (ok) return true;
        }
        return false;
    }
public:
    Session(P &port,const Tables &tables):p(port),t(tables){}
    bool protectionRecoveryCandidate(int supply,Context &candidate,bool &protectedObserved) {
        protectedObserved=false;
        Context check{};
        if (!two(candidate,"F1ProtectionRecoveryBeforeA","F1ProtectionRecoveryBeforeB")) {
            return false;
        }
        if (candidate.protect!=0x10) return false;
        protectedObserved=true;
        if (!lastCaptureVerified || !original.matches(candidate) || supply!=1 || !p.power() || p.aborted() ||
            !protectedA0RecoveryCandidate(candidate) ||
            !p.a0Marks(candidate,"F1ProtectionRecoveryBefore")) return false;
        if (!p.read(check) || !candidate.matches(check) || !p.a0Marks(check,"F1ProtectionRecoveryGuard")) {
            return false;
        }
        return true;
    }
    FanProtectionRecovery rearmProtection(const Context &before,bool openZen=false) {
        if (!p.power() || p.aborted()) return FanProtectionRecovery::refused;
        unsigned result=0;
        if (!(openZen?p.recoverZenProtection(result):p.recoverFanProtection(result))) return FanProtectionRecovery::attempted;
        if (result==0) return FanProtectionRecovery::refused;
        if (result!=1) return FanProtectionRecovery::readbackFailed;
        Context actual{},expected=before;
        expected.protect=0;
        if (!two(actual,"F1ProtectionRecoveryAfterA","F1ProtectionRecoveryAfterB") ||
            !expected.matches(actual) || actual.protect!=0 || !p.power() ||
            !p.a0Marks(actual,"F1ProtectionRecoveryAfter")) return FanProtectionRecovery::readbackFailed;
        return FanProtectionRecovery::verified;
    }
    bool captureVerified() const { return lastCaptureVerified; }
    bool coldOemProof(const Context &v) {
        if (v.protect==0x10) return v.image==t.coldZen && p.zenReady();
        return !v.protect && p.wakeReady(v.image);
    }
    bool coldCandidate(int supply=1) {
        Context candidate{};
        if (!two(candidate,"F1ColdA","F1ColdB") || !p.power() ||
            t.mode(candidate,supply)!=Mode::coldStart ||
            !p.coldMarks(candidate,"F1Cold") || !coldOemProof(candidate)) {
            why="cold-start-shape-unverified";
            return false;
        }
        original=candidate;
        why="cold-start-image";
        return true;
    }
    bool beginCold(const Context *offered=nullptr,int supply=1) {
        if (!coldCandidate(supply) || original.protect!=0 || (offered && !offered->matches(original)) ||
            !p.coldLease(original.image)) return fail("cold-start-lease-refused");
        shadow=original; pending=cleanup=false; borrowed=true;
        return true;
    }
    bool verifyBorrowed() {
        Context actual{};
        return borrowed && p.power() && two(actual) && shadow.matches(actual) &&
            p.borrowedMarks(actual,"F1ColdActive") && p.borrowedCheck();
    }
    bool restoreBorrowed() {
        cleanup=true;
        const bool restored=verifyBorrowed() && move(Mode::coldStart) &&
            prove("F1ColdRestored") && shadow.matches(original);
        cleanup=false;
        return restored;
    }
    Mode scan(int supply=1,bool ownedBoost=false) {
        lastCaptureVerified=false;
        if (!two(original,"F1InitialA","F1InitialB")) why="unstable-or-invalid-samples";
        else if (!p.power() || original.ac!=supply) why="power-source-mismatch";
        else if (original.board!=0x12 || original.cap!=0x6c) why="board-or-capability";
        else if (!verifiedMarks(original,"F1Initial")) why="rkbc-disagrees-or-unavailable";
        else {
            lastCaptureVerified=true;
            Context base=original;
            if (ownedBoost && (base.image.b[0]&0x40)) base.image.b[0]^=0x40;
            else if (ownedBoost) { why="fan-override-changed"; return Mode::unknown; }
            Mode m=t.mode(base,supply);
            if (m==Mode::coldStart && !p.coldMarks(base,"F1Cold")) {
                why="cold-start-markers-unverified"; return Mode::unknown;
            }
            if (m==Mode::coldStart && !coldOemProof(base)) {
                why="cold-start-oem-proof-unavailable"; return Mode::unknown;
            }
            why=m==Mode::coldStart?"cold-start-image":"matched";
            if (m==Mode::unknown) {
                why="unrecognized-image-or-controls";
                if (t.cleanColdContext(base,supply) && p.coldMarks(base,"F1Cold") && p.wakeReady(base.image))
                    why="blank-curve-no-restorable-power-pair";
            }
            return m;
        }
        return Mode::unknown;
    }
    const char *reason() const { return why; }
    const char *run(Mode consent) {
        const Mode m=scan();
        if (m==Mode::unknown || m==Mode::coldStart) return "REFUSED";
        if (m!=consent || p.aborted()) { why="consent-changed-or-cancelled"; return "REFUSED"; }
        why="-"; shadow=original;
        p.phase("arming");
        bool armed=p.gate(true), exercised=false;
        if (armed) {
            shadow.gate=shadow.gateLo=1;
            if (same()) exercised=exercise(m);
            else why="changed-on-arm";
        } else why="arm-not-confirmed";
        if (!exercised) { Context stopped{}; bool ok=p.read(stopped); p.save("F1AtStop",ok?&stopped:nullptr); }
        p.phase("restoring"); cleanup=true;
        Context actual{};
        bool restored=armed && recover(m,"F1BeforeRelease");
        // Always try to release our key gate, even after DC or a lost ARM reply.
        bool released=p.gate(false);
        const bool final=two(actual,"F1FinalA","F1FinalB") && actual.matches(original) && verifiedMarks(actual,"F1Final");
        if (!released || !final || (armed && !restored)) return "UNCONFIRMED";
        if (!exercised) return "STOP-RESTORED";
        why="two-keys-two-profiles"; return "PASS";
    }
};
}
