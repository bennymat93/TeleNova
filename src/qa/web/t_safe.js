'use strict';
// node t_safe.js - web/safe.js (TNSafe): log, sanitising, rate limit, ignore filters, crash-loop guard / safe mode,
// one-time reloads, guard(), boundary(), storage repair, stall ladder, stale-version decision, ES2019 syntax.
const path = require('path'), fs = require('fs');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const S = require(path.join(WEB, 'safe.js'));
const {storage, harness, sleep} = require('./safe/fakes.js');
const {ok, eq, done} = harness();
const ORIGIN = 'https://bennymat93.github.io';

(async () => {
  // ---- syntax: nothing newer than ES2019 (old TV engines)
  const src = fs.readFileSync(path.join(WEB, 'safe.js'), 'utf8').replace(/\/\/.*$/gm, '').replace(/'(?:[^'\\]|\\.)*'/g, "''");
  ok(!/\?\.|\?\?|AbortSignal\.timeout|structuredClone|\.at\(/.test(src), 'safe.js stays ES2019');

  // ---- sanitising
  const dirty = 'fail https://generativelanguage.googleapis.com/v1/models?key=AIzaSyA1234567890abcdefghijklmnopq token=abc ' + 'f'.repeat(40);
  const c = S.clean(dirty);
  ok(!/AIza|abcdefghij|fffff|v1\/models|token=abc/.test(c) && /generativelanguage\.googleapis\.com/.test(c), 'clean(): host only, keys/tokens/long runs gone: ' + c);
  ok(S.clean('x'.repeat(500)).length <= 160, 'message capped at 160');
  // 11.8.0: credentials in an address never reach the log; a ws(s) address is cut to its host too
  const cc = S.clean('dav fail https://me:s3cr3tpw@dav.example.com/remote.php/x wss://u:pw@vesta.web.telegram.org/apiws');
  ok(!/s3cr3tpw|me:|u:pw|remote\.php|apiws/.test(cc) && /https:\/\/dav\.example\.com/.test(cc) && /wss:\/\/vesta\.web\.telegram\.org/.test(cc), 'clean(): user:password@ and paths dropped: ' + cc);

  // ---- log ring + rate limit + ignore filters
  let t = 1000;
  const ls = storage(), ss = storage();
  let reloads = 0;
  const g = S.make({now: () => t, ls, ss, version: '7.1.0', origin: ORIGIN, reload: () => reloads++});
  ok(g.ignored('AbortError', 'AbortError') && g.ignored('x', 'NotAllowedError') && g.ignored('TG_OFFLINE') && g.ignored('ResizeObserver loop limit exceeded'), 'ignored: aborts, TG offline, ResizeObserver');
  ok(g.ignored('Script error.', '', '') && g.ignored('boom', 'Error', 'https://evil.example/x.js'), 'ignored: opaque script error, foreign file');
  ok(!g.ignored('boom', 'TypeError', ORIGIN + '/TeleNova/web/app.js'), 'own file counts');
  for (let i = 0; i < 30; i++) g.capture('error', {message: 'e' + i, filename: ORIGIN + '/web/hub.js?x=1', lineno: i});
  ok(JSON.parse(ls.getItem('tn_errlog')).length === 20, 'rate limit: 20 writes a minute');
  t += 61000;
  for (let i = 0; i < 40; i++) { t += 3001; g.capture('error', {message: 'f' + i}); }
  const log = JSON.parse(ls.getItem('tn_errlog'));
  ok(log.length === 50, 'ring of 50 (got ' + log.length + ')');
  eq(Object.keys(log[0]).sort(), ['f', 'k', 'l', 'm', 'r', 't', 'v'], 'entry shape');
  ok(g.log().length === 50, 'log() reads it back');
  g.clearLog(); ok(ls.getItem('tn_errlog') === null, 'clearLog');

  // ---- crash-loop guard
  {
    const ls2 = storage(), ss2 = storage();
    const a = S.make({ls: ls2, ss: ss2, version: '7.1.0', origin: ORIGIN});
    ok(!a.safe(), 'first load: normal');
    a.capture('error', {message: 'x', filename: ORIGIN + '/web/app.js'});
    a.capture('error', {message: 'y', filename: ORIGIN + '/web/app.js'});
    eq(a.state(), {v: '7.1.0', bad: 1, safe: false}, 'one bad load counts once');
    const b = S.make({ls: ls2, ss: ss2, version: '7.1.0', origin: ORIGIN});
    ok(!b.safe(), 'second load still normal');
    b.capture('rejection', {reason: new TypeError('z')});
    const c3 = S.make({ls: ls2, ss: ss2, version: '7.1.0', origin: ORIGIN});
    ok(c3.safe(), 'two bad loads -> safe mode on the next');
    c3.booted(); ok(c3.state().bad === 0 && c3.safe(), 'booted() resets the count, safe stays until leaveSafe');
    c3.leaveSafe(); ok(!S.make({ls: ls2, ss: ss2, version: '7.1.0', origin: ORIGIN}).safe(), 'leaveSafe -> normal');
    ls2.setItem('tn_boot', JSON.stringify({v: '7.0.9', bad: 5, safe: true}));
    ok(!S.make({ls: ls2, ss: ss2, version: '7.1.0', origin: ORIGIN}).safe(), 'a new version resets safe mode');
    const d = S.make({ls: ls2, ss: ss2, version: '7.1.0', origin: ORIGIN});
    d.booted(); d.capture('error', {message: 'late', filename: ORIGIN + '/web/app.js'});
    ok(d.state().bad === 0, 'errors after booted() never count');
    const e = S.make({ls: ls2, ss: ss2, version: '7.1.0', origin: ORIGIN});
    e.capture('error', {message: 'AbortError'}); e.capture('error', {message: 'x', filename: 'https://cdn.other/x.js'});
    ok(e.state().bad === 0, 'ignored errors never count');
    ls2.setItem('tn_boot', '{corrupt');
    ok(!S.make({ls: ls2, ss: ss2, version: '7.1.0', origin: ORIGIN}).safe(), 'corrupt tn_boot -> normal start');
  }

  // ---- rescue: app.js died before TN existed -> one reload into safe mode, never twice
  {
    const ls3 = storage(), ss3 = storage();
    let r = 0;
    const a = S.make({ls: ls3, ss: ss3, version: '7.1.0', origin: ORIGIN, reload: () => r++});
    ok(!a.rescue(false), 'no app.js error -> no rescue');
    a.capture('error', {message: 'SyntaxError', filename: ORIGIN + '/web/app.js'});
    ok(!a.rescue(true), 'TN exists -> no rescue');
    ok(a.rescue(false) && r === 1, 'rescue reloads once');
    ok(S.make({ls: ls3, ss: ss3, version: '7.1.0', origin: ORIGIN}).safe(), 'and the reload is in safe mode');
    const b = S.make({ls: ls3, ss: ss3, version: '7.1.0', origin: ORIGIN, reload: () => r++});
    b.capture('error', {message: 'SyntaxError', filename: ORIGIN + '/web/app.js'});
    ok(!b.rescue(false) && r === 1, 'second rescue in the same tab session: no reload loop');
  }

  // ---- reloadOnce
  ok(g.reloadOnce('v7.1.1') && reloads === 1 && !g.reloadOnce('v7.1.1') && reloads === 1, 'reloadOnce: once per tag');
  {
    const bad = storage(); bad.broken = true;
    let r = 0;
    const x = S.make({ls: bad, ss: bad, version: '1', reload: () => r++});
    ok(!x.reloadOnce('a') && r === 0, 'no sessionStorage -> never an automatic reload');
    x.capture('error', {message: 'q'}); ok(true, 'capture survives blocked storage');
  }

  // ---- guard()
  {
    const ls4 = storage(), ss4 = storage(), q = S.make({ls: ls4, ss: ss4, version: '1', origin: ORIGIN});
    eq(await q.guard(async (a, b) => a + b)(2, 3), 5, 'guard passes the value through');
    eq(await q.guard(() => { throw new Error('sync'); }, {fallback: 'fb'})(), 'fb', 'sync throw -> fallback');
    eq(await q.guard(() => Promise.reject(new Error('async')), {fallback: (e) => 'got ' + e.message})(), 'got async', 'reject -> fallback(err)');
    const t0 = Date.now();
    eq(await q.guard(() => new Promise(() => {}), {timeout: 30, fallback: null})(), null, 'hang -> fallback after timeout');
    ok(Date.now() - t0 < 500, 'timeout is honoured');
    let aborted = false;
    await q.guard((sig) => new Promise(() => { sig.addEventListener('abort', () => { aborted = true; }); }), {timeout: 20, signal: true})();
    ok(aborted, 'timeout aborts the signal it handed in');
    eq(await q.guard(() => { throw new Error('x'); }, {fallback: () => { throw new Error('fb broke'); }})(), undefined, 'a throwing fallback still resolves');
    ok(q.log().filter((e) => e.k === 'guard').length === 5, 'guard failures are logged');
    ok(q.state().bad === 0, 'guarded failures never push towards safe mode');
  }

  // ---- boundary()
  {
    const q = S.make({ls: storage(), ss: storage(), version: '1'});
    const view = {children: []};
    let card = 0, lastErr = null, retryFn = null;
    const onFail = (v, e, retry) => { card++; lastErr = e; retryFn = retry; };
    q.boundary(() => { throw new Error('render broke'); }, {onFail})(view);
    ok(card === 1 && lastErr.message === 'render broke', 'sync throw -> error card');
    q.boundary(() => Promise.reject(new Error('async broke')), {onFail})(view);
    await sleep(5);
    ok(card === 2, 'reject -> error card');
    q.boundary(() => new Promise(() => {}), {onFail, timeout: 20})(view);
    await sleep(50);
    ok(card === 3 && lastErr.code === 'timeout', 'hang with an empty view -> timeout card');
    const full = {children: [1]};
    q.boundary(() => new Promise(() => {}), {onFail, timeout: 20})(full);
    await sleep(50);
    ok(card === 3, 'a slow page that already shows content is left alone');
    let calls = 0;
    q.boundary(() => { calls++; if (calls === 1) throw new Error('first'); return 'ok'; }, {onFail})(view);
    ok(retryFn() === 'ok' && calls === 2, 'Retry runs the page again');
    q.boundary(() => { throw new Error('x'); }, {onFail: () => { throw new Error('card broke'); }})(view);
    ok(true, 'a throwing onFail does not escape');
  }

  // ---- stall ladder
  {
    const st = {};
    const step = (ms, time, extra) => S.stallStep(st, Object.assign({t: ms, time: time}, extra || {})).a;
    const acts = [];
    step(0, 5);
    for (let ms = 2000; ms <= 40000; ms += 2000) acts.push(step(ms, 5));
    ok(acts.indexOf('nudge') === 3 && acts[7] === 'reload' && acts.indexOf('dead') === 14, 'nudge 8 s, reload 16 s, dead 30 s: ' + acts.join(','));
    ok(acts.slice(15).every((a) => a === 'none'), 'dead is reported once');
    const st2 = {}, s2 = (ms, time, ex) => S.stallStep(st2, Object.assign({t: ms, time: time}, ex || {})).a;
    s2(0, 1); s2(6000, 1, {paused: true}); s2(12000, 1, {hidden: true});
    ok(s2(14000, 1) === 'none', 'paused / hidden time never counts');
    s2(16000, 2); ok(s2(18000, 3) === 'none' && !st2.still, 'moving clock resets');
    const st3 = {}; S.stallStep(st3, {t: 0, time: 1}); S.stallStep(st3, {t: 2000, time: 1});
    ok(S.stallStep(st3, {t: 3000, time: 1, online: true}).a === 'reload', 'online while stalled -> reload at once');
    const st4 = {}, acts4 = [];
    S.stallStep(st4, {t: 0, time: 1});
    for (let ms = 2000; ms <= 60000; ms += 2000) acts4.push(S.stallStep(st4, {t: ms, time: 1}, {deadAt: 60000, maxReloads: 2}).a);
    ok(acts4.filter((a) => a === 'reload').length === 2, 'maxReloads holds: ' + acts4.join(','));
  }

  // ---- stale version decision
  {
    const ss5 = storage();
    ok(S.staleDecision('7.1.0', '7.1.0', false, ss5) === 'none', 'same version -> none');
    ok(S.staleDecision('7.1.0', '', false, ss5) === 'none', 'unknown server version -> none');
    ok(S.staleDecision('7.1.0', '7.1.1', true, ss5) === 'wait', 'playing -> wait');
    ok(S.staleDecision('7.1.0', '7.1.1', false, ss5) === 'reload', 'newer -> reload');
    ok(S.staleDecision('7.1.0', '7.1.1', false, ss5) === 'none', 'only once per version');
  }

  // ---- 11.17.1: a library's alert() never opens a dialog over a film: it is a log entry, and never counts as a bad start
  {
    let shown = 0;
    const win = {addEventListener() {}, alert() { shown++; }};
    const a = S.make({now: () => 5000, ls: storage(), ss: storage(), version: '7.1.0', origin: ORIGIN, reload: () => {}});
    a.install(win);
    ok(win.alert('Missing MTProto Entity') === undefined && shown === 0, 'alert() opens nothing and returns');
    ok(a.log().some((x) => x.k === 'report' && /Missing MTProto Entity/.test(x.m)), 'what it said is in the log');
  }

  // ---- texts: he/en/ru complete
  for (const k of Object.keys(S.TEXT.en)) ok(S.TEXT.he[k] && S.TEXT.ru[k], 'text ' + k + ' in he/ru');
  ok(S.text('res_retry', 'xx') === S.TEXT.he.res_retry, 'unknown language -> Hebrew');

  done('t_safe');
})().catch((e) => { console.log('FAIL crashed', e); process.exit(1); });
