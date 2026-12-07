(() => {
  'use strict';

  const CATEGORIES = [
    { id: 'general', title: '常规设置', subtitle: '快速切换', image: 'home-general.png', icon: 'nav-general.png', firstPage: 'general' },
    { id: 'performance', title: '性能', subtitle: '模式选择', image: 'home-performance.png', icon: 'nav-performance.png', firstPage: 'performance' },
    { id: 'battery', title: '电池', subtitle: '电池状态, 电池健康, Type-C 模式', image: 'home-battery.png', icon: 'nav-status.png', firstPage: 'battery_status' },
    { id: 'display', title: '显示设置', subtitle: '显示功能', image: 'home-display.png', icon: 'nav-display.png', firstPage: 'display' },
    { id: 'lighting', title: '灯光设置', subtitle: '背光设置', image: 'home-lighting.png', icon: 'nav-backlight.png', firstPage: 'backlight' },
    { id: 'device', title: '设备信息', subtitle: '系统信息, 系统监控', image: 'home-device.png', icon: 'nav-system.png', firstPage: 'system_info' },
  ];
  const NAV_GROUPS = [
    { title: '常规设置', icon: 'nav-general.png', pages: [{ id: 'general', title: '快速切换' }] },
    { title: '性能', icon: 'nav-performance.png', pages: [{ id: 'performance', title: '模式选择' }] },
    { title: '电池', icon: 'nav-status.png', pages: [{ id: 'battery_status', title: '电池状态' }, { id: 'battery_health', title: '电池健康' }, { id: 'typec', title: 'Type-C 模式' }] },
    { title: '显示设置', icon: 'nav-display.png', pages: [{ id: 'display', title: '显示功能' }] },
    { title: '灯光设置', icon: 'nav-backlight.png', pages: [{ id: 'backlight', title: '背光设置' }, { id: 'idle_timer', title: '闲置计时器' }] },
    { title: '设备信息', icon: 'nav-system.png', pages: [{ id: 'system_info', title: '系统信息' }, { id: 'system_monitor', title: '系统监控' }, { id: 'diagnostics', title: '设备诊断' }] },
  ];
  const EFFECTS = [
    { value: 1, label: '标准' }, { value: 2, label: '多彩模式' }, { value: 3, label: '视频模式' },
    { value: 4, label: '上网模式' }, { value: 5, label: '护眼模式' }, { value: 6, label: '电影模式' }, { value: 7, label: '照片模式' },
  ];
  const OPTIONS = {
    performance: [{ value: 0, label: 'Low', note: '低功耗' }, { value: 1, label: 'Med', note: '均衡' }, { value: 2, label: 'High', note: '高性能' }],
    zen_db: [{ value: 20, label: '20 dB' }, { value: 30, label: '30 dB' }, { value: 40, label: '40 dB' }],
    battery_health: [{ value: 0, label: '通勤模式' }, { value: 1, label: '平衡模式' }, { value: 2, label: '坚守模式' }],
    typec_port: [{ value: 1, label: '充电优先' }, { value: 2, label: '效能优先' }],
    keyboard_backlight: [{ value: 1, label: '一级' }, { value: 2, label: '二级' }],
    backlight_idle: [{ value: 0, label: '关闭' }, { value: 15, label: '15 秒' }, { value: 30, label: '30 秒' }],
  };
  const CHECKS = {
    general: [
      { key: 'osd_suppress', title: '关闭OSD显示', description: '隐藏快捷键提示浮层，Fn 快捷键仍可使用。', icon: 'nav-general.png' },
      { key: 'usb_s5', title: '关机下使用USB给电', description: '关机状态下为 USB 设备供电。', icon: 'nav-typec.png' },
      { key: 'touchpad_hotkey', title: '触摸板切换键', description: '启用键盘快捷键切换触摸板。', icon: 'nav-backlight.png' },
      { key: 'ac_auto_power', title: '来电自动开机', description: '接入电源时自动启动设备。', icon: 'nav-status.png' },
    ],
    lighting: [{ key: 'keyboard_power', title: '键盘背光', description: '打开或关闭键盘背光。', icon: 'nav-backlight.png' }],
  };
  const KEY_WHITELISTS = {
    performance: [0, 1, 2], zen_db: [20, 30, 40], boost: [0, 1], usb_s5: [0, 1], typec_port: [1, 2],
    touchpad_hotkey: [0, 1], ac_auto_power: [0, 1], display_effect: [0, 1, 2, 3, 4, 5, 6, 7], display_enhance: [0, 1],
    keyboard_backlight: [0, 1, 2], keyboard_power: [0, 1], backlight_idle: [0, 15, 30],
    battery_health: [0, 1, 2], osd_suppress: [0, 1],
  };
  const DISPLAY_KEYS = {
    display_enhance: 'enabled', display_effect: 'mode', display_brightness: 'brightness', display_temperature: 'temperature',
    display_gamma: 'gamma', display_red: 'red', display_blue: 'blue', display_green: 'green',
  };
  const DISPLAY_RANGES = Object.keys(DISPLAY_KEYS).filter(key => key !== 'display_enhance' && key !== 'display_effect');
  const LOCAL_KEYS = ['osd_suppress', ...Object.keys(DISPLAY_KEYS)];
  const PROFILE_KEYS = ['performance', 'zen_db'];
  const LOCAL_PROFILE_PREFERENCES = { remember_performance: 'performance', remember_zen_db: 'zen_db' };
  const PROFILE_APPLY_KEYS = { apply_performance: 'performance', apply_zen_db: 'zen_db' };
  const PAGE_TITLES = {
    general: '快速切换', performance: '模式选择', battery_status: '电池状态', battery_health: '电池健康', typec: 'Type-C 模式',
    display: '显示功能', backlight: '背光设置', idle_timer: '闲置计时器', system_info: '系统信息', system_monitor: '系统监控', diagnostics:'设备诊断',
  };
  const state = { model: {}, route: 'home', deviceInfoRequested: false, refreshSelectKey: null, rememberedPending: {}, performanceDraftFamily: null, performancePendingApply: null };
  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.prototype.slice.call((root || document).querySelectorAll(selector));
  const text = value => value === null || value === undefined || value === '' ? '—' : String(value);
  const esc = value => String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const icon = filename => `<img class="asset-icon" src="assets/${String(filename).endsWith('.png') ? filename : `${filename}.png`}" alt="">`;

  function atPath(object, path) {
    const parts = path.split('.');
    let value = object;
    for (let i = 0; i < parts.length; i++) {
      if (value === null || value === undefined) return undefined;
      value = value[parts[i]];
    }
    return value;
  }

  function numberOrNull(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function formatBytes(value) {
    const number = numberOrNull(value);
    if (number === null || number < 0) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let amount = number, unit = 0;
    while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit++; }
    return `${amount.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
  }

  function formatDuration(value) {
    if (value === null || value === undefined || value === '') return '—';
    if (typeof value === 'string') return value;
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return '—';
    const totalMinutes = Math.round(number / 60);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return hours ? `${hours} 小时 ${minutes} 分钟` : `${Math.max(1, minutes)} 分钟`;
  }

  function modelSetting(key) {
    const settings = state.model.settings || {};
    if (settings[key] && typeof settings[key] === 'object') {
      return settings[key];
    }
    if (DISPLAY_KEYS[key]) {
      const display = settings.display || {};
      const record = {};
      Object.keys(display).forEach(name => { record[name] = display[name]; });
      record.value = DISPLAY_RANGES.indexOf(key) >= 0 ? atPath(display, `values.${DISPLAY_KEYS[key]}`) : display[DISPLAY_KEYS[key]];
      if (key === 'display_effect') record.supportedValues = Array.isArray(display.supportedValues) ? display.supportedValues : KEY_WHITELISTS[key];
      if (DISPLAY_RANGES.indexOf(key) >= 0) record.available = display.available === true && atPath(display.supported, DISPLAY_KEYS[key]) === true;
      return record;
    }
    return {};
  }

  function settingValue(key) {
    const value = modelSetting(key).value;
    if (value === true) return 1;
    if (value === false) return 0;
    return value === undefined ? null : value;
  }

  function settingAvailable(key) {
    return modelSetting(key).available === true;
  }

  function settingReason(key) {
    const record = modelSetting(key);
    if (record.enableBlocked && record.blockedReason) return String(record.blockedReason);
    if (record.reason) return String(record.reason);
    if (!settingAvailable(key)) return '驱动未确认此项设置，暂不可用。';
    if (settingValue(key) === null && LOCAL_KEYS.indexOf(key) < 0 && PROFILE_KEYS.indexOf(key) < 0) return '当前状态未知，无法安全写入。';
    return '';
  }

  function allowedValues(key) {
    const record = modelSetting(key);
    if (Array.isArray(record.supportedValues)) return new Set(record.supportedValues.map(Number));
    return new Set(KEY_WHITELISTS[key] || []);
  }

  function canRequest(key, value) {
    const record = modelSetting(key);
    if (!settingAvailable(key) && record.requestable !== true) return false;
    if (DISPLAY_RANGES.indexOf(key) >= 0) return Number.isInteger(Number(value)) && Number(value) >= -50 && Number(value) <= 50 && state.model.settings.display.enabled === true;
    const allowed = allowedValues(key);
    if (!allowed.has(Number(value))) return false;
    if (record.enableBlocked && Number(value) === 1) return false;
    if (key === 'boost') return true;
    if (settingValue(key) === null && LOCAL_KEYS.indexOf(key) < 0 && PROFILE_KEYS.indexOf(key) < 0) return false;
    return true;
  }

  function canApplyProfile(action, value) {
    const profileKey = PROFILE_APPLY_KEYS[action];
    if (!profileKey || value !== 0) return false;
    if (Object.prototype.hasOwnProperty.call(state.rememberedPending, profileKey)) return false;
    if (state.performancePendingApply && state.performancePendingApply.family === profileKey) return false;
    const record = modelSetting(profileKey);
    const remembered = record.rememberedValue;
    if (Number.isSafeInteger(record.pendingRememberedValue) && (KEY_WHITELISTS[profileKey] || []).includes(record.pendingRememberedValue)) return false;
    if (!Number.isSafeInteger(remembered) || !(KEY_WHITELISTS[profileKey] || []).includes(remembered) || !allowedValues(profileKey).has(remembered)) return false;
    const canRequest = record.requestable === true || (record.requestable === undefined && settingAvailable(profileKey));
    if (!canRequest || (record.enableBlocked && remembered === 1)) return false;
    return true;
  }

  function syncPerformanceApplyButtons() {
    Object.keys(PROFILE_APPLY_KEYS).forEach(action => {
      const button = $(`button[data-key="${action}"]`, $('#detailContent'));
      if (button) button.disabled = !canApplyProfile(action, 0);
    });
  }

  function syncPerformanceStageRadios() {
    const selected = state.performanceDraftFamily || firmwareFamily(state.model);
    $$('input[data-key="stage_family"]', $('#detailContent')).forEach(input => {
      const checked = input.value === selected;
      if (input.checked !== checked) input.checked = checked;
      const label = input.closest('.f1-performance-stage');
      if (label) label.classList.toggle('is-selected', checked);
    });
  }

  function firmwareFamily(model) {
    const value = atPath(model, 'driver.firmwarePowerMode');
    return value === 0 ? 'zen_db' : value === 1 ? 'performance' : null;
  }

  function confirmPerformanceApply(model) {
    const pending = state.performancePendingApply;
    if (!pending) return;
    const driver = model && model.driver && typeof model.driver === 'object' ? model.driver : {};
    const record = modelSetting(pending.family);
    const request = Number.isSafeInteger(driver.presetRequest) ? driver.presetRequest : null;
    const supportedResult = ['applied', 'confirmed'].includes(driver.presetStatus);
    if (atPath(model, 'status.kind') === 'error') {
      state.performancePendingApply = null;
      return;
    }
    const target = pending.family === 'performance' ? pending.value : 3 + [20, 30, 40].indexOf(pending.value);
    if (pending.requestBefore === null || request !== pending.requestBefore + 1 || driver.presetTarget !== target ||
        record.value !== pending.value || driver.profileEntry !== 'preset') return;
    if (supportedResult && firmwareFamily(model) === pending.family) {
      state.performanceDraftFamily = null;
    } else if (!/^ec-applied-efi-(unavailable|schema-invalid|read-failed|write-failed|unverified)$/.test(driver.presetStatus)) {
      return;
    }
    // EC finished even if EFI did not. Leave the draft visible for an explicit retry.
    state.performancePendingApply = null;
  }

  function bridgeHandler() {
    const webkit = window.webkit;
    return webkit && webkit.messageHandlers ? webkit.messageHandlers.f1 : null;
  }

  function send(key, value) {
    const preferenceFamily = LOCAL_PROFILE_PREFERENCES[key];
    if (preferenceFamily) {
      const allowed = KEY_WHITELISTS[preferenceFamily] || [];
      if (!Number.isSafeInteger(value) || allowed.indexOf(value) < 0) return false;
      const handler = bridgeHandler();
      if (!handler || typeof handler.postMessage !== 'function') {
        showStatus('无法连接设置服务', 'error');
        return false;
      }
      try {
        handler.postMessage({ key, value });
        showStatus('保存选择中', 'info');
        return true;
      } catch (_) {
        showStatus('选择未保存', 'error');
        return false;
      }
    }
    if ((key === 'confirm_usb_s5_prepare' || key === 'confirm_usb_s5_prepare_on') && value === 0) {
      const driver = state.model.driver || {};
      const configured = modelSetting('usb_s5').configured;
      const onPath = key === 'confirm_usb_s5_prepare_on';
      const ready = onPath
        ? driver.usbS5PrepareOnReady === 1 && driver.usbS5PrepareOnReason === 'ready'
        : driver.usbS5PrepareReady === 1 && driver.usbS5PrepareReason === 'ready';
      if (!ready || !(driver.authorization && driver.authorization.available === true) ||
          driver.usbS5Support !== false || driver.usbS5ReadbackKnown !== false ||
          configured !== (onPath ? 1 : 0) || settingValue('ac_auto_power') !== 0) return false;
      const handler = bridgeHandler();
      if (!handler || typeof handler.postMessage !== 'function') {
        showStatus('无法连接设置服务', 'error');
        return false;
      }
      try {
        handler.postMessage({ key, value: 0 });
        showStatus(onPath ? '正在请求初始化 USB 控制；S5 供电可能生效' : '正在请求初始化 USB 供电控制', 'info');
        return true;
      } catch (_) {
        showStatus('初始化请求未发送', 'error');
        return false;
      }
    }
    if (Object.prototype.hasOwnProperty.call(PROFILE_APPLY_KEYS, key)) {
      if (!canApplyProfile(key, value)) return false;
      const handler = bridgeHandler();
      if (!handler || typeof handler.postMessage !== 'function') {
        showStatus('无法连接设置服务', 'error');
        return false;
      }
      const previousDraft = state.performanceDraftFamily;
      const previousPending = state.performancePendingApply;
      try {
        const family = PROFILE_APPLY_KEYS[key];
        state.performanceDraftFamily = family;
        state.performancePendingApply = {
          family,
          value: modelSetting(family).rememberedValue,
          requestBefore: Number.isSafeInteger(atPath(state.model, 'driver.presetRequest')) ? atPath(state.model, 'driver.presetRequest') : null,
        };
        handler.postMessage({ key, value: 0 });
        syncPerformanceApplyButtons();
        showStatus('已发送，等待设备确认', 'info');
        return true;
      } catch (_) {
        state.performanceDraftFamily = previousDraft;
        state.performancePendingApply = previousPending;
        syncPerformanceApplyButtons();
        showStatus('未发送', 'error');
        return false;
      }
    }
    if (PROFILE_KEYS.indexOf(key) >= 0) return false;
    if (key === 'authorize' && value === 0) {
      const handler = bridgeHandler();
      if (!handler || typeof handler.postMessage !== 'function') { showStatus('无法连接设置服务', 'error'); return false; }
      try { handler.postMessage({ key, value: 0 }); showStatus('正在请求管理员授权', 'info'); return true; }
      catch (_) { showStatus('授权请求未发送', 'error'); return false; }
    }
    if (key === 'display_reset' && value === 0) {
      const handler = bridgeHandler();
      if (!handler || typeof handler.postMessage !== 'function') { showStatus('无法连接设置服务', 'error'); return false; }
      try { handler.postMessage({ key, value }); showStatus('正在恢复显示默认值', 'info'); return true; }
      catch (_) { showStatus('恢复请求未发送', 'error'); return false; }
    }
    if (key.indexOf('display_') === 0 && !DISPLAY_KEYS[key]) return false;
    if (!canRequest(key, value)) return false;
    const handler = bridgeHandler();
    if (!handler || typeof handler.postMessage !== 'function') {
      showStatus('无法连接设置服务', 'error');
      return false;
    }
    try {
      handler.postMessage({ key, value: Number.isInteger(value) ? value : null });
      showStatus('请求已发送，等待设备读回', 'info');
      return true;
    } catch (_) {
      showStatus('请求未发送', 'error');
      return false;
    }
  }

  function requestDeviceInfo() {
    if (state.deviceInfoRequested) return;
    const handler = bridgeHandler();
    if (!handler || typeof handler.postMessage !== 'function') return;
    try {
      handler.postMessage({ key: 'device_info', value: 0 });
      state.deviceInfoRequested = true;
    } catch (_) { }
  }

  function showStatus(message, kind) {
    const target = $('#statusMessage');
    if (!target) return;
    target.textContent = message;
    target.className = `status-message status-${kind || 'info'}`;
  }

  function renderNav() {
    let html = `<button class="nav-item home-nav ${state.route === 'home' ? 'active' : ''}" type="button" data-route="home" aria-current="${state.route === 'home' ? 'page' : 'false'}"><span class="home-glyph" aria-hidden="true">⌂</span><span>主页</span></button>`;
    const group = NAV_GROUPS.filter(item => item.pages.some(page => page.id === state.route))[0];
    if (group) {
      html += `<div class="nav-group group-active"><div class="nav-group-title">${icon(group.icon)}<span>${esc(group.title)}</span></div><div class="nav-subitems">${group.pages.map(page => `<button class="nav-subitem ${state.route === page.id ? 'active' : ''}" type="button" data-route="${page.id}" aria-current="${state.route === page.id ? 'page' : 'false'}">${esc(page.title)}</button>`).join('')}</div></div>`;
    }
    $('#primaryNav').innerHTML = html;
  }

  function renderHome() {
    $('#categoryGrid').innerHTML = CATEGORIES.map(item => `<button class="category-entry" type="button" data-route="${item.firstPage}" aria-label="${esc(`${item.title}，${item.subtitle}`)}"><img class="home-icon" src="assets/${item.image}" alt=""><span class="entry-copy"><span class="entry-label">${esc(item.title)}</span><span class="entry-subtitle">${esc(item.subtitle)}</span></span></button>`).join('');
  }

  function mutualExclusionReason(key) {
    if (key === 'usb_s5' && settingValue('ac_auto_power') === 1) return '需先关闭“来电自动开机”。';
    if (key === 'ac_auto_power' && settingValue('usb_s5') === 1) return '需先关闭“关机下使用USB给电”。';
    return '';
  }

  function usbConfiguredEvidence() {
    const configured = modelSetting('usb_s5').configured;
    const known = configured === 0 || configured === 1;
    const telemetry = atPath(state.model, 'driver.telemetryStatus');
    const result = known ? (configured === 1 ? '1（开）' : '0（关）') : '未知';
    const detail = known ? '仅是 EC 配置位读回，不代表功能可用或当前正在供电。' : `稳定配置读回不可用${telemetry ? `（EC 读取：${telemetry}）` : ''}。`;
    return `<p class="usb-config-evidence" aria-label="EC USB S5 配置位">EC 配置位 0x767[4]：${result}。${esc(detail)}</p>`;
  }

  function usbS5PrepareControl() {
    const driver = state.model.driver || {};
    const configured = modelSetting('usb_s5').configured;
    const ac = settingValue('ac_auto_power');
    const reason = driver.usbS5PrepareReason;
    const ready = driver.usbS5PrepareReady === 1 && reason === 'ready';
    const onReason = driver.usbS5PrepareOnReason;
    const onReady = driver.usbS5PrepareOnReady === 1 && onReason === 'ready';
    const authorized = driver.authorization && driver.authorization.available === true;
    const usbUnavailable = driver.usbS5Support === false && driver.usbS5ReadbackKnown === false;
    const canPrepare = ready && authorized && configured === 0 && ac === 0 && usbUnavailable;
    const canPrepareOn = onReady && authorized && configured === 1 && ac === 0 && usbUnavailable;
    if (canPrepareOn) {
      return `<div class="usb-prepare-block"><button class="usb-prepare-button" type="button" data-key="confirm_usb_s5_prepare_on" data-value="0">初始化并保留 S5 USB 开启配置</button><p class="usb-prepare-status">初始化会保留 EC 配置位 0x767[4]=1；固件可能因此在 S5 向 USB 供电，实际供电状态无法确认。</p></div>`;
    }
    if (canPrepare) {
      return `<div class="usb-prepare-block"><button class="usb-prepare-button" type="button" data-key="confirm_usb_s5_prepare" data-value="0">初始化 USB 供电控制</button><p class="usb-prepare-status">只初始化驱动控制接口，不会切换 USB S5 当前开关。</p></div>`;
    }
    let message = '驱动未确认可安全初始化 USB 供电控制。';
    if (reason === 'already-supported' || onReason === 'already-supported' || driver.usbS5Support === true) {
      message = '驱动已报告 USB S5 支持，无需初始化控制接口。';
    } else if (configured === 1 || reason === 'usb-already-configured') {
      const blockers = [];
      if (!authorized) blockers.push('当前管理员授权会话不可用');
      if (ac === 1 || onReason === 'ac-enabled') blockers.push('来电自动开机已开启，需先关闭');
      else if (onReason === 'ac-state-unknown' || onReason === 'ac-unsupported' || ac === null) blockers.push('来电自动开机状态未知或未获支持');
      if (onReason === 'usb-not-configured') blockers.push('EC 配置位读回与就绪状态不一致，请刷新');
      else if (onReason === 'telemetry-unavailable' || driver.telemetryStatus === 'unavailable') blockers.push('EC 配置位或硬件状态读回不稳定');
      if (onReason === 'capability-unavailable' || !Number.isInteger(driver.usbS5PrepareOnReady)) {
        blockers.push(driver.hardwareCapabilities === 'ec:14'
          ? '请核对此包配套的 F1Profile 0.9.27 驱动与 SSDT RVER=27/WRDY'
          : '当前硬件能力未确认，无法验证配置开启的初始化路径');
      } else if (onReason === 'ready' && (!authorized || ac !== 0 || !usbUnavailable)) {
        blockers.push('当前读回与初始化就绪状态不一致，请刷新复查');
      }
      if (!blockers.length) blockers.push('驱动未确认配置开启的 USB S5 初始化条件');
      message = `EC 配置位已开启。${blockers.join('；')}；未执行初始化。`;
    } else if (ac === 1 || reason === 'ac-enabled') {
      message = '请先关闭来电自动开机，再重新检查初始化条件。';
    } else if (reason === 'ac-state-unknown' || reason === 'ac-unsupported' || ac === null) {
      message = '来电自动开机状态未知或未获支持，暂不提供初始化。';
    } else if (configured !== 0 || reason === 'telemetry-unavailable') {
      message = 'EC USB 配置位读回未知或不稳定，暂不提供初始化。';
    } else if (!authorized) {
      message = '需要当前管理员授权会话后才能初始化。';
    } else if (reason === 'capability-unavailable') {
      message = '驱动未声明安全的 USB 控制初始化路径。';
    }
    return `<p class="usb-prepare-status">${esc(message)}</p>`;
  }

  function checkRow(item) {
    const value = settingValue(item.key);
    const known = value === 0 || value === 1;
    const available = settingAvailable(item.key);
    const mutualReason = mutualExclusionReason(item.key);
    const nextValue = known ? (value === 1 ? 0 : 1) : 1;
    const blockedEnable = modelSetting(item.key).enableBlocked && nextValue === 1;
    const requestAllowed = canRequest(item.key, nextValue);
    const disabled = !available || (!known && LOCAL_KEYS.indexOf(item.key) < 0) || !!blockedEnable || !requestAllowed || (!!mutualReason && value !== 1);
    const checked = known && value === 1;
    const reason = mutualReason || (blockedEnable ? settingReason(item.key) : '') || (!requestAllowed ? settingReason(item.key) || '驱动未公布此设置的可用写入值。' : '');
    const evidence = item.key === 'usb_s5' ? usbConfiguredEvidence() : '';
    const prepareControl = item.key === 'usb_s5' ? usbS5PrepareControl() : '';
    return `<div class="setting-row"><label class="check-control" aria-label="${esc(item.title)}"><input type="checkbox" aria-label="${esc(item.title)}" data-key="${item.key}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}><i aria-hidden="true"></i></label>${icon(item.icon)}<div class="setting-copy"><h3>${esc(item.title)}</h3><p>${esc(item.description)}</p>${evidence}${prepareControl}${disabled ? `<p class="disabled-reason">${esc(reason || '状态未知，暂不可用。')}</p>` : ''}</div></div>`;
  }

  function optionValues(key) {
    return allowedValues(key);
  }

  function renderSelect(key, title, description, options, iconName) {
    const value = settingValue(key);
    const supported = optionValues(key);
    const available = settingAvailable(key);
    const visibleOptions = options.filter(option => supported.has(option.value));
    const disabled = !available || visibleOptions.length === 0 || (!valueKnown(key) && PROFILE_KEYS.indexOf(key) < 0 && LOCAL_KEYS.indexOf(key) < 0);
    const reason = settingReason(key);
    const selected = valueKnown(key) ? visibleOptions.find(option => option.value === Number(value)) : null;
    const optionHtml = visibleOptions.map(option => `<option value="${option.value}" ${selected && selected.value === option.value ? 'selected' : ''}>${esc(option.label)}</option>`).join('');
    const selection = selected ? '' : ' data-selection="none"';
    return `<div class="select-row">${icon(iconName)}<div class="setting-copy"><label for="select-${key}">${esc(title)}</label><p>${esc(description)}</p>${disabled ? `<p class="disabled-reason">${esc(reason || '驱动未公布可用选项。')}</p>` : ''}</div><select class="setting-select" id="select-${key}" data-key="${key}"${selection} ${disabled ? 'disabled' : ''}>${optionHtml}</select></div>`;
  }

  function valueKnown(key) {
    const value = settingValue(key);
    return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  }

  function choiceButtons(key, title, description, options, extraClass) {
    const value = settingValue(key);
    const available = settingAvailable(key);
    const supported = optionValues(key);
    const shown = options.filter(option => supported.has(option.value));
    const selected = valueKnown(key) ? Number(value) : null;
    const missing = shown.length === 0;
    const reason = settingReason(key);
    const controls = shown.map(option => {
      const isSelected = selected === option.value;
      const disabled = !canRequest(key, option.value);
      return `<button class="choice-button ${isSelected ? 'selected' : ''}" type="button" role="radio" aria-checked="${String(isSelected)}" data-key="${key}" data-value="${option.value}" ${disabled ? 'disabled' : ''}>${option.note ? `<small>${esc(option.note)}</small>` : ''}<strong>${esc(option.label)}</strong>${isSelected ? '<span class="choice-check" aria-hidden="true">✓</span>' : ''}</button>`;
    }).join('');
    return `<div class="choice-section"><div class="choice-heading"><h3>${esc(title)}</h3><p>${esc(description)}</p></div>${missing ? `<p class="disabled-reason">${esc(reason || '驱动未公布可用选项。')}</p>` : `<div class="choice-grid ${extraClass || ''}" role="radiogroup" aria-label="${esc(title)}">${controls}</div>`}</div>`;
  }

  function sectionFrame(title, content, className) {
    return `<section class="settings-panel ${className || ''}"><div class="panel-heading"><h2>${esc(title)}</h2></div>${content}</section>`;
  }

  function renderGeneral() {
    const rows = CHECKS.general.map(checkRow).join('');
    return sectionFrame('常规设置', `<div class="setting-list">${rows}</div><div class="mutuality-note"><span>i</span><p>“关机下使用 USB 给电”和“来电自动开机”互斥。请先关闭当前启用项，再开启另一项；操作后需确认驱动读回。</p></div>`);
  }

  function renderPerformance() {
    if (typeof window.F1PerformanceMarkup === 'function') {
      const model = Object.assign({}, state.model);
      model.settings = Object.assign({}, state.model.settings || {});
      Object.keys(state.rememberedPending).forEach(key => {
        const record = model.settings[key];
        if (record && typeof record === 'object') model.settings[key] = Object.assign({}, record, { pendingRememberedValue: state.rememberedPending[key] });
      });
      model.performanceDraftFamily = state.performanceDraftFamily;
      return window.F1PerformanceMarkup(model);
    }
    return sectionFrame('性能与散热', '<p class="disabled-reason">性能控制界面不可用，当前无法操作。</p>', 'panel-wide');
  }

  function batteryStatus() {
    const raw = state.model.battery || atPath(state.model, 'system.battery') || {};
    const percentValue = numberOrNull(raw.percent);
    return {
      percent: percentValue !== null && percentValue >= 0 && percentValue <= 100 ? Math.round(percentValue) : null,
      charging: typeof raw.charging === 'boolean' ? raw.charging : null,
      source: raw.powerSource || null,
      remaining: formatDuration(raw.timeRemaining),
      full: formatDuration(raw.timeToFull),
    };
  }

  function renderBatteryStatus() {
    const battery = batteryStatus();
    return window.F1DetailMarkup.battery(battery);
  }

  function renderBatteryHealth() {
    return window.F1DetailMarkup.health(renderSelect('battery_health', '电池健康模式', '策略名称来自设备配置，不对应固定充电百分比。', OPTIONS.battery_health, 'nav-health'));
  }

  function renderTypeC() {
    const options = [canRequest('typec_port', 1), canRequest('typec_port', 2)];
    const labels = ['充电优先', '效能优先'];
    const reasons = options.map((allowed, index) => allowed ? '' : `${labels[index]}：${settingReason('typec_port') || '当前不可用。'}`).filter(Boolean);
    const reason = reasons.length ? `<p class="disabled-reason">${esc(reasons.join('；'))}</p>` : '';
    return window.F1DetailMarkup.typec(settingValue('typec_port'), options) + reason;
  }

  function renderDisplay() {
    if (typeof window.F1ColorMarkup === 'function') return window.F1ColorMarkup(state.model);
    return `<section class="settings-panel"><div class="disabled-reason">显示控制界面不可用。</div></section>`;
  }

  function renderBacklight() {
    const row = checkRow(CHECKS.lighting[0]);
    const select = renderSelect('keyboard_backlight', '背光亮度', '单色键盘背光级别。', OPTIONS.keyboard_backlight, 'nav-backlight');
    return sectionFrame('背光设置', `<div class="setting-list">${row}</div>${select}`);
  }

  function renderIdleTimer() {
    return sectionFrame('闲置计时器', renderSelect('backlight_idle', '背光空闲关闭', '无操作后关闭键盘背光。', OPTIONS.backlight_idle, 'nav-idle'));
  }

  function infoBlock(label, value, iconName) {
    return `<div class="info-block">${icon(iconName)}<div><span>${esc(label)}</span><strong>${esc(text(value))}</strong></div></div>`;
  }

  function renderSystemInfo() {
    const system = state.model.system || {};
    const driver = state.model.driver || {};
    const notice=state.model.notifications;
    const actions=notice?`<section class="notice-management" aria-label="通知助手"><div class="detail-system-copy"><strong>通知助手</strong><small role="status">${esc(notice.text)}</small></div><button type="button" class="text-command" data-action="notice_install" ${notice.canInstall?'':'disabled'}>${esc(notice.installTitle)}</button><button type="button" class="text-command" data-action="notice_remove" ${notice.canRemove?'':'disabled'}>卸载</button></section>`:'';
    return actions+window.F1DetailMarkup.system(system, driver);
  }

  const diagnosticGroups=[
    ['只读检查',[['diag_status','驱动状态'],['diag_route','按键路由']]],
    ['实体按键测试',[['diag_f5','Fn+F5 切档'],['diag_f4','Fn+F4 强冷'],['diag_pad','触控板双击']]]
  ];
  function renderDiagnostics(){
    const groups=diagnosticGroups.map(([title,items])=>`<div class="diagnostic-row"><strong>${title}</strong>${items.map(([key,label])=>`<button class="text-command" type="button" data-diagnostic="${key}">${label}</button>`).join('')}</div>`).join('');
    return `<section class="diagnostic-panel" aria-label="设备诊断">${groups}<div class="diagnostic-row"><strong role="status" id="diagnosticStatus"></strong><button class="text-command" type="button" data-diagnostic="diag_stop">停止</button><button class="text-command" type="button" data-diagnostic="diag_copy">复制报告</button></div><pre id="diagnosticReport" aria-label="诊断报告" tabindex="0"></pre></section>`;
  }
  function syncDiagnostics(){
    const d=state.model.diagnostics||{},out=$('#diagnosticReport');if(!out)return;
    $('#diagnosticStatus').textContent=d.status||'未运行';
    $$('.diagnostic-panel button').forEach(b=>{const k=b.dataset.diagnostic;b.disabled=k==='diag_copy'?!d.text:k==='diag_stop'?!d.busy:!state.model.diagnostics||!!d.busy;});
    const text=d.text||'';
    if(out.textContent!==text){
      const atEnd=out.scrollHeight-out.scrollTop-out.clientHeight<4;
      out.textContent=text;if(atEnd)out.scrollTop=out.scrollHeight;
    }
  }
  window.F1ConsoleDiagnostics=d=>{state.model.diagnostics=d;if(state.route==='diagnostics')syncDiagnostics();};

  function renderSystemMonitor() {
    const system = state.model.system || {};
    const memory = system.memory || {};
    const storage = system.storage || {};
    const battery = batteryStatus();
    const memoryPercent = numberOrNull(memory.percent);
    const memoryUsed = memory.usedBytes === null || memory.usedBytes === undefined ? null : formatBytes(memory.usedBytes);
    const storageFree = storage.freeBytes === null || storage.freeBytes === undefined ? null : formatBytes(storage.freeBytes);
    const meterValue = memoryPercent === null ? 0 : Math.max(0, Math.min(100, memoryPercent));
    const oemFans = typeof window.F1OEMMonitorMarkup === 'function' ? window.F1OEMMonitorMarkup(state.model) : '';
    return sectionFrame('系统监控', `<div class="monitor-grid">${infoBlock('处理器负载', system.load, 'cpu')}<div class="monitor-meter"><div class="meter-head"><span>内存使用</span><strong>${memoryPercent === null ? '—' : `${Math.round(memoryPercent)}%`}</strong></div><progress class="meter-track" max="100" value="${meterValue}"></progress><small>${esc(memoryUsed || '—')} / ${esc(formatBytes(memory.totalBytes))}</small></div>${infoBlock('可用存储', storageFree, 'ssd')}<div class="info-block battery-monitor">${icon('battery-full.png')}<div><span>电池</span><strong>${battery.percent === null ? '—' : `${battery.percent}%`}</strong><small>${esc(battery.charging === null ? '状态未知' : battery.charging ? `充电中 · ${battery.full}` : `剩余 ${battery.remaining}`)}</small></div></div></div>${oemFans}`);
  }

  const RENDERERS = {
    general: renderGeneral, performance: renderPerformance, battery_status: renderBatteryStatus, battery_health: renderBatteryHealth,
    typec: renderTypeC, display: renderDisplay, backlight: renderBacklight, idle_timer: renderIdleTimer,
    system_info: renderSystemInfo, system_monitor: renderSystemMonitor, diagnostics:renderDiagnostics,
  };

  function renderDetail() {
    const content = $('#detailContent');
    if(state.route==='diagnostics' && $('#diagnosticReport')){syncDiagnostics();return;}
    const oldDetails = $$('details[data-state-key]', content);
    const openDetails = new Set(oldDetails.filter(detail => detail.open).map(detail => detail.dataset.stateKey));
    const active = document.activeElement;
    const focusedKey = active && active.closest && active.closest('#detailContent') && active.matches('summary[data-focus-key]')
      ? active.dataset.focusKey : null;
    $('#detailTitle').textContent = PAGE_TITLES[state.route] || '';
    content.innerHTML = RENDERERS[state.route]();
    if(state.route==='diagnostics')syncDiagnostics();
    $$('details[data-state-key]', content).forEach(detail => { detail.open = openDetails.has(detail.dataset.stateKey); });
    const usbToggle = $('#detailContent input[data-key="usb_s5"]');
    if (usbToggle && modelSetting('usb_s5').value === null && modelSetting('usb_s5').configured === 1) {
      usbToggle.indeterminate = true;
      usbToggle.setAttribute('aria-checked', 'mixed');
    }
    $$('select[data-selection="none"]', $('#detailContent')).forEach(select => { select.selectedIndex = -1; });
    if (focusedKey) {
      const replacement = $(`summary[data-focus-key="${focusedKey}"]`, content);
      if (replacement) replacement.focus({ preventScroll: true });
    }
  }

  function render() {
    const shell = $('#appShell');
    shell.className = state.route === 'home' ? 'shell home-mode' : 'shell detail-mode';
    $('#homeView').hidden = state.route !== 'home';
    $('#detailView').hidden = state.route === 'home';
    renderNav();
    renderHome();
    if (state.route !== 'home') {
      const active = document.activeElement;
      const refreshSelect = state.refreshSelectKey !== null;
      const focusedSelectKey = refreshSelect ? state.refreshSelectKey : null;
      const retainSelectFocus = refreshSelect && active && active.matches('select') && active.dataset.key === focusedSelectKey;
      const preserveControl = state.route === 'performance' && !refreshSelect && active && active.closest && active.closest('#detailContent') && active.matches('select, button, input, textarea');
      if (!preserveControl || refreshSelect) {
        const content = $('#detailContent');
        const scrollTop = content.scrollTop;
        renderDetail();
        content.scrollTop = scrollTop;
        if (refreshSelect) {
          state.refreshSelectKey = null;
          const replacement = $(`select[data-key="${focusedSelectKey}"]`, content);
          if (replacement && retainSelectFocus) replacement.focus({ preventScroll: true });
        }
      }
    }
    const message = atPath(state.model, 'status.text');
    const kind = atPath(state.model, 'status.kind');
    showStatus(message || '等待设备连接', kind || 'info');
    const authorization = atPath(state.model, 'driver.authorization.state');
    $('#reauthorizeButton').hidden = authorization !== 'denied';
    syncPerformanceStageRadios();
    syncPerformanceApplyButtons();
  }

  function navigate(route) {
    if (route !== 'home' && !RENDERERS[route]) return;
    state.route = route;
    render();
    if (route === 'system_info' || route === 'system_monitor') requestDeviceInfo();
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if(button.dataset.diagnostic){
      const handler=bridgeHandler();if(!button.disabled&&handler)handler.postMessage({key:button.dataset.diagnostic,value:0});
      return;
    }
    if (['notice_install','notice_remove'].includes(button.dataset.action)) {
      const handler=bridgeHandler();
      if (!button.disabled && handler) handler.postMessage({key:button.dataset.action,value:0});
      return;
    }
    if (button.dataset.route) { navigate(button.dataset.route); return; }
    if (button.dataset.action === 'restore-display') {
      send('display_reset', 0);
      return;
    }
    if (button.dataset.key !== undefined && button.dataset.value !== undefined) send(button.dataset.key, Number(button.dataset.value));
  });

  document.addEventListener('change', event => {
    const control = event.target;
    if (control.matches('input[type="radio"][data-key="stage_family"]')) {
      const family = control.value;
      if (family !== 'performance' && family !== 'zen_db') return;
      state.performanceDraftFamily = family;
      state.performancePendingApply = null;
      $$('.f1-performance-stage', $('#detailContent')).forEach(label => {
        label.classList.toggle('is-selected', label.contains(control));
      });
      showStatus(family === 'performance' ? '已选性能模式，尚未应用' : '已选禅模式，尚未应用', 'info');
      return;
    }
    if (control.matches('input[type="checkbox"][data-key]')) {
      const value = control.checked ? 1 : 0;
      send(control.dataset.key, value);
      control.checked = settingValue(control.dataset.key) === 1;
      return;
    }
    if (control.matches('select[data-key]') && control.value !== '') {
      const key = control.dataset.key;
      const value = Number(control.value);
      if (Object.prototype.hasOwnProperty.call(LOCAL_PROFILE_PREFERENCES, key)) {
        const familyKey = control.dataset.familyKey;
        if (LOCAL_PROFILE_PREFERENCES[key] !== familyKey) return;
        const hadPending = Object.prototype.hasOwnProperty.call(state.rememberedPending, familyKey);
        const previousPending = state.rememberedPending[familyKey];
        state.rememberedPending[familyKey] = value;
        if (send(key, value)) {
          const content = $('#detailContent');
          const scrollTop = content.scrollTop;
          renderDetail();
          content.scrollTop = scrollTop;
          const replacement = $(`select[data-key="${key}"]`, content);
          if (replacement) replacement.focus({ preventScroll: true });
        } else {
          if (hadPending) state.rememberedPending[familyKey] = previousPending;
          else delete state.rememberedPending[familyKey];
          const remembered = modelSetting(familyKey).rememberedValue;
          const option = remembered === null || remembered === undefined ? null : control.querySelector(`option[value="${Number(remembered)}"]`);
          if (option) control.value = String(remembered);
          else control.selectedIndex = -1;
        }
        return;
      }
      state.refreshSelectKey = key;
      const sent = send(key, value);
      const current = valueKnown(key) ? control.querySelector(`option[value="${Number(settingValue(key))}"]`) : null;
      control.value = current ? String(settingValue(key)) : '';
      if (!current) control.selectedIndex = -1;
      if (!sent) state.refreshSelectKey = null;
      return;
    }
    if (control.matches('input[type="range"][data-key]')) {
      const value = Number(control.value);
      send(control.dataset.key, value);
    }
  });

  document.addEventListener('input', event => {
    const control = event.target;
    if (!control.matches('input[type="range"][data-key]')) return;
    const output = control.parentElement.querySelector('output');
    if (output) output.value = control.value;
  });

  document.addEventListener('pointerdown', event => {
    if (event.target && event.target.matches && event.target.matches('input[type="range"]')) event.target.dataset.interacting = 'true';
  });
  document.addEventListener('pointerup', event => {
    if (!event.target || !event.target.matches || !event.target.matches('input[type="range"][data-interacting="true"]')) return;
    delete event.target.dataset.interacting;
    if (state.route !== 'home') window.setTimeout(renderDetail, 0);
  });
  document.addEventListener('keydown', event => {
    if (event.target && event.target.matches && event.target.matches('input[type="range"]') && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) event.target.dataset.interacting = 'true';
  });
  document.addEventListener('keyup', event => {
    if (!event.target || !event.target.matches || !event.target.matches('input[type="range"][data-interacting="true"]')) return;
    delete event.target.dataset.interacting;
    if (state.route !== 'home') window.setTimeout(renderDetail, 0);
  });

  document.addEventListener('focusout', event => {
    if (event.target && event.target.matches && event.target.matches('#detailContent select, #detailContent input')) {
      if (event.relatedTarget && event.relatedTarget.closest && event.relatedTarget.closest('#detailContent')) return;
      window.setTimeout(() => {
        const active = document.activeElement;
        if (state.route !== 'home' && !(active && active.closest && active.closest('#detailContent') && active.matches('select, button, input, textarea'))) renderDetail();
      }, 0);
    }
  });

  window.F1ConsoleRender = model => {
    state.model = model && typeof model === 'object' ? model : {};
    confirmPerformanceApply(state.model);
    Object.keys(state.rememberedPending).forEach(key => {
      const settings = state.model.settings || {};
      const record = settings[key] && typeof settings[key] === 'object' ? settings[key] : {};
      if (record.rememberedValue === state.rememberedPending[key]) delete state.rememberedPending[key];
      else if (atPath(state.model, 'status.kind') === 'error' && /记忆值未确认|记忆档位不受支持/.test(String(atPath(state.model, 'status.text') || ''))) delete state.rememberedPending[key];
    });
    render();
  };

  render();
  const handler = bridgeHandler();
  if (handler && typeof handler.postMessage === 'function') handler.postMessage({ key: 'ready', value: null });
})();
