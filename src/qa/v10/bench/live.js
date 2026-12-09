'use strict';
// V10 link benchmark, LIVE - run by the owner, on his own line, with his own links. Nothing is sent anywhere but to
// the hosts of the links themselves (and api.real-debrid.com for 'rd' entries).
//
//   1. copy links.example.json to links.local.json (git-ignored) and put your links in it
//   2. Real-Debrid entries only: put the token in the environment of THIS shell, never in a file:
//        PowerShell:  $env:TN_RD_TOKEN = Read-Host -AsSecureString | ConvertFrom-SecureString -AsPlainText
//   3. node src/qa/v10/bench/live.js [--links <file>] [--runs 5] [--pw %TEMP%\pw] [--out src/qa/v10/bench/out/live]
//
// Entry types:
//   {"type": "direct",  "url": "https://..."}                      a media / HLS address: first byte, first 128 KB, (--pw) first frame
//   {"type": "rd",      "hash": "<40 hex>"} or {"type": "rd", "url": "<an add-on's [RD] address>"}
//                                                                    web/rdv.js TNRdv.resolve on YOUR account (the app's own click path)
//   {"type": "stremio", "addon": "https://host/.../manifest.json", "kind": "movie", "id": "tt0111161"}   list time + rows
// Redaction: no address, name, hash or token is ever printed or written - an entry is "#<n> <type>", a host name and an
// 8-hex hash of the address path (web/perf.js). Error texts are reduced to code words.
// Real-Debrid side effects: resolve adds the torrent to the account (as a click in the app does); a torrent that is not
// ready is deleted at once by rdv.js; the ones this run added are deleted at the end unless --rd-keep.
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const {performance} = require('perf_hooks');
const {createRequire} = require('module');

const HERE = __dirname, WEB = path.join(HERE, '..', '..', '..', '..', 'web');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? (process.argv[i + 1] && !/^--/.test(process.argv[i + 1]) ? process.argv[i + 1] : true) : d; };
const RUNS = Math.max(1, +arg('runs', 5) || 5);
const now = () => performance.now();
const S = require(path.join(WEB, 'sources.js'));
const Perf = require(path.join(WEB, 'perf.js'));
const code = (e) => String((e && (e.code || e.verdict || e.name)) || 'error').replace(/[^a-z0-9_]/gi, '_').slice(0, 30);
const tag = (u) => { const h = Perf.hostOf(u), p = Perf.pathHash(u); return (h || '?') + (p ? ' #' + p : ''); };

function webRd() {
  const tok = String(process.env.TN_RD_TOKEN || '').trim();
  if (!/^[A-Za-z0-9]{20,80}$/.test(tok)) return null;
  const providers = {}, store = {rd_token: tok};
  const TN = {i18n: {add() {}}, t: (k) => k, esc: String, get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; }, registerProvider: (n, impl) => { providers[n] = impl; },
    provider: async (n) => providers[n] || null, loadScript: async () => {}, load: async () => {}, log() {}, settings: {get: (k, d) => d}};
  const box = {TN, console: {log() {}, warn() {}, error() {}}, setTimeout, clearTimeout, setInterval, clearInterval, fetch, URL, URLSearchParams, AbortController, Promise, Date, Math, JSON,
    TNHelper: {has: () => false, fetch: (url, o) => fetch(url, {method: o.method, headers: o.headers, body: o.body, signal: o.signal})},
    location: {hostname: 'bench.invalid', protocol: 'https:'}, localStorage: {getItem: () => null, setItem() {}}, document: {getElementById: () => null, body: {contains: () => false}}, navigator: {userAgent: 'bench'}};
  box.self = box; box.window = box; box.globalThis = box;
  vm.createContext(box);
  for (const f of ['rd.js', 'rdv.js']) vm.runInContext(fs.readFileSync(path.join(WEB, f), 'utf8'), box, {filename: f});
  return {rd: providers.rd, Rdv: box.TNRdv, store};
}
async function probe(url) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 12000), t0 = now();
  try {
    const r = await fetch(url, {headers: {Range: 'bytes=0-131071'}, signal: ctl.signal, redirect: 'follow'});
    const head = Math.round(now() - t0);
    if (!r.ok) { ctl.abort(); return {ok: false, why: 'http_' + r.status, head}; }
    const cr = /\/(\d+)\s*$/.exec(r.headers.get('content-range') || ''), total = cr ? +cr[1] : 0;
    const reader = r.body.getReader();
    let n = 0, first = null;
    const chunks = [];
    while (n < 131072) { const x = await reader.read(); if (x.done) break; if (first == null) first = Math.round(now() - t0); n += x.value.length; chunks.push(x.value); }
    try { await reader.cancel(); } catch (e) { /* done */ }
    const buf = new Uint8Array(Math.min(n, 131072)); let o = 0;
    for (const c of chunks) { const part = c.subarray(0, Math.min(c.length, buf.length - o)); buf.set(part, o); o += part.length; if (o >= buf.length) break; }
    const ph = S.placeholderWhy({url, final: r.url || url, size: total, want: 0});
    const sn = S.sniff(buf);
    return ph ? {ok: false, why: ph, head} : {ok: true, head, first, all: Math.round(now() - t0), container: sn.container || '', video: sn.video || '', sizeMb: total ? Math.round(total / 1048576) : null, final: r.url || url};
  } catch (e) { return {ok: false, why: ctl.signal.aborted ? 'timeout_12s' : 'network', head: Math.round(now() - t0)}; } finally { clearTimeout(to); }
}
const med = (a) => { a = a.filter((x) => x != null).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2); };
const worst = (a) => { a = a.filter((x) => x != null); return a.length ? Math.max.apply(null, a) : null; };

