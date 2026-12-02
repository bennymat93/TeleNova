'use strict';
// V7.0 (design700 D2-A, D1 "Cache"): the per-title cue cache of the AI subtitle engine, on this device.
// IndexedDB "tn_ai" (stores: titles, blobs, stats); a plain in-memory map where IndexedDB is missing (node tests,
// blocked storage). The key is content + language (titleId + target language); PROMPT_VER is NOT in the key any more:
// every cue carries its quality level q (0 free, 1 draft, 2 quality, 3 polish) and a better level replaces a worse one.
// The legacy entries localStorage "tn_aisubs:<lang>:<key>" (aisubs.js) are read ONCE into the new store at q 1 (then
// upgraded by the engine). "tn_subsai:*" (subs.js S.live, keyed by cue index of one subtitle file) stays where it is:
// it is not keyed by title, so it cannot be merged here. No keys are ever stored here.
//
// PUBLIC API (self.TNAiCache; require()-able in node):
//   getTitle(titleId, lang) -> Promise<{cues: [{id, s, e, src, t, q, tags}], ranges: [[a, b]], level}>
//   putCues(titleId, lang, cues[])  merge by id (or by s within 0.3 s and same src); better / equal q wins
//   addRange(titleId, lang, a, b)   seconds whose audio was fully heard
//   covered(entry, a, b) -> 0..1    share of [a, b] inside entry.ranges
//   getBlob(key) / putBlob(key, lines)   whole-file results (subs.js S.translate, replaces the PC sharedCache)
//   getStats() -> Promise<{model: {n, fail, lat: [ms...]}}> / putStats(obj)   the guardian's learned priors (W, C4)
//   clear()                          tests
(function (G) {
  if (G.TNAiCache) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNAiCache; return; }
  const DB = 'tn_ai', VER = 1, STORES = ['titles', 'blobs', 'stats'];
  const mem = {titles: new Map(), blobs: new Map(), stats: new Map()};
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    const idb = G.indexedDB;
    if (!idb || G.__tnNoIdb) { dbp = Promise.resolve(null); return dbp; }
    dbp = new Promise((ok) => {
      try {
        const r = idb.open(DB, VER);
        r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ok(null);
        r.onblocked = () => ok(null);
      } catch (e) { ok(null); }
    });
    return dbp;
  }
  async function get(store, key) {
    const d = await db();
    if (!d) return mem[store].get(key);
    return new Promise((ok) => {
      try { const q = d.transaction(store).objectStore(store).get(key); q.onsuccess = () => ok(q.result); q.onerror = () => ok(mem[store].get(key)); }
      catch (e) { ok(mem[store].get(key)); }
    });
  }
  async function put(store, key, val) {
    mem[store].set(key, val);
    const d = await db();
    if (!d) return;
    await new Promise((ok) => {
      try { const tx = d.transaction(store, 'readwrite'); tx.objectStore(store).put(val, key); tx.oncomplete = ok; tx.onerror = ok; tx.onabort = ok; }
      catch (e) { ok(); }
    });
  }
  const tkey = (id, lang) => String(lang || 'he').toLowerCase().replace(/^iw$/, 'he') + '|' + String(id || '').slice(0, 300);
  const ls = () => { try { return G.localStorage || null; } catch (e) { return null; } };
  // the legacy per-device entries, once
  function legacy(id, lang) {
    const L = ls();
    if (!L) return null;
    const k = 'tn_aisubs:' + lang + ':' + String(id || '').slice(0, 300);
    try {
      const got = JSON.parse(L.getItem(k) || 'null');
      if (got && Array.isArray(got.cues)) {
        return {cues: got.cues.map((c, i) => ({id: 'l' + i, s: c[0], e: c[1], src: '', t: c[2], q: 1})), ranges: Array.isArray(got.ranges) ? got.ranges : [], migrated: k};
      }
    } catch (e) { /* broken entry */ }
    return null;
  }
  const C = {};
  // integration fix: putCues / addRange are read-modify-write on one record; several units finish at once (K = 4), so
  // the writes of one title run one after another (otherwise a range write drops cues written meanwhile, and back)
  const chains = new Map();
  const serial = (k, fn) => {
    const p = (chains.get(k) || Promise.resolve()).then(fn, fn);
    const q = p.catch(() => {});
    chains.set(k, q);
    q.then(() => { if (chains.get(k) === q) chains.delete(k); });
    return p;
  };
  C.getTitle = async function (id, lang) {
    const k = tkey(id, lang);
    let v = await get('titles', k);
    if (!v) {
      const old = legacy(id, String(lang || 'he'));
      if (old) { v = {cues: old.cues, ranges: old.ranges}; await put('titles', k, v); }
    }
    v = v || {cues: [], ranges: []};
    const level = v.cues.length ? Math.min.apply(null, v.cues.map((c) => Number(c.q) || 0)) : 0;
    return {cues: v.cues.slice(), ranges: v.ranges.slice(), level};
  };
  C.putCues = function (id, lang, cues) { const k = tkey(id, lang); return serial(k, () => putCues0(k, cues)); };
  async function putCues0(k, cues) {
    const v = (await get('titles', k)) || {cues: [], ranges: []};
    const list = v.cues.slice();
    for (const c of cues || []) {
      const i = list.findIndex((x) => (c.id && x.id === c.id) || (Math.abs(x.s - c.s) < 0.3 && x.src && x.src === c.src));
      const rec = {id: c.id, s: c.s, e: c.e, src: c.src || '', t: c.t, q: Number(c.q) || 0, tags: c.tags || ''};
      if (i < 0) list.push(rec);
      else if (rec.q >= (Number(list[i].q) || 0)) list[i] = rec;
    }
    list.sort((a, b) => a.s - b.s);
    await put('titles', k, {cues: list.slice(-20000), ranges: v.ranges});
  }
  C.addRange = function (id, lang, a, b) { const k = tkey(id, lang); return serial(k, () => addRange0(k, a, b)); };
  async function addRange0(k, a, b) {
    const v = (await get('titles', k)) || {cues: [], ranges: []};
    const r = v.ranges.concat([[a, b]]).sort((x, y) => x[0] - y[0]);
    const out = [];
    for (const x of r) { const l = out[out.length - 1]; if (l && x[0] <= l[1] + 0.5) l[1] = Math.max(l[1], x[1]); else out.push([x[0], x[1]]); }
    await put('titles', k, {cues: v.cues, ranges: out});
  }
  C.covered = function (entry, a, b) {
    if (!(b > a)) return 1;
    let n = 0;
    for (const [x, y] of (entry && entry.ranges) || []) n += Math.max(0, Math.min(b, y) - Math.max(a, x));
    return Math.min(1, n / (b - a));
  };
  C.getBlob = async (key) => (key ? (await get('blobs', String(key))) || null : null);
  C.putBlob = async (key, lines) => { if (key && Array.isArray(lines)) await put('blobs', String(key), lines); };
  C.getStats = async () => (await get('stats', 'models')) || {};
  C.putStats = async (o) => { await put('stats', 'models', o || {}); };
  C.clear = () => { for (const s of STORES) mem[s].clear(); };
  C._key = tkey;
  G.TNAiCache = C;
  if (typeof module !== 'undefined' && module.exports) module.exports = C;
})(typeof self !== 'undefined' ? self : globalThis);
