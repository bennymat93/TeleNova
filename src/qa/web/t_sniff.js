'use strict';
// node src/qa/web/t_sniff.js - 6.7.5: what the first bytes of a file say (sniff v2), what this device does with it
// (verdict, with the `web` flag), the version stamp in the link-test cache, and the meaning of probeUrl's `want`.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const S = require('../../../web/sources.js');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// ---------------------------------------------------------------- file heads
const buf = (len, parts) => { const b = new Uint8Array(len || 4096); for (const [at, v] of parts || []) { if (typeof v === 'string') for (let i = 0; i < v.length; i++) b[at + i] = v.charCodeAt(i) & 255; else v.forEach((x, i) => { b[at + i] = x; }); } return b; };
const filled = (len, fill, parts) => { const b = buf(len, []); b.fill(fill); for (const [at, v] of parts || []) { if (typeof v === 'string') for (let i = 0; i < v.length; i++) b[at + i] = v.charCodeAt(i) & 255; else v.forEach((x, i) => { b[at + i] = x; }); } return b; };
const ts = (step, off, lead) => { const b = filled(4096, 0x11, []); for (let p = lead + off; p < b.length; p += step) b[p] = 0x47; return b; };
const con = (b) => S.sniff(b).container;

eq(S.SNIFF_V, 2, 'the sniff version');
eq(S.sniff(new Uint8Array(4)), {v: 2, container: '', video: '', audio: [], subs: false, he: false}, 'too short: nothing, but stamped');
eq(S.sniff(null).v, 2, 'no bytes: stamped');
// the old ones
eq(S.sniff(buf(4096, [[0, [0x1a, 0x45, 0xdf, 0xa3]], [64, 'matroska V_MPEG4/ISO/AVC A_AAC S_TEXT/UTF8']])), {v: 2, container: 'mkv', video: 'h264', audio: ['aac'], subs: true, he: false}, 'mkv');
eq(con(buf(4096, [[0, [0x1a, 0x45, 0xdf, 0xa3]], [24, 'webm']])), 'webm');
eq(con(buf(4096, [[4, 'ftypisom']])), 'mp4');
eq(con(buf(4096, [[0, 'RIFF'], [8, 'AVI LIST']])), 'avi');
eq(con(buf(4096, [[0, 'FLV'], [3, [1, 5]]])), 'flv');
// 6.7.5: fragmented MP4 / QuickTime without ftyp
for (const box of ['styp', 'moof', 'sidx']) eq(con(buf(4096, [[4, box]])), 'mp4', box + ' = mp4');
for (const box of ['moov', 'mdat', 'wide', 'free', 'skip', 'pnot']) eq(con(buf(4096, [[4, box]])), 'mov', box + ' = mov');
eq(con(buf(4096, [[4, 'ftypqt  ']])), 'mov', 'ftyp with the QuickTime brand');
eq(S.sniff(buf(4096, [[4, 'ftypqt  '], [100, 'avc1....mp4a']])).video, 'h264', 'a mov still gives its codecs');
// MPEG-TS: aligned, with leading bytes, and the 192-byte BDAV form
eq(con(ts(188, 0, 0)), 'ts', 'TS from the first byte');
eq(con(ts(188, 0, 57)), 'ts', 'TS that starts in the middle of a packet');
eq(con(ts(188, 0, 187)), 'ts', 'TS with 187 leading bytes');
eq(con(ts(192, 4, 0)), 'm2ts', 'M2TS: sync at 4, 196, 388');
eq(con(ts(192, 4, 100)), 'm2ts', 'M2TS with leading bytes');
eq(con(filled(4096, 0x11, [[0, [0x47]], [188, [0x47]]])), '', 'two sync bytes are not enough');
eq(con(filled(300, 0x11, [[0, [0x47]], [188, [0x47]]])), '', 'a head too short for three packets');
// MPEG program / raw video, ASF, RealMedia, Ogg
eq(con(buf(4096, [[0, [0, 0, 1, 0xba]]])), 'mpegps');
eq(con(buf(4096, [[0, [0, 0, 1, 0xb3]]])), 'mpegvideo');
eq(con(buf(4096, [[0, [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11]]])), 'asf');
eq(con(buf(4096, [[0, '.RMF']])), 'rm');
eq(S.sniff(buf(4096, [[0, 'OggS'], [28, '\x80theora'], [200, 'OggS'], [228, '\x01vorbis']])), {v: 2, container: 'ogg', video: 'theora', audio: ['vorbis'], subs: false, he: false}, 'ogg with Theora + Vorbis');
eq(S.sniff(buf(4096, [[0, 'OggS'], [28, 'OpusHead']])), {v: 2, container: 'ogg', video: '', audio: ['opus'], subs: false, he: false}, 'ogg, sound only');
// sound files
eq(S.sniff(buf(4096, [[0, 'ID3'], [3, [4, 0]], [40, 'Opus avc1 A_AC3']])), {v: 2, container: 'mp3', video: '', audio: ['mp3'], subs: false, he: false}, 'mp3 with a tag: words of the tag are not codecs');
eq(S.sniff(buf(4096, [[0, [0xff, 0xfb, 0x90, 0x64]]])), {v: 2, container: 'mp3', video: '', audio: ['mp3'], subs: false, he: false}, 'mp3 frame sync');
eq(con(buf(4096, [[0, 'fLaC']])), 'flac');
eq(S.sniff(buf(4096, [[0, [0xff, 0xf1, 0x50, 0x80]]])).audio, ['aac'], 'ADTS');
eq(con(buf(4096, [[0, [0xff, 0xf9, 0x50, 0x80]]])), 'aac', 'ADTS, MPEG-2 id');
eq(S.sniff(buf(4096, [[0, 'RIFF'], [8, 'WAVEfmt ']])), {v: 2, container: 'wav', video: '', audio: [], subs: false, he: false}, 'wav');
eq(con(buf(4096, [[0, 'hello world, not a media file']])), '', 'not recognised');
// an AVI's codec tag
eq(S.sniff(buf(4096, [[0, 'RIFF'], [8, 'AVI LIST'], [112, 'vidsXVID'], [300, '.mp3']])).video, 'mpeg4', 'XviD inside an AVI');

