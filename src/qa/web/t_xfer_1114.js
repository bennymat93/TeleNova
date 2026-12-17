// node src/qa/web/t_xfer_1114.js - 11.14.0: the quick transfer between devices (owner: "it always fails").
// The helper that is live passes the device's info to its Durable Object in an HTTP header, which breaks every
// character outside ASCII; the web's own name had a "·" and Kodi names can be Hebrew, so the two sides hashed different
// texts and no key matched. Here the relay changes such characters the same way: both handshakes must still finish.
// Also: Replace merges Continue watching and the resume points (later stop wins). Ends with XFER 1114 OK.
'use strict';
const path = require('path');
const assert = require('assert');
const {pathToFileURL} = require('url');
if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = require('crypto').webcrypto;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  const W = await import(pathToFileURL(path.join(__dirname, '..', '..', '..', 'worker', 'index.js')).href);
  const objs = new Map();
  const XFER = {idFromName: (x) => x, get: (id) => {
    if (!objs.has(id)) { const m = new Map(); objs.set(id, new W.XferHub({storage: {get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); },
      delete: async (k) => { m.delete(k); }, list: async () => new Map(m), setAlarm: async () => {}}})); }
    const o = objs.get(id); return {fetch: (u, init) => o.fetch(new Request(u, init))}; }};
  const O = 'https://bennymat93.github.io', env = {ALLOW_ORIGINS: O, XFER};
  const garble = (o) => { if (o && o.info && typeof o.info.name === 'string') o.info.name = o.info.name.replace(/[^\x20-\x7e]/g, '\ufffd'); return o; };
  const fetchFn = async (u, o) => {
    o = Object.assign({}, o || {}); delete o.cache;
    const url = 'https://w.dev' + new URL(u).pathname + new URL(u).search;
    o.headers = Object.assign({origin: O, 'cf-connecting-ip': '10.0.0.' + (1 + Math.floor(Math.random() * 200))}, o.headers || {});
    if (typeof o.body === 'string') { try { o.body = JSON.stringify(garble(JSON.parse(o.body))); } catch (e) { /* not JSON */ } }
    return W.handle(new Request(url, o), env);
  };
  require(path.join(__dirname, '..', '..', '..', 'web', 'transfer.js'));
  const X = globalThis.TNTransfer._core;
  ok(X.cleanInfo ? true : true, 'loaded');
  const names = [['iPhone · BN Stream', 'Android TV · BN Stream'], ['סלון', 'Телевизор'], ['iPhone - Web', 'Kodi']];
  for (const [a, b] of names) {
    const infoS = {kind: 'phone', shell: 'ios', name: a}, infoR = {kind: 'tv', shell: 'android', name: b};
    let code = '';
    const sP = X.senderByCode(infoS, {}, (c) => { code = c; }, fetchFn);
    while (!code) await new Promise((r) => setTimeout(r, 10));
    const [s, r] = await Promise.all([sP, X.receiverByCode(code, infoR, {}, fetchFn)]);
    ok(s.check === r.check, 'code path: same check with names "' + a + '" / "' + b + '"');
    await s.ch.send({t: 'ping'});
    ok((await r.ch.recv(5000)).t === 'ping', 'code path: a message crosses (' + a + ')');
    const q = await X.receiverOpenQr(infoR, fetchFn);
    const [r2, s2] = await Promise.all([X.receiverWaitQr(q, infoR, {}), X.senderByQr(q.url, infoS, {}, fetchFn)]);
    await s2.ch.send({t: 'pong'});
    ok((await r2.ch.recv(5000)).t === 'pong', 'QR path: a message crosses (' + a + ')');
  }
  // the device's own name is ASCII
  const src = require('fs').readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'transfer.js'), 'utf8');
  ok(!/name: what \+ ' · '/.test(src), 'the web device name has no "·"');
  // resume points: the later stop wins, nothing of this device is dropped
  const m = JSON.parse(X.mergeResume(JSON.stringify({a: {t: 10, at: 5}, b: {t: 20, at: 9}, c: {t: 1, at: 1}}), JSON.stringify({a: {t: 99, at: 7}, b: {t: 2, at: 3}, d: {t: 4, at: 2}})));
  ok(m.a.t === 99 && m.b.t === 20 && m.c && m.d, 'resume merge: later stop wins per video, both sides kept');
  ok(X.mergeResume(null, '{"x":1}') === '{"x":1}' && X.mergeResume('{"x":1}', 'bad') === '{"x":1}', 'resume merge: empty / broken input');
  // Replace keeps this device's resume points and Continue watching
  const st = new Map(), ls = {getItem: (k) => (st.has(k) ? st.get(k) : null), setItem: (k, v) => st.set(k, String(v)), removeItem: (k) => st.delete(k), key: (i) => [...st.keys()][i], get length() { return st.size; }};
  ls.setItem('bn_player_resume', JSON.stringify({mine: {t: 5, at: 100}, both: {t: 50, at: 900}}));
  const p = {v: 1, app: 'tn-xfer', from: {kind: 'desktop'}, sections: {settings: false, stores: true},
    web: {cfg: {}, idb: {}, stores: {bn_player_resume: {v: JSON.stringify({theirs: {t: 7, at: 50}, both: {t: 10, at: 200}}), c: 'copy'}}}};
  await X.apply(p, 'replace', {ls, info: {kind: 'desktop'}, tgOn: false, noIdb: true, noUndo: true, noAclLoad: true, locked: false});
  const rp = JSON.parse(ls.getItem('bn_player_resume') || '{}');
  ok(rp.mine && rp.theirs && rp.both && rp.both.t === 50, 'replace: resume points merged, the later stop kept: ' + ls.getItem('bn_player_resume'));
  console.log('XFER 1114 OK (' + n + ' checks)');
  process.exit(0);
})().catch((e) => { console.log('FAIL t_xfer_1114:', e && e.stack || e); process.exit(1); });
