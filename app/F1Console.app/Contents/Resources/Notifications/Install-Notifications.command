#!/bin/bash
set -eu
set -o pipefail
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
TOOLS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if (( EUID == 0 )) || [[ -n ${SUDO_USER:-} ]]; then
    echo '请在已登录的 macOS 桌面中用普通用户运行，不要用 sudo。没有修改任何文件。' >&2
    exit 2
fi
legacy=local.mechrevo.f1profile.notice
label=local.mechrevo.f1profile.notice2
domain="gui/$(id -u)"
dir="$HOME/Library/Application Support/F1Profile-Notice2"
agents="$HOME/Library/LaunchAgents"
plist="$agents/$label.plist"
mode=${1:-install}
if [[ ${1:-install} != --status ]]; then
    launchctl print "$domain" >/dev/null 2>&1 || { echo "当前终端没有可用的 $domain 图形登录会话。"; exit 1; }
fi
prepare_smoke() {
    ticket=$(uuidgen) || return 1
    if [[ $mode == install ]]; then printf '%s\n' "$ticket"; else printf 'quiet %s\n' "$ticket"; fi > "$staging/request" || return 1
    mv -f "$staging/request" "$dir/notice-request"
}
smoke() {
    local ack i
    for ((i=0;i<15;i++)); do
        ack=$(cat "$dir/notice-ack" 2>/dev/null || :)
        case "$ack" in
            "$ticket sent") rm -f "$dir/notice-request"; echo '通知助手已收到自检并请求显示提示；是否看得到请以屏幕为准。'; return 0;;
            "$ticket error") rm -f "$dir/notice-request"; echo '助手已应答，但请求显示通知时报错。'; return 1;;
        esac
        sleep 1
    done
    rm -f "$dir/notice-request"
    echo '15 秒内未收到本次助手应答；这不是切档结果。'
    return 1
}
snapshot() { ioreg -r -c F1Profile -d 1 -l -w 0; }
field() { sed -n "s/.*\"$2\" = \"\([^\"]*\)\".*/\1/p; s/.*\"$2\" = \([0-9][0-9]*\).*/\1/p" <<< "$1" | head -1; }
has_capability() {
    local caps=$1 wanted=$2
    case ",$caps," in *,"$wanted",*) return 0;; esac
    return 1
}
resident_capability() {
    local caps=$1 version=''
    if has_capability "$caps" resident-v1; then version=resident-v1; fi
    if has_capability "$caps" resident-v2; then
        [[ -z $version ]] || return 2
        version=resident-v2
    fi
    if has_capability "$caps" resident-v3; then
        [[ -z $version ]] || return 2
        version=resident-v3
    fi
    [[ -n $version ]] || return 1
    printf '%s\n' "$version"
}
valid_state() {
    [[ $1 =~ ^(armed|office|gaming|perf-low|perf-med|perf-high|zen-20|zen-30|zen-40)$ ]]
}
fault_state() {
    [[ $1 == *fault* || $1 == *unconfirmed* || $1 == switch-failed-* || $1 == *-error* ]]
}
numeric_field() {
    local value
    value=$(field "$1" "$2")
    [[ $value =~ ^[0-9]+$ ]] || return 1
    printf '%s\n' "$value"
}
capture() {
    local rows=$1
    printf '版本标记=%s   状态=%s   回执=%s   最近成功切档耗时(ms)=%s\n' "$(field "$rows" F1Capabilities)" "$(field "$rows" F1State)" "$(field "$rows" F1Notice)" "$(field "$rows" F1WorkMs)"
    if has_capability "$(field "$rows" F1Capabilities)" resident-v3; then
        printf '强冷=%s   Fn+F4 次数=%s   固件事件总数=%s   最近事件(十进制，164=Fn+F4，176=Fn+F5，65535=无)=%s\n' "$(field "$rows" F1FanBoost)" "$(field "$rows" F1FanKeys)" "$(field "$rows" F1WmiEvents)" "$(field "$rows" F1LastWmi)"
        local modes
        modes=$(field "$rows" F1ModeKeys)
        printf 'Fn+F5 固件计数=%s（收到按键，不代表已切档）\n' "${modes:-未发布}"
        local preset_ms
        preset_ms=$(numeric_field "$rows" F1ConsolePresetWorkMs || :)
        printf '最近 App 切档驱动耗时(ms)=%s（含 EC 与 EFI，不含 App 授权和界面刷新）\n' "${preset_ms:-未发布}"
        local ec_ms efi_ms
        ec_ms=$(numeric_field "$rows" F1ConsolePresetEcMs || :)
        efi_ms=$(numeric_field "$rows" F1ConsolePresetEfiMs || :)
        printf '最近 App 请求 #%s：EC 切档与核对=%s ms；EFI 同步=%s ms\n' "$(numeric_field "$rows" F1ConsolePresetRequest || :)" "${ec_ms:-未发布}" "${efi_ms:-未发布}"
        local breakdown
        breakdown=$(field "$rows" F1ConsolePresetEcBreakdown)
        if [[ -n $breakdown ]]; then printf 'EC 调用（次数/毫秒）：%s\n' "$breakdown"; fi
    fi
}
print_readbacks() {
    local abi console_caps hardware_caps
    abi=$(field "$1" F1ConsoleVersion)
    console_caps=$(field "$1" F1ConsoleCapabilities)
    hardware_caps=$(field "$1" F1ConsoleHardwareCapabilities)
    grep -E '"F1Fan(Read|Verified(RKBC)?)"' <<< "$1" || :
    printf '控制台 ABI=%s   控制台能力=%s   硬件能力=%s\n' "${abi:-未发布}" "${console_caps:-未发布}" "${hardware_caps:-未发布}"
    grep -E '"F1(Console(Version|Capabilities|HardwareCapabilities|ProfileEntry|FirmwarePowerMode(ReadStatus)?|ColdStart|Preset(Status|Target|Request)|HotkeyFirmwareSync(Sequence|Target|Status|Reason)|Performance|ZenDb|Boost|UsbS5|TypeCPort|BatteryHealth|TouchpadHotkey|AcAutoPower|KeyboardBacklight|KeyboardPower|BacklightIdle)|Initial(A|B|RKBC)|BootScan|WakeScan|Armed|BeforeKey|Verified|RecoveryDetail)"' <<< "$1" || :
}
print_osd_status() {
    local osd_marker osd_value osd_status
    osd_marker="$HOME/Library/Application Support/F1Console/osd-suppress"
    osd_status=off
    if [[ -e $osd_marker ]]; then
        if [[ -d $osd_marker ]]; then osd_status=unknown\(directory\)
        elif [[ ! -f $osd_marker || ! -r $osd_marker ]]; then osd_status=unknown\(unreadable\)
        elif osd_value=$(tr -d '[:space:]' < "$osd_marker" 2>/dev/null); then
            if [[ -z $osd_value || $osd_value == 1 ]]; then osd_status=on
            elif [[ $osd_value == 0 ]]; then osd_status=off
            else osd_status="unknown($osd_value)"; fi
        else osd_status=unknown\(read-error\); fi
    fi
    echo "OSD 提示抑制：${osd_status}（${osd_marker}）"
}
status_report() {
    local rows
    echo '只读驱动与 OSD 状态；没有按键、等待或写入。'
    rows=$(snapshot)
    capture "$rows"
    print_readbacks "$rows"
    print_osd_status
}
diagnose() {
    receipt_number() {
        local value
        value=$(sed -n "s/^[[:space:]]*\"$2\"[[:space:]]*=[[:space:]]*\\([0-9][0-9]*\\)[[:space:]]*$/\\1/p" <<< "$1")
        [[ $value =~ ^[0-9]+$ ]] || return 1
        printf '%s\n' "$value"
    }
    hotkey_firmware_status_final() {
        case "$1" in
            verified|already-matched|ec-failed|ec-applied-efi-unavailable|ec-applied-efi-schema-invalid|ec-applied-efi-read-failed|ec-applied-efi-write-failed|ec-applied-efi-unverified) return 0;;
        esac
        return 1
    }
    hotkey_firmware_target_for_state() {
        case "$1" in
            gaming|perf-low|perf-med|perf-high) printf '1\n';;
            office|zen-20|zen-30|zen-40) printf '0\n';;
            *) return 1;;
        esac
    }
    local key=${1:-F5}
    local rows before after state cap resident cap_status i agent ack line power before_fan before_wmi before_wmi_code after_fan after_wmi after_wmi_code mode
    local before_hotkey_sync_sequence after_hotkey_sync_sequence hotkey_sync_status hotkey_sync_target hotkey_sync_reason expected_hotkey_target
    local before_fan_known=no before_wmi_known=no after_fan_known=no after_wmi_known=no notice_changed=no cold_start_line
    local before_hotkey_sync_known=no hotkey_sync_receipt_fresh=no
    echo '以下检查只读，不需要重装、sudo 或重启。'
    echo '--- 用户提示服务 ---'
    if agent=$(launchctl print "$domain/$label" 2>&1); then
        grep -E 'state =|pid =|last exit code =' <<< "$agent" || :
    else echo "当前用户服务未加载：$agent"; fi
    ack=$(cat "$dir/notice-ack" 2>/dev/null || :)
    echo "最近一次助手自检应答：${ack:-无}"
    print_osd_status
    echo '--- 驱动（只读） ---'
    power=$(LC_ALL=C pmset -g batt); printf '%s\n' "$power"
    rows=$(snapshot); capture "$rows"
    print_readbacks "$rows"
    before=$(field "$rows" F1Notice); cap=$(field "$rows" F1Capabilities); state=$(field "$rows" F1State)
    cold_start_line=$(grep -E '^[[:space:]]*"F1ConsoleColdStart"[[:space:]]*=[[:space:]]*1[[:space:]]*$' <<< "$rows" | head -1 || :)
    if [[ ( $state == unrecognized-image-or-controls || $state == cold-start-ready ) && -n $cold_start_line ]]; then
        echo '驱动已发布数值型 F1ConsoleColdStart=1；无需执行按键诊断，请直接打开 F1Console。'
        return 0
    fi
    if before_fan=$(numeric_field "$rows" F1FanKeys); then before_fan_known=yes; fi
    if before_wmi=$(numeric_field "$rows" F1WmiEvents); then before_wmi_known=yes; fi
    if before_hotkey_sync_sequence=$(receipt_number "$rows" F1ConsoleHotkeyFirmwareSyncSequence); then before_hotkey_sync_known=yes; fi
    before_wmi_code=$(field "$rows" F1LastWmi)
    cap_status=0
    resident=$(resident_capability "$cap") || cap_status=$?
    if [[ $key == auto ]]; then
        if [[ $cap_status -eq 0 && $resident == resident-v3 ]]; then key=F4; else key=F5; fi
    fi
    if [[ $cap_status -eq 2 ]]; then
        echo "常驻驱动版本标记冲突（${cap:-空}）；不要按键，也不需要重装。"
        return 0
    fi
    if [[ $cap_status -ne 0 ]]; then
        echo "没有读到有效常驻驱动版本标记（${cap:-空}）；不要按键，也不需要重装。"
        kmutil showloaded 2>&1 | grep -i 'F1Profile' || :
        ioreg -p IODeviceTree -n F5DG -r -d 1 -w 0 | head -12 || :
        return 0
    fi
    if [[ $resident != resident-v3 && $key == F4 ]]; then echo '当前驱动没有 Fn+F4 强冷功能；不需要重装。'; return 0; fi
    if fault_state "$state" || [[ $before == *:fault ]]; then
        echo "驱动已报故障（状态=${state:-空}，回执=${before:-空}）；不要再按键或跑负载。"
        return 0
    fi
    if [[ -z $before || ! $before =~ ^[0-9]+:(ready|pending|gaming|office|perf-low|perf-med|perf-high|zen-20|zen-30|zen-40|fan-pending|fan-on|fan-auto|fault)$ ]]; then
        echo "驱动回执不可用于诊断（${before:-空}）；没有写入，也不要按键。"
        return 0
    fi
    if [[ $before == *pending ]]; then
        echo '驱动仍在处理上一次按键；没有写入，不要继续按键。'
        return 0
    fi
    if ! valid_state "$state"; then
        if [[ $state == waiting-power || $state == paused ]]; then
            echo "驱动尚未就绪（状态=${state}）；不需要按键。"
        else
            echo "驱动状态不可用于诊断（${state:-空}）；没有写入，不要按键。"
        fi
        return 0
    fi
    if [[ $resident == resident-v1 && ${power%%$'\n'*} != "Now drawing from 'AC Power'" ]]; then
        echo '旧版常驻驱动正在使用电池；不需要按键。'
        return 0
    fi
    echo "现在短按一次 Fn+${key}，不用回车。最多等待 15 秒，不要连续按。"
    for ((i=0;i<15;i++)); do
        sleep 1; rows=$(snapshot); after=$(field "$rows" F1Notice)
        if [[ -n $after && $after != "$before" && $after != *pending ]]; then
            if [[ $key == F4 ]]; then break; fi
            state=$(field "$rows" F1State)
            if ! valid_state "$state" || fault_state "$state"; then break; fi
            if [[ $resident != resident-v3 || $before_hotkey_sync_known != yes ]]; then break; fi
            if after_hotkey_sync_sequence=$(receipt_number "$rows" F1ConsoleHotkeyFirmwareSyncSequence) &&
               (( 10#$after_hotkey_sync_sequence > 10#$before_hotkey_sync_sequence )); then
                hotkey_sync_status=$(field "$rows" F1ConsoleHotkeyFirmwareSyncStatus)
                if hotkey_firmware_status_final "$hotkey_sync_status"; then break; fi
            fi
        fi
    done
    capture "$rows"
    if after_fan=$(numeric_field "$rows" F1FanKeys); then after_fan_known=yes; fi
    if after_wmi=$(numeric_field "$rows" F1WmiEvents); then after_wmi_known=yes; fi
    after_wmi_code=$(field "$rows" F1LastWmi)
    after_hotkey_sync_sequence=$(receipt_number "$rows" F1ConsoleHotkeyFirmwareSyncSequence || :)
    hotkey_sync_status=$(field "$rows" F1ConsoleHotkeyFirmwareSyncStatus)
    hotkey_sync_target=$(receipt_number "$rows" F1ConsoleHotkeyFirmwareSyncTarget || :)
    hotkey_sync_reason=$(field "$rows" F1ConsoleHotkeyFirmwareSyncReason)
    [[ -n $after && $after != "$before" ]] && notice_changed=yes
    printf '诊断证据：通知 %s -> %s；状态=%s；固件事件总数 %s -> %s；最近 WMI=%s -> %s\n' "${before:-空}" "${after:-空}" "$(field "$rows" F1State)" "${before_wmi:-不可用}" "${after_wmi:-不可用}" "${before_wmi_code:-空}" "${after_wmi_code:-空}"
    if [[ $key == F4 ]]; then
        printf 'Fn+F4 计数：%s -> %s\n' "${before_fan:-不可用}" "${after_fan:-不可用}"
    else
        echo 'F5 没有独立原始计数；以上固件事件总数与最近 WMI 码是间接证据。'
        printf 'Fn+F5 固件回执：sequence %s -> %s；target=%s；status=%s；reason=%s\n' \
            "${before_hotkey_sync_sequence:-不可用}" "${after_hotkey_sync_sequence:-不可用}" \
            "${hotkey_sync_target:-未发布}" "${hotkey_sync_status:-未发布}" "${hotkey_sync_reason:-未发布}"
        if [[ $before_hotkey_sync_known == yes && -n $after_hotkey_sync_sequence ]] &&
           (( 10#$after_hotkey_sync_sequence == 10#$before_hotkey_sync_sequence + 1 )) &&
           hotkey_firmware_status_final "$hotkey_sync_status"; then
            hotkey_sync_receipt_fresh=yes
        fi
    fi
    state=$(field "$rows" F1State)
    mode=${after#*:}
    case "$after" in
        "$before")
            if [[ $before_wmi_known == yes && $after_wmi_known == yes && $after_wmi -gt $before_wmi ]] ||
               [[ -n $before_wmi_code && -n $after_wmi_code && $before_wmi_code != "$after_wmi_code" ]] ||
               [[ $key == F4 && $before_fan_known == yes && $after_fan_known == yes && $after_fan -gt $before_fan ]]; then
                echo '没有收到已验证的通知/状态回执，但底层计数或 WMI 已变化；不能归为单纯的通知问题，也不能确认写入。'
            else
                echo '这次没有新的驱动回执，也没有观察到相关计数变化；不能归为单纯的通知问题。'
            fi;;
        *:gaming|*:office|*:perf-low|*:perf-med|*:perf-high|*:zen-20|*:zen-30|*:zen-40)
            if [[ $key == F5 && $state == "$mode" && ( $resident != resident-v3 || ( $before_wmi_known == yes && $after_wmi_known == yes && $after_wmi -gt $before_wmi && $after_wmi_code == 176 ) ) ]]; then
                echo '本次 EC 切档已读回确认。'
                expected_hotkey_target=$(hotkey_firmware_target_for_state "$mode" || :)
                if [[ $hotkey_sync_receipt_fresh != yes ]]; then
                    if [[ $before_hotkey_sync_known == yes && $after_hotkey_sync_sequence == "$before_hotkey_sync_sequence" ]]; then
                        echo 'Fn+F5 的 EC 切档已确认，但固件同步 sequence 未增加；旧回执不作为本次同步成功证明。'
                    elif [[ $before_hotkey_sync_known != yes ]]; then
                        echo 'Fn+F5 的 EC 切档已确认，但没有按键前的数值型固件同步 sequence，无法把已有回执归因于本次按键。'
                    elif [[ -z $after_hotkey_sync_sequence ]]; then
                        echo 'Fn+F5 的 EC 切档已确认，但本次固件同步 sequence 缺失或类型无效。'
                    elif (( 10#$after_hotkey_sync_sequence > 10#$before_hotkey_sync_sequence + 1 )); then
                        echo 'Fn+F5 的 EC 切档已确认，但观察到多个固件同步序号变化，无法确认单次按键结果。'
                    else
                        echo "Fn+F5 的 EC 切档已确认，但没有本次最终固件同步回执（status=${hotkey_sync_status:-未发布}）。"
                    fi
                elif [[ -z $expected_hotkey_target || $hotkey_sync_target != "$expected_hotkey_target" ]]; then
                    echo "EC 目标与本次固件同步目标不一致（EC family=${mode}，sync target=${hotkey_sync_target:-未发布}）；不能确认固件同步。"
                else
                    case "$hotkey_sync_status" in
                        verified) echo "本次 EC 切档与 OEM PowerMode=${hotkey_sync_target} 的写入及读回均已确认。"; echo '这只确认 OEM 保存字段，不证明 BIOS Setup 菜单显示。';;
                        already-matched) echo "本次 EC 切档已确认；OEM PowerMode=${hotkey_sync_target} 原本匹配，读回确认且未重复写入。"; echo '这只确认 OEM 保存字段，不证明 BIOS Setup 菜单显示。';;
                        ec-applied-efi-*) echo "本次 EC 切档已确认，但 OEM PowerMode 同步是部分结果（${hotkey_sync_status}，${hotkey_sync_reason:-reason 未发布}）。"; echo '不要把 EC 切档成功当作固件保存成功。';;
                        ec-failed) echo 'EC 切档与固件回执互相矛盾；固件值未确认。';;
                        *) echo "本次 EC 切档已确认，但固件同步状态未确认（${hotkey_sync_status:-未发布}）。";;
                    esac
                fi
            elif [[ $key == F5 && $state == "$mode" && $resident == resident-v3 ]]; then
                echo '切档状态已读回，但缺少可归因于本次 Fn+F5 的 176 事件证据；不能确认本次 EC 切档或固件同步。'
            else
                echo '收到切档回执，但通知/状态或固件事件证据不完整；没有确认写入。'
            fi;;
        *:fan-on|*:fan-auto)
            if [[ $key == F4 && $before_fan_known == yes && $after_fan_known == yes && $after_fan -gt $before_fan && $before_wmi_known == yes && $after_wmi_known == yes && $after_wmi -gt $before_wmi && $(field "$rows" F1FanBoost) == ${mode#fan-} ]] && valid_state "$state" && ! fault_state "$state"; then
                echo "已确认风扇开关：$(field "$rows" F1FanBoost)"
            else
                echo '收到风扇回执，但计数、WMI 或实际状态证据不完整；没有确认写入。'
            fi;;
        *:fault) echo "驱动已停用自动切档（状态=${state:-空}）；不要反复按键或跑负载。";;
        *pending) echo '已收到按键，尚未读回最终结果；没有确认写入。';;
        *) echo "没有取得有效结果（通知=${after:-空}，状态=${state:-空}）；没有确认写入。";;
    esac
    sleep 2
    line=$(cat "$dir/notice-last" 2>/dev/null || :)
    echo "历史助手处理记录（不代表屏幕实际显示）：${line:-无}"
    echo "历史助手读取与显示方式记录：$(cat "$dir/notice-path" 2>/dev/null || :)"
}
valid_build() {
    [[ $1 =~ ^build-[A-Za-z0-9]{6}$ && ! -L "$dir/$1" && -O "$dir/$1" ]] || return 1
    local app="$dir/$1/F1 Modes.app"
    [[ -d "$app" && ! -L "$app" && -O "$app" ]] &&
        [[ $(plutil -extract CFBundleIdentifier raw -o - "$app/Contents/Info.plist") == "$label" ]] &&
        codesign --verify --strict "$app"
}
payload_id() {
    local digest
    digest=$(shasum -a 256 < "$TOOLS_DIR/Notify.js") || return 1
    printf '1:%s\n' "${digest%% *}"
}
matches_payload() {
    valid_build "$1" && [[ $(cat "$dir/$1/source-id" 2>/dev/null) == "$payload" ]]
}
safe_dirs() {
    [[ ! -L "$dir" && ! -L "$agents" && ! -L "$plist" ]] &&
        [[ ! -e "$dir" || ( -d "$dir" && -O "$dir" ) ]] &&
        [[ ! -e "$agents" || ( -d "$agents" && -O "$agents" ) ]]
}
# Serialize App and CLI mutations. The OS releases the lock even on interruption.
case "$mode" in
    --uninstall|install|--app-install|--app-reinstall)
        if [[ ${2:-} != locked ]]; then
            safe_dirs || exit 1
            mkdir -p "$dir"
            exec /usr/bin/perl -MFcntl=:DEFAULT,:flock,F_SETFD -e '
                sysopen(my $lock, shift, O_RDWR|O_CREAT|O_NOFOLLOW, 0600) or die $!;
                flock($lock, LOCK_EX) and fcntl($lock, F_SETFD, 0) or die $!;
                exec "/bin/bash", "--", @ARGV or die $!;
            ' "$dir/.manage-lock" "$TOOLS_DIR/Install-Notifications.command" "$mode" locked
        fi;;
