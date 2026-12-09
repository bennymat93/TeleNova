'use strict';
// "RD start": a press on a Real-Debrid link in the real app (web/), against a local stand-in of Real-Debrid, the helper,
// an add-on's /resolve address and the download host. Nothing reaches the internet and no account is used: every other
// address is refused. SIMULATED numbers (150 ms a Real-Debrid request unless the case says otherwise).
//   node src/qa/v10/rdstart_page.js --pw <folder with playwright> --media <folder: fast.mp4 end.mp4 clip.mkv> [--web <web folder>] [--browser webkit|chromium] [--only name,name]
const http = require('http'), fs = require('fs'), path = require('path');
const {createRequire} = require('module');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const PW = createRequire(path.join(arg('pw', ''), 'x.js'))('playwright');
const WEB = path.resolve(arg('web', path.join(__dirname, '../../../web'))), MEDIA = arg('media', '');
const TOK = 'BENCH' + '0'.repeat(27), H = (n) => n.toString(16).padStart(40, '0'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json'};
const CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*, authorization, content-type, x-tn-target, range', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS'};
let cfg = {}, tor = {}, seq = 0, n = {}, t0 = 0, BASE = '';
const hit = (k) => (n[k] = (n[k] || 0) + 1);
// one Real-Debrid request -> {status, body}; null = it hangs
async function rd(method, p, body) {
  hit('rd');
  const k = method === 'DELETE' ? 'delete' : /addMagnet/.test(p) ? 'add' : /info/.test(p) ? 'info' : /selectFiles/.test(p) ? 'select' : /unrestrict/.test(p) ? 'link' : 'list';
  const c = hit('rd_' + k);
  if (cfg.hang === k && c <= (cfg.hangN || 1)) { await wait(30000); return null; }
  await wait(cfg.ms || 150);
  if (cfg.e503 === k && c <= 1) return {status: 503, body: {error: 'service_unavailable', error_code: 25}};
  if (cfg.limit429 && Date.now() - t0 < cfg.limit429) return {status: 429, body: {error: 'too_many_requests', error_code: 34}};
  const m = /([A-Z]\d+)$/.exec(p), x = m && tor[m[1]];
  if (k === 'list') return {status: 200, body: Object.values(tor).map((y) => ({id: y.id, hash: y.h, status: 'downloading'}))};
  if (k === 'add') { const id = 'T' + (++seq); tor[id] = {id, h: /btih(?:%3A|:)([a-f0-9]{40})/i.exec(body)[1], at: Date.now()}; return {status: 201, body: {id}}; }
  if (k === 'delete') { if (m) delete tor[m[1]]; return {status: 204}; }
  if (k === 'select') { x.sel = Date.now(); return {status: 204}; }
  if (k === 'link') { const y = /%2Fd%2F(T\d+)/.exec(body); return {status: 200, body: {download: BASE + '/dl/' + y[1] + '/' + tor[y[1]].h + '/' + hit('un') + '/' + (cfg.file || 'fast.mp4'), filename: cfg.file || 'fast.mp4', filesize: 2e9, mimeType: 'video/mp4'}}; }
  if (!x) return {status: 404, body: {error: 'unknown_ressource', error_code: 7}};
  const files = [{id: 1, path: '/' + (cfg.file || 'fast.mp4'), bytes: 2e9, selected: x.sel ? 1 : 0}];
  if (Date.now() - x.at < (cfg.conv || 0)) return {status: 200, body: {id: x.id, status: 'magnet_conversion', files: []}};
  if (!x.sel) return {status: 200, body: {id: x.id, status: 'waiting_files_selection', files}};
  const un = (cfg.uncached || []).includes(x.h);
  if (un || Date.now() - x.sel < (cfg.settle || 0)) return {status: 200, body: {id: x.id, status: 'downloading', progress: 0, files}};
  return {status: 200, body: {id: x.id, status: 'downloaded', progress: 100, files, links: ['https://real-debrid.com/d/' + x.id]}};
}
async function file(req, res, f, o) {
  o = o || {};
  const st = fs.statSync(f), m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || ''), from = m ? +m[1] || 0 : 0, to = m && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
  await wait(o.first || 0);
  res.writeHead(m ? 206 : 200, Object.assign({'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Content-Length': to - from + 1, 'Accept-Ranges': 'bytes'}, m ? {'Content-Range': `bytes ${from}-${to}/${st.size}`} : {}, CORS));
  if (!o.bps) return fs.createReadStream(f, {start: from, end: to}).pipe(res);
  const fd = fs.openSync(f, 'r'), b = Buffer.alloc(Math.max(1024, o.bps / 10 | 0));
  for (let at = from; at <= to && !res.destroyed;) { const k = fs.readSync(fd, b, 0, Math.min(b.length, to - at + 1), at); at += k; res.write(Buffer.from(b.subarray(0, k))); await wait(100); }
  fs.closeSync(fd); res.end();
}
const srv = http.createServer((req, res) => (async () => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  if (p.startsWith('/web/')) { const f = path.join(WEB, p.slice(5)); if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); } return file(req, res, f); }
  if (p.startsWith('/resolve/')) { hit('resolve'); await wait(cfg.resolveMs || 1500); res.writeHead(302, Object.assign({Location: BASE + '/dl/A1/' + p.split('/')[4] + '/0/' + (cfg.file || 'fast.mp4')}, CORS)); return res.end(); }
  if (p.startsWith('/dl/')) {
    if (/mkv$/.test(p) && /video|audio/.test(req.headers['sec-fetch-dest'] || '')) { hit('native_mkv'); res.writeHead(415); return res.end(); }   // an iPhone's own player does not take MKV (engine reads pass)
    hit('media');
    const s = p.split('/'), h = s[3], un = +s[4];
    if ((cfg.deadHost || []).includes(h) || (cfg.deadOnce && un === 1)) return;             // the download host accepts and never answers
    return file(req, res, path.join(MEDIA, s[5]), {first: cfg.first || 0, bps: cfg.bps || 0});
  }
  res.writeHead(404); res.end();
})().catch(() => { try { res.destroy(); } catch (e) { /* gone */ } }));

