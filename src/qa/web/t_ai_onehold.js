'use strict';
// node src/qa/web/t_ai_onehold.js - 9.4.8: ONE hold before playback (owner report 07/12, "Кухня" S01E08 on iPhone:
// the countdown card came back again and again). A simulated 40-minute playback on a fake clock with a mocked sound
// reader and a mocked Gemini whose speed gives a pipeline throughput r = 0.6, 1.2 and 3 x real time:
//   - exactly one hold before playback, never a re-hold while playing (a low lead = the "catching up" chip)
//   - units start contiguous from the playhead (never far ahead first), the first one short
//   - with r >= 1.2 the subtitles never run out; cue time = chunk start + model time (error <= 200 ms)
//   - "translated X%" reaches 100 exactly when the hold ends; the countdown goes down
//   - a seek into an unprocessed stretch holds once, short, for that point only
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } else console.log('ok', n, m); }
const later = () => new Promise((r) => setImmediate(r));

async function sim(r, o) {
  o = o || {};
  delete require.cache[require.resolve(path.join(WEB, 'subengine.js'))];
  const ENGINE = require(path.join(WEB, 'subengine.js'));
  const DUR = 2400;
  let now = 5e6;
  const pend = [], starts = [];
  // one unit takes 3 s + len / r wall seconds (r = the speed of the model on one chunk; up to 3 run in parallel)
  const af = {governor: () => ({slots: () => 3, ahead: () => 60}), WHY: {}, explain: () => ({}),
    open: async () => ({how: 'mp4', duration: DUR, read: async (a, b) => ({mime: 'audio/aac', bytes: new Uint8Array(8), start: a, dur: b - a})})};
  const A = {keys: () => ({any: true, gemini: true, claude: false}), route: () => [], polishLines: async () => ({changed: {}}),
    asr: (audio) => { starts.push(audio.start); return new Promise((res) => pend.push({at: now + 1000 * (3 + audio.dur / r), res: () => {
      const cues = []; for (let t = 0.5; t < audio.dur; t += 4) cues.push({s: t, e: t + 3.5, text: 'L', t: 'שורה ' + (audio.start + t).toFixed(1)});
      res({cues, lang: 'ru', model: 'm', provider: 'gemini'});
    }})); }};
  const track = {mode: 'disabled', cues: [], addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }};
  class Cue { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } }
  const v = {currentTime: 0, paused: true, ended: false, duration: DUR, textTracks: [track], addTextTrack() { return track; }};
  const E = ENGINE.create({ai: A, af, cache: null, lib: null, every: () => () => {}, now: () => now, VTTCue: Cue});
  await E.start({video: v, src: 'https://x/k.mp4', kind: 'file', lang: {src: 'auto', dst: 'he'}, hold: {maxMs: 90000}, track});
  const step = async (ms) => { now += ms; for (const q of pend.filter((x) => x.at <= now)) { pend.splice(pend.indexOf(q), 1); q.res(); } await later(1); E._tick(); await later(1); };
  const res = {holds: 0, rehold: 0, holdMs: 0, firstCueMs: -1, dryPlaySec: 0, etaUps: 0, pctMono: true, pct100Held: false, catchup: false, seekHolds: 0, seekHoldMs: 0};
  let wasReady = false, lastEta = 1e9, lastPct = 0, t0 = now, playSec = 0;
  E._tick(); await later(1);
  res.holds = 1;
  for (let i = 0; i < 4000 && v.currentTime < DUR - 10; i++) {
    const st = E.state();
    if (res.firstCueMs < 0 && track.cues.length) res.firstCueMs = now - t0;
    if (!st.ready && !wasReady) { if (st.eta > lastEta + 1) res.etaUps++; lastEta = st.eta; if (st.pct < lastPct) res.pctMono = false; lastPct = st.pct; if (st.pct >= 100) res.pct100Held = true; }
    if (st.ready && !wasReady && res.holdMs === 0) res.holdMs = now - t0;
    if (!st.ready && wasReady) { lastEta = 1e9; lastPct = 0; }
    if (!st.ready && wasReady) { if (o.seekAt && playSec >= o.seekAt) { res.seekHolds++; } else res.rehold++; }
    wasReady = st.ready;
    if (st.catchup) res.catchup = true;
    v.paused = !st.ready;
    if (st.ready) {
      if (o.seekAt && playSec === o.seekAt) { v.currentTime = o.seekTo; playSec++; await step(250); continue; }
      v.currentTime += 1; playSec++;
      const p = v.currentTime;
      if (!track.cues.some((c) => c.startTime <= p + 4 && c.endTime >= p - 1)) res.dryPlaySec++;
    } else if (playSec > 0) res.seekHoldMs += 1000;
    await step(1000);
  }
  // contiguous order from the playhead: the starts of the first units only go forward, no gap > 2 s overlap
  const firstRun = starts.slice(0, 3);
  res.contiguous = firstRun.every((x, k) => k === 0 || (x > firstRun[k - 1] && x - firstRun[k - 1] <= 152));
  // sync: every cue = chunk start + model time (0.5 + 4k)
  res.syncMs = Math.max(0, ...track.cues.map((c) => 1000 * Math.abs(c.startTime - Number(String(c.text).split(' ')[1]))));
  res.ids = new Set(track.cues.map((c) => Math.round(c.startTime * 10))).size === track.cues.length;
  res.firstLen = starts.length > 1 ? starts[1] - starts[0] : 0;
  E.stop();
  return res;
}

