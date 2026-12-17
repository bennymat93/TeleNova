'use strict';
// node src/qa/web/t_ai_countdown.js - 11.6.0: the AI pre-roll countdown and the whole-video hold (owner 16/12: "the number
// sticks on 1, then updates after a while, or the film starts at once; make the countdown continuous, start when the
// subtitles are ready to the last second, write that it is seconds").
//   1. player.js preCount(): one second off per second, a lower estimate glides, a much higher one is taken once (with the
//      "updating" note), a slightly higher one is absorbed, the end of the time while work remains = "almost", never 0 / a
//      frozen 1; preTime(): s up to 60, then m:ss
//   2. subengine.js hold.full on a fake clock (mocked reader and Gemini, a 40-minute video, 3 speeds): no start before the
//      whole video is covered (units are planned past the 20-minute horizon), "translated %" only grows and reaches 100 at
//      the start, the estimate is honest (made from the measured throughput, re-made after each unit) and falls every
//      second between estimates; the viewer playing anyway ends the hold ('play'); a missing ear is a failure, not a start;
//      an unknown length keeps the 9.4.8 hold
//   3. player.js wiring: hold.full only for the first pre-roll, the card's own 1 s timer cleared with the card / the session,
//      a failure keeps the card with its reason (no auto play), the unit texts in he / en / ru
// Ends with "t_ai_countdown OK".
const path = require('path');
const fs = require('fs');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const later = () => new Promise((r) => setImmediate(r));

// ---------------------------------------------------------------- 1. preCount / preTime
const P = require(path.join(WEB, 'player.js'));
{
  const c = P.preCount();
  let now = 1000;
  ok(c.tick(now).mode === 'wait', 'no estimate yet: wait');
  c.feed(40, now);
  let v = c.tick(now);
  ok(v.mode === 'sec' && v.sec === 40, 'the first estimate is shown as it is: ' + v.sec);
  const seen = [];
  for (let i = 0; i < 10; i++) { now += 1000; c.feed(40 - (i + 1), now); seen.push(c.tick(now).sec); }
  ok(seen.join() === '39,38,37,36,35,34,33,32,31,30', 'one second off per second: ' + seen.join());
  // a lower estimate (10 s instead of 30): glides, more than 1 a second, never below the estimate, never up
  now += 1000; c.feed(10, now); const g = [c.tick(now).sec];
  for (let i = 0; i < 8; i++) { now += 1000; g.push(c.tick(now).sec); }
  ok(g[0] < 29 && g.every((x, k) => k === 0 || x <= g[k - 1]) && g[g.length - 1] <= 3, 'a lower estimate glides down: ' + g.join());
  // a much higher estimate: taken once, with the note; then counting down again
  now += 1000; c.feed(120, now); v = c.tick(now);
  ok(v.sec === 120 && v.note, 'a much higher estimate is taken once, with "updating the estimate"');
  now += 1000; v = c.tick(now);
  ok(v.sec === 119, 'and counts down from there: ' + v.sec);
  now += 5000; v = c.tick(now);
  ok(!v.note, 'the note goes after 4 s');
  // slightly higher (within 8 s): absorbed (no jump)
  const before = v.sec; now += 1000; c.feed(before + 5, now); v = c.tick(now);
  ok(v.sec === before - 1 && !v.note, 'a slightly higher estimate does not jump the number: ' + before + ' -> ' + v.sec);
  // the time runs out while work remains: 'almost', never 0, never stuck on 1
  const d = P.preCount(); let t = 0; d.feed(3, t); d.tick(t);
  const out = [];
  for (let i = 0; i < 6; i++) { t += 1000; const x = d.tick(t); out.push(x.mode === 'sec' ? x.sec : x.mode); }
  ok(out.join() === '2,1,almost,almost,almost,almost', 'out of time with work left: "almost" (no 0, no frozen 1): ' + out.join());
  t += 1000; d.feed(60, t); const x2 = d.tick(t);
  ok(x2.mode === 'sec' && x2.sec === 60 && x2.note, 'a new estimate brings the number back once, with the note');
  // the engine's estimate fed every second while it counts down itself: a smooth countdown
  const e = P.preCount(); let te = 0; const xs = [];
  for (let i = 0; i <= 20; i++) { e.feed(Math.max(0, 15 - i), te); xs.push(e.tick(te)); te += 1000; }
  ok(xs.slice(0, 15).every((y, k) => y.mode === 'sec' && y.sec === 15 - k) && xs[16].mode === 'almost', 'fed every second: 15 .. 1, then almost');
  ok([P.preTime(5), P.preTime(60), P.preTime(61), P.preTime(605), P.preTime(3725)].join() === '5,60,1:01,10:05,62:05', 'preTime: seconds up to 60, then m:ss');
}

