'use strict';
// 11.6.0: web/ha.js page code (the #/ha page, the sign-in form) in plain node with a tiny stand-in DOM:
// "Open Home Assistant" probes the saved address in the apps (dead address = message + "Open anyway", nothing opened;
// the http/https twin that answers is kept), the plain web opens at once (no await: pop-up blockers), OK on a tile's
// pin pins (does not toggle the device), an expired sign-in stops polling and offers the sign-in, the plain web's
// "Open Home Assistant" button shows after a failed search, the MFA module list from Home Assistant's real shape,
// and the relay's own redirect answer is not taken for Home Assistant.      node src/qa/web/t_ha_page.js
const path = require('path'), fs = require('fs'), vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'ha.js'), 'utf8');
const H = require(path.join(__dirname, '..', '..', '..', 'web', 'ha.js'));
let n = 0; const bad = [];
const ok = (c, m) => { n++; if (!c) bad.push(m); };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b));
const tick = (ms) => new Promise((r) => setTimeout(r, ms || 0));

// ---- a very small DOM
function makeDoc() {
  const doc = {activeElement: null, hidden: false};
  class El {
    constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.parentNode = null; this.attrs = {}; this._text = ''; this.className = '';
      this.style = {setProperty() {}}; this.hidden = false; this.disabled = false; this.value = ''; }
    get classList() { const me = this; return {contains: (c) => me.className.split(/\s+/).indexOf(c) >= 0, add: (c) => { me.className += ' ' + c; }, remove() {}}; }
    set textContent(v) { this.children.forEach((c) => { c.parentNode = null; }); this.children = []; this._text = String(v); }
    get textContent() { return this._text + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
    set innerHTML(v) { this.textContent = ''; this._html = String(v); }
    get innerHTML() { return this._html || ''; }
    get firstChild() { return this.children[0] || null; }
    get nextSibling() { const p = this.parentNode; if (!p) return null; return p.children[p.children.indexOf(this) + 1] || null; }
    get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === doc.body; }
    append(...xs) { for (const x of xs) { if (typeof x === 'string') { this.children.push(x); continue; } if (x.parentNode) x.remove(); x.parentNode = this; this.children.push(x); } }
    after(x) { const p = this.parentNode; if (x.parentNode) x.remove(); x.parentNode = p; p.children.splice(p.children.indexOf(this) + 1, 0, x); }
    remove() { const p = this.parentNode; if (p) { p.children.splice(p.children.indexOf(this), 1); this.parentNode = null; } }
    setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; } removeAttribute(k) { delete this.attrs[k]; }
    focus() { doc.activeElement = this; }
    contains(x) { while (x) { if (x === this) return true; x = x.parentNode; } return false; }
    closest(sel) { let x = this; while (x && x.matches) { if (x.matches(sel)) return x; x = x.parentNode; } return null; }
    matches(sel) {
      let m = /^\[data-key(?:="([^"]*)")?\]$/.exec(sel); if (m) return this.getAttribute('data-key') != null && (m[1] == null || this.getAttribute('data-key') === m[1]);
      m = /^\.([\w-]+)$/.exec(sel); if (m) return this.classList.contains(m[1]);
      return false;
    }
    all() { const out = []; const walk = (e) => { for (const c of e.children) if (typeof c !== 'string') { out.push(c); walk(c); } }; walk(this); return out; }
    querySelector(sel) { return this.all().find((e) => e.matches(sel)) || null; }
    querySelectorAll(sel) { return this.all().filter((e) => e.matches(sel)); }
  }
  doc.createElement = (t) => new El(t);
  doc.body = new El('body'); doc.head = new El('head');
  doc.getElementById = (id) => doc.head.all().find((e) => e.id === id) || null;
  doc.findText = (txt) => doc.body.all().find((e) => e.tagName === 'BUTTON' && e.textContent === txt) || null;
  return doc;
}

