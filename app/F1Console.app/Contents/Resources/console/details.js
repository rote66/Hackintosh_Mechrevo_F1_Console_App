(() => {
  'use strict';

  const esc = value => String(value === null || value === undefined ? '' : value)
    .replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const plain = value => typeof value === 'string' && value.trim() ? value.trim() : '';
  const finite = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
  const byteValue = value => {
    const number = finite(value);
    if (number === null || number < 0) return '';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let amount = number, unit = 0;
    while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit++; }
    return `${amount.toFixed(unit ? 1 : 0)} ${units[unit]}`;
  };

  function battery(input) {
    const data = input && typeof input === 'object' ? input : {};
    const rawPercent = finite(data.percent);
    const percent = rawPercent !== null && rawPercent >= 0 && rawPercent <= 100 ? Math.round(rawPercent) : null;
    const chargeState = data.charging === true ? '正在充电' : data.charging === false ? '未充电' : '状态未知';
    const source = plain(data.source);
    const sourceIsAc = /(?:^|\b)(?:ac|adapter)(?:\b|$)/i.test(source);
    const remaining = sourceIsAc ? '不适用' : plain(data.remaining) || '—';
    const full = plain(data.full) || '—';
    const fillWidth = percent === null ? 0 : Math.round(106 * percent / 100);
    const meter = percent === null
      ? 'role="img" aria-label="电池电量未知"'
      : `role="meter" aria-label="电池电量" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-valuetext="${percent}%"`;

    return `<section class="detail-battery" aria-label="电池状态">
      <div class="detail-battery-top">
        <div class="detail-battery-gauge" ${meter}>
          <svg class="detail-battery-art" viewBox="0 0 134 54" aria-hidden="true" focusable="false">
            <rect class="detail-battery-track" x="6" y="11" width="106" height="32" rx="4"></rect>
            <rect class="detail-battery-fill" x="6" y="11" width="${fillWidth}" height="32" rx="4"></rect>
            <rect class="detail-battery-outline" x="2" y="7" width="118" height="40" rx="7"></rect>
            <rect class="detail-battery-terminal" x="123" y="18" width="8" height="18" rx="2"></rect>
          </svg>
        </div>
        <div class="detail-battery-power">
          <img src="assets/plug.png" alt="" aria-hidden="true">
          <div><strong>${esc(chargeState)}</strong>${source ? `<span>${esc(source)}</span>` : ''}</div>
        </div>
      </div>
      <dl class="detail-battery-readings">
        <div><dt>现在电量</dt><dd>${percent === null ? '—' : `${percent}%`}</dd></div>
        <div><dt>剩余时间</dt><dd>${esc(remaining)}</dd></div>
        <div><dt>充饱时间</dt><dd>${esc(full)}</dd></div>
      </dl>
    </section>`;
  }

  function health(selectMarkup) {
    const selector = typeof selectMarkup === 'string' ? selectMarkup : '';
    const modes = [
      ['health-0.png', '通勤模式', '适合很长时间使用电池工作的环境'],
      ['health-1.png', '平衡模式', '偶而会携带电脑工作，且不需要多余靠电池供电'],
      ['health-2.png', '坚守模式', '如果很容易接续适配器工作，无携带电脑外出工作的需求，强烈建议使用此模式，延长电池的寿命'],
    ];
    const rows = modes.map(([image, title, description]) => `<li class="detail-health-mode">
      <img src="assets/${image}" alt="" aria-hidden="true">
      <div><strong>${title}</strong><span>${description}</span></div>
    </li>`).join('');
    return `<section class="detail-health" aria-labelledby="detailHealthTitle">
      <h2 id="detailHealthTitle">电池健康策略</h2>
      <div class="detail-health-selector">${selector}</div>
      <ul class="detail-health-modes">${rows}</ul>
      <p class="detail-health-note">模式名称沿用设备配置，不对应固定充电百分比。</p>
    </section>`;
  }

  function typec(setting, onOffAllowed, availability) {
    const selected = Number.isSafeInteger(setting) && (setting === 1 || setting === 2) ? setting : null;
    const allowed = Array.isArray(onOffAllowed) ? onOffAllowed : [];
    const availabilityRows = Array.isArray(availability) ? availability : [];
    const options = [
      { value: 1, title: '充电优先', description: '由连接Type-C适配器供电。' },
      { value: 2, title: '效能优先', description: '为了获得更好的性能，Type-C和电池将同时供电。' },
    ];
    const rows = options.map((option, index) => {
      const enabled = allowed[index] === true;
      const checked = selected === option.value;
      const status = availabilityRows[index];
      const reason = !enabled && status && typeof status.reason === 'string' ? status.reason.trim() : '';
      return `<button class="detail-typec-choice${checked ? ' is-selected' : ''}" type="button" aria-pressed="${checked}" data-key="typec_port" data-value="${option.value}"${enabled ? '' : ' disabled'}>
        <span class="detail-typec-indicator" aria-hidden="true"></span>
        <span class="detail-typec-copy"><strong>${option.title}</strong><small>${option.description}</small>${reason ? `<small class="detail-typec-reason">${esc(reason)}</small>` : ''}</span>
        ${checked ? '<span class="detail-typec-check" aria-hidden="true">✓</span>' : ''}
      </button>`;
    }).join('');
    return `<section class="detail-typec" aria-labelledby="detailTypeCTitle">
      <h2 id="detailTypeCTitle">Type-C 策略</h2>
      <p class="detail-typec-note">选择适配器供电优先级，不切换物理接口。</p>
      <div class="detail-typec-options" role="group" aria-label="Type-C 供电优先级">${rows}</div>
    </section>`;
  }

  function system(systemData, driverData) {
    const systemInfo = systemData && typeof systemData === 'object' ? systemData : {};
    const driver = driverData && typeof driverData === 'object' ? driverData : {};
    const memory = systemInfo.memory && typeof systemInfo.memory === 'object' ? systemInfo.memory : {};
    const storage = systemInfo.storage && typeof systemInfo.storage === 'object' ? systemInfo.storage : {};
    const cpuValues = [plain(systemInfo.cpu), finite(systemInfo.cpuCount) !== null && systemInfo.cpuCount > 0 ? `${Math.round(systemInfo.cpuCount)} 个逻辑核心` : '', plain(systemInfo.load) ? `负载 ${plain(systemInfo.load)}` : ''].filter(Boolean);
    const memoryTotal = byteValue(memory.totalBytes);
    const memoryUsed = byteValue(memory.usedBytes);
    const memoryPercent = finite(memory.percent);
    const memoryDetails = [memoryUsed && memoryTotal ? `已用 ${memoryUsed}` : '', memoryPercent !== null && memoryPercent >= 0 && memoryPercent <= 100 ? `使用率 ${Math.round(memoryPercent)}%` : ''].filter(Boolean);
    const storageTotal = byteValue(storage.totalBytes);
    const storageFree = byteValue(storage.freeBytes);
    const storageDetails = [storageTotal && plain(storage.model) ? `总量 ${storageTotal}` : '', storageFree ? `可用 ${storageFree}` : '', plain(storage.interface)].filter(Boolean);
    const rows = [];
    const osName = plain(systemInfo.os);
    const modelName = plain(systemInfo.model);
    if (osName) rows.push(['nav-system.png', '系统版本', osName, []]);
    if (modelName) rows.push(['nav-system.png', '设备型号', modelName, []]);
    rows.push(['cpu.png', 'CPU信息', cpuValues[0] || '—', cpuValues.slice(1)]);
    const memoryMain = memoryTotal ? `总量 ${memoryTotal}` : memoryUsed ? `已用 ${memoryUsed}` : memoryDetails.shift() || '—';
    rows.push(['ram.png', '内存信息', memoryMain, memoryDetails]);
    const storageModel = plain(storage.model);
    const storageMain = storageModel || (storageTotal ? `总量 ${storageTotal}` : storageFree ? `可用 ${storageFree}` : plain(storage.interface));
    rows.push(['ssd.png', '储存装置信息', storageMain || '—', storageDetails.filter(value => value !== `总量 ${storageTotal}` || !storageModel)]);
    const metricRows = rows.map(([image, title, value, details]) => `<li class="detail-system-row">
      <img src="assets/${image}" alt="" aria-hidden="true">
      <div class="detail-system-copy"><span>${title}</span><strong>${esc(value)}</strong>${details.length ? `<small>${details.map(esc).join(' · ')}</small>` : ''}</div>
    </li>`).join('');

    const version = finite(driver.version);
    const driverState = plain(driver.state);
    const availability = plain(driver.availability);
    const driverDetails = [];
    if (driverState) driverDetails.push(`<div><dt>驱动状态</dt><dd>${esc(driverState)}</dd></div>`);
    if (version !== null && Number.isInteger(version)) {
      driverDetails.push(`<div><dt>ABI</dt><dd>${esc(version)}${driver.abi === true ? ' · 兼容' : driver.abi === false ? ' · 不兼容' : ''}</dd></div>`);
    } else if (availability === 'disconnected' || availability === 'unreadable' || availability === 'ambiguous') {
      const stateText = availability === 'disconnected' ? '未连接' : availability === 'ambiguous' ? '服务重复' : '不可读';
      driverDetails.push(`<div><dt>驱动状态</dt><dd>${stateText}</dd></div>`);
    }
    const capabilities = [plain(driver.hardwareCapabilities), plain(driver.capabilities)].filter(Boolean);
    if (capabilities.length) driverDetails.push(`<div><dt>驱动能力</dt><dd>${capabilities.map(esc).join(' · ')}</dd></div>`);
    const driverMarkup = driverDetails.length ? `<dl class="detail-driver-readings">${driverDetails.join('')}</dl>` : '';

    if (!metricRows && !driverMarkup) return '<section class="detail-system" aria-label="系统信息"></section>';
    return `<section class="detail-system" aria-label="系统信息">
      ${metricRows ? `<ul class="detail-system-metrics">${metricRows}</ul>` : ''}
      ${driverMarkup ? `<div class="detail-driver-strip"><span class="detail-driver-mark" aria-hidden="true">F1</span>${driverMarkup}</div>` : ''}
    </section>`;
  }

  window.F1DetailMarkup = { battery, health, typec, system };
})();
