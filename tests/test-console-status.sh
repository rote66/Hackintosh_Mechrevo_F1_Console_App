#!/bin/bash
set -eu

root="$(cd "$(dirname "$0")/.." && pwd)"
diag="$root/app/F1Console.app/Contents/Resources/Diagnostics"
source "$diag/Check-Console-Status.command"

shell_files=(
    "$root/build.sh"
    "$diag/Check-Console-Status.command"
    "$diag/Check-Key-Route.command"
    "$root/app/F1Console.app/Contents/Resources/Notifications/Install-Notifications.command"
    "$root/app/F1Console.app/Contents/MacOS/F1Console"
    "$root/app/F1Console.app/Contents/Resources/osd-marker.sh"
)
if ! perl -ne 'if (/\$[A-Za-z_][A-Za-z0-9_]*[\x80-\xff]/) { print "$ARGV:$.: bare shell variable touches UTF-8 text\n"; $bad = 1 } END { exit $bad ? 1 : 0 }' "${shell_files[@]}"; then
    echo 'production shell scripts must brace variables before UTF-8 text' >&2
    exit 1
fi

mock_kext_snapshot='unavailable'
loaded_f1profile_kext_snapshot() { printf '%s\n' "$mock_kext_snapshot"; }
loaded_kext_summary=$(console_loaded_kext_diagnostics)
[[ $loaded_kext_summary == *'kmutil showloaded 与 kextstat 均不可用'* ]] || {
    echo 'missing kext tools must leave loaded identity unconfirmed' >&2; exit 1;
}

mock_kext_snapshot=$(printf '%s\n' \
    kmutil \
    'Index Refs Address            Size       Wired      Name (Version) UUID <Linked Against>' \
    '  123    0 0xffffff7f12345678 0x1000     0x1000     local.mechrevo.F1Profile (0.9.6) 0123456789ABCDEF0123456789ABCDEF <1 2>')
loaded_kext_summary=$(console_loaded_kext_diagnostics)
for expected in \
    '来源=kmutil  bundle=local.mechrevo.F1Profile  version=0.9.6  UUID=0123456789ABCDEF0123456789ABCDEF' \
    '本包预期 kext=0.9.29；本次实际加载版本=0.9.6。'; do
    [[ $loaded_kext_summary == *"$expected"* ]] || { echo "missing loaded kext evidence: $expected" >&2; exit 1; }
done

mock_kext_snapshot=$(printf '%s\n' \
    kextstat \
    'Index Refs Address            Size       Wired      Name (Version) <Linked Against>' \
    '  123    0 0xffffff7f12345678 0x1000     0x1000     local.mechrevo.F1Profile (0.9.6) <1 2>')
loaded_kext_summary=$(console_loaded_kext_diagnostics)
[[ $loaded_kext_summary == *'来源=kextstat  bundle=local.mechrevo.F1Profile  version=0.9.6  UUID=unreported'* \
    && $loaded_kext_summary == *'当前来源未提供可识别 UUID'* ]] || {
    echo 'kextstat version evidence must not fabricate a UUID' >&2; exit 1;
}

mock_kext_snapshot=$(printf '%s\n' \
    kmutil \
    '  123    0 0xffffff7f12345678 0x1000 0x1000 local.mechrevo.F1Profile (0.9.6) 0123456789ABCDEF0123456789ABCDEF <1>' \
    '  124    0 0xffffff7f22345678 0x1000 0x1000 local.mechrevo.F1Profile (0.9.7) FEDCBA9876543210FEDCBA9876543210 <1>')
loaded_kext_summary=$(console_loaded_kext_diagnostics)
[[ $loaded_kext_summary == *'返回 2 条 F1Profile 项；存在重复或矛盾'* \
    && $loaded_kext_summary == *'候选 version=0.9.6'* \
    && $loaded_kext_summary == *'候选 version=0.9.7'* ]] || {
    echo 'duplicate/contradictory loaded kext entries must remain ambiguous' >&2; exit 1;
}

mock_kext_snapshot=$(printf '%s\n' \
    kmutil \
    '  123 0 0xffffff7f12345678 0x1000 0x1000 local.mechrevo.F1Profile (0.9.7) 01234567-89ab-cdef-0123-456789abcdef <1>')
loaded_kext_summary=$(console_loaded_kext_diagnostics)
[[ $loaded_kext_summary == *'version=0.9.7  UUID=0123456789ABCDEF0123456789ABCDEF'* ]] || {
    echo 'indented representative kmutil row and grouped UUID must parse canonically' >&2; exit 1;
}

mock_kext_snapshot=$(printf '%s\n' \
    kmutil \
    '  123 0 0xffffff7f12345678 0x1000 0x1000 local.mechrevo.F1Profile (bad-version) 0123456789ABCDEF0123456789ABCDEF <1>')
loaded_kext_summary=$(console_loaded_kext_diagnostics)
[[ $loaded_kext_summary == *'版本字段格式不可识别'* && $loaded_kext_summary != *'version=bad-version'* ]] || {
    echo 'malformed loaded version must not be claimed as an actual version' >&2; exit 1;
}

minimal_diagnosis=$(console_diagnostics '')
[[ $minimal_diagnosis == *'F1ConsoleColdStart 未发布；缺失不等价于 0。'* ]] || {
    echo 'a report without optional properties must finish under set -e' >&2; exit 1;
}

mock_kext_snapshot=$(printf '%s\n' \
    kmutil \
    '  123 0 0xffffff7f12345678 0x1000 0x1000 local.mechrevo.F1Profile (0.9.8) 0123456789ABCDEF0123456789ABCDEF <1>')
