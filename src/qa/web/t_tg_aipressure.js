'use strict';
// node src/qa/web/t_tg_aipressure.js - 9.4.5: AI subtitles on a Telegram file WHILE the video plays (owner report
// 06/12: "Кухня" S01E07 on iPhone sat at "translated 0%" / "transcribing minutes 0-3" forever).
// Root cause: 9.4.4's AI reader waited while ANY read-ahead part was queued or 3 of 4 slots ran - during continuous
// playback that is always true, so the AI read never started and nothing reported it.
//   1. continuous playback pressure (read-ahead always queued): an AI read of a cold part completes within a bound;
//      a part the playback already read comes from the cache at once; an aborted AI read ends at once
//   2. the full pipeline with REAL tgplay.js + audiofetch.js + subengine.js, mocked Telegram and a mocked Gemini
//      (fake TNAI.asr): under the same pressure the panel goes 0% -> >0% and cues reach the track within the pre-roll
//   3. the watchdog: a sound read that brings nothing for 20 s is diagnosed (the tgplay AI state), logged in the
//      repair log, shown in the panel, retried; the second time the text path is taken and the reason stays visible
const fs = require('fs'), path = require('path'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } else console.log('ok', n, m); }
const later = (ms) => new Promise((r) => setTimeout(r, ms || 0));
const PART = 512 * 1024;

