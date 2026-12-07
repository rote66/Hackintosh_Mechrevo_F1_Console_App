"""Build an isolated full release with stub compilers and inspect its layout."""
import hashlib
import os
import plistlib
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
RESOURCES = "app/F1Console.app/Contents/Resources/"


def write_executable(path, source):
    path.write_text(source, encoding="utf-8")
    path.chmod(0o755)


def expected_sources(root):
    app = root / "app" / "F1Console.app"
    sources = {"README.md": root / "README.md"}
    sources.update({
        f"EFI/OC/ACPI/{name}": root / "build" / name
        for name in ("SSDT-F1-PROFILE.aml", "SSDT-F1-PWRB.aml")
    })
    for relative in ("Contents/Info.plist", "Contents/MacOS/F1Profile"):
        sources[f"EFI/OC/Kexts/F1Profile.kext/{relative}"] = root / "build/F1Profile.kext" / relative
    sources.update({
        "app/F1Console.app/" + path.relative_to(app).as_posix(): path
        for path in app.rglob("*") if path.is_file()
    })
    return sources


def check_status_sibling(archive, names, bash):
    status_name = RESOURCES + "Diagnostics/Check-Console-Status.command"
    install_name = RESOURCES + "Notifications/Install-Notifications.command"
    with tempfile.TemporaryDirectory(prefix="f1 extracted release ") as temp_dir:
        unpacked = Path(temp_dir) / "unzipped package"
        tools_dir = (unpacked / status_name).parent
        tools_dir.mkdir(parents=True)
        (tools_dir / "Check-Console-Status.command").write_bytes(archive.read(status_name))
        stub = unpacked / install_name
        stub.parent.mkdir()
        log = Path(temp_dir) / "stub invocation.txt"
        if os.name == "nt":
            log_invocation = 'printf \'%s\\n\' "$(cygpath -aw "$0")" "$*" "$(cygpath -aw "$PWD")" > "$INVOCATION_LOG"'
        else:
            log_invocation = 'printf \'%s\\n\' "$0" "$*" "$PWD" > "$INVOCATION_LOG"'
        stub.write_text("#!/bin/bash\n" + log_invocation + "\n", encoding="utf-8")
        stub.chmod(0o755)
        script = tools_dir / "Check-Console-Status.command"
        if os.name == "nt":
            command = (
                'script=$(cygpath -u "$1"); work=$(cygpath -u "$2"); '
                'export INVOCATION_LOG=$(cygpath -u "$3"); cd "$work"; exec bash "$script"'
            )
            result = subprocess.run(
                [bash, "-c", command, "package-review", str(script), temp_dir, str(log)],
                capture_output=True, text=True, encoding="utf-8", errors="replace",
            )
        else:
            env = os.environ | {"INVOCATION_LOG": str(log)}
            result = subprocess.run(
                [bash, str(script)], cwd=temp_dir, env=env, capture_output=True, text=True,
                encoding="utf-8", errors="replace",
            )
        assert result.returncode == 0, result.stderr
        invoked, args, cwd = log.read_text(encoding="utf-8").splitlines()
        assert Path(invoked).resolve() == stub.resolve()
        assert args == "--status"
        assert Path(cwd) == Path(temp_dir)
        assert install_name in names


def create_stub_build(root):
    build = root / "build"
    contents = build / "F1Profile.kext/Contents"
    (contents / "MacOS").mkdir(parents=True)
    revision_source = (root / "src/session/session.asl").read_bytes()
    revision = re.search(rb"(?m)^Name \(RVER, ([0-9]+)\)", revision_source)
    assert revision, "source AML must declare its RVER"
    profile_body = b"\x08RVER\x0a" + bytes([int(revision[1])])
    (build / "SSDT-F1-PROFILE.aml").write_bytes(make_aml(b"F5Prof\0\0", profile_body))
    (build / "SSDT-F1-PWRB.aml").write_bytes(make_aml(b"PwrKey\0\0", b"standard PWRB table"))
    (contents / "Info.plist").write_bytes((root / "Info.plist").read_bytes())
    version = plistlib.loads((root / "Info.plist").read_bytes())["CFBundleVersion"]
    tag = b"local.mechrevo.F1Profile".ljust(64, b"\0") + version.encode("ascii").ljust(64, b"\0")
    (contents / "MacOS/F1Profile").write_bytes(tag + b"stub x86_64 driver")


