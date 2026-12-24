'use strict';
// node t_sw.js - the service worker's "network first, the cached copy on a stalled link" rule (web/sw.js raceCache,
// 6.5.1). sw.js is run in a bare context (no fetch events fire); only the pure helper is tested.
const fs = require('fs'), path = require('path'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }

// 6.7.5: the handlers are kept, and a small Cache Storage / fetch / clients stand in for the browser's
const handlers = {}, stores = new Map(), netCalls = [];
const cacheOf = (name) => { if (!stores.has(name)) stores.set(name, new Map()); const m = stores.get(name);
  return {match: async (req) => m.get(typeof req === 'string' ? req : req.url), put: async (req, r) => { m.set(req.url, r); }}; };
const fakeCaches = {open: async (name) => cacheOf(name), keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name),
  match: async (req) => { for (const m of stores.values()) { const r = m.get(typeof req === 'string' ? req : req.url); if (r) return r; } return undefined; }};
function FakeResponse(body, init) { this.body = body; this.status = (init && init.status) || 200; this.headers = (init && init.headers) || {}; this.type = 'basic'; }
FakeResponse.prototype.clone = function () { const r = new FakeResponse(this.body, {status: this.status, headers: this.headers}); r.type = this.type; r.from = this.from; return r; };
FakeResponse.error = () => { const r = new FakeResponse(null, {status: 0}); r.type = 'error'; return r; };
let netFails = false;
const fakeFetch = (req, o) => { netCalls.push({url: typeof req === 'string' ? req : req.url, o: o || null}); if (netFails) return Promise.reject(new Error('offline')); const r = new FakeResponse('net:' + (typeof req === 'string' ? req : req.url), {status: 200}); r.from = 'net'; return Promise.resolve(r); };
const request = (url, o) => { const h = (o && o.headers) || {}; return {url, method: (o && o.method) || 'GET', mode: (o && o.mode) || 'cors',
  headers: {has: (k) => k.toLowerCase() in h, get: (k) => (k.toLowerCase() in h ? h[k.toLowerCase()] : null)}}; };
const tgMsgs = [];
const tgClient = {postMessage: (msg, ports) => { tgMsgs.push(msg);
  if (msg.tgplay === 'info') ports[0].postMessage({known: true, ok: true, size: 5000000, mime: 'video/mp4'});
  else if (msg.tgplay === 'read') ports[0].postMessage({known: true, ok: true, bytes: new ArrayBuffer(msg.open ? 1000 : msg.end - msg.start + 1)}); }};
const box = {importScripts: () => {}, addEventListener: (type, fn) => { handlers[type] = fn; }, setTimeout, clearTimeout, Promise, URL, console, WEB_VERSION: 'test', MessageChannel,
  location: {origin: 'https://example.test', href: 'https://example.test/web/sw.js'}, caches: fakeCaches, Response: FakeResponse, fetch: fakeFetch,
  clients: {get: async () => tgClient, matchAll: async () => [tgClient], claim: async () => {}}};
