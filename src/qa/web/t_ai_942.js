'use strict';
// node src/qa/web/t_ai_942.js - 9.4.2: AI reader end to end per source kind (telegram, rd, direct, hls, youtube)
// with hops that cap their answers (Telegram SW 2 MB, PC /range 2 MB, Worker relay 4 MB + Range-only), the
// moov-at-the-end MP4, and the Gemini "every model parked" recovery. Mocks only, no keys.
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
const AF = require(path.join(WEB, 'audiofetch.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok', n, m); };
const be = (x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
const box = (t, ...kids) => { const body = [].concat(...kids); return [...be(body.length + 8), ...t.split('').map((c) => c.charCodeAt(0)), ...body]; };
const full = (t, ...kids) => box(t, [0, 0, 0, 0], ...kids);
// samples spread over 9 MB: every window crosses a 2 MB / 4 MB cap
const offs = [], SZ = 3000, N = 40;
for (let i = 0; i < N; i++) offs.push(100000 + i * 220000);
const esds = full('esds', [0x03, 25, 0, 1, 0, 0x04, 17, 0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05, 2, 0x12, 0x10]);
const stbl = box('stbl', full('stsd', be(1), box('mp4a', new Array(28).fill(0), esds)), full('stts', be(1), be(N), be(48000)),
  full('stsc', be(1), be(1), be(1), be(1)), full('stsz', be(0), be(N), ...offs.map(() => be(SZ))), full('stco', be(N), ...offs.map(be)));
const moov = new Uint8Array(box('moov', box('trak', box('mdia', full('mdhd', be(0), be(0), be(48000), be(N * 48000), [0, 0, 0, 0]),
  full('hdlr', be(0), 'soun'.split('').map((c) => c.charCodeAt(0)), new Array(12).fill(0)), box('minf', stbl)))));
const ftyp = [0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0];
const FRONT = new Uint8Array(9500000); FRONT.set(ftyp, 0); FRONT.set(moov, 16);
for (let i = 0; i < N; i++) FRONT.fill(1 + (i % 200), offs[i], offs[i] + SZ);
// moov at the end: ftyp, one big mdat, then moov
const END = new Uint8Array(9500000 + moov.length); END.set(FRONT.subarray(0, 9500000)); END.set(ftyp, 0);
END.set([...be(9500000 - 16), 109, 100, 97, 116], 16); END.set(moov, 9500000);
const adts = (k) => { const h = AF.adtsHeader(20, 2, 4, 2), f = new Uint8Array(27); f.set(h); f.fill(k, 7); return f; };
const HLS = {'index.m3u8': '#EXTM3U\n#EXTINF:10,\ns1.aac\n#EXTINF:10,\ns2.aac\n#EXT-X-ENDLIST\n', 's1.aac': adts(1), 's2.aac': adts(2)};
const resp = (bytes, status, cr) => ({ok: status < 300, status, headers: {get: (k) => (k.toLowerCase() === 'content-range' ? cr : null)},
  text: async () => new TextDecoder().decode(bytes), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)});
