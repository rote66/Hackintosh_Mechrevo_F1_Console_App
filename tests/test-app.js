const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../app/F1Console.app/Contents/Resources/F1Console.js'), 'utf8');
const performanceSource = fs.readFileSync(path.join(__dirname, '../app/F1Console.app/Contents/Resources/console/performance.js'), 'utf8');
const performanceContext = vm.createContext({ window: {} });
vm.runInContext(performanceSource, performanceContext, { filename: 'performance.js' });
const renderPerformance = performanceContext.window.F1PerformanceMarkup;
const fakeProps = { IOClass: 'F1Profile' };
let registryRows = [fakeProps];
let registryParseError = false;
let registryDumpOverride = null;
let failMetricCommands = false;
let writes = 0;
const shellCalls = [];
const metricOutputs = Object.create(null);
const adminScripts = [];
const elevatedReads = [];
const boxedNilKeys = new Set();
let elevatedServiceCount = 1;
let elevatedWriteCalls = 0;
let keepNextPresetOpposite = null;
let currentCurve = [0, 1, 1, 0, 1, 1, 0, 1, 1];
let marker = false;
let markerContent = '';
let markerDirectory = false;
let markerReadFails = false;
let markerRemoveCalls = 0;
let osdCreateResult = 1;
let osdWriteResult = 1;
let osdRemoveResult = 1;
let mismatchNextWriteCommand = null;
let nextPresetStatus = 'applied';
let staleNextPresetReceipt = false;
let failNextPresetSubmission = false;
let nextPresetTargetOverride = null;
let nextPresetFirmwareOverride = null;
let mainId = 7;
let alertCount = 0;
let dialogButtonReturned = '取消';
let dialogResponseOverride = undefined;
let dialogError = null;
const nativeDialogs = [];
let adminPreflightCalls = 0;
let adminPreflightError = null;
let writerAuthorizationError = null;
let presentedWindowCalls = 0;
let volumeStorageFixture = null;
let startupAuthorizationCallback = null;
let startupAuthorizationTimer = null;
const userDefaultsStore = Object.create(null);
let userDefaultsWriteFails = false;
let centerCalls = 0;
let runCalls = 0;
let sharedApplicationReads = 0;
let activateCalls = 0;
let webViewLoads = 0;
let webViewHandlerName = null;
let webViewScripts = [];
let iconLoads = [];
let helperCalls = [];
const nativeButtons = [];
const nativeWindows = [];
function unquoteShellArgument(value) {
  assert.ok(value.startsWith("'") && value.endsWith("'"), 'osascript source is shell-quoted');
  let result = '';
  for (let i = 1; i < value.length - 1;) {
    if (value[i] === "'" && value[i + 1] === '\\' && value[i + 2] === "'" && value[i + 3] === "'") { result += "'"; i += 4; }
    else result += value[i++];
  }
  return result;
}
let pendingTicket=null, ticketCounter=0, granted=false;
function driverBridge(admin) {
  let reads=[];
  return {
    IOServiceMatching: name => name,
    IOServiceGetMatchingServices(_master, name, iteratorRef) { assert.equal(name, 'F1Profile'); reads=[]; iteratorRef[0] = { index: 0 }; return 0; },
    IOIteratorNext(iterator) { return iterator.index++ < elevatedServiceCount ? { id: iterator.index } : null; },
    IOObjectRelease() {},
    IORegistryEntryCreateCFProperty(_service, key) {
      key=String(key); reads.push([key,fakeProps[key]]);
      if(key==='F1ConsolePendingTicket')return pendingTicket;
      elevatedReads.push([key, fakeProps[key]]);
      if (boxedNilKeys.has(key) && !Object.hasOwn(fakeProps, key)) return { isNil: () => true };
      return fakeProps[key];
    },
    NSMutableDictionary: { dictionaryWithCapacity: () => ({ fields:{},setObjectForKey(value,key){this.fields[String(key)]=typeof value==='number'?value:String(value);} }) },
    NSString: { stringWithString: value => value },
    NSNumber: { numberWithUnsignedLongLong: value => value },
    IORegistryEntrySetCFProperties(_service, request) {
      const properties=request.fields;
      if(properties.F1ConsoleSession){
        const op=properties.F1ConsoleSession;
        if(op==='prepare'&&!admin){pendingTicket='1234-'+(++ticketCounter).toString(16);return 0;}
        if(op==='close'&&!admin){granted=false;pendingTicket=null;return 0;}
        if(!pendingTicket||properties.F1ConsoleTicket!==pendingTicket)return 1;
        if(op==='check'&&!admin)return 0;
        if(op==='grant'&&admin){granted=true;pendingTicket=null;return 0;}
        return 1;
      }
      assert.equal(admin,false,'hardware writes run in the ordinary App');
      writes++;adminScripts.push(JSON.stringify(reads));
      if(writerAuthorizationError||!granted)return 0xe00002c1;
      const command = properties.F1ConsoleCommand, value = properties.F1ConsoleValue;
      const key = { performance: 'F1ConsolePerformance', zen_db: 'F1ConsoleZenDb', boost: 'F1ConsoleBoost', usb_s5: 'F1ConsoleUsbS5', typec_port: 'F1ConsoleTypeCPort', touchpad_hotkey: 'F1ConsoleTouchpadHotkey', ac_auto_power: 'F1ConsoleAcAutoPower', keyboard_backlight: 'F1ConsoleKeyboardBacklight', keyboard_power: 'F1ConsoleKeyboardPower', backlight_idle: 'F1ConsoleBacklightIdle', battery_health: 'F1ConsoleBatteryHealth' }[command];
      if (command === 'preset') {
        assert.deepEqual(Object.keys(properties).sort(), ['F1ConsoleCommand', 'F1ConsoleValue'], 'preset keeps the two-key driver ABI');
        const preset = [
          { property: 'F1ConsolePerformance', opposite: 'F1ConsoleZenDb', value: 0, state: 'perf-low', firmwareMode: 1 },
          { property: 'F1ConsolePerformance', opposite: 'F1ConsoleZenDb', value: 1, state: 'perf-med', firmwareMode: 1 },
          { property: 'F1ConsolePerformance', opposite: 'F1ConsoleZenDb', value: 2, state: 'perf-high', firmwareMode: 1 },
          { property: 'F1ConsoleZenDb', opposite: 'F1ConsolePerformance', value: 20, state: 'zen-20', firmwareMode: 0 },
          { property: 'F1ConsoleZenDb', opposite: 'F1ConsolePerformance', value: 30, state: 'zen-30', firmwareMode: 0 },
          { property: 'F1ConsoleZenDb', opposite: 'F1ConsolePerformance', value: 40, state: 'zen-40', firmwareMode: 0 },
        ][value];
        assert.ok(preset, 'atomic preset receives a supported enum');
        if (failNextPresetSubmission) { failNextPresetSubmission = false; elevatedWriteCalls++; return 0xe00002c7; }
        const requestBefore = Number(fakeProps.F1ConsolePresetRequest || 0);
        if (!staleNextPresetReceipt) fakeProps.F1ConsolePresetRequest = requestBefore + 1;
        staleNextPresetReceipt = false;
        fakeProps.F1ConsolePresetTarget = nextPresetTargetOverride === null ? value : nextPresetTargetOverride;
        nextPresetTargetOverride = null;
        fakeProps.F1ConsolePresetStatus = nextPresetStatus;
        fakeProps.F1State = preset.state;
        fakeProps.F1ConsoleProfileEntry = 'preset';
        fakeProps[preset.property] = preset.value;
        if (keepNextPresetOpposite !== preset.opposite) delete fakeProps[preset.opposite];
        keepNextPresetOpposite = null;
        if (nextPresetStatus === 'applied') fakeProps.F1ConsoleFirmwarePowerMode = nextPresetFirmwareOverride === null ? preset.firmwareMode : nextPresetFirmwareOverride;
        nextPresetFirmwareOverride = null;
        nextPresetStatus = 'applied';
        elevatedWriteCalls++;
        return 0;
      }
      if (command === 'usb_s5_prepare') {
        fakeProps.F1ConsoleHardwareCapabilities = 'ec:15';
        fakeProps.F1ConsoleUsbS5 = 0;
        fakeProps.F1ConsoleUsbS5PrepareReady = 0;
        fakeProps.F1ConsoleUsbS5PrepareReason = 'already-supported';
        elevatedWriteCalls++;
        return 0;
      }
      if (command === 'usb_s5_prepare_on') {
        fakeProps.F1ConsoleHardwareCapabilities = 'ec:15';
        fakeProps.F1ConsoleUsbS5 = 1;
        fakeProps.F1ConsoleUsbS5Configured = 1;
        fakeProps.F1ConsoleUsbS5PrepareOnReady = 0;
        fakeProps.F1ConsoleUsbS5PrepareOnReason = 'already-supported';
        elevatedWriteCalls++;
        return 0;
      }
      assert.ok(key, 'privileged script writes a known command');
      if (command === mismatchNextWriteCommand) mismatchNextWriteCommand = null;
      else fakeProps[key] = value;
      elevatedWriteCalls++;
      return 0;
    },
  };
}
function mockOSDHelper(operation) {
  helperCalls.push(operation);
  if (operation === 'read') {
    if (markerDirectory) return 'error:directory';
    if (!marker) return 'state:off';
    if (markerReadFails) return 'error:unreadable';
    const content = markerContent.replace(/\s/g, '');
    if (content === '' || content === '1') return 'state:on';
    if (content === '0') return 'state:off';
    return 'error:invalid';
  }
  if (operation === 'enable') {
    if (!osdCreateResult) return 'error:create';
    if (!osdWriteResult) return 'error:write';
    marker = true;
    markerContent = '1\n';
    markerDirectory = false;
    return 'state:on';
  }
  if (operation === 'disable') {
    if (markerDirectory) return 'error:directory';
    if (marker) {
      markerRemoveCalls++;
      if (!osdRemoveResult) return 'error:remove';
      marker = false;
      markerContent = '';
    }
    return 'state:off';
  }
  return 'error:arguments';
}
const app = { includeStandardAdditions: true, displayDialog(message, options) {
  nativeDialogs.push({ message: String(message), title: options.withTitle, buttons: Array.from(options.buttons, String), defaultButton: options.defaultButton, cancelButton: options.cancelButton });
  if (dialogError) throw dialogError;
  if (dialogResponseOverride !== undefined) return dialogResponseOverride;
  return { buttonReturned: dialogButtonReturned };
}, doShellScript(script, options = {}) {
  shellCalls.push({ script, options });
  if (script.startsWith('/usr/bin/osascript -l JavaScript -e ')) {
    adminPreflightCalls++;
    assert.equal(options.administratorPrivileges, true, 'startup preflight requests the system admin authorization dialog');
    assert.equal(options.alteringLineEndings, false, 'authorization preflight preserves the system script output format');
    assert.ok(presentedWindowCalls > 0, 'startup presents the ordinary UI before asking for authorization');
    assert.equal(activateCalls, 1, 'the ordinary UI is activated before requesting authorization');
    assert.equal(runCalls, 1, 'the authorization request waits until AppKit enters its event loop');
    if (adminPreflightError) throw new Error(adminPreflightError);
    const js=unquoteShellArgument(script.slice('/usr/bin/osascript -l JavaScript -e '.length));
    return String(vm.runInNewContext(js,{ObjC:{import(){},unwrap:v=>v},$:driverBridge(true),Ref:()=>[0]}));
  }
  if (script.includes('/usr/sbin/ioreg -a -r -c F1Profile')) return '<plist fixture />';
  if (script.includes('/usr/sbin/ioreg -r -c F1Profile -l -d 1 -w 0')) {
    if (registryDumpOverride !== null) return registryDumpOverride;
    const properties = Object.entries(fakeProps).filter(([key]) => /^F1[A-Za-z0-9]+$/.test(key)).map(([key, value]) => `  "${key}" = ${typeof value === 'number' ? value : `"${value}"`}`).join('\n');
    return `+-o F1Profile <class F1Profile, id 1> {\n${properties}\n}`;
  }
  if (script.includes('osd-marker.sh')) {
    const operation = /osd-marker\.sh' (read|enable|disable)$/.exec(script);
    return operation ? mockOSDHelper(operation[1]) : 'error:arguments';
  }
  if (failMetricCommands && (/\/usr\/sbin\/sysctl|\/usr\/bin\/pmset|\/usr\/bin\/vm_stat|\/bin\/df/.test(script))) throw new Error('mock metric failure');
  for (const [command, output] of Object.entries(metricOutputs)) if (script.includes(command)) return output;
  assert.notEqual(options.administratorPrivileges,true,'only the one-time driver grant may elevate');
  return '';
}, displayAlert() { alertCount++; } };
function view(extra = {}) {
  return Object.assign({ addSubview() {}, bounds: [0, 0, 1080, 640] }, extra);
}
const nsApp = {
  setActivationPolicy() {},
  activateIgnoringOtherApps() { activateCalls++; },
  terminate() {},
  applicationIconImage: null,
};
Object.defineProperty(nsApp, 'run', { get() { runCalls++; return undefined; } });
const NSApplication = {};
Object.defineProperty(NSApplication, 'sharedApplication', { get() { sharedApplicationReads++; return nsApp; } });
const NS = {
  IOServiceGetMatchingService: () => 0,
  IOServiceMatching: () => ({}),
  IORegistryEntryCreateCFProperties: () => { throw new Error('native property bridge unavailable'); },
  IORegistryEntrySetCFProperties: () => 0,
  kCFAllocatorDefault: null,
  NSUTF8StringEncoding: 4,
  NSColor: { clearColor: {}, windowBackgroundColor: { systemAdaptive: true }, systemBlueColor: { adaptive: 'blue' }, systemOrangeColor: { adaptive: 'orange' } },
  NSNumber: { numberWithBool: value => !!value, numberWithInteger: value => ({ __nsNumber: true, integerValue: value }) },
  NSUserDefaults: { alloc: { initWithSuiteName(name) {
    assert.equal(String(name), 'local.mechrevo.F1Console', 'preferences use the app-specific defaults suite');
    const defaults = {
      objectForKey(key) { return Object.prototype.hasOwnProperty.call(userDefaultsStore, String(key)) ? userDefaultsStore[String(key)] : null; },
      setObjectForKey(value, key) { assert.equal(value && value.__nsNumber, true, 'preferences are stored as typed NSNumbers'); userDefaultsStore[String(key)] = value; },
      removeObjectForKey(key) { delete userDefaultsStore[String(key)]; },
    };
    Object.defineProperty(defaults, 'synchronize', { get() { return !userDefaultsWriteFails; } });
    return defaults;
  } } },
  NSVisualEffectMaterialUnderWindowBackground: 1,
  NSVisualEffectBlendingModeBehindWindow: 0,
  NSVisualEffectStateFollowsWindowActiveState: 0,
  NSViewWidthSizable: 2,
  NSViewHeightSizable: 16,
  NSPropertyListSerialization: { propertyListWithDataOptionsFormatError() { if (registryParseError) throw new Error('invalid plist'); return registryRows; } },
  NSHomeDirectory: () => '/tmp',
  NSString: { stringWithString: value => ({ toString: () => String(value), valueOf: () => String(value), dataUsingEncoding: () => String(value), stringByDeletingLastPathComponent: '/tmp/Library/Application Support/F1Console', writeToFileAtomicallyEncodingError(_path, _atomic, _encoding, error) { if (osdWriteResult) { marker = true; markerContent = String(value); } else error[0] = { localizedDescription: 'test write denied' }; return osdWriteResult; } }), stringWithContentsOfFileEncodingError(_path, _encoding, error) { if (!marker) return null; if (markerReadFails) { error[0] = { localizedDescription: 'test read denied' }; return null; } return markerContent; } },
  NSFileManager: { defaultManager: { createDirectoryAtPathWithIntermediateDirectoriesAttributesError(_path, _parents, _attributes, error) { if (!osdCreateResult) error[0] = { localizedDescription: 'test directory denied' }; return osdCreateResult; }, removeItemAtPathError(_path, error) { markerRemoveCalls++; if (osdRemoveResult) { marker = false; markerContent = ''; markerDirectory = false; } else error[0] = { localizedDescription: 'test remove denied' }; return osdRemoveResult; }, fileExistsAtPath: () => marker ? 1 : 0, fileExistsAtPathIsDirectory(_path, isDirectory) { isDirectory[0] = markerDirectory ? 1 : 0; return marker ? 1 : 0; } } },
  CGMainDisplayID: () => mainId,
  CGDisplayIsBuiltin: id => id === 7,
  CGGetDisplayTransferByFormula: (_id, ...refs) => { refs.forEach((ref, i) => { ref[0] = currentCurve[i]; }); return 0; },
  CGSetDisplayTransferByFormula: (_id, ...values) => { writes++; currentCurve = values; return 0; },
  NSControlStateValueOn: 1,
  NSControlStateValueOff: 0,
  NSPushOnPushOffButton: 0,
  NSCheckBoxButton: 3,
  NSRadioButton: 4,
  NSApplication,
  NSApplicationActivationPolicyRegular: 0,
  NSMakeRect: (...values) => values,
  NSView: { alloc: { initWithFrame: () => view() } },
  NSVisualEffectView: { alloc: { initWithFrame: frame => view({ frame }) } },
  NSURL: { fileURLWithPath: value => ({ path: String(value), isFileURL: true, getResourceValueForKeyError(valueRef, key) { const capacity = volumeStorageFixture && volumeStorageFixture[String(key)]; if (capacity === null || capacity === undefined) return false; valueRef[0] = capacity; return true; } }) },
  NSImage: { alloc: { initWithContentsOfFile: value => { iconLoads.push(String(value)); return { path: String(value) }; } } },
  WKWebViewConfiguration: { alloc: { get init() { return { preferences: {}, userContentController: { addScriptMessageHandlerName(_target, name) { webViewHandlerName = String(name); } } }; } } },
  WKWebView: { alloc: { initWithFrameConfiguration: (frame, configuration) => view({ frame, configuration, navigationDelegate: null, UIDelegate: null, URL: null,
    setValueForKey(value, key) { this[key] = value; }, respondsToSelector: () => true,
    loadFileURLAllowingReadAccessToURL(url, access) { webViewLoads++; this.URL = url; this.allowedReadURL = access; },
    evaluateJavaScriptCompletionHandler(script) { webViewScripts.push(script); },
  }) } },
  NSMakeSize: (width, height) => [width, height],
  NSTextField: {
    labelWithString: () => view({ stringValue: '' }),
  },
  NSScrollView:{alloc:{initWithFrame:()=>view()}},
  NSTextView:{alloc:{initWithFrame:()=>view({string:'',textContainer:{},scrollRangeToVisible(){}})}},
  NSMakeRange:(location,length)=>({location,length}),
  NSFont: { boldSystemFontOfSize: () => ({}) },
  NSPopUpButton: { alloc: { initWithFramePullsDown: () => view({ items: [], addItemWithTitle(title) { this.items.push(title); }, selectItemAtIndex(index) { this.index = index; }, get indexOfSelectedItem() { return this.index; } }) } },
  NSButton: { alloc: { initWithFrame: () => { const b = view({ setButtonType(type) { this.buttonType = type; } }); nativeButtons.push(b); return b; } } },
  NSSlider: { alloc: { initWithFrame: () => view() } },
  NSTabView: { alloc: { initWithFrame: () => view({ addTabViewItem() {} }) } },
  NSTabViewItem: { alloc: { initWithIdentifier: () => view() } },
  NSWindow: { alloc: { initWithContentRectStyleMaskBackingDefer: () => {
    const window = view({ makeKeyAndOrderFront() { presentedWindowCalls++; } });
    nativeWindows.push(window);
    Object.defineProperty(window, 'center', { get() { centerCalls++; return undefined; } });
    return window;
  } } },
  NSTimer: { scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(interval, nativeTarget, selector, _info, repeats) { if (selector === 'authorizeStartup:') { startupAuthorizationTimer = { interval, repeats }; startupAuthorizationCallback = () => methods[selector].implementation(nativeTarget); } } },
  NSProcessInfo: { processInfo: { operatingSystemVersionString: 'mock macOS', environment: { objectForKey: key => String(key) === 'F1_CONSOLE_RESOURCES' ? '/tmp/F1Console/Contents/Resources' : null } } },
};
let methods;
const localBridge=driverBridge(false);
for(const key of Object.keys(localBridge))if(key!=='NSString'&&key!=='NSNumber')NS[key]=localBridge[key];
Object.assign(NS.NSNumber,localBridge.NSNumber);
const ObjC = {
  import() {},
  unwrap: value => value && value.__nsNumber ? value.integerValue : value,
  deepUnwrap: value => value,
  registerSubclass(spec) {
    methods = spec.methods;
    NS[spec.name] = { alloc: { init: () => ({}) } };
  },
};
const context = vm.createContext({
  Application: { currentApplication: () => app },
  ObjC, NS, $: NS, Ref: () => [0],
  console,
});
const exposed = `${source}\nglobalThis.__api={parseCapabilities,capabilityValues,cap,readProps,abi,driverStatusText,registryStatus:()=>registryState,readbackKnown,settingAvailability,write,metrics,readSystemMetrics,readDiskDetails,dfStorage,volumeStorage,finiteInteger,batteryMetrics,consoleModel,handleBridgeMessage,committedLocalPage,buildNativeFallback,getMetrics:()=>systemMetrics,getProps:()=>props,getWebView:()=>consoleWebView,getIndexURL:()=>consoleIndexURL,getResourceRoot:()=>consoleResourceRoot,getStatus,setStatus,getStatusLabel:()=>statusLabel,getStateLabel:()=>stateLabel,getFirmwareSavedLabel:()=>firmwareSavedLabel,getReauthorizeButton:()=>reauthorizeButton,resetMetricCache:()=>{metricCache={};},gammaChannels,validDisplayCurve,applyDisplay,restoreDisplay,resetDisplay,dispatchCommand,persistOSD,osd,osdState,getOSDError:()=>osdError,enabled,sync,controls,getAdminSession:()=>({state:adminSession.state,expiresAt:adminSession.expiresAt}),setAdminSessionForTest:(state,expiresAt)=>{adminSession={state,expiresAt};},reauthorizeExplicitly,adminSessionAvailable,rememberedProfileValue,rememberProfile,validRememberedProfileValue,firmwareSavedText,usbS5PrepareGuardReason,usbS5PrepareOnGuardReason,requestUsbS5PrepareConfirmation,getDisplayState:()=>({mode:selectedDisplayMode,values:Object.assign({},displayValues),enabled:displayEnabled,owned:ownedDisplay})};`;
vm.runInContext(exposed, context);
const api = context.__api;

