const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const resourceDir = path.join(__dirname, '../app/F1Console.app/Contents/Resources/console');
const source = fs.readFileSync(path.join(resourceDir, 'performance.js'), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox, { filename: 'performance.js' });
const render = sandbox.window.F1PerformanceMarkup;
const renderOemMonitor = sandbox.window.F1OEMMonitorMarkup;
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

assert.equal(typeof render, 'function');

const coldCapture = {
  driver: {
    state: 'unrecognized-image-or-controls', profileEntry: 'unknown', coldStartReady: true,
    firmwarePowerMode: null, capabilities: 'preset:0,1,2,3,4,5;boost:0,1',
  },
  performanceDraftFamily: null,
  settings: {
    performance: { value: null, rememberedValue: 2, requestable: true, available: true, supportedValues: [0, 1, 2] },
    zen_db: { value: null, rememberedValue: null, requestable: true, available: true, supportedValues: [20, 30, 40] },
    boost: { value: null, requestable: true, available: true, supportedValues: [0, 1] },
  },
};
const before = JSON.stringify(coldCapture);
const markup = render(coldCapture);

assert.equal(JSON.stringify(coldCapture), before, 'render does not mutate its input model');
assert.match(markup, /class="f1-performance-entry">冷启动已确认/);
assert.match(markup, /class="f1-performance-firmware-saved">BIOS 模式：未知<\/p>/);
assert.equal((markup.match(/data-key="stage_family"/g) || []).length, 2, 'both family staging radios are next to their matching family labels');
assert.doesNotMatch(markup, /data-key="stage_family"[^>]*checked/, 'unknown firmware leaves both families unstaged');
assert.match(markup, /class="f1-performance-current is-unknown">当前档位：未知/);
assert.match(markup, /上次选择：High power/);
assert.match(markup, /上次选择：尚未选择/);
assert.match(markup, /data-key="apply_performance" data-value="0" aria-label="应用性能模式">应用<\/button>/,
  'exact cold token can expose an atomic preset Apply while family EC readback is blank');
assert.match(markup, /data-key="apply_zen_db" data-value="0" disabled/,
  'a genuinely blank Office preference stays blank and cannot be applied');
assert.match(markup, /data-key="boost" data-value="1">开启强冷<\/button>/,
  'unknown Boost state exposes an explicit set-on request without a previous readback');
assert.match(markup, /data-key="boost" data-value="0">关闭强冷<\/button>/,
  'unknown Boost state also exposes an explicit set-off request');
assert.doesNotMatch(markup, /data-key="(?:performance|zen_db)" data-value=/, 'profile controls never expose direct hardware writes');
assert.doesNotMatch(markup, /onclick=/i);

for (const [driver, expected, checked] of [
  [{ firmwarePowerMode: 0 }, '禅模式', 'value="zen_db" checked'],
  [{ firmwarePowerMode: 1 }, '性能模式', 'value="performance" checked'],
  [{ firmwarePowerMode: 2 }, 'Turbo', null],
  [{ firmwarePowerMode: 1, firmwarePowerModeReadStatus: 'mode-invalid' }, '性能模式', 'value="performance" checked'],
  [{ firmwarePowerMode: 2, firmwarePowerModeRaw: 2, firmwarePowerModeReadStatus: 'known-1' }, 'Turbo', null],
  [{ firmwarePowerMode: null, firmwarePowerModeRaw: 255, firmwarePowerModeReadStatus: 'unset-255' }, '未设置', null],
  [{ firmwarePowerMode: null, firmwarePowerModeReadStatus: 'unset-255' }, '未设置', null],
  [{ firmwarePowerMode: 255 }, '未知', null],
  [{ firmwarePowerMode: null }, '未知', null],
  [{ firmwarePowerMode: null, firmwarePowerModeReadStatus: 'mode-invalid' }, '未知', null],
  [{ firmwarePowerMode: null, firmwarePowerModeRaw: 255, firmwarePowerModeReadStatus: 'mode-invalid' }, '未知', null],
  [{ firmwarePowerMode: '1' }, '未知', null],
]) {
  const view = render({
    driver: { state: 'armed', profileEntry: 'preset', ...driver },
    settings: {
      performance: { value: null, rememberedValue: 2, requestable: true, available: true, supportedValues: [0, 1, 2] },
      zen_db: { value: null, rememberedValue: 40, requestable: true, available: true, supportedValues: [20, 30, 40] },
    },
  });
  assert.match(view, new RegExp(`class="f1-performance-firmware-saved">BIOS 模式：${escapeRegex(expected)}<\\/p>`));
  if (checked) assert.match(view, new RegExp(`data-key="stage_family" ${checked}`));
  else assert.doesNotMatch(view, /data-key="stage_family"[^>]*checked/);
  assert.match(view, /data-key="apply_performance" data-value="0" aria-label=/, 'firmware selection never gates Game Apply');
  assert.match(view, /data-key="apply_zen_db" data-value="0" aria-label=/, 'firmware selection never gates Office Apply');
}

