"""Exercise the shipping AML against simulated RAM; no host hardware access."""
import re
import subprocess
import sys
import tempfile
from pathlib import Path

table = Path(sys.argv[3]) if len(sys.argv) > 3 else Path(__file__).resolve().parents[1] / "build/SSDT-F1-PROFILE.aml"
iasl, debugger = sys.argv[1:3]
root = Path(__file__).resolve().parents[1]
session_aml = (root / "src/session/session.asl").read_text()
driver = (root / "src/session/Driver.cpp").read_text()
assert re.search(r"Name \(RVER,\s*19\)", session_aml)
assert "Method (F1PR, 0, Serialized)" in session_aml
assert "ECRW (0x7C5, Zero)" in session_aml
assert "evaluateInteger(\"F1PR\"" in driver
assert b"F1PR" in table.read_bytes()
source = r'''DefinitionBlock ("", "DSDT", 2, "REVIEW", "SIM", 1) {
Scope (\_SB) {
Device (INOU) { Name (_HID, "FIV9001") Name (ERAM,Buffer(4096){})
 Name (WCTR, Zero) Name (C751, Zero) Name (C767, Zero) Name (C766, Zero) Name (C75B, Zero) Name (C464, Zero)
 Method (RSTC,0) { WCTR=Zero Return(Zero) }
 Method (ECRR,1) {
  If (Arg0 == 0x75B && DerefOf(ERAM[0xFF5]) != Zero) { C75B++ If (C75B == One) { Return (0x100) } }
  If (Arg0 == 0x464 && DerefOf(ERAM[0xFF4]) != Zero) { C464++ Local0=DerefOf(ERAM[Arg0]) If (C464 == 2) { Local0 ^= One } Return(Local0) }
  If (Arg0 == 0x766) { If (DerefOf(ERAM[0xFFE]) != Zero) { Return (0x100) }
   If (DerefOf(ERAM[0xFF8]) != Zero && WCTR != Zero) { Return (0x100) }
   C766++ Local0=DerefOf(ERAM[Arg0]) If (DerefOf(ERAM[0xFFF]) != Zero && (C766 & One) != Zero) { Local0 ^= 0x02 } Return(Local0) }
  If (Arg0 == 0x751) { If (DerefOf(ERAM[0xFFA]) != Zero) { Return (0x100) }
   C751++ Local0=DerefOf(ERAM[Arg0]) If (DerefOf(ERAM[0xFFC]) != Zero && (C751 & One) != Zero) { Local0 ^= 0x10 } Return(Local0) }
   If (Arg0 == 0x767) { If (DerefOf(ERAM[0xFFB]) != Zero || (DerefOf(ERAM[0xFF9]) != Zero && WCTR != Zero)) { Return (0x100) }
   C767++ Local0=DerefOf(ERAM[Arg0]) If (DerefOf(ERAM[0xFFD]) != Zero && (C767 & One) != Zero) { Local0 ^= 0x10 } Return(Local0) }
  Return (DerefOf (ERAM[Arg0])) }
  Method (ECRW,2) { WCTR++ ERAM[Arg0]=Arg1 If (Arg0 == 0xFF5) { C75B=Zero } If (Arg0 == 0xFF4) { C464=Zero } If (Arg0 == 0x766 && DerefOf(ERAM[0xFF7]) != Zero) { ERAM[0x767] = DerefOf(ERAM[0x767]) ^ 0x10 } If (Arg0 == 0x766 && DerefOf(ERAM[0xFF6]) != Zero) { ERAM[0x7C5] = 0x10 } Return(Arg1) } }
Device (AMW0) { Name (_HID,"FIV9002") Method (RKBC,2) { Local0=Buffer(2){0,0x22}
 Local0[0]=\_SB.INOU.ECRR(Arg0+(Arg1<<8)) Return (Local0) }
 Method (WMBC,3) { Return (Zero) } }
Device (PC00) { Name (_HID,"FIV9003") Device (LPCB) { Name (_ADR,Zero)
 Device (PS2K) { Name (_ADR,Zero) } Device (EC0) { Name (_ADR,One) Name (XCIN, One) } } }
External (\_SB.F5DG.F1OC, MethodObj)
Method (OCLN,0) { Local0=\_SB.F5DG.F1OC() Return(SizeOf(Local0)) }
} }'''
steps = []


