'use strict';
// node t_tg_retire_1114.js - 11.14.0 (owner's decision "yes, so inactive connections do not pile up"): a fresh sign-in
// in the browser that replaces an older login of THIS browser (the stored "keep me connected" one, or this tab's own)
// logs that older login out at Telegram (auth.LogOut on the old login's own connection, a few seconds later, in the
// background). Never another device's, never auth.ResetAuthorizations; a failing / hanging logout never touches the new
// sign-in. web/tg.js with a fake GramJS client and fake timers (the harness of t_tglogin.js) - no network.
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'tg.js'), 'utf8');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const flush = async (k) => { for (let i = 0; i < (k || 30); i++) await new Promise((r) => setImmediate(r)); };
const never = () => new Promise(() => {});
const rpc = (m) => Object.assign(new Error(m), {errorMessage: m});

function memStore() {
  const m = new Map();
  return {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), _m: m};
}

// one fresh module per case. plan: {connect(c), invoke(c, req), getMe(c), cycle()} - each returns a promise
function boot(plan, opt) {
  opt = opt || {};
  let clock = 1798761600000;
  const timers = [];
  let tid = 0;
  const setT = (f, ms) => { const id = ++tid; timers.push({id, at: clock + Math.max(0, ms || 0), f}); return id; };
  const clrT = (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); };
  const setI = (f, ms) => { const id = ++tid; const rep = () => { timers.push({id, at: clock + ms, f: () => { rep(); f(); }}); }; rep(); return id; };
  class FDate extends Date { static now() { return clock; } }
  const docL = {}, winL = {};
  const document = {hidden: false, activeElement: null,
    addEventListener: (t, f) => (docL[t] = docL[t] || []).push(f),
    removeEventListener: (t, f) => { docL[t] = (docL[t] || []).filter((x) => x !== f); }};
  const made = [];
  const R = (name) => class { constructor(a) { Object.assign(this, a || {}); this.className = name; } };
  const Api = {updates: {GetState: R('updates.GetState')}, CodeSettings: R('CodeSettings'), Ping: R('Ping'),
    auth: {SendCode: R('auth.SendCode'), ResendCode: R('auth.ResendCode'), SignIn: R('auth.SignIn'), LogOut: R('auth.LogOut'),
      ExportLoginToken: R('auth.ExportLoginToken'), ImportLoginToken: R('auth.ImportLoginToken'), AcceptLoginToken: R('auth.AcceptLoginToken'),
      LoginTokenSuccess: R('auth.LoginTokenSuccess'), LoginToken: R('auth.LoginToken'), LoginTokenMigrateTo: R('auth.LoginTokenMigrateTo'),
      SentCodeSuccess: R('auth.SentCodeSuccess'), AuthorizationSignUpRequired: R('auth.AuthorizationSignUpRequired')}};
  class Client {
    constructor(sess, id, hash, o) { this.sess = sess.s; this.opts = o; this.connected = false; this.handlers = []; this.calls = []; this.nConnect = 0; made.push(this); }
    setLogLevel() {}
    connect() { this.nConnect++; return plan.connect ? plan.connect(this) : (this.connected = true, Promise.resolve(true)); }
    invoke(req) { this.calls.push(req.className); return plan.invoke ? plan.invoke(this, req) : Promise.resolve({}); }
    getMe() { return plan.getMe ? plan.getMe(this) : Promise.resolve({id: 42, firstName: 'Test'}); }
    destroy() { this.connected = false; this.destroyed = true; return Promise.resolve(); }
    disconnect() { this.connected = false; return Promise.resolve(); }
    addEventHandler(f) { this.handlers.push(f); }
    removeEventHandler(f) { this.handlers = this.handlers.filter((x) => x !== f); }
    signInWithPassword() { this.pw = true; return plan.password ? plan.password(this) : Promise.resolve({}); }
    _switchDC(dc) { this.dc = dc; return Promise.resolve(); }
  }
  Client.prototype.session = null;
  const GramJS = {TelegramClient: function (s, id, h, o) { const c = new Client(s, id, h, o); c.session = {save: () => 'SESSION-' + made.length, setDC: (id, host) => { c.dcSet = id; c.hostSet = host; }}; return c; },
    sessions: {StringSession: function (s) { this.s = s; }}, Api, Buffer, events: {Raw: function () {}}, network: {}};
  const kv = new Map(Object.entries(opt.kv || {}));
  const box = {
    GramJS, Sealed: {cloudKey: (id) => 'k' + id}, fflate: {}, qrcode: function () {},
    document, navigator: {onLine: true}, location: opt.location || {protocol: 'https:', hostname: 'example.test', hash: ''},
    sessionStorage: opt.ss || memStore(), localStorage: opt.ls || memStore(),
    setTimeout: setT, clearTimeout: clrT, setInterval: setI, clearInterval: clrT, Date: FDate,
    addEventListener: (t, f) => (winL[t] = winL[t] || []).push(f), removeEventListener: (t, f) => { winL[t] = (winL[t] || []).filter((x) => x !== f); },
    fetch: opt.fetch || (() => Promise.reject(new Error('no network in tests'))), crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, BigInt, WebSocket: opt.ws, AbortController,
    console, Promise, Error, Object, JSON, Number, String, Array, Uint8Array, Map, Math, Boolean, RegExp,
  };
  box.globalThis = box;
  vm.createContext(box);
  vm.runInContext(src, box);
  const TG = box.TG;
  const cycles = {n: 0};
  const A = {get: (k, d) => (kv.has(k) ? kv.get(k) : d), put: (k, v) => kv.set(k, v), drop: (k) => kv.delete(k),
    X: (k) => k, fmt: (k, a) => k + ':' + a, version: 'test', loadScript: () => Promise.resolve(), onSettings() {}, onSynced() {},
    store: {onChange() {}, users: () => [], data: () => ({})}, button: () => ({}),
    WS: {cycle: () => { cycles.n++; return plan.cycle ? plan.cycle() : Promise.resolve({state: 'ok', users: 0, data: []}); }, TAG: '#t', noteOf: () => null}};
  TG.init(A);
  async function advance(ms) {
    const end = clock + ms;
    for (;;) {
      await flush();
      timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const t = timers[0];
      if (!t || t.at > end) break;
      timers.shift();
      clock = t.at;
      try { t.f(); } catch (e) { /* a timer of the module */ }
    }
    clock = end;
    await flush();
  }
  const fire = (t, ev) => { for (const f of (docL[t] || []).slice()) f(ev); };
  const fireWin = (t, ev) => { for (const f of (winL[t] || []).slice()) f(ev); };
  return {TG, A, kv, made, advance, box, document, fire, fireWin, cycles, now: () => clock};
}
const API = {tg_api: {id: '12345', hash: '0123456789abcdef0123456789abcdef'}};
const SIGNED = Object.assign({tg_session: 'OLD-SESSION'}, API);

