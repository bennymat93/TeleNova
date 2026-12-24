// node src/qa/web/perf_2412.mjs [--rate 4] [--runs 3] [--only start,routes,keys,player,trace] [--json out.json]
// 24.12 performance probe of the web app in a real (headless) Chromium, the same page the Android / iOS WebViews load.
// Prints a table of numbers; asserts nothing (a measuring tool, not a test). CPU slowed down rate x (CDP
// Emulation.setCPUThrottlingRate, default 4 = a TV box / an older phone). Every outside host is refused (the
// network is stubbed), the repo's web/ is served from 127.0.0.1.
//   start   cold start (no service worker, empty cache) and warm start (service worker installed, second load):
//           DOMContentLoaded, app ready (TN on self), Home drawn (view stops changing), long tasks (count / total /
//           longest), JS and CSS bytes the start loaded (and how many files), JS heap after start
//   trace   per-file script compile + evaluate time at start (Chrome trace v8.compile / EvaluateScript)
//   routes  Home -> Movies -> TV -> Search -> Live -> Settings -> Home: ms from TN.go() until the view stops changing
//   keys    TV shell (android shell.js injected): ms from a remote key (ArrowDown/Right) to the focus move + a frame
//   player  a local WebM in the web player (TN service player): open -> first frame, 3 seeks (seeking -> seeked),
//           timers alive while playing
// Needs playwright-core and a Chromium: $PW_DIR (a folder with node_modules/playwright-core and optionally
// @sparticuz/chromium) or CHROME_BIN; ffmpeg for the test video (else the player part is skipped).
import {createRequire} from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..', '..', '..'), WEB = process.env.PERF_WEB || path.join(ROOT, 'web');
function need(name) {
  for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) {
    try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ }
  }
  return null;
}
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const VBW = +arg('vbw', 0), LAT = +arg('latency', 0), RATE = +arg('rate', 4), RUNS = +arg('runs', 3), ONLY = String(arg('only', 'start,trace,routes,keys,player')).split(',');
const pw = need('playwright-core');
if (!pw) { console.log('perf_2412 SKIPPED (no playwright-core; set PW_DIR)'); process.exit(0); }
const sc = need('@sparticuz/chromium');
let launch = null;
if (process.env.CHROME_BIN) launch = {executablePath: process.env.CHROME_BIN, headless: true};
else if (sc) { const S = sc.default || sc; launch = {executablePath: await S.executablePath(), args: S.args.filter((a) => a !== '--single-process'), headless: true}; }
// every outside host is refused by the browser's own resolver (a Playwright route would make the page bypass the
// service worker: Network.setBypassServiceWorker - and the warm start would not be measured)
if (launch) launch.args = (launch.args || []).concat(['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']);
if (!launch) { console.log('perf_2412 SKIPPED (no Chromium)'); process.exit(0); }

