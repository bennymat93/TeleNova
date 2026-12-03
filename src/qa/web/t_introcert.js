'use strict';
// node src/qa/web/t_introcert.js - 9.0.x (4טז) the owner's certainty rule end to end: introwire layers -> the real
// skipintro.js button on a fake video, with auto-skip ON. Uncertain -> no button and no jump; certain -> button + jump.
// Also the store contract against the Worker's /intro route (worker/index.js introClean). No network. Ends "t_introcert OK".
const assert = require('assert');
const path = require('path');
const mem = {};
globalThis.localStorage = {getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }};
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const K = require(path.join(WEB, 'skipintro.js'));
const FP = require(path.join(WEB, 'introfp.js'));
const W = require(path.join(WEB, 'introwire.js'));
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

const R = 11025;
let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff - 0.5; };
function noise(sec) { const a = new Float32Array(Math.round(sec * R)); for (let i = 0; i < a.length; i++) a[i] = rnd() * 0.6; return a; }
function theme(sec) {
  const a = new Float32Array(Math.round(sec * R)), notes = [440, 523, 659, 784, 587, 698, 880, 494, 1046, 330];
  for (let i = 0; i < a.length; i++) { const k = Math.floor(i / (0.4 * R)), f = notes[(k * 7 + (k >> 2)) % notes.length], f2 = notes[(k * 3 + 1 + (k >> 3)) % notes.length]; a[i] = 0.4 * Math.sin(2 * Math.PI * f * i / R) + 0.3 * Math.sin(2 * Math.PI * f2 * i / R); }
  return a;
}
function cat(parts) { const t = parts.reduce((s, p) => s + p.length, 0), o = new Float32Array(t); let k = 0; parts.forEach((p) => { o.set(p, k); k += p.length; }); return o; }
const T = theme(40);
const eps = {1: cat([noise(20), T, noise(30)]), 2: cat([noise(55), T, noise(15)]), 3: cat([noise(27.9), T, noise(40)])};
const mkAF = (have) => ({open: async (c) => { const pcm = have[c.src]; return pcm ? {how: 'mp4', duration: pcm.length / R, read: async (a, b) => (a * R >= pcm.length ? null : {bytes: {pcm, a, b}}), close() {}} : null; },
  decodeMono: async (x) => ({x: x.pcm.subarray(Math.round(x.a * R), Math.min(x.pcm.length, Math.round(x.b * R))), sr: R})});

function fake() {
  const ls = {}, kids = [];
  const v = {currentTime: 0, duration: 2600, seeking: false, textTracks: [], addEventListener: (k, f) => { (ls[k] = ls[k] || []).push(f); }, removeEventListener: (k, f) => { ls[k] = (ls[k] || []).filter((x) => x !== f); }};
  const mk = () => { const e = {hidden: false, attrs: {}, cl: new Set(), on: {}, textContent: '', setAttribute(k, x) { this.attrs[k] = x; }, addEventListener(k, f) { this.on[k] = f; }, remove() {}, classList: null};
    e.classList = {add: (c) => e.cl.add(c), remove: (c) => e.cl.delete(c)}; return e; };
  return {v, host: {ownerDocument: {createElement: mk}, appendChild: (e) => kids.push(e)}, kids};
}
// one player run: attach (auto-skip ON, no chapters), feed the layers, then play to t = 70 s (inside the intro at 55-95)
async function play(series, wire) {
  const f = fake(), cfg = {auto_skip_intro: true};
  const S = {get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, x) => { cfg[k] = x; }};
  const skip = K.attach({video: f.v, host: f.host, settings: S, lang: 'en', series, season: 1});
  const r = await W.run(Object.assign({skip, series, season: 1, ep: 2, src: 2, FP, DB: {lookup: async () => []}, get: S.get, set: S.set}, wire));
  f.v.currentTime = 70; skip.tick();
  await new Promise((res) => setTimeout(res, 1700));   // let a pending auto-skip fire
  skip.tick();
  const b = f.kids[0], out = {r, shown: !b.hidden && /intro/i.test(b.textContent), t: f.v.currentTime};
  skip.close();
  return out;
}
const none = {get: async () => null, put() {}};

