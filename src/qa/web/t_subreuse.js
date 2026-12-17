'use strict';
// node src/qa/web/t_subreuse.js - 11.6.0 (owner 17/12) subtitle reuse, MOCKS only (no network, no keys, no browser):
//   1. aicache: the title entry keeps its meta (link fingerprint + length); match() by words and by start times; fp()
//   2. engine: lines cached from ANOTHER link of the same episode are checked against this video (one short hearing),
//      shifted by the measured offset and continued from the first second not done ("continuing from mm:ss")
//   3. engine: cached lines that do not fit this video (other words / another length) are dropped and the work starts fresh
//   4. engine: the same link is trusted at once (no check, as before)
//   5. engine: a run with no finished unit for 90 s is reset by itself from what it has, twice, then the error with the choice
//   6. engine: a subtitle found in another language becomes the source (useText), its clock shifted to the sound
//   7. srt.js audit / fixLocal: a broken / untranslated / partial Hebrew file is rejected; weak lines are named
//   8. subs.js S.improve: reversed lines fixed, untranslated lines translated in batches; autoSync.near after a seek
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
globalThis.__tnNoIdb = true;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const flush = async (k) => { for (let i = 0; i < (k || 20); i++) await new Promise((r) => setImmediate(r)); };
const store = {};
globalThis.localStorage = {getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }};
globalThis.VTTCue = class { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } };
globalThis.document = {head: {appendChild() {}}, getElementById: () => null, createElement: () => ({id: '', textContent: ''})};
globalThis.TNSrt = require(path.join(WEB, 'srt.js'));
const T = globalThis.TNSrt;
const cache = require(path.join(WEB, 'aicache.js'));
const ENGINE = require(path.join(WEB, 'subengine.js'));
const S = require(path.join(WEB, 'subs.js'));

class Cue { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } }
function mkVideo(dur) {
  const tracks = [];
  return {currentTime: 0, paused: true, ended: false, duration: dur || 3600, textTracks: tracks, play() {}, pause() {},
    addTextTrack(kind, label, lang) { const t = {kind, label, language: lang, mode: 'disabled', cues: [], activeCues: null, addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }}; tracks.push(t); return t; }};
}
// the spoken words of the film: a line every 5 s, its words depend on its time in the film's own clock
const VOC = 'money cars rain love guns river night police doctor brother window kitchen train winter garden letter phone captain judge market ticket bridge coffee island horse paper mother school doctor engine forest silver'.split(' ');
const hsh = (a, b) => { let h = (a * 2654435761 + b * 40503 + 12345) >>> 0; h ^= h >>> 13; h = Math.imul(h, 1274126177) >>> 0; return (h ^ (h >>> 16)) >>> 0; };
const said = (t) => { const k = Math.round(t); const w = []; for (let i = 0; i < 6; i++) w.push(VOC[hsh(k, i) % VOC.length]); return w.join(' ') + ' ' + k; };
// a mock AI: the sound of [a, b] in THIS link's clock = the film's words at (time - shift)
function mkAI(o) {
  o = o || {};
  const calls = {asr: [], tr: 0};
  return {
    calls,
    keys: () => ({gemini: 'x', claude: '', any: true}),
    loadPrompts: async () => ({}), setPreference() {}, explain: (e) => 'AI: ' + (e && e.code),
    route: () => [{provider: 'gemini', model: 'gemini-flash-lite-latest'}],
    asr(audio, a) {
      calls.asr.push({start: audio.start, combined: !!a.combined});
      if (o.hang) return new Promise(() => {});
      const cues = [];
      const shift = o.shift || 0;
      // the film's lines start at 1, 6, 11 ... s of the film; this link plays them `shift` s later
      for (let f = 1; f < 7200; f += 5) {
        const t = f + shift - audio.start;
        if (t < 0.5 || t > audio.dur - 1) continue;
        const film = f;
        cues.push({s: t, e: t + 2, text: o.words ? o.words(film) : said(film), spk: 'A', sg: 'm', to: 'B', tg: 'f', c: 0.9, t: a.combined ? 'שורה ' + Math.round(film) : null});
      }
      return Promise.resolve({cues, lang: 'en', provider: 'gemini', model: 'gemini-flash-lite-latest'});
    },
    async translateRole(lines, lang, role) { calls.tr++; return {lines: lines.map((l) => 'ת ' + l), level: 1, provider: 'gemini', model: 'm'}; },
    async polishLines() { return {changed: {}}; },
  };
}
function mkAF(dur) {
  return {reader: {how: 'mp4', duration: dur || 3600, async read(a, b) { return {mime: 'audio/aac', bytes: new Uint8Array(10), start: a, dur: b - a}; }},
    async open() { return this.reader; }, governor: () => ({slots: () => 3})};
}
function mkEngine(ai, af) {
  let t = 2000000;
  const clock = {now: () => t, adv: (ms) => { t += ms; }};
  const E = ENGINE.create({ai, af, cache, lib: null, now: clock.now, every: () => () => {}, VTTCue: Cue});
  return {E, clock};
}
// a cache entry made from link A: lines 0..600 s of the film in A's clock, with the source text stored
async function seed(id, o) {
  o = o || {};
  cache.clear();
  const cues = [];
  for (let t = 1; t < 600; t += 5) cues.push({id: 'a' + Math.round(t * 10), s: t, e: t + 2, src: o.words ? o.words(t) : said(t), t: 'שורה ' + t, q: 1});
  await cache.putCues(id, 'he', cues);
  await cache.addRange(id, 'he', 0, 600);
  await cache.setMeta(id, 'he', {fp: cache.fp('https://host-a.example/ep1.mkv?tok=1'), dur: o.dur || 3600});
  return cues;
}

