#pragma once

#include "../session/Session.hpp"
#include <stdint.h>
#include <string.h>

namespace f1 {

struct ExplicitPreset {
    Mode target;
    const char *command;
    uint32_t value;
    uint32_t readback;
    const char *property;
    uint8_t firmwareMode;
};

enum class PresetResult {
    invalid,
    ecFailed,
    applied,
    efiUnavailable,
    efiSchemaInvalid,
    efiReadFailed,
    efiWriteFailed,
    efiUnverified
};

inline bool explicitPreset(uint32_t value, ExplicitPreset &preset) {
    if (value > 5) return false;
    const bool performance = value < 3;
    preset.target = performance
        ? (value == 0 ? Mode::perfLow : value == 1 ? Mode::perfMed : Mode::perfHigh)
        : (value == 3 ? Mode::zen20 : value == 4 ? Mode::zen30 : Mode::zen40);
    preset.command = performance ? "performance" : "zen_db";
    preset.value = performance ? value : (value == 3 ? 20 : value == 4 ? 30 : 40);
    preset.readback = preset.value;
    preset.property = performance ? "F1ConsolePerformance" : "F1ConsoleZenDb";
    preset.firmwareMode = performance ? 1 : 0;
    return true;
}

inline const char *presetStatus(PresetResult result) {
    switch (result) {
    case PresetResult::applied: return "applied";
    case PresetResult::ecFailed: return "ec-failed";
    case PresetResult::efiUnavailable: return "ec-applied-efi-unavailable";
    case PresetResult::efiSchemaInvalid: return "ec-applied-efi-schema-invalid";
    case PresetResult::efiReadFailed: return "ec-applied-efi-read-failed";
    case PresetResult::efiWriteFailed: return "ec-applied-efi-write-failed";
    case PresetResult::efiUnverified: return "ec-applied-efi-unverified";
    default: return "invalid";
    }
}

inline PresetResult presetEfiFailure(const char *reason) {
    if (!reason) return PresetResult::efiWriteFailed;
    if (!strcmp(reason, "efi-service-unavailable")) return PresetResult::efiUnavailable;
    if (!strcmp(reason, "variable-missing") || !strcmp(reason, "shape-invalid") ||
        !strcmp(reason, "attributes-invalid") || !strcmp(reason, "mode-invalid"))
        return PresetResult::efiSchemaInvalid;
    if (!strcmp(reason, "efi-error")) return PresetResult::efiReadFailed;
    if (!strcmp(reason, "efi-unverified") || !strcmp(reason, "efi-changed-before-write"))
        return PresetResult::efiUnverified;
    return PresetResult::efiWriteFailed;
}

inline bool physicalF5FirmwareMode(Mode profile, uint8_t &firmwareMode) {
    switch (profile) {
    case Mode::gaming:
    case Mode::perfLow:
    case Mode::perfMed:
    case Mode::perfHigh:
        firmwareMode = 1;
        return true;
    case Mode::office:
    case Mode::zen20:
    case Mode::zen30:
    case Mode::zen40:
        firmwareMode = 0;
        return true;
    default:
        return false;
    }
}

inline PresetResult verifiedFirmwareSyncResult(bool writeAccepted,
                                               bool readbackMatches,
                                               const char *reason) {
    if (!writeAccepted) return presetEfiFailure(reason);
    return readbackMatches ? PresetResult::applied : PresetResult::efiUnverified;
}

inline const char *physicalF5FirmwareSyncStatus(PresetResult result,
                                                const char *reason) {
    if (result != PresetResult::applied) return presetStatus(result);
    return reason && !strcmp(reason, "already-matched") ? "already-matched" : "verified";
}

// EC callbacks must verify the resident profile before firmware storage runs.
template<class ApplyEc, class VerifyEc, class WriteFirmware>
PresetResult applyExplicitPreset(uint32_t value, ApplyEc applyEc,
                                 VerifyEc verifyEc, WriteFirmware writeFirmware) {
    ExplicitPreset preset{};
    if (!explicitPreset(value, preset)) return PresetResult::invalid;
    if (!applyEc(preset) || !verifyEc(preset)) return PresetResult::ecFailed;

    uint8_t readback = 0xff;
    const char *reason = "efi-unverified";
    const bool written = writeFirmware(preset.firmwareMode, readback, reason);
    if (!written) return presetEfiFailure(reason);
    return readback == preset.firmwareMode ? PresetResult::applied
                                           : PresetResult::efiUnverified;
}

} // namespace f1
