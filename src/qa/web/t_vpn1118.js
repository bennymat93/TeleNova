'use strict';
// node src/qa/web/t_vpn1118.js - 11.18.0: "play only through a VPN" (web/p2p.js): the app is asked, a page in a browser
// cannot know; no swarm contact without a VPN, and an open torrent stops when the VPN drops. Fake engine and app only.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m); n++; };
const tick = async (k) => { for (let i = 0; i < (k || 20); i++) await Promise.resolve(); await new Promise((r) => setImmediate(r)); };

function make(app) {
  const st = {torrent_p2p: true, torrent_notice_ok: 1, torrent_vpn_required: true}, toasts = [], calls = [], timers = [];
  let closed = 0;
  const G = {};
  const strings = {};
  const N = app ? {torrent: {v: 1, call: (o) => { calls.push(o.do);
    return Promise.resolve(o.do === 'meta' ? {files: [{name: 'Film.2024.mkv', size: 9e8}], peers: 3} : o.do === 'open' ? {url: 'http://127.0.0.1:1/x', size: 9e8} : o.do === 'stat' ? {ready: true, peers: 3} : o.do === 'close' ? (closed++, {}) : {v: 1}); }}} : null;
  if (app) N.vpn = () => (app.old ? Promise.reject(new Error('unknown op')) : Promise.resolve(app.vpn));
  const TN = {i18n: {add: (x) => Object.assign(strings, x.en)}, lang: () => 'en', get: (k, d) => (k in st ? st[k] : d), put: (k, v) => { st[k] = v; }, esc: String, toast: (s) => toasts.push(s), t: (k) => strings[k] || k, tr: (k) => strings[k] || k,
    settings: {get: (k, d) => (k in st ? st[k] : d), set: (k, v) => { st[k] = v; }}, registerProvider() {}, loadScript: () => Promise.resolve()};
  Object.assign(G, {TN, TNTorrent: require(path.join(WEB, 'torrent.js')), TeleNovaNative: N, location: {protocol: 'https:'}, console, Promise, AbortController, Set, Map, Date, Math, setTimeout, clearTimeout,
    setInterval: (f) => { timers.push(f); return timers.length; }, clearInterval: (i) => { if (i) timers[i - 1] = null; }});
  G.self = G; G.window = G;
  vm.createContext(G); vm.runInContext(fs.readFileSync(path.join(WEB, 'p2p.js'), 'utf8'), G);
  return {G, st, toasts, calls, closed: () => closed, beat: () => timers.forEach((f) => f && f()), P: G.TNP2P};
}
const row = {hash: 'a'.repeat(40), status: 'torrent', fileIdx: -1, label: 'Film 2024'};

(async () => {
  let x = make({vpn: false}); await tick(); x.calls.length = 0;
  eq(await x.P.open(row), {why: 'vpn_needed'}, 'no VPN: refused'); eq(x.calls, [], 'the engine is not touched');
  eq(x.P.gateNow(), 'vpn_needed');

  const app = {vpn: true}; x = make(app); await tick();
  eq(x.P.gateNow(), '', 'a VPN is on');
  const op = await x.P.open(row); eq(op.url, 'http://127.0.0.1:1/x', 'it plays');
  x.beat(); await tick(); eq([x.closed(), x.toasts.length], [0, 0], 'the VPN stays: nothing happens');
  app.vpn = false; x.beat(); await tick();
  eq([x.closed(), x.toasts.length], [1, 1], 'the VPN dropped: the torrent is closed and the viewer is told');
  x.beat(); await tick(); eq([x.closed(), x.toasts.length], [1, 1], 'once');
  eq(await x.P.open(row), {why: 'vpn_needed'}, 'and not opened again without it');

  app.vpn = false; x = make(app); x.st.torrent_vpn_required = false; await tick();
  eq((await x.P.open(row)).url, 'http://127.0.0.1:1/x', 'the rule is off: a VPN is not asked for');
  x.beat(); await tick(); eq(x.closed(), 0);

  x = make({old: true}); await tick(); eq(await x.P.open(row), {why: 'vpn_needed'}, 'an app from before 11.18.0 cannot say: waits, as before');
  x = make(null); await tick(); eq(x.P.gateNow(), 'vpn_needed', 'a browser cannot say');
  console.log('t_vpn1118 OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
