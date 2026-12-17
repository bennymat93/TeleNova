'use strict';
// node src/qa/web/t_ai_hold.js - the AI that listens (web/aisubs.js) and the offset of its track (web/subs.js) on
// fakes: no network, no browser, no key (a made-up test value only).
//   1. aisubs.js, shadow path: a run stopped while the picture is held for the first lines ('prep') lets the video
//      play again (it stayed paused for good); a video the viewer paused himself stays paused
//   2. subs.js S.setOffset on the adopted track: a line that aisubs.js shortened ("no overlap") after the first nudge
//      keeps its shortened end at the next nudge (two lines were on the screen together)
// Ends with "t_ai_hold OK".
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms || 0));

const store = {};
globalThis.self = globalThis;
globalThis.localStorage = {getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }};
globalThis.VTTCue = class { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } };
globalThis.location = {href: 'http://127.0.0.1/', origin: 'http://127.0.0.1'};
const mkTrack = (label, lang) => ({kind: 'subtitles', label: label || '', language: lang || '', mode: 'disabled', cues: [],
  addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }});
const mkVideo = (paused) => {
  const ev = {};
  return {textTracks: [], currentTime: 5, paused: !!paused, plays: 0, pauses: 0,
    play() { this.plays++; this.paused = false; return Promise.resolve(); }, pause() { this.pauses++; this.paused = true; },
    appendChild(el) { el._v = this; this.textTracks.push(el.track); },
    addEventListener(k, f) { (ev[k] = ev[k] || []).push(f); }, removeEventListener(k, f) { ev[k] = (ev[k] || []).filter((x) => x !== f); },
    fire(k) { (ev[k] || []).slice().forEach((f) => f({})); },
    addTextTrack(kind, label, lang) { const t = mkTrack(label, lang); this.textTracks.push(t); return t; }};
};
// the page: a shadow <video> and <track> elements
const shadows = [], byId = {};
globalThis.document = {
  head: {appendChild(el) { if (el.id) byId[el.id] = el; }},
  body: {appendChild() {}},
  getElementById: (id) => byId[id] || null,
  createElement(tag) {
    if (tag === 'video') {
      const ev = {};
      const sh = {style: {}, paused: true, seeking: false, currentTime: 0, setAttribute() {}, removeAttribute() {}, load() {}, remove() { this.gone = true; },
        play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; },
        addEventListener(k, f) { (ev[k] = ev[k] || []).push(f); }, fire(k) { (ev[k] || []).splice(0).forEach((f) => f({})); }};
      shadows.push(sh);
      return sh;
    }
    if (tag !== 'track') return {id: '', textContent: '', style: {}};
    const el = {dataset: {}, track: mkTrack(), _v: null, addEventListener() {}, remove() {}};
    return el;
  }
};
const node = () => ({connect() {}, disconnect() {}, gain: {}});
globalThis.__tnAiCtx = {state: 'running', sampleRate: 48000, destination: {}, createMediaElementSource: node, createScriptProcessor: node, createGain: node};
globalThis.__tnAiTestKey = 'test-value-not-a-key';
globalThis.TN = {lang: () => 'en', settings: {synced: () => ({}), get: (k, d) => d, set() {}}, get: (k, d) => d, put() {}, t: (k) => k,
  i18n: {add() {}}, registerProvider() {}, on() {}, provider: async () => null};
globalThis.TNSrt = require(path.join(WEB, 'srt.js'));
const S = require(path.join(WEB, 'subs.js'));
require(path.join(WEB, 'aisubs.js'));
const A = globalThis.TNAISubs;

