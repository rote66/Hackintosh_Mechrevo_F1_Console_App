"""Test the transition engine and supplied resident AML with a simulated EC."""
import itertools
import hashlib
import re
import subprocess
import sys
import tempfile
from pathlib import Path

here = Path(__file__).resolve().parent
dsl = (here.parent / 'src/SSDT-F5READ.dsl').read_text()
driver = (here.parent / 'src/session/Driver.cpp').read_text()
service = (here.parent / 'src/resident/Service.inc').read_text()
coordinator = (here.parent / 'src/resident/PresetApply.hpp').read_text()
assert 'F1ConsoleCommand' in driver and 'F1ConsoleValue' in driver
assert 'F1ConsoleVersion' in service and 'F1ConsoleCapabilities' in service
assert 'value==20?f1::Mode::zen20' in service and 'value==30?f1::Mode::zen30' in service and 'value==40?f1::Mode::zen40' in service
assert 'value==0?f1::Mode::perfLow' in service and 'value==1?f1::Mode::perfMed' in service and 'f1::Mode::perfHigh' in service
assert 'F1ConsoleProfileEntry' in service and 'mode==f1::Mode::empty80?"empty80"' in service
assert 'mode==f1::Mode::emptyA0?"emptyA0"' in service
assert 'setProperty("F1ConsoleBoost",static_cast<uint64_t>(boost?1:0),32)' in service
assert 'if (mode==f1::Mode::coldStart)' in service
assert 'setProperty("F1ConsoleProfileEntry","cold-start")' in service
assert 'F1ConsoleColdStart' in service
assert 'F1ConsoleColdStart' in service and 'CBEG' in driver and 'CCTX' in driver and 'CCHK' in driver
session_source = (here.parent / 'src/session/Session.hpp').read_text()
assert 'ramHi==v.ramHi' in session_source
session_aml_source = (here.parent / 'src/session/session.asl').read_text()
assert re.search(r'Name \(RVER,\s*29\)', session_aml_source)
assert 'Method (F1PR, 0, Serialized)' in session_aml_source
assert 'ECRW (0x7C5, Zero)' in session_aml_source
assert 'ECRR (0xF10)' in session_aml_source
assert 'recoverFanProtection' in driver and 'evaluateInteger("F1PR"' in driver
assert 'F1ConsoleFanProtectionRecovery' in service
assert all(f'"{state}"' in (here.parent / 'src/resident/Resident.hpp').read_text()
           for state in ('idle','attempted','refused','readback-failed','verified'))
assert 'F1ConsoleBoost",static_cast<uint64_t>(boost?1:0)' in service
assert 'preset:0,1,2,3,4,5' in service
preset_driver = driver.split('if (!strcmp(command,"preset"))', 1)[1].split('const bool hardware', 1)[0]
assert 'applyExplicitPreset(value' in preset_driver
assert 'residentConsoleSet(preset.command,preset.value)' in preset_driver
assert 'FirmwarePowerModeWrite().set(' in preset_driver
assert driver.count('FirmwarePowerModeWrite().set(')==2
assert 'FirmwarePowerModeWrite' not in service
assert coordinator.index('applyEc(preset)') < coordinator.index('verifyEc(preset)') < coordinator.index('writeFirmware(')
assert 'ec-failed' in coordinator
assert 'F1ConsolePresetRequest' in preset_driver and '"pending"' in preset_driver
def profile(key):
    return bytes(int(s, 0) for s in re.search(r'Name \('+key+r', Buffer \(\) \{([^}]+)', dsl)[1].split(','))

office, gaming = profile('OFFC'), profile('GMNG')
console_profiles = {
    ('performance', 0): profile('GLOW'),
    ('performance', 1): profile('GMED'),
    ('performance', 2): gaming,
    ('zen_db', 20): profile('OLOW'),
    ('zen_db', 30): office,
    ('zen_db', 40): profile('OHIG'),
}
expected_hashes = {
    ('performance', 0): 'AA83CD1AA32A678698955394F4D3B8F1B5EEBCDC790578366E954A2F15DBC4AC',
    ('performance', 1): 'EFAB6C8538A58EA629170DC3385E1865C8D552B50174D83D1E25E8AE58C7E1BF',
    ('zen_db', 20): 'C360A3630AE0264B1607713316EC99413BD14C41DC62933533BB2E2FCF24267E',
    ('zen_db', 40): 'EA42D4BD5E08C34C30DABF8AE0B477E2D30064A19C5AEFF31A11B980283780A1',
}
for key, digest in expected_hashes.items():
    assert hashlib.sha256(console_profiles[key]).hexdigest().upper() == digest
assert all(len(v)==50 for v in console_profiles.values())
assert len({v for v in console_profiles.values()}) == 6
assert all(v[0] in (0, 0xA0) for v in console_profiles.values())
empty80, empty00, emptyA0 = bytes([128])+bytes(49), bytes(50), bytes([0xA0])+bytes(49)
cold_start = bytes([0x80,0x3C,0x3C])+bytes(47)
cold_start00 = bytes([0x00,0x3C,0x3C])+bytes(47)
cold_zen = bytes([0xA0,0x1e,0x28])+bytes(47)
cold_wake = bytes([0xA0,0x3c,0x3c])+bytes(47)
wake_oem = bytes.fromhex('A03C3C000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000323209AE093C')
default_oem = bytes.fromhex('8000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100003232097C0928')
zen_oem = bytes.fromhex('A01E28000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011000323209690928')
unplug_oem = bytes.fromhex('001E28363C4146494B4D4F51FFFFFFFFFFFFFF002D394042484A4C4E50FFFFFFFFFFFF00323C4664788CA0AAC8C8C8C8C8C8C8010000323209890928')
# F1OC includes the omitted F10 byte. Keep live duty/tach out of the identity.
unplug_staged = unplug_oem[:19]+unplug_oem[20:51]
assert unplug_staged==gaming[:1]+office[1:3]+gaming[3:] and unplug_oem[19]==0 and unplug_oem[51:54]==bytes([1,0,0])
report_sample = '126C010000803C3C00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000012201'
cold00_sample = '126C010000003C3C00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000012201'
cold00_mark = '1201006C3C3C3C0000000000'
a0_sample = '126C000000A0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002201'
a0_battery_sample = '126C000000A0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002200'
a0_mark = '1200A06C0000000000000000'
def image(v,gate,ram,ram_hi=0x22):
    return bytes([0x12,0x6c,gate,0,ram])+v+bytes([ram,ram_hi,gate,0x22,1])
def markers(v):
    return bytes((v[0],v[2],v[5],v[1],v[6],v[7],v[7],0,v[8],v[9],v[54],0))
