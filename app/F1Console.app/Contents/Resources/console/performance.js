(() => {
  'use strict';

  const OPTIONS = {
    performance: [
      { value: 0, label: 'Low power' },
      { value: 1, label: 'Med power' },
      { value: 2, label: 'High power' },
    ],
    zen_db: [
      { value: 20, label: '20 dB' },
      { value: 30, label: '30 dB' },
      { value: 40, label: '40 dB' },
    ],
  };
  const FALLBACK_VALUES = { performance: [0, 1, 2], zen_db: [20, 30, 40], boost: [0, 1] };
  const FAMILIES = {
    performance: { title: '性能模式', className: 'game' },
    zen_db: { title: '禅模式', className: 'office' },
  };

  const esc = value => String(value === null || value === undefined ? '' : value)
    .replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

  function enumValue(value) {
    if (typeof value === 'boolean' || value === null || value === undefined || value === '') return null;
    const number = typeof value === 'number' ? value : /^-?\d+$/.test(String(value).trim()) ? Number(value) : NaN;
    return Number.isSafeInteger(number) ? number : null;
  }

  function recordFor(model, key) {
    const settings = model && model.settings && typeof model.settings === 'object' ? model.settings : {};
    const record = settings[key];
    return record && typeof record === 'object' ? record : {};
  }

  function supportedValues(record, key) {
    const source = Array.isArray(record.supportedValues) ? record.supportedValues : FALLBACK_VALUES[key];
    return new Set(source.map(enumValue).filter(value => value !== null));
  }

  function validHardwareValue(record, key) {
    const value = enumValue(record.value);
    return value !== null && supportedValues(record, key).has(value) && OPTIONS[key].some(option => option.value === value) ? value : null;
  }

  function validRememberedValue(record, key) {
    const value = enumValue(record.rememberedValue);
    return value !== null && OPTIONS[key].some(option => option.value === value) ? value : null;
  }

  function validPendingValue(record, key) {
    const value = enumValue(record.pendingRememberedValue);
    return value !== null && OPTIONS[key].some(option => option.value === value) ? value : null;
  }

  function knownBoostValue(record) {
    const value = enumValue(record.value);
    return value !== null && supportedValues(record, 'boost').has(value) && (value === 0 || value === 1) ? value : null;
  }

  function requestable(record) {
    return record.requestable === true || (record.requestable === undefined && record.available === true);
  }

  function reasonFor(record) {
    const reason = typeof record.reason === 'string' ? record.reason.trim() : '';
    const blocked = typeof record.blockedReason === 'string' ? record.blockedReason.trim() : '';
    const text = blocked || reason;
    const simpleReasons = {
      'unrecognized-image-or-controls': '驱动状态未确认，暂不可用。',
      'blank-curve-no-restorable-power-pair': '风扇曲线为空，当前功耗没有对应的原厂档位；仅可查看。',
      'cold-start-oem-proof-unavailable': '固件读数未通过核对；暂不能切档。',
      'unsupported schema': '此项暂不可用。',
    };
    return simpleReasons[text] || text || '此项暂不可用。';
  }

  function entrySummary(model) {
    const driver = model && model.driver && typeof model.driver === 'object' ? model.driver : {};
    if (driver.availability === 'disconnected' || driver.state === 'disconnected') return '设备未连接';
    if (driver.coldStartReady === true) return '冷启动已确认';
    if (driver.state === 'checking-power-transition') return '正在核对供电状态';
    if (driver.state === 'recovering-console-profile') return '正在恢复上次确认的档位';
    if (driver.state === 'checking-sleep-restore') return '正在核对睡眠前的曲线还原';
    if (driver.state === 'checking-fan-transition') return '正在核对强冷开关';
    if (driver.state === 'switch-interrupted-waiting-ac') return '切档已中断，等待接回电源';
    if (driver.state === 'switch-interrupted-waiting-battery') return '切档已中断，等待恢复电池供电';
    if (driver.state === 'switch-recovery-owner-unconfirmed' || driver.state === 'switch-recovery-unconfirmed') return '无法确认中断现场，切档已停用';
    if (driver.state === 'blank-curve-no-restorable-power-pair') return '空曲线，仅可查看';
    if (driver.state === 'cold-start-oem-proof-unavailable') return '固件读数未确认';
    if (driver.state === 'unrecognized-image-or-controls') return '驱动未确认';
    if (driver.state === 'armed' || ['armed-emptyA0', 'armed-empty80', 'armed-empty00', 'armed', 'preset', 'armed-preset'].includes(driver.profileEntry)) return '驱动已就绪';
    return '驱动状态未知';
  }

  function entryDiagnostic(model) {
    const driver = model && model.driver && typeof model.driver === 'object' ? model.driver : {};
    const rawEntry = typeof driver.profileEntry === 'string' && driver.profileEntry.trim() ? driver.profileEntry.trim() : 'unknown';
    const rawState = typeof driver.state === 'string' && driver.state.trim() ? driver.state.trim() : 'unknown';
    return `${entrySummary(model)} · state=${rawState} · entry=${rawEntry} · coldStartReady=${driver.coldStartReady === true}`;
  }

  function firmwareFamily(model) {
    const driver = model && model.driver && typeof model.driver === 'object' ? model.driver : {};
    const value = driver.firmwarePowerMode;
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) return null;
    return value === 0 ? 'zen_db' : value === 1 ? 'performance' : null;
  }

  function firmwareSavedSummary(model) {
    const driver = model && model.driver && typeof model.driver === 'object' ? model.driver : {};
    const value = driver.firmwarePowerMode;
    const labels = { 0: '禅模式', 1: '性能模式', 2: 'Turbo' };
    const status = typeof driver.firmwarePowerModeReadStatus === 'string' ? driver.firmwarePowerModeReadStatus.trim() : '';
    const validMode = typeof value === 'number' && Number.isSafeInteger(value) && Object.prototype.hasOwnProperty.call(labels, value);
    const label = validMode ? labels[value]
      : status === 'unset-255' && (value === null || value === undefined || value === 255) ? '未设置' : '未知';
    return `BIOS 模式：${label}`;
  }

  function firmwareDiagnostic(model) {
    const driver = model && model.driver && typeof model.driver === 'object' ? model.driver : {};
    const value = driver.firmwarePowerModeRaw === undefined ? driver.firmwarePowerMode : driver.firmwarePowerModeRaw;
    const raw = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : 'unknown';
    const status = typeof driver.firmwarePowerModeReadStatus === 'string' && driver.firmwarePowerModeReadStatus.trim()
      ? driver.firmwarePowerModeReadStatus.trim() : 'unknown';
    return `BIOS 模式读数：${raw} · ${status}`;
  }

  function byteHex(value) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 255
      ? `0x${value.toString(16).padStart(2, '0').toUpperCase()}` : '未知';
  }

  function cpuCurveRows(profileRaw) {
    if (typeof profileRaw !== 'string' || !/^[0-9a-f]{102}$/.test(profileRaw)) return null;
    const bytes = profileRaw.match(/.{2}/g).map(value => parseInt(value, 16)).slice(3, 51);
    if (bytes.length !== 48) return null;
    return Array.from({ length: 16 }, (_, index) => {
      const upAddress = index === 0 ? null : `F${(index - 1).toString(16).toUpperCase().padStart(2, '0')}`;
      const downIndex = index < 15 ? 17 + index : 31;
      const downAddress = `F${downIndex.toString(16).toUpperCase().padStart(2, '0')}`;
      const dutyAddress = `F${(32 + index).toString(16).toUpperCase().padStart(2, '0')}`;
      return {
        index, up: index === 0 ? 0 : bytes[index - 1], upAddress,
        down: bytes[downIndex], downAddress, duty: Math.floor(bytes[32 + index] / 2), dutyAddress,
      };
    });
  }

  function oemFanSection(model) {
    const driver = model && model.driver && typeof model.driver === 'object' ? model.driver : {};
    const fan = driver.oemFan && typeof driver.oemFan === 'object' ? driver.oemFan : {};
    const recovery = ['idle', 'attempted', 'refused', 'readback-failed', 'verified'].includes(driver.fanProtectionRecovery)
      ? driver.fanProtectionRecovery : null;
    const recoveryText = recovery === null ? '未知' : recovery;
    const status = ['sampling', 'sampled', 'unavailable', 'sleeping'].includes(fan.sampleStatus) ? fan.sampleStatus : 'unknown';
    const statusText = { sampling: '采样中', sampled: '已采样', unavailable: '不可用', sleeping: '睡眠中', unknown: '未知' }[status];
    const sample = status === 'sampled' ? fan : {};
    const raw = value => value === null || value === undefined ? '未知' : byteHex(value);
    const measure = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : '—';
    const measurement = (value, unit) => `${measure(value)}${typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? unit : ''}`;
    const selectorRaw = typeof sample.selectorRaw === 'number' && Number.isSafeInteger(sample.selectorRaw) && sample.selectorRaw >= 0 && sample.selectorRaw <= 255 ? sample.selectorRaw : null;
    const selectorBit4 = selectorRaw === null ? null : (selectorRaw >> 4) & 1;
    const selectorBit7 = selectorRaw === null ? null : (selectorRaw >> 7) & 1;
    const selectorAmbiguous = selectorBit4 === 1 && selectorBit7 === 1;
    const selectorName = selectorRaw === null ? null : selectorAmbiguous ? '未识别' : selectorBit4 ? 'Turbo' : selectorBit7 ? 'Office' : 'Game';
    const selectorText = selectorRaw === null ? '—' : `${selectorName}${selectorAmbiguous ? ' · bit4=1, bit7=1' : ''} · ${byteHex(selectorRaw)}`;
    const powerLimit = value => value === null || value === undefined ? '未知' : `${value} (${byteHex(value)})`;
    const tableRam = sample.tableEnabled === 0 || sample.tableEnabled === 1
      ? `${sample.tableEnabled ? '启用' : '停用'} · bit2=${sample.tableEnabled} · ${raw(sample.tableControl)}` : raw(sample.tableControl);
    const safetyConfig = typeof sample.protectionControl === 'number' && Number.isSafeInteger(sample.protectionControl) && sample.protectionControl >= 0 && sample.protectionControl <= 255
      ? `${sample.protectionControl & 0x10 ? '是' : '否'} · bit4=${sample.protectionControl & 0x10 ? 1 : 0} · ${byteHex(sample.protectionControl)}` : raw(sample.protectionControl);
    const curveMatchLabels = {
      gaming: 'gaming 参考表', office: 'office 参考表',
      'performance-low': 'performance-low 参考表', 'performance-medium': 'performance-medium 参考表',
      'zen-20': 'zen-20 参考表', 'zen-40': 'zen-40 参考表',
      'no-match': '无匹配',
    };
    const curveMatch = status === 'sampled' && Object.prototype.hasOwnProperty.call(curveMatchLabels, sample.curveMatch)
      ? curveMatchLabels[sample.curveMatch] : '未知';
    const rows = status === 'sampled' ? cpuCurveRows(sample.profileRaw) : null;
    const curve = rows ? `<details class="f1-oem-curve" data-state-key="oem-cpu-curve">
      <summary data-focus-key="oem-cpu-curve">CPU 风扇曲线 · 16 行</summary>
      <div class="f1-oem-table-wrap"><table class="f1-oem-table"><thead><tr><th>行</th><th>升温阈值</th><th>降温阈值</th><th>占空比</th></tr></thead><tbody>${rows.map(row => `<tr><th>${row.index}</th><td>${row.upAddress ? `${row.upAddress} · ${byteHex(row.up)}` : `OEM · ${byteHex(row.up)}`}</td><td>${row.downAddress} · ${byteHex(row.down)}</td><td>${row.dutyAddress} · ${row.duty}%</td></tr>`).join('')}</tbody></table></div>
      <details data-state-key="oem-cpu-prefix"><summary data-focus-key="oem-cpu-prefix">CPU 曲线原始值</summary><code class="f1-oem-raw">${esc(sample.profileRaw)}</code></details>
      ${typeof sample.snapshotRaw === 'string' && /^[0-9a-f]{120}$/.test(sample.snapshotRaw) ? `<details data-state-key="oem-full-snapshot"><summary data-focus-key="oem-full-snapshot">完整原始快照</summary><code class="f1-oem-raw">${esc(sample.snapshotRaw)}</code></details>` : ''}
    </details>` : `<p class="f1-oem-note">OEM CPU 风扇表：${status === 'sampled' ? '完整原始表未知' : `未读取（${statusText}）`}</p>`;
    return `<section class="f1-oem-readback" aria-labelledby="f1-oem-readback-title">
      <div class="f1-oem-heading"><h3 id="f1-oem-readback-title">风扇读数</h3><p>采样：${statusText}</p></div>
      <details class="f1-oem-data" data-state-key="oem-readback-details"><summary data-focus-key="oem-readback-details">查看 OEM 读数</summary>
      <dl class="f1-oem-values">
        <div><dt>风扇控制器档位</dt><dd>${selectorText}</dd></div>
        <div><dt>功耗限制 PL1/PL2</dt><dd>${powerLimit(sample.pl1)} / ${powerLimit(sample.pl2)}</dd></div>
        <div><dt>曲线匹配</dt><dd>${esc(curveMatch)}</dd></div>
        <div><dt>控制开关</dt><dd>${raw(sample.controlGate)}</dd></div>
        <div><dt>跳过风扇保护</dt><dd>${safetyConfig}</dd></div>
        <div><dt>自定义风扇表</dt><dd>${tableRam}</dd></div>
        <div><dt>风扇告警</dt><dd>${sample.fanAlert === 0 || sample.fanAlert === 1 ? `${sample.fanAlert} · ${raw(sample.controlGate)}` : '未知'}</dd></div>
        <div><dt>保护恢复</dt><dd>${esc(recoveryText)}</dd></div>
        <div><dt>CPU 风扇</dt><dd>${measurement(sample.cpuFanDuty, '%')} / ${measurement(sample.cpuFanRpm, ' RPM')}</dd></div>
        <div><dt>GPU 风扇通道</dt><dd>${measurement(sample.gpuFanDuty, '%')} / ${measurement(sample.gpuFanRpm, ' RPM')}</dd></div>
      </dl>
      <details class="f1-oem-diagnostics" data-state-key="oem-readback-notes"><summary data-focus-key="oem-readback-notes">诊断值</summary>
        <p class="f1-oem-note">来源：BIOS 模式 / EC 档位 / 上次选择 · OEM 子档位：未确认 · 曲线：${esc(curveMatch)}</p>
        <p class="f1-oem-note">保护恢复：${esc(recoveryText)} · 跳过保护：${raw(sample.protectionControl)} · 控制开关：${raw(sample.controlGate)} · 安全复核：${recovery === 'verified' ? '已完成' : '未知'}</p>
        <p class="f1-oem-note">${esc(entryDiagnostic(model))} · ${esc(firmwareDiagnostic(model))}</p>
      </details>
      ${curve}
      </details>
    </section>`;
  }

  function oemMonitorMarkup(model) {
    const driver = model && model.driver && typeof model.driver === 'object' ? model.driver : {};
    const fan = driver.oemFan && typeof driver.oemFan === 'object' ? driver.oemFan : {};
    const recovery = ['idle', 'attempted', 'refused', 'readback-failed', 'verified'].includes(driver.fanProtectionRecovery)
      ? driver.fanProtectionRecovery : 'unknown';
    const recoveryText = recovery === 'unknown' ? '未知' : recovery;
    const status = ['sampling', 'sampled', 'unavailable', 'sleeping'].includes(fan.sampleStatus) ? fan.sampleStatus : 'unknown';
    const statusText = { sampling: '采样中', sampled: '已采样', unavailable: '不可用', sleeping: '睡眠中', unknown: '未知' }[status];
    const sample = status === 'sampled' ? fan : {};
    const measure = (value, unit) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? `${value}${unit}` : '—';
    const alert = sample.fanAlert === 0 ? '未触发 · 0' : sample.fanAlert === 1 ? '触发 · 1' : '—';
    return `<section class="f1-oem-monitor" aria-labelledby="f1-oem-monitor-title">
      <div class="f1-oem-monitor-heading"><h3 id="f1-oem-monitor-title">OEM 风扇通道</h3><span>只读 · ${statusText}</span></div>
      <div class="f1-oem-monitor-grid">
        <div><span>CPU 风扇</span><strong>${measure(sample.cpuFanDuty, '%')} / ${measure(sample.cpuFanRpm, ' RPM')}</strong></div>
        <div><span>OEM GPU 通道</span><strong>${measure(sample.gpuFanDuty, '%')} / ${measure(sample.gpuFanRpm, ' RPM')}</strong></div>
        <div><span>风扇告警位 · gate bit5</span><strong>${alert}</strong></div>
      </div>
      <p>风扇保护恢复 · F1PR：${esc(recoveryText)}。verified 仅确认保护位已清除且安全上下文已复核，不表示 gate 已启用或档位已应用。</p>
      <p>GPU 通道为 OEM 控制器读数，不代表独立显卡或独立实体风扇；本设备样本不提供此处的温度读数。</p>
    </section>`;
  }

  function selectedFamily(model) {
    const draft = model && model.performanceDraftFamily;
    return draft === 'performance' || draft === 'zen_db' ? draft : firmwareFamily(model);
  }

  function familyStage(family, selected) {
    const info = FAMILIES[family];
    return `<label class="f1-performance-stage f1-performance-stage-${info.className}${selected === family ? ' is-selected' : ''}">
      <input type="radio" name="f1-performance-stage" data-key="stage_family" value="${family}"${selected === family ? ' checked' : ''}>
      <strong>${esc(info.title)}</strong>
    </label>`;
  }

  function profileChoice(model, key) {
    const record = recordFor(model, key);
    const family = FAMILIES[key];
    const remembered = validRememberedValue(record, key);
    const pendingValue = validPendingValue(record, key);
    const pending = pendingValue !== null;
    const selected = pending ? pendingValue : remembered;
    const hardware = validHardwareValue(record, key);
    const values = OPTIONS[key];
    const selection = values.map(option => `<option value="${option.value}"${selected === option.value ? ' selected' : ''}>${esc(option.label)}</option>`).join('');

    let applyReason = '';
    if (pending) applyReason = '等待本机选择保存确认。';
    else if (remembered === null) applyReason = '先选择一个档位。';
    else if (!supportedValues(record, key).has(remembered)) applyReason = '此档位当前不可用。';
    else if (!requestable(record)) applyReason = reasonFor(record);

    const canApply = !applyReason;
    return `<div class="f1-performance-choice f1-performance-choice-${family.className}">
      <div class="f1-performance-heading">
        <div class="f1-performance-copy">
          <div class="f1-performance-title-line">${familyStage(key, selectedFamily(model))}</div>
          <strong class="f1-performance-current${hardware === null ? ' is-unknown' : ''}">当前档位：${hardware === null ? '未知' : esc(values.find(option => option.value === hardware).label)}</strong>
          <p class="f1-performance-remembered${selected === null ? ' is-unknown' : pending ? ' is-pending' : ''}">${pending ? '等待保存' : '上次选择'}：${selected === null ? '尚未选择' : esc(values.find(option => option.value === selected).label)}</p>
        </div>
      </div>
      <div class="f1-performance-actions">
        <select class="f1-performance-select" id="f1-performance-${key}" data-key="remember_${key}" data-family-key="${key}"${selected === null ? ' data-selection="none"' : ''} aria-label="${esc(`${family.title}档位`)}">${selection}</select>
        <button class="f1-performance-apply" type="button" data-key="apply_${key}" data-value="0"${canApply ? '' : ' disabled'} aria-label="应用${esc(family.title)}">应用</button>
      </div>
      ${!canApply && applyReason ? `<p class="f1-performance-apply-reason">${esc(applyReason)}</p>` : ''}
    </div>`;
  }

  function boostControl(model) {
    const record = recordFor(model, 'boost');
    const value = knownBoostValue(record);
    const canRequest = requestable(record);
    const enableBlocked = record.enableBlocked === true;
    const detail = !canRequest ? reasonFor(record) : enableBlocked ? (record.blockedReason || '当前条件不允许启用强冷。') : '';
    const stateText = value === null ? '状态未知' : value === 1 ? '已开启' : '已关闭';
    const controls = value === null
      ? `<button class="f1-performance-boost-button" type="button" data-key="boost" data-value="1"${canRequest && !enableBlocked && supportedValues(record, 'boost').has(1) ? '' : ' disabled'}>开启强冷</button>
         <button class="f1-performance-boost-button is-secondary" type="button" data-key="boost" data-value="0"${canRequest && supportedValues(record, 'boost').has(0) ? '' : ' disabled'}>关闭强冷</button>`
      : `<button class="f1-performance-boost-button${value === 1 ? ' is-active' : ''}" type="button" data-key="boost" data-value="${value === 1 ? 0 : 1}"${canRequest && (value === 1 || !enableBlocked) ? '' : ' disabled'}>${value === 1 ? '关闭强冷' : '开启强冷'}</button>`;
    return `<div class="f1-performance-boost">
      <div class="f1-performance-copy">
        <h3>极致强冷</h3>
        <p class="f1-performance-boost-state">${stateText}</p>
        ${detail ? `<p class="f1-performance-reason">${esc(detail)}</p>` : ''}
      </div>
      <div class="f1-performance-boost-actions">${controls}</div>
    </div>`;
  }

  function render(model) {
    const safeModel = model && typeof model === 'object' ? model : {};
    const content = profileChoice(safeModel, 'performance') + profileChoice(safeModel, 'zen_db') + boostControl(safeModel);
    return `<section class="settings-panel panel-wide f1-performance" aria-labelledby="f1-performance-title">
      <div class="panel-heading"><h2 id="f1-performance-title">性能与散热</h2></div>
      <div class="f1-performance-status"><p class="f1-performance-entry">${esc(entrySummary(safeModel))}</p><p class="f1-performance-firmware-saved">${esc(firmwareSavedSummary(safeModel))}</p></div>
      <div class="f1-performance-list">${content}${oemFanSection(safeModel)}</div>
    </section>`;
  }

  window.F1PerformanceMarkup = render;
  window.F1OEMMonitorMarkup = oemMonitorMarkup;
})();