const CASES = {
  good: {}, api_1s_each: {ms: 1000}, hung_info_once: {hang: 'info'}, hung_add_once: {hang: 'add'}, e503_once: {e503: 'select'}, rate_429_1s: {limit429: 1000},
  settles_in_2_5s: {settle: 2500}, converts_in_2s: {conv: 2000}, not_cached_next: {uncached: [H(0xa1)]}, not_cached_all: {uncached: [H(0xa1), H(0xa2), H(0xa3)]},
  api_down: {hang: 'list', hangN: 99, resolveMs: 4000, all: 1}, slow_first_byte_6s: {first: 6000}, slow_line_mp4_end: {bps: 250000, file: 'end.mp4'}, slow_line: {bps: 120000},
  dead_host_once: {deadOnce: 1}, dead_host: {deadHost: [H(0xa1)]}, mkv: {file: 'clip.mkv'}, mkv_slow: {file: 'clip.mkv', bps: 60000}, mkv_vp9: {file: 'vp9.mkv'}, mkv_vp9_slow: {file: 'vp9.mkv', bps: 400000}, hash_row: {hash: 1}, hash_not_cached: {hash: 1, uncached: [H(0xa1)]},
};
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  BASE = 'http://127.0.0.1:' + srv.address().port;
  const name = arg('browser', 'webkit'), b = await PW[name].launch(name === 'chromium' ? {channel: 'msedge', args: ['--autoplay-policy=no-user-gesture-required']} : {});
  const only = arg('only', '').split(',').filter(Boolean), LIMIT = +arg('limit', 70) * 1000;
  for (const id of Object.keys(CASES)) {
    if (only.length && !only.includes(id)) continue;
    cfg = CASES[id]; tor = {}; n = {};
    const ctx = await b.newContext(name === 'webkit' ? Object.assign({}, PW.devices['iPhone 14'], {serviceWorkers: 'block'}) : {serviceWorkers: 'block'});
    const fake = cfg.all ? Object.assign({}, cfg, {}) : cfg;
    await ctx.route((u) => u.origin !== BASE, async (route) => {
      const q = route.request(), u = q.url(), h = q.headers();
      if (/workers\.dev\/p$/.test(u)) {
        if (q.method() === 'OPTIONS') return route.fulfill({status: 204, headers: CORS});
        const tgt = new URL(h['x-tn-target'] || 'https://x/');
        if (tgt.host !== 'api.real-debrid.com') return route.abort();
        if (fake.all) { hit('rd'); await wait(30000); return route.abort().catch(() => {}); }
        const r = await rd(q.method(), tgt.pathname, q.postData() || '');
        if (!r) return route.abort().catch(() => {});
        return route.fulfill({status: r.status, headers: Object.assign({'content-type': 'application/json'}, CORS), body: r.body ? JSON.stringify(r.body) : ''}).catch(() => {});
      }
      // the built-in engine (libmedia) is loaded from jsDelivr on a real phone too: a public, read-only library
      if (/^https:\/\/cdn\.jsdelivr\.net\/gh\/zhaohappy\/libmedia@/.test(u)) { hit('lib'); return route.continue().catch(() => {}); }
      if (/real-debrid/.test(u)) { await wait(150); hit('direct'); }
      return route.abort().catch(() => {});
    });
    await ctx.addInitScript((tok) => { const put = (k, v) => localStorage.setItem('bn_' + k, JSON.stringify(v)); put('cfg', {lang: 'he', ai_mode: 'off'}); put('ai_mode', 'off'); put('rd_token', tok[0]); (tok[1] || []).forEach((f) => put('link_v10_' + f, true));
      const can = HTMLMediaElement.prototype.canPlayType; HTMLMediaElement.prototype.canPlayType = function (m) { return /matroska/.test(m) ? '' : can.call(this, m); }; }, [TOK, arg('flags', '').split(',').filter(Boolean)]);   // --flags match,rdcore,journal: the v10 switches on
    const page = await ctx.newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    if (arg('v', '')) { page.on('console', (m) => { if (/error|warn/.test(m.type())) errs.push('console ' + m.text().slice(0, 200)); }); page.on('response', (r) => { if (r.status() >= 400 && !/\/dl\//.test(r.url())) errs.push(r.status() + ' ' + r.url().slice(0, 140)); }); page.on('requestfailed', (r) => { if (!/workers|real-debrid|\/dl\//.test(r.url())) errs.push('failed ' + r.url().slice(0, 140)); }); }
    await page.goto(BASE + '/web/index.html');
    await page.waitForFunction(() => window.TN && TN.provider, null, {timeout: 20000});
    t0 = Date.now();
    const out = await page.evaluate(async ([BASE, TOK, hs, hash, LIMIT]) => {
      const S = await TN.provider('sources'); await TN.provider('player'); await TN.load('rdv');
      TN.confirm = async () => { seen.push([now(), 'CONFIRM']); return true; };
      const mk = (h, i) => (hash ? {hash: h, rd: true, status: 'rd', fileIdx: 0} : {url: `${BASE}/resolve/realdebrid/${TOK}/${h}/null/0/Film.2024.1080p.mkv`, status: 'cached'});
      const rows = hs.map((h, i) => Object.assign(mk(h, i), {label: '[RD+] Film 2024 1080p ' + i, quality: 1080, group: 'rd', from: 'Torrentio', size: 0}));
      const t0 = performance.now(), now = () => Math.round(performance.now() - t0) / 1000, seen = [];
      let last = '';
      const iv = setInterval(() => {
        const a = document.querySelector('.pl-card:not([hidden])'), st = document.querySelector('#pl-root .pl-status'), m = document.getElementById('src_rdm');
        const x = [a && 'CARD ' + a.innerText.replace(/\s+/g, ' ').slice(0, 70), st && st.textContent, m && m.textContent].filter(Boolean).join(' | ');
        if (x !== last) { last = x; seen.push([now(), x]); }
      }, 100);
      let shown = 0;
      S.play(rows[0], {type: 'movie', id: 1, imdb: 'tt1', title: 'Film', year: 2024}, {rows}).catch((e) => seen.push([now(), 'THREW ' + e.message]));
      let res = 'none', at = 0;
      while (now() * 1000 < LIMIT) {
        await new Promise((r) => setTimeout(r, 50));
        if (!shown && document.getElementById('pl-root')) shown = now();
        const v = document.querySelector('#pl-root video');
        if (v && v.currentTime > 0.05 && !v.paused) { res = 'PLAYS ' + (((/\/(0{38}a\d)\//.exec(v.currentSrc) || [])[1] || '').slice(-2) || 'engine'); break; }
        const big = document.querySelector('.pl-big:not([hidden])');
        if (big && v && v.readyState >= 2) { res = 'READY (tap)'; break; }
        const c = document.querySelector('.pl-card:not([hidden])');
        if (c && c.querySelectorAll('button').length > 1 && !/resume/.test(c.className)) { res = 'ERROR CARD'; break; }
      }
      at = now(); clearInterval(iv);
      await TN.load('faultlog').catch(() => null);
      const pl = await TN.provider('player'); if (res !== 'ERROR CARD') await new Promise((r) => setTimeout(r, 1700));
      pl.close();
      return {res, at, shown, seen, log: window.TNFaults ? TNFaults.list().filter((e) => e.k === 'player').map((e) => e.m) : []};
    }, [BASE, TOK, [H(0xa1), H(0xa2), H(0xa3)], !!cfg.hash, LIMIT]);
    console.log(id.padEnd(20), out.res.padEnd(13), String(out.at.toFixed(1) + ' s').padEnd(8), 'player at ' + out.shown.toFixed(1), '| RD', n.rd || 0, 'adds', n.rd_add || 0, 'resolve', n.resolve || 0, 'left', Object.keys(tor).length, errs.length ? 'JS ERRORS ' + errs.join('; ').slice(0, 200) : '');
    if (arg('v', '')) console.log(out.seen.map((x) => '     ' + x.join('  ')).join('\n'), '\n     LOG', out.log.join('\n     LOG '), errs.length ? '\n     ERR ' + [...new Set(errs)].slice(0, 12).join('\n     ERR ') : '');
    await ctx.close();
  }
  await b.close(); srv.closeAllConnections(); srv.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