assert image(cold_start,1,0,0)==bytes.fromhex(report_sample)
assert len(cold00_sample)==120 and len(bytes.fromhex(cold00_sample))==60
assert len(cold00_mark)==24 and len(bytes.fromhex(cold00_mark))==12
assert image(cold_start00,1,0,0)==bytes.fromhex(cold00_sample)
assert markers(bytes.fromhex(cold00_sample))==bytes.fromhex(cold00_mark)
assert len(a0_sample)==120 and len(bytes.fromhex(a0_sample))==60
assert len(a0_mark)==24 and len(bytes.fromhex(a0_mark))==12
assert image(emptyA0,0,0,0)==bytes.fromhex(a0_sample)
assert markers(bytes.fromhex(a0_sample))==bytes.fromhex(a0_mark)
assert bytes.fromhex(a0_battery_sample)==bytes.fromhex(a0_sample)[:-1]+b'\0'
assert markers(bytes.fromhex(a0_battery_sample))==bytes.fromhex(a0_mark)
assert (bytes.fromhex(a0_sample)[2],bytes.fromhex(a0_sample)[4],bytes.fromhex(a0_sample)[56],
        bytes.fromhex(a0_sample)[57],bytes.fromhex(a0_sample)[58],bytes.fromhex(a0_sample)[59])==(0,0,0,0,0x22,1)
args=sys.argv[1:]
probe_cbeg='--probe-cbeg' in args
if probe_cbeg:
    args.remove('--probe-cbeg')
retained_only='--retained-only' in args
if retained_only:
    args.remove('--retained-only')
fan_edge_only='--fan-edge-only' in args
if fan_edge_only:
    args.remove('--fan-edge-only')
rescue_f12='--rescue-f12' in args
if rescue_f12:
    args.remove('--rescue-f12')
engine_only=args==['--engine-only']
audit_origins=args==['--audit-origins']
if not engine_only and not audit_origins:
    if len(args) not in (2, 3):
        sys.exit('usage: test-session.py --engine-only | --audit-origins | IASL ACPIEXEC [--rescue-f12] [--fan-edge-only | --probe-cbeg | --retained-only] [SSDT-F1-PROFILE.aml]')
    iasl, acpiexec = args[:2]
    table=(Path(args[2]) if len(args)==3 else here.parent/'build/SSDT-F1-PROFILE.aml').resolve(strict=True)
    keymap = table.with_name('SSDT-F1-PWRB.aml').read_bytes()
    # The OEM touchpad chord is always mapped; Ctrl+Win+F12 is opt-in.
    assert bytes.fromhex('ffff027c00ff00410176') in keymap and b'e07c=e0ff' in keymap
    f12_macro=bytes.fromhex('ffff027b00ff00410158')
    if rescue_f12:
        assert f12_macro in keymap and b'e07b=e0fe' in keymap
        assert b'RKAE' in table.read_bytes()
    else:
        assert f12_macro not in keymap and b'e07b=e0fe' not in keymap
        assert b'RKAE' not in table.read_bytes()

