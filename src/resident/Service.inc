private:
    struct TaskRefs {
        using Task=task_t;
        static void retain(Task t) { task_reference(t); }
        static void release(Task t) { task_deallocate(t); }
    };
    f1::AppGrant<TaskRefs> appGrant;
    char grantTicket[32]{};
    unsigned grantNumber=0;
    IOReturn sessionRequest(OSDictionary *d,OSString *op) {
        const auto caller=current_task();
        auto ticket=OSDynamicCast(OSString,d->getObject("F1ConsoleTicket"));
        if (!lock || !caller) return kIOReturnNotReady;
        IOLockLock(lock);
        IOReturn rc=kIOReturnBadArgument;
        if (closing || !running) rc=kIOReturnNotReady;
        else if (op->isEqualTo("close") && d->getCount()==1) { appGrant.close(caller); rc=kIOReturnSuccess; }
        else if (op->isEqualTo("prepare") && d->getCount()==1) {
            grantNumber=appGrant.prepare(caller);
            snprintf(grantTicket,sizeof(grantTicket),"%llx-%x",static_cast<unsigned long long>(getRegistryEntryID()),grantNumber);
            rc=grantNumber && setProperty("F1ConsolePendingTicket",grantTicket)?kIOReturnSuccess:kIOReturnNoResources;
        } else if (ticket && d->getCount()==2 && grantNumber && ticket->isEqualTo(grantTicket)) {
            if (op->isEqualTo("check")) rc=appGrant.check(caller,grantNumber)?kIOReturnSuccess:kIOReturnNotPrivileged;
            if (op->isEqualTo("grant")) {
                const bool admin=IOUserClient::clientHasPrivilege(caller,kIOClientPrivilegeAdministrator)==kIOReturnSuccess;
                rc=appGrant.grant(grantNumber,admin)?kIOReturnSuccess:kIOReturnNotPrivileged;
            }
        }
        IOLockUnlock(lock); return rc;
    }
    IOWorkLoop *loop=nullptr;
    IOTimerEventSource *timer=nullptr;
    bool awake=true, running=false;
    unsigned sequence=0;
    f1::Resident<F1Profile> control{*this,tables};
    f1::Touchpad<F1Profile> touch{*this};
    IOService *pad=nullptr;
    IOHIDDevice *padHID=nullptr;
    unsigned padSequence=0;
    unsigned padPacket=~0u;
    const char *padFailure=nullptr;
    bool touchpadHotkey=true;
    f1::Mode publishedMode=f1::Mode::unknown;
    bool publishedBoost=false, publishedConsoleState=false;
    bool profileTelemetryDue=false;
    static IOHIDDevice *internalPad(IOService *s) {
        IOHIDDevice *hid=nullptr;
        // VoodooI2C's device nub publishes its backing ACPI device here.
        for (IOService *n=s;n;n=n->getProvider()) {
            if (n->metaCast("VoodooI2CHIDDevice")) {
                hid=OSDynamicCast(IOHIDDevice,n);
                auto vid=OSDynamicCast(OSNumber,n->getProperty("VendorID"));
                auto pid=OSDynamicCast(OSNumber,n->getProperty("ProductID"));
                if (!vid || !pid || vid->unsigned32BitValue()!=0x093a || pid->unsigned32BitValue()!=0x0255) return nullptr;
            }
            auto obj=n->copyProperty("acpi-device");
            auto acpi=OSDynamicCast(IOACPIPlatformDevice,obj);
            OSObject *value=nullptr;
            bool ok=acpi && acpi->evaluateObject("_HID",&value)==kIOReturnSuccess;
            auto str=OSDynamicCast(OSString,value);
            ok=ok && str && str->isEqualTo("UNIW0001");
            OSSafeReleaseNULL(value); OSSafeReleaseNULL(obj);
            if (ok && hid && !hid->isInactive()) return hid;
        }
        return nullptr;
    }
    static void fired(OSObject *owner,IOTimerEventSource *) {
        auto self=OSDynamicCast(F1Profile,owner);
        if (!self) return;
        IOLockLock(self->lock);
        if (self->running && self->awake) {
            UInt32 packet=0;
            if (self->integer("TPKT",packet)) {
                if (self->padPacket!=packet) {
                    self->padPacket=packet; self->event("F1PadEvents",packet>>2);
                    self->setProperty("F1PadAction",!self->touchpadHotkey?"disabled":!packet?"none":(packet&3)==0?"toggle":(packet&3)==1?"enable":"disable");
                }
                if (self->touchpadHotkey) self->touch.tick(packet);
                else self->touch.prime(packet);
            }
            // The ACPI callback only queues this worker; sync EFI after a completed switch.
            self->control.tick(self->ms());
            const bool acceptedPhysicalF5=self->control.takeAcceptedPhysicalF5();
            self->publishConsoleState();
            if (acceptedPhysicalF5) self->syncPhysicalF5Firmware();
            const bool queued=self->control.hasQueuedModeKey();
            if (!queued) {
                if (self->profileTelemetryDue) {
                    self->profileTelemetryDue=false; self->hardwarePowerState();
                }
                self->hardwareTick();
            }
            self->timer->setTimeoutMS(queued?1:300);
        }
        IOLockUnlock(self->lock);
    }
    static bool known(const f1::Image &image,const char (&hex)[101]) {
        static const char digits[]="0123456789ABCDEF";
        for (unsigned i=0;i<50;++i)
            if (hex[i*2]!=digits[image.b[i]>>4] || hex[i*2+1]!=digits[image.b[i]&15]) return false;
        return true;
    }
    void clearConsoleState() {
        publishedConsoleState=false;
        removeProperty("F1ConsolePerformance");
        removeProperty("F1ConsoleZenDb");
        removeProperty("F1ConsoleBoost");
        removeProperty("F1ConsoleProfileEntry");
    }
    void publishConsoleState() {
        const auto coldValue=control.coldStartAvailable()?1u:0u;
        auto coldObject=copyProperty("F1ConsoleColdStart");
        auto currentCold=OSDynamicCast(OSNumber,coldObject);
        if (!currentCold || currentCold->unsigned32BitValue()!=coldValue)
            setProperty("F1ConsoleColdStart",static_cast<uint64_t>(coldValue),32);
        OSSafeReleaseNULL(coldObject);
        if (!control.verifiedActive()) {
            if (publishedConsoleState) { clearConsoleState(); hardwarePowerState(); }
            return;
        }
        const auto mode=control.profile();
        const bool boost=control.boostEnabled();
        if (publishedConsoleState && publishedMode==mode && publishedBoost==boost) return;
        if (mode==f1::Mode::coldStart) {
            removeProperty("F1ConsolePerformance");
            removeProperty("F1ConsoleZenDb");
            setProperty("F1ConsoleProfileEntry","cold-start");
            setProperty("F1ConsoleBoost",static_cast<uint64_t>(boost?1:0),32);
            publishedMode=mode; publishedBoost=boost; publishedConsoleState=true;
            profileTelemetryDue=true;
            return;
        }
        int performance=-1, zen=-1;
        switch (mode) {
            case f1::Mode::empty80:
            case f1::Mode::empty00:
            case f1::Mode::emptyA0: break;
            case f1::Mode::perfLow: performance=0; break;
            case f1::Mode::perfMed: performance=1; break;
            case f1::Mode::perfHigh:
            case f1::Mode::gaming: performance=2; break;
            case f1::Mode::zen20: zen=20; break;
            case f1::Mode::zen30:
            case f1::Mode::office: zen=30; break;
            case f1::Mode::zen40: zen=40; break;
            default: clearConsoleState(); return;
        }
        if (performance >= 0) setProperty("F1ConsolePerformance",static_cast<uint64_t>(performance),32);
        else removeProperty("F1ConsolePerformance");
        if (zen >= 0) setProperty("F1ConsoleZenDb",static_cast<uint64_t>(zen),32);
        else removeProperty("F1ConsoleZenDb");
        setProperty("F1ConsoleProfileEntry",mode==f1::Mode::empty80?"empty80":
            mode==f1::Mode::empty00?"empty00":mode==f1::Mode::emptyA0?"emptyA0":"preset");
        setProperty("F1ConsoleBoost",static_cast<uint64_t>(boost?1:0),32);
        publishedMode=mode; publishedBoost=boost; publishedConsoleState=true;
        profileTelemetryDue=true;
    }
    void quiesce() {
        IOLockLock(lock);
        if (running) {
            running=false; appGrant.clear(); touch.suspend(); control.stop();
            publishConsoleState();
        }
        (void)hardwareSleep();
        IOLockUnlock(lock);
        timer->cancelTimeout();
    }
