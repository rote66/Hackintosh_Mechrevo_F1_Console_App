#!/usr/bin/env python3
"""Package a validated F1Console full EFI and app release."""

import argparse
import os
import plistlib
import re
import tempfile
import zipfile
from pathlib import Path


TOOLS = (
    "Check-Key-Route.command",
    "Check-Console-Status.command",
    "Install-Notifications.command",
    "Notify.js",
)
KEXT_FILES = (
    "Contents/Info.plist",
    "Contents/MacOS/F1Profile",
)
AML_FILES = (
    "SSDT-F1-PROFILE.aml",
    "SSDT-F1-PWRB.aml",
)
F12_MACRO = bytes.fromhex("ffff027b00ff00410158")


def read_plist(path):
    try:
        return plistlib.loads(path.read_bytes())
    except (OSError, plistlib.InvalidFileException, ValueError) as exc:
        raise SystemExit(f"invalid plist {path}: {exc}") from exc


def archive_mode(path, arcname):
    if path.suffix in {".command", ".sh"} or "/MacOS/" in f"/{arcname}":
        return 0o755
    return 0o644


def add_file(files, source, archive_name):
    source = source.resolve(strict=True)
    if not source.is_file():
        raise SystemExit(f"not a regular file: {source}")
    if archive_name in files:
        raise SystemExit(f"duplicate archive path: {archive_name}")
    files[archive_name] = source


def find_tool(root, name):
    candidate = root / "Tools" / name
    if candidate.is_file():
        return candidate
    raise SystemExit(f"missing required tool source: Tools/{name}")


def validate_aml(path, expected_table_id):
    data = path.read_bytes()
    if (
        len(data) < 36
        or data[:4] != b"SSDT"
        or int.from_bytes(data[4:8], "little") != len(data)
        or sum(data) % 256 != 0
        or data[16:24] != expected_table_id
    ):
        raise SystemExit(f"invalid or mismatched ACPI table: {path}")


def validate_build(root, build_root, variant):
    aml_paths = {name: build_root / name for name in AML_FILES}
    kext_root = build_root / "F1Profile.kext"
    driver_info = kext_root / "Contents/Info.plist"
    driver_binary = kext_root / "Contents/MacOS/F1Profile"
    required = [*aml_paths.values(), driver_info, driver_binary]
    missing = [str(path) for path in required if not path.is_file()]
    if missing:
        raise SystemExit("missing built driver artifacts: " + ", ".join(missing))

    source_version = read_plist(root / "Info.plist").get("CFBundleVersion")
    built_info = read_plist(driver_info)
    built_version = built_info.get("CFBundleVersion")
    if not isinstance(source_version, str) or not source_version:
        raise SystemExit("Info.plist has no CFBundleVersion")
    if built_version != source_version:
        raise SystemExit(
            f"stale/mismatched build {build_root} (F1Profile {built_version}, expected {source_version}); "
            "rebuild before packaging"
        )

    try:
        kmod_tag = (
            b"local.mechrevo.F1Profile".ljust(64, b"\0")
            + source_version.encode("ascii").ljust(64, b"\0")
        )
    except UnicodeEncodeError as exc:
        raise SystemExit("driver version must contain ASCII characters") from exc
    binary = driver_binary.read_bytes()
    revision = re.search(rb"(?m)^Name \(RVER, ([0-9]+)\)", (root / "src/session/session.asl").read_bytes())
    built_revisions = re.findall(rb"\x08RVER\x0a(.)", aml_paths[AML_FILES[0]].read_bytes(), re.S)
    if not revision or built_revisions != [bytes([int(revision[1])])] or kmod_tag not in binary:
        raise SystemExit(f"stale/mismatched build {build_root}; rebuild before packaging")

    profile = aml_paths[AML_FILES[0]].read_bytes()
    pwrb = aml_paths[AML_FILES[1]].read_bytes()
    validate_aml(aml_paths[AML_FILES[0]], b"F5Prof\0\0")
    validate_aml(aml_paths[AML_FILES[1]], b"PwrKey\0\0")
    if variant == "rescue-f12":
        if b"RKAE" not in profile or F12_MACRO not in pwrb or b"e07b=e0fe" not in pwrb:
            raise SystemExit("rescue-F12 build is missing its handler, macro, or PS/2 mapping")
    elif b"RKAE" in profile or F12_MACRO in pwrb or b"e07b=e0fe" in pwrb:
        raise SystemExit("standard build contains the legacy F12 shortcut; rebuild the default variant")
    return aml_paths, kext_root