def make_aml(table_id, body):
    header = bytearray(36)
    header[:4] = b"SSDT"
    header[4:8] = (36 + len(body)).to_bytes(4, "little")
    header[8] = 2
    header[10:16] = b"F1TEST"
    header[16:24] = table_id
    header[24:28] = (1).to_bytes(4, "little")
    header[28:32] = b"TEST"
    header[32:36] = (1).to_bytes(4, "little")
    data = header + body
    data[9] = (-sum(data)) & 0xFF
    return bytes(data)


def check_invalid_rebuild_does_not_overwrite(root, archive_path):
    tool = root / "app/F1Console.app/Contents/Resources/Notifications/Notify.js"
    missing_tool = tool.with_suffix(".js.missing")
    original = archive_path.read_bytes()
    tool.rename(missing_tool)
    try:
        result = subprocess.run(
            [sys.executable, str(root / "packaging/build-release.py"), "--root", str(root),
             "--build-root", "build", "--output", str(archive_path)],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
        )
        assert result.returncode != 0, "packager must reject a missing required tool"
        assert archive_path.read_bytes() == original, "failed package must preserve the existing output"
    finally:
        missing_tool.rename(tool)


def find_bash():
    if os.name != "nt":
        return shutil.which("bash")
    for key in ("ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"):
        if os.environ.get(key):
            for relative in ("Git/bin/bash.exe", "Git/usr/bin/bash.exe"):
                candidate = Path(os.environ[key]) / relative
                if candidate.is_file():
                    return str(candidate)
    return None


