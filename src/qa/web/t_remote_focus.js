'use strict';
// 11.6.0: the remote of an Android TV box (H96 Max, 11.5.1: "the remote doesn't work") never presses into a place
// that cannot answer: the app puts the focus back on the page / the full-screen view when its window gets the keys
// back, a key in full screen moves the focus into the full-screen view, and a frame anywhere in the page (the
// player's embedded layer included) never keeps the focus.   node src/qa/web/t_remote_focus.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const app = fs.readFileSync(path.join(ROOT, 'web', 'app.js'), 'utf8');
const act = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova', 'MainActivity.java'), 'utf8');
let fails = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { fails++; console.log('FAIL ' + what); } };
const body = (src, head) => { const i = src.indexOf(head); if (i < 0) return ''; let d = 0; for (let j = src.indexOf('{', i); j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(i, j + 1); } return ''; };

// ---- Android shell
const wf = body(act, 'public void onWindowFocusChanged(boolean has)');
ok(/super\.onWindowFocusChanged\(has\)/.test(wf) && /if \(has\) ui\.post\(this::refocusKeys\)/.test(wf), 'window focus regained: the keys view is focused again');
const rf = body(act, 'private void refocusKeys()');
ok(/official\.isOpen\(\) && !officialFs\) return/.test(rf), 'refocus leaves the official player its own focus');
ok(/customView != null\) \{ if \(!customView\.hasFocus\(\)\) \{ customView\.setFocusable\(true\); customView\.requestFocus\(\); \} return; \}/.test(rf), 'refocus: the full-screen view in full screen');
ok(/if \(!web\.hasFocus\(\)\) web\.requestFocus\(\);/.test(rf), 'refocus: the page otherwise');
const ak = body(act, 'private boolean activityKey(KeyEvent e)');
const fsAt = ak.indexOf('navKey(k) && customView != null && !officialFs && !customView.hasFocus()'), sup = ak.lastIndexOf('return super.dispatchKeyEvent(RemoteKeys.plain(e));');
ok(fsAt > 0 && sup > fsAt && /customView\.requestFocus\(\);/.test(ak.slice(fsAt, fsAt + 200)), 'a D-pad key in full screen moves the focus into the full-screen view before it is dispatched');
const sc = body(act, 'public void onShowCustomView(View view, CustomViewCallback cb)');
const add = sc.indexOf('rootView.addView(view'), req = sc.indexOf('view.requestFocus()');
ok(add > 0 && req > add, 'full screen starts with the focus in the full-screen view');
const rs = body(act, 'protected void onResume()');
ok(/!web\.hasFocus\(\)\) web\.requestFocus\(\)/.test(rs), 'onResume still puts the focus in the page');

