// Keep the existing PH4TRX1 power-button mapping. The keyboard accepts just
// one RMCF, so the touchpad chord must share the same macro and map arrays.
DefinitionBlock ("", "SSDT", 2, "F1", "PwrKey", 4)
{
    External (\_SB.PC00.LPCB.PS2K, DeviceObj)
    External (\_SB.PC00.LPCB.EC0, DeviceObj)
    External (\_SB.PC00.LPCB.EC0.XQ79, MethodObj)
    External (\_SB.PC00.LPCB.EC0.XQ7A, MethodObj)
    Scope (\_SB.PC00.LPCB.PS2K) {
        Name (RMCF, Package () { "Keyboard", Package () {
            "MaximumMacroTime", 400000000,
            "Macro Inversion", Package () { Package () {},
                Buffer () {0xFF,0xFF,2,0x5E,0xFF,0xFF,0xFF,0xFF,2,0x5E},
                Buffer () {0xFF,0xFF,2,0x7D,0xFF,0xFF,0,0,2,0x5E,2,0xDE},
                // OEM left Ctrl + left Win + F24 make; ordinary F24 is unchanged.
#ifndef F1_RESTORE_F12
                Buffer () {0xFF,0xFF,2,0x7C,0,0xFF,0,0x41,1,0x76}
#else
                Buffer () {0xFF,0xFF,2,0x7C,0,0xFF,0,0x41,1,0x76},
                Buffer () {0xFF,0xFF,2,0x7B,0,0xFF,0,0x41,1,0x58}
#endif
            },
            "Custom PS2 Map", Package () { Package () {}, "e027=0","e028=0","e07d=e0f0","e07c=e0ff"
#ifdef F1_RESTORE_F12
                ,"e07b=e0fe"
#endif
            }
        } })
        Method (RKA0, 1, Serialized) {
            If (Arg0 && _OSI ("Darwin")) {
                Notify (\_SB.PC00.LPCB.PS2K, 0x011D)
                Notify (\_SB.PC00.LPCB.PS2K, 0x025B)
                Notify (\_SB.PC00.LPCB.PS2K, 0x0310)
                Notify (\_SB.PC00.LPCB.PS2K, 0x02DB)
                Notify (\_SB.PC00.LPCB.PS2K, 0x019D)
            }
        }
    }
    Scope (\_SB.PC00.LPCB.EC0) {
        If (CondRefOf (XQ79) && CondRefOf (XQ7A)) {
            Method (_Q79, 0) {
                If (_OSI ("Darwin")) { Notify (\_SB.PC00.LPCB.PS2K, 0x025E) } Else { XQ79 () }
            }
            Method (_Q7A, 0) {
                If (_OSI ("Darwin")) { Notify (\_SB.PC00.LPCB.PS2K, 0x02DE) } Else { XQ7A () }
            }
        }
    }
}
