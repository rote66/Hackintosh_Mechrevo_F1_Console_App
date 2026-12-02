#ifndef F1CONSOLE_HARDWARE_EFI_HPP
#define F1CONSOLE_HARDWARE_EFI_HPP

#include <Headers/kern_efi.hpp>
#include <stdint.h>
#include <string.h>

namespace f1 {
namespace hardware {

// The OEM variable is a packed allocation whose first 180 bytes are the
// documented structure. Keep the complete firmware allocation (including any
// tail bytes) when changing AC recovery.
class AcRecovery {
    static constexpr uint64_t kMinSize = 180;
    static constexpr uint64_t kMaxSize = 512;
    static constexpr uint64_t kSupportOffset = 94;
    static constexpr uint64_t kStatusOffset = 95;
    static constexpr uint32_t kNonVolatile = 0x00000001u;
    static constexpr uint32_t kBootService = 0x00000002u;
    static constexpr uint32_t kRuntime = 0x00000004u;

    struct Blob {
        uint8_t bytes[kMaxSize];
        uint64_t size;
        uint32_t attributes;
    };

    static const EFI_GUID &vendorGuid() {
        static const EFI_GUID guid = {
            0x9f33f85c, 0x13ca, 0x4fd1,
            {0x9c, 0x4a, 0x96, 0x21, 0x77, 0x22, 0xc5, 0x93}
        };
        return guid;
    }

    static bool validAttributes(uint32_t attributes) {
        // OEM GetFirmwareEnvironmentVariableW returns the standard 0x7
        // NV/boot-service/runtime tuple. 0x8 is the firmware error-record
        // flag and is deliberately refused rather than preserved as usable.
        return attributes == (kNonVolatile | kBootService | kRuntime);
    }

    static bool readLocked(EfiRuntimeServices *efi, Blob &blob) {
        blob.size = sizeof(blob.bytes);
        blob.attributes = 0;
        const uint64_t status = efi->getVariable(
            u"UniWillVariable", &vendorGuid(), &blob.attributes,
            &blob.size, blob.bytes);
        // A missing variable, a short structure, and an allocation larger
        // than the OEM service's 512-byte buffer are all unsupported.
        if (status != 0 || blob.size < kMinSize || blob.size > kMaxSize ||
            !validAttributes(blob.attributes)) {
            return false;
        }
        return blob.bytes[kSupportOffset] == 0 ||
               blob.bytes[kSupportOffset] == 1;
    }

    static bool sameExceptStatus(const Blob &a, const Blob &b) {
        if (a.size != b.size || a.attributes != b.attributes) return false;
        for (uint64_t i = 0; i < a.size; ++i) {
            if (i != kStatusOffset && a.bytes[i] != b.bytes[i]) return false;
        }
        return true;
    }

public:
    static constexpr uint64_t kBlobMinSize = kMinSize;
    static constexpr uint64_t kBlobMaxSize = kMaxSize;
    static constexpr uint64_t kSupportByte = kSupportOffset;
    static constexpr uint64_t kStatusByte = kStatusOffset;

    bool get(bool &supported, bool &enabled) const {
        supported = false;
        enabled = false;
        auto *efi = EfiRuntimeServices::get(true);
        if (!efi) return false;
        Blob blob{};
        const bool ok = readLocked(efi, blob) && blob.bytes[kStatusOffset] <= 1;
        if (ok) {
            supported = blob.bytes[kSupportOffset] == 1;
            enabled = supported && blob.bytes[kStatusOffset] != 0;
        }
        efi->put();
        return ok;
    }

