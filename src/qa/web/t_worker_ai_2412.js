'use strict';
// node src/qa/web/t_worker_ai_2412.js - 11.15 (owner 24/12: "Cloudflare Worker"): AI subtitles through the helper Worker
// (worker/ai.js) instead of the PC. The client side only, on a mocked Worker (no network, no keys, no browser):
//   1. the Worker client (subengine.js makeWorker): off without a code (no request at all), /status cached, the audio
//      as base64 text with the prompt header, Whisper cues, the day cap / a refused code, cutting a big ADTS / WAV chunk,
//      /tr in batches, the shared title file and line push
//   2. the engine's routes and order: Worker ear -> Gemini -> (the PC: player.js), keys' translation -> Worker /tr ->
//      free; nothing but the Worker; the cap with no Gemini key; a Worker failure with a Gemini key
//   3. text first (the owner's strict order): a text subtitle before any sound; checked against the sound; a wrong one
//      is dropped for the sound; ctx.textFirst = false keeps the sound first
//   4. the shared library: tlib on by itself with the Worker library; a shared title file is used only after the check;
//      the run's lines and the title file go back at stop; the head start (warm) with the Worker alone
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
globalThis.__tnNoIdb = true;
const cache = require(path.join(WEB, 'aicache.js'));
const ENGINE = require(path.join(WEB, 'subengine.js'));
const TNTLib = require(path.join(WEB, 'tlib.js'));
require(path.join(WEB, 'aictx.js'));                 // the episode context (the series sheet goes into it)
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok', n, m); };
const flush = async (k) => { for (let i = 0; i < (k || 20); i++) await new Promise((r) => setImmediate(r)); };
const later = (ms) => new Promise((r) => setTimeout(r, ms));
const TOK = 'library-code-0123456789';
const BASE = 'https://w.test';

