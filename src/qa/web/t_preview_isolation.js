'use strict';
// node src/qa/web/t_preview_isolation.js - V10 step U6: the web preview cannot touch the live app's storage.
// Builds the preview (src/tools/preview_build.py) into .preview_out/iso/TeleNova/web-v10, serves it NEXT TO the live
// web/ (read-only, /TeleNova/web/) on ONE local origin (127.0.0.1, a port in 8350-8399), opens ONE headless Chrome /
// Edge (DevTools protocol on another port of the range, throw-away profile inside .preview_out/) and checks:
//   1. live data first (incl. a FAKE Telegram session value), then the live app boots; snapshot S1 of the raw storage
//   2. the preview boots and is used (localStorage, sessionStorage, IndexedDB, Cache Storage, its service worker,
//      BroadcastChannel, Web Locks, a few routes): it sees none of the live data, its view never shows a pv: name,
//      and snapshot S2 shows the live part byte-identical to S1
//   3. reverse: the live app boots and is used again; snapshot S3 shows the preview part identical to S2, and the
//      preview still reads its own values
// Ends with "t_preview_isolation OK (n checks)"; "SKIPPED" (exit 0) when no Chrome / Edge is installed.
const http = require('http');
const fs = require('fs');
const path = require('path');
const {spawn, spawnSync} = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const OUT = path.join(ROOT, '.preview_out', 'iso');
const SITE = path.join(OUT, 'TeleNova');
const PREVIEW = path.join(SITE, 'web-v10');
const LIVE = path.join(ROOT, 'web');
const NS = 'pv:web-v10:';
const PORTS = [8350, 8399];
const BROWSERS = [process.env.CHROME_BIN, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
const exe = BROWSERS.find((p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } });
if (!exe) { console.log('t_preview_isolation SKIPPED (no Chrome / Edge found; set CHROME_BIN)'); process.exit(0); }
if (typeof WebSocket !== 'function') { console.log('t_preview_isolation SKIPPED (Node without a global WebSocket; needs Node 22+)'); process.exit(0); }

let checks = 0;
const fails = [];
const ok = (cond, what, extra) => { checks++; if (cond) console.log('ok   ' + what); else { fails.push(what); console.log('FAIL ' + what + (extra !== undefined ? ' -> ' + JSON.stringify(extra).slice(0, 600) : '')); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- build ----
const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
fs.mkdirSync(SITE, {recursive: true});
const b = spawnSync(py, [path.join(ROOT, 'src', 'tools', 'preview_build.py'), '--src', LIVE, '--out', PREVIEW], {encoding: 'utf-8'});
if (b.status !== 0) { console.log('FAIL preview build\n' + b.stdout + b.stderr); process.exit(1); }
// negative control: TN_PV_CONTROL=1 empties the shim, so the preview is a plain copy - the test must then FAIL
if (process.env.TN_PV_CONTROL === '1') { fs.writeFileSync(path.join(PREVIEW, 'preview_ns.js'), '// control run: no namespace\n'); console.log('CONTROL RUN: shim disabled, failures expected'); }

// ---- server: /TeleNova/web/ = live web/ (read-only), /TeleNova/web-v10/ = the build, /TeleNova/raw.html = no app ----
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.txt': 'text/plain'};
function serveFile(res, base, rel) {
  const file = path.normalize(path.join(base, rel || 'index.html'));
  if (!file.startsWith(path.normalize(base))) { res.writeHead(403); res.end(); return; }
  fs.stat(file, (e, st) => {
    const f = !e && st.isDirectory() ? path.join(file, 'index.html') : file;
    fs.readFile(f, (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, {'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store'});
      res.end(data);
    });
  });
}
const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/TeleNova/raw.html') { res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}); res.end('<!doctype html><title>raw</title><p>raw storage view</p>'); return; }
  let m = /^\/TeleNova\/web\/(.*)$/.exec(p);
  if (m) return serveFile(res, LIVE, m[1]);
  m = /^\/TeleNova\/web-v10\/(.*)$/.exec(p);
  if (m) return serveFile(res, PREVIEW, m[1]);
  res.writeHead(404); res.end();
});
function listen(port) {
  return new Promise((resolve, reject) => {
    if (port > PORTS[1]) { reject(new Error('no free port in 8350-8399')); return; }
    server.once('error', () => resolve(listen(port + 1)));
    server.listen(port, '127.0.0.1', () => resolve(port));
  });
}
function freePort(from, not) {
  return new Promise((resolve, reject) => {
    if (from > PORTS[1]) { reject(new Error('no free port for DevTools')); return; }
    if (from === not) { resolve(freePort(from + 1, not)); return; }
    const s = http.createServer();
    s.once('error', () => resolve(freePort(from + 1, not)));
    s.listen(from, '127.0.0.1', () => s.close(() => resolve(from)));
  });
}

