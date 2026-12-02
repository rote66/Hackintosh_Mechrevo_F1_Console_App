"""Compile the real EFI readers and writers against a RAM-only service."""
import subprocess
import tempfile
from pathlib import Path

src = Path(__file__).resolve().parents[1] / "src"
efi_header = (src / "HardwareEFI.hpp").read_text()
writer = efi_header.split("class FirmwarePowerModeWrite", 1)[1].split("} // namespace", 1)[0]
assert "kPowerModeOffset = 47" in writer
assert "kMinSize = 180" in writer and "kMaxSize = 512" in writer
assert "kAttributes = 0x7" in writer and "sameExceptPowerMode" in writer
assert "efi-changed-before-write" in writer and "efi-unverified" in writer
assert "mode > 2 && mode != 0xff" in writer
mock = r'''#pragma once
#include <cstdint>
#include <cstring>
#include <cassert>
struct EFI_GUID {uint32_t a; uint16_t b,c; uint8_t d[8];};
struct EfiRuntimeServices {
    unsigned char buf[513]; uint64_t len, getStatus, writeStatus; uint32_t flags; int reads,writes,locks,inject,mutateRead,mutateOffset; bool available,mutateOnError;
    static EfiRuntimeServices m;
    static EfiRuntimeServices *get(bool l) {assert(l);if(!m.available)return nullptr;assert(!m.locks++);return &m;}
    void put(){assert(locks--==1);}
    void reset(uint64_t n){*this={};len=n;flags=7;available=true;for(unsigned i=0;i<513;++i)buf[i]=i%251;buf[94]=1;buf[95]=0;}
    void key(const char16_t *s,const EFI_GUID *g){
        const char16_t k[]=u"UniWillVariable";const EFI_GUID want={0x9f33f85c,0x13ca,0x4fd1,{0x9c,0x4a,0x96,0x21,0x77,0x22,0xc5,0x93}};
        assert(!memcmp(s,k,sizeof(k))&&!memcmp(g,&want,sizeof(want))&&locks==1);
    }
    uint64_t getVariable(const char16_t *s,const EFI_GUID *g,uint32_t *attr,uint64_t *n,void *p){
        key(s,g);++reads;if(mutateRead==reads){buf[mutateOffset]^=1;mutateRead=0;}if(getStatus){if(getStatus==((1ULL<<63)|5)) *n=len;return getStatus;}if(len>*n || (writes && inject==1))return 1;
        *attr=flags;*n=len;memcpy(p,buf,len);return 0;
    }
    uint64_t setVariable(const char16_t *s,const EFI_GUID *g,uint32_t attr,uint64_t n,void *p){
        key(s,g);assert(attr==flags&&n==len);++writes;
        auto b=static_cast<unsigned char*>(p);
        unsigned changed=0, changedAt=0;
        for(unsigned i=0;i<n;++i)if(buf[i]!=b[i]){++changed;changedAt=i;}
        assert(changed==1&&(changedAt==47||changedAt==95));
        if(writeStatus){if(mutateOnError)memcpy(buf,b,n);return writeStatus;}
        memcpy(buf,b,n);
        if(inject==2)buf[179]^=1;
        if(inject==3)buf[95]=2;
        if(inject==4)buf[47]=2;
        return 0;
    }
};
EfiRuntimeServices EfiRuntimeServices::m{};
'''
device = r'''#pragma once
#include <Headers/kern_efi.hpp>
#include <cstdint>
#include <cstring>
using UInt32=uint32_t;
using UInt8=uint8_t;
constexpr int kIOReturnSuccess=0;
class OSObject{public: virtual ~OSObject(){};void release(){delete this;}};
#define OSDynamicCast(type,obj) dynamic_cast<type *>(obj)
#define OSSafeReleaseNULL(obj) do { if (obj) { (obj)->release(); (obj)=nullptr; } } while (0)
class OSData:public OSObject{public:UInt8 bytes[256]{};UInt32 length=0;UInt32 getLength()const{return length;}void* getBytesNoCopy(){return bytes;}};
class OSNumber:public OSObject{public:UInt32 n;static OSNumber* withNumber(UInt32 v,int){auto p=new OSNumber;p->n=v;return p;}};
struct IOACPIPlatformDevice{
    UInt32 usb=0,capabilities=14,configured=0,runtime=(0xA0u<<8);bool readable=true,oemReadable=true;UInt8 oemBytes[60]{};UInt32 oemLength=60;int usbWrites=0,prepareWrites=0,prepareBehavior=0,prepareOnWrites=0,prepareOnBehavior=0,oemReads=0;
    int evaluateObject(const char* k,OSObject** result){
        if(strcmp(k,"F1OC")||!oemReadable)return -1;
        ++oemReads;auto data=new OSData;data->length=oemLength;memcpy(data->bytes,oemBytes,oemLength<sizeof(oemBytes)?oemLength:sizeof(oemBytes));*result=data;return 0;
    }
    int evaluateInteger(const char* k,UInt32* v,OSObject** args=nullptr,unsigned count=0){
        if(!strcmp(k,"F1UG")&&readable){*v=usb;return 0;}
        if(!strcmp(k,"F1CP")&&readable){*v=capabilities;return 0;}
        if(!strcmp(k,"F1SC")&&readable){*v=configured;return 0;}
        if(!strcmp(k,"F1RM")&&readable){*v=runtime;return 0;}
        if(!strcmp(k,"F1SP")&&readable&&count==1){++prepareWrites;if(prepareBehavior!=1)capabilities=15;if(prepareBehavior==2)usb=1;if(prepareBehavior==3)configured=1;if(prepareBehavior==4)EfiRuntimeServices::m.buf[95]=1;*v=1;return 0;}
        if(!strcmp(k,"F1SO")&&readable&&count==1){++prepareOnWrites;if(prepareOnBehavior==5)return -1;if(prepareOnBehavior!=1)capabilities=15;if(prepareOnBehavior==2)usb=0;if(prepareOnBehavior==3)configured=0;if(prepareOnBehavior==4)EfiRuntimeServices::m.buf[95]=1;*v=1;return 0;}
        if(!strcmp(k,"F1US")&&count==1){++usbWrites;usb=static_cast<OSNumber*>(args[0])->n;*v=usb+1;return 0;}
        return -1;
    }
};'''
test = r'''#include <cstdio>
#include "Hardware.hpp"
#include "resident/PresetApply.hpp"
int main(){auto &m=EfiRuntimeServices::m; f1::hardware::AcRecovery ac; f1::hardware::FirmwarePowerMode power; f1::hardware::FirmwarePowerModeWrite powerWrite; bool b,s;
    for(uint8_t mode:{0,1,2}){
        m.reset(180);m.buf[47]=mode;m.buf[94]=0;uint8_t readback=0xff;
        assert(power.get(readback)&&readback==mode&&m.reads==1&&m.writes==0&&!m.locks);
    }
    for(auto len:{0,179,513}){m.reset(len);uint8_t readback=0xff;assert(!power.get(readback)&&readback==0xff&&m.writes==0&&!m.locks);}
    for(auto flags:{0,3,6,15,39}){m.reset(180);m.buf[47]=1;m.flags=flags;uint8_t readback=0xff;assert(!power.get(readback)&&readback==0xff&&m.writes==0&&!m.locks);}
    for(uint8_t mode:{3,255}){m.reset(180);m.buf[47]=mode;uint8_t readback=0xff;assert(!power.get(readback)&&readback==0xff&&m.writes==0&&!m.locks);}
    for(uint8_t mode:{0,1,2}){m.reset(180);m.buf[47]=mode;const char* reason=nullptr;uint8_t readback=0xff;assert(power.get(readback,reason)&&readback==mode&&m.reads==1&&m.writes==0&&!m.locks);assert(!strcmp(reason,mode==0?"known-0":mode==1?"known-1":"known-2"));}
    {m.reset(180);m.buf[47]=255;const char* reason=nullptr;uint8_t v=0;assert(!power.get(v,reason)&&!strcmp(reason,"unset-255")&&m.reads==1&&!m.writes&&!m.locks);}
    {m.reset(179);const char* reason=nullptr;uint8_t v=0;assert(!power.get(v,reason)&&!strcmp(reason,"shape-invalid")&&m.reads==1&&!m.writes&&!m.locks);}
    {m.reset(180);m.flags=3;const char* reason=nullptr;uint8_t v=0;assert(!power.get(v,reason)&&!strcmp(reason,"attributes-invalid")&&m.reads==1&&!m.writes&&!m.locks);}
    {m.reset(180);m.buf[47]=3;const char* reason=nullptr;uint8_t v=0;assert(!power.get(v,reason)&&!strcmp(reason,"mode-invalid")&&m.reads==1&&!m.writes&&!m.locks);}
    {m.reset(180);m.getStatus=(1ULL<<63)|14;const char* reason=nullptr;uint8_t v=0;assert(!power.get(v,reason)&&!strcmp(reason,"variable-missing")&&m.reads==1&&!m.writes&&!m.locks);}
    {m.reset(180);m.getStatus=(1ULL<<63)|5;m.len=513;const char* reason=nullptr;uint8_t v=0;assert(!power.get(v,reason)&&!strcmp(reason,"shape-invalid")&&m.reads==1&&!m.writes&&!m.locks);}
    {m.reset(180);m.getStatus=(1ULL<<63)|1;const char* reason=nullptr;uint8_t v=0;assert(!power.get(v,reason)&&!strcmp(reason,"efi-error")&&m.reads==1&&!m.writes&&!m.locks);}
    {m.reset(180);m.available=false;const char* reason=nullptr;uint8_t v=0;assert(!power.get(v,reason)&&!strcmp(reason,"efi-service-unavailable")&&m.reads==0&&!m.writes&&!m.locks);}
    m.reset(180);m.buf[47]=0;uint8_t office=0xff;assert(power.get(office)&&office==0&&m.writes==0&&!m.locks);
    for(uint64_t len:{180,211,512}) for(uint8_t initial:{0,1,2,255}){
        m.reset(len);m.buf[47]=initial;unsigned char before[513];memcpy(before,m.buf,sizeof(before));
        uint8_t v=0xff;const char* reason=nullptr;assert(powerWrite.set(1,v,reason)&&v==1);
        assert(m.writes==(initial==1?0:1)&&m.reads==(initial==1?2:3)&&!m.locks);
        for(uint64_t i=0;i<len;++i)if(i!=47)assert(m.buf[i]==before[i]);
        assert(m.buf[47]==1);
    }
    {m.reset(180);uint8_t v=0xff;const char* reason=nullptr;assert(!powerWrite.set(2,v,reason)&&!strcmp(reason,"invalid-request")&&!m.reads&&!m.writes&&!m.locks);}
    for(auto len:{0,179,513}){m.reset(len);uint8_t v=0xff;const char* reason=nullptr;assert(!powerWrite.set(1,v,reason)&&!m.writes&&!m.locks);}
    for(auto flags:{0,3,6,15,39}){m.reset(180);m.flags=flags;uint8_t v=0xff;const char* reason=nullptr;assert(!powerWrite.set(1,v,reason)&&!m.writes&&!m.locks);}
    {m.reset(180);m.getStatus=(1ULL<<63)|14;uint8_t v=0xff;const char* reason=nullptr;assert(!powerWrite.set(1,v,reason)&&!strcmp(reason,"variable-missing")&&!m.writes&&!m.locks);}
    for(uint8_t invalid:{3,254}){m.reset(180);m.buf[47]=invalid;uint8_t v=0xff;const char* reason=nullptr;assert(!powerWrite.set(1,v,reason)&&!strcmp(reason,"mode-invalid")&&!m.writes&&!m.locks);}
    {m.reset(180);m.available=false;uint8_t v=0xff;const char* reason=nullptr;assert(!powerWrite.set(1,v,reason)&&!strcmp(reason,"efi-service-unavailable")&&!m.reads&&!m.writes&&!m.locks);}
    {m.reset(180);m.buf[47]=0;m.mutateRead=2;m.mutateOffset=3;uint8_t v=0xff;const char* reason=nullptr;assert(!powerWrite.set(1,v,reason)&&!strcmp(reason,"efi-changed-before-write")&&!m.writes&&!m.locks);}
    for(int inj:{1,2,3,4}){m.reset(211);m.buf[47]=0;m.inject=inj;uint8_t v=0xff;const char* reason=nullptr;assert(!powerWrite.set(1,v,reason)&&!m.locks&&m.writes==1);}
    {m.reset(180);m.buf[47]=0;m.writeStatus=1;uint8_t v=0xff;const char* reason=nullptr;assert(!powerWrite.set(1,v,reason)&&!strcmp(reason,"efi-write-failed")&&!m.locks&&m.writes==1&&m.buf[47]==0);}
    {m.reset(180);m.buf[47]=0;m.writeStatus=1;m.mutateOnError=true;uint8_t v=0xff;const char* reason=nullptr;assert(!powerWrite.set(1,v,reason)&&v==1&&!strcmp(reason,"efi-write-failed")&&!m.locks&&m.writes==1&&m.buf[47]==1);}
    const f1::Mode expectedModes[]={f1::Mode::perfLow,f1::Mode::perfMed,f1::Mode::perfHigh,f1::Mode::zen20,f1::Mode::zen30,f1::Mode::zen40};
    const uint32_t expectedValues[]={0,1,2,20,30,40};
    for(uint32_t requestValue=0;requestValue<6;++requestValue){
        f1::ExplicitPreset preset{};assert(f1::explicitPreset(requestValue,preset));
        assert(preset.target==expectedModes[requestValue]&&preset.value==expectedValues[requestValue]);
        assert(preset.firmwareMode==(requestValue<3?1:0));
    }
    {unsigned ecCalls=0,verifyCalls=0;uint64_t request=0;const char *status="idle";
     m.reset(180);m.buf[47]=0;++request;status="pending";
     auto result=f1::applyExplicitPreset(0,
         [&](const f1::ExplicitPreset &){++ecCalls;return false;},
         [&](const f1::ExplicitPreset &){++verifyCalls;return true;},
         [&](uint8_t mode,uint8_t &v,const char *&reason){return powerWrite.set(mode,v,reason);});
     status=f1::presetStatus(result);
     assert(result==f1::PresetResult::ecFailed&&!strcmp(status,"ec-failed")&&request==1);
     assert(ecCalls==1&&verifyCalls==0&&m.writes==0&&m.reads==0);}
    for(uint32_t requestValue=0;requestValue<6;++requestValue){
        unsigned ecCalls=0,verifyCalls=0;uint32_t typedReadback=0;uint64_t request=0;const char *status="idle";
        const uint8_t firmware=requestValue<3?1:0;
        m.reset(211);m.buf[47]=firmware?0:1;unsigned char before[513];memcpy(before,m.buf,sizeof(before));
        ++request;status="pending";
        auto result=f1::applyExplicitPreset(requestValue,
            [&](const f1::ExplicitPreset &preset){++ecCalls;typedReadback=preset.readback;return true;},
            [&](const f1::ExplicitPreset &preset){++verifyCalls;return typedReadback==preset.readback;},
            [&](uint8_t mode,uint8_t &v,const char *&reason){return powerWrite.set(mode,v,reason);});
        status=f1::presetStatus(result);
        assert(result==f1::PresetResult::applied&&!strcmp(status,"applied")&&request==1);
        assert(ecCalls==1&&verifyCalls==1&&m.writes==1&&m.reads==3&&m.buf[47]==firmware);
        for(uint64_t i=0;i<m.len;++i)if(i!=47)assert(m.buf[i]==before[i]);
    }
    {unsigned ecCalls=0,verifyCalls=0;uint64_t request=0;const char *status="idle";
     m.reset(180);m.buf[47]=0;m.available=false;++request;status="pending";
     auto result=f1::applyExplicitPreset(0,
         [&](const f1::ExplicitPreset &){++ecCalls;return true;},
         [&](const f1::ExplicitPreset &){++verifyCalls;return true;},
         [&](uint8_t mode,uint8_t &v,const char *&reason){return powerWrite.set(mode,v,reason);});
     status=f1::presetStatus(result);
     assert(result==f1::PresetResult::efiUnavailable&&!strcmp(status,"ec-applied-efi-unavailable"));
     assert(request==1&&ecCalls==1&&verifyCalls==1&&m.writes==0);}
    {unsigned ecCalls=0,verifyCalls=0;uint32_t typedReadback=0;uint64_t request=0;const char *status="idle";
     m.reset(180);m.buf[47]=0;m.writeStatus=1;m.mutateOnError=true;++request;status="pending";
     auto result=f1::applyExplicitPreset(0,
         [&](const f1::ExplicitPreset &preset){++ecCalls;typedReadback=preset.readback;return true;},
         [&](const f1::ExplicitPreset &preset){++verifyCalls;return typedReadback==preset.readback;},
         [&](uint8_t mode,uint8_t &v,const char *&reason){return powerWrite.set(mode,v,reason);});
     status=f1::presetStatus(result);
     assert(result==f1::PresetResult::efiWriteFailed&&!strcmp(status,"ec-applied-efi-write-failed"));
     assert(request==1&&ecCalls==1&&verifyCalls==1&&m.writes==1&&m.buf[47]==1);}
    {unsigned ecCalls=0,verifyCalls=0;uint64_t request=0;const char *status="idle";
     m.reset(180);m.buf[47]=0xfe;++request;status="pending";
     auto result=f1::applyExplicitPreset(0,
         [&](const f1::ExplicitPreset &){++ecCalls;return true;},
         [&](const f1::ExplicitPreset &){++verifyCalls;return true;},
         [&](uint8_t mode,uint8_t &v,const char *&reason){return powerWrite.set(mode,v,reason);});
     status=f1::presetStatus(result);
     assert(result==f1::PresetResult::efiSchemaInvalid&&!strcmp(status,"ec-applied-efi-schema-invalid"));
     assert(request==1&&ecCalls==1&&verifyCalls==1&&m.writes==0);}
    {unsigned ecCalls=0,verifyCalls=0;uint64_t request=0;const char *status="idle";
     m.reset(180);m.buf[47]=0;
     auto submit=[&](bool ecAllowed){
         ++request;status="pending";
         auto result=f1::applyExplicitPreset(0,
             [&](const f1::ExplicitPreset &){++ecCalls;return ecAllowed;},
             [&](const f1::ExplicitPreset &){++verifyCalls;return true;},
             [&](uint8_t mode,uint8_t &v,const char *&reason){return powerWrite.set(mode,v,reason);});
         status=f1::presetStatus(result);return result;
     };
     auto first=submit(true);assert(first==f1::PresetResult::applied&&request==1&&m.writes==1);
     auto second=submit(true);assert(second==f1::PresetResult::applied&&request==2&&m.writes==1);
     auto third=submit(false);assert(third==f1::PresetResult::ecFailed&&request==3&&!strcmp(status,"ec-failed")&&m.writes==1);}
    std::puts("PASS: combined explicit preset coordinator keeps EC first, status fresh, and firmware writes conditional");
    for(uint64_t len:{180,211,512}){
        m.reset(len);assert(ac.get(s,b)&&s&&!b);
        assert(ac.set(true,b)&&b&&m.writes==1);
        assert(ac.set(true,b)&&b&&m.writes==1);
        assert(ac.set(false,b)&&!b&&m.writes==2&&!m.locks);
        for(int inj:{1,2,3}){m.reset(len);m.inject=inj;assert(!ac.set(true,b)&&m.writes==1&&!m.locks);}
    }
    {m.reset(180);m.buf[94]=0;assert(ac.get(s,b)&&!s&&!b&&m.reads==1&&!m.writes&&!m.locks);}
    {m.reset(180);m.buf[94]=0;m.buf[95]=1;assert(ac.get(s,b)&&!s&&!b&&m.reads==1&&!m.writes&&!m.locks);}
    {m.reset(180);m.buf[94]=2;assert(!ac.get(s,b)&&!s&&!b&&m.reads==1&&!m.writes&&!m.locks);}
    for(auto len:{0,179,513}){m.reset(len);assert(!ac.set(true,b)&&!m.writes&&!m.locks);}
    for(auto flags:{0,3,6,15,39}){m.reset(180);m.flags=flags;assert(!ac.set(true,b)&&!m.writes&&!m.locks);}
    for(auto off:{94,95}){m.reset(180);m.buf[off]=2;assert(!ac.set(true,b)&&!m.writes&&!m.locks);}
    m.reset(180);m.buf[94]=0;assert(!ac.set(true,b)&&!m.writes&&!m.locks);
    IOACPIPlatformDevice dev;f1::hardware::Backend hw(&dev);m.reset(211);
    UInt32 selector=0,family=0;
    assert(hw.getRuntimeMode(selector,family)&&selector==0xA0&&family==0);
    dev.runtime=(0x00u<<8)|1;assert(hw.getRuntimeMode(selector,family)&&selector==0&&family==1);
    dev.runtime=(0x10u<<8)|2;assert(hw.getRuntimeMode(selector,family)&&selector==0x10&&family==2);
    dev.runtime=(0x77u<<8)|255;assert(hw.getRuntimeMode(selector,family)&&selector==0x77&&family==255);
    dev.runtime=0x10000;assert(!hw.getRuntimeMode(selector,family));
    dev.runtime=0;
    dev.oemBytes[0]=0x50;dev.oemBytes[1]=30;dev.oemBytes[2]=40;
    dev.oemBytes[51]=0x21;dev.oemBytes[52]=0x10;dev.oemBytes[53]=4;
    dev.oemBytes[54]=100;dev.oemBytes[55]=90;dev.oemBytes[56]=7;dev.oemBytes[57]=8;dev.oemBytes[58]=6;dev.oemBytes[59]=200;
    f1::hardware::OemSample oem{};
    assert(hw.getOemSample(oem)&&dev.oemReads==1&&oem.rawSnapshot[0]==0x50&&oem.rawSnapshot[59]==200);
    assert(oem.profileAndCurve[0]==0x50&&oem.profileAndCurve[1]==30&&oem.profileAndCurve[2]==40);
    assert(oem.controlGate==0x21&&oem.protectionControl==0x10&&oem.tableControl==4&&oem.fanAlert==1);
    assert(oem.cpuFanDuty==50&&oem.gpuFanDuty==45&&oem.cpuFanRpm==0x0708&&oem.gpuFanRpm==0x06C8);
    dev.oemLength=59;assert(!hw.getOemSample(oem));dev.oemLength=60;
    dev.oemReadable=false;assert(!hw.getOemSample(oem));dev.oemReadable=true;
    assert(hw.getUsbS5Configured(b)&&!b);
    assert(hw.prepareUsbS5()&&dev.prepareWrites==1&&m.writes==0);
    dev.configured=1;assert(!hw.prepareUsbS5()&&dev.prepareWrites==1&&m.writes==0);dev.configured=0;
    dev.capabilities=15;assert(!hw.prepareUsbS5()&&dev.prepareWrites==1&&m.writes==0);dev.capabilities=14;
    for(int behavior:{1,2,3,4}){
        IOACPIPlatformDevice post;f1::hardware::Backend postHw(&post);m.reset(211);post.prepareBehavior=behavior;
        assert(!postHw.prepareUsbS5()&&post.prepareWrites==1&&m.writes==0&&!m.locks);
    }
    {IOACPIPlatformDevice acOn;f1::hardware::Backend acHw(&acOn);m.reset(211);m.buf[95]=1;
     assert(!acHw.prepareUsbS5()&&!acOn.prepareWrites&&m.writes==0&&!m.locks);}
    {IOACPIPlatformDevice noAc;f1::hardware::Backend noAcHw(&noAc);m.reset(211);m.buf[94]=0;
     assert(!noAcHw.prepareUsbS5()&&!noAc.prepareWrites&&m.writes==0&&!m.locks);}
    {IOACPIPlatformDevice on;f1::hardware::Backend onHw(&on);m.reset(211);on.configured=1;on.usb=1;
     assert(onHw.prepareUsbS5On()&&on.prepareOnWrites==1&&on.capabilities==15&&on.configured==1&&on.usb==1&&m.buf[95]==0&&m.writes==0&&!m.locks);}
    {IOACPIPlatformDevice on;f1::hardware::Backend onHw(&on);m.reset(211);
     assert(!onHw.prepareUsbS5On()&&!on.prepareOnWrites&&m.writes==0&&!m.locks);}
    {IOACPIPlatformDevice on;f1::hardware::Backend onHw(&on);m.reset(211);on.configured=1;on.usb=1;on.capabilities=15;
     assert(!onHw.prepareUsbS5On()&&!on.prepareOnWrites&&m.writes==0&&!m.locks);}
    for(int behavior:{1,2,3,4,5}){
        IOACPIPlatformDevice post;f1::hardware::Backend postHw(&post);m.reset(211);post.configured=1;post.usb=1;post.prepareOnBehavior=behavior;
        assert(!postHw.prepareUsbS5On()&&post.prepareOnWrites==1&&m.writes==0&&!m.locks);
    }
    {IOACPIPlatformDevice acOn;f1::hardware::Backend acHw(&acOn);m.reset(211);m.buf[95]=1;acOn.configured=1;acOn.usb=1;
     assert(!acHw.prepareUsbS5On()&&!acOn.prepareOnWrites&&m.writes==0&&!m.locks);}
    {IOACPIPlatformDevice noAc;f1::hardware::Backend noAcHw(&noAc);m.reset(211);m.buf[94]=0;noAc.configured=1;noAc.usb=1;
     assert(!noAcHw.prepareUsbS5On()&&!noAc.prepareOnWrites&&m.writes==0&&!m.locks);}
    m.reset(211);
    assert(hw.setAcRecovery(true,b)&&b);
    assert(!hw.setUsbS5(true,b)&&dev.usbWrites==0);
    assert(hw.setAcRecovery(false,b)&&!b);
    assert(hw.setUsbS5(true,b)&&b);
    assert(!hw.setAcRecovery(true,b)&&m.writes==2);
    assert(hw.setUsbS5(false,b)&&!b);
    dev.readable=false;assert(!hw.setAcRecovery(true,b)&&m.writes==2);
    dev.readable=true;m.flags=3;assert(!hw.setUsbS5(true,b)&&dev.usbWrites==2);
    m.flags=7;dev.usb=1;m.buf[95]=1;
    assert(!hw.setUsbS5(true,b)&&!hw.setAcRecovery(true,b));
    assert(hw.setUsbS5(false,b)&&!b&&m.buf[95]==1);
}
'''
with tempfile.TemporaryDirectory() as tmp:
    d = Path(tmp)
    (d / "Headers").mkdir()
    (d / "IOKit/acpi").mkdir(parents=True)
    (d / "Headers/kern_efi.hpp").write_text(mock)
    (d / "IOKit/acpi/IOACPIPlatformDevice.h").write_text(device)
    (d / "test.cpp").write_text("#include <initializer_list>\n" + test)
    subprocess.run(["c++", "-std=c++14", "-Wall", "-Werror", "-I", str(d), "-I", str(src),
                    str(d/"test.cpp"), "-o", str(d/"test")], check=True)
    subprocess.run([str(d/"test")], check=True, cwd=d)
print("PASS: actual EFI client; unsupported/malformed variables, unchanged tails, failed/foreign readbacks, no blind writes")
