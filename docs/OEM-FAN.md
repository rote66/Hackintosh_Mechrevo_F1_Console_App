# PH4TRX1 的原厂风扇控制

## Windows 启动和选档时做了什么

以下方法来自 MR Control Center 3.4.15。PH4TRX1 使用 `MyControlCenter.MyFan/MyFanManager_RamFan1p5_CML.cs`。这个类不只负责写表，也处理启动时选哪一档、切完要保存什么。

1. `Init()`（约第 620 行）先设置 EFI 的 `ApExistFlag`，再读 `PowerMode`。如果不是未设置值 `255`，就把模式同步到 `MainOption.json`；否则选默认值。随后刷新这一族的配置，调用 `SetUserProfile()`。
2. 手动切换时，`UserSet_Mode1/2/3()`（约第 291 至 315 行）分别选 Gaming、Office、Turbo。应用配置后保存 `OperatingMode`，并向 EFI 的 `PowerMode` 分别写入 `1`、`0`、`2`。
3. `RefreshCurrentProfile()` 用 `GamingProfileIndex`、`OfficeProfileIndex` 或 `TurboProfileIndex` 找到该族的子档。这是 Windows 本地配置，不是 EFI 的模式值，也不是 EC 此刻的选择器。
4. `SetUserProfile()` 调用 `SetFanMode()`，设置 `SkipFanSafetyAbnormalProtection`，写入风扇表，再根据接电或电池状态，写入该档已启用的 PL1、PL2。原厂 `UserPofiles/Mode1_Profile1..3.json` 的跳过保护标志为 `0/0/0`，`Mode2_Profile1..3.json` 为 `0/1/1`。样本里的 `MainOption.json` 记着 Office 索引 `1`，而加载器的默认索引是 `0`。两者都不能证明某次 macOS 启动前是谁写了 EC。

`SetFanMode()` 向 EC `0x751` 写选择器：Gaming 为 `0x00`，Office 为 `0xA0`，Turbo 为 `0x10`。强冷单独用第 6 位。`GetFanMode()` 按第 4、7 位区分模式：两位都为零是 Game，仅第 7 位为一是 Office，仅第 4 位为一是 Turbo。两位同时为一时原厂函数返回默认数字 `0`；F1Console 的性能页显示「未识别」，并保留包含强冷位的原始字节。

### 16 行 CPU 风扇表怎么读

原厂 `MyControlCenter.MyFan.FanTable/FanTable_Manager1p5_CML.cs` 的 `GetEcFanTable()`（约第 282 行）按下表解码。行号从 0 开始。

| 字段 | EC 地址与换算 |
| --- | --- |
| 升温阈值 `UpT` | 第 0 行固定为 0；第 1 至 15 行依次读 `F00..F0E` |
| 降温阈值 `DownT` | 第 0 至 14 行依次读 `F11..F1F`；第 15 行再用一次 `F1F` |
| 占空比 | 16 行依次读 `F20..F2F`，原始值除以 2 取整数，单位为 % |

`F0F` 不是曲线上的点，解码器也跳过 `F10`。原始快照保留这两个字节，界面不把它们画成行。原厂只有在 `m_IsNvGpu` 为真时才读取 GPU 曲线。PH4TRX1 用核显，因此 F1Console 不把 `F30..F5F` 显示成 GPU 曲线。「GPU 通道」的占空比和转速是控制器的读数，不代表机内有独显或单独的 GPU 风扇。

## macOS 页面里的数字从哪来

驱动用一次只读 AML 调用 `F1OC` 取回 60 字节，以 120 个十六进制字符发布为 `F1ConsoleOEMSnapshotRaw`。前 51 字节依次是选择器、PL1、PL2 和 `F00..F2F`。接着是控制门 `0x741`、保护配置 `0x7C5`、风扇表控制 `0x7C6`、CPU/GPU 两个占空比字节，以及两个通道各自的双字节转速。界面显示的启表状态、报警、占空比和转速都从这同一份快照解码。

只有状态为 `sampled` 且 60 字节完整时，App 才显示这些值。`sampling`、`unavailable`、`sleeping` 都显示缺值，不从注册表里单独发布的旧字段拼凑数据。驱动另发的一份曲线前缀必须与快照前 51 字节逐字节相同，才会显示参考曲线名称；不一致时仍可查看两份原始数据。即使曲线完全相同，也只能说明字节匹配，不能据此判断 Windows 用户选了哪一档。

性能页分开显示 BIOS 保存的 `PowerMode`、实时 EC 选择器和 F1Console 自己记住的选择。App 不读取 Windows 的 `MainOption.json`。CPU 表里的温度是升降档阈值，不是当前温度。系统监控另列 CPU 与原厂 GPU 通道的占空比、转速和风扇报警位，无读数时显示 `—`。原厂服务另从 Windows Thermal Zone 性能计数器取 CPU 温度，经显卡厂商 API 取 GPU 温度；这些数据不在 `F1OC` 里，不能用风扇曲线倒推出温度。

## 两份容易看错的接电样本

| 读数 | 能从中判断什么 |
| --- | --- |
| 选择器 `A0`，PL1/PL2 `1E/28`，控制门 `01`，保护 `10`，风扇表控制 `00` | `0x741` 第 0 位表示应用存在，第 5 位才是风扇报警。第 0 位已开不证明谁独占控制，也不能认定已应用 30 dB。0.9.11 会核对空表（含 `F10`）、两路占空比和转速，以及两套控制读回。只有主动选档或开强冷时才恢复异常保护、借用原控制门；结束时不关这扇门，也不开回跳过保护。 |
| 选择器 `A0`，PL1/PL2 `00/00`，门已关，保护 `10`，风扇表控制 `00` | 0.9.8 下相隔一分钟的两份样本均无风扇报警，两路占空比都是 30%，CPU 转速分别为 2933 和 2909 RPM。0.9.9 起，如果独立读数均吻合，可尝试一次恢复风扇异常保护，读回后再重新判断能否普通接管。 |

这两份样本都不能认出 Windows 的子档。恢复保护只沿原厂 `SkipFanSafetyAbnormalProtection` 清位的方向做，是 F1Console 自己的处理，不表示所有 Windows 档位都会清这一位。打开性能页读取 `F1OC` 不触发恢复，也不写表。
