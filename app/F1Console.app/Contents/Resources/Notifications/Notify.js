// Stay-open JXA applet. Reads only the driver's registry receipt, never ACPI.
var app = Application.currentApplication();
app.includeStandardAdditions = true;
var previous = null, previousPad = null, nativeReader = true, service = 0;
var lastTicket = '';
var timer = null, target = null, triedTimer = false, panel = null, caption = null, hideAt = 0;
var slowAt = 0, matchAt = 0, busy = false;
function osdSuppressed() {
    try {
        var marker = ObjC.unwrap($.NSHomeDirectory()) + '/Library/Application Support/F1Console/osd-suppress';
        var fm = $.NSFileManager.defaultManager;
        if (!fm.fileExistsAtPath(marker)) return false;
        try {
            var text = $.NSString.stringWithContentsOfFileEncodingError(marker, $.NSUTF8StringEncoding, null);
            var value = ObjC.unwrap(text);
            return value === null || value === undefined || value.trim() === '' || value.trim() === '1';
        } catch (_) { return true; }
    } catch (_) { return false; }
}
try { ObjC.import('Foundation'); ObjC.import('IOKit'); } catch (_) { nativeReader = false; }
try { ObjC.import('AppKit'); ObjC.import('QuartzCore'); } catch (_) {}