main_failure_summary=$(
    console_status_report() { return 23; }
    console_live_hardware_diagnostics() { echo live-final-diagnostic; }
    main
)
[[ $main_failure_summary == *'来源=kmutil  bundle=local.mechrevo.F1Profile  version=0.9.8'* \
    && $main_failure_summary == *'通知助手 --status 报告失败（exit=23）'* \
    && $main_failure_summary == *'live-final-diagnostic'* ]] || {
    echo 'nonzero status helper must still reach the final independent diagnostic' >&2; exit 1;
}

gmng='003C3C363C4146494B4D4F51FFFFFFFFFFFFFF2D394042484A4C4E50FFFFFFFFFFFF00323C4664788CA0AAC8C8C8C8C8C8C8'
observed="${gmng:0:2}0000${gmng:6}"
initial="126C000004${observed}0400002201"
verified="126C000004${gmng}0400002201"
armed="126C010004${gmng}0401002201"
make_report() {
    printf '只读驱动与 OSD 状态；没有按键、等待或写入。\n版本标记=%s   状态=unrecognized-image-or-controls   回执=0:ready\n控制台 ABI=%s   控制台能力=performance:0,1,2;zen_db:20,30,40   硬件能力=%s\n%s\n"F1ConsoleHardwareCapabilities" = "%s"\n"F1ConsoleAcAutoPower" = 0\n%s\n"F1InitialA" = "%s"\n"F1InitialB" = "%s"\n"F1InitialRKBC" = "%s"\n"F1Verified" = "%s"\n"F1Armed" = "%s"\n' "${3:-resident-v3,console-v1}" "${4:-1}" "${8:-ec:14}" "${5:-}" "${8:-ec:14}" "${7:-}" "$1" "$2" "${6:-1200006C00000000363CC800}" "$verified" "$armed"
}

sample=$(make_report "$initial" "$initial")
[[ $(console_diagnostics "${sample/unrecognized-image-or-controls/checking-power-transition}") == *'不必重新按键或插回电源'* ]]
[[ $(console_diagnostics "${sample/unrecognized-image-or-controls/checking-fan-transition}") == *'确认已达到目标就不再写入'* ]]
[[ $(console_diagnostics "${sample/unrecognized-image-or-controls/switch-interrupted-waiting-ac}") == *'接回电源后将核对现场'* ]]
[[ $(console_diagnostics "${sample/unrecognized-image-or-controls/recovering-console-profile}") == *'无需切回原供电'* ]]
[[ $(console_diagnostics "${sample/unrecognized-image-or-controls/checking-sleep-restore}") == *'不重放睡前按键'* ]]
[[ $(console_diagnostics "${sample/unrecognized-image-or-controls/switch-interrupted-waiting-battery}") == *'恢复电池供电后将核对现场'* ]]
[[ $(console_diagnostics "${sample/unrecognized-image-or-controls/switch-failed-unconfirmed}") == *'不属于这次失败的切换'* ]]