const SHELL_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'shell.js'), 'utf8');
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.webm': 'video/webm', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon'};
// the test video: 60 s VP8 640x360 with a key frame every 2 s (Chromium without proprietary codecs plays WebM)
const out0 = {};
const VID = path.join(os.tmpdir(), 'perf2412_v.webm');
let haveVid = fs.existsSync(VID);
if (!haveVid && ONLY.includes('player')) {
  try {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
      '-t', '60', '-c:v', 'libvpx', '-b:v', '600k', '-g', '50', '-c:a', 'libvorbis', '-shortest', VID]);
    haveVid = true;
  } catch (e) { haveVid = false; }
}
// --vbw KB/s: the test video's link speed, shared by all its open requests (a slow Wi-Fi / mobile line); 0 = no cap
const vLink = {next: 0};
function slow(rs, r) {
  if (!VBW) return rs.pipe(r);
  r.on('close', () => rs.destroy());
  rs.on('data', (c) => {
    rs.pause();
    const now = Date.now(), at = Math.max(now, vLink.next); vLink.next = at + c.length / VBW;   // KB/s = bytes per ms
    setTimeout(() => { if (!r.destroyed) { r.write(c); rs.resume(); } }, at - now);
  });
  rs.on('end', () => { const w = Math.max(0, vLink.next - Date.now()); setTimeout(() => r.end(), w); });
}
// --latency ms: every answer of the server waits that long (a round trip to the site; HTTP/1.1, 6 connections)
const srv = http.createServer((q, r) => LAT ? setTimeout(() => answer(q, r), LAT) : answer(q, r));
out0.requests = 0;
function answer(q, r) {
  out0.requests++; if (process.env.PERF_LOG) console.log('REQ', q.url, q.headers['if-none-match'] ? 'cond' : '', q.headers['service-worker'] || '');
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/__v.webm') {   // range requests, as a real file host answers them
    const st = fs.statSync(VID), m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
    if (m) {
      const a = +m[1], b = m[2] ? +m[2] : st.size - 1;
      r.writeHead(206, {'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${b}/${st.size}`, 'content-length': b - a + 1});
      out0.vreq = (out0.vreq || 0) + 1;
      return slow(fs.createReadStream(VID, {start: a, end: b, highWaterMark: 16384}), r);
    }
    r.writeHead(200, {'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': st.size});
    out0.vreq = (out0.vreq || 0) + 1;
    return slow(fs.createReadStream(VID, {highWaterMark: 16384}), r);
  }
  const f = path.join(WEB, path.normalize(u.replace(/\/$/, '/index.html')));
  if (f.indexOf(WEB) !== 0) { r.writeHead(403); return r.end(); }
  // GitHub Pages answers a revalidation with 304 (ETag); so does this server
  fs.stat(f, (e, st) => {
    if (e) { r.writeHead(404); return r.end(); }
    const tag = '"' + st.size + '-' + Math.round(st.mtimeMs) + '"';
    if (q.headers['if-none-match'] === tag) { r.writeHead(304, {etag: tag, 'cache-control': 'max-age=600'}); return r.end(); }
    fs.readFile(f, (e2, d) => { r.writeHead(e2 ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'max-age=600', etag: tag}); r.end(e2 ? '' : d); });
  });
}
await new Promise((res) => srv.listen(0, '127.0.0.1', res));
const BASE = 'http://127.0.0.1:' + srv.address().port + '/';
const browser = await pw.chromium.launch(launch);
const out = {rate: RATE, runs: RUNS, latency: LAT};
const med = (a) => { const s = a.filter((x) => x != null && !isNaN(x)).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const r0 = (x) => x == null ? '-' : Math.round(x);

// in the page before anything: long tasks, a "view changed" clock, the remote-key clock
const PROBE = () => {
  self.__pf = {lt: [], mut: 0, key: [], t0: performance.timeOrigin};
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => self.__pf.lt.push([e.startTime, e.duration]))).observe({type: 'longtask', buffered: true}); } catch (e) { /* old */ }
  const watch = () => {
    const v = document.getElementById('view') || document.querySelector('main');
    if (!v) return setTimeout(watch, 5);
    new MutationObserver(() => { self.__pf.mut = performance.now(); }).observe(v, {childList: true, subtree: true, attributes: true, characterData: true});
    self.__pf.mut = performance.now();
  };
  document.addEventListener('DOMContentLoaded', watch);
  addEventListener('keydown', (e) => { self.__pf.kd = performance.now(); self.__pf.kk = e.key; }, true);
  addEventListener('focusin', (e) => { if (self.__pf.kd) { const kd = self.__pf.kd, k = self.__pf.kk, t = e.target; self.__pf.kd = 0; requestAnimationFrame(() => setTimeout(() => { const d = performance.now() - kd; self.__pf.key.push(d); if (d > 150) (self.__pf.slow = self.__pf.slow || []).push(k + ' ' + Math.round(d) + ' ' + t.tagName + '.' + String(t.className).slice(0, 30) + ' ' + (t.textContent || '').trim().slice(0, 20)); }, 0)); } }, true);
};