function parseReceipt(rows, key) {
    var pad=key==='F1PadNotice';
    var valid=pad ? /^\d+:(ready|pad-on|pad-off|pad-error)$/ : /^\d+:(ready|pending|gaming|office|fan-pending|fan-on|fan-auto|fault)$/;
    var m=(pad ? /"F1PadNotice"\s*=\s*"([^"]+)"/ : /"F1Notice"\s*=\s*"([^"]+)"/).exec(rows||'');
    return m && valid.test(m[1]) ? m[1] : null;
}
function fallbackReceipts() {
    var empty={notice:null,pad:null,available:false}, now=Date.now();
    if (now < slowAt) return empty;
    slowAt=now+1000;
    try {
        var rows=app.doShellScript('/usr/sbin/ioreg -r -c F1Profile -d 1 -l -w 0');
        return {notice:parseReceipt(rows,'F1Notice'),pad:parseReceipt(rows,'F1PadNotice'),available:true,source:'ioreg'};
    } catch (_) { return empty; }
}
function nativeReceipt(key) {
    var buf=$.NSMutableData.dataWithLength(128), size=Ref();
    size[0]=128;
    if ($.IORegistryEntryGetProperty(service,key,buf.mutableBytes,size) === 0) {
        var count=Number(size[0]);
        if (count > 0 && count <= 128) {
            var s=$.NSString.alloc.initWithBytesLengthEncoding(buf.bytes,count,$.NSUTF8StringEncoding);
            var text=ObjC.unwrap(s).replace(/\0+$/,'');
            if (parseReceipt('"'+key+'" = "'+text+'"',key)) return text;
        }
    }
    if (key==='F1PadNotice') return null; // Optional on older F1Profile drivers.
    $.IOObjectRelease(service); service=0; nativeReader=false;
    return null;
}
function receipts() {
    if (nativeReader) {
        try {
            if (!service && Date.now() >= matchAt) {
                matchAt=Date.now()+1000;
                service=$.IOServiceGetMatchingService(0,$.IOServiceMatching('F1Profile'));
            }
            if (service) {
                var notice=nativeReceipt('F1Notice');
                var pad=nativeReader && service ? nativeReceipt('F1PadNotice') : null;
                if (nativeReader) return {notice:notice,pad:pad,available:true,source:'iokit'};
            }
        } catch (_) {
            try { if (service) $.IOObjectRelease(service); } catch (_) {}
            service=0; nativeReader=false;
        }
    }
    return fallbackReceipts();
}
function surface(rect, label) {
    try {
        var glass=$.NSGlassEffectView.alloc.initWithFrame(rect);
        glass.cornerRadius=rect.size.height/2;
        var content=$.NSView.alloc.initWithFrame(rect);
        content.addSubview(label); glass.contentView=content;
        return glass;
    } catch (_) {}
    var effect=$.NSVisualEffectView.alloc.initWithFrame(rect);
    effect.material=$.NSVisualEffectMaterialHUDWindow;
    effect.blendingMode=$.NSVisualEffectBlendingModeBehindWindow;
    effect.state=$.NSVisualEffectStateActive;
    effect.wantsLayer=true;
    effect.layer.cornerRadius=rect.size.height/2; effect.layer.masksToBounds=true;
    effect.addSubview(label); return effect;
}
// The window itself must stay clear, including the pixels outside the material.
function hud(text, ms) {
    if (osdSuppressed()) return false;
    var w=250,h=42,rect=$.NSMakeRect(0,0,w,h);
    if (!panel) {
        var window = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer(
            rect, 128, $.NSBackingStoreBuffered, false);
        window.level=$.NSStatusWindowLevel;
        window.collectionBehavior=1|256; // all Spaces, full-screen auxiliary
        window.hidesOnDeactivate=false; window.ignoresMouseEvents=true;
        window.opaque=false; window.backgroundColor=$.NSColor.clearColor;
        window.hasShadow=false;
        caption=$.NSTextField.labelWithString('');
        caption.alignment=2; caption.font=$.NSFont.systemFontOfSizeWeight(14,0.23);
        caption.textColor=$.NSColor.labelColor;
        window.contentView=surface(rect,caption); panel=window;
    }
    var frame=$.NSScreen.mainScreen.visibleFrame;
    panel.setFrameOrigin($.NSMakePoint(frame.origin.x+(frame.size.width-w)/2,frame.origin.y+64));
    caption.stringValue=text;
    var lh=Math.ceil(caption.intrinsicContentSize.height);
    caption.frame=$.NSMakeRect(10,Math.round((h-lh)/2),w-20,lh);
    hideAt=Date.now()+ms; panel.orderFrontRegardless;
}
function present(mode,text,ms) {
    if (osdSuppressed()) return 'suppressed';
    try { hud(text,ms); return 'hud'; }
    catch (_) {
        if (mode==='pending' || mode==='fan-pending') return 'no-hud';
        app.displayNotification(text,{withTitle:'机械革命 F1'}); return 'banner';
    }
}
function diagnosticDir() { return ObjC.unwrap($.NSHomeDirectory()) + '/Library/Application Support/F1Profile-Notice2/'; }
function record(file, value) {
    var s = $.NSString.stringWithString(value);
    return s.writeToFileAtomicallyEncodingError(diagnosticDir()+file, true, $.NSUTF8StringEncoding, null);
}
function smokeTest() {
    var path = diagnosticDir()+'notice-request';
    if (!$.NSFileManager.defaultManager.fileExistsAtPath(path)) return;
    var data = $.NSString.stringWithContentsOfFileEncodingError(path,$.NSUTF8StringEncoding,null);
    var request = (ObjC.unwrap(data)||'').trim(), silent=request.indexOf('quiet ')===0;
    var ticket = silent?request.slice(6):request;
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ticket) || ticket===lastTicket) return;
    lastTicket=ticket;
    var result='sent';
    try { if(!silent) present('test','提示自检 · 没有切换档位',1800); }
    catch (_) { result='error'; }
    record('notice-ack',ticket+' '+result);
}
function observe(value,pad,source) {
    var old = pad ? previousPad : previous;
    if (pad) previousPad=value; else previous=value;
    if (!value || value === old) return;
    var logfile=pad?'pad-last':'notice-last';
    if (!old) { record(logfile,'baseline '+value); return; }
    var mode = value.split(':')[1];
    if (mode === 'ready') {
        if (/:(fan-)?pending$/.test(old)) { try { hud('本次切换未完成',1600); } catch (_) {} }
        record(logfile,'baseline '+value); return;
    }
    try {
        var channel;
        if (mode === 'pending') channel=present(mode,'正在切换…',6000);
        if (mode === 'fan-pending') channel=present(mode,'正在切换风扇…',6000);
        if (mode === 'fan-on') channel=present(mode,'极致强冷 · 已开启',1600);
        if (mode === 'fan-auto') channel=present(mode,'极致强冷已关闭 · 自动风扇',1600);
        if (mode === 'pad-on') channel=present(mode,'触控板已开启',1500);
        if (mode === 'pad-off') channel=present(mode,'触控板已关闭',1500);
        if (mode === 'pad-error') channel=present(mode,'触控板与指示灯未确认同步',2400);
        if (mode === 'gaming') channel=present(mode,'性能模式 · 60/60 W',1600);
        if (mode === 'office') channel=present(mode,'禅模式 · 30/40 W',1600);
        if (mode === 'fault') {
            try { hud('硬件状态未确认 · 已停用快捷键',5000); } catch (_) {}
            if (!osdSuppressed()) app.displayNotification('已停用风扇与切档快捷键。请勿反复按键或跑负载；必要时关机后进 Windows 打开原厂控制台。', {withTitle: '机械革命 F1'});
        }
        record('notice-path',source+' '+(timer?'timer':'idle')+' '+(channel||'fault'));
    } catch (_) { record(logfile,'error '+value); return; }
    record(logfile,'sent '+value);
}
function poll() {
    if (busy) return;
    busy=true;
    try {
        if (hideAt && Date.now()>=hideAt) { hideAt=0; panel.orderOut(null); }
        var current=receipts();
        if (current.available) {
            observe(current.notice,false,current.source);
            observe(current.pad,true,current.source);
        }
    } catch (_) {}
    finally { busy=false; }
}
function fastTimer() {
    if (triedTimer) return;
    triedTimer=true;
    try {
        ObjC.registerSubclass({name:'F1ReceiptClock',superclass:'NSObject',methods:{
            'sample:':{types:['void',['id']],implementation:function (_) { poll(); }}
        }});
        target=$.F1ReceiptClock.alloc.init;
        timer=$.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(0.1,target,'sample:',null,true);
    } catch (_) { timer=null; }
}
function run() { fastTimer(); idle(); }
function idle() {
    fastTimer();
    try { smokeTest(); } catch (_) {}
    poll();
    return 1;
}
