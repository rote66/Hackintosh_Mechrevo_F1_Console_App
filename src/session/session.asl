#ifdef F1_DUAL
Name (RVER, 29)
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
Name (BTRY, 0x100) // Exact destination of one unresolved FANB write, or none.
Name (COWN, Zero)
Name (PRST, Zero)
Name (CSEL, 0x80)
Name (CGAT, One)  // Original gate, not the gate while the lease is active.
Name (CRAM, Zero) // Original full RAM pair, including its high byte.
Name (CIMG, Buffer (50) { 0x80, 0x3C, 0x3C })
Name (C80I, Buffer (50) { 0x80, 0x3C, 0x3C })
Name (CPRF, Package () { OFFC, GMNG, OLOW, OHIG, GLOW, GMED })
Name (OPRF, Package () { GLOW, GMED, GMNG, OLOW, OFFC, OHIG })
Name (OPRG, Zero)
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
#ifdef F1_DUAL
// Owned preset switches already take two full CTXTs and a live F1OC.
// Keep independent selector, limit and curve-tail replies, including high bytes.
Name (OWAD, Package () {0x751,0x783,0x784,0xF2F})
Method (OWIT, 0, Serialized)
{
    Local0 = Buffer (8) {}
    For (Local1 = Zero, Local1 < 4, Local1++) {
        Local2 = DerefOf (OWAD [Local1])
        Local3 = \_SB.AMW0.RKBC (Local2 & 255, Local2 >> 8)
        If (ObjectType (Local3) != 3) { Return (Buffer (1) {}) }
        If (SizeOf (Local3) < 2) { Return (Buffer (1) {}) }
        Local0 [Local1*2] = DerefOf (Local3 [0])
        Local0 [Local1*2 + 1] = DerefOf (Local3 [1])
    }
    Return (Local0)
}
#endif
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
// Only resident-owned, enabled OEM tables. No caller-provided addresses or bytes.
// OPRG records the request and last attempted write, not independent EC readback.
Method (OSET, 4, Serialized)
{
    If (Arg3 == Zero || Arg3 > 0xFFFFFF) { Return (Zero) }
    OPRG = Arg3 << 8
    If (Arg0 >= 6 || Arg1 > One || PSRC != Arg1 || (OWND + COWN) != One ||
        (Arg2 >> 8) != COWN || BTRY != 0x100 || !CPOK () ||
        \_SB.PC00.LPCB.EC0.XCIN != Arg1 || \_SB.INOU.ECRR (0x741) != One ||
        \_SB.INOU.ECRR (0x7C6) != 4 || \_SB.INOU.ECRR (0xF10) != Zero ||
        \_SB.INOU.ECRR (0x751) != (Arg2 & 255) || (Arg2 & 0x40) != BOWN ||
        ((Arg2 & 0xBF) != Zero && (Arg2 & 0xBF) != 0xA0)) { Return (Zero) }
    Local0 = DerefOf (OPRF [Arg0])
    For (Local1 = Zero, Local1 < 50, Local1++) {
        If (\_SB.PC00.LPCB.EC0.XCIN != Arg1) { Return (Zero) }
        If (Local1 == Zero) { Local2 = Zero }
        ElseIf (Local1 <= 45) {
            Divide (Local1 - One, 3, Local3, Local4)
            If (Local3 == Zero) { Local2 = 3 + Local4 }
            ElseIf (Local3 == One) { Local2 = 19 + Local4 }
            Else { Local2 = 34 + Local4 }
        } ElseIf (Local1 == 46) { Local2 = 18 }
        ElseIf (Local1 == 47) { Local2 = 49 }
        Else { Local2 = Local1 - 47 }
        Local5 = DerefOf (Local0 [Local2])
        If (!Local1) { Local5 |= BOWN }
        OPRG++
        \_SB.INOU.ECRW (ADDR (Local2), Local5)
    }
    Return (\_SB.PC00.LPCB.EC0.XCIN == Arg1)
}
// A power pair is restorable only through a complete OEM curve with BOTH limits.
Method (CLIM, 2, Serialized)
{
    For (Local0 = Zero, Local0 < SizeOf (CPRF), Local0++) {
        Local1 = DerefOf (CPRF [Local0])
        If (Arg0 == DerefOf (Local1 [1]) && Arg1 == DerefOf (Local1 [2])) { Return (One) }
    }
    Return (Zero)
}
// Both commands at zero permit stopped or coasting tach readings unless
// restoring protection. Never infer a table identity from duty or RPM.
Method (FVOK, 2, Serialized)
{
    Local0 = !Arg1 && !DerefOf (Arg0 [54]) && !DerefOf (Arg0 [55])
    For (Local1 = Zero, Local1 < 2, Local1++) {
        Local2 = DerefOf (Arg0 [54 + Local1])
        Local3 = 56 + Local1 * 2
        Local4 = (DerefOf (Arg0 [Local3]) << 8) | DerefOf (Arg0 [Local3 + One])
        If (Local2 > 200 || Local4 == 0xFFFF || (!Local0 && (!Local2 || !Local4))) { Return (Zero) }
    }
    Return (One)
}
// Prove a blank curve, including F10 which CTXT omits. Power limits and live
// fan readings are not a curve identity. Only the original Zen tuple may bypass.
// Arg4 is the host's bound supply. Arg5 requires running fans for recovery,
// including after the protection bit has already been cleared.
Method (ZCHK, 6, Serialized)
{
    If (OWND || COWN || BOWN || BTRY != 0x100 || PSRC != 0xFF || Arg4 > One ||
        \_SB.PC00.LPCB.EC0.XCIN != Arg4 || (Arg5 && Arg4 != One) ||
        (Arg1 != Zero && Arg1 != 0x80 && Arg1 != 0xA0) || Arg2 > 255 || Arg3 > 255 ||
        (Arg0 != Zero && (!Arg5 || Arg0 != 0x10 || Arg1 != 0xA0 || Arg2 != 0x1E || Arg3 != 0x28))) { Return (Zero) }
    Local0 = Buffer (60) { 0x12,0x6C,1 }
    Local0 [3] = Arg0
    Local0 [5] = Arg1 Local0 [6] = Arg2 Local0 [7] = Arg3
    Local0 [57] = One
    Local0 [58] = 0x22
    Local0 [59] = Arg4
    Local1 = Buffer (12) { 0x12,1,0,0x6C }
    Local1 [2] = Arg1 Local1 [4] = Arg2 Local1 [5] = Arg3 Local1 [6] = Arg3
    If (CTXT () != Local0 || MARK () != Local1) { Return (Zero) }
    Local2 = F1OC ()
    If (SizeOf (Local2) != 60 || DerefOf (Local2 [0]) != Arg1 ||
        DerefOf (Local2 [1]) != Arg2 || DerefOf (Local2 [2]) != Arg3 ||
        DerefOf (Local2 [51]) != One || DerefOf (Local2 [52]) != Arg0 ||
        DerefOf (Local2 [53]) != Zero) { Return (Zero) }
    For (Local3 = 3, Local3 < 51, Local3++) {
        If (DerefOf (Local2 [Local3]) != Zero) { Return (Zero) }
    }
    // The two legacy performance origins did not require spinning fans.
    If (Arg1 == 0xA0 || Arg2 != 0x3C || Arg3 != 0x3C) {
        If (!FVOK (Local2, Arg5)) { Return (Zero) }
    }
    Return (!OWND && !COWN && !BOWN && BTRY == 0x100 && PSRC == 0xFF && \_SB.PC00.LPCB.EC0.XCIN == Arg4)
}
Method (ZRDY, 0, Serialized)
{
    Local0 = \_SB.INOU.ECRR (0x7C5)
    // With protection already restored, require our own successful recovery.
    If ((Local0 != 0x10 || PRST != Zero) && (Local0 != Zero || PRST != 5)) { Return (Zero) }
    If (!ZCHK (Local0, 0xA0, 0x1E, 0x28, One, One)) { Return (Zero) }
    Sleep (120)
    Return (ZCHK (Local0, 0xA0, 0x1E, 0x28, One, One))
}
// This origin has normal protection already. Never invoke ZREC or consume PRST.
Method (WRDY, 4, Serialized)
{
    If ((PRST != Zero && PRST != 3 && PRST != 5) || !ZCHK (Zero, Arg0, Arg1, Arg2, Arg3, Zero)) { Return (Zero) }
    Sleep (120)
    Return ((PRST == Zero || PRST == 3 || PRST == 5) && ZCHK (Zero, Arg0, Arg1, Arg2, Arg3, Zero))
}
Method (ZREC, 0, Serialized)
{
    If (PRST || !ZRDY () || \_SB.INOU.ECRR (0x7C5) != 0x10) { Return (Zero) }
    PRST = 2
    If (!ZCHK (0x10, 0xA0, 0x1E, 0x28, One, One) || \_SB.INOU.ECRR (0x741) != One ||
        \_SB.PC00.LPCB.EC0.XCIN != One || \_SB.INOU.ECRR (0x7C5) != 0x10) { PRST = One Return (Zero) }
    \_SB.INOU.ECRW (0x7C5, Zero)
    If (!ZCHK (Zero, 0xA0, 0x1E, 0x28, One, One)) { PRST = 4 Return (2) }
    Sleep (120)
    If (!ZCHK (Zero, 0xA0, 0x1E, 0x28, One, One)) { PRST = 4 Return (2) }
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
Method (CBEG, 4, Serialized)
{
    // WRDY samples the exact CTXT, MARK and independent F1OC on both sides
    // of one stability window. Only this invocation can authorize the lease.
    // WRDY restricts selectors to 00/80/A0 and proves every byte including F10.
    If ((Arg1 || Arg2) && !CLIM (Arg1, Arg2)) { Return (Zero) }
    If (!CPOK () || !WRDY (Arg0, Arg1, Arg2, Arg3)) { Return (Zero) }
    Local0 = Buffer (50) {}
    Local0 [0] = Arg0 Local0 [1] = Arg1 Local0 [2] = Arg2
    // Close the sampling window before publishing any ownership. SNAP skips F10.
    If (PAIR (One) != 0x2201 || PAIR (Zero) != Zero || SNAP () != Local0 ||
        \_SB.INOU.ECRR (0xF10) != Zero || !CPOK () || \_SB.INOU.ECRR (0x741) != One ||
        \_SB.INOU.ECRR (0x7C6) != Zero || \_SB.PC00.LPCB.EC0.XCIN != Arg3 ||
        (PRST != Zero && PRST != 3 && PRST != 5) ||
        OWND || COWN || BOWN || BTRY != 0x100 || PSRC != 0xFF) { Return (Zero) }
    CIMG = Local0
    CSEL = Arg0
    CGAT = One
    CRAM = Zero
    PSRC = Arg3
    COWN = One
    Return (One)
}
// Additional lease shapes. Arg0 is a CTXT to compare, never a write buffer.
// Closed blank with a known PL pair, or a complete OEM curve with both
// limits at default or (on an already open gate) its own original limits.
Method (LREF, 1, Serialized)
{
    If (ObjectType (Arg0) != 3) { Return (Zero) }
    If (SizeOf (Arg0) != 60) { Return (Zero) }
    Local0 = DerefOf (Arg0 [2])
    Local1 = DerefOf (Arg0 [4])
    Local2 = DerefOf (Arg0 [56])
    If (DerefOf (Arg0 [0]) != 0x12 || DerefOf (Arg0 [1]) != 0x6C || Local0 > One ||
        DerefOf (Arg0 [3]) || DerefOf (Arg0 [55]) != Local1 || (Local2 && Local2 != 0x22) ||
        DerefOf (Arg0 [57]) != Local0 || DerefOf (Arg0 [58]) != 0x22 ||
        DerefOf (Arg0 [59]) > One) { Return (Zero) }
    Local3 = DerefOf (Arg0 [5])
    Local4 = DerefOf (Arg0 [6])
    Local5 = DerefOf (Arg0 [7])
    If (!Local1) {
        If (Local0 || Local2 || (Local3 != Zero && Local3 != 0x80 && Local3 != 0xA0) ||
            !CLIM (Local4, Local5)) { Return (Zero) }
        Return (Mid (Arg0, 8, 47) == Buffer (47) {})
    }
    If (Local1 != 4) { Return (Zero) }
    For (Local6 = Zero, Local6 < SizeOf (CPRF), Local6++) {
        Local7 = DerefOf (CPRF [Local6])
        If (Local3 == DerefOf (Local7 [0]) && Mid (Arg0, 8, 47) == Mid (Local7, 3, 47) &&
            ((!Local4 && !Local5) || (Local0 && Local4 == DerefOf (Local7 [1]) &&
            Local5 == DerefOf (Local7 [2])))) { Return (One) }
    }
    Return (Zero)
}
Method (LCAP, 1, Serialized)
{
    If (OWND || COWN || BOWN || BTRY != 0x100 || PSRC != 0xFF ||
        (PRST != Zero && PRST != 3 && PRST != 5) || !CPOK () || CTXT () != Arg0) { Return (Zero) }
    Local0 = Buffer (12) { 0x12,0,0,0x6C }
    Local0 [1] = DerefOf (Arg0 [2])
    Local0 [2] = DerefOf (Arg0 [5])
    Local0 [4] = DerefOf (Arg0 [6])
    Local0 [5] = DerefOf (Arg0 [7])
    Local0 [6] = DerefOf (Arg0 [7])
    Local0 [8] = DerefOf (Arg0 [8])
    Local0 [9] = DerefOf (Arg0 [9])
    Local0 [10] = DerefOf (Arg0 [54])
    If (MARK () != Local0) { Return (Zero) }
    Local1 = F1OC ()
    If (SizeOf (Local1) != 60) { Return (Zero) }
    Return (Mid (Local1, 0, 19) == Mid (Arg0, 5, 19) && !DerefOf (Local1 [19]) &&
        Mid (Local1, 20, 31) == Mid (Arg0, 24, 31) && Mid (Local1, 51, 3) == Mid (Arg0, 2, 3) &&
        FVOK (Local1, Zero) && \_SB.PC00.LPCB.EC0.XCIN == DerefOf (Arg0 [59]))
}
Method (LRDY, 1, Serialized)
{
    If (!LREF (Arg0) || !LCAP (Arg0)) { Return (Zero) }
    Sleep (120)
    If (!LCAP (Arg0)) { Return (Zero) }
    Return (One)
}
Method (LBEG, 1, Serialized)
{
    If (!LRDY (Arg0)) { Return (Zero) }
    Local0 = DerefOf (Arg0 [2])
    Local1 = DerefOf (Arg0 [59])
    Local2 = DerefOf (Arg0 [4]) | (DerefOf (Arg0 [56]) << 8)
    Local3 = Mid (Arg0, 5, 50)
    If (PAIR (One) != (0x2200 | Local0) || PAIR (Zero) != Local2 ||
        SNAP () != Local3 || \_SB.INOU.ECRR (0xF10) || !CPOK () ||
        \_SB.INOU.ECRR (0x741) != Local0 || \_SB.INOU.ECRR (0x7C6) != (Local2 & 255) ||
        \_SB.PC00.LPCB.EC0.XCIN != Local1 || OWND || COWN || BOWN ||
        BTRY != 0x100 || PSRC != 0xFF) { Return (Zero) }
    If (!Local0) {
        // Only the closed-gate case acquires a gate. Hand off its ownership
        // to COWN after verifying that opening it changed nothing else.
        If (!GATE (2 - Local1)) { If (OWND) { GATE (Zero) } Return (Zero) }
        If (PAIR (Zero) != Local2 || SNAP () != Local3 || !CPOK () ||
            \_SB.INOU.ECRR (0xF10) || \_SB.INOU.ECRR (0x741) != One ||
            \_SB.INOU.ECRR (0x7C6) != (Local2 & 255) || \_SB.PC00.LPCB.EC0.XCIN != Local1) {
            GATE (Zero)
            Return (Zero)
        }
        OWND = Zero
    }
    CIMG = Local3
    CSEL = DerefOf (Local3 [0])
    CGAT = Local0
    CRAM = Local2
    PSRC = Local1
    COWN = One
    Return (One)
}
// Fast per-byte guard; the caller compares the complete 50-byte shadow and
// SCAS reads back its one-byte CAS, while full RKBC proofs bracket stages.
Method (CCHK, 0, Serialized)
{
    If (!COWN || OWND || !CPOK () || \_SB.INOU.ECRR (0x741) != One ||
        PSRC > One || \_SB.PC00.LPCB.EC0.XCIN != PSRC ||
        (CSEL != Zero && CSEL != 0x80 && CSEL != 0xA0) || \_SB.INOU.ECRR (0xF10) != Zero ||
        (PRST != Zero && PRST != 3 && PRST != 5) ||
        DerefOf (CIMG [0]) != CSEL) { Return (Zero) }
    Local0 = \_SB.INOU.ECRR (0x7C6)
    If ((Local0 != Zero) && (Local0 != 4) || (\_SB.INOU.ECRR (0x751) & 0x40) != BOWN) { Return (Zero) }
    Return (One)
}
Method (BFIT, 2, Serialized)
{
    If (Arg0 != (COWN | (Arg1 & 0x40))) { Return (Zero) }
    If (BTRY != 0x100 && Arg1 != BTRY && Arg1 != (BTRY ^ 0x40)) { Return (Zero) }
    Return ((Arg1 & 0x40) == BOWN || Arg1 == BTRY)
}
// Transfer an existing lease, never open one. Arg2 is the driver's complete
// last confirmed (or single in-flight CAS) image on the new supply.
Method (XFER, 3, Serialized)
{
    If (Arg0 > One || ObjectType (Arg2) != 3) { Return (Zero) }
    If (SizeOf (Arg2) != 60) { Return (Zero) }
    Local6 = DerefOf (Arg2 [5])
    If (!BFIT (Arg1, Local6) ||
        (OWND + COWN) != One || !CPOK ()) { Return (Zero) }
    Local0 = DerefOf (Arg2 [59])
    If (Local0 > One || (PSRC != Arg0 && PSRC != Local0) ||
        DerefOf (Arg2 [2]) != One || DerefOf (Arg2 [57]) != One || DerefOf (Arg2 [58]) != 0x22 ||
        \_SB.INOU.ECRR (0xF10) != Zero) { Return (Zero) }
    Local1 = DerefOf (Arg2 [4])
    Local2 = DerefOf (Arg2 [56])
    If ((Local1 != Zero && Local1 != 4) || DerefOf (Arg2 [55]) != Local1 ||
        (Local2 != Zero && Local2 != 0x22) ||
        (COWN && !Local1 && Local2 && CRAM != 0x2204)) { Return (Zero) }
    Local3 = Buffer (12) { 0x12,1,0,0x6C }
    Local3 [2] = DerefOf (Arg2 [5])
    Local3 [4] = DerefOf (Arg2 [6])
    Local3 [5] = DerefOf (Arg2 [7])
    Local3 [6] = DerefOf (Arg2 [7])
    Local3 [8] = DerefOf (Arg2 [8])
    Local3 [9] = DerefOf (Arg2 [9])
    Local3 [10] = DerefOf (Arg2 [54])
    If (CTXT () != Arg2 || MARK () != Local3) { Return (Zero) }
    Sleep (120)
    If (MARK () != Local3 || CTXT () != Arg2 || !CPOK () ||
        (OWND + COWN) != One || !BFIT (Arg1, Local6) ||
        \_SB.INOU.ECRR (0xF10) != Zero || \_SB.PC00.LPCB.EC0.XCIN != Local0) { Return (Zero) }
    Local4 = PSRC
    Local5 = BOWN
    PSRC = Local0
    BOWN = Local6 & 0x40
    If (COWN && !CCHK ()) { PSRC = Local4 BOWN = Local5 Return (Zero) }
    BTRY = 0x100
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
    If (BOWN || BTRY != 0x100 || !CBOK () || PAIR (Zero) != CRAM || PAIR (One) != 0x2201 ||
        \_SB.INOU.ECRR (0x7C6) != (CRAM & 255) || SNAP () != CIMG ||
        \_SB.INOU.ECRR (0x751) != CSEL || !CCHK ()) { Return (Zero) }
    If (!CGAT) {
        \_SB.INOU.ECRW (0x741, Zero)
        If (\_SB.INOU.ECRR (0x741) != Zero || PAIR (One) != 0x2200) { Return (Zero) }
    }
    COWN = Zero
    PSRC = 0xFF
    CSEL = 0x80
    CIMG = C80I
    CGAT = One
    CRAM = Zero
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
        If (OWND || COWN || !CPOK () || \_SB.INOU.ECRR (0x741) != Zero || PAIR (One) != 0x2200 ||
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
#ifdef F1_DUAL
    If (!COWN && !BOWN) { PSRC = 0xFF }
    BTRY = 0x100
#endif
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
    If (BTRY != 0x100 || (!OWND && !COWN) || !CPOK () || \_SB.INOU.ECRR (0x741) != One || PAIR (One) != 0x2201) { Return (Zero) }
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
            Local0 != OLOW && Local0 != OHIG &&
            !(COWN && (CRAM & 255) == 4 && Local2 == CRAM && Local0 == CIMG)) { Return (Zero) }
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
    BTRY = Local3
    \_SB.INOU.ECRW (0x751, Local3)
    If (\_SB.INOU.ECRR (0x751) != Local3) { Return (Zero) }
    BOWN = Local3 & 0x40
    If (Local5 && !A0OK (Local3)) { Return (Zero) }
    If (COWN && !CBOK ()) { Return (Zero) }
    BTRY = 0x100
    Return (One)
}
#endif
Method (SCAS, 3, Serialized)
{
    // Fixed profile index and OEM values only. No user-supplied EC address.
#ifdef F1_DUAL
    If (BTRY != 0x100 || (!OWND && !COWN) || !CPOK () || \_SB.INOU.ECRR (0x741) != One) { Return (Zero) }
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
