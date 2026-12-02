#ifndef F1CONSOLE_HARDWARE_HPP
#define F1CONSOLE_HARDWARE_HPP

#include <IOKit/acpi/IOACPIPlatformDevice.h>
#include "HardwareEFI.hpp"

namespace f1 {
namespace hardware {

// These bits are deliberately limited to controls backed by the PH4TRX1 OEM
// EC implementation. AC recovery and keyboard idle are exposed by the
// separate HardwareEFI/HardwareIdle helpers with their own refusal checks.
enum Capability : UInt32 {
    kUsbS5        = 1u << 0,
    kTypeCPriority = 1u << 1,
    kBatteryHealth = 1u << 2,
    kKeyboardBacklight = 1u << 3,
};

struct OemSample {
    UInt8 rawSnapshot[60];
    UInt8 profileAndCurve[51];
    UInt8 controlGate;
    UInt8 protectionControl;
    UInt8 tableControl;
    UInt32 fanAlert;
    UInt32 cpuFanDuty;
    UInt32 gpuFanDuty;
    UInt32 cpuFanRpm;
    UInt32 gpuFanRpm;
};

class Backend {
    IOACPIPlatformDevice *device;
    static constexpr UInt32 kReadError = 0xFFFFFFFFu;

    bool call(const char *name, UInt32 arg, UInt32 &result) const {
        if (!device) return false;
        OSObject *args[1] = {OSNumber::withNumber(arg, 32)};
        if (!args[0]) return false;
        const auto rc = device->evaluateInteger(name, &result, args, 1);
        args[0]->release();
        return rc == kIOReturnSuccess;
    }

    bool read(const char *name, UInt32 &result) const {
        if (!device) return false;
        return device->evaluateInteger(name, &result) == kIOReturnSuccess;
    }

public:
    explicit Backend(IOACPIPlatformDevice *d = nullptr) : device(d) {}
    void bind(IOACPIPlatformDevice *d) { device = d; }

    bool capabilities(UInt32 &mask) const { return read("F1CP", mask); }

    // Setters return the readback value plus one, so zero is unambiguously
    // refusal while the valid off/performance/level-zero states remain usable.
    bool setUsbS5(bool on, bool &readback) const {
        if (on) {
            // AC auto-boot and S5 USB charging are mutually exclusive. Fail
            // closed when the EFI state cannot be read or is unsupported.
            bool acSupported = false, acEnabled = false;
            AcRecovery ac;
            if (!ac.get(acSupported, acEnabled) || !acSupported || acEnabled)
                return false;
        }
        UInt32 v = 0; if (!call("F1US", on ? 1u : 0u, v) || v == 0) return false;
        readback = (v - 1u) != 0; return true;
    }
    bool getUsbS5(bool &on) const {
        UInt32 v = 0; if (!read("F1UG", v) || v == kReadError || v > 1) return false;
        on = v != 0; return true;
    }
    bool getUsbS5Configured(bool &on) const {
        UInt32 v = 0; if (!read("F1SC", v) || v == kReadError || v > 1) return false;
        on = v != 0; return true;
    }
    bool prepareUsbS5() const {
        UInt32 mask = 0;
        if (!capabilities(mask) || mask != 14u) return false;
        bool configured = false;
        if (!getUsbS5Configured(configured) || configured) return false;
        bool acSupported = false, acEnabled = false;
        if (!AcRecovery().get(acSupported, acEnabled) || !acSupported || acEnabled)
            return false;
        UInt32 result = 0;
        if (!call("F1SP", 1u, result) || result != 1) return false;
        if (!capabilities(mask) || mask != 15u) return false;
        bool enabled = true;
        if (!getUsbS5(enabled) || enabled) return false;
        if (!getUsbS5Configured(configured) || configured) return false;
        return AcRecovery().get(acSupported, acEnabled) && acSupported && !acEnabled;
    }
    bool prepareUsbS5On() const {
        UInt32 mask = 0;
        if (!capabilities(mask) || mask != 14u) return false;
        bool configured = false;
        if (!getUsbS5Configured(configured) || !configured) return false;
        bool acSupported = false, acEnabled = false;
        if (!AcRecovery().get(acSupported, acEnabled) || !acSupported || acEnabled)
            return false;
        UInt32 result = 0;
        if (!call("F1SO", 1u, result) || result != 1) return false;
        if (!capabilities(mask) || mask != 15u) return false;
        bool enabled = false;
        if (!getUsbS5(enabled) || !enabled) return false;
        if (!getUsbS5Configured(configured) || !configured) return false;
        return AcRecovery().get(acSupported, acEnabled) && acSupported && !acEnabled;
    }
    bool getRuntimeMode(UInt32 &selector, UInt32 &family) const {
        UInt32 v = 0; if (!read("F1RM", v) || v == kReadError) return false;
        if (v > 0xFFFFu) return false;
        selector = (v >> 8) & 0xFF;
        family = v & 0xFF;
        return family == 0 || family == 1 || family == 2 || family == 0xFF;
    }

