'use strict';
// V10 link benchmark - a local, repeatable measurement of "a press until it can play", per source type, with the bad
// cases. No account, no internet: every remote side is mock.js on 127.0.0.1 (its latencies are SETTINGS, so the
// numbers compare one build with another - they are not what a real line gives).
//
//   node src/qa/v10/bench/bench.js [--runs 5] [--only rd,tg] [--pw %TEMP%\pw] [--browser <chrome/edge.exe>] [--no-kodi]
//                                  [--out src/qa/v10/bench/out/run] [--baseline] [--no-page]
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
//   orphans     (V10 P0) torrents the press left in the mock RD account that the app does not keep on purpose
// Full-page rows (V10 P0, id *_page; with --pw, off with --no-page): the REAL app (web/index.html served by the mock,
// its service worker registered) plays through web/player.js; firstFrame = press -> the player's own first_frame mark.
// The Telegram row goes through tgplay.js + the service-worker bridge with the GramJS client mocked (as in webTg).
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
// V10 P1: --match off | on forces the linkspec flag `match` (linkcore.matchFile in the file pickers); without it the
// flag of src/shared/linkspec.json decides, as in the app
const MATCH = arg('match', '') === 'off' ? false : arg('match', '') === 'on' ? true : null;
const JOURNAL = arg('journal', '') === 'off' ? false : arg('journal', '') === 'on' ? true : null;   // V10 P2: forces the flag `journal`
const RDCORE = arg('rdcore', '') === 'off' ? false : arg('rdcore', '') === 'on' ? true : null;      // V10 P3: forces the flag `rdcore`
const P2P10 = arg('p2p', '') === 'on';                                  // V10 P8: the flag `p2p` (torrent rows)
const PREP = arg('preresolve', '') === 'off' ? false : arg('preresolve', '') === 'on' ? true : null;   // V10 P5: forces the flag `preresolve` (it needs rdcore on)
const MB = 1048576;
const DL = 'https://dl.bench.invalid';             // rd.js accepts only an https download address; fetched from the mock
const TOKEN = 'BENCH' + '0'.repeat(27);            // not a real token: the mock accepts any
const now = () => performance.now();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const S = require(path.join(WEB, 'sources.js'));
const T = require(path.join(WEB, 'torrent.js'));
if (T.matchFlag) T.matchFlag(MATCH);
const Perf = require(path.join(WEB, 'perf.js'));
const MS = require(path.join(WEB, 'mysources.js'));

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
  // V10 P0: the same clip as 2 s MPEG-TS pieces for the live HLS list (seg000.ts ...)
  if (!fs.existsSync(path.join(dir, 'seg000.ts'))) {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(dir, 'clip.mp4'), '-c', 'copy', '-bsf:v', 'h264_mp4toannexb', '-f', 'segment', '-segment_time', '2',
      '-segment_format', 'mpegts', path.join(dir, 'seg%03d.ts')], {stdio: 'inherit'});
    if (r.status !== 0) throw new Error('ffmpeg failed for the HLS pieces');
  }
  return dir;
}

