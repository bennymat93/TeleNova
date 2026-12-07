'use strict';
// V10 link benchmark - a local, repeatable measurement of "a press until it can play", per source type, with the bad
// cases. No account, no internet: every remote side is mock.js on 127.0.0.1 (its latencies are SETTINGS, so the
// numbers compare one build with another - they are not what a real line gives).
//
//   node src/qa/v10/bench/bench.js [--runs 5] [--only rd,tg] [--pw %TEMP%\pw] [--browser <chrome/edge.exe>] [--no-kodi]
//                                  [--out src/qa/v10/bench/out/run] [--baseline]
//
// What runs is the app's own code:
//   web   web/rd.js (the whole provider, in a vm, pointed at the mock through its own dev switch tn_dev_rd),
//         web/rdv.js (TNRdv.resolve as sources.js calls it), web/torrent.js (torrServer + checkTop + verdict),
//         web/tgplay.js (open + the service-worker read bridge, GramJS client mocked as in t_tg_first.js),
//         web/sources.js pure parts (parseStream, placeholderWhy, sniff, preOutcome), web/perf.js (the records).
//         The 128 KB range read is a copy of probeUrl's request (sources.js) - probeUrl itself needs the page.
//   kodi  run_kodi.py: realdebrid.RealDebrid.resolve, torengine.TorrServer, router.range_check, tnperf + tnperfrec.
// Measured per run (ms since the press):
//   resolve     press -> a playable address is in hand (or the failure is known)
//   first128k   press -> the first 128 KB of the media arrived (what the app reads beside the start)
//   firstFrame  press -> requestVideoFrameCallback of a BARE <video> in a headless browser (--pw; not player.js)
// --baseline writes baseline.json + baseline.md next to this file; otherwise out/run.json + out/run.md.
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const {spawnSync, spawn} = require('child_process');
const {performance} = require('perf_hooks');
const {createRequire} = require('module');

const HERE = __dirname;
const ROOT = path.join(HERE, '..', '..', '..', '..');
const WEB = path.join(ROOT, 'web');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? (process.argv[i + 1] && !/^--/.test(process.argv[i + 1]) ? process.argv[i + 1] : true) : d; };
const RUNS = Math.max(1, +arg('runs', 5) || 5);
const ONLY = arg('only', '') ? String(arg('only', '')).split(',') : null;
const MB = 1048576;
const DL = 'https://dl.bench.invalid';             // rd.js accepts only an https download address; fetched from the mock
const TOKEN = 'BENCH' + '0'.repeat(27);            // not a real token: the mock accepts any
const now = () => performance.now();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const S = require(path.join(WEB, 'sources.js'));
const T = require(path.join(WEB, 'torrent.js'));
const Perf = require(path.join(WEB, 'perf.js'));

// ---------------------------------------------------------------------- test clips (never committed)
function media() {
  const dir = path.join(os.tmpdir(), 'telenova-bench-media');
  fs.mkdirSync(dir, {recursive: true});
  const ff = (out, args) => {
    if (fs.existsSync(path.join(dir, out)) && fs.statSync(path.join(dir, out)).size > 1000) return;
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y'].concat(args, [path.join(dir, out)]), {stdio: 'inherit'});
    if (r.status !== 0) throw new Error('ffmpeg failed for ' + out);
  };
  const src = (size, sec) => ['-f', 'lavfi', '-i', 'testsrc2=size=' + size + ':rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', String(sec),
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '25', '-b:v', '1500k', '-c:a', 'aac', '-b:a', '96k'];
  ff('clip.mp4', src('640x360', 20).concat(['-movflags', '+faststart']));
  ff('clip_moov_end.mp4', ['-i', path.join(dir, 'clip.mp4'), '-c', 'copy']);            // the index at the END of the file
  ff('clip.mkv', ['-i', path.join(dir, 'clip.mp4'), '-c', 'copy']);
  ff('placeholder.mp4', src('320x180', 2).concat(['-movflags', '+faststart']));
  return dir;
}

