'use strict';
// node src/qa/web/t_sleepsync.js - 9.5 the "fell asleep here" marks sync (merge_sleep):
//  1. syncdoc.js sleep_*: a mark's one form (marks only - no heart rate, log or calibration), newest wins per key,
//     tombstones, the cap
//  2. byte for byte with the build: the same inputs through syncdoc.py (src/qa/t_sleepsync.py --vectors)
//  3. web/sleep.js: the index with the account's marks, the opt-in (consent AND "sync my marks"), remove, texts
//  4. the browser's round (websync.cycle): nothing sent / taken without the opt-in, marks and removals both ways
//  5. cross: a mark made on Kodi (the real autosync.cycle, t_sleepsync.py --round) shows in the browser, a mark made
//     in the browser shows on Kodi, a removal in the browser unmarks Kodi's row - and back
//  6. static: the hooks in sleepkodi.py / autosync.py / settings.xml, nothing else of tnsleep_* in websync.js
// No network. Ends with "t_sleepsync OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
const SD = require(path.join(WEB, 'syncdoc.js'));
const WS = require(path.join(WEB, 'websync.js')).make(SD);
const PY = process.env.PYTHON || 'python';
const PYT = path.join(ROOT, 'src', 'qa', 't_sleepsync.py');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };
const plain = (o) => JSON.parse(SD.canon(o));
const py = (mode, input) => cp.execFileSync(PY, [PYT, mode], {input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
function storage() {
  const st = {};
  return {st, getItem: (k) => (k in st ? st[k] : null), setItem: (k, v) => { st[k] = String(v); }, removeItem: (k) => { delete st[k]; }, key: (i) => Object.keys(st)[i], get length() { return Object.keys(st).length; }};
}

(async () => {
  // ---------------------------------------------------------------- 1. the pure rules
  const it = SD.sleep_item({type: 'paused', at: 1700000000123, pos: 612.9, onset: 600, stop: null, d: 2700, id: 'ab'.repeat(16), t: 'Show', hr: 61, conf: 0.8, physiology: {rmssd: 40}, device: 'Watch'});
  eq(Object.keys(it), ['at', 'd', 'id', 'onset', 'pos', 'stop', 't', 'type'], 'only the eight fields of a mark travel');
  eq(it, {at: 1700000000123, d: 2700, id: 'ab'.repeat(16), onset: 600, pos: 612, stop: null, t: 'Show', type: 'paused'}, 'whole numbers, null kept');
  eq(SD.sleep_item({type: 'cancelled', at: 5}), null, 'not a mark');
  eq(SD.sleep_item({type: 'paused', at: true}), null, 'a bool is not a time');
  eq(SD.sleep_item({type: 'paused', at: '1700000000000'}), null, 'a text is not a time');
  eq(SD.sleep_item({type: 'marked', at: 9, t: 'x'.repeat(500)}).t.length, 120, 'title capped');
  eq(SD.sleep_item({type: 'marked', at: 9, pos: -4, d: Infinity, onset: NaN}), {at: 9, d: 0, id: '', onset: 0, pos: 0, stop: null, t: '', type: 'marked'}, 'bad numbers -> 0');
  const A = {'tv:1:1:2': [{type: 'paused', at: 1000000, pos: 10}, 1000], 'movie:5': [{type: 'marked', at: 2000000, pos: 20}, 2000]};
  const B = {'tv:1:1:2': [{type: 'paused', at: 3000000, pos: 30}, 3000], 'movie:5': [null, 2500], bad: [{type: 'nope', at: 1}, 9], '': [null, 5]};
  const M = SD.merge_keyed({sleep: A}, {sleep: B}).sleep;
  eq([M['tv:1:1:2'][0].pos, M['tv:1:1:2'][1]], [30, 3000], 'the newer mark wins per key');
  eq(M['movie:5'], [null, 2500], 'a later removal wins (tombstone)');
  ok(!('bad' in M) && !('' in M), 'not a mark / not a key: dropped');
  eq(SD.canon(SD.merge_keyed({sleep: B}, {sleep: A})), SD.canon({sleep: M}), 'the same whatever the order');
  const big = {};
  for (let i = 0; i < SD.MAX_SLEEP + 40; i++) big['k' + String(i).padStart(4, '0')] = [{type: 'paused', at: (i + 1) * 1000, pos: i}, i + 1];
  for (let i = 0; i < SD.MAX_TOMBS + 25; i++) big['t' + String(i).padStart(4, '0')] = [null, i + 1];
  const capd = SD.sleep_cap(big);
  eq([Object.keys(capd).filter((k) => capd[k][0]).length, Object.keys(capd).filter((k) => !capd[k][0]).length], [SD.MAX_SLEEP, SD.MAX_TOMBS], 'cap: marks and tombstones');
  ok(!('k0000' in capd) && !('t0000' in capd) && ('k' + String(SD.MAX_SLEEP + 39).padStart(4, '0')) in capd, 'cap keeps the newest');
  const curA = {a: SD.sleep_item({type: 'paused', at: 5000000, pos: 1}), b: SD.sleep_item({type: 'paused', at: 99000000000, pos: 2})};
  let ops = SD.sleep_ops(null, curA, 6000, {});
  eq([ops.a[1], ops.b[1]], [5000, 6000], 'a mark is stamped with its event, never after "now"');
  eq(Object.keys(SD.sleep_ops(SD.sleep_last(curA), curA, 7000, {})), [], 'nothing changed -> nothing sent');
  eq(plain(SD.sleep_ops(SD.sleep_last(curA), {a: curA.a}, 7000, {b: [curA.b, 9000]})), {b: [null, 9001]}, 'removed here -> a tombstone after the account\'s stamp');
  eq(Object.keys(SD.sleep_ops(null, {}, 7000, {b: [curA.b, 9000]})), [], 'a first look removes nothing');
  // review fix: a removal the viewer asked for here (sync.del) is a tombstone of its own
  eq(plain(SD.sleep_ops(null, {}, 7000, {b: [curA.b, 9000]}, {b: 9500})), {b: [null, 9001]}, 'a removal asked for here is sent, even on a first look');
  eq(Object.keys(SD.sleep_ops(null, {}, 7000, {b: [curA.b, 9000]}, {b: 8000})), [], '... not when the account holds a mark newer than the request');
  eq(Object.keys(SD.sleep_ops(null, {}, 7000, {b: [null, 100]}, {b: 9500})), [], '... nor when it is already removed there');
  eq(Object.keys(SD.sleep_ops(null, {b: curA.b}, 7000, {b: [curA.b, 9000]}, {b: 5})), [], '... nor when a later mark shows here');
  eq(plain(SD.sleep_ops(null, {}, 7000, {}, {b: 6000, '': 5})), {b: [null, 7000]}, '... sent when the account does not know the title yet');
  { const own1 = {k1: {type: 'paused', at: 5000000, pos: 1, id: 'r1'}}, m1 = {k1: {type: 'marked', at: 6000000, pos: 9, id: 'zz'}};
    eq(Object.keys(SD.sleep_live(own1, {gone: {}, m: m1, del: {k1: 6000}})), [], 'live: removed here hides the account\'s mark AND this device\'s older one');
    eq(SD.sleep_live(own1, {gone: {}, m: m1, del: {k1: 5999}}).k1.pos, 9, 'live: a mark later than the request shows');
    eq(plain(SD.sleep_del_left({a: 5, b: 6, c: 7, d: 0, e: 9}, {gone: {a: 9}, m: {b: m1.k1}}, {c: {type: 'paused', at: 8000, pos: 1}, e: {type: 'paused', at: 9000, pos: 1}})), {e: 9},
      'a request stays until the account answers it (a removal / a mark) or a later mark of this device overtakes it'); }
  const live0 = SD.sleep_live({k1: {type: 'paused', at: 5000000, pos: 1, id: 'r1'}, k2: {type: 'paused', at: 5000000, pos: 2, id: 'r2'}},
    {gone: {k1: 5000, k2: 4999}, m: {k2: {type: 'marked', at: 6000000, pos: 9}, k3: {type: 'marked', at: 1, pos: 3}}});
  eq([Object.keys(live0).sort(), live0.k2.pos], [['k2', 'k3'], 9], 'live: removed elsewhere hidden, the newer event per key, the account\'s added');
  const fo = SD.sleep_foreign({k1: [{type: 'paused', at: 5000000, pos: 1, id: 'r1'}, 5000], k2: [{type: 'paused', at: 7, pos: 1, id: 'zz'}, 1], k3: [null, 4]}, {k1: {type: 'paused', at: 5000000, pos: 111, id: 'r1'}});
  eq(plain(fo), {gone: {k3: 4}, m: {k2: {at: 7, d: 0, id: 'zz', onset: null, pos: 1, stop: null, t: '', type: 'paused'}}}, 'foreign: not this device\'s own (same id), removals kept');

  // ---------------------------------------------------------------- 2. byte for byte with syncdoc.py
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const KEYS = ['tv:1:1:1', 'tv:1:1:2', 'movie:7', 'yt:abc', 'u:0123456789abcdef', 'מפתח', 'k😀', 'x'.repeat(200), 'y'.repeat(201), ''];
  const rItem = () => pick([null, null, {type: pick(['paused', 'marked', 'learning', 'stopped', 5]), at: pick([1, 999, 1000, 1700000000123, 1700000000123.7, -5, 0, '7', true]),
    pos: pick([0, 12, 12.9, -3, null, 'a']), onset: pick([null, 5, 5.5, false, '3']), stop: pick([null, 900, -1]), d: pick([0, 2700, 2700.4, 1e300]),
    id: pick(['', 'r1', 'r2', 'i'.repeat(64), 'i'.repeat(65), 7, null]), t: pick(['', 'Film', 'סרט 😀', 'т'.repeat(130), '😀'.repeat(125), 3]), hr: 60, extra: {deep: [1, 2]}},
    'junk', 7, [1], {}]);
  const rList = () => { const o = {}; const c = Math.floor(rnd() * 7); for (let i = 0; i < c; i++) o[pick(KEYS)] = pick([[rItem(), pick([0, 1, 5, 1000, 1000.7, '2000', null, -3, 1700000000])], [rItem()], 'x', null]); return o; };
  const rOwn = () => { const o = {}; const c = Math.floor(rnd() * 4); for (let i = 0; i < c; i++) o[pick(KEYS)] = rItem(); return o; };
  const cases = [];
  for (let i = 0; i < 300; i++) {
    const own = rOwn(), sync = pick([null, {m: rOwn(), gone: {'tv:1:1:1': pick([0, 1, 1700000000, '5']), 'movie:7': 3}}, {m: 'x'},
      {m: rOwn(), gone: {'movie:7': 3}, del: {'tv:1:1:1': pick([0, 1, 1700000000, '5']), 'yt:abc': pick([1, 1000, 1700000001]), 'tv:1:1:2': 999, '': 4}}, {del: {'movie:7': 1700000002}}, {del: 'x', m: {}}]);
    const lastOf = SD.sleep_last(SD.sleep_live(SD.parse(JSON.stringify(own)), sync && SD.parse(JSON.stringify(sync))));
    cases.push({a: rList(), b: rList(), own, sync, last: pick([null, lastOf, {'tv:1:1:1': 'x', 'movie:7': 'y', gone1: 'z'}]), now: pick([0, 500, 1700000001]), items: [rItem(), rItem()]});
  }
  let text = JSON.stringify({cases});
  // values JSON.stringify cannot write: whole floats, exponents, an int beyond 2^53
  const tricky = '{"a":{"k1":[{"type":"paused","at":1700000000123.0,"pos":5.0,"d":1e3,"onset":2E2,"stop":12345678901234567890,"id":"r","t":"T"},1000.0],' +
    '"k2":[{"type":"marked","at":12345678901234567890,"pos":1},5],"k3":[{"type":"marked","at":9e15,"pos":1e16},1e3],"k4":[null,2.5e3]},' +
    '"b":{"k1":[{"type":"paused","at":1700000000123,"pos":5,"d":1000,"onset":200,"stop":0,"id":"r","t":"T"},1000],"k4":[{"type":"learning","at":2500000.0,"pos":-0.0},2500]},' +
    '"own":{"k1":{"type":"paused","at":1700000000123.0,"pos":5.0,"id":"r"}},"sync":{"gone":{"k1":1.7e9},"m":{}},"last":null,"now":1700000500,"items":[{"type":"paused","at":3.0e3,"pos":1.5e1}]}';
  text = text.slice(0, -2) + ',' + tricky + ']}';
  const mine = SD.parse(text).cases.map((c) => {
    const live = SD.sleep_live(c.own, c.sync);
    return SD.canon({merge: SD.merge({keyed: {sleep: c.a}, devices: {d: {sv: 3, at: 1}}}, {keyed: {sleep: c.b}}).keyed || null, swap: SD.merge_keyed({sleep: c.b}, {sleep: c.a}),
      view: SD.sleep_view(c.a), live, last: SD.sleep_last(live), ops: SD.sleep_ops(c.last, live, c.now, c.a, SD.get(c.sync, 'del')),
      left: SD.sleep_del_left(SD.get(c.sync, 'del'), SD.sleep_view(c.a), c.own), foreign: SD.sleep_foreign(c.a, c.own), items: c.items.map(SD.sleep_item)});
  });
  const theirs = py('--vectors', text).split(/\r?\n/).filter(Boolean);
  eq(theirs.length, mine.length, 'the build answered every case');
  let same = 0;
  for (let i = 0; i < mine.length; i++) { if (mine[i] !== theirs[i]) assert.fail('case ' + i + ' differs:\n web  ' + mine[i].slice(0, 900) + '\n kodi ' + theirs[i].slice(0, 900)); same++; }
  n++;
  ok(same === 301 && /"type":"paused"/.test(mine.join('')) && /\[null,/.test(mine.join('')), '301 cases byte-identical with syncdoc.py (marks and tombstones among them)');
  for (const m of mine) { const o = JSON.parse(m); if (SD.canon(o.merge ? o.merge.sleep : {}) !== SD.canon(o.swap.sleep)) assert.fail('merge order matters'); }
  n++;

  // ---------------------------------------------------------------- 3. web/sleep.js: the index and the opt-in
  const LS = storage();
  global.localStorage = LS;
  const Z = require(path.join(WEB, 'sleep.js'));
  const rowW = (id, key, clock, extra) => Object.assign({id, ts: Date.now(), deleted: false, night: '2026-12-06', action: {type: 'paused', clock, pos: 900.6},
    detected: {clock: clock - 60000}, onset: {key, pos: 612.7, clock: clock - 300000}, resume: {default_pos: 600.2}, stopKey: key,
    content: {key, title: 'Film 55', duration: 5400.3}, physiology: {confidence: 0.9, hr: 52, rmssd: 61}, device: {name: 'Polar H10'}, checkpoints: [{offset_min: 5, state: 'DETECTED'}]}, extra || {});
  const putRows = (rows) => { LS.setItem('tnsleep_rows', JSON.stringify(rows)); return Z.saveMarks(); };
  LS.setItem('tnsleep_cfg', JSON.stringify({consent: true, on: true}));
  let W1 = rowW('w1', 'movie:55', 1500000);
  putRows([W1]);
  let rec = JSON.parse(LS.getItem('tnsleep_marks'));
  ok(rec.v === 1 && rec.m['movie:55'].id === 'w1' && !('own' in rec), 'without "sync my marks": the index as before, nothing prepared for the account');
  eq(WS.browserSleep().read(), null, 'websync reads nothing without the opt-in');
  LS.setItem('tnsleep_cfg', JSON.stringify({consent: false, on: false, syncMarks: true}));
  eq(WS.browserSleep().read(), null, '... and nothing with "sync my marks" but no sleep consent');
  ok(!Z.syncOn(), 'sleep.js agrees');
  LS.setItem('tnsleep_cfg', JSON.stringify({consent: true, on: true, syncMarks: true}));
  eq(WS.browserSleep().read(), null, 'an index of before the opt-in is not read until sleep.js rebuilds it');
  Z.saveMarks();
  rec = JSON.parse(LS.getItem('tnsleep_marks'));
  eq(rec.own['movie:55'].t, 'Film 55', 'own: with the title');
  let st0 = WS.browserSleep().read();
  eq(plain(SD.sleep_live(st0.own, st0.sync)), {'movie:55': {at: 1500000, d: 5400, id: 'w1', onset: 612, pos: 600, stop: 900, t: 'Film 55', type: 'paused'}}, 'what would travel: the mark only');
  ok(!/hr|rmssd|confidence|Polar|checkpoint|night/.test(SD.canon(SD.sleep_live(st0.own, st0.sync))), 'no heart rate, device, confidence or log field');
  putRows([rowW('w2', 'tv:3:2:4', 1600000, {content: {key: 'tv:3:2:4', title: 'The One', show: 'Serial', season: 2, episode: 4, duration: 1800}})]);
  eq(JSON.parse(LS.getItem('tnsleep_marks')).own['tv:3:2:4'].t, 'Serial S02E04 The One', 'an episode\'s title');
  putRows([W1]);
  // the account's side: another device's mark, and a removal of this device's own
  WS.browserSleep().write({gone: {}, m: {'tv:9:1:1': {at: 1700000, d: 1800, id: 'k1', onset: null, pos: 300, stop: 400, t: 'Kodi Show S01E01', type: 'paused'}}}, JSON.parse(LS.getItem('tnsleep_marks')).own);
  eq(Object.keys(Z.marks()).sort(), ['movie:55', 'tv:9:1:1'], 'the cards show both (the index app.js reads)');
  eq(Z.foreignMarks().map((p) => [p[0], p[1].t]), [['tv:9:1:1', 'Kodi Show S01E01']], 'the other device\'s mark is listed as such');
  Z.saveMarks();
  eq(Object.keys(Z.marks()).sort(), ['movie:55', 'tv:9:1:1'], 'a rebuild (every saveRow) keeps the account\'s marks');
  ok(Z.dropMark('tv:9:1:1') && !Z.dropMark('tv:9:1:1'), 'remove: once');
  eq(Object.keys(Z.marks()), ['movie:55'], '... and it is gone from the cards');
  // review fix: the removal is a request that stays (del) - it sticks also when this device has an OLDER mark of its
  // own for the same title (it used to be sent in place of the removal, lose to the account's newer mark and bring it back)
  { const x = JSON.parse(LS.getItem('tnsleep_sync'));
    ok(x.del && x.del['tv:9:1:1'] > 0 && !('tv:9:1:1' in x.m), 'dropMark keeps the removal as a request for the next round');
    const newer = {at: 2000000, d: 5400, id: 'k9', onset: null, pos: 700, stop: 800, t: 'Film 55', type: 'paused'};
    WS.browserSleep().write({gone: {}, m: {'movie:55': newer}}, JSON.parse(LS.getItem('tnsleep_marks')).own);
    ok(JSON.parse(LS.getItem('tnsleep_sync')).del['tv:9:1:1'] > 0, 'a round that does not answer the request keeps it');
    eq(Z.marks()['movie:55'].id, 'k9', 'the other device\'s newer mark of the same title shows');
    ok(Z.dropMark('movie:55'), 'removed here');
    ok(!('movie:55' in Z.marks()), '... and this device\'s older mark does not take its place');
    const st = WS.browserSleep().read(), known = {'movie:55': [newer, 2000]};
    const ops = SD.sleep_ops(SD.sleep_last({'movie:55': SD.sleep_item(newer)}), SD.sleep_live(st.own, st.sync), 3000, known, st.sync.del);
    eq(plain(ops)['movie:55'], [null, 3000], 'the round sends a tombstone, not the older own mark');
    const merged = SD.merge_keyed({sleep: known}, {sleep: {'movie:55': ops['movie:55']}}).sleep;
    eq(merged['movie:55'][0], null, '... which wins in the account');
    WS.browserSleep().write(SD.sleep_foreign(merged, st.own), st.own);
    ok(!('movie:55' in Z.marks()) && !('movie:55' in JSON.parse(LS.getItem('tnsleep_sync')).del), 'after the round: still gone, the request is answered');
    LS.setItem('tnsleep_sync', JSON.stringify({gone: {}, m: {}})); Z.saveMarks(); }
  LS.setItem('tnsleep_sync', JSON.stringify({gone: {'movie:55': 1500}, m: {}}));
  eq(Object.keys(Z.saveMarks()), [], 'removed elsewhere at / after the event: hidden here');
  LS.setItem('tnsleep_sync', JSON.stringify({gone: {'movie:55': 1499}, m: {}}));
  eq(Object.keys(Z.saveMarks()), ['movie:55'], 'a removal older than the event does not hide it');
  LS.setItem('tnsleep_cfg', JSON.stringify({consent: true, on: true, syncMarks: false}));
  LS.setItem('tnsleep_sync', JSON.stringify({gone: {'movie:55': 1500}, m: {'tv:9:1:1': {at: 1700000, pos: 300, type: 'paused'}}}));
  eq(Object.keys(Z.saveMarks()), ['movie:55'], 'switched off: this device\'s marks only, the account\'s side is not read');
  eq(Z.foreignMarks(), [], '... and nothing listed');
  for (const l of ['he', 'en', 'ru']) for (const k of ['sync_marks', 'sync_marks_t', 'sync_other']) ok(typeof Z.core.T[l][k] === 'string' && Z.core.T[l][k].length > 5, 'text ' + k + ' in ' + l);
  ok(Z.core.T.he.sync_marks !== Z.core.T.en.sync_marks && Z.core.T.ru.sync_marks !== Z.core.T.en.sync_marks, 'the texts are translated');
  // the play of another device's mark: resume point first, then the links of the title
  { const calls = [];
    global.TN = {provider: (nm) => (nm === 'player' ? {saveResume: (k, t, d) => calls.push(['resume', k, t, d])} : {open: (r) => calls.push(['open', r.type, r.id, r.season, r.episode, r.title])}), go: (h) => calls.push(['go', h])};
    await Z.playMark('tv:9:1:1', {pos: 300, d: 1800, t: 'Kodi Show S01E01 Pilot'}, false);
    eq(calls, [['resume', 'tv:9:1:1', 300, 1800], ['open', 'tv', '9', 1, 1, 'Kodi Show']], 'playMark: resume point, then the episode\'s links');
    calls.length = 0;
    await Z.playMark('u:0123456789abcdef', {pos: 50, d: 0, t: 'x'}, true);
    eq(calls, [['resume', 'u:0123456789abcdef', 0, 0], ['go', '#/mine/history']], 'a plain link: the history list (its address is never stored)');
    delete global.TN; }

  // ---------------------------------------------------------------- 4 + 5. the rounds: Kodi (real loop) <-> browser
  const cloud = {text: '', n: 0, puts: 0};
  class Host {
    constructor(sleep) { this.meta = {}; this.u = []; this.d = {}; this.port = null; if (sleep !== undefined) this.sleep = sleep; }
    loadMeta() { return JSON.parse(JSON.stringify(this.meta)); }
    saveMeta(m) { this.meta = JSON.parse(JSON.stringify(m)); }
    users() { return this.u; }
    userData(uid) { return this.d[uid] || SD.merge_user_data({}, {}); }
    setUsers(l) { const ch = SD.canon(l) !== SD.canon(this.u); this.u = plain(l); return ch; }
    putUserData(uid, d) { const ch = SD.canon(d) !== SD.canon(this.userData(uid)); this.d[uid] = plain(d); return ch; }
    takeSettings() {}
    deviceName() { return 'Test'; }
    async cloudFind() { return cloud.text ? {id: cloud.n, date: cloud.n} : null; }
    async cloudGet() { return SD.parse(cloud.text); }
    async cloudPut(doc) { cloud.text = SD.canon(doc); cloud.n++; cloud.puts++; return cloud.n + ':' + cloud.n; }
  }
  const kodi = {store: {rows: [{id: 'r1', ts: 1000, deleted: false, mark: true, feedback: '', conf: 0.83, tier: 'B', night: '2026-12-06', platform: 'kodi',
    content: {key: 'tv:7:1:2', label: 'Show S01E02 Pilot', title: 'Pilot', play: 'plugin://plugin.video.nova/?a=play', duration: 2700.4},
    onset_est: {clock: 700, key: null, pos: 612.7}, action: {type: 'paused', clock: 1000, pos: 900}, resume: {rule: 'onset', default_pos: 600}}]}, meta: {}, on: true};
  let T = 2000;
  const kodiRound = () => {
    T += 10;
    const out = SD.parse(py('--round', JSON.stringify({doc: cloud.text ? JSON.parse(cloud.text) : null, n: cloud.n, store: kodi.store, meta: kodi.meta, now: T, on: kodi.on})));
    kodi.store = plain(out.store); kodi.meta = plain(out.meta); kodi.live = plain(out.live); kodi.foreign = plain(out.foreign);
    if (out.out.pushed) { cloud.text = SD.canon(out.doc); cloud.n++; }
    return plain(out.out);
  };
  // the browser with the real sleep.js store (W) and one with a stand-in port (V); X never agreed
  LS.setItem('tnsleep_cfg', JSON.stringify({consent: true, on: true, syncMarks: true}));
  LS.removeItem('tnsleep_sync');
  putRows([W1]);
  const W = new Host();
  const vPort = {own: {}, sync: null, on: true, writes: 0, read() { return this.on ? {own: this.own, sync: this.sync} : null; }, write(s) { this.sync = plain(s); this.writes++; }};
  const V = new Host(vPort);
  const xPort = {reads: 0, writes: 0, read() { this.reads++; return null; }, write() { this.writes++; }};
  const X = new Host(xPort);
  const webRound = async (h) => { T += 10; return WS.cycle(h, T); };

  let r = await webRound(W);
  eq(r.state, 'nodoc', 'a browser never founds the document');
  eq(LS.getItem('tnsleep_sync'), null, '... and nothing was written');
  r = kodiRound();
  ok(r.pushed, 'Kodi founds the document');
  let doc = JSON.parse(cloud.text);
  eq(doc.keyed.sleep['tv:7:1:2'], [{at: 1000000, d: 2700, id: 'r1', onset: 612, pos: 600, stop: 900, t: 'Show S01E02 Pilot', type: 'paused'}, 1000], 'Kodi\'s mark in the account: the mark only, stamped with its event');
  ok(!/conf|tier|plugin:\/\/|night|platform/.test(SD.canon(doc.keyed)), 'no log or hub field of Kodi in the document');
  // -> the browser reads Kodi's mark and sends its own
  r = await webRound(W);
  ok(r.pulled && r.pushed && r.sleep, 'the browser took and sent');
  eq(Z.marks()['tv:7:1:2'], {at: 1000000, d: 2700, id: 'r1', onset: 612, pos: 600, stop: 900, t: 'Show S01E02 Pilot', type: 'paused'}, 'CROSS: the mark made on Kodi is on the browser\'s cards');
  eq(Z.foreignMarks().map((p) => p[0]), ['tv:7:1:2'], '... listed under "my other devices"');
  ok('movie:55' in Z.marks(), 'the browser\'s own mark is still there');
  doc = JSON.parse(cloud.text);
  eq(doc.keyed.sleep['movie:55'], [{at: 1500000, d: 5400, id: 'w1', onset: 612, pos: 600, stop: 900, t: 'Film 55', type: 'paused'}, 1500], 'the browser\'s mark in the account');
  ok(!/hr|rmssd|confidence|Polar|checkpoint|tnsleep|calib/.test(cloud.text), 'no heart rate / sensor / calibration data in the document');
  // -> Kodi reads the browser's mark
  kodiRound();
  eq(kodi.live['movie:55'], {at: 1500000, d: 5400, id: 'w1', onset: 612, pos: 600, stop: 900, t: 'Film 55', type: 'paused'}, 'CROSS: the mark made in the browser is read by Kodi');
  eq(kodi.foreign.map((p) => p[0]), ['movie:55'], '... as a mark of another device');
  eq(kodi.store.rows[0].mark, true, 'Kodi\'s own row untouched');
  // quiet
  const puts0 = cloud.n;
  await webRound(W); kodiRound(); r = await webRound(W);
  eq([cloud.n, r.state], [puts0, 'idle'], 'nothing changed: no uploads, the browser idles');
  // a third device with a stand-in port, and one that never agreed
  r = await webRound(V);
  eq(Object.keys(vPort.sync.m).sort(), ['movie:55', 'tv:7:1:2'], 'another browser takes both marks');
  const before = cloud.text;
  r = await webRound(X);
  ok(xPort.reads > 0 && xPort.writes === 0 && !r.sleep, 'no opt-in: nothing taken');
  eq(SD.canon(SD.parse(cloud.text).keyed.sleep), SD.canon(SD.parse(before).keyed.sleep), '... nothing sent, and the account\'s marks pass through it untouched');
  ok(!('sleep_last' in X.meta), '... and it keeps no trace of them');
  r = await webRound(X);
  eq(r.state, 'idle', '... and idles');
  // the browser removes Kodi's mark -> Kodi's row is unmarked
  Z.dropMark('tv:7:1:2');
  r = await webRound(W);
  ok(r.pushed, 'a removal is a change');
  doc = JSON.parse(cloud.text);
  ok(doc.keyed.sleep['tv:7:1:2'][0] === null && doc.keyed.sleep['tv:7:1:2'][1] >= T, 'a tombstone in the account');
  kodiRound();
  eq([kodi.store.rows[0].mark, Object.keys(kodi.live)], [false, ['movie:55']], 'CROSS: removed in the browser -> unmarked on Kodi (the row stays in its log)');
  await webRound(V);
  eq(Object.keys(vPort.sync.m), ['movie:55'], '... and gone on the third device');
  // and back: Kodi removes the browser's mark (sleepsync.drop = the folder's "remove the mark")
  delete kodi.store.sync.m['movie:55'];
  r = kodiRound();
  ok(r.pushed, 'Kodi sent the removal');
  r = await webRound(W);
  eq(Object.keys(Z.marks()), [], 'CROSS back: removed on Kodi -> the ☾ is gone in the browser');
  ok(JSON.parse(LS.getItem('tnsleep_rows')).length === 1, '... its own log row stays on the device');
  // a new, later event on the same title returns everywhere
  W1 = rowW('w3', 'movie:55', (T + 5) * 1000);
  putRows([W1]);
  ok('movie:55' in Z.marks(), 'a later event shows again');
  await webRound(W); kodiRound();
  eq(kodi.live['movie:55'].id, 'w3', '... and reaches Kodi');
  // review fix: "delete all my data" in the browser takes ITS OWN marks out of the account (they used to come back as
  // marks "of another device" once the sync was on again) and removes nothing of the other devices
  kodi.store.rows.push(Object.assign({}, kodi.store.rows[0], {id: 'r2', ts: T + 1, mark: true, content: Object.assign({}, kodi.store.rows[0].content, {key: 'tv:8:1:1'}), action: {type: 'paused', clock: T + 1, pos: 900}}));
  kodiRound(); await webRound(W);
  ok('tv:8:1:1' in Z.marks() && Z.marks()['movie:55'].id === 'w3', 'before the wipe: its own mark and one of Kodi\'s');
  Z.wipe();
  eq(Object.keys(LS.st).filter((k) => /^tnsleep_(?!sync$)/.test(k)), [], '"delete all": no row, mark, calibration or setting stays');
  eq(Object.keys(JSON.parse(LS.getItem('tnsleep_sync'))), ['del'], '... only the request to take its own marks out of the account');
  eq(Object.keys(JSON.parse(LS.getItem('tnsleep_sync')).del), ['movie:55'], '... its own, not Kodi\'s');
  LS.setItem('tnsleep_cfg', JSON.stringify({consent: true, on: true, syncMarks: true}));
  r = await webRound(W);
  doc = JSON.parse(cloud.text);
  ok(doc.keyed.sleep['movie:55'][0] === null, 'a wiped browser\'s own mark is removed from the account');
  ok(doc.keyed.sleep['tv:8:1:1'][0] !== null, '... the other devices\' marks are not');
  eq([Object.keys(Z.marks()), Z.foreignMarks().map((p) => p[0])], [['tv:8:1:1'], ['tv:8:1:1']], '... its own mark does not come back as "another device"; Kodi\'s shows again');
  eq(Object.keys(JSON.parse(LS.getItem('tnsleep_sync')).del), [], '... and the request is answered');
  kodiRound();
  ok(!('movie:55' in kodi.live) && 'tv:8:1:1' in kodi.live, '... gone on Kodi too');
  // the opt-in withdrawn: the next round sends and takes nothing
  LS.setItem('tnsleep_cfg', JSON.stringify({consent: true, on: true, syncMarks: false}));
  putRows([rowW('w4', 'movie:77', (T + 6) * 1000)]);
  const syncBefore = LS.getItem('tnsleep_sync');
  await webRound(W); kodiRound(); await webRound(W);
  ok(!('movie:77' in JSON.parse(cloud.text).keyed.sleep), 'opt-in withdrawn: a new mark stays on the device');
  eq(LS.getItem('tnsleep_sync'), syncBefore, '... and nothing is taken');
  // both documents: the browser's text of the account is what Kodi's own canon gives
  eq(SD.canon(SD.parse(cloud.text)), cloud.text, 'the account\'s text is canonical on both sides');
  // an old device in the account: the marks wait, as every keyed list
  { const d2 = JSON.parse(cloud.text); d2.devices.old = {sv: 2, kind: 'kodi', name: 'old', at: 1};
    const keep = cloud.text; cloud.text = SD.canon(d2); cloud.n++;
    const p2 = {own: {'movie:1': {type: 'paused', at: 5000, pos: 1}}, sync: null, writes: 0, read() { return {own: this.own, sync: this.sync}; }, write() { this.writes++; }};
    await webRound(new Host(p2));
    ok(p2.writes === 0 && !('keyed' in JSON.parse(cloud.text)), 'a device below sync level 3: no keyed lists, nothing applied');
    cloud.text = keep; cloud.n++; }

  // ---------------------------------------------------------------- 6. static
  const lib = (f) => fs.readFileSync(path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'lib', f), 'utf8');
  const wsrc = fs.readFileSync(path.join(WEB, 'websync.js'), 'utf8');
  for (const u of new Set(wsrc.match(/tnsleep_\w*|tn_sleep\w*/g) || [])) ok(['tnsleep_', 'tnsleep_marks', 'tnsleep_sync', 'tnsleep_cfg'].includes(u), 'websync.js touches only the marks stores: ' + u);
  ok(!/rd\('(?!cfg'|marks'|sync')/.test(wsrc), 'websync.js reads only cfg / marks / sync of the sleep store');
  ok(/c\.consent !== true \|\| c\.syncMarks !== true/.test(wsrc), 'websync.js: both switches');
  ok(/sleep_on'\) == 'true' and s\.get\('sleep_sync'\) == 'true'/.test(lib('autosync.py')), 'autosync.py: both switches');
  ok(/def _sync_on\(\)/.test(lib('sleepkodi.py')) && /sleepsync\.foreign\(store\) if _sync_on\(\)/.test(lib('sleepkodi.py')) && /sleepsync\.live\(store\)/.test(lib('sleepkodi.py')), 'sleepkodi.py: folder rows and the history ☾ read the account\'s marks only with the switch');
  ok(/<setting id="sleep_sync"[^>]*type="bool" default="false"/.test(fs.readFileSync(path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'settings.xml'), 'utf8')), 'settings.xml: sleep_sync, off by default');
  ok(/syncMarks: false/.test(fs.readFileSync(path.join(WEB, 'sleep.js'), 'utf8')), 'sleep.js: off by default');
  ok(!/^import xbmc|^from resources\.lib\.common/m.test(lib('sleepsync.py')), 'sleepsync.py is pure');
  console.log('t_sleepsync OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