    bool getOemSample(OemSample &sample) const {
        if (!device) return false;
        OSObject *result = nullptr;
        const auto rc = device->evaluateObject("F1OC", &result);
        auto data = OSDynamicCast(OSData, result);
        const bool ok = rc == kIOReturnSuccess && data && data->getLength() == sizeof(sample.rawSnapshot) && data->getBytesNoCopy();
        if (ok) {
            const auto *bytes = static_cast<const UInt8 *>(data->getBytesNoCopy());
            memcpy(sample.rawSnapshot, bytes, sizeof(sample.rawSnapshot));
            memcpy(sample.profileAndCurve, bytes, sizeof(sample.profileAndCurve));
            sample.controlGate = bytes[51];
            sample.protectionControl = bytes[52];
            sample.tableControl = bytes[53];
            sample.fanAlert = (bytes[51] >> 5) & 1u;
            sample.cpuFanDuty = bytes[54] / 2u;
            sample.gpuFanDuty = bytes[55] / 2u;
            sample.cpuFanRpm = (static_cast<UInt32>(bytes[56]) << 8) | bytes[57];
            sample.gpuFanRpm = (static_cast<UInt32>(bytes[58]) << 8) | bytes[59];
        }
        OSSafeReleaseNULL(result);
        return ok;
    }

    bool setAcRecovery(bool enable, bool &readback) const {
        if (enable) {
            bool usb = false;
            if (!getUsbS5(usb) || usb) return false;
        }
        AcRecovery ac;
        return ac.set(enable, readback);
    }

    bool setTypeCPriority(UInt32 mode, UInt32 &readback) const {
        UInt32 v = 0; if (mode < 1 || mode > 2 || !call("F1TC", mode, v) || v == 0) return false;
        readback = v; return true;
    }
    bool getTypeCPriority(UInt32 &mode) const {
        UInt32 v = 0; if (!read("F1TG", v) || v == kReadError || v < 1 || v > 2) return false;
        mode = v; return true;
    }

    bool setBatteryHealth(UInt32 mode, UInt32 &readback) const {
        UInt32 v = 0; if (mode > 2 || !call("F1BH", mode, v) || v == 0) return false;
        readback = v - 1u; return true;
    }
    bool getBatteryHealth(UInt32 &mode) const {
        UInt32 v = 0; if (!read("F1BG", v) || v == kReadError || v > 2) return false;
        mode = v; return true;
    }

    bool setKeyboardBacklight(UInt32 level, UInt32 &readback) const {
        UInt32 v = 0; if (level > 2 || !call("F1KB", level, v) || v == 0) return false;
        readback = v - 1u; return true;
    }
    bool getKeyboardBacklight(UInt32 &level) const {
        UInt32 v = 0; if (!read("F1KG", v) || v == kReadError || v > 2) return false;
        level = v; return true;
    }

    bool setKeyboardPower(bool on, bool &readback) const {
        UInt32 v = 0; if (!call("F1KP", on ? 1u : 0u, v) || v == 0) return false;
        readback = (v - 1u) != 0; return true;
    }
    bool getKeyboardPower(bool &on) const {
        UInt32 v = 0; if (!read("F1PG", v) || v == kReadError || v > 1) return false;
        on = v != 0; return true;
    }
};

} // namespace hardware
} // namespace f1

#endif
