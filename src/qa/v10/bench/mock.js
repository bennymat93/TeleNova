'use strict';
// V10 link benchmark: ONE local mock server (127.0.0.1, Node stdlib only) that plays every remote side of a start.
// Nothing here talks to the internet and no account is needed. Every latency / failure is a setting (POST /_ctl).
//
//   /rest/1.0/*      Real-Debrid REST as documented at https://api.real-debrid.com/ (read 2026-12-08):
//                    GET /torrents, POST /torrents/addMagnet (201 {id, uri}), GET /torrents/info/{id}, POST
//                    /torrents/selectFiles/{id} (204), DELETE /torrents/delete/{id} (204), POST /unrestrict/link, GET /user.
//                    Status values: magnet_error, magnet_conversion, waiting_files_selection, queued, downloading,
//                    downloaded, error, virus, compressing, uploading, dead. Errors: JSON {error, error_code} with
//                    401 (8 bad_token), 403 (9 permission_denied, 35 infringing_file), 429 (34 too_many_requests),
//                    503 (24 unavailable_file). The documented limit of 250 requests a minute is counted for real.
//                    /torrents/instantAvailability is NOT in the documentation any more: here it answers 403 with
//                    error_code 37 (disabled_endpoint) so a caller that still used it would be seen at once.
//   /addon/*         a Stremio add-on: manifest.json, stream/{type}/{id}.json, resolve/realdebrid/... (302 to the file,
//                    or to a stand-in video /addon/videos/failed_*.mp4)
//   /ts/*            a TorrServer (MatriX API as web/torrent.js and torengine.py call it): echo, POST torrents
//                    {action: add|get|drop|rem}, stream?link&index&stat, stream/<name>?link&index&play
//   /tg/part         a Telegram-like part source: ?offset&limit (512 KB parts, as web/tgplay.js reads them)
//   /tg/info         the message of that file ({size}), one round trip of tg.partMs (the full-page run)
//   /media/<file>    plain files with Range requests (the generated clips), slow first byte / status on demand
//   /frame.html      the page of the optional browser probe (a bare <video> + the repo's web/perf.js)
//   /_ctl            GET = {cfg, stats, left}; POST = merge a scenario into cfg and clear the state. left = the torrents
//                    still in the mock account that the scenario did not own beforehand ([{id, hash}]): the "orphans"
//                    column is left minus the ids the app says it keeps on purpose
//   V10 P0:
//   /hls/live.m3u8   a live HLS list (3 segments in the window, no ENDLIST, slides with the clock) + /hls/<seg>.ts
//   /mysrc/list.m3u  a viewer's own M3U list; /mysrc/jf/Videos/<id>/stream.mp4?api_key=<key> a Jellyfin-style file
//                    (401 without the key the scenario set)
//   /ia/metadata/<id>, /ia/download/<id>/<file>   an Internet-Archive-like item: the metadata hop, then the file
//   /web/*           the repository's web/ folder as it is (the full-page run: the real app, its service worker);
//                    start({web: {'tg.js': '<script text>'}}) serves that text in place of one file (the Telegram stand-in)
//   cfg.media.byHash {<info hash>: {status, firstByteMs}}  one resolved link behaves differently from the others
//   cfg.rd.dieOnDelete   a download address answers 404 once its torrent was deleted (two_clients_sweep)
//
// As a module: const m = await require('./mock.js').start({media: dir});  m.base, m.set(cfg), m.stats(), m.close()
// As a program: node mock.js --media <dir> [--port 0]     prints  PORT=<n>  and serves until it is killed.
const http = require('http');
const fs = require('fs');
const path = require('path');

const MB = 1048576;
const DEFAULTS = () => ({
  rd: {mode: 'cached', latency: 60, convPolls: 1, deadAfterMs: 4000, limit: 250, owned: false, token: '', seeders: 12,
    files: [{path: '/Bench.Film.2024.1080p.mkv', bytes: 2400 * MB}]},
  addon: {latency: 150, resolve: 'media', resolveMs: 120},
  ts: {latency: 15, metaMs: 700, peers: 14, seeds: 9, pieceMs: 900, dead: false, cold: false,
    files: [{path: 'Bench.Film.2024.1080p.mkv', length: 2400 * MB}]},
  tg: {partMs: 110, firstMs: 0, flood: 0},
  media: {firstByteMs: 25, status: 200, file: 'clip.mp4'},
  hls: {latency: 40, segMs: 60, window: 3, segSec: 2},
  mysrc: {latency: 80, key: ''},
  ia: {latency: 180},
  dlBase: '',                    // the public base of download / stream addresses the mock hands out ('' = its own)
  redirBase: '',                 // the base of the add-on's 302 targets ('' = its own)
});
const TYPES = {'.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.ts': 'video/mp2t',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.m3u8': 'application/vnd.apple.mpegurl'};
const wait = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms | 0)));

