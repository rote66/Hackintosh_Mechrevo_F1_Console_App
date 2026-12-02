#ifndef F1CONSOLE_HARDWARE_IDLE_HPP
#define F1CONSOLE_HARDWARE_IDLE_HPP

#ifndef F1_IDLE_HOST_TEST
#include <IOKit/IOService.h>
#include <libkern/c++/OSData.h>
#include <libkern/c++/OSNumber.h>
#include <libkern/c++/OSSerialize.h>
#include <libkern/c++/OSUnserialize.h>
#endif
#include <stdint.h>
#include <string.h>

namespace f1 {
namespace hardware {

// The OEM service uses 15- and 30-second keyboard-close presets. The driver
// polls HIDSystem's idle counter from its existing kext timer and only dims a
// level that it read itself. Any foreign change disarms restoration.
class IdleBacklight {
public:
    using ReadLevel = bool (*)(void *context, uint32_t &level);
    using WriteLevel = bool (*)(void *context, uint32_t level);

private:
    uint32_t timeoutSeconds_ = 0;
    uint32_t savedLevel_ = 0;
    ReadLevel readLevel_ = nullptr;
    WriteLevel writeLevel_ = nullptr;
    void *context_ = nullptr;
    bool armed_ = false;
    bool foreign_ = false;

    static bool readIdleNanoseconds(uint64_t &idle) {
#ifdef F1_IDLE_HOST_TEST
        idle = 0;
        return false;
#else
        idle = 0;
        OSDictionary *matching = IOService::serviceMatching("IOHIDSystem");
        if (!matching) return false;
        OSIterator *iterator = IOService::getMatchingServices(matching);
        matching->release();
        if (!iterator) return false;
        IOService *system = OSDynamicCast(IOService, iterator->getNextObject());
        OSObject *object = system ? system->copyProperty("HIDIdleTime") : nullptr;
        iterator->release();
        if (!object) return false;
        bool ok = false;
        if (auto *number = OSDynamicCast(OSNumber, object)) {
            idle = number->unsigned64BitValue();
            ok = true;
        } else if (auto *data = OSDynamicCast(OSData, object)) {
            const uint32_t length = data->getLength();
            if (length == sizeof(uint64_t) || length == sizeof(uint32_t)) {
                memcpy(&idle, data->getBytesNoCopy(), length);
                ok = true;
            }
        } else {
            // IOHIDSystem publishes HIDIdleTime through OSSerializer. Decode
            // that object instead of assuming a direct OSNumber property.
            auto *serializer = OSSerialize::withCapacity(128);
            if (serializer && object->serialize(serializer)) {
                OSString *error = nullptr;
                auto *decoded = OSUnserializeXML(serializer->text(), &error);
                auto *number = OSDynamicCast(OSNumber, decoded);
                if (number) {
                    idle = number->unsigned64BitValue();
                    ok = true;
                }
                OSSafeReleaseNULL(decoded);
                OSSafeReleaseNULL(error);
            }
            OSSafeReleaseNULL(serializer);
        }
        object->release();
        return ok;
#endif
    }

    void disarm() {
        armed_ = false;
        savedLevel_ = 0;
    }

public:
    static constexpr uint32_t kPresetShortSeconds = 15;
    static constexpr uint32_t kPresetLongSeconds = 30;

    bool configure(uint32_t seconds, ReadLevel reader, WriteLevel writer,
                   void *context) {
        if (seconds != 0 && seconds != kPresetShortSeconds &&
            seconds != kPresetLongSeconds) {
            return false;
        }
        timeoutSeconds_ = seconds;
        readLevel_ = reader;
        writeLevel_ = writer;
        context_ = context;
        foreign_ = false;
        disarm();
        return seconds == 0 || (readLevel_ && writeLevel_);
    }

    void disable() {
        if (armed_ && !restoreArmed()) return;
        timeoutSeconds_ = 0;
        foreign_ = false;
        disarm();
    }

    bool enabled() const { return timeoutSeconds_ != 0 && !foreign_; }
    bool armed() const { return armed_; }
    bool foreignState() const { return foreign_; }
    uint32_t timeoutSeconds() const { return timeoutSeconds_; }

    // A user write is not the timer's own dim and must not be followed by an
    // unsolicited restore on the next activity sample.
    void noteManualLevel(uint32_t level) {
        (void)level;
        // The caller has explicitly acknowledged this edit. Cancel only the
        // owned dim and allow a later idle cycle to arm again.
        foreign_ = false;
        disarm();
    }

    bool restoreArmed() {
        if (!armed_) return true;
        uint32_t current = 0;
        if (!readLevel_ || !writeLevel_ || !readLevel_(context_, current))
            return false;
        if (current != 0) {
            foreign_ = true;
            disarm();
            return false;
        }
        if (!writeLevel_(context_, savedLevel_)) return false;
        uint32_t verify = 0;
        const bool ok = readLevel_(context_, verify) && verify == savedLevel_;
        if (ok) disarm();
        return ok;
    }

private:
    bool applySample(uint64_t idle, uint32_t current) {
        const uint64_t limit = static_cast<uint64_t>(timeoutSeconds_) * 1000000000ULL;
        if (!armed_) {
            if (idle < limit || current == 0) return true;
            savedLevel_ = current;
            if (!writeLevel_(context_, 0)) {
                disarm();
                return false;
            }
            uint32_t verify = 0;
            if (!readLevel_(context_, verify) || verify != 0) {
                disarm();
                return false;
            }
            armed_ = true;
            return true;
        }

        // A non-zero level while armed means another client changed it. Do
        // not overwrite that state when activity arrives later.
        if (current != 0) {
            foreign_ = true;
            disarm();
            return false;
        }
        if (idle >= limit / 2) return true;
        if (!writeLevel_(context_, savedLevel_)) {
            disarm();
            return false;
        }
        uint32_t verify = 0;
        const bool ok = readLevel_(context_, verify) && verify == savedLevel_;
        disarm();
        return ok;
    }

public:
    // Return false on an unreadable HID counter, rejected callbacks, or a
    // failed readback. A foreign level change intentionally disarms restore.
    bool tick() {
        if (!enabled() || !readLevel_ || !writeLevel_) return false;
        uint64_t idle = 0;
        uint32_t current = 0;
        if (!readIdleNanoseconds(idle) || !readLevel_(context_, current)) return false;
        return applySample(idle, current);
    }

    // Host-test seam for the production state machine. The keyboard level is
    // still read through the configured callbacks; only HIDIdleTime is supplied.
    bool tickSample(uint64_t idle) {
        if (!enabled() || !readLevel_ || !writeLevel_) return false;
        uint32_t current = 0;
        return readLevel_(context_, current) && applySample(idle, current);
    }

    static bool hidIdleNanoseconds(uint64_t &idle) {
        return readIdleNanoseconds(idle);
    }
};

} // namespace hardware
} // namespace f1

#endif
