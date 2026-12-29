'use strict';
// node src/qa/web/t_subsync.js - 7.0.2 subtitle sync, MOCKS only (no network, no keys, no browser):
//   1. S.localOffset: speech starts vs cue starts -> the shift, language-free; weak evidence -> null
//   2. S.fitSync: offsets at 2-3 points -> offset + frame-rate drift (25 <-> 23.976)
//   3. S.snapToOnsets: AI line starts move to the nearest speech onset (within 0.5 s only)
//   4. S.out (TN.subsOut): one cue writer, base kept, viewer offset + drift applied
//   5. S.autoSync on a track: fake ASR samples -> applied silently with a note (cache needs TN: not covered here),
//      a manual offset the viewer set is not overridden
//   6. subengine clipTimes: YouTube clip answers in relative OR absolute time both land in the clip clock
//   7. audiofetch governor: 0 slots while rebuffering with the subtitles far ahead
// Ends with "t_subsync OK".
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
globalThis.__tnNoIdb = true;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const near = (a, b, d, m) => ok(Math.abs(a - b) <= d, m + ' (' + a + ' vs ' + b + ')');

const store = {};
globalThis.localStorage = {getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }};
globalThis.VTTCue = class { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } };
globalThis.document = {head: {appendChild() {}}, getElementById: () => null, createElement: () => ({id: '', textContent: ''})};
globalThis.TNSrt = require(path.join(WEB, 'srt.js'));
const S = require(path.join(WEB, 'subs.js'));
const E = require(path.join(WEB, 'subengine.js'));
const AF = require(path.join(WEB, 'audiofetch.js'));

const mkTrack = () => ({kind: 'subtitles', label: 'x', language: 'en', mode: 'disabled', cues: [],
  addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }});
const mkVideo = () => ({textTracks: [], currentTime: 0, addEventListener() {}, removeEventListener() {}});
// a dialogue: irregular cue starts over 2 hours (deterministic)
const starts = [];
for (let t = 3, i = 0; t < 7200; i++) { starts.push(Math.round(t * 10) / 10); t += 2.1 + ((i * 7919) % 53) / 10; }

