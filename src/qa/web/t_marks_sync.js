'use strict';
// 11.8.0: Continue watching between devices (web/marks.js tombstones + web/websync.js marksMerge / marksCopy / mkAhead):
// bn_marks travelled as one value (last writer wins): a video removed on one device came back from the other, two
// devices that changed it in the same period lost one side, and a long History pushed it over the 64 KB sync cap
// (then the marks silently stopped syncing).     node t_marks_sync.js
const assert = require('assert'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const SD = require(path.join(WEB, 'syncdoc.js'));
const M = require(path.join(WEB, 'marks.js'));
const WS = require(path.join(WEB, 'websync.js')).make(SD);
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); };
const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const info = (key, pos, title) => ({sid: 1, key, pos, dur: 3600, title: title || key, sub: '', poster: '', history: {key, label: title || key}, meta: {type: 'movie'}});

// ---- the plain merge
{
  let a = M.blank(), b = M.blank();
  a = M.addStop(a, info('movie:1', 100), 'mark', 1000);
  b = JSON.parse(JSON.stringify(a));
  a = M.remove(a, 'movie:1', 2000);
  ok(a.gone['movie:1'] === 2000 && a.hist['movie:1'], 'remove leaves a tombstone, History stays');
  let m = WS.marksMerge({v: 1, u: {u1: a}}, {v: 1, u: {u1: b}}, null, 3000);
  ok(!m.u.u1.items['movie:1'], 'a removed video does not come back from the other device');
  b = M.addStop(b, info('movie:1', 300), 'close', 2500);
  m = WS.marksMerge({v: 1, u: {u1: a}}, {v: 1, u: {u1: b}}, null, 3000);
  ok(m.u.u1.items['movie:1'] && m.u.u1.items['movie:1'].lock === 300, '... unless it was watched again after the removal');
  eq(m.u.u1.hist['movie:1'].stops.map((s) => s.t), [100, 300], 'History: the stops of both copies');
  // two devices, two different videos in the same period: both kept
  let x = M.addStop(M.blank(), info('movie:2', 50), 'mark', 1000), y = M.addStop(M.blank(), info('movie:3', 60), 'mark', 1001);
  m = WS.marksMerge({v: 1, u: {u1: x}}, {v: 1, u: {u1: y}}, null, 2000);
  eq(Object.keys(m.u.u1.items).sort(), ['movie:2', 'movie:3'], 'concurrent marks of two videos: both kept');
  // finish is a tombstone too
  x = M.finish(M.addStop(M.blank(), info('movie:4', 50), 'mark', 1000), 'movie:4', 1500);
  y = M.addStop(M.blank(), info('movie:4', 50), 'mark', 1000);
  ok(!WS.marksMerge({v: 1, u: {u1: y}}, {v: 1, u: {u1: x}}, null, 2000).u.u1.items['movie:4'], 'watched to the end elsewhere: out of the list');
  // the lock used on one device (ch) wins over the same item with its lock unused
  const used = JSON.parse(JSON.stringify(y));
  used.items['movie:4'].lock = null; used.items['movie:4'].ch = 1200;
  ok(WS.marksMerge({v: 1, u: {u1: y}}, {v: 1, u: {u1: used}}, null, 2000).u.u1.items['movie:4'].lock === null, 'the used lock travels');
  // Undo after a removal beats the tombstone
  let u = M.remove(M.addStop(M.blank(), info('movie:5', 50), 'mark', 1000), 'movie:5', 1100);
  const tomb = JSON.parse(JSON.stringify(u));
  u = M.restore(u, M.addStop(M.blank(), info('movie:5', 50), 'mark', 1000).items['movie:5'], 1200);
  ok(!u.gone['movie:5'] && WS.marksMerge({v: 1, u: {u1: tomb}}, {v: 1, u: {u1: u}}, null, 2000).u.u1.items['movie:5'], 'Undo: the item comes back on the other device too');
  // a deleted profile does not come back; old tombstones go
  m = WS.marksMerge({v: 1, u: {}}, {v: 1, u: {u9: x}}, new Set(['u9']), 2000);
  ok(!m.u.u9, 'a profile deleted here does not come back with its marks');
  m = WS.marksMerge({v: 1, u: {u1: {items: {}, hist: {}, gone: {old: 1, now: 200 * 86400000}}}}, {v: 1, u: {}}, null, 200 * 86400000 + 5);
  eq(Object.keys(m.u.u1.gone), ['now'], 'tombstones older than 120 days are dropped');
  eq(M.norm({items: {}, hist: {}, gone: {a: 1}}).gone, {a: 1}, 'norm keeps the tombstones');
}