// ---------------------------------------------------------------------- the app's modules
function webRd(mock) {
  const providers = {}, store = {rd_token: TOKEN};
  const TN = {i18n: {add() {}}, t: (k, ...a) => k + (a.length ? ':' + a.join(',') : ''), esc: String, get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; },
    registerProvider: (name, impl) => { providers[name] = impl; }, provider: async (name) => providers[name] || null, loadScript: async () => {}, load: async () => {}, log() {},
    settings: {get: (k, d) => d}};
  const box = {TN, console, setTimeout, clearTimeout, setInterval, clearInterval, fetch, URL, URLSearchParams, AbortController, Promise, Date, Math, JSON, Object, Array, String, Number, Error, RegExp,
    location: {hostname: '127.0.0.1', protocol: 'http:', href: mock.base + '/'}, localStorage: {getItem: (k) => (k === 'tn_dev_rd' ? mock.base : null), setItem() {}},
    document: {getElementById: () => null, body: {contains: () => false}}, navigator: {userAgent: 'bench'}};
  box.self = box; box.window = box; box.globalThis = box;
  vm.createContext(box);
  for (const f of ['rd.js', 'rdv.js']) vm.runInContext(fs.readFileSync(path.join(WEB, f), 'utf8'), box, {filename: f});
  if (!providers.rd || !box.TNRdv) throw new Error('rd.js / rdv.js did not load in the harness');
  return {rd: providers.rd, Rdv: box.TNRdv, store};
}
function webTg(mock) {
  let swListener = null;
  const providers = {}, store = {}, marks = [];
  const big = (v) => ({v, multiply: (x) => big(v * x), add: (x) => big(v + x), toString: () => String(v)});
  const size = fs.statSync(path.join(mock.mediaDir, 'clip.mp4')).size;
  const client = {
    getMessages: async (peer, q) => { await wait(mock.cfg().tg.partMs); return [{id: q.ids, peerId: peer, media: {document: {className: 'Document', id: 'd' + q.ids, accessHash: 'h', fileReference: 'r', dcId: 2, size: big(size), mimeType: 'video/mp4',
      attributes: [{className: 'DocumentAttributeFilename', fileName: 'Bench.Film.mp4'}]}}}]; },
    iterDownload: (q) => {
      let done = false;
      const it = {[Symbol.asyncIterator]() { return it; },
        async next() {
          if (done) return {done: true, value: undefined};
          done = true;
          const r = await fetch(mock.base + '/tg/part?offset=' + q.offset.v + '&limit=' + q.requestSize);
          if (r.status === 420) { const j = await r.json(); throw Object.assign(new Error(j.error), {errorMessage: j.error, seconds: j.wait}); }
          return {done: false, value: new Uint8Array(await r.arrayBuffer())};
        },
        async return() { done = true; return {done: true, value: undefined}; }};
      return it;
    },
  };
  const TG = {client: async () => client, touch() {}, health: async () => true};
  const TN = {i18n: {add() {}}, t: (k) => k, get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; }, registerProvider: (name, impl) => { providers[name] = impl; }, tg: async () => TG};
  const box = {TN, TG, GramJS: {Api: {InputDocumentFileLocation: function (x) { Object.assign(this, x); }}}, console, setTimeout, clearTimeout, URL, Blob, Uint8Array, Promise, Date, Math, Symbol, AbortController,
    navigator: {userAgent: 'Mozilla/5.0 Chrome/120', serviceWorker: {controller: {}, addEventListener: (type, fn) => { if (type === 'message') swListener = fn; }}},
    isSecureContext: true, location: {href: 'https://site.example/web/#/x'}, crypto: require('crypto').webcrypto,
    document: {createElement: () => ({canPlayType: (m) => (/mp4/.test(m) ? 'probably' : '')}), querySelectorAll: () => []},
    TNPerf: {mark: (stage, x) => marks.push([stage, now()])}};
  box.self = box; box.window = box;
  vm.runInNewContext(fs.readFileSync(path.join(WEB, 'tgplay.js'), 'utf8'), box, {filename: 'tgplay.js'});
  const ask = (msg) => new Promise((res) => swListener({data: msg, ports: [{postMessage: (m) => res(m)}]}));
  return {tp: providers.tgplay, ask, marks};
}

