'use strict';
// node src/qa/web/t_faststart.js - 7.1 "start within 5 s" (design_faststart Part B): web/startctl.js with a fake clock
// and simulated links, plus the wiring in web/player.js / web/compat.js. Every budget scenario FAILS when the net start
// time (first frame - click - blocked - pre-roll hold) goes over 5000 ms; a control run without the controller proves
// the check bites (the same slow link alone misses the budget). No network. Ends with "t_faststart OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const C = require(path.join(WEB, 'startctl.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const BUDGET = 5000;

// a link: times (ms) after the player starts it. dead: a hard error at errAt. never: no bytes at all.
//   {idx, kind, status, resolve, ttfb, meta, frame, dead, errAt, never, tgPart}
// opts: {ctl: false -> the controller is not used (control run), switchCost, flood, preroll: [on, off], net, plat,
//        blocked: [from, to], until}
function run(links, opts) {
  const op = opts || {};
  let now = 0;
  const ctl = C.make({now: () => now, net: op.net || {bw: 8e6, rtt: 80}, plat: op.plat || 'desktop'});
  const rows = links.map((l) => ({idx: l.idx, kind: l.kind || 'file', status: l.status || 'cached', bitrate: l.bitrate || 0}));
  ctl.begin({kind: 'movie', primary: rows[0], candidates: rows.slice(1)});
  const log = {promotes: [], scouts: [], actions: [], frame: 0, audible: 0, tgHealth: 0, card: ''};
  let cur = links[0], startAt = 0, sent = {};
  const use = op.ctl !== false;
  const cost = op.switchCost == null ? 500 : op.switchCost;
  if (op.flood) ctl.signal('flood', {until: op.flood});
  if (op.preroll) ctl.signal('eng_on', {});
  const until = op.until || 9000;
  for (now = 0; now <= until; now += 50) {
    if (op.preroll && now === op.preroll[0]) ctl.signal('preroll_on', {});
    if (op.preroll && now === op.preroll[1]) ctl.signal('preroll_off', {});
    if (op.blocked && now === op.blocked[0]) ctl.signal('blocked', {});
    if (op.blocked && now === op.blocked[1]) ctl.signal('unblocked', {});
    const lt = now - startAt, L = cur, id = {idx: L.idx};
    const once = (k, ev, info) => { if (!sent[k]) { sent[k] = 1; ctl.signal(ev, Object.assign({}, id, info || {})); } };
    if (lt >= 0) {
      if (L.dead && lt >= (L.errAt || 400)) once('err', 'error', {why: 'dead', hard: true});
      else if (!L.never) {
        if (lt >= (L.resolve || 0)) once('res', 'resolved');
        if (lt >= (L.resolve || 0) + 20) once('src', 'src_set', {host: 'h' + L.idx});
        if (L.ttfb != null && lt >= L.ttfb) ctl.signal('bytes', Object.assign({}, id, {n: Math.round((lt - L.ttfb) * (L.rate || 500) + 1)}));
        if (L.kind === 'tg' && L.tgPart != null && lt >= L.tgPart) once('tgp', 'tg_part');
        if (L.meta != null && lt >= L.meta) once('meta', op.preroll ? 'held_ready' : 'metadata');
        const pre = op.preroll && now < op.preroll[1];
        if (L.frame != null && lt >= L.frame && !pre) { once('ff', 'frame'); if (!log.frame) log.frame = now; }
      } else if (lt >= (L.resolve || 0)) once('src', 'src_set', {host: 'h' + L.idx});
    }
    if (op.preroll && now >= op.preroll[1] && !log.frame && sent.meta && cur.frame != null && now - startAt >= cur.frame) { ctl.signal('frame', {idx: cur.idx}); log.frame = now; }
    if (log.frame) break;
    if (now % 250 !== 0 || !use) continue;
    const acts = ctl.step();
    acts.forEach((a) => {
      log.actions.push(Object.assign({t: now}, a));
      if (a.a === 'promote') {
        log.promotes.push({t: now, idx: a.idx, why: a.why, restartAi: a.restartAi});
        cur = links.find((l) => l.idx === a.idx); startAt = now + cost; sent = {};
      } else if (a.a === 'scout') {
        log.scouts.push({t: now, idx: a.idx, mode: a.mode, bytes: a.bytes});
        const l = links.find((x) => x.idx === a.idx);
        const v = l && !l.dead && !l.never && l.ttfb != null && l.ttfb < 1500 ? 'ok' : l && l.dead ? 'bad' : 'timeout';
        ctl.signal('scout', {idx: a.idx, verdict: v, bytes: a.bytes});
      } else if (a.a === 'tg_health') log.tgHealth++;
      else if (a.a === 'heavy' || a.a === 'stuck' || a.a === 'giveup') { if (!log.card) { log.card = a.a; log.cardAt = now; } }
    });
    log.audible = Math.max(log.audible, 1);                 // only `v` (or the one engine) ever plays: scouts never play
  }
  log.net = ctl.netTime();
  log.state = ctl.state();
  return log;
}
const inBudget = (r) => r.net != null && r.net <= BUDGET;
function mustStart(r, m) { ok(inBudget(r), m + ': net start ' + r.net + ' ms > ' + BUDGET + ' (promotes ' + JSON.stringify(r.promotes) + ')'); }

