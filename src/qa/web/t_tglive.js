'use strict';
// 11.15: a live broadcast of a Telegram channel (web/tglive.js, pure parts): the part's header, MP4 -> fragments, the reader's
// clock and recovery with a scripted source. fixtures/live_part.mp4 = one second of a test picture and a tone (made with ffmpeg).
//   node src/qa/web/t_tglive.js
const path = require('path'), fs = require('fs'), assert = require('assert');
const L = require(path.join(__dirname, '..', '..', '..', 'web', 'tglive.js'));
const mp4 = fs.readFileSync(path.join(__dirname, 'fixtures', 'live_part.mp4'));
let n = 0;
const ok = (c, what) => { n++; assert.ok(c, what); }, eq = (a, b, what) => { n++; assert.deepStrictEqual(a, b, what); };
const code = (fn) => { try { fn(); return ''; } catch (e) { return e.code || String(e); } };
const le = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; }, tl = (s) => { const b = Buffer.concat([Buffer.from([s.length]), Buffer.from(s)]); return Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); };
const wrap = (body, ev) => new Uint8Array(Buffer.concat([le(0xa12e810d), tl('mp4'), le(1), le((ev || []).length), ...[].concat(...(ev || []).map((x) => [le(0), tl(x), le(0), le(0)])), body]));
const part = wrap(mp4, ['unified', 'ab']);

eq(Buffer.compare(Buffer.from(L.unwrap(part)), mp4), 0, 'the file behind the header');
eq([code(() => L.unwrap(new Uint8Array(mp4))), code(() => L.unwrap(part.subarray(0, 14))), code(() => L.unwrap(wrap(Buffer.from('not a file here'))))], ['LIVE_FORMAT', 'LIVE_FORMAT', 'LIVE_FORMAT'], 'anything else is refused');
const [v, a] = L.parse(new Uint8Array(mp4));
eq([v.kind, a.kind, v.w, v.h, v.samples.length, v.codec, a.codec], ['vide', 'soun', 160, 90, 25, 'avc1.64000c', 'mp4a.40.2'], 'its tracks');
ok(v.samples[0].key && !v.samples[1].key && v.samples.some((s) => s.cts > 0), 'key frames and the order of the pictures');
ok(v.samples.every((s) => s.off + s.size <= mp4.length && s.size > 0), 'samples inside the file');
for (let i = 40; i < mp4.length; i += 7) { const x = new Uint8Array(mp4); x[i] ^= 0xff; const c = code(() => L.remux(wrap(Buffer.from(x)), 0)); if (c && !/^LIVE_/.test(c)) assert.fail('byte ' + i + ': ' + c); }
ok(true, 'a damaged part never throws anything but its own errors');

const r0 = L.remux(part, 0), r3 = L.remux(part, 3);
eq([r0.mime, r0.key, r0.sig === r3.sig], ['video/mp4; codecs="avc1.64000c,mp4a.40.2"', true, true], 'the same decoder settings part after part');
const walk = (b, from, to) => { const out = []; for (let o = from; o < to;) { const s = b.readUInt32BE(o); out.push([b.toString('latin1', o + 4, o + 8), o, s]); assert.ok(s >= 8 && o + s <= to, 'box size'); o += s; } return out; };
eq(walk(Buffer.from(r0.init), 0, r0.init.length).map((x) => x[0]), ['ftyp', 'moov'], 'the init part'); eq(walk(Buffer.from(r3.media), 0, r3.media.length).map((x) => x[0]), ['moof', 'mdat'], 'a fragment');
const M = Buffer.from(r3.media), trafs = walk(M, 8, M.readUInt32BE(0)).filter((x) => x[0] === 'traf').map((x) => walk(M, x[1] + 8, x[1] + x[2]));
trafs.forEach((k, i) => {
  const t = [v, a][i], tfdt = k.find((x) => x[0] === 'tfdt')[1], run = k.find((x) => x[0] === 'trun')[1], cnt = M.readUInt32BE(run + 12), at = M.readUInt32BE(run + 16);
  eq([M.readUInt32BE(tfdt + 16), cnt], [3 * t.scale, t.samples.length], 'the time and the samples of track ' + i);
  let dur = 0; for (let q = 0; q < cnt; q++) dur += M.readUInt32BE(run + 20 + q * 16);
  ok(Math.abs(dur - t.scale) <= t.scale * 0.03, 'exactly one second, no gap: ' + dur + '/' + t.scale);
  eq(Buffer.compare(M.subarray(at, at + t.samples[0].size), mp4.subarray(t.samples[0].off, t.samples[0].off + t.samples[0].size)), 0, 'the data itself, untouched');
});

// ---- the reader, with a clock of its own
(async () => {
  function world(o) {
    const w = {t: 1e6, got: [], asked: [], joins: 0, clocks: 0, ac: new AbortController()};
    const edge = () => 5e6 + (w.t - 1e6);          // the newest second at the source
    w.run = L.pump({signal: w.ac.signal, now: () => w.t, wait: async (ms) => { w.t += Math.max(1, ms); if (w.t > 1e6 + (o.life || 40000)) w.ac.abort(); },
      clock: async () => { w.clocks++; return edge(); }, join: async () => { w.joins++; }, full: () => false,
      get: async (at) => { w.asked.push(at); w.t += 20; const e = o.err && o.err(at, w); if (e) throw Object.assign(new Error(e), {errorMessage: e}); if (at + 1000 > edge()) throw Object.assign(new Error('x'), {errorMessage: 'TIME_TOO_BIG'}); return o.part ? o.part(at) : part; },
      on: (p) => w.got.push(p)});
    return w;
  }
  let w = world({});
  await w.run;
  ok(w.got.length >= 45 && w.got.length <= 55, 'about a second for a second, plus the 12 it starts behind: ' + w.got.length);
  eq([w.got.map((p) => p.seq).every((x, i) => x === i), w.got.filter((p) => p.fresh).length, w.clocks], [true, 1, 1], 'in order, one init, one look at the clock');
  eq(new Set(w.asked).size, w.asked.length, 'no part is asked twice');
  let once = 0;
  w = world({err: (at, x) => (x.got.length === 5 && !once++ ? 'GROUPCALL_JOIN_MISSING' : '')});
  await w.run;
  eq([w.joins, w.clocks, w.got.length > 40], [1, 1, true], 'dropped from the broadcast: joined again, the same second goes on');
  let fl = 0;
  w = world({err: (at, x) => (x.got.length === 5 && !fl++ ? 'FLOOD_WAIT_7' : '')});
  await w.run;
  eq([w.clocks, w.got.length > 38], [1, true], 'a wait Telegram asks for is waited');
  w = world({err: () => 'CONNECTION_LOST'});
  eq(await w.run.then(() => '', (e) => e.message), 'CONNECTION_LOST', 'it gives up after a few tries'); ok(w.asked.length < 40, 'and does not hammer: ' + w.asked.length);
  w = world({part: () => new Uint8Array(200)});
  eq(await w.run.then(() => '', (e) => e.code), 'LIVE_FORMAT', 'a format we cannot read ends at once');
  console.log('TGLIVE OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
