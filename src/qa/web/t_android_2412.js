'use strict';
// node src/qa/web/t_android_2412.js - 24/12 (owner: "everything done in the WEB version, fully in the Android app"): source
// checks of the Android shell's parity fixes (no Android SDK here: CI compiles them, runs the JVM tests TrackPolicyTest /
// LinkRouterTest / RemoteKeysTest / DeviceProfileTest and the emulator checks). Ends with "t_android_2412 OK (N checks)".
//   1. old WebView (Chrome 69-86): the app's shell before the page's scripts (web/theme.js -> TNAndroidJ.boot -> __tnapp/shell.js)
//   2. the subtitle order: the app player's track list early, on every change, no text track picked by the player itself
//   3. Menu / Start / Info keys under the page's names; 4. memory in the device profile, design depth and speed settings
//   5. the app's version for the page; the AI Worker preconnected
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..', '..');
const JAVA = path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova');
const ASSETS = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets');
const read = (f) => fs.readFileSync(path.join(JAVA, f), 'utf8');
const web = (f) => fs.readFileSync(path.join(ROOT, 'web', f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const between = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, 'missing ' + a); const j = s.indexOf(b, i + a.length); return s.slice(i, j < 0 ? undefined : j); };

const MA = read('MainActivity.java'), NP = read('NativePlayer.java'), TP = read('TrackPolicy.java'), LR = read('LinkRouter.java');
const RK = read('RemoteKeys.java'), DP = read('DeviceProfile.java'), DS = read('DeviceSignals.java'), VE = read('VlcEngine.java');
const SH = fs.readFileSync(path.join(ASSETS, 'shell.js'), 'utf8');
const THEME = web('theme.js'), INDEX = web('index.html');

