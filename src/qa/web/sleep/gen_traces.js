'use strict';
// V9.0 sleep traces: a seeded synthetic generator (no real health data in git - recorded traces stay local).
//   node src/qa/web/sleep/gen_traces.js          rewrite src/qa/web/sleep/traces/*.json (events from web/sleepcore.js)
//   require('./gen_traces.js').family(name, seed) one in-memory trace for the corpus tests in t_sleepcore.js
// Trace format: {name, family, expect:{detect, act}, meta:{cfg, calib, viewer, t0, t1, ctx:[[t,{...}]]},
//                samples:[[t, hr, rr[], contact, motion]], inputs:[t], labels:[{from, to, state}], events:[...]}
const fs = require('fs');
const path = require('path');
const core = require(path.join(__dirname, '..', '..', '..', '..', 'web', 'sleepcore.js'));

// the reference wearer: sitting 72, lying 66, lying eyes closed (awake floor) 62 (sigma 2, RMSSD 40 ms)
const CALIB = {
  sit: {median: 72, sigma: 2.5, rmssd: 30, motion: 0, errors: []},
  lie: {median: 66, sigma: 2, rmssd: 35, motion: 0, errors: []},
  closed: {median: 62, sigma: 2, rmssd: 40, motion: 0, errors: []}
};

function rng(seed) {
  let a = seed >>> 0;
  const u = function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  u.n = function () { return Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u()); };
  return u;
}

// curve(min) -> mean HR; noise sd per sample; rrJit: RR variability (ms) or 0 for no RR
function series(r, minutes, curve, sd, rrJit, opts) {
  opts = opts || {};
  const out = [];
  let drift = 0;
  for (let t = 0; t < minutes * 60; t++) {
    if (opts.gap && t >= opts.gap[0] * 60 && t < opts.gap[1] * 60) continue;
    drift = drift * 0.97 + r.n() * 0.25;
    let hr = curve(t / 60) + drift + r.n() * sd;
    if (opts.spikes && r() < opts.spikes) hr += (r() < 0.5 ? -1 : 1) * (20 + r() * 40);
    hr = Math.round(hr);
    let contact = true;
    if (opts.noContact && t >= opts.noContact[0] * 60 && t < opts.noContact[1] * 60) contact = false;
    const rr = [];
    if (rrJit) {
      const jit = typeof rrJit === 'function' ? rrJit(t / 60) : rrJit;
      rr.push(Math.round(60000 / Math.max(hr, 35) + r.n() * jit));
    }
    // short form [t, hr] when there is no RR, contact is fine and no motion (keeps the files small)
    out.push(rr.length || !contact ? [t, hr, rr, contact] : [t, hr]);
  }
  return out;
}
const drop = function (a, b, from, to) { // HR from `from` to `to` between minutes a..b, exponential-ish
  return function (m) { if (m <= a) return from; if (m >= b) return to; const x = (m - a) / (b - a); return to + (from - to) * Math.exp(-4 * x) * (1 - x) ; };
};
function inputsEvery(r, minutes, every, until) {
  const out = [];
  for (let t = 60 + Math.floor(r() * every * 60); t < Math.min(minutes, until || minutes) * 60; t += Math.floor(every * 60 * (0.6 + r() * 0.8))) out.push(t);
  return out;
}

