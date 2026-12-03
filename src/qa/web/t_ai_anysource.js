'use strict';
// node src/qa/web/t_ai_anysource.js - 8.0.1 (owner rule 03/12): AI subtitles for EVERY video from EVERY source.
// A registry check: every source kind the code knows (sources.js STATUS_RANK, mysources.js TYPES/KINDS, torrent/P2P,
// Telegram, YouTube, Dailymotion, IPTV/live) is mapped to a playback context, and web/audiofetch.js's single reader
// chain must open each one through at least one path with mocked fetch (direct, the PC proxy, the RD-safe relay, the
// relay, the app's native reader, YouTube by URL) - or, for an embed with no readable sound, plan the text path.
// A kind added later is picked up from the source files and checked with a generic sample.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
const AF = require(path.join(WEB, 'audiofetch.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok', n, m); };

// ---- the registry, read from the code itself
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf-8');
const arr = (text, name) => { const m = new RegExp('const ' + name + '\\s*=\\s*\\[([^\\]]*)\\]').exec(text); return m ? (m[1].match(/'([\w-]+)'/g) || []).map((x) => x.slice(1, -1)) : []; };
const objKeys = (text, name) => { const m = new RegExp('const ' + name + '\\s*=\\s*\\{([^}]*)\\}').exec(text); return m ? (m[1].match(/(\w+)\s*:/g) || []).map((x) => x.replace(/\s*:$/, '')) : []; };
const MS = src('mysources.js'), SR = src('sources.js');
const registry = [].concat(
  objKeys(SR, 'STATUS_RANK').map((k) => 'status:' + k),
  arr(MS, 'TYPES').map((k) => 'mysrc:' + k),
  arr(MS, 'KINDS').map((k) => 'mykind:' + k),
  ['player:telegram', 'player:youtube', 'player:dailymotion', 'player:iptv', 'player:live', 'player:torrent', 'player:p2p', 'player:file', 'player:hls']);
ok(registry.filter((k) => k.indexOf('status:') === 0).length >= 8 && registry.filter((k) => k.indexOf('mysrc:') === 0).length >= 10, 'source registry read from sources.js / mysources.js (' + registry.length + ' kinds)');

// ---- a playable MP4 (one AAC track) and an HLS VOD with packed AAC segments
const be = (x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
const box = (t, ...kids) => { const body = [].concat(...kids); return [...be(body.length + 8), ...t.split('').map((c) => c.charCodeAt(0)), ...body]; };
const full = (t, ...kids) => box(t, [0, 0, 0, 0], ...kids);
const offs = [1000, 1100, 1200, 600000, 600100, 600200], N = offs.length, SZ = 100;
const esds = full('esds', [0x03, 25, 0, 1, 0, 0x04, 17, 0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05, 2, 0x12, 0x10]);
const stbl = box('stbl', full('stsd', be(1), box('mp4a', new Array(28).fill(0), esds)), full('stts', be(1), be(N), be(1024)),
  full('stsc', be(1), be(1), be(1), be(1)), full('stsz', be(0), be(N), ...offs.map(() => be(SZ))), full('stco', be(N), ...offs.map(be)));
const moov = new Uint8Array(box('moov', box('trak', box('mdia', full('mdhd', be(0), be(0), be(48000), be(N * 1024), [0, 0, 0, 0]),
  full('hdlr', be(0), 'soun'.split('').map((c) => c.charCodeAt(0)), new Array(12).fill(0)), box('minf', stbl)))));
const MP4 = new Uint8Array(700000);
MP4.set([0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0], 0); MP4.set(moov, 16);
const adts = (k) => { const h = AF.adtsHeader(20, 2, 4, 2), f = new Uint8Array(27); f.set(h); f.fill(k, 7); return f; };
const HLS = {'index.m3u8': '#EXTM3U\n#EXTINF:10,\ns1.aac\n#EXTINF:10,\ns2.aac\n#EXT-X-ENDLIST\n', 's1.aac': adts(1), 's2.aac': adts(2)};
const LIVE = {'index.m3u8': '#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:7\n#EXTINF:6,\ns1.aac\n#EXTINF:6,\ns2.aac\n', 's1.aac': adts(1), 's2.aac': adts(2)};

const resp = (bytes, status, cr) => ({ok: status < 300, status, headers: {get: (k) => (k.toLowerCase() === 'content-range' ? cr : null)},
  text: async () => new TextDecoder().decode(bytes), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)});
