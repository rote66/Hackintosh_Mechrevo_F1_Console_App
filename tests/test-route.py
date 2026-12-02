"""Verify the configured Q53 route against the captured OEM DSDT bytes."""
from __future__ import annotations

import base64
import plistlib
from pathlib import Path
from typing import Union


ROOT = Path(__file__).resolve().parents[1]
WORKSPACE = ROOT.parent
OEM_DSDT = WORKSPACE / "SSDTTime-master" / "Results" / "OEM" / "DSDT.aml"
CONFIG = WORKSPACE / "OC" / "config.plist"
PROFILE_AML = ROOT / "build" / "SSDT-F1-PROFILE.aml"

ROUTE_COMMENT = "F1: forward EC _Q53 WMI event via F5BC"
OEM_FIND = bytes.fromhex(
    "14 37 5f 51 35 33 00 5b 22 0a 14 70 4f 53 44 46 4f 53 44 54 "
    "5e 5e 5e 5e 2e 41 4d 57 30 57 4d 42 43 00 0a 03 4f 53 44 54 "
    "70 00 4f 53 44 54 5b 22 0a 14 70 00 4f 53 44 46"
)
PATCH_REPLACE = bytes.fromhex(
    "14 37 5f 51 35 33 00 5b 22 0a 14 70 4f 53 44 46 4f 53 44 54 "
    "5e 5e 5e 5e 2e 41 4d 57 30 46 35 42 43 00 0a 03 4f 53 44 54 "
    "70 00 4f 53 44 54 5b 22 0a 14 70 00 4f 53 44 46"
)
OEM_OFFSET = 301697
PACKAGED_SYMBOLS = (b"F5DG", b"F5BC", b"KEYS", b"FCNT", b"BCNT", b"WCNT", b"WKEY")


def data_bytes(value: Union[bytes, str]) -> bytes:
    return value if isinstance(value, bytes) else base64.b64decode(value, validate=True)


def enabled_route_patch() -> tuple[bytes, bytes, int]:
    with CONFIG.open("rb") as handle:
        config = plistlib.load(handle)
    matches = [
        patch
        for patch in config["ACPI"]["Patch"]
        if patch.get("Enabled") is True and patch.get("Comment") == ROUTE_COMMENT
    ]
    assert len(matches) == 1, "expected exactly one enabled F1 _Q53 route patch"
    patch = matches[0]
    assert patch.get("Count") == 1
    assert patch.get("Limit") == 0
    assert patch.get("Skip") == 0
    assert patch.get("TableLength") == 313021
    assert data_bytes(patch["Find"]) == OEM_FIND
    assert data_bytes(patch["Replace"]) == PATCH_REPLACE
    return data_bytes(patch["Find"]), data_bytes(patch["Replace"]), patch["TableLength"]


def main() -> None:
    find, replace, table_length = enabled_route_patch()
    assert find == OEM_FIND
    assert replace == PATCH_REPLACE

    oem = OEM_DSDT.read_bytes()
    assert len(oem) == table_length == 313021, len(oem)
    assert oem[:4] == b"DSDT"
    assert int.from_bytes(oem[4:8], "little") == len(oem)
    assert oem.find(find) == OEM_OFFSET
    assert oem.rfind(find) == OEM_OFFSET
    assert oem[OEM_OFFSET : OEM_OFFSET + len(find)] == find
    assert oem.find(replace) == -1

    patched = oem.replace(find, replace)
    assert len(patched) == len(oem)
    assert patched.find(find) == -1
    assert patched.find(replace) == OEM_OFFSET
    assert patched.rfind(replace) == OEM_OFFSET

    aml = PROFILE_AML.read_bytes()
    for symbol in PACKAGED_SYMBOLS:
        assert symbol in aml, f"missing packaged AML symbol {symbol.decode('ascii')}"

    print("PASS: exact OEM Q53 byte patch and packaged F5BC AML symbols")


if __name__ == "__main__":
    main()