esac
case "$mode" in
    --app-state)
        # Exit status is the fixed, read-only protocol consumed by the App.
        safe_dirs || exit 1
        [[ ! -d "$dir/auto-disabled" ]] || exit 12
        if [[ ! -f "$plist" && ! -e "$dir/installed-08" && ! -f "$agents/$legacy.plist" ]] &&
           ! launchctl print "$domain/$label" >/dev/null 2>&1 &&
           ! launchctl print "$domain/$legacy" >/dev/null 2>&1; then exit 10; fi
        payload=$(payload_id)
        build=$(cat "$dir/installed-08" 2>/dev/null || :)
        matches_payload "$build" || exit 11
        bundle="$dir/$build/F1 Modes.app"
        exe=$(plutil -extract CFBundleExecutable raw -o - "$bundle/Contents/Info.plist") || exit 11
        [[ -n $exe && $exe != */* && -x "$bundle/Contents/MacOS/$exe" && -f "$plist" &&
           $(plutil -extract ProgramArguments.0 raw -o - "$plist") == "$bundle/Contents/MacOS/$exe" ]] || exit 11
        service=$(launchctl print "$domain/$label" 2>/dev/null) || exit 11
        grep -Eq '^[[:space:]]*state = running[[:space:]]*$' <<< "$service" || exit 11
        exit 0;;
    --status) status_report; exit 0;;
    --check-pad)
        rows=$(snapshot); before=$(field "$rows" F1PadNotice)
        if [[ -z $before ]]; then echo '没有触控板驱动回执；请检查是否已载入 0.9.0。'; exit 1; fi
        echo "当前回执=${before}。请双击一次触控板左上角指示灯位置。"
        for ((i=0;i<15;i++)); do
            sleep 1; rows=$(snapshot); after=$(field "$rows" F1PadNotice)
            [[ -n $after && $after != "$before" ]] && break
        done
        echo "触控板回执=${after:-无}；动作=$(field "$rows" F1PadAction)；次数=$(field "$rows" F1PadEvents)；详情=$(field "$rows" F1PadDetail)；最近固件事件=$(field "$rows" F1LastWmi)"
        case "$after" in
            "$before") echo '未收到新的双击回执。';;
            *:pad-error) echo '收到触控板事件，但输入开关或指示灯没有确认。';;
            *:pad-on|*:pad-off) echo '驱动已确认输入开关和灯位。';;
        esac
        exit 0;;
    --uninstall)
        safe_dirs || exit 1
        mkdir -p "$dir"
        if launchctl print "$domain/$label" >/dev/null 2>&1; then launchctl bootout "$domain/$label"; fi
        rm -f "$plist"
        mkdir -p "$dir/auto-disabled"
        for location in "$dir"/build-??????; do
            if valid_build "${location##*/}"; then
                rm -rf "$location/F1 Modes.app"
                rm -f "$location/source-id"
                rmdir "$location" 2>/dev/null || :
            fi
        done
        rm -f "$dir/installed-08" "$dir/notice-request"
        echo '已卸载当前用户的通知助手；切档驱动不受影响。'
        exit 0;;
    --check) diagnose; exit 0;;
    --check-fan) diagnose F4; exit 0;;
    install|--app-install|--app-reinstall) ;;
    *) exit 2;;