const EN = {};
{ const re = /(ha_\w+): \[('(?:[^'\\]|\\.)*'), ('(?:[^'\\]|\\.)*')/g; let m; while ((m = re.exec(SRC))) EN[m[1]] = eval(m[3]); }

// a page world: settings, TN, shell; fetchFn answers the relay / direct fetches
function world(o) {
  const doc = makeDoc(), set = Object.assign({}, o.settings || {}), opened = [], intervals = [], went = [];
  const view = doc.createElement('main'); doc.body.append(view);
  const TN = {
    i18n: {add() {}}, t: (k, a) => String(EN[k] == null ? k : EN[k]).replace('%s', a == null ? '' : a),
    settings: {get: (k, d) => (k in set ? set[k] : d), set: (k, v) => { set[k] = v; }},
    registerPage: (k, f) => { TN.pages[k] = f; }, pages: {}, page() {}, view: () => { view.textContent = ''; return view; },
    button: (cls, txt, fn) => { const b = doc.createElement('button'); b.className = cls; b.textContent = txt; b.onclick = fn; return b; },
    go: (h) => went.push(h), toast() {},
  };
  const sb = {TN, document: doc, console, URL, AbortController, setTimeout, clearTimeout, location: {hostname: 'bennymat93.github.io', href: ''},
    setInterval: (f, ms) => { const id = setInterval(f, ms); intervals.push(id); return id; }, clearInterval: (id) => { clearInterval(id); intervals.splice(intervals.indexOf(id) >>> 0, 1); },
    fetch: o.fetch, btoa: (s) => Buffer.from(s, 'binary').toString('base64')};
  sb.self = sb;
  if (o.app) sb.TeleNovaNative = {helper: 'https://helper.telenova.invalid', official: (x) => opened.push(x.url)};
  sb.open = (u) => { opened.push(u); return null; };
  vm.createContext(sb);
  vm.runInContext(SRC, sb);
  const ctx = {current: () => true};
  return {doc, set, opened, intervals, went, TN, sb, view, render: (arg) => TN.pages.ha(arg, ctx), ctx};
}
const res = (status, body, hd) => ({status, ok: status >= 200 && status < 300, headers: {get: (k) => (hd || {})[k.toLowerCase()] || null}, json: async () => body, clone() { return this; }});
const SIGNED = {ha_url: 'http://100.80.34.24:8123', ha_refresh_token: 'R'.repeat(40), ha_access_token: 'A'.repeat(40), ha_access_exp: String(Date.now() + 3600e3)};
const STATES = [{entity_id: 'light.k', state: 'on', attributes: {friendly_name: 'Kitchen'}}];
// a home where Home Assistant answers only at `up` (relay or direct); everything else = relay "upstream" error
function home(up, extra) {
  const calls = [];
  const f = async (url, opt) => {
    const tgt = (opt && opt.headers && opt.headers['X-TN-Target']) || url;
    calls.push(tgt);
    if (extra) { const r = extra(tgt, opt); if (r) return r; }
    if (up && tgt.indexOf(up + '/') === 0) {
      const p = tgt.slice(up.length);
      if (p === '/manifest.json') return res(200, {name: 'Home Assistant'});
      if (p === '/api/states') return res(200, STATES);
      if (p === '/api/') return res(401, {});
      return res(200, {});
    }
    return res(502, {error: 'upstream'});
  };
  return {f, calls};
}

(async () => {
  // core: Home Assistant's real select_mfa_module shape is a list of [id, label]
  eq(H.mfaModules([{type: 'select', options: [['totp', 'Authenticator app'], ['notify', 'Notify']], name: 'multi_factor_auth_module'}]), ['totp', 'notify'], 'mfa modules from [[id, label]]');
  eq(H.mfaModules([{options: {totp: 'Authenticator app'}}]), ['totp'], 'mfa modules from an object');
  eq(H.mfaModules(null), [], 'mfa modules: none');
  {  // the whole flow through a select step sends the module id, not "0"
    const bodies = [];
    const f = async (url, opt) => {
      if (opt && opt.body) bodies.push(String(opt.body));
      if (url.endsWith('/auth/login_flow')) return res(200, {type: 'form', flow_id: 'F', step_id: 'init'});
      const b = JSON.parse(opt.body);
      if (b.password) return res(200, {type: 'form', flow_id: 'F', step_id: 'select_mfa_module', data_schema: [{type: 'select', options: [['totp', 'Authenticator app']], name: 'multi_factor_auth_module'}]});
      if (b.multi_factor_auth_module) return res(200, b.multi_factor_auth_module === 'totp' ? {type: 'form', flow_id: 'F', step_id: 'mfa'} : {type: 'abort', reason: 'unknown'});
      return res(404, {});
    };
    eq(await H.login('http://100.80.34.24:8123', 'me', 'pw', H.transport(f, '')), {mfa: 'F'}, 'select step -> mfa step with the real module id');
  }
  {  // the relay reports an upstream redirect with 200 + x-tn-status: not Home Assistant
    const f = async () => res(200, {redirect: 'https://x.local/'}, {'x-tn-status': '301'});
    const lg = [];
    eq(await H.probe('http://x.local', H.transport(f, 'https://relay.invalid'), 100, lg), false, 'a redirect through the relay is not Home Assistant');
    eq(lg[0].r, 'no', 'a redirect is logged as answered, not Home Assistant');
    const r = await H.transport(f, 'https://relay.invalid')('http://x.local/api/', {});
    eq([r.status, r.ok], [301, false], 'transport: relay redirect -> status 301, not ok');
    const lg2 = [];
    await H.probe('http://y.local', H.transport(async () => res(504, {error: 'timeout'}), 'https://relay.invalid'), 100, lg2);
    eq(lg2[0].r, 'net', 'relay timeout (504) = no answer');
  }
  {  // the relay's own "not reached" answer is a network error in the API client and the sign-in, not "error 502" / "banned"
    const rf = H.transport(async () => res(502, {error: 'upstream'}), 'https://relay.invalid');
    let e = null; try { await H.client('http://100.80.34.24:8123', 'a'.repeat(40), null, {xf: rf}).states(); } catch (x) { e = x; }
    eq(e && e.code, 'network', 'client: relay 502 upstream = network');
    e = null; try { await H.login('http://100.80.34.24:8123', 'me', 'pw', H.transport(async () => res(403, {error: 'host'}), 'https://relay.invalid')); } catch (x) { e = x; }
    eq(e && e.code, 'network', 'login: relay 403 host = network, not banned');
    e = null; try { await H.renew('http://100.80.34.24:8123', 'R'.repeat(40), rf); } catch (x) { e = x; }
    eq(e && e.code, 'network', 'renew: relay 502 = network (the refresh token is kept)');
  }
  eq(await H.reach('https://100.80.34.24:8123', H.transport(home('http://100.80.34.24:8123').f, 'https://relay.invalid'), 500), 'http://100.80.34.24:8123', 'reach: the http twin answers');

  // 1. the field report: app, phone off the tailnet, saved address dead -> no in-app view, a message + Open anyway
  {
    const hm = home('');
    const W = world({app: true, settings: SIGNED, fetch: hm.f});
    await W.render('');
    await tick(20);
    const openB = W.doc.findText(EN.ha_openui);
    ok(!!openB, 'page has Open Home Assistant');
    ok(W.doc.body.textContent.indexOf(EN.ha_e_unreach.split('%s')[0]) >= 0, 'page: states failing in the app says "does not answer from this device"');
    ok(W.doc.body.textContent.indexOf(EN.ha_notfound) < 0, 'page: not the "type the address below" text');
    // 11.6.0 (design): the message is a visible banner and the header's connection line says not connected
    const note = W.doc.body.querySelector('.ha-note'), conn = W.doc.body.querySelector('.ha-conn');
    ok(note && !note.hidden && note.textContent.indexOf(EN.ha_e_unreach.split('%s')[0]) >= 0, 'page: the message shows as a banner');
    ok(conn && conn.className.indexOf('err') >= 0 && conn.textContent.indexOf(EN.ha_status_err) >= 0, 'page: the header says not connected');
    ok(!W.doc.body.querySelector('.ha-sk'), 'page: no loading skeleton left under the message');
    W.opened.length = 0;
    await openB.onclick();
    eq(W.opened, [], 'dead address: the Home Assistant view is not opened');
    const any = W.doc.findText(EN.ha_open_anyway);
    ok(!!any, 'dead address: "Open anyway" is offered');
    eq(W.doc.body.querySelectorAll('.ha-acts').length >= 1 && W.doc.body.all().filter((e) => e.tagName === 'BUTTON' && e.textContent === EN.ha_open_anyway).length, 1, 'one Open anyway button');
    any.onclick();
    await tick(5);
    eq(W.opened, ['http://100.80.34.24:8123/'], 'Open anyway opens it unchecked');
    W.intervals.slice().forEach((id) => W.sb.clearInterval(id));
  }
  // 2. app, address answers -> opens; https saved but http answers -> the http one is kept and opened
  {
    const hm = home('http://100.80.34.24:8123');
    const W = world({app: true, settings: Object.assign({}, SIGNED, {ha_url: 'https://100.80.34.24:8123'}), fetch: hm.f});
    await W.render('');
    await tick(20);
    W.opened.length = 0;
    await W.doc.findText(EN.ha_openui).onclick();
    eq(W.opened, ['http://100.80.34.24:8123/'], 'the answering http twin is opened');
    eq(W.set.ha_url, 'http://100.80.34.24:8123', 'and kept as the address');
    ok(!W.doc.findText(EN.ha_open_anyway), 'no Open anyway when it answers');
    W.intervals.slice().forEach((id) => W.sb.clearInterval(id));
  }
  // 3. plain web: opens at once within the tap (no probe, no await before window.open)
  {
    const hm = home('', (tgt) => (tgt.indexOf('/api/states') > 0 ? res(200, STATES) : null));
    const W = world({app: false, settings: SIGNED, fetch: hm.f});
    await W.render('');
    await tick(5);
    W.opened.length = 0;
    const before = hm.calls.length;
    const p = W.doc.findText(EN.ha_openui).onclick();
    eq(W.opened, ['http://100.80.34.24:8123/'], 'web: opened synchronously in the tap');
    eq(hm.calls.length, before, 'web: no probe');
    await p;
    W.intervals.slice().forEach((id) => W.sb.clearInterval(id));
  }
  // 4. OK on a tile's pin pins it and does not toggle the device; focus stays on the pin after the redraw
  {
    const hm = home('http://100.80.34.24:8123');
    const W = world({app: true, settings: SIGNED, fetch: hm.f});
    await W.render('');
    await tick(20);
    // 11.6.0: the pin sits beside the tile in the device's card (not inside it: the remote's arrows reach both)
    const tile = W.doc.body.querySelector('[data-key="ha:light.k"]'), pin = W.doc.body.querySelector('[data-key="ha:light.k:pin"]');
    let prevented = false;
    const ev = {key: 'Enter', target: pin, preventDefault() { prevented = true; }};
    tile.onkeydown(ev);                                     // the key bubbles from the pin to the tile
    ok(!prevented && !hm.calls.some((u) => /services/.test(u)), 'OK on the pin: no toggle, pin click not cancelled');
    tile.onkeydown({key: 'Enter', target: tile, preventDefault() {}});
    await tick(5);
    ok(hm.calls.some((u) => /\/api\/services\/light\/toggle$/.test(u)), 'OK on the tile itself toggles');
    pin.focus();
    pin.onclick({stopPropagation() {}});
    await tick(20);
    eq(W.set.ha_pins, 'light.k', 'pinned');
    const now = W.doc.activeElement;
    ok(now && now.classList.contains('ha-pin') && now.isConnected, 'focus is on the new pin after the redraw');
    W.intervals.slice().forEach((id) => W.sb.clearInterval(id));
  }
  // 5. the sign-in expired: polling stops, the sign-in is offered (the next tick used to say "not found")
  {
    const hm = home('http://100.80.34.24:8123', (tgt) => (/\/auth\/token$/.test(tgt) ? res(400, {error: 'invalid_grant'}) : null));
    const W = world({app: true, settings: Object.assign({}, SIGNED, {ha_access_exp: '0'}), fetch: hm.f});
    await W.render('');
    await tick(20);
    ok(W.doc.body.textContent.indexOf(EN.ha_e_expired) >= 0, 'expired: says so');
    eq(W.intervals.length, 0, 'expired: no polling timer left');
    ok(!!W.doc.findText(EN.ha_signin), 'expired: a Sign in button');
  }
  // 6. leaving the page: the page's own timer is cleared on its next tick
  {
    const hm = home('http://100.80.34.24:8123');
    const W = world({app: true, settings: SIGNED, fetch: hm.f});
    await W.render('');
    await tick(20);
    eq(W.intervals.length, 1, 'one polling timer while the page shows');
    const refresh = W.doc.findText(EN.ha_refresh);
    W.view.textContent = '';                                  // the router drew another page
    const before = hm.calls.length;
    await refresh.onclick();                                  // any later draw (tick, a late press) of the old page
    eq(W.intervals.length, 0, 'left the page: its timer is cleared');
    eq(hm.calls.length, before, 'left the page: nothing asked');
  }
  // 7. plain web sign-in: nothing found -> the "Open Home Assistant" button shows (msg.nextSibling was the Advanced box)
  {
    const W = world({app: false, settings: {}, fetch: async () => { throw new TypeError('Failed to fetch'); }});
    await W.render('setup');
    const form = W.doc.body.all().find((e) => e.tagName === 'FORM');
    const inputs = form.all().filter((e) => e.tagName === 'INPUT');
    inputs[0].value = 'me'; inputs[1].value = 'pw';
    W.doc.body.all().find((e) => e.tagName === 'DETAILS').all().find((e) => e.tagName === 'INPUT').value = 'http://100.80.34.24:8123';
    await form.onsubmit({preventDefault() {}});
    const b = W.doc.findText(EN.ha_openui);
    ok(!!b, 'web sign-in: Open Home Assistant offered after a failed search');
    ok(W.doc.body.textContent.indexOf(EN.ha_e_offnet) < 0, 'web sign-in: not the off-tailnet text (the browser cannot probe at all)');
    if (b) { b.onclick(); eq(W.opened, ['http://100.80.34.24:8123/'], 'web sign-in: the button opens the typed address'); }
  }
  // 8. app sign-in: the PC found it, this device reaches nothing -> off-tailnet text
  {
    const pc = 'https://pc.tail1234.ts.net';
    const f = async (url, opt) => {
      const tgt = (opt && opt.headers && opt.headers['X-TN-Target']) || url;
      if (tgt === pc + '/ha/find') return res(200, {found: [{url_ip: 'http://100.80.34.24:8123', url_dns: ''}]});
      return res(502, {error: 'upstream'});
    };
    const W = world({app: true, settings: {subs_server_url: pc}, fetch: f});
    await W.render('setup');
    const form = W.doc.body.all().find((e) => e.tagName === 'FORM');
    const inputs = form.all().filter((e) => e.tagName === 'INPUT');
    inputs[0].value = 'me'; inputs[1].value = 'pw';
    await form.onsubmit({preventDefault() {}});
    ok(W.doc.body.textContent.indexOf(EN.ha_e_offnet) >= 0, 'app sign-in: PC saw it, this device did not = off-tailnet text');
  }
  for (const k of ['ha_e_unreach', 'ha_open_anyway', 'ha_e_offnet']) {
    const m = new RegExp(k + ": \\['([^']+)', '([^']+)', '([^']+)'\\]").exec(SRC);
    ok(m && m[1] && m[2] && m[3], 'he/en/ru text ' + k);
  }
  if (bad.length) { bad.forEach((b) => console.log('FAIL ' + b)); console.log('t_ha_page: ' + bad.length + ' problems of ' + n); process.exit(1); }
  console.log('t_ha_page OK (' + n + ' checks)');
  process.exit(0);
})().catch((e) => { console.log('FAIL t_ha_page crashed: ' + (e && e.stack)); process.exit(1); });