const stagedOffice = render({
  driver: { firmwarePowerMode: 1 }, performanceDraftFamily: 'zen_db',
  settings: {
    performance: { rememberedValue: 2, requestable: true, supportedValues: [0, 1, 2] },
    zen_db: { rememberedValue: 30, requestable: true, supportedValues: [20, 30, 40] },
  },
});
assert.match(stagedOffice, /data-key="stage_family" value="zen_db" checked/,
  'an explicit local draft wins over later firmware polling');
assert.doesNotMatch(stagedOffice, /data-key="stage_family" value="performance" checked/);

const guardedUnknown = render({
  driver: { state: 'unrecognized-image-or-controls', coldStartReady: false, profileEntry: 'unknown' },
  settings: {
    performance: { value: null, rememberedValue: 2, available: false, requestable: false, reason: 'unrecognized-image-or-controls', supportedValues: [0, 1, 2] },
    zen_db: { value: null, rememberedValue: 40, available: false, requestable: false, reason: 'unsupported schema', supportedValues: [20, 30, 40] },
    boost: { value: null, available: false, requestable: false, supportedValues: [0, 1] },
  },
});
assert.match(guardedUnknown, /class="f1-performance-entry">驱动未确认/);
assert.match(guardedUnknown, /data-key="apply_performance" data-value="0" disabled/);
assert.match(guardedUnknown, /data-key="apply_zen_db" data-value="0" disabled/);
assert.match(guardedUnknown, /data-key="boost" data-value="1" disabled/);
assert.match(guardedUnknown, /data-key="boost" data-value="0" disabled/);

const disconnected = render({ driver: { availability: 'disconnected', state: null } });
assert.match(disconnected, /class="f1-performance-entry">设备未连接/);
const unmatched = render({ driver: { state: 'blank-curve-no-restorable-power-pair', coldStartReady: false } });
assert.match(unmatched, /class="f1-performance-entry">空曲线，仅可查看/);
assert.match(unmatched, /data-key="apply_zen_db" data-value="0" disabled/);
for (const [state, message] of [
  ['checking-power-transition', '正在核对供电状态'],
  ['checking-fan-transition', '正在核对强冷开关'],
  ['switch-interrupted-waiting-ac', '等待接回电源'],
  ['recovering-console-profile', '正在恢复上次确认的档位'],
  ['checking-sleep-restore', '正在核对睡眠前的曲线还原'],
  ['switch-interrupted-waiting-battery', '等待恢复电池供电'],
  ['switch-recovery-unconfirmed', '切档已停用'],
]) {
  const interrupted = render({driver: {state, coldStartReady: false}});
  assert.ok(interrupted.includes(message));
  assert.match(interrupted, /data-key="apply_zen_db" data-value="0" disabled/);
}

const typedReadbacks = render({ driver: { state: 'armed', profileEntry: 'preset' }, settings: {
  performance: { value: 0, rememberedValue: 0, requestable: true, supportedValues: [0, 1, 2] },
  zen_db: { value: 30, rememberedValue: 30, requestable: true, supportedValues: [20, 30, 40] },
  boost: { value: 0, requestable: true, supportedValues: [0, 1] },
} });
assert.match(typedReadbacks, /当前档位：Low power/);
assert.match(typedReadbacks, /当前档位：30 dB/);
assert.match(typedReadbacks, /data-key="boost" data-value="1">开启强冷<\/button>/,
  'known Boost state presents only the opposite explicit target');

