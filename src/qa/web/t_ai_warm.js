'use strict';
// node src/qa/web/t_ai_warm.js - 11.4.x AI subtitles speed: (1) the head start on the link pick (TNSubEngine.warm):
// the sound reader opens and the first chunk is read and heard BEFORE play(); the real start() takes it over;
// (2) the first chunk asks a Flash-Lite model first (TNAI.asr {fast}), falls back on 404 / quota.
// Mock providers, real timers (scaled): open 300 ms, read 400 ms, Flash-Lite 600 ms, Flash 1500 ms; play() comes
// 1500 ms after the pick (sources / engine pick / subtitle search). Measures time-to-first-subtitle before / after.
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
globalThis.__tnNoIdb = true;
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } else console.log('ok', n, m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class Cue { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } }
function mkVideo() {
  return {currentTime: 0, paused: true, duration: 3600, textTracks: [],
    addTextTrack(kind, label, lang) { const t = {kind, label, language: lang, mode: 'disabled', cues: [], addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }}; this.textTracks.push(t); return t; }};
}
const T = {open: 300, read: 400, lite: 600, flash: 1500, play: 1500};
function mkAI(log) {
  return {
    keys: () => ({gemini: 'x', claude: '', any: true}),
    loadPrompts: async () => ({}),
    setPreference() {},
    async asr(audio, a) {
      const model = a.fast ? 'gemini-flash-lite-latest' : 'gemini-flash-latest';
      log.push({model, fast: !!a.fast, start: audio.start});
      await sleep(a.fast ? T.lite : T.flash);
      if (a.signal && a.signal.aborted) throw Object.assign(new Error('aborted'), {code: 'aborted'});
      const cues = [];
      for (let t = 2; t < audio.dur - 2; t += 5) cues.push({s: t, e: t + 2, text: 'Line ' + Math.round(audio.start + t), t: 'שורה ' + Math.round(audio.start + t)});
      return {cues, lang: 'en', provider: 'gemini', model};
    },
    async translateRole(lines) { return {lines: lines.map((l) => 'D ' + l), level: 1, provider: 'gemini', model: 'm'}; },
  };
}
function mkAF(cnt) {
  const reader = {how: 'mp4', duration: 3600, async read(a, b) { cnt.read++; await sleep(T.read); return {mime: 'audio/aac', bytes: new Uint8Array(1000), start: a, dur: b - a}; }};
  return {async open() { cnt.open++; await sleep(T.open); return reader; }, governor: () => ({slots: () => 3})};
}
async function firstCue(warm) {
  delete require.cache[require.resolve(path.join(WEB, 'subengine.js'))];
  const ENGINE = require(path.join(WEB, 'subengine.js'));
  const log = [], cnt = {open: 0, read: 0};
  const E = ENGINE.create({ai: mkAI(log), af: mkAF(cnt), VTTCue: Cue});
  const v = mkVideo(), ctx = {src: 'https://x/film.mp4', kind: 'file', lang: {src: 'auto', dst: 'he'}, at: 0, title: 'Film'};
  const t0 = Date.now();
  let first = 0;
  E.on('cue', () => { if (!first) first = Date.now() - t0; });
  if (warm) ok(!!E.warm(ctx, {asr: true}), 'warm() accepted on the link pick');
  await sleep(T.play);                                 // the pick -> play() gap
  await E.start(Object.assign({}, ctx, {video: v, hold: {maxMs: 15000}}));
  for (let i = 0; i < 100 && !first; i++) await sleep(50);
  if (!first) { const tr = v.textTracks[0]; if (tr && tr.cues.length) first = Date.now() - t0; }
  E.stop();
  return {first, log, cnt};
}

(async () => {
  const before = await firstCue(false);
  const after = await firstCue(true);
  console.log('time-to-first-subtitle from the pick: before ' + before.first + ' ms, after ' + after.first + ' ms');
  ok(before.first > 0 && after.first > 0, 'both runs produced subtitles');
  ok(after.first < before.first - 1000, 'the head start saves > 1 s (' + (before.first - after.first) + ' ms)');
  ok(after.cnt.open === 1, 'the reader opened once (warm), start() reused it');
  ok(after.log.filter((x) => x.start === 0).length === 1, 'the first chunk was heard once (no second ASR call for it)');
  ok(before.log[0] && before.log[0].fast && before.log[0].start === 0, 'without warm the first chunk asks Flash-Lite first (fast)');
  ok(before.log.filter((x) => x.fast).length === 1, 'only the first chunk is fast');
  // a different link / language: the warm-up is dropped, never used
  {
    delete require.cache[require.resolve(path.join(WEB, 'subengine.js'))];
    const ENGINE = require(path.join(WEB, 'subengine.js'));
    const log = [], cnt = {open: 0, read: 0};
    const E = ENGINE.create({ai: mkAI(log), af: mkAF(cnt), VTTCue: Cue});
    E.warm({src: 'https://x/a.mp4', kind: 'file', lang: {dst: 'he'}}, {asr: true});
    await E.start({video: mkVideo(), src: 'https://x/b.mp4', kind: 'file', lang: {src: 'auto', dst: 'he'}, hold: {maxMs: 15000}});
    await sleep(2500);
    E.stop();
    ok(cnt.open === 2, 'another link opens its own reader');
    ok(!E.warm({src: 'https://x/live', kind: 'live', lang: {dst: 'he'}}), 'no warm for live');
  }
  // TNAI.asr {fast}: Flash-Lite first, fallback to the rest on a 404
  {
    const AI = require(path.join(WEB, 'ai.js'));
    const route = AI.route, hedge = AI.hedge;
    let seen = null;
    AI.route = () => [{provider: 'gemini', model: 'gemini-flash-latest'}, {provider: 'gemini', model: 'gemini-3.8-flash'}, {provider: 'gemini', model: 'gemini-flash-lite-latest'}, {provider: 'gemini', model: 'gemini-3.5-flash-lite'}];
    AI.hedge = async (cands) => { seen = cands.map((c) => c.model); return {value: {cues: [], lang: 'en'}, provider: 'gemini', model: cands[0].model, ms: 1}; };
    await AI.asr({mime: 'audio/aac', bytes: new Uint8Array(10), dur: 20}, {fast: true, lang: 'he'});
    ok(seen && /flash-lite/.test(seen[0]) && /flash-lite/.test(seen[1]) && seen.length === 4, 'asr fast: Flash-Lite models first, the others stay as fallback: ' + seen);
    await AI.asr({mime: 'audio/aac', bytes: new Uint8Array(10), dur: 20}, {lang: 'he'});
    ok(seen[0] === 'gemini-flash-latest', 'asr without fast: the quality order unchanged');
    AI.route = route; AI.hedge = hedge;
  }
  console.log(fails ? 'FAILED ' + fails : 't_ai_warm OK (' + n + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack); process.exit(1); });