// ---------------------------------------------------------------------- the app's modules
function webRd(mock) {
  const providers = {}, store = {rd_token: TOKEN};
  if (MATCH != null) store.link_v10_match = MATCH;
  if (JOURNAL != null) store.link_v10_journal = JOURNAL;
  if (RDCORE != null) store.link_v10_rdcore = RDCORE;
  if (PREP != null) store.link_v10_preresolve = PREP;
  const TN = {i18n: {add() {}}, t: (k, ...a) => k + (a.length ? ':' + a.join(',') : ''), esc: String, get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; },
    registerProvider: (name, impl) => { providers[name] = impl; }, provider: async (name) => providers[name] || null, loadScript: async () => {}, load: async () => {}, log() {},
    settings: {get: (k, d) => d}};
  const box = {TN, console, setTimeout, clearTimeout, setInterval, clearInterval, fetch, URL, URLSearchParams, AbortController, Promise, Date, Math, JSON, Object, Array, String, Number, Error, RegExp,
    location: {hostname: '127.0.0.1', protocol: 'http:', href: mock.base + '/'}, localStorage: {getItem: (k) => (k === 'tn_dev_rd' ? mock.base : null), setItem() {}},
    document: {getElementById: () => null, body: {contains: () => false}}, navigator: {userAgent: 'bench'}};
  box.self = box; box.window = box; box.globalThis = box;
  vm.createContext(box);
  for (const f of ['linkspec.js', 'linkcore.js', 'rd.js', 'rdv.js']) vm.runInContext(fs.readFileSync(path.join(WEB, f), 'utf8'), box, {filename: f});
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
  const f = await c.app.rd.resolve(row, {say: () => true, maxWait: 600000, want: o && o.want, cut: !(o && o.wait)});   // cut (V10 P3, read only with rdcore): what sources.js passes when another link exists. want: what sources.js passes since V10 P1 (the request)
  return {url: f.url, name: f.name};
};
// V10 P3: the pressed hash row fails, the next link of the list (a direct address) starts - what sources.js play() does
const rdNext = () => async (c) => {
  try { return await rdHash()(c); } catch (e) { return {url: c.mock.base + '/media/clip.mp4', note: 'next link after ' + codeOf(e), want: -1}; }
};
// V10 P1: an [RD+] row of a pack pressed for an episode (sources.js passes the request as `want`)
const rdvWant = (o) => async (c) => {
  const row = {url: DL + '/addon/resolve/realdebrid/' + TOKEN + '/' + H(0xa1) + (o.fi == null ? '' : '/' + o.fi) + '/' + o.file, label: '[RD+] Bench 1080p', status: 'cached', group: 'rd', size: 0};
  const v = await c.app.Rdv.resolve(row, {timeout: 6000, want: o.want});
  if (v && (v.why === 'pack_no_match' || v.why === 'file_mismatch')) return {fail: v.why};
  if (v && ({removed: 1, gone: 1, notcached: 1, placeholder: 1})[v.v]) return {fail: 'rd_' + v.v};
  if (!v || !v.play || v.fallback) return {fail: 'rd_' + ((v && v.v) || 'null') + '_fallback'};
  return {url: v.play, name: (v.file && v.file.name) || '', note: v.v, want: -1};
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
  const eng = T.torrServer({url: c.mock.base + '/ts', https: false, fetch, v10: P2P10});
  const row = Object.assign({hash: H(0xbeef), label: 'Bench.Film.2024.1080p', file: 'Bench.Film.2024.1080p.mkv', fileIdx: 0, size: 2400 * MB}, o && o.row);
  if (o && o.check) {                                         // what the link sheet does before any press (top 3 rows)
    await T.checkTop([row], eng, {on: true, noticeAt: 1, vpnRequired: false, vpn: null, engine: eng}, {q: o.q, metaMs: P2P10 ? T.META_V10 + 100 : 0});
    c.mark('p2p_check');
    if (!row.p2p || row.p2p.state !== 'verified') return {fail: 'p2p_' + ((row.p2p && row.p2p.why) || 'unknown')};
    if (o.press) { await wait(200); press(c); }               // the viewer presses after the check (its drop has landed)
  } else if (P2P10) {                                         // what web/p2p.js open() does with a row not checked yet
    const v = await T.pressCheck(eng, row, o && o.q);
    if (v.state !== 'verified') return {fail: 'p2p_' + v.why};
    row.p2p = v;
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

// ---------------------------------------------------------------------- V10 P0: the cases the first baseline had no row for
const rdvRow = (h) => ({url: DL + '/addon/resolve/realdebrid/' + TOKEN + '/' + h + '/0/Bench.Film.2024.1080p.mkv', label: '[RD+] Bench 1080p', status: 'cached', group: 'rd', size: 0});
const rdvOut = (v, row) => {
  if (v && ({removed: 1, gone: 1, notcached: 1, placeholder: 1})[v.v]) return {fail: 'rd_' + v.v};
  const play = v && v.play ? v.play : row.url;
  return {url: play, note: v ? v.v + (v.fallback ? '+fallback' : '') : 'null', want: play === row.url ? row.size : -1};
};
const press = (c) => { c.calls0 = c.mock.stats().rd || 0; c.shift = now(); };          // the measured press starts here
// the viewer leaves `at` ms after the press of an info-hash row. sources.js play() hands rd.resolve no AbortSignal:
// leaving is seen only when say() finds the sheet gone, and rd.js looks at that only while it waits for a download
const abortHash = (at) => async (c) => {
  let gone = false;
  const tm = setTimeout(() => { gone = true; }, at);
  try { await c.app.rd.resolve({hash: H(0xc0de), label: 'Bench.Film.2024.1080p'}, {say: () => !gone, maxWait: 600000}); } catch (e) { if (codeOf(e) !== 'closed') return {fail: codeOf(e)}; } finally { clearTimeout(tm); }
  return {done: true, note: 'left ' + at + ' ms after the press'};
};
// the link sheet of 9.4.9 with RD rows (sources.js rdvKick): verify() + the top-3 pre-check start when it opens;
// closing it aborts the pre-check and runs cleanup()
const sheetOpen = (c, rows) => {
  const ctl = new AbortController();
  const jobs = [c.app.Rdv.verify(rows, {signal: ctl.signal, onVerdict() {}}).catch(() => null), c.app.Rdv.pre(rows, {title: 'Bench Film', signal: ctl.signal}).catch(() => null),
    c.app.Rdv.prepare ? c.app.Rdv.prepare(rows[0], {signal: ctl.signal}).catch(() => null) : null];   // V10 P5: sources.js prep(); without the flag it does nothing
  return {close: async () => { ctl.abort(); await Promise.resolve(c.app.Rdv.cleanup()).catch(() => 0); await Promise.all(jobs); }};
};
const abortSheet = (at) => async (c) => {
  const sh = sheetOpen(c, [0xa1, 0xa2, 0xa3].map((n) => rdvRow(H(n))));
  await wait(at);
  await sh.close();
  return {done: true, note: 'sheet closed after ' + at + ' ms'};
};
// the sheet has been open for `dwell` ms (whatever this build does by itself in that time has happened), then the top row
// is pressed. A later step that pre-resolves the top row needs no change here: its work belongs to the open sheet.
const preResolved = (dwell) => async (c) => {
  const row = rdvRow(H(0xa1)), sh = sheetOpen(c, [row]);
  await wait(dwell);
  press(c);
  const v = await c.app.Rdv.resolve(row, {timeout: 6000});
  c.after = () => sh.close();
  return rdvOut(v, row);
};
// V10 P5: the press lands while the row is being resolved ahead: adopt, the sheet's work stops, resolve (sources.js play)
const pressEarly = (at) => async (c) => {
  const row = rdvRow(H(0xa1)), sh = sheetOpen(c, [row]);
  await wait(at);
  press(c);
  if (c.app.Rdv.adopt) c.app.Rdv.adopt(row);
  sh.close();
  return rdvOut(await c.app.Rdv.resolve(row, {timeout: 6000}), row);
};
// two candidates, the first one is bad (its download address answers 404). 9.4.9 tries them one after the other
// (linkChain): resolve 1, test 1, resolve 2. `resolve` = until the address that works is in hand
const raceTwo = () => async (c) => {
  const a = await c.app.rd.resolve({hash: H(0xbad1), label: 'Bench.Film.2024.1080p'}, {say: () => true, maxWait: 600000});
  const pa = await probe(c.mock, a.url, -1);
  if (pa.ok) return {url: a.url, name: a.name, note: 'candidate 1 played'};
  const b = await c.app.rd.resolve({hash: H(0xc0de), label: 'Bench.Film.2024.1080p'}, {say: () => true, maxWait: 600000});
  return {url: b.url, name: b.name, note: 'one after the other; candidate 1: ' + pa.why};
};
// episode 3 of a pack was resolved (not timed); the press that is timed is episode 4 of the same pack, same session
const nextEp = () => async (c) => {
  const row = (e) => ({hash: H(0xc0de), label: 'Bench.Show.S01', file: 'Bench.Show.S01E0' + e + '.1080p.mkv', fileIdx: e - 1});
  await c.app.rd.resolve(row(3), {say: () => true, maxWait: 600000});
  press(c);
  const f = await c.app.rd.resolve(row(4), {say: () => true, maxWait: 600000});
  return {url: f.url, name: f.name};
};
// two devices on one account. A resolves a row (its torrent stays in the account), B presses the same row (timed),
// then A cleans up with the sweep this build has. B's address is tested AFTER the sweep.
const twoSweep = () => async (c) => {
  const A = c.app, B = webRd(c.mock), row = rdvRow(H(0xa1));
  c.apps = [B];
  const va = await A.Rdv.resolve(row, {timeout: 6000});
  if (!va || !va.play || va.fallback) return {fail: 'a_' + ((va && va.v) || 'null')};
  press(c);
  const vb = await B.Rdv.resolve(Object.assign({}, row), {timeout: 6000});
  const out = rdvOut(vb, row);
  out.resolveMs = now() - c.shift;
  // V10 P2: A's sweep runs as if A's keep time had passed (inUseMin + 1 min; with the flag off 24 h + 1 min), so the
  // delete really happens. B's address is then tested; when it died, B presses the row again once (what a player
  // failover does) and that address is the one measured
  const ahead = ((JOURNAL === false ? 24 * 60 : 240) + 1) * 60000;
  const n = await Promise.resolve(A.Rdv.sweep({ahead})).catch(() => -1);
  out.note = (out.note || '') + '; A swept ' + n;
  if (out.url && n > 0) {
    const pb = await probe(c.mock, out.url, -1);
    if (!pb.ok) {
      const v2 = await B.Rdv.resolve(Object.assign({}, row), {timeout: 6000, failed: out.url});   // rule 4: the dead address is named
      const o2 = rdvOut(v2, row);
      if (o2.fail) return Object.assign(o2, {note: out.note + '; B lost its address (' + pb.why + ') and the press again failed'});
      out.url = o2.url; out.note += '; B lost its address (' + pb.why + '), pressed again: ' + o2.note;
    } else out.note += '; B still plays';
  }
  return out;
};
// both devices press `k` different cached rows back to back; the mock counts the account's 250 requests a minute
const twoRate = (k) => async (c) => {
  const A = c.app, B = webRd(c.mock);
  c.apps = [B];
  let soft = 0;
  const run = async (app, base) => { for (let i = 0; i < k; i++) { const row = rdvRow(H(base + i)); const v = await app.Rdv.resolve(row, {timeout: 6000}).catch(() => null); if (!v || !v.play || v.fallback) soft++; } };
  await Promise.all([run(A, 0x5000), run(B, 0x6000)]);
  const n = c.mock.stats().rd_429 || 0;
  const note = (2 * k) + ' presses, ' + n + ' x 429, ' + soft + ' without an RD address';
  return n ? {fail: 'rd_429', note} : {done: true, note};
};
// live TV: the list, then the first piece (no player here: hls.js is not part of the repository)
const hlsLive = () => async (c) => {
  const u = c.mock.base + '/hls/live.m3u8', r = await fetch(u);
  if (!r.ok) return {fail: 'http_' + r.status};
  const first = (await r.text()).split(/\r?\n/).find((l) => l && l[0] !== '#');
  c.mark('list');
  return first ? {url: new URL(first, u).href, want: -1, noFrame: true, note: 'list + first piece'} : {fail: 'empty_list'};
};
// a viewer's own source: an M3U list (web/mysources.js parseM3u), then its entry
const mysrcM3u = () => async (c) => {
  const r = await fetch(c.mock.base + '/mysrc/list.m3u');
  if (!r.ok) return {fail: 'http_' + r.status};
  const rows = MS.parseM3u(await r.text());
  c.mark('list');
  const row = rows.find((x) => /clip\.mp4/.test(x.url || ''));
  return row ? {url: row.url, want: -1, note: rows.length + ' entries, ' + row.kind} : {fail: 'no_row'};
};
// a media-server file: the address with the server key added the way mysources.js playUrl adds it (api_key=)
const mysrcKey = (key) => async (c) => ({url: c.mock.base + '/mysrc/jf/Videos/42/stream.mp4?static=true' + (key ? '&api_key=' + encodeURIComponent(key) : ''), want: -1});
// an archive.org item: the metadata hop, the file rule of sources.js iaBest (copied: it is not exported), the file
const IA_EXT = {mp4: 3, m4v: 3, webm: 2, ogv: 1};
function iaBest(files) {
  let best = null, bs = -1;
  for (const f of files || []) {
    const ext = String(f.name || '').toLowerCase().split('.').pop();
    if (!IA_EXT[ext] || /\.(ia|thumbs)\b|_thumb|sample/i.test(f.name)) continue;
    const size = +f.size || 0, score = IA_EXT[ext] * 1e13 + (/h\.?264|mpeg4/i.test(f.format || '') ? 5e12 : 0) + size;
    if (score > bs) { bs = score; best = {name: f.name, size}; }
  }
  return best;
}
const iaMeta = () => async (c) => {
  const id = 'bench_film', r = await fetch(c.mock.base + '/ia/metadata/' + id);
  if (!r.ok) return {fail: 'http_' + r.status};
  const b = iaBest((await r.json()).files);
  c.mark('ia_meta');
  return b ? {url: c.mock.base + '/ia/download/' + id + '/' + b.name.split('/').map(encodeURIComponent).join('/'), want: -1, note: b.name} : {fail: 'no_file'};
};

const SC = [
  // ---- Real-Debrid, an info-hash row (sources.js play(): rd.resolve)
  {id: 'rd_hash_cached', src: 'rd', path: 'web rd.js resolve', what: 'cached torrent, 1 file', cfg: {rd: {files: FILM}}, run: rdHash()},
  {id: 'rd_hash_pack_named', src: 'rd', path: 'web rd.js resolve', what: 'cached 6-episode pack, row names E03', cfg: {rd: {files: PACK}}, run: rdHash({row: {file: 'Bench.Show.S01E03.1080p.mkv', fileIdx: 2}}), expect: /S01E03/},
  {id: 'rd_hash_pack_wrong_episode', src: 'rd', path: 'web rd.js resolve', what: 'cached pack, row has no file hint (wanted E03)', cfg: {rd: {files: PACK}}, run: rdHash(), expect: /S01E03/},
  // V10 P1: the same pack when the press says which episode (the request sources.js has had all along)
  {id: 'rd_hash_pack_want', src: 'rd', path: 'web rd.js resolve', what: 'cached pack, no file hint, the press names S01E03', cfg: {rd: {files: PACK}}, run: rdHash({want: {type: 'tv', season: 1, episode: 3}}), expect: /S01E03/},
  {id: 'rd_hash_pack_hint_wrong', src: 'rd', path: 'web rd.js resolve', what: 'cached pack, the row names E05, the press names S01E03', cfg: {rd: {files: PACK}}, run: rdHash({row: {file: 'Bench.Show.S01E05.1080p.mkv', fileIdx: 4}, want: {type: 'tv', season: 1, episode: 3}}), expect: /S01E03/},
  {id: 'rd_hash_pack_absent', src: 'rd', path: 'web rd.js resolve', what: 'cached pack, the press names S01E09 (not in it)', cfg: {rd: {files: PACK}}, run: rdHash({want: {type: 'tv', season: 1, episode: 9}}), expect: /S01E09/},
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
  {id: 'rdv_pack_want', src: 'rd', path: 'web rdv.js resolve', what: 'cached pack, address names no file, the press names S01E03', cfg: {rd: {files: PACK}}, run: rdvWant({fi: null, file: 'Bench.Show.S01.1080p.mkv', want: {type: 'tv', season: 1, episode: 3}}), expect: /S01E03/},
  {id: 'rdv_pack_hint_wrong', src: 'rd', path: 'web rdv.js resolve', what: 'cached pack, address names file 4 (E05), the press names S01E03', cfg: {rd: {files: PACK}}, run: rdvWant({fi: 4, file: 'video.mkv', want: {type: 'tv', season: 1, episode: 3}}), expect: /S01E03/},
  {id: 'rdv_pack_name_wrong', src: 'rd', path: 'web rdv.js resolve', what: 'the address itself names S01E05, the press names S01E03 (no RD call expected)', cfg: {rd: {files: PACK}}, run: rdvWant({fi: 4, file: 'Bench.Show.S01E05.1080p.mkv', want: {type: 'tv', season: 1, episode: 3}}), expect: /S01E03/},
  {id: 'rdv_uncached', src: 'rd', path: 'web rdv.js resolve', what: 'not cached on RD', cfg: {rd: {mode: 'uncached', files: FILM}}, run: rdv()},
  {id: 'rdv_removed', src: 'rd', path: 'web rdv.js resolve', what: 'infringing file (403 / code 35)', cfg: {rd: {mode: 'infringing', files: FILM}}, run: rdv()},
  {id: 'rd_next_429', src: 'rd', path: 'web rd.js resolve + next link', what: 'rate-limited account, the list has a direct link', cfg: {rd: {mode: 'rate', files: FILM}}, run: rdNext()},
  {id: 'rd_next_uncached', src: 'rd', path: 'web rd.js resolve + next link', what: 'not cached, the list has a direct link', cfg: {rd: {mode: 'uncached', files: FILM}}, run: rdNext()},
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
  {id: 'torrent_checked_press', src: 'torrent', path: 'web torrent.js checkTop', what: 'checked row, timed from the press; a dropped swarm is joined again', cfg: {ts: {cold: true}}, run: torr({check: true, press: true})},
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
  // ---- V10 P0 (baseline v2). Rows above this line are the rows of baseline v1 and must stay as they are.
  {id: 'abort_mid_resolve', src: 'rd', path: 'web rd.js resolve', what: 'cached torrent, the viewer leaves 200 ms after the press', cfg: {rd: {files: FILM}}, run: abortHash(200), gate: 'orphans'},
  {id: 'abort_mid_wait', src: 'rd', path: 'web rd.js resolve', what: 'not cached, the viewer leaves while it waits (1 s)', cfg: {rd: {mode: 'uncached', files: FILM}}, run: abortHash(1000), gate: 'orphans', cap: 12000},
  {id: 'abort_sheet_precheck', src: 'rd', path: 'web rdv.js verify + pre + cleanup', what: 'link sheet with 3 RD rows, closed after 300 ms', cfg: {rd: {files: FILM}}, run: abortSheet(300), gate: 'orphans'},
  {id: 'pre_resolved_press', src: 'rd', path: 'web rdv.js verify + pre, resolve', what: 'sheet open 2.5 s, then the top row is pressed', cfg: {rd: {files: FILM}}, run: preResolved(2500)},
  {id: 'press_while_preparing', src: 'rd', path: 'web rdv.js prepare, adopt, resolve', what: 'the top row is pressed 200 ms after the sheet began to resolve it', cfg: {rd: {files: FILM}}, run: pressEarly(200), gate: 'orphans'},
  {id: 'race_two', src: 'rd', path: 'web rd.js resolve x2', what: 'candidate 1 answers 404, candidate 2 is fine', cfg: {rd: {files: FILM}, media: {byHash: {[H(0xbad1)]: {status: 404}}}}, run: raceTwo()},
  {id: 'next_episode', src: 'rd', path: 'web rd.js resolve', what: 'E03 of a pack was played, E04 is pressed', cfg: {rd: {files: PACK}}, run: nextEp(), expect: /S01E04/},
  {id: 'two_clients_sweep', src: 'rd', path: 'web rdv.js resolve x2 + sweep', what: 'device A keeps a torrent, B plays it, A sweeps', cfg: {rd: {files: FILM}}, run: twoSweep()},
  {id: 'two_clients_sweep_link_dies', src: 'rd', path: 'web rdv.js resolve x2 + sweep', what: 'the same; a deleted torrent kills its download address', cfg: {rd: {files: FILM, dieOnDelete: true}}, run: twoSweep()},
  {id: 'two_clients_rate', src: 'rd', path: 'web rdv.js resolve x60', what: '2 devices x 30 cold presses back to back (250 / minute account)', cfg: {rd: {files: FILM}}, run: twoRate(30), cap: 90000},
  {id: 'hls_live', src: 'hls', path: 'fetch list + range read', what: 'live HLS: list, then the first piece', cfg: {}, run: hlsLive()},
  {id: 'mysrc_direct', src: 'mysrc', path: 'fetch + web mysources.js parseM3u', what: 'own M3U list, then its entry', cfg: {}, run: mysrcM3u()},
  {id: 'mysrc_direct_key', src: 'mysrc', path: 'range read', what: 'media-server file, key in the address', cfg: {mysrc: {key: 'BENCHKEY'}}, run: mysrcKey('BENCHKEY')},
  {id: 'mysrc_direct_key_missing', src: 'mysrc', path: 'range read', what: 'media-server file, no key (401)', cfg: {mysrc: {key: 'BENCHKEY'}}, run: mysrcKey('')},
  {id: 'ia_meta', src: 'ia', path: 'fetch + iaBest copy + range read', what: 'archive item: metadata, then the file', cfg: {}, run: iaMeta()},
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
  const out = {resolve: Math.round(res.resolveMs != null ? res.resolveMs : now() - t0), first128k: null, firstFrame: null, ok: false, why: '', note: res.note || '', calls: mock.stats()};
  if (c.calls0 != null) out.pressCalls = (out.calls.rd || 0) - c.calls0;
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
      if (page && out.ok && !res.noFrame) {
        // a new address every time: the browser keeps media it already read (same address) and would answer from memory
        const fr = await page.evaluate(([u]) => window.benchPlay(u, 15000), [pr.real + (pr.real.indexOf('?') < 0 ? '?' : '&') + 'bust=' + (++bust)]);
        if (fr && fr.out === 'playing') { out.firstFrame = Math.round(now() - t0); out.frameOnly = (fr.st.find((s) => s.s === 'first_frame') || {}).t; } else out.frameWhy = (fr && fr.why) || 'no_frame';
      }
    }
  }
  // V10 P0: what the press left in the account. A delete that was sent without being awaited gets 250 ms to land;
  // c.after = what the app does next by itself (the sheet closing). Kept on purpose = the ids in the app's own ledger
  // (rdv.js 'rdv_added': its sweep deletes them 24 h after their last use); rd.js (info-hash rows) has no ledger in 9.4.9
  if (c.after) { try { await c.after(); } catch (e) { /* counted as it is */ } }
  await wait(250);
  Object.assign(out, leftOf(mock, [c.app].concat(c.apps || [])));
  if (sc.gate === 'orphans' && out.ok && out.orphans) { out.ok = false; out.why = 'orphans'; }
  if (out.ok) { if (out.firstFrame != null) P.mark('first_frame'); P.mark('playing'); P.end('playing'); } else P.fail(out.why || 'failed');
  return out;
}
// V10 P2: rd.js keeps its own journal (rd_journal) next to rdv.js's rdv_added
const ledger = (app) => [].concat(Object.keys((app && app.store && app.store.rdv_added) || {}), Object.keys((app && app.store && app.store.rd_journal) || {}));
function leftOf(mock, apps) {
  const keep = [].concat(...apps.map(ledger)), left = mock.left();
  return {orphans: left.filter((t) => keep.indexOf(t.id) < 0).length, kept: left.filter((t) => keep.indexOf(t.id) >= 0).length};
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
  return {page, b, name: path.basename(exe) + ' ' + b.version(), close: () => b.close()};
}