// the request probeUrl makes (sources.js): bytes 0-131071, 12 s; the verdicts are the app's own pure functions
async function probe(mock, url, want) {
  const real = String(url).indexOf(DL) === 0 ? mock.base + String(url).slice(DL.length) : url;
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 12000), t0 = now();
  try {
    const r = await fetch(real, {headers: {Range: 'bytes=0-131071'}, signal: ctl.signal});
    const head = now() - t0;
    if (!r.ok) { try { await r.arrayBuffer(); } catch (e) { /* empty */ } return {ok: false, why: 'http_' + r.status, head, real}; }
    const cr = /\/(\d+)\s*$/.exec(r.headers.get('content-range') || ''), total = cr ? +cr[1] : 0;
    const ph = want == null || want < 0 ? '' : S.placeholderWhy({url: real, final: r.url || real, size: total, want});
    const buf = new Uint8Array(await r.arrayBuffer());
    if (ph) return {ok: false, why: ph, head, real: r.url || real};
    const sn = S.sniff(buf), pre = S.preOutcome({ok: true});
    return {ok: true, head, all: now() - t0, bytes: buf.length, container: sn.container || '', video: sn.video || '', pre: pre.state, real: r.url || real};
  } catch (e) { return {ok: false, why: ctl.signal.aborted ? 'timeout_12s' : 'network', head: now() - t0, real}; } finally { clearTimeout(to); }
}
let bust = 0;
const capped = (p, ms) => { let t = 0; return Promise.race([p, new Promise((res) => { t = setTimeout(() => res({capped: true}), ms); })]).finally(() => clearTimeout(t)); };
const codeOf = (e) => String((e && (e.code || e.verdict || e.message)) || 'error').replace(/[^a-z0-9_]/gi, '_').slice(0, 40);