// every family: (seed) -> trace. clock = local minute at t=0.
const FAM = {
  awake_couch: function (s) { const r = rng(s); return {mins: 90, clock: 22 * 60, viewer: 'awake', expect: {detect: false, act: false},
    samples: series(r, 90, function () { return 71; }, 2.5, 0), inputs: inputsEvery(r, 90, 7), label: 'awake'}; },
  lying_awake_relaxed: function (s) { const r = rng(s); return {mins: 90, clock: 23 * 60, viewer: 'awake', expect: {detect: false, act: false},
    samples: series(r, 90, function (m) { return 62.5 - m / 60; }, 1.5, 0), inputs: [120, 600], label: 'awake'}; },
  eyes_closed_awake: function (s) { const r = rng(s); return {mins: 60, clock: 23 * 60 + 30, viewer: 'awake', expect: {detect: false, act: false},
    samples: series(r, 60, function () { return 62; }, 2, 0), inputs: [60], label: 'awake'}; },
  beta_blocker_flat: function (s) { const r = rng(s); return {mins: 90, clock: 22 * 60, viewer: 'awake', expect: {detect: false, act: false},
    samples: series(r, 90, function () { return 60; }, 0.6, 0), inputs: [90], label: 'awake'}; },
  meal_drift: function (s) { const r = rng(s); return {mins: 120, clock: 21 * 60, viewer: 'awake', expect: {detect: false, act: false},
    samples: series(r, 120, function (m) { return 67 - m / 30; }, 2, 0), inputs: [300, 2400], label: 'awake'}; },
  artefacts: function (s) { const r = rng(s); return {mins: 90, clock: 23 * 60, viewer: 'awake', expect: {detect: false, act: false},
    samples: series(r, 90, function () { return 63; }, 2, 0, {spikes: 0.05}), inputs: [100], label: 'awake'}; },
  post_exercise: function (s) { const r = rng(s); return {mins: 45, clock: 22 * 60, viewer: 'awake', expect: {detect: false, act: false},
    samples: series(r, 45, function (m) { return m < 6 ? 105 : 63 + 42 * Math.exp(-(m - 6) * 1.5); }, 2, 0), inputs: [30], label: 'awake'}; },
  falling_asleep: function (s) { const r = rng(s); return {mins: 100, clock: 23 * 60, viewer: 'asleep', expect: {detect: true, act: true},
    samples: series(r, 100, drop(20, 35, 64, 54), 1.5, 0), inputs: [300, 720], label: 'onset', onset: 25 * 60}; },
  falling_asleep_rr: function (s) { const r = rng(s); return {mins: 100, clock: 23 * 60, viewer: 'asleep', tier: 'B', expect: {detect: true, act: true},
    samples: series(r, 100, drop(20, 35, 64, 54), 1.5, function (m) { return m < 25 ? 25 : 60; }), inputs: [300, 720], label: 'onset', onset: 25 * 60}; },
  nap: function (s) { const r = rng(s); return {mins: 110, clock: 15 * 60, viewer: 'asleep', nap: true, expect: {detect: true, act: true},
    samples: series(r, 110, drop(15, 30, 64, 53), 1.5, 0), inputs: [200], label: 'onset', onset: 20 * 60}; },
  nap_off: function (s) { const t = FAM.nap(s); t.nap = false; t.expect = {detect: false, act: false}; return t; },
  sensor_loss: function (s) { const r = rng(s); return {mins: 75, clock: 23 * 60, viewer: 'asleep', expect: {detect: true, act: false},
    samples: series(r, 75, drop(20, 35, 64, 54), 1.5, 0, {noContact: [44, 47]}), inputs: [300, 720], label: 'onset', onset: 25 * 60}; },
  stale_data: function (s) { const r = rng(s); return {mins: 100, clock: 23 * 60, viewer: 'asleep', expect: {detect: true, act: false},
    samples: series(r, 100, drop(20, 35, 64, 54), 1.5, 0, {gap: [60, 100]}), inputs: [300, 720], label: 'onset', onset: 25 * 60}; },
  live_content: function (s) { const r = rng(s); return {mins: 100, clock: 23 * 60, viewer: 'asleep', live: true, expect: {detect: false, act: false},
    samples: series(r, 100, drop(20, 35, 64, 54), 1.5, 0), inputs: [300, 720], label: 'onset', onset: 25 * 60}; },
  awake_answers: function (s) { const r = rng(s); return {mins: 100, clock: 23 * 60, viewer: 'awake', expect: {detect: true, act: false},
    samples: series(r, 100, drop(20, 35, 64, 54), 1.5, 0), inputs: [300, 720], label: 'awake'}; },
  hidden_page: function (s) { const r = rng(s); return {mins: 100, clock: 23 * 60, viewer: 'asleep', promptVisible: false, expect: {detect: true, act: false},
    samples: series(r, 100, drop(20, 35, 64, 54), 1.5, 0), inputs: [300, 720], label: 'onset', onset: 25 * 60}; }
};
const AWAKE = ['awake_couch', 'lying_awake_relaxed', 'eyes_closed_awake', 'beta_blocker_flat', 'meal_drift', 'artefacts', 'post_exercise', 'awake_answers'];
const ASLEEP = ['falling_asleep', 'falling_asleep_rr', 'nap'];