(async () => {
  ok(A && typeof A.start === 'function', 'aisubs.js loads');
  // ---- 1. the hold
  {
    const v = mkVideo(false), states = [];
    const run = await A.start({video: v, url: 'blob:one', lang: 'en', onAi: (p) => states.push(p.phase)});
    eq(run.how, 'shadow');
    shadows[shadows.length - 1].fire('loadedmetadata');       // the copy is ready: the picture waits for the first lines
    ok(v.paused && v.pauses === 1 && states.includes('prep'), 'the picture is held ("prep")');
    run.stop();                                               // the viewer picked another subtitle / Off, or the run failed
    await sleep(5);
    ok(!v.paused && v.plays === 1, 'a run stopped during the hold lets the video play again');
    run.stop();
    await sleep(5);
    eq(v.plays, 1, 'a second stop does nothing');
    ok(shadows[shadows.length - 1].gone, 'and the shadow copy is gone');
  }
  {
    const v = mkVideo(true);                                  // the viewer paused before the AI started
    const run = await A.start({video: v, url: 'blob:two', lang: 'en', onAi() {}});
    shadows[shadows.length - 1].fire('loadedmetadata');
    run.stop();
    await sleep(5);
    ok(v.paused && v.plays === 0, 'a video the viewer paused himself is not started by a stop');
  }
  {
    const v = mkVideo(false);                                 // held after a jump, then the viewer pauses nothing: seek -> hold -> stop
    const run = await A.start({video: v, url: 'blob:three', lang: 'en', onAi() {}});
    const sh = shadows[shadows.length - 1];
    sh.fire('loadedmetadata');
    ok(v.paused, 'held');
    run.stop();
    await sleep(5);
    v.pause();                                                // the viewer pauses later: nothing of the dead run wakes it
    await sleep(5);
    ok(v.paused && v.plays === 1, 'after the stop the run never touches the video again');
  }

  // ---- 2. the offset of a line that was shortened after the first nudge
  {
    const v = mkVideo(false);
    const tr = v.addTextTrack('subtitles', 'AI', 'he');
    tr.__tnAi = true; tr.__tnOff = 0;
    // as aisubs.js addCue: the line before a new one is shortened in place (its __tnBase and its end)
    const put = (s, e, t) => {
      const off = Number(tr.__tnOff) || 0;
      for (const c of tr.cues) { const b = c.__tnBase; if (b[0] < s && b[1] > s - 0.05) { b[1] = Math.max(b[0] + 0.6, s - 0.05); c.endTime = Math.max(c.startTime + 0.01, b[1] + off); } }
      const c = new VTTCue(Math.max(0, s + off), e + off, t); c.__tnBase = [s, e]; tr.addCue(c);
    };
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    put(10, 16, 'a');
    S.adopt(v, tr, {label: 'AI', lang: 'he', source: 'ai_audio', stop() {}});
    eq(S.setOffset(v, 0.5), 0.5);                             // first nudge: 'a' is seen with its long end
    ok(near(tr.cues[0].startTime, 10.5) && near(tr.cues[0].endTime, 16.5));
    put(13, 17, 'b');                                         // starts inside 'a': 'a' now ends just before it
    ok(near(tr.cues[0].endTime, 13.45) && near(tr.cues[1].startTime, 13.5), 'aisubs.js: no overlap');
    eq(S.setOffset(v, 1), 1);                                 // second nudge
    ok(near(tr.cues[0].startTime, 11) && near(tr.cues[0].endTime, 13.95), 'the shortened line keeps its shortened end (was 17: over the next line): ' + tr.cues[0].endTime);
    ok(near(tr.cues[1].startTime, 14) && near(tr.cues[1].endTime, 18) && tr.cues[0].endTime <= tr.cues[1].startTime, 'and the two lines do not overlap');
    put(16, 19, 'c');                                         // and once more after the second nudge
    eq(S.setOffset(v, -0.5), -0.5);
    ok(tr.cues[0].endTime <= tr.cues[1].startTime && tr.cues[1].endTime <= tr.cues[2].startTime && near(tr.cues[2].startTime, 15.5), 'every later nudge too');
    tr.addCue(new VTTCue(39.5, 41.5, 'd'));                   // a line without base times still moves once per nudge
    eq(S.setOffset(v, 0), 0);
    ok(near(tr.cues[3].startTime, 40) && near(tr.cues[3].endTime, 42) && near(tr.cues[0].startTime, 10) && near(tr.cues[0].endTime, 12.95), 'reset: back to the base times');
    eq(S.setOffset(v, 2), 2);
    ok(near(tr.cues[3].startTime, 42), 'a line without base times is not shifted twice');
    S.detach(v);
  }
  // ---- 3. 11.6.0: the Gemini key of this browser's own setting counts (before: only the synced key -> "nokey")
  {
    const keep = globalThis.__tnAiTestKey, get = TN.settings.get;
    delete globalThis.__tnAiTestKey;
    let code = '';
    try { await A.start({video: mkVideo(true), url: 'blob:k0', lang: 'en', onAi() {}}); } catch (e) { code = e.code; }
    eq(code, 'nokey', 'no key anywhere -> nokey');
    TN.settings.get = (k, d) => (k === 'gemini_key' ? 'own-test-value' : d);
    code = '';
    let run = null;
    try { run = await A.start({video: mkVideo(true), url: 'blob:k1', lang: 'en', onAi() {}}); } catch (e) { code = e.code || 'x'; }
    ok(code !== 'nokey' && code !== 'noaudio', '11.6.0: a key in this browser\'s own setting starts the run (' + code + ')');
    if (run) run.stop();
    TN.settings.get = get; globalThis.__tnAiTestKey = keep;
    await sleep(5);
  }
  console.log('t_ai_hold OK (' + n + ' checks)');
  process.exit(0);                                            // (the 25 s safety timers of the holds are still pending)
})().catch((e) => { console.error(e); process.exit(1); });
