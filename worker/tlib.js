// 11.15: WIRED into index.js through worker/ai.js (token check with a lock per network, CORS), NOT deployed until the
// owner runs the steps in docs/WORKER_AI_SETUP.md (research 24/12/2026: /mnt/project-files/research/tlib-2412.md).
// The shared translation library of all the owner's devices (web app, iPhone / Android apps, Kodi, the PC server):
// lines already translated (key = the normalised English line), their Hebrew variants with gender tags, per-series
// sheets (names, genders, terms) and whole-title Hebrew files. Storage: Cloudflare D1 (SQLite) bound as TLIB_DB.
// Free plan (check before use): 5 GB, 5 M rows read / day, 100 k rows written / day - one episode pushed is ~360 rows.
//
// Access: EVERY call needs the header x-tlib-token equal to the secret TLIB_TOKEN (set by the owner with
// `wrangler secret put TLIB_TOKEN`; typed by him into each device's settings, never in the repo). Without the secret the
// routes answer 404 (the library is off). The contents are subtitle lines: private, never public.
// Wiring: index.js -> ai.js aiRoute() (before the origin check: Kodi / the PC server send no Origin); wrangler.toml
//   [[d1_databases]]  binding = "TLIB_DB"  database_name = "tlib"  database_id = "<from wrangler d1 create tlib>"
//
// Routes (JSON in, JSON out):
//   POST /tlib/q        {pair, keys: [<= 100]}            -> {entries: [{k, s, v: [{t, sg, ag, src, lv, n, ok, bad, ts}]}]}
//   POST /tlib/push     {pair, entries: [<= 200 {k, s, v}]} -> {n}        variants merged (counts add, titles join)
//   GET  /tlib/sheet?s=tv:<id>                           -> {sheet}
//   POST /tlib/sheet?s=tv:<id>  {names, terms}           -> {ok}         counts add
//   GET  /tlib/title?ti=<hash>&pair=en>he                -> {lv, cues, ranges, dur} | 404   whole-title file (the shared aicache)
//   PUT  /tlib/title?ti=<hash>&pair=en>he  {lv, cues: [{s, e, t, src?}], ranges?, dur?} -> {ok}   a better or equal level replaces
//   GET  /tlib/stats                                     -> {keys, variants, sheets, titles}
'use strict';

export const TLIB = {MAX_BODY: 1024 * 1024, MAX_KEYS: 100, MAX_ENTRIES: 200, MAX_VARS: 6, MAX_T: 400, MAX_K: 300, MAX_TITLE: 1536 * 1024,
  SRC: ['us', 'rv', 'hu', 'pc', 'ai', 'mt'], W: {us: 1, rv: 0.95, hu: 0.9, pc: 0.75, ai: 0.7, mt: 0.3}};

