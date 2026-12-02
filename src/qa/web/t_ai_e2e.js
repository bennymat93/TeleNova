'use strict';
// node src/qa/web/t_ai_e2e.js - V7.0 integration: the REAL modules wired together, MOCK providers only (a fake fetch
// answers as Gemini / Claude would; fake keys; no network, no browser):
//   subengine.js -> ai.js (route / hedge / asr / translateRole) -> aikeys.js (rotation) ; aicache.js (title cache) ;
//   tmlib.js core Index (the library contract lookup/put as TNLib exposes it) ; a mock sound reader (audiofetch has its
//   own test, t_audiofetch.js).
// Scenarios: a 60-min file: start -> pre-roll <= 15 s -> play with zero engine pauses; a user pause changes no state;
// a seek far ahead; quota exhaustion on one key and on a whole provider; a slow provider (hedge); the library / cache
// hit on the second run (instant start); a live kind with the time-shift lead; and no key text in any state or log.
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
globalThis.__tnNoIdb = true;

// ---- keys (fake), settings, TNAiKeys (the real module, in-memory park store)
const FAKE = {g1: 'FAKE_gemini_key_A_000000000000000000', g2: 'FAKE_gemini_key_B_000000000000000000', c1: 'sk-ant-FAKE-claude-key-0000000000000'};
let CFG = {};
const KEYMOD = require(path.join(WEB, 'aikeys.js'));
let parkStore = {};
globalThis.TNAiKeys = KEYMOD.make((k) => CFG[k] || '', {get: () => parkStore, set: (o) => { parkStore = JSON.parse(JSON.stringify(o)); }});
const AI = require(path.join(WEB, 'ai.js'));
globalThis.TNAI = AI;
AI._cfg = (k) => CFG[k] || '';
AI._backoff = [1, 2];
AI._sleep = () => Promise.resolve();
const cache = require(path.join(WEB, 'aicache.js'));
const TM = require(path.join(WEB, 'tmlib.js'));
const ENGINE = require(path.join(WEB, 'subengine.js'));

// the library as TNLib exposes it (lookup / put), over the real core Index (no IndexedDB in node)
function mkLib() {
  const idx = new TM.Index();
  const L = {puts: 0, looks: 0,
    async lookup(lines, ctx) { L.looks++; return idx.lookup(lines, ctx || {}); },
    async put(es) { let c = 0; for (const x of es) { const e = TM.clean(x, Date.now()); if (e && idx.add(e)) c++; } L.puts += c; return c; }};
  return L;
}

