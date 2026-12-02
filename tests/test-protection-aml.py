"""Exercise the shipped one-shot fan-protection recovery AML in ACPICA."""
import re
import subprocess
import sys
import tempfile
from pathlib import Path


here = Path(__file__).resolve().parent
if len(sys.argv) not in (3, 4):
    sys.exit('usage: test-protection-aml.py IASL ACPIEXEC [SSDT-F1-PROFILE.aml]')

iasl, acpiexec = sys.argv[1:3]
table = (Path(sys.argv[3]) if len(sys.argv) == 4 else
         here.parent / 'build/SSDT-F1-PROFILE.aml').resolve(strict=True)
power_table = table.with_name('SSDT-F1-PWRB.aml')
assert table.is_file() and power_table.is_file()
assert b'F1PR' in table.read_bytes(), f'{table} does not contain F1PR'

dsdt = r'''DefinitionBlock ("", "DSDT", 2, "F1", "F1PRTST", 1) {
Scope (\_SB) {
 Device (PC00) { Name (_HID, "FIV0002") Device (LPCB) { Name (_ADR, 0)
  Device (EC0) { Name (_HID, "FIV0003") OperationRegion (TEST, SystemMemory, 0x2000, 1)
   Field (TEST, ByteAcc, NoLock, Preserve) { XCIN, 1 }
  }
  Device (PS2K) { Name (_HID, "MSFT0001") }
 } }
 Device (INOU) {
  Name (_HID, "FIV0004") Name (ERAM, Buffer (4096) {})
  Name (NWRT, Zero) Name (WADR, 0xFFFF) Name (WVAL, 0xFFFFFFFF)
  Name (MODE, Zero) Name (F10C, Zero) Name (DUTC, Zero) Name (F10A, 0xFFFFFFFF)
  Name (RDFB, Zero)
  Method (ECRR, 1) {
   Local0 = DerefOf (ERAM [Arg0])
   If (Arg0 == 0xF10) {
    F10C++
    If (MODE == One) { Return (0x100) }
    If (MODE == 2 && F10C == 2) { Return (0x100) }
    If (MODE == 3 && F10C == 4) { Return (0x100) }
   }
   If (Arg0 == 0x7C5 && NWRT != Zero && RDFB) { Return (0x10) }
   If (Arg0 == 0xF11) {
    DUTC++
    If (MODE == 4 && DUTC == 2) { Return (0x1E) }
   }
   Return (Local0)
  }
  Method (ECRW, 2) {
   If (Arg0 == 0x7C5) { F10A = F10C }
   ERAM [Arg0] = Arg1
   NWRT++ WADR = Arg0 WVAL = Arg1
   Return (Arg1)
  }
 }
 Device (AMW0) {
  Name (_HID, "FIV0005")
  Method (RKBC, 2) {
   Local0 = Buffer (2) { 0, 0 }
   If (Arg0 == 0x40 && Arg1 == 7) {
    Local0 [0] = \_SB.INOU.ECRR (0x740) Local0 [1] = \_SB.INOU.ECRR (0x741)
   } ElseIf (Arg0 == 0x51 && Arg1 == 7) {
    Local0 [0] = \_SB.INOU.ECRR (0x751) Local0 [1] = \_SB.INOU.ECRR (0x78E)
   } ElseIf (Arg0 == 0x83 && Arg1 == 7) {
    Local0 [0] = \_SB.INOU.ECRR (0x783) Local0 [1] = \_SB.INOU.ECRR (0x784)
   } ElseIf (Arg0 == 0x84 && Arg1 == 7) {
    Local0 [0] = \_SB.INOU.ECRR (0x784) Local0 [1] = Zero
   } ElseIf (Arg0 == Zero && Arg1 == 0x0F) {
    Local0 [0] = \_SB.INOU.ECRR (0xF00) Local0 [1] = \_SB.INOU.ECRR (0xF01)
   } ElseIf (Arg0 == 0x2F && Arg1 == 0x0F) {
    Local0 [0] = \_SB.INOU.ECRR (0xF2F) Local0 [1] = Zero
   } ElseIf (Arg0 == 0xC6 && Arg1 == 7) {
    Local0 [0] = \_SB.INOU.ECRR (0x7C6) Local0 [1] = \_SB.INOU.ECRR (0x7C7)
   } ElseIf (Arg0 == 0x41 && Arg1 == 7) {
    Local0 [0] = \_SB.INOU.ECRR (0x741) Local0 [1] = \_SB.INOU.ECRR (0x742)
   } Else {
    Local0 [0] = \_SB.INOU.ECRR (Arg0 + (Arg1 << 8))
   }
   Return (Local0)
  }
 }
}
External (\_SB.F5DG.PRST, IntObj)
External (\_SB.F5DG.OWND, IntObj)
Scope (\_SB) {
Method (INIT, 2) {
 \_SB.INOU.MODE = Arg0
 \_SB.INOU.ERAM [0x740] = 0x12 \_SB.INOU.ERAM [0x78E] = 0x6C
 \_SB.INOU.ERAM [0x741] = Zero \_SB.INOU.ERAM [0x742] = 0x22
 \_SB.INOU.ERAM [0x7C5] = 0x10 \_SB.INOU.ERAM [0x7C6] = Zero
 \_SB.INOU.ERAM [0x7C7] = Zero \_SB.INOU.ERAM [0x751] = 0xA0
 \_SB.INOU.ERAM [0x783] = Zero \_SB.INOU.ERAM [0x784] = Zero
 \_SB.INOU.ERAM [0xF10] = Zero \_SB.INOU.ERAM [0xF11] = Zero
 \_SB.PC00.LPCB.EC0.XCIN = One
 \_SB.INOU.NWRT = Zero \_SB.INOU.WADR = 0xFFFF
 \_SB.INOU.WVAL = 0xFFFFFFFF \_SB.INOU.F10C = Zero
 \_SB.INOU.DUTC = Zero \_SB.INOU.F10A = 0xFFFFFFFF
 \_SB.INOU.RDFB = Zero \_SB.F5DG.PRST = Zero \_SB.F5DG.OWND = Zero
 If (Arg1 == 5) {
  \_SB.INOU.ERAM [0x741] = One
  \_SB.INOU.ERAM [0x783] = 0x1E \_SB.INOU.ERAM [0x784] = 0x28
 } ElseIf (Arg1 == 6) {
  \_SB.PC00.LPCB.EC0.XCIN = Zero
 } ElseIf (Arg1 == 7) {
  \_SB.INOU.ERAM [0x751] = 0x80
 } ElseIf (Arg1 == 8) {
  \_SB.INOU.ERAM [0xF11] = 0x1E
 } ElseIf (Arg1 == 9) {
  \_SB.INOU.ERAM [0x783] = 0x1E \_SB.INOU.ERAM [0x784] = 0x28
 } ElseIf (Arg1 == 10) {
  \_SB.F5DG.OWND = One
 } ElseIf (Arg1 == 11) {
  \_SB.INOU.RDFB = One
 }
 Return (Zero)
}
Method (STAT, 2) {
 Local0 = 0xA0 Local1 = Zero Local2 = Zero Local3 = Zero
 If (Arg1 == 5) { Local1 = One Local2 = 0x1E Local3 = 0x28 }
 If (Arg1 == 7) { Local0 = 0x80 }
 If (Arg1 == 9) { Local2 = 0x1E Local3 = 0x28 }
 If (DerefOf (\_SB.INOU.ERAM [0x740]) != 0x12 || DerefOf (\_SB.INOU.ERAM [0x78E]) != 0x6C ||
     DerefOf (\_SB.INOU.ERAM [0x741]) != Local1 || DerefOf (\_SB.INOU.ERAM [0x742]) != 0x22 ||
     DerefOf (\_SB.INOU.ERAM [0x7C5]) != Arg0 || DerefOf (\_SB.INOU.ERAM [0x7C6]) != Zero ||
     DerefOf (\_SB.INOU.ERAM [0x7C7]) != Zero || DerefOf (\_SB.INOU.ERAM [0x751]) != Local0 ||
     DerefOf (\_SB.INOU.ERAM [0x783]) != Local2 || DerefOf (\_SB.INOU.ERAM [0x784]) != Local3 ||
     DerefOf (\_SB.INOU.ERAM [0xF10]) != Zero) { Return (Zero) }
 If (Arg1 == 6) {
  If (\_SB.PC00.LPCB.EC0.XCIN != Zero) { Return (Zero) }
 } ElseIf (\_SB.PC00.LPCB.EC0.XCIN != One) { Return (Zero) }
 If (Arg1 == 10) {
  If (!\_SB.F5DG.OWND) { Return (Zero) }
 } ElseIf (\_SB.F5DG.OWND) { Return (Zero) }
 For (Local0 = 0xF00, Local0 <= 0xF2F, Local0++) {
  Local1 = Zero
  If (Arg1 == 8 && Local0 == 0xF11) { Local1 = 0x1E }
  If (DerefOf (\_SB.INOU.ERAM [Local0]) != Local1) { Return (Zero) }
 }
 Return (One)
}
}
}'''


