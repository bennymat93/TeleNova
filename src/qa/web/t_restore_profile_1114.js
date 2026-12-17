'use strict';
// node t_restore_profile_1114.js - 11.14.0 (owner's decision "no popup, the user decides"): a restore from a backup
// (the full backup, the lists zip, Google Drive - all through backup.js restoreBytes -> restoreInto) never changes the
// active profile by itself and shows no profile question: the viewer stays on the profile in use and switches alone.
// Real store.js / syncdoc.js / backup.js / users_ui.js, a memory localStorage; no network.
const assert = require('assert'), fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const SD = require(path.join(WEB, 'syncdoc.js'));
const Store = require(path.join(WEB, 'store.js'));
const B = require(path.join(WEB, 'backup.js'));
global.SyncDoc = SD;
const UI = require(path.join(WEB, 'users_ui.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
function storage() { const m = new Map(); return {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i], get length() { return m.size; }, _m: m}; }
const users = (list) => JSON.stringify(list.map(([id, name, created]) => ({id, name, created, renamed: created, deleted: 0})));
// the backup: made on a device with two profiles, the first one created long ago
const ls0 = storage();
ls0.setItem('bn_users', users([['u3', 'Dad', 10], ['u4', 'Kids', 20]]));
ls0.setItem('bn_user', JSON.stringify('u4'));
const files = B.makeFiles(Store.make(ls0, SD, {now: () => 1800000000}), SD, {lang: 'he'}, 1, null);
const keep = (ls) => (uid) => ls.setItem('bn_user', JSON.stringify(uid));

// 1. this device uses its only profile (no explicit choice stored): the restored profiles sort ahead of it
{
  const ls = storage();
  ls.setItem('bn_users', users([['u9', 'Me', 500]]));
  const s = Store.make(ls, SD, {now: () => 1800000000});
  UI.TNUsersAcl._setStore(s);
  ok(s.current() === 'u9', 'before: u9');
  B.restoreInto(s, SD, B.readFiles(files, SD), null, keep(ls));
  ok(s.live().map((u) => u.id).join() === 'u3,u4,u9', 'the backup\'s profiles came in: ' + s.live().map((u) => u.id).join());
  ok(s.current() === 'u9', 'the active profile stays u9 (was: silently u3, the first by creation) - ' + s.current());
}
// 1b. the same restore without the hook (the old behaviour) moved the profile: the case is real
{
  const ls = storage();
  ls.setItem('bn_users', users([['u9', 'Me', 500]]));
  const s = Store.make(ls, SD, {now: () => 1800000000});
  UI.TNUsersAcl._setStore(s);
  B.restoreInto(s, SD, B.readFiles(files, SD), null);
  ok(s.current() === 'u3', 'without keeping it the active profile moved to the restored u3 (the fault this fixes)');
}
// 2. an explicit choice stays as it was; the backup's own active profile (u4) is not taken over
{
  const ls = storage();
  ls.setItem('bn_users', users([['u1', '', 1], ['u9', 'Me', 500]]));
  ls.setItem('bn_user', JSON.stringify('u9'));
  const s = Store.make(ls, SD, {now: () => 1800000000});
  UI.TNUsersAcl._setStore(s);
  B.restoreInto(s, SD, B.readFiles(files, SD), null, keep(ls));
  ok(s.current() === 'u9' && JSON.parse(ls.getItem('bn_user')) === 'u9', 'an explicit choice stays; the backup\'s active profile is not switched to');
}
// 3. a fresh device (the default profile): stays on it
{
  const ls = storage();
  const s = Store.make(ls, SD, {now: () => 1800000000});
  UI.TNUsersAcl._setStore(s);
  B.restoreInto(s, SD, B.readFiles(files, SD), null, keep(ls));
  ok(s.current() === 'u1', 'a fresh device stays on its profile (' + s.current() + ')');
}
// 4. the code: restoreBytes keeps the profile; no profile switch, picker or popup after a full restore
const SRC = fs.readFileSync(path.join(WEB, 'backup.js'), 'utf8');
ok(/\(uid\) => \{ if \(TN\.get\('user', null\) !== uid\) TN\.put\('user', uid\); \}\);   \/\/ 11\.14\.0/.test(SRC), 'restoreBytes passes the keep hook');
const panel = SRC.slice(SRC.indexOf('async function fullRestore('), SRC.indexOf('const cfgError = '));
ok(!/switchTo|setUser|'user'|#\/users/.test(panel), 'the full restore switches no profile and opens no profile page');
console.log('t_restore_profile_1114 OK (' + n + ' checks)');
