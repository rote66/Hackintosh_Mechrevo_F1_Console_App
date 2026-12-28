#!/bin/bash
# This entry point never installs the notification helper.

status_property() {
    local report=$1 key=$2 line value
    line=$(printf '%s\n' "$report" | awk -v key="$key" 'index($0, "\"" key "\" = ") { print; exit }')
    [[ -n $line ]] || return 1
    value=${line#*\"$key\" = }
    value=${value#\"}
    value=${value%\"}
    printf '%s\n' "$value"
}

status_numeric_property() {
    local report=$1 key=$2 line value
    line=$(printf '%s\n' "$report" | grep -E "^[[:space:]]*\"$key\"[[:space:]]*=[[:space:]]*[0-9]+[[:space:]]*$" | head -1)
    [[ -n $line ]] || return 1
    value=${line#*=}
    value=$(printf '%s' "$value" | tr -d '[:space:]')
    [[ $value =~ ^[0-9]+$ ]] || return 1
    printf '%s\n' "$value"
}

console_diagnostics() {
    local report=$1 hardware ac state receipt initial_a initial_b verified armed initial_rkbc image normalized driver_capabilities console_abi cold_start cold_start_raw firmware_power firmware_power_status typed_profile_readback=no rkbc_matches=no usb_cap_missing=no mask
    local gmng='003C3C363C4146494B4D4F51FFFFFFFFFFFFFF2D394042484A4C4E50FFFFFFFFFFFF00323C4664788CA0AAC8C8C8C8C8C8C8'
    local known_cold_context='126C010000803C3C00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000012201'
    local known_cold_mark='1201806C3C3C3C0000000000'
    local default80_ac="${known_cold_context/803C3C/800000}" boot_scan wake_scan
    local default80_dc="${default80_ac%01}00"
    local known_cold_003c_context="${known_cold_context/126C01000080/126C01000000}"
    local a0_context='126C000000A0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002201'
    local a0_battery_context="${a0_context%01}00"
    hardware=$(status_property "$report" F1ConsoleHardwareCapabilities || :)
    ac=$(status_property "$report" F1ConsoleAcAutoPower || :)
    initial_a=$(status_property "$report" F1InitialA || :)
    initial_b=$(status_property "$report" F1InitialB || :)
    verified=$(status_property "$report" F1Verified || :)
    armed=$(status_property "$report" F1Armed || :)
    initial_rkbc=$(status_property "$report" F1InitialRKBC || :)
    cold_start_raw=$(status_property "$report" F1ConsoleColdStart || :)
    cold_start=$(status_numeric_property "$report" F1ConsoleColdStart || :)
    firmware_power=$(status_numeric_property "$report" F1ConsoleFirmwarePowerMode || :)
    firmware_power_status=$(status_property "$report" F1ConsoleFirmwarePowerModeReadStatus || :)
    driver_capabilities=$(printf '%s\n' "$report" | sed -n 's/^版本标记=\([^[:space:]]*\).*/\1/p' | head -1)
    state=$(printf '%s\n' "$report" | sed -n 's/^版本标记=[^[:space:]]*[[:space:]]*状态=\([^[:space:]]*\).*/\1/p' | head -1)
    receipt=$(printf '%s\n' "$report" | sed -n 's/^版本标记=[^[:space:]]*[[:space:]]*.*回执=\([^[:space:]]*\).*/\1/p' | head -1)
    console_abi=$(printf '%s\n' "$report" | sed -n 's/^控制台 ABI=\([^[:space:]]*\).*/\1/p' | head -1)
    initial_a=$(printf '%s' "$initial_a" | tr '[:lower:]' '[:upper:]')
    initial_b=$(printf '%s' "$initial_b" | tr '[:lower:]' '[:upper:]')
    if printf '%s\n' "$report" | grep -Eq '^[[:space:]]*"F1Console(Performance|ZenDb)"[[:space:]]*='; then
        typed_profile_readback=yes
    fi
    initial_rkbc=$(printf '%s' "$initial_rkbc" | tr '[:lower:]' '[:upper:]')
    if [[ ${#initial_rkbc} -eq 24 && $initial_rkbc =~ ^[[:xdigit:]]{24}$ && ${initial_rkbc:0:2} == 12 && ${initial_rkbc:4:2} == 00 && ${initial_rkbc:8:2} == 00 && ${initial_rkbc:12:2} == 00 && ${initial_rkbc:16:2} == 36 && ${initial_rkbc:20:2} == C8 ]]; then
        rkbc_matches=yes
    fi

    echo '--- 硬件状态解释（只读） ---'
    case "$state" in
        checking-power-transition) echo '正在核对硬件状态。已接受的 Fn+F5 会在当前供电下继续，不必重新按键或插回电源。';;
        recovering-console-profile) echo 'App 切档未确认。供电稳定后核对现场并恢复上次确认的档位，无需切回原供电；不会重放失败的请求。';;
        checking-sleep-restore) echo '睡眠还原遇到供电变化。供电稳定后核对现场、完成曲线还原并交还控制权，不重放睡前按键。';;
        checking-fan-transition) echo '正在核对强冷实际开关。确认已达到目标就不再写入；不会把满速读数当作切档成功。';;
        switch-interrupted-waiting-ac) echo '切档期间供电发生变化，已停写。接回电源后将核对现场，吻合才恢复先前档位；这次按键不会重放。';;
        switch-interrupted-waiting-battery) echo '切档期间供电发生变化，已停写。恢复电池供电后将核对现场，吻合才恢复先前档位；这次按键不会重放。';;
        switch-recovery-owner-unconfirmed|switch-recovery-unconfirmed) echo '未能确认中断现场或恢复结果，已停用切档；不要反复按键。';;
        switch-failed-unconfirmed) echo '驱动已加载，但没有确认本次切档或回滚成功；先前 verified 的 Fn+F5 回执不属于这次失败的切换。';;
    esac
    if [[ $initial_a == "$initial_b" && ( $initial_a == "$default80_ac" || $initial_a == "$default80_dc" ) && $initial_rkbc == 1201806C0000000000000000 ]]; then
        echo '最近扫描：控制门已开，80/00/00 空表。00/00 是固件默认编码，不代表实测 0 W，也不能据此推断子档。'
        boot_scan=$(status_property "$report" F1BootScan || :)
        wake_scan=$(status_property "$report" F1WakeScan || :)
        if [[ $boot_scan == "$default80_ac" && $wake_scan == "$default80_dc" ]]; then
            echo '启动首次有效扫描（接电）和最近唤醒首次有效扫描（电池）仅供电字节不同；启动时已是该空表。'
        fi
        if [[ $state == blank-curve-no-restorable-power-pair ]]; then
            echo '当前驱动未接管。此起点需配套使用 F1Profile 0.9.28 和 SSDT-F1-PROFILE（RVER 28）或后续匹配版本。'
        elif [[ $state == cold-start-ready && $cold_start == 1 ]]; then
            echo '驱动已确认可按需借用原控制门；首次切档或开启强冷时复核，未自动选档。'
        fi
        if [[ $receipt == 0:ready ]]; then echo '0:ready 是通知初值；能否操作请看驱动状态和 F1ConsoleColdStart。'; fi
    elif [[ $state == blank-curve-no-restorable-power-pair ]]; then
        echo '驱动已识别空曲线。采样时两项功耗没有匹配同一个原厂档位，不能保证切档后恢复，因此保持只读。'
    fi
    if [[ $hardware =~ (^|;)ec:([0-9]+)(;|$) ]]; then
        mask=$((10#${BASH_REMATCH[2]}))
        if (( (mask & 1) == 0 )); then
            usb_cap_missing=yes
            echo "USB S5 未获驱动能力声明（${hardware}）：F1CP 能力位与 EC 0x766 bit 1 的支持门有关；能力掩码不是 0x766 原始读数，ec:0 不证明该位被清零或接口物理上不支持。"
        fi
    fi
    if [[ $ac == 0 ]]; then
        echo '接电自动开机 EFI 读回为 0（关闭），不构成 USB S5 互斥阻挡。'
        if [[ $usb_cap_missing == yes ]]; then
            echo 'USB S5 开关状态仍未知，因此不能据此启用接电自动开机。'
        fi
    elif [[ $ac == 1 ]]; then
        echo '接电自动开机 EFI 读回为 1（开启），会与 USB S5 互斥。'
    fi

    if [[ $state == unrecognized-image-or-controls && ${#initial_a} -eq 120 && $initial_a =~ ^[[:xdigit:]]+$ && $initial_a == "$initial_b" ]]; then
        if [[ ${initial_a:0:10} == 126C011000 && ${initial_a:10:6} == A01E28 && ${initial_a:16:94} =~ ^0+$ && ${initial_a:110:10} == 0000012201 && $initial_rkbc == 1201A06C1E28280000000000 ]]; then
            echo 'F1InitialA/B 是 resident 最近一次扫描取得的稳定 60 字节捕获，不是当前 EC 现场读取；MARK 与此捕获的已验证控制/曲线字段相符。MARK 不包含保护字节 0x7C5。'
            echo '该次捕获字节含 EC 0x741 gate=0x01、EC 0x7C5=0x10；0x7C5 bit 4 是 OEM 跳过异常保护的 bypass 控制位，不表示已发生风扇故障。'
            echo 'F1InitialA/B 与 MARK 不能替代下方 OEM 独立采样；若相关读回尚未发布，不能推断此刻状态。'
            echo '捕获的 50 字节曲线以 A0/1E/28 开始，其余字节为 0；这不是已识别 preset，也不是 emptyA0（其签名要求 A0 后整张表为 0）。当前状态仍是 unrecognized-image-or-controls，不授权选档或写入。'
            if [[ $hardware == ec:0 ]]; then
                echo 'ec:0 是驱动发布的能力掩码，可能因 F1CP 能力检查提前返回；它不是 EC 不存在或 EC 0x766 低位清零的证据。USB S5 未发布时仍属未知，不能据此启用接电自动开机。'
            fi
            if [[ -n $firmware_power || -n $firmware_power_status ]]; then
                printf '独立 EFI BIOS PowerMode 读回=%s，状态=%s；它不验证本次曲线捕获或 F1PR 恢复状态，BIOS Setup 菜单显示需单独核对。\n' \
                    "${firmware_power:-unreported}" "${firmware_power_status:-unreported}"
            fi
        fi
    fi

    if [[ $state == unrecognized-image-or-controls && -n $initial_a && $initial_a == "$initial_b" && ${#initial_a} -eq 120 ]]; then
        image=${initial_a:10:100}
        normalized="${image:0:2}3C3C${image:6}"
        if [[ ${initial_a:0:10} == 126C000004 && ${initial_a:110:10} == 0400002201 && ${image:2:4} == 0000 && $normalized == "$gmng" ]]; then
            echo '本次 resident 扫描的 F1InitialA/B 相等；GMNG 镜像仅字节 1、2 不同（读到 00/00，已知值 3C/3C）。旧版 Session::mode 要求完整 50 字节精确匹配。0.9.29 和 RVER 29 起可独立核对这种起点；本次尚未就绪。'
            echo '字节 1、2 的 00 是固件默认编码，不代表实测 0 W；此状态没有提供写入来源证据。'
            if [[ $driver_capabilities == resident-v3,console-v1 && $console_abi == 1 && $typed_profile_readback == no && $rkbc_matches == yes ]]; then
                echo '最近一次 EC 采样属于 Game Mode（性能模式）；具体子档位未确认。'
            fi
            if [[ -n $verified && -n $armed && $receipt == 0:ready ]]; then
                echo 'F1Verified/F1Armed 是先前通过的点时证明；0:ready 是服务启动初值，不是本次操作成功回执。没有发送修正写入。'
            fi
        fi
    fi

    if [[ $state == cold-start-ready ]]; then
        if [[ $cold_start == 1 ]]; then
            echo 'F1State=cold-start-ready 与数值型 F1ConsoleColdStart=1 均由当前驱动发布；准入来自该类型化令牌，不能由曲线前三字节推导。'
            if [[ ${#initial_a} == 120 && $initial_a == "$initial_b" && $initial_a =~ ^126C0[01]000[04][[:xdigit:]]+$ ]]; then
                if [[ ${initial_a:8:2} == 04 ]]; then
                    echo '最近扫描保留了原厂曲线。借用结束时应还原原曲线和功耗编码；就绪不表示已应用子档。'
                fi
                if [[ ${initial_a:4:2} == 00 ]]; then
                    echo '最近扫描时控制门关闭；按需接管时开门，核对还原后关回。'
                fi
            fi
            if [[ $initial_a == "$initial_b" && $initial_a == "${known_cold_context/126C010000803C3C/126C011000A01E28}" && $initial_rkbc == 1201A06C1E28280000000000 ]]; then
                echo '接电开门的禅模式空表已通过启动核对，不是已应用 30 dB。首次选档或开启强冷时才恢复异常保护；只查看不会写入。'
            fi
        else
            echo 'F1State=cold-start-ready 但没有数值型 F1ConsoleColdStart=1；状态文本不构成冷启动请求能力。'
        fi
    fi

    case "$cold_start" in
        0) echo 'F1ConsoleColdStart=0（当前无冷启动借用会话能力；普通会话是否就绪请看驱动状态）。';;
        1) echo 'F1ConsoleColdStart=1（驱动已发布冷启动借用会话能力；本只读报告不执行写入）。';;
        '') if [[ -z $cold_start_raw ]]; then echo 'F1ConsoleColdStart 未发布；缺失不等价于 0。'; else echo "F1ConsoleColdStart 类型或值无效（${cold_start_raw}）。"; fi;;
        *) echo "F1ConsoleColdStart 值无效（${cold_start}）。";;
    esac

    if [[ $initial_a == "$known_cold_context" && $initial_b == "$known_cold_context" && $initial_rkbc == "$known_cold_mark" ]]; then
        echo 'F1InitialA/B 与已知旧驱动捕获样本完全相同：相等的 60 字节上下文和匹配的 12 字节 MARK。'
        echo '这只描述捕获形状；样本本身不证明当前冷启动请求能力，不授权写入，也不能证明风扇实际运行或供电。'
    fi
    if [[ $initial_a == "$known_cold_003c_context" && $initial_b == "$known_cold_003c_context" && $initial_rkbc == 1201006C3C3C3C0000000000 ]]; then
        echo 'F1InitialA/B 与 F1InitialRKBC 完全匹配 00/3C 冷启动捕获形状；这是字节签名，不证明已加载 kext 版本或当前请求能力，也不授权写入。'
    fi
    if [[ $initial_a == "$initial_b" && $initial_a == "${known_cold_context/126C01000080/126C010000A0}" && $initial_rkbc == 1201A06C3C3C3C0000000000 ]]; then
        echo '本次扫描匹配 A0/3C/3C 空表，保护字节为 0；不是已应用禅模式子档，也不是雷电故障证据。能否请求切档请看驱动状态与数值型 F1ConsoleColdStart。'
        echo 'F1BootScan / F1WakeScan 分别是驱动启动后、最近一次睡眠后首次通过基础核对的扫描；缺失的一方不能用 F1InitialA/B 补作时间证据。'
    fi
    if [[ $initial_a == "$initial_b" && ( $initial_a == "$a0_context" || $initial_a == "$a0_battery_context" ) && $initial_rkbc == 1200A06C0000000000000000 ]]; then
        if [[ $initial_a == "$a0_battery_context" ]]; then
            echo '两次采样与 RKBC 匹配电池空表 A0；采样时 EC 的 XCIN=0（非接电），保护字节为 0。0.9.9 只接管接电的 A0 空表。'
        else
            echo '两次启动采样及独立 RKBC 与已知的 AC 空表 A0 起点完全匹配。'
        fi
        if [[ $state == armed && $(status_property "$report" F1ConsoleProfileEntry || :) == emptyA0 ]]; then
            echo '驱动已报告 armed / emptyA0；没有已应用子档，不需要先按键。'
        elif [[ $state == unrecognized-image-or-controls ]]; then
            echo '当前驱动未接管。请结合开头的加载 version/UUID 核对兼容性；A0 采样吻合不证明 EFI 路径或授权。'
        fi
    fi
}

live_f1profile_snapshot() {
    /usr/sbin/ioreg -r -c F1Profile -d 1 -l -w 0
}

loaded_f1profile_kext_snapshot() {
    local snapshot=''
    if [[ -x /usr/bin/kmutil ]]; then
        if snapshot=$(/usr/bin/kmutil showloaded 2>/dev/null | /usr/bin/head -n 2000) && [[ -n $snapshot ]]; then
            if printf '%s\n' "$snapshot" | awk '{ for (i = 1; i <= NF; i++) if ($i == "local.mechrevo.F1Profile") found = 1 } END { exit !found }'; then
                printf 'kmutil\n%s\n' "$snapshot"
                return 0
            fi
        fi
    fi
    if [[ -x /usr/sbin/kextstat ]]; then
        if snapshot=$(/usr/sbin/kextstat 2>/dev/null | /usr/bin/head -n 2000) && [[ -n $snapshot ]]; then
            printf 'kextstat\n%s\n' "$snapshot"
            return 0
        fi
    fi
    printf 'unavailable\n'
}

console_loaded_kext_diagnostics() {
    local snapshot source listing rows count version uuid shown=0
    echo '--- 已加载 F1Profile kext 身份（只读） ---'
    if ! snapshot=$(loaded_f1profile_kext_snapshot 2>/dev/null); then
        echo '无法查询 kmutil showloaded 或 kextstat；未确认已加载版本/UUID。'
        return 0
    fi
    source=${snapshot%%$'\n'*}
    listing=${snapshot#*$'\n'}
    if [[ $source == unavailable ]]; then
        echo 'kmutil showloaded 与 kextstat 均不可用；未确认已加载版本/UUID。'
        return 0
    fi
    rows=$(printf '%s\n' "$listing" | awk '
        {
            for (i = 1; i <= NF; i++) {
                if ($i != "local.mechrevo.F1Profile") continue
                if (i == NF || $(i + 1) !~ /^[(][^()[:space:]]+[)]$/) {
                    print "unparseable\tunreported"
                    continue
                }
                version = $(i + 1)
                sub(/^[()]/, "", version)
                sub(/[()]$/, "", version)
                if (version !~ /^[0-9]+[.][0-9]+[.][0-9]+$/) {
                    print "unparseable\tunreported"
                    continue
                }
                uuid = "unreported"
                if (i + 2 <= NF) {
                    candidate = $(i + 2)
                    compact = candidate
                    hyphens = gsub(/-/, "", compact)
                    if (length(candidate) == 32 && candidate ~ /^[[:xdigit:]]+$/) uuid = toupper(candidate)
                    else if (length(candidate) == 36 && hyphens == 4 && length(compact) == 32 && compact ~ /^[[:xdigit:]]+$/ && substr(candidate, 9, 1) == "-" && substr(candidate, 14, 1) == "-" && substr(candidate, 19, 1) == "-" && substr(candidate, 24, 1) == "-") uuid = toupper(compact)
                }
                print version "\t" uuid
            }
        }')
    count=$(printf '%s\n' "$rows" | awk 'NF { count++ } END { print count + 0 }')
    if (( count == 0 )); then
        echo "$source 未列出 local.mechrevo.F1Profile；能力标记和采样签名不能代替加载版本证明。"
        return 0
    fi
    if (( count != 1 )); then
        echo "$source 返回 $count 条 F1Profile 项；存在重复或矛盾，无法确认唯一加载身份。"
        while IFS=$'\t' read -r version uuid; do
            [[ -n $version ]] || continue
            if (( shown < 3 )); then printf '候选 version=%s UUID=%s\n' "$version" "$uuid"; fi
            shown=$((shown + 1))
        done <<< "$rows"
        if (( count > 3 )); then echo '其余候选已省略。'; fi
        return 0
    fi
    IFS=$'\t' read -r version uuid <<< "$rows"
    if [[ $version == unparseable ]]; then
        echo "$source 列出了 local.mechrevo.F1Profile，但版本字段格式不可识别；未确认加载版本/UUID。"
        return 0
    fi
    printf '来源=%s  bundle=local.mechrevo.F1Profile  version=%s  UUID=%s\n' "$source" "$version" "$uuid"
    if [[ $version == 0.9.29 ]]; then
        echo '本包预期 kext=0.9.29；本次加载版本号匹配。'
    else
        echo "本包预期 kext=0.9.29；本次实际加载版本=${version}。"
    fi
    if [[ $uuid == unreported ]]; then
        echo '当前来源未提供可识别 UUID；不能用能力签名补作版本或二进制身份证明。'
    fi
}

console_oem_sample_diagnostics() {
    local report=$1 sample_status profile_raw profile_hex snapshot_raw snapshot_hex selector pl1 pl2 table curve_match curve_match_display table_enabled gate protection table_control cpu_duty gpu_duty cpu_rpm gpu_rpm fan_alert profile_mirror_status recovery
    recovery=$(status_property "$report" F1ConsoleFanProtectionRecovery || :)
    case "$recovery" in
        idle|attempted|refused|readback-failed) printf 'F1ConsoleFanProtectionRecovery=%s\n' "$recovery";;
        verified)
            echo 'F1ConsoleFanProtectionRecovery=verified (protection bit clear and strict context re-proven; not equivalent to resident gate armed or a preset applied)';;
        '') echo 'F1ConsoleFanProtectionRecovery=unreported (property absent; not equivalent to idle)';;
        *) printf 'F1ConsoleFanProtectionRecovery=invalid (%s)\n' "$recovery";;
    esac
    sample_status=$(status_property "$report" F1ConsoleOEMSampleStatus || :)
    echo '--- 独立 OEM F1OC 只读快照（不是通知助手报告或已应用档位） ---'
    case "$sample_status" in
        sampled) printf 'F1ConsoleOEMSampleStatus=%s\n' "$sample_status";;
        unavailable|sleeping|sampling)
            printf 'F1ConsoleOEMSampleStatus=%s\n' "$sample_status"
            echo 'OEM 原始读数暂不显示：当前采样状态不是完整 sampled；此时个别字段可能处于清除或过渡中。'
            return;;
        '')
            echo 'F1ConsoleOEMSampleStatus=unreported (property absent; not equivalent to unavailable)'
            echo 'OEM 原始读数暂不显示：缺少采样状态，无法确认字段属于同一完整快照。'
            return;;
        *)
            printf 'F1ConsoleOEMSampleStatus=invalid (%s)\n' "$sample_status"
            echo 'OEM 原始读数暂不显示：采样状态无效，无法确认字段属于同一完整快照。'
            return;;
    esac
    snapshot_raw=$(status_property "$report" F1ConsoleOEMSnapshotRaw || :)
    snapshot_hex=$(printf '%s' "$snapshot_raw" | tr '[:lower:]' '[:upper:]')
    if [[ ${#snapshot_hex} -eq 120 && $snapshot_hex =~ ^[[:xdigit:]]{120}$ ]]; then
        printf 'F1ConsoleOEMSnapshotRaw=%s (60 bytes from one F1OC call)\n' "$snapshot_hex"
    elif [[ -z $snapshot_raw ]]; then
        echo 'F1ConsoleOEMSnapshotRaw=unreported (property absent; not equivalent to an empty or zero sample)'
        echo 'OEM 解码字段暂不显示：缺少完整 F1OC 快照，无法确认字段来源与采样时点。'
        return
    else
        printf 'F1ConsoleOEMSnapshotRaw=invalid (expected 60-byte/120-hex-character F1OC sample; received %s)\n' "$snapshot_raw"
        echo 'OEM 解码字段暂不显示：完整 F1OC 快照格式无效，无法确认字段来源与采样时点。'
        return
    fi
    curve_match=$(status_property "$report" F1ConsoleOEMCurveMatch || :)
    profile_raw=$(status_property "$report" F1ConsoleOEMProfileRaw || :)
    profile_hex=$(printf '%s' "$profile_raw" | tr '[:lower:]' '[:upper:]')
    if [[ ${#profile_hex} -eq 102 && $profile_hex =~ ^[[:xdigit:]]{102}$ ]]; then
        if [[ $profile_hex == "${snapshot_hex:0:102}" ]]; then
            profile_mirror_status=matches
        else
            profile_mirror_status=mismatch
        fi
    elif [[ -z $profile_raw ]]; then
        profile_mirror_status=missing
    else
        profile_mirror_status=invalid
    fi

    selector=${snapshot_hex:0:2}
    pl1=${snapshot_hex:2:2}
    pl2=${snapshot_hex:4:2}
    table=${snapshot_hex:6:96}
    gate=$((16#${snapshot_hex:102:2}))
    protection=$((16#${snapshot_hex:104:2}))
    table_control=$((16#${snapshot_hex:106:2}))
    cpu_duty=$((16#${snapshot_hex:108:2} / 2))
    gpu_duty=$((16#${snapshot_hex:110:2} / 2))
    cpu_rpm=$((16#${snapshot_hex:112:4}))
    gpu_rpm=$((16#${snapshot_hex:116:4}))
    fan_alert=$(((gate >> 5) & 1))
    table_enabled=$(((table_control >> 2) & 1))
    printf 'F1ConsoleOEMProfileRaw=%s (51-byte prefix decoded from the same F1OC snapshot; mirror=%s)\n' \
        "${snapshot_hex:0:102}" "$profile_mirror_status"
    printf 'F1OC raw bytes: selector=0x%s PL1=0x%s PL2=0x%s EC 0xF00..0xF2F=%s (48 bytes, includes 0xF10; no named preset inferred)\n' \
        "$selector" "$pl1" "$pl2" "$table"
    case "$curve_match:$profile_mirror_status" in
        gaming:matches|office:matches|performance-low:matches|performance-medium:matches|zen-20:matches|zen-40:matches|no-match:matches)
            curve_match_display="$curve_match (typed reference identity; profile prefix matches; not an applied preset)";;
        :matches) curve_match_display='unreported';;
        *:matches) curve_match_display="invalid/untyped ($curve_match)";;
        *:missing) curve_match_display='unreported (profile-prefix mirror absent)';;
        *:invalid) curve_match_display='unreported (profile-prefix mirror invalid)';;
        *) curve_match_display='unreported (profile-prefix mirror mismatch)';;
    esac
    printf 'OEM control gate EC 0x741 raw=%s  protection bypass EC 0x7C5 raw=%s (bit4=%s)  table/override control EC 0x7C6 raw=%s  fan alert=%s (gate bit5)\n' \
        "$gate" "$protection" "$(((protection >> 4) & 1))" "$table_control" "$fan_alert"
    printf 'OEM reference identity=%s  custom-table enabled=%s (bit 2 of EC 0x7C6)\n' \
        "$curve_match_display" "$table_enabled"
    printf 'OEM selector=%s (raw EC 0x751)  PL1=%s (raw EC 0x783)  PL2=%s (raw EC 0x784)\n' \
        "$((16#$selector))" "$((16#$pl1))" "$((16#$pl2))"
    printf 'OEM duty CPU channel=%s%% (OEM duty byte / 2)  GPU channel=%s%% (OEM duty byte / 2)  RPM CPU channel=%s RPM (bytes 0x464/0x465)  GPU channel=%s RPM (bytes 0x46C/0x46B)\n' \
        "$cpu_duty" "$gpu_duty" "$cpu_rpm" "$gpu_rpm"
    echo 'F1OC 是独立 AML 原始快照；GPU channel 不代表单独的物理 GPU 风扇。所有数值均来自同一快照，不表示档位已应用。'
}

console_hardware_snapshot_diagnostics() {
    local report=$1 query_status=${2:-0} nodes driver abi reader power power_status hardware usb configured ac cold_start cold_start_raw cold_start_status mode selector family telemetry prepare_ready prepare_reason prepare_on_ready prepare_on_reason preset_request preset_target preset_status capabilities hotkey_sync_sequence_raw hotkey_sync_sequence hotkey_sync_sequence_status hotkey_sync_target_raw hotkey_sync_target hotkey_sync_status hotkey_sync_reason mask
    echo '--- 本次启动 F1Profile 硬件回读（只读） ---'
    if (( query_status != 0 )); then
        echo '无法查询 /usr/sbin/ioreg；驱动服务状态与硬件属性未知。'
        return
    fi
    nodes=$(printf '%s\n' "$report" | awk 'index($0, "+-o F1Profile") { count++ } END { print count+0 }')
    if (( nodes == 0 )); then
        echo '没有找到已加载的 F1Profile 服务；未推断硬件状态。'
        return
    fi
    if (( nodes != 1 )); then
        echo "发现 $nodes 个 F1Profile 服务；实例不唯一，未推断硬件状态。"
        return
    fi

    driver=$(status_property "$report" F1Capabilities || :)
    abi=$(status_numeric_property "$report" F1ConsoleVersion || :)
    [[ -n $abi ]] || abi=$(status_property "$report" F1ConsoleVersion || :)
    reader=$(status_property "$report" F1ConsoleFirmwareReaderVersion || :)
    power=$(status_property "$report" F1ConsoleFirmwarePowerMode || :)
    power_status=$(status_property "$report" F1ConsoleFirmwarePowerModeReadStatus || :)
    hardware=$(status_property "$report" F1ConsoleHardwareCapabilities || :)
    usb=$(status_property "$report" F1ConsoleUsbS5 || :)
    configured=$(status_property "$report" F1ConsoleUsbS5Configured || :)
    ac=$(status_property "$report" F1ConsoleAcAutoPower || :)
    cold_start_raw=$(status_property "$report" F1ConsoleColdStart || :)
    cold_start=$(status_numeric_property "$report" F1ConsoleColdStart || :)
    selector=$(status_property "$report" F1ConsoleRuntimeModeSelector || :)
    family=$(status_property "$report" F1ConsoleRuntimeModeFamily || :)
    telemetry=$(status_property "$report" F1ConsoleTelemetryStatus || :)
    prepare_ready=$(status_property "$report" F1ConsoleUsbS5PrepareReady || :)
    prepare_reason=$(status_property "$report" F1ConsoleUsbS5PrepareReason || :)
    prepare_on_ready=$(status_property "$report" F1ConsoleUsbS5PrepareOnReady || :)
    prepare_on_reason=$(status_property "$report" F1ConsoleUsbS5PrepareOnReason || :)
    preset_request=$(status_property "$report" F1ConsolePresetRequest || :)
    preset_target=$(status_property "$report" F1ConsolePresetTarget || :)
    preset_status=$(status_property "$report" F1ConsolePresetStatus || :)
    capabilities=$(status_property "$report" F1ConsoleCapabilities || :)
    hotkey_sync_sequence_raw=$(status_property "$report" F1ConsoleHotkeyFirmwareSyncSequence || :)
    hotkey_sync_sequence=$(status_numeric_property "$report" F1ConsoleHotkeyFirmwareSyncSequence || :)
    hotkey_sync_target_raw=$(status_property "$report" F1ConsoleHotkeyFirmwareSyncTarget || :)
    hotkey_sync_target=$(status_numeric_property "$report" F1ConsoleHotkeyFirmwareSyncTarget || :)
    hotkey_sync_status=$(status_property "$report" F1ConsoleHotkeyFirmwareSyncStatus || :)
    hotkey_sync_reason=$(status_property "$report" F1ConsoleHotkeyFirmwareSyncReason || :)
    printf '驱动标记=%s  Console ABI=%s  EFI 只读 reader=%s\n' "${driver:-未发布}" "${abi:-未发布}" "${reader:-未发布}"
    case "$power" in
        0) mode='0 (Office)';;
        1) mode='1 (Game)';;
        2) mode='2 (Turbo)';;
        '') mode='missing';;
        *) mode="invalid ($power)";;
    esac
    printf 'BIOS PowerMode=%s  read=%s\n' "$mode" "${power_status:-unreported}"
    if [[ -n $power ]]; then
        echo 'EFI BIOS PowerMode 是独立固件值，不证明当前 EC 曲线或 BIOS Setup 菜单显示；菜单需单独核对。'
    fi
    case "$usb" in
        0) usb='0 (off)';;
        1) usb='1 (on)';;
        '') usb='missing / unknown';;
        *) usb="invalid ($usb)";;
    esac
    case "$ac" in
        0) ac='0 (off)';;
        1) ac='1 (on)';;
        '') ac='missing / unknown';;
        *) ac="invalid ($ac)";;
    esac
    printf 'EC capability=%s  USB S5=%s  AC auto-power=%s\n' "${hardware:-missing}" "$usb" "$ac"
    case "$cold_start" in
        0) cold_start_status='0 (cold-start lease unavailable; ordinary acquisition independent)';;
        1) cold_start_status='1 (cold-start lease available)';;
        '') if [[ -z $cold_start_raw ]]; then cold_start_status='unreported (property absent; not equivalent to 0)'; else cold_start_status="invalid or untyped ($cold_start_raw)"; fi;;
        *) cold_start_status="invalid ($cold_start)";;
    esac
    printf 'cold-start capture capability=%s\n' "$cold_start_status"
    case "$configured" in
        0) configured='0 (configured off)';;
        1) configured='1 (configured on)';;
        '') configured='missing / unknown';;
        *) configured="invalid ($configured)";;
    esac
    case "$family" in
        0) family='0 (Office)';;
        1) family='1 (Game)';;
        2) family='2 (Turbo)';;
        '') family='unknown';;
        *) family="reserved ($family)";;
    esac
    printf 'EC USB trigger=%s  runtime selector=%s  family=%s  telemetry=%s\n' \
        "$configured" "${selector:-unknown}" "$family" "${telemetry:-unreported}"
    console_oem_sample_diagnostics "$report"
    printf 'USB S5 prepare ready=%s  reason=%s\n' "${prepare_ready:-unreported}" "${prepare_reason:-unreported}"
    printf 'USB S5 configured-on prepare ready=%s  reason=%s\n' "${prepare_on_ready:-unreported}" "${prepare_on_reason:-unreported}"
    printf 'preset receipt request=%s  target=%s  status=%s  capabilities=%s\n' \
        "${preset_request:-unreported}" "${preset_target:-unreported}" "${preset_status:-unreported}" "${capabilities:-unreported}"
    if [[ $abi == 1 && -n $capabilities && $capabilities != *preset:* && $capabilities != *cold_start:* ]]; then
        echo 'ABI 1 的 F1ConsoleCapabilities 未声明 preset/cold_start；这是能力签名，不是已加载 kext 版本证明。'
    fi
    case "$hotkey_sync_target" in
        0) hotkey_sync_target='0 (Office)';;
        1) hotkey_sync_target='1 (Game)';;
        '') if [[ -z $hotkey_sync_target_raw ]]; then hotkey_sync_target='unreported'; else hotkey_sync_target="invalid or untyped ($hotkey_sync_target_raw)"; fi;;
        *) hotkey_sync_target="invalid ($hotkey_sync_target)";;
    esac
    if [[ -n $hotkey_sync_sequence ]]; then
        hotkey_sync_sequence_status=$hotkey_sync_sequence
    elif [[ -z $hotkey_sync_sequence_raw ]]; then
        hotkey_sync_sequence_status=unreported
    else
        hotkey_sync_sequence_status="invalid or untyped ($hotkey_sync_sequence_raw)"
    fi
    printf 'physical Fn+F5 OEM PowerMode receipt sequence=%s  target=%s  status=%s  reason=%s\n' \
        "$hotkey_sync_sequence_status" "$hotkey_sync_target" "${hotkey_sync_status:-unreported}" "${hotkey_sync_reason:-unreported}"
    if [[ $hotkey_sync_sequence == 0 || -z $hotkey_sync_sequence ]]; then
        echo '没有可用于本次操作归因的已接受 Fn+F5 固件同步回执；本报告只读，不执行写入。'
    else
        case "$hotkey_sync_status" in
            verified|already-matched)
                echo '最近一次已接受 Fn+F5 对应的 OEM PowerMode 目标值已读回确认；already-matched 表示没有重复写入。此回执不证明 BIOS Setup 菜单显示。';;
            ec-applied-efi-*)
                echo '最近一次已接受 Fn+F5 的 EC 切档成功，但 OEM PowerMode 同步未确认；查看独立 reason，不能把 EC 状态当作固件保存成功。';;
            pending) echo '最近一次已接受 Fn+F5 的 OEM PowerMode 同步仍在处理。';;
            ec-failed) echo 'Fn+F5 EC 状态未能确认，因此没有提交 OEM PowerMode 同步。';;
            idle|'') echo '驱动尚未发布已接受 Fn+F5 的 OEM PowerMode 同步结果。';;
            *) echo 'Fn+F5 固件同步状态未知；不能据此认定 OEM PowerMode 已更新。';;
        esac
    fi

    if [[ $hardware =~ (^|;)ec:([0-9]+)(;|$) && $usb == 'missing / unknown' ]]; then
        mask=$((10#${BASH_REMATCH[2]}))
        if (( (mask & 1) == 0 )); then
            echo 'USB S5 当前未获 EC 能力声明，状态未发布。PH4TRX1 OEM MR Control Center 会在 Enable/Resume 设置 EC 0x766 bit 0/1；本报告没有写入 EC 或 EFI。'
            echo '确认当前开关需读取 EC 0x767 bit 4；F1UG 会先检查 EC 0x766 bit 1，因此此状态下缺少 F1ConsoleUsbS5 不能解释为关闭。'
            if (( mask == 0 )); then
                echo 'ec:0 可由 F1CP 能力检查提前返回；它只表示驱动没有发布 EC 控制能力。本报告未读取 EC 0x766，不能归因为其低位已清零，也不能据此断定 EC 不存在。'
            fi
        fi
    fi
    if [[ $configured == '1 (configured on)' && $usb == 'missing / unknown' ]]; then
        echo 'EC 0x767[4]=1 是已配置开启的证据。'
        case "$hardware" in
            ec:14) echo 'ec:14 表示当前驱动没有已初始化 USB S5 控制能力；这与已配置开启可以同时成立。';;
            ec:0) echo 'ec:0 表示驱动未发布 EC 控制能力；F1CP 能力检查可能提前返回，不能据此判断 EC 0x766 低位。';;
            *) echo "当前驱动能力声明=${hardware:-未发布}；缺少 USB S5 读回不能解释为关闭。";;
        esac
        echo '保留开启配置的显式初始化可能令固件在 S5 向 USB 供电；该报告只读，不能确认实际供电。'
    fi
}

console_live_hardware_diagnostics() {
    local report query_status=0
    if report=$(live_f1profile_snapshot 2>/dev/null); then
        console_hardware_snapshot_diagnostics "$report" 0
    else
        query_status=$?
        console_hardware_snapshot_diagnostics "$report" "$query_status"
    fi
}

console_status_report() {
    /bin/bash "$1/../Notifications/Install-Notifications.command" --status
}

main() {
    set -eu
    local report base report_status=0
    base="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
    console_loaded_kext_diagnostics
    if report=$(console_status_report "$base"); then
        printf '%s\n' "$report"
    else
        report_status=$?
        echo "通知助手 --status 报告失败（exit=${report_status}）；继续输出独立的只读驱动诊断。"
        report=''
    fi
    if ! console_diagnostics "$report"; then
        echo '硬件状态解释未能完成；继续输出独立的只读硬件回读。'
    fi
    if ! console_live_hardware_diagnostics; then
        echo '独立硬件回读未能完成；本命令没有执行写入。'
    fi
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
    main "$@"
fi
