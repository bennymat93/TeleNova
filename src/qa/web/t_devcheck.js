'use strict';
// 9.4.9 web/devcheck.js (Device check, #/devcheck): run with node.
//   node src/qa/web/t_devcheck.js
// 1. pure helpers (versions, latency, browser name, report scrubbing)
// 2. the text table: every check has a name, every answer a reason, every warning / fault a fix hint - he / en / ru
// 3. every check against fake devices: a healthy one, a broken one, an iPhone-like one, and single faults
//    (old version, stale cache, clock off, slow site, helper down, a check that hangs, a check that throws)
// 4. privacy: results and the copied report never hold a key, a session, an address or a name
// 5. wiring (app.js MODULES, Settings link, help centre, sw.js, NOT in index.html), the start-up invariant
//    (no new blocking script in index.html) and the page under a fake DOM, including "never breaks the app"
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const D = require(path.join(WEB, 'devcheck.js'));
const ST = require(path.join(WEB, 'status.js'));
const SAFE = require(path.join(WEB, 'safe.js'));
const {storage, harness} = require('./safe/fakes.js');
const {ok, eq, done} = harness();
const SRC = fs.readFileSync(path.join(WEB, 'devcheck.js'), 'utf8');

// ---- 1. pure helpers
eq([D.versionOf("self.WEB_VERSION = '9.4.8';"), D.versionOf('nothing'), D.versionOf(null)], ['9.4.8', '', ''], 'versionOf');
eq([D.newer('9.4.9', '9.4.8'), D.newer('9.4.8', '9.4.8'), D.newer('9.4.8', '9.10.0'), D.newer('10.0.0', '9.9.9')], [true, false, false, true], 'newer');
eq([D.versionOf("self.WEB_VERSION = '9.4.8';"), D.newer('9.5.0', '9.4.8')], [ST.versionOf("self.WEB_VERSION = '9.4.8';"), ST.newer('9.5.0', '9.4.8')], 'the same answers as status.js');
eq([D.latency([40, 42, 300, 41]), D.latency([40, 42, 300, 41], ST.trimmed), D.latency([]), D.latency([NaN, 'x']), D.latency([50])], [41, 41, null, null, 50], 'latency drops the warm-up samples');
eq([D.size(512), D.size(88000), D.size(5 * 1048576), D.size(3 * 1073741824)], ['1 KB', '86 KB', '5.0 MB', '3.0 GB'], 'size');
eq(D.fmt('a %s b %s c %s', ['1', 2]), 'a 1 b 2 c ', 'fmt');
eq(D.uaShort('Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.71 Mobile Safari/537.36'), 'Chrome 126 / Android', 'uaShort: Chrome on Android, no device model');
eq(D.uaShort('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'), 'Safari 17 / iOS', 'uaShort: Safari on iPhone');
eq(D.uaShort('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0'), 'Edge 126 / Windows', 'uaShort: Edge is not Chrome');
eq(D.uaShort('Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0'), 'Firefox 127 / Linux', 'uaShort: Firefox');
eq(D.uaShort(''), 'browser ? / system ?', 'uaShort: unknown');
eq(D.scrub('see https://h.example/a/b?token=abc#x and key AIzaSyA-1234567890abcdefghijklmnop end'), 'see https://h.example/a/b and key *** end', 'scrub: no query, no long opaque string');
eq(D.scrub('[PASS] Local storage: 12 KB - Writing and reading work.'), '[PASS] Local storage: 12 KB - Writing and reading work.', 'scrub leaves a normal line alone');

