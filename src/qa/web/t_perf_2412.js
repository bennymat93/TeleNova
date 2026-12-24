'use strict';
// node t_perf_2412.js - 24.12 speed work: the service worker asks the site's version once per start (web/sw.js
// verCheck / siteSame / within) and, while the site runs this worker's own version, gives the scripts and style
// sheets from this version's cache; every other case stays network first. sw.js runs in a bare context with a small
// Cache Storage / fetch. No network, no browser. Ends with "t_perf_2412 OK".
const fs = require('fs'), path = require('path'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }

const handlers = {}, stores = new Map(), netCalls = [];
const cacheOf = (name) => { if (!stores.has(name)) stores.set(name, new Map()); const m = stores.get(name);
  return {match: async (req) => m.get(typeof req === 'string' ? req : req.url), put: async (req, r) => { m.set(typeof req === 'string' ? req : req.url, r); }}; };
const fakeCaches = {open: async (name) => cacheOf(name), keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name),
  match: async (req) => { for (const m of stores.values()) { const r = m.get(typeof req === 'string' ? req : req.url); if (r) return r; } return undefined; }};
function FakeResponse(body, init) { this.body = body; this.status = (init && init.status) || 200; this.ok = this.status >= 200 && this.status < 300; this.headers = {}; this.type = 'basic'; }
FakeResponse.prototype.clone = function () { const r = new FakeResponse(this.body, {status: this.status}); r.from = this.from; return r; };
FakeResponse.prototype.text = function () { return Promise.resolve(String(this.body)); };
FakeResponse.error = () => { const r = new FakeResponse(null, {status: 0}); r.type = 'error'; return r; };
// the site: its version.js says siteVersion; 'down' = offline; 'stall' = never answers
let siteVersion = 'test', net = 'up';
const fakeFetch = (req, o) => {
  const url = typeof req === 'string' ? req : req.url;
  netCalls.push({url, o: o || null});
  if (net === 'down') return Promise.reject(new Error('offline'));
  if (net === 'stall') return new Promise(() => {});
  if (/version\.js\?sw=/.test(url)) return Promise.resolve(new FakeResponse("'use strict';\nself.WEB_VERSION = '" + siteVersion + "';\n"));
  const r = new FakeResponse('net:' + url); r.from = 'net'; return Promise.resolve(r);
};
const box = {importScripts: () => {}, addEventListener: (type, fn) => { handlers[type] = fn; }, setTimeout, clearTimeout, Promise, URL, console, WEB_VERSION: 'test', MessageChannel,
  location: {origin: 'https://example.test', href: 'https://example.test/web/sw.js'}, caches: fakeCaches, Response: FakeResponse, fetch: fakeFetch,
  clients: {get: async () => null, matchAll: async () => [], claim: async () => {}}, registration: {scope: 'https://example.test/web/'}};
box.self = box;
const SRC = fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8');
vm.runInNewContext(SRC, box, {filename: 'sw.js'});
const request = (url, o) => { const h = (o && o.headers) || {}; return {url, method: 'GET', mode: (o && o.mode) || 'cors',
  headers: {has: (k) => k.toLowerCase() in h, get: (k) => (k.toLowerCase() in h ? h[k.toLowerCase()] : null)}}; };
const fetchEv = (url, o) => { const ev = {request: request(url, o), clientId: 'c1', answered: null, respondWith(p) { ev.answered = Promise.resolve(p); }, waitUntil() {}}; handlers.fetch(ev); return ev; };
const later = (ms) => new Promise((r) => setTimeout(r, ms));
const B = 'https://example.test/web/';
const own = () => netCalls.filter((c) => !/version\.js\?sw=/.test(c.url));
const asks = () => netCalls.filter((c) => /version\.js\?sw=/.test(c.url));
const precache = (f, body) => cacheOf('bn-web-test').put({url: B + f}, Object.assign(new FakeResponse(body || 'cached:' + f), {from: 'cache'}));

