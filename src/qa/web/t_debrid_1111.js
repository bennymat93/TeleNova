'use strict';
// node src/qa/web/t_debrid_1111.js - 11.11.0 (QA round 9): Real-Debrid / TorBox / torrent fixes.
//  - rdv.js drop(): a torrent Real-Debrid no longer has (404 / unknown id) leaves the ledger (was: one DELETE every sweep)
//  - rd.js search(): the account list is kept per token (another account / a sign-out did not show the old library)
//  - rd.js settingsPanel(): after Cancel a new "Sign in with a code" press shows its code; the wait's listener goes on errors
//  - rd.js sources(): no Torrentio request with an empty key after Real-Debrid refused the token renewal
//  - torbox.js searchPath(): season 0 (specials) is asked as season 0
//  - p2p.js: the WebTorrent file is loaded with its Subresource Integrity
// Fakes only: nothing leaves the machine.
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const tick = () => new Promise((r) => setTimeout(r, 5));

// a tiny element: innerHTML makes the children named by id="..." (each one a persistent object)
function makeEl(doc) {
  const kids = {};
  const e = {
    kids, listeners: 0,
    set innerHTML(h) { this._h = String(h); Object.keys(kids).forEach((k) => delete kids[k]); String(h).replace(/id="([a-z_0-9]+)"/g, (m, id) => { kids[id] = makeEl(doc); return m; }); },
    get innerHTML() { return this._h || ''; },
    textContent: '', isConnected: true,
    querySelector(sel) { const m = /^#([a-z_0-9]+)$/.exec(sel); if (m) return kids[m[1]] || Object.keys(kids).map((k) => kids[k].querySelector(sel)).filter(Boolean)[0] || null; return sel === 'a.btn' ? makeEl(doc) : null; },
    appendChild() {}, addEventListener() {}, click() { if (this.onclick) return this.onclick({target: this}); return undefined; },
  };
  return e;
}

(async () => {
  // ---------------------------------------------------------------- rdv.js: delete of an id that is gone
  {
    const V = require(path.join(WEB, 'rdv.js'));
    let clock = 1e6;
    const store = {}, log = [];
    const api = async (p, o) => {
      log.push((o.method || 'GET') + ' ' + p); clock += 10;
      if (p.indexOf('/torrents?') === 0) return [];
      if (p === '/torrents/addMagnet') return {id: 'T9'};
      if (/info/.test(p)) return {status: 'waiting_files_selection', files: [{id: 1, path: '/a.mkv', bytes: 2e9}], links: []};
      if (/selectFiles/.test(p)) return {};
      if (/delete/.test(p)) throw {status: 404, rdCode: 7};
      throw {status: 404};
    };
    const eng = V.create({api, now: () => clock, sleep: async (ms) => { clock += ms; }, load: (k, d) => store[k] || d, save: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }});
    const r = await eng.check({hash: 'd'.repeat(40), status: 'rd'}, {wantUrl: true, press: true});
    await tick();
    eq(r.v, 'notcached', 'rdv: the uncached torrent is answered');
    eq(Object.keys(store.rdv_added || {}), [], 'rdv: a delete answered 404 / unknown id leaves the ledger');
    clock += 3 * 3600000;
    await eng.sweep(); await tick();
    eq(log.filter((l) => /^DELETE/.test(l)).length, 1, 'rdv: no DELETE again at the next sweep');
  }

  // ---------------------------------------------------------------- torbox.js: season 0
  {
    const T = require(path.join(WEB, 'torbox.js'));
    ok(/&season=0&episode=3$/.test(T.searchPath({type: 'tv', imdb: 'tt0944947', season: 0, episode: 3})), 'torbox: season 0 stays 0');
    ok(/&season=1&episode=3$/.test(T.searchPath({type: 'tv', imdb: 'tt0944947', season: null, episode: 3})), 'torbox: no season = 1, as before');
    ok(/&season=2&episode=1$/.test(T.searchPath({type: 'tv', imdb: 'tt0944947', season: '2', episode: 1})), 'torbox: a season as text');
  }

  // ---------------------------------------------------------------- rd.js in a page-like box
  {
    const store = {}, providers = {}, calls = [];
    let docListeners = 0, startN = 0, wakeUp = null;
    const wakes = [];
    const doc = {hidden: false, body: {contains: () => true}, head: {append() {}}, getElementById: () => null, createElement: () => makeEl(),
      addEventListener: (k, fn) => { if (k === 'visibilitychange') { docListeners++; wakeUp = fn; wakes.push(fn); } }, removeEventListener: (k) => { if (k === 'visibilitychange') docListeners--; }};
    let pollMode = 'wait', listFor = {};
    const res = (x, s) => ({ok: !s || s < 400, status: s || 200, headers: {get: () => null}, json: async () => x});
    const helper = {has: () => true, fetch: async (u) => {
      u = String(u); calls.push(u.replace(/^https:\/\/[^/]+/, ''));
      if (/device\/code/.test(u)) { startN++; return res({device_code: 'DC' + startN, user_code: 'CODE' + startN, interval: 0.01, expires_in: 600}); }
      if (/device\/credentials/.test(u)) { if (pollMode === 'helper') throw Object.assign(new Error('h'), {code: 'needs_helper'}); return res({error: 'pending'}, 403); }
      if (/\/torrents\?/.test(u)) return res(listFor[store.rd_token] || []);
      if (/\/downloads\?/.test(u)) return res([]);
      if (/torrentio/.test(u)) return res({streams: []});
      if (/oauth\/v2\/token/.test(u)) return res({error: 'bad_refresh'}, 400);
      return res({}, 404);
    }};
    const box = {TN: {i18n: {add() {}}, t: (k, a) => k + (a != null ? ':' + a : ''), esc: String, get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; }, drop: (k) => { delete store[k]; },
      registerProvider: (nm, impl) => { providers[nm] = impl; }, loadScript: async () => null, emit() {}, toast() {}, load: async () => null,
      provider: async (nm) => (nm === 'sources' ? {streamId: () => 'tt0133093', parseStream: (s) => s} : providers[nm])},
    TNHelper: helper, document: doc, navigator: {}, URLSearchParams, setTimeout, clearTimeout, setInterval: () => 0, Promise, console, Date, Math, JSON, Object, Array, String, Number, RegExp, Error, Set, Map};
    box.self = box;
    vm.createContext(box);
    vm.runInContext(fs.readFileSync(path.join(WEB, 'rd.js'), 'utf8'), box, {filename: 'rd.js'});
    const R = providers.rd;
    // the own library, per account
    const A = 'A'.repeat(30), B = 'B'.repeat(30);
    listFor = {[A]: [{id: '1', filename: 'Matrix.1999.mkv', status: 'downloaded', bytes: 5, links: []}], [B]: [{id: '2', filename: 'Other.Matrix.Film.mkv', status: 'downloaded', bytes: 5, links: []}]};
    R.setToken(A);
    const a = await R.search('matrix');
    R.setToken(B);
    const b = await R.search('matrix');
    eq(JSON.stringify([a.map((x) => x.id), b.map((x) => x.id)]), JSON.stringify([['1'], ['2']]), 'rd: another account answers with its own library, not the cached one');
    // a refused renewal signs out: Torrentio is not asked with an empty key
    store.rd_auth = {cid: 'c', sec: 's', refresh: 'r', exp: Date.now() + 1000};
    calls.length = 0;
    let code = '';
    try { await R.sources({type: 'movie'}); } catch (e) { code = e.code; }
    eq(code, 'SKIP_RD_NO_TOKEN', 'rd: refused renewal -> the source says why');
    ok(!calls.some((u) => /realdebrid=/.test(u)), 'rd: no Torrentio request with an empty key');
    // the code sign-in: Cancel, then a new press shows its code
    R.setToken('');
    const el = makeEl();
    R.settingsPanel(el);
    el.kids.rd_dev.onclick();
    for (let i = 0; i < 20 && !/CODE1/.test(el.kids.rd_devbox.innerHTML); i++) await tick();
    ok(/CODE1/.test(el.kids.rd_devbox.innerHTML), 'rd: the first press shows its code');
    el.kids.rd_devbox.kids.rd_cx.onclick();
    await tick(); await tick();
    el.kids.rd_dev.onclick();
    for (let i = 0; i < 20 && !/CODE2/.test(el.kids.rd_devbox.innerHTML); i++) await tick();
    ok(/CODE2/.test(el.kids.rd_devbox.innerHTML), 'rd: after Cancel a new press shows its code (was "..." for ever)');
    // the helper goes away during the wait: the error is shown and the page listener is removed
    pollMode = 'helper';
    if (wakeUp) wakeUp();                                       // back from the Real-Debrid tab: asked at once (the wait is 3 s)
    for (let i = 0; i < 40 && !/rd_nohelper/.test(el.kids.rd_devbox.innerHTML); i++) await tick();
    ok(/rd_nohelper/.test(el.kids.rd_devbox.innerHTML), 'rd: needs_helper during the wait is said');
    R.settingsPanel(el);                                        // a redraw ends any wait still running
    wakes.forEach((f) => f());                                  // the page is seen again: every wait looks at once
    for (let i = 0; i < 10; i++) await tick();
    eq(docListeners, 0, 'rd: no visibilitychange listener left behind');
  }

  // ---------------------------------------------------------------- p2p.js: WebTorrent with its integrity
  {
    const got = [];
    const box = {TN: {i18n: {add() {}}, t: (k) => k, esc: String, get: (k, d) => ({torrent_wt: true, torrent_engine: 'webtorrent'}[k] !== undefined ? {torrent_wt: true, torrent_engine: 'webtorrent'}[k] : d),
      put() {}, loadScript: (u, sri) => { got.push([u, sri]); return Promise.reject(new Error('offline')); }},
    TNTorrent: {DEFAULTS: {torrent_engine: 'auto', torrent_wt: false, torrserver_url: ''}}, Promise, setTimeout, clearTimeout};
    box.self = box;
    vm.createContext(box);
    vm.runInContext(fs.readFileSync(path.join(WEB, 'p2p.js'), 'utf8'), box, {filename: 'p2p.js'});
    const P = box.TNP2P;
    ok(/^sha384-[A-Za-z0-9+/]{64}$/.test(P.WT_SRI), 'p2p: a sha384 integrity is pinned');
    await P.device().engine.check({hash: 'e'.repeat(40)}).catch(() => null);
    eq(JSON.stringify(got), JSON.stringify([[P.WT_URL, P.WT_SRI]]), 'p2p: WebTorrent is loaded with its integrity');
  }
  console.log('t_debrid_1111 OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL t_debrid_1111:', e && e.stack || e); process.exit(1); });