// ---- 1. old WebView: the shell comes with the page's first plain script ------------------------------------------
const scripts = [...INDEX.matchAll(/<script src="([^"]+)"( defer)?><\/script>/g)];
const firstPlain = scripts.find((m) => !m[2]);
ok(firstPlain && firstPlain[1] === 'theme.js', 'theme.js is the first plain (not deferred) script of index.html');
ok(scripts.indexOf(firstPlain) < scripts.findIndex((m) => m[1] === 'app.js'), 'theme.js runs before app.js');
// run theme.js's boot lines in a sandbox: what it writes for each kind of host
function boot(win, readyState) {
  const written = [];
  const doc = {readyState: readyState || 'loading', write: (s) => written.push(s), documentElement: null,
    addEventListener() {}, createElement: () => ({setAttribute() {}, style: {}}), head: null, getElementById: () => null};
  const src = THEME.slice(0, THEME.indexOf('(function (root) {'));
  ok(src.indexOf('TNAndroidJ') > 0, 'the boot lines come before the theme engine');
  vm.runInNewContext(src, {window: win, document: doc});
  return written;
}
ok(boot({}).length === 0, 'a browser: nothing written');
ok(boot({TNAndroidJ: {device: () => '{}'}}).length === 0, 'an older app (no boot()): nothing written');
const w = boot({TNAndroidJ: {boot: () => '0123456789abcdef0123456789abcdef'}});
ok(w.length === 1 && w[0] === '<script src="__tnapp/shell.js?k=0123456789abcdef0123456789abcdef"></script>', 'the app: its shell script with the key ' + JSON.stringify(w));
ok(boot({TNAndroidJ: {boot: () => ''}}).length === 0, 'no key (a frame asking second): nothing');
ok(boot({TNAndroidJ: {boot: () => '"><img src=x onerror=alert(1)>'}}).length === 0, 'a key of another shape: nothing');
ok(boot({__tnShell: 1, TNAndroidJ: {boot: () => '0123456789abcdef'}}).length === 0, 'shell already there (document-start WebView): nothing');
ok(boot({TNAndroidJ: {boot: () => '0123456789abcdef'}}, 'interactive').length === 0, 'never after parsing (document.write would wipe the page)');
ok(boot({TNAndroidJ: {boot: () => { throw new Error('bridge gone'); }}}).length === 0, 'a failing bridge: nothing, no error');
// the app side
const LB = between(MA, 'final class LegacyBridge {', 'private static final class Save');
ok(/@android\.webkit\.JavascriptInterface public String boot\(\)/.test(LB) && /if \(bootIssued\) return "";/.test(LB) && /bootIssued = true;/.test(LB), 'boot(): one key per page load');
ok(/tok\.equals\(bridgeTok\) \|\| tok\.equals\(bootTok\)/.test(LB), 'the served key is a bridge token too');
ok(/synchronized \(bootLock\) \{ bootIssued = false; \}/.test(between(MA, 'public void onPageStarted(WebView v, String url, Bitmap icon)', 'onPageCommitVisible')), 'a new page load may ask again');
const serve = between(MA, 'private WebResourceResponse serve(WebResourceRequest r)', 'private static WebResourceResponse respond(');
ok(serve.indexOf('bootScript(r)') > 0 && serve.indexOf('bootScript(r)') < serve.indexOf('if (live) return null;'), 'the shell script is answered on the live site too');
const bs = between(MA, 'private WebResourceResponse bootScript(WebResourceRequest r)', 'private static WebResourceResponse respond(');
ok(/LinkRouter\.isBootScript\(/.test(bs) && /k\.equals\(bootKey\)/.test(bs) && /bootKey = "";/.test(bs) && /bootTok = k;/.test(bs), 'served once, for the issued key only');
ok(/__tnShellEarly=1;" \+ shellJs \+ "\\n;" \+ deviceScriptText\(\)/.test(bs) && /"no-store"/.test(bs), 'shell.js + device.js, never cached');
ok(/if \(!webMsg \|\| !docStart\) web\.addJavascriptInterface\(new LegacyBridge\(\), "TNAndroidJ"\)/.test(MA), 'the bridge object wherever document-start scripts are missing');
ok(/static boolean isBootScript\(/.test(LR) && /endsWith\("\/__tnapp\/shell\.js"\)/.test(LR) && /static String hexToken\(/.test(LR), 'LinkRouter: address + key shape');
// the sw.js route of that script: a query -> network (fromNet), which the app answers through its ServiceWorkerClient
const SW = web('sw.js');
ok(/if \(\(u\.search && !nav\) \|\| e\.request\.headers\.has\('range'\)\) \{ e\.respondWith\(net\.catch\(offline\)\)/.test(SW) && /setServiceWorkerClient/.test(MA), 'a query goes to the network (never a cached copy), where the app answers it');
// what runs that early must parse on Chrome 69 (ES2018) and needs nothing of polyfill.js
let acorn = null;
for (const p of ['acorn', '/opt/node-tools/node_modules/acorn']) { try { acorn = require(p); break; } catch (e) { /* next */ } }
const early = [['android shell.js', SH], ['android device.js', fs.readFileSync(path.join(ASSETS, 'device.js'), 'utf8')], ['web/theme.js', THEME]];
for (const [name, src] of early) {
  ok(!/\.replaceAll\(|\.matchAll\(|Object\.fromEntries|Promise\.allSettled|AbortSignal\.timeout|globalThis|\?\.[a-zA-Z_(\[]|\?\?/.test(src.replace(/\/\/[^\n]*/g, '')), name + ': nothing of polyfill.js / ES2020 (runs before it)');
  if (acorn) { let e = null; try { acorn.parse(src, {ecmaVersion: 2018}); } catch (x) { e = x; } ok(!e, name + ': ES2018 (Chrome 69) ' + (e ? e.message : '')); }
}
if (acorn) {   // the whole boot path of index.html (the scripts the old WebView parses before anything shows)
  for (const m of scripts) {
    const f = path.join(ROOT, 'web', m[1]);
    if (!fs.existsSync(f)) continue;
    let e = null; try { acorn.parse(fs.readFileSync(f, 'utf8'), {ecmaVersion: 2018}); } catch (x) { e = x; }
    ok(!e, 'web/' + m[1] + ' parses as ES2018 (Chrome 69) ' + (e ? e.message : ''));
  }
} else console.log('(acorn not installed: the ES2018 parse of the boot path is skipped)');

// ---- 2. the subtitle order: the app player's track list ---------------------------------------------------------
const open = between(NP, 'JSONObject open(JSONObject o) throws Exception {', 'void cmd(int which');
ok(!/setPreferredTextLanguages/.test(NP), 'the player picks no subtitle language by itself');
ok(/setTrackTypeDisabled\(C\.TRACK_TYPE_TEXT, true\)/.test(open) && /subPicked = false;/.test(open), 'every item starts with no text track: the page picks');
ok(/case "sub": subPicked = true; pick\(C\.TRACK_TYPE_TEXT/.test(NP) && /case "sub": subPicked = true; v\.setSpu\(/.test(NP), "'sub <id>' / 'sub -1' are the page's choice");
ok(/if \(type == C\.TRACK_TYPE_TEXT && subs != null\) subs\.setCues/.test(between(NP, 'private void pick(int type, int gi)', 'private void sendReady')), "'sub -1' clears a picture line at once");
const tc = between(NP, 'public void onTracksChanged(Tracks t)', 'public void onCues(CueGroup g)');
ok(/sendReady\(me\);/.test(tc) && !/if \(readySent\)/.test(tc), 'every track change goes to the page (late HLS / CEA-608 tracks)');
ok(/onTimelineChanged\([^)]*\) \{ if \(me == id\) sendReady\(me\); \}/.test(tc), 'the duration that comes after the tracks');
const sr = between(NP, 'private void sendReady(int me) {', 'private void vlcNoAutoSub()');
ok(/TrackPolicy\.readyNow\(st == Player\.STATE_READY, frameSent, !ts\.isEmpty\(\), d != C\.TIME_UNSET, live\)/.test(sr), 'the list goes out while the picture still buffers');
ok(/if \(sig\.equals\(readySig\)\) return;/.test(sr) && /TrackPolicy\.readySig\(/.test(sr), 'never the same ready twice (no loadedmetadata storm)');
ok(/!g\.isSupported\(\)\) continue;/.test(sr) && /TrackPolicy\.title\(f\.label/.test(sr) && /\.put\("forced"/.test(sr), 'only showable text tracks; forced ones say so');
ok(/static boolean readyNow\(/.test(TP) && /static String title\(/.test(TP) && /static String readySig\(/.test(TP), 'TrackPolicy (JVM-tested)');
// the page reads "forced" in the name (player.js embForced) and the 'ready' again (nativeplay.js)
ok(/forced\|/.test(web('player.js').match(/const embForced = [^\n]+/)[0]), 'player.js embForced reads the word in the name');
ok(/d\.ev === 'ready'/.test(web('nativeplay.js')), "nativeplay.js takes 'ready' more than once");
// libVLC
ok(/private void vlcNoAutoSub\(\)/.test(NP) && /if \(v\.spuOn\(\) >= 0\) v\.setSpu\(-1\)/.test(NP), "libVLC's own pick of a default subtitle is undone until the page chooses");
ok(/public void onTracks\(\) \{ ui\.post\(\(\) -> \{ if \(me == id && v != null\) \{ vlcNoAutoSub\(\); sendReady\(me\); \} \}\); \}/.test(NP), 'libVLC: every track change too');
// stall line: libVLC now gives the network rate too
ok(/long readBytes\(\)/.test(VE) && /\.put\("net", vlcNetKbps\(\)\)/.test(NP), 'libVLC ticks carry net (kbit/s)');

// ---- 3. Menu / Start / Info -------------------------------------------------------------------------------------
ok(/case KeyEvent\.KEYCODE_MENU: case KeyEvent\.KEYCODE_BUTTON_START: return "ContextMenu";/.test(RK) && /case KeyEvent\.KEYCODE_INFO: return "Info";/.test(RK), 'RemoteKeys.pageKey');
const ak = between(MA, 'private boolean activityKey(KeyEvent e) {', 'private static boolean isMediaKey');
ok(ak.indexOf('RemoteKeys.pageKey(k)') > 0 && ak.indexOf('RemoteKeys.pageKey(k)') < ak.indexOf('if (k == KeyEvent.KEYCODE_MENU)'), 'the page gets Menu first');
ok(/!\(official != null && official\.isOpen\(\)\)/.test(between(ak, 'RemoteKeys.pageKey(k)', 'if (k == KeyEvent.KEYCODE_MENU)')), 'not under the official player');
const pk = between(MA, 'private void pageKeyOrMenu(final String name)', 'private void pageMediaKey');
ok(/cancelable:true/.test(pk) && /"ContextMenu"\.equals\(name\) && !"1"\.equals\(r\)/.test(pk) && /showMenu\(\)/.test(pk), "a Menu the page did not use opens the app's menu");
ok(/e\.key === 'ContextMenu'[^\n]*menuKey\(el\)\) \{ e\.preventDefault\(\);/.test(web('app.js')), 'app.js: ContextMenu used = defaultPrevented (the contract)');
ok(/Info: 'show'/.test(web('player.js')), "player.js: Info shows the controls");

// ---- 4. memory, design depth, speed -------------------------------------------------------------------------------
ok(/\.append\(",\\"ramMb\\":"\)\.append\(Math\.max\(0, s\.ramMb\)\)\.append\(",\\"lowRam\\":"\)\.append\(s\.lowRam\)/.test(DP), 'the profile carries ramMb / lowRam');
ok(/nat\.ramMb/.test(web('fit.js')) && /nat\.lowRam === true/.test(web('fit.js')), 'fit.js reads the same names');
ok(/MemoryInfo/.test(DS) && /s\.ramMb = mi\.totalMem >> 20;/.test(DS), 'DeviceSignals reads the total RAM');
ok(/static final long FULL_MB = 2560;/.test(DP) && /const LOW_MB = 2560;/.test(web('fit.js')), 'one memory line for the app and the page');
const sw = between(MA, 'private void setupWeb() {', '/** A request for the web folder');
ok(/setRendererPriorityPolicy\(WebView\.RENDERER_PRIORITY_IMPORTANT, true\)/.test(sw), 'renderer important while shown');
ok(/if \(profile != null && profile\.fullDepth\(\)\) s\.setOffscreenPreRaster\(true\);/.test(sw), 'off-screen tiles only from 3 GB');
ok(/s\.setCacheMode\(WebSettings\.LOAD_DEFAULT\)/.test(sw) && !/web\.setLayerType/.test(MA), 'normal HTTP cache, no layer type on the WebView');

// ---- 5. version, preconnect -----------------------------------------------------------------------------------------
ok(/window\.__tnAppVer=" \+ JSONObject\.quote\(BuildConfig\.VERSION_NAME\)/.test(MA) && /version: String\(window\.__tnAppVer \|\| ''\)/.test(SH) && /build: Number\(window\.__tnAppCode\)/.test(SH), 'TeleNovaNative.version / build');
const wk = /const WK_BUILTIN = '([^']+)'/.exec(web('subengine.js'))[1];
ok(SH.indexOf("var WK = '" + wk + "'") >= 0 && /l\.rel = 'preconnect'/.test(SH), 'shell.js preconnects the AI Worker subengine.js uses (' + wk + ')');
ok(/telenova-helper\.hmi-analyzer\.workers\.dev/.test(read('DlPin.java')), 'the same Worker as the updater');
// the smoke check that proves item 1 on the Android 7 / 9 emulators
ok(/early: !!window\.__tnShellEarly/.test(fs.readFileSync(path.join(ROOT, 'android', 'ci', 'smoke.py'), 'utf8')), 'smoke.py reports the early shell');

// ---- 6. 29/12: the official player's channels button (OfficialPlayer.java -> MainActivity.officialList -> TN.officialList)
ok(/TN\.officialList&&TN\.officialList\(\)/.test(MA) && /officialList: \(\) => go\('#\/live'\)/.test(web('app.js')), 'the official player\'s channels button opens our live list');

console.log('t_android_2412 OK (' + n + ' checks)');
