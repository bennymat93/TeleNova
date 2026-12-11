// node src/qa/web/t_rd_press.js - 10.0.5: a press on a Real-Debrid row, end to end (sources.js + rdv.js + rd.js with a fake RD API).
// Each scenario runs in its own Node process (the modules keep state). Nothing leaves the machine.
'use strict';
const assert = require('assert'), cp = require('child_process');
if (process.argv[2] !== 'child') {
  const run = (mode, kind) => JSON.parse(cp.execFileSync(process.execPath, [__filename, 'child', mode, kind || ''], {encoding: 'utf8', timeout: 30000}).trim().split('\n').pop());
  let n = 0;
  const ok = (c, m) => { assert.ok(c, m); n++; };
  // unverified info-hash row, Real-Debrid on, TorBox off: ONE pass, the player opens and finds the address inside (was: playRow called itself for ever)
  let r = run('hash');
  ok(!r.reentered && !r.stuck && r.threw === undefined, 'hash row: playRow is not re-entered ' + JSON.stringify(r));
  ok(r.opened === 1 && r.n <= 2, 'hash row: the player opened once');
  ok(/dl\.example\.net/.test(r.url || ''), 'hash row: the address is found inside the player');
  // a cached Comet row (lightning bolt) is a cached RD row and plays at once, no "start the download?" question
  r = run('comet');
  ok(r.status === 'cached' && r.rd === true, 'Comet [RD lightning]: cached RD row');
  ok(r.confirms === 0 && r.opened === 1, 'Comet cached row: no question, the player opens');
  // Comet season pack, S01E05, url .../0/4/1/5: the service index 0 is no file index; the request picks E05
  r = run('comet', 'pack');
  ok(!r.text && /dl\.example\.net/.test(r.url || ''), 'Comet pack: plays, no file_mismatch ' + JSON.stringify(r));
  ok(/L5/.test(r.unr), 'Comet pack: the link of episode 5 is unrestricted, not file 1');
  // QA 10.0.5: the same press over the other shapes
  // Torrentio [RD+] season pack, the address carries file index 4 (0-based): episode 5 plays, every video was chosen
  r = run('tio', 'pack');
  ok(r.status === 'cached' && r.confirms === 0 && /L5/.test(r.unr) && /dl\.example\.net/.test(r.url || ''), 'Torrentio pack: the index of the address picks episode 5 ' + JSON.stringify(r));
  // a Comet pack that does not hold the episode: said in words, the torrent added for the check is deleted, nothing loops
  r = run('comet', 'packmiss');
  ok(!r.url && r.bad && r.text && r.opened === 1 && r.del === 1 && !r.stuck && !r.reentered, 'Comet pack without the episode: a worded answer, the torrent is deleted ' + JSON.stringify(r));
  // an info-hash row Real-Debrid still has to download: "not ready" with the offer to wait, the torrent is deleted, no download left behind
  r = run('hash', 'uncached');
  ok(!r.url && r.bad === 'rd_notcached' && r.more && r.del === 1 && r.opened === 1, 'hash row not cached: not ready + "download and wait", the torrent is deleted ' + JSON.stringify(r));
  // TorBox switched on and it does not have the torrent: Real-Debrid plays it, one pass
  r = run('hash', 'tb');
  ok(/dl\.example\.net/.test(r.url || '') && r.opened === 1 && !r.stuck && !r.reentered, 'hash row, TorBox on without the torrent: Real-Debrid plays it ' + JSON.stringify(r));
  // an uncached add-on row (Comet down arrow / Torrentio [RD download]): the viewer is asked first, No = nothing starts
  r = run('comet', 'dl');
  ok(r.status === 'rd' && r.confirms === 1 && r.opened === 0 && r.add === 0, 'Comet not-cached row: asked first, No starts nothing ' + JSON.stringify(r));
  console.log('t_rd_press OK (' + n + ' checks)');
  process.exit(0);
}
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const dom = require('./live_fakedom.js').make();
const out = (s) => fs.writeSync(1, s + String.fromCharCode(10));
const provs = {}, store = {rd_token: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd'}, texts = {};
const mode = process.argv[3], kind0 = process.argv[4] || '', kind = /^pack/.test(kind0) ? 'pack' : kind0;
if (kind0 === 'tb') { store.tb_enabled = true; store.tb_token = 'tbtokentbtokentbtokentbtoken1234'; }
let added = 0, deleted = 0;
let ctx;
const rdCalls = [];
const fetchMock = async (url, o) => {
  url = String(url); rdCalls.push((o && o.method || 'GET') + ' ' + url.replace(/^https:\/\/[^/]+/, '').slice(0, 60));
  const j = (x, s) => ({ok: !s || s < 400, status: s || 200, headers: {get: () => null}, json: async () => x, text: async () => JSON.stringify(x), clone() { return this; }, url});
  if (/torbox/.test(url)) return /checkcached/.test(url) ? j({success: true, data: {}}) : j({success: false, error: 'X'}, 500);
  if (/\/torrents\?/.test(url)) return j([]);
  if (/addMagnet/.test(url)) { added++; return j({id: 'T1'}); }
  if (o && o.method === 'DELETE') { deleted++; return {ok: true, status: 204, headers: {get: () => null}, json: async () => ({})}; }
  if (/torrents.info/.test(url) && kind0 === 'uncached') return j({status: global.sel ? 'downloading' : 'waiting_files_selection', files: [{id: 1, path: '/Film.2020.mkv', bytes: 5e9, selected: global.sel ? 1 : 0}], links: []});
  if (/torrents.info/.test(url) && kind0 === 'packmiss') return j({status: global.sel ? 'downloaded' : 'waiting_files_selection', files: [1,2,3].map((k) => ({id: k, path: '/Show.S01/Show.S01E0' + k + '.1080p.mkv', bytes: 2e9, selected: global.sel ? 1 : 0})), links: global.sel ? [1,2,3].map((k) => 'https://real-debrid.com/d/L' + k) : []});
  if (/selectFiles/.test(url)) { global.sel = String(o.body); return {ok: true, status: 204, headers: {get: () => null}, json: async () => ({})}; }
  if (/torrents.info/.test(url) && kind === 'pack') return j({status: global.sel ? 'downloaded' : 'waiting_files_selection', files: [1,2,3,4,5,6].map((k) => ({id: k, path: '/Show.S01/Show.S01E0' + k + '.1080p.mkv', bytes: 2e9, selected: global.sel ? 1 : 0})), links: global.sel ? [1,2,3,4,5,6].map((k) => 'https://real-debrid.com/d/L' + k) : []});
  if (/torrents\/info/.test(url)) return j({status: 'downloaded', files: [{id: 1, path: '/Film.2020.mkv', bytes: 5e9, selected: 1}], links: ['https://real-debrid.com/d/L1']});
  if (/unrestrict/.test(url)) { global.unr = String(o && o.body); }
  if (/unrestrict/.test(url)) return j({download: 'https://dl.example.net/Film.2020.mkv', filename: 'Film.2020.mkv', mimeType: 'video/x-matroska', filesize: 5e9});
  return j({}, 404);
};
const TN = Object.assign({}, dom.ui, {
  i18n: {add(t) { Object.assign(texts, t.en || {}); }},
  t(k, ...a) { let s = texts[k] || k; a.forEach((x) => { s = s.replace('%s', x); }); return s; },
  lang: () => 'en', rtl: () => false, version: 'test',
  get: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), put: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }, drop: (k) => { delete store[k]; },
  settings: {get: (k, d) => d, set() {}, synced: () => ({}), helper: () => ''},
  registerProvider(name, impl) { provs[name] = impl; }, registerPage() {},
  provider: async (name) => { if (!provs[name] && fs.existsSync(path.join(WEB, name + '.js')) && !/^(player|compat)$/.test(name)) run(name + '.js'); return provs[name] || null; },
  providers: async () => [], providerOn: () => true, setProviderOn() {},
  on() { return () => {}; }, emit() {},
  loadScript: async (src) => { run(src); }, load: async (name) => { if (name === 'rdv' && !ctx.TNRdv) run('rdv.js'); },
  stopRadio() {}, noteHistory() {}, store: {history: () => []}, go() {}, here: () => ({key: 'x', arg: '', rest: []}), link: () => '#/x',
  hasTmdbKey: () => false, tmdb: async () => ({}), tmdbImg: () => '', archive: async () => [], openTitle() {}, openArchive() {},
  addTitleAction() {}, addHistoryHandler() {}, toast() {}, log() {},
});
let confirms = 0;
TN.confirm = async () => { confirms++; return false; };
const opened = [];
provs.player = {open: async (o) => { opened.push(o); return {}; }};
ctx = vm.createContext({TN, console, URLSearchParams, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Promise, Map, Set, Intl, URL, Headers: global.Headers, Response: global.Response,
  fetch: fetchMock, document: dom.document, AbortController, TextDecoder, Uint8Array, navigator: {onLine: true, userAgent: 'node'}, location: {hostname: 'x', href: 'https://x/'}, performance, requestAnimationFrame: (f) => setTimeout(f, 1)});