(async () => {
  // ---- 1
  {
    const heard = starts.filter((x) => x > 600 && x < 660).map((x) => x + 2.3);
    const r = S.localOffset(starts, heard);
    ok(r && Math.abs(r.off - 2.3) < 0.11, 'localOffset finds +2.3 s');
    const r2 = S.localOffset(starts, starts.filter((x) => x > 600 && x < 660).map((x) => x - 4.0).concat([611.11]));
    ok(r2 && Math.abs(r2.off + 4.0) < 0.11, 'localOffset finds -4 s with one stray onset');
    ok(S.localOffset(starts, [100, 200]) === null, 'two onsets: too weak, nothing');
  }
  // ---- 2
  {
    ok(S.fitSync([{t: 1000, off: 1.5}, {t: 4000, off: 1.6}]).rate === 1, 'flat offsets: rate 1');
    near(S.fitSync([{t: 1000, off: 1.5}, {t: 4000, off: 1.6}]).offset, 1.55, 0.06, 'flat offsets: their mean');
    // subtitle made for 25 fps on a 23.976 video: truth = base * 25/23.976 ; local offset at t = t*(r-1)
    const r = 25 / 23.976;
    const fit = S.fitSync([1800, 3600, 5400].map((t) => ({t, off: t * (r - 1) + 0.5})));
    ok(fit && Math.abs(fit.rate - r) < 1e-9, 'drift 23.976 -> 25 found');
    near(fit.offset, 0.5, 0.06, 'drift fit keeps the constant part');
    ok(S.fitSync([{t: 1000, off: 0}, {t: 2000, off: 9}]) === null, 'points that agree on nothing: no sync');
  }
  // ---- 3
  {
    const out = S.snapToOnsets([{s: 10.3, e: 12, t: 'a'}, {s: 20, e: 21, t: 'b'}], [10, 25]);
    near(out[0].s, 10, 1e-9, 'start snapped to onset'); near(out[0].e, 11.7, 1e-9, 'length kept');
    ok(out[1].s === 20, 'no onset within 0.5 s: unchanged');
  }
  // ---- 4
  {
    const tr = mkTrack(); tr.__tnOff = 1; tr.__tnRate = 2;
    const w = S.out(tr);
    const q = w.put(10, 11, 'x', {id: 'a1'});
    ok(q && q.startTime === 21 && q.endTime === 23 && q.__tnBase[0] === 10 && q.__tnId === 'a1', 'S.out applies offset + rate, keeps the base');
    ok(w.put(5, 4, 'bad') === null, 'S.out refuses an empty line');
    w.clear(); ok(tr.cues.length === 0 && w.count() === 0, 'S.out clear');
  }
  // ---- 5
  {
    const v = mkVideo(), tr = mkTrack();
    const w = S.out(tr);
    starts.forEach((s, i) => w.put(s, s + 1.5, 'l' + i));
    S.adopt(v, tr, {label: 'found', source: 'opensubs'});
    let asked = 0;
    const truth = 1.8;
    const asr = async (a, b) => { asked++; return starts.filter((x) => x >= a && x < b).map((x) => ({s: x + truth, e: x + truth + 1})); };
    const run = S.autoSync(v, {asr, dur: 7200, points: 3, len: 60});
    const sy = await run.done;
    ok(sy && Math.abs(sy.offset - truth) < 0.11 && sy.rate === 1, 'autoSync result +1.8 s');
    near(S.offset(v), truth, 0.11, 'applied to the track');
    near(tr.cues[0].startTime, starts[0] + truth, 0.11, 'cues moved');
    ok(/1\.8/.test(S.syncNote(v)), 'a note for the panel');
    ok(asked === 3, 'three samples');
    run.stop();
    // the manual offset wins over a fresh auto run (no cache key on an adopted track)
    const v2 = mkVideo(), tr2 = mkTrack(), w2 = S.out(tr2);
    starts.forEach((s, i) => w2.put(s, s + 1.5, 'l' + i));
    S.adopt(v2, tr2, {label: 'found'});
    S.setOffset(v2, -0.7);
    await S.autoSync(v2, {asr, dur: 7200}).done;
    near(S.offset(v2), -0.7, 1e-9, 'a manual offset is not overridden');
    ok(S.autoSync(mkVideo(), {asr}).done instanceof Promise, 'no track: a resolved nothing');
  }
  // ---- 5b (7.0.2 fixes) frame-rate drift on a full film, large offsets, manual nudge vs re-check, S.matchSync
  {
    const r = 25 / 23.976;
    const sampOf = (rate, off) => [1800, 3600, 5400].map((at) => ({at, on: starts.map((x) => x * rate + off).filter((x) => x >= at && x < at + 60)}));
    const m = S.matchSync(starts, sampOf(r, 0.5), 60);
    ok(m && Math.abs(m.rate - r) < 1e-9, 'drift 23.976 -> 25 found on a 2-hour film (local shifts 75-230 s)');
    near(m.offset, 0.5, 0.11, 'and its constant part');
    const m2 = S.matchSync(starts, sampOf(1, 37.4), 60);
    ok(m2 && m2.rate === 1, 'a plain 37 s offset: rate 1');
    near(m2.offset, 37.4, 0.11, 'offsets over 12 s are found');
    const m3 = S.matchSync(starts, sampOf(1 / r, -2), 60);
    ok(m3 && Math.abs(m3.rate - 1 / r) < 1e-9, 'the other way (25 -> 23.976) too');
    // a nudge after auto-sync is the viewer's: the re-check never undoes it
    const v = mkVideo(), tr = mkTrack(), w = S.out(tr);
    starts.forEach((s, i) => w.put(s, s + 1.5, 'l' + i));
    S.adopt(v, tr, {label: 'found'});
    const asr = async (a, b) => starts.filter((x) => x >= a && x < b).map((x) => ({s: x + 2, e: x + 3}));
    let tick = null;
    const saveEvery = globalThis.setInterval;
    globalThis.setInterval = (f) => { tick = f; return 1; };
    const run = S.autoSync(v, {asr, dur: 7200, recheck: 600000});
    globalThis.setInterval = saveEvery;
    await run.done;
    near(S.offset(v), 2, 0.11, 'auto-sync applied +2');
    S.setOffset(v, 2.6);
    if (tick) { tick(); await new Promise((res) => setTimeout(res, 20)); }
    ok(!!tick, 'the re-check timer exists');
    near(S.offset(v), 2.6, 1e-9, 'the re-check keeps the viewer\'s nudge');
    S.resetSync(v);
    ok(S.offset(v) === 0, 'Reset clears the offset (and the drift)');
    run.stop();
  }
  // ---- 5c (11.18.0) a part added in the middle of the film (+2 s until 3000, +14 s after it): the re-check looks at the
  // viewer's place, so the lines follow after the cut; paused: nothing is read
  {
    const v = mkVideo(), tr = mkTrack(), w = S.out(tr);
    starts.forEach((s, i) => w.put(s, s + 1.5, 'l' + i));
    S.adopt(v, tr, {label: 'found'});
    let asked = 0, cut = 1e9;
    const listen = async (a, b) => { asked++; return starts.map((x) => x + (x > cut ? 14 : 2)).filter((x) => x >= a && x < b).map((x) => ({s: x, e: x + 1.5})); };
    let tick = null;
    const saveEvery = globalThis.setInterval;
    globalThis.setInterval = (f) => { tick = f; return 1; };
    const run = S.autoSync(v, {listen, dur: 7200, recheck: 300000});
    globalThis.setInterval = saveEvery;
    await run.done;
    near(S.offset(v), 2, 0.11, 'before the cut: +2');
    cut = 3000; v.currentTime = 4000; v.paused = true; asked = 0;
    tick(); await new Promise((res) => setTimeout(res, 20));
    ok(asked === 0, 'paused: no sound is read');
    v.paused = false; tick(); await new Promise((res) => setTimeout(res, 50));
    near(S.offset(v), 14, 0.11, 'after the cut the subtitle follows');
    run.stop();
  }
  // ---- 6
  {
    const clip = E._clipTimes;
    const rel = clip([{s: 1, e: 2}, {s: 30, e: 31}], 600, 660);
    ok(rel[0].s === 1 && rel[1].s === 30, 'relative answer kept');
    const abs = clip([{s: 601, e: 602}, {s: 630, e: 631}], 600, 660);
    ok(abs[0].s === 1 && abs[1].s === 30, 'absolute answer moved into the clip clock');
    const z = clip([{s: 1, e: 2}], 0, 60);
    ok(z[0].s === 1, 'clip at 0: both the same');
  }
  // ---- 7
  {
    const video = {paused: false, ended: false, readyState: 2, currentTime: 100, buffered: {length: 1, start: () => 0, end: () => 101}};
    const g = AF.governor(video);
    ok(g.slots(40) === 0, 'rebuffer + lead 40 s: 0 slots');
    ok(g.slots(5) === 1, 'rebuffer + lead 5 s: the subtitles need it, 1 slot');
    video.paused = true;
    ok(g.slots(40) === 2, 'paused: not a rebuffer');
  }
  console.log('t_subsync OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
