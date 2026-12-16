'use strict';
// TeleNova web 11.1.x: YouTube as a plain HLS stream in OUR player - no YouTube iframe ("player in player"), so no
// YouTube ads, our own controls, and the AI subtitle engine can read the sound (web/audiofetch.js, HLS audio group).
//
//   self.TNYtStream = {resolve(id, opts) -> Promise<{url, mime, title, duration, live, audio}>, parse(json), usable(),
//                      clear(), PLAYER, CLIENT}
//   resolve() rejects with Error .code: 'bad_id' | 'needs_app' (no app relay here) | 'unplayable' | 'login' (age /
//   private / bot check) | 'protected' (DRM: never worked around) | 'no_stream' (no HLS for this video) | 'net' |
//   'bad_answer'.
//
// How (checked live 2026-12-15 from the PC, like yt-dlp):
//   1. POST https://www.youtube.com/youtubei/v1/player with the innertube IOS client context answers the stream data
//      in plain (unciphered) form; for many videos it carries streamingData.hlsManifestUrl (manifest.googlevideo.com),
//      a standard HLS master (video variants + an EXT-X-MEDIA audio group). No key, no login, no PO token needed for
//      the manifest and its segments. Other clients (ANDROID_VR itag 18, TV, MWEB) answered 403 / "not a bot".
//      Not every video gets an HLS master from this client (then 'no_stream': the PC server route, else the next link - never an ad-bearing embed by itself).
//   2. Every googlevideo address is locked to the IP that asked (/ip/...): the request must come from the viewer's own
//      device. So only the app's built-in relay (HelperRelay.swift / .java, '/youtubei/v1/' is already on its
//      allow-list, no new app build needed) may ask; a helper Worker would get an address locked to Cloudflare's IP
//      ('needs_app'), and a plain browser has no CORS to www.youtube.com.
//   3. manifest.googlevideo.com sends no CORS headers: hls.js cannot read it; the app's own player (ExoPlayer / AVPlayer)
//      or the WKWebView / Safari native HLS can.
//   YouTube inserts ads only in its own player; the stream itself has none.
// The answer is kept per video for 30 minutes (the addresses live about 6 hours).
// Syntax: ES2019 only (TV browsers).
(function (G) {
  const PLAYER = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
  const CLIENT = {clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2',
    osName: 'iPhone', osVersion: '18.3.2.22D82'};
  const APP_RELAY = 'https://helper.telenova.invalid';      // the address the app shells answer (bridge.js / shell.js)
  const ID = /^[A-Za-z0-9_-]{11}$/;
  const TTL = 30 * 60 * 1000;
  const cache = new Map();
  const env = {fetch: null, now: () => Date.now(), relayUrl: null};    // tests put fakes here

  function err(code, text) { const e = new Error('youtube: ' + code); e.code = code; e.reason = code; if (text) e.text = text; return e; }

  // the app's built-in relay is the viewer's helper address (the app fills it in when the viewer has none)
  function usable() {
    if (env.relayUrl !== null) return env.relayUrl === APP_RELAY;
    try {
      const TN = G.TN;
      const u = TN && TN.settings && TN.settings.helper ? String(TN.settings.helper() || '') : '';
      return u.replace(/\/+$/, '') === APP_RELAY;
    } catch (e) { return false; }
  }

  // the innertube /player answer -> {hls, title, duration, live, audio}; throws err(reason)
  function parse(j) {
    if (!j || typeof j !== 'object') throw err('bad_answer');
    const ps = j.playabilityStatus || {};
    const st = String(ps.status || '');
    if (st && st !== 'OK') throw err(st === 'LOGIN_REQUIRED' || st === 'AGE_CHECK_REQUIRED' ? 'login' : 'unplayable', String(ps.reason || ''));
    const sd = j.streamingData || {};
    if ((sd.drmFamilies && sd.drmFamilies.length) || sd.licenseInfos) throw err('protected');
    const fmts = [].concat(sd.adaptiveFormats || [], sd.formats || []);
    if (fmts.some((f) => f && f.drmFamilies)) throw err('protected');
    const hls = String(sd.hlsManifestUrl || '');
    if (!/^https:\/\/manifest\.googlevideo\.com\//i.test(hls)) throw err('no_stream');
    const vd = j.videoDetails || {};
    // the plain m4a audio (itag 140, else 139): a second road for the AI reader, not needed by the player
    let audio = '';
    for (let i = 0; i < fmts.length; i++) {
      const f = fmts[i];
      if (f && (f.itag === 140 || f.itag === 139) && /^https:\/\/[^/]+\.googlevideo\.com\//i.test(String(f.url || ''))) { audio = String(f.url); if (f.itag === 140) break; }
    }
    return {hls, title: String(vd.title || ''), duration: Number(vd.lengthSeconds) || 0, live: !!vd.isLive, audio};
  }

  async function relay() {
    if (env.fetch) return env.fetch;
    if (!usable()) throw err('needs_app');
    const TN = G.TN;
    let H = G.TNHelper;
    if (!H && TN && TN.loadScript) { try { await TN.loadScript('helper.js'); H = G.TNHelper; } catch (e) { H = null; } }
    if (!H || typeof H.fetch !== 'function') throw err('needs_app');
    return (url, opts) => H.fetch(url, Object.assign({via: 'helper', timeout: 10000}, opts || {}));
  }

  async function resolve(id, opts) {
    opts = opts || {};
    id = String(id || '');
    if (!ID.test(id)) throw err('bad_id');
    const hit = cache.get(id);
    if (hit && env.now() - hit.at < TTL) return hit.res;
    const f = await relay();
    const body = JSON.stringify({context: {client: Object.assign({hl: 'en', gl: 'US'}, CLIENT)}, videoId: id,
      contentCheckOk: true, racyCheckOk: true});
    let r;
    try {
      r = await f(PLAYER, {method: 'POST', body, signal: opts.signal, headers: {'Content-Type': 'application/json', Accept: 'application/json',
        'X-YouTube-Client-Name': '5', 'X-YouTube-Client-Version': CLIENT.clientVersion}});
    } catch (e) {
      if (opts.signal && opts.signal.aborted) throw err('aborted');
      throw err(e && (e.code === 'needs_helper' || e.code === 'helper_refused') ? 'needs_app' : 'net');
    }
    let j = null;
    try { j = await r.json(); } catch (e) { j = null; }
    if (!j) throw err('bad_answer', String((r && r.status) || ''));
    const meta = parse(j);
    const res = Object.assign({}, meta, {url: meta.hls, mime: 'application/vnd.apple.mpegurl'});
    cache.set(id, {at: env.now(), res});
    return res;
  }

  // ---------- 11.1.x (no ads on the desktop website): the owner's PC server (src/tools/pc_server/adfree.py) resolves
  // YouTube / Dailymotion from the PC's own IP and relays the bytes with CORS, so hls.js plays the stream (no ads).
  // Address: the one the viewer typed for the AI subtitle server (TNSubs), else the helper's /ai record (the PC's
  // tunnel), else http://127.0.0.1:8765 (the same PC). /health must answer within 1.5 s. Kept 10 min (1 min when none).
  // pc(kind 'yt' | 'dm', id) -> {url, mime, title, duration, live, via}; rejects .code: 'no_pc' | 'bad_id' | the
  // server's error ('no_stream' | 'login' | 'protected' | 'geo' | 'gone' | 'net') | 'bad_answer'.
  let pcMemo = null;
  const pcOk = (u) => /^https:\/\//i.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(u);
  async function pcBase() {
    if (env.pc !== undefined) return env.pc;
    if (pcMemo && pcMemo.until > env.now()) return pcMemo.v;
    const f = env.fetch || G.fetch;
    const cands = [];
    try { const S = G.TNSubs && G.TNSubs._internal; const u = S && S.srvUrl ? String(S.srvUrl() || '') : ''; if (u) cands.push({url: u, token: ''}); } catch (e) { /* none typed */ }
    try {
      const TN = G.TN;
      const h = TN && TN.settings && TN.settings.helper ? String(TN.settings.helper() || '').replace(/\/+$/, '') : '';
      if (h && h !== APP_RELAY) {
        const r = await f(h + '/ai', {credentials: 'omit', cache: 'no-store'});
        const j = r && r.ok ? await r.json() : null;
        if (j && j.url) cands.push({url: String(j.url), token: String(j.token || '')});
      }
    } catch (e) { /* no helper record */ }
    cands.push({url: 'http://127.0.0.1:8765', token: ''});
    let v = null;
    for (let i = 0; i < cands.length && !v; i++) {
      const c = cands[i], url = String(c.url).replace(/\/+$/, '');
      if (!pcOk(url)) continue;
      let tm = 0;
      try {
        const ok = await Promise.race([f(url + '/health', {credentials: 'omit', cache: 'no-store'}).then((r) => !!(r && r.ok)),
          new Promise((res) => { tm = setTimeout(() => res(false), 1500); })]);
        if (ok) v = {url, token: c.token};
      } catch (e) { /* not this one */ } finally { clearTimeout(tm); }
    }
    pcMemo = {v, until: env.now() + (v ? 600000 : 60000)};
    return v;
  }
  async function pc(kind, id, opts) {
    opts = opts || {};
    id = String(id || '');
    if (kind !== 'yt' && kind !== 'dm') throw err('bad_id');
    if (kind === 'yt' ? !ID.test(id) : !/^[a-z0-9]{5,12}$/i.test(id)) throw err('bad_id');
    const b = await pcBase();
    if (!b) throw err('no_pc');
    const f = env.fetch || G.fetch;
    let r, j = null;
    try {
      r = await f(b.url + '/adfree/' + kind + '/' + encodeURIComponent(id), {credentials: 'omit', cache: 'no-store', signal: opts.signal,
        headers: b.token ? {'x-tn-token': b.token} : {}});
      j = await r.json();
    } catch (e) { throw err(opts.signal && opts.signal.aborted ? 'aborted' : 'net'); }
    if (!j || typeof j !== 'object') throw err('bad_answer');
    if (j.error || !r.ok) throw err(String(j.error || 'net'));
    if (!/^adfree\/relay\?u=/.test(String(j.url || ''))) throw err('bad_answer');
    return {url: b.url + '/' + j.url, mime: String(j.mime || 'application/vnd.apple.mpegurl'), title: String(j.title || ''),
      duration: Number(j.duration) || 0, live: !!j.live, via: String(j.via || 'pc')};
  }

  // ---------- 11.4.x: YouTube LIVE channels (web/iptv.js) in our own player, no iframe and no ads. A channel id
  // (UC + 22) is turned into the video id of its current live broadcast with innertube navigation/resolve_url on
  // https://www.youtube.com/channel/<id>/live (same relay, same '/youtubei/v1/' path), then the IOS /player answer
  // gives hlsManifestUrl (a live HLS). Without the app relay a video id goes to the owner's PC server (pc('yt')).
  // live(ref) -> {url, mime, title, live, id, via}; rejects .code: 'bad_id' | 'not_live' | 'needs_app' | resolve's codes.
  const RESOLVE = 'https://www.youtube.com/youtubei/v1/navigation/resolve_url?prettyPrint=false';
  const CH = /^UC[0-9A-Za-z_-]{22}$/;
  const chCache = new Map();
  function liveId(j) {
    const ep = (j && j.endpoint) || {};
    const w = ep.watchEndpoint || {};
    const id = String(w.videoId || '');
    return ID.test(id) ? id : '';
  }
  async function channelLive(ch, opts) {
    opts = opts || {};
    const hit = chCache.get(ch);
    if (hit && env.now() - hit.at < 5 * 60 * 1000) return hit.id;
    const f = await relay();
    const body = JSON.stringify({context: {client: Object.assign({hl: 'en', gl: 'US'}, CLIENT)}, url: 'https://www.youtube.com/channel/' + ch + '/live'});
    let j = null;
    try {
      const r = await f(RESOLVE, {method: 'POST', body, signal: opts.signal, headers: {'Content-Type': 'application/json', Accept: 'application/json',
        'X-YouTube-Client-Name': '5', 'X-YouTube-Client-Version': CLIENT.clientVersion}});
      j = await r.json();
    } catch (e) {
      if (opts.signal && opts.signal.aborted) throw err('aborted');
      throw err(e && (e.code === 'needs_helper' || e.code === 'helper_refused') ? 'needs_app' : 'net');
    }
    const id = liveId(j);
    if (!id) throw err('not_live');
    chCache.set(ch, {at: env.now(), id});
    return id;
  }
  async function live(ref, opts) {
    opts = opts || {};
    ref = String(ref || '').trim();
    if (!ID.test(ref) && !CH.test(ref)) throw err('bad_id');
    if (usable() || env.fetch) {
      const id = CH.test(ref) ? await channelLive(ref, opts) : ref;
      const r = await resolve(id, opts);
      return Object.assign({}, r, {live: true, id, via: 'app'});
    }
    if (!ID.test(ref)) throw err('needs_app');          // a channel needs the relay to find its live video
    const r = await pc('yt', ref, opts);
    return Object.assign({}, r, {live: true, id: ref, via: 'pc'});
  }

  // 11.1.x: did a PC server answer lately (sources.js counts Dailymotion rows playable on the desktop then)
  const pcKnown = () => !!(pcMemo && pcMemo.v && pcMemo.until > env.now());
  G.TNYtStream = {resolve, live, liveId, parse, usable, pc, pcKnown, clear: () => { cache.clear(); chCache.clear(); pcMemo = null; }, PLAYER, CLIENT, APP_RELAY, _env: env};
})(typeof self !== 'undefined' ? self : globalThis);