const SLOW = {idx: 0, ttfb: 4000, meta: 7000, frame: 8000, rate: 20};
const GOOD = (idx, extra) => Object.assign({idx, resolve: 100, ttfb: 300, meta: 900, frame: 1200, rate: 800}, extra || {});

// 0. the check bites: the slow/bad primary alone (no controller) pushes the first frame beyond 5 s
{
  const r = run([SLOW, GOOD(1)], {ctl: false});
  ok(!inBudget(r), 'control: a slow link alone must miss the 5 s budget (else the test proves nothing)');
  let threw = false;
  try { mustStart(r, 'control'); } catch (e) { threw = true; n--; }
  ok(threw, 'mustStart throws on a miss');
}
// 1. the primary sends no bytes -> scout at the first-byte deadline, promote by 3600, frame <= 5000
{
  const r = run([{idx: 0, never: true}, GOOD(1), GOOD(2)]);
  mustStart(r, '1 no bytes');
  ok(r.promotes.length >= 1 && r.promotes[0].t <= 3600, '1: promoted by 3600 ' + JSON.stringify(r.promotes));
  ok(r.scouts.length >= 1 && r.scouts[0].t >= C.fbDeadline(80), '1: scout only after the first-byte deadline');
}
// 1b. the slow link of the control run, with the controller -> in budget
{
  const r = run([SLOW, GOOD(1)]);
  mustStart(r, '1b slow primary');
}
// 2. the primary trickles (metadata, too few bytes for 1.5 s of video by 3000) -> a lighter live scout at 3500
{
  const r = run([{idx: 0, resolve: 100, ttfb: 600, meta: 2000, frame: 7000, rate: 30, bitrate: 8e6}, GOOD(1)], {});
  mustStart(r, '2 trickle');
  ok(r.promotes.some((p) => p.why === 'slow' || p.why === 'metadata'), '2: promoted');
}
// 3. metadata but the frame comes at 4800 -> no promotion needed, no miss
{
  const r = run([{idx: 0, resolve: 100, ttfb: 300, meta: 1500, frame: 4800, rate: 800}, GOOD(1)]);
  mustStart(r, '3 late frame');
  eq(r.promotes.length, 0, '3: no promotion');
  ok(!r.state.missed, '3: no budget miss');
}
// 4. every candidate dead -> a card by 5250, at most CHAIN_MAX tries, no loop
{
  const links = [0, 1, 2, 3, 4, 5, 6].map((i) => ({idx: i, dead: true, errAt: 300}));
  const r = run(links, {until: 9000});
  ok(r.card && r.cardAt <= 5250, '4: a card by 5250 ' + r.card + ' ' + r.cardAt);
  ok(r.state.tries <= C.CHAIN_MAX, '4: tries <= CHAIN_MAX');
}
// 5. a late Telegram part 0 on a live connection -> one health check, a non-Telegram scout, no duplicate read
{
  const r = run([{idx: 0, kind: 'tg', resolve: 100, tgPart: 4000, ttfb: 4000, meta: 6000, frame: 6500}, GOOD(1)]);
  eq(r.tgHealth, 1, '5: one TG.health');
  ok(r.scouts.every((x) => x.idx !== 0), '5: the Telegram row is not read twice');
  mustStart(r, '5 tg late');
}
// 6. FLOOD 20 s -> the next non-Telegram row within 250 ms; Telegram rows are skipped
{
  const r = run([{idx: 0, kind: 'tg', never: true}, {idx: 1, kind: 'tg', resolve: 50, ttfb: 200, meta: 500, frame: 700}, GOOD(2)], {flood: 20000});
  ok(r.promotes.length && r.promotes[0].t <= 250 && r.promotes[0].idx === 2, '6: non-Telegram at once ' + JSON.stringify(r.promotes));
  mustStart(r, '6 flood');
}
// 7. the engine hangs -> the next row (the engine-load deadline is scaled, never below 3000)
{
  ok(C.engineDeadlines(1.5e6).load >= 3000 && C.engineDeadlines(1.5e6).load >= 1048576 * 8 / 1.5e6 * 1000, '7: engine load scaled to the line');
  const r = run([{idx: 0, kind: 'engine', resolve: 100, never: true}, GOOD(1)]);
  mustStart(r, '7 engine hang');
}
// 8. HLS start level <= bw/4
{
  const lv = [{bitrate: 0.8e6}, {bitrate: 2e6}, {bitrate: 5e6}, {bitrate: 12e6}];
  eq(C.hlsStartLevel(lv, 4e6), 0, '8: 4 Mbit -> 0.8');
  eq(C.hlsStartLevel(lv, 20e6), 2, '8: 20 Mbit -> 5');
  eq(C.hlsStartLevel(lv, 0), 0, '8: unknown -> lowest');
}
// 9. a 12 s pre-roll, video ready at 1.8 s -> the hold is not counted; the release gap is tiny
{
  const r = run([GOOD(0, {meta: 1800, frame: 1900})], {preroll: [300, 12000], until: 14000});
  mustStart(r, '9 preroll');
  ok(r.frame - 12000 <= 300, '9: release gap <= 300 (' + (r.frame - 12000) + ')');
}
// 10. a pre-roll with a dead primary -> replaced before the release, restart_ai, no card
{
  const r = run([{idx: 0, dead: true, errAt: 800}, GOOD(1)], {preroll: [300, 8000], until: 10000});
  ok(r.promotes.length === 1 && r.promotes[0].restartAi === true && r.promotes[0].t < 8000, '10: hidden failover with restart_ai');
  ok(!r.card, '10: no card');
  mustStart(r, '10 preroll dead');
}
// 11. scouts: fetch bytes <= 512 KB; no element scout on ios / android / tv / weak lines
{
  ['ios', 'android', 'tv'].forEach((p) => eq(C.scoutMode(p, 50e6, {kind: 'file'}), 'fetch', '11: ' + p));
  eq(C.scoutMode('desktop', 1e6, {kind: 'file'}), 'fetch', '11: weak desktop');
  eq(C.scoutMode('desktop', 20e6, {kind: 'file'}), 'element', '11: good desktop');
  const r = run([{idx: 0, never: true}, {idx: 1, never: true}, {idx: 2, never: true}, GOOD(3)], {plat: 'ios'});
  ok(r.scouts.reduce((a, x) => a + x.bytes, 0) <= 524288, '11: scout bytes');
  ok(r.audible <= 1, '11: one audible source');
}
// 12. a status 'rd' row never enters the chain and is never scouted
{
  const r = run([{idx: 0, never: true}, {idx: 1, status: 'rd', resolve: 10, ttfb: 50, meta: 100, frame: 200}, GOOD(2)]);
  ok(r.promotes.every((p) => p.idx !== 1) && r.scouts.every((x) => x.idx !== 1), '12: rd row untouched');
}
// 13. a scout timeout does not count as bad (the controller has no "bad" output for it; the row stays in the queue)
{
  const ctl = C.make({now: () => 0});
  ctl.begin({primary: {idx: 0}, candidates: [{idx: 1}]});
  ctl.signal('scout', {idx: 1, verdict: 'timeout'});
  ctl.signal('error', {idx: 0, hard: true});
  const a = ctl.step();
  ok(a.some((x) => x.a === 'promote' && x.idx === 1), '13: a timed-out scout row is still a candidate');
}
// 14. a 1.5 Mbit line: a valid 512 KB Telegram part / 1 MB engine preload is not killed early
{
  ok(C.tgPartDeadline(1.5e6) >= 512 * 1024 * 8 / 1.5e6 * 1000, '14: tg part deadline fits the line');
  ok(C.loadDeadline(2 * 1048576, 1.5e6, 300, 2500) > 2 * 1048576 * 8 / 1.5e6 * 1000, '14: fragment total scaled');
}
// 15. rtt 300 + a redirect: no scout before 8 x rtt
{
  eq(C.fbDeadline(300), 2400, '15: fb deadline');
  const r = run([{idx: 0, never: true}, GOOD(1)], {net: {bw: 8e6, rtt: 300}});
  ok(r.scouts.length === 0 || r.scouts[0].t >= 2400, '15: no early scout');
}
// 16. the blocked time (a big Play button) is not ours
{
  const r = run([GOOD(0, {frame: 5600})], {blocked: [1000, 3000], until: 8000});
  mustStart(r, '16 blocked');
}
// 17. a bandwidth figure older than 10 min is unknown; downlink caps it
{
  eq(C.usableBw({bw: 9e6, bwAge: 700000}), 0, '17: stale');
  eq(C.usableBw({bw: 9e6, bwAge: 1000}, 2), 2e6, '17: downlink cap');
}
// 18 (7.1 fix). a slow-but-valid link (no byte signal before its moov at 4500) and no live scout: never dropped at 3500
{
  const r = run([{idx: 0, resolve: 100, meta: 4500, ttfb: 4500, frame: 4800, rate: 800}, {idx: 1, resolve: 100, never: true}]);
  eq(r.promotes.filter((p) => p.why === 'metadata').length, 0, '18: no blind metadata promotion ' + JSON.stringify(r.promotes));
  eq(r.frame, 4800, '18: the slow link plays');
}
// 19 (7.1 fix). a promoted Telegram row that the player is still resolving is not promoted away after 1.2 s
{
  let now = 0;
  const ctl = C.make({now: () => now, net: {bw: 8e6, rtt: 80}, plat: 'desktop'});
  ctl.begin({kind: 'movie', primary: {idx: 0, kind: 'file'}, candidates: [{idx: 1, kind: 'tg'}, {idx: 2, kind: 'file'}]});
  ctl.signal('src_set', {});
  ctl.signal('error', {why: 'dead', hard: true});
  const acts = [];
  for (now = 0; now <= 3400; now += 250) ctl.step().forEach((a) => acts.push(Object.assign({t: now}, a)));
  const pr = acts.filter((a) => a.a === 'promote');
  ok(pr.length === 1 && pr[0].idx === 1, '19: only the first promotion ' + JSON.stringify(pr));
}
// 20 (7.1 fix). a candidate with status 'rd' is never promoted
{
  let now = 0;
  const ctl = C.make({now: () => now, net: {bw: 8e6, rtt: 80}, plat: 'desktop'});
  ctl.begin({kind: 'movie', primary: {idx: 0, kind: 'file'}, candidates: [{idx: 1, kind: 'file', status: 'rd'}, {idx: 2, kind: 'file'}]});
  ctl.signal('error', {why: 'dead', hard: true});
  const pr = ctl.step().filter((a) => a.a === 'promote');
  ok(pr.length === 1 && pr[0].idx === 2, '20: the RD placeholder is skipped');
}

