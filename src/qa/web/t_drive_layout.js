'use strict';
// 11.8.1: the Drive Sync folder layout (owner answer 7: one shared folder, a subfolder per user) in web/gdrive.js:
// the pure index / Continue watching rules, then the browser part against a fake Drive (no network): the user's
// subfolder and its index entry, the one-time move of the flat layout-1 files (kept, read back before marked),
// archiveMarks (merge by key, newest wins, nothing dropped, {ok:false, why} never a throw), the sign-in event
// TN.emit('gdrive', 'signin'), one folder for two callers at once, a failed read is never taken for an empty file,
// and a new account forgets the old account's folder ids.  node src/qa/web/t_drive_layout.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const G = require(path.join(WEB, 'gdrive.js'));
const SD = require(path.join(WEB, 'syncdoc.js'));
const L = G.layout;
// (values made inside the page's own context have its own prototypes: compared as JSON)
const deq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m);
const TOK_A = 'ya29.AAAAAAAAAAAAAAAAAAAAAAAA', TOK_B = 'ya29.BBBBBBBBBBBBBBBBBBBBBBBB';

// ---------------------------------------------------------------- pure
deq([L.SYNC_DIR, L.LAYOUT, L.INDEX_FILE, L.CONT_FILE, L.USER_FILES, L.HOUSE_FILES],
  ['Sync', 2, 'users_index.json', 'continue-history.json', ['favourites.json', 'history.json', 'favourites_removed.json'], ['iptv.json', 'providers.json']]);
assert.ok(L.uidOk('u1') && L.uidOk('u0a1b2c3d') && !L.uidOk('') && !L.uidOk('../x') && !L.uidOk('u1\n') && !L.uidOk('a'.repeat(17)) && !L.uidOk(5));
assert.strictEqual(L.userPath('u1'), 'Sync/u1'); assert.strictEqual(L.userPath('a/b'), '');
assert.strictEqual(L.cleanLabel('  Dad\u0007\ufeff '), 'Dad'); assert.strictEqual(L.cleanLabel(7), '');
assert.strictEqual(L.cleanLabel('😀'.repeat(50)), '😀'.repeat(40));
deq(L.normIndex(null), {layout: 2, users: {}, migrated: {}});
deq(L.normIndex({layout: 1, extra: 1, users: {u1: {label: 'A', at: 5.7}, 'bad id': {label: 'x'}, u2: 'x'}, migrated: {flat: {to: '../x', at: -1, by: 'evil', files: {'history.json': 3, 'x.json': 4}}}}),
  {extra: 1, layout: 2, users: {u1: {label: 'A', at: 5}}, migrated: {flat: {to: '', at: 0, by: '', files: {'history.json': 3}}}});
let [ix, ch] = L.indexUser(null, 'u1', 'Dad', 100);
assert.ok(ch); deq(ix.users.u1, {label: 'Dad', at: 100});
[ix, ch] = L.indexUser(ix, 'u1', 'Dad', 200); assert.ok(!ch, 'same name: no write');
[ix, ch] = L.indexUser(ix, 'u1', '', 200); assert.ok(!ch && ix.users.u1.label === 'Dad', 'an empty name never replaces a known one');
[ix, ch] = L.indexUser(ix, 'u1', 'Abba', 300); assert.ok(ch && ix.users.u1.label === 'Abba' && ix.users.u1.at === 300, 'a renamed user');
[ix, ch] = L.indexUser(ix, 'x/y', 'Z', 300); assert.ok(!ch && !ix.users['x/y']);
assert.ok(L.flatPending(ix) && L.flatPending(null));
const fl = L.indexFlat(ix, 'u1', 400, 'web', {'favourites.json': 2, 'history.json': 3, 'favourites_removed.json': 0});
assert.ok(!L.flatPending(fl)); deq(fl.migrated.flat, {to: 'u1', at: 400, by: 'web', files: {'favourites.json': 2, 'history.json': 3, 'favourites_removed.json': 0}});
deq(L.indexFlat(null, '', 5, 'kodi', {}).migrated.flat, {to: '', at: 5, by: 'kodi', files: {}}, 'no flat files: marked too');
const E = (key, last, extra) => Object.assign({key, label: key, stops: [], first: 1, last, done: last, meta: {}}, extra || {});
let c = L.mergeContinue(null, [E('a', 10), E('b', 30), {nokey: 1}, E('', 5), 'x']);
deq(c.entries.map((e) => e.key), ['b', 'a']); assert.strictEqual(c.v, 1);
c = L.mergeContinue(c, [E('a', 50, {label: 'new'}), E('c', 20)]);
deq(c.entries.map((e) => e.key + e.last), ['a50', 'b30', 'c20'], 'newest wins, nothing dropped');
c = L.mergeContinue(c, [E('a', 40, {label: 'older'})]);
assert.strictEqual(c.entries[0].label, 'new', 'an older copy never replaces a newer one');
deq(L.mergeContinue([E('x', 1)], []).entries.map((e) => e.key), ['x'], 'a plain list reads too');
deq(L.mergeContinue({entries: [E('__proto__', 3)]}, []).entries.map((e) => e.key), ['__proto__']);

