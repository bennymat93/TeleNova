'use strict';
// node src/qa/web/t_ai_matrix.js - 9.4.5 (owner 07/12: "subtitles complete and correct for EVERY link the player
// plays, every kind"): the AI pipeline end to end - REAL audiofetch.js + subengine.js, mocked network + mocked
// Gemini / Claude - for every source type the player plays. Per type: the hold starts (countdown > 0, not ready),
// the panel leaves 0%, cues reach the track in sync (error <= 200 ms against the known clip offsets), only subtitle
// text on the track, or - where the sound cannot be read in a browser - the text / app path makes the cues and the
// reason is said (never a silent 0%). Prints the matrix: type -> path -> time to first cue -> pass/fail.
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
globalThis.self = globalThis;
globalThis.location = {protocol: 'https:', href: 'https://site.example/web/'};
const AF = require(path.join(WEB, 'audiofetch.js'));
const ENGINE = require(path.join(WEB, 'subengine.js'));
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const later = (ms) => new Promise((r) => setTimeout(r, ms || 0));

// ---- fixtures: MP4 (AAC, 12 samples x 5 s = 60 s), MKV/AAC and WebM/Opus (10 s), HLS VOD + live (ADTS segments)
const be = (x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
const box = (t, ...kids) => { const body = [].concat(...kids); return [...be(body.length + 8), ...t.split('').map((c) => c.charCodeAt(0)), ...body]; };
const full = (t, ...kids) => box(t, [0, 0, 0, 0], ...kids);
const NS = 12, SZ = 300, offs = Array.from({length: NS}, (_, k) => 4096 + k * 1000);
const esds = full('esds', [0x03, 25, 0, 1, 0, 0x04, 17, 0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05, 2, 0x12, 0x10]);
const stbl = box('stbl', full('stsd', be(1), box('mp4a', new Array(28).fill(0), esds)), full('stts', be(1), be(NS), be(5000)),
  full('stsc', be(1), be(1), be(1), be(1)), full('stsz', be(0), be(NS), ...offs.map(() => be(SZ))), full('stco', be(NS), ...offs.map(be)));
const moov = new Uint8Array(box('moov', box('trak', box('mdia', full('mdhd', be(0), be(0), be(1000), be(NS * 5000), [0, 0, 0, 0]),
  full('hdlr', be(0), 'soun'.split('').map((c) => c.charCodeAt(0)), new Array(12).fill(0)), box('minf', stbl)))));
const MP4 = new Uint8Array(4 * 1048576);   // a real-sized head share (RD-safe: <= 60% of the file)
MP4.set([0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0], 0); MP4.set(moov, 16);
for (const o of offs) MP4.fill(0x21, o, o + SZ);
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
const MKV = mkvFile('A_AAC', [0x11, 0x90]);
const WEBM = mkvFile('A_OPUS', [79, 112, 117, 115, 72, 101, 97, 100, 1, 2, 0x38, 1, 0x80, 0xbb, 0, 0, 0, 0, 0], {frame: (c, k) => new Uint8Array([0xfc, c, k, 1, 2, 3])});
const adts = (k) => { const h = AF.adtsHeader(20, 2, 4, 2), f = new Uint8Array(27); f.set(h); f.fill(k, 7); return f; };
const vod = '#EXTM3U\n#EXT-X-TARGETDURATION:10\n' + Array.from({length: 6}, (_, i) => '#EXTINF:10,\ns' + i + '.aac\n').join('') + '#EXT-X-ENDLIST\n';
const live = '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:40\n' + Array.from({length: 5}, (_, i) => '#EXTINF:6,\nl' + i + '.aac\n').join('');
const MPD = new TextEncoder().encode('<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011"></MPD>');

const resp = (bytes, status, cr) => ({ok: status < 300, status, headers: {get: (k) => (k.toLowerCase() === 'content-range' ? cr : null)},
  text: async () => new TextDecoder().decode(bytes), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)});
