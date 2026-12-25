'use strict';
// node src/qa/web/t_ios_2412.js - 24/12 (owner: "everything done in the web version, in the iOS app too"): the iPhone /
// iPad / Mac apps' side of the 11.14.4 - 11.14.14 web work. No Xcode here (CI builds and runs the Swift; the pure player
// rules have XCTest cases in ios-app/Tests/PlayerPolicyTests.swift), so:
//   1. ios-app/Resources/bridge.js in a fake page: voice search (TeleNovaNative.voice), the page's full screen
//      (TeleNovaNative.fill + the .pl-root.pl-fill watch), the game pads owned by the app's player while it is up, and the
//      cue mirror carrying the viewer's subtitle style and place; the Mac bridge's style too;
//   2. web/player.js: the iPhone app fills the screen with the page's player (subtitles / AI stay) - guarded, the browser
//      and Android keep their path;
//   3. source checks of the Swift / project: the track list (ISO language, forced), one subtitle renderer, buf / kbps / net
//      ticks, the reopen of a dropped line, the player shown over the page, game pads / pointer, voice permissions.
// Ends with "t_ios_2412 OK (n checks)".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

// ---------------------------------------------------------------- 1. the bridge in a fake page
function page(file, opts) {
  opts = opts || {};
  const posted = [], intervals = [], listeners = {}, observers = [];
  const host = {clientHeight: 1000};
  const cueEl = {innerHTML: '', parentNode: host};
  let fillEl = null;
  const docEl = {classList: {add() {}, remove() {}}, dataset: {}, lang: opts.lang || 'he'};
  const win = {
    webkit: {messageHandlers: {telenova: {postMessage(o) {
      posted.push(o);
      if (o.op === 'npOpen') return Promise.resolve({id: 9});
      if (o.op === 'voice') return Promise.resolve(opts.heard == null ? null : opts.heard);
      return Promise.resolve(true);
    }}}},
    addEventListener(nm, f) { (listeners[nm] = listeners[nm] || []).push(f); },
    removeEventListener(nm, f) { listeners[nm] = (listeners[nm] || []).filter((x) => x !== f); },
    dispatchEvent(e) { (listeners[e.type] || []).forEach((f) => f(e)); return true; },
    open() { return null; }, fetch() { return Promise.resolve(null); }
  };
  win.window = win; win.self = win;
  const doc = {documentElement: docEl, readyState: 'complete', head: {appendChild() {}}, getElementById() { return null; },
    createElement() { return {style: {}, setAttribute() {}, remove() {}}; }, addEventListener() {},
    querySelector(q) { return q === '.np-cues' ? cueEl : q === '.pl-root.pl-fill' ? fillEl : null; }};
  const pads = ['pad0'];
  const nav = {getGamepads() { return pads; }, language: 'en-US'};
  const ctx = {
    window: win, self: win, navigator: nav, document: doc, URL: {createObjectURL() { return 'blob:x'; }, revokeObjectURL() {}},
    HTMLAnchorElement: function () {}, Blob: function () {}, Map, Set, Promise, JSON, Object, Array, String, Number, Math, isFinite, Error, parseFloat,
    CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; },
    Event: function (type) { this.type = type; },
    MutationObserver: function (cb) { this.observe = (el, o) => observers.push({cb, el, o}); },
    getComputedStyle: () => ({bottom: '120px'}),
    setInterval(f) { intervals.push(f); return intervals.length; }, clearInterval() {}, setTimeout, clearTimeout,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'), atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    Uint8Array, DOMException: Error, Request: function () {}, Response: function () {}
  };
  ctx.HTMLAnchorElement.prototype.click = function () {};
  vm.createContext(ctx);
  vm.runInContext('Object.keys(window).forEach(function(k){ if(!(k in this)) this[k]=window[k]; }, this);', ctx);
  vm.runInContext(read(file), ctx);
  return {ctx, win, posted, intervals, observers, cueEl, nav, setFill(v) { fillEl = v ? {} : null; }};
}
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // ---- iOS bridge
  const p = page('ios-app/Resources/bridge.js', {heard: 'שובר שורות'});
  const TNN = p.win.TeleNovaNative;
  ok(typeof TNN.voice === 'function', 'iOS: TeleNovaNative.voice exists (web/device.js shows the microphone)');
  ok((await TNN.voice()) === 'שובר שורות', 'iOS: voice() answers the words heard');
  const vq = p.posted.filter((o) => o.op === 'voice').pop();
  ok(vq && vq.lang === 'he', 'iOS: voice asks in the page language (<html lang>)');
  const p0 = page('ios-app/Resources/bridge.js', {heard: ''});
  ok((await p0.win.TeleNovaNative.voice()) === null, 'iOS: nothing heard -> null');

  ok(typeof TNN.fill === 'function', 'iOS: TeleNovaNative.fill exists (player.js appFill)');
  ok(p.observers.length === 1 && p.observers[0].o.subtree && p.observers[0].o.attributeFilter.indexOf('class') >= 0, 'iOS: one watch on the classes of the page');
  p.setFill(true); p.observers[0].cb([]);
  await tick(120);
  let f = p.posted.filter((o) => o.op === 'fill');
  ok(f.length === 1 && f[0].on === true, 'iOS: .pl-root.pl-fill on -> op fill on');
  p.observers[0].cb([]); p.observers[0].cb([]);
  await tick(120);
  ok(p.posted.filter((o) => o.op === 'fill').length === 1, 'iOS: no second op while nothing changed');
  p.setFill(false); p.observers[0].cb([]);
  await tick(120);
  f = p.posted.filter((o) => o.op === 'fill');
  ok(f.length === 2 && f[1].on === false, 'iOS: the player left full screen / closed -> op fill off');

  // game pads: the app's player owns them while it is up
  ok(p.nav.getGamepads().length === 1, 'iOS: the page reads the pads normally');
  const r = await TNN.player.open({url: 'https://example.com/a.mkv'});
  ok(r && r.id === 9, 'iOS: player opened');
  ok(p.nav.getGamepads().length === 0, 'iOS: no pads for the page while the app player is up (one press, one action)');
  // cue mirror with the viewer's style and place
  p.win.TNSubs = {cueCss: () => ({size: '130%', color: '#ffeb3b', bg: 'rgba(0,0,0,.9)'})};
  p.cueEl.innerHTML = '<span>שלום</span>';
  p.intervals.forEach((fn) => { try { fn(); } catch (e) { /* other timers */ } });
  const cue = p.posted.filter((o) => o.op === 'npCues').pop();
  ok(cue && cue.text === 'שלום', 'iOS: cue text mirrored');
  ok(cue && cue.style && cue.style.size === '130%' && cue.style.color === '#ffeb3b' && cue.style.bg === 'rgba(0,0,0,.9)', 'iOS: cue carries the viewer style');
  ok(cue && cue.style && Math.abs(cue.style.pos - 0.12) < 1e-9, 'iOS: cue carries the place (bottom share of the player)');
  const k = p.posted.filter((o) => o.op === 'npCues').length;
  p.intervals.forEach((fn) => { try { fn(); } catch (e) { /* other timers */ } });
  ok(p.posted.filter((o) => o.op === 'npCues').length === k, 'iOS: no repeat while text and style stay');
  p.win.TNSubs = {cueCss: () => ({size: '80%', color: '#fff', bg: 'transparent'})};
  p.intervals.forEach((fn) => { try { fn(); } catch (e) { /* other timers */ } });
  ok(p.posted.filter((o) => o.op === 'npCues').length === k + 1, 'iOS: a style change is sent');
  await TNN.player.cmd(9, 'close');
  ok(p.nav.getGamepads().length === 1, 'iOS: pads back to the page after the close');

  // ---- Mac bridge: the style too (its player is a view over the page; no fill / voice there)
  const m = page('mac-app/Resources/bridge.js');
  await m.win.TeleNovaNative.player.open({url: 'https://example.com/a.mkv'});
  m.win.TNSubs = {cueCss: () => ({size: '160%', color: '#7ff', bg: 'rgba(0,0,0,.55)'})};
  m.cueEl.innerHTML = 'hi';
  m.intervals.forEach((fn) => { try { fn(); } catch (e) { /* other timers */ } });
  const mc = m.posted.filter((o) => o.op === 'npCues').pop();
  ok(mc && mc.style && mc.style.size === '160%' && mc.style.color === '#7ff', 'Mac: cue carries the viewer style');

  // the page's styles are forms the Swift parser reads (PlayerPolicy.color / scale)
  const subs = read('web/subs.js');
  const grab = (name) => { const mm = subs.match(new RegExp('const ' + name + ' = \\{([^}]*)\\}')); assert.ok(mm, name); return mm[1].match(/'[^']*'/g).map((x) => x.slice(1, -1)); };
  for (const c of grab('COLORS').concat(grab('BGS'))) ok(/^(#[0-9a-f]{3}|#[0-9a-f]{6}|transparent|rgba?\([0-9., ]+\))$/i.test(c), 'subs.js colour readable by PlayerPolicy.color: ' + c);
  for (const s of grab('SIZES')) ok(/^\d+%$/.test(s), 'subs.js size readable by PlayerPolicy.scale: ' + s);

  // ---------------------------------------------------------------- 2. web/player.js: the iPhone app fills the screen
  const pj = read('web/player.js');
  ok(/const appFill = \(\) => \{ try \{ const n = G\.TeleNovaNative; return isIphone && !!n && n\.platform === 'ios' && typeof n\.fill === 'function'; \}/.test(pj), 'player.js appFill: iPhone + iOS app with fill only');
  ok(/else if \(engineOn\(\) \|\| appFill\(\)\) \{ root\.classList\.add\('pl-fill'\); onFs\(\); \}/.test(pj), 'player.js: the iPhone app takes pl-fill instead of webkitEnterFullscreen');
  const fs1 = pj.indexOf('function fullscreen()'), fs2 = pj.indexOf('else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen()', fs1);
  ok(fs1 > 0 && fs2 > pj.indexOf('appFill()) {', fs1), 'player.js: the system player stays the last resort (browser iPhone)');

  // ---------------------------------------------------------------- 3. Swift / project sources
  const NP = read('ios-app/Sources/NativePlayer.swift'), MNP = read('mac-app/Sources/NativePlayer.swift');
  const POL = read('ios-app/Sources/PlayerPolicy.swift'), WVC = read('ios-app/Sources/WebViewController.swift');
  const MWC = read('mac-app/Sources/MacWebController.swift'), VS = read('ios-app/Sources/VoiceSearch.swift');
  const PY = read('ios-app/project.yml'), MPY = read('mac-app/project.yml');
  ok(/^import Foundation\s*$/m.test(POL) && !/import (UIKit|Cocoa|MobileVLCKit|VLCKit)/.test(POL), 'PlayerPolicy.swift is pure (Foundation only: unit-testable, shared)');
  ok(/forced\|כפוי\|форсир/.test(POL), 'PlayerPolicy.isForced uses the words of player.js embForced');
  ok(/- path: Tests\/PlayerPolicyTests\.swift\s*\n\s*- path: Sources\/PlayerPolicy\.swift/.test(PY), 'iOS test target builds PlayerPolicy + its tests');
  ok(/- path: \.\.\/ios-app\/Sources\/PlayerPolicy\.swift/.test(MPY), 'Mac target builds the shared PlayerPolicy.swift');
  for (const [name, src] of [['iOS', NP], ['Mac', MNP]]) {
    ok(/PlayerPolicy\.entry\(id: num\.intValue, type: type, name: name, infoLang:/.test(src), name + ': track list with the container language / description (VLCMediaTracksInformation)');
    ok(/VLCMediaTracksInformationLanguage/.test(src) && /VLCMediaTracksInformationDescription/.test(src), name + ': reads the track information');
    ok(/PlayerPolicy\.autoSubOff\(current: Int\(player\.currentVideoSubTitleIndex\), chosen: subChosen\) \{ player\.currentVideoSubTitleIndex = -1 \}/.test(src), name + ': libVLC\'s own subtitle pick off (one renderer)');
    ok(/else \{ subChosen = true; chosenSub = tid; player\.currentVideoSubTitleIndex = Int32\(tid\) \}/.test(src), name + ': a page / viewer pick is remembered (also -1 = the page\'s sub -1)');
    ok(/"buf": waits, "kbps": PlayerPolicy\.kbps\(stats\.demuxBitrate\), "net": PlayerPolicy\.kbps\(stats\.inputBitrate\)/.test(src), name + ': time ticks carry buf / kbps / net');
    ok(/"engine": "vlc",\s*\n\s*"plan": PlayerPolicy\.plan/.test(src), name + ': ready carries engine + plan (fault log stall line)');
    ok(/if !trouble\("ended"\) \{ send\("ended", \[:\]\) \}/.test(src) && /if !trouble\("error"\)/.test(src) && /if trouble\("stall"\) \{ return \}/.test(src), name + ': error / early end / 30 s stall go through the reopen rule');
    ok(/media = NativePlayer(Controller|View)\.makeMedia\(url, baseOptions, at: at, live: live, retry: retries\)/.test(src), name + ': reopen = the same link at the last good second');
    ok(/":http-reconnect"/.test(src), name + ': libVLC http reconnect on');
    ok(/listed = player\.numberOfAudioTracks > 0 \|\| player\.hasVideoOut/.test(src), name + ': first ready waits for the stream list (the page\'s built-in subtitle decision)');
    ok(/showCues\(_ text: String, style: \[String: Any\] = \[:\]\)/.test(src), name + ': cue line takes the page style');
  }
  ok(/modalPresentationStyle = \.overFullScreen/.test(NP) && /modalPresentationCapturesStatusBarAppearance = true/.test(NP), 'iOS player over the page (the page is not throttled), its status bar rule kept');
  ok(!/modalPresentationStyle = \.fullScreen/.test(NP), 'iOS player no longer takes the page out of the window');
  ok(/GCController\.controllers\(\)/.test(NP) && /detachPads\(\)/.test(NP) && /\.GCControllerDidConnect/.test(NP), 'iOS player: game controllers attached and detached');
  ok(/isPointerInteractionEnabled = true/.test(NP) && /UIHoverGestureRecognizer/.test(NP), 'iOS player: iPad pointer');
  ok(/case "fill": setPageFill\(/.test(WVC) && /case "voice":/.test(WVC) && /VoiceSearch\.shared\.listen\(/.test(WVC), 'iOS controller: fill + voice ops');
  ok(/prefersStatusBarHidden: Bool \{[^}]*pageFill/.test(WVC) && /barHeight: CGFloat = pageFill \? 0/.test(WVC), 'iOS controller: the page gets the whole screen in fill');
  ok(/\|\| pageFill \|\| nplayer != nil/.test(WVC) && /nplayer\?\.setNeedsUpdateOfSupportedInterfaceOrientations\(\)/.test(WVC) && /p\.orientations = /.test(WVC), 'iOS controller: the landscape rule covers fill and the app player');
  ok(/"ev"\] as\? String\) == "ready", let w = /.test(WVC), 'iOS controller: the film size from ready decides the orientation');
  ok(/setPageFill\(false\)/.test(WVC.slice(WVC.indexOf('didCommit navigation'))), 'iOS controller: a new document ends fill');
  ok(/nplayer\?\.showCues\(\(body\["text"\] as\? String\) \?\? "", style:/.test(WVC) && /nplayer\?\.showCues\(\(body\["text"\] as\? String\) \?\? "", style:/.test(MWC), 'both controllers pass the cue style');
  ok(/format\.sampleRate > 0, format\.channelCount > 0/.test(VS), 'voice: no tap without a microphone (simulator)');
  ok(/SFSpeechRecognizer\.requestAuthorization/.test(VS) && /requestRecordPermission/.test(VS), 'voice: asks both permissions');
  ok(/setCategory\(s\.category, mode: s\.mode/.test(VS), 'voice: the sound session goes back as it was');
  for (const [name, src] of [['iOS', WVC], ['Mac', MWC]]) {
    ok(/self\.webView\.load\(URLRequest\(url: url\)\)\s*\n\s*self\.probeLive\(\)/.test(src), name + ': the copy inside the app asks for the live site again');
    ok(/if \(resp as\? HTTPURLResponse\)\?\.statusCode == 200 \{ self\.autoLive\(\) \}/.test(src) && /guard mode == \.local, !forceOffline, !probing/.test(src), name + ': back to live only when it answers, never in the offline test');
  }
  const BR = read('ios-app/Resources/bridge.js');
  ok(/html\.tnios\[data-shell="phone"\] main\{padding-left:max\(var\(--gutter\),env\(safe-area-inset-left,0px\)\)/.test(BR), 'iOS: phone layout on its side keeps out of the notch');
  ok(/NSMicrophoneUsageDescription: "[^"]{10,}"/.test(PY) && /NSSpeechRecognitionUsageDescription: "[^"]{10,}"/.test(PY), 'iOS Info.plist: microphone + speech strings (else iOS ends the app)');

  console.log('t_ios_2412 OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
