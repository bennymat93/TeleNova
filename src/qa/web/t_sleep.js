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
  // a stream found to be live after attach (Live TV off) never prompts or pauses
  night(); let liveNow = false;
  h = Z.attach({video, host, o: {title: 'Ch', meta: {}}, key: () => 'ch:1', live: () => liveNow, alive: () => true, keep: () => {}});
  ok(!!h, 'attached while not yet known live'); liveNow = true;
  push(120, 62); push(45 * 60, 53);
  ok(!h.state().prompt && !video.paused, 'became live later: no prompt, no pause');
  h.close();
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

  console.log('t_sleep OK (' + n + ' checks)');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