def collect_files(root, build_root, variant):
    app = root / "app/F1Console.app"
    app_info = read_plist(app / "Contents/Info.plist")
    app_version = app_info.get("CFBundleVersion")
    if (
        not isinstance(app_version, str)
        or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+-]*", app_version)
        or app_info.get("CFBundleShortVersionString") != app_version
    ):
        raise SystemExit("app Info.plist must have matching, filename-safe bundle versions")

    aml_paths, kext_root = validate_build(root, build_root, variant)
    files = {}
    for name in AML_FILES:
        add_file(files, aml_paths[name], f"EFI/OC/ACPI/{name}")
    for relative in KEXT_FILES:
        add_file(files, kext_root / relative, f"EFI/OC/Kexts/F1Profile.kext/{relative}")

    for name in TOOLS:
        add_file(files, find_tool(root, name), f"EFI/OC/Tools/{name}")

    if not (root / "README.md").is_file():
        raise SystemExit("missing required document: README.md")
    add_file(files, root / "README.md", "README.md")

    if not app.is_dir():
        raise SystemExit(f"missing app bundle: {app}")
    for source in sorted(app.rglob("*")):
        if source.is_symlink():
            raise SystemExit(f"app bundle contains an unsupported symlink: {source}")
        if source.is_file():
            add_file(files, source, "app/F1Console.app/" + source.relative_to(app).as_posix())
    if "app/F1Console.app/Contents/MacOS/F1Console" not in files:
        raise SystemExit("app bundle is missing Contents/MacOS/F1Console")

    output_name = f"F1Console-{app_version}-macOS.zip"
    if variant == "rescue-f12":
        output_name = f"F1Console-{app_version}-rescue-F12-macOS.zip"
    return files, output_name


def verify_archive(path, files):
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        expected = sorted(files)
        if names != expected:
            raise SystemExit("generated ZIP has unexpected, duplicate, or missing members")
        if archive.testzip() is not None:
            raise SystemExit("generated ZIP failed CRC validation")
        for name in expected:
            if archive.read(name) != files[name].read_bytes():
                raise SystemExit(f"generated ZIP content mismatch: {name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--output", type=Path)
    parser.add_argument("--build-root", type=Path, default=Path("build"))
    parser.add_argument("--variant", choices=("standard", "rescue-f12"), default="standard")
    args = parser.parse_args()

    root = args.root.resolve()
    if args.variant == "rescue-f12" and args.output is None:
        raise SystemExit("rescue-F12 requires --output with a private path outside dist/")
    build_root = args.build_root if args.build_root.is_absolute() else root / args.build_root
    build_root = build_root.resolve()
    files, output_name = collect_files(root, build_root, args.variant)
    output = args.output if args.output and args.output.is_absolute() else (
        root / args.output if args.output else root / "dist" / output_name
    )
    if output.is_symlink():
        raise SystemExit(f"refusing to replace a symlink output path: {output}")
    output = output.resolve()
    if args.variant == "rescue-f12":
        dist_root = (root / "dist").resolve()
        if output == dist_root or dist_root in output.parents:
            raise SystemExit("rescue-F12 output must be an explicit private path outside dist/")
    if output in files.values():
        raise SystemExit("output path would overwrite a packaged source file")
    if output.exists() and output.is_dir():
        raise SystemExit(f"output path is a directory: {output}")

    output.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary_name = tempfile.mkstemp(prefix=f".{output.name}.", suffix=".tmp", dir=output.parent)
    os.close(fd)
    temporary = Path(temporary_name)
    try:
        with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for name, source in sorted(files.items()):
                info = zipfile.ZipInfo(name)
                info.create_system = 3
                info.external_attr = (archive_mode(source, name) & 0xFFFF) << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(info, source.read_bytes())
        verify_archive(temporary, files)
        os.chmod(temporary, 0o644)
        os.replace(temporary, output)
    finally:
        temporary.unlink(missing_ok=True)
    print(output)


if __name__ == "__main__":
    main()