def io(name, args, expected):
    steps.append(("execute \\_SB." + name + "".join(f" 0x{x:X}" for x in args), expected))


def poke(address, value):
    io("INOU.ECRW", [address, value], value)


def raw(address, value):
    io("INOU.ECRR", [address], value)


def write_count(value):
    io("INOU.WCTR", [], value)


def reset_write_count():
    io("INOU.RSTC", [], 0)


def control(setter, getter, address, mask, mapping, invalid, seed):
    poke(address, seed)
    for value, bits in mapping:
        io("F5DG."+setter, [value], value if setter == "F1TC" else value + 1)
        io("F5DG."+getter, [], value)
        raw(address, (seed & ~mask) | bits)
    io("F5DG."+setter, [invalid], 0)
    raw(address, (seed & ~mask) | mapping[-1][1])
    poke(0x7C5, 0x10)
    io("F5DG."+setter, [mapping[0][0]], 0)
    raw(address, (seed & ~mask) | mapping[-1][1])
    poke(0x7C5, 0)


poke(0x740, 0x12)
poke(0x78E, 0x6C)
poke(0x766, 2)
poke(0x742, 0x20)
poke(0x751, 0x50)
poke(0x783, 30)
poke(0x784, 40)
poke(0x741, 0x21)
poke(0x7C5, 0x10)
poke(0x7C6, 4)
poke(0x75B, 100)
poke(0x75C, 90)
poke(0x464, 7)
poke(0x465, 8)
poke(0x46C, 6)
poke(0x46B, 200)
reset_write_count()
io("OCLN", [], 60)
write_count(0)
poke(0x740, 0x11)
reset_write_count()
io("OCLN", [], 1)
write_count(0)
poke(0x740, 0)
reset_write_count()
io("OCLN", [], 1)
write_count(0)
poke(0x740, 0x12)
poke(0x78E, 0)
reset_write_count()
io("OCLN", [], 1)
write_count(0)
poke(0x78E, 0x6C)
# The first read returns an out-of-range error, then the real EC byte is 255.
# AML must reject the first value before storing it in the byte buffer.
poke(0x75B, 0xFF)
poke(0xFF5, 1)
reset_write_count()
io("OCLN", [], 1)
write_count(0)
poke(0xFF5, 0)
poke(0x75B, 100)
poke(0xFF4, 1)
reset_write_count()
io("OCLN", [], 1)
write_count(0)
poke(0xFF4, 0)
reset_write_count()
io("OCLN", [], 60)
write_count(0)
poke(0xFFA, 1)
reset_write_count()
io("OCLN", [], 1)
write_count(0)
poke(0xFFA, 0)
poke(0x7C5, 0)
poke(0x741, 0)
io("F5DG.F1CP", [], 15)
control("F1US", "F1UG", 0x767, 0x10, [(1,16),(0,0)], 2, 0x83)
poke(0x766, 0x14)
poke(0x767, 0x93)
io("F5DG.F1CP", [], 14)
io("F5DG.F1UG", [], 0xFFFFFFFF)
poke(0x751, 0xA0)
reset_write_count()
io("F5DG.F1SC", [], 1)
io("F5DG.F1RM", [], 0xA000)
write_count(0)
poke(0x740, 0x11)
io("F5DG.F1SC", [], 0xFFFFFFFF)
poke(0x740, 0x12)
poke(0x78E, 0)
io("F5DG.F1SC", [], 0xFFFFFFFF)
poke(0x78E, 0x6C)
for selector, family in ((0x00, 1), (0xA0, 0), (0x10, 2), (0x50, 2), (0x90, 0xFF), (0x33, 0xFF)):
    poke(0x751, selector)
    io("F5DG.F1RM", [], (selector << 8) | family)
