'use strict';
// V9: audio-fingerprint intro finder (web/introfp.js) + description chapters / outside segments (web/skipintro.js)
const assert = require('assert');
const FP = require('../../../web/introfp.js');
const SK = require('../../../web/skipintro.js');
const R = 11025;
let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff - 0.5; };
function noise(sec) { const a = new Float32Array(Math.round(sec * R)); for (let i = 0; i < a.length; i++) a[i] = rnd() * 0.6; return a; }
function theme(sec) {   // a melody: notes changing every 0.4 s
  const a = new Float32Array(Math.round(sec * R)), notes = [440, 523, 659, 784, 587, 698, 880, 494, 1046, 330];
  for (let i = 0; i < a.length; i++) { const k = Math.floor(i / (0.4 * R)), f = notes[(k * 7 + (k >> 2)) % notes.length], f2 = notes[(k * 3 + 1 + (k >> 3)) % notes.length]; a[i] = 0.4 * Math.sin(2 * Math.PI * f * i / R) + 0.3 * Math.sin(2 * Math.PI * f2 * i / R); }
  return a;
}
function cat(parts) { const n = parts.reduce((s, p) => s + p.length, 0), o = new Float32Array(n); let k = 0; parts.forEach((p) => { o.set(p, k); k += p.length; }); return o; }
const T = theme(40);
const ep1 = cat([noise(20), T, noise(30)]), ep2 = cat([noise(55), T, noise(15)]);
const m = FP.match(FP.hashes(ep1, R), FP.hashes(ep2, R));
assert(m, 'intro found');
assert(Math.abs(m.a.start - 20) <= 1.5 && Math.abs(m.a.end - 60) <= 1.5, 'ep1 edges ' + JSON.stringify(m.a));
assert(Math.abs(m.b.start - 55) <= 1.5 && Math.abs(m.b.end - 95) <= 1.5, 'ep2 edges ' + JSON.stringify(m.b));
assert(m.conf >= 0.8, 'confident ' + m.conf);
assert.strictEqual(FP.match(FP.hashes(noise(60), R), FP.hashes(noise(60), R)), null, 'no intro in unrelated audio');
// description chapters (YouTube)
const dc = SK.descChapters('Episode 3\n0:00 Recap\n1:10 Opening\n2:40 Part A\n20:05 Ending');
assert.deepStrictEqual(SK.segments(dc, 1400).map((g) => g.kind + g.start + '-' + g.end), ['recap0-70', 'intro70-160', 'credits1205-1400']);
assert.deepStrictEqual(SK.descChapters('see 1:20 for the best part'), [], 'one stamp is not chapters');
// outside segments: confidence decides auto-skip
assert.strictEqual(SK.external([{start: 20, end: 60, conf: 0.9}], 1400)[0].sure, true);
assert.strictEqual(SK.external([{start: 20, end: 60, conf: 0.5}], 1400)[0].sure, false);
assert.strictEqual(SK.external([{start: 20, end: 22, conf: 0.9}], 1400).length, 0, 'too short');
// learn(): episode 1 stored, episode 2 matched against it -> addSegments gets the intro of episode 2 (any reader)
(async () => {
  const mem = {}, get = (k, d) => (k in mem ? JSON.parse(mem[k]) : d), set = (k, v) => { mem[k] = JSON.stringify(v); };
  const AF = (pcm) => ({open: async () => ({how: 'mp4', duration: pcm.length / R, read: async (a, b) => (a * R >= pcm.length ? null : {bytes: {a, b}}), close() {}}),
    decodeMono: async (x) => ({x: pcm.subarray(Math.round(x.a * R), Math.min(pcm.length, Math.round(x.b * R))), sr: R})});
  const r1 = await FP.learn({src: 'u1', key: 's:1', ep: 1, AF: AF(ep1), get, set});
  assert.strictEqual(r1.why, 'nomatch', 'first episode only stored');
  let got = null;
  const r2 = await FP.learn({src: 'u2', key: 's:1', ep: 2, AF: AF(ep2), get, set, onSeg: (l) => { got = l[0]; }});
  // owner rule: one other episode is not enough -> found, but not sure (no button)
  assert(got && r2 === got && Math.abs(got.start - 55) <= 3.1 && Math.abs(got.end - 95) <= 3.1 && !got.sure && got.conf < 0.8, 'one pair is unsure ' + JSON.stringify(got));
  assert.strictEqual(get('introfp', {})['s:1'].length, 2);
  // a third episode confirmed by 2 earlier ones (same intro, <= 1 s) -> sure; the shared store gets it
  const ep3 = cat([noise(27.9), T, noise(40)]), shared = {};
  const ST = {get: async (k) => shared[k] || null, put: (k, v) => { shared[k] = v; }};
  const r4 = await FP.learn({src: 'u4', key: 's:1', ep: 3, AF: AF(ep3), get, set, store: ST});
  assert(r4 && r4.sure && r4.conf >= 0.8 && Math.abs(r4.start - 27.9) <= 3.1 && Math.abs(r4.end - 67.9) <= 3.1, 'two confirmations ' + JSON.stringify(r4));
  assert(shared['s:1:3'] && shared['s:1:3'].sure, 'shared store written');
  // the shared store answers first (another device found it): no audio read
  let opened = 0; const AFx = {open: async () => { opened++; return null; }, decodeMono: async () => null};
  const r5 = await FP.learn({src: 'u5', key: 's:1', ep: 3, AF: AFx, get, set, store: ST});
  assert(r5.sure && opened === 0, 'store hit');
  const r3 = await FP.learn({src: 'u3', key: 's:2', ep: 1, AF: AF(ep2), get, set});
  assert.strictEqual(r3.why, 'nomatch', 'another season is not mixed');
  console.log('t_introfp OK');
})().catch((e) => { console.error(e); process.exit(1); });