const rangeOf = (init) => { const h = (init && init.headers) || {}; const m = /bytes=(\d+)-(\d+)/.exec(h.Range || h.range || ''); return m ? [Number(m[1]), Number(m[2])] : null; };
// an origin; cap = the most bytes one answer carries (the hop's limit); rangeOnly = 416 without Range (the Worker)
function serve(u, init, cap, rangeOnly) {
  const rg0 = rangeOf(init);
  if (rangeOnly && !rg0) return resp(new Uint8Array(0), 416, null);
  const name = u.split('?')[0].split('/').pop();
  if (/\.m3u8|\.aac/.test(name)) { const v = HLS[name]; const b = typeof v === 'string' ? new TextEncoder().encode(v) : v; return rg0 ? resp(b.slice(rg0[0], rg0[1] + 1), 206, 'bytes ' + rg0[0] + '-' + Math.min(b.length - 1, rg0[1]) + '/' + b.length) : resp(b, 200, null); }
  const F = /end/.test(u) ? END : FRONT;
  const rg = rg0 || [0, F.length - 1], a = rg[0], b = Math.min(F.length - 1, rg[1], a + cap - 1);
  return resp(F.slice(a, b + 1), 206, 'bytes ' + a + '-' + b + '/' + F.length);
}
const MB = 1048576;
function world(o) {
  const log = {pc: 0, relay: 0, direct: 0, rdMax: 0, rdBytes: 0};
  const fetch = async (u, init) => {
    const inner = /[?&]u=([^&]+)/.exec(u), real = inner ? decodeURIComponent(inner[1]) : u;
    if (/^https:\/\/relay\.test\//.test(u)) {
      if (!o.relay) throw new TypeError('Failed to fetch');
      log.relay++;
      const rg = rangeOf(init); if (AF.isDebrid(real)) { log.rdMax = Math.max(log.rdMax, rg ? rg[1] - rg[0] + 1 : Infinity); }
      return serve(real, init, AF.isDebrid(real) ? 2 * MB : 4 * MB, true);
    }
    if (/^https:\/\/pc\.test\//.test(u)) { if (!o.pc) throw new TypeError('Failed to fetch'); log.pc++; return serve(real, init, 2 * MB, false); }
    if (o.direct) { log.direct++; return serve(u, init, o.cap || Infinity, false); }
    throw new TypeError('Failed to fetch');
  };
  return {log, deps: {fetch, relay: async (u) => 'https://relay.test/arelay/t?u=' + encodeURIComponent(u), pc: o.pc ? {url: 'https://pc.test', token: 'x'} : null, native: null}};
}
const len = (g) => (g && g.bytes ? g.bytes.length || g.bytes.byteLength : 0);
(async () => {
  globalThis.location = {protocol: 'https:'};
  const ref = await AF.open({src: 'https://cdn.example.org/full.mp4', kind: 'file'}, world({direct: true}).deps);
  const want = len(await ref.read(0, 20)), want5 = len(await ref.read(0, 3));
  ok(ref.how !== 'none' && want > 0, 'reference: an uncapped read gives ' + want + ' bytes of sound');
  const RD = 'https://abc.download.real-debrid.com/d/X/Film.mp4';
  const cases = [
    ['telegram (SW caps 2 MB)', {src: 'https://bennymat93.github.io/TeleNova/tgstream/5/v.mp4', kind: 'file'}, {direct: true, cap: 2 * MB}, 'direct'],
    ['real-debrid via PC /range (2 MB)', {src: RD, kind: 'file'}, {pc: true, relay: true}, 'pc'],
    ['real-debrid via RD-safe relay', {src: RD, kind: 'file'}, {relay: true}, 'relay'],
    ['direct host via relay (4 MB, Range only)', {src: 'https://cdn.example.org/m.mp4', kind: 'file'}, {relay: true}, 'relay'],
    ['direct with CORS', {src: 'https://cdn.example.org/m.mp4', kind: 'file'}, {direct: true}, 'direct'],
  ];
  for (const [name, ctx, o, via] of cases) {
    const w = world(o);
    const r = await AF.open(ctx, w.deps);
    ok(r.how !== 'none' && r.via === via, name + ': opened via ' + r.via + (r.why ? ' (' + r.why + ')' : ''));
    // the RD-safe relay never reads more than 60% of a file: on this 9 MB sample a short window
    const short = via === 'relay' && AF.isDebrid(ctx.src), g = await r.read(0, short ? 3 : 20), w0 = short ? want5 : want;
    ok(len(g) === w0 && w0 > 0, name + ': the whole window arrives (' + len(g) + '/' + w0 + ')');
    if (AF.isDebrid(ctx.src)) ok(w.log.rdMax <= AF.RD.MAX, name + ': RD-safe, no relay request over 2 MB');
  }
  // 9.4.2: a small RD file read past the 60% share: the cap is known BEFORE the first piece of a new read (the
  // file size is remembered between calls) -> 'rdcap' at once, no relay request after the cap, no endless loop
  {
    const w = world({relay: true});
    const r = await AF.open({src: 'https://abc.download.real-debrid.com/d/CAP/Small.mp4', kind: 'file', title: 'cap-title'}, w.deps);
    ok(r.how !== 'none' && r.via === 'relay', 'rdcap: opened via the RD-safe relay');
    let capAt = -1, why = '', after = 0;
    for (let k = 0; k < 40; k++) {
      const before = w.log.relay;
      try { await r.read(k * 4, k * 4 + 4); } catch (e) { if (capAt < 0) { capAt = w.log.relay; why = e.why || e.message; } else after += w.log.relay - before; continue; }
      if (capAt >= 0) after += w.log.relay - before;
    }
    console.log('   relay requests', w.log.relay, 'cap reached at', capAt);
    ok(capAt > 0 && why === 'rdcap', 'rdcap: the 60% share ends the reading with rdcap');
    ok(after === 0 && w.log.relay === capAt, 'rdcap: no relay request after the cap (' + w.log.relay + ' in all)');
    ok(w.log.relay < 20, 'rdcap: a bounded number of relay requests (' + w.log.relay + ')');
  }
  // HLS through the Worker relay (the playlist read used to go without Range -> 416)
  {
    const w = world({relay: true});
    const r = await AF.open({src: 'https://vod.example/x/index.m3u8', kind: 'hls'}, w.deps);
    ok(r.how !== 'none' && r.via === 'relay', 'hls: opened through the relay');
    const g = await r.read(0, 20);
    ok(len(g) > 0, 'hls: sound read through the relay');
  }
  // YouTube: Gemini by URL
  {
    const r = await AF.open({src: 'https://youtu.be/dQw4w9WgXcQ', kind: 'embed'}, world({}).deps);
    const g = await r.read(0, 15);
    ok(r.how === 'yt' && /youtube\.com\/watch\?v=dQw4w9WgXcQ/.test(g.fileUri), 'youtube: Gemini reads the URL');
  }
  // MP4 with moov at the end (was always 'nomoov')
  {
    const r = await AF.open({src: 'https://cdn.example.org/end.mp4', kind: 'file'}, world({direct: true, cap: 2 * MB}).deps);
    ok(r.how !== 'none', 'mp4 moov at the end: opened (' + (r.why || r.how) + ')');
    ok(len(await r.read(0, 20)) === want, 'mp4 moov at the end: the whole window');
  }
  // Gemini: every model parked -> quota_all with a wait, 'invalid' parks do not stop hearing
  {
    globalThis.TNAiKeys = undefined;
    const AI = require(path.join(WEB, 'ai.js'));
    const orig = AI.keys; AI.keys = () => ({gemini: 'k', claude: ''});
    for (const m of ['gemini-flash-latest', 'gemini-3.8-flash', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']) AI.park(m, 'invalid', 60000);
    ok(AI.route('ear').length > 0, 'gemini: translation "invalid" parks leave the ear open');
    AI.reset();
    for (const m of ['gemini-flash-latest', 'gemini-3.8-flash', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']) AI.park(m, 'rate', 30000);
    let e = null; try { await AI.asr({bytes: new Uint8Array(4), mime: 'audio/aac'}, {}); } catch (x) { e = x; }
    console.log('   err', e && (e.code + ' ' + e.message)); ok(e && e.code === 'quota_all' && e.wait > 0 && e.wait <= 61000, 'gemini: all parked -> quota_all with wait ' + (e && e.wait));
    AI.keys = orig; AI.reset();
  }
  console.log('t_ai_942 OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