// ------------------------------------------------------------------------- a mocked Worker (the routes of worker/ai.js)
function mkWorld(o) {
  o = o || {};
  const log = [];
  const textAt = o.textAt || ((t) => 'Line at ' + Math.round(t));
  const fetch = async (u, init) => {
    init = init || {};
    const url = new URL(u), p = url.pathname, h = init.headers || {};
    const rec = {p, m: init.method || 'GET', q: Object.fromEntries(url.searchParams), h, body: init.body};
    log.push(rec);
    const J = (obj, status, hd) => ({ok: (status || 200) < 300, status: status || 200, headers: {get: (k) => (hd || {})[k.toLowerCase()] || null}, json: async () => obj});
    if (h['x-tlib-token'] !== TOK) return J({error: 'token'}, 401);
    if (p === '/status') return o.status ? o.status() : J({ok: true, asr: true, tr: true, lib: !!o.lib, cap: 9000, used: 0, left: 9000, reset: 3600, maxBytes: o.maxBytes || 12582912, maxSec: 200});
    if (p === '/asr') {
      if (o.asr) { const x = o.asr(rec); if (x) return x; }
      // the chunk's start time travels inside the mocked audio bytes ("T<start>")
      const raw = Buffer.from(String(init.body), 'base64').toString('latin1'), m = /^T([\d.]+)/.exec(raw), a = m ? Number(m[1]) : 0;
      const dur = Number(url.searchParams.get('dur')) || 20, cues = [];
      for (let t = 1; t < dur - 1; t += 3) cues.push({s: t, e: t + 2, text: textAt(a + t), c: 0.9});
      return J({cues, lang: 'en', dur, model: '@cf/openai/whisper-large-v3-turbo', neurons: 1, used: 1, cap: 9000});
    }
    if (p === '/tr') {
      if (o.tr) { const x = o.tr(rec); if (x) return x; }
      const b = JSON.parse(init.body);
      return J({lines: b.lines.map((l) => 'עב ' + l), model: '@cf/google/gemma-4-26b-a4b-it', neurons: 1});
    }
    if (p === '/tlib/title') {
      if (rec.m === 'PUT') return J({ok: true});
      return o.title ? J(o.title) : J({error: 'none'}, 404);
    }
    if (p === '/tlib/push') return J({n: JSON.parse(init.body).entries.length});
    if (p === '/tlib/q') return J({entries: []});
    if (p === '/tlib/sheet') return J(rec.m === 'POST' ? {ok: true} : {sheet: {names: {Walter: {he: {'וולטר': 3}, g: {m: 3}}}, terms: {}}});
    return J({error: 'route'}, 404);
  };
  const W = ENGINE._makeWorker({fetch, base: () => BASE, token: () => (o.noToken ? '' : TOK)});
  return {W, log, fetch, calls: (p, m) => log.filter((x) => x.p === p && (!m || x.m === m))};
}
// the engine's mocks (as t_subengine.js): a video, an AI layer with the TNAI surface, a sound reader
class Cue { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } }
function mkVideo() {
  const tracks = [];
  return {currentTime: 0, paused: true, ended: false, duration: 600, textTracks: tracks, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; },
    addTextTrack(kind, label, lang) { const t = {kind, label, language: lang, mode: 'disabled', cues: [], addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }}; tracks.push(t); return t; }};
}
function mkAI(o) {
  o = o || {};
  const calls = {asr: 0, tr: [], free: 0};
  return {
    calls,
    keys: () => o.keys || {any: false},
    loadPrompts: async () => ({}),
    setPreference() {},
    explain: (e) => 'AI: ' + (e && e.code),
    route: (role) => (o.keys && (o.keys.claude || o.keys.gemini) ? [{provider: 'claude', model: 'claude-haiku-5-5'}] : []),
    async asr(audio, a) {
      calls.asr++;
      if (!(o.keys && o.keys.gemini)) throw Object.assign(new Error('noear'), {code: 'noear'});
      const cues = [];
      for (let t = 1; t < audio.dur - 2; t += 5) cues.push({s: t, e: t + 2, text: 'Gemini ' + Math.round(audio.start + t), sg: '?', tg: '?', c: 0.9, t: a.combined ? 'ג ' + Math.round(audio.start + t) : null});
      return {cues, lang: 'en', provider: 'gemini', model: 'gemini-flash-lite-latest'};
    },
    async translateRole(lines, lang, role, a) {
      calls.tr.push({role, n: lines.length});
      if (o.free) return {lines: lines.map((l) => 'FREE ' + l), level: 0, provider: 'gtx', model: ''};
      return {lines: lines.map((l) => 'קל ' + l), level: role === 'draft' ? 1 : 2, provider: 'claude', model: 'claude-haiku-5-5'};
    },
    async freeTranslate(lines) { calls.free++; return {lines: lines.map((l) => 'FREE ' + l), provider: 'gtx', level: 0}; },
    async polishLines() { return {changed: {}, provider: 'claude', model: 'x'}; },
  };
}
function mkAF() {
  return {
    async open() { return this.reader; },
    reader: {how: 'mp4', live: false, duration: 600, edge: () => 600,
      async read(a, b) { return {mime: 'audio/aac', bytes: new Uint8Array(Buffer.from('T' + a + ' ' + 'x'.repeat(200), 'latin1')), start: a, dur: b - a}; }},
    governor: () => ({slots: () => 3, ahead: () => 60}),
  };
}
function mkEngine(ai, af, wk, extra) {
  let t = 1000000;
  const clock = {now: () => t, adv: (ms) => { t += ms; }};
  const E = ENGINE.create(Object.assign({ai, af, cache, wk, now: clock.now, every: () => () => {}, VTTCue: Cue}, extra || {}));
  return {E, clock};
}
async function run(E, clock, k) { for (let i = 0; i < (k || 60); i++) { clock.adv(250); E._tick(); await flush(); } }
const cuesOf = (v) => (v.textTracks[0] ? v.textTracks[0].cues : []).map((c) => c.text.replace(/\u200f/g, ''));
const ctx0 = (v, extra) => Object.assign({video: v, src: 'https://files.example/film.mkv', kind: 'file', lang: {src: 'auto', dst: 'he'}, title: 'Film', hold: {maxMs: 15000}}, extra || {});

