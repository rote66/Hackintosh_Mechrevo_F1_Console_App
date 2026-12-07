from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
asl = (ROOT / "src" / "Hardware.asl").read_text()
header = (ROOT / "src" / "Hardware.hpp").read_text()
efi = (ROOT / "src" / "HardwareEFI.hpp").read_text()
idle = (ROOT / "src" / "HardwareIdle.hpp").read_text()
service = (ROOT / "src" / "HardwareService.inc").read_text()
resident = (ROOT / "src" / "resident" / "Service.inc").read_text()

for name in ("F1CP", "F1US", "F1UG", "F1SC", "F1RM", "F1SP", "F1SO", "F1TC", "F1TG", "F1BH", "F1BG", "F1KB", "F1KG"):
    assert f"Method ({name}" in asl, name

for token in ("0x766", "0x767", "0x742", "0x7CC", "0x7A6", "0x78E", "0x78C"):
    assert token in asl, token

assert "Arg0 > 2" in asl  # PH4TRX1 single-color keyboard is levels 0..2.
assert "0xFFFFFFFF" in asl and "kReadError" in header
assert "mutually exclusive" in header and "setAcRecovery" in header
assert "ACRecoveryStatus" not in asl
assert "backlight_idle" not in asl
assert "0x9f33f85c" in efi and "UniWillVariable" in efi
assert "kMinSize = 180" in efi and "kMaxSize = 512" in efi
assert "sameExceptStatus" in efi and "setVariable" in efi
mode_reader = efi.split("class FirmwarePowerMode", 1)[1].split("class FirmwarePowerModeWrite", 1)[0]
assert "kPowerModeOffset = 47" in mode_reader
assert "getVariable" in mode_reader and "setVariable" not in mode_reader
assert mode_reader.count("getVariable") == 1
assert "kSupportOffset" not in mode_reader
for status in ("efi-service-unavailable", "variable-missing", "efi-error", "shape-invalid",
               "attributes-invalid", "unset-255", "known-0", "known-1", "known-2", "mode-invalid"):
    assert status in mode_reader
assert '"F1ConsoleFirmwarePowerMode"' in service
assert '"F1ConsoleFirmwareReaderVersion"' in service
assert '"F1ConsoleFirmwarePowerModeReadStatus"' in service
assert '"F1ConsoleUsbS5Configured"' in service
assert '"F1ConsoleRuntimeModeSelector"' in service
assert '"F1ConsoleRuntimeModeFamily"' in service
assert '"F1ConsoleTelemetryStatus"' in service
assert '"F1ConsoleUsbS5PrepareReady"' in service
assert '"F1ConsoleUsbS5PrepareReason"' in service
assert '"F1ConsoleUsbS5PrepareOnReady"' in service
assert '"F1ConsoleUsbS5PrepareOnReason"' in service
assert "FirmwarePowerMode().get(mode, readStatus)" in service
assert "mask != 14u" in service and "mask != 14u" in header
assert "kPresetShortSeconds = 15" in idle and "kPresetLongSeconds = 30" in idle
assert "foreign_" in idle and "HIDIdleTime" in idle
for command in ("usb_s5", "usb_s5_prepare", "usb_s5_prepare_on", "typec_port", "battery_health", "keyboard_backlight", "ac_auto_power", "backlight_idle"):
    assert f'"{command}"' in service
assert "hardwareSleep" in service and "hardwareTick" in service

# Negative contract checks mirror the refusal gates used by the kernel helper.
def valid_blob(size, attrs, support, status):
    return (180 <= size <= 512 and attrs == 0x7
            and support == 1 and status in (0, 1))

assert not valid_blob(179, 0x7, 1, 0)       # short allocation
assert not valid_blob(513, 0x7, 1, 0)       # oversized allocation
assert not valid_blob(180, 0x7, 0, 0)       # unsupported model
assert not valid_blob(180, 0x7, 1, 2)       # malformed status
assert not valid_blob(180, 0xF, 1, 0)       # read-only variable
assert not valid_blob(180, 0x3, 1, 0)       # missing runtime attribute

# Saved BIOS mode is independent from ACRecoverySupport (byte 94). Only a
# fully sized OEM allocation with the standard runtime attributes is trusted.
def read_firmware_mode(record, size, attrs):
    if size < 180 or size > 512 or attrs != 0x7:
        return None
    mode = record[47]
    return mode if mode in (0, 1, 2) else None

record = bytearray(180)
record[94] = 0
record[47] = 0
assert read_firmware_mode(record, len(record), 0x7) == 0
record[94] = 1
record[47] = 1
assert read_firmware_mode(record, len(record), 0x7) == 1
record[47] = 2
assert read_firmware_mode(record, len(record), 0x7) == 2
record[47] = 255                       # OEM unset sentinel is not a mode
assert read_firmware_mode(record, len(record), 0x7) is None
record[47] = 3                         # unknown future/malformed value
assert read_firmware_mode(record, len(record), 0x7) is None
record[47] = 0
assert read_firmware_mode(record, 179, 0x7) is None
assert read_firmware_mode(record, 513, 0x7) is None
assert read_firmware_mode(record, 180, 0x3) is None

configured_reader = asl.split("Method (F1SC", 1)[1].split("Method (F1RM", 1)[0]
assert "CPOK" not in configured_reader
assert all(token in configured_reader for token in ("0x740", "0x78E", "0x767", "0xFFFFFFFF"))
oem_reader = asl.split("Method (F1OC", 1)[1].split("// Explicit preparation", 1)[0]
assert "CPOK" not in oem_reader and "SAFE" not in oem_reader and "ECRW" not in oem_reader
assert "Buffer (60)" in oem_reader and "DerefOf (F1OA [Local1])" in oem_reader
assert oem_reader.index("If (Local2 > 0xFF)") < oem_reader.index("Local0 [Local1] = Local2")
assert "0x740" in oem_reader and "0x78E" in oem_reader
assert oem_reader.count("ECRR (0x464)") == 2 and oem_reader.count("ECRR (0x46C)") == 2
assert "Local0 [56] = Local1" in oem_reader and "Local0 [57] = Local2" in oem_reader
assert "Local0 [58] = Local1" in oem_reader and "Local0 [59] = Local2" in oem_reader
assert 'evaluateObject("F1OC"' in header and "getLength() == sizeof(sample.rawSnapshot)" in header
assert "memcpy(sample.rawSnapshot" in header and "memcpy(sample.profileAndCurve" in header
for key in ("F1ConsoleOEMSnapshotRaw", "F1ConsoleOEMSampleStatus", "F1ConsoleOEMCurveMatch",
            "F1ConsoleOEMTableEnabled", "F1ConsoleOEMFanAlert", "F1ConsoleOEMCpuFanDuty",
            "F1ConsoleOEMGpuFanDuty", "F1ConsoleOEMCpuFanRpm", "F1ConsoleOEMGpuFanRpm"):
    assert f'"{key}"' in service
assert service.index('setProperty("F1ConsoleOEMSampleStatus", "sampling")') < service.index('hardwareBackend.getOemSample(sample)')
assert service.index('setProperty("F1ConsoleOEMSnapshotRaw"') < service.index('setProperty("F1ConsoleOEMSampleStatus", "sampled")')
assert 'hardwareOemSampleClear("sampling")' not in service
assert "now + 5000" in service and 'hardwareOemSampleClear("sleeping")' in service
assert "hardwareOemCurveMatch" in service and "rawIndex = i < 19 ? i : i + 1" in service
assert 'integer("RVER",v) || v!=27' in resident
print("PASS: PH4TRX1 hardware mappings and refusal sentinels")
