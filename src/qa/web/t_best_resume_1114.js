'use strict';
// node src/qa/web/t_best_resume_1114.js - 11.14.0, two owner decisions:
//  1. "קישור עם כתוביות מובנות בעברית וגם איכות ומהירות בינונית ומעלה יהיה בכרטיס 'הכי טוב'" - a link with Hebrew
//     subtitles inside the file whose picture (720p+) and speed (recOf's speed points >= 12.5 of 25) are medium or better
//     takes the best card (web/sources.js heCardOk / heCardPick; the Kodi ladder's best mark: bnwin_core.best_index);
//     none qualifies -> the card's old choice. 11.14.1: without Hebrew subtitles 1080p+ qualifies too, and a speed must
//     be measured (t_best_1141.js).
//  2. "רגע בו הניגון נעצר יהיה תמיד הכי חזק" - the newest stop wins: a resume point of the player saved after the mark's
//     last stop beats the lock (web/marks.js 'start', placeOf), a stop / Mark after it is newer again.
// No network, no browser. Ends with "t_best_resume_1114 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');

// ---- 1. the best card (sources.js)
const S = require(path.join(WEB, 'sources.js'));
S.bestRows([], '', 0, 0);                         // no measured connection, no running time
// 11.14.1 (owner): no more guessing - a speed must be measured (a test's rate), and a link without Hebrew subtitles inside
// takes the card at 1080p or more (t_best_1141.js has the whole new rule); the rows here carry a measured fast test
const he = (o) => Object.assign({label: 'Movie.2023.1080p.WEB-DL HebSub.mkv', quality: 1080, status: 'tg', size: 0, probe: {ok: true, mbit: 20}}, o);
ok(S.heCardOk(he()), '1080p, Hebrew subtitles inside, measured fast: qualifies');
ok(!S.heCardOk(he({probe: null})), '11.14.1: speed not measured yet: not before the check answers');
ok(S.heCardOk(he({label: 'Movie.2023.720p מתורגם', quality: 720})), '720p is medium');
ok(S.heCardOk(he({label: 'Movie.2023.2160p HebSub', quality: 2160})), '4K is above medium');
ok(!S.heCardOk(he({label: 'Movie.2023.480p HebSub', quality: 480})), '480p is below medium');
ok(!S.heCardOk(he({label: 'Movie.2023 HebSub', quality: 0})), 'a quality the name does not give is not known to be medium');
ok(S.heCardOk(he({label: 'Movie.2023.1080p.WEB-DL.mkv'})), '11.14.1: no Hebrew subtitles inside, but 1080p (high): qualifies');
ok(!S.heCardOk(he({label: 'Movie.2023.720p.WEB-DL.mkv', quality: 720})), '11.14.1: no Hebrew subtitles inside and 720p: not enough');
ok(!S.heCardOk(he({label: 'Movie.2023.720p ללא תרגום', quality: 720})), '"no subtitles" in the name and 720p: not enough');
ok(!S.heCardOk(he({probe: {ok: true, mbit: 1}})), 'measured far slower than a 1080p file needs (6 Mbit): below medium');
ok(S.heCardOk(he({probe: {ok: true, mbit: 7}})), 'measured a bit faster than the file needs: medium');
ok(S.heCardOk(he({probe: {ok: true, mbit: 20}})), 'measured fast: above medium');
ok(!S.heCardOk(he({dead: true})), 'a dead link never');
eq(S.recOf(he({probe: {ok: true, mbit: 20}}), '', 0, 0).speed, 25, 'recOf gives its speed points');
S.bestRows([], '', 2e6, 0);                       // this connection: 2 Mbit/s - a 1080p file (6 Mbit) is too slow
ok(!S.heCardOk(he()), 'a slow connection: the speed is below medium');
eq(S.heCardState(he({probe: null})), 'no', 'a connection known to be too slow decides without a check');
ok(S.heCardOk(he({label: 'Movie.2023.720p HebSub', quality: 720, probe: {ok: true, mbit: 20}})) === false, '720p needs 3 Mbit: 2 Mbit is below medium');
S.bestRows([], '', 0, 0);
{
  const plain = {label: 'Movie.2023.2160p.REMUX.mkv', quality: 2160, status: 'tg', probe: {ok: true, mbit: 50}};
  const low = he({label: 'Movie.2023.480p HebSub', quality: 480});
  // a: its rate measured on this device's torrent engine (a verified swarm), not tested; b: tested good
  const a = he({label: 'Movie.2023.1080p HebSub A', probe: null, status: 'torrent', hash: 'aa', p2p: {state: 'verified', rate: 3e6}});
  const b = he({label: 'Movie.2023.720p HebSub B', quality: 720, probe: {ok: true, mbit: 9}});
  ok(S.heCardOk(a), 'a measured swarm rate is a measured speed');
  eq(S.heCardPick([plain, low, a, b], () => true), b, 'among the qualifying Hebrew rows the tested-good one first');
  eq(S.heCardPick([plain, low, a], () => true), a, '11.14.1: Hebrew subtitles inside first, then the list order (the 4K row without them waits)');
  eq(S.heCardPick([plain, low], () => true), plain, '11.14.1: no Hebrew row qualifies: a 4K row without subtitles does');
  eq(S.heCardPick([low], () => true), null, 'none qualifies: null (the card keeps its old choice)');
  eq(S.heCardPick([a, b], (r) => r !== b), a, 'a row the card may not take (not usable) is skipped');
}
{
  const src = rd('sources.js');
  ok(/const hePool = ar\.one \? ar\.top \|\| \[\] : cardPool;/.test(src) && /const heBest = heCardPick\(hePool, usable\);[\s\S]{0,400}?\n\s*const best = (?:hePool\.find\(\(r\) => r\.tagged && usable\(r\)\) \|\| )?(?:ownerBest \|\| )?heBest \|\| \(/.test(src), 'the card: the Hebrew rule first, the old choice when none qualifies');
  ok(/cardPool = bestRowsNow\.concat\(rest\.filter/.test(src), 'the pool: the rows on the screen first, then the ones behind "show more"');
  ok(/const early = heWait\.length \? null : heBest \? \(heBest\.probe && heBest\.probe\.ok === true \? heBest : null\) : shown\.find/.test(src), 'automatic play follows the card (11.14.1: not while it waits on a check)');
  ok(src.indexOf('// 11.14.0') > 0, 'the change is marked');
}

// ---- 2. the newest stop wins (marks.js + player.js)
const M = require(path.join(WEB, 'marks.js'));
function rig() {
  let st = M.blank(), clock = 1e12;
  const env = {read: () => JSON.parse(JSON.stringify(st)), write: (x) => { st = JSON.parse(JSON.stringify(x)); }, now: () => clock,
    setTimeout: () => 1, clearTimeout: () => {}};
  return {c: M.make(env), st: () => st, at: (ms) => { clock += ms; return clock; }, now: () => clock};
}
const info = (o) => Object.assign({sid: 1, key: 'movie:603', pos: 0, dur: 7200, ended: false, paused: false, started: true, segs: [], title: 'Film'}, o);
{
  const R = rig();
  R.c.event('mark', info({pos: 600}));            // Mark at 10:00
  const markAt = R.now();
  eq(R.c.event('start', info({sid: 2})), {t: 600, d: 7200}, 'no resume point: the lock');
  eq(R.c.event('start', info({sid: 2, resume: {t: 1200, d: 7200, at: markAt - 5000}})), {t: 600, d: 7200}, 'a resume point older than the mark: the lock');
  eq(R.c.event('start', info({sid: 2, resume: {t: 600, d: 7200, at: markAt}})), {t: 600, d: 7200}, 'the same moment (the close saves both): the lock');
  eq(R.c.event('start', info({sid: 2, resume: {t: 1200, d: 7200, at: R.at(60000)}})), null,
    'playback went on to 20:00 and stopped without a close: the resume point is newer - no lock, the player starts at 20:00');
  eq(R.c.event('start', info({sid: 2, resume: null})), {t: 600, d: 7200}, 'no usable resume point (too early / watched): the lock');
  // a Mark after that stop is the newest event again
  R.at(1000);
  R.c.event('mark', info({pos: 300}));
  eq(R.c.event('start', info({sid: 3, resume: {t: 1200, d: 7200, at: R.now() - 1000}})), {t: 300, d: 7200}, 'a Mark after the stop: the mark wins');
  // a close after it: the close is the stop
  R.at(1000);
  R.c.event('close', info({pos: 2400}));
  eq(R.c.event('start', info({sid: 4, resume: {t: 2400, d: 7200, at: R.now() - 1}})), {t: 2400, d: 7200}, 'a close: the stop moment');
  // a History row picked just now is the newest choice
  R.c.playFrom('movie:603', 150, 7200);
  eq(R.c.event('start', info({sid: 5, resume: {t: 3000, d: 7200, at: R.now()}})), {t: 150, d: 7200}, 'a History row chosen now: that place');
}
{
  // the card of Continue watching (placeOf)
  const it = {key: 'movie:603', lock: 600, t: 600, d: 7200, at: 1000};
  eq(M.placeOf(it, null), {t: 600, d: 7200}, 'no resume point: the lock');
  eq(M.placeOf(it, {t: 1200, d: 7200, at: 900}), {t: 600, d: 7200}, 'an older resume point: the lock');
  eq(M.placeOf(it, {t: 1200, d: 7200, at: 2000}), {t: 1200, d: 7200}, 'a newer resume point: the stop moment');
  eq(M.placeOf({key: 'movie:603', lock: null, t: 600, d: 7200, at: 1000}, {t: 3000, d: 0, at: 5000}), {t: 3000, d: 7200}, 'the lock used, played on: the newest place; a missing length from the item');
  eq(M.placeOf({key: 'movie:603', lock: null, t: 600, d: 7200, at: 1000}, null), {t: 600, d: 7200}, 'the lock used, nothing newer: the last stop');
  eq([M.resumeOk({t: 20, d: 7200}), M.resumeOk({t: 7000, d: 7200}), M.resumeOk({t: 100, d: 0}) && 1], [null, null, 1], 'the player\'s resume-point rule (over 30 s, under 95 %)');
  const src = rd('marks.js');
  ok(/const pl = shown\(it\), lock = pl\.t, dd = pl\.d;/.test(src), 'the Continue watching page draws the newest place');
  ok(/root\.TNMarks = Object\.assign\(\{\}, core, \{event, shown,/.test(src), 'TNMarks.shown for the other screens');
}
{
  const pl = rd('player.js');
  ok(/if \(ev === 'start' && info\) info\.resume = resumeOf\(s\.key\);/.test(pl), 'player: the start is told this browser\'s resume point');
  ok(/const rp = s\.live \? null : \(markEv\(s, 'start'\) \|\| resumeOf\(s\.key\)\)/.test(pl), 'player: no lock -> the resume point');
}
{
  // the sync: Continue watching items merge newest-wins by time (a newer stop of another device wins)
  const WSm = require(path.join(WEB, 'websync.js'));
  const SD = require(path.join(WEB, 'syncdoc.js'));
  const WS = WSm.make ? WSm.make(SD) : WSm;
  if (WS && typeof WS.marksMerge === 'function') {
    const a = {v: 1, u: {u1: {items: {'movie:603': {key: 'movie:603', lock: 600, t: 600, d: 7200, at: 1000, ch: 1000}}}}};
    const b = {v: 1, u: {u1: {items: {'movie:603': {key: 'movie:603', lock: 2400, t: 2400, d: 7200, at: 3000, ch: 3000}}}}};
    eq(WS.marksMerge(a, b, null, 4000).u.u1.items['movie:603'].lock, 2400, 'sync: the newer stop of the other device wins');
    eq(WS.marksMerge(b, a, null, 4000).u.u1.items['movie:603'].lock, 2400, 'sync: an older copy never moves the stop back');
  }
}

// ---- 3. the Kodi twin: the ladder's best mark (bnwin_core.best_index)
{
  const lib = path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'lib');
  const py = [
    'import sys, json', 'sys.path.insert(0, ' + JSON.stringify(lib) + ')', 'import bnwin_core as c',
    'it = lambda f, l: {"file": f, "label": l}',
    'g = [("telescope", "TG", [it("a", "Film.2160p.REMUX.mkv"), it("b", "Film.480p מתורגם"), it("c", "Film.1080p מתורגם"), it("d", "Film.720p ללא תרגום")])]',
    'r1 = c.ladder_rows(g)',
    'g2 = [("telescope", "TG", [it("a", "Film.2160p.REMUX.mkv"), it("b", "Film.480p מתורגם")])]',
    'r2 = c.ladder_rows(g2)',
    'g3 = [("x", "X", [it("a", "Film.1080p HebSub")])]',
    'r3 = c.ladder_rows(g3)',
    'print(json.dumps([[r["file"] for r in r1 if r["best"]], [r["file"] for r in r2 if r["best"]], [r["file"] for r in r3 if r["best"]]]))',
  ].join('\n');
  const x = cp.spawnSync('python3', ['-c', py], {encoding: 'utf8'});
  if (x.error) console.log('(python3 not found: the Kodi check skipped)');
  else {
    assert.strictEqual(x.status, 0, x.stderr);
    eq(JSON.parse(x.stdout.trim()), [['c'], ['a'], []], 'Kodi ladder: the 1080p translated row takes the best mark; none -> the first row; an unknown-state row never');
  }
}
console.log('t_best_resume_1114 OK (' + n + ' checks)');