async function newCtx(o = {}) {
  const ctx = await browser.newContext({viewport: o.tv ? {width: 960, height: 540} : {width: 1280, height: 800}, deviceScaleFactor: o.tv ? 2 : 1,
    userAgent: o.tv ? 'Mozilla/5.0 (Linux; Android 12; Google TV Streamer) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Android TV BNStream/11.14.12'
      : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    serviceWorkers: o.sw ? 'allow' : 'block', bypassCSP: true});
  await ctx.addInitScript(() => { try { if (!localStorage.getItem('bn_cfg')) localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he'})); } catch (e) { /* */ } });
  if (o.tv) { await ctx.addInitScript(() => { window.TNAndroid = {postMessage() {}, onmessage: null}; }); await ctx.addInitScript(SHELL_JS); }
  await ctx.addInitScript(PROBE);
  const bytes = {js: 0, css: 0, nJs: 0, nCss: 0, other: 0, files: []};
  ctx.on('response', async (res) => {
    try {
      const u = res.url(); if (!u.startsWith(BASE)) return;
      const t = res.request().resourceType(), len = (await res.body().catch(() => Buffer.alloc(0))).length;
      if (t === 'script') { bytes.js += len; bytes.nJs++; bytes.files.push([u.slice(BASE.length), len]); }
      else if (t === 'stylesheet') { bytes.css += len; bytes.nCss++; bytes.files.push([u.slice(BASE.length), len]); }
      else bytes.other += len;
    } catch (e) { /* closed */ }
  });
  return {ctx, bytes};
}
async function throttle(p) { const c = await p.context().newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', {rate: RATE}); return c; }
// wait until the view has not changed for quiet ms (real time), or max ms; returns the page clock of the last change
async function settle(p, quiet = 600, max = 15000) {
  const t0 = Date.now();
  let last = -1, since = Date.now();
  while (Date.now() - t0 < max) {
    await p.waitForTimeout(100);
    const m = await p.evaluate(() => self.__pf && self.__pf.mut).catch(() => -1);
    if (m !== last) { last = m; since = Date.now(); } else if (Date.now() - since >= quiet) break;
  }
  return last;
}
async function startOnce(sw) {
  const {ctx, bytes} = await newCtx({sw});
  const p = await ctx.newPage();
  let cdp = await throttle(p);
  if (sw) {   // first visit installs the service worker; measure the second
    await p.goto(BASE + '#/'); await p.waitForFunction(() => self.TN && TN.view, null, {timeout: 60000});
    // the app registers sw.js on https only (app.js swSetup); this 127.0.0.1 page registers it the same way itself
    await p.evaluate(() => navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'}).then(() => navigator.serviceWorker.ready));
    await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, {timeout: 60000});
    await settle(p, 1500, 30000);
    bytes.js = bytes.css = bytes.nJs = bytes.nCss = bytes.other = 0; bytes.files = [];
  }
  await cdp.send('Performance.enable');
  const t = Date.now(); const req0 = out0.requests;
  if (sw) await p.reload({waitUntil: 'commit'}); else await p.goto(BASE + '#/', {waitUntil: 'commit'});
  await p.waitForFunction(() => self.TN && TN.view, null, {timeout: 60000});
  const ready = await p.evaluate(() => performance.now());
  const home = await settle(p, 800, 30000);
  const m = await p.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0] || {};
    const lt = self.__pf.lt, sum = lt.reduce((a, x) => a + x[1], 0), max = lt.reduce((a, x) => Math.max(a, x[1]), 0);
    return {dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd, lt: lt.length, ltSum: sum, ltMax: max, heap: performance.memory ? performance.memory.usedJSHeapSize : 0,
      nodes: document.getElementsByTagName('*').length};
  });
  const pm = await cdp.send('Performance.getMetrics').catch(() => ({metrics: []}));
  if (sw) m.controlled = await p.evaluate(() => !!navigator.serviceWorker.controller);
  const g = (k) => (pm.metrics.find((x) => x.name === k) || {}).value;
  await ctx.close();
  return Object.assign(m, {srvReq: out0.requests - req0, ready, home, wall: Date.now() - t, js: bytes.js, css: bytes.css, nJs: bytes.nJs, nCss: bytes.nCss, other: bytes.other, files: bytes.files,
    scriptS: g('ScriptDuration'), layoutS: g('LayoutDuration'), styleS: g('RecalcStyleDuration')});
}
function showStart(name, rs) {
  const k = ['srvReq', 'dcl', 'ready', 'home', 'lt', 'ltSum', 'ltMax', 'js', 'css', 'nJs', 'heap', 'nodes', 'scriptS', 'layoutS', 'styleS'];
  const o = {}; k.forEach((x) => { o[x] = med(rs.map((r) => r[x])); });
  if (rs.some((r) => r.controlled === false)) console.log('NOTE: a warm start was not controlled by the service worker');
  console.log(`${name.padEnd(10)} DCL ${r0(o.dcl)} ms | app ready ${r0(o.ready)} ms | Home drawn ${r0(o.home)} ms | long tasks ${o.lt} (${r0(o.ltSum)} ms, max ${r0(o.ltMax)}) | ` +
    `requests to the site ${o.srvReq} | JS ${r0(o.js / 1024)} KB in ${o.nJs} files, CSS ${r0(o.css / 1024)} KB | heap ${r0(o.heap / 1048576)} MB | DOM ${o.nodes} | script ${(o.scriptS || 0).toFixed(2)} s, style ${(o.styleS || 0).toFixed(2)} s, layout ${(o.layoutS || 0).toFixed(2)} s`);
  return o;
}

if (ONLY.includes('start')) {
  for (const sw of [false, true]) {
    const rs = [];
    for (let i = 0; i < RUNS; i++) rs.push(await startOnce(sw));
    out[sw ? 'warm' : 'cold'] = showStart(sw ? 'warm (SW)' : 'cold', rs);
    if (!sw) out.coldFiles = rs[0].files.sort((a, b) => b[1] - a[1]);
  }
  console.log('start files (cold, KB):', out.coldFiles.map((f) => f[0] + ' ' + (f[1] / 1024).toFixed(0)).join(', '));
}

if (ONLY.includes('trace')) {
  const {ctx} = await newCtx({});
  const p = await ctx.newPage(); await throttle(p);
  await browser.startTracing(p, {categories: ['devtools.timeline', 'v8', 'disabled-by-default-devtools.timeline']});
  await p.goto(BASE + '#/'); await p.waitForFunction(() => self.TN && TN.view, null, {timeout: 60000}); await settle(p, 800, 30000);
  const buf = await browser.stopTracing();
  const ev = JSON.parse(buf.toString()).traceEvents || [];
  const per = {};
  const add = (u, k, d) => { if (!u || !u.startsWith(BASE)) return; u = u.slice(BASE.length); per[u] = per[u] || {compile: 0, eval: 0}; per[u][k] += d / 1000; };
  ev.forEach((e) => {
    const d = e.dur || 0, a = e.args || {}, data = a.data || {};
    if (e.name === 'v8.compile' || e.name === 'v8.compileModule') add(data.url || a.fileName, 'compile', d);
    else if (e.name === 'EvaluateScript') add(data.url, 'eval', d);
  });
  // main-thread time by kind (top-level trace events of the renderer main thread)
  const mainTid = (ev.find((e) => e.name === 'thread_name' && e.args && e.args.name === 'CrRendererMain') || {}).tid;
  const kinds = {};
  ev.forEach((e) => { if (e.tid === mainTid && e.ph === 'X' && e.dur && /^(ParseHTML|ParseAuthorStyleSheet|UpdateLayoutTree|Layout|Paint|PrePaint|Layerize|EvaluateScript|FunctionCall|TimerFire|EventDispatch|FireAnimationFrame|v8.compile|v8.compileModule|RunMicrotasks|Decode Image|ImageDecodeTask|HitTest|ScheduleStyleRecalculation|v8.run|GCEvent|MinorGC|MajorGC|V8.GCScavenger|V8.GCFinalizeMC|CommitLoad|ResourceReceivedData|XHRReadyStateChange|ParseScriptOnBackground|v8.parseOnBackground)$/.test(e.name)) kinds[e.name] = (kinds[e.name] || 0) + e.dur / 1000; });
  out.mainKinds = kinds;
  console.log('main thread by kind (ms, nested counted twice):', Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + Math.round(v)).join(', '));
  const rows = Object.entries(per).sort((a, b) => (b[1].compile + b[1].eval) - (a[1].compile + a[1].eval));
  out.trace = rows.map(([u, v]) => [u, Math.round(v.compile), Math.round(v.eval)]);
  console.log('script compile+run at start (ms, x' + RATE + ' CPU):', rows.slice(0, 18).map(([u, v]) => `${u} ${Math.round(v.compile)}+${Math.round(v.eval)}`).join(', '));
  await ctx.close();
}

