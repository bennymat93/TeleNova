'use strict';
// 9.4.9 (stabilisation plan): "Device check" - self.TNDevCheck, page #/devcheck. Loaded on demand only (TN.load), never
// part of the start-up scripts. A list of quick self-tests of THIS device and browser; each ends as
//   pass / warn / fail / info (info = not applicable or cannot be known here - never a guess)
// with a plain reason and, when something can be done, a fix hint. What it does NOT repeat: the service checks and the
// full speed test of status.js (#/status) - the network rows here are a quick look and link there.
//   storage   localStorage write test + size, IndexedDB write test, the browser's quota
//   app       service worker state / cache version, version here vs on the server, start-up timing (Performance API)
//   network   online, the site itself (latency), the helper Worker, a rough download rate (one app file)
//   video     MSE, codecs (H.264 / HEVC / AV1 / AAC / AC-3 / E-AC-3), HLS
//   device    Web Bluetooth, clipboard, wake lock, fullscreen / PiP, WebAssembly, clock vs the server's Date header
//   accounts  Telegram connected (yes / no only), AI keys (a count only), the local fault log (a count)
// Privacy: a result holds numbers and flags only. No key, token, session, address or name is read into a result, and
// the "copy report" text is built from those results alone (English, fixed wording), then scrubbed once more.
// Failure-proof: every check runs inside its own try / timeout; a broken check is one "could not run" row.
// Node: module.exports = the pure core (src/qa/web/t_devcheck.js) - every check takes its environment as an argument.
(function (root) {
  const STATUSES = ['pass', 'warn', 'fail', 'info'];
  const CHECK_MS = 12000;

  // ------------------------------------------------------------ small pure helpers
  const size = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : n >= 1048576 ? (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB' : Math.round((n || 0) / 1024) + ' KB');
  const versionOf = (text) => { const m = /['"](\d+\.\d+\.\d+(?:\.\d+)?)['"]/.exec(String(text || '')); return m ? m[1] : ''; };
  function newer(a, b) {
    const pa = String(a || '').split('.').map(Number), pb = String(b || '').split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x > y; }
    return false;
  }
  // the latency of a few samples: the slowest ones are warm-up (DNS / TLS) - status.js trimmed() when it is loaded
  function latency(samples, trimmed) {
    const s = (samples || []).filter((x) => typeof x === 'number' && isFinite(x));
    if (!s.length) return null;
    const keep = typeof trimmed === 'function' ? trimmed(s) : s.slice().sort((a, b) => a - b).slice(0, Math.max(1, s.length - 2));
    return Math.round(keep.reduce((a, b) => a + b, 0) / keep.length);
  }
  const fmt = (s, args) => { let i = 0; return String(s).replace(/%s/g, () => { const v = (args || [])[i++]; return v == null ? '' : String(v); }); };
  // browser + system only: no device model, no build numbers
  function uaShort(ua) {
    const s = String(ua || '');
    const b = /Edg(?:e|A|iOS)?\/(\d+)/.exec(s) ? 'Edge ' + RegExp.$1 : /OPR\/(\d+)/.exec(s) ? 'Opera ' + RegExp.$1 : /SamsungBrowser\/(\d+)/.exec(s) ? 'Samsung Internet ' + RegExp.$1
      : /Firefox\/(\d+)/.exec(s) ? 'Firefox ' + RegExp.$1 : /(?:Chrome|CriOS)\/(\d+)/.exec(s) ? 'Chrome ' + RegExp.$1 : /Version\/(\d+)[\d.]* .*Safari/.exec(s) ? 'Safari ' + RegExp.$1 : 'browser ?';
    const o = /Android/.test(s) ? 'Android' : /iPhone|iPad|iPod/.test(s) ? 'iOS' : /Tizen/.test(s) ? 'Tizen' : /Web0S|webOS/.test(s) ? 'webOS' : /CrOS/.test(s) ? 'ChromeOS'
      : /Windows/.test(s) ? 'Windows' : /Mac OS X|Macintosh/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : 'system ?';
    return b + ' / ' + o;
  }
  // the last line of defence for the report: no query strings, no long opaque strings
  function scrub(s) {
    return String(s == null ? '' : s)
      .replace(/([a-z][a-z0-9+.-]*:\/\/[^\s?#]*)[?#][^\s]*/gi, '$1')
      .replace(/[?&][\w.-]+=[^\s&]*/g, '')
      .replace(/[A-Za-z0-9+_\/-]{24,}={0,2}/g, '***');
  }
  const wait = (ms, v) => new Promise((ok) => setTimeout(() => ok(v), ms));

  // ------------------------------------------------------------ the environment (real globals unless a test gives its own)
  function envOf(o) {
    o = o || {};
    const win = o.win || root;
    const E = {win, nav: o.nav || win.navigator || {}, doc: o.doc || win.document || null, TN: o.TN || win.TN || null,
      TNSafe: o.TNSafe || win.TNSafe || null, TNStatus: o.TNStatus || win.TNStatus || null, TNFaults: o.TNFaults || win.TNFaults || null,
      perf: o.perf || win.performance || null, WebAssembly: 'WebAssembly' in o ? o.WebAssembly : win.WebAssembly,
      fetch: o.fetch || (typeof win.fetch === 'function' ? win.fetch.bind(win) : null),
      now: o.now || (() => (win.performance && win.performance.now ? win.performance.now() : Date.now())), wall: o.wall || (() => Date.now()),
      base: o.base || (win.location && win.location.href) || '', version: o.version || (win.TN && win.TN.version) || win.WEB_VERSION || ''};
    if ('ls' in o) E.ls = o.ls; else { try { E.ls = win.localStorage; } catch (e) { E.ls = null; } }
    if ('idb' in o) E.idb = o.idb; else { try { E.idb = win.indexedDB; } catch (e) { E.idb = null; } }
    if ('caches' in o) E.caches = o.caches; else { try { E.caches = win.caches; } catch (e) { E.caches = null; } }
    return E;
  }
  // a request with a time limit -> {r, ms}
  async function timed(E, url, ms, opt) {
    const AC = E.win.AbortController, c = typeof AC === 'function' ? new AC() : null;
    const timer = setTimeout(() => { if (c) { try { c.abort(); } catch (e) { /* old engine */ } } }, ms || 8000), t0 = E.now();
    try {
      const r = await E.fetch(url, Object.assign({cache: 'no-store', credentials: 'omit'}, c ? {signal: c.signal} : {}, opt || {}));
      return {r, ms: Math.round(E.now() - t0)};
    } finally { clearTimeout(timer); }
  }
  // the site itself, asked a few times past every cache (a query -> sw.js goes to the network): latency samples, the
  // version the server states, and the clock difference from the Date header. One probe per run, shared by 3 checks.
  async function probeSite(E) {
    const out = {ok: false, samples: [], text: '', skew: null};
    if (!E.fetch) return out;
    for (let i = 0; i < 4; i++) {
      try {
        const w0 = E.wall();
        const {r, ms} = await timed(E, 'version.js?dc=' + w0 + i, 6000);
        if (!r || !r.ok) continue;
        const txt = await r.text(), w1 = E.wall();
        out.ok = true; out.samples.push(ms);
        if (!out.text) out.text = txt;
        const d = r.headers && r.headers.get ? Date.parse(r.headers.get('date') || '') : NaN;
        // the header has whole seconds: the middle of that second against the middle of the request
        if (isFinite(d)) { const sk = Math.round((d + 500 - (w0 + w1) / 2) / 1000); if (out.skew == null || Math.abs(sk) < Math.abs(out.skew)) out.skew = sk; }
      } catch (e) { /* this sample is lost */ }
    }
    return out;
  }

  // ------------------------------------------------------------ the checks. run(E, ctx) -> {code, v?, args?}
  // codes: every answer a check can give and what it means; the texts are dc_r_<id>_<code> (reason), dc_f_<id>_<code> (fix)
  const video = (E) => { try { return E.doc && E.doc.createElement ? E.doc.createElement('video') : null; } catch (e) { return null; } };
  const mseOf = (E) => E.win.MediaSource || E.win.ManagedMediaSource || null;
  function can(E, v, type) {
    try { const M = mseOf(E); if (M && typeof M.isTypeSupported === 'function' && M.isTypeSupported(type)) return true; } catch (e) { /* next */ }
    try { return !!(v && v.canPlayType && v.canPlayType(type)); } catch (e) { return false; }
  }
  const CODECS = [['H.264', 'video/mp4; codecs="avc1.640028"'], ['HEVC', 'video/mp4; codecs="hvc1.1.6.L120.90"'], ['AV1', 'video/mp4; codecs="av01.0.08M.08"'],
    ['AAC', 'audio/mp4; codecs="mp4a.40.2"'], ['AC-3', 'audio/mp4; codecs="ac-3"'], ['E-AC-3', 'audio/mp4; codecs="ec-3"']];
  function idbOpen(E, name) {
    if (E.TNSafe && typeof E.TNSafe.openIdb === 'function') {
      return E.TNSafe.openIdb(E.idb, name, 1, {timeout: 4000, upgrade: (db) => { if (!db.objectStoreNames.contains('t')) db.createObjectStore('t'); }});
    }
    return new Promise((ok) => {
      let done = false;
      const fin = (v) => { if (!done) { done = true; ok(v); } };
      let rq;
      try { rq = E.idb.open(name, 1); } catch (e) { return fin(null); }
      setTimeout(() => fin(null), 4000);
      rq.onupgradeneeded = () => { try { rq.result.createObjectStore('t'); } catch (e) { /* aborted */ } };
      rq.onblocked = rq.onerror = () => fin(null);
      rq.onsuccess = () => { if (done) { try { rq.result.close(); } catch (e) { /* closed */ } } else fin(rq.result); };
    });
  }
  const CHECKS = [
    {id: 'ls', group: 'storage', codes: {ok: 'pass', nearfull: 'warn', blocked: 'fail'}, async run(E) {
      const ls = E.ls;
      if (!ls) return {code: 'blocked'};
      try { ls.setItem('__tn_dc', '1'); const back = ls.getItem('__tn_dc'); ls.removeItem('__tn_dc'); if (back !== '1') return {code: 'blocked'}; } catch (e) { return {code: 'blocked'}; }
      let chars = 0;
      try { for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k != null) chars += k.length + String(ls.getItem(k) || '').length; } } catch (e) { /* the size stays partial */ }
      return {code: chars > 4000000 ? 'nearfull' : 'ok', v: size(chars * 2)};
    }},
    {id: 'idb', group: 'storage', codes: {ok: 'pass', none: 'fail', blocked: 'fail'}, async run(E) {
      if (!E.idb || typeof E.idb.open !== 'function') return {code: 'none'};
      const name = 'tn_devcheck_probe', db = await idbOpen(E, name);
      if (!db) return {code: 'blocked'};
      let ok = false;
      try {
        ok = await Promise.race([new Promise((res) => {
          const tx = db.transaction('t', 'readwrite'), st = tx.objectStore('t');
          st.put(1, 'k');
          const g = st.get('k');
          let got = null;
          g.onsuccess = () => { got = g.result; };
          tx.oncomplete = () => res(got === 1);
          tx.onerror = tx.onabort = () => res(false);
        }), wait(4000, false)]);
      } catch (e) { ok = false; }
      try { db.close(); } catch (e) { /* closed */ }
      try { E.idb.deleteDatabase(name); } catch (e) { /* stays, empty */ }
      return {code: ok ? 'ok' : 'blocked'};
    }},
    {id: 'quota', group: 'storage', codes: {ok: 'pass', low: 'warn', na: 'info'}, async run(E) {
      const st = E.nav.storage;
      if (!st || typeof st.estimate !== 'function') return {code: 'na'};
      const e = await st.estimate();
      if (!e || !(e.quota > 0)) return {code: 'na'};
      const used = e.usage || 0, free = e.quota - used;
      return {code: used / e.quota > 0.85 || free < 50 * 1048576 ? 'low' : 'ok', v: size(used) + ' / ' + size(e.quota)};
    }},
    {id: 'sw', group: 'app', codes: {ok: 'pass', none: 'warn', off: 'warn', safe: 'warn', waiting: 'warn', stale: 'warn'}, async run(E) {
      const sw = E.nav.serviceWorker;
      if (!sw) return {code: 'none'};
      let reg = null;
      try { reg = typeof sw.getRegistration === 'function' ? await sw.getRegistration() : null; } catch (e) { reg = null; }
      if (!sw.controller) { let safe = false; try { safe = !!(E.TNSafe && E.TNSafe.safe && E.TNSafe.safe()); } catch (e) { safe = false; } return {code: safe ? 'safe' : 'off'}; }
      if (reg && reg.waiting) return {code: 'waiting'};
      let cv = '';
      // 11.11.0: the cache of the running version counts when it is there. The last bn-web-* key alone read a newer
      // version's cache (made by its install, beside this one until it takes over) as "stale" on a healthy app
      try { const ks = E.caches && E.caches.keys ? await E.caches.keys() : []; const hit = ks.map((k) => /^bn-web-(.+)$/.exec(k)).filter(Boolean); cv = hit.some((h) => h[1] === String(E.version)) ? String(E.version) : hit.length ? hit[hit.length - 1][1] : ''; } catch (e) { cv = ''; }
      if (cv && E.version && cv !== String(E.version)) return {code: 'stale', v: cv, args: [cv, E.version]};
      return {code: 'ok', v: cv || String(E.version || '')};
    }},
    {id: 'version', group: 'app', codes: {ok: 'pass', old: 'warn', unknown: 'info'}, async run(E, ctx) {
      const s = await ctx.site(), S = E.TNStatus || {};
      const srv = (S.versionOf || versionOf)(s.text);
      if (!srv) return {code: 'unknown', v: String(E.version || '')};
      if ((S.newer || newer)(srv, E.version)) return {code: 'old', v: String(E.version || ''), args: [srv]};
      return {code: 'ok', v: String(E.version || '')};
    }},
    {id: 'startup', group: 'app', codes: {ok: 'pass', slow: 'warn', na: 'info'}, async run(E) {
      const p = E.perf;
      if (!p || typeof p.getEntriesByType !== 'function') return {code: 'na'};
      const nav = p.getEntriesByType('navigation')[0];
      if (!nav) return {code: 'na'};
      const paint = (p.getEntriesByType('paint') || []).find((x) => x.name === 'first-contentful-paint');
      const dcl = Math.round(nav.domContentLoadedEventEnd || 0), fcp = paint ? Math.round(paint.startTime) : 0;
      // the scripts fetched until the page was ready: what start-up really loaded on this device
      const scripts = (p.getEntriesByType('resource') || []).filter((r) => r.initiatorType === 'script' && (!dcl || r.startTime < dcl));
      const bytes = scripts.reduce((a, r) => a + (r.transferSize || 0), 0);
      const parts = [];
      if (fcp) parts.push('FCP ' + fcp + ' ms');
      if (dcl) parts.push('DOM ' + dcl + ' ms');
      parts.push(scripts.length + ' JS' + (bytes ? ' · ' + size(bytes) : ''));
      if (!fcp && !dcl) return {code: 'na', v: parts.join(' · ')};
      // judged by the time the page was ready: a first paint can come late only because the tab was opened in the background
      return {code: (dcl || fcp) > 4000 ? 'slow' : 'ok', v: parts.join(' · ')};
    }},
    {id: 'online', group: 'net', codes: {ok: 'pass', off: 'fail'}, async run(E) { return {code: E.nav.onLine === false ? 'off' : 'ok'}; }},
    {id: 'site', group: 'net', codes: {ok: 'pass', slow: 'warn', down: 'fail'}, async run(E, ctx) {
      const s = await ctx.site();
      const ms = s.ok ? latency(s.samples, E.TNStatus && E.TNStatus.trimmed) : null;
      if (ms == null) return {code: 'down'};
      return {code: ms > 800 ? 'slow' : 'ok', v: ms + ' ms'};
    }},
    {id: 'helper', group: 'net', codes: {ok: 'pass', down: 'warn', none: 'info'}, async run(E) {
      let base = '';
      try { base = E.TN && E.TN.settings && E.TN.settings.helper ? String(E.TN.settings.helper() || '') : ''; } catch (e) { base = ''; }
      if (!/^https:\/\//i.test(base) || !E.fetch) return {code: 'none'};
      try {
        const {r, ms} = await timed(E, base.replace(/\/+$/, '') + '/ping', 8000);
        const j = r && r.ok ? await r.json() : null;
        return j && j.ok ? {code: 'ok', v: ms + ' ms'} : {code: 'down'};   // the address itself never enters a result
      } catch (e) { return {code: 'down'}; }
    }},
    // one app file past the cache, measured by the browser's own Resource Timing (bytes on the wire / request time):
    // a rough LOWER bound, good enough to tell a starved line; the full test is status.js (#/status)
    {id: 'speed', group: 'net', codes: {ok: 'pass', slow: 'warn', na: 'info'}, async run(E) {
      const p = E.perf;
      if (!E.fetch || !p || typeof p.getEntriesByName !== 'function') return {code: 'na'};
      let url = 'app.js?dc=' + E.wall();
      try { url = new URL(url, E.base).href; } catch (e) { return {code: 'na'}; }
      try {
        const {r} = await timed(E, url, 10000);
        if (!r || !r.ok) return {code: 'na'};
        await r.arrayBuffer();
      } catch (e) { return {code: 'na'}; }
      await wait(0);
      const en = (p.getEntriesByName(url) || []).pop();
      const bytes = en ? (en.encodedBodySize || en.transferSize || 0) : 0, secs = en ? (en.responseEnd - (en.requestStart || en.startTime)) / 1000 : 0;
      if (!(bytes > 20000) || !(secs > 0)) return {code: 'na'};
      const mbps = (E.TNStatus && E.TNStatus.mbps ? E.TNStatus.mbps(bytes, secs) : bytes * 8 / 1e6 / secs);
      return {code: mbps < 2 ? 'slow' : 'ok', v: '≥ ' + (mbps >= 10 ? Math.round(mbps) : mbps.toFixed(1)) + ' Mbps (' + size(bytes) + ')'};
    }},
    {id: 'mse', group: 'video', codes: {ok: 'pass', managed: 'pass', none: 'warn'}, async run(E) {
      return {code: E.win.MediaSource ? 'ok' : E.win.ManagedMediaSource ? 'managed' : 'none'};
    }},
    {id: 'codecs', group: 'video', codes: {ok: 'pass', partial: 'pass', noh264: 'fail'}, async run(E) {
      const v = video(E), res = CODECS.map(([name, type]) => [name, can(E, v, type) || (name === 'HEVC' && can(E, v, 'video/mp4; codecs="hev1.1.6.L120.90"'))]);
      const text = res.map(([n, ok]) => n + ' ' + (ok ? '✓' : '✗')).join(' · ');
      if (!res[0][1]) return {code: 'noh264', v: text};
      return {code: res.every((x) => x[1]) ? 'ok' : 'partial', v: text, args: [res.filter((x) => !x[1]).map((x) => x[0]).join(', ')]};
    }},
    {id: 'hls', group: 'video', codes: {native: 'pass', mse: 'pass', none: 'fail'}, async run(E) {
      const v = video(E);
      let nat = false;
      try { nat = !!(v && v.canPlayType && v.canPlayType('application/vnd.apple.mpegurl')); } catch (e) { nat = false; }
      return {code: nat ? 'native' : mseOf(E) ? 'mse' : 'none'};
    }},
    {id: 'bt', group: 'device', codes: {ok: 'pass', off: 'warn', none: 'info'}, async run(E) {
      const b = E.nav.bluetooth;
      if (!b) return {code: 'none'};
      let on = true;
      try { if (typeof b.getAvailability === 'function') on = await Promise.race([b.getAvailability(), wait(3000, true)]); } catch (e) { on = true; }
      return {code: on ? 'ok' : 'off'};
    }},
    {id: 'clip', group: 'device', codes: {ok: 'pass', old: 'warn', none: 'warn'}, async run(E) {
      const c = E.nav.clipboard;                     // presence only: the clipboard is never read here
      if (c && typeof c.writeText === 'function' && E.win.isSecureContext !== false) return {code: 'ok'};
      let old = false;
      try { old = !!(E.doc && E.doc.queryCommandSupported && E.doc.queryCommandSupported('copy')); } catch (e) { old = false; }
      return {code: old ? 'old' : 'none'};
    }},
    {id: 'wake', group: 'device', codes: {ok: 'pass', none: 'info'}, async run(E) { return {code: E.nav.wakeLock && typeof E.nav.wakeLock.request === 'function' ? 'ok' : 'none'}; }},
    {id: 'fs', group: 'device', codes: {ok: 'pass', nopip: 'info', nofs: 'warn'}, async run(E) {
      const d = E.doc || {}, v = video(E) || {};
      const fs = !!(d.fullscreenEnabled || d.webkitFullscreenEnabled || typeof v.webkitEnterFullscreen === 'function');
      // 11.7.0: the Android app's own small window (TeleNovaNative.pip; a WebView has no page PiP), unless the device's
      // policy turns it off (a TV box): the app said "not available" on every phone
      let app = false;
      try { const N = E.win.TeleNovaNative, pol = N && N.device && N.device.policy; app = !!(N && typeof N.pip === 'function' && !(pol && pol.pip === false)); } catch (e) { app = false; }
      const pip = !!(d.pictureInPictureEnabled || typeof v.webkitSetPresentationMode === 'function' || app);
      return {code: !fs ? 'nofs' : !pip ? 'nopip' : 'ok'};
    }},
    {id: 'wasm', group: 'device', codes: {ok: 'pass', none: 'warn'}, async run(E) {
      const W = E.WebAssembly;
      try { if (W && typeof W.Module === 'function') { new W.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); return {code: 'ok'}; } } catch (e) { /* blocked */ }
      return {code: 'none'};
    }},
    {id: 'clock', group: 'device', codes: {ok: 'pass', skew: 'warn', bad: 'fail', na: 'info'}, async run(E, ctx) {
      const s = await ctx.site();
      if (s.skew == null) return {code: 'na'};
      const a = Math.abs(s.skew), v = (s.skew > 0 ? '+' : '') + s.skew + ' s';
      return {code: a > 300 ? 'bad' : a > 60 ? 'skew' : 'ok', v};
    }},
    // yes / no only: the value is never kept, shown or copied - only whether something is saved there
    {id: 'tg', group: 'accounts', codes: {yes: 'pass', no: 'info'}, async run(E) {
      let yes = false;
      try { yes = String((E.ls && E.ls.getItem('bn_tg_session')) || '').length > 6; } catch (e) { yes = false; }
      return {code: yes ? 'yes' : 'no'};
    }},
    {id: 'ai', group: 'accounts', codes: {yes: 'pass', no: 'info'}, async run(E) {
      let n = 0;
      try {
        const get = (k) => String((E.TN && E.TN.settings && E.TN.settings.get(k, '')) || '');
        for (const p of ['gemini', 'claude']) n += new Set([get(p + '_key')].concat(get(p + '_keys').split(/\r?\n/)).map((x) => x.trim()).filter(Boolean)).size;
      } catch (e) { n = 0; }
      return {code: n ? 'yes' : 'no', v: String(n)};  // a count only
    }},
    {id: 'faults', group: 'accounts', codes: {none: 'pass', some: 'info', na: 'info'}, async run(E) {
      const F = E.TNFaults;
      if (!F || typeof F.count !== 'function') return {code: 'na'};
      const n = F.count();
      return {code: n ? 'some' : 'none', v: String(n)};
    }}
  ];
  const GROUPS = ['storage', 'app', 'net', 'video', 'device', 'accounts'];
  const statusOf = (c, code) => (c.codes[code] || (code === 'error' || code === 'timeout' ? 'warn' : 'info'));

  // runs every check (in parallel, each with its own time limit); on(result) as each one ends. Never rejects.
  async function runAll(opts, on) {
    const E = envOf(opts);
    E.checkMs = opts && opts.checkMs;
    let site = null;
    const ctx = {site: () => (site || (site = probeSite(E).catch(() => ({ok: false, samples: [], text: '', skew: null}))))};
    const limit = E.checkMs || CHECK_MS;
    const one = async (c) => {
      let r;
      try { r = await Promise.race([Promise.resolve().then(() => c.run(E, ctx)), wait(limit, {code: 'timeout'})]); } catch (e) { r = {code: 'error'}; }
      if (!r || typeof r.code !== 'string') r = {code: 'error'};
      const res = {id: c.id, group: c.group, code: r.code, s: statusOf(c, r.code), v: r.v == null ? '' : String(r.v).slice(0, 120), args: Array.isArray(r.args) ? r.args.map((x) => String(x).slice(0, 60)) : []};
      try { if (on) on(res); } catch (e) { /* the painter never stops the run */ }
      return res;
    };
    return Promise.all(CHECKS.map(one));
  }
  function tally(results) {
    const t = {pass: 0, warn: 0, fail: 0, info: 0};
    for (const r of results || []) if (r && t[r.s] != null) t[r.s]++;
    return t;
  }

  // ------------------------------------------------------------ texts (he / en / ru). dc_n_ name, dc_r_ reason, dc_f_ fix
  const TEXTS = {
    he: {dc_title: 'בדיקת מכשיר', dc_hint: 'בדיקה עצמית מהירה של המכשיר והדפדפן הזה. הבדיקה רצה כאן בלבד: שום דבר לא נשלח, והדוח לא כולל מפתחות, סיסמאות, כתובות או שמות.',
      dc_again: 'בדיקה מחדש', dc_copy: 'העתקת הדוח', dc_running: 'בודק…', dc_sum: '%s תקין · %s אזהרות · %s תקלות', dc_sum_ok: 'הכול תקין במכשיר הזה', dc_wait: 'בבדיקה…',
      dc_s_pass: 'תקין', dc_s_warn: 'אזהרה', dc_s_fail: 'תקלה', dc_s_info: 'לידיעה', dc_fix: 'מה עושים:',
      dc_g_storage: 'אחסון', dc_g_app: 'האפליקציה', dc_g_net: 'רשת', dc_g_video: 'וידאו', dc_g_device: 'יכולות המכשיר', dc_g_accounts: 'חיבורים ויומן',
      dc_act_speed: 'בדיקת מהירות מלאה', dc_act_faults: 'יומן תקלות', dc_act_services: 'שירותים וחיבורים', dc_act_reload: 'טעינה מחדש', dc_act_status: 'מצב המערכת',
      dc_r_error: 'הבדיקה עצמה לא הצליחה לרוץ בדפדפן הזה.', dc_r_timeout: 'הבדיקה לא הסתיימה בזמן.',
      dc_n_ls: 'אחסון מקומי', dc_r_ls_ok: 'כתיבה וקריאה עובדות.', dc_r_ls_nearfull: 'האחסון המקומי כמעט מלא.', dc_r_ls_blocked: 'הדפדפן חוסם שמירה מקומית, ולכן הגדרות ורשימות לא יישמרו.',
      dc_f_ls_nearfull: 'נקו מטמון בהגדרות > נתונים. המועדפים וההיסטוריה לא נמחקים.', dc_f_ls_blocked: 'צאו ממצב גלישה פרטית, או אפשרו לאתר לשמור נתונים בהגדרות הדפדפן.',
      dc_n_idb: 'מסד נתונים בדפדפן', dc_r_idb_ok: 'כתיבה וקריאה עובדות.', dc_r_idb_none: 'בדפדפן הזה אין IndexedDB.', dc_r_idb_blocked: 'מסד הנתונים של הדפדפן חסום או לא עונה.',
      dc_f_idb_none: 'עדכנו את הדפדפן. בלי זה אין מטמון לתרגומי AI.', dc_f_idb_blocked: 'סגרו לשוניות אחרות של האתר, צאו ממצב פרטי ונסו שוב.',
      dc_n_quota: 'מקום פנוי לאתר', dc_r_quota_ok: 'יש מספיק מקום.', dc_r_quota_low: 'נשאר מעט מקום פנוי לאתר במכשיר.', dc_r_quota_na: 'הדפדפן לא מדווח כמה מקום יש.',
      dc_f_quota_low: 'פנו מקום במכשיר, או נקו מטמון בהגדרות > נתונים.',
      dc_n_sw: 'פתיחה בלי חיבור', dc_r_sw_ok: 'רכיב הרקע פעיל והמטמון בגרסה הנכונה.', dc_r_sw_none: 'הדפדפן לא תומך ברכיב רקע, ולכן האתר לא ייפתח בלי אינטרנט וטלגרם לא ינגן.',
      dc_r_sw_off: 'רכיב הרקע לא פעיל בלשונית הזו.', dc_r_sw_safe: 'האפליקציה במצב בטוח, ורכיב הרקע כבוי.', dc_r_sw_waiting: 'גרסה חדשה הורדה ומחכה לטעינה מחדש.',
      dc_r_sw_stale: 'המטמון הוא של גרסה %s, והאפליקציה בגרסה %s.',
      dc_f_sw_none: 'פתחו את האתר ב-https בדפדפן מעודכן, לא במצב פרטי.', dc_f_sw_off: 'טענו את העמוד מחדש פעם אחת.', dc_f_sw_safe: 'לחצו "הפעלה רגילה" בפס שלמעלה.',
      dc_f_sw_waiting: 'טענו את העמוד מחדש כדי לעבור לגרסה החדשה.', dc_f_sw_stale: 'טענו את העמוד מחדש. אם זה חוזר, נקו מטמון בהגדרות.',
      dc_n_version: 'גרסת האפליקציה', dc_r_version_ok: 'זו הגרסה האחרונה.', dc_r_version_old: 'בשרת יש גרסה חדשה יותר: %s.', dc_r_version_unknown: 'לא הצלחנו לקרוא את הגרסה מהשרת.',
      dc_f_version_old: 'טענו את העמוד מחדש כדי להתעדכן.',
      dc_n_startup: 'מהירות עליית האפליקציה', dc_r_startup_ok: 'האפליקציה עלתה בזמן סביר (מדידה של הדפדפן).', dc_r_startup_slow: 'העלייה האחרונה הייתה איטית.', dc_r_startup_na: 'הדפדפן לא מספק מדידת טעינה.',
      dc_f_startup_slow: 'בדקו את החיבור, סגרו לשוניות כבדות, וטענו שוב. עלייה שנייה מהירה יותר כי הקבצים במטמון.',
      dc_n_online: 'חיבור לאינטרנט', dc_r_online_ok: 'המכשיר מחובר.', dc_r_online_off: 'המכשיר מדווח שאין חיבור.', dc_f_online_off: 'בדקו Wi-Fi או נתונים סלולריים.',
      dc_n_site: 'גישה לאתר', dc_r_site_ok: 'האתר עונה מהר.', dc_r_site_slow: 'האתר עונה לאט.', dc_r_site_down: 'האתר לא עונה מהמכשיר הזה.',
      dc_f_site_slow: 'התקרבו לנתב או עברו לרשת אחרת, ואז הריצו בדיקת מהירות מלאה.', dc_f_site_down: 'בדקו את החיבור. אם אתרים אחרים עובדים, כבו VPN או חוסם פרסומות ונסו שוב.',
      dc_n_helper: 'שרת העזר', dc_r_helper_ok: 'שרת העזר עונה.', dc_r_helper_down: 'שרת העזר לא עונה, ולכן חלק מהמקורות והכתוביות לא יעבדו.', dc_r_helper_none: 'לא מוגדר שרת עזר.',
      dc_f_helper_down: 'נסו שוב בעוד כמה דקות. אם הגדרתם כתובת משלכם, בדקו אותה בשירותים.',
      dc_n_speed: 'קצב הורדה (הערכה)', dc_r_speed_ok: 'מדידה גסה על קובץ אחד של האתר: הקו מספיק.', dc_r_speed_slow: 'מדידה גסה על קובץ אחד של האתר: הקו איטי לצפייה.', dc_r_speed_na: 'אי אפשר למדוד כאן. השתמשו בבדיקת המהירות המלאה.',
      dc_f_speed_slow: 'הריצו בדיקת מהירות מלאה, ובחרו איכות נמוכה יותר אם צריך.',
      dc_n_mse: 'נגן הזרמה (MSE)', dc_r_mse_ok: 'נתמך.', dc_r_mse_managed: 'נתמך (הגרסה של iPhone).', dc_r_mse_none: 'לא נתמך. ינוגנו רק קישורים ישירים שהדפדפן מכיר.', dc_f_mse_none: 'עדכנו את הדפדפן או את מערכת ההפעלה.',
      dc_n_codecs: 'מקודדי וידאו וקול', dc_r_codecs_ok: 'כל המקודדים הנפוצים נתמכים.', dc_r_codecs_partial: 'לא נתמך ישירות: %s. האפליקציה ממירה כשאפשר, או בוחרת קישור אחר.', dc_r_codecs_noh264: 'הדפדפן לא מנגן H.264, המקודד הנפוץ ביותר.',
      dc_f_codecs_noh264: 'עדכנו את הדפדפן, או השתמשו באפליקציה ב-Kodi.',
      dc_n_hls: 'שידורים חיים (HLS)', dc_r_hls_native: 'נתמך ישירות בדפדפן.', dc_r_hls_mse: 'נתמך דרך נגן ההזרמה.', dc_r_hls_none: 'לא נתמך, ולכן ערוצים חיים לא ינגנו.', dc_f_hls_none: 'עדכנו את הדפדפן.',
      dc_n_bt: 'Bluetooth מהדפדפן', dc_r_bt_ok: 'זמין.', dc_r_bt_off: 'ה-Bluetooth של המכשיר כבוי.', dc_r_bt_none: 'הדפדפן הזה לא מאפשר חיבור Bluetooth מתוך אתר. אוזניות מחברים דרך הגדרות המכשיר.', dc_f_bt_off: 'הפעילו Bluetooth בהגדרות המכשיר.',
      dc_n_clip: 'העתקה ללוח', dc_r_clip_ok: 'זמינה.', dc_r_clip_old: 'זמינה בשיטה הישנה בלבד.', dc_r_clip_none: 'הדפדפן לא מאפשר העתקה אוטומטית.',
      dc_f_clip_old: 'אם העתקה נכשלת, סמנו את הטקסט והעתיקו ידנית.', dc_f_clip_none: 'סמנו את הטקסט והעתיקו ידנית.',
      dc_n_wake: 'מניעת כיבוי מסך', dc_r_wake_ok: 'זמינה.', dc_r_wake_none: 'לא זמינה בדפדפן הזה. בזמן ניגון וידאו המסך נשאר דלוק בכל מקרה.',
      dc_n_fs: 'מסך מלא ותמונה בתוך תמונה', dc_r_fs_ok: 'שניהם זמינים.', dc_r_fs_nopip: 'מסך מלא זמין. תמונה בתוך תמונה לא זמינה בדפדפן הזה.', dc_r_fs_nofs: 'הדפדפן לא מאפשר מסך מלא.',
      dc_f_fs_nofs: 'פתחו את האתר ישירות (לא בתוך אפליקציה אחרת), או התקינו אותו למסך הבית.',
      dc_n_wasm: 'WebAssembly', dc_r_wasm_ok: 'זמין.', dc_r_wasm_none: 'לא זמין, ולכן המרת קול וכתוביות AI על קבצים לא יעבדו.', dc_f_wasm_none: 'עדכנו את הדפדפן, או כבו מצב אבטחה מחמיר (Lockdown).',
      dc_n_clock: 'שעון המכשיר', dc_r_clock_ok: 'השעון מדויק.', dc_r_clock_skew: 'השעון סוטה ביותר מדקה מהשרת.', dc_r_clock_bad: 'השעון סוטה ביותר מחמש דקות, ולכן התחברויות וטלגרם עלולים להיכשל.', dc_r_clock_na: 'השרת לא החזיר שעה להשוואה.',
      dc_f_clock_skew: 'הפעילו שעה אוטומטית בהגדרות המכשיר.', dc_f_clock_bad: 'הפעילו שעה ואזור זמן אוטומטיים בהגדרות המכשיר.',
      dc_n_tg: 'טלגרם', dc_r_tg_yes: 'יש חיבור שמור במכשיר הזה.', dc_r_tg_no: 'אין חיבור שמור במכשיר הזה.',
      dc_n_ai: 'מפתחות AI', dc_r_ai_yes: 'מספר המפתחות השמורים: %s.', dc_r_ai_no: 'אין מפתחות, ולכן תרגום AI וחיפוש AI כבויים.',
      dc_n_faults: 'יומן תקלות', dc_r_faults_none: 'אין תקלות רשומות.', dc_r_faults_some: 'תקלות רשומות: %s. אפשר לפתוח את היומן.', dc_r_faults_na: 'היומן לא נטען.'},
    en: {dc_title: 'Device check', dc_hint: 'A quick self-test of this device and browser. It runs here only: nothing is sent, and the report holds no keys, passwords, addresses or names.',
      dc_again: 'Run again', dc_copy: 'Copy the report', dc_running: 'Checking…', dc_sum: '%s fine · %s warnings · %s faults', dc_sum_ok: 'Everything is fine on this device', dc_wait: 'checking…',
      dc_s_pass: 'Fine', dc_s_warn: 'Warning', dc_s_fail: 'Fault', dc_s_info: 'Note', dc_fix: 'What to do:',
      dc_g_storage: 'Storage', dc_g_app: 'The app', dc_g_net: 'Network', dc_g_video: 'Video', dc_g_device: 'Device abilities', dc_g_accounts: 'Connections and log',
      dc_act_speed: 'Full speed test', dc_act_faults: 'Fault log', dc_act_services: 'Services and connections', dc_act_reload: 'Reload', dc_act_status: 'System status',
      dc_r_error: 'The check itself could not run in this browser.', dc_r_timeout: 'The check did not finish in time.',
      dc_n_ls: 'Local storage', dc_r_ls_ok: 'Writing and reading work.', dc_r_ls_nearfull: 'Local storage is almost full.', dc_r_ls_blocked: 'The browser blocks local storage, so settings and lists will not be kept.',
      dc_f_ls_nearfull: 'Clear the cache in Settings > Data. Favourites and history are not removed.', dc_f_ls_blocked: 'Leave private browsing, or allow this site to store data in the browser settings.',
      dc_n_idb: 'Browser database', dc_r_idb_ok: 'Writing and reading work.', dc_r_idb_none: 'This browser has no IndexedDB.', dc_r_idb_blocked: 'The browser database is blocked or does not answer.',
      dc_f_idb_none: 'Update the browser. Without it AI translations are not cached.', dc_f_idb_blocked: 'Close other tabs of this site, leave private mode and try again.',
      dc_n_quota: 'Free space for the site', dc_r_quota_ok: 'There is enough space.', dc_r_quota_low: 'Little free space is left for the site on this device.', dc_r_quota_na: 'The browser does not report its space.',
      dc_f_quota_low: 'Free space on the device, or clear the cache in Settings > Data.',
      dc_n_sw: 'Opening without a connection', dc_r_sw_ok: 'The background worker is active and its cache is the right version.', dc_r_sw_none: 'The browser has no background worker, so the site will not open offline and Telegram will not play.',
      dc_r_sw_off: 'The background worker is not active in this tab.', dc_r_sw_safe: 'The app is in safe mode and the background worker is off.', dc_r_sw_waiting: 'A new version is downloaded and waits for a reload.',
      dc_r_sw_stale: 'The cache belongs to version %s and the app is version %s.',
      dc_f_sw_none: 'Open the site over https in an up-to-date browser, not in private mode.', dc_f_sw_off: 'Reload the page once.', dc_f_sw_safe: 'Press "Normal start" on the bar at the top.',
      dc_f_sw_waiting: 'Reload the page to move to the new version.', dc_f_sw_stale: 'Reload the page. If it comes back, clear the cache in Settings.',
      dc_n_version: 'App version', dc_r_version_ok: 'This is the latest version.', dc_r_version_old: 'The server has a newer version: %s.', dc_r_version_unknown: 'The version on the server could not be read.',
      dc_f_version_old: 'Reload the page to update.',
      dc_n_startup: 'App start-up speed', dc_r_startup_ok: 'The app started in reasonable time (measured by the browser).', dc_r_startup_slow: 'The last start was slow.', dc_r_startup_na: 'The browser gives no load timing.',
      dc_f_startup_slow: 'Check the connection, close heavy tabs and reload. A second start is faster because the files are cached.',
      dc_n_online: 'Internet connection', dc_r_online_ok: 'The device is connected.', dc_r_online_off: 'The device reports no connection.', dc_f_online_off: 'Check Wi-Fi or mobile data.',
      dc_n_site: 'Reaching the site', dc_r_site_ok: 'The site answers quickly.', dc_r_site_slow: 'The site answers slowly.', dc_r_site_down: 'The site does not answer from this device.',
      dc_f_site_slow: 'Move closer to the router or switch network, then run the full speed test.', dc_f_site_down: 'Check the connection. If other sites work, turn off a VPN or ad blocker and try again.',
      dc_n_helper: 'Helper server', dc_r_helper_ok: 'The helper server answers.', dc_r_helper_down: 'The helper server does not answer, so some sources and subtitles will not work.', dc_r_helper_none: 'No helper server is set.',
      dc_f_helper_down: 'Try again in a few minutes. If you set your own address, check it in Services.',
      dc_n_speed: 'Download rate (estimate)', dc_r_speed_ok: 'A rough measure on one file of the site: the line is enough.', dc_r_speed_slow: 'A rough measure on one file of the site: the line is slow for watching.', dc_r_speed_na: 'It cannot be measured here. Use the full speed test.',
      dc_f_speed_slow: 'Run the full speed test, and pick a lower quality if needed.',
      dc_n_mse: 'Streaming player (MSE)', dc_r_mse_ok: 'Supported.', dc_r_mse_managed: 'Supported (the iPhone variant).', dc_r_mse_none: 'Not supported. Only direct links the browser knows will play.', dc_f_mse_none: 'Update the browser or the operating system.',
      dc_n_codecs: 'Video and sound codecs', dc_r_codecs_ok: 'Every common codec is supported.', dc_r_codecs_partial: 'Not supported directly: %s. The app converts where it can, or picks another link.', dc_r_codecs_noh264: 'The browser does not play H.264, the most common codec.',
      dc_f_codecs_noh264: 'Update the browser, or use the app in Kodi.',
      dc_n_hls: 'Live streams (HLS)', dc_r_hls_native: 'Supported by the browser itself.', dc_r_hls_mse: 'Supported through the streaming player.', dc_r_hls_none: 'Not supported, so live channels will not play.', dc_f_hls_none: 'Update the browser.',
      dc_n_bt: 'Bluetooth from the browser', dc_r_bt_ok: 'Available.', dc_r_bt_off: 'The device\'s Bluetooth is off.', dc_r_bt_none: 'This browser does not let a site connect Bluetooth. Pair headphones in the device settings.', dc_f_bt_off: 'Turn Bluetooth on in the device settings.',
      dc_n_clip: 'Copy to clipboard', dc_r_clip_ok: 'Available.', dc_r_clip_old: 'Available by the old method only.', dc_r_clip_none: 'The browser does not allow automatic copying.',
      dc_f_clip_old: 'If a copy fails, select the text and copy it by hand.', dc_f_clip_none: 'Select the text and copy it by hand.',
      dc_n_wake: 'Keeping the screen on', dc_r_wake_ok: 'Available.', dc_r_wake_none: 'Not available in this browser. The screen stays on while a video plays anyway.',
      dc_n_fs: 'Full screen and picture-in-picture', dc_r_fs_ok: 'Both are available.', dc_r_fs_nopip: 'Full screen is available. Picture-in-picture is not available in this browser.', dc_r_fs_nofs: 'The browser does not allow full screen.',
      dc_f_fs_nofs: 'Open the site directly (not inside another app), or install it to the home screen.',
      dc_n_wasm: 'WebAssembly', dc_r_wasm_ok: 'Available.', dc_r_wasm_none: 'Not available, so sound conversion and AI subtitles on files will not work.', dc_f_wasm_none: 'Update the browser, or turn off a strict security mode (Lockdown).',
      dc_n_clock: 'Device clock', dc_r_clock_ok: 'The clock is accurate.', dc_r_clock_skew: 'The clock is more than a minute off the server.', dc_r_clock_bad: 'The clock is more than five minutes off, so sign-ins and Telegram may fail.', dc_r_clock_na: 'The server returned no time to compare.',
      dc_f_clock_skew: 'Turn on automatic time in the device settings.', dc_f_clock_bad: 'Turn on automatic time and time zone in the device settings.',
      dc_n_tg: 'Telegram', dc_r_tg_yes: 'A saved connection exists on this device.', dc_r_tg_no: 'No saved connection on this device.',
      dc_n_ai: 'AI keys', dc_r_ai_yes: 'Saved keys: %s.', dc_r_ai_no: 'No keys, so AI translation and AI search are off.',
      dc_n_faults: 'Fault log', dc_r_faults_none: 'No faults recorded.', dc_r_faults_some: 'Recorded faults: %s. The log can be opened.', dc_r_faults_na: 'The log is not loaded.'},
    ru: {dc_title: 'Проверка устройства', dc_hint: 'Быстрая самопроверка этого устройства и браузера. Она выполняется только здесь: ничего не отправляется, а в отчёте нет ключей, паролей, адресов и имён.',
      dc_again: 'Проверить снова', dc_copy: 'Скопировать отчёт', dc_running: 'Проверка…', dc_sum: 'В порядке: %s · предупреждений: %s · сбоев: %s', dc_sum_ok: 'На этом устройстве всё в порядке', dc_wait: 'проверка…',
      dc_s_pass: 'В порядке', dc_s_warn: 'Предупреждение', dc_s_fail: 'Сбой', dc_s_info: 'К сведению', dc_fix: 'Что делать:',
      dc_g_storage: 'Хранилище', dc_g_app: 'Приложение', dc_g_net: 'Сеть', dc_g_video: 'Видео', dc_g_device: 'Возможности устройства', dc_g_accounts: 'Подключения и журнал',
      dc_act_speed: 'Полный тест скорости', dc_act_faults: 'Журнал сбоев', dc_act_services: 'Сервисы и подключения', dc_act_reload: 'Перезагрузить', dc_act_status: 'Состояние системы',
      dc_r_error: 'Саму проверку не удалось выполнить в этом браузере.', dc_r_timeout: 'Проверка не завершилась вовремя.',
      dc_n_ls: 'Локальное хранилище', dc_r_ls_ok: 'Запись и чтение работают.', dc_r_ls_nearfull: 'Локальное хранилище почти заполнено.', dc_r_ls_blocked: 'Браузер блокирует локальное хранилище, поэтому настройки и списки не сохранятся.',
      dc_f_ls_nearfull: 'Очистите кэш в Настройки > Данные. Избранное и история не удаляются.', dc_f_ls_blocked: 'Выйдите из приватного режима или разрешите сайту хранить данные в настройках браузера.',
      dc_n_idb: 'База данных браузера', dc_r_idb_ok: 'Запись и чтение работают.', dc_r_idb_none: 'В этом браузере нет IndexedDB.', dc_r_idb_blocked: 'База данных браузера заблокирована или не отвечает.',
      dc_f_idb_none: 'Обновите браузер. Без неё переводы ИИ не кэшируются.', dc_f_idb_blocked: 'Закройте другие вкладки сайта, выйдите из приватного режима и повторите.',
      dc_n_quota: 'Свободное место для сайта', dc_r_quota_ok: 'Места достаточно.', dc_r_quota_low: 'На устройстве осталось мало места для сайта.', dc_r_quota_na: 'Браузер не сообщает, сколько места доступно.',
      dc_f_quota_low: 'Освободите место на устройстве или очистите кэш в Настройки > Данные.',
      dc_n_sw: 'Открытие без подключения', dc_r_sw_ok: 'Фоновый компонент активен, его кэш нужной версии.', dc_r_sw_none: 'В браузере нет фонового компонента, поэтому сайт не откроется офлайн, а Telegram не будет воспроизводиться.',
      dc_r_sw_off: 'Фоновый компонент не активен в этой вкладке.', dc_r_sw_safe: 'Приложение в безопасном режиме, фоновый компонент выключен.', dc_r_sw_waiting: 'Новая версия загружена и ждёт перезагрузки.',
      dc_r_sw_stale: 'Кэш относится к версии %s, а приложение версии %s.',
      dc_f_sw_none: 'Откройте сайт по https в актуальном браузере, не в приватном режиме.', dc_f_sw_off: 'Перезагрузите страницу один раз.', dc_f_sw_safe: 'Нажмите «Обычный запуск» на панели вверху.',
      dc_f_sw_waiting: 'Перезагрузите страницу, чтобы перейти на новую версию.', dc_f_sw_stale: 'Перезагрузите страницу. Если повторится, очистите кэш в настройках.',
      dc_n_version: 'Версия приложения', dc_r_version_ok: 'Это последняя версия.', dc_r_version_old: 'На сервере есть более новая версия: %s.', dc_r_version_unknown: 'Не удалось прочитать версию на сервере.',
      dc_f_version_old: 'Перезагрузите страницу, чтобы обновиться.',
      dc_n_startup: 'Скорость запуска приложения', dc_r_startup_ok: 'Приложение запустилось за разумное время (измерено браузером).', dc_r_startup_slow: 'Последний запуск был медленным.', dc_r_startup_na: 'Браузер не даёт данных о загрузке.',
      dc_f_startup_slow: 'Проверьте соединение, закройте тяжёлые вкладки и перезагрузите. Второй запуск быстрее: файлы уже в кэше.',
      dc_n_online: 'Подключение к интернету', dc_r_online_ok: 'Устройство подключено.', dc_r_online_off: 'Устройство сообщает, что подключения нет.', dc_f_online_off: 'Проверьте Wi-Fi или мобильные данные.',
      dc_n_site: 'Доступ к сайту', dc_r_site_ok: 'Сайт отвечает быстро.', dc_r_site_slow: 'Сайт отвечает медленно.', dc_r_site_down: 'Сайт не отвечает с этого устройства.',
      dc_f_site_slow: 'Подойдите ближе к роутеру или смените сеть, затем запустите полный тест скорости.', dc_f_site_down: 'Проверьте соединение. Если другие сайты работают, отключите VPN или блокировщик рекламы и повторите.',
      dc_n_helper: 'Вспомогательный сервер', dc_r_helper_ok: 'Вспомогательный сервер отвечает.', dc_r_helper_down: 'Вспомогательный сервер не отвечает, поэтому часть источников и субтитров не будет работать.', dc_r_helper_none: 'Вспомогательный сервер не задан.',
      dc_f_helper_down: 'Повторите через несколько минут. Если вы задали свой адрес, проверьте его в разделе «Сервисы».',
      dc_n_speed: 'Скорость загрузки (оценка)', dc_r_speed_ok: 'Грубое измерение на одном файле сайта: линии достаточно.', dc_r_speed_slow: 'Грубое измерение на одном файле сайта: линия медленная для просмотра.', dc_r_speed_na: 'Здесь измерить нельзя. Используйте полный тест скорости.',
      dc_f_speed_slow: 'Запустите полный тест скорости и при необходимости выберите качество ниже.',
      dc_n_mse: 'Потоковый плеер (MSE)', dc_r_mse_ok: 'Поддерживается.', dc_r_mse_managed: 'Поддерживается (вариант iPhone).', dc_r_mse_none: 'Не поддерживается. Будут воспроизводиться только прямые ссылки, которые понимает браузер.', dc_f_mse_none: 'Обновите браузер или операционную систему.',
      dc_n_codecs: 'Видео- и аудиокодеки', dc_r_codecs_ok: 'Все распространённые кодеки поддерживаются.', dc_r_codecs_partial: 'Не поддерживается напрямую: %s. Приложение преобразует, где возможно, или выбирает другую ссылку.', dc_r_codecs_noh264: 'Браузер не воспроизводит H.264 - самый распространённый кодек.',
      dc_f_codecs_noh264: 'Обновите браузер или используйте приложение в Kodi.',
      dc_n_hls: 'Прямые трансляции (HLS)', dc_r_hls_native: 'Поддерживается самим браузером.', dc_r_hls_mse: 'Поддерживается через потоковый плеер.', dc_r_hls_none: 'Не поддерживается, поэтому прямые каналы не будут воспроизводиться.', dc_f_hls_none: 'Обновите браузер.',
      dc_n_bt: 'Bluetooth из браузера', dc_r_bt_ok: 'Доступен.', dc_r_bt_off: 'Bluetooth на устройстве выключен.', dc_r_bt_none: 'Этот браузер не позволяет сайту подключать Bluetooth. Подключайте наушники в настройках устройства.', dc_f_bt_off: 'Включите Bluetooth в настройках устройства.',
      dc_n_clip: 'Копирование в буфер', dc_r_clip_ok: 'Доступно.', dc_r_clip_old: 'Доступно только старым способом.', dc_r_clip_none: 'Браузер не разрешает автоматическое копирование.',
      dc_f_clip_old: 'Если копирование не удалось, выделите текст и скопируйте вручную.', dc_f_clip_none: 'Выделите текст и скопируйте вручную.',
      dc_n_wake: 'Экран не гаснет', dc_r_wake_ok: 'Доступно.', dc_r_wake_none: 'Недоступно в этом браузере. Во время воспроизведения видео экран и так не гаснет.',
      dc_n_fs: 'Полный экран и картинка в картинке', dc_r_fs_ok: 'Доступно и то, и другое.', dc_r_fs_nopip: 'Полный экран доступен. Картинка в картинке в этом браузере недоступна.', dc_r_fs_nofs: 'Браузер не разрешает полный экран.',
      dc_f_fs_nofs: 'Откройте сайт напрямую (не внутри другого приложения) или установите его на главный экран.',
      dc_n_wasm: 'WebAssembly', dc_r_wasm_ok: 'Доступен.', dc_r_wasm_none: 'Недоступен, поэтому преобразование звука и ИИ-субтитры для файлов не будут работать.', dc_f_wasm_none: 'Обновите браузер или отключите строгий режим безопасности (Lockdown).',
      dc_n_clock: 'Часы устройства', dc_r_clock_ok: 'Часы точные.', dc_r_clock_skew: 'Часы расходятся с сервером больше чем на минуту.', dc_r_clock_bad: 'Часы расходятся больше чем на пять минут, поэтому вход и Telegram могут не работать.', dc_r_clock_na: 'Сервер не вернул время для сравнения.',
      dc_f_clock_skew: 'Включите автоматическое время в настройках устройства.', dc_f_clock_bad: 'Включите автоматические время и часовой пояс в настройках устройства.',
      dc_n_tg: 'Telegram', dc_r_tg_yes: 'На этом устройстве есть сохранённое подключение.', dc_r_tg_no: 'На этом устройстве нет сохранённого подключения.',
      dc_n_ai: 'Ключи ИИ', dc_r_ai_yes: 'Сохранённых ключей: %s.', dc_r_ai_no: 'Ключей нет, поэтому ИИ-перевод и ИИ-поиск выключены.',
      dc_n_faults: 'Журнал сбоев', dc_r_faults_none: 'Сбоев не записано.', dc_r_faults_some: 'Записано сбоев: %s. Журнал можно открыть.', dc_r_faults_na: 'Журнал не загружен.'}
  };
  // the texts of one result in table T (a language block): {name, why, fix}
  function words(T, r) {
    const generic = r.code === 'error' || r.code === 'timeout';
    const args = r.code === 'yes' || r.code === 'some' ? [r.v] : r.args;
    return {name: T['dc_n_' + r.id] || r.id, why: fmt(generic ? T['dc_r_' + r.code] : T['dc_r_' + r.id + '_' + r.code] || '', args), fix: fmt(T['dc_f_' + r.id + '_' + r.code] || '', args)};
  }
  // the report: English, fixed wording, built from the results only (numbers and flags)
  function report(results, meta) {
    meta = meta || {};
    const T = TEXTS.en, tl = tally(results);
    let when = '';
    try { when = new Date(meta.now || Date.now()).toISOString().replace('T', ' ').slice(0, 19) + 'Z'; } catch (e) { when = ''; }
    const lines = ['TeleNova device check', 'app ' + String(meta.version || '?').replace(/[^\d.]/g, '').slice(0, 16) + ' | ' + when + ' | ' + uaShort(meta.ua) +
      (meta.shell ? ' | shell ' + String(meta.shell).replace(/[^a-z]/gi, '').slice(0, 12) : '') + (meta.lang ? ' | lang ' + String(meta.lang).replace(/[^a-z]/gi, '').slice(0, 5) : ''),
      'pass ' + tl.pass + ' | warn ' + tl.warn + ' | fail ' + tl.fail + ' | info ' + tl.info, ''];
    for (const g of GROUPS) {
      for (const r of (results || []).filter((x) => x && x.group === g)) {
        const w = words(T, r);
        lines.push(scrub('[' + String(r.s).toUpperCase() + '] ' + w.name + (r.v ? ': ' + r.v : '') + ' - ' + w.why + (w.fix && (r.s === 'warn' || r.s === 'fail') ? ' Fix: ' + w.fix : '')));
      }
    }
    return lines.join('\n');
  }
  // where a row's button leads (a hash, or 'reload')
  const ACTIONS = {speed: ['dc_act_speed', '#/status/speed=1'], faults: ['dc_act_faults', '#/faults'], helper: ['dc_act_services', '#/services'], ai: ['dc_act_services', '#/services'],
    site: ['dc_act_speed', '#/status/speed=1'], version: ['dc_act_reload', 'reload'], sw: ['dc_act_reload', 'reload']};
  function actionOf(r) {
    const a = ACTIONS[r.id];
    if (!a) return null;
    if (r.id === 'faults') return r.code === 'some' ? a : null;
    if (r.id === 'ai') return r.code === 'no' ? a : null;
    if (r.id === 'speed') return a;
    if (r.id === 'sw' && r.code === 'safe') return null;
    return r.s === 'warn' || r.s === 'fail' ? a : null;
  }

  const core = {STATUSES, CHECKS, GROUPS, TEXTS, ACTIONS, envOf, probeSite, runAll, tally, words, report, scrub, uaShort, latency, versionOf, newer, size, fmt, actionOf, statusOf};
  if (typeof module === 'object' && module.exports) { module.exports = core; return; }

  // ------------------------------------------------------------ the page
  try {
    const TN = root.TN;
    if (!TN || !TN.registerPage || root.TNDevCheck) return;
    root.TNDevCheck = core;
    TN.i18n.add(TEXTS);
    const t = (k, ...a) => TN.t(k, ...a);
    const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
    const GLYPH = {pass: '✓', warn: '!', fail: '✕', info: 'i'};
    function css() {
      if (document.getElementById('dc_css')) return;
      const s = el('style'); s.id = 'dc_css';
      s.textContent = '.dc_acts{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.dc_sum{font-weight:700;margin:10px 0}.dc_h2{margin:20px 0 0;font-size:18px}' +
        '.dc_list{display:grid;gap:8px;margin:10px 0 0;padding:0;list-style:none;max-width:860px}.dc_row{display:grid;gap:4px}' +
        '.dc_top{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.dc_top b{flex:1 1 160px}.dc_v{color:var(--muted);font-variant-numeric:tabular-nums}' +
        '.dc_tag{min-width:5.5em;text-align:center}.dc_tag[data-s=pass]{background:#17643a;color:#fff}.dc_tag[data-s=warn]{background:#8a5a00;color:#fff}' +
        '.dc_tag[data-s=fail]{background:#8a1c1c;color:#fff}.dc_tag[data-s=info],.dc_tag[data-s=wait]{background:var(--panel2);color:var(--muted)}' +
        '.dc_why,.dc_fixp{margin:0}.dc_fixp{color:var(--muted)}.dc_fixp b{font-weight:600}.dc_row .btn{justify-self:start}';
      document.head.append(s);
    }
    // a module this page can use when it is there (status.js: trimmed / mbps / versionOf, faultlog.js: the count);
    // never waited for longer than 2.5 s and never needed
    const soft = (name) => Promise.race([Promise.resolve().then(() => TN.load(name)).catch(() => null), wait(2500, null)]);
    // 11.11.0: "Reload" of the sw / version rows. A plain reload never moved to the new version: the new worker waits for
    // SKIP_WAITING (sw.js), and while it waits the old one answers the reload from its own cache, so the row said "a new
    // version waits - reload" again after every reload. Now: look for it (reg.update, 15 s for its install), ask it to take
    // over, wait for that (4 s at most), reload. No cache is dropped here.
    async function reloadNew() {
      try {
        const sw = root.navigator && root.navigator.serviceWorker, reg = sw ? await sw.getRegistration() : null;
        if (reg) {
          if (!reg.waiting) await Promise.race([reg.update().catch(() => {}), wait(8000)]);
          const iw = reg.installing;
          if (iw && !reg.waiting) await Promise.race([wait(15000), new Promise((ok) => iw.addEventListener('statechange', () => { if (iw.state !== 'installing') ok(); }))]);
          const w = reg.waiting;
          if (w) {
            const ctl = new Promise((ok) => sw.addEventListener('controllerchange', ok, {once: true}));
            try { w.postMessage({type: 'SKIP_WAITING'}); } catch (e) { /* the reload still runs */ }
            await Promise.race([ctl, wait(4000)]);
          }
        }
      } catch (e) { /* reload anyway */ }
      try { root.location.reload(); } catch (e) { /* stays */ }
    }
    async function pageDevcheck(arg, ctx) {
      TN.page('devcheck', t('dc_title'));
      const view = TN.view();
      try {
        css();
        const alive = () => (ctx && typeof ctx.current === 'function' ? ctx.current() : view.isConnected);
        view.append(el('p', 'hint', t('dc_hint')));
        const acts = el('div', 'dc_acts'), sum = el('p', 'dc_sum', t('dc_running'));
        sum.setAttribute('role', 'status');
        const rows = {};
        let results = [], running = false;
        const link = (key, href) => { const a = el('a', 'btn ghost', t(key)); a.href = href; return a; };
        const paint = (r) => {
          const row = rows[r.id];
          if (!row) return;
          const w = words(TEXTS[TN.lang()] || TEXTS.en, r);
          row.tag.dataset.s = r.s; row.tag.textContent = GLYPH[r.s] + ' ' + t('dc_s_' + r.s);
          row.v.textContent = r.v || '';
          row.why.textContent = w.why;
          row.fix.textContent = '';
          row.fix.hidden = !(w.fix && (r.s === 'warn' || r.s === 'fail'));
          if (!row.fix.hidden) row.fix.append(el('b', '', t('dc_fix') + ' '), document.createTextNode(w.fix));
          row.act.textContent = '';
          const a = actionOf(r);
          if (a) row.act.append(a[1] === 'reload' ? TN.button('btn ghost', t(a[0]), () => { reloadNew(); }) : link(a[0], a[1]));
        };
        const run = async () => {
          if (running) return;
          running = true; again.disabled = copy.disabled = true; results = [];
          sum.textContent = t('dc_running');
          for (const id of Object.keys(rows)) { const row = rows[id]; row.tag.dataset.s = 'wait'; row.tag.textContent = t('dc_wait'); row.v.textContent = ''; row.why.textContent = ''; row.fix.hidden = true; row.act.textContent = ''; }
          try {
            await Promise.all([soft('status'), soft('faultlog')]);
            results = await runAll({}, (r) => { if (alive()) paint(r); });
          } catch (e) { results = []; }
          running = false;
          if (!alive()) return;
          again.disabled = false; copy.disabled = !results.length;
          const tl = tally(results);
          sum.textContent = results.length ? (tl.warn || tl.fail ? t('dc_sum', TN.fmtNum(tl.pass), TN.fmtNum(tl.warn), TN.fmtNum(tl.fail)) : t('dc_sum_ok')) : t('dc_r_error');
          try { if (TN.announce) TN.announce(sum.textContent); } catch (e) { /* no live region */ }
        };
        const again = TN.button('btn', t('dc_again'), run);
        const copy = TN.button('btn ghost', t('dc_copy'), () => {
          try { TN.copy(report(results, {version: TN.version, now: Date.now(), ua: navigator.userAgent, shell: TN.shell && TN.shell(), lang: TN.lang()})); } catch (e) { /* nothing to copy */ }
        });
        acts.append(again, copy, link('dc_act_faults', '#/faults'), link('dc_act_status', '#/status'));
        view.append(acts, sum);
        for (const g of GROUPS) {
          view.append(el('h2', 'dc_h2', t('dc_g_' + g)));
          const ul = el('ul', 'dc_list');
          for (const c of CHECKS.filter((x) => x.group === g)) {
            const li = el('li', 'panel dc_row'), top = el('div', 'dc_top');
            const row = {tag: el('span', 'tag dc_tag', t('dc_wait')), v: el('span', 'dc_v'), why: el('p', 'dc_why'), fix: el('p', 'dc_fixp'), act: el('div')};
            row.tag.dataset.s = 'wait'; row.v.dir = 'ltr'; row.why.dir = row.fix.dir = 'auto'; row.fix.hidden = true;
            top.append(row.tag, el('b', '', t('dc_n_' + c.id)), row.v);
            li.append(top, row.why, row.fix, row.act);
            ul.append(li);
            rows[c.id] = row;
          }
          view.append(ul);
        }
        await run();
      } catch (e) {
        try { view.append(el('p', 'hint', t('core_load_fail'))); } catch (e2) { /* nothing to draw on */ }
      }
    }
    TN.registerPage('devcheck', pageDevcheck);
  } catch (e) { /* the device check never breaks the app */ }
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