// ---------------------------------------------------------------- a fake Drive (two accounts) and a page
function fakeDrive() {
  const files = {}; let n = 0, clock = 0, failRead = '', fetches = 0;
  const accounts = {[TOK_A]: 'A', [TOK_B]: 'B'};
  const add = (acct, meta, content) => { const id = 'id' + acct + String(++n).padStart(4, '0'); files[id] = {id, acct, name: meta.name, mimeType: meta.mimeType || 'application/json', parents: meta.parents || ['root'], content: content || '', t: ++clock}; return files[id]; };
  const q = (s) => {
    const out = {}; let m;
    if ((m = /'((?:[^'\\]|\\.)*)' in parents/.exec(s))) out.parent = m[1].replace(/\\(.)/g, '$1');
    if ((m = /(?:^| and )name='((?:[^'\\]|\\.)*)'/.exec(s))) out.name = m[1].replace(/\\(.)/g, '$1');
    if (/mimeType='application\/vnd\.google-apps\.folder'/.test(s)) out.folders = true;
    return out;
  };
  const res = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), {status});
  async function fetchFn(url, opt) {
    fetches++;
    opt = opt || {};
    const auth = ((opt.headers || {}).Authorization || '').replace(/^Bearer /, ''), acct = accounts[auth];
    if (!acct) return res(401, {error: {message: 'auth'}});
    const u = new URL(url), method = opt.method || 'GET';
    let m;
    if (u.pathname === '/drive/v3/files' && method === 'GET') {
      const w = q(u.searchParams.get('q') || '');
      const list = Object.keys(files).map((k) => files[k]).filter((f) => f.acct === acct && f.parents.includes(w.parent) && (!w.name || f.name === w.name) && (!w.folders || f.mimeType === 'application/vnd.google-apps.folder'))
        .sort((a, b) => b.t - a.t).map((f) => ({id: f.id, name: f.name, mimeType: f.mimeType, modifiedTime: String(f.t)}));
      return res(200, {files: list});
    }
    if (u.pathname === '/drive/v3/files' && method === 'POST') { await new Promise((ok) => setTimeout(ok, 5)); return res(200, {id: add(acct, JSON.parse(opt.body)).id}); }
    if (u.pathname === '/upload/drive/v3/files' && method === 'POST') {
      const meta = JSON.parse(await opt.body.get('metadata').text());
      return res(200, {id: add(acct, meta, await opt.body.get('file').text()).id});
    }
    if ((m = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname)) && method === 'PATCH') {
      const f = files[decodeURIComponent(m[1])]; if (!f || f.acct !== acct) return res(404, {});
      f.content = await opt.body.text(); f.t = ++clock; return res(200, {id: f.id});
    }
    if ((m = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname)) && u.searchParams.get('alt') === 'media') {
      const f = files[decodeURIComponent(m[1])]; if (!f || f.acct !== acct) return res(404, {});
      if (failRead && f.name === failRead) return res(503, {});
      return res(200, f.content);
    }
    return res(400, {error: {message: 'unexpected ' + method + ' ' + url}});
  }
  const find = (acct, parentPath) => {          // path like 'BN Stream/Sync/u1' -> folder or file
    let parent = 'root', cur = null;
    for (const name of parentPath.split('/')) {
      cur = Object.keys(files).map((k) => files[k]).filter((f) => f.acct === acct && f.parents.includes(parent) && f.name === name).sort((a, b) => b.t - a.t)[0];
      if (!cur) return null;
      parent = cur.id;
    }
    return cur;
  };
  const count = (acct, parentPath) => { const p = find(acct, parentPath.split('/').slice(0, -1).join('/')), last = parentPath.split('/').slice(-1)[0];
    return Object.keys(files).map((k) => files[k]).filter((f) => f.acct === acct && f.name === last && f.parents.includes(p ? p.id : 'root')).length; };
  const put = (acct, dirPath, name, data) => {
    let parent = 'root';
    for (const d of dirPath.split('/')) { const f = find(acct, (parent === 'root' ? '' : '') + dirPath.split('/').slice(0, dirPath.split('/').indexOf(d) + 1).join('/')) || add(acct, {name: d, mimeType: 'application/vnd.google-apps.folder', parents: [parent]}); parent = f.id; }
    return add(acct, {name, parents: [parent]}, JSON.stringify(data));
  };
  const read = (acct, p) => { const f = find(acct, p); return f ? JSON.parse(f.content) : undefined; };
  return {fetch: fetchFn, find, count, put, read, files, setFailRead: (v) => { failRead = v; }, fetches: () => fetches};
}

