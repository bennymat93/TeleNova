'use strict';
// node src/qa/web/t_nshell_stalls_2312.js - 23/12 (owner, Google TV box, the app's own player "nshell" on a Real-Debrid
// episode: "fix these stalls thoroughly and completely"; his photo: a spinner over a film that plays, and the same subtitle
// line twice - once in a black box higher up, once at the bottom).
//   1. web/nativeplay.js - ONE subtitle renderer: the page's subtitle (or the AI) in the viewer's style and place; the
//      app's own track is switched off the moment a subtitle of the page is on (picture subtitles / libVLC draw by
//      themselves); the burned-in mask draws the page's lines itself; the app's text lines only when the page has none
//   2. web/nativeplay.js - the spinner follows the app player's REAL state: 'waiting' once when it waits, its end once
//      ('playing' / 'canplay'), from the events and from every 'time' tick (buf), so a missed event cannot leave it up;
//      a jump inside the loaded part while held ends the wait; an older app (no buf) behaves as before
//   3. web/player.js - the rebuffer meter and its fault-log line (stallMeter / stallStart / stallEnd / stallPlayed /
//      stallLine), the side reads (auto-sync, intro fingerprint) never beside a starving picture, the wiring (the
//      flush per link and at close, the hold's status line and the pre-roll card never over a playing film, the clock
//      that moves hides a stale spinner)
//   4. Android sources (no SDK here; CI compiles): the buffer plan (BufferPlan + its JVM test), the LoadControl, the
//      loader's retries, the Wi-Fi lock, one state event per change (also play() of a ready player), buf / kbps / net
//      in the ticks, libVLC's refill, largeHeap
// Ends with "t_nshell_stalls_2312 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
const JAVA = path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova');
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL ' + m); } };
const read = (p) => fs.readFileSync(p, 'utf8');

// ---- a small page: window events, a document, a <video> inside the player root
const win = new EventTarget();
globalThis.addEventListener = win.addEventListener.bind(win);
globalThis.removeEventListener = win.removeEventListener.bind(win);
const made = [];
const doc = {
  documentElement: {classList: {add() {}, remove() {}}},
  createElement: () => { const e = {style: {}, setAttribute() {}, removed: false, remove() { this.removed = true; }, innerHTML: '', className: ''}; made.push(e); return e; },
};
globalThis.document = doc;
function video() {
  const cls = new Set();
  const root = {classList: {contains: (c) => cls.has(c), add: (c) => cls.add(c), remove: (c) => cls.delete(c)}, insertBefore() {}};
  const v = new EventTarget();
  Object.assign(v, {ownerDocument: doc, style: {visibility: ''}, volume: 1, muted: false, textTracks: [], parentNode: root, calls: [],
    pause() { this.calls.push('pause'); }, load() {}, removeAttribute() {}, play() {}});
  v.seen = [];
  for (const ev of ['loadedmetadata', 'loadeddata', 'canplay', 'play', 'playing', 'pause', 'waiting', 'seeking', 'seeked', 'ended'])
    v.addEventListener(ev, () => v.seen.push(ev));
  return v;
}
const send = (detail) => win.dispatchEvent(new CustomEvent('tn-nplayer', {detail}));
const count = (v, ev) => v.seen.filter((x) => x === ev).length;

const N = require(path.join(WEB, 'nativeplay.js'));
const P = require(path.join(WEB, 'player.js'));