export const TLIB_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS tl_v (pair TEXT NOT NULL, k TEXT NOT NULL, t TEXT NOT NULL, sg TEXT NOT NULL DEFAULT '', ag TEXT NOT NULL DEFAULT '',
     s TEXT, src TEXT, lv INTEGER, n INTEGER, ok INTEGER, bad INTEGER, ts TEXT, u INTEGER, PRIMARY KEY (pair, k, t, sg, ag))`,
  `CREATE TABLE IF NOT EXISTS tl_sheet (series TEXT PRIMARY KEY, j TEXT NOT NULL, u INTEGER)`,
  `CREATE TABLE IF NOT EXISTS tl_title (ti TEXT NOT NULL, pair TEXT NOT NULL, lv INTEGER, j TEXT NOT NULL, u INTEGER, PRIMARY KEY (ti, pair))`,
];

const J = (obj, status) => new Response(JSON.stringify(obj), {status: status || 200, headers: {'content-type': 'application/json', 'cache-control': 'no-store'}});
const okPair = (p) => /^[a-z]{2}>[a-z]{2}$/.test(String(p || ''));
const okKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= TLIB.MAX_K;
const okTag = (g) => (/^[mfp]$/.test(String(g || '')) ? String(g) : '');
const heOk = (t) => typeof t === 'string' && t.length > 0 && t.length <= TLIB.MAX_T && /[\u05d0-\u05ea]/.test(t);
const tsList = (x) => (Array.isArray(x) ? x.filter((t) => typeof t === 'string' && /^[0-9a-z]{1,8}$/.test(t)).slice(0, 8) : []);

// constant-time comparison of the token (no early exit on the first different character)
export function tokenOk(got, want) {
  const a = String(got || ''), b = String(want || '');
  if (!b || b.length < 16) return false;
  let d = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) d |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return d === 0;
}

async function body(request) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > TLIB.MAX_BODY) return null;
  const txt = await request.text();
  if (txt.length > TLIB.MAX_BODY) return null;
  try { return JSON.parse(txt); } catch (e) { return null; }
}

let schemaDone = false;
async function schema(db) {
  if (schemaDone) return;
  await db.batch(TLIB_SCHEMA.map((q) => db.prepare(q)));
  schemaDone = true;
}
export function tlibResetForTests() { schemaDone = false; }

// rows of these keys, grouped by key (IN lists of <= 90: D1 binds at most 100 parameters)
async function rowsOf(db, pair, keys) {
  const out = new Map();
  for (let i = 0; i < keys.length; i += 90) {
    const part = keys.slice(i, i + 90);
    const q = `SELECT k, t, sg, ag, s, src, lv, n, ok, bad, ts FROM tl_v WHERE pair = ? AND k IN (${part.map(() => '?').join(',')})`;
    const r = await db.prepare(q).bind(pair, ...part).all();
    for (const x of r.results || []) {
      const v = {t: x.t, src: x.src, lv: x.lv, n: x.n, ok: x.ok, bad: x.bad, ts: JSON.parse(x.ts || '[]')};
      if (x.sg) v.sg = x.sg;
      if (x.ag) v.ag = x.ag;
      if (!out.has(x.k)) out.set(x.k, {k: x.k, s: x.s || '', v: []});
      out.get(x.k).v.push(v);
    }
  }
  return out;
}
const score = (v) => (TLIB.W[v.src] || 0.5) * Math.min(6, (v.ts || []).length + (v.ok || 0)) * Math.pow(0.5, v.bad || 0) + 0.01 * (v.n || 1);

export async function tlibRoute(request, env, path) {
  const db = env && env.TLIB_DB;
  if (!db || !env.TLIB_TOKEN) return J({error: 'off'}, 404);
  if (!tokenOk(request.headers.get('x-tlib-token'), env.TLIB_TOKEN)) return J({error: 'token'}, 403);
  await schema(db);
  const url = new URL(request.url);
  const m = request.method;
  if (path === '/tlib/q' && m === 'POST') {
    const b = await body(request);
    if (!b || !okPair(b.pair) || !Array.isArray(b.keys)) return J({error: 'bad'}, 400);
    const keys = Array.from(new Set(b.keys.filter(okKey))).slice(0, TLIB.MAX_KEYS);
    const got = await rowsOf(db, b.pair, keys);
    for (const e of got.values()) e.v.sort((x, y) => score(y) - score(x));
    return J({entries: Array.from(got.values())});
  }
  if (path === '/tlib/push' && m === 'POST') {
    const b = await body(request);
    if (!b || !okPair(b.pair) || !Array.isArray(b.entries) || b.entries.length > TLIB.MAX_ENTRIES) return J({error: 'bad'}, 400);
    const ins = b.entries.filter((e) => e && okKey(e.k) && Array.isArray(e.v));
    const old = await rowsOf(db, b.pair, Array.from(new Set(ins.map((e) => e.k))));
    const now = Math.floor(Date.now() / 1000), stmts = [];
    let n = 0;
    for (const e of ins) {
      const cur = old.get(e.k) || {k: e.k, s: '', v: []};
      for (const v of e.v.slice(0, TLIB.MAX_VARS)) {
        if (!v || !heOk(v.t)) continue;
        const sg = okTag(v.sg), ag = okTag(v.ag), src = TLIB.SRC.includes(v.src) ? v.src : 'ai';
        const w = cur.v.find((x) => x.t === v.t && (x.sg || '') === sg && (x.ag || '') === ag);
        const add = {n: Math.max(1, Math.min(1000, Number(v.n) || 1)), ok: Math.max(0, Math.min(1000, Number(v.ok) || 0)), bad: Math.max(0, Math.min(1000, Number(v.bad) || 0))};
        if (w) {
          w.n += add.n; w.ok += add.ok; w.bad += add.bad; w.lv = Math.max(w.lv || 0, Math.min(3, Number(v.lv) || 1));
          for (const t of tsList(v.ts)) if (!w.ts.includes(t)) w.ts.push(t);
          w.ts = w.ts.slice(-8);
          if ((TLIB.W[src] || 0) > (TLIB.W[w.src] || 0)) w.src = src;
          w.dirty = true;
        } else {
          cur.v.push(Object.assign({t: v.t, sg, ag, src, lv: Math.min(3, Number(v.lv) || 1), ts: tsList(v.ts), dirty: true}, add));
        }
        n++;
      }
      if (!cur.s && typeof e.s === 'string') cur.s = e.s.slice(0, TLIB.MAX_T);
      // at most MAX_VARS variants a key: the weakest goes
      cur.v.sort((x, y) => score(y) - score(x));
      for (const gone of cur.v.slice(TLIB.MAX_VARS)) stmts.push(db.prepare('DELETE FROM tl_v WHERE pair = ? AND k = ? AND t = ? AND sg = ? AND ag = ?').bind(b.pair, e.k, gone.t, gone.sg || '', gone.ag || ''));
      for (const v of cur.v.slice(0, TLIB.MAX_VARS)) if (v.dirty) {
        stmts.push(db.prepare('INSERT OR REPLACE INTO tl_v (pair, k, t, sg, ag, s, src, lv, n, ok, bad, ts, u) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(b.pair, e.k, v.t, v.sg || '', v.ag || '', cur.s, v.src, v.lv, v.n, v.ok, v.bad, JSON.stringify(v.ts), now));
      }
      old.set(e.k, cur);
    }
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
    return J({n});
  }
  if (path === '/tlib/sheet') {
    const s = url.searchParams.get('s') || '';
    if (!/^(tv|movie):[\w.-]{1,40}$/.test(s)) return J({error: 'bad'}, 400);
    const row = await db.prepare('SELECT j FROM tl_sheet WHERE series = ?').bind(s).first();
    const cur = row ? JSON.parse(row.j) : {names: {}, terms: {}};
    if (m === 'GET') return J({sheet: cur});
    if (m !== 'POST') return J({error: 'method'}, 405);
    const b = await body(request);
    if (!b) return J({error: 'bad'}, 400);
    const cnt = (x) => Math.max(1, Math.min(1000, Number(x) || 1));
    for (const [en, x] of Object.entries(b.names || {}).slice(0, 300)) {
      if (!/^[A-Z][A-Za-z'.-]{1,30}(?: [A-Z][A-Za-z'.-]{1,30})?$/.test(en) || !x) continue;
      const c = cur.names[en] || (cur.names[en] = {he: {}, g: {}});
      for (const [h, k] of Object.entries(x.he || {})) if (/[\u05d0-\u05ea]/.test(h) && h.length <= 40) c.he[h] = (c.he[h] || 0) + cnt(k);
      for (const g of ['m', 'f']) if (x.g && x.g[g]) c.g[g] = (c.g[g] || 0) + cnt(x.g[g]);
    }
    for (const [en, x] of Object.entries(b.terms || {}).slice(0, 300)) {
      if (!en || en.length > 60 || !x) continue;
      const c = cur.terms[en] || (cur.terms[en] = {});
      for (const [h, k] of Object.entries(x)) if (/[\u05d0-\u05ea]/.test(h) && h.length <= 60) c[h] = (c[h] || 0) + cnt(k);
    }
    const j = JSON.stringify(cur);
    if (j.length > 256 * 1024) return J({error: 'big'}, 413);
    await db.prepare('INSERT OR REPLACE INTO tl_sheet (series, j, u) VALUES (?, ?, ?)').bind(s, j, Math.floor(Date.now() / 1000)).run();
    return J({ok: true});
  }
  if (path === '/tlib/title') {
    const ti = url.searchParams.get('ti') || '', pair = url.searchParams.get('pair') || 'en>he';
    if (!/^[0-9a-z]{1,16}$/.test(ti) || !okPair(pair)) return J({error: 'bad'}, 400);
    const row = await db.prepare('SELECT lv, j FROM tl_title WHERE ti = ? AND pair = ?').bind(ti, pair).first();
    // 11.15: stored as {c: cues, r: ranges, d: duration} (a plain cue list before)
    if (m === 'GET') { if (!row) return J({error: 'none'}, 404); const v = JSON.parse(row.j); return J(Array.isArray(v) ? {lv: row.lv, cues: v} : {lv: row.lv, cues: v.c || [], ranges: v.r || [], dur: v.d || 0}); }
    if (m !== 'PUT') return J({error: 'method'}, 405);
    const b = await body(request);
    if (!b || !Array.isArray(b.cues) || !b.cues.length) return J({error: 'bad'}, 400);
    const lv = Math.max(0, Math.min(3, Number(b.lv) || 1));
    if (row && row.lv > lv) return J({ok: false, why: 'better'});
    const cues = b.cues.filter((c) => c && isFinite(c.s) && isFinite(c.e) && c.e > c.s && typeof c.t === 'string' && c.t.length <= TLIB.MAX_T)
      .map((c) => Object.assign({s: Math.round(c.s * 1000) / 1000, e: Math.round(c.e * 1000) / 1000, t: c.t},
        // 11.15: the source line too (optional): the app checks a shared file against ITS video by the words (aicache match)
        typeof c.src === 'string' && c.src && c.src.length <= TLIB.MAX_T ? {src: c.src} : {})).slice(0, 20000);
    const ranges = (Array.isArray(b.ranges) ? b.ranges : []).filter((x) => Array.isArray(x) && isFinite(x[0]) && isFinite(x[1]) && x[1] > x[0])
      .map((x) => [Math.round(x[0] * 10) / 10, Math.round(x[1] * 10) / 10]).slice(0, 200);
    const j = JSON.stringify({c: cues, r: ranges, d: Math.max(0, Math.min(86400, Number(b.dur) || 0))});
    if (j.length > TLIB.MAX_TITLE) return J({error: 'big'}, 413);
    await db.prepare('INSERT OR REPLACE INTO tl_title (ti, pair, lv, j, u) VALUES (?, ?, ?, ?, ?)').bind(ti, pair, lv, j, Math.floor(Date.now() / 1000)).run();
    return J({ok: true});
  }
  if (path === '/tlib/stats' && m === 'GET') {
    const a = await db.prepare('SELECT COUNT(DISTINCT pair || k) AS keys, COUNT(*) AS vars FROM tl_v').first();
    const b = await db.prepare('SELECT COUNT(*) AS n FROM tl_sheet').first();
    const c = await db.prepare('SELECT COUNT(*) AS n FROM tl_title').first();
    return J({keys: a.keys, variants: a.vars, sheets: b.n, titles: c.n});
  }
  return J({error: 'route'}, 404);
}