function start(o) {
  o = o || {};
  const mediaDir = o.media || '';
  const webDir = path.join(__dirname, '..', '..', '..', '..', 'web');
  let cfg = DEFAULTS(), stats = {}, torrents = {}, seq = 0, rate = {at: 0, n: 0}, ids = {}, setAt = Date.now();
  const hit = (k) => { stats[k] = (stats[k] || 0) + 1; };
  const reset = () => { stats = {}; torrents = {}; rate = {at: 0, n: 0}; ids = {}; setAt = Date.now(); };
  // the torrents the scenario left in the account (one that was there before the press - cfg.rd.owned - is not counted)
  const left = () => Object.keys(torrents).filter((id) => !torrents[id].owned).map((id) => ({id, hash: torrents[id].hash}));
  const set = (c) => {
    const d = DEFAULTS();
    cfg = d; held = {};
    for (const k of Object.keys(c || {})) cfg[k] = c[k] && typeof c[k] === 'object' && !Array.isArray(c[k]) ? Object.assign(d[k] || {}, c[k]) : c[k];
    reset();
    return cfg;
  };
  let base = '';
  const json = (res, code, obj) => { const b = Buffer.from(JSON.stringify(obj)); res.writeHead(code, {'Content-Type': 'application/json', 'Content-Length': b.length, 'Access-Control-Allow-Origin': '*'}); res.end(b); };
  const body = (req) => new Promise((ok) => { const a = []; req.on('data', (c) => a.push(c)); req.on('end', () => ok(Buffer.concat(a).toString('utf8'))); });
  const form = (s) => { const out = {}; for (const [k, v] of new URLSearchParams(s)) out[k] = v; return out; };

  // ------------------------------------------------------------------ plain files with Range
  async function sendFile(req, res, file, firstMs, type) {
    let st;
    try { st = fs.statSync(file); } catch (e) { res.writeHead(404); res.end(); return; }
    const size = st.size, m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    let from = 0, to = size - 1, code = 200;
    if (m) {
      if (m[1] === '' && m[2] !== '') { from = Math.max(0, size - +m[2]); } else { from = +m[1] || 0; if (m[2] !== '') to = Math.min(size - 1, +m[2]); }
      if (from >= size) { res.writeHead(416, {'Content-Range': 'bytes */' + size}); res.end(); return; }
      code = 206;
    }
    await wait(firstMs);
    if (res.destroyed) return;
    const h = {'Content-Type': type || TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': to - from + 1, 'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges', 'Cache-Control': 'no-store'};
    if (code === 206) h['Content-Range'] = 'bytes ' + from + '-' + to + '/' + size;
    res.writeHead(code, h);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file, {start: from, end: to}).pipe(res);
  }
  const clip = (name) => path.join(mediaDir, path.basename(name || cfg.media.file));

  // ------------------------------------------------------------------ Real-Debrid
  const rdErr = (res, code, error, n) => json(res, code, {error, error_code: n});
  function filesOf(t) { return cfg.rd.files.map((f, i) => ({id: i + 1, path: f.path, bytes: f.bytes, selected: t.sel.indexOf(i + 1) >= 0 ? 1 : 0})); }
  function infoOf(t) {
    const m = cfg.rd.mode, out = {id: t.id, filename: path.basename(cfg.rd.files[0].path), original_filename: path.basename(cfg.rd.files[0].path), hash: t.hash,
      bytes: cfg.rd.files.reduce((a, f) => a + f.bytes, 0), original_bytes: cfg.rd.files.reduce((a, f) => a + f.bytes, 0), host: 'real-debrid.com', split: 2000,
      progress: 0, status: 'magnet_conversion', added: new Date(t.at).toISOString(), files: [], links: []};
    t.polls++;
    if (m === 'dead') { if (Date.now() - t.at > cfg.rd.deadAfterMs) out.status = 'magnet_error'; else out.seeders = 0; return out; }
    if (t.polls <= cfg.rd.convPolls && !t.owned) { out.seeders = cfg.rd.seeders; return out; }
    out.files = filesOf(t);
    if (!t.sel.length) { out.status = 'waiting_files_selection'; return out; }
    if (m === 'uncached' || m === 'zero_seeders') {
      const z = m === 'zero_seeders';
      out.status = t.polls2++ < 1 ? 'queued' : 'downloading';
      if (out.status === 'downloading') { out.speed = z ? 0 : 1500000; out.seeders = z ? 0 : cfg.rd.seeders; out.progress = z ? 0 : Math.min(99, t.polls2); }
      return out;
    }
    out.status = 'downloaded'; out.progress = 100; out.ended = new Date().toISOString();
    out.links = t.sel.map((id) => 'https://real-debrid.com/d/' + t.id + 'F' + id);
    return out;
  }
  async function rd(req, res, p, q) {
    hit('rd');
    await wait(cfg.rd.latency);
    const now = Date.now();
    if (now - rate.at >= 60000) rate = {at: now, n: 0};
    rate.n++;
    if (cfg.rd.mode === 'rate' || rate.n > cfg.rd.limit) { hit('rd_429'); return rdErr(res, 429, 'too_many_requests', 34); }
    const tok = /^Bearer\s+(\S+)/.exec(req.headers.authorization || '');
    if (!tok || cfg.rd.mode === 'bad_token' || (cfg.rd.token && tok[1] !== cfg.rd.token)) return rdErr(res, 401, 'bad_token', 8);
    const data = req.method === 'POST' || req.method === 'PUT' ? form(await body(req)) : {};
    let m;
    if (p === '/user') return json(res, 200, {id: 1, username: 'bench', type: 'premium', premium: 8640000, expiration: '2099-01-01T00:00:00.000Z'});
    if (/^\/torrents\/instantAvailability/.test(p)) return rdErr(res, 403, 'disabled_endpoint', 37);
    if (p === '/torrents' && req.method === 'GET') {
      const list = Object.keys(torrents).map((id) => { const t = torrents[id], i = infoOf(t); t.polls--; return {id, filename: i.filename, hash: t.hash, bytes: i.bytes, host: i.host, split: 2000, progress: i.progress, status: i.status, added: i.added, links: i.links}; });
      if (cfg.rd.owned && cfg.rd.ownedHash && !list.some((x) => x.hash === cfg.rd.ownedHash)) {
        const t = torrents.OWNED1 = {id: 'OWNED1', hash: cfg.rd.ownedHash, at: now - 86400000, polls: 99, polls2: 99, sel: cfg.rd.files.map((f, i) => i + 1), owned: true};
        const i = infoOf(t);
        list.push({id: t.id, filename: i.filename, hash: t.hash, bytes: i.bytes, host: i.host, split: 2000, progress: 100, status: 'downloaded', added: i.added, links: i.links});
      }
      return json(res, 200, list);
    }
    if (p === '/torrents/addMagnet' && req.method === 'POST') {
      const h = /btih:([a-f0-9]{40})/i.exec(data.magnet || '');
      if (!h) return rdErr(res, 400, 'parameter_missing', 1);
      if (cfg.rd.mode === 'infringing') return rdErr(res, 403, 'infringing_file', 35);
      const id = 'T' + (++seq) + 'BENCH';
      torrents[id] = {id, hash: h[1].toLowerCase(), at: now, polls: 0, polls2: 0, sel: []};
      ids[id] = torrents[id].hash;
      return json(res, 201, {id, uri: base + '/rest/1.0/torrents/info/' + id});
    }
    if ((m = /^\/torrents\/info\/([^/]+)$/.exec(p))) {
      const t = torrents[m[1]];
      return t ? json(res, 200, infoOf(t)) : rdErr(res, 404, 'unknown_ressource', 7);
    }
    if ((m = /^\/torrents\/selectFiles\/([^/]+)$/.exec(p)) && req.method === 'POST') {
      const t = torrents[m[1]];
      if (!t) return rdErr(res, 404, 'unknown_ressource', 7);
      if (t.sel.length) { res.writeHead(202); return res.end(); }
      t.sel = data.files === 'all' ? cfg.rd.files.map((f, i) => i + 1) : String(data.files || '').split(',').map(Number).filter((n) => n >= 1 && n <= cfg.rd.files.length);
      if (!t.sel.length) return rdErr(res, 400, 'parameter_wrong', 2);
      res.writeHead(204); return res.end();
    }
    if ((m = /^\/torrents\/delete\/([^/]+)$/.exec(p)) && req.method === 'DELETE') {
      if (!torrents[m[1]]) return rdErr(res, 404, 'unknown_ressource', 7);
      delete torrents[m[1]]; hit('rd_deleted');
      res.writeHead(204); return res.end();
    }
    if (p === '/unrestrict/link' && req.method === 'POST') {
      const l = /\/d\/([A-Z0-9]+?)F(\d+)$/.exec(data.link || '');
      const t = l && torrents[l[1]], f = t && cfg.rd.files[+l[2] - 1];
      if (!f) return rdErr(res, 503, 'unavailable_file', 24);
      if (cfg.rd.mode === 'unrestrict_infringing') return rdErr(res, 403, 'infringing_file', 35);
      const name = path.basename(f.path);
      return json(res, 200, {id: 'DL' + t.id + l[2], filename: name, mimeType: /\.mp4$/i.test(name) ? 'video/mp4' : 'video/x-matroska', filesize: f.bytes, link: data.link,
        host: 'real-debrid.com', chunks: 16, crc: 1, download: (cfg.dlBase || base) + '/media/d/' + t.id + 'F' + l[2] + '/' + encodeURIComponent(name), streamable: 1});
    }
    return rdErr(res, 404, 'unknown_method', 3);
  }

  // ------------------------------------------------------------------ a Stremio add-on
  const HASH = (n) => ('0000000000000000000000000000000000000000' + n.toString(16)).slice(-40);
  async function addon(req, res, p) {
    hit('addon');
    if (p === '/manifest.json') { await wait(cfg.addon.latency); return json(res, 200, {id: 'bench.addon', version: '1.0.0', name: 'Bench', resources: ['stream'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: []}); }
    let m;
    if ((m = /^\/stream\/(movie|series)\/([^/]+)\.json$/.exec(p))) {
      await wait(cfg.addon.latency);
      if (cfg.addon.status) { res.writeHead(cfg.addon.status); return res.end(); }
      // the promised size is the clip's real size (a 2 GB promise over a 4 MB clip would read as a stand-in video);
      // addresses are https (web/sources.js parseStream keeps nothing else): cfg.dlBase is mapped back by the runner
      const f = 'Bench.Film.2024.1080p.WEB-DL.x264.mkv', pub = cfg.dlBase || base;
      let sz = 0;
      try { sz = fs.statSync(clip()).size; } catch (e) { sz = 0; }
      const txt = (sz / MB).toFixed(1) + ' MB';
      return json(res, 200, {streams: [
        {name: '[RD+] Bench\n1080p', title: f + '\n' + txt + ' Bench', url: pub + '/addon/resolve/realdebrid/' + 'K'.repeat(40) + '/' + HASH(0xa1) + '/0/' + f, behaviorHints: {filename: f, videoSize: sz, bingeGroup: 'bench|1080p'}},
        {name: 'Bench\n1080p', title: f + '\n' + txt + ' Bench', infoHash: HASH(0xb2), fileIdx: 0, behaviorHints: {filename: f, videoSize: sz}},
        {name: 'Bench direct\n720p', title: 'Bench.Film.2024.720p.mp4', url: pub + '/media/clip.mp4', behaviorHints: {filename: 'Bench.Film.2024.720p.mp4'}},
      ]});
    }
    if (/^\/resolve\//.test(p)) {
      await wait(cfg.addon.resolveMs);
      if (cfg.addon.resolve === '404') { res.writeHead(404); return res.end(); }
      const rb = cfg.redirBase || base;
      const to = cfg.addon.resolve === 'placeholder' ? rb + '/addon/videos/failed_download_v2.mp4' : rb + '/media/d/ADDON/' + encodeURIComponent(path.basename(p));
      res.writeHead(302, {Location: to, 'Access-Control-Allow-Origin': '*'}); return res.end();
    }
    if (/^\/videos\//.test(p)) return sendFile(req, res, clip('placeholder.mp4'), 10, 'video/mp4');
    res.writeHead(404); res.end();
  }

  // ------------------------------------------------------------------ a TorrServer
  const tsInfo = (hash) => ({hash, title: 'bench', stat: 3, stat_string: 'Torrent working', torrent_size: cfg.ts.files.reduce((a, f) => a + f.length, 0),
    active_peers: cfg.ts.peers, total_peers: cfg.ts.peers, connected_seeders: cfg.ts.seeds, file_stats: cfg.ts.files.map((f, i) => ({id: i + 1, path: f.path, length: f.length}))});
  async function hang(req, res, ms) { await Promise.race([wait(ms), new Promise((r) => req.on('close', r))]); if (!res.destroyed) { res.writeHead(504); res.end(); } }
  // V10 P8, cfg.ts.cold: a stream of a torrent the server does not hold (never added, or dropped) joins the swarm first
  let held = {};
  async function ts(req, res, p, q) {
    hit('ts');
    await wait(cfg.ts.latency);
    if (p === '/echo') { res.writeHead(200, {'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*'}); return res.end('MatriX.bench'); }
    if (p === '/torrents' && req.method === 'POST') {
      let b = {};
      try { b = JSON.parse(await body(req)); } catch (e) { /* empty */ }
      const hash = b.hash || (/btih:([a-f0-9]{40})/i.exec(b.link || '') || [])[1] || String(b.link || '');
      if (b.action === 'add') { if (cfg.ts.dead) return hang(req, res, 60000); await wait(cfg.ts.metaMs); held[hash] = 1; return json(res, 200, tsInfo(hash)); }
      if (b.action === 'drop' || b.action === 'rem') delete held[hash];
      if (b.action === 'get') return json(res, 200, tsInfo(hash));
      return json(res, 200, {});
    }
    if (p === '/settings') return json(res, 200, {});
    if (p === '/stream' && q.has('stat')) { if (cfg.ts.dead) return hang(req, res, 60000); await wait(cfg.ts.metaMs); held[(/btih:([a-f0-9]{40})/i.exec(q.get('link')) || [0, q.get('link')])[1]] = 1; return json(res, 200, tsInfo(q.get('link'))); }
    if (/^\/stream(\/|$)/.test(p)) {
      if (cfg.ts.dead || cfg.ts.seeds === 0) return hang(req, res, 60000);      // no piece ever arrives
      const h = q.get('link');
      if (cfg.ts.cold && !held[h]) { await wait(cfg.ts.metaMs); held[h] = 1; }
      return sendFile(req, res, clip(), cfg.ts.pieceMs);
    }
    res.writeHead(404); res.end();
  }

  // ------------------------------------------------------------------ a Telegram-like part source
  async function tg(req, res, q) {
    hit('tg');
    if (cfg.tg.flood > 0) return json(res, 420, {error: 'FLOOD_WAIT_' + cfg.tg.flood, wait: cfg.tg.flood});
    const file = clip(), size = fs.statSync(file).size, off = Math.max(0, +q.get('offset') || 0), lim = Math.max(0, Math.min(1048576, +q.get('limit') || 524288));
    await wait(off === 0 && cfg.tg.firstMs ? cfg.tg.firstMs : cfg.tg.partMs);
    const end = Math.min(size, off + lim), buf = Buffer.alloc(Math.max(0, end - off));
    if (buf.length) { const fd = fs.openSync(file, 'r'); fs.readSync(fd, buf, 0, buf.length, off); fs.closeSync(fd); }
    res.writeHead(200, {'Content-Type': 'application/octet-stream', 'Content-Length': buf.length, 'X-File-Size': size});
    res.end(buf);
  }

  // ------------------------------------------------------------------ V10 P0: live HLS, a viewer's own source, an archive item
  const segs = () => { try { return fs.readdirSync(mediaDir).filter((f) => /^seg\d+\.ts$/.test(f)).sort(); } catch (e) { return []; } };
  async function hls(req, res, p) {
    hit('hls');
    if (p === '/live.m3u8') {
      await wait(cfg.hls.latency);
      const all = segs(), w = Math.min(cfg.hls.window, all.length);
      if (!w) { res.writeHead(404); return res.end(); }
      const first = Math.min(all.length - w, Math.floor((Date.now() - setAt) / (cfg.hls.segSec * 1000)));
      const b = Buffer.from(['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:' + cfg.hls.segSec, '#EXT-X-MEDIA-SEQUENCE:' + first]
        .concat(...all.slice(first, first + w).map((f) => ['#EXTINF:' + cfg.hls.segSec.toFixed(3) + ',', f])).join('\n') + '\n');
      res.writeHead(200, {'Content-Type': TYPES['.m3u8'], 'Content-Length': b.length, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store'});
      return res.end(b);
    }
    if (/^\/seg\d+\.ts$/.test(p)) return sendFile(req, res, path.join(mediaDir, p.slice(1)), cfg.hls.segMs);
    res.writeHead(404); res.end();
  }
  async function mysrc(req, res, p, q) {
    hit('mysrc');
    if (p === '/list.m3u') {
      await wait(cfg.mysrc.latency);
      const pub = cfg.dlBase || base;
      const b = Buffer.from('#EXTM3U\n#EXTINF:-1 tvg-id="bench.film" group-title="Movies",Bench Film (2024)\n' + pub + '/media/clip.mp4\n#EXTINF:-1 group-title="Movies",Bench Film MKV\n' + pub + '/media/clip.mkv\n');
      res.writeHead(200, {'Content-Type': 'audio/x-mpegurl', 'Content-Length': b.length, 'Access-Control-Allow-Origin': '*'});
      return res.end(b);
    }
    if (/^\/jf\/Videos\/[^/]+\/stream\.mp4$/.test(p)) {
      if (cfg.mysrc.key && q.get('api_key') !== cfg.mysrc.key) { await wait(cfg.media.firstByteMs); res.writeHead(401, {'Access-Control-Allow-Origin': '*'}); return res.end(); }
      return sendFile(req, res, clip('clip.mp4'), cfg.media.firstByteMs);
    }
    res.writeHead(404); res.end();
  }
  async function ia(req, res, p) {
    hit('ia');
    let m;
    if ((m = /^\/metadata\/([\w.-]+)$/.exec(p))) {
      await wait(cfg.ia.latency);
      let sz = 0;
      try { sz = fs.statSync(clip('clip.mp4')).size; } catch (e) { sz = 0; }
      return json(res, 200, {dir: '/1/items/' + m[1], server: 'ia.bench.invalid', metadata: {identifier: m[1], title: 'Bench Film', mediatype: 'movies'}, files: [
        {name: m[1] + '.thumbs/' + m[1] + '_000001.jpg', format: 'Thumbnail', size: '9000'},
        {name: m[1] + '.ogv', format: 'Ogg Video', size: String(sz * 2)},
        {name: m[1] + '_512kb.mp4', format: 'h.264', size: String(sz)},
        {name: m[1] + '_meta.xml', format: 'Metadata', size: '1200'}]});
    }
    if (/^\/download\/[\w.-]+\/.+/.test(p)) { hit('media'); return sendFile(req, res, clip('clip.mp4'), cfg.media.firstByteMs); }
    res.writeHead(404); res.end();
  }

  const FRAME = '<!doctype html><meta charset="utf-8"><title>bench frame probe</title><script src="/web/perf.js"></script><video id="v" muted playsinline preload="auto" width="640" height="360"></video>' +
    '<script>window.benchPlay=function(url,limit){return new Promise(function(done){var P=TNPerf.make({debug:true,load:function(){return[]},save:function(){}});var v=document.getElementById("v");' +
    'var id=P.begin("link",{src:"direct",url:url});var over=false;function end(out,why){if(over)return;over=true;clearTimeout(tm);var r=P.end(out,why)||P.last();v.removeAttribute("src");v.load();done(r)}' +
    'var tm=setTimeout(function(){P.mark("error",{x:"timeout"});end("error","timeout")},limit||15000);' +
    'v.onloadedmetadata=function(){P.mark("metadata",{id:id})};v.onerror=function(){var c=v.error?v.error.code:0;P.mark("error",{x:"media_err_"+c});end("error","media_err_"+c)};' +
    'v.onplaying=function(){P.mark("playing",{id:id})};var ff=function(){P.mark("first_frame",{id:id});setTimeout(function(){end("playing")},0)};' +
    'if(v.requestVideoFrameCallback)v.requestVideoFrameCallback(ff);else v.ontimeupdate=function(){if(v.currentTime>0)ff()};' +
    'P.mark("open",{id:id});v.src=url;P.mark("src_set",{id:id});var p=v.play();if(p&&p.catch)p.catch(function(){})})}</script>';

  const handler = (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = decodeURIComponent(u.pathname);
    const run = async () => {
      if (req.method === 'OPTIONS') { res.writeHead(204, {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*'}); return res.end(); }
      if (p === '/_ctl') { if (req.method === 'POST') { let c = {}; try { c = JSON.parse(await body(req)); } catch (e) { /* defaults */ } set(c); } return json(res, 200, {cfg, stats, left: left()}); }
      if (p.indexOf('/rest/1.0') === 0) return rd(req, res, p.slice(9), u.searchParams);
      if (p.indexOf('/addon/') === 0) return addon(req, res, p.slice(6));
      if (p.indexOf('/ts/') === 0) return ts(req, res, p.slice(3), u.searchParams);
      if (p === '/tg/part') return tg(req, res, u.searchParams);
      if (p === '/tg/info') { hit('tg'); await wait(cfg.tg.partMs); let sz = 0; try { sz = fs.statSync(clip()).size; } catch (e) { sz = 0; } return json(res, 200, {size: sz}); }   // "the message": one round trip
      if (p.indexOf('/media/') === 0) {
        hit('media');
        // V10 P0: one resolved link (/media/d/<torrent id>F<n>/...) can be set apart by its info hash, or die with its torrent
        const tid = (/\/d\/([A-Z0-9]+?)F\d+\//.exec(p) || [])[1] || '', mh = tid && ids[tid] && cfg.media.byHash && cfg.media.byHash[ids[tid]];
        const mc = mh ? Object.assign({}, cfg.media, mh) : cfg.media;
        if (tid && cfg.rd.dieOnDelete && ids[tid] && !torrents[tid]) { hit('media_dead'); res.writeHead(404, {'Access-Control-Allow-Origin': '*'}); return res.end(); }
        if (mc.status && mc.status !== 200) { await wait(mc.firstByteMs); res.writeHead(mc.status, {'Access-Control-Allow-Origin': '*'}); return res.end(); }
        const name = path.basename(p), own = !/\/d\//.test(p) && fs.existsSync(clip(name));   // /media/d/... = a resolved link: the scenario's clip
        return sendFile(req, res, own ? clip(name) : clip(), mc.firstByteMs);
      }
      if (p.indexOf('/hls/') === 0) return hls(req, res, p.slice(4));
      if (p.indexOf('/mysrc/') === 0) return mysrc(req, res, p.slice(6), u.searchParams);
      if (p.indexOf('/ia/') === 0) return ia(req, res, p.slice(3));
      if (p.indexOf('/web/') === 0) {                            // the app itself, for the full-page run (inside web/ only)
        const rel = p.slice(5) || 'index.html', file = path.join(webDir, rel.endsWith('/') ? rel + 'index.html' : rel), back = path.relative(webDir, file);
        if (back.indexOf('..') === 0 || path.isAbsolute(back)) { res.writeHead(403); return res.end(); }
        if (o.web && typeof o.web[rel] === 'string') { const b = Buffer.from(o.web[rel]); res.writeHead(200, {'Content-Type': TYPES['.js'], 'Content-Length': b.length, 'Cache-Control': 'no-store'}); return res.end(b); }
        return sendFile(req, res, file, 0);
      }
      if (p === '/frame.html') { res.writeHead(200, {'Content-Type': TYPES['.html']}); return res.end(FRAME); }
      if (p === '/web/perf.js') return sendFile(req, res, path.join(webDir, 'perf.js'), 0);
      res.writeHead(404); res.end();
    };
    run().catch(() => { try { res.writeHead(500); res.end(); } catch (e) { /* gone */ } });
  };
  // the same server once more on 127.0.0.2 (still loopback): Kodi's router.range_check skips '127.0.0.1' addresses,
  // so the Kodi runner is handed download addresses on this one. Not there (some systems): alt = ''.
  const server = http.createServer(handler), server2 = http.createServer(handler);
  const shut = (s) => new Promise((r) => { if (!s.listening) return r(); s.closeAllConnections && s.closeAllConnections(); s.close(() => r()); });
  return new Promise((ok) => server.listen(o.port || 0, '127.0.0.1', () => {
    base = 'http://127.0.0.1:' + server.address().port;
    const done = (alt) => ok({port: server.address().port, base, alt, set, stats: () => Object.assign({}, stats), left, cfg: () => cfg, HASH, close: () => Promise.all([shut(server), shut(server2)])});
    server2.once('error', () => done(''));
    server2.listen(0, '127.0.0.2', () => done('http://127.0.0.2:' + server2.address().port));
  }));
}

module.exports = {start, DEFAULTS};
if (require.main === module) {
  const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
  start({media: arg('media', ''), port: +arg('port', 0)}).then((m) => { console.log('PORT=' + m.port + ' ALT=' + m.alt); });
}
