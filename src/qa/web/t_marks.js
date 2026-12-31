'use strict';
// 11.6.0: Continue watching (web/marks.js) - the marks, the lock for the next playback only, the stops (closed before the
// end credits, 15 minutes paused, Mark), the end (credits / ended -> out of the list, History keeps it), and the
// player's hooks (web/player.js).     node t_marks.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const M = require(path.join(WEB, 'marks.js'));
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); };
const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };

// ---- the end credits
eq(M.creditsAt(7200, []), 6840, 'a film: the last 5 % (the app\'s "watched" rule)');
eq(M.creditsAt(1320, []), 1140, 'an episode: the last 3 minutes');
eq(M.creditsAt(300, []), 240, 'a short video: never before 80 %');
eq(M.creditsAt(7200, [{kind: 'credits', start: 6600, end: 7200}]), 6600, 'the credits segment the player knows');
eq(M.creditsAt(7200, [{kind: 'credits', start: 600, end: 700}, {kind: 'intro', start: 6000, end: 6100}]), 6840, 'a "credits" chapter in the first half / an intro do not count');
ok(M.finished(100, 0, [], true), 'ended by itself = finished');
ok(!M.finished(6000, 7200, [], false) && M.finished(6900, 7200, [], false), 'inside the credits = finished');
ok(!M.finished(500, 0, [], false), 'no duration: not finished');