function page(drive, opt) {
  opt = opt || {};
  const ses = {}, loc = {};
  if (opt.token) ses.tn_gd = JSON.stringify({token: opt.token, until: Date.now() + (opt.life || 3600e3)});
  const storage = (o) => ({getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = String(v); }, removeItem: (k) => { delete o[k]; }});
  const emitted = [], listeners = {}, prov = {};
  const users = opt.users || [{id: 'u1', name: 'Dad', created: 1, renamed: 0, deleted: 0}, {id: 'u2a3b4c5d', name: 'Kids', created: 2, renamed: 0, deleted: 0}];
  const data = {};
  const blank = () => ({history: [], favourites: [], removed: [], searches: [], marks: {}});
  let cur = opt.current === undefined ? 'u1' : opt.current;
  const TN = {
    i18n: {add() {}}, t: (k) => k, settings: {get: (k, d) => d, set() {}},
    store: {current: () => cur, users: () => users, data: (u) => JSON.parse(JSON.stringify(data[u] || blank())), putData: (u, d) => { data[u] = JSON.parse(JSON.stringify(d)); return true; }},
    SyncDoc: SD, emit: (ev, d) => emitted.push([ev, d]), registerProvider(n, impl) { prov[n] = impl; }, registerPage() {}, button() {}, put() {}, get: () => 0, route() {}, go() {},
  };
  const nav = {onLine: true};
  const win = {addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); }, removeEventListener() {}, open() { return null; }};
  const ctx = {TN, window: win, sessionStorage: storage(ses), localStorage: storage(loc), location: {href: 'https://x.test/web/', origin: 'https://x.test', hash: ''},
    crypto: require('crypto').webcrypto, fetch: drive.fetch, TextDecoder, Blob, FormData, URLSearchParams, URL, Response, setTimeout, clearTimeout, setInterval, clearInterval, navigator: nav, console, Promise, Uint8Array};
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WEB, 'gdrive.js'), 'utf8'), ctx, {filename: 'gdrive.js'});
  // the SHARED INTERFACE is on root.TNGdrive; the page's own provider has the same functions + syncNow
  assert.ok(typeof ctx.TNGdrive.archiveMarks === 'function' && typeof ctx.TNGdrive.userFolder === 'function', 'TNGdrive.archiveMarks / userFolder');
  assert.ok(ctx.TNGdrive.archiveMarks === prov.gdrive.archiveMarks && ctx.TNGdrive.userFolder === prov.gdrive.userFolder);
  return {D: prov.gdrive, emitted, data, nav, ses, loc, listeners, setCurrent: (u) => { cur = u; }};
}
const H = (key, ts) => ({key, ts, when: '16/12/2026 18:00', label: key});
const F = (kind, id, added) => ({kind, id, label: kind + id, added});
const tick = () => new Promise((ok) => setTimeout(ok, 0));

