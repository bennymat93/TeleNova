'use strict';
// node src/qa/web/t_perf118.js - 11.8.0 performance / memory: caches with a limit.
//   1. aicache.js with IndexedDB (a small stand-in): the memory map no longer mirrors every write (it kept every
//      title's lines and every blob for the life of the page); a failed write is still kept in memory and read back
//   2. aicache.js: the titles store keeps at most maxTitles entries, the ones used longest ago go, a title of this
//      session never; the stamps live in stats 'titles_at'
//   2b. aicache.js: the blobs store has a limit too (maxBlobs, stamps in stats 'blobs_at')
//   3. freetr.js: the in-memory cache and the "ft_*" localStorage keys have a limit (they filled localStorage); the
//      back-off sleep lets go of its abort listener
//   4. subs.js: the panel toggled off by its own button takes its document key listener with it
//   5. app.js: the "picture loads" set starts over past 2000 addresses
// No network, no browser. Ends with "t_perf118 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m); n++; };

// a minimal IndexedDB: one database, object stores of key -> structured copy, callbacks on the next tick
function fakeIdb(o) {
  o = o || {};
  const stores = {};
  const later = (f) => setTimeout(f, 0);
  const db = {
    objectStoreNames: {contains: (s) => s in stores},
    createObjectStore: (s) => { stores[s] = new Map(); },
    transaction(names, mode) {
      const tx = {oncomplete: null, onerror: null, onabort: null};
      const fail = o.failWrites && mode === 'readwrite';
      tx.objectStore = (s) => {
        const m = stores[s];
        const req = (fn) => { const r = {onsuccess: null, onerror: null}; later(() => { r.result = fn(); if (r.onsuccess) r.onsuccess(); }); return r; };
        const os = {
          get: (k) => req(() => (m.has(k) ? JSON.parse(m.get(k)) : undefined)),
          put: (v, k) => { if (!fail) m.set(k, JSON.stringify(v)); later(() => { if (fail) { if (tx.onerror) tx.onerror(); } else if (tx.oncomplete) tx.oncomplete(); }); },
          delete: (k) => { m.delete(k); later(() => { if (tx.oncomplete) tx.oncomplete(); }); },
        };
        if (!o.noGetAllKeys) os.getAllKeys = () => req(() => Array.from(m.keys()));
        return os;
      };
      return tx;
    },
  };
  return {
    stores,
    open() { const r = {result: db}; later(() => { if (r.onupgradeneeded) r.onupgradeneeded(); if (r.onsuccess) r.onsuccess(); }); return r; },
  };
}
const loadCache = (idb) => {
  const g = {indexedDB: idb, setTimeout, clearTimeout, Promise, Map, Set, Math, Date, JSON, Object, Array, String, Number, isFinite};
  g.self = g;
  vm.runInNewContext(src('aicache.js'), g, {filename: 'aicache.js'});
  return g.TNAiCache;
};
const cue = (i) => ({id: 'c' + i, s: i * 3, e: i * 3 + 2, src: 'line ' + i, t: 'שורה ' + i, q: 2});

