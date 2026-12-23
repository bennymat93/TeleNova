'use strict';
// node src/qa/web/t_rdstart_2312.js - 11.14.6: the owner's fault log from the car's Android head unit (23/12, a Real-Debrid
// film resumed on mobile data): "src_set 2.7 ... metadata 13.3 ... playing 16.8, engine_fail 17.7(http)".
//   1. subengine.js readSlots: the AI's sound reads never take the line from a picture that is starting or rebuffering
//      (the +3 of a free line was given to it too), and until the picture has its first data only the first unit reads
//   2. the engine itself (mock reader, fake clock): 1 read in flight while the picture has no data, 3 once it has (the
//      hold), and a picture that never reports data stops limiting after START_MS
//   3. player.js softPlayed: the half-playing check (no sound -> the built-in engine) counts the time this link really
//      played, not the clock: a film resumed at 40:00 was judged 0.9 s after its first frame (engine_fail http)
//   4. player.js sideReady: the auto-sync's 60 s of sound waits for the picture's own lead
//   5. the wiring in player.js / subengine.js
// No network, no DOM. Ends with "t_rdstart_2312 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
globalThis.__tnNoIdb = true;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const flush = async (k) => { for (let i = 0; i < (k || 20); i++) await new Promise((r) => setImmediate(r)); };
const cache = require(path.join(WEB, 'aicache.js'));
const ENGINE = require(path.join(WEB, 'subengine.js'));
const P = require(path.join(WEB, 'player.js'));
const PSRC = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
const ESRC = fs.readFileSync(path.join(WEB, 'subengine.js'), 'utf8');

