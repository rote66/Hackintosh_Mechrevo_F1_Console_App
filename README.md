# Hackintosh F1 控制台 · 机械革命 F1

适用于 PH4TRX1 / i5-11300H / Bios 版本1.09 和本项目已配置的 OpenCore、DSDT 与 Q53 按键补丁。

** Vibe Coding Project**

![F1 控制台界面](docs/F1-MAC-CONSOLE.png)

## 包内文件

```text
app/F1Console.app
EFI/OC/ACPI/SSDT-F1-PROFILE.aml
EFI/OC/ACPI/SSDT-F1-PWRB.aml
EFI/OC/Kexts/F1Profile.kext
```

版本日志/相关测试结果/AI味贼浓的玩意全在docs下。

## 特性
 
 照着windows下F1用的机械革命控制台3.4.15.0进行功能复刻，常用的大部分都实现了

### 已实现功能
- GUI的浅色/深色模式
- 快捷键按下后的相关通知
- 触控板按钮双击关闭
- FN+F5性能模式/禅模式切换
- FN+F4映射为极致强冷（原快捷键为飞行模式，个人认为在黑果下意义不大）
- 显示功能的色彩增强和效果
- 灯光设置
- 设备信息
### 未测试
- 常规设置的USB关机充电和来电自启
- 电池模式设置是否会和win下控制台同步
### 未实现
- 色彩校正
- 显示功能的色温

## 安装与检查

1. 两份 AML 和 kext，修改 `config.plist`，Lilu 应在 F1Profile 前加载。
2. 将 `app/F1Console.app` 放入“应用程序”。
3. 打开「设备信息 → 设备诊断 → 驱动状态」查看只读报告。看到报告提示后才操作。无需挂载 EFI 或打开终端。

![F1 控制台设备信息](docs/F1-MAC-CONSOLE-INFO.png)

**未在其他F1设备上测试，如有问题后果自负**

以下为AI文案：

这个检查不需要 `sudo`，不安装助手、不按键、不写硬件。在电池供电下从禅模式关机，再直接冷启动进 macOS。对于这次报告的 `A0` 空表，采样末字节 `00` 表示 EC 当时读到电池供电（接电为 `01`）。当 macOS 供电、两次完整上下文及独立 RKBC 读回都一致时，预期 `状态=armed`、`F1ConsoleProfileEntry=emptyA0`、`F1ConsoleFanProtectionRecovery=idle`，无需先按 Fn+F5。`F1ConsoleColdStart=0` 在此正常；尚未主动应用任何子档。

接电冷启动，直接进 macOS，不用先进 Windows，也不用按 Fn+F5。先看实际加载的 kext 版本。在 1.3.0 实测的特定起点（`A0/00/00`、控制门关闭、表为空、`0x7C5=0x10`），新驱动先核对供电、板号、整张空表及独立读回。吻合时只尝试一次恢复风扇异常保护；不主动选档，不改 USB 或 BIOS 模式。

`F1ConsoleFanProtectionRecovery=verified` 只说明保护已恢复；另外看到 `状态=armed` 才说明已接管，两者都不是子档位。原本已开启保护的普通起点可直接显示 `idle` 和 `armed`。若恢复停在 `attempted`、`refused`、`readback-failed`，或虽 `verified` 仍未接管，保留此次输出即可，不必等一分钟或反复按键。

`F1ConsoleOEMSampleStatus=sampled` 表示拿到了独立的 EC 采样，即使驱动未接管也能读；缺失、睡眠或读取失败不等于 0。固件保存的 Office/Game、本机记忆的子档、实际读到的风扇曲线分别显示。EFI 的 `known-0` 只能确认固件保存了 Office，不能确认 20/30/40 dB 中的哪一档。

性能页的 CPU 表按原厂 16 行格式解码：升温/降温是曲线阈值，不是 CPU 当前温度；表内占空比也不是风扇当时的转速。当前占空比、RPM、风扇报警 `0x741[5]` 和跳过异常保护配置 `0x7C5[4]` 分别读取。`A0/1E/28` 本身不代表已应用 30 dB，也不授权 USB 写入。

### 冷启动准入表