if (ONLY.includes('profile')) {
  // where the start's main-thread time goes: CPU profile, self time by file:function
  const {ctx} = await newCtx({tv: !!arg('tv', '')});
  const p = await ctx.newPage(); const c = await throttle(p);
  await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', {interval: 200}); await c.send('Profiler.start');
  await p.goto(BASE + '#/'); await p.waitForFunction(() => self.TN && TN.view, null, {timeout: 60000}); await settle(p, 800, 30000);
  const {profile} = await c.send('Profiler.stop');
  const self_ = {}, byFile = {}, dt = {}, ids = {};
  profile.nodes.forEach((n) => { ids[n.id] = n; });
  for (let i = 0; i < profile.samples.length; i++) dt[profile.samples[i]] = (dt[profile.samples[i]] || 0) + (profile.timeDeltas[i] || 0);
  profile.nodes.forEach((n) => {
    const t = (dt[n.id] || 0) / 1000, f = n.callFrame, u = (f.url || '').replace(BASE, '') || '(' + f.functionName + ')';
    const k = u + ':' + (f.functionName || '(anon)') + ':' + (f.lineNumber + 1);
    self_[k] = (self_[k] || 0) + t; byFile[u] = (byFile[u] || 0) + t;
  });
  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => k + ' ' + Math.round(v)).join('\n  ');
  console.log('CPU profile of the start (self ms, x' + RATE + '), by file:\n  ' + top(byFile, 20) + '\nby function:\n  ' + top(self_, 40));
  await ctx.close();
}