def main():
    bash = find_bash()
    archive_path = None
    with tempfile.TemporaryDirectory(prefix="f1 package regression ") as temp_dir:
        workspace = Path(temp_dir)
        root = workspace / "F1 Console checkout"
        root.mkdir()
        for directory in ("app", "src", "packaging"):
            shutil.copytree(ROOT / directory, root / directory)
        for filename in ("build.sh", "Info.plist", "README.md"):
            shutil.copy2(ROOT / filename, root / filename)

        if os.name == "nt":
            create_stub_build(root)
            archive_path = root / f"dist/F1Console-{plistlib.loads((root / 'app/F1Console.app/Contents/Info.plist').read_bytes())['CFBundleVersion']}-macOS.zip"
            archive_path.parent.mkdir(parents=True)
            result = subprocess.run(
                [sys.executable, str(root / "packaging/build-release.py"), "--root", str(root),
                 "--build-root", "build", "--output", str(archive_path)],
                capture_output=True, text=True, encoding="utf-8", errors="replace",
            )
            assert result.returncode == 0, result.stdout + result.stderr
            build_tested = False
        elif bash:
            sdk = workspace / "MacKernelSDK"
            (sdk / "Headers/IOKit").mkdir(parents=True)
            (sdk / "Headers/IOKit/IOLib.h").write_text("", encoding="utf-8")
            (sdk / "Library/x86_64").mkdir(parents=True)
            (sdk / "Library/x86_64/libkmod.a").write_bytes(b"stub")
            lilu_headers = workspace / "Lilu/Contents/Resources/Headers"
            lilu_headers.mkdir(parents=True)
            (lilu_headers / "kern_efi.hpp").write_text("", encoding="utf-8")

            stub_dir = workspace / "tool stubs"
            stub_dir.mkdir()
            compile_stub = stub_dir / "compile-stub"
            write_executable(compile_stub, """#!/usr/bin/env python3
import pathlib, sys
output = pathlib.Path(sys.argv[sys.argv.index('-o') + 1])
output.parent.mkdir(parents=True, exist_ok=True)
output.write_bytes(b'stub object')
""")
            link_stub = stub_dir / "link-stub"
            write_executable(link_stub, """#!/usr/bin/env python3
import pathlib, plistlib, sys
version = plistlib.loads(pathlib.Path('Info.plist').read_bytes())['CFBundleVersion']
tag = b'local.mechrevo.F1Profile'.ljust(64, b'\\0') + version.encode('ascii').ljust(64, b'\\0')
output = pathlib.Path(sys.argv[sys.argv.index('-o') + 1])
output.parent.mkdir(parents=True, exist_ok=True)
output.write_bytes(tag + b'stub x86_64 driver')
""")
            iasl_stub = stub_dir / "iasl-stub"
            write_executable(iasl_stub, """#!/usr/bin/env python3
import pathlib, re, sys
prefix = pathlib.Path(sys.argv[sys.argv.index('-p') + 1])
if prefix.name == 'SSDT-F1-PROFILE':
    source = pathlib.Path('src/session/session.asl').read_bytes()
    revision = int(re.search(rb'(?m)^Name \\(RVER, ([0-9]+)\\)', source)[1])
    table_id = b'F5Prof\\0\\0'
    body = b'\\x08RVER\\x0a' + bytes([revision])
else:
    table_id = b'PwrKey\\0\\0'
    body = b'standard PWRB table'
header = bytearray(36)
header[:4] = b'SSDT'
header[4:8] = (36 + len(body)).to_bytes(4, 'little')
header[8] = 2
header[10:16] = b'F1TEST'
header[16:24] = table_id
header[24:28] = (1).to_bytes(4, 'little')
header[28:32] = b'TEST'
header[32:36] = (1).to_bytes(4, 'little')
data = header + body
data[9] = (-sum(data)) & 0xff
prefix.with_suffix('.aml').write_bytes(data)
""")

            env = os.environ.copy()
            for key in ("F1_BUILD_DIR", "F1_RELEASE_OUTPUT"):
                env.pop(key, None)
            env.update({
                "MAC_KERNEL_SDK": str(sdk),
                "LILU_HEADERS": str(lilu_headers),
                "CXX": str(compile_stub),
                "CC": str(compile_stub),
                "LD": str(link_stub),
                "IASL": str(iasl_stub),
                "F1_RESTORE_F12": "0",
            })
            result = subprocess.run(
                [bash, str(root / "build.sh")], cwd=root, env=env,
                capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
            )
            assert result.returncode == 0, result.stdout + result.stderr
            build_tested = True
        else:
            raise AssertionError("a POSIX bash shell is required for the package regression")

        app_info = plistlib.loads((root / "app/F1Console.app/Contents/Info.plist").read_bytes())
        version = app_info["CFBundleVersion"]
        if not archive_path:
            archive_path = root / f"dist/F1Console-{version}-macOS.zip"
        assert archive_path.is_file(), "default package name must use the app bundle version"
        assert sorted(path.name for path in (root / "dist").iterdir()) == [archive_path.name]
        assert (root / "build/SSDT-F1-PROFILE.aml").is_file()
        assert (root / "build/SSDT-F1-PWRB.aml").is_file()
        assert (root / "build/F1Profile.kext/Contents/MacOS/F1Profile").is_file()

        sources = expected_sources(root)
        with zipfile.ZipFile(archive_path) as archive:
            names = archive.namelist()
            assert names == sorted(sources), "ZIP must contain exactly the full release allowlist"
            assert archive.testzip() is None
            assert not any("noEFI" in name for name in names)
            assert not any(name.startswith("EFI/OC/Tools/") for name in names)
            for tool in ("Diagnostics/Check-Key-Route.command", "Diagnostics/Check-Console-Status.command",
                         "Notifications/Install-Notifications.command", "Notifications/Notify.js"):
                assert RESOURCES + tool in names
            assert any(name.startswith("app/F1Console.app/") for name in names)
            assert not any(name.startswith("app/F1控制台.app/") for name in names)
            readme = archive.read("README.md").decode("utf-8")
            assert all(marker in readme for marker in (
                "设备诊断", "SSDT-F1-PROFILE.aml", "SSDT-F1-PWRB.aml",
                "F1Console.app", "F1Profile.kext", "不写硬件",
            )), "README must describe the full release contents and read-only behavior"
            for name, source in sources.items():
                data = archive.read(name)
                assert hashlib.sha256(data).digest() == hashlib.sha256(source.read_bytes()).digest(), name
                info = archive.getinfo(name)
                assert info.create_system == 3
                mode = info.external_attr >> 16
                should_execute = name.endswith((".command", ".sh")) or "/MacOS/" in name
                assert bool(mode & stat.S_IXUSR) == should_execute, name
            check_status_sibling(archive, set(names), bash)
        check_invalid_rebuild_does_not_overwrite(root, archive_path)

    detail = "build.sh default build directory" if build_tested else "build.sh shell invocation skipped on Windows"
    print(f"PASS: {detail}, full ZIP allowlist/hashes/modes, and sibling tool lookup")


if __name__ == "__main__":
    main()
