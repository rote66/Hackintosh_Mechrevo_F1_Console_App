#include "../src/session/Session.hpp"
#include "../src/resident/Resident.hpp"
#include "../src/resident/Touchpad.hpp"
#include "../src/resident/AppGrant.hpp"
#include <algorithm>
#include <cassert>
#include <cstdio>
#include <cstring>
#include <stdint.h>
#include <map>
#include <string>
#include <vector>
using namespace f1;
struct TaskMock {
    using Task=int*;
    static void retain(Task t){++*t;}
    static void release(Task t){assert(*t>0);--*t;}
};
static void testAppGrant(){
    AppGrant<TaskMock> g; int ui=0,other=0;
    unsigned old=g.prepare(&ui);
    assert(g.check(&ui,old) && !g.check(&other,old) && !g.grant(old,false));
    unsigned next=g.prepare(&other);
    assert(!g.check(&ui,next) && !g.grant(old,true) && !g.allows(&other));
    unsigned valid=g.prepare(&ui);
    assert(!g.grant(next,true) && g.check(&ui,valid) && g.grant(valid,true));
    assert(!g.grant(valid,true) && g.allows(&ui) && !g.allows(&other));
    g.prepare(&other); g.close(&other);
    assert(!other && ui==1 && g.allows(&ui));
    g.close(&ui); assert(!ui && !g.allows(&ui));
    valid=g.prepare(&other); assert(g.grant(valid,true)); g.prepare(&ui);
    g.clear(); assert(!ui && !other && !g.allows(&other));
}
struct PadMock {
    bool enabled=true,lit=false,ledOK=true,found=true,canRead=true,setOK=true;
    unsigned sets=0;
    std::string result;
    bool padOpen(){return found;}
    void padClose(){}
    bool padRead(bool &v){v=enabled;return canRead;}
    bool padSet(bool v){++sets;if(setOK)enabled=v;return setOK;}
    bool padLED(bool v){if(ledOK)lit=v;return ledOK;}
    void padNotice(const char *v){result=v;}
};
static void testPad() {
    for (unsigned id:{0,7}) for (unsigned state:{0,1,2,3,255}) for(bool lit:{true,false}) {
        unsigned current=state,writes=0;
        auto get=[&](Byte *b){b[0]=id;b[1]=current;return true;};
        auto put=[&](Byte *b){assert(b[0]==7);++writes;current=b[1];return true;};
        bool valid=id==7 && (state==0 || state==3);
        assert(pixartLamp(lit,get,put)==valid);
        assert(writes==(valid && state!=(lit?0u:3u)?1u:0u));
    }
    assert(!pixartLamp(true,[](Byte *b){b[0]=7;b[1]=3;return true;},[](Byte*){return true;}));
    PadMock p; Touchpad<PadMock> t(p); t.tick(0);t.tick(4);
    assert(!p.enabled && p.lit && p.result=="pad-off");
    t.tick(4);t.tick(10);assert(!p.enabled && p.sets==1);
    t.tick(12);assert(p.enabled && !p.lit && p.result=="pad-on");
    t.tick(20);assert(p.enabled && p.sets==2);
    p.ledOK=false;t.tick(24);assert(p.enabled && !p.lit && p.result=="pad-error");
    p.ledOK=true;t.tick(30);assert(!p.enabled && p.lit);
    t.suspend();assert(p.enabled && !p.lit); t.tick(32);assert(p.enabled);
    p.found=false;t.tick(36);assert(p.enabled && p.result=="pad-error");
    p.found=true;p.canRead=false;auto n=p.sets;t.tick(40);assert(p.sets==n);
    p.canRead=true;p.setOK=false;t.tick(44);assert(p.enabled && !p.lit && p.result=="pad-error");
    PadMock foreign;foreign.enabled=false; Touchpad<PadMock> b(foreign);b.tick(0);b.tick(6);b.suspend();
    assert(!foreign.enabled && foreign.sets==0);
    puts("PASS: touchpad toggle, absolute state, repeated/missed events, LED failure, sleep recovery and missing device");
}
struct Mock {
    Tables t;
    Mode initial;
    Context x{}, start{};
    Image borrowedOrigin{};
    Byte restoreGate=1,restoreRam=0,restoreHigh=0;
    std::string phaseName, missed, corrupt, finalReason, badMarks;
    std::string lastState, lastNotice;
    unsigned notices=0;
    std::map<std::string,Context> logs;
    unsigned time=0,n=3, calls=0, arms=0, releases=0,failAt=0;
    bool token=false, ac=true, cancelled=false, loseReply=false, race=false, lostArm=false, stuck=false;
    bool firmwareFamilyReadable=true;
    uint8_t firmwareFamily=2;
    unsigned firmwareFamilyReads=0;
    bool fanFailure=false, fanMutateOnFailure=false;
    int fanEdge=0; // 1 before write, 2 after with lost reply, 3 after with reply
    bool coldOwner=false, coldLeaseFailure=false, coldCheckFailure=false, coldReleaseFailure=false, flipColdBeforeLease=false;
    bool foreignOnPartialRam=false, invalidRamPairOnPartial=false;
    unsigned coldStarts=0,coldChecks=0,coldReleases=0;
    std::string badColdMark,badMarkerHigh;
    bool fixedMarkersEnabled=false;
    Markers fixedMarkers{};
    unsigned recoveryCalls=0,recoveryWrites=0,readCalls=0,badReadCall=0,badReadByte=0;
    unsigned borrowedReads=0,waitMs=0;
    unsigned readCost=0,markCost=0,hostWakeChecks=0,markCalls=0;
    unsigned snapshotCalls=0,badSnapshotCall=0,badSnapshotByte=0,witnessCalls=0,badWitnessCall=0,badWitnessByte=0;
    bool noSnapshot=false,nonzeroF10=false,noWitness=false;
    std::vector<unsigned> casOrder;
    std::map<std::string,unsigned> markTimes;
    std::vector<unsigned> readStarts,markStarts;
    unsigned driftAfterCurveWrite=0;
    std::string unstableMark;
    std::string recoveryStatus="idle";
    bool recoveryRefuse=false,recoveryReadbackFailure=false,recoveryReplyLost=false;
    bool recoveryReassert=false,recoveryChangeAfterProof=false;
    bool zenTelemetry=false,zenReceipt=false;
    bool unstableFirstPair=false,unstablePairUsed=false,driftBeforeRecoveryCapture=false;
    int extra=0;
    Mock(const Tables &tables,Mode m,bool selector00=false):t(tables),initial(m) {
        const bool cold=m==Mode::coldStart;
        borrowedOrigin=cold?(selector00?t.coldStart00:t.coldStart):t.image(m);
        x.board=0x12; x.cap=0x6c; x.ac=1; x.ram=x.ramLo=(blank(m)||cold)?0:4;
        x.ramHi=(cold||m==Mode::empty00||m==Mode::emptyA0)?0:0x22;
        x.gate=x.gateLo=cold?1:0; x.gateHi=0x22; x.image=borrowedOrigin; start=x;
    }
    int bound=1,amlSource=-1;
    bool unknownPower=false;
    unsigned powerEdgeAt=0, started=0;
    bool edgeAfterWrite=false,edgeReply=false,ecOnly=false,ownerLost=false;
    int releaseEdge=0;
    void flipSupply() { x.ac^=1; if (!ecOnly) ac=x.ac!=0; }
    int source() { return unknownPower?-1:(ac?1:0); }
    void bind(int value) { bound=value; }
    bool power() { return bound>=0 && source()==bound; }
    bool savedFirmwareFamily(uint8_t &value) {
        ++firmwareFamilyReads;
        if (!firmwareFamilyReadable) return false;
        value=firmwareFamily; return true;
    }
    bool aborted() { return cancelled; }
    unsigned ms() { return time; }
    void delay(unsigned d) {
        waitMs+=d;
        time+=d;
        if (d!=200 || !token || phaseName==missed) return;
        token=false;
        if (corrupt=="DC") ac=false,x.ac=0;
        else if (corrupt=="foreign") x.image.b[0]=0x40;
        else if (corrupt=="cancel") cancelled=true;
        else n+=1+extra;
    }
    void save(const char *s,const Context *data) { if (data) logs[s]=*data; }
    void clearWakeSample() { logs.erase("F1WakeScan"); }
    void saveMarks(const char *,const Markers *) {}
    void saveSwitchWitness(const char *,const SwitchWitness *) {}
    bool readSwitchWitness(SwitchWitness &out,const char *tag) {
        ++witnessCalls;
        if (noWitness) return false;
        auto m=sampleMarkers(x,tag);
        const unsigned offsets[]={2,3,4,5,6,7,10,11};
        for (unsigned i=0;i<8;++i) out.b[i]=m.b[offsets[i]];
        if (witnessCalls==badWitnessCall) out.b[badWitnessByte]^=1;
        if (unstableMark==tag) { out.b[1]^=1; unstableMark.clear(); }
        return true;
    }
    bool readMark(Markers &out,const char *tag) {
        ++markCalls; markTimes[tag]=time;
        if (markCost) { markStarts.push_back(time); time+=markCost; }
        out=sampleMarkers(x,tag);
        if (unstableMark==tag) { out.b[3]^=1; unstableMark.clear(); }
        return true;
    }
    void event(const char *,unsigned) {}
    void phase(const char *s) { phaseName=s; token=phaseName=="press-1" || phaseName=="press-2"; }
    void note(const char *s) { finalReason=s; }
    void state(const char *s) { lastState=s; }
    void notice(const char *s) { lastNotice=s; if (lastNotice=="pending") ++started; else ++notices; }
    bool read(Context &v) {
        if (readCost) { readStarts.push_back(time); time+=readCost; }
        ++readCalls;
        if (driftBeforeRecoveryCapture && readCalls==3) x.image.b[20]^=1;
        if (recoveryChangeAfterProof && recoveryCalls==1 && recoveryWrites==1 && readCalls==8)
            x.image.b[20]^=1;
        if (unstableFirstPair && !unstablePairUsed && readCalls==2) {
            x.image.b[49]^=1; v=x; x.image.b[49]^=1; unstablePairUsed=true;
            return true;
        }
        v=x;
        if (readCalls==badReadCall) reinterpret_cast<Byte*>(&v)[badReadByte]^=1;
        return true;
    }
    bool recoverFanProtection(unsigned &result) {
        ++recoveryCalls;
        if (recoveryReplyLost) { x.protect=0; ++recoveryWrites; return false; }
        if (recoveryRefuse || x.protect!=0x10 || x.board!=0x12 || x.cap!=0x6c ||
            x.ac!=1 || x.gate!=0 || x.gateLo!=0 || x.gateHi!=0x22 || x.ram!=0 ||
            x.ramLo!=0 || x.ramHi!=0 || !(x.image==t.emptyA0) || !power()) {
            result=0; return true;
        }
        ++recoveryWrites;
        if (recoveryReadbackFailure) { result=2; return true; }
        x.protect=recoveryReassert?0x10:0;
        result=1; return true;
    }
    void fanProtectionRecoveryStatus(const char *status) { recoveryStatus=status; }
    bool zenReady() {
        return zenTelemetry && !coldOwner && power() && x.ac==1 && x.gate==1 && x.ram==0 &&
            x.ramHi==0 && x.paired() && x.image==t.coldZen &&
            ((x.protect==0x10 && !recoveryWrites) || (x.protect==0 && zenReceipt));
    }
    bool wakeReady(const Image &v) {
        ++hostWakeChecks;
        const bool legacy=v==t.coldStart || v==t.coldStart00;
        return (legacy || zenTelemetry) && !coldOwner && power() && t.cleanColdContext(x,bound) &&
            x.image==v && (!recoveryCalls || zenReceipt || recoveryWrites==0);
    }
    bool recoverZenProtection(unsigned &result) {
        ++recoveryCalls;
        if (!zenReady() || x.protect!=0x10 || recoveryRefuse) { result=0; return true; }
        ++recoveryWrites;
        if (!recoveryReassert) x.protect=0;
        if (recoveryReplyLost) return false;
        if (recoveryReadbackFailure || recoveryReassert) { result=2; return true; }
        zenReceipt=true; result=1; return true;
    }
    bool borrowedRead(Context &v) { ++borrowedReads; v=x; return true; }
    bool switchSnapshot(SwitchSnapshot &v) {
        ++snapshotCalls;
        if (noSnapshot) return false;
        memcpy(v.raw,x.image.b,19); v.raw[19]=nonzeroF10;
        memcpy(v.raw+20,x.image.b+19,31);
        v.raw[51]=x.gate; v.raw[52]=x.protect; v.raw[53]=x.ram;
        if (snapshotCalls==badSnapshotCall) v.raw[badSnapshotByte]^=1;
        return true;
    }
    Markers sampleMarkers(const Context &v,const char *tag) {
        Markers m{{v.board,v.gate,v.image.b[0],v.cap,v.image.b[1],v.image.b[2],v.image.b[2],0,
                   v.image.b[3],v.image.b[4],v.image.b[49],0}};
        if (fixedMarkersEnabled) m=fixedMarkers;
        if (badMarks==tag) m.b[0]=0;
        if (badMarkerHigh==tag) m.b[3]^=1;
        return m;
    }
    bool marks(const Context &v,const char *tag) { waitMs+=120; return sampleMarkers(v,tag).matches(v); }
    bool borrowedMarks(const Context &v,const char *tag) { waitMs+=120; return sampleMarkers(v,tag).borrowedMatches(v); }
    bool a0Marks(const Context &v,const char *tag) { waitMs+=120; return sampleMarkers(v,tag).a0BlankMatches(v); }
    bool coldMarks(const Context &v,const char *tag) {
        const auto m=sampleMarkers(v,tag);
        return badColdMark!=tag && m.matches(v) && m.coldMatches(v.image);
    }
    bool coldLease(const Image &offered) {
        ++coldStarts;
        if (flipColdBeforeLease) x.image.b[0]^=0x80;
        if (coldLeaseFailure || !(offered==borrowedOrigin) || x.protect!=0 ||
            x.gate!=1 || x.ram!=0 || !(x.image==borrowedOrigin) || x.ac!=bound || !power()) return false;
        restoreGate=1; restoreRam=restoreHigh=0;
        amlSource=bound; coldOwner=true; return true;
    }
    bool retainedOrigin(const Context &v,bool acquire) {
        if (!zenTelemetry || coldOwner || amlSource!=-1 || nonzeroF10 || noSnapshot ||
            !power() || !x.matches(v) || v.ac!=bound || v.protect || v.gate>1) return false;
        if (!acquire) return true;
        ++coldStarts;
        if (coldLeaseFailure || flipColdBeforeLease) return false;
        restoreGate=v.gate; restoreRam=v.ram; restoreHigh=v.ramHi; borrowedOrigin=v.image;
        if (!restoreGate && !gate(true)) { gate(false); return false; }
        amlSource=bound; coldOwner=true;
        return true;
    }
    bool borrowedCheck() {
        ++coldChecks;
        return coldOwner && !coldCheckFailure && x.gate==1 && x.protect==0 && power();
    }
    bool profileOwner(int source,bool borrowed,bool boost) {
        return !ownerLost && amlSource==source && power() && x.ac==source && x.gate==1 && coldOwner==borrowed &&
            ((x.image.b[0]&0x40)!=0)==boost && (!borrowed || borrowedCheck());
    }
    bool transferOwner(int previous,bool borrowed,bool boost,const Context &actual) {
        if (ownerLost || (amlSource!=previous && amlSource!=actual.ac) || x.ac!=source() ||
            !actual.matches(x) || !x.paired() || x.gate!=1 || x.protect || coldOwner!=borrowed ||
            ((x.image.b[0]&0x40)!=0)!=boost || (borrowed && coldCheckFailure) ||
            !borrowedMarks(x,"F1Transfer")) return false;
        amlSource=x.ac; return true;
    }
    bool coldRelease() {
        ++coldReleases;
        int edge=releaseEdge; releaseEdge=0;
        if (edge==1) { flipSupply(); return false; }
        if (coldReleaseFailure || !coldOwner || x.gate!=1 || x.ram!=restoreRam ||
            x.ramHi!=restoreHigh || !(x.image==borrowedOrigin)) return false;
        if (!restoreGate && !gate(false)) return false;
        coldOwner=false; amlSource=-1;
        if (edge) flipSupply();
        return edge!=2;
    }
    bool releasedOwner() { return amlSource==-1 && !coldOwner && !ownerLost; }
    bool gate(bool on) {
        if (on) { ++arms; amlSource=bound; assert(x.gate==0); }
        else {
            ++releases; if (stuck) return false;
            int edge=releaseEdge; releaseEdge=0;
            if (edge==1) { flipSupply(); return false; }
            amlSource=-1; x.gate=x.gateLo=0;
            if (edge) flipSupply();
            return edge!=2;
        }
        x.gate=x.gateLo=on; return !on || !lostArm;
    }
    bool count(unsigned &v) { v=n; return true; }
    unsigned fn=0,fanWrites=0,ramEnables=0,selectorCas=0,raises=0,gameEnables=0;
    unsigned oemCalls=0;
    bool missingCursor=false;
    bool oemPreset(unsigned id,unsigned source,unsigned selector,bool borrowed,unsigned &attempted) {
        ++oemCalls; attempted=0;
        if (id>5 || source!=x.ac || !profileOwner(source,borrowed,(selector&64)!=0) ||
            x.protect || x.ram!=4 || x.image.b[0]!=selector || nonzeroF10) return false;
        const Mode modes[]={Mode::perfLow,Mode::perfMed,Mode::perfHigh,Mode::zen20,Mode::zen30,Mode::zen40};
        auto dst=t.image(modes[id]); dst.b[0]|=selector&64;
        std::vector<unsigned> order{0};
        for (unsigned row=0;row<16;++row) {
            order.push_back(3+row);
            if (row<15) order.push_back(19+row);
            order.push_back(34+row);
        }
        order.push_back(1); order.push_back(2);
        for (auto i:order) {
            ++calls;
            if (calls==powerEdgeAt && !edgeAfterWrite) { flipSupply(); return false; }
            ++attempted;
            if (calls==failAt && !loseReply) { if (missingCursor) attempted=~0u; return false; }
            casOrder.push_back(i); x.image.b[i]=dst.b[i];
            if (calls==powerEdgeAt) { flipSupply(); return false; }
            if (calls==failAt) { if (missingCursor) attempted=~0u; return false; }
        }
        return true;
    }
    std::string fan;
    bool keys(unsigned &v,unsigned &f) { v=n; f=fn; return true; }
    void fanState(const char *s) { fan=s; }
    bool fanToggle(unsigned old) {
        assert(power() && x.gate==1 && x.image.b[0]==old);
        if (fanEdge) {
            const int at=fanEdge; fanEdge=0;
            if (at!=1) { ++fanWrites; x.image.b[0]^=0x40; }
            flipSupply(); return at==3;
        }
        if (fanFailure) {
            if (fanMutateOnFailure) x.image.b[0]^=0x40;
            ++fanWrites; return false;
        }
        x.image.b[0]^=0x40; ++fanWrites; return true;
    }
    bool cas(unsigned i,Byte a,Byte b) {
        casOrder.push_back(i);
        ++calls; assert(i<=50 && a!=b && x.gate==1 && power());
        if (i==50) ++selectorCas;
        if ((i==1 || i==2) && b>a) ++raises;
        if (powerEdgeAt==calls && !edgeAfterWrite) { flipSupply(); return false; }
        bool fault=calls==failAt;
        if (fault && race) { x.image.b[0]=0x40; return false; }
        if (fault && !loseReply) return false;
        if (i==50) {
            assert(a==x.ram && b==(a^4));
            if (b) {
                ++ramEnables;
                Image base=x.image; base.b[0]&=0xbf; base.b[1]=base.b[2]=0;
                auto curve=[&](Image v) { v.b[0]&=0xbf; v.b[1]=v.b[2]=0; return v; };
                if (base==curve(t.gaming)) ++gameEnables;
                assert(base==curve(t.gaming) || base==curve(t.office) || base==curve(t.perfLow) ||
                       base==curve(t.perfMed) || base==curve(t.perfHigh) || base==curve(t.zen20) ||
                       base==curve(t.zen30) || base==curve(t.zen40));
            }
            x.ram=x.ramLo=b;
            if (coldOwner) x.ramHi=restoreRam?restoreHigh:(b?0x22:0);
            if (fault && loseReply && foreignOnPartialRam) x.image.b[20]^=1;
            if (fault && loseReply && invalidRamPairOnPartial) x.ramHi=0x55;
        } else {
            assert(x.image.b[i]==a);
            if (i!=1 && i!=2) assert(x.ram==0);
            if ((i==1 || i==2) && b>a) assert(x.ram==4);
            x.image.b[i]=b;
            if (driftAfterCurveWrite==1 && i>=3 && i<50) {
                driftAfterCurveWrite=calls; x.image.b[28]^=1;
            }
        }
        if (powerEdgeAt==calls) { flipSupply(); return edgeReply; }
        return !fault;
    }
    std::string run(Mode consent) { return Session<Mock>(*this,t).run(consent); }
};
static Image parse(const char *s) {
    Image a{}; assert(strlen(s)==100);
    for (int i=0;i<50;++i) { unsigned n; assert(sscanf(s+2*i,"%2x",&n)==1); a.b[i]=n; }
    return a;
}
static Context parseContext(const char *s) {
    Context c{}; assert(strlen(s)==2*sizeof(c));
    for (unsigned i=0;i<sizeof(c);++i) {
        unsigned n; assert(sscanf(s+2*i,"%2x",&n)==1);
        reinterpret_cast<Byte*>(&c)[i]=static_cast<Byte>(n);
    }
    return c;
}
static Markers parseMarkers(const char *s) {
    Markers m{}; assert(strlen(s)==2*sizeof(m));
    for (unsigned i=0;i<sizeof(m);++i) {
        unsigned n; assert(sscanf(s+2*i,"%2x",&n)==1); m.b[i]=static_cast<Byte>(n);
    }
    return m;
}
static void bootMatrix(const Tables &t) {
    const Image full[]={t.perfLow,t.perfMed,t.perfHigh,t.zen20,t.zen30,t.zen40};
    for (Byte sel:{0,0x80,0xa0}) for (unsigned a=0;a<256;++a) for (unsigned b=0;b<256;++b) {
        const Image origin{{sel,static_cast<Byte>(a),static_cast<Byte>(b)}};
        const Mode anchor=t.coldAnchor(origin);
        unsigned matches=0;
        for (auto &profile:full) matches+=profile.b[1]==a && profile.b[2]==b;
        assert(matches==unsigned(anchor!=Mode::unknown));
        assert(t.restorableCold(origin)==(matches || (!a && !b)));
        if (matches) assert(t.image(anchor).b[1]==a && t.image(anchor).b[2]==b);
    }
    puts("PASS: all 196608 selector/power combinations; only the 18 restorable blank origins have an OEM anchor");
    std::vector<Image> images;
    auto add=[&](Image v){for(const auto &i:images) if(i==v) return; images.push_back(v);};
    for (auto v:{t.empty00,t.empty80,t.emptyA0,t.coldStart00,t.coldStart,t.coldZen}) add(v);
    // Cross selector and power limits independently: a firmware family need not retain its nominal limits.
    for (Byte sel:{0,0x80,0xa0}) for (Byte pl1:{0,20,30,35,40,50,60})
        for (Byte pl2:{0,40,60}) add(Image{{sel,pl1,pl2}});
    for (auto v:full) {
        add(v);
        Image partial{}; memcpy(partial.b,v.b,3); add(partial);
        v.b[1]=v.b[2]=0; add(v);
    }
    auto base=images;
    for (auto v:base) { v.b[0]^=0x40; add(v); v.b[0]^=0x40; v.b[24]^=1; add(v); }
    unsigned count=0,ordinary=0,leases=0;
    for (auto v:images) for (int host:{0,1}) for (int ec:{0,1})
    for (int gate:{0,1,0x20,0x21}) for (int bypass:{0,0x10,0x80,0x90})
    for (int ram:{0,4}) for (int high:{0,0x22}) {
        bool named=false,defaults=false;
        for (auto p:full) {
            if (v==p) named=true;
            p.b[1]=p.b[2]=0;
            if (v==p) defaults=true;
        }
        const bool protectFix=host==1 && ec==1 && gate==0 && bypass==0x10 && ram==0 && high==0 && v==t.emptyA0;
        const bool arm=protectFix || (host==ec && !gate && !bypass &&
            ((ram==4 && named) || (!ram && (v==t.empty00 || v==t.empty80 || (!high && v==t.emptyA0)))));
        bool recoverable=false;
        for (auto p:full) for (Byte sel:{0,0x80,0xa0})
            if (v==Image{{sel,p.b[1],p.b[2]}}) recoverable=true;
        const bool lease=host==ec && gate<=1 && (
            (!bypass && ((!ram && !high && (recoverable || (gate && (v==t.empty80 || v==t.empty00 || v==t.emptyA0)))) ||
                         (ram==4 && (defaults || (gate && named))))) ||
            (host==1 && gate==1 && !ram && !high && bypass==0x10 && v==t.coldZen));
        Mock p(t,Mode::coldStart); p.zenTelemetry=true; p.borrowedOrigin=v; p.x.image=v;
        p.ac=host; p.x.ac=ec; p.x.gate=p.x.gateLo=gate; p.x.protect=bypass;
        p.x.ram=p.x.ramLo=ram; p.x.ramHi=high; p.start=p.x;
        Resident<Mock> r(p,t); r.tick(0);
        assert(r.verifiedActive()==arm && r.coldStartAvailable()==lease);
        if (!arm && !lease) assert(!r.consoleProfile(Mode::perfHigh) && !r.consoleBoost(true));
        assert(p.arms==unsigned(arm) && p.recoveryWrites==unsigned(protectFix) &&
               !p.calls && !p.fanWrites && !p.coldStarts && !p.releases && !p.firmwareFamilyReads);
        ++count; ordinary+=arm; leases+=lease;
    }
    printf("PASS: %u distinct boot cases (%zu images; %u ordinary, %u offered, %u refused without writes)\n",
           count,images.size(),ordinary,leases,count-ordinary-leases);
}
// Inventory, not another copy of the allowlist. Run the real resident with the
// simulated port. Each operation starts with the same untouched EC image.
static void auditOrigin(const Mock &seed,const char *curve) {
    const Context &x=seed.x;
    Mock p=seed;
    Resident<Mock> r(p,p.t);
    r.tick(0);
    const auto boot=p.lastState;
    const bool ready=r.verifiedActive() || r.coldStartAvailable();
    r.tick(p.time+=31000);
    const auto retry=p.lastState;
    r.suspend();
    r.tick(p.time+=1000);
    const auto wake=p.lastState;
    assert(p.logs.count("F1WakeScan"));

    Mock edge=seed;
    Resident<Mock> live(edge,edge.t);
    live.tick(0);
    edge.flipSupply(); live.tick(edge.time+=1000);
    edge.flipSupply(); live.tick(edge.time+=1000);
    live.tick(edge.time+=31000);

    unsigned restored=0;
    if (ready) {
        for (Mode m:{Mode::perfLow,Mode::perfMed,Mode::perfHigh,Mode::zen20,Mode::zen30,Mode::zen40,Mode::unknown}) {
            Mock q=seed;
            Resident<Mock> run(q,q.t);
            run.tick(0);
            const bool ok=m==Mode::unknown ? run.consoleBoost(true) && run.boostEnabled() :
                run.consoleProfile(m) && q.x.image==q.t.image(m) && q.x.ram==4;
            run.suspend();
            Context expected=x;
            // Protection recovery is intentionally one-way.
            if (q.recoveryWrites) expected.protect=0;
            if (ok && q.x.matches(expected) && q.releasedOwner() && q.lastState=="paused") ++restored;
            else fprintf(stderr,"Round trip failed: %s %02X/%02X/%02X gate=%u AC=%u hi=%02X protect=%02X target=%s state=%s\n",
                         curve,x.image.b[0],x.image.b[1],x.image.b[2],x.gate,x.ac,x.ramHi,x.protect,
                         m==Mode::unknown?"boost":name(m),q.lastState.c_str());
        }
    }
    printf("%s,%02X,%02X,%02X,%02X,%s,%02X,%02X,%02X,%s,%s,%s,%s,%u,%u\n",
           x.ac?"AC":"DC",x.gate,x.protect,x.ram,x.ramHi,curve,x.image.b[0],x.image.b[1],x.image.b[2],
           boot.c_str(),retry.c_str(),wake.c_str(),edge.lastState.c_str(),restored,ready?7u:0u);
    assert(!ready || restored==7);
}
static void auditOrigins(const Tables &t) {
    const Mode profiles[]={Mode::perfLow,Mode::perfMed,Mode::perfHigh,Mode::zen20,Mode::zen30,Mode::zen40};
    puts("supply,gate,protect,ram,ram_hi,curve,selector,pl1,pl2,boot,retry_31s,wake,supply_round_trip,restored,attempts");
    for (Byte protect:{0,0x10}) for (Byte high:{0,0x22}) for (Byte ac:{1,0}) for (Byte gate:{0,1}) {
        Mock seed(t,Mode::coldStart);
        seed.zenTelemetry=true;
        seed.x.protect=protect;
        seed.x.ramHi=high;
        seed.x.gate=seed.x.gateLo=gate;
        seed.ac=ac!=0;
        seed.x.ac=ac;
        auto probe=[&](const Image &image,Mode curve) {
            seed.x.ram=seed.x.ramLo=curve==Mode::unknown?0:4;
            seed.x.image=seed.borrowedOrigin=image;
            seed.start=seed.x;
            auditOrigin(seed,curve==Mode::unknown?"blank":name(curve));
        };
        for (Byte selector:{0,0x80,0xa0}) {
            probe(Image{{selector}},Mode::unknown);
            for (auto m:profiles) {
                const auto &v=t.image(m);
                probe(Image{{selector,v.b[1],v.b[2]}},Mode::unknown);
            }
        }
        for (auto m:profiles) {
            Image v=t.image(m);
            probe(v,m);
            v.b[1]=v.b[2]=0;
            probe(v,m);
        }
    }
}
static void testRetained(const Tables &t) {
    unsigned boundaries=0;
    for (int ac:{0,1}) for (int kind=0;kind<6;++kind) {
        Mock seed(t,Mode::coldStart);
        seed.zenTelemetry=true; seed.x.ac=ac; seed.ac=ac;
        seed.x.gate=seed.x.gateLo=(kind==2 || kind==3)?0:1;
        seed.x.ram=seed.x.ramLo=kind>=3?4:0;
        seed.x.ramHi=kind==4?0x22:0;
        Image v=kind==0?t.empty00:kind==1?t.emptyA0:kind==2?t.coldZen:kind==4?t.zen40:t.gaming;
        if (kind==3 || kind==4) v.b[1]=v.b[2]=0;
        seed.x.image=seed.borrowedOrigin=v; seed.start=seed.x;
        const Mode target=v.b[0]?Mode::perfHigh:Mode::zen30;
        Mock base=seed; Resident<Mock> live(base,t); live.tick(0);
        assert(live.coldStartAvailable() && !base.arms && !base.coldStarts);
        if (kind>=2) assert(live.consoleBoost(false) && !base.arms && !base.coldStarts);
        assert(live.consoleProfile(target) && base.x.image==t.image(target));
        const unsigned first=base.calls;
        live.suspend();
        assert(base.x.matches(seed.start) && base.releasedOwner() && base.lastState=="paused");
        for (bool lost:{false,true}) {
            Mock p=seed; Resident<Mock> r(p,t); r.tick(0);
            p.failAt=1; p.loseReply=lost; ++p.n;
            r.tick(p.time+=1000); r.tick(p.time+=1000);
            assert(!r.takeAcceptedPhysicalF5() && p.lastState=="switch-failed-restored" &&
                   p.x.matches(seed.start) && p.releasedOwner() && p.coldReleases==1);
        }
        for (unsigned i=1;i<=base.calls;++i) for (bool after:{true,false}) {
            Mock p=seed; Resident<Mock> r(p,t); r.tick(0);
            Context expected=seed.start;
            if (i<=first) {
                p.failAt=i; p.loseReply=after;
                assert(!r.consoleProfile(target) && r.verifiedActive());
                r.suspend();
            } else {
                assert(r.consoleProfile(target)); p.powerEdgeAt=i; p.edgeAfterWrite=after;
                r.suspend(); r.tick(p.time+=1000); expected.ac^=1;
            }
            assert(p.x.matches(expected) && p.releasedOwner() && p.lastState=="paused" &&
                   p.arms==unsigned(!seed.x.gate) && p.releases==p.arms);
            ++boundaries;
        }
        for (bool drift:{false,true}) {
            Mock p=seed; Resident<Mock> r(p,t); r.tick(0);
            if (drift) {
                p.x.image.b[30]^=1;
                assert(!r.consoleProfile(target) && !p.arms && !p.calls && !p.coldStarts);
                continue;
            }
            assert(r.consoleBoost(true));
            ++p.n; r.tick(p.time+=1000);
            assert(r.takeAcceptedPhysicalF5() && r.boostEnabled());
            if (kind>=3) assert(!p.firmwareFamilyReads && r.profile()==(v.b[0]?Mode::gaming:Mode::office));
            r.suspend(); assert(p.x.matches(seed.start) && p.releasedOwner());
        }
    }
    printf("PASS: new leases, Fn+F5 under boost, stale origins, %u rollback and sleep power edges\n",boundaries);
}
int main(int argc,char **argv) {
    if (argc==8 && !strcmp(argv[1],"--audit-origins")) {
        Tables refs{};
        refs.perfLow=parse(argv[2]); refs.perfMed=parse(argv[3]); refs.perfHigh=refs.gaming=parse(argv[4]);
        refs.zen20=parse(argv[5]); refs.zen30=refs.office=parse(argv[6]); refs.zen40=parse(argv[7]);
        auditOrigins(refs);
        return 0;
    }
    testAppGrant();
    testPad();
    assert(argc==9);
    Tables t{};t.office=parse(argv[1]);t.gaming=parse(argv[2]);
    t.perfLow=parse("00233C363C414649FFFFFFFFFFFFFFFFFFFFFF2D39404248FFFFFFFFFFFFFFFFFFFF00323C46647878787878787878787878");
    t.perfMed=parse("00323C363C4146494B4D4FFFFFFFFFFFFFFFFF2D394042484A4C4EFFFFFFFFFFFFFF00323C4664788CA0AAAAAAAAAAAAAAAA");
    t.perfHigh=t.gaming;
    t.zen20=parse("A01428363CFFFFFFFFFFFFFFFFFFFFFFFFFFFF2D39FFFFFFFFFFFFFFFFFFFFFFFFFF00323C3C3C3C3C3C3C3C3C3C3C3C3C3C");
    t.zen30=t.office;
    t.zen40=parse("A02828363C4146494BFFFFFFFFFFFFFFFFFFFF2D394042484AFFFFFFFFFFFFFFFFFF00323C4664788C8C8C8C8C8C8C8C8C8C");
    bootMatrix(t);
    testRetained(t);
    Mock actual(t,Mode::coldStart);
    assert(strlen(argv[3])==2*sizeof(actual.x));
    for (unsigned i=0;i<sizeof(actual.x);++i) {
        unsigned byte; assert(sscanf(argv[3]+2*i,"%2x",&byte)==1);
        assert(reinterpret_cast<Byte*>(&actual.x)[i]==byte);
    }
    Mock exactA0(t,Mode::emptyA0);
    assert(strlen(argv[4])==2*sizeof(exactA0.x));
    for (unsigned i=0;i<sizeof(exactA0.x);++i) {
        unsigned byte; assert(sscanf(argv[4]+2*i,"%2x",&byte)==1);
        assert(reinterpret_cast<Byte*>(&exactA0.x)[i]==byte);
    }
    Markers exactA0Mark{};
    assert(strlen(argv[5])==2*sizeof(exactA0Mark));
    for (unsigned i=0;i<sizeof(exactA0Mark);++i) {
        unsigned byte; assert(sscanf(argv[5]+2*i,"%2x",&byte)==1);
        exactA0Mark.b[i]=static_cast<Byte>(byte);
    }
    assert(exactA0Mark.a0BlankMatches(exactA0.x));
    Session<Mock> exactA0Scan(exactA0,t);
    assert(exactA0Scan.scan()==Mode::emptyA0);
    assert(exactA0Scan.scan(0)==Mode::unknown);
    Context exactCold00{};
    assert(strlen(argv[6])==2*sizeof(exactCold00));
    for (unsigned i=0;i<sizeof(exactCold00);++i) {
        unsigned byte; assert(sscanf(argv[6]+2*i,"%2x",&byte)==1);
        reinterpret_cast<Byte*>(&exactCold00)[i]=static_cast<Byte>(byte);
    }
    Markers exactCold00Mark{};
    assert(strlen(argv[7])==2*sizeof(exactCold00Mark));
    for (unsigned i=0;i<sizeof(exactCold00Mark);++i) {
        unsigned byte; assert(sscanf(argv[7]+2*i,"%2x",&byte)==1);
        exactCold00Mark.b[i]=static_cast<Byte>(byte);
    }
    Mock cold00Fixture(t,Mode::coldStart,true);
    assert(exactCold00Mark.coldMatches(exactCold00.image));
    assert(memcmp(&exactCold00,&cold00Fixture.x,sizeof(exactCold00))==0);
    Session<Mock> cold00Scan(cold00Fixture,t);
    assert(cold00Scan.coldCandidate());
    assert(memcmp(&cold00Fixture.logs["F1ColdA"],&exactCold00,sizeof(exactCold00))==0);
    assert(memcmp(&cold00Fixture.logs["F1ColdB"],&exactCold00,sizeof(exactCold00))==0);
    assert(cold00Scan.scan()==Mode::coldStart);
    assert(cold00Scan.reason()==std::string("cold-start-image"));
    {
        Mock crossed(t,Mode::coldStart,true); crossed.flipColdBeforeLease=true;
        Session<Mock> crossedScan(crossed,t);
        assert(!crossedScan.beginCold() && crossed.coldStarts==1 && !crossed.coldOwner && crossed.calls==0);
    }
    unsigned faults=0;
    for (Mode m:{Mode::empty80,Mode::empty00,Mode::emptyA0,Mode::office,Mode::gaming}) {
        Mock good(t,m); assert(good.run(m)=="PASS" && good.x.matches(good.start));
        assert(good.n==5 && good.arms==1 && good.releases==1);
        assert(good.logs["F1After1"].image==(m==Mode::gaming?t.office:t.gaming));
        assert(good.logs["F1After2"].matches(good.logs["F1Baseline"]));
        for (unsigned i=1;i<=good.calls;++i) for (bool after:{false,true}) {
            Mock f(t,m); f.failAt=i;f.loseReply=after;
            auto r=f.run(m);
            assert((r=="STOP-RESTORED" || r=="PASS") && f.x.matches(f.start) && f.releases==1);
            if (r=="PASS") assert(f.logs.count("F1After2")==1);
            ++faults;
        }
        for (const char *prompt:{"press-1","press-2"}) {
            Mock timeout(t,m); timeout.missed=prompt;
            assert(timeout.run(m)=="STOP-RESTORED" && timeout.x.matches(timeout.start));
        }
        Mock lost(t,m); lost.lostArm=true;
        assert(lost.run(m)=="STOP-RESTORED" && lost.calls==0 && lost.x.matches(lost.start));
        Mock raced(t,m); raced.failAt=3;raced.race=true;
        assert(raced.run(m)=="UNCONFIRMED" && raced.x.image.b[0]==0x40 && raced.x.gate==0);
        Mock multi(t,m); multi.extra=1; assert(multi.run(m)=="STOP-RESTORED" && multi.x.matches(multi.start));
        Mock unplug(t,m); unplug.corrupt="DC";assert(unplug.run(m)=="UNCONFIRMED" && unplug.x.gate==0);
        Mock cancel(t,m); cancel.corrupt="cancel";assert(cancel.run(m)=="STOP-RESTORED" && cancel.x.matches(cancel.start));
        Mock stuck(t,m); stuck.stuck=true;assert(stuck.run(m)=="UNCONFIRMED");
        Mock stale(t,m);stale.badMarks="F1Initial";
        assert(stale.run(m)=="REFUSED" && !stale.arms && !stale.calls);
        if (m==Mode::emptyA0) {
            Mock staleHigh(t,m); staleHigh.badMarkerHigh="F1Initial";
            assert(staleHigh.run(m)=="REFUSED" && !staleHigh.arms && !staleHigh.calls);
            Mock finalHigh(t,m); finalHigh.badMarkerHigh="F1Final";
            assert(finalHigh.run(m)=="UNCONFIRMED");
        }
        Mock checkKey(t,m);checkKey.badMarks="F1After1";
        assert(checkKey.run(m)=="STOP-RESTORED" && checkKey.x.matches(checkKey.start));
        Mock checkFinal(t,m);checkFinal.badMarks="F1Final";
        assert(checkFinal.run(m)=="UNCONFIRMED");
        Mock recovery(t,m); recovery.missed="press-2"; recovery.badMarks="F1Recovery";
        assert(recovery.run(m)=="UNCONFIRMED" && recovery.x.gate==0 && recovery.finalReason=="recovery-rkbc-mismatch");
        assert(recovery.x.image==recovery.logs["F1AtStop"].image && recovery.x.ram==recovery.logs["F1AtStop"].ram);
    }
    for (Mode m:{Mode::empty00,Mode::empty80,Mode::emptyA0}) for (unsigned j=0;j<(m==Mode::emptyA0?14u:13u);++j) {
        Mock bad(t,m); auto consent=m;
        switch (j) {
        case 0: bad.x.image.b[30]=1;break; case 1:bad.x.ram=bad.x.ramLo=4;break;
        case 2:bad.x.ac=0;break; case 3:bad.ac=false;break; case 4:bad.x.cap=0;break;
        case 5:bad.x.board=0x13;break; case 6:bad.x.gate=bad.x.gateLo=1;break;
        case 7:bad.x.protect=0x10;break; case 8:bad.x.ramLo=0xfe;break;
        case 9:bad.x.gateHi=0xfe;break; case 10:consent=Mode::gaming;break; case 11:bad.cancelled=true;break;
        case 12:consent=m==Mode::empty00?Mode::empty80:Mode::empty00;break;
        case 13:bad.x.ramHi=0x22;break;
        }
        assert(bad.run(consent)=="REFUSED" && !bad.arms && !bad.calls);
    }
    for (unsigned i=0;i<50;++i) {
        Mock bad(t,Mode::empty00);bad.x.image.b[i]=1;
        assert(bad.run(Mode::empty00)=="REFUSED" && !bad.arms && !bad.calls);
    }
    printf("PASS: five origins, %u before/after-CAS faults, cross-read mismatch, refusal, timeouts, cancel, external change, AC loss, gate cleanup\n",faults);
    unsigned residentFaults=0;
    for (Mode m:{Mode::empty00,Mode::empty80,Mode::emptyA0,Mode::office,Mode::gaming}) {
        Mode first=m==Mode::gaming?Mode::office:Mode::gaming;
        Mock p(t,m); Resident<Mock> r(p,t);
        r.tick(0); assert(p.arms==1 && p.calls==0 && p.notices==0 && p.coldStarts==0 && !r.coldStartAvailable());
        p.n+=2; r.tick(p.time=600); assert(!p.calls && !p.notices);
        ++p.n; r.tick(p.time=1500); assert(p.lastNotice==name(first) && p.x.image==t.image(first));
        unsigned writes=p.calls;
        ++p.n; r.tick(p.time+=50); assert(p.notices==1 && p.calls==writes);
        ++p.n; r.tick(p.time+=700); assert(p.notices==2 && p.lastNotice==name(first==Mode::gaming?Mode::office:Mode::gaming));
        r.suspend(); assert(p.x.matches(p.start) && p.x.gate==0);
        p.n+=3; r.tick(p.time+=5000); assert(p.arms==2 && p.notices==2); r.suspend();
        Mock dc(t,m); Resident<Mock> unplug(dc,t);
        unplug.tick(0);++dc.n;unplug.tick(dc.time=1000);auto before=dc.calls;
        dc.ac=false;dc.x.ac=0;unplug.tick(dc.time+=800);++dc.n;unplug.tick(dc.time+=800);
        assert(dc.x.gate==1 && dc.notices==2 && dc.calls>before && dc.x.image==t.image(first==Mode::gaming?Mode::office:Mode::gaming));
        dc.ac=true;dc.x.ac=1;unplug.tick(dc.time+=800);unplug.suspend();assert(dc.x.matches(dc.start));
        for (unsigned i=1;i<=writes;i++) for (bool lost:{false,true}) {
            Mock f(t,m); Resident<Mock> failed(f,t);failed.tick(0);f.failAt=i;f.loseReply=lost;
            ++f.n;failed.tick(f.time=800);
            assert(f.lastNotice=="fault" && f.notices==1 && f.x.matches(f.start) && f.x.gate==0);
            before=f.calls;++f.n;failed.tick(f.time+=7000);assert(f.calls==before);++residentFaults;
        }
    }
    for (Mode m:{Mode::empty00,Mode::empty80,Mode::emptyA0,Mode::office,Mode::gaming}) {
        Mock dc(t,m); dc.ac=false; dc.x.ac=dc.start.ac=0;
        Resident<Mock> r(dc,t); r.tick(0); assert(dc.arms==1 && dc.calls==0);
        ++dc.n; r.tick(dc.time+=900); assert(dc.started==1 && dc.notices==1 && dc.lastNotice!="fault");
        auto image=dc.x.image; auto writes=dc.calls;
        dc.unknownPower=true; r.tick(dc.time+=1000); assert(dc.x.gate && dc.calls==writes && !r.verifiedActive());
        r.tick(dc.time+=1000); assert(dc.notices==1);
        dc.unknownPower=false; dc.ac=true; dc.x.ac=1; r.tick(dc.time+=900);
        assert(dc.x.gate && dc.x.image==image && dc.calls==writes);
        dc.ac=false; dc.x.ac=0; r.tick(dc.time+=900); r.suspend(); assert(dc.x.matches(dc.start));
        for (unsigned i=1;i<=writes;i++) {
            Mock edge(t,m); edge.ac=false; edge.x.ac=edge.start.ac=0; Resident<Mock> e(edge,t);
            e.tick(0); edge.powerEdgeAt=i; ++edge.n; e.tick(edge.time+=800);
            assert(edge.calls==i && edge.x.gate && edge.lastState=="checking-power-transition");
            e.tick(edge.time+=1000);
            assert(e.verifiedActive() && e.profile()==(m==Mode::gaming?Mode::office:Mode::gaming) &&
                edge.x.image==t.image(e.profile()) && edge.x.ac==1 && e.takeAcceptedPhysicalF5());
            e.tick(edge.time+=1000); assert(!e.takeAcceptedPhysicalF5());
            e.suspend(); Context restored=edge.start; restored.ac=1; assert(edge.x.matches(restored));
        }
        Mock disagree(t,m); disagree.ac=false; Resident<Mock> no(disagree,t); no.tick(0);
        assert(!disagree.arms && !disagree.calls && !disagree.notices);
        Mock edge(t,m); Resident<Mock> early(edge,t); early.tick(0);
        edge.x.ac=0; ++edge.n; early.tick(edge.time+=900);
        assert(edge.lastNotice=="pending" && edge.x.gate && !edge.calls);
        edge.ac=false; early.tick(edge.time+=900);
        assert(early.takeAcceptedPhysicalF5() && edge.lastNotice==name(m==Mode::gaming?Mode::office:Mode::gaming));
    }
    Mock foreign(t,Mode::empty00);Resident<Mock> changed(foreign,t);changed.tick(0);
    foreign.x.image.b[29]=17;++foreign.n;changed.tick(1000);
    assert(!foreign.calls && foreign.lastNotice=="fault" && foreign.x.image.b[29]==17 && foreign.x.gate==0);
    Mock bad(t,Mode::empty00);bad.x.protect=0x10;Resident<Mock> refused(bad,t);refused.tick(0);
    assert(!bad.arms && !bad.calls && !bad.notices);
    for (bool ac:{true,false}) for (Mode m:{Mode::empty00,Mode::empty80,Mode::emptyA0,Mode::office,Mode::gaming}) {
        Mock p(t,m); p.ac=ac; p.x.ac=p.start.ac=ac;
        Resident<Mock> r(p,t); r.tick(0);
        ++p.fn; r.tick(p.time+=800);
        auto boosted=p.start.image; boosted.b[0]^=0x40;
        assert(p.x.image==boosted && p.fanWrites==1 && !p.calls && p.fan=="on" && p.lastNotice=="fan-on");
        ++p.fn; r.tick(p.time+=100); assert(p.fanWrites==1);
        p.fn+=2; r.tick(p.time+=700); assert(p.fanWrites==1);
        p.ac=!p.ac; p.x.ac=p.ac; r.tick(p.time+=800);
        assert(r.verifiedActive() && p.x.gate==1 && p.x.image==boosted && p.fan=="on" && p.fanWrites==1);
        ++p.n; r.tick(p.time+=800); Mode next=m==Mode::gaming?Mode::office:Mode::gaming;
        boosted=t.image(next); boosted.b[0]|=0x40;
        assert(p.x.image==boosted && p.lastNotice==name(next) && p.fanWrites==1);
        ++p.fn; ++p.n; r.tick(p.time+=900);
        assert(p.lastNotice=="fan-auto" && p.fan=="auto" && p.x.image==t.image(next));
        r.tick(p.time+=300); assert(p.lastNotice==name(next==Mode::office?Mode::gaming:Mode::office));
        ++p.fn; r.tick(p.time+=900); assert(p.fan=="on");
        r.suspend(); assert(p.x.gate==0 && p.x.image==p.start.image && p.fan=="auto");
    }
    Mock unowned(t,Mode::gaming); unowned.x.image.b[0]|=0x40;
    Resident<Mock> skip(unowned,t); skip.tick(0); ++unowned.fn; skip.tick(1000);
    assert(!unowned.fanWrites && !unowned.arms);
    Mock failFan(t,Mode::office); Resident<Mock> ff(failFan,t); ff.tick(0);
    failFan.badMarks="F1FanVerified"; ++failFan.fn; ff.tick(1000);
    assert(failFan.lastState=="checking-fan-transition" && failFan.fan=="unconfirmed" && failFan.x.gate);
    ff.tick(failFan.time+=1500);
    assert(ff.verifiedActive() && ff.boostEnabled() && failFan.lastNotice=="fan-on" && failFan.fanWrites==1);
    printf("PASS: F4 isolated boost bit, debounce, simultaneous F4/F5, power handoff, boost-preserving F5, sleep cleanup and refusal\n");

    const Mode targets[]={Mode::perfLow,Mode::perfMed,Mode::perfHigh,Mode::zen20,Mode::zen30,Mode::zen40};
    for (bool borrowed:{false,true}) for (bool app:{false,true}) {
        Mock p(t,borrowed?Mode::coldStart:Mode::office); Resident<Mock> r(p,t);
        r.tick(0); assert(r.consoleProfile(Mode::zen30));
        const unsigned wait=p.waitMs,reads=p.borrowedReads+p.readCalls,writes=p.calls;
        const auto ctx=p.readCalls,marks=p.markCalls,selectors=p.selectorCas,snapshots=p.snapshotCalls,witness=p.witnessCalls;
        if (app) assert(r.consoleProfile(Mode::perfHigh));
        else { ++p.n; r.tick(p.time+=900); assert(r.takeAcceptedPhysicalF5()); }
        assert(p.x.image==t.gaming);
        const unsigned mailbox=2*(p.readCalls-ctx)+6*(p.markCalls-marks)+4*(p.witnessCalls-witness)+p.selectorCas-selectors;
        assert(!mailbox && p.witnessCalls==witness && p.snapshotCalls==snapshots);
        assert(p.waitMs==wait && p.borrowedReads+p.readCalls==reads && p.calls-writes==50);
        printf("LATENCY %s %s: explicit waits %u ms, full reads %u, OEM byte writes %u, OEM mailbox calls %u\n",
               borrowed?"borrowed":"ordinary",app?"App":"F5",p.waitMs-wait,p.borrowedReads+p.readCalls-reads,p.calls-writes,mailbox);
    }
    for (Mode origin:{Mode::empty80,Mode::emptyA0,Mode::empty00}) for (Mode target:targets) for (bool ac:{true,false}) {
        Mock p(t,origin); p.ac=ac; p.x.ac=p.start.ac=ac; Resident<Mock> r(p,t); r.tick(0);
        const auto reads=p.readCalls,marks=p.markCalls;
        assert(!p.snapshotCalls && r.consoleProfile(target) && p.x.image==t.image(target));
        const bool strict=origin==Mode::emptyA0;
        assert(p.readCalls-reads==(strict?4u:3u) && p.markCalls-marks==(strict?2u:1u));
        assert(p.snapshotCalls==(strict?1u:2u) && p.witnessCalls==1 && !p.coldStarts && !p.oemCalls);
        if (target==Mode::perfHigh) assert(p.calls==(origin==Mode::empty00?49u:50u));
        if (ac && origin==Mode::empty80 && target==Mode::perfHigh)
            printf("LATENCY first ordinary App: CTXT %u, MARK %u, SCAS %u, OWIT %u, F1OC %u\n",
                p.readCalls-reads,p.markCalls-marks,p.calls,p.witnessCalls,p.snapshotCalls);
    }
    // Inject a disagreement into the closing CTXT at entry, before RAM enable,
    // and after the final writes. Never confirm even a mailbox-only mismatch.
    for (unsigned edge:{1u,2u,3u}) for (unsigned byte=0;byte<sizeof(Context);++byte) {
        Mock p(t,Mode::empty80); Resident<Mock> r(p,t); r.tick(0);
        p.badReadCall=p.readCalls+edge; p.badReadByte=byte;
        assert(!r.consoleProfile(Mode::perfHigh) && !r.takeAcceptedPhysicalF5());
        if (edge==1) assert(!p.calls);
        if (edge==2) assert(!p.gameEnables);
    }
    {
        Mock p(t,Mode::empty80); Resident<Mock> r(p,t); r.tick(0);
        p.noWitness=true;
        const auto marks=p.markCalls;
        assert(r.consoleProfile(Mode::perfHigh) && p.markCalls-marks==3 && p.x.image==t.gaming);
    }
    for (unsigned byte=0;byte<8;++byte) {
        Mock p(t,Mode::empty80); Resident<Mock> r(p,t); r.tick(0);
        p.badWitnessCall=1; p.badWitnessByte=byte;
        assert(!r.consoleProfile(Mode::perfHigh) && !r.takeAcceptedPhysicalF5());
        assert(p.x.image==t.empty80);
    }
    for (Mode source:targets) for (Mode target:targets) for (bool onAc:{false,true}) {
        Mock p(t,source); p.ac=onAc; p.x.ac=onAc; Resident<Mock> r(p,t); r.tick(0);
        assert(r.consoleProfile(target) && p.x.image==t.image(target));
        std::vector<unsigned> expected{0};
        for (unsigned row=0;row<16;++row) {
            expected.push_back(3+row);
            if (row<15) expected.push_back(19+row);
            expected.push_back(34+row);
        }
        expected.push_back(1); expected.push_back(2);
        assert(p.oemCalls==1 && p.casOrder==expected);
    }
    for (bool lostCursor:{false,true}) {
        Mock p(t,Mode::office); Resident<Mock> r(p,t); r.tick(0);
        p.missingCursor=lostCursor; p.failAt=25; p.loseReply=true;
        assert(!r.consoleProfile(Mode::perfHigh) && !r.takeAcceptedPhysicalF5());
        if (lostCursor) assert(!r.verifiedActive() && p.calls==25);
        else assert(r.verifiedActive() && p.x.image==t.office);
    }
    for (unsigned edge:{1u,2u}) for (unsigned byte=0;byte<=53;++byte) {
        if (byte==19) continue; // Unmodelled F10 takes the legacy double read.
        Mock p(t,Mode::empty80); Resident<Mock> r(p,t); r.tick(0);
        p.badSnapshotCall=edge; p.badSnapshotByte=byte;
        assert(!r.consoleProfile(Mode::perfHigh) && !r.takeAcceptedPhysicalF5());
        if (edge==1) assert(!p.calls);
        else assert(p.x.image==t.empty80 && r.profile()==Mode::empty80);
    }
    for (bool unavailable:{false,true}) {
        Mock p(t,Mode::empty80); Resident<Mock> r(p,t); r.tick(0);
        p.noSnapshot=unavailable; p.nonzeroF10=!unavailable;
        const auto marks=p.markCalls;
        assert(r.consoleProfile(Mode::perfHigh) && p.snapshotCalls==2 && p.markCalls-marks==4);
    }
    for (bool missingWitness:{false,true}) {
        Mock p(t,Mode::emptyA0); Resident<Mock> r(p,t); r.tick(0);
        p.noWitness=missingWitness; p.noSnapshot=true;
        p.fixedMarkers=p.sampleMarkers(p.x,""); p.fixedMarkers.b[1]^=1;
        p.fixedMarkersEnabled=true;
        assert(!r.consoleProfile(Mode::perfHigh) && !p.calls);
    }
    {
        Mock p(t,Mode::office); Resident<Mock> r(p,t); r.tick(0);
        p.ownerLost=true;
        assert(!r.consoleProfile(Mode::perfHigh) && !p.calls);
    }
    for (const char *edge:{"F1BorrowedCurveReady","F1BorrowedSelector"}) {
        Mock p(t,Mode::coldStart); p.zenTelemetry=true;
        p.start.image=p.x.image=p.borrowedOrigin=t.coldZen; Resident<Mock> r(p,t); r.tick(0);
        const auto raises=p.raises;
        const auto enables=p.gameEnables;
        p.unstableMark=edge;
        assert(!r.consoleProfile(Mode::perfHigh) && p.raises==raises && !r.takeAcceptedPhysicalF5());
        if (std::string(edge)=="F1BorrowedCurveReady") {
            // Recovery may enable the old curve, not the mismatched new curve.
            assert(p.gameEnables==enables);
        } else assert(p.gameEnables==enables+1);
    }
    for (unsigned cost:{1u,180u,300u}) {
        Mock p(t,Mode::coldStart); p.zenTelemetry=true;
        p.start.image=p.x.image=p.borrowedOrigin=t.coldZen; Resident<Mock> r(p,t); r.tick(0);
        p.markCost=cost;
        assert(r.consoleProfile(Mode::perfHigh));
        assert(p.markTimes["F1BorrowedSelector"]>=p.markTimes["F1BorrowedCurveReady"]+cost+120);
    }
    for (unsigned contextMs:{1u,100u,180u}) for (unsigned markMs:{1u,100u,300u}) {
        Mock p(t,Mode::empty80); Resident<Mock> r(p,t); r.tick(0);
        p.noSnapshot=p.noWitness=true; // The full double-MARK fallback still observes both stability intervals.
        p.readCost=contextMs; p.markCost=markMs;
        assert(r.consoleProfile(Mode::zen30) && !p.oemCalls);
        assert(p.readStarts.size()>=2 && p.markStarts.size()>=2);
        assert(p.readStarts[1]-p.readStarts[0]>=contextMs+120 &&
               p.markStarts[1]-p.markStarts[0]>=markMs+120);
    }
    for(bool mismatch:{false,true}){
        Mock p(t,Mode::office); Resident<Mock> r(p,t); r.tick(0);
        const auto marks=p.markCalls,reads=p.readCalls;
        if(mismatch){p.badSnapshotCall=1;p.badSnapshotByte=53;}
        assert(r.consoleProfile(Mode::zen30) && p.calls==50 && r.verifiedActive());
        assert(!p.snapshotCalls && p.markCalls==marks && p.readCalls==reads && !p.witnessCalls);
    }
    {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0);
        const auto checks=p.hostWakeChecks;
        p.unstableMark="F1Verified";
        assert(!r.consoleProfile(Mode::zen30));
        assert(checks && p.coldStarts==1 && p.hostWakeChecks==checks);
    }
    {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0);
        p.x.ramHi=0x22; // The immutable offer is not an admission by itself.
        assert(!r.consoleProfile(Mode::perfHigh) && p.coldStarts==0 && !p.calls);
    }
    for (bool borrowed:{false,true}) {
        Mock p(t,borrowed?Mode::coldStart:Mode::empty80); Resident<Mock> r(p,t);
        r.tick(0);
        const auto writes=p.calls;
        p.unstableMark="F1ConsoleBefore"; // Only the first MARK, including a non-mode byte, differs.
        assert(!r.consoleProfile(Mode::perfHigh) && !r.verifiedActive() && p.calls==writes);
    }
    {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0);
        p.driftAfterCurveWrite=1;
        assert(!r.consoleProfile(Mode::perfHigh) && !r.verifiedActive() &&
               p.calls==p.driftAfterCurveWrite && p.driftAfterCurveWrite>=1 && !p.x.ram);
    }
    {
        // Reproduce the reported second F5: borrowed 80/60/60 -> Office, then Game.
        auto setup=[&](Mock &p, Resident<Mock> &r) {
            r.tick(0);
            ++p.n; p.firmwareFamily=1; r.tick(p.time+=900); r.tick(p.time+=900);
            assert(r.profile()==Mode::office && r.takeAcceptedPhysicalF5());
        };
        Mock control(t,Mode::coldStart); Resident<Mock> good(control,t); setup(control,good);
        unsigned start=control.calls; ++control.n; good.tick(control.time+=900);
        unsigned writes=control.calls-start;
        assert(writes && good.profile()==Mode::gaming);
        unsigned reproduced=0;
        for (unsigned step=1;step<=writes;++step) for (unsigned outcome:{0u,1u,2u}) for (bool ecFirst:{true,false}) {
            Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); setup(p,r);
            unsigned enables=p.ramEnables;
            p.powerEdgeAt=p.calls+step; p.edgeAfterWrite=outcome!=0; p.edgeReply=outcome==2; p.ecOnly=ecFirst;
            ++p.n; r.tick(p.time+=900);
            assert(!r.verifiedActive() && !r.coldStartAvailable() && !r.takeAcceptedPhysicalF5());
            assert(p.lastState=="checking-power-transition" && p.lastNotice=="pending" && p.x.gate==1 && !p.x.ac);
            assert(p.x.ram==4 && p.ramEnables==enables);
            if (step==49 && outcome==0) {
                Image staged=t.gaming; staged.b[1]=30; staged.b[2]=40;
                assert(staged==p.x.image); ++reproduced;
            }
            unsigned held=p.calls;
            if (ecFirst) { r.tick(p.time+=1200); assert(p.calls==held && !r.takeAcceptedPhysicalF5()); }
            p.ac=false; r.tick(p.time+=1200);
            assert(r.verifiedActive() && r.profile()==Mode::gaming && p.x.ram==4 && p.x.image==t.gaming &&
                   r.takeAcceptedPhysicalF5() && p.started==2 && p.notices==2 && !p.releases &&
                   p.ramEnables<=enables+1);
            held=p.calls; r.tick(p.time+=900);
            assert(p.calls==held && !r.takeAcceptedPhysicalF5() && !p.fanWrites);
            r.suspend(); Context restored=p.start; restored.ac=0;
            assert(p.x.matches(restored) && !p.coldOwner && !p.releases);
        }
        assert(reproduced);
        for (bool borrowed:{false,true}) for (bool hostFirst:{false,true}) {
            Mock p(t,borrowed?Mode::coldStart:Mode::office); Resident<Mock> r(p,t);
            if (borrowed) setup(p,r); else r.tick(0);
            const unsigned writesBefore=p.calls;
            ++p.n;
            if (hostFirst) p.ac=false; else p.x.ac=0;
            r.tick(p.time+=900); assert(p.calls==writesBefore && !r.takeAcceptedPhysicalF5());
            p.ac=false; p.x.ac=0; r.tick(p.time+=900);
            assert(r.profile()==Mode::gaming && p.x.image==t.gaming && r.takeAcceptedPhysicalF5());
            p.flipSupply(); ++p.n; r.tick(p.time+=900);
            assert(r.profile()==Mode::office && p.x.image==t.office && r.takeAcceptedPhysicalF5());
        }
        for (unsigned scenario=0;scenario<9;++scenario) {
            Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); setup(p,r);
            ++p.n; p.powerEdgeAt=p.calls+2; r.tick(p.time+=900);
            const unsigned held=p.calls;
            if (scenario==0) { // Another edge during continuation, still the same key.
                p.powerEdgeAt=p.calls+2; p.edgeAfterWrite=true;
                r.tick(p.time+=900); assert(p.ac && !r.takeAcceptedPhysicalF5());
                r.tick(p.time+=900); assert(r.takeAcceptedPhysicalF5() && r.profile()==Mode::gaming);
            } else if (scenario==1) {
                r.suspend(); assert(!r.takeAcceptedPhysicalF5() && !p.coldOwner && p.x.image==p.borrowedOrigin);
                r.tick(p.time+=900); assert(!r.takeAcceptedPhysicalF5());
            } else {
                if (scenario==2) p.x.image.b[24]^=1;
                if (scenario==3) p.x.protect=0x10;
                if (scenario==4) p.x.gate=p.x.gateLo=0x21;
                if (scenario==5) p.ownerLost=true;
                if (scenario==6) p.x.image.b[0]^=0x40;
                if (scenario==7) p.badMarkerHigh="F1Transfer";
                if (scenario==8) p.x.ramHi=0;
                r.tick(p.time+=900);
                assert(!r.takeAcceptedPhysicalF5() && !r.verifiedActive() && p.calls==held && !p.releases);
            }
        }
        unsigned appEdges=0,sleepEdges=0;
        for (Mode entry:{Mode::zen30,Mode::coldStart}) for (bool ac:{false,true}) {
            auto start=[&](Mock &p,Resident<Mock> &r) {
                p.ac=ac; p.x.ac=p.start.ac=ac; r.tick(0);
                assert(r.consoleProfile(Mode::zen30) && r.consoleBoost(true));
            };
            Mock base(t,entry); Resident<Mock> ref(base,t); start(base,ref);
            auto before=base.calls; assert(ref.consoleProfile(Mode::perfHigh));
            auto writes=base.calls-before; assert(writes);
            for (unsigned step=0;step<=writes;++step) for (int outcome:{0,1,2}) for (bool lag:{false,true}) {
                Mock p(t,entry); Resident<Mock> r(p,t); start(p,r);
                p.ecOnly=lag;
                if (!step) p.flipSupply(); else p.powerEdgeAt=p.calls+step;
                p.edgeAfterWrite=outcome!=0; p.edgeReply=outcome==2;
                assert(r.consoleProfile(Mode::perfHigh)==!lag);
                if (lag) {
                    assert(!r.verifiedActive() && p.lastState=="recovering-console-profile");
                    auto held=p.calls; ++p.fn; ++p.n; r.tick(p.time+=900);
                    assert(p.calls==held && !r.takeAcceptedPhysicalF5() && !r.verifiedActive());
                    p.ac=p.x.ac; r.tick(p.time+=900);
                }
                Mode expected=lag?Mode::zen30:Mode::perfHigh;
                Image target=t.image(expected); target.b[0]|=0x40;
                assert(r.verifiedActive() && r.profile()==expected && r.boostEnabled() && p.x.image==target &&
                       !r.takeAcceptedPhysicalF5() && r.consoleBoost(false));
                ++appEdges;
            }
            assert(ref.consoleBoost(false));
            before=base.calls; ref.suspend(); writes=base.calls-before; assert(writes && base.lastState=="paused");
            for (unsigned step=1;step<=writes;++step) for (int outcome:{0,1,2}) {
                Mock p(t,entry); Resident<Mock> r(p,t); start(p,r);
                assert(r.consoleProfile(Mode::perfHigh));
                p.ecOnly=true; p.powerEdgeAt=p.calls+step;
                p.edgeAfterWrite=outcome!=0; p.edgeReply=outcome==2;
                r.suspend();
                assert(!r.verifiedActive() && p.lastState=="checking-sleep-restore" && !r.boostEnabled());
                auto held=p.calls; ++p.fn; ++p.n; r.tick(p.time+=900);
                assert(p.calls==held && !r.takeAcceptedPhysicalF5() && !r.verifiedActive());
                p.ac=p.x.ac; r.tick(p.time+=900);
                Context restored=p.start; restored.ac=!ac;
                assert(p.lastState=="paused" && p.x.matches(restored) && !p.coldOwner &&
                       p.coldReleases+p.releases==1 && !r.takeAcceptedPhysicalF5());
                r.tick(p.time+=900);
                assert(p.logs.count("F1WakeScan") && r.consoleProfile(Mode::zen20) &&
                       r.consoleBoost(true) && r.consoleBoost(false) && !r.takeAcceptedPhysicalF5());
                ++sleepEdges;
            }
            for (int edge:{1,2,3}) {
                Mock p(t,entry); Resident<Mock> r(p,t); start(p,r);
                p.ecOnly=true; p.releaseEdge=edge; r.suspend();
                assert(!r.verifiedActive() && p.lastState=="checking-sleep-restore");
                p.ac=p.x.ac; r.tick(p.time+=900);
                Context restored=p.start; restored.ac=!ac;
                assert(p.lastState=="paused" && p.x.matches(restored) && !p.coldOwner &&
                       p.coldReleases+p.releases==(edge==1?2u:1u));
            }
            for (bool sleep:{false,true}) for (unsigned variant:{0u,1u,2u,3u}) {
                Mock p(t,entry); Resident<Mock> r(p,t); start(p,r);
                if (sleep) assert(r.consoleProfile(Mode::perfHigh));
                p.ecOnly=true; p.powerEdgeAt=p.calls+3;
                if (sleep) r.suspend(); else assert(!r.consoleProfile(Mode::perfHigh));
                assert(!r.verifiedActive());
                p.ac=p.x.ac; p.ecOnly=false;
                const unsigned held=p.calls;
                if (variant==0) { // Interrupt the rollback/restore itself on its next write.
                    p.powerEdgeAt=p.calls+1;
                    r.tick(p.time+=900); assert(p.ac==ac && !r.verifiedActive() && !r.takeAcceptedPhysicalF5());
                    r.tick(p.time+=900);
                    if (sleep) assert(p.lastState=="paused" && p.x.matches(p.start));
                    else assert(r.verifiedActive() && r.profile()==Mode::zen30 && r.consoleBoost(false));
                } else {
                    if (variant==1) p.x.image.b[26]^=1;
                    if (variant==2) p.ownerLost=true;
                    if (variant==3) p.badMarkerHigh="F1Transfer";
                    r.tick(p.time+=900);
                    assert(p.lastNotice=="fault" && p.calls==held && !r.verifiedActive() &&
                           !r.consoleProfile(Mode::zen20) && !r.takeAcceptedPhysicalF5());
                }
            }
        }
        printf("PASS: %u App preset and %u sleep-restore power edges, both directions, both leases, release receipts and wake rearm\n",
               appEdges,sleepEdges);
        for (unsigned drift=0;drift<6;++drift) {
            Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); setup(p,r);
            p.ecOnly=true; p.powerEdgeAt=p.calls+3; assert(!r.consoleProfile(Mode::perfHigh));
            const unsigned held=p.calls; assert(p.lastState=="recovering-console-profile");
            p.ac=p.x.ac;
            if (drift==0) p.x.image.b[27]^=1;
            if (drift==1) p.x.protect=0x10;
            if (drift==2) p.x.gate=p.x.gateLo=0x21;
            if (drift==3) p.ownerLost=true;
            if (drift==4) p.badMarkerHigh="F1Recovery";
            if (drift==5) p.coldCheckFailure=true;
            r.tick(p.time+=1200);
            assert(!r.verifiedActive() && !r.takeAcceptedPhysicalF5() && p.calls==held &&
                   !p.releases && p.lastNotice=="fault" && !p.recoveryWrites);
        }
        puts("PASS: borrowed Office F5 at every write, EC-first and lost replies, verified Game on battery without reconnect or replay");
    }
    for (int supply:{0,1}) for (Byte sel:{0,0x80,0xa0}) for (Mode source:targets) for (Mode target:targets) {
        Mock p(t,Mode::coldStart);
        const Image &ref=t.image(source);
        p.x.image=p.borrowedOrigin=Image{{sel,ref.b[1],ref.b[2]}};
        p.ac=supply; p.x.ac=supply; p.start=p.x; p.zenTelemetry=true;
        Resident<Mock> r(p,t); r.tick(0);
        assert(r.coldStartAvailable() && !p.calls && !p.coldStarts && !p.recoveryCalls);
        assert(r.consoleProfile(target) && p.x.image==t.image(target));
        assert(r.consoleBoost(true)); r.suspend();
        assert(p.x.matches(p.start) && !p.coldOwner && !p.arms && !p.releases && !p.recoveryCalls);
    }
    {
        Mock p(t,Mode::coldStart);
        p.x.image=p.borrowedOrigin=Image{{0xa0,20,60}}; p.zenTelemetry=true;
        Resident<Mock> r(p,t); r.tick(0);
        assert(p.lastState=="blank-curve-no-restorable-power-pair" && !r.coldStartAvailable());
        assert(!r.consoleProfile(Mode::zen20) && !r.consoleBoost(true) && !p.calls && !p.coldStarts);
    }
    puts("PASS: 18 unprotected blank origins x six targets, boost and exact control restoration; unmatched pair read-only");
    {
        const auto boot=parseContext("126C01000080000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000012201");
        const auto wake=parseContext("126C01000080000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000012200");
        const auto mark=parseMarkers("1201806C0000000000000000");
        assert(boot.image==t.empty80 && wake.image==t.empty80 && mark.fullMatches(boot) && mark.fullMatches(wake));
        auto start=[&](Mock &p,Resident<Mock> &r,bool battery) {
            p.start=p.x=boot; p.borrowedOrigin=boot.image; p.zenTelemetry=true;
            p.firmwareFamily=1;
            r.tick(0); r.tick(3600000);
            if (battery) {
                r.suspend(); ++p.n; ++p.fn; p.flipSupply(); r.tick(3601000);
                assert(p.logs.at("F1WakeScan").matches(wake));
            }
            assert(p.logs.at("F1BootScan").matches(boot) && r.coldStartAvailable() &&
                   p.lastState=="cold-start-ready" && !r.verifiedActive() && !p.coldStarts &&
                   !p.calls && !p.fanWrites && !p.arms && !p.releases && !p.recoveryCalls);
        };
        for (bool battery:{false,true}) for (unsigned op=0;op<9;++op) {
            Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); start(p,r,battery);
            if (op<6) {
                assert(r.consoleProfile(targets[op]) && p.x.image==t.image(targets[op]));
                assert(r.consoleBoost(true));
            } else if (op==6) assert(r.consoleBoost(true));
            else {
                if (op==7) ++p.fn; else ++p.n;
                r.tick(3602000); r.tick(3602500);
                assert(op==7?r.boostEnabled():(r.takeAcceptedPhysicalF5() && p.x.image==t.office));
            }
            r.suspend();
            assert(p.x.matches(battery?wake:boot) && !p.coldOwner && p.coldReleases==1 &&
                   !p.arms && !p.releases && !p.recoveryCalls && p.lastState=="paused");
            if (op==6 || op==7) assert(!p.calls && p.fanWrites==2);
            r.tick(3604000); assert(r.coldStartAvailable() && !r.verifiedActive());
        }
        // An interrupted first application must return to defaults, not invent
        // an OEM power pair. Change supply at every step of the sleep restore.
        Mock ref(t,Mode::coldStart); Resident<Mock> baseline(ref,t); start(ref,baseline,false);
        assert(baseline.consoleProfile(Mode::perfHigh));
        const unsigned first=ref.calls;
        baseline.suspend();
        for (bool after:{false,true}) for (unsigned i=1;i<=ref.calls;++i) {
            Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); start(p,r,false);
            if (i<=first) {
                p.failAt=i; p.loseReply=after;
                assert(!r.consoleProfile(Mode::perfHigh) && r.verifiedActive() && p.x.matches(boot));
                r.suspend();
            } else {
                assert(r.consoleProfile(Mode::perfHigh));
                p.powerEdgeAt=i; p.edgeAfterWrite=after;
                r.suspend(); r.tick(3605000);
            }
            assert(p.lastState=="paused" && p.x.matches(i<=first?boot:wake) && !p.coldOwner &&
                   !p.arms && !p.releases && !p.recoveryCalls && p.coldReleases==1);
        }
        for (bool atRestore:{false,true}) {
            Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); start(p,r,true);
            if (atRestore) assert(r.consoleProfile(Mode::perfHigh));
            const auto writes=p.calls;
            p.x.image.b[23]^=1;
            if (atRestore) r.suspend();
            else assert(!r.consoleProfile(Mode::perfHigh));
            assert(!r.verifiedActive() && p.calls==writes && !p.releases && !p.coldReleases && p.x.gate==1);
        }
        printf("PASS: 80/00/00 AC boot and battery wake, six presets, boost, F4/F5, drift and %u failure/power edges\n",ref.calls*2);
    }
    {
        const auto capture=parseContext("126C010000A03C3C00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000012201");
        const auto mark=parseMarkers("1201A06C3C3C3C0000000000");
        assert(capture.image==t.coldA060 && mark.fullMatches(capture) && mark.coldMatches(capture.image));
        for (unsigned op=0;op<9;++op) {
            Mock p(t,Mode::coldStart); p.x=p.start=capture; p.borrowedOrigin=capture.image; p.zenTelemetry=true;
            Resident<Mock> r(p,t); r.tick(0); assert(r.coldStartAvailable()); r.suspend();
            ++p.n; ++p.fn; r.tick(1500);
            assert(!r.verifiedActive() && r.coldStartAvailable() && r.profile()==Mode::unknown &&
                   !p.coldStarts && !p.calls && !p.fanWrites && !p.recoveryCalls && !p.arms && !p.releases);
            if (op<6) { assert(r.consoleProfile(targets[op]) && p.x.image==t.image(targets[op])); }
            else if (op==6) { assert(r.consoleBoost(true) && r.boostEnabled()); }
            else { if (op==7) ++p.fn; else ++p.n; r.tick(2000); r.tick(2400);
                assert(op==7?r.boostEnabled():r.takeAcceptedPhysicalF5()); }
            r.suspend(); assert(!p.coldOwner && p.coldReleases==1 && p.x.matches(capture) && !p.recoveryWrites);
            r.tick(6000); assert(r.coldStartAvailable() && !r.verifiedActive() && !p.releases && !p.arms);
        }
        Mock p(t,Mode::zen30); Resident<Mock> r(p,t); r.tick(0); r.suspend();
        assert(p.logs.at("F1BootScan").image==t.zen30 && !p.logs.count("F1WakeScan"));
        p.x=capture; p.borrowedOrigin=capture.image; r.tick(2000);
        assert(p.logs.at("F1WakeScan").matches(capture) && p.logs.at("F1BootScan").image==t.zen30);
        assert(!r.coldStartAvailable() && p.lastState=="cold-start-oem-proof-unavailable");
        p.zenTelemetry=true; r.tick(32000);
        assert(r.coldStartAvailable()); p.x.image=t.coldZen; p.zenReceipt=true;
        assert(!r.consoleProfile(Mode::perfHigh) && !p.coldStarts && !p.recoveryWrites);
        puts("PASS: exact A0/60/60 wake capture, stale key baseline, six profiles, boost, Fn keys, sleep restoration and same-selector drift");
    }
    const Context batteryA0=parseContext(argv[8]);
    assert(batteryA0.ac==0 && exactA0Mark.a0BlankMatches(batteryA0));
    for (Mode target:targets) {
        Mock p(t,Mode::emptyA0); p.ac=false; p.start=p.x=batteryA0;
        Resident<Mock> r(p,t); r.tick(0);
        assert(r.verifiedActive() && r.profile()==Mode::emptyA0 && p.lastState=="armed" &&
               !r.coldStartAvailable() && p.arms==1 && !p.coldStarts && !p.calls && !p.fanWrites &&
               !p.recoveryCalls && p.recoveryStatus=="idle" && !r.takeAcceptedPhysicalF5());
        assert(p.logs.at("F1InitialA").matches(batteryA0) && p.logs.at("F1InitialB").matches(batteryA0));
        assert(r.consoleProfile(target) && p.x.image==t.image(target) && p.x.ram==4);
        r.suspend(); assert(p.x.matches(batteryA0));
    }
    for (unsigned variant=0;variant<10;++variant) {
        Mock p(t,Mode::emptyA0); p.ac=false; p.start=p.x=batteryA0;
        switch (variant) {
        case 0: p.ac=true; break;
        case 1: p.unknownPower=true; break;
        case 2: p.x.ramHi=0x22; break;
        case 3: p.x.image.b[49]=1; break;
        case 4: p.x.gateLo=p.x.gate=1; break;
        case 5: p.x.protect=0x10; break;
        case 6: p.badMarkerHigh="F1Initial"; break;
        case 7: p.unstableFirstPair=true; break;
        case 8: p.x.image.b[0]|=0x40; break;
        case 9: p.x.image.b[1]=30; break;
        }
        Resident<Mock> r(p,t); r.tick(0);
        assert(!r.verifiedActive() && !r.coldStartAvailable() &&
               !r.consoleBoost(true) && !r.consoleProfile(Mode::zen30) &&
               !p.arms && !p.calls && !p.coldStarts && !p.fanWrites && !p.recoveryCalls);
    }
    puts("PASS: reported battery emptyA0 acquires without applying a profile; six first presets, restore, and ten refusals");
    for (Mode origin:{Mode::empty80,Mode::empty00,Mode::emptyA0,Mode::perfLow,Mode::perfMed,Mode::perfHigh,Mode::zen20,Mode::zen30,Mode::zen40}) {
        for (Mode target:targets) {
            Mock p(t,origin); Resident<Mock> r(p,t); r.tick(0);
            assert(r.verifiedActive());
            if (blank(origin)) {
                assert(p.lastState=="armed" && r.profile()==origin && !r.boostEnabled());
            }
            assert(r.consoleProfile(target));
            assert(r.profile()==target && p.x.image==t.image(target) && p.x.ram==4 && p.x.gate==1);
            assert(r.verifiedActive());
        }
    }
    for (Mode origin:{Mode::empty80,Mode::empty00,Mode::emptyA0}) {
        Mock failedBlank(t,origin); Resident<Mock> failedBlankResident(failedBlank,t); failedBlankResident.tick(0);
        assert(failedBlank.lastState=="armed" && failedBlankResident.verifiedActive());
        failedBlank.failAt=1;
        assert(!failedBlankResident.consoleProfile(Mode::perfLow));
        assert(failedBlankResident.verifiedActive() && failedBlank.x.image==t.image(origin));
    }
    for (Mode initial:targets) for (bool ac:{true,false}) {
        Mock p(t,initial); p.ac=ac; p.x.ac=p.start.ac=ac;
        Resident<Mock> r(p,t); r.tick(0); assert(r.verifiedActive());
        for (Mode target:targets) {
            assert(r.consoleProfile(target));
            assert(r.profile()==target && p.x.image==t.image(target) && p.x.ram==4);
        }
        assert(r.consoleBoost(true));
        const unsigned writes=p.fanWrites;
        assert(p.x.image.b[0]==(t.image(targets[5]).b[0]|0x40));
        assert(r.consoleBoost(true) && p.fanWrites==writes);
        p.ac=!ac; p.x.ac=p.ac; r.tick(p.time+=800); assert(r.verifiedActive());
        p.ac=ac; p.x.ac=p.ac; r.tick(p.time+=900); assert(r.verifiedActive());
        assert((p.x.image.b[0]&0x40)!=0 && p.x.image.b[1]==t.image(targets[5]).b[1]);
        assert(r.consoleBoost(false) && !(p.x.image.b[0]&0x40));
        r.suspend(); assert(p.x.matches(p.start));
    }
    Mock rollback(t,Mode::office); Resident<Mock> rp(rollback,t); rp.tick(0);
    rollback.failAt=1; assert(!rp.consoleProfile(Mode::perfLow) && rp.verifiedActive());
    assert(rollback.x.image==t.office && rollback.x.gate==1);
    Mock ambiguous(t,Mode::office); Resident<Mock> ra(ambiguous,t); ra.tick(0);
    ambiguous.fanFailure=true; ambiguous.fanMutateOnFailure=true;
    assert(!ra.consoleBoost(true) && !ra.verifiedActive() && ambiguous.fan=="unconfirmed");
    ra.tick(ambiguous.time+=1500);
    assert(ra.verifiedActive() && ra.boostEnabled() && ambiguous.fanWrites==1);
    for (bool cold:{false,true}) for (bool initialOn:{false,true})
    for (int at:{1,2,3}) for (bool ecFirst:{false,true}) {
        Mock f(t,cold?Mode::coldStart:Mode::office);
        if (cold) {
            f.x.protect=0x10; f.x.image=f.borrowedOrigin=t.coldZen; f.start=f.x;
            f.zenTelemetry=true;
        }
        Resident<Mock> ctl(f,t); ctl.tick(0);
        if (cold && !initialOn) { ++f.fn; ctl.tick(f.time+=1000); }
        else { assert(ctl.consoleBoost(initialOn)); ++f.fn; }
        f.ecOnly=ecFirst; f.fanEdge=at;
        ++f.n; ctl.tick(f.time+=1000);
        assert(!ctl.verifiedActive() && !ctl.takeAcceptedPhysicalF5());
        const auto attempts=f.fanWrites;
        if (ecFirst) { ctl.tick(f.time+=1000); assert(f.fanWrites==attempts && !ctl.verifiedActive()); }
        f.ac=false; ctl.tick(f.time+=1000);
        assert(ctl.verifiedActive() && ctl.boostEnabled()!=initialOn && !ctl.takeAcceptedPhysicalF5());
        assert(f.fanWrites==unsigned(initialOn)+1 && f.lastNotice==(initialOn?"fan-auto":"fan-on"));
        if (cold && !initialOn) assert(f.x.image.b[0]==0xe0 && !f.x.ram && !f.x.protect);
        ctl.tick(f.time+=1000);
        assert(ctl.takeAcceptedPhysicalF5() && !ctl.takeAcceptedPhysicalF5() && ctl.profile()==Mode::gaming);
        if (!initialOn) {
            ++f.fn; ctl.tick(f.time+=1000); assert(!ctl.boostEnabled() && f.lastNotice=="fan-auto");
        }
    }
    for (int action:{0,1,2,3,4,5}) {
        Mock f(t,Mode::coldStart);
        f.x.protect=0x10; f.x.image=f.borrowedOrigin=t.coldZen; f.zenTelemetry=true;
        Resident<Mock> ctl(f,t); ctl.tick(0); ++f.fn; ctl.tick(f.time+=900);
        f.fanEdge=2; ctl.tick(f.time+=900); assert(!ctl.verifiedActive() && f.x.image.b[0]==0xe0);
        if (action==0) { ++f.fn; ctl.tick(f.time+=900); }
        else if (action==1) { assert(ctl.consoleBoost(false)); }
        else if (action==2) { ctl.suspend(); assert(!f.coldOwner); }
        else {
            if (action==3) f.x.image.b[16]^=1;
            if (action==4) f.x.protect=0x10;
            if (action==5) f.ownerLost=true;
            ctl.tick(f.time+=900);
            assert(!ctl.verifiedActive() && !ctl.takeAcceptedPhysicalF5() && f.fanWrites==1);
            continue;
        }
        assert(!ctl.boostEnabled() && f.x.image==t.coldZen && f.fanWrites==2 && !ctl.takeAcceptedPhysicalF5());
    }
    puts("PASS: F4 on/off at each AC/DC write edge, protected Zen E0 readback, pending Off, sleep, foreign refusal and concurrent F5");
    {
        Mock f(t,Mode::office); Resident<Mock> ctl(f,t); ctl.tick(0);
        assert(ctl.consoleBoost(true)); f.failAt=f.calls+1; ++f.n;
        ctl.tick(f.time+=1000);
        assert(ctl.verifiedActive() && ctl.boostEnabled() && !ctl.takeAcceptedPhysicalF5());
        ++f.fn; ctl.tick(f.time+=1000); assert(ctl.verifiedActive() && !ctl.boostEnabled());
    }
    printf("PASS: six-target console profiles, canonical aliases, AC/DC handoff, idempotent boost and latched ambiguity\n");
    printf("PASS: resident idle, real first-key path, held/extra keys, AC loss/reconnect, sleep/wake, %u one-shot faults and verified-only notices\n",residentFaults);

    {
        const Context protectedBoot=parseContext("126C011000A01E2800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000012201");
        const Markers protectedMark=parseMarkers("1201A06C1E28280000000000");
        Mock p(t,Mode::office); p.x=protectedBoot; p.start=protectedBoot;
        p.fixedMarkers=protectedMark; p.fixedMarkersEnabled=true;
        assert(protectedMark.matches(protectedBoot));
        Resident<Mock> r(p,t); r.tick(0);
        assert(!r.verifiedActive() && !r.coldStartAvailable() && r.profile()==Mode::unknown);
        assert(p.lastState=="cold-start-oem-proof-unavailable" && p.arms==0 && p.releases==0 &&
               p.calls==0 && p.fanWrites==0 && p.coldStarts==0 && p.firmwareFamilyReads==0 && p.notices==0 &&
               p.recoveryCalls==0 && p.recoveryWrites==0 && r.fanProtectionRecovery()==std::string("idle"));
        assert(memcmp(&p.logs["F1InitialA"],&protectedBoot,sizeof(protectedBoot))==0 &&
               memcmp(&p.logs["F1InitialB"],&protectedBoot,sizeof(protectedBoot))==0);
        assert(!r.consoleProfile(Mode::perfLow) && !r.consoleBoost(true));
        assert(!r.verifiedActive() && r.profile()==Mode::unknown && p.arms==0 && p.releases==0 &&
               p.calls==0 && p.fanWrites==0 && p.coldStarts==0 && p.notices==0);

        Mock supported(t,Mode::office); p.x=supported.x; p.fixedMarkersEnabled=false;
        r.tick(p.time=29999);
        assert(!r.verifiedActive() && p.arms==0 && p.calls==0 && p.fanWrites==0);
        r.tick(p.time=30000);
        assert(r.verifiedActive() && r.profile()==Mode::office && p.arms==1 && p.calls==0 &&
               p.fanWrites==0 && p.x.gate==1 && p.x.image==t.office);
        assert(memcmp(&p.logs["F1InitialA"],&supported.x,sizeof(supported.x))==0 &&
               memcmp(&p.logs["F1InitialB"],&supported.x,sizeof(supported.x))==0);
        for (unsigned op=0;op<9;++op) {
            Mock z(t,Mode::coldStart); z.x=z.start=protectedBoot; z.borrowedOrigin=z.x.image;
            Resident<Mock> live(z,t); live.tick(0); assert(!live.coldStartAvailable());
            z.zenTelemetry=true; live.tick(30000);
            assert(live.coldStartAvailable() && !live.verifiedActive() && z.recoveryWrites==0);
            assert(live.consoleBoost(false) && z.recoveryCalls==0 && z.coldStarts==0);
            if (op<6) { assert(live.consoleProfile(targets[op]) && z.x.image==t.image(targets[op])); }
            else if (op==6) { assert(live.consoleBoost(true) && live.boostEnabled()); }
            else {
                if (op==7) ++z.fn; else ++z.n;
                live.tick(31000); live.tick(32000);
                assert(op==7?live.boostEnabled():live.takeAcceptedPhysicalF5());
            }
            assert(live.verifiedActive() && z.recoveryWrites==1 && z.coldStarts==1 && z.x.gate==1);
            live.suspend(); Context restored=protectedBoot; restored.protect=0;
            assert(z.x.matches(restored) && z.coldReleases==1 && !z.arms && !z.releases);
        }
        for (unsigned fault=0;fault<8;++fault) {
            Mock z(t,Mode::coldStart); z.x=z.start=protectedBoot; z.borrowedOrigin=z.x.image;
            z.zenTelemetry=true; Resident<Mock> live(z,t); live.tick(0); assert(live.coldStartAvailable());
            if (fault==0) z.recoveryReplyLost=true;
            if (fault==1) z.recoveryReadbackFailure=true;
            if (fault==2) z.recoveryReassert=true;
            if (fault==3) z.recoveryRefuse=true;
            if (fault==4) z.x.image.b[24]^=1;
            if (fault==5) z.zenTelemetry=false;
            if (fault==6) {
                z.flipSupply(); live.tick(100);
                // A different stable image, even on DC, revokes the original eligibility.
                z.x.image.b[10]=1; live.tick(31000);
                z.x.image.b[10]=0; z.flipSupply(); live.tick(32000);
            }
            if (fault==7) { z.x.protect=0; z.x.image=t.coldStart00;
                assert(!live.consoleBoost(false)); z.x=protectedBoot; }
            assert(!live.consoleProfile(Mode::perfHigh)); live.tick(31000); assert(!live.consoleBoost(true));
            assert(z.recoveryWrites==unsigned(fault<3) && !z.coldStarts && !z.calls && !z.arms && !z.releases);
        }
        for (bool sleep:{true,false}) {
            Mock z(t,Mode::coldStart); z.x=z.start=protectedBoot; z.borrowedOrigin=z.x.image;
            z.zenTelemetry=true; Resident<Mock> live(z,t); live.tick(0);
            assert(live.coldStartAvailable());
            if (sleep) live.suspend();
            else {
                z.flipSupply(); live.tick(500);
                assert(!live.coldStartAvailable() && !live.consoleProfile(Mode::zen30));
                z.flipSupply();
            }
            ++z.fn; ++z.n; live.tick(2000);
            assert(live.coldStartAvailable() && !live.verifiedActive() && !z.recoveryCalls && !z.calls);
            assert(live.consoleProfile(Mode::zen30) && z.recoveryWrites==1);
            live.suspend(); z.x.protect=0x10; live.tick(4000);
            assert(!live.coldStartAvailable() && z.recoveryWrites==1);
        }
        for (Mode dest:targets) {
            Mock seed(t,Mode::coldStart); seed.x=seed.start=protectedBoot; seed.borrowedOrigin=seed.x.image;
            seed.zenTelemetry=true; Resident<Mock> live(seed,t); live.tick(0);
            assert(live.consoleProfile(dest)); unsigned steps=seed.calls;
            seed.ac=false; seed.x.ac=0; live.tick(1000);
            assert(live.verifiedActive() && live.coldStartAvailable() && seed.calls==steps && !seed.releases);
            seed.ac=true; seed.x.ac=1; live.tick(2000);
            assert(live.verifiedActive() && seed.x.image==t.image(dest) && seed.recoveryWrites==1);
            live.suspend(); assert(seed.x.gate==1 && seed.x.image==t.coldZen && !seed.coldOwner);
            for (unsigned i=1;i<=steps;++i) for (bool lost:{false,true}) {
                Mock z(t,Mode::coldStart); z.x=z.start=protectedBoot; z.borrowedOrigin=z.x.image;
                z.zenTelemetry=true; z.failAt=i; z.loseReply=lost;
                Resident<Mock> run(z,t); run.tick(0);
                assert(!run.consoleProfile(dest) && !run.takeAcceptedPhysicalF5());
                assert(z.recoveryWrites==1 && z.x.protect==0 && z.x.gate==1 && !z.arms && !z.releases);
                if (run.verifiedActive()) {
                    assert(z.x.ram==0 && z.x.image==t.coldZen);
                    run.suspend(); assert(!z.coldOwner && !z.releases);
                } else assert(z.lastNotice=="fault");
            }
        }
    }
    puts("PASS: supplied AC Zen capture, idle/no-op zero writes, independent telemetry retry, six targets, F4/F5, boost, restore and fault latch");

    Context protectedA0=exactA0.x;
    protectedA0.protect=0x10;
    {
        Mock p(t,Mode::emptyA0); p.x=protectedA0; p.start=protectedA0;
        Resident<Mock> r(p,t); r.tick(0);
        assert(r.verifiedActive() && r.profile()==Mode::emptyA0 && p.x.protect==0 &&
               p.x.gate==1 && p.x.image==t.emptyA0 && p.arms==1 &&
               p.recoveryCalls==1 && p.recoveryWrites==1 &&
               r.fanProtectionRecovery()==std::string("verified") && p.recoveryStatus=="verified");
        assert(memcmp(&p.logs["F1ProtectionRecoveryInitialOrigin"],&protectedA0,sizeof(protectedA0))==0 &&
               memcmp(&p.logs["F1ProtectionRecoveryProtectedOrigin"],&protectedA0,sizeof(protectedA0))==0);
    }
    {
        Mock p(t,Mode::emptyA0); p.x=protectedA0; p.start=protectedA0; p.unstableFirstPair=true;
        Resident<Mock> r(p,t); r.tick(0);
        assert(!r.verifiedActive() && p.arms==0 && p.recoveryCalls==0 &&
               r.fanProtectionRecovery()==std::string("idle"));
        r.tick(29999);
        assert(p.recoveryCalls==0 && p.arms==0);
        r.tick(30000);
        assert(r.verifiedActive() && p.recoveryCalls==1 && p.arms==1 && p.x.protect==0 &&
               r.fanProtectionRecovery()==std::string("verified"));
    }
    for (unsigned nearMiss=0;nearMiss<6;++nearMiss) {
        Context v=exactA0.x;
        v.protect=0x10;
        Mock p(t,Mode::emptyA0); p.x=v; p.start=v;
        if (nearMiss==0) p.x.image.b[0]=0x80;
        if (nearMiss==1) p.x.image.b[20]=1;
        if (nearMiss==2) p.x.image.b[1]=30;
        if (nearMiss==3) p.x.gate=p.x.gateLo=1;
        if (nearMiss==4) { p.ac=false; p.x.ac=p.start.ac=0; }
        if (nearMiss==5) p.driftBeforeRecoveryCapture=true;
        Resident<Mock> r(p,t); r.tick(0);
        assert(!r.verifiedActive() && p.arms==0 && p.recoveryCalls==0 && p.recoveryWrites==0 &&
               r.fanProtectionRecovery()==std::string("refused"));
        p.x=protectedA0; p.x.protect=0x10;
        r.tick(30000);
        assert(!r.verifiedActive() && p.arms==0 && p.recoveryCalls==0);
    }
    for (unsigned failure=0;failure<4;++failure) {
        Mock p(t,Mode::emptyA0); p.x=protectedA0; p.start=protectedA0;
        if (failure==0) p.recoveryReplyLost=true;
        if (failure==1) p.recoveryReadbackFailure=true;
        if (failure==2) p.recoveryReassert=true;
        if (failure==3) p.recoveryChangeAfterProof=true;
        Resident<Mock> r(p,t); r.tick(0);
        assert(!r.verifiedActive() && p.arms==0 && p.recoveryCalls==1 &&
               (failure==0 || p.recoveryWrites==1));
        assert(r.fanProtectionRecovery()==std::string(failure==0?"attempted":
               failure==1||failure==2?"readback-failed":"verified"));
        const unsigned calls=p.recoveryCalls;
        r.tick(30000);
        assert(!r.verifiedActive() && p.arms==0 && p.recoveryCalls==calls);
        assert(p.lastState=="protection-recovery-unconfirmed");
    }
    {
        Mock p(t,Mode::emptyA0); p.x=protectedA0; p.start=protectedA0;
        Resident<Mock> r(p,t); r.suspend(); r.tick(0);
        assert(!r.verifiedActive() && p.arms==0 && p.recoveryCalls==0 &&
               r.fanProtectionRecovery()==std::string("idle"));
    }
    {
        Context protectedA0=exactA0.x;
        protectedA0.protect=0x10;
        Mock p(t,Mode::emptyA0); p.x=protectedA0; p.start=protectedA0;
        p.ac=false; p.x.ac=p.start.ac=0;
        Resident<Mock> r(p,t); r.tick(0);
        assert(!r.verifiedActive() && p.arms==0 && p.recoveryCalls==0 &&
               r.fanProtectionRecovery()==std::string("refused"));
        p.ac=true; p.x.ac=1; r.tick(800);
        assert(!r.verifiedActive() && p.arms==0 && p.recoveryCalls==0);
    }
    for (Mode target:targets) {
        Mock p(t,Mode::emptyA0); p.x=protectedA0; p.start=protectedA0;
        Resident<Mock> r(p,t); r.tick(0);
        assert(r.verifiedActive() && p.x.protect==0 && p.arms==1 && p.recoveryCalls==1 &&
               r.fanProtectionRecovery()==std::string("verified"));
        assert(r.consoleProfile(target));
        assert(r.verifiedActive() && r.profile()==target && p.x.gate==1 && p.x.protect==0 &&
               p.x.ram==4 && p.x.image==t.image(target) && p.recoveryCalls==1);
    }
    {
        Mock p(t,Mode::emptyA0); p.x=protectedA0; p.start=protectedA0;
        Resident<Mock> r(p,t); r.tick(0);
        assert(r.verifiedActive() && p.x.protect==0 && p.arms==1 && p.recoveryCalls==1);
        assert(r.consoleBoost(true));
        assert(r.verifiedActive() && r.boostEnabled() && p.x.gate==1 && p.x.protect==0 &&
               p.x.image.b[0]==0xE0 && p.recoveryCalls==1 && p.fanWrites==1);
    }
    puts("PASS: exact protected-A0 recovery, stable retry, closed eligibility, one-shot failures and uncertain-result gate inhibit");
    puts("PASS: protected-A0 first operation reaches all six profiles and direct fan boost");

    for (uint8_t family:{uint8_t(0),uint8_t(1),uint8_t(2),uint8_t(0xff)}) {
        Mock p(t,Mode::emptyA0); p.firmwareFamily=family;
        Resident<Mock> r(p,t); r.tick(0);
        assert(!r.takeAcceptedPhysicalF5() && p.firmwareFamilyReads==0 && p.coldStarts==0);
        ++p.n; r.tick(800);
        const Mode expected=family==1?Mode::office:Mode::gaming;
        assert(r.profile()==expected && p.x.image==t.image(expected) && p.firmwareFamilyReads==1);
        assert(r.takeAcceptedPhysicalF5() && !r.takeAcceptedPhysicalF5());
        r.tick(900); assert(!r.takeAcceptedPhysicalF5());
        r.suspend(); r.tick(6000); assert(!r.takeAcceptedPhysicalF5());
    }
    {
        Mock p(t,Mode::emptyA0); p.firmwareFamilyReadable=false;
        Resident<Mock> r(p,t); r.tick(0); ++p.n; r.tick(800);
        assert(r.profile()==Mode::gaming && p.firmwareFamilyReads==1 && r.takeAcceptedPhysicalF5());
    }
    {
        Mock p(t,Mode::perfLow); p.firmwareFamily=1;
        Resident<Mock> r(p,t); r.tick(0); assert(!r.takeAcceptedPhysicalF5());
        ++p.n; r.tick(800);
        assert(r.profile()==Mode::office && p.firmwareFamilyReads==0 && r.takeAcceptedPhysicalF5());
        assert(!r.takeAcceptedPhysicalF5());
    }
    {
        Mock p(t,Mode::emptyA0); Resident<Mock> r(p,t); r.tick(0);
        p.n+=2; r.tick(800);
        assert(!r.takeAcceptedPhysicalF5() && p.firmwareFamilyReads==0 && p.x.image==t.emptyA0);
        ++p.fn; r.tick(1600);
        assert(!r.takeAcceptedPhysicalF5() && p.firmwareFamilyReads==0 && p.fan=="on");
    }
    {
        Mock p(t,Mode::emptyA0); Resident<Mock> r(p,t); r.tick(0);
        p.failAt=1; ++p.n; r.tick(800);
        assert(!r.takeAcceptedPhysicalF5() && p.firmwareFamilyReads==1 && p.lastNotice=="fault");
    }
    puts("PASS: blank-origin F5 family tie-break, verified one-tick signal, and non-F5/failure suppression");

    Mock captured(t,Mode::coldStart); Resident<Mock> cold(captured,t);
    cold.tick(0);
    assert(!cold.verifiedActive() && cold.coldStartAvailable() && captured.arms==0 && captured.calls==0 &&
           captured.coldStarts==0 && captured.x.gate==1 && captured.lastState=="cold-start-ready");
    cold.tick(300);
    assert(captured.coldStarts==0 && captured.arms==0 && captured.releases==0 && captured.calls==0 && captured.x.gate==1);
    {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); p.n++;
        r.tick(0);
        assert(r.coldStartAvailable() && p.coldStarts==0 && p.arms==0 && p.calls==0 && p.x.gate==1);
        r.tick(p.time=500);
        assert(p.coldStarts==0 && p.arms==0 && p.calls==0 && p.x.gate==1);
    }
    {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0);
        ++p.n; r.tick(p.time=500);
        assert(p.coldStarts==1 && p.arms==0 && p.calls==0 && p.x.gate==1 &&
               r.hasQueuedModeKey() && p.lastNotice=="pending" && !r.takeAcceptedPhysicalF5());
        r.tick(p.time=900);
        assert(r.profile()==Mode::gaming && r.verifiedActive() && p.x.gate==1 && p.x.ram==4 &&
               !r.hasQueuedModeKey() && p.started==1 && r.takeAcceptedPhysicalF5());
        r.suspend(); assert(p.x.gate==1 && p.x.image==p.t.coldStart && p.x.ram==0 && !p.coldOwner);
    }
    {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0);
        ++p.fn; r.tick(p.time=500);
        assert(p.coldStarts==1 && p.arms==0 && p.fanWrites==0 && p.x.gate==1);
        r.tick(p.time=900);
        assert(r.boostEnabled() && p.fanWrites==1 && p.x.gate==1 && p.x.image.b[0]==0xC0);
        r.suspend(); assert(p.x.gate==1 && p.x.image==p.t.coldStart && p.x.ram==0 && !p.coldOwner);
    }
    for (Mode target:targets) {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0);
        assert(r.coldStartAvailable() && !r.verifiedActive() && p.x.gate==1);
        assert(r.consoleProfile(target));
        assert(p.coldStarts==1 && p.arms==0 && p.releases==0 && p.x.gate==1 &&
               r.verifiedActive() && r.profile()==target && p.x.image==t.image(target));
        r.suspend();
        assert(!p.coldOwner && p.coldReleases==1 && p.arms==0 && p.releases==0 &&
               p.x.gate==1 && p.x.ram==0 && p.x.image==p.t.coldStart &&
               p.x.image.b[1]==0x3c && p.x.image.b[2]==0x3c);
    }
    for (bool initialOn:{false,true}) {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0);
        assert(r.consoleBoost(initialOn));
        assert(p.coldStarts==1 && p.arms==0 && p.releases==0 && p.x.gate==1 &&
               r.boostEnabled()==initialOn && ((p.x.image.b[0]&0x40)!=0)==initialOn);
        assert(r.consoleBoost(!initialOn));
        assert(r.boostEnabled()!=initialOn && ((p.x.image.b[0]&0x40)!=0)!=initialOn);
        r.suspend();
        assert(!p.coldOwner && p.coldReleases==1 && p.x.gate==1 && p.x.image==p.t.coldStart);
    }
    {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0);
        assert(r.consoleProfile(Mode::perfMed));
        ++p.n; r.tick(p.time=900);
        assert(r.profile()==Mode::office && p.x.gate==1 && p.lastNotice==name(Mode::office));
        r.suspend(); assert(p.x.gate==1 && p.x.image==p.t.coldStart && !p.coldOwner);
    }
    {
        Mock p(t,Mode::coldStart); p.firmwareFamily=1; Resident<Mock> r(p,t);
        r.tick(0); ++p.n; r.tick(p.time=500);
        assert(r.coldStartAvailable() && p.coldStarts==1 && p.firmwareFamilyReads==0);
        r.tick(p.time=900);
        assert(r.profile()==Mode::office && p.x.image==t.office && p.firmwareFamilyReads==1);
        assert(r.takeAcceptedPhysicalF5() && !r.takeAcceptedPhysicalF5());
        r.suspend(); assert(p.x.gate==1 && p.x.image==p.t.coldStart && !p.coldOwner);
    }
    {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0);
        assert(r.consoleProfile(Mode::perfLow));
        p.ac=false; p.x.ac=0; r.tick(p.time=900);
        assert(r.verifiedActive() && p.x.gate==1 && p.releases==0 && r.coldStartAvailable());
        p.ac=true; p.x.ac=1; r.tick(p.time=1800);
        assert(r.verifiedActive() && r.profile()==Mode::perfLow && p.x.gate==1 && p.releases==0);
        r.suspend(); assert(p.x.gate==1 && p.x.image==p.t.coldStart && !p.coldOwner);
    }
    for (unsigned failure=1;failure<=20;++failure) {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0); p.failAt=failure;
        assert(!r.consoleProfile(Mode::perfLow));
        assert(p.x.gate==1 && p.arms==0 && p.releases==0 && p.coldStarts==1);
        if (r.verifiedActive()) {
            assert(p.x.image==p.t.coldStart && p.x.ram==0);
            r.suspend(); assert(p.x.gate==1 && !p.coldOwner);
        } else assert(p.lastNotice=="fault" && p.x.gate==1);
    }
    for (unsigned variant=0;variant<9;++variant) {
        Mock p(t,Mode::coldStart);
        switch (variant) {
        case 0: p.x.image.b[3]=1; break;
        case 1: p.x.ramHi=0x22; break;
        case 2: p.x.gate=0; p.x.gateLo=0; break;
        case 3: p.x.protect=0x10; break;
        case 4: p.x.ac=0; break;
        case 5: p.x.cap=0x6b; break;
        case 6: p.badColdMark="F1Cold"; break;
        case 7: p.x.ramLo=1; break;
        case 8: p.badMarkerHigh="F1Cold"; break;
        }
        const Byte gate=p.x.gate;
        Resident<Mock> r(p,t); r.tick(0);
        assert(!r.coldStartAvailable() && !r.verifiedActive() && p.coldStarts==0 &&
               p.arms==0 && p.calls==0 && p.x.gate==gate);
        assert(!r.consoleProfile(Mode::perfLow) && !r.consoleBoost(true) && p.x.gate==gate && p.calls==0);
    }
    {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0);
        p.coldLeaseFailure=true;
        assert(!r.consoleProfile(Mode::perfLow) && p.arms==0 && p.releases==0 && p.x.gate==1 && p.calls==0);
    }
    {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0);
        p.coldCheckFailure=true;
        assert(!r.consoleProfile(Mode::perfLow) && !r.verifiedActive() && p.x.gate==1 && p.releases==0);
    }
    {
        Mock p(t,Mode::coldStart); Resident<Mock> r(p,t); r.tick(0);
        assert(r.consoleProfile(Mode::perfLow)); p.coldReleaseFailure=true;
        r.suspend(); assert(p.x.gate==1 && p.releases==0 && r.profile()==Mode::perfLow);
    }

    const Image cold00{{0x00,0x3c,0x3c}};
    {
        Mock p(t,Mode::coldStart,true); Resident<Mock> r(p,t); r.tick(0);
        assert(r.coldStartAvailable() && !r.verifiedActive() && p.lastState=="cold-start-ready" &&
               p.x.image==cold00 && p.x.gate==1 && p.coldStarts==0 && p.calls==0);
    }
    for (Mode target:targets) {
        Mock p(t,Mode::coldStart,true); Resident<Mock> r(p,t); r.tick(0);
        assert(r.coldStartAvailable() && p.x.image==cold00 && p.lastState=="cold-start-ready");
        assert(r.consoleProfile(target));
        assert(p.coldStarts==1 && p.arms==0 && p.releases==0 && p.x.gate==1 && r.verifiedActive() &&
               r.profile()==target && p.x.image==t.image(target) && p.x.ram==4);
        r.suspend();
        assert(!p.coldOwner && p.coldReleases==1 && p.arms==0 && p.releases==0 &&
               p.x.gate==1 && p.x.ram==0 && p.x.image==cold00 && p.x.image.b[0]==0 &&
               p.x.image.b[1]==0x3c && p.x.image.b[2]==0x3c);
    }
    for (bool initialOn:{false,true}) {
        Mock p(t,Mode::coldStart,true); Resident<Mock> r(p,t); r.tick(0);
        assert(r.consoleBoost(initialOn));
        assert(p.coldStarts==1 && p.arms==0 && p.releases==0 && p.x.gate==1 &&
               r.boostEnabled()==initialOn && ((p.x.image.b[0]&0x40)!=0)==initialOn);
        assert(r.consoleBoost(!initialOn));
        assert(r.boostEnabled()!=initialOn && ((p.x.image.b[0]&0x40)!=0)!=initialOn);
        r.suspend();
        assert(!p.coldOwner && p.coldReleases==1 && p.x.gate==1 && p.x.image==cold00);
    }
    unsigned cold00WriteCount=0;
    {
        Mock p(t,Mode::coldStart,true); Resident<Mock> r(p,t); r.tick(0);
        assert(r.consoleProfile(Mode::perfLow));
        cold00WriteCount=p.calls;
        assert(cold00WriteCount>0);
        r.suspend(); assert(p.x.image==cold00 && p.x.ram==0 && !p.coldOwner);
    }
    for (unsigned failure=1;failure<=cold00WriteCount;++failure) for (bool partial:{false,true}) {
        Mock p(t,Mode::coldStart,true); Resident<Mock> r(p,t); r.tick(0);
        p.failAt=failure; p.loseReply=partial;
        assert(!r.consoleProfile(Mode::perfLow));
        if (!(r.verifiedActive() && p.coldOwner && p.x.gate==1 && p.x.ram==0 && p.x.image==cold00)) {
            fprintf(stderr,"selector00 recovery failAt=%u partial=%u active=%u owner=%u gate=%u ram=%u calls=%u reason=%s image=%02X/%02X/%02X\n",
                    failure,partial?1u:0u,r.verifiedActive()?1u:0u,p.coldOwner?1u:0u,p.x.gate,p.x.ram,p.calls,
                    p.lastState.c_str(),p.x.image.b[0],p.x.image.b[1],p.x.image.b[2]);
            assert(false);
        }
        r.suspend();
        assert(!p.coldOwner && p.x.gate==1 && p.x.ram==0 && p.x.image==cold00);
    }
    for (bool invalidRamPair:{false,true}) {
        Mock p(t,Mode::coldStart,true); Resident<Mock> r(p,t); r.tick(0);
        p.failAt=cold00WriteCount; p.loseReply=true;
        p.invalidRamPairOnPartial=invalidRamPair;
        p.foreignOnPartialRam=!invalidRamPair;
        assert(!r.consoleProfile(Mode::perfLow));
        assert(!r.verifiedActive() && p.coldOwner && p.x.gate==1 && p.x.ram==4 &&
               p.calls==cold00WriteCount);
        if (invalidRamPair) assert(p.x.ramLo==4 && p.x.ramHi==0x55);
        else assert(p.x.ramLo==4 && p.x.ramHi==0x22 && p.x.image.b[20]!=t.perfLow.b[20]);
    }
    {
        Mock p(t,Mode::coldStart,true); Resident<Mock> r(p,t); r.tick(0);
        assert(r.consoleProfile(Mode::perfLow));
        p.ac=false; p.x.ac=0; r.tick(p.time+=900);
        assert(r.verifiedActive() && p.x.gate==1 && p.releases==0 && r.coldStartAvailable());
        p.ac=true; p.x.ac=1; r.tick(p.time+=900);
        assert(r.verifiedActive() && r.profile()==Mode::perfLow && p.x.gate==1 && p.releases==0);
        r.suspend(); assert(p.x.gate==1 && p.x.image==cold00 && p.x.ram==0 && !p.coldOwner);
    }
    {
        Mock p(t,Mode::coldStart,true); Resident<Mock> r(p,t); r.tick(0);
        p.coldLeaseFailure=true;
        assert(!r.consoleProfile(Mode::perfLow) && p.arms==0 && p.releases==0 && p.calls==0 &&
               p.x.gate==1 && p.x.image==cold00);
    }
    Mock batteryCold(t,Mode::coldStart,true); batteryCold.ac=false; batteryCold.x.ac=0;
    Resident<Mock> batteryColdResident(batteryCold,t); batteryColdResident.tick(0);
    assert(batteryColdResident.coldStartAvailable() && batteryCold.coldStarts==0 &&
           batteryCold.arms==0 && batteryCold.calls==0 && batteryCold.x.image==cold00);
    {
        // AC protected Zen -> choose a preset -> battery sleep -> clean wake.
        const Context wake=parseContext("126C010000A01E2800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000012200");
        Mock p(t,Mode::coldStart); p.zenTelemetry=true;
        p.x.image=p.borrowedOrigin=wake.image; p.x.protect=0x10;
        Resident<Mock> r(p,t); r.tick(0); assert(r.consoleProfile(Mode::zen30));
        p.flipSupply(); r.tick(p.time+=1000); r.suspend();
        for (unsigned i=0;i<3;++i) {
            assert(!p.coldOwner && p.x.matches(wake));
            auto writes=p.calls, fanWrites=p.fanWrites, leases=p.coldStarts;
            ++p.fn; ++p.n; r.tick(p.time+=1000); r.tick(p.time+=1000);
            assert(p.logs.at("F1WakeScan").matches(wake) && r.coldStartAvailable() && !r.verifiedActive() &&
                   r.profile()==Mode::unknown && !r.takeAcceptedPhysicalF5() && writes==p.calls &&
                   leases==p.coldStarts && fanWrites==p.fanWrites && p.recoveryWrites==1);
            if (i==0) { ++p.n; r.tick(p.time+=1000); r.tick(p.time+=1000); assert(r.takeAcceptedPhysicalF5()); }
            if (i==1) { ++p.fn; r.tick(p.time+=1000); r.tick(p.time+=1000); assert(r.boostEnabled()); }
            if (i==2) assert(r.consoleProfile(Mode::zen20));
            r.suspend();
        }
        assert(!p.coldOwner && p.x.matches(wake) && p.recoveryWrites==1);
    }
    for (int previous:{0,1}) for (bool drift:{false,true}) {
        Mock p(t,Mode::coldStart); p.ac=previous; p.x.ac=previous;
        Resident<Mock> r(p,t); r.tick(0); assert(r.consoleProfile(Mode::zen20));
        p.unknownPower=true; r.suspend(); assert(p.coldOwner);
        p.flipSupply(); p.unknownPower=false; ++p.n; if (drift) p.x.image.b[30]^=1;
        auto writes=p.calls; r.tick(p.time+=1000); r.tick(p.time+=1000);
        assert(!r.takeAcceptedPhysicalF5() && p.calls==writes && r.verifiedActive()==!drift);
        if (!drift) { assert(r.consoleBoost(true) && r.consoleBoost(false)); r.suspend(); assert(!p.coldOwner); }
    }
    puts("PASS: battery Zen wake, stale hotkeys, repeated sleep, both directions of retained-lease wake and foreign drift");
    for (unsigned variant=0;variant<9;++variant) {
        Mock p(t,Mode::coldStart,true);
        const char *expectedReason="unrecognized-image-or-controls";
        switch (variant) {
        case 0: p.x.image.b[3]=1; break;
        case 1: p.x.ramHi=0x22; break;
        case 2: p.x.gate=0; p.x.gateLo=0; expectedReason="cold-start-oem-proof-unavailable"; break;
        case 3: p.x.protect=0x10; break;
        case 4: p.x.ac=0; expectedReason="power-source-mismatch"; break;
        case 5: p.x.cap=0x6b; expectedReason="board-or-capability"; break;
        case 6: p.badColdMark="F1Cold"; expectedReason="cold-start-markers-unverified"; break;
        case 7: p.x.ramLo=1; expectedReason="unstable-or-invalid-samples"; break;
        case 8: p.badMarkerHigh="F1Cold"; expectedReason="cold-start-markers-unverified"; break;
        }
        const Byte gate=p.x.gate;
        Resident<Mock> r(p,t); r.tick(0);
        assert(!r.coldStartAvailable() && !r.verifiedActive() && p.coldStarts==0 &&
               p.arms==0 && p.calls==0 && p.x.gate==gate &&
               p.lastState==expectedReason);
        assert(!r.consoleProfile(Mode::perfLow) && !r.consoleBoost(true) && p.x.gate==gate && p.calls==0);
    }
    printf("PASS: exact 80/3C/3C and 00/3C/3C cold capture, six targets, boost, exact recovery/restore, supply handoff and AML guards\n");
}