function serve(u, init) {
  const name = u.split('?')[0].split('/').pop();
  if (/\.m3u8$/.test(name)) return resp(new TextEncoder().encode(/live/.test(u) ? live : vod), 200, null);
  if (/\.aac$/.test(name)) return resp(adts(1), 200, null);
  const file = /\.mkv$/.test(name) ? MKV : /\.webm$/.test(name) ? WEBM : /\.mpd$/.test(name) ? MPD : MP4;
  const h = (init && init.headers) || {};
  const m = /bytes=(\d+)-(\d*)/.exec(h.Range || h.range || '');
  const a = m ? Number(m[1]) : 0, b = m && m[2] !== '' ? Math.min(file.length - 1, Number(m[2])) : file.length - 1;
  return resp(file.slice(a, b + 1), m ? 206 : 200, 'bytes ' + a + '-' + b + '/' + file.length);
}
// the network: `cors` hosts refuse the page (the relay / PC / app get through)
let NET = {};
globalThis.fetch = async (u, init) => {
  u = String(u);
  if (NET.dead) throw new TypeError('Failed to fetch');
  if (/^https:\/\/relay\.test\//.test(u)) { NET.used = 'relay'; return serve(decodeURIComponent(/[?&]u=([^&]+)/.exec(u)[1]), init); }
  if (NET.cors && NET.cors.test(u)) throw new TypeError('Failed to fetch');
  if (/^http:/.test(u)) throw new TypeError('Mixed Content');
  return serve(u, init);
};
const relay = async (u) => 'https://relay.test/r?u=' + encodeURIComponent(u);

// ---- the mocked Gemini / Claude: a line at 1, 5, 9 ... s of every clip it hears; Claude-less (combined) answers
const heard = [];
const A = {keys: () => ({any: true, gemini: true, claude: false}), route: () => [], polishLines: async () => ({changed: {}}),
  translateRole: async (l) => ({lines: l.map((x) => 'שורה ' + x.replace(/\D/g, '')), level: 1, provider: 'claude', model: 'claude-mock'}),
  asr: async (audio) => {
    await later(30);
    const len = audio.fileUri ? (audio.to - audio.from) : (audio.dur || 10);
    const base = audio.fileUri ? audio.from : 0;   // a YouTube clip: answered in the video's clock
    heard.push({start: audio.start || 0, base, uri: !!audio.fileUri});
    const cues = [];
    for (let t = 1; t < len - 1; t += 4) cues.push({s: base + t, e: base + t + 2, text: 'line ' + t, t: 'שורה ' + t, sg: '?', tg: '?', c: 0.9});
    return {cues, lang: 'en', model: 'gemini-mock', provider: 'gemini'};
  }};
class Cue { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } }
const TEXT = Array.from({length: 20}, (_, i) => ({start: 2 + i * 3, end: 4 + i * 3, text: 'text ' + i}));