// ---------------------------------------------------------------- verdict
const none = () => false, all = () => true;
const chrome = (m) => /avc1|mp4a|matroska|vp9|webm|opus|vorbis|flac/.test(m);
const firefox = (m) => /avc1|mp4a|webm|vp9|opus|vorbis|flac|video\/ogg/.test(m);
const sn = (container, video, audio) => ({v: 2, container, video: video || '', audio: audio || [], subs: false, he: false});
const V = (s, can) => S.verdict(s, can);
eq(V(null, all), {play: 'maybe', why: '', web: true}, 'nothing read');
eq(V(sn(''), all), {play: 'maybe', why: '', web: true}, 'not recognised');
eq(V(sn('mp4', 'h264', ['aac']), chrome), {play: 'yes', why: '', web: true});
eq(V(sn('mov', 'h264', ['aac']), chrome), {play: 'yes', why: '', web: true}, 'mov is judged as mp4');
eq(V(sn('mov', 'hevc', ['aac']), chrome), {play: 'no', why: 'video', web: true}, 'mov with HEVC where it does not play');
eq(V(sn('mkv', 'h264', ['aac']), chrome), {play: 'maybe', why: '', web: true});
eq(V(sn('mkv', 'h264', ['aac']), none), {play: 'no', why: 'container', web: true}, 'mkv where the browser takes no Matroska (Safari)');
eq(V(sn('mkv', 'hevc', ['eac3']), chrome), {play: 'no', why: 'video', web: true});
eq(V(sn('mkv', 'h264', ['ac3', 'dts']), chrome), {play: 'no', why: 'audio', web: true});
eq(V(sn('mkv', 'h264', ['ac3', 'aac']), chrome), {play: 'maybe', why: '', web: true}, 'one playable sound track is enough');
eq(V(sn('mp4', 'mpeg4', ['mp3']), all), {play: 'no', why: 'video', web: true});
for (const c of ['avi', 'flv', 'ts', 'm2ts', 'mpegps']) eq(V(sn(c, 'h264', ['aac']), all), {play: 'no', why: 'container', web: true}, c + ': the engine plays it');
for (const c of ['asf', 'rm', 'mpegvideo']) eq(V(sn(c), all), {play: 'no', why: 'container', web: false}, c + ': nothing in a browser plays it');
for (const c of ['mp3', 'flac', 'aac', 'wav']) eq(V(sn(c, '', []), none), {play: 'yes', why: '', web: true}, c + ': native');
eq(V(sn('ogg', '', ['vorbis']), none), {play: 'yes', why: '', web: true}, 'ogg sound: native');
eq(V(sn('ogg', 'theora', ['vorbis']), firefox), {play: 'yes', why: '', web: true}, 'ogg video where the browser plays it');
eq(V(sn('ogg', 'theora', ['vorbis']), chrome), {play: 'no', why: 'container', web: true}, 'ogg video elsewhere: the engine');
eq(V(sn('mkv', 'h264', ['aac']), () => { throw new Error('x'); }).play, 'no', 'a canPlayType that throws reads as "no"');
eq(V({container: 'mp4', video: 'h264'}, chrome), {play: 'yes', why: '', web: true}, 'a sniff without an audio list');

