'use strict';
// node src/qa/web/t_android_r5.js - 11.7.0 (audit round 5, Android app): the device check counts the app's own small
// window, and source checks of the Java fixes (no Android SDK here: CI compiles them and runs the emulator checks).
// Ends with "t_android_r5 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
const JAVA = path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

(async () => {
  // ---- 1. devcheck 'fs': a WebView has no page PiP; the Android app has TeleNovaNative.pip (unless the device policy says no)
  const D = require(path.join(WEB, 'devcheck.js'));
  const fsCheck = D.CHECKS.find((c) => c.id === 'fs');
  const run = (win) => fsCheck.run({win, doc: {fullscreenEnabled: true, createElement: () => ({})}});
  eq((await run({})).code, 'nopip', 'a WebView without the app bridge: no PiP');
  eq((await run({TeleNovaNative: {pip() {}, device: {v: 1, policy: {pip: true}}}})).code, 'ok', 'the app on a phone: PiP');
  eq((await run({TeleNovaNative: {pip() {}}})).code, 'ok', 'the app without a device profile: PiP');
  eq((await run({TeleNovaNative: {pip() {}, device: {v: 1, policy: {pip: false}}}})).code, 'nopip', 'a TV box (policy off): no PiP');

  // ---- 2. the Java fixes (source)
  const MA = fs.readFileSync(path.join(JAVA, 'MainActivity.java'), 'utf8');
  const NP = fs.readFileSync(path.join(JAVA, 'NativePlayer.java'), 'utf8');
  const started = MA.slice(MA.indexOf('public void onPageStarted('), MA.indexOf('public void onPageCommitVisible('));
  ok(/nplay != null && nplay\.active\(\)\) nplay\.close\(\)/.test(started), 'a new document closes the app player of the old one');
  const playCase = MA.slice(MA.indexOf('case "play":'), MA.indexOf('case "audio":'));
  ok(/else if \(!\(official != null && official\.isOpen\(\)\)\) getWindow\(\)\.clearFlags/.test(playCase), 'the page\'s video stopping keeps the screen on under the official player');
  ok(/String mime = o\.optString\("mime"\)\.toLowerCase\(java\.util\.Locale\.ROOT\)/.test(NP), 'the stream type is compared in lower case (application/x-mpegURL)');
  ok(/AUDIOFOCUS_GAIN/.test(NP) && /ACTION_AUDIO_BECOMING_NOISY/.test(NP) && /abandonAudioFocus/.test(NP), 'libVLC: audio focus and becoming-noisy');
  const close = NP.slice(NP.indexOf('    void close() {'), NP.indexOf('// ------------------------------------------------------------------ inside'));
  ok(/vlcFocus\(false\)/.test(close), 'close() gives the focus back and drops the noisy receiver');
  // Java 8 syntax (no switch expressions, no text blocks; 'var' is left out: the JS inside strings has it)
  for (const [name, src] of [['MainActivity', MA], ['NativePlayer', NP]]) {
    ok(!/"""/.test(src) && !/case [^:\n]*->/.test(src), name + ': Java 8 syntax');
  }
  console.log('t_android_r5 OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
