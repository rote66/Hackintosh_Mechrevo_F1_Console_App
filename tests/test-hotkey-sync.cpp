#include <assert.h>
#include <stdint.h>
#include <string.h>
#include "../src/resident/PresetApply.hpp"

int main() {
    uint8_t mode = 0xff;
    assert(f1::physicalF5FirmwareMode(f1::Mode::gaming, mode) && mode == 1);
    assert(f1::physicalF5FirmwareMode(f1::Mode::perfLow, mode) && mode == 1);
    assert(f1::physicalF5FirmwareMode(f1::Mode::perfMed, mode) && mode == 1);
    assert(f1::physicalF5FirmwareMode(f1::Mode::perfHigh, mode) && mode == 1);
    assert(f1::physicalF5FirmwareMode(f1::Mode::office, mode) && mode == 0);
    assert(f1::physicalF5FirmwareMode(f1::Mode::zen20, mode) && mode == 0);
    assert(f1::physicalF5FirmwareMode(f1::Mode::zen30, mode) && mode == 0);
    assert(f1::physicalF5FirmwareMode(f1::Mode::zen40, mode) && mode == 0);
    assert(!f1::physicalF5FirmwareMode(f1::Mode::unknown, mode));
    assert(!f1::physicalF5FirmwareMode(f1::Mode::empty80, mode));
    assert(!f1::physicalF5FirmwareMode(f1::Mode::empty00, mode));
    assert(!f1::physicalF5FirmwareMode(f1::Mode::coldStart, mode));

    assert(f1::verifiedFirmwareSyncResult(true, true, "verified") == f1::PresetResult::applied);
    assert(f1::verifiedFirmwareSyncResult(true, false, "verified") == f1::PresetResult::efiUnverified);
    assert(f1::verifiedFirmwareSyncResult(false, false, "efi-service-unavailable") == f1::PresetResult::efiUnavailable);
    assert(f1::verifiedFirmwareSyncResult(false, false, "variable-missing") == f1::PresetResult::efiSchemaInvalid);
    assert(f1::verifiedFirmwareSyncResult(false, false, "efi-error") == f1::PresetResult::efiReadFailed);
    assert(f1::verifiedFirmwareSyncResult(false, false, "efi-write-failed") == f1::PresetResult::efiWriteFailed);
    assert(f1::verifiedFirmwareSyncResult(false, false, "efi-unverified") == f1::PresetResult::efiUnverified);

    assert(!strcmp(f1::physicalF5FirmwareSyncStatus(f1::PresetResult::applied, "verified"), "verified"));
    assert(!strcmp(f1::physicalF5FirmwareSyncStatus(f1::PresetResult::applied, "already-matched"), "already-matched"));
    assert(!strcmp(f1::physicalF5FirmwareSyncStatus(f1::PresetResult::efiUnavailable, "efi-service-unavailable"), "ec-applied-efi-unavailable"));
    assert(!strcmp(f1::physicalF5FirmwareSyncStatus(f1::PresetResult::efiSchemaInvalid, "mode-invalid"), "ec-applied-efi-schema-invalid"));
    assert(!strcmp(f1::physicalF5FirmwareSyncStatus(f1::PresetResult::efiReadFailed, "efi-error"), "ec-applied-efi-read-failed"));
    assert(!strcmp(f1::physicalF5FirmwareSyncStatus(f1::PresetResult::efiWriteFailed, "efi-write-failed"), "ec-applied-efi-write-failed"));
    assert(!strcmp(f1::physicalF5FirmwareSyncStatus(f1::PresetResult::efiUnverified, "efi-unverified"), "ec-applied-efi-unverified"));
    return 0;
}
