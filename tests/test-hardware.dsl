DefinitionBlock ("", "SSDT", 2, "F1", "HwTest", 1)
{
    External (\_SB.INOU.ECRR, MethodObj)
    External (\_SB.INOU.ECRW, MethodObj)
    Scope (\_SB.F5DG)
    {
        Method (SAFE, 0, Serialized) { Return (One) }
        Method (CPOK, 0, Serialized) { Return (One) }
        #include "../src/Hardware.asl"
    }
}