def simulated_aml(d,empty,ram_hi,battery,cold=False,cold_target=None,cold_boost=False,zen_failure=False):
    cold_origin=empty if cold else cold_start
    zen=cold and empty==cold_zen
    wake=cold and empty==cold_wake
    defaults=cold and empty in (empty80,empty00,emptyA0)
    supply=0 if battery else 1
    header=' '.join(f'0x{v:02X}' for v in empty[:3])
    begin=f'F5DG.CBEG {header} {supply}'
    ready=f'F5DG.WRDY {header} {supply}'
    # Include a read/write spy behind the same OEM methods as the production DSDT.
    source=r'''DefinitionBlock ("", "DSDT", 2, "F1", "F5Sim", 1) {
Scope (\_SB) {
Device (PC00) { Name (_HID,"FIV0002") Device (LPCB) { Name (_ADR,0)
 Device (PS2K) { Name (_HID,"MSFT0001") }
 Device (EC0) { Name (_HID,"FIV0003") OperationRegion (TEST,SystemMemory,0x2000,1)
 Method (XQ79,0) {} Method (XQ7A,0) {}
 Field(TEST,ByteAcc,NoLock,Preserve){XCIN,1} } } }
Device (INOU) { Name (_HID,"FIV0004") Name (ERAM,Buffer(4096){}) Name (NWRT,Zero)
 Name (OTRC,Zero) Name (OCNT,Zero) Name (OERR,Zero) Name (OEDG,Zero)
 Name (OADR,Package(){ORDEREDREGISTERS})
 Name (DROP,Zero) Method (INJT,2) { ERAM[Arg0]=Arg1 Return(One) }
 Method (ODRP,1) { DROP=Arg0 Return(One) }
 Method (FAIL,0) { DROP=One Return(One) }
 Name (FEVT,Zero) Name (MISS,Zero)
 Method (FEDG,1) { FEVT=Arg0 Return(One) }
 Method (RSTN,0) { NWRT=Zero Return(Zero) }
 Method (ECRR,1) { If (MISS && Arg0==0x751) { MISS=Zero Return(0x100) } Return (DerefOf (ERAM[Arg0])) }
 Method (ECRW,2) { NWRT++ If (OTRC) {
  If (OCNT >= 50 || Arg0 != DerefOf(OADR[OCNT])) { OERR++ }
  OCNT++ If (OCNT == OEDG) { \_SB.PC00.LPCB.EC0.XCIN ^= One }
 } If (!DROP && !(FEVT==3 && Arg0==0x751)) { ERAM[Arg0]=Arg1 }
  If (FEVT && Arg0==0x751) { \_SB.PC00.LPCB.EC0.XCIN ^= One
    If (FEVT==One) { MISS=One } FEVT=Zero } Return(Arg1) }
}
Device (AMW0) { Name (_HID,"FIV0005") Name (BAD0,Zero) Name (BAD1,Zero)
 Name (NRKB,Zero) Name (MNUM,Zero) Name (MADR,Zero) Name (MVAL,Zero)
 Method (CARM,3) { NRKB=Zero MNUM=Arg0 MADR=Arg1 MVAL=Arg2 Return(One) }
 Method (RKBC,2) { NRKB++ If (BAD0==2) { Return(Buffer(1){}) } If (BAD0==3) { Return(Zero) }
 If (BAD0) { Return(Buffer(2){0xFE,0xFE}) }
 Local0=Buffer(2){0,0x22}
 If (Arg0==0x40 && Arg1==7) { Local0[0]=\_SB.INOU.ECRR(0x740) Local0[1]=\_SB.INOU.ECRR(0x741) }
 ElseIf (Arg0==0x51 && Arg1==7) { Local0[0]=\_SB.INOU.ECRR(0x751) Local0[1]=\_SB.INOU.ECRR(0x78E) }
 ElseIf (Arg0==0x83 && Arg1==7) { Local0[0]=\_SB.INOU.ECRR(0x783) Local0[1]=\_SB.INOU.ECRR(0x784) }
 ElseIf (Arg0==0x84 && Arg1==7) { Local0[0]=\_SB.INOU.ECRR(0x784) Local0[1]=Zero }
 ElseIf (Arg0==Zero && Arg1==0x0F) { Local0[0]=\_SB.INOU.ECRR(0xF00) Local0[1]=\_SB.INOU.ECRR(0xF01) }
 ElseIf (Arg0==0x2F && Arg1==0x0F) { Local0[0]=\_SB.INOU.ECRR(0xF2F) Local0[1]=Zero }
 ElseIf (Arg0==0xC6 && Arg1==7) { Local0[0]=\_SB.INOU.ECRR(0x7C6) Local0[1]=\_SB.INOU.ECRR(0x7C7) }
 ElseIf (Arg0==0x41 && Arg1==7) { Local0[0]=\_SB.INOU.ECRR(0x741) Local0[1]=\_SB.INOU.ECRR(0x742) }
 Else { Local0[0]=\_SB.INOU.ECRR(Arg0+(Arg1<<8)) }
 If (BAD1==1 && Arg0==0x51 && Arg1==7) { Local1=DerefOf(Local0[0]) Local0[0]=Local1|0x80 }
 If (BAD1==2 && Arg0==0x51 && Arg1==7) { Local0[1]=0x6D }
 If (MNUM && NRKB==MNUM) {
  MNUM=Zero
  If (MADR==0x1000) { \_SB.PC00.LPCB.EC0.XCIN=MVAL }
  ElseIf (MADR==0x1001) { Local0[1]=MVAL }
  Else { \_SB.INOU.INJT(MADR,MVAL) }
 }
 Return(Local0) }
 Name (FWCT,Zero) Method (WMBC,3) { FWCT++ Return(Arg2) } }
External (\_SB.F5DG.SCAS,MethodObj) External (\_SB.F5DG.GATE,MethodObj)
External (\_SB.F5DG.CTXT,MethodObj) External (\_SB.F5DG.COOL,MethodObj)
External (\_SB.F5DG.MARK,MethodObj) External (\_SB.F5DG.OWND,IntObj)
External (\_SB.F5DG.OWIT,MethodObj)
External (\_SB.F5DG.OSET,MethodObj)
Method (ORUN,4) { \_SB.INOU.OCNT=Zero \_SB.INOU.OERR=Zero \_SB.AMW0.NRKB=Zero
 \_SB.INOU.OTRC=One \_SB.INOU.OEDG=Arg3 Local0=\_SB.F5DG.OSET(Arg0,Arg1,Arg2,0x123)
 \_SB.INOU.OTRC=Zero Return(Local0) }
External (\_SB.F5DG.KEYS,MethodObj)
External (\_SB.F5DG.F1OC,MethodObj)
External (\_SB.F5DG.XFER,MethodObj)
Method (XCHK,3) { Local0=\_SB.F5DG.CTXT()
 If (Arg2) { Local0[23]=DerefOf(Local0[23]) ^ One }
 Return (\_SB.F5DG.XFER(Arg0,Arg1,Local0)) }
Method (ZOEM,0) { Return (\_SB.F5DG.F1OC()==Buffer(60){OEMBYTES}) }
Method (OWSZ,1) { \_SB.AMW0.BAD0=Arg0 \_SB.AMW0.NRKB=Zero
 Local0=\_SB.F5DG.OWIT() \_SB.AMW0.BAD0=Zero Return(SizeOf(Local0)) }
Method (KVAL,0) { Local0=\_SB.F5DG.KEYS() CreateQWordField(Local0,0,KLOW) Return(KLOW) }
Method (WVAL,0) { Local0=\_SB.F5DG.KEYS() CreateQWordField(Local0,8,KHIG) Return(KHIG) }
Method (INIT,0) { \_SB.PC00.LPCB.EC0.XCIN=One \_SB.INOU.ERAM[0x740]=0x12 \_SB.INOU.ERAM[0x78E]=0x6C
 \_SB.INOU.ERAM[0x742]=0x22 \_SB.INOU.ERAM[0x7C7]=RAMHI
 \_SB.INOU.ERAM[0x751]=STARTMODE Return(\_SB.INOU.NWRT) }
Method (TIME,0) { \_SB.AMW0.BAD0=One Local0=\_SB.F5DG.GATE(One) \_SB.AMW0.BAD0=Zero Return(Local0) }
Method (DCON,1) { \_SB.PC00.LPCB.EC0.XCIN=Arg0 Return(One) }
Method (PROT,1) { \_SB.INOU.ERAM[0x7C5]=Arg0 Return(One) }
Method (MMRK,1) { \_SB.AMW0.BAD1=Arg0 Return(One) }
Method (FOWN,1) { \_SB.F5DG.OWND=Arg0 Return(One) }
External (\_SB.F5DG.LBEG,MethodObj)
External (\_SB.F5DG.LRDY,MethodObj)
Name (LORG,Buffer(60){})
Method (LSAV,0) { LORG=\_SB.F5DG.CTXT() Return(\_SB.F5DG.LRDY(LORG)) }
Method (LGET,0) { Return(\_SB.F5DG.LBEG(LORG)) }
Method (LSAM,0) { Return(\_SB.F5DG.CTXT()==LORG) }
Method (SELR,1) { \_SB.INOU.ERAM[0x751]=Arg0 Return(One) }
External (\_SB.PC00.LPCB.PS2K.RKAF,MethodObj)
Method (TPKY,1) { \_SB.PC00.LPCB.PS2K.RKAF(Arg0) Return(One) }
''' + (r'''External (\_SB.PC00.LPCB.PS2K.RKAE,MethodObj)
Method (F12K,1) { \_SB.PC00.LPCB.PS2K.RKAE(Arg0) Return(One) }
''' if rescue_f12 else '') + r'''Method (CMPR,1) { Local0=\_SB.F5DG.CTXT()
'''
    if cold:
        init = r'\_SB.INOU.ERAM[0x751]=STARTMODE Return(\_SB.INOU.NWRT) }'
        initial={0x751:empty[0],0x741:1,0x783:empty[1],0x784:empty[2]}
        if zen:
            initial.update({0x7c5:0x10,0x75b:50,0x75c:50,0x464:9,0x465:0x69,0x46c:9,0x46b:0x28})
        elif defaults:
            initial.update({0x75b:50,0x75c:50,0x464:9,0x465:0x7c,0x46c:9,0x46b:0x28})
        else:
            initial.update({0x75b:50,0x75c:50,0x464:9,0x465:0xae,0x46c:9,0x46b:0x3c})
        cold_init=' '.join(rf'\_SB.INOU.ERAM[0x{a:X}]={v}' for a,v in initial.items())+r' Return(\_SB.INOU.NWRT) }'
        assert init in source
        source=source.replace(init,cold_init)
    ordered=[0x751]+[a for row in range(16) for a in
        ([0xf00+row,0xf11+row,0xf20+row] if row<15 else [0xf0f,0xf2f])]+[0x783,0x784]
    source=source.replace('ORDEREDREGISTERS',','.join(map(str,ordered)))
    expected_oem=empty[:1]+default_oem[1:] if defaults else wake_oem if wake else zen_oem
    source=source.replace('STARTMODE',str(empty[0])).replace('RAMHI',str(ram_hi)).replace('OEMBYTES',','.join(map(str,expected_oem)))
    console_values=list(console_profiles.values())
    cases=[image(v,g,r,ram_hi) for v,g,r in [(empty,0,0),(office,1,4),(gaming,1,4),(empty,1,0)] + [(v,1,4) for v in console_values]]
    unplug_case=cold and empty==cold_start and cold_target==gaming
    staged=unplug_staged
    if cold:
        if (battery and not defaults) or (cold_boost and cold_target is not None) or (not cold_boost and cold_target not in console_values):
            raise ValueError('invalid cold AML test parameters')
        cases[0]=image(cold_origin,1,0,0)
        cases += [image(bytes([v[0]|0x40])+v[1:],1,4,ram_hi) for v in console_values]
        cases += [image(bytes([cold_origin[0]|0x40])+cold_origin[1:],1,0,0)]
        if zen:
            cases.append(cases[0][:3]+b'\x10'+cases[0][4:])
        if unplug_case:
            staged_case=len(cases)
            cases.extend([image(staged,1,0,0), image(gaming,1,4,ram_hi)[:-1]+b'\0'])
    if battery:
        source=source.replace('XCIN=One','XCIN=Zero')
        cases=[v[:-1]+b'\0' for v in cases]
    for i,v in enumerate(cases):
        source+=f'If (Arg0=={i}) {{ Local1=Buffer(60){{'+','.join(map(str,v))+'} '
        full=markers(v)
        witness=full[2:8]+full[10:12]
        source+='Local3=Buffer(12){'+','.join(map(str,full))+'} Local4=Buffer(8){'+','.join(map(str,witness))+'} '
        source+='If (Local0==Local1 && \\_SB.F5DG.MARK()==Local3 && \\_SB.F5DG.OWIT()==Local4) { Return(One) } }\n'
    source+='Return(Zero) } } }'
    path=d/'mock.dsl'; path.write_text(source)
    subprocess.run([iasl,str(path)],cwd=d,check=True,stdout=subprocess.DEVNULL)
    if probe_cbeg:
        # Same mock and empty origin for A/B tests against a prior shipped table.
        commands=r'osi install Darwin;execute \_SB.INIT;execute \_SB.F5DG.RVER;execute \_SB.F5DG.CBEG 0x80 60 60 1;execute \_SB.AMW0.NRKB;execute \_SB.INOU.NWRT'
        p=subprocess.run([acpiexec,'-b',commands,str(path.with_suffix('.aml')),str(table),str(table.with_name('SSDT-F1-PWRB.aml'))],
                         cwd=d,text=True,capture_output=True,check=True,timeout=15)
        values=[int(x,16) for x in re.findall(r'\[Integer\]\s*=\s*([a-f0-9]+)',p.stdout,re.I)]
        assert len(values)==5 and values[0]==values[4]==0 and values[2]==1, (values,p.stdout[-1500:])
        print(f'RVER {values[1]}: first CBEG succeeded, {values[3]} RKBC calls, {values[4]} EC writes')
        return
    steps=[]
    def check(cmd,expect=1):
        steps.append((r'execute \_SB.'+cmd,expect))
    def cas(i,a,b,expected=1):
        check(f'F5DG.SCAS 0x{i:X} 0x{a:X} 0x{b:X}',expected)
    def fan(raw,ok=1):
        check(f'F5DG.FANB 0x{raw:X}',ok)
    def oset(target,power,selector,edge=0,count=50,success=1):
        check(f'ORUN {target} {power} {selector} {edge}',success)
        check('INOU.OCNT',count);check('INOU.OERR',0);check('AMW0.NRKB',0)
        check('F5DG.OPRG',0x12300+count)
    check('INIT',0);check('F5DG.RVER',29);check('CMPR '+('17' if zen else '0'));check('TIME',0);check('INOU.NWRT',0)
    check('OWSZ 0',8);check('AMW0.NRKB',4)
    for bad in (2,3):
        check(f'OWSZ {bad}',1);check('AMW0.NRKB',1)
    check('INOU.NWRT',0)
    if cold:
        check(f'DCON {1-supply}');check(begin,0)
        check(f'DCON {supply}');check('F5DG.GATE 1',0);check('F5DG.GATE 2',0)
        check('PROT 0x10');check(begin,0);check('PROT 0')
        if defaults and cold_boost and empty==empty80:
            check('ZOEM');check(ready);check('F5DG.ZREC',0)
            check('MMRK 2');check(begin,0);check('MMRK 0')
            for addr,wrong,right in ((0x741,0x21,1),(0x7c6,4,0),(0x7c7,0x22,0),(0xf10,1,0),
                                     (0xf1c,1,0),(0x75c,201,50),(0x75b,0,50),(0x751,0xc0,0x80)):
                check(f'INOU.INJT {addr} {wrong}');check(begin,0);check(f'INOU.INJT {addr} {right}')
            for sel,pl1,pl2 in ((0,0,60),(0xa0,30,0),(0x80,0,60),(0x80,30,0),(0x80,20,60)):
                check(f'SELR {sel}');check(f'INOU.INJT 0x783 {pl1}');check(f'INOU.INJT 0x784 {pl2}')
                check(f'F5DG.WRDY {sel} {pl1} {pl2} {supply}')
                check(f'F5DG.CBEG {sel} {pl1} {pl2} {supply}',0)
            check('INOU.INJT 0x783 0');check('INOU.INJT 0x784 0')
            check('F5DG.COWN',0);check('F5DG.PSRC',255);check('INOU.NWRT',0)
        if wake:
            check('ZOEM');check(ready);check('F5DG.ZRDY',0);check('F5DG.ZREC',0)
            check('F5DG.CBEG 0xA0 0x1E 0x28 1',0)
            check('DCON 0');check(ready,0);check('DCON 1')
            check('MMRK 2');check(begin,0);check('MMRK 0')
            check('FOWN 1');check(ready,0);check('FOWN 0')
            for a,b,v in ((0x741,0x21,1),(0x7c5,0x10,0),(0x7c6,4,0),(0xf10,1,0),(0x783,30,60),
                          (0x784,40,60),(0x75b,0,50),(0x75c,201,50)):
                check(f'INOU.INJT {a} {b}');check(ready,0);check(begin,0);check(f'INOU.INJT {a} {v}')
            # An unpaired but structurally blank origin can be identified, never leased.
            check('INOU.INJT 0x783 20');check('F5DG.WRDY 0xA0 20 60 1');check('F5DG.CBEG 0xA0 20 60 1',0)
            check('INOU.INJT 0x783 60')
            check('INOU.INJT 0x465 180');check('INOU.INJT 0x75C 68');check(ready)
            check('INOU.INJT 0x465 0xAE');check('INOU.INJT 0x75C 50')
            check('F5DG.PRST',0);check('INOU.NWRT',0)
        if zen:
            check('F5DG.ZRDY',0);check(ready);check(begin);check('F5DG.CEND');check('INOU.NWRT',0)
            check('F5DG.CBEG 0xA0 0x3C 0x3C 1',0);check('PROT 0x10')
            check('ZOEM');check('F5DG.ZRDY')
            check('DCON 0');check('F5DG.ZREC',0);check('DCON 1')
            check('MMRK 2');check('F5DG.ZREC',0);check('MMRK 0')
            check('FOWN 1');check('F5DG.ZREC',0);check('FOWN 0')
            for addr,wrong,right in ((0x741,0x21,1),(0x7c5,0x90,0x10),(0x7c6,4,0),
                (0xf10,1,0),(0xf12,1,0),(0x783,20,30),(0x783,40,30),(0x784,60,40),
                (0x75b,0,50),(0x75c,201,50)):
                check(f'INOU.INJT {addr} {wrong}');check('F5DG.ZREC',0);check(f'INOU.INJT {addr} {right}')
            for hi,lo,orig in ((0x464,0x465,0x69),(0x46c,0x46b,0x28)):
                for invalid in (0,255):
                    check(f'INOU.INJT {hi} {invalid}');check(f'INOU.INJT {lo} {invalid}');check('F5DG.ZREC',0)
                check(f'INOU.INJT {hi} 9');check(f'INOU.INJT {lo} {orig}')
            check('INOU.NWRT',0);check('ZOEM')
            if zen_failure: check('INOU.FAIL')
            check('F5DG.ZREC',2 if zen_failure else 1);check('F5DG.ZREC',0);check('INOU.NWRT',1)
            check('INOU.ECRR 0x741',1);check('F5DG.ZRDY',0 if zen_failure else 1)
            if zen_failure:
                check(begin,0);check('F5DG.PRST',4);check('ZOEM')
        if cold_origin[0]==0:
            check('SELR 0x80')
            check(begin,0)
            check('SELR 0')
            check('MMRK 1');check(begin,0);check('MMRK 0')
            check('FOWN 1');check(begin,0);check('FOWN 0')
        check('INOU.NWRT',int(zen))
    else:
        check('DCON 0');check('F5DG.GATE 1',0);check('DCON 1');check('F5DG.GATE 2',0)
        check(f'DCON {supply}')
        cas(4,0,office[4],0);check('F5DG.GATE '+('2' if battery else '1'));check('CMPR 3')
        if empty==emptyA0:
            check('MMRK 2');fan(empty[0],0);check('MMRK 0');check('INOU.NWRT',1)
            check(f'DCON {1-supply}');fan(empty[0],0);check(f'DCON {supply}');check('INOU.NWRT',1)
        fan(empty[0]^0x40,0); check('INOU.NWRT',1); fan(empty[0]);check('INOU.NWRT',2);check('INOU.ECRR 0x751',empty[0]^0x40)
        check(f'DCON {1-supply}');fan(empty[0]^0x40,0); check(f'DCON {supply}')
        fan(empty[0]^0x40);check('INOU.NWRT',3);check('CMPR 3')
        cas(50,0,4,0);cas(50,0,0x84,0);cas(0x741,0,1,0);cas(1,0,60,0);cas(5,0,0xee,0)
        check('PROT 0x10');cas(4,0,office[4],0);fan(empty[0],0);check('PROT 0')
    def stage(src,dst):
        for i in itertools.chain(range(3,50),[0]):
            if src[i]!=dst[i]: cas(i,src[i],dst[i])
    def move(src,dst,src_ram=None):
        # Mirror Session::move: lower PL first, disable RAM, stage cooling,
        # then raise PL after the full curve is active.
        boosted=src[0] & 0x40
        target=bytes([dst[0] | boosted])+dst[1:]
        is_empty=dst in (empty80,empty00,emptyA0)
        current=list(src)+[0 if src in (empty80,empty00,emptyA0,cold_origin) else 4]
        if src_ram is not None: current[50]=src_ram
        def change(i,value):
            if current[i]!=value:
                cas(i,current[i],value)
                current[i]=value
        ceiling=office if is_empty else target
        for i in (1,2):
            if ceiling[i]<current[i]: change(i,ceiling[i])
        change(50,0)
        if is_empty:
            change(0,target[0]); change(1,0); change(2,0)
        for i in range(3,50):
            change(i,target[i])
        change(0,target[0])
        change(50,0 if is_empty else 4)
        for i in (2,1):
            change(i,target[i])
        assert bytes(current[:50])==target
    def restore_cold(src,dst):
        if dst in (empty80,empty00,emptyA0):
            move(src,dst)
            return
        anchor=next(p for p in console_values if p[1:3]==dst[1:3])
        if src!=anchor:
            move(src,anchor)
        current=list(anchor)+[4]
        def change(i,value):
            if current[i]!=value:
                cas(i,current[i],value)
                current[i]=value
        change(50,0)
        for i in (1,2):
            if dst[i]<current[i]: change(i,dst[i])
        change(0,dst[0])
        for i in range(3,50):
            change(i,dst[i])
        for i in (2,1):
            if dst[i]>current[i]: change(i,dst[i])
        assert bytes(current[:50])==dst and current[50]==0
    if zen_failure:
        linuxSteps=[]
    elif cold:
        check('CMPR 0')
        if wake and cold_target==office:
            # Break only the second MARK, then change live state in the closing
            # PAIR reads after both full samples pass. No partial lease or writes.
            for call,addr,value,restore in (
                (12,0x1001,0x6d,None),(17,0x1001,0,None),(18,0x1001,0x22,None),
                (18,0x1000,0,'DCON 1'),(18,0xf12,1,'INOU.INJT 0xf12 0'),
                (18,0xf10,1,'INOU.INJT 0xf10 0'),(18,0x7c5,16,'PROT 0'),
                (18,0x741,0x21,'INOU.INJT 0x741 1'),(18,0x7c6,4,'INOU.INJT 0x7c6 0'),
                (18,0x751,0,'SELR 0xa0'),(18,0x784,40,'INOU.INJT 0x784 60')):
                check(f'AMW0.CARM {call} {addr} {value}');check(begin,0)
                check('AMW0.MNUM',0);check('F5DG.COWN',0);check('F5DG.PSRC',255)
                check('F5DG.CSEL',128);check('INOU.NWRT',0)
                if restore: check(restore)
        check('AMW0.CARM 0 0 0')
        check(begin)
        check('AMW0.NRKB',18)
        check('F5DG.CCHK')
        check('INOU.NWRT',int(zen))
        if unplug_case:
            move(cold_origin,office);check('CMPR 1')
            cas(50,4,0);stage(office,gaming);check(f'CMPR {staged_case}')
            check('INOU.RSTN',0);check('DCON 0');check('F5DG.CCHK',0)
            cas(50,0,4,0);fan(0,0);check('F5DG.CEND',0);check('INOU.NWRT',0)
            check('XCHK 1 0 0',0);check('XCHK 1 1 1',0)
            check('INOU.INJT 0xF10 1');check('XCHK 1 1 0',0);check('INOU.INJT 0xF10 0')
            check('MMRK 2');check('XCHK 1 1 0',0);check('MMRK 0')
            check('F5DG.PSRC',1);check('XCHK 1 1 0');check('F5DG.PSRC',0)
            check('F5DG.CCHK');check('INOU.NWRT',0)
            move(staged,gaming,src_ram=0);check(f'CMPR {staged_case+1}')
            check('DCON 1');check('XCHK 0 1 0');check('CMPR 2')
            restore_cold(gaming,cold_origin);check('CMPR 0')
        if zen or wake:
            check('INOU.INJT 0xF10 1');check('F5DG.CCHK',0)
            fan(0xA0,0);cas(3,0,office[3],0);check('INOU.NWRT',int(zen))
            check('INOU.INJT 0xF10 0');check('F5DG.CCHK')
        if cold_boost:
            if zen:
                # Lose the immediate EC echo on enable; lose the final proof on
                # disable. Both operations reached hardware exactly once.
                check('INOU.RSTN',0);check('INOU.FEDG 1');fan(0xA0,0)
                check('INOU.ECRR 0x751',0xe0);check('F5DG.BOWN',0);check('F5DG.BTRY',0xe0)
                check('XCHK 1 1 0',0);check('XCHK 1 65 1',0)
                check('INOU.INJT 0xf10 1');check('XCHK 1 65 0',0);check('INOU.INJT 0xf10 0')
                check('F5DG.BTRY',0xe0);check('XCHK 1 65 0');check('F5DG.BOWN',0x40)
                check('F5DG.BTRY',0x100);check('F5DG.CCHK');check('INOU.NWRT',1)
                check('INOU.FEDG 2');fan(0xe0,0);check('F5DG.BTRY',0xa0)
                check('XCHK 0 1 0');check('CMPR 0');check('F5DG.BTRY',0x100);check('INOU.NWRT',2)
                # A matching live bit with NO journal is not ours.
                check('SELR 0xe0');check('XCHK 1 65 0',0);check('SELR 0xa0')
                # Hardware rejected the write. Only the old selector is proven;
                # authorize a retry without attributing the rejected On to EC.
                check('INOU.FEDG 3');fan(0xa0,0);check('F5DG.BTRY',0xe0)
                check('XCHK 1 65 0',0);check('XCHK 1 1 0');check('F5DG.BOWN',0)
                fan(0xa0);check('F5DG.BOWN',0x40);check('INOU.NWRT',4)
                fan(0xe0);check('DCON 1');check('XCHK 0 1 0');check('CMPR 0')
            fan(cold_origin[0])
            check('CMPR 16')
            check('F5DG.CCHK')
            fan(cold_origin[0]^0x40)
            check('CMPR 0')
            check('F5DG.CCHK')
            check('INOU.ECRR 0x741',1)
            check('F5DG.CEND')
            check('F5DG.CCHK',0)
        else:
            target_index=console_values.index(cold_target)
            move(cold_origin,cold_target)
            check(f'CMPR {4+target_index}')
            check('F5DG.CCHK')
            check('INOU.ECRR 0x741',1)
            fan(cold_target[0])
            oset(target_index,supply,0x100 | cold_target[0] | 0x40)
            check(f'CMPR {10+target_index}')
            check('F5DG.CCHK')
            fan(cold_target[0]^0x40)
            check(f'CMPR {4+target_index}')
            check('F5DG.CCHK')
            check('INOU.ECRR 0x741',1)
            restore_cold(cold_target,cold_origin)
            check('CMPR 0')
            check('F5DG.CCHK')
            check('F5DG.CEND')
            check('F5DG.CCHK',0)
        if defaults:
            check('ZOEM');check('CMPR 0');check('F5DG.OWND',0);check('F5DG.COWN',0)
            check('F5DG.PSRC',255);check('F5DG.PRST',0);check(ready)
        if zen and cold_boost:
            # Replay the wake report after a released lease, not as a preset.
            check('DCON 0');check('INOU.RSTN',0)
            for addr in (0x75b,0x75c,0x464,0x465,0x46c): check(f'INOU.INJT {addr} 0')
            check('INOU.INJT 0x46b 40')
            dc_ready='F5DG.WRDY '+header+' 0'
            dc_begin='F5DG.CBEG '+header+' 0'
            check(ready,0);check(begin,0);check(dc_ready)
            check('F5DG.ZRDY',0);check('F5DG.ZREC',0)
            for addr,value in ((0x741,0x21),(0xf10,1),(0x7c5,0x10),(0x7c6,4),(0x75b,50)):
                check(f'INOU.INJT {addr} {value}');check(dc_begin,0);check(f'INOU.INJT {addr} {int(addr==0x741)}')
            check('INOU.INJT 0x464 255');check('INOU.INJT 0x465 255');check(dc_ready,0)
            check('INOU.INJT 0x464 0');check('INOU.INJT 0x465 0')
            check(dc_begin);check('F5DG.PSRC',0);check('INOU.NWRT',0)
            # App changes preset on battery with boost on. Plug in mid-table.
            move(cold_origin,office);fan(office[0]);cas(50,4,0)
            partial=bytearray(office);partial[0]|=0x40
            i=next(i for i in range(3,50) if office[i]!=gaming[i])
            cas(i,partial[i],gaming[i]);partial[i]=gaming[i]
            check('DCON 1');check('F5DG.CCHK',0);check('XCHK 0 65 0')
            move(bytes(partial),gaming,src_ram=0);fan(gaming[0]^0x40)
            # Sleep restores the original Zen blank. Unplug after clearing the
            # first byte, then restore via the known curve on the new supply.
            move(gaming,office);cas(50,4,0);cas(3,office[3],0)
            partial=bytearray(office);partial[3]=0
            check('DCON 0');check('F5DG.CCHK',0);check('XCHK 1 1 0')
            move(bytes(partial),office,src_ram=0);restore_cold(office,cold_origin)
            check('F5DG.CEND');check('F5DG.OWND',0);check('F5DG.COWN',0);check('F5DG.PSRC',255)
            check('F5DG.BOWN',0);check('F5DG.BTRY',256);check(dc_ready);check('F5DG.PRST',5)
        linuxSteps=[]
    else:
        check(f'DCON {1-supply}');check(f'XCHK {supply} 1 0',0)
        check(f'XCHK {supply} 0 1',0);check(f'XCHK {supply} 0 0');check('INOU.NWRT',3)
        check(f'DCON {supply}');check(f'XCHK {1-supply} 0 0')
        stage(empty,office);check('F5DG.COOL',2);cas(50,0,4)
        cas(1,0,60,0);cas(2,0,40);cas(1,0,30);check('CMPR 1');cas(0,0xa0,0,0)
        fan(0xa0);check('INOU.ECRR 0x751',0xe0);cas(50,4,0)
        boostedOffice=bytes([0xe0])+office[1:];boostedGaming=bytes([0x40])+gaming[1:]
        cas(0,0xe0,0,0);stage(boostedOffice,boostedGaming);check('F5DG.COOL')
        cas(50,0,4);cas(2,40,60);cas(1,30,60);fan(0x40);check('CMPR 2')
        cas(1,60,30);cas(2,60,40);cas(50,4,0);stage(gaming,office);cas(50,0,4);check('CMPR 1')
        cas(50,4,0);stage(office,empty);cas(1,30,0);cas(2,40,0);check('CMPR 3')
        check(f'DCON {1-supply}');cas(3,0,office[3],0);check('F5DG.GATE 0');check(f'DCON {supply}');check('CMPR 0')
        # Exercise every console curve in both directions on AC and battery, with
        # the verified boost bit toggled while each full image is active.
        check('F5DG.GATE '+('2' if battery else '1'))
        for index,target in enumerate(console_values,4):
            move(empty,target);check(f'CMPR {index}')
            fan(target[0]);fan(target[0]^0x40)
            oset(6,supply,target[0],count=0,success=0)
            oset(index-4,1-supply,target[0],count=0,success=0)
            oset(index-4,supply,target[0]|0x100,count=0,success=0)
            oset(index-4,supply,target[0],edge=25,count=25,success=0)
            check(f'DCON {supply}')
            other=(index-4+1)%6
            if index==4:
                for addr,bad,normal in ((0x741,0x21,1),(0x7c5,16,0),(0x7c6,0,4),(0xf10,1,0)):
                    check(f'INOU.INJT {addr} {bad}');oset(other,supply,target[0],count=0,success=0)
                    check(f'INOU.INJT {addr} {normal}')
                # ECRW has no success result on this board: dispatched is not read back.
                check('INOU.ODRP 1');oset(other,supply,target[0]);check('INOU.ODRP 0');check(f'CMPR {index}')
            oset(other,supply,target[0]); check(f'CMPR {4+other}')
            oset(index-4,supply,console_values[other][0]); check(f'CMPR {index}')
            move(target,empty);check('CMPR 3')
        check('F5DG.GATE 0')
        check('AMW0.F5BC 0 3 9',9);check('AMW0.F5BC 0 3 0xB0',176);check('F5DG.BCNT',1)
        check('AMW0.F5BC 0 3 0xA4',0);check('AMW0.FWCT',2);check('KVAL',0x100000001)
        check('WVAL',(0xa4<<32)+3)
        check('AMW0.F5BC 0 3 0xA7',0xa7);check('AMW0.F5BC 1 3 0xA4',0xa4);check('KVAL',0x100000001)
        check('AMW0.FWCT',4)
        check('WVAL',(0xa7<<32)+4)
        check('TPKY 0'); check('F5DG.TPKT',0); check('TPKY 1'); check('F5DG.TPKT',4)
        check('AMW0.F5BC 0 3 5',5); check('F5DG.TPKT',10); check('AMW0.F5BC 0 3 4',4); check('F5DG.TPKT',13)
        if rescue_f12:
            check('F12K 1'); check('F5DG.TPKT',17)
            check('F12K 0'); check('F5DG.TPKT',17)
        linuxSteps=[(r'execute \_SB.AMW0.F5BC 0 3 0xA4',0xa4),(r'execute \_SB.AMW0.FWCT',7),(r'execute \_SB.KVAL',0x100000001),(r'execute \_SB.WVAL',(4<<32)+6),(r'execute \_SB.TPKY 1',1),(r'execute \_SB.F5DG.TPKT',17 if rescue_f12 else 13)]
        if empty==emptyA0:
            check('F5DG.GATE '+('2' if battery else '1'))
            check('INOU.ECRW 0x7C7 0x22',0x22)
            fan(emptyA0[0],0)
            check('INOU.ECRR 0x7C7',0x22)
            check('INOU.ECRW 0x7C7 0',0)
            check('F5DG.GATE 0')
    if not cold and empty==empty00:
        # Drive the shipping LRDY/LBEG/CEND, not just the C++ port mock.
        def inject(addr,value):
            check(f'INOU.INJT {addr} {value}')
        def load(v,gate,ram,hi):
            for i,b in enumerate(v):
                inject((0x751,0x783,0x784)[i] if i<3 else 0xf00+i-3+(i>=19),b)
            inject(0x741,gate);inject(0x7c6,ram);inject(0x7c7,hi)
            check('INOU.RSTN',0)
        def lease(gate):
            check('LSAV');check('INOU.NWRT',0);check('LGET');check('INOU.NWRT',1-gate)
            check('F5DG.COWN');check('F5DG.OWND',0);check('F5DG.CGAT',gate)
            check('LGET',0);check('F5DG.CCHK')
        def release(gate):
            check('F5DG.CEND');check('LSAM');check('F5DG.COWN',0)
            check('INOU.ECRR 0x741',gate);check('F5DG.PSRC',255)
        # Default limits on a nonempty OEM curve must be restored as zero,
        # not by applying the full preset with its original nonzero limits.
        zero_game=gaming[:1]+bytes(2)+gaming[3:]
        load(zero_game,0,4,0)
        check('LSAV')
        for a,wrong,right in ((0xf10,1,0),(0x741,1,0),(0x7c5,16,0),(0x7c6,0,4),(0x7c7,34,0),
                              (0x751,64,0),(0xf00,1,54),(0x783,60,0),(0x75b,201,0)):
            inject(a,wrong);check('LGET',0);inject(a,right)
        check('MMRK 2');check('LGET',0);check('MMRK 0')
        check(f'DCON {1-supply}');check('LGET',0);check(f'DCON {supply}')
        check('FOWN 1');check('LGET',0);check('FOWN 0')
        check('INOU.ODRP 1');check('LGET',0);check('INOU.ODRP 0')
        check('INOU.ECRR 0x741',0);check('F5DG.COWN',0);check('F5DG.OWND',0)
        for bad in (gaming[:1]+bytes([0,60])+gaming[3:], gaming[:1]+office[1:3]+gaming[3:],
                    gaming[:-1]+b'\x01',bytes([0x40])+gaming[1:]):
            load(bad,1,4,0);check('LSAV',0);check('LGET',0);check('INOU.NWRT',0)
        for gate in (0,1):
            for i,profile_ref in enumerate(console_values):
                for zero in ((True,False) if gate else (True,)):
                    v=profile_ref[:1]+bytes(2)+profile_ref[3:] if zero else profile_ref
                    load(v,gate,4,0x22 if i%2 else 0);lease(gate)
                    fan(v[0]);check('F5DG.CEND',0);fan(v[0]^0x40)
                    target=office if not v[0] else gaming
                    move(v,target);check('F5DG.CEND',0)
                    if zero:
                        for k in (1,2):
                            if target[k]>profile_ref[k]: cas(k,target[k],profile_ref[k])
                        cas(50,4,0);stage(target,v);cas(50,0,4)
                        for k in (1,2): cas(k,min(target[k],profile_ref[k]),0)
                    else: move(target,v)
                    release(gate)
        for sel,ref in itertools.product((0,128,160),console_values):
            v=bytes([sel])+ref[1:3]+bytes(47)
            load(v,0,0,0);lease(0)
            if ref==office:
                fan(sel);fan(sel^64);move(v,gaming,src_ram=0)
                check('F5DG.CEND',0);restore_cold(gaming,v)
            release(0)
    # Input to the interactive ACPICA debugger avoids its -b line length limit.
    p=subprocess.run([acpiexec,str(path.with_suffix('.aml')),str(table),str(table.with_name('SSDT-F1-PWRB.aml'))],
                     cwd=d,text=True,input='\n'.join(['osi install Darwin',*[c for c,_ in steps],'osi remove Darwin',*[c for c,_ in linuxSteps],'quit','']),
                     capture_output=True,check=True,timeout=90)
    steps+=linuxSteps
    result=[int(x,16) for x in re.findall(r'\[Integer\]\s*=\s*([a-f0-9]+)',p.stdout,re.I)]
    assert len(result)==len(steps),(len(result),len(steps),p.stdout[-4500:])
    for (cmd,wanted),actual in zip(steps,result):
        # AML logical True may be the all-ones integer.
        assert actual==wanted or (wanted==1 and actual in (0xffffffff,0xffffffffffffffff)),(cmd,wanted,actual)
    if cold:
        label='direct boost' if cold_boost else f'target={cold_target[0]:02x}/{cold_target[1]:02x}/{cold_target[2]:02x}'
        print(f'PASS: {table.name} cold {empty[:3].hex()} supply={supply} {"write failure" if zen_failure else label}, {len(steps)} AML assertions')
    else:
        print(f'PASS: {table.name} supply={supply}, {len(steps)} AML assertions including supply edge and foreign write refusals')

