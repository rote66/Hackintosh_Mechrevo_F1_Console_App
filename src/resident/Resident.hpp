#pragma once
#include "../session/Session.hpp"

namespace f1 {
// All calls are serialized. The firmware event counter lives in AML, not in the EC.
template<class P> class Resident {
    P &p;
    Session<P> tx;
    Mode origin=Mode::unknown, current=Mode::unknown;
    bool active=false, fault=false, handoff=false, borrowedCold=false, coldAvailable=false;
    bool interruptedProfile=false, idleTransfer=false, officeFirst=false, sleepRollback=false;
    enum class SleepStep { none, restore, release, confirm };
    SleepStep sleepStep=SleepStep::none;
    Mode physicalTarget=Mode::unknown;
    unsigned long long physicalStart=0;
    bool protectionRecoveryOpportunityUsed=false;
    bool protectionRecoveryUncertain=false;
    bool zenRecoveryOffered=false, zenOriginEligible=false;
    bool initialSupplyChanged=false;
    bool bootSamplePending=true,wakeSamplePending=false;
    int initialSupply=-1;
    const char *protectionRecovery="idle";
    bool acceptedPhysicalF5=false;
    bool coldKeyPending=false;
    int supply=-1;
    unsigned seen=0,fanSeen=0;
    bool boosted=false;
    enum class FanOp { none,key,console,observe,leave };
    FanOp fanOp=FanOp::none;
    bool fanTarget=false,fanWriteUncertain=false;
    unsigned fanAttempts=0;
    unsigned long long fanQuiet=0;
    unsigned long long quietUntil=0,retryAfter=0;
    void protectionRecoveryState(const char *state) {
        protectionRecovery=state;
        p.fanProtectionRecoveryStatus(state);
    }
    void fail(const char *reason) {
        coldKeyPending=false;
        fanOp=FanOp::none;
        physicalTarget=Mode::unknown; interruptedProfile=idleTransfer=sleepRollback=false;
        fault=true; active=false; coldAvailable=false;
        if (!borrowedCold && sleepStep!=SleepStep::confirm) p.gate(false);
        p.fanState("unconfirmed"); p.state(reason); p.notice("fault");
    }
    bool select(Mode m,bool provenAtEntry=false,bool ordinarySwitch=false) {
        return tx.move(m,provenAtEntry,"F1Verified",ordinarySwitch) && p.power();
    }
    bool profilePowerChanged() {
        Context v{};
        return p.source()!=supply || (p.read(v) && v.ac<=1 && v.ac!=supply);
    }
    bool deferProfile(bool observed=false) {
        if (p.aborted() || (!observed && !profilePowerChanged())) return false;
        // Keep the lease, its original supply, and the two possible last CAS outcomes.
        interruptedProfile=true; active=coldAvailable=false;
        retryAfter=0;
        p.note("power-changed-during-switch");
        p.fanState("unconfirmed");
        if (sleepStep!=SleepStep::none || sleepRollback) p.state("checking-sleep-restore");
        else if (physicalTarget!=Mode::unknown || idleTransfer) p.state("checking-power-transition");
        else {
            p.state("recovering-console-profile");
            p.notice("ready");
        }
        return true;
    }
    bool writePhysicalTarget(bool provenAtEntry=false,bool ordinarySwitch=false) {
        if (officeFirst && !select(Mode::office,provenAtEntry,ordinarySwitch)) return false;
        if (officeFirst) provenAtEntry=true;
        officeFirst=false;
        return select(physicalTarget,provenAtEntry,ordinarySwitch);
    }
    void finishPhysical() {
        if (!p.count(seen)) { fail("counter-unavailable"); return; }
        current=physicalTarget; physicalTarget=Mode::unknown;
        quietUntil=p.ms()+500;
        p.event("F1WorkMs",static_cast<unsigned>(p.ms()-physicalStart));
        p.fanState(boosted?"on":"auto");
        p.state(name(current)); p.notice(name(current));
        acceptedPhysicalF5=true;
    }
    bool stillOn(int next) {
        Context v{};
        return p.source()==next && p.read(v) && v.ac==next;
    }
    bool rebindJournal(int next) {
        if (next<0 || p.aborted()) return false;
        Context fresh{};
        if (!tx.two(fresh,nullptr,"F1InterruptedRead") || fresh.ac!=next || p.source()!=next) return false;
        if (!tx.journalMatches(fresh,fresh.ac)) { fail("switch-recovery-state-not-owned"); return false; }
        if (!p.transferOwner(supply,borrowedCold,boosted,fresh)) {
            if (stillOn(next)) fail("switch-recovery-owner-unconfirmed");
            return false;
        }
        p.bind(next); supply=next;
        tx.original.ac=fresh.ac; tx.shadow=fresh; tx.pending=false;
        if (!p.profileOwner(supply,borrowedCold,boosted)) {
            if (!profilePowerChanged()) fail("switch-recovery-owner-unconfirmed");
            return false;
        }
        return true;
    }
    void resumeInterrupted(int next,unsigned long long now) {
        if (next<0 || now<retryAfter || p.aborted()) return;
        retryAfter=now+300;
        // A completed release has no lease to transfer. Only read its result.
        if (sleepStep==SleepStep::confirm || (sleepStep==SleepStep::release && p.releasedOwner())) {
            sleepStep=SleepStep::confirm;
            confirmSleepRelease(next);
            return;
        }
        if (!rebindJournal(next)) return;
        if (sleepStep!=SleepStep::none) { restoreForSleep(); return; }
        if (physicalTarget!=Mode::unknown || idleTransfer) {
            if (!idleTransfer && !writePhysicalTarget()) {
                if (!profilePowerChanged()) fail("switch-target-unconfirmed");
                return;
            }
            interruptedProfile=false; active=true; coldAvailable=borrowedCold;
            if (idleTransfer) {
                idleTransfer=false; p.fanState(boosted?"on":"auto");
                p.state(current==Mode::coldStart?"cold-start-ready":"armed");
            } else finishPhysical();
            return;
        }
        bool edge=false;
        if (!tx.recover(current,"F1SwitchRestored",&edge) || !p.profileOwner(supply,borrowedCold,boosted)) {
            if (!edge && !profilePowerChanged()) { interruptedProfile=false; fail("switch-recovery-unconfirmed"); }
            return;
        }
        // Discard key presses made while waiting; no physical F5 or EFI receipt for a rollback.
        if (!p.keys(seen,fanSeen)) { interruptedProfile=false; fail("counter-unavailable"); return; }
        const bool leaving=sleepRollback;
        interruptedProfile=sleepRollback=false; active=true; coldAvailable=borrowedCold;
        if (leaving) { suspend(); return; }
        quietUntil=fanQuiet=p.ms()+500;
        p.note("previous-profile-restored"); p.fanState(boosted?"on":"auto");
        p.state(current==Mode::coldStart?"cold-start-ready":"armed");
    }
    bool equivalent(Mode a,Mode b) const {
        return a==b || (a!=Mode::unknown && b!=Mode::unknown && tx.t.image(a)==tx.t.image(b));
    }
    void confirmSleepRelease(int next) {
        Context fresh{},expected=tx.shadow;
        if (!borrowedCold || !tx.original.gate) expected.gate=expected.gateLo=0;
        if (next<0) { deferProfile(true); return; }
        if (!tx.two(fresh,nullptr,"F1Released")) {
            if (!deferProfile()) fail("release-readback-mismatch");
            return;
        }
        if (fresh.ac!=next || p.source()!=next) { deferProfile(true); return; }
        expected.ac=fresh.ac;
        const bool strict=borrowedCold || next!=supply || interruptedProfile;
        if (!expected.matches(fresh) ||
            !(strict?p.borrowedMarks(fresh,"F1Released"):tx.verifiedMarks(fresh,"F1Released")) || !p.releasedOwner()) {
            if (!stillOn(next) && deferProfile(true)) return;
            fail("release-readback-mismatch"); return;
        }
        sleepStep=SleepStep::none;
        interruptedProfile=sleepRollback=handoff=borrowedCold=tx.borrowed=false;
        active=coldAvailable=false; retryAfter=0; p.state("paused");
    }
    void restoreForSleep() {
        active=coldAvailable=false;
        if (sleepStep==SleepStep::restore) {
            const bool ok=borrowedCold?tx.restoreBorrowed():(tx.prove("F1Leaving") && select(origin));
            if (!ok) {
                if (!deferProfile()) fail("restore-unconfirmed");
                return;
            }
            sleepStep=SleepStep::release;
        }
        if (!(borrowedCold?p.coldRelease():p.gate(false))) {
            if (!deferProfile()) fail(borrowedCold?"borrowed-release-unconfirmed":"release-unconfirmed");
            return;
        }
        sleepStep=SleepStep::confirm;
        confirmSleepRelease(p.source());
    }
    bool finishFan(bool applied) {
        const auto op=fanOp;
        fanOp=FanOp::none; fanWriteUncertain=false;
        active=true; coldAvailable=borrowedCold;
        p.fanState(boosted?"on":"auto");
        p.state(current==Mode::coldStart?"cold-start-ready":blank(current)?"armed":name(current));
        if (op==FanOp::key) p.notice(applied?(boosted?"fan-on":"fan-auto"):"ready");
        return applied;
    }
    bool writeFan(int next,const Context &fresh) {
        if (!p.power() || p.aborted()) return false;
        ++fanAttempts; fanWriteUncertain=true;
        if (p.fanToggle(fresh.image.b[0])) {
            tx.shadow.image.b[0]^=0x40;
            if (tx.prove("F1FanVerified") && p.profileOwner(next,borrowedCold,fanTarget)) {
                boosted=fanTarget; return finishFan(true);
            }
            tx.shadow=fresh;
        }
        p.note("fan-write-awaiting-readback"); return false;
    }
    bool advanceFan(int next,unsigned long long now) {
        if (next<0 || now<retryAfter || p.aborted()) return false;
        retryAfter=now+500;
        Context fresh{};
        if (!tx.two(fresh,nullptr,"F1FanRead") || fresh.ac!=next || p.source()!=next) return false;
        Context expected=tx.shadow; expected.ac=fresh.ac;
        if (!expected.matches(fresh)) {
            expected.image.b[0]^=0x40;
            if (!fanWriteUncertain || !expected.matches(fresh)) {
                fail("fan-state-not-owned"); return false;
            }
        }
        const bool observed=(fresh.image.b[0]&0x40)!=0;
        // XFER verifies the full image, both MARKs, the existing lease, and
        // AML's last attempted selector. Neither RPM nor a lone bit is proof.
        if (!p.transferOwner(supply,borrowedCold,observed,fresh)) {
            p.note("fan-ownership-not-yet-verified"); return false;
        }
        p.bind(next); supply=next; tx.original.ac=fresh.ac;
        tx.shadow=fresh; boosted=observed; fanWriteUncertain=false;
        if (!p.profileOwner(next,borrowedCold,observed)) return false;
        if (observed==fanTarget || fanOp==FanOp::observe) {
            p.note(observed==fanTarget?"fan-target-confirmed-after-readback":"fan-command-not-applied");
            return finishFan(observed==fanTarget);
        }
        if (fanAttempts>=2) {
            p.note("fan-command-not-applied");
            return finishFan(false);
        }
        return writeFan(next,fresh);
    }
    bool requestFan(bool on,FanOp op) {
        fanOp=op; fanTarget=on; fanAttempts=0; fanWriteUncertain=false;
        active=coldAvailable=false; retryAfter=0;
        p.fanState("unconfirmed"); p.state("checking-fan-transition");
        if (p.power() && tx.prove("F1BeforeFan") && p.profileOwner(supply,borrowedCold,boosted)) {
            if (boosted==on) return finishFan(true);
            const Context before=tx.shadow;
            return writeFan(supply,before);
        }
        return advanceFan(p.source(),p.ms());
    }
    bool beginColdLease() {
        if (active) return borrowedCold;
        if (!coldAvailable || supply<0 || !p.power() || fault) return false;
        Context offered=tx.original;
        if (offered.image==tx.t.coldZen && offered.protect==0x10) {
            coldAvailable=false;
            if (supply!=1 || !zenRecoveryOffered) return false;
            zenRecoveryOffered=zenOriginEligible=false;
            if (!tx.coldCandidate(supply) || !offered.matches(tx.original)) {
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
        if (!tx.beginCold(&offered,supply)) {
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
        if (tx.captureVerified() && (bootSamplePending || wakeSamplePending)) {
            p.save(wakeSamplePending?"F1WakeScan":"F1BootScan",&tx.original);
            bootSamplePending=wakeSamplePending=false;
        }
        // A supply change or sleep invalidates the offer, not the identity
        // of an untouched first AC origin. Only re-offer after a fresh scan
        // on AC, with the full ZRDY proof. Never retry a recovery attempt.
        const bool sameZen=tx.captureVerified() && tx.original.image==tx.t.coldZen &&
            tx.original.protect==0x10 && tx.original.gate==1 && !tx.original.ram && !tx.original.ramHi;
        if (tx.captureVerified() && !sameZen) zenOriginEligible=false;
        zenRecoveryOffered=false;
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
                zenOriginEligible=sameZen;
            }
            else if (tx.original.protect==0x10 && m!=Mode::coldStart) {
                protectionRecoveryOpportunityUsed=true;
                protectionRecoveryState("refused");
            }
            if (initialAcOrigin && tx.original.protect==0x10 && !sameZen && m!=Mode::coldStart) {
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
            zenRecoveryOffered=zenOriginEligible && sameZen && supply==1;
            if (borrowedCold && handoff) { fail("borrowed-state-not-resumed"); return; }
            if (tx.original.protect!=0 && !zenRecoveryOffered) {
                coldAvailable=false; p.state("cold-start-lease-refused"); return;
            }
            if (!coldAvailable && !p.keys(seen,fanSeen)) { p.state("counter-unavailable"); return; }
            current=Mode::unknown; // The restored blank is not the last applied preset.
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
    bool hasQueuedModeKey() const { return coldKeyPending && verifiedActive() && fanOp==FanOp::none; }
    bool takeAcceptedPhysicalF5() {
        const bool accepted=acceptedPhysicalF5;
        acceptedPhysicalF5=false;
        return accepted;
    }
    bool coldStartAvailable() const { return coldAvailable && !fault && supply>=0 && p.power(); }
    const char *fanProtectionRecovery() const { return protectionRecovery; }
    bool consoleProfile(Mode target) {
        if (target!=Mode::perfLow && target!=Mode::perfMed && target!=Mode::perfHigh &&
            target!=Mode::zen20 && target!=Mode::zen30 && target!=Mode::zen40) return false;
        if (fault || p.aborted() || (!active && !beginColdLease())) return false;
        const bool changing=!equivalent(target,current);
        const bool direct=tx.oemReady();
        const bool ready=(direct || tx.prove("F1ConsoleBefore",true)) && p.power();
        bool applied=ready && (direct?tx.oemSelect(target):(!changing || select(target,true,changing)));
        if (!applied && profilePowerChanged()) {
            // One synchronous continuation. A command already reported failed can only roll back.
            if (!rebindJournal(p.source())) {
                if (!fault) deferProfile(true);
                return false;
            }
            applied=select(target);
        } else if (!ready) { fail("state-changed-before-key"); return false; }
        if (!applied) {
            if (deferProfile()) return false;
            bool edge=false;
            const bool restored=p.power() && tx.recover(current,"F1ConsoleRecovery",&edge);
            if (!restored && deferProfile(edge)) return false;
            if (!restored) fail("console-profile-unconfirmed");
            return false;
        }
        current=target; p.state(name(target)); return true;
    }
    bool consoleBoost(bool on) {
        if (!on && fanOp!=FanOp::none && fanOp!=FanOp::leave && !fault) {
            // An explicit Off supersedes a pending On, never its ownership proof.
            fanTarget=false; fanOp=FanOp::console; fanAttempts=0; retryAfter=0;
            const bool ok=advanceFan(p.source(),p.ms());
            if (fanOp==FanOp::console) fanOp=FanOp::observe;
            return ok;
        }
        if (!on && !active && coldAvailable && !fault &&
            (zenRecoveryOffered || !tx.original.gate || tx.original.ram)) {
            const Context offered=tx.original;
            if (p.power() && tx.coldCandidate(supply) && offered.matches(tx.original)) return true;
            coldAvailable=zenRecoveryOffered=zenOriginEligible=false;
            p.state("cold-start-shape-unverified");
            return false;
        }
        if (fault || (!active && !beginColdLease())) return false;
        const bool ok=requestFan(on,FanOp::console);
        // A synchronous console failure may have written. Verify its outcome
        // later but never issue a new write for a command reported as failed.
        if (fanOp==FanOp::console) fanOp=FanOp::observe;
        return ok;
    }
    Mode profile() const { return current; }
    bool boostEnabled() const { return boosted; }
    void stop() {
        suspend();
        if (interruptedProfile && !borrowedCold) p.gate(false);
    }
    void suspend() {
        if (coldKeyPending) { coldKeyPending=false; p.notice("ready"); }
        bootSamplePending=false; wakeSamplePending=true;
        // Never replay a physical key across sleep. An interrupted journal can
        // still restore the last completed profile via the non-key recovery.
        physicalTarget=Mode::unknown; idleTransfer=false;
        p.clearWakeSample();
        zenRecoveryOffered=false;
        if (!protectionRecoveryOpportunityUsed) protectionRecoveryOpportunityUsed=true;
        retryAfter=quietUntil=0;
        if (fanOp!=FanOp::none) {
            fanOp=FanOp::leave; fanTarget=false; fanAttempts=0;
            advanceFan(p.source(),p.ms());
            if (!active || boosted) return;
        }
        if (interruptedProfile) {
            sleepRollback=true;
            resumeInterrupted(p.source(),p.ms());
            return;
        }
        if (!active) { coldAvailable=false; return; }
        if (boosted && !requestFan(false,FanOp::leave)) return;
        active=false;
        const bool stable=p.power();
        if (stable || !borrowedCold) {
            sleepStep=SleepStep::restore;
            if (!stable) { deferProfile(true); return; }
            restoreForSleep(); return;
        }
        handoff=true; coldAvailable=false;
        p.state("waiting-power");
    }
    void tick(unsigned long long now) {
        acceptedPhysicalF5=false;
        if (fault) { unsigned n=0,f=0; p.keys(n,f); return; }
        const int next=p.source();
        if (fanOp!=FanOp::none) {
            const bool leaving=fanOp==FanOp::leave;
            if (fanOp==FanOp::key) {
                unsigned n=0,f=0;
                if (p.keys(n,f) && f!=fanSeen) {
                    if (f-fanSeen==1 && now>=fanQuiet) {
                        // Keep a distinct second F4 (often "turn it off").
                        fanTarget=!fanTarget; fanOp=FanOp::key; fanAttempts=0;
                        fanQuiet=now+500;
                    }
                    fanSeen=f;
                }
            }
            advanceFan(next,now);
            if (leaving && active && !boosted) suspend();
            return; // Do not consume the separate F5 counter.
        }
        if (interruptedProfile) {
            const bool idle=idleTransfer;
            resumeInterrupted(next,now);
            if (!idle || !active) return;
        }
        if (next!=supply) {
            zenRecoveryOffered=false;
            if (supply<0) initialSupply=next;
            else initialSupplyChanged=true;
            if (active) {
                idleTransfer=true;
                if (!deferProfile(true)) { fail("power-transition-unconfirmed"); return; }
                resumeInterrupted(next,now);
                if (!active) return;
            } else {
                coldAvailable=false;
                p.bind(next); supply=next; retryAfter=0; p.state("waiting-power");
            }
        }
        if (supply<0) return;
        if (!active) {
            if (borrowedCold && handoff) {
                Context fresh{},expected=tx.shadow;
                if (!p.power() || !tx.two(fresh) || fresh.ac!=supply || !p.power()) return;
                expected.ac=fresh.ac;
                if (!expected.matches(fresh)) { fail("borrowed-state-changed"); return; }
                if (!p.transferOwner(tx.shadow.ac,true,boosted,fresh)) {
                    if (stillOn(supply)) fail("borrowed-state-unconfirmed");
                    return;
                }
                tx.shadow=fresh; tx.original.ac=fresh.ac;
                if (!p.profileOwner(supply,true,boosted)) return;
                Context held=tx.original;
                held.gate=held.gateLo=1;
                const Mode resumed=current==Mode::coldStart && held.matches(tx.shadow)?
                    Mode::coldStart:tx.t.borrowedMode(tx.shadow);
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
                if (modeEdge && f==fanSeen && now>=quietUntil) {
                    coldKeyPending=true; physicalStart=now; p.notice("pending");
                }
                if (!beginColdLease()) {
                    if (coldKeyPending) { coldKeyPending=false; p.notice("ready"); }
                    return;
                }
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
                requestFan(!boosted,FanOp::key);
                return; // Keep a concurrent F5 edge for the next tick.
            }
        }
        unsigned delta=n-seen; seen=n;
        if (!delta) {
            if (coldKeyPending) { coldKeyPending=false; p.notice("ready"); }
            return;
        }
        bool suppressed=delta!=1 || now<quietUntil;
        quietUntil=now+500;
        if (suppressed) {
            if (coldKeyPending) { coldKeyPending=false; p.notice("ready"); }
            return;
        }
        tx.why="-"; tx.pending=tx.cleanup=false;
        if (!coldKeyPending) { physicalStart=now; p.notice("pending"); }
        coldKeyPending=false;
        const bool retained=current==Mode::coldStart && tx.original.ram==4;
        const bool gamingFamily=(retained && tx.original.image.b[0]==0) ||
            current==Mode::gaming || current==Mode::perfLow ||
            current==Mode::perfMed || current==Mode::perfHigh;
        Mode dest=gamingFamily?Mode::office:Mode::gaming;
        if (!gamingFamily && !retained && (blank(current) || current==Mode::coldStart)) {
            Byte savedFamily=0xff;
            if (p.savedFirmwareFamily(savedFamily))
                dest=savedFamily==1?Mode::office:Mode::gaming;
        }
        // Acquire a blank image through Office before applying a Game target.
        physicalTarget=dest;
        officeFirst=blank(current) && dest!=Mode::office;
        const bool direct=tx.oemReady();
        if ((!direct && !tx.prove("F1BeforeKey",true)) || !p.power()) {
            if (!deferProfile()) fail("state-changed-before-key");
            return;
        }
        if (!(direct?tx.oemSelect(physicalTarget):writePhysicalTarget(true,true))) {
            if (deferProfile()) return;
            bool edge=false;
            bool restored=p.power() && tx.recover(current,"F1RolledBack",&edge);
            if (!restored && deferProfile(edge)) return;
            if (restored && boosted) {
                // F5 did not apply. The previous profile and independent F4
                // override are both verified; keep Off available to the user.
                if (!p.profileOwner(supply,borrowedCold,true)) {
                    if (!deferProfile()) fail("switch-recovery-owner-unconfirmed");
                    return;
                }
                physicalTarget=Mode::unknown;
                p.note("profile-not-applied-fan-unchanged"); p.notice("ready"); return;
            }
            if (restored && current!=origin) restored=select(origin);
            if (restored && borrowedCold) {
                // A fault latches this resident, so there may be no later
                // suspend to relinquish the lease or close a gate we opened.
                Context released{};
                restored=tx.restoreBorrowed() && p.coldRelease() && p.releasedOwner() &&
                    tx.two(released,nullptr,"F1Released") && tx.original.matches(released) &&
                    p.borrowedMarks(released,"F1Released");
            }
            fail(restored?"switch-failed-restored":"switch-failed-unconfirmed"); return;
        }
        finishPhysical();
    }
};
}
