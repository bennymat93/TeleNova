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
//      Not every video gets an HLS master from this client (then 'no_stream': the official embed as before).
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

  G.TNYtStream = {resolve, parse, usable, clear: () => cache.clear(), PLAYER, CLIENT, APP_RELAY, _env: env};
})(typeof self !== 'undefined' ? self : globalThis);