// ---------------------------------------------------------------- 2. the engine's whole-video hold
async function sim(r, o) {
  o = o || {};
  delete require.cache[require.resolve(path.join(WEB, 'subengine.js'))];
  const ENGINE = require(path.join(WEB, 'subengine.js'));
  const DUR = o.dur == null ? 2400 : o.dur;
  let now = 5e6;
  const pend = [], starts = [];
  const af = {governor: () => ({slots: () => 3, ahead: () => 60}), WHY: {}, explain: () => ({}),
    open: async () => ({how: 'mp4', duration: DUR || 0, read: async (a, b) => ({mime: 'audio/aac', bytes: new Uint8Array(8), start: a, dur: b - a})})};
  const A = {keys: () => ({any: true, gemini: !o.noEar, claude: !!o.noEar}), route: () => [], polishLines: async () => ({changed: {}}),
    asr: (audio) => {
      starts.push(audio.start);
      if (o.noEar) return Promise.reject(Object.assign(new Error('noear'), {code: 'noear'}));
      return new Promise((res) => pend.push({at: now + 1000 * (3 + audio.dur / r), res: () => {
        const cues = []; for (let t = 0.5; t < audio.dur; t += 4) cues.push({s: t, e: t + 3.5, text: 'L', t: 'line ' + (audio.start + t).toFixed(1)});
        res({cues, lang: 'ru', model: 'm', provider: 'gemini'});
      }}));
    }};
  const track = {mode: 'disabled', cues: [], addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }};
  class Cue { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } }
  const v = {currentTime: 0, paused: true, ended: false, duration: DUR || NaN, textTracks: [track], addTextTrack() { return track; }};
  const E = ENGINE.create({ai: A, af, cache: null, lib: null, every: () => () => {}, now: () => now, VTTCue: Cue});
  await E.start({video: v, src: 'https://x/k.mp4', kind: 'file', lang: {src: 'auto', dst: 'he'}, hold: {maxMs: 90000, full: o.full !== false, fullMaxMs: 4 * 3600000}, track,
    playing: () => !v.paused});
  const step = async (ms) => { now += ms; for (const q of pend.filter((x) => x.at <= now)) { pend.splice(pend.indexOf(q), 1); q.res(); } await later(); E._tick(); await later(); };
  const res = {readyMs: -1, why: '', maxStart: 0, pctMono: true, pct100Held: false, ests: [], etaJumps: 0, stuckSec: 0, fullSeen: false, err: null, eta0: -1};
  const t0 = now;
  E._tick(); await later();
  let lastEta = null, lastPct = 0, same = 0;
  for (let i = 0; i < (o.steps || 4000); i++) {
    const st = E.state();
    if (i === 0) res.eta0 = st.eta;
    if (st.full) res.fullSeen = true;
    if (st.err) res.err = st.err;
    if (st.ready) { res.readyMs = now - t0; res.why = st.readyWhy; break; }
    if (st.pct < lastPct) res.pctMono = false;
    if (st.pct >= 100) res.pct100Held = true;
    lastPct = st.pct;
    // the estimate: the predicted end, kept to compare with the real one
    if (lastEta != null && st.eta > lastEta) res.etaJumps++;
    if (lastEta != null && st.eta === lastEta && st.eta > 0) same++; else same = 0;
    res.stuckSec = Math.max(res.stuckSec, same);
    res.ests.push({at: now, eta: st.eta, pct: st.pct});
    lastEta = st.eta;
    if (o.playAt != null && now - t0 >= o.playAt * 1000) v.paused = false;
    await step(1000);
  }
  res.maxStart = Math.max.apply(null, starts.concat([0]));
  res.state = E.state();
  E.stop();
  return res;
}