(async () => {
  const cmds = [];
  let nextId = 20;
  globalThis.TeleNovaNative = {player: {v: 2, caps: async () => ({v: 1, engine: 'media3', containers: ['mkv']}),
    open: async () => ({id: ++nextId}), cmd: async (id, name, value) => { cmds.push([id, name, value]); }}};

  // ================================================================ 1. one subtitle renderer
  {
    const v = video();
    const h = await N.attach(v, 'https://x.example/e.mkv', {langs: ['he']});
    const id = nextId, cue = made[made.length - 1];
    ok(cue.className === 'np-cues', 'the layer has its own class (np-cues), not the engine\'s fixed lift (cp-cues): ' + cue.className);
    ok(!/bottom:/.test(cue.style.cssText), 'its place comes from player.css (--sub-pos), not a fixed bottom');
    send({id, ev: 'ready', dur: 3082, w: 1920, h: 1080, engine: 'media3', plan: 'mid 120s/113MB',
      tracks: [{id: 2, type: 'sub', lang: 'he', title: 'Hebrew', on: true}, {id: 3, type: 'sub', lang: 'en', title: 'English'}]});
    send({id, ev: 'firstframe', ms: 900});
    // the app's own text lines: drawn while the page has no subtitle
    send({id, ev: 'cues', lines: ['דקסטר: התחייה']});
    ok(/דקסטר/.test(cue.innerHTML), 'the app\'s text line is drawn while the page has none');
    ok(!cmds.some((c) => c[1] === 'sub'), 'nothing is switched off while the app\'s track is the only one');
    // a subtitle from the sources comes on (subs.js: a track in 'showing' mode) -> the app's own track goes off, once
    v.textTracks = [{mode: 'showing', kind: 'subtitles', cues: [{startTime: 160, endTime: 165, text: 'דקסטר: התחייה'}]}];
    send({id, ev: 'time', pos: 150, buffered: 260, playing: true, buf: false});
    ok(cmds.filter((c) => c[0] === id && c[1] === 'sub' && c[2] === -1).length === 1, 'a page subtitle on: the app\'s own track is switched off (sub -1)');
    ok(h.subtitles().every((x) => !x.on) && h.info().natOff === 1, 'the handle says the app\'s track is off');
    ok(cue.innerHTML === '', 'between the page\'s lines nothing of the app is drawn (no mixing): ' + cue.innerHTML);
    send({id, ev: 'cues', lines: ['a late line of the app']});
    send({id, ev: 'time', pos: 162, buffered: 270, playing: true, buf: false});
    ok(/דקסטר/.test(cue.innerHTML) && !/late line/.test(cue.innerHTML), 'the page\'s line is drawn, the app\'s line is not');
    ok((cue.innerHTML.match(/דקסטר/g) || []).length === 1, 'the line appears once');
    send({id, ev: 'time', pos: 162.5, buffered: 270, playing: true, buf: false});
    ok(cmds.filter((c) => c[1] === 'sub' && c[2] === -1).length === 1, 'switched off once, not on every tick');
    // the viewer's look (subs.js cueCss), not a fixed black box
    globalThis.TNSubs = {cueCss: () => ({size: '130%', color: '#ffeb3b', bg: 'transparent'})};
    send({id, ev: 'time', pos: 162.6, buffered: 270, playing: true, buf: false});
    ok(/font-size:130%;color:#ffeb3b;background:transparent/.test(cue.innerHTML) && !/rgba\(0,0,0,\.45\)/.test(cue.innerHTML), 'drawn in the viewer\'s size / colour / box: ' + cue.innerHTML.slice(0, 120));
    delete globalThis.TNSubs;
    // the burned-in mask on: the player's mask overlay draws the page's lines - not here too
    v.parentNode.classList.add('pl-masked');
    send({id, ev: 'time', pos: 162.7, buffered: 270, playing: true, buf: false});
    ok(cue.innerHTML === '', 'mask on: the page\'s line is drawn by the mask only');
    v.parentNode.classList.remove('pl-masked');
    // the page's subtitle goes (the viewer picks the file's track): the app's lines are drawn again
    v.textTracks = [];
    await h.selectSubtitle(2);
    send({id, ev: 'cues', lines: ['שורה של הקובץ']});
    ok(/שורה של הקובץ/.test(cue.innerHTML) && h.subtitles().find((x) => x.id === 2).on, 'the file\'s own track chosen again: drawn, nothing switched off');
    ok(cmds.filter((c) => c[1] === 'sub' && c[2] === -1).length === 1, '... and not switched off again');
    h.detach();
  }

  // ================================================================ 2. the spinner follows the real state
  {
    // the owner's start: opened held (the subtitle wait), ready, first frame, then the wait lets it play
    const v = video();
    const h = await N.attach(v, 'https://x.example/e.mkv', {paused: true});
    const id = nextId;
    send({id, ev: 'state', state: 'buffering'});
    ok(count(v, 'waiting') === 1, 'buffering while opening: waiting');
    send({id, ev: 'ready', dur: 3082, w: 1920, h: 1080});
    send({id, ev: 'state', state: 'paused'});
    ok(v.seen.includes('canplay'), 'ready and held: canplay (the spinner goes)');
    send({id, ev: 'firstframe', ms: 1200});
    v.seen.length = 0;
    v.play();                                          // subsGate released the hold
    ok(v.seen.includes('playing'), 'play() of a ready picture: playing at once');
    // a v2 app now also says "playing" (onPlayWhenReadyChanged): harmless
    send({id, ev: 'state', state: 'playing'});
    // a refill the app announced, then a tick that says it plays again although the event went missing
    v.seen.length = 0;
    send({id, ev: 'state', state: 'buffering'});
    ok(count(v, 'waiting') === 1, 'buffering: one waiting');
    send({id, ev: 'time', pos: 162, buffered: 162.4, playing: true, buf: true});
    send({id, ev: 'time', pos: 162, buffered: 162.4, playing: true, buf: true});
    ok(count(v, 'waiting') === 1, 'ticks of the same wait add no waiting');
    send({id, ev: 'time', pos: 162.5, buffered: 175, playing: true, buf: false});
    ok(count(v, 'playing') === 1, 'the tick that says it plays ends the wait: playing (the missing event no longer matters)');
    send({id, ev: 'time', pos: 163, buffered: 176, playing: true, buf: false});
    ok(count(v, 'playing') === 1, 'one playing per wait');
    // a wait the app never announced (libVLC's refill on an older build): the tick starts it and ends it
    v.seen.length = 0;
    send({id, ev: 'time', pos: 163.2, buffered: 163.3, playing: true, buf: true});
    ok(count(v, 'waiting') === 1, 'a tick with buf: waiting');
    send({id, ev: 'state', state: 'playing'});
    ok(count(v, 'playing') === 1, 'its playing event ends it');
    send({id, ev: 'time', pos: 164, buffered: 180, playing: true, buf: false});
    ok(count(v, 'playing') === 1, 'and the next tick adds nothing');
    // a jump inside the loaded part while held: the app stays ready, says only "seeked" -> canplay
    v.pause();
    v.seen.length = 0;
    v.currentTime = 170;
    send({id, ev: 'state', state: 'seeked'});
    ok(v.seen.includes('seeked') && v.seen.includes('canplay'), 'a held jump inside the buffer ends with canplay');
    // while held, a buffering tick does not raise the spinner
    v.seen.length = 0;
    send({id, ev: 'time', pos: 170, buffered: 170, playing: false, buf: true});
    ok(count(v, 'waiting') === 0, 'held: a tick with buf raises nothing');
    // a quiet network retry of the app: buffering, then playing
    v.play();
    v.seen.length = 0;
    send({id, ev: 'state', state: 'buffering'});
    send({id, ev: 'time', pos: 170, buffered: 170, playing: true, buf: true});
    send({id, ev: 'state', state: 'playing'});
    ok(count(v, 'waiting') === 1 && count(v, 'playing') === 1, 'a retry: one waiting, one playing');
    ok(h.info().plan === '' && h.info().sub === 'media3', 'info(): engine and plan (none sent here)');
    send({id, ev: 'engine', engine: 'vlc'});
    send({id, ev: 'time', pos: 171, buffered: 171, playing: true, buf: false, kbps: 18200, net: 24000});
    ok(h.info().sub === 'vlc' && h.info().kbps === 18200 && h.info().net === 24000, 'info(): the engine moved to libVLC, the rates');
    h.detach();
    // an older app (no buf in its ticks): its events alone, as before
    const v2 = video();
    const h2 = await N.attach(v2, 'https://x.example/e.mkv', {});
    const id2 = nextId;
    send({id: id2, ev: 'ready', dur: 100});
    send({id: id2, ev: 'firstframe', ms: 500});
    v2.seen.length = 0;
    send({id: id2, ev: 'state', state: 'buffering'});
    send({id: id2, ev: 'time', pos: 10, buffered: 10, playing: true});
    ok(count(v2, 'waiting') === 1 && count(v2, 'playing') === 0, 'older app: a tick without buf changes nothing');
    send({id: id2, ev: 'state', state: 'playing'});
    ok(count(v2, 'playing') === 1, 'older app: its playing event ends the wait');
    h2.detach();
  }

  // ================================================================ 3. player.js: the rebuffer meter and its line
  {
    const m = P.stallMeter();
    ok(!P.stallStart(m, {now: 1000, pos: 5, ahead: 0, started: false}), 'not before the film started');
    ok(!P.stallStart(m, {now: 1000, pos: 5, ahead: 0, started: true, paused: true}), 'not while held');
    ok(!P.stallStart(m, {now: 2000, pos: 5, ahead: 0, started: true, seekAt: 1200}), 'not right after a jump');
    ok(P.stallStart(m, {now: 5000, pos: 162.4, ahead: 0.4, started: true, seekAt: 1200}), 'a wait while playing is a rebuffer');
    ok(!P.stallStart(m, {now: 5100, pos: 162.4, ahead: 0.4, started: true}), 'one at a time');
    ok(P.stallEnd(m, 12100) === 7100 && m.n === 1, 'it ends: 7.1 s');
    ok(P.stallEnd(m, 13000) === 0, 'ending twice counts once');
    P.stallStart(m, {now: 20000, pos: 600, ahead: 0.2, started: true});
    ok(P.stallEnd(m, 20000 + P.STALL_MIN_MS - 1) === 0 && m.n === 1, 'a blink under 0.3 s is not counted');
    P.stallStart(m, {now: 30000, pos: 900, ahead: 0, started: true});
    P.stallEnd(m, 32300);
    let now = 100000;
    for (let i = 0; i < 10; i++) { P.stallPlayed(m, now, true); now += 500; }
    P.stallPlayed(m, now + 5000, true);                 // a gap (a pause / hidden page): not counted
    ok(m.played === 4500, 'the time really played: ' + m.played);
    const line = P.stallLine(m, {engine: 'nshell/media3', kbps: 18200, net: 24000, plan: 'mid 120s/113MB'});
    ok(line === 'stalls: 2, total 9.4 s, longest 7.1 s at 2:42, ahead 0.2 s; video 18.2 Mbit/s, line 24.0 Mbit/s; nshell/media3, buffer mid 120s/113MB; played 0:04', line);
    ok(P.stallLine(P.stallMeter(), {engine: 'video'}) === 'stalls: 0; video; played 0:00', 'no rebuffer: a short line');
    ok(P.mmss(3725) === '1:02:05' && P.mmss(162) === '2:42' && P.mmss(-3) === '0:00', 'mm:ss / h:mm:ss');
    ok(/^[\w .,:;/-]+$/.test(P.stallLine(m, {engine: 'x"<y>', plan: 'a\nb'})), 'only plain words and numbers go to the fault log');
    // the fault log keeps the line as it is (redact() leaves it whole)
    const F = require(path.join(WEB, 'faultlog.js'));
    ok(F.redact(line, 900) === line, 'the fault log keeps the line unchanged');
    // the side reads (auto-sync / intro fingerprint) never beside a starving picture
    const R = P.sideReady;
    ok(!R({ahead: 20, paused: false, ready: 4, waited: 1000, need: P.SIDE_AHEAD_TV_S}), 'TV / app player: 20 s ahead is not enough yet');
    ok(R({ahead: P.SIDE_AHEAD_TV_S, paused: false, ready: 4, waited: 1000, need: P.SIDE_AHEAD_TV_S}), 'TV / app player: 45 s ahead reads');
    ok(!R({ahead: 0, paused: false, ready: 2, waited: 600000}), 'never beside a picture with nothing ahead, however long it waited');
  }

  // ================================================================ 3b. player.js wiring (source)
  {
    const PS = read(path.join(WEB, 'player.js'));
    const blk = PS.slice(PS.indexOf('// ---------- 11.14.11 (owner 23/12: a spinner over a playing film'), PS.indexOf('on(v, \'playing\', () => { s.netWait = false;'));
    ok(blk.length > 500, 'the 11.14.11 block is there');
    ok(/s\.cleanup\.push\(stallFlush\)/.test(blk) && /on\(v, 'ended', \(\) => \{ if \(alive\(\)\) stallFlush\(\); \}\)/.test(blk), 'the line is written at the end of the film and when the player closes');
    ok(/if \(s\.stallFlush\) s\.stallFlush\(\);\s+\/\/[^\n]*\n\s+s\.linkGen\+\+;/.test(PS), '... and when a link is left (before its generation moves on)');
    ok(/F\.note\('player', line, \{file: 'player\.js'\}\)/.test(blk) && /TN\.load\('faultlog'\)/.test(blk), 'into the fault log (loaded when it is not yet)');
    ok(/if \(!m\.n && m\.played < 30000\) return;/.test(blk), 'a start that did not play says nothing');
    ok(/on\(v, 'waiting', \(\) => \{[\s\S]*?stallStart\(sm\.m, \{now: Date\.now\(\), pos: v\.currentTime, ahead: aheadNow\(\), paused: v\.paused, seeking: v\.seeking, seekAt: sm\.seekAt, started: s\.started\}\)/.test(blk), 'a rebuffer starts on waiting, with the place and the lead');
    ok(/\['playing', 'canplay', 'pause', 'ended'\]\.forEach\(\(k\) => on\(v, k, \(\) => \{ stallEnd\(sm\.m, Date\.now\(\)\); \}\)\)/.test(blk), 'and ends when it plays again / is held / ends');
    ok(/preHide\('playing'\)/.test(blk) && /!\(s\.pre && s\.pre\.active\(\)\)/.test(blk), 'a pre-roll card that is no longer active never stays over a playing film');
    ok(/status\.textContent === t\('pl_subs_searching'\) && !s\.subsBusy\) say\(''\)/.test(blk), 'the subtitle wait\'s status line goes when the film plays');
    ok(/if \(moved && playing && s\.started && !spin\.hidden[^\n]*spin\.hidden = true;/.test(blk), 'a clock that moves while playing hides a stale spinner');
    ok(/now - sm\.seekAt > STALL_SEEK_MS/.test(blk) && /!s\.compatBusy/.test(blk), '... not during a jump or an engine attach');
    ok(/engine: 'nshell\/' \+ String\(i\.sub \|\| 'media3'\)/.test(blk), 'the line names the app player\'s engine (media3 / vlc), rates and buffer');
    ok(/const sideNeed = \(\) => \(tv \|\| \(s\.compat && s\.compat\.engine === 'nshell'\) \? SIDE_AHEAD_TV_S : SIDE_AHEAD_S\)/.test(PS) && /need: sideNeed\(\)/.test(PS), 'side reads wait for 45 s of lead on a TV / the app player');
    ok(/AF: sideAF\(A, ctl \? ctl\.signal : null\)/.test(PS) && /r\.read = async \(a, b, sig\) => \(\(await sideWait\(sig \|\| signal\)\) \? read\(a, b, sig\) : null\)/.test(PS), 'every read of the intro fingerprint waits for the lead too');
    const SUB = read(path.join(WEB, 'subs.js'));
    ok(/S\.cueCss = \(\) => \{ const s = S\.style\(\); return \{size: SIZES\[s\.size\] \|\| '100%', color: COLORS\[s\.color\] \|\| '#fff', bg: BGS\[s\.bg\] \|\| BGS\.half\}; \};/.test(SUB), 'subs.js gives its look as CSS values');
    const CSS = read(path.join(WEB, 'player.css'));
    ok(/\.pl-root \.np-cues\{bottom:12%;bottom:var\(--sub-pos,12%\)\}/.test(CSS) && /html\.tv \.pl-root:not\(\.pl-idle\) \.np-cues/.test(CSS), 'player.css places the layer at the viewer\'s subtitle place (TV: over the toolbar)');
    const CP = read(path.join(WEB, 'compat.js'));
    ok(/classList\.contains\('pl-masked'\)/.test(CP.slice(CP.indexOf('function drawCues()'), CP.indexOf('function drawCues()') + 600)), 'the built-in engine leaves the page\'s lines to the mask too');
  }

  // ================================================================ 4. Android (sources; CI compiles, BufferPlanTest runs on the JVM)
  {
    const NP = read(path.join(JAVA, 'NativePlayer.java')), VE = read(path.join(JAVA, 'VlcEngine.java')), BP = read(path.join(JAVA, 'BufferPlan.java')), SC = read(path.join(JAVA, 'StartControl.java'));
    const MAN = read(path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'));
    ok(fs.existsSync(path.join(ROOT, 'android', 'app', 'src', 'test', 'java', 'io', 'github', 'bennymat93', 'telenova', 'BufferPlanTest.java')), 'BufferPlanTest (JVM) is there');
    ok(/static BufferPlan of\(long heapMax, long heapUsed, boolean lowRam, boolean live\)/.test(BP) && !/import android/.test(BP), 'BufferPlan is pure');
    const open = NP.slice(NP.indexOf('JSONObject open(JSONObject o)'), NP.indexOf('void cmd(int which'));
    ok(/plan = planNow\(live\);/.test(open) && /new StartControl\(plan\)/.test(open) && /\.setLoadControl\(lc\)/.test(open) && /plan\.minMs, plan\.maxMs, plan\.playMs, plan\.rebufMs,\s*plan\.bytes, /.test(SC), 'the LoadControl comes from the plan');
    ok(/plan\.bytes, false, 0, false\);/.test(SC), 'the byte cap holds (the heap is never overrun), no back buffer');
    ok(/\.setLoadControl\(lc\)/.test(open) && /\.setWakeMode\(C\.WAKE_MODE_NETWORK\)/.test(open), 'the player uses it and keeps the Wi-Fi awake while it plays');
    ok(/setLoadErrorHandlingPolicy\(new DefaultLoadErrorHandlingPolicy\(live \? DefaultLoadErrorHandlingPolicy\.DEFAULT_MIN_LOADABLE_RETRY_COUNT_PROGRESSIVE_LIVE : LOAD_RETRIES\)\)/.test(open) && /static final int LOAD_RETRIES = 6;/.test(NP), 'a failed read is retried inside the loader (6 times) first');
    ok(open.indexOf('live = o.optBoolean("live");') < open.indexOf('plan = planNow(live);'), 'live is known before the plan');
    ok(/Runtime rt = Runtime\.getRuntime\(\);\s+return BufferPlan\.of\(rt\.maxMemory\(\), rt\.totalMemory\(\) - rt\.freeMemory\(\), low, isLive\);/.test(NP) && /isLowRamDevice\(\)/.test(NP), 'the plan is sized from the free heap and the low-RAM flag');
    ok(/android:largeHeap="true"/.test(MAN), 'largeHeap: room for the buffer on a TV box');
    // one state event per change, also play() / pause() of a player that is already ready
    ok(/private void sendState\(int me, String st\) \{\s+if \(me != id \|\| st == null \|\| st\.equals\(lastSt\)\) return;/.test(NP), 'one state event per real change');
    ok(/onPlayWhenReadyChanged\(boolean pwr, int reason\) \{[^\n]*p\.getPlaybackState\(\) == Player\.STATE_READY\) stateNow\(me\); \}/.test(NP), 'play() / pause() of a ready player is told (it was not: no playback state changed)');
    const psc = NP.slice(NP.indexOf('public void onPlaybackStateChanged(int s)'), NP.indexOf('public void onIsPlayingChanged'));
    ok(/stateNow\(me\);/.test(psc) && !/ev\(me, "state"/.test(psc), 'state changes go through stateNow');
    ok(!/ev\((me|id), "state", "state", "(paused|playing|buffering)"\)/.test(NP), 'no state event bypasses sendState');
    ok(/\.put\("buf", retrying \|\| p\.getPlaybackState\(\) == Player\.STATE_BUFFERING\)\.put\("kbps", videoKbps\(\)\)\.put\("net", netKbps\(\)\)/.test(NP), 'every tick says whether it waits, and the rates');
    ok(/\.put\("buf", v\.buffering\(\)\)/.test(NP), 'libVLC ticks say it too');
    ok(/\.put\("engine", "media3"\)\.put\("plan", plan == null \? "" : plan\.toString\(\)\)/.test(NP), 'ready names the engine and the plan');
    const err = NP.slice(NP.indexOf('public void onPlayerError(PlaybackException e)'), NP.indexOf('MediaItem.Builder mb'));
    ok(/netRetries = BufferPlan\.retriesAfter\(netRetries, lastErrAt == 0 \? Long\.MAX_VALUE : now - lastErrAt\);/.test(err) && /BufferPlan\.netRetry\(e\.errorCode, NET_RETRY\) && netRetries\+\+ < 3/.test(err), 'the quiet retries are per drop (a minute without an error gives them back)');
    ok(/retrying = true;\s+sendState\(me, "buffering"\);/.test(err), 'a quiet retry keeps the page\'s spinner (buffering), not a frozen "playing"');
    ok(/ERROR_CODE_IO_UNSPECIFIED/.test(NP.slice(NP.indexOf('static final int[] NET_RETRY'), NP.indexOf('static final int[] NET_RETRY') + 300)) && !/ERROR_CODE_IO_BAD_HTTP_STATUS/.test(NP.slice(NP.indexOf('static final int[] NET_RETRY'), NP.indexOf('static final int[] NET_RETRY') + 300)), 'a broken read is retried; an HTTP error (an expired link) goes to the page at once');
    // libVLC: one buffering per wait, and the state it ends in at 100 %
    const vb = VE.slice(VE.indexOf('case MediaPlayer.Event.Buffering:'), VE.indexOf('case MediaPlayer.Event.Paused:'));
    ok(/if \(e\.getBuffering\(\) < 100f\) \{ if \(!buffering\) \{ buffering = true; l\.onState\("buffering"\); \} \}/.test(vb), 'libVLC: one "buffering" per wait (it sends many a second)');
    ok(/else if \(buffering\) \{ buffering = false; l\.onState\(wantPlay \? "playing" : "paused"\); \}/.test(vb), 'libVLC: the wait ends with playing / paused at 100 % (it never sent a second Playing)');
    ok(/boolean buffering\(\) \{ return buffering && wantPlay; \}/.test(VE), 'libVLC: buffering() for the ticks');
  }

  console.log(fails ? 'FAILED ' + fails + ' of ' + n : 't_nshell_stalls_2312 OK (' + n + ' checks)');
  if (fails) process.exit(1);
})().catch((e) => { console.log('FAIL t_nshell_stalls_2312', e && e.stack || e); process.exit(1); });