(async () => {
  for (const r of [0.6, 1.2, 3]) {
    const x = await sim(r);
    console.log('r=' + r, JSON.stringify(x));
    ok(x.holds === 1 && x.rehold === 0, 'r=' + r + ': exactly one hold, no re-hold while playing');
    ok(x.contiguous, 'r=' + r + ': units start contiguous from the playhead');
    ok(x.firstLen > 0 && x.firstLen <= 32, 'r=' + r + ': the first chunk is short (' + x.firstLen + ' s)');
    ok(x.syncMs <= 200, 'r=' + r + ': cue time = chunk start + model time (max error ' + x.syncMs.toFixed(0) + ' ms)');
    ok(x.ids, 'r=' + r + ': no duplicate cues from the 2 s overlap');
    ok(x.etaUps <= 2, 'r=' + r + ': the countdown goes down (a new estimate shows only after the shown one ran out: ' + x.etaUps + ')');
    if (r >= 1.2) {
      ok(x.dryPlaySec === 0, 'r=' + r + ': the subtitles never ran out while playing (' + x.dryPlaySec + ' s dry)');
      ok(x.pctMono && !x.pct100Held, 'r=' + r + ': "translated %" only grows during the hold and shows 100 only when it ends');
      ok(x.holdMs <= (r >= 3 ? 30000 : 90000), 'r=' + r + ': the hold is as long as needed and no longer (' + x.holdMs + ' ms)');
    } else {
      ok(x.holdMs <= 90000, 'r=' + r + ': the hold is capped at 90 s (' + x.holdMs + ' ms)');
      ok(x.catchup, 'r=' + r + ': slower than real time -> the catching-up chip, never a pause');
    }
  }
  const s = await sim(3, {seekAt: 100, seekTo: 1500});
  console.log('seek', JSON.stringify(s));
  ok(s.seekHolds === 1 && s.rehold === 0, 'a seek into an unprocessed stretch holds once, nothing else');
  ok(s.seekHoldMs > 0 && s.seekHoldMs <= 30000, 'the seek hold is short (' + s.seekHoldMs + ' ms)');
  ok(s.dryPlaySec <= 2, 'after the seek the subtitles keep up (' + s.dryPlaySec + ' s dry)');
  {
    const pl = require('fs').readFileSync(path.join(WEB, 'player.js'), 'utf8');
    ok(/async function msKey\(o\)/.test(pl) && /M\.playUrl\(\{url: u, msrc: ms\}\)/.test(pl), 'player: a Jellyfin / Emby / Plex link without its key gets it at play time (never stored)');
  }
  console.log(fails ? 'FAILED ' + fails + '/' + n : 't_ai_onehold OK (' + n + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(1); });
