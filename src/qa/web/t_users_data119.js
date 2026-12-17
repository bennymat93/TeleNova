'use strict';
// 11.9.0 (QA round 4: users, data and sync): plain node, no network.
//   1. a transfer Merge and a backup restore keep Continue watching's tombstones, Drive outbox and Drive marks
//      (gone / out / sent): they used to keep only items and hist
//   2. a transfer gives each profile's resume points to that profile (the sender's active set went to the
//      receiver's active profile)
//   3. store.rename refuses another live profile's name (Kodi users.store_rename since 6.5.1)
//   4. a Kodi backup's bn_user.json says whose lists are at the top of the zip (web readFiles)
//   5. the Users page shows the store's errors in the app's language
const assert = require('assert');
const path = require('path');
if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = require('crypto').webcrypto;
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const SD = require(path.join(WEB, 'syncdoc.js'));
const Store = require(path.join(WEB, 'store.js'));
const B = require(path.join(WEB, 'backup.js'));
global.SyncDoc = SD;
const UI = require(path.join(WEB, 'users_ui.js'));
require(path.join(WEB, 'transfer.js'));
const X = globalThis.TNTransfer._core;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
function storage() { const m = new Map(); return {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i], get length() { return m.size; }, _m: m}; }
const now = Date.now();

(async () => {
  // ---- 1. Continue watching: gone / out / sent survive a transfer Merge and a backup restore
  const mine = {v: 1, u: {u1: {items: {'movie:1': {key: 'movie:1', at: now - 5000}}, hist: {},
    gone: {'movie:9': now - 1000}, out: {'tv:1:1:1': {key: 'tv:1:1:1', done: now - 2000, stops: []}}, sent: {'movie:8': now - 3000}}}};
  const theirs = {v: 1, u: {u1: {items: {'movie:9': {key: 'movie:9', at: now - 9000}, 'movie:2': {key: 'movie:2', at: now - 100}}, hist: {}}}};
  const got = JSON.parse(X.mergeMarks(JSON.stringify(mine), JSON.stringify(theirs))).u.u1;
  ok(got.out && got.out['tv:1:1:1'], 'transfer merge: the Drive outbox of this device stays');
  ok(got.gone && got.gone['movie:9'] && !got.items['movie:9'], 'transfer merge: a video removed here does not come back');
  ok(got.sent && got.sent['movie:8'], 'transfer merge: what Drive took stays marked');
  ok(got.items['movie:1'] && got.items['movie:2'], 'transfer merge: both sides\' items');
  const r = B.mergeMarksOf(mine.u.u1, theirs.u.u1);
  ok(r.out['tv:1:1:1'] && r.gone['movie:9'] && !r.items['movie:9'] && r.sent['movie:8'] && r.items['movie:2'], 'restore merge: the same');
  {
    const s = Store.make(storage(), SD, {now: () => 1800000000});
    const files = B.makeFiles(s, SD, {lang: 'he'}, 1, theirs);
    let cur = JSON.parse(JSON.stringify(mine));
    B.restoreInto(s, SD, B.readFiles(files, SD), {get: () => cur, put: (v) => { cur = v; }});
    ok(cur.u.u1.out['tv:1:1:1'] && !cur.u.u1.items['movie:9'] && cur.u.u1.items['movie:2'], 'restore: the outbox and the tombstone stay');
  }

  // ---- 2. resume points per profile in a transfer
  {
    const ls = storage();
    ls.setItem('bn_users', JSON.stringify([{id: 'u1', name: 'A', created: 1, renamed: 0, deleted: 0}, {id: 'u2', name: 'B', created: 2, renamed: 0, deleted: 0}]));
    ls.setItem('bn_user', JSON.stringify('u2'));
    ls.setItem('bn_player_resume', JSON.stringify({'movie:b': {t: 5}}));        // u2's (active here)
    ls.setItem('bn_player_resume_u1', JSON.stringify({'movie:a0': {t: 1}}));
    UI.TNUsersAcl._setStore(Store.make(ls, SD, {now: () => 1800000000}));   // no owner lock: owner rights
    const p = {v: 1, app: 'tn-xfer', from: {kind: 'desktop'}, sections: {settings: false, stores: true},
      web: {cfg: {}, idb: {}, stores: {bn_user: {v: JSON.stringify('u1'), c: 'copy'},
        bn_player_resume: {v: JSON.stringify({'movie:a1': {t: 9}}), c: 'copy'},            // the sender's active = u1
        bn_player_resume_u2: {v: JSON.stringify({'movie:b2': {t: 7}}), c: 'copy'},
        bn_player_resume_u7: {v: JSON.stringify({'movie:x': {t: 3}}), c: 'copy'}}}};    // a profile not kept here
    await X.apply(p, 'merge', {ls, info: {kind: 'desktop'}, tgOn: false, noIdb: true, noUndo: true, noAclLoad: true, locked: false});
    const live = JSON.parse(ls.getItem('bn_player_resume')), a = JSON.parse(ls.getItem('bn_player_resume_u1'));
    ok(live['movie:b'] && live['movie:b2'] && !live['movie:a1'], 'transfer: the active profile here gets only its own resume points: ' + ls.getItem('bn_player_resume'));
    ok(a['movie:a0'] && a['movie:a1'], 'transfer: the sender\'s active profile\'s points go to that profile: ' + ls.getItem('bn_player_resume_u1'));
    ok(ls.getItem('bn_player_resume_u7') == null, 'transfer: no points for a profile this device does not keep');
    ok(ls.getItem('bn_user') === JSON.stringify('u2'), 'transfer: the active profile here stays');
  }

  // ---- 3. rename to another profile's name
  {
    const s = Store.make(storage(), SD, {now: () => 1800000000});
    const b = s.create('Bob');
    assert.throws(() => s.rename(b, 'bob'.replace('b', 'B')) || s.rename(s.FIRST, ' BOB '), /name exists/);
    s.rename(b, 'BOB');
    ok(s.users().find((u) => u.id === b).name === 'BOB', 'rename: the own name in another case is fine');
    ok(s.users().find((u) => u.id === s.FIRST).name === '', 'rename: another profile\'s name is refused');
    n++;
  }

  // ---- 4. a Kodi backup names its active profile (bn_user.json)
  {
    const files = {'bn_backup.txt': 'x', [B.NOVA + 'users.json']: JSON.stringify([{id: 'u1', name: 'A'}, {id: 'u2', name: 'B'}]),
      [B.NOVA + 'history.json']: JSON.stringify([{key: 'top', ts: 5}]), 'bn_user.json': JSON.stringify({current: 'u2'})};
    const rf = B.readFiles(files, SD);
    ok(rf.current === 'u2' && rf.data.u2.history[0].key === 'top' && !rf.data.u1.history.length, 'readFiles: the top lists are bn_user.json\'s profile');
  }

  // ---- 5. the Users page's error texts
  {
    const src = require('fs').readFileSync(path.join(WEB, 'users_ui.js'), 'utf8');
    ok(/name exists' && C && C\.X \? C\.X\('u_exists'\)/.test(src), 'users_ui: name exists -> u_exists');
    const app = require('fs').readFileSync(path.join(WEB, 'app.js'), 'utf8');
    ok((app.match(/u_exists:/g) || []).length === 3, 'u_exists in he / en / ru');
  }
  console.log('USERS DATA 11.9.0 OK (' + n + ' checks)');
})().catch((e) => { console.log('FAIL t_users_data119:', e && e.stack || e); process.exit(1); });
