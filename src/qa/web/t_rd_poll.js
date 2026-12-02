'use strict';
// node src/qa/web/t_rd_poll.js - 6.7.5: Real-Debrid in the browser (web/rd.js): how often a torrent is asked about
// (300 / 600 / 1200 ms, then every 3 s), which files of a torrent are a video, which one is played.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const R = require('../../../web/rd.js');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// ---------------------------------------------------------------- the schedule
eq([0, 1, 2, 3, 4, 50].map(R.pollDelay), [300, 600, 1200, 3000, 3000, 3000], 'pollDelay: 300, 600, 1200, then 3 s');
eq([R.pollDelay(-1), R.pollDelay(undefined)], [3000, 3000], 'an odd step waits the steady 3 s');
eq([R.POLL_MS, R.POLL_STEADY_MS], [[300, 600, 1200], 3000]);

// ---------------------------------------------------------------- the wait itself, on a fake clock
function run(statuses, o) {
  o = o || {};
  let clock = 0, asked = 0;
  const sleeps = [], seen = [];
  const p = R.waitReady(Object.assign({
    now: () => clock, max: 360000,
    sleep: async (ms) => { sleeps.push(ms); clock += ms; },
    info: async () => { const st = statuses[Math.min(asked, statuses.length - 1)]; asked++; return {status: st, progress: asked * 10}; },
    onWait: (i) => { seen.push(i.status); return true; },
  }, o));
  return p.then((info) => ({info, sleeps, seen, asked: () => asked, clock: () => clock}), (err) => ({err, sleeps, seen, asked: () => asked, clock: () => clock}));
}
(async () => {
  let r = await run(['downloaded']);
  eq([r.info.status, r.sleeps, r.asked()], ['downloaded', [], 1], 'ready in the first answer: no wait');
  r = await run(['queued', 'downloading', 'downloaded']);
  eq([r.sleeps, r.asked(), r.clock()], [[300, 600], 3, 900], 'a cached torrent: ready 0.9 s after the first answer (was 6 s)');
  r = await run(['queued', 'queued', 'queued', 'queued', 'queued', 'queued', 'downloaded']);
  eq(r.sleeps, [300, 600, 1200, 3000, 3000, 3000], 'the schedule: 300, 600, 1200, then every 3 s');
  eq(r.seen.length, 6, 'the viewer is told at every "not yet"');
  // the answer already in hand is used first: no second request for it
  r = await run(['downloaded'], {first: {status: 'downloaded', links: ['x']}});
  eq([r.info.links, r.asked()], [['x'], 0], 'first = downloaded: nothing is asked again');
  r = await run(['downloaded'], {first: {status: 'downloading'}});
  eq([r.sleeps, r.asked()], [[300], 1], 'first = not yet: one short wait, then asked');
  // the ends
  r = await run(['magnet_error']);
  eq([r.err.code, r.err.bad, r.sleeps], ['magnet_error', true, []], 'a bad status ends it at once');
  for (const st of ['error', 'dead', 'virus']) { r = await run(['queued', st]); eq([r.err.code, r.err.bad], [st, true], st + ' is bad'); }
  r = await run(['queued'], {onWait: () => false});
  eq([r.err.code, r.sleeps], ['closed', []], 'the sheet was closed: no more waiting');
  r = await run(['queued'], {max: 5000});
  eq([r.err.code, r.sleeps], ['timeout', [300, 600, 1200, 3000]], 'given up after max (asked at 0 / 0.3 / 0.9 / 2.1 / 5.1 s)');

  // 6.7.5: the file is chosen when the torrent asks for it - also when that comes only after the magnet conversion
  {
    const picks = [];
    const sel = async (i) => { picks.push(i.status); return true; };
    r = await run(['magnet_conversion', 'magnet_conversion', 'waiting_files_selection', 'queued', 'downloaded'], {select: sel});
    eq([r.info.status, picks, r.asked()], ['downloaded', ['waiting_files_selection'], 5], 'a new magnet: the file is chosen once the torrent asks, then it gets ready');
    picks.length = 0;
    r = await run(['waiting_files_selection', 'downloaded'], {select: sel});
    eq([r.info.status, picks.length, r.sleeps, r.asked()], ['downloaded', 1, [], 2], 'asked in the first answer: chosen, asked again at once, no wait');
    picks.length = 0;
    r = await run(['downloaded'], {select: sel});
    eq([picks.length, r.asked()], [0, 1], 'already there: nothing is chosen');
    picks.length = 0;
    r = await run(['waiting_files_selection', 'waiting_files_selection', 'downloading', 'downloaded'], {select: async (i) => { picks.push(1); return picks.length > 1; }});
    eq([r.info.status, picks.length], ['downloaded', 2], 'no file to choose yet (an empty list): asked again at the next answer, then never twice');
  }

  // ---------------------------------------------------------------- which files are a video
  for (const ext of ['mp4', 'mkv', 'm4v', 'webm', 'avi', 'mov', 'ts', 'm2ts', 'mts', 'mpg', 'mpeg', 'wmv', 'flv', 'ogv', '3gp', 'vob']) ok(R.isVideo('/Dir/Film.2020.' + ext) && R.isVideo('/X.' + ext.toUpperCase()), ext + ' is a video');
  for (const name of ['/Film.srt', '/Film.nfo', '/cover.jpg', '/Film.mkv.txt', '/sample.exe', '/Film.mp3', '', null, '/ts', '/mkv']) ok(!R.isVideo(name), String(name) + ' is not');
  // which file of a torrent is played
  const files = [{id: 1, path: '/Pack/Show.S01E01.mkv', bytes: 900}, {id: 2, path: '/Pack/Show.S01E02.m2ts', bytes: 1500}, {id: 3, path: '/Pack/readme.txt', bytes: 5000}, {id: 4, path: '/Pack/Show.S01E03.mpg', bytes: 700}];
  eq(R.pickFile(files, {}).id, 2, 'no hint: the biggest video (an .m2ts counts now), not the biggest file');
  eq(R.pickFile(files, {file: 'show.s01e01.mkv'}).id, 1, 'the file the list named, by its name');
  eq(R.pickFile(files, {fileIdx: 3}).id, 4, 'by its index (Torrentio counts from 0, RD from 1)');
  eq(R.pickFile(files, {fileIdx: 2}).id, 2, 'an index that is not a video: the biggest video');
  eq(R.pickFile([{id: 1, path: '/a.bin', bytes: 3}, {id: 2, path: '/b.bin', bytes: 9}], {}).id, 2, 'no video at all: the biggest file (as before)');
  eq([R.pickFile([], {}), R.pickFile(null, null)], [null, null], 'no files');

  // ---------------------------------------------------------------- the wiring, read from the source
  const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'rd.js'), 'utf8');
  ok(!/sleep\(3000\)/.test(src), 'no fixed 3 s wait is left in resolve()');
  ok(/waitReady\(\{first: info,.*select,/.test(src) && /pickFile\(i\.files, row\)/.test(src), 'resolve() waits through waitReady, which picks the file through pickFile');
  ok(/if \(e && e\.bad\) \{ markDead\(hash\);/.test(src) && /torrents\/delete\//.test(src), 'a dead torrent is remembered; a closed sheet removes the torrent');
  ok(!/window\.open|location\.href\s*=/.test(src), 'rd.js opens nothing outside the app by itself');
  console.log('t_rd_poll OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
