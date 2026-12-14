'use strict';
// node src/qa/web/t_audiofetch.js - V7.0: web/audiofetch.js on fakes (no network): the HLS playlist reader (audio
// rendition preferred, packed AAC segments, encrypted refused), the MP4 sample table (stbl -> ADTS frames, coalesced
// ranges with gap <= 256 KB), MKV refused honestly, the bandwidth governor (C2), and AAC sent as it is (C3: never WAV).
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
const AF = require(path.join(WEB, 'audiofetch.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok', n, m); };
const eq0 = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m);

const resp = (body, status, headers) => ({ok: (status || 200) < 300, status: status || 200, headers: {get: (k) => (headers || {})[k.toLowerCase()] || null},
  text: async () => String(body), arrayBuffer: async () => (body instanceof Uint8Array ? body : new TextEncoder().encode(String(body))).buffer.slice(0)});
// one ADTS frame of 20 bytes of payload
const adts = (k) => { const h = AF.adtsHeader(20, 2, 4, 2), f = new Uint8Array(27); f.set(h); f.fill(k, 7); return f; };

(async () => {
  // ---- HLS
  {
    const files = {
      'https://h/master.m3u8': '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",DEFAULT=YES,URI="audio/a.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=900000,AUDIO="a"\nv/hi.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=300000\nv/lo.m3u8\n',
      'https://h/audio/a.m3u8': '#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:5\n#EXTINF:10,\ns1.aac\n#EXTINF:10,\ns2.aac\n#EXTINF:10,\ns3.aac\n#EXT-X-ENDLIST\n',
      'https://h/audio/s1.aac': adts(1), 'https://h/audio/s2.aac': adts(2), 'https://h/audio/s3.aac': adts(3),
    };
    const asked = [];
    const fetch = async (u) => { asked.push(u); return files[u] != null ? resp(files[u]) : resp('', 404); };
    const pl = AF.parseM3u8(files['https://h/master.m3u8'], 'https://h/master.m3u8');
    ok(pl.master && pl.audio[0].uri === 'https://h/audio/a.m3u8' && pl.variants.length === 2, 'master playlist parsed');
    const rd = await AF.open({src: 'https://h/master.m3u8', kind: 'hls'}, {fetch});
    ok(rd.how === 'hls' && !rd.live && rd.duration === 30, 'HLS reader on the audio rendition, VOD 30 s');
    const got = await rd.read(9, 21);
    ok(got.mime === 'audio/aac' && got.start === 0 && got.dur === 30 && got.bytes.length === 27 * 3, 'segments covering 9-21 s read, AAC as it is');
    ok(!asked.some((u) => /v\/(hi|lo)/.test(u)), 'the video variants are never downloaded');
    const enc = await AF.open({src: 'https://h/e.m3u8', kind: 'hls'}, {fetch: async () => resp('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k"\n#EXTINF:10,\na.ts\n#EXT-X-ENDLIST\n')});
    ok(enc.how === 'none' && enc.why === 'encrypted', 'an encrypted playlist is refused in words');
  }
  // ---- MP4: a minimal moov with one AAC track, samples spread over the file
  {
    const be = (x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
    const box = (t, ...kids) => { const body = [].concat(...kids); return [...be(body.length + 8), ...t.split('').map((c) => c.charCodeAt(0)), ...body]; };
    const full = (t, ...kids) => box(t, [0, 0, 0, 0], ...kids);
    const N = 6, SZ = 100;
    // samples: 3 near the start, 3 far away (gap > 256 KB)
    const offs = [1000, 1100, 1200, 600000, 600100, 600200];
    const esds = full('esds', [0x03, 25, 0, 1, 0, 0x04, 17, 0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05, 2, 0x12, 0x10]);
    const mp4a = box('mp4a', new Array(28).fill(0), esds);
    const stbl = box('stbl',
      full('stsd', be(1), mp4a),
      full('stts', be(1), be(N), be(1024)),
      full('stsc', be(1), be(1), be(1), be(1)),
      full('stsz', be(0), be(N), ...offs.map(() => be(SZ))),
      full('stco', be(N), ...offs.map(be)));
    const mdhd = full('mdhd', be(0), be(0), be(48000), be(N * 1024), [0, 0, 0, 0]);
    const hdlr = full('hdlr', be(0), 'soun'.split('').map((c) => c.charCodeAt(0)), new Array(12).fill(0));
    const moov = new Uint8Array(box('moov', box('trak', box('mdia', mdhd, hdlr, box('minf', stbl)))));
    const ix = AF.mp4Index(moov);
    ok(ix && ix.samples.length === N && ix.asc.obj === 2 && ix.asc.freq === 4 && ix.asc.chan === 2, 'stbl read: samples, AAC-LC 44.1 kHz stereo');
    const rg = AF.coalesce(ix.samples);
    ok(rg.length === 2 && rg[0].items.length === 3, 'ranges coalesced with gap <= 256 KB (2 requests for 6 samples)');
    const file = new Uint8Array(700000);
    file.set([0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0], 0);   // ftyp 16 bytes
    file.set(moov, 16);
    const ranges = [];
    const fetch = async (u, o) => {
      const m = /bytes=(\d+)-(\d+)/.exec((o.headers || {}).Range || '');
      const a = m ? Number(m[1]) : 0, b = m ? Math.min(file.length - 1, Number(m[2])) : file.length - 1;
      ranges.push([a, b]);
      return resp(file.slice(a, b + 1), 206, {'content-range': 'bytes ' + a + '-' + b + '/' + file.length});
    };
    const rd = await AF.open({src: 'https://f/x.mp4', kind: 'file'}, {fetch});
    ok(rd.how === 'mp4' && Math.abs(rd.duration - N * 1024 / 48000) < 1e-9, 'MP4 reader opened from the head');
    ranges.length = 0;
    const got = await rd.read(0, 1);
    ok(got.mime === 'audio/aac' && got.bytes.length === N * (SZ + 7) && got.requests === 2 && ranges.length === 2, 'samples read as ADTS frames in 2 ranged requests');
    ok(AF.adtsFrames(got.bytes).frames.length === N, 'the ADTS stream parses back into 6 frames');
    const mkv = await AF.open({src: 'https://f/x.mkv'}, {fetch: async () => resp(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x80]), 206)});
    ok(mkv.how === 'none' && mkv.why === 'format', 'MKV: a broken EBML head -> format (not a crash)');
    const cors = await AF.open({src: 'https://f/y.mp4'}, {fetch: async () => { throw new TypeError('Failed to fetch'); }});
    ok(cors.how === 'none' && cors.why === 'cors', 'a host without CORS: "cors" (the app or Open in app)');
    // 11.1.x: the apps (no PC server, iOS origin refused by the Worker): a Real-Debrid link is read by the native relay
    // first, in both answer shapes (Android shell.js {status, headers, body: ArrayBuffer}; iOS bridge.js Uint8Array)
    const rdUrl = 'https://xyz12.download.real-debrid.com/d/ABCDEF/x.mp4';
    ok(AF.isDebrid(rdUrl), 'test link is a debrid link');
    const blocked = async (u) => { if (String(u).indexOf('8765') >= 0) throw new Error('pc server asked'); throw new TypeError('Failed to fetch'); };
    const relayCalls = [];
    const wRelay = async (u) => { relayCalls.push(u); return null; };
    const nat = (shape) => async (o) => {
      const a = o.start, b = Math.min(file.length - 1, o.end), body = file.slice(a, b + 1);
      if (shape === 'ios') return body;
      return {status: 206, headers: {'content-range': 'bytes ' + a + '-' + b + '/' + file.length}, body: body.buffer};
    };
    for (const shape of ['android', 'ios']) {
      relayCalls.length = 0;
      const app = await AF.open({src: rdUrl, kind: 'file'}, {fetch: blocked, relay: wRelay, pc: {url: 'http://127.0.0.1:8765', token: ''}, native: nat(shape)});
      ok(app.how === 'mp4' && app.via === 'native' && relayCalls.length === 0, shape + ' app: debrid sound read natively, no PC server / Worker round');
      const g2 = await app.read(0, 1);
      ok(g2.mime === 'audio/aac' && AF.adtsFrames(g2.bytes).frames.length === N, shape + ' app: AAC frames for the AI');
    }
    const refused = await AF.open({src: rdUrl, kind: 'file'}, {fetch: blocked, relay: wRelay, pc: null, native: async () => { throw new Error('media relay: net'); }});
    ok(refused.how === 'none' && refused.why === 'appread' && !refused.relay && /app/i.test(AF.explain('appread', 'en').text), 'app: native read refused -> "appread" reason (not the PC-server text)');
    ok(AF.WHY.appread.he && AF.WHY.appread.ru, 'appread explained in he / ru');
  }
  // ---- governor (C2)
  {
    const v = {currentTime: 10, buffered: {length: 1, start: () => 0, end: () => 50}};
    ok(AF.governor(v).slots() === 3, '>= 30 s buffered ahead: 3 parallel requests');
    v.buffered.end = () => 20;
    ok(AF.governor(v).slots() === 2, 'thin buffer: 2 (9.4.8: read N+1 while transcribing N)');
    v.buffered.end = () => 80;
    ok(AF.governor(v, null, 'https://x/tgstream/1').slots() === 3, 'Telegram: 3 units (9.4.8: tgplay reads them one at a time, earliest first)');
    ok(AF.governor(v, () => 5).slots() === 2, 'the native player\'s buffer is used when given');
  }
  // ---- C3: what goes up is the original AAC (never WAV)
  {
    const c = {mime: 'audio/aac', bytes: new Uint8Array(10)};
    ok(AF.pack(c).mime === 'audio/aac' && AF.pack(c).bytes === c.bytes, 'AAC is sent as it is');
  }
  // ---- 8.0.2 (4יג): chapters read from the file (fixtures made by ffmpeg: fixtures/chapters/*.mkv|mp4, see meta.txt)
  {
    const fs = require('fs'), D = path.join(__dirname, 'fixtures', 'chapters');
    const served = (buf, log) => async (u, i) => {
      const m = /bytes=(\d+)-(\d+)/.exec(i.headers.Range); const a = +m[1], b = Math.min(+m[2], buf.length - 1); const s = buf.subarray(a, b + 1);
      if (log) log.push([a, b]);
      return {status: 206, headers: {get: (k) => (k === 'content-range' ? 'bytes ' + a + '-' + b + '/' + buf.length : null)}, arrayBuffer: async () => s.buffer.slice(s.byteOffset, s.byteOffset + s.length)};
    };
    const want = [['Recap', 0], ['Opening', 5], ['Episode', 20], ['End Credits', 50]];
    const K = require(path.join(WEB, 'skipintro.js'));
    for (const name of ['ch.mkv', 'ch.mp4', 'ch_qt.mp4', 'ch_fs.mp4']) {
      const buf = new Uint8Array(fs.readFileSync(path.join(D, name)));
      for (const head of [262144, 300]) {
        const log = [];
        const list = await AF.chapters({src: 'https://h/tgstream/abcdefgh12' + name}, {fetch: served(buf, log), head, native: null});
        ok(JSON.stringify(list.map((c) => [c.title, c.start])) === JSON.stringify(want), name + ' head ' + head + ': chapters ' + JSON.stringify(list));
        ok(log.every(([a, b]) => b - a < 1048576), name + ': only small Range reads');
        if (head === 300 && name === 'ch.mkv') ok(log.length === 2, 'mkv: Chapters past the head found through the SeekHead');
        const segs = K.segments(list, 60);
        ok(segs.some((g) => g.kind === 'intro' && g.start === 5 && g.end === 20) && segs.some((g) => g.kind === 'recap') && segs.some((g) => g.kind === 'credits'), name + ': skip segments intro / recap / credits');
      }
    }
    eq0(await AF.chapters({src: 'https://h/live.m3u8'}, {fetch: async () => { throw new Error('no'); }}), [], 'HLS: no read');
    eq0(await AF.chapters({src: 'https://h/x.mp4'}, {fetch: async () => ({status: 200, headers: {get: () => null}, arrayBuffer: async () => new Uint8Array(20).buffer}), native: null}), [], 'unknown bytes: none');
    eq0(await AF.chapters({src: 'https://h/x.mkv'}, {fetch: async () => { throw new Error('cors'); }, native: null}), [], 'a refused read: none, no throw');
  }
  console.log('t_audiofetch OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
