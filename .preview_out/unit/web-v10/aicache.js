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
//   11.6.0: setMeta(id, lang, {fp, dur}) / rewrite(id, lang, fn) / fp(src) / durOk(a, b) / match(cached, heard) / sim(a, b):
//   an entry is keyed by the TITLE (the player's titleId: tv:<id>:S:E / movie:<id>), so another link of the same episode
//   finds it; meta says which link and length it was made from, and match() checks it against this video before use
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
  // 11.8.0: with IndexedDB the memory map holds only what IndexedDB would not take (a failed write). It mirrored every
  // write before: every title's whole line list (up to 20 000 lines) and every subtitle blob stayed in memory for the
  // life of the page - on a TV that is left open for days it grew with each film watched.
  async function get(store, key) {
    const d = await db();
    if (!d) return mem[store].get(key);
    return new Promise((ok) => {
      try { const q = d.transaction(store).objectStore(store).get(key); q.onsuccess = () => ok(mem[store].has(key) ? mem[store].get(key) : q.result); q.onerror = () => ok(mem[store].get(key)); }
      catch (e) { ok(mem[store].get(key)); }
    });
  }
  async function put(store, key, val) {
    const d = await db();
    if (!d) { mem[store].set(key, val); return; }
    await new Promise((ok) => {
      const fail = () => { mem[store].set(key, val); ok(); };
      try { const tx = d.transaction(store, 'readwrite'); tx.objectStore(store).put(val, key); tx.oncomplete = () => { mem[store].delete(key); ok(); }; tx.onerror = fail; tx.onabort = fail; }
      catch (e) { fail(); }
    });
  }
  async function del(store, key) {
    mem[store].delete(key);
    const d = await db();
    if (!d) return;
    await new Promise((ok) => {
      try { const tx = d.transaction(store, 'readwrite'); tx.objectStore(store).delete(key); tx.oncomplete = ok; tx.onerror = ok; tx.onabort = ok; }
      catch (e) { ok(); }
    });
  }
  // every key of a store (null: cannot be listed cheaply - an engine without getAllKeys; no trim then)
  async function keysOf(store) {
    const d = await db();
    if (!d) return Array.from(mem[store].keys());
    return new Promise((ok) => {
      try {
        const os = d.transaction(store).objectStore(store);
        if (typeof os.getAllKeys !== 'function') { ok(null); return; }
        const q = os.getAllKeys(); q.onsuccess = () => ok(Array.from(q.result || []).map(String)); q.onerror = () => ok(null);
      } catch (e) { ok(null); }
    });
  }
  // 11.8.0: the titles store had no limit: each film or episode translated added an entry (up to 20 000 lines) for ever,
  // until the device's storage quota stopped every write (new translations, the translation memory). Each title used
  // in this session is stamped (stats 'titles_at', once per title, written 20 s later); past C.maxTitles entries the
  // ones used longest ago go (an entry from before 11.8.0 has no stamp: it counts as the oldest). A title of this
  // session is never dropped.
  // 11.8.0: the blobs store (whole-file translations of subs.js, AI search answers of aisearch.js - their TTL is checked
  // on read only, nothing was ever deleted) grew the same way: it is stamped ('blobs_at') and cut at C.maxBlobs alike
  const touched = {titles: new Set(), blobs: new Set()};
  let stampT = 0;
  function touch(k, store) {
    const set = touched[store || 'titles'];
    if (set.has(k)) return;
    set.add(k);
    clearTimeout(stampT);
    stampT = setTimeout(() => { trim().catch(() => {}); }, 20000);
    if (stampT && typeof stampT.unref === 'function') stampT.unref();   // node tests: no wait at the end
  }
  async function trimStore(store, maxN, def) {
    const now = Date.now(), at = Object.assign({}, (await get('stats', store + '_at')) || {}), mine = touched[store];
    mine.forEach((k) => { at[k] = now; });
    const all = await keysOf(store);
    if (all) {
      const max = Math.max(1, Number(maxN) || def);
      if (all.length > max) {
        const old = all.filter((k) => !mine.has(k)).sort((a, b) => (at[a] || 0) - (at[b] || 0)).slice(0, all.length - max);
        for (const k of old) { await del(store, k); delete at[k]; }
      }
      const live = new Set(all);
      Object.keys(at).forEach((k) => { if (!live.has(k) && !mine.has(k)) delete at[k]; });
    }
    await put('stats', store + '_at', at);
  }
  async function trim() {
    await trimStore('titles', C.maxTitles, 300);
    await trimStore('blobs', C.maxBlobs, 200);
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
    if (v) touch(k);                                  // 11.8.0
    v = v || {cues: [], ranges: []};
    const level = v.cues.length ? Math.min.apply(null, v.cues.map((c) => Number(c.q) || 0)) : 0;
    // 11.6.0: meta = {fp (the link the lines were made from), dur (its length)}; null for an entry made before 11.6.0
    return {cues: v.cues.slice(), ranges: v.ranges.slice(), level, meta: v.meta ? Object.assign({}, v.meta) : null};
  };
  C.putCues = function (id, lang, cues) { const k = tkey(id, lang); touch(k); return serial(k, () => putCues0(k, cues)); };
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
    await put('titles', k, keep(v, {cues: list.slice(-20000), ranges: v.ranges}));   // 11.6.0: the meta stays
  }
  // 11.6.0: a write of cues / ranges keeps the entry's meta (fp, dur)
  const keep = (v, o) => (v && v.meta ? Object.assign(o, {meta: v.meta}) : o);
  C.addRange = function (id, lang, a, b) { const k = tkey(id, lang); touch(k); return serial(k, () => addRange0(k, a, b)); };
  async function addRange0(k, a, b) {
    const v = (await get('titles', k)) || {cues: [], ranges: []};
    const r = v.ranges.concat([[a, b]]).sort((x, y) => x[0] - y[0]);
    const out = [];
    for (const x of r) { const l = out[out.length - 1]; if (l && x[0] <= l[1] + 0.5) l[1] = Math.max(l[1], x[1]); else out.push([x[0], x[1]]); }
    await put('titles', k, keep(v, {cues: v.cues, ranges: out}));
  }
  // 11.6.0: what the entry was made from (merged into its meta): {fp, dur}
  C.setMeta = function (id, lang, meta) {
    const k = tkey(id, lang);
    touch(k);
    return serial(k, async () => {
      const v = (await get('titles', k)) || {cues: [], ranges: []};
      await put('titles', k, {cues: v.cues, ranges: v.ranges, meta: Object.assign({}, v.meta || {}, meta || {})});
    });
  };
  // 11.6.0: one read-modify-write of the whole entry, in the title's write order: fn({cues, ranges, meta}) -> the new entry
  C.rewrite = function (id, lang, fn) {
    const k = tkey(id, lang);
    touch(k);
    return serial(k, async () => {
      const v = (await get('titles', k)) || {cues: [], ranges: []};
      const nv = fn({cues: v.cues.slice(), ranges: v.ranges.slice(), meta: v.meta ? Object.assign({}, v.meta) : null});
      if (nv) await put('titles', k, {cues: (nv.cues || []).slice().sort((a, b) => a.s - b.s).slice(-20000), ranges: nv.ranges || [], meta: nv.meta || v.meta || undefined});
    });
  };
  // 11.6.0: the fingerprint of a link: origin + path (never the query: signed links carry tokens that change each time)
  C.fp = function (src) {
    let k = String(src || '').split('#')[0];
    const m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)([^?#]*)/i.exec(k);
    if (m) k = m[1].toLowerCase() + m[2]; else k = k.split('?')[0];
    if (!k) return '';
    let h = 2166136261;
    for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(36) + '.' + k.length.toString(36);
  };
  // 11.6.0: two lengths of the same video: within 2% or 30 s
  C.durOk = (a, b) => !(a > 0 && b > 0) || Math.abs(a - b) <= Math.max(30, 0.02 * Math.max(a, b));
  // 11.6.0: do the cached lines belong to this video? cached = [{s, e, src}] (the source text stored with each line),
  // heard = [{s, e, text}] what this video says in the same stretch (heard now, or its own text subtitle).
  // -> {verdict: 'ok' | 'no' | 'unknown', off (s to add to the cached times), hits, n, how: 'text' | 'time'}
  // By text when the cache holds the source text: each heard line that reads like a cached line (word overlap >= 0.5)
  // votes for the shift between them; the shift most votes agree on (within 1 s) wins. With no source text (an entry
  // before the text was stored) the start times alone: the shift that puts most heard starts on a cached start.
  const words = (x) => String(x || '').toLowerCase().replace(/<[^>]*>/g, ' ').match(/[\p{L}\p{N}']+/gu) || [];
  function sim(a, b) {
    const A = words(a), B = words(b);
    if (!A.length || !B.length) return 0;
    const bag = new Map();
    for (const w of B) bag.set(w, (bag.get(w) || 0) + 1);
    let hit = 0;
    for (const w of A) { const n = bag.get(w); if (n) { hit++; bag.set(w, n - 1); } }
    return (2 * hit) / (A.length + B.length);
  }
  C.sim = sim;
  C.match = function (cached, heard, o) {
    o = o || {};
    const max = o.max != null ? o.max : 60;
    const hs = (heard || []).filter((h) => h && isFinite(h.s) && String(h.text || '').trim());
    const cs = (cached || []).filter((c) => c && isFinite(c.s));
    if (hs.length < 3 || cs.length < 3) return {verdict: 'unknown', off: 0, hits: 0, n: hs.length, how: ''};
    const withText = cs.filter((c) => words(c.src).length).length >= cs.length * 0.5;
    if (withText) {
      const votes = [];
      let n = 0;
      for (const h of hs) {
        if (words(h.text).length < 2) continue;
        let best = null;
        const all = [];
        for (const c of cs) {
          const d = h.s - c.s;
          if (Math.abs(d) > max) continue;
          const x = sim(h.text, c.src);
          if (x < 0.5) continue;
          all.push({x, d});
          if (!best || x > best.x + 0.05 || (Math.abs(x - best.x) <= 0.05 && Math.abs(d) < Math.abs(best.d))) best = {x, d};
        }
        // 11.6.0: a line that fits another shift about as well (a repeated phrase, a chorus) tells nothing: no vote, not counted
        if (best && all.some((o) => Math.abs(o.d - best.d) > 1 && o.x > best.x - 0.1)) continue;
        n++;
        if (best) votes.push(best.d);
      }
      if (n < 3) return {verdict: 'unknown', off: 0, hits: 0, n, how: 'text'};
      let top = null;
      for (const d of votes) {
        const agree = votes.filter((x) => Math.abs(x - d) <= 1);
        if (!top || agree.length > top.length) top = agree;
      }
      const hits = top ? top.length : 0;
      if (hits >= 2 && hits >= n * 0.3) {
        const s2 = top.slice().sort((a, b) => a - b), off = s2[Math.floor(s2.length / 2)];
        return {verdict: 'ok', off: Math.round(off * 10) / 10, hits, n, how: 'text'};
      }
      return {verdict: hits || n < 4 ? 'unknown' : 'no', off: 0, hits, n, how: 'text'};
    }
    // the start times alone (0.1 s steps, a heard start within 0.6 s of a cached one is a hit)
    const st = cs.map((c) => c.s).sort((a, b) => a - b);
    const near = (x) => { let lo = 0, hi = st.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (st[m] < x) lo = m + 1; else hi = m; }
      let d = Math.abs(st[lo] - x); if (lo > 0) d = Math.min(d, Math.abs(st[lo - 1] - x)); return d; };
    let best = null;
    for (let k = -Math.round(max * 10); k <= Math.round(max * 10); k++) {
      const off = k / 10;
      let hits = 0, err = 0;
      for (const h of hs) { const d = near(h.s - off); if (d <= 0.6) { hits++; err += d; } }
      // 11.6.0: equal hits -> the smaller summed distance (the middle of the plateau, not its edge nearest 0)
      if (!best || hits > best.hits || (hits === best.hits && (err < best.err - 1e-6 || (Math.abs(err - best.err) <= 1e-6 && Math.abs(off) < Math.abs(best.off))))) best = {off, hits, err};
    }
    const n = hs.length;
    if (best.hits >= 3 && best.hits >= n * 0.5) return {verdict: 'ok', off: Math.round(best.off * 10) / 10, hits: best.hits, n, how: 'time'};
    return {verdict: n >= 6 && best.hits < n * 0.25 ? 'no' : 'unknown', off: 0, hits: best.hits, n, how: 'time'};
  };
  C.covered = function (entry, a, b) {
    if (!(b > a)) return 1;
    let n = 0;
    for (const [x, y] of (entry && entry.ranges) || []) n += Math.max(0, Math.min(b, y) - Math.max(a, x));
    return Math.min(1, n / (b - a));
  };
  C.getBlob = async (key) => {
    if (!key) return null;
    const v = (await get('blobs', String(key))) || null;
    if (v) touch(String(key), 'blobs');               // 11.8.0
    return v;
  };
  C.putBlob = async (key, lines) => { if (key && Array.isArray(lines)) { touch(String(key), 'blobs'); await put('blobs', String(key), lines); } };
  C.getStats = async () => (await get('stats', 'models')) || {};
  C.putStats = async (o) => { await put('stats', 'models', o || {}); };
  C.clear = () => { for (const s of STORES) mem[s].clear(); touched.titles.clear(); touched.blobs.clear(); };
  C.maxTitles = 300;                                  // 11.8.0
  C.maxBlobs = 200;                                   // 11.8.0
  C._trim = trim; C._mem = () => mem;               // tests
  C._key = tkey;
  G.TNAiCache = C;
  if (typeof module !== 'undefined' && module.exports) module.exports = C;
})(typeof self !== 'undefined' ? self : globalThis);
