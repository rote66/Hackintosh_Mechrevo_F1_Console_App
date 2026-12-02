// PH4TRX1 hardware controls. Include inside F5DG after SAFE()/SNAP() are
// defined. Every setter is support-gated, preserves unrelated bits, and
// verifies the EC readback. Setters return readback+1; zero means refusal.

Name (F1HC, 0x00)

Method (F1CP, 0, Serialized)
{
    If (!CPOK ()) { Return (Zero) }
    Local0 = \_SB.INOU.ECRR (0x766)
    Local4 = \_SB.INOU.ECRR (0x766)
    Local5 = \_SB.INOU.ECRR (0x766)
    If (Local0 > 0xFF || Local4 > 0xFF || Local5 > 0xFF) { Return (Zero) }
    If (Local0 != Local4 || Local4 != Local5) { Return (Zero) }
    Local1 = \_SB.INOU.ECRR (0x742)
    If (Local1 > 0xFF) { Return (Zero) }
    Local2 = \_SB.INOU.ECRR (0x78E)
    If (Local2 > 0xFF) { Return (Zero) }
    Local3 = Zero
    If ((Local0 & 0x02) != Zero) { Local3 |= 0x01 } // USB S5
    If ((Local1 & 0x20) != Zero) { Local3 |= 0x02 } // Type-C priority
    Local3 |= 0x04 // battery health modes are present on PH4TRX1
    If ((Local2 & 0x20) != Zero) { Local3 |= 0x08 } // keyboard
    F1HC = Local3
    Return (Local3)
}

Method (F1US, 1, Serialized)
{
    If (!CPOK () || (Arg0 > One)) { Return (Zero) }
    Local2 = \_SB.INOU.ECRR (0x766)
    If (Local2 > 0xFF || (Local2 & 0x02) == Zero) { Return (Zero) }
    Local0 = \_SB.INOU.ECRR (0x767)
    If (Local0 > 0xFF) { Return (Zero) }
    If (Arg0 == One) { Local0 |= 0x10 } Else { Local0 &= 0xEF }
    \_SB.INOU.ECRW (0x767, Local0)
    Local1 = \_SB.INOU.ECRR (0x767)
    If (Local1 > 0xFF) { Return (Zero) }
    If (((Local1 & 0x10) != Zero) != (Arg0 == One)) { Return (Zero) }
    Return (((Local1 & 0x10) >> 4) + One)
}

Method (F1UG, 0, Serialized)
{
    If (!CPOK ()) { Return (0xFFFFFFFF) }
    Local2 = \_SB.INOU.ECRR (0x766)
    If (Local2 > 0xFF || (Local2 & 0x02) == Zero) { Return (0xFFFFFFFF) }
    Local0 = \_SB.INOU.ECRR (0x767)
    If (Local0 > 0xFF) { Return (0xFFFFFFFF) }
    Return ((Local0 & 0x10) >> 4)
}

// Diagnostic only: unlike F1UG this reports the configured EC bit even when
// the OEM support byte is uninitialized. It never authorizes an F1US write.
Method (F1SC, 0, Serialized)
{
    Local0 = \_SB.INOU.ECRR (0x740)
    Local1 = \_SB.INOU.ECRR (0x740)
    Local2 = \_SB.INOU.ECRR (0x740)
    If (Local0 > 0xFF || Local1 > 0xFF || Local2 > 0xFF ||
        Local0 != 0x12 || Local1 != Local0 || Local2 != Local0) { Return (0xFFFFFFFF) }
    Local0 = \_SB.INOU.ECRR (0x78E)
    Local1 = \_SB.INOU.ECRR (0x78E)
    Local2 = \_SB.INOU.ECRR (0x78E)
    If (Local0 > 0xFF || Local1 > 0xFF || Local2 > 0xFF ||
        Local0 != 0x6C || Local1 != Local0 || Local2 != Local0) { Return (0xFFFFFFFF) }
    Local0 = \_SB.INOU.ECRR (0x767)
    Local1 = \_SB.INOU.ECRR (0x767)
    Local2 = \_SB.INOU.ECRR (0x767)
    If (Local0 > 0xFF || Local1 > 0xFF || Local2 > 0xFF) { Return (0xFFFFFFFF) }
    If (Local0 != Local1 || Local1 != Local2) { Return (0xFFFFFFFF) }
    Return ((Local0 & 0x10) >> 4)
}