(async () => {
  const file = path.resolve(String(arg('links', path.join(HERE, 'links.local.json'))));
  if (!fs.existsSync(file)) { console.log('no links file. Copy links.example.json to links.local.json (git-ignored) and fill it.'); process.exit(2); }
  const links = JSON.parse(fs.readFileSync(file, 'utf8')).filter((l) => l && l.type);
  let br = null, mock = null;
  if (arg('pw', '') && arg('pw', '') !== true) {
    try {
      mock = await require('./mock.js').start({media: os.tmpdir()});
      const {chromium} = createRequire(path.join(String(arg('pw')), 'x.js'))('playwright-core');
      const exe = arg('browser', '') || ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
      const b = await chromium.launch({executablePath: exe, headless: true, args: ['--autoplay-policy=no-user-gesture-required']});
      const page = await b.newPage();
      await page.goto(mock.base + '/frame.html');
      br = {page, name: path.basename(exe) + ' ' + b.version(), close: () => b.close()};
    } catch (e) { console.log('browser probe off: ' + code(e)); }
  }
  const P = Perf.make({debug: true, load: () => [], save() {}});
  const added = new Set();
  let lastRd = null;
  const rows = [];
  for (let i = 0; i < links.length; i++) {
    const l = links[i], runs = [];
    let origin = '';
    for (let k = 0; k < RUNS; k++) {
      const out = {resolve: null, firstByte: null, first128k: null, firstFrame: null, ok: false, why: '', note: ''};
      const src = l.type === 'rd' ? 'rd' : l.type === 'stremio' ? 'stremio' : /\.m3u8(\?|#|$)/i.test(l.url || '') ? 'hls' : 'direct';
      P.begin(src === 'rd' ? 'rd' : 'link', {src, from: 'live', url: l.url || ''});
      const t0 = now();
      let url = '';
      try {
        if (l.type === 'direct') url = String(l.url || '');
        else if (l.type === 'stremio') {
          const base = String(l.addon || '').replace(/\/manifest\.json.*$/, '').replace(/\/+$/, '');
          origin = tag(base + '/x');
          const r = await fetch(base + '/stream/' + (l.kind === 'series' ? 'series' : 'movie') + '/' + encodeURIComponent(String(l.id || '')) + '.json');
          if (!r.ok) throw {code: 'addon_http_' + r.status};
          const list = ((await r.json()).streams || []).map((s) => S.parseStream(s, 'addon'));
          out.note = list.length + ' rows (' + list.filter((x) => x.url).length + ' with an address, ' + list.filter((x) => x.hash).length + ' torrents)';
          out.resolve = Math.round(now() - t0); out.ok = true;
        } else if (l.type === 'rd') {
          const app = webRd();
          if (!app) throw {code: 'no_token_in_TN_RD_TOKEN'};
          lastRd = app;
          const row = l.url ? {url: String(l.url), status: 'cached', group: 'rd', label: '[RD+]'} : {hash: String(l.hash || '').toLowerCase(), status: 'rd', rd: true, label: '[RD]'};
          const v = await app.Rdv.resolve(row, {timeout: 6000});
          Object.keys(app.store.rdv_added || {}).forEach((id) => added.add(id));
          out.note = v ? String(v.v) + (v.fallback ? '+fallback' : '') + (v.why ? ' ' + code({code: v.why}) : '') : 'null';
          if (!v || !v.play || ({removed: 1, gone: 1, notcached: 1, placeholder: 1})[v.v]) throw {code: 'rd_' + ((v && v.v) || 'null')};
          url = v.play;
        } else throw {code: 'unknown_type'};
      } catch (e) { out.why = code(e); out.resolve = Math.round(now() - t0); }
      if (url) {
        out.resolve = Math.round(now() - t0);
        origin = tag(url);
        P.mark('link_ready');
        const pr = await probe(url);
        if (!pr.ok) out.why = pr.why;
        else {
          out.ok = true; out.firstByte = out.resolve + pr.first; out.first128k = Math.round(now() - t0);
          out.note = (out.note ? out.note + '; ' : '') + [pr.container, pr.video, pr.sizeMb != null ? pr.sizeMb + ' MB' : ''].filter(Boolean).join(' ');
          if (br) {
            const fr = await br.page.evaluate(([u]) => window.benchPlay(u, 20000), [pr.final]).catch(() => null);
            if (fr && fr.out === 'playing') out.firstFrame = Math.round(now() - t0); else out.note += '; frame: ' + ((fr && fr.why) || 'none');
          }
        }
      }
      if (out.ok) { if (out.firstFrame != null) P.mark('first_frame'); P.mark('playing'); P.end('playing'); } else P.fail(out.why || 'failed');
      runs.push(out);
    }
    const fails = runs.filter((r) => !r.ok), reasons = {};
    fails.forEach((r) => { reasons[r.why] = (reasons[r.why] || 0) + 1; });
    const d = (k) => ({median: med(runs.map((r) => r[k])), worst: worst(runs.map((r) => r[k]))});
    const row = {id: '#' + (i + 1) + ' ' + l.type, origin, n: runs.length, ok: runs.length - fails.length, failRate: fails.length / runs.length, reasons, resolve: d('resolve'), firstByte: d('firstByte'),
      first128k: d('first128k'), firstFrame: d('firstFrame'), note: (runs.find((r) => r.note) || {}).note || ''};
    rows.push(row);
    console.log(row.id, '|', origin, '| ok', row.ok + '/' + row.n, '| resolve', row.resolve.median, '/', row.resolve.worst, '| first byte', row.firstByte.median, '| 128k', row.first128k.median, '/', row.first128k.worst,
      '| frame', row.firstFrame.median, '/', row.firstFrame.worst, '|', JSON.stringify(reasons), row.note);
  }
  if (lastRd && added.size && !arg('rd-keep', false)) {
    let n = 0;
    for (const id of added) { try { await lastRd.rd.api('/torrents/delete/' + encodeURIComponent(id), {method: 'DELETE'}); n++; } catch (e) { /* already gone */ } }
    console.log('Real-Debrid: ' + n + ' torrent(s) this run added were removed from the account');
  }
  if (br) await br.close();
  if (mock) await mock.close();
  const base = path.resolve(String(arg('out', path.join(HERE, 'out', 'live'))));
  fs.mkdirSync(path.dirname(base), {recursive: true});
  const result = {v: 1, live: true, at: new Date().toISOString(), runs: RUNS, browser: br ? br.name + ' (headless, bare <video>)' : null, links: rows, aggregate: P.aggregate(), records: JSON.parse(P.exportJson()).records};
  fs.writeFileSync(base + '.json', JSON.stringify(result, null, 1));
  const f = (v) => (v == null ? '-' : String(v));
  fs.writeFileSync(base + '.md', ['# Live link benchmark - ' + result.at.slice(0, 10) + ' (N=' + RUNS + ', ms median / worst, redacted)', '',
    '| link | origin #path | ok | resolve | first byte | first 128 KB | first frame | failure reason / note |', '|---|---|---|---|---|---|---|---|']
    .concat(rows.map((r) => '| ' + [r.id, r.origin, r.ok + '/' + r.n, f(r.resolve.median) + ' / ' + f(r.resolve.worst), f(r.firstByte.median) + ' / ' + f(r.firstByte.worst), f(r.first128k.median) + ' / ' + f(r.first128k.worst),
      f(r.firstFrame.median) + ' / ' + f(r.firstFrame.worst), Object.keys(r.reasons).map((k) => k + ' x' + r.reasons[k]).join(', ') + ' ' + r.note].join(' | ') + ' |')).join('\n') + '\n');
  console.log('written: ' + base + '.json , ' + base + '.md  (no address, name, hash or token inside)');
})().catch((e) => { console.error('live benchmark failed: ' + code(e)); process.exit(1); });