const emptyA0Readbacks = render({ driver: {
  state: 'armed', profileEntry: 'armed-emptyA0', firmwarePowerMode: 255,
}, settings: {
  performance: { value: 1, rememberedValue: 1, requestable: true, supportedValues: [0, 1, 2] },
  zen_db: { value: 20, rememberedValue: 20, requestable: true, supportedValues: [20, 30, 40] },
  boost: { value: 1, requestable: true, supportedValues: [0, 1] },
} });
assert.match(emptyA0Readbacks, /class="f1-performance-entry">驱动已就绪/);
assert.match(emptyA0Readbacks, /当前档位：Med power/);
assert.match(emptyA0Readbacks, /当前档位：20 dB/);
assert.match(emptyA0Readbacks, />已开启<\/p>/);
assert.match(emptyA0Readbacks, /data-key="apply_performance" data-value="0" aria-label=/,
  'emptyA0 allows all capability-advertised Game choices to remain explicitly applicable');
assert.match(emptyA0Readbacks, /data-key="apply_zen_db" data-value="0" aria-label=/,
  'emptyA0 allows all capability-advertised Office choices to remain explicitly applicable');
assert.doesNotMatch(emptyA0Readbacks, /data-key="stage_family"[^>]*checked/,
  'emptyA0 itself does not invent a firmware family or subpreset');

const emptyA0WithoutTypedReadbacks = render({ driver: {
  state: 'armed', profileEntry: 'armed-emptyA0', firmwarePowerMode: null,
}, settings: {
  performance: { value: null, rememberedValue: 1, requestable: true, supportedValues: [0, 1, 2] },
  zen_db: { value: null, rememberedValue: 20, requestable: true, supportedValues: [20, 30, 40] },
  boost: { value: null, requestable: true, supportedValues: [0, 1] },
} });
assert.match(emptyA0WithoutTypedReadbacks, /当前档位：未知/,
  'emptyA0 never substitutes an inferred profile for absent typed readbacks');
assert.match(emptyA0WithoutTypedReadbacks, /状态未知/,
  'emptyA0 never invents the Boost state');

const awaitingPreferenceConfirmation = render({ driver: { state: 'armed', profileEntry: 'armed-empty80' }, settings: {
  performance: { value: 2, rememberedValue: 1, pendingRememberedValue: 0, requestable: true, supportedValues: [0, 1, 2] },
  zen_db: { value: 30, rememberedValue: 40, requestable: true, supportedValues: [20, 30, 40] },
  boost: { value: 0, requestable: true, supportedValues: [0, 1] },
} });
assert.match(awaitingPreferenceConfirmation, /等待保存：Low power/);
assert.match(awaitingPreferenceConfirmation, /<option value="0" selected>Low power<\/option>/);
assert.match(awaitingPreferenceConfirmation, /data-key="apply_performance" data-value="0" disabled/);
assert.match(awaitingPreferenceConfirmation, /当前档位：High power/);
assert.match(awaitingPreferenceConfirmation, /上次选择：40 dB/);
assert.match(awaitingPreferenceConfirmation, /data-key="apply_zen_db" data-value="0" aria-label=/,
  'one pending family does not lock the other Apply action');

const escapedReason = render({ settings: {
  performance: { value: null, rememberedValue: 1, requestable: false, reason: '<img src=x onerror=alert(1)>', supportedValues: [0, 1, 2] },
  zen_db: { value: 30, rememberedValue: 30, requestable: true, supportedValues: [20, 30, 40] },
  boost: { value: null, requestable: false, supportedValues: [0, 1] },
} });
assert.match(escapedReason, /&lt;img src=x onerror=alert\(1\)&gt;/);
assert.doesNotMatch(escapedReason, /<img src=x onerror=/);
assert.match(escapedReason, /data-key="apply_zen_db" data-value="0" aria-label=/);

const blockedBoost = render({ settings: {
  performance: { value: 2, rememberedValue: 2, requestable: true, supportedValues: [0, 1, 2] },
  zen_db: { value: 30, rememberedValue: 30, requestable: true, supportedValues: [20, 30, 40] },
  boost: { value: null, requestable: true, enableBlocked: true, blockedReason: '当前条件不允许启用。', supportedValues: [0, 1] },
} });
assert.match(blockedBoost, /data-key="boost" data-value="1" disabled>开启强冷<\/button>/);
assert.match(blockedBoost, /data-key="boost" data-value="0">关闭强冷<\/button>/,
  'an authorization or enable interlock never blocks an explicit off request');

