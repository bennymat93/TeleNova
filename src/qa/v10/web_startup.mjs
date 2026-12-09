// V10 phase 0: web start-up measurement (read-only; nothing is written into the repository).
//
//   1. install playwright-core OUTSIDE the repository:   mkdir %TEMP%\pw && cd %TEMP%\pw && npm init -y && npm i playwright-core
//   2. node src/qa/v10/web_startup.mjs --pw %TEMP%\pw [--browser "C:\...\msedge.exe"] [--runs 3] [--cpu 1,4,6] [--json out.json]
//
// The script serves web/ itself with `python -m http.server` on a free port (127.0.0.1, no compression, HTTP/1.0), drives an
// installed Chromium (Edge by default) headless through CDP and prints, per scenario:
//   requests / bytes by type and by host (CDP Network.*: encodedDataLength = bytes on the wire),
//   DOMContentLoaded, load, first-paint, first-contentful-paint (Paint Timing), "home" = first time #view holds a real
//   element (not a skeleton) and the rail has links, long tasks, JS heap after a forced GC once the page was idle.
// Scenarios: cold (new profile, no cache, no service worker) at each CPU slow-down, and warm (same profile, second load,
// HTTP cache + the service worker when it registered - on http://127.0.0.1 app.js does not register it, see the report).
// A fresh profile has no TMDb key and no Telegram session: "home" is the first-run home, external calls are listed by host.
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {fileURLToPath} from 'node:url';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const PW = arg('pw', process.cwd());
const require = createRequire(path.join(PW, 'x.js'));
const {chromium} = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const WEB = path.join(ROOT, 'web');
const EXE = arg('browser', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
const RUNS = Number(arg('runs', 3));
const CPUS = String(arg('cpu', '1,4,6')).split(',').map(Number);
const IDLE_MS = Number(arg('idle', 16000));          // app.js schedules background module loads up to 9 s after start
const HASH = arg('hash', '');

const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };

async function one(ctx, url, cpu) {
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Performance.enable');
  if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: cpu});
  const reqs = new Map();
  cdp.on('Network.requestWillBeSent', (e) => { reqs.set(e.requestId, {url: e.request.url, type: e.type, t: e.timestamp, bytes: 0, done: false}); });
  cdp.on('Network.responseReceived', (e) => { const r = reqs.get(e.requestId); if (r) { r.status = e.response.status; r.sw = !!e.response.fromServiceWorker; r.cache = !!e.response.fromDiskCache; } });
  cdp.on('Network.loadingFinished', (e) => { const r = reqs.get(e.requestId); if (r) { r.bytes = e.encodedDataLength; r.done = true; r.end = e.timestamp; } });
  cdp.on('Network.loadingFailed', (e) => { const r = reqs.get(e.requestId); if (r) { r.failed = e.errorText; } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  await page.addInitScript(() => {
    window.__lt = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({type: 'longtask', buffered: true}); } catch (e) {}
    const t = setInterval(() => {
      const v = document.getElementById('view'), rail = document.getElementById('rail');
      if (!v || !rail) return;
      const real = v.querySelector('a[href], button, .card, .panel, .hrow');
      const skel = v.querySelector('[class*="skel"]');
      if (!window.__railAt && rail.querySelector('a, button')) window.__railAt = performance.now();
      if (real && !window.__homeAt) window.__homeAt = performance.now();
      if (real && !skel && rail.querySelector('a, button') && !window.__homeFullAt) { window.__homeFullAt = performance.now(); }
    }, 16);
    window.__stop = () => clearInterval(t);
  });
  await page.goto(url, {waitUntil: 'load', timeout: 120000});
  await sleep(IDLE_MS * (cpu > 1 ? Math.min(cpu, 3) : 1));
  const m = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    const paint = {}; for (const p of performance.getEntriesByType('paint')) paint[p.name] = Math.round(p.startTime);
    const v = document.getElementById('view');
    return {
      dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), responseEnd: Math.round(n.responseEnd), domInteractive: Math.round(n.domInteractive),
      fp: paint['first-paint'], fcp: paint['first-contentful-paint'],
      rail: window.__railAt && Math.round(window.__railAt), home: window.__homeAt && Math.round(window.__homeAt), homeFull: window.__homeFullAt && Math.round(window.__homeFullAt),
      longTasks: window.__lt.length, longTaskMs: window.__lt.reduce((a, b) => a + b[1], 0), longestTask: window.__lt.reduce((a, b) => Math.max(a, b[1]), 0),
      scripts: document.scripts.length, styles: document.querySelectorAll('link[rel=stylesheet], style').length,
      domNodes: document.getElementsByTagName('*').length, viewChildren: v ? v.children.length : -1, hash: location.hash,
      viewClasses: v ? Array.from(new Set(Array.from(v.querySelectorAll('*')).slice(0, 400).map((e) => e.className && String(e.className).split(' ')[0]).filter(Boolean))).slice(0, 25) : [],
      sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller), tn: !!self.TN, ver: self.WEB_VERSION,
      lsKeys: Object.keys(localStorage).length, lsBytes: Object.keys(localStorage).reduce((a, k) => a + k.length + String(localStorage.getItem(k)).length, 0),
    };
  });
  await cdp.send('HeapProfiler.collectGarbage');
  await sleep(300);
  const pm = (await cdp.send('Performance.getMetrics')).metrics.reduce((o, x) => (o[x.name] = x.value, o), {});
  const all = Array.from(reqs.values()).filter((r) => !/^(data|blob|chrome-extension):/.test(r.url));
  const origin = new URL(url).origin;
  const byType = {}, byHost = {};
  for (const r of all) {
    const t = r.type || 'Other'; (byType[t] = byType[t] || {n: 0, bytes: 0}); byType[t].n++; byType[t].bytes += r.bytes;
    const h = r.url.startsWith(origin) ? 'local' : new URL(r.url).host; (byHost[h] = byHost[h] || {n: 0, bytes: 0, failed: 0}); byHost[h].n++; byHost[h].bytes += r.bytes; if (r.failed) byHost[h].failed++;
  }
  const t0 = Math.min(...all.map((r) => r.t));
  const upTo = (ms) => { const a = all.filter((r) => (r.t - t0) * 1000 <= ms); return {n: a.length, bytes: a.reduce((s, r) => s + r.bytes, 0)}; };
  const localScripts = all.filter((r) => r.url.startsWith(origin) && r.type === 'Script').map((r) => r.url.slice(origin.length + 1).split('?')[0]);
  const res = {
    cpu, ...m,
    requests: all.length, bytes: all.reduce((s, r) => s + r.bytes, 0),
    untilLoad: upTo(m.load), untilHome: upTo(m.homeFull || m.home || m.load),
    byType, byHost, localScripts,
    fromSW: all.filter((r) => r.sw).length, fromDiskCache: all.filter((r) => r.cache).length, failed: all.filter((r) => r.failed).map((r) => (r.url.startsWith(origin) ? r.url.slice(origin.length) : new URL(r.url).host) + ' ' + r.failed).slice(0, 12),
    heapUsed: Math.round(pm.JSHeapUsedSize), heapTotal: Math.round(pm.JSHeapTotalSize), nodes: pm.Nodes, listeners: pm.JSEventListeners,
    scriptDuration: +pm.ScriptDuration.toFixed(3), layoutDuration: +pm.LayoutDuration.toFixed(3), recalcStyleDuration: +pm.RecalcStyleDuration.toFixed(3), taskDuration: +pm.TaskDuration.toFixed(3),
    errors: errors.slice(0, 8),
  };
  const shot = arg('shot', '');
  if (shot && cpu === 1) await page.screenshot({path: shot}).catch(() => {});
  await page.close();
  return res;
}

