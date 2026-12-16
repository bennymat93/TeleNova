'use strict';
// node src/qa/web/t_ai_ios.js - 7.1.4: AI subtitles on iPhone (owner report: "Кухня" S02E05, "the sound of this video
// cannot be read here"). On fakes, no network: the MKV/WebM reader (EBML: SeekHead -> Tracks -> Cues -> cluster
// ranges; AAC -> ADTS, Opus -> Ogg with a valid CRC, AC-3 -> 'codec'; Xiph/EBML lacing), the no-CORS relay (never a
// debrid host), http vs cors vs mixed, the code map (he/en/ru), and the engine: text path before failing, the
// guardian that retries the sound and switches on silently.
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
const AF = require(path.join(WEB, 'audiofetch.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok', n, m); };

// ---- a tiny EBML writer
const vsize = (v) => { const out = []; let len = 1; while (v >= Math.pow(2, 7 * len) - 1) len++; for (let i = len - 1; i >= 0; i--) out.push(Math.floor(v / Math.pow(256, i)) & 255); out[0] |= 0x80 >> (len - 1); return out; };
const idb = (id) => { const o = []; while (id > 0) { o.unshift(id & 255); id = Math.floor(id / 256); } return o; };
const cat = (arrs) => { let l = 0; for (const a of arrs) l += a.length; const o = new Uint8Array(l); let p = 0; for (const a of arrs) { o.set(a, p); p += a.length; } return o; };
const el = (id, body) => { body = body instanceof Uint8Array ? body : Array.isArray(body) && body.length && body[0] instanceof Uint8Array ? cat(body) : new Uint8Array(body); return cat([new Uint8Array(idb(id)), new Uint8Array(vsize(body.length)), body]); };
const u = (v, w) => { const o = []; for (let i = (w || 4) - 1; i >= 0; i--) o.push(Math.floor(v / Math.pow(256, i)) & 255); return o; };
const s8 = (t) => Array.from(Buffer.from(t, 'latin1'));
const f64 = (x) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, x); return Array.from(b); };
// a SimpleBlock: track 1 or 2, relative time, lacing
const sblock = (track, rel, frames, lace) => {
  const hdr = [0x80 | track, (rel >> 8) & 255, rel & 255];
  if (!lace) return el(0xA3, cat([new Uint8Array(hdr.concat([0x80])), frames[0]]));
  const sizes = [];
  if (lace === 'xiph') { for (let i = 0; i < frames.length - 1; i++) { let z = frames[i].length; while (z >= 255) { sizes.push(255); z -= 255; } sizes.push(z); } }
  if (lace === 'ebml') {
    sizes.push.apply(sizes, vsize(frames[0].length));
    for (let i = 1; i < frames.length - 1; i++) { const d = frames[i].length - frames[i - 1].length; sizes.push(0x40 | ((d + 8191) >> 8), (d + 8191) & 255); }
  }
  return el(0xA3, cat([new Uint8Array(hdr.concat([0x80 | (lace === 'xiph' ? 2 : 6), frames.length - 1]).concat(sizes))].concat(frames)));
};
// a whole file: tracks (video 1, audio 2), clusters every 2 s, Cues at the END (reached by the SeekHead)
function mkvFile(codec, priv, opts) {
  opts = opts || {};
  const fr = (k, len) => new Uint8Array(len || 10).fill(k);
  const clusters = [];
  for (let c = 0; c < 5; c++) {
    const blocks = [el(0xE7, u(c * 2000, 2)), sblock(1, 0, [fr(0xee, 30)])];
    if (opts.lace) blocks.push(sblock(2, 0, [fr(c * 10 + 1, 7), fr(c * 10 + 2, 9), fr(c * 10 + 3, 11)], opts.lace));
    else for (let k = 0; k < 4; k++) blocks.push(sblock(2, k * 500, [opts.frame ? opts.frame(c, k) : fr(c * 10 + k + 1)]));
    clusters.push(el(0x1F43B675, blocks));
  }
  const tracks = el(0x1654AE6B, [
    el(0xAE, [el(0xD7, [1]), el(0x83, [1]), el(0x86, s8('V_MPEG4/ISO/AVC'))]),
    el(0xAE, [el(0xD7, [2]), el(0x83, [2]), el(0x86, s8(codec))].concat(priv ? [el(0x63A2, priv)] : []).concat([el(0xE1, [el(0xB5, f64(48000)), el(0x9F, [2])])])),
  ]);
  const info = el(0x1549A966, [el(0x2AD7B1, u(1000000, 3)), el(0x4489, f64(10000))]);
  // layout inside the segment: SeekHead(fixed 3 entries) Info Tracks Clusters Cues
  const seekEntry = (id, pos) => el(0x4DBB, [el(0x53AB, idb(id)), el(0x53AC, u(pos, 4))]);
  const shLen = el(0x114D9B74, [seekEntry(0x1549A966, 0), seekEntry(0x1654AE6B, 0), seekEntry(0x1C53BB6B, 0)]).length;
  const infoAt = shLen, tracksAt = infoAt + info.length, clAt = tracksAt + tracks.length;
  const clPos = []; let p = clAt; for (const c of clusters) { clPos.push(p); p += c.length; }
  const cues = el(0x1C53BB6B, clPos.map((pos, i) => el(0xBB, [el(0xB3, u(i * 2000, 2)), el(0xB7, [el(0xF7, [1]), el(0xF1, u(pos, 4))])])));
  const sh = el(0x114D9B74, [seekEntry(0x1549A966, infoAt), seekEntry(0x1654AE6B, tracksAt), seekEntry(0x1C53BB6B, p)]);
  const body = cat([sh, info, opts.tracksOut ? new Uint8Array(0) : tracks].concat(clusters).concat([cues]));
  const head = el(0x1A45DFA3, [el(0x4282, s8('matroska'))]);
  return cat([head, el(0x18538067, body)]);
}
const ranged = (file, log) => async (url, init) => {
  const h = (init && init.headers && init.headers.Range) || '';
  const m = /bytes=(\d+)-(\d+)/.exec(h);
  if (log) log.push(h);
  const a = m ? Number(m[1]) : 0, b = m ? Math.min(file.length - 1, Number(m[2])) : file.length - 1;
  const body = file.slice(a, b + 1);
  return {ok: true, status: m ? 206 : 200, headers: {get: (k) => (k.toLowerCase() === 'content-range' ? 'bytes ' + a + '-' + b + '/' + file.length : null)},
    arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length), text: async () => ''};
};