// ---- minimal DevTools-protocol client ----
class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.wait = new Map(); this.handlers = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
      if (msg.id && this.wait.has(msg.id)) { const w = this.wait.get(msg.id); this.wait.delete(msg.id); if (msg.error) w.no(new Error(msg.error.message)); else w.ok(msg.result); }
      else if (msg.method) this.handlers.forEach((h) => h(msg));
    });
  }
  send(method, params, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({id, method, params: params || {}, sessionId}));
    return new Promise((ok, no) => { this.wait.set(id, {ok, no}); setTimeout(() => { if (this.wait.delete(id)) no(new Error('timeout ' + method)); }, 60000); });
  }
}
async function evalIn(cdp, sid, expr) {
  const r = await cdp.send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}, sid);
  if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
  return r.result.value;
}
async function go(cdp, sid, url, settle) {
  await cdp.send('Page.navigate', {url}, sid);
  for (let i = 0; i < 100; i++) {
    await sleep(150);
    try { if (await evalIn(cdp, sid, `document.readyState === 'complete' && location.href === ${JSON.stringify(url)}`)) break; } catch (e) { /* navigating */ }
  }
  await sleep(settle || 300);
}

const RAW_SNAPSHOT = `(async () => {
  const ls = {}, ss = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls[k] = localStorage.getItem(k); }
  for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); ss[k] = sessionStorage.getItem(k); }
  const dbs = (await indexedDB.databases()).map((d) => d.name + '@' + d.version).sort();
  const cs = (await caches.keys()).sort();
  const cacheUrls = {};
  for (const n of cs) { const c = await caches.open(n); cacheUrls[n] = (await c.keys()).map((r) => r.url).sort(); }
  const rec = async (name) => {
    if (!dbs.some((d) => d.indexOf(name + '@') === 0)) return null;
    return await new Promise((res) => { const r = indexedDB.open(name); r.onsuccess = () => { const db = r.result;
      if (!db.objectStoreNames.contains('k')) { db.close(); res('(no store)'); return; }
      const g = db.transaction('k').objectStore('k').get('a'); g.onsuccess = () => { db.close(); res(g.result === undefined ? '(none)' : g.result); }; g.onerror = () => { db.close(); res('(error)'); }; };
      r.onerror = () => res('(open error)'); });
  };
  return {ls, ss, dbs, cs, cacheUrls, liveRec: await rec('tn_iso_live'), pvRec: await rec(${JSON.stringify(NS)} + 'tn_iso_live')};
})()`;
const isPv = (n) => String(n).indexOf(NS) === 0 || /^pv:web-v10:/.test(String(n).split('@')[0]);
function part(s, pv) {
  const pick = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => isPv(k) === pv));
  return {ls: pick(s.ls), ss: pick(s.ss), dbs: s.dbs.filter((d) => isPv(d) === pv), cs: s.cs.filter((c) => isPv(c) === pv),
    cacheUrls: pick(s.cacheUrls), rec: pv ? s.pvRec : s.liveRec};
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const diff = (a, b) => {
  const out = [];
  for (const sec of ['ls', 'ss', 'cacheUrls']) {
    const ks = new Set([...Object.keys(a[sec]), ...Object.keys(b[sec])]);
    for (const k of ks) if (JSON.stringify(a[sec][k]) !== JSON.stringify(b[sec][k])) out.push(sec + ':' + k);
  }
  for (const sec of ['dbs', 'cs']) if (!same(a[sec], b[sec])) out.push(sec + ': ' + JSON.stringify(a[sec]) + ' -> ' + JSON.stringify(b[sec]));
  if (!same(a.rec, b.rec)) out.push('idb record');
  return out;
};