// ---- the fake providers
const sent = [];                          // every request (url + headers + body) - checked for key leaks into URLs
const P = {exhausted: new Set(), geminiDown: false, claudeDown: false, geminiDelay: 0, claudeDelay: 0, calls: {gemini: 0, claude: 0, asr: 0, gtx: 0}};
const J = (body, status) => new Response(JSON.stringify(body), {status: status || 200, headers: {'content-type': 'application/json'}});
const sleep = (ms, sig) => new Promise((ok, no) => { const t = setTimeout(ok, ms); if (sig) sig.addEventListener('abort', () => { clearTimeout(t); no(Object.assign(new Error('aborted'), {name: 'AbortError'})); }, {once: true}); });
const linesOf = (user) => { const m = String(user).split('\nLines:\n')[1] || ''; return m.split('\n').filter(Boolean).map((l) => { const i = l.indexOf('|'); return [l.slice(0, i), l.slice(i + 1).replace(/^\[[^\]]*\]\s*/, '').replace(/\s*\{TM:[^}]*\}$/, '')]; }); };
const heb = (t) => 'תרגום ' + t;
globalThis.fetch = async (url, o) => {
  url = String(url); o = o || {};
  const h = o.headers || {};
  sent.push({url, key: h['x-goog-api-key'] || h['x-api-key'] || ''});
  if (url.startsWith('https://translate.googleapis.com/')) { P.calls.gtx++; return J({}, 500); }
  if (url.indexOf('generativelanguage.googleapis.com') >= 0) {
    P.calls.gemini++;
    const key = h['x-goog-api-key'];
    if (P.geminiDown || P.exhausted.has(key)) return J({error: {code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota'}}, 429);
    if (P.geminiDelay) await sleep(P.geminiDelay, o.signal);
    const b = JSON.parse(o.body);
    const parts = b.contents[0].parts;
    const media = parts.find((x) => x.inline_data || x.file_data);
    if (media) {
      P.calls.asr++;
      const n = Buffer.from(media.inline_data.data, 'base64').length, dur = n / 10;     // the mock reader: 10 bytes per second
      const cues = [];
      for (let t = 1; t < dur - 2; t += 6) cues.push({s: t, e: t + 2.5, spk: t % 12 < 6 ? 'A' : 'B', sg: 'm', to: 'B', tg: 'f', text: 'Spoken line ' + Math.round(t), c: 0.9, t: heb('line ' + Math.round(t))});
      return J({candidates: [{content: {parts: [{text: JSON.stringify({lang: 'en', cues})}]}, finishReason: 'STOP'}]});
    }
    const text = parts.map((x) => x.text || '').join('');
    return J({candidates: [{content: {parts: [{text: linesOf(text).map(([n, s]) => n + '|' + heb(s)).join('\n')}]}, finishReason: 'STOP'}]});
  }
  if (url.startsWith('https://api.anthropic.com/')) {
    P.calls.claude++;
    if (P.claudeDown) return J({type: 'error', error: {type: 'rate_limit_error', message: 'rate'}}, 429);
    if (P.claudeDelay) await sleep(P.claudeDelay, o.signal);
    const b = JSON.parse(o.body), user = b.messages[0].content;
    const text = / => /.test(user) ? 'NONE' : linesOf(user).map(([n, s]) => n + '|' + heb(s)).join('\n');
    return J({type: 'message', role: 'assistant', content: [{type: 'text', text}], stop_reason: 'end_turn', usage: {input_tokens: 10, output_tokens: 10}});
  }
  return J({}, 404);
};

// ---- player side: a fake video + the mock sound reader
class Cue { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } }
function mkVideo(dur) {
  const tracks = [];
  return {currentTime: 0, paused: true, ended: false, duration: dur, plays: 0, pauses: 0, textTracks: tracks,
    play() { this.plays++; this.paused = false; return Promise.resolve(); }, pause() { this.pauses++; this.paused = true; },
    addTextTrack(kind, label, lang) { const t = {kind, label, language: lang, mode: 'disabled', cues: [], addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }}; tracks.push(t); return t; }};
}
function mkAF(o) {
  o = o || {};
  const reads = [];
  return {reads,
    async open() { return {how: o.live ? 'hls' : 'mp4', live: !!o.live, duration: o.live ? 0 : 3600, edge: () => (o.edge ? o.edge() : 3600),
      async read(a, b) { reads.push([a, b]); return {mime: 'audio/mp4a', bytes: new Uint8Array(Math.max(1, Math.round((b - a) * 10))), start: a, dur: b - a}; }}; },
    governor: () => ({slots: () => 4, ahead: () => 120})};
}
const flush = async (k) => { for (let i = 0; i < (k || 15); i++) await new Promise((r) => setImmediate(r)); };
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (c) console.log('ok', n, m); else { fails++; console.log('FAIL', n, m); } };

function mkEngine(lib) {
  return ENGINE.create({ai: AI, af: null, cache, lib, every: () => () => {}, VTTCue: Cue});
}
// drive the engine's 4 Hz tick for `sec` seconds of (real) wall time, the video playing when `play`
async function run(E, v, sec, play, step) {
  const steps = Math.round(sec * 4);
  for (let i = 0; i < steps; i++) {
    if (play && !v.paused) v.currentTime = Math.min(v.duration || 1e9, v.currentTime + (step || 0.25));
    E._tick(); await flush(4);
    await new Promise((r) => setTimeout(r, 2));
  }
}
const stateKeys = (s) => JSON.stringify([s.phase, s.ready, s.err && s.err.code]);

