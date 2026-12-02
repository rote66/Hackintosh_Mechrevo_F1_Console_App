// Resident F1Console hardware service. Include inside F1Profile after the
// resident Service.inc block and before consoleCall/consoleSet.
f1::hardware::Backend hardwareBackend{nullptr};
f1::hardware::IdleBacklight hardwareIdle{};
uint64_t hardwareIdleProbeAt=0;
uint64_t hardwareIdleReadAt=0;
uint64_t hardwareOemSampleAt=0;
bool hardwareIdleAvailable=false;
const char *hardwareIdlePublishedState=nullptr;

void hardwareIdleState(const char *state) {
    if (!hardwareIdlePublishedState || strcmp(hardwareIdlePublishedState,state)) {
        setProperty("F1ConsoleBacklightIdleState",state);
        hardwareIdlePublishedState=state;
    }
}

static bool hardwareIdleRead(void *context, uint32_t &level) {
    auto *self = static_cast<F1Profile *>(context);
    bool power = false;
    return self && self->hardwareBackend.getKeyboardPower(power) && power &&
           self->hardwareBackend.getKeyboardBacklight(level);
}

static bool hardwareIdleWrite(void *context, uint32_t level) {
    auto *self = static_cast<F1Profile *>(context);
    if (!self) return false;
    bool power = false;
    if (!self->hardwareBackend.getKeyboardPower(power) || !power) return false;
    UInt32 readback = 0;
    return self->hardwareBackend.setKeyboardBacklight(level, readback) &&
           readback == level;
}

void hardwareFirmwarePowerMode() {
    uint8_t mode = 0xff;
    const char *readStatus = "efi-service-unavailable";
    if (f1::hardware::FirmwarePowerMode().get(mode, readStatus))
        setProperty("F1ConsoleFirmwarePowerMode", static_cast<uint64_t>(mode), 32);
    else
        removeProperty("F1ConsoleFirmwarePowerMode");
    setProperty("F1ConsoleFirmwarePowerModeReadStatus", readStatus);
}

void hardwareOemSampleClear(const char *status) {
    static const char *keys[] = {
        "F1ConsoleOEMSnapshotRaw", "F1ConsoleOEMProfileRaw", "F1ConsoleOEMFanSelector", "F1ConsoleOEMPL1",
        "F1ConsoleOEMPL2", "F1ConsoleOEMControlGate", "F1ConsoleOEMProtectionControl",
        "F1ConsoleOEMTableControl", "F1ConsoleOEMTableEnabled", "F1ConsoleOEMCurveMatch",
        "F1ConsoleOEMFanAlert", "F1ConsoleOEMCpuFanDuty",
        "F1ConsoleOEMGpuFanDuty", "F1ConsoleOEMCpuFanRpm", "F1ConsoleOEMGpuFanRpm"
    };
    for (unsigned i = 0; i < sizeof(keys) / sizeof(keys[0]); ++i) removeProperty(keys[i]);
    setProperty("F1ConsoleOEMSampleStatus", status);
}

const char *hardwareOemCurveMatch(const f1::hardware::OemSample &sample) const {
    struct Candidate { const f1::Image *image; const char *name; };
    const Candidate candidates[] = {
        {&tables.gaming, "gaming"}, {&tables.office, "office"},
        {&tables.perfLow, "performance-low"}, {&tables.perfMed, "performance-medium"},
        {&tables.zen20, "zen-20"}, {&tables.zen40, "zen-40"}
    };
    for (const auto &candidate : candidates) {
        bool matches = true;
        for (unsigned i = 0; i < sizeof(candidate.image->b); ++i) {
            const unsigned rawIndex = i < 19 ? i : i + 1;
            UInt8 actual = sample.profileAndCurve[rawIndex];
            UInt8 expected = candidate.image->b[i];
            if (i == 0) { actual &= 0xBF; expected &= 0xBF; }
            if (actual != expected) { matches = false; break; }
        }
        if (matches) return candidate.name;
    }
    return "no-match";
}

