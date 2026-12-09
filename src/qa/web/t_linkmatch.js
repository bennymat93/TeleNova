'use strict';
// V10 P1: linkcore.matchFile wired into the web file pickers behind the linkspec flag `match`
// (web/rd.js matchPick, web/rdv.js linkMatch / engine, web/torrent.js pickFile), and what stays as it was with the
// flag off. Fake RD only: nothing leaves the machine.   node src/qa/web/t_linkmatch.js
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const LC = require(path.join(WEB, 'linkcore.js'));
const RD = require(path.join(WEB, 'rd.js'));
const V = require(path.join(WEB, 'rdv.js'));
const T = require(path.join(WEB, 'torrent.js'));
let bad = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b));
const MB = 1048576;
const PACK = [1, 2, 3, 4, 5, 6].map((e) => ({id: e, path: '/Show.S01/Show.S01E0' + e + '.1080p.mkv', bytes: (e === 5 ? 1900 : 1200 + e * 10) * MB})).concat([{id: 7, path: '/Show.S01/readme.txt', bytes: 900}]);
const W3 = {type: 'tv', season: 1, episode: 3};
const code = (fn) => { try { fn(); return ''; } catch (e) { return e.code || 'threw'; } };

// ---------------------------------------------------------------- rd.js
eq(RD.pickFile(PACK, {}).id, 5, 'old picker: the biggest file (the bug the flag fixes)');
eq(RD.matchPick(LC, PACK, {}, W3).id, 3, 'matchPick: the wanted episode without any hint');
eq(RD.matchPick(LC, PACK, {file: 'Show.S01E03.1080p.mkv', fileIdx: 2}, W3).id, 3, 'matchPick: a hint that agrees');
eq(code(() => RD.matchPick(LC, PACK, {fileIdx: 4}, W3)), 'file_mismatch', 'matchPick: the row points at E05');
eq(code(() => RD.matchPick(LC, PACK, {}, {type: 'tv', season: 1, episode: 9})), 'pack_no_match', 'matchPick: episode not in the pack');
eq(code(() => RD.matchPick(LC, PACK, {}, undefined)), 'pack_no_match', 'matchPick: a pack and no request at all: no guess');
eq(RD.matchPick(LC, PACK, {}, {type: 'movie'}).id, 5, 'matchPick: "play the main file" (pasted magnet) keeps the biggest');
eq(RD.matchPick(LC, PACK, {fileIdx: 1}, undefined).id, 2, 'matchPick: no request, the row names a file: that file (as before)');
eq(RD.matchPick(LC, [{id: 1, path: '/Film.2024.mkv', bytes: 2000 * MB}, {id: 2, path: '/sample.mkv', bytes: 60 * MB}], {}, {type: 'movie'}).id, 1, 'matchPick: a film');
const rdSrc = fs.readFileSync(path.join(WEB, 'rd.js'), 'utf8');
['rd_pack_no_match', 'rd_file_mismatch'].forEach((k) => eq((rdSrc.match(new RegExp(k + ': \'', 'g')) || []).length, 3, k + ' has he / en / ru text'));
ok(/resolve\(\{magnet: url\}, \{say, want: \{type: 'movie'\}\}\)/.test(rdSrc), 'a pasted magnet asks for the main file');
ok(/await rdFetch\('\/torrents\/delete\/' \+ id, \{method: 'DELETE'\}\)\.catch/.test(rdSrc), 'a pack without the episode is deleted from the account before the error');
const soSrc = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
// RD start (9.7.2): a press and the fail-over chain go through one rdResolve(x, signal, {want}) that hands o.want to
// TNRdv.resolve; the look-ahead check still calls TNRdv.resolve itself. No TNRdv.resolve / rd.resolve call may lose
// the request (the count of calls with "want" = the count of all calls)
eq((soSrc.match(/Rv\.resolve\(/g) || []).length, 2, 'sources.js calls TNRdv.resolve in two places');
eq((soSrc.match(/Rv\.resolve\((?:r|rdRow\(x\)), \{timeout: \d000, want: (?:q|o\.want)[,}]/g) || []).length, 2, 'sources.js hands the request to both TNRdv.resolve calls');
eq((soSrc.match(/await rdResolve\(/g) || []).length, (soSrc.match(/await rdResolve\(\w+, [\w.]+, \{want: q,/g) || []).length, 'every rdResolve call hands the request on');
ok((soSrc.match(/await rdResolve\(/g) || []).length >= 2, 'the press and the chain both use rdResolve');
ok(/rd\.resolve\(r, \{say, maxWait: (?:x\.max \|\| )?600000, want: q, cut: [^}]+\}\)/.test(soSrc), 'sources.js hands the request to rd.resolve');
eq((soSrc.match(/\brd\.resolve\(/g) || []).length, (soSrc.match(/\brd\.resolve\([^\n]*?\bwant: q\b/g) || []).length, 'every rd.resolve call hands the request on');

// ---------------------------------------------------------------- rdv.js pure parts
const selAll = PACK.map((f) => Object.assign({}, f, {selected: f.id <= 6 ? 1 : 0}));
const links = [1, 2, 3, 4, 5, 6].map((e) => 'L' + e);
eq(V.linkMatch(LC, {files: selAll, links}, null, W3).link, 'L3', 'linkMatch: no index, the wanted episode');
eq(V.linkMatch(LC, {files: selAll, links}, 2, W3).link, 'L3', 'linkMatch: index agrees');
eq(V.linkMatch(LC, {files: selAll, links}, 4, W3).error, 'file_mismatch', 'linkMatch: index points at E05');
eq(V.linkMatch(LC, {files: selAll, links}, null, {season: 1, episode: 9}).error, 'pack_no_match', 'linkMatch: not in the pack');
eq(V.linkMatch(LC, {files: selAll, links: []}, null, W3).link, '', 'linkMatch: no links yet');
eq(V.linkFor({files: selAll, links}, null), 'L5', 'old rule: no index = the biggest (kept when the flag is off)');
eq(V.nameOf({url: 'https://a.test/resolve/realdebrid/K/' + 'a'.repeat(40) + '/4/Show.S01E05.1080p.mkv'}), 'Show.S01E05.1080p.mkv', 'nameOf: the last part of the address');
eq(V.nameOf({url: 'https://a.test/x/' + 'a'.repeat(40) + '/4', file: 'A.mkv'}), 'A.mkv', 'nameOf: row.file first');
eq(V.nameOf({url: 'https://a.test/x/' + 'a'.repeat(40) + '/4'}), '', 'nameOf: an address without a file name');
eq(V.nameOf({hash: 'a'.repeat(40)}), '', 'nameOf: a hash row');

// ---------------------------------------------------------------- rdv.js engine on a fake RD
function fake(flagOn) {
  let clock = 1e6, nextId = 1;
  const torrents = {}, log = [], store = {};
  const api = async (p, o) => {
    o = o || {};
    log.push((o.method || 'GET') + ' ' + p.replace(/\?.*$/, ''));
    clock += 50;
    if (p.indexOf('/torrents?') === 0) return Object.keys(torrents).map((id) => ({id, hash: torrents[id].hash, status: torrents[id].status}));
    if (p === '/torrents/addMagnet') { const id = 'T' + nextId++; torrents[id] = {hash: /btih%3A([a-f0-9]{40})/.exec(o.body)[1], status: 'waiting_files_selection', files: PACK.map((f) => Object.assign({}, f, {selected: 0})), links: []}; return {id}; }
    let m = /^\/torrents\/info\/(\w+)/.exec(p);
    if (m) { const t = torrents[m[1]]; if (!t) throw {rdCode: 7, status: 404}; return Object.assign({id: m[1]}, JSON.parse(JSON.stringify(t))); }
    m = /^\/torrents\/selectFiles\/(\w+)/.exec(p);
    if (m) { const ids = String(o.body).replace('files=', '').split(',').map(Number); const t = torrents[m[1]]; t.files.forEach((f) => { f.selected = ids.indexOf(f.id) >= 0 ? 1 : 0; }); t.links = t.files.filter((f) => f.selected).map((f) => 'https://real-debrid.com/d/' + f.id); t.status = 'downloaded'; return {}; }
    m = /^\/torrents\/delete\/(\w+)/.exec(p);
    if (m) { delete torrents[m[1]]; return {}; }
    if (p === '/unrestrict/link') { const id = +/d%2F(\d+)/.exec(o.body)[1]; const f = PACK[id - 1]; return {download: 'https://dl.test/' + f.path.split('/').pop(), filename: f.path.split('/').pop(), filesize: f.bytes}; }
    throw new Error('unexpected ' + p);
  };
  const eng = V.create({api, now: () => clock, sleep: async (ms) => { clock += ms; }, load: (k, d) => (k in store ? store[k] : d), save: (k, v) => { store[k] = v; }, token: () => 'K', link: () => (flagOn ? LC : null)});
  return {eng, log, torrents, store, calls: () => log.length};
}
const H = 'c'.repeat(40);
const rowFi = (fi, name) => ({url: 'https://a.test/resolve/realdebrid/KKKKKKKKKKKKKKKKKKKKKKKK/' + H + (fi == null ? '' : '/' + fi) + '/' + name, label: '[RD+] x', status: 'cached'});
(async () => {
  // flag on, no index in the address: the wanted episode
  let f = fake(true);
  let r = await f.eng.resolve(rowFi(null, 'Show.S01.1080p.mkv'), {want: W3});
  eq([r.v, r.play], ['ok', 'https://dl.test/Show.S01E03.1080p.mkv'], 'engine, flag on: a pack row without an index plays E03');
  eq(Object.keys(f.torrents).length, 1, 'engine: the torrent that plays is kept (as before)');
  // the same row pressed for another episode: the kept link of E03 is not reused
  r = await f.eng.resolve(rowFi(null, 'Show.S01.1080p.mkv'), {want: {type: 'tv', season: 1, episode: 4}});
  eq([r.v, r.play], ['ok', 'https://dl.test/Show.S01E04.1080p.mkv'], 'engine: the same pack row pressed for E04 plays E04, not the kept E03 link');
  const calls = f.calls();
  r = await f.eng.resolve(rowFi(null, 'Show.S01.1080p.mkv'), {want: {type: 'tv', season: 1, episode: 4}});
  eq([r.play, f.calls() - calls], ['https://dl.test/Show.S01E04.1080p.mkv', 0], 'engine: the same episode again uses the kept link (0 calls)');
  // the address points at E05 by index only
  f = fake(true);
  r = await f.eng.resolve(rowFi(4, 'video.mkv'), {want: W3});
  eq([r.v, r.why, !!r.fallback], ['gone', 'file_mismatch', false], 'engine: index points at E05, E03 wanted: file_mismatch, no fallback to the add-on address');
  eq(Object.keys(f.torrents).length, 0, 'engine: the torrent added for the check is deleted (no orphan)');
  eq(Object.keys(f.store.rd_verdicts || {}).length, 0, 'engine: a mismatch is not stored (the row is right for its own episode)');
  r = await f.eng.resolve(rowFi(4, 'video.mkv'), {want: {type: 'tv', season: 1, episode: 5}});
  eq([r.v, r.play], ['ok', 'https://dl.test/Show.S01E05.1080p.mkv'], 'engine: the same row pressed for E05 plays');
  // ... and its kept link is not handed to a press for E03 (the file name was remembered with the verdict)
  const c2 = f.calls();
  r = await f.eng.resolve(rowFi(4, 'video.mkv'), {want: W3});
  eq([r.v, r.why, f.calls() - c2], ['gone', 'file_mismatch', 0], 'engine: a kept E05 link is refused for E03 without a call');
  // the address itself names another episode: no call at all
  f = fake(true);
  r = await f.eng.resolve(rowFi(4, 'Show.S01E05.1080p.mkv'), {want: W3});
  eq([r.v, r.why, f.calls()], ['gone', 'file_mismatch', 0], 'engine: an address that names E05 fails for E03 with 0 RD calls');
  // not in the pack
  f = fake(true);
  r = await f.eng.resolve(rowFi(null, 'Show.S01.1080p.mkv'), {want: {type: 'tv', season: 1, episode: 9}});
  eq([r.v, r.why, Object.keys(f.torrents).length], ['gone', 'pack_no_match', 0], 'engine: episode not in the pack: pack_no_match, torrent deleted');
  // no request (a film, an old caller): exactly the old rule
  f = fake(true);
  r = await f.eng.resolve(rowFi(null, 'Show.S01.1080p.mkv'), {});
  eq(r.play, 'https://dl.test/Show.S01E05.1080p.mkv', 'engine, flag on, no request: the old rule (biggest)');
  r = await f.eng.resolve(rowFi(0, 'x.mkv'), {want: {type: 'movie'}});
  eq(r.play, 'https://dl.test/Show.S01E01.1080p.mkv', 'engine, flag on, movie request: the index of the address');
  // flag off: the old rule even with a request
  f = fake(false);
  r = await f.eng.resolve(rowFi(null, 'Show.S01.1080p.mkv'), {want: W3});
  eq(r.play, 'https://dl.test/Show.S01E05.1080p.mkv', 'engine, flag off: as 9.4.9 (biggest)');
  r = await f.eng.resolve(rowFi(4, 'Show.S01E05.1080p.mkv'), {want: W3});
  eq(r.play, 'https://dl.test/Show.S01E05.1080p.mkv', 'engine, flag off: the index of the address, as 9.4.9');
  ok(!Object.keys(f.store.rd_verdicts || {}).some((k) => 'fn' in f.store.rd_verdicts[k] || 'w' in f.store.rd_verdicts[k]), 'engine, flag off: the stored verdicts have the 9.4.9 shape');
  // without deps.link at all (an old harness): as 9.4.9
  const bare = V.create({api: async () => { throw {status: 500}; }, load: (k, d) => d, save() {}});
  r = await bare.resolve(rowFi(4, 'Show.S01E05.1080p.mkv'), {want: W3, timeout: 200});
  ok(r && r.fallback, 'engine without deps.link: no early mismatch, the old path runs');

  // ---------------------------------------------------------------- torrent.js
  const tf = PACK.slice(0, 6).map((x) => ({name: x.path.slice(1), size: x.bytes}));
  const meta = (files) => ({files, peers: 9, seeds: 9});
  const q3 = {season: 1, episode: 3};
  [true, false].forEach((on) => {
    T.matchFlag(on);
    const tag = 'torrent.js flag ' + (on ? 'on' : 'off') + ': ';
    let v = T.verdict(meta(tf), {fileIdx: -1, file: ''}, q3);
    eq([v.state, v.fileIdx], ['verified', 2], tag + 'pack, no hint: E03');
    v = T.verdict(meta(tf), {fileIdx: -1, file: ''}, {season: 1, episode: 9});
    eq([v.state, v.why], ['rejected', 'pack'], tag + 'episode not in the pack');
    v = T.verdict(meta(tf), {fileIdx: 4, file: ''}, q3);
    eq([v.state, v.why], ['rejected', 'file_mismatch'], tag + 'the row points at E05');
    v = T.verdict(meta(tf), {fileIdx: 0, file: ''}, undefined);
    eq([v.state, v.fileIdx], ['verified', 0], tag + 'no request: the row index');
    v = T.verdict(meta([{name: 'Film.2024.mkv', size: 2000 * MB}]), {fileIdx: -1, file: ''}, undefined);
    eq(v.state, 'verified', tag + 'a film');
  });
  const dbl = [{name: 'Show.S01E01E02.mkv', size: 900 * MB}, {name: 'Show.S01E03.mkv', size: 900 * MB}];
  T.matchFlag(false);
  eq(T.verdict(meta(dbl), {fileIdx: -1, file: ''}, {season: 1, episode: 2}).why, 'pack', 'torrent.js flag off: a double episode file is not found (old rule)');
  T.matchFlag(true);
  eq(T.verdict(meta(dbl), {fileIdx: -1, file: ''}, {season: 1, episode: 2}).fileIdx, 0, 'torrent.js flag on: E02 inside S01E01E02');
  T.matchFlag(null);
  eq(T.verdict(meta(dbl), {fileIdx: -1, file: ''}, {season: 1, episode: 2}).state, LC.flag('match') ? 'verified' : 'rejected', 'torrent.js without an override follows the linkspec flag');

  console.log(bad ? 'T_LINKMATCH FAILED (' + bad + ' of ' + n + ')' : 'T_LINKMATCH OK (' + n + ' checks)');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('T_LINKMATCH CRASHED', e); process.exit(1); });