// ---- the controller, with a fake clock and fake timers
function rig() {
  let st = M.blank(), now = 1000000, timers = [], tid = 0;
  const env = {read: () => JSON.parse(JSON.stringify(st)), write: (x) => { st = JSON.parse(JSON.stringify(x)); }, now: () => now,
    setTimeout: (f, ms) => { tid++; timers.push({id: tid, at: now + ms, f}); return tid; }, clearTimeout: (id) => { timers = timers.filter((x) => x.id !== id); }};
  const c = M.make(env);
  const tick = (ms) => { now += ms; const due = timers.filter((x) => x.at <= now); timers = timers.filter((x) => x.at > now); due.forEach((x) => x.f()); };
  return {c, st: () => st, tick, timers: () => timers.length};
}
const info = (o) => Object.assign({sid: 1, key: 'tv:1399:1:2', pos: 0, dur: 3600, ended: false, paused: false, started: true, segs: [],
  title: 'Show', sub: 'S01E02', poster: 'https://x/p.jpg', history: {key: 'tv:1399:1:2', label: 'Show · 1x02', thumb: 'https://x/p.jpg'},
  meta: {type: 'tv', id: '1399', season: 1, episode: 2, title: 'Show', release: 'Show.S01E02.1080p', show: {big: 'object'}}}, o);
{
  const R = rig();
  // not marked: not tracked
  R.c.event('close', info({pos: 600}));
  eq(Object.keys(R.st().items), [], 'an unmarked video is not tracked');
  eq(R.c.event('start', info()), null, 'nothing to start at');
  // Mark at 12:34
  const r = R.c.event('mark', info({pos: 754.4}));
  eq(r, {t: 754, credits: false}, 'Mark: the time');
  const it = R.st().items['tv:1399:1:2'];
  eq([it.lock, it.title, it.sub, it.meta.season, it.meta.show], [754, 'Show', 'S01E02', 1, undefined], 'the item: lock + what draws / reopens it (no big objects)');
  eq(R.st().hist['tv:1399:1:2'].stops.map((x) => [x.t, x.why]), [[754, 'mark']], 'History: the mark');
  // closed right after: the same place is not written twice
  R.c.event('close', info({pos: 755}));
  eq(R.st().hist['tv:1399:1:2'].stops.length, 1, 'the same place (within 2 s) is one stop');
  // the next playback starts at the lock and consumes it
  eq(R.c.event('start', info({sid: 2})), {t: 755, d: 3600}, 'next playback: starts at the lock');
  R.c.event('playing', info({sid: 2, pos: 755}));
  eq(R.st().items['tv:1399:1:2'].lock, null, 'the lock is for the next playback only (consumed when it starts)');
  eq(R.c.event('start', info({sid: 3})), null, 'a third playback: no lock until the next stop');
  // pause: 15 minutes exactly, cancelled by play
  R.c.event('pause', info({sid: 2, pos: 1000, paused: true}));
  R.tick(14 * 60 * 1000);
  R.c.event('play', info({sid: 2, pos: 1000}));
  R.tick(5 * 60 * 1000);
  eq(R.st().hist['tv:1399:1:2'].stops.length, 1, 'a pause shorter than 15 minutes is no stop');
  const cur = info({sid: 2, pos: 1200, paused: true});
  R.c.event('pause', cur, () => cur);
  R.tick(15 * 60 * 1000 - 1);
  eq(R.st().hist['tv:1399:1:2'].stops.length, 1, 'not before 15:00');
  R.tick(1);
  eq(R.st().hist['tv:1399:1:2'].stops.map((x) => [x.t, x.why]), [[754, 'mark'], [1200, 'pause']], '15 minutes paused: a stop');
  eq(R.st().items['tv:1399:1:2'].lock, 1200, 'the lock moved to the newest stop');
  eq(R.timers(), 0, 'the timer fires once');
  // a 'playing' of the same playback (after the pause) does not consume the new lock
  R.c.event('playing', info({sid: 2, pos: 1200}));
  eq(R.st().items['tv:1399:1:2'].lock, 1200, 'the lock set during a playback waits for the NEXT playback');
  // a playback that never started does not touch it
  R.c.event('close', info({sid: 4, pos: 0, started: false}));
  eq(R.st().items['tv:1399:1:2'].lock, 1200, 'a player closed before the picture started: no stop, the lock stays');
  // closed before the credits: a stop
  R.c.event('close', info({sid: 2, pos: 2500}));
  eq([R.st().items['tv:1399:1:2'].lock, R.st().hist['tv:1399:1:2'].stops.length], [2500, 3], 'closed before the credits: a stop, the lock moves');
  // closed inside the credits: finished
  R.c.event('close', info({sid: 5, pos: 3500}));
  ok(!R.st().items['tv:1399:1:2'], 'closed inside the end credits: out of Continue watching');
  // 11.8.1 (owner's answer 3): the finished viewing leaves History for the Google Drive outbox, with all its stops
  const h = R.st().out['tv:1399:1:2'];
  ok(!R.st().hist['tv:1399:1:2'] && h.done > 0 && h.stops[h.stops.length - 1].why === 'end' && h.stops.length === 4, 'finished: out of History, the outbox keeps the stops + "finished"');
  eq(R.c.event('start', info({sid: 6})), null, 'the mark is gone');
  R.c.event('close', info({sid: 6, pos: 900}));
  ok(!R.st().items['tv:1399:1:2'], 'not tracked after the end');
}
{
  const R = rig();
  R.c.event('mark', info({pos: 100}));
  R.c.event('pause', info({pos: 3599, paused: true}), () => info({pos: 3599, paused: true, ended: true}));
  R.c.event('ended', info({pos: 3600, ended: true}));
  ok(!R.st().items['tv:1399:1:2'] && R.timers() === 0, 'ended by itself: out of the list, no pause timer left');
  // a pause timer whose player is gone (another session) does nothing
  R.c.event('mark', info({pos: 100}));
  R.c.event('pause', info({sid: 1, pos: 200, paused: true}), () => info({sid: 9, pos: 200, paused: true}));
  R.tick(15 * 60 * 1000);
  eq(R.st().hist['tv:1399:1:2'].stops.filter((x) => x.why === 'pause').length, 0, 'the 15-minute stop belongs to its own playback');
  // a row of History: the next playback starts there, once
  R.c.playFrom('tv:1399:1:2', 321, 3600);
  eq(R.c.event('start', info({sid: 11})), {t: 321, d: 3600}, 'History row: start at that time');
  R.c.event('playing', info({sid: 11}));
  eq(R.c.event('start', info({sid: 12})), null, 'once (the row is used; the lock was consumed too)');
  R.c.playFrom('tv:1399:1:2', 50, 0);
  R.tick(11 * 60 * 1000);
  eq(R.c.event('start', info({sid: 13})), null, 'a History row not played within 10 minutes is forgotten');
  // Mark inside the credits says so
  eq(R.c.event('mark', info({pos: 3500})), {t: 3500, credits: true}, 'Mark in the credits');
  // remove
  M.remove(R.st(), 'x');
  const s2 = M.remove(R.st(), 'tv:1399:1:2');
  ok(!s2.items['tv:1399:1:2'] && s2.hist['tv:1399:1:2'], 'Remove: out of the list, still in History');
}
{
  // caps: 50 stops per video; newest first. 11.8.0: History holds every video (it kept 200) within a size budget:
  // over it the oldest go first, never one still in Continue watching
  let st = M.blank();
  for (let i = 0; i < 205; i++) st = M.addStop(st, info({key: 'movie:' + i, pos: 100}), 'mark', 1000 + i);
  eq(Object.keys(st.hist).length, 205, 'History keeps every video (11.8.0: not only 200)');
  ok(M.MAX_HIST >= 5000 && M.HIST_CHARS >= 1000000, '11.8.0: History limited by size, not by 200');
  for (let i = 0; i < 100; i++) st = M.finish(st, 'movie:' + i, 3000 + i);
  ok(Object.keys(st.gone).length === 100, 'finished: tombstones');
  eq([Object.keys(st.hist).length, Object.keys(st.out).length], [105, 100], '11.8.1: finished -> the outbox, out of History');
  for (let i = 100; i < 150; i++) delete st.items['movie:' + i];
  const size = JSON.stringify(st.hist).length;
  M.trimHist(st, Math.floor(size / 2));
  ok(JSON.stringify(st.hist).length <= size / 2 || Object.keys(st.hist).length === 55, 'over the size budget: cut');
  ok(!st.hist['movie:100'] && st.hist['movie:204'] && st.hist['movie:150'], 'the oldest go first; the ones in Continue watching stay');
  for (let i = 100; i < 205; i++) st = M.remove(st, 'movie:' + i, 9000 + i);
  ok(Object.keys(st.gone).length <= 300 && st.gone['movie:204'], 'tombstones: the newest 300');
  for (let i = 0; i < 205; i++) st = M.addStop(st, info({key: 'movie:' + i, pos: 100}), 'mark', 20000 + i);
  for (let i = 0; i < 60; i++) st = M.addStop(st, info({key: 'movie:204', pos: 200 + i * 10}), 'close', 5000 + i);
  eq(st.hist['movie:204'].stops.length, 50, '50 stops per video');
  eq(M.norm(null), M.blank(), 'a broken store reads as empty');
  eq(M.norm({items: [], hist: 'x'}), M.blank(), 'wrong shapes read as empty');
}

