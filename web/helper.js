'use strict';
// TeleNova web: client for the optional helper Worker (WP-10, see worker/README.md).
// Usage (from any module):  await TN.loadScript('helper.js');  const r = await self.TNHelper.fetch(url, opts);
//   opts: {method, headers, body, cookie, via: 'auto'|'direct'|'helper'|'try', timeout(ms), signal, orDirect}
//     via 'try'  = ask the host itself first even when it is on the no-CORS list, the helper only when that fails
//                  (Real-Debrid: some of its API answers browsers, some does not)
//     via 'media' = 7.1 (V7.0 D2): a media byte range for the AI audio reader (audiofetch.js). opts.range = [start, end]
//                  (inclusive, <= 1 MiB). GET only, never the helper Worker (media bytes do not go through it): the host
//                  itself first, then the app shell's media-range relay when the page runs inside the app
//                  (self.TNMediaRelay.range({url, start, end, headers}) -> Promise<ArrayBuffer | Uint8Array>, feature
//                  checked). Returns a 206 Response; throws .code 'needs_media_relay' when neither can read the host.
//     orDirect   = when the helper refuses the host (not on its list), fall back to a direct request
//   Returns a normal Response. Throws Error with .code === 'needs_helper' when the host has no CORS and no helper
//   URL is set, .code === 'helper_refused' when the Worker rejects the host/origin.
// Tokens go only in headers; the target URL travels in the X-TN-Target header, never in a query. Nothing is logged.
(function (G) {
  // hosts known to have no browser CORS: go straight through the helper (or fail fast with needs_helper)
  const NO_CORS = ['api.real-debrid.com', 'api.torbox.app', 'stremthru.13377001.xyz', 'stremthru.elfhosted.com', 'www.ktuvit.me',
    'epgshare01.online', 'www.youtube.com', 'youtubei.googleapis.com',
    'www.dailymotion.com', 'cdndirector.dailymotion.com'];   // 11.1.x: web/dmstream.js (only the metadata / master paths are allowed)
  const directFailed = new Set();   // hosts whose direct fetch failed in this session
  const directOk = new Set();       // hosts that answered a direct fetch in this session

  function helperUrl() {
    try {
      const TN = G.TN;
      const u = TN && TN.settings && TN.settings.helper ? TN.settings.helper() : '';
      return /^https:\/\//i.test(u || '') ? String(u).replace(/\/+$/, '') : '';
    } catch (e) { return ''; }
  }
  function err(code, msg) { const e = new Error(msg || code); e.code = code; return e; }
  function hostOf(url) { try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ''; } }
  function needsHelper(url) { const h = hostOf(url); return NO_CORS.includes(h) || directFailed.has(h); }

  function withTimeout(opts) {
    const ms = opts.timeout || 20000;
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    // 11.12.0: a signal that was already aborted fires no 'abort' event: the request ran on to its time limit. And the
    // listener stayed on a long-lived signal (one search signal serves many requests) after the request had ended.
    const stop = () => ctl.abort(), sig = opts.signal;
    if (sig) { if (sig.aborted) ctl.abort(); else sig.addEventListener('abort', stop, {once: true}); }
    return {signal: ctl.signal, done: () => { clearTimeout(t); if (sig) { try { sig.removeEventListener('abort', stop); } catch (e) { /* gone */ } } }};
  }

  async function viaHelper(base, url, opts, hops) {
    const headers = new Headers(opts.headers || {});
    headers.set('X-TN-Target', url);
    if (opts.cookie) headers.set('X-TN-Cookie', opts.cookie);
    const to = withTimeout(opts);
    let r;
    try {
      r = await fetch(base + '/p', {method: opts.method || 'GET', headers, body: opts.body, signal: to.signal,
        credentials: 'omit', cache: 'no-store'});
    } finally { to.done(); }
    if (r.status === 403) {
      let code = '';
      try { code = (await r.clone().json()).error; } catch (e) { /* not json */ }
      if (code === 'host' || code === 'origin') throw err('helper_refused', 'helper refused: ' + code);
    }
    if (r.headers.get('x-tn-status')) {          // upstream redirect, reported by the Worker
      let next = null;
      try { next = (await r.json()).redirect; } catch (e) { next = null; }
      if (!next || hops >= 4) throw err('redirect', 'redirect not allowed');
      const m = (opts.method || 'GET').toUpperCase();
      const keep = m === 'GET' || m === 'HEAD';
      return viaHelper(base, next, Object.assign({}, opts, keep ? {} : {method: 'GET', body: undefined}), hops + 1);
    }
    return r;
  }

  const MEDIA_MAX = 1048576;
  async function mediaRange(url, opts) {
    const rg = Array.isArray(opts.range) ? opts.range : [0, 131071];
    const start = Math.max(0, Math.floor(Number(rg[0]) || 0));
    const end = Math.min(start + MEDIA_MAX - 1, Math.floor(Number(rg[1])));
    if (!(end >= start)) throw err('bad_range', 'bad range');
    const headers = Object.assign({}, opts.headers || {}, {Range: 'bytes=' + start + '-' + end});
    const relay = () => {
      const R = G.TNMediaRelay;
      if (!R || typeof R.range !== 'function') throw err('needs_media_relay', 'needs media relay');
      return Promise.resolve(R.range({url: String(url), start, end, headers: opts.headers || {}})).then((got) => {
        if (opts.signal && opts.signal.aborted) throw err('aborted', 'aborted');
        // the Android shell answers {status, headers, body}; the iOS bridge a Uint8Array
        const buf = got && typeof got === 'object' && !(got instanceof ArrayBuffer) && !ArrayBuffer.isView(got) && 'body' in got ? got.body : got;
        return new Response(buf, {status: 206, headers: {'Content-Range': 'bytes ' + start + '-' + end + '/*'}});
      });
    };
    const host = hostOf(url);
    if (directFailed.has(host)) return relay();
    if (!/^https?:\/\//i.test(String(url))) throw err('bad_url', 'http(s) only');
    const to = withTimeout(opts);
    try {
      return await fetch(url, {method: 'GET', headers, signal: to.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'});
    } catch (e) {
      if (opts.signal && opts.signal.aborted) throw e;
      if (e && e.name === 'AbortError') throw err('timeout', 'timeout');
      if (!directOk.has(host)) directFailed.add(host);
      return relay();
    } finally { to.done(); }
  }

  async function hfetch(url, opts) {
    opts = opts || {};
    if (opts.via === 'media') return mediaRange(url, opts);
    if (!/^https:\/\//i.test(String(url))) throw err('bad_url', 'https only');
    const base = helperUrl();
    const via = opts.via || 'auto';
    const host = hostOf(url);
    const direct = () => fetch(url, {method: opts.method || 'GET', headers: opts.headers, body: opts.body,
      signal: opts.signal, credentials: 'omit', referrerPolicy: 'no-referrer'});
    if (via === 'helper' || (via === 'auto' && needsHelper(url)) || (via === 'try' && directFailed.has(host) && base)) {
      if (!base) throw err('needs_helper', 'needs helper');
      try { return await viaHelper(base, url, opts, 0); } catch (e) {
        if (opts.orDirect && e && e.code === 'helper_refused') return direct();
        // 22/12: a host sent to the helper only because one direct try failed (a Wi-Fi hiccup) and the helper does not
        // serve it (the Android app's built-in helper serves a fixed list): straight again, not blocked for the session
        if (e && e.code === 'helper_refused' && via !== 'helper' && directFailed.has(host) && !NO_CORS.includes(host)) {
          directFailed.delete(host);
          return direct();
        }
        throw e;
      }
    }
    const to = withTimeout(opts);
    try {
      const r = await fetch(url, {method: opts.method || 'GET', headers: opts.headers, body: opts.body,
        signal: to.signal, credentials: 'omit', referrerPolicy: 'no-referrer'});
      directOk.add(host);
      return r;
    } catch (e) {
      if (e && e.name === 'AbortError' && !(opts.signal && opts.signal.aborted)) throw err('timeout', 'timeout');
      if (opts.signal && opts.signal.aborted) throw e;
      if (via === 'direct') throw e;
      // TypeError: CORS or network. Remember the host and try the helper.
      if (!directOk.has(host)) directFailed.add(host);     // a host that answered before just had a network hiccup
      else throw e;
      if (!base) throw err('needs_helper', 'needs helper');
      return viaHelper(base, url, opts, 0);
    } finally { to.done(); }
  }

  async function ping(base) {
    base = base ? String(base).replace(/\/+$/, '') : helperUrl();
    if (!/^https:\/\//i.test(base)) return false;
    try {
      const r = await fetch(base + '/ping', {credentials: 'omit', cache: 'no-store'});
      const j = await r.json();
      return !!(j && j.ok && j.app === 'telenova-helper');
    } catch (e) { return false; }
  }

  G.TNHelper = Object.freeze({
    fetch: hfetch,
    ping,
    url: helperUrl,
    has: () => !!helperUrl(),
    needsHelper,
    // a text that is safe to show or keep: no addresses (an address can carry a token in its path)
    clean: (e) => String((e && (e.code || e.message)) || e || 'error').replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim().slice(0, 100),
    NO_CORS: Object.freeze(NO_CORS.slice()),
  });
})(self);