esac
safe_dirs || exit 1
if [[ $mode == --app-install ]]; then
    rc=0; /bin/bash "$TOOLS_DIR/Install-Notifications.command" --app-state || rc=$?
    case $rc in 0|12) exit "$rc";; 10|11) ;; *) exit 1;; esac
fi
payload=$(payload_id)
mkdir -p "$dir" "$agents"
[[ ! -L "$dir" && -O "$dir" && -w "$dir" && -w "$agents" ]] || {
    echo '新提示目录或 LaunchAgents 不可写；没有卸载旧服务。请检查下方权限，不要用 sudo。'
    ls -ldeO "$dir" "$agents" || :; exit 1
}
staging=$(mktemp -d "$dir/.install-XXXXXX")
newplist=''
cleanup() {
    [[ -z $newplist ]] || rm -f "$newplist"
    rm -rf "$staging"
}
trap cleanup EXIT
upsert() {
    local op=-insert
    if plutil -type "$1" "$info" >/dev/null 2>&1; then op=-replace; fi
    plutil "$op" "$1" "$2" "$3" "$info"
}
build=$(cat "$dir/installed-08" 2>/dev/null || :)
if [[ $mode == --app-reinstall ]] || ! matches_payload "$build"; then
    location=$(mktemp -d "$dir/build-XXXXXX")
    build=${location##*/}
    bundle="$location/F1 Modes.app"
    info="$bundle/Contents/Info.plist"
    # Keep the signed bundle at its final location during upgrades.
    osacompile -s -l JavaScript -o "$bundle" "$TOOLS_DIR/Notify.js"
    upsert CFBundleIdentifier -string "$label"
    upsert LSUIElement -bool YES
    codesign --force --sign - "$bundle"
    valid_build "$build"
    printf '%s\n' "$payload" > "$location/source-id"
fi
bundle="$dir/$build/F1 Modes.app"
info="$bundle/Contents/Info.plist"
exe=$(plutil -extract CFBundleExecutable raw -o - "$info")
[[ -n $exe && $exe != */* && -x "$bundle/Contents/MacOS/$exe" ]]
job="$staging/$label.plist"
plutil -create xml1 "$job"
plutil -insert Label -string "$label" "$job"
plutil -insert ProgramArguments -xml '<array/>' "$job"
plutil -insert ProgramArguments.0 -string "$bundle/Contents/MacOS/$exe" "$job"
plutil -insert LimitLoadToSessionType -string Aqua "$job"
plutil -insert RunAtLoad -bool YES "$job"
plutil -insert KeepAlive -xml '<dict><key>SuccessfulExit</key><false/></dict>' "$job"
plutil -lint "$job" >/dev/null
newplist=$(mktemp "$agents/.$label.XXXXXX")
install -m 0644 "$job" "$newplist"
if [[ -f "$plist" ]]; then cp "$plist" "$staging/previous.plist"; fi
loaded=no; changed=no
if launchctl print "$domain/$label" >/dev/null 2>&1; then loaded=yes; fi
if ! cmp -s "$job" "$plist"; then changed=yes; fi
if [[ $loaded == no || $changed == yes ]]; then
    if [[ $loaded == yes ]]; then launchctl bootout "$domain/$label"; fi
    if ! { { [[ $changed == no ]] || mv -f "$newplist" "$plist"; } &&
           prepare_smoke && launchctl enable "$domain/$label" && launchctl bootstrap "$domain" "$plist"; }; then
        if [[ $changed == yes ]]; then
            if [[ -f "$staging/previous.plist" ]]; then mv -f "$staging/previous.plist" "$plist"; else rm -f "$plist"; fi
        fi
        if [[ $loaded == yes && -f "$plist" ]]; then launchctl bootstrap "$domain" "$plist" || :; fi
        rm -f "$dir/notice-request"
        echo '新版服务未能启动。请查看上方的 launchctl 错误。'; exit 1
    fi
else
    prepare_smoke
    launchctl kickstart "$domain/$label"
fi
echo '已注册当前用户提示服务。若出现通知授权，选“允许”。'
if smoke; then
    if [[ -e "$agents/$legacy.plist" ]] || launchctl print "$domain/$legacy" >/dev/null 2>&1; then
        if launchctl disable "$domain/$legacy"; then
            if launchctl print "$domain/$legacy" >/dev/null 2>&1; then
                launchctl bootout "$domain/$legacy" || echo '旧版仍可能在运行；新助手已应答。'
            fi
        else echo '旧版登录项未能停用；不需要删除旧 App。'; fi
    fi
else
    echo '尚未确认新助手能发出通知；旧服务保持原状。'
    if [[ $mode != install ]]; then
        launchctl bootout "$domain/$label" || :
        if [[ -f "$staging/previous.plist" ]]; then
            mv -f "$staging/previous.plist" "$plist"
            if [[ $loaded == yes ]]; then launchctl bootstrap "$domain" "$plist" || :; fi
        else rm -f "$plist"; fi
        exit 1
    fi
fi
printf '%s\n' "$build" > "$staging/build"
mv -f "$staging/build" "$dir/installed-08"
if [[ -d "$dir/auto-disabled" ]]; then rmdir "$dir/auto-disabled"; fi
echo '自检结束。可直接双击触控板左上角；只检查触控板请运行 --check-pad。'
