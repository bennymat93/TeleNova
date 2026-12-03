'use strict';
// V9.0 (4יד) "Fell asleep" - the pure sleep detector core. No DOM, no clock, no storage, no network: every function
// takes its time as an argument (t = seconds), so the same JSON trace vectors replay byte-for-byte in Node, in the
// browser, and in the Python twin src/plugin.video.nova/resources/lib/sleepcore.py (Kodi). Tests:
// src/qa/web/t_sleepcore.js and src/qa/t_sleepcore.py on src/qa/web/sleep/traces/*.json.
//
// What it is NOT: a medical device. Live states are estimates ("awake / drowsy / probably asleep / asleep (est.)").
// Safety design (owner rule: act ONLY when really asleep):
//   - several agreeing signals held over time, measured against the wearer's own calibration;
//   - hard never-trigger gates (no fresh data, no contact, live content, page hidden, cooldown, outside hours, ...);
//   - a mandatory "Still watching?" prompt that must go unanswered before any action; a prompt that cannot be shown
//     cancels; any doubt cancels (fail-safe).
// Health data never leaves this module except as the caller decides (the log row keeps derived numbers only).
// ES2019, UMD: window.TNSleepCore / require('web/sleepcore.js').
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TNSleepCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const VERSION = 1;
  const EPOCH = 30;
  const HR_MIN = 35, HR_MAX = 200;
  const DEFAULTS = {
    enabled: true, sensitivity: 'conservative', tier: 'C', learning: false,
    delayMin: 15, promptTimeoutS: 90, promptShowS: 5, cooldownMin: 30, action: 'pause',
    activeFrom: 20 * 60, activeTo: 6 * 60, napMode: false, applyLive: false, applyAudio: false,
    minPlayedS: 600, inputQuietS: 600, staleS: 30, hubStaleS: 90, minBattery: 10,
    checkpointsMin: [15, 30, 60], postHours: 4, personalAdj: 0
  };

  // ---- small math, identical in the Python twin ----
  function r3(x) { return Math.floor(x * 1000 + 0.5) / 1000; }
  function sortNum(a) { return a.slice().sort(function (x, y) { return x - y; }); }
  function median(a) {
    if (!a.length) return null;
    const s = sortNum(a), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function sigma(a) {
    const m = median(a);
    if (m === null) return null;
    return 1.4826 * median(a.map(function (x) { return Math.abs(x - m); }));
  }
  function ceil80(n) { return Math.floor((n * 8 + 9) / 10); }
  function mean(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : null; }

  // ---- 1. BLE Heart Rate Measurement (0x2A37) ----
  // bytes: array of 0-255. Returns {hr, contact: true|false|null, energy|null, rr: [ms]} or null when malformed.
  function parse2A37(b) {
    if (!b || b.length < 2) return null;
    const f = b[0];
    let i = 1, hr;
    if (f & 1) { if (b.length < 3) return null; hr = b[1] | (b[2] << 8); i = 3; } else { hr = b[1]; i = 2; }
    const contact = (f & 4) ? !!(f & 2) : null;
    let energy = null;
    if (f & 8) { if (b.length < i + 2) return null; energy = b[i] | (b[i + 1] << 8); i += 2; }
    const rr = [];
    if (f & 16) {
      for (; i + 1 < b.length; i += 2) rr.push(((b[i] | (b[i + 1] << 8)) * 1000 + 512) >> 10);
    }
    return {hr: hr, contact: contact, energy: energy, rr: rr};
  }

  // RR cleaning: 300-2000 ms, less than 20% change from the previous kept beat.
  function cleanRR(rr) {
    const out = [];
    let prev = null;
    for (let i = 0; i < rr.length; i++) {
      const v = rr[i];
      if (v < 300 || v > 2000) continue;
      if (prev !== null && Math.abs(v - prev) / prev >= 0.2) { prev = v; continue; }
      out.push(v); prev = v;
    }
    return out;
  }
  function rmssd(rr) {
    if (rr.length < 2) return null;
    let s = 0;
    for (let i = 1; i < rr.length; i++) { const d = rr[i] - rr[i - 1]; s += d * d; }
    return Math.sqrt(s / (rr.length - 1));
  }

  // ---- 2. calibration ----
  // samples: [[t, hr, rr[], contact, motion]] of ONE posture. First 60 s dropped while HR settles.
  function calibrate(samples) {
    const errors = [];
    if (!samples || !samples.length) return {n: 0, errors: ['empty']};
    const t0 = samples[0][0], tEnd = samples[samples.length - 1][0];
    const hrs = [], rrAll = [], mot = [];
    let n = 0, contactOk = 0;
    for (let k = 0; k < samples.length; k++) {
      const s = samples[k];
      if (s[0] < t0 + 60) continue;
      n++;
      if (s[3] !== false) contactOk++;
      if (s[1] >= HR_MIN && s[1] <= HR_MAX && s[3] !== false) hrs.push(s[1]);
      if (s[2]) for (let j = 0; j < s[2].length; j++) rrAll.push(s[2][j]);
      if (typeof s[4] === 'number') mot.push(s[4]);
    }
    const dur = tEnd - (t0 + 60) + 1;
    const out = {n: n, median: median(hrs), sigma: null, min: null, max: null, rmssd: null, motion: null,
      contact: n ? r3(contactOk / n) : 0, rate: dur > 0 ? r3(n / dur) : 0, lost: dur > 0 ? r3(Math.max(0, 1 - hrs.length / dur)) : 1, errors: errors};
    if (!hrs.length) { errors.push('empty'); return out; }
    out.sigma = r3(sigma(hrs));
    const s2 = sortNum(hrs); out.min = s2[0]; out.max = s2[s2.length - 1];
    const rr = cleanRR(rrAll);
    if (rr.length >= 200) out.rmssd = r3(rmssd(rr));
    if (mot.length) out.motion = median(mot);
    if (out.contact < 0.9) errors.push('contact');
    if (out.rate < 0.8) errors.push('rate');
    if (out.lost >= 0.05) errors.push('lost');
    if (out.sigma > 8) errors.push('sigma_high');
    if (out.sigma < 0.5) errors.push('sigma_low');
    if (out.median < 35 || out.median > 120) errors.push('range');
    return out;
  }
  // calib = {sit, lie, closed, recl?} (each a calibrate() result). closed (lying, eyes closed, awake) is the floor.
  function validateCalibration(c) {
    const errors = [], warnings = [];
    if (!c) return {ok: false, errors: ['missing'], warnings: warnings};
    ['sit', 'lie', 'closed'].forEach(function (k) {
      if (!c[k] || c[k].median === null || c[k].median === undefined) errors.push('missing_' + k);
      else if (c[k].errors && c[k].errors.length) errors.push('bad_' + k);
    });
    if (!errors.length) {
      if (!(c.closed.median <= c.lie.median + 2 && c.lie.median + 2 <= c.sit.median + 4)) warnings.push('order');
    }
    return {ok: !errors.length, errors: errors, warnings: warnings};
  }
  function thresholds(c, sensitivity, adj) {
    const F = c.closed.median, s = c.closed.sigma || 0;
    const cons = sensitivity !== 'standard';
    const low = (cons ? F - Math.max(4, 2 * s) : F - Math.max(3, 1.5 * s)) - (adj || 0);
    return {F: F, sigma: s, low: low, high: F + Math.max(3, s), sit: c.sit.median,
      rmssdF: c.closed.rmssd || null, motionQ: (c.closed.motion === undefined ? null : c.closed.motion)};
  }

  // ---- 3. time helpers ----
  function inHours(min, from, to) {
    if (from === to) return true;
    return from < to ? (min >= from && min < to) : (min >= from || min < to);
  }
  // civil date from days since 1970-01-01 (H. Hinnant), integer only
  function civil(z) {
    z += 719468;
    const era = Math.floor(z / 146097), doe = z - era * 146097;
    const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    const mp = Math.floor((5 * doy + 2) / 153);
    const d = doy - Math.floor((153 * mp + 2) / 5) + 1, m = mp < 10 ? mp + 3 : mp - 9;
    const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
  }
  // the evening a moment belongs to: 00:30 with rollover 6 is still the previous date. tzMin = local offset at ts
  // (the caller passes the offset valid at that instant, which covers DST).
  function night(ts, tzMin, rolloverHour) {
    let local = Math.floor(ts) + (tzMin || 0) * 60;
    const sod = ((local % 86400) + 86400) % 86400;
    if (sod < (rolloverHour === undefined ? 6 : rolloverHour) * 3600) local -= 86400;
    return civil(Math.floor(local / 86400));
  }

  // ---- 4. player timeline ----
  // ring: [[t, key, pos, playing]] every ~10 s, oldest first. Position of the video at moment t.
  function posAt(ring, t) {
    let e = null;
    for (let i = 0; i < ring.length; i++) if (ring[i][0] <= t) e = ring[i]; else break;
    if (!e) return null;
    return {key: e[1], pos: e[2] + (e[3] ? Math.min(t - e[0], 15) : 0)};
  }
  // o: {rule: 'onset'|'owner'|'stop', onsetKey, onsetPos, stopKey, stopPos, delayS, marginS, duration, live}
  // Video positions only, never wall clock. Crossing episodes: the onset episode wins.
  function resume(o) {
    if (o.live) return null;
    const m = o.marginS === undefined ? 300 : o.marginS;
    const stop = o.stopPos || 0, delay = o.delayS || 0;
    const crossing = o.onsetKey !== undefined && o.stopKey !== undefined && o.onsetKey !== o.stopKey;
    let key = crossing ? o.onsetKey : (o.stopKey !== undefined ? o.stopKey : o.onsetKey), pos;
    if (o.rule === 'stop') { key = o.stopKey; pos = stop; } else if (o.rule === 'owner') { key = o.stopKey; pos = stop - delay - m; } else if (crossing || o.onsetPos === null || o.onsetPos === undefined) {
      pos = (o.onsetPos === null || o.onsetPos === undefined) ? stop - delay - m : o.onsetPos - m;
    } else pos = Math.min(stop - delay - m, o.onsetPos - m);
    pos = Math.max(0, pos);
    if (o.duration && pos > o.duration - 30) pos = Math.max(0, o.duration - 30);
    return {key: key === undefined ? null : key, pos: Math.floor(pos), rule: o.rule || 'onset'};
  }

  // ---- 5. the detector ----
  // states: no_data, awake, drowsy, probably_asleep, detected, prompt, asleep, cooldown, ignored
  function make(cfg, calib) {
    const c = {};
    Object.keys(DEFAULTS).forEach(function (k) { c[k] = DEFAULTS[k]; });
    Object.keys(cfg || {}).forEach(function (k) { c[k] = cfg[k]; });
    const val = validateCalibration(calib);
    let tier = c.tier;
    if ((tier === 'A' || tier === 'B') && !(calib && calib.closed && calib.closed.rmssd)) tier = 'C';
    const W = function (n) { return tier === 'C' ? Math.floor(n * 3 / 2) : n; };
    const thrStd = val.ok ? thresholds(calib, c.sensitivity, c.personalAdj) : null;
    const thrNap = val.ok ? thresholds(calib, 'conservative', c.personalAdj) : null;
    const N10 = W(10), N20 = W(20), N6 = W(6);
    const st = {state: 'no_data', since: null, epochs: [], cur: null, lastValidT: null, lastInputT: null,
      candT: null, detT: null, onsetT: null, promptT: null, shownT: null, promptHigh: 0, cooldownUntil: null,
      ignoreUntil: null, nap: false, cps: [], postEnd: null, ctx: {playing: false, live: false, kind: 'movie',
        visible: true, playStart: null, clockMin0: 0, t0: 0, battery: null, remote: false, hubT: null, key: null}};
    const events = [];
    function emit(t, type, extra) {
      const e = {t: t, type: type};
      if (extra) Object.keys(extra).forEach(function (k) { e[k] = extra[k]; });
      events.push(e);
      return e;
    }
    function go(t, s, reason) {
      if (st.state === s) return;
      st.state = s; st.since = t;
      emit(t, 'state', reason ? {state: s, reason: reason} : {state: s});
    }
    function thr() { return (st.nap ? thrNap : thrStd); }
    function minuteOf(t) { const x = st.ctx; return ((x.clockMin0 + Math.floor((t - x.t0) / 60)) % 1440 + 1440) % 1440; }
    function last(n) { return st.epochs.slice(Math.max(0, st.epochs.length - n)); }
    function isLow(e, th) { return e.valid && e.hr <= th.low; }
    function isHigh(e, th) { return e.valid && e.hr >= th.high; }
    function highRun(th) { let n = 0; for (let i = st.epochs.length - 1; i >= 0 && isHigh(st.epochs[i], th); i--) n++; return n; }
    function fresh(t) {
      if (st.lastValidT === null || t - st.lastValidT > c.staleS) return false;
      if (st.ctx.remote && (st.ctx.hubT === null || t - st.ctx.hubT > c.hubStaleS)) return false;
      return true;
    }
    // hard never-trigger gates: returns the first failing reason or null
    function gate(t) {
      const x = st.ctx;
      if (!c.enabled) return 'off';
      if (!val.ok) return 'calibration';
      if (tier === 'delayed') return 'delayed_only';
      if (!fresh(t)) return 'stale';
      if (x.battery !== null && x.battery !== undefined && x.battery < c.minBattery) return 'battery';
      if (!x.playing) return 'not_playing';
      if (x.playStart === null || t - x.playStart < c.minPlayedS) return 'too_soon';
      if (x.live && !c.applyLive) return 'live';
      if ((x.kind === 'radio' || x.kind === 'audio') && !c.applyAudio) return 'audio';
      if (!x.visible) return 'hidden';
      if (st.cooldownUntil !== null && t < st.cooldownUntil) return 'cooldown';
      if (st.ignoreUntil !== null && t < st.ignoreUntil) return 'ignored';
      if (!inHours(minuteOf(t), c.activeFrom, c.activeTo) && !c.napMode) return 'hours';
      const sitHi = thrStd.sit + 25;
      const ex = last(60);
      for (let i = 0; i < ex.length; i++) if (ex[i].valid && ex[i].hr >= sitHi) return 'exercise';
      return null;
    }
    function rmssdWin() {
      let rr = [];
      last(10).forEach(function (e) { rr = rr.concat(e.rr); });
      rr = cleanRR(rr);
      return rr.length >= 30 ? rmssd(rr) : null;
    }
    function slope() {
      const pts = last(N20).filter(function (e) { return e.valid; });
      if (pts.length < 5) return null;
      const mx = mean(pts.map(function (e) { return e.i; })), my = mean(pts.map(function (e) { return e.hr; }));
      let num = 0, den = 0;
      for (let k = 0; k < pts.length; k++) { num += (pts[k].i - mx) * (pts[k].hr - my); den += (pts[k].i - mx) * (pts[k].i - mx); }
      return den ? num / den * 2 : 0;
    }
    // the sleep-candidate conditions: null when all hold
    function candidate(t) {
      const g = gate(t);
      if (g) return g;
      const th = thr(t), w20 = last(N20);
      if (w20.length < N20 || w20.filter(function (e) { return isLow(e, th); }).length < ceil80(N20)) return 'not_low';
      if (last(N6).some(function (e) { return isHigh(e, th); })) return 'high';
      const sl = slope();
      if (sl === null || sl > 0.2) return 'trend';
      const q = st.lastInputT === null ? (st.ctx.playStart === null ? 0 : t - st.ctx.playStart) : t - st.lastInputT;
      if (q < c.inputQuietS) return 'input';
      if (tier === 'A' || tier === 'B') { const r = rmssdWin(); if (r === null || r < 1.15 * th.rmssdF) return 'hrv'; }
      if (tier === 'A' && th.motionQ !== null) {
        if (last(N10).some(function (e) { return e.motion !== null && e.motion > th.motionQ; })) return 'motion';
      }
      return null;
    }
    function holdEpochs() { return W(c.sensitivity === 'standard' && !st.nap ? 10 : 20) + (st.nap ? 10 : 0); }
    function confidence(t) {
      const th = thr(t), w = last(N20);
      const lows = w.filter(function (e) { return isLow(e, th); });
      const frac = w.length ? lows.length / w.length : 0;
      const depth = lows.length ? (th.F - mean(lows.map(function (e) { return e.hr; }))) / Math.max(th.sigma, 0.5) : 0;
      const q = st.lastInputT === null ? (st.ctx.playStart === null ? 0 : t - st.ctx.playStart) : t - st.lastInputT;
      const r = (tier === 'A' || tier === 'B') ? rmssdWin() : null;
      const hrv = r !== null && th.rmssdF && r >= 1.15 * th.rmssdF ? 1 : 0;
      return r3(0.4 * frac + 0.3 * Math.min(1, Math.max(0, depth) / 4) + 0.2 * Math.min(1, q / 1800) + 0.1 * hrv);
    }
    function onsetBack(th) {
      // walk back from the newest epoch through the continuous low run (gaps of at most 2 non-low epochs)
      let on = null, gap = 0;
      for (let i = st.epochs.length - 1; i >= 0; i--) {
        const e = st.epochs[i];
        if (isLow(e, th)) { on = e; gap = 0; } else { if (isHigh(e, th)) break; gap++; if (gap > 2) break; }
      }
      return on ? on.t0 : null;
    }
    function cancel(t, reason, to) {
      emit(t, 'cancel', {from: st.state, reason: reason});
      st.candT = st.detT = st.onsetT = st.promptT = st.shownT = null; st.promptHigh = 0;
      go(t, to || 'awake', reason);
    }
    const ACTIVE = {drowsy: 1, probably_asleep: 1, detected: 1, prompt: 1};

    function onEpoch(t) {
      const th = thr(t), e = st.epochs[st.epochs.length - 1];
      if (!th) { if (st.state === 'no_data' && fresh(t) && e.valid) go(t, 'awake'); return; }
      if (st.state === 'prompt' && isHigh(e, th)) st.promptHigh++;
      if (st.state === 'no_data' || st.state === 'cooldown' || st.state === 'ignored' || st.state === 'asleep') {
        if (st.state === 'asleep') {
          if (highRun(th) >= 6 && !st.woke) { st.woke = true; emit(t, 'woke', {source: 'hr_rise'}); }
        } else if (st.state === 'no_data' && fresh(t) && e.valid) go(t, 'awake');
        return;
      }
      if (ACTIVE[st.state] && highRun(th) >= 3) { cancel(t, 'hr_rise'); return; }
      const w10 = last(N10), lowN = w10.filter(function (x) { return isLow(x, th); }).length;
      if (st.state === 'awake') {
        if (w10.length >= N10 && lowN >= ceil80(N10)) go(t, 'drowsy');
        return;
      }
      if (st.state === 'drowsy') {
        if (lowN < ceil80(N10) / 2) { go(t, 'awake', 'recovered'); return; }
        if (candidate(t) === null) { st.candT = t; go(t, 'probably_asleep'); }
        return;
      }
      if (st.state === 'probably_asleep') {
        const why = candidate(t);
        if (why) { st.candT = null; go(t, 'drowsy', why); return; }
        const h = holdEpochs();
        if (t - st.candT >= h * EPOCH) {
          const hw = last(h), lowH = hw.filter(function (x) { return isLow(x, th); }).length;
          if (lowH * 100 >= 85 * hw.length) {
            st.detT = t; st.onsetT = onsetBack(th);
            go(t, 'detected');
            emit(t, 'detected', {onset_t: st.onsetT, onset_age: st.onsetT === null ? null : t - st.onsetT,
              conf: confidence(t), tier: tier, nap: st.nap, low: r3(th.low), F: th.F});
          }
        }
      }
    }
    function onTime(t) {
      if (st.state !== 'no_data' && st.state !== 'asleep' && !fresh(t)) {
        if (ACTIVE[st.state]) cancel(t, 'no_data', 'no_data'); else go(t, 'no_data', 'stale');
        return;
      }
      if (st.state === 'cooldown' && t >= st.cooldownUntil) go(t, 'awake', 'cooldown_end');
      if (st.state === 'ignored' && t >= st.ignoreUntil) go(t, 'awake', 'ignore_end');
      if (st.state === 'detected' || st.state === 'probably_asleep' || st.state === 'prompt') {
        const g = gate(t);
        if (g && !(g === 'cooldown')) { cancel(t, g); return; }
      }
      if (st.state === 'detected' && t - st.detT >= c.delayMin * 60) {
        if (c.learning) {
          emit(t, 'would_pause', {pos_t: t});
          startPost(t, 'learning');
        } else {
          st.promptT = t; st.promptHigh = 0; go(t, 'prompt');
          emit(t, 'prompt_request', {timeout: c.promptTimeoutS});
        }
        return;
      }
      if (st.state === 'prompt') {
        if (st.shownT === null) { if (t - st.promptT >= c.promptShowS) cancel(t, 'not_shown'); return; }
        if (t - st.shownT >= c.promptTimeoutS) {
          if (st.promptHigh > 1) { cancel(t, 'hr_rise'); return; }
          emit(t, 'act', {action: c.action, conf: confidence(t), onset_t: st.onsetT, detected_t: st.detT});
          startPost(t, c.action);
        }
        return;
      }
      if (st.state === 'asleep') {
        while (st.cps.length && t >= st.detT + st.cps[0] * 60) {
          const off = st.cps.shift(), e = st.epochs[st.epochs.length - 1], th = thr(t);
          const s = !fresh(t) || !e || !e.valid ? 'no_data' : isLow(e, th) ? 'asleep_est' : isHigh(e, th) ? 'awake' : 'unsure';
          emit(t, 'checkpoint', {offset_min: off, state: s, hr: e && e.valid ? e.hr : null});
        }
        if (t >= st.postEnd) { emit(t, 'ended', {}); st.candT = st.detT = st.onsetT = null; go(t, fresh(t) ? 'awake' : 'no_data', 'post_end'); }
      }
    }
    function startPost(t, action) {
      st.cps = c.checkpointsMin.slice(); st.woke = false; st.postEnd = st.detT + c.postHours * 3600; st.action = action;
      go(t, 'asleep');
    }
    function closeTo(t, idx) {
      let closed = false;
      while (st.cur && st.cur.i < idx) {
        const k = st.cur, hrs = k.hrs;
        const valid = hrs.length >= 15 && k.bad * 2 <= k.n;
        st.epochs.push({i: k.i, t0: k.i * EPOCH, hr: valid ? median(hrs) : null, valid: valid, rr: k.rr,
          motion: k.motion});
        if (st.epochs.length > 240) st.epochs.shift();
        st.cur = {i: k.i + 1, hrs: [], rr: [], n: 0, bad: 0, motion: null};
        closed = true;
      }
      if (closed) onEpoch(t);
    }
    function feed(s) {
      // s = [t, hr, rr[], contact, motion]
      const t = s[0], idx = Math.floor(t / EPOCH);
      if (!st.cur) st.cur = {i: idx, hrs: [], rr: [], n: 0, bad: 0, motion: null};
      closeTo(t, idx);
      const k = st.cur;
      k.n++;
      const ok = s[1] >= HR_MIN && s[1] <= HR_MAX && s[3] !== false;
      if (s[3] === false) k.bad++;
      if (ok) { k.hrs.push(s[1]); st.lastValidT = t; }
      if (s[2]) for (let j = 0; j < s[2].length; j++) k.rr.push(s[2][j]);
      if (typeof s[4] === 'number') k.motion = (k.motion || 0) + s[4];
      if (s[3] === false && ACTIVE[st.state]) cancel(t, 'contact', 'no_data');
    }
    function tick(t) {
      if (st.cur) closeTo(t, Math.floor(t / EPOCH));
      onTime(t);
      return st.state;
    }
    function input(t) {
      st.lastInputT = t;
      if (st.state === 'prompt' && st.shownT !== null) {
        const hrs = st.epochs.filter(function (e) { return e.valid && e.t0 >= (st.onsetT === null ? st.detT : st.onsetT); })
          .map(function (e) { return e.hr; });
        emit(t, 'answered', {hrs: hrs, low: r3(thr(t).low)});
        st.candT = st.detT = st.onsetT = st.promptT = st.shownT = null;
        st.cooldownUntil = t + c.cooldownMin * 60;
        go(t, 'cooldown', 'answered');
      } else if (ACTIVE[st.state]) cancel(t, 'input');
      else if (st.state === 'asleep' && !st.woke) { st.woke = true; emit(t, 'woke', {source: 'input'}); }
    }
    function promptShown(t, ok) {
      if (st.state !== 'prompt') return;
      if (!ok) { cancel(t, 'not_shown'); return; }
      st.shownT = t; emit(t, 'prompt_shown', {});
    }
    // "someone else is watching, ignore tonight" - until the given moment (the caller computes the rollover)
    function ignoreUntil(t, until) {
      st.ignoreUntil = until;
      if (ACTIVE[st.state]) cancel(t, 'ignored', 'ignored'); else go(t, 'ignored');
    }
    function setCtx(t, p) {
      const x = st.ctx;
      if (p.key !== undefined && x.key !== null && p.key !== x.key && ACTIVE[st.state]) cancel(t, 'content_changed');
      if (p.playing === false && x.playing && ACTIVE[st.state]) cancel(t, 'user_paused');
      Object.keys(p).forEach(function (k) { x[k] = p[k]; });
      if (p.playing === true && x.playStart === null) x.playStart = t;
      if (p.playing === false) x.playStart = null;
      if (p.minute !== undefined) { x.clockMin0 = p.minute; x.t0 = t; }
      if (p.hub) x.hubT = t;
      st.nap = !inHours(minuteOf(t), c.activeFrom, c.activeTo) && !!c.napMode;
    }
    return {feed: feed, tick: tick, input: input, promptShown: promptShown, setCtx: setCtx, ignoreUntil: ignoreUntil,
      events: events, tier: tier, calibration: val,
      state: function () { return st.state; },
      threshold: function () { return thrStd ? {F: thrStd.F, low: r3(thrStd.low), high: r3(thrStd.high)} : null; }};
  }

  // ---- 6. replay a trace (tests, simulator, Python parity) ----
  // trace: {meta: {cfg, calib, viewer: 'awake'|'asleep', answerS, t0, t1, ctx: [[t, {...}]]},
  //         samples: [[t,hr,rr,contact,motion]], inputs: [t]}
  function replay(trace) {
    const m = trace.meta, d = make(m.cfg, m.calib);
    const smp = {}, inp = {}, ctx = {};
    trace.samples.forEach(function (s) { smp[s[0]] = s; });
    (trace.inputs || []).forEach(function (t) { inp[t] = 1; });
    (m.ctx || []).forEach(function (c) { (ctx[c[0]] = ctx[c[0]] || []).push(c[1]); });
    const t0 = m.t0 || 0, t1 = m.t1 || (trace.samples.length ? trace.samples[trace.samples.length - 1][0] : 0);
    let answerAt = null, seen = 0;
    for (let t = t0; t <= t1; t++) {
      if (ctx[t]) ctx[t].forEach(function (p) { d.setCtx(t, p); });
      if (inp[t] || answerAt === t) { d.input(t); if (answerAt === t) answerAt = null; }
      if (smp[t]) d.feed(smp[t]);
      d.tick(t);
      for (; seen < d.events.length; seen++) {
        const e = d.events[seen];
        if (e.type === 'prompt_request') {
          d.promptShown(t, m.promptVisible !== false);
          if (m.viewer !== 'asleep') answerAt = t + (m.answerS || 4);
        }
      }
    }
    const ev = d.events, first = function (ty) { for (let i = 0; i < ev.length; i++) if (ev[i].type === ty) return ev[i]; return null; };
    const det = first('detected'), act = first('act');
    return {events: ev, detected: det ? det.t : null, acted: act ? act.t : null, action: act ? act.action : null,
      answered: ev.filter(function (e) { return e.type === 'answered'; }).length, tier: d.tier};
  }

  // ---- 7. log row ----
  // info: {id, profile, app_version, ts, tz, rollover, device:{}, content:{}, ev:{detected, act, answered, cancel,
  //        checkpoints[], woke}, ring, delayS, marginS, rule, feedback}. Derived numbers only, never raw HR streams.
  function pick(o, keys) { const r = {}; keys.forEach(function (k) { r[k] = (o && o[k] !== undefined) ? o[k] : null; }); return r; }
  function buildRow(info) {
    const ev = info.ev || {}, det = ev.detected || null, act = ev.act || null, ring = info.ring || [];
    const onsetAt = det && det.onset_t !== null && det.onset_t !== undefined ? posAt(ring, det.onset_t) : null;
    const detAt = det ? posAt(ring, det.t) : null;
    const actAt = act ? posAt(ring, act.t) : null;
    const content = pick(info.content, ['key', 'title', 'show', 'season', 'episode', 'episode_title', 'source', 'live', 'duration', 'session_start']);
    const prompt = ev.answered ? {shown_at: ev.answered.shown_t === undefined ? null : ev.answered.shown_t, result: 'answered'}
      : act ? {shown_at: act.t - (info.promptTimeoutS || 90), result: 'unanswered'}
        : ev.cancel && ev.cancel.reason === 'not_shown' ? {shown_at: null, result: 'not_shown'} : null;
    const res = (onsetAt || actAt) ? resume({rule: info.rule || 'onset', onsetKey: onsetAt ? onsetAt.key : undefined,
      onsetPos: onsetAt ? onsetAt.pos : null, stopKey: actAt ? actAt.key : (onsetAt ? onsetAt.key : undefined),
      stopPos: actAt ? actAt.pos : (detAt ? detAt.pos : 0), delayS: info.delayS || 0, marginS: info.marginS,
      duration: content.duration, live: content.live}) : null;
    const tsRef = det ? det.t : (info.ts || 0);
    return {
      v: VERSION, id: info.id || null, profile: info.profile || null, app_version: info.app_version || null,
      night: night((info.epoch0 || 0) + tsRef, info.tz || 0, info.rollover === undefined ? 6 : info.rollover),
      ts: info.ts || null, deleted: false,
      device: pick(info.device, ['name', 'id', 'type', 'tier', 'battery', 'method', 'hub', 'platform']),
      content: content,
      timeline: {
        onset_est: det ? {clock: det.onset_t, key: onsetAt ? onsetAt.key : null, pos: onsetAt ? onsetAt.pos : null} : null,
        detected_at: det ? {clock: det.t, pos: detAt ? detAt.pos : null} : null,
        prompt: prompt,
        action: act ? {type: act.action === 'pause' ? 'paused' : act.action === 'stop' ? 'stopped' : act.action === 'mark' ? 'marked' : act.action, clock: act.t, pos: actAt ? actAt.pos : null}
          : ev.would ? {type: 'learning', clock: ev.would.t, pos: null} : {type: 'none', clock: null, pos: null},
        cancel_reason: ev.cancel ? ev.cancel.reason : null
      },
      physiology: det ? {F: det.F, threshold: det.low, confidence: det.conf, tier: det.tier, nap: !!det.nap} : null,
      checkpoints: (ev.checkpoints || []).map(function (c) { return {offset_min: c.offset_min, clock: c.t, state: c.state, source: 'live'}; }),
      wake: ev.woke ? {clock: ev.woke.t, source: ev.woke.source} : null,
      derived: {
        slept_through_s: onsetAt && actAt && onsetAt.key === actAt.key ? Math.max(0, actAt.pos - onsetAt.pos) : null,
        detect_latency_s: det && det.onset_t !== null ? det.t - det.onset_t : null,
        resume: res
      },
      feedback: pick(info.feedback, ['label', 'false_alarm'])
    };
  }

  // ---- 8. personal learning from "still watching?" answers ----
  // personal: {adj, moves: [[t, delta]]}. An answered prompt = an awake viewer crossed the thresholds: lower the
  // personal low threshold (harder to trigger). A confirmed sleep relaxes a past adjustment slowly. Every move is
  // capped so the total stays within 1 bpm per rolling week and adj stays within 0..8 bpm.
  function learn(personal, o) {
    const p = {adj: (personal && personal.adj) || 0, moves: ((personal && personal.moves) || []).slice()};
    const week = o.t - 7 * 86400;
    p.moves = p.moves.filter(function (m) { return m[0] > week - 60 * 86400; });
    let used = 0;
    p.moves.forEach(function (m) { if (m[0] > week) used += Math.abs(m[1]); });
    const budget = Math.max(0, 1 - used);
    let d = 0;
    if (o.kind === 'answered' || o.kind === 'awake_feedback') {
      const mh = median(o.hrs || []);
      const need = mh === null ? 0.5 : Math.max(0.5, o.low - mh + 1);
      d = Math.min(budget, need, 8 - p.adj);
    } else if (o.kind === 'confirmed' && p.adj > 0) {
      d = -Math.min(budget, 0.25, p.adj);
    }
    d = r3(d);
    if (d !== 0) { p.adj = r3(p.adj + d); p.moves.push([o.t, d]); }
    return p;
  }

  // ---- 9. accuracy screen ----
  // rows: log rows (buildRow). Feedback labels make precision; prompts answered are caught false alarms.
  function accuracy(rows) {
    let det = 0, prompts = 0, answered = 0, acted = 0, fbAsleep = 0, fbAwake = 0, learning = 0, notShown = 0;
    const lat = [];
    (rows || []).forEach(function (r) {
      if (r.deleted) return;
      const tl = r.timeline || {};
      if (tl.detected_at) det++;
      if (tl.prompt) { if (tl.prompt.result === 'not_shown') notShown++; else prompts++; if (tl.prompt.result === 'answered') answered++; }
      const a = tl.action && tl.action.type;
      if (a === 'learning') learning++;
      else if (a && a !== 'none') {
        acted++;
        const lb = r.feedback && r.feedback.label;
        if (lb === 'asleep') fbAsleep++; else if (lb === 'awake') fbAwake++;
      }
      if (r.derived && r.derived.detect_latency_s !== null && r.derived.detect_latency_s !== undefined) lat.push(r.derived.detect_latency_s);
    });
    return {detections: det, prompts: prompts, answered: answered, not_shown: notShown, acted: acted, learning: learning,
      labelled_asleep: fbAsleep, labelled_awake: fbAwake,
      precision: fbAsleep + fbAwake ? r3(fbAsleep / (fbAsleep + fbAwake)) : null,
      false_alarm_rate: prompts ? r3(answered / prompts) : null,
      median_latency_s: median(lat)};
  }

  return {VERSION: VERSION, DEFAULTS: DEFAULTS, EPOCH: EPOCH, r3: r3, median: median, sigma: sigma,
    parse2A37: parse2A37, cleanRR: cleanRR, rmssd: rmssd, calibrate: calibrate, validateCalibration: validateCalibration,
    thresholds: thresholds, inHours: inHours, night: night, posAt: posAt, resume: resume, make: make, replay: replay,
    buildRow: buildRow, learn: learn, accuracy: accuracy};
});