public:
    bool residentConsoleSet(const char *command, UInt32 value) {
        if (!strcmp(command,"touchpad_hotkey")) {
            if (value>1) return false;
            if (!value && !touch.recover()) return false;
            UInt32 packet=0;
            if (value && !integer("TPKT",packet)) return false;
            touchpadHotkey=value!=0;
            if (value) { touch.prime(packet); padPacket=packet; }
            setProperty("F1ConsoleTouchpadHotkey",static_cast<uint64_t>(touchpadHotkey?1:0),32);
            return true;
        }
        if (!strcmp(command,"boost")) return control.consoleBoost(value!=0);
        f1::Mode target=f1::Mode::unknown;
        if (!strcmp(command,"performance")) {
            if (value>2) return false;
            target=value==0?f1::Mode::perfLow:value==1?f1::Mode::perfMed:f1::Mode::perfHigh;
        } else if (!strcmp(command,"zen_db")) {
            target=value==20?f1::Mode::zen20:value==30?f1::Mode::zen30:value==40?f1::Mode::zen40:f1::Mode::unknown;
        } else return false;
        return target!=f1::Mode::unknown && control.consoleProfile(target);
    }
    IOReturn setProperties(OSObject *obj) override {
        auto d=OSDynamicCast(OSDictionary,obj);
        auto session=d?OSDynamicCast(OSString,d->getObject("F1ConsoleSession")):nullptr;
        if (session) return sessionRequest(d,session);
        if (!d || !d->getObject("F1ConsoleCommand")) return kIOReturnUnsupported;
        return consoleProperties(obj);
    }
    bool padOpen() {
        padFailure=nullptr;
        auto match=serviceMatching("VoodooI2CPrecisionTouchpadHIDEventDriver");
        auto it=match?getMatchingServices(match):nullptr;
        OSSafeReleaseNULL(match);
        if (!it) { padFailure="no-precision-driver"; return false; }
        while (auto s=OSDynamicCast(IOService,it->getNextObject())) {
            if (s->isInactive()) continue;
            auto hid=internalPad(s); if (!hid) continue;
            if (pad) { padClose(); break; }
            s->retain(); pad=s; hid->retain(); padHID=hid;
        }
        it->release(); if (!pad) padFailure="no-unique-uniw-pixart"; return pad!=nullptr;
    }
    void padClose() { OSSafeReleaseNULL(pad); OSSafeReleaseNULL(padHID); }
    bool padRead(bool &on) {
        // Upstream returns success even for ignored messages. Opposite sentinels
        // prove it filled both replies rather than leaving the input untouched.
        bool a=false,b=true;
        if (!pad || pad->isInactive() ||
            pad->message(iokit_vendor_specific_msg(101),this,&a)!=kIOReturnSuccess ||
            pad->message(iokit_vendor_specific_msg(101),this,&b)!=kIOReturnSuccess || a!=b) {
            if (!padFailure) padFailure="input-state-unreadable"; return false;
        }
        on=a; return true;
    }
    bool padSet(bool on) { return pad && !pad->isInactive() && pad->message(iokit_vendor_specific_msg(100),this,&on)==kIOReturnSuccess; }
    bool padLED(bool lit) {
        if (!padHID || padHID->isInactive()) return false;
        // UNIW0001 / 093a:0255: feature 7 controls surface + buttons and the
        // corner lamp. Do not issue this report to a virtual or generic mouse.
        UInt8 data[2]={7,0xff};
        auto mem=IOBufferMemoryDescriptor::withBytes(data,sizeof(data),kIODirectionInOut);
        if (!mem) return false;
        auto get=[&](UInt8 *b) {
            mem->writeBytes(0,b,2);
            return padHID->getReport(mem,kIOHIDReportTypeFeature,7)==kIOReturnSuccess &&
                mem->readBytes(0,b,2)==2;
        };
        auto put=[&](UInt8 *b) {
            return mem->writeBytes(0,b,2)==2 && padHID->setReport(mem,kIOHIDReportTypeFeature,7)==kIOReturnSuccess;
        };
        bool ok=f1::pixartLamp(lit,get,put);
        if (!ok && !padFailure) padFailure="pixart-feature-07-unconfirmed";
        mem->release(); return ok;
    }
    void padNotice(const char *s) {
        char value[32]; snprintf(value,sizeof(value),"%u:%s",++padSequence,s);
        setProperty("F1PadDetail",strcmp(s,"pad-error")==0?(padFailure?padFailure:"input-or-device-unconfirmed"):"verified");
        setProperty("F1PadNotice",value);
    }
    IOReturn message(UInt32 type,IOService *sender,void *arg) override {
        if (type==kIOACPIMessageDeviceNotification && sender==dev) {
            // Never wait on the worker from an ACPI callback. The AML counters retain edges.
            if (lock && IOLockTryLock(lock)) {
                if (running && awake) timer->setTimeoutMS(1);
                IOLockUnlock(lock);
            }
            return kIOReturnSuccess;
        }
        return IOService::message(type,sender,arg);
    }
    void state(const char *s) { setProperty("F1State",s); }
    void notice(const char *s) {
        char value[32]; snprintf(value,sizeof(value),"%u:%s",++sequence,s);
        setProperty("F1Notice",value);
    }
    bool start(IOService *provider) override {
        if (!IOService::start(provider) || !(dev=OSDynamicCast(IOACPIPlatformDevice,provider))) return false;
        UInt32 v=0;
        if (!dsdt() || !integer("RVER",v) || v!=27 ||
            !block("GMNG",&tables.gaming,50) || !block("OFFC",&tables.office,50) ||
            !block("GLOW",&tables.perfLow,50) || !block("GMED",&tables.perfMed,50) ||
            !block("GMNG",&tables.perfHigh,50) || !block("OLOW",&tables.zen20,50) ||
            !block("OFFC",&tables.zen30,50) || !block("OHIG",&tables.zen40,50) ||
            !known(tables.perfLow,"00233C363C414649FFFFFFFFFFFFFFFFFFFFFF2D39404248FFFFFFFFFFFFFFFFFFFF00323C46647878787878787878787878") ||
            !known(tables.perfMed,"00323C363C4146494B4D4FFFFFFFFFFFFFFFFF2D394042484A4C4EFFFFFFFFFFFFFF00323C4664788CA0AAAAAAAAAAAAAAAA") ||
            !known(tables.perfHigh,"003C3C363C4146494B4D4F51FFFFFFFFFFFFFF2D394042484A4C4E50FFFFFFFFFFFF00323C4664788CA0AAC8C8C8C8C8C8C8") ||
            !known(tables.zen20,"A01428363CFFFFFFFFFFFFFFFFFFFFFFFFFFFF2D39FFFFFFFFFFFFFFFFFFFFFFFFFF00323C3C3C3C3C3C3C3C3C3C3C3C3C3C") ||
            !known(tables.zen30,"A01E28363C4146FFFFFFFFFFFFFFFFFFFFFFFF2D394042FFFFFFFFFFFFFFFFFFFFFF00323C46646464646464646464646464") ||
            !known(tables.zen40,"A02828363C4146494BFFFFFFFFFFFFFFFFFFFF2D394042484AFFFFFFFFFFFFFFFFFF00323C4664788C8C8C8C8C8C8C8C8C8C")) return false;
        if (!integer("OPRG",v)) return false;
        oemSerial=v>>8;
        if (!(lock=IOLockAlloc()) || !(loop=IOWorkLoop::workLoop()) ||
            !(timer=IOTimerEventSource::timerEventSource(this,fired)) ||
            loop->addEventSource(timer)!=kIOReturnSuccess) return false;
        setProperty("F1Capabilities","resident-v3,console-v1");
        auto consoleVersion=OSNumber::withNumber(1,32);
        if (!consoleVersion) return false;
        setProperty("F1ConsoleVersion",consoleVersion); consoleVersion->release();
        setProperty("F1ConsoleCapabilities","zen_db:20,30,40;performance:0,1,2;preset:0,1,2,3,4,5;boost:0,1;cold_start:1;touchpad_hotkey:0,1;keyboard_power:0,1");
        setProperty("F1ConsolePresetRequest",presetRequest,64);
        removeProperty("F1ConsolePresetTarget");
        removeProperty("F1ConsolePresetStatus");
        setProperty("F1ConsoleHotkeyFirmwareSyncSequence",hotkeyFirmwareSyncSequence,64);
        removeProperty("F1ConsoleHotkeyFirmwareSyncTarget");
        setProperty("F1ConsoleHotkeyFirmwareSyncStatus","idle");
        setProperty("F1ConsoleHotkeyFirmwareSyncReason","no-accepted-fn-f5");
        setProperty("F1Notice","0:ready"); setProperty("F1PadNotice","0:ready");
        setProperty("F1ConsoleTouchpadHotkey",static_cast<uint64_t>(1),32);
        setProperty("F1ConsoleFanProtectionRecovery","idle");
        clearConsoleState(); setProperty("F1ConsoleColdStart",static_cast<uint64_t>(0),32);
        fanState("unconfirmed"); state("waiting-power");
        static IOPMPowerState states[]={{1,0,0,0},{1,kIOPMDeviceUsable,kIOPMPowerOn,kIOPMPowerOn}};
        PMinit(); provider->joinPMtree(this);
        if (registerPowerDriver(this,states,2)!=kIOReturnSuccess) {
            PMstop(); loop->removeEventSource(timer); return false;
        }
        hardwareProperties();
        publishConsoleState();
        registerService();
        IOLockLock(lock); running=true;
        if (awake) timer->setTimeoutMS(1500);
        IOLockUnlock(lock);
        return true;
    }
    IOReturn setPowerState(unsigned long ordinal,IOService *) override {
        IOLockLock(lock);
        awake=ordinal!=0;
        if (running) {
            if (awake) { hardwarePowerState(); timer->setTimeoutMS(1500); }
            else { touch.suspend(); control.suspend(); publishConsoleState(); (void)hardwareSleep(); }
        }
        IOLockUnlock(lock); return kIOPMAckImplied;
    }
    void systemWillShutdown(IOOptionBits reason) override {
        quiesce(); IOService::systemWillShutdown(reason);
    }
    void stop(IOService *provider) override {
        quiesce(); PMstop(); loop->removeEventSource(timer); IOService::stop(provider);
    }
    void free() override {
        appGrant.clear();
        OSSafeReleaseNULL(timer); OSSafeReleaseNULL(loop);
        if (lock) IOLockFree(lock); IOService::free();
    }