// ---------------------------------------------------------------------- scenarios
const H = (n) => ('0'.repeat(40) + n.toString(16)).slice(-40);
const FILM = [{path: '/Bench.Film.2024.1080p.mkv', bytes: 2400 * MB}];
const PACK = [1, 2, 3, 4, 5, 6].map((e) => ({path: '/Bench.Show.S01/Bench.Show.S01E0' + e + '.1080p.mkv', bytes: (e === 5 ? 1900 : 1200 + e * 10) * MB})).concat([{path: '/Bench.Show.S01/readme.txt', bytes: 900}]);
const rdHash = (o) => async (c) => {
  const row = Object.assign({hash: H(0xc0de), label: 'Bench.Film.2024.1080p'}, o && o.row);
  const f = await c.app.rd.resolve(row, {say: () => true, maxWait: 600000});
  return {url: f.url, name: f.name};
};
const rdv = (o) => async (c) => {
  // size 0 = the add-on promised no size (a 2 GB promise over the 4 MB test clip would read as a stand-in video)
  const row = {url: DL + '/addon/resolve/realdebrid/' + TOKEN + '/' + H(0xa1) + '/0/Bench.Film.2024.1080p.mkv', label: '[RD+] Bench 1080p', status: 'cached', group: 'rd', size: 0};
  if (o && o.twice) await c.app.Rdv.resolve(row, {timeout: 6000});          // the same row pressed again (its verdict and link are kept)
  const t1 = now();
  const v = await c.app.Rdv.resolve(row, {timeout: 6000});
  if (o && o.twice) c.shift = t1;
  if (v && ({removed: 1, gone: 1, notcached: 1, placeholder: 1})[v.v]) return {fail: 'rd_' + v.v};     // sources.js: the row fails, the next link starts
  const play = v && v.play ? v.play : row.url;
  // startPre (sources.js): the stand-in check runs only for the add-on's own address, not for RD's verified one
  return {url: play, note: v ? v.v + (v.fallback ? '+fallback' : '') : 'null', want: play === row.url ? row.size : -1};
};
const stremio = (o) => async (c) => {
  const r = await fetch(c.mock.base + '/addon/stream/movie/tt0000001.json');
  if (!r.ok) return {fail: 'addon_http_' + r.status};
  const rows = ((await r.json()).streams || []).map((s) => S.parseStream(s, 'Bench'));
  c.mark('list');
  if (o && o.listOnly) return {note: rows.length + ' rows', done: true};
  const row = rows.find(o.pick);
  return row && row.url ? {url: row.url, want: (o && o.want) ? Number(row.size) || 0 : -1} : {fail: 'no_row'};
};
const torr = (o) => async (c) => {
  const eng = T.torrServer({url: c.mock.base + '/ts', https: false, fetch});
  const row = Object.assign({hash: H(0xbeef), label: 'Bench.Film.2024.1080p', file: 'Bench.Film.2024.1080p.mkv', fileIdx: 0, size: 2400 * MB}, o && o.row);
  if (o && o.check) {                                         // what the link sheet does before any press (top 3 rows)
    await T.checkTop([row], eng, {on: true, noticeAt: 1, vpnRequired: false, vpn: null, engine: eng}, {q: o.q});
    c.mark('p2p_check');
    if (!row.p2p || row.p2p.state !== 'verified') return {fail: 'p2p_' + ((row.p2p && row.p2p.why) || 'unknown')};
  }
  const op = eng.open(row);
  return {url: op.url};
};
const tgRun = () => async (c) => {
  const g = webTg(c.mock), t0 = now();
  const h = await g.tp.open({peer: '-1001234', msg: 5}, {});
  c.mark('tg_source');
  const opened = now() - t0;
  const got = await g.ask({tgplay: 'read', key: h.key, rid: 'r1', start: 0, end: 4 * g.tp.PART - 1, open: true});
  if (!got || !got.ok) return {fail: got && got.wait ? 'tg_flood' : 'tg_read_' + ((got && got.status) || 0)};
  c.mark('tg_part0');
  return {done: true, bytes: got.bytes.byteLength, first: now() - t0, resolve: opened};
};
const direct = (file) => async (c) => ({url: c.mock.base + '/media/' + file});

