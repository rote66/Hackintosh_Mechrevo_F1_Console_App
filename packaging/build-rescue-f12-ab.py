#!/usr/bin/env python3
"""Package isolated A/B AML pairs for the legacy Ctrl+Win+F12 route."""
import argparse
import hashlib
import os
import plistlib
import tempfile
import zipfile
from pathlib import Path


NAMES = ("SSDT-F1-PROFILE.aml", "SSDT-F1-PWRB.aml")
HISTORIC_PROFILE_SHA256 = "092C7665D8DCC7A40308035192FAEFBE70BDAD46D67148DB34F3DF69147A27DB"
HISTORIC_PWRB_SHA256 = "449617EBA93339F2674CD22F3CE48E53B6E84929F79A8B983624EEFD6F271CA9"
F12_MACRO = bytes.fromhex("ffff027b00ff00410158")


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest().upper()


def require_pair(directory, label):
    paths = {name: (directory / name).resolve(strict=True) for name in NAMES}
    for name, path in paths.items():
        if not path.is_file():
            raise SystemExit(f"{label}: not a file: {path}")
    return paths


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--current-dir", type=Path, default=Path("build"))
    parser.add_argument("--rescue-dir", type=Path, default=Path("build-rescue-f12"))
    parser.add_argument("--output", type=Path, required=True,
                        help="private diagnostic ZIP path outside the standard dist/ release directory")
    args = parser.parse_args()

    root = args.root.resolve()
    current_dir = args.current_dir if args.current_dir.is_absolute() else root / args.current_dir
    rescue_dir = args.rescue_dir if args.rescue_dir.is_absolute() else root / args.rescue_dir
    output = args.output if args.output.is_absolute() else root / args.output
    if output.is_symlink():
        raise SystemExit(f"refusing to replace a symlink output path: {output}")
    output = output.resolve()
    dist_root = (root / "dist").resolve()
    if output == dist_root or dist_root in output.parents:
        raise SystemExit("legacy rescue-only ZIP must be written to a private path outside dist/")
    current = require_pair(current_dir, "A current")
    rescue = require_pair(rescue_dir, "B rescue-F12")

    current_profile = current[NAMES[0]].read_bytes()
    current_pwrb = current[NAMES[1]].read_bytes()
    rescue_profile = rescue[NAMES[0]].read_bytes()
    rescue_pwrb = rescue[NAMES[1]].read_bytes()
    if b"RKAE" in current_profile or F12_MACRO in current_pwrb or b"e07b=e0fe" in current_pwrb:
        raise SystemExit("A current contains the legacy F12 shortcut; refusing to label it as baseline")
    if b"RKAE" not in rescue_profile or F12_MACRO not in rescue_pwrb or b"e07b=e0fe" not in rescue_pwrb:
        raise SystemExit("B rescue-F12 is missing the handler, macro, or PS/2 mapping")
    historic_hashes = {
        NAMES[0]: HISTORIC_PROFILE_SHA256,
        NAMES[1]: HISTORIC_PWRB_SHA256,
    }
    for name, expected in historic_hashes.items():
        actual = sha256(rescue[name])
        if actual != expected:
            raise SystemExit(f"B {name} hash {actual} differs from verified 0.9.1 rescue AML {expected}")

    app_info = plistlib.loads((root / "app/F1Console.app/Contents/Info.plist").read_bytes())
    app_version = app_info.get("CFBundleVersion")
    standard_release = root / "dist" / f"F1Console-{app_version}-macOS.zip"
    if output == standard_release.resolve():
        raise SystemExit("legacy rescue-only output cannot replace the standard full release archive")
    if output in {*current.values(), *rescue.values()}:
        raise SystemExit("output path would overwrite an input AML file")
    if output.exists() and output.is_dir():
        raise SystemExit(f"output path is a directory: {output}")

    digests = {
        "A current": {name: sha256(current[name]) for name in NAMES},
        "B rescue-F12": {name: sha256(rescue[name]) for name in NAMES},
    }
    readme = f"""F1Console 0.9.1：Ctrl+Win+F12 A/B 诊断包

仅用于 0.9.1 的隔离测试，不是修复版或通用 EFI 更新。B 恢复旧的
Ctrl+Win+F12 触控板快捷键；不改变 Fn+F4/F5。包内没有 kext、安装器或配置文件。

使用前先在可启动的克隆盘上核对当前两项 AML 的 SHA-256；必须与下方
A-current 两项完全一致，否则停止。先备份克隆盘原文件，再仅将
B-rescue-F12 中的两项 AML 一起复制到克隆盘测试。不要改动 kext，
不要写入唯一可启动的 EFI。测试后把自己备份的两项原文件一起还原。

SHA-256
A-current/SSDT-F1-PROFILE.aml  {digests['A current'][NAMES[0]]}
A-current/SSDT-F1-PWRB.aml     {digests['A current'][NAMES[1]]}
B-rescue-F12/SSDT-F1-PROFILE.aml  {digests['B rescue-F12'][NAMES[0]]}
B-rescue-F12/SSDT-F1-PWRB.aml     {digests['B rescue-F12'][NAMES[1]]}
"""

    output.parent.mkdir(parents=True, exist_ok=True)
    prefix = "F1Console-F12-AB-0.9.1"
    fd, temporary_name = tempfile.mkstemp(prefix=f".{output.name}.", suffix=".tmp", dir=output.parent)
    os.close(fd)
    temporary = Path(temporary_name)
    try:
        with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr(f"{prefix}/README.txt", readme)
            for label, pair in (("A-current", current), ("B-rescue-F12", rescue)):
                for name, path in pair.items():
                    archive.write(path, f"{prefix}/{label}/{name}")
        expected_names = [f"{prefix}/README.txt"] + [
            f"{prefix}/{label}/{name}"
            for label in ("A-current", "B-rescue-F12")
            for name in NAMES
        ]
        with zipfile.ZipFile(temporary) as archive:
            if archive.namelist() != expected_names or archive.testzip() is not None:
                raise SystemExit("generated rescue ZIP failed member or CRC validation")
        os.replace(temporary, output)
    finally:
        temporary.unlink(missing_ok=True)
    print(f"Wrote {output}")
    for label, pair in digests.items():
        for name in NAMES:
            print(f"{label}/{name} {pair[name]}")


if __name__ == "__main__":
    main()
