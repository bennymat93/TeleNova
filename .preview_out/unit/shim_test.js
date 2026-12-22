
const fs = require('fs'), vm = require('vm');
const code = fs.readFileSync(process.argv[2], 'utf-8');
function Storage() {}
Storage.prototype = {};
function mkStore(init) {
  const m = new Map(Object.entries(init || {}));
  const s = Object.create(Storage.prototype);
  Object.assign(s, {getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => m.set(String(k), String(v)),
    removeItem: (k) => m.delete(String(k)), key: (i) => [...m.keys()][i] ?? null, clear: () => m.clear()});
  Object.defineProperty(s, 'length', {get: () => m.size});
  return {s, m};
}
const LS = mkStore({bn_tg_session: 'LIVE', bn_cfg: 'live'}), SS = mkStore({bn_setup: 'live'});
const opened = [], deleted = [], cacheOps = [], chans = [], locks = [];
function IDBFactory() {} IDBFactory.prototype.open = function (n, v) { opened.push([n, arguments.length]); return {}; };
IDBFactory.prototype.deleteDatabase = function (n) { deleted.push(n); return {}; };
IDBFactory.prototype.databases = function () { return Promise.resolve([{name: 'tn_mysrc', version: 1}, {name: 'pv:web-v10:tn_mysrc', version: 1}]); };
function IDBDatabase() {} Object.defineProperty(IDBDatabase.prototype, 'name', {configurable: true, get() { return this._n; }});
function CacheStorage() {}
const cachesHeld = {'bn-web-9.4.9': {'u': 'live'}, 'pv:web-v10:bn-web-9.4.9': {'u': 'pv'}};
CacheStorage.prototype.open = function (n) { cacheOps.push(['open', n]); cachesHeld[n] = cachesHeld[n] || {}; return Promise.resolve({match: (r) => Promise.resolve(cachesHeld[n][r])}); };
CacheStorage.prototype.has = function (n) { return Promise.resolve(n in cachesHeld); };
CacheStorage.prototype.delete = function (n) { cacheOps.push(['delete', n]); return Promise.resolve(delete cachesHeld[n]); };
CacheStorage.prototype.keys = function () { return Promise.resolve(Object.keys(cachesHeld)); };
CacheStorage.prototype.match = function () { throw new Error('raw match must not be called'); };
class BroadcastChannel { constructor(n) { this._n = n; chans.push(n); } get name() { return this._n; } }
function LockManager() {} LockManager.prototype.request = function (n) { locks.push(n); return Promise.resolve(); };
LockManager.prototype.query = function () { return Promise.resolve({held: [{name: 'bn-tg', mode: 'x'}, {name: 'pv:web-v10:bn-tg', mode: 'x'}], pending: []}); };
const win = {Storage, IDBFactory, IDBDatabase, CacheStorage, BroadcastChannel, LockManager, URL,
  location: {href: 'https://h/TeleNova/web-v10/', pathname: '/TeleNova/web-v10/'},
  document: {currentScript: {src: 'https://h/TeleNova/web-v10/preview_ns.js'}}};
Object.defineProperty(win, 'localStorage', {configurable: true, enumerable: true, get: () => LS.s});
Object.defineProperty(win, 'sessionStorage', {configurable: true, enumerable: true, get: () => SS.s});
win.self = win;
vm.runInNewContext(code, win);
vm.runInNewContext(code, win);   // idempotent
(async () => {
  const ls = win.localStorage, ss = win.sessionStorage, r = {};
  r.ns = win.__TN_NS__;
  r.tg = ls.getItem('bn_tg_session'); r.propUndef = ls.bn_tg_session === undefined; r.inop = 'bn_tg_session' in ls;
  ls.setItem('bn_cfg', 'pv'); ls.bn_x = 'y'; ss.setItem('bn_setup', 'pv');
  r.len = ls.length; r.keys = Object.keys(ls).sort(); r.key0 = ls.key(0); r.key9 = ls.key(9);
  r.str = Object.prototype.toString.call(ls) !== undefined; r.inst = ls instanceof Storage;
  delete ls.bn_x; ls.clear(); r.afterClear = ls.length;
  ls.setItem('bn_keep', '1');
  r.raw = Object.fromEntries(LS.m); r.rawS = Object.fromEntries(SS.m);
  const f = new IDBFactory(); f.open('tn_mysrc', 1); f.open('tn_tmlib'); f.deleteDatabase('tn_xfer_undo');
  r.opened = opened; r.deleted = deleted; r.dbs = await f.databases();
  const db = Object.create(IDBDatabase.prototype); db._n = 'pv:web-v10:tn_mysrc'; r.dbName = db.name;
  const cs = new CacheStorage(); await cs.open('bn-web-9.4.9'); r.ckeys = await cs.keys(); r.hit = await cs.match('u');
  r.hitNamed = await cs.match('u', {cacheName: 'bn-web-9.4.9'}); r.miss = await cs.match('u', {cacheName: 'nope'});
  await cs.delete('bn-web-9.4.9'); r.cacheOps = cacheOps; r.liveCacheKept = 'bn-web-9.4.9' in cachesHeld;
  const ch = new win.BroadcastChannel('bn-tg'); r.chans = chans; r.chName = ch.name; r.chInst = ch instanceof win.BroadcastChannel;
  const lm = new LockManager(); await lm.request('bn-tg', {ifAvailable: true}, () => 1); r.locks = locks; r.lq = (await lm.query()).held.map((h) => h.name);
  process.stdout.write(JSON.stringify(r));
})().catch((e) => { process.stdout.write(JSON.stringify({error: String(e.stack || e)})); });