// ---- the wiring
const pl = rd('player.js'), app = rd('app.js'), sw = rd('sw.js'), src = rd('marks.js'), css = rd('style.css');
ok(/ze\.append\(markB, otherB, guideB, chansB, nextB, fullB\)/.test(pl), 'player: Mark sits left of Links (the bottom row is LTR)');
ok(/const rp = s\.live \? null : \(markEv\(s, 'start'\) \|\| resumeOf\(s\.key\)\)/.test(pl), 'player: the lock is the place to start at');
for (const ev of ['close', 'playing', 'play', 'pause', 'ended', 'mark']) ok(pl.indexOf("markEv(s, '" + ev + "')") > 0, 'player tells marks: ' + ev);
{
  const end = pl.slice(pl.indexOf('  function end(keepState) {'), pl.indexOf('  function leave(fn) {'));
  ok(end.indexOf("markEv(s, 'close')") > 0 && end.indexOf("markEv(s, 'close')") < end.indexOf('(s.cleanup || [])'), 'player: the close is told before the cleanup (the position is still there)');
}
ok(/marks: \{pages: \['continue'\], kinds: \[\]\}/.test(app) && /loadModule\('marks'\)/.test(app), 'app.js: the module and its early load');
ok(/m_continue: 'המשך צפייה'/.test(app) && /m_continue: 'Continue watching'/.test(app) && /m_continue: 'Продолжить просмотр'/.test(app), 'app.js: the menu name in he / en / ru');
ok(/'marks\.js'/.test(sw), 'sw.js precaches marks.js');
ok(css.indexOf('/* 11.6.0: marks */') > 0, 'style.css: the marks block');
ok(!/\?\.|\?\?|\|\|=|&&=/.test(src.replace(/'[^'\n]*'/g, "''").replace(/\/\/.*$/gm, '')), 'marks.js: ES2019 (no ?. ?? ||=)');
{
  // the texts: the same keys in he / en / ru, none empty
  const m = /TN\.i18n\.add\((\{[\s\S]*?\n {2}\})\);/.exec(src);
  ok(!!m, 'the text table');
  const T = new Function('return ' + m[1])();
  eq(Object.keys(T), ['he', 'en', 'ru'], 'three languages');
  const keys = Object.keys(T.en).sort().join();
  for (const l of ['he', 'ru']) eq(Object.keys(T[l]).sort().join(), keys, 'same keys: ' + l);
  for (const l of ['he', 'en', 'ru']) for (const k of Object.keys(T[l])) ok(typeof T[l][k] === 'string' && T[l][k].trim(), 'text ' + l + '.' + k);
  for (const mm of src.matchAll(/\bt\('([a-z0-9_]+)'\)/g)) ok(mm[1] in T.en || mm[1] === 'm_continue', 'marks.js asks for an existing text: ' + mm[1]);
}
console.log('OK ' + n + ' checks');