// ---------------------------------------------------------------- what the player is handed (S2): {ok, sniff, verdict, at}
{
  const p = S.probeOut({ok: true, mbit: 12, sniff: sn('mkv', 'hevc', ['ac3']), verdict: {play: 'yes', why: ''}, at: 77}, chrome);
  eq(p, {ok: true, sniff: sn('mkv', 'hevc', ['ac3']), verdict: {play: 'no', why: 'video', web: true}, at: 77, mbit: 12}, 'the verdict is worked out from the sniff, not taken from the stored one');
  eq(S.probeOut(null), null);
  eq(S.probeOut({ok: null}), {ok: null, sniff: null, verdict: null, at: 0, mbit: 0}, 'no CORS: nothing read');
  eq(S.probeOut({ok: true, sniff: {container: 'ts', video: '', audio: []}}, chrome).sniff, null, 'a sniff without the v2 stamp is not handed on');
  eq(S.preOutcome({ok: true}), {state: 'good'});
  eq(S.preOutcome({ok: false, status: 0, why: 'placeholder'}), {state: 'bad', why: 'placeholder'});
  eq(S.preOutcome({ok: false, status: 0, why: 'tiny'}), {state: 'bad', why: 'tiny'});
  eq([404, 410, 451].map((st) => S.preOutcome({ok: false, status: st}).state), ['bad', 'bad', 'bad'], 'gone');
  eq([403, 429, 500, 503, 0].map((st) => S.preOutcome({ok: false, status: st}).state), ['unknown', 'unknown', 'unknown', 'unknown', 'unknown'], 'a refusal that may be about this page is not "dead"');
  eq([S.preOutcome({ok: null}).state, S.preOutcome(null).state], ['unknown', 'unknown']);
}

// ---------------------------------------------------------------- the link-test cache: v2 only, no stored verdict
{
  const mem = {};
  let now = 1000000;
  const store = {get: (k, d) => (k in mem ? JSON.parse(JSON.stringify(mem[k])) : d), put: (k, v) => { mem[k] = JSON.parse(JSON.stringify(v)); }};
  const lc = S.linkCache(store, () => now);
  lc.put('u:a', {ok: true, mbit: 9, sniff: sn('mkv', 'h264', ['aac']), verdict: {play: 'maybe', why: '', web: true}, at: now});
  ok(!('verdict' in mem.src_linktest['u:a'].p), 'the verdict is not written to storage');
  eq(mem.src_linktest['u:a'].p.sniff.v, 2, 'the sniff is stored with its version');
  const got = lc.get('u:a');
  eq([got.ok, got.mbit, got.sniff.container, got.at, 'verdict' in got], [true, 9, 'mkv', now, false], 'a kept test: no verdict, with the time it was made');
  // what 6.7.4 wrote: a sniff without a version, and its verdict
  mem.src_linktest['u:old'] = {t: now, p: {ok: true, mbit: 5, status: 0, sniff: {container: 'ts', video: '', audio: [], subs: false, he: false}, verdict: {play: 'no', why: 'container'}}};
  mem.src_linktest['u:dead'] = {t: now, p: {ok: false, mbit: 0, status: 404, sniff: null, verdict: null}};
  mem.src_linktest['u:v2old'] = {t: now, p: {ok: true, mbit: 5, status: 0, sniff: sn('mp4', 'h264', ['aac']), verdict: {play: 'no', why: 'video'}}};
  const lc2 = S.linkCache(store, () => now);
  eq(lc2.get('u:old'), null, 'a cached v1 sniff is ignored (the link is tested again)');
  eq(lc2.get('u:dead').ok, false, 'a result without a sniff (a dead link) is still trusted');
  ok(!('verdict' in lc2.get('u:v2old')), 'a verdict found in storage is never handed out');
  eq(lc2.get('u:v2old').at, now, 'an entry without its own time takes the time it was stored');
  now += S.LINK_FAIL_MS + 1;
  eq(lc2.get('u:dead'), null, 'a failure is forgotten after 20 minutes');
  ok(lc2.get('u:a'), 'a working link is kept 6 hours');
}

