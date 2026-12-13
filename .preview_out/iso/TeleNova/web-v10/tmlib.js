'use strict';
// 7.0 (addendum L): the translation library (translation memory). Every translated line / phrase is kept with its
// context; a known line is never sent to a model again, a similar one goes to the model as a hint.
//
// PUBLIC API  window.TNLib (Node: module.exports = core below, no IndexedDB / Drive)
//   ready()                       -> Promise<void>   the local index is loaded (IndexedDB; memory only when missing)
//   lookup(lines, ctxTags)        -> Promise<[{i, text, exact, level, score}]>  hits only, i = index into `lines`
//        lines   [string | {text}]  source lines
//        ctxTags {src, dst, sg, ag, reg, genre, title}  lang pair (required), speaker / addressee gender ('m'|'f'),
//                register ('formal'|'casual'|...), genre, title id. exact = identical normalised text + pair + the
//                same sg/ag/reg -> use directly. exact:false = a near match (n-gram similarity >= 0.72) or a neutral
//                entry: pass to the model as a "translation memory hint" only. A phrase whose gender/register differs
//                is never returned.
//   put(entries)                  -> Promise<number> stored/upgraded count. entry {s (source), t (translation), src,
//                                    dst, sg, ag, reg, genre, title, level}; also {source, text, lang:{src,dst}}.
//                                    The best level wins (tie: the newer one). level: 0 free MT placeholder,
//                                    1 fast model, 2 quality model, 3 polish/verified.
//   putTitle({titleId, src, dst, level, cues})  whole-title cues (TNAiCache delegates here); best level wins
//   getTitle(titleId, src, dst)   -> Promise<{titleId, src, dst, level, cues, ts} | null>
//   stats()                       -> {entries, titles, pairs, drive: 'off'|'ok'|'noscope'|'error', lastSync, dirty,
//                                    last: {lines, exact, near, share}}  (share = 0..1 of the last lookup: pre-roll panel)
//   sync()                        -> Promise<{ok, reason?, pulled, pushed}>  Google Drive appDataFolder, sharded
//                                    (tm_<src>-<dst>_<h>.json, h = first hex of the text hash; tt_<title>_<pair>.json);
//                                    remote shards merged first (best level wins), then only the dirty shards are
//                                    written. Without Drive (no client id / not signed in / no drive.appdata scope)
//                                    it stays local and returns {ok:false, reason}.
//   on(evt, fn)                   evt 'change' (after put / merge), 'sync' ({ok, pulled, pushed}); returns off()
// Never holds keys: only texts, languages and context tags.
(function (root) {
  const NEAR_MIN = 0.72, POST_CAP = 1000, RARE_TOKENS = 3, CAND_MAX = 24;
  const CTX = ['sg', 'ag', 'reg'];

  // ------------------------------------------------------------ pure helpers
  const TAG_RX = /<[^>]*>|\{[^}]*\}/g, NIQQUD_RX = /[\u0591-\u05C7]/g, ASCII_RX = /^[\x00-\x7f]*$/;
  let NONWORD_RX;
  try { NONWORD_RX = new RegExp('[^\\p{L}\\p{N}]+', 'gu'); } catch (e) { NONWORD_RX = /[\s!-/:-@[-`{-~\u2000-\u206F\u00A0-\u00BF]+/g; }
  function normalize(s) {
    let x = String(s == null ? '' : s);
    if (x.indexOf('<') >= 0 || x.indexOf('{') >= 0) x = x.replace(TAG_RX, ' ');
    // the fast path (plain ASCII, most English lines): no NFKC, no Unicode classes
    if (ASCII_RX.test(x)) return x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (x.normalize) x = x.normalize('NFKC');
    return x.replace(NIQQUD_RX, '').toLowerCase().replace(NONWORD_RX, ' ').trim().replace(/ +/g, ' ');
  }
  function hash(s) {                                // FNV-1a 32-bit -> 8 hex
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function grams(n) {                               // character trigrams of ' n ' (a Set)
    const s = ' ' + n + ' ', out = new Set();
    for (let i = 0; i + 3 <= s.length; i++) out.add(s.substr(i, 3));
    return out;
  }
  function dice(a, b) {
    if (!a.size || !b.size) return 0;
    let inter = 0;
    const [sm, lg] = a.size <= b.size ? [a, b] : [b, a];
    sm.forEach((g) => { if (lg.has(g)) inter++; });
    return (2 * inter) / (a.size + b.size);
  }
  const pairOf = (src, dst) => String(src || 'und').toLowerCase() + '-' + String(dst || 'he').toLowerCase();
  const ctxOf = (o) => CTX.map((k) => String((o && o[k]) || '')).join('|');
  const ctxFits = (e, q) => CTX.every((k) => !e[k] || !q[k] || e[k] === q[k]);   // never a different gender/register
  const ctxSame = (e, q) => CTX.every((k) => String(e[k] || '') === String(q[k] || ''));
  const shardOf = (pair, n) => 'tm_' + pair + '_' + hash(n).charAt(0) + '.json';
  const safeId = (s) => String(s || '').replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 80);
  const titleFile = (titleId, pair) => 'tt_' + safeId(titleId) + '_' + pair + '.json';
  // an input entry -> the stored shape, or null
  function clean(x, now) {
    if (!x || typeof x !== 'object') return null;
    const lang = x.lang || {};
    const s = String(x.s != null ? x.s : x.source != null ? x.source : '').trim();
    const t = String(x.t != null ? x.t : x.text != null ? x.text : '').trim();
    if (!s || !t || s.length > 2000 || t.length > 2000) return null;
    const e = {s, t, src: String(x.src || lang.src || 'und').toLowerCase().slice(0, 12), dst: String(x.dst || lang.dst || 'he').toLowerCase().slice(0, 12),
      lv: Math.max(0, Math.min(9, Number(x.level != null ? x.level : x.lv) || 0)), ts: Number(x.ts) || now};
    for (const k of CTX.concat(['genre'])) if (x[k]) e[k] = String(x[k]).slice(0, 24);
    if (x.title || x.titleId) e.ti = String(x.title || x.titleId).slice(0, 80);
    return e;
  }
  const keyOf = (e) => pairOf(e.src, e.dst) + '\u0001' + ctxOf(e) + '\u0001' + normalize(e.s);
  const better = (a, b) => (a.lv !== b.lv ? a.lv > b.lv : (a.ts || 0) > (b.ts || 0));   // a beats b?

  // ------------------------------------------------------------ the in-memory index
  function Index() {
    this.ents = [];                 // id -> entry (+ n, k, pair)
    this.byKey = new Map();         // pair|ctx|n -> id
    this.byPairN = new Map();       // pair|n -> [id]
    this.tok = new Map();           // pair -> Map(token -> [id])
  }
  Index.prototype.size = function () { return this.byKey.size; };
  // add or upgrade; returns 'new' | 'up' | '' (kept the old one)
  Index.prototype.add = function (e) {
    const n = e.n || normalize(e.s);
    if (!n) return '';
    const pair = pairOf(e.src, e.dst), k = pair + '\u0001' + ctxOf(e) + '\u0001' + n;
    const old = this.byKey.get(k);
    if (old !== undefined) {
      const o = this.ents[old];
      if (!better(e, o)) return '';
      this.ents[old] = Object.assign({}, e, {n, k, pair});
      return 'up';
    }
    const id = this.ents.length;
    this.ents.push(Object.assign({}, e, {n, k, pair}));
    this.byKey.set(k, id);
    const pn = pair + '\u0001' + n;
    const l = this.byPairN.get(pn);
    if (l) l.push(id); else this.byPairN.set(pn, [id]);
    let tm = this.tok.get(pair);
    if (!tm) this.tok.set(pair, (tm = new Map()));
    for (const w of new Set(n.split(' '))) {
      const p = tm.get(w);
      if (p) p.push(id); else tm.set(w, [id]);
    }
    return 'new';
  };
  Index.prototype.get = function (k) { const id = this.byKey.get(k); return id === undefined ? null : this.ents[id]; };
  // one line -> {e, exact, score} | null
  Index.prototype.find = function (line, q) {
    const n = normalize(line);
    if (!n) return null;
    const pair = pairOf(q.src, q.dst);
    const ex = this.get(pair + '\u0001' + ctxOf(q) + '\u0001' + n);
    if (ex) return {e: ex, exact: true, score: 1};
    // the same text under another context: only a fitting one (neutral or the same where both are set), as a hint
    const same = this.byPairN.get(pair + '\u0001' + n);
    if (same) {
      let best = null;
      for (const id of same) { const e = this.ents[id]; if (ctxFits(e, q) && (!best || better(e, best))) best = e; }
      if (best) return {e: best, exact: false, score: 1};
    }
    const tm = this.tok.get(pair);
    if (!tm) return null;
    const words = Array.from(new Set(n.split(' ')));
    const posts = [];
    for (const w of words) { const p = tm.get(w); if (p && p.length <= POST_CAP) posts.push(p); }
    if (!posts.length) return null;
    posts.sort((a, b) => a.length - b.length);
    // count shared rare tokens per entry in a reused typed array (no Map), then take the best buckets (count <= 3)
    if (!this.cnt || this.cnt.length < this.ents.length) this.cnt = new Uint8Array(Math.max(1024, this.ents.length * 2));
    const cnt = this.cnt, touched = [], use = posts.slice(0, RARE_TOKENS);
    for (const p of use) for (let j = 0; j < p.length; j++) { const id = p[j]; if (!cnt[id]) touched.push(id); cnt[id]++; }
    const buckets = [[], [], [], [], []];
    for (const id of touched) { const c = cnt[id]; cnt[id] = 0; if (buckets[c].length < CAND_MAX) buckets[c].push(id); }
    let cands = [];
    for (let c = use.length; c >= 1 && cands.length < CAND_MAX; c--) cands = cands.concat(buckets[c].slice(0, CAND_MAX - cands.length));
    const qg = grams(n);
    let best = null, bs = 0;
    for (const cid of cands) {
      const e = this.ents[cid];
      if (!ctxFits(e, q)) continue;
      const len = e.n.length;
      if (len > n.length * 2 + 6 || n.length > len * 2 + 6) continue;
      const sc = dice(qg, e.g || (e.g = grams(e.n)));   // trigrams kept once computed
      if (sc > bs || (sc === bs && best && better(e, best))) { bs = sc; best = e; }
    }
    return best && bs >= NEAR_MIN ? {e: best, exact: false, score: Math.round(bs * 1000) / 1000} : null;
  };
  Index.prototype.lookup = function (lines, q) {
    q = q || {};
    const out = [];
    (Array.isArray(lines) ? lines : []).forEach((l, i) => {
      const r = this.find(l && typeof l === 'object' ? l.text : l, q);
      if (r) out.push({i, text: r.e.t, exact: r.exact && ctxSame(r.e, q), level: r.e.lv, score: r.score});
    });
    return out;
  };
  // the entries of one shard file, compact
  Index.prototype.shard = function (name) {
    const out = [];
    for (const e of this.ents) if (shardOf(e.pair, e.n) === name) out.push(pack(e));
    return {v: 1, e: out};
  };
  const pack = (e) => { const o = {s: e.s, t: e.t, src: e.src, dst: e.dst, lv: e.lv, ts: e.ts}; for (const k of CTX.concat(['genre', 'ti'])) if (e[k]) o[k] = e[k]; return o; };
  // merge a shard document into the index -> {added, upgraded, localBetter}
  function mergeShard(idx, doc) {
    const r = {added: 0, upgraded: 0, localBetter: 0};
    const list = doc && Array.isArray(doc.e) ? doc.e : [];
    const seen = new Set();
    for (const x of list) {
      const e = clean(Object.assign({}, x, {level: x.lv}), Date.now());
      if (!e) continue;
      const k = keyOf(e), o = idx.get(k);
      const res = idx.add(e);
      if (res === 'new') r.added++; else if (res === 'up') r.upgraded++; else if (o && better(o, e)) r.localBetter++;
      seen.add(k);
    }
    r.remoteKeys = seen;
    return r;
  }
  const bestTitle = (a, b) => (!a ? b : !b ? a : better({lv: a.level, ts: a.ts}, {lv: b.level, ts: b.ts}) ? a : b);

  const core = {keyOf, normalize, hash, grams, dice, Index, mergeShard, shardOf, titleFile, pairOf, clean, better, bestTitle, NEAR_MIN};
  if (typeof module === 'object' && module.exports) { module.exports = core; return; }

  // ------------------------------------------------------------ the browser library (IndexedDB + Drive appdata)
  const DB = 'tn_tmlib', subs = {change: [], sync: []};
  const idx = new Index(), titles = new Map();        // titleKey -> {titleId, src, dst, level, cues, ts}
  let db = null, loading = null, dirty = new Set(), dirtyTitles = new Set(), seen = {}, drive = 'off', lastSync = 0, last = {lines: 0, exact: 0, near: 0, share: 0};
  let pend = [], flushT = 0, syncT = 0, syncing = null;
  const emit = (evt, x) => { for (const f of (subs[evt] || []).slice()) { try { f(x); } catch (e) {} } };
  const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  function openDb() {
    return new Promise((ok) => {
      try {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => { const d = r.result; for (const s of ['tm', 'titles', 'meta']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, {keyPath: 'k'}); };
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ok(null);
        r.onblocked = () => ok(null);
      } catch (e) { ok(null); }
    });
  }
  async function getAll(store) {
    if (!db) return [];
    try { return await req(db.transaction(store, 'readonly').objectStore(store).getAll()); } catch (e) { return []; }
  }
  function putRows(store, rows) {
    if (!db || !rows.length) return Promise.resolve();
    return new Promise((ok) => {
      try {
        const tx = db.transaction(store, 'readwrite'), os = tx.objectStore(store);
        for (const r of rows) os.put(r);
        tx.oncomplete = ok; tx.onerror = ok; tx.onabort = ok;
      } catch (e) { ok(); }
    });
  }
  const saveMeta = () => putRows('meta', [{k: 'state', dirty: Array.from(dirty), dirtyTitles: Array.from(dirtyTitles), seen, lastSync}]);
  function ready() {
    if (loading) return loading;
    loading = (async () => {
      db = typeof indexedDB !== 'undefined' ? await openDb() : null;
      for (const r of await getAll('tm')) { const e = clean(Object.assign({}, r, {level: r.lv}), Date.now()); if (e) idx.add(e); }
      for (const r of await getAll('titles')) if (r && r.titleId) titles.set(r.k, r);
      const m = (await getAll('meta')).find((r) => r.k === 'state');
      if (m) { dirty = new Set(m.dirty || []); dirtyTitles = new Set(m.dirtyTitles || []); seen = m.seen || {}; lastSync = m.lastSync || 0; }
      setTimeout(() => { sync().catch(() => {}); }, 4000);   // a first quiet sync when Drive is already connected
    })();
    return loading;
  }
  function flush() {
    flushT = 0;
    const rows = pend; pend = [];
    putRows('tm', rows).then(saveMeta);
  }
  function later() {
    if (!flushT) flushT = setTimeout(flush, 500);
    if (!syncT) syncT = setTimeout(() => { syncT = 0; sync().catch(() => {}); }, 30000);
  }
  async function lookup(lines, ctxTags) {
    await ready();
    const out = idx.lookup(lines, ctxTags || {});
    const n = Array.isArray(lines) ? lines.length : 0, ex = out.filter((h) => h.exact).length;
    last = {lines: n, exact: ex, near: out.length - ex, share: n ? ex / n : 0};
    return out;
  }
  async function put(entries) {
    await ready();
    let c = 0;
    const now = Date.now();
    for (const x of Array.isArray(entries) ? entries : [entries]) {
      const e = clean(x, now);
      if (!e) continue;
      if (!idx.add(e)) continue;
      const s = idx.get(keyOf(e));
      pend.push(Object.assign(pack(s), {k: s.k}));
      dirty.add(shardOf(s.pair, s.n));
      c++;
    }
    if (c) { later(); emit('change', {count: c}); }
    return c;
  }
  async function putTitle(o) {
    await ready();
    if (!o || !o.titleId || !Array.isArray(o.cues)) return false;
    const pair = pairOf(o.src, o.dst), k = titleFile(o.titleId, pair);
    const nu = {k, titleId: String(o.titleId), src: String(o.src || 'und'), dst: String(o.dst || 'he'), level: Number(o.level) || 0, cues: o.cues, ts: Number(o.ts) || Date.now()};
    if (bestTitle(titles.get(k), nu) !== nu) return false;
    titles.set(k, nu); dirtyTitles.add(k);
    await putRows('titles', [nu]); later(); emit('change', {title: o.titleId});
    return true;
  }
  async function getTitle(titleId, src, dst) {
    await ready();
    const r = titles.get(titleFile(titleId, pairOf(src, dst)));
    return r ? {titleId: r.titleId, src: r.src, dst: r.dst, level: r.level, cues: r.cues, ts: r.ts} : null;
  }
  function stats() {
    const pairs = new Set(); idx.tok.forEach((v, k) => pairs.add(k));
    return {entries: idx.size(), titles: titles.size, pairs: Array.from(pairs), drive, lastSync, dirty: dirty.size + dirtyTitles.size, last: Object.assign({}, last)};
  }
  async function syncOnce() {
    await ready();
    const G = root.TNGdrive, A = G && G.appdata;
    if (!A || typeof A.ready !== 'function' || !A.ready()) { drive = 'off'; return {ok: false, reason: 'local', pulled: 0, pushed: 0}; }
    let pulled = 0, pushed = 0;
    try {
      const files = await A.list('');
      // 7.0: one Drive file per name. Duplicates (two devices created the same shard) are all pulled and merged, the
      // oldest one is kept and written back, the rest are removed. seen{} is keyed by file id, not name.
      const byName = new Map(), extra = [];
      const groups = new Map();
      for (const f of files) { if (!groups.has(f.name)) groups.set(f.name, []); groups.get(f.name).push(f); }
      for (const [nm, g] of groups) {
        g.sort((x, y) => String(x.createdTime || '').localeCompare(String(y.createdTime || '')) || String(x.id).localeCompare(String(y.id)));
        byName.set(nm, g[0]);
        if (g.length > 1 && /^t[mt]_/.test(nm)) { extra.push(...g.slice(1)); if (nm.indexOf('tm_') === 0) dirty.add(nm); else dirtyTitles.add(nm); }
      }
      for (const f of files) {
        if (!/^t[mt]_/.test(f.name) || seen[f.id] === f.modifiedTime) continue;
        const doc = await A.read(f.id);
        if (f.name.indexOf('tm_') === 0) {
          const r = mergeShard(idx, doc);
          if (r.added || r.upgraded) { pulled += r.added + r.upgraded; await putRows('tm', idx.shard(f.name).e.map((e) => Object.assign(e, {k: keyOf(e)}))); }
          // the remote shard lacks something of ours, or holds a worse version: write it back
          const mine = idx.shard(f.name).e.length;
          if (r.localBetter || mine > (r.remoteKeys ? r.remoteKeys.size : 0)) dirty.add(f.name);
        } else if (doc && doc.titleId) {
          const cur = titles.get(f.name), win = bestTitle(cur, Object.assign({k: f.name}, doc));
          if (win !== cur) { titles.set(f.name, win); await putRows('titles', [win]); pulled++; } else if (cur && better({lv: cur.level, ts: cur.ts}, {lv: doc.level, ts: doc.ts})) dirtyTitles.add(f.name);
        }
        seen[f.id] = f.modifiedTime;
      }
      for (const name of Array.from(dirty)) {
        const f = byName.get(name);
        const res = await A.write(name, f ? f.id : '', idx.shard(name));
        const id = (res && res.id) || (f && f.id);
        if (id) { if (res && res.modifiedTime) seen[id] = res.modifiedTime; else delete seen[id]; }
        dirty.delete(name); pushed++;
      }
      for (const name of Array.from(dirtyTitles)) {
        const f = byName.get(name), r = titles.get(name);
        if (r) {
          const res = await A.write(name, f ? f.id : '', r), id = (res && res.id) || (f && f.id);
          if (id) { if (res && res.modifiedTime) seen[id] = res.modifiedTime; else delete seen[id]; }
          pushed++;
        }
        dirtyTitles.delete(name);
      }
      if (typeof A.remove === 'function') {
        for (const f of extra) { try { await A.remove(f.id); } catch (e) { /* next sync tries again */ } delete seen[f.id]; }
      }
      drive = 'ok'; lastSync = Date.now();
      await saveMeta();
      const out = {ok: true, pulled, pushed};
      if (pulled) emit('change', {pulled});
      emit('sync', out);
      return out;
    } catch (e) {
      drive = e && e.code === 'noscope' ? 'noscope' : e && e.code === 'expired' ? 'off' : 'error';
      await saveMeta();
      const out = {ok: false, reason: drive, pulled, pushed};
      emit('sync', out);
      return out;
    }
  }
  function sync() {
    if (!syncing) syncing = syncOnce().finally(() => { syncing = null; });
    return syncing;
  }
  function on(evt, fn) {
    if (!subs[evt] || typeof fn !== 'function') return () => {};
    subs[evt].push(fn);
    return () => { const i = subs[evt].indexOf(fn); if (i >= 0) subs[evt].splice(i, 1); };
  }
  root.TNLib = Object.freeze({ready, lookup, put, putTitle, getTitle, stats, sync, on, core});
})(typeof globalThis !== 'undefined' ? globalThis : this);
