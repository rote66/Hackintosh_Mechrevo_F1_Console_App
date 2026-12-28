#include <IOKit/acpi/IOACPIPlatformDevice.h>
#include <IOKit/IOLib.h>
#include <IOKit/IOUserClient.h>
#include <kern/task.h>
#include <kern/clock.h>
#include <libkern/OSAtomic.h>
#include "Session.hpp"
#include "../resident/AppGrant.hpp"
#include "../Hardware.inc"
#include "../resident/PresetApply.hpp"
#ifdef F1_RESIDENT
#include <IOKit/hid/IOHIDDevice.h>
#include <IOKit/IOBufferMemoryDescriptor.h>
#include <IOKit/IOTimerEventSource.h>
#include <IOKit/IOWorkLoop.h>
#include <IOKit/pwr_mgt/IOPMpowerState.h>
#include "../resident/Resident.hpp"
#include "../resident/Touchpad.hpp"
#endif

class F1Profile : public IOService {
    OSDeclareDefaultStructors(F1Profile)
    IOACPIPlatformDevice *dev=nullptr;
    IOLock *lock=nullptr;
    volatile UInt32 closing=0, cancel=0;
    bool route=false,latched=false,watch=false,gap=false;
    uint64_t last=0;
    uint64_t presetRequest=0;
    uint64_t hotkeyFirmwareSyncSequence=0;
    f1::Tables tables{};
    struct SampleTime { unsigned count=0; uint64_t elapsed=0; };
    enum { contextRead,markerRead,borrowedReadTime,byteWrite,witnessRead,oemWrite,coldBegin,methodCount };
    unsigned oemSerial=0;
    SampleTime presetSamples[methodCount]{};
    bool timingPreset=false;
    template<class F> auto measured(unsigned method,F invoke) -> decltype(invoke()) {
        if (!timingPreset || method>=methodCount) return invoke();
        const auto start=ms();
        const auto result=invoke();
        ++presetSamples[method].count;
        presetSamples[method].elapsed+=ms()-start;
        return result;
    }
    bool block(const char *key,void *dst,unsigned len) {
        OSObject *result=nullptr;
        const unsigned method=!strcmp(key,"CTXT")?contextRead:!strcmp(key,"MARK")?markerRead:
            !strcmp(key,"CCTX")?borrowedReadTime:!strcmp(key,"OWIT")?witnessRead:methodCount;
        const auto rc=measured(method,[&]{return dev->evaluateObject(key,&result);});
        auto d=OSDynamicCast(OSData,result);
        bool ok=rc==kIOReturnSuccess && d && d->getLength()==len && d->getBytesNoCopy();
        if (ok) memcpy(dst,d->getBytesNoCopy(),len);
        OSSafeReleaseNULL(result); return ok;
    }
    bool integer(const char *key,UInt32 &v) { return dev->evaluateInteger(key,&v)==kIOReturnSuccess; }
    bool call(const char *key,const unsigned *values,unsigned n) {
        OSObject *args[4]={}; bool ok=true;
        if (n>sizeof(args)/sizeof(args[0])) return false;
        for (unsigned i=0;i<n;++i) { args[i]=OSNumber::withNumber(values[i],32); if (!args[i]) ok=false; }
        UInt32 v=0; ok=ok && dev->evaluateInteger(key,&v,args,n)==kIOReturnSuccess && v!=0;
        for (unsigned i=0;i<n;++i) OSSafeReleaseNULL(args[i]);
        return ok;
    }
    bool dsdt() {
        auto d=dev->getACPITableData("DSDT");
        if (!d || d->getLength()!=313021 || !d->getBytesNoCopy()) return false;
        const auto *p=static_cast<const unsigned char*>(d->getBytesNoCopy());
        if (memcmp(p,"DSDT",4)) return false;
        static const char prefix[]="\x14\x37_Q53\0\x5B\x22\x0A\x14pOSDFOSDT^^^^.AMW0";
        static const char suffix[]="\0\x0A\x03OSDTp\0OSDT\x5B\x22\x0A\x14p\0OSDF";
        unsigned stock=0, patched=0;
        for (unsigned i=36;i+sizeof(prefix)+sizeof(suffix)+2<=d->getLength();++i) {
            if (p[i]!=0x14 || memcmp(p+i,prefix,sizeof(prefix)-1)) continue;
            auto q=p+i+sizeof(prefix)-1;
            if (memcmp(q+4,suffix,sizeof(suffix)-1)) continue;
            stock+=!memcmp(q,"WMBC",4); patched+=!memcmp(q,"F5BC",4);
        }
        return stock==0 && patched==1;
    }
public:
    uint64_t ms() {
#ifdef F1_RESIDENT
        uint64_t ns; absolutetime_to_nanoseconds(mach_absolute_time(),&ns); return ns/1000000;
#else
        // Calendar time includes sleep. A clock jump also ends the short test.
        clock_sec_t s=0; clock_usec_t us=0; clock_get_calendar_microtime(&s,&us);
        return static_cast<uint64_t>(s)*1000+us/1000;
#endif
    }
#ifdef F1_RESIDENT
    int boundSource=-1;
    void bind(int n) { boundSource=n; }
#endif
    int source() {
        const uint64_t now=ms();
        if (watch && now-last>6000) gap=true;
        last=now;
        auto match=IOService::serviceMatching("IOPMPowerSource");
        auto it=match?IOService::getMatchingServices(match):nullptr;
        OSSafeReleaseNULL(match);
        auto s=it?OSDynamicCast(IOService,it->getNextObject()):nullptr;
        auto ac=s?s->copyProperty("ExternalConnected"):nullptr;
        auto cap=s?s->copyProperty("ExternalChargeCapable"):nullptr;
        auto battery=s?s->copyProperty("BatteryInstalled"):nullptr;
        int n=-1;
        if (s && !gap && !it->getNextObject()) {
            if (ac==kOSBooleanTrue && (!cap || cap==kOSBooleanTrue)) n=1;
            else if (ac==kOSBooleanFalse && battery==kOSBooleanTrue) n=0;
        }
        OSSafeReleaseNULL(battery); OSSafeReleaseNULL(ac); OSSafeReleaseNULL(cap); OSSafeReleaseNULL(it);
        return n;
    }
    bool power() {
#ifdef F1_RESIDENT
        return boundSource>=0 && source()==boundSource;
#else
        return source()==1;
#endif
    }
    bool aborted() { return closing || cancel || gap; }
    bool read(f1::Context &c) { return block("CTXT",&c,sizeof(c)); }
    bool switchSnapshot(f1::SwitchSnapshot &s) { return block("F1OC",&s,sizeof(s)); }
    bool oemPreset(unsigned id,unsigned source,unsigned selector,bool borrowed,unsigned &attempted) {
        static const char *const snapshots[]={"F1Verified","F1VerifiedRKBC","F1VerifiedOWIT",
             "F1BeforeKey","F1BeforeKeyRKBC","F1BeforeKeyOWIT",
             "F1ConsoleBefore","F1ConsoleBeforeRKBC","F1ConsoleBeforeOWIT"};
        for (auto key:snapshots) removeProperty(key);
        oemSerial=oemSerial%0xffffff+1;
        const unsigned args[]={id,source,selector|(borrowed?0x100u:0u),oemSerial};
        const bool ok=measured(oemWrite,[&]{ return call("OSET",args,4); });
        if (!ok) {
            UInt32 progress=0;
            if (integer("OPRG",progress) && (progress>>8)==oemSerial && (progress&255)<=50)
                attempted=progress&255;
        }
        return ok;
    }
    void delay(unsigned n) { IOSleep(n); }
    bool count(unsigned &v) { return integer("BCNT",v); }
#ifdef F1_RESIDENT
    UInt32 lastKeySerial=~0U,lastModeCount=~0U;
    bool keys(unsigned &mode,unsigned &fan) {
        UInt32 v[4]; if (!block("KEYS",v,sizeof(v))) return false;
        if (lastModeCount!=v[0]) { lastModeCount=v[0]; event("F1ModeKeys",v[0]); }
        if (lastKeySerial!=v[2]) {
            lastKeySerial=v[2];
            event("F1FanKeys",v[1]); event("F1WmiEvents",v[2]); event("F1LastWmi",v[3]);
        }
        mode=v[0]; fan=v[1]; return true;
    }
    bool fanToggle(unsigned expected) { return call("FANB",&expected,1); }
    void fanState(const char *state) { setProperty("F1FanBoost",state); }
    bool coldLease(const f1::Image &image) {
        unsigned args[]={image.b[0],image.b[1],image.b[2],unsigned(boundSource)};
        return power() && !aborted() && measured(coldBegin,[&]{return call("CBEG",args,4);});
    }
    bool wakeReady(const f1::Image &image) {
        unsigned args[]={image.b[0],image.b[1],image.b[2],unsigned(boundSource)};
        return power() && !aborted() && call("WRDY",args,4);
    }
    bool retainedOrigin(const f1::Context &v,bool acquire) {
        OSObject *arg=OSData::withBytes(&v,sizeof(v));
        UInt32 result=0;
        const auto probe=[&] {
            return arg && power() && boundSource==v.ac && !aborted() &&
                dev->evaluateInteger(acquire?"LBEG":"LRDY",&result,&arg,1)==kIOReturnSuccess && result==1;
        };
        const bool ok=acquire?measured(coldBegin,probe):probe();
        OSSafeReleaseNULL(arg);
        return ok;
    }
    bool zenReady() { return power() && !aborted() && call("ZRDY",nullptr,0); }
    bool recoverZenProtection(UInt32 &result) {
        return power() && !aborted() && dev->evaluateInteger("ZREC",&result)==kIOReturnSuccess;
    }
    bool recoverFanProtection(UInt32 &result) {
        if (!power() || aborted()) return false;
        return dev->evaluateInteger("F1PR",&result)==kIOReturnSuccess;
    }
    void fanProtectionRecoveryStatus(const char *status) {
        setProperty("F1ConsoleFanProtectionRecovery",status);
    }
    bool borrowedCheck() { return power() && call("CCHK",nullptr,0); }
    bool transferOwner(int previous,bool borrowed,bool boosted,const f1::Context &actual) {
        OSObject *args[]={OSNumber::withNumber(unsigned(previous),32),
            OSNumber::withNumber(unsigned(borrowed)|(boosted?0x40u:0u),32),
            OSData::withBytes(&actual,sizeof(actual))};
        UInt32 result=0;
        const bool ok=args[0] && args[1] && args[2] && !aborted() && source()==actual.ac &&
            dev->evaluateInteger("XFER",&result,args,3)==kIOReturnSuccess && result==1;
        for (auto &arg:args) OSSafeReleaseNULL(arg);
        return ok;
    }
    bool profileOwner(int supply,bool borrowed,bool boosted) {
        UInt32 owner=0,cold=0,bound=0,fan=0;
        return power() && !aborted() && integer("OWND",owner) && owner==unsigned(!borrowed) &&
            integer("COWN",cold) && cold==unsigned(borrowed) && integer("PSRC",bound) &&
            bound==unsigned(supply) && integer("BOWN",fan) && fan==(boosted?0x40u:0u) &&
            (!borrowed || borrowedCheck());
    }
    bool coldRelease() { return power() && call("CEND",nullptr,0); }
    bool releasedOwner() {
        UInt32 owner,cold,bound,fan,attempt;
        return integer("OWND",owner) && !owner && integer("COWN",cold) && !cold &&
            integer("PSRC",bound) && bound==0xff && integer("BOWN",fan) && !fan &&
            integer("BTRY",attempt) && attempt==0x100;
    }
    bool borrowedRead(f1::Context &c) {
        f1::Byte wire[56]{};
        if (!block("CCTX",wire,sizeof(wire))) return false;
        c.board=wire[0]; c.cap=wire[1]; c.gate=wire[2]; c.protect=wire[3]; c.ram=wire[4];
        memcpy(c.image.b,wire+5,50);
        c.ramLo=c.ram; c.ramHi=0; c.gateLo=c.gate; c.gateHi=0x22; c.ac=wire[55];
        return true;
    }
#endif
    bool cas(unsigned i,unsigned before,unsigned after) {
        unsigned args[]={i,before,after};
        return measured(byteWrite,[&]{return call("SCAS",args,3);});
    }
    bool gate(bool on) {
        unsigned args[]={on?1u:0u};
#ifdef F1_RESIDENT
        if (on && boundSource==0) args[0]=2;
#endif
        if (on) return power() && !aborted() && call("GATE",args,1);
        for (unsigned i=0;i<3;++i) {
            if (call("GATE",args,1)) return true;
            UInt32 owner=1;
            if (integer("OWND",owner) && owner==0) return true;
            IOSleep(80);
        }
        return false;
    }
    template<class T> void hexProperty(const char *key,const T *c) {
        if (!c) { setProperty(key,"read-error"); return; }
        static const char hex[]="0123456789ABCDEF";
        char text[2*sizeof(*c)+1]; const auto *p=reinterpret_cast<const unsigned char*>(c);
        for (unsigned i=0;i<sizeof(*c);++i) { text[i*2]=hex[p[i]>>4];text[i*2+1]=hex[p[i]&15]; }
        text[sizeof(text)-1]=0; setProperty(key,text);
    }
    void save(const char *key,const f1::Context *c) { hexProperty(key,c); }
    void clearWakeSample() { removeProperty("F1WakeScan"); }
    bool readMark(f1::Markers &m,const char *) { return block("MARK",&m,sizeof(m)); }
    bool readSwitchWitness(f1::SwitchWitness &w,const char *) { return block("OWIT",&w,sizeof(w)); }
    void saveSwitchWitness(const char *tag,const f1::SwitchWitness *w) {
        char key[48]; snprintf(key,sizeof(key),"%sRKBC",tag); removeProperty(key);
        snprintf(key,sizeof(key),"%sOWIT",tag); hexProperty(key,w);
    }
    void saveMarks(const char *tag,const f1::Markers *m) {
        char key[48]; snprintf(key,sizeof(key),"%sOWIT",tag); removeProperty(key);
        snprintf(key,sizeof(key),"%sRKBC",tag);
        hexProperty(key,m);
    }
    bool readMarks(f1::Markers &out) {
        f1::Markers a{},b{};
        if (!block("MARK",&a,sizeof(a))) return false;
        IOSleep(120);
        if (!block("MARK",&b,sizeof(b)) || memcmp(&a,&b,sizeof(a))) return false;
        out=b; return true;
    }
    bool marks(const f1::Context &c,const char *tag) {
        f1::Markers m{}; char key[32]; snprintf(key,sizeof(key),"%sRKBC",tag);
        bool ok=readMarks(m);
        hexProperty(key,ok?&m:nullptr);
        return ok && m.matches(c);
    }
    bool borrowedMarks(const f1::Context &c,const char *tag) {
        f1::Markers m{}; char key[32]; snprintf(key,sizeof(key),"%sRKBC",tag);
        bool ok=readMarks(m);
        hexProperty(key,ok?&m:nullptr);
        return ok && m.borrowedMatches(c);
    }
    bool coldMarks(const f1::Context &c,const char *tag) {
        f1::Markers m{}; char key[32]; snprintf(key,sizeof(key),"%sRKBC",tag);
        bool ok=readMarks(m);
        hexProperty(key,ok?&m:nullptr);
        return ok && m.matches(c) && m.coldMatches(c.image);
    }
    bool a0Marks(const f1::Context &c,const char *tag) {
        f1::Markers m{}; char key[32]; snprintf(key,sizeof(key),"%sRKBC",tag);
        bool ok=readMarks(m);
        hexProperty(key,ok?&m:nullptr);
        return ok && m.a0BlankMatches(c);
    }
    void event(const char *key,unsigned v) { char b[16]; snprintf(b,sizeof(b),"%u",v); setProperty(key,b); }
    void phase(const char *s) { setProperty("F1Phase",s); }
    void note(const char *s) { setProperty("F1RecoveryDetail",s); }
#ifdef F1_RESIDENT
#include "../resident/Service.inc"
#include "../HardwareService.inc"
    bool savedFirmwareFamily(uint8_t &mode) {
        const char *reason=nullptr;
        return f1::hardware::FirmwarePowerMode().get(mode,reason) && mode<=1;
    }
    void completeHotkeyFirmwareSync(const char *status,const char *reason) {
        setProperty("F1ConsoleHotkeyFirmwareSyncReason",reason?reason:"efi-error");
        setProperty("F1ConsoleHotkeyFirmwareSyncStatus",status?status:"ec-applied-efi-unverified");
        if (hotkeyFirmwareSyncSequence!=~static_cast<uint64_t>(0)) ++hotkeyFirmwareSyncSequence;
        setProperty("F1ConsoleHotkeyFirmwareSyncSequence",hotkeyFirmwareSyncSequence,64);
    }
    void syncPhysicalF5Firmware() {
        uint8_t target=0xff;
        if (!control.verifiedActive()) {
            removeProperty("F1ConsoleHotkeyFirmwareSyncTarget");
            completeHotkeyFirmwareSync("ec-failed","ec-state-unverified");
            return;
        }
        if (!f1::physicalF5FirmwareMode(control.profile(),target)) {
            removeProperty("F1ConsoleHotkeyFirmwareSyncTarget");
            completeHotkeyFirmwareSync("ec-applied-efi-unverified","accepted-profile-unrecognized");
            return;
        }

        setProperty("F1ConsoleHotkeyFirmwareSyncTarget",static_cast<uint64_t>(target),32);
        setProperty("F1ConsoleHotkeyFirmwareSyncReason","pending");
        setProperty("F1ConsoleHotkeyFirmwareSyncStatus","pending");
        uint8_t readback=0xff;
        const char *reason="efi-unverified";
        const bool written=f1::hardware::FirmwarePowerModeWrite().set(target,readback,reason);
        hardwareFirmwarePowerMode();
        OSObject *object=copyProperty("F1ConsoleFirmwarePowerMode");
        auto number=OSDynamicCast(OSNumber,object);
        const bool propertyConfirmed=number && number->unsigned32BitValue()==target;
        OSSafeReleaseNULL(object);
        if (written && (readback!=target || !propertyConfirmed)) reason="efi-unverified";
        const auto result=f1::verifiedFirmwareSyncResult(
            written,readback==target && propertyConfirmed,reason);
        completeHotkeyFirmwareSync(f1::physicalF5FirmwareSyncStatus(result,reason),reason);
    }
#endif
    bool consoleCall(const char *method, UInt32 value, UInt32 &reply) {
        OSObject *arg=OSNumber::withNumber(value,32);
        if (!arg) return false;
        OSObject *args[]={arg}; UInt32 out=0;
        bool ok=dev && dev->evaluateInteger(method,&out,args,1)==kIOReturnSuccess;
        OSSafeReleaseNULL(arg);
        if (!ok) return false;
        reply=out; return true;
    }
#ifdef F1_RESIDENT
    bool consoleSet(const char *command, UInt32 value) {
        if (!strcmp(command,"preset")) {
            if (value>5 || closing || aborted()) return false;
            const uint64_t request=++presetRequest;
            const uint64_t started=ms();
            uint64_t firmwareStart=0;
            removeProperty("F1ConsolePresetWorkMs");
            removeProperty("F1ConsolePresetEcMs");
            removeProperty("F1ConsolePresetEfiMs");
            removeProperty("F1ConsolePresetEcBreakdown");
            const bool receiptStarted=
                setProperty("F1ConsolePresetStatus","pending") &&
                setProperty("F1ConsolePresetTarget",static_cast<uint64_t>(value),32) &&
                setProperty("F1ConsolePresetRequest",request,64);
            if (!receiptStarted) return false;

            const auto result=f1::applyExplicitPreset(value,
                [&](const f1::ExplicitPreset &preset) {
                    for (auto &sample:presetSamples) sample={};
                    timingPreset=true;
                    const bool ok=residentConsoleSet(preset.command,preset.value);
                    timingPreset=false;
                    return ok;
                },
                [&](const f1::ExplicitPreset &preset) {
                    if (control.profile()!=preset.target) return false;
                    publishConsoleState();
                    OSObject *object=copyProperty(preset.property);
                    auto ecReadback=OSDynamicCast(OSNumber,object);
                    const bool verified=ecReadback &&
                        ecReadback->unsigned32BitValue()==preset.readback;
                    OSSafeReleaseNULL(object);
                    return verified;
                },
                [&](uint8_t target,uint8_t &readback,const char *&reason) {
                    firmwareStart=ms();
                    const bool written=f1::hardware::FirmwarePowerModeWrite().set(
                        target,readback,reason);
                    hardwareFirmwarePowerMode();
                    OSObject *object=copyProperty("F1ConsoleFirmwarePowerMode");
                    auto number=OSDynamicCast(OSNumber,object);
                    const bool propertyConfirmed=number && number->unsigned32BitValue()==target;
                    OSSafeReleaseNULL(object);
                    if (written && (readback!=target || !propertyConfirmed)) {
                        reason="efi-unverified";
                        return false;
                    }
                    return written;
                });
            if (result==f1::PresetResult::ecFailed) publishConsoleState();
            const auto ended=ms();
            char detail[272];
            snprintf(detail,sizeof(detail),"CTXT:%u/%llu MARK:%u/%llu CCTX:%u/%llu SCAS:%u/%llu OWIT:%u/%llu OSET:%u/%llu CBEG:%u/%llu",
                presetSamples[contextRead].count,presetSamples[contextRead].elapsed,
                presetSamples[markerRead].count,presetSamples[markerRead].elapsed,
                presetSamples[borrowedReadTime].count,presetSamples[borrowedReadTime].elapsed,
                presetSamples[byteWrite].count,presetSamples[byteWrite].elapsed,
                presetSamples[witnessRead].count,presetSamples[witnessRead].elapsed,
                presetSamples[oemWrite].count,presetSamples[oemWrite].elapsed,
                presetSamples[coldBegin].count,presetSamples[coldBegin].elapsed);
            setProperty("F1ConsolePresetEcBreakdown",detail);
            setProperty("F1ConsolePresetEcMs",(firmwareStart?firmwareStart:ended)-started,64);
            if (firmwareStart) setProperty("F1ConsolePresetEfiMs",ended-firmwareStart,64);
            setProperty("F1ConsolePresetWorkMs",ended-started,64);
            const bool published=setProperty("F1ConsolePresetStatus",f1::presetStatus(result));
            return published && result!=f1::PresetResult::ecFailed && result!=f1::PresetResult::invalid;
        }
        const bool hardware = !strcmp(command,"usb_s5") || !strcmp(command,"typec_port") ||
            !strcmp(command,"battery_health") || !strcmp(command,"keyboard_backlight") ||
            !strcmp(command,"keyboard_power") ||
            !strcmp(command,"ac_auto_power") || !strcmp(command,"backlight_idle") ||
            !strcmp(command,"usb_s5_prepare") || !strcmp(command,"usb_s5_prepare_on");
        if (hardware) {
            if (closing || aborted()) return false;
            const bool ok = hardwareSet(command,value);
            if (ok) hardwarePowerState();
            return ok;
        }
        const char *property=nullptr;
        if (!strcmp(command,"zen_db")) {
            if (value!=20 && value!=30 && value!=40) return false;
            property="F1ConsoleZenDb";
        } else if (!strcmp(command,"performance")) {
            if (value>2) return false;
            property="F1ConsolePerformance";
        } else if (!strcmp(command,"boost")) {
            if (value>1) return false;
            property="F1ConsoleBoost";
        } else if (!strcmp(command,"touchpad_hotkey")) {
            if (value>1) return false;
            property="F1ConsoleTouchpadHotkey";
        } else return false;
        if (closing || aborted()) return false;
#ifdef F1_RESIDENT
        if (!strcmp(command,"touchpad_hotkey")) {
            return residentConsoleSet(command,value);
        }
#endif
        UInt32 readback=0;
        if (!residentConsoleSet(command,value)) { publishConsoleState(); return false; }
        if (!strcmp(command,"touchpad_hotkey")) return true;
        if (!strcmp(command,"boost")) {
            readback=control.boostEnabled()?1u:0u;
        } else {
            const auto actual=control.profile();
            if (!strcmp(command,"performance")) {
                if (actual==f1::Mode::perfLow) readback=0;
                else if (actual==f1::Mode::perfMed) readback=1;
                else if (actual==f1::Mode::perfHigh) readback=2;
                else return false;
            } else if (!strcmp(command,"zen_db")) {
                if (actual==f1::Mode::zen20) readback=20;
                else if (actual==f1::Mode::zen30) readback=30;
                else if (actual==f1::Mode::zen40) readback=40;
                else return false;
            }
        }
        auto number=OSNumber::withNumber(readback,32);
        if (!number) return false;
        setProperty(property,number); number->release();
        if (!strcmp(command,"boost")) setProperty("F1FanBoost",readback?"on":"auto");
        publishConsoleState();
        return true;
    }
#endif
    IOReturn consoleProperties(OSObject *obj) {
        auto d=OSDynamicCast(OSDictionary,obj);
        auto cmd=d?OSDynamicCast(OSString,d->getObject("F1ConsoleCommand")):nullptr;
        auto val=d?OSDynamicCast(OSNumber,d->getObject("F1ConsoleValue")):nullptr;
        const uint64_t raw=val?val->unsigned64BitValue():0;
        if (!cmd || !val || d->getCount()!=2 || raw>0xFFFFFFFFULL)
            return kIOReturnUnsupported;
        const auto caller=current_task();
        const bool admin=IOUserClient::clientHasPrivilege(caller,kIOClientPrivilegeAdministrator)==kIOReturnSuccess;
        if (!lock || !IOLockTryLock(lock)) return kIOReturnBusy;
#ifdef F1_RESIDENT
        if (!admin && !appGrant.allows(caller)) { IOLockUnlock(lock); return kIOReturnNotPrivileged; }
        const bool ok=!closing && running && awake && consoleSet(cmd->getCStringNoCopy(),static_cast<UInt32>(raw));
#else
        (void)admin;
        const bool ok=false;
#endif
        IOLockUnlock(lock);
        return ok?kIOReturnSuccess:kIOReturnNotReady;
    }
#ifndef F1_RESIDENT
    // F1ConsoleVersion/F1ConsoleCapabilities are published by the resident service only; this
    // session-only build deliberately has no console command ABI.
    IOReturn setProperties(OSObject *obj) override {
        auto d=OSDynamicCast(OSDictionary,obj);
        auto cmd=d?OSDynamicCast(OSString,d->getObject("F1SessionCommand")):nullptr;
        if (!cmd || d->getCount()!=1) return kIOReturnUnsupported;
        if (IOUserClient::clientHasPrivilege(current_task(),kIOClientPrivilegeAdministrator)!=kIOReturnSuccess)
            return kIOReturnNotPrivileged;
        if (cmd->isEqualTo("cancel")) { OSCompareAndSwap(0,1,&cancel); return kIOReturnSuccess; }
        bool scan=cmd->isEqualTo("scan");
        auto m=cmd->isEqualTo("test-empty00")?f1::Mode::empty00:cmd->isEqualTo("test-empty80")?f1::Mode::empty80:
            cmd->isEqualTo("test-office")?f1::Mode::office:
            cmd->isEqualTo("test-gaming")?f1::Mode::gaming:f1::Mode::unknown;
        if (!scan && m==f1::Mode::unknown) return kIOReturnUnsupported;
        if (!lock || !IOLockTryLock(lock)) return kIOReturnBusy;
        if (closing || !route || (!scan && latched)) { IOLockUnlock(lock); return kIOReturnNotReady; }
        OSCompareAndSwap(1,0,&cancel); gap=false; last=ms(); watch=!scan;
        f1::Session<F1Profile> session(*this,tables);
        removeProperty("F1InitialRKBC");
        if (scan) {
            setProperty("F1Eligible",f1::name(session.scan()));
            setProperty("F1ScanDetail",session.reason());
            setProperty("F1MacAC",power()?"yes":"no");
        } else {
            const char *keys[]={"F1Baseline","F1After1","F1After2","F1BeforeRelease","F1FinalA","F1FinalB","F1AtStop","F1Count0","F1Count1","F1Count2",
                "F1BaselineRKBC","F1After1RKBC","F1After2RKBC","F1RecoveryRKBC","F1BeforeReleaseRKBC","F1FinalRKBC"};
            for (auto k:keys) removeProperty(k);
            note("-"); setProperty("F1Result","running"); phase("preflight");
            const char *result=session.run(m);
            latched=!strcmp(result,"UNCONFIRMED");
            setProperty("F1Latched",latched?"yes":"no");
            setProperty("F1Why",session.reason()); setProperty("F1Result",result); phase("done");
        }
        watch=false; IOLockUnlock(lock); return kIOReturnSuccess;
    }
    bool start(IOService *p) override {
        if (!IOService::start(p) || !(dev=OSDynamicCast(IOACPIPlatformDevice,p))) return false;
        UInt32 v=0;
#ifdef F1_DUAL
        const UInt32 expectedVersion=29;
#else
        const UInt32 expectedVersion=8;
#endif
        if (!integer("RVER",v) || v!=expectedVersion || !block("GMNG",&tables.gaming,50) || !block("OFFC",&tables.office,50) ||
            !block("GLOW",&tables.perfLow,50) || !block("GMED",&tables.perfMed,50) ||
            !block("GMNG",&tables.perfHigh,50) || !block("OLOW",&tables.zen20,50) ||
            !block("OFFC",&tables.zen30,50) || !block("OHIG",&tables.zen40,50) ||
            tables.gaming==tables.office || !(lock=IOLockAlloc())) return false;
        route=dsdt(); setProperty("F1Route",route?"matched":"mismatch");
        setProperty("F1Capabilities","session-v2");
        setProperty("F1Latched","no"); phase("idle");
        registerService(); return true;
    }
    void stop(IOService *p) override {
        OSCompareAndSwap(0,1,&closing);
        if (lock) { IOLockLock(lock); IOLockUnlock(lock); }
        IOService::stop(p);
    }
    void free() override { if (lock) IOLockFree(lock); IOService::free(); }
#endif
};
OSDefineMetaClassAndStructors(F1Profile,IOService)