(async () => {
  ok(typeof box.verCheck === 'function' && typeof box.siteSame === 'function' && typeof box.within === 'function', 'sw.js exports verCheck / siteSame / within');
  ['app.js', 'style.css', 'v10.js', 'index.html', 'data/changelog.json', 'icon.png', 'player.js'].forEach((f) => precache(f));
  // 1. a start while the site runs this version: one question, the scripts and style sheets from the cache
  netCalls.length = 0;
  const nav = fetchEv(B + '#/', {mode: 'navigate'});
  let r = await nav.answered;
  ok(r && r.from === 'net', 'the page itself (navigation) still comes from the network');
  ok(asks().length === 1 && asks()[0].o && asks()[0].o.cache === 'no-store', 'the navigation asks the site\'s version.js once (no-store, past every cache)');
  const files = await Promise.all(['app.js', 'style.css', 'v10.js', 'player.js'].map((f) => fetchEv(B + f).answered));
  ok(files.every((x) => x && x.from === 'cache'), 'same version: app.js, style.css, v10.js, player.js from this version\'s cache');
  ok(own().length === 1 && asks().length === 1, 'and no network request for them (only the page + the one version question)');
  // not touched by the rule: data, pictures, a query, a Range request
  netCalls.length = 0;
  r = await fetchEv(B + 'data/changelog.json').answered;
  ok(r.from === 'net' && own().length === 1, 'data (json) stays network first (the site refreshes it between versions)');
  r = await fetchEv(B + 'icon.png').answered;
  ok(r.from === 'net', 'a picture stays network first');
  r = await fetchEv(B + 'app.js?x=1').answered;
  ok(r.from === 'net', 'a script with a query stays network first');
  r = await fetchEv(B + 'app.js', {headers: {range: 'bytes=0-9'}}).answered;
  ok(r.from === 'net', 'a Range request stays network first');
  ok(asks().length === 0, 'none of them asked the version again');
  // a file this version never cached: the network (and it is kept)
  netCalls.length = 0;
  r = await fetchEv(B + 'newmod.js').answered; await later(5);
  ok(r.from === 'net' && own().length === 1 && stores.get('bn-web-test').has(B + 'newmod.js'), 'same version, not cached: from the network, then kept');
  // 2. a new version on the site: every file network first, as before
  siteVersion = 'test2'; netCalls.length = 0;
  await fetchEv(B + '#/', {mode: 'navigate'}).answered;
  r = await fetchEv(B + 'app.js').answered;
  ok(r.from === 'net' && own().some((c) => c.url === B + 'app.js' && c.o && c.o.cache === 'no-cache'), 'the site has another version: app.js from the network (no-cache)');
  r = await fetchEv(B + 'style.css').answered;
  ok(r.from === 'net', '... and style.css');
  ok(asks().length === 1, 'still one version question for the whole start');
  // 3. offline: the question fails, network first, the cached copy as before
  siteVersion = 'test'; net = 'down'; netCalls.length = 0; precache('app.js');
  await fetchEv(B + '#/', {mode: 'navigate'}).answered;
  r = await fetchEv(B + 'app.js').answered;
  ok(r && r.from === 'cache', 'offline: the cached copy (via the network-first fallback)');
  ok(own().some((c) => c.url === B + 'app.js'), 'offline: the network was tried first (the old way)');
  // 4. a stalled site: within() gives 'late', and the cached copy comes (as raceCache gave after NET_WAIT)
  ok(await box.within(new Promise(() => {}), 20) === 'late', 'within: no answer in time -> late');
  ok(await box.within(Promise.resolve(true), 20) === true && await box.within(Promise.reject(new Error('x')), 20) === false, 'within: an answer -> it; a failure -> false');
  // 5. the answer is kept for later module loads (no question per file), and asked again after 10 minutes
  net = 'up'; box.verReset(); netCalls.length = 0;
  const p1 = box.verCheck(false, 1000), p2 = box.verCheck(false, 2000);
  ok(p1 === p2 && asks().length === 1, 'a second file in the same start reuses the question');
  const p3 = box.verCheck(false, 1000 + 10 * 60 * 1000 + 1);
  ok(p3 !== p1 && asks().length === 2, 'after 10 minutes without a navigation the site is asked again');
  const p4 = box.verCheck(true, 1000 + 10 * 60 * 1000 + 2);
  ok(p4 !== p3 && asks().length === 3, 'every navigation asks again');
  ok(await p4 === true, 'the site\'s version.js equal to WEB_VERSION -> true');
  // a broken answer (no version in it, an error status) is "not the same"
  ok(await box.siteSame(() => Promise.resolve(new FakeResponse('nothing here'))) === false, 'version.js without WEB_VERSION: not the same');
  ok(await box.siteSame(() => Promise.resolve(new FakeResponse("self.WEB_VERSION = 'test';", {status: 404}))) === false, 'an error answer: not the same');
  ok(await box.siteSame(() => Promise.reject(new Error('x'))) === false, 'a failed fetch: not the same');
  // 6. a newer worker waits: the existing own-cache rule still comes first (unchanged)
  ok(/if \(!u\.search && !e\.request\.headers\.has\('range'\) && newerWaiting\(\)\) \{ e\.respondWith\(ownFirst/.test(SRC), 'the newer-waiting rule is still checked before the version rule');
  ok(SRC.indexOf('newerWaiting()) { e.respondWith(ownFirst') < SRC.indexOf('if (nav) verCheck(true)'), '... and stands above it');
  // the update check (version.js?u=) is still never answered by the worker
  ok(/if \(u\.search && \/\\\/version\\\.js\$\/\.test\(u\.pathname\)\) return;/.test(SRC), 'version.js?u= (Update everything) still goes past the worker');
  if (fails) { console.log('t_perf_2412 FAILED ' + fails + ' of ' + n); process.exit(1); }
  console.log('t_perf_2412 OK (' + n + ' checks)');
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
