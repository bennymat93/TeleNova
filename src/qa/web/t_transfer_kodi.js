// node src/qa/web/t_transfer_kodi.js - 9.0.2: Kodi <-> web Transfer & Sync, end to end. The real Worker code
// (worker/index.js, in-memory Durable Objects) is served on 127.0.0.1; the Kodi side is the real transfer.py
// (kodi_xfer_peer.py, python 3) and the web side the real web/transfer.js. Before 9.0.2 every one of these failed
// (role= vs as=, S/R vs o/j frame paths, a length-prefixed commitment, another frame layout). Ends with
// KODI-WEB TRANSFER TESTS OK. Needs `python` (or $PYTHON) on the PATH.
'use strict';
const path = require('path');
const http = require('http');
const {spawn} = require('child_process');
const {pathToFileURL} = require('url');
const ROOT = path.join(__dirname, '..', '..', '..');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = require('crypto').webcrypto;
function fakeLs(init) {
  const m = new Map(Object.entries(init || {}));
  return {get length() { return m.size; }, key: (i) => Array.from(m.keys())[i] || null, getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, _m: m};
}
function kodi(base, args) {                    // -> {next(key) -> Promise<obj with key>, done}
  const p = spawn(process.env.PYTHON || 'python', [path.join(__dirname, 'kodi_xfer_peer.py'), base].concat(args), {stdio: ['ignore', 'pipe', 'pipe']});
  const seen = [], waiters = [];
  let buf = '', err = '';
  const feed = () => { for (const w of waiters.slice()) { const hit = seen.find((o) => w.key in o); if (hit) { waiters.splice(waiters.indexOf(w), 1); w.ok(hit); } } };
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { seen.push(JSON.parse(l)); } catch (e) { err += l + '\n'; } } feed(); });
  p.stderr.on('data', (d) => { err += d; });
  p.on('exit', () => { for (const w of waiters) w.no(new Error('kodi exited: ' + err.slice(-800))); });
  return {next: (key) => new Promise((ok2, no) => { waiters.push({key, ok: ok2, no}); feed(); setTimeout(() => no(new Error('kodi timeout ' + key + ' ' + err.slice(-800))), 60000); }), kill: () => p.kill()};
}

