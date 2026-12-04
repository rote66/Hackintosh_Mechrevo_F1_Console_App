"""Independent release archive check. No EC, EFI, or macOS access."""
import hashlib
import os
import plistlib
import re
import shutil
import stat
import struct
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
app_source = root / "app" / "F1Console.app"
tools_source = root / "Tools"
with (app_source / "Contents/Info.plist").open("rb") as stream:
    source_app_meta = plistlib.load(stream)
pkg = Path(sys.argv[1]) if len(sys.argv) > 1 else root / (
    f"dist/F1Console-{source_app_meta['CFBundleVersion']}-macOS.zip"
)
build_root = Path(sys.argv[2]) if len(sys.argv) > 2 else root / "build"
if not build_root.is_absolute():
    build_root = root / build_root
errors = []


def check(ok, label):
    if not ok:
        errors.append(label)


def macho_symbols(data):
    if data[:4] == b"\xca\xfe\xba\xbe":
        count = struct.unpack_from(">I", data, 4)[0]
        for j in range(count):
            cpu, _, off, size, _ = struct.unpack_from(">5I", data, 8+20*j)
            if cpu == 0x01000007:
                yield from macho_symbols(data[off:off+size])
                return
        return
    pos = 32
    for _ in range(struct.unpack_from("<I", data, 16)[0]):
        cmd, size = struct.unpack_from("<II", data, pos)
        if cmd == 2:  # LC_SYMTAB, 64-bit nlist records.
            syms, count, strings, length = struct.unpack_from("<4I", data, pos+8)
            names = data[strings:strings+length]
            for j in range(count):
                ix, typ, _, _, _ = struct.unpack_from("<IBBHQ", data, syms+j*16)
                if ix and (typ & 1) and not (typ & 0xe0):
                    yield names[ix:names.index(b"\0", ix)], (typ & 0x0e) != 0
            return
        pos += size


