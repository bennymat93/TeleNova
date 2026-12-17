'use strict';
// 11.7.0 (round 8: storage, sync, accounts, backup) - node t_store1170.js, prints one OK line.
//   1. resume points (bn_player_resume) belong to the active profile: a switch / a delete never hands them to another
//   2. the extra AI keys (gemini_keys / claude_keys) never in a plain backup zip, and sealed in the sync document
//   3. player_engine (the video player of THIS device) is never synced, transferred or restored onto another device
//   4. Continue watching (bn_marks): in the backup zip and back, merged per user on a transfer, under the users lock
//   5. a backup on an owner-locked device without the owner: only the active profile's lists
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = require('crypto').webcrypto;
const SD = require(path.join(WEB, 'syncdoc.js'));
const Store = require(path.join(WEB, 'store.js'));
const TW = require(path.join(WEB, 'twins.js'));
const WS = require(path.join(WEB, 'websync.js')).make(SD);
const B = require(path.join(WEB, 'backup.js'));
global.SyncDoc = SD;
const UI = require(path.join(WEB, 'users_ui.js'));
require(path.join(WEB, 'transfer.js'));
const X = globalThis.TNTransfer._core;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
function storage() { const m = new Map(); return {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m}; }

(async () => {
  // ---------------------------------------------------------------- 1. resume points per profile
  {
    let t = 1800000000;
    const ls = storage(), s = Store.make(ls, SD, {now: () => t});
    const a = s.current(), b = s.create('Bob');
    ls.setItem('bn_player_resume', JSON.stringify({'movie:1': {t: 600, d: 6000, at: t}}));
    ok(s.switchTo(b), 'switched to B');
    ok(ls.getItem('bn_player_resume') === null, 'B does not see the place A stopped at');
    ls.setItem('bn_player_resume', JSON.stringify({'movie:2': {t: 90, d: 3000, at: t}}));
    ok(s.switchTo(a) && JSON.parse(ls.getItem('bn_player_resume'))['movie:1'].t === 600 && !JSON.parse(ls.getItem('bn_player_resume'))['movie:2'], 'back to A: A\'s points, not B\'s');
    ok(JSON.parse(ls.getItem('bn_player_resume_' + b))['movie:2'].t === 90 && ls.getItem('bn_player_resume_' + a) === null, 'B\'s points wait aside');
    ls.setItem('bn_marks', JSON.stringify({v: 1, u: {[a]: {items: {}, hist: {}}, [b]: {items: {'movie:2': {at: 1}}, hist: {}}}}));
    s.remove(b);
    ok(ls.getItem('bn_player_resume_' + b) === null, 'a deleted profile\'s points go with it');
    ok(!JSON.parse(ls.getItem('bn_marks')).u[b] && JSON.parse(ls.getItem('bn_marks')).u[a], '... and its Continue watching marks');
    // the active user deleted on another device: its points are not handed to the profile this browser moves to
    const c = s.create('Carol');
    s.switchTo(c);
    ls.setItem('bn_player_resume', JSON.stringify({'movie:9': {t: 300, d: 3000, at: t}}));
    const list = s.users().map((u) => Object.assign({}, u, u.id === c ? {deleted: t + 5} : {}));
    s.setUsers(list);
    ok(s.current() === a && JSON.parse(ls.getItem('bn_player_resume'))['movie:1'] && !JSON.parse(ls.getItem('bn_player_resume'))['movie:9'], 'deleted elsewhere: the next profile gets its own points only');
  }

  // ---------------------------------------------------------------- 2. extra AI keys
  ok(B.SECRET_RX.test('gemini_keys') && B.SECRET_RX.test('claude_keys') && !B.SECRET_RX.test('ai_mode') && !B.SECRET_RX.test('claude_model'), 'backup: the AI key lists are secrets');
  {
    const ls = storage(), s = Store.make(ls, SD, {now: () => 1800000000});
    const files = B.makeFiles(s, SD, {lang: 'he', gemini_keys: 'AIzaSECRET-ONE\nAIzaSECRET-TWO', claude_keys: 'sk-ant-SECRET'}, 1);
    ok(!files[B.WEB].includes('SECRET') && JSON.parse(files[B.WEB]).cfg.lang === 'he', 'plain zip: no extra AI key in it');
    const settings = {'plugin.video.nova': {gemini_keys: ['k1\nk2', 5], claude_keys: ['c1', 5], ai_mode: ['auto', 5]}};
    const took = WS.takeSecrets(settings);
    ok(took['plugin.video.nova'].gemini_keys && took['plugin.video.nova'].claude_keys && !settings['plugin.video.nova'].gemini_keys && settings['plugin.video.nova'].ai_mode, 'sync: the AI key lists go into the sealed envelope');
  }

  // ---------------------------------------------------------------- 3. player_engine stays on its device
  ok(TW.isLocal('player_engine') && TW.isLocal('bn_player_engine'), 'twins: player_engine is device-only (never in section web)');
  {
    const port = {cfgKeys: () => ['player_engine', 'lang'], cfgGet: (k) => ({player_engine: 'app', lang: 'he'})[k], cfgSet() {}, get: () => undefined, put() {}, drop() {}};
    const ids = WS.units(port, null).map((u) => u.id);
    ok(!ids.includes('web/player_engine') && ids.includes('web/lang'), 'sync units: lang travels, player_engine does not');
    const ls = {_m: new Map([['bn_cfg', JSON.stringify({player_engine: 'app', lang: 'en'})]])};
    ls.getItem = (k) => (ls._m.has(k) ? ls._m.get(k) : null); ls.setItem = (k, v) => ls._m.set(k, String(v)); ls.removeItem = (k) => ls._m.delete(k);
    Object.defineProperty(ls, 'length', {get: () => ls._m.size}); ls.key = (i) => Array.from(ls._m.keys())[i] || null;
    const p = await X.collect({tmlib: false, aicache: false}, {ls, info: {kind: 'tv', shell: 'android', name: 't', ver: ''}, noIdb: true});
    ok(!('player_engine' in p.web.cfg) && p.web.cfg.lang === 'en', 'transfer: the sender keeps its player choice');
  }

  // a store too big to travel is never replaced whole by the account's (smaller) copy
  {
    const big = {v: 1, u: {u1: {items: {}, hist: {}}}};
    for (let i = 0; i < 400; i++) big.u.u1.hist['movie:' + i] = {key: 'movie:' + i, title: 'x'.repeat(200), last: i};
    const stores = {marks: big}, puts = [];
    const port = {cfgKeys: () => [], cfgGet: () => undefined, cfgSet() {}, get: (k) => stores[k], put: (k, v) => { puts.push(k); stores[k] = v; }, drop() {}};
    const merged = SD.empty();
    merged.settings = SD.dict(); merged.settings.web = SD.dict(); merged.settings.web.bn_marks = [{v: 1, u: {u1: {items: {}, hist: {}}}}, 1800000999];
    WS.applyFrom(port, {set: {}}, merged, null);
    // 11.8.0: merged per video now (websync.js marksMerge): the local entries all stay
    ok(Object.keys(stores.marks.u.u1.hist).length === 400, 'sync: a local store over the size cap is not overwritten by the account\'s copy');
    stores.marks = {v: 1, u: {}};
    WS.applyFrom(port, {set: {}}, merged, null);
    ok(puts.includes('marks'), 'sync: a small one still takes the account\'s newer copy');
  }

  // ---------------------------------------------------------------- 4. Continue watching in backups and transfers
  const marksA = {v: 1, u: {u1: {items: {'movie:1': {key: 'movie:1', at: 100, lock: 50}, 'movie:3': {key: 'movie:3', at: 100}}, hist: {'movie:1': {key: 'movie:1', last: 100}}}}};
  {
    const ls = storage(), s = Store.make(ls, SD, {now: () => 1800000000});
    const files = B.makeFiles(s, SD, {lang: 'he'}, 1, marksA);
    const got = B.readFiles(files, SD);
    ok(got.web.marks.u.u1.items['movie:1'].lock === 50, 'the backup zip carries the marks');
    // restore into a browser that has its own marks: merged, the later item wins, a finished one stays out
    let mine = {v: 1, u: {u1: {items: {'movie:2': {key: 'movie:2', at: 300}, 'movie:1': {key: 'movie:1', at: 50, lock: 10}}, hist: {'movie:3': {key: 'movie:3', last: 200, done: 200}}}}};
    const ls2 = storage(), s2 = Store.make(ls2, SD, {now: () => 1800000000});
    B.restoreInto(s2, SD, got, {get: () => mine, put: (v) => { mine = v; }});
    const it = mine.u.u1.items;
    ok(it['movie:2'] && it['movie:1'].lock === 50 && !it['movie:3'], 'restore: merged per video (later mark wins, finished stays out)');
    let untouched = true;
    B.restoreInto(s2, SD, B.readFiles(B.makeFiles(s, SD, {lang: 'he'}, 1), SD), {get: () => mine, put: () => { untouched = false; }});
    ok(untouched, 'a backup without marks leaves them as they are');
  }
  {
    const mine = {v: 1, u: {u1: {items: {'movie:5': {key: 'movie:5', at: 10}}, hist: {}}, u9: {items: {'tv:1:1:1': {key: 'tv:1:1:1', at: 10}}, hist: {}}}};
    const out = JSON.parse(X.mergeMarks(JSON.stringify(mine), JSON.stringify(marksA)));
    ok(out.u.u9 && out.u.u9.items['tv:1:1:1'] && out.u.u1.items['movie:5'] && out.u.u1.items['movie:1'], 'transfer merge: every profile\'s marks stay, the sender\'s are added');
    ok(X.mergeMarks(null, JSON.stringify(marksA)) === JSON.stringify(marksA), 'transfer merge: nothing here takes the sender\'s');
  }
  {
    // the lock: a non-owner on an owner-locked device takes only the active profile's marks
    let t = 1800000000;
    const ls = storage(), ss = storage();
    const s = Store.make(ls, SD, {now: () => t, session: ss});
    const a = s.current(), b = s.create('Bob');
    ls.setItem('bn_user', JSON.stringify(a));
    s.ensureAcl();
    s.setOwner(a, await UI.TNUsersAcl.hash('123456'), null, null);
    t += 601; s.lock(); s.switchTo(b);
    global.TNStore = s; UI.TNUsersAcl._setStore(s);
    const inc = {v: 1, u: {[a]: {items: {'movie:1': {at: 1}}, hist: {}}, [b]: {items: {'movie:2': {at: 1}}, hist: {}}}};
    const f = UI.TNUsersAcl.filterIncoming({cfg: {}, stores: {bn_users: {v: SD.canon(s.users()), c: 'copy'}, bn_marks: {v: JSON.stringify(inc), c: 'copy'}}});
    const got = JSON.parse(f.stores.bn_marks.v);
    ok(got.u[b] && !got.u[a], 'transfer under the lock: a non-owner takes only the active profile\'s marks');
    // 5. the backup of that non-owner: only the active profile's lists
    s.addHistory({key: 'movie:7', label: 'b film'});
    const files = B.makeFiles(s, SD, {lang: 'he'}, 1, inc);
    ok(!Object.keys(files).some((p) => p.includes('/users/' + a + '/')) && JSON.parse(files[B.WEB]).marks.u[b] && !JSON.parse(files[B.WEB]).marks.u[a], 'backup without the owner: no other profile\'s lists or marks');
  }
  console.log('STORE 11.7.0 OK (' + n + ' checks)');
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