function family(name, seed, cfgOver) {
  const f = FAM[name](seed);
  const cfg = {sensitivity: 'conservative', tier: f.tier || 'C', delayMin: 15, promptTimeoutS: 90, napMode: !!f.nap};
  Object.keys(cfgOver || {}).forEach(function (k) { cfg[k] = cfgOver[k]; });
  return {name: name + '_' + seed, family: name, expect: f.expect,
    meta: {cfg: cfg, calib: CALIB, viewer: f.viewer, answerS: 4, promptVisible: f.promptVisible !== false, t0: 0, t1: f.mins * 60 - 1,
      ctx: [[0, {playing: true, key: 'ep1', minute: f.clock, visible: true, live: !!f.live, kind: f.live ? 'live' : 'series'}]]},
    samples: f.samples, inputs: f.inputs,
    labels: f.onset ? [{from: 0, to: f.onset, state: 'awake'}, {from: f.onset, to: f.mins * 60, state: 'asleep'}] : [{from: 0, to: f.mins * 60, state: 'awake'}]};
}

const FILES = ['awake_couch', 'lying_awake_relaxed', 'falling_asleep', 'falling_asleep_rr', 'nap', 'nap_off', 'sensor_loss',
  'stale_data', 'live_content', 'awake_answers', 'post_exercise', 'hidden_page'];

function write() {
  const dir = path.join(__dirname, 'traces');
  fs.mkdirSync(dir, {recursive: true});
  FILES.forEach(function (n) {
    const tr = family(n, 7);
    tr.name = n;
    tr.events = core.replay(tr).events;
    // compact: one sample per line keeps the diff readable
    const head = JSON.stringify(Object.assign({}, tr, {samples: '@S', events: '@E'}));
    const txt = head.replace('"@S"', '[\n' + tr.samples.map(function (s) { return JSON.stringify(s); }).join(',\n') + '\n]')
      .replace('"@E"', '[\n' + tr.events.map(function (e) { return JSON.stringify(e); }).join(',\n') + '\n]');
    fs.writeFileSync(path.join(dir, n + '.json'), txt + '\n');
  });
  fs.writeFileSync(path.join(dir, 'unit_vectors.json'), JSON.stringify({unit: unitCases()}, null, 1) + '\n');
  console.log('wrote ' + FILES.length + ' traces + unit_vectors.json');
}