with zipfile.ZipFile(pkg) as archive:
    names = archive.namelist()
    check(archive.testzip() is None and len(names) == len(set(names)), "ZIP CRC or duplicate")
    files = {n: archive.read(n) for n in names if not n.endswith("/")}
    acpi = "EFI/OC/ACPI/"
    kext = "EFI/OC/Kexts/F1Profile.kext/Contents/"
    app_bundle = "app/F1Console.app/"
    app = app_bundle + "Contents/"
    driver = kext + "MacOS/F1Profile"
    entry = app + "MacOS/F1Console"
    expected_sources = {"README.md": root / "README.md"}
    for name in ("SSDT-F1-PROFILE.aml", "SSDT-F1-PWRB.aml"):
        expected_sources[acpi + name] = build_root / name
    kext_source = build_root / "F1Profile.kext"
    for relative in ("Contents/Info.plist", "Contents/MacOS/F1Profile"):
        expected_sources["EFI/OC/Kexts/F1Profile.kext/" + relative] = kext_source / relative
    required_tools = {
        "Check-Key-Route.command", "Check-Console-Status.command",
        "Install-Notifications.command", "Notify.js",
    }
    actual_tools = {path.relative_to(tools_source).as_posix()
                    for path in tools_source.rglob("*") if path.is_file()} if tools_source.is_dir() else set()
    check(actual_tools == required_tools, "Tools must contain exactly the four released tools")
    for path in tools_source.rglob("*") if tools_source.is_dir() else ():
        if path.is_file():
            expected_sources["EFI/OC/Tools/" + path.relative_to(tools_source).as_posix()] = path
    for path in app_source.rglob("*"):
        if path.is_file():
            expected_sources[app_bundle + path.relative_to(app_source).as_posix()] = path
    expected = set(expected_sources)
    check(set(names) == expected, "ZIP members differ from the full-package allowlist")
    for name, path in expected_sources.items():
        if name not in files:
            continue
        if not path.is_file():
            check(False, "missing source: " + str(path))
            continue
        data = path.read_bytes()
        check(hashlib.sha256(files[name]).digest() == hashlib.sha256(data).digest(),
              "source SHA-256 mismatch: " + name)
        check(archive.getinfo(name).create_system == 3, "ZIP must preserve Unix mode metadata: " + name)
    check(any(n.startswith(app_bundle) for n in files), "physical F1Console.app bundle path")
    check(not any(n.startswith("app/F1控制台.app/") for n in files), "app path must keep its physical English name")
    check({n for n in files if n.startswith("EFI/OC/Tools/")} == {
        "EFI/OC/Tools/" + name for name in required_tools
    }, "unexpected/missing EFI/OC/Tools member")
    executable_paths = [entry, driver, "app/F1Console.app/Contents/Resources/osd-marker.sh"] + [
        "EFI/OC/Tools/" + name for name in required_tools if name.endswith(".command")
    ]
    for path in executable_paths:
        if path not in files:
            continue
        info = archive.getinfo(path)
        check(info.create_system == 3 and info.external_attr >> 16 & stat.S_IXUSR,
              "missing Unix executable mode: " + path)
    for path in files:
        if path.endswith((".aml", ".plist", ".png", ".icns")) or path in (
            "README.md", "EFI/OC/Tools/Notify.js"
        ):
            info = archive.getinfo(path)
            check(not (info.external_attr >> 16 & stat.S_IXUSR),
                  "unexpected Unix executable mode: " + path)
    for n in expected:
        if n.endswith(".aml"):
            data = files.get(n, b"")
            check(len(data) >= 8 and data[:4] == b"SSDT" and len(data) == struct.unpack_from("<I", data, 4)[0]
                  and sum(data) % 256 == 0, "bad ACPI header/checksum: " + n)
    aml = files.get(acpi+"SSDT-F1-PROFILE.aml", b"")
    diagnostic_aml = aml + files.get(acpi+"SSDT-F1-PWRB.aml", b"")
    check(b"F1SC" in diagnostic_aml and b"F1RM" in diagnostic_aml,
          "missing USB/runtime telemetry AML NameSegs")
    check(b"F1SP" in aml and b"F1SO" in aml, "missing typed USB S5 prepare AML methods")
    check(re.findall(rb"\x08RVER\x0a(.)", aml, re.S) == [b"\x18"] and all(s in aml for s in (b"F1PR", b"ZRDY", b"ZREC", b"WRDY", b"CLIM", b"XFER", b"BTRY")),
          "cold-command AML must advertise exact RVER 24 and both guarded recovery paths")
    check(b"F1OC" in aml, "profile AML must publish the independent OEM F1OC sample method")
    targets = ("GLOW", "GMED", "GMNG", "OLOW", "OFFC", "OHIG")
    reference = (root / "ACCEPTANCE.md").read_text(encoding="utf-8")
    hashes = re.findall(r"^M[12]T[123] ([A-F0-9]{64})$", reference, re.M)
    check(len(hashes) == 6, "missing reviewed hashes")
    for key, wanted in zip(targets, hashes):
        # Each is a named BufferOp; its initializer follows the BytePrefix length.
        m = re.search(rb"\x08" + key.encode() + rb"\x11.{1,4}?\x0a\x32(.{50})", aml, re.S)
        check(m and hashlib.sha256(m[1]).hexdigest().upper() == wanted, "AML OEM image: " + key)
    binary = files.get(driver, b"")
    check(len(binary) >= 16 and binary[:4] == b"\xcf\xfa\xed\xfe" and struct.unpack_from("<I", binary, 4)[0] == 0x1000007
          and struct.unpack_from("<I", binary, 12)[0] == 11, "not an x86_64 Mach-O kext")
    check(b"F1SO" in binary and b"usb_s5_prepare_on" in binary,
          "driver missing explicit configured-on USB S5 operation")
    installed_lilu = root.parent / "OC/Kexts/Lilu.kext/Contents/MacOS/Lilu"
    if installed_lilu.exists():
        imports = {n for n, defined in macho_symbols(binary) if not defined and b"EfiRuntimeServices" in n}
        available = {n for n, defined in macho_symbols(installed_lilu.read_bytes()) if defined}
        check(len(imports) == 4 and imports <= available, "EFI runtime symbols not provided by this EFI's Lilu")
    for token in ("EfiRuntimeServices", "F1ConsoleCommand", "F1ConsoleValue", "usb_s5", "typec_port",
                  "ac_auto_power", "keyboard_power", "keyboard_backlight", "backlight_idle", "battery_health",
                  "touchpad_hotkey", "performance", "zen_db", "F1ConsoleFirmwarePowerMode",
                  "F1ConsoleFirmwareReaderVersion", "F1ConsoleUsbS5Configured",
                  "F1ConsoleUsbS5PrepareReady", "F1ConsoleUsbS5PrepareReason",
                  "F1ConsoleUsbS5PrepareOnReady", "F1ConsoleUsbS5PrepareOnReason",
                  "usb_s5_prepare_on", "F1ConsolePresetRequest", "F1ConsolePresetTarget",
                  "F1ConsolePresetStatus", "preset:0,1,2,3,4,5", "F1ConsoleFanProtectionRecovery",
                  "idle", "attempted", "refused", "readback-failed", "verified",
                  "F1ConsoleRuntimeModeSelector", "F1ConsoleRuntimeModeFamily",
                  "F1ConsoleOEMSampleStatus", "F1ConsoleOEMProfileRaw", "F1ConsoleOEMControlGate",
                  "F1ConsoleOEMSnapshotRaw", "F1ConsoleOEMCurveMatch", "F1ConsoleOEMFanSelector",
                  "F1ConsoleOEMPL1", "F1ConsoleOEMPL2", "F1ConsoleOEMTableEnabled",
                  "F1ConsoleOEMProtectionControl", "F1ConsoleOEMTableControl",
                  "F1ConsoleOEMFanAlert", "F1ConsoleOEMCpuFanDuty",
                  "F1ConsoleOEMGpuFanDuty", "F1ConsoleOEMCpuFanRpm", "F1ConsoleOEMGpuFanRpm",
                  "F1ConsoleTelemetryStatus", "F1ConsoleFirmwarePowerModeReadStatus", "sleeping", "sampling",
                  "stable", "partial", "unavailable", "efi-service-unavailable",
                  "variable-missing", "efi-error", "shape-invalid", "attributes-invalid",
                  "unset-255", "known-0", "known-1", "known-2", "mode-invalid"):
        check(token.encode() in binary, "driver missing " + token)
    for reason in ("ready", "already-supported", "usb-already-configured",
                   "telemetry-unavailable", "ac-state-unknown", "ac-unsupported",
                   "ac-enabled", "capability-unavailable", "usb-not-configured"):
        check(reason.encode() in binary, "driver missing USB S5 prepare reason " + reason)
    meta = plistlib.loads(files[kext+"Info.plist"]) if kext+"Info.plist" in files else {}
    check(meta.get("OSBundleLibraries", {}).get("as.vit9696.Lilu") == "1.7.2", "Lilu dependency")
    check(meta.get("CFBundleVersion") == meta.get("CFBundleShortVersionString") == "0.9.18"
          and all(s in binary for s in (b"cold-start-ready\0", b"ZREC\0", b"ZRDY\0", b"WRDY\0",
              b"XFER\0", b"checking-power-transition\0", b"checking-fan-transition\0", b"F1ModeKeys\0", b"previous-profile-restored\0",
              b"checking-sleep-restore\0", b"recovering-console-profile\0")),
          "expected F1Profile 0.9.18 power-interruption recovery driver")
    check(meta.get("CFBundleVersion") != "0.9.0", "indistinguishable from original driver")
    app_meta = plistlib.loads(files[app+"Info.plist"]) if app+"Info.plist" in files else {}
    check(app_meta.get("CFBundleExecutable") == "F1Console", "app executable")
    check(app_meta.get("CFBundleDisplayName") == "F1控制台", "base display name must match installed app bundle")
    check(app_meta.get("CFBundleName") == "F1控制台", "base bundle name must support non-localizing launchers")
    check(app_meta.get("CFBundleLocalizations") == ["en", "zh-Hans", "zh-Hant"], "app localizations")
    check(app_meta.get("CFBundleVersion") == app_meta.get("CFBundleShortVersionString") == source_app_meta["CFBundleVersion"],
          "app version must match its source plist")
    for locale, expected_name in (("en", "F1Console"), ("zh-Hans", "F1控制台"), ("zh-Hant", "F1控制台")):
        localized = files.get(app+f"Resources/{locale}.lproj/InfoPlist.strings", b"").decode("utf-8")
        check(re.search(r'"CFBundleDisplayName"\s*=\s*"' + re.escape(expected_name) + r'"\s*;', localized),
              "localized display name: " + locale)
        check(re.search(r'"CFBundleName"\s*=\s*"' + re.escape(expected_name) + r'"\s*;', localized),
              "localized bundle name: " + locale)
    native = files.get(app+"Resources/F1Console.js", b"").decode("utf-8")
    web_app = files.get(app+"Resources/console/app.js", b"").decode("utf-8")
    check("F1ConsoleColdStart" in native, "app must read typed F1ConsoleColdStart")
    check(all(token in native for token in ("APP.displayDialog", "buttonReturned", "defaultButton:cancelButton",
          "cancelButton:cancelButton", "button===cancelButton", "button!==acceptButton",
          "standardAdditionsErrorNumber(error)===-128", "无法确认 USB 控制接口初始化选择")),
          "USB confirmation must distinguish cancel from unknown response")
    check("readNumber('F1ConsoleColdStart')!==1" in native,
          "cold command must revalidate the exact numeric eligibility token")
    check(source_app_meta.get("CFBundleVersion") == source_app_meta.get("CFBundleShortVersionString") == "1.3.11",
          "expected F1Console 1.3.11 source bundle")
    check("F1Profile 0.9.18" in web_app and "RVER=24/WRDY" in web_app,
          "app compatibility hint must match the packaged kext 0.9.18 and AML RVER 24/WRDY")
    check(b"F1ConsoleColdStart" in binary, "driver missing typed cold-start eligibility property")
    status_helper = files.get("EFI/OC/Tools/Check-Console-Status.command", b"").decode("utf-8")
    check(all(token in status_helper for token in ("F1ConsoleColdStart 未发布；缺失不等价于 0。",
          "known_cold_context", "known_cold_mark", "样本本身不证明当前冷启动请求能力，不授权写入",
          "F1ConsoleOEMSampleStatus", "F1ConsoleOEMSnapshotRaw", "F1ConsoleOEMProfileRaw",
          "F1ConsoleOEMCurveMatch", "F1ConsoleFanProtectionRecovery",
          "expected 60-byte/120-hex-character", "${#snapshot_hex} -eq 120",
          "${snapshot_hex:0:102}", "${snapshot_hex:102:2}", "${snapshot_hex:104:2}",
          "${snapshot_hex:106:2}", "${snapshot_hex:108:2}", "${snapshot_hex:110:2}",
          "${snapshot_hex:112:4}", "${snapshot_hex:116:4}",
          "typed reference identity; profile prefix matches; not an applied preset",
          "protection bypass EC 0x7C5", "fan alert=%s (gate bit5)",
          "F1ConsoleFanProtectionRecovery=verified", "not equivalent to resident gate armed or a preset applied",
          "F1OC raw bytes", "bit 2 of EC 0x7C6", "GPU channel 不代表单独的物理 GPU 风扇")),
          "read-only status report must decode OEM telemetry from one complete F1OC snapshot")
    check(all(token not in status_helper for token in (
          "F1ConsoleOEMFanSelector", "F1ConsoleOEMPL1", "F1ConsoleOEMPL2",
          "F1ConsoleOEMTableEnabled", "F1ConsoleOEMControlGate",
          "F1ConsoleOEMProtectionControl", "F1ConsoleOEMTableControl",
          "F1ConsoleOEMCpuFanDuty", "F1ConsoleOEMGpuFanDuty",
          "F1ConsoleOEMCpuFanRpm", "F1ConsoleOEMGpuFanRpm")),
          "OEM fields must not be read from separately sampled scalar mirrors")
    install_helper = files.get("EFI/OC/Tools/Install-Notifications.command", b"")
    check(b"installed-05" not in install_helper,
          "old notification install marker may suppress upgrade")
    check(b"Notify.js" in install_helper, "notification installer must use its sibling Notify.js")
    icon_name = source_app_meta["CFBundleIconFile"]
    icon = files.get(app + "Resources/" + icon_name, b"")
    check(len(icon) >= 8 and icon[:4] == b"icns" and struct.unpack_from(">I", icon, 4)[0] == len(icon),
          "app icon container")
    for asset in ("brand", "wave", "preview", "home-general", "home-performance", "home-battery",
                  "home-display", "home-lighting", "home-device", "toggle-on-bg", "toggle-off-bg"):
        data = files.get(app + "Resources/console/assets/" + asset + ".png", b"")
        check(data.startswith(b"\x89PNG\r\n\x1a\n"), "app PNG asset: " + asset)
    performance = files.get(app + "Resources/console/performance.js", b"").decode("utf-8")
    check("firmwarePowerMode" in performance, "performance page must use typed firmware power mode")
    check("/usr/sbin/nvram -x" not in native and "firmwareFamilySnapshot" not in native
          and "9f33f85c-13ca-4fd1-9c4a-96217722c593:UniWillVariable" not in native
          and "function firmwareFamily(){const value=integerValue(props.F1ConsoleFirmwarePowerMode)" in native,
          "firmware family display must use the typed driver property")
    readme = files.get("README.md", b"").decode("utf-8")
    check(all(token in readme for token in (
        "EFI/OC/Tools", "SSDT-F1-PROFILE.aml", "SSDT-F1-PWRB.aml",
        "F1Console.app", "F1Profile.kext", "不写硬件",
    )), "README must describe the full release contents and read-only behavior")
    if os.name != "nt" and shutil.which("bash") and set(files) == expected:
        with tempfile.TemporaryDirectory(prefix="f1 release ") as temp_dir:
            extracted = Path(temp_dir) / "unpacked release"
            extracted.mkdir()
            for name in expected:
                target = extracted / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(files[name])
            unpacked_tools = extracted / "EFI/OC/Tools"
            invocation_log = Path(temp_dir) / "invocation.txt"
            stub = unpacked_tools / "Install-Notifications.command"
            stub.write_text(
                "#!/bin/bash\nprintf '%s\\n' \"$0\" \"$*\" \"$PWD\" > \"$INVOCATION_LOG\"\n",
                encoding="utf-8",
            )
            env = os.environ | {"INVOCATION_LOG": str(invocation_log)}
            result = subprocess.run(
                [shutil.which("bash"), str(unpacked_tools / "Check-Console-Status.command")],
                cwd=temp_dir, env=env, capture_output=True, text=True,
            )
            check(result.returncode == 0 and invocation_log.exists(),
                  "status entrypoint resolves its sibling installer outside the release directory")
            if invocation_log.exists():
                invoked_script, invoked_args, invoked_cwd = invocation_log.read_text(encoding="utf-8").splitlines()
                check(Path(invoked_script) == stub and invoked_args == "--status"
                      and Path(invoked_cwd) == Path(temp_dir),
                      "status report passes --status to the sibling when cwd contains spaces")
if errors:
    sys.exit("NOT RELEASED:\n" + "\n".join("  " + x for x in errors))
print("PASS: full release allowlist, source hashes, x86_64 kext, localized app, tools and Unix modes")