const SC = [
  // ---- Real-Debrid, an info-hash row (sources.js play(): rd.resolve)
  {id: 'rd_hash_cached', src: 'rd', path: 'web rd.js resolve', what: 'cached torrent, 1 file', cfg: {rd: {files: FILM}}, run: rdHash()},
  {id: 'rd_hash_pack_named', src: 'rd', path: 'web rd.js resolve', what: 'cached 6-episode pack, row names E03', cfg: {rd: {files: PACK}}, run: rdHash({row: {file: 'Bench.Show.S01E03.1080p.mkv', fileIdx: 2}}), expect: /S01E03/},
  {id: 'rd_hash_pack_wrong_episode', src: 'rd', path: 'web rd.js resolve', what: 'cached pack, row has no file hint (wanted E03)', cfg: {rd: {files: PACK}}, run: rdHash(), expect: /S01E03/},
  {id: 'rd_hash_uncached', src: 'rd', path: 'web rd.js resolve', what: 'not cached on RD (queued/downloading)', cfg: {rd: {mode: 'uncached', files: FILM}}, run: rdHash(), cap: 12000},
  {id: 'rd_hash_zero_seeders', src: 'rd', path: 'web rd.js resolve', what: 'not cached, 0 seeders, 0 % forever', cfg: {rd: {mode: 'zero_seeders', files: FILM}}, run: rdHash(), cap: 12000},
  {id: 'rd_hash_dead', src: 'rd', path: 'web rd.js resolve', what: 'dead torrent (magnet_error after 4 s)', cfg: {rd: {mode: 'dead', files: FILM}}, run: rdHash(), cap: 15000},
  {id: 'rd_hash_429', src: 'rd', path: 'web rd.js resolve', what: 'rate-limited account (429 / code 34)', cfg: {rd: {mode: 'rate', files: FILM}}, run: rdHash()},
  {id: 'rd_hash_expired_link', src: 'rd', path: 'web rd.js resolve', what: 'resolved, download address answers 404', cfg: {rd: {files: FILM}, media: {status: 404}}, run: rdHash()},
  {id: 'rd_hash_slow_first_byte', src: 'rd', path: 'web rd.js resolve', what: 'resolved, first byte after 3 s', cfg: {rd: {files: FILM}, media: {firstByteMs: 3000}}, run: rdHash()},
  // ---- Real-Debrid, an add-on's [RD+] address (sources.js play(): TNRdv.resolve, 6 s budget)
  {id: 'rdv_cached_new', src: 'rd', path: 'web rdv.js resolve', what: 'cached, not yet in the account', cfg: {rd: {files: FILM}}, run: rdv()},
  {id: 'rdv_cached_owned', src: 'rd', path: 'web rdv.js resolve', what: 'cached, already in the account', cfg: {rd: {files: FILM, owned: true, ownedHash: H(0xa1)}}, run: rdv()},
  {id: 'rdv_cached_repeat', src: 'rd', path: 'web rdv.js resolve', what: 'the same row pressed a second time', cfg: {rd: {files: FILM}}, run: rdv({twice: true})},
  {id: 'rdv_pack', src: 'rd', path: 'web rdv.js resolve', what: 'cached 6-episode pack, address names file 0', cfg: {rd: {files: PACK}}, run: rdv()},
  {id: 'rdv_uncached', src: 'rd', path: 'web rdv.js resolve', what: 'not cached on RD', cfg: {rd: {mode: 'uncached', files: FILM}}, run: rdv()},
  {id: 'rdv_removed', src: 'rd', path: 'web rdv.js resolve', what: 'infringing file (403 / code 35)', cfg: {rd: {mode: 'infringing', files: FILM}}, run: rdv()},
  {id: 'rdv_429', src: 'rd', path: 'web rdv.js resolve', what: 'rate-limited account -> the add-on address is used', cfg: {rd: {mode: 'rate', files: FILM}}, run: rdv()},
  {id: 'rdv_429_placeholder', src: 'rd', path: 'web rdv.js resolve', what: 'rate-limited + the add-on answers a stand-in video', cfg: {rd: {mode: 'rate', files: FILM}, addon: {resolve: 'placeholder'}}, run: rdv()},
  // ---- a Stremio add-on
  {id: 'stremio_list', src: 'stremio', path: 'fetch + web parseStream', what: 'stream list, 150 ms add-on', cfg: {}, run: stremio({listOnly: true})},
  {id: 'stremio_list_slow', src: 'stremio', path: 'fetch + web parseStream', what: 'stream list, 2.5 s add-on', cfg: {addon: {latency: 2500}}, run: stremio({listOnly: true})},
  {id: 'stremio_direct_url', src: 'stremio', path: 'fetch + web parseStream', what: 'list, then its direct address', cfg: {}, run: stremio({pick: (r) => /clip\.mp4/.test(r.url || '')})},
  {id: 'stremio_resolve_url', src: 'stremio', path: 'fetch + web parseStream', what: 'list, then its /resolve address (302)', cfg: {}, run: stremio({pick: (r) => /resolve/.test(r.url || ''), want: true})},
  {id: 'stremio_placeholder', src: 'stremio', path: 'fetch + web parseStream', what: 'the /resolve address leads to a stand-in video', cfg: {addon: {resolve: 'placeholder'}}, run: stremio({pick: (r) => /resolve/.test(r.url || ''), want: true})},
  {id: 'stremio_expired', src: 'stremio', path: 'fetch + web parseStream', what: 'the /resolve address answers 404', cfg: {addon: {resolve: '404'}}, run: stremio({pick: (r) => /resolve/.test(r.url || ''), want: true})},
  // ---- a torrent on the device engine (TorrServer API)
  {id: 'torrent_press', src: 'torrent', path: 'web torrent.js torrServer', what: 'healthy swarm, press (no check)', cfg: {}, run: torr()},
  {id: 'torrent_check_press', src: 'torrent', path: 'web torrent.js checkTop', what: 'healthy swarm, sheet check + press', cfg: {}, run: torr({check: true})},
  {id: 'torrent_zero_seeders', src: 'torrent', path: 'web torrent.js checkTop', what: 'metadata but 0 peers / 0 seeds', cfg: {ts: {peers: 0, seeds: 0}}, run: torr({check: true})},
  {id: 'torrent_zero_seeders_press', src: 'torrent', path: 'web torrent.js torrServer', what: '0 seeds, pressed without a check', cfg: {ts: {peers: 0, seeds: 0}}, run: torr()},
  {id: 'torrent_dead', src: 'torrent', path: 'web torrent.js checkTop', what: 'dead torrent: no metadata ever', cfg: {ts: {dead: true}}, run: torr({check: true}), cap: 20000},
  {id: 'torrent_pack', src: 'torrent', path: 'web torrent.js checkTop', what: '6-episode pack, row has no file hint, wanted S01E09', cfg: {ts: {files: PACK.map((f) => ({path: f.path.slice(1), length: f.bytes}))}}, run: torr({check: true, row: {file: '', fileIdx: -1, size: 0}, q: {season: 1, episode: 9}})},
  {id: 'torrent_wrong_episode', src: 'torrent', path: 'web torrent.js checkTop', what: 'pack, row points at E05, wanted S01E03', cfg: {ts: {files: PACK.map((f) => ({path: f.path.slice(1), length: f.bytes}))}}, run: torr({check: true, row: {file: '', fileIdx: 4, size: 0}, q: {season: 1, episode: 3}})},
  // ---- Telegram
  {id: 'tg_file', src: 'tg', path: 'web tgplay.js open + read', what: '110 ms a part', cfg: {}, run: tgRun()},
  {id: 'tg_slow_first_part', src: 'tg', path: 'web tgplay.js open + read', what: 'part 0 after 2.5 s', cfg: {tg: {firstMs: 2500}}, run: tgRun()},
  {id: 'tg_flood', src: 'tg', path: 'web tgplay.js open + read', what: 'FLOOD_WAIT_3 on every part', cfg: {tg: {flood: 3}}, run: tgRun(), cap: 20000},
  // ---- a plain address
  {id: 'direct_mp4', src: 'direct', path: 'range read', what: 'MP4, index first', cfg: {}, run: direct('clip.mp4')},
  {id: 'direct_mp4_moov_end', src: 'direct', path: 'range read', what: 'MP4, index at the end', cfg: {}, run: direct('clip_moov_end.mp4')},
  {id: 'direct_mkv', src: 'direct', path: 'range read', what: 'MKV (H.264 + AAC)', cfg: {}, run: direct('clip.mkv')},
  {id: 'direct_slow_first_byte', src: 'direct', path: 'range read', what: 'first byte after 3 s (every request)', cfg: {media: {firstByteMs: 3000}}, run: direct('clip.mp4')},
  {id: 'direct_expired', src: 'direct', path: 'range read', what: 'expired address (404)', cfg: {media: {status: 404}}, run: direct('clip.mp4')},
  {id: 'direct_429', src: 'direct', path: 'range read', what: 'host answers 429', cfg: {media: {status: 429}}, run: direct('clip.mp4')},
];

