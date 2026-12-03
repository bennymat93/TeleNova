'use strict';
// V9 (4טז): introwire (layers) + introdb (parse, on since 03/12, exact match, cache, 2 s timeout) + introstore (local client) - owner certainty rule
const assert = require('assert');
const mem = {};
globalThis.localStorage = {getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }};
const FP = require('../../../web/introfp.js');
const DB = require('../../../web/introdb.js');
const STc = require('../../../web/introstore.js');
const W = require('../../../web/introwire.js');
const R = 11025;
let seed = 11; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff - 0.5; };
function noise(sec) { const a = new Float32Array(Math.round(sec * R)); for (let i = 0; i < a.length; i++) a[i] = rnd() * 0.6; return a; }
function theme(sec) {
  const a = new Float32Array(Math.round(sec * R)), notes = [440, 523, 659, 784, 587, 698, 880, 494, 1046, 330];
  for (let i = 0; i < a.length; i++) { const k = Math.floor(i / (0.4 * R)), f = notes[(k * 7 + (k >> 2)) % notes.length], f2 = notes[(k * 3 + 1 + (k >> 3)) % notes.length]; a[i] = 0.4 * Math.sin(2 * Math.PI * f * i / R) + 0.3 * Math.sin(2 * Math.PI * f2 * i / R); }
  return a;
}
function cat(parts) { const n = parts.reduce((s, p) => s + p.length, 0), o = new Float32Array(n); let k = 0; parts.forEach((p) => { o.set(p, k); k += p.length; }); return o; }
const T = theme(40);
const eps = {1: cat([noise(20), T, noise(30)]), 2: cat([noise(55), T, noise(15)]), 3: cat([noise(27.9), T, noise(40)])};
const AF = {open: async (c) => { const pcm = eps[c.src]; return pcm ? {how: 'mp4', duration: pcm.length / R, read: async (a, b) => (a * R >= pcm.length ? null : {bytes: {pcm, a, b}}), close() {}} : null; },
  decodeMono: async (x) => ({x: x.pcm.subarray(Math.round(x.a * R), Math.min(x.pcm.length, Math.round(x.b * R))), sr: R})};
const skip = () => { const s = {got: [], addSegments(l) { s.got = s.got.concat(l); }}; return s; };

// introdb: parse (ms / seconds / nested data / null credits end), sanity, off by default
const p = DB.parse({intro: [{start_ms: 30000, end_ms: 120000}], credits: [{start_ms: 2500000, end_ms: null}], recap: [{start_ms: 0, end_ms: 3000}]}, 2600);
assert.deepStrictEqual(p.map((g) => g.kind + g.start + '-' + g.end + g.sure), ['intro30-120true', 'credits2500-2600true']);
assert.strictEqual(DB.parse({data: {intro: {start: 10, end: 700}}}).length, 0, 'a 690 s intro is not an intro');
assert.strictEqual(DB.ENABLED, true, 'on (owner approved 03/12)');
// the real answer (live 03/12/2026, Breaking Bad S01E02)
const live = {tmdb_id: 1396, type: 'tv', season: 1, episode: 2, intro: [{start_ms: 314499, end_ms: 331115}], credits: [{start_ms: 2848491, end_ms: null}]};
const pl = DB.parse(live, 2900, {tmdb: '1396', season: 1, episode: 2});
assert.deepStrictEqual(pl.map((g) => g.kind + Math.round(g.start) + '-' + Math.round(g.end)), ['intro314-331', 'credits2848-2900']);
assert.strictEqual(DB.parse(live, 2900, {tmdb: '1396', season: 1, episode: 3}).length, 0, 'other episode -> nothing');
assert.strictEqual(DB.parse(live, 2900, {tmdb: '99', season: 1, episode: 2}).length, 0, 'other show -> nothing');
assert.strictEqual(DB.parse([live, live], 2900).length, 0, 'several candidates -> nothing');
assert.strictEqual(DB.parse({intro: [{start_ms: 0, end_ms: 10000}]}).length, 0, 'a 10 s intro is too short');
assert.strictEqual(DB.parse({intro: [{start_ms: null, end_ms: 90000}]})[0].start, 0, 'null start = media start');