// ---------------------------------------------------------------------- V10 P0: the full page (the real app + player.js)
// One tab holds web/index.html from the mock (http://127.0.0.1 is a secure context: the service worker registers).
// Nothing but 127.0.0.x is reachable from it. window.benchPage(o) = one press: TNPerf.begin, player.open(o), and the
// time of every stage the app marks until first_frame (the player's own requestVideoFrameCallback mark).
const PAGE_FN = `window.benchPage = function (o, limit) {
  return new Promise(function (done) {
    var P = window.TNPerf, stages = {}, t0 = 0, over = false, pl = null;
    var real = P.mark;
    function end(out, why) {
      if (over) return; over = true; clearTimeout(tm); P.mark = real;
      var eng = '';
      try { var v = document.querySelector('video'); eng = v && v.currentSrc ? (/^blob:/.test(v.currentSrc) ? 'blob' : 'src') : 'none'; } catch (e) { eng = ''; }
      try { if (pl && pl.close) pl.close(); } catch (e) { /* closed */ }
      setTimeout(function () { done({out: out, why: why || '', stages: stages, eng: eng}); }, 150);
    }
    var tm = setTimeout(function () { end('error', 'timeout'); }, limit || 20000);
    P.mark = function (stage) {
      if (t0 && stages[stage] == null) stages[stage] = Math.round(performance.now() - t0);
      var r = real.apply(P, arguments);
      if (stage === 'first_frame') end('playing');
      if (stage === 'error') end('error', String((arguments[1] && arguments[1].x) || 'player_error').replace(/[^a-z0-9_]/gi, '_').slice(0, 40));
      return r;
    };
    Promise.all([TN.provider('player'), o.tg ? TN.provider('tgplay') : null]).then(function (a) {
      pl = a[0];
      P.debug(true);
      t0 = performance.now();
      var id = P.begin(o.tg ? 'tg' : 'link', {src: o.src || 'direct', from: 'bench'});
      P.mark('click');
      return pl.open(Object.assign({title: 'Bench', perf: id, probe: null, pre: null}, o.tg ? {tg: o.tg} : {url: o.url, mime: o.mime || ''}));
    }).catch(function (e) { end('error', String((e && (e.code || e.message)) || e).slice(0, 60)); });
  });
};
`;
// the stand-in for web/tg.js in the full-page run (the mock serves it under that name): no login, no GramJS; the
// "client" reads the mock's /tg/part the way webTg() above does. Everything after TN.tg() is the app's own code.
const TG_STUB = `(function () {
  var size = 0, big = function (v) { return {v: v, multiply: function (x) { return big(v * x); }, add: function (x) { return big(v + x); }, toString: function () { return String(v); }}; };
  var client = {
    getMessages: function (peer, q) {
      return fetch('/tg/info').then(function (r) { return r.json(); }).then(function (j) {
        size = +j.size || 0;
        return [{id: q.ids, peerId: peer, media: {document: {className: 'Document', id: 'd' + q.ids, accessHash: 'h', fileReference: 'r', dcId: 2, size: big(size), mimeType: 'video/mp4',
          attributes: [{className: 'DocumentAttributeFilename', fileName: 'Bench.Film.mp4'}]}}}];
      });
    },
    iterDownload: function (q) {
      var fin = false, it = {};
      it[Symbol.asyncIterator] = function () { return it; };
      it.next = function () {
        if (fin) return Promise.resolve({done: true, value: undefined});
        fin = true;
        return fetch('/tg/part?offset=' + q.offset.v + '&limit=' + q.requestSize).then(function (r) {
          if (r.status === 420) return r.json().then(function (j) { throw Object.assign(new Error(j.error), {errorMessage: j.error, seconds: j.wait}); });
          return r.arrayBuffer().then(function (b) { return {done: false, value: new Uint8Array(b)}; });
        });
      };
      it.return = function () { fin = true; return Promise.resolve({done: true, value: undefined}); };
      return it;
    }
  };
  var TG = {client: function () { return Promise.resolve(client); }, touch: function () {}, health: function () { return Promise.resolve(true); }};
  window.GramJS = window.GramJS || {Api: {InputDocumentFileLocation: function (x) { Object.assign(this, x); }}};
  // only what the shell (app.js loadTg / drawMe) touches; nothing tgplay.js treats as optional (TG.line, TG.flood ...)
  TG.init = function () {}; TG.on = function () {}; TG.poke = function () {}; TG.panel = function () {}; TG.ready = function () { return true; };
  TG.state = function () { return {status: 'on', connected: true, ready: true, error: ''}; };
  window.TG = TG;
})();`;
async function appPage(mock, br) {
  const ctx = await br.b.newContext({viewport: {width: 1280, height: 720}});
  await ctx.route((u) => !/^127\.0\.0\.\d+$/.test(u.hostname), (r) => r.abort());          // no internet from the app page
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 120)));
  await page.goto(mock.base + '/web/index.html', {waitUntil: 'load'});
  await page.waitForFunction(() => !!(window.TN && window.TN.provider && window.TNPerf), null, {timeout: 20000});
  // the worker: registered the way tgplay.js swReady() does it, then a reload so that it controls the page from the start
  const sw = await page.evaluate(async () => {
    if (!navigator.serviceWorker || !window.isSecureContext) return 'no_sw';
    await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    return 'ok';
  });
  if (sw === 'ok') {
    await page.reload({waitUntil: 'load'});
    await page.waitForFunction(() => !!(window.TN && window.TN.provider && window.TNPerf), null, {timeout: 20000});
  }
  const ctlOk = await page.evaluate(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller));
  await page.evaluate(PAGE_FN);
  return {page, sw: sw === 'ok' && ctlOk, errs, close: () => ctx.close()};
}
// what is resolved in Node (the same code as the rows above) and what the page then plays. media = the mock's second
// address (127.0.0.2) when it exists: another origin than the page, as a real file host is
const PG = [
  {id: 'direct_mp4_page', src: 'direct', what: 'MP4 through player.js', cfg: {}, run: direct('clip.mp4')},
  {id: 'direct_mkv_page', src: 'direct', what: 'MKV (H.264 + AAC) through player.js', cfg: {}, run: direct('clip.mkv')},
  {id: 'rd_kept_page', src: 'rd', path: 'web rdv.js resolve', what: 'RD row pressed a second time (kept link) through player.js', cfg: {rd: {files: FILM}}, run: rdv({twice: true})},
  {id: 'rd_cold_page', src: 'rd', path: 'web rdv.js resolve', what: 'RD cached, cold press, through player.js', cfg: {rd: {files: FILM}}, run: rdv()},
  {id: 'tg_file_page', src: 'tg', what: 'Telegram: tgplay.js + service-worker bridge + player.js, 110 ms a part', cfg: {}, tg: true},
  {id: 'tg_slow_first_part_page', src: 'tg', what: 'Telegram through the page, part 0 after 2.5 s', cfg: {tg: {firstMs: 2500}}, tg: true},
];
let pgMsg = 100;
async function oncePage(sc, mock, ap) {
  mock.set(Object.assign({dlBase: DL}, sc.cfg));
  const c = {mock, app: null, mark() {}, shift: 0};
  const out = {resolve: 0, first128k: null, firstFrame: null, ok: false, why: '', note: '', calls: {}, stages: null};
  let o;
  if (sc.tg) o = {tg: {peer: '-1001234', msg: ++pgMsg}, src: 'tg'};                 // a new message every press: nothing is reused
  else {
    if (/rd\.js|rdv\.js/.test(sc.path || '')) c.app = webRd(mock);
    let t0 = now(), res;
    try { res = await capped(sc.run(c), 30000); } catch (e) { res = {fail: codeOf(e)}; }
    if (c.shift) t0 = c.shift;
    out.resolve = Math.round(now() - t0);
    if (res.fail || res.capped || !res.url) { out.why = res.fail || 'no_address'; out.calls = mock.stats(); out.orphans = out.kept = null; return out; }
    const real = String(res.url).indexOf(DL) === 0 ? (mock.alt || mock.base) + String(res.url).slice(DL.length) : String(res.url).replace(mock.base, mock.alt || mock.base);
    o = {url: real + (real.indexOf('?') < 0 ? '?' : '&') + 'bust=' + (++bust), src: sc.src, mime: /\.mkv(\?|$)/.test(real) ? 'video/x-matroska' : 'video/mp4'};
  }
  const fr = await ap.page.evaluate(([x]) => window.benchPage(x, 20000), [o]);
  out.calls = mock.stats();
  out.stages = fr.stages;
  out.note = 'engine: ' + (fr.eng || '?');
  if (fr.out === 'playing') {
    out.ok = true;
    out.firstFrame = out.resolve + fr.stages.first_frame;
    if (sc.tg) { out.resolve = fr.stages.tg_source != null ? fr.stages.tg_source : null; out.first128k = fr.stages.tg_part0 != null ? fr.stages.tg_part0 : null; }
  } else out.why = fr.why || 'no_frame';
  await wait(150);
  Object.assign(out, leftOf(mock, [c.app]));
  return out;
}

