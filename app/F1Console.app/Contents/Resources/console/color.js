(() => {
  'use strict';

  const EFFECTS = [
    { value: 0, label: '自定义' }, { value: 1, label: '标准' }, { value: 2, label: '多彩模式' },
    { value: 3, label: '视频模式' }, { value: 4, label: '上网模式' }, { value: 5, label: '护眼模式' },
    { value: 6, label: '电影模式' }, { value: 7, label: '照片模式' },
  ];
  const SLIDERS = [
    { key: 'brightness', label: '亮度', supported: true },
    { key: 'temperature', label: '色温', supported: true },
    { key: 'gamma', label: '伽马', supported: true },
    { key: 'red', label: '红色', supported: true },
    { key: 'blue', label: '蓝色', supported: true },
    { key: 'green', label: '绿色', supported: true },
  ];

  const esc = value => String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

  function sliderMarkup(slider, values, available, enabled) {
    const stored = values[slider.key];
    const value = Number.isFinite(Number(stored)) ? Number(stored) : 0;
    const supported = slider.supported && available;
    const disabled = !enabled || !supported;
    const key = `display_${slider.key}`;
    const reason = slider.reason || (!available ? '无法确认内置显示器或色彩曲线 API。' : '');
    return `<label class="color-slider ${disabled ? 'is-disabled' : ''}" for="${key}"><span class="color-slider-label">${slider.label}</span><input id="${key}" type="range" min="-50" max="50" step="1" value="${value}" data-key="${key}" aria-label="${slider.label}" ${disabled ? 'disabled' : ''}><output for="${key}">${value}</output>${reason ? `<small>${esc(reason)}</small>` : ''}</label>`;
  }

  window.F1ColorMarkup = model => {
    const display = model && model.settings && model.settings.display || {};
    const values = display.values || {};
    const enabled = display.enabled === true;
    const available = display.available === true;
    const masterDisabled = !available && !enabled;
    const reason = display.reason || '无法确认内置显示器或色彩曲线 API。';
    const master = `<div class="color-master setting-row"><label class="check-control" aria-label="色彩增强"><input type="checkbox" aria-label="色彩增强" data-key="display_enhance" ${enabled ? 'checked' : ''} ${masterDisabled ? 'disabled' : ''}><i aria-hidden="true"></i></label><img class="asset-icon" src="assets/nav-display.png" alt=""><div class="setting-copy"><h3>色彩增强</h3><p>调整内置显示器的亮度、色温和色彩通道。</p>${masterDisabled ? `<p class="disabled-reason">${esc(reason)}</p>` : ''}</div></div>`;
    const preview = '<figure class="color-preview"><img id="displayPreviewImage" src="assets/preview.png" alt="色彩增强预览"></figure>';
    if (!enabled) return `<div class="color-panel">${preview}<div class="setting-list">${master}</div></div>`;

    const mode = Number.isInteger(Number(display.mode)) ? Number(display.mode) : 1;
    const options = EFFECTS.map(effect => `<option value="${effect.value}" ${mode === effect.value ? 'selected' : ''}>${effect.label}</option>`).join('');
    const settings = `<div class="color-toolbar"><label class="color-effect" for="display_effect"><span>显示效果</span><select id="display_effect" data-key="display_effect" ${available ? '' : 'disabled'}>${options}</select></label><button class="text-command restore-button" type="button" data-action="restore-display" ${available ? '' : 'disabled'}>↺ 恢复默认</button></div><div class="color-sliders">${SLIDERS.map(slider => sliderMarkup(slider, values, available, enabled)).join('')}</div>${!available ? `<p class="disabled-reason color-reason">${esc(reason)}</p>` : '<p class="color-scope">这些调整仅作用于内置主显示器。</p>'}`;
    const controls = enabled ? `<div class="color-controls">${settings}</div>` : '';
    return `<div class="color-panel">${preview}<div class="setting-list">${master}</div>${controls}</div>`;
  };
})();