// ---- page: a frame never keeps the focus with a remote
const blurAt = app.indexOf('// a player inside a frame (YouTube, Archive, Dailymotion)'), blur = app.slice(blurAt, blurAt + 1500);
ok(blurAt > 0 && /a\.tagName !== 'IFRAME'/.test(blur), 'the frame guard exists');
ok(/else \{ try \{ window\.focus\(\); \} catch \(e\) \{\} a\.blur\(\); const pl = a\.closest\('\.pl-root'\); if \(pl\) focusEl\(pl, true\); else guard\(\); \}/.test(blur), 'a frame outside the page / sheet (the player layer, a pop-up) gives the focus back');
// ---- page: a D-pad key with the focus on nothing (body) focuses the first item instead of doing nothing
const mv = body(app, 'function move(dir)');
ok(/if \(!cur \|\| cur === document\.body \|\| !scope\.contains\(cur\)[^\n]*\n\s+const first = \(scope === document\.body \? firstTarget\(\) : null\) \|\| raw\(scope\)\.find\(can\);/.test(mv), 'an arrow with the focus nowhere takes the first item');
ok(/window\.addEventListener\('focus', guardSoon\)/.test(app) && /document\.addEventListener\('visibilitychange', guardSoon\)/.test(app), 'the page refocuses when the window comes back');

// ---- 23/12: a remote that Android lists as a game pad (Google TV streamer: only OK and Back worked)
ok(/if \(!window\.TeleNovaAndroid && !\/BNStream\\\/\/\.test\(navigator\.userAgent \|\| ''\)\) window\.addEventListener\('gamepadconnected'/.test(app), 'the page never listens for game pads inside the Android app');
ok((app.match(/addEventListener\('gamepad/g) || []).length === 1 && !/getGamepads\(\)/.test(app.replace(/for \(const p of Array\.from\(navigator\.getGamepads \? navigator\.getGamepads\(\) : \[\]\)\)/, '')), 'no other game pad use in the page');
const rk = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'android/app/src/main/java/io/github/bennymat93/telenova/RemoteKeys.java'), 'utf8');
ok(/static KeyEvent unpad\(KeyEvent e\)[\s\S]{0,400}VIRTUAL_KEYBOARD, e\.getScanCode\(\), e\.getFlags\(\), android\.view\.InputDevice\.SOURCE_DPAD\)/.test(rk), 'RemoteKeys.unpad: an arrow goes on with no device behind it');
ok(/public boolean dispatchKeyEvent\(KeyEvent e\) \{ return super\.dispatchKeyEvent\(RemoteKeys\.unpad\(e\)\); \}/.test(act) && /super\.dispatchKeyEvent\(RemoteKeys\.unpad\(n == k \? e :/.test(act), 'every arrow into the WebView goes through unpad');

// ---- 23/12: the routes that are no TnWebView (the official player's page, a full-screen view) unpad too
ok(/static KeyEvent plain\(KeyEvent e\)[\s\S]{0,300}return unpad\(/.test(rk), 'RemoteKeys.plain ends in unpad');
ok(/\n        return super\.dispatchKeyEvent\(RemoteKeys\.plain\(e\)\);\n    \}\s*$/.test(ak), "activityKey's last route: plain (arrows with no device, Select = OK)");
ok(!/return super\.dispatchKeyEvent\(e\);/.test(ak), 'no raw key on any route of activityKey');
// ---- 23/12: a hat (game pad D-pad, joystick-mode remote): not into our page under the official player; held = repeats
const gm = body(act, 'public boolean dispatchGenericMotionEvent(MotionEvent ev)');
ok(/boolean offOpen = official != null && official\.isOpen\(\);/.test(gm) && (gm.match(/customView == null && !offOpen/g) || []).length === 2, 'hat / rotary keys never go to the page under the official player');
ok(/ui\.postDelayed\(hatRepeat, android\.view\.ViewConfiguration\.getKeyRepeatTimeout\(\)\)/.test(gm) && /ui\.removeCallbacks\(hatRepeat\)/.test(gm), 'a held hat repeats, a moved one stops the repeats');
const hr = body(act, 'private final Runnable hatRepeat');
ok(/customView != null \|\| \(official != null && official\.isOpen\(\)\)\) \{ hatRelease\(\); return; \}/.test(hr) && /\+\+hatRep/.test(hr) && /getKeyRepeatDelay\(\)/.test(hr), 'hat repeat: stops for a full screen / the official player');
ok(/else hatRelease\(\);/.test(wf), 'a held hat lets go when the window loses the keys');
// ---- 23/12: the download PIN dialog: Enter of a keyboard / remote (key down + key up) submits once
const up = fs.readFileSync(path.join(ROOT, 'android/app/src/main/java/io/github/bennymat93/telenova/Updater.java'), 'utf8');
const wp = body(up, 'private static void withPin(');
ok(/final boolean\[\] sent = \{false\};/.test(wp) && /if \(sent\[0\]\) return;/.test(wp) && wp.indexOf('sent[0] = true;') > wp.indexOf('if (!DlPin.valid(pin))'), 'PIN: one download per PIN, a too short one can be typed again');
ok(/setOnEditorActionListener\(\(v, id, ev\) -> \{ if \(ev == null \|\| ev\.getAction\(\) == android\.view\.KeyEvent\.ACTION_DOWN\) done\.run\(\);/.test(wp), 'PIN: the key-up half of Enter does not submit');


// ---- 23/12: every control method (media session, car knob, headset, game pad stick / buttons)
const J = (f) => fs.readFileSync(path.join(ROOT, 'android/app/src/main/java/io/github/bennymat93/telenova', f), 'utf8');
const mk = J('MediaKeys.java'), me = J('MediaEcho.java'), ps = J('PlaybackService.java');
ok(/new MediaSession\(c\.getApplicationContext\(\), "BN Stream"\)/.test(mk) && !/new MediaSession\(/.test(ps), 'one media session for the app (MediaKeys), none of its own in PlaybackService');
ok(/st\.setMediaSession\(keys\.token\(\)\)/.test(ps), "the background notification shows the app's session");
ok(/onMediaButtonEvent[\s\S]{0,400}if \(!echo\.echo\(e\.getKeyCode\(\), e\.getAction\(\), e\.getDownTime\(\), e\.getEventTime\(\), SystemClock\.uptimeMillis\(\)\)\) host\.sessionKey\(e\);\s*return true;/.test(mk), 'a session key that the WebView handed back (the page did not use it) is dropped, never looped');
for (const cb of ['onPlay', 'onPause', 'onStop', 'onSkipToNext', 'onSkipToPrevious', 'onFastForward', 'onRewind']) ok(new RegExp('public void ' + cb + '\\(\\) \\{ press\\(KeyEvent\\.KEYCODE_MEDIA_').test(mk), 'transport control ' + cb + ' is the remote key');
ok(/ACTION_SKIP_TO_NEXT \| PlaybackState\.ACTION_SKIP_TO_PREVIOUS/.test(mk) && /ACTION_FAST_FORWARD \| PlaybackState\.ACTION_REWIND/.test(mk), 'the session offers next / previous / >> / <<');
ok(/if \(Build\.VERSION\.SDK_INT < 26\) setFlags\(\);/.test(mk) && /FLAG_HANDLES_MEDIA_BUTTONS \| MediaSession\.FLAG_HANDLES_TRANSPORT_CONTROLS/.test(mk), 'Android 7: the session flags');
ok(/code\[i\] == keyCode && action\[i\] == act && down\[i\] == downTime && time\[i\] == eventTime\) \{ at\[i\] = 0; return true; \}/.test(me), 'MediaEcho: same key, action and times, once');
ok(/mediaKeys = new MediaKeys\(this, this::sessionKey\);/.test(act) && /mediaKeys\.release\(\); mediaKeys = null;/.test(body(act, 'protected void onDestroy()')), 'the activity owns the session and releases it');
const ss = body(act, 'private void syncSession()');
ok(/if \(playing \|\| pageAudio \|\| nat \|\| off\) mediaUsed = true;/.test(ss) && /mediaKeys\.update\(mediaUsed && \(started \|\| PlaybackService\.running\(\)\)/.test(ss), 'session: active once something played, behind the screen only with sound');
for (const at of ['case "play":', 'case "audio":', 'case "official":']) { const i = act.indexOf(at); ok(i > 0 && act.slice(i, i + 900).indexOf('syncSession();') > 0, 'the session follows ' + at); }
ok(/syncSession\(\);/.test(body(act, 'private void nativeState(boolean open, boolean on)')) && /syncSession\(\);/.test(body(act, 'public void officialClosed()')), 'the session follows the native / official players');
ok(/started = true;[^\n]*\n\s+syncSession\(\);/.test(body(act, 'protected void onStart()')) && /started = false;[^\n]*\n\s+syncSession\(\);/.test(body(act, 'protected void onStop()')), 'in front / behind the screen');
const sk = body(act, 'void sessionKey(KeyEvent e)');
ok(/if \(started \|\| \(nativeBg\(\) && PlaybackService\.running\(\)\)\) \{ dispatchKeyEvent\(e\); return; \}/.test(sk), "in front a session key takes the remote's route");
ok(/if \(!down \|\| !PlaybackService\.running\(\)\) return;/.test(sk) && sk.indexOf('PlaybackService.running()) return;') < sk.indexOf('backgroundCmd('), 'behind the screen nothing starts hidden');
ok(/RemoteKeys\.key\(e, "session"/.test(sk), 'the remote log shows a session key');
const ak2 = body(act, 'private boolean activityKey(KeyEvent e)');
ok(/int mk = RemoteKeys\.media\(k\);/.test(ak2) && ak2.indexOf('RemoteKeys.media(k)') < ak2.indexOf('if (k == KeyEvent.KEYCODE_BACK'), 'transport aliases / the headset button first');
ok(/if \(isMediaKey\(k\) && mediaKeys != null\) mediaKeys\.sent\(e\);/.test(ak2), 'every media key into a WebView is remembered (echo guard)');
ok(/if \(RemoteKeys\.sysNav\(k\) && web != null/.test(ak2) && /k == KeyEvent\.KEYCODE_BACK \|\| k == RemoteKeys\.NAV_OUT/.test(ak2), "a car knob's navigate keys: arrows / OK / Back");
ok(/String pad = RemoteKeys\.padMedia\(k\);\s*if \(pad != null && web != null && !\(official != null && official\.isOpen\(\)\) && !\(nplay != null && nplay\.active\(\)\)\)/.test(ak2) && ak2.indexOf('RemoteKeys.padMedia(k)') > ak2.indexOf('KEYCODE_BUTTON_L1 || k == KeyEvent.KEYCODE_BUTTON_R1'), "game pad X / Y / L / R for the page's player, after the app player's branches");
ok(/boolean stick = ev\.isFromSource\(InputDevice\.SOURCE_JOYSTICK\);\s*if \(key == 0 && stick\) key = RemoteKeys\.stickKey\(ev\.getAxisValue\(MotionEvent\.AXIS_X\), ev\.getAxisValue\(MotionEvent\.AXIS_Y\), hatDown\);/.test(gm) && /if \(key != 0 \|\| stick\) return true;/.test(gm), 'the left stick moves the focus (dead zone, repeats), never scrolls');
ok(/case NAV_PREV: return KeyEvent\.KEYCODE_DPAD_UP;/.test(rk) && /case KeyEvent\.KEYCODE_HEADSETHOOK: return KeyEvent\.KEYCODE_MEDIA_PLAY_PAUSE;/.test(rk) && /static int stickKey\(float x, float y, int held\)/.test(rk), 'RemoteKeys: knob, headset, stick');

console.log(fails ? `t_remote_focus: ${fails}/${n} FAILED` : `t_remote_focus OK (${n})`);
process.exit(fails ? 1 : 0);