// Stable runtime fan selector plus OEM mode family. Bit6 is the independent
// boost flag; only the known selector images are classified. Reserved images
// retain their raw byte and use family 0xFF.
Method (F1RM, 0, Serialized)
{
    If (!CPOK ()) { Return (0xFFFFFFFF) }
    Local0 = \_SB.INOU.ECRR (0x751)
    Local1 = \_SB.INOU.ECRR (0x751)
    Local2 = \_SB.INOU.ECRR (0x751)
    If (Local0 > 0xFF || Local1 > 0xFF || Local2 > 0xFF) { Return (0xFFFFFFFF) }
    If (Local0 != Local1 || Local1 != Local2) { Return (0xFFFFFFFF) }
    Local3 = Local0 & 0xBF
    Local4 = 0xFF
    If (Local3 == 0x00) { Local4 = One } // Game
    If (Local3 == 0xA0) { Local4 = Zero } // Office
    // Turbo is recognized only for the known bit4=1, bit7=0 image.
    If (Local3 == 0x10 && (Local0 & 0x90) == 0x10) { Local4 = 2 }
    Return ((Local0 << 8) | Local4)
}

Name (F1OA, Package ()
{
    0x751, 0x783, 0x784,
    0xF00, 0xF01, 0xF02, 0xF03, 0xF04, 0xF05, 0xF06, 0xF07,
    0xF08, 0xF09, 0xF0A, 0xF0B, 0xF0C, 0xF0D, 0xF0E, 0xF0F,
    0xF10, 0xF11, 0xF12, 0xF13, 0xF14, 0xF15, 0xF16, 0xF17,
    0xF18, 0xF19, 0xF1A, 0xF1B, 0xF1C, 0xF1D, 0xF1E, 0xF1F,
    0xF20, 0xF21, 0xF22, 0xF23, 0xF24, 0xF25, 0xF26, 0xF27,
    0xF28, 0xF29, 0xF2A, 0xF2B, 0xF2C, 0xF2D, 0xF2E, 0xF2F,
    0x741, 0x7C5, 0x7C6, 0x75B, 0x75C
})

// Read the complete OEM selector, power and contiguous fan table plus live
// control and tachometer fields. This path is intentionally independent of
// SAFE/CPOK so protection and disabled-controller states remain observable.
// The 60-byte result is rejected if a read fails or scalar anchors change.
Method (F1OC, 0, Serialized)
{
    Local0 = Buffer (60) {}
    Local1 = \_SB.INOU.ECRR (0x740)
    Local2 = \_SB.INOU.ECRR (0x740)
    Local3 = \_SB.INOU.ECRR (0x740)
    If (Local1 > 0xFF || Local2 > 0xFF || Local3 > 0xFF ||
        Local1 != 0x12 || Local2 != Local1 || Local3 != Local1) {
        Return (Buffer (1) {})
    }
    Local1 = \_SB.INOU.ECRR (0x78E)
    Local2 = \_SB.INOU.ECRR (0x78E)
    Local3 = \_SB.INOU.ECRR (0x78E)
    If (Local1 > 0xFF || Local2 > 0xFF || Local3 > 0xFF ||
        Local1 != 0x6C || Local2 != Local1 || Local3 != Local1) {
        Return (Buffer (1) {})
    }
    For (Local1 = Zero, Local1 < 56, Local1++)
    {
        Local2 = \_SB.INOU.ECRR (DerefOf (F1OA [Local1]))
        If (Local2 > 0xFF) { Return (Buffer (1) {}) }
        Local0 [Local1] = Local2
    }
    Local1 = \_SB.INOU.ECRR (0x751)
    If (Local1 > 0xFF || Local1 != DerefOf (Local0 [0])) { Return (Buffer (1) {}) }
    Local1 = \_SB.INOU.ECRR (0x783)
    If (Local1 > 0xFF || Local1 != DerefOf (Local0 [1])) { Return (Buffer (1) {}) }
    Local1 = \_SB.INOU.ECRR (0x784)
    If (Local1 > 0xFF || Local1 != DerefOf (Local0 [2])) { Return (Buffer (1) {}) }
    Local1 = \_SB.INOU.ECRR (0x741)
    If (Local1 > 0xFF || Local1 != DerefOf (Local0 [51])) { Return (Buffer (1) {}) }
    Local1 = \_SB.INOU.ECRR (0x7C5)
    If (Local1 > 0xFF || Local1 != DerefOf (Local0 [52])) { Return (Buffer (1) {}) }
    Local1 = \_SB.INOU.ECRR (0x7C6)
    If (Local1 > 0xFF || Local1 != DerefOf (Local0 [53])) { Return (Buffer (1) {}) }
    Local1 = \_SB.INOU.ECRR (0x740)
    If (Local1 > 0xFF || Local1 != 0x12) { Return (Buffer (1) {}) }
    Local1 = \_SB.INOU.ECRR (0x78E)
    If (Local1 > 0xFF || Local1 != 0x6C) { Return (Buffer (1) {}) }
    // Tach values can change during a scan. Capture each pair in a short
    // high/low/high window and store only coherent pairs in the snapshot.
    Local1 = \_SB.INOU.ECRR (0x464)
    Local2 = \_SB.INOU.ECRR (0x465)
    Local3 = \_SB.INOU.ECRR (0x464)
    If (Local1 > 0xFF || Local2 > 0xFF || Local3 > 0xFF ||
        Local1 != Local3) { Return (Buffer (1) {}) }
    Local0 [56] = Local1
    Local0 [57] = Local2
    Local1 = \_SB.INOU.ECRR (0x46C)
    Local2 = \_SB.INOU.ECRR (0x46B)
    Local3 = \_SB.INOU.ECRR (0x46C)
    If (Local1 > 0xFF || Local2 > 0xFF || Local3 > 0xFF ||
        Local1 != Local3) { Return (Buffer (1) {}) }
    Local0 [58] = Local1
    Local0 [59] = Local2
    Return (Local0)
}

