// Read-only browser smoke. Set PLAYWRIGHT_MODULE and CHROME_PATH when using a bundled runtime.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
const index = pathToFileURL(resolve(__dirname, '../app/F1Console.app/Contents/Resources/console/index.html')).href;
const output = process.env.F1_PREVIEW_DIR;
const version = '1.3.22';
const oemProfileFixture = `a01e28${'00'.repeat(48)}`;
const fixture = {
  notifications: {text:'已安装，版本匹配',installTitle:'重新安装',canInstall:true,canRemove:true},
  diagnostics:{status:'未运行',text:'',busy:false},
  settings: {
    osd_suppress: {value:false,available:true},
    usb_s5: {value:null,available:false,reason:'USB S5 状态没有有效 EC 读回；未发送写入'},
    touchpad_hotkey: {value:1,available:true,supportedValues:null},
    performance:{value:0,rememberedValue:2,available:true,supportedValues:[0,1,2]},
    zen_db:{value:null,rememberedValue:40,available:true,supportedValues:[20,30,40]},
    boost:{value:0,available:true,supportedValues:null},
    ac_auto_power: {value:0,available:false,reason:'USB S5 的 EC 状态未确认'},
    typec_port:{value:1,available:true,supportedValues:[1,2]},
    battery_health:{value:2,available:true,supportedValues:[0,1,2]},
    keyboard_power:{value:1,available:true}, keyboard_backlight:{value:0,available:true,supportedValues:[0,1,2]},
    display: {enabled:false,mode:1,available:true,values:{brightness:0,temperature:0,gamma:0,red:0,green:0,blue:0}, supported:{brightness:true,temperature:true,gamma:true,red:true,green:true,blue:true},supportedValues:[0,1,2,3,4,5,6,7]}
  },
  status: {kind:'error',text:'测试：'.concat('LongReadbackError'.repeat(20))},
  system: {battery:{percent:63,charging:false,powerSource:'Battery Power',timeRemaining:15600,timeToFull:0},storage:{model:'Sample NVMe',freeBytes:33*1024**3}}, driver: {abi:true,version:1,state:'armed',availability:'connected',profileEntry:'armed-empty80',firmwareFamily:'game',firmwarePowerMode:1,profileFamily:'game',profileFamilySource:'scan',fanProtectionRecovery:'verified',usbS5PrepareReady:0,usbS5PrepareReason:'telemetry-unavailable',usbS5Support:null,usbS5ReadbackKnown:false,telemetryStatus:'partial',authorization:{state:'denied',available:false},oemFan:{sampleStatus:'sampled',profileRaw:oemProfileFixture,snapshotRaw:`${oemProfileFixture}011000000004b00000`,selector:0xa0,selectorRaw:0xa0,pl1:30,pl2:40,controlGate:1,protectionControl:0x10,tableControl:0,tableEnabled:0,curveMatch:'no-match',fanAlert:0,cpuFanDuty:0,gpuFanDuty:0,cpuFanRpm:1200,gpuFanRpm:0}}
};

// Exercise each palette against both extremes of the desktop behind WKWebView.
async function checkTextContrast(locator) {
  const ratios=await locator.evaluate(el=>{
    const rgb=text=>(text.match(/[\d.]+/g)||[]).map(Number);
    const over=(fg,bg)=>bg.map((c,i)=>c+(fg[i]-c)*(fg[3]??1));
    const lum=rgb=>rgb.map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4)
      .reduce((s,c,i)=>s+c*[.2126,.7152,.0722][i],0);
    const layers=[];
    for(let node=el; node; node=node.parentElement) layers.unshift(rgb(getComputedStyle(node).backgroundColor));
    return [[255,255,255],[0,0,0]].map(desktop=>{
      const base=layers.reduce((bg,fg)=>over(fg,bg),desktop);
      const a=lum(base), b=lum(over(rgb(getComputedStyle(el).color),base));
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    });
  });
  assert.ok(ratios.every(r=>r>=4.5),`low text contrast: ${await locator.innerText()} [${ratios}]`);
}