// ---- the size cap: the copy that travels stays under it, this browser keeps everything
{
  let st = M.blank();
  for (let i = 0; i < 200; i++) for (let j = 0; j < 30; j++) st = M.addStop(st, info('movie:' + i, 100 + j * 10, 'A rather long film title number ' + i), 'close', 1000 + i * 100 + j);
  const all = {v: 1, u: {u1: st}};
  ok(SD.canon(all).length > 65536, 'the local store is over 64 KB');
  const c = WS.marksCopy(all);
  ok(c && SD.canon(c).length <= WS.MK_CAP, 'the copy that travels is under the cap');
  ok(Object.keys(c.u.u1.items).length === 200 || Object.keys(c.u.u1.items).length > 0, 'Continue watching items travel');
  const hk = Object.keys(c.u.u1.hist);
  ok(hk.length >= 30 && c.u.u1.hist['movie:199'], 'the newest History entries travel');
  eq(Object.keys(all.u.u1.hist).length, 200, 'this browser keeps its whole history');
  eq(all.u.u1.hist['movie:0'].stops.length, 30, '... with every stop');
  // merging the short copy back never cuts the local history
  const back = WS.marksMerge(all, c, null, 30000);
  eq(Object.keys(back.u.u1.hist).length, 200, 'merging the account\'s short copy keeps all local entries');
  eq(back.u.u1.hist['movie:199'].stops.length, 30, '... and their stops');
  ok(!WS.mkAhead(WS.marksCopy(back), c), 'a device whose copy is only longer is not "ahead" (no endless re-upload)');
}

// ---- two browsers through the real sync round (an in-memory account)
function account() {
  const a = {doc: SD.empty(), n: 1, puts: 0};
  a.doc.users = [{id: 'u1', name: '', created: 1, renamed: 0, deleted: 0}];
  return a;
}
function browser(acc) {
  const stores = {};
  const port = {cfgKeys: () => [], cfgGet: () => undefined, cfgSet() {}, get: (k) => (k in stores ? JSON.parse(stores[k]) : undefined),
    put: (k, v) => { stores[k] = JSON.stringify(v); }, drop: (k) => { delete stores[k]; }};
  let meta = {}, users = [{id: 'u1', name: '', created: 1, renamed: 0, deleted: 0}], data = {u1: {history: [], favourites: [], removed: [], searches: [], marks: SD.dict()}};
  const host = {port, sleep: null,
    loadMeta: () => JSON.parse(JSON.stringify(meta)), saveMeta: (m) => { meta = JSON.parse(JSON.stringify(m)); },
    users: () => users, userData: (u) => data[u] || {history: [], favourites: [], removed: [], searches: [], marks: SD.dict()},
    setUsers: (l) => { users = l; return false; }, putUserData: (u, d) => { data[u] = d; return false; }, takeSettings() {},
    cloudFind: async () => ({id: acc.n, date: acc.n}), cloudGet: async () => SD.parse(SD.canon(acc.doc)),
    cloudPut: async (d) => { acc.doc = SD.parse(SD.canon(d)); acc.n++; acc.puts++; return acc.n + ':' + acc.n; }};
  const st = () => M.norm((port.get('marks') || {u: {}}).u.u1);
  const write = (s) => { const a = port.get('marks') || {v: 1, u: {}}; a.u.u1 = s; port.put('marks', a); };
  return {host, st, write};
}
(async () => {
  const acc = account(), A = browser(acc), B = browser(acc);
  let t = 1800000000;
  const T = Date.now();                            // marks keep ms of this device's clock (the tombstones age by it)
  const round = async (...ds) => { for (const d of ds) { t += 10; await WS.cycle(d.host, t); } };
  A.write(M.addStop(M.blank(), info('movie:1', 100), 'mark', T + 1000));
  await round(A, B, A, B);
  ok(B.st().items['movie:1'], 'B gets A\'s mark');
  // both change in the same period: A removes movie:1, B marks movie:2
  A.write(M.remove(A.st(), 'movie:1', T + 2000));
  B.write(M.addStop(B.st(), info('movie:2', 200), 'mark', T + 2001));
  await round(A, B, A, B, A);
  ok(!A.st().items['movie:1'] && !B.st().items['movie:1'], 'the removal holds on both');
  ok(A.st().items['movie:2'] && B.st().items['movie:2'], 'the other device\'s mark of the same period is kept on both');
  const puts = acc.puts;
  await round(A, B, A, B, A, B);
  eq(acc.puts, puts, 'settled: no more uploads');
  // a long history on A: the marks still travel
  let s = A.st();
  for (let i = 0; i < 200; i++) for (let j = 0; j < 20; j++) s = M.addStop(s, info('movie:h' + i, 100 + j * 10, 'A rather long film title number ' + i), 'close', T + 3000 + i * 100 + j);
  A.write(s);
  await round(A, B, A, B);
  ok(B.st().items['movie:h199'] && B.st().hist['movie:h199'], 'over 64 KB: the newest marks still reach the other device');
  ok(SD.canon(acc.doc.settings.web.bn_marks[0]).length <= 65536, 'the account holds a copy under the cap');
  eq(Object.keys(A.st().hist).length, 202, 'A keeps its whole history (200 + the 2 of before)');
  const p2 = acc.puts;
  await round(A, B, A, B, A, B);
  eq(acc.puts, p2, 'a long history: settled, no endless uploads');
  B.write(M.remove(B.st(), 'movie:h199', T + 99999));
  await round(B, A);
  ok(!A.st().items['movie:h199'], 'a removal on the device with the short copy reaches the long one');
  console.log('MARKS SYNC OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