// Explicit preparation only. The driver checks the live firmware AC guard;
// AML independently verifies CPOK, stable EC bytes, and an off USB trigger.
Method (F1SP, 1, Serialized)
{
    If (!CPOK () || (Arg0 != One)) { Return (Zero) }
    Local0 = \_SB.INOU.ECRR (0x766)
    Local1 = \_SB.INOU.ECRR (0x766)
    Local2 = \_SB.INOU.ECRR (0x766)
    If (Local0 > 0xFF || Local1 > 0xFF || Local2 > 0xFF) { Return (Zero) }
    If (Local0 != Local1 || Local1 != Local2 || (Local0 & 0x02) != Zero) { Return (Zero) }
    Local3 = \_SB.INOU.ECRR (0x767)
    Local4 = \_SB.INOU.ECRR (0x767)
    Local5 = \_SB.INOU.ECRR (0x767)
    If (Local3 > 0xFF || Local4 > 0xFF || Local5 > 0xFF) { Return (Zero) }
    If (Local3 != Local4 || Local4 != Local5 || (Local3 & 0x10) != Zero) { Return (Zero) }
    Local1 = Local3
    Local2 = Local0 | 0x02
    Local3 = \_SB.INOU.ECRR (0x766)
    Local4 = \_SB.INOU.ECRR (0x766)
    Local5 = \_SB.INOU.ECRR (0x766)
    If (Local3 > 0xFF || Local4 > 0xFF || Local5 > 0xFF) { Return (Zero) }
    If (Local3 != Local0 || Local4 != Local0 || Local5 != Local0) { Return (Zero) }
    Local3 = \_SB.INOU.ECRR (0x767)
    Local4 = \_SB.INOU.ECRR (0x767)
    Local5 = \_SB.INOU.ECRR (0x767)
    If (Local3 > 0xFF || Local4 > 0xFF || Local5 > 0xFF) { Return (Zero) }
    If (Local3 != Local1 || Local4 != Local1 || Local5 != Local1 || (Local3 & 0x10) != Zero) { Return (Zero) }
    If (!CPOK ()) { Return (Zero) }
    \_SB.INOU.ECRW (0x766, Local2)
    Local3 = \_SB.INOU.ECRR (0x766)
    Local4 = \_SB.INOU.ECRR (0x766)
    Local5 = \_SB.INOU.ECRR (0x766)
    If (Local3 > 0xFF || Local4 > 0xFF || Local5 > 0xFF) { Return (Zero) }
    If (Local3 != Local2 || Local4 != Local2 || Local5 != Local2) { Return (Zero) }
    Local3 = \_SB.INOU.ECRR (0x767)
    Local4 = \_SB.INOU.ECRR (0x767)
    Local5 = \_SB.INOU.ECRR (0x767)
    If (Local3 > 0xFF || Local4 > 0xFF || Local5 > 0xFF) { Return (Zero) }
    If (Local3 != Local1 || Local4 != Local1 || Local5 != Local1 || (Local3 & 0x10) != Zero) { Return (Zero) }
    Return (One)
}

