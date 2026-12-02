#ifdef F1_DUAL
Name (RVER, 19)
Name (TPKT, Zero)
Name (TTIM, Zero)
Method (TKEY, 1, Serialized) {
    // Absolute OEM WMI state takes precedence over a second PS/2 toggle edge.
    Local0 = Timer
    If (Arg0 == Zero && TTIM && Local0 >= TTIM && Local0 - TTIM < 3000000) { Return () }
    TTIM = Local0
    TPKT = (((TPKT + 4) & 0xFFFFFFFC) | Arg0)
    Notify (\_SB.F5DG, 0x80)
}
Name (PSRC, 0xFF)
Name (FCNT, Zero)
Name (WCNT, Zero)
Name (WKEY, 0xFFFF)
Name (BOWN, Zero)
Name (COWN, Zero)
Name (PRST, Zero)
Name (CSEL, 0x80)
Name (CIMG, Buffer (50) { 0x80, 0x3C, 0x3C })
Name (C80I, Buffer (50) { 0x80, 0x3C, 0x3C })
Name (C00I, Buffer (50) { 0x00, 0x3C, 0x3C })
Name (CZNI, Buffer (50) { 0xA0, 0x1E, 0x28 })
#else
Name (RVER, 8)
#endif
Name (BCNT, Zero)
#ifdef F1_DUAL
Method (KEYS, 0, Serialized)
{
    Local0 = Buffer (16) {}
    CreateDWordField (Local0, 0, PFCT)
    CreateDWordField (Local0, 4, FNCT)
    CreateDWordField (Local0, 8, WMCT)
    CreateDWordField (Local0, 12, WMKY)
    PFCT = BCNT
    FNCT = FCNT
    WMCT = WCNT
    WMKY = WKEY
    Return (Local0)
}
#endif
Name (OWND, Zero)
Name (BLNK, Buffer (50) { 0x80 })
Name (BLNA, Buffer (50) { 0xA0 })
Name (CTAD, Package () {0x740,0x78E,0x741,0x7C5,0x7C6})
Name (MKAD, Package () {0x740,0x751,0x783,0x784,0xF00,0xF2F})
// Keep both reply bytes for diagnostics. The board is a nonzero control
// even when every profile byte happens to be zero.
Method (MARK, 0, Serialized)
{
    Local0 = Buffer (12) {}
    For (Local1 = Zero, Local1 < 6, Local1++) {
        Local2 = DerefOf (MKAD [Local1])
        Local3 = \_SB.AMW0.RKBC (Local2 & 255, Local2 >> 8)
        If (ObjectType (Local3) != 3) { Return (Buffer (1) {}) }
        If (SizeOf (Local3) < 2) { Return (Buffer (1) {}) }
        Local0 [Local1*2] = DerefOf (Local3 [0])
        Local0 [Local1*2 + 1] = DerefOf (Local3 [1])
    }
    Return (Local0)
}
Method (PAIR, 1, Serialized)
{
    If (Arg0 == Zero) { Local0 = 0xC6 } Else { Local0 = 0x41 }
    Local1 = \_SB.AMW0.RKBC (Local0, 7)
    If (ObjectType (Local1) != 3) { Return (0xFEFE) }
    If (SizeOf (Local1) < 2) { Return (0xFEFE) }
    Return (DerefOf (Local1 [0]) | (DerefOf (Local1 [1]) << 8))
}
Method (CTXT, 0, Serialized)
{
    Local0 = Buffer (60) {}
    For (Local1 = Zero, Local1 < 5, Local1++) {
        Local2 = \_SB.INOU.ECRR (DerefOf (CTAD [Local1]))
        If (Local2 > 255) { Return (Buffer (1) {}) }
        Local0 [Local1] = Local2
    }
    Local3 = SNAP ()
    If (SizeOf (Local3) != 50) { Return (Buffer (1) {}) }
    For (Local1 = Zero, Local1 < 50, Local1++) { Local0 [Local1+5] = DerefOf (Local3 [Local1]) }
    For (Local1 = Zero, Local1 < 2, Local1++) {
        Local2 = PAIR (Local1)
        Local0 [55 + Local1*2] = Local2 & 255
        Local0 [56 + Local1*2] = (Local2 >> 8) & 255
    }
    Local0 [59] = \_SB.PC00.LPCB.EC0.XCIN
    Return (Local0)
}
Method (CPOK, 0, Serialized)
{
    Return (SAFE () && (\_SB.INOU.ECRR (0x740) == 0x12) &&
        (\_SB.INOU.ECRR (0x78E) == 0x6C) && (\_SB.INOU.ECRR (0x7C5) == Zero))
}
#ifdef F1_DUAL
// Prove the open Office origin separately from the closed-gate F1PR path.
// The F1OC prefix includes F10 (absent from CTXT). Duty and tach are live,
// not part of the signature; a missing/zero channel is not enough evidence.
Method (ZCHK, 1, Serialized)
{
    If (OWND || COWN || BOWN || PSRC != 0xFF || \_SB.PC00.LPCB.EC0.XCIN != One ||
        (Arg0 != Zero && Arg0 != 0x10)) { Return (Zero) }
    Local0 = Buffer (60) { 0x12,0x6C,1,0,0,0xA0,0x1E,0x28 }
    Local0 [3] = Arg0
    Local0 [57] = One
    Local0 [58] = 0x22
    Local0 [59] = One
    Local1 = Buffer (12) { 0x12,1,0xA0,0x6C,0x1E,0x28,0x28 }
    If (CTXT () != Local0 || MARK () != Local1) { Return (Zero) }
    Local2 = F1OC ()
    If (SizeOf (Local2) != 60 || DerefOf (Local2 [0]) != 0xA0 ||
        DerefOf (Local2 [1]) != 0x1E || DerefOf (Local2 [2]) != 0x28 ||
        DerefOf (Local2 [51]) != One || DerefOf (Local2 [52]) != Arg0 ||
        DerefOf (Local2 [53]) != Zero) { Return (Zero) }
    For (Local3 = 3, Local3 < 51, Local3++) {
        If (DerefOf (Local2 [Local3]) != Zero) { Return (Zero) }
    }
    For (Local3 = 54, Local3 < 56, Local3++) {
        Local4 = DerefOf (Local2 [Local3])
        If (!Local4 || Local4 > 200) { Return (Zero) }
    }
    For (Local3 = 56, Local3 < 60, Local3 += 2) {
        Local4 = (DerefOf (Local2 [Local3]) << 8) | DerefOf (Local2 [Local3 + One])
        If (!Local4 || Local4 == 0xFFFF) { Return (Zero) }
    }
    Return (!OWND && !COWN && !BOWN && PSRC == 0xFF && \_SB.PC00.LPCB.EC0.XCIN == One)
}
Method (ZRDY, 0, Serialized)
{
    Local0 = \_SB.INOU.ECRR (0x7C5)
    // With protection already restored, require our own successful recovery.
    If ((Local0 != 0x10 || PRST != Zero) && (Local0 != Zero || PRST != 5)) { Return (Zero) }
    If (!ZCHK (Local0)) { Return (Zero) }
    Sleep (120)
    Return (ZCHK (Local0))
}
Method (ZREC, 0, Serialized)
{
    If (PRST || !ZRDY () || \_SB.INOU.ECRR (0x7C5) != 0x10) { Return (Zero) }
    PRST = 2
    If (!ZCHK (0x10) || \_SB.INOU.ECRR (0x741) != One ||
        \_SB.PC00.LPCB.EC0.XCIN != One || \_SB.INOU.ECRR (0x7C5) != 0x10) { PRST = One Return (Zero) }
    \_SB.INOU.ECRW (0x7C5, Zero)
    If (!ZCHK (Zero)) { PRST = 4 Return (2) }
    Sleep (120)
    If (!ZCHK (Zero)) { PRST = 4 Return (2) }
    PRST = 5
    Return (One)
}
// One-shot recovery for the exact protected, closed-gate, empty-A0 AC boot.
// PRST is consumed before validation and never reset during this boot, so an
// uncertain AML reply or a later firmware reassertion cannot trigger a retry.
Method (F1PR, 0, Serialized)
{
    If (PRST != Zero) { Return (Zero) }
    PRST = One
    If (OWND || COWN || PSRC != 0xFF || BOWN != Zero) { Return (Zero) }
    If (\_SB.PC00.LPCB.EC0.XCIN != One || PAIR (Zero) != Zero || PAIR (One) != 0x2200) { Return (Zero) }

    Local0 = CTXT ()
    If (SizeOf (Local0) != 60) { Return (Zero) }
    Sleep (120)
    Local1 = CTXT ()
    If (SizeOf (Local1) != 60 || Local0 != Local1) { Return (Zero) }
    Local2 = Buffer (60) { 0x12,0x6C,0,0x10,0,0xA0 }
    Local2 [58] = 0x22
    Local2 [59] = One
    If (Local1 != Local2) { Return (Zero) }
    Local0 = \_SB.INOU.ECRR (0xF10)
    Local1 = \_SB.INOU.ECRR (0xF10)
    If (Local0 > 0xFF || Local1 != Local0 || Local0 != Zero) { Return (Zero) }

    Local3 = MARK ()
    Sleep (120)
    Local4 = MARK ()
    Local5 = Buffer (12) { 0x12,0,0xA0,0x6C,0,0,0,0,0,0,0,0 }
    If (SizeOf (Local3) != 12 || Local3 != Local4 || Local3 != Local5) { Return (Zero) }

    // ADDR intentionally skips 0xF10, so prove it separately at both edges.
    Local6 = CTXT ()
    Local7 = MARK ()
    Local0 = \_SB.INOU.ECRR (0xF10)
    Local1 = \_SB.INOU.ECRR (0xF10)
    If (Local0 > 0xFF || Local1 != Local0 || Local0 != Zero) { Return (Zero) }
    If (OWND || COWN || PSRC != 0xFF || BOWN != Zero ||
        \_SB.PC00.LPCB.EC0.XCIN != One || PAIR (Zero) != Zero || PAIR (One) != 0x2200 ||
        Local6 != Local2 || Local7 != Local5 ||
        \_SB.INOU.ECRR (0x740) != 0x12 || \_SB.INOU.ECRR (0x78E) != 0x6C ||
        \_SB.INOU.ECRR (0x741) != Zero || \_SB.INOU.ECRR (0x7C6) != Zero) { Return (Zero) }
    // This is the last EC read before the one permitted write.
    Local0 = \_SB.INOU.ECRR (0x7C5)
    If (Local0 > 0xFF || Local0 != 0x10) { Return (Zero) }

    PRST = 2
    \_SB.INOU.ECRW (0x7C5, Zero)
    If (\_SB.INOU.ECRR (0x7C5) != Zero) { PRST = 4 Return (2) }
    Local2 [3] = Zero
    Local6 = CTXT ()
    Sleep (120)
    Local7 = CTXT ()
    If (SizeOf (Local6) != 60 || Local6 != Local7 || Local6 != Local2) { PRST = 4 Return (2) }
    Local6 = MARK ()
    Sleep (120)
    Local7 = MARK ()
    If (SizeOf (Local6) != 12 || Local6 != Local7 || Local6 != Local5) { PRST = 4 Return (2) }
    Local6 = \_SB.INOU.ECRR (0xF10)
    Local7 = \_SB.INOU.ECRR (0xF10)
    If (Local6 > 0xFF || Local7 != Local6 || Local6 != Zero ||
        \_SB.PC00.LPCB.EC0.XCIN != One || PAIR (Zero) != Zero || PAIR (One) != 0x2200 ||
        OWND || COWN || PSRC != 0xFF || BOWN != Zero) { PRST = 4 Return (2) }
    PRST = 3
    Return (One)
}
// Ordinary owned blank, on the same supply GATE acquired (0 = battery, 1 = AC).
Method (A0OK, 1, Serialized)
{
    If (!OWND || COWN || PSRC > One || !CPOK () ||
        \_SB.PC00.LPCB.EC0.XCIN != PSRC || \_SB.INOU.ECRR (0x741) != One ||
        PAIR (One) != 0x2201 || \_SB.INOU.ECRR (0x7C6) != Zero || PAIR (Zero) != Zero ||
        \_SB.INOU.ECRR (0x7C5) != Zero ||
        (Arg0 != 0xA0 && Arg0 != 0xE0)) { Return (Zero) }
    Local0 = Buffer (50) { 0xA0 }
    Local0 [0] = Arg0
    If (SNAP () != Local0) { Return (Zero) }
    Local1 = MARK ()
    Sleep (120)
    Local2 = MARK ()
    Local3 = Buffer (12) { 0x12,0x01,0xA0,0x6C,0,0,0,0,0,0,0,0 }
    Local3 [2] = Arg0
    If (SizeOf (Local1) != 12 || Local1 != Local2 || Local1 != Local3 ||
        SNAP () != Local0 || !CPOK () || PSRC > One ||
        \_SB.PC00.LPCB.EC0.XCIN != PSRC || \_SB.INOU.ECRR (0x741) != One ||
        PAIR (One) != 0x2201 || \_SB.INOU.ECRR (0x7C6) != Zero || PAIR (Zero) != Zero ||
        \_SB.INOU.ECRR (0x7C5) != Zero) { Return (Zero) }
    Return (One)
}
Method (CBOK, 0, Serialized)
{
    If (!CCHK ()) { Return (Zero) }
    Local0 = SNAP ()
    If (SizeOf (Local0) != 50) { Return (Zero) }
    Local1 = \_SB.INOU.ECRR (0x7C6)
    If (Local1 == 4) {
        If (!COOL ()) { Return (Zero) }
    } ElseIf (Local1 == Zero) {
        Local2 = SNAP ()
        Local2 [0] = DerefOf (Local2 [0]) & 0xBF
        If (Local2 != CIMG) { Return (Zero) }
    } Else { Return (Zero) }
    Local6 = PAIR (One)
    Local7 = PAIR (Zero)
    If (Local6 != 0x2201 || (Local7 & 255) != Local1 ||
        (Local1 == Zero && Local7 != Zero) ||
        (((Local7 >> 8) != Zero) && ((Local7 >> 8) != 0x22)) || Local7 == 0xFEFE) { Return (Zero) }
    Local3 = MARK ()
    Sleep (120)
    Local4 = MARK ()
    If (SizeOf (Local3) != 12 || Local3 != Local4) { Return (Zero) }
    Local5 = Buffer (12) { 0x12,0x01,0,0x6C,0,0,0,0,0,0,0,0 }
    Local5 [2] = DerefOf (Local0 [0])
    Local5 [4] = DerefOf (Local0 [1])
    Local5 [5] = DerefOf (Local0 [2])
    Local5 [6] = DerefOf (Local0 [2])
    Local5 [8] = DerefOf (Local0 [3])
    Local5 [9] = DerefOf (Local0 [4])
    Local5 [10] = DerefOf (Local0 [49])
    If (Local3 != Local5) { Return (Zero) }
    If (SNAP () != Local0 || !CCHK ()) { Return (Zero) }
    Return (One)
}
Method (CBEG, 1, Serialized)
{
    If (OWND || !CPOK () || \_SB.PC00.LPCB.EC0.XCIN != One ||
        \_SB.INOU.ECRR (0x741) != One || PAIR (One) != 0x2201 ||
        \_SB.INOU.ECRR (0x7C6) != Zero || PAIR (Zero) != Zero) { Return (Zero) }
    Local0 = SNAP ()
    If (Arg0 == 0xA0 && (!ZRDY () || PRST != 5)) { Return (Zero) }
    If (SizeOf (Local0) != 50 || (Local0 != C80I && Local0 != C00I && Local0 != CZNI) ||
        DerefOf (Local0 [0]) != Arg0 || \_SB.INOU.ECRR (0x751) != Arg0) { Return (Zero) }
    Local1 = MARK ()
    Sleep (120)
    Local2 = MARK ()
    Local3 = Buffer (12) { 0x12,0x01,0,0x6C,0x3C,0x3C,0x3C,0,0,0,0,0 }
    Local3 [2] = Arg0
    If (Arg0 == 0xA0) { Local3 [4] = 0x1E Local3 [5] = 0x28 Local3 [6] = 0x28 }
    If (SizeOf (Local1) != 12 || Local1 != Local2 || Local1 != Local3 ||
        SNAP () != Local0 || \_SB.INOU.ECRR (0x741) != One ||
        \_SB.PC00.LPCB.EC0.XCIN != One || PAIR (One) != 0x2201 ||
        \_SB.INOU.ECRR (0x7C6) != Zero || PAIR (Zero) != Zero ||
        \_SB.INOU.ECRR (0x751) != Arg0) { Return (Zero) }
    If (COWN) { Return (CBOK ()) }
    CIMG = Local0
    CSEL = Arg0
    PSRC = One
    COWN = One
    If (!CBOK ()) { COWN = Zero PSRC = 0xFF CSEL = 0x80 CIMG = C80I Return (Zero) }
    Return (One)
}
// Fast per-byte guard; the caller compares the complete 50-byte shadow and
// SCAS reads back its one-byte CAS, while full RKBC proofs bracket stages.
Method (CCHK, 0, Serialized)
{
    If (!COWN || OWND || !CPOK () || \_SB.INOU.ECRR (0x741) != One ||
        PSRC != One || \_SB.PC00.LPCB.EC0.XCIN != PSRC ||
        (CSEL != Zero && CSEL != 0x80 && (CSEL != 0xA0 || PRST != 5 || CIMG != CZNI ||
            \_SB.INOU.ECRR (0xF10) != Zero)) ||
        DerefOf (CIMG [0]) != CSEL) { Return (Zero) }
    Local0 = \_SB.INOU.ECRR (0x7C6)
    If ((Local0 != Zero) && (Local0 != 4) || (\_SB.INOU.ECRR (0x751) & 0x40) != BOWN) { Return (Zero) }
    Return (One)
}
Method (CCTX, 0, Serialized)
{
    If (!CCHK ()) { Return (Buffer (1) {}) }
    Local0 = Buffer (56) {}
    Local0 [0] = \_SB.INOU.ECRR (0x740)
    Local0 [1] = \_SB.INOU.ECRR (0x78E)
    Local0 [2] = \_SB.INOU.ECRR (0x741)
    Local0 [3] = \_SB.INOU.ECRR (0x7C5)
    Local0 [4] = \_SB.INOU.ECRR (0x7C6)
    Local1 = SNAP ()
    If (SizeOf (Local1) != 50) { Return (Buffer (1) {}) }
    For (Local2 = Zero, Local2 < 50, Local2++) { Local0 [Local2+5] = DerefOf (Local1 [Local2]) }
    Local0 [55] = \_SB.PC00.LPCB.EC0.XCIN
    Return (Local0)
}
Method (CEND, 0, Serialized)
{
    If (!CBOK () || \_SB.INOU.ECRR (0x7C6) != Zero || SNAP () != CIMG ||
        \_SB.INOU.ECRR (0x751) != CSEL || PAIR (Zero) != Zero) { Return (Zero) }
    COWN = Zero
    PSRC = 0xFF
    CSEL = 0x80
    CIMG = C80I
    Return (One)
}
#endif
Method (GATE, 1, Serialized)
{
#ifdef F1_DUAL
    // Bind ownership to an explicit supply: 1 = AC, 2 = battery, 0 = release.
    If ((Arg0 == One) || (Arg0 == 2)) {
        Local0 = One
        If (Arg0 == 2) { Local0 = Zero }
        If (OWND || !CPOK () || \_SB.INOU.ECRR (0x741) != Zero || PAIR (One) != 0x2200 ||
            \_SB.PC00.LPCB.EC0.XCIN != Local0) { Return (Zero) }
        PSRC = Local0
#else
    If (Arg0 == One) {
        If (OWND || !CPOK () || \_SB.INOU.ECRR (0x741) != Zero || PAIR (One) != 0x2200) { Return (Zero) }
#endif
        OWND = One
        \_SB.INOU.ECRW (0x741, One)
        Return ((\_SB.INOU.ECRR (0x741) == One) && (PAIR (One) == 0x2201))
    }
    If ((Arg0 != Zero) || !OWND) { Return (Zero) }
    If ((\_SB.INOU.ECRR (0x741) == One) && (PAIR (One) == 0x2201)) { \_SB.INOU.ECRW (0x741, Zero) }
    If (\_SB.INOU.ECRR (0x741) != Zero || PAIR (One) != 0x2200) { Return (Zero) }
    OWND = Zero
    Return (One)
}
Method (COOL, 0, Serialized)
{
    // Return the verified mode plus curve, ignoring the two power fields.
    Local0 = SNAP ()
    If (SizeOf (Local0) != 50) { Return (Zero) }
#ifdef F1_DUAL
    If (BOWN) {
        If (!(DerefOf (Local0 [0]) & 0x40)) { Return (Zero) }
        Local0 [0] = DerefOf (Local0 [0]) & 0xBF
    }
#endif
    Local0 [1] = DerefOf (GMNG [1])
    Local0 [2] = DerefOf (GMNG [2])
    If (Local0 == GMNG) { Return (One) }
    Local0 [1] = DerefOf (OFFC [1])
    Local0 [2] = DerefOf (OFFC [2])
    If (Local0 == OFFC) { Return (2) }
    Local0 [1] = DerefOf (GLOW [1])
    Local0 [2] = DerefOf (GLOW [2])
    If (Local0 == GLOW) { Return (3) }
    Local0 [1] = DerefOf (GMED [1])
    Local0 [2] = DerefOf (GMED [2])
    If (Local0 == GMED) { Return (4) }
    Local0 [1] = DerefOf (OLOW [1])
    Local0 [2] = DerefOf (OLOW [2])
    If (Local0 == OLOW) { Return (5) }
    Local0 [1] = DerefOf (OHIG [1])
    Local0 [2] = DerefOf (OHIG [2])
    If (Local0 == OHIG) { Return (6) }
    Return (Zero)
}
#ifdef F1_DUAL
// Toggle the OEM fan boost bit only on a complete, recognized active or boot image.
Method (FANB, 1, Serialized)
{
    If ((!OWND && !COWN) || !CPOK () || \_SB.INOU.ECRR (0x741) != One || PAIR (One) != 0x2201) { Return (Zero) }
    If (COWN && !CBOK ()) { Return (Zero) }
    Local0 = SNAP ()
    If (SizeOf (Local0) != 50) { Return (Zero) }
    If (DerefOf (Local0 [0]) != Arg0 || (Arg0 & 0x40) != BOWN) { Return (Zero) }
    Local0 [0] = Arg0 & 0xBF
    Local5 = Zero
    Local1 = \_SB.INOU.ECRR (0x7C6)
    Local2 = PAIR (Zero)
    If ((Local2 & 255) != Local1 || Local2 != PAIR (Zero)) { Return (Zero) }
    If (Local1 == 4) {
        If (Local0 != GMNG && Local0 != OFFC && Local0 != GLOW && Local0 != GMED &&
            Local0 != OLOW && Local0 != OHIG) { Return (Zero) }
    } Else {
        If (Local1 != Zero) { Return (Zero) }
        If (COWN) {
            If (Local0 != CIMG) { Return (Zero) }
        } ElseIf (Local0 == BLNA) {
            If (!A0OK (Arg0)) { Return (Zero) }
            Local5 = One
        } ElseIf (Local0 != BLNK && Local0 != Buffer (50) {}) { Return (Zero) }
    }
    If (Local5) {
        If (!A0OK (Arg0)) { Return (Zero) }
    } Else {
        Local2 = \_SB.AMW0.RKBC (0x51, 7)
        If (ObjectType (Local2) != 3 || SizeOf (Local2) < 2) { Return (Zero) }
        If (DerefOf (Local2 [0]) != Arg0 ||
            (DerefOf (Local2 [0]) == 0xFE && DerefOf (Local2 [1]) == 0xFE)) { Return (Zero) }
        Local3 = \_SB.AMW0.RKBC (0x51, 7)
        If (ObjectType (Local3) != 3 || SizeOf (Local3) < 2 || Local3 != Local2) { Return (Zero) }
    }
    Local4 = SNAP ()
    If (SizeOf (Local4) != 50 || DerefOf (Local4 [0]) != Arg0) { Return (Zero) }
    Local4 [0] = DerefOf (Local4 [0]) & 0xBF
    If (Local4 != Local0) { Return (Zero) }
    If (\_SB.INOU.ECRR (0x7C5) != Zero || \_SB.INOU.ECRR (0x751) != Arg0 ||
        \_SB.PC00.LPCB.EC0.XCIN != PSRC) { Return (Zero) }
    Local3 = Arg0 ^ 0x40
    \_SB.INOU.ECRW (0x751, Local3)
    If (\_SB.INOU.ECRR (0x751) != Local3) { Return (Zero) }
    BOWN = Local3 & 0x40
    If (Local5 && !A0OK (Local3)) { Return (Zero) }
    If (COWN && !CBOK ()) { Return (Zero) }
    Return (One)
}
#endif
Method (SCAS, 3, Serialized)
{
    // Fixed profile index and OEM values only. No user-supplied EC address.
#ifdef F1_DUAL
    If ((!OWND && !COWN) || !CPOK () || \_SB.INOU.ECRR (0x741) != One) { Return (Zero) }
    If (COWN) {
        If (!CCHK ()) { Return (Zero) }
    } ElseIf (!OWND) { Return (Zero) }
#else
    If (!OWND || !CPOK () || \_SB.INOU.ECRR (0x741) != One) { Return (Zero) }
#endif
#ifdef F1_DUAL
    If ((\_SB.INOU.ECRR (0x751) & 0x40) != BOWN) { Return (Zero) }
#endif
    Local0 = \_SB.INOU.ECRR (0x7C6)
    If ((Local0 != Zero) && (Local0 != 4)) { Return (Zero) }
    If (Arg0 == 50) {
        If ((Arg1 != Local0) || (Arg2 != (Local0 ^ 4)) || ((PAIR (Zero) & 255) != Local0)) { Return (Zero) }
        If (Arg2 && !COOL ()) { Return (Zero) }
        Local1 = 0x7C6
    } Else {
        If (Arg0 >= 50) { Return (Zero) }
        Local1 = ADDR (Arg0)
        Local2 = DerefOf (GMNG [Arg0])
        Local3 = DerefOf (OFFC [Arg0])
        Local4 = DerefOf (GLOW [Arg0])
        Local5 = DerefOf (GMED [Arg0])
        Local6 = DerefOf (OLOW [Arg0])
        Local7 = DerefOf (OHIG [Arg0])
#ifdef F1_DUAL
        // F5 must carry the existing fan override, never change it as a side effect.
        If (Arg0 == Zero) {
            Local2 |= BOWN
            Local3 |= BOWN
            Local4 |= BOWN
            Local5 |= BOWN
            Local6 |= BOWN
            Local7 |= BOWN
        }
#endif
#ifdef F1_DUAL
        If (Arg0 == Zero) {
            If ((Arg1 != Local2 && Arg1 != Local3 && Arg1 != Local4 && Arg1 != Local5 && Arg1 != Local6 && Arg1 != Local7 && Arg1 != (DerefOf (BLNK [Arg0]) | BOWN)) ||
                (Arg2 != Local2 && Arg2 != Local3 && Arg2 != Local4 && Arg2 != Local5 && Arg2 != Local6 && Arg2 != Local7 && Arg2 != (DerefOf (BLNK [Arg0]) | BOWN))) { Return (Zero) }
        } Else {
            If ((Arg1 != Local2 && Arg1 != Local3 && Arg1 != Local4 && Arg1 != Local5 && Arg1 != Local6 && Arg1 != Local7 && Arg1 != DerefOf (BLNK [Arg0])) ||
                (Arg2 != Local2 && Arg2 != Local3 && Arg2 != Local4 && Arg2 != Local5 && Arg2 != Local6 && Arg2 != Local7 && Arg2 != DerefOf (BLNK [Arg0]))) { Return (Zero) }
        }
#else
        If ((Arg1 != Local2 && Arg1 != Local3 && Arg1 != Local4 && Arg1 != Local5 && Arg1 != Local6 && Arg1 != Local7 && Arg1 != DerefOf (BLNK [Arg0])) ||
            (Arg2 != Local2 && Arg2 != Local3 && Arg2 != Local4 && Arg2 != Local5 && Arg2 != Local6 && Arg2 != Local7 && Arg2 != DerefOf (BLNK [Arg0]))) { Return (Zero) }
#endif
        If ((Arg0 == One) || (Arg0 == 2)) {
            If (Arg2 > Arg1) {
                If (Local0 != 4) { Return (Zero) }
                Local5 = COOL ()
                If (!Local5) { Return (Zero) }
                If (Local5 == 1) { Local7 = DerefOf (GMNG [Arg0]) }
                ElseIf (Local5 == 2) { Local7 = DerefOf (OFFC [Arg0]) }
                ElseIf (Local5 == 3) { Local7 = DerefOf (GLOW [Arg0]) }
                ElseIf (Local5 == 4) { Local7 = DerefOf (GMED [Arg0]) }
                ElseIf (Local5 == 5) { Local7 = DerefOf (OLOW [Arg0]) }
                Else { Local7 = DerefOf (OHIG [Arg0]) }
                If (Arg2 > Local7) { Return (Zero) }
            }
        } ElseIf (Local0 != Zero) { Return (Zero) }
    }
    If (\_SB.INOU.ECRR (Local1) != Arg1) { Return (Zero) }
#ifdef F1_DUAL
    If (\_SB.PC00.LPCB.EC0.XCIN != PSRC) { Return (Zero) }
#endif
    \_SB.INOU.ECRW (Local1, Arg2)
    If (\_SB.INOU.ECRR (Local1) != Arg2) { Return (Zero) }
#ifdef F1_DUAL
    If (COWN && !CCHK ()) { Return (Zero) }
#endif
    Return (One)
}