def run_case(mode, setup=0, expected_result=0, label=None):
    with tempfile.TemporaryDirectory() as temp:
        d = Path(temp)
        source = d / 'recovery-fixture.dsl'
        source.write_text(dsdt)
        subprocess.run([iasl, str(source)], cwd=d, check=True,
                       stdout=subprocess.DEVNULL)

        checks = []
        def check(command, expected=1, strict=False):
            checks.append((r'execute \_SB.' + command, expected, strict))

        check(f'INIT {mode} {setup}', 0)
        check(f'STAT 0x10 {setup}')
        check('F5DG.RVER', 19)
        check('F5DG.F1PR', expected_result, strict=True)
        write_count = 1 if expected_result in (1, 2) else 0
        check('INOU.NWRT', write_count)
        check('INOU.WADR', 0x7C5 if write_count else 0xFFFF)
        check('INOU.WVAL', 0 if write_count else 0xFFFFFFFF)
        check('INOU.F10A', 4 if write_count else 0xFFFFFFFF)
        if mode in (1, 2, 3, 4):
            check('INOU.F10C', {1: 2, 2: 2, 3: 4, 4: 0}[mode])
        elif expected_result == 1:
            check('INOU.F10C', 6)
        elif expected_result == 2:
            check('INOU.F10C', 4)
        if expected_result == 1:
            check('INOU.DUTC', 5)
        elif mode in (1, 2, 4) or setup in (7, 8, 9):
            check('INOU.DUTC', 2)
        elif mode == 3 or expected_result == 2:
            check('INOU.DUTC', 3)
        protect_after = 0 if write_count else 0x10
        check(f'STAT {protect_after} {setup}')
        check('F5DG.PRST', 3 if expected_result == 1 else 4 if expected_result == 2 else 1)
        check('F5DG.F1PR', 0)
        check('INOU.NWRT', write_count)

        commands = ['osi install Darwin', *[cmd for cmd, _, _ in checks],
                    'osi remove Darwin', 'quit', '']
        result = subprocess.run(
            [acpiexec, str(source.with_suffix('.aml')), str(table), str(power_table)],
            cwd=d, text=True, input='\n'.join(commands), capture_output=True,
            check=True, timeout=90)
        actual = [int(value, 16) for value in
                  re.findall(r'\[Integer\]\s*=\s*([a-f0-9]+)', result.stdout, re.I)]
        assert len(actual) == len(checks), (mode, len(actual), len(checks), result.stdout[-4000:])
        for (command, expected, strict), observed in zip(checks, actual):
            assert observed == expected or (not strict and expected == 1 and
                                            observed in (0xFFFFFFFF, 0xFFFFFFFFFFFFFFFF)), (
                mode, command, expected, observed, result.stdout[-4000:])

        label = label or ('success' if expected_result == 1 else f'near-miss setup {setup}')
        print(f'PASS: shipped F1PR {label}; {len(checks)} ACPICA assertions')


run_case(0, expected_result=1)
for mode, label in ((1, 'persistent omitted F10 error'), (2, 'transient paired F10 error'),
                    (3, 'late F10 error'), (4, 'transient fan-duty change')):
    run_case(mode, label=label)
run_case(0, setup=5, label='open gate with PL1/PL2 30/40')
run_case(0, setup=6, label='battery power refusal')
run_case(0, setup=7, label='selector 0x80 refusal')
run_case(0, setup=8, label='nonzero fan curve refusal')
run_case(0, setup=9, label='nonzero PL1/PL2 refusal')
run_case(0, setup=10, label='owned-session refusal')
run_case(0, setup=11, expected_result=2, label='post-write protection readback failure')
