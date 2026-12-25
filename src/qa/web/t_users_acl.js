'use strict';
// 7.1 users owner lock (design_users B2/B3): store gates, fallback, acl merge, v split, PBKDF2, filterIncoming.
//   node t_users_acl.js
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const SD = require(path.join(WEB, 'syncdoc.js'));
const Store = require(path.join(WEB, 'store.js'));
global.SyncDoc = SD;
const UI = require(path.join(WEB, 'users_ui.js'));
const bad = [];
const check = (c, what) => { if (!c) bad.push(what); };
const throws = (f, msg) => { try { f(); return false; } catch (e) { return !msg || e.message === msg; } };
function storage() { const m = new Map(); return {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k)}; }

(async () => {
  let t = 1800000000;
  const ls = storage(), ss = storage();
  const s = Store.make(ls, SD, {now: () => t, session: ss});
  const a = s.live()[0].id;
  const b = s.create('Bob'), c = s.create('Carol');
  ls.setItem('bn_user', JSON.stringify(a));
  check(s.can('delete', b) && s.can('create', ''), 'no owner PIN: everything open (old behaviour)');
  check(s.ensureAcl() && s.ownerId() === a && s.acl().admin[1] === 1, 'weak first owner, stamp 1');
  // owner PIN
  const rec = await UI.TNUsersAcl.hash('123456');
  check(await UI.TNUsersAcl.verify('123456', rec) && !(await UI.TNUsersAcl.verify('123457', rec)), 'pbkdf2 verify');
  check(rec.i === 200000 && Buffer.from(rec.s, 'base64').length === 16, 'pbkdf2 record shape');
  const again = await UI.TNUsersAcl.hash('123456', rec.s, rec.i);
  check(again.h === rec.h, 'pbkdf2 deterministic for a salt');
  s.setOwner(a, rec, await UI.TNUsersAcl.hash('ABCDEFGHJKLM'), {by: 'x', name: 'test'});
  check(s.ownerLocked() && s.ownerOpen(), 'owner set and unlocked');
  s.setPin(b, await UI.TNUsersAcl.hash('4444'));
  t += 601;
  check(!s.ownerOpen(), 'owner unlock ends after 10 minutes');
  // gates in the store, not only in the UI
  check(throws(() => s.create('Eve'), 'locked'), 'create gated');
  check(throws(() => s.remove(c), 'locked'), 'delete gated');
  check(throws(() => s.rename(c, 'X'), 'locked'), 'rename of an open profile gated (owner only)');
  check(throws(() => s.switchTo(b), 'locked'), 'switch to a PIN profile gated');
  check(s.switchTo(c), 'switch to an open profile allowed');
  check(throws(() => s.setPin(b, null), 'locked'), 'remove another PIN gated');
  s.grant(b);
  check(s.switchTo(b) && s.current() === b, 'switch after the profile PIN');
  s.rename(b, 'Bobby');
  check(s.live().find((u) => u.id === b).name === 'Bobby', 'own rename with its PIN');
  check(s.acl().ops[b].ren > 0 && s.acl().names[b][0] === 'Bobby', 'rename stamps ops + names');
  check(throws(() => s.remove(a), 'locked') || throws(() => s.remove(a)), 'owner profile never deleted');
  s.grantOwner();
  check(throws(() => s.remove(a)), 'owner own profile not deletable even when unlocked');
  s.switchTo(c);
  check(s.unlockState().uid !== b, 'profile unlock ends at the switch');
  // fallback: never lands on a locked profile
  const list = s.users().map((u) => Object.assign({}, u));
  list.find((u) => u.id === c).deleted = t;
  s.setUsers(list);
  check(s.current() === '', 'fallback: only the owner and a PIN profile left -> no profile');
  // merge: the v split
  const base = SD.merge(null, null);
  check(base.v === 2 && SD.VERSION === 3 && SD.BASE_V === 2, 'empty doc stays v2');
  const docA = {v: 2, users: s.users(), data: {}, settings: {}, files: {}, acl: s.acl()};
  check(SD.merge(docA, null).v === 3, 'v 3 once the owner PIN exists');
  const noPin = SD.merge({v: 2, users: [], acl: {admin: ['u1', 1]}}, null);
  check(noPin.v === 2, 'v stays 2 without an owner PIN');
  // an old device deletes and renames a protected user without ops: undone; merge idempotent
  const old = JSON.parse(JSON.stringify({v: 2, users: s.users(), data: {}, settings: {}, files: {}}));
  old.users.find((u) => u.id === b).deleted = t + 50;
  old.users.find((u) => u.id === a).name = 'Hacker'; old.users.find((u) => u.id === a).renamed = t + 50;
  const m1 = SD.merge(docA, old), m2 = SD.merge(m1, old), m3 = SD.merge(m2, m1);
  check(!m1.users.find((u) => u.id === b).deleted, 'old delete of a protected user undone');
  check(SD.canon(m2) === SD.canon(m3), 'acl merge converges');
  // a forged later stamp loses to at+1 of a local write? (merge_acl: later wins per field)
  const forged = {pin: {}}; forged.pin[a] = [null, 5];
  const mf = SD.merge_acl(s.acl(), forged);
  check(SD.acl_pin(mf, a), 'older forged PIN removal loses');
  check(SD.canon(SD.merge_acl(mf, s.acl())) === SD.canon(SD.merge_acl(s.acl(), mf)), 'merge_acl commutative');
  // filterIncoming: a non-owner keeps only its own lists
  global.TNStore = s; UI.TNUsersAcl._setStore(s);
  t += 601;
  s.grant(b);
  ls.setItem('bn_user', JSON.stringify(b));
  const inc = UI.TNUsersAcl.filterIncoming({users: old.users, data: {[a]: {history: []}, [b]: {history: []}}, acl: {}});
  check(Object.keys(inc.data).join() === b, 'filterIncoming: non-owner restores only its own lists');
  check(!inc.users.find((u) => u.id === b).deleted, 'filterIncoming undoes an unstamped delete');
  check(UI.TNUsersAcl.can('create', '') === false && UI.TNUsersAcl.isOwner() === false, 'contract can / isOwner');
  check(/^[A-Z2-9]{12}$/.test(UI.TNUsersAcl.recoveryCode()), 'recovery code 12 base32');
  // 11.15: the PINs taken off (one, the owner's, all), and the removal wins in the sync over a device that still has them
  {
    let t2 = 1800000000;
    const mk = () => Store.make(storage(), SD, {now: () => t2, session: storage()});
    const x = mk(), o = x.live()[0].id, p = x.create('Dan'), q = x.create('Eve');
    const pin = await UI.TNUsersAcl.hash('123456', null, 1000);
    x.ensureAcl(); x.setOwner(o, pin, pin, {by: 'x', name: 'x'}); x.setPin(p, pin); x.setPin(q, pin);
    const other = SD.copy(x.acl());
    x.lock();
    check(throws(() => x.clearPins(''), 'locked') && throws(() => x.clearPins(o), 'locked') && throws(() => x.clearPins(p), 'locked'), 'removing PINs needs the owner PIN');
    x.grantOwner(); t2 += 5;
    x.clearPins(p);
    check(!x.hasPin(p) && x.hasPin(q) && x.ownerLocked(), 'one PIN removed, the others stay');
    x.clearPins(o);
    check(!x.ownerLocked() && x.hasPin(q) && !(x.acl().recovery || [])[0] && x.ownerId() === o, 'the owner PIN removed with its recovery code; the owner stays');
    x.clearPins('');
    check(![o, p, q].some((u) => x.hasPin(u)), 'all PINs removed');
    const m = SD.merge_acl(other, x.acl());
    check(![o, p, q].some((u) => SD.acl_pin(m, u)) && !SD.acl_locked(m) && !(m.recovery || [])[0], 'sync: the removal reaches a device that still had them');
    x.lock();
    check(x.can('create', '') && x.can('switch', q) && x.current(), 'afterwards everything opens without a PIN');
  }
  for (const x of bad) console.log('FAIL', x);
  console.log(bad.length ? 'USERS ACL: ' + bad.length + ' problems' : 'USERS ACL OK');
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