ctx.self = ctx; ctx.window = ctx; ctx.addEventListener = () => {};
function run(f) { vm.runInContext(fs.readFileSync(path.join(WEB, f), 'utf8'), ctx, {filename: f}); }
ctx.TNHelper = {has: () => true, fetch: (u, o) => fetchMock(u, o)};
for (const f of ['linkspec.js', 'linkcore.js', 'rd.js', 'sources.js']) run(f);
(async () => {
  const S = provs.sources, H = 'c'.repeat(40);
  const row = mode === 'hash'
    ? S.parseStream({name: 'Torrentio\n720p', title: 'Film.2020.720p.WEB.mkv\n👤 9 💾 1.1 GB', infoHash: H, fileIdx: 0, behaviorHints: {filename: 'Film.2020.720p.WEB.mkv'}}, 'Torrentio')
    : mode === 'tio' ? S.parseStream({name: '[RD+] Torrentio\n1080p', title: 'Show.S01.1080p\nShow.S01E05.1080p.mkv\n👤 9 💾 2 GB', url: 'https://torrentio.strem.fun/resolve/realdebrid/' + store.rd_token + '/' + H + '/null/4/Show.S01E05.1080p.mkv', behaviorHints: {filename: 'Show.S01E05.1080p.mkv'}}, 'Torrentio')
    : S.parseStream({name: (kind0 === 'dl' ? '[RD⬇]' : '[RD⚡]') + ' Comet 1080p', description: kind === 'pack' ? 'Show.S01.1080p' : 'Film.2020.1080p.mkv', url: 'https://comet.example/cfg/playback/' + H + (kind === 'pack' ? '/0/4/1/5?name=x' : '/0/n/n/n?name=x'), behaviorHints: {filename: kind === 'pack' ? 'Show.S01.1080p' : 'Film.2020.1080p.mkv'}}, 'Comet');
  if (mode === 'hash') { row.status = 'rd'; row.rd = true; }
  row.from = mode === 'hash' ? 'Torrentio' : 'Comet'; row.group = mode === 'hash' ? 'rd' : 'addons';
  let n = 0;
  const q = kind === 'pack' ? {type: 'tv', title: 'Show', season: 1, episode: 5, id: 1} : {type: 'movie', title: 'Film', year: 2020, id: 1};
  const res = {status: row.status, rd: !!row.rd};
  const t0 = setTimeout(() => { res.stuck = true; out(JSON.stringify(res)); process.exit(0); }, 8000);
  await S.play(row, q, {rows: [row], onPlay: () => { n++; if (n >= 50) { res.reentered = n; out(JSON.stringify(res)); process.exit(0); } }});
  res.opened = opened.length; res.confirms = confirms; res.n = n;
  if (opened[0] && opened[0].wait) { const r = await opened[0].wait({signal: new AbortController().signal, say: () => true}); res.url = r.url || ''; res.text = r.text || ''; res.bad = r.bad || ''; res.more = !!r.more; res.sel = global.sel || ''; res.unr = global.unr || ''; }
  res.add = added; res.del = deleted;
  clearTimeout(t0);
  out(JSON.stringify(res)); process.exit(0);
})().catch((e) => { out(JSON.stringify({threw: String(e && e.stack || e)})); process.exit(1); });