下表中的“空”指未装入曲线，不能用前三个字节判断。普通会话和借用会话都要求主机与 EC 供电一致、板号及控制读回吻合。借用保持原本已开的门；就绪不表示已经应用任何子档。

| 启动时的 EC 形态 | 电池 | 接电 |
| --- | --- | --- |
| 门关、保护正常，`00/80/A0` 零功耗编码空表，或已启用且完整匹配原厂六档 | 普通接管，可切档 | 同左 |
| 门关、`A0/00/00` 空表、保护字节 `10` | 拒绝 | 独立核对后仅一次恢复保护，再普通接管 |
| 门开、表关、保护正常，`00/80/A0` 空曲线，两个功耗字节与同一套原厂档位吻合 | 核对完整上下文、RKBC 和独立 F1OC 后可按需切档；不写保护位，不自动应用档位 | 同左 |
| 同样的空曲线，但功耗不成对或没有可用于恢复的原厂档位 | 只读；独立核对通过时报告 `blank-curve-no-restorable-power-pair` | 同左 |
| 门开、表关、`A0/1E/28` 空曲线、保护字节 `10` | 拒绝 | 双份上下文、完整 RKBC 和独立 F1OC 均吻合才报告就绪；首次选档或开强冷才恢复保护并借用 |
| 报警、陌生控制位、无人认领的强冷、只匹配部分曲线/功耗、供电冲突 | 拒绝 | 拒绝 |

最后一种接电禅模式在未操作时预期 `cold-start-ready`、数值 `F1ConsoleColdStart=1`、保护恢复 `idle`。两路占空比或转速样本无法核实则不写；`cold-start-oem-proof-unavailable` 表示本次独立检查未通过，不等于风扇坏了。首次明确应用后，`verified` 只证明保护恢复；档位要另外看预设回执与实际档位。结束借用并成功恢复时，曲线回到原来的空表，门保持开启，不会重新跳过异常保护。

首次安装通知助手会提示一次，已有旧版会在后台更新。「设备信息 → 系统信息」可重装或卸载；卸载后不会在下次启动时自动装回。助手管理和设备诊断不需要管理员权限。

## 控制与撤回

- 性能页按原厂 `PowerMode` 的有效读数显示 Office/Game；两族子档各自记忆，未选择则留空。选值本身不写硬件，点击应用才请求切换。极致强冷可独立请求。操作后以驱动回读为准，EC 曲线已切换与固件保存成功是两种结果。
- “关闭 OSD 显示”只隐藏提示，不关闭热键。关机 USB 供电与来电自动开机互斥。即使风扇写入受限，也可以独立读取 USB 配置位；读不到不是“关”，读到“开”也不等于关机后端口正在供电。USB 初始化需另行确认，不会在启动时自动执行。
- 硬件写入只针对已识别的机型、供电和驱动状态；出现保护或读回冲突时不要反复切档。需要撤回时从原 EFI 启动，恢复同一备份里的两份 AML 和 kext。恢复文件不会自动撤销已经保存的设备设置。

## 从源码构建

在配置好工具链的 macOS 或 WSL 2 中，从项目根目录运行：

```bash
bash build.sh
```

在 Windows PowerShell 中也可以从项目根目录运行 `wsl -- bash ./build.sh`。中间产物在 `build/`，发行包在 `dist/F1Console-<App版本>-macOS.zip`。ZIP 只装 App（含通知助手和诊断工具）、kext 和两份 AML。构建不需要 README，也不打包 Markdown。

构建需要 Python 3、Darwin 目标的 Clang 和链接器、MacKernelSDK、Lilu 头文件、ACPICA 的 `iasl`。迁移到其他机器时，按 `build.sh` 指定 `CC`、`CXX`、`LD`、`MAC_KERNEL_SDK`、`IASL` 和 `LILU_HEADERS`（或 `LILU_ARCHIVE`）。构建不替换正在使用的 EFI，不安装 App，也不访问 EC。

## 开发文档

- [硬件接口](docs/HARDWARE.md)：查 AML 方法、EC 控制位和 EFI 字段。
- [原厂风扇控制](docs/OEM-FAN.md)：对照 Windows 切档顺序、16 行风扇表和 macOS 的读数。
- [验收清单](docs/ACCEPTANCE.md)：实机样本、六档曲线校验值和测试步骤。