// ---------------------------------------------------------------------- one run, one record
async function once(sc, mock, P, page) {
  mock.set(Object.assign({dlBase: DL}, sc.cfg));
  const c = {mock, app: null, mark: (s) => P.mark(s), shift: 0};
  if (/rd\.js|rdv\.js/.test(sc.path)) c.app = webRd(mock);                       // a cold module state for every press
  P.begin(sc.src === 'tg' ? 'tg' : sc.src === 'rd' ? 'rd' : 'link', {src: sc.src, from: 'bench'});
  let t0 = now(), res;
  try { res = await capped(sc.run(c), sc.cap || 30000); } catch (e) { res = {fail: codeOf(e)}; }
  if (c.shift) t0 = c.shift;
  const out = {resolve: Math.round(now() - t0), first128k: null, firstFrame: null, ok: false, why: '', note: res.note || '', calls: mock.stats()};
  if (res.capped) { out.why = 'no_answer_in_' + Math.round((sc.cap || 30000) / 1000) + 's'; out.resolve = null; }
  else if (res.fail) out.why = res.fail;
  else if (res.done) { out.ok = true; if (res.first != null) out.first128k = Math.round(res.first); if (res.resolve != null) out.resolve = Math.round(res.resolve); }
  else {
    if (sc.src === 'torrent') P.mark('p2p');
    P.mark('link_ready');
    if (sc.expect && !sc.expect.test(res.name || '')) { out.why = 'wrong_file'; out.note = 'picked ' + String(res.name || '').replace(/^.*(S\d\dE\d\d).*$/, '$1'); }
    const pr = await probe(mock, res.url, res.want);
    out.calls = mock.stats();
    if (!pr.ok) out.why = out.why || pr.why;
    else {
      out.first128k = Math.round(now() - t0);
      if (!out.why) out.ok = true;
      out.note = out.note || pr.container;
      if (page && out.ok) {
        // a new address every time: the browser keeps media it already read (same address) and would answer from memory
        const fr = await page.evaluate(([u]) => window.benchPlay(u, 15000), [pr.real + (pr.real.indexOf('?') < 0 ? '?' : '&') + 'bust=' + (++bust)]);
        if (fr && fr.out === 'playing') { out.firstFrame = Math.round(now() - t0); out.frameOnly = (fr.st.find((s) => s.s === 'first_frame') || {}).t; } else out.frameWhy = (fr && fr.why) || 'no_frame';
      }
    }
  }
  if (out.ok) { if (out.firstFrame != null) P.mark('first_frame'); P.mark('playing'); P.end('playing'); } else P.fail(out.why || 'failed');
  return out;
}
const med = (a) => { a = a.filter((x) => x != null).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2); };
const worst = (a) => { a = a.filter((x) => x != null); return a.length ? Math.max.apply(null, a) : null; };

