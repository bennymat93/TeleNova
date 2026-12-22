'use strict';
// TeleNova web 11.1.x: Dailymotion as a plain HLS stream in OUR player - no Dailymotion player, so no ads, and no
// Player ID (a paid Partner feature) needed. Research and limits: docs/DAILYMOTION.md.
//
//   self.TNDmStream = {resolve(id, opts) -> Promise<{url, mime, variants, title, duration, live, master}>,
//                      parseMeta(json), parseMaster(text, base), pick(variants, {bw, maxH}), clear(), META, MASTER_HOST}
//   resolve() rejects with Error .code: 'bad_id' | 'needs_helper' (no relay can read Dailymotion here) | 'geo' |
//   'gone' | 'denied' | 'password' | 'protected' | 'no_stream' | 'master' (the master refused twice) | 'aborted' |
//   'app_old' (11.2.x: inside an app whose relays refuse Dailymotion and that has no media reader - update the app).
//   Readers tried in turn (11.2.x): the app's media reader (TNMediaRelay), then helper.js (app relay / Worker); the
//   owner's PC server (TNYtStream.pc) is player.js's next step.
//
// How (all checked live 2026-12-14):
//   1. https://www.dailymotion.com/player/metadata/video/<id> (public, no key; what yt-dlp and the Kodi add-on read)
//      -> qualities.auto[0] = the HLS master on cdndirector.dailymotion.com. That address sends NO CORS headers.
//   2. The master answers only a request shaped like Dailymotion's own player (Referer / Origin www.dailymotion.com,
//      a browser User-Agent and Accept headers), else 403 E005, and even then now and then 403: one fresh retry.
//      Its CORS allows only Dailymotion's own origins.
//   3. The variant playlists and segments on *.dmcdn.net need no header at all, but allow CORS only for
//      Dailymotion's origins: hls.js (MSE) cannot read them from our page; a player that needs no CORS can: the
//      browser's own HLS (Safari, iPhone / iPad, WKWebView) or the app's own player (Android ExoPlayer).
//   So steps 1-2 need a relay without browser CORS that may set those headers: the app's built-in relay or the
//   viewer's helper Worker (both through helper.js; the hosts are on their allow-lists from 11.1.x - a Worker /
//   app build made before that refuses them: 'needs_helper'). Ads are added only by Dailymotion's player (IMA),
//   never inside the stream, so the stream itself has none.
// Fast start: the metadata and master answer are kept per video for 10 minutes (a second open costs nothing), the
// first quality is picked from the line speed the player measured last (TN 'net_bw'), capped at 1080p (720p on a
// slow line), and the caller starts this in parallel with the player UI.
// Syntax: ES2019 only (TV browsers).
(function (G) {
  const META = 'https://www.dailymotion.com/player/metadata/video/';
  const MASTER_HOST = 'cdndirector.dailymotion.com';
  const ID = /^[a-z0-9]{5,12}$/i;
  const TTL = 10 * 60 * 1000;
  const cache = new Map();                 // id -> {at, res}
  const env = {fetch: null, now: () => Date.now()};    // tests put a fake fetch here

  function err(code, text) { const e = new Error('dailymotion: ' + code); e.code = code; e.reason = code; if (text) e.text = text; return e; }

  // the metadata JSON -> {hls, title, duration, live}; throws err(reason)
  function parseMeta(j) {
    if (!j || typeof j !== 'object') throw err('bad_answer');
    if (j.error) {
      const code = String(j.error.code || '');
      // DM007 = geo block (yt-dlp); 404 = no such video (checked live); anything else: refused
      throw err(code === 'DM007' ? 'geo' : code === '404' ? 'gone' : 'denied', String(j.error.title || j.error.message || ''));
    }
    if (j.is_password_protected) throw err('password');
    if (j.protected_delivery) throw err('protected');          // never worked around
    const auto = (j.qualities && j.qualities.auto) || [];
    let hls = '';
    for (let i = 0; i < auto.length; i++) {
      const m = auto[i];
      if (m && /mpegurl/i.test(String(m.type || '')) && /^https:\/\//i.test(String(m.url || ''))) { hls = String(m.url); break; }
    }
    if (!hls) throw err('no_stream');
    return {hls, title: String(j.title || ''), duration: Number(j.duration) || 0, live: j.stream_type === 'live' || j.mode === 'live'};
  }

  // master playlist -> [{url, bw, h, name}], highest first
  function parseMaster(text, base) {
    const out = [];
    let info = null;
    String(text || '').split(/\r?\n/).forEach((raw) => {
      const line = raw.trim();
      if (line.indexOf('#EXT-X-STREAM-INF:') === 0) {
        const a = line.slice(18);
        const bw = /(?:^|,)BANDWIDTH=(\d+)/.exec(a), res = /RESOLUTION=\d+x(\d+)/.exec(a), nm = /NAME="([^"]*)"/.exec(a);
        info = {bw: bw ? +bw[1] : 0, h: res ? +res[1] : 0, name: nm ? nm[1] : ''};
      } else if (line && line.charAt(0) !== '#' && info) {
        try { info.url = new URL(line.split('#')[0], base).href; out.push(info); } catch (e) { /* a broken line */ }
        info = null;
      }
    });
    out.sort((x, y) => (y.h - x.h) || (y.bw - x.bw));
    return out;
  }

  // the first quality: the highest that fits the line (bw / 1.5) and maxH; nothing known -> up to 720p
  function pick(variants, o) {
    o = o || {};
    if (!variants || !variants.length) return null;
    const bw = Number(o.bw) || 0;
    const maxH = Number(o.maxH) || (bw > 0 && bw < 3000000 ? 720 : 1080);
    const fit = variants.filter((v) => (!v.h || v.h <= maxH) && (!bw || !v.bw || v.bw <= bw / 1.5));
    return fit.length ? fit[0] : variants[variants.length - 1];
  }

  // 11.2.x: the headers Dailymotion's master wants (checked 2026-12-15: a Safari / CFNetwork / Dalvik UA with Referer
  // www.dailymotion.com -> 200; curl's UA, or a Referer / Origin of another site -> 403 E005)
  const DM_HEADERS = {'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    referer: 'https://www.dailymotion.com/', origin: 'https://www.dailymotion.com'};
  const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch (e) { return ''; } };
  const inApp = () => (env.inApp !== undefined ? env.inApp : !!(G.TeleNovaNative || G.TNShell ||
    (G.webkit && G.webkit.messageHandlers && G.webkit.messageHandlers.telenova)));

  // 11.2.x: the apps' media-range reader (iOS bridge.js / Android shell.js TNMediaRelay, in every app since 7.0.1): a
  // native GET of up to 1 MiB with no CORS. It reads the metadata (no headers needed) and the master (Dailymotion
  // headers: Android takes them per call, iOS through play({url, headers}) - cleared right after). So an app built
  // before the relay knew the Dailymotion hosts (iOS < build 53, old APKs) still plays with no ads.
  function mediaRoute(R) {
    const f = async (url, opts) => {
      const signal = opts && opts.signal;
      const h = hostOf(url) === MASTER_HOST ? DM_HEADERS : null;
      const reg = typeof R.play === 'function';
      let got;
      try {
        if (reg) await R.play(h ? {url, headers: h} : null);
        got = await R.range({url, start: 0, end: 1048575, headers: h || undefined});
      } catch (e) {
        if (signal && signal.aborted) throw e;
        return {status: Number(e && e.status) || 502, ok: false, json: async () => null, text: async () => ''};
      } finally {
        if (reg && h) { try { Promise.resolve(R.play(null)).catch(() => {}); } catch (e) { /* app side gone */ } }
      }
      const raw = got && got.body !== undefined ? got.body : got;
      const u8 = raw instanceof Uint8Array ? raw : new Uint8Array(raw || 0);
      const text = new TextDecoder('utf-8').decode(u8);
      const status = Number(got && got.status) || 206;
      return {status, ok: status >= 200 && status < 300, json: async () => JSON.parse(text), text: async () => text};
    };
    f.route = 'media';
    return f;
  }

  // the readers to try, in order: the app's media reader, then helper.js (the app's helper relay or the viewer's Worker)
  async function routes() {
    const out = [];
    const R = env.media !== undefined ? env.media : G.TNMediaRelay;
    if (R && typeof R.range === 'function') out.push(mediaRoute(R));
    if (env.fetch) { out.push(env.fetch); return out; }
    const TN = G.TN;
    let H = G.TNHelper;
    if (!H && TN && TN.loadScript) { try { await TN.loadScript('helper.js'); H = G.TNHelper; } catch (e) { H = null; } }
    if (H && typeof H.fetch === 'function') {
      const f = (url, opts) => H.fetch(url, Object.assign({via: 'auto', timeout: 8000}, opts || {}));
      f.route = 'helper';
      out.push(f);
    }
    if (!out.length) throw err('needs_helper');
    return out;
  }

  async function once(id, f, signal) {
    let r;
    try { r = await f(META + id + '?app=com.dailymotion.neon', {headers: {Accept: 'application/json'}, signal}); }
    catch (e) { if (signal && signal.aborted) throw err('aborted'); throw err(e && (e.code === 'needs_helper' || e.code === 'helper_refused') ? 'needs_helper' : 'net'); }
    let j = null;
    try { j = await r.json(); } catch (e) { j = null; }
    if (!j) throw err(r && r.status === 403 ? 'needs_helper' : 'bad_answer');
    const meta = parseMeta(j);
    let text = '', st = 0;
    try {
      const m = await f(meta.hls, {headers: {Accept: '*/*'}, signal});
      st = m.status; text = m.ok ? await m.text() : '';
    } catch (e) { if (signal && signal.aborted) throw err('aborted'); if (e && (e.code === 'needs_helper' || e.code === 'helper_refused')) throw err('needs_helper'); }
    return {meta, text, st};
  }

  async function resolve(id, opts) {
    opts = opts || {};
    id = String(id || '');
    if (!ID.test(id)) throw err('bad_id');
    const hit = cache.get(id);
    if (hit && env.now() - hit.at < TTL) return finish(hit.res, opts);
    const list = await routes();
    let fail = null;
    for (let k = 0; k < list.length; k++) {
      try { return await viaRoute(id, list[k], opts); } catch (e) {
        // the video itself says no (geo / gone / password / ...): no other reader changes that
        if (!e || FINAL.indexOf(e.code) >= 0) throw e;
        if (!fail || fail.code === 'needs_helper') fail = e;
      }
    }
    // an app whose relays know nothing of Dailymotion and that has no media reader: say "update the app"
    if (fail && fail.code === 'needs_helper' && inApp()) throw err('app_old');
    throw fail || err('needs_helper');
  }
  const FINAL = ['bad_id', 'geo', 'gone', 'denied', 'password', 'protected', 'no_stream', 'aborted'];
  async function viaRoute(id, f, opts) {
    let last = null;
    for (let i = 0; i < 2; i++) {               // E005 comes and goes: one fresh metadata + master
      const got = await once(id, f, opts.signal);
      if (/#EXTM3U/.test(got.text)) {
        const variants = parseMaster(got.text, got.meta.hls);
        if (variants.length) {
          const res = Object.assign({}, got.meta, {master: got.meta.hls, variants, via: f.route || ''});
          cache.set(id, {at: env.now(), res});
          return finish(res, opts);
        }
      }
      last = got;
    }
    throw err('master', last ? String(last.st || '') : '');
  }
  function finish(res, opts) {
    let bw = Number(opts.bw) || 0;
    if (!bw) { try { bw = Number(G.TN && G.TN.get && G.TN.get('net_bw', 0)) || 0; } catch (e) { bw = 0; } }
    const v = pick(res.variants, {bw, maxH: opts.maxH});
    return Object.assign({}, res, {url: v ? v.url : res.master, height: v ? v.h : 0, mime: 'application/vnd.apple.mpegurl'});
  }

  G.TNDmStream = {resolve, parseMeta, parseMaster, pick, clear: () => cache.clear(), META, MASTER_HOST, _env: env};
})(typeof self !== 'undefined' ? self : globalThis);