void hardwareOemSample() {
    setProperty("F1ConsoleOEMSampleStatus", "sampling");
    f1::hardware::OemSample sample{};
    if (!hardwareBackend.getOemSample(sample)) {
        hardwareOemSampleClear("unavailable");
        return;
    }
    static const char digits[] = "0123456789abcdef";
    char profile[103];
    char snapshot[121];
    for (unsigned i = 0; i < sizeof(sample.rawSnapshot); ++i) {
        snapshot[i * 2] = digits[sample.rawSnapshot[i] >> 4];
        snapshot[i * 2 + 1] = digits[sample.rawSnapshot[i] & 0x0F];
    }
    snapshot[120] = '\0';
    for (unsigned i = 0; i < sizeof(sample.profileAndCurve); ++i) {
        profile[i * 2] = digits[sample.profileAndCurve[i] >> 4];
        profile[i * 2 + 1] = digits[sample.profileAndCurve[i] & 0x0F];
    }
    profile[102] = '\0';
    setProperty("F1ConsoleOEMSnapshotRaw", snapshot);
    setProperty("F1ConsoleOEMProfileRaw", profile);
    setProperty("F1ConsoleOEMFanSelector", static_cast<uint64_t>(sample.profileAndCurve[0]), 32);
    setProperty("F1ConsoleOEMPL1", static_cast<uint64_t>(sample.profileAndCurve[1]), 32);
    setProperty("F1ConsoleOEMPL2", static_cast<uint64_t>(sample.profileAndCurve[2]), 32);
    setProperty("F1ConsoleOEMControlGate", static_cast<uint64_t>(sample.controlGate), 32);
    setProperty("F1ConsoleOEMProtectionControl", static_cast<uint64_t>(sample.protectionControl), 32);
    setProperty("F1ConsoleOEMTableControl", static_cast<uint64_t>(sample.tableControl), 32);
    setProperty("F1ConsoleOEMTableEnabled", static_cast<uint64_t>((sample.tableControl >> 2) & 1u), 32);
    setProperty("F1ConsoleOEMCurveMatch", hardwareOemCurveMatch(sample));
    setProperty("F1ConsoleOEMFanAlert", static_cast<uint64_t>(sample.fanAlert), 32);
    setProperty("F1ConsoleOEMCpuFanDuty", static_cast<uint64_t>(sample.cpuFanDuty), 32);
    setProperty("F1ConsoleOEMGpuFanDuty", static_cast<uint64_t>(sample.gpuFanDuty), 32);
    setProperty("F1ConsoleOEMCpuFanRpm", static_cast<uint64_t>(sample.cpuFanRpm), 32);
    setProperty("F1ConsoleOEMGpuFanRpm", static_cast<uint64_t>(sample.gpuFanRpm), 32);
    setProperty("F1ConsoleOEMSampleStatus", "sampled");
}

void hardwareOemSampleIfDue() {
    const uint64_t now = ms();
    if (now >= hardwareOemSampleAt) {
        hardwareOemSample();
        hardwareOemSampleAt = now + 5000;
    }
}

void hardwareUsbS5PrepareState() {
    const char *reason = "capability-unavailable";
    UInt32 mask = 0;
    if (hardwareBackend.capabilities(mask)) {
        if (mask & f1::hardware::kUsbS5) {
            reason = "already-supported";
        } else if (mask != 14u) {
            reason = "capability-unavailable";
        } else {
            bool configured = false;
            if (!hardwareBackend.getUsbS5Configured(configured)) {
                reason = "telemetry-unavailable";
            } else if (configured) {
                reason = "usb-already-configured";
            } else {
                bool acSupported = false, acEnabled = false;
                if (!f1::hardware::AcRecovery().get(acSupported, acEnabled))
                    reason = "ac-state-unknown";
                else if (!acSupported)
                    reason = "ac-unsupported";
                else if (acEnabled)
                    reason = "ac-enabled";
                else
                    reason = "ready";
            }
        }
    }
    setProperty("F1ConsoleUsbS5PrepareReady", static_cast<uint64_t>(!strcmp(reason, "ready") ? 1 : 0), 32);
    setProperty("F1ConsoleUsbS5PrepareReason", reason);
}