if (ONLY.includes('routes')) {
  const {ctx} = await newCtx({});
  const p = await ctx.newPage(); await throttle(p);
  await p.goto(BASE + '#/'); await p.waitForFunction(() => self.TN && TN.view, null, {timeout: 60000}); await settle(p, 800, 30000);
  const R = ['#/movies', '#/tv', '#/search', '#/live', '#/settings', '#/favs', '#/history', '#/'];
  const res = {};
  for (let pass = 0; pass < 2; pass++) {
    for (const h of R) {
      const t = await p.evaluate((h) => { const t = performance.now(); TN.go(h); return t; }, h);
      const last = await settle(p, 500, 15000);
      (res[h] = res[h] || []).push(Math.max(0, last - t));
    }
  }
  out.routes = {}; Object.keys(res).forEach((h) => { out.routes[h] = res[h]; });
  console.log('route change (ms, first visit / again):', R.map((h) => `${h} ${r0(res[h][0])}/${r0(res[h][1])}`).join(', '));
  await ctx.close();
}

if (ONLY.includes('keys')) {
  const {ctx} = await newCtx({tv: true});
  const p = await ctx.newPage(); await throttle(p);
  await p.goto(BASE + '#/'); await p.waitForFunction(() => self.TN && TN.view, null, {timeout: 60000}); await settle(p, 800, 30000);
  const seq = ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowDown'];
  for (const k of seq) { await p.keyboard.press(k); await p.waitForTimeout(250); }
  const home = await p.evaluate(() => self.__pf.key.splice(0));
  await p.evaluate(() => TN.go('#/settings')); await settle(p, 500, 15000);
  for (const k of seq) { await p.keyboard.press(k); await p.waitForTimeout(250); }
  const set = await p.evaluate(() => self.__pf.key.splice(0));
  out.keys = {home, settings: set, slow: await p.evaluate(() => self.__pf.slow || [])};
  if (out.keys.slow.length) console.log('slow keys:', out.keys.slow.join(' | '));
  console.log(`remote key -> focus moved + frame (TV shell): Home median ${r0(med(home))} ms (max ${r0(Math.max(...home, 0))}, n ${home.length}), Settings median ${r0(med(set))} ms (max ${r0(Math.max(...set, 0))}, n ${set.length})`);
  await ctx.close();
}