// ---- an MP4 (one AAC track, 12 samples of 5 s = 60 s) whose sound sits in parts 8..30 of a 40-part file
const be = (x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
const box = (t, ...kids) => { const body = [].concat(...kids); return [...be(body.length + 8), ...t.split('').map((c) => c.charCodeAt(0)), ...body]; };
const full = (t, ...kids) => box(t, [0, 0, 0, 0], ...kids);
const NS = 12, SZ = 400, offs = Array.from({length: NS}, (_, k) => (8 + 2 * k) * PART + 100);
const esds = full('esds', [0x03, 25, 0, 1, 0, 0x04, 17, 0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05, 2, 0x12, 0x10]);
const stbl = box('stbl', full('stsd', be(1), box('mp4a', new Array(28).fill(0), esds)), full('stts', be(1), be(NS), be(5000)),
  full('stsc', be(1), be(1), be(1), be(1)), full('stsz', be(0), be(NS), ...offs.map(() => be(SZ))), full('stco', be(NS), ...offs.map(be)));
const moov = new Uint8Array(box('moov', box('trak', box('mdia', full('mdhd', be(0), be(0), be(1000), be(NS * 5000), [0, 0, 0, 0]),
  full('hdlr', be(0), 'soun'.split('').map((c) => c.charCodeAt(0)), new Array(12).fill(0)), box('minf', stbl)))));
const NPARTS = 40, FILE = new Uint8Array(NPARTS * PART);
FILE.set([0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0], 0); FILE.set(moov, 16);
for (const o of offs) FILE.fill(0x21, o, o + SZ);

// ---- a mocked Telegram (GramJS iterDownload, 120 ms a part, any number in parallel)
function telegram() {
  const log = {parts: [], running: 0};
  const big = (v) => ({v, multiply: (x) => big(v * x), add: (x) => big(v + x), toString: () => String(v)});
  const doc = {className: 'Document', id: 'd1', accessHash: 'h', fileReference: 'r', dcId: 2, size: big(FILE.length), mimeType: 'video/mp4',
    attributes: [{className: 'DocumentAttributeFilename', fileName: 'Kukhnya S01E07.mp4'}]};
  const client = {
    getMessages: async (peer, q) => [{id: q.ids, peerId: peer, media: {document: doc}}],
    iterDownload: (q) => {
      const from = q.offset.v, part = Math.floor(from / q.requestSize);
      let done = false;
      const it = {
        [Symbol.asyncIterator]() { return it; },
        next() {
          if (done) return Promise.resolve({done: true});
          log.parts.push(part); log.running++;
          return new Promise((res) => setTimeout(() => { done = true; log.running--; res({done: false, value: FILE.slice(from, from + q.requestSize)}); }, 120));
        },
        return() { done = true; return Promise.resolve({done: true}); },
      };
      return it;
    },
  };
  return {TG: {client: async () => client, touch() {}, health: async () => true}, log, GramJS: {Api: {InputDocumentFileLocation: function (x) { Object.assign(this, x); }}}};
}
function loadTgplay(TG, GramJS) {
  let swListener = null;
  const providers = {};
  const TN = {i18n: {add: () => {}}, t: (k, ...a) => k + (a.length ? ':' + a.join(',') : ''), get: (k, d) => d, put: () => {},
    registerProvider: (name, impl) => { providers[name] = impl; }, tg: async () => TG};
  const bx = {TN, TG, GramJS, console, setTimeout, clearTimeout, URL, Blob, Uint8Array, Promise, Date, Math, Symbol, AbortController,
    navigator: {userAgent: 'Mozilla/5.0 Chrome/120', serviceWorker: {controller: {}, addEventListener: (type, fn) => { if (type === 'message') swListener = fn; }}},
    isSecureContext: true, location: {href: 'https://site.example/web/#/x'}, crypto: require('crypto').webcrypto,
    document: {createElement: () => ({canPlayType: () => 'probably'}), querySelectorAll: () => []}};
  bx.self = bx; bx.window = bx;
  vm.runInNewContext(fs.readFileSync(path.join(WEB, 'tgplay.js'), 'utf8'), bx, {filename: 'tgplay.js'});
  const ask = (msg) => new Promise((res) => swListener({data: msg, ports: [{postMessage: (m) => res(m)}]}));
  return {tp: providers.tgplay, ask, bx};
}
// continuous playback: the <video> asks the next 256 KB every 150 ms (from part 0 on), so read-ahead is always queued
function playback(ask, key) {
  let pos = 0, on = true, rid = 0, maxQueued = 0, samples = 0, busy = 0;
  const loop = async () => {
    while (on) {
      ask({tgplay: 'read', key, start: pos, end: pos + 262143, rid: 'p' + (rid++)}).then(() => {});
      pos = (pos + 262144) % (NPARTS * PART - 262144);
      await later(150);
    }
  };
  loop();
  return {stop() { on = false; }, sample(st) { samples++; maxQueued = Math.max(maxQueued, st.queued); if (st.queued > 0 || st.active >= 3) busy++; }, get stats() { return {maxQueued, samples, busy}; }};
}

(async () => {
  // ================================================================ 1. tgplay AI reader under playback pressure
  {
    const tg = telegram();
    const {tp, ask} = loadTgplay(tg.TG, tg.GramJS);
    const h = await tp.open({peer: '@chan', msg: 7}, {});
    const pb = playback(ask, h.key);
    await later(900);                                   // playback well under way, read-ahead queued
    const t0 = Date.now();
    const watch = setInterval(() => pb.sample(tp.aiStatus()), 50);
    const r = await tp.aiRead(h.url, 34 * PART, 35 * PART - 1);
    const ms = Date.now() - t0;
    clearInterval(watch);
    const st = pb.stats;
    ok(st.busy > 0 && st.busy === st.samples, 'pressure: read-ahead queued / slots busy at every sample while the AI waited (' + st.busy + '/' + st.samples + ', max queued ' + st.maxQueued + ')');
    ok(r.bytes.length === PART && r.bytes[0] === FILE[34 * PART], 'AI read of a cold part under pressure: right bytes');
    ok(ms < 4500, 'AI read under continuous playback completes within 4.5 s (' + ms + ' ms; 9.4.4 never started it)');
    const c0 = Date.now();
    const c = await tp.aiRead(h.url, 100, 1099);
    ok(c.bytes.length === 1000 && c.bytes[4] === FILE[104] && Date.now() - c0 < 300, 'a part playback already read comes from the cache at once (' + (Date.now() - c0) + ' ms)');
    const ctl = new AbortController();
    ctl.abort();
    const pa = tp.aiRead(h.url, 36 * PART, 36 * PART + 10, ctl.signal);
    let ab = null; const a0 = Date.now();
    try { await pa; } catch (e) { ab = e; }
    ok(ab && ab.name === 'AbortError' && Date.now() - a0 < 1500, 'an aborted AI read ends at once (AbortError, ' + (Date.now() - a0) + ' ms)');
    const r2 = await tp.aiRead(h.url, 37 * PART, 37 * PART + 99);
    ok(r2.bytes.length === 100, 'the AI chain goes on after an abort');
    ok(typeof tp.aiStatus().phase === 'string', 'aiStatus() tells the AI panel what the reader waits for');
    pb.stop(); tp.close(h.url);
    await later(300);
  }
  // ================================================================ 2. the full pipeline, 0% -> >0%
  {
    const tg = telegram();
    const {tp, ask, bx} = loadTgplay(tg.TG, tg.GramJS);
    globalThis.TNTgAiFetch = bx.TNTgAiFetch; globalThis.TNTgAiStatus = bx.TNTgAiStatus;
    globalThis.location = {protocol: 'https:', href: 'https://site.example/web/'};
    const AF = require(path.join(WEB, 'audiofetch.js'));
    const ENGINE = require(path.join(WEB, 'subengine.js'));
    const h = await tp.open({peer: '@chan', msg: 7}, {});
    const pb = playback(ask, h.key);
    await later(600);
    let asrCalls = 0; const starts = [];
    const A = {keys: () => ({any: true, gemini: true, claude: false}), route: () => [],
      asr: async (audio) => { asrCalls++; starts.push(audio.start); await later(200); const d = audio.dur || 20; const cues = []; for (let t = 1; t < d - 1; t += 4) cues.push({s: t, e: t + 2, text: 'Line ' + t, t: 'שורה ' + t, sg: '?', tg: '?', c: 0.9}); return {cues, lang: 'ru', model: 'gemini-mock', provider: 'gemini'}; },
      polishLines: async () => ({changed: {}}), translateRole: async (l) => ({lines: l.map((x) => 'ת ' + x), level: 1})};
    class Cue { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } }
    const tracks = [];
    const v = {currentTime: 0, paused: false, ended: false, duration: 60, textTracks: tracks,
      addTextTrack(kind, label, lang) { const t = {kind, label, language: lang, mode: 'disabled', cues: [], addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }}; tracks.push(t); return t; }};
    const E = ENGINE.create({ai: A, af: AF, cache: null, lib: null, every: () => () => {}, VTTCue: Cue});
    const prog = [];
    E.on('progress', (x) => prog.push(x));
    const t0 = Date.now();
    const s0 = await E.start({video: v, src: h.url, kind: 'file', relay: false, lang: {src: 'auto', dst: 'he'}, title: 'Кухня', hold: {maxMs: 15000}});
    ok(s0.phase !== 'error', 'the sound reader opened the Telegram file through tgplay\'s AI way (' + s0.phase + (s0.err ? ' ' + s0.err.code : '') + ')');
    let firstCueMs = -1, pct = 0;
    for (let i = 0; i < 80 && pct === 0; i++) {
      E._tick();
      await later(250);
      v.currentTime = Math.min(60, v.currentTime + 0.25);
      const st = E.state ? E.state() : null;
      pct = (st && st.pct) || 0;
      if (firstCueMs < 0 && tracks.some((t) => t.cues.length)) firstCueMs = Date.now() - t0;
    }
    ok(asrCalls > 0, 'the mocked Gemini got sound bytes (' + asrCalls + ' calls)');
    ok(pct > 0, 'the panel left 0% under continuous playback (' + pct + '%)');
    ok(firstCueMs >= 0 && firstCueMs <= 15000, 'the first cues reached the track within the 15 s pre-roll (' + firstCueMs + ' ms)');
    ok(prog.some((x) => x.code === 'done'), 'a "translated minutes" progress event was sent');
    // sync: the mocked Gemini puts a line at 1, 5, 9 ... s of each clip; on the track it must sit at clip start + that
    const cues = tracks.reduce((a, t) => a.concat(t.cues), []);
    ok(starts.length && starts.every((x) => Math.abs(x / 5 - Math.round(x / 5)) * 5 <= 0.2), 'the clip start is the true time of its first sound sample (' + starts.join(',') + ')');
    const off = cues.map((c) => { const err = (st) => { const rel = c.startTime - st; return Math.abs(rel - (1 + 4 * Math.round((rel - 1) / 4))); }; const ss = starts.filter((x) => x <= c.startTime - 0.99); return ss.length ? Math.min.apply(null, ss.map(err)) : err(0); });  // a line may come from any earlier clip (reads overlap)
    ok(cues.length > 0 && Math.max.apply(null, off) <= 0.2, 'cue times = clip offset + Gemini time, error <= 200 ms (max ' + (Math.max.apply(null, off) * 1000).toFixed(0) + ' ms)');
    ok(cues.every((c) => /^שורה \d+$/.test(c.text)), 'only subtitle text on the track (no status / error text)');
    E.stop(); pb.stop(); tp.close(h.url);
    await later(300);
  }
  // ================================================================ 3. the watchdog (fake clock, a reader that hangs)
  {
    const ENGINE = require(path.join(WEB, 'subengine.js'));
    let now = 1e6, reads = 0, textAsked = 0;
    globalThis.TNTgAiStatus = () => ({phase: 'flood', parts: 0, cached: 0, last: ''});
    const af = {governor: () => ({slots: () => 2, ahead: () => 60}), WHY: {}, explain: () => ({}),
      open: async () => ({how: 'mp4', duration: 3600, read: (a, b, signal) => new Promise((res, rej) => { reads++; signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), {name: 'AbortError'})), {once: true}); })})};
    const A = {keys: () => ({any: true, gemini: true}), route: () => [], asr: async () => ({cues: []})};
    const v = {currentTime: 0, paused: false, ended: false, duration: 3600, textTracks: [], addTextTrack() { return {mode: 'disabled', cues: [], addCue() {}, removeCue() {}}; }};
    const E = ENGINE.create({ai: A, af, cache: null, lib: null, every: () => () => {}, now: () => now, VTTCue: function () {}});
    const rec = [];
    E.on('recover', (x) => rec.push(x));
    await E.start({video: v, src: 'https://site.example/web/tgstream/abc', kind: 'file', lang: {src: 'auto', dst: 'he'}, hold: {maxMs: 15000},
      textFallback: async () => { textAsked++; return []; }});
    E._tick(); await later(5);
    const r0 = reads;
    ok(r0 > 0, 'units started reading');
    now += 21000; E._tick(); await later(5);
    const st = rec.find((x) => x.what === 'stall' && x.act === 'stuck_read');
    ok(!!st, 'no sound for 20 s -> logged in the repair log (' + (st && st.text) + ')');
    ok(st && /stuck_read|20/.test(st.text) && /d_flood|טלגרם|Telegram/.test(st.text), 'the log names the diagnosis (the Telegram AI reader waits a flood)');
    const s1 = E.state();
    ok(s1.msg && s1.msg === st.text, 'the reason is shown in the AI panel (msg), not a silent 0%');
    for (let i = 0; i < 3; i++) { E._tick(); await later(5); }
    ok(reads > r0, 'the stuck units were cancelled and planned again (' + r0 + ' -> ' + reads + ')');
    now += 21000; E._tick(); await later(20);
    const s2 = E.state();
    ok(s2.err && /^stuck_/.test(s2.err.code), 'a second stall with nothing produced keeps the reason on the chip (' + (s2.err && s2.err.code) + ')');
    ok(textAsked > 0, 'the second stuck read switched strategy: the text path was tried');
    E.stop();
    delete globalThis.TNTgAiStatus;
  }
  // ================================================================ 4. the countdown estimate and the re-hold
  {
    const ENGINE = require(path.join(WEB, 'subengine.js'));
    let now = 2e6, unitDelay = 8000;
    const pend = [];
    const af = {governor: () => ({slots: () => 2, ahead: () => 60}), WHY: {}, explain: () => ({}),
      open: async () => ({how: 'mp4', duration: 3600, read: async (a, b) => ({mime: 'audio/aac', bytes: new Uint8Array(10), start: a, dur: b - a})})};
    const A = {keys: () => ({any: true, gemini: true, claude: false}), route: () => [], polishLines: async () => ({changed: {}}),
      asr: (audio) => new Promise((res) => pend.push({at: now + unitDelay, res: () => res({cues: [{s: 1, e: 3, text: 'x', t: 'שורה'}], lang: 'en', model: 'm', provider: 'gemini'})}))};
    const v = {currentTime: 0, paused: true, ended: false, duration: 3600, textTracks: [], addTextTrack() { return {mode: 'disabled', cues: [], addCue() {}, removeCue() {}}; }};
    const E = ENGINE.create({ai: A, af, cache: null, lib: null, every: () => () => {}, now: () => now, VTTCue: function () {}});
    const rec = [];
    E.on('recover', (x) => rec.push(x));
    await E.start({video: v, src: 'https://x/y.mp4', kind: 'file', lang: {src: 'auto', dst: 'he'}, hold: {maxMs: 60000}});
    const step = async (ms) => { now += ms; for (const q of pend.filter((x) => x.at <= now)) { pend.splice(pend.indexOf(q), 1); q.res(); } await later(5); E._tick(); await later(5); };
    E._tick(); await later(5);
    const e0 = E.state().eta;
    ok(e0 > 0 && e0 <= 30, 'before any unit: the estimate is the learned unit time, not the cap (' + e0 + ' s)');
    await step(2000);
    ok(E.state().eta < e0, 'the countdown goes down (' + E.state().eta + ' s)');
    for (let i = 0; i < 12 && !E.state().ready; i++) await step(2000);
    const s1 = E.state();
    ok(s1.ready && s1.readyWhy === 'lead', 'the hold ended on enough lead, not on the cap (' + s1.readyWhy + ', lead ' + s1.lead + ')');
    // 9.4.8: playing; production stops (Gemini hangs) -> the lead runs out -> NO re-hold: it plays on, "catching up"
    v.paused = false; unitDelay = 1e9;
    let held = 0;
    for (let i = 0; i < 600; i++) { v.currentTime += 2; await step(1000); if (!E.state().ready) held++; }
    const s2 = E.state();
    ok(held === 0 && s2.ready && !s2.dry, 'a dry buffer while playing -> no re-hold (never not-ready, at ' + Math.round(v.currentTime) + ' s)');
    ok(s2.catchup && rec.some((x) => x.what === 'lead' && x.act === 'catchup'), 'the catch-up chip state is on and logged');
    ok(!rec.some((x) => x.what === 'lead' && x.act === 'hold'), 'no hold in the repair log');
    E.stop();
  }
  // ================================================================ 5. network drop and iOS background -> resume
  {
    const ENGINE = require(path.join(WEB, 'subengine.js'));
    const ev = {}, dev = {};
    globalThis.addEventListener = (t, f) => { ev[t] = f; }; globalThis.removeEventListener = () => {};
    globalThis.document = {visibilityState: 'visible', addEventListener: (t, f) => { dev[t] = f; }, removeEventListener: () => {}};
    let now = 3e6, reads = 0, hang = true;
    const af = {governor: () => ({slots: () => 2, ahead: () => 60}), WHY: {}, explain: () => ({}),
      open: async () => ({how: 'mp4', duration: 3600, read: (a, b, signal) => { reads++; return hang ? new Promise((res, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), {name: 'AbortError'})), {once: true})) : Promise.resolve({mime: 'audio/aac', bytes: new Uint8Array(4), start: a, dur: b - a}); }})};
    const A = {keys: () => ({any: true, gemini: true, claude: false}), route: () => [], polishLines: async () => ({changed: {}}),
      asr: async (au) => ({cues: [{s: 1, e: 2, text: 'x', t: 'שורה'}], lang: 'en', model: 'm', provider: 'gemini'})};
    const v = {currentTime: 0, paused: false, ended: false, duration: 3600, textTracks: [], addTextTrack() { return {mode: 'disabled', cues: [], addCue() {}, removeCue() {}}; }};
    const E = ENGINE.create({ai: A, af, cache: null, lib: null, every: () => () => {}, now: () => now, VTTCue: function () {}});
    const rec = []; E.on('recover', (x) => rec.push(x));
    await E.start({video: v, src: 'https://x/y.mp4', kind: 'file', lang: {src: 'auto', dst: 'he'}, hold: {maxMs: 60000}});
    E._tick(); await later(5);
    const r0 = reads;
    ev.offline(); ev.online(); await later(5); E._tick(); await later(5);
    ok(rec.some((x) => x.act === 'net') && reads > r0, 'network back: running units restarted and logged (' + r0 + ' -> ' + reads + ')');
    const r1 = reads;
    document.visibilityState = 'hidden'; dev.visibilitychange(); now += 10000;
    hang = false; document.visibilityState = 'visible'; dev.visibilitychange(); await later(20); E._tick(); await later(20);
    ok(rec.some((x) => x.act === 'visible') && reads > r1, 'iOS back in front: units restarted from the last chunk and logged');
    for (let i = 0; i < 5; i++) { E._tick(); await later(10); }
    ok(E.state().pct > 0, 'progress goes on after the drop and the background (' + E.state().pct + '%)');
    E.stop(); delete globalThis.document; delete globalThis.addEventListener; delete globalThis.removeEventListener;
  }
  // ---- the player wires the re-hold to the same countdown card
  {
    const pl = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
    ok(/function dryHold\(\)/.test(pl) && /if \(x\.dry && !x\.ready\) dryHold\(\);/.test(pl), 'player: a seek hold pauses with the countdown card');
    ok(/x\.catchup && !s\.aiCatch\) flash\(t\('pl_ai_catchup'\)\)/.test(pl), 'player: catching up = a small chip, no pause');
    ok(/pg\.ready = !!\(x\.ready && x\.phase !== 'preroll'\)/.test(pl), 'player: ready goes false again on a re-hold (no instant release)');
  }
  console.log(fails ? 'FAILED ' + fails + '/' + n : 'OK ' + n + ' checks');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(1); });