(async () => {
  for (const r of [1.2, 3, 8]) {
    const x = await sim(r);
    const end = x.readyMs;
    ok(x.fullSeen, 'r=' + r + ': the hold reports full');
    ok(end > 0 && x.why === 'covered', 'r=' + r + ': the hold ends when the whole video is covered (' + x.why + ', ' + Math.round(end / 1000) + ' s)');
    ok(x.maxStart >= 2400 - 150 - 3, 'r=' + r + ': units are planned to the last second, past the 20-minute horizon (last start ' + x.maxStart + ')');
    ok(x.pctMono && !x.pct100Held, 'r=' + r + ': "translated %" only grows and is 100 only at the start');
    ok(x.stuckSec <= 1, 'r=' + r + ': the estimate falls every second between estimates (stood ' + x.stuckSec + ' s)');
    // honesty: after the first quarter of the wait, every estimate is within 45 % of the real time left (or 20 s)
    const t0 = x.ests[0].at, total = end / 1000;
    const bad = x.ests.filter((e) => (e.at - t0) / 1000 > total * 0.25 && e.eta > 0).filter((e) => { const real = total - (e.at - t0) / 1000; return Math.abs(e.eta - real) > Math.max(20, real * 0.45); });
    ok(bad.length <= x.ests.length * 0.1, 'r=' + r + ': the estimate is honest (' + bad.length + ' of ' + x.ests.length + ' off; wait ' + Math.round(total) + ' s)');
    ok(x.eta0 > 0, 'r=' + r + ': an estimate from the first second (' + x.eta0 + ' s)');
  }
  {
    const x = await sim(3, {playAt: 20});
    ok(x.why === 'play' && x.readyMs >= 20000 && x.readyMs < 23000, 'the viewer plays anyway (Play now): the hold ends at once, the work goes on (' + x.why + ')');
  }
  {
    const x = await sim(3, {full: false});
    ok(!x.fullSeen && x.why !== 'covered' && x.readyMs > 0 && x.readyMs < 60000, 'no hold.full: the 9.4.8 hold of before (' + x.why + ', ' + x.readyMs + ' ms)');
  }
  {
    const x = await sim(3, {dur: 0, steps: 120});
    ok(!x.fullSeen && x.readyMs > 0 && x.readyMs <= 91000, 'an unknown length: the 9.4.8 hold, capped (' + x.why + ')');
  }
  {
    const x = await sim(3, {noEar: true, steps: 40});
    ok(x.readyMs < 0 && x.err && x.err.code === 'noear' && x.state.full, 'no ear for the sound: a failure the card shows, not a start (' + (x.err && x.err.code) + ')');
  }

  // ---------------------------------------------------------------- 3. player.js wiring
  const src = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
  ok(/hold: \{maxMs: PRE_MS, full: !!\(s\.preMain && s\.pre && s\.pre\.active\(\)\), fullMaxMs: FULL_MS\}/.test(src), 'the engine is asked for the whole video only in the first pre-roll');
  ok(/R\.preroll\(\{maxMs: FULL_MS,/.test(src) && /s\.preMain = false; s\.preFull = false;/.test(src), 'the first pre-roll is capped by FULL_MS; a seek hold stays the short one');
  ok(/function preHide\(why\) \{\s*clearInterval\(s\.preT\);\s*clearInterval\(s\.preCd\); s\.preCd = 0;/.test(src), 'the countdown timer goes with the card (Play now, Without AI, ready, a link switch)');
  ok(/s\.cleanup\.push\(\(\) => \{ clearInterval\(s\.preCd\); s\.preCd = 0; \}\)/.test(src), 'and with the session (close, leaving, the next episode)');
  ok(/if \(!alive\(\) \|\| !s\.pre \|\| !s\.pre\.active\(\)\) \{ clearInterval\(s\.preCd\); s\.preCd = 0; return; \}/.test(src), 'and stops by itself when the hold is over');
  ok(/s\.preCd = setInterval\(step, 1000\);/.test(src), 'its own 1 s clock');
  ok(/if \(!s\.preFull && preOutage\(\)\) \{ pr\.go\('error'\)/.test(src) && /if \(s\.preFull && pg\.ready && x\.phase === 'error'\) pg\.ready = false;/.test(src), 'a whole-video hold that fails waits for the viewer (no auto play)');
  ok(/pl-presecn/.test(src) && /pl-preunit/.test(src) && /preQ\('\.pl-preunit'\)\.textContent = unit;/.test(src), 'the number has its unit under it');
  ok(!/preQ\('\.pl-presec'\)\.textContent = String\(sec\)/.test(src), 'the number is not the engine estimate any more (it stood on 1)');
  for (const k of ['pl_ai_u_sec', 'pl_ai_u_min', 'pl_ai_left', 'pl_ai_almost', 'pl_ai_reest', 'pl_ai_whole', 'pl_ai_stuck']) {
    ok((src.match(new RegExp('\\b' + k + ': \'', 'g')) || []).length === 3, 'the text ' + k + ' in he / en / ru');
  }
  const css = fs.readFileSync(path.join(WEB, 'style.css'), 'utf8');
  ok(/\/\* 11\.6\.0: AI countdown \*\/[\s\S]*\.pl-preunit/.test(css), 'style.css: the unit style block');

  console.log(fails ? 'FAILED ' + fails + '/' + n : 't_ai_countdown OK (' + n + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(1); });