(async () => {
  // ---- 1. aicache
  {
    cache.clear();
    await cache.putCues('m1', 'he', [{id: 'a10', s: 1, e: 2, src: 'x', t: 'y', q: 1}]);
    await cache.setMeta('m1', 'he', {fp: 'f1', dur: 100});
    await cache.putCues('m1', 'he', [{id: 'a20', s: 2, e: 3, src: 'z', t: 'w', q: 1}]);
    await cache.addRange('m1', 'he', 0, 3);
    const g = await cache.getTitle('m1', 'he');
    ok(g.meta && g.meta.fp === 'f1' && g.meta.dur === 100 && g.cues.length === 2 && g.ranges.length === 1, 'putCues / addRange keep the meta');
    ok(cache.fp('https://a.b/x.mkv?token=1') === cache.fp('https://A.b/x.mkv?token=2') && cache.fp('https://a.b/x.mkv') !== cache.fp('https://a.b/y.mkv'), 'fp: origin + path, never the query');
    ok(cache.durOk(3600, 3650) && !cache.durOk(3600, 3800) && cache.durOk(0, 3800), 'durOk: within 2% or 30 s; an unknown length passes');
    const cached = []; for (let t = 100; t < 160; t += 5) cached.push({s: t, src: said(t)});
    const heard = cached.map((c) => ({s: c.s + 7.4, text: c.src.toUpperCase()}));
    const m = cache.match(cached, heard);
    ok(m.verdict === 'ok' && Math.abs(m.off - 7.4) < 0.05 && m.how === 'text', 'match by the words: the shift between two cuts (' + JSON.stringify(m) + ')');
    const other = cache.match(cached, heard.map((h, i) => ({s: h.s, text: 'completely different dialogue number ' + i})));
    ok(other.verdict === 'no', 'match: other words -> no');
    const irr = []; for (let t = 100, i = 0; t < 170; i++) { irr.push({s: t, src: ''}); t += 2.3 + ((i * 7919) % 41) / 10; }
    const tm = cache.match(irr, irr.map((c) => ({s: c.s - 3, text: 'x y'})));
    ok(tm.verdict === 'ok' && Math.abs(tm.off + 3) < 0.05 && tm.how === 'time', 'match by start times when no source text is stored');
    ok(cache.match(cached, heard.slice(0, 2)).verdict === 'unknown', 'too little heard: unknown');
  }
  // ---- 2. another link of the same episode, 12 s later in its clock (a longer intro): checked, shifted, continued
  {
    await seed('tv:1:1:2');
    const ai = mkAI({shift: 12}), af = mkAF(3612);
    const {E, clock} = mkEngine(ai, af);
    const v = mkVideo(3612);
    const states = [];
    E.on('state', (x) => states.push(x));
    await E.start({video: v, src: 'https://host-b.example/other.mp4?sig=9', kind: 'file', lang: {src: 'auto', dst: 'he'}, titleId: 'tv:1:1:2', hold: {maxMs: 15000}});
    await flush(40);
    const probe = ai.calls.asr.filter((x) => !x.combined);
    ok(probe.length === 1, 'one short hearing checks the cached lines (' + probe.length + ')');
    const r = E._run();
    ok(r.cached && Math.abs(r.cached.cues[0].s - 13) < 0.2, 'the cached lines moved by the measured +12 s');
    const tr = v.textTracks[0];
    ok(tr.cues.some((c) => Math.abs(c.startTime - 13) < 0.2 && c.text === 'שורה 1'), 'the shifted line is on the track at its new time');
    ok(!ai.calls.asr.some((x) => x.combined && x.start >= 12 && x.start < 590), 'the stretch the cache covers is not heard again (' + JSON.stringify(ai.calls.asr) + ')');
    const mids = tr.cues.filter((c) => c.startTime > 595 && c.startTime < 615).map((c) => Math.round(c.startTime));
    ok(mids.length === new Set(mids).size, 'where the check overlapped fresh work, no line shows twice (' + mids + ')');
    ok(/12\.0/.test(E.state().msg || '') || r.recover.some((x) => x.act === 'shift'), 'the shift is said on the card / log');
    for (let i = 0; i < 8; i++) { clock.adv(250); E._tick(); await flush(); }
    ok(r.recover.some((x) => x.act === 'resume' && /10:12/.test(x.text)), 'said: continuing the saved translation from 10:12');
    const g = await cache.getTitle('tv:1:1:2', 'he');
    ok(g.meta.fp === cache.fp('https://host-b.example/other.mp4') && g.cues.some((c) => Math.abs(c.s - 13) < 0.2) && !g.cues.some((c) => c.s === 1), 'the cache now holds the lines in this link\'s clock');
    ok(cache.covered(g, 12, 612) > 0.99 && E._run().cached.ranges.some((x) => Math.abs(x[0] - 12) < 0.2), 'and its covered stretch moved too (joined with the fresh work)');
    E.stop();
  }
  // ---- 3a. other words at that time (another episode cached under the same key / another dub): dropped, fresh start
  {
    await seed('tv:1:1:3');
    const ai = mkAI({words: (t) => 'a totally other film line ' + Math.round(t * 7)}), af = mkAF(3600);
    const {E, clock} = mkEngine(ai, af);
    const v = mkVideo(3600);
    await E.start({video: v, src: 'https://host-c.example/e3.mp4', kind: 'file', lang: {dst: 'he'}, titleId: 'tv:1:1:3', hold: {maxMs: 15000}});
    await flush(40);
    const r = E._run();
    ok(!r.cached && !r.units.some((u) => u.cached), 'not matching: the cached lines are not used');
    ok(!v.textTracks[0].cues.some((c) => /^שורה 1$/.test(c.text)), 'none of them reached the track');
    ok(r.recover.some((x) => /^drop:match/.test(x.act)), 'logged as dropped (no match)');
    for (let i = 0; i < 6; i++) { clock.adv(250); E._tick(); await flush(); }
    ok(ai.calls.asr.some((x) => x.combined && x.start < 5), 'the work starts fresh from the start point');
    const g = await cache.getTitle('tv:1:1:3', 'he');
    ok(!g.cues.some((c) => c.t === 'שורה 1'), 'the wrong lines left the cache');
    E.stop();
  }
  // ---- 3b. another length (beyond 2% / 30 s): dropped at once, nothing heard for it
  {
    await seed('tv:1:1:4', {dur: 2700});
    const ai = mkAI(), af = mkAF(3600);
    const {E} = mkEngine(ai, af);
    const v = mkVideo(3600);
    await E.start({video: v, src: 'https://host-d.example/e4.mp4', kind: 'file', lang: {dst: 'he'}, titleId: 'tv:1:1:4', hold: {maxMs: 15000}});
    await flush(20);
    ok(!E._run().cached && ai.calls.asr.filter((x) => !x.combined).length === 0, 'a length that does not fit: dropped without a hearing');
    E.stop();
  }
  // ---- 4. the same link: trusted at once
  {
    await seed('tv:1:1:5');
    const ai = mkAI(), af = mkAF(3600);
    const {E} = mkEngine(ai, af);
    const v = mkVideo(3600);
    await E.start({video: v, src: 'https://host-a.example/ep1.mkv?tok=777', kind: 'file', lang: {dst: 'he'}, titleId: 'tv:1:1:5', hold: {maxMs: 15000}});
    await flush(20);
    ok(E._run().cached && ai.calls.asr.filter((x) => !x.combined).length === 0, 'the same link (new token): used at once, no check');
    ok(v.textTracks[0].cues.some((c) => c.startTime === 1 && c.__tnId === 'a10'), 'at its own times');
    E.stop();
  }
  // ---- 5. a stuck engine resets itself from what it has, twice, then says so with the choice
  {
    cache.clear();
    const ai = mkAI({hang: true}), af = mkAF(3600);
    const {E, clock} = mkEngine(ai, af);
    const v = mkVideo(3600);
    const offs = [];
    E.on('state', (x) => { if (x.phase === 'off') offs.push(x); });
    await E.start({video: v, src: 'https://x/s.mp4', kind: 'file', lang: {dst: 'he'}, titleId: 'stuck1', hold: {maxMs: 600000}});
    const r0 = E._run();
    // one line made before it got stuck (partial output) - it must survive the reset
    r0.cues.set('a50', {id: 'a50', s: 5, e: 7, src: 'x', t: 'שורה קודמת', q: 1}); r0.w.put(r0.cues.get('a50'));
    for (let i = 0; i < 400 && E._run() === r0; i++) { clock.adv(1000); E._tick(); await flush(4); }
    const r1 = E._run();
    ok(r1 && r1 !== r0, 'no finished unit for 90 s: the run was replaced by itself');
    ok(offs.length === 0, 'without an "off" state (the player\'s hold stays up)');
    ok(r1.cues.has('a50') && v.textTracks[0].cues.some((c) => c.text === 'שורה קודמת'), 'the partial output goes on (restart from it, not from zero)');
    ok(r1.recover.some((x) => x.act === 'reset'), 'the reset is in the repair log');
    for (let i = 0; i < 600 && !(E.state().err && E.state().err.code === 'stalled'); i++) { clock.adv(1000); E._tick(); await flush(4); }
    const st = E.state();
    ok(st.err && st.err.code === 'stalled' && st.phase === 'error' && E._run().autoN === 2, 'after two automatic resets: the error with the viewer\'s choice');
    // "Try again" (a new start) counts afresh
    await E.start({video: v, src: 'https://x/s.mp4', kind: 'file', lang: {dst: 'he'}, titleId: 'stuck1', hold: {maxMs: 600000}});
    const r3 = E._run();
    for (let i = 0; i < 200 && E._run() === r3; i++) { clock.adv(1000); E._tick(); await flush(4); }
    ok(E._run() !== r3 && E._run().autoN === 1, 'a new start resets the count');
    E.stop();
  }
  // ---- 5b. a quota wait is not a stall
  {
    cache.clear();
    const ai = mkAI(), af = mkAF(3600);
    ai.asr = () => Promise.reject(Object.assign(new Error('429'), {code: 'rate'}));
    const {E, clock} = mkEngine(ai, af);
    await E.start({video: mkVideo(3600), src: 'https://x/q.mp4', kind: 'file', lang: {dst: 'he'}, titleId: 'quota1', hold: {maxMs: 600000}});
    const r0 = E._run();
    for (let i = 0; i < 200; i++) { clock.adv(1000); E._tick(); await flush(3); }
    ok(E._run() === r0, 'units failing on quota: no reset (a reset brings no quota back)');
    E.stop();
  }
  // ---- 6. a subtitle in another language becomes the source; its clock is moved to the sound
  {
    cache.clear();
    const ai = mkAI(), af = mkAF(3600);
    const {E, clock} = mkEngine(ai, af);
    const v = mkVideo(3600);
    await E.start({video: v, src: 'https://x/t.mp4', kind: 'file', lang: {dst: 'he'}, titleId: 'text1', hold: {maxMs: 1}});
    for (let i = 0; i < 4; i++) { clock.adv(250); E._tick(); await flush(); }
    // the English subtitle file runs 4 s early against this video
    const sub = []; for (let t = 1; t < 3500; t += 5) sub.push({start: t - 4, end: t - 2, text: said(t)});
    const got = await E.useText(sub.filter((c) => c.start > 0), {lang: 'en'});
    ok(got && Math.abs(got.off - 4) < 0.2, 'useText: matched to the sound, shifted +4 s (' + JSON.stringify(got) + ')');
    ok(E.state().kindText && /כתובית|subtitle/.test(E.state().msg), 'the engine now translates from the text, and says so');
    const before = ai.calls.asr.length;
    v.currentTime = 1300;                               // past the 20 minutes heard before the switch
    for (let i = 0; i < 12; i++) { clock.adv(250); E._tick(); await flush(); }
    ok(ai.calls.asr.length === before, 'no more hearing after the switch');
    ok(Array.from(E._run().cues.values()).some((c) => /^x/.test(c.id) && Math.abs(c.s - Math.round(c.s / 5) * 5 - 1) < 0.2), 'text lines land at the sound\'s times');
    ok((await E.useText([{start: 1, end: 2, text: 'x'}], {lang: 'en'})) === false, 'a second switch / a tiny file: refused');
    E.stop();
    // a subtitle that fits nothing: the sound stays the source
    const {E: E2, clock: c2} = mkEngine(mkAI(), mkAF(3600));
    await E2.start({video: mkVideo(3600), src: 'https://x/t2.mp4', kind: 'file', lang: {dst: 'he'}, titleId: 'text2', hold: {maxMs: 1}});
    for (let i = 0; i < 4; i++) { c2.adv(250); E2._tick(); await flush(); }
    const wrong = []; for (let t = 1; t < 3500; t += 7.3) wrong.push({start: t, end: t + 1, text: 'other film words ' + Math.round(t * 3)});
    ok((await E2.useText(wrong, {lang: 'en'})) === false && !E2.state().kindText, 'useText: a file of another film is refused');
    E2.stop();
  }
  // ---- 7. srt.js audit / fixLocal
  {
    const good = []; for (let t = 0; t < 3000; t += 10) good.push({start: t, end: t + 3, text: 'שורה טובה מספר ' + t});
    ok(T.audit(good, {lang: 'he', dur: 3000}).ok, 'a good Hebrew file passes');
    const moji = good.map((c) => Object.assign({}, c, {text: '×©×œ×•× ×¢×•×œ×'}));
    ok(T.audit(moji, {lang: 'he'}).reject === 'garbage', 'broken encoding (UTF-8 read as Windows-1252): rejected');
    const enMost = good.map((c, i) => Object.assign({}, c, {text: i % 3 ? 'I told you not to come here' : c.text}));
    ok(T.audit(enMost, {lang: 'he'}).reject === 'lang', 'mostly untranslated: rejected');
    ok(T.audit(good.slice(0, 100), {lang: 'he', dur: 3000}).reject === 'cover', 'a file covering a third of the video (CD1 of 2): rejected');
    const mixed = good.slice(0, 20).concat([{start: 300, end: 302, text: '?מה אתה עושה'}, {start: 303, end: 305, text: 'I told you not to come here'},
      {start: 306, end: 308, text: 'אני don\'t know מה קרה'}, {start: 309, end: 340, text: 'כן'}, {start: 341, end: 343, text: '...ואז הוא הלך'}]);
    const au = T.audit(mixed, {lang: 'he'});
    const why = (i) => (au.bad.find((b) => b.i === i) || {}).why;
    ok(au.ok && why(20) === 'rev' && why(21) === 'en' && why(22) === 'mixed' && why(23) === 'long' && !why(24), 'weak lines named: reversed, untranslated, English left in, too long; a leading "..." is fine');
    const fx = T.fixLocal(mixed, au);
    ok(fx[20].text === 'מה אתה עושה?' && fx[23].end - fx[23].start <= 8 && fx[24].text === mixed[24].text, 'fixLocal: punctuation back to the end, the long cue cut to a reading time');
  }
  // ---- 8. subs.js: S.improve on the track on screen; autoSync.near after a big seek
  {
    const mkTrack = () => ({kind: 'subtitles', label: 'he', language: 'he', mode: 'showing', cues: [],
      addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }});
    const v = {textTracks: [], currentTime: 0, addEventListener() {}, removeEventListener() {}};
    const tr = mkTrack();
    for (let i = 0; i < 30; i++) tr.addCue(new Cue(i * 4, i * 4 + 2, 'שורה ' + i));
    tr.cues[3].text = '!שלום';
    tr.cues[5].text = 'Get in the car right now';
    tr.cues[7].text = 'Where is the money';
    const asked = [];
    globalThis.TNAI = {keys: () => ({any: true}), translateRole: async (lines, lang, role) => { asked.push({n: lines.length, role}); return {lines: lines.map((l) => 'תורגם: ' + l), level: 1}; }};
    const res = await S.improve(v, {lang: 'he', track: tr});
    ok(res && res.rev === 1 && tr.cues[3].text === 'שלום!', 'a reversed line turned back in place');
    ok(res.fixed === 2 && /^תורגם/.test(tr.cues[5].text) && /^תורגם/.test(tr.cues[7].text) && tr.cues[5].startTime === 20, 'untranslated lines translated in place, times kept');
    ok(asked.length === 1 && asked[0].n === 2 && asked[0].role === 'draft', 'one cheap batch (the draft role) for the weak lines only');
    delete globalThis.TNAI;
    // autoSync.near: the subtitle is 2 s late from minute 40 on (a cut): one sample there fixes it
    const v2 = {textTracks: [], currentTime: 0, addEventListener() {}, removeEventListener() {}}, tr2 = mkTrack(), w = S.out(tr2);
    const st = []; for (let t = 3, i = 0; t < 7200; i++) { st.push(Math.round(t * 10) / 10); t += 2.1 + ((i * 7919) % 53) / 10; }
    st.forEach((x, i) => w.put(x, x + 1.5, 'l' + i));
    S.adopt(v2, tr2, {label: 'found', source: 'opensubs'});
    let late = 0;
    const asr = async (a, b) => st.filter((x) => x >= a && x < b).map((x) => ({s: x + late, e: x + late + 1}));
    const run = S.autoSync(v2, {asr, dur: 7200, points: 3, len: 60});
    await run.done;
    ok(Math.abs(S.offset(v2)) < 0.11, 'in sync at first');
    late = -2;
    const sy = await run.near(2400);
    ok(sy && Math.abs(sy.offset + 2) < 0.11 && Math.abs(S.offset(v2) + 2) < 0.11, 'after a seek to 40:00 the new offset is measured there and applied (' + JSON.stringify(sy) + ')');
    S.setOffset(v2, 1.2);
    late = 0;
    await run.near(3000);
    ok(Math.abs(S.offset(v2) - 1.2) < 1e-9, 'a manual offset the viewer set is never overridden');
    run.stop();
  }
  console.log('t_subreuse OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