const ROWS = [
  ['Telegram (/tgstream, tgplay AI way)', {src: 'https://site.example/web/tgstream/0123456789abcdef', kind: 'file', tg: true}],
  ['Real-Debrid direct', {src: 'https://abc.download.real-debrid.com/d/X/Film.mp4', kind: 'file'}],
  ['Real-Debrid RD-safe relay', {src: 'https://abc.download.real-debrid.com/d/Y/Film.mp4', kind: 'file', cors: /real-debrid/}],
  ['direct HTTP mp4', {src: 'https://cdn.example.org/movie.mp4', kind: 'file'}],
  ['direct HTTP mkv', {src: 'https://cdn.example.org/movie.mkv', kind: 'file'}],
  ['direct HTTP webm', {src: 'https://cdn.example.org/movie.webm', kind: 'file'}],
  ['direct mp4, CORS -> relay', {src: 'https://nocors.example.org/movie.mp4', kind: 'file', cors: /nocors/}],
  ['HLS VOD (m3u8)', {src: 'https://vod.example/x/index.m3u8', kind: 'hls'}],
  ['DASH (mpd) -> text path', {src: 'https://dash.example/x/manifest.mpd', kind: 'file', text: true}],
  ['YouTube (ytUrl)', {src: 'https://www.youtube.com/embed/dQw4w9WgXcQ', kind: 'embed', ytUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'}],
  ['Dailymotion (embed -> text)', {src: 'https://www.dailymotion.com/embed/video/x8abcd', kind: 'embed', text: true}],
  ['Stremio add-on stream', {src: 'https://stremio-addon.example/stream/x.mp4', kind: 'file', cors: /stremio-addon/}],
  // 9.4.8 (owner 07/12: "AI translation must work on Stremio sources") - every kind of add-on stream the player plays
  ['Stremio: direct mp4 (CORS ok)', {src: 'https://cdn.addon.example/v/Film.2024.1080p.mp4', kind: 'file'}],
  ['Stremio: mkv, CORS blocked -> relay', {src: 'https://blocked.addon.example/v/Film.mkv', kind: 'file', cors: /blocked\.addon/}],
  ['Stremio: AllDebrid link -> RD-safe relay', {src: 'https://abc.alldebrid.com/dl/k/Film.mp4', kind: 'file', cors: /alldebrid/}],
  ['Stremio: Premiumize link direct', {src: 'https://dl.premiumize.me/x/Film.mp4', kind: 'file'}],
  ['Stremio: HLS m3u8', {src: 'https://hls.addon.example/x/master.m3u8', kind: 'hls'}],
  ['Stremio: proxyHeaders -> app reader', {src: 'https://hdr.addon.example/v/Film.mp4', kind: 'file', cors: /hdr\.addon/, native: true, norelay: true, headers: {Referer: 'https://hdr.addon.example/', 'User-Agent': 'TN'}}],
  ['Stremio: add-on subtitles (ru) -> text', {src: 'https://cdn.addon.example/v/Other.mp4', kind: 'file', text: true, preferText: true}],
  ['My sources: Jellyfin', {src: 'https://jf.example/Videos/1/stream.mp4?static=true', kind: 'file'}],
  ['My sources: Plex', {src: 'https://plex.example/library/parts/3/file.mkv', kind: 'file'}],
  ['live TV (m3u8)', {src: 'https://iptv.example/live/ch1/index.m3u8', kind: 'live'}],
  ['local / uploaded file (blob:)', {src: 'blob:https://site.example/5c1d-local', kind: 'file'}],
  ['torrent http:// in the app (native)', {src: 'http://127.0.0.1:8090/stream/t.mp4?link=x&play', kind: 'file', native: true}],
  ['torrent http:// in a browser -> text', {src: 'http://192.168.1.20:8090/stream/t.mp4?link=x&play', kind: 'file', text: true}],
];

(async () => {
  const table = [];
  for (const [name, row] of ROWS) {
    NET = {cors: row.cors || null, used: ''};
    heard.length = 0;
    globalThis.TNTgAiFetch = row.tg ? async (u, init) => { NET.used = 'tgai'; return serve('x.mp4', init); } : undefined;
    globalThis.TNNative = row.native ? {mediaRange: async (q) => { NET.used = 'native'; NET.hdr = q.headers; const r = serve('x.mp4', {headers: {Range: 'bytes=' + q.start + '-' + q.end}}); return new Uint8Array(await r.arrayBuffer()); }} : undefined;
    const tracks = [];
    const v = {currentTime: row.kind === 'live' ? 0 : 0, paused: true, ended: false, duration: row.kind === 'live' ? Infinity : 60, textTracks: tracks,
      addTextTrack(kind, label, lang) { const t = {kind, label, language: lang, mode: 'disabled', cues: [], addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }}; tracks.push(t); return t; }};
    const E = ENGINE.create({ai: A, af: AF, cache: null, lib: null, every: () => () => {}, VTTCue: Cue});
    const t0 = Date.now();
    const ctx = {video: v, src: row.src, kind: row.kind, relay: row.norelay ? false : relay, ytUrl: row.ytUrl, headers: row.headers || null, preferText: !!row.preferText, lang: {src: 'auto', dst: 'he'}, title: name, hold: {maxMs: 60000},
      textFallback: row.text ? async () => TEXT : undefined};
    const s0 = await E.start(ctx);
    const held = !s0.ready || s0.phase === 'preroll';
    let first = -1, pct = 0, st = s0;
    for (let i = 0; i < 120; i++) {
      E._tick(); await later(40);
      st = E.state(); pct = st.pct || 0;
      if (first < 0 && tracks.some((t) => t.cues.length)) first = Date.now() - t0;
      if (first >= 0 && pct > 0 && (st.ready || row.kind === 'live')) break;
    }
    const cues = tracks.reduce((a, t) => a.concat(t.cues), []);
    // sync: text cues at their own times; heard cues at clip start + 1 + 4k
    let err = 0;
    for (const c of cues) {
      if (row.text) { const m = TEXT.find((x) => Math.abs(x.start - c.startTime) < 1); err = Math.max(err, m ? Math.abs(m.start - c.startTime) : 9); continue; }
      // 11.2.1: overlapping clips (2 s overlap; a read starts on the container's sample / segment boundary, e.g.
      // 15 s for a 20 s unit) - the owning clip is the one whose grid (start + 1 + 4k) fits the cue; "the latest clip
      // that started before the cue" picked the wrong clip and reported 1-2 s of drift that the track did not have
      const off = heard.map((x) => (x.uri ? x.base : x.start)).filter((x) => x <= c.startTime - 0.99).map((h) => { const rel = c.startTime - h; return Math.abs(rel - (1 + 4 * Math.round((rel - 1) / 4))); });
      err = Math.max(err, off.length ? Math.min.apply(null, off) : 9);
    }
    // the overlap dedup: no line twice on the track (two clips heard the same 2 s)
    const ss = cues.map((c) => c.startTime).sort((a, b) => a - b);
    for (let i = 1; i < ss.length; i++) if (ss[i] - ss[i - 1] < 0.5) err = Math.max(err, 9);
    const how = st.kindText ? 'text' : (st.via || NET.used || (row.ytUrl ? 'yt (Gemini by URL)' : '?')) + (row.tg ? '/tgai' : '');
    const clean = cues.every((c) => /^שורה \d*$/.test(c.text));
    let pass = held && first >= 0 && pct > 0 && err <= 0.2 && clean && !(st.err && !cues.length);
    if (row.headers) pass = pass && !!NET.hdr && NET.hdr.Referer === row.headers.Referer;            // the add-on's headers reached the reader
    if (row.preferText) pass = pass && st.kindText && heard.length === 0;                            // text first: the sound was never heard
    if (/debrid|premiumize/.test(row.src) && row.cors) pass = pass && st.via === 'relay';
    table.push({name, how, first, pct, err: Math.round(err * 1000), pass});
    ok(pass, name + ': held ' + held + ', first cue ' + first + ' ms, ' + pct + '%, sync err ' + Math.round(err * 1000) + ' ms, clean ' + clean + (st.err ? ', err ' + st.err.code : ''));
    E.stop();
  }
  // ---- fallback: the sound cannot be read at all (every fetch / relay / app read fails) -> the text path makes the cues
  for (const [name, row] of ROWS) {
    if (row.text || row.ytUrl) continue;
    NET = {dead: true, used: ''}; heard.length = 0;
    globalThis.TNTgAiFetch = row.tg ? async () => { throw new TypeError('Failed to fetch'); } : undefined;
    globalThis.TNNative = row.native ? {mediaRange: async () => { throw new Error('native read failed'); }} : undefined;
    const tracks = [];
    const v = {currentTime: 0, paused: true, ended: false, duration: row.kind === 'live' ? Infinity : 60, textTracks: tracks,
      addTextTrack(kind, label, lang) { const t = {kind, label, language: lang, mode: 'disabled', cues: [], addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }}; tracks.push(t); return t; }};
    const E = ENGINE.create({ai: A, af: AF, cache: null, lib: null, every: () => () => {}, VTTCue: Cue});
    let st = {};
    try {
      await E.start({video: v, src: row.src, kind: row.kind, relay, lang: {src: 'auto', dst: 'he'}, title: name, hold: {maxMs: 60000}, textFallback: async () => TEXT});
      for (let i = 0; i < 120; i++) { E._tick(); await later(40); st = E.state(); if (tracks.some((t) => t.cues.length) && (st.pct || 0) > 0) break; }
    } catch (e) { st = {err: {code: 'throw ' + e.message}}; }
    const cues = tracks.reduce((a, t) => a.concat(t.cues), []);
    let err = 0; for (const c of cues) { const m = TEXT.find((x) => Math.abs(x.start - c.startTime) < 1); err = Math.max(err, m ? Math.abs(m.start - c.startTime) : 9); }
    const clean = cues.every((c) => /^שורה \d*$/.test(c.text));
    const pass = cues.length > 0 && (st.pct || 0) > 0 && err <= 0.2 && clean;
    table.push({name: name + ' [audio dead]', how: st.kindText ? 'text' : (st.via || '?'), first: cues.length ? 0 : -1, pct: st.pct || 0, err: Math.round(err * 1000), pass});
    ok(pass, name + ' [audio dead]: ' + cues.length + ' cues, ' + (st.pct || 0) + '%, sync ' + Math.round(err * 1000) + ' ms, clean ' + clean + (st.err ? ', err ' + (st.err.code || st.err) : '') + (st.msg ? ', msg ' + st.msg : '') + ', cue0 ' + (cues[0] ? JSON.stringify(cues[0].text) : '-'));
    E.stop();
  }
  // ---- 9.4.8: the Stremio row -> player path (sources.parseStream): subtitles + proxyHeaders ride along; a stream with
  // no playable url (externalUrl / infoHash only) is never opened in the player - its row says why (no 0% hang)
  {
    const SRC = require(path.join(WEB, 'sources.js'));
    const r1 = SRC.parseStream({url: 'https://cdn.addon.example/v/F.mp4', name: 'Addon', title: 'F.mp4', subtitles: [{id: '1', url: 'https://subs.example/1.srt', lang: 'rus'}, {id: '2', url: 'https://subs.example/2.srt', lang: 'heb'}],
      behaviorHints: {notWebReady: true, proxyHeaders: {request: {Referer: 'https://cdn.addon.example/'}}}}, 'Addon');
    ok(r1.subs && r1.subs.length === 2 && r1.subs[0].lang === 'ru' && r1.subs[1].lang === 'he' && typeof r1.subs[0].fetchVtt === 'function', 'Stremio row: add-on subtitles reach the player (ISO 639-2 -> he / ru)');
    ok(r1.headers && r1.headers.Referer === 'https://cdn.addon.example/' && r1.notWeb, 'Stremio row: proxyHeaders.request + notWebReady kept for the reader');
    const r2 = SRC.parseStream({externalUrl: 'https://addon.example/watch/1', name: 'Ext'}, 'Addon');
    const r3 = SRC.parseStream({infoHash: 'a'.repeat(40), name: 'Tor'}, 'Addon');
    ok(!r2.url && r2.ext && SRC.unplayable(r2, {}) === 'external', 'Stremio externalUrl-only: not opened in the player, the row says "external"');
    ok(!r3.url && r3.hash && r3.status === 'torrent', 'Stremio infoHash-only: a torrent row (Real-Debrid / P2P resolve it to a link first), never a 0% player');
    const fs = require('fs'), pl = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8'), sj = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
    // (V10 drives: a cloud-drive row may add its own "embed:" between tg and mime; subs and headers ride along as before)
    ok(/pl\.open\(\{url, tg: r\.tg, (?:embed: [^\n,]*, )?mime, subs: r\.subs, headers: r\.headers/.test(sj) && /headers: o\.headers \|\| null, preferText:/.test(pl), 'sources.js -> player.open -> aiCtx: subtitles, headers and text-first reach the engine');
    ok(/x\.lang && normL\(x\.lang\) === want\)\) return 'given'/.test(pl), 'a target-language add-on subtitle keeps the AI dormant (wantSubHere)');
  }
  console.log('\n type                                   | path            | 1st cue | pct  | sync  | result');
  for (const r of table) console.log(' ' + r.name.padEnd(38) + ' | ' + String(r.how).padEnd(15) + ' | ' + String(r.first).padStart(5) + 'ms | ' + String(r.pct).padStart(3) + '% | ' + String(r.err).padStart(3) + 'ms | ' + (r.pass ? 'PASS' : 'FAIL'));
  console.log(fails ? 'FAILED ' + fails + '/' + n : 'OK ' + n + ' checks');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('CRASH', e && e.stack || e); process.exit(1); });