(async () => {
  // ---- MKV + AAC: Tracks/Info in the head, Cues by the SeekHead, ADTS out, times from the cluster clock
  {
    const file = mkvFile('A_AAC', [0x11, 0x90]);           // AAC LC, 48 kHz, 2 ch
    const log = [];
    const rd = await AF.open({src: 'https://cdn.example/s02e05.mkv'}, {fetch: ranged(file, log)});
    ok(rd.how === 'mkv' && Math.abs(rd.duration - 10) < 0.01, 'MKV opened: duration from Info (TimecodeScale)');
    const c = await rd.read(2, 4);
    ok(c && c.mime === 'audio/aac', 'MKV AAC -> audio/aac (Gemini accepts it)');
    const fr = AF.adtsFrames(c.bytes).frames;
    ok(fr.length === 4 && Math.abs(c.start - 2) < 0.01, '4 audio frames of cluster 2 s..4 s, start 2 s (video blocks skipped)');
    ok(c.bytes[0] === 0xff && (c.bytes[2] >> 2 & 15) === 3, 'ADTS header carries the 48 kHz index from CodecPrivate');
    ok(log.every((h) => /bytes=/.test(h)), 'every read is a Range read');
  }
  // ---- Tracks NOT in the head: found by the SeekHead (here placed past the head by omission -> format)
  {
    const file = mkvFile('A_AAC', [0x11, 0x90], {tracksOut: true});
    const rd = await AF.open({src: 'https://cdn.example/a.mkv'}, {fetch: ranged(file)});
    ok(rd.how === 'none' && rd.why === 'format', 'MKV with no Tracks: format, not a crash');
  }
  // ---- Opus -> Ogg pages with valid CRCs and OpusHead first
  {
    const head = new Uint8Array([79, 112, 117, 115, 72, 101, 97, 100, 1, 2, 0x38, 1, 0x80, 0xbb, 0, 0, 0, 0, 0]);
    const file = mkvFile('A_OPUS', Array.from(head), {frame: (c, k) => new Uint8Array([0xfc, c, k, 1, 2, 3])});
    const rd = await AF.open({src: 'https://cdn.example/b.webm'}, {fetch: ranged(file)});
    const c = await rd.read(0, 10);
    ok(c.mime === 'audio/ogg', 'MKV Opus -> audio/ogg');
    const b = c.bytes;
    ok(String.fromCharCode(b[0], b[1], b[2], b[3]) === 'OggS' && String.fromCharCode.apply(null, b.slice(28, 36)) === 'OpusHead', 'first Ogg page holds OpusHead');
    // check the CRC of the first page
    const segs = b[26], len = 27 + segs + b.slice(27, 27 + segs).reduce((x, y) => x + y, 0);
    const pg = b.slice(0, len), crc = new DataView(pg.buffer).getUint32(22, true); pg.fill(0, 22, 26);
    ok(AF.oggCrc(pg) === crc, 'Ogg page CRC is valid');
    ok(AF.opusSamples(new Uint8Array([0xfc])) === 960, 'Opus TOC: 20 ms frame = 960 samples');
  }
  // ---- AC-3 -> codec (Gemini does not take it); FLAC/MP3 are packed
  {
    // 11.5.0: AC-3 opens; with no decoder on this device a read is still an honest 'codec'
    const rd = await AF.open({src: 'https://cdn.example/c.mkv'}, {fetch: ranged(mkvFile('A_AC3'))});
    ok(rd.how === 'mkv' && rd.codec === 'A_AC3', 'MKV AC-3 opens (decoded on the device)');
    const nd = await rd.read(0, 2);
    ok(nd && nd.why === 'codec' && nd.codec === 'ac3', 'MKV AC-3 with no decoder here -> read says codec (honest)');
    // a decoder in the app (TeleNovaNative.audioDecode) turns the same frames into 16 kHz mono WAV
    const seen = [];
    globalThis.TeleNovaNative = {audioDecode: async (o) => { seen.push(o); const pcm = new Int16Array(4800).fill(1000); return {rate: 48000, pcm: Buffer.from(pcm.buffer).toString('base64')}; }};
    AF._dec.way.ac3 = undefined;
    const rd2 = await AF.open({src: 'https://cdn.example/c2.mkv'}, {fetch: ranged(mkvFile('A_AC3'))});
    const w = await rd2.read(0, 2);
    ok(w && w.mime === 'audio/wav' && String.fromCharCode(w.bytes[0], w.bytes[1], w.bytes[2], w.bytes[3]) === 'RIFF', 'MKV AC-3 + app decoder -> audio/wav');
    ok(w.bytes.length === 44 + 1600 * 2, 'decoded 48 kHz -> 16 kHz mono (0.1 s = 1600 samples)');
    ok(seen[0].codec === 'ac3' && seen[0].rate === 48000 && seen[0].sizes.length > 0, 'the app gets the codec, rate and frame sizes');
    delete globalThis.TeleNovaNative; AF._dec.way.ac3 = undefined;
    // plain PCM needs no decoder at all
    const pc = await AF.open({src: 'https://cdn.example/p.mkv'}, {fetch: ranged(mkvFile('A_PCM/INT/LIT'))});
    const pw = await pc.read(0, 2);
    ok(pc.how === 'mkv' && pw && pw.mime === 'audio/wav', 'MKV PCM -> audio/wav with no decoder');
    const mp3 = await AF.open({src: 'https://cdn.example/d.mkv'}, {fetch: ranged(mkvFile('A_MPEG/L3'))});
    ok(mp3.how === 'mkv' && (await mp3.read(0, 2)).mime === 'audio/mpeg', 'MKV MP3 -> audio/mpeg');
  }
  // ---- 11.5.0: AC-3 / E-AC-3 sync frames, mono / 16 kHz helpers, codec names
  {
    const D = AF._dec;
    const fr = new Uint8Array(1536 * 2 * 0 + 128 * 2); fr[0] = 0x0b; fr[1] = 0x77; fr[4] = (0 << 6) | 8; fr[5] = 8 << 3; fr[6] = 7 << 5;   // 48 kHz, code 8 = 128 words, 3/2
    const two = new Uint8Array(fr.length * 2); two.set(fr, 0); two.set(fr, fr.length);
    const a = D.ac3Frames(two);
    ok(a.frames.length === 2 && a.kind === 'ac3' && a.rate === 48000 && a.chan === 5, 'AC-3 sync frames split with rate and channels');
    const e = new Uint8Array(200); e[0] = 0x0b; e[1] = 0x77; e[2] = 0; e[3] = 99; e[4] = (0 << 6) | (7 << 1) | 1; e[5] = 16 << 3;
    const ea = D.ac3Frames(e);
    ok(ea.kind === 'eac3' && ea.frames.length === 1 && ea.frames[0].length === 200 && ea.chan === 6, 'E-AC-3 frame size and 5.1 channels');
    const st = new Int16Array([16384, -16384, 8192, 8192]);
    const m = D.pcmMono(new Uint8Array(st.buffer), {chan: 2, bits: 16});
    ok(m.length === 2 && Math.abs(m[0]) < 1e-6 && Math.abs(m[1] - 0.25) < 1e-6, 'PCM stereo -> mono');
    ok(D.down16(new Float32Array(48000), 48000).length === 16000, '48 kHz -> 16 kHz');
    ok(D.mkvDec('A_EAC3') === 'eac3' && D.mkvDec('A_DTS/EXPRESS') === 'dts' && D.mkvDec('A_TRUEHD') === 'truehd' && D.mp4Dec('ec-3') === 'eac3', 'codec names map to decoders');
    const ts = AF.packedAudio(e);
    ok(ts && ts.dec === 'eac3' && ts.why === 'codec', 'a raw E-AC-3 HLS segment is recognised for decoding');
  }
  // ---- lacing
  for (const lace of ['xiph', 'ebml']) {
    const rd = await AF.open({src: 'https://cdn.example/e.mkv'}, {fetch: ranged(mkvFile('A_MPEG/L3', null, {lace}))});
    const c = await rd.read(4, 6);
    ok(c && c.bytes.length === 27 && c.bytes[0] === 21 && c.bytes[7] === 22 && c.bytes[16] === 23, lace + ' lacing: 3 frames of 7/9/11 bytes');
  }
  // ---- no CORS: the relay for a normal host, NEVER for Real-Debrid
  {
    const file = mkvFile('A_AAC', [0x11, 0x90]);
    const direct = async () => { throw new TypeError('Failed to fetch'); };
    const asked = [];
    const real = ranged(file);
    const fetch = async (url, init) => { if (/^https:\/\/relay\//.test(url)) { asked.push(url); return real(url, init); } return direct(); };
    const relay = async (url) => 'https://relay/arelay?u=' + encodeURIComponent(url);
    const rd = await AF.open({src: 'https://files.example/kuhnya.mkv'}, {fetch, relay});
    ok(rd.how === 'mkv' && rd.via === 'relay' && asked.length > 0, 'no CORS -> the ranged relay reads it');
    ok((await rd.read(0, 2)).mime === 'audio/aac', 'reads go through the relay too');
    // 8.0.1 (owner decision 03/12): a Real-Debrid link IS relayed now, in RD-safe mode (pieces <= 2 MB, one at a time)
    let relayed = 0;
    const rdLink = await AF.open({src: 'https://abc.download.real-debrid.com/d/X/kuhnya.mkv'}, {pc: null, fetch, relay: async (u) => { relayed++; return 'https://relay/arelay?u=' + encodeURIComponent(u); }});
    ok(rdLink.how === 'mkv' && rdLink.via === 'relay' && rdLink.safe === 'rd' && relayed > 0, 'Real-Debrid link: the RD-safe relay reads it');
    ok(AF.relayable('https://x.rdeb.io/a') && !AF.relayable('http://plain/a') && AF.relayable('https://cdn.example/a') && AF.isDebrid('https://dl.torbox.app/a'), 'relay host rules');
    const http = await AF.open({src: 'https://files.example/gone.mp4'}, {fetch: async () => ({ok: false, status: 403, headers: {get: () => null}})});
    ok(http.why === 'http' && http.status === 403, 'HTTP error reported apart from CORS');
  }
  // ---- the code map
  {
    const e = AF.explain('debrid', 'ru'), h = AF.explain('codec', 'he'), x = AF.explain('zzz', 'en');
    ok(e.act === 'text' && /Real-Debrid/.test(e.text) && /[а-я]/.test(e.text), 'explain(): Russian text for debrid');
    ok(h.code === 'codec' && /DTS|TrueHD/.test(h.text) && /[א-ת]/.test(h.text), 'explain(): Hebrew codec text');
    ok(x.code === 'format', 'explain(): unknown why -> format');
    for (const k of Object.keys(AF.WHY)) ok(AF.WHY[k].he && AF.WHY[k].en && AF.WHY[k].ru, 'code ' + k + ' has he/en/ru');
  }
  // ---- the engine: text before failing, then the guardian switches the sound on
  {
    const SE = require(path.join(WEB, 'subengine.js'));
    let opens = 0, tickFns = [];
    const reader = {how: 'mkv', live: false, duration: 600, read: async () => null, close() {}};
    const af = Object.assign({}, AF, {open: async () => { opens++; return opens < 3 ? {how: 'none', why: 'cors'} : reader; }});
    let t = 1000;
    const eng = SE.create({ai: {keys: () => ({any: true, gemini: true})}, af, cache: {getTitle: async () => null}, lib: null, now: () => t,
      every: (fn) => { tickFns.push(fn); return () => {}; }, VTTCue: function () {}});
    const video = {currentTime: 0, paused: true, ended: false, duration: 600, textTracks: [], addTextTrack: () => ({mode: 'hidden', cues: [], addCue() {}, removeCue() {}})};
    // no text anywhere -> a waiting (not final) error with the specific reason
    const st = await eng.start({video, src: 'https://files.example/a.mkv', kind: 'file', lang: {src: 'auto', dst: 'he'}, textFallback: async () => null});
    ok(st.err && st.err.code === 'cors' && st.err.act === 'wait' && st.phase === 'error', 'no sound, no text: a specific error code (cors), waiting');
    ok(SE.codes && SE.codes('en').cors && SE.codes('ru').codec, 'engine exposes the code map for the player');
    // the guardian: 30 s later it tries again (open #2 fails), 60 s after that open #3 works -> switched on
    t += 31000; for (const f of tickFns.slice()) await f();
    await new Promise((r) => setTimeout(r, 5));
    t += 61000; for (const f of tickFns.slice()) await f();
    await new Promise((r) => setTimeout(r, 5));
    ok(opens >= 3 && eng.state().err === null && eng.state().phase !== 'error', 'guardian retried and switched the sound on silently');
    eng.stop();
    // text found before failing: the run goes on the text path
    let asked = 0;
    const af2 = Object.assign({}, AF, {open: async () => ({how: 'none', why: 'codec'})});
    const eng2 = SE.create({ai: {keys: () => ({any: true})}, af: af2, cache: {getTitle: async () => null}, lib: null, now: () => t, every: () => () => {}, VTTCue: function () {}});
    const st2 = await eng2.start({video, src: 'https://files.example/b.mkv', kind: 'file', lang: {src: 'auto', dst: 'he'},
      textFallback: async () => { asked++; return [{start: 1, end: 2, text: 'Привет'}]; }});
    ok(asked === 1 && !st2.err && eng2.state().kindText === true, 'sound unreadable -> subtitles found in another language are translated instead');
    eng2.stop();
  }
  console.log('t_ai_ios OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