const SENT = {className: 'auth.SentCode', phoneCodeHash: 'H', type: {className: 'auth.SentCodeTypeApp', length: 5}};
const invokeWith = (more) => (c, r) => (r.className === 'auth.SendCode' ? Promise.resolve(SENT) : more ? more(c, r) : Promise.resolve({}));
async function phoneLogin(b, keep) {
  b.TG.login('phone', keep);
  await b.advance(10);
  b.TG.answer('0541234567');
  await b.advance(10);
  b.TG.answer('12345');
  await b.advance(10);
}
const olds = (b, s) => b.made.filter((c) => c.sess === s);
const allCalls = (b) => [].concat(...b.made.map((c) => c.calls));

(async () => {
  // ---- 1. not kept, a kept older login stored: the old one is logged out at Telegram on its own connection
  {
    const b = boot({invoke: invokeWith()}, {kv: SIGNED});
    await phoneLogin(b, false);
    const neu = b.made[b.made.length - 1];
    ok(b.TG.state() === 'on' && !b.kv.has('tg_session'), 'the new sign-in is on, the old stored login is gone from storage');
    ok(olds(b, 'OLD-SESSION').length === 0, 'the logout waits a few seconds (the new login goes first)');
    await b.advance(6000);
    const o = olds(b, 'OLD-SESSION');
    ok(o.length === 1, 'one connection is made with the OLD login (' + o.length + ')');
    ok(o[0] && o[0].calls.indexOf('auth.LogOut') >= 0 && o[0].destroyed, 'auth.LogOut on the old login\'s own connection, which is then destroyed');
    ok(neu.calls.indexOf('auth.LogOut') < 0 && !neu.destroyed && b.TG.state() === 'on', 'the new login is not logged out, not closed, still on');
    ok(allCalls(b).every((x) => !/ResetAuthorizations/.test(x)), 'never auth.ResetAuthorizations');
    await b.advance(60000);
    ok(olds(b, 'OLD-SESSION').length === 1, 'once only');
  }
  // ---- 2. kept: the new login replaces the stored one; the old one is logged out too
  {
    const b = boot({invoke: invokeWith()}, {kv: SIGNED});
    await phoneLogin(b, true);
    await b.advance(6000);
    const o = olds(b, 'OLD-SESSION');
    ok(b.TG.state() === 'on' && /^SESSION-/.test(String(b.kv.get('tg_session'))), 'kept: the new login is stored');
    ok(o.length === 1 && o[0].calls.indexOf('auth.LogOut') >= 0 && o[0].destroyed, 'kept: the replaced stored login is logged out at Telegram');
  }
  // ---- 3. nothing stored before: no extra connection, no logout
  {
    const b = boot({invoke: invokeWith()}, {kv: API});
    await phoneLogin(b, false);
    await b.advance(6000);
    ok(b.TG.state() === 'on' && b.made.length === 1 && allCalls(b).indexOf('auth.LogOut') < 0, 'no older login: nothing is logged out');
  }
  // ---- 4. a resume of the stored login is not a new sign-in: nothing is logged out
  {
    const b = boot({}, {kv: SIGNED});
    await b.TG.resume();
    await b.advance(6000);
    ok(b.TG.state() === 'on' && allCalls(b).indexOf('auth.LogOut') < 0, 'a resume logs nothing out ' + JSON.stringify(allCalls(b)));
  }
  // ---- 5. the old logout fails (Telegram refuses / the old key is already dead): the new sign-in is untouched
  {
    const b = boot({invoke: invokeWith((c, r) => (r.className === 'auth.LogOut' ? Promise.reject(rpc('AUTH_KEY_UNREGISTERED')) : Promise.resolve({})))}, {kv: SIGNED});
    await phoneLogin(b, true);
    const stored = b.kv.get('tg_session');
    await b.advance(6000);
    const o = olds(b, 'OLD-SESSION');
    ok(o.length === 1 && o[0].destroyed, 'a refused logout: the old connection is still destroyed');
    ok(b.TG.state() === 'on' && b.kv.get('tg_session') === stored && !b.TG.error(), 'a refused logout: the new login stays on and stored, no error shown');
  }
  // ---- 6. the old login's connection never answers: given up, destroyed; the new sign-in is untouched
  {
    const b = boot({invoke: invokeWith(), connect: (c) => (c.sess === 'OLD-SESSION' ? never() : (c.connected = true, Promise.resolve(true)))}, {kv: SIGNED});
    await phoneLogin(b, false);
    await b.advance(6000);
    ok(b.TG.state() === 'on', 'a hanging old connection does not hold the new sign-in');
    await b.advance(40000);
    const o = olds(b, 'OLD-SESSION');
    ok(o.length === 1 && o[0].destroyed && o[0].calls.indexOf('auth.LogOut') < 0, 'a hanging old connection is given up and destroyed');
    ok(b.TG.state() === 'on' && !b.made[0].destroyed, 'the new login stays on');
  }
  // ---- 7. this tab's own login (not kept) that went offline, replaced by a new sign-in in the same tab: logged out too
  {
    let down = false;
    const b = boot({invoke: invokeWith(), connect: (c) => (down ? Promise.resolve(false) : (c.connected = true, Promise.resolve(true)))}, {kv: API});
    await phoneLogin(b, false);
    const first = b.made[0].session.save();   // (the fake's name of the first login: SESSION-1)
    down = true;
    b.made[0].connected = false;
    await b.TG.reconnect().catch(() => {});
    await b.advance(100);
    ok(b.TG.state() === 'offline', 'the tab\'s login went offline (' + b.TG.state() + ')');
    down = false;
    const n0 = b.made.length;
    await phoneLogin(b, false);
    await b.advance(6000);
    const o = b.made.slice(n0).filter((c) => c.sess === first);
    ok(b.TG.state() === 'on' && o.length === 1 && o[0].calls.indexOf('auth.LogOut') >= 0 && o[0].destroyed, 'a not-kept login of this tab, replaced by a new sign-in: logged out on its own connection');
  }
  // ---- 8. the source: auth.ResetAuthorizations is never used
  ok(!/ResetAuthorizations/.test(src), 'tg.js never calls auth.ResetAuthorizations');
  console.log(fails ? 't_tg_retire_1114 FAILED ' + fails + ' of ' + n : 't_tg_retire_1114 OK (' + n + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack); process.exit(1); });