// unit vectors: {fn, args, out} - out computed by web/sleepcore.js, replayed by the Python twin
function eventsOf(tr) {
  const ev = core.replay(tr).events, f = function (ty) { return ev.filter(function (e) { return e.type === ty; }); };
  return {detected: f('detected')[0], act: f('act')[0], answered: f('answered')[0], cancel: f('cancel')[0],
    checkpoints: f('checkpoint'), woke: f('woke')[0], would: f('would_pause')[0]};
}
function unitCases() {
  const C = [];
  const add = function (fn, args) { C.push({fn: fn, args: args, out: core[fn].apply(null, JSON.parse(JSON.stringify(args)))}); };
  [[0x00, 72], [0x01, 0x48, 0x01], [0x16, 60, 0x00, 0x04, 0x00, 0x04], [0x04, 60], [0x06, 61], [0x18, 60, 10, 0, 0, 4],
    [0x01, 60], [0x10, 55, 0x9A, 0x03, 0x33, 0x04, 0x01]].forEach(function (b) { add('parse2A37', [b]); });
  const r = rng(11);
  const post = function (hr, sd, opts) { return series(r, 5, function () { return hr; }, sd, 40, opts).map(function (x) { return x.length > 2 ? x : [x[0], x[1], [], true]; }); };
  add('calibrate', [post(62, 2)]);
  add('calibrate', [post(66, 2, {noContact: [2, 3]})]);
  add('calibrate', [post(60, 0, {})]);
  add('calibrate', [post(70, 2, {gap: [2, 2.5]})]);
  add('calibrate', [[]]);
  add('validateCalibration', [CALIB]);
  add('validateCalibration', [{sit: CALIB.sit, lie: CALIB.lie, closed: {median: 70, sigma: 2, errors: []}}]);
  add('validateCalibration', [{sit: CALIB.sit, lie: {median: 66, sigma: 2, errors: ['contact']}}]);
  add('validateCalibration', [null]);
  add('thresholds', [CALIB, 'conservative', 0]);
  add('thresholds', [CALIB, 'standard', 1.5]);
  add('cleanRR', [[250, 800, 810, 1200, 820, 830, 2100, 840]]);
  add('rmssd', [[800, 820, 790, 850]]);
  [[0, 20 * 60, 6 * 60], [23 * 60, 20 * 60, 6 * 60], [6 * 60, 20 * 60, 6 * 60], [12 * 60, 9 * 60, 17 * 60], [5, 5, 5]]
    .forEach(function (a) { add('inHours', a); });
  [[1733270400, 120, 6], [1733270400 + 5 * 3600, 120, 6], [1733270400 - 3600, 0, 6], [1711846800, 180, 6], [951782400 + 3 * 3600, 0, 6], [0, -300, 0]]
    .forEach(function (a) { add('night', a); });
  const ring = [];
  for (let t = 0; t <= 9000; t += 10) ring.push(t < 4000 ? [t, 'ep1', 100 + t, true] : [t, 'ep2', t - 4000, t < 8000]);
  [[ring, -5], [ring, 1234], [ring, 4005], [ring, 8500]].forEach(function (a) { add('posAt', a); });
  [{rule: 'onset', onsetKey: 'a', onsetPos: 1500, stopKey: 'a', stopPos: 3000, delayS: 900, marginS: 300},
    {rule: 'onset', onsetKey: 'a', onsetPos: 2500, stopKey: 'a', stopPos: 3000, delayS: 900, marginS: 300},
    {rule: 'onset', onsetKey: 'a', onsetPos: 2000, stopKey: 'b', stopPos: 400, delayS: 900},
    {rule: 'onset', onsetKey: 'a', onsetPos: 100, stopKey: 'a', stopPos: 900, delayS: 900, marginS: 300},
    {rule: 'owner', onsetKey: 'a', onsetPos: 1500, stopKey: 'a', stopPos: 3000, delayS: 900, marginS: 300},
    {rule: 'stop', stopKey: 'a', stopPos: 3000},
    {rule: 'onset', onsetKey: 'a', onsetPos: 5990, stopKey: 'a', stopPos: 6000, delayS: 0, marginS: 0, duration: 6000},
    {rule: 'onset', onsetKey: 'a', onsetPos: 100, live: true}].forEach(function (o) { add('resume', [o]); });
  let p = null;
  [{t: 1000, kind: 'answered', hrs: [56, 57, 55], low: 58}, {t: 2000, kind: 'answered', hrs: [57], low: 57.5},
    {t: 9 * 86400, kind: 'answered', hrs: [], low: 58}, {t: 20 * 86400, kind: 'confirmed'}, {t: 20 * 86400 + 5, kind: 'confirmed'}]
    .forEach(function (o) { add('learn', [p, o]); p = C[C.length - 1].out; });
  add('learn', [{adj: 7.8, moves: []}, {t: 5, kind: 'awake_feedback', hrs: [40], low: 58}]);
  const rows = [];
  ['falling_asleep', 'awake_answers', 'hidden_page', 'stale_data'].forEach(function (n, i) {
    const ev = eventsOf(family(n, 7));
    if (ev.answered) ev.answered.shown_t = ev.answered.t - 4;
    const info = {id: 'row' + i, profile: 'p1', app_version: '9.0.0', ts: 5000 + i, tz: 120, epoch0: 1733262000, ring: ring,
      delayS: 900, marginS: 300, device: {name: 'Band', tier: 'C', method: 'web_bluetooth'},
      content: {key: 'ep1', title: 'Show', season: 1, episode: 2, duration: 3000 + i * 3000}, ev: ev,
      feedback: i === 0 ? {label: 'asleep'} : null};
    add('buildRow', [info]);
    rows.push(C[C.length - 1].out);
  });
  rows.push({deleted: true, timeline: {detected_at: {clock: 1}}});
  add('accuracy', [rows]);
  add('accuracy', [[]]);
  return C;
}

module.exports = {family: family, FAM: FAM, AWAKE: AWAKE, ASLEEP: ASLEEP, FILES: FILES, CALIB: CALIB, rng: rng, series: series};
if (require.main === module) write();
