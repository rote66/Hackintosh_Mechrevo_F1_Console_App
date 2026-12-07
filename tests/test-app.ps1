$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$app = Join-Path $root 'app\F1Console.app'
foreach ($p in @(
  "$app\Contents\Info.plist",
  "$app\Contents\MacOS\F1Console",
  "$app\Contents\Resources\F1Console.js",
  "$app\Contents\Resources\F1Console.icns",
  "$app\Contents\Resources\osd-marker.sh",
  "$app\Contents\Resources\console\index.html",
  "$app\Contents\Resources\console\style.css",
  "$app\Contents\Resources\console\color.css",
  "$app\Contents\Resources\console\app.js",
  "$app\Contents\Resources\console\color.js",
  "$app\Contents\Resources\console\performance.js",
  "$app\Contents\Resources\Diagnostics\Check-Console-Status.command",
  "$app\Contents\Resources\Diagnostics\Check-Key-Route.command",
  "$app\Contents\Resources\Notifications\Notify.js",
  "$app\Contents\Resources\Notifications\Install-Notifications.command",
  "$root\packaging\build-release.ps1"
)) { if (!(Test-Path $p)) { throw "missing $p" } }
$js = Get-Content "$app\Contents\Resources\F1Console.js" -Raw
foreach ($needle in @('F1ConsoleCommand','F1ConsoleValue','F1ConsoleVersion','IORegistryEntrySetCFProperties','display_effect','display_enhance','osd_suppress')) { if ($js.IndexOf($needle) -lt 0) { throw "contract missing: $needle" } }
foreach ($needle in @('F1ConsoleColdStart','APP.displayDialog','buttonReturned','defaultButton:cancelButton','cancelButton:cancelButton','button===cancelButton','button!==acceptButton','standardAdditionsErrorNumber(error)===-128','无法确认 USB 控制接口初始化选择')) { if ($js.IndexOf($needle) -lt 0) { throw "cold-start/USB confirmation contract missing: $needle" } }
if ($js -match "setObjectForKey\([^\n]+F1ConsoleVersion") { throw 'write request must contain exactly two keys; version is read-only' }
foreach ($needle in @('CGSetDisplayTransferByFormula','CGDisplayIsBuiltin','F1ConsoleBacklightIdle','WKWebView','F1ConsoleRender','NSVisualEffectView')) { if ($js.IndexOf($needle) -lt 0) { throw "behavior missing: $needle" } }
$web = (Get-Content "$app\Contents\Resources\console\app.js" -Raw -Encoding utf8) + (Get-Content "$app\Contents\Resources\console\color.js" -Raw -Encoding utf8) + (Get-Content "$app\Contents\Resources\console\performance.js" -Raw -Encoding utf8)
foreach ($needle in @('usb_s5','typec_port','ac_auto_power','osd_suppress','多彩模式','视频模式','上网模式','护眼模式','电影模式','照片模式','色彩增强','通勤模式','平衡模式','坚守模式','效能优先','充电优先','F1Profile 0.9.27','RVER=27/WRDY')) { if ($web.IndexOf($needle) -lt 0) { throw "web setting or app/kext/AML compatibility hint missing: $needle" } }
foreach ($needle in @('f1-performance-status','f1-performance-entry','f1-performance-current','f1-performance-remembered','f1-performance-firmware-saved','f1-oem-readback','oem-readback-details','oem-readback-notes','oem-cpu-curve','firmwarePowerMode','oemFan')) { if ($web.IndexOf($needle) -lt 0) { throw "firmware, OEM, driver, and remembered profile evidence must remain distinct: $needle" } }
$bridge = Get-Content "$app\Contents\Resources\F1Console.js" -Raw -Encoding utf8
foreach ($needle in @('F1ConsoleFirmwarePowerMode','F1ConsoleFanProtectionRecovery','F1ConsoleOEMSampleStatus','F1ConsoleOEMProfileRaw','F1ConsoleOEMSnapshotRaw','F1ConsoleOEMCurveMatch','F1ConsoleOEMFanSelector','F1ConsoleOEMPL1','F1ConsoleOEMPL2','F1ConsoleOEMTableEnabled','F1ConsoleOEMControlGate','F1ConsoleOEMProtectionControl','F1ConsoleOEMTableControl','F1ConsoleOEMFanAlert','F1ConsoleOEMCpuFanDuty','F1ConsoleOEMGpuFanDuty','F1ConsoleOEMCpuFanRpm','F1ConsoleOEMGpuFanRpm','F1ConsolePresetRequest','F1ConsolePresetTarget','F1ConsolePresetStatus','requestBefore+1','ec-applied-efi-','IORegistryEntrySetCFProperties')) { if ($bridge.IndexOf($needle) -lt 0) { throw "typed firmware/OEM telemetry/preset receipt contract missing: $needle" } }
if ($bridge -match '/usr/sbin/nvram\s+-x|firmwareFamilySnapshot|9f33f85c-13ca-4fd1-9c4a-96217722c593:UniWillVariable') { throw 'obsolete raw EFI firmware fallback must be absent; use only the typed driver readback' }
if ($js -match 'win\.center\(\)') { throw 'JXA zero-argument selector win.center must use property syntax' }
if ($js -match 'NSApp\.run\(\)') { throw 'JXA zero-argument selector NSApp.run must use property syntax' }
if ($js.IndexOf('const NSApp=NS.NSApplication.sharedApplication;') -lt 0) { throw 'shared NSApplication instance missing' }
$info = Get-Content "$app\Contents\Info.plist" -Raw
if ($info.IndexOf('<key>CFBundleShortVersionString</key><string>1.3.22</string>') -lt 0 -or $info.IndexOf('<key>CFBundleVersion</key><string>1.3.22</string>') -lt 0) { throw 'app version must be 1.3.22' }
$notice = Get-Content "$app\Contents\Resources\Notifications\Notify.js" -Raw
if ($notice.IndexOf('osd-suppress') -lt 0) { throw 'OSD suppression marker missing' }
Write-Output 'PASS: F1Console.app bundle, typed IORegistry contract, display controls and OSD suppression present'
