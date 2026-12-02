"""Check the typed OEM sampler wire contract and its read-only boundaries."""
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
asl = (root / "src/Hardware.asl").read_text()
header = (root / "src/Hardware.hpp").read_text()
service = (root / "src/HardwareService.inc").read_text()

address_package = re.search(r"Name \(F1OA, Package \(\)\s*\{([^}]+)\}", asl, re.S)
assert address_package
addresses = [int(value, 16) for value in re.findall(r"0x[0-9A-Fa-f]+", address_package[1])]
expected = [0x751, 0x783, 0x784, *range(0xF00, 0xF30),
            0x741, 0x7C5, 0x7C6, 0x75B, 0x75C]
assert addresses == expected and len(addresses) == 56

sample = asl.split("Method (F1OC", 1)[1].split("// Explicit preparation", 1)[0]
assert "Buffer (60)" in sample
assert "ECRW" not in sample and "CPOK" not in sample and "SAFE" not in sample
assert sample.count("0x740") == 4 and sample.count("0x78E") == 4
assert "If (Local2 > 0xFF)" in sample
assert sample.index("If (Local2 > 0xFF)") < sample.index("Local0 [Local1] = Local2")
assert sample.count("ECRR (0x464)") == 2 and sample.count("ECRR (0x46C)") == 2
assert "Local0 [56] = Local1" in sample and "Local0 [57] = Local2" in sample
assert "Local0 [58] = Local1" in sample and "Local0 [59] = Local2" in sample

f1sc = asl.split("Method (F1SC", 1)[1].split("Method (F1RM", 1)[0]
assert "CPOK" not in f1sc and "0x740" in f1sc and "0x78E" in f1sc
assert f1sc.count("ECRR (0x767)") == 3

assert "UInt8 rawSnapshot[60]" in header
assert "data->getLength() == sizeof(sample.rawSnapshot)" in header
assert "memcpy(sample.rawSnapshot, bytes, sizeof(sample.rawSnapshot))" in header
assert "memcpy(sample.profileAndCurve, bytes, sizeof(sample.profileAndCurve))" in header

required = {
    "F1ConsoleOEMSnapshotRaw", "F1ConsoleOEMProfileRaw", "F1ConsoleOEMSampleStatus",
    "F1ConsoleOEMFanSelector", "F1ConsoleOEMPL1", "F1ConsoleOEMPL2",
    "F1ConsoleOEMControlGate", "F1ConsoleOEMProtectionControl", "F1ConsoleOEMTableControl",
    "F1ConsoleOEMTableEnabled", "F1ConsoleOEMCurveMatch", "F1ConsoleOEMFanAlert",
    "F1ConsoleOEMCpuFanDuty", "F1ConsoleOEMGpuFanDuty",
    "F1ConsoleOEMCpuFanRpm", "F1ConsoleOEMGpuFanRpm",
}
for key in required:
    assert f'"{key}"' in service, key
clear = service.split("void hardwareOemSampleClear", 1)[1].split("void hardwareOemSample()", 1)[0]
for key in required - {"F1ConsoleOEMSampleStatus"}:
    assert f'"{key}"' in clear, key
assert 'setProperty("F1ConsoleOEMSampleStatus", "sampling")' in service
assert service.index('setProperty("F1ConsoleOEMSnapshotRaw"') < service.index(
    'setProperty("F1ConsoleOEMSampleStatus", "sampled")')
assert 'hardwareOemSampleClear("unavailable")' in service
assert 'hardwareOemSampleClear("sleeping")' in service
assert "rawIndex = i < 19 ? i : i + 1" in service
assert "(sample.tableControl >> 2) & 1u" in service
assert "now + 5000" in service
print("PASS: read-only OEM sample offsets, decode shape, freshness, and publication contract")