with tempfile.TemporaryDirectory() as tmp:
    d=Path(tmp)
    if probe_cbeg:
        simulated_aml(d,cold_start,0,False,cold=True,cold_target=office)
        sys.exit(0)
    if retained_only:
        for battery in (True,False):
            simulated_aml(d,empty00,0,battery)
        sys.exit(0)
    exe=d/'engine'
    subprocess.run(['c++','-std=c++14','-O2','-Wall','-Wextra','-Werror',str(here/'test-session.cpp'),'-o',str(exe)],check=True)
    if audit_origins:
        subprocess.run([str(exe),'--audit-origins',*(v.hex() for v in console_profiles.values())],check=True)
        sys.exit(0)
    subprocess.run([str(exe),office.hex(),gaming.hex(),report_sample,a0_sample,a0_mark,cold00_sample,cold00_mark,a0_battery_sample],check=True)
    sync_exe=d/'hotkey-sync'
    subprocess.run(['c++','-std=c++14','-O2','-Wall','-Wextra','-Werror',str(here/'test-hotkey-sync.cpp'),'-o',str(sync_exe)],check=True)
    subprocess.run([str(sync_exe)],check=True)
    if engine_only:
        sys.exit(0)
    if fan_edge_only:
        simulated_aml(d,cold_zen,0,False,cold=True,cold_boost=True)
        sys.exit(0)
    for battery in (True,False):
        for origin in (empty00,empty80,emptyA0):
            simulated_aml(d,origin,0,battery,cold=True,cold_boost=True)
            if origin!=empty80:
                simulated_aml(d,origin,0,battery,cold=True,cold_target=office if origin==empty00 else gaming)
        for target in console_profiles.values():
            simulated_aml(d,empty80,0,battery,cold=True,cold_target=target)
        simulated_aml(d,empty80,0x22,battery)
        simulated_aml(d,empty00,0,battery)
        simulated_aml(d,emptyA0,0,battery)
    for origin in (cold_wake,cold_start,cold_start00,cold_zen):
        for target in console_profiles.values():
            simulated_aml(d,origin,0,False,cold=True,cold_target=target)
        simulated_aml(d,origin,0,False,cold=True,cold_boost=True)
    simulated_aml(d,cold_zen,0,False,cold=True,cold_boost=True,zen_failure=True)
    for selector,ref in itertools.product((0,0x80,0xa0),console_profiles.values()):
        origin=bytes([selector])+ref[1:3]+bytes(47)
        if origin not in (cold_wake,cold_start,cold_start00,cold_zen):
            simulated_aml(d,origin,0,False,cold=True,cold_target=office if ref!=office else gaming)
