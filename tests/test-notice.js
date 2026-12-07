const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../app/F1Console.app/Contents/Resources/Notifications/Notify.js'),'utf8');
const notices = [];
let raw = '', nativeValue = '0:ready', padValue='0:ready', fetched='';
const app = {displayNotification(m) { notices.push(m); }, doShellScript() { return raw; }};
let clock=5000;
const ctx = vm.createContext({Application: {currentApplication: () => app},Date:{now:()=>clock}});
vm.runInContext(source,ctx);
const records = {};
ctx.record = (p,v) => { records[p]=v; };
const emit = s => { clock+=1100;raw = `"F1Notice" = "${s}"`; ctx.idle(); };
emit('0:ready'); emit('1:gaming'); emit('1:gaming'); emit('2:office'); emit('3:fault');
assert.equal(notices.length,3);
assert.deepEqual(notices.slice(0,2),['性能模式 · 60/60 W','禅模式 · 30/40 W']);
assert.match(notices[2],/^已停用风扇与切档快捷键/);
assert.equal(records['notice-last'],'sent 3:fault');
raw=''; clock+=1100;ctx.idle(); emit('2:office'); assert.equal(notices.length,3);
ctx.$ = { IOServiceGetMatchingService: () => 11, IOServiceMatching: () => ({}),
    NSMutableData: {dataWithLength: () => ({})}, IORegistryEntryGetProperty: (_s,k,_p,len) => {fetched=k==='F1PadNotice'?padValue:nativeValue;len[0]=fetched.length+1;return 0;},
    NSString: {alloc:{initWithBytesLengthEncoding: () => fetched+'\0'}}, IOObjectRelease: () => {} };
