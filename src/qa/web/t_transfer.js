// node src/qa/web/t_transfer.js - 7.1 Transfer & Sync (web/transfer.js) against the real Worker code (worker/index.js)
// on in-memory Durable Objects: both handshakes end to end, a man in the middle, a wrong QR secret, a changed frame,
// the payload classes, merge / replace, the tg_api guard, the Telegram token hand-off and the users-lock hook.
// No network, no browser. Ends with TRANSFER TESTS OK.
'use strict';
const path = require('path');
const {pathToFileURL} = require('url');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const WORKER = path.join(__dirname, '..', '..', '..', 'worker', 'index.js');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = require('crypto').webcrypto;

function fakeLs(init) {
  const m = new Map(Object.entries(init || {}));
  return {get length() { return m.size; }, key: (i) => Array.from(m.keys())[i] || null, getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, _m: m};
}

(async () => {
  const W = await import(pathToFileURL(WORKER).href);
  const objs = new Map();
  const XFER = {idFromName: (n) => n, get: (id) => {
    if (!objs.has(id)) { const m = new Map(); objs.set(id, new W.XferHub({storage: {get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); },
      delete: async (k) => { m.delete(k); }, list: async () => new Map(m), setAlarm: async () => {}}})); }
    const o = objs.get(id); return {fetch: (u, init) => o.fetch(new Request(u, init))}; }};
  const O = 'https://bennymat93.github.io', env = {ALLOW_ORIGINS: O, XFER};
  let mitm = null;                                    // a hook that can rewrite what passes through the relay
  const fetchFn = async (u, o) => {
    o = Object.assign({}, o || {}); delete o.cache;
    const url = 'https://w.dev' + new URL(u).pathname + new URL(u).search;
    o.headers = Object.assign({origin: O, 'cf-connecting-ip': '10.0.0.1'}, o.headers || {});
    if (mitm) { const r = await mitm(url, o); if (r) return r; }
    return W.handle(new Request(url, o), env);
  };
  require(path.join(WEB, 'transfer.js'));
  const X = globalThis.TNTransfer._core;
  ok(typeof globalThis.TNTransfer.openReceive === 'function' && typeof globalThis.TNTransfer.openSend === 'function' && typeof globalThis.TNTransfer.openManual === 'function', 'contract: TNTransfer.openReceive / openSend / openManual');

  // ---- crypto pieces
  const A = await X.genKey(), B = await X.genKey();
  const z1 = await X.dh(A.priv, B.pub), z2 = await X.dh(B.priv, A.pub);
  ok(X.b64u(z1) === X.b64u(z2) && z1.length === 32, 'ECDH P-256: both sides get the same secret');
  let bad = false; try { const p = B.pub.slice(); p[10] ^= 1; await X.dh(A.priv, p); } catch (e) { bad = true; }
  ok(bad, 'a point off the curve is refused');
  const T = new Uint8Array(32).fill(7);
  const k1 = await X.deriveKeys(z1, T, null), k2 = await X.deriveKeys(z1, T, new Uint8Array(16));
  ok(/^\d{3} \d{3}$/.test(k1.check) && X.b64u(k1.sr.e) !== X.b64u(k2.sr.e), 'keys + a 6-digit check; the QR secret changes the keys');
  const fr = await X.sealFrame(k1.sr, 'sid', 'o', 3, 0, new TextEncoder().encode('hello'));
  ok(new TextDecoder().decode((await X.openFrame(k1.sr, 'sid', 'o', 3, fr)).plain) === 'hello', 'a frame opens');
  for (const [what, f] of [['changed byte', (x) => { x[3] ^= 1; }], ['other seq', null], ['other key', null]]) {
    const c = fr.slice(); if (f) f(c);
    let refused = false;
    try { await X.openFrame(what === 'other key' ? k1.rs : k1.sr, 'sid', 'o', what === 'other seq' ? 4 : 3, c); } catch (e) { refused = e.code === 'seal'; }
    ok(refused, 'a frame is refused: ' + what);
  }
  ok(X.parseQr('https://x/web/#xfer=' + 'a'.repeat(32) + '.' + X.b64u(new Uint8Array(16))) && !X.parseQr('#xfer=zz.1'), 'the QR text is recognised');

  // ---- 9.0.2: the vectors shared with the Kodi add-on (qa/t_transfer.py writes them): byte for byte the same protocol
  {
    const V = require(path.join(__dirname, '..', 'data', 'xfer_vectors.json'));
    const hx = (h) => Uint8Array.from(Buffer.from(h, 'hex')), toHex = (u) => Buffer.from(u).toString('hex');
    ok(toHex(await X.commit(hx(V.ys), hx(V.ns))) === V.cs, 'vectors: the commitment');
    ok(JSON.stringify(X.cleanInfo(V.info_s)) === V.info_text_s, 'vectors: the info text');
    const Ta = await X.transcript(V.sid, hx(V.cs), hx(V.ys), hx(V.yr), V.info_s, V.info_r);
    ok(toHex(Ta) === V.t, 'vectors: the transcript (path A)');
    const ka = await X.deriveKeys(hx(V.z), Ta, null);
    ok(toHex(ka.sr.e) === V.keys_a.eS && toHex(ka.sr.m) === V.keys_a.mS && toHex(ka.rs.e) === V.keys_a.eR && toHex(ka.rs.m) === V.keys_a.mR, 'vectors: the keys (path A)');
    ok(ka.check.replace(' ', '') === V.digits_a, 'vectors: the 6-digit check');
    const Tb = await X.transcript(V.sid, null, hx(V.ys), hx(V.yr), V.info_s, V.info_r);
    const kb = await X.deriveKeys(hx(V.z), Tb, hx(V.k));
    ok(toHex(Tb) === V.t_b && toHex(kb.rs.m) === V.keys_b.mR, 'vectors: transcript and keys (path B)');
    ok(toHex(await X.macS(hx(V.k), V.sid, hx(V.ys), V.info_s)) === V.mac_s && toHex(await X.macR(hx(V.k), V.sid, hx(V.ys), hx(V.yr), V.info_r)) === V.mac_r, 'vectors: macS / macR');
    ok(toHex(await X.sealFrame(ka.sr, V.sid, 'o', 0, 0, new TextEncoder().encode(V.frame_plain))) === V.frame_a_o_0, 'vectors: a frame (opener, seq 0)');
    const fj = await X.openFrame(kb.rs, V.sid, 'j', 3, hx(V.frame_b_j_3_more));
    ok(fj.flags === 1 && new TextDecoder().decode(fj.plain) === 'שלום', 'vectors: a Kodi frame opens on the web (joiner, seq 3, more)');
  }
  // ---- 9.0.2: a dropped connection is tried again; a dead one says "network"
  {
    let n = 0;
    const flaky = async (u, o) => { n++; if (n <= 2) throw new TypeError('Failed to fetch'); return fetchFn(u, o); };
    const R = X.Relay('https://w.dev', flaky, async () => {});
    let got = null; try { got = await R.get('0'.repeat(32), 'o', 0); } catch (e) { got = e; }
    ok(n === 3 && got && got.status === 404, 'retry: two dropped requests are tried again (then the real answer)');
    const dead = X.Relay('https://w.dev', async () => { throw new TypeError('Failed to fetch'); }, async () => {});
    let e2 = null; try { await dead.get('0'.repeat(32), 'o', 0); } catch (e) { e2 = e; }
    ok(e2 && e2.code === 'network', 'retry: a dead connection ends as "network" (a clear message + Try again)');
  }

  // ---- path A end to end: the sender shows a code, the receiver types it, both see one check, frames flow
  const infoS = {kind: 'phone', shell: 'ios', name: 'iPhone · BN Stream'}, infoR = {kind: 'tv', shell: 'android', name: 'Android TV · BN Stream'};
  let code = '';
  const sP = X.senderByCode(infoS, {}, (c) => { code = c; }, fetchFn);
  while (!code) await new Promise((r) => setTimeout(r, 20));
  ok(/^\d{4}$/.test(code), 'path A: the sender shows a 4-digit code');
  const [s, r] = await Promise.all([sP, X.receiverByCode(code, infoR, {}, fetchFn)]);
  ok(s.check === r.check && s.peer.kind === 'tv' && r.peer.shell === 'ios', 'path A: both sides show the same check (' + s.check + ') and know each other');
  await s.ch.send({t: 'ping', big: 'x'.repeat(2 * 1024 * 1024)});   // more than one frame
  const got = await r.ch.recv();
  ok(got.t === 'ping' && got.big.length === 2 * 1024 * 1024, 'path A: a 2 MB message crosses in several frames');
  await r.ch.send({t: 'pong'});
  ok((await s.ch.expect('pong')).t === 'pong', 'path A: and the other way');

  // ---- a man in the middle who swaps the receiver's key: the checks differ (the sender must not confirm)
  const evil = await X.genKey();
  code = '';
  mitm = async (url, o) => {
    if (/\/join$/.test(url) && o.method === 'POST') { const b = JSON.parse(o.body); b.y = X.b64u(evil.pub); o.body = JSON.stringify(b); }
    return null;
  };
  const s2P = X.senderByCode(infoS, {}, (c) => { code = c; }, fetchFn);
  while (!code) await new Promise((r2) => setTimeout(r2, 20));
  const [s2, r2] = await Promise.all([s2P, X.receiverByCode(code, infoR, {}, fetchFn)]);
  ok(s2.check !== r2.check, 'man in the middle on the code path: the two checks differ');
  mitm = null;
  // ... and one who swaps the SENDER's revealed key: the commitment does not match
  code = '';
  mitm = async (url, o) => { if (/\/reveal$/.test(url)) { const b = JSON.parse(o.body); b.y = X.b64u(evil.pub); o.body = JSON.stringify(b); } return null; };
  const s3P = X.senderByCode(infoS, {}, (c) => { code = c; }, fetchFn).catch(() => null);
  while (!code) await new Promise((r3) => setTimeout(r3, 20));
  let commitErr = '';
  try { await X.receiverByCode(code, infoR, {}, fetchFn); } catch (e) { commitErr = e.code; }
  ok(commitErr === 'commit', 'a swapped sender key breaks the commitment');
  mitm = null; await s3P;
  let codeErr = '';
  try { await X.receiverByCode('0000' === code ? '0001' : '0000', infoR, {}, fetchFn); } catch (e) { codeErr = e.code; }
  ok(codeErr === 'code', 'an unknown code is reported');

  // ---- path B: the receiver shows a QR, the sender scans it; k authenticates both
  const q = await X.receiverOpenQr(infoR, fetchFn);
  ok(/#xfer=[0-9a-f]{32}\.[\w-]{22}$/.test(q.url), 'path B: the QR holds the session and k in the fragment');
  const [rb, sb] = await Promise.all([X.receiverWaitQr(q, infoR, {}), X.senderByQr(q.url, infoS, {}, fetchFn)]);
  await sb.ch.send({t: 'hi'});
  ok((await rb.ch.recv()).t === 'hi' && rb.peer.kind === 'phone' && sb.peer.kind === 'tv', 'path B: connected, no check needed');
  const q2 = await X.receiverOpenQr(infoR, fetchFn);
  const wrongK = q2.url.replace(/\.[\w-]{22}$/, '.' + X.b64u(new Uint8Array(16).fill(9)));
  const res = await Promise.allSettled([X.receiverWaitQr(q2, infoR, {}), X.senderByQr(wrongK, infoS, {}, fetchFn)]);
  ok(res[0].status === 'rejected' && res[0].reason.code === 'mac', 'path B: a join without k is refused by the receiver');

  // ---- what travels
  ok(X.classify('bn_tg_session') === 'never' && X.classify('tn_tg_pending') === 'never' && X.classify('tn_aisubs:abc') === 'never' && X.classify('bn_helper_token') === 'never',
    'NEVER: the Telegram session, a pending sign-in, caches, the helper token');
  ok(X.classify('bn_zoom') === 'device' && X.classify('bn_lite') === 'device' && X.classify('bn_osk_lang') === 'device', 'DEVICE: this device\'s own choices');
  ok(X.classify('bn_home_rows') === 'same_shell' && X.classify('bn_history') === 'copy' && X.classify('bn_tg_api') === 'copy', 'SAME_SHELL and COPY');
  const sender = fakeLs({bn_cfg: JSON.stringify({lang: 'he', tmdb: 'K1', device: 'phone', zoom: 1.2, ai_pc_boost: true}), bn_tg_session: 'SECRET-SESSION',
    bn_history: '[{"id":1}]', bn_tg_api: '{"id":"1"}', bn_zoom: '1.3', bn_home_rows: '["a"]', tn_aisubs_x: 'c', bn_users: '{"u":["a"]}'});
  const p = await X.collect({}, {ls: sender, info: infoS, noIdb: true});
  const blob = JSON.stringify(p);
  ok(blob.indexOf('SECRET-SESSION') < 0 && !p.web.cfg.device && !p.web.cfg.zoom && p.web.cfg.tmdb === 'K1', 'collect: no session, no device keys; keys travel');
  ok(p.manifest.settings.count === Object.keys(p.web.cfg).length && p.manifest.stores.count > 0, 'collect: a manifest per section');
  const recv = fakeLs({bn_cfg: JSON.stringify({lang: 'en', device: 'tv', zoom: 2}), bn_history: '[{"id":2}]', bn_tg_api: '{"id":"9"}', bn_tg_session: 'MINE', bn_home_rows: '["tv"]'});
  const out = await X.apply(p, 'merge', {ls: recv, info: infoR, tgOn: true, noIdb: true, noUndo: true});
  const cfgR = JSON.parse(recv.getItem('bn_cfg'));
  ok(cfgR.device === 'tv' && cfgR.zoom === 2 && cfgR.tmdb === 'K1' && cfgR.lang === 'he' && !('ai_pc_boost' in cfgR), 'merge: device keys kept, sender wins on values, a PC setting stays off a TV');
  ok(recv.getItem('bn_tg_session') === 'MINE' && recv.getItem('bn_tg_api') === '{"id":"9"}', 'the receiver\'s session stays; tg_api is not overwritten while signed in');
  ok(JSON.parse(recv.getItem('bn_history')).length === 2 && recv.getItem('bn_home_rows') === '["tv"]', 'merge: lists joined; a phone\'s home rows do not land on a TV');
  ok(out.manifest.settings.count === p.manifest.settings.count && Array.isArray(out.manual), 'the receiver\'s manifest matches the sender\'s for settings');
  const recv2 = fakeLs({bn_cfg: '{}', bn_old: '"x"', bn_tg_session: 'MINE', bn_zoom: '3'});
  await X.apply(p, 'replace', {ls: recv2, info: infoS, tgOn: false, noIdb: true, noUndo: true});
  ok(recv2.getItem('bn_old') === null && recv2.getItem('bn_tg_session') === 'MINE' && recv2.getItem('bn_zoom') === '3' && recv2.getItem('bn_tg_api') === '{"id":"1"}',
    'replace: old copies go, the session and device keys stay, tg_api comes when not signed in');
  // the users lock (builder U) filters what comes in
  globalThis.TNUsersAcl = {filterIncoming: (w) => Object.assign({}, w, {stores: Object.assign({}, w.stores, {bn_users: {v: '{"u":[]}', c: 'copy'}})}), can: () => true};
  const recv3 = fakeLs({});
  await X.apply(p, 'merge', {ls: recv3, info: infoS, tgOn: false, noIdb: true, noUndo: true});
  ok(recv3.getItem('bn_users') === '{"u":[]}', 'TNUsersAcl.filterIncoming is applied to incoming data');
  delete globalThis.TNUsersAcl;

  // ---- 7.1 fixes
  // Replace touches only the sections that were sent
  const pNo = await X.collect({stores: false, settings: false}, {ls: sender, info: infoS, noIdb: true});
  ok(pNo.sections && pNo.sections.stores === false && pNo.sections.settings === false, 'collect: the section flags travel');
  const recv5 = fakeLs({bn_cfg: JSON.stringify({tmdb: 'MINE', device: 'tv'}), bn_history: '[{"id":7}]', bn_favs: '[1]'});
  await X.apply(pNo, 'replace', {ls: recv5, info: infoR, tgOn: false, noIdb: true, noUndo: true});
  ok(recv5.getItem('bn_history') === '[{"id":7}]' && recv5.getItem('bn_favs') === '[1]', 'replace: unsent stores are not wiped');
  ok(JSON.parse(recv5.getItem('bn_cfg')).tmdb === 'MINE', 'replace: unsent settings are not wiped');
  // the lock fails closed: no users_ui.js on an owner-locked device -> no profiles in, and the sender says no
  const recv6 = fakeLs({bn_users: '{"u":["mine"]}'});
  await X.apply(p, 'replace', {ls: recv6, info: infoS, tgOn: false, noIdb: true, noUndo: true, noAclLoad: true, locked: true});
  ok(recv6.getItem('bn_users') === '{"u":["mine"]}', 'apply: without the lock module a locked device takes no profiles');
  globalThis.TNStore = {can: () => false, ownerLocked: () => true};
  let refused = '';
  try { await X.runSender({send: async () => { throw new Error('sent'); }}, {}, {status: () => {}}); } catch (e) { refused = e.code || e.message; }
  ok(refused === 'locked', 'runSender: TNStore.can decides when users_ui.js is not loaded (' + refused + ')');
  delete globalThis.TNStore;
  ok(X.classify('bn_pin_tries') === 'never', 'the PIN counter never travels');
  // the confirmation taps (DOM paths: checked in the source; the browser run is the integrator's)
  {
    const SRC = require('fs').readFileSync(path.join(WEB, 'transfer.js'), 'utf8');
    const vq = SRC.slice(SRC.indexOf('const viaQr'), SRC.indexOf('if (scanned)'));
    ok(/x_qr_yes/.test(vq) && vq.indexOf('send(conn)') > vq.indexOf("btn('btn', tt('x_qr_yes'"), 'QR / #xfer= path: a tap naming the peer before anything is sent');
    ok(/receiverUi\(s, conn\.check/.test(SRC) && /x_check_recv_yes/.test(SRC), 'code path: the receiver confirms the 6 digits with the Receive tap');
    ok((SRC.match(/x_qr_yes:/g) || []).length === 3 && (SRC.match(/x_check_recv_yes:/g) || []).length === 3, 'new strings in he / en / ru');
  }

  // ---- the whole session, with Telegram's token handed to the sender and accepted there
  globalThis.localStorage = fakeLs({bn_cfg: JSON.stringify({tmdb: 'K2'}), bn_history: '[{"id":5}]'});
  let accepted = null, hook = null, tgState = 'on';
  globalThis.TG = {status: () => ({state: tgState}), acceptToken: async (t) => { accepted = Array.from(t).join(); tgState = 'on'; return {ok: true}; },
    onLoginToken: (fn) => { hook = fn; return () => { hook = null; }; }, login: async () => { tgState = 'login'; hook(new Uint8Array([1, 2, 3]), 0); }};
  code = '';
  const sP4 = X.senderByCode(infoS, {}, (c) => { code = c; }, fetchFn);
  while (!code) await new Promise((r4) => setTimeout(r4, 20));
  const [s4, r4] = await Promise.all([sP4, X.receiverByCode(code, infoR, {}, fetchFn)]);
  const calls = [];
  const senderRun = X.runSender(s4.ch, {tmlib: false, aicache: false}, {status: (k) => calls.push('s:' + k), result: (d) => calls.push('diff:' + d.length)});
  // the receiver is a different "device": same globals here, so the receiver flips Telegram off before it starts
  const recvRun = (async () => {
    await new Promise((rr) => setTimeout(rr, 10)); tgState = 'off';
    await X.runReceiver(r4.ch, {status: (k) => calls.push('r:' + k), preview: async (pv) => { calls.push('preview:' + pv.counts.settings); return 'merge'; }, applied: () => calls.push('applied')});
  })();
  await Promise.all([senderRun, recvRun]);
  ok(calls.indexOf('preview:1') >= 0 && calls.indexOf('applied') >= 0 && calls.indexOf('diff:0') >= 0, 'session: preview, apply, and the sender sees everything arrived');
  ok(accepted === '1,2,3' && calls.indexOf('r:x_tg_ok') >= 0, 'Telegram: the receiver\'s login token is accepted by the sender (no session copied)');

  // ---- 7.0.2 (design_harmony fixes 2-4): importAll, a full storage, undo of IndexedDB
  {
    const pp = await X.collect({}, {ls: sender, info: infoS, noIdb: true});
    // fix 3: the Nth setItem throws QuotaExceededError -> everything is as before, and the error offers Undo
    const before = {bn_cfg: JSON.stringify({lang: 'en', device: 'tv'}), bn_history: '[{"id":2}]', bn_home_rows: '["tv"]'};
    const q = fakeLs(before);
    let n = 0; const realSet = q.setItem;
    q.setItem = (k, v) => { if (++n === 2) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } realSet(k, v); };
    let qe = null;
    try { await X.apply(pp, 'replace', {ls: q, info: infoR, tgOn: true, noIdb: true, noUndo: true}); } catch (e) { qe = e; }
    const same = Object.keys(before).every((k) => q.getItem(k) === before[k]) && q.length === Object.keys(before).length;
    ok(qe && qe.code === 'quota' && qe.undo === true && same, 'a full storage mid-transfer: state equals the snapshot, the error offers Undo');
    // fix 2: with the page's TN.settings.importAll the settings go through it (not a raw bn_cfg write)
    const prevTN = globalThis.TN; let got = null;
    globalThis.TN = {settings: {importAll: (o, mode) => { got = {o, mode}; }}, t: (k) => k};
    const lsReal = globalThis.localStorage; globalThis.localStorage = fakeLs({bn_cfg: '{"lang":"en"}'});
    try { await X.apply(pp, 'merge', {info: infoR, tgOn: true, noIdb: true, noUndo: true, noAclLoad: true}); } catch (e) { got = {err: e}; }
    ok(got && got.mode === 'replace' && got.o && got.o.tmdb === 'K1' && globalThis.localStorage.getItem('bn_cfg') === '{"lang":"en"}', 'settings go through TN.settings.importAll (the page cfg follows)');
    globalThis.TN = prevTN; globalThis.localStorage = lsReal;
    // fix 4: Replace keeps an IndexedDB dump in the undo snapshot; undo writes first and puts the base back
    let saved = null; const loads = [];
    const p2 = Object.assign({}, pp, {web: Object.assign({}, pp.web, {idb: {tn_tmlib: {s: {rows: [[1, 'new']]}}}})});
    const u = fakeLs({bn_cfg: '{"lang":"en"}', bn_history: '[{"id":7}]'});
    await X.apply(p2, 'replace', {ls: u, info: infoR, tgOn: true, idbDump: async () => ({s: {rows: [[1, 'old']]}}), saveUndo: async (snap, idb) => { saved = {at: Date.now(), data: snap, idb}; }}).catch(() => null);
    ok(saved && saved.idb.tn_tmlib && saved.idb.tn_tmlib.s.rows[0][1] === 'old', 'Replace: the undo snapshot holds the IndexedDB rows it will replace');
    const back = await X.undo({ls: u, snap: saved, idbLoad: async (name, dump, replace) => { loads.push([name, dump.s.rows[0][1], replace]); return 1; }});
    ok(back && u.getItem('bn_history') === '[{"id":7}]' && loads.length === 1 && loads[0][0] === 'tn_tmlib' && loads[0][1] === 'old' && loads[0][2] === true, 'Undo: localStorage and tn_tmlib rows are restored');
    // a dump over its cap: no Replace for that base, and the list says so
    let rep = null;
    const r3 = await X.apply(p2, 'replace', {ls: fakeLs({bn_cfg: '{}'}), info: infoR, tgOn: true, idbCap: 5, idbDump: async () => ({s: {rows: [[1, 'x'.repeat(50)]]}}), saveUndo: async (snap, idb) => { rep = idb; }}).catch((e) => ({err: e}));
    ok(rep && !rep.tn_tmlib && r3.manual && r3.manual.some((m) => m.id === 'idb_undo'), 'a base too large to undo is merged, not replaced, and listed');
  }
  // 9.0.2: a payload from Kodi: only the ids this browser has, in its own types
  {
    const ls = fakeLs({bn_cfg: JSON.stringify({tmdb_key: '', autoplay: false, vol_step: 5, device: 'tv'})});
    await X.apply({v: 1, app: 'tn-xfer', from: {kind: 'kodi'}, sections: {settings: true, stores: false}, web: {cfg: {tmdb_key: 'K', autoplay: 'true', vol_step: '7', junk_id: 'x', device: 'phone'}, stores: {}, idb: {}}},
      'merge', {ls, info: {kind: 'phone'}, tgOn: true, noIdb: true, noUndo: true, noAclLoad: true, locked: false});
    const c = JSON.parse(ls.getItem('bn_cfg'));
    ok(c.tmdb_key === 'K' && c.autoplay === true && c.vol_step === 7 && !('junk_id' in c) && c.device === 'tv', 'from Kodi: known ids in their types, no unknown ids, device kept');
  }
  console.log(fails ? 'TRANSFER TESTS FAILED ' + fails : 'TRANSFER TESTS OK');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e && e.stack); process.exit(1); });