(async () => {
  // 1. one neighbour only: the fingerprint finds a pair but is not sure -> no button, no auto-skip
  let x = await play('c1', {AF: mkAF({1: eps[1], 2: eps[2]}), store: none, neighbor: async (e) => (e === 1 ? {src: 1} : null)});
  ok(!x.shown && x.t === 70, 'one confirmation: no button, no jump ' + JSON.stringify(x));
  // 2. two confirming episodes within 1 s -> sure -> button and auto-skip to the end of the intro
  const shared = {};
  x = await play('c2', {AF: mkAF(eps), store: {get: async (k) => shared[k] || null, put: (k, v) => { shared[k] = v; }}, neighbor: async (e) => (eps[e] ? {src: e} : null)});
  ok(x.r.why === 'fp' && x.t > 90 && x.t <= 99, 'two confirmations: auto-skipped past the intro ' + JSON.stringify(x));
  ok(Object.values(shared).every((g) => g.sure === true), 'only sure segments shared');
  // 3. an unsure segment coming from the store is never shown or skipped
  x = await play('c3', {AF: mkAF({}), store: {get: async () => ({kind: 'intro', start: 55, end: 95, sure: false}), put() {}}, neighbor: async () => null});
  ok(!x.shown && x.t === 70, 'unsure store answer: nothing');
  // 4. a sure store answer is used without any audio
  //    through the real client (web/introstore.js) and the real Worker route (worker/index.js) on an in-memory KV
  const Wk0 = await import('file://' + path.join(__dirname, '..', '..', '..', 'worker', 'index.js').replace(/\\/g, '/'));
  const kv = new Map(), wenv = {ALLOW_ORIGINS: 'https://x.test', ALLOW_HOSTS: '', DROP: {get: async (k) => (kv.has(k) ? kv.get(k) : null), put: async (k, v) => { kv.set(k, v); }, delete: async (k) => { kv.delete(k); }}};
  const savedFetch = globalThis.fetch;
  globalThis.fetch = (u, init) => Wk0.handle(new Request(u, Object.assign({}, init, {headers: Object.assign({origin: 'https://x.test'}, (init && init.headers) || {})})), wenv);
  globalThis.TN_INTRO_STORE_URL = 'https://w.test/intro';
  const STr = require(path.join(WEB, 'introstore.js'));
  // another device (Kodi form) shared a certain range for c4 episode 2
  await Wk0.handle(new Request('https://w.test/intro/' + encodeURIComponent('c4:1:2'), {method: 'PUT', headers: {origin: 'https://x.test'}, body: JSON.stringify({s: 55, e: 95, kind: 'intro', conf: 'fingerprint'})}), wenv);
  await Wk0.handle(new Request('https://w.test/intro/' + encodeURIComponent('c6:1:2'), {method: 'PUT', headers: {origin: 'https://x.test'}, body: JSON.stringify({start: 55, end: 95, sure: false, src: 'fp'})}), wenv);
  x = await play('c4', {AF: {open: async () => { throw new Error('no audio expected'); }}, store: STr, neighbor: async () => null});
  ok(x.r.why === 'store' && x.t === 95, 'sure shared answer (Worker): skipped ' + JSON.stringify(x));
  x = await play('c6', {AF: mkAF({}), store: STr, neighbor: async () => null});
  ok(!x.shown && x.t === 70 && !kv.has('i:c6:1:2'), 'unsure PUT never stored, nothing shown');
  globalThis.fetch = savedFetch; delete globalThis.TN_INTRO_STORE_URL;
  // 5. a single manual skip (learned layer) is not certain either
  let st = K.learn({}, 'c5', 1, 55, 95, 1);
  ok(!(K.learned(st, 'c5', 1) || {}).sure, 'one manual skip: not sure');
  st = K.learn(st, 'c5', 1, 56, 94, 2);
  ok((K.learned(st, 'c5', 1) || {}).sure === true, 'two agreeing manual skips: sure');
  // 6. the Worker route keeps the same rule (only certain records are stored and served as sure)
  const Wk = await import('file://' + path.join(__dirname, '..', '..', '..', 'worker', 'index.js').replace(/\\/g, '/'));
  ok(Wk.introClean({start: 55, end: 95, sure: false, src: 'fp'}) === null, 'worker: unsure refused');
  ok(Wk.introClean({s: 55, e: 95, kind: 'intro', conf: 'maybe'}) === null, 'worker: unknown Kodi conf refused');
  ok(Wk.introClean({start: 55, end: 95, sure: true, src: 'fp'}).src === 'fingerprint', 'worker: web sure fp kept');
  console.log('t_introcert OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