for (const asset of ['check-on.png', 'check-off.png']) {
  assert.ok(fs.existsSync(path.join(resourceDir, 'assets', asset)), `${asset} exists`);
}

const profileBytes = [0xa0, 0x00, 0x00, ...Array.from({ length: 48 }, (_, index) => index + 1)];
profileBytes[3 + 15] = 0xee; // F0F sentinel, not a point.
profileBytes[3 + 16] = 0xdd; // F10 is skipped by the OEM decoder.
profileBytes[3 + 17] = 0x21; // F11 starts DownT.
profileBytes[3 + 18] = 0x22; // F12 is row 1 DownT.
profileBytes[3 + 31] = 0x2f; // F1F is the final DownT, reused on row 15.
for (let index = 0; index < 16; index += 1) profileBytes[3 + 32 + index] = index * 10 + 1;
const sampledFan = render({ driver: {
  fanProtectionRecovery: 'verified',
  firmwarePowerMode: 0, firmwarePowerModeRaw: 0, firmwarePowerModeReadStatus: 'known-0',
  oemFan: {
    sampleStatus: 'sampled', profileRaw: profileBytes.map(value => value.toString(16).padStart(2, '0')).join(''),
    selector: 0xa0, selectorRaw: 0xa0, pl1: 0, pl2: 0, controlGate: 0, protectionControl: 0x10, tableControl: 0,
    tableEnabled: 0, curveMatch: 'no-match', fanAlert: 0, cpuFanDuty: 30, gpuFanDuty: 30, cpuFanRpm: 2933, gpuFanRpm: null,
  },
}, settings: { performance: {}, zen_db: {} } });
assert.match(sampledFan, /BIOS 模式：禅模式/);
assert.match(sampledFan, /采样：已采样/,
  'OEM sample status stays independently visible');
