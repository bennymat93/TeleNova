'use strict';
// 7.1 Transfer & Sync ("העברה וסנכרון" / "Transfer & Sync" / "Перенос и синхронизация")
// ------------------------------------------------------------------------------------------------ CONTRACT (builder T)
//   window.TNTransfer = {
//     openReceive()  -> opens the receiver window: a 4-digit code box (the code the SENDER shows) + a QR the sender
//                       can scan instead. Both paths are open at once; the first to finish wins.
//     openSend()     -> opens the sender window: the 4-digit code (10 minutes), a "Scan the QR" button where a
//                       camera scanner exists (BarcodeDetector), the sections to send. On the code path the sender
//                       must confirm the 6-digit check the receiver shows BEFORE anything is sent.
//     openManual()   -> the "items to finish" window: what could not move, each with a one-tap action.
//     takeHash(hash) -> a page opened by a system camera on '#xfer=<sid>.<k>' : removes the fragment at once and
//                       opens the sender window joined to that receiver. true when the hash was ours.
//     undo()         -> puts back the settings this browser had before the last transfer (24 hours).
//     _core          -> the pure parts, for src/qa/web/t_transfer.js
//   }
// Consumed (each behind a feature check): TG.acceptToken(token) / TG.onLoginToken(fn) / TG.status() / TG.login()
// (web/tg.js), window.TNUsersAcl {can, unlock, isOwner, filterIncoming} (users lock, builder U), TN.* of app.js.
// Relay: the helper Worker's /xfer endpoints (worker/index.js). The Worker only ever sees sealed bytes.
// Crypto: ECDH P-256 (WebCrypto), HKDF-SHA256, a HMAC-SHA256 keystream + HMAC tag per frame (the sealed.js
// construction). Code path: the sender commits to its key first (cS = SHA256("tn-xfer c" | YS | nS)), so a man in the
// middle has one chance in 10^6 to match the 6-digit check. QR path: a 128-bit secret k in the URL FRAGMENT (never
// sent to any server) MACs both halves - mutual authentication, no check needed.
// The Telegram session, this device's id / shell / device choices and caches never travel (NEVER / DEVICE classes).
(function (root) {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const subtle = () => { const s = root.crypto && root.crypto.subtle; if (!s) throw xerr('no_webcrypto'); return s; };
  function xerr(code) { const e = new Error(code); e.code = code; return e; }
  const DEFAULT_BASE = 'https://telenova-helper.hmi-analyzer.workers.dev';

  // ------------------------------------------------------------------------------------------ bytes
  function concat() {
    const parts = Array.prototype.slice.call(arguments);
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  const u8 = (x) => (x instanceof Uint8Array ? x : typeof x === 'string' ? enc.encode(x) : new Uint8Array(x));
  function u64(n) { const b = new Uint8Array(8); const v = new DataView(b.buffer); v.setUint32(0, Math.floor(n / 4294967296)); v.setUint32(4, n >>> 0); return b; }
  function u32(n) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0); return b; }
  const lp = (x) => { x = u8(x); return concat(u32(x.length), x); };   // length-prefixed: no ambiguity in a transcript
  function b64u(b) { b = u8(b); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64u(t) { const s = atob(String(t).replace(/-/g, '+').replace(/_/g, '/')); const o = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i); return o; }
  const rand = (n) => root.crypto.getRandomValues(new Uint8Array(n));
  function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; }

  // ------------------------------------------------------------------------------------------ crypto core
  const sha256 = async (b) => new Uint8Array(await subtle().digest('SHA-256', u8(b)));
  const hkey = (raw) => subtle().importKey('raw', u8(raw), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  async function hmac(key, data) { const k = key && key.type ? key : await hkey(key); return new Uint8Array(await subtle().sign('HMAC', k, u8(data))); }
  async function genKey() {
    const kp = await subtle().generateKey({name: 'ECDH', namedCurve: 'P-256'}, false, ['deriveBits']);
    return {priv: kp.privateKey, pub: new Uint8Array(await subtle().exportKey('raw', kp.publicKey))};
  }
  async function dh(priv, pubRaw) {
    pubRaw = u8(pubRaw);
    if (pubRaw.length !== 65 || pubRaw[0] !== 4) throw xerr('peer_key');
    const pub = await subtle().importKey('raw', pubRaw, {name: 'ECDH', namedCurve: 'P-256'}, false, []);   // refuses a point off the curve
    return new Uint8Array(await subtle().deriveBits({name: 'ECDH', public: pub}, priv, 256));
  }
  function cleanInfo(i) {                          // the same trim the Worker makes, so both MAC the same text
    const o = {}; i = i && typeof i === 'object' ? i : {};
    // 11.14.0 (owner: "the quick transfer always fails"): only printable ASCII. The helper passes this text to its
    // Durable Object in an HTTP header, and the helper that is live breaks any other character there (the web's own
    // name "iPhone · BN Stream" arrived changed, so both sides hashed different texts and no key ever matched; a
    // Hebrew Kodi name made the call fail). Both sides drop the same characters, so a changed character no longer matters.
    for (const k of ['kind', 'name', 'shell', 'ver']) if (i[k] != null) o[k] = String(i[k]).replace(/[^\x20-\x7e]/g, '').slice(0, k === 'name' ? 40 : 24);
    return o;
  }
  const infoText = (i) => JSON.stringify(cleanInfo(i));
  const commit = (Y, n) => sha256(concat(enc.encode('tn-xfer c'), u8(Y), u8(n)));
  const transcript = (sid, cS, YS, YR, iS, iR) => sha256(concat(lp(sid), lp(cS || new Uint8Array(0)), lp(YS), lp(YR), lp(infoText(iS)), lp(infoText(iR))));
  const macS = (k, sid, YS, iS) => hmac(k, concat(enc.encode('S'), lp(sid), lp(YS), lp(infoText(iS))));
  const macR = (k, sid, YS, YR, iR) => hmac(k, concat(enc.encode('R'), lp(sid), lp(YS), lp(YR), lp(infoText(iR))));
  async function deriveKeys(z, T, k) {
    const salt = k ? await sha256(concat(u8(k), T)) : T;
    const base = await subtle().importKey('raw', u8(z), 'HKDF', false, ['deriveBits']);
    const all = new Uint8Array(await subtle().deriveBits({name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('tn-xfer v1')}, base, 160 * 8));
    const part = (i) => all.slice(i * 32, i * 32 + 32);
    const n = new DataView(all.buffer, 128, 4).getUint32(0) % 1000000;
    const s = String(n).padStart(6, '0');
    return {sr: {e: part(0), m: part(1)}, rs: {e: part(2), m: part(3)}, check: s.slice(0, 3) + ' ' + s.slice(3)};
  }
  // a frame: flags(1) | ct | tag(32); keystream block i = HMAC(e, seq(8) | i(8)), tag = HMAC(m, sid | dir | seq | flags | len | ct)
  async function keystream(eKey, seq, n) {
    const k = await hkey(eKey), out = new Uint8Array(Math.ceil(n / 32) * 32), blocks = out.length / 32, sq = u64(seq);
    for (let at = 0; at < blocks; at += 512) {
      const jobs = [];
      for (let i = at; i < Math.min(blocks, at + 512); i++) jobs.push(hmac(k, concat(sq, u64(i))).then((b) => out.set(b, i * 32)));
      await Promise.all(jobs);
    }
    return out.subarray(0, n);
  }
  const tagOf = (mKey, sid, dir, seq, flags, ct) => hmac(mKey, concat(lp(sid), enc.encode(dir), u64(seq), new Uint8Array([flags]), u64(ct.length), ct));
  async function sealFrame(keys, sid, dir, seq, flags, plain) {
    plain = u8(plain);
    const ks = await keystream(keys.e, seq, plain.length), ct = new Uint8Array(plain.length);
    for (let i = 0; i < ct.length; i++) ct[i] = plain[i] ^ ks[i];
    return concat(new Uint8Array([flags]), ct, await tagOf(keys.m, sid, dir, seq, flags, ct));
  }
  async function openFrame(keys, sid, dir, seq, frame) {
    frame = u8(frame);
    if (frame.length < 33) throw xerr('frame');
    const flags = frame[0], ct = frame.subarray(1, frame.length - 32), tag = frame.subarray(frame.length - 32);
    if (!same(await tagOf(keys.m, sid, dir, seq, flags, ct), tag)) throw xerr('seal');
    const ks = await keystream(keys.e, seq, ct.length), out = new Uint8Array(ct.length);
    for (let i = 0; i < out.length; i++) out[i] = ct[i] ^ ks[i];
    return {flags, plain: out};
  }

  // ------------------------------------------------------------------------------------------ the relay
  function bases() {
    const out = [];
    try { const h = root.TN && TN.settings && TN.settings.helper && TN.settings.helper(); if (h && /^https:\/\//.test(h) && !/\.invalid(\/|$)/.test(h)) out.push(h.replace(/\/+$/, '')); } catch (e) { /* none set */ }
    if (!out.includes(DEFAULT_BASE)) out.push(DEFAULT_BASE);
    return out;
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // 9.0.2 (owner 03/12 "fails all the time"): every request has a time limit, and a dropped connection or a 5xx on a
  // request that is safe to repeat (GET, PUT of a frame, DELETE) is tried again 3 more times (1, 2, 4 s apart)
  const NET_MS = 20000;
  function timed(f, u, o) {
    if (typeof root.AbortController !== 'function') return f(u, o);
    const ac = new root.AbortController(), t = setTimeout(() => { try { ac.abort(); } catch (e) { /* done */ } }, NET_MS);
    return Promise.resolve(f(u, Object.assign({}, o, {signal: ac.signal}))).then((r) => { clearTimeout(t); return r; }, (e) => { clearTimeout(t); throw e; });
  }
  function Relay(base, fetchFn, pause) {
    const f = fetchFn || ((u, o) => root.fetch(u, o));
    const nap = pause || wait;
    const call = async (path, opt) => {
      opt = opt || {};
      const again = !opt.method || opt.method === 'GET' || opt.method === 'PUT' || opt.method === 'DELETE';
      let r = null;
      for (let i = 0; ; i++) {
        try { r = await timed(f, base + path, Object.assign({cache: 'no-store'}, opt)); } catch (e) {
          if (!again || i >= 3) throw Object.assign(xerr('network'), {status: 0});
          await nap(1000 * Math.pow(2, i)); continue;
        }
        if (again && i < 3 && (r.status >= 500 || r.status === 0)) { await nap(1000 * Math.pow(2, i)); continue; }
        if (opt.method === 'PUT' && i > 0 && r.status === 409) return null;   // the earlier try of this frame landed
        break;
      }
      if (r.status === 204) return null;
      if (!r.ok) { let c = 'http_' + r.status; try { c = (await r.json()).error || c; } catch (e) { /* keep */ } throw Object.assign(xerr(c), {status: r.status}); }
      return (r.headers.get('content-type') || '').indexOf('json') >= 0 ? r.json() : new Uint8Array(await r.arrayBuffer());
    };
    const post = (path, obj) => call(path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(obj)});
    return {
      base,
      open: (role, info, c) => post('/xfer/open', c ? {role, info, c} : {role, info}),
      code: (code) => call('/xfer/code/' + code),
      join: (sid, body) => post('/xfer/' + sid + '/join', body),
      reveal: (sid, body) => post('/xfer/' + sid + '/reveal', body),
      peer: (sid, as) => call('/xfer/' + sid + '/peer?as=' + as),
      put: (sid, dir, seq, bytes) => call('/xfer/' + sid + '/m/' + dir + '/' + seq, {method: 'PUT', body: bytes}),
      get: (sid, dir, seq) => call('/xfer/' + sid + '/m/' + dir + '/' + seq),
      end: (sid) => call('/xfer/' + sid, {method: 'DELETE'}).catch(() => null),
    };
  }
  // the first helper address that has the /xfer endpoints (an older helper answers 404 'path'/'host' or 503)
  async function relayOpen(role, info, c, fetchFn) {
    let last = null;
    for (const b of bases()) {
      const r = Relay(b, fetchFn);
      try { return {relay: r, opened: await r.open(role, info, c)}; } catch (e) { last = e; if (e.status === 429) break; }
    }
    throw last && last.status === 429 ? xerr('busy') : last && last.code === 'network' ? xerr('network') : xerr('no_relay');
  }
  // poll until fn() gives something; stop() cancels
  async function until(fn, ctl, every, maxMs) {
    const end = Date.now() + (maxMs || 15 * 60000);
    for (;;) {
      if (ctl && ctl.stopped) throw xerr('cancel');
      const v = await fn().catch((e) => { if (e.status === 404 || e.status === 409) throw e; return null; });
      if (v) return v;
      if (Date.now() > end) throw xerr('timeout');
      await wait(every || 1200);
    }
  }

  // ------------------------------------------------------------------------------------------ the channel
  // me: 'o' (opened the session) / 'j' (joined it); role: 'send' / 'recv'. Sender->receiver frames use keys.sr.
  const CHUNK = 900 * 1024;
  function Channel(relay, sid, me, role, keys, ctl) {
    const peerDir = me === 'o' ? 'j' : 'o';
    const kOut = role === 'send' ? keys.sr : keys.rs, kIn = role === 'send' ? keys.rs : keys.sr;
    let seqOut = 0, seqIn = 0;
    const z = () => root.fflate || null;
    return {
      sid, check: keys.check, role,
      async send(obj) {
        let bytes = enc.encode(JSON.stringify(obj)), flag = 0;
        if (z() && bytes.length > 2048) { bytes = z().zlibSync(bytes, {level: 6}); flag = 2; }
        for (let at = 0; at < bytes.length || at === 0; at += CHUNK) {
          const piece = bytes.subarray(at, at + CHUNK), more = at + CHUNK < bytes.length ? 1 : 0;
          const seq = seqOut++;
          await relay.put(sid, me, seq, await sealFrame(kOut, sid, me, seq, flag | more, piece));
          if (!bytes.length) break;
        }
      },
      async recv(maxMs) {
        const parts = [];
        let flags = 0;
        do {
          const seq = seqIn;
          const fr = await until(() => relay.get(sid, peerDir, seq), ctl, 1000, maxMs);
          const o = await openFrame(kIn, sid, peerDir, seq, fr);    // a frame out of order or changed is refused here
          seqIn++;
          flags = o.flags; parts.push(o.plain);
        } while (flags & 1);
        let bytes = concat.apply(null, parts);
        if (flags & 2) { if (!z()) throw xerr('no_fflate'); bytes = z().unzlibSync(bytes); }
        return JSON.parse(dec.decode(bytes));
      },
      async expect(type, maxMs) {
        for (;;) {
          const m = await this.recv(maxMs);
          if (m && m.t === 'cancel') throw xerr('peer_cancel');
          if (m && m.t === type) return m;
        }
      },
      close() { return relay.end(sid); },
    };
  }

  // ---- the two handshakes. Every step returns a Channel; the UI only shows what is asked for.
  // Path A (code): the SENDER opens with a commitment and shows the code; the RECEIVER types it.
  async function senderByCode(info, ctl, onCode, fetchFn) {
    const E = await genKey(), n = rand(16), cS = await commit(E.pub, n);
    const {relay, opened} = await relayOpen('send', cleanInfo(info), b64u(cS), fetchFn);
    if (onCode) onCode(opened.code, opened.exp, relay, opened.sid);
    const j = (await until(() => relay.peer(opened.sid, 'o').then((p) => p && p.join), ctl, 1200)).valueOf();
    await relay.reveal(opened.sid, {y: b64u(E.pub), n: b64u(n)});
    const YR = unb64u(j.y), iR = cleanInfo(j.info);
    const T = await transcript(opened.sid, cS, E.pub, YR, info, iR);
    const keys = await deriveKeys(await dh(E.priv, YR), T, null);
    return {ch: Object.assign(Channel(relay, opened.sid, 'o', 'send', keys, ctl), {peer: iR}), peer: iR, check: keys.check};
  }
  async function receiverByCode(code, info, ctl, fetchFn) {
    let last = null;
    for (const b of bases()) {
      const relay = Relay(b, fetchFn);
      let found;
      try { found = await relay.code(String(code)); } catch (e) { last = e; if (e.status === 429) throw xerr('busy'); if (e.status === 404) break; continue; }
      const E = await genKey();
      await relay.join(found.sid, {y: b64u(E.pub), info: cleanInfo(info)});
      const r = await until(() => relay.peer(found.sid, 'j').then((p) => p && p.reveal), ctl, 1000, 120000);
      const YS = unb64u(r.y), cS = unb64u(found.c);
      if (!same(await commit(YS, unb64u(r.n || '')), cS)) throw xerr('commit');    // the sender's key is the one it committed to
      const iS = cleanInfo(found.info);
      const T = await transcript(found.sid, cS, YS, E.pub, iS, info);
      const keys = await deriveKeys(await dh(E.priv, YS), T, null);
      return {ch: Channel(relay, found.sid, 'j', 'recv', keys, ctl), peer: iS, check: keys.check};
    }
    throw last && last.status === 404 ? xerr('code') : last && last.code === 'network' ? xerr('network') : xerr('no_relay');
  }
  // Path B (QR): the RECEIVER opens and shows '#xfer=<sid>.<k>'; the SENDER scans it and joins with a MAC.
  async function receiverOpenQr(info, fetchFn) {
    const k = rand(16), E = await genKey();
    const {relay, opened} = await relayOpen('recv', cleanInfo(info), null, fetchFn);
    return {relay, sid: opened.sid, k, E, url: qrUrl(opened.sid, k)};
  }
  async function receiverWaitQr(q, info, ctl) {
    const j = await until(() => q.relay.peer(q.sid, 'o').then((p) => p && p.join), ctl, 1200);
    const YS = unb64u(j.y), iS = cleanInfo(j.info);
    if (!same(await macS(q.k, q.sid, YS, iS), unb64u(j.mac || ''))) { q.relay.end(q.sid); throw xerr('mac'); }   // the joiner learns it at once (404)
    await q.relay.reveal(q.sid, {y: b64u(q.E.pub), mac: b64u(await macR(q.k, q.sid, YS, q.E.pub, info)), info: cleanInfo(info)});
    const T = await transcript(q.sid, null, YS, q.E.pub, iS, info);
    const keys = await deriveKeys(await dh(q.E.priv, YS), T, q.k);
    return {ch: Channel(q.relay, q.sid, 'o', 'recv', keys, ctl), peer: iS, check: ''};
  }
  async function senderByQr(text, info, ctl, fetchFn) {
    const p = parseQr(text);
    if (!p) throw xerr('qr');
    let last = null;
    for (const b of bases()) {
      const relay = Relay(b, fetchFn), E = await genKey();
      try { await relay.join(p.sid, {y: b64u(E.pub), info: cleanInfo(info), mac: b64u(await macS(p.k, p.sid, E.pub, info))}); }
      catch (e) { last = e; continue; }
      const r = await until(() => relay.peer(p.sid, 'j').then((x) => x && x.reveal), ctl, 1000, 120000);
      const YR = unb64u(r.y), iR = cleanInfo(r.info);
      if (!same(await macR(p.k, p.sid, E.pub, YR, iR), unb64u(r.mac || ''))) throw xerr('mac');
      const T = await transcript(p.sid, null, E.pub, YR, info, iR);
      const keys = await deriveKeys(await dh(E.priv, YR), T, p.k);
      return {ch: Object.assign(Channel(relay, p.sid, 'j', 'send', keys, ctl), {peer: iR}), peer: iR, check: ''};
    }
    throw last && last.status === 404 ? xerr('gone') : xerr('no_relay');
  }
  function qrUrl(sid, k) {
    let base = 'https://bennymat93.github.io/TeleNova/web/';
    try { if (root.location && /^https:/.test(root.location.origin)) base = root.location.origin + root.location.pathname; } catch (e) { /* the site */ }
    return base + '#xfer=' + sid + '.' + b64u(k);
  }
  function parseQr(text) {
    const m = /(?:#xfer=|bnstream:\/\/xfer\/)([0-9a-f]{32})\.([A-Za-z0-9_-]{22})\b/.exec(String(text || ''));
    if (!m) return null;
    const k = unb64u(m[2]);
    return k.length === 16 ? {sid: m[1], k} : null;
  }

  // ------------------------------------------------------------------------------------------ what travels
  // One classification for every key, found at run time (nothing is a hand list of what to copy).
  // NEVER: sign-ins of this device, ids, caches, markers. DEVICE: this device's own choices (the receiver keeps its
  // values). SAME_SHELL: only between two devices of one type. Everything else is copied.
  const NEVER_RX = [/^tg_session$/, /^tg_pending$/, /^tg_flood$/, /^helper_token$/, /^gd/, /^gdrive_token/, /^port$/, /^debug$/,
    /^synced$/, /^sync_meta$/, /^sync_local/, /^sync_state/, /^rd_dead/, /^iptv_probe/, /^tgsearch/, /^aisubs:/, /^subsai:/, /_cache$/,
    /^stream_/, /^ai_park$/, /^install_seen$/, /^tv_offer$/, /_done$/, /^brand_ver$/, /^player_ver$/, /^brand_offer$/, /^deps_zip$/,
    /^wizard_shown$/, /^device_id$/, /^shell$/, /^setup$/, /^xfer_/, /^tg_auto$/, /^lock$/, /^tab_lock/, /^pin_tries$/,
    // 7.0.2: Real-Debrid verdicts and link memory are about this device's account state (TNRdv.NEVER_KEYS)
    /^rd_verdicts$/, /^rdv_added$/, /^rd_journal$/, /^tb_journal$/, /^tb_xadd$/, /^rd_packs$/, /^tb_mem$/, /^rd_stats$/, /^src_linkmem$/, /^src_linktest$/, /^src_health$/,
    // 7.0.3: My-sources tokens / passwords stay on the device (sealed sync only, mysources HOOKS 7); the error log and
    // boot record are local (safe HOOKS X1); YouTube verdicts are a cache
    /^mysrc_tokens$/, /^errlog$/, /^boot$/, /^src_ytchk$/, /^sources_addon_(man|health)$/, /^nuvio_health$/];
  const DEVICE_RX = [/^device$/, /^zoom$/, /^lite$/, /^pl_perf$/, /^net_bw/, /^player_vol$/, /^osk_/, /^readahead$/, /^cache_mb$/,
    /^max_mbit$/, /^device_profile$/, /^ui_sounds$/, /^open_on_start$/, /^sub_server$/, /^fit_(cal|offer)$/];   // 11.15: + this screen's fit
  const SAME_SHELL_RX = [/^home_rows(_v)?$/, /^clip_hist$/];
  const bare = (key) => String(key).replace(/^(bn_|tn_)/, '');
  function classify(key) {
    const k = bare(key);
    if (NEVER_RX.some((r) => r.test(k))) return 'never';
    if (DEVICE_RX.some((r) => r.test(k))) return 'device';
    if (SAME_SHELL_RX.some((r) => r.test(k))) return 'same_shell';
    return 'copy';
  }
  const CFG_DEVICE = ['device', 'zoom', 'lite', 'player_vol', 'ui_sounds', 'open_on_start', 'readahead', 'cache_mb', 'max_mbit', 'helper_token',
    'player_engine'];   // 11.7.0: the video player of this device (a phone's 'web' must not reach a TV box)
  const IDB_DBS = [{name: 'tn_tmlib', label: 'tmlib', optional: true, on: true}, {name: 'tn_ai', label: 'aicache', optional: true, maxOn: 5 * 1024 * 1024}];

  // IndexedDB, generically: every store, keys and values (bytes and Blobs as base64)
  async function packVal(v) {
    if (v instanceof Uint8Array || v instanceof ArrayBuffer) return {__u8: b64u(new Uint8Array(v))};
    if (typeof Blob !== 'undefined' && v instanceof Blob) return {__blob: b64u(new Uint8Array(await v.arrayBuffer())), type: v.type};
    if (Array.isArray(v)) { const o = []; for (const x of v) o.push(await packVal(x)); return o; }
    if (v && typeof v === 'object' && !(v instanceof Date)) { const o = {}; for (const k of Object.keys(v)) o[k] = await packVal(v[k]); return o; }
    return v;
  }
  function unpackVal(v) {
    if (Array.isArray(v)) return v.map(unpackVal);
    if (v && typeof v === 'object') {
      if (typeof v.__u8 === 'string') return unb64u(v.__u8);
      if (typeof v.__blob === 'string') return typeof Blob !== 'undefined' ? new Blob([unb64u(v.__blob)], {type: v.type || ''}) : unb64u(v.__blob);
      const o = {}; for (const k of Object.keys(v)) o[k] = unpackVal(v[k]); return o;
    }
    return v;
  }
  const idbReq = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  function idbOpen(name) {
    return new Promise((ok) => {
      if (!root.indexedDB) return ok(null);
      let r;
      try { r = root.indexedDB.open(name); } catch (e) { return ok(null); }
      r.onupgradeneeded = () => { try { r.transaction.abort(); } catch (e) { /* a base that did not exist: leave it so */ } };
      r.onsuccess = () => ok(r.result); r.onerror = () => ok(null);
    });
  }
  async function idbDump(name) {
    const db = await idbOpen(name);
    if (!db) return null;
    try {
      const out = {};
      for (const s of Array.from(db.objectStoreNames)) {
        const st = db.transaction(s, 'readonly').objectStore(s);
        const keys = await idbReq(st.getAllKeys()), vals = await idbReq(st.getAll());
        out[s] = {inline: !!st.keyPath, keyPath: st.keyPath || null, rows: []};
        for (let i = 0; i < vals.length; i++) out[s].rows.push(st.keyPath ? [null, await packVal(vals[i])] : [keys[i], await packVal(vals[i])]);
      }
      return out;
    } finally { try { db.close(); } catch (e) { /* closed */ } }
  }
  async function idbLoad(name, dump, replace) {
    const db = await idbOpen(name);
    if (!db) return 0;                               // the module makes its base on first use; the rows wait for next time
    let n = 0;
    try {
      for (const s of Object.keys(dump || {})) {
        if (!db.objectStoreNames.contains(s)) continue;
        const tx = db.transaction(s, 'readwrite'), st = tx.objectStore(s);
        if (replace) st.clear();
        for (const row of dump[s].rows || []) { if (st.keyPath) st.put(unpackVal(row[1])); else st.put(unpackVal(row[1]), row[0]); n++; }
        await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error); });
      }
    } finally { try { db.close(); } catch (e) { /* closed */ } }
    return n;
  }

  // 7.0.3 (resilience X1): the local error log and boot record never leave the device
  const LOCAL_ONLY_RX = /^(?:tn_(errlog|boot)|bn_archscan)$/;
  function lsKeys(ls) { const out = []; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (/^(bn_|tn_)/.test(k) && !LOCAL_ONLY_RX.test(k)) out.push(k); } return out; }
  function deviceInfo() {
    const ua = (root.navigator && navigator.userAgent) || '';
    let kind = 'desktop';
    try { kind = document.documentElement.getAttribute('data-shell') || kind; } catch (e) { /* node */ }
    const shell = root.TeleNovaAndroid || /TeleNovaAndroid/.test(ua) ? 'android' : /BNStreamMac\//.test(ua) ? 'mac' : root.TeleNovaNative || /TeleNovaNative/.test(ua) ? 'ios' : 'web';
    const what = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? (kind === 'tv' ? 'Android TV' : 'Android') : /Mac OS/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Web';
    let ver = '';
    try { ver = String((root.TN && TN.version) || root.BN_VERSION || ''); } catch (e) { /* none */ }
    return {kind, shell, name: what + ' - ' + (shell === 'web' ? 'Web' : 'BN Stream'), ver};   // 11.14.0: ASCII only (see cleanInfo)
  }
  function tgOn() { try { return !!(root.TG && TG.status && TG.status().state === 'on'); } catch (e) { return false; } }
  // 7.1 (fix): the lock check fails closed - without users_ui.js the store's own can() decides, and an owner-locked
  // device whose check throws says no
  function storeLocked() { try { const S = root.TNStore; return !!(S && typeof S.ownerLocked === 'function' && S.ownerLocked()); } catch (e) { return true; } }
  function aclCan(action) {
    try {
      const A = root.TNUsersAcl;
      if (A && typeof A.can === 'function') return A.can(action, null) !== false;
      const S = root.TNStore;
      if (S && typeof S.can === 'function') return S.can(action, null) !== false;
      return !storeLocked();
    } catch (e) { return false; }
  }

  // the payload of this device; sections: {settings, stores, tmlib, aicache}
  async function collect(opts, env) {
    opts = opts || {};
    const ls = (env && env.ls) || root.localStorage, me = (env && env.info) || deviceInfo();
    const stores = {}, cfg = {};
    let cfgAll = {};
    try { cfgAll = JSON.parse(ls.getItem('bn_cfg') || '{}') || {}; } catch (e) { cfgAll = {}; }
    for (const k of Object.keys(cfgAll)) if (!CFG_DEVICE.includes(k)) cfg[k] = cfgAll[k];
    const skipped = {never: 0, device: 0};
    for (const k of lsKeys(ls)) {
      if (k === 'bn_cfg') continue;
      const c = classify(k);
      if (c === 'never' || c === 'device') { skipped[c]++; continue; }
      if (opts.stores === false) continue;
      stores[k] = {v: ls.getItem(k), c};
    }
    // 7.1 (fix): which sections were sent - a Replace on the receiver touches only those
    const p = {v: 1, app: 'tn-xfer', from: me, sections: {settings: opts.settings !== false, stores: opts.stores !== false}, web: {cfg: opts.settings === false ? {} : cfg, stores, idb: {}}, tg: {on: tgOn()}, skipped};
    if (!(env && env.noIdb)) {
      for (const d of IDB_DBS) {
        if (opts[d.label] === false) continue;
        const dump = await idbDump(d.name).catch(() => null);
        if (!dump) continue;
        if (d.maxOn && JSON.stringify(dump).length > d.maxOn && opts[d.label] !== true) continue;
        p.web.idb[d.name] = dump;
      }
    }
    p.manifest = await manifest(p);
    return p;
  }
  async function manifest(p) {
    const m = {};
    const put = async (name, obj, count) => { m[name] = {count, sha256: b64u(await sha256(JSON.stringify(obj)))}; };
    await put('settings', p.web.cfg, Object.keys(p.web.cfg).length);
    await put('stores', p.web.stores, Object.keys(p.web.stores).length);
    for (const d of Object.keys(p.web.idb)) { const s = p.web.idb[d]; await put(d, s, Object.keys(s).reduce((n, k) => n + s[k].rows.length, 0)); }
    return m;
  }
  const counts = (man) => { const o = {}; for (const k of Object.keys(man || {})) o[k] = man[k].count; return o; };

  // merge two stored values: arrays are joined (the receiver's first, then what it lacks), objects take the
  // sender's values, anything else the sender's
  function mergeText(mine, theirs) {
    if (mine == null) return theirs;
    let a, b;
    try { a = JSON.parse(mine); b = JSON.parse(theirs); } catch (e) { return theirs; }
    if (Array.isArray(a) && Array.isArray(b)) {
      const seen = new Set(a.map((x) => JSON.stringify(x))), out = a.slice();
      for (const x of b) { const s = JSON.stringify(x); if (!seen.has(s)) { seen.add(s); out.push(x); } }
      return JSON.stringify(out);
    }
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) return JSON.stringify(Object.assign({}, a, b));
    return theirs;
  }
  // 11.7.0: Continue watching (bn_marks: {v, u: {<user id>: {items: {key: item}, hist: {key: entry}}}}, marks.js). The
  // shallow join above took the sender's whole 'u', so a Merge wiped the marks of every profile of this device. Here:
  // per user, per video - the later item (at) and the later History entry (last) win, and a video one side watched to
  // the end (hist.done) after the other side's mark does not come back into Continue watching.
  function marksMergeFn() {                       // 11.9.0: websync.js marksMerge, or null (not loaded)
    try {
      if (root.TN && root.TN.WebSync && typeof root.TN.WebSync.marksMerge === 'function') return root.TN.WebSync.marksMerge;
      const node = typeof module === 'object' && module.exports && typeof require === 'function';
      const W = node ? require('./websync.js') : root.WebSync, SD = node ? require('./syncdoc.js') : root.SyncDoc;
      const ws = W && SD && typeof W.make === 'function' ? W.make(SD) : null;
      return ws && typeof ws.marksMerge === 'function' ? ws.marksMerge : null;
    } catch (e) { return null; }
  }
  function mergeMarks(mine, theirs) {
    let a, b;
    try { a = JSON.parse(mine); b = JSON.parse(theirs); } catch (e) { return mergeText(mine, theirs); }
    const dict = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
    if (!dict(a) || !dict(a.u)) return theirs;
    if (!dict(b) || !dict(b.u)) return mine;
    // 11.9.0: the sync's own merge (websync.js marksMerge) - the one below kept only items and hist, so a Merge
    // wiped this device's tombstones (gone: removed videos came back), its Google Drive outbox (out: finished viewings
    // never archived) and what Drive already took (sent)
    const mm = marksMergeFn();
    if (mm) { try { return JSON.stringify(mm(a, b, null, Date.now())); } catch (e) { /* the plain merge below */ } }
    const out = {v: 1, u: {}};
    const num = (x) => (Number(x) > 0 ? Number(x) : 0);
    for (const uid of Object.keys(a.u).concat(Object.keys(b.u))) {
      if (out.u[uid]) continue;
      const x = dict(a.u[uid]) ? a.u[uid] : {}, y = dict(b.u[uid]) ? b.u[uid] : {};
      const xi = dict(x.items) ? x.items : {}, yi = dict(y.items) ? y.items : {}, xh = dict(x.hist) ? x.hist : {}, yh = dict(y.hist) ? y.hist : {};
      const hist = Object.assign({}, xh);
      for (const k of Object.keys(yh)) if (dict(yh[k]) && (!dict(hist[k]) || num(yh[k].last) > num(hist[k].last))) hist[k] = yh[k];
      const items = {};
      for (const k of Object.keys(xi).concat(Object.keys(yi))) {
        const p = dict(xi[k]) ? xi[k] : null, q = dict(yi[k]) ? yi[k] : null;
        const it = p && q ? (num(q.at) > num(p.at) ? q : p) : p || q;
        if (!it) continue;
        const h = hist[k];
        if (dict(h) && num(h.done) && num(h.done) >= num(it.at)) continue;   // finished after this mark: stays out
        items[k] = it;
      }
      // 11.9.0: (without websync.js) the tombstones, the Drive outbox and what Drive took are kept from both sides
      const maxOf = (p, q) => { const o = {}; for (const g of [p, q]) if (dict(g)) for (const k of Object.keys(g)) if (num(g[k]) > num(o[k])) o[k] = num(g[k]); return o; };
      const gone = maxOf(x.gone, y.gone), sent = maxOf(x.sent, y.sent), ob = Object.assign({}, dict(y.out) ? y.out : {});
      if (dict(x.out)) for (const k of Object.keys(x.out)) if (dict(x.out[k]) && (!dict(ob[k]) || num(x.out[k].done) >= num(ob[k].done))) ob[k] = x.out[k];
      for (const k of Object.keys(items)) if (num(gone[k]) >= num(items[k].at)) delete items[k];
      out.u[uid] = {items, hist, gone, out: ob, sent};
    }
    return JSON.stringify(out);
  }
  // 11.13.0: Replace for Continue watching: each profile that came is replaced by the sender's copy; a profile that did
  // not come keeps its own (as the profiles do, 7.1); a replaced profile keeps its finished viewings still waiting for
  // Google Drive (out) that the sender neither has nor took (sent) - they exist nowhere else
  function replaceMarks(mine, theirs) {
    let a, b;
    try { a = JSON.parse(mine); b = JSON.parse(theirs); } catch (e) { return theirs; }
    const dict = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
    if (!dict(b) || !dict(b.u)) return mine != null ? mine : theirs;
    if (!dict(a) || !dict(a.u)) return theirs;
    const num = (x) => (Number(x) > 0 ? Number(x) : 0);
    const out = {v: 1, u: Object.assign({}, a.u)};
    for (const uid of Object.keys(b.u)) {
      const y = dict(b.u[uid]) ? Object.assign({}, b.u[uid]) : {}, x = dict(a.u[uid]) ? a.u[uid] : {};
      if (dict(x.out)) {
        const ob = Object.assign({}, dict(y.out) ? y.out : {}), sent = dict(y.sent) ? y.sent : {};
        for (const k of Object.keys(x.out)) if (dict(x.out[k]) && !dict(ob[k]) && !(num(sent[k]) >= num(x.out[k].done))) ob[k] = x.out[k];
        y.out = ob;
      }
      out.u[uid] = y;
    }
    return JSON.stringify(out);
  }
  // 11.14.0: resume points ({key: {t, d, at}}): per video the later stop (at) wins, in Merge and in Replace
  const RESUME_RX = /^bn_player_resume(?:_[A-Za-z0-9]{1,16})?$/;
  function mergeResume(mine, theirs) {
    if (mine == null) return theirs;
    let a, b;
    try { a = JSON.parse(mine); b = JSON.parse(theirs); } catch (e) { return mine; }
    const dict = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
    if (!dict(b)) return mine;
    if (!dict(a)) return theirs;
    const at = (x) => (dict(x) && Number(x.at) > 0 ? Number(x.at) : 0), out = Object.assign({}, a);
    for (const k of Object.keys(b)) if (!(k in out) || at(b[k]) > at(out[k])) out[k] = b[k];
    return JSON.stringify(out);
  }
  // 11.9.0: the resume points (bn_player_resume, player.js) are the ACTIVE profile's, the others' wait in
  // bn_player_resume_<uid> (store.js swapResume). A transfer copied the sender's active profile's points into the
  // receiver's active profile (another user's places, then kept under that user at the next switch). Each set now
  // goes to its own profile here: the sender's plain key belongs to the sender's bn_user, and the receiver's active
  // profile's set lands in the plain key. A set of a profile not kept here (or, without owner rights on a locked
  // device, of another profile) does not come in.
  function resumeByUser(web, ls, env, blind, sentUser, sentUsers) {   // 11.13.0: + sentUsers (bn_users as sent)
    const S0 = (web && web.stores) || {}, RX = /^bn_player_resume(?:_([A-Za-z0-9]{1,16}))?$/;
    if (!Object.keys(S0).some((k) => RX.test(k))) return web;
    const uidOf = (raw) => { try { const v = JSON.parse(raw); return typeof v === 'string' && /^[A-Za-z0-9]{1,16}$/.test(v) ? v : ''; } catch (e) { return ''; } };
    let from = sentUser && typeof sentUser.v === 'string' ? uidOf(sentUser.v) : '';
    // 11.13.0: a device whose profile was never switched has no bn_user (store.js current() falls back to the first live
    // profile, 'u1' when none is listed): its points were given to no one, so a plain one-profile transfer lost them all
    if (!from && sentUsers !== undefined) {
      let us = null;
      try { us = sentUsers && typeof sentUsers.v === 'string' ? JSON.parse(sentUsers.v) : null; } catch (e) { us = null; }
      const first = Array.isArray(us) ? us.find((u) => u && typeof u === 'object' && !Number(u.deleted || 0) && /^[A-Za-z0-9]{1,16}$/.test(String(u.id))) : null;
      from = first ? String(first.id) : Array.isArray(us) && us.length ? '' : 'u1';
    }
    let here = '';
    try { const St = root.TNStore; here = !(env && env.ls) && St && typeof St.current === 'function' ? St.current() : uidOf(ls.getItem('bn_user')) || 'u1'; } catch (e) { here = ''; }
    let live = null;                               // the profiles kept here once the transfer is in (null: unknown)
    try {
      const v = S0.bn_users && typeof S0.bn_users.v === 'string' && S0.bn_users.final ? S0.bn_users.v : ls.getItem('bn_users');
      const us = v ? JSON.parse(v) : null;
      if (Array.isArray(us) && us.length) live = new Set(us.filter((u) => u && typeof u === 'object' && !Number(u.deleted || 0)).map((u) => String(u.id)));
    } catch (e) { live = null; }
    let owner = !blind;
    try { if (root.TNUsersAcl && typeof root.TNUsersAcl.isOwner === 'function') owner = !!root.TNUsersAcl.isOwner(); } catch (e) { owner = false; }
    const stores = {};
    for (const k of Object.keys(S0)) if (!RX.test(k)) stores[k] = S0[k];
    for (const k of Object.keys(S0)) {
      const m = RX.exec(k);
      if (!m) continue;
      const uid = m[1] || from;
      if (!uid || !here) continue;                 // an older sender's points of an unknown profile: given to no one
      if (uid !== here && (!owner || (live && !live.has(uid)))) continue;
      stores[uid === here ? 'bn_player_resume' : 'bn_player_resume_' + uid] = S0[k];
    }
    return Object.assign({}, web, {stores});
  }
  // put the payload in this browser. mode 'merge' (default) or 'replace'. Both keep NEVER / DEVICE keys and the
  // Telegram session of this device; tg_api is never overwritten while this device's Telegram is signed in.
  async function apply(p, mode, env) {
    if (!p || p.app !== 'tn-xfer' || p.v !== 1) throw xerr('payload');
    const ls = (env && env.ls) || root.localStorage, me = (env && env.info) || deviceInfo(), signedIn = env && 'tgOn' in env ? env.tgOn : tgOn();
    let web = p.web || {};
    // 7.1 (cross-check): the lock module is loaded on demand (the Users page) - a transfer must not skip it
    if (!root.TNUsersAcl && root.TN && TN.loadScript && !(env && env.noAclLoad)) { try { await TN.loadScript('users_ui.js'); } catch (e) { /* no lock module */ } }
    try {                                            // the users lock decides which users' data may come in
      const A = root.TNUsersAcl;
      if (A && typeof A.filterIncoming === 'function') { const f = A.filterIncoming(web); if (f && typeof f === 'object' && f.stores) web = f; }
    } catch (e) { /* the lock module failed: the fail-closed rule below */ }
    // 7.1 (fix): no lock module on an owner-locked device -> profiles, their data and the lock never come in
    const aclBlind = !root.TNUsersAcl && (env && 'locked' in env ? !!env.locked : storeLocked());
    { const sent0 = (p.web || {}).stores || {};      // 11.9.0 (bn_user: as sent, the lock filter drops it); 11.13.0: + bn_users as sent
      web = resumeByUser(web, ls, env, aclBlind, sent0.bn_user, sent0.bn_users || null); }
    // 7.1 (fix): a section the sender did not send is never wiped by Replace (old senders: an empty one was not sent)
    const sec = p.sections || {};
    const sentStores = 'stores' in sec ? sec.stores !== false : Object.keys(web.stores || {}).length > 0;
    const sentCfg = 'settings' in sec ? sec.settings !== false : Object.keys(web.cfg || {}).length > 0;
    const snap = {};
    for (const k of lsKeys(ls)) snap[k] = ls.getItem(k);
    const same = p.from && p.from.kind === me.kind;
    const done = {settings: 0, stores: 0}, manual = [];
    // 7.0.2 (fix 4): the IndexedDB bases this transfer touches go into the undo snapshot too; a base over its cap is
    // not kept, and then Replace is off for it (rows are merged, nothing is wiped) and the list says so
    const idbUndo = {}, idbNoReplace = {};
    if (!(env && env.noIdb)) {
      for (const d of Object.keys(web.idb || {})) {
        const spec = IDB_DBS.find((x) => x.name === d) || {};
        const cap = (env && env.idbCap) || spec.maxOn || 20 * 1024 * 1024;
        let dump = null;
        try { dump = await ((env && env.idbDump) || idbDump)(d); } catch (e) { dump = null; }
        if (dump && JSON.stringify(dump).length > cap) { idbNoReplace[d] = true; manual.push({id: 'idb_undo', why: d}); } else if (dump) idbUndo[d] = dump;
      }
    }
    if (!(env && env.noUndo)) await ((env && env.saveUndo) || saveUndo)(snap, idbUndo).catch(() => null);
    // 7.0.2 (fix 3): a full storage half way leaves this browser as it was (the snapshot is in memory), and the
    // error says the Undo is still there
    const restoreSnap = () => {
      for (const k of Object.keys(snap)) { try { if (ls.getItem(k) !== snap[k]) ls.setItem(k, snap[k]); } catch (e) { /* best effort */ } }
      for (const k of lsKeys(ls)) if (!(k in snap)) { try { ls.removeItem(k); } catch (e) { /* best effort */ } }
    };
    const quota = (e) => { restoreSnap(); const q = xerr('quota'); q.undo = true; q.cause = e; return q; };
    const isQuota = (e) => !!e && (e.code === 'QUOTA' || e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
    try {
    if (mode === 'replace' && sentStores) {
      for (const k of lsKeys(ls)) {
        if (k === 'bn_cfg') continue;
        const c = classify(k);
        if (/^bn_(acl|users|user|data_.*)$/.test(k)) continue;   // 7.1: profiles and the lock are merged, never wiped by Replace
        // 11.13.0: a profile's Continue watching (bn_marks, every profile in one store) and resume points kept aside
        // (bn_player_resume_<uid>) are that profile's data (11.7.0) - a Replace kept the profile but wiped them
        if (k === 'bn_marks' || /^bn_player_resume_./.test(k)) continue;
        if ((c === 'copy' || (c === 'same_shell' && same)) && !(k in (web.stores || {}))) ls.removeItem(k);
      }
    }
    for (const k of Object.keys(web.stores || {})) {
      const it = web.stores[k];
      if (!it || typeof it.v !== 'string') continue;
      const c = classify(k);
      if (c === 'never' || c === 'device') continue;   // a sender of another version may still send them
      if (c === 'same_shell' && !same) continue;
      if (k === 'bn_tg_api' && signedIn && ls.getItem(k)) continue;
      if (k === 'bn_user') continue;                 // 7.1: the active profile is this device's (and may be locked here)
      // 7.1: users / acl / lists already merged by TNUsersAcl.filterIncoming are final; without the lock module the
      // acl never comes in as a plain value (a sender's owner / PINs would replace this device's)
      if (k === 'bn_acl' && !it.final) continue;
      if (aclBlind && /^bn_(acl|users|data_.*)$/.test(k)) continue;
      // 11.13.0: Replace takes the marks of the profiles that came (the lock filter's choice), per profile: the other
      // profiles' marks and the Drive outbox stay (the whole store was replaced: a kept profile lost its Continue watching)
      // 11.14.0 (owner: "always merge"): Continue watching and the resume points are merged in Replace too - the
      // later mark / History entry / stop point of each video wins, nothing of this device is dropped
      ls.setItem(k, k === 'bn_marks' && !it.final ? mergeMarks(ls.getItem(k), it.v)
        : RESUME_RX.test(k) && !it.final ? mergeResume(ls.getItem(k), it.v)
        : it.final || mode === 'replace' ? it.v : mergeText(ls.getItem(k), it.v));   // 11.7.0: marks per user
      done.stores++;
    }
    } catch (e) { if (isQuota(e)) throw quota(e); throw e; }
    let mine = {};
    try { mine = JSON.parse(ls.getItem('bn_cfg') || '{}') || {}; } catch (e) { mine = {}; }
    let theirs = Object.assign({}, sentCfg ? web.cfg || {} : {});
    // 9.0.2: from Kodi, web.cfg holds the add-on's own setting ids (all text): only the ids this browser already has
    // come in, in this browser's types (true/false, numbers)
    if (p.from && p.from.kind === 'kodi') {
      const t2 = {};
      for (const k of Object.keys(theirs)) {
        if (!(k in mine) || typeof theirs[k] !== 'string') continue;
        const was = mine[k], v = theirs[k];
        if (typeof was === 'boolean') { if (v === 'true' || v === 'false') t2[k] = v === 'true'; }
        else if (typeof was === 'number') { if (v !== '' && isFinite(Number(v))) t2[k] = Number(v); }
        else if (typeof was === 'string') t2[k] = v;
      }
      theirs = t2;
    }
    for (const k of CFG_DEVICE) delete theirs[k];
    if (theirs.ai_pc_boost != null && me.kind !== 'desktop') delete theirs.ai_pc_boost;   // a PC setting
    const keep = {};
    for (const k of CFG_DEVICE) if (k in mine) keep[k] = mine[k];
    if (!('device' in keep)) keep.device = 'auto';
    const out = Object.assign({}, mode === 'replace' && sentCfg ? {} : mine, theirs, keep);
    // 7.0.2 (fix 2): the page's own settings object follows (TN.settings.importAll), so the next settings change
    // cannot write the old values back over what came in; tests / a page without it write bn_cfg directly
    const imp = !(env && env.ls) && root.TN && TN.settings && typeof TN.settings.importAll === 'function' ? TN.settings.importAll : null;
    try {
      if (imp) imp(out, 'replace'); else ls.setItem('bn_cfg', JSON.stringify(out));
    } catch (e) { if (isQuota(e)) throw quota(e); throw e; }
    done.settings = Object.keys(theirs).length;
    for (const d of Object.keys(web.idb || {})) {
      try { done[d] = env && env.noIdb ? 0 : await idbLoad(d, web.idb[d], mode === 'replace' && !idbNoReplace[d]); } catch (e) { manual.push({id: 'idb', why: d}); }
    }
    // what could not move: each item has a one-tap action in openManual()
    if (p.tg && p.tg.on && !signedIn) manual.push({id: 'telegram'});
    if (theirs.gdrive_web_client || Object.keys(web.stores || {}).some((k) => /gdrive/.test(k))) manual.push({id: 'gdrive'});
    if (theirs.helper) manual.push({id: 'helper'});
    if (theirs.subs_server_url) manual.push({id: 'subs', url: String(theirs.subs_server_url)});
    if (p.skipped && p.skipped.device) manual.push({id: 'device', n: p.skipped.device});
    try { ls.setItem('bn_xfer_manual', JSON.stringify({at: Date.now(), from: p.from || {}, items: manual})); } catch (e) { /* the list is also returned */ }
    return {done, manual, manifest: await manifest({web: {cfg: web.cfg || {}, stores: filterSent(web.stores, ls), idb: web.idb || {}}})};
  }
  // the stores as they landed (for the sender's comparison)
  function filterSent(stores, ls) { const o = {}; for (const k of Object.keys(stores || {})) if (ls.getItem(k) != null) o[k] = stores[k]; return o; }

  // the undo snapshot (24 hours), in IndexedDB tn_xfer_undo
  function undoDb() {
    return new Promise((ok, no) => {
      if (!root.indexedDB) return no(xerr('no_idb'));
      // 7.0.3 (resilience I1): never hangs - blocked or silent for 4 s = no undo (the caller's "no undo" path)
      if (root.TNSafe && TNSafe.openIdb) {
        return TNSafe.openIdb(root.indexedDB, 'tn_xfer_undo', 1, {timeout: 4000, upgrade: (d) => { if (!d.objectStoreNames.contains('snap')) d.createObjectStore('snap'); }})
          .then((db) => (db ? ok(db) : no(xerr('no_idb'))), () => no(xerr('no_idb')));
      }
      let r;
      try { r = root.indexedDB.open('tn_xfer_undo', 1); } catch (e) { return no(xerr('no_idb')); }
      const to = setTimeout(() => no(xerr('no_idb')), 4000);
      r.onupgradeneeded = () => r.result.createObjectStore('snap');
      r.onsuccess = () => { clearTimeout(to); const db = r.result; db.onversionchange = () => { try { db.close(); } catch (e) { /* closed */ } }; ok(db); };
      r.onerror = () => { clearTimeout(to); no(r.error); };
      r.onblocked = () => { clearTimeout(to); no(xerr('no_idb')); };
    });
  }
  async function saveUndo(snap, idb) {
    const db = await undoDb(); const tx = db.transaction('snap', 'readwrite');
    tx.objectStore('snap').put({at: Date.now(), data: snap, idb: idb || {}}, 'last');
    await new Promise((ok) => { tx.oncomplete = ok; tx.onerror = ok; }); db.close();
  }
  // 7.0.2 (fixes 3, 4): writes first, then removes (a full storage mid-way loses nothing more), then the IndexedDB
  // bases the transfer touched are put back. env (tests): {ls, snap, idbLoad}.
  async function undo(env) {
    let v = env && env.snap;
    if (!v) {
      const db = await undoDb();
      v = await idbReq(db.transaction('snap', 'readonly').objectStore('snap').get('last'));
      db.close();
    }
    if (!v || Date.now() - v.at > 86400000) return false;
    const ls = (env && env.ls) || root.localStorage;
    for (const k of Object.keys(v.data)) { if (ls.getItem(k) !== v.data[k]) ls.setItem(k, v.data[k]); }
    for (const k of lsKeys(ls)) if (!(k in v.data) && classify(k) !== 'never') ls.removeItem(k);
    const load = (env && env.idbLoad) || idbLoad;
    for (const d of Object.keys(v.idb || {})) { try { await load(d, v.idb[d], true); } catch (e) { /* that base stays as the transfer left it */ } }
    return true;
  }

  // ------------------------------------------------------------------------------------------ the sessions
  // sender, after the handshake and (code path) the confirmed check
  async function runSender(ch, opts, ui) {
    if (!aclCan('transfer')) {
      const A = root.TNUsersAcl;
      if (!(A && typeof A.unlock === 'function' && await A.unlock(null).catch(() => false))) throw xerr('locked');
    }
    ui.status('x_collect');
    const toKodi = !!(ch.peer && ch.peer.kind === 'kodi');
    // 9.0.2: Kodi takes the settings only (its lists and profiles move with Sync): the rest is not sent
    const p = await collect(toKodi ? Object.assign({}, opts, {stores: false, tmlib: false, aicache: false}) : opts);
    await ch.send({t: 'preview', from: p.from, counts: counts(p.manifest), tg: p.tg});
    ui.status('x_wait_ok');
    const ready = await ch.expect('ready');
    ui.status('x_sending');
    await ch.send({t: 'payload', p});
    const got = await ch.expect('applied', 5 * 60000);
    const diff = [];
    for (const k of Object.keys(p.manifest)) {
      const a = p.manifest[k], b = (got.manifest || {})[k];
      if (!b || b.count !== a.count) diff.push(k + ' ' + (b ? b.count : 0) + '/' + a.count);
    }
    if (toKodi) ui.result([], ready.mode, ((got.manifest || {}).settings || {}).count || 0); else ui.result(diff, ready.mode);
    // Telegram: the receiver's fresh login tokens, accepted here (the session never moves)
    if (p.tg.on && root.TG && typeof TG.acceptToken === 'function') {
      const end = Date.now() + 3 * 60000;
      while (Date.now() < end) {
        let m;
        try { m = await ch.recv(end - Date.now()); } catch (e) { break; }
        if (!m || m.t === 'done' || m.t === 'cancel') break;
        if (m.t === 'tg_token' && typeof m.token === 'string') {
          const r = await TG.acceptToken(unb64u(m.token));
          await ch.send({t: 'tg_verdict', ok: !!r.ok, error: r.error || ''});
          if (r.ok) ui.status('x_tg_ok');
        }
      }
    }
    ch.close();
  }
  async function runReceiver(ch, ui) {
    ui.status('x_wait_preview');
    const pv = await ch.expect('preview', 5 * 60000);
    const mode = await ui.preview(pv);               // the user picks Merge / Replace and presses Receive
    await ch.send({t: 'ready', mode});
    ui.status('x_receiving');
    const m = await ch.expect('payload', 10 * 60000);
    const res = await apply(m.p, mode);
    await ch.send({t: 'applied', manifest: res.manifest});
    ui.applied(res);
    if (pv.tg && pv.tg.on && !tgOn() && root.TG && typeof TG.onLoginToken === 'function' && typeof TG.login === 'function') {
      ui.status('x_tg_wait');
      const off = TG.onLoginToken((token) => { ch.send({t: 'tg_token', token: b64u(token)}).catch(() => {}); });
      try {
        const loginP = Promise.resolve(TG.login('qr', true)).catch(() => null);
        const end = Date.now() + 3 * 60000;
        while (Date.now() < end && !tgOn()) await wait(1500);
        await loginP.then(() => null, () => null);
      } finally { off(); }
      ui.status(tgOn() ? 'x_tg_ok' : 'x_tg_manual');
    }
    await ch.send({t: 'done'}).catch(() => null);
  }

  // ------------------------------------------------------------------------------------------ the windows
  // 7.0.2 fix (live check): TN.t(k, undefined) fills %s with "undefined" ("the code works for undefined more"), so
  // an absent argument is not passed at all
  const T = (k, a) => { try { return root.TN && TN.t ? (a === undefined ? TN.t(k) : TN.t(k, a)) : k; } catch (e) { return k; } };
  const tt = (k, a) => { let s = T(k); if (a != null) s = String(s).replace('%s', a); return s; };
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, fn) { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; }
  function css() {
    if (document.getElementById('xf_css')) return;
    const s = el('style'); s.id = 'xf_css';
    s.textContent = '.xf{display:flex;flex-direction:column;gap:12px;max-width:640px;margin:0 auto}.xf_code{font-size:44px;font-weight:700;letter-spacing:10px;text-align:center;direction:ltr}' +
      '.xf_in{font-size:36px;letter-spacing:14px;text-align:center;width:6.5em;max-width:100%;min-height:56px;direction:ltr;background:var(--panel);color:var(--text);border:2px solid var(--muted);border-radius:12px}' +
      '.xf_in:focus-visible{outline:3px solid var(--ring)}.xf_row{display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:center}.xf_qr canvas{background:#fff;width:min(70vw,240px);height:auto}' +
      '.xf_check{font-size:30px;font-weight:700;direction:ltr;text-align:center}.xf_list label{display:flex;gap:8px;align-items:center;margin:6px 0}.xf_list input{width:22px;height:22px}' +
      '.xf_items li{display:flex;justify-content:space-between;gap:10px;align-items:center;margin:8px 0;flex-wrap:wrap}.xf video{width:100%;max-height:50vh;background:#000;border-radius:10px}';
    document.head.append(s);
  }
  function sheet(title) {
    css();
    const box = el('div', 'xf'), h = el('h2', '', title), msg = el('p', 'hint');
    msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite');
    box.append(h);
    const ctl = {stopped: false};
    const close = () => { ctl.stopped = true; };
    if (root.TN && TN.modal) TN.modal(box); else document.body.append(box);
    // the window closed (Back / X): everything it started stops
    if (root.TN && TN.on) { try { TN.on('sheet', (open) => { if (!open) close(); }); } catch (e) { /* stops on its own after 15 minutes */ } }
    const out = {box, msg, ctl, say: (k, a) => { msg.textContent = k ? tt(k, a) : ''; }};
    // 9.0.2: a failure says why and offers one tap to start again (the window is opened afresh)
    out.fail = (e, again) => {
      out.say(errText(e));
      if (!again || e && e.code === 'cancel' || box.querySelector('[data-xf=retry]')) return;
      const b = btn('btn', T('x_retry'), () => { ctl.stopped = true; try { TN.closeModal(); } catch (x) { /* closed */ } setTimeout(again, 0); });
      b.setAttribute('data-xf', 'retry');
      box.insertBefore(b, msg.nextSibling);
      setTimeout(() => { try { b.focus(); } catch (x) { /* not focusable */ } }, 50);
    };
    return out;
  }
  async function drawQr(canvas, text) {
    if (!root.qrcode) await TN.loadScript('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js', 'sha384-8FWZA6BGMXhsfO+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE/NIAkl9z2k');
    const qr = root.qrcode(0, 'M'); qr.addData(text); qr.make();
    const n = qr.getModuleCount(), cell = 5, pad = 4 * cell, g = canvas.getContext('2d');
    canvas.width = canvas.height = n * cell + 2 * pad;
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = '#000';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) g.fillRect(pad + x * cell, pad + y * cell, cell, cell);
  }
  const errText = (e) => {
    const c = (e && e.code) || '';
    return ({code: 'x_e_code', busy: 'x_e_busy', no_relay: 'x_e_relay', commit: 'x_e_auth', mac: 'x_e_auth', seal: 'x_e_auth', timeout: 'x_e_time',
      gone: 'x_e_time', network: 'x_e_net', taken: 'x_e_taken', payload: 'x_e_fail', qr: 'x_e_qr', locked: 'x_e_locked', peer_cancel: 'x_e_peer', no_webcrypto: 'x_e_crypto', quota: 'x_e_quota'})[c] || 'x_e_fail';
  };
  const scanOk = () => typeof root.BarcodeDetector === 'function' && !!(root.navigator && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  // 7.0.3: the code's end time from the relay's exp (ms, or s; missing / bad = 10 minutes) and "m:ss" left - never
  // "undefined" / "NaN:NaN" in the expiry line
  function codeEnd(exp, now) {
    let e = Number(exp);
    if (!(e > 0)) return now + 600000;
    if (e < 1e12) e *= 1000;
    return Math.min(e, now + 600000);
  }
  function leftText(end, now) { const m = Math.max(0, Math.round((end - now) / 1000)) || 0; return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); }
  async function scan(host, ctl) { return scanAny(host, ctl, (x) => !!parseQr(x)); }
  async function scanAny(host, ctl, ok) {
    if (!root.BarcodeDetector || !(root.navigator && navigator.mediaDevices)) throw xerr('qr');
    const det = new root.BarcodeDetector({formats: ['qr_code']});
    const v = el('video'); v.setAttribute('playsinline', ''); v.muted = true;
    host.append(v);
    const stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}, audio: false});
    try {
      v.srcObject = stream; await v.play();
      for (;;) {
        if (ctl.stopped) throw xerr('cancel');
        const codes = await det.detect(v).catch(() => []);
        const hit = codes.map((c) => c.rawValue).find((t) => t && (!ok || ok(t)));
        if (hit) return hit;
        await wait(250);
      }
    } finally { for (const tr of stream.getTracks()) tr.stop(); v.remove(); }
  }
  // check = the 6 digits of the code path: the Receive tap is the receiver's confirmation of them (7.1 fix - a relay
  // that never involved the real sender cannot push settings without the viewer seeing a mismatch and saying yes)
  function receiverUi(s, check) {
    return {
      status: (k) => s.say(k),
      preview: (pv) => new Promise((ok, no) => {
        const c = pv.counts || {}, f = pv.from || {};
        const box = el('div', 'panel');
        box.append(el('p', '', tt('x_from', (f.name || '?') + ' · ' + Object.keys(c).map((k) => T('x_sec_' + k.replace(/^tn_/, '')) + ' ' + c[k]).join(' · '))));
        const lst = el('div', 'xf_list'), mk = (val, key, on) => { const l = el('label'), r = el('input'); r.type = 'radio'; r.name = 'xf_mode'; r.value = val; r.checked = on; l.append(r, el('span', '', T(key))); lst.append(l); return r; };
        const merge = mk('merge', 'x_merge', true); mk('replace', 'x_replace', false);
        const go = btn('btn', check ? tt('x_check_recv_yes', check) : T('x_receive'), () => { go.disabled = true; box.remove(); ok(merge.checked ? 'merge' : 'replace'); });
        box.append(lst, go);
        if (check) box.append(btn('btn ghost', T('x_check_no'), () => { box.remove(); no(xerr('mac')); }));
        s.box.append(box);
        setTimeout(() => { try { go.focus(); } catch (e) { /* not focusable */ } }, 50);
      }),
      applied: (res) => {
        const box = el('div', 'panel');
        box.append(el('p', '', tt('x_done', res.done.settings + res.done.stores)));
        if (res.manual.length) box.append(btn('btn', tt('x_finish', res.manual.length), () => api.openManual()));
        box.append(btn('btn ghost', T('x_reload'), () => { try { root.location.reload(); } catch (e) { /* closed */ } }));
        box.append(btn('btn ghost', T('x_undo'), async () => { if (await undo().catch(() => false)) root.location.reload(); }));
        s.box.append(box);
        try { TN.emit('settings', 'transfer'); } catch (e) { /* the reload shows it */ }
      },
    };
  }
  function senderUi(s) {
    return {
      status: (k) => s.say(k),
      result: (diff, mode, kodiN) => { s.box.append(el('p', '', kodiN != null ? tt('x_to_kodi', kodiN) : diff.length ? tt('x_diff', diff.join(', ')) : T('x_all_ok'))); },
    };
  }

  function openReceive() {
    const s = sheet(T('x_title_recv'));
    const info = deviceInfo();
    const row = el('div', 'xf_row'), left = el('div'), right = el('div', 'xf_qr');
    const inp = el('input', 'xf_in'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.autocomplete = 'off'; inp.maxLength = 4; inp.placeholder = '0000'; inp.dir = 'ltr';
    inp.setAttribute('aria-label', T('x_type_code'));
    left.append(el('p', '', T('x_type_code')), inp);
    const canvas = el('canvas'); canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', T('x_or_scan'));
    right.append(canvas, el('p', 'hint', T('x_or_scan')));
    row.append(left, right);
    const check = el('div', 'xf_check');
    // 7.0.3: a visible way to send FROM this device instead (the receive window is what opens first)
    const sendHere = btn('btn ghost', T('x_send_here'), () => { s.ctl.stopped = true; if (q) { try { q.relay.end(q.sid); } catch (e) { /* gone */ } } try { TN.closeModal(); } catch (e) { /* closed */ } setTimeout(() => api.openSend(), 0); });
    s.box.append(row, check, s.msg, sendHere, btn('btn ghost', T('x_cancel'), () => { s.ctl.stopped = true; try { TN.closeModal(); } catch (e) { /* closed */ } }));
    setTimeout(() => { try { inp.focus(); } catch (e) { /* not focusable */ } }, 60);
    let won = false, q = null;
    const go = async (conn) => {
      if (won) return; won = true;
      row.remove(); sendHere.remove();
      if (conn.check) check.textContent = tt('x_check_recv', conn.check);
      s.say('x_connected', conn.peer.name || '');
      // 7.0.3: on the QR path the sender still has to confirm: say so, not "waiting for the sender"
      const ui = receiverUi(s, conn.check || '');
      if (!conn.check) { const st0 = ui.status; const nm = conn.peer.name || '?'; ui.status = (k) => (k === 'x_wait_preview' ? s.say('x_qr_wait_peer', nm) : st0(k)); }
      try { await runReceiver(conn.ch, ui); } catch (e) {
        s.fail(e, openReceive); conn.ch.send({t: 'cancel'}).catch(() => null);
        if (e && e.undo) s.box.append(btn('btn ghost', T('x_undo'), async () => { if (await undo().catch(() => false)) root.location.reload(); }));
      }
      if (q && conn.ch.sid !== q.sid) q.relay.end(q.sid);
    };
    // path A: the code the sender shows
    // 9.0.2: one lookup at a time - a second input event (TV keyboards, autofill) while the first runs is ignored
    // (it used to look the used-up code up again, say "Code not found" and clear the box mid-transfer)
    let busy = false;
    inp.oninput = async () => {
      if (busy || won) return;
      inp.value = inp.value.replace(/\D+/g, '').slice(0, 4);
      if (inp.value.length !== 4) return;
      busy = true; inp.disabled = true; s.say('x_joining');
      try { await go(await receiverByCode(inp.value, info, s.ctl)); }
      catch (e) {
        if (!won && e.code !== 'cancel') {
          s.say(errText(e));
          if (e.code === 'code' || e.code === 'taken') inp.value = '';   // a wrong code is typed again; a network error keeps it
          inp.disabled = false; try { inp.focus(); } catch (x) { /* not focusable */ }
        }
      } finally { busy = false; }
    };
    inp.onkeydown = (ev) => { if (ev.key === 'Enter' && inp.value.length === 4 && !busy) inp.oninput(); };
    // path B: the QR the sender scans
    receiverOpenQr(info).then(async (qq) => {
      q = qq;
      await drawQr(canvas, q.url).catch(() => { right.remove(); });
      const conn = await receiverWaitQr(q, info, s.ctl);
      if (!won) await go(conn);
    }).catch((e) => {
      if (won || e.code === 'cancel') return;
      right.remove();
      if (e.code === 'busy' || e.code === 'no_relay' || e.code === 'network') s.say(errText(e));   // the code box still works
    });
    return s;
  }

  function openSend(scanned) {
    const s = sheet(T('x_title_send'));
    const info = deviceInfo();
    const code = el('div', 'xf_code', '····'), left = el('p', 'hint'), list = el('div', 'xf_list'), check = el('div', 'xf_check');
    const opts = {settings: true, stores: true, tmlib: true, aicache: false};
    const box = (key, k) => { const l = el('label'), c = el('input'); c.type = 'checkbox'; c.checked = opts[k]; c.onchange = () => { opts[k] = c.checked; }; l.append(c, el('span', '', T(key))); list.append(l); };
    box('x_sec_settings', 'settings'); box('x_sec_stores', 'stores'); box('x_sec_tmlib', 'tmlib'); box('x_sec_ai', 'aicache');
    const scanHost = el('div');
    const intro = el('p', '', T('x_send_intro'));
    s.box.append(intro, code, left, scanHost, list, check, s.msg);
    if (scanOk()) {
      const sb = btn('btn', T('x_scan'), async () => {
        try { await viaQr(await scan(scanHost, s.ctl)); } catch (e) { if (e.code !== 'cancel') s.say(errText(e)); }
      });
      sb.setAttribute('data-xf', 'scan');
      s.box.insertBefore(sb, scanHost);
    }
    const cancelB = btn('btn ghost', T('x_cancel'), () => { s.ctl.stopped = true; try { TN.closeModal(); } catch (e) { /* closed */ } });
    s.box.append(cancelB);
    let won = false, sidA = null, relayA = null, timer = null;
    const send = async (conn) => {
      code.remove(); left.remove(); clearInterval(timer);
      s.say('x_connected', conn.peer.name || '');
      try { await runSender(conn.ch, opts, senderUi(s)); } catch (e) { s.fail(e, () => openSend(null)); conn.ch.send({t: 'cancel'}).catch(() => null); }
    };
    const viaQr = async (text) => {
      if (won) return; won = true;
      // 7.0.3: QR mode says what happens now (no "type this code"), and the scan button goes
      intro.textContent = T('x_send_qr_intro'); code.remove(); left.remove(); clearInterval(timer);
      Array.from(s.box.querySelectorAll('[data-xf=scan]')).forEach((b) => b.remove());
      s.ctl.stopped = true;                          // the code path stops
      const ctl = {stopped: false}; s.ctl = ctl;
      if (relayA && sidA) relayA.end(sidA);
      s.say('x_joining');
      let conn = null;
      try { conn = await senderByQr(text, info, ctl); } catch (e) { s.fail(e, () => openSend(null)); return; }
      // 7.1 (fix): a QR or a '#xfer=' link can be anyone's - nothing leaves this device before a tap that names the peer
      code.remove(); left.remove(); clearInterval(timer);
      s.say('x_qr_confirm', conn.peer.name || '?');
      // 7.0.3: one "don't send" button here - the window's own Cancel is hidden while this question shows
      cancelB.hidden = true;
      const yes = btn('btn', tt('x_qr_yes', conn.peer.name || '?'), () => { yes.remove(); no.remove(); cancelB.hidden = false; send(conn); });
      const no = btn('btn ghost', T('x_qr_no'), () => { yes.remove(); no.remove(); cancelB.hidden = false; conn.ch.send({t: 'cancel'}).catch(() => null); conn.ch.close(); s.say('x_e_peer_no'); });
      s.box.insertBefore(no, s.msg); s.box.insertBefore(yes, no);
      setTimeout(() => { try { no.focus(); } catch (e) { /* not focusable */ } }, 50);
    };
    if (scanned) { viaQr(scanned); return s; }
    senderByCode(info, s.ctl, (c, exp, relay, sid) => {
      code.textContent = c; relayA = relay; sidA = sid;
      const endAt = codeEnd(exp, Date.now());
      const tick = () => { left.textContent = tt('x_code_left', leftText(endAt, Date.now())); };
      tick(); timer = setInterval(tick, 1000);
    }).then((conn) => {
      if (won) return; won = true;
      // the code path: nothing leaves this device until the user sees the same 6 digits on both screens
      check.textContent = conn.check;
      s.say('x_check_send', conn.peer.name || '');
      const yes = btn('btn', tt('x_check_yes', conn.check), () => { yes.remove(); no.remove(); send(conn); });
      const no = btn('btn ghost', T('x_check_no'), () => { yes.remove(); no.remove(); conn.ch.send({t: 'cancel'}).catch(() => null); conn.ch.close(); s.say('x_e_auth'); });
      s.box.insertBefore(no, s.msg); s.box.insertBefore(yes, no);
      setTimeout(() => { try { yes.focus(); } catch (e) { /* not focusable */ } }, 50);
    }).catch((e) => { if (!won && e.code !== 'cancel') { code.textContent = '····'; clearInterval(timer); left.textContent = ''; s.fail(e, () => openSend(null)); } });
    return s;
  }

  function openManual() {
    let st = {items: []};
    try { st = JSON.parse(root.localStorage.getItem('bn_xfer_manual') || '{}') || st; } catch (e) { /* none */ }
    const s = sheet(T('x_title_manual'));
    const ul = el('ul', 'xf_items');
    const acts = {
      telegram: () => ({text: T('x_m_tg'), href: '#/tglogin', ok: tgOn}),
      gdrive: () => ({text: T('x_m_gd'), href: '#/gdrive'}),
      helper: () => ({text: T('x_m_helper'), href: '#/settings'}),
      subs: (it) => ({text: T('x_m_subs'), href: '#/settings', probe: it.url}),
      device: (it) => ({text: tt('x_m_device', it.n || 0)}),
      idb: (it) => ({text: tt('x_m_idb', it.why || '')}),
      idb_undo: (it) => ({text: tt('x_m_idb_undo', it.why || '')}),
    };
    for (const it of st.items || []) {
      const a = (acts[it.id] || (() => ({text: it.id})))(it);
      const li = el('li'), lab = el('span', '', a.text), state = el('span', 'hint');
      li.append(lab);
      if (a.ok && a.ok()) state.textContent = '✓';
      if (a.href) li.append(Object.assign(el('a', 'btn', T('x_m_go')), {href: a.href, onclick: () => { try { TN.closeModal(); } catch (e) { /* the link still goes */ } }}));
      if (a.probe && /^https?:\/\//.test(a.probe)) {
        root.fetch(a.probe.replace(/\/+$/, '') + '/health', {cache: 'no-store'}).then((r) => { state.textContent = r.ok ? '✓' : '✗'; }, () => { state.textContent = '✗'; });
      }
      li.append(state); ul.append(li);
    }
    if (!(st.items || []).length) ul.append(el('li', '', T('x_m_none')));
    s.box.append(ul);
    return s;
  }

  // a page opened by a phone's own camera on the receiver's QR: the fragment goes away at once (it holds k)
  function takeHash(hash) {
    const h = String(hash || '');
    if (!parseQr(h)) return false;
    try { root.history.replaceState(null, '', root.location.pathname + root.location.search + '#/'); } catch (e) { /* kept in memory only */ }
    setTimeout(() => openSend(h), 0);
    return true;
  }

  // ------------------------------------------------------------------------------------------ texts (he / en / ru)
  if (root.TN && TN.i18n && TN.i18n.add) {
    TN.i18n.add({
      he: {m_xfer: 'העברה וסנכרון', ms_xfer: 'כל ההגדרות למכשיר אחר', x_title_recv: 'קבלה ממכשיר אחר', x_title_send: 'שליחה למכשיר אחר', x_title_manual: 'פריטים להשלמה',
        x_type_code: 'הקלידו את הקוד בן 4 הספרות שמופיע במכשיר השולח', x_or_scan: 'או סרקו את הקוד הזה במכשיר השולח', x_send_intro: 'הקלידו את הקוד הזה במכשיר המקבל, או סרקו את הקוד שמופיע בו.',
        x_code_left: 'הקוד בתוקף עוד %s', x_scan: 'סריקת הקוד של המכשיר המקבל', x_cancel: 'ביטול', x_joining: 'מתחבר...', x_connected: 'מחובר אל %s',
        x_check_recv: 'ודאו שבמכשיר השולח מופיע: %s', x_check_send: 'נשלח אל %s. ודאו שבמכשיר המקבל מופיעות אותן 6 ספרות.', x_check_yes: 'במכשיר השני מופיע %s - שלח', x_check_no: 'המספר שונה - עצור',
        x_sec_settings: 'הגדרות ומפתחות', x_sec_stores: 'משתמשים, היסטוריה, מועדפים ורשימות', x_sec_tmlib: 'ספריית התרגומים', x_sec_ai: 'מטמון הכתוביות (AI)', x_sec_aicache: 'מטמון הכתוביות (AI)',
        x_from: 'מאת: %s', x_merge: 'מיזוג עם מה שכבר יש כאן (מומלץ)', x_replace: 'החלפה של מה שיש כאן', x_receive: 'קבלה',
        x_collect: 'אוסף את הנתונים...', x_wait_ok: 'ממתין לאישור במכשיר המקבל...', x_sending: 'שולח...', x_wait_preview: 'ממתין לשולח...', x_receiving: 'מקבל...',
        x_done: 'הועברו %s פריטים. המכשיר הזה שמר את ההגדרות שלו (מסך, נגן, כניסות).', x_finish: 'פריטים להשלמה (%s)', x_reload: 'טעינה מחדש', x_undo: 'ביטול ההעברה',
        x_diff: 'חסרים במכשיר המקבל: %s', x_all_ok: '✓ הכול הגיע', x_tg_wait: 'מחבר את טלגרם דרך המכשיר השולח...', x_tg_ok: 'טלגרם מחובר', x_tg_manual: 'טלגרם: יש להתחבר ידנית (פריטים להשלמה)',
        x_e_code: 'הקוד לא נמצא או שפג תוקפו', x_e_busy: 'יותר מדי ניסיונות מהרשת הזו - נסו שוב בעוד כמה דקות', x_e_relay: 'שרת ההעברה לא זמין', x_e_auth: 'האימות נכשל - ההעברה נעצרה',
        x_e_time: 'פג הזמן - התחילו מחדש', x_e_qr: 'זה לא קוד העברה', x_e_locked: 'רק הבעלים יכול לשלוח', x_e_peer: 'המכשיר השני ביטל', x_e_crypto: 'בדפדפן הזה אין את ההצפנה הדרושה (https)', x_e_quota: 'אין מספיק מקום באחסון של הדפדפן - שום דבר לא השתנה', x_e_fail: 'ההעברה נכשלה',
        x_m_tg: 'טלגרם', x_m_gd: 'Google Drive', x_m_helper: 'שרת העזר / המחשב', x_m_subs: 'שרת הכתוביות', x_m_device: 'הגדרות של המכשיר הזה שלא הועברו: %s', x_m_idb: 'נתונים שלא נשמרו: %s', x_m_idb_undo: 'גדול מדי לביטול, ולכן מוזג ולא הוחלף: %s',
        x_check_recv_yes: 'במכשיר השולח מופיע %s - קבלה', x_qr_confirm: 'לשלוח את כל ההגדרות והמפתחות אל %s?', x_qr_yes: 'שליחה אל %s', x_qr_no: 'לא לשלוח', x_send_qr_intro: 'המכשיר המקבל נסרק. אשרו כדי לשלוח.', x_qr_wait_peer: 'מחובר אל %s – אשרו את השליחה במכשיר השולח', x_send_here: 'שליחה מהמכשיר הזה', x_e_peer_no: 'השליחה בוטלה - שום דבר לא נשלח',
        x_m_go: 'התחברות', x_m_none: 'אין פריטים פתוחים',
        x_retry: 'לנסות שוב', x_e_net: 'החיבור לשרת ההעברה נפל - בדקו את האינטרנט ונסו שוב', x_e_taken: 'מכשיר אחר כבר התחבר לקוד הזה - התחילו מחדש', x_to_kodi: '✓ Kodi קיבל %s הגדרות. רשימות ופרופילים עוברים בסנכרון.'},
      en: {m_xfer: 'Transfer & Sync', ms_xfer: 'Every setting to another device', x_title_recv: 'Receive from another device', x_title_send: 'Send to another device', x_title_manual: 'Items to finish',
        x_type_code: 'Type the 4-digit code shown on the sending device', x_or_scan: 'Or scan this with the sending device', x_send_intro: 'Type this code on the receiving device, or scan the code it shows.',
        x_code_left: 'The code works for %s more', x_scan: 'Scan the receiving device\'s code', x_cancel: 'Cancel', x_joining: 'Connecting...', x_connected: 'Connected to %s',
        x_check_recv: 'Make sure the sending device shows: %s', x_check_send: 'Sending to %s. Make sure the receiving device shows the same 6 digits.', x_check_yes: 'The other device shows %s - send', x_check_no: 'The number differs - stop',
        x_sec_settings: 'Settings and keys', x_sec_stores: 'Users, history, favourites and lists', x_sec_tmlib: 'Translation library', x_sec_ai: 'AI subtitle cache', x_sec_aicache: 'AI subtitle cache',
        x_from: 'From: %s', x_merge: 'Merge with what is here (recommended)', x_replace: 'Replace what is here', x_receive: 'Receive',
        x_collect: 'Collecting...', x_wait_ok: 'Waiting for the receiving device...', x_sending: 'Sending...', x_wait_preview: 'Waiting for the sender...', x_receiving: 'Receiving...',
        x_done: '%s items moved. This device kept its own screen, player and sign-in settings.', x_finish: 'Items to finish (%s)', x_reload: 'Reload', x_undo: 'Undo the transfer',
        x_diff: 'Missing on the receiving device: %s', x_all_ok: '✓ Everything arrived', x_tg_wait: 'Signing Telegram in through the sending device...', x_tg_ok: 'Telegram is signed in', x_tg_manual: 'Telegram: sign in by hand (items to finish)',
        x_e_code: 'Code not found or expired', x_e_busy: 'Too many tries from this network - try again in a few minutes', x_e_relay: 'The transfer server is not reachable', x_e_auth: 'Verification failed - the transfer stopped',
        x_e_time: 'Time ran out - start again', x_e_qr: 'This is not a transfer code', x_e_locked: 'Only the owner can send', x_e_peer: 'The other device cancelled', x_e_crypto: 'This browser lacks the needed encryption (https)', x_e_quota: 'The browser storage is full - nothing was changed', x_e_fail: 'The transfer failed',
        x_m_tg: 'Telegram', x_m_gd: 'Google Drive', x_m_helper: 'Helper server / PC', x_m_subs: 'Subtitle server', x_m_device: 'Settings of this device that did not move: %s', x_m_idb: 'Data not saved: %s', x_m_idb_undo: 'Too large to undo, so it was merged, not replaced: %s',
        x_check_recv_yes: 'The sending device shows %s - receive', x_qr_confirm: 'Send every setting and key to %s?', x_qr_yes: 'Send to %s', x_qr_no: "Don't send", x_send_qr_intro: 'The receiving device was scanned. Confirm to send.', x_qr_wait_peer: 'Connected to %s - confirm the transfer on the sending device', x_send_here: 'Send from this device', x_e_peer_no: 'Cancelled - nothing was sent',
        x_m_go: 'Sign in', x_m_none: 'Nothing left to do',
        x_retry: 'Try again', x_e_net: 'The connection to the transfer server dropped - check the internet and try again', x_e_taken: 'Another device already joined this code - start again', x_to_kodi: '✓ Kodi took %s settings. Lists and profiles move with Sync.'},
      ru: {m_xfer: 'Перенос и синхронизация', ms_xfer: 'Все настройки на другое устройство', x_title_recv: 'Получить с другого устройства', x_title_send: 'Отправить на другое устройство', x_title_manual: 'Что осталось сделать',
        x_type_code: 'Введите 4-значный код с отправляющего устройства', x_or_scan: 'Или отсканируйте этот код отправляющим устройством', x_send_intro: 'Введите этот код на принимающем устройстве или отсканируйте его код.',
        x_code_left: 'Код действует ещё %s', x_scan: 'Сканировать код принимающего устройства', x_cancel: 'Отмена', x_joining: 'Подключение...', x_connected: 'Подключено к %s',
        x_check_recv: 'Убедитесь, что на отправляющем устройстве: %s', x_check_send: 'Отправка на %s. Убедитесь, что на принимающем устройстве те же 6 цифр.', x_check_yes: 'На другом устройстве %s - отправить', x_check_no: 'Число другое - стоп',
        x_sec_settings: 'Настройки и ключи', x_sec_stores: 'Пользователи, история, избранное и списки', x_sec_tmlib: 'Библиотека переводов', x_sec_ai: 'Кэш субтитров (ИИ)', x_sec_aicache: 'Кэш субтитров (ИИ)',
        x_from: 'От: %s', x_merge: 'Объединить с тем, что здесь (рекомендуется)', x_replace: 'Заменить то, что здесь', x_receive: 'Получить',
        x_collect: 'Сбор данных...', x_wait_ok: 'Ожидание принимающего устройства...', x_sending: 'Отправка...', x_wait_preview: 'Ожидание отправителя...', x_receiving: 'Получение...',
        x_done: 'Перенесено элементов: %s. Это устройство сохранило свои настройки экрана, плеера и входа.', x_finish: 'Что осталось сделать (%s)', x_reload: 'Перезагрузить', x_undo: 'Отменить перенос',
        x_diff: 'Не хватает на принимающем устройстве: %s', x_all_ok: '✓ Всё дошло', x_tg_wait: 'Вход в Telegram через отправляющее устройство...', x_tg_ok: 'Telegram подключён', x_tg_manual: 'Telegram: войдите вручную (что осталось сделать)',
        x_e_code: 'Код не найден или истёк', x_e_busy: 'Слишком много попыток из этой сети - повторите через несколько минут', x_e_relay: 'Сервер переноса недоступен', x_e_auth: 'Проверка не прошла - перенос остановлен',
        x_e_time: 'Время вышло - начните заново', x_e_qr: 'Это не код переноса', x_e_locked: 'Отправлять может только владелец', x_e_peer: 'Другое устройство отменило', x_e_crypto: 'В этом браузере нет нужного шифрования (https)', x_e_quota: 'Хранилище браузера заполнено - ничего не изменилось', x_e_fail: 'Перенос не удался',
        x_m_tg: 'Telegram', x_m_gd: 'Google Drive', x_m_helper: 'Сервер-помощник / ПК', x_m_subs: 'Сервер субтитров', x_m_device: 'Настройки этого устройства, которые не переносились: %s', x_m_idb: 'Не сохранено: %s', x_m_idb_undo: 'Слишком большое для отмены, поэтому объединено, а не заменено: %s',
        x_check_recv_yes: 'На отправляющем устройстве %s - получить', x_qr_confirm: 'Отправить все настройки и ключи на %s?', x_qr_yes: 'Отправить на %s', x_qr_no: 'Не отправлять', x_send_qr_intro: 'Принимающее устройство отсканировано. Подтвердите отправку.', x_qr_wait_peer: 'Подключено к %s — подтвердите отправку на отправляющем устройстве', x_send_here: 'Отправить с этого устройства', x_e_peer_no: 'Отменено - ничего не отправлено',
        x_m_go: 'Войти', x_m_none: 'Ничего не осталось',
        x_retry: 'Повторить', x_e_net: 'Связь с сервером переноса прервалась - проверьте интернет и повторите', x_e_taken: 'К этому коду уже подключилось другое устройство - начните заново', x_to_kodi: '✓ Kodi принял настроек: %s. Списки и профили переносятся синхронизацией.'},
    });
  }

  const api = {
    openReceive, openSend: () => openSend(null), openManual, takeHash, undo,
    _core: {b64u, unb64u, genKey, dh, commit, transcript, deriveKeys, macS, macR, sealFrame, openFrame, Relay, Channel, cleanInfo,
      senderByCode, receiverByCode, receiverOpenQr, receiverWaitQr, senderByQr, parseQr, qrUrl, classify, collect, apply, mergeText, mergeMarks, replaceMarks, mergeResume,
      runSender, runReceiver, bases, undo},
  };
  // 7.0.3 (mysources HOOKS 8): the camera QR scanner for other screens -> Promise<text> (any QR, not only transfer
  // codes); host = where the camera preview goes, ctl = {stopped} to cancel
  api.scanQr = (host, ctl) => scanAny(host || document.body, ctl || {stopped: false});
  api.codeEnd = codeEnd; api.leftText = leftText; api.lsKeys = lsKeys;
  root.TNTransfer = api;
  // a page opened straight on '#xfer=...' (a phone camera on the receiver's QR)
  try { if (root.location && /^#xfer=/.test(root.location.hash) && root.document) root.addEventListener('load', () => takeHash(root.location.hash)); } catch (e) { /* not a page */ }
})(typeof globalThis !== 'undefined' ? globalThis : this);