(async () => {
  // ---- 1. the memory map holds only what IndexedDB did not take
  {
    const idb = fakeIdb();
    const C = loadCache(idb);
    await C.putCues('movie:1', 'he', [cue(1), cue(2)]);
    await C.putBlob('file-a', ['a', 'b']);
    eq(C._mem().titles.size + C._mem().blobs.size, 0, 'with IndexedDB nothing is mirrored in memory');
    const got = await C.getTitle('movie:1', 'he');
    eq(got.cues.map((c) => c.id), ['c1', 'c2'], 'the lines are read back from IndexedDB');
    eq(await C.getBlob('file-a'), ['a', 'b'], 'and the blob');
    ok(/mem\[store\]\.set\(key, val\); return; \}/.test(src('aicache.js')) && !/async function put\(store, key, val\) \{\s*mem\[store\]\.set/.test(src('aicache.js')), 'put() no longer writes memory first');
  }
  {
    const C = loadCache(fakeIdb({failWrites: true}));
    await C.putCues('movie:2', 'he', [cue(5)]);
    eq((await C.getTitle('movie:2', 'he')).cues.map((c) => c.id), ['c5'], 'a write IndexedDB refused stays in memory and is read back');
    eq(C._mem().titles.size, 1, '(that one entry only)');
  }
  // ---- 2. the titles store has a limit; the oldest go, this session's never
  {
    const idb = fakeIdb();
    const C = loadCache(idb);
    C.maxTitles = 3;
    for (let i = 0; i < 5; i++) await C.putCues('tv:old' + i, 'he', [cue(i)]);
    // entries written "before 11.8.0" (no stamps) and a newer session: simulate by clearing the session's own set
    C.clear();                                  // forgets this session's titles (and the memory map)
    await C.putCues('tv:new', 'he', [cue(9)]);
    await C._trim();
    const keys = Array.from(idb.stores.titles.keys()).sort();
    eq(keys.length, 3, 'past maxTitles the store is cut to the limit');
    ok(keys.includes('he|tv:new'), 'the title of this session stays');
    const at = JSON.parse(idb.stores.stats.get('titles_at'));
    ok(at['he|tv:new'] > 0 && Object.keys(at).every((k) => keys.includes(k)), 'stamps: this session\'s title stamped, the dropped ones forgotten');
    // a stamped old title beats an unstamped one
    C.maxTitles = 2;
    await C._trim();
    eq(Array.from(idb.stores.titles.keys()).length, 2, 'a lower limit cuts again');
    ok(idb.stores.titles.has('he|tv:new'), 'and still keeps this session\'s title');
    // no getAllKeys (old engines): nothing is listed, nothing dropped, no error
    const idb2 = fakeIdb({noGetAllKeys: true});
    const C2 = loadCache(idb2);
    C2.maxTitles = 1;
    for (let i = 0; i < 3; i++) await C2.putCues('x' + i, 'he', [cue(i)]);
    await C2._trim();
    eq(idb2.stores.titles.size, 3, 'an engine without getAllKeys keeps everything (no heavy cursor walk)');
    // no IndexedDB at all: the memory map is the store, cut the same way
    const g = {setTimeout, clearTimeout, Promise, Map, Set, Math, Date, JSON, Object, Array, String, Number, isFinite, __tnNoIdb: true};
    g.self = g;
    vm.runInNewContext(src('aicache.js'), g, {filename: 'aicache.js'});
    const C3 = g.TNAiCache;
    C3.maxTitles = 2;
    for (let i = 0; i < 4; i++) await C3.putCues('m' + i, 'he', [cue(i)]);
    C3._mem().titles.set('he|stale', {cues: [], ranges: []});
    await C3._trim();
    ok(!C3._mem().titles.has('he|stale') && C3._mem().titles.size === 4, 'memory store: an unstamped entry of no session goes first (this session\'s are kept)');
    ok(/stampT\.unref/.test(src('aicache.js')), 'the stamp timer never keeps node (the tests) waiting');
    // the blobs store (whole-file translations, AI search answers) has a limit too
    const idb4 = fakeIdb();
    const C4 = loadCache(idb4);
    C4.maxBlobs = 3;
    for (let i = 0; i < 5; i++) await C4.putBlob('old' + i, ['x' + i]);
    C4.clear();
    await C4.putBlob('fresh', ['f']);
    await C4._trim();
    const bk = Array.from(idb4.stores.blobs.keys());
    eq(bk.length, 3, 'blobs: past maxBlobs the store is cut to the limit');
    ok(bk.includes('fresh'), 'blobs: the one of this session stays');
    ok(JSON.parse(idb4.stores.stats.get('blobs_at')).fresh > 0, 'blobs: stamped in stats blobs_at');
    eq(await C4.getBlob('fresh'), ['f'], 'blobs: still read back');
  }
  // ---- 3. freetr.js caches have a limit
  {
    const ls = new Map();
    const storage = {get length() { return ls.size; }, key: (i) => Array.from(ls.keys())[i], getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => { ls.set(k, String(v)); }, removeItem: (k) => { ls.delete(k); }};
    const g = {localStorage: storage, setTimeout, clearTimeout, Promise, Map, Set, Math, Date, JSON, Object, Array, String, Number, encodeURIComponent, URLSearchParams};
    g.self = g;
    vm.runInNewContext(src('freetr.js'), g, {filename: 'freetr.js'});
    const FT = g.TNFreeTr;
    FT._p.gtx = async (texts) => texts.map((x) => 'T:' + x);
    ls.set('bn_cfg', '{}'); ls.set('ft_unrelated_kept_if_room', '[]');
    for (let i = 0; i < FT._limits.LS_MAX + 6; i++) await FT.translateLines(['film ' + i + ' line a', 'line b'], 'he', {providers: ['gtx'], tm: false});
    const ft = Array.from(ls.keys()).filter((k) => k.indexOf('ft_') === 0);
    ok(ft.length <= FT._limits.LS_MAX, 'at most LS_MAX "ft_*" keys in localStorage (' + ft.length + ')');
    ok(ls.has('bn_cfg'), 'other keys are never touched');
    ok(ls.has(FT.cacheKey(['film ' + (FT._limits.LS_MAX + 5) + ' line a', 'line b'], 'he')), 'the newest translation is kept');
    ok(FT._limits.mem() <= FT._limits.MEM_MAX, 'the in-memory cache stays within MEM_MAX');
    const again = await FT.translateLines(['film ' + (FT._limits.LS_MAX + 5) + ' line a', 'line b'], 'he', {providers: ['gtx'], tm: false});
    eq(again.provider, 'cache', 'and is still served from the cache');
    // the back-off wait lets go of its abort listener, and ends at once on a signal already aborted
    let adds = 0, removes = 0;
    const sig = {aborted: false, addEventListener() { adds++; }, removeEventListener() { removes++; }};
    await FT._sleep(5, sig);
    ok(adds === 1 && removes === 1, 'the sleep removes its abort listener when it ends');
    let threw = false;
    const t0 = Date.now();
    try { await FT._sleep(5000, {aborted: true, addEventListener() {}, removeEventListener() {}}); } catch (e) { threw = true; }
    ok(threw && Date.now() - t0 < 1000, 'a signal already aborted ends the sleep at once');
  }
  // ---- 4. subs.js: the panel's own toggle closes through close()
  {
    const S = src('subs.js');
    ok(/if \(panel\) \{ if \(panel\._tnClose\) panel\._tnClose\(\); else panel\.remove\(\); return null; \}/.test(S), 'the toggle closes through close() (the key listener goes too)');
    ok(/panel\._tnClose = close;/.test(S), 'close() is kept on the panel');
    ok(/if \(!panel\.isConnected\) \{ document\.removeEventListener\('keydown', onKey, true\); return; \}/.test(S), 'a panel gone with its host lets go of the key listener without swallowing the key');
  }
  // ---- 5. app.js picture set
  {
    const A = src('app.js');
    ok(/const picSeen = \(u\) => \{ if \(picOk\.size >= 2000\) picOk\.clear\(\); picOk\.add\(u\); \};/.test(A), 'picSeen starts over past 2000');
    ok(!/picOk\.add\(/.test(A.replace('picOk.add(u); };', '')), 'every add goes through picSeen');
  }
  console.log('t_perf118 OK (' + n + ' checks)');
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
