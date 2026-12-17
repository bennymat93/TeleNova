'use strict';
// node src/qa/web/t_android_1110.js - 11.10.0 (QA round 6, Android app): source checks of the Java fixes (no Android
// SDK here: CI compiles them and runs the emulator checks). Ends with "t_android_1110 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const JAVA = path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova');
const read = (f) => fs.readFileSync(path.join(JAVA, f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const between = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, 'missing ' + a); const j = s.indexOf(b, i + a.length); return s.slice(i, j < 0 ? undefined : j); };

const MA = read('MainActivity.java'), NP = read('NativePlayer.java'), PS = read('PlaybackService.java'), UP = read('Updater.java');

// ---- 1. background audio on Android 12+: started while still in the foreground, a refusal is not silent
const pause = between(MA, 'protected void onPause()', '@Override');
ok(/backgroundAudioWanted\(\)\) PlaybackService\.start\(this\)/.test(pause) && /isInPictureInPictureMode/.test(pause), 'onPause starts the service (not in PiP)');
ok(/PlaybackService\.stop\(this\)/.test(between(MA, 'protected void onResume()', '@Override')), 'onResume stops it again (a dialog / the shade)');
const stop = between(MA, 'protected void onStop()', 'protected void onStart()');
ok(/!PlaybackService\.running\(\) && !PlaybackService\.start\(this\)\) nplay\.pause\(\)/.test(stop), 'native audio: refused start -> paused, a running service is not started twice');
ok(/!PlaybackService\.running\(\) && !PlaybackService\.start\(this\) && web != null/.test(stop) && /__tnAudio\('pause'\)/.test(stop), 'page radio: refused start -> paused');
const wanted = between(MA, 'private boolean backgroundAudioWanted()', '}\n');
ok(/isChangingConfigurations/.test(wanted) && /audioOnly\(\) && nplay\.wantsPlay\(\)/.test(wanted) && /pageAudio/.test(wanted), 'what counts as background audio');
ok(/static boolean start\(Context c\)/.test(PS) && /return false;/.test(between(PS, 'static boolean start(Context c)', 'static boolean running()')), 'start() tells the caller about a refusal');
ok(/isChangingConfigurations\(\) \|\| isFinishing\(\)/.test(wanted) && (stop.match(/!isFinishing\(\)/g) || []).length === 2, 'leaving the app starts no service');
ok(/PlaybackService\.stop\(this\)/.test(between(MA, 'protected void onDestroy()', 'super.onDestroy()')), 'the service stops with the activity');
// ---- 2. a stop before startForeground is deferred (Android 8+ crash "did not then call startForeground")
ok(/if \(starting\) \{ stopWanted = true; return; \}/.test(between(PS, 'static void stop(Context c)', '/** Pause')), 'stop while starting is remembered');
const osc = between(PS, 'public int onStartCommand(', 'private void update()');
ok(osc.indexOf('startForeground(NID') >= 0 && osc.indexOf('startForeground(NID') < osc.indexOf('shutdown()'), 'startForeground always comes before the stop');
ok(/boolean late = starting && stopWanted;/.test(osc) && /if \(stop \|\| late\) shutdown\(\);/.test(osc), 'Stop button and a deferred stop both after startForeground');
ok(!/ACT_STOP\.equals\(act\)\) \{[^}]*shutdown\(\); return START_NOT_STICKY/.test(osc), 'the Stop action no longer returns before startForeground');

// ---- 3. Media3: the screen stays on while the film buffers
ok(/private boolean keepOn\(\)/.test(NP) && /p\.getPlayWhenReady\(\) && \(st == Player\.STATE_READY \|\| st == Player\.STATE_BUFFERING\)/.test(NP), 'keepOn = play wanted and ready / buffering');
ok(/onIsPlayingChanged\(boolean on\) \{ if \(me == id\) \{ tick\(\); host\.nativeState\(true, keepOn\(\)\); \} \}/.test(NP), 'isPlaying no longer drives the screen');
ok(/onPlayWhenReadyChanged\(boolean pwr, int reason\) \{ if \(me == id\) host\.nativeState\(true, keepOn\(\)\); \}/.test(NP), 'play / pause changes are heard');
ok(/host\.nativeState\(true, keepOn\(\)\);/.test(between(NP, 'public void onPlaybackStateChanged(int s)', 'public void onIsPlayingChanged')), 'an end / error turns the screen rule off');
ok(!/host\.nativeState\(true, on\)/.test(NP), 'no isPlaying-based screen rule left');

// ---- 4. a renderer that dies in full screen gives the screen back (orientation, bars, cut-out)
const rb = between(MA, 'private void rebuildWeb()', 'web = new TnWebView(this);');
ok(/immersive\(false\)/.test(rb) && /SCREEN_ORIENTATION_UNSPECIFIED/.test(rb) && /orientationSet = false/.test(rb) && /LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT/.test(rb), 'rebuildWeb undoes the full screen');

// ---- 5. a new link from outside gets its own delivery tries
ok(/pendingTries = 0;[^\n]*\n\s*deliverLink\(\);/.test(between(MA, 'protected void onNewIntent(Intent intent)', 'protected void onResume()')), 'onNewIntent resets the tries');

// ---- 6. an update that waited for "install unknown apps" survives the process end (Android 11)
ok(/keep\(a, true\)/.test(between(UP, 'private static void install(', 'pending = null;\n        keep(a, false);')), 'remembered while waiting for the permission');
const res = between(UP, 'static void resume(Activity a)', 'private static byte[] get(');
ok(/getBoolean\("pending", false\)/.test(res) && /getPackageArchiveInfo/.test(res) && /code > BuildConfig\.VERSION_CODE/.test(res), 'restored only when the cached file is still newer');

// Java 8 syntax in the changed files
for (const [name, src] of [['MainActivity', MA], ['NativePlayer', NP], ['PlaybackService', PS], ['Updater', UP]]) {
  ok(!/"""/.test(src) && !/case [^:\n]*->/.test(src), name + ': Java 8 syntax');
  let d = 0;
  for (const ch of src.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')) { if (ch === '{') d++; else if (ch === '}') d--; assert.ok(d >= 0, name + ': braces'); }
  ok(d === 0, name + ': braces balance');
}
console.log('t_android_1110 OK (' + n + ' checks)');