poke(0x751, 0x00)
poke(0xFFC, 1)
io("F5DG.F1RM", [], 0xFFFFFFFF)
poke(0xFFC, 0)
poke(0xFFA, 1)
io("F5DG.F1RM", [], 0xFFFFFFFF)
poke(0xFFA, 0)
poke(0x767, 0x83)
poke(0xFFD, 1)
io("F5DG.F1SC", [], 0xFFFFFFFF)
poke(0xFFD, 0)
poke(0xFFB, 1)
io("F5DG.F1SC", [], 0xFFFFFFFF)
poke(0xFFB, 0)
reset_write_count()
io("F5DG.F1SC", [], 0)
io("F5DG.F1RM", [], 1)
write_count(0)
poke(0x7C5, 0x10)
poke(0x767, 0x93)
reset_write_count()
io("F5DG.F1SC", [], 1)
io("F5DG.F1UG", [], 0xFFFFFFFF)
io("F5DG.F1US", [0], 0)
write_count(0)
poke(0x7C5, 0)
poke(0x767, 0x83)
# Explicitly prepare only from the stable, unsupported ec:14 state. Preserve
# every unrelated byte bit and leave the configured USB trigger off.
poke(0x766, 0x14)
poke(0x767, 0x83)
reset_write_count()
io("F5DG.F1SP", [1], 1)
write_count(1)
raw(0x766, 0x16)
raw(0x767, 0x83)
poke(0x766, 0x14)
poke(0x767, 0x93)
reset_write_count()
io("F5DG.F1SP", [1], 0)
write_count(0)
raw(0x766, 0x14)
raw(0x767, 0x93)
poke(0x767, 0x83)
poke(0x766, 0x16)
reset_write_count()
io("F5DG.F1SP", [1], 0)
write_count(0)
raw(0x766, 0x16)
raw(0x767, 0x83)
poke(0x766, 0x14)
poke(0xFFE, 1)
reset_write_count()
io("F5DG.F1SP", [1], 0)
write_count(0)
poke(0xFFE, 0)
poke(0xFFF, 1)
reset_write_count()
io("F5DG.F1SP", [1], 0)
write_count(0)
poke(0xFFF, 0)
poke(0xFF8, 1)
reset_write_count()
io("F5DG.F1SP", [1], 0)
write_count(1)
poke(0xFF8, 0)
raw(0x766, 0x16)
# On-path preparation is separately typed. It sets only 0x766[1] and preserves
# the exact configured-on 0x767 byte plus all unrelated 0x766 bits.
poke(0x766, 0x14)
poke(0x767, 0x93)
reset_write_count()
io("F5DG.F1SO", [1], 1)
write_count(1)
raw(0x766, 0x16)
raw(0x767, 0x93)
poke(0x766, 0x14)
poke(0x767, 0x83)
reset_write_count()
io("F5DG.F1SO", [1], 0)
write_count(0)
raw(0x766, 0x14)
raw(0x767, 0x83)
poke(0x766, 0x16)
poke(0x767, 0x93)
reset_write_count()
io("F5DG.F1SO", [1], 0)
write_count(0)
raw(0x766, 0x16)
raw(0x767, 0x93)
poke(0x766, 0x14)
poke(0x767, 0x93)
poke(0xFF9, 1)
reset_write_count()
io("F5DG.F1SO", [1], 0)
write_count(1)
poke(0xFF9, 0)
raw(0x766, 0x16)
raw(0x767, 0x93)
poke(0x766, 0x14)
poke(0x767, 0x93)
poke(0xFF8, 1)
reset_write_count()
io("F5DG.F1SO", [1], 0)
write_count(1)
poke(0xFF8, 0)
raw(0x766, 0x16)
raw(0x767, 0x93)
poke(0x766, 0x14)
poke(0x767, 0x93)
poke(0xFF7, 1)
reset_write_count()
io("F5DG.F1SO", [1], 0)
write_count(1)
raw(0x766, 0x16)
raw(0x767, 0x83)
poke(0xFF7, 0)
poke(0x766, 0x14)
poke(0x767, 0x93)
poke(0xFF6, 1)
reset_write_count()
io("F5DG.F1SO", [1], 0)
write_count(1)
raw(0x766, 0x16)
raw(0x767, 0x93)
poke(0xFF6, 0)
poke(0x766, 0x14)
poke(0x767, 0x93)
poke(0x7C5, 0)
poke(0x7C5, 0x10)
reset_write_count()
io("F5DG.F1SO", [1], 0)
write_count(0)
raw(0x766, 0x14)
raw(0x767, 0x93)
poke(0x7C5, 0)
poke(0x766, 0)
poke(0x767, 0x83)
control("F1TC", "F1TG", 0x7CC, 0x80, [(2,128),(1,0)], 0, 0x45)
control("F1BH", "F1BG", 0x7A6, 0x30, [(1,16),(2,32),(0,0)], 3, 0x83)
poke(0x7A6, 0x30)
io("F5DG.F1BG", [], 0xFFFFFFFF)
io("F5DG.F1BH", [1], 0)
raw(0x7A6, 0x30)
poke(0x766, 0)
io("F5DG.F1US", [1], 0)
raw(0x767, 0x83)
poke(0x742, 0)
io("F5DG.F1TC", [2], 0)
raw(0x7CC, 0x45)
control("F1KB", "F1KG", 0x78C, 0xF0, [(0,16),(1,48),(2,80)], 3, 0x0B)
poke(0x78C, 0xAB)
io("F5DG.F1KB", [1], 0)
raw(0x78C, 0xAB)
poke(0x78C, 0x0B)
io("F5DG.F1KB", [3], 0)
raw(0x78C, 0x0B)
control("F1KP", "F1PG", 0x78C, 0x02, [(1,0),(0,2)], 2, 0xAB)