assert.match(sampledFan, /data-state-key="oem-readback-details"><summary[^>]*>查看 OEM 读数/);
assert.match(sampledFan, /风扇控制器档位<\/dt><dd>Office · 0xA0/);
assert.match(sampledFan, /功耗限制 PL1\/PL2<\/dt><dd>0 \(0x00\) \/ 0 \(0x00\)/);
assert.match(sampledFan, /自定义风扇表<\/dt><dd>停用 · bit2=0 · 0x00/);
assert.match(sampledFan, /跳过风扇保护<\/dt><dd>是 · bit4=1 · 0x10/);
assert.match(sampledFan, /风扇告警<\/dt><dd>0 · 0x00/);
assert.match(sampledFan, /保护恢复<\/dt><dd>verified<\/dd>/);
assert.match(sampledFan, /曲线匹配<\/dt><dd>无匹配/);
assert.match(sampledFan, /CPU 风扇<\/dt><dd>30% \/ 2933 RPM/);
assert.match(sampledFan, /GPU 风扇通道<\/dt><dd>30% \/ —/);
assert.match(sampledFan, /diagnostics" data-state-key="oem-readback-notes"><summary[^>]*>诊断值/);
assert.match(sampledFan, /OEM 子档位：未确认/);
assert.match(sampledFan, /BIOS 模式读数：0 · known-0/);
assert.match(sampledFan, /保护恢复：verified · 跳过保护：0x10 · 控制开关：0x00 · 安全复核：已完成/);
assert.match(sampledFan, /<th>升温阈值<\/th><th>降温阈值<\/th><th>占空比<\/th>/);
assert.match(sampledFan, /<th>0<\/th><td>OEM · 0x00<\/td><td>F11 · 0x21<\/td><td>F20 · 0%<\/td>/,
  'OEM row 0 creates only its documented UpT zero and decodes F11/F20');
assert.match(sampledFan, /<th>1<\/th><td>F00 · 0x01<\/td><td>F12 · 0x22<\/td><td>F21 · 5%<\/td>/,
  'row 1 maps F00/F12/F21, not the three-byte prefix');
assert.match(sampledFan, /<th>15<\/th><td>F0E · 0x0F<\/td><td>F1F · 0x2F<\/td><td>F2F · 75%<\/td>/,
  'row 15 omits F0F, reuses final DownT F1F, and floors duty byte divided by two');
const tableMarkup = sampledFan.match(/<table class="f1-oem-table">[\s\S]*?<\/table>/)[0];
assert.equal((tableMarkup.match(/<tbody><tr>/g) || []).length, 1,
  'table has one tbody; OEM curve contains 16 rows');
assert.equal((tableMarkup.match(/<tr>/g) || []).length, 17);
assert.doesNotMatch(tableMarkup, /0xEE|0xDD/, 'F0F sentinel and F10 are ignored as point data');
assert.match(sampledFan, /保护恢复：verified · 跳过保护：0x10 · 控制开关：0x00 · 安全复核：已完成/,
  'the recovery diagnostic retains its verified state and safety checks');
assert.doesNotMatch(sampledFan, /MainOption|Windows OEM|不代表|不是实时温度|helper 默认/,
  'long index, disclaimer, and algorithm paragraphs stay removed');
assert.doesNotMatch(sampledFan.slice(0, sampledFan.indexOf('data-state-key="oem-readback-details"')), /bit[0-9]|gate|PL1|PL2|no-match/,
  'raw OEM engineering fields stay in the closed readout disclosure');

const secondFanRun = render({ driver: { oemFan: {
  sampleStatus: 'sampled', selectorRaw: 0xa0, pl1: 0, pl2: 0, controlGate: 0, protectionControl: 0x10,
  tableControl: 0, tableEnabled: 0, fanAlert: 0, cpuFanDuty: 30, gpuFanDuty: 30, cpuFanRpm: 2909,
} } });
assert.match(secondFanRun, /CPU 风扇<\/dt><dd>30% \/ 2909 RPM/);

for (const [selectorRaw, expected] of [
  [0x00, 'Game · 0x00'],
  [0x80, 'Office · 0x80'],
  [0x10, 'Turbo · 0x10'],
  [0x90, '未识别 · bit4=1, bit7=1 · 0x90'],
  [0xe0, 'Office · 0xE0'],
]) {
  const selectorMarkup = render({ driver: { oemFan: { sampleStatus: 'sampled', selectorRaw } } });
  assert.ok(selectorMarkup.includes(`<dd>${expected}</dd>`), `raw selector ${selectorRaw.toString(16)} is classified from OEM bits 4 and 7`);
}

const splitSources = render({ driver: {
  firmwarePowerMode: 1, firmwarePowerModeRaw: 1, firmwarePowerModeReadStatus: 'known-1',
  oemFan: { sampleStatus: 'sampled', profileRaw: 'a01e2800'.padEnd(102, '0'), selector: 0xa0, selectorRaw: 0xa0, pl1: 30, pl2: 40, tableControl: 0, tableEnabled: 0, curveMatch: 'no-match', protectionControl: 0x10, controlGate: 0x20, fanAlert: 1 },
}, settings: { performance: { rememberedValue: 2 }, zen_db: { rememberedValue: 30 } } });
assert.match(splitSources, /BIOS 模式：性能模式/);
assert.match(splitSources, /风扇控制器档位<\/dt><dd>Office · 0xA0/);
assert.match(splitSources, /功耗限制 PL1\/PL2<\/dt><dd>30 \(0x1E\) \/ 40 \(0x28\)/);
assert.match(splitSources, /曲线匹配<\/dt><dd>无匹配/);
assert.match(splitSources, /跳过风扇保护<\/dt><dd>是 · bit4=1 · 0x10/);
assert.match(splitSources, /风扇告警<\/dt><dd>1 · 0x20/);
assert.match(splitSources, /上次选择：High power/);
assert.match(splitSources, /上次选择：30 dB/);
assert.match(splitSources, /来源：BIOS 模式 \/ EC 档位 \/ 上次选择 · OEM 子档位：未确认/);
assert.doesNotMatch(splitSources, /Office selector[^<]*M2T2|OEM 子档位：M2T2/,
  'known BIOS, runtime selector, and remembered app values never invent an OEM subprofile');

const unknownFan = render({ driver: { oemFan: { sampleStatus: 'sampled', profileRaw: null, cpuFanDuty: null, cpuFanRpm: null, tableEnabled: null } } });
assert.match(unknownFan, /风扇控制器档位<\/dt><dd>—/);
assert.match(unknownFan, /CPU 风扇<\/dt><dd>— \/ —/);
assert.match(unknownFan, /OEM CPU 风扇表：完整原始表未知/,
  'missing full bytes never create an empty or fabricated curve');

const sleepingFan = render({ driver: { oemFan: { sampleStatus: 'sleeping' } } });
assert.match(sleepingFan, /采样：睡眠中/);
assert.match(sleepingFan, /OEM CPU 风扇表：未读取（睡眠中）/);

const samplingFan = render({ driver: {
  firmwarePowerMode: null, firmwarePowerModeRaw: 255, firmwarePowerModeReadStatus: 'unset-255',
  oemFan: { sampleStatus: 'sampling', selector: 0xa0, cpuFanDuty: 41, cpuFanRpm: 1200 },
} });
assert.match(samplingFan, /采样：采样中/);
assert.match(samplingFan, /BIOS 模式：未设置/);
assert.match(samplingFan, /BIOS 模式读数：255 · unset-255/,
  'an in-progress OEM sample does not hide the independent unset firmware readback');
assert.match(samplingFan, /风扇控制器档位<\/dt><dd>—/);
assert.match(samplingFan, /CPU 风扇<\/dt><dd>— \/ —/,
  'sampling without a complete snapshot never falls back to scalar mirrors');
const samplingSnapshotFan = render({ driver: { oemFan: {
  sampleStatus: 'sampling', profileRaw: `a01e28${'00'.repeat(48)}`, snapshotRaw: `a01e28${'00'.repeat(48)}011000000004b00000`,
  selector: 0xa0, selectorRaw: 0xe0, pl1: 30, pl2: 40, controlGate: 1, protectionControl: 0x10, tableControl: 0,
  tableEnabled: 0, curveMatch: 'office', fanAlert: 0, cpuFanDuty: 0, gpuFanDuty: 0, cpuFanRpm: 1200, gpuFanRpm: 0,
} } });
assert.match(samplingSnapshotFan, /采样：采样中/);
assert.match(samplingSnapshotFan, /风扇控制器档位<\/dt><dd>—/);
assert.match(samplingSnapshotFan, /CPU 风扇<\/dt><dd>— \/ —/);
assert.match(samplingSnapshotFan, /曲线匹配<\/dt><dd>未知/,
  'in-flight raw and scalar values stay hidden until the new sample completes');

assert.equal(typeof renderOemMonitor, 'function');
const monitor = renderOemMonitor({ driver: { fanProtectionRecovery: 'verified', oemFan: { sampleStatus: 'sampled', cpuFanDuty: 0, cpuFanRpm: 1432, gpuFanDuty: 17, gpuFanRpm: 802, fanAlert: 1 } } });
assert.match(monitor, /CPU 风扇<\/span><strong>0% \/ 1432 RPM/);
assert.match(monitor, /OEM GPU 通道<\/span><strong>17% \/ 802 RPM/);
assert.match(monitor, /风扇告警位 · gate bit5<\/span><strong>触发 · 1/);
assert.match(monitor, /风扇保护恢复 · F1PR：verified/);
assert.match(monitor, /不代表独立显卡或独立实体风扇/);
const unavailableMonitor = renderOemMonitor({ driver: { oemFan: { sampleStatus: 'unavailable' } } });
assert.match(unavailableMonitor, /只读 · 不可用/);
assert.match(unavailableMonitor, /<strong>— \/ —<\/strong>/);
const samplingMonitor = renderOemMonitor({ driver: { oemFan: {
  sampleStatus: 'sampling', snapshotRaw: `a01e28${'00'.repeat(48)}011000000004b00000`,
  cpuFanDuty: 55, cpuFanRpm: 3400, gpuFanDuty: 20, gpuFanRpm: 1600, fanAlert: 1,
} } });
assert.match(samplingMonitor, /只读 · 采样中/);
assert.match(samplingMonitor, /<strong>— \/ —<\/strong>/);

console.log('performance markup tests passed');