(async () => {
  const dir = media();
  const mock = await require('./mock.js').start({media: dir, web: {'tg.js': TG_STUB}});
  mock.mediaDir = dir;
  const br = await browser(mock).catch((e) => { console.log('browser probe off: ' + e.message.split('\n')[0]); return null; });
  const P = Perf.make({debug: true, load: () => [], save() {}});
  const rows = [];
  const rowOf = (sc, runs, app) => {
    const fails = runs.filter((r) => !r.ok), reasons = {};
    fails.forEach((r) => { reasons[r.why] = (reasons[r.why] || 0) + 1; });
    const n = (k) => med(runs.map((r) => r.calls[k] || 0));
    const row = {id: sc.id, app: app || 'web', src: sc.src, path: sc.path, what: sc.what, n: runs.length, ok: runs.length - fails.length, failRate: fails.length / runs.length, reasons,
      resolve: {median: med(runs.map((r) => r.resolve)), worst: worst(runs.map((r) => r.resolve))},
      first128k: {median: med(runs.map((r) => r.first128k)), worst: worst(runs.map((r) => r.first128k))},
      firstFrame: {median: med(runs.map((r) => r.firstFrame)), worst: worst(runs.map((r) => r.firstFrame))},
      frameOnly: med(runs.map((r) => r.frameOnly)), frameWhy: (runs.find((r) => r.frameWhy) || {}).frameWhy || '',
      rdCalls: n('rd'), rdDeleted: n('rd_deleted'), note: (runs.find((r) => r.note) || {}).note || '',
      orphans: {median: med(runs.map((r) => r.orphans)), worst: worst(runs.map((r) => r.orphans))}, kept: med(runs.map((r) => r.kept))};
    if (runs.some((r) => r.pressCalls != null)) row.rdCallsPress = med(runs.map((r) => r.pressCalls));
    if (runs.some((r) => r.stages)) {                      // full-page rows: the median of every stage the app marked
      row.stages = {};
      runs.forEach((r) => Object.keys(r.stages || {}).forEach((k) => { row.stages[k] = 1; }));
      Object.keys(row.stages).forEach((k) => { row.stages[k] = med(runs.map((r) => (r.stages ? r.stages[k] : null))); });
    }
    rows.push(row);
    console.log((row.id + ' '.repeat(30)).slice(0, 30), 'ok', row.ok + '/' + row.n, 'resolve', row.resolve.median, '128k', row.first128k.median, 'frame', row.firstFrame.median, 'orphans', row.orphans.median, JSON.stringify(reasons));
    return row;
  };
  const wanted = (sc) => !ONLY || ONLY.some((o) => sc.id.indexOf(o) === 0 || sc.src === o);
  for (const sc of SC) {
    if (!wanted(sc)) continue;
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(await once(sc, mock, P, br && br.page));
    rowOf(sc, runs);
  }
  let pageInfo = null;
  if (br && !arg('no-page', false) && PG.some(wanted)) {
    const ap = await appPage(mock, br).catch((e) => { console.log('full page off: ' + e.message.split('\n')[0]); return null; });
    if (ap) {
      pageInfo = {serviceWorker: ap.sw};
      for (const sc of PG) {
        if (!wanted(sc)) continue;
        if (sc.tg && !ap.sw) { console.log(sc.id + ': skipped, the service worker does not control the page'); continue; }
        mock.set(Object.assign({dlBase: DL}, sc.cfg));
        await oncePage(Object.assign({}, sc, sc.tg ? {} : {run: direct('clip.mp4'), path: ''}), mock, ap).catch(() => null);      // one unmeasured start: modules and codecs are loaded
        const runs = [];
        for (let i = 0; i < RUNS; i++) runs.push(await oncePage(sc, mock, ap));
        rowOf(Object.assign({path: 'full page: web/player.js'}, sc, {path: (sc.path ? sc.path + ' + ' : '') + 'full page: web/player.js' + (sc.tg ? ' + tgplay.js + sw.js' : '')}), runs, 'web-page');
      }
      pageInfo.pageErrors = ap.errs.length;
      await ap.close();
    }
  }
  if (br) await br.close();
  let kodi = null;
  const KONLY = ONLY ? ONLY.filter((o) => /^k_/.test(o)) : [];
  if (!arg('no-kodi', false) && (!ONLY || KONLY.length)) {
    const tmp = path.join(os.tmpdir(), 'telenova-bench-kodi-' + process.pid + '.json');
    const k = spawn('python', [path.join(HERE, 'run_kodi.py'), '--mock', mock.base, '--alt', mock.alt || mock.base, '--runs', String(RUNS), '--out', tmp, '--match', MATCH == null ? '' : MATCH ? 'on' : 'off', '--journal', JOURNAL == null ? '' : JOURNAL ? 'on' : 'off', '--rdcore', RDCORE == null ? '' : RDCORE ? 'on' : 'off', '--preresolve', PREP == null ? '' : PREP ? 'on' : 'off', '--p2p', P2P10 ? 'on' : '', '--only', KONLY.join(',')], {stdio: 'inherit'});
    const code = await new Promise((r) => k.on('exit', r));
    if (code === 0) { kodi = JSON.parse(fs.readFileSync(tmp, 'utf8')); fs.unlinkSync(tmp); } else console.log('run_kodi.py failed: ' + code);
  }
  await mock.close();
  const all = rows.concat(kodi ? kodi.scenarios : []);
  const result = {v: 2, at: new Date().toISOString(), runs: RUNS, node: process.version, platform: process.platform + ' ' + os.release(), cpu: os.cpus()[0].model.trim(),
    simulated: 'every remote side is src/qa/v10/bench/mock.js on 127.0.0.1; latencies are the mock defaults below', mockDefaults: require('./mock.js').DEFAULTS(),
    browser: br ? br.name + ' (headless, bare <video>)' : null, python: kodi ? kodi.python : null,
    metrics: {resolve: 'press -> playable address in hand (or failure known), ms', first128k: 'press -> first 128 KB of the media read (tg: part 0, 512 KB, delivered to the service-worker bridge; kodi: router.range_check answered), ms',
      firstFrame: 'press -> requestVideoFrameCallback of a bare <video> in the headless browser (not player.js), ms; rows with app web-page: press -> the first_frame mark of web/player.js in the real app page (node-side resolve time added for RD rows)',
      orphans: 'torrents left in the mock RD account after the press that are in no ledger of the app (median / worst). kept = left AND in the app ledger (web rdv.js rdv_added; since V10 P2 also web rd.js rd_journal and the Kodi realdebrid.py journal, flag journal: swept after their keep time)',
      rdCallsPress: 'RD calls from the measured press on (rows where something ran before the press)'},
    page: pageInfo,
    scenarios: all, webAggregate: P.aggregate(), kodiAggregate: kodi ? kodi.aggregate : null};
  const base = arg('baseline', false) ? path.join(HERE, 'baseline') : path.resolve(String(arg('out', path.join(HERE, 'out', 'run'))));
  fs.mkdirSync(path.dirname(base), {recursive: true});
  fs.writeFileSync(base + '.json', JSON.stringify(result, null, 1));
  const f = (v) => (v == null ? '-' : String(v));
  const md = ['# Link benchmark - ' + result.at.slice(0, 10) + ' (N=' + RUNS + ' per scenario, simulated network)', '',
    'All remote sides are the local mock; the numbers compare builds, they are not real-line numbers. ms = median / worst.',
    'Browser: ' + (result.browser || 'not used (no --pw): no first-frame column') + '. Node ' + result.node + (result.python ? ', Python ' + result.python : '') + '.',
    'Rows with app = web-page: the real app page (web/index.html from the mock, service worker ' + (pageInfo ? (pageInfo.serviceWorker ? 'in control' : 'NOT in control') : 'not run') + '), first frame = the first_frame mark of web/player.js.',
    'orphans = torrents left in the mock RD account that are in no ledger of the app; "+N kept" = left and in a ledger of the app (web/rdv.js rdv_added; since V10 P2 web/rd.js rd_journal and the Kodi journal, flag journal), deleted by the sweep after their keep time.', '',
    '| scenario | app | source | what | ok | resolve | first 128 KB | first frame | RD calls | orphans | failure reason |', '|---|---|---|---|---|---|---|---|---|---|---|']
    .concat(all.map((r) => '| ' + [r.id, r.app, r.src, r.what, r.ok + '/' + r.n, f(r.resolve.median) + ' / ' + f(r.resolve.worst), f(r.first128k.median) + ' / ' + f(r.first128k.worst),
      f(r.firstFrame.median) + ' / ' + f(r.firstFrame.worst) + (r.frameWhy ? ' (' + r.frameWhy + ')' : ''), f(r.rdCalls) + (r.rdDeleted ? ' (' + r.rdDeleted + ' del)' : '') + (r.rdCallsPress != null ? ' (' + r.rdCallsPress + ' at press)' : ''),
      r.orphans ? f(r.orphans.median) + (r.orphans.worst !== r.orphans.median ? ' / ' + f(r.orphans.worst) : '') + (r.kept ? ' (+' + r.kept + ' kept)' : '') : '-',
      Object.keys(r.reasons).map((k) => k + ' x' + r.reasons[k]).join(', ') + (r.note ? (Object.keys(r.reasons).length ? '; ' : '') + r.note : '')].join(' | ') + ' |'));
  fs.writeFileSync(base + '.md', md.join('\n') + '\n');
  console.log('written: ' + base + '.json , ' + base + '.md');
})().catch((e) => { console.error(e); process.exit(1); });