(async () => {
  let called = 0;
  DB.ENABLED = false;
  assert.deepStrictEqual(await DB.lookup('1399', 1, 1, {fetch: async () => { called++; return null; }}), []);
  assert.strictEqual(called, 0, 'disabled: no request');
  DB.ENABLED = true;
  // cache: second lookup of the same episode makes no request; a 404 miss is cached too
  let n = 0; const fl = async () => { n++; return {ok: true, status: 200, json: async () => live}; };
  assert.strictEqual((await DB.lookup('1396', 1, 2, {fetch: fl, duration: 2900})).length, 2);
  assert.strictEqual((await DB.lookup('1396', 1, 2, {fetch: fl, duration: 2900})).length, 2);
  assert.strictEqual(n, 1, 'cached per episode');
  let m = 0; const f404 = async () => { m++; return {ok: false, status: 404, json: async () => ({})}; };
  await DB.lookup('7', 1, 1, {fetch: f404}); await DB.lookup('7', 1, 1, {fetch: f404});
  assert.strictEqual(m, 1, '404 cached');
  // timeout: a hanging API gives [] fast and is not cached
  const t0 = Date.now();
  assert.deepStrictEqual(await DB.lookup('8', 1, 1, {fetch: () => new Promise(() => {}), timeout: 50}), []);
  assert(Date.now() - t0 < 1000, 'fast timeout');
  assert.deepStrictEqual(await DB.lookup('9', 1, 1, {fetch: async () => { throw new Error('x'); }}), [], 'error -> []');
  const fx = async (u) => { assert(/tmdb_id=1399&season=1&episode=2$/.test(u), u); return {ok: true, json: async () => ({intro: [{start_ms: 5000, end_ms: 95000}]})}; };
  assert.strictEqual((await DB.lookup('1399', 1, 2, {fetch: fx, force: true}))[0].end, 95);

  // introstore: only sure segments are kept
  assert.strictEqual(STc.put('a:1:1', {start: 1, end: 50, sure: false}), false);
  assert.strictEqual(STc.put('a:1:1', {kind: 'intro', start: 1, end: 50, sure: true}), true);
  assert.strictEqual((await STc.get('a:1:1')).end, 50);
  assert.strictEqual(await STc.get('a:1:9'), null);

  // wire: fingerprint over neighbours (ep 2 now, ep 1 and 3 read) -> sure -> button + shared store
  const cfg = {}, get = (k, d) => (k in cfg ? JSON.parse(cfg[k]) : d), set = (k, v) => { cfg[k] = JSON.stringify(v); };
  const shared = {}, ST = {get: async (k) => shared[k] || null, put: (k, v) => { shared[k] = v; }};
  const asked = [], s1 = skip();
  const r = await W.run({skip: s1, series: 'tt1', season: 1, ep: 2, src: 2, AF, FP, store: ST, DB: {lookup: async () => []}, get, set,
    neighbor: async (n) => { asked.push(n); return eps[n] ? {src: n} : null; }});
  assert.strictEqual(r.why, 'fp', JSON.stringify(r));
  assert.deepStrictEqual(asked, [1, 3], 'N-1 then N+1');
  assert(s1.got.length === 1 && s1.got[0].sure && Math.abs(s1.got[0].start - 55) <= 3.1 && Math.abs(s1.got[0].end - 95) <= 3.1, JSON.stringify(s1.got));
  assert(shared['tt1:1:2'] && shared['tt1:1:2'].sure);
  // second time: the store answers, no audio
  const s2 = skip(); let opened = 0;
  const r2 = await W.run({skip: s2, series: 'tt1', season: 1, ep: 2, src: 2, AF: {open: async () => { opened++; return null; }}, FP, store: ST, get, set});
  assert(r2.why === 'store' && opened === 0 && s2.got.length === 1);
  // only one neighbour available -> unsure -> no button (owner rule)
  const cfg2 = {}, get2 = (k, d) => (k in cfg2 ? JSON.parse(cfg2[k]) : d), set2 = (k, v) => { cfg2[k] = JSON.stringify(v); };
  const s3 = skip();
  const r3 = await W.run({skip: s3, series: 'tt2', season: 1, ep: 2, src: 2, AF, FP, store: {get: async () => null, put() {}}, DB: {lookup: async () => []}, get: get2, set: set2,
    neighbor: async (n) => (n === 1 ? {src: 1} : null)});
  assert(r3.why === 'unsure' && s3.got.length === 0, 'one confirmation: no button ' + r3.why);
  // intro DB answers -> sure segments (intro + credits) go to the button, intro shared
  const s4 = skip(), sh4 = {};
  const r4 = await W.run({skip: s4, series: 'tt3', season: 1, ep: 1, tmdb: '5', AF, FP, get, set, store: {get: async () => null, put: (k, v) => { sh4[k] = v; }},
    DB: {lookup: async () => DB.parse({intro: [{start_ms: 1000, end_ms: 61000}], credits: [{start_ms: 1300000, end_ms: 1400000}]})}});
  assert(r4.why === 'introdb' && s4.got.length === 2 && sh4['tt3:1:1'].kind === 'intro');
  // unsure inputs never reach the button
  const s5 = skip();
  await W.run({skip: s5, series: 'tt4', season: 1, ep: 1, get, set, store: {get: async () => ({start: 0, end: 60, sure: false}), put() {}}, DB: {lookup: async () => []}});
  assert.strictEqual(s5.got.length, 0);
  console.log('t_introwire OK');
})().catch((e) => { console.error(e); process.exit(1); });
