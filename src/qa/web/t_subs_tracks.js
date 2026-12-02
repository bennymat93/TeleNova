'use strict';
// node src/qa/web/t_subs_tracks.js - subs.js tracks on a fake <video> (no network, no browser), 6.7.3 fixes:
//   1. S._liveCore: a stopped run settles firstDone (false) - nobody waits for ever
//   2. S.live: a cancelled pending run -> first false; cached lines + a refused key -> the half-translated track goes;
//      the viewer's subtitle style is applied when the live track takes the screen
//   3. S.embedded: a track of the AI that listens (aisubs.js) is never "inside the file", also after a failed start
//   4. S.setOffset on an adopted, growing track: old and new lines move once, from their own base times
// Ends with "t_subs_tracks OK".
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms || 0));

// ---- a small fake page
const store = {};
globalThis.localStorage = {getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }};
globalThis.VTTCue = class { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } };
const mkTrack = (label, lang) => {
  const tr = {kind: 'subtitles', label: label || '', language: lang || '', mode: 'disabled', cues: [],
    addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }};
  return tr;
};
const byId = {};
globalThis.document = {
  head: {appendChild(el) { if (el.id) byId[el.id] = el; }},
  getElementById: (id) => byId[id] || null,
  createElement(tag) {
    if (tag !== 'track') return {id: '', textContent: ''};
    const el = {dataset: {}, track: mkTrack(), _v: null, addEventListener() {},
      remove() { if (this._v) { const i = this._v.textTracks.indexOf(this.track); if (i >= 0) this._v.textTracks.splice(i, 1); } }};
    Object.defineProperty(el, 'label', {set(x) { el.track.label = x; }, get() { return el.track.label; }});
    Object.defineProperty(el, 'srclang', {set(x) { el.track.language = x; }, get() { return el.track.language; }});
    return el;
  }
};
const mkVideo = () => {
  const ev = {};
  return {textTracks: [], currentTime: 0, appendChild(el) { el._v = this; this.textTracks.push(el.track); },
    addEventListener(k, f) { (ev[k] = ev[k] || []).push(f); }, removeEventListener(k, f) { ev[k] = (ev[k] || []).filter((x) => x !== f); },
    addTextTrack(kind, label, lang) { const t = mkTrack(label, lang); this.textTracks.push(t); return t; }};
};
globalThis.TNSrt = require(path.join(WEB, 'srt.js'));
let translate = async (lines) => lines.map((l) => 'T ' + l);
globalThis.TNAI = {PROMPT_VER: 't', keys: () => ({any: true, gemini: true}), explain: (e) => 'why: ' + e.code,
  translateLines: (lines, lang, o) => translate(lines, lang, o)};
const S = require(path.join(WEB, 'subs.js'));
const SRT = Array.from({length: 30}, (x, i) => (i + 1) + '\n00:00:' + String(i * 2).padStart(2, '0') + ',000 --> 00:00:' + String(i * 2 + 1).padStart(2, '0') + ',500\nline ' + i + '\n').join('\n');