(async () => {
  const W = await import(pathToFileURL(path.join(ROOT, 'worker', 'index.js')).href);
  const objs = new Map();
  const XFER = {idFromName: (n) => n, get: (id) => {
    if (!objs.has(id)) { const m = new Map(); objs.set(id, new W.XferHub({storage: {get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); },
      delete: async (k) => { m.delete(k); }, list: async () => new Map(m), setAlarm: async () => {}}})); }
    const o = objs.get(id); return {fetch: (u, init) => o.fetch(new Request(u, init))}; }};
  const O = 'https://bennymat93.github.io', env = {ALLOW_ORIGINS: O, XFER};
  const srv = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : null;
    const h = Object.assign({}, req.headers, {'cf-connecting-ip': '10.0.0.' + (1 + Math.floor(Math.random() * 200))});
    const r = await W.handle(new Request('https://w.dev' + req.url, {method: req.method, headers: h, body: body && body.length ? body : undefined}), env);
    const out = Buffer.from(await r.arrayBuffer());
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(out);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const fetchFn = async (u, o) => { o = Object.assign({}, o || {}); delete o.cache; delete o.signal; o.headers = Object.assign({origin: O}, o.headers || {}); return fetch(u, o); };
  require(path.join(ROOT, 'web', 'transfer.js'));
  const X = globalThis.TNTransfer._core;
  const webInfo = {kind: 'phone', shell: 'ios', name: 'iPhone · BN Stream', ver: '9.0.2'};
  // the bases() inside transfer.js reads TN.settings.helper first
  globalThis.TN = {settings: {helper: () => base.replace('http:', 'https:')}};
  const httpFetch = (u, o) => fetchFn(u.replace(/^https:\/\/127/, 'http://127'), o);

  // 1) Kodi sends (code path) -> web receives
  try {
    const k = kodi(base, ['send']);
    const {code} = await k.next('code');
    ok(/^\d{4}$/.test(code), 'Kodi -> web: Kodi shows a 4-digit code');
    const r = await X.receiverByCode(code, webInfo, {}, httpFetch);
    const kd = await k.next('digits');
    ok(r.check === kd.digits && r.peer.kind === 'kodi' && kd.peer.kind === 'phone', 'Kodi -> web: the same 6 digits on both screens (' + r.check + ')');
    const pv = await r.ch.expect('preview', 30000);
    ok(pv.from && pv.from.kind === 'kodi' && pv.tg && pv.tg.on === false, 'Kodi -> web: the preview arrives');
    await r.ch.send({t: 'ready', mode: 'merge'});
    const m = await r.ch.expect('payload', 30000);
    const ls = fakeLs({bn_cfg: JSON.stringify({tmdb_key: '', readahead: 1})});
    const res = await X.apply(m.p, 'merge', {ls, info: webInfo, tgOn: true, noIdb: true, noUndo: true, noAclLoad: true, locked: false});
    const cfg = JSON.parse(ls.getItem('bn_cfg'));
    ok(cfg.tmdb_key === 'FROMKODI' && cfg.readahead === 1 && !('helper_token' in cfg), 'Kodi -> web: the key lands, device / secret ids do not');
    await r.ch.send({t: 'applied', manifest: res.manifest});
    const fin = await k.next('result');
    ok(fin.result.ok === true, 'Kodi -> web: Kodi finishes ok (' + JSON.stringify(fin.result) + ')');
  } catch (e) { ok(false, 'Kodi -> web crashed: ' + (e && e.message)); }

  // 2) web sends (code path) -> Kodi receives
  try {
    let code = '';
    const sP = X.senderByCode(webInfo, {}, (c) => { code = c; }, httpFetch);
    while (!code) await new Promise((r) => setTimeout(r, 20));
    const k = kodi(base, ['recv_code', code]);
    const s = await sP;
    const p = await X.collect({settings: true, stores: false}, {ls: fakeLs({bn_cfg: JSON.stringify({tmdb_key: 'FROMWEB', autoplay: true, device: 'tv'})}), info: webInfo, noIdb: true});
    await s.ch.send({t: 'preview', from: p.from, counts: {settings: 3}, tg: {on: false}});
    const kd = await k.next('digits');                // Kodi asks its viewer once the preview is there
    ok(s.check === kd.digits && s.peer.kind === 'kodi', 'web -> Kodi: the same 6 digits (' + s.check + ')');
    await s.ch.expect('ready', 30000);
    await s.ch.send({t: 'payload', p});
    const ack = await s.ch.expect('applied', 30000);
    const fin = await k.next('result');
    ok(fin.result.ok && fin.result.settings.tmdb_key === 'FROMWEB' && fin.result.settings.autoplay === 'true' && fin.result.settings.readahead === '9',
      'web -> Kodi: known ids land as text, device ids stay (' + JSON.stringify(fin.result) + ')');
    ok(ack.manifest && ack.manifest.settings, 'web -> Kodi: the web sender gets the applied manifest');
    s.ch.close();
  } catch (e) { ok(false, 'web -> Kodi crashed: ' + (e && e.message)); }

  // 3) Kodi shows the QR, the web (a phone camera) scans it and sends
  try {
    const k = kodi(base, ['recv_qr']);
    const {qr} = await k.next('qr');
    const s = await X.senderByQr(qr, webInfo, {}, httpFetch);
    ok(s.peer.kind === 'kodi', 'QR web -> Kodi: joined and both MACs verified');
    const p = await X.collect({settings: true, stores: false}, {ls: fakeLs({bn_cfg: JSON.stringify({tmdb_key: 'QR'})}), info: webInfo, noIdb: true});
    await s.ch.send({t: 'preview', from: p.from, counts: {settings: 1}, tg: {on: false}});
    await s.ch.expect('ready', 30000);
    await s.ch.send({t: 'payload', p});
    await s.ch.expect('applied', 30000);
    const fin = await k.next('result');
    ok(fin.result.ok && fin.result.settings.tmdb_key === 'QR', 'QR web -> Kodi: the setting lands');
    s.ch.close();
  } catch (e) { ok(false, 'QR web -> Kodi crashed: ' + (e && e.message)); }

  srv.close();
  console.log(fails ? 'KODI-WEB TRANSFER TESTS FAILED ' + fails : 'KODI-WEB TRANSFER TESTS OK');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e && e.stack); process.exit(1); });