box.self = box;
vm.runInNewContext(fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8'), box, {filename: 'sw.js'});
const race = box.raceCache;
const later = (ms, v, fail) => new Promise((res, rej) => setTimeout(() => (fail ? rej(v) : res(v)), ms));
const src0 = () => fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8');
const never = () => new Promise(() => {});

(async () => {
  ok(typeof race === 'function', 'sw.js exports raceCache');
  // the network answers before the timer: the network answer, and the cache is never asked
  let asked = 0;
  ok(await race(later(5, 'net'), () => { asked++; return Promise.resolve('cache'); }, 60) === 'net' && asked === 0, 'a quick network answer wins; the cache is not read');
  // the timer fires and there is a cached copy
  ok(await race(later(200, 'net'), () => Promise.resolve('cache'), 20) === 'cache', 'a stalled network: the cached copy after the wait');
  ok(await race(never(), Promise.resolve('cache'), 20) === 'cache', 'a network that never answers: the cached copy (a promise is accepted too)');
  // the timer fires without a cached copy: the wait for the network goes on
  ok(await race(later(80, 'net'), () => Promise.resolve(undefined), 20) === 'net', 'nothing cached: keeps waiting for the network');
  // the network fails
  ok(await race(later(5, new Error('down'), true), () => Promise.resolve('cache'), 500) === 'cache', 'a failed network with a cached copy: the copy, at once');
  let err = null;
  try { await race(later(5, new Error('down'), true), () => Promise.resolve(undefined), 500); } catch (e) { err = e; }
  ok(err && err.message === 'down', 'a failed network with nothing cached: rejects with the network error (the caller falls back)');
  err = null;
  try { await race(later(5, new Error('down'), true), () => Promise.reject(new Error('cache broke')), 500); } catch (e) { err = e; }
  ok(err && err.message === 'down', 'a cache that throws is treated as nothing cached');
  // a late network failure after the cached answer won raises nothing
  let unhandled = 0;
  const onUn = () => { unhandled++; };
  process.on('unhandledRejection', onUn);
  ok(await race(later(60, new Error('late'), true), () => Promise.resolve('cache'), 10) === 'cache', 'the cached copy won ...');
  await later(120);
  process.removeListener('unhandledRejection', onUn);
  ok(unhandled === 0, '... and the late network failure is not an unhandled rejection');
  // 6.5.1: the compat engine asks for 1 MiB + 1 after a seek (ioLoaderOptions.preload): every answer is complete
  const tr = box.tgRange, MB = 1048576, SZ = 50 * MB + 12345;
  [0, 7, MB, 3 * MB + 333].forEach((x) => { const r = tr('bytes=' + x + '-' + (x + MB), SZ); ok(r && r.start === x && r.end === x + MB, 'tgRange gives the full 1 MiB+1 at ' + x); });
  const tail = tr('bytes=' + (SZ - 100) + '-' + (SZ - 100 + MB), SZ);
  ok(tail && tail.end === SZ - 1, 'tgRange at the file tail ends at the last byte');
  ok(tr('bytes=0-' + (5 * MB - 1), SZ).end === 2 * MB - 1, 'a 5 MiB ask is capped at 2 MiB (why compat.js asks 1 MiB)');
  ok(/\(e\.request\.method === 'GET' \|\| e\.request\.method === 'HEAD'\) && \/\\\/tgstream/.test(src0()) && /req\.method === 'HEAD'\) return new Response\(null, \{status: 200/.test(src0()), 'HEAD on /tgstream/ is answered from info (size, no body)');
  // the handler: no race for a query (the update check) or a Range request; a navigation falls back to index.html
  const src = fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8');
  ok(/if \(\(u\.search && !nav\) \|\| e\.request\.headers\.has\('range'\)\) \{ e\.respondWith\(net\.catch\(offline\)\); return; \}/.test(src), 'a request with a query or a Range header is not raced');
  ok(/nav \? c\.match\('index\.html'\) : undefined/.test(src) && /e\.waitUntil\(net\.then\(/.test(src), 'a navigation falls back to the shell; a late answer still refreshes the cache');
  // ------------------------------------------------------------ 6.7.5
  // the read message says when the Range header had no end (the page may then answer a cold stream with part 0 alone)
  const to = box.tgOpen;
  ok(to('') && to(null) && to(undefined) && to('bytes=0-') && to('bytes=524288-') && to(' bytes=7- '), 'tgOpen: no header and bytes=a- are open ranges');
  ok(!to('bytes=0-99') && !to('bytes=-500') && !to('bytes=0-1') && !to('items=0-'), 'tgOpen: a closed range, a suffix range and junk are not');
  const KEY = '0123456789abcdef01234567';
  const serve = async (range) => { tgMsgs.length = 0; const r = await box.tgServe(request('https://example.test/web/tgstream/' + KEY, {headers: range ? {range} : {}}), KEY, null, 'c1'); return {r, read: tgMsgs.find((m) => m.tgplay === 'read')}; };
  let a = await serve('bytes=0-');
  ok(a.read && a.read.open === true && a.read.start === 0 && a.read.end === 2 * MB - 1 && a.read.rid && a.read.key === KEY, 'bytes=0-: the read message carries open:true (and the same start / capped end as before)');
  ok(a.r.status === 206 && a.r.headers['Content-Range'] === 'bytes 0-999/5000000' && a.r.headers['Content-Length'] === '1000', 'the answer is built from the bytes the page sent (a short first part is a valid 206)');
  a = await serve('');
  ok(a.read && a.read.open === true, 'no Range header: open too');
  a = await serve('bytes=100-1048675');
  ok(a.read && !('open' in a.read) && a.read.start === 100 && a.read.end === 1048675 && a.r.headers['Content-Range'] === 'bytes 100-1048675/5000000', 'a closed range (the engine, Safari): no open flag, every byte asked');
  a = await serve('bytes=-500');
  ok(a.read && !('open' in a.read) && a.read.start === 4999500, 'a suffix range is not open');
  // vendor/ is served cache-first from a cache of its own
  const fetchEv = (url, o) => { const ev = {request: request(url, o), clientId: 'c1', answered: null, respondWith(p) { ev.answered = Promise.resolve(p); }, waitUntil() {}}; handlers.fetch(ev); return ev; };
  const V = 'https://example.test/web/vendor/avplayer-1.3.1/avplayer.js';
  netCalls.length = 0;
  let ev = fetchEv(V), res = await ev.answered;
  ok(res && res.from === 'net' && netCalls.length === 1 && netCalls[0].o === null, 'vendor file, first time: from the network (a plain fetch, the HTTP cache may serve it)');
  await later(5);
  ok(stores.has('bn-vendor-1') && stores.get('bn-vendor-1').has(V) && !(stores.get('bn-web-test') || new Map()).has(V), 'and stored in the vendor cache, not the version cache');
  netFails = true; netCalls.length = 0;
  res = await fetchEv(V).answered;
  ok(res && res.body === 'net:' + V && netCalls.length === 0, 'second time: from the cache, the network is not touched (works offline)');
  netFails = false;
  // a copy the shell precached (fflate) is used and moved into the vendor cache
  const F = 'https://example.test/web/vendor/fflate-0.8.2.umd.js';
  cacheOf('bn-web-test').put({url: F}, new FakeResponse('precached', {status: 200}));
  netCalls.length = 0;
  res = await fetchEv(F).answered; await later(5);
  ok(res.body === 'precached' && netCalls.length === 0 && stores.get('bn-vendor-1').has(F), 'a precached vendor file is served without the network and kept');
  // not cache-first: a query, a Range request, a path that only looks like vendor/, another module
  ok(!box.isVendor(new URL(V + '?v=2'), request(V + '?v=2')) && !box.isVendor(new URL(V), request(V, {headers: {range: 'bytes=0-9'}})) &&
     !box.isVendor(new URL('https://example.test/vendor/x.js'), request('https://example.test/vendor/x.js')) &&
     !box.isVendor(new URL('https://cdn.example/web/vendor/x.js'), request('https://cdn.example/web/vendor/x.js')) &&
     !box.isVendor(new URL(V), request(V, {method: 'POST'})) && box.isVendor(new URL(V), request(V)), 'isVendor: only a plain GET under <scope>/vendor/');
  netCalls.length = 0;
  ev = fetchEv('https://example.test/web/app.js'); await ev.answered;
  // 24.12: the site's version.js is asked first (perf 24.12: cache first only while the site runs this very version);
  // this fake site answers another text, so the file goes the network-first way
  const own = netCalls.filter((c) => !/version\.js\?sw=/.test(c.url));
  ok(own.length === 1 && own[0].o && own[0].o.cache === 'no-cache' && netCalls.length === 2, 'the app\'s own files stay network-first while the site has another version (a new version shows at once)');
  // offline and nothing cached: an error answer, not a hang
  netFails = true;
  res = await fetchEv('https://example.test/web/vendor/never-seen-1.0.js').answered;
  ok(res && res.type === 'error', 'vendor file, offline, never cached: Response.error()');
  netFails = false;
  // activate: old version caches go, this version's cache and the vendor cache stay
  cacheOf('bn-web-6.7.4'); cacheOf('something-else');
  let done = null;
  handlers.activate({waitUntil: (p) => { done = p; }});
  await done;
  ok(stores.has('bn-vendor-1') && stores.has('bn-web-test') && !stores.has('bn-web-6.7.4') && !stores.has('something-else') && stores.get('bn-vendor-1').has(V), 'activate keeps the vendor cache (and its files) and this version\'s cache only');
  // the new module files are precached tolerantly (MODULES), never in SHELL (one 404 there fails the whole install)
  const shellTxt = /const SHELL = \[([\s\S]*?)\];/.exec(src)[1], modTxt = /const MODULES = \[([\s\S]*?)\];/.exec(src)[1];
  ['perf.js', 'nativeplay.js', 'embedplay.js'].forEach((f) => ok(modTxt.includes("'" + f + "'") && !shellTxt.includes("'" + f + "'"), f + ' is in MODULES, not in SHELL'));
  ok(/MODULES\.map\(\(m\) => c\.add\(new Request\(m, \{cache: 'reload'\}\)\)\.catch\(\(\) => \{\}\)\)/.test(src), 'a module file that does not exist yet does not fail the install');
  // 11.7.0: a newer version waits (or installs): the open page gets this version's own precached files, never the new
  // ones from the network (old app.js + new module); nothing waiting: network first as before
  const M = 'https://example.test/web/marks.js';
  cacheOf('bn-web-test').put({url: M}, new FakeResponse('old-marks', {status: 200}));
  cacheOf('bn-web-new').put({url: M}, new FakeResponse('new-marks-cached', {status: 200}));
  box.registration = {waiting: {}, installing: null};
  netCalls.length = 0;
  res = await fetchEv(M).answered;
  ok(res && res.body === 'old-marks' && netCalls.length === 0, '11.7.0: a newer worker waits: a module comes from this version\'s cache, not the network');
  box.registration = {waiting: null, installing: {}};
  res = await fetchEv(M).answered;
  ok(res && res.body === 'old-marks' && netCalls.length === 0, '11.7.0: ... and while it installs');
  res = await fetchEv('https://example.test/web/notcached.js').answered;
  ok(res && res.from === 'net' && netCalls.length === 1, '11.7.0: a file this version never cached still comes from the network');
  netCalls.length = 0;
  const vq = fetchEv('https://example.test/web/version.js?u=1');
  // 11.11.0: not even answered by the worker now - the browser asks the network itself (offline it fails, never the cache)
  ok(vq.answered === null && netCalls.length === 0, '11.7.0 / 11.11.0: the update check (a query) still asks the network (past the worker)');
  box.registration = {waiting: null, installing: null};
  netCalls.length = 0;
  res = await fetchEv(M).answered;
  ok(res && res.from === 'net' && netCalls.length === 1, '11.7.0: nothing waiting: network first as before');
  delete box.registration;
  // 11.8.0: the offline / stalled fallback reads this version's own cache only - never a newer version's cache or a pv: cache
  netFails = true;
  const W = 'https://example.test/web/srt.js';
  cacheOf('bn-web-new').put({url: W}, new FakeResponse('new-srt', {status: 200}));
  cacheOf('pv:x').put({url: W}, new FakeResponse('pv-srt', {status: 200}));
  res = await fetchEv(W).answered;
  ok(res && res.type === 'error', '11.8.0: offline, not in this version\'s cache: an error answer, not the newer version\'s file');
  cacheOf('bn-web-test').put({url: W}, new FakeResponse('own-srt', {status: 200}));
  res = await fetchEv(W).answered;
  ok(res && res.body === 'own-srt', '11.8.0: offline: this version\'s own copy');
  cacheOf('bn-web-new').put({url: 'index.html'}, new FakeResponse('new-index', {status: 200}));
  res = await fetchEv('https://example.test/web/some/page', {mode: 'navigate'}).answered;
  ok(res && res.type === 'error', '11.8.0: an offline navigation never falls back to a newer version\'s index.html');
  cacheOf('bn-web-test').put({url: 'index.html'}, new FakeResponse('own-index', {status: 200}));
  res = await fetchEv('https://example.test/web/some/page', {mode: 'navigate'}).answered;
  ok(res && res.body === 'own-index', '11.8.0: ... but to this version\'s index.html');
  netFails = false;
  ok(!/caches\.match\(e\.request/.test(src), '11.8.0: the fetch handler never matches across every cache');
  ['gdrive_cb.js', 'data/help/guide.json', 'data/help/trouble.json'].forEach((f) => ok(modTxt.includes("'" + f + "'") && fs.existsSync(path.join(WEB, f)), '11.8.0: ' + f + ' exists and is precached (MODULES)'));
  console.log(fails ? 't_sw FAILED ' + fails + ' of ' + n : 't_sw OK (' + n + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