void hardwareUsbS5PrepareOnState() {
    const char *reason = "capability-unavailable";
    UInt32 mask = 0;
    if (hardwareBackend.capabilities(mask)) {
        if (mask & f1::hardware::kUsbS5) {
            reason = "already-supported";
        } else if (mask != 14u) {
            reason = "capability-unavailable";
        } else {
            bool configured = false;
            if (!hardwareBackend.getUsbS5Configured(configured)) {
                reason = "telemetry-unavailable";
            } else if (!configured) {
                reason = "usb-not-configured";
            } else {
                bool acSupported = false, acEnabled = false;
                if (!f1::hardware::AcRecovery().get(acSupported, acEnabled))
                    reason = "ac-state-unknown";
                else if (!acSupported)
                    reason = "ac-unsupported";
                else if (acEnabled)
                    reason = "ac-enabled";
                else
                    reason = "ready";
            }
        }
    }
    setProperty("F1ConsoleUsbS5PrepareOnReady", static_cast<uint64_t>(!strcmp(reason, "ready") ? 1 : 0), 32);
    setProperty("F1ConsoleUsbS5PrepareOnReason", reason);
}

void hardwareTelemetry() {
    bool configured = false;
    UInt32 selector = 0, family = 0;
    const bool configuredOk = hardwareBackend.getUsbS5Configured(configured);
    const bool modeOk = hardwareBackend.getRuntimeMode(selector, family);
    if (configuredOk)
        setProperty("F1ConsoleUsbS5Configured", static_cast<uint64_t>(configured ? 1 : 0), 32);
    else
        removeProperty("F1ConsoleUsbS5Configured");
    if (modeOk) {
        setProperty("F1ConsoleRuntimeModeSelector", static_cast<uint64_t>(selector), 32);
        if (family <= 2)
            setProperty("F1ConsoleRuntimeModeFamily", static_cast<uint64_t>(family), 32);
        else
            removeProperty("F1ConsoleRuntimeModeFamily");
    } else {
        removeProperty("F1ConsoleRuntimeModeSelector");
        removeProperty("F1ConsoleRuntimeModeFamily");
    }
    setProperty("F1ConsoleTelemetryStatus", configuredOk && modeOk ? "stable" :
                (configuredOk || modeOk ? "partial" : "unavailable"));
    hardwareOemSampleIfDue();
    hardwareUsbS5PrepareState();
    hardwareUsbS5PrepareOnState();
}

void hardwareProperties() {
    hardwareBackend.bind(dev);
    setProperty("F1ConsoleFirmwareReaderVersion", static_cast<uint64_t>(1), 32);
    UInt32 mask = 0;
    if (hardwareBackend.capabilities(mask)) {
        char value[64];
        snprintf(value, sizeof(value), "ec:%u", mask);
        setProperty("F1ConsoleHardwareCapabilities", value);
    } else {
        setProperty("F1ConsoleHardwareCapabilities", "unavailable");
    }
    bool usb = false, acEnabled = false;
    UInt32 battery = 0, keyboard = 0;
    if (hardwareBackend.getUsbS5(usb)) setProperty("F1ConsoleUsbS5", static_cast<uint64_t>(usb ? 1 : 0), 32);
    else removeProperty("F1ConsoleUsbS5");
    UInt32 typecMode = 0;
    if (hardwareBackend.getTypeCPriority(typecMode)) setProperty("F1ConsoleTypeCPort", static_cast<uint64_t>(typecMode), 32);
    else removeProperty("F1ConsoleTypeCPort");
    if (hardwareBackend.getBatteryHealth(battery)) setProperty("F1ConsoleBatteryHealth", static_cast<uint64_t>(battery), 32);
    else removeProperty("F1ConsoleBatteryHealth");
    if (hardwareBackend.getKeyboardBacklight(keyboard)) setProperty("F1ConsoleKeyboardBacklight", static_cast<uint64_t>(keyboard), 32);
    else removeProperty("F1ConsoleKeyboardBacklight");
    bool keyboardPower = false;
    if (hardwareBackend.getKeyboardPower(keyboardPower)) setProperty("F1ConsoleKeyboardPower", static_cast<uint64_t>(keyboardPower ? 1 : 0), 32);
    else removeProperty("F1ConsoleKeyboardPower");
    bool acSupported = false;
    f1::hardware::AcRecovery ac;
    if (ac.get(acSupported, acEnabled) && acSupported) {
        setProperty("F1ConsoleAcAutoPower", static_cast<uint64_t>(acEnabled ? 1 : 0), 32);
    } else {
        removeProperty("F1ConsoleAcAutoPower");
    }
    hardwareFirmwarePowerMode();
    hardwareIdle.configure(0, hardwareIdleRead, hardwareIdleWrite, this);
    uint64_t idleNow = 0;
    hardwareIdleAvailable=f1::hardware::IdleBacklight::hidIdleNanoseconds(idleNow);
    hardwareIdleProbeAt=ms()+3000;
    hardwareIdleReadAt=0;
    if (hardwareIdleAvailable)
        setProperty("F1ConsoleBacklightIdle", static_cast<uint64_t>(0), 32);
    else
        removeProperty("F1ConsoleBacklightIdle");
    hardwareIdleState("disabled");
    hardwareTelemetry();
}

