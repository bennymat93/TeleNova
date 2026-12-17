'use strict';
// node src/qa/web/t_subengine.js - V7.0: web/subengine.js (the AI subtitle engine) on MOCK providers only: no network,
// no keys, no browser. A fake clock drives the 4 Hz tick by hand. Checks:
//   start test (lead rule / 15 s cap / cache hit), play()/pause() never called by the engine (spy), library exact + hint,
//   hedged draft role, quota -> free level 0 -> upgrade when quota returns, outage -> state.err (red chip) and no pause,
//   watchdog re-attach, live time-shift lead 8-15 s, setLang at the current position, guardian stats persisted.
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
globalThis.__tnNoIdb = true;
const cache = require(path.join(WEB, 'aicache.js'));
const ENGINE = require(path.join(WEB, 'subengine.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok', n, m); };
const flush = async (k) => { for (let i = 0; i < (k || 20); i++) await new Promise((r) => setImmediate(r)); };

class Cue { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } }
function mkVideo() {
  const tracks = [];
  return {currentTime: 0, paused: true, ended: false, duration: 3600, plays: 0, pauses: 0, textTracks: tracks,
    play() { this.plays++; this.paused = false; return Promise.resolve(); }, pause() { this.pauses++; this.paused = true; },
    addTextTrack(kind, label, lang) { const t = {kind, label, language: lang, mode: 'disabled', cues: [], activeCues: null, addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }}; tracks.push(t); return t; }};
}
// a mock AI with the TNAI V7 surface
function mkAI(o) {
  o = o || {};
  const calls = {asr: 0, tr: [], polish: 0};
  const AI = {
    calls,
    keys: () => o.keys || {gemini: 'x', claude: 'y', any: true},
    loadPrompts: async () => ({}),
    setPreference(fn) { AI.pref = fn; },
    explain: (e) => 'AI: ' + (e && e.code),
    route: (role) => (o.route ? o.route(role) : [{provider: 'gemini', model: 'gemini-flash-lite-latest'}]),
    async asr(audio, a) {
      calls.asr++;
      if (o.asrFail) throw Object.assign(new Error('down'), {code: o.asrFail});
      if (a.onAttempt) a.onAttempt({provider: 'gemini', model: 'gemini-flash-latest', ok: true, ms: 900});
      const cues = [];
      for (let t = 1; t < audio.dur - 2; t += 5) cues.push({s: t, e: t + 2, text: 'Line at ' + Math.round(audio.start + t), spk: 'A', sg: 'm', to: 'B', tg: 'f', c: 0.9, t: a.combined ? 'שורה ' + Math.round(audio.start + t) : null});
      return {cues, lang: 'en', provider: 'gemini', model: 'gemini-flash-latest'};
    },
    async translateRole(lines, lang, role, a) {
      calls.tr.push({role, n: lines.length, hints: a.hints, tags: a.tags});
      if (o.free && o.free()) return {lines: lines.map((l) => 'FREE ' + l), level: 0, provider: 'gtx', model: ''};
      return {lines: lines.map((l) => (role === 'draft' ? 'D ' : 'Q ') + l), level: role === 'draft' ? 1 : 2, provider: 'claude', model: role === 'draft' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5'};
    },
    async polishLines(items) { calls.polish++; return {changed: {}, provider: 'claude', model: 'claude-opus-5-5'}; },
  };
  return AI;
}
function mkAF(o) {
  o = o || {};
  return {
    reads: [],
    async open(ctx) { return o.none ? {how: 'none', why: 'cors'} : this.reader; },
    reader: {how: 'mp4', live: !!o.live, duration: o.live ? 0 : 3600, edge: () => (o.edge ? o.edge() : 3600),
      async read(a, b) { mkAF.last.push([a, b]); return {mime: 'audio/aac', bytes: new Uint8Array(1000), start: a, dur: b - a}; }},
    governor: () => ({slots: () => 3, ahead: () => 60}),
  };
}
mkAF.last = [];
function mkEngine(ai, af, extra) {
  let t = 1000000;
  const clock = {now: () => t, adv: (ms) => { t += ms; }};
  const E = ENGINE.create(Object.assign({ai, af, cache, now: clock.now, every: () => () => {}, VTTCue: Cue}, extra || {}));
  return {E, clock};
}

(async () => {
  // ---- 1. start test by the lead rule; the engine never touches play() / pause()
  {
    const ai = mkAI(), af = mkAF();
    const {E, clock} = mkEngine(ai, af);
    const v = mkVideo();
    const states = [];
    E.on('state', (s) => states.push(s));
    await E.start({video: v, src: 'https://x/v.mp4', kind: 'file', lang: {src: 'auto', dst: 'he'}, titleId: 't1', hold: {maxMs: 15000}});
    ok(E.state().phase === 'preroll' && !E.state().ready, 'pre-roll at the start');
    for (let i = 0; i < 40 && !E.state().ready; i++) { clock.adv(250); E._tick(); await flush(); }
    const s = E.state();
    ok(s.ready && s.phase !== 'error', 'ready by the start test (' + s.readyWhy + ')');
    ok(s.readyWhy !== 'cap', 'not by the 15 s cap: the lead rule passed first');
    ok(v.plays === 0 && v.pauses === 0, 'the engine never called play() or pause()');
    ok(v.textTracks[0].mode === 'showing' && v.textTracks[0].cues.length > 0, 'one track, shown, with cues');
    const c0 = v.textTracks[0].cues[0];
    ok(Array.isArray(c0.__tnBase) && c0.__tnBase[0] === c0.startTime, 'cues keep __tnBase (the g/h offset contract)');
    ok(ai.calls.asr > 0 && !ai.calls.tr.some((x) => x.role === 'draft'), 'the hold (fast tier): one combined Gemini hear+translate call per unit, no separate draft call; Claude refines in idle time (9.4.8)');
    // play on; units continue, still no pause
    v.paused = false;
    for (let i = 0; i < 40; i++) { v.currentTime += 0.25; clock.adv(250); E._tick(); await flush(); }
    ok(v.pauses === 0 && v.plays === 0, 'after the start: still no play() / pause() from the engine');
    // pause: work ahead read-only, polish / quality in idle
    v.paused = true;
    for (let i = 0; i < 10; i++) { clock.adv(250); E._tick(); await flush(); }
    ok(ai.calls.tr.some((x) => x.role === 'quality') || ai.calls.polish > 0, 'paused: idle time upgrades lines (quality / polish)');
    ok(v.pauses === 0 && v.plays === 0, 'idle work is read-only');
    ok(Object.keys(E._stats).length > 0, 'the guardian learned per-model stats');
    E.stop();
    ok(v.textTracks[0].cues.length === 0, 'stop: the engine\'s cues leave the track');
  }
  // ---- 2. a cache hit at level 2 starts at once
  {
    cache.clear();
    await cache.putCues('t2', 'he', [{id: 'a', s: 1, e: 3, src: 'Hi', t: 'היי', q: 2}]);
    await cache.addRange('t2', 'he', 0, 3600);
    const ai = mkAI(), af = mkAF();
    const {E} = mkEngine(ai, af);
    const v = mkVideo();
    await E.start({video: v, src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't2'});
    E._tick(); await flush();
    ok(E.state().ready && E.state().readyWhy === 'cache', 'cache hit at level 2: ready at once');
    ok(ai.calls.asr === 0, 'nothing heard again');
    E.stop();
  }
  // ---- 3. library: exact used directly, near match passed as a hint
  {
    cache.clear();
    const ai = mkAI(), af = mkAF();
    const lib = {got: [], async lookup(lines, ctx) { return [{i: 0, text: 'מהספרייה', exact: true, level: 3}, {i: 1, text: 'רמז', exact: false, level: 2}]; }, put(e) { this.got.push(...e); }};
    const {E, clock} = mkEngine(ai, af, {lib});
    const v = mkVideo();
    await E.start({video: v, src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't3', hold: {maxMs: 1}});
    // 9.4.8: units during the hold are one combined Gemini call (no hint path); the ones after it translate separately
    for (let i = 0; i < 4; i++) { clock.adv(250); E._tick(); await flush(); }
    const tr = v.textTracks[0];
    ok(tr.cues.some((c) => c.text === 'מהספרייה'), 'exact library match used directly');
    ok(ai.calls.tr.some((x) => x.hints && x.hints[0] === 'רמז'), 'a near match goes to the model as a hint');
    ok(lib.got.length > 0 && lib.got.every((x) => x.s && x.t && x.src && x.src.length <= 12 && x.dst === 'he' && !('key' in x)), 'new translations go back to the library in the tmlib.js shape {s, t, src, dst} (no keys)');
    ok(E.state().libShare > 0, 'state.libShare reported');
    E.stop();
  }
  // ---- 4. every key out of quota -> free level 0, upgraded when quota returns
  {
    cache.clear();
    let quotaOut = true;
    const ai = mkAI({free: () => quotaOut});
    const {E, clock} = mkEngine(ai, mkAF());
    const v = mkVideo();
    await E.start({video: v, src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't4', hold: {maxMs: 1}});
    for (let i = 0; i < 4; i++) { clock.adv(250); E._tick(); await flush(); }   // 9.4.8: past the (combined) hold units
    ok(v.textTracks[0].cues.some((c) => /^FREE/.test(c.text)) && E.state().free > 0, 'quota out: subtitles go on at level 0');
    quotaOut = false;
    v.currentTime = 2000;                                          // away from the protected window
    clock.adv(31000); E._tick(); await flush();
    ok(v.textTracks[0].cues.some((c) => /^D /.test(c.text)), 'quota back: level-0 lines upgraded');
    E.stop();
  }
  // ---- 5. outage: ASR fails every time -> red chip (state.err), ready by the cap, never a pause
  {
    cache.clear();
    const ai = mkAI({asrFail: 'server'});
    const {E, clock} = mkEngine(ai, mkAF());
    const v = mkVideo();
    await E.start({video: v, src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't5', hold: {maxMs: 15000}});
    for (let i = 0; i < 70; i++) { clock.adv(250); E._tick(); await flush(); }
    const s = E.state();
    ok(s.ready && s.readyWhy === 'cap', 'outage: the 15 s cap releases the player');
    ok(s.err && s.err.code === 'server' && s.recover.some((x) => x.what === 'outage'), 'outage: state.err set (red chip) and logged');
    ok(v.plays === 0 && v.pauses === 0, 'outage: the engine never paused or played');
    E.stop();
  }
  // ---- 5b. 9.4.2: the RD-safe byte limit (why 'rdcap') is final: no retry loop, no 'server' error, text path or a clear message
  for (const withText of [false, true]) {
    cache.clear();
    const ai = mkAI(), af = mkAF();
    let reads = 0;
    af.reader.read = async () => { reads++; throw Object.assign(new Error('rdcap'), {why: 'rdcap'}); };
    const {E, clock} = mkEngine(ai, af);
    const v = mkVideo();
    const ctx = {video: v, src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't5b' + withText, hold: {maxMs: 15000}};
    if (withText) ctx.textFallback = async () => [{start: 1, end: 3, text: 'Hello'}];
    await E.start(ctx);
    for (let i = 0; i < 70; i++) { clock.adv(250); E._tick(); await flush(); }
    const s = E.state(), r0 = reads;
    for (let i = 0; i < 40; i++) { clock.adv(1000); E._tick(); await flush(); }
    ok(!(s.err && s.err.code === 'server'), 'rdcap' + (withText ? ' (text)' : '') + ': no "server" error');
    ok(reads === r0 && reads <= 4, 'rdcap' + (withText ? ' (text)' : '') + ': no more reads after the limit (' + reads + ')');
    if (withText) ok(v.textTracks[0].cues.length > 0, 'rdcap (text): the text path takes over');
    else ok(s.err && s.err.code === 'rdcap' && /Real-Debrid/.test(s.err.text), 'rdcap: a clear Real-Debrid limit message');
    E.stop();
  }
  // ---- 6. watchdog: a due cue while playing on a hidden track -> re-shown, miss counted
  {
    cache.clear();
    const {E, clock} = mkEngine(mkAI(), mkAF());
    const v = mkVideo();
    await E.start({video: v, src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't6', hold: {maxMs: 1}});
    clock.adv(250); E._tick(); await flush(); clock.adv(250); E._tick(); await flush();
    v.paused = false; v.currentTime = 1.5;
    v.textTracks[0].mode = 'disabled';
    E._tick();
    ok(v.textTracks[0].mode === 'showing' && E.state().miss === 1, 'watchdog re-attached the track');
    E.stop();
  }
  // ---- 7. live: time-shift target 8-15 s reported, fast tier only
  {
    cache.clear();
    const ai = mkAI();
    let edge = 100;
    const {E, clock} = mkEngine(ai, mkAF({live: true, edge: () => edge}));
    const v = mkVideo(); v.currentTime = 70;
    await E.start({video: v, src: 'u.m3u8', kind: 'live', lang: {dst: 'he'}});
    for (let i = 0; i < 8; i++) { clock.adv(250); E._tick(); await flush(); }
    const s = E.state();
    ok(s.live && s.liveLead >= 8 && s.liveLead <= 15, 'live: target lead ' + s.liveLead + ' s');
    ok(ai.calls.tr.every((x) => x.role === 'draft'), 'live: fast tier only');
    E.backToLive();
    ok(E.state().liveLead === 0, 'back to live: lead 0');
    E.stop();
  }
  // ---- 8. language change mid-play starts at the current position
  {
    cache.clear();
    const {E, clock} = mkEngine(mkAI(), mkAF());
    const v = mkVideo(); v.currentTime = 600;
    await E.start({video: v, src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't8', hold: {maxMs: 1}});
    clock.adv(250); E._tick(); await flush();
    mkAF.last.length = 0;
    await E.setLang('ru');
    clock.adv(250); E._tick(); await flush();
    ok(E.state().dst === 'ru' && mkAF.last.length && mkAF.last[0][0] >= 598, 'setLang: new target, starts at the current position');
    E.stop();
  }
  // ---- 9. no key and no text: error state, the player is released
  {
    const {E} = mkEngine(mkAI({keys: {any: false}}), mkAF());
    const s = await E.start({video: mkVideo(), src: 'u', kind: 'file', lang: {dst: 'he'}});
    ok(s.phase === 'error' && s.ready && s.err.code === 'nokey', 'no key: error + ready (plays without AI)');
    E.stop();
  }
  // ---- 9b. 11.1.x: in the apps (own storage) the no-key text says the website key must be moved / entered here
  {
    const {E} = mkEngine(mkAI({keys: {any: false}}), mkAF());
    globalThis.TNMediaRelay = {range: async () => new Uint8Array(0)};
    try {
      const s = await E.start({video: mkVideo(), src: 'u', kind: 'file', lang: {dst: 'he'}});
      ok(s.err.code === 'nokey' && s.err.text.length > 60, 'app: no key -> nokey with the app storage / Transfer & Sync hint');
    } finally { delete globalThis.TNMediaRelay; }
    E.stop();
  }
  // ---- 10. stall restart, then the aborted units fail late: no finished unit is removed (splice(-1) guard)
  {
    cache.clear();
    const af = mkAF();
    let hang = false;
    const read0 = af.reader.read;
    af.reader.read = function (a, b, signal) {
      if (!hang) return read0.call(this, a, b, signal);
      return new Promise((res, rej) => { if (signal) signal.addEventListener('abort', () => rej(Object.assign(new Error('abort'), {name: 'AbortError'}))); });
    };
    const {E, clock} = mkEngine(mkAI(), af);
    const v = mkVideo();
    await E.start({video: v, src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't10', hold: {maxMs: 1}});
    for (let i = 0; i < 6; i++) { clock.adv(250); E._tick(); await flush(); }
    const r = E._run();
    const doneBefore = r.units.filter((u) => u.st === 'done');
    ok(doneBefore.length > 0, 'stall: finished units exist before the stall');
    hang = true;
    v.paused = false; v.currentTime = 3000;                        // nothing covers it; new units hang
    clock.adv(250); E._tick(); await flush();
    clock.adv(91000); E._tick(); await flush(40);                 // guardian: abort + rebuild; the aborted reads reject
    const still = doneBefore.filter((u) => r.units.indexOf(u) >= 0).length;
    ok(still === doneBefore.length, 'stall: every finished unit is still in the table (' + still + '/' + doneBefore.length + ')');
    E.stop();
  }
  // ---- 11. paused refine pass that gains nothing (level 0) backs off instead of re-sending every tick
  {
    cache.clear();
    const ai = mkAI();
    const tr0 = ai.translateRole;
    ai.translateRole = async function (lines, lang, role, a) {
      if (role === 'quality') { ai.calls.tr.push({role, n: lines.length}); return {lines: lines.map((l) => 'FREE ' + l), level: 0}; }
      return tr0.call(this, lines, lang, role, a);
    };
    const {E, clock} = mkEngine(ai, mkAF());
    const v = mkVideo();
    await E.start({video: v, src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't11', hold: {maxMs: 1}});
    for (let i = 0; i < 4; i++) { clock.adv(250); E._tick(); await flush(); }
    const q0 = ai.calls.tr.filter((x) => x.role === 'quality').length;
    for (let i = 0; i < 20; i++) { clock.adv(250); E._tick(); await flush(); }
    const q1 = ai.calls.tr.filter((x) => x.role === 'quality').length;
    ok(q1 - q0 <= 1, 'idle: a level-0 result is not re-sent every tick (' + (q1 - q0) + ' in 5 s)');
    clock.adv(31000); E._tick(); await flush();
    ok(ai.calls.tr.filter((x) => x.role === 'quality').length > q1, 'idle: tried again after the backoff');
    E.stop();
  }
  // ---- 12. a seek before ready moves the pre-roll window (r.p0)
  {
    cache.clear();
    const af = mkAF();
    af.reader.read = (a, b, signal) => new Promise((res, rej) => { if (signal) signal.addEventListener('abort', () => rej(Object.assign(new Error('abort'), {name: 'AbortError'}))); });
    const {E, clock} = mkEngine(mkAI(), af);
    const v = mkVideo();
    await E.start({video: v, src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't12', hold: {maxMs: 15000}});
    clock.adv(250); E._tick(); await flush();
    v.currentTime = 1800;
    clock.adv(250); E._tick(); await flush();
    ok(!E.state().ready && E._run().p0 === 1800, 'seek during the pre-roll: p0 follows (' + E._run().p0 + ')');
    E.stop();
  }
  // ---- 13. 11.6.0: a sound format the device cannot decode -> the codec reason (not "needs a Gemini key"), then text
  for (const withText of [false, true]) {
    cache.clear();
    const ai = mkAI(), af = mkAF();
    af.WHY = {codec: {}}; af.explain = () => ({text: 'CODEC-TEXT', act: 'text'});
    af.reader.read = async () => ({mime: '', bytes: null, why: 'codec', codec: 'dts'});
    const {E, clock} = mkEngine(ai, af);
    const v = mkVideo();
    const ctx = {video: v, src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't13' + withText, hold: {maxMs: 15000}};
    if (withText) ctx.textFallback = async () => [{start: 1, end: 3, text: 'Hello'}];
    await E.start(ctx);
    for (let i = 0; i < 70; i++) { clock.adv(250); E._tick(); await flush(); }
    const s = E.state();
    if (withText) ok(v.textTracks[0].cues.length > 0 && !s.err, '11.6.0 codec (text): the text path takes over');
    else ok(s.err && s.err.code === 'codec' && s.err.text === 'CODEC-TEXT', '11.6.0 codec: the codec reason, not noear (' + JSON.stringify(s.err) + ')');
    E.stop();
  }
  // ---- 14. 11.6.0: stop() (or a new link) while start() awaits -> no timer, no listener, no lines from the old run
  {
    cache.clear();
    let live = 0;
    const every = () => { live++; let on = true; return () => { if (on) { on = false; live--; } }; };
    let release = null;
    const ai = mkAI();
    ai.loadPrompts = () => new Promise((res) => { release = res; });
    const {E} = mkEngine(ai, mkAF(), {every});
    const v = mkVideo();
    const p = E.start({video: v, src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't14', hold: {maxMs: 15000}});
    await flush();
    E.stop();
    release({}); await p; await flush();
    ok(live === 0 && v.textTracks.length === 0, '11.6.0: stopped during loadPrompts -> no tick timer, no track (' + live + ')');
    const af2 = mkAF();
    let open = null;
    af2.open = () => new Promise((res) => { open = res; });
    const {E: E2} = mkEngine(mkAI(), af2, {every});
    const p2 = E2.start({video: mkVideo(), src: 'u', kind: 'file', lang: {dst: 'he'}, titleId: 't14b', hold: {maxMs: 15000}});
    await flush();
    E2.stop();
    open(af2.reader); await p2; await flush();
    ok(live === 0, '11.6.0: stopped while the sound reader opened -> no leaked tick timer (' + live + ')');
  }
  console.log('t_subengine OK (' + n + ' checks)');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
