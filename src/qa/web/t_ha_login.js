// 11.5: Home Assistant sign-in with user name + password (web/ha.js core): login flow, two-step code, wrong password,
// no answer, address discovery order, the relay path inside the apps, and the Smart home entry in every menu bar.
'use strict';
const path = require('path'), fs = require('fs');
const H = require(path.join(__dirname, '..', '..', '..', 'web', 'ha.js'));
const SC = require(path.join(__dirname, '..', '..', '..', 'web', 'shell_core.js'));
let n = 0; const bad = [];
const eq = (a, b, m) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(m + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b)); };
const ok = (c, m) => { n++; if (!c) bad.push(m); };
const B = 'http://100.101.1.2:8123';
// a fake Home Assistant: answers by path; records every request
function fakeHa(o) {
  const calls = [];
  const res = (status, body) => ({status, ok: status < 300, json: async () => body});
  const f = async (url, opt) => {
    calls.push([url, opt || {}]);
    if (o.down) throw new TypeError('Failed to fetch');
    const tgt = (opt && opt.headers && opt.headers['X-TN-Target']) || url;
    const p = tgt.replace(/^https?:\/\/[^/]+/, '');
    if (p === '/auth/login_flow') return res(200, {type: 'form', flow_id: 'F1', step_id: 'init'});
    if (p === '/auth/login_flow/F1') {
      const b = JSON.parse(opt.body);
      if (b.code != null) return b.code === '123456' ? res(200, {type: 'create_entry', result: 'CODE2'}) : res(200, {type: 'form', flow_id: 'F1', step_id: 'mfa', errors: {base: 'invalid_code'}});
      if (b.password !== 'right') return res(200, {type: 'form', flow_id: 'F1', step_id: 'init', errors: {base: 'invalid_auth'}});
      return o.mfa ? res(200, {type: 'form', flow_id: 'F1', step_id: 'mfa'}) : res(200, {type: 'create_entry', result: 'CODE1'});
    }
    if (p === '/auth/token') return res(200, {access_token: 'A'.repeat(40), refresh_token: 'R'.repeat(40), expires_in: 1800});
    return res(404, {});
  };
  return {f, calls};
}
(async () => {
  const sameShape = H.CLIENT_ID === 'https://bennymat93.github.io/TeleNova/web/';
  ok(sameShape, 'client_id is the site address');
  // success
  let F = fakeHa({});
  let x = H.transport(F.f, '');
  let s = await H.login(B, 'me', 'right', x);
  eq(s, {code: 'CODE1'}, 'right password = a code');
  eq(F.calls[0][0], B + '/auth/login_flow', 'flow starts at /auth/login_flow');
  eq(JSON.parse(F.calls[0][1].body), {client_id: H.CLIENT_ID, handler: ['homeassistant', null], redirect_uri: H.CLIENT_ID}, 'flow start body');
  eq(JSON.parse(F.calls[1][1].body), {username: 'me', password: 'right', client_id: H.CLIENT_ID}, 'user + password sent once');
  const tk = await H.fromCode(B, s.code, x);
  eq([tk.access.length, tk.refresh.length, tk.exp > Date.now()], [40, 40, true], 'code -> access + refresh tokens');
  const tb = F.calls[2][1].body;
  ok(/grant_type=authorization_code/.test(tb) && /code=CODE1/.test(tb) && tb.indexOf('client_id=' + encodeURIComponent(H.CLIENT_ID)) >= 0, 'token request is a form with code + client_id');
  eq(F.calls[2][1].headers['Content-Type'], 'application/x-www-form-urlencoded', 'token request content type');
  ok(!JSON.stringify(F.calls.slice(2)).includes('right'), 'the password goes nowhere after the login step');
  // wrong password
  F = fakeHa({}); x = H.transport(F.f, '');
  let e = null; try { await H.login(B, 'me', 'wrong', x); } catch (er) { e = er; }
  eq(e && e.code, 'bad_login', 'wrong password = bad_login');
  // MFA
  F = fakeHa({mfa: true}); x = H.transport(F.f, '');
  s = await H.login(B, 'me', 'right', x);
  eq(s, {mfa: 'F1'}, 'two-step account = asks for the code');
  e = null; try { await H.mfaStep(B, 'F1', '000000', x); } catch (er) { e = er; }
  eq(e && e.code, 'bad_code', 'wrong two-step code = bad_code');
  eq(await H.mfaStep(B, 'F1', ' 123456 ', x), {code: 'CODE2'}, 'right two-step code = a code');
  // network fail
  F = fakeHa({down: true}); x = H.transport(F.f, '');
  e = null; try { await H.login(B, 'me', 'right', x); } catch (er) { e = er; }
  eq(e && e.code, 'network', 'no answer = network');
  // relay inside the apps: the target travels in X-TN-Target, the request goes to the relay
  F = fakeHa({}); x = H.transport(F.f, 'https://helper.telenova.invalid');
  await H.login(B, 'me', 'right', x);
  eq(F.calls[0][0], 'https://helper.telenova.invalid/p', 'app: request goes to the built-in relay');
  eq(F.calls[0][1].headers['X-TN-Target'], B + '/auth/login_flow', 'app: target in X-TN-Target');
  // refresh + client with a token function (renew after 401)
  F = fakeHa({}); x = H.transport(F.f, '');
  const r = await H.renew(B, 'R'.repeat(40), x);
  ok(/grant_type=refresh_token/.test(F.calls[0][1].body), 'refresh grant');
  eq(r.access, 'A'.repeat(40), 'refresh -> new access token');
  let asked = [];
  const calls401 = []; let first = true;
  const f401 = async (url, opt) => { calls401.push(opt.headers.Authorization); if (first) { first = false; return {status: 401, ok: false, json: async () => ({})}; } return {status: 200, ok: true, json: async () => []}; };
  const c = H.client(B, async (fresh) => { asked.push(fresh); return (fresh ? 'N' : 'O').repeat(40); }, f401);
  eq(await c.states(), [], 'states after one renewal');
  eq(asked, [false, true], 'a 401 asks for a fresh token once');
  // discovery
  eq(H.tailnetOf(['', 'https://my-pc.tail1234.ts.net']), 'tail1234', 'tailnet from the PC server address');
  eq(H.candidates('', ['https://my-pc.tail1234.ts.net']), ['https://homeassistant.tail1234.ts.net', 'http://homeassistant:8123', 'http://homeassistant.local:8123',
    'http://my-pc.tail1234.ts.net:8123', 'https://my-pc.tail1234.ts.net:8123'], 'discovery order with a known tailnet');
  eq(H.candidates(B, [])[0], B, 'the remembered address is tried first');
  eq(H.candidates('', []), ['http://homeassistant:8123', 'http://homeassistant.local:8123'], 'no tailnet known: MagicDNS + mDNS names');
  // 11.5.0: an address typed with the wrong scheme still finds Home Assistant (it serves http on 8123 by default)
  eq(H.variants('https://100.80.34.24:8123'), ['https://100.80.34.24:8123', 'http://100.80.34.24:8123'], 'variants: https IP also tries http');
  eq(H.variants('100.80.34.24'), ['http://100.80.34.24', 'https://100.80.34.24', 'http://100.80.34.24:8123', 'https://100.80.34.24:8123'], 'variants: bare IP adds port 8123');
  eq(H.variants('https://ha.example.org'), ['https://ha.example.org'], 'variants: a public name stays https only');
  eq(H.candidates('https://100.80.34.24:8123', []).slice(0, 2), ['https://100.80.34.24:8123', 'http://100.80.34.24:8123'], 'candidates: typed address then its http twin');
  const seen = [];
  const fx = async (url) => { seen.push(url); if (url === 'http://homeassistant.local:8123/manifest.json') return {status: 200, ok: true, json: async () => ({name: 'Home Assistant'})}; throw new Error('x'); };
  eq(await H.discover(H.candidates('', []), fx, 100), 'http://homeassistant.local:8123', 'first answering candidate wins');
  ok(seen[0].indexOf('http://homeassistant:8123') === 0, 'tried in order');
  eq(await H.discover(['http://homeassistant:8123'], async () => { throw new Error('x'); }, 100), '', 'none answers = empty (the address field shows)');
  {  // 11.5.0: the app relay's own error answer is "no answer", not "answered, not Home Assistant"
    const lg = [], rf = async () => ({ok: false, status: 502, clone() { return this; }, json: async () => ({error: 'upstream'})});
    eq(await H.discover(['http://x.tail1.ts.net:8123'], rf, 100, lg), '', 'relay upstream error = not found');
    eq(lg.map((x) => x.r), ['net'], 'relay upstream error is logged as no answer');
  }
  // 11.4.4: the PC server's /ha/find answer goes right after the remembered address, MagicDNS name before the IP
  {
    const PC = 'https://pc.tail1234.ts.net', calls = [];
    const pcAns = {found: [{url_dns: 'http://box.tail1234.ts.net:8123', url_ip: 'http://100.70.0.7:8123', host: 'box'}], at: 1};
    const pf = async (url, opt) => { calls.push([url, opt]); if (url === PC + '/ha/find') return {ok: true, status: 200, json: async () => pcAns}; throw new TypeError('x'); };
    const found = await H.pcFind([{url: PC, token: 'T'.repeat(30)}], pf, '');
    eq(found, ['http://box.tail1234.ts.net:8123', 'http://100.70.0.7:8123'], 'pcFind: dns name then IP');
    eq(calls[0][1].headers['X-TN-Token'], 'T'.repeat(30), 'pcFind sends the server token');
    const c = H.candidates(B, [PC], found);
    eq(c.slice(0, 3), [B, 'http://box.tail1234.ts.net:8123', 'http://100.70.0.7:8123'], 'remembered, then the PC answer, then the rest');
    ok(c.indexOf('https://homeassistant.tail1234.ts.net') > 2, 'old guesses kept after');
    // direct call blocked (CORS / ATS) -> through the app relay
    const rc = [];
    const rf = async (url, opt) => { rc.push(url); if (url === 'https://relay.example/p' && opt.headers['X-TN-Target'] === PC + '/ha/find') return {ok: true, json: async () => pcAns}; throw new TypeError('x'); };
    eq((await H.pcFind([{url: PC, token: ''}], rf, 'https://relay.example')).length, 2, 'pcFind falls back to the relay');
    eq(await H.pcFind([{url: PC}], async () => { throw new TypeError('x'); }, ''), [], 'pcFind: no server = empty');
    // the log of what was tried: net vs answered-but-not-HA
    const log = [];
    const lf = async (u) => { if (u.indexOf('100.70.0.7') > 0) return {ok: true, status: 200, json: async () => ({name: 'Home Assistant'})}; if (u.indexOf('box.') > 0) throw new TypeError('ats'); return {ok: false, status: 404, json: async () => ({})}; };
    eq(await H.discover(['http://homeassistant:8123', 'http://box.tail1234.ts.net:8123', 'http://100.70.0.7:8123'], H.transport(lf, ''), 100, log), 'http://100.70.0.7:8123', 'IP answers when the name is blocked');
    eq(log.map((x) => x.r), ['no', 'net', 'ok'], 'tried log: no / net / ok');
  }
  ok(H.homeHost('100.64.0.1') && H.homeHost('192.168.1.2') && H.homeHost('homeassistant') && H.homeHost('a.b.ts.net') && !H.homeHost('8.8.8.8') && !H.homeHost('example.com'), 'home addresses');
  ok(/auth_callback=1&code=C9&state=/.test(H.uiUrl(B, 'C9')) && H.uiUrl(B, '') === B + '/', 'interface address');
  // the Smart home entry in every menu bar
  ok(SC.RAIL.some((it) => it && it[0] === 'ha'), 'TV / desktop rail has Smart home');
  ok(SC.TABS.some((it) => it && it[0] === 'ha'), 'phone tab bar has Smart home');
  const v10 = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'v10.js'), 'utf8');
  ok(/const NAV = \[[^\]]*\['ha', 'smarthome'\]/.test(v10.replace(/\]\, \[/g, '],[')) || /\['ha', 'smarthome'\], \['menu', 'more'\]\];/.test(v10), 'V10 bar has Smart home');
  ok(/id="i-smarthome"/.test(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'index.html'), 'utf8')), 'smart home icon exists');
  const ha = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'ha.js'), 'utf8');
  for (const k of ['ha_user', 'ha_pass', 'ha_mfa', 'ha_e_login', 'ha_e_code', 'ha_notfound', 'ha_openui', 'ha_adv']) {
    const m = new RegExp(k + ": \\['([^']+)', '([^']+)', '([^']+)'\\]").exec(ha);
    ok(m && m[1] && m[2] && m[3], 'he/en/ru text ' + k);
  }
  ok(!/S\.set\('ha_pass/.test(ha) && !/S\.set\([^)]*pass\)/.test(ha), 'the password is never stored');
  if (bad.length) { bad.forEach((b) => console.log('FAIL ' + b)); console.log('t_ha_login: ' + bad.length + ' problems of ' + n); process.exit(1); }
  console.log('t_ha_login OK (' + n + ' checks)');
})();