(async () => {
  // ---- 1. the core
  {
    const cues = Array.from({length: 40}, (x, i) => ({start: i * 4, end: i * 4 + 3, text: 'L' + i}));
    const core = S._liveCore({cues, now: () => 0, translate: () => new Promise(() => {})});
    core.tick();
    await sleep();
    let got = 'pending';
    core.firstDone.then((x) => { got = x; });
    core.stop();
    await sleep();
    eq(got, false, 'a stopped run: firstDone settles with false');
    // after a good first batch a stop changes nothing
    const core2 = S._liveCore({cues, now: () => 0, translate: async (l) => l});
    core2.tick();
    eq(await core2.firstDone, true);
    core2.stop();
    eq(await core2.firstDone, true, 'stop after the first lines: still true');
  }

  // ---- 2. S.live
  {
    // a pending run that something else cancels (S.detach): first -> false, the track is gone, nothing hangs
    const v = mkVideo();
    translate = () => new Promise(() => {});
    const run = await S.live(v, SRT, 'he', {key: 'k1'});
    ok(!byId['subs-style'], 'no style yet: nothing of ours is on screen');
    eq([v.textTracks.length, S.current(v)], [1, null], 'pending: the track waits hidden, nothing is current');
    S.detach(v);
    eq([await run.first, v.textTracks.length, S.current(v)], [false, 0, null], 'cancelled while pending: first is false');
    // S.cancelPending does the same without touching what is on screen
    S.attach(v, 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nhuman\n', {label: 'human', lang: 'he'});
    const run2 = await S.live(v, SRT, 'he', {key: 'k1'});
    S.cancelPending(v);
    eq([await run2.first, S.current(v).label, v.textTracks.length], [false, 'human', 1], 'cancelPending: the subtitle on screen stays');
    S.detach(v);
    delete byId['subs-style'];

    // the first lines arrive: the track takes the screen WITH the viewer's style
    const v2 = mkVideo();
    translate = async (lines) => lines.map((l) => 'T ' + l);
    const run3 = await S.live(v2, SRT, 'he', {key: 'k2'});
    eq(await run3.first, true);
    ok(S.current(v2) && S.current(v2).ai && run3.track.mode === 'showing', 'live AI track is the current one');
    ok(byId['subs-style'] && /video::cue/.test(byId['subs-style'].textContent), 'S.live applies the subtitle style (no other subtitle was attached first)');
    run3.stop(); S.detach(v2);

    // lines from the device (cache) are on screen at once; then the key is refused: nothing half-translated stays
    const v3 = mkVideo();
    const cues = globalThis.TNSrt.parse(SRT);
    store['tn_subsai:t:he:k3:' + cues.length + ':' + Math.round(cues[0].start)] = JSON.stringify({0: 'cached 0', 1: 'cached 1'});
    translate = async () => { throw Object.assign(new Error('bad key'), {code: 'badkey'}); };
    const run4 = await S.live(v3, SRT, 'he', {key: 'k3'});
    ok(S.current(v3) && S.current(v3).ai, 'cached lines: the track is on screen before the first answer');
    eq(await run4.first, false, 'a refused key: first is false');
    eq([S.current(v3), v3.textTracks.length, S.aiState(v3).phase, S.aiState(v3).err.code], [null, 0, 'failed', 'badkey'], 'the committed track is removed, the failure is said');
  }

  // ---- 3. embedded
  {
    const v = mkVideo();
    const own = v.addTextTrack('subtitles', 'English', 'en');
    const ai = v.addTextTrack('subtitles', 'AI', 'he');
    v.__tnAiTrack = ai;                                  // aisubs.js start() that failed before S.adopt
    eq(S.embedded(v).map((x) => x.label), ['English'], 'the AI track of a failed start is not a track of the file');
    const old = v.addTextTrack('subtitles', 'AI', 'ru'); // an earlier run in another language (marked by aisubs.js)
    old.__tnAi = true;
    const other = v.addTextTrack('subtitles', 'AI2', 'he');
    S.own(other);
    eq(S.embedded(v).map((x) => x.label), ['English'], '__tnAi / S.own tracks are ours');
    ok(own.mode === 'disabled');
  }

  // ---- 4. the offset of a track that grows
  {
    const v = mkVideo();
    const tr = v.addTextTrack('subtitles', 'AI', 'he');
    tr.__tnAi = true; tr.__tnOff = 0;
    const put = (s, e, t) => { const off = Number(tr.__tnOff) || 0; const c = new VTTCue(Math.max(0, s + off), e + off, t); c.__tnBase = [s, e]; tr.addCue(c); };   // as aisubs.js addCue
    put(10, 12, 'a'); put(20, 22, 'b');
    S.adopt(v, tr, {label: 'AI', lang: 'he', source: 'ai_audio', stop() {}});
    eq(S.setOffset(v, 0.5), 0.5);
    eq(tr.cues.map((c) => [c.startTime, c.endTime]), [[10.5, 12.5], [20.5, 22.5]]);
    eq(tr.__tnOff, 0.5, 'the lines to come are told the offset');
    put(30, 32, 'c');                                    // arrives after the nudge, already shifted
    tr.addCue(new VTTCue(40.5, 42.5, 'd'));              // a line without base times: taken as shifted by the current offset
    eq(S.setOffset(v, 1), 1);
    eq(tr.cues.map((c) => [c.startTime, c.endTime]), [[11, 13], [21, 23], [31, 33], [41, 43]], 'second nudge: every line once, old and new');
    eq(S.setOffset(v, 0), 0);
    eq(tr.cues.map((c) => c.startTime), [10, 20, 30, 40], 'reset: back to the base times');
    S.detach(v);
  }
  console.log('t_subs_tracks OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