    bool set(bool enable, bool &readback) const {
        readback = false;
        auto *efi = EfiRuntimeServices::get(true);
        if (!efi) return false;

        Blob original{};
        bool ok = readLocked(efi, original) &&
                  original.bytes[kSupportOffset] == 1 &&
                  original.bytes[kStatusOffset] <= 1;
        if (!ok) {
            efi->put();
            return false;
        }

        Blob requested = original;
        requested.bytes[kStatusOffset] = enable ? 1 : 0;
        if (requested.bytes[kStatusOffset] == original.bytes[kStatusOffset]) {
            readback = enable;
            efi->put();
            return true;
        }
        ok = efi->setVariable(u"UniWillVariable", &vendorGuid(),
                              requested.attributes, requested.size,
                              requested.bytes) == 0;

        Blob verify{};
        if (ok) {
            const bool verified = readLocked(efi, verify);
            ok = verified && sameExceptStatus(original, verify) &&
                 verify.bytes[kSupportOffset] == 1 &&
                 verify.bytes[kStatusOffset] == (enable ? 1 : 0);
        }
        if (!ok) {
            // A failed or ambiguous post-write read is untrusted. Never issue
            // a second write that could overwrite a firmware-side change.
            efi->put();
            return false;
        }
        readback = enable;
        efi->put();
        return true;
    }
};

// OEM MR Control Center's NVRAM_STRUCT.PowerMode is byte 47. This accessor is
// read-only and deliberately does not depend on AC recovery capability byte 94.
class FirmwarePowerMode {
    static constexpr uint64_t kMinSize = 180;
    static constexpr uint64_t kMaxSize = 512;
    static constexpr uint64_t kPowerModeOffset = 47;
    static constexpr uint32_t kNonVolatile = 0x00000001u;
    static constexpr uint32_t kBootService = 0x00000002u;
    static constexpr uint32_t kRuntime = 0x00000004u;

    static bool isEfiStatus(uint64_t status, uint32_t code) {
        const uint64_t error64 = (static_cast<uint64_t>(code) & 0x7FFFFFFFULL) |
                                 (1ULL << 63);
        const uint32_t error32 = 0x80000000u | code;
        return status == code || status == error64 || status == error32;
    }

    static const EFI_GUID &vendorGuid() {
        static const EFI_GUID guid = {
            0x9f33f85c, 0x13ca, 0x4fd1,
            {0x9c, 0x4a, 0x96, 0x21, 0x77, 0x22, 0xc5, 0x93}
        };
        return guid;
    }

public:
    static constexpr uint64_t kModeByte = kPowerModeOffset;

    bool get(uint8_t &mode, const char *&readStatus) const {
        mode = 0xff;
        readStatus = "efi-service-unavailable";
        auto *efi = EfiRuntimeServices::get(true);
        if (!efi) return false;

        uint8_t bytes[kMaxSize]{};
        uint64_t size = sizeof(bytes);
        uint32_t attributes = 0;
        const uint64_t status = efi->getVariable(
            u"UniWillVariable", &vendorGuid(), &attributes, &size, bytes);
        if (status != 0) {
            if (isEfiStatus(status, 14)) readStatus = "variable-missing";
            else if (size > kMaxSize && isEfiStatus(status, 5)) readStatus = "shape-invalid";
            else readStatus = "efi-error";
            efi->put();
            return false;
        }
        if (size < kMinSize || size > kMaxSize) {
            readStatus = "shape-invalid";
            efi->put();
            return false;
        }
        if (attributes != (kNonVolatile | kBootService | kRuntime)) {
            readStatus = "attributes-invalid";
            efi->put();
            return false;
        }
        const uint8_t value = bytes[kPowerModeOffset];
        if (value == 0xff) {
            readStatus = "unset-255";
            efi->put();
            return false;
        }
        if (value > 2) {
            readStatus = "mode-invalid";
            efi->put();
            return false;
        }
        mode = value;
        static const char *const known[] = {"known-0", "known-1", "known-2"};
        readStatus = known[value];
        efi->put();
        return true;
    }

    bool get(uint8_t &mode) const {
        const char *readStatus = nullptr;
        return get(mode, readStatus);
    }
};

// Writes only the OEM Control Center's saved PowerMode byte. Keep this
// separate from the diagnostic reader so read-only refreshes cannot write EFI.
class FirmwarePowerModeWrite {
    static constexpr uint64_t kMinSize = 180;
    static constexpr uint64_t kMaxSize = 512;
    static constexpr uint64_t kPowerModeOffset = 47;
    static constexpr uint32_t kAttributes = 0x7;