async function checkIconPixels(icon) {
  const clip=await icon.boundingBox();
  assert.ok(clip && clip.width>=16 && clip.height>=16);
  const page=icon.page();
  await icon.scrollIntoViewIfNeeded();
  const box=await icon.boundingBox();
  const visible=await page.screenshot({clip:box});
  await icon.evaluate(el=>{el.style.visibility='hidden';});
  const empty=await page.screenshot({clip:box});
  await icon.evaluate(el=>{el.style.removeProperty('visibility');});
  const contrasting=await page.evaluate(async images=>{
    const [on,off]=await Promise.all(images.map(async png=>{
      const image=new Image(); image.src='data:image/png;base64,'+png; await image.decode();
      const c=document.createElement('canvas'); c.width=image.width; c.height=image.height;
      const ctx=c.getContext('2d'); ctx.drawImage(image,0,0); return ctx.getImageData(0,0,c.width,c.height).data;
    }));
    const l=(data,i)=>[.2126,.7152,.0722].reduce((sum,w,n)=>{
      const c=data[i+n]/255; return sum+w*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
    },0);
    let count=0;
    for(let i=0;i<on.length;i+=4){const a=l(on,i),b=l(off,i);if((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=3)count++;}
    return count;
  },[visible.toString('base64'),empty.toString('base64')]);
  assert.ok(contrasting>=16,`icon indistinguishable from its background (${contrasting} pixels)`);
}

async function checkBatteryPixels(gauge) {
  await gauge.scrollIntoViewIfNeeded();
  const box=await gauge.boundingBox();
  assert.ok(box && box.width>=100 && box.height>=40);
  const page=gauge.page();
  const visible=await page.screenshot({clip:box});
  const fill=gauge.locator('.detail-battery-fill');
  await fill.evaluate(el=>{el.style.visibility='hidden';});
  const empty=await page.screenshot({clip:box});
  await fill.evaluate(el=>{el.style.removeProperty('visibility');});
  const changed=await page.evaluate(async images=>{
    const decoded=await Promise.all(images.map(async png=>{
      const image=new Image(); image.src='data:image/png;base64,'+png; await image.decode();
      const canvas=document.createElement('canvas'); canvas.width=image.width; canvas.height=image.height;
      const ctx=canvas.getContext('2d'); ctx.drawImage(image,0,0); return ctx.getImageData(0,0,canvas.width,canvas.height).data;
    }));
    let count=0;
    for(let i=0;i<decoded[0].length;i+=4) {
      if(Math.max(Math.abs(decoded[0][i]-decoded[1][i]),Math.abs(decoded[0][i+1]-decoded[1][i+1]),Math.abs(decoded[0][i+2]-decoded[1][i+2]))>=40) count++;
    }
    return count;
  },[visible.toString('base64'),empty.toString('base64')]);
  assert.ok(changed>=500,`battery fill is not visibly rendered (${changed} differing pixels)`);
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH, headless:true});
  try {
    const problems = [];
    for (const [width,height,colorScheme] of [[1180,780,'dark'],[1180,780,'light'],[900,640,'dark'],[390,844,'light']]) {
      const page = await browser.newPage({viewport:{width,height},colorScheme});
      page.on('pageerror', e => problems.push(e.message));
      page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
      await page.addInitScript(() => {
        window.f1TestSent = [];
        window.webkit = {messageHandlers:{f1:{postMessage:m => window.f1TestSent.push(m)}}};
      });
      for (let i = 0; i < 6; i++) {
        await page.goto(index);
        await page.evaluate(model => window.F1ConsoleRender(model), fixture);
        const home = page.locator('#categoryGrid button');
        assert.equal(await home.count(),6);
        assert.equal(await page.locator('#homeView input, #searchInput').count(),0);
        if (i===0 && width===1180) {
          const entries = await home.allTextContents();
          ['快速切换','模式选择','电池状态','显示功能','背光设置','系统信息'].forEach((s,n) => assert.ok(entries[n].includes(s),`home subtitle ${s}`));
          for(const selector of ['#homeTitle','.entry-label','.entry-subtitle']) await checkTextContrast(page.locator(selector).first());
          if (output) {
            await page.evaluate(model=>window.F1ConsoleRender({...model,status:{kind:'info',text:'就绪'}}),fixture);
            await page.screenshot({path:resolve(output,`F1Console-${version}-${colorScheme}-home.png`)});
            await page.evaluate(model=>window.F1ConsoleRender(model),fixture);
          }
        }
        await home.nth(i).click();
        await page.locator('#detailView').waitFor({state:'visible'});
        await page.evaluate(() => Promise.all([...document.images].map(im => im.decode().catch(() => {}))));
        const bad = await page.evaluate(() => ({
          overflow:document.documentElement.scrollWidth>innerWidth,
          art:[...document.images].filter(im => im.getBoundingClientRect().width && (!im.complete || !im.naturalWidth)).map(im => im.src),
          writes:window.f1TestSent.filter(m => !['ready','refresh','device_info'].includes(m.key)),
        }));
        assert.deepEqual(bad,{overflow:false,art:[],writes:[]},`invalid UI at ${width}, category ${i}`);
        assert.equal(await page.getByRole('option',{name:/选择(设置|档位)/}).count(),0);
        if (i===0) {
          const osd = page.locator('input[data-key="osd_suppress"]');
          assert.equal(await osd.isEnabled(),true);
          assert.equal(await page.locator('input[data-key="usb_s5"]').isEnabled(),false);
          assert.equal(await page.locator('input[data-key="touchpad_hotkey"]').isEnabled(),true);
          const status = page.locator('#statusMessage');
          assert.equal(await status.textContent(),fixture.status.text);
          assert.ok(await status.evaluate(el => el.scrollWidth<=el.clientWidth+1),'error text overflows');
          assert.ok(await status.evaluate(el => el.scrollHeight>parseFloat(getComputedStyle(el).lineHeight)*1.5),'long error did not wrap');
          await osd.locator('xpath=ancestor::label[1]').click();
          assert.deepEqual(await page.evaluate(() => window.f1TestSent.filter(m => m.key === 'osd_suppress')), [{key:'osd_suppress',value:1}]);

          const noImplicitWrites = async label => {
            const writes=await page.evaluate(() => window.f1TestSent.filter(m => !['ready','refresh','device_info'].includes(m.key)));
            assert.deepEqual(writes,[],`${label} must not write hardware`);
          };
          const prepareButton=page.locator('button.usb-prepare-button[data-key="confirm_usb_s5_prepare"][data-value="0"]');
          const usbToggle=page.locator('input[data-key="usb_s5"]');
          const renderUsbFixture=async model=>{
            await page.evaluate(()=>document.activeElement.blur());
            await page.evaluate(model=>window.F1ConsoleRender(model),model);
          };
          await page.evaluate(() => { window.f1TestSent=[]; });
          assert.equal(await prepareButton.count(),0,'ordinary nonready state hides USB initialization');
          assert.match(await page.locator('.usb-prepare-status').innerText(),/不稳定|未知/);
          await noImplicitWrites('rendering an ordinary nonready state');

          const unknownPrepare=structuredClone(fixture);
          unknownPrepare.settings.usb_s5.configured=null;
          unknownPrepare.settings.ac_auto_power={value:null,available:false,reason:'AC recovery 状态未知'};
          unknownPrepare.driver.usbS5PrepareReady=1;
          unknownPrepare.driver.usbS5PrepareReason='ready';
          unknownPrepare.driver.usbS5Support=false;
          unknownPrepare.driver.usbS5ReadbackKnown=false;
          unknownPrepare.driver.telemetryStatus='unavailable';
          unknownPrepare.driver.authorization={state:'authorized',available:true};
          await renderUsbFixture(unknownPrepare);
          assert.equal(await prepareButton.count(),0,'stale ready bit cannot override unknown USB and AC evidence');
          assert.equal(await usbToggle.isEnabled(),false,'unknown USB S5 readback remains read-only');
          assert.match(await page.locator('.usb-config-evidence').innerText(),/未知/);
          assert.match(await page.locator('.usb-config-evidence').innerText(),/partial|不可用/);
          assert.match(await page.locator('.usb-prepare-status').innerText(),/未知/);
          await noImplicitWrites('rendering unknown preparation evidence');

          const conflictPrepare=structuredClone(unknownPrepare);
          conflictPrepare.settings.usb_s5.configured=1;
          conflictPrepare.settings.ac_auto_power={value:1,available:true,supportedValues:[0,1]};
          conflictPrepare.driver.usbS5PrepareReason='ac-enabled';
          await renderUsbFixture(conflictPrepare);
          assert.equal(await prepareButton.count(),0,'configured USB and enabled AC recovery block preparation');
          assert.equal(await usbToggle.isEnabled(),false);
          assert.match(await page.locator('.usb-config-evidence').innerText(),/1（开）/,'USB configuration evidence reflects the conflicting readback');
          assert.match(await page.locator('.usb-prepare-status').innerText(),/EC 配置位已开启/);
          await noImplicitWrites('rendering conflicting USB and AC evidence');

          const configuredOnUnknown=structuredClone(fixture);
          configuredOnUnknown.settings.usb_s5.configured=1;
          configuredOnUnknown.settings.ac_auto_power={value:0,available:true,supportedValues:[0,1]};
          configuredOnUnknown.driver.hardwareCapabilities='ec:14';
          configuredOnUnknown.driver.usbS5Support=false;
          configuredOnUnknown.driver.usbS5ReadbackKnown=false;
          configuredOnUnknown.driver.authorization={state:'denied',available:false};
          delete configuredOnUnknown.driver.usbS5PrepareOnReady;
          delete configuredOnUnknown.driver.usbS5PrepareOnReason;
          await renderUsbFixture(configuredOnUnknown);
          assert.equal(await usbToggle.evaluate(input=>input.indeterminate),true,'configured-on and unavailable state renders mixed, not off');
          assert.equal(await usbToggle.getAttribute('aria-checked'),'mixed');
          assert.equal(await page.locator('button[data-key="confirm_usb_s5_prepare_on"]').count(),0);
          assert.match(await page.locator('.usb-config-evidence').innerText(),/1（开）/);
          assert.match(await page.locator('.usb-prepare-status').innerText(),/F1Profile 0\.9\.27.*RVER=27\/WRDY/);
          assert.match(await page.locator('.usb-prepare-status').innerText(),/管理员授权会话不可用/);
          await noImplicitWrites('rendering configured-on state without the required driver marker');

          const configuredOnAc=structuredClone(configuredOnUnknown);
          configuredOnAc.settings.ac_auto_power={value:1,available:true,supportedValues:[0,1]};
          configuredOnAc.driver.authorization={state:'authorized',available:true};
          configuredOnAc.driver.usbS5PrepareOnReady=0;
          configuredOnAc.driver.usbS5PrepareOnReason='ac-enabled';
          await renderUsbFixture(configuredOnAc);
          assert.match(await page.locator('.usb-prepare-status').innerText(),/来电自动开机已开启/);
          await noImplicitWrites('rendering configured-on state with AC auto-power enabled');

          const prepareReady=structuredClone(fixture);
          prepareReady.settings.usb_s5.configured=0;
          prepareReady.settings.ac_auto_power={value:0,available:true,supportedValues:[0,1]};
          prepareReady.driver.usbS5PrepareReady=1;
          prepareReady.driver.usbS5PrepareReason='ready';
          prepareReady.driver.usbS5Support=false;
          prepareReady.driver.usbS5ReadbackKnown=false;
          prepareReady.driver.telemetryStatus='stable';
          prepareReady.driver.authorization={state:'authorized',available:true};

          const acConflict=structuredClone(prepareReady);
          acConflict.settings.ac_auto_power={value:1,available:true,supportedValues:[0,1]};
          acConflict.driver.usbS5PrepareReason='ac-enabled';
          await renderUsbFixture(acConflict);
          assert.equal(await prepareButton.count(),0,'enabled AC recovery blocks USB initialization');
          assert.match(await page.locator('.usb-prepare-status').innerText(),/关闭来电自动开机/);
          await noImplicitWrites('rendering enabled AC recovery');

          await renderUsbFixture(prepareReady);
          assert.equal(await prepareButton.count(),1,'explicit preparation is shown only for complete ready evidence');
          assert.equal(await prepareButton.isEnabled(),true);
          assert.equal(await page.locator('button.usb-prepare-button[data-key="confirm_usb_s5_prepare_on"]').count(),0,
            'configured-off evidence exposes only the off-preserving initialization path');
          assert.equal(await usbToggle.isEnabled(),false,'initialization does not enable the normal USB S5 toggle');
          assert.match(await page.locator('.usb-config-evidence').innerText(),/0（关）/);
          await noImplicitWrites('rendering ready preparation evidence');
          await page.evaluate(() => {
            const stale=document.createElement('button');
            stale.type='button'; stale.dataset.key='confirm_usb_s5_prepare_on'; stale.dataset.value='0';
            document.querySelector('#detailContent').appendChild(stale);
            stale.click(); stale.remove();
          });
          assert.deepEqual(await page.evaluate(() => window.f1TestSent.filter(m => !['ready','refresh','device_info'].includes(m.key))),[],
            'configured-off evidence rejects an injected configured-on request');
          await prepareButton.click();
          assert.deepEqual(await page.evaluate(() => window.f1TestSent.filter(m => !['ready','refresh','device_info'].includes(m.key))),[
            {key:'confirm_usb_s5_prepare',value:0},
          ],'configured-off browser request delegates only to native confirmation');
          assert.equal(await page.evaluate(() => window.f1TestSent.some(m => ['usb_s5','usb_s5_prepare','usb_s5_prepare_on'].includes(m.key))),false);
          await page.evaluate(() => { window.f1TestSent=[]; });

          const prepareOnReady=structuredClone(prepareReady);
          prepareOnReady.settings.usb_s5.configured=1;
          prepareOnReady.driver.usbS5PrepareOnReady=1;
          prepareOnReady.driver.usbS5PrepareOnReason='ready';
          await renderUsbFixture(prepareOnReady);
          const prepareOnButton=page.locator('button.usb-prepare-button[data-key="confirm_usb_s5_prepare_on"][data-value="0"]');
          assert.equal(await prepareOnButton.count(),1,'configured-on path appears only with explicit new readiness evidence');
          assert.equal(await prepareButton.count(),0,'configured-on evidence does not offer the configured-off initialization path');
          assert.match(await page.locator('.usb-prepare-status').innerText(),/保留 EC 配置位.*可能因此在 S5 向 USB 供电.*实际供电状态无法确认/);
          await noImplicitWrites('rendering ready configured-on evidence');
          await page.evaluate(() => {
            const stale=document.createElement('button');
            stale.type='button'; stale.dataset.key='confirm_usb_s5_prepare'; stale.dataset.value='0';
            document.querySelector('#detailContent').appendChild(stale);
            stale.click(); stale.remove();
          });
          assert.deepEqual(await page.evaluate(() => window.f1TestSent.filter(m => !['ready','refresh','device_info'].includes(m.key))),[],
            'configured-on evidence rejects an injected configured-off request');
          await page.evaluate(() => { window.f1TestSent=[]; });
          await prepareOnButton.click();
          assert.deepEqual(await page.evaluate(() => window.f1TestSent),[
            {key:'confirm_usb_s5_prepare_on',value:0},
          ],'configured-on browser request delegates only to native confirmation');
          assert.equal(await page.evaluate(() => window.f1TestSent.some(m => ['usb_s5','usb_s5_prepare','usb_s5_prepare_on'].includes(m.key))),false);

          await page.reload();
          await page.locator('#categoryGrid button').nth(0).click();
          await page.locator('#detailView').waitFor({state:'visible'});
          await renderUsbFixture(unknownPrepare);
          assert.equal(await prepareButton.count(),0,'reload cannot turn previously unknown readback into preparation readiness');
          assert.equal(await usbToggle.isEnabled(),false);
          assert.match(await page.locator('.usb-config-evidence').innerText(),/未知/,'reload preserves unknown EC configuration as unknown');
          await noImplicitWrites('reloading with unknown USB evidence');
        }
        if (i===2) {
          assert.match(await page.locator('#detailContent').innerText(),/63\s*%/);
          assert.equal(await page.locator('.detail-battery-readings > div').nth(1).locator('dd').innerText(),'4 小时 20 分钟');
          assert.ok(await page.locator('.detail-battery-readings > div').nth(1).locator('dd').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'battery time overflows');
          if(width===1180) {
            await checkTextContrast(page.locator('.detail-battery-power strong'));
            await checkTextContrast(page.locator('.detail-battery-readings dd').first());
            await checkBatteryPixels(page.locator('.detail-battery-gauge'));
            if(output) {
              await page.evaluate(model=>window.F1ConsoleRender({...model,status:{kind:'info',text:'就绪'}}),fixture);
              await page.screenshot({path:resolve(output,`F1Console-${version}-${colorScheme}-battery-status.png`)});
            }
          }
          const acFixture=structuredClone(fixture);
          acFixture.system.battery={percent:100,charging:false,powerSource:'AC Power',timeRemaining:'0:00'};
          await page.evaluate(model=>window.F1ConsoleRender(model),acFixture);
          assert.equal(await page.locator('.detail-battery-power strong').innerText(),'未充电');
          assert.equal(await page.locator('.detail-battery-power span').innerText(),'AC Power');
          assert.equal(await page.locator('.detail-battery-readings > div').first().locator('dd').innerText(),'100%');
          assert.equal(await page.locator('.detail-battery-readings > div').nth(1).locator('dd').innerText(),'不适用','AC power has no discharge-time estimate');
          assert.doesNotMatch(await page.locator('.detail-battery').innerText(),/0:00/,'AC power does not show an empty discharge-time value');
          assert.ok(await page.locator('.detail-battery-power img').evaluate(el=>el.complete && el.naturalWidth>0),'plug artwork is available');
          if(width===1180) {
            await checkBatteryPixels(page.locator('.detail-battery-gauge'));
            await checkIconPixels(page.locator('.detail-battery-power img'));
            if(output) {
              await page.evaluate(model=>window.F1ConsoleRender({...model,status:{kind:'info',text:'就绪'}}),acFixture);
              await page.screenshot({path:resolve(output,`F1Console-${version}-${colorScheme}-battery-ac-100.png`)});
            }
          }
          await page.evaluate(model=>window.F1ConsoleRender(model),fixture);
          await page.locator('#primaryNav [data-route="battery_health"]').click();
          assert.equal(await page.locator('select[data-key="battery_health"]').inputValue(),'2');
          if(width===1180) {
            await page.evaluate(model=>window.F1ConsoleRender({...model,status:{kind:'info',text:'就绪'}}),fixture);
            const icons=page.locator('.detail-health-mode > :first-child');
            assert.equal(await icons.count(),3);
            for(const icon of await icons.all()) await checkIconPixels(icon);
            await checkTextContrast(page.locator('#detailHealthTitle'));
            if(output) await page.screenshot({path:resolve(output,`F1Console-${version}-${colorScheme}-battery-health.png`)});
          }
          await page.locator('#primaryNav [data-route="typec"]').click();
          await page.locator('button[data-key="typec_port"][data-value="2"]').click();
          assert.deepEqual(await page.evaluate(() => window.f1TestSent.filter(m => m.key==='typec_port')),[{key:'typec_port',value:2}]);
        }
        if (i===1) {
          await page.locator('#primaryNav [data-route="performance"]').click();
          const perf=page.locator('select[data-key="remember_performance"]');
          const zen=page.locator('select[data-key="remember_zen_db"]');
          const coldCapture=structuredClone(fixture);
          coldCapture.status={kind:'info',text:'就绪'};
          coldCapture.driver.state='unrecognized-image-or-controls';
          coldCapture.driver.profileEntry='unknown';
          coldCapture.driver.coldStartReady=true;
          coldCapture.driver.firmwarePowerMode=1;
          coldCapture.driver.firmwarePowerModeReadStatus='known-1';
          coldCapture.driver.presetStatus='idle';
          coldCapture.driver.presetRequest=7;
          coldCapture.driver.capabilities='preset:0,1,2,3,4,5;boost:0,1';
          coldCapture.driver.authorization={state:'authorized',available:true};
          coldCapture.driver.oemFan={sampleStatus:'sampled',profileRaw:oemProfileFixture,snapshotRaw:`${oemProfileFixture}011000000004b00000`,curveMatch:'no-match',selector:0xa0,selectorRaw:0xa0,pl1:30,pl2:40,controlGate:1,protectionControl:0x10,tableControl:0,tableEnabled:0,fanAlert:0,cpuFanDuty:0,gpuFanDuty:0,cpuFanRpm:1200,gpuFanRpm:0};
          coldCapture.settings.performance={value:null,rememberedValue:2,available:true,requestable:true,supportedValues:[0,1,2]};
          coldCapture.settings.zen_db={value:null,rememberedValue:40,available:true,requestable:true,supportedValues:[20,30,40]};
          coldCapture.settings.boost={value:null,available:true,requestable:true,supportedValues:[0,1]};
          await page.evaluate(model=>window.F1ConsoleRender(model),coldCapture);
          assert.equal(await page.locator('.f1-performance-entry').innerText(),'冷启动已确认');
          assert.equal(await page.locator('.f1-performance-firmware-saved').innerText(),'BIOS 模式：性能模式');
          assert.deepEqual(await page.locator('.f1-performance-current').evaluateAll(elements=>elements.map(element=>element.innerText)),[
            '当前档位：未知','当前档位：未知',
          ],'the verified cold capture has no typed family readback');
          assert.equal(await page.locator('.f1-performance-choice').count(),2);
          assert.equal(await perf.isEnabled(),true);
          assert.equal(await zen.isEnabled(),true);
          assert.equal(await page.locator('input[data-key="stage_family"][value="performance"]').isChecked(),true,
            'PowerMode 1 checks Game at entry even with an unrecognized driver family');
          assert.equal(await page.locator('input[data-key="stage_family"][value="zen_db"]').isChecked(),false);
          for(const [selector,values] of [[perf,['0','1','2']],[zen,['20','30','40']]]) {
            assert.deepEqual(await selector.locator('option').evaluateAll(options=>options.map(option=>option.value)),values,
              'all six per-family saved targets remain independently selectable');
          }
          assert.equal(await page.locator('button[data-key="apply_performance"]').isEnabled(),true);
          assert.equal(await page.locator('button[data-key="apply_zen_db"]').isEnabled(),true,
            'both family Apply actions remain enabled regardless of current PowerMode');
          const boostOn=page.locator('button[data-key="boost"][data-value="1"]');
          const boostOff=page.locator('button[data-key="boost"][data-value="0"]');
          assert.equal(await boostOn.isEnabled(),true,'cold token enables guarded explicit Boost on without prior readback');
          assert.equal(await boostOff.isEnabled(),true,'cold token enables guarded explicit Boost off without prior readback');
          assert.match(await page.locator('.f1-performance-boost-state').innerText(),/状态未知/);
          const oemReadings=page.locator('details[data-state-key="oem-readback-details"]');
          assert.equal(await oemReadings.evaluate(element=>element.open),false,
            'raw OEM readings start collapsed');
          const oemReadingsToggle=oemReadings.locator(':scope > summary');
          assert.equal(await oemReadingsToggle.innerText(),'查看 OEM 读数');
          assert.equal(await oemReadingsToggle.evaluate(element=>element.tabIndex),0,
            'OEM reading disclosure is named and keyboard focusable');
          await oemReadingsToggle.press('Enter');
          assert.equal(await oemReadings.evaluate(element=>element.open),true);
          const diagnostics=page.locator('details[data-state-key="oem-readback-notes"]');
          assert.equal(await diagnostics.evaluate(element=>element.open),false,
            'diagnostic values start collapsed');
          const diagnosticsToggle=diagnostics.locator(':scope > summary');
          assert.equal(await diagnostics.innerText(),'诊断值',
            'raw firmware codes are hidden while diagnostic values are collapsed');
          assert.equal(await diagnosticsToggle.evaluate(element=>element.tabIndex),0,
            'diagnostic disclosure is named and keyboard focusable');
          await diagnosticsToggle.press('Enter');
          assert.equal(await diagnostics.evaluate(element=>element.open),true);
          assert.match(await diagnostics.innerText(),/BIOS 模式读数：1 · known-1/);
          await diagnosticsToggle.press('Space');
          assert.equal(await diagnostics.evaluate(element=>element.open),false);
          const oemCurve=page.locator('details[data-state-key="oem-cpu-curve"]');
          await oemCurve.scrollIntoViewIfNeeded();
          await oemCurve.locator(':scope > summary').click();
          assert.equal(await oemCurve.evaluate(element=>element.open),true);
          assert.equal(await page.evaluate(()=>document.activeElement.dataset.focusKey),'oem-cpu-curve');
          const nextSample=structuredClone(coldCapture);
          nextSample.driver.oemFan.cpuFanRpm=1432;
          const nextCurve=[0xa0,0x1e,0x28,...Array(48).fill(0)];
          nextCurve[3+47]=150;
          nextSample.driver.oemFan.profileRaw=nextCurve.map(value=>value.toString(16).padStart(2,'0')).join('');
          nextSample.driver.oemFan.snapshotRaw=`${nextSample.driver.oemFan.profileRaw}011000000005980000`;
          await page.evaluate(model=>window.F1ConsoleRender(model),nextSample);
          assert.equal(await page.locator('details[data-state-key="oem-cpu-curve"]').evaluate(element=>element.open),true,
            'live OEM sample refresh preserves the opened CPU curve disclosure');
          assert.equal(await page.evaluate(()=>document.activeElement.dataset.focusKey),'oem-cpu-curve',
            'live OEM sample refresh preserves focused disclosure summary');
          assert.match(await page.locator('.f1-oem-values').innerText(),/0% \/ 1432/,
            'refresh still replaces the displayed live RPM value');
          assert.match(await page.locator('.f1-oem-table').innerText(),/F2F · 75%/,
            'refresh still replaces the decoded CPU curve data');
          assert.deepEqual(await page.evaluate(() => window.f1TestSent.filter(m=>!['ready','refresh','device_info'].includes(m.key))),[],
            'entry, staging, and firmware readouts never write');
          if(output&&width===1180) await page.screenshot({path:resolve(output,`F1Console-${version}-${colorScheme}-performance-cold-entry.png`)});
          if(output&&width===1180) await page.screenshot({path:resolve(output,`F1Console-${version}-${colorScheme}-performance-before-apply.png`)});

          await page.evaluate(() => { window.f1TestSent=[]; });
          await page.locator('input[data-key="stage_family"][value="zen_db"]').check();
          assert.equal(await page.locator('input[data-key="stage_family"][value="zen_db"]').isChecked(),true);
          assert.deepEqual(await page.evaluate(() => window.f1TestSent),[], 'staging is local and sends no request');
          await page.locator('.f1-performance-status').click();
          await page.evaluate(model=>window.F1ConsoleRender(model),coldCapture);
          assert.equal(await page.locator('input[data-key="stage_family"][value="zen_db"]').isChecked(),true,
            'a poll does not overwrite the deliberate family draft');

          await page.evaluate(() => { window.f1TestSent=[]; });
          await zen.selectOption('30');
          assert.deepEqual(await page.evaluate(() => window.f1TestSent),[{key:'remember_zen_db',value:30}]);
          assert.match(await page.locator('.f1-performance-remembered').nth(1).innerText(),/等待保存：30 dB/);
          assert.equal(await page.locator('button[data-key="apply_zen_db"]').isEnabled(),false,
            'the Office row waits for its local preference save');
          assert.equal(await page.locator('button[data-key="apply_performance"]').isEnabled(),true,
            'pending Office preference does not disable Game Apply');
          await page.locator('button[data-key="apply_zen_db"]').evaluate(button => button.dispatchEvent(new MouseEvent('click',{bubbles:true})));
          assert.deepEqual(await page.evaluate(() => window.f1TestSent),[{key:'remember_zen_db',value:30}],
            'a synthetic event cannot bypass the pending Office selection guard');

          const officeReady=structuredClone(coldCapture);
          officeReady.settings.zen_db.rememberedValue=30;
          await page.locator('.f1-performance-status').click();
          await page.evaluate(model=>window.F1ConsoleRender(model),officeReady);
          assert.equal(await page.locator('.f1-performance-firmware-saved').innerText(),'BIOS 模式：性能模式',
            'the current Game mode is still the typed firmware value');
          assert.equal(await page.locator('button[data-key="apply_zen_db"]').isEnabled(),true,
            'the Office cross-family Apply remains available while Game is current');
          assert.equal(await page.locator('button[data-key="apply_performance"]').isEnabled(),true);
          if(output&&width===1180) await page.screenshot({path:resolve(output,`F1Console-${version}-${colorScheme}-performance-before-apply.png`)});
          await page.evaluate(() => { window.f1TestSent=[]; });
          const apply=page.locator('button[data-key="apply_zen_db"]');
          await apply.scrollIntoViewIfNeeded();
          const box=await apply.boundingBox();
          assert.ok(box && box.x>=0 && box.y>=0 && box.x+box.width<=width && box.y+box.height<=height,
            'Apply target is fully inside the viewport before the delayed pointer click');
          const hit=await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('button[data-key="apply_zen_db"]')!==null,
            {x:box.x+box.width/2,y:box.y+box.height/2});
          assert.equal(hit,true,'the Apply button is the pointer hit target');
          await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
          await page.mouse.down();
          await page.waitForTimeout(100);
          await page.mouse.up();
          assert.deepEqual(await page.evaluate(() => window.f1TestSent),[{key:'apply_zen_db',value:0}],
            'a real delayed mouse press after selecting a preference still reaches the Office Apply row');
          assert.equal(await page.locator('button[data-key="apply_zen_db"]').isEnabled(),false,
            'only the family with an outstanding Apply is held pending');
          assert.equal(await page.locator('button[data-key="apply_performance"]').isEnabled(),true);

          const afterApply=structuredClone(officeReady);
          afterApply.driver.state='zen-30';
          afterApply.driver.profileEntry='preset';
          afterApply.driver.presetStatus='applied';
          afterApply.driver.presetTarget=4;
          afterApply.driver.presetRequest=8;
          afterApply.driver.firmwarePowerMode=0;
          afterApply.settings.zen_db.value=30;
          afterApply.settings.boost.value=null;
          const partial=structuredClone(afterApply);
          partial.driver.presetStatus='ec-applied-efi-unverified';
          partial.driver.firmwarePowerMode=1;
          partial.status={kind:'info',text:'部分成功'};
          const wrong=structuredClone(partial);
          wrong.driver.presetTarget=2;
          await page.evaluate(model=>window.F1ConsoleRender(model),wrong);
          assert.equal(await page.locator('button[data-key="apply_zen_db"]').isEnabled(),false);
          await page.evaluate(model=>window.F1ConsoleRender(model),partial);
          assert.equal(await page.locator('button[data-key="apply_zen_db"]').isEnabled(),true,
            'a matching terminal partial receipt stops waiting without claiming EFI success');
          await page.locator('button[data-key="apply_zen_db"]').click();
          afterApply.driver.presetRequest=9;
          await page.locator('.f1-performance-status').click();
          await page.evaluate(model=>window.F1ConsoleRender(model),afterApply);
          assert.equal(await page.locator('input[data-key="stage_family"][value="zen_db"]').isChecked(),true,
            'verified Office readback resynchronizes the checked family');
          assert.equal(await page.locator('button[data-key="apply_zen_db"]').isEnabled(),true);
          assert.equal(await page.locator('button[data-key="boost"][data-value="1"]').isEnabled(),true,
            'Boost remains independently requestable with no readback after Apply');
          if(output&&width===1180) await page.screenshot({path:resolve(output,`F1Console-${version}-${colorScheme}-performance-after-apply.png`)});

          const unknownMode=structuredClone(afterApply);
          unknownMode.driver.firmwarePowerMode=2;
          unknownMode.performanceDraftFamily=null;
          await page.locator('.f1-performance-status').click();
          await page.evaluate(model=>window.F1ConsoleRender(model),unknownMode);
          assert.equal(await page.locator('input[data-key="stage_family"]:checked').count(),0,
            'firmware enum 2 checks neither family');
          assert.equal(await page.locator('.f1-performance-firmware-saved').innerText(),'BIOS 模式：Turbo');

          const blocked=structuredClone(coldCapture);
          blocked.driver.profileEntry='unknown';
          blocked.driver.state='unrecognized-image-or-controls';
          blocked.driver.coldStartReady=false;
          for(const key of ['performance','zen_db','boost']) {
            blocked.settings[key].value=null;
            blocked.settings[key].available=false;
            blocked.settings[key].requestable=false;
            blocked.settings[key].reason='unrecognized-image-or-controls';
          }
          await page.locator('.f1-performance-status').click();
          await page.evaluate(model=>window.F1ConsoleRender(model),blocked);
          assert.equal(await perf.isEnabled(),true,'saved choices remain editable while the live driver guard blocks Apply');
          assert.equal(await zen.isEnabled(),true);
          assert.equal(await page.locator('button[data-key="apply_performance"]').isEnabled(),false);
          assert.equal(await page.locator('button[data-key="apply_zen_db"]').isEnabled(),false);
          assert.equal(await page.locator('button[data-key="boost"][data-value="1"]').isEnabled(),false);
          assert.equal(await page.locator('button[data-key="boost"][data-value="0"]').isEnabled(),false);
          await page.evaluate(() => { window.f1TestSent=[]; });
          for(const selector of ['button[data-key="apply_performance"]','button[data-key="apply_zen_db"]','button[data-key="boost"][data-value="1"]','button[data-key="boost"][data-value="0"]']) {
            await page.locator(selector).evaluate(button => button.dispatchEvent(new MouseEvent('click',{bubbles:true})));
          }
          assert.deepEqual(await page.evaluate(() => window.f1TestSent),[],
            'an unrecognized image without the exact token blocks every performance write');

          const unsupported=structuredClone(coldCapture);
          unsupported.settings.performance.supportedValues=[0,1];
          await page.evaluate(model=>window.F1ConsoleRender(model),unsupported);
          assert.equal(await page.locator('button[data-key="apply_performance"]').isEnabled(),false,
            'the live capability set must include the remembered target');
          assert.equal(await page.locator('button[data-key="apply_zen_db"]').isEnabled(),true);
          await page.evaluate(() => { window.f1TestSent=[]; });
          await page.locator('button[data-key="apply_performance"]').evaluate(button => button.dispatchEvent(new MouseEvent('click',{bubbles:true})));
          assert.deepEqual(await page.evaluate(() => window.f1TestSent),[]);

          const pending=structuredClone(coldCapture);
          pending.settings.performance.pendingRememberedValue=0;
          await page.locator('.f1-performance-status').click();
          await page.evaluate(model=>window.F1ConsoleRender(model),pending);
          assert.match(await page.locator('.f1-performance-firmware-saved').innerText(),/BIOS 模式：性能模式/);
          assert.equal(await page.locator('button[data-key="apply_performance"]').isEnabled(),false,
            'a pending preference blocks Apply even when stale model data still reports a saved choice');
          const firmwareUnset=structuredClone(coldCapture);
          firmwareUnset.driver.firmwarePowerMode=null;
          firmwareUnset.driver.firmwarePowerModeRaw=255;
          firmwareUnset.driver.firmwarePowerModeReadStatus='unset-255';
          await page.locator('.f1-performance-status').click();
          await page.evaluate(model=>window.F1ConsoleRender(model),firmwareUnset);
          assert.equal(await page.locator('.f1-performance-firmware-saved').innerText(),'BIOS 模式：未设置');
          assert.equal(await diagnostics.evaluate(element=>element.open),false,
            'unset firmware diagnostic remains collapsed by default');
          await diagnosticsToggle.press('Enter');
          assert.match(await diagnostics.innerText(),/BIOS 模式读数：255 · unset-255/);
          assert.equal(await page.locator('input[data-key="stage_family"]:checked').count(),0,
            'unset firmware does not select a family');
          await diagnosticsToggle.press('Space');

          const firmwareUnknown=structuredClone(coldCapture);
          firmwareUnknown.driver.firmwarePowerMode=null;
          firmwareUnknown.driver.firmwarePowerModeRaw=255;
          firmwareUnknown.driver.firmwarePowerModeReadStatus='mode-invalid';
          await page.locator('.f1-performance-status').click();
          await page.evaluate(model=>window.F1ConsoleRender(model),firmwareUnknown);
          assert.equal(await page.locator('.f1-performance-firmware-saved').innerText(),'BIOS 模式：未知');
          assert.equal(await diagnostics.evaluate(element=>element.open),false,
            'invalid firmware diagnostic remains collapsed by default');
          await diagnosticsToggle.press('Enter');
          assert.match(await diagnostics.innerText(),/BIOS 模式读数：255 · mode-invalid/);
          assert.equal(await page.locator('input[data-key="stage_family"]:checked').count(),0,
            'an invalid firmware read does not select a family');
          assert.equal(await page.locator('button[data-key="apply_performance"]').isEnabled(),true,
            'unknown firmware readout remains informational, not an Apply prerequisite');
          await diagnosticsToggle.press('Space');
          assert.equal(await diagnostics.evaluate(element=>element.open),false);

          await checkTextContrast(page.locator('.f1-performance-current').first());
          await checkTextContrast(page.locator('.f1-performance-remembered').first());
          await checkTextContrast(page.locator('button[data-key="apply_performance"]'));
          await checkTextContrast(page.locator('.f1-performance-firmware-saved'));
          await checkTextContrast(page.locator('button[data-key="boost"][data-value="1"]'));
        }
        if (i===3) {
          assert.equal(await page.locator('input[type="range"]:visible').count(),0);
          const master=page.locator('input[data-key="display_enhance"]');
          await master.locator('xpath=ancestor::label[1]').click();
          assert.deepEqual(await page.evaluate(() => window.f1TestSent.filter(m => m.key==='display_enhance')),[{key:'display_enhance',value:1}]);
          const enhanced=structuredClone(fixture);
          enhanced.settings.display.enabled=true;
          await page.evaluate(model=>window.F1ConsoleRender(model),enhanced);
          assert.equal(await page.locator('select[data-key="display_effect"]:visible').count(),1);
          assert.equal(await page.getByRole('button',{name:/恢复默认/}).count(),1);
          await checkTextContrast(page.getByRole('button',{name:/恢复默认/}));
          assert.equal(await page.locator('input[type="range"]:visible').count(),6);
          assert.equal(await page.locator('input[data-key="display_saturation"]').count(),0);
          await checkTextContrast(page.locator('.color-slider-label').first());
          const effect=page.locator('select[data-key="display_effect"]');
          for(const mode of [2,3,4,5,6,7]) await effect.selectOption(String(mode));
          assert.deepEqual(await page.evaluate(()=>window.f1TestSent.filter(m=>m.key==='display_effect').map(m=>m.value)),[2,3,4,5,6,7]);
          await page.evaluate(() => {
            const unknown=document.createElement('input');
            unknown.type='range'; unknown.dataset.key='display_saturation'; unknown.value='50';
            document.querySelector('#detailContent').appendChild(unknown);
            unknown.dispatchEvent(new Event('change',{bubbles:true}));
            unknown.remove();
          });
          assert.equal(await page.evaluate(()=>window.f1TestSent.filter(m=>m.key==='display_saturation').length),0);
          const sliders=['brightness','temperature','gamma','red','green','blue'];
          for(const key of sliders) await page.locator('input[data-key="display_'+key+'"]').press('End');
          const applied=await page.evaluate(()=>window.f1TestSent.filter(m=>['display_brightness','display_temperature','display_gamma','display_red','display_green','display_blue'].includes(m.key)));
          assert.deepEqual(applied.map(m=>m.key),sliders.map(key=>'display_'+key));
          assert.deepEqual(applied.map(m=>m.value),[50,50,50,50,50,50]);
          await page.getByRole('button',{name:/恢复默认/}).click();
          assert.deepEqual(await page.evaluate(()=>window.f1TestSent.filter(m=>m.key==='display_reset')),[{key:'display_reset',value:0}]);
          if (output && width===1180) {
            await page.evaluate(model=>window.F1ConsoleRender({...model,status:{kind:'info',text:'就绪'}}),enhanced);
            await page.locator('#detailContent').evaluate(el=>{el.scrollTop=0;});
            await page.screenshot({path:resolve(output,`F1Console-${version}-${colorScheme}-display.png`)});
          }
        }
        if (i===4) {
          await page.locator('#primaryNav [data-route="backlight"]').click();
          assert.equal(await page.locator('select[data-key="keyboard_backlight"] option[value="0"]').count(),0);
        }
        if (i===5) {
          assert.match(await page.locator('#detailContent').innerText(),/Sample NVMe/);
          const manager=page.getByRole('region',{name:'通知助手'});
          await manager.getByRole('button',{name:'重新安装'}).click();
          await manager.getByRole('button',{name:'卸载'}).click();
          assert.deepEqual(await page.evaluate(()=>window.f1TestSent.slice(-2)),[{key:'notice_install',value:0},{key:'notice_remove',value:0}]);
          await page.evaluate(model=>window.F1ConsoleRender({...model,notifications:{text:'正在安装',installTitle:'安装',canInstall:false,canRemove:false}}),fixture);
          assert.equal(await manager.getByRole('button',{name:'安装',exact:true}).isDisabled(),true);
          assert.equal(await manager.getByRole('button',{name:'卸载'}).isDisabled(),true);
          await page.locator('#primaryNav [data-route="diagnostics"]').click();
          assert.equal(await page.locator('[data-diagnostic="diag_copy"]').isDisabled(),true);
          assert.equal(await page.evaluate(()=>window.f1TestSent.some(x=>x.key.startsWith('diag_'))),false);
          for(const key of ['diag_status','diag_route','diag_f4','diag_f5','diag_pad']){
            await page.locator(`[data-diagnostic="${key}"]`).click();
            assert.deepEqual(await page.evaluate(()=>window.f1TestSent.at(-1)),{key,value:0});
          }
          await page.evaluate(()=>window.F1ConsoleDiagnostics({busy:true,status:'正在检查',text:'现在短按一次 Fn+F5\n<test-report>'}));
          assert.match(await page.locator('#diagnosticReport').innerText(),/<test-report>/);
          assert.equal(await page.locator('test-report').count(),0);
          assert.equal(await page.locator('[data-diagnostic="diag_status"]').isDisabled(),true);
          await page.locator('[data-diagnostic="diag_copy"]').click();await page.locator('[data-diagnostic="diag_stop"]').click();
          assert.deepEqual(await page.evaluate(()=>window.f1TestSent.slice(-2).map(x=>x.key)),['diag_copy','diag_stop']);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
          await page.locator('#primaryNav [data-route="system_monitor"]').click();
          assert.match(await page.locator('#detailContent').innerText(),/33(?:\.0)?\s*GB/i);
          assert.match(await page.locator('.f1-oem-monitor').innerText(),/CPU 风扇[\s\S]*0% \/ 1200 RPM/);
          assert.match(await page.locator('.f1-oem-monitor').innerText(),/OEM GPU 通道[\s\S]*0% \/ 0 RPM/);
          assert.match(await page.locator('.f1-oem-monitor').innerText(),/风扇告警位 · gate bit5[\s\S]*未触发 · 0/);
          assert.match(await page.locator('.f1-oem-monitor').innerText(),/风扇保护恢复 · F1PR：verified[\s\S]*不表示 gate 已启用或档位已应用/);
          await page.evaluate(model=>window.F1ConsoleRender({...model,driver:{...model.driver,oemFan:{...model.driver.oemFan,sampleStatus:'sampling'}}}),fixture);
          assert.match(await page.locator('.f1-oem-monitor').innerText(),/只读 · 采样中[\s\S]*— \/ —/,
            'system monitor does not keep displaying previous fan readings while a sample is in flight');
          assert.equal(await page.evaluate(() => window.f1TestSent.filter(m=>m.key==='device_info').length),1);
        }
      }
      await page.close();
    }
    assert.deepEqual([...new Set(problems)].slice(0,5), []);
  } finally {
    await browser.close();
  }
  console.log('PASS: six categories, three viewport sizes, dark/light contrast, cross-family Apply with unknown firmware family, local preference-save guards, read-only firmware-save status, USB S5 off/on initialization confirmation boundaries, display controls, storage, error wrapping and no implicit writes');
})().catch(e => { console.error(e); process.exitCode=1; });