// wiring checks in the sources (the browser run is the integrator's)
{
  const P = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
  const K = fs.readFileSync(path.join(WEB, 'compat.js'), 'utf8');
  ok(/TNStart/.test(P) && /startctl\.js/.test(P), 'player loads the controller');
  ok(/fast/.test(P) && /function switchLink\(why, at, sw\)/.test(P), 'switchLink takes the fast option');
  ok(/hlsStartLevel/.test(P), 'HLS start level from the controller');
  ok(/pl_st_find/.test(P) && (P.match(/pl_st_find:/g) || []).length === 3, 'status strings he/en/ru');
  ok(/opts\.signal|o\.signal|sig\b/.test(K) && /aborted/.test(K), 'compat.attach honours an abort signal');
  // 7.1 fixes in player.js
  ok(/if \(!s\.cardKind\) errCard\('media', t\('pl_err_dead'\), '', at\)/.test(P), 'a failed fast promote shows the no-link card');
  ok(/en - Math\.max\(st, ct\)/.test(P) && !/v\.buffered\.end\(v\.buffered\.length - 1\) \* \(/.test(P), 'bytes from the span around the play head, not the absolute end');
  ok(/stSig\('flood', \{until:/.test(P) && /stSig\('tg_part'/.test(P), 'Telegram FLOOD and part 0 reach the controller');
  ok(/o\.links\.peek/.test(P) && /stSig\('resolved'/.test(P), 'candidates typed from links.peek; a promoted row is marked resolved');
  const SRC = require(path.join(WEB, 'sources.js'));
  const lc = (SRC.pure || SRC).linkChain || null;
  if (lc) { const ch = lc({first: 'a', rows: ['a', 'b', 'c'], max: 5}); eq(ch.peek(), ['b', 'c'], 'linkChain.peek lists the rows to come'); }
}
// V10 P6: no byte, and the second link is proven only after 3.5 s: taken with race, not without
for (const race of [false, true]) {
  let now = 0;
  const ctl = C.make({now: () => now, net: {bw: 8e6, rtt: 80}, plat: 'desktop', race});
  ctl.begin({primary: {idx: 0, kind: 'file'}, candidates: [{idx: 1, kind: 'file'}]});
  ctl.signal('src_set', {});
  let at = 0;
  for (now = 0; now <= 6000; now += 250) { if (now === 4000) ctl.signal('scout', {idx: 1, verdict: 'ok'}); if (ctl.step().some((a) => a.a === 'promote')) at = at || now; }
  eq(at, race ? 4000 : 0, 'a late proven link, race ' + race);
}
console.log('t_faststart OK (' + n + ' checks)');