// The complete script runs here with Node mocks. Native AppKit/JXA behavior still
// requires a real macOS login session, so this test specifically guards startup
// control flow and selector syntax without claiming native GUI coverage.
assert.equal(adminPreflightCalls, 0, 'startup does not request authorization before the event loop gets a turn');
assert.equal(runCalls, 1, 'startup enters the AppKit event loop before the one-shot authorization callback');
assert.equal(typeof startupAuthorizationCallback, 'function', 'startup schedules a one-shot authorization callback after presenting the UI');
assert.deepEqual(startupAuthorizationTimer, { interval: 0.25, repeats: false }, 'startup uses a brief one-shot delay so the visible window can paint first');
startupAuthorizationCallback();
assert.equal(alertCount, 0, 'full startup must not hit the macOS error alert');
assert.equal(sharedApplicationReads, 1, 'startup must read NSApplication.sharedApplication as a property');
assert.equal(centerCalls, 1, 'startup must read window.center as a property');
assert.equal(activateCalls, 1, 'startup must activate the application');
assert.equal(runCalls, 1, 'startup must enter the NSApplication event loop');
assert.equal(webViewLoads, 1, 'normal launch loads the packaged WebKit UI rather than the native fallback');
assert.equal(adminPreflightCalls, 1, 'startup asks for administrator authorization once');
assert.equal(adminScripts.length, 0, 'startup authorization runs no hardware command');
assert.equal(elevatedWriteCalls, 0, 'startup never writes driver properties');
assert.equal(api.getAdminSession().state, 'authorized', 'startup grants the running App a hardware session');
{
  const old=NS.IORegistryEntryCreateCFProperties, before=shellCalls.length;
  NS.IORegistryEntryCreateCFProperties=(_service,out)=>{out[0]={IOClass:'F1Profile',F1ConsoleVersion:1};return 0;};
  assert.equal(api.readProps().F1ConsoleVersion,1);
  assert.equal(shellCalls.length,before,'native registry snapshots require no helper processes');
  NS.IORegistryEntryCreateCFProperties=old; api.readProps();
}
assert.equal(nativeWindows[0].opaque, true, 'the native window has an opaque surface');
assert.equal(nativeWindows[0].backgroundColor, NS.NSColor.windowBackgroundColor, 'the window uses the adaptive system background color');
assert.equal(nativeWindows[0].titlebarAppearsTransparent, false, 'the native titlebar remains bordered and opaque');
assert.equal(nativeButtons.length, 0, 'normal launch does not instantiate the native fallback controls');
assert.equal(webViewHandlerName, 'f1', 'the WebKit bridge handler uses the fixed f1 channel');
assert.equal(api.getWebView().allowedReadURL.path, '/tmp/F1Console/Contents/Resources/console', 'WebKit file access is scoped to the packaged console directory');
assert.deepEqual(iconLoads, ['/tmp/F1Console/Contents/Resources/F1Console.icns'], 'the Dock icon is loaded from the launcher-provided Resources directory');
assert.equal(api.getWebView().configuration.preferences.javaScriptCanOpenWindowsAutomatically, false, 'WebKit window creation is disabled');
assert.equal(methods['webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:'].implementation(), null, 'target=_blank never creates a new WebKit view');
const consoleHtml = fs.readFileSync(path.join(__dirname, '../app/F1Console.app/Contents/Resources/console/index.html'), 'utf8');
const consoleScript = fs.readFileSync(path.join(__dirname, '../app/F1Console.app/Contents/Resources/console/app.js'), 'utf8');
assert.match(consoleHtml, /id="reauthorizeButton"[^>]+data-key="authorize"/);
assert.match(consoleScript, /driver\.authorization\.state/);
assert.match(consoleHtml, /frame-src 'none'/, 'the packaged page cannot embed external frames');
assert.match(consoleHtml, /connect-src 'none'/, 'the packaged page cannot open network connections');
assert.doesNotMatch(consoleHtml, /<iframe\b|<form\b/i, 'the packaged page has no frames or forms');
assert.doesNotMatch(consoleScript, /window\.open\s*\(|location\.(?:href|assign|replace)\s*=|<iframe\b/i, 'the packaged UI has no popup or remote-navigation controls');
assert.equal(api.finiteInteger(null), null, 'unavailable numeric data must not become zero');
assert.equal(api.finiteInteger(''), null, 'empty numeric data must remain unknown');
assert.equal(api.finiteInteger('12'), 12);
assert.deepEqual(JSON.parse(JSON.stringify(api.batteryMetrics("Now drawing from 'AC Power'\n -InternalBattery-0 (id=123)\t82%; charging; 1:37 remaining present: true"))), {
  percent: 82, charging: true, powerSource: 'AC Power', timeRemaining: null, timeToFull: '1:37',
}, 'pmset remaining duration while charging on AC is represented as time to full');
assert.equal(api.batteryMetrics("Now drawing from 'AC Power'\n -InternalBattery-0 (id=123)\t100%; charged; 0:00 remaining present: true").charging, false, 'a fully charged battery is not reported as still charging');
methods['webView:didFinishNavigation:'].implementation(api.getWebView());
function bridge(body, frame = { isMainFrame: true, request: { URL: { path: '/tmp/F1Console/Contents/Resources/console/index.html', isFileURL: true } } }) {
  api.handleBridgeMessage({ frameInfo: frame, body });
}
bridge({ key: 'ready', value: null });
assert.ok(webViewScripts.some(script => script.includes('F1ConsoleRender')), 'a local main-frame ready message renders the current model');
fakeProps.F1ConsoleVersion = 1;
fakeProps.F1ConsoleCapabilities = 'keyboard_backlight:0,1,2';
fakeProps.F1ConsoleKeyboardBacklight = 0;
api.readProps();
const writesBeforeValidBridge = adminScripts.length;
bridge({ key: 'keyboard_backlight', value: 1 });
assert.equal(adminScripts.length, writesBeforeValidBridge + 1, 'a bounded command from the exact local main frame reaches the known writer');
assert.equal(fakeProps.F1ConsoleKeyboardBacklight, 1, 'accepted bridge commands are verified by readback');
delete fakeProps.F1ConsoleVersion;
delete fakeProps.F1ConsoleCapabilities;
delete fakeProps.F1ConsoleKeyboardBacklight;
fakeProps.F1ConsoleVersion = 1;
fakeProps.F1ConsoleHardwareCapabilities = 'ec:1';
fakeProps.F1ConsoleUsbS5 = 0;
fakeProps.F1ConsoleAcAutoPower = 1;
api.readProps();
const blockedSetting = api.consoleModel().settings.usb_s5;
assert.equal(blockedSetting.value, 0, 'an interlock keeps the known current setting value visible');
assert.equal(blockedSetting.available, true);
assert.equal(blockedSetting.enabled, false);
assert.match(blockedSetting.reason, /互斥/);
delete fakeProps.F1ConsoleVersion;
delete fakeProps.F1ConsoleHardwareCapabilities;
delete fakeProps.F1ConsoleUsbS5;
delete fakeProps.F1ConsoleAcAutoPower;
api.readProps();

// USB preparation is a confirmation-only bridge with exact preflight and post-readback.
api.setAdminSessionForTest('authorized', Date.now() + 60000);
Object.assign(fakeProps, { F1ConsoleVersion: 1, F1ConsoleHardwareCapabilities: 'ec:14', F1ConsoleAcAutoPower: 0,
  F1ConsoleUsbS5Configured: 0, F1ConsoleUsbS5PrepareReady: 1, F1ConsoleUsbS5PrepareReason: 'mystery' });
delete fakeProps.F1ConsoleUsbS5;
api.readProps();
const beforeUsbPrepareDialogs = nativeDialogs.length, beforeUsbPrepareWrites = elevatedWriteCalls;
bridge({ key: 'usb_s5_prepare', value: 1 });
bridge({ key: 'confirm_usb_s5_prepare', value: 0 });
assert.equal(nativeDialogs.length, beforeUsbPrepareDialogs, 'a direct endpoint or unknown readiness reason never opens the confirmation/write path');
assert.equal(elevatedWriteCalls, beforeUsbPrepareWrites);
fakeProps.F1ConsoleUsbS5PrepareReason = 'ready';
fakeProps.F1ConsoleHardwareCapabilities = 'ec:15';
api.readProps();
bridge({ key: 'confirm_usb_s5_prepare', value: 0 });
assert.equal(nativeDialogs.length, beforeUsbPrepareDialogs, 'a contradictory EC capability mask is rejected before confirmation');
assert.equal(elevatedWriteCalls, beforeUsbPrepareWrites);
fakeProps.F1ConsoleHardwareCapabilities = 'ec:14';
fakeProps.F1ConsoleUsbS5 = 0;
api.readProps();
bridge({ key: 'confirm_usb_s5_prepare', value: 0 });
assert.equal(nativeDialogs.length, beforeUsbPrepareDialogs, 'an existing authoritative USB S5 property suppresses preparation');
assert.equal(elevatedWriteCalls, beforeUsbPrepareWrites);
delete fakeProps.F1ConsoleUsbS5;
fakeProps.F1ConsoleUsbS5Configured = 1;
api.readProps();
bridge({ key: 'confirm_usb_s5_prepare', value: 0 });
assert.equal(nativeDialogs.length, beforeUsbPrepareDialogs, 'an already-on config bit blocks preparation before confirmation');
fakeProps.F1ConsoleUsbS5Configured = 0;
fakeProps.F1ConsoleAcAutoPower = 1;
api.readProps();
bridge({ key: 'confirm_usb_s5_prepare', value: 0 });
assert.equal(nativeDialogs.length, beforeUsbPrepareDialogs, 'AC recovery on blocks preparation before confirmation');
fakeProps.F1ConsoleAcAutoPower = 0;
api.readProps();
dialogButtonReturned = 'Unexpected';
bridge({ key: 'confirm_usb_s5_prepare', value: 0 });
assert.equal(nativeDialogs.length, beforeUsbPrepareDialogs + 1, 'a ready off-path fixture reaches the confirmation with a named button');
assert.equal(elevatedWriteCalls, beforeUsbPrepareWrites, 'an unrecognized off-path response never writes');
assert.match(api.getStatus().text, /无法确认.*未发送写入/);
assert.equal(api.getStatus().kind, 'error', 'an unrecognized response is a confirmation failure, not cancellation');
dialogButtonReturned = '取消';
bridge({ key: 'confirm_usb_s5_prepare', value: 0 });
assert.equal(nativeDialogs.length, beforeUsbPrepareDialogs + 2, 'the explicit cancel button reaches native confirmation');
assert.equal(nativeDialogs[nativeDialogs.length - 1].title, 'F1控制台');
assert.match(nativeDialogs[nativeDialogs.length - 1].message, /不会切换 USB S5 当前开关/);
assert.deepEqual(nativeDialogs[nativeDialogs.length - 1].buttons, ['初始化接口', '取消']);
assert.equal(nativeDialogs[nativeDialogs.length - 1].defaultButton, '取消');
assert.equal(nativeDialogs[nativeDialogs.length - 1].cancelButton, '取消');
assert.equal(elevatedWriteCalls, beforeUsbPrepareWrites, 'native cancellation performs no hardware write');
assert.match(api.getStatus().text, /已取消.*未发送写入/);
assert.equal(api.getStatus().kind, 'info');
dialogResponseOverride = {};
bridge({ key: 'confirm_usb_s5_prepare', value: 0 });
assert.equal(elevatedWriteCalls, beforeUsbPrepareWrites, 'a response with no buttonReturned never writes');
assert.match(api.getStatus().text, /无法确认.*未发送写入/);
assert.equal(api.getStatus().kind, 'error');
dialogResponseOverride = undefined;
dialogError = Object.assign(new Error('user canceled'), { number: -128 });
bridge({ key: 'confirm_usb_s5_prepare', value: 0 });
assert.equal(elevatedWriteCalls, beforeUsbPrepareWrites, 'Standard Additions -128 cancellation never writes');
assert.match(api.getStatus().text, /已取消.*未发送写入/);
assert.equal(api.getStatus().kind, 'info');
dialogError = new Error('native dialog failed');
bridge({ key: 'confirm_usb_s5_prepare', value: 0 });
assert.equal(elevatedWriteCalls, beforeUsbPrepareWrites, 'failure to obtain a native response never writes');
assert.match(api.getStatus().text, /无法显示原生确认窗口/);
assert.equal(api.getStatus().kind, 'error');
dialogError = null;
dialogButtonReturned = '初始化接口';
bridge({ key: 'confirm_usb_s5_prepare', value: 0 });
assert.equal(elevatedWriteCalls, beforeUsbPrepareWrites + 1, 'accepted confirmation dispatches exactly one bounded prepare command');
assert.equal(fakeProps.F1ConsoleUsbS5, 0, 'the simulated prepare refreshes the authoritative USB S5 state');
assert.equal(fakeProps.F1ConsoleHardwareCapabilities, 'ec:15', 'the simulated prepare refreshes capabilities');
assert.match(api.getStatus().text, /USB S5 当前读回为关闭/);
assert.equal(api.getStatus().kind, 'success');
assert.match(adminScripts[adminScripts.length - 1], /F1ConsoleUsbS5PrepareReason/);
assert.match(adminScripts[adminScripts.length - 1], /F1ConsoleHardwareCapabilities/);
assert.match(adminScripts[adminScripts.length - 1], /F1ConsoleUsbS5Configured/);
assert.doesNotMatch(api.getStatus().text, /设置未更改/);

Object.assign(fakeProps, { F1ConsoleVersion: 1, F1ConsoleCapabilities: 'usb_s5:0,1',
  F1ConsoleHardwareCapabilities: 'ec:14', F1ConsoleAcAutoPower: 0, F1ConsoleUsbS5Configured: 1,
  F1ConsoleUsbS5PrepareOnReady: 0, F1ConsoleUsbS5PrepareOnReason: 'mystery' });
delete fakeProps.F1ConsoleUsbS5;
api.readProps();
const beforeUsbPrepareOnDialogs = nativeDialogs.length, beforeUsbPrepareOnWrites = elevatedWriteCalls;
bridge({ key: 'usb_s5_prepare_on', value: 1 });
bridge({ key: 'confirm_usb_s5_prepare_on', value: 0 });
assert.equal(nativeDialogs.length, beforeUsbPrepareOnDialogs, 'typed endpoint and unsupported direct path never confirm or write');
assert.equal(elevatedWriteCalls, beforeUsbPrepareOnWrites);
fakeProps.F1ConsoleUsbS5PrepareOnReady = 1;
fakeProps.F1ConsoleUsbS5PrepareOnReason = 'ready';
api.readProps();
dialogButtonReturned = 'Unexpected';
bridge({ key: 'confirm_usb_s5_prepare_on', value: 0 });
assert.equal(nativeDialogs.length, beforeUsbPrepareOnDialogs + 1, 'a ready configured-on fixture reaches confirmation for an unrecognized response');
assert.equal(elevatedWriteCalls, beforeUsbPrepareOnWrites, 'an unrecognized configured-on response never writes');
assert.match(api.getStatus().text, /无法确认.*未发送写入/);
assert.equal(api.getStatus().kind, 'error');
dialogButtonReturned = '取消';
bridge({ key: 'confirm_usb_s5_prepare_on', value: 0 });
assert.equal(nativeDialogs.length, beforeUsbPrepareOnDialogs + 2, 'the configured-on cancel button reaches native confirmation');
assert.match(nativeDialogs[nativeDialogs.length - 1].title, /F1控制台/);
assert.match(nativeDialogs[nativeDialogs.length - 1].message, /0x767\[4\]=1/);
assert.match(nativeDialogs[nativeDialogs.length - 1].message, /可能因此在 S5 向 USB 供电/);
assert.match(nativeDialogs[nativeDialogs.length - 1].message, /实际供电状态无法确认/);
assert.deepEqual(nativeDialogs[nativeDialogs.length - 1].buttons, ['初始化并允许 S5 USB 供电', '取消']);
assert.equal(nativeDialogs[nativeDialogs.length - 1].defaultButton, '取消');
assert.equal(nativeDialogs[nativeDialogs.length - 1].cancelButton, '取消');
assert.equal(elevatedWriteCalls, beforeUsbPrepareOnWrites, 'canceling the configured-on confirmation sends no write');
assert.match(api.getStatus().text, /已取消.*未发送写入/);
assert.equal(api.getStatus().kind, 'info');
dialogButtonReturned = '初始化并允许 S5 USB 供电';
bridge({ key: 'confirm_usb_s5_prepare_on', value: 0 });
assert.equal(elevatedWriteCalls, beforeUsbPrepareOnWrites + 1, 'accepted configured-on confirmation sends one bounded command');
assert.equal(fakeProps.F1ConsoleUsbS5Configured, 1, 'configured-on initialization preserves EC bit 0x767[4]');
assert.equal(fakeProps.F1ConsoleUsbS5, 1, 'readback remains enabled without claiming physical supply');
assert.match(api.getStatus().text, /实际供电状态无法确认/);
assert.equal(api.getStatus().kind, 'success');
assert.match(adminScripts[adminScripts.length - 1], /F1ConsoleUsbS5PrepareOnReason/);
assert.match(adminScripts[adminScripts.length - 1], /F1ConsoleUsbS5Configured/);
assert.match(adminScripts[adminScripts.length - 1], /F1ConsoleAcAutoPower/);
for (const key of ['F1ConsoleVersion', 'F1ConsoleCapabilities', 'F1ConsoleHardwareCapabilities', 'F1ConsoleAcAutoPower', 'F1ConsoleUsbS5Configured', 'F1ConsoleUsbS5PrepareReady', 'F1ConsoleUsbS5PrepareReason', 'F1ConsoleUsbS5PrepareOnReady', 'F1ConsoleUsbS5PrepareOnReason', 'F1ConsoleUsbS5']) delete fakeProps[key];
api.readProps();
api.setStatus('test error remains visible', 'error');
api.metrics();
assert.equal(api.getStatus().text, 'test error remains visible', 'routine metric polling never replaces an actionable status');
const writesBeforeRejectedMessages = adminScripts.length;
bridge({ key: 'admin', value: 'do anything' });
bridge({ key: 'keyboard_backlight', value: 1, path: '/tmp/anything' });
bridge({ key: 'keyboard_backlight', value: 99 });
bridge({ key: 'performance', value: 2 });
bridge({ key: 'zen_db', value: 40 });
bridge({ key: 'ready', value: null }, { isMainFrame: false, request: { URL: { path: '/tmp/F1Console/Contents/Resources/console/index.html', isFileURL: true } } });
bridge({ key: 'refresh', value: 0 }, { isMainFrame: true, request: { URL: { path: 'https://example.invalid/', isFileURL: false } } });
assert.equal(adminScripts.length, writesBeforeRejectedMessages, 'arbitrary commands, malformed objects, subframes, and remote frames are rejected');
assert.equal(shellCalls.some(call => call.script.includes('example.invalid')), false, 'the view cannot dispatch a URL or shell command');

// Profile preferences are per-user intent, independent of current family and hardware authorization.
fakeProps.F1ConsoleVersion = 1;
fakeProps.F1ConsoleCapabilities = 'performance:0,1,2;zen_db:20,30,40;boost:0,1';
fakeProps.F1State = 'armed';
fakeProps.F1ConsoleBoost = 0;
delete fakeProps.F1ConsolePerformance;
delete fakeProps.F1ConsoleZenDb;
api.readProps();
api.setAdminSessionForTest('denied', 0);
const writesBeforeRememberedProfiles = adminScripts.length;
const elevatedBeforeRememberedProfiles = elevatedWriteCalls;
bridge({ key: 'remember_performance', value: 0 });
bridge({ key: 'remember_zen_db', value: 40 });
assert.deepEqual(api.consoleModel().settings.performance.rememberedValue, 0, 'zero is a valid remembered performance selection');
assert.equal(api.consoleModel().settings.zen_db.rememberedValue, 40, 'the other profile family keeps its own remembered selection');
assert.equal(api.consoleModel().settings.performance.value, null, 'remembered values do not fabricate hardware readback');
assert.equal(api.consoleModel().settings.performance.available, false, 'hardware Apply remains unavailable while authorization is denied');
assert.equal(adminScripts.length, writesBeforeRememberedProfiles, 'remembering profile selections never starts a privileged writer');
assert.equal(elevatedWriteCalls, elevatedBeforeRememberedProfiles, 'remembering performs no IOKit write');

// Re-evaluate the app logic in a fresh JS runtime while retaining only the defaults suite.
const relaunchContext = vm.createContext({
  Application: { currentApplication: () => app },
  ObjC: { import() {}, unwrap: value => value && value.__nsNumber ? value.integerValue : value, deepUnwrap: value => value, registerSubclass() {} },
  NS: Object.assign({}, NS, { F1ConsoleTarget: { alloc: { get init() { return {}; } } } }),
  $: Object.assign({}, NS), Ref: () => [0], console,
});
const runtimeSource = source.slice(0, source.lastIndexOf('try{build();'));
vm.runInContext(`${runtimeSource}\nglobalThis.__restored={performance:rememberedProfileValue('performance'),zen_db:rememberedProfileValue('zen_db')};`, relaunchContext);
assert.deepEqual(JSON.parse(JSON.stringify(relaunchContext.__restored)), { performance: 0, zen_db: 40 }, 'a new app runtime restores each family from the persistent suite without applying either');
assert.equal(adminScripts.length, writesBeforeRememberedProfiles, 'restoring preferences after relaunch performs no hardware write');

for (const invalid of [3, -1, 1.5, '0']) bridge({ key: 'remember_performance', value: invalid });
for (const invalid of [21, 25, 41]) bridge({ key: 'remember_zen_db', value: invalid });
assert.equal(api.consoleModel().settings.performance.rememberedValue, 0, 'invalid profile values are rejected without replacing a saved zero');
assert.equal(api.consoleModel().settings.zen_db.rememberedValue, 40, 'invalid Zen values are rejected without changing the other family');

userDefaultsWriteFails = true;
bridge({ key: 'remember_performance', value: 1 });
assert.match(api.getStatus().text, /上次选择保存失败；结果未确认/, 'failed defaults persistence is reported to the user');
assert.equal(api.consoleModel().settings.performance.rememberedValue, 0, 'failed persistence rolls back the in-memory preference');
assert.equal(adminScripts.length, writesBeforeRememberedProfiles, 'preference persistence failure does not request admin authorization');
userDefaultsWriteFails = false;
userDefaultsStore.F1ConsoleRememberedZenDb = '30';
assert.equal(api.consoleModel().settings.zen_db.rememberedValue, null, 'corrupt string preferences are ignored rather than coerced');
userDefaultsStore.F1ConsoleRememberedZenDb = { __nsNumber: true, integerValue: 40 };

api.setAdminSessionForTest('authorized', Date.now() + 10000);
const writesBeforeUnknownFamilyApply = adminScripts.length;
assert.equal(api.dispatchCommand('apply_performance', 0), true, 'a recognized armed state permits explicit apply without family telemetry');
assert.equal(adminScripts.length, writesBeforeUnknownFamilyApply + 1, 'explicit apply uses the authorized writer even when family telemetry is absent');
assert.equal(api.write('zen_db', 21), false, 'hardware profile writes also enforce the exact finite domain');
assert.equal(api.getMetrics().storage.model, null, 'disk model is not read during the routine 3-second metrics poll');
api.buildNativeFallback('test-only fallback coverage');
assert.ok(api.getStatusLabel().stringValue.includes('test-only fallback coverage'), 'native fallback reports why it was selected');
assert.equal(nativeWindows[1].opaque, true, 'the fallback window also has an opaque surface');
assert.equal(nativeWindows[1].titlebarAppearsTransparent, false, 'the fallback uses the native titlebar');
assert.equal(api.controls.backlight.widget.minValue, 1, 'the fallback brightness slider excludes power-off');
assert.equal(api.controls.backlight.widget.maxValue, 2);
assert.equal(api.controls.stagePerformance.widget.buttonType, NS.NSRadioButton, 'native family choices use actual radio controls');
assert.equal(api.controls.stagePerformance.widget.state, 1, 'typed PowerMode 1 initially checks only Game');
assert.equal(api.controls.stageZen.widget.state, 0);
assert.equal(api.controls.boostOn.kind, 'boostTarget');
assert.equal(api.controls.boostOff.kind, 'boostTarget');
assert.equal(api.controls.boostOn.value, 1, 'native Boost on is an explicit target, never a toggle');
assert.equal(api.controls.boostOff.value, 0, 'native Boost off is an explicit target, never a toggle');
assert.equal(api.controls.boostOn.widget.title, '开启强冷');
assert.equal(api.controls.boostOff.widget.title, '关闭强冷');
assert.equal(api.controls.performance.widget.items.join(','), 'Low power,Med power,High power');
assert.equal(api.controls.applyPerformance.widget.title, '应用');
assert.equal(api.controls.applyZen.widget.title, '应用');
assert.match(source, /label\(v,'上次选择',250,y,90\)/, 'native performance selectors use the shared remembered-choice label');
assert.match(source, /profileEntryLabel=label\(p,'驱动状态：未知'/, 'native fallback starts with an unknown driver state before the first refresh');
vm.runInContext('globalThis.__performanceText = { profileEntryText, profileReadbackText };', context);
api.dispatchCommand('stage_family', 0);
assert.equal(api.getStatus().text, '已选禅模式，尚未应用');
fakeProps.F1ConsoleFirmwarePowerMode = 1;
api.readProps();
api.sync();
assert.equal(api.controls.stageZen.widget.state, 1, "native polling never overwrites the user's explicit family draft");
assert.equal(api.controls.stagePerformance.widget.state, 0);
const nativeRestoreProps = Object.assign({}, fakeProps);
Object.assign(fakeProps, {
  F1State: 'unrecognized-image-or-controls',
  F1ConsoleColdStart: 1,
  F1ConsoleCapabilities: 'preset:0,1,2,3,4,5;boost:0,1',
});
delete fakeProps.F1ConsolePerformance;
delete fakeProps.F1ConsoleZenDb;
delete fakeProps.F1ConsoleBoost;
api.readProps();
api.enabled();
assert.equal(api.consoleModel().settings.boost.value, null);
assert.equal(api.consoleModel().settings.boost.requestable, true);
assert.equal(api.controls.boostOn.widget.enabled, true, 'native fallback permits explicit Boost on with the cold token and no readback');
assert.equal(api.controls.boostOff.widget.enabled, true, 'native fallback permits explicit Boost off with the cold token and no readback');
Object.keys(fakeProps).forEach(key => delete fakeProps[key]);
Object.assign(fakeProps, nativeRestoreProps);
api.readProps();
api.sync();
api.enabled();
assert.equal(api.getReauthorizeButton().hidden, true, 'native fallback hides reauthorization while the session is valid');
api.setAdminSessionForTest('denied', 0);
api.enabled();
assert.equal(api.getReauthorizeButton().hidden, false, 'native fallback exposes explicit reauthorization after denial');
const nativeRetryPrompts = adminPreflightCalls;
adminPreflightError = 'User canceled';
methods['reauthorize:'].implementation(api.getReauthorizeButton());
assert.equal(adminPreflightCalls, nativeRetryPrompts + 1, 'native fallback reauthorization is an explicit system authorization request');
assert.equal(api.getAdminSession().state, 'denied', 'canceling native fallback reauthorization remains read-only');
assert.equal(api.getReauthorizeButton().hidden, false, 'native fallback keeps the retry action available after cancellation');
adminPreflightError = null;
api.reauthorizeExplicitly();
api.enabled();
metricOutputs['/usr/sbin/sysctl -n hw.model'] = 'MacBookProMock\n';
metricOutputs['/usr/sbin/sysctl -n machdep.cpu.brand_string'] = 'Mock Silicon CPU\n';
metricOutputs['/usr/sbin/sysctl -n hw.logicalcpu'] = '12\n';
metricOutputs['/usr/sbin/sysctl -n vm.loadavg'] = '{ 1.20 2.00 3.00 }\n';
metricOutputs['/usr/sbin/sysctl -n hw.memsize'] = '17179869184\n';
metricOutputs['/usr/bin/vm_stat'] = 'Mach Virtual Memory Statistics: (page size of 4096 bytes)\nPages free: 1000.\nPages inactive: 2000.\n';
metricOutputs['/bin/df -k /'] = 'Filesystem 1024-blocks Used Available Capacity Mounted on\r/dev/disk3s1s1 100000 40000 60000 40% /System/Volumes/Data\r';
metricOutputs['/usr/bin/pmset -g batt'] = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=123)\t82%; charging; 1:37 remaining present: true\n";
metricOutputs['/usr/sbin/system_profiler SPNVMeDataType -json'] = '{"SPNVMeDataType":[{"_name":"APPLE SSD","nvme_model":"APPLE SSD AP0512R"}]}';
api.resetMetricCache();
api.readSystemMetrics();
assert.equal(api.getMetrics().model, 'MacBookProMock');
assert.equal(api.getMetrics().cpuCount, 12);
assert.equal(api.getMetrics().memory.totalBytes, 17179869184);
assert.equal(api.getMetrics().memory.usedBytes, 17167581184);
assert.equal(api.getMetrics().storage.totalBytes, 102400000);
assert.equal(api.getMetrics().storage.freeBytes, 61440000);
assert.deepEqual(JSON.parse(JSON.stringify(api.dfStorage('Filesystem 1024-blocks Used Available Capacity Mounted on\r/dev/disk3s1s1 100000 40000 60000 40% /System/Volumes/Data\r'))), { totalBytes: 102400000, freeBytes: 61440000 }, 'df fallback parses macOS doShellScript CR-only output and APFS synthesized volume rows');
assert.ok(shellCalls.some(call => call.script === '/bin/df -k /' && call.options.alteringLineEndings === false), 'df fallback preserves original line endings');
assert.equal(api.getMetrics().battery.timeToFull, '1:37');
assert.equal(api.getMetrics().battery.timeRemaining, null);
const modelMetricCalls = shellCalls.filter(call => call.script === '/usr/sbin/sysctl -n hw.model').length;
api.readSystemMetrics();
assert.equal(shellCalls.filter(call => call.script === '/usr/sbin/sysctl -n hw.model').length, modelMetricCalls, 'slow model lookups are served from the metric cache');
bridge({ key: 'device_info', value: 0 });
assert.equal(api.getMetrics().storage.model, 'APPLE SSD AP0512R');
assert.equal(api.getMetrics().storage.interface, 'NVMe');
volumeStorageFixture = { NSURLVolumeTotalCapacityKey: 512000000000, NSURLVolumeAvailableCapacityForImportantUsageKey: 240000000000 };
api.resetMetricCache();
const dfCallsBeforeNSURL = shellCalls.filter(call => call.script === '/bin/df -k /').length;
api.readSystemMetrics();
assert.equal(api.getMetrics().storage.totalBytes, 512000000000, 'NSURL volume total capacity is used when available');
assert.equal(api.getMetrics().storage.freeBytes, 240000000000, 'APFS important-usage capacity provides available storage');
assert.equal(shellCalls.filter(call => call.script === '/bin/df -k /').length, dfCallsBeforeNSURL, 'NSURL capacities avoid the slower df fallback');
volumeStorageFixture = { NSURLVolumeTotalCapacityKey: 512000000000, NSURLVolumeAvailableCapacityKey: 180000000000 };
api.resetMetricCache();
api.readSystemMetrics();
assert.equal(api.getMetrics().storage.freeBytes, 180000000000, 'older NSURL capacity key is used when important-usage capacity is unavailable');
volumeStorageFixture = null;
api.readSystemMetrics();
assert.equal(api.getMetrics().storage.model, 'APPLE SSD AP0512R', 'regular metric polling preserves lazy disk identity data');
const storageModelBeforeFailure = api.getMetrics().storage.model;
failMetricCommands = true;
api.resetMetricCache();
api.readSystemMetrics();
assert.equal(api.getMetrics().memory.totalBytes, null, 'failed memory reads stay unknown instead of becoming zero');
assert.equal(api.getMetrics().cpuCount, null, 'failed CPU reads stay unknown instead of becoming zero');
assert.equal(api.getMetrics().storage.model, storageModelBeforeFailure, 'lazy disk identity survives a metric command failure');
failMetricCommands = false;
api.resetMetricCache();
delete fakeProps.F1ConsoleVersion;
api.readProps();
assert.equal(api.registryStatus(), 'connected', 'structured ioreg fallback reads the unique F1Profile row without a native service handle');
assert.equal(api.abi(), false, 'a present service without a numeric ABI is not compatible');
assert.ok(shellCalls.some(call => call.script.includes('/usr/sbin/ioreg -a -r -c F1Profile -l -d 1') && call.options.alteringLineEndings === false), 'ioreg plist reader uses the exact driver class and preserves plist line endings');

fakeProps.F1ConsoleVersion = '1';
fakeProps.F1State = 'armed';
api.readProps();
assert.equal(api.abi(), false, 'string ABI values are not accepted as numeric ABI evidence');
assert.equal(api.driverStatusText(), '驱动 ABI：未发布    状态：armed', 'an ABI-missing resident service is distinct from disconnected');
fakeProps.F1ConsoleVersion = 1;
api.readProps();
assert.equal(api.abi(), true, 'numeric ABI 1 enables the registry snapshot');
assert.equal(api.driverStatusText(), '驱动 ABI：1    状态：armed');
failMetricCommands = true;
api.metrics();
assert.equal(api.getStateLabel().stringValue, '驱动 ABI：1    状态：armed', 'driver status updates even when a system metric command fails');
failMetricCommands = false;
delete fakeProps.F1ConsoleVersion;
api.readProps();
assert.equal(api.abi(), false, 'a resident service without a published ABI is not treated as compatible');
assert.equal(api.driverStatusText(), '驱动 ABI：未发布    状态：armed');
fakeProps.F1ConsoleVersion = 1;
fakeProps.IOObjectClass = 'F1Profile';
delete fakeProps.IOClass;
api.readProps();
assert.equal(api.registryStatus(), 'connected', 'IOObjectClass is accepted as the archive class key');
fakeProps.IOClass = 'F1Profile';
fakeProps.IOObjectClass = 'F1Console';
api.readProps();
assert.equal(api.registryStatus(), 'unreadable', 'conflicting class fields fail closed');
fakeProps.IOObjectClass = 'F1Profile';
api.readProps();

fakeProps.F1ConsoleHardwareCapabilities = 'keyboard_backlight:0,1,2';
fakeProps.F1ConsoleKeyboardBacklight = 2;
api.readProps();
assert.equal(api.readbackKnown('keyboard_backlight'), true, 'valid numeric readback is accepted');
const adminCountBeforeUnknownWrite = adminScripts.length;
delete fakeProps.F1ConsoleKeyboardBacklight;
api.readProps();
assert.equal(api.write('keyboard_backlight', 1), false, 'missing readback prevents a write');
assert.equal(adminScripts.length, adminCountBeforeUnknownWrite, 'unknown readback never reaches the privileged writer');
fakeProps.F1ConsoleKeyboardBacklight = 2;
api.readProps();
assert.equal(api.write('keyboard_backlight', 1), true, 'a valid numeric fallback readback plus ABI permits an action');
assert.equal(adminScripts.length, adminCountBeforeUnknownWrite + 1);
assert.ok(adminScripts[adminScripts.length - 1].includes('F1ConsoleKeyboardBacklight'), 'hardware writes guard against the observed readback');
fakeProps.F1ConsoleKeyboardBacklight = 2;
fakeProps.F1ConsoleKeyboardBacklight = 0xFFFFFFFF;
api.readProps();
assert.equal(api.readbackKnown('keyboard_backlight'), false, 'unknown sentinel readback is rejected');
fakeProps.F1ConsoleKeyboardBacklight = '2';
api.readProps();
assert.equal(api.readbackKnown('keyboard_backlight'), false, 'string readback is rejected');
fakeProps.F1ConsoleKeyboardBacklight = 3;
api.readProps();
assert.equal(api.readbackKnown('keyboard_backlight'), false, 'out-of-range readback is rejected');
delete fakeProps.F1ConsoleKeyboardBacklight;

registryRows = [fakeProps, { IOClass: 'F1Profile', F1ConsoleVersion: 1 }];
api.readProps();
assert.equal(api.registryStatus(), 'ambiguous', 'duplicate registry rows fail closed');
assert.equal(api.abi(), false);
assert.equal(api.readbackKnown('keyboard_backlight'), false, 'ambiguous snapshots discard prior readbacks');
assert.equal(api.driverStatusText(), '驱动 ABI：服务重复    状态：未知');
registryRows = [];
api.readProps();
assert.equal(api.registryStatus(), 'disconnected');
assert.equal(api.driverStatusText(), '驱动 ABI：未连接    状态：未知');
registryRows = [fakeProps];
registryParseError = true;
api.readProps();
assert.equal(api.registryStatus(), 'connected', 'anchored text fallback recovers when Foundation plist decoding fails');
assert.equal(api.abi(), true);
assert.ok(shellCalls.some(call => call.script.includes('/usr/sbin/ioreg -r -c F1Profile -l -d 1 -w 0') && call.options.alteringLineEndings === false), 'text fallback uses fixed ioreg flags and preserves line endings');
registryDumpOverride = '+-o F1Profile <class F1Profile, id 1> {\n  "F1ConsoleVersion" = 1\n}\n+-o F1Profile <class F1Profile, id 2> {\n  "F1ConsoleVersion" = 1\n}';
api.readProps();
assert.equal(api.registryStatus(), 'ambiguous', 'text fallback rejects duplicate service rows');
assert.equal(api.abi(), false);
registryDumpOverride = '';
api.readProps();
assert.equal(api.registryStatus(), 'disconnected', 'empty text fallback is a confirmed disconnected state');
registryDumpOverride = '+-o F1Profile <class F1Profile, id 1> {\r  "F1ConsoleVersion" = 1\r  "F1State" = "armed"\r}';
api.readProps();
assert.equal(api.abi(), true, 'text fallback parses lone carriage-return line endings');
assert.equal(api.driverStatusText(), '驱动 ABI：1    状态：armed');
registryDumpOverride = '+-o F1Profile <class F1Profile, id 1> {\n  "F1ConsoleVersion" = 1\n  "F1ConsoleVersion" = 1\n}';
api.readProps();
assert.equal(api.registryStatus(), 'unreadable', 'text fallback rejects duplicate property rows');
registryDumpOverride = '+-o F1Console <class F1Console, id 1> {\n  "F1ConsoleVersion" = 1\n}';
api.readProps();
assert.equal(api.registryStatus(), 'unreadable', 'text fallback rejects a mismatched class');
registryDumpOverride = 'not an ioreg service row';
api.readProps();
assert.equal(api.registryStatus(), 'unreadable', 'malformed text fallback does not invent a service');
registryDumpOverride = '+-o F1Profile <class F1Profile, id 1> {\n  "F1ConsoleVersion" = 1\n  "F1State" = "armed"\n}';
registryRows = [{ F1ConsoleVersion: 1, F1State: 'armed' }];
api.readProps();
assert.equal(api.registryStatus(), 'connected', 'a plist row without a class field is verified through the independent text snapshot');
registryRows = [fakeProps];
registryDumpOverride = null;
registryParseError = false;
api.readProps();

registryParseError = true;
registryDumpOverride = '+-o F1Profile <class F1Profile, id 1> {\n  "F1ConsoleVersion" = 1\n  "F1State" = "armed"\n  "F1ConsoleProfileEntry" = "empty80"\n  "F1ConsolePresetRequest" = 7\n  "F1ConsolePresetTarget" = 4\n  "F1ConsolePresetStatus" = "applied"\n  "F1ConsoleFirmwarePowerMode" = 1\n  "F1ConsoleFirmwarePowerModeReadStatus" = "known-1"\n  "F1ConsoleRuntimeModeSelector" = 144\n  "F1ConsoleRuntimeModeFamily" = 2\n  "F1InitialA" = "126c000000000000"\n  "F1ConsoleNotAllowed" = 99\n}';
api.readProps();
assert.equal(api.getProps().F1ConsoleProfileEntry, 'empty80', 'text ioreg fallback retains the armed-profile property');
assert.equal(api.getProps().F1ConsolePresetRequest, 7, 'text ioreg fallback retains preset receipt generations');
assert.equal(api.getProps().F1ConsoleFirmwarePowerMode, 1, 'text ioreg fallback retains firmware saved-mode readback');
assert.equal(api.getProps().F1ConsoleFirmwarePowerModeReadStatus, 'known-1');
assert.equal(api.getProps().F1ConsoleRuntimeModeSelector, 144, 'text ioreg fallback keeps optional EC telemetry informational');
assert.equal(api.getProps().F1InitialA, '126c000000000000', 'text ioreg fallback keeps historical sample evidence available without classifying it');
assert.equal(Object.hasOwn(api.getProps(), 'F1ConsoleNotAllowed'), false, 'both registry readers filter through the shared property allowlist');
const oemProfileFixture = `a01e28${'00'.repeat(48)}`;
const oemProfileBytes = oemProfileFixture.match(/.{2}/g).map(value => parseInt(value, 16));
const oemSnapshotFixture = [...oemProfileBytes, 0x21, 0x10, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]
  .map(value => value.toString(16).padStart(2, '0')).join('');
registryDumpOverride = `+-o F1Profile <class F1Profile, id 1> {
  "F1ConsoleFirmwarePowerMode" = 255
  "F1ConsoleFirmwarePowerModeReadStatus" = "unset-255"
  "F1ConsoleFanProtectionRecovery" = "verified"
  "F1ConsoleOEMSampleStatus" = "sampled"
  "F1ConsoleOEMProfileRaw" = "${oemProfileFixture}"
  "F1ConsoleOEMSnapshotRaw" = "${oemSnapshotFixture}"
  "F1ConsoleOEMCurveMatch" = "no-match"
  "F1ConsoleOEMFanSelector" = 0
  "F1ConsoleOEMPL1" = 99
  "F1ConsoleOEMPL2" = 40
  "F1ConsoleOEMControlGate" = 1
  "F1ConsoleOEMProtectionControl" = 0
  "F1ConsoleOEMTableControl" = 4
  "F1ConsoleOEMTableEnabled" = 1
  "F1ConsoleOEMFanAlert" = 0
  "F1ConsoleOEMCpuFanDuty" = 73
  "F1ConsoleOEMGpuFanDuty" = 41
  "F1ConsoleOEMCpuFanRpm" = 1400
  "F1ConsoleOEMGpuFanRpm" = 800
  "F1ConsoleOEMNotAllowed" = 9
}`;
api.readProps();
const oemBridge = api.consoleModel().driver;
assert.equal(oemBridge.firmwarePowerMode, null, 'unset firmware PowerMode is not an actionable family');
assert.equal(oemBridge.firmwarePowerModeRaw, 255, 'unset-255 remains available as raw BIOS evidence');
assert.equal(oemBridge.firmwarePowerModeReadStatus, 'unset-255');
assert.equal(oemBridge.fanProtectionRecovery, 'verified', 'recovery status remains independent from gate and preset state');
assert.equal(oemBridge.oemFan.sampleStatus, 'sampled');
assert.equal(oemBridge.oemFan.selector, 0xa0);
assert.equal(oemBridge.oemFan.pl1, 0x1e);
assert.equal(oemBridge.oemFan.pl2, 0x28);
assert.equal(oemBridge.oemFan.controlGate, 0x21, 'full sample is authoritative over stale scalar mirrors');
assert.equal(oemBridge.oemFan.protectionControl, 0x10);
assert.equal(oemBridge.oemFan.tableControl, 0);
assert.equal(oemBridge.oemFan.tableEnabled, 0, 'table-enable bit is derived from the same full sample');
assert.equal(oemBridge.oemFan.cpuFanDuty, 0, 'zero duty remains distinct from a missing property');
assert.equal(oemBridge.oemFan.cpuFanRpm, 0, 'zero RPM remains distinct from a missing property');
assert.equal(oemBridge.oemFan.gpuFanDuty, 0);
assert.equal(oemBridge.oemFan.gpuFanRpm, 0);
assert.equal(oemBridge.oemFan.fanAlert, 1, 'alert bit is separate and comes from the sample gate byte');
assert.equal(oemBridge.oemFan.selectorRaw, 0xa0);
assert.equal(oemBridge.oemFan.profileRaw, oemProfileFixture);
assert.equal(oemBridge.oemFan.snapshotRaw, oemSnapshotFixture);
assert.equal(oemBridge.oemFan.curveMatch, 'no-match');
assert.equal(oemBridge.oemFan.tableEnabled, 0);
assert.equal(Object.hasOwn(api.getProps(), 'F1ConsoleOEMNotAllowed'), false, 'OEM allowlist excludes unrelated registry keys');

registryDumpOverride = '+-o F1Profile <class F1Profile, id 1> {\n  "F1ConsoleFanProtectionRecovery" = "armed"\n}';
api.readProps();
assert.equal(api.consoleModel().driver.fanProtectionRecovery, null, 'unknown recovery strings are not interpreted as idle or armed');
registryDumpOverride = '+-o F1Profile <class F1Profile, id 1> {\n  "F1ConsoleFanProtectionRecovery" = "readback-failed"\n}';
api.readProps();
assert.equal(api.consoleModel().driver.fanProtectionRecovery, 'readback-failed');

registryDumpOverride = `+-o F1Profile <class F1Profile, id 1> {
  "F1ConsoleOEMSampleStatus" = "sampled"
  "F1ConsoleOEMProfileRaw" = "${'ff'.repeat(51)}"
  "F1ConsoleOEMSnapshotRaw" = "${oemSnapshotFixture}"
  "F1ConsoleOEMCurveMatch" = "no-match"
}`;
api.readProps();
const incoherentCurveMatch = api.consoleModel().driver.oemFan;
assert.equal(incoherentCurveMatch.profileRaw, oemProfileFixture, 'snapshot prefix stays visible when its mirror disagrees');
assert.equal(incoherentCurveMatch.snapshotRaw, oemSnapshotFixture, 'raw OEM snapshot stays visible when its mirror disagrees');
assert.equal(incoherentCurveMatch.curveMatch, null, 'curve match labels require the published profile mirror to match the snapshot prefix');

registryDumpOverride = `+-o F1Profile <class F1Profile, id 1> {
  "F1ConsoleFirmwarePowerMode" = 1
  "F1ConsoleFirmwarePowerModeReadStatus" = "known-1"
  "F1ConsoleOEMSampleStatus" = "unavailable"
}`;
api.readProps();
const oemUnavailable = api.consoleModel().driver;
assert.equal(oemUnavailable.firmwarePowerMode, 1);
assert.equal(oemUnavailable.firmwarePowerModeReadStatus, 'known-1', 'BIOS reason stays independent from OEM sample status');
assert.equal(oemUnavailable.oemFan.sampleStatus, 'unavailable');
assert.equal(oemUnavailable.oemFan.cpuFanDuty, null, 'unavailable telemetry is unknown, not zero');
registryDumpOverride = `+-o F1Profile <class F1Profile, id 1> {
  "F1ConsoleOEMSampleStatus" = "sampled"
  "F1ConsoleOEMProfileRaw" = "not-a-profile"
  "F1ConsoleOEMSnapshotRaw" = "${'00'.repeat(59)}zz"
  "F1ConsoleOEMCurveMatch" = "invented"
  "F1ConsoleOEMFanSelector" = 160
  "F1ConsoleOEMControlGate" = 256
  "F1ConsoleOEMFanAlert" = 3
}`;
api.readProps();
const malformedOem = api.consoleModel().driver.oemFan;
assert.equal(malformedOem.profileRaw, null, 'malformed CPU prefix is rejected');
assert.equal(malformedOem.curveMatch, null, 'unrecognized curve identity token stays unknown');
assert.equal(malformedOem.selector, null, 'malformed full snapshot cannot fall back to the selector scalar');
assert.equal(malformedOem.controlGate, null, 'malformed full snapshot leaves control gate unknown');
assert.equal(malformedOem.fanAlert, null, 'malformed full snapshot leaves alert unknown');
registryDumpOverride = `+-o F1Profile <class F1Profile, id 1> {
  "F1ConsoleOEMSampleStatus" = "sampling"
  "F1ConsoleOEMSnapshotRaw" = "${oemSnapshotFixture}"
  "F1ConsoleOEMFanSelector" = 160
  "F1ConsoleOEMCpuFanDuty" = 75
}`;
api.readProps();
const samplingOem = api.consoleModel().driver.oemFan;
assert.equal(samplingOem.sampleStatus, 'sampling');
assert.equal(samplingOem.selector, null, 'sampling hides the previous selector until the new sample completes');
assert.equal(samplingOem.cpuFanDuty, null, 'sampling never exposes stale or partial values');
assert.equal(samplingOem.cpuFanRpm, null);
assert.equal(samplingOem.curveMatch, null, 'sample identity is hidden until the current transaction marks the sample complete');
registryDumpOverride = `+-o F1Profile <class F1Profile, id 1> {
  "F1ConsoleOEMSampleStatus" = "sampled"
  "F1ConsoleOEMSnapshotRaw" = "${['e0', ...oemSnapshotFixture.match(/.{2}/g).slice(1)].join('')}"
}`;
api.readProps();
const boostMaskedOem = api.consoleModel().driver.oemFan;
assert.equal(boostMaskedOem.selector, 0xa0, 'independent selector boost bit is masked before mode identity decoding');
assert.equal(boostMaskedOem.selectorRaw, 0xe0, 'raw selector byte remains available separately');
registryDumpOverride = null;
registryParseError = false;
api.readProps();

fakeProps.F1ConsoleHardwareCapabilities = 'zen_db:20,30,40;performance:0,1,2;boost:0,1';
api.readProps();
assert.deepEqual(Array.from(api.capabilityValues('zen_db')), [20, 30, 40]);
assert.equal(api.cap('performance'), true);
assert.equal(api.cap('usb_s5'), false);

fakeProps.F1ConsoleHardwareCapabilities = 'ec:1';
api.readProps();
assert.equal(api.cap('usb_s5'), true);
assert.equal(api.cap('typec_port'), false);
assert.equal(api.cap('battery_health'), false);
fakeProps.F1ConsoleHardwareCapabilities = 'ec:0';
fakeProps.F1ConsoleUsbS5 = 0;
api.readProps();
assert.equal(api.cap('usb_s5'), false, 'explicit EC mask denies unsupported feature');
fakeProps.F1ConsoleHardwareCapabilities = 'ec:8';
api.readProps();
assert.equal(api.cap('keyboard_power'), true, 'keyboard power shares the evidenced EC capability bit');


// Preset availability follows recognized driver state and capability, never BIOS/EC family telemetry.
Object.assign(fakeProps, {
  F1ConsoleVersion: 1,
  F1State: 'armed',
  F1ConsoleProfileEntry: 'empty80',
  F1ConsoleBoost: 0,
  F1ConsoleCapabilities: 'preset:0,1,2,3,4,5;boost:0,1',
  F1ConsolePresetRequest: 0,
  F1ConsolePresetTarget: 0,
  F1ConsolePresetStatus: 'idle',
  F1ConsoleFirmwarePowerMode: 1,
  F1ConsoleFirmwarePowerModeReadStatus: 'known-1',
  F1ConsoleTelemetryStatus: 'partial',
  F1ConsoleRuntimeModeSelector: 0x90,
  F1ConsoleRuntimeModeFamily: 2,
});
delete fakeProps.F1ConsolePerformance;
delete fakeProps.F1ConsoleZenDb;
api.readProps();
api.setAdminSessionForTest('authorized', Date.now() + 10000);
assert.equal(api.consoleModel().driver.profileEntry, 'armed-empty80', 'the known empty80 profile is reported honestly');
assert.equal(api.consoleModel().driver.firmwarePowerMode, 1, 'known firmware saved mode remains visible as read-only telemetry');
assert.equal(api.settingAvailability('performance').available, true, 'armed empty80 exposes the Game family despite unknown EFI/EC telemetry');
assert.equal(api.settingAvailability('zen_db').available, true, 'armed empty80 also exposes the Office family');
assert.equal(api.settingAvailability('performance').value, null, 'empty80 does not invent a hardware target readback');
assert.equal(api.firmwareSavedText(), 'BIOS 模式：性能模式', 'firmware readout uses only the current typed PowerMode value');
api.sync();
assert.equal(api.getFirmwareSavedLabel().stringValue, 'BIOS 模式：性能模式', 'native fallback displays the typed firmware mode');
assert.equal(context.__performanceText.profileEntryText(), '驱动已就绪');
assert.equal(context.__performanceText.profileReadbackText('performance'), '当前档位：未知');
fakeProps.F1ConsoleFirmwarePowerMode = null;
api.readProps();
assert.equal(api.firmwareSavedText(), 'BIOS 模式：未知');
assert.doesNotMatch(api.firmwareSavedText(), /known-/);
fakeProps.F1ConsoleFirmwarePowerMode = 1;
api.readProps();
assert.equal(shellCalls.some(call => call.script.includes('/usr/sbin/nvram -x')), false, 'native app does not poll legacy firmware variables');

Object.assign(fakeProps, {
  F1ConsoleProfileEntry: 'emptyA0',
  F1ConsoleCapabilities: 'preset:0,1,2,3,4,5;boost:0,1',
  F1ConsolePerformance: 1,
  F1ConsoleZenDb: 20,
  F1ConsoleBoost: 1,
  F1ConsoleFirmwarePowerMode: 255,
});
api.readProps();
assert.equal(context.__performanceText.profileReadbackText('performance'), '当前档位：Med power');
const emptyA0Model = api.consoleModel();
assert.equal(emptyA0Model.driver.state, 'armed', 'emptyA0 remains an armed profile entry, not a selected preset');
assert.equal(emptyA0Model.driver.profileEntry, 'armed-emptyA0', 'the new emptyA0 entry is named explicitly');
assert.equal(Array.from(emptyA0Model.settings.performance.supportedValues).join(','), '0,1,2', 'all three Game targets remain capability-gated');
assert.equal(Array.from(emptyA0Model.settings.zen_db.supportedValues).join(','), '20,30,40', 'all three Office targets remain capability-gated');
assert.equal(Array.from(emptyA0Model.settings.boost.supportedValues).join(','), '0,1', 'both Boost targets remain capability-gated');
assert.equal(emptyA0Model.settings.performance.value, 1, 'Game readback comes from the typed driver property');
assert.equal(emptyA0Model.settings.zen_db.value, 20, 'Office readback comes from the typed driver property');
assert.equal(emptyA0Model.settings.boost.value, 1, 'Boost readback comes from the typed driver property');
assert.equal(api.settingAvailability('performance').available, true, 'armed emptyA0 permits explicitly supported Game targets');
assert.equal(api.settingAvailability('zen_db').available, true, 'armed emptyA0 permits explicitly supported Office targets');
assert.equal(api.settingAvailability('boost').available, true, 'armed emptyA0 permits explicitly supported Boost targets');

const writesBeforeRemember = elevatedWriteCalls;
assert.equal(api.dispatchCommand('remember_performance', 0), true);
assert.equal(elevatedWriteCalls, writesBeforeRemember, 'remembering a family choice never submits hardware work');
const beforeWebApply = Number(fakeProps.F1ConsolePresetRequest);
boxedNilKeys.add('F1ConsoleZenDb');
bridge({ key: 'apply_performance', value: 0 });
boxedNilKeys.delete('F1ConsoleZenDb');
assert.equal(elevatedWriteCalls, writesBeforeRemember + 1, 'the local web bridge submits explicit Apply through the native writer');
assert.equal(fakeProps.F1ConsolePresetRequest, beforeWebApply + 1, 'the driver publishes a fresh monotonic receipt generation');
assert.equal(fakeProps.F1ConsolePresetTarget, 0, 'the first preset uses the native Low enum');
assert.equal(fakeProps.F1ConsolePerformance, 0, 'the typed target readback is verified');
assert.equal(fakeProps.F1ConsoleFirmwarePowerMode, 1, 'full-sync status is accepted only with the refreshed firmware target');
assert.equal(api.consoleModel().driver.firmwarePowerMode, 1);
assert.match(api.getStatus().text, /性能模式 · Low power/);
assert.match(adminScripts.at(-1), /F1ConsolePresetRequest/);
assert.ok(elevatedReads.some(([key, value]) => key === 'F1ConsoleZenDb' && value === undefined), 'the boxed-nil path was exercised for the missing opposite family readback');

fakeProps.F1ConsoleZenDb = 'not-a-number';
api.readProps();
keepNextPresetOpposite = 'F1ConsoleZenDb';
assert.equal(api.dispatchCommand('apply_performance', 0), false, 'a wrong-typed present opposite property is not treated as absent');
assert.equal(fakeProps.F1ConsoleZenDb, 'not-a-number', 'the malformed opposite readback remains present for verification');
delete fakeProps.F1ConsoleZenDb;
api.readProps();

const sixTargets = [
  { family: 'performance', value: 0, enumValue: 0, state: 'perf-low', property: 'F1ConsolePerformance' },
  { family: 'performance', value: 1, enumValue: 1, state: 'perf-med', property: 'F1ConsolePerformance' },
  { family: 'performance', value: 2, enumValue: 2, state: 'perf-high', property: 'F1ConsolePerformance' },
  { family: 'zen_db', value: 20, enumValue: 3, state: 'zen-20', property: 'F1ConsoleZenDb' },
  { family: 'zen_db', value: 30, enumValue: 4, state: 'zen-30', property: 'F1ConsoleZenDb' },
  { family: 'zen_db', value: 40, enumValue: 5, state: 'zen-40', property: 'F1ConsoleZenDb' },
];
for (const target of sixTargets.slice(1)) {
  const applyKey = target.family === 'performance' ? 'apply_performance' : 'apply_zen_db';
  const rememberKey = target.family === 'performance' ? 'remember_performance' : 'remember_zen_db';
  assert.equal(api.dispatchCommand(rememberKey, target.value), true, `${target.family} ${target.value} is independently remembered`);
  const requestBefore = Number(fakeProps.F1ConsolePresetRequest);
  assert.equal(api.dispatchCommand(applyKey, 0), true, `${target.family} ${target.value} explicitly applies from active/re-armed state`);
  assert.equal(fakeProps.F1ConsolePresetRequest, requestBefore + 1);
  assert.equal(fakeProps.F1ConsolePresetTarget, target.enumValue);
  assert.equal(fakeProps.F1State, target.state);
  assert.equal(fakeProps[target.property], target.value);
}
const repeatBefore = Number(fakeProps.F1ConsolePresetRequest);
assert.equal(api.dispatchCommand('apply_zen_db', 0), true, 'same-value Apply still reaches the driver for firmware reconciliation');
assert.equal(fakeProps.F1ConsolePresetRequest, repeatBefore + 1);

fakeProps.F1State = 'armed';
fakeProps.F1ConsoleProfileEntry = 'empty00';
fakeProps.F1ConsoleBoost = 1;
delete fakeProps.F1ConsolePerformance;
delete fakeProps.F1ConsoleZenDb;
delete fakeProps.F1ConsolePresetStatus;
delete fakeProps.F1ConsolePresetTarget;
delete fakeProps.F1ConsolePresetRequest;
fakeProps.F1ConsoleCapabilities = 'performance:0,1,2;zen_db:20,30,40;boost:0,1';
api.readProps();
assert.equal(api.settingAvailability('performance').available, true, 'empty00 is writable when the verified driver is armed');
assert.equal(api.settingAvailability('zen_db').available, true, 'Fn+F4 Boost on does not lock out either preset family');
api.dispatchCommand('remember_performance', 2);
assert.equal(api.dispatchCommand('apply_performance', 0), true, 'legacy no-EFI driver can apply from an armed empty00 state with Boost on');
assert.match(api.getStatus().text, /BIOS 未同步/);

fakeProps.F1State = 'armed';
delete fakeProps.F1ConsoleProfileEntry;
fakeProps.F1ConsoleBoost = 1;
fakeProps.F1ConsoleTelemetryStatus = 'unavailable';
fakeProps.F1ConsoleFirmwarePowerMode = 255;
fakeProps.F1ConsoleCapabilities = 'preset:0,1,2,3,4,5;boost:0,1';
fakeProps.F1ConsolePresetRequest = 100;
fakeProps.F1ConsolePresetTarget = 0;
fakeProps.F1ConsolePresetStatus = 'idle';
api.readProps();
assert.equal(api.settingAvailability('zen_db').available, true, 'missing profile entry and unknown EFI/EC fields are not family gates');
api.dispatchCommand('remember_zen_db', 30);
assert.equal(api.dispatchCommand('apply_zen_db', 0), true, 'both families remain explicitly requestable with unknown firmware telemetry');

fakeProps.F1State = 'perf-low';
fakeProps.F1ConsoleProfileEntry = 'preset';
fakeProps.F1ConsolePerformance = 0;
api.readProps();
assert.equal(api.settingAvailability('zen_db').available, true, 'an active preset state permits an explicit cross-family request');
api.dispatchCommand('remember_zen_db', 40);
assert.equal(api.dispatchCommand('apply_zen_db', 0), true, 'active/re-armed Game state does not require an Office-family readback first');

// The exact driver cold-start token permits only its bounded atomic preset and explicit Boost commands.
Object.assign(fakeProps, {
  F1State: 'unrecognized-image-or-controls',
  F1ConsoleProfileEntry: 'unknown',
  F1ConsoleColdStart: 1,
  F1ConsoleFirmwarePowerMode: 1,
  F1ConsoleCapabilities: 'preset:0,1,2,3,4,5;boost:0,1',
});
delete fakeProps.F1ConsolePerformance;
delete fakeProps.F1ConsoleZenDb;
delete fakeProps.F1ConsoleBoost;
assert.equal(api.rememberProfile('performance', 2), true);
api.readProps();
const coldSnapshot = api.consoleModel();
assert.equal(coldSnapshot.driver.coldStartReady, true, 'the numeric cold-start permission is exposed as a distinct capability');
assert.equal(coldSnapshot.driver.firmwarePowerMode, 1, 'the typed OEM firmware value remains the sole family selection');
assert.equal(coldSnapshot.settings.performance.value, null, 'cold capture does not invent a family readback');
assert.equal(coldSnapshot.settings.performance.requestable, true, 'cold preset readiness is separately exposed from readback');
assert.equal(coldSnapshot.settings.boost.value, null, 'cold capture does not invent an initial Boost readback');
assert.equal(coldSnapshot.settings.boost.requestable, true, 'cold token allows guarded explicit Boost targets without a prior readback');
const coldApplyBefore = Number(fakeProps.F1ConsolePresetRequest);
assert.equal(api.dispatchCommand('apply_performance', 0), true, 'a cold preset uses the explicitly advertised atomic preset enum');
assert.equal(fakeProps.F1ConsolePresetRequest, coldApplyBefore + 1);
assert.equal(fakeProps.F1ConsolePresetTarget, 2);
assert.match(adminScripts.at(-1), /F1ConsoleColdStart/,
  'the elevated preset writer rechecks the cold-start token immediately before submission');

fakeProps.F1State = 'unrecognized-image-or-controls';
fakeProps.F1ConsoleProfileEntry = 'unknown';
delete fakeProps.F1ConsolePerformance;
delete fakeProps.F1ConsoleZenDb;
delete fakeProps.F1ConsoleBoost;
api.readProps();
assert.equal(api.settingAvailability('boost').value, null, 'Boost still has no prior state readback');
assert.equal(api.settingAvailability('boost').available, true, 'cold token keeps Boost requestable without a prior state readback');
assert.equal(api.dispatchCommand('boost', 1), true, 'explicit set-on is allowed through the guarded cold writer');
assert.equal(fakeProps.F1ConsoleBoost, 1, 'Boost set-on is verified from a typed readback');
assert.match(adminScripts.at(-1), /F1ConsoleColdStart/);
assert.doesNotMatch(adminScripts.at(-1), /F1ConsoleBoost/,
  'the preflight does not require the Boost readback to exist before the explicit request');
assert.equal(api.dispatchCommand('boost', 0), true, 'explicit set-off is also available and read back');
assert.equal(fakeProps.F1ConsoleBoost, 0);

fakeProps.F1State = 'cold-start-ready';
api.readProps();
assert.equal(api.consoleModel().driver.coldStartReady, true, 'the distinct ready state is accepted only with the numeric cold-start token');
const coldReadyRequestBefore = Number(fakeProps.F1ConsolePresetRequest);
assert.equal(api.dispatchCommand('apply_performance', 1), true, 'the exact ready state allows an advertised cold-start preset');
assert.equal(fakeProps.F1ConsolePresetRequest, coldReadyRequestBefore + 1);
assert.match(adminScripts.at(-1), /cold-start-ready/, 'the elevated preset preflight explicitly accepts the exact cold-start-ready state');

for (const blockedState of ['waiting-power', 'fault', 'unrecognized-image-or-controls', 'cold-start-ready']) {
  delete fakeProps.F1ConsoleColdStart;
  fakeProps.F1State = blockedState;
  api.readProps();
  const requestBefore = Number(fakeProps.F1ConsolePresetRequest);
  assert.equal(api.settingAvailability('performance').available, false, `${blockedState} is not a recognized safe write state`);
  assert.equal(api.settingAvailability('performance').reason, '驱动尚未就绪');
  assert.equal(api.settingAvailability('boost').reason, '驱动尚未就绪');
  assert.equal(api.dispatchCommand('apply_performance', 0), false);
  assert.equal(api.getStatus().text, '驱动尚未就绪');
  assert.equal(fakeProps.F1ConsolePresetRequest, requestBefore);
}

const savedProfileCapabilities = [fakeProps.F1ConsoleHardwareCapabilities, fakeProps.F1ConsoleCapabilities];
fakeProps.F1ConsoleHardwareCapabilities = 'performance:3';
fakeProps.F1ConsoleCapabilities = '';
api.readProps();
assert.equal(vm.runInContext("capabilityFailure('performance')", context), '驱动未公布可用档位；未发送写入');
fakeProps.F1ConsoleHardwareCapabilities = savedProfileCapabilities[0];
fakeProps.F1ConsoleCapabilities = savedProfileCapabilities[1];
api.readProps();

fakeProps.F1State = 'armed';
fakeProps.F1ConsoleProfileEntry = 'empty80';
api.readProps();
let requestBefore = Number(fakeProps.F1ConsolePresetRequest);
staleNextPresetReceipt = true;
assert.equal(api.dispatchCommand('apply_performance', 0), false, 'a same-target stale receipt generation is rejected');
assert.equal(fakeProps.F1ConsolePresetRequest, requestBefore);
nextPresetTargetOverride = 5;
assert.equal(api.dispatchCommand('apply_performance', 0), false, 'a fresh receipt for another target is rejected');
Object.assign(fakeProps,{F1ConsolePresetWorkMs:4127,F1ConsolePresetEcMs:4104,F1ConsolePresetEfiMs:23});
fakeProps.F1ConsolePresetEcBreakdown='CTXT:10/1000 MARK:6/1800 CCTX:29/360 SCAS:26/240';
assert.equal(api.dispatchCommand('apply_performance', 0), true);
assert.match(api.getStatus().text,/应用处理 \d+ ms；其中 EC 4104 ms，EFI 23 ms/);
assert.match(api.getStatus().text,/现场 1000，标记 1800，逐步读表 360，写入核对 240，其他 704 ms/);
fakeProps.F1ConsolePresetEcBreakdown+=' OWIT:2/500';
assert.equal(api.dispatchCommand('apply_performance', 0), true);
assert.match(api.getStatus().text,/写入核对 240，选档核对 500，其他 204 ms/);
fakeProps.F1ConsolePresetEcBreakdown+=' OSET:1/20';
assert.equal(api.dispatchCommand('apply_performance', 0), true);
assert.match(api.getStatus().text,/原厂顺序写入 20，其他 184 ms/);
fakeProps.F1ConsolePresetEcBreakdown+=' CBEG:1/140';
assert.equal(api.dispatchCommand('apply_performance', 0), true);
assert.match(api.getStatus().text,/原厂顺序写入 20，首次接管 140，其他 44 ms/);
fakeProps.F1ConsolePresetEcBreakdown=fakeProps.F1ConsolePresetEcBreakdown.replace('CBEG:1/140','CBEG:0/0');
assert.equal(api.dispatchCommand('apply_performance', 0), true);
assert.match(api.getStatus().text,/原厂顺序写入 20，其他 184 ms/);
fakeProps.F1ConsolePresetEcMs=100;
assert.equal(api.dispatchCommand('apply_performance', 0), true);
assert.match(api.getStatus().text,/驱动 4127 ms/);
assert.doesNotMatch(api.getStatus().text,/其中 EC/);
for (const key of ['F1ConsolePresetWorkMs','F1ConsolePresetEcMs','F1ConsolePresetEfiMs','F1ConsolePresetEcBreakdown']) delete fakeProps[key];

for (const [status, message] of [
  ['ec-applied-efi-unavailable', /EFI 服务不可用/],
  ['ec-applied-efi-schema-invalid', /变量结构不受支持/],
  ['ec-applied-efi-read-failed', /PowerMode 读回失败/],
  ['ec-applied-efi-write-failed', /BIOS 未同步（PowerMode 写入返回错误）/],
  ['ec-applied-efi-unverified', /PowerMode 目标值未验证/],
]) {
  nextPresetStatus = status;
  requestBefore = Number(fakeProps.F1ConsolePresetRequest);
  assert.equal(api.dispatchCommand('apply_performance', 0), true, `${status} remains an explicitly reported EC success`);
  assert.equal(fakeProps.F1ConsolePresetRequest, requestBefore + 1);
  assert.match(api.getStatus().text, message);
  assert.match(api.getStatus().text, /部分成功：档位已下发；BIOS/);
  assert.equal(api.getStatus().kind, 'info');
}

nextPresetFirmwareOverride = 0;
assert.equal(api.dispatchCommand('apply_performance', 0), false, 'applied status requires matching refreshed firmware readback');

fakeProps.F1ConsoleCapabilities = 'performance:0,1,2;zen_db:20,30,40';
fakeProps.F1State = 'armed';
fakeProps.F1ConsoleProfileEntry = 'empty80';
delete fakeProps.F1ConsolePresetRequest;
delete fakeProps.F1ConsolePresetTarget;
delete fakeProps.F1ConsolePresetStatus;
api.readProps();
const legacyRequestBefore = Number(fakeProps.F1ConsolePresetRequest || 0);
api.dispatchCommand('remember_zen_db', 20);
assert.equal(api.dispatchCommand('apply_zen_db', 0), true, 'legacy/noEFI driver path remains available with explicit EC-only confirmation');
assert.equal(fakeProps.F1ConsoleZenDb, 20);
assert.equal(Number(fakeProps.F1ConsolePresetRequest || 0), legacyRequestBefore, 'legacy path never pretends to have an atomic firmware receipt');
assert.match(api.getStatus().text, /档位已下发：禅模式 · 20 dB/);
assert.match(api.getStatus().text, /未同步/);

const displayPopup = api.controls.displayEffect;
assert.deepEqual(Array.from(displayPopup.values), [0, 1, 2, 3, 4, 5, 6, 7]);
assert.deepEqual(displayPopup.widget.items, ['自定义', '标准', '多彩模式', '视频模式', '上网模式', '护眼模式', '电影模式', '照片模式']);
assert.equal(api.controls.displayMaster.widget.title, '色彩增强');
assert.equal(api.controls.displayReset.widget.title, '恢复默认');
for (const key of ['brightness', 'temperature', 'gamma', 'red', 'blue', 'green']) assert.equal(api.controls['display_' + key].command, 'display_' + key);
assert.equal(api.controls.display_saturation, undefined, 'independent saturation is not a native display command');
assert.equal(api.controls.displayEnable, undefined, 'there is only one display master switch');
assert.equal(api.controls.displayMode1, undefined, 'effects use one dropdown rather than duplicate mode buttons');
api.dispatchCommand('remember_performance', 0);
api.sync();
assert.equal(displayPopup.widget.index, 1, 'timer sync preserves the selected Standard effect');
assert.equal(api.controls.osd.widget.state, 0, 'timer sync follows the local OSD marker');

fakeProps.F1ConsoleHardwareCapabilities = '';
fakeProps.F1ConsoleUsbS5 = 0;
delete fakeProps.F1ConsolePerformance;
api.readProps();
assert.equal(api.cap('usb_s5'), true, 'explicit F1ConsoleUsbS5 alias remains supported at value zero');
api.controls.performance.widget.selectItemAtIndex = index => { api.controls.performance.widget.index = index; };
api.sync();
assert.equal(api.controls.performance.widget.index, 0, 'preference dropdown restores the remembered selection without claiming it is active');
assert.equal(api.settingAvailability('performance').value, null, 'remembered dropdown state never fabricates active hardware readback');

const baseCurve = [0, 1, 1, 0, 1, 1, 0, 1, 1];
const defaults = { brightness: 0, temperature: 0, gamma: 0, red: 0, green: 0, blue: 0 };
const asHostObject = value => JSON.parse(JSON.stringify(value));
assert.deepEqual(Array.from(api.gammaChannels(baseCurve, 1, defaults)), baseCurve, 'zero adjustments preserve the calibrated baseline exactly');
for (const key of Object.keys(defaults)) {
  for (const direction of [-20, 20]) {
    const values = Object.assign({}, defaults, { [key]: direction });
    const curve = api.gammaChannels(baseCurve, 0, values);
    assert.ok(api.validDisplayCurve(curve), `${key} ${direction} produces a finite valid curve`);
    assert.notDeepEqual(Array.from(curve), baseCurve, `${key} ${direction} changes the normalized output independently`);
  }
}
const lowGammaBaseline = [0, 1, 0.1, 0, 1, 0.12, 0, 1, 0.18];
assert.deepEqual(Array.from(api.gammaChannels(lowGammaBaseline, 1, defaults)), lowGammaBaseline, 'neutral adjustments retain valid calibrated gamma below 0.25');
assert.equal(api.validDisplayCurve([0, 1, NaN, 0, 1, 1, 0, 1, 1]), false, 'non-finite curves are rejected before writes');
assert.equal(api.validDisplayCurve([0, 1, 0, 0, 1, 1, 0, 1, 1]), false, 'invalid gamma values are rejected before writes');
assert.equal(api.validDisplayCurve(api.gammaChannels(baseCurve, 0, Object.assign({}, defaults, { red: NaN }))), false, 'invalid input values never produce a writable curve');

let setCalls = 0;
NS.CGDisplayIsBuiltin = () => 0;
NS.CGSetDisplayTransferByFormula = (_id, ...values) => { setCalls++; currentCurve = values; return 0; };
assert.equal(api.applyDisplay(5, { temperature: 20 }), false, 'external display must fail closed');
assert.equal(setCalls, 0, 'external display must never be updated');
NS.CGDisplayIsBuiltin = () => 1;
NS.CGSetDisplayTransferByFormula = (_id, ...values) => { setCalls++; currentCurve = values; return 0; };
const writesBeforeMismatch = setCalls;
NS.CGSetDisplayTransferByFormula = () => { setCalls++; currentCurve = [0, 0.8, 0.9, 0, 1, 1, 0, 1, 1]; return 0; };
assert.equal(api.applyDisplay(0, defaults), false, 'a mismatched system readback is not claimed as owned');
assert.equal(setCalls, writesBeforeMismatch + 1, 'a mismatched readback never triggers a speculative second write');
assert.equal(api.getDisplayState().owned, false);
currentCurve = baseCurve.slice();
NS.CGSetDisplayTransferByFormula = (_id, ...values) => { setCalls++; currentCurve = values; return 0; };
assert.equal(api.applyDisplay(5, Object.assign({}, defaults, { temperature: 20 })), true);
currentCurve[1] = 0.5;
const changedByOther = setCalls;
assert.equal(api.restoreDisplay(), false, 'foreign curve changes must not be overwritten');
assert.equal(setCalls, changedByOther);
assert.equal(api.applyDisplay(0, defaults), true);
assert.equal(api.restoreDisplay(), true);
const afterRestore = setCalls;
assert.equal(api.restoreDisplay(), false, 'restore is owned-only');
assert.equal(setCalls, afterRestore);
const changedSystemCurve = [0, 0.9, 0.92, 0, 1, 1, 0, 0.95, 0.96];
currentCurve = changedSystemCurve.slice();
assert.equal(api.applyDisplay(0, defaults), true, 'a later takeover recaptures the current system curve');
assert.equal(api.restoreDisplay(), true);
assert.deepEqual(currentCurve, changedSystemCurve, 'restore returns to the curve captured by the later takeover');
assert.equal(api.applyDisplay(0, Object.assign({}, defaults, { red: 10 })), true);
currentCurve[1] = 0.4;
assert.equal(api.restoreDisplay(), false, 'test setup clears its foreign display-curve ownership');
currentCurve = [0, 1, 1, 0, 1, 1, 0, 1, 1];

// One master, one effect dropdown, native sliders, and baseline-only restoration.
assert.equal(api.dispatchCommand('display_brightness', 20), false, 'display adjustments are declined while the master is off');
for (const value of [0, 20, 50, NaN, '50']) {
  assert.equal(api.dispatchCommand('display_saturation', value), false, 'unsupported saturation is always rejected');
}
const writesWhileOff = setCalls;
assert.equal(api.dispatchCommand('display_effect', 5), true, 'an effect preset can be selected before enabling');
assert.equal(setCalls, writesWhileOff, 'selecting an effect while off does not write the display curve');
assert.equal(api.getDisplayState().mode, 5);
assert.equal(api.getDisplayState().values.temperature, 24, 'the selected preset reflects its real curve adjustment');
assert.equal(api.getDisplayState().values.saturation, undefined, 'saturation never enters the system display state');
assert.equal(api.dispatchCommand('display_effect', 1), true);
assert.deepEqual(asHostObject(api.getDisplayState().values), defaults, 'Standard is an exact identity preset over the calibrated baseline');
const masterTag = api.controls.displayMaster.widget.tag;
methods['action:'].implementation({ tag: masterTag, state: NS.NSControlStateValueOn });
assert.equal(api.getDisplayState().enabled, true);
assert.ok(api.getDisplayState().owned);
for (const mode of [2, 3, 4, 5, 6, 7]) {
  const beforePreset = currentCurve.slice();
  assert.equal(api.dispatchCommand('display_effect', mode), true, 'an OEM display preset is accepted');
  assert.equal(api.getDisplayState().mode, mode);
  assert.notDeepEqual(currentCurve, beforePreset, 'each OEM display preset applies a transfer curve');
  assert.equal(api.getDisplayState().values.saturation, undefined, 'presets do not introduce independent saturation');
}
assert.equal(api.dispatchCommand('display_effect', 1), true, 'Standard remains an identity preset');
assert.deepEqual(currentCurve, baseCurve);
const brightnessTag = api.controls.display_brightness.widget.tag;
methods['action:'].implementation({ tag: brightnessTag, doubleValue: 20 });
assert.equal(api.getDisplayState().values.brightness, 20);
assert.equal(api.getDisplayState().mode, 0, 'manual adjustment changes the dropdown to Custom');
assert.notDeepEqual(currentCurve, baseCurve);
const resetTag = api.controls.displayReset.widget.tag;
methods['action:'].implementation({ tag: resetTag });
assert.equal(api.getDisplayState().mode, 1);
assert.deepEqual(asHostObject(api.getDisplayState().values), defaults);
assert.equal(api.getDisplayState().enabled, true, 'restoring defaults keeps the master enabled');
assert.deepEqual(currentCurve, baseCurve, 'reset returns to the captured calibration baseline');

// Write failures cannot masquerade as a successful reset or disable.
methods['action:'].implementation({ tag: api.controls.display_gamma.widget.tag, doubleValue: 15 });
const retainedValues = asHostObject(api.getDisplayState().values);
NS.CGSetDisplayTransferByFormula = () => { setCalls++; return 1; };
assert.equal(api.resetDisplay(), false, 'reset reports a failed system write');
assert.deepEqual(asHostObject(api.getDisplayState().values), retainedValues, 'a failed reset keeps the prior selected settings');
methods['action:'].implementation({ tag: masterTag, state: NS.NSControlStateValueOff });
assert.equal(api.getDisplayState().enabled, false);
assert.equal(api.getStatus().kind, 'error', 'failed restoration never reports a successful off status');
assert.match(api.getStatus().text, /未确认关闭/);
NS.CGSetDisplayTransferByFormula = (_id, ...values) => { setCalls++; currentCurve = values; return 0; };
assert.equal(api.restoreDisplay(), true, 'the retained owner can safely retry restoration');
assert.deepEqual(currentCurve, baseCurve);

// An external monitor becoming main must not block restoration of the old owned built-in ID.
mainId = 7;
methods['action:'].implementation({ tag: masterTag, state: NS.NSControlStateValueOn });
methods['action:'].implementation({ tag: displayPopup.widget.tag, indexOfSelectedItem: 6 });
mainId = 8;
const beforeExternalDisable = setCalls;
methods['action:'].implementation({ tag: masterTag, state: NS.NSControlStateValueOff });
assert.ok(setCalls > beforeExternalDisable, 'external-main disable restores only the old owned built-in');
mainId = 7;

assert.equal(api.persistOSD(true), true, 'OSD enable reports marker readback');
assert.equal(marker, true);
assert.equal(api.osd(), true, 'numeric Objective-C BOOL 1 reads as enabled');
assert.equal(api.persistOSD(false), true, 'OSD disable reports marker removal');
assert.equal(marker, false);
assert.equal(api.osd(), false, 'numeric Objective-C BOOL 0 reads as disabled');
marker = true;
markerContent = ' 0 \n';
assert.equal(api.osd(), false, 'the app and helper both interpret marker content 0 as off');
markerContent = '';
assert.equal(api.osd(), true, 'an empty marker retains the helper legacy behavior');
markerContent = 'unexpected';
assert.equal(api.osdState(), null, 'unknown marker contents remain indeterminate');
assert.equal(api.getOSDError(), 'OSD 标记内容无法识别');
assert.equal(api.persistOSD(false), true, 'disabling removes a malformed marker file');
assert.equal(marker, false);
marker = true;
markerContent = '1\n';
markerReadFails = true;
assert.equal(api.persistOSD(false), true, 'disabling removes an unreadable ordinary marker file');
assert.equal(marker, false);
markerReadFails = false;
marker = true;
markerDirectory = true;
const removesBeforeDirectory = markerRemoveCalls;
assert.equal(api.persistOSD(false), false, 'disabling never removes a directory at the marker path');
assert.equal(marker, true);
assert.equal(markerRemoveCalls, removesBeforeDirectory);
assert.match(api.getOSDError(), /是目录/);
marker = false;
markerDirectory = false;
markerContent = '';
osdWriteResult = 0;
api.controls.osd.widget.tag = 93;
methods['action:'].implementation({ tag: 93, state: 1 });
assert.equal(marker, false, 'failed atomic write does not claim the marker was written');
assert.equal(api.getStatusLabel().stringValue, 'OSD 状态写入失败：无法原子写入 OSD 标记', 'the UI reports the fixed helper write failure');
osdWriteResult = 1;
osdCreateResult = 0;
assert.equal(api.persistOSD(true), false, 'failed directory creation is reported');
assert.equal(api.getOSDError(), '无法创建 OSD 配置目录或临时标记');
osdCreateResult = 1;
assert.ok(shellCalls.some(call => call.script.includes("'/tmp/F1Console/Contents/Resources/osd-marker.sh'")), 'OSD helper path is fixed to the launcher-provided resources directory');
assert.ok(helperCalls.every(operation => ['read', 'enable', 'disable'].includes(operation)), 'OSD helper accepts only the fixed operation enums');

// Exercise the real action handler for a non-local command and verify readback.
api.controls.performance = { widget: { tag: 41 }, kind: 'popup', command: 'performance', cap: 'performance', values: [0, 1, 2] };
fakeProps.F1ConsoleVersion = 1;
fakeProps.F1Capabilities = 'resident-v3,console-v1';
fakeProps.F1ConsoleFirmwareReaderVersion = 1;
fakeProps.F1ConsoleFirmwarePowerMode = 1;
fakeProps.F1InitialA = fakeProps.F1InitialB = '126c' + '00'.repeat(58);
fakeProps.F1State = 'armed';
fakeProps.F1ConsoleHardwareCapabilities = 'performance:0,1,2';
fakeProps.F1ConsolePerformance = 0;
fakeProps.F1ConsoleBoost = 0;
delete fakeProps.F1ConsolePerformance;
api.readProps();
api.dispatchCommand('remember_performance', 1);
assert.equal(api.getProps().F1ConsoleBoost, 0, 'profile write test setup retains the known boost guard');
const adminCountBeforeProfileWrite = adminScripts.length;
const elevatedWritesBeforeProfile = elevatedWriteCalls;
methods['action:'].implementation({ tag: api.controls.applyPerformance.widget.tag });
assert.equal(writes > 0, true);
assert.equal(adminScripts.length, adminCountBeforeProfileWrite + 1, 'the selected hardware action uses the privileged writer');
assert.equal(elevatedWriteCalls, elevatedWritesBeforeProfile + 1, 'the native writer reaches the driver: '+api.getStatus().text);
const profileScript = adminScripts[adminCountBeforeProfileWrite];
assert.ok(profileScript.includes('F1State'), 'profile writes recheck the resident state');
assert.equal(profileScript.includes('F1ConsoleBoost'),false,'no unrelated family-inference precondition');
fakeProps.F1ConsoleCapabilities = 'touchpad_hotkey:0,1';
fakeProps.F1ConsoleTouchpadHotkey = 0;
api.readProps();
mismatchNextWriteCommand = 'touchpad_hotkey';
const elevatedWritesBeforeMismatch = elevatedWriteCalls;
assert.equal(api.write('touchpad_hotkey', 1), false, 'a successful IOKit result without matching readback is not reported as applied');
assert.equal(elevatedWriteCalls, elevatedWritesBeforeMismatch + 1, 'the mismatched readback is tested after a successful native IOKit write call');
assert.equal(fakeProps.F1ConsoleTouchpadHotkey, 0, 'mocked mismatch leaves the readback unchanged');
assert.match(api.getStatus().text, /touchpad_hotkey/);
assert.doesNotMatch(api.getStatus().text, /USB S5/, 'non-USB write failures do not get mislabeled as USB S5');
fakeProps.F1ConsoleCapabilities = 'performance:0,1,2';
fakeProps.F1ConsoleHardwareCapabilities = 'performance:0,1,2';
api.readProps();
elevatedServiceCount = 2;
assert.equal(api.write('performance', 2), false, 'duplicate services fail in the generated privileged preflight');
assert.equal(elevatedWriteCalls, elevatedWritesBeforeProfile + 2, 'duplicate service selection never applies a write');
elevatedServiceCount = 1;

fakeProps.F1ConsoleVersion = 1;
fakeProps.F1ConsoleHardwareCapabilities = 'ec:8';
fakeProps.F1ConsoleKeyboardBacklight = 1;
api.readProps();
api.setAdminSessionForTest('denied', 0);
api.enabled();
const deniedSnapshot = api.consoleModel();
assert.equal(deniedSnapshot.driver.authorization.state, 'denied', 'authorization denial is reported in driver status');
assert.equal(deniedSnapshot.settings.keyboard_backlight.value, 1, 'read-only mode retains the verified hardware value');
assert.equal(deniedSnapshot.settings.keyboard_backlight.available, false, 'hardware controls are unavailable without authorization');
assert.match(deniedSnapshot.settings.keyboard_backlight.reason, /仅可查看/);
const deniedScripts = adminScripts.length;
const deniedPrompts = adminPreflightCalls;
const deniedOSDCalls = helperCalls.length;
assert.equal(api.persistOSD(true), true, 'OSD remains an ordinary-user action after admin authorization is denied');
assert.equal(api.persistOSD(false), true, 'OSD can still be restored without admin authorization');
assert.ok(helperCalls.length >= deniedOSDCalls + 2, 'OSD operations continue through the normal local helper');
assert.equal(adminPreflightCalls, deniedPrompts, 'OSD actions do not request administrator authorization');
assert.equal(api.write('keyboard_backlight', 2), false, 'denied authorization fails closed for a hardware write');
assert.equal(adminScripts.length, deniedScripts, 'denied authorization never runs a privileged writer');
assert.equal(adminPreflightCalls, deniedPrompts, 'hardware clicks never prompt after denial');
adminPreflightError = 'User canceled';
const explicitRetryPrompts = adminPreflightCalls;
bridge({ key: 'authorize', value: 0 });
assert.equal(adminPreflightCalls, explicitRetryPrompts + 1, 'explicit footer authorization action retries the startup preflight');
assert.equal(api.getAdminSession().state, 'denied', 'canceling explicit reauthorization remains read-only');
assert.equal(adminScripts.length, deniedScripts, 'reauthorization performs no driver write');
adminPreflightError = null;
const secondRetryPrompts = adminPreflightCalls;
bridge({ key: 'authorize', value: 0 });
assert.equal(adminPreflightCalls, secondRetryPrompts + 1, 'a second explicit action can start a fresh system authorization request');
assert.equal(api.getAdminSession().state, 'authorized');
assert.equal(api.write('keyboard_backlight', 2), true, 'successful explicit reauthorization restores bounded hardware writes');
const beforeExpiry = adminPreflightCalls;
vm.runInContext('Date.now = () => '+(Date.now()+1000*60*60*24*30),context);
assert.equal(api.write('keyboard_backlight', 1), true, 'an old wall-clock deadline cannot expire this task grant');
assert.equal(api.getAdminSession().state, 'authorized');
assert.equal(adminPreflightCalls, beforeExpiry, 'ordinary writes never elevate');
const beforeRemoteRetry = adminPreflightCalls;
bridge({ key: 'authorize', value: 0 }, { isMainFrame: true, request: { URL: { path: 'https://example.invalid/', isFileURL: false } } });
assert.equal(adminPreflightCalls, beforeRemoteRetry, 'remote frames cannot request an authorization prompt');
bridge({ key: 'authorize', value: 0 });
assert.equal(adminPreflightCalls,beforeExpiry,'an active session never requests authorization again');
writerAuthorizationError = 'revoked';
const beforeWriterAuthorizationCancel = adminScripts.length;
assert.equal(api.write('keyboard_backlight', 1), false, 'canceling an OS reauthentication during a writer call fails closed');
assert.equal(api.getAdminSession().state, 'denied', 'write-time authorization cancellation latches the session read-only');
assert.equal(adminScripts.length, beforeWriterAuthorizationCancel + 1, 'the canceled writer authorization is attempted once');
const afterWriterAuthorizationCancel = adminScripts.length;
assert.equal(api.write('keyboard_backlight', 1), false, 'later hardware clicks stay read-only after cancellation');
assert.equal(adminScripts.length, afterWriterAuthorizationCancel, 'later hardware clicks do not trigger repeated authorization prompts');
writerAuthorizationError = null;
const beforeRenewAfterWriterCancel = adminPreflightCalls;
bridge({ key: 'authorize', value: 0 });
assert.equal(adminPreflightCalls, beforeRenewAfterWriterCancel + 1, 'only explicit reauthorization retries after a writer-time cancellation');
assert.equal(api.getAdminSession().state, 'authorized');

methods['applicationWillTerminate:'].implementation();
assert.equal(granted,false,'quit revokes the driver grant');
assert.equal(api.write('keyboard_backlight',2),false,'a revoked task cannot write');
const beforeMissing=adminPreflightCalls;
elevatedServiceCount=0;
api.reauthorizeExplicitly();
assert.equal(api.adminSessionAvailable(),false);
assert.equal(adminPreflightCalls,beforeMissing,'no system prompt for an unavailable driver');
elevatedServiceCount=1;

// The local marker suppresses every notification path, including faults.
const jobs=[];
context.$.NSFileHandle={fileHandleWithNullDevice:{}};
context.$.NSTask={alloc:{get init(){return {isRunning:true,launchAndReturnError(){
  assert.deepEqual(Array.from(this.arguments).slice(0,2),['--','/tmp/F1Console/Contents/Resources/Notifications/Install-Notifications.command']);
  assert.equal(this.executableURL.path,'/bin/bash');jobs.push(this);return true;
}};}}};
const noticeCheck=()=>vm.runInContext("startNoticeTask('--app-state','checking')",context);
const noticeDone=code=>{Object.assign(jobs.at(-1),{isRunning:false,terminationStatus:code});vm.runInContext('finishNoticeTask()',context);};
const lastFlag=()=>jobs.at(-1).arguments[2], beforeNotices=alertCount, beforeNoticeWrites=writes;
noticeCheck();noticeDone(10);assert.equal(lastFlag(),'--app-install');assert.equal(alertCount,beforeNotices+1);
noticeDone(1);noticeCheck();noticeDone(10);assert.equal(alertCount,beforeNotices+1);noticeDone(0);
noticeCheck();noticeDone(11);assert.equal(lastFlag(),'--app-install');noticeDone(0);
noticeCheck();const healthyCount=jobs.length;noticeDone(0);assert.equal(jobs.length,healthyCount);
bridge({key:'notice_remove',value:9});assert.equal(jobs.length,healthyCount);
bridge({key:'notice_remove',value:0});assert.equal(lastFlag(),'--uninstall');bridge({key:'notice_install',value:0});assert.equal(lastFlag(),'--uninstall');
noticeDone(0);noticeCheck();const offCount=jobs.length;noticeDone(12);assert.equal(jobs.length,offCount);
assert.equal(api.consoleModel().notifications.canRemove,false);
bridge({key:'notice_install',value:0});assert.equal(lastFlag(),'--app-reinstall');noticeDone(0);
assert.equal(api.consoleModel().notifications.canRemove,true);assert.equal(writes,beforeNoticeWrites);

const diagTasks=[],diagReads=[],observed=new Set(),diagFlags={
 diag_status:['Diagnostics/Check-Console-Status.command'],diag_route:['Diagnostics/Check-Key-Route.command'],
 diag_f5:['Notifications/Install-Notifications.command','--check'],diag_f4:['Notifications/Install-Notifications.command','--check-fan'],
 diag_pad:['Notifications/Install-Notifications.command','--check-pad']};
context.$.NSFileHandleReadCompletionNotification='read';context.$.NSFileHandleNotificationDataItem='data';
context.$.NSNotificationCenter={defaultCenter:{addObserverSelectorNameObject(_t,sel,_n,r){assert.equal(sel,'diagnosticOutput:');observed.add(r);},
 removeObserverNameObject(_t,_n,r){observed.delete(r);}}};
context.$.NSPipe={get pipe(){const r={isEqual:o=>r===o,get readInBackgroundAndNotify(){this.armed=true;},get closeFile(){this.closed=true;}};
 diagReads.push(r);return {fileHandleForReading:r};}};
context.$.NSMutableData={get data(){return {bytes:Buffer.alloc(0),get length(){return this.bytes.length;},appendData(b){this.bytes=Buffer.concat([this.bytes,b]);}};}};
context.$.NSString.alloc={initWithDataEncoding:m=>{try{return new TextDecoder('utf-8',{fatal:true}).decode(m.bytes);}catch(_){return null;}}};
context.$.NSTask={alloc:{get init(){return {isRunning:false,terminationStatus:0,launchAndReturnError(){diagTasks.push(this);this.isRunning=true;return true;},get terminate(){this.isRunning=false;}};}}};
let copied='';context.$.NSPasteboardTypeString='str';context.$.NSPasteboard={generalPasteboard:{setStringForType(t){copied=String(t);return true;}}};
const dmsg=(key,value=0)=>bridge({key,value}),dm=()=>api.consoleModel().diagnostics;
const readChunk=(r,b)=>methods['diagnosticOutput:'].implementation({object:r,userInfo:{objectForKey:k=>String(k)==='data'?b:null}});
dmsg('diag_invalid');dmsg('diag_f4',1);dmsg('diag_status','0');
assert.equal(diagTasks.length,0);
for(const [key,[path,flag]] of Object.entries(diagFlags)){
 dmsg(key);const r=diagReads.at(-1),task=diagTasks.at(-1),count=diagTasks.length;
 assert.deepEqual(Array.from(task.arguments),['--','/tmp/F1Console/Contents/Resources/'+path,...(flag?[flag]:[])]);
 assert.equal(task.standardInput,context.$.NSFileHandle.fileHandleWithNullDevice);assert.equal(observed.has(r)&&r.armed,true);
 dmsg('diag_status');assert.equal(count,diagTasks.length);
 const b=Buffer.from('/tmp/user-path\n现在短按一次');readChunk(r,b.subarray(0,b.length-1));readChunk(r,b.subarray(-1));
 assert.equal(dm().text,'~/user-path\n现在短按一次');dmsg('diag_copy');assert.equal(copied,dm().text);
 if(key==='diag_f4'){dmsg('diag_stop');assert.match(dm().status,/已停止/);}
 else {task.isRunning=false;task.terminationStatus=key==='diag_route'?1:0;readChunk(r,Buffer.alloc(0));assert.match(dm().status,key==='diag_route'?/退出码 1/:/已完成/);}
 assert.equal(dm().busy,false);assert.equal(observed.size,0);assert.ok(r.closed);
}
assert.equal(writes,beforeNoticeWrites,'none of the report actions submits a driver write');

const notifySource = fs.readFileSync(path.join(__dirname, '../app/F1Console.app/Contents/Resources/Notifications/Notify.js'), 'utf8');
const notifyApp = { displayNotification() { throw new Error('notification should be suppressed'); }, doShellScript() { return ''; } };
const notifyContext = vm.createContext({
  Application: { currentApplication: () => notifyApp },
  Date: { now: () => 1000 },
  ObjC: { import() {}, unwrap: value => value },
  $: {
    NSHomeDirectory: () => '/tmp',
    NSString: { stringWithString: () => ({ writeToFileAtomicallyEncodingError: () => true }) },
    NSUTF8StringEncoding: 4,
    NSFileManager: { defaultManager: { fileExistsAtPath: () => true } },
  },
});
vm.runInContext(notifySource, notifyContext);
assert.equal(notifyContext.present('gaming', 'suppressed', 1000), 'suppressed');
notifyContext.observe('0:ready', false);
notifyContext.observe('1:fault', false);

console.log('PASS: packaged WebKit launch and bridge security, metrics/cache/battery parsing, capability and writer guards, OSD helper protocol, gamma composition, and native fallback actions (AppKit/JXA visual behavior remains macOS-only)');
