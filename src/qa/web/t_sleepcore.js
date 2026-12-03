// node src/qa/web/t_sleepcore.js - V9.0 (4יד) web/sleepcore.js: 2A37, calibration, detector, gates, prompt, resume,
// log row, night rollover, personal learning, accuracy; trace vectors in src/qa/web/sleep/traces (the Python twin
// src/qa/t_sleepcore.py replays the same files). Release gate: 0 false-positive pauses AND 0 detections on the awake
// corpus (50 seeds x every awake family). Prints detection latency. Ends with SLEEPCORE TESTS OK.
'use strict';
const fs = require('fs');
const path = require('path');
const S = require(path.join(__dirname, '..', '..', '..', 'web', 'sleepcore.js'));
const G = require(path.join(__dirname, 'sleep', 'gen_traces.js'));
const DIR = path.join(__dirname, 'sleep', 'traces');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = (x) => JSON.parse(JSON.stringify(x));

// 1. trace vectors: the stored events are what the core does today, and the hand-set expectations hold
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json') && f !== 'unit_vectors.json').sort();
ok(files.length >= 12, 'trace files present (' + files.length + ')');
files.forEach((f) => {
  const tr = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  const r = S.replay(tr);
  ok(eq(clone(r.events), tr.events), f + ': events identical to the vector');
  ok((r.detected !== null) === tr.expect.detect, f + ': detect=' + tr.expect.detect);
  ok((r.acted !== null) === tr.expect.act, f + ': act=' + tr.expect.act);
  if (tr.meta.viewer === 'awake') ok(r.acted === null, f + ': an awake viewer is never paused');
});

// 2. unit vectors
const U = JSON.parse(fs.readFileSync(path.join(DIR, 'unit_vectors.json'), 'utf8')).unit;
let ubad = 0;
U.forEach((c) => { if (!eq(clone(S[c.fn].apply(null, clone(c.args))), c.out)) { ubad++; console.log('  differs:', c.fn, JSON.stringify(c.args).slice(0, 80)); } });
ok(ubad === 0, 'unit vectors (' + U.length + ') identical');

// 3. hand checks
const p = S.parse2A37([0x16, 60, 0x00, 0x04, 0x00, 0x04]);
ok(p.hr === 60 && p.contact === true && eq(p.rr, [1000, 1000]), '2A37: uint8 HR, contact detected, RR 1/1024 s -> ms');
ok(S.parse2A37([0x01, 0x48, 0x01]).hr === 328 && S.parse2A37([0x04, 60]).contact === false && S.parse2A37([0x01, 60]) === null, '2A37: uint16, contact not detected, malformed -> null');
ok(S.night(1733270400 + 3600, 0, 6) === '2024-12-03' && S.night(1733270400 + 7 * 3600, 0, 6) === '2024-12-04', 'night rollover: 01:00 belongs to the evening before, 07:00 to the new day');
ok(S.resume({rule: 'onset', onsetKey: 'a', onsetPos: 1500, stopKey: 'a', stopPos: 3000, delayS: 900, marginS: 300}).pos === 1200, 'resume: onset - margin (earlier than the owner formula)');
ok(S.resume({rule: 'onset', onsetKey: 'a', onsetPos: 2000, stopKey: 'b', stopPos: 400, delayS: 900}).key === 'a', 'resume: episode crossing goes back to the onset episode');
ok(S.resume({onsetPos: 100, live: true}) === null, 'resume: live content has no resume point');

