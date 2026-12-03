'use strict';
// node t_faults.js - fault injection against web/safe.js: every fault must end in a calm, silent outcome
// (fallback value, error card with Retry, one guarded reload, or nothing at all) - never a hang, a throw that escapes,
// a reload loop or lost user data. Each case is one row of the fault matrix in src/qa/web/safe/HOOKS.md.
const path = require('path');
const S = require(path.join(__dirname, '..', '..', '..', 'web', 'safe.js'));
const {storage, idb, harness, sleep} = require('./safe/fakes.js');
const {ok, eq, done} = harness();
const ORIGIN = 'https://bennymat93.github.io';
const inst = (o) => S.make(Object.assign({ls: storage(), ss: storage(), version: '7.1.0', origin: ORIGIN}, o || {}));

(async () => {
  // F1 offline: fetch rejects with a network TypeError -> fallback (cached / empty list), not a crash
  {
    const q = inst();
    const offline = () => Promise.reject(new TypeError('Failed to fetch'));
    const load = q.guard(() => offline().then((r) => r.json()), {timeout: 1000, fallback: [], name: 'catalog'});
    eq(await load(), [], 'F1 offline -> empty fallback');
    ok(q.state().bad === 0, 'F1 offline never counts towards safe mode');
  }
  // F2 hung fetch: the request never answers -> fallback within the timeout, signal aborted
  {
    const q = inst();
    let abortedOn = null;
    const hung = (sig) => new Promise(() => { sig.addEventListener('abort', () => { abortedOn = 'abort'; }); });
    const t0 = Date.now();
    const v = await q.guard(hung, {timeout: 40, signal: true, fallback: 'cached'})();
    ok(v === 'cached' && Date.now() - t0 < 400 && abortedOn === 'abort', 'F2 hung fetch -> fallback in time, request aborted');
  }
  // F3 quota full: a setting cannot be written until the AI caches are evicted; user data (bn_*) untouched
  {
    const ls = storage(4000);
    ls.setItem('bn_settings', JSON.stringify({lang: 'he'}));
    ls.setItem('tn_aisubs:big', 'x'.repeat(2500));
    ls.setItem('tn_subsai:mid', 'y'.repeat(1200));
    let threw = false;
    try { ls.setItem('bn_watch', 'z'.repeat(500)); } catch (e) { threw = e.name === 'QuotaExceededError'; }
    ok(threw, 'F3 setup: storage is full');
    const r = S.repairStorage(ls, {need: 600, want: 1000});
    ok(r.ok && r.evicted[0] === 'tn_aisubs:big' && ls.getItem('tn_subsai:mid'), 'F3 evicts the largest cache first, only as much as needed');
    ls.setItem('bn_watch', 'z'.repeat(500));
    ok(ls.getItem('bn_watch') && JSON.parse(ls.getItem('bn_settings')).lang === 'he', 'F3 the write succeeds, user data kept');
  }
  // F4 corrupt storage: half-written JSON in caches is removed, a corrupt bn_* is reported only (store.js defaults)
  {
    const ls = storage();
    ls.setItem('tn_errlog', '[{"t":1,');
    ls.setItem('tn_aisubs:x', '{"cues":[');
    ls.setItem('bn_lists', '{"broken');
    ls.setItem('bn_lang', 'he');
    ls.setItem('tn_ok', '{"a":1}');
    ls.setItem('other_app', '{bad');
    const r = S.repairStorage(ls);
    eq(r.removed.sort(), ['tn_aisubs:x', 'tn_errlog'], 'F4 corrupt caches removed');
    eq(r.corrupt, ['bn_lists'], 'F4 corrupt user data reported');
    ok(ls.getItem('bn_lists') && ls.getItem('bn_lang') === 'he' && ls.getItem('tn_ok') && ls.getItem('other_app'), 'F4 user data, good values and foreign keys untouched');
    const q = inst({ls});
    ok(Array.isArray(q.log()), 'F4 a corrupt tn_errlog reads as a fresh log');
    const blocked = storage(); blocked.broken = true;
    ok(S.repairStorage(blocked).ok === false, 'F4 blocked storage -> reported, no throw');
  }
  // F5 throwing module: a page whose module throws at render -> error card + Retry, no blank page, no safe mode
  {
    const q = inst();
    const view = {children: []};
    let card = null;
    const page = q.boundary(() => { throw new ReferenceError('hubRender is not defined'); }, {name: 'hub.js', onFail: (v, e, retry) => { card = {e, retry}; }});
    page(view);
    ok(card && /hubRender/.test(card.e.message) && typeof card.retry === 'function', 'F5 throwing module -> card with Retry');
    ok(q.state().bad === 0, 'F5 a page failure does not push towards safe mode');
  }
  // F6 global: an unhandled rejection and a thrown timer error are logged, the page is not touched
  {
    const listeners = {};
    const win = {addEventListener: (n, fn) => { listeners[n] = fn; }};
    const q = inst();
    q.install(win);
    listeners.unhandledrejection({reason: new Error('sync broke')});
    listeners.error({message: 'Uncaught Error: y', filename: ORIGIN + '/web/sources.js', lineno: 9, error: new Error('y')});
    listeners.error({message: 'Script error.', filename: ''});
    const log = q.log();
    ok(log.length === 3 && log[2].i === 1, 'F6 both captured, the opaque one marked ignored');
  }
  // F7 crash loop: app.js throws at boot on every load -> one rescue reload into safe mode, then no more reloads
  {
    const ls = storage(), ss = storage();
    let reloads = 0;
    for (let load = 0; load < 5; load++) {
      const q = S.make({ls, ss, version: '7.1.0', origin: ORIGIN, reload: () => reloads++});
      q.capture('error', {message: 'TypeError: x', filename: ORIGIN + '/web/app.js'});
      q.rescue(false);
    }
    ok(reloads === 1, 'F7 at most one automatic reload per tab session (got ' + reloads + ')');
    ok(S.make({ls, ss, version: '7.1.0', origin: ORIGIN}).safe(), 'F7 the app comes up in safe mode');
    ok(!S.make({ls, ss, version: '7.1.1', origin: ORIGIN}).safe(), 'F7 a fixed version starts normally');
  }
  // F8 IndexedDB blocked / never answers / late success / open throws -> null in time, no leaked connection
  {
    const blk = idb('blocked');
    ok(await S.openIdb(blk, 'tn_ai', 2, {timeout: 200}) === null, 'F8 blocked -> null');
    const t0 = Date.now(), nev = idb('never');
    ok(await S.openIdb(nev, 'tn_ai', 2, {timeout: 40}) === null && Date.now() - t0 < 400, 'F8 no answer -> null after the timeout');
    const late = idb('late', 60);
    ok(await S.openIdb(late, 'tn_ai', 2, {timeout: 20}) === null, 'F8 late success -> null first');
    await sleep(120);
    ok(late.st.opened === 1 && late.st.closed === 1, 'F8 the late connection is closed, not leaked');
    ok(await S.openIdb(idb('throw'), 'x', 1) === null && await S.openIdb(null, 'x', 1) === null, 'F8 open throws / no IndexedDB -> null');
    const good = idb('ok');
    let closedCb = 0;
    const db = await S.openIdb(good, 'tn_ai', 2, {timeout: 200, onClose: () => closedCb++});
    ok(db && typeof db.onversionchange === 'function', 'F8 success -> db with a versionchange handler');
    db.onversionchange();
    ok(good.st.closed === 1 && closedCb === 1, 'F8 versionchange closes it and resets the cached promise');
  }
  // F9 SW mixed versions: a module from a newer deploy fails in an old tab -> one reload, not during playback
  {
    const ss = storage();
    eq([S.staleDecision('7.1.0', '7.1.1', true, ss), S.staleDecision('7.1.0', '7.1.1', false, ss), S.staleDecision('7.1.0', '7.1.1', false, ss)],
      ['wait', 'reload', 'none'], 'F9 playing waits, then exactly one reload per version');
    const blocked = storage(); blocked.broken = true;
    ok(S.staleDecision('7.1.0', '7.1.1', false, blocked) === 'reload', 'F9 note: without sessionStorage the integrator must also use reloadOnce');
    const q = S.make({ls: storage(), ss: blocked, version: '7.1.0', reload: () => { throw new Error('should not reload'); }});
    ok(q.reloadOnce('stale:7.1.1') === false, 'F9 reloadOnce refuses without sessionStorage (no loop possible)');
  }
  // F10 live / radio network cut: nudge, reload, then the next source - and a restored network reloads at once
  {
    const st = {}, seq = [];
    S.stallStep(st, {t: 0, time: 10});
    for (let ms = 2000; ms <= 32000; ms += 2000) { const a = S.stallStep(st, {t: ms, time: 10}).a; if (a !== 'none') seq.push(a); }
    eq(seq, ['nudge', 'reload', 'reload', 'dead'], 'F10 ladder: nudge 8 s, reloads 16 s + 24 s (maxReloads 2), next source 30 s');
  }
  // F11 error storm: 1000 errors in a second -> storage written at most 20 times, the log stays at 50
  {
    const ls = storage();
    let writes = 0;
    const orig = ls.setItem.bind(ls);
    ls.setItem = (k, v) => { if (k === 'tn_errlog') writes++; orig(k, v); };
    const q = S.make({ls, ss: storage(), version: '1', now: () => 5000});
    for (let i = 0; i < 1000; i++) q.capture('error', {message: 'loop ' + i});
    ok(writes === 20 && JSON.parse(ls.getItem('tn_errlog')).length === 20, 'F11 error storm rate limited (writes ' + writes + ')');
  }
  // F12 privacy: a captured error with a key in its URL leaves no trace of the key in storage
  {
    const ls = storage();
    const q = S.make({ls, ss: storage(), version: '1', origin: ORIGIN});
    q.capture('rejection', {reason: new Error('GET https://api.real-debrid.com/rest/1.0/x?auth_token=SECRETSECRETSECRETSECRET12 failed')});
    ok(!/SECRET|rest\/1\.0/.test(ls.getItem('tn_errlog')), 'F12 no secret in the log');
  }
  // F13 storage full even for the log -> the log is dropped, capture still works
  {
    const ls = storage(10);
    const q = S.make({ls, ss: storage(), version: '1'});
    q.capture('error', {message: 'x'.repeat(100)});
    ok(q.log().length === 1, 'F13 full storage: in-memory log still works');
  }
  done('t_faults');
})().catch((e) => { console.log('FAIL crashed', e); process.exit(1); });
