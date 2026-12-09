// V10: the debug layer of web/perf.js - off by default and then nothing changes; on: source type, path hash, failure
// reason, stalls / seeks / time played, the aggregate per source type, the redacted export. node src/qa/web/t_perf_debug.js
'use strict';
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const P0 = require(path.join(WEB, 'perf.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const SECRET_URL = 'https://user:pw@42-4.download.real-debrid.com/d/SECRETTOKEN1234567890abcd/My.Private.Film.2019.mkv?token=tok_ABCDEF123456';

function inst(debug) {
  const box = {clock: 1000, saved: null};
  box.P = P0.make({now: () => box.clock, wall: () => 1764662400000 + box.clock, load: () => [], save: (l) => { box.saved = JSON.parse(JSON.stringify(l)); }, debug});
  return box;
}

// ---- off (the default): the record is exactly the old one, every new call is a no-op
{
  const b = inst(undefined), P = b.P;
  ok(P.debugOn() === false, 'off by default (no setting, no #pldebug)');
  const id = P.begin('link', {title: 'T', host: 'cdn.example.com', from: 'addons', src: 'stremio', url: SECRET_URL});
  b.clock += 50; P.mark('link_ready');
  ok(P.fail('rd_gone') === null && P.current() && P.current().id === id, 'fail() does nothing when off: the record stays open');
  ok(P.live('playing', {id}) === false && P.live('waiting', {id}) === false, 'live() does nothing when off');
  b.clock += 50; P.mark('error', {x: 'media'});
  const rec = P.end('error', 'whatever');
  eq(Object.keys(rec).sort(), ['at', 'from', 'host', 'id', 'kind', 'ms', 'out', 'st', 'title'], 'off: the same fields as before (no src / ph / why / dbg)');
  for (let i = 0; i < 30; i++) { P.begin('link'); P.end('playing'); }
  ok(b.saved.length === 20, 'off: the ring stays 20');
}
// the app's own switch: the setting player_debug or #pldebug=1 (what player.js reads for its overlay)
{
  const src = fs.readFileSync(path.join(WEB, 'perf.js'), 'utf8');
  const run = (root) => { const m = {exports: {}}; new Function('window', 'self', 'globalThis', 'module', src)(root, root, root, m); return root.TNPerf; };
  ok(run({}).debugOn() === false, 'a page without the switch: off');
  ok(run({location: {hash: '#/title/1?pldebug=1'}}).debugOn() === true, '#pldebug=1 turns it on');
  ok(run({location: {hash: '#/x'}, TN: {settings: {get: (k, d) => (k === 'player_debug' ? true : d)}}}).debugOn() === true, 'the setting player_debug turns it on');
  const Pf = run({location: {hash: '#pldebug=1'}});
  ok(Pf.debug(false) === false && Pf.debug(null) === true, 'debug(false) forces it off, debug(null) asks the switch again');
}

// ---- on: one record per attempt
{
  const b = inst(true), P = b.P;
  const id = P.begin('link', {title: 'My Private Film', from: 'rd', src: 'rd', url: SECRET_URL});
  let c = P.current();
  eq([c.src, c.dbg, c.host, /^[0-9a-f]{8}$/.test(c.ph)], ['rd', 1, '42-4.download.real-debrid.com', true], 'source type, host and an 8-hex path hash');
  ok(c.ph === P.pathHash(SECRET_URL) && c.ph !== P.pathHash(SECRET_URL.replace('SECRETTOKEN', 'OTHERTOKEN00')), 'the hash follows the path');
  ok(P.pathHash('nonsense') === '' && P.pathHash('https://h.example/') === '', 'no path: no hash');
  b.clock += 300; P.mark('rd');
  b.clock += 20; P.mark('link_ready');
  b.clock += 10; P.mark('open', {id});
  b.clock += 900; P.mark('first_frame', {id});
  b.clock += 5; P.mark('playing', {id});
  ok(P.live('waiting', {id}) === false, 'nothing counts before the first playing');
  ok(P.live('playing', {id}) === true, 'the first playing starts the session');
  P.end('playing');
  // 60 s of playing, a 2 s stall, 30 s, a seek of 700 ms that goes on loading (300 ms more), 30 s, a paused load, close
  b.clock += 60000; P.live('waiting', {id});
  b.clock += 2000; P.live('playing', {id});
  b.clock += 30000; P.live('seeking', {id});
  b.clock += 100; P.live('waiting', {id});
  b.clock += 600; P.live('seeked', {id});
  b.clock += 50; P.live('waiting', {id});                // the jump is not over: loading goes on
  b.clock += 250; P.live('playing', {id});
  b.clock += 30000; P.live('pause', {id, paused: true});
  b.clock += 9000; P.live('waiting', {id, paused: true}); // loading while paused is not a stall
  b.clock += 1000; P.live('playing', {id});
  b.clock += 5000; P.live('close', {id});
  ok(P.live('waiting', {id}) === false, 'after close nothing is counted');
  const rec = P.last();
  eq([rec.stall, rec.seek, rec.play], [{n: 1, ms: 2000}, [1000], 125000], 'one stall of 2 s, one seek of 1 s (with its loading tail), 125 s played');
  const m = P.metrics(rec);
  eq([m.src, m.out, m.resolve, m.open, m.firstFrame, m.stallN, m.stallsPerHour, m.seeks], ['rd', 'playing', 320, 330, 1230, 1, 28.8, [1000]], 'metrics: resolve, open, first frame, stalls per hour');
  ok(b.saved[b.saved.length - 1].stall.n === 1, 'the session numbers are stored with the record');

  // a failure before the player: fail() closes the record with its reason code
  P.begin('rd', {src: 'rd', from: 'rd'}); b.clock += 450;
  const f = P.fail('rd_notcached');
  eq([f.out, f.why, f.st.map((s) => s.s), f.ms], ['error', 'rd_notcached', ['click', 'error'], 450], 'fail(): error + reason + its time');
  // a failure inside the player: the reason is the note of the error stage
  P.begin('link', {src: 'direct'}); b.clock += 100; P.mark('error', {x: 'media'});
  eq(P.end('error').why, 'media', 'end(error): the reason of the error stage');
  P.begin('link', {src: 'direct'}); eq(P.end('error', 'http://x.example/a?token=1').why, 'unknown', 'an address is never a reason');
  // the torrent engine marks p2p: the source type follows
  P.begin('rd', {src: 'rd'}); P.mark('p2p'); b.clock += 100; P.mark('link_ready'); b.clock += 400; P.mark('first_frame'); P.mark('playing');
  eq(P.end('playing').src, 'torrent', 'a start through the device engine is a torrent start');
  P.begin('tg', {src: 'tg'}); b.clock += 200; P.mark('link_ready'); b.clock += 600; P.mark('first_frame'); P.end('playing');
  P.begin('tg', {src: 'tg'}); b.clock += 100; P.mark('link_ready'); b.clock += 400; P.mark('first_frame'); P.end('playing');
  P.begin('tg', {src: 'tg'}); b.clock += 100; P.end('closed');
  P.begin('tg', {src: 'tg'}); P.begin('tg', {src: 'tg'}); P.end('closed');   // the first of the two was 'switched': not counted

  const a = P.aggregate();
  eq(Object.keys(a).sort(), ['direct', 'rd', 'tg', 'torrent'], 'one group per source type');
  eq([a.rd.n, a.rd.ok, a.rd.failed, a.rd.failRate, a.rd.reasons], [2, 1, 1, 0.5, {rd_notcached: 1}], 'rd: failure rate and reasons');
  eq([a.rd.firstFrame, a.rd.resolve, a.rd.seek, a.rd.stallsPerHour], [{n: 1, median: 1230, worst: 1230}, {n: 1, median: 320, worst: 320}, {n: 1, median: 1000, worst: 1000}, 28.8], 'rd: medians and stalls per hour');
  eq([a.tg.n, a.tg.ok, a.tg.closed, a.tg.failRate, a.tg.firstFrame], [4, 2, 2, 0, {n: 2, median: 650, worst: 800}], 'tg: median / worst of the first frame; closed starts are not failures');
  eq([a.direct.failed, a.direct.reasons.media], [2, 1], 'direct: both errors counted');

  // the export: stages and numbers; never the title, the address, its token
  const text = P.exportJson(), j = JSON.parse(text);
  ok(j.v === 1 && j.app === 'web' && j.debug === true && j.records.length === P.last(999).length && j.aggregate.rd.n === 2, 'the export holds the records and the aggregate');
  ok(!/SECRETTOKEN|tok_ABCDEF|Private|My\.|user:pw|\.mkv|https?:/i.test(text), 'no title, no address, no token in the export');
  const r0 = j.records[0];
  eq([r0.origin, r0.ph, r0.src, r0.stall, r0.seek, r0.dur.slice(0, 3)], ['42-4.download.real-debrid.com', c.ph, 'rd', {n: 1, ms: 2000}, [1000], [['click', 0], ['rd', 300], ['link_ready', 20]]],
    'a record: origin + path hash, stage durations, stalls, seeks');
  ok(!('title' in r0) && !('host' in r0), 'the stored title / host fields do not leave');

  // the ring with debug records holds 200
  for (let i = 0; i < 230; i++) { P.begin('link', {src: 'direct'}); P.end('playing'); }
  ok(b.saved.length === 200 && P.last(999).length === 200, 'on: a ring of 200');
  ok(P.download() === false, 'download() without a browser says no');
}
// the hooks are in place and guarded
{
  const pl = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8'), so = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
  ok(/G\.TNPerf\.debugOn && G\.TNPerf\.debugOn\(\)\) \{\s+const lv = /.test(pl), 'player.js: the live hooks exist only when the layer is on');
  // V10 (TorBox, cloud drives) added failure exits of their own: the three first ones are named, more are allowed
  ok((so.match(/perfFail\(/g) || []).length >= 4 && /perfFail\(v\.why === 'pack_no_match' \|\| v\.why === 'file_mismatch' \? v\.why : 'rd_' \+ v\.v\);/.test(so) && /failRow\(r, why\); perfFail\(why\);/.test(so) &&
    /perfFail\('rd_' \+ String\(\(e && e\.code\) \|\| 'error'\)\);/.test(so) && /P\.debugOn && P\.debugOn\(\)\) \{ meta\.src = src; meta\.ph = /.test(so) && !/P\.begin\(kind, \{[^}]*url:/.test(so), 'sources.js: source type + path hash at begin only with the layer on (never the address), three failure exits');
}
console.log('t_perf_debug: %d checks ok', n);
