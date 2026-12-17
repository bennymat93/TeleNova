'use strict';
// node src/qa/web/t_sleep.js - V9.0 (4יד) web/sleep.js: 2A37 parsing, calibration + validation, thresholds, every
// detector transition and reset, onset back-dating, resume math, night rollover, rows / summaries / accuracy, personal
// learning bounds, hub messages (no heart rate), the synthetic replay release gate (0 wrong pauses while awake), the
// player adapter with a fake DOM (prompt shown, input cancels, timeout pauses, learning mode never pauses), the Worker
// /sleep mailbox, and the hooks in web/player.js / web/app.js. No network. Ends with "t_sleep OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const Z = require(path.join(WEB, 'sleep.js'));
const C = Z.core;
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

(async () => {
  // 1. 2A37
  eq(C.parseHR([0x00, 72]), {hr: 72, contact: null, rr: [], energy: null}, 'uint8, contact unsupported');
  eq(C.parseHR([0x01, 0x2c, 0x01]).hr, 300, 'uint16');
  eq(C.parseHR([0x06, 60]).contact, true, 'contact detected');
  eq(C.parseHR([0x04, 60]).contact, false, 'contact supported, not detected');
  eq(C.parseHR([0x18, 60, 0x10, 0x00, 0x00, 0x04]), {hr: 60, contact: null, rr: [1000], energy: 16}, 'energy + RR in 1/1024 s');
  const dv = new DataView(new Uint8Array([0x10, 55, 0x00, 0x04, 0x00, 0x04]).buffer);
  eq(C.parseHR(dv).rr, [1000, 1000], 'DataView, two RR');
  eq(C.parseHR([0x01, 5]), null, 'short uint16 -> null');
  eq(C.cleanRR([1000, 1010, 1500, 1490, 100, 900]), [1000, 1010, 1490, 900], 'RR clean-up');

  // 2. calibration
  const mk = (base, sd, n0, o) => { const r = C.rng(5); const a = []; for (let i = 0; i < n0; i++) a.push(Object.assign({t: 1e12 + i * 1000, hr: Math.round(base + (r() - 0.5) * sd * 3), contact: true, rr: []}, o || {})); return a; };
  const good = C.calibPosture(mk(62, 2, 300));
  ok(good.ok && Math.abs(good.med - 62) <= 1, 'a good posture is valid');
  ok(C.calibPosture(mk(62, 0, 300)).errors.indexOf('cal_bad_frozen') >= 0, 'frozen HR rejected');
  ok(C.calibPosture(mk(62, 12, 300)).errors.indexOf('cal_bad_sd') >= 0, 'unsteady HR rejected');
  ok(C.calibPosture(mk(62, 2, 300, {contact: false})).errors.indexOf('cal_bad_contact') >= 0, 'no contact rejected');
  ok(C.calibPosture(mk(62, 2, 300).filter((s, i) => i % 3 === 0)).errors.indexOf('cal_bad_rate') >= 0, 'low rate rejected');
  ok(C.calibPosture(mk(140, 2, 300)).errors.indexOf('cal_bad_range') >= 0, 'out of range rejected');
  const cal = C.synCalib(3), sum = C.calibSummary(cal);
  ok(sum.ok && !sum.warnings.length, 'synthetic calibration ok');
  const bad = JSON.parse(JSON.stringify(cal)); bad.postures.closed[0].med = 80;
  ok(C.calibSummary(bad).warnings.indexOf('cal_bad_order') >= 0, 'ordering warning');
  ok(!C.calibSummary({postures: {sit: cal.postures.sit}}).ok, 'missing postures = not ok');

  // 3. thresholds
  const th = C.thresholds(sum, 'conservative', 0), ts = C.thresholds(sum, 'standard', 0), to = C.thresholds(sum, 'conservative', 2);
  ok(th.low < ts.low && to.low === th.low - 2, 'conservative stricter; learning offset only stricter');
  ok(C.thresholds(sum, 'conservative', -5).low === th.low, 'a negative offset is ignored');
  eq(C.thresholds(null), null, 'no calibration, no thresholds');

  // 4. detector transitions
  const t0 = new Date(2026, 0, 5, 23, 0).getTime();
  let quietS = 99999;
  const det = (o) => new C.Detector(Object.assign({calib: sum, sens: 'conservative', quiet: () => quietS, hourOk: () => true}, o || {}));
  const feed = (d, from, sec, hr, extra) => { for (let s = 0; s < sec; s++) d.feed(Object.assign({t: from + s * 1000, hr, contact: true, rr: []}, extra || {})); return from + sec * 1000; };
  let d = det(); let t = feed(d, t0, 120, 62);
  eq(d.state, 'AWAKE', 'data -> AWAKE');
  t = feed(d, t, 7 * 60, 53);
  eq(d.state, 'DROWSY', 'low epochs -> DROWSY');
  t = feed(d, t, 10 * 60, 53);
  eq(d.state, 'PROBABLY', 'held + quiet -> PROBABLY');
  t = feed(d, t, 16 * 60, 53);
  eq(d.state, 'DETECTED', 'held long enough -> DETECTED');
  ok(d.onsetT >= t0 + 120000 && d.onsetT <= t0 + 210000, 'onset back-dated to the start of the low run');
  ok(d.detectT > d.onsetT, 'detection after onset');
  t = feed(d, t, 100, 70);
  eq(d.state, 'AWAKE', '3 high epochs -> AWAKE (hr_rise)');
  // input resets
  d = det(); t = feed(d, t0, 120, 62); t = feed(d, t, 10 * 60, 53); d.input(t); eq(d.state, 'AWAKE', 'input resets');
  // input gate: no quiet -> never past DROWSY
  quietS = 60; d = det(); t = feed(d, t0, 120, 62); t = feed(d, t, 40 * 60, 53); eq(d.state, 'DROWSY', 'recent input blocks the candidate'); quietS = 99999;
  // stale / contact / battery
  d = det(); t = feed(d, t0, 120, 62); eq(d.check(t + 31000), 'NO_DATA', 'stale -> NO_DATA');
  d = det(); t = feed(d, t0, 120, 62); d.feed({t, hr: 62, contact: false}); eq(d.state, 'NO_DATA', 'contact lost -> NO_DATA');
  d = det(); t = feed(d, t0, 120, 62, {battery: 8}); eq(d.state, 'NO_DATA', 'battery < 10 -> NO_DATA');
  // exercise gate
  d = det(); t = feed(d, t0, 120, 110); t = feed(d, t, 20 * 60, 53); eq(d.state, 'DROWSY', 'exercise gate (recovery looks like sleep)');
  d = det(); t = feed(d, t0, 120, 62); t = feed(d, t, 20 * 60, 53); eq(d.state, 'PROBABLY', '  control without exercise');
  // active hours
  d = det({hourOk: () => false}); t = feed(d, t0, 120, 62); t = feed(d, t, 40 * 60, 53); ok(d.state !== 'DETECTED', 'outside active hours, no nap: never');
  d = det({hourOk: () => false, nap: true}); t = feed(d, t0, 120, 62); t = feed(d, t, 50 * 60, 53); eq(d.state, 'DETECTED', 'nap mode: later but possible');
  // no calibration
  d = new C.Detector({calib: C.calibSummary(null), quiet: () => 1e9}); feed(d, t0, 600, 50); eq(d.state, 'NO_DATA', 'no calibration never leaves NO_DATA');

  // 5. resume math
  const row = {content: {key: 'tv:1:1:2'}, onset: {pos: 1200}, action: {pos: 3000}, stopKey: 'tv:1:1:2'};
  eq(C.resumePos(row, 'onset', 15, 5), 900, 'onset - margin (min with stop - delay - margin)');
  eq(C.resumePos(row, 'owner', 15, 5), 1800, 'owner formula');
  eq(C.resumePos(row, 'stop', 15, 5), 3000, 'stop point');
  eq(C.resumePos({content: {key: 'a'}, onset: {pos: 100}, action: {pos: 200}}, 'onset', 15, 5), 0, 'clamped to 0');
  eq(C.resumePos({content: {key: 'ep1'}, onset: {pos: 2500}, action: {pos: 300}, stopKey: 'ep2'}, 'onset', 15, 5), 2200, 'episode crossing: onset episode');
  eq(C.resumePos({content: {key: 'a'}, onset: null, action: {pos: 3000}}, 'onset', 15, 5), 1800, 'no onset: owner formula');

  // 6. night rollover
  eq(C.nightOf(new Date(2026, 2, 10, 0, 30).getTime(), 6), '2026-03-09', '00:30 belongs to the evening before');
  eq(C.nightOf(new Date(2026, 2, 10, 21, 0).getTime(), 6), '2026-03-10', 'evening');

  // 7. rows / summaries / accuracy
  const r1 = C.newRow({detectT: new Date(2026, 0, 5, 23, 40).getTime(), content: {key: 'movie:5', title: 'A', session_start: new Date(2026, 0, 5, 22, 0).getTime()},
    onset: {clock: new Date(2026, 0, 5, 23, 20).getTime(), pos: 4800, key: 'movie:5'}, roll: 6});
  r1.prompt = {result: 'unanswered'}; r1.action = {type: 'paused', pos: 6000, clock: 1};
  const r2 = C.newRow({detectT: new Date(2026, 0, 6, 0, 10).getTime(), content: {key: 'movie:6', title: 'B'}, roll: 6});
  r2.prompt = {result: 'answered'};
  ok(r1.id !== r2.id && /^[0-9a-f]{32}$/.test(r1.id), 'row ids');
  eq(C.rowResult(r1), 'paused', 'result paused'); eq(C.rowResult(r2), 'answered', 'result answered');
  eq(C.slept(r1), 20, 'slept-through minutes');
  const day = C.summarize([r1, r2], 'day');
  eq(day.length, 1, 'one night'); eq(day[0].count, 1, 'one acted'); eq(day[0].falseAlarms, 1, 'one false alarm'); eq(day[0].onsets, ['23:20'], 'onset clock');
  eq(day[0].avgInto, 80, 'minutes into the session');
  const acc = C.accuracy([r1, r2]);
  eq([acc.shown, acc.answered, acc.unanswered, acc.precision], [2, 1, 1, 50], 'accuracy');

  // 8. learning bounds
  let L = {};
  for (let i = 0; i < 5; i++) L = C.learn(L, 'false_alarm', 1000);
  eq(L.offset, 1, 'at most 1 bpm per week');
  L = C.learn(L, 'false_alarm', 1000 + 8 * 86400000); eq(L.offset, 1.5, 'next week moves again');
  L = C.learn({offset: 0}, 'confirmed', 5); eq(L.offset, 0, 'never below the base');

  // 9. hub messages: states only
  d = det(); t = feed(d, t0, 120, 62); t = feed(d, t, 33 * 60, 53);
  const msg = C.hubMessage(d, 7, t);
  eq(Object.keys(msg).sort(), ['conf', 'detect_age_s', 'onset_age_s', 'seq', 'state', 'tier', 'v'], 'no heart rate in a hub message');
  eq(msg.state, 'DETECTED', 'hub state');
  const rd = C.readHub(Object.assign({}, msg, {age_s: 20}), t + 20000, t + 20000);
  ok(rd.state === 'DETECTED' && Math.abs(rd.onsetT - d.onsetT) < 2000, 'relative ages map back to the onset');
  eq(C.readHub(Object.assign({}, msg, {age_s: 200}), t, t).state, 'NO_DATA', 'old message -> NO_DATA');
  eq(C.hubMessage(d, 8, t + 60000).state, 'NO_DATA', 'samples stopped 60 s ago -> the hub sends NO_DATA, not a stale DETECTED');
  eq(C.readHub(null, t, t - 200000).state, 'NO_DATA', 'silent hub -> NO_DATA');
  eq(C.readHub({v: 1, state: 'EVIL'}, t, t).state, 'NO_DATA', 'unknown state -> NO_DATA');

  // 10. release gate: synthetic corpus (awake families never pause; true onset mostly detected)
  const res = C.corpus({seeds: 25});
  eq(res.fpPauses, 0, 'no wrong pause across the awake corpus');
  ok(res.fpPer100h <= 1, 'false detections per 100 awake hours <= 1 (' + res.fpPer100h + ')');
  ok(res.byFamily.onset.detections >= 40, 'true onset detected (' + res.byFamily.onset.detections + '/50)');
  ok(res.byFamily.keys.detections === 0, 'a second person pressing keys blocks detection');

  // 11. the player adapter on a fake DOM
  const store = {};
  const mkEl = () => { const e = {children: [], style: {}, attrs: {}, listeners: {}, classList: {add() {}}, isConnected: true,
    appendChild(c) { this.children.push(c); c.parent = this; return c; }, remove() { if (this.parent) this.parent.children = this.parent.children.filter((x) => x !== this); },
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(n2, f) { (this.listeners[n2] = this.listeners[n2] || []).push(f); },
    removeEventListener(n2, f) { this.listeners[n2] = (this.listeners[n2] || []).filter((x) => x !== f); },
    querySelector(sel) { const want = sel.replace('.', ''); const b = this._q = this._q || {}; return b[want] = b[want] || Object.assign(mkEl(), {cls: want}); }, focus() {} };
    Object.defineProperty(e, 'innerHTML', {set(v) { e._html = v; }, get() { return e._html || ''; }}); return e; };
  const doc = Object.assign(mkEl(), {visibilityState: 'visible', pictureInPictureElement: null, createElement: () => mkEl(), body: mkEl(), head: mkEl()});
  let now = new Date(2026, 0, 5, 22, 0).getTime();
  let jump = 0;
  const realNow = Date.now; Date.now = () => now + jump; Z._clock(() => now);   // wall clock may jump, the monotonic one never does
  const timers = [];
  global.setInterval = (f, ms) => { timers.push({f, ms, next: now + ms, iv: true}); return timers.length; };
  global.clearInterval = (id) => { if (timers[id - 1]) timers[id - 1].dead = true; };
  global.setTimeout = (f, ms) => { timers.push({f, ms, next: now + ms}); return timers.length; };
  global.clearTimeout = global.clearInterval;
  const run = (ms) => { const end = now + ms; for (;;) { const tm = timers.filter((x) => !x.dead && x.next <= end).sort((a, b) => a.next - b.next)[0]; if (!tm) break; now = tm.next; if (tm.iv) tm.next += tm.ms; else tm.dead = true; tm.f(); } now = end; };
  global.localStorage = {getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; }};
  global.document = doc;
  Z.setCfg({on: true, consent: true, learnLeft: 0, delay: 5, prompt: 30});
  ok(store.tn_sleep_on === '1', 'the player flag is set when on + consent');
  // a source we drive by hand
  const listeners = [];
  const src = {kind: 'sim', id: 'sim', name: 'Sim', connected: true, on: (f) => { listeners.push(f); return () => {}; }, stop() {}};
  store['tnsleep_cal:main:sim'] = JSON.stringify(cal);
  Z.useSource(src);
  const push = (sec, hr) => { for (let i = 0; i < sec; i++) { listeners.forEach((f) => f({type: 'sample', s: {t: now, hr, contact: true, rr: []}})); run(1000); } };
  const until = (cond, max, hr) => { for (let i = 0; i < max && !cond(); i++) push(1, hr || 53); return cond(); };
  const video = Object.assign(mkEl(), {paused: false, ended: false, currentTime: 0, duration: 7200, volume: 1, pause() { this.paused = true; (this.listeners.pause || []).forEach((f) => f({type: 'pause'})); }, play() { this.paused = false; }});
  const host = mkEl();
  let kept = 0;
  const startPlay = () => Z.attach({video, host, o: {title: 'Film', meta: {type: 'movie'}}, key: () => 'movie:9', live: false, alive: () => true, keep: () => { kept++; }});
  let h = startPlay();
  ok(h && typeof h.close === 'function', 'attach returns a handle');
  const tickVideo = setInterval(() => { if (!video.paused) video.currentTime += 1; }, 1000);
  push(120, 62);
  ok(until(() => !!h.state().row, 60 * 60), 'detected while playing');
  const detAt = now;
  ok(until(() => h.state().prompt, 10 * 60), 'the prompt is shown');
  ok(now - detAt >= 5 * 60000 - 6000, 'only after the delay');
  ok(!video.paused, 'nothing paused before the prompt ran out');
  ok(host.children.some((c) => c.className === 'tnsl_prompt'), 'prompt in the player host');
  ok(video.volume < 0.5, 'audio faded during the prompt');
  (doc.listeners.keydown || []).forEach((f) => f({type: 'keydown', preventDefault() {}, stopPropagation() {}}));
  ok(!h.state().prompt && !video.paused && video.volume === 1, 'any key answers: no pause, volume back');
  let rws = Z.rows();
  eq(rws[rws.length - 1].prompt.result, 'answered', 'answered prompt logged as a false alarm');
  ok(JSON.parse(store['tnsleep_learn:main']).offset > 0, 'learning made the threshold stricter');
  h.close();
  // second night: no answer -> pause
  store['tnsleep_learn:main'] = JSON.stringify({offset: 0}); store['tnsleep_cool'] = '0';
  now += 24 * 3600000 - (now - new Date(new Date(now).setHours(22, 0, 0, 0)).getTime()); Z.useSource(src); video.paused = false; video.currentTime = 0;
  h = startPlay();
  push(120, 62);
  ok(until(() => h.state().prompt, 70 * 60), 'prompt shown again');
  push(31, 53);
  ok(video.paused && kept > 0, 'unanswered prompt -> paused, position kept');
  rws = Z.rows(); const last = rws[rws.length - 1];
  eq([last.prompt.result, last.action.type], ['unanswered', 'paused'], 'row: unanswered + paused');
  ok(last.onset && last.onset.pos >= 0 && last.onset.pos < last.action.pos, 'onset position before the stop');
  ok(last.resume && last.resume.default_pos <= last.onset.pos, 'default resume at or before the onset');
  // V9.0.x: the mark of that pause (the stored format the marks sync reads) and the next-episode hold
  ok(h.holdNext() === true, 'after our pause the next episode does not start by itself');
  { const st = JSON.parse(store.tnsleep_marks), mk = st.m['movie:9'];
    ok(st.v === 1 && st.at > 0 && mk, 'tnsleep_marks {v: 1, at, m} has the title');
    eq(Object.keys(mk).sort(), ['at', 'd', 'id', 'onset', 'pos', 'stop', 'type'], 'mark fields');
    eq([mk.id, mk.type, mk.pos, mk.onset, mk.stop, mk.d], [last.id, 'paused', Math.round(last.resume.default_pos), last.onset.pos, last.action.pos, 7200], 'mark values');
    eq(Z.markOf('movie:9').id, last.id, 'markOf'); eq(Z.markOf('movie:10'), null, 'no mark for another title'); }
  ok(host.children.some((c) => c.className === 'tnsl_paused'), 'a clear popup explains the pause');
  h.close();
  // hidden page: never pauses
  now += 24 * 3600000 - (now - new Date(new Date(now).setHours(22, 0, 0, 0)).getTime()); Z.useSource(src); video.paused = false; doc.visibilityState = 'hidden';
  h = startPlay(); push(120, 62); push(45 * 60, 53);
  ok(!h.state().prompt && !video.paused, 'hidden page: no prompt, no pause');
  h.close(); doc.visibilityState = 'visible';
  // learning mode: logs "would have paused", never prompts or pauses
  now += 24 * 3600000 - (now - new Date(new Date(now).setHours(22, 0, 0, 0)).getTime()); Z.setCfg({learnLeft: 2}); Z.useSource(src); video.paused = false;
  h = startPlay(); push(120, 62);
  { const r0 = until(() => h.state().row && h.state().row.action, 70 * 60); if (!r0) console.log(h.state().state, JSON.stringify(h.state().row), Z._E.det.reason, store['tnsleep_learn:main'], store.tnsleep_cool, now); ok(r0, 'learning: an event'); }
  push(5 * 60, 53);
  ok(!h.state().prompt && !video.paused, 'learning mode never pauses');
  rws = Z.rows(); eq(rws[rws.length - 1].action.type, 'learning', 'learning row');
  h.close();
  const night = () => { now += 24 * 3600000 - (now - new Date(new Date(now).setHours(22, 0, 0, 0)).getTime()); store.tnsleep_cool = '0'; Z.useSource(src); video.paused = false; video.currentTime = 0; };
  Z.setCfg({learnLeft: 0});
  // iPhone native fullscreen / WebKit PiP: the prompt cannot be seen -> never prompts or pauses
  night(); video.webkitDisplayingFullscreen = true;
  h = startPlay(); push(120, 62); push(45 * 60, 53);
  ok(!h.state().prompt && !video.paused, 'iOS native fullscreen: no prompt, no pause');
  h.close(); video.webkitDisplayingFullscreen = false;
  night(); video.webkitPresentationMode = 'picture-in-picture';
  h = startPlay(); push(120, 62); push(45 * 60, 53);
  ok(!h.state().prompt && !video.paused, 'WebKit PiP: no prompt, no pause');
  h.close(); video.webkitPresentationMode = 'inline';
  // a wall-clock jump during the prompt does not shorten it; "someone else" is stored
  night(); h = startPlay(); push(120, 62);
  ok(until(() => h.state().prompt, 70 * 60), 'prompt shown (clock test)');
  jump = 3600000; push(2, 53);
  ok(h.state().prompt && !video.paused, 'clock jump +1 h: the prompt is still up, nothing paused');
  { const pb = host.children.filter((c) => c.className === 'tnsl_prompt').pop(); pb.querySelector('.tnsl_other').onclick({stopPropagation() {}}); }
  ok(!h.state().prompt && Number(store.tnsleep_ignore) > Date.now(), 'ignore tonight is stored (survives a reload)');
  h.close(); jump = 0; Z._E.ignoreUntil = 0; delete store.tnsleep_ignore;
  // 11.6.0: the player hands each key to the watch (its window listener stops them before the document one): a remote key
  // answers the prompt and does nothing else; without a prompt it only counts as input
  night(); h = startPlay(); push(120, 62);
  ok(until(() => h.state().prompt, 70 * 60), 'prompt shown (player key test)');
  { let pd = 0; const kev = {type: 'keydown', key: 'ArrowLeft', preventDefault() { pd++; }, stopPropagation() {}};
    ok(typeof h.input === 'function' && h.input(kev) === true && pd === 1, 'h.input: the open prompt takes the key');
    ok(!h.state().prompt && !video.paused, 'a remote key answered the prompt: no pause');
    ok(h.input(kev) === false, 'h.input: no prompt -> false (the player goes on with the key)'); }
  h.close(); ok(h.input({type: 'keydown'}) === false, 'h.input after close: false');
  store['tnsleep_learn:main'] = JSON.stringify({offset: 0});
  // a stream found to be live after attach (Live TV off) never prompts or pauses
  night(); let liveNow = false;
  h = Z.attach({video, host, o: {title: 'Ch', meta: {}}, key: () => 'ch:1', live: () => liveNow, alive: () => true, keep: () => {}});
  ok(!!h, 'attached while not yet known live'); liveNow = true;
  push(120, 62); push(45 * 60, 53);
  ok(!h.state().prompt && !video.paused, 'became live later: no prompt, no pause');
  h.close();
  // V9.0.x item 1: a plain link (no resume key) has a stable, non-empty content id; a refreshed link keeps it
  night();
  { const o1 = {title: 'Clip', url: 'https://cdn.example.com/v/a.mp4?token=AAA&expires=1'}; let cur = o1.url;
    h = Z.attach({video, host, o: o1, key: () => '', url: () => cur, live: false, alive: () => true, keep: () => {}});
    const k1 = h.key();
    ok(/^u:[0-9a-f]{16}$/.test(k1), 'plain link: content id u:<16 hex>, got ' + k1);
    push(120, 62);
    ok(h.holdNext() === false, 'awake: the next episode is not held');
    ok(until(() => !!h.state().row, 70 * 60), 'plain link: detected');
    eq(h.state().row.content.key, k1, 'the event row carries the content id (never empty)');
    ok(h.holdNext() === true, 'detected (before any prompt): the next episode is held');
    cur = 'https://cdn.example.com/v/a.mp4?token=BBB&expires=2'; o1.url = cur; push(10, 53);
    ok(h.key() === k1 && !!h.state().row, 'a refreshed link is the same content: the detection is kept');
    h.close(); ok(h.holdNext() === false, 'closed handle holds nothing');
    const h2 = Z.attach({video, host, o: {title: 'Clip 2', url: 'https://cdn.example.com/v/b.mp4?token=AAA'}, key: () => '', live: false, alive: () => true, keep: () => {}});
    ok(h2.key() !== k1 && /^u:/.test(h2.key()), 'another file: another id (o.url when the player gives no url())'); h2.close();
    const h3 = Z.attach({video, host, o: {title: 'Only a name'}, key: () => '', live: false, alive: () => true, keep: () => {}});
    ok(/^n:[0-9a-f]{16}$/.test(h3.key()), 'no address: an id from the title'); h3.close(); }
  // V9.0.x item 2: in the player the chip is a cell of the top bar, right after the titles (never over the title)
  { const bar = mkEl(), titles = mkEl(), after = mkEl(); let put = null;
    titles.parentNode = bar; titles.nextSibling = after;
    bar.querySelector = (s) => (s === '.pl-titles' ? titles : null);
    bar.insertBefore = (c, ref) => { put = [c, ref]; return c; };
    const host2 = mkEl(); host2.querySelector = (s) => (s === '.pl-top' ? bar : null);
    const hc = Z.attach({video, host: host2, o: {title: 'Film', meta: {type: 'movie'}}, key: () => 'movie:9', live: false, alive: () => true, keep: () => {}});
    ok(put && put[0].className === 'tnsl_chip' && put[1] === after, 'chip inserted into .pl-top after .pl-titles');
    ok(!host2.children.some((c) => c.className === 'tnsl_chip') && !put[0].style.cssText, 'not floating over the picture, no absolute inline style');
    ok(/class="tnsl_ci"[\s\S]*class="tnsl_ct"/.test(put[0].innerHTML) && !!put[0].attrs['data-st'], 'chip = icon + text cells, state in data-st');
    hc.close(); }
  // withdrawing consent stops the source at once
  { let stopped = 0; const s2 = Object.assign({}, src, {stop() { stopped++; }}); Z.useSource(s2); Z.setCfg({consent: false});
    ok(stopped === 1 && !Z._E.src && !Z._E.det, 'consent off: HR source stopped, detector cleared'); Z.setCfg({consent: true}); }
  // live TV off by default
  eq(Z.attach({video, host, o: {live: true}, key: () => 'ch:x', live: true}), null, 'live content: not attached');
  Z.setCfg({on: false}); eq(Z.attach({video, host, o: {}, key: () => 'x'}), null, 'off: not attached');
  ok(!('tn_sleep_on' in store), 'flag cleared');
  Z.wipe(); ok(!Object.keys(store).some((k) => k.indexOf('tnsleep_') === 0), 'delete all');
  clearInterval(tickVideo); Date.now = realNow; Z._clock(null);

  // 12. the Worker mailbox
  const W = await import(path.join(__dirname, '..', '..', '..', 'worker', 'index.js').replace(/\\/g, '/').replace(/^([A-Za-z]):/, 'file:///$1:'));
  const kv = new Map();
  const env = {ALLOW_ORIGINS: 'https://bennymat93.github.io', DROP: {put: async (k, v) => { kv.set(k, v); }, get: async (k) => (kv.has(k) ? kv.get(k) : null), delete: async (k) => { kv.delete(k); }}};
  const id = 'a'.repeat(32), O = {origin: 'https://bennymat93.github.io'};
  const R = (m, b, p) => W.handle(new Request('https://w.dev' + (p || '/sleep/' + id), {method: m, headers: O, body: b}), env);
  eq((await R('PUT', JSON.stringify({v: 1, seq: 1, state: 'DETECTED', conf: 0.8, tier: 'C', onset_age_s: 700, detect_age_s: 30, hr: 54, rr: [1000]}))).status, 204, 'PUT state');
  ok(!/hr|rr/.test(kv.get('s:' + id).replace(/"(tier|onset_age_s|detect_age_s)"/g, '')), 'heart rate never stored');
  const g = await (await R('GET')).json();
  ok(g.state === 'DETECTED' && g.age_s >= 0 && g.hr === undefined, 'GET returns the state with age_s');
  eq((await R('PUT', JSON.stringify({v: 1, state: 'NOPE'}))).status, 400, 'bad state refused');
  eq((await R('PUT', 'x'.repeat(600))).status, 413, 'too big refused');
  eq((await R('GET', undefined, '/sleep/xyz')).status, 400, 'bad id');
  eq((await R('DELETE')).status, 204, 'DELETE'); eq((await R('GET')).status, 204, 'empty after delete');

  // 13. hooks
  const pl = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8'), app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
  ok(/G\.TNSleep[\s\S]{0,200}tn_sleep_on[\s\S]{0,400}Z\.attach\(/.test(pl), 'player.js: one feature-checked hook');
  ok(/sleep: \{pages: \['sleep'\]/.test(app), 'app.js: #/sleep route through MODULES');
  ok(/sl\.onclick = \(\) => go\('#\/sleep'\)/.test(app) && !/מגיע בגרסה V9\.0/.test(app), 'More tile opens the sleep watch, no "coming in V9.0" toast');
  const src2 = fs.readFileSync(path.join(WEB, 'sleep.js'), 'utf8');
  ok(!/\?\.|\?\?/.test(src2.replace(/'[^'\n]*'/g, '')), 'ES2019: no ?. or ??');
  for (const l of ['he', 'ru']) for (const k of Object.keys(C.T.en)) ok(C.T[l][k] != null, l + ' has ' + k);

  // 14. V9.0.x: content id, marks, next-episode hold, settings twins, direct play, Settings tab
  // 14a. content id
  eq(C.stableUrl('HTTPS://User:pw@CDN.Example.com/Path/A.mp4?b=2&token=xyz&a=1&expires=99#frag'), 'https://cdn.example.com/Path/A.mp4?a=1&b=2', 'volatile parts, credentials and fragment dropped, the rest sorted');
  eq(C.stableUrl('https://h/x.m3u8?X-Amz-Signature=ab&X-Amz-Date=1&id=7'), 'https://h/x.m3u8?id=7', 'signed-URL parts dropped');
  eq(C.stableUrl('https://h/x?q=' + 'A'.repeat(48)), 'https://h/x', 'a long opaque value is a token whatever its name');
  eq(C.stableUrl(''), '', 'no address');
  // review fix: short names that often ARE the content (season / episode / file id) stay unless the value is a token or a time
  eq(C.stableUrl('http://host/play.php?id=7&s=1&e=2&t=5&key=ab12&hash=77'), 'http://host/play.php?e=2&hash=77&id=7&key=ab12&s=1&t=5', 's / e / t / key / hash with a short value are content');
  ok(C.contentId({url: 'http://host/play.php?id=7&s=1&e=2'}) !== C.contentId({url: 'http://host/play.php?id=7&s=1&e=3'}), 'two episodes behind one script: two content ids (was one - a mark on E2 showed on E3)');
  ok(C.contentId({url: 'http://host/v?key=1'}) !== C.contentId({url: 'http://host/v?key=2'}) && C.contentId({url: 'http://host/v?hash=aa'}) !== C.contentId({url: 'http://host/v?hash=bb'}), 'key= / hash= as a file id: distinct');
  eq(C.stableUrl('https://h/x.mp4?id=7&e=1700000000&t=1700000000123&st=AbCdEfGh12345678&sid=0123456789abcdef&ip=192.168.1.20&key=' + 'k'.repeat(16)), 'https://h/x.mp4?id=7', '... the same names with an epoch / opaque / address value are volatile');
  eq(C.contentId({key: 'tv:1:2:3', url: 'https://h/x'}), 'tv:1:2:3', 'the resume key wins');
  { const a = C.contentId({url: 'https://h/v.mp4?token=1'}), b = C.contentId({url: 'https://h/v.mp4?token=2&e=1700000000&t=a1B2c3D4e5F6g7H8&ip=10.0.0.7'}), c2 = C.contentId({url: 'https://h/w.mp4?token=1'});
    ok(a === b && a !== c2 && /^u:[0-9a-f]{16}$/.test(a), 'same file = same id, another file = another id'); }
  ok(/^n:[0-9a-f]{16}$/.test(C.contentId({title: 'A', sub: 'S01E02'})) && C.contentId({title: 'A', sub: 'S01E02'}) !== C.contentId({title: 'A', sub: 'S01E03'}), 'title + second line when there is no address');
  eq(C.contentId({}), 'x:unknown', 'never empty'); eq(C.contentId(null), 'x:unknown', 'never empty (null)');
  // 14b. next-episode hold
  eq(['NO_DATA', 'AWAKE', 'DROWSY', 'PROBABLY', 'DETECTED'].map((s) => C.holdsNext(s, false)), [false, false, true, true, true], 'drowsy or beyond holds the next episode');
  ok(C.holdsNext('AWAKE', true) && C.holdsNext('NO_DATA', true), 'an open event holds it too');
  // 14c. marks
  { const R = (o) => Object.assign({id: 'r' + o.n, deleted: false, content: {key: 'tv:5:1:2', duration: 2400}, onset: {key: 'tv:5:1:2', pos: 900}, action: {type: 'paused', clock: 1000 + o.n, pos: 1500}, stopKey: 'tv:5:1:2',
      resume: {default_pos: 600}, feedback: null}, o);
    let m = C.marksOf([R({n: 1})], {});
    eq(m['tv:5:1:2'], {id: 'r1', at: 1001, pos: 600, onset: 900, stop: 1500, d: 2400, type: 'paused'}, 'a mark');
    eq(Object.keys(C.marksOf([R({n: 1, deleted: true}), R({n: 2, feedback: {label: 'awake'}}), R({n: 3, action: null}), R({n: 4, action: {type: 'cancelled'}})], {})), [], 'deleted / "I was awake" / no action: no mark');
    m = C.marksOf([R({n: 2, resume: {default_pos: 700}}), R({n: 1})], {}); eq(m['tv:5:1:2'].id, 'r2', 'the newest event wins');
    m = C.marksOf([R({n: 1, stopKey: 'tv:5:1:4', content: {key: 'tv:5:1:2', duration: 2400, history: {key: 'tv:5:1:2'}}})], {});
    eq([Object.keys(m), m['tv:5:1:2'].stop], [['tv:5:1:2'], null], 'stopped in a later episode: the mark sits on the onset episode, no stop position');
    m = C.marksOf([R({n: 1, content: {key: 'yt:abc', duration: 0, history: {key: 'web:yt:abc'}}, onset: null, stopKey: 'yt:abc', resume: null, action: {type: 'learning', clock: 5, pos: 1500}})], {rule: 'stop'});
    eq([Object.keys(m).sort(), m['yt:abc'].pos, m['yt:abc'].onset, m['yt:abc'].type], [['web:yt:abc', 'yt:abc'], 1500, null, 'learning'], 'history-key alias, resume position computed for a learning row'); }
  // 14d. settings twins (pure)
  { const row = (id) => C.TWIN.find((r) => r[0] === id);
    eq([C.twinEnc(row('sleep_delay'), 15), C.twinEnc(row('sleep_prompt'), 20), C.twinEnc(row('sleep_from'), '20:30'), C.twinEnc(row('sleep_action'), 'mark'), C.twinEnc(row('sleep_resume'), 'owner'), C.twinEnc(row('sleep_naps'), true)],
      ['15', '30', '20', '3', '1', true], 'web -> Kodi text (clamped to the Kodi slider)');
    eq([C.twinDec(row('sleep_delay'), '99'), C.twinDec(row('sleep_from'), '6'), C.twinDec(row('sleep_action'), '2'), C.twinDec(row('sleep_action'), '1'), C.twinDec(row('sleep_resume'), '2'), C.twinDec(row('sleep_live'), 'true'), C.twinDec(row('sleep_live'), false)],
      [60, '06:00', 'pause', 'pause_screen', 'stop', true, false], 'Kodi -> web (Kodi "Stop" = pause on the web)');
    eq([C.twinDec(row('sleep_delay'), 'x'), C.twinDec(row('sleep_from'), '24'), C.twinDec(row('sleep_action'), '9'), C.twinDec(row('sleep_naps'), 'yes'), C.twinDec(row('sleep_cool'), '1.5')], [undefined, undefined, undefined, undefined, undefined], 'bad twin values are ignored');
    const tw = {sleep_delay: '25', sleep_from: '20', sleep_prompt: '30', sleep_action: '9', sleep_naps: 'true'};
    eq(C.twinApply({delay: 15, from: '20:30', prompt: 20, action: 'mark', nap: false, rule: 'onset'}, (k) => tw[k]), {delay: 25, from: '20:30', prompt: 20, action: 'mark', nap: true, rule: 'onset'},
      'a twin changed elsewhere wins; an equal twin keeps the local detail (minutes, a value under the Kodi minimum); a bad one is ignored');
    const tj = fs.readFileSync(path.join(WEB, 'twins.js'), 'utf8'), sx = fs.readFileSync(path.join(WEB, '..', 'src', 'plugin.video.nova', 'resources', 'settings.xml'), 'utf8');
    for (const r of C.TWIN) {
      ok(tj.indexOf("['" + r[0] + "', NOVA, '" + r[0] + "', '" + (r[2] === 'bool' ? 'b' : 's') + "', '']") >= 0, 'twins.js row for ' + r[0]);
      ok(sx.indexOf('id="' + r[0] + '"') >= 0, r[0] + ' is a nova setting');
    }
    ok(!/\['sleep_(on|link|learn)'/.test(tj), 'consent, pairing and learning are never twins');
    const T2 = require(path.join(WEB, 'twins.js'));
    const rowsT = (T2.TWINS || (global.TNTwins && global.TNTwins.TWINS) || []).filter((r) => /^sleep_/.test(r[0]));
    if (rowsT.length) eq(rowsT.map((r) => r[0]).sort(), C.TWIN.map((r) => r[0]).sort(), 'twins.js and sleep.js list the same ids'); }
  // 14e. setCfg writes the twins the viewer changed; cfg() reads a twin another device changed
  { const st2 = {}; global.localStorage = {getItem: (k) => (k in st2 ? st2[k] : null), setItem: (k, v) => { st2[k] = String(v); }, removeItem: (k) => { delete st2[k]; }, key: (i) => Object.keys(st2)[i], get length() { return Object.keys(st2).length; }};
    const app2 = {}, sets = [];
    global.TN = {settings: {get: (k) => app2[k], set: (k, v) => { app2[k] = v; sets.push(k); }}};
    Z.setCfg({delay: 20, nap: true, learnLeft: 1, action: 'mark'});
    eq([app2.sleep_delay, app2.sleep_naps, app2.sleep_action, sets.slice().sort()], ['20', true, '3', ['sleep_action', 'sleep_delay', 'sleep_naps']], 'only the changed twins are written, in Kodi form');
    sets.length = 0; Z.setCfg({delay: 20}); eq(sets, [], 'no write when nothing changed');
    app2.sleep_delay = '40'; app2.sleep_resume = '2'; app2.sleep_to = '7';
    eq([Z.cfg().delay, Z.cfg().rule, Z.cfg().to, Z.cfg().action], [40, 'stop', '07:00', 'mark'], 'cfg() follows the account');
    ok(!('sleep_on' in app2) && !Object.keys(app2).some((k) => /consent|link|cal|rows|marks/.test(k)), 'nothing else goes to the synced settings');
    // 14f. "play from where I fell asleep" starts the play at that position (no title page)
    const calls = [];
    const TNp = {settings: global.TN.settings, openTitle: (a, b) => calls.push(['title', a, b]), go: (x) => calls.push(['go', x]), openHistory: (e) => calls.push(['history', e.key]),
      provider: (n2) => Promise.resolve(n2 === 'player' ? {saveResume: (k, p, d) => calls.push(['resume', k, p, d])} : n2 === 'sources' ? {open: (req) => calls.push(['open', req])} : null)};
    global.TN = TNp;
    const flush = () => new Promise((r) => setImmediate(r));
    const rowE = {id: 'e1', deleted: false, content: {key: 'tv:77:2:5', show: 'Show', title: 'Show', poster: 'p.jpg', duration: 2700}, onset: {key: 'tv:77:2:5', pos: 1200, clock: 1}, action: {type: 'paused', clock: 2, pos: 2000}, stopKey: 'tv:77:2:5', feedback: {label: 'asleep'}};
    Z.setCfg({rule: 'onset', margin: 5, delay: 15});
    Z.playFrom(rowE, 'onset'); await flush(); await flush();
    eq(calls, [['resume', 'tv:77:2:5', 800, 2700], ['open', {type: 'tv', id: '77', season: 2, episode: 5, title: 'Show', poster: 'p.jpg'}]], 'episode: resume point written first, then sources.open plays it');
    calls.length = 0; Z.playFrom(Object.assign({}, rowE, {content: {key: 'movie:9', title: 'Film', duration: 6000}, onset: {key: 'movie:9', pos: 3000}, stopKey: 'movie:9'}), 'stop'); await flush(); await flush();
    eq(calls, [['resume', 'movie:9', 2000, 6000], ['open', {type: 'movie', id: '9', title: 'Film', poster: ''}]], 'film from the stop point');
    calls.length = 0; Z.playFrom(Object.assign({}, rowE, {content: {key: 'yt:abc', title: 'Clip', duration: 900, history: {key: 'yt:abc', label: 'Clip', play: '', thumb: ''}}, onset: {key: 'yt:abc', pos: 400}, stopKey: 'yt:abc'}), 'start'); await flush(); await flush();
    eq(calls, [['resume', 'yt:abc', 0, 900], ['history', 'yt:abc']], 'another kind of play: its own history entry is replayed, from the start');
    calls.length = 0; Z.playFrom(Object.assign({}, rowE, {content: {key: 'u:0123456789abcdef', title: 'Link', duration: 900}, onset: {key: 'u:0123456789abcdef', pos: 400}, stopKey: ''}), 'onset'); await flush(); await flush();
    eq(calls[calls.length - 1], ['go', '#/mine/history'], 'a plain link cannot be replayed (its address is never stored): the history list');
    eq([Z.playReq('tv:1:2:3', {}).episode, Z.playReq('movie:4', {}).type, Z.playReq('tv:1', {}), Z.playReq('yt:x', {})], [3, 'movie', null, null], 'playReq');
    // 14g. the Settings tab panel
    const box = mkEl(); calls.length = 0;
    Z.settingsPanel(box);
    const btns = []; (function walk(e) { (e.children || []).forEach((c2) => { if (typeof c2.onclick === 'function') btns.push(c2); walk(c2); }); })(box);
    ok(btns.length >= 2, 'settings panel: buttons'); btns[0].onclick();
    eq(calls, [['go', '#/sleep']], 'the first button opens #/sleep');
    ok(btns[0].attrs['data-autofocus'] === '' , 'it takes the focus (TV remote)');
    delete global.TN; }
  // 14g2. review fix: the next-episode hold follows the watch's own conditions (Kodi's sleepwatch.next_block). A hub that
  // says DETECTED does not hold after "someone else is watching", in the "I am awake" cooldown, outside the active
  // hours, in the learning nights, or when this screen was used in the last 10 minutes.
  { const t0 = new Date(2026, 0, 6, 23, 0).getTime(), dn = Date.now;
    Date.now = () => t0; Z._clock(() => t0);
    Z.setCfg({on: true, consent: true, learnLeft: 0, series: true, from: '20:00', to: '06:00', nap: false});
    const LSS = global.localStorage;
    Z._E.ignoreUntil = 0; LSS.removeItem('tnsleep_ignore'); LSS.setItem('tnsleep_cool', '0');
    const hl = [], hub = {kind: 'hub', id: 'hub1', name: 'Hub', connected: true, start() {}, stop() {}, on: (f) => { hl.push(f); return () => {}; }};
    Z.useSource(hub);
    hl.forEach((f) => f({type: 'hub', st: {state: 'DETECTED', onsetT: t0 - 600000, detectT: t0 - 300000, conf: 0.9, tier: 'B'}}));
    Z._E.lastInput = t0 - 30 * 60000;
    const att = () => Z.attach({video: Object.assign(mkEl(), {paused: false, ended: false, currentTime: 100, duration: 1800, volume: 1, pause() {}, play() {}}), host: mkEl(),
      o: {title: 'Ep', meta: {type: 'tv', season: 1, episode: 2}}, key: () => 'tv:1:1:2', live: false, alive: () => true, keep: () => {}});
    let hh = att();
    ok(hh && hh.holdNext() === true, 'hub says asleep and nobody touched this screen: the next episode is held');
    Z._E.ignoreUntil = t0 + 3600000; ok(hh.holdNext() === false, '"someone else is watching" (ignore tonight): not held'); Z._E.ignoreUntil = 0;
    Z.setCfg({from: '10:00', to: '11:00'}); ok(hh.holdNext() === false, 'outside the active hours, naps off: not held');
    Z.setCfg({nap: true}); ok(hh.holdNext() === true, '... with naps on: held'); Z.setCfg({from: '20:00', to: '06:00', nap: false});
    Z.setCfg({learnLeft: 1}); ok(hh.holdNext() === false, 'learning nights: not held (as on Kodi)'); Z.setCfg({learnLeft: 0});
    Z._E.lastInput = t0 - 60000; ok(hh.holdNext() === false, 'this screen was used a minute ago: not held'); Z._E.lastInput = t0 - 30 * 60000;
    ok(hh.holdNext() === true, 'everything back: held again');
    hh.close();
    LSS.setItem('tnsleep_cool', JSON.stringify(t0 + 1800000));
    hh = att(); ok(hh && hh.holdNext() === false, 'the "I am awake" cooldown: not held'); hh.close(); LSS.setItem('tnsleep_cool', '0');
    hh = att(); ok(hh && hh.holdNext() === true, '... over: held');
    Z.setCfg({on: false}); ok(hh.holdNext() === false, 'switched off: not held'); hh.close();
    // after our action any input closes the row - also for "mark only" (was: only after a pause)
    ok(/if \(sess\.row && sess\.row\.action && !sess\.row\.wake\) \{ sess\.row\.wake = \{clock: Date\.now\(\), source: 'input'\}/.test(src2), 'input after a pause / a mark / a learning row closes it');
    ok(!/sess\.paused && sess\.row && !sess\.row\.wake/.test(src2), '... not only after a pause');
    Date.now = dn; Z._clock(null); }
  // 14g3. review fix: the settings twins. A browser whose viewer tuned the watch before the twins existed keeps its
  // values (they go TO the account once); after that a twin is taken only when it changed elsewhere.
  { const tw = {sleep_delay: '15', sleep_from: '20', sleep_to: '6', sleep_cool: '45'}, sets = [];
    global.localStorage.setItem('tnsleep_cfg', JSON.stringify({on: true, consent: true, delay: 5, from: '22:00', to: '07:00', cool: 30}));
    global.TN = {settings: {get: (k) => tw[k], set: (k, v) => { tw[k] = v; sets.push(k); }}};
    let c1 = Z.cfg();
    eq([c1.delay, c1.from, c1.to], [5, '22:00', '07:00'], 'the viewer\'s own values survive the first look at Kodi\'s untouched defaults (was: 15, 20:00, 06:00)');
    eq([tw.sleep_delay, tw.sleep_from, tw.sleep_to, sets.slice().sort()], ['5', '22', '7', ['sleep_delay', 'sleep_from', 'sleep_to']], '... and reach the account once');
    eq(c1.cool, 45, 'a value never tuned here (the default) takes the twin');
    sets.length = 0; c1 = Z.cfg();
    eq([c1.delay, sets], [5, []], 'a second read changes nothing');
    tw.sleep_delay = '30';
    eq(Z.cfg().delay, 30, 'a twin changed on another device is taken');
    Z.setCfg({delay: 7});
    eq([tw.sleep_delay, Z.cfg().delay], ['7', 7], 'a change here goes to the twin and stays');
    tw.sleep_from = '21';
    eq([Z.cfg().from, Z.cfg().delay], ['21:00', 7], 'only the twin that changed is taken');
    const seen = {};
    eq(C.twinApply({delay: 5}, (k) => ({sleep_delay: '15'})[k], seen).delay, 15, 'twinApply with a memory: first sight differs -> taken');
    eq(C.twinApply({delay: 5}, (k) => ({sleep_delay: '15'})[k], seen).delay, 5, '... the same twin again -> the local value stays');
    global.localStorage.removeItem('tnsleep_cfg'); delete global.TN;
    eq(Z.cfg().delay, 15, 'no app settings: the stored / default values as they are'); }
  // 14h. static: the hooks in the shared files
  const css = fs.readFileSync(path.join(WEB, 'player.css'), 'utf8');
  ok(/\.pl-top \.tnsl_chip\{[^}]*flex:0 1 auto[^}]*min-width:0/.test(css) && /max-width:600px\)\{[^@]*\.tnsl_ct\{display:none\}/.test(css) && /html\.tv \.pl-top \.tnsl_chip/.test(css), 'player.css: chip in the bar, icon only on a phone, TV size');
  ok(!/position:absolute[^']*inset-inline-start:10px/.test(src2.split("ctx.host.querySelector('.pl-top')")[0]), 'sleep.js: the absolute chip is only the fallback');
  ok(/url: \(\) => o\.url \|\| s\.url/.test(pl) && /s\.sleep = z/.test(pl), 'player.js gives the address and keeps the handle');
  ok(/s\.sleep\.holdNext\(\)[\s\S]{0,400}autoNext && !slHold/.test(pl), 'player.js: no countdown into the next episode while held');
  ok(/const SET_TABS = \[[^\]]*'sleep'/.test(app) && /tab === 'sleep'[\s\S]{0,400}TNSleep\.settingsPanel\(group\)/.test(app) && /k === 'sleep' \? \(\{he: /.test(app), 'app.js: Settings has the sleep tab (he / en / ru label)');
  ok(/function continueStrip[\s\S]{0,2500}sleepBadge\(sleepMarks\(\), h\.key\)/.test(app) && /function drawHistory[\s\S]{0,2500}sleepBadge\(slMarks, h\.key\)/.test(app) && /function continueCard[\s\S]{0,1200}sleepBadge\(sleepMarks\(\), h\.key\)/.test(app), 'app.js: the mark on continue-watching and history cards');
  ok(/tnsleep_marks/.test(app) && /he: 'נרדמת כאן', en: 'You fell asleep here', ru: /.test(app), 'app.js reads the marks store; the tip in three languages');
  ok(/noteHistory, openHistory,/.test(app), 'TN.openHistory is exported');
  // review fix: the ☾ on a card is one labelled badge with a style rule, on all three card kinds
  ok(/\.slp-mark\{[^}]*margin-inline-end/.test(fs.readFileSync(path.join(WEB, 'style.css'), 'utf8')), 'style.css: .slp-mark has a rule');
  ok(/function continueCard[\s\S]{0,1200}sleepBadge\(sleepMarks\(\), h\.key\)[\s\S]{0,80}querySelector\('\.t'\)/.test(app) && !/sleepMarks\(\)\[h\.key\] \? '☾ '/.test(app), 'app.js: the TV continue card uses the labelled badge, not a text prefix');

  console.log('t_sleep OK (' + n + ' checks)');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