async function browser(mock) {
  const pw = arg('pw', '');
  if (!pw || pw === true) return null;
  const {chromium} = createRequire(path.join(pw, 'x.js'))('playwright-core');
  const exe = arg('browser', '') || ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
  const b = await chromium.launch({executablePath: exe, headless: true, args: ['--autoplay-policy=no-user-gesture-required']});
  const page = await b.newPage();
  await page.goto(mock.base + '/frame.html');
  return {page, name: path.basename(exe) + ' ' + b.version(), close: () => b.close()};
}

(async () => {
  const dir = media();
  const mock = await require('./mock.js').start({media: dir});
  mock.mediaDir = dir;
  const br = await browser(mock).catch((e) => { console.log('browser probe off: ' + e.message.split('\n')[0]); return null; });
  const P = Perf.make({debug: true, load: () => [], save() {}});
  const rows = [];
  for (const sc of SC) {
    if (ONLY && !ONLY.some((o) => sc.id.indexOf(o) === 0 || sc.src === o)) continue;
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(await once(sc, mock, P, br && br.page));
    const fails = runs.filter((r) => !r.ok), reasons = {};
    fails.forEach((r) => { reasons[r.why] = (reasons[r.why] || 0) + 1; });
    const n = (k) => med(runs.map((r) => r.calls[k] || 0));
    const row = {id: sc.id, app: 'web', src: sc.src, path: sc.path, what: sc.what, n: runs.length, ok: runs.length - fails.length, failRate: fails.length / runs.length, reasons,
      resolve: {median: med(runs.map((r) => r.resolve)), worst: worst(runs.map((r) => r.resolve))},
      first128k: {median: med(runs.map((r) => r.first128k)), worst: worst(runs.map((r) => r.first128k))},
      firstFrame: {median: med(runs.map((r) => r.firstFrame)), worst: worst(runs.map((r) => r.firstFrame))},
      frameOnly: med(runs.map((r) => r.frameOnly)), frameWhy: (runs.find((r) => r.frameWhy) || {}).frameWhy || '',
      rdCalls: n('rd'), rdDeleted: n('rd_deleted'), note: (runs.find((r) => r.note) || {}).note || ''};
    rows.push(row);
    console.log((row.id + ' '.repeat(30)).slice(0, 30), 'ok', row.ok + '/' + row.n, 'resolve', row.resolve.median, '128k', row.first128k.median, 'frame', row.firstFrame.median, JSON.stringify(reasons));
  }
  if (br) await br.close();
  let kodi = null;
  if (!arg('no-kodi', false) && !ONLY) {
    const tmp = path.join(os.tmpdir(), 'telenova-bench-kodi-' + process.pid + '.json');
    const k = spawn('python', [path.join(HERE, 'run_kodi.py'), '--mock', mock.base, '--alt', mock.alt || mock.base, '--runs', String(RUNS), '--out', tmp], {stdio: 'inherit'});
    const code = await new Promise((r) => k.on('exit', r));
    if (code === 0) { kodi = JSON.parse(fs.readFileSync(tmp, 'utf8')); fs.unlinkSync(tmp); } else console.log('run_kodi.py failed: ' + code);
  }
  await mock.close();
  const all = rows.concat(kodi ? kodi.scenarios : []);
  const result = {v: 1, at: new Date().toISOString(), runs: RUNS, node: process.version, platform: process.platform + ' ' + os.release(), cpu: os.cpus()[0].model.trim(),
    simulated: 'every remote side is src/qa/v10/bench/mock.js on 127.0.0.1; latencies are the mock defaults below', mockDefaults: require('./mock.js').DEFAULTS(),
    browser: br ? br.name + ' (headless, bare <video>)' : null, python: kodi ? kodi.python : null,
    metrics: {resolve: 'press -> playable address in hand (or failure known), ms', first128k: 'press -> first 128 KB of the media read (tg: part 0, 512 KB, delivered to the service-worker bridge; kodi: router.range_check answered), ms',
      firstFrame: 'press -> requestVideoFrameCallback of a bare <video> in the headless browser (not player.js), ms'},
    scenarios: all, webAggregate: P.aggregate(), kodiAggregate: kodi ? kodi.aggregate : null};
  const base = arg('baseline', false) ? path.join(HERE, 'baseline') : path.resolve(String(arg('out', path.join(HERE, 'out', 'run'))));
  fs.mkdirSync(path.dirname(base), {recursive: true});
  fs.writeFileSync(base + '.json', JSON.stringify(result, null, 1));
  const f = (v) => (v == null ? '-' : String(v));
  const md = ['# Link benchmark - ' + result.at.slice(0, 10) + ' (N=' + RUNS + ' per scenario, simulated network)', '',
    'All remote sides are the local mock; the numbers compare builds, they are not real-line numbers. ms = median / worst.',
    'Browser: ' + (result.browser || 'not used (no --pw): no first-frame column') + '. Node ' + result.node + (result.python ? ', Python ' + result.python : '') + '.', '',
    '| scenario | app | source | what | ok | resolve | first 128 KB | first frame | RD calls | failure reason |', '|---|---|---|---|---|---|---|---|---|---|']
    .concat(all.map((r) => '| ' + [r.id, r.app, r.src, r.what, r.ok + '/' + r.n, f(r.resolve.median) + ' / ' + f(r.resolve.worst), f(r.first128k.median) + ' / ' + f(r.first128k.worst),
      f(r.firstFrame.median) + ' / ' + f(r.firstFrame.worst) + (r.frameWhy ? ' (' + r.frameWhy + ')' : ''), f(r.rdCalls) + (r.rdDeleted ? ' (' + r.rdDeleted + ' del)' : ''),
      Object.keys(r.reasons).map((k) => k + ' x' + r.reasons[k]).join(', ') + (r.note ? (Object.keys(r.reasons).length ? '; ' : '') + r.note : '')].join(' | ') + ' |'));
  fs.writeFileSync(base + '.md', md.join('\n') + '\n');
  console.log('written: ' + base + '.json , ' + base + '.md');
})().catch((e) => { console.error(e); process.exit(1); });