// ---------------------------------------------------------------- probeUrl: `want` is the promised SIZE (the stand-in check)
// the page part of sources.js runs here against a small fake page
function page(fetchFn) {
  const store = {}, cfg = {}, providers = {};
  const TN = {
    i18n: {add() {}}, t: (k) => k, esc: (s) => String(s), lang: () => 'en',
    get: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), put: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
    settings: {get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; }},
    registerProvider(name, impl) { providers[name] = impl; }, provider: async (name) => providers[name] || null, providers: async () => [],
    addTitleAction() {}, addHistoryHandler() {}, hasTmdbKey: () => false, modal() {}, button: () => ({}),
  };
  const sb = {TN, fetch: fetchFn, AbortController, setTimeout, clearTimeout, URL, URLSearchParams, Promise, Date, console,
    document: {createElement: () => ({canPlayType: (m) => (/avc1|mp4a|matroska|vp9|webm/.test(m) ? 'probably' : '')}), getElementById: () => null},
    navigator: {onLine: true, userAgent: 'node'}, WebAssembly};
  sb.self = sb;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'sources.js'), 'utf8'), sb, {filename: 'sources.js'});
  return {SRC: providers.sources, store, sb};
}
const resp = (o) => ({ok: o.status >= 200 && o.status < 300, status: o.status, url: o.url, headers: {get: (h) => (o.headers || {})[h.toLowerCase()] || null}, body: null,
  arrayBuffer: async () => (o.bytes || new Uint8Array(0)).buffer});
(async () => {
  const asked = [];
  const mkvHead = buf(4096, [[0, [0x1a, 0x45, 0xdf, 0xa3]], [64, 'matroska V_MPEG4/ISO/AVC A_AAC']]);
  const net = (url, o) => {
    asked.push({url, range: o && o.headers && o.headers.Range, mode: o && o.mode});
    if (/nocors/.test(url)) return o && o.mode === 'no-cors' ? Promise.resolve(resp({status: 0, url})) : Promise.reject(new TypeError('cors'));
    if (/gone/.test(url)) return Promise.resolve(resp({status: 404, url}));
    // an add-on that answers a dead link with its own short video: 3 MB where 2 GB were promised
    if (/small/.test(url)) return Promise.resolve(resp({status: 206, url, headers: {'content-range': 'bytes 0-131071/3000000'}, bytes: mkvHead}));
    return Promise.resolve(resp({status: 206, url, headers: {'content-range': 'bytes 0-131071/2147483648'}, bytes: mkvHead}));
  };
  const {SRC} = page(net);
  ok(SRC && typeof SRC.probeUrl === 'function', 'the page part of sources.js loads against the fake page');
  const t0 = Date.now();
  const a = await SRC.probeUrl('https://cdn.example/film.mkv', null, 2147483648);
  eq([a.ok, a.sniff.v, a.sniff.container, a.verdict.play, a.verdict.web], [true, 2, 'mkv', 'maybe', true], 'a good link: sniff v2 and its verdict');
  ok(a.at >= t0 && a.at <= Date.now(), 'the result says when it was made (at)');
  eq(asked[0].range, 'bytes=0-131071', 'the first 128 KB are asked for');
  for (const want of [-1, 0, 65536, 2147483648, undefined]) {
    asked.length = 0;
    await SRC.probeUrl('https://cdn.example/film.mkv', null, want);
    eq(asked[0].range, 'bytes=0-131071', 'want = ' + want + ' never changes how much is read');
  }
  eq((await SRC.probeUrl('https://addon.example/small.mkv', null, 2147483648)).why, 'tiny', 'want = the promised size: 3 MB where 2 GB were promised is a stand-in');
  const noCheck = await SRC.probeUrl('https://addon.example/small.mkv', null, -1);
  eq([noCheck.ok, noCheck.why], [true, undefined], 'want = -1: no stand-in check at all');
  eq((await SRC.probeUrl('https://addon.example/small.mkv', null, 65536)).ok, true, 'want = 65536 is a promised size of 64 KB (nothing is "tiny" against it), not a byte count');
  const gone = await SRC.probeUrl('https://cdn.example/gone.mkv', null, -1);
  eq([gone.ok, gone.status], [false, 404]);
  const nc = await SRC.probeUrl('https://cdn.example/nocors.mkv', null, -1);
  ok(nc.ok === null && nc.at > 0, 'no CORS: not known, stamped');
  console.log('t_sniff OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