// Explicit preparation when the user has already configured S5 USB power on.
// Only initializes the OEM support bit; it preserves the requested trigger.
Method (F1SO, 1, Serialized)
{
    If (!CPOK () || (Arg0 != One)) { Return (Zero) }
    Local0 = \_SB.INOU.ECRR (0x766)
    Local1 = \_SB.INOU.ECRR (0x766)
    Local2 = \_SB.INOU.ECRR (0x766)
    If (Local0 > 0xFF || Local1 > 0xFF || Local2 > 0xFF) { Return (Zero) }
    If (Local0 != Local1 || Local1 != Local2 || (Local0 & 0x02) != Zero) { Return (Zero) }
    Local3 = \_SB.INOU.ECRR (0x767)
    Local4 = \_SB.INOU.ECRR (0x767)
    Local5 = \_SB.INOU.ECRR (0x767)
    If (Local3 > 0xFF || Local4 > 0xFF || Local5 > 0xFF) { Return (Zero) }
    If (Local3 != Local4 || Local4 != Local5 || (Local3 & 0x10) == Zero) { Return (Zero) }
    Local1 = Local3
    Local2 = Local0 | 0x02
    Local3 = \_SB.INOU.ECRR (0x766)
    Local4 = \_SB.INOU.ECRR (0x766)
    Local5 = \_SB.INOU.ECRR (0x766)
    If (Local3 > 0xFF || Local4 > 0xFF || Local5 > 0xFF) { Return (Zero) }
    If (Local3 != Local0 || Local4 != Local0 || Local5 != Local0) { Return (Zero) }
    Local3 = \_SB.INOU.ECRR (0x767)
    Local4 = \_SB.INOU.ECRR (0x767)
    Local5 = \_SB.INOU.ECRR (0x767)
    If (Local3 > 0xFF || Local4 > 0xFF || Local5 > 0xFF) { Return (Zero) }
    If (Local3 != Local1 || Local4 != Local1 || Local5 != Local1 || (Local3 & 0x10) == Zero) { Return (Zero) }
    If (!CPOK ()) { Return (Zero) }
    \_SB.INOU.ECRW (0x766, Local2)
    Local3 = \_SB.INOU.ECRR (0x766)
    Local4 = \_SB.INOU.ECRR (0x766)
    Local5 = \_SB.INOU.ECRR (0x766)
    If (Local3 > 0xFF || Local4 > 0xFF || Local5 > 0xFF) { Return (Zero) }
    If (Local3 != Local2 || Local4 != Local2 || Local5 != Local2) { Return (Zero) }
    Local3 = \_SB.INOU.ECRR (0x767)
    Local4 = \_SB.INOU.ECRR (0x767)
    Local5 = \_SB.INOU.ECRR (0x767)
    If (Local3 > 0xFF || Local4 > 0xFF || Local5 > 0xFF) { Return (Zero) }
    If (Local3 != Local1 || Local4 != Local1 || Local5 != Local1 || (Local3 & 0x10) == Zero) { Return (Zero) }
    If (!CPOK ()) { Return (Zero) }
    Return (One)
}

Method (F1TC, 1, Serialized)
{
    If (!CPOK () || (Arg0 < One) || (Arg0 > 2)) { Return (Zero) }
    Local2 = \_SB.INOU.ECRR (0x742)
    If (Local2 > 0xFF || (Local2 & 0x20) == Zero) { Return (Zero) }
    Local0 = \_SB.INOU.ECRR (0x7CC)
    If (Local0 > 0xFF) { Return (Zero) }
    If (Arg0 == 2) { Local0 |= 0x80 } Else { Local0 &= 0x7F }
    \_SB.INOU.ECRW (0x7CC, Local0)
    Local1 = \_SB.INOU.ECRR (0x7CC)
    If (Local1 > 0xFF) { Return (Zero) }
    If (((Local1 & 0x80) != Zero) != (Arg0 == 2)) { Return (Zero) }
    Return (((Local1 & 0x80) >> 7) + One)
}

Method (F1TG, 0, Serialized)
{
    If (!CPOK ()) { Return (0xFFFFFFFF) }
    Local2 = \_SB.INOU.ECRR (0x742)
    If (Local2 > 0xFF || (Local2 & 0x20) == Zero) { Return (0xFFFFFFFF) }
    Local0 = \_SB.INOU.ECRR (0x7CC)
    If (Local0 > 0xFF) { Return (0xFFFFFFFF) }
    Return (((Local0 & 0x80) >> 7) + One)
}