ctx.ObjC = {unwrap: s=>s}; ctx.Ref = ()=>({}); ctx.nativeReader=true;
ctx.idle(); nativeValue='8:gaming';ctx.idle();ctx.idle();
assert.equal(notices.length,4);assert.match(notices[3],/性能模式/);
assert.equal(records['notice-last'],'sent 8:gaming');
let fallbackClock=5000, fallbackRows='"F1Notice" = "0:ready"\n"F1PadNotice" = "0:ready"', fallbackShellCalls=0;
const fallbackNotices=[];
const fallbackApp={displayNotification(m){fallbackNotices.push(m);},doShellScript(){fallbackShellCalls++;return fallbackRows;}};
const fallback=vm.createContext({Application:{currentApplication:()=>fallbackApp},Date:{now:()=>fallbackClock}});
const fallbackRecords={};
vm.runInContext(source,fallback);fallback.record=(p,v)=>{fallbackRecords[p]=v;};
fallback.$={IOServiceGetMatchingService:()=>0,IOServiceMatching:()=>({})};
fallback.ObjC={unwrap:s=>s};fallback.Ref=()=>({});fallback.nativeReader=true;
fallback.idle();assert.equal(fallbackShellCalls,1);
fallbackClock+=100;fallbackRows='"F1Notice" = "1:gaming"\n"F1PadNotice" = "1:pad-off"';fallback.idle();
assert.equal(fallbackShellCalls,1);assert.equal(fallbackNotices.length,0);
fallbackClock+=1000;fallback.idle();assert.equal(fallbackShellCalls,2);
assert.deepEqual(fallbackNotices,['性能模式 · 60/60 W','触控板已关闭']);
assert.equal(fallbackRecords['notice-path'],'ioreg idle banner');
fallbackClock+=100;fallbackRows='"F1Notice" = "2:office"\n"F1PadNotice" = "1:pad-off"';fallback.idle();
assert.equal(fallbackShellCalls,2);assert.equal(fallbackNotices.length,2);
fallbackClock+=1000;fallback.idle();assert.equal(fallbackShellCalls,3);
assert.equal(fallbackNotices[2],'禅模式 · 30/40 W');
const request='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
let ticket='invalid';
ctx.diagnosticDir=()=>'/mock/';
ctx.$.NSFileManager={defaultManager:{fileExistsAtPath:()=>true}};
ctx.$.NSString.stringWithContentsOfFileEncodingError=()=>ticket;
ctx.run();assert.equal(notices.length,4);
ticket=request;ctx.run();ctx.idle();assert.equal(notices.length,5);
assert.equal(records['notice-ack'],request+' sent');
app.displayNotification=()=>{throw Error('simulated failure');};
ticket='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';ctx.idle();
assert.equal(records['notice-ack'],ticket+' error');
nativeValue='9:office';ctx.idle();assert.equal(records['notice-last'],'error 9:office');
const overlays=[];ctx.hud=(text)=>overlays.push(text);
ticket='quiet cccccccc-cccc-cccc-cccc-cccccccccccc';ctx.smokeTest();
assert.equal(records['notice-ack'],ticket.slice(6)+' sent');assert.deepEqual(overlays,[]);
nativeValue='10:pending'; ctx.idle();ctx.idle();
assert.deepEqual(overlays,['正在切换…']);
nativeValue='11:gaming';ctx.poll();ctx.poll();
assert.deepEqual(overlays,['正在切换…','性能模式 · 60/60 W']);
assert.equal(records['notice-path'],'iokit idle hud');
let cb;
ctx.triedTimer=false;
ctx.ObjC.registerSubclass=(o)=>{cb=o.methods['sample:'].implementation;};
ctx.$.F1ReceiptClock={alloc:{init:{}}};
ctx.$.NSTimer={scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats:(n,t,s,u,r)=>{
    assert.equal(n,0.1);assert.equal(s,'sample:');assert.ok(r);return {};
}};
ctx.fastTimer(); assert.ok(ctx.timer);
nativeValue='12:pending'; cb(); nativeValue='13:office';cb();
assert.deepEqual(overlays.slice(-2),['正在切换…','禅模式 · 30/40 W']);
assert.equal(records['notice-path'],'iokit timer hud');
for (const s of ['14:fan-pending','15:fan-on','15:fan-on','16:fan-auto']) { nativeValue=s;cb(); }
assert.deepEqual(overlays.slice(-3),['正在切换风扇…','极致强冷 · 已开启','极致强冷已关闭 · 自动风扇']);
for (const s of ['1:pad-off','1:pad-off','2:pad-on','3:pad-error']) {padValue=s;cb();}
assert.deepEqual(overlays.slice(-3),['触控板已关闭','触控板已开启','触控板与指示灯未确认同步']);
emit('17:fan-on'); ctx.nativeReader=false;clock+=2000;cb();
assert.equal(overlays[overlays.length-1],'极致强冷 · 已开启');
let shellCalls=0;ctx.nativeReader=false;app.doShellScript=()=>{++shellCalls;return ''};
clock+=2000;for (let i=0;i<10;++i) {cb();clock+=100;} assert.equal(shellCalls,1);
// Exercise the real panel constructor, not the HUD stub used for receipt tests.
for (const hasGlass of [true,false]) {
    const window={setFrameOrigin(){}}, view={layer:{},addSubview(v){this.child=v;}};
    const label={intrinsicContentSize:{height:18}};
    const alloc={alloc:{initWithFrame:()=>view}};
    const $={NSPanel:{alloc:{initWithContentRectStyleMaskBackingDefer:()=>window}},NSMakeRect:(x,y,width,height)=>({origin:{x,y},size:{width,height}}),
        NSMakePoint:(x,y)=>({x,y}), NSColor:{clearColor:'clear',labelColor:'label'},NSFont:{systemFontOfSizeWeight:()=>14},
        NSTextField:{labelWithString:()=>label},NSScreen:{mainScreen:{visibleFrame:{origin:{x:0,y:0},size:{width:1000}}}},
        NSVisualEffectView:alloc,NSVisualEffectBlendingModeBehindWindow:0,NSVisualEffectStateActive:1,NSVisualEffectMaterialHUDWindow:13,
        NSView:{alloc:{initWithFrame:()=>({addSubview(v){this.child=v;}})}}};
    if (hasGlass) $.NSGlassEffectView=alloc;
    const ui=vm.createContext({Application:{currentApplication:()=>app},$});
    vm.runInContext(source,ui);ui.hud('触控板已关闭',1500);
    assert.equal(window.backgroundColor,'clear');assert.equal(window.opaque,false);assert.equal(window.contentView,view);
    assert.equal(hasGlass?view.contentView.child:view.child,label);assert.equal(hasGlass?view.cornerRadius:view.layer.cornerRadius,21);
    if (!hasGlass) assert.equal(view.layer.masksToBounds,true);
    assert.equal(label.textColor,'label');assert.equal(label.frame.origin.y,12);
}
console.log('PASS: read-only native/fallback notice parsing, startup, duplicates, mode changes, fault and reconnect');