(async () => {
  // ------------------------------------------------------------------------------------------------ 1. the client
  {
    const off = mkWorld({noToken: true});
    ok(!off.W.configured() && (await off.W.status()).err === 'none' && (await off.W.ready()) === null && off.log.length === 0, 'client: no code typed -> off, and not a single request');
    ok(ENGINE.worker && typeof ENGINE.worker.mountUi === 'function' && !ENGINE.worker.configured(), 'client: TNSubEngine.worker exists, off in a page without a code');
    const w = mkWorld();
    const s1 = await w.W.status(), s2 = await w.W.status();
    ok(s1.ok && s1.asr && s2 === s1 && w.calls('/status').length === 1 && w.calls('/status')[0].h['x-tlib-token'] === TOK, 'client: /status with the code in a header, answer kept (one request)');
    const audio = {mime: 'audio/aac', bytes: new Uint8Array(Buffer.from('T100 hello', 'latin1')), start: 100, dur: 20};
    const res = await w.W.asr(audio, {lang: 'en', fast: true, title: 'Breaking Bad', prev: ['Say my name.', 'Heisenberg.']});
    const q = w.calls('/asr')[0];
    ok(q.body === Buffer.from(audio.bytes).toString('base64') && q.h['content-type'] === 'text/plain' && q.q.dur === '20' && q.q.lang === 'en' && q.q.fast === '1' && q.q.mime === 'audio/aac',
      'client: /asr gets the chunk as base64 text, its length, language, the fast flag');
    ok(decodeURIComponent(q.h['x-tn-prompt']) === 'Breaking Bad. Say my name. Heisenberg.' && !/[^\x20-\x7e]/.test(q.h['x-tn-prompt']), 'client: the prompt (title + last lines) travels URI-encoded in a header');
    ok(res.worker && res.provider === 'worker' && res.cues.length > 3 && res.cues[0].s === 1 && res.cues[0].text === 'Line at 101' && res.cues[0].sg === '?' && res.cues[0].t === null, 'client: Whisper cues in the engine\'s shape (times in the chunk, genders unknown, no translation)');
    const capW = mkWorld({asr: () => ({ok: false, status: 429, headers: {get: (k) => (k === 'retry-after' ? '5000' : null)}, json: async () => ({error: 'cap', reset: 5000})})});
    let e1 = null;
    try { await capW.W.asr(audio, {}); } catch (e) { e1 = e; }
    ok(e1 && e1.code === 'wkcap' && e1.wait === 5000000, 'client: the day cap -> code wkcap with the wait until the UTC day ends');
    const badW = mkWorld({asr: () => ({ok: false, status: 401, headers: {get: () => null}, json: async () => ({error: 'token'})})});
    let e2 = null;
    try { await badW.W.asr(audio, {}); } catch (e) { e2 = e; }
    ok(e2 && e2.code === 'wktoken' && badW.W.readySync() === null, 'client: a refused code -> wktoken, and the Worker counts as off');
    // a chunk bigger than one call: ADTS frames / WAV samples, never cut inside a frame
    const AF = require(path.join(WEB, 'audiofetch.js'));
    const frames = [];
    for (let i = 0; i < 400; i++) { const f = new Uint8Array(300); f.set(AF.adtsHeader(293, 2, 3, 2)); frames.push(f); }   // 48 kHz: 1024 / 48000 s a frame
    const big = {mime: 'audio/aac', bytes: AF.concat(frames), start: 0, dur: 400 * 1024 / 48000};
    const parts = ENGINE._splitAudio(big, 30000);
    ok(parts.length === 4 && parts.every((p) => p.bytes.length <= 30000 && p.bytes.length % 300 === 0) && Math.abs(parts[1].off - 100 * 1024 / 48000) < 1e-9, 'split: ADTS AAC at frame boundaries, each part with its time offset');
    const pcm = new Int16Array(16000 * 10), wav = AF.wav(pcm);
    const wp = ENGINE._splitAudio({mime: 'audio/wav', bytes: wav, dur: 10}, 64044);
    ok(wp.length === 5 && Math.abs(wp[1].off - 2) < 1e-9 && wp.every((p) => p.bytes[0] === 0x52 && new DataView(p.bytes.buffer).getUint32(40, true) === p.bytes.length - 44), 'split: a 16 kHz WAV in 2 s parts, each a valid WAV');
    ok(ENGINE._splitAudio({mime: 'audio/mp4', bytes: new Uint8Array(50000)}, 30000) === null, 'split: MP4 / Ogg cannot be cut without decoding -> null (Gemini takes it)');
    const small = mkWorld({maxBytes: 40000});
    await small.W.status();
    await small.W.asr(Object.assign({}, big, {bytes: AF.concat(frames.map((f, i) => { const g = f.slice(); g[7] = i & 255; return g; }))}), {});
    const want = ENGINE._splitAudio(big, Math.floor((40000 - 64) * 3 / 4));
    ok(want.length === 5 && small.calls('/asr').length === 5 && small.calls('/asr')[1].q.dur === String(Math.round(want[1].dur * 10) / 10), 'client: a chunk over the Worker\'s limit (its /status maxBytes) goes in parts');
    const many = Array.from({length: 130}, (x, i) => 'Line ' + i);
    const trr = await w.W.tr(many, 'he', {src: 'en', tags: many.map(() => 'A:m>B:f'), context: 'Title: Film', series: 'tv:1'});
    const tb = w.calls('/tr').map((x) => JSON.parse(x.body));
    ok(tb.length === 3 && tb[0].lines.length === 60 && tb[2].lines.length === 10 && tb[1].tags[0] === 'A:m>B:f' && tb[0].series === 'tv:1' && trr.lines[129] === 'עב Line 129' && trr.model === 'gemma-4-26b-a4b-it',
      'client: /tr in batches of 60 with tags, context and the series id');
  }
  // ------------------------------------------------------------------------------------------------ 2. routes and order
  {
    // nothing but the Worker: it hears and translates; no Gemini call, no "needs a key"
    cache.clear();
    const w = mkWorld(), ai = mkAI(), v = mkVideo();
    const {E, clock} = mkEngine(ai, mkAF(), w.W);
    const st = await E.start(ctx0(v, {titleId: 'movie:1'}));
    await run(E, clock);
    ok(!(st.err && st.err.code === 'nokey') && w.calls('/asr').length > 0 && ai.calls.asr === 0, 'route: no AI key, Worker set up -> the Worker hears (no "needs a key")');
    ok(w.calls('/tr').length > 0 && ai.calls.tr.length === 0 && cuesOf(v).some((t) => /^עב Line at \d+/.test(t)), 'route: and the Worker translates (Whisper lines -> Gemma)');
    ok(E.state().provider === 'worker', 'route: the state names the Worker');
    E.stop();
  }
  {
    // a Claude key: the Worker hears, Claude translates (better Hebrew; the Worker /tr is not used)
    cache.clear();
    const w = mkWorld(), ai = mkAI({keys: {any: true, claude: 'k'}}), v = mkVideo();
    const {E, clock} = mkEngine(ai, mkAF(), w.W);
    await E.start(ctx0(v, {titleId: 'movie:2'}));
    await run(E, clock);
    ok(w.calls('/asr').length > 0 && ai.calls.tr.length > 0 && w.calls('/tr').length === 0 && cuesOf(v).some((t) => /^קל Line at/.test(t)), 'route: Claude key -> Worker ear + Claude translation, Worker /tr unused');
    E.stop();
  }
  {
    // the keys gave only the free machine translation (quota): the Worker translates before the free fallback stays
    cache.clear();
    const w = mkWorld(), ai = mkAI({keys: {any: true, claude: 'k'}, free: true}), v = mkVideo();
    const {E, clock} = mkEngine(ai, mkAF(), w.W);
    await E.start(ctx0(v, {titleId: 'movie:3'}));
    await run(E, clock);
    ok(w.calls('/tr').length > 0 && cuesOf(v).some((t) => /^עב /.test(t)) && !cuesOf(v).some((t) => /^FREE /.test(t)), 'route: keys -> free (level 0) -> the Worker replaces it');
    E.stop();
  }
  {
    // the Worker fails (502) and there is a Gemini key: Gemini hears
    cache.clear();
    const w = mkWorld({asr: () => ({ok: false, status: 502, headers: {get: () => null}, json: async () => ({error: 'ai'})})}), ai = mkAI({keys: {any: true, gemini: 'g', claude: 'c'}}), v = mkVideo();
    const {E, clock} = mkEngine(ai, mkAF(), w.W);
    await E.start(ctx0(v, {titleId: 'movie:4'}));
    await run(E, clock);
    ok(w.calls('/asr').length > 0 && ai.calls.asr > 0 && cuesOf(v).some((t) => /Gemini \d+/.test(t)), 'route: Worker ear fails -> Gemini hears');
    E.stop();
  }
  {
    // the day cap and no Gemini key: a clear reason, no Gemini call, no loop of requests
    cache.clear();
    const w = mkWorld({asr: () => ({ok: false, status: 429, headers: {get: (k) => (k === 'retry-after' ? '7200' : null)}, json: async () => ({error: 'cap'})})}), ai = mkAI(), v = mkVideo();
    const {E, clock} = mkEngine(ai, mkAF(), w.W);
    await E.start(ctx0(v, {titleId: 'movie:5'}));
    await run(E, clock, 80);
    const n1 = w.calls('/asr').length;
    await run(E, clock, 40);
    ok(ai.calls.asr === 0 && /UTC/.test(E.state().msg || (E.state().err && E.state().err.text) || ''), 'route: the cap with no Gemini key -> the reason (renews 00:00 UTC), Gemini never asked');
    ok(w.calls('/asr').length === n1 && n1 <= 4, 'route: no request loop while the cap lasts (' + n1 + ' calls)');
    E.stop();
  }
  {
    // no Worker at all (deps.wk = false): the engine as before (Gemini hears)
    cache.clear();
    const ai = mkAI({keys: {any: true, gemini: 'g', claude: 'c'}}), v = mkVideo();
    const {E, clock} = mkEngine(ai, mkAF(), false);
    await E.start(ctx0(v, {titleId: 'movie:6'}));
    await run(E, clock);
    ok(ai.calls.asr > 0 && cuesOf(v).length > 0, 'route: without the Worker -> Gemini as before');
    E.stop();
  }
  // ------------------------------------------------------------------------------------------------ 3. text first
  const TEXT = Array.from({length: 150}, (x, i) => ({start: 1 + i * 4, end: 3 + i * 4, text: 'Sentence number ' + i + ' about the plan'}));
  {
    cache.clear();
    const w = mkWorld({textAt: (t) => { const c = TEXT.find((x) => Math.abs(x.start - t) < 1.6); return c ? c.text : 'Sentence about nothing'; }});
    const ai = mkAI({keys: {any: true, claude: 'c'}}), v = mkVideo();
    let asked = 0;
    const {E, clock} = mkEngine(ai, mkAF(), w.W);
    await E.start(ctx0(v, {titleId: 'movie:7', textFallback: async () => { asked++; return TEXT; }}));
    await run(E, clock, 40);
    const s = E.state();
    ok(asked === 1 && s.kindText === true && cuesOf(v).some((t) => /^קל Sentence number/.test(t)), 'text first: an English subtitle is translated before any sound');
    ok(w.calls('/asr').length === 1 && Number(w.calls('/asr')[0].q.dur) >= 40, 'text first: ONE 45 s window of the sound checks it (Worker)');
    ok(s.kindText === true && !/match/.test(s.msg || ''), 'text first: it fits the sound -> it stays the source');
    E.stop();
  }
  {
    cache.clear();
    const w = mkWorld({textAt: (t) => 'zebra quantum ' + Math.round(t) + ' violin'});
    const ai = mkAI({keys: {any: true, claude: 'c'}}), v = mkVideo();
    const {E, clock} = mkEngine(ai, mkAF(), w.W);
    await E.start(ctx0(v, {titleId: 'movie:8', textFallback: async () => TEXT}));
    await run(E, clock, 80);
    const s = E.state();
    ok(s.kindText === false && cuesOf(v).some((t) => /^קל zebra quantum/.test(t)) && !cuesOf(v).some((t) => /Sentence number/.test(t)), 'text first: a subtitle that does not fit the sound is dropped; the sound is the source');
    E.stop();
  }
  {
    cache.clear();
    const w = mkWorld(), ai = mkAI({keys: {any: true, claude: 'c'}}), v = mkVideo();
    let asked = 0;
    const {E, clock} = mkEngine(ai, mkAF(), w.W);
    await E.start(ctx0(v, {titleId: 'movie:9', textFirst: false, textFallback: async () => { asked++; return TEXT; }}));
    await run(E, clock, 30);
    ok(asked === 0 && E.state().kindText === false && w.calls('/asr').length > 0, 'text first: ctx.textFirst = false keeps the sound first');
    E.stop();
  }
  {
    // an add-on subtitle (preferText) comes with the stream: used without a check
    cache.clear();
    const w = mkWorld(), ai = mkAI({keys: {any: true, claude: 'c'}}), v = mkVideo();
    const {E, clock} = mkEngine(ai, mkAF(), w.W);
    await E.start(ctx0(v, {titleId: 'movie:10', preferText: true, textFallback: async () => TEXT}));
    await run(E, clock, 30);
    ok(E.state().kindText === true && w.calls('/asr').length === 0, 'text first: an add-on subtitle of the stream is not checked (no sound read)');
    E.stop();
  }
  // ------------------------------------------------------------------------------------------------ 4. the shared library
  {
    const T1 = TNTLib.create({idb: false, cfg: () => '', wk: () => ({base: BASE, token: TOK})});
    const T0 = TNTLib.create({idb: false, cfg: () => '', wk: () => null});
    const Tx = TNTLib.create({idb: false, cfg: (k) => (k === 'tlib_on' ? '0' : ''), wk: () => ({base: BASE, token: TOK})});
    ok(T1.enabled() && !T0.enabled() && !Tx.enabled(), 'tlib: on by itself with the Worker library; off without it; tlib_on = 0 still turns it off');
  }
  {
    // a shared title file from another device: checked against this video, then used (no hearing of that stretch)
    cache.clear();
    const file = {lv: 2, dur: 600, ranges: [[0, 120]], cues: Array.from({length: 30}, (x, i) => ({s: 1 + i * 4, e: 3 + i * 4, t: 'משותף ' + i, src: 'Shared sentence number ' + i + ' here'}))};
    const w = mkWorld({lib: true, title: file, textAt: (t) => { const c = file.cues.find((x) => Math.abs(x.s - t) < 1.6); return c ? c.src : 'unrelated words only'; }});
    const ai = mkAI({keys: {any: true, claude: 'c'}}), v = mkVideo();
    const TL = TNTLib.create({idb: false, cfg: () => '', wk: () => ({base: BASE, token: TOK}), fetch: w.fetch});
    const {E, clock} = mkEngine(ai, mkAF(), w.W, {tl: TL});
    await E.start(ctx0(v, {titleId: 'tv:1396:1:2'}));
    await run(E, clock, 60);
    ok(w.calls('/tlib/title', 'GET').length === 1 && /^[0-9a-z]+$/.test(w.calls('/tlib/title')[0].q.ti) && w.calls('/tlib/title')[0].q.ti !== 'tv:1396:1:2', 'shared: the title file is asked by a hashed id');
    ok(cuesOf(v).some((t) => /^משותף \d+/.test(t)), 'shared: after the check against this video its lines are shown');
    ok(w.calls('/tlib/sheet', 'GET').length === 1 && w.calls('/tlib/sheet')[0].q.s === 'tv:1396', 'shared: the series sheet of all devices is read at the start');
    ok(w.calls('/tlib/q').length > 0, 'shared: the library is asked for the lines of each unit (into the memory)');
    E.stop();
    await flush();
    const put = w.calls('/tlib/title', 'PUT')[0], push = w.calls('/tlib/push');
    ok(put && JSON.parse(put.body).cues.length >= 20 && JSON.parse(put.body).ranges.length >= 1 && push.length >= 1 && JSON.parse(push[0].body).entries[0].v[0].src === 'ai',
      'shared: at stop the title file (with its ranges) and the run\'s lines go to the library');
  }
  {
    // a shared file that does NOT fit this video is not used
    cache.clear();
    const file = {lv: 2, cues: Array.from({length: 30}, (x, i) => ({s: 1 + i * 4, e: 3 + i * 4, t: 'זר ' + i, src: 'Foreign sentence number ' + i + ' here'}))};
    const w = mkWorld({lib: true, title: file, textAt: (t) => 'zebra quantum ' + Math.round(t) + ' violin'});
    const ai = mkAI({keys: {any: true, claude: 'c'}}), v = mkVideo();
    const TL = TNTLib.create({idb: false, cfg: () => '', wk: () => ({base: BASE, token: TOK}), fetch: w.fetch});
    const {E, clock} = mkEngine(ai, mkAF(), w.W, {tl: TL});
    await E.start(ctx0(v, {titleId: 'tv:5:1:1'}));
    await run(E, clock, 60);
    ok(!cuesOf(v).some((t) => /^זר /.test(t)) && cuesOf(v).some((t) => /zebra/.test(t)), 'shared: a file of another cut is not shown; this video is heard instead');
    E.stop();
  }
  {
    // the head start at the link pick with the Worker alone (no Gemini key)
    cache.clear();
    const w = mkWorld(), ai = mkAI(), v = mkVideo();
    await w.W.status();
    const {E, clock} = mkEngine(ai, mkAF(), w.W);
    const c = ctx0(v, {titleId: 'movie:11'});
    const wk = E.warm(c);
    await flush(40);
    ok(wk && w.calls('/asr').length === 1, 'warm: the first chunk is heard by the Worker at the link pick');
    await E.start(c);
    await run(E, clock, 20);
    ok(ai.calls.asr === 0 && cuesOf(v).some((t) => /^עב Line at/.test(t)), 'warm: the start takes it over (translated by the Worker)');
    E.stop();
  }
  // the Kodi / docs contract: the setup file names every step and the routes
  {
    const fs = require('fs');
    const doc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'WORKER_AI_SETUP.md'), 'utf8');
    ok(['wrangler@3 login', 'd1 create tlib', 'secret put TLIB_TOKEN', 'secret put GD_TV_ID', 'secret put GD_TV_SECRET', 'secret put GH_DL_TOKEN', 'secret put DL_PIN', 'wrangler@3 deploy', '/asr', '/tr', 'Kodi']
      .every((x) => doc.includes(x)) && /[\u05d0-\u05ea]/.test(doc), 'docs: WORKER_AI_SETUP.md (Hebrew + English) has every command and the Kodi notes');
    const toml = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'worker', 'wrangler.toml'), 'utf8');
    ok(/\[ai\]\s*\nbinding = "AI"/.test(toml) && /binding = "TLIB_DB"/.test(toml) && /binding = "DROP"/.test(toml) && /name = "XFER"/.test(toml) && !/^database_id = "[0-9a-f-]{20,}"/m.test(toml),
      'wrangler.toml: [ai] binding, the D1 placeholder (no id in the repo), the old bindings kept');
  }
  console.log('t_worker_ai_2412 OK (' + n + ' checks)');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