    struct Blob {
        uint8_t bytes[kMaxSize];
        uint64_t size;
        uint32_t attributes;
    };

    static const EFI_GUID &vendorGuid() {
        static const EFI_GUID guid = {
            0x9f33f85c, 0x13ca, 0x4fd1,
            {0x9c, 0x4a, 0x96, 0x21, 0x77, 0x22, 0xc5, 0x93}
        };
        return guid;
    }

    static bool isEfiStatus(uint64_t status, uint32_t code) {
        const uint64_t error64 = (static_cast<uint64_t>(code) & 0x7FFFFFFFULL) |
                                 (1ULL << 63);
        const uint32_t error32 = 0x80000000u | code;
        return status == code || status == error64 || status == error32;
    }

    static bool readLocked(EfiRuntimeServices *efi, Blob &blob,
                           const char *&reason) {
        blob.size = sizeof(blob.bytes);
        blob.attributes = 0;
        const uint64_t status = efi->getVariable(
            u"UniWillVariable", &vendorGuid(), &blob.attributes,
            &blob.size, blob.bytes);
        if (status != 0) {
            if (isEfiStatus(status, 14)) reason = "variable-missing";
            else if (blob.size > kMaxSize && isEfiStatus(status, 5)) reason = "shape-invalid";
            else reason = "efi-error";
            return false;
        }
        if (blob.size < kMinSize || blob.size > kMaxSize) {
            reason = "shape-invalid";
            return false;
        }
        if (blob.attributes != kAttributes) {
            reason = "attributes-invalid";
            return false;
        }
        const uint8_t mode = blob.bytes[kPowerModeOffset];
        if (mode > 2 && mode != 0xff) {
            reason = "mode-invalid";
            return false;
        }
        return true;
    }

    static bool same(const Blob &a, const Blob &b) {
        return a.size == b.size && a.attributes == b.attributes &&
               memcmp(a.bytes, b.bytes, a.size) == 0;
    }

    static bool sameExceptPowerMode(const Blob &a, const Blob &b) {
        if (a.size != b.size || a.attributes != b.attributes) return false;
        for (uint64_t i = 0; i < a.size; ++i) {
            if (i != kPowerModeOffset && a.bytes[i] != b.bytes[i]) return false;
        }
        return true;
    }

public:
    bool set(uint8_t requested, uint8_t &readback,
             const char *&reason) const {
        readback = 0xff;
        reason = "invalid-request";
        if (requested > 1) return false;

        reason = "efi-service-unavailable";
        auto *efi = EfiRuntimeServices::get(true);
        if (!efi) return false;

        Blob original{};
        if (!readLocked(efi, original, reason)) {
            efi->put();
            return false;
        }

        Blob beforeWrite{};
        if (!readLocked(efi, beforeWrite, reason)) {
            efi->put();
            return false;
        }
        if (!same(original, beforeWrite)) {
            reason = "efi-changed-before-write";
            efi->put();
            return false;
        }

        if (original.bytes[kPowerModeOffset] == requested) {
            readback = requested;
            reason = "already-matched";
            efi->put();
            return true;
        }

        Blob desired = original;
        desired.bytes[kPowerModeOffset] = requested;
        const uint64_t writeStatus = efi->setVariable(
            u"UniWillVariable", &vendorGuid(), desired.attributes,
            desired.size, desired.bytes);

        Blob afterWrite{};
        const bool readable = readLocked(efi, afterWrite, reason);
        const bool verified = readable && sameExceptPowerMode(original, afterWrite) &&
                              afterWrite.bytes[kPowerModeOffset] == requested;
        if (writeStatus != 0) {
            if (readable) readback = afterWrite.bytes[kPowerModeOffset];
            reason = "efi-write-failed";
            efi->put();
            return false;
        }
        if (!verified) {
            readback = 0xff;
            reason = "efi-unverified";
            efi->put();
            return false;
        }

        readback = requested;
        reason = "verified";
        efi->put();
        return true;
    }
};

} // namespace hardware
} // namespace f1

#endif