(async () => {
  // ---- signed out: archiveMarks answers, never throws; nothing is fetched
  { const dr = fakeDrive(), p = page(dr, {});
    deq(await p.D.archiveMarks('u1', [E('a', 1)]), {ok: false, why: 'signed_out'});
    deq(await p.D.archiveMarks('nobody', [E('a', 1)]), {ok: false, why: 'no_user'});
    deq(await p.D.archiveMarks('../u1', [E('a', 1)]), {ok: false, why: 'no_user'});
    await tick();
    assert.ok(!p.emitted.some((e) => e[0] === 'gdrive'), 'no sign-in event while signed out');
    assert.strictEqual(dr.fetches(), 0); }

  // ---- signed in: the event at load; the flat files of layout 1 move into the active user once
  const dr = fakeDrive();
  dr.put('A', 'BN Stream/Sync', 'favourites.json', [F('movie', 7, '01/12/2026 10:00')]);
  dr.put('A', 'BN Stream/Sync', 'history.json', [H('flat1', 50), H('both', 10)]);
  dr.put('A', 'BN Stream/Sync', 'favourites_removed.json', []);
  dr.put('A', 'BN Stream/Sync', 'iptv.json', {m3u: []});
  const p = page(dr, {token: TOK_A});
  p.data.u1 = {history: [H('local1', 60), H('both', 20)], favourites: [], removed: [], searches: [], marks: {}};
  await tick();
  deq(p.emitted.filter((e) => e[0] === 'gdrive'), [['gdrive', 'signin']], 'TN.emit(gdrive, signin) at load with a token');
  const n = await p.D.syncNow();
  deq(n, [1, 3]);
  deq(dr.read('A', 'BN Stream/Sync/u1/history.json').map((h) => h.key).sort(), ['both', 'flat1', 'local1']);
  deq(dr.read('A', 'BN Stream/Sync/u1/favourites.json').map((f) => f.id), [7]);
  deq(p.data.u1.history.map((h) => h.key).sort(), ['both', 'flat1', 'local1'], 'this browser has the merged lists');
  let idx = dr.read('A', 'BN Stream/Sync/users_index.json');
  assert.strictEqual(idx.layout, 2); assert.strictEqual(idx.users.u1.label, 'Dad');
  deq([idx.migrated.flat.to, idx.migrated.flat.by, idx.migrated.flat.files], ['u1', 'web', {'favourites.json': 1, 'history.json': 2, 'favourites_removed.json': 0}]);
  deq(dr.read('A', 'BN Stream/Sync/history.json').map((h) => h.key), ['flat1', 'both'], 'the flat files are kept as they were');
  assert.ok(dr.read('A', 'BN Stream/Sync/iptv.json'), 'the household files stay at the top');
  // a second user: own folder, the flat files are not merged again
  dr.put('A', 'BN Stream/Sync', 'history.json', [H('late_flat', 90)]);
  p.setCurrent('u2a3b4c5d');
  p.data.u2a3b4c5d = {history: [H('kid1', 5)], favourites: [], removed: [], searches: [], marks: {}};
  deq(await p.D.syncNow(), [0, 1]);
  deq(dr.read('A', 'BN Stream/Sync/u2a3b4c5d/history.json').map((h) => h.key), ['kid1'], 'kids see only their own history');
  idx = dr.read('A', 'BN Stream/Sync/users_index.json');
  assert.strictEqual(idx.users.u2a3b4c5d.label, 'Kids'); assert.strictEqual(idx.migrated.flat.to, 'u1');
  p.setCurrent('u1');
  await p.D.syncNow();
  assert.ok(!dr.read('A', 'BN Stream/Sync/u1/history.json').some((h) => h.key === 'late_flat'), 'the move is done once');
  assert.ok(!dr.read('A', 'BN Stream/Sync/u1/history.json').some((h) => h.key === 'kid1'));
  // 11.8.0 early return kept: no active user -> nothing read or written
  p.setCurrent('');
  const before = dr.fetches();
  deq(await p.D.syncNow(), [0, 0]); assert.strictEqual(dr.fetches(), before);
  p.setCurrent('u1');

  // ---- archiveMarks
  let r = await p.D.archiveMarks('u1', [E('m1', 100), E('m2', 200)]);
  deq(r, {ok: true, count: 2});
  r = await p.D.archiveMarks('u1', [E('m1', 300, {label: 'again'}), E('m3', 50), {bad: 1}]);
  deq(r, {ok: true, count: 2});
  let ch2 = dr.read('A', 'BN Stream/Sync/u1/continue-history.json');
  deq(ch2.entries.map((e) => e.key + ':' + e.last), ['m1:300', 'm2:200', 'm3:50']);
  await p.D.archiveMarks('u1', [E('m2', 10, {label: 'stale'})]);
  assert.strictEqual(dr.read('A', 'BN Stream/Sync/u1/continue-history.json').entries.filter((e) => e.key === 'm2')[0].last, 200, 'newest wins');
  deq(await p.D.archiveMarks('u1', []), {ok: true, count: 0});
  // two copies of the file (two devices created it at once): both are read, nothing is lost
  dr.put('A', 'BN Stream/Sync/u1', 'continue-history.json', {v: 1, entries: [E('other', 5)]});
  await p.D.archiveMarks('u1', [E('m4', 1)]);
  const keysNow = dr.read('A', 'BN Stream/Sync/u1/continue-history.json').entries.map((e) => e.key).sort();
  deq(keysNow, ['m1', 'm2', 'm3', 'm4', 'other']);
  // parallel calls are lined up: no lost update
  await Promise.all([p.D.archiveMarks('u1', [E('p1', 1)]), p.D.archiveMarks('u1', [E('p2', 1)]), p.D.syncNow()]);
  assert.ok(['p1', 'p2'].every((k) => dr.read('A', 'BN Stream/Sync/u1/continue-history.json').entries.some((e) => e.key === k)));
  // offline / error / a damaged file is never replaced
  p.nav.onLine = false;
  deq(await p.D.archiveMarks('u1', [E('x', 1)]), {ok: false, why: 'offline'});
  p.nav.onLine = true;
  dr.setFailRead('continue-history.json');
  deq(await p.D.archiveMarks('u1', [E('x', 1)]), {ok: false, why: 'error'});
  dr.setFailRead('');
  dr.put('A', 'BN Stream/Sync/u1', 'continue-history.json', 'not json');
  dr.find('A', 'BN Stream/Sync/u1/continue-history.json').content = '{broken';
  deq(await p.D.archiveMarks('u1', [E('x', 1)]), {ok: false, why: 'error'});
  assert.strictEqual(dr.find('A', 'BN Stream/Sync/u1/continue-history.json').content, '{broken', 'a file that cannot be read is not overwritten');
  // userFolder: the user's subfolder id
  const uf = await p.D.userFolder('u1');
  assert.strictEqual(uf, dr.find('A', 'BN Stream/Sync/u1').id);
  await assert.rejects(p.D.userFolder('../x'));

  // ---- a failed read during a sync is an error, not an empty file (the Drive copy is not overwritten)
  const favBefore = dr.find('A', 'BN Stream/Sync/u1/favourites.json').content;
  p.data.u1.favourites = [];
  dr.setFailRead('favourites.json');
  await assert.rejects(p.D.syncNow());
  dr.setFailRead('');
  assert.strictEqual(dr.find('A', 'BN Stream/Sync/u1/favourites.json').content, favBefore);

  // ---- two callers at once: one folder
  { const d2 = fakeDrive(), q = page(d2, {token: TOK_A});
    await Promise.all([q.D.userFolder('u1'), q.D.userFolder('u1'), q.D.syncNow()]);
    assert.strictEqual(d2.count('A', 'BN Stream'), 1, 'one BN Stream');
    assert.strictEqual(d2.count('A', 'BN Stream/Sync'), 1, 'one Sync');
    assert.strictEqual(d2.count('A', 'BN Stream/Sync/u1'), 1, 'one user folder');
    // no flat files at all: marked, nothing moved
    deq(d2.read('A', 'BN Stream/Sync/users_index.json').migrated.flat.to, ''); }

  // 11.9.0: the page's folder('') and the weekly backup's folder('Backups') (and a sync's 'Sync') at once on a new
  // Drive: one "BN Stream" (each level used to walk the path by itself and create it again)
  { const d4 = fakeDrive(), q = page(d4, {token: TOK_A});
    await Promise.all([q.D.folder(''), q.D.folder('Backups'), q.D.folder('Sync'), q.D.folder('Sync/u1')]);
    assert.strictEqual(d4.count('A', 'BN Stream'), 1, 'one BN Stream for callers at once');
    assert.strictEqual(d4.count('A', 'BN Stream/Sync'), 1, 'one Sync for callers at once');
    assert.strictEqual(await q.D.folder('Sync/u1'), d4.find('A', 'BN Stream/Sync/u1').id); }

  // ---- a new sign-in (another Google account, the app's sign-in sheet answering after a reload) forgets the first
  // account's folder ids and fires the event
  { const d3 = fakeDrive(), q = page(d3, {token: TOK_A, life: 30600});
    await q.D.syncNow();
    await new Promise((ok) => setTimeout(ok, 700));                 // the first token is no longer "ready"
    q.loc.tn_gd_pend = JSON.stringify({state: 'st1', at: Date.now()});
    const before3 = q.emitted.length;
    q.listeners.message[0]({origin: 'https://x.test', data: {type: 'tn_gdrive', state: 'st1', token: TOK_B, expires: 3599}});
    deq(q.emitted.slice(before3), [['gdrive', 'signin']], 'the event after the late sign-in');
    deq(await q.D.archiveMarks('u1', [E('b1', 1)]), {ok: true, count: 1});
    assert.ok(d3.read('B', 'BN Stream/Sync/u1/continue-history.json'), 'the second account gets its own folders');
    assert.ok(!d3.read('A', 'BN Stream/Sync/u1/continue-history.json'), 'nothing went to the first account'); }

  // ES2019 in the file
  const src = fs.readFileSync(path.join(WEB, 'gdrive.js'), 'utf8').replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
  assert.ok(!/\?\?|\?\.[A-Za-z_(\[]/.test(src) && !/\|\|=|&&=/.test(src), 'ES2019');
  console.log('t_drive_layout: OK');
})().catch((e) => { console.log('FAIL t_drive_layout: ' + (e && e.stack || e)); process.exit(1); });
