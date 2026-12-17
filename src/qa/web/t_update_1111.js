'use strict';
// node t_update_1111.js - 11.11.0 (QA round 12): the app shell's update flow and its module loader.
//   status.js applyUpdate   "Update now": waits for the install, asks the waiting worker to take over, keeps its cache
//   app.js loadScript       a script that came after its 20 s is not added a second time on the retry
//   app.js fullUpdate / swSetup / pageAbout   the new version's precache kept, sw.js checked past the HTTP cache,
//                           the notice asks the worker that waits now
const assert = require('assert'), fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const APP = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
let n = 0;
const ok = (c, m) => { n++; assert(c, m); };
const ST = require(path.join(WEB, 'status.js'));

// a fake service worker container: reg.update() starts an install that ends after `installMs`
function swEnv(o) {
  const log = [], ls = {};
  const worker = (state) => ({state, ls: [], addEventListener(t, f) { this.ls.push(f); }, postMessage(m) { log.push(['post', this.name, m.type]); if (o.takesOver !== false) setTimeout(() => { (ls.controllerchange || []).forEach((f) => f()); }, 5); }});
  const reg = {installing: null, waiting: o.waiting ? Object.assign(worker('installed'), {name: 'old-waiting'}) : null,
    update: async () => {
      log.push(['update']);
      if (!o.newWorker) return;
      const w = Object.assign(worker('installing'), {name: 'new'});
      reg.installing = w;
      setTimeout(() => { w.state = o.installFails ? 'redundant' : 'installed'; reg.installing = null; if (!o.installFails) reg.waiting = w; w.ls.forEach((f) => f()); }, o.installMs || 10);
    }};
  const sw = {getRegistration: async () => (o.noReg ? undefined : reg), addEventListener(t, f) { (ls[t] = ls[t] || []).push(f); }};
  const env = {sw, ms: (x) => new Promise((r) => setTimeout(r, Math.min(x, o.capMs || 200))), clearCaches: async () => { log.push(['clear']); }, reload: () => log.push(['reload'])};
  return {env, log};
}

