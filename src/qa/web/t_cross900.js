'use strict';
// node src/qa/web/t_cross900.js - V9.0 (4יד) cross-impact checks of the sleep watch with the rest of the player:
//  1. one pairing code for every receiver: the web hub's code -> the same channel as Kodi's sleepwatch.channel(), and
//     the Kodi form of the hub message passes sleepwatch.parse() (lower-case states, hb, no heart rate); /link accepts it
//  2. never pauses live content by default (adapter refuses live; player.js passes s.live)
//  3. AI pre-roll (video held paused) and an open panel (modal) block the prompt; a skip-intro press counts as input
//  4. a content change (next episode / failover to another title) cancels a pending detection - no pause
//  5. prompt answered -> no pause, learning stricter, cooldown; unanswered -> pause + resume point kept
//  6. sync: health data and logs stay on this device (no tnsleep_ key in syncdoc / twins / backup). 9.5: websync may
//     touch the MARKS stores only (cfg switches, marks index, the account's side) - the opt-in marks sync, t_sleepsync.js
//  7. service worker caches sleep.js + sleepcore.js; help has the 'sleep' topic in he/en/ru
// No network. Ends with "t_cross900 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
const Z = require(path.join(WEB, 'sleep.js'));
const C = Z.core;
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

(async () => {
  // 1. pairing code + message bridge to Kodi
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const code = C.newCode(rnd);
  ok(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/.test(code), 'hub code XXXXX-XXXXX without 0/O/1/I');
  const ch = await C.channelOf(code);
  ok(/^[0-9a-f]{32}$/.test(ch), 'channel is 32 hex');
  eq(await C.linkId(code.toLowerCase().replace('-', ' ')), ch, 'typed code (any case / separator) -> same channel');
  eq(await C.linkId('ab'.repeat(16)), 'ab'.repeat(16), 'an older 32-hex id still links');
  eq(await C.linkId('abc'), '', 'too short -> no link');
  const msg = {v: 1, seq: 12, state: 'DETECTED', conf: 0.8, tier: 'C', onset_age_s: 900, detect_age_s: 40};
  const km = C.kodiMessage(msg, 1700000000);
  eq(km.state, 'detected', 'Kodi form: lower-case state');
  eq(Object.keys(km).sort(), ['conf', 'detect_age_s', 'hb', 'onset_age_s', 'seq', 'state', 'tier', 'v'], 'Kodi form: no heart rate');
  eq(C.kodiMessage({v: 1, seq: 1, state: 'PROBABLY', onset_age_s: null}, 1).state, 'probably_asleep', 'PROBABLY -> probably_asleep');
  eq(C.kodiMessage({v: 1, seq: 1, state: 'WHAT'}, 1).state, 'no_data', 'unknown -> no_data');
  const LIB = path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'lib').replace(/\\/g, '/');
  const py = cp.spawnSync(process.env.PYTHON || 'python', ['-c',
    'import sys,json; sys.path.insert(0, ' + JSON.stringify(LIB) + '); import sleepwatch as S; ' +
    'd=json.loads(sys.argv[2]); m=S.parse(json.dumps(d)); print(json.dumps({"ch": S.channel(sys.argv[1]), "m": m}))', code, JSON.stringify(km)], {encoding: 'utf8'});
  ok(py.status === 0, 'python sleepwatch runs: ' + (py.stderr || '').slice(-300));
  const pr = JSON.parse(py.stdout.trim().split('\n').pop());
  eq(pr.ch, ch, 'web channel == Kodi sleepwatch.channel()');
  ok(pr.m && pr.m.state === 'detected' && pr.m.onset_age_s === 900 && pr.m.hb === 1700000000, 'Kodi parse() accepts the hub message');
  const src = fs.readFileSync(path.join(WEB, 'sleep.js'), 'utf8');
  ok(/'\/link\/' \+ c\.hubId/.test(src), 'hub also posts the Kodi form to /link/<channel>');
  const W = await import(path.join(ROOT, 'worker', 'index.js').replace(/\\/g, '/').replace(/^([A-Za-z]):/, 'file:///$1:'));
  const kv = new Map();
  const env = {ALLOW_ORIGINS: 'https://bennymat93.github.io', DROP: {put: async (k, v) => { kv.set(k, v); }, get: async (k) => (kv.has(k) ? kv.get(k) : null), delete: async (k) => { kv.delete(k); }}};
  const res = await W.handle(new Request('https://w.dev/link/' + ch, {method: 'PUT', headers: {origin: 'https://bennymat93.github.io'}, body: JSON.stringify(km)}), env);
  eq(res.status, 204, 'Worker /link accepts the Kodi form');
  ok(JSON.stringify(km).length < 2048, 'within the /link 2 KB limit');

  // 2.-5. the player adapter on a fake DOM
  const store = {};
  const mkEl = () => { const e = {children: [], style: {}, attrs: {}, listeners: {}, classList: {add() {}}, isConnected: true,
    appendChild(c) { this.children.push(c); c.parent = this; return c; }, remove() { if (this.parent) this.parent.children = this.parent.children.filter((x) => x !== this); },
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(n2, f) { (this.listeners[n2] = this.listeners[n2] || []).push(f); },
    removeEventListener(n2, f) { this.listeners[n2] = (this.listeners[n2] || []).filter((x) => x !== f); },
    querySelector(sel) { const want = sel.replace('.', ''); const b = this._q = this._q || {}; return b[want] = b[want] || Object.assign(mkEl(), {cls: want}); }, focus() {} };
    Object.defineProperty(e, 'innerHTML', {set(v) { e._html = v; }, get() { return e._html || ''; }}); return e; };
  const doc = Object.assign(mkEl(), {visibilityState: 'visible', pictureInPictureElement: null, createElement: () => mkEl(), body: mkEl(), head: mkEl()});
  let now = new Date(2026, 0, 5, 22, 0).getTime();
  const realNow = Date.now; Date.now = () => now; if (Z._clock) Z._clock(() => now);   // sleep.js reads a monotonic clock
  const timers = [];
  global.setInterval = (f, ms) => { timers.push({f, ms, next: now + ms, iv: true}); return timers.length; };
  global.clearInterval = (id) => { if (timers[id - 1]) timers[id - 1].dead = true; };
  global.setTimeout = (f, ms) => { timers.push({f, ms, next: now + ms}); return timers.length; };
  global.clearTimeout = global.clearInterval;
  const run = (ms) => { const end = now + ms; for (;;) { const tm = timers.filter((x) => !x.dead && x.next <= end).sort((a, b) => a.next - b.next)[0]; if (!tm) break; now = tm.next; if (tm.iv) tm.next += tm.ms; else tm.dead = true; tm.f(); } now = end; };
  global.localStorage = {getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; }};
  global.document = doc;
  Z.setCfg({on: true, consent: true, learnLeft: 0, delay: 5, prompt: 30});
  const listeners = [];
  const sim = {kind: 'sim', id: 'sim', name: 'Sim', connected: true, on: (f) => { listeners.push(f); return () => {}; }, stop() {}};
  const cal = C.synCalib(3);
  store['tnsleep_cal:main:sim'] = JSON.stringify(cal);
  const push = (sec, hr) => { for (let i = 0; i < sec; i++) { listeners.forEach((f) => f({type: 'sample', s: {t: now, hr, contact: true, rr: []}})); run(1000); } };
  const until = (cond, max, hr) => { for (let i = 0; i < max && !cond(); i++) push(1, hr || 53); return cond(); };
  const video = Object.assign(mkEl(), {paused: false, ended: false, currentTime: 0, duration: 7200, volume: 1, pause() { this.paused = true; (this.listeners.pause || []).forEach((f) => f({type: 'pause'})); }, play() { this.paused = false; }});
  const host = mkEl();
  let kept = 0, curKey = 'tv:1:s1e1', panel = false;
  const attach = (o) => Z.attach(Object.assign({video, host, o: {title: 'Show', meta: {type: 'tv', season: 1, episode: 1}}, key: () => curKey, live: false, alive: () => true, keep: () => { kept++; }, blocked: () => panel}, o || {}));
  const tickVideo = setInterval(() => { if (!video.paused) video.currentTime += 1; }, 1000);
  const nextNight = () => { now += 24 * 3600000 - (now - new Date(new Date(now).setHours(22, 0, 0, 0)).getTime()); store.tnsleep_cool = '0'; store['tnsleep_learn:main'] = JSON.stringify({offset: 0}); Z.useSource(sim); video.paused = false; video.currentTime = 0; curKey = 'tv:1:s1e1'; panel = false; };
  const calOk = C.calibSummary(cal).ok;
  ok(calOk, 'test calibration is valid');

  // 2. live content: never attached by default
  Z.useSource(sim);
  eq(Z.attach({video, host, o: {live: true}, key: () => 'ch:1', live: true}), null, 'live TV: the sleep watch does not attach');
  eq(Z.attach({video, host, o: {live: true, kind: 'radio'}, key: () => 'radio:1', live: true}), null, 'radio: does not attach');
  const pl = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
  ok(/Z\.attach\(\{[^}]*live: (?:\(\) => !!)?s\.live/.test(pl), 'player.js passes the live flag');
  ok(/Z\.attach\(\{[^}]*blocked: \(\) => !!\(s\.panelOpen && s\.panelOpen\(\)\)/.test(pl), 'player.js: an open panel (AI / links / subtitles) blocks the prompt');

  // 3a. AI pre-roll: the video is held paused -> no prompt, no pause, however long
  nextNight();
  let h = attach();
  push(120, 62);
  video.paused = true;               // the pre-roll gate holds the start until subtitles are ready
  push(45 * 60, 53);
  ok(!h.state().prompt, 'pre-roll hold (paused video): no prompt');
  h.close();
  // 3b. an open panel (modal) at prompt time -> no prompt
  nextNight();
  h = attach(); push(120, 62); panel = true;
  push(45 * 60, 53);
  ok(!h.state().prompt && !video.paused, 'open panel: no prompt, no pause');
  h.close();
  // 3c. a skip-intro press during the delay counts as input -> cancelled
  nextNight();
  h = attach(); push(120, 62);
  ok(until(() => !!h.state().row, 60 * 60), 'detected (skip-intro case)');
  (doc.listeners.pointerdown || []).forEach((f) => f({type: 'pointerdown'}));
  push(10 * 60, 53);
  ok(!h.state().prompt && !video.paused, 'skip-intro press: no prompt, no pause');
  h.close();

  // 4. content change (auto next episode / failover to another title) during the prompt -> cancelled, no pause
  nextNight();
  h = attach(); push(120, 62);
  ok(until(() => h.state().prompt, 70 * 60), 'prompt shown (content change case)');
  curKey = 'tv:1:s1e2';
  push(40, 53);
  ok(!h.state().prompt && !video.paused, 'next episode during the prompt: prompt closed, no pause');
  let rws = Z.rows();
  eq(rws[rws.length - 1].cancel_reason, 'content', 'logged as cancelled: content');
  h.close();
  // failover to another link of the SAME title keeps the key -> the detection stands (that is the same viewing)
  nextNight();
  h = attach(); push(120, 62);
  ok(until(() => h.state().prompt, 70 * 60), 'prompt shown (failover case)');
  push(31, 53);
  ok(video.paused && kept > 0, 'same-title failover keeps the event: unanswered -> paused, position kept (resume)');
  rws = Z.rows(); const last = rws[rws.length - 1];
  ok(last.resume && last.onset && last.resume.default_pos <= last.action.pos, 'resume point at or before the stop');
  h.close();

  // 5. prompt answered -> no pause, learning updated, cooldown
  nextNight();
  h = attach(); push(120, 62);
  ok(until(() => h.state().prompt, 70 * 60), 'prompt shown (answer case)');
  (doc.listeners.keydown || []).forEach((f) => f({type: 'keydown', preventDefault() {}, stopPropagation() {}}));
  ok(!h.state().prompt && !video.paused, 'answered: no pause');
  ok(JSON.parse(store['tnsleep_learn:main']).offset > 0, 'answered: learning stricter');
  ok(Number(store.tnsleep_cool) > now, 'answered: cooldown set');
  push(20 * 60, 53);
  ok(!h.state().prompt && !video.paused, 'cooldown: no second prompt');
  h.close();
  clearInterval(tickVideo); Date.now = realNow;
  Z.wipe();

  // 6. sync: health data, marks and logs stay on this device
  { const wsrc = fs.readFileSync(path.join(WEB, 'websync.js'), 'utf8');      // 9.5: the opt-in marks sync - only these stores, nothing of the body
    for (const u of new Set(wsrc.match(/tnsleep_\w*|tn_sleep\w*/g) || [])) ok(['tnsleep_', 'tnsleep_marks', 'tnsleep_sync', 'tnsleep_cfg'].includes(u), 'websync.js: only the marks stores (' + u + ')');
    ok(!/rd\('(?!cfg'|marks'|sync')/.test(wsrc) && /c\.consent !== true \|\| c\.syncMarks !== true/.test(wsrc), 'websync.js: marks only, behind consent AND the marks switch'); }
  for (const f of ['syncdoc.js', 'twins.js', 'backup.js']) {
    const p = path.join(WEB, f);
    if (fs.existsSync(p)) ok(!/tnsleep_|tn_sleep/.test(fs.readFileSync(p, 'utf8')), f + ': no sleep-watch keys are synced');
  }

  // 7. offline + help
  const sw = fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8');
  ok(/'sleep\.js', 'sleepcore\.js'/.test(sw), 'sw.js MODULES cache sleep.js + sleepcore.js');
  for (const l of ['he', 'en', 'ru']) {
    const d = JSON.parse(fs.readFileSync(path.join(WEB, 'data', 'help', l + '.json'), 'utf8'));
    ok(d.topics.sleep && d.topics.sleep.summary.length > 20, l + ': help topic sleep');
    ok(d.groups.some((g) => g.topics.indexOf('sleep') >= 0), l + ': sleep in a help group');
  }
  ok(!/medical device\b(?! )/.test('') && /not a medical device/.test(JSON.parse(fs.readFileSync(path.join(WEB, 'data', 'help', 'en.json'), 'utf8')).topics.sleep.summary), 'help says: not a medical device');

  console.log('t_cross900 OK (' + n + ' checks)');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