void hardwarePowerState() {
    UInt32 mask = 0;
    if (hardwareBackend.capabilities(mask)) {
        char value[64];
        snprintf(value, sizeof(value), "ec:%u", mask);
        setProperty("F1ConsoleHardwareCapabilities", value);
    } else {
        setProperty("F1ConsoleHardwareCapabilities", "unavailable");
    }
    bool usb = false;
    if (hardwareBackend.getUsbS5(usb)) setProperty("F1ConsoleUsbS5", static_cast<uint64_t>(usb ? 1 : 0), 32);
    else removeProperty("F1ConsoleUsbS5");
    UInt32 typec = 0;
    if (hardwareBackend.getTypeCPriority(typec)) setProperty("F1ConsoleTypeCPort", static_cast<uint64_t>(typec), 32);
    else removeProperty("F1ConsoleTypeCPort");
    UInt32 battery = 0;
    if (hardwareBackend.getBatteryHealth(battery)) setProperty("F1ConsoleBatteryHealth", static_cast<uint64_t>(battery), 32);
    else removeProperty("F1ConsoleBatteryHealth");
    UInt32 keyboard = 0;
    if (hardwareBackend.getKeyboardBacklight(keyboard)) setProperty("F1ConsoleKeyboardBacklight", static_cast<uint64_t>(keyboard), 32);
    else removeProperty("F1ConsoleKeyboardBacklight");
    bool keyboardPower = false;
    if (hardwareBackend.getKeyboardPower(keyboardPower)) setProperty("F1ConsoleKeyboardPower", static_cast<uint64_t>(keyboardPower ? 1 : 0), 32);
    else removeProperty("F1ConsoleKeyboardPower");
    bool acSupported = false, acEnabled = false;
    if (f1::hardware::AcRecovery().get(acSupported, acEnabled) && acSupported)
        setProperty("F1ConsoleAcAutoPower", static_cast<uint64_t>(acEnabled ? 1 : 0), 32);
    else removeProperty("F1ConsoleAcAutoPower");
    hardwareFirmwarePowerMode();
    hardwareTelemetry();
}