const base = G.family('falling_asleep', 7);
const variant = (fn) => { const t = clone(base); fn(t); return S.replay(t); };
ok(S.replay(base).acted !== null, 'baseline: falling asleep + unanswered prompt -> pause');
ok(variant((t) => { t.meta.cfg.learning = true; }).acted === null && variant((t) => { t.meta.cfg.learning = true; }).events.some((e) => e.type === 'would_pause'), 'learning mode never pauses, logs "would have paused"');
ok(variant((t) => { t.meta.cfg.enabled = false; }).detected === null, 'feature off: never detects');
ok(variant((t) => { delete t.meta.calib.closed; }).detected === null, 'no / invalid calibration: never detects');
ok(variant((t) => { t.meta.cfg.tier = 'delayed'; }).detected === null, 'delayed-only device: never detects');
ok(variant((t) => { t.meta.ctx[0][1].kind = 'radio'; }).detected === null, 'radio / audio: never detects');
ok(variant((t) => { t.meta.ctx.push([1200, {visible: false}]); }).detected === null, 'hidden page: never detects');
ok(variant((t) => { t.meta.ctx.push([3300, {key: 'ep2'}]); }).events.some((e) => e.type === 'cancel' && e.reason === 'content_changed'), 'content changed by the user cancels');
ok(variant((t) => { t.meta.ctx.push([3300, {playing: false}]); }).events.some((e) => e.type === 'cancel' && e.reason === 'user_paused'), 'user pause cancels');
ok(variant((t) => { t.inputs.push(3400); }).events.some((e) => e.type === 'cancel' && e.reason === 'input'), 'any input during detection cancels');
const prompt = variant((t) => { t.meta.viewer = 'awake'; });
ok(prompt.acted === null && prompt.answered === 1, 'answered prompt -> awake + cooldown, no pause');
ok(variant((t) => { t.meta.promptVisible = false; }).acted === null, 'prompt that cannot be shown -> no pause');
ok(variant((t) => { t.meta.ctx.push([1, {remote: true}]); }).detected === null, 'remote hub without heartbeat -> no data, never detects');
ok(variant((t) => { t.meta.ctx.push([1, {battery: 5}]); }).detected === null, 'battery under 10% -> never detects');
(function () {
  const d = S.make(base.meta.cfg, base.meta.calib);
  d.setCtx(0, base.meta.ctx[0][1]);
  for (let t = 0; t < 2000; t++) { d.feed(base.samples[t]); d.tick(t); }
  d.ignoreUntil(2000, 9000);
  for (let t = 2000; t < 6000; t++) { d.feed(base.samples[t]); d.tick(t); }
  ok(!d.events.some((e) => e.type === 'detected'), '"someone else is watching, ignore tonight" -> no detection');
})();

// 4. corpus: the release gate (awake) and the latency (asleep)
const corpus = (names, seeds, over) => {
  const out = {};
  names.forEach((n) => {
    const s = {n: 0, det: 0, act: 0, hours: 0, lat: []};
    for (let k = 1; k <= seeds; k++) {
      const tr = G.family(n, 1000 + k, over);
      const r = S.replay(tr);
      s.n++; s.hours += (tr.meta.t1 + 1) / 3600;
      if (r.detected !== null) s.det++;
      if (r.acted !== null) s.act++;
      const on = tr.labels.filter((l) => l.state === 'asleep')[0];
      if (on && r.detected !== null) s.lat.push(r.detected - on.from);
    }
    out[n] = s;
  });
  return out;
};
['conservative', 'standard'].forEach((sens) => {
  const aw = corpus(G.AWAKE, 50, {sensitivity: sens});
  let hours = 0, fpDet = 0, fpAct = 0;
  Object.keys(aw).forEach((n) => {
    hours += aw[n].hours; fpAct += aw[n].act;
    if (n !== 'awake_answers') fpDet += aw[n].det;
    console.log('     %s %s: %d traces, detections %d, pauses %d', sens, n, aw[n].n, aw[n].det, aw[n].act);
  });
  ok(fpAct === 0, sens + ': 0 false-positive pauses on the awake corpus (' + hours.toFixed(0) + ' awake hours)');
  ok(fpDet === 0, sens + ': 0 false-positive detections on natural awake families (' + (fpDet / hours * 100).toFixed(2) + ' per 100 awake hours)');
  const as = corpus(G.ASLEEP, 50, {sensitivity: sens});
  Object.keys(as).forEach((n) => {
    const l = as[n].lat.slice().sort((a, b) => a - b);
    const med = l.length ? l[l.length >> 1] : null;
    console.log('     %s %s: sensitivity %d/%d, pauses %d, onset->detection median %s min (min %s, max %s)', sens, n, as[n].det, as[n].n,
      as[n].act, med === null ? '-' : (med / 60).toFixed(1), l.length ? (l[0] / 60).toFixed(1) : '-', l.length ? (l[l.length - 1] / 60).toFixed(1) : '-');
    ok(as[n].act >= 45, sens + ' ' + n + ': paused in >= 90% of true sleep traces');
  });
});

// 5. personal learning: answered prompts make the wearer's threshold stricter, max 1 bpm a week
let per = null;
for (let d = 0; d < 3; d++) per = S.learn(per, {t: d * 3600, kind: 'answered', hrs: [52, 53], low: 58});
ok(per.adj === 1, 'learning: three false alarms in one week move the threshold by 1 bpm only');
per = S.learn(per, {t: 8 * 86400, kind: 'answered', hrs: [52], low: 57});
ok(per.adj === 2, 'learning: the next week may move it again');
const strict = clone(base); strict.meta.cfg.personalAdj = 8;
ok(S.replay(strict).detected === null, 'a strict personal threshold suppresses detection on a borderline night');

console.log(fails ? 'SLEEPCORE TESTS: ' + fails + ' failed' : 'SLEEPCORE TESTS OK');
process.exit(fails ? 1 : 0);
