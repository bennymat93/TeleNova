'use strict';
// 11.13.0 (QA round 20: regression sweep of 11.6.0 - 11.12.0): plain node, no network.
//   1. a transfer Replace keeps the Continue watching marks and the kept-aside resume points of a profile the sender
//      did not send (11.7.0 made them per-profile data; Replace still wiped the whole bn_marks store and every
//      bn_player_resume_<uid>, while the profile itself stays - 7.1)
//   2. Replace of a profile that came keeps that profile's finished viewings still waiting for Google Drive
//   3. a sender that never switched profiles (no bn_user in its storage) still hands its resume points over
//      (11.9.0 resumeByUser gave them to no one)
//   4. catalog.js's English-plot fallback (11.11.0) follows the content language TMDb is asked in
const assert = require('assert');
const path = require('path');
if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = require('crypto').webcrypto;
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const SD = require(path.join(WEB, 'syncdoc.js'));
const Store = require(path.join(WEB, 'store.js'));
global.SyncDoc = SD;
const UI = require(path.join(WEB, 'users_ui.js'));
require(path.join(WEB, 'transfer.js'));
const X = globalThis.TNTransfer._core;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
function storage() { const m = new Map(); return {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i], get length() { return m.size; }, _m: m}; }
const env = (ls) => ({ls, info: {kind: 'desktop'}, tgOn: false, noIdb: true, noUndo: true, noAclLoad: true, locked: false});
const now = Date.now();
const users2 = [{id: 'u1', name: 'A', created: 1, renamed: 0, deleted: 0}, {id: 'u2', name: 'B', created: 2, renamed: 0, deleted: 0}];

(async () => {
  // ---- 1 + 2. Replace and the per-profile marks / resume points
  {
    const ls = storage();
    ls.setItem('bn_users', JSON.stringify(users2));
    ls.setItem('bn_user', JSON.stringify('u2'));
    ls.setItem('bn_marks', JSON.stringify({v: 1, u: {
      u1: {items: {'movie:1': {key: 'movie:1', at: now}}, hist: {}, gone: {}, out: {}, sent: {}},
      u2: {items: {'movie:5': {key: 'movie:5', at: now}}, hist: {}, gone: {}, out: {'tv:1:1:1': {key: 'tv:1:1:1', done: now - 10, stops: []}, 'tv:1:1:2': {key: 'tv:1:1:2', done: now - 20, stops: []}}, sent: {}}}}));
    ls.setItem('bn_player_resume_u1', JSON.stringify({'movie:a0': {t: 1}}));
    UI.TNUsersAcl._setStore(Store.make(ls, SD, {now: () => 1800000000}));
    const p = {v: 1, app: 'tn-xfer', from: {kind: 'desktop'}, sections: {settings: false, stores: true},
      web: {cfg: {}, idb: {}, stores: {bn_user: {v: JSON.stringify('u2'), c: 'copy'}, bn_users: {v: JSON.stringify([users2[1]]), c: 'copy'},
        bn_marks: {v: JSON.stringify({v: 1, u: {u2: {items: {'movie:7': {key: 'movie:7', at: now}}, hist: {}, sent: {'tv:1:1:2': now}}}}), c: 'copy'}}}};
    await X.apply(p, 'replace', env(ls));
    const mk = JSON.parse(ls.getItem('bn_marks'));
    ok(JSON.parse(ls.getItem('bn_users')).some((u) => u.id === 'u1'), 'replace: the profile the sender lacks stays (7.1)');
    ok(mk.u.u1 && mk.u.u1.items['movie:1'], 'replace: that profile keeps its Continue watching: ' + ls.getItem('bn_marks'));
    // 11.14.0 (owner: "always merge"): Replace merges Continue watching too - this device's mark stays beside the sender's
    ok(mk.u.u2.items['movie:7'] && mk.u.u2.items['movie:5'], 'replace: Continue watching is merged (both marks)');
    ok(mk.u.u2.out['tv:1:1:1'], 'replace: a finished viewing still waiting for Google Drive stays');
    ok(!mk.u.u2.out['tv:1:1:2'], 'replace: one the sender says Drive already took goes');
    ok(ls.getItem('bn_player_resume_u1') === JSON.stringify({'movie:a0': {t: 1}}), 'replace: that profile\'s resume points kept aside stay');
    // nothing of Continue watching sent at all: Replace does not wipe it
    const p2 = {v: 1, app: 'tn-xfer', from: {kind: 'desktop'}, sections: {settings: false, stores: true}, web: {cfg: {}, idb: {}, stores: {bn_favs_3x: {v: '[]', c: 'copy'}}}};
    await X.apply(p2, 'replace', env(ls));
    ok(ls.getItem('bn_marks') && JSON.parse(ls.getItem('bn_marks')).u.u1, 'replace without marks: the marks stay');
    ok(typeof X.replaceMarks === 'function' && X.replaceMarks(null, '{"v":1,"u":{}}') === '{"v":1,"u":{}}', 'replaceMarks: nothing here -> theirs');
  }

  // ---- 3. a sender without bn_user (its profile was never switched: store.js current() = the first profile)
  for (const sentUsers of [null, JSON.stringify([users2[0]])]) {
    const ls = storage();
    ls.setItem('bn_player_resume', JSON.stringify({'movie:here': {t: 4}}));
    UI.TNUsersAcl._setStore(Store.make(ls, SD, {now: () => 1800000000}));
    const stores = {bn_player_resume: {v: JSON.stringify({'movie:sent': {t: 9}}), c: 'copy'}};
    if (sentUsers) stores.bn_users = {v: sentUsers, c: 'copy'};
    const p = {v: 1, app: 'tn-xfer', from: {kind: 'desktop'}, sections: {settings: false, stores: true}, web: {cfg: {}, idb: {}, stores}};
    await X.apply(p, 'merge', env(ls));
    const live = JSON.parse(ls.getItem('bn_player_resume') || '{}');
    ok(live['movie:sent'] && live['movie:here'], 'no bn_user sent (' + (sentUsers ? 'users listed' : 'no users') + '): the resume points arrive: ' + ls.getItem('bn_player_resume'));
  }
  // ---- 4. the series page's English-plot fallback asks by TMDb's language (app.js pageTitle's rule), not the app's
  {
    const src = require('fs').readFileSync(path.join(WEB, 'catalog.js'), 'utf8');
    ok(/TN\.tmdbLang\(\) : TN\.lang\(\)\) !== \(typeof TN\.tmdbLang === 'function' \? 'en-US'/.test(src), 'catalog: the plot fallback follows tmdbLang');
  }
  console.log('REGRESS 11.13.0 OK (' + n + ' checks)');
})().catch((e) => { console.log('FAIL t_regress_1113:', e && e.stack || e); process.exit(1); });