(async () => {
  CFG = {gemini_key: FAKE.g1, gemini_keys: FAKE.g2, claude_key: FAKE.c1, ai_quality: 'balanced'};
  cache.clear();
  const lib = mkLib();
  // ================================================================ 1. a 60-min file: pre-roll, play, pause, seek
  {
    const af = mkAF(), E = mkEngine(lib);
    E._deps = null;
    const v = mkVideo(3600);
    const ctx = {video: v, src: 'https://x/movie.mp4', kind: 'file', lang: {src: 'auto', dst: 'he'}, titleId: 'tt-e2e', title: 'E2E', hold: {maxMs: 15000}, quality: 'balanced'};
    globalThis.TNAudioFetch = af;
    const E2 = ENGINE.create({ai: AI, af, cache, lib, every: () => () => {}, VTTCue: Cue});
    const states = [];
    E2.on('state', (s) => states.push(s));
    const t0 = Date.now();
    await E2.start(ctx);
    for (let i = 0; i < 200 && !E2.state().ready; i++) { E2._tick(); await flush(4); await new Promise((r) => setTimeout(r, 5)); }
    const s = E2.state(), took = Date.now() - t0;
    ok(s.ready && s.phase !== 'error', '1: ready (' + s.readyWhy + ') in ' + took + ' ms');
    ok(took <= 15000 && s.readyWhy !== 'cap', '1: pre-roll <= 15 s and not by the cap');
    ok(P.calls.asr > 0 && v.textTracks.length === 1 && v.textTracks[0].cues.length > 0, '1: heard and wrote cues into one track');
    ok(v.textTracks[0].cues.every((c) => /[֐-׿]/.test(c.text)), '1: every cue is Hebrew');
    // play 3 minutes of film at 4x tick speed (1 s of film per tick)
    v.paused = false;
    await run(E2, v, 45, true, 1);
    ok(v.pauses === 0 && v.plays === 0, '1: zero engine play()/pause() while playing (t=' + Math.round(v.currentTime) + ')');
    const at = v.currentTime, cov = v.textTracks[0].cues.filter((c) => c.startTime > at && c.startTime < at + 60).length;
    ok(cov > 0, '1: lines are ready ahead of the playhead (' + cov + ' in the next minute)');
    // the user pauses: the engine changes no phase / ready / error
    v.paused = true;
    const before = stateKeys(E2.state());
    await run(E2, v, 5, false);
    ok(stateKeys(E2.state()) === before && v.plays === 0, '1: user pause -> no state change, no play()');
    // seek far ahead (minute 45): new units there, the engine keeps going without a pause
    v.currentTime = 2700; v.paused = false;
    const r0 = af.reads.length;
    await run(E2, v, 10, true, 0.25);
    ok(af.reads.slice(r0).some(([a]) => a >= 2690 && a < 2760), '1: after the seek the next units start at the new playhead');
    ok(v.textTracks[0].cues.some((c) => c.startTime >= 2700 && c.startTime < 2760), '1: cues at minute 45 after the seek');
    ok(v.pauses === 0, '1: still no pause after the seek');
    ok(lib.puts > 0, '1: translated lines went into the library (' + lib.puts + ')');
    E2.stop();
  }
  // ================================================================ 2. quota: one key, then the whole provider
  {
    globalThis.TNAiKeys.reset();
    P.exhausted.add(FAKE.g1);
    const before = P.calls.gemini;
    const af = mkAF(), E = ENGINE.create({ai: AI, af, cache, lib: mkLib(), every: () => () => {}, VTTCue: Cue});
    const v = mkVideo(3600);
    await E.start({video: v, src: 'https://x/q.mp4', kind: 'file', lang: {dst: 'he'}, titleId: 'tt-q1', hold: {maxMs: 15000}});
    for (let i = 0; i < 200 && !E.state().ready; i++) { E._tick(); await flush(4); await new Promise((r) => setTimeout(r, 5)); }
    ok(E.state().ready && !E.state().err, '2a: one Gemini key out of quota -> the next key hears, no error');
    const usedB = sent.slice(-50).some((x) => x.key === FAKE.g2);
    ok(usedB && P.calls.gemini > before, '2a: the second key was used after the first one was parked');
    ok(globalThis.TNAiKeys.status('gemini').some((x) => x.parked), '2a: the exhausted key is parked in TNAiKeys');
    E.stop();
    // the whole Gemini provider out: no ear -> text continues? there is no text here: error chip, never a pause
    P.geminiDown = true; globalThis.TNAiKeys.reset(); AI.reset && AI.reset();
    const E3 = ENGINE.create({ai: AI, af, cache, lib: mkLib(), every: () => () => {}, VTTCue: Cue});
    const v3 = mkVideo(3600);
    await E3.start({video: v3, src: 'https://x/q2.mp4', kind: 'file', lang: {dst: 'he'}, titleId: 'tt-q2', hold: {maxMs: 15000}});
    for (let i = 0; i < 120 && !E3.state().ready; i++) { E3._tick(); await flush(4); await new Promise((r) => setTimeout(r, 5)); }
    const s3 = E3.state();
    ok(s3.ready, '2b: the whole ear provider out -> still released (' + (s3.readyWhy || s3.phase) + '), the film is never held');
    ok(v3.pauses === 0 && v3.plays === 0, '2b: no pause / play from the engine');
    E3.stop();
    // text subtitles + Claude out of quota + Gemini out: free level 0, then upgraded when quota returns
    P.claudeDown = true;
    const E4 = ENGINE.create({ai: AI, af, cache, lib: mkLib(), every: () => () => {}, VTTCue: Cue});
    const v4 = mkVideo(3600);
    const textCues = []; for (let t = 2; t < 600; t += 5) textCues.push({start: t, end: t + 2, text: 'Text line ' + t});
    await E4.start({video: v4, src: 'https://x/t.mp4', kind: 'file', lang: {src: 'en', dst: 'he'}, titleId: 'tt-q3', textCues, hold: {maxMs: 15000}});
    for (let i = 0; i < 120 && !E4.state().ready; i++) { E4._tick(); await flush(4); await new Promise((r) => setTimeout(r, 5)); }
    ok(E4.state().ready && v4.textTracks[0] && v4.textTracks[0].cues.length > 0, '2c: both providers out -> free level-0 lines still shown');
    const lv0 = Array.from(E4._run().cues.values()).filter((c) => (c.q || 0) === 0).length;
    ok(lv0 > 0, '2c: those lines are level 0 (' + lv0 + ')');
    E4.stop();
    P.claudeDown = false; P.geminiDown = false; P.exhausted.clear(); globalThis.TNAiKeys.reset(); AI.reset && AI.reset();
  }
  // ================================================================ 3. a slow provider: the hedge answers from the other one
  {
    P.claudeDelay = 4000;
    const t0 = Date.now();
    const res = await AI.translateRole(['Hello there', 'How are you'], 'he', 'draft', {after: 0});
    const ms = Date.now() - t0;
    ok(res.level >= 1 && res.provider === 'gemini' && ms < 3000, '3: Claude slow (4 s) -> the hedged draft is answered by Gemini in ' + ms + ' ms');
    P.claudeDelay = 0;
    P.geminiDelay = 4000;
    const t1 = Date.now();
    const r2 = await AI.translateRole(['Good night'], 'he', 'draft', {after: 0});
    ok(r2.provider === 'claude' && Date.now() - t1 < 3000, '3: and the other way round (Gemini slow -> Claude)');
    P.geminiDelay = 0;
  }
  // ================================================================ 4. second run of the same title: instant start from the cache
  {
    const asr0 = P.calls.asr;
    const af = mkAF(), E = ENGINE.create({ai: AI, af, cache, lib, every: () => () => {}, VTTCue: Cue});
    const v = mkVideo(3600);
    const t0 = Date.now();
    await E.start({video: v, src: 'https://x/movie.mp4', kind: 'file', lang: {src: 'auto', dst: 'he'}, titleId: 'tt-e2e', hold: {maxMs: 15000}});
    E._tick(); await flush(6);
    const s = E.state();
    ok(s.ready && (s.readyWhy === 'cache' || s.readyWhy === 'covered'), '4: second run: ready at once from the cache (' + s.readyWhy + ', ' + (Date.now() - t0) + ' ms)');
    ok(P.calls.asr === asr0, '4: nothing heard again for the start');
    ok(v.textTracks[0].cues.length > 0, '4: the cached cues are on the track');
    E.stop();
    // the library: the same source text in another title is found as an exact hit
    const hits = await lib.lookup(['Spoken line 1'], {src: 'en', dst: 'he'});
    ok(hits.length && /[֐-׿]/.test(hits[0].text), '4: the library returns the stored line for another title');
  }
  // ================================================================ 5. live: fast tier, lead 8-15 s, back to live
  {
    let edge = 100;
    const af = mkAF({live: true, edge: () => edge});
    const E = ENGINE.create({ai: AI, af, cache, lib: mkLib(), every: () => () => {}, VTTCue: Cue});
    const v = mkVideo(Infinity);
    v.currentTime = 90;
    await E.start({video: v, src: 'https://x/live.m3u8', kind: 'live', lang: {src: 'auto', dst: 'he'}, titleId: 'live:ch1', hold: {maxMs: 0}, tier: 'fast'});
    v.paused = false;
    for (let i = 0; i < 120; i++) { edge += 0.25; v.currentTime += 0.25; E._tick(); await flush(4); await new Promise((r) => setTimeout(r, 2)); }
    const s = E.state();
    ok(s.live && s.liveLead >= 8 && s.liveLead <= 15, '5: live lead within 8-15 s (' + s.liveLead + ')');
    ok(s.ready && v.pauses === 0, '5: live runs without a pause');
    E.backToLive();
    ok(E.state().liveLead === 0, '5: back to live drops the time-shift');
    E.stop();
  }
  // ================================================================ 6. no key text anywhere
  {
    const urlLeak = sent.some((x) => Object.values(FAKE).some((k) => x.url.indexOf(k) >= 0));
    ok(!urlLeak, '6: no key in any request address');
    const st = JSON.stringify(globalThis.TNAiKeys.status('gemini')) + JSON.stringify(globalThis.TNAiKeys.status('claude')) + JSON.stringify(parkStore);
    ok(!Object.values(FAKE).some((k) => st.indexOf(k) >= 0), '6: no key text in the key status or the park store');
  }
  console.log(fails ? 'AI E2E FAILED ' + fails + ' of ' + n : 'AI E2E OK ' + n + ' checks');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
