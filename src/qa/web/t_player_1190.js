'use strict';
// node src/qa/web/t_player_1190.js - 11.9.0 QA round 2 (the web player around playback):
//   1. Continue watching during a link switch / a reload: a close, Mark or the 15-minute pause stop keeps the place that
//      last played (player.js markPlace + markInfo + markAt), never the empty element's 0:00, and a close while the next
//      link loads is still a stop (marks.js controller, fake clock)
//   2. the subtitle auto-sync reads the sound of the link that plays now (a link switch kept the old reader)
//   3. a link that fails during the FIRST AI pre-roll gives the next link / Retry its own pre-roll (whole-video hold)
//   4. the next-episode countdown says its unit (seconds) in he / en / ru
// No network, no DOM. Ends with "t_player_1190 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const P = require(path.join(WEB, 'player.js'));
const SRC = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');

// ---------------------------------------------------------------- 1. markPlace
{
  const raw = {sid: 1, key: 'k', pos: 0, dur: 0, ended: false, paused: true, started: true};
  const at = {pos: 2400, dur: 3600};
  const x = P.markPlace(raw, at, true);
  ok(x.pos === 2400 && x.dur === 3600 && x.started === true, 'no place on the element: the last place that played');
  ok(raw.pos === 0, 'the facts given are not changed');
  ok(P.markPlace(raw, at, false) === raw, 'the element has its place: as it is');
  ok(P.markPlace(raw, null, true) === raw, 'nothing played yet: as it is (a close then is no stop)');
  ok(P.markPlace(Object.assign({}, raw, {ended: true}), at, true).pos === 0, 'ended by itself: as it is');
  ok(P.markPlace(Object.assign({}, raw, {started: false, pos: 0, dur: 3600}), {pos: 900, dur: 0}, true).dur === 3600, 'a remembered place with no length keeps the element\'s');
  // the wiring: markInfo goes through markPlace with the switch / reload / not-started / no-metadata signs; timeupdate keeps markAt
  ok(/return markPlace\(x, s\.markAt, !!\(s\.switching \|\| s\.netWait \|\| s\.netBusy \|\| !s\.started \|\| !\(v\.readyState >= 1\) \|\| !\(m\.dur > 0\)\)\);/.test(SRC), 'markInfo uses markPlace');
  ok(/if \(s\.started && !s\.netWait && !s\.netBusy && !v\.seeking && s\.seekTo == null && v\.readyState >= 1\) \{ const m = markPos\(\); if \(m\.dur > 0 && m\.pos > 0 && !v\.ended\) s\.markAt = /.test(SRC), 'timeupdate keeps the last place that played');
}
// with the marks controller: a tracked video, the link dies at 40:00, the viewer closes while the next link is tried
{
  const M = require(path.join(WEB, 'marks.js'));
  let st = M.blank(), now = 1000000;
  const env = {read: () => JSON.parse(JSON.stringify(st)), write: (x) => { st = JSON.parse(JSON.stringify(x)); }, now: () => now, setTimeout: () => 1, clearTimeout() {}};
  const c = M.make(env);
  const base = {sid: 1, key: 'movie:603', dur: 8100, ended: false, paused: false, started: true, segs: [], title: 'Film', meta: {type: 'movie', id: '603'}};
  c.event('mark', Object.assign({}, base, {pos: 600}));
  const at = {pos: 2400, dur: 8100};
  // before 11.9.0: the switch emptied the element (pos 0, dur 0) and the close wrote a stop at 0:00
  now += 60000;
  c.event('close', P.markPlace(Object.assign({}, base, {pos: 0, dur: 0, paused: true}), at, true));
  ok(st.items['movie:603'].t === 2400 && st.items['movie:603'].lock === 2400, 'the close during the switch: the stop is at 40:00 (' + st.items['movie:603'].t + ')');
  const stops = st.hist['movie:603'].stops;
  ok(stops[stops.length - 1].t === 2400 && stops.every((s) => s.t !== 0), 'History has no 0:00 stop');
  // the next link is loading (started is false again): the close is still a stop at the place that played
  now += 60000;
  c.event('close', P.markPlace(Object.assign({}, base, {pos: 0, dur: 0, started: false}), {pos: 2500, dur: 8100}, true));
  ok(st.items['movie:603'].t === 2500, 'a close while the next link loads is a stop too');
}

// ---------------------------------------------------------------- 2. the auto-sync reader follows the link
{
  const i = SRC.indexOf('function autoSyncFor(x');
  const body = SRC.slice(i, SRC.indexOf('s.autoSync = S.autoSync(v,', i));
  ok(i > 0 && /const soundOf = async \(a, b, signal\) => \{[\s\S]*?const cx = aiCtx\(0\);/.test(body), 'the sound is read with the context of now');
  ok(/if \(reader && readFor !== cx\.src\) \{ try \{ reader\.close\(\); \}/.test(body) && /readFor = cx\.src; reader = await AF\.open\(cx\);/.test(body), 'another link: a new reader, the old one closed');
  ok(!/const cx = aiCtx\(0\);\s*let reader = null;/.test(body), 'no reader bound to the first link');
}

// ---------------------------------------------------------------- 3. the first pre-roll is given back on a failed link
{
  const i = SRC.indexOf('function preCancel()');
  const body = SRC.slice(i, SRC.indexOf('const preQ', i));
  ok(/const again = s\.preMain && !s\.started;/.test(body) && /if \(again\) \{ s\.pre = null; s\.preDone = false; s\.preAgain = true; \}/.test(body), 'preCancel re-arms the first pre-roll');
  ok(/rearm = !!s\.preAgain && !s\.started && !s\.preDone && !s\.pre;/.test(SRC) && /s\.preAgain = false;/.test(SRC), 'switchLink reads the re-arm once');
  ok(/if \(engWas && alive\(\) && !\(rearm && !o\.embed\)\) \{\s*if \(engSelf\) \{[^\n]*aiLate\(\); \}\s*else \{ try \{ engStart\(s\.swAt \|\| 0\); \}/.test(SRC), 'no engine start without the hold (the gate starts it at play())');   // 24/12: + engSelf (aiLate)
  // the gate itself: a spent gate (s.pre) lets play() through; a re-armed one (s.pre = null, preDone false) holds it again
  const g = SRC.slice(SRC.indexOf('function preGate()'), SRC.indexOf('function dryHold()'));
  ok(/if \(s\.pre\) return s\.pre\.active\(\) \? s\.pre\.request\(\) : false;\s*if \(s\.preDone\) return false;/.test(g), 'the gate: a spent pre-roll passes, a re-armed one runs again');
  // airesolve: a cancelled pre-roll never plays by itself (onGo is not called)
  const R = require(path.join(WEB, 'airesolve.js'));
  let went = 0;
  const pr = R.preroll({maxMs: 1000, onGo: () => { went++; }});
  pr.begin(); pr.request(); pr.cancel();
  ok(!pr.active() && went === 0, 'cancel does not play');
}

// ---------------------------------------------------------------- 4. the next-episode countdown says seconds
{
  ok(/pl_next_in: 'הפרק הבא בעוד %s שניות'/.test(SRC), 'he: seconds');
  ok(/pl_next_in: 'Next episode in %s s'/.test(SRC), 'en: s');
  ok(/pl_next_in: 'Следующая серия через %s с'/.test(SRC), 'ru: с');
}

console.log('t_player_1190 OK (' + n + ' checks)');
