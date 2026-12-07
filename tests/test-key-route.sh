#!/bin/bash
set -eu
set -o pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
script="$root/app/F1Console.app/Contents/Resources/Diagnostics/Check-Key-Route.command"
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
grep -q 'PROFILE_098=98527c527dbdf7dead5ca694c5bfe085bdeb8e0829be2ba503048066c7ae6406' "$script"
grep -q 'PROFILE_099=567e62105b7199dacaac5c44095bb5889076acc0cf80c6cd47b656ed00fb9dff' "$script"
export fixture="$t/ioreg.out"
ioreg() { cat "$fixture"; }
export -f ioreg

OEM='14375f513533005b220a14704f5344464f5344545e5e5e5e2e414d5730574d4243000a034f53445470004f5344545b220a1470004f534446'
PATCHED='14375f513533005b220a14704f5344464f5344545e5e5e5e2e414d573046354243000a034f53445470004f5344545b220a1470004f534446'
F12='ffff027b00ff00410158653037623d65306665'
RKAE='524b4145'
make_table() {
    perl -e '
        my ($signature, $table_id, $payload_hex) = @ARGV;
        my $payload = pack("H*", $payload_hex);
        my $bytes = pack("H*", $signature) . pack("V", 36 + length($payload)) . chr(2) . chr(0) . "F1    " . pack("H*", $table_id) . pack("V", 1) . "TEST" . pack("V", 1) . $payload;
        substr($bytes, 9, 1) = chr((256 - (unpack("%8C*", $bytes) & 255)) & 255);
        print unpack("H*", $bytes);
    ' "$1" "$2" "$3"
}
make_f1_dsdt() {
    perl -e '
        my ($payload_hex) = @ARGV;
        my $payload = pack("H*", $payload_hex);
        $payload .= "\0" x (313021 - 36 - length($payload));
        my $bytes = "DSDT" . pack("V", 313021) . chr(2) . chr(0) . "F1    " . "OEMDSDT " . pack("V", 1) . "TEST" . pack("V", 1) . $payload;
        substr($bytes, 9, 1) = chr((256 - (unpack("%8C*", $bytes) & 255)) & 255);
        print unpack("H*", $bytes);
    ' "$1"
}

dsdt=$(make_table 44534454 4f454d4453445420 "$OEM")
printf '"DSDT"=<%s>\n' "$dsdt" > "$fixture"
bash "$script" > "$t/stock"
grep -q 'Q53 路由：unknown（有效 DSDT 长度=' "$t/stock"
grep -q 'PwrKey SSDT：unknown' "$t/stock"
grep -q 'F5Prof SSDT：unknown' "$t/stock"
grep -q '不等于未加载' "$t/stock"

oem_dsdt=$(od -An -v -tx1 "$root/../SSDTTime-master/Results/OEM/DSDT.aml" | tr -d '[:space:]')
dsdt=$oem_dsdt
printf '"DSDT"=<%s>\n' "$dsdt" > "$fixture"
bash "$script" > "$t/real-oem"
grep -q 'Q53 路由：stock' "$t/real-oem"

dsdt=$(make_f1_dsdt "$OEM$OEM")
printf '"DSDT"=<%s>\n' "$dsdt" > "$fixture"
bash "$script" > "$t/duplicate-signature"
grep -q 'Q53 路由：conflict/ambiguous' "$t/duplicate-signature"

# Use the actual built A AML files to verify table-ID parsing and trusted hashes.
build_dir=${F1_BUILD_DIR:-"$root/build"}
pwrb=$(od -An -v -tx1 "$build_dir/SSDT-F1-PWRB.aml" | tr -d '[:space:]')
profile=$(od -An -v -tx1 "$build_dir/SSDT-F1-PROFILE.aml" | tr -d '[:space:]')
dsdt=$(printf '%s' "$oem_dsdt" | perl -0777 -e 'my $hex = do { local $/; <STDIN> }; my ($find, $replace) = @ARGV; $hex =~ s/\Q$find\E/$replace/ or die "OEM signature absent\n"; die "replacement not unique\n" if index($hex, $find) >= 0; my $bytes = pack("H*", $hex); substr($bytes, 9, 1) = "\0"; substr($bytes, 9, 1) = chr((-unpack("%8C*", $bytes)) & 255); print unpack("H*", $bytes);' "$OEM" "$PATCHED")
printf '"DSDT"=<%s>\n"SSDT-1"=<%s>\n"SSDT-2"=<%s>\n' "$dsdt" "$pwrb" "$profile" > "$fixture"
bash "$script" > "$t/real-a"
grep -q 'Q53 路由：patched' "$t/real-a"
grep -q 'PwrKey SSDT：唯一有效表；已知 0.9.1 A / 0.9.7 共用哈希' "$t/real-a"
grep -q 'F5Prof SSDT：唯一有效表；已知 0.9.26 至 0.9.27 共用表（RVER 27/CBEG）' "$t/real-a"
grep -q '两表均未见 F12 宏、映射或 RKAE' "$t/real-a"

# A valid synthetic pair exercises the legacy F12 markers; an unmatched handler is partial.
pwrb=$(make_table 53534454 5077724b65790000 "$F12")
profile=$(make_table 53534454 463550726f660000 "$RKAE")
printf '"SSDT-PwrKey"=<%s>\n"SSDT-F5Prof"=<%s>\n' "$pwrb" "$profile" > "$fixture"
bash "$script" > "$t/paired"
grep -q 'F12 双表映射：两表标记成对出现' "$t/paired"

profile=$(make_table 53534454 463550726f660000 '')
printf '"SSDT-PwrKey"=<%s>\n"SSDT-F5Prof"=<%s>\n' "$pwrb" "$profile" > "$fixture"
bash "$script" > "$t/partial"
grep -q '可见标记不成对，可能是部分配置' "$t/partial"

echo 'PASS: mocked route signatures, visibility, valid/duplicate tables, real A AML and partial F12 pair'
