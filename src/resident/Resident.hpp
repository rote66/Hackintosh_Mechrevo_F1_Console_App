#pragma once
#include "../session/Session.hpp"

namespace f1 {
// All calls are serialized. The firmware event counter lives in AML, not in the EC.
template<class P> class Resident {
    P &p;
    Session<P> tx;
    Mode origin=Mode::unknown, current=Mode::unknown;
    bool active=false, fault=false, handoff=false, borrowedCold=false, coldAvailable=false;
    bool protectionRecoveryOpportunityUsed=false;
    bool protectionRecoveryUncertain=false;
    bool zenRecoveryOffered=false;
    bool initialSupplyChanged=false;
    int initialSupply=-1;
    const char *protectionRecovery="idle";
    bool verifiedPhysicalF5=false;
    int supply=-1;
    unsigned seen=0,fanSeen=0;
    bool boosted=false;
    unsigned long long fanQuiet=0;
    unsigned long long quietUntil=0,retryAfter=0;
    void protectionRecoveryState(const char *state) {
        protectionRecovery=state;
        p.fanProtectionRecoveryStatus(state);
    }
    void fail(const char *reason) {
        fault=true; active=false; coldAvailable=false;
        if (!borrowedCold) p.gate(false);
        p.fanState("unconfirmed"); p.state(reason); p.notice("fault");
    }
    bool lostSupplyBeforeWrite() {
        Context fresh{};
        if (!p.read(fresh) || fresh.ac>1 || (p.power() && fresh.ac==supply)) return false;
        fresh.ac=tx.shadow.ac;
        return tx.shadow.matches(fresh);
    }
    bool beforeKey(const char *tag) {
        if (tx.prove(tag) && p.power()) return true;
        if (!lostSupplyBeforeWrite()) { fail("state-changed-before-key"); return false; }
        active=false; handoff=true;
        coldAvailable=false;
        if (!borrowedCold && !p.gate(false)) { fail("release-unconfirmed"); return false; }
        retryAfter=p.ms()+500; p.state("waiting-power"); p.notice("ready"); return false;
    }
    bool select(Mode m) { return tx.move(m) && tx.prove("F1Verified") && p.power(); }
    bool equivalent(Mode a,Mode b) const {
        return a==b || (a!=Mode::unknown && b!=Mode::unknown && tx.t.image(a)==tx.t.image(b));
    }
    bool toggleFan() {
        if (!p.power() || !p.fanToggle(tx.shadow.image.b[0])) return false;
        tx.shadow.image.b[0]^=0x40;
        if (!tx.prove("F1FanVerified") || !p.power()) return false;
        boosted=!boosted; p.fanState(boosted?"on":"auto"); return true;
    }
    bool beginColdLease() {
        if (active) return borrowedCold;
        if (!coldAvailable || supply!=1 || !p.power() || fault) return false;
        Context offered=tx.original;
        if (offered.image==tx.t.coldZen && offered.protect==0x10) {
            coldAvailable=false;
            if (!zenRecoveryOffered) return false;
            zenRecoveryOffered=false;
            if (!tx.coldCandidate() || !offered.matches(tx.original)) {
                p.state("cold-start-shape-unverified"); return false;
            }
            protectionRecoveryState("attempted");
            const auto result=tx.rearmProtection(offered,true);
            if (result!=FanProtectionRecovery::verified) {
                protectionRecoveryUncertain=result!=FanProtectionRecovery::refused;
                protectionRecoveryState(result==FanProtectionRecovery::refused?"refused":
                    result==FanProtectionRecovery::readbackFailed?"readback-failed":"attempted");
                p.state(protectionRecoveryUncertain?"protection-recovery-unconfirmed":"cold-start-lease-refused");
                return false;
            }
            offered.protect=0; // Never restore the OEM bypass when ending our lease.
            protectionRecoveryState("verified");
        }
        if (!tx.beginCold(&offered)) {
            coldAvailable=false;
            if (!fault) p.state(tx.reason());
            return false;
        }
        borrowedCold=true; active=true; handoff=false; coldAvailable=true;
        origin=current=Mode::coldStart;
        boosted=(tx.shadow.image.b[0]&0x40)!=0;
        if (!p.keys(seen,fanSeen)) { fail("counter-unavailable"); return false; }
        p.fanState(boosted?"on":"auto"); p.state("cold-start-ready");
        return true;
    }
    void arm() {
        Mode m=tx.scan(supply,handoff && boosted);
        const bool zenOrigin=tx.captureVerified() && tx.original.image==tx.t.coldZen &&
            tx.original.protect==0x10 && tx.t.mode(tx.original,supply)==Mode::coldStart;
        if (tx.captureVerified() && !zenOrigin) zenRecoveryOffered=false;
        if (protectionRecoveryUncertain) {
            coldAvailable=false;
            p.state("protection-recovery-unconfirmed");
            return;
        }
        if (!protectionRecoveryOpportunityUsed && tx.captureVerified()) {
            // Consume only after a complete stable first-origin capture. A transient
            // power/IOPM read failure can then retry read-only on the next scan.
            const bool initialAcOrigin=initialSupply==1 && !initialSupplyChanged &&
                supply==1 && !handoff;
            if (initialAcOrigin) {
                protectionRecoveryOpportunityUsed=true;
                // Keep the first exact origin eligible for a read-only telemetry retry.
                zenRecoveryOffered=zenOrigin;
            }
            else if (tx.original.protect==0x10 && m!=Mode::coldStart) {
                protectionRecoveryOpportunityUsed=true;
                protectionRecoveryState("refused");
            }
            if (initialAcOrigin && tx.original.protect==0x10 && !zenOrigin && m!=Mode::coldStart) {
                Context candidate{}; bool protectedObserved=false;
                if (tx.protectionRecoveryCandidate(supply,candidate,protectedObserved)) {
                    protectionRecoveryState("attempted");
                    switch (tx.rearmProtection(candidate)) {
                        case FanProtectionRecovery::attempted:
                            protectionRecoveryUncertain=true;
                            protectionRecoveryState("attempted");
                            break;
                        case FanProtectionRecovery::verified:
                            protectionRecoveryState("verified");
                            p.save("F1ProtectionRecoveryInitialOrigin",&candidate);
                            p.save("F1ProtectionRecoveryProtectedOrigin",&candidate);
                            m=tx.scan(supply,handoff && boosted);
                            {
                                Context expected=candidate;
                                expected.protect=0;
                                if (m!=Mode::emptyA0 || !tx.captureVerified() ||
                                    !expected.matches(tx.original)) {
                                    protectionRecoveryUncertain=true;
                                    m=Mode::unknown;
                                }
                            }
                            break;
                        case FanProtectionRecovery::refused:
                            protectionRecoveryState("refused");
                            break;
                        case FanProtectionRecovery::readbackFailed:
                            protectionRecoveryUncertain=true;
                            protectionRecoveryState("readback-failed");
                            break;
                    }
                } else if (protectedObserved || tx.original.protect==0x10) {
                    protectionRecoveryState("refused");
                }
            }
        }
        if (protectionRecoveryUncertain) {
            coldAvailable=false;
            p.state("protection-recovery-unconfirmed");
            return;
        }
        if (m==Mode::unknown) {
            coldAvailable=false;
            if (borrowedCold) { fail("borrowed-state-changed"); return; }
            if (tx.original.ac!=supply || !p.power()) retryAfter=p.ms()+1000;
            p.state(tx.reason()); return;
        }
        if (m==Mode::coldStart) {
            if (borrowedCold && handoff) { fail("borrowed-state-not-resumed"); return; }
            if (tx.original.protect!=0 && !zenRecoveryOffered) {
                coldAvailable=false; p.state("cold-start-lease-refused"); return;
            }
            if (!coldAvailable && !p.keys(seen,fanSeen)) { p.state("counter-unavailable"); return; }
            coldAvailable=true;
            p.state("cold-start-ready");
            return;
        }
        coldAvailable=false;
        if (borrowedCold) { fail("borrowed-state-changed"); return; }
        if (handoff && !equivalent(m,current) && !equivalent(m,origin)) {
            fail("foreign-state-after-power-change"); return;
        }
        tx.pending=tx.cleanup=false; tx.shadow=tx.original;
        if (!p.power()) return;
        if (!p.gate(true)) { fail("arm-not-confirmed"); return; }
        tx.shadow.gate=tx.shadow.gateLo=1;
        if (!tx.prove("F1Armed")) { fail("changed-on-arm"); return; }
        if (!handoff) origin=m;
        current=m; handoff=false;
        if (!p.keys(seen,fanSeen)) { fail("counter-unavailable"); return; }
        active=true; quietUntil=fanQuiet=0; p.fanState(boosted?"on":"auto"); p.state("armed");
    }
public:
    Resident(P &port,const Tables &t):p(port),tx(port,t){}
    bool verifiedActive() const { return active && !fault; }
    bool takeVerifiedPhysicalF5() {
        const bool accepted=verifiedPhysicalF5;
        verifiedPhysicalF5=false;
        return accepted;
    }
    bool coldStartAvailable() const { return coldAvailable && !fault && supply==1 && p.power(); }
    const char *fanProtectionRecovery() const { return protectionRecovery; }
    bool consoleProfile(Mode target) {
        if (target!=Mode::perfLow && target!=Mode::perfMed && target!=Mode::perfHigh &&
            target!=Mode::zen20 && target!=Mode::zen30 && target!=Mode::zen40) return false;
        if (fault || (!active && !beginColdLease()) || !p.power() || !beforeKey("F1ConsoleBefore")) return false;
        if (!select(target)) {
            const bool restored=p.power() && tx.recover(current,"F1ConsoleRecovery");
            if (!restored) fail("console-profile-unconfirmed");
            return false;
        }
        current=target; p.state(name(target)); return true;
    }
    bool consoleBoost(bool on) {
        if (!on && !active && zenRecoveryOffered && coldAvailable && !fault) {
            const Context offered=tx.original;
            if (p.power() && tx.coldCandidate() && offered.matches(tx.original)) return true;
            coldAvailable=zenRecoveryOffered=false;
            p.state("cold-start-shape-unverified");
            return false;
        }
        if (fault || (!active && !beginColdLease()) || !p.power()) return false;
        if (!beforeKey("F1ConsoleBoostBefore")) return false;
        const bool actual=(tx.shadow.image.b[0]&0x40)!=0;
        boosted=actual;
        p.fanState(boosted?"on":"auto");
        if (boosted==on) return true;
        if (!toggleFan() || boosted!=on) {
            fail("console-boost-unconfirmed");
            return false;
        }
        return true;
    }
    Mode profile() const { return current; }
    bool boostEnabled() const { return boosted; }
    void suspend() {
        zenRecoveryOffered=false;
        if (!protectionRecoveryOpportunityUsed) protectionRecoveryOpportunityUsed=true;
        retryAfter=quietUntil=0;
        if (!active) { coldAvailable=false; return; }
        active=false;
        const bool stable=p.power();
        if (borrowedCold) {
            coldAvailable=false;
            if (stable && (!tx.verifyBorrowed() || (boosted && !toggleFan()) || !tx.restoreBorrowed())) {
                fail("restore-unconfirmed"); return;
            }
            if (stable) {
                if (!p.coldRelease()) { fail("borrowed-release-unconfirmed"); return; }
                borrowedCold=false; tx.borrowed=false;
            } else handoff=true;
            p.state(handoff?"waiting-power":"paused");
            return;
        }
        if (stable) {
            if (!tx.prove("F1Leaving") || (boosted && !toggleFan()) || !select(origin)) { fail("restore-unconfirmed"); return; }
        } else handoff=true;
        if (!p.gate(false)) { fail("release-unconfirmed"); return; }
        tx.shadow.gate=tx.shadow.gateLo=0;
        if (stable && !tx.prove("F1Released")) { fail("release-readback-mismatch"); return; }
        p.state(handoff?"waiting-power":"paused");
    }
    void tick(unsigned long long now) {
        verifiedPhysicalF5=false;
        if (fault) return;
        const int next=p.source();
        if (next!=supply) {
            zenRecoveryOffered=false;
            // Do not restore a profile across a supply edge. Re-read under a new gate.
            if (supply<0) initialSupply=next;
            else initialSupplyChanged=true;
            if (active) {
                active=false; handoff=true; coldAvailable=false;
                if (!borrowedCold && !p.gate(false)) { fail("release-unconfirmed"); return; }
            } else coldAvailable=false;
            p.bind(next); supply=next; retryAfter=0; p.state("waiting-power");
        }
        if (supply<0) return;
        if (!active) {
            if (borrowedCold && handoff) {
                if (supply!=1 || !p.power()) return;
                if (!tx.verifyBorrowed()) { fail("borrowed-state-changed"); return; }
                const Mode resumed=tx.t.borrowedMode(tx.shadow);
                if (resumed==Mode::unknown || !p.keys(seen,fanSeen)) { fail("borrowed-state-unconfirmed"); return; }
                current=resumed; active=true; handoff=false; coldAvailable=true;
                p.fanState(boosted?"on":"auto"); p.state(name(current));
                return;
            }
            if (coldAvailable) {
                unsigned n=seen,f=fanSeen;
                if (!p.keys(n,f)) { coldAvailable=false; p.state("counter-unavailable"); return; }
                const bool modeEdge=n-seen==1;
                const bool fanEdge=f-fanSeen==1;
                if (!modeEdge && !fanEdge) {
                    seen=n; fanSeen=f;
                    return;
                }
                const unsigned oldSeen=seen,oldFanSeen=fanSeen;
                if (!beginColdLease()) return;
                // Reuse the ordinary debounce and simultaneous-edge path for
                // the newly observed event, but ignore any pre-baseline count.
                seen=oldSeen; fanSeen=oldFanSeen;
                return;
            }
            if (now>=retryAfter) { retryAfter=now+30000; arm(); }
            return;
        }
        unsigned n=0,f=0;
        if (!p.keys(n,f)) { fail("counter-unavailable"); return; }
        if (f!=fanSeen) {
            const bool accept=f-fanSeen==1 && now>=fanQuiet;
            fanSeen=f; fanQuiet=now+500;
            if (accept) {
                p.notice("fan-pending");
                if (!beforeKey("F1BeforeFan")) return;
                if (!toggleFan()) { fail("fan-toggle-unconfirmed"); return; }
                unsigned unused=0;
                if (!p.keys(unused,fanSeen)) { fail("counter-unavailable"); return; }
                fanQuiet=p.ms()+500; p.notice(boosted?"fan-on":"fan-auto");
                return; // Keep a concurrent F5 edge for the next tick.
            }
        }
        unsigned delta=n-seen; seen=n;
        if (!delta) return;
        bool suppressed=delta!=1 || now<quietUntil;
        quietUntil=now+500;
        if (suppressed) return;
        tx.why="-"; tx.pending=tx.cleanup=false;
        p.notice("pending");
        if (!beforeKey("F1BeforeKey")) return;
        const bool gamingFamily=current==Mode::gaming || current==Mode::perfLow ||
            current==Mode::perfMed || current==Mode::perfHigh;
        Mode dest=gamingFamily?Mode::office:Mode::gaming;
        if (!gamingFamily && (blank(current) || current==Mode::coldStart)) {
            Byte savedFamily=0xff;
            if (p.savedFirmwareFamily(savedFamily))
                dest=savedFamily==1?Mode::office:Mode::gaming;
        }
        // Acquire a blank image through Office before applying a Game target.
        bool ok=(!blank(current) || dest==Mode::office || select(Mode::office)) && select(dest);
        if (!ok) {
            bool restored=p.power() && tx.recover(current,"F1RolledBack");
            if (restored && boosted) restored=toggleFan();
            if (restored && current!=origin) restored=select(origin);
            fail(restored?"switch-failed-restored":"switch-failed-unconfirmed"); return;
        }
        current=dest;
        if (!p.count(seen)) { fail("counter-unavailable"); return; }
        quietUntil=p.ms()+500;
        p.event("F1WorkMs",static_cast<unsigned>(p.ms()-now));
        p.state(name(dest)); p.notice(name(dest));
        verifiedPhysicalF5=true;
    }
};
}
