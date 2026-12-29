'use strict';
// TeleNova resilience layer (V7.1 part R): self.TNSafe. Loaded right after version.js, before everything else, so a
// crash in any later script is still seen. ES2019 only (old TV engines): no ?. / ?? / AbortSignal.timeout.
//   guard(fn, {timeout, fallback, name})  -> async wrapper: a throw or a hang becomes the fallback, logged once
//   boundary(pageFn, {timeout, empty, onFail}) -> a page render that cannot leave a spinner or a blank page behind
//   report(err, where)        -> local log only (tn_errlog, sanitised, never synced, never sent)
//   repairStorage()           -> drops corrupt cache values, evicts the big AI caches when the quota is full
//   global error / unhandledrejection capture, crash-loop guard -> safe mode, one-time reloads (loop protected)
//   openIdb(), stallStep(), staleDecision(): pure helpers the integrator wires in (src/qa/web/safe/HOOKS.md)
// Node: module.exports = TNSafe (src/qa/web/t_safe.js, t_faults.js).
(function (root) {
  const LOG_KEY = 'tn_errlog', BOOT_KEY = 'tn_boot', TRY_KEY = 'tn_safe_try', RELOAD_PREFIX = 'tn_reload:';
  const LOG_MAX = 50, WRITES_PER_MIN = 20, MSG_MAX = 160;
  const CACHE_PREFIXES = ['tn_aisubs:', 'tn_subsai:'];
  const IGNORE_RE = /AbortError|NotAllowedError|TG_OFFLINE|TG_TIMEOUT|TG_CONNECT_FAILED|ResizeObserver loop|Failed to fetch|NetworkError|Load failed|network error/i;
  // short, calm texts; the integrator moves them into i18n.js (HOOKS.md item S1) - these are the fallback
  const TEXT = {
    he: {res_safe_on: 'מצב בטוח: אחרי כמה תקלות בהפעלה האפליקציה נפתחה בלי משימות רקע. ההגדרות שלכם שמורות.',
      res_safe_off: 'הפעלה רגילה', res_updated: 'הותקנה גרסה חדשה - טוען מחדש', res_reconnect: 'החיבור נקטע - מתחבר מחדש',
      res_page_fail: 'העמוד לא נטען. נסו שוב.', res_retry: 'נסו שוב'},
    en: {res_safe_on: 'Safe mode: after a few start-up errors the app opened without background tasks. Your settings are kept.',
      res_safe_off: 'Normal start', res_updated: 'A new version is installed - reloading', res_reconnect: 'Connection dropped - reconnecting',
      res_page_fail: 'This page did not load. Please try again.', res_retry: 'Try again'},
    ru: {res_safe_on: 'Безопасный режим: после нескольких ошибок запуска приложение открыто без фоновых задач. Ваши настройки сохранены.',
      res_safe_off: 'Обычный запуск', res_updated: 'Установлена новая версия - перезагрузка', res_reconnect: 'Соединение прервано - переподключение',
      res_page_fail: 'Страница не загрузилась. Попробуйте ещё раз.', res_retry: 'Повторить'}
  };
  function text(key, lang) {
    const t = TEXT[lang] || TEXT.he;
    return t[key] || TEXT.en[key] || key;
  }

  // ------------------------------------------------------------------ sanitising (nothing private in the log)
  function clean(s) {
    return String(s == null ? '' : s)
      // 11.8.0: the user:password@ of an address (a WebDAV / proxy URL in an error text) stayed in the log as part of
      // the "host"; it is dropped now, and ws(s):// addresses are cut to their host like http(s)://
      .replace(/((?:https?|wss?):\/\/)(?:[^\/\s?#'"@]*@)?([^\/\s?#'"]+)[^\s'")]*/gi, '$1$2')   // URL -> host only
      .replace(/\b(key|token|hash|auth|session|sig|password|pass|code)=([^&\s'"]+)/gi, '$1=***')
      .replace(/[A-Za-z0-9+\/_\-]{24,}={0,2}/g, '***')
      .slice(0, MSG_MAX);
  }
  function base(file) { return String(file || '').replace(/[?#].*$/, '').split('/').pop().slice(0, 40); }

  // ------------------------------------------------------------------ storage helpers (every access may throw)
  function lsGet(ls, k) { try { return ls ? ls.getItem(k) : null; } catch (e) { return null; } }
  function lsSet(ls, k, v) { try { if (ls) { ls.setItem(k, v); return true; } } catch (e) { /* quota / blocked */ } return false; }
  function lsDel(ls, k) { try { if (ls) ls.removeItem(k); } catch (e) { /* blocked */ } }
  function lsKeys(ls) {
    const out = [];
    try { for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k != null) out.push(k); } } catch (e) { /* blocked */ }
    return out;
  }
  function jget(ls, k, def) { try { const v = JSON.parse(lsGet(ls, k)); return v == null ? def : v; } catch (e) { return def; } }

  // evict cache keys (by prefix), largest first, until `want` characters are freed; never touches bn_* (user data)
  function evictCaches(ls, prefixes, want) {
    const pf = prefixes || CACHE_PREFIXES, list = [];
    for (const k of lsKeys(ls)) {
      if (/^bn_/.test(k) || !pf.some((p) => k.indexOf(p) === 0)) continue;
      list.push({k: k, n: (lsGet(ls, k) || '').length + k.length});
    }
    list.sort((a, b) => b.n - a.n);
    let freed = 0;
    const removed = [];
    for (const it of list) {
      if (want && freed >= want) break;
      lsDel(ls, it.k); freed += it.n; removed.push(it.k);
    }
    return {freed: freed, removed: removed};
  }

  // a value that claims to be JSON but does not parse. Caches and our own keys are removed; a corrupt bn_* (user data)
  // is only reported: store.js already falls back to the default and the next save rewrites it, a delete could sync.
  function repairStorage(ls, opt) {
    const o = opt || {}, res = {removed: [], corrupt: [], evicted: [], ok: true};
    if (!ls) { res.ok = false; return res; }
    const pv = 'x'.repeat(Math.max(1, o.need || 1)); // need: the size of the write that just failed
    try { ls.setItem('__tn_probe', pv); ls.removeItem('__tn_probe'); } catch (e) {
      const ev = evictCaches(ls, o.prefixes, o.want || 512 * 1024);
      res.evicted = ev.removed;
      try { ls.setItem('__tn_probe', pv); ls.removeItem('__tn_probe'); } catch (e2) { res.ok = false; }
    }
    for (const k of lsKeys(ls)) {
      if (!/^(bn_|tn_)/.test(k)) continue;
      const v = lsGet(ls, k);
      if (v == null || !/^\s*[\[{"]/.test(v)) continue;
      try { JSON.parse(v); } catch (e) {
        if (/^bn_/.test(k)) res.corrupt.push(k);
        else { lsDel(ls, k); res.removed.push(k); }
      }
    }
    return res;
  }

  // ------------------------------------------------------------------ pure helpers for the integrator
  // media stall ladder (TN.mediaWatch). st is kept by the caller: {at, still, reloads, done}; obs = {t (ms), time
  // (currentTime), paused, seeking, hidden, online}. -> {a: 'none'|'nudge'|'reload'|'dead'}
  function stallStep(st, obs, o) {
    const c = o || {}, nudgeAt = c.nudgeAt || 8000, reloadAt = c.reloadAt || 16000, deadAt = c.deadAt || 30000;
    const maxReloads = c.maxReloads == null ? 2 : c.maxReloads;
    if (st.done) return {a: 'none'};
    if (obs.paused || obs.seeking || obs.hidden) { st.last = obs.t; return {a: 'none'}; }
    const dt = st.last == null ? 0 : Math.max(0, Math.min(obs.t - st.last, 5000)); // a frozen tab does not count
    st.last = obs.t;
    if (st.time == null || obs.time !== st.time) { st.time = obs.time; st.still = 0; st.nudged = false; st.reloadedAt = 0; return {a: 'none'}; }
    st.still = (st.still || 0) + dt;
    st.reloads = st.reloads || 0;
    if (obs.online && st.still > 0 && st.reloads < maxReloads) { st.reloads++; st.reloadedAt = st.still; return {a: 'reload'}; }
    if (st.still >= deadAt) { st.done = true; return {a: 'dead'}; }
    if (st.still >= reloadAt && st.reloads < maxReloads && st.still - (st.reloadedAt || 0) >= (reloadAt - nudgeAt)) {
      st.reloads++; st.reloadedAt = st.still; return {a: 'reload'};
    }
    if (st.still >= nudgeAt && !st.nudged) { st.nudged = true; return {a: 'nudge'}; }
    return {a: 'none'};
  }

  // mixed versions after a deploy: what to do when a module failed or the SW changed under an open tab.
  // ss = sessionStorage. -> 'none' (same version / unknown) | 'wait' (something is playing) | 'reload' (once per version)
  function staleDecision(local, server, playing, ss) {
    if (!server || !local || String(server) === String(local)) return 'none';
    if (playing) return 'wait';
    if (lsGet(ss, 'tn_stale_reload') === String(server)) return 'none';
    lsSet(ss, 'tn_stale_reload', String(server));
    return 'reload';
  }

  // IndexedDB open that can never hang and never leaks a late connection: blocked / no answer -> null after `timeout`;
  // a success that arrives after we gave up is closed; versionchange closes the connection and calls onClose.
  function openIdb(idb, name, version, opt) {
    const o = opt || {}, ms = o.timeout || 4000, st = o.setTimeout || setTimeout;
    return new Promise((resolve) => {
      let done = false;
      const fin = (v) => { if (!done) { done = true; resolve(v); } };
      if (!idb || typeof idb.open !== 'function') return fin(null);
      let req;
      try { req = idb.open(name, version); } catch (e) { return fin(null); }
      st(() => fin(null), ms);
      req.onupgradeneeded = (ev) => { try { if (o.upgrade) o.upgrade(req.result, ev); } catch (e) { /* a broken upgrade aborts it */ } };
      req.onblocked = () => fin(null);
      req.onerror = () => fin(null);
      req.onsuccess = () => {
        const db = req.result;
        if (done) { try { db.close(); } catch (e) { /* closed */ } return; }
        db.onversionchange = () => { try { db.close(); } catch (e) { /* closed */ } if (o.onClose) o.onClose(); };
        fin(db);
      };
    });
  }

  // ------------------------------------------------------------------ the instance
  function make(opt) {
    const o = opt || {};
    const now = o.now || (() => Date.now());
    const ls = o.ls, ss = o.ss, version = String(o.version || ''), origin = String(o.origin || '');
    const tset = o.setTimeout || setTimeout, tclear = o.clearTimeout || clearTimeout;
    const reload = o.reload || (() => {});
    const listeners = [];
    let mem = [], writes = [], bootedFlag = false, badThisLoad = false, appError = false;

    // crash-loop state; a new version resets everything
    let boot = jget(ls, BOOT_KEY, null);
    if (!boot || typeof boot !== 'object' || boot.v !== version) { boot = {v: version, bad: 0, safe: false}; lsSet(ls, BOOT_KEY, JSON.stringify(boot)); }
    const safeNow = !!boot.safe;

    function sameOrigin(file) {
      if (!file) return true;            // inline / eval: ours
      if (!/^[a-z]+:\/\//i.test(file)) return true;
      return !!origin && String(file).indexOf(origin) === 0;
    }
    function ignored(msg, name, file) {
      const m = String(msg || '') + ' ' + String(name || '');
      if (IGNORE_RE.test(m)) return true;
      if (/^Script error\.?$/.test(String(msg || '').trim()) && !file) return true;
      return !sameOrigin(file);
    }
    function writeLog(entry) {
      mem.push(entry); if (mem.length > LOG_MAX) mem = mem.slice(-LOG_MAX);
      const t = now();
      writes = writes.filter((x) => t - x < 60000);
      if (writes.length >= WRITES_PER_MIN) return;           // rate limit: an error storm cannot hammer storage
      writes.push(t);
      let all = jget(ls, LOG_KEY, []);
      if (!Array.isArray(all)) all = [];
      all.push(entry);
      if (all.length > LOG_MAX) all = all.slice(-LOG_MAX);
      if (!lsSet(ls, LOG_KEY, JSON.stringify(all))) lsDel(ls, LOG_KEY); // a full disk: the log is the first to go
    }
    function route() {
      try { return String((root.location && root.location.hash) || '').replace(/^#\/?/, '').split(/[\/?]/)[0].slice(0, 20); } catch (e) { return ''; }
    }
    // kind: 'error' | 'rejection' | 'module' | 'route' | 'guard' | 'report'
    function capture(kind, info) {
      const i = info || {}, err = i.error || i.reason;
      const msg = i.message || (err && (err.message || err.code)) || String(err == null ? '' : err);
      const name = (err && err.name) || '';
      const file = i.filename || '';
      const ign = ignored(msg, name, file) || (kind === 'rejection' && err == null); // an empty rejection carries no evidence of a bad build
      const entry = {t: now(), k: kind, m: clean(msg), f: base(file), l: i.lineno || 0, v: version, r: route()};
      if (ign) entry.i = 1;
      writeLog(entry);
      const counted = !ign && (kind === 'error' || kind === 'rejection' || kind === 'module');
      if (counted && /^app\.js$/.test(entry.f)) appError = true;
      if (counted && !bootedFlag && !badThisLoad) {
        badThisLoad = true;
        boot.bad = (boot.bad || 0) + 1;
        if (boot.bad >= 2) boot.safe = true;                 // for the next load
        lsSet(ls, BOOT_KEY, JSON.stringify(boot));
      }
      for (const fn of listeners) { try { fn(entry, err); } catch (e) { /* a hook never breaks capture */ } }
      return entry;
    }
    function report(err, where) { return capture('report', {error: err instanceof Error ? err : new Error(String(err)), filename: where || ''}); }
    function booted() {
      bootedFlag = true;
      if (badThisLoad) return;                               // this load failed: keep the count (crash-loop guard)
      if (boot.bad || boot.safe) { boot.bad = 0; boot.safe = false; lsSet(ls, BOOT_KEY, JSON.stringify(boot)); } // one clean boot ends safe mode
      lsDel(ss, TRY_KEY);
    }
    function leaveSafe() { boot = {v: version, bad: 0, safe: false}; lsSet(ls, BOOT_KEY, JSON.stringify(boot)); lsDel(ss, TRY_KEY); }
    // DOMContentLoaded: app.js crashed before it exported TN -> one reload straight into safe mode
    function rescue(hasApp) {
      if (hasApp || !appError || lsGet(ss, TRY_KEY)) return false;
      if (!lsSet(ss, TRY_KEY, '1')) return false;            // no sessionStorage: a reload could loop forever
      boot.safe = true; lsSet(ls, BOOT_KEY, JSON.stringify(boot));
      reload();
      return true;
    }
    // any automatic reload goes through here: at most once per tag per tab session (no reload loops)
    function reloadOnce(tag) {
      const k = RELOAD_PREFIX + tag;
      if (lsGet(ss, k)) return false;
      if (!lsSet(ss, k, '1')) return false;                  // no sessionStorage: never reload automatically
      reload();
      return true;
    }

    // guard(fn, {timeout, fallback, name}): call it, never throws, never hangs past timeout. fallback may be a value or
    // a function (err) -> value. A timeout passes an AbortSignal to fn (fn(signal, ...args)) when opt.signal is set.
    function guard(fn, g) {
      const c = g || {}, ms = c.timeout || 0, name = c.name || fn.name || 'guard';
      const fb = (e) => (typeof c.fallback === 'function' ? c.fallback(e) : c.fallback);
      return function () {
        const args = Array.prototype.slice.call(arguments);
        let ac = null;
        if (c.signal && typeof root.AbortController === 'function') { ac = new root.AbortController(); args.unshift(ac.signal); }
        return new Promise((resolve) => {
          let done = false, tm = null;
          const end = (v) => { if (!done) { done = true; if (tm) tclear(tm); resolve(v); } };
          const fail = (e) => {
            if (done) return;
            capture('guard', {error: e, filename: name});
            Promise.resolve().then(() => fb(e)).then(end, () => end(undefined));
          };
          if (ms > 0) tm = tset(() => { const e = new Error('timeout'); e.code = 'timeout'; if (ac) { try { ac.abort(); } catch (x) { /* old engine */ } } fail(e); }, ms);
          let r;
          try { r = fn.apply(this, args); } catch (e) { fail(e); return; }
          Promise.resolve(r).then(end, fail);
        });
      };
    }

    // boundary(pageFn, {timeout, empty(view), onFail(view, err, retry)}): pageFn(view, ...args) may throw, reject or
    // hang. On a throw / reject, or when after `timeout` the view is still empty (empty(view) true), onFail draws the
    // calm error card with Retry. A slow page that already shows content is never replaced.
    function boundary(pageFn, b) {
      const c = b || {}, ms = c.timeout || 25000;
      const empty = c.empty || ((v) => !v || !v.children || v.children.length === 0);
      return function wrapped(view) {
        const args = arguments, self = this;
        let settled = false, failed = false, tm = null;
        const retry = () => wrapped.apply(self, args);
        const fail = (e) => {
          if (failed) return; failed = true; settled = true; if (tm) tclear(tm);
          capture('route', {error: e, filename: c.name || 'page'});
          try { if (c.onFail) c.onFail(view, e, retry); } catch (x) { /* the card itself must not crash the router */ }
        };
        tm = tset(() => {
          if (settled) return;
          let isEmpty = false;
          try { isEmpty = empty(view); } catch (e) { isEmpty = false; }
          if (isEmpty) { const e = new Error('timeout'); e.code = 'timeout'; fail(e); }
        }, ms);
        let r;
        try { r = pageFn.apply(self, args); } catch (e) { fail(e); return undefined; }
        Promise.resolve(r).then(() => { settled = true; if (tm) tclear(tm); }, fail);
        return r;
      };
    }

    // listeners on the real window (never in capture phase: resource 404s do not bubble and stay out)
    function install(win) {
      if (!win || !win.addEventListener) return;
      win.addEventListener('error', (ev) => { capture('error', {message: ev.message, filename: ev.filename, lineno: ev.lineno, error: ev.error}); });
      win.addEventListener('unhandledrejection', (ev) => { capture('rejection', {reason: ev.reason}); });
      // 11.17.1 (owner's photo: a library's alert() over a film on the TV): a native dialog stops the whole page, and with
      // it the playing film, until somebody presses OK. The app has no alert() of its own: what a library says goes to the log
      try { win.alert = (m) => { capture('report', {message: 'alert: ' + String(m == null ? '' : m), filename: 'alert'}); }; } catch (e) { /* a browser that refuses: as before */ }
    }

    return {
      capture: capture, report: report, ignored: ignored, booted: booted, leaveSafe: leaveSafe, rescue: rescue,
      reloadOnce: reloadOnce, guard: guard, boundary: boundary, install: install,
      safe: () => safeNow,
      log: () => { const l = jget(ls, LOG_KEY, null); return Array.isArray(l) && l.length >= mem.length ? l : mem.slice(); },
      clearLog: () => { mem = []; lsDel(ls, LOG_KEY); },
      onCapture: (fn) => { listeners.push(fn); },
      repairStorage: (opt2) => repairStorage(ls, opt2),
      state: () => ({v: boot.v, bad: boot.bad, safe: !!boot.safe})
    };
  }

  const TNSafe = {make: make, clean: clean, evictCaches: evictCaches, repairStorage: repairStorage, stallStep: stallStep,
    staleDecision: staleDecision, openIdb: openIdb, text: text, TEXT: TEXT, LOG_KEY: LOG_KEY, BOOT_KEY: BOOT_KEY};

  // the page instance: real globals, global capture on at once
  if (root.window === root && root.document) {
    let ls = null, ss = null;
    try { ls = root.localStorage; } catch (e) { /* blocked */ }
    try { ss = root.sessionStorage; } catch (e) { /* blocked */ }
    const inst = make({ls: ls, ss: ss, version: root.WEB_VERSION || '', origin: (root.location && root.location.origin) || '',
      reload: () => { try { root.location.reload(); } catch (e) { /* nothing */ } }});
    for (const k in inst) TNSafe[k] = inst[k];
    inst.install(root);
    try {
      root.document.addEventListener('DOMContentLoaded', () => { setTimeout(() => inst.rescue(!!(root.TN && root.TNStarted)), 0); });   // 11.11.0: also a start that threw before the first page
    } catch (e) { /* no DOM */ }
  }
  root.TNSafe = TNSafe;
  if (typeof module !== 'undefined' && module.exports) module.exports = TNSafe;
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