# Stage every preset through the same AML methods the kext uses. Compare physical
# addresses from the mock EC, not a software receipt or the name of a table.
images = []
aml = table.read_bytes()
for key in (b"OFFC", b"GLOW", b"GMED", b"GMNG", b"OHIG", b"OLOW"):
    images.append(re.search(rb"\x08"+key+rb"\x11.{1,4}?\x0a\x32(.{50})", aml, re.S)[1])
addresses = [0x751,0x783,0x784,*range(0xF00,0xF10),*range(0xF11,0xF30)]
old = images[0]
for a, v in zip(addresses, old):
    poke(a, v)
poke(0x7C6, 4)
io("F5DG.GATE", [1], 1)
for boost in (False, True):
    if boost:
        io("F5DG.FANB", [old[0]], 1)
        old = bytes([old[0] | 64]) + old[1:]
    for image in images[1:] + images[:1]:
        target = bytes([image[0] | (64 if boost else 0)]) + image[1:]
        def cas(index, a, b):
            if a != b:
                io("F5DG.SCAS", [index, a, b], 1)
        for i in (1,2):
            if target[i] < old[i]:
                cas(i, old[i], target[i])
        cas(50,4,0)
        for i in [*range(3,50),0]:
            cas(i, old[i], target[i])
        cas(50,0,4)
        for i in (2,1):
            if target[i] > old[i]:
                cas(i, old[i], target[i])
        for a,v in zip(addresses, target):
            raw(a,v)
        old = target
with tempfile.TemporaryDirectory() as tmp:
    d = Path(tmp)
    mock = d / "mock.dsl"
    mock.write_text(source)
    compiled = subprocess.run([iasl, str(mock)], cwd=d, capture_output=True, text=True)
    if compiled.returncode:
        sys.stderr.write(compiled.stdout + compiled.stderr)
        compiled.check_returncode()
    result = subprocess.run([debugger, str(mock.with_suffix(".aml")), str(table)],
                            input="\n".join(["osi install Darwin", *(c for c,_ in steps),"quit",""]),
                            cwd=d, text=True, capture_output=True, check=True, timeout=60)
readings = [int(n,16) for n in re.findall(r"\[Integer\]\s*=\s*([0-9a-fA-F]+)", result.stdout)]
assert len(readings) == len(steps), (len(readings), len(steps), result.stdout[-2000:])
for index, ((cmd, expected), actual) in enumerate(zip(steps, readings)):
    aml_true = (expected == 1 and actual in (0xFFFFFFFF, 0xFFFFFFFFFFFFFFFF) and
                (cmd == "execute \\_SB.F5DG.GATE 0x1" or cmd.startswith("execute \\_SB.F5DG.SCAS ")))
    context = "\n".join(
        f"{step + 1}: {steps[step][0]} => 0x{steps[step][1]:X}"
        for step in range(max(0, index - 2), min(len(steps), index + 3))
    )
    assert actual == expected or aml_true, (
        f"step {index + 1}/{len(steps)}: {cmd}; expected 0x{expected:X}, "
        f"actual 0x{actual:X}\nsurrounding commands:\n{context}"
    )
print(f"PASS: {len(steps)} independent AML checks: USB, Type-C, battery, keyboard, six presets with/without boost")