(async () => {
  const port = await listen(PORTS[0]);
  const dport = await freePort(port + 1, port);
  const base = `http://127.0.0.1:${port}/TeleNova/`;
  const profile = path.join(OUT, 'profile-' + Date.now());
  fs.mkdirSync(profile, {recursive: true});
  const child = spawn(exe, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
    '--remote-debugging-port=' + dport, '--remote-allow-origins=*', '--user-data-dir=' + profile, '--window-size=1280,720', 'about:blank'], {stdio: 'ignore'});
  let cdp = null;
  const cleanup = (code) => {
    try { if (cdp) cdp.ws.close(); } catch (e) { /* closed */ }
    try { child.kill(); } catch (e) { /* gone */ }
    server.close();
    setTimeout(() => { try { fs.rmSync(profile, {recursive: true, force: true}); } catch (e) { /* the browser still holds it */ } process.exit(code); }, 1500);
  };
  const hard = setTimeout(() => { console.log('FAIL timeout (240 s)'); cleanup(1); }, 240000);
  try {
    let ver = null;
    for (let i = 0; i < 60 && !ver; i++) { await sleep(250); ver = await fetch(`http://127.0.0.1:${dport}/json/version`).then((r) => r.json()).catch(() => null); }
    if (!ver) throw new Error('the browser did not open DevTools on port ' + dport);
    const ws = new WebSocket(ver.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.addEventListener('open', r, {once: true}); ws.addEventListener('error', j, {once: true}); });
    cdp = new CDP(ws);
    const tab = async () => {
      const {targetId} = await cdp.send('Target.createTarget', {url: 'about:blank'});
      const {sessionId} = await cdp.send('Target.attachToTarget', {targetId, flatten: true});
      await cdp.send('Page.enable', {}, sessionId); await cdp.send('Runtime.enable', {}, sessionId);
      return sessionId;
    };
    const A = await tab();
    const errs = {phase: 'seed', live: new Set(), preview: new Set()};
    cdp.handlers.push((m) => {
      if (m.sessionId !== A || m.method !== 'Runtime.exceptionThrown') return;
      const d = m.params.exceptionDetails; const t = ((d.exception && d.exception.description) || d.text || '').split('\n')[0];
      if (errs[errs.phase]) errs[errs.phase].add(t);
    });

    // 1. live data, then the live app boots
    await go(cdp, A, base + 'raw.html');
    await evalIn(cdp, A, `(async () => {
      localStorage.setItem('bn_tg_session', 'FAKE-TEST-SESSION-not-a-real-one'); localStorage.setItem('bn_iso_marker', 'live-1');
      sessionStorage.setItem('bn_iso_s', 'live-s');
      await new Promise((res, rej) => { const r = indexedDB.open('tn_iso_live', 1); r.onupgradeneeded = () => r.result.createObjectStore('k');
        r.onsuccess = () => { const tx = r.result.transaction('k', 'readwrite'); tx.objectStore('k').put('live-rec', 'a'); tx.oncomplete = () => { r.result.close(); res(); }; }; r.onerror = rej; });
      const c = await caches.open('bn-web-live-test'); await c.put('/TeleNova/web/iso.txt', new Response('live'));
      return true; })()`);
    errs.phase = 'live';
    await go(cdp, A, base + 'web/', 5000);
    ok(await evalIn(cdp, A, `typeof window.__TN_NS__ === 'undefined'`), 'live page runs without the namespace shim');
    await go(cdp, A, base + 'raw.html');
    const S1 = await evalIn(cdp, A, RAW_SNAPSHOT);
    ok(Object.keys(S1.ls).length > 2, 'live app wrote its own keys (' + Object.keys(S1.ls).length + ')', Object.keys(S1.ls));
    ok(part(S1, true).dbs.length + part(S1, true).cs.length + Object.keys(part(S1, true).ls).length === 0, 'no preview storage exists before the preview runs');

    // 2. the preview
    errs.phase = 'preview';
    await go(cdp, A, base + 'web-v10/', 5000);
    const v = await evalIn(cdp, A, `(async () => {
      const keys = []; for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
      return {ns: window.__TN_NS__, tg: localStorage.getItem('bn_tg_session'), marker: localStorage.getItem('bn_iso_marker'),
        prop: localStorage.bn_tg_session, inop: 'bn_tg_session' in localStorage, ss: sessionStorage.getItem('bn_iso_s'),
        keys, okeys: Object.keys(localStorage), skeys: Object.keys(sessionStorage),
        dbs: (await indexedDB.databases()).map((d) => d.name), cs: await caches.keys(),
        hit: !!(await caches.match('/TeleNova/web/iso.txt')), lsTag: Object.prototype.toString.call(localStorage)};
    })()`);
    ok(v.ns === NS, 'preview namespace taken from its path: ' + v.ns, v.ns);
    ok(v.tg === null && v.prop === undefined && v.inop === false, 'preview does not see the live Telegram session', v);
    ok(v.marker === null && v.ss === null, 'preview starts empty (live localStorage / sessionStorage invisible)', v);
    ok(!v.dbs.includes('tn_iso_live') && !v.cs.includes('bn-web-live-test') && !v.hit, 'live IndexedDB / Cache Storage invisible to the preview', v);
    ok([...v.keys, ...v.okeys, ...v.skeys, ...v.dbs, ...v.cs].every((k) => k && String(k).indexOf('pv:') !== 0), 'preview view never shows the pv: prefix', v);
    ok(same([...v.keys].sort(), [...v.okeys].sort()), 'key(i) and Object.keys agree in the preview', v);
    const use = await evalIn(cdp, A, `(async () => {
      localStorage.setItem('bn_iso_marker', 'preview-1'); localStorage.bn_iso_prop = 'p'; localStorage.setItem('bn_tg_session', 'preview-own');
      localStorage.setItem('tmp_x', '1'); localStorage.removeItem('tmp_x'); delete localStorage.bn_iso_prop; localStorage.bn_iso_prop2 = 'p2';
      sessionStorage.setItem('bn_iso_s', 'preview-s'); sessionStorage.setItem('bn_setup', 'x');
      await new Promise((res, rej) => { const r = indexedDB.open('tn_iso_live', 1); r.onupgradeneeded = () => r.result.createObjectStore('k');
        r.onsuccess = () => { const db = r.result; const tx = db.transaction('k', 'readwrite'); tx.objectStore('k').put('preview-rec', 'a'); tx.oncomplete = () => { db.close(); res(db.name); }; }; r.onerror = rej; });
      const dbName = await new Promise((res) => { const r = indexedDB.open('tn_iso_live'); r.onsuccess = () => { const n = r.result.name; r.result.close(); res(n); }; });
      await new Promise((res) => { const r = indexedDB.open('tn_iso_tmp', 1); r.onsuccess = () => { r.result.close(); const d = indexedDB.deleteDatabase('tn_iso_tmp'); d.onsuccess = res; d.onerror = res; }; });
      const c = await caches.open('bn-web-live-test'); await c.put('/TeleNova/web-v10/iso.txt', new Response('preview'));
      const own = await caches.match('/TeleNova/web-v10/iso.txt');
      const named = await caches.match('/TeleNova/web-v10/iso.txt', {cacheName: 'bn-web-live-test'});
      let sw = null;
      try {
        const reg = await navigator.serviceWorker.register('sw.js');
        await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 30000))]);
        sw = {scope: reg.scope, active: !!reg.active};
      } catch (e) { sw = {error: String(e)}; }
      const ch = new BroadcastChannel('bn-tg');
      return {dbName, own: own ? await own.text() : null, named: named ? await named.text() : null, sw, chName: ch.name, chIs: ch instanceof BroadcastChannel,
        cs: await caches.keys(), lsLen: localStorage.length};
    })()`);
    ok(use.dbName === 'tn_iso_live', 'IDBDatabase.name reads without the prefix', use.dbName);
    ok(use.own === 'preview' && use.named === 'preview', "caches.match finds the preview's own entries", use);
    ok(use.chName === 'bn-tg' && use.chIs, 'BroadcastChannel name / instanceof look unchanged to the app', use);
    ok(use.sw && use.sw.active && /\/TeleNova\/web-v10\/$/.test(use.sw.scope), 'preview service worker scope is the preview folder: ' + (use.sw && use.sw.scope), use.sw);
    ok(use.cs.some((c) => /^bn-web-/.test(c)), 'preview service worker cache (seen by the preview as bn-web-<ver>): ' + use.cs.join(', '), use.cs);
    // BroadcastChannel and Web Locks across the two apps (tab B = an unshimmed page, like the live app)
    const B = await tab();
    await go(cdp, B, base + 'raw.html');
    await evalIn(cdp, B, `window.__got = {live: [], pv: []}; window.__c1 = new BroadcastChannel('bn-tg'); window.__c1.onmessage = (e) => __got.live.push(e.data);
      window.__c2 = new BroadcastChannel(${JSON.stringify(NS)} + 'bn-tg'); window.__c2.onmessage = (e) => __got.pv.push(e.data); true`);
    await evalIn(cdp, A, `(() => { const c = new BroadcastChannel('bn-tg'); c.postMessage('from-preview');
      navigator.locks.request('bn-tg', () => new Promise((r) => setTimeout(r, 4000))); return true; })()`);
    await sleep(700);
    const got = await evalIn(cdp, B, `(async () => ({got: window.__got,
      free: await navigator.locks.request('bn-tg', {ifAvailable: true}, (l) => !!l),
      pvHeld: (await navigator.locks.query()).held.map((h) => h.name)}))()`);
    ok(got.got.live.length === 0, 'a preview BroadcastChannel message does not reach the live channel', got);
    ok(got.got.pv.includes('from-preview'), 'it travels on the namespaced channel instead', got);
    ok(got.free === true && got.pvHeld.includes(NS + 'bn-tg'), "the preview's Telegram lock does not block the live one", got);
    const lq = await evalIn(cdp, A, `(async () => (await navigator.locks.query()).held.map((h) => h.name))()`);
    ok(lq.includes('bn-tg') && lq.every((n) => n.indexOf('pv:') !== 0), 'preview locks.query shows its own names unprefixed', lq);
    for (const h of ['#/settings', '#/hub', '#/live', '#/']) { await evalIn(cdp, A, `location.hash = ${JSON.stringify(h)}; true`); await sleep(1500); }
    const clr = await evalIn(cdp, A, `(() => { const keep = {}; for (const k of Object.keys(localStorage)) keep[k] = localStorage.getItem(k);
      const before = localStorage.length; localStorage.clear(); const after = localStorage.length;
      for (const k in keep) localStorage.setItem(k, keep[k]); return {before, after, back: localStorage.length}; })()`);
    ok(clr.before > 0 && clr.after === 0 && clr.back === clr.before, 'preview localStorage.clear() empties the preview view (restored after)', clr);
    errs.phase = 'none';
    await go(cdp, A, base + 'raw.html');
    const S2 = await evalIn(cdp, A, RAW_SNAPSHOT);
    const d12 = diff(part(S1, false), part(S2, false));
    ok(d12.length === 0, 'live storage unchanged after the preview ran (localStorage, sessionStorage, IndexedDB, caches)', d12);
    ok(S2.ls['bn_tg_session'] === 'FAKE-TEST-SESSION-not-a-real-one', 'live Telegram session value untouched');
    ok(S2.ls[NS + 'bn_iso_marker'] === 'preview-1' && S2.ss[NS + 'bn_iso_s'] === 'preview-s' && S2.pvRec === 'preview-rec', 'preview data lives under ' + NS, {ls: part(S2, true).ls, rec: S2.pvRec});
    ok(S2.cs.some((c) => c.indexOf(NS + 'bn-web-') === 0), 'preview service-worker cache is named ' + NS + 'bn-web-<ver>', S2.cs);
    ok(!S2.dbs.some((d) => d.indexOf(NS + 'tn_iso_tmp@') === 0), 'preview deleteDatabase removed its own database', S2.dbs);
    const appKeys = Object.keys(part(S2, true).ls).map((k) => k.slice(NS.length)).filter((k) => !/^bn_iso_|^bn_tg_session$/.test(k));
    ok(appKeys.length >= 2, 'the preview app itself wrote (namespaced) keys: ' + appKeys.join(', '), appKeys);

    // 3. reverse: the live app runs and is used again
    errs.phase = 'live';
    await go(cdp, A, base + 'web/', 5000);
    await evalIn(cdp, A, `localStorage.setItem('bn_iso_marker', 'live-2'); sessionStorage.setItem('bn_iso_s', 'live-s2'); true`);
    for (const h of ['#/settings', '#/hub', '#/']) { await evalIn(cdp, A, `location.hash = ${JSON.stringify(h)}; true`); await sleep(1500); }
    errs.phase = 'none';
    await go(cdp, A, base + 'raw.html');
    const S3 = await evalIn(cdp, A, RAW_SNAPSHOT);
    const d23 = diff(part(S2, true), part(S3, true));
    ok(d23.length === 0, 'preview storage unchanged after the live app ran', d23);
    errs.phase = 'preview';
    await go(cdp, A, base + 'web-v10/', 3000);
    const back = await evalIn(cdp, A, `({m: localStorage.getItem('bn_iso_marker'), s: sessionStorage.getItem('bn_iso_s'), tg: localStorage.getItem('bn_tg_session')})`);
    ok(back.m === 'preview-1' && back.s === 'preview-s' && back.tg === 'preview-own', 'preview reads its own values back after the live app ran', back);
    errs.phase = 'none';
    const fresh = [...errs.preview].filter((e) => !errs.live.has(e));
    ok(fresh.length === 0, 'no page error in the preview that the live app does not have too (' + errs.preview.size + ' / ' + errs.live.size + ')', fresh);
    if (errs.live.size) console.log('note: page errors in both builds (no network in the test): ' + [...errs.live].slice(0, 5).join(' | '));
  } catch (e) {
    ok(false, 'test ran to the end', String(e && e.stack || e));
  }
  clearTimeout(hard);
  console.log(fails.length ? `t_preview_isolation: ${fails.length} of ${checks} checks failed` : `t_preview_isolation OK (${checks} checks)`);
  cleanup(fails.length ? 1 : 0);
})();
