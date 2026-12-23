'use strict';
// node src/qa/web/t_gdrive_signin.js - 11.14.x: Google Drive sign-in on Android car head units and TV boxes.
//   1. pure: TV / car detection, the helper addresses, the code sign-in's request bodies (no secret in the page)
//   2. web/gdrive.js run in a small fake page: the code sign-in through the helper Worker (/gdtv/code, /gdtv/token),
//      gdrive_tv.json first when filled in, the refresh, "not set up"; the pop-up answer "no_browser"; "this tab"
//      inside an app goes the app's way (never Google's page inside the web view)
//   3. source checks of the Android app (no Android SDK here): Google's page goes to a browser app only when one exists
//      (not the TV / car "no browser" stubs), the same-tab request too, the page hears "no_browser", the manifest query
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
    const ls = new Map(Object.entries(o.ls || {})), ss = new Map(), sent = [], opened = [], assigned = [], listeners = [], provider = {};
    const store = (m) => ({getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k)});
    const answers = o.answers || {};
    const fetch = async (url, init) => {
      url = String(url);
      if (url === 'data/gdrive_tv.json') return {ok: true, json: async () => (o.tvFile || {client_id: '', client_secret: ''})};
      sent.push({url, body: String((init && init.body) || '')});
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
      AbortController, setTimeout: (f) => setImmediate(f), clearTimeout() {}, setInterval: () => 0, clearInterval() {},
      location: {origin: 'https://bennymat93.github.io', href: 'https://bennymat93.github.io/TeleNova/web/#/gdrive', hash: '#/gdrive', assign: (u) => assigned.push(u)},
      document: {documentElement: {getAttribute: () => o.shell || '', className: o.cls || ''}},
      open: (u) => { opened.push(u); return {closed: false}; },
      addEventListener: (k, f) => { if (k === 'message') listeners.push(f); }, removeEventListener: (k, f) => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); },
      console, Promise, Date, JSON, Math, Object, Array, String, Number, RegExp, Error, Uint8Array,
    };
    Object.assign(win, o.native || {});
    win.self = win; win.window = win;
    vm.runInNewContext(fs.readFileSync(path.join(WEB, 'gdrive.js'), 'utf8'), win);
    const post = (data) => { for (const f of listeners.slice()) f({origin: 'https://bennymat93.github.io', data}); };
    return {win, core: win.TNGdrive, provider, sent, opened, assigned, ls, ss, post};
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
  ok(/if \(tv\) box\.append\(codeLine, el\('p', 'hint', t\(nob \? 'gd_nobrowser' : 'gd_code_hint'\)\), codeBox\)/.test(pg), 'and first, with its hint');
  ok(/if \(cid && !nob\)/.test(pg), 'no browser: no browser buttons');
  ok(/if \(!app\) acts\.append\(TN\.button\('btn ghost', t\('gd_in_tab'\)/.test(pg), 'the same-tab button only in a browser');
  ok(/e\.code === 'nobrowser'/.test(pg), 'a "no browser" answer re-draws the page with the code first');
  for (const k of ['gd_nobrowser', 'gd_code_hint', 'gd_browser_wait', 'gd_tv_nocfg']) ok((src.match(new RegExp('\\b' + k + ": '", 'g')) || []).length === 3, k + ' in he / en / ru');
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
  console.log('t_gdrive_signin OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
