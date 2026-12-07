#!/bin/bash
# Exercise user-domain selection, terminal diagnostics and rollback without macOS or hardware.
set -eu
set -o pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
tools_dir="$t/F1 Tools/Tools"
mkdir -p "$tools_dir"
resources="$root/app/F1Console.app/Contents/Resources/Notifications"
cp "$resources/Install-Notifications.command" "$resources/Notify.js" "$tools_dir/"
export tools_dir
script="$tools_dir/Install-Notifications.command"
if [[ -n ${TEST_BASH:-} ]]; then
    bash() { "$TEST_BASH" "$@"; }
else
    bash() { command bash "$@"; }
fi
export -f bash
export HOME="$t/home" appdir="$t/home/Library/Application Support/F1Profile-Notice2"
mkdir -p "$HOME/Desktop"
if SUDO_USER=example bash "$script" >"$t/refused" 2>&1; then exit 1; fi
grep -q '不要用 sudo' "$t/refused"; [[ ! -e "$HOME/Library" ]]
if (( EUID==0 )); then echo 'Run tests as an ordinary user' >&2; exit 1; fi
unset SUDO_USER
if ! command -v shasum >/dev/null; then
    shasum() { [[ "$*" == '-a 256' ]] && sha256sum; }
    export -f shasum
fi
export uid_expected="$(id -u)" result_mode=changed
export legacy=local.mechrevo.f1profile.notice
legacyapp="$HOME/Library/Application Support/F1Profile/F1 Modes.app"
agents="$HOME/Library/LaunchAgents"
mkdir -p "$legacyapp" "$agents"
printf 'old application\n' > "$legacyapp/original"
printf 'old plist\n' > "$agents/$legacy.plist"
chmod 0444 "$legacyapp/original" "$agents/$legacy.plist"
touch "$HOME/legacy-loaded"
mv() {
    local item
    for item in "$@"; do
        if [[ $item == *.app || $item == *.app/* ]]; then
            echo 'app rename forbidden' >> "$HOME/unsafe"
            return 1
        fi
    done
    command mv "$@"
}
uuidgen() {
    local value
    value=$(cat "$HOME/uuid-counter" 2>/dev/null || echo 0); value=$((value+1))
    printf '%s\n' "$value" > "$HOME/uuid-counter"
    printf 'aaaaaaaa-aaaa-aaaa-aaaa-%012d\n' "$value"
}
osacompile() {
    [[ "$6" == "$tools_dir/Notify.js" && -f "$6" ]] || return 1
    [[ "$5" == "$appdir"/build-??????/"F1 Modes.app" && ! -e "$5" ]] || return 1
    mkdir -p "$5/Contents/MacOS"; touch "$5/Contents/Info.plist" "$5/Contents/MacOS/applet"; chmod +x "$5/Contents/MacOS/applet"
    echo compile >> "$HOME/compilations"
}
plutil() {
    case "$1:$2" in
        -type:*) return 1;;
        -extract:CFBundleExecutable) echo applet;;
        -extract:CFBundleIdentifier) cat "${!#}";;
        -extract:ProgramArguments.0) cat "${!#}";;
        -insert:CFBundleIdentifier) echo "$4" > "${!#}";;
        -create:xml1) touch "$3";;
        -insert:ProgramArguments.0) echo "$4" > "${!#}";;
    esac
}
codesign() { :; }
launchctl() {
    [[ ${no_gui:-no} != yes ]] || return 1
    [[ $2 == "gui/$uid_expected" || $2 == "gui/$uid_expected/$legacy" || $2 == "gui/$uid_expected/${legacy}2" ]] || return 1
    if [[ $2 == "gui/$uid_expected/$legacy" ]]; then
        case "$1" in
            print) [[ -e "$HOME/legacy-loaded" ]];;
            disable) touch "$HOME/legacy-disabled";;
            bootout) rm -f "$HOME/legacy-loaded";;
            *) return 1;;
        esac; return $?
    fi
    case "$1" in
        bootstrap)
            if [[ -e "$HOME/fail-next" ]]; then rm "$HOME/fail-next"; return 1; fi
            touch "$HOME/loaded"
            if [[ -f "$appdir/notice-request" && ! -e "$HOME/no-ack" ]]; then printf '%s sent' "$(sed 's/^quiet //' "$appdir/notice-request")" >"$appdir/notice-ack"; fi;;
        kickstart) printf '%s sent' "$(sed 's/^quiet //' "$appdir/notice-request")" >"$appdir/notice-ack";;
        print)
            if [[ $2 != "gui/$uid_expected" ]]; then [[ -f "$HOME/loaded" ]] || return 1; fi
            echo 'state = running';;
        bootout) rm -f "$HOME/loaded";;
    esac
}
pmset() { echo "Now drawing from '${supply:-AC Power}'"; }
sleep() { :; }
ioreg() {
    n=$(cat "$HOME/reads" 2>/dev/null || echo 0); echo $((n+1)) > "$HOME/reads"
    local state=armed notice=0:ready fan=auto keycount=0 wmicount=0 lastwmi=65535
    local hotkey_seq=${hotkey_sync_sequence:-} hotkey_status=${hotkey_sync_status:-} hotkey_target=${hotkey_sync_target:-} hotkey_reason=${hotkey_sync_reason:-}
    if [[ ${cold_ready:-} == yes ]]; then state=${cold_state:-unrecognized-image-or-controls}; fi
    if [[ $result_mode == fault ]]; then state=switch-failed-unconfirmed; notice=1:fault; fi
    if [[ $result_mode == changed && $n -gt 0 ]]; then state=gaming; notice=1:gaming; wmicount=1; lastwmi=176; fi
    if [[ $result_mode == counter-only && $n -gt 0 ]]; then wmicount=1; lastwmi=176; fi
    if [[ $result_mode == dc && $n == 1 ]]; then notice=1:pending; wmicount=1; lastwmi=176; fi
    if [[ $result_mode == dc && $n -gt 1 ]]; then state=gaming; notice=2:gaming; wmicount=2; lastwmi=176; fi
    if [[ $result_mode == fan && $n == 1 ]]; then notice=1:fan-pending; wmicount=1; lastwmi=164; fi
    if [[ $result_mode == fan && $n -gt 1 ]]; then state=armed; notice=2:fan-on; fan=on; keycount=1; wmicount=2; lastwmi=164; fi
    if [[ $result_mode == wrong-wmi && $n -gt 0 ]]; then state=gaming; notice=1:gaming; wmicount=1; lastwmi=164; fi
    if [[ $result_mode == missing-wmi && $n -gt 0 ]]; then state=gaming; notice=1:gaming; wmicount=missing; lastwmi=176; fi
    if [[ $result_mode == multiple-wmi && $n -gt 0 ]]; then state=gaming; notice=1:gaming; wmicount=2; lastwmi=176; fi
    if [[ $result_mode == fault-after && $n -gt 0 ]]; then state=switch-failed-restored; notice=1:fan-on; fan=on; keycount=1; wmicount=2; lastwmi=164; fi
    if [[ $result_mode == pending && $n -gt 0 ]]; then notice=1:fan-pending; fi
    if [[ ${hotkey_sync_advance:-no} == yes && $n -gt 0 && $hotkey_seq =~ ^[0-9]+$ ]]; then
        hotkey_seq=$((10#$hotkey_seq + 1))
        hotkey_status=${hotkey_sync_after_status:-verified}
        hotkey_target=${hotkey_sync_after_target:-1}
        hotkey_reason=${hotkey_sync_after_reason:-efi-written}
    fi
    printf '"F1Capabilities" = "%s"\n"F1State" = "%s"\n"F1Notice" = "%s"\n' "${caps:-resident-v1}" "$state" "$notice"
    printf '"F1FanBoost" = "%s"\n"F1FanKeys" = "%s"\n"F1WmiEvents" = "%s"\n"F1LastWmi" = "%s"\n' "$fan" "$keycount" "$wmicount" "$lastwmi"
    if [[ -n ${mode_count:-} ]]; then printf '"F1ModeKeys" = %s\n' "$mode_count"; fi
    printf '"F1ConsoleVersion" = 1\n"F1ConsoleCapabilities" = "console-v1"\n"F1ConsoleHardwareCapabilities" = "ec:15"\n"F1ConsolePerformance" = 2\n"F1ConsolePresetRequest" = 4\n"F1ConsolePresetTarget" = 2\n"F1ConsolePresetStatus" = "applied"\n"F1InitialA" = "captured-A"\n"F1Armed" = "no"\n'
    printf '"F1ConsolePresetWorkMs" = 4127\n"F1ConsolePresetEcMs" = 4104\n"F1ConsolePresetEfiMs" = 23\n'
    printf '"F1ConsolePresetEcBreakdown" = "CTXT:10/1000 MARK:6/1800 CCTX:29/360 SCAS:26/240"\n'
    if [[ -n $hotkey_seq ]]; then
        printf '"F1ConsoleHotkeyFirmwareSyncSequence" = %s\n' "$hotkey_seq"
        [[ -z $hotkey_target ]] || printf '"F1ConsoleHotkeyFirmwareSyncTarget" = %s\n' "$hotkey_target"
        [[ -z $hotkey_status ]] || printf '"F1ConsoleHotkeyFirmwareSyncStatus" = "%s"\n' "$hotkey_status"
        [[ -z $hotkey_reason ]] || printf '"F1ConsoleHotkeyFirmwareSyncReason" = "%s"\n' "$hotkey_reason"
    fi
    if [[ ${cold_start_string:-} == yes ]]; then printf '"F1ConsoleColdStart" = "%s"\n' "${cold_start:-1}"; elif [[ -n ${cold_start:-} ]]; then printf '"F1ConsoleColdStart" = %s\n' "$cold_start"; fi
    if [[ ${pad_test:-} == yes ]]; then
        if [[ $n == 0 ]]; then echo '"F1PadNotice" = "0:ready"'; else echo '"F1PadNotice" = "1:pad-off"'; fi
    fi
}
export -f uuidgen osacompile plutil codesign launchctl pmset sleep ioreg mv
no_gui=yes result_mode=unchanged caps=unavailable bash "$script" --status >"$t/status"
grep -q 'F1ConsoleVersion' "$t/status"
grep -q 'F1ConsoleCapabilities' "$t/status"
grep -q 'F1ConsoleHardwareCapabilities' "$t/status"
grep -q 'F1ConsolePerformance' "$t/status"
grep -q 'F1ConsolePresetRequest' "$t/status"
grep -q 'F1ConsoleColdStart' "$t/status" && exit 1
grep -q 'F1InitialA' "$t/status"
grep -q '控制台 ABI=1' "$t/status"
grep -q '硬件能力=ec:15' "$t/status"
no_gui=yes result_mode=unchanged caps=resident-v3 mode_count=3 bash "$script" --status >"$t/status-f5"
grep -q 'Fn+F5 固件计数=3（收到按键，不代表已切档）' "$t/status-f5"
grep -q '最近 App 请求 #4：EC 切档与核对=4104 ms；EFI 同步=23 ms' "$t/status-f5"
grep -q 'EC 调用（次数/毫秒）：CTXT:10/1000 MARK:6/1800 CCTX:29/360 SCAS:26/240' "$t/status-f5"
rm -f "$HOME/reads"
no_gui=yes cold_start=1 caps=resident-v2 bash "$script" --status >"$t/status-cold"
grep -q 'F1ConsoleColdStart" = 1' "$t/status-cold"
grep -q 'F1ConsolePresetRequest' "$t/status-cold"
[[ $(cat "$HOME/reads") == 1 ]]
rm -f "$HOME/reads"
result_mode=unchanged caps=unavailable bash "$script" --check >"$t/unarmed"
grep -q 'F1InitialA' "$t/unarmed"
grep -q '没有读到有效常驻驱动版本标记' "$t/unarmed"
! grep -q '现在短按' "$t/unarmed"
rm -f "$HOME/reads"
osd_path="$HOME/Library/Application Support/F1Console/osd-suppress"
mkdir -p "$osd_path"
no_gui=yes result_mode=unchanged bash "$script" --status >"$t/osd-directory"
grep -q 'OSD 提示抑制：unknown(directory)' "$t/osd-directory"
rm -f "$HOME/reads"
rmdir "$osd_path"
printf '1\n' > "$osd_path"
chmod 000 "$osd_path"
if [[ ! -r $osd_path ]]; then
    no_gui=yes result_mode=unchanged bash "$script" --status >"$t/osd-unreadable"
    grep -q 'OSD 提示抑制：unknown(unreadable)' "$t/osd-unreadable"
fi
rm -f "$HOME/reads"
chmod 600 "$osd_path"
tr() { return 1; }
export -f tr
no_gui=yes result_mode=unchanged bash "$script" --status >"$t/osd-read-error"
grep -q 'OSD 提示抑制：unknown(read-error)' "$t/osd-read-error"
unset -f tr
rm -f "$HOME/reads"
rm "$osd_path"
touch "$HOME/fail-next"
if bash "$script" | cat >"$t/failed"; then exit 1; fi
[[ -f "$HOME/legacy-loaded" && ! -e "$HOME/legacy-disabled" && ! -f "$agents/${legacy}2.plist" ]]
touch "$HOME/no-ack"
bash "$script" | cat >"$t/timedout"
grep -q '旧服务保持原状' "$t/timedout"
[[ -f "$HOME/legacy-loaded" && ! -f "$HOME/legacy-disabled" ]]; rm "$HOME/no-ack"
bash "$script" | cat >"$t/result"
grep -q '助手已收到自检' "$t/result"
bash "$script" --check >"$t/f5"; grep -q '本次 EC 切档已读回确认' "$t/f5"
[[ ! -e "$HOME/legacy-loaded" && -f "$HOME/legacy-disabled" ]]
[[ $(cat "$legacyapp/original") == 'old application' && $(cat "$agents/$legacy.plist") == 'old plist' && ! -e "$HOME/unsafe" ]]
[[ $(wc -l < "$HOME/compilations") -eq 2 ]] # Failed bootstrap was never marked installed.
[[ ! -e "$appdir/notice-request" ]]
result_mode=fault bash "$script" --check >"$t/fault"
grep -q '驱动已报故障' "$t/fault"; ! grep -q '现在短按' "$t/fault"
result_mode=unchanged bash "$script" --check >"$t/unchanged"
grep -q '没有新的驱动回执' "$t/unchanged"
rm -f "$HOME/reads"
cold_ready=yes cold_start=1 caps=resident-v2 bash "$script" --check >"$t/cold-ready"
grep -q 'F1ConsoleColdStart" = 1' "$t/cold-ready"
grep -q '数值型 F1ConsoleColdStart=1；无需执行按键诊断，请直接打开 F1Console' "$t/cold-ready"
! grep -q '现在短按\|驱动状态不可用于诊断' "$t/cold-ready"
rm -f "$HOME/reads"
cold_ready=yes cold_state=cold-start-ready cold_start=1 caps=resident-v2 bash "$script" --check >"$t/cold-ready-state"
grep -q '状态=cold-start-ready' "$t/cold-ready-state"
grep -q '数值型 F1ConsoleColdStart=1；无需执行按键诊断，请直接打开 F1Console' "$t/cold-ready-state"
! grep -q '现在短按\|驱动状态不可用于诊断' "$t/cold-ready-state"
rm -f "$HOME/reads"
cold_ready=yes cold_state=cold-start-ready caps=resident-v2 bash "$script" --check >"$t/cold-ready-state-no-token"
grep -q '状态=cold-start-ready' "$t/cold-ready-state-no-token"
! grep -q '数值型 F1ConsoleColdStart=1；' "$t/cold-ready-state-no-token"
grep -q '驱动状态不可用于诊断' "$t/cold-ready-state-no-token"
! grep -q '现在短按' "$t/cold-ready-state-no-token"
rm -f "$HOME/reads"
cold_ready=yes cold_start=1 cold_start_string=yes caps=resident-v2 bash "$script" --check >"$t/cold-string"
grep -q 'F1ConsoleColdStart" = "1"' "$t/cold-string"
! grep -q '数值型 F1ConsoleColdStart=1；' "$t/cold-string"
rm -f "$HOME/reads"
result_mode=counter-only caps=resident-v2 bash "$script" --check >"$t/counter-only"
grep -q '底层计数或 WMI 已变化' "$t/counter-only"
rm -f "$HOME/reads"
result_mode=dc supply='Battery Power' caps=resident-v2 bash "$script" --check >"$t/dc"
grep -q '本次 EC 切档已读回确认' "$t/dc"; grep -q '2:gaming' "$t/dc"
supply='Battery Power' caps=resident-v1 bash "$script" --check >"$t/old-dc"
! grep -q '现在短按' "$t/old-dc"
caps=resident-v2 bash "$script" --check-fan >"$t/old-fan"
grep -q '没有 Fn+F4 强冷功能' "$t/old-fan"
! grep -q '现在短按' "$t/old-fan"
mv "$appdir/installed-08" "$appdir/installed-07"
previous_build=$(cat "$appdir/installed-07")
rm -f "$HOME/reads"
result_mode=fan supply='Battery Power' caps=resident-v3 bash "$script" >"$t/upgrade"
upgraded_build=$(cat "$appdir/installed-08")
[[ $(wc -l < "$HOME/compilations") -eq 3 && $previous_build != "$upgraded_build" && $(cat "$appdir/installed-07") == "$previous_build" ]]
! grep -q '现在短按' "$t/upgrade"
rm -f "$HOME/reads"
result_mode=fan supply='Battery Power' caps=resident-v3 bash "$script" >"$t/reused"
[[ $(wc -l < "$HOME/compilations") -eq 3 && $(cat "$appdir/installed-08") == "$upgraded_build" ]]
result_mode=fan supply='Battery Power' caps=resident-v3 bash "$script" --check-fan >"$t/f4"
grep -q '已确认风扇开关：on' "$t/f4"
rm -f "$HOME/reads"
result_mode=pending caps=resident-v3 bash "$script" --check-fan >"$t/pending"
grep -q '尚未读回最终结果' "$t/pending"; ! grep -q '已确认风扇开关：' "$t/pending"
rm -f "$HOME/reads"
result_mode=changed caps=resident-v3 bash "$script" --check-fan >"$t/wrong-key"
grep -q '通知/状态或固件事件证据不完整' "$t/wrong-key"
rm -f "$HOME/reads"
result_mode=changed caps=resident-v3 bash "$script" --check >"$t/v3-f5"
grep -q '本次 EC 切档已读回确认' "$t/v3-f5"
grep -q '176=Fn+F5' "$t/v3-f5"
rm -f "$HOME/reads"
result_mode=changed caps=resident-v3 hotkey_sync_sequence=8 hotkey_sync_status=idle hotkey_sync_after_status=already-matched hotkey_sync_after_reason=already-matched hotkey_sync_advance=yes bash "$script" --check >"$t/f5-sync-already"
grep -q 'sequence 8 -> 9' "$t/f5-sync-already"
grep -q 'OEM PowerMode=1 原本匹配，读回确认且未重复写入' "$t/f5-sync-already"
rm -f "$HOME/reads"
result_mode=changed caps=resident-v3 hotkey_sync_sequence=12 hotkey_sync_status=verified hotkey_sync_target=1 hotkey_sync_reason=efi-written hotkey_sync_advance=yes bash "$script" --check >"$t/f5-sync-written"
grep -q 'sequence 12 -> 13' "$t/f5-sync-written"
grep -q 'OEM PowerMode=1 的写入及读回均已确认' "$t/f5-sync-written"
rm -f "$HOME/reads"
result_mode=changed caps=resident-v3 hotkey_sync_sequence=21 hotkey_sync_status=verified hotkey_sync_target=1 hotkey_sync_reason=old-receipt bash "$script" --check >"$t/f5-sync-stale"
grep -q 'sequence 21 -> 21' "$t/f5-sync-stale"
grep -q 'sequence 未增加；旧回执不作为本次同步成功证明' "$t/f5-sync-stale"
! grep -q 'OEM PowerMode=1 的写入及读回均已确认' "$t/f5-sync-stale"
rm -f "$HOME/reads"
result_mode=changed caps=resident-v3 hotkey_sync_sequence=5 hotkey_sync_status=verified hotkey_sync_target=1 hotkey_sync_reason=pending hotkey_sync_advance=yes hotkey_sync_after_status=ec-applied-efi-read-failed hotkey_sync_after_reason=efi-error bash "$script" --check >"$t/f5-sync-partial"
grep -q 'sequence 5 -> 6' "$t/f5-sync-partial"
grep -q 'OEM PowerMode 同步是部分结果（ec-applied-efi-read-failed，efi-error）' "$t/f5-sync-partial"
rm -f "$HOME/reads"
result_mode=wrong-wmi caps=resident-v3 bash "$script" --check >"$t/wrong-wmi"
grep -q '缺少可归因于本次 Fn+F5 的 176 事件证据' "$t/wrong-wmi"
! grep -q '本次 EC 切档已读回确认' "$t/wrong-wmi"
rm -f "$HOME/reads"
result_mode=missing-wmi caps=resident-v3 bash "$script" --check >"$t/missing-wmi"
grep -q '缺少可归因于本次 Fn+F5 的 176 事件证据' "$t/missing-wmi"
! grep -q '本次 EC 切档已读回确认' "$t/missing-wmi"
rm -f "$HOME/reads"
result_mode=multiple-wmi caps=resident-v3 bash "$script" --check >"$t/multiple-wmi"
grep -q '本次 EC 切档已读回确认' "$t/multiple-wmi"
rm -f "$HOME/reads"
result_mode=fault-after caps=resident-v3 bash "$script" --check-fan >"$t/fault-after"
! grep -q '已确认风扇开关：' "$t/fault-after"
grep -q '没有确认写入' "$t/fault-after"
rm -f "$HOME/reads"
result_mode=fan supply='AC Power' caps='resident-v3,console-v1' bash "$script" --check-fan >"$t/expanded-fan"
grep -q '已确认风扇开关：on' "$t/expanded-fan"
grep -q '固件事件总数 0 -> 2' "$t/expanded-fan"
mkdir -p "$HOME/Library/Application Support/F1Console"
printf ' 1 \n' > "$HOME/Library/Application Support/F1Console/osd-suppress"
result_mode=unchanged bash "$script" --check >"$t/osd-padded"
grep -q 'OSD 提示抑制：on' "$t/osd-padded"
printf '0\n' > "$HOME/Library/Application Support/F1Console/osd-suppress"
result_mode=unchanged bash "$script" --check >"$t/osd-off"
grep -q 'OSD 提示抑制：off' "$t/osd-off"
rm "$HOME/Library/Application Support/F1Console/osd-suppress"
rm -f "$HOME/reads"
caps='resident-v3,resident-v2' bash "$script" --check >"$t/conflict"
grep -q '版本标记冲突' "$t/conflict"
rm -f "$HOME/reads"
caps='resident-v30,console-v1' bash "$script" --check >"$t/malformed"
grep -q '没有读到有效常驻驱动版本标记' "$t/malformed"
rm -f "$HOME/reads"
pad_test=yes bash "$script" --check-pad >"$t/pad"; grep -q '驱动已确认输入开关和灯位' "$t/pad"
rmdir "$HOME/Desktop"
bash "$script" --check >"$t/no-desktop"
[[ ! -e "$HOME/Desktop" ]]
expect_state() {
    local rc=0
    bash "$script" --app-state || rc=$?
    [[ $rc == "$1" ]]
}
expect_state 0
printf '\n// new helper\n' >> "$tools_dir/Notify.js"
expect_state 11
touch "$HOME/no-ack"
if bash "$script" --app-install; then exit 1; fi
[[ $(cat "$appdir/installed-08") == "$upgraded_build" && -f "$HOME/loaded" ]]
grep -Fq "$upgraded_build/" "$agents/${legacy}2.plist"
rm "$HOME/no-ack"
bash "$script" --app-install
expect_state 0
current_build=$(cat "$appdir/installed-08")
[[ $current_build != "$upgraded_build" ]]
rm "$HOME/loaded"
expect_state 11
bash "$script" --app-install
expect_state 0
[[ $(cat "$appdir/installed-08") == "$current_build" ]]
bash "$script" --app-reinstall
[[ $(cat "$appdir/installed-08") != "$current_build" ]]
bash "$script" --uninstall
expect_state 12
[[ ! -f "$HOME/loaded" && ! -e "$agents/${legacy}2.plist" && ! -e "$appdir/$current_build/F1 Modes.app" ]]
rc=0; bash "$script" --app-install || rc=$?; [[ $rc == 12 && ! -f "$HOME/loaded" ]]
mkdir -p "$HOME/fresh"
(export HOME="$HOME/fresh"; expect_state 10; [[ ! -e "$HOME/Library" ]])
bash "$script" --app-reinstall
expect_state 0
echo 'PASS: ordinary-user install, upgrade, rollback, F4/F5 diagnostics on battery, no duplicate builds or desktop reports'