run_full_utf8_report() {
    local locale=$1 output shell=${BASH:-/bin/bash}
    output=$(LC_ALL="$locale" "$shell" -c '
        set -eu
        source "$1"
        loaded_f1profile_kext_snapshot() { printf "unavailable\\n"; }
        fixture_oem_profile="A0$(printf '00%.0s' {1..50})"
        fixture_oem_snapshot=$(printf '%s0010003C3C0B750B28' "$fixture_oem_profile")
        console_status_report() {
            printf "%s\\n" \
                "只读驱动与 OSD 状态；没有按键、等待或写入。" \
                "版本标记=resident-v3,console-v1 状态=armed 回执=0:ready" \
                "控制台 ABI=1 控制台能力=preset:0,1 硬件能力=ec:0" \
                "\"F1ConsoleOEMSampleStatus\" = \"unavailable\"" \
                "\"F1ConsoleOEMProfileRaw\" = \"$fixture_oem_profile\"" \
                "\"F1ConsoleOEMSnapshotRaw\" = \"$fixture_oem_snapshot\"" \
                "\"F1ConsoleHardwareCapabilities\" = \"ec:0\"" \
                "\"F1ConsoleAcAutoPower\" = 0"
        }
        live_f1profile_snapshot() {
            printf "%s\\n" \
                "+-o F1Profile  <class F1Profile, id 0x1>" \
                "  \"F1ConsoleVersion\" = 1" \
                "  \"F1ConsoleFirmwareReaderVersion\" = 1" \
                "  \"F1ConsoleFirmwarePowerMode\" = 0" \
                "  \"F1ConsoleFirmwarePowerModeReadStatus\" = \"known-0\"" \
                "  \"F1ConsoleHardwareCapabilities\" = \"ec:0\"" \
                "  \"F1ConsoleAcAutoPower\" = 0" \
                "  \"F1ConsoleUsbS5Configured\" = 0" \
                "  \"F1ConsoleFanProtectionRecovery\" = \"verified\"" \
                "  \"F1ConsoleOEMSampleStatus\" = \"sampled\"" \
                "  \"F1ConsoleOEMCurveMatch\" = \"office\"" \
                "  \"F1ConsoleOEMFanSelector\" = 224" \
                "  \"F1ConsoleOEMPL1\" = 99" \
                "  \"F1ConsoleOEMPL2\" = 88" \
                "  \"F1ConsoleOEMTableEnabled\" = 0" \
                "  \"F1ConsoleOEMProfileRaw\" = \"$fixture_oem_profile\"" \
                "  \"F1ConsoleOEMSnapshotRaw\" = \"$fixture_oem_snapshot\"" \
                "  \"F1ConsoleOEMControlGate\" = 0" \
                "  \"F1ConsoleOEMProtectionControl\" = 0" \
                "  \"F1ConsoleOEMTableControl\" = 0" \
                "  \"F1ConsoleOEMFanAlert\" = 0" \
                "  \"F1ConsoleOEMCpuFanDuty\" = 1" \
                "  \"F1ConsoleOEMGpuFanDuty\" = 2" \
                "  \"F1ConsoleOEMCpuFanRpm\" = 9999" \
                "  \"F1ConsoleOEMGpuFanRpm\" = 9998"
        }
        main
    ' _ "$diag/Check-Console-Status.command") || return 1
    local last_line=${output##*$'\n'}
    last_line=${last_line%$'\n'}
    [[ $output == *'只读驱动与 OSD 状态；没有按键、等待或写入。'* \
        && $output == *'USB S5 未获驱动能力声明（ec:0）：F1CP 能力位'* \
        && $output == *'BIOS PowerMode=0 (Office)  read=known-0'* \
        && $output == *'"F1ConsoleOEMSampleStatus" = "unavailable"'*'"F1ConsoleOEMProfileRaw" = "A0'*'F1ConsoleOEMSampleStatus=sampled'* \
        && $output == *'F1ConsoleOEMProfileRaw=A0'*'mirror=matches)'* \
        && $output == *'F1ConsoleOEMSampleStatus=sampled'* \
        && $output == *'F1OC raw bytes: selector=0xA0 PL1=0x00 PL2=0x00'* \
        && $output == *'F1ConsoleOEMSnapshotRaw=A0'*'0010003C3C0B750B28 (60 bytes from one F1OC call)'* \
        && $output == *'OEM duty CPU channel=30% (OEM duty byte / 2)  GPU channel=30%'* \
        && $output == *'RPM CPU channel=2933 RPM (bytes 0x464/0x465)  GPU channel=2856 RPM'* \
        && $output == *'GPU channel 不代表单独的物理 GPU 风扇'* \
        && $output == *'OEM control gate EC 0x741 raw=0  protection bypass EC 0x7C5 raw=16 (bit4=1)  table/override control EC 0x7C6 raw=0  fan alert=0 (gate bit5)'* \
        && $output == *'OEM reference identity=office (typed reference identity; profile prefix matches; not an applied preset)  custom-table enabled=0 (bit 2 of EC 0x7C6)'* \
        && $output == *'OEM selector=160 (raw EC 0x751)  PL1=0 (raw EC 0x783)  PL2=0 (raw EC 0x784)'* \
        && $output == *'F1ConsoleFanProtectionRecovery=verified (protection bit clear and strict context re-proven; not equivalent to resident gate armed or a preset applied)'* \
        && $output == *'EC capability=ec:0  USB S5=missing / unknown  AC auto-power=0 (off)'* \
        && $output == *'EC USB trigger=0 (configured off)'* \
        && $output != *'9999 RPM'* && $output != *'9998 RPM'* \
        && $output == *'独立 OEM F1OC 只读快照（不是通知助手报告或已应用档位）'* \
        && $last_line == 'ec:0 可由 F1CP 能力检查提前返回；它只表示驱动没有发布 EC 控制能力。本报告未读取 EC 0x766，不能归因为其低位已清零，也不能据此断定 EC 不存在。' ]] || {
        echo "full status output failed under locale $locale" >&2
        printf 'last line: %q\n' "$last_line" >&2
        printf '%s\\n' "$output" >&2
        return 1
    }
}

run_full_utf8_report C
utf8_locale=$(locale -a 2>/dev/null | awk 'tolower($0) ~ /utf.?8/ { print; exit }')
if [[ -n $utf8_locale ]]; then
    run_full_utf8_report "$utf8_locale"
else
    echo 'SKIP: no UTF-8 locale available for the shell expansion regression'
fi

missing_oem_fields=$(console_oem_sample_diagnostics $'"F1ConsoleOEMSampleStatus" = "sampled"\n"F1ConsoleOEMSnapshotRaw" = "'"$(printf 'AA%.0s' {1..60})"$'"')
[[ $missing_oem_fields == *'F1ConsoleOEMSampleStatus=sampled'* \
    && $missing_oem_fields == *'F1ConsoleOEMProfileRaw=AAAAAAAA'*'mirror=missing)'* \
    && $missing_oem_fields == *'F1ConsoleOEMSnapshotRaw=AAAAAAAA'*' (60 bytes from one F1OC call)'* \
    && $missing_oem_fields == *'OEM control gate EC 0x741 raw=170  protection bypass EC 0x7C5 raw=170 (bit4=0)  table/override control EC 0x7C6 raw=170  fan alert=1 (gate bit5)'* \
    && $missing_oem_fields == *'F1ConsoleFanProtectionRecovery=unreported (property absent; not equivalent to idle)'* \
    && $missing_oem_fields == *'OEM reference identity=unreported (profile-prefix mirror absent)  custom-table enabled=0 (bit 2 of EC 0x7C6)'* \
    && $missing_oem_fields == *'OEM selector=170 (raw EC 0x751)  PL1=170 (raw EC 0x783)  PL2=170 (raw EC 0x784)'* \
    && $missing_oem_fields == *'OEM duty CPU channel=85% (OEM duty byte / 2)  GPU channel=85%'* \
    && $missing_oem_fields == *'RPM CPU channel=43690 RPM (bytes 0x464/0x465)  GPU channel=43690 RPM (bytes 0x46C/0x46B)'* ]] || {
    echo 'missing OEM scalar mirrors must not hide or replace fields in the valid snapshot' >&2
    printf '%s\n' "$missing_oem_fields" >&2
    exit 1
}
zero_oem_fields=$(console_oem_sample_diagnostics $'"F1ConsoleOEMSampleStatus" = "sampled"\n"F1ConsoleOEMSnapshotRaw" = "'"$(printf '00%.0s' {1..60})"'"')
[[ $zero_oem_fields == *'OEM control gate EC 0x741 raw=0  protection bypass EC 0x7C5 raw=0 (bit4=0)  table/override control EC 0x7C6 raw=0  fan alert=0'* \
    && $zero_oem_fields == *'OEM reference identity=unreported (profile-prefix mirror absent)  custom-table enabled=0'* \
    && $zero_oem_fields == *'OEM selector=0 (raw EC 0x751)  PL1=0 (raw EC 0x783)  PL2=0 (raw EC 0x784)'* \
    && $zero_oem_fields == *'OEM duty CPU channel=0% (OEM duty byte / 2)  GPU channel=0%'* \
    && $zero_oem_fields == *'RPM CPU channel=0 RPM (bytes 0x464/0x465)  GPU channel=0 RPM (bytes 0x46C/0x46B)'* ]] || {
    echo 'valid all-zero snapshot bytes must decode as zero despite absent scalar mirrors' >&2; exit 1;
}
contradictory_oem_identity=$(console_oem_sample_diagnostics $'"F1ConsoleOEMSampleStatus" = "sampled"\n"F1ConsoleOEMSnapshotRaw" = "'"$(printf '00%.0s' {1..60})"$'"\n"F1ConsoleOEMProfileRaw" = "'"$(printf 'FF%.0s' {1..51})"$'"\n"F1ConsoleOEMCurveMatch" = "gaming"')
[[ $contradictory_oem_identity == *'OEM reference identity=unreported (profile-prefix mirror mismatch)'* \
    && $contradictory_oem_identity != *'reference identity=gaming'* ]] || {
    echo 'typed curve identity must be withheld when its profile-prefix mirror contradicts the snapshot' >&2; exit 1;
}
unavailable_oem_fields=$(console_oem_sample_diagnostics $'"F1ConsoleOEMSampleStatus" = "unavailable"\n"F1ConsoleOEMProfileRaw" = "A00102AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"\n"F1ConsoleOEMSnapshotRaw" = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"\n"F1ConsoleOEMCpuFanDuty" = 99')
[[ $unavailable_oem_fields == *'F1ConsoleOEMSampleStatus=unavailable'* \
    && $unavailable_oem_fields == *'OEM 原始读数暂不显示'* \
    && $unavailable_oem_fields != *'F1ConsoleOEMProfileRaw='* \
    && $unavailable_oem_fields != *'99%'* ]] || {
    echo 'an unavailable OEM sample must not report stale or zero-valued fields' >&2; exit 1;
}
for missing_snapshot in '' 'not-hex'; do
    if [[ -z $missing_snapshot ]]; then
        invalid_snapshot_report=$'"F1ConsoleOEMSampleStatus" = "sampled"\n"F1ConsoleOEMCpuFanDuty" = 99'
        expected_snapshot='F1ConsoleOEMSnapshotRaw=unreported'
    else
        invalid_snapshot_report=$'"F1ConsoleOEMSampleStatus" = "sampled"\n"F1ConsoleOEMSnapshotRaw" = "not-hex"\n"F1ConsoleOEMCpuFanDuty" = 99'
        expected_snapshot='F1ConsoleOEMSnapshotRaw=invalid'
    fi
    invalid_snapshot_output=$(console_oem_sample_diagnostics "$invalid_snapshot_report")
    [[ $invalid_snapshot_output == *"$expected_snapshot"* \
        && $invalid_snapshot_output == *'OEM 解码字段暂不显示'* \
        && $invalid_snapshot_output != *'99%'* ]] || {
        echo 'sampled OEM fields without one valid full snapshot must remain withheld' >&2; exit 1;
    }
done
for transition_status in sleeping sampling; do
    transitioning_oem_fields=$(console_oem_sample_diagnostics $'"F1ConsoleOEMSampleStatus" = "'"$transition_status"$'"\n"F1ConsoleOEMFanAlert" = 1\n"F1ConsoleOEMGpuFanRpm" = 4321')
    [[ $transitioning_oem_fields == *"F1ConsoleOEMSampleStatus=$transition_status"* \
        && $transitioning_oem_fields == *'OEM 原始读数暂不显示'* \
        && $transitioning_oem_fields != *'fan alert=1'* \
        && $transitioning_oem_fields != *'4321 RPM'* ]] || {
        echo "$transition_status OEM sample must not expose transitional metrics" >&2; exit 1;
    }
done
for unavailable_status in unreported invalid; do
    if [[ $unavailable_status == unreported ]]; then
        status_report=$'"F1ConsoleOEMFanAlert" = 1\n"F1ConsoleOEMCpuFanDuty" = 99'
        expected_status='F1ConsoleOEMSampleStatus=unreported (property absent; not equivalent to unavailable)'
    else
        status_report=$'"F1ConsoleOEMSampleStatus" = "future-state"\n"F1ConsoleOEMFanAlert" = 1\n"F1ConsoleOEMCpuFanDuty" = 99'
        expected_status='F1ConsoleOEMSampleStatus=invalid (future-state)'
    fi
    unknown_status_output=$(console_oem_sample_diagnostics "$status_report")
    [[ $unknown_status_output == *"$expected_status"* \
        && $unknown_status_output == *'OEM 原始读数暂不显示'* \
        && $unknown_status_output != *'fan alert=1'* \
        && $unknown_status_output != *'99%'* ]] || {
        echo "$unavailable_status OEM sample state must not expose metrics" >&2; exit 1;
    }
done

observed_a0_1e_28='126C011000A01E2800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000012201'
observed_a0_1e_28_mark='1201A06C1E28280000000000'
reported_sample=$(make_report "$observed_a0_1e_28" "$observed_a0_1e_28" resident-v3,console-v1 1 \
    $'"F1ConsoleFirmwarePowerMode" = 0\n"F1ConsoleFirmwarePowerModeReadStatus" = "known-0"' \
    "$observed_a0_1e_28_mark" '' ec:0)
reported_sample_diagnosis=$(console_diagnostics "$reported_sample")
[[ $(console_diagnostics "${reported_sample/unrecognized-image-or-controls/blank-curve-no-restorable-power-pair}") == *'驱动已识别空曲线。采样时两项功耗没有匹配同一个原厂档位'* ]]
default80_boot='126C01000080000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000012201'
default80_wake="${default80_boot%01}00"
default80_report=$(make_report "$default80_wake" "$default80_wake" resident-v3,console-v1 1 \
    "$(printf '"F1BootScan" = "%s"\n"F1WakeScan" = "%s"' "$default80_boot" "$default80_wake")" \
    1201806C0000000000000000)
default80_old=$(console_diagnostics "${default80_report/unrecognized-image-or-controls/blank-curve-no-restorable-power-pair}")
[[ $default80_old == *'启动时已是该空表'* && $default80_old == *'0:ready 是通知初值'* && $default80_old == *'RVER 28'* ]]
default80_ready="${default80_report/unrecognized-image-or-controls/cold-start-ready}"$'\n"F1ConsoleColdStart" = 1'
[[ $(console_diagnostics "$default80_ready") == *'可按需借用原控制门'* ]]
[[ $(console_diagnostics "${default80_ready/%= 1/= \"1\"}") != *'可按需借用原控制门'* ]]
[[ $(console_diagnostics "${default80_ready/F1BootScan/absent}") != *'启动时已是该空表'* ]]
[[ $(console_diagnostics "${default80_ready/1201806C/1201806D}") != *'80/00/00 空表'* ]]
zen_ready_report="${reported_sample/unrecognized-image-or-controls/cold-start-ready}"$'\n"F1ConsoleColdStart" = 1'
[[ $(console_diagnostics "$zen_ready_report") == *'不是已应用 30 dB'* ]]
[[ $(console_diagnostics "${zen_ready_report/%= 1/= \"1\"}") != *'不是已应用 30 dB'* ]]
for expected in \
    'F1InitialA/B 是 resident 最近一次扫描取得的稳定 60 字节捕获，不是当前 EC 现场读取' \
    '该次捕获字节含 EC 0x741 gate=0x01、EC 0x7C5=0x10' \
    '0x7C5 bit 4 是 OEM 跳过异常保护的 bypass 控制位，不表示已发生风扇故障。' \
    'F1InitialA/B 与 MARK 不能替代下方 OEM 独立采样；若相关读回尚未发布，不能推断此刻状态。' \
    '曲线以 A0/1E/28 开始，其余字节为 0；这不是已识别 preset，也不是 emptyA0' \
    'USB S5 未获驱动能力声明（ec:0）' \
    'USB S5 开关状态仍未知，因此不能据此启用接电自动开机' \
    'ec:0 是驱动发布的能力掩码，可能因 F1CP 能力检查提前返回' \
    'EFI BIOS PowerMode 读回=0，状态=known-0' \
    '本次曲线捕获或 F1PR 恢复状态'; do
    [[ $reported_sample_diagnosis == *"$expected"* ]] || { echo "missing observed-sample diagnostic: $expected" >&2; exit 1; }
done
[[ $reported_sample_diagnosis != *'F1ConsoleColdStart=1（驱动已发布'* \
    && $reported_sample_diagnosis != *'可安全启用接电自动开机'* ]] || {
    echo 'the observed sample must not imply lease eligibility or authorize AC auto-power' >&2; exit 1;
}
mutated_image_report=${reported_sample//126C011000A01E28/126C011000A01E29}
mutated_image_report=${mutated_image_report//1201A06C1E28280000000000/1201A06C1E29290000000000}
if console_diagnostics "$mutated_image_report" | grep -q '捕获的 50 字节曲线以 A0/1E/28'; then
    echo 'a different A0-prefixed image with a matching MARK must not pass the exact fixture interpretation' >&2; exit 1;
fi
if console_diagnostics "${reported_sample/126C011000A01E28/126C001000A01E28}" | grep -q '捕获时 EC 0x741 gate='; then
    echo 'an A/B mismatch must not pass the stable capture interpretation' >&2; exit 1;
fi
if console_diagnostics "${reported_sample/1201A06C1E28280000000000/1201A06C1E28280100000000}" | grep -q '捕获时 EC 0x741 gate='; then
    echo 'a MARK mismatch must suppress capture byte interpretation' >&2; exit 1;
fi
if console_diagnostics "${reported_sample//126C011000A01E28/126C010100A01E28}" | grep -q '捕获的 50 字节曲线以 A0/1E/28'; then
    echo 'a different 0x7C5 byte must not match the exact protected capture fixture' >&2; exit 1;
fi
if console_diagnostics "${reported_sample//0000012201/0000012200}" | grep -q '捕获的 50 字节曲线以 A0/1E/28'; then
    echo 'a one-byte context tail mutation must not match the exact capture fixture' >&2; exit 1;
fi
malformed_report=$(make_report "${observed_a0_1e_28%?}GG" "${observed_a0_1e_28%?}GG" resident-v3,console-v1 1 '' "$observed_a0_1e_28_mark" '' ec:0)
if console_diagnostics "$malformed_report" | grep -q '捕获时 EC 0x741 gate='; then
    echo 'malformed hexadecimal context must not pass capture interpretation' >&2; exit 1;
fi

report=$(make_report "$initial" "$initial")
diagnosis=$(console_diagnostics "$report")

for expected in \
    'EC 0x766 bit 1' \
    '不构成 USB S5 互斥阻挡' \
    'USB S5 开关状态仍未知，因此不能据此启用接电自动开机' \
    '读到 00/00，已知值 3C/3C' \
    'Session::mode 要求完整 50 字节精确匹配' \
    '最近一次 EC 采样属于 Game Mode（性能模式）；具体子档位未确认。' \
    '没有提供写入来源证据' \
    '0:ready 是服务启动初值'
do
    [[ $diagnosis == *"$expected"* ]] || { echo "missing diagnostic: $expected" >&2; exit 1; }
done

if console_diagnostics "$(make_report "$initial" "$initial" resident-v3,console-v1 未发布)" | grep -q '最近一次 EC 采样属于 Game Mode'; then
    echo 'family evidence requires console ABI 1' >&2
    exit 1
fi
if console_diagnostics "$(make_report "$initial" "$initial" resident-v3 1)" | grep -q '最近一次 EC 采样属于 Game Mode'; then
    echo 'family evidence requires resident-v3/console-v1' >&2
    exit 1
fi
if console_diagnostics "$(make_report "$initial" "$initial" resident-v3,console-v1 1 '"F1ConsoleZenDb" = 30')" | grep -q '最近一次 EC 采样属于 Game Mode'; then
    echo 'conflicting typed zen readback must suppress scan-family inference' >&2
    exit 1
fi
if console_diagnostics "$(make_report "$initial" "$initial" resident-v3,console-v1 1 '' 1200006C00000000363CC900)" | grep -q '最近一次 EC 采样属于 Game Mode'; then
    echo 'a mismatched InitialRKBC marker must suppress scan-family inference' >&2
    exit 1
fi
if ! console_diagnostics "$(make_report "$initial" "$initial" resident-v3,console-v1 1 '' 12AA00BB00CC00DD36EEC8FF)" | grep -q '最近一次 EC 采样属于 Game Mode'; then
    echo 'RKBC high bytes may vary when all six low bytes match' >&2
    exit 1
fi
if console_diagnostics "$(make_report "$initial" "$initial" resident-v3,console-v1 1 '' 12AA00BB00CC00DD36EEC8GG)" | grep -q '最近一次 EC 采样属于 Game Mode'; then
    echo 'RKBC marker must contain only hexadecimal bytes' >&2
    exit 1
fi

if console_diagnostics "$(make_report "$initial" "$verified")" | grep -q '已知值 3C/3C'; then
    echo 'unstable initial samples must not trigger the exact-image diagnosis' >&2
    exit 1
fi
if console_diagnostics "$(make_report "$verified" "$verified")" | grep -q '已知值 3C/3C'; then
    echo 'an exact GMNG image must not trigger the mismatch diagnosis' >&2
    exit 1
fi

known_cold_context='126C010000803C3C00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000012201'
known_cold_mark='1201806C3C3C3C0000000000'
wake_sample=${known_cold_context/126C01000080/126C010000A0}
wake_report=$(make_report "$wake_sample" "$wake_sample" resident-v3,console-v1 1 '' '1201A06C3C3C3C0000000000')
[[ $(console_diagnostics "$wake_report") == *'匹配 A0/3C/3C 空表'* ]]
[[ $(console_diagnostics "${wake_report/1201A06C/1201006C}") != *'匹配 A0/3C/3C 空表'* ]]
legacy_cold_report=$(console_diagnostics "$(make_report "$known_cold_context" "$known_cold_context" resident-v2 1 '' "$known_cold_mark")")
for expected in \
    'F1ConsoleColdStart 未发布；缺失不等价于 0。' \
    'F1InitialA/B 与已知旧驱动捕获样本完全相同：相等的 60 字节上下文和匹配的 12 字节 MARK。' \
    '样本本身不证明当前冷启动请求能力，不授权写入，也不能证明风扇实际运行或供电。'; do
    [[ $legacy_cold_report == *"$expected"* ]] || { echo "missing legacy cold-start diagnostic: $expected" >&2; exit 1; }
done

known_cold_003c_context="${known_cold_context/126C01000080/126C01000000}"
legacy_003c_report=$(make_report "$known_cold_003c_context" "$known_cold_003c_context" resident-v2 1 '' '1201006C3C3C3C0000000000')
legacy_003c_diagnosis=$(console_diagnostics "$legacy_003c_report")
[[ $legacy_003c_diagnosis == *'完全匹配 00/3C 冷启动捕获形状'* \
    && $legacy_003c_diagnosis == *'不证明已加载 kext 版本或当前请求能力'* \
    && $legacy_003c_diagnosis == *'F1ConsoleColdStart 未发布；缺失不等价于 0。'* \
    && $legacy_003c_diagnosis != *'F1ConsoleColdStart=1（驱动已发布'* ]] || {
    echo '00/3C shape evidence must remain distinct from the typed cold-start token' >&2; exit 1;
}
if console_diagnostics "${legacy_003c_report/1201006C/1200006C}" | grep -q '完全匹配 00/3C 冷启动捕获形状'; then
    echo 'a mismatched RKBC must not match the 00/3C capture signature' >&2; exit 1;
fi
zero_cold_report=$(console_diagnostics "$(make_report "$known_cold_context" "$known_cold_context" resident-v2 1 '' "$known_cold_mark" '"F1ConsoleColdStart" = 0')")
if [[ $zero_cold_report == *'F1ConsoleColdStart 未发布'* || $zero_cold_report != *'F1ConsoleColdStart=0（当前无冷启动借用会话能力；普通会话是否就绪请看驱动状态）。'* ]]; then
    echo 'cold-start zero must remain distinct from a missing property' >&2
    exit 1
fi
eligible_cold_report=$(console_diagnostics "$(make_report "$known_cold_context" "$known_cold_context" resident-v2 1 '' "$known_cold_mark" '"F1ConsoleColdStart" = 1')")
[[ $eligible_cold_report == *'F1ConsoleColdStart=1（驱动已发布冷启动借用会话能力；本只读报告不执行写入）。'* \
    && $eligible_cold_report == *'样本本身不证明当前冷启动请求能力，不授权写入'* ]] || {
    echo 'eligible token and legacy captured bytes must remain separate read-only evidence' >&2; exit 1;
}

observed_a0='126C000000A0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002201'
a0_report=$(make_report "$observed_a0" "$observed_a0" resident-v3,console-v1 1 '' 1200A06C0000000000000000 '"F1ConsoleColdStart" = 0')
[[ $(console_diagnostics "$a0_report") == *'当前驱动未接管。'* ]]
[[ $(console_diagnostics "${a0_report/unrecognized-image-or-controls/armed}"$'\n"F1ConsoleProfileEntry" = "emptyA0"') == *'驱动已报告 armed / emptyA0'* ]]
[[ $(console_diagnostics "${a0_report/1200A06C/1201A06C}") != *'与已知的 AC 空表 A0 起点完全匹配'* ]]
dc_a0="${observed_a0%01}00"
dc_report=$(make_report "$dc_a0" "$dc_a0" resident-v3,console-v1 1 '' 1200A06C0000000000000000 '"F1ConsoleColdStart" = 0')
dc_summary=$(console_diagnostics "$dc_report")
[[ $dc_summary == *'匹配电池空表 A0'* && $dc_summary == *'当前驱动未接管'* && $dc_summary != *'驱动已报告 armed'* ]]
[[ $(console_diagnostics "${dc_report/unrecognized-image-or-controls/armed}"$'\n"F1ConsoleProfileEntry" = "emptyA0"') == *'驱动已报告 armed / emptyA0'* ]]
[[ $(console_diagnostics "${dc_report/1200A06C/1200A06D}") != *'匹配电池空表 A0'* ]]
[[ $(console_diagnostics "${dc_report/$dc_a0/$observed_a0}") != *'匹配电池空表 A0'* ]]

mock_snapshot=$(printf '%s\n' \
    '+-o F1Profile  <class F1Profile, id 0x1>' \
    '  "F1Capabilities" = "resident-v3,console-v1"' \
    '  "F1ConsoleVersion" = 1' \
    '  "F1ConsoleColdStart" = 0' \
    '  "F1ConsoleHotkeyFirmwareSyncSequence" = 12' \
    '  "F1ConsoleHotkeyFirmwareSyncTarget" = 1' \
    '  "F1ConsoleHotkeyFirmwareSyncStatus" = "verified"' \
    '  "F1ConsoleHotkeyFirmwareSyncReason" = "efi-written"' \
    '  "F1ConsoleFirmwareReaderVersion" = 1' \
    '  "F1ConsoleFirmwarePowerMode" = 2' \
    '  "F1ConsoleFirmwarePowerModeReadStatus" = "known-2"' \
    '  "F1ConsoleHardwareCapabilities" = "ec:14"' \
    '  "F1ConsoleUsbS5Configured" = 0' \
    '  "F1ConsoleRuntimeModeSelector" = 160' \
    '  "F1ConsoleRuntimeModeFamily" = 0' \
    '  "F1ConsoleTelemetryStatus" = "stable"' \
    '  "F1ConsoleUsbS5PrepareReady" = 1' \
    '  "F1ConsoleUsbS5PrepareReason" = "ready"' \
    '  "F1ConsoleUsbS5PrepareOnReady" = 0' \
    '  "F1ConsoleUsbS5PrepareOnReason" = "usb-not-configured"' \
    '  "F1ConsolePresetRequest" = 7' \
    '  "F1ConsolePresetTarget" = 4' \
    '  "F1ConsolePresetStatus" = "applied"' \
    '  "F1ConsoleCapabilities" = "zen_db:20,30,40;performance:0,1,2;preset:0,1,2,3,4,5"' \
    '  "F1ConsoleAcAutoPower" = 0')
live_f1profile_snapshot() { printf '%s\n' "$mock_snapshot"; }
live_summary=$(console_live_hardware_diagnostics)
for expected in \
    'F1Profile 硬件回读（只读）' \
    '驱动标记=resident-v3,console-v1  Console ABI=1  EFI 只读 reader=1' \
    'BIOS PowerMode=2 (Turbo)  read=known-2' \
    'cold-start capture capability=0 (cold-start lease unavailable; ordinary acquisition independent)' \
    'physical Fn+F5 OEM PowerMode receipt sequence=12  target=1 (Game)  status=verified  reason=efi-written' \
    '最近一次已接受 Fn+F5 对应的 OEM PowerMode 目标值已读回确认' \
    'EC capability=ec:14  USB S5=missing / unknown  AC auto-power=0 (off)' \
    'EC USB trigger=0 (configured off)  runtime selector=160  family=0 (Office)  telemetry=stable' \
    'USB S5 prepare ready=1  reason=ready' \
    'USB S5 configured-on prepare ready=0  reason=usb-not-configured' \
    'preset receipt request=7  target=4  status=applied  capabilities=zen_db:20,30,40;performance:0,1,2;preset:0,1,2,3,4,5' \
    'OEM MR Control Center 会在 Enable/Resume 设置 EC 0x766 bit 0/1' \
    '本报告没有写入 EC 或 EFI'
do
    [[ $live_summary == *"$expected"* ]] || { echo "missing live snapshot diagnostic: $expected" >&2; exit 1; }
done

mock_snapshot=$(printf '%s\n' \
    '+-o F1Profile  <class F1Profile, id 0x1>' \
    '  "F1ConsoleVersion" = 1' \
    '  "F1ConsoleColdStart" = 1' \
    '  "F1ConsoleHardwareCapabilities" = "ec:14"' \
    '  "F1ConsoleUsbS5Configured" = 1' \
    '  "F1ConsoleUsbS5PrepareOnReady" = 1' \
    '  "F1ConsoleUsbS5PrepareOnReason" = "ready"' \
    '  "F1ConsoleAcAutoPower" = 0')
configured_on_summary=$(console_live_hardware_diagnostics)
for expected in \
    'cold-start capture capability=1 (cold-start lease available)' \
    'EC capability=ec:14  USB S5=missing / unknown  AC auto-power=0 (off)' \
    'EC USB trigger=1 (configured on)' \
    'USB S5 configured-on prepare ready=1  reason=ready' \
    'EC 0x767[4]=1 是已配置开启的证据。' \
    'ec:14 表示当前驱动没有已初始化 USB S5 控制能力' \
    '不能确认实际供电'; do
    [[ $configured_on_summary == *"$expected"* ]] || { echo "missing configured-on diagnostic: $expected" >&2; exit 1; }
done

mock_snapshot=$(printf '%s\n' \
    '+-o F1Profile  <class F1Profile, id 0x1>' \
    '  "F1ConsoleHardwareCapabilities" = "ec:0"' \
    '  "F1ConsoleUsbS5Configured" = 1' \
    '  "F1ConsoleAcAutoPower" = 0')
configured_on_ec_zero_summary=$(console_live_hardware_diagnostics)
[[ $configured_on_ec_zero_summary == *'ec:0 表示驱动未发布 EC 控制能力'* \
    && $configured_on_ec_zero_summary == *'不能据此判断 EC 0x766 低位'* \
    && $configured_on_ec_zero_summary != *'ec:14 仍表示'* ]] || {
    echo 'configured-on with ec:0 must not be described as ec:14' >&2; exit 1;
}

mock_snapshot=$(printf '%s\n' \
    '+-o F1Profile  <class F1Profile, id 0x1>' \
    '  "F1ConsoleVersion" = 1' \
    '  "F1ConsoleColdStart" = "1"')
untyped_cold_summary=$(console_live_hardware_diagnostics)
[[ $untyped_cold_summary == *'cold-start capture capability=invalid or untyped (1)'* ]] || {
    echo 'a string cold-start property must not be treated as the numeric eligibility token' >&2; exit 1;
}

mock_snapshot=$(printf '%s\n' \
    '+-o F1Profile  <class F1Profile, id 0x1>' \
    '  "F1Capabilities" = "resident-v1"' \
    '  "F1ConsoleVersion" = 1' \
    '  "F1ConsoleHardwareCapabilities" = "ec:14"')
legacy_summary=$(console_live_hardware_diagnostics)
[[ $legacy_summary == *'EFI 只读 reader=未发布'* && $legacy_summary == *'BIOS PowerMode=missing'* \
    && $legacy_summary == *'cold-start capture capability=unreported (property absent; not equivalent to 0)'* ]] || {
    echo 'legacy resident without the firmware reader must report missing PowerMode' >&2; exit 1;
}

mock_snapshot=$(printf '%s\n' \
    '+-o F1Profile  <class F1Profile, id 0x1>' \
    '  "F1ConsoleVersion" = 1' \
    '  "F1ConsoleCapabilities" = "zen_db:20,30,40;performance:0,1,2"')
legacy_console_caps_summary=$(console_live_hardware_diagnostics)
[[ $legacy_console_caps_summary == *'ABI 1 的 F1ConsoleCapabilities 未声明 preset/cold_start；这是能力签名，不是已加载 kext 版本证明。'* ]] || {
    echo 'ABI 1 legacy capabilities must be described as a signature, not version proof' >&2; exit 1;
}

mock_snapshot=$(printf '%s\n' \
    '+-o F1Profile  <class F1Profile, id 0x1>' \
    '  "F1ConsoleVersion" = 2' \
    '  "F1ConsoleCapabilities" = "preset:0,1,2;cold_start:1"')
[[ $(console_live_hardware_diagnostics) != *'未声明 preset/cold_start'* ]] || {
    echo 'advertised newer capabilities must not be mislabeled as the legacy signature' >&2; exit 1;
}

mock_snapshot=''
[[ $(console_live_hardware_diagnostics) == *'没有找到已加载的 F1Profile 服务'* ]] || {
    echo 'empty ioreg result must be distinguished from missing properties' >&2; exit 1;
}

mock_snapshot=$(printf '%s\n' \
    '+-o F1Profile  <class F1Profile, id 0x1>' \
    '+-o F1Profile  <class F1Profile, id 0x2>')
[[ $(console_live_hardware_diagnostics) == *'发现 2 个 F1Profile 服务；实例不唯一'* ]] || {
    echo 'multiple service nodes must be reported as ambiguous' >&2; exit 1;
}

query_failure=$(console_hardware_snapshot_diagnostics '' 1)
[[ $query_failure == *'无法查询 /usr/sbin/ioreg'* ]] || {
    echo 'ioreg failure must be distinct from no loaded service' >&2; exit 1;
}

echo 'PASS: read-only console status interpretations'
