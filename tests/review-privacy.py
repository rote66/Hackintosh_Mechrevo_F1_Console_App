"""Offline pre-commit audit of source files and unpacked release contents."""
import io
import os
import re
import struct
import subprocess
import sys
import zipfile
import zlib
from pathlib import Path

root = Path(__file__).resolve().parents[1]
paths = subprocess.check_output(
    ["git", "ls-files", "-co", "--exclude-standard", "-z"], cwd=root
).decode("utf-8").split("\0")
patterns = {
    "user or machine-local path": rb"(?i)(?:(?<![\w$./-])/(?:Users|home)/[\w.-]+/|/mnt/[a-z]/[\w.-]+/|(?<![a-z0-9])[a-z]:[\\/][a-z0-9_. -]+[\\/]|/private/var/folders/[\w-]+/)",
    "email": rb"(?i)\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b",
    "credential": rb"(?:-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|gh[pousr]_[\w]{30,}|github_pat_[\w]{30,}|AKIA[A-Z0-9]{16})",
}
local = {s.casefold() for s in sys.argv[1:] if len(s) >= 4}
local.update(s.casefold() for k in ("USERNAME", "COMPUTERNAME") if len(s := os.getenv(k, "")) >= 4)
errors = set()
counts = [0, 0]


def inspect(name, data):
    # Include wide strings even if unaligned inside a binary resource.
    streams = [data]
    for pattern in (rb"(?:[\x20-\x7e]\0){4,}", rb"(?:\0[\x20-\x7e]){4,}"):
        streams.extend(m[0].replace(b"\0", b"") for m in re.finditer(pattern, data))
    for stream in streams:
        for reason, pattern in patterns.items():
            if re.search(pattern, stream):
                errors.add((name, reason))
        if any(s.encode("utf-8") in stream.lower() for s in local):
            errors.add((name, "local identifier"))
    if name.endswith(".aml") or name.endswith("/MacOS/F1Profile"):
        if re.search(rb"(?:^|[\0 ])/(?:[a-zA-Z_][\w.-]*/)+[\w.-]+", data):
            errors.add((name, "absolute binary path"))
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        pos = 8
        while pos + 12 <= len(data):
            length, kind = struct.unpack_from(">I4s", data, pos)
            block = data[pos+8:pos+8+length]
            pos += 12 + length
            if kind == b"zTXt":
                inspect(name + ":text", zlib.decompress(block.split(b"\0", 1)[1][1:]))
            elif kind == b"iTXt":
                rest = block.split(b"\0", 1)[1]
                text = rest[2:].split(b"\0", 2)[2]
                inspect(name + ":text", zlib.decompress(text) if rest[0] else text)
            elif kind == b"eXIf":
                errors.add((name, "EXIF metadata; inspect manually"))


for rel in sorted(set(filter(None, paths))):
    if rel.lower().endswith(".md"):
        continue
    data = (root / rel).read_bytes()
    counts[0] += 1
    if rel.lower().endswith(".zip"):
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            inspect(rel + ":comment", archive.comment)
            for member in archive.infolist():
                counts[1] += 1
                inspect(rel + ":metadata", member.filename.encode() + member.extra + member.comment)
                inspect(rel + ":" + member.filename, archive.read(member))
    else:
        inspect(rel, data)
for name, reason in sorted(errors):
    print(f"{name}: {reason}", file=sys.stderr)
if errors:
    sys.exit(1)
print(f"PASS: privacy signatures in {counts[0]} project files and {counts[1]} unpacked release entries")