(async () => {
  // a new version installs: the page waits for it, asks it to take over, keeps every cache, reloads
  let e = swEnv({newWorker: true, installMs: 30});
  ok(await ST.applyUpdate(e.env) === true, 'a new worker took over');
  assert.deepStrictEqual(e.log, [['update'], ['post', 'new', 'SKIP_WAITING'], ['reload']], 'install waited for, SKIP_WAITING to the new worker, no cache drop, reload: ' + JSON.stringify(e.log));
  // an older waiting worker and a newer install: the newer one is asked
  e = swEnv({waiting: true, newWorker: true});
  await ST.applyUpdate(e.env);
  ok(e.log.some((x) => x[0] === 'post' && x[1] === 'new') && !e.log.some((x) => x[1] === 'old-waiting'), 'the newest worker is asked, not the older waiting one');
  // no new worker (an engine that does not see the new version.js): caches dropped, reload (the files come past them)
  e = swEnv({});
  ok(await ST.applyUpdate(e.env) === false, 'no new worker');
  assert.deepStrictEqual(e.log, [['update'], ['clear'], ['reload']], 'no new worker: drop the caches, reload');
  // a failed install: the same fallback
  e = swEnv({newWorker: true, installFails: true});
  await ST.applyUpdate(e.env);
  assert.deepStrictEqual(e.log, [['update'], ['clear'], ['reload']], 'a failed install: drop the caches, reload');
  // a worker that never answers SKIP_WAITING: the reload still comes (after the 4 s cap)
  e = swEnv({newWorker: true, takesOver: false});
  await ST.applyUpdate(e.env);
  ok(e.log[e.log.length - 1][0] === 'reload' && !e.log.some((x) => x[0] === 'clear'), 'a worker that does not take over: reload anyway, its cache kept');
  // offline: sw.js not reached -> nothing dropped, no reload (the offline copy stays usable)
  e = swEnv({}); e.env.sw.getRegistration = async () => ({installing: null, waiting: null, update: async () => { e.log.push(['update']); throw new TypeError('Failed to fetch'); }});
  ok(await ST.applyUpdate(e.env) === null, '11.11.0: offline -> null');
  assert.deepStrictEqual(e.log, [['update']], '11.11.0: offline: no cache drop, no reload');
  e = swEnv({}); e.env.onLine = false;
  ok(await ST.applyUpdate(e.env) === null && !e.log.some((x) => x[0] === 'clear' || x[0] === 'reload'), '11.11.0: navigator.onLine false -> nothing dropped');
  // a waiting new version still takes over offline (it is all on the device)
  e = swEnv({waiting: true}); e.env.onLine = false;
  ok(await ST.applyUpdate(e.env) === true && e.log.some((x) => x[0] === 'reload'), 'a version already waiting takes over even offline');
  // no service worker at all
  e = swEnv({}); e.env.sw = null;
  await ST.applyUpdate(e.env);
  assert.deepStrictEqual(e.log, [['clear'], ['reload']], 'no service worker: drop the caches, reload');
  ok(/onClick: \(\) => applyUpdate\(\)/.test(fs.readFileSync(path.join(WEB, 'status.js'), 'utf8')), 'the Update now button uses applyUpdate');

  // ---- app.js loadScript: run the real function against a small DOM
  const at = APP.indexOf('const lateScripts = new Map();'), end = APP.indexOf('\n// 6.5.1: hls.js', at);
  ok(at > 0 && end > at, 'loadScript found');
  const timers = [];
  const fakeSetTimeout = (fn, ms) => { timers.push({fn, ms, live: true}); return timers.length - 1; };
  const fakeClear = (i) => { if (timers[i]) timers[i].live = false; };
  const added = [];
  const document = {createElement: () => ({removed: false, remove() { this.removed = true; }}), head: {append: (s) => added.push(s)}};
  let clock = 0;
  const DateF = {now: () => clock};
  const loadScript = new Function('document', 'setTimeout', 'clearTimeout', 'Date', APP.slice(at, end) + '\nreturn loadScript;')(document, fakeSetTimeout, fakeClear, DateF);
  const fire = () => { const t = timers.filter((x) => x.live); t.forEach((x) => { x.live = false; x.fn(); }); };
  const settle = (p) => p.then(() => 'ok', () => 'fail');
  let p1 = settle(loadScript('player.js'));
  ok(added.length === 1, 'one tag added');
  fire();                                          // the 20 s pass
  ok(await p1 === 'fail', 'the load fails after 20 s');
  let p2 = settle(loadScript('player.js'));
  ok(added.length === 1, '11.11.0: the retry waits for the same tag (no second <script>)');
  added[0].onload();                               // the file arrives late: it runs once
  ok(await p2 === 'ok', 'the retry resolves when the late file ran');
  const p3 = settle(loadScript('player.js'));
  ok(added.length === 2, 'a load after the late one was taken up is an ordinary new load (TN.load keeps the promise of a good one)');
  added[1].onload(); ok(await p3 === 'ok', '... which loads');
  // the late file runs while nobody waits: the next load is done at once, without a tag
  added.length = 0; timers.length = 0;
  p1 = settle(loadScript('subs.js'));
  fire();
  await p1;
  added[0].onload();                               // ran late, nobody waiting
  ok(await settle(loadScript('subs.js')) === 'ok' && added.length === 1, '11.11.0: a file that ran late is not loaded again');
  // a late tag that errors: the next load starts a fresh one
  added.length = 0; timers.length = 0;
  p1 = settle(loadScript('srt.js'));
  fire(); await p1;
  added[0].onerror();
  ok(added[0].removed, 'the failed late tag is removed');
  p2 = settle(loadScript('srt.js'));
  ok(added.length === 2, 'after a failed late tag the retry adds a fresh one');
  added[1].onload(); ok(await p2 === 'ok', '... which loads');
  // a late tag silent for more than 2 minutes is taken as dead
  added.length = 0; timers.length = 0;
  p1 = settle(loadScript('compat.js'));
  fire(); await p1;
  clock += 121000;
  p2 = settle(loadScript('compat.js'));
  ok(added.length === 2 && added[0].removed, 'a tag silent for 2 minutes is dropped; a fresh one is added');

  // ---- app.js: the update flow (source checks of the small fixes)
  ok(/register\('sw\.js', \{updateViaCache: 'none'\}\)/.test(APP), 'sw.js and version.js are checked past the HTTP cache');
  // 11.14.1: the notice is the Update now / Later prompt (t_update_prompt_1141.js); Update now asks reg.waiting at the press
  ok(/const w = swReg && swReg\.waiting;/.test(APP) && /swReg = reg;/.test(APP) && /offer\(reg\.waiting\)/.test(APP) && /offer\(w\)/.test(APP), 'the notice asks the worker that waits now');
  ok(/await clearCaches\(ctl \? \(k\) => k\.indexOf\('bn-web-'\) === 0 && k !== 'bn-web-' \+ WEB_VERSION : null\);/.test(APP), 'fullUpdate keeps the new version\'s precache');
  const cc = new Function('caches', 'emit', APP.slice(APP.indexOf('async function clearCaches(keep)'), APP.indexOf('\nlet swAsked')) + '\nreturn clearCaches;');
  const names = ['bn-web-11.10.0', 'bn-web-11.11.0', 'bn-vendor-1', 'pv:abc'], gone = [];
  await cc({keys: async () => names.slice(), delete: async (k) => { gone.push(k); }}, () => {})((k) => k.indexOf('bn-web-') === 0 && k !== 'bn-web-11.10.0');
  assert.deepStrictEqual(gone, ['bn-web-11.10.0', 'bn-vendor-1'], 'clearCaches(keep): the new precache and the preview caches stay');
  gone.length = 0;
  await cc({keys: async () => names.slice(), delete: async (k) => { gone.push(k); }}, () => {})();
  assert.deepStrictEqual(gone, ['bn-web-11.10.0', 'bn-web-11.11.0', 'bn-vendor-1'], 'clearCaches(): everything but the preview caches, as before');
  ok(/const w = reg\.installing \|\| reg\.waiting;/.test(APP), 'About > Update asks the newest worker');
  ok(/say\(failed \|\| navigator\.onLine === false \? 'core_offline' : 'core_update_none'\)/.test(APP), 'About > Update offline says so (not "the latest version")');
  // fullUpdate offline: run the real function with fakes - no cache drop, no reload, false back
  const fu = APP.slice(APP.indexOf('async function fullUpdate(say)'), APP.indexOf('\n// 9.4.16: "what\'s new"'));
  const runFU = async (o) => {
    const log = [];
    const navigator = {onLine: o.onLine !== false, serviceWorker: {getRegistration: async () => ({installing: null, waiting: o.waiting || null,
      update: async () => { if (o.updateFails) throw new TypeError('Failed to fetch'); }}), addEventListener: (t, f) => { if (o.waiting) setTimeout(f, 5); }}};
    const window = {TNProgress: {open: () => ({step() {}, set() {}, fail: (x) => log.push(['fail', x])})}};
    const fetch = async () => ({text: async () => "self.WEB_VERSION = '11.10.0';"});
    const location = {reload: () => log.push(['reload'])};
    const f = new Function('navigator', 'window', 'fetch', 'location', 'N', 'SC', 'WEB_VERSION', 'clearCaches', 'setTimeout', 'swHoldSet',
      'let swHold = false, swAsked = false;\n' + fu + '\nreturn fullUpdate;')(navigator, window, fetch, location, (k) => k, {verLabel: (v) => v}, '11.10.0',
      async () => { log.push(['clear']); }, (fn, ms) => setTimeout(fn, Math.min(ms, 20)));
    const said = [];
    const r = await f((m) => said.push(m));
    await new Promise((res) => setTimeout(res, 60));
    return {r, log, said};
  };
  let fr = await runFU({updateFails: true});
  ok(fr.r === false && !fr.log.some((x) => x[0] === 'clear' || x[0] === 'reload') && fr.said.pop() === 'core_offline', '11.11.0: Update everything offline keeps the caches and does not reload');
  fr = await runFU({onLine: false});
  ok(fr.r === false && !fr.log.some((x) => x[0] === 'clear'), '11.11.0: Update everything with navigator.onLine false: nothing dropped');
  fr = await runFU({});
  ok(fr.r !== false && fr.log.some((x) => x[0] === 'clear') && fr.log.some((x) => x[0] === 'reload'), 'Update everything online: caches refreshed, reload (as before)');
  fr = await runFU({updateFails: true, waiting: {state: 'installed', postMessage() {}}});
  ok(fr.log.some((x) => x[0] === 'reload'), 'a version already waiting takes over even offline');
  // ---- devcheck.js: the Reload of the sw / version rows moves to the waiting version (SKIP_WAITING), then reloads
  {
    const DC = fs.readFileSync(path.join(WEB, 'devcheck.js'), 'utf8');
    ok(/TN\.button\('btn ghost', t\(a\[0\]\), \(\) => \{ reloadNew\(\); \}\)/.test(DC), 'devcheck Reload uses reloadNew');
    const body = DC.slice(DC.indexOf('    async function reloadNew()'), DC.indexOf('    async function pageDevcheck('));
    const mk = (o) => {
      const log = [], ls = {};
      const reg = {waiting: o.waiting ? {postMessage: (m) => { log.push(m.type); setTimeout(() => (ls.controllerchange || []).forEach((f) => f()), 5); }} : null, installing: null,
        update: async () => { log.push('update'); }};
      const root = {navigator: {serviceWorker: {getRegistration: async () => reg, addEventListener: (t, f) => { (ls[t] = ls[t] || []).push(f); }}}, location: {reload: () => log.push('reload')}};
      const wait = (ms, v) => new Promise((r) => setTimeout(() => r(v), Math.min(ms, 30)));
      return {fn: new Function('root', 'wait', body + '\nreturn reloadNew;')(root, wait), log};
    };
    let m = mk({waiting: true});
    await m.fn();
    assert.deepStrictEqual(m.log, ['SKIP_WAITING', 'reload'], '11.11.0: devcheck Reload asks the waiting worker to take over first: ' + m.log);
    m = mk({});
    await m.fn();
    assert.deepStrictEqual(m.log, ['update', 'reload'], 'no waiting worker: look for one, then reload');
  }
  // ---- sw.js: a version.js probe (with a query) is left to the network, never answered from the cache
  {
    const vm = require('vm'), handlers = {};
    const box = {importScripts: () => {}, addEventListener: (t, f) => { handlers[t] = f; }, setTimeout, clearTimeout, Promise, URL, WEB_VERSION: 'test', MessageChannel,
      location: {origin: 'https://example.test', href: 'https://example.test/web/sw.js'}, registration: {scope: 'https://example.test/web/'},
      caches: {open: async () => ({match: async () => undefined, put: async () => {}}), match: async () => undefined},
      Response: {error: () => ({type: 'error'})}, fetch: () => Promise.reject(new TypeError('offline')), clients: {claim: async () => {}}};
    box.self = box;
    vm.runInNewContext(fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8'), box, {filename: 'sw.js'});
    const ev = (url) => { let answered = false; const e = {request: {url, method: 'GET', mode: 'cors', headers: {has: () => false, get: () => null}},
      respondWith: (p) => { answered = true; Promise.resolve(p).catch(() => {}); }, waitUntil: (p) => { Promise.resolve(p).catch(() => {}); }}; handlers.fetch(e); return answered; };
    ok(!ev('https://example.test/web/version.js?u=123') && !ev('https://example.test/web/version.js?dc=1') && !ev('https://example.test/web/version.js?_=9'), '11.11.0: version.js probes go past the service worker');
    ok(ev('https://example.test/web/version.js') && ev('https://example.test/web/app.js?x=1'), 'version.js itself and other files are still answered by it');
  }
  console.log('t_update_1111 OK (' + n + ' checks)');
})().catch((err) => { console.error('FAIL', err && err.message); process.exit(1); });