Method (F1BH, 1, Serialized)
{
    If (!CPOK () || (Arg0 > 2)) { Return (Zero) }
    Local0 = \_SB.INOU.ECRR (0x7A6)
    If (Local0 > 0xFF || (Local0 & 0x30) == 0x30) { Return (Zero) }
    Local0 &= 0xCF
    If (Arg0 == One) { Local0 |= 0x10 }
    If (Arg0 == 2) { Local0 |= 0x20 }
    \_SB.INOU.ECRW (0x7A6, Local0)
    Local1 = \_SB.INOU.ECRR (0x7A6)
    If (Local1 > 0xFF || (Local1 & 0x30) == 0x30) { Return (Zero) }
    Local2 = Zero
    If ((Local1 & 0x20) != Zero) { Local2 = 2 }
    ElseIf ((Local1 & 0x10) != Zero) { Local2 = One }
    If (Local2 != Arg0) { Return (Zero) }
    Return (Local2 + One)
}

Method (F1BG, 0, Serialized)
{
    If (!CPOK ()) { Return (0xFFFFFFFF) }
    Local0 = \_SB.INOU.ECRR (0x7A6)
    If (Local0 > 0xFF || (Local0 & 0x30) == 0x30) { Return (0xFFFFFFFF) }
    If ((Local0 & 0x20) != Zero) { Return (2) }
    If ((Local0 & 0x10) != Zero) { Return (One) }
    Return (Zero)
}

Method (F1KB, 1, Serialized)
{
    If (!CPOK () || (Arg0 > 2)) { Return (Zero) }
    Local3 = \_SB.INOU.ECRR (0x78E)
    If (Local3 > 0xFF || (Local3 & 0x20) == Zero) { Return (Zero) }
    Local0 = \_SB.INOU.ECRR (0x78C)
    If (Local0 > 0xFF || ((Local0 >> 5) & 7) > 2) { Return (Zero) }
    // OEM single-color path: bit4 is the level-change strobe; bits5..7 level.
    Local0 |= 0x10
    Local0 &= 0x1F
    Local0 |= (Arg0 << 5)
    \_SB.INOU.ECRW (0x78C, Local0)
    Local1 = \_SB.INOU.ECRR (0x78C)
    If (Local1 > 0xFF) { Return (Zero) }
    Local2 = (Local1 >> 5) & 7
    If (Local2 != Arg0) { Return (Zero) }
    Return (Local2 + One)
}

Method (F1KG, 0, Serialized)
{
    If (!CPOK ()) { Return (0xFFFFFFFF) }
    Local3 = \_SB.INOU.ECRR (0x78E)
    If (Local3 > 0xFF || (Local3 & 0x20) == Zero) { Return (0xFFFFFFFF) }
    Local0 = \_SB.INOU.ECRR (0x78C)
    If (Local0 > 0xFF || ((Local0 >> 5) & 7) > 2) { Return (0xFFFFFFFF) }
    Return ((Local0 >> 5) & 7)
}

Method (F1KP, 1, Serialized)
{
    If (!CPOK () || (Arg0 > One)) { Return (Zero) }
    Local3 = \_SB.INOU.ECRR (0x78E)
    If (Local3 > 0xFF || (Local3 & 0x20) == Zero) { Return (Zero) }
    Local0 = \_SB.INOU.ECRR (0x78C)
    If (Local0 > 0xFF) { Return (Zero) }
    // Bit1 is the independent lamp power state; keep brightness and all other bits.
    If (Arg0 == One) { Local0 &= 0xFD } Else { Local0 |= 0x02 }
    \_SB.INOU.ECRW (0x78C, Local0)
    Local1 = \_SB.INOU.ECRR (0x78C)
    If (Local1 > 0xFF || (((Local1 & 0x02) == Zero) != (Arg0 == One))) { Return (Zero) }
    Local2 = Zero
    If ((Local1 & 0x02) == Zero) { Local2 = One }
    Return (Local2 + One)
}

Method (F1PG, 0, Serialized)
{
    If (!CPOK ()) { Return (0xFFFFFFFF) }
    Local3 = \_SB.INOU.ECRR (0x78E)
    If (Local3 > 0xFF || (Local3 & 0x20) == Zero) { Return (0xFFFFFFFF) }
    Local0 = \_SB.INOU.ECRR (0x78C)
    If (Local0 > 0xFF) { Return (0xFFFFFFFF) }
    If ((Local0 & 0x02) == Zero) { Return (One) }
    Return (Zero)
}