(async () => {
  // ---------------------------------------------------------------- 1. readSlots
  {
    const R = ENGINE._readSlots;
    ok(typeof R === 'function', 'subengine exports _readSlots');
    ok(R({K: 3, gs: null}) === 3, 'no governor / the text path: up to 3 (as before)');
    ok(R({K: 3, gs: 0}) === 0, 'the governor says 0 (a rebuffer with the subtitles well ahead): 0 (as before)');
    ok(R({K: 3, gs: 2, playing: true}) === 2, 'playing: the governor decides (as before)');
    ok(R({K: 3, gs: 1, playing: false}) === 3, 'paused / held by the hold: the line is free, up to 3 (as before)');
    ok(R({K: 3, gs: 1, playing: false, wants: true}) === 1, 'a start or a rebuffer (play asked, the picture not running): the governor\'s 1, not 1 + 3');
    ok(R({K: 3, gs: 2, playing: false, starting: true}) === 1, 'the picture has no data yet: the first unit only');
    ok(R({K: 1, gs: 1, playing: false}) === 1, 'K bounds it');
  }
  // ---------------------------------------------------------------- 2. the engine: reads in flight at the start
  {
    cache.clear();
    let t = 5000000;
    const clock = {now: () => t, adv: (ms) => { t += ms; }};
    const reads = [];
    const af = {
      async open() { return this.reader; },
      reader: {how: 'mkv', live: false, duration: 7200, edge: () => 7200,
        read(a, b) { return new Promise((res) => { reads.push({a, b, res}); }); }},     // the line is slow: nothing answers
      governor: () => ({slots: () => 1, ahead: () => 0}),                                // a debrid link: 1 slot
    };
    const ai = {keys: () => ({gemini: 'x', claude: 'y', any: true}), loadPrompts: async () => ({}), setPreference() {}, explain: () => '',
      route: () => [{provider: 'gemini', model: 'm'}], asr: async () => ({cues: [], lang: 'en'}), translateRole: async (l) => ({lines: l, level: 1}), polishLines: async () => ({changed: {}})};
    const E = ENGINE.create({ai, af, cache, now: clock.now, every: () => () => {}, VTTCue: function (s, e, x) { this.startTime = s; this.endTime = e; this.text = x; }});
    const v = {currentTime: 2400, paused: true, ended: false, duration: 7200, readyState: 0, textTracks: [], play() {}, pause() {},
      addTextTrack(kind, label, lang) { const tr = {kind, label, language: lang, mode: 'disabled', cues: [], addCue(c) { this.cues.push(c); }, removeCue() {}}; this.textTracks.push(tr); return tr; }};
    await E.start({video: v, src: 'https://tlv2-4.download.real-debrid.com/d/X/film.mkv', kind: 'file', lang: {src: 'auto', dst: 'he'}, titleId: 'rd1', at: 2400,
      hold: {maxMs: 90000, full: true, fullMaxMs: 4 * 3600000}, playing: () => !v.paused && v.readyState >= 3, starting: () => !(v.readyState >= 2)});
    for (let i = 0; i < 12; i++) { clock.adv(250); E._tick(); await flush(); }
    ok(reads.length === 1, 'the picture has no data (its header is on the way): 1 sound read, not 3 (' + reads.length + ')');
    v.readyState = 2;                                           // loadeddata: the hold keeps the picture
    for (let i = 0; i < 4; i++) { clock.adv(250); E._tick(); await flush(); }
    ok(reads.length === 3, 'the picture has its first data, the hold waits: the free line reads 3 at a time again (' + reads.length + ')');
    E.stop();
    // a picture that never reports data: after START_MS the sound reads as before
    reads.length = 0;
    const v2 = Object.assign({}, v, {readyState: 0, textTracks: []});
    const E2 = ENGINE.create({ai, af, cache, now: clock.now, every: () => () => {}, VTTCue: function () {}});
    await E2.start({video: v2, src: 'https://tlv2-4.download.real-debrid.com/d/Y/film2.mkv', kind: 'file', lang: {src: 'auto', dst: 'he'}, titleId: 'rd2', at: 0,
      hold: {maxMs: 90000}, playing: () => false, starting: () => true});
    for (let i = 0; i < 8; i++) { clock.adv(250); E2._tick(); await flush(); }
    ok(reads.length === 1, 'starting: 1 read');
    for (let i = 0; i < 84; i++) { clock.adv(250); E2._tick(); await flush(2); }
    ok(reads.length === 3, 'no data for 20 s (an engine that never says): the limit ends (' + reads.length + ')');
    E2.stop();
  }
  // ---------------------------------------------------------------- 3. softPlayed (the half-playing check)
  {
    const st = {};
    // the car: a film resumed at 40:00 starts playing; timeupdate every 250 ms
    let now = 1000, ms = 0;
    ms = P.softPlayed(st, 1, now);
    ok(ms === 0, 'the first frame of a resumed film: nothing played yet (the clock said 2400 s > 4)');
    for (let i = 0; i < 4; i++) { now += 250; ms = P.softPlayed(st, 1, now); }
    ok(ms === 1000 && ms < P.SOFT_MS, '0.9 s after "playing" (engine_fail 17.7 in the log): not judged yet');
    for (let i = 0; i < 12; i++) { now += 250; ms = P.softPlayed(st, 1, now); }
    ok(ms >= P.SOFT_MS, '4 s of real playing: judged');
    now += 60000; ms = P.softPlayed(st, 1, now);
    ok(ms === 4000, 'a pause / a rebuffer / a hidden page (a gap over 1.5 s) does not count');
    ms = P.softPlayed(st, 2, now + 250);
    ok(ms === 0, 'a new start (another link, a retry) counts from 0');
    ok(P.SOFT_MS === 4000, 'the threshold stays 4 s');
  }
  // ---------------------------------------------------------------- 4. sideReady (the auto-sync's sound)
  {
    const R = P.sideReady;
    ok(!R({ahead: 2, paused: false, ready: 3, waited: 1000}), 'the picture just started with 2 s ahead: the 60 s of sound waits');
    ok(!R({ahead: 0, paused: false, ready: 1, waited: 5000}), 'no data yet: waits');
    ok(R({ahead: P.SIDE_AHEAD_S, paused: false, ready: 4, waited: 6000}), '15 s ahead: reads');
    ok(R({ahead: 0, paused: true, ready: 3, waited: 100}), 'paused by the viewer (the line is free): reads');
    // 11.14.11 (owner 23/12, stalls): after 20 s it still waits while the picture starves (it read whatever the buffer held)
    ok(!R({ahead: 0, paused: false, ready: 0, waited: P.SIDE_MAX_MS}), 'after 20 s: still not beside a picture with nothing ahead');
    ok(!R({ahead: 2, paused: false, ready: 3, waited: P.SIDE_MAX_MS * 5}), 'after 20 s: not beside a picture under 5 s ahead');
    ok(R({ahead: P.SIDE_MIN_S, paused: false, ready: 3, waited: P.SIDE_MAX_MS}), 'after 20 s: 5 s ahead is enough');
    ok(R({ahead: 0, paused: true, ready: 0, waited: P.SIDE_MAX_MS}), 'after 20 s: a held picture leaves the line free');
  }
  // ---------------------------------------------------------------- 5. wiring
  {
    const sc = PSRC.slice(PSRC.indexOf('    function softCheck() {'), PSRC.indexOf('const audioOnly', PSRC.indexOf('    function softCheck() {')));
    ok(/softPlayed\(s\.softSt \|\| \(s\.softSt = \{\}\), s\.wdGen, Date\.now\(\)\)/.test(sc) && /played < SOFT_MS/.test(sc), 'softCheck waits for 4 s of this link playing');
    ok(!/v\.currentTime > 4\)/.test(sc), 'softCheck no longer reads the clock as "played 4 s"');
    ok(/on\(v, 'loadstart', \(\) => \{ s\.softSt = null; \}\)/.test(PSRC), 'a new load counts its own playing time');
    ok((PSRC.match(/engNote\(engSig\(s\.sniff, url\), s\.engErr\); say\(''\); spinOff\(\); closePg\(true\); return false;/g) || []).length === 2, 'a failed engine try takes its spinner off a film that plays (both failure branches)');
    ok(/function spinOff\(\) \{ try \{ if \(alive\(\) && !s\.compat && !s\.failed && !v\.paused && v\.readyState >= 3\) spin\.hidden = true;/.test(PSRC), 'spinOff only over a running picture');
    ok(/starting: \(\) => !emb && !s\.live && !s\.failed && !\(v\.readyState >= 2\)\}/.test(PSRC), 'aiCtx tells the engine when the picture has no data yet');
    ok(/if \(!\(await sideWait\(signal\)\) \|\| aiCtx\(0\)\.src !== cx\.src\) return null;/.test(PSRC), 'the auto-sync reads the sound after sideWait (and not for a link left meanwhile)');
    ok(/const slots = readSlots\(\{K: r\.K, gs: r\.gov && !r\.text \? r\.gov\.slots\(r\.lead\) : null, playing: playing\(r\), wants: wants\(r\), starting: starting\(r\)\}\);/.test(ESRC), 'schedule() uses readSlots');
    // unchanged owner rules: the first pre-roll is the whole-video hold, the 90 s backstop, preload auto
    ok(/const pr = R\.preroll\(\{maxMs: FULL_MS,/.test(PSRC) && /const PRE_MS = 90000;/.test(PSRC), 'the pre-roll rules stay as the owner set them');
    ok(/v\.preload = 'auto';/.test(PSRC), 'the element preloads the film (it keeps loading while the hold waits)');
  }
  console.log('t_rdstart_2312 OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