const port = await freePort();
const srv = spawn('python', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', WEB], {stdio: 'ignore'});
await sleep(1200);
const url = 'http://127.0.0.1:' + port + '/index.html' + HASH;
const out = {url: url.replace(String(port), '<port>'), browser: EXE, runs: RUNS, idleMs: IDLE_MS, when: new Date().toISOString(), cold: {}, warm: null};
try {
  const browser = await chromium.launch({executablePath: EXE, headless: true, args: ['--disable-extensions', '--no-first-run']});
  out.browserVersion = browser.version();
  for (const cpu of CPUS) {
    const rs = [];
    for (let i = 0; i < RUNS; i++) {
      const ctx = await browser.newContext({viewport: {width: 1920, height: 1080}, locale: 'he-IL'});
      rs.push(await one(ctx, url, cpu));
      await ctx.close();
    }
    const keys = ['dcl', 'load', 'fp', 'fcp', 'rail', 'home', 'homeFull', 'longTasks', 'longTaskMs', 'longestTask', 'requests', 'bytes', 'heapUsed', 'heapTotal', 'nodes', 'domNodes', 'scriptDuration', 'layoutDuration', 'recalcStyleDuration', 'taskDuration'];
    out.cold['cpu' + cpu] = {median: Object.fromEntries(keys.map((k) => [k, med(rs.map((r) => r[k]))])), all: rs.map((r) => Object.fromEntries(keys.slice(0, 7).map((k) => [k, r[k]]))), detail: rs[0]};
  }
  // warm: one persistent context, load twice, measure the second
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bnv10-'));
  const pctx = await chromium.launchPersistentContext(dir, {executablePath: EXE, headless: true, viewport: {width: 1920, height: 1080}, locale: 'he-IL'});
  await one(pctx, url, 1);
  const w = await one(pctx, url, 1);
  out.warm = w;
  await pctx.close();
  try { fs.rmSync(dir, {recursive: true, force: true}); } catch (e) {}
  await browser.close();
} finally {
  srv.kill();
}
const j = arg('json', '');
if (j) fs.writeFileSync(j, JSON.stringify(out, null, 1));
const slim = JSON.parse(JSON.stringify(out));
for (const k of Object.keys(slim.cold)) { const d = slim.cold[k].detail; delete d.localScripts; delete d.viewClasses; }
if (slim.warm) { delete slim.warm.localScripts; delete slim.warm.viewClasses; }
console.log(JSON.stringify(slim, null, 1));
console.log('local scripts fetched (cold, cpu' + CPUS[0] + '):', out.cold['cpu' + CPUS[0]].detail.localScripts.join(' '));
console.log('view classes:', out.cold['cpu' + CPUS[0]].detail.viewClasses.join(' '));