if (ONLY.includes('player') && haveVid) {
  const {ctx} = await newCtx({});
  const p = await ctx.newPage(); await throttle(p);
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '#/'); await p.waitForFunction(() => self.TN && TN.view, null, {timeout: 60000}); await settle(p, 800, 30000);
  // the floor: a bare <video> with the same file (what any player needs at least on this CPU)
  const bare = await p.evaluate(async (url) => {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; document.body.appendChild(v);
    const t0 = performance.now(); v.src = url + '?bare=1'; v.play().catch(() => {});
    const ff = await new Promise((ok) => { v.requestVideoFrameCallback(() => ok(performance.now() - t0)); setTimeout(() => ok(-1), 15000); });
    const s = performance.now(); await new Promise((ok) => { v.addEventListener('seeked', ok, {once: true}); v.currentTime = 30; });
    const sk = performance.now() - s; v.pause(); v.removeAttribute('src'); v.load(); v.remove();
    return {ff, sk};
  }, BASE + '__v.webm');
  console.log(`bare <video>: first frame ${r0(bare.ff)} ms, seek ${r0(bare.sk)} ms`);
  out.bare = bare;
  const v0 = out0.vreq || 0;
  const r = await p.evaluate(async (url) => {
    // count timers the page starts while playing
    const st = setTimeout, si = setInterval; let nT = 0, nI = 0;
    self.setTimeout = function () { nT++; return st.apply(this, arguments); }; self.setInterval = function () { nI++; return si.apply(this, arguments); };
    const t0 = performance.now();
    const P = await TN.provider('player');
    const tMod = performance.now() - t0;
    P.open({url, title: 'perf test', resumeKey: 'perf2412'});
    const v = await new Promise((ok) => { const f = () => { const x = document.querySelector('video'); if (x) ok(x); else setTimeout(f, 10); }; f(); });
    const tVid = performance.now() - t0;
    const ff = await new Promise((ok) => {
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => { self.__pfFF = 1; ok(performance.now() - t0); });
      else v.addEventListener('playing', () => ok(performance.now() - t0), {once: true});
      setTimeout(() => ok(-1), 20000);
    });
    const seeks = [];
    for (const to of [30, 8, 50]) {
      await new Promise((ok) => setTimeout(ok, 800));
      const s = performance.now();
      await new Promise((ok) => { const done = () => ok(); v.addEventListener('seeked', done, {once: true}); v.currentTime = to; setTimeout(done, 8000); });
      const sk = performance.now() - s;
      const fr = await new Promise((ok) => { if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => ok(performance.now() - s)); else ok(sk); setTimeout(() => ok(-1), 5000); });
      seeks.push([sk, fr]);
    }
    nT = 0; nI = 0;
    await new Promise((ok) => st(ok, 5000));
    const timers5s = [nT, nI];
    self.setTimeout = st; self.setInterval = si;
    const rec = self.TNPerf && TNPerf.last ? (TNPerf.last(1)[0] || null) : null;
    const scripts = performance.getEntriesByType('resource').filter((x) => x.startTime >= t0 - 1 && /\.js$/.test(x.name.split('?')[0])).map((x) => x.name.split('/').pop() + '@' + Math.round(x.startTime - t0));
    return {rec: rec && rec.stages ? rec.stages : rec, scripts, tMod, tVid, ff, seeks, timers5s, heap: performance.memory ? performance.memory.usedJSHeapSize : 0};
  }, BASE + '__v.webm');
  const lt = await p.evaluate(() => self.__pf.lt.filter((x) => x[0] > performance.now() - 8000));
  out.player = Object.assign(r, {ltPlaying: lt});
  console.log(`player: module ${r0(r.tMod)} ms, <video> ${r0(r.tVid)} ms, first frame ${r0(r.ff)} ms | seeks (seeked / next frame ms): ${r.seeks.map((s) => r0(s[0]) + '/' + r0(s[1])).join(', ')} | ` +
    `timers started in 5 s of playing: ${r.timers5s[0]} timeouts, ${r.timers5s[1]} intervals | long tasks last 8 s: ${lt.length} | heap ${r0(r.heap / 1048576)} MB` + (errs.length ? ' | page errors: ' + errs.slice(0, 3).join(' / ') : ''));
  console.log('player stages:', JSON.stringify(r.rec).slice(0, 600), '\nscripts loaded after open (ms):', r.scripts.join(', '));
  await ctx.close();
}
if (ONLY.includes('pprof') && haveVid) {
  // where the player's open -> first frame time goes (CPU profile, self ms by file)
  const {ctx} = await newCtx({});
  const p = await ctx.newPage(); const c = await throttle(p);
  await p.goto(BASE + '#/'); await p.waitForFunction(() => self.TN && TN.view, null, {timeout: 60000}); await settle(p, 800, 30000);
  await p.evaluate(() => TN.provider('player'));
  await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', {interval: 200}); await c.send('Profiler.start');
  const ff = await p.evaluate(async (url) => {
    const t0 = performance.now(); const P = await TN.provider('player'); P.open({url, title: 'perf test', resumeKey: 'perf2412b'});
    const v = await new Promise((ok) => { const f = () => { const x = document.querySelector('video'); if (x) ok(x); else setTimeout(f, 5); }; f(); });
    return new Promise((ok) => { v.requestVideoFrameCallback(() => ok(performance.now() - t0)); setTimeout(() => ok(-1), 20000); });
  }, BASE + '__v.webm');
  const {profile} = await c.send('Profiler.stop');
  const dt = {}, byFile = {}, byFn = {};
  for (let i = 0; i < profile.samples.length; i++) dt[profile.samples[i]] = (dt[profile.samples[i]] || 0) + (profile.timeDeltas[i] || 0);
  profile.nodes.forEach((n) => { const t = (dt[n.id] || 0) / 1000, f = n.callFrame, u = (f.url || '').replace(BASE, '') || '(' + f.functionName + ')';
    byFile[u] = (byFile[u] || 0) + t; const k = u + ':' + (f.functionName || '(anon)') + ':' + (f.lineNumber + 1); byFn[k] = (byFn[k] || 0) + t; });
  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => k + ' ' + Math.round(v)).join(', ');
  console.log('player open -> first frame ' + Math.round(ff) + ' ms; CPU by file: ' + top(byFile, 16) + '\n  by function: ' + top(byFn, 25));
  await ctx.close();
}
const j = arg('json', '');
if (j) fs.writeFileSync(j, JSON.stringify(out, null, 1));
await browser.close(); srv.close();
console.log('perf_2412 done (CPU x' + RATE + ', median of ' + RUNS + ')');
