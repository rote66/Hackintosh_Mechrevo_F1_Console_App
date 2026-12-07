ObjC.import('Foundation');
ObjC.import('AppKit');
ObjC.import('WebKit');
ObjC.import('IOKit');
ObjC.import('CoreGraphics');

const NS=$, APP=Application.currentApplication(); APP.includeStandardAdditions=true;
const UI_NAME='F1控制台';
// AppleScriptObjC exposes zero-argument Objective-C selectors as properties.
// Keep one shared application instance for activation, delegation, and run-loop startup.
const NSApp=NS.NSApplication.sharedApplication;
const ABI=1;
let adminSession={state:'pending'},usbS5PrepareConfirmation=false,usbS5PrepareOnConfirmation=false;
const RULES={performance:[0,2],zen_db:[20,40],boost:[0,1],usb_s5:[0,1],usb_s5_prepare:[1,1],usb_s5_prepare_on:[1,1],typec_port:[1,2],touchpad_hotkey:[0,1],ac_auto_power:[0,1],display_effect:[0,7],display_enhance:[0,1],keyboard_backlight:[0,2],keyboard_power:[0,1],backlight_idle:[0,3600],battery_health:[0,2],osd_suppress:[0,1]};
const REMEMBERED_PROFILE_VALUES={performance:[0,1,2],zen_db:[20,30,40]};
const REMEMBERED_PROFILE_KEYS={performance:'F1ConsoleRememberedPerformance',zen_db:'F1ConsoleRememberedZenDb'};
const LOCAL_COMMANDS={display_effect:true,display_enhance:true,osd_suppress:true};
const DISPLAY_RANGE_COMMANDS=new Set(['display_brightness','display_temperature','display_gamma','display_red','display_blue','display_green']);
const CAPABILITY_PROPERTY={performance:'F1ConsolePerformance',zen_db:'F1ConsoleZenDb',boost:'F1ConsoleBoost',usb_s5:'F1ConsoleUsbS5',typec_port:'F1ConsoleTypeCPort',touchpad_hotkey:'F1ConsoleTouchpadHotkey',ac_auto_power:'F1ConsoleAcAutoPower',keyboard_backlight:'F1ConsoleKeyboardBacklight',keyboard_power:'F1ConsoleKeyboardPower',backlight_idle:'F1ConsoleBacklightIdle',battery_health:'F1ConsoleBatteryHealth'};
const CAPABILITY_ALIAS={performance:'performance',zen_db:'zen_db',boost:'boost',usb_s5:'usb_s5',typec_port:'typec_port',touchpad_hotkey:'touchpad_hotkey',ac_auto_power:'ac_auto_power',keyboard_backlight:'keyboard_backlight',keyboard_power:'keyboard_power',backlight_idle:'backlight_idle',battery_health:'battery_health'};
const EC_CAPABILITY_BITS={usb_s5:1,typec_port:2,battery_health:4,keyboard_backlight:8,keyboard_power:8};
const PROFILE_PRESET_ENUMS={performance:{0:0,1:1,2:2},zen_db:{20:3,30:4,40:5}};
const PROFILE_PRESET_READBACKS={0:{command:'performance',value:0,label:'性能模式 · Low power',state:'perf-low',firmwareMode:1},1:{command:'performance',value:1,label:'性能模式 · Med power',state:'perf-med',firmwareMode:1},2:{command:'performance',value:2,label:'性能模式 · High power',state:'perf-high',firmwareMode:1},3:{command:'zen_db',value:20,label:'禅模式 · 20 dB',state:'zen-20',firmwareMode:0},4:{command:'zen_db',value:30,label:'禅模式 · 30 dB',state:'zen-30',firmwareMode:0},5:{command:'zen_db',value:40,label:'禅模式 · 40 dB',state:'zen-40',firmwareMode:0}};
const DISPLAY_PRESETS={0:{},1:{},2:{gamma:-8},3:{gamma:5},4:{brightness:4,gamma:-4},5:{temperature:24},6:{temperature:8,gamma:8},7:{gamma:-6}};
const DISPLAY_MODE_LABELS=['自定义','标准','多彩模式','视频模式','上网模式','护眼模式','电影模式','照片模式'];
function parseCapabilities(raw){
 const out={}; String(raw||'').split(';').map(x=>x.trim()).filter(Boolean).forEach(part=>{
  const i=part.indexOf(':'); if(i<0){out[part]=[];return;}
  const key=part.slice(0,i).trim(), values=part.slice(i+1).split(',').map(x=>x.trim()).filter(x=>/^-?\d+$/.test(x)).map(Number).filter(Number.isSafeInteger);
  out[key]=values;
 });
 return out;
}
function capabilityValues(command){
 const caps=Object.assign({},parseCapabilities(val('F1ConsoleHardwareCapabilities','')),parseCapabilities(val('F1ConsoleCapabilities',''))), key=CAPABILITY_ALIAS[command]||command;
 if(Object.prototype.hasOwnProperty.call(caps,key)) return caps[key];
 if(Object.prototype.hasOwnProperty.call(caps,command)) return caps[command];
 return null;
}
function readbackKey(command){return command==='zen_db'?'zen':command==='usb_s5'?'usb':command==='typec_port'?'typec':command==='battery_health'?'health':command==='keyboard_backlight'?'backlight':command==='keyboard_power'?'keyboardPower':command==='backlight_idle'?'idle':command==='ac_auto_power'?'ac':command==='touchpad_hotkey'?'touchpad':command;}
function integerValue(raw){return typeof raw==='number'&&Number.isSafeInteger(raw)?raw:null;}
function profilePresetEnum(command,value){const values=PROFILE_PRESET_ENUMS[command];return values&&Object.prototype.hasOwnProperty.call(values,value)?values[value]:null;}
function profileCapabilityValues(command){const direct=capabilityValues(command);if(direct!==null)return direct;const preset=capabilityValues('preset');if(preset===null)return null;return Object.keys(PROFILE_PRESET_ENUMS[command]||{}).map(Number).filter(value=>preset.includes(PROFILE_PRESET_ENUMS[command][value]));}
function atomicPresetAdvertised(){const values=capabilityValues('preset');return values!==null;}
function atomicPresetSupports(command,value){const preset=profilePresetEnum(command,value),values=capabilityValues('preset');return preset!==null&&values!==null&&values.includes(preset);}
function coldPresetFamilySupported(command){return atomicPresetAdvertised()&&Object.keys(PROFILE_PRESET_ENUMS[command]||{}).some(value=>atomicPresetSupports(command,Number(value)));}
function commandValueValid(command,n){const r=RULES[command];if(!r||!Number.isSafeInteger(n)||n<r[0]||n>r[1])return false;if(REMEMBERED_PROFILE_VALUES[command]&&!REMEMBERED_PROFILE_VALUES[command].includes(n))return false;const advertised=command==='performance'||command==='zen_db'?profileCapabilityValues(command):capabilityValues(command);return advertised===null||advertised.length>0&&advertised.includes(n);}
function readbackKnown(command){const key=readbackKey(command),prop=PROP[key]||CAPABILITY_PROPERTY[command]||('F1Console.'+command),n=integerValue(props[prop]);return n!==null&&n!==0xFFFFFFFF&&commandValueValid(command,n);}
function profileModeState(){
 const state=props.F1State,entry=props.F1ConsoleProfileEntry;
 if(state==='armed')return entry==='emptyA0'?'armed-emptyA0':entry==='empty80'?'armed-empty80':entry==='empty00'?'armed-empty00':entry==='preset'?'armed-preset':'armed';
 if(['perf-low','perf-med','perf-high','gaming','zen-20','zen-30','zen-40','office'].includes(state))return 'preset';
 return 'unknown';
}
const WRITEABLE_PROFILE_STATES=new Set(['armed','perf-low','perf-med','perf-high','gaming','zen-20','zen-30','zen-40','office','cold-start-active']);
function profileWritable(){return WRITEABLE_PROFILE_STATES.has(props.F1State);}
function coldStartReady(){return integerValue(props.F1ConsoleColdStart)===1&&(profileWritable()||props.F1State==='unrecognized-image-or-controls'||props.F1State==='cold-start-ready');}
function capabilitySupports(command){
 if(!command)return true;
 if(command==='performance'||command==='zen_db'){
  const values=profileCapabilityValues(command);
  if(values!==null)return values.some(value=>commandValueValid(command,value));
 }
 const values=capabilityValues(command);
 if(values!==null)return values.some(value=>commandValueValid(command,value));
 const raw=String(val('F1ConsoleHardwareCapabilities',''))+';'+String(val('F1ConsoleCapabilities',''));
 const ec=/^ec:(\d+)$/m.exec(raw.replace(/;/g,'\n'));
 if(ec&&EC_CAPABILITY_BITS[command]!==undefined){const mask=Number(ec[1]);return (mask&EC_CAPABILITY_BITS[command])!==0;}
 const prop=CAPABILITY_PROPERTY[command];
 if(prop&&integerValue(props[prop])!==null)return integerValue(props[prop])!==0xFFFFFFFF;
 return false;
}
let registryState='unreadable',props={},controls={},displayControlViews=[],statusLabel,reauthorizeButton,monitorLabel,systemLabel,hardwareLabel,powerLabel,loadLabel,stateLabel,profileEntryLabel,profilePerformanceLabel,profileZenLabel,firmwareSavedLabel,boostStateLabel,nativeBoostOnButton,nativeBoostOffButton,nativePerformanceDraftFamily=null,tabs,win,baseline=null,baselineDisplay=0,displayId=0,target,selectedDisplayMode=1,displayValues={brightness:0,temperature:0,gamma:0,red:0,green:0,blue:0},displayEnabled=false,ownedDisplay=false,ownedCurve=null,osdError='',statusText='就绪',statusKind='info';
function u(v){try{return ObjC.unwrap(v);}catch(_){return v;}}
function objcBool(v){const raw=u(v);if(typeof raw==='boolean')return raw;if(raw===0||raw===1)return raw===1;try{const value=u(raw&&raw.boolValue);if(typeof value==='boolean')return value;if(value===0||value===1)return value===1;}catch(_){}return null;}
function deep(v){const x=u(v);if(x===null||x===undefined)return x;if(Array.isArray(x))return x.map(deep);if(typeof x==='object'){const out={};for(const k of Object.keys(x))out[k]=deep(x[k]);return out;}return x;}
function s(v){return NS.NSString.stringWithString(String(v));}
function shellQuote(v){return "'"+String(v).replace(/'/g,"'\\''")+"'";}
function setStatus(v,kind){statusText=String(v);statusKind=kind||'info';if(statusLabel)statusLabel.stringValue=statusText;}
function getStatus(){return {text:statusText,kind:statusKind};}
function adminSessionState(){return adminSession.state;}
function adminSessionReason(){return adminSession.state==='denied'?'管理员授权未授予；本次硬件设置仅可查看':'管理员授权尚未准备；本次硬件设置仅可查看';}
// Also used by the fixed startup grant script. No hardware command is sent there.
function withF1Service(action){
 const iterator=Ref();let it=0,service=0,extra=0;
 try {
  const kr=$.IOServiceGetMatchingServices(0,$.IOServiceMatching('F1Profile'),iterator);
  if(kr!==0)return 'preflight:iokit:'+kr;
  it=iterator[0];if(!it||!(service=$.IOIteratorNext(it)))return 'preflight:disconnected';
  if((extra=$.IOIteratorNext(it)))return 'preflight:ambiguous';
  function read(key){const object=$.IORegistryEntryCreateCFProperty(service,$.NSString.stringWithString(key),$.kCFAllocatorDefault,0);return object===null||object===undefined||(typeof object.isNil==='function'&&object.isNil())?null:ObjC.unwrap(object);}
  function send(fields){
   const request=$.NSMutableDictionary.dictionaryWithCapacity(Object.keys(fields).length);
   for(const key of Object.keys(fields)){
    const value=fields[key];
    request.setObjectForKey(typeof value==='string'?$.NSString.stringWithString(value):$.NSNumber.numberWithUnsignedLongLong(value),$.NSString.stringWithString(key));
   }
   return $.IORegistryEntrySetCFProperties(service,request);
  }
  return action(read,send,service);
 }finally{if(extra)$.IOObjectRelease(extra);if(service)$.IOObjectRelease(service);if(it)$.IOObjectRelease(it);}
}
function closeAppGrant(){try{withF1Service((_,send)=>send({F1ConsoleSession:'close'}));}catch(_){}}
function authorizeAtStartup(){
 try{
  const ticket=withF1Service((read,send)=>{
   if(send({F1ConsoleSession:'prepare'})!==0)return null;
   const t=read('F1ConsolePendingTicket');
   return typeof t==='string'&&/^[0-9a-f]{1,16}-[0-9a-f]{1,8}$/.test(t)&&send({F1ConsoleSession:'check',F1ConsoleTicket:t})===0?t:null;
  });
  if(typeof ticket!=='string'||!/^[0-9a-f]{1,16}-[0-9a-f]{1,8}$/.test(ticket))throw Error('session unavailable');
  const grant="ObjC.import('Foundation');ObjC.import('IOKit');("+withF1Service.toString()+")((_,send)=>send({F1ConsoleSession:'grant',F1ConsoleTicket:"+JSON.stringify(ticket)+"}))";
  if(String(APP.doShellScript('/usr/bin/osascript -l JavaScript -e '+shellQuote(grant),{administratorPrivileges:true,alteringLineEndings:false})).trim()!=='0')throw Error('grant refused');
  adminSession={state:'authorized'};setStatus('已授权，本次运行期间有效','success');
 }catch(error){closeAppGrant();adminSession={state:'denied'};setStatus(/cancel|取消/i.test(String(error))?'管理员授权已取消；本次硬件设置仅可查看':'未取得驱动会话授权；请确认加载了配套的 F1Profile，本次仅可查看','error');}
 enabled();renderConsole();
}
function adminSessionAvailable(){return adminSessionState()==='authorized';}
function reauthorizeExplicitly(){if(adminSession.state!=='denied')return false;adminSession={state:'pending'};authorizeAtStartup();return adminSessionAvailable();}
function readTextRegistryRows(){try{const dump=APP.doShellScript('/usr/sbin/ioreg -r -c F1Profile -l -d 1 -w 0',{alteringLineEndings:false}),lines=String(dump||'').split(/[\r\n]+/),headers=[];lines.forEach((line,index)=>{const m=/^\s*\+-o\s+(\S+)\s+<class\s+([^,>]+),/.exec(line);if(m)headers.push({index,name:m[1],className:m[2]});});if(!String(dump||'').trim())return {ok:true,rows:[]};const matches=headers.filter(h=>h.className==='F1Profile');if(matches.length===0)return {ok:false};if(matches.length>1)return {ok:true,rows:matches.map(()=>({IOClass:'F1Profile'}))};const root=matches[0];if(root.name!=='F1Profile')return {ok:false};const nextHeader=headers.find(h=>h.index>root.index),end=nextHeader?nextHeader.index:lines.length,row={IOClass:'F1Profile'},allowed=new Set(DRIVER_REGISTRY_PROPERTIES);for(let i=root.index+1;i<end;i++){const line=lines[i],m=/^\s*"(F1[A-Za-z0-9]+)"\s*=\s*(?:"((?:[^"\\]|\\["\\])*)"|(-?\d+))\s*$/.exec(line);if(!m||!allowed.has(m[1]))continue;if(Object.prototype.hasOwnProperty.call(row,m[1]))return {ok:false};row[m[1]]=m[2]!==undefined?m[2].replace(/\\(["\\])/g,'$1'):Number(m[3]);if(typeof row[m[1]]==='number'&&!Number.isSafeInteger(row[m[1]]))return {ok:false};}return {ok:true,rows:[row]};}catch(_){return {ok:false};}}
function readRegistryRows(){let xml='';try{xml=APP.doShellScript('/usr/sbin/ioreg -a -r -c F1Profile -l -d 1',{alteringLineEndings:false});}catch(_){return readTextRegistryRows();}if(!String(xml||'').trim())return readTextRegistryRows();try{const data=s(xml).dataUsingEncoding(NS.NSUTF8StringEncoding),format=Ref(),error=Ref(),plist=NS.NSPropertyListSerialization.propertyListWithDataOptionsFormatError(data,0,format,error);if(!plist)return readTextRegistryRows();const rows=ObjC.deepUnwrap?ObjC.deepUnwrap(plist):deep(plist);return Array.isArray(rows)?{ok:true,rows}:readTextRegistryRows();}catch(_){return readTextRegistryRows();}}
function registryClass(row){const a=row.IOClass,b=row.IOObjectClass;if(a!==undefined&&b!==undefined&&a!==b)return null;return a===undefined?b:a;}
function readProps(){
 props={};
 let result;
 try{
  const live=withF1Service((_,__,service)=>{
   const out=Ref();
   if(NS.IORegistryEntryCreateCFProperties(service,out,NS.kCFAllocatorDefault,0)!==0||!out[0])return null;
   const row=ObjC.deepUnwrap(out[0]);
   return row&&typeof row==='object'&&!Array.isArray(row)&&registryClass(row)==='F1Profile'?{ok:true,rows:[row]}:null;
  });
  if(live==='preflight:disconnected'){registryState='disconnected';return props;}
  if(live==='preflight:ambiguous'){registryState='ambiguous';return props;}
  if(live&&live.ok)result=live;
 }catch(_){}
 if(!result)result=readRegistryRows();
 if(!result.ok||!Array.isArray(result.rows)){registryState='unreadable';return props;}
 if(result.rows.length===0){registryState='disconnected';return props;}
 if(result.rows.length!==1){registryState='ambiguous';return props;}
 let row=result.rows[0];
 if(!row||typeof row!=='object'||Array.isArray(row)){registryState='unreadable';return props;}
 const hasClass=Object.prototype.hasOwnProperty.call(row,'IOClass')||Object.prototype.hasOwnProperty.call(row,'IOObjectClass');
 if(!hasClass){result=readTextRegistryRows();if(!result.ok||!Array.isArray(result.rows)){registryState='unreadable';return props;}if(result.rows.length===0){registryState='disconnected';return props;}if(result.rows.length!==1){registryState='ambiguous';return props;}row=result.rows[0];}
 if(!row||typeof row!=='object'||Array.isArray(row)||registryClass(row)!=='F1Profile'){registryState='unreadable';return props;}
 const next={};
 for(const key of DRIVER_REGISTRY_PROPERTIES)if(Object.prototype.hasOwnProperty.call(row,key))next[key]=row[key];
 props=next;registryState='connected';return props;
}
function val(k,d){const v=props[k];return v===undefined||v===null?d:v;}
function validRememberedProfileValue(command,value){return Object.prototype.hasOwnProperty.call(REMEMBERED_PROFILE_VALUES,command)&&typeof value==='number'&&Number.isSafeInteger(value)&&REMEMBERED_PROFILE_VALUES[command].includes(value);}
function profileDefaults(){return NS.NSUserDefaults.alloc.initWithSuiteName(s('local.mechrevo.F1Console'));}
function rememberedProfileValue(command){
 if(!Object.prototype.hasOwnProperty.call(REMEMBERED_PROFILE_KEYS,command))return null;
 try{const stored=u(profileDefaults().objectForKey(s(REMEMBERED_PROFILE_KEYS[command])));return validRememberedProfileValue(command,stored)?stored:null;}catch(_){return null;}
}
function rememberProfile(command,value){
 if(!validRememberedProfileValue(command,value)){setStatus('请求的记忆档位不受支持；未保存','error');return false;}
 let defaults=null,key=null,previous=null;
 try{
  defaults=profileDefaults();key=s(REMEMBERED_PROFILE_KEYS[command]);previous=defaults.objectForKey(key);
  defaults.setObjectForKey(NS.NSNumber.numberWithInteger(value),key);
  if(objcBool(defaults.synchronize)!==true)throw Error('synchronize failed');
  if(rememberedProfileValue(command)!==value)throw Error('stored value mismatch');
  setStatus('已保存上次选择','success');
  return true;
 }catch(_){
  try{if(defaults&&key){if(previous===null||previous===undefined)defaults.removeObjectForKey(key);else defaults.setObjectForKey(previous,key);defaults.synchronize;}}catch(_){}
  setStatus('上次选择保存失败；结果未确认','error');return false;
 }
}
const PROP={performance:'F1ConsolePerformance',zen:'F1ConsoleZenDb',boost:'F1ConsoleBoost',usb:'F1ConsoleUsbS5',typec:'F1ConsoleTypeCPort',health:'F1ConsoleBatteryHealth',backlight:'F1ConsoleKeyboardBacklight',keyboardPower:'F1ConsoleKeyboardPower',ac:'F1ConsoleAcAutoPower',idle:'F1ConsoleBacklightIdle',touchpad:'F1ConsoleTouchpadHotkey'};
const DRIVER_REGISTRY_PROPERTIES=['F1ConsoleVersion','F1Capabilities','F1State','F1ConsoleProfileEntry','F1ConsoleColdStart','F1ConsoleFanProtectionRecovery','F1ConsolePresetStatus','F1ConsolePresetTarget','F1ConsolePresetRequest','F1ConsoleFirmwarePowerMode','F1ConsoleFirmwarePowerModeReadStatus','F1ConsoleFirmwareReaderVersion','F1ConsoleTelemetryStatus','F1ConsoleRuntimeModeSelector','F1ConsoleRuntimeModeFamily','F1InitialA','F1InitialB','F1InitialRKBC','F1ConsoleOEMSampleStatus','F1ConsoleOEMSnapshotRaw','F1ConsoleOEMProfileRaw','F1ConsoleOEMCurveMatch','F1ConsoleOEMFanSelector','F1ConsoleOEMPL1','F1ConsoleOEMPL2','F1ConsoleOEMControlGate','F1ConsoleOEMProtectionControl','F1ConsoleOEMTableControl','F1ConsoleOEMTableEnabled','F1ConsoleOEMFanAlert','F1ConsoleOEMCpuFanDuty','F1ConsoleOEMGpuFanDuty','F1ConsoleOEMCpuFanRpm','F1ConsoleOEMGpuFanRpm','F1ConsoleUsbS5Configured','F1ConsoleUsbS5PrepareReady','F1ConsoleUsbS5PrepareReason','F1ConsoleUsbS5PrepareOnReady','F1ConsoleUsbS5PrepareOnReason','F1ConsoleHardwareCapabilities','F1ConsoleCapabilities',...Object.values(CAPABILITY_PROPERTY),...Object.values(PROP)];
DRIVER_REGISTRY_PROPERTIES.push('F1ConsolePresetWorkMs','F1ConsolePresetEcMs','F1ConsolePresetEfiMs','F1ConsolePresetEcBreakdown');
function num(k,d){const n=integerValue(val(PROP[k]||('F1Console.'+k),val('F1'+k,d)));return n===null?d:n;}
function cap(k){return capabilitySupports(k);}
function abi(){return registryState==='connected'&&integerValue(val('F1ConsoleVersion',null))===ABI;}
function ecMask(){const raw=String(val('F1ConsoleHardwareCapabilities',''))+';'+String(val('F1ConsoleCapabilities',''));const match=/(?:^|;)ec:(\d+)(?:;|$)/.exec(raw);return match?Number(match[1]):null;}
function capabilityFailure(command){
 const profile=command==='performance'||command==='zen_db',advertised=profile?profileCapabilityValues(command):capabilityValues(command);
 if(advertised!==null)return advertised.some(value=>commandValueValid(command,value))?null:profile?'驱动未公布可用档位；未发送写入':'驱动能力列表未声明支持 '+command+'；未发送写入';
 if(command==='usb_s5'){
  const mask=ecMask();
  if(mask!==null&&(mask&EC_CAPABILITY_BITS.usb_s5)===0)return '驱动 EC 能力掩码 ec:'+mask+' 未声明支持 USB S5；未发送写入';
  if(mask===null&&!readbackKnown(command))return '驱动未发布 USB S5 的 EC 能力或有效读回；支持性未确认，未发送写入';
 }
 if(command==='ac_auto_power'&&!readbackKnown(command))return '驱动未读回有效的 EFI 来电开机状态；固件支持性未确认，未发送写入';
 if(!cap(command))return profile?'驱动未公布可用档位；未发送写入':'驱动未声明支持 '+command+'；未发送写入';
 return null;
}
function abiFailure(){
 if(registryState==='disconnected')return 'F1Profile 驱动未连接；未发送写入';
 if(registryState==='ambiguous')return '检测到多个 F1Profile 驱动服务；未发送写入';
 if(registryState!=='connected')return 'F1Profile 驱动状态不可读；未发送写入';
 const version=integerValue(val('F1ConsoleVersion',null));
 return version===null?'驱动未发布 ABI 版本；兼容性未确认，未发送写入':'驱动 ABI '+version+' 与应用要求的 ABI '+ABI+' 不兼容；未发送写入';
}
function readbackFailure(command){
 if(command==='ac_auto_power')return 'EFI 来电开机状态没有有效读回；状态未确认，无法发送写入';
 if(command==='usb_s5')return 'USB S5 状态没有有效 EC 读回；状态未确认，无法发送写入';
 return '驱动读回状态无效；拒绝写入 '+command;
}
function settingAvailability(command){
 const values=command==='performance'||command==='zen_db'?profileCapabilityValues(command):capabilityValues(command);
 const prop=PROP[readbackKey(command)]||CAPABILITY_PROPERTY[command]||('F1Console.'+command),raw=integerValue(props[prop]),known=raw!==null&&raw!==0xFFFFFFFF&&commandValueValid(command,raw),value=known?raw:null;
 if(!abi())return {available:false,enabled:false,value:null,reason:abiFailure(),enableBlocked:false,blockedReason:null,supportedValues:values===null?null:values.slice()};
 const missing=capabilityFailure(command);
 if(missing)return {available:false,enabled:false,value:null,reason:missing,enableBlocked:false,blockedReason:null,supportedValues:values===null?null:values.slice()};
 const profile=command==='performance'||command==='zen_db',profileState=profile?profileModeState():null,readableActiveProfile=profile&&known&&profileState==='preset';
 const requestable=cap(command)&&(profile||command==='boost'
  ?profileWritable()||coldStartReady()&&(!profile||coldPresetFamilySupported(command))
  :readbackKnown(command));
 const available=requestable;
 const blockedReason=available&&value===0?exclusionFailure(command,1):null;
 const profileReason=profile&&!available?'驱动尚未就绪':null;
 const boostReason=command==='boost'&&!available?'驱动尚未就绪':null;
 return {available,requestable,enabled:available&&!blockedReason,value:available||readableActiveProfile?value:null,reason:available?null:profile?profileReason:command==='boost'?boostReason:readbackFailure(command),enableBlocked:!!blockedReason,blockedReason,supportedValues:values===null?null:values.slice()};
}
function exclusionFailure(command,value){
 if(value!==1)return null;
 if(command==='usb_s5'){
  const ac=integerValue(props.F1ConsoleAcAutoPower);
  if(ac===1)return 'USB S5 与接电自动开机互斥；请先关闭接电自动开机';
  if(ac!==0)return 'EFI 接电自动开机状态未确认；无法安全启用 USB S5，未发送写入';
 }
 if(command==='ac_auto_power'){
  const usb=integerValue(props.F1ConsoleUsbS5);
  if(usb===1)return '接电自动开机与 USB S5 互斥；请先关闭 USB S5';
  if(usb!==0)return 'USB S5 的 EC 状态未确认；无法安全启用接电自动开机，未发送写入';
 }
 return null;
}
function parseIokitReturn(value){if(!/^-?\d+$/.test(String(value)))return null;const number=Number(value);return Number.isSafeInteger(number)&&number>=-2147483648&&number<=0xFFFFFFFF?number:null;}
function iokitHex(value){const number=parseIokitReturn(value);if(number===null)return null;return '0x'+(number>>>0).toString(16).padStart(8,'0');}
function guardedWrite(command,value,guard,before,other,otherBefore,extra,extraBefore,preset){
 try{return withF1Service((read,send)=>{
  const readNumber=k=>integerValue(read(k)),readString=k=>{const v=read(k);return typeof v==='string'?v:null;};
  if(readNumber('F1ConsoleVersion')!==ABI)return 'preflight:abi';
  if(before===null||read(guard)!==before)return 'preflight:stale';
  if(extra&&read(extra)!==extraBefore)return 'preflight:extra-stale';
  if(other){const n=readNumber(other);if(n===null||n===0xffffffff||n!==otherBefore)return 'preflight:other-unknown';if(n===1)return 'preflight:exclusive';}
  if(command==='usb_s5_prepare'||command==='usb_s5_prepare_on'){
   const on=command==='usb_s5_prepare_on';
   if(readString(on?'F1ConsoleUsbS5PrepareOnReason':'F1ConsoleUsbS5PrepareReason')!=='ready'||readString('F1ConsoleHardwareCapabilities')!=='ec:14'||read('F1ConsoleUsbS5')!==null)return on?'preflight:prepare-on-state':'preflight:prepare-state';
  }
  if(preset){
   if(!WRITEABLE_PROFILE_STATES.has(before)&&!(preset.cold===1&&['unrecognized-image-or-controls','cold-start-ready'].includes(before)))return 'preflight:stale';
   if(preset.cold===1&&readNumber('F1ConsoleColdStart')!==1)return 'preflight:stale';
   if(readNumber('F1ConsolePresetRequest')!==preset.request)return 'preflight:receipt-stale';
   const caps=parseCapabilities((readString('F1ConsoleHardwareCapabilities')||'')+';'+(readString('F1ConsoleCapabilities')||''));
   if(!caps.preset||!caps.preset.includes(value))return 'preflight:capability';
  }
  const rc=send({F1ConsoleCommand:command,F1ConsoleValue:value});
  if((rc>>>0)===0xe00002c1){adminSession={state:'denied'};enabled();renderConsole();return 'preflight:session';}
  if(!preset)return 'iokit:'+rc;
  const performance=read('F1ConsolePerformance'),zen=read('F1ConsoleZenDb');
  return 'preset:'+JSON.stringify({rc,requestBefore:preset.request,requestAfter:readNumber('F1ConsolePresetRequest'),target:readNumber('F1ConsolePresetTarget'),status:readString('F1ConsolePresetStatus'),state:readString('F1State'),profileEntry:readString('F1ConsoleProfileEntry'),performance:integerValue(performance),performancePresent:performance!==null,zenDb:integerValue(zen),zenDbPresent:zen!==null,firmwareMode:readNumber('F1ConsoleFirmwarePowerMode')});
 });}catch(_){return 'exception';}
}
function writerFailure(result,command){
 const parts=String(result||'').trim().split(':'),kind=parts[0],code=parts.slice(1).join(':');
 if(kind==='preflight'){
  if(code==='session')return '本次驱动会话已撤销；硬件设置仅可查看';
  if(code==='disconnected')return '授权后未找到 F1Profile 驱动；未写入';
  if(code==='ambiguous')return '授权后检测到多个 F1Profile 驱动服务；未写入';
  if(code==='abi')return '授权后驱动 ABI 与应用要求不符；未写入';
  if(code==='stale')return '驱动状态已变化或读回不一致；未写入，请刷新状态后重试';
  if(code==='extra-stale')return '性能档位或强冷状态已变化；未写入，请刷新状态后重试';
  if(code==='other-unknown')return '另一项电源设置的驱动读回已变化或不可用；未写入，请刷新状态';
  if(code==='exclusive')return 'USB S5 与接电自动开机互斥；未写入';
  if(code==='prepare-state')return 'USB 初始化就绪证据已变化或互相矛盾；未写入，请刷新状态';
   if(code==='prepare-on-state')return 'USB S5 开启配置初始化证据已变化或互相矛盾；未写入，请刷新状态';
  if(code==='receipt-stale')return '预设回执已在授权前变化；未发送写入，请刷新状态';
  if(code==='capability')return '授权后档位支持发生变化；未发送写入';
  if(code.indexOf('iokit:')===0){const hex=iokitHex(code.slice(6));return hex?'无法查询驱动服务，IOKit 返回码 '+hex:'无法查询驱动服务；IOKit 返回码格式无效';}
 }
 if(kind==='iokit'&&/^-?\d+$/.test(code)){
  const result=parseIokitReturn(code),hex=iokitHex(code);
  if(result===null)return '驱动返回了无效的 IOKit 返回码；状态未确认';
  if(result===0)return null;
  const target=command==='performance'?'性能档位':command==='zen_db'?'禅模式档位':command==='boost'?'强冷':command;
  if(!hex)return '驱动拒绝 '+target+' 写入；IOKit 返回码格式无效';
  if(hex==='0xe00002c1')return '管理员权限不足，驱动拒绝 '+target+' 写入，IOKit 返回码 '+hex;
  if(hex==='0xe00002c7')return '驱动明确不支持 '+target+' 写入，IOKit 返回码 '+hex;
  return '驱动拒绝 '+target+' 写入，IOKit 返回码 '+hex;
 }
 return '特权驱动写入未完成；状态未确认';
}
function presetReceiptFromResult(result){
 const raw=String(result||'').trim();if(!raw.startsWith('preset:'))return null;
 try{const receipt=JSON.parse(raw.slice(7));return receipt&&typeof receipt==='object'?receipt:null;}catch(_){return null;}
}
function profileReadbackMatches(command,value,enumValue,receipt){
 const target=PROFILE_PRESET_READBACKS[enumValue];if(!receipt||!target||receipt.state!==target.state||receipt.profileEntry!=='preset')return false;
 if(command==='performance')return receipt.performance===value&&receipt.zenDb===null&&receipt.zenDbPresent===false;
 return receipt.zenDb===value&&receipt.performance===null&&receipt.performancePresent===false;
}
function presetReceiptResult(command,value,enumValue,receipt,requestBefore){
 if(!receipt||parseIokitReturn(receipt.rc)!==0)return {ok:false,partial:false,message:'档位请求未成功返回；结果未确认'};
 const requestAfter=integerValue(receipt.requestAfter),target=integerValue(receipt.target),status=receipt.status;
 if(requestAfter!==requestBefore+1||target!==enumValue||!PROFILE_PRESET_READBACKS[enumValue]||!profileReadbackMatches(command,value,enumValue,receipt))return {ok:false,partial:false,message:'目标档位未读回；结果未确认'};
 if(status==='applied')return receipt.firmwareMode===PROFILE_PRESET_READBACKS[enumValue].firmwareMode?{ok:true,partial:false,message:'档位已下发：'+PROFILE_PRESET_READBACKS[enumValue].label+'；BIOS 已同步'}:{ok:false,partial:false,message:'驱动已返回目标档位，BIOS 目标不一致；整体结果未确认'};
 if(typeof status==='string'&&status.indexOf('ec-applied-efi-')===0){
  const details={'ec-applied-efi-unavailable':'BIOS 未同步（EFI 服务不可用）','ec-applied-efi-schema-invalid':'BIOS 未同步（EFI 变量结构不受支持）','ec-applied-efi-read-failed':'BIOS 同步未确认（PowerMode 读回失败）','ec-applied-efi-write-failed':'BIOS 未同步（PowerMode 写入返回错误）','ec-applied-efi-unverified':'BIOS 同步未确认（PowerMode 目标值未验证）'};
  if(Object.prototype.hasOwnProperty.call(details,status))return {ok:true,partial:true,message:'部分成功：档位已下发；'+details[status]};
 }
 return {ok:false,partial:false,message:status==='ec-failed'?'档位未通过读回验证；结果未确认':'预设回执状态无效；结果未确认'};
}
function appClockMs(){
 try{const uptime=NS.NSProcessInfo.processInfo.systemUptime;if(typeof uptime==='number'&&Number.isFinite(uptime))return Math.floor(uptime*1000);}catch(_){}
 return Date.now();
}
function presetTiming(started){
 const total=appClockMs()-started,work=integerValue(props.F1ConsolePresetWorkMs),ec=integerValue(props.F1ConsolePresetEcMs),efi=integerValue(props.F1ConsolePresetEfiMs);
 const parts=[];
 if(total>=0)parts.push('应用处理 '+total+' ms');
 if(work!==null&&work>=0){
  if(ec!==null&&efi!==null&&ec>=0&&efi>=0&&ec+efi===work){
   parts.push('其中 EC '+ec+' ms，EFI '+efi+' ms');
   const m=/^CTXT:(\d+)\/(\d+) MARK:(\d+)\/(\d+) CCTX:(\d+)\/(\d+) SCAS:(\d+)\/(\d+)(?: OWIT:(\d+)\/(\d+))?(?: OSET:(\d+)\/(\d+))?(?: CBEG:(\d+)\/(\d+))?$/.exec(props.F1ConsolePresetEcBreakdown||'');
   if(m){const times=[2,4,6,8,10,12,14].map(i=>Number(m[i]||0)),rest=ec-times.reduce((a,b)=>a+b,0);
    if(Number.isSafeInteger(rest)&&rest>=0)parts.push('现场 '+times[0]+'，标记 '+times[1]+'，逐步读表 '+times[2]+'，写入核对 '+times[3]+(m[9]?'，选档核对 '+times[4]:'')+(Number(m[11])?'，原厂顺序写入 '+times[5]:'')+(Number(m[13])?'，首次接管 '+times[6]:'')+'，其他 '+rest+' ms');}
  }
  else parts.push('驱动 '+work+' ms');
 }
 return parts.length?'（'+parts.join('；')+'）':'';
}
function write(command,value){
 const started=appClockMs();
 if(!Object.prototype.hasOwnProperty.call(RULES,command)||LOCAL_COMMANDS[command]){setStatus('请求的驱动命令不受支持；未发送写入','error');return false;}
 if(command==='usb_s5_prepare')return writeUsbS5Prepare(value);
 if(command==='usb_s5_prepare_on')return writeUsbS5PrepareOn(value);
 const profile=command==='performance'||command==='zen_db',boost=command==='boost';if(profile||boost)readProps();
 const rule=RULES[command];
 if(!Number.isSafeInteger(value)||value<rule[0]||value>rule[1]){setStatus('请求参数不受支持；未发送写入','error');return false;}
 if(profile&&!validRememberedProfileValue(command,value)){setStatus('所选档位不受支持；未发送写入','error');return false;}
 if(!adminSessionAvailable()){setStatus(adminSessionReason(),'error');return false;}
 if(!abi()){setStatus(abiFailure(),'error');return false;}
 const missing=capabilityFailure(command);
 if(missing){setStatus(missing,'error');return false;}
 if(!commandValueValid(command,value)){setStatus(profile?'驱动不支持此档位；未发送写入':'驱动能力列表未声明 '+command+'='+value+'；未发送写入','error');return false;}
 if((profile||boost)&&!(profileWritable()||coldStartReady())){setStatus('驱动尚未就绪','error');return false;}
 if(profile&&coldStartReady()&&(!atomicPresetAdvertised()||!atomicPresetSupports(command,value))){setStatus('冷启动档位不受支持；未发送写入','error');return false;}
 if(!profile&&!boost&&!readbackKnown(command)){setStatus(readbackFailure(command),'error');return false;}
 const exclusive=exclusionFailure(command,value);
 if(exclusive){setStatus(exclusive,'error');return false;}
 if(profile&&atomicPresetAdvertised()){
  const enumValue=profilePresetEnum(command,value);
  if(!atomicPresetSupports(command,value)){setStatus('驱动不支持此档位；未发送写入','error');return false;}
  const state=props.F1State,requestBefore=integerValue(props.F1ConsolePresetRequest),coldStartBefore=integerValue(props.F1ConsoleColdStart);
  if(requestBefore===null){setStatus('档位回执不可读；未发送写入','error');return false;}
  const resultText=guardedWrite('preset',enumValue,'F1State',state,null,null,null,null,{request:requestBefore,cold:coldStartBefore});
  const failure=resultText.startsWith('preset:')?null:writerFailure(resultText,command);if(failure){setStatus(failure,'error');return false;}
  const receipt=presetReceiptFromResult(resultText),outcome=presetReceiptResult(command,value,enumValue,receipt,requestBefore);
  readProps();
  const oppositeKey=command==='performance'?'F1ConsoleZenDb':'F1ConsolePerformance',finalOppositePresent=Object.prototype.hasOwnProperty.call(props,oppositeKey),finalRequest=integerValue(props.F1ConsolePresetRequest),finalTarget=integerValue(props.F1ConsolePresetTarget),finalStatus=props.F1ConsolePresetStatus,finalValue=integerValue(props[PROP[readbackKey(command)]]),finalFirmwareMode=integerValue(props.F1ConsoleFirmwarePowerMode),expectedFirmwareMode=PROFILE_PRESET_READBACKS[enumValue].firmwareMode;
  if(!outcome.ok||finalRequest!==requestBefore+1||finalRequest!==integerValue(receipt&&receipt.requestAfter)||finalTarget!==enumValue||finalStatus!==receipt.status||finalStatus==='pending'||finalValue!==value||finalOppositePresent||!['preset','armed-preset'].includes(profileModeState())||(finalStatus==='applied'&&(finalFirmwareMode!==expectedFirmwareMode||integerValue(receipt&&receipt.firmwareMode)!==expectedFirmwareMode))){
   setStatus(outcome.ok?'档位读回不一致；结果未确认':outcome.message,'error');return false;
  }
  if(rememberedProfileValue(command)!==value&&!rememberProfile(command,value)){setStatus(outcome.message+'；上次选择保存失败','error');return true;}
  setStatus(outcome.message+presetTiming(started),outcome.partial?'info':'success');return true;
 }
 const prop=PROP[readbackKey(command)]||CAPABILITY_PROPERTY[command]||('F1Console.'+command),guardProp=profile||boost?'F1State':prop,before=profile||boost?props.F1State:integerValue(props[guardProp]),coldStartBefore=integerValue(props.F1ConsoleColdStart);
 const otherProp=value===1&&command==='usb_s5'?PROP.ac:value===1&&command==='ac_auto_power'?PROP.usb:null;
 const otherBefore=otherProp?integerValue(props[otherProp]):null;
 const result=guardedWrite(command,value,guardProp,before,otherProp,otherBefore,coldStartBefore===1?'F1ConsoleColdStart':null,coldStartBefore===1?1:null);
 const failure=writerFailure(result,command);
 if(failure){setStatus(failure,'error');return false;}
 readProps();
 const got=integerValue(val(prop,null));
 if(profile&&(got!==value||!profileWritable())){setStatus('档位读回或驱动状态未确认；BIOS 同步未确认','error');return false;}
 if(got!==value){const message=command==='ac_auto_power'?'接电自动开机写入后没有读到目标 EFI 状态；执行结果未确认':command==='usb_s5'?'USB S5 写入后没有读到目标 EC 状态；执行结果未确认':'驱动写入 '+command+' 后没有读到目标状态；执行结果未确认';setStatus(message,'error');return false;}
 if(profile&&!rememberProfile(command,value)){setStatus('档位已下发：'+PROFILE_PRESET_READBACKS[profilePresetEnum(command,value)].label+'；BIOS 未同步；上次选择保存失败','error');return true;}
 setStatus(profile?'档位已下发：'+PROFILE_PRESET_READBACKS[profilePresetEnum(command,value)].label+'；BIOS 未同步':'已应用并读回：'+command,profile?'warning':'success');
 return true;
}
function usbS5PrepareGuardReason(){
 if(!adminSessionAvailable())return adminSessionReason();
 if(!abi())return abiFailure();
 const reason=props.F1ConsoleUsbS5PrepareReason;
 const reasonText={'already-supported':'驱动已支持 USB S5；无需初始化。','usb-already-configured':'USB S5 配置位已开启；为避免使现有配置生效，不执行初始化。','telemetry-unavailable':'EC 配置位读回不稳定；暂不可初始化。','ac-state-unknown':'来电自动开机状态未知；暂不可初始化。','ac-unsupported':'驱动未确认来电自动开机状态支持；暂不可初始化。','ac-enabled':'来电自动开机已开启；请先关闭后再初始化。','capability-unavailable':'驱动未声明安全的 USB 控制初始化路径。'};
 if(reason!=='ready')return reasonText[reason]||'驱动未发布可验证的 USB 初始化就绪原因。';
 const ready=integerValue(props.F1ConsoleUsbS5PrepareReady),configured=integerValue(props.F1ConsoleUsbS5Configured),ac=integerValue(props.F1ConsoleAcAutoPower),mask=ecMask();
 if(ready!==1)return '驱动未报告 USB S5 控制接口可初始化。';
 if(mask!==14)return '驱动 EC 能力状态与 USB 初始化就绪标记不一致。';
 if(Object.prototype.hasOwnProperty.call(props,'F1ConsoleUsbS5'))return 'USB S5 权威状态已存在；无需初始化。';
 if(configured!==0)return configured===1?'USB S5 配置位已开启；为避免使现有配置生效，不执行初始化。':'USB S5 配置位读回未知；暂不可初始化。';
 if(ac!==0)return ac===1?'来电自动开机已开启；请先关闭后再初始化。':'来电自动开机状态未知；暂不可初始化。';
 return null;
}
function writeUsbS5Prepare(value){
 if(value!==1){setStatus('USB S5 初始化只接受显式值 1；未发送写入','error');return false;}
 if(!usbS5PrepareConfirmation){setStatus('USB 控制接口初始化需要单独的原生确认；未发送写入','error');return false;}
 readProps();
 const reason=usbS5PrepareGuardReason();
 if(reason){setStatus(reason+' 未执行初始化。','error');return false;}
 const result=guardedWrite('usb_s5_prepare',1,'F1ConsoleUsbS5PrepareReady',1,PROP.ac,0,'F1ConsoleUsbS5Configured',0);
 const failure=writerFailure(result,'usb_s5_prepare');
 if(failure){setStatus(failure,'error');return false;}
 readProps();
 const mask=ecMask(),configured=integerValue(props.F1ConsoleUsbS5Configured),usb=integerValue(props.F1ConsoleUsbS5),ac=integerValue(props.F1ConsoleAcAutoPower),capability=capabilityValues('usb_s5');
 if(mask!==15||!cap('usb_s5')||configured!==0||usb!==0||ac!==0||(capability!==null&&(!capability.includes(0)||!capability.includes(1)))){setStatus('USB 控制接口初始化后的能力或权威状态读回不一致；结果未确认，请刷新状态','error');return false;}
 setStatus('USB 控制接口已初始化；USB S5 当前读回为关闭','success');
 return true;
}
function usbS5PrepareOnGuardReason(){
 if(!adminSessionAvailable())return adminSessionReason();
 if(!abi())return abiFailure();
 const reason=props.F1ConsoleUsbS5PrepareOnReason;
 const reasonText={'already-supported':'驱动已支持 USB S5；无需初始化。','usb-not-configured':'USB S5 配置位已关闭，不符合保留开启配置的初始化路径。','telemetry-unavailable':'EC 配置位读回不稳定；暂不可初始化。','ac-state-unknown':'来电自动开机状态未知；暂不可初始化。','ac-unsupported':'驱动未确认来电自动开机状态支持；暂不可初始化。','ac-enabled':'来电自动开机已开启；请先关闭后再初始化。','capability-unavailable':'驱动未声明安全的 USB 控制初始化路径。'};
 if(reason!=='ready')return reasonText[reason]||'驱动未发布可验证的 USB 开启配置初始化就绪原因。';
 const ready=integerValue(props.F1ConsoleUsbS5PrepareOnReady),configured=integerValue(props.F1ConsoleUsbS5Configured),ac=integerValue(props.F1ConsoleAcAutoPower),mask=ecMask();
 if(ready!==1||mask!==14)return '驱动 EC 能力状态与 USB 开启配置初始化就绪标记不一致。';
 if(Object.prototype.hasOwnProperty.call(props,'F1ConsoleUsbS5'))return 'USB S5 权威状态已存在；无需初始化。';
 if(configured!==1)return configured===0?'USB S5 配置位已关闭；暂不可走保留开启配置的路径。':'USB S5 配置位读回未知；暂不可初始化。';
 if(ac!==0)return ac===1?'来电自动开机已开启；请先关闭后再初始化。':'来电自动开机状态未知；暂不可初始化。';
 return null;
}
function writeUsbS5PrepareOn(value){
 if(value!==1){setStatus('USB S5 开启配置初始化只接受显式值 1；未发送写入','error');return false;}
 if(!usbS5PrepareOnConfirmation){setStatus('保留 USB S5 开启配置的初始化需要单独原生确认；未发送写入','error');return false;}
 readProps();
 const reason=usbS5PrepareOnGuardReason();
 if(reason){setStatus(reason+' 未执行初始化。','error');return false;}
 const result=guardedWrite('usb_s5_prepare_on',1,'F1ConsoleUsbS5PrepareOnReady',1,PROP.ac,0,'F1ConsoleUsbS5Configured',1);
 const failure=writerFailure(result,'usb_s5_prepare_on');
 if(failure){setStatus(failure,'error');return false;}
 readProps();
 const mask=ecMask(),configured=integerValue(props.F1ConsoleUsbS5Configured),usb=integerValue(props.F1ConsoleUsbS5),ac=integerValue(props.F1ConsoleAcAutoPower),capability=capabilityValues('usb_s5');
 if(mask!==15||!cap('usb_s5')||configured!==1||usb!==1||ac!==0||(capability!==null&&(!capability.includes(0)||!capability.includes(1)))){setStatus('USB 初始化后能力或 S5 开启配置读回不一致；结果未确认，请检查 EC 配置位','error');return false;}
 setStatus('USB 控制接口已初始化；USB S5 配置读回仍为开启。S5 实际供电状态无法确认','success');
 return true;
}
function osdHelperResult(operation){
 if(operation!=='read'&&operation!=='enable'&&operation!=='disable')throw Error('invalid OSD helper operation');
 let resourcePath='';
 try{resourcePath=String(u(NS.NSProcessInfo.processInfo.environment.objectForKey('F1_CONSOLE_RESOURCES'))||'');}catch(_){}
 if(!resourcePath)throw Error('missing fixed app resource path');
 return String(APP.doShellScript('/bin/bash '+shellQuote(resourcePath+'/osd-marker.sh')+' '+operation,{alteringLineEndings:false})||'').trim();
}
function osdErrorText(result){
 const code=String(result||'').replace(/^error:/,'');
 const messages={arguments:'OSD 标记助手收到无效操作',user:'OSD 设置仅允许当前普通用户会话操作',home:'无法确定当前用户目录',directory:'OSD 标记路径是目录，未移除',symlink:'OSD 标记是符号链接；为避免读取外部路径，操作已拒绝','not-file':'OSD 标记不是普通文件',unreadable:'OSD 标记不可读',read:'读取 OSD 标记失败',invalid:'OSD 标记内容无法识别','directory-symlink':'OSD 配置目录是符号链接，操作已拒绝',create:'无法创建 OSD 配置目录或临时标记',write:'无法原子写入 OSD 标记',remove:'无法安全移除 OSD 标记'};
 return messages[code]||'OSD 标记助手执行失败';
}
function osdState(){
 try{const result=osdHelperResult('read');if(result==='state:on'){osdError='';return true;}if(result==='state:off'){osdError='';return false;}osdError=osdErrorText(result);return null;}
 catch(_){osdError='无法启动 OSD 标记助手';return null;}
}
function persistOSD(on){
 osdError='';
 try{
  const result=osdHelperResult(on?'enable':'disable');
  if(result===(on?'state:on':'state:off'))return true;
  osdError=osdErrorText(result);
  return false;
 }catch(_){osdError='无法启动 OSD 标记助手';return false;}
}
function osd(){return osdState()===true;}
function captureDisplay(){displayId=NS.CGMainDisplayID();try{if(!NS.CGDisplayIsBuiltin||objcBool(NS.CGDisplayIsBuiltin(displayId))!==true)throw Error('external');const curve=readDisplayCurve(displayId);if(validDisplayCurve(curve)){baseline=curve;baselineDisplay=displayId;}else baseline=null;}catch(_){baseline=null;}if(!baseline)setStatus('无法读取内置显示器当前曲线');}
function mainDisplayBuiltin(){try{const id=NS.CGMainDisplayID();return !!NS.CGDisplayIsBuiltin&&objcBool(NS.CGDisplayIsBuiltin(id))===true;}catch(_){return false;}}
function clamp(n,min,max){return Math.max(min,Math.min(max,n));}
function displayDefaults(){return {brightness:0,temperature:0,gamma:0,red:0,green:0,blue:0};}
function gammaChannels(base,mode,values){const input=Array.isArray(base)?base.slice():[];if(input.length!==9)return input;const settings=Object.assign(displayDefaults(),values||{});if(Object.keys(displayDefaults()).some(key=>!Number.isFinite(settings[key])))return input.map(()=>NaN);const warm=clamp(settings.temperature/50,-1,1),brightness=clamp(settings.brightness/50,-1,1),gamma=clamp(settings.gamma/50,-1,1),out=input.slice(),channelNames=['red','green','blue'];[0,1,2].forEach(ch=>{const minIndex=ch*3,maxIndex=minIndex+1,gammaIndex=minIndex+2;const temperatureGain=ch===0?warm:ch===2?-warm:0;const channelGain=clamp(settings[channelNames[ch]]/50,-1,1);const min=Number(input[minIndex]),max=Number(input[maxIndex]),span=max-min;out[minIndex]=min+span*Math.max(0,brightness)*0.24;out[maxIndex]=max+span*Math.min(0,brightness)*0.24;const adjusted=Number(input[gammaIndex])*Math.pow(2,-(gamma+channelGain*0.72+temperatureGain*0.72)*0.7);out[gammaIndex]=Math.max(Number.MIN_VALUE,Math.min(4,adjusted));});return out;}
function validDisplayCurve(curve){return Array.isArray(curve)&&curve.length===9&&curve.every(value=>typeof value==='number'&&Number.isFinite(value))&&[0,3,6].every(i=>curve[i]>=0&&curve[i]<curve[i+1]&&curve[i+1]<=1&&curve[i+2]>0&&curve[i+2]<=4);}
function curveClose(a,b){return validDisplayCurve(a)&&validDisplayCurve(b)&&a.length===b.length&&a.every((v,i)=>Math.abs(v-b[i])<0.0001);}
function readDisplayCurve(id){try{const refs=[Ref(),Ref(),Ref(),Ref(),Ref(),Ref(),Ref(),Ref(),Ref()];if(NS.CGGetDisplayTransferByFormula(id,refs[0],refs[1],refs[2],refs[3],refs[4],refs[5],refs[6],refs[7],refs[8])!==0)return null;return refs.map(x=>x[0]);}catch(_){return null;}}
function applyDisplay(mode,values){
 displayId=NS.CGMainDisplayID();
 try{if(!NS.CGDisplayIsBuiltin||objcBool(NS.CGDisplayIsBuiltin(displayId))!==true){setStatus('当前主屏不是内置显示器');return false;}}catch(_){setStatus('无法确认内置显示器');return false;}
 if(baseline&&baselineDisplay!==displayId){if(ownedDisplay&&!restoreDisplay())return false;baseline=null;ownedCurve=null;}
 if(ownedDisplay&&!curveClose(readDisplayCurve(baselineDisplay),ownedCurve)){ownedDisplay=false;ownedCurve=null;baseline=null;baselineDisplay=0;displayEnabled=false;setStatus('显示色彩曲线已被其他进程更改；已停止调整','error');return false;}
 if(!ownedDisplay){baseline=null;baselineDisplay=0;captureDisplay();}
 if(!baseline)return false;
 const next=gammaChannels(baseline,mode,values);
 if(!validDisplayCurve(next)){setStatus('显示调整超出有效曲线范围','error');return false;}
 try{
  const rc=NS.CGSetDisplayTransferByFormula(displayId,next[0],next[1],next[2],next[3],next[4],next[5],next[6],next[7],next[8]);
  if(rc!==0){const actual=readDisplayCurve(displayId),stillKnown=ownedDisplay?curveClose(actual,ownedCurve):curveClose(actual,baseline);if(!stillKnown){ownedDisplay=false;ownedCurve=null;baseline=null;baselineDisplay=0;displayEnabled=false;}setStatus('显示色彩曲线写入失败；状态未确认','error');return false;}
  const actual=readDisplayCurve(displayId);
  if(!curveClose(actual,next)){ownedDisplay=false;ownedCurve=null;baseline=null;baselineDisplay=0;displayEnabled=false;setStatus('显示曲线写入后读回不一致；未确认应用','error');return false;}
  ownedDisplay=true;ownedCurve=actual.slice();return true;
 }catch(_){setStatus('显示后端不可用','error');return false;}
}
function restoreDisplay(){if(!baseline||!ownedDisplay||!ownedCurve)return false;try{if(!NS.CGDisplayIsBuiltin||objcBool(NS.CGDisplayIsBuiltin(baselineDisplay))!==true)return false;const current=readDisplayCurve(baselineDisplay);if(!curveClose(current,ownedCurve)){ownedDisplay=false;ownedCurve=null;baseline=null;baselineDisplay=0;return false;}const b=baseline,rc=NS.CGSetDisplayTransferByFormula(baselineDisplay,b[0],b[1],b[2],b[3],b[4],b[5],b[6],b[7],b[8]);if(rc!==0||!curveClose(readDisplayCurve(baselineDisplay),b))return false;ownedDisplay=false;ownedCurve=null;baseline=null;baselineDisplay=0;return true;}catch(_){return false;}}
function applySelectedDisplay(mode,values){return applyDisplay(mode,values);}
function resetDisplay(){const wasEnabled=displayEnabled,previousMode=selectedDisplayMode,previousValues=displayValues;selectedDisplayMode=1;displayValues=displayDefaults();if(wasEnabled){if(applySelectedDisplay(selectedDisplayMode,displayValues)){setStatus('显示设置已恢复默认值','success');return true;}selectedDisplayMode=previousMode;displayValues=previousValues;setStatus('恢复显示默认值失败；保留原设置','error');return false;}if(ownedDisplay){if(!restoreDisplay()){selectedDisplayMode=previousMode;displayValues=previousValues;setStatus('无法安全恢复显示器原曲线','error');return false;}}setStatus('显示设置已恢复默认值','success');return true;}
function label(v,t,x,y,w){const l=NS.NSTextField.labelWithString(t);l.frame=NS.NSMakeRect(x,y,w||230,24);v.addSubview(l);return l;}
function familyTag(v,t,x,y,color){const l=label(v,t,x,y,220);l.font=NS.NSFont.boldSystemFontOfSize(11);l.textColor=color;return l;}
function page(t){const v=NS.NSView.alloc.initWithFrame(NS.NSMakeRect(0,0,560,420));const h=label(v,t,24,380,520);h.font=NS.NSFont.boldSystemFontOfSize(20);return v;}
function popup(v,key,title,items,values,y,command,capability){const preferenceOnly=command==='remember_performance'||command==='remember_zen_db';let x=250,width=270;if(preferenceOnly){const family=command==='remember_performance'?'performance':'zen_db',stageKey=family==='performance'?'stagePerformance':'stageZen';performanceStageButton(v,stageKey,family==='performance'?'性能模式':'禅模式',24,y-1,family,family==='performance'?1:0);label(v,'上次选择',250,y,90);x=340;width=180;}else label(v,title,24,y);const p=NS.NSPopUpButton.alloc.initWithFramePullsDown(NS.NSMakeRect(x,y-2,width,28),false);items.forEach(x=>p.addItemWithTitle(x));const remembered=command==='remember_performance'?rememberedProfileValue('performance'):command==='remember_zen_db'?rememberedProfileValue('zen_db'):null,current=preferenceOnly?remembered:num(key,NaN),ix=Number.isFinite(current)?values.indexOf(current):-1;if(ix>=0)p.selectItemAtIndex(ix);else try{p.selectItemAtIndex(-1);}catch(_){}p.tag=Object.keys(controls).length+1;p.target=target;p.action='action:';controls[key]={widget:p,kind:'popup',command,cap:capability,values,preferenceOnly};v.addSubview(p);}
function profileApplyButton(v,key,title,y,command){const b=NS.NSButton.alloc.initWithFrame(NS.NSMakeRect(250,y,120,28));b.title=title;b.tag=Object.keys(controls).length+1;b.target=target;b.action='action:';controls[key]={widget:b,kind:'profileApply',command,hardwareCommand:command==='apply_performance'?'performance':'zen_db'};v.addSubview(b);}
function performanceStageButton(v,key,title,x,y,family,value){const b=NS.NSButton.alloc.initWithFrame(NS.NSMakeRect(x,y,205,26));b.title=title;b.setButtonType(NS.NSRadioButton);b.tag=Object.keys(controls).length+1;b.target=target;b.action='action:';controls[key]={widget:b,kind:'stageFamily',command:'stage_family',family,value};v.addSubview(b);}
function boostTargetButton(v,key,title,x,value){const b=NS.NSButton.alloc.initWithFrame(NS.NSMakeRect(x,67,132,28));b.title=title;b.tag=Object.keys(controls).length+1;b.target=target;b.action='action:';controls[key]={widget:b,kind:'boostTarget',command:'boost',value,hardwareCommand:'boost'};v.addSubview(b);return b;}
function check(v,key,title,y,command,capability){const b=NS.NSButton.alloc.initWithFrame(NS.NSMakeRect(24,y,500,26));b.title=title;b.setButtonType(NS.NSCheckBoxButton);b.state=readbackKnown(command)?(num(key,0)?NS.NSControlStateValueOn:NS.NSControlStateValueOff):(NS.NSControlStateValueMixed||2);b.tag=Object.keys(controls).length+1;b.target=target;b.action='action:';controls[key]={widget:b,kind:'check',command,cap:capability,values:[0,1]};v.addSubview(b);}
function displayPopup(v){label(v,'显示效果',24,280,200);const p=NS.NSPopUpButton.alloc.initWithFramePullsDown(NS.NSMakeRect(250,278,180,28),false);DISPLAY_MODE_LABELS.forEach(x=>p.addItemWithTitle(x));p.selectItemAtIndex(selectedDisplayMode);p.tag=Object.keys(controls).length+1;p.target=target;p.action='action:';controls.displayEffect={widget:p,kind:'popup',command:'display_effect',values:[0,1,2,3,4,5,6,7]};v.addSubview(p);const reset=NS.NSButton.alloc.initWithFrame(NS.NSMakeRect(438,278,100,28));reset.title='恢复默认';reset.tag=Object.keys(controls).length+1;reset.target=target;reset.action='action:';controls.displayReset={widget:reset,kind:'command',command:'display_reset',value:0};v.addSubview(reset);displayControlViews.push(p,reset);}
function displayRangeSlider(v,key,title,y){const caption=label(v,title,24,y,210),x=NS.NSSlider.alloc.initWithFrame(NS.NSMakeRect(250,y,260,22));x.minValue=-50;x.maxValue=50;x.doubleValue=displayValues[key]||0;x.continuous=false;x.tag=Object.keys(controls).length+1;x.target=target;x.action='action:';controls['display_'+key]={widget:x,kind:'slider',command:'display_'+key};v.addSubview(x);displayControlViews.push(caption,x);}
function slider(v,key,title,y,min,max,command,capability){label(v,title,24,y);const x=NS.NSSlider.alloc.initWithFrame(NS.NSMakeRect(250,y,260,22));x.minValue=min;x.maxValue=max;x.doubleValue=num(key,min);x.continuous=false;x.tag=Object.keys(controls).length+1;x.target=target;x.action='action:';controls[key]={widget:x,kind:'slider',command,cap:capability};v.addSubview(x);}
function button(v,title,y){const b=NS.NSButton.alloc.initWithFrame(NS.NSMakeRect(24,y,150,28));b.title=title;b.tag=Object.keys(controls).length+1;b.target=target;b.action='refresh:';v.addSubview(b);}
function prepareOnButton(v){if(integerValue(props.F1ConsoleUsbS5Configured)!==1)return;nativeUsbS5PrepareOnButton=NS.NSButton.alloc.initWithFrame(NS.NSMakeRect(24,74,500,30));nativeUsbS5PrepareOnButton.title='初始化并保留 S5 USB 开启配置';nativeUsbS5PrepareOnButton.target=target;nativeUsbS5PrepareOnButton.action='prepareUsbS5On:';v.addSubview(nativeUsbS5PrepareOnButton);label(v,'固件可能因此在 S5 向 USB 供电；实际供电状态无法确认。',24,42,520);}
function addTab(t,v){const i=NS.NSTabViewItem.alloc.initWithIdentifier(t);i.label=t;i.view=v;tabs.addTabViewItem(i);}
function enabled(){const authorization=adminSessionState(),authorized=authorization==='authorized',displayAvailable=displaySnapshot().available;if(reauthorizeButton)reauthorizeButton.hidden=authorization!=='denied';Object.keys(controls).forEach(k=>{const c=controls[k];if(c.preferenceOnly){c.widget.enabled=true;return;}if(c.kind==='stageFamily'){c.widget.enabled=true;return;}if(c.command==='osd_suppress'){c.widget.enabled=true;return;}if(c.command==='display_enhance'){c.widget.enabled=displayAvailable;return;}if(c.command==='display_effect'||c.command==='display_reset'||c.command.indexOf('display_')===0){c.widget.enabled=displayAvailable&&displayEnabled;c.widget.hidden=!displayEnabled;return;}const hardwareCommand=c.hardwareCommand||c.command,availability=settingAvailability(hardwareCommand);c.widget.enabled=authorized&&availability.available&&availability.enabled&&(c.kind!=='profileApply'||rememberedProfileValue(hardwareCommand)!==null)&&(c.kind!=='boostTarget'||availability.value!==c.value);});if(nativeUsbS5PrepareOnButton)nativeUsbS5PrepareOnButton.enabled=usbS5PrepareOnGuardReason()===null;displayControlViews.forEach(view=>{view.hidden=!displayEnabled;});}
function profileEntryText(){
 const state=props.F1State,entry=props.F1ConsoleProfileEntry;
 if(state==='armed'&&['emptyA0','empty80','empty00'].includes(entry))return '驱动已就绪';
 if(state==='armed'&&entry==='preset')return '驱动已就绪 · 预设档位已读回';
 if(state==='armed')return '驱动已就绪 · 档位类型未确认';
 if(profileModeState()==='preset')return '驱动已就绪 · 预设档位已读回';
 if(coldStartReady())return '驱动状态：精确冷启动捕获已确认';
 return '驱动状态：未知';
}
function profileReadbackText(command){
 const value=integerValue(props[PROP[readbackKey(command)]]),valid=readbackKnown(command);
 if(!valid)return '当前档位：未知';
 return '当前档位：'+(command==='performance'?['Low power','Med power','High power'][value]:value+' dB');
}
function firmwareSavedText(){
 const value=integerValue(props.F1ConsoleFirmwarePowerMode);
 return 'BIOS 模式：'+(value===0?'禅模式':value===1?'性能模式':value===2?'Turbo':value===255?'未设置':'未知');
}
function firmwareFamily(){const value=integerValue(props.F1ConsoleFirmwarePowerMode);return value===0?'zen_db':value===1?'performance':null;}
function sync(){
 Object.keys(controls).forEach(k=>{
  const c=controls[k];
  if(c.command==='osd_suppress'){const state=osdState();c.widget.state=state===null?(NS.NSControlStateValueMixed||2):state?NS.NSControlStateValueOn:NS.NSControlStateValueOff;return;}
  if(c.command==='display_enhance'){c.widget.state=displayEnabled?NS.NSControlStateValueOn:NS.NSControlStateValueOff;return;}
  if(c.command==='display_effect'){try{c.widget.selectItemAtIndex(selectedDisplayMode);}catch(_){ }return;}
  if(c.command==='display_reset'||c.kind==='profileApply'||c.kind==='boostTarget')return;
  if(c.kind==='stageFamily'){const family=nativePerformanceDraftFamily||firmwareFamily(),selected=c.family===family;c.widget.state=selected?NS.NSControlStateValueOn:NS.NSControlStateValueOff;return;}
  if(c.command.indexOf('display_')===0&&Object.prototype.hasOwnProperty.call(displayValues,c.command.slice(8))){c.widget.doubleValue=displayValues[c.command.slice(8)];return;}
  if(c.preferenceOnly){const command=c.command==='remember_performance'?'performance':'zen_db',value=rememberedProfileValue(command),i=value===null?-1:c.values.indexOf(value);try{c.widget.selectItemAtIndex(i);}catch(_){}return;}
  const n=num(k,NaN);
  if(c.kind==='popup'&&c.values){const i=Number.isFinite(n)?c.values.indexOf(n):-1;try{c.widget.selectItemAtIndex(i);}catch(_){}}
  else if(c.kind==='slider'){if(Number.isFinite(n))c.widget.doubleValue=n;}
  else if(c.kind==='check'){c.widget.state=Number.isFinite(n)?(n?NS.NSControlStateValueOn:NS.NSControlStateValueOff):(NS.NSControlStateValueMixed||2);}
 });
 displayControlViews.forEach(view=>{view.hidden=!displayEnabled;});
 if(profileEntryLabel)profileEntryLabel.stringValue=profileEntryText();
 if(profilePerformanceLabel)profilePerformanceLabel.stringValue=profileReadbackText('performance');
 if(profileZenLabel)profileZenLabel.stringValue=profileReadbackText('zen_db');
 if(firmwareSavedLabel)firmwareSavedLabel.stringValue=firmwareSavedText();
 if(boostStateLabel){const value=readbackKnown('boost')?num('boost',NaN):NaN;boostStateLabel.stringValue='强冷：'+(value===1?'已开启':value===0?'已关闭':'未知');}
}
function driverStatusText(){if(registryState==='disconnected')return '驱动 ABI：未连接    状态：未知';if(registryState==='ambiguous')return '驱动 ABI：服务重复    状态：未知';if(registryState!=='connected')return '驱动 ABI：不可读    状态：未知';const version=integerValue(val('F1ConsoleVersion',null)),state=val('F1State','未知');return '驱动 ABI：'+(version===null?'未发布':String(version))+'    状态：'+(typeof state==='string'?state:'未知');}
const METRIC_TTLS={model:300000,cpu:300000,cpuCount:300000,memoryTotal:60000,vm:5000,load:5000,storage:15000,battery:5000,diskInfo:300000,diskInfoFallback:300000};
let metricCache={},systemMetrics={os:null,model:null,cpu:null,cpuCount:null,load:null,memory:{totalBytes:null,usedBytes:null,percent:null},storage:{totalBytes:null,freeBytes:null,model:null,interface:null},power:null,battery:{percent:null,charging:null,powerSource:null,timeRemaining:null,timeToFull:null},monitor:{name:null,internal:null}};
 let consoleResourceRoot=null,consoleIndexURL=null,consoleWebView=null,consoleVisualEffect=null,consolePageReady=false,nativeUsbS5PrepareOnButton=null;
function cachedShellMetric(key,command){const now=Date.now(),cached=metricCache[key],ttl=METRIC_TTLS[key]||5000;if(cached&&now-cached.at<ttl)return cached.value;let value=null;try{value=String(APP.doShellScript(command,{alteringLineEndings:false})||'').trim()||null;}catch(_){}metricCache[key]={at:now,value};return value;}
function finiteInteger(raw){if(raw===null||raw===undefined)return null;if(typeof raw==='string'){const text=raw.trim();if(!/^\d+$/.test(text))return null;raw=text;}const n=typeof raw==='number'?raw:Number(raw);return Number.isSafeInteger(n)&&n>=0?n:null;}
function volumeCapacity(url,key){try{const value=Ref(),error=Ref(),ok=objcBool(url.getResourceValueForKeyError(value,s(key),error));return ok===true?finiteInteger(u(value[0])):null;}catch(_){return null;}}
function volumeStorage(){try{const url=NS.NSURL.fileURLWithPath(s('/')),totalBytes=volumeCapacity(url,'NSURLVolumeTotalCapacityKey');let freeBytes=volumeCapacity(url,'NSURLVolumeAvailableCapacityForImportantUsageKey');if(freeBytes===null)freeBytes=volumeCapacity(url,'NSURLVolumeAvailableCapacityKey');return {totalBytes,freeBytes};}catch(_){return {totalBytes:null,freeBytes:null};}}
function dfStorage(raw){if(!raw)return {totalBytes:null,freeBytes:null};const rows=String(raw).split(/[\r\n]+/).filter(Boolean),row=rows.length>1?rows[rows.length-1].trim().split(/\s+/):[];if(row.length<4)return {totalBytes:null,freeBytes:null};const blocks=finiteInteger(row[1]),available=finiteInteger(row[3]);return {totalBytes:blocks!==null&&blocks<=Number.MAX_SAFE_INTEGER/1024?blocks*1024:null,freeBytes:available!==null&&available<=Number.MAX_SAFE_INTEGER/1024?available*1024:null};}
function batteryMetrics(raw){const out={percent:null,charging:null,powerSource:null,timeRemaining:null,timeToFull:null};if(!raw)return out;const source=/Now drawing from ['"]([^'\"]+)['"]/i.exec(raw),percent=/\b(\d{1,3})%/.exec(raw),remaining=/\b(\d{1,2}:\d{2}) remaining\b/i.exec(raw),toFull=/\b(\d{1,2}:\d{2}) to full\b/i.exec(raw);if(source)out.powerSource=source[1];if(percent){const n=Number(percent[1]);if(n<=100)out.percent=n;}if(/\bdischarging\b|\bnot charging\b|\bcharged\b/i.test(raw))out.charging=false;else if(/\bcharging\b/i.test(raw))out.charging=true;if(remaining){if(out.charging===true&&/\bAC\s+Power\b/i.test(raw))out.timeToFull=remaining[1];else out.timeRemaining=remaining[1];}if(toFull)out.timeToFull=toFull[1];return out;}
function readSystemMetrics(){const p=NS.NSProcessInfo.processInfo;systemMetrics.os=String(u(p.operatingSystemVersionString)||'').trim()||null;systemMetrics.model=cachedShellMetric('model','/usr/sbin/sysctl -n hw.model');systemMetrics.cpu=cachedShellMetric('cpu','/usr/sbin/sysctl -n machdep.cpu.brand_string');systemMetrics.cpuCount=finiteInteger(cachedShellMetric('cpuCount','/usr/sbin/sysctl -n hw.logicalcpu'));systemMetrics.load=cachedShellMetric('load','/usr/sbin/sysctl -n vm.loadavg');
 const total=finiteInteger(cachedShellMetric('memoryTotal','/usr/sbin/sysctl -n hw.memsize'));const vm=cachedShellMetric('vm','/usr/bin/vm_stat');let pageSize=null,freePages=null,inactivePages=null;if(vm){const page=/page size of (\d+) bytes/i.exec(vm),free=/Pages free:\s*([\d.]+)/i.exec(vm),inactive=/Pages inactive:\s*([\d.]+)/i.exec(vm);if(page)pageSize=finiteInteger(page[1]);if(free)freePages=finiteInteger(free[1].replace(/\./g,''));if(inactive)inactivePages=finiteInteger(inactive[1].replace(/\./g,''));}let used=null,percent=null;if(total!==null&&total>0&&pageSize!==null&&freePages!==null&&inactivePages!==null){used=Math.max(0,total-Math.min(total,(freePages+inactivePages)*pageSize));percent=Math.round(used/total*1000)/10;}systemMetrics.memory={totalBytes:total,usedBytes:used,percent};
 const volume=volumeStorage();let totalBytes=volume.totalBytes,freeBytes=volume.freeBytes;if(totalBytes===null||freeBytes===null){const fallback=dfStorage(cachedShellMetric('storage','/bin/df -k /'));if(totalBytes===null)totalBytes=fallback.totalBytes;if(freeBytes===null)freeBytes=fallback.freeBytes;}systemMetrics.storage={totalBytes,freeBytes,model:systemMetrics.storage.model||null,interface:systemMetrics.storage.interface||null};
 const battery=cachedShellMetric('battery','/usr/bin/pmset -g batt');systemMetrics.power=battery?battery.replace(/[\r\n]+/g,' ').trim():null;systemMetrics.battery=batteryMetrics(battery);try{const id=NS.CGMainDisplayID(),internal=objcBool(NS.CGDisplayIsBuiltin(id));systemMetrics.monitor={name:internal===true?'内置显示器':internal===false?'外接显示器':null,internal};}catch(_){systemMetrics.monitor={name:null,internal:null};}}
function readDiskDetails(){let model=null,deviceInterface=null;const nvme=cachedShellMetric('diskInfo','/usr/sbin/system_profiler SPNVMeDataType -json');if(nvme){try{const parsed=JSON.parse(nvme),items=Array.isArray(parsed.SPNVMeDataType)?parsed.SPNVMeDataType:[];for(const item of items){if(!item||typeof item!=='object')continue;const key=Object.keys(item).find(k=>/model/i.test(k)&&!/serial/i.test(k)&&typeof item[k]==='string'&&item[k].trim());if(key){model=item[key].trim();deviceInterface='NVMe';break;}}}catch(_){}}
 if(!model){const raw=cachedShellMetric('diskInfoFallback','/usr/sbin/diskutil info -plist /');if(raw){try{const data=s(raw).dataUsingEncoding(NS.NSUTF8StringEncoding),format=Ref(),error=Ref(),plist=NS.NSPropertyListSerialization.propertyListWithDataOptionsFormatError(data,0,format,error),row=plist?(ObjC.deepUnwrap?ObjC.deepUnwrap(plist):deep(plist)):null;if(row&&typeof row==='object'){const candidate=row.DeviceModel||row.MediaName||row.Model;model=typeof candidate==='string'&&candidate.trim()?candidate.trim():null;const bus=row.BusProtocol||row.Protocol;deviceInterface=typeof bus==='string'&&bus.trim()?bus.trim():null;}}catch(_){}}}
 systemMetrics.storage.model=model;systemMetrics.storage.interface=deviceInterface;}
function oemFanSnapshot(){
 const rawStatus=props.F1ConsoleOEMSampleStatus,status=['sampling','sampled','unavailable','sleeping'].includes(rawStatus)?rawStatus:'unknown',sampled=status==='sampled';
 const snapshot=sampled&&typeof props.F1ConsoleOEMSnapshotRaw==='string'&&/^[0-9a-fA-F]{120}$/.test(props.F1ConsoleOEMSnapshotRaw)?props.F1ConsoleOEMSnapshotRaw.toLowerCase():null;
 const bytes=snapshot?snapshot.match(/.{2}/g).map(value=>parseInt(value,16)):null;
 const profile=bytes?bytes.slice(0,51).map(value=>value.toString(16).padStart(2,'0')).join(''):null;
 const publishedProfile=typeof props.F1ConsoleOEMProfileRaw==='string'&&/^[0-9a-fA-F]{102}$/.test(props.F1ConsoleOEMProfileRaw)?props.F1ConsoleOEMProfileRaw.toLowerCase():null;
 const curveMatch=sampled&&profile&&publishedProfile===profile&&['gaming','office','performance-low','performance-medium','zen-20','zen-40','no-match'].includes(props.F1ConsoleOEMCurveMatch)?props.F1ConsoleOEMCurveMatch:null;
 const rpm=(high,low)=>bytes?(bytes[high]<<8)|bytes[low]:null;
 return {sampleStatus:status,snapshotRaw:snapshot,profileRaw:profile,curveMatch,selector:bytes?(bytes[0]&0xbf):null,selectorRaw:bytes?bytes[0]:null,pl1:bytes?bytes[1]:null,pl2:bytes?bytes[2]:null,controlGate:bytes?bytes[51]:null,protectionControl:bytes?bytes[52]:null,tableControl:bytes?bytes[53]:null,tableEnabled:bytes?(bytes[53]&0x04?1:0):null,fanAlert:bytes?((bytes[51]>>5)&1):null,cpuFanDuty:bytes?Math.floor(bytes[54]/2):null,gpuFanDuty:bytes?Math.floor(bytes[55]/2):null,cpuFanRpm:rpm(56,57),gpuFanRpm:rpm(58,59)};
}
function driverSnapshot(){const version=integerValue(val('F1ConsoleVersion',null)),state=val('F1State',null),hardware=val('F1ConsoleHardwareCapabilities',null),capabilities=val('F1ConsoleCapabilities',null),authorization=adminSessionState(),prepareReady=integerValue(props.F1ConsoleUsbS5PrepareReady),prepareReason=props.F1ConsoleUsbS5PrepareReason,prepareOnReady=integerValue(props.F1ConsoleUsbS5PrepareOnReady),prepareOnReason=props.F1ConsoleUsbS5PrepareOnReason,presetRequest=integerValue(props.F1ConsolePresetRequest),presetTarget=integerValue(props.F1ConsolePresetTarget),firmwarePowerMode=integerValue(props.F1ConsoleFirmwarePowerMode),coldStart=integerValue(props.F1ConsoleColdStart),fanProtectionRecovery=['idle','attempted','refused','readback-failed','verified'].includes(props.F1ConsoleFanProtectionRecovery)?props.F1ConsoleFanProtectionRecovery:null;return {availability:registryState,version,state:typeof state==='string'?state:null,profileEntry:profileModeState(),coldStartReady:coldStartReady(),presetStatus:typeof props.F1ConsolePresetStatus==='string'?props.F1ConsolePresetStatus:null,presetTarget,presetRequest,telemetryStatus:typeof props.F1ConsoleTelemetryStatus==='string'?props.F1ConsoleTelemetryStatus:null,firmwarePowerMode:[0,1,2].includes(firmwarePowerMode)?firmwarePowerMode:null,firmwarePowerModeRaw:[0,1,2,255].includes(firmwarePowerMode)?firmwarePowerMode:null,firmwarePowerModeReadStatus:typeof props.F1ConsoleFirmwarePowerModeReadStatus==='string'?props.F1ConsoleFirmwarePowerModeReadStatus:null,fanProtectionRecovery,oemFan:oemFanSnapshot(),usbS5Support:cap('usb_s5'),usbS5ReadbackKnown:readbackKnown('usb_s5'),usbS5PrepareReady:prepareReady===0||prepareReady===1?prepareReady:null,usbS5PrepareReason:typeof prepareReason==='string'?prepareReason:null,usbS5PrepareOnReady:prepareOnReady===0||prepareOnReady===1?prepareOnReady:null,usbS5PrepareOnReason:typeof prepareOnReason==='string'?prepareOnReason:null,abi:abi(),authorization:{state:authorization,available:authorization==='authorized'},hardwareCapabilities:typeof hardware==='string'&&hardware!=='unavailable'?hardware:null,capabilities:typeof capabilities==='string'&&capabilities.trim()?capabilities:null};}
function settingSnapshot(command){const availability=settingAvailability(command),local=!!LOCAL_COMMANDS[command],authorized=local||adminSessionAvailable(),reason=authorized?(availability.reason||availability.blockedReason||null):adminSessionReason(),snapshot={value:availability.value,available:availability.available&&authorized,requestable:availability.requestable===true&&authorized,enabled:availability.enabled&&authorized,reason,enableBlocked:availability.enableBlocked,blockedReason:availability.blockedReason,supportedValues:availability.supportedValues};if(command==='performance'||command==='zen_db')snapshot.rememberedValue=rememberedProfileValue(command);if(command==='usb_s5'){const configured=integerValue(props.F1ConsoleUsbS5Configured);snapshot.configured=configured===0||configured===1?configured:null;}return snapshot;}
function displaySnapshot(){const available=mainDisplayBuiltin(),hasCurveAPI=typeof NS.CGGetDisplayTransferByFormula==='function'&&typeof NS.CGSetDisplayTransferByFormula==='function';let reason=!available?'无法确认内置主显示器':!hasCurveAPI?'显示曲线 API 不可用':null;if(!reason&&!validDisplayCurve(readDisplayCurve(NS.CGMainDisplayID())))reason='无法读取有效的内置显示器色彩曲线';return {enabled:displayEnabled,mode:selectedDisplayMode,available:!reason,reason,values:displayValues,supported:{brightness:true,temperature:true,gamma:true,red:true,blue:true,green:true},supportedValues:[0,1,2,3,4,5,6,7]};}
function statusSnapshot(){try{if(typeof getStatus==='function')return getStatus();}catch(_){}return {text:statusLabel?String(statusLabel.stringValue):'就绪',kind:'info'};}
function consoleModel(){const settings={};for(const command of ['performance','zen_db','boost','usb_s5','typec_port','touchpad_hotkey','ac_auto_power','keyboard_backlight','keyboard_power','backlight_idle','battery_health'])settings[command]=settingSnapshot(command);const osd=osdState();settings.osd_suppress={value:osd===null?null:osd?1:0,available:true,enabled:true,reason:osd===null?osdError||'OSD 状态未知':null,enableBlocked:false,blockedReason:null,supportedValues:[0,1]};settings.display=displaySnapshot();return {status:statusSnapshot(),system:systemMetrics,driver:driverSnapshot(),notifications:noticeModel(),diagnostics:diagnosticModel(),settings};}
function renderConsole(){if(!consoleWebView||!consolePageReady)return;try{const json=JSON.stringify(consoleModel()).replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029'),literal=JSON.stringify(json);consoleWebView.evaluateJavaScriptCompletionHandler('window.F1ConsoleRender(JSON.parse('+literal+'))',null);}catch(_) {}}
function metrics(){if(stateLabel)stateLabel.stringValue=driverStatusText();readSystemMetrics();renderConsole();}
const noticeStates={
 checking:'正在检查',installing:'正在安装',updating:'正在更新或修复',removing:'正在卸载',
 current:'已安装，版本匹配',disabled:'未安装，自动安装已关闭',error:'操作未完成，请重试'
};
let noticeState='checking',noticeTask=null,noticeLabel=null,noticeInstallButton=null,noticeRemoveButton=null;
function noticeModel(){
 const busy=['checking','installing','updating','removing'].includes(noticeState);
 return {text:noticeStates[noticeState],installTitle:noticeState==='disabled'?'安装':'重新安装',canInstall:!busy,canRemove:!busy&&noticeState!=='disabled'};
}
function showNoticeState(state){
 noticeState=state;
 if(noticeLabel){const model=noticeModel();noticeLabel.stringValue='通知助手：'+model.text;noticeInstallButton.title=model.installTitle;noticeInstallButton.enabled=model.canInstall;noticeRemoveButton.enabled=model.canRemove;}
 renderConsole();
}
function startNoticeTask(flag,state){
 if(noticeTask||!['--app-state','--app-install','--app-reinstall','--uninstall'].includes(flag))return;
 try{
  const root=consoleResourcePath();if(!root)throw Error('missing resources');
  const task=NS.NSTask.alloc.init;
  task.executableURL=NS.NSURL.fileURLWithPath(s('/bin/bash'));
  task.arguments=['--',root+'/Notifications/Install-Notifications.command',flag];
  task.standardOutput=task.standardError=NS.NSFileHandle.fileHandleWithNullDevice;
  if(objcBool(task.launchAndReturnError(null))!==true)throw Error('launch failed');
  noticeTask={task,flag};showNoticeState(state);
 }catch(_){showNoticeState('error');}
}
function finishNoticeTask(){
 if(!noticeTask)return;
 try{
  const {task,flag}=noticeTask;if(objcBool(task.isRunning)!==false)return;
  const code=Number(task.terminationStatus);noticeTask=null;
  if(code===12){showNoticeState('disabled');return;}
  if(flag==='--app-state'&&(code===10||code===11)){
   if(code===10){
    const defaults=profileDefaults(),key=s('NoticeFirstInstallShown');
    if(u(defaults.objectForKey(key))!==1){
     APP.displayAlert('安装通知助手',{message:'通知助手用于显示 Fn 快捷键浮层，只安装到当前账户。可以在「设备信息 → 系统信息」中卸载。'});
     defaults.setObjectForKey(NS.NSNumber.numberWithInteger(1),key);defaults.synchronize;
    }
   }
   startNoticeTask('--app-install',code===10?'installing':'updating');return;
  }
  showNoticeState(code!==0?'error':flag==='--uninstall'?'disabled':'current');
 }catch(_){noticeTask=null;showNoticeState('error');}
}
function manageNotice(key){
 const model=noticeModel();
 if(key==='notice_install'&&model.canInstall)startNoticeTask('--app-reinstall','installing');
 if(key==='notice_remove'&&model.canRemove)startNoticeTask('--uninstall','removing');
}
const DIAGNOSTICS={
 diag_status:['驱动状态','Diagnostics/Check-Console-Status.command'],
 diag_route:['按键路由','Diagnostics/Check-Key-Route.command'],
 diag_f5:['Fn+F5 切档','Notifications/Install-Notifications.command','--check'],
 diag_f4:['Fn+F4 强冷','Notifications/Install-Notifications.command','--check-fan'],
 diag_pad:['触控板双击','Notifications/Install-Notifications.command','--check-pad']
};
const diagLimit=128*1024;
let diagJob=null,diagText='',diagStatus='未运行',diagNative=null;
function diagnosticModel(){return {busy:!!diagJob,text:diagText,status:diagStatus};}
function publishDiagnostic(){
 if(diagNative){
  diagNative.status.stringValue=diagStatus;diagNative.run.enabled=!diagJob;diagNative.stop.enabled=!!diagJob;diagNative.copy.enabled=!!diagText;
  if(String(u(diagNative.output.string))!==diagText){diagNative.output.string=diagText;diagNative.output.scrollRangeToVisible(NS.NSMakeRange(diagText.length,0));}
 }
 if(consoleWebView&&consolePageReady){
  const literal=JSON.stringify(diagnosticModel()).replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  consoleWebView.evaluateJavaScriptCompletionHandler('window.F1ConsoleDiagnostics('+literal+')',null);
 }
}
function endDiagnostic(status,terminate){
 const job=diagJob;diagJob=null;
 if(job){
  try{NS.NSNotificationCenter.defaultCenter.removeObserverNameObject(target,NS.NSFileHandleReadCompletionNotification,job.reader);}catch(_){}
  try{if(terminate&&objcBool(job.task.isRunning)===true)job.task.terminate;}catch(_){}
  try{job.reader.closeFile;}catch(_){}
 }
 diagStatus=status;publishDiagnostic();
}
function startDiagnostic(key){
 if(diagJob||!Object.prototype.hasOwnProperty.call(DIAGNOSTICS,key))return;
 const [title,script,flag]=DIAGNOSTICS[key];
 diagText='';diagStatus=title+'：正在检查';
 try{
  const root=consoleResourcePath();if(!root)throw Error('缺少 App 资源');
  const task=NS.NSTask.alloc.init,pipe=NS.NSPipe.pipe,reader=pipe.fileHandleForReading;
  task.executableURL=NS.NSURL.fileURLWithPath(s('/bin/bash'));
  task.arguments=['--',root+'/'+script].concat(flag?[flag]:[]);
  task.standardOutput=pipe;task.standardError=pipe;task.standardInput=NS.NSFileHandle.fileHandleWithNullDevice;
  diagJob={task,reader,buffer:NS.NSMutableData.data,title,eof:false};
  NS.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject(target,'diagnosticOutput:',NS.NSFileHandleReadCompletionNotification,reader);
  if(objcBool(task.launchAndReturnError(null))!==true)throw Error('无法启动脚本');
  reader.readInBackgroundAndNotify;publishDiagnostic();
 }catch(_){endDiagnostic(title+'：启动失败',true);}
}
function finishDiagnostic(){
 const job=diagJob;
 if(job&&job.eof&&objcBool(job.task.isRunning)===false){
  const code=Number(job.task.terminationStatus);
  endDiagnostic(job.title+(code===0?'：已完成':'：失败（退出码 '+code+'）'),false);
 }
}
function receiveDiagnostic(note){
 const job=diagJob;if(!job||!objcBool(job.reader.isEqual(note.object)))return;
 try{
  const info=note.userInfo,data=info.objectForKey(NS.NSFileHandleNotificationDataItem);
  if(Number(u(info.objectForKey(s('NSFileHandleError'))))>0)throw Error('read error');
  if(!Number(data.length)){job.eof=true;finishDiagnostic();return;}
  if(Number(job.buffer.length)+Number(data.length)>diagLimit){endDiagnostic(job.title+'：报告达到大小上限，已停止',true);return;}
  // Decode the accumulated bytes: a multibyte character can span two pipe reads.
  job.buffer.appendData(data);
  const decoded=u(NS.NSString.alloc.initWithDataEncoding(job.buffer,NS.NSUTF8StringEncoding));
  if(typeof decoded==='string')diagText=decoded.split(String(u(NS.NSHomeDirectory()))+'/').join('~/');
  job.reader.readInBackgroundAndNotify;
  publishDiagnostic();
 }catch(_){endDiagnostic(job.title+'：读取报告失败',true);}
}
function diagnosticAction(key){
 if(key==='diag_copy'){
  if(!diagText)return;
  try{const board=NS.NSPasteboard.generalPasteboard;board.clearContents;
   if(!objcBool(board.setStringForType(s(diagText),NS.NSPasteboardTypeString)))throw Error();
   setStatus('诊断报告已复制','success');
  }catch(_){setStatus('复制诊断报告失败','error');}
  renderConsole();return;
 }
 if(key==='diag_stop'){if(diagJob)endDiagnostic(diagJob.title+'：已停止',true);return;}
 startDiagnostic(key);
}
function poll(){finishDiagnostic();finishNoticeTask();readProps();sync();enabled();metrics();}
function standardAdditionsErrorNumber(error){
 for(const candidate of [error&&error.number,error&&error.errorNumber]){
  if(typeof candidate==='number'&&Number.isSafeInteger(candidate))return candidate;
  try{const value=u(candidate);if(typeof value==='number'&&Number.isSafeInteger(value))return value;if(typeof value==='string'&&/^-?\d+$/.test(value))return Number(value);}catch(_){}
 }
 return null;
}
function requestUsbS5PrepareConfirmation(onPath=false){
 readProps();
 const reason=onPath?usbS5PrepareOnGuardReason():usbS5PrepareGuardReason();
 if(reason){setStatus(reason+' 未执行初始化。','error');return false;}
 const acceptButton=onPath?'初始化并允许 S5 USB 供电':'初始化接口',cancelButton='取消';
 const message=onPath?'当前 EC 配置位 0x767[4]=1。此操作会保留该配置，并初始化 USB 控制接口；固件可能因此在 S5 向 USB 供电。供电能力和实际供电状态无法确认。':'此操作只初始化驱动的 USB 控制接口，不会切换 USB S5 当前开关。初始化后，如之后启用 USB S5，关机待机供电可能生效。';
 try{
  const response=APP.displayDialog(message,{withTitle:UI_NAME,buttons:[acceptButton,cancelButton],defaultButton:cancelButton,cancelButton:cancelButton});
  const selected=response&&response.buttonReturned;
  const button=selected===null||selected===undefined?null:String(u(selected));
  if(button===cancelButton){setStatus('已取消 USB 控制接口初始化；未发送写入','info');return false;}
  if(button!==acceptButton){setStatus('无法确认 USB 控制接口初始化选择；未发送写入','error');return false;}
 }catch(error){
  if(standardAdditionsErrorNumber(error)===-128){setStatus('已取消 USB 控制接口初始化；未发送写入','info');return false;}
  setStatus('无法显示原生确认窗口；未发送 USB 控制初始化命令','error');return false;
 }
 if(onPath){usbS5PrepareOnConfirmation=true;try{return dispatchCommand('usb_s5_prepare_on',1);}finally{usbS5PrepareOnConfirmation=false;}}
 usbS5PrepareConfirmation=true;
 try{return dispatchCommand('usb_s5_prepare',1);}
 finally{usbS5PrepareConfirmation=false;}
}
function dispatchCommand(command,value){if(command==='stage_family'){if(value!==0&&value!==1)return false;nativePerformanceDraftFamily=value===0?'zen_db':'performance';setStatus(value===0?'已选禅模式，尚未应用':'已选性能模式，尚未应用','info');sync();return true;}if(command==='usb_s5_prepare'||command==='usb_s5_prepare_on')return write(command,value);if(command==='remember_performance')return rememberProfile('performance',value);if(command==='remember_zen_db')return rememberProfile('zen_db',value);if(command==='apply_performance'||command==='apply_zen_db'){const profile=command==='apply_performance'?'performance':'zen_db',remembered=rememberedProfileValue(profile);if(remembered===null){setStatus('请先选择一个有效档位','error');return false;}nativePerformanceDraftFamily=profile;const ok=write(profile,remembered);if(ok){const expected=profile==='performance'?1:0,readback=integerValue(props[PROP[readbackKey(profile)]]);if(integerValue(props.F1ConsoleFirmwarePowerMode)===expected&&readback===remembered)nativePerformanceDraftFamily=null;}return ok;}if(command==='performance'||command==='zen_db'){setStatus('先选档位，再点应用；未发送写入','error');return false;}if(command==='display_reset')return resetDisplay();
 if(command==='display_enhance'){if(value===1){const ok=mainDisplayBuiltin()&&applySelectedDisplay(selectedDisplayMode,displayValues);if(ok){displayEnabled=true;setStatus('色彩增强已应用到内置显示器','success');}else{displayEnabled=false;setStatus('无法安全应用到内置显示器；色彩增强保持关闭','error');}}else{const hadOwned=ownedDisplay;displayEnabled=false;const restored=!hadOwned||restoreDisplay();setStatus(restored?'色彩增强已关闭':'无法安全恢复显示曲线；未确认关闭',restored?'success':'error');sync();return restored;}sync();return displayEnabled;}
 if(command==='display_effect'){const previousMode=selectedDisplayMode,previousValues=displayValues;selectedDisplayMode=value;if(value!==0)displayValues=Object.assign(displayDefaults(),DISPLAY_PRESETS[value]||{});const ok=!displayEnabled||applySelectedDisplay(value,displayValues);if(ok)setStatus('显示设置已应用','success');else{selectedDisplayMode=previousMode;displayValues=previousValues;setStatus('显示设置应用失败；已保留原设置','error');}sync();return ok;}
 if(command.indexOf('display_')===0&&Object.prototype.hasOwnProperty.call(displayValues,command.slice(8))){if(!displayEnabled)return false;const key=command.slice(8),previous=displayValues[key],previousMode=selectedDisplayMode;displayValues=Object.assign({},displayValues,{[key]:value});selectedDisplayMode=0;const ok=applySelectedDisplay(selectedDisplayMode,displayValues);if(ok)setStatus('显示调整已应用','success');else{displayValues[key]=previous;selectedDisplayMode=previousMode;}sync();return ok;}
 if(command==='osd_suppress'){const ok=persistOSD(value===1),failure=osdError;sync();setStatus(ok?(value?'OSD 已抑制，Fn 仍有效':'OSD 已恢复'):'OSD 状态写入失败：'+failure,ok?'success':'error');return ok;}
 const ok=write(command,value);if(!ok){readProps();sync();enabled();}return ok;}
function localPath(path){try{return String(u(path)||'');}catch(_){return '';}}
function localFileURL(url){try{return !!url&&objcBool(url.isFileURL)===true&&localPath(url.path)===localPath(consoleIndexURL.path);}catch(_){return false;}}
function committedLocalPage(){try{return !!consoleWebView&&!!consoleIndexURL&&localFileURL(consoleWebView.URL);}catch(_){return false;}}
function mainFrameLocalMessage(message){try{const frame=message.frameInfo;if(!frame||objcBool(frame.isMainFrame)!==true)return false;const request=frame.request,url=request&&request.URL;return localFileURL(url)&&committedLocalPage();}catch(_){return false;}}
const BRIDGE_KEYS=new Set([...Object.keys(RULES).filter(key=>key!=='performance'&&key!=='zen_db'&&key!=='usb_s5_prepare'&&key!=='usb_s5_prepare_on'),...DISPLAY_RANGE_COMMANDS,'remember_performance','remember_zen_db','apply_performance','apply_zen_db','confirm_usb_s5_prepare','confirm_usb_s5_prepare_on','display_reset','refresh','device_info']);
function handleBridgeMessage(message){try{if(!mainFrameLocalMessage(message))return;const body=deep(message.body);if(!body||typeof body!=='object'||Array.isArray(body))return;const keys=Object.keys(body);if(keys.length!==2||!Object.prototype.hasOwnProperty.call(body,'key')||!Object.prototype.hasOwnProperty.call(body,'value')||typeof body.key!=='string')return;
 if(body.key==='notice_install'||body.key==='notice_remove'){if(body.value===0)manageNotice(body.key);return;}
 if(body.key.startsWith('diag_')){if(body.value===0)diagnosticAction(body.key);return;}
 if(body.key==='ready'&&body.value===null){consolePageReady=true;renderConsole();return;}if(body.key==='refresh'&&body.value===0){poll();return;}if(body.key==='device_info'&&body.value===0){readDiskDetails();renderConsole();return;}if(body.key==='authorize'&&body.value===0){reauthorizeExplicitly();renderConsole();return;}if(body.key==='confirm_usb_s5_prepare'||body.key==='confirm_usb_s5_prepare_on'){if(body.value!==0)return;requestUsbS5PrepareConfirmation(body.key==='confirm_usb_s5_prepare_on');sync();enabled();renderConsole();return;}if(!BRIDGE_KEYS.has(body.key)||typeof body.value!=='number'||!Number.isSafeInteger(body.value))return;if(body.key==='remember_performance'&&!validRememberedProfileValue('performance',body.value))return;if(body.key==='remember_zen_db'&&!validRememberedProfileValue('zen_db',body.value))return;if((body.key==='apply_performance'||body.key==='apply_zen_db')&&body.value!==0)return;if(DISPLAY_RANGE_COMMANDS.has(body.key)){if(body.value < -50 || body.value > 50)return;}else if(body.key==='display_reset'){if(body.value!==0)return;}else if(!['remember_performance','remember_zen_db','apply_performance','apply_zen_db'].includes(body.key)){const rule=RULES[body.key];if(!rule||body.value<rule[0]||body.value>rule[1])return;}dispatchCommand(body.key,body.value);sync();enabled();renderConsole();}catch(_){}}
function consoleResourcePath(){try{return String(u(NS.NSProcessInfo.processInfo.environment.objectForKey(s('F1_CONSOLE_RESOURCES')))||'').trim();}catch(_){return '';}}
function configureConsoleWebView(root){consoleResourceRoot=consoleResourcePath();if(!consoleResourceRoot)throw Error('F1_CONSOLE_RESOURCES is unavailable');consoleIndexURL=NS.NSURL.fileURLWithPath(s(consoleResourceRoot+'/console/index.html'));
 const effect=NS.NSVisualEffectView.alloc.initWithFrame(root.bounds);effect.material=NS.NSVisualEffectMaterialUnderWindowBackground;effect.blendingMode=NS.NSVisualEffectBlendingModeBehindWindow;effect.state=NS.NSVisualEffectStateFollowsWindowActiveState;effect.autoresizingMask=NS.NSViewWidthSizable|NS.NSViewHeightSizable;root.addSubview(effect);consoleVisualEffect=effect;
 const configuration=NS.WKWebViewConfiguration.alloc.init;configuration.preferences.javaScriptCanOpenWindowsAutomatically=false;configuration.userContentController.addScriptMessageHandlerName(target,s('f1'));consoleWebView=NS.WKWebView.alloc.initWithFrameConfiguration(root.bounds,configuration);consoleWebView.navigationDelegate=target;consoleWebView.UIDelegate=target;try{consoleWebView.setValueForKey(NS.NSNumber.numberWithBool(false),'drawsBackground');}catch(_){}try{if(consoleWebView.respondsToSelector(s('setUnderPageBackgroundColor:')))consoleWebView.underPageBackgroundColor=NS.NSColor.clearColor;}catch(_){}consoleWebView.autoresizingMask=NS.NSViewWidthSizable|NS.NSViewHeightSizable;root.addSubview(consoleWebView);const consoleDirectoryURL=NS.NSURL.fileURLWithPath(s(consoleResourceRoot+'/console'));consoleWebView.loadFileURLAllowingReadAccessToURL(consoleIndexURL,consoleDirectoryURL);
 try{const icon=NS.NSImage.alloc.initWithContentsOfFile(s(consoleResourceRoot+'/F1Console.icns'));if(icon)NSApp.applicationIconImage=icon;}catch(_){} }
const targetMethods={
 'action:':{types:['void',['id']],implementation:function(sender){
  const c=Object.keys(controls).map(k=>controls[k]).find(x=>x.widget.tag===sender.tag);if(!c)return;
  const n=c.kind==='popup'?c.values[sender.indexOfSelectedItem]:c.kind==='command'?c.value:c.kind==='profileApply'?0:c.kind==='stageFamily'||c.kind==='boostTarget'?c.value:c.kind==='check'?(Number(u(sender.state))===Number(u(NS.NSControlStateValueOn))?1:0):Math.round(sender.doubleValue);
  dispatchCommand(c.command,n);sync();enabled();renderConsole();
 }},
 'reauthorize:':{types:['void',['id']],implementation:function(){reauthorizeExplicitly();sync();enabled();metrics();}},
  'prepareUsbS5On:':{types:['void',['id']],implementation:function(){requestUsbS5PrepareConfirmation(true);sync();enabled();metrics();}},
 'refresh:':{types:['void',['id']],implementation:function(){poll();}},
 'noticeInstall:':{types:['void',['id']],implementation:function(){manageNotice('notice_install');}},
 'noticeRemove:':{types:['void',['id']],implementation:function(){manageNotice('notice_remove');}},
 'diagnosticOutput:':{types:['void',['id']],implementation:function(note){receiveDiagnostic(note);}},
 'diagnosticRun:':{types:['void',['id']],implementation:function(){startDiagnostic(Object.keys(DIAGNOSTICS)[Number(diagNative.menu.indexOfSelectedItem)]);}},
 'diagnosticStop:':{types:['void',['id']],implementation:function(){diagnosticAction('diag_stop');}},
 'diagnosticCopy:':{types:['void',['id']],implementation:function(){diagnosticAction('diag_copy');}},
 'authorizeStartup:':{types:['void',['id']],implementation:function(){authorizeAtStartup();}},
 'windowWillClose:':{types:['void',['id']],implementation:function(){closeAppGrant();restoreDisplay();try{NSApp.terminate(null);}catch(_){} }},
 'applicationWillTerminate:':{types:['void',['id']],implementation:function(){if(diagJob)endDiagnostic('已停止',true);closeAppGrant();}},
 'windowShouldClose:':{types:['bool',['id']],implementation:function(){if(ownedDisplay&&!restoreDisplay()){setStatus('无法安全恢复显示器原曲线；应用仍保持打开','error');return false;}try{NSApp.terminate(null);}catch(_){} return true;}},
 'applicationShouldTerminate:':{types:['bool',['id']],implementation:function(){if(ownedDisplay&&!restoreDisplay()){setStatus('无法安全恢复显示器原曲线；已取消退出','error');return false;}return true;}},
 'userContentController:didReceiveScriptMessage:':{types:['void',['id','id']],implementation:function(_controller,message){handleBridgeMessage(message);}},
 'webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:':{types:['id',['id','id','id','id']],implementation:function(){return null;}},
 'webView:didFinishNavigation:':{types:['void',['id','id']],implementation:function(webView){if(!committedLocalPage()){consolePageReady=false;setStatus('本机界面导航被拒绝','error');return;}consolePageReady=true;renderConsole();}},
 'webView:didFailNavigation:withError:':{types:['void',['id','id','id']],implementation:function(_webView,_navigation,error){consolePageReady=false;setStatus('本机界面加载失败：'+String(u(error&&error.localizedDescription)||'未知错误'),'error');}},
 'webView:didFailProvisionalNavigation:withError:':{types:['void',['id','id','id']],implementation:function(_webView,_navigation,error){consolePageReady=false;setStatus('本机界面加载失败：'+String(u(error&&error.localizedDescription)||'未知错误'),'error');}}
};
ObjC.registerSubclass({name:'F1ConsoleTarget',superclass:'NSObject',methods:targetMethods});
target=NS.F1ConsoleTarget.alloc.init;
function setNativeWindowSurface(){win.title=UI_NAME;win.opaque=true;win.backgroundColor=NS.NSColor.windowBackgroundColor;win.titlebarAppearsTransparent=false;}
function buildNativeFallback(failureMessage){readProps();try{NSApp.setActivationPolicy(NS.NSApplicationActivationPolicyRegular);}catch(_){}win=NS.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer(NS.NSMakeRect(0,0,620,500),NS.NSTitledWindowMask|NS.NSClosableWindowMask|NS.NSResizableWindowMask,NS.NSBackingStoreBuffered,false);win.title='F1 Console';setNativeWindowSurface();const root=NS.NSView.alloc.initWithFrame(NS.NSMakeRect(0,0,620,500));tabs=NS.NSTabView.alloc.initWithFrame(NS.NSMakeRect(18,52,584,420));root.addSubview(tabs);
  const o=page('常规');check(o,'osd','OSD 提示抑制（开启=不显示浮层）',320,'osd_suppress',null);check(o,'usb','USB S5 供电',275,'usb_s5','usb_s5');check(o,'ac','接电自动开机',230,'ac_auto_power','ac_auto_power');check(o,'touchpad','触控板热键',185,'touchpad_hotkey','touchpad_hotkey');label(o,'USB S5 与接电自动开机由驱动互斥处理，失败时会重新读回两侧。',24,145,520);label(o,'OSD 抑制不会停用 Fn 快捷键。',24,115,520);prepareOnButton(o);
  const p=page('性能');
  firmwareSavedLabel=label(p,'BIOS 模式：未知',24,348,520);
  popup(p,'performance','性能模式档位',['Low power','Med power','High power'],[0,1,2],257,'remember_performance',null);
  profileApplyButton(p,'applyPerformance','应用',222,'apply_performance');
  profilePerformanceLabel=label(p,'当前档位：未知',24,197,520);
  popup(p,'zen','禅模式风扇档位',['20 dB','30 dB','40 dB'],[20,30,40],162,'remember_zen_db',null);
  profileApplyButton(p,'applyZen','应用',127,'apply_zen_db');
  profileZenLabel=label(p,'当前档位：未知',24,102,520);
  label(p,'极致强冷',24,69,190);
  nativeBoostOnButton=boostTargetButton(p,'boostOn','开启强冷',250,1);
  nativeBoostOffButton=boostTargetButton(p,'boostOff','关闭强冷',390,0);
  boostStateLabel=label(p,'强冷：未知',24,39,520);
  profileEntryLabel=label(p,'驱动状态：未知',24,12,520);
 const pw=page('电池');popup(pw,'typec','Type-C 模式',['标准','优先'],[1,2],320,'typec_port','typec_port');popup(pw,'health','电池健康',['性能','均衡','健康'],[0,1,2],275,'battery_health','battery_health');label(pw,'Type-C 是适配器策略；电池健康是性能、均衡、健康三种策略。',24,225,520);
 const d=page('显示');check(d,'displayMaster','色彩增强',330,'display_enhance',null);displayPopup(d);displayRangeSlider(d,'brightness','亮度',238);displayRangeSlider(d,'temperature','色温',205);displayRangeSlider(d,'gamma','伽马',172);displayRangeSlider(d,'red','红色',139);displayRangeSlider(d,'blue','蓝色',106);displayRangeSlider(d,'green','绿色',73);label(d,'原生调整仅作用于已确认的内置主显示器。',24,40,520);
 const k=page('灯光');check(k,'keyboardPower','键盘背光',320,'keyboard_power','keyboard_power');slider(k,'backlight','键盘背光亮度（1-2）',275,1,2,'keyboard_backlight','keyboard_backlight');popup(k,'idle','背光空闲关闭（秒）',['关闭','15','30'],[0,15,30],230,'backlight_idle','backlight_idle');label(k,'开关与亮度独立；空闲计时只恢复由计时器自己关闭的背光。',24,185,520);
 const g=page('设备信息');monitorLabel=label(g,'系统信息',24,330,520);systemLabel=label(g,'macOS 信息读取中…',24,295,520);hardwareLabel=label(g,'机型信息读取中…',24,260,520);powerLabel=label(g,'电源状态读取中…',24,225,520);loadLabel=label(g,'负载读取中…',24,190,520);stateLabel=label(g,'驱动 ABI：未连接    状态：未知',24,155,520);button(g,'刷新驱动状态',115);
 noticeLabel=label(g,'通知助手',24,76,500);
 function noticeButton(x,action,title){const b=NS.NSButton.alloc.initWithFrame(NS.NSMakeRect(x,40,110,28));b.title=title;b.target=target;b.action=action;g.addSubview(b);return b;}
 noticeInstallButton=noticeButton(24,'noticeInstall:','安装');noticeRemoveButton=noticeButton(144,'noticeRemove:','卸载');showNoticeState(noticeState);
 const dg=page('设备诊断'),menu=NS.NSPopUpButton.alloc.initWithFramePullsDown(NS.NSMakeRect(24,330,160,30),false);
 Object.keys(DIAGNOSTICS).forEach(key=>menu.addItemWithTitle(DIAGNOSTICS[key][0]));menu.selectItemAtIndex(0);dg.addSubview(menu);
 function diagButton(x,title,action){const b=NS.NSButton.alloc.initWithFrame(NS.NSMakeRect(x,330,95,30));b.title=title;b.target=target;b.action=action;dg.addSubview(b);return b;}
 const scroll=NS.NSScrollView.alloc.initWithFrame(NS.NSMakeRect(24,18,510,265)),output=NS.NSTextView.alloc.initWithFrame(NS.NSMakeRect(0,0,490,265));
 output.editable=false;output.selectable=true;output.verticallyResizable=true;output.textContainer.widthTracksTextView=true;scroll.hasVerticalScroller=true;scroll.documentView=output;dg.addSubview(scroll);
 diagNative={menu,output,status:label(dg,diagStatus,24,295,510),run:diagButton(190,'运行','diagnosticRun:'),stop:diagButton(290,'停止','diagnosticStop:'),copy:diagButton(390,'复制报告','diagnosticCopy:')};
 publishDiagnostic();
 addTab('常规',o);addTab('性能',p);addTab('电池',pw);addTab('显示',d);addTab('灯光',k);addTab('设备信息',g);addTab('设备诊断',dg);
 statusLabel=label(root,'就绪',24,18,430);reauthorizeButton=NS.NSButton.alloc.initWithFrame(NS.NSMakeRect(470,15,126,30));reauthorizeButton.title='重新授权';reauthorizeButton.target=target;reauthorizeButton.action='reauthorize:';reauthorizeButton.hidden=true;root.addSubview(reauthorizeButton);win.delegate=target;try{NSApp.delegate=target;}catch(_){}win.contentView=root;const osdStateValue=osdState();controls.osd.widget.state=osdStateValue===null?(NS.NSControlStateValueMixed||2):osdStateValue?NS.NSControlStateValueOn:NS.NSControlStateValueOff;sync();enabled();if(failureMessage)setStatus('网页界面不可用，已切换到原生界面：'+failureMessage,'error');metrics();win.center;win.makeKeyAndOrderFront(null);try{NS.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(3,target,'refresh:',null,true);}catch(_){} }
function build(){readProps();readSystemMetrics();try{NSApp.setActivationPolicy(NS.NSApplicationActivationPolicyRegular);}catch(_){}const width=1080,height=640;win=NS.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer(NS.NSMakeRect(0,0,width,height),NS.NSTitledWindowMask|NS.NSClosableWindowMask|NS.NSResizableWindowMask,NS.NSBackingStoreBuffered,false);win.title='F1 Console';setNativeWindowSurface();try{win.setContentMinSize(NS.NSMakeSize(900,560));}catch(_){}const root=NS.NSView.alloc.initWithFrame(NS.NSMakeRect(0,0,width,height));try{configureConsoleWebView(root);}catch(error){buildNativeFallback(String(error&&error.message||error));return;}win.delegate=target;try{NSApp.delegate=target;}catch(_){}win.contentView=root;win.center;win.makeKeyAndOrderFront(null);metrics();try{NS.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(3,target,'refresh:',null,true);}catch(_){} }
try{build();NSApp.activateIgnoringOtherApps(true);startNoticeTask('--app-state','checking');NS.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(0.25,target,'authorizeStartup:',null,false);NSApp.run;}catch(e){APP.displayAlert(UI_NAME,{message:'无法启动控制台：'+e});}