const rangeOf = (init) => { const h = (init && init.headers) || {}; const m = /bytes=(\d+)-(\d+)/.exec(h.Range || h.range || ''); return m ? [Number(m[1]), Number(m[2])] : null; };
// what the origin serves for a media URL
function serve(u, init) {
  const name = u.split('?')[0].split('/').pop();
  const pack = /live/.test(u) ? LIVE : /\.m3u8|\.aac/.test(u) ? HLS : null;
  if (pack) { const v = pack[name]; if (v == null) return resp(new Uint8Array(0), 404, null); const b = typeof v === 'string' ? new TextEncoder().encode(v) : v; return resp(b, 200, null); }
  const rg = rangeOf(init) || [0, MP4.length - 1], a = rg[0], b = Math.min(MP4.length - 1, rg[1]);
  return resp(MP4.slice(a, b + 1), 206, 'bytes ' + a + '-' + b + '/' + MP4.length);
}
// a world: which ways are open. Relay / PC URLs carry the real one in ?u=
function world(o) {
  const log = {relay: [], pc: [], native: [], direct: 0, inflightRd: 0, maxInflightRd: 0, maxRd: 0};
  const fetch = async (u, init) => {
    const inner = /[?&]u=([^&]+)/.exec(u), real = inner ? decodeURIComponent(inner[1]) : u;
    if (/^https:\/\/relay\.test\//.test(u)) {
      if (!o.relay) throw new TypeError('Failed to fetch');
      log.relay.push(real);
      if (AF.isDebrid(real)) {
        const rg = rangeOf(init); log.maxRd = Math.max(log.maxRd, rg ? rg[1] - rg[0] + 1 : Infinity);
        log.inflightRd++; log.maxInflightRd = Math.max(log.maxInflightRd, log.inflightRd);
        await new Promise((r) => setTimeout(r, 1)); log.inflightRd--;
      }
      return serve(real, init);
    }
    if (/^https:\/\/pc\.test\//.test(u)) { if (!o.pc) throw new TypeError('Failed to fetch'); log.pc.push(real); return serve(real, init); }
    if (o.direct) { log.direct++; return serve(u, init); }
    throw new TypeError('Failed to fetch');
  };
  const deps = {fetch, relay: async (u) => 'https://relay.test/arelay/t?u=' + encodeURIComponent(u), pc: o.pc ? {url: 'https://pc.test', token: 'x'} : null,
    native: o.native ? async (q) => { log.native.push(q.url); const r = serve(q.url, {headers: {Range: 'bytes=' + q.start + '-' + q.end}}); return new Uint8Array(await r.arrayBuffer()); } : null};
  return {deps, log};
}
// every kind -> the playback context the player would pass (URL / kind / mime only)
const RDURL = 'https://abc123.download.real-debrid.com/d/ABCDEF/Film.2024.mp4';
const SAMPLE = {
  'status:tg': {src: 'https://bennymat93.github.io/TeleNova/tgstream/55/v.mp4', kind: 'file'},
  'status:cached': {src: RDURL, kind: 'file'}, 'status:rd': {src: RDURL, kind: 'file'},
  'status:direct': {src: 'https://cdn.example.org/movie.mp4', kind: 'file'},
  'status:yt': {src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', kind: 'embed'},
  'status:dm': {src: 'https://www.dailymotion.com/video/x8abcd', kind: 'embed', text: true},
  'status:p2p': {src: 'http://127.0.0.1:8090/stream/movie.mp4?link=abc&index=1&play', kind: 'file'},
  'status:torrent': {src: 'http://192.168.1.20:8090/stream/x.mp4?link=abc&play', kind: 'file'},
  'status:torrent_bad': {src: 'http://192.168.1.20:8090/stream/y.mp4?link=abc&play', kind: 'file'},
  'status:external': {src: 'https://files.host.example/a.mp4', kind: 'file'},
  'mysrc:stremio': {src: 'https://stremio-addon.example/stream/x.mp4', kind: 'file'},
  'mysrc:m3u': {src: 'https://iptv.example/live/ch1/index.m3u8', kind: 'live', mime: 'application/vnd.apple.mpegurl'},
  'mysrc:xtream': {src: 'https://xt.example/live/u/p/1/index.m3u8', kind: 'live'},
  'mysrc:xmltv': {src: 'https://iptv.example/live/ch2/index.m3u8', kind: 'live'},
  'mysrc:tg': {src: 'https://bennymat93.github.io/TeleNova/tgstream/77/v.mp4', kind: 'file'},
  'mysrc:radio': {src: 'https://radio.example/stream/index.m3u8', kind: 'live'},
  'mysrc:direct': {src: 'https://my.nas.example/films/a.mp4', kind: 'file'},
  'mysrc:dir': {src: 'https://my.nas.example/dir/b.mp4', kind: 'file'},
  'mysrc:rss': {src: 'https://pod.example/ep1.mp4', kind: 'file'},
  'mysrc:json_catalog': {src: 'https://cat.example/v/c.mp4', kind: 'file'},
  'mysrc:json_list': {src: 'https://list.example/v/d.mp4', kind: 'file'},
  'mysrc:list': {src: 'https://list.example/v/e.mp4', kind: 'file'},
  'mysrc:jellyfin': {src: 'https://jf.example/Videos/1/stream.mp4?static=true', kind: 'file'},
  'mysrc:emby': {src: 'https://emby.example/Videos/2/stream.mp4?static=true', kind: 'file'},
  'mysrc:plex': {src: 'https://plex.example/library/parts/3/file.mp4', kind: 'file'},
  'mykind:live': {src: 'https://iptv.example/live/ch3/index.m3u8', kind: 'live'},
  'mykind:radio': {src: 'https://radio.example/r2/index.m3u8', kind: 'hls'},
  'player:telegram': {src: 'https://bennymat93.github.io/TeleNova/tgstream/9/v.mp4', kind: 'file'},
  'player:youtube': {src: 'https://youtu.be/dQw4w9WgXcQ', kind: 'embed'},
  'player:dailymotion': {src: 'https://dai.ly/x8abcd', kind: 'embed', text: true},
  'player:iptv': {src: 'https://iptv.example/live/ch9/index.m3u8', kind: 'live'},
  'player:live': {src: 'https://live.example/x/index.m3u8', kind: 'live'},
  'player:torrent': {src: 'http://127.0.0.1:8090/stream/t.mp4?link=x&play', kind: 'file'},
  'player:p2p': {src: 'https://p2p.example/stream/t.mp4', kind: 'file'},
  'player:file': {src: 'https://files.example/a.mp4', kind: 'file'},
  'player:hls': {src: 'https://vod.example/x/index.m3u8', kind: 'hls'},
};
const GENERIC = {src: 'https://new-source.example/v/clip.mp4', kind: 'file'};

(async () => {
  globalThis.location = {protocol: 'https:'};   // the site is https: an http link is read only by the app
  const opened = (r) => r && r.how && r.how !== 'none';
  for (const k of registry) {
    const ctx = SAMPLE[k] || GENERIC;
    if (!SAMPLE[k]) console.log('   (new kind ' + k + ': checked with the generic sample)');
    const paths = AF.plan(ctx, {native: true});
    if (ctx.text) {   // an embed with no readable sound: the text path, then the retry
      const r = await AF.open(ctx, world({direct: true}).deps);
      ok(r.how === 'none' && r.why === 'embed' && paths.indexOf('text') >= 0, k + ': embed -> text path planned');
      continue;
    }
    const works = [];
    for (const [name, o] of [['direct', {direct: true}], ['pc', {pc: true, relay: true}], ['relay', {relay: true}], ['native', {native: true}]]) {
      const w = world(o);
      const r = await AF.open(Object.assign({}, ctx), w.deps);
      if (opened(r)) {
        works.push(r.via || name);
        if (r.read) { const got = await r.read(0, 20); assert.ok(got && (got.bytes || got.fileUri), k + ' via ' + name + ': read returns sound'); }
        if (AF.isDebrid(ctx.src) && w.log.relay.length) assert.ok(w.log.maxRd <= AF.RD.MAX && w.log.maxInflightRd <= 1, k + ': RD-safe (<= 2 MB, one at a time)');
      }
    }
    ok(works.length > 0, k + ': ' + (works.join(', ') || 'NO PATH') + '  [plan ' + paths.join('>') + ']');
  }
  // ---- the chain order
  {
    let w = world({pc: true, relay: true});
    let r = await AF.open({src: RDURL, kind: 'file'}, w.deps);
    ok(r.via === 'pc' && w.log.pc.length > 0 && w.log.relay.length === 0, 'Real-Debrid: the PC server first when it answers');
    w = world({relay: true});
    r = await AF.open({src: RDURL, kind: 'file'}, w.deps);
    ok(r.via === 'relay' && r.safe === 'rd' && w.log.maxRd <= AF.RD.MAX, 'Real-Debrid without the PC: the Worker relay in RD-safe mode');
    w = world({});
    r = await AF.open({src: RDURL, kind: 'file'}, w.deps);
    ok(r.how === 'none' && r.relay === 'debrid' && r.tried.join() === 'direct,rdrelay', 'Real-Debrid with no way: honest "debrid" reason, tried listed');
    w = world({relay: true});
    r = await AF.open({src: 'https://cdn.example.org/m.mp4', kind: 'file'}, w.deps);
    ok(r.via === 'relay' && w.log.pc.length === 0, 'a normal host: the relay, the PC is never asked');
    w = world({native: true});
    r = await AF.open({src: 'http://192.168.1.20:8090/stream/x.mp4', kind: 'file'}, w.deps);
    ok(r.via === 'native' && w.log.direct === 0, 'http inside the https site: only the app\'s native reader');
    r = await AF.open({src: 'http://192.168.1.20:8090/stream/x.mp4', kind: 'file'}, world({}).deps);
    ok(r.how === 'none' && r.why === 'mixed', 'http in a plain browser: "mixed" (the text path / retry follow)');
    r = await AF.open({src: 'https://www.youtube.com/embed/dQw4w9WgXcQ', kind: 'embed'}, world({}).deps);
    const yc = await r.read(5, 15);
    ok(r.how === 'yt' && yc.fileUri === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube: Gemini by URL, no bytes through the page');
    ok(AF.plan({src: RDURL}).join() === 'direct,pc,rdrelay,text,retry' && AF.plan({src: 'https://a.example/x.mp4'}).join() === 'direct,relay,text,retry', 'plan() lists the chain');
  }
  // ---- RD-safe chunking: a 5 MB range becomes 3 sequential requests of <= 2 MB
  {
    const asked = []; let inflight = 0, most = 0;
    const big = new Uint8Array(12 * 1048576);
    const f = async (u, init) => { const rg = rangeOf(init); asked.push(rg); inflight++; most = Math.max(most, inflight); await new Promise((r) => setTimeout(r, 2)); inflight--;
      return resp(big.slice(rg[0], rg[1] + 1), 206, 'bytes ' + rg[0] + '-' + rg[1] + '/' + big.length); };
    const cf = AF._chunked(f, {max: AF.RD.MAX, cap: AF.RD.CAP, key: 't1', lane: 'rdtest'});
    const [r1, r2] = await Promise.all([cf('https://x.rdeb.io/a', {headers: {Range: 'bytes=0-5242879'}}), cf('https://x.rdeb.io/a', {headers: {Range: 'bytes=0-99'}})]);
    ok((await r1.arrayBuffer()).byteLength === 5242880 && (await r2.arrayBuffer()).byteLength === 100, 'chunked: the whole range comes back');
    ok(asked.filter((x) => x[1] - x[0] + 1 > AF.RD.MAX).length === 0 && most === 1 && asked.length === 4, 'chunked: pieces <= 2 MB, never two at once');
    let capped = false;
    const cf2 = AF._chunked(f, {max: AF.RD.MAX, cap: 3 * 1048576, key: 't2', lane: 'rdtest'});
    try { await cf2('https://x.rdeb.io/a', {headers: {Range: 'bytes=0-5242879'}}); } catch (e) { capped = e.why === 'rdcap'; }
    ok(capped, 'chunked: the per-title cap stops reading (never the whole file)');
  }
  // ---- the 800 ms rule: a slow PC never holds the chain
  {
    const saved = globalThis.fetch, t0 = Date.now();
    globalThis.fetch = (u) => /\/health$/.test(u) ? new Promise(() => {}) : Promise.reject(new TypeError('x'));
    globalThis.TNSubs = {_internal: {srvUrl: () => 'https://pc.slow.example'}};
    const r = await AF.open({src: RDURL, kind: 'file'}, {fetch: async () => { throw new TypeError('x'); }, relay: null});
    ok(r.how === 'none' && Date.now() - t0 < 1500 && r.tried.indexOf('pc') < 0, 'PC /health slower than 800 ms: skipped, not awaited');
    globalThis.fetch = saved; delete globalThis.TNSubs;
  }
  console.log('t_ai_anysource OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
