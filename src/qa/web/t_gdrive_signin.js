'use strict';
// node src/qa/web/t_gdrive_signin.js - 11.14.x: Google Drive sign-in on Android car head units and TV boxes.
//   1. pure: TV / car detection, the helper addresses, the code sign-in's request bodies (no secret in the page)
//   2. web/gdrive.js run in a small fake page: the code sign-in through the helper Worker (/gdtv/code, /gdtv/token),
//      gdrive_tv.json first when filled in, the refresh, "not set up"; the pop-up answer "no_browser"; "this tab"
//      inside an app goes the app's way (never Google's page inside the web view)
//   3. source checks of the Android app (no Android SDK here): Google's page goes to a browser app only when one exists
//      (not the TV / car "no browser" stubs), the same-tab request too, the page hears "no_browser", the manifest query
//   4. (23/12) the owner's "fix the Drive connection": Google's error words explained, the code button only where the
//      Worker's /gdtv/status says it is set up, the browser sign-in kept past an app restart (localStorage until the
//      hour ends) and one tap to reconnect (login_hint), the old Android app 11.14.3 (no "no browser" answer): the page
//      notices that no browser came up / that nothing came back, a pop-up cut off from the window hands its answer over
//      a channel, logsync never asks to sign in
// Ends with "t_gdrive_signin OK".
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
const JAVA = path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova');
const G = require(path.join(WEB, 'gdrive.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const BUILTIN = 'https://telenova-helper.hmi-analyzer.workers.dev';
const CID = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com', SECRET = 'GOCSPX-fixture_secret01';

(async () => {
  // ---- 1. pure
  eq(G.wantDevice('', {device: {type: 'car_headunit', cls: 'car_headunit'}}, null), true, 'a head-unit profile -> the code first');
  eq(G.wantDevice('', {device: {type: 'automotive_os', cls: 'automotive'}}, null), true, 'Android Automotive -> the code first');
  eq(G.wantDevice('', null, null, 'dpad dev-car'), true, 'html.dev-car -> the code first');
  eq(G.wantDevice('', null, null, 'dev-tv'), true, 'html.dev-tv -> the code first');
  eq(G.wantDevice('', {device: {type: 'phone', cls: 'phone'}}, null, 'dpad'), false, 'a phone -> the browser sign-in first');
  eq(G.wantDevice('', null, null, 'my-dev-carx'), false, 'only the exact class');
  eq(G.wantDevice('phone', {noBrowser: false}, {hasBrowser: true}, ''), false, 'a phone browser');
  eq(G.BUILTIN_HELPER, BUILTIN, 'the built-in helper');
  eq(G.tvBases('https://my.helper.dev/'), ['https://my.helper.dev', BUILTIN], 'the viewer\'s helper first, then the built-in one');
  eq(G.tvBases('https://helper.telenova.invalid'), [BUILTIN], 'the apps\' built-in relay is never asked (it has no Drive client)');
  eq(G.tvBases(BUILTIN + '/'), [BUILTIN], 'no address twice');
  eq(G.tvBases('http://x.dev'), [BUILTIN], 'http is never used');
  eq(G.tvBases('https://u:p@x.dev'), [BUILTIN], 'no address with a user name');
  eq(G.tvBases('', ''), [], 'none');
  const ends = G.tvEnds(null, [BUILTIN]);
  eq(ends.length, 1, 'no gdrive_tv.json -> the helper only');
  eq([ends[0].code, ends[0].token], [BUILTIN + '/gdtv/code', BUILTIN + '/gdtv/token'], 'the helper routes');
  const cb = new URLSearchParams(ends[0].codeBody), pb = new URLSearchParams(ends[0].poll('DEVCODE')), rb = new URLSearchParams(ends[0].refresh('RT123'));
  ok(cb.get('scope') === G.SCOPES && !cb.has('client_id') && !cb.has('client_secret'), 'helper code body: the Drive scopes, no client, no secret');
  ok(pb.get('device_code') === 'DEVCODE' && pb.get('grant_type') === 'urn:ietf:params:oauth:grant-type:device_code' && !pb.has('client_secret') && !pb.has('client_id'), 'helper poll body: no secret');
  ok(rb.get('refresh_token') === 'RT123' && rb.get('grant_type') === 'refresh_token' && !rb.has('client_secret'), 'helper refresh body: no secret');
  const both = G.tvEnds({id: CID, secret: SECRET}, [BUILTIN]);
  eq(both.map((e) => e.via), ['direct', BUILTIN], 'gdrive_tv.json (when filled in) first, then the helper');
  eq(both[0].code, 'https://oauth2.googleapis.com/device/code', 'direct: Google');
  ok(G.tvUnset(503, {error: 'notset'}) && G.tvUnset(404, {}) && G.tvUnset(403, {error: 'host'}) && !G.tvUnset(403, {error: 'origin'}) && !G.tvUnset(200, {}) && !G.tvUnset(428, {}),
    'not set up: 503 / an older Worker without the routes');
  const shipped = JSON.parse(fs.readFileSync(path.join(WEB, 'data', 'gdrive_tv.json'), 'utf8'));
  ok(!shipped.client_secret, 'no secret in the shipped gdrive_tv.json');

  // ---- 2. the page code in a fake page
  function page(o) {
    o = o || {};
    const ls = new Map(Object.entries(o.ls || {})), ss = new Map(Object.entries(o.ss || {})), sent = [], opened = [], assigned = [], listeners = [], provider = {};
    const ivs = [], docL = {}, chans = [], clock = {now: Date.now()};
    const store = (m) => ({getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k)});
    const answers = o.answers || {};
    const fetch = async (url, init) => {
      url = String(url);
      if (url === 'data/gdrive_tv.json') return {ok: true, json: async () => (o.tvFile || {client_id: '', client_secret: ''})};
      sent.push({url, body: String((init && init.body) || ''), method: String((init && init.method) || 'GET')});
      const q = answers[url];
      const a = typeof q === 'function' ? q(String((init && init.body) || '')) : Array.isArray(q) ? q.shift() : q;
      if (!a) throw new TypeError('Failed to fetch');
      return {status: a[0], json: async () => a[1]};
    };
    const TN = {
      i18n: {add() {}}, t: (k, a) => k + (a !== undefined ? ':' + a : ''),
      settings: {get: (k, d) => (k === 'gdrive_web_client' ? '' : d), set() {}, helper: () => o.helper || BUILTIN},
      registerProvider: (name, p) => { if (name === 'gdrive') Object.assign(provider, p); }, registerPage() {}, emit() {}, put() {}, get: () => 0,
    };
    const win = {
      TN, fetch, localStorage: store(ls), sessionStorage: store(ss), crypto: require('crypto').webcrypto, URL, URLSearchParams, TextDecoder, Blob,
      AbortController, setTimeout: (f) => setImmediate(f), clearTimeout() {},
      setInterval: (f) => { ivs.push(f); return ivs.length; }, clearInterval: (i) => { if (i) ivs[i - 1] = null; },
      location: {origin: 'https://bennymat93.github.io', href: 'https://bennymat93.github.io/TeleNova/web/#/gdrive', hash: '#/gdrive', assign: (u) => assigned.push(u)},
      document: {documentElement: {getAttribute: () => o.shell || '', className: o.cls || ''}, visibilityState: 'visible',
        addEventListener: (k, f) => { (docL[k] = docL[k] || []).push(f); }, removeEventListener: (k, f) => { const a = docL[k] || []; const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); }},
      open: (u) => { opened.push(u); return o.win || {closed: false}; },
      addEventListener: (k, f) => { if (k === 'message') listeners.push(f); }, removeEventListener: (k, f) => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); },
      console, Promise, JSON, Math, Object, Array, String, Number, RegExp, Error, Uint8Array,
      Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.now); } static now() { return clock.now; } },
    };
    if (o.channel) win.BroadcastChannel = class { constructor(n) { this.name = n; chans.push(this); } postMessage() {} close() {} };
    Object.assign(win, o.native || {});
    win.self = win; win.window = win;
    vm.runInNewContext(fs.readFileSync(path.join(WEB, 'gdrive.js'), 'utf8'), win);
    const post = (data) => { for (const f of listeners.slice()) f({origin: 'https://bennymat93.github.io', data}); };
    const tick = async (ms) => { clock.now += ms || 0; for (const f of ivs.slice()) if (f) f(); await new Promise(setImmediate); await new Promise(setImmediate); };
    const vis = (v) => { win.document.visibilityState = v; for (const f of (docL.visibilitychange || []).slice()) f(); };
    const chanSend = (data) => { for (const c of chans) if (c.name === 'tn_gdrive' && c.onmessage) c.onmessage({data}); };
    return {win, core: win.TNGdrive, provider, sent, opened, assigned, ls, ss, post, tick, vis, chanSend, clock};
  }
  const DEV = {device_code: 'AH-1Ng' + 'x'.repeat(40), user_code: 'GQVQ-JKEC', verification_url: 'https://www.google.com/device', expires_in: 1800, interval: 5};
  const TOK = {access_token: 'ya29.' + 'a'.repeat(60), expires_in: 3599, refresh_token: '1//0g' + 'r'.repeat(40), scope: G.SCOPES, token_type: 'Bearer'};
  { // the helper Worker hands out the code; pending, then the token
    const P = page({answers: {[BUILTIN + '/gdtv/code']: [[200, DEV]], [BUILTIN + '/gdtv/token']: [[428, {error: 'authorization_pending'}], [428, {error: 'authorization_pending'}], [200, TOK]]}});
    let shown = null;
    eq(await P.core.deviceSignIn((d) => { shown = d; }, () => false), true, 'code sign-in through the helper: signed in');
    eq(shown && [shown.user, shown.url], ['GQVQ-JKEC', 'https://www.google.com/device'], 'the code and the address were shown');
    ok(P.sent.every((s) => s.url.startsWith(BUILTIN + '/gdtv/') && !/client_secret|client_id/.test(s.body)), 'only the helper was asked, never with a client or secret');
    eq(P.sent.filter((s) => s.url.endsWith('/gdtv/token')).length, 3, 'polled until the token came');
    ok(P.provider.ready() && P.ls.get('tn_gd_rt') === TOK.refresh_token && P.ls.get('tn_gd_rt_via') === BUILTIN, 'the refresh token is kept with where it came from');
  }
  { // the Worker is not set up yet (both secrets missing) -> "not set up", nothing else
    const P = page({helper: 'https://helper.telenova.invalid', answers: {[BUILTIN + '/gdtv/code']: [[503, {error: 'notset'}]]}});
    let e = null; try { await P.core.deviceSignIn(() => {}, () => false); } catch (x) { e = x; }
    ok(e && e.code === 'tvcfg' && e.message === 'gd_tv_nocfg', 'not set up -> the honest message');
    eq(P.sent.map((s) => s.url), [BUILTIN + '/gdtv/code'], 'the app\'s built-in relay is skipped, the built-in helper asked once');
  }
  { // an older Worker without the routes (403 host) is "not set up" too; an unreachable one is a network error
    const P = page({answers: {[BUILTIN + '/gdtv/code']: [[403, {error: 'host'}]]}});
    let e = null; try { await P.core.deviceSignIn(() => {}, () => false); } catch (x) { e = x; }
    ok(e && e.code === 'tvcfg', 'an older Worker -> not set up');
    const Q = page({answers: {}});
    e = null; try { await Q.core.deviceSignIn(() => {}, () => false); } catch (x) { e = x; }
    ok(e && e.code === 'net', 'no connection -> network error');
  }
  { // the viewer's own helper without the secrets, then the built-in one with them
    const mine = 'https://mine.example.workers.dev';
    const P = page({helper: mine, answers: {[mine + '/gdtv/code']: [[503, {error: 'notset'}]], [BUILTIN + '/gdtv/code']: [[200, DEV]], [BUILTIN + '/gdtv/token']: [[200, TOK]]}});
    eq(await P.core.deviceSignIn(() => {}, () => false), true, 'falls through to the built-in helper');
    eq(P.ls.get('tn_gd_rt_via'), BUILTIN, 'and refreshes there later');
  }
  { // gdrive_tv.json filled in: Google directly (the old way), first
    const P = page({tvFile: {client_id: CID, client_secret: SECRET}, answers: {'https://oauth2.googleapis.com/device/code': [[200, DEV]], 'https://oauth2.googleapis.com/token': [[200, TOK]]}});
    eq(await P.core.deviceSignIn(() => {}, () => false), true, 'gdrive_tv.json: signed in with Google directly');
    ok(P.sent.every((s) => s.url.startsWith('https://oauth2.googleapis.com/')) && P.ls.get('tn_gd_rt_via') === 'direct', 'no helper asked; via direct');
  }
  { // denied on the phone; cancelled on the TV
    const P = page({answers: {[BUILTIN + '/gdtv/code']: [[200, DEV]], [BUILTIN + '/gdtv/token']: [[403, {error: 'access_denied'}]]}});
    let e = null; try { await P.core.deviceSignIn(() => {}, () => false); } catch (x) { e = x; }
    ok(e && e.code === 'denied', 'denied on the phone');
    const Q = page({answers: {[BUILTIN + '/gdtv/code']: [[200, DEV]], [BUILTIN + '/gdtv/token']: [[428, {error: 'authorization_pending'}]]}});
    e = null; try { await Q.core.deviceSignIn(() => {}, () => true); } catch (x) { e = x; }
    ok(e && e.code === 'cancel' && Q.sent.filter((s) => s.url.endsWith('/token')).length === 0, 'cancel stops before the next poll');
  }
  { // a new hour on the TV: the refresh goes to the helper the token came from
    const P = page({ls: {tn_gd_rt: TOK.refresh_token, tn_gd_rt_via: BUILTIN}, answers: {[BUILTIN + '/gdtv/token']: (b) => (new URLSearchParams(b).get('grant_type') === 'refresh_token' ? [200, {access_token: TOK.access_token, expires_in: 3599}] : null)}});
    eq(await P.core.fresh(), true, 'refreshed through the helper');
    ok(P.provider.ready(), 'signed in again without a code');
    const Q = page({ls: {tn_gd_rt: TOK.refresh_token, tn_gd_rt_via: BUILTIN}, answers: {[BUILTIN + '/gdtv/token']: [[400, {error: 'invalid_grant'}]]}});
    eq(await Q.core.fresh(), false, 'a revoked refresh token');
    ok(!Q.ls.has('tn_gd_rt') && !Q.ls.has('tn_gd_rt_via'), 'is forgotten');
  }
  { // the Android app found no browser app: the pop-up answer "no_browser" ends the sign-in with the code offered
    const P = page({native: {TeleNovaNative: {platform: 'android'}, TeleNovaAndroid: true}});
    const pr = P.provider.signIn();
    const state = JSON.parse(P.ls.get('tn_gd_pend')).state;
    P.post({type: 'tn_gdrive', state: 'another-try', token: TOK.access_token, expires: 3599, error: ''});   // an earlier try's answer is not this one's
    P.post({type: 'tn_gdrive', state, token: '', expires: 0, error: 'no_browser'});
    let e = null; try { await pr; } catch (x) { e = x; }
    ok(e && e.code === 'nobrowser' && e.message === 'gd_nobrowser', 'no browser -> "sign in with a code" (not "not approved")');
  }
  { // a real answer
    const P = page({native: {TeleNovaNative: {platform: 'android'}, TeleNovaAndroid: true}});
    const pr = P.provider.signIn();
    P.post({type: 'tn_gdrive', state: JSON.parse(P.ls.get('tn_gd_pend')).state, token: TOK.access_token, expires: 3599, error: ''});
    eq(await pr, true, 'the browser\'s answer signs in');
  }
  { // "this tab" inside the apps: the app's route (window.open, which the app takes to a browser / the system sheet)
    for (const native of [{TeleNovaNative: {platform: 'android'}, TeleNovaAndroid: true}, {TeleNovaNative: {platform: 'ios'}, __tnNative: true}]) {
      const P = page({native});
      const pr = P.provider.signInHere();
      ok(pr && typeof pr.then === 'function' && P.opened.length === 1 && !P.assigned.length && /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/.test(P.opened[0]),
        'in the ' + native.TeleNovaNative.platform + ' app "this tab" never loads Google inside the web view');
      pr.catch(() => {});
    }
    const B = page({});
    eq(B.provider.signInHere(), undefined, 'a browser: the same-tab flow as before');
    ok(B.assigned.length === 1 && !B.opened.length && B.ss.get('tn_gd_state') && JSON.parse(B.ls.get('tn_gd_pend')).state === B.ss.get('tn_gd_state'), 'it goes to Google in this tab, the state kept');
  }

  // ---- 3. the page layout (source) and the Android app (source)
  const src = fs.readFileSync(path.join(WEB, 'gdrive.js'), 'utf8');
  const pg = src.slice(src.indexOf('async function pageDrive('), src.indexOf('// ---------------- signed in'));
  ok(/tv = nativeTv\(\) \|\| nob/.test(pg) && /TN\.button\(tv \? 'btn' : 'btn ghost', t\('gd_code'\)/.test(pg), 'TV / car / no browser: the code button is the main one');
  ok(/const tvHint = el\('p', 'hint', t\(nob \? 'gd_nobrowser' : 'gd_code_hint'\)\);/.test(pg) && /if \(tv\) box\.append\(codeLine, tvHint, codeBox\)/.test(pg), 'and first, with its hint');
  ok(/if \(cid && !nob\)/.test(pg), 'no browser: no browser buttons');
  ok(/if \(!app\) acts\.append\(TN\.button\('btn ghost', t\('gd_in_tab'\)/.test(pg), 'the same-tab button only in a browser');
  ok(/e\.code === 'nobrowser'/.test(pg), 'a "no browser" answer re-draws the page with the code first');
  for (const k of ['gd_nobrowser', 'gd_code_hint', 'gd_browser_wait', 'gd_tv_nocfg', 'gd_e_client', 'gd_e_scope', 'gd_e_org', 'gd_e_tvclient', 'gd_e_net', 'gd_noanswer', 'gd_again', 'gd_blocked']) ok((src.match(new RegExp('\\b' + k + ": '", 'g')) || []).length === 3, k + ' in he / en / ru');
  ok(!/\?\?|\?\.[A-Za-z_(\[]/.test(src.replace(/'(?:[^'\\\n]|\\.)*'/g, "''")), 'ES2019 (old TV WebViews)');

  const MA = fs.readFileSync(path.join(JAVA, 'MainActivity.java'), 'utf8'), LR = fs.readFileSync(path.join(JAVA, 'LinkRouter.java'), 'utf8');
  const win = MA.slice(MA.indexOf('public boolean onCreateWindow('), MA.indexOf('private void immersive('));
  ok(/if \(LinkRouter\.isGoogleAuth\(u\.getScheme\(\), u\.getHost\(\), u\.getPath\(\)\)\) \{\s*\/\/[^\n]*\n\s*if \(!openGoogleAuth\(u\)\) \{ ui\.post\(drop\); return true; \}/.test(win), 'pop-up: Google\'s page goes through openGoogleAuth; with no browser the window closes');
  ok(!/openExternal\(nb\.build/.test(win), 'pop-up: no blind openExternal (a toast with the whole address on a car)');
  const cli = MA.slice(MA.indexOf('private final class Client extends WebViewClient'), MA.indexOf('public void onPageStarted('));
  ok(/r\.isForMainFrame\(\) && LinkRouter\.isGoogleAuth\(u\.getScheme\(\), u\.getHost\(\), u\.getPath\(\)\)\) \{ openGoogleAuth\(u\); return true; \}/.test(cli), 'same tab: Google\'s page never in the WebView, the same route');
  ok(cli.indexOf('openGoogleAuth(u)') < cli.indexOf('openExternal(u.toString())'), 'before the plain hand-over');
  const oga = MA.slice(MA.indexOf('private boolean openGoogleAuth('), MA.indexOf('private void tellGdrive('));
  ok(/if \(hasBrowser\(\)\)/.test(oga) && /LinkRouter\.gdPrefix\(val\)/.test(oga) && /tellGdrive\(state, "no_browser"\)/.test(oga) && /catch \(ActivityNotFoundException \| SecurityException e\)/.test(oga),
    'openGoogleAuth: a browser only when one exists, the state marked, else the page hears no_browser');
  const hb = MA.slice(MA.indexOf('private boolean hasBrowser()'), MA.indexOf('private boolean openGoogleAuth('));
  ok(/queryIntentActivities\(i, PackageManager\.MATCH_DEFAULT_ONLY\)/.test(hb) && /CATEGORY_BROWSABLE/.test(hb) && /!p\.equals\(getPackageName\(\)\) && !LinkRouter\.browserStub\(p\)/.test(hb), 'hasBrowser: a real browser, not this app, not a stub');
  ok(/window\.__tnNoBrowser=1;/.test(MA) && /noBrowser: !!window\.__tnNoBrowser/.test(fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'shell.js'), 'utf8')), 'the page learns TeleNovaNative.noBrowser');
  const tg = MA.slice(MA.indexOf('private void tellGdrive('), MA.indexOf('private void openExternal('));
  ok(/appPage\(\)/.test(tg) && /put\("token", ""\)/.test(tg) && /window\.postMessage\(/.test(tg), 'tellGdrive: only to the app\'s own page, never a token');
  ok(/static boolean browserStub\(String pkg\)[\s\S]*?packagestubs/.test(LR) && /"accounts\.google\.com"\.equals\(host\)/.test(LR), 'LinkRouter: the stubs and Google\'s page');
  const man = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  const q = man.slice(man.indexOf('<queries>'), man.indexOf('</queries>'));
  ok(/<intent>\s*<action android:name="android\.intent\.action\.VIEW" \/>\s*<category android:name="android\.intent\.category\.BROWSABLE" \/>\s*<data android:scheme="https" \/>\s*<\/intent>/.test(q), 'manifest: the browser query (Android 11+ package visibility)');

  // ---- 4. 23/12: the owner's "fix the Drive connection"
  // 4a. Google's error words in words of their own
  eq([G.errKey('access_denied'), G.errKey('redirect_uri_mismatch'), G.errKey('invalid_client'), G.errKey('org_internal'), G.errKey('invalid_scope'), G.errKey('weird'), G.errKey('__proto__')],
    ['gd_denied', 'gd_mismatch', 'gd_e_client', 'gd_e_org', 'gd_e_scope', '', ''], 'error words -> their texts');
  eq([G.errKey('invalid_client', true), G.errKey('unauthorized_client', true), G.errKey('access_denied', true)], ['gd_e_tvclient', 'gd_e_tvclient', 'gd_denied'], 'the code sign-in: a wrong client is the Worker\'s TV client');
  // 4b. the Worker's status
  eq([G.tvState(200, {ok: true}), G.tvState(503, {error: 'notset'}), G.tvState(403, {error: 'host'}), G.tvState(403, {error: 'origin'}), G.tvState(404, {error: 'none'}), G.tvState(200, {})],
    ['yes', 'no', 'no', 'unknown', 'unknown', 'unknown'], 'status: set up / not set up (or a Worker without the routes) / unknown');
  {
    const S1 = page({answers: {[BUILTIN + '/gdtv/status']: [[503, {error: 'notset'}]]}});
    eq(await S1.core.tvAvailable(), 'no', 'the Worker without its secrets: no code button');
    ok(S1.sent.length === 1 && S1.sent[0].method === 'GET' && !S1.sent[0].body, 'asked by a plain GET, nothing sent');
    eq(await S1.core.tvAvailable(), 'no', 'asked once in five minutes');
    eq(S1.sent.length, 1, '(not asked again)');
    eq(await page({answers: {[BUILTIN + '/gdtv/status']: [[403, {error: 'host'}]]}}).core.tvAvailable(), 'no', 'today\'s live Worker (no /gdtv routes): no code button');
    eq(await page({answers: {[BUILTIN + '/gdtv/status']: [[200, {ok: true}]]}}).core.tvAvailable(), 'yes', 'set up: the button');
    eq(await page({answers: {}}).core.tvAvailable(), 'unknown', 'no answer: the button stays (a press explains)');
    eq(await page({tvFile: {client_id: CID, client_secret: SECRET}, answers: {}}).core.tvAvailable(), 'yes', 'gdrive_tv.json filled in: yes without asking');
  }
  { // 4c. a wrong TV client in the Worker / no connection: said in words
    const P = page({answers: {[BUILTIN + '/gdtv/code']: [[401, {error: 'invalid_client', error_description: 'Invalid client type.'}]]}});
    let e = null; try { await P.core.deviceSignIn(() => {}, () => false); } catch (x) { e = x; }
    ok(e && e.code === 'device' && e.message === 'gd_e_tvclient', 'the Worker holds a client of the wrong type -> said so');
    const Q = page({answers: {}});
    e = null; try { await Q.core.deviceSignIn(() => {}, () => false); } catch (x) { e = x; }
    ok(e && e.message === 'gd_e_net', 'no connection -> the helper cannot be reached (not "Did not work: network")');
    const D = page({answers: {[BUILTIN + '/gdtv/code']: [[200, DEV]], [BUILTIN + '/gdtv/token']: [[403, {error: 'access_denied'}]]}});
    e = null; try { await D.core.deviceSignIn(() => {}, () => false); } catch (x) { e = x; }
    ok(e && e.message === 'gd_denied gd_blocked', 'denied on the phone: + the "app still in Testing" hint');
  }
  const WEBCID = '1014842847073-rbtep5moelacbn3bql6hai49i094toop.apps.googleusercontent.com';
  { // 4d. the browser sign-in survives an app restart (until its hour ends), and one tap to reconnect
    const P = page({});
    const pr = P.provider.signIn();
    P.post({type: 'tn_gdrive', state: JSON.parse(P.ls.get('tn_gd_pend')).state, token: TOK.access_token, expires: 3599, error: ''});
    eq(await pr, true, 'signed in');
    const kept = JSON.parse(P.ls.get('tn_gd_tok'));
    ok(kept.token === TOK.access_token && kept.until > Date.now() + 3500e3 && kept.until <= Date.now() + 3600e3, 'kept on this device until the hour ends');
    const R = page({ls: {tn_gd_tok: P.ls.get('tn_gd_tok')}});   // the app restarted: sessionStorage is empty
    ok(R.provider.ready(), 'after a restart: still signed in (it was signed out at every app restart)');
    const X = page({ls: {tn_gd_tok: JSON.stringify({token: TOK.access_token, until: Date.now() - 1000})}});
    ok(!X.provider.ready(), 'an hour-old token is not used');
    R.ls.set('tn_gd_hint', 'owner@example.com');
    R.provider.signOut();
    ok(!R.provider.ready() && !R.ls.has('tn_gd_tok') && !R.ls.has('tn_gd_hint'), 'a sign-out forgets the token and the account');
    const H = page({ls: {tn_gd_hint: 'owner@example.com'}});
    H.provider.signIn().catch(() => {});
    const u = new URL(H.opened[0]);
    ok(u.searchParams.get('login_hint') === 'owner@example.com' && !u.searchParams.has('prompt') && u.searchParams.get('client_id') === WEBCID, 'signing in again: the same account, no account list');
    const F = page({});
    F.provider.signIn().catch(() => {});
    ok(new URL(F.opened[0]).searchParams.get('prompt') === 'select_account' && !new URL(F.opened[0]).searchParams.has('login_hint'), 'the first time: Google\'s account list');
    ok(!G.hintOk('x" onload=1@a.b') && !G.hintOk('nope') && G.hintOk('a.b+c@gmail.com'), 'only an address is a hint');
  }
  const OLD_APP = {TeleNovaNative: {platform: 'android', helper: 'https://helper.telenova.invalid'}, TeleNovaAndroid: true};   // 11.14.3: no noBrowser key
  { // 4e. the old Android app on a device with no browser: the page never went to the background -> said, code offered
    const P = page({native: OLD_APP, cls: 'dpad dev-tv'});
    const pr = P.provider.signIn();
    await P.tick(5000);
    let settled = false; pr.then(() => { settled = true; }, () => { settled = true; });
    await P.tick(10000);
    ok(!settled, 'waits while a browser may still be starting');
    await P.tick(6000);
    let e = null; try { await pr; } catch (x) { e = x; }
    ok(e && e.code === 'nobrowser' && e.message === 'gd_nobrowser', 'no browser came up in 20 s -> "no browser here, sign in with a code" (was ten silent minutes)');
  }
  { // 4f. the browser opened, the viewer came back with no answer -> said in words; a late answer still signs in
    const P = page({native: OLD_APP});
    const pr = P.provider.signIn();
    const state = JSON.parse(P.ls.get('tn_gd_pend')).state;
    await P.tick(2000); P.vis('hidden'); await P.tick(60000);
    let settled = false; pr.then(() => { settled = true; }, () => { settled = true; });
    await P.tick(1000);
    ok(!settled, 'while the browser is in front: waiting');
    P.vis('visible'); await P.tick(1000);
    ok(!settled, 'just back: the answer may be on its way');
    await P.tick(4000);
    let e = null; try { await pr; } catch (x) { e = x; }
    ok(e && e.code === 'noanswer' && e.message === 'gd_noanswer', 'back with nothing -> "no answer came back" (tap Back to the app / sign in with a code)');
    P.win.TN.route = () => {}; P.win.TN.go = () => {};
    P.post({type: 'tn_gdrive', state, token: TOK.access_token, expires: 3599, error: ''});
    ok(P.provider.ready(), 'the answer that comes later is still taken');
  }
  { // 4g. the browser answers in time: signed in, no watchdog message
    const P = page({native: OLD_APP});
    const pr = P.provider.signIn();
    await P.tick(1000); P.vis('hidden'); await P.tick(30000); P.vis('visible'); await P.tick(500);
    P.post({type: 'tn_gdrive', state: JSON.parse(P.ls.get('tn_gd_pend')).state, token: TOK.access_token, expires: 3599, error: ''});
    eq(await pr, true, 'the answer after the return signs in');
    await P.tick(30000);
    ok(P.provider.ready(), 'and nothing ends it afterwards');
  }
  { // 4h. Google's reason comes back (a wrong client, a mismatch): said in words, not "not approved"
    const P = page({});
    const pr = P.provider.signIn();
    P.post({type: 'tn_gdrive', state: JSON.parse(P.ls.get('tn_gd_pend')).state, token: '', expires: 0, error: 'invalid_client'});
    let e = null; try { await pr; } catch (x) { e = x; }
    ok(e && e.message === 'gd_e_client', 'invalid_client -> the client id is wrong');
  }
  { // 4i. a pop-up the browser cut off from this window (closed at once to this page): its answer over the channel
    const w = {closed: false};
    const P = page({channel: true, win: w});
    const pr = P.provider.signIn();
    eq(P.ss.get('tn_gd_mode'), 'popup', 'the pop-up\'s copy of sessionStorage says it is a pop-up');
    w.closed = true; await P.tick(1500);
    let settled = false; pr.then(() => { settled = true; }, () => { settled = true; });
    await P.tick(1000);
    ok(!settled, 'closed seconds after opening: not "the window was closed" yet');
    P.chanSend({type: 'tn_gdrive', state: 'another', token: TOK.access_token, expires: 3599, error: ''});
    await P.tick(1000);
    ok(!settled, 'another try\'s answer is not taken');
    P.chanSend({type: 'tn_gdrive', state: JSON.parse(P.ls.get('tn_gd_pend')).state, token: TOK.access_token, expires: 3599, error: ''});
    eq(await pr, true, 'the channel\'s answer signs in');
    const w2 = {closed: false};
    const Q = page({channel: true, win: w2});
    let e = null;
    const q = Q.provider.signIn().catch((x) => { e = x; });
    await Q.tick(30000); w2.closed = true; await Q.tick(700); await q;
    ok(e && e.code === 'closed', 'closed by the viewer after a while: "the sign-in window was closed" as before');
  }
  { // 4j. gdrive_cb.html in a cut-off pop-up: hands the answer over the channel, tries to close, keeps the token here
    const posted = [], ls2 = {};
    let closed = false, replaced = '';
    const ss2 = {tn_gd_state: 'st9', tn_gd_mode: 'popup'};
    const st = (m) => ({getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; }});
    const g = {location: {hash: '#access_token=' + TOK.access_token + '&state=st9&expires_in=3599', pathname: '/TeleNova/web/gdrive_cb.html', origin: 'https://bennymat93.github.io', replace: (u) => { replaced = u; }},
      history: {replaceState() {}}, sessionStorage: st(ss2), localStorage: st(ls2), document: {querySelector: () => ({textContent: ''}), createElement: () => ({style: {}, focus() {}})},
      navigator: {language: 'en'}, URLSearchParams, JSON, Math, Number, String, Date, encodeURIComponent,
      BroadcastChannel: class { constructor(n) { this.n = n; } postMessage(m) { posted.push([this.n, m]); } close() {} }};
    g.window = Object.assign({opener: null, close: () => { closed = true; }}, g);
    g.window.window = g.window;
    vm.runInNewContext(fs.readFileSync(path.join(WEB, 'gdrive_cb.js'), 'utf8'), Object.assign(g, {window: g.window}));
    ok(posted.length === 1 && posted[0][0] === 'tn_gdrive' && posted[0][1].state === 'st9' && posted[0][1].token === TOK.access_token, 'the answer goes over the channel');
    ok(closed && JSON.parse(ls2.tn_gd_tok).token === TOK.access_token && replaced === './#/gdrive', 'it tries to close; if it cannot, the app opens in it signed in');
    ok(!('tn_gd_mode' in ss2), 'the mark is used once');
  }
  { // 4k. the page source: the code button follows the status; the renewal note; Google's word on the same-tab return
    ok(/tvAvailable\(\)\.then\(\(st\) => \{\s*if \(st !== 'no' \|\| !ctx\.current\(\) \|\| codeBtn\.disabled\) return;\s*if \(tv && codeLine\.parentNode\) \{ codeLine\.parentNode\.replaceChild\(el\('p', 'hint', t\('gd_tv_nocfg'\)\), codeLine\); tvHint\.remove\(\); \} else codeLine\.remove\(\);/.test(pg),
      'not set up: no code button (on a TV / car the reason in its place)');
    ok(/if \(getHint\(\) && !getRt\(\)\) box\.append\(el\('p', 'hint', t\('gd_again'\)\)\)/.test(pg), 'signed in here before: "the hour ran out, tap to connect again"');
    ok(/const k = errKey\(p\.err === 'denied' \? 'access_denied' : p\.err\)/.test(src), 'the same-tab return explains Google\'s word');
    const LS = fs.readFileSync(path.join(WEB, 'logsync.js'), 'utf8');
    ok(/live\(ss, 'tn_gd'\) \|\| live\(ls, 'tn_gd_tok'\)/.test(LS) && !/signIn\(|signInHere\(|deviceSignIn\(/.test(LS), 'logsync: sees the kept token, never starts a sign-in');
    const WK = fs.readFileSync(path.join(ROOT, 'worker', 'index.js'), 'utf8');
    ok(/if \(url\.pathname === '\/gdtv\/status'\)/.test(WK) && WK.indexOf("url.pathname === '/gdtv/status'") < WK.indexOf('const c = gdtvCreds(env);'), 'the Worker answers /gdtv/status');
  }
  console.log('t_gdrive_signin OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
