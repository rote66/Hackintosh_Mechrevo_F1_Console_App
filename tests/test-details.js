'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../app/F1Console.app/Contents/Resources/console/details.js'), 'utf8');
const detailsCss = fs.readFileSync(path.join(__dirname, '../app/F1Console.app/Contents/Resources/console/details.css'), 'utf8');
const homeHtml = fs.readFileSync(path.join(__dirname, '../app/F1Console.app/Contents/Resources/console/index.html'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '../app/F1Console.app/Contents/Resources/console/app.js'), 'utf8');
const styleCss = fs.readFileSync(path.join(__dirname, '../app/F1Console.app/Contents/Resources/console/style.css'), 'utf8');
const context = { window: {} };
vm.runInNewContext(source, context, { filename: 'details.js' });
const markup = context.window.F1DetailMarkup;

assert.equal(typeof markup.battery, 'function');
const battery = markup.battery({ percent: 63, charging: true, source: '<adapter>', remaining: '1 小时', full: '2 小时' });
assert.match(battery, /aria-valuenow="63"/);
assert.match(battery, /&lt;adapter&gt;/);
assert.match(battery, /<svg class="detail-battery-art"/);
assert.match(battery, /class="detail-battery-fill" x="6" y="11" width="67"/);
assert.doesNotMatch(battery, /battery-empty\.png|battery-full\.png|clip-path/);
const acBattery = markup.battery({ percent: 100, charging: false, source: 'AC Power', remaining: '0:00' });
assert.match(acBattery, /<dt>剩余时间<\/dt><dd>不适用<\/dd>/);
assert.doesNotMatch(acBattery, /0:00/);
const unknownBattery = markup.battery({ percent: 120 });
assert.match(unknownBattery, /class="detail-battery-fill" x="6" y="11" width="0"/);
assert.doesNotMatch(unknownBattery, /aria-valuenow=/);
assert.doesNotMatch(detailsCss, /clip-path/);
assert.match(detailsCss, /\.detail-battery-fill\s*\{[^}]*fill:\s*var\(--cyan\)/);

const health = markup.health('<select aria-label="battery mode"></select>');
assert.match(health, /<select aria-label="battery mode"><\/select>/);
assert.match(health, /适合很长时间使用电池工作的环境/);
assert.match(health, /强烈建议使用此模式，延长电池的寿命/);
assert.equal((health.match(/class="detail-health-mode"/g) || []).length, 3);
assert.equal((health.match(/assets\/health-[0-2]\.png/g) || []).length, 3);
assert.match(detailsCss, /\.detail-health h2[^}]*color:\s*var\(--ink\)/s);
assert.match(detailsCss, /\.detail-health-mode img,\s*\.detail-health-selector \.asset-icon\s*\{[^}]*filter:/s);
assert.match(detailsCss, /\.detail-health-note\s*\{\s*color:\s*var\(--muted\);\s*\}/);

assert.doesNotMatch(homeHtml, /searchInput|searchbox|emptySearch|搜索设置/);
assert.doesNotMatch(appSource, /state\.search|searchInput|emptySearch|keywords:|data-search=/);
assert.doesNotMatch(styleCss, /searchbox|empty-search/);

const typec = markup.typec(2, [true, false], [null, { reason: '设备未确认此能力' }]);
assert.match(typec, /data-value="1"/);
assert.match(typec, /data-value="2" disabled/);
assert.match(typec, /aria-pressed="true"/);
assert.match(typec, /设备未确认此能力/);
assert.match(typec, /由连接Type-C适配器供电。/);
assert.match(typec, /为了获得更好的性能，Type-C和电池将同时供电。/);

const system = markup.system({}, {});
assert.match(system, /CPU信息/);
assert.match(system, /内存信息/);
assert.match(system, /储存装置信息/);
assert.equal((system.match(/>—<\/strong>/g) || []).length, 3);
const identified = markup.system({ os: '<OS>', model: 'Model A' }, { state: 'Ready' });
assert.match(identified, /&lt;OS&gt;/);
assert.match(identified, /Model A/);
assert.match(identified, /Ready/);

process.stdout.write('PASS: detail markup escapes values, reflects readback, and preserves unknown metrics\n');