bool hardwareSet(const char *command, UInt32 value) {
    if (!command) return false;
    UInt32 readback = 0;
    if (!strcmp(command, "usb_s5")) {
        if (value > 1) { hardwarePowerState(); return false; }
        bool state = false;
        if (!hardwareBackend.setUsbS5(value != 0, state)) { hardwarePowerState(); return false; }
        setProperty("F1ConsoleUsbS5", static_cast<uint64_t>(state ? 1 : 0), 32);
        return true;
    }
    if (!strcmp(command, "typec_port")) {
        if (!hardwareBackend.setTypeCPriority(value, readback)) { hardwarePowerState(); return false; }
        setProperty("F1ConsoleTypeCPort", static_cast<uint64_t>(readback), 32);
        return true;
    }
    if (!strcmp(command, "battery_health")) {
        if (!hardwareBackend.setBatteryHealth(value, readback)) { hardwarePowerState(); return false; }
        setProperty("F1ConsoleBatteryHealth", static_cast<uint64_t>(readback), 32);
        return true;
    }
    if (!strcmp(command, "keyboard_backlight")) {
        if (!hardwareBackend.setKeyboardBacklight(value, readback)) { hardwarePowerState(); return false; }
        hardwareIdle.noteManualLevel(readback);
        setProperty("F1ConsoleKeyboardBacklight", static_cast<uint64_t>(readback), 32);
        if (hardwareIdleAvailable) setProperty("F1ConsoleBacklightIdle",static_cast<uint64_t>(hardwareIdle.timeoutSeconds()),32);
        hardwareIdleState(hardwareIdle.enabled() ? "ready" : "disabled");
        return true;
    }
    if (!strcmp(command, "keyboard_power")) {
        if (value > 1) { hardwarePowerState(); return false; }
        bool state = false;
        if (!hardwareBackend.setKeyboardPower(value != 0, state)) { hardwarePowerState(); return false; }
        hardwareIdle.noteManualLevel(state ? 1u : 0u);
        setProperty("F1ConsoleKeyboardPower", static_cast<uint64_t>(state ? 1 : 0), 32);
        if (hardwareIdleAvailable) setProperty("F1ConsoleBacklightIdle",static_cast<uint64_t>(hardwareIdle.timeoutSeconds()),32);
        hardwareIdleState(hardwareIdle.enabled() ? "ready" : "disabled");
        return true;
    }
    if (!strcmp(command, "ac_auto_power")) {
        if (value > 1) { hardwarePowerState(); return false; }
        bool acReadback = false;
        if (!hardwareBackend.setAcRecovery(value != 0, acReadback)) { hardwarePowerState(); return false; }
        setProperty("F1ConsoleAcAutoPower", static_cast<uint64_t>(acReadback ? 1 : 0), 32);
        return true;
    }
    if (!strcmp(command, "usb_s5_prepare")) {
        if (value != 1 || !hardwareBackend.prepareUsbS5()) { hardwarePowerState(); return false; }
        return true;
    }
    if (!strcmp(command, "usb_s5_prepare_on")) {
        if (value != 1 || !hardwareBackend.prepareUsbS5On()) { hardwarePowerState(); return false; }
        return true;
    }
    if (!strcmp(command, "backlight_idle")) {
        if (value != 0 && value != 15 && value != 30) return false;
        if (value) {
            uint64_t idleNow = 0;
            UInt32 level = 0;
            hardwareIdleAvailable=f1::hardware::IdleBacklight::hidIdleNanoseconds(idleNow);
            if (!hardwareIdleAvailable || !hardwareIdleRead(this, level)) {
                hardwareIdleState("disabled");
                return false;
            }
        }
        if (!hardwareIdle.restoreArmed()) return false;
        if (!hardwareIdle.configure(value, hardwareIdleRead, hardwareIdleWrite, this)) return false;
        hardwareIdleReadAt=0;
        setProperty("F1ConsoleBacklightIdle", static_cast<uint64_t>(value), 32);
        hardwareIdleState(value && hardwareIdleAvailable ? "pending" : "disabled");
        return true;
    }
    return false;
}

void hardwareTick() {
    const uint64_t now=ms();
    hardwareOemSampleIfDue();
    if (now>=hardwareIdleProbeAt) {
        hardwareIdleProbeAt=now+3000;
        uint64_t idleNow=0;
        hardwareIdleAvailable=f1::hardware::IdleBacklight::hidIdleNanoseconds(idleNow);
        if (hardwareIdleAvailable)
            setProperty("F1ConsoleBacklightIdle",static_cast<uint64_t>(hardwareIdle.foreignState() ? 0 : hardwareIdle.timeoutSeconds()),32);
        else
            removeProperty("F1ConsoleBacklightIdle");
    }
    if (hardwareIdle.foreignState()) {
        setProperty("F1ConsoleBacklightIdle",static_cast<uint64_t>(0),32);
        hardwareIdleState("foreign");
    } else if (!hardwareIdle.enabled()) {
        hardwareIdleState("disabled");
    } else if (!hardwareIdleAvailable) {
        hardwareIdleState("disabled");
    } else if (now>=hardwareIdleReadAt) {
        hardwareIdleReadAt=now+1000;
        if (hardwareIdle.tick()) {
            hardwareIdleState(hardwareIdle.armed() ? "dimmed" : "ready");
        } else {
            if (hardwareIdle.foreignState())
                setProperty("F1ConsoleBacklightIdle",static_cast<uint64_t>(0),32);
            hardwareIdleState(hardwareIdle.foreignState() ? "foreign" : "disabled");
        }
    }
}

bool hardwareSleep() {
    hardwareOemSampleClear("sleeping");
    hardwareOemSampleAt = 0;
    return hardwareIdle.restoreArmed();
}