// ---- 2. the text table
{
  const T = D.TEXTS, ids = D.CHECKS.map((c) => c.id);
  eq(Object.keys(T.en).sort(), Object.keys(T.he).sort(), 'en has every he string');
  eq(Object.keys(T.ru).sort(), Object.keys(T.he).sort(), 'ru has every he string');
  for (const l of ['he', 'en', 'ru']) ok(Object.values(T[l]).every((v) => typeof v === 'string' && v.trim().length > 0), l + ': no empty string');
  ok(/[֐-׿]/.test(T.he.dc_title) && /[Ѐ-ӿ]/.test(T.ru.dc_title) && /^[\x20-\x7e]+$/.test(T.en.dc_title), 'each language is in its own script');
  eq(new Set(ids).size, ids.length, 'check ids are distinct');
  ok(ids.length >= 20, 'the list of checks (' + ids.length + ')');
  const want = new Set(['dc_r_error', 'dc_r_timeout']);
  for (const c of D.CHECKS) {
    ok(D.GROUPS.indexOf(c.group) >= 0 && ('dc_g_' + c.group) in T.he, c.id + ': its group has a heading');
    ok(('dc_n_' + c.id) in T.he, c.id + ': has a name');
    want.add('dc_n_' + c.id);
    ok(Object.keys(c.codes).length >= 2, c.id + ': more than one possible answer');
    for (const code of Object.keys(c.codes)) {
      const s = c.codes[code];
      ok(D.STATUSES.indexOf(s) >= 0, c.id + '/' + code + ': a known status');
      ok(('dc_r_' + c.id + '_' + code) in T.he, c.id + '/' + code + ': has a reason');
      want.add('dc_r_' + c.id + '_' + code);
      if (s === 'warn' || s === 'fail') { ok(('dc_f_' + c.id + '_' + code) in T.he, c.id + '/' + code + ': a ' + s + ' has a fix hint'); want.add('dc_f_' + c.id + '_' + code); }
      // a reason's %s count is the same in the three languages
      const n = (l) => ((T[l]['dc_r_' + c.id + '_' + code] || '').match(/%s/g) || []).length;
      ok(n('he') === n('en') && n('en') === n('ru'), c.id + '/' + code + ': the same placeholders in he / en / ru');
    }
  }
  for (const k of Object.keys(T.he)) if (/^dc_[nrf]_/.test(k)) ok(want.has(k), 'the text ' + k + ' belongs to a real check answer');
  const used = new Set((SRC.match(/t\('(dc_\w+)'/g) || []).map((x) => x.slice(3, -1)));
  for (const k of used) if (!/_$/.test(k)) ok(k in T.he, 'the text ' + k + ' is defined');
  for (const s of D.STATUSES) ok(('dc_s_' + s) in T.he, 'the status ' + s + ' has a word');
  for (const id of Object.keys(D.ACTIONS)) ok(ids.indexOf(id) >= 0 && D.ACTIONS[id][0] in T.he, 'the action of ' + id + ' has a label');
  ok(D.CHECKS.some((c) => Object.values(c.codes).indexOf('fail') >= 0) && D.CHECKS.some((c) => Object.values(c.codes).indexOf('warn') >= 0), 'pass, warn and fail are all possible');
}

// ---- 3. fake devices
function fakeIdb(mode) {
  const dbs = {deleted: []};
  return {dbs, deleteDatabase(n) { dbs.deleted.push(n); }, open() {
    const req = {}, stores = {};
    const db = {objectStoreNames: {contains: (n) => n in stores}, createObjectStore(n) { stores[n] = {}; }, close() { dbs.closed = (dbs.closed || 0) + 1; },
      transaction(n) {
        if (mode === 'notx') throw new Error('InvalidStateError');
        const tx = {}, st = stores[n];
        tx.objectStore = () => ({put(v, k) { st[k] = v; }, get(k) { const g = {}; setTimeout(() => { g.result = mode === 'badread' ? undefined : st[k]; if (g.onsuccess) g.onsuccess(); }, 1); return g; }});
        setTimeout(() => { if (tx.oncomplete) tx.oncomplete(); }, 5);
        return tx;
      }};
    Object.defineProperty(req, 'result', {get: () => db});
    setTimeout(() => {
      if (mode === 'blocked') { if (req.onblocked) req.onblocked(); return; }
      if (req.onupgradeneeded) req.onupgradeneeded({});
      if (req.onsuccess) req.onsuccess();
    }, 1);
    return req;
  }};
}
const ALL_TYPES = ['avc1', 'hvc1', 'hev1', 'av01', 'mp4a', 'ac-3', 'ec-3'];
function device(o) {
  o = o || {};
  const st = {clock: 0, wall: Date.UTC(2026, 11, 7, 10, 0, 0), calls: [], entries: {}};
  const ls = o.ls || storage();
  const types = o.types || ALL_TYPES;
  const can = (t) => types.some((x) => t.indexOf(x) >= 0);
  const videoEl = Object.assign({canPlayType: (t) => (/mpegurl/.test(t) ? (o.nativeHls ? 'maybe' : '') : can(t) ? 'probably' : '')}, o.videoProps || {});
  const settings = Object.assign({}, o.settings);
  const fetch = async (url) => {
    st.calls.push(String(url));
    const cost = o.latency || 40;
    st.clock += cost; st.wall += cost;
    if (o.offline) throw new TypeError('Failed to fetch');
    if (/version\.js\?dc=/.test(url)) {
      return {ok: true, status: 200, headers: {get: (k) => (String(k).toLowerCase() === 'date' && !o.noDate ? new Date(st.wall - cost / 2 + (o.skewMs || 0)).toUTCString() : null)},
        text: async () => "self.WEB_VERSION = '" + (o.serverVersion || '9.4.8') + "';"};
    }
    if (/\/ping$/.test(url)) { if (o.helperDown) throw new TypeError('Failed to fetch'); return {ok: true, json: async () => ({ok: !o.helperBad, app: 'telenova-helper'})}; }
    if (/app\.js\?dc=/.test(url)) { st.entries[url] = [{encodedBodySize: 88000, requestStart: 10, responseEnd: 10 + (o.bodyMs || 100)}]; return {ok: true, arrayBuffer: async () => new ArrayBuffer(8)}; }
    throw new TypeError('Failed to fetch');
  };
  const scripts = [];
  for (let i = 0; i < 22; i++) scripts.push({initiatorType: 'script', startTime: 20 + i, transferSize: 12000});
  scripts.push({initiatorType: 'script', startTime: 5000, transferSize: 99999}, {initiatorType: 'img', startTime: 30, transferSize: 5000});   // a lazy module and a picture: not start-up scripts
  const perf = {getEntriesByType: (t) => (t === 'navigation' ? [{domContentLoadedEventEnd: o.dcl || 640}] : t === 'paint' ? [{name: 'first-paint', startTime: 300}, {name: 'first-contentful-paint', startTime: o.fcp || 820}] : scripts),
    getEntriesByName: (u) => st.entries[u] || []};
  const env = {
    win: Object.assign({MediaSource: {isTypeSupported: can}, AbortController, isSecureContext: true}, o.win),
    nav: Object.assign({onLine: true, storage: {estimate: async () => ({usage: 2 * 1048576, quota: 1073741824})},
      serviceWorker: {controller: {}, getRegistration: async () => ({waiting: null})}, bluetooth: {getAvailability: async () => true},
      clipboard: {writeText() {}, readText() { throw new Error('the clipboard must never be read'); }}, wakeLock: {request() {}}}, o.nav),
    doc: Object.assign({createElement: () => videoEl, fullscreenEnabled: true, pictureInPictureEnabled: true, queryCommandSupported: () => true}, o.doc),
    ls, idb: 'idb' in o ? o.idb : fakeIdb('ok'), caches: 'caches' in o ? o.caches : {keys: async () => ['bn-vendor-1', 'bn-web-' + (o.cacheVersion || '9.4.8')]},
    fetch, perf: 'perf' in o ? o.perf : perf, now: () => st.clock, wall: () => st.wall, base: 'https://site.example/web/', version: '9.4.8',
    TN: {version: '9.4.8', settings: {helper: () => ('helper' in o ? o.helper : 'https://helper.example.workers.dev'), get: (k, d) => (k in settings ? settings[k] : d)}},
    TNSafe: Object.assign({openIdb: SAFE.openIdb, safe: () => !!o.safeMode}, o.TNSafe), TNStatus: ST, TNFaults: 'TNFaults' in o ? o.TNFaults : {count: () => 0},
    WebAssembly: 'WebAssembly' in o ? o.WebAssembly : WebAssembly, checkMs: o.checkMs
  };
  return {env, st, ls};
}
const codes = (res) => { const m = {}; for (const r of res) m[r.id] = r.code; return m; };
const by = (res, id) => res.find((r) => r.id === id);

(async () => {
  {
    const d = device(), seen = [];
    const res = await D.runAll(d.env, (r) => seen.push(r.id));
    eq(codes(res), {ls: 'ok', idb: 'ok', quota: 'ok', sw: 'ok', version: 'ok', startup: 'ok', online: 'ok', site: 'ok', helper: 'ok', speed: 'ok', mse: 'ok', codecs: 'ok', hls: 'mse',
      bt: 'ok', clip: 'ok', wake: 'ok', fs: 'ok', wasm: 'ok', clock: 'ok', tg: 'no', ai: 'no', faults: 'none'}, 'a healthy device: every answer');
    eq(res.map((r) => r.id), D.CHECKS.map((c) => c.id), 'results come back in the order of the list');
    eq(seen.slice().sort(), D.CHECKS.map((c) => c.id).sort(), 'each check is reported once as it ends');
    eq(D.tally(res), {pass: 20, warn: 0, fail: 0, info: 2}, 'a healthy device: no warning, no fault (Telegram / AI not set are notes)');
    eq(by(res, 'site').v, '40 ms', 'site: the measured latency');
    ok(/^(40|80|120) ms$/.test(by(res, 'helper').v), 'helper: the measured latency (the fake clock is shared by the parallel checks)');
    eq(by(res, 'speed').v, '≥ 7.0 Mbps (86 KB)', 'speed: bytes on the wire / request time from Resource Timing (a lower bound)');
    eq(by(res, 'startup').v, 'FCP 820 ms · DOM 640 ms · 22 JS · 258 KB', 'startup: the browser\'s own timing; only scripts fetched before the page was ready');
    eq(by(res, 'quota').v, '2.0 MB / 1.0 GB', 'quota: used / available');
    eq(by(res, 'sw').v, '9.4.8', 'sw: the cache version');
    eq(by(res, 'clock').v, '0 s', 'clock: no difference');
    eq(by(res, 'codecs').v, 'H.264 ✓ · HEVC ✓ · AV1 ✓ · AAC ✓ · AC-3 ✓ · E-AC-3 ✓', 'codecs: the list');
    eq(d.st.calls.filter((u) => /version\.js\?dc=/.test(u)).length, 4, 'the site is probed once (4 samples) for three checks');
    ok(d.st.calls.every((u) => /^version\.js\?dc=\d+$|^https:\/\/helper\.example\.workers\.dev\/ping$|^https:\/\/site\.example\/web\/app\.js\?dc=\d+$/.test(u)), 'requests: the site itself and the helper only');
    ok(d.env.idb.dbs.deleted[0] === 'tn_devcheck_probe' && d.env.idb.dbs.closed === 1, 'idb: the probe database is closed and removed');
    ok(d.ls.getItem('__tn_dc') === null, 'ls: the probe key is removed');
  }
  {
    const ls = storage(); ls.broken = true;
    const d = device({ls, idb: null, nav: {onLine: false, storage: undefined, serviceWorker: undefined, bluetooth: undefined, clipboard: undefined, wakeLock: undefined}, offline: true,
      win: {MediaSource: undefined}, types: [], doc: {fullscreenEnabled: false, pictureInPictureEnabled: false, queryCommandSupported: () => false}, caches: null, perf: null, helper: '',
      WebAssembly: undefined, TNFaults: null});
    let threw = false, res = [];
    try { res = await D.runAll(d.env); } catch (e) { threw = true; }
    ok(!threw, 'a broken device: runAll never throws');
    eq(codes(res), {ls: 'blocked', idb: 'none', quota: 'na', sw: 'none', version: 'unknown', startup: 'na', online: 'off', site: 'down', helper: 'none', speed: 'na', mse: 'none', codecs: 'noh264',
      hls: 'none', bt: 'none', clip: 'none', wake: 'none', fs: 'nofs', wasm: 'none', clock: 'na', tg: 'no', ai: 'no', faults: 'na'}, 'a broken device: every answer');
    eq(D.tally(res), {pass: 0, warn: 5, fail: 6, info: 11}, 'a broken device: faults, warnings and "cannot be known" are told apart');
    for (const r of res) { const w = D.words(D.TEXTS.he, r); ok(w.name && w.why && (!(r.s === 'warn' || r.s === 'fail') || w.fix), r.id + ': a Hebrew name, reason' + (r.s === 'warn' || r.s === 'fail' ? ' and fix' : '')); }
  }
  {
    // an iPhone-like browser: ManagedMediaSource only, native HLS, video-only fullscreen, no Web Bluetooth, no AV1 / AC-3
    const d = device({win: {MediaSource: undefined, ManagedMediaSource: {isTypeSupported: (t) => /avc1|hvc1|mp4a/.test(t)}}, types: ['avc1', 'hvc1', 'mp4a'], nativeHls: true,
      doc: {fullscreenEnabled: undefined, pictureInPictureEnabled: undefined}, videoProps: {webkitEnterFullscreen() {}, webkitSetPresentationMode() {}}, nav: {bluetooth: undefined, wakeLock: undefined}});
    const res = await D.runAll(d.env), c = codes(res);
    eq([c.mse, c.codecs, c.hls, c.fs, c.bt, c.wake], ['managed', 'partial', 'native', 'ok', 'none', 'none'], 'an iPhone-like browser');
    eq(by(res, 'codecs').args, ['AV1, AC-3, E-AC-3'], 'codecs: what is not native is named');
    eq(D.words(D.TEXTS.en, by(res, 'codecs')).why, 'Not supported directly: AV1, AC-3, E-AC-3. The app converts where it can, or picks another link.', 'codecs: the reason names them');
    eq([by(res, 'codecs').s, by(res, 'bt').s], ['pass', 'info'], 'missing optional abilities are not faults');
  }
  {
    const r1 = await D.runAll(device({serverVersion: '9.5.0'}).env);
    eq([by(r1, 'version').code, by(r1, 'version').s, by(r1, 'version').args], ['old', 'warn', ['9.5.0']], 'a newer version on the server -> warn');
    eq(D.words(D.TEXTS.he, by(r1, 'version')).why, 'בשרת יש גרסה חדשה יותר: 9.5.0.', 'the reason says which version');
    eq(D.actionOf(by(r1, 'version')), ['dc_act_reload', 'reload'], 'and offers a reload');
    const r2 = await D.runAll(device({cacheVersion: '9.4.7'}).env);
    eq([by(r2, 'sw').code, by(r2, 'sw').args], ['stale', ['9.4.7', '9.4.8']], 'a cache of another version -> stale');
    // 11.11.0: a newer version installing beside this one (its cache listed after ours) is not a stale cache
    const r2b = await D.runAll(device({caches: {keys: async () => ['bn-vendor-1', 'bn-web-9.4.8', 'bn-web-9.5.0']}}).env);
    eq([by(r2b, 'sw').code, by(r2b, 'sw').v], ['ok', '9.4.8'], '11.11.0: the running version\'s cache beside a newer one -> ok');
    const r3 = await D.runAll(device({nav: {serviceWorker: {controller: {}, getRegistration: async () => ({waiting: {}})}}}).env);
    eq(by(r3, 'sw').code, 'waiting', 'a waiting worker -> waiting');
    const r4 = await D.runAll(device({nav: {serviceWorker: {controller: null, getRegistration: async () => null}}}).env);
    eq(by(r4, 'sw').code, 'off', 'no controller -> off');
    const r5 = await D.runAll(device({safeMode: true, nav: {serviceWorker: {controller: null, getRegistration: async () => { throw new Error('x'); }}}}).env);
    eq([by(r5, 'sw').code, D.actionOf(by(r5, 'sw'))], ['safe', null], 'no controller in safe mode -> safe (no reload button: the bar has it)');
    const r6 = await D.runAll(device({skewMs: 120000}).env);
    eq([by(r6, 'clock').code, by(r6, 'clock').s, by(r6, 'clock').v], ['skew', 'warn', '+120 s'], 'the clock 2 minutes behind the server -> warn');
    const r7 = await D.runAll(device({skewMs: -400000}).env);
    eq([by(r7, 'clock').code, by(r7, 'clock').s, by(r7, 'clock').v], ['bad', 'fail', '-400 s'], 'the clock 6.7 minutes ahead -> fail');
    const r8 = await D.runAll(device({noDate: true}).env);
    eq(by(r8, 'clock').code, 'na', 'no Date header -> cannot be known (never a guess)');
    const r9 = await D.runAll(device({latency: 1200}).env);
    eq([by(r9, 'site').code, by(r9, 'site').v], ['slow', '1200 ms'], 'a slow site -> warn');
    const r10 = await D.runAll(device({helperDown: true}).env), r11 = await D.runAll(device({helperBad: true}).env), r12 = await D.runAll(device({helper: 'http://plain.example'}).env);
    eq([by(r10, 'helper').code, by(r11, 'helper').code, by(r12, 'helper').code], ['down', 'down', 'none'], 'helper: unreachable / wrong answer / not https');
    const r13 = await D.runAll(device({bodyMs: 800}).env);
    eq([by(r13, 'speed').code, by(r13, 'speed').v], ['slow', '≥ 0.9 Mbps (86 KB)'], 'a starved line -> warn');
    eq(D.actionOf(by(r13, 'speed')), ['dc_act_speed', '#/status/speed=1'], 'and the full speed test of status.js is one press away');
    const r14 = await D.runAll(device({dcl: 5200, fcp: 5400}).env), r14b = await D.runAll(device({fcp: 7250}).env);
    eq([by(r14, 'startup').code, by(r14, 'startup').v], ['slow', 'FCP 5400 ms · DOM 5200 ms · 23 JS · 355 KB'], 'a page that was ready after 5.2 s -> warn');
    eq(by(r14b, 'startup').code, 'ok', 'a late first paint alone (a tab opened in the background) is not a slow start');
    const r15 = await D.runAll(device({nav: {storage: {estimate: async () => ({usage: 950, quota: 1000})}}}).env);
    eq(by(r15, 'quota').code, 'low', 'little space left -> warn');
    const r16 = await D.runAll(device({idb: fakeIdb('blocked')}).env), r17 = await D.runAll(device({idb: fakeIdb('notx')}).env), r18 = await D.runAll(device({idb: fakeIdb('badread')}).env);
    eq([by(r16, 'idb').code, by(r17, 'idb').code, by(r18, 'idb').code], ['blocked', 'blocked', 'blocked'], 'idb: blocked open / no transaction / a write that does not read back');
    const r19 = await D.runAll(device({nav: {bluetooth: {getAvailability: async () => false}}}).env);
    eq(by(r19, 'bt').code, 'off', 'Bluetooth switched off -> warn');
    const r20 = await D.runAll(device({nav: {clipboard: undefined}}).env);
    eq(by(r20, 'clip').code, 'old', 'no async clipboard -> the old method');
    const r21 = await D.runAll(device({TNFaults: {count: () => 7}}).env);
    eq([by(r21, 'faults').code, by(r21, 'faults').v, D.words(D.TEXTS.en, by(r21, 'faults')).why, D.actionOf(by(r21, 'faults'))], ['some', '7', 'Recorded faults: 7. The log can be opened.', ['dc_act_faults', '#/faults']], 'recorded faults -> a note with the count and a link to the log');
    const big = storage(); big.setItem('bn_cache', 'x'.repeat(4100000));
    const r22 = await D.runAll(device({ls: big}).env);
    eq([by(r22, 'ls').code, by(r22, 'ls').v], ['nearfull', '7.8 MB'], 'localStorage almost full -> warn with the size');
  }
  {
    // a check that hangs and a check that throws are one calm row each; the others still answer
    const nav = {storage: {estimate: () => new Promise(() => {})}};
    Object.defineProperty(nav, 'wakeLock', {get() { throw new Error('boom'); }, enumerable: true});
    const d = device({checkMs: 60});
    Object.defineProperty(d.env.nav, 'wakeLock', {get() { throw new Error('boom'); }});
    d.env.nav.storage = nav.storage;
    const t0 = Date.now(), res = await D.runAll(d.env);
    eq([by(res, 'quota').code, by(res, 'quota').s, by(res, 'wake').code, by(res, 'wake').s], ['timeout', 'warn', 'error', 'warn'], 'a hang -> timeout, a throw -> error (both warnings)');
    ok(Date.now() - t0 < 3000, 'the run ends on time');
    ok(res.length === D.CHECKS.length && by(res, 'ls').code === 'ok', 'the other checks still answer');
    eq([D.words(D.TEXTS.he, by(res, 'quota')).why, D.words(D.TEXTS.en, by(res, 'wake')).why], ['הבדיקה לא הסתיימה בזמן.', 'The check itself could not run in this browser.'], 'both have a plain reason');
    let threw = false;
    try { await D.runAll(d.env, () => { throw new Error('painter broke'); }); } catch (e) { threw = true; }
    ok(!threw, 'a painter that throws never stops the run');
  }

  // ---- 4. privacy
  {
    const SECRETS = ['1BVtsOKABu7SESSIONSECRETSESSIONSECRETSESSIONSECRET', 'SESSIONSECRET', 'AIzaSECRETKEY1234567', 'AIzaSECRET', 'k2SECRETKEY', 'k3SECRETKEY', 'sk-ant-SECRETKEY', 'sk-ant',
      'private-helper-of-benny', 'workers.dev', 'htoken', 'Benny', 'benny', 'SM-S918B'];
    const ls = storage();
    ls.setItem('bn_tg_session', JSON.stringify(SECRETS[0]));
    ls.setItem('bn_users', JSON.stringify([{name: 'Benny Private'}]));
    const d = device({ls, helper: 'https://private-helper-of-benny.example.workers.dev/?htoken=abc',
      settings: {gemini_key: 'AIzaSECRETKEY1234567', gemini_keys: 'k2SECRETKEY\n\n k3SECRETKEY \nAIzaSECRETKEY1234567', claude_key: 'sk-ant-SECRETKEY', claude_keys: ''}});
    const res = await D.runAll(d.env);
    eq([by(res, 'tg').code, by(res, 'tg').v, by(res, 'tg').s], ['yes', '', 'pass'], 'Telegram: yes, and nothing else');
    eq([by(res, 'ai').code, by(res, 'ai').v], ['yes', '4'], 'AI keys: a count of distinct keys only');
    eq(D.words(D.TEXTS.he, by(res, 'ai')).why, 'מספר המפתחות השמורים: 4.', 'the count is in the reason');
    const rep = D.report(res, {version: '9.4.8', now: Date.UTC(2026, 11, 7, 10, 0, 0), shell: 'phone', lang: 'he',
      ua: 'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.71 Mobile Safari/537.36'});
    const blob = JSON.stringify(res) + '\n' + rep;
    for (const s of SECRETS) ok(blob.indexOf(s) < 0, 'neither the results nor the report hold "' + s.slice(0, 14) + '"');
    ok(!/[?&][\w.-]+=/.test(rep) && !/https?:\/\//.test(rep), 'the report has no address and no query string');
    const lines = rep.split('\n');
    eq(lines.slice(0, 4), ['TeleNova device check', 'app 9.4.8 | 2026-12-07 10:00:00Z | Chrome 126 / Android | shell phone | lang he', 'pass 22 | warn 0 | fail 0 | info 0', ''], 'the report header');
    eq(lines.length, 4 + D.CHECKS.length, 'one line per check');
    ok(lines.indexOf('[PASS] Telegram - A saved connection exists on this device.') > 0 && lines.indexOf('[PASS] AI keys: 4 - Saved keys: 4.') > 0, 'the Telegram and AI lines: yes / a count');
    ok(lines.some((l) => /^\[PASS\] Helper server: \d+ ms - The helper server answers\.$/.test(l)), 'the helper line: a latency, never its address');
    // a broken device's report: faults with their fix, still nothing private
    const bad = await D.runAll(device({offline: true, nav: {onLine: false}, skewMs: 0}).env), rep2 = D.report(bad, {version: '9.4.8', now: 0, ua: ''});
    ok(rep2.indexOf('[FAIL] Internet connection - The device reports no connection. Fix: Check Wi-Fi or mobile data.') > 0, 'a fault line carries its fix hint');
    ok(rep2.indexOf('[INFO] ') > 0 && !/\[INFO\][^\n]*Fix:/.test(rep2), 'a note has no fix');
    eq(D.report([], {}).split('\n')[2], 'pass 0 | warn 0 | fail 0 | info 0', 'an empty run still gives a header');
    // a hostile value cannot ride into the report
    const evil = D.report([{id: 'site', group: 'net', code: 'ok', s: 'pass', v: 'https://h.example/x?token=EVILTOKEN123 ' + 'A'.repeat(40), args: []}], {version: '9.4.8<script>', now: 0, shell: 'tv?x=1', lang: 'he&k=v', ua: 'x'});
    ok(evil.indexOf('EVILTOKEN123') < 0 && evil.indexOf('A'.repeat(24)) < 0 && evil.indexOf('<') < 0 && evil.indexOf('?x=') < 0 && evil.indexOf('&k') < 0, 'the report is scrubbed once more at the end');
    ok(!/readText|\.read\(\)/.test(SRC), 'the clipboard is never read');
    ok(!/bn_tg_session[^\n]*(\.v\b|v:)/.test(SRC.replace(/^\s*\/\/.*$/gm, '')), 'the Telegram value never enters a result');
  }

  // ---- 5. wiring, start-up, the page
  const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
  const sw = fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8');
  const index = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  ok(/devcheck: \{pages: \['devcheck'\], kinds: \[\]\}/.test(app), 'app.js MODULES declares devcheck with the page devcheck');
  ok(/dcA\.href = '#\/devcheck'/.test(app) && /flA\.href = '#\/faults'/.test(app), 'Settings > App links to the device check and the fault log');
  ok(/he: \['בדיקת מכשיר'[^\]]*\], en: \['Device check'[^\]]*\],\s*ru: \['Проверка устройства'/.test(app), 'the Settings row is in he / en / ru');
  const help = fs.readFileSync(path.join(WEB, 'help.js'), 'utf8');
  ok(/\['hp_devcheck', '#\/devcheck'\]/.test(help) && (help.match(/hp_devcheck: '/g) || []).length === 3 && (help.match(/hp_faults: '/g) || []).length === 3, 'the help centre links to it, labelled in three languages');
  ok(/'devcheck\.js'/.test(/const MODULES = \[([\s\S]*?)\];/.exec(sw)[1]), 'sw.js caches devcheck.js (tolerant list): the check opens offline');
  ok(/\| `devcheck` \| `devcheck\.js` \|/.test(fs.readFileSync(path.join(WEB, 'MODULES.md'), 'utf8')), 'MODULES.md lists devcheck');
  ok(/'t_devcheck'/.test(fs.readFileSync(path.join(__dirname, 'run_web_tests.py'), 'utf8')), 'run_web_tests.py runs this test');
  const code = SRC.replace(/^\s*\/\/.*$/gm, '');
  ok(!/cloudflare|googleapis|telegram\.org/i.test(code) && !/'https?:\/\/[^']/.test(code), 'devcheck.js names no outside host (the site and the helper the app already uses, nothing else)');
  ok(!/console\.(log|warn|error|info|debug)/.test(code), 'devcheck.js writes nothing to the console');
  ok(!/\?\.|\?\?/.test(code.replace(/'(?:[^'\\\n]|\\.)*'/g, "''")), 'ES2019 only (no ?. / ??)');
  ok(!/\b(localStorage|sessionStorage)\.setItem\(/.test(code), 'devcheck.js keeps nothing (its only write is the probe key it removes)');
  {
    // start-up: the new screens cost nothing at start, and index.html has no blocking script but theme.js
    const head = index.slice(0, index.indexOf('</head>'));
    const tags = Array.from(head.matchAll(/<script src="([^"]+)"([^>]*)>/g)).map((m) => ({f: m[1], defer: /\bdefer\b/.test(m[2])}));
    ok(!/devcheck\.js|faultlog\.js/.test(index), 'index.html loads neither devcheck.js nor faultlog.js at start-up');
    eq(tags.filter((x) => !x.defer).map((x) => x.f), ['theme.js'], 'every start-up script is deferred, except theme.js (it must run before the first paint)');
    ok(tags.every((x) => fs.existsSync(path.join(WEB, x.f))), 'every start-up script exists');
    let raw = 0, gz = 0;
    for (const x of tags) { const b = fs.readFileSync(path.join(WEB, x.f)); raw += b.length; gz += zlib.gzipSync(b).length; }
    console.log('start-up scripts: ' + tags.length + ' files, ' + Math.round(raw / 1024) + ' KB raw, ' + Math.round(gz / 1024) + ' KB gzip (devcheck.js + faultlog.js add 0: on demand, ' +
      Math.round((fs.statSync(path.join(WEB, 'devcheck.js')).size + fs.statSync(path.join(WEB, 'faultlog.js')).size) / 1024) + ' KB raw)');
    // 11.15: + fit.js (the screen fit decides the shell / scale before the first layout, so it cannot load on demand)
    ok(tags.length <= 27, 'the start-up script count stays within its budget (' + tags.length + ' of 27)');
  }

  // the page under a tiny fake DOM (the browser half of the file)
  function browser(o) {
    o = o || {};
    function El(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.attrs = {}; this.className = ''; this.hidden = false; this.disabled = false; this.isConnected = true; this._text = ''; }
    El.prototype.append = function () { for (const c of arguments) this.children.push(c); };
    El.prototype.setAttribute = function (k, v) { this.attrs[k] = v; };
    El.prototype.click = function () { if (this.onclick) return this.onclick(); };
    Object.defineProperty(El.prototype, 'textContent', {get() { return this._text + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(' '); }, set(v) { this._text = String(v); this.children = []; }});
    const all = (e, out) => { out.push(e); for (const c of e.children) if (c && c.children) all(c, out); return out; };
    const view = new El('main'), pages = {}, copied = [], texts = {}, loads = [];
    const TN = {version: '9.4.8', i18n: {add(t) { Object.assign(texts, t.he); }}, t: (k, ...a) => D.fmt(texts[k] || k, a), lang: () => 'he', shell: () => 'desktop',
      registerPage(k, fn) { if (o.badRegister) throw new Error('registerPage broke'); pages[k] = fn; }, page() {}, view: () => view, fmtNum: (n) => String(n),
      button(cls, label, fn) { if (o.badButton) throw new Error('button broke'); const b = new El('button'); b.className = cls; b.textContent = label; b.onclick = fn; return b; },
      copy: (x) => { copied.push(x); }, load: (n) => { loads.push(n); return Promise.reject(new Error('offline')); }, announce() {},
      settings: {helper: () => '', get: (k, d) => d}};
    const win = {TN: o.noTN ? undefined : TN, document: {head: new El('head'), createElement: (t) => new El(t), createTextNode: (s) => String(s), getElementById: () => null},
      navigator: {onLine: true, userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0'}, location: {href: 'https://site.example/web/', reload() {}},
      localStorage: storage(), setTimeout, clearTimeout, Promise, Date, JSON, Math, URL, Uint8Array, WebAssembly, Set, console};
    win.self = win;
    let threw = null;
    try { vm.runInNewContext(SRC, win, {filename: 'devcheck.js'}); } catch (e) { threw = e; }
    return {win, TN, view, pages, copied, loads, all, threw};
  }
  {
    const b = browser();
    ok(!b.threw && b.win.TNDevCheck && typeof b.pages.devcheck === 'function', 'in the page: TNDevCheck exists and #/devcheck is registered');
    await b.pages.devcheck('', {current: () => true});
    const els = b.all(b.view, []), rows = els.filter((e) => /dc_row/.test(e.className));
    eq(rows.length, D.CHECKS.length, 'one row per check');
    ok(rows.every((r) => /^(✓|!|✕|i) /.test(r.children[0].children[0].textContent)), 'every row ended with a status word and a sign (not colour alone)');
    ok(rows.every((r) => r.children[1].textContent.length > 3), 'every row has a reason');
    const txt = b.view.textContent;
    ok(txt.indexOf('אחסון מקומי') >= 0 && txt.indexOf('מה עושים:') >= 0 && txt.indexOf('האתר לא עונה מהמכשיר הזה.') >= 0, 'Hebrew names, reasons and fix hints are on the page');
    ok(/תקין · \d+ אזהרות · \d+ תקלות/.test(txt), 'the summary line counts fine / warnings / faults');
    eq(b.loads.slice().sort(), ['faultlog', 'status'], 'status.js and faultlog.js are asked for, and a failed load does not stop the check');
    const btns = els.filter((e) => e.tag === 'button');
    btns[1].click();
    ok(b.copied.length === 1 && /^TeleNova device check\napp 9\.4\.8 \| .* \| Firefox 127 \/ Linux \| shell desktop \| lang he\n/.test(b.copied[0]), 'copy report gives the English report');
    ok(els.some((e) => e.tag === 'a' && e.href === '#/faults') && els.some((e) => e.tag === 'a' && e.href === '#/status'), 'links to the fault log and to System status');
    ok(els.some((e) => e.tag === 'a' && e.href === '#/status/speed=1'), 'the full speed test is linked from the network rows');
  }
  for (const [name, o] of [['a registerPage that throws', {badRegister: true}], ['no app object at all', {noTN: true}]]) {
    const b = browser(o);
    ok(!b.threw, 'failure-proof at load with ' + name);
  }
  {
    const b = browser({badButton: true});
    let threw = false;
    try { await b.pages.devcheck('', {current: () => true}); } catch (e) { threw = true; }
    ok(!threw, 'the page itself never throws or rejects');
    const b2 = browser();
    let gone = false, threw2 = false;
    try { await b2.pages.devcheck('', {current: () => { const was = gone; gone = true; return !was; }}); } catch (e) { threw2 = true; }
    ok(!threw2, 'leaving the page while it runs is calm');
  }
  done('t_devcheck');
})();
