'use strict';
// 9.4.9 (stabilisation plan): the LOCAL fault log - self.TNFaults, page #/faults. Loaded on demand (TN.load('faultlog'),
// app.js also loads it once the app is idle); never part of the start-up scripts.
// What it keeps: a capped ring (200 entries / 64 KB of UTF-8, localStorage key FL_KEY) of
//   error / rejection / module / route / guard / report   what safe.js (TNSafe) captured - taken from TNSafe.log() and
//                                                          live through TNSafe.onCapture, so nothing is listened to twice
//   player                                                 a start that ended in an error (perf.js records, host name only)
//   repair                                                 the self-repair actions of safe.js: storage repair / cache
//                                                          eviction, a one-time reload, safe mode on / left
// each with: first time, last time, route, short message, repeat count (the same fault is ONE entry), app version.
// Privacy: every message goes through redact() - an address keeps origin + path only (no query, no fragment, no user
// info), key=value secrets and anything that looks like a key / token / id are replaced by ***. The key is outside the
// bn_* / tn_* names, so sync, Transfer and backup never see it. This file sends nothing itself: it has no fetch / XHR /
// beacon / WebSocket (src/qa/web/t_faultlog.js checks that). 23/12: "Save as a file" and the owner's own copy of the
// log (Settings > Log sync: his Google Drive / Telegram Saved Messages) are logsync.js's (TNLogSync), which takes text().
// Failure-proof: every entry point is wrapped; an exception in here never reaches the app.
// Node: module.exports = the pure core (src/qa/web/t_faultlog.js).
(function (root) {
  const FL_KEY = 'telenova_faultlog', MAX = 200, MAX_BYTES = 64 * 1024, MSG_MAX = 200, WRITES_PER_MIN = 30;
  const KINDS = ['error', 'rejection', 'module', 'route', 'guard', 'report', 'player', 'repair'];

  // ------------------------------------------------------------ pure: redaction
  // an address -> scheme://host[:port]/path (no user info, no query, no fragment); magnet / blob / data -> the scheme only
  // A path part that carries a value ("realdebrid=KEY", "token:abc") or is one long opaque word with a digit is hidden.
  function cutUrl(u) {
    const m = /^([a-z][a-z0-9+.-]*:\/\/)(?:[^@\/?#\s]*@)?([^\/?#\s]*)([^?#\s]*)/i.exec(u);
    if (!m) return '';
    const path = m[3].split('/').map((seg) => {
      if (/[=|]/.test(seg) || /%3d/i.test(seg)) return '***';
      return /^[A-Za-z0-9_~-]{20,}$/.test(seg) && /\d/.test(seg) && /[A-Za-z]/.test(seg) ? '***' : seg;
    }).join('/');
    return m[1] + m[2] + path;
  }
  // a word that names a secret, alone or inside a compound name (access_token, client-secret, apiKey, "password")
  const SECRET_WORD = '(?:[A-Za-z0-9]+[_-])*(?:access|refresh|api|client|auth|session|bot|private|secret|id)?' +
    '(?:key|apikey|token|auth|authorization|bearer|session|sig|signature|password|passwd|pass|pwd|secret|cookie)(?:[_-][A-Za-z0-9]+)*';
  const SECRET_RX = new RegExp('\\b(' + SECRET_WORD + '|phone|user|username|login|name)["\']?\\s*[=:]\\s*(?:bearer\\s+)?("[^"]*"|\'[^\']*\'|[^&\\s\'",;)}\\]]+)', 'gi');
  // a long opaque run. With '/' in it (base64, a string session) it is hidden as a whole when it mixes digits, upper
  // and lower case; otherwise it is a path and only its long parts go
  const opaque = (run) => {
    if (run.indexOf('/') < 0) return '***';
    if (/\d/.test(run) && /[A-Z]/.test(run) && /[a-z]/.test(run)) return '***';
    return run.replace(/[A-Za-z0-9+_-]{24,}={0,2}/g, '***');
  };
  function redact(s, max) {
    return String(s == null ? '' : s)
      .replace(/\b(magnet|blob|data):[^\s'"<>)]*/gi, '$1:***')
      .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"<>)]+/gi, cutUrl)
      .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '***')                                   // e-mail addresses
      .replace(SECRET_RX, '$1=***')                                                      // key=value, key: value, "key":"value", Authorization: Bearer x
      .replace(/\bbearer\s+[^\s'",;)]+/gi, 'Bearer ***')                                  // a bearer token on its own
      .replace(/\b(hash|pass|code|id|peer|chat)=([^&\s'",;)]+)/gi, '$1=***')                // weaker words: only as key=value ("code: 404" stays)
      .replace(/\b\d{5,}:[A-Za-z0-9_-]{20,}/g, '***')                                    // bot tokens
      .replace(/[A-Za-z0-9+/_-]{24,}={0,2}/g, opaque)                                    // long opaque strings (keys, sessions, hashes)
      .replace(/\b[0-9a-f]{16,}\b/gi, '***')
      .replace(/\+?\d[\d -]{7,}\d/g, '***')                                              // phone numbers, long numeric ids
      .replace(/\s+/g, ' ').trim()
      .slice(0, max || MSG_MAX);
  }
  const word = (v, n) => String(v == null ? '' : v).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, n || 24);
  function utf8len(s) {
    let n = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      n += c < 0x80 ? 1 : c < 0x800 ? 2 : (c >= 0xd800 && c <= 0xdbff) ? (i++, 4) : 3;
    }
    return n;
  }

  // ------------------------------------------------------------ pure: the ring
  // o: {load() -> saved object | null, save(object), now(), version, route(), max, maxBytes, later(fn)}
  // An entry: {t first seen, u last seen, k kind, m message, f file, l line, r route, v version, n count}
  function makeRing(o) {
    o = o || {};
    const max = o.max || MAX, maxBytes = o.maxBytes || MAX_BYTES;
    const now = o.now || (() => Date.now());
    const later = o.later || ((fn) => setTimeout(fn, 400));
    let st = null, dirty = false, timer = null, writes = [];
    function state() {
      if (st) return st;
      let d = null;
      try { d = o.load ? o.load() : null; } catch (e) { d = null; }
      st = {v: 1, hw: 0, pw: 0, list: []};
      if (d && typeof d === 'object' && Array.isArray(d.list)) {
        st.hw = Number(d.hw) || 0; st.pw = Number(d.pw) || 0;
        st.list = d.list.filter((e) => e && typeof e === 'object' && typeof e.m === 'string' && typeof e.k === 'string').slice(-max);
      }
      return st;
    }
    const sig = (e) => [e.k, e.m, e.f || '', e.r || '', e.v || ''].join('|');
    function trim() {
      const s = state();
      if (s.list.length > max) s.list = s.list.slice(-max);
      while (s.list.length > 1 && utf8len(JSON.stringify(s)) > maxBytes) s.list.shift();   // the oldest goes first
    }
    function flush() {
      timer = null;
      if (!dirty) return true;
      dirty = false;
      try { trim(); if (o.save) o.save(state()); return true; } catch (e) { return false; }   // a full disk: the log stays in memory
    }
    // 11.11.0: the limit counts real writes (one per scheduled flush), and a fault past it is written when the minute
    // ends. Before, every add counted (30 faults inside one 400 ms flush used up the minute) and a fault past the limit
    // set no timer at all: it stayed in memory only, lost when the app was killed (an Android TV / iPhone app in the
    // background gets no pagehide), unless another fault came a minute later.
    function touch() {
      dirty = true;
      if (timer) return;                                   // a write is already on its way and takes this one too
      const t = now();
      writes = writes.filter((x) => t - x < 60000);
      timer = 1;
      if (writes.length >= WRITES_PER_MIN) { (o.laterMs || ((fn, ms) => setTimeout(fn, ms)))(flush, 60000 - (t - writes[0])); return; }   // an error storm cannot hammer the storage
      writes.push(t);
      later(flush);
    }
    // add({k, m, f, l, r, t, v}) -> the entry (new or the repeated one), null when there is nothing to keep
    function add(x) {
      try {
        x = x || {};
        const k = KINDS.indexOf(x.k) >= 0 ? x.k : 'report';
        const m = redact(x.m, maxOf(k));
        if (!m) return null;
        const t = Number(x.t) || now();
        let r = x.r;
        if (r == null) { try { r = o.route ? o.route() : ''; } catch (e) { r = ''; } }
        const e = {t, u: t, k, m, f: word(String(x.f || '').replace(/[?#].*$/, '').split('/').pop(), 40), l: Number(x.l) || 0, r: word(r, 20),
          v: word(x.v != null ? x.v : o.version, 16), n: 1};
        const s = state(), key = sig(e), at = s.list.findIndex((y) => sig(y) === key);
        if (at >= 0) {                                     // a repeat: one entry, counted, moved to the newest place
          const old = s.list.splice(at, 1)[0];
          old.n = Math.min(999999, (Number(old.n) || 1) + 1);
          old.u = Math.max(Number(old.u) || 0, t);
          if (e.l && !old.l) old.l = e.l;
          s.list.push(old);
          touch();
          return old;
        }
        s.list.push(e);
        if (s.list.length > max) s.list = s.list.slice(-max);
        touch();
        if (o.onAdd) { try { o.onAdd(e); } catch (x) { /* never */ } }
        return e;
      } catch (e) { return null; }
    }
    return {
      add, flush,
      list: () => state().list.map((e) => Object.assign({}, e)),
      count: () => state().list.length,
      total: () => state().list.reduce((a, e) => a + (Number(e.n) || 1), 0),
      clear() { const s = state(); s.list = []; dirty = true; return flush(); },
      marks: () => ({hw: state().hw, pw: state().pw}),
      setMark(name, v) { const s = state(); if ((name === 'hw' || name === 'pw') && Number(v) > s[name]) { s[name] = Number(v); touch(); } },
      bytes: () => utf8len(JSON.stringify(state()))
    };
  }

  // ------------------------------------------------------------ pure: taking faults from safe.js and perf.js
  // TNSafe.log() entries ({t, k, m, f, l, v, r, i}) newer than the mark; an ignored one (i: aborts, network noise) is skipped
  function importSafe(ring, entries) {
    let n = 0, top = ring.marks().hw;
    const hw = top;
    for (const e of Array.isArray(entries) ? entries : []) {
      if (!e || typeof e !== 'object' || !(Number(e.t) > hw)) continue;
      if (Number(e.t) > top) top = Number(e.t);
      if (e.i) continue;
      if (ring.add({k: e.k, m: e.m, f: e.f, l: e.l, r: e.r || '', t: e.t, v: e.v})) n++;
    }
    ring.setMark('hw', top);
    return n;
  }
  // one live TNSafe capture (the onCapture listener)
  function onSafe(ring, e) {
    if (!e || typeof e !== 'object') return null;
    ring.setMark('hw', Number(e.t) || 0);
    if (e.i) return null;
    return ring.add({k: e.k, m: e.m, f: e.f, l: e.l, r: e.r || '', t: e.t, v: e.v});
  }
  // perf.js records that ended in an error: kind, host name, the last stage reached (perf.js keeps no address)
  function importPerf(ring, recs) {
    let n = 0, top = ring.marks().pw;
    const pw = top;
    for (const r of Array.isArray(recs) ? recs : []) {
      if (!r || !(Number(r.at) > pw)) continue;
      const rl = rdLine(r);
      if (r.out !== 'error' && !rl) continue;
      if (Number(r.at) > top) top = Number(r.at);
      if (rl) { if (ring.add({k: 'player', m: rl, f: 'player.js', r: 'player', t: r.at})) n++; continue; }
      const st = Array.isArray(r.st) ? r.st.filter((s) => s && s.s) : [];
      const last = st.filter((s) => s.s !== 'error').pop(), err = st.find((s) => s.s === 'error');
      let why = '';
      if (err && err.x && typeof err.x === 'object') why = Object.keys(err.x).slice(0, 3).map((k) => (k === 'x' ? String(err.x[k]) : k + ' ' + err.x[k])).join(', ');
      const m = 'playback failed: ' + word(r.kind, 8) + (r.host ? ' from ' + word(r.host, 60) : '') + (last ? ', last stage ' + word(last.s, 24) : '') + (why ? ' (' + why + ')' : '');
      if (ring.add({k: 'player', m, f: 'player.js', r: 'player', t: r.at})) n++;
    }
    ring.setMark('pw', top);
    return n;
  }
  // RD start: a Real-Debrid start (a record with an 'rd...' stage) that failed, was left after 8 s, or took over 8 s ->
  // one line with the time of every stage and its reason code. Stage names, codes and a host label only
  function rdLine(r) {
    const st = Array.isArray(r && r.st) ? r.st.filter((s) => s && s.s) : [];
    if (!r || !r.out || r.out === 'switched' || !st.some((s) => /^rd/.test(s.s))) return '';
    const p = st.find((s) => s.s === 'playing') || st.find((s) => s.s === 'first_frame'), ms = r.out === 'playing' && p ? p.t : Number(r.ms) || 0;
    if (r.out !== 'error' && ms <= 8000) return '';
    const sec = (n) => (Math.round(n / 100) / 10).toFixed(1);
    return 'RD start ' + (r.out === 'error' ? 'failed' : r.out === 'playing' ? 'slow' : 'left by the viewer') + ' after ' + sec(ms) + 's: ' +
      st.filter((s) => s.s !== 'click').sort((a, b) => a.t - b.t).map((s) => word(s.s, 14) + ' ' + sec(s.t) + (s.x && s.x.x != null ? '(' + word(s.x.x, 20) + ')' : '')).join(', ');
  }
  const maxOf = (k) => (k === 'player' ? 900 : MSG_MAX);
  // the result of TNSafe.repairStorage() -> a short line with counts only (key names may hold ids), '' when nothing was done
  function repairLine(res) {
    if (!res || typeof res !== 'object') return '';
    const ev = (res.evicted || []).length, rm = (res.removed || []).length, co = (res.corrupt || []).length, parts = [];
    if (ev) parts.push('evicted ' + ev + ' cache entries (storage was full)');
    if (rm) parts.push('removed ' + rm + ' corrupt cache values');
    if (co) parts.push(co + ' corrupt saved values left for the next save');
    if (res.ok === false) parts.push('storage still refuses writes');
    return parts.length ? 'storage repair: ' + parts.join(', ') : '';
  }
  // wraps the self-repair functions of a TNSafe object so each action leaves a line; never changes what they return.
  // Idempotent (a second attach does nothing). -> the number of functions wrapped
  function watchRepairs(ring, S) {
    if (!S || typeof S !== 'object' || S.__tnFaults) return 0;
    let n = 0;
    const wrap = (name, after) => {
      const orig = S[name];
      if (typeof orig !== 'function') return;
      try {
        S[name] = function () {
          const r = orig.apply(this, arguments);
          try { after(r, arguments); } catch (e) { /* the log never breaks a repair */ }
          return r;
        };
        n++;
      } catch (e) { /* a frozen object: nothing is watched */ }
    };
    wrap('repairStorage', (r) => { const m = repairLine(r); if (m) { ring.add({k: 'repair', m, f: 'safe.js'}); ring.flush(); } });
    wrap('reloadOnce', (r, a) => { if (r) { ring.add({k: 'repair', m: 'automatic reload (once): ' + word(a[0], 30), f: 'safe.js'}); ring.flush(); } });
    wrap('leaveSafe', () => { ring.add({k: 'repair', m: 'safe mode left', f: 'safe.js'}); ring.flush(); });
    wrap('rescue', (r) => { if (r) { ring.add({k: 'repair', m: 'app did not start: reload into safe mode', f: 'safe.js'}); ring.flush(); } });
    try { S.__tnFaults = 1; } catch (e) { /* frozen */ }
    try { if (typeof S.safe === 'function' && S.safe()) ring.add({k: 'repair', m: 'started in safe mode (background tasks off)', f: 'safe.js'}); } catch (e) { /* nothing */ }
    return n;
  }
  // everything together: import what was captured so far, then listen. env: {TNSafe, TNPerf}
  function attach(ring, env) {
    const out = {safe: 0, perf: 0, live: false, repairs: 0};
    env = env || {};
    try { if (env.TNSafe && typeof env.TNSafe.log === 'function') out.safe = importSafe(ring, env.TNSafe.log()); } catch (e) { /* no log */ }
    try { if (env.TNPerf && typeof env.TNPerf.last === 'function') out.perf = importPerf(ring, env.TNPerf.last(20)); } catch (e) { /* no perf */ }
    try {
      if (env.TNSafe && typeof env.TNSafe.onCapture === 'function') { env.TNSafe.onCapture((e) => { try { onSafe(ring, e); } catch (x) { /* never */ } }); out.live = true; }
    } catch (e) { /* no live capture */ }
    try { out.repairs = watchRepairs(ring, env.TNSafe); } catch (e) { /* nothing */ }
    return out;
  }

  // ------------------------------------------------------------ pure: the export text (plain, English, no secrets)
  const iso = (t) => { try { return new Date(t).toISOString().replace('T', ' ').slice(0, 19) + 'Z'; } catch (e) { return ''; } };
  function text(list, meta) {
    meta = meta || {};
    const lines = ['TeleNova fault log (from this device)', 'app ' + word(meta.version, 16) + ' | ' + iso(meta.now || Date.now()) + ' | entries ' + (list || []).length];
    for (const e of (list || []).slice().sort((a, b) => (b.u || b.t) - (a.u || a.t))) {
      lines.push([iso(e.u || e.t), word(e.k, 12), 'x' + (Number(e.n) || 1), 'v' + (word(e.v, 16) || '?'), e.r ? '#/' + word(e.r, 20) : '-',
        (word(e.f, 40) || '-') + (Number(e.l) ? ':' + Number(e.l) : ''), redact(e.m, maxOf(e.k))].join(' | '));
    }
    return lines.join('\n');
  }

  const core = {FL_KEY, MAX, MAX_BYTES, KINDS, redact, cutUrl, utf8len, makeRing, importSafe, importPerf, rdLine, onSafe, repairLine, watchRepairs, attach, text};
  if (typeof module === 'object' && module.exports) { module.exports = core; return; }

  // ------------------------------------------------------------ the page instance
  try {
    if (root.TNFaults) return;
    let ls = null;
    try { ls = root.localStorage; } catch (e) { ls = null; }
    const TN = root.TN || null;
    // TN.kv (store.js makeKv): the key is declared with a cap and as the FIRST thing to drop when the storage is full
    let kv = null;
    try { if (TN && TN.kv && TN.kv.def && TN.kv.setRaw) { TN.kv.def(FL_KEY, {owner: 'faultlog', raw: true, evictPrio: 0, cap: MAX_BYTES * 2}); kv = TN.kv; } } catch (e) { kv = null; }
    const ring = makeRing({
      load: () => { try { return JSON.parse(ls.getItem(FL_KEY) || 'null'); } catch (e) { return null; } },
      save: (obj) => {
        const s = JSON.stringify(obj);
        try { if (kv) kv.setRaw(FL_KEY, s); else ls.setItem(FL_KEY, s); } catch (e) { try { ls.removeItem(FL_KEY); } catch (e2) { /* blocked */ } }
      },
      version: (TN && TN.version) || root.WEB_VERSION || '',
      route: () => { try { return String((root.location && root.location.hash) || '').replace(/^#\/?/, '').split(/[\/?]/)[0]; } catch (e) { return ''; } },
      // 23/12: a new fault -> logsync.js copies the log a little later (when the owner's copy is on)
      onAdd: () => { try { if (root.TNLogSync && root.TNLogSync.note) root.TNLogSync.note('faults'); } catch (e) { /* never a fault */ } }
    });
    const sync = () => { try { return attachOnce(); } catch (e) { return null; } };
    let attached = false;
    function attachOnce() {
      if (!attached) { attached = true; return attach(ring, {TNSafe: root.TNSafe, TNPerf: root.TNPerf}); }
      try { if (root.TNPerf && root.TNPerf.last) importPerf(ring, root.TNPerf.last(20)); } catch (e) { /* no perf */ }
      return null;
    }
    const api = {
      redact, text: () => { sync(); return text(ring.list(), {version: (TN && TN.version) || '', now: Date.now()}); },
      // note(kind, message, {file, line}): for a module that wants to leave a line itself (player errors, repairs)
      note(kind, message, x) { try { return !!ring.add({k: kind, m: message, f: x && x.file, l: x && x.line}); } catch (e) { return false; } },
      list: () => { sync(); return ring.list(); },
      count: () => { sync(); return ring.count(); },
      clear: () => { try { return ring.clear(); } catch (e) { return false; } },
      flush: () => ring.flush(), sync, core
    };
    root.TNFaults = api;
    sync();
    try { root.addEventListener('pagehide', () => { try { ring.flush(); } catch (e) { /* closing */ } }); } catch (e) { /* no events */ }

    if (!TN || !TN.registerPage) return;
    TN.i18n.add({
      he: {fl_title: 'יומן תקלות', fl_hint: 'תקלות שהאפליקציה זיהתה במכשיר הזה, ופעולות התיקון העצמי שלה. היומן נשמר במכשיר; עותק שלו עובר רק ל-Google Drive או לטלגרם שלכם, כשסנכרון היומנים פועל (הגדרות > האפליקציה). כתובות נשמרות בלי פרמטרים, ומפתחות או מזהים מוסתרים.',
        fl_empty: 'אין תקלות רשומות', fl_empty_txt: 'כשתקרה תקלה היא תופיע כאן, עם השעה, המסך והגרסה.', fl_copy: 'העתקת היומן', fl_export: 'שמירה כקובץ', fl_clear: 'ניקוי היומן',
        fl_clear_q: 'לנקות את יומן התקלות?', fl_clear_txt: 'כל הרשומות יימחקו מהמכשיר הזה.', fl_cleared: 'היומן נוקה', fl_sum: '%s תקלות שונות · %s אירועים בסך הכול', fl_times: '%s פעמים',
        fl_first: 'לראשונה: %s', fl_screen: 'מסך: %s', fl_ver: 'גרסה %s', fl_devcheck: 'בדיקת מכשיר', fl_saved: 'הקובץ נשמר',
        fl_k_error: 'שגיאה', fl_k_rejection: 'פעולה שנכשלה', fl_k_module: 'טעינת רכיב', fl_k_route: 'טעינת מסך', fl_k_guard: 'פעולה מוגנת', fl_k_report: 'דיווח', fl_k_player: 'נגן', fl_k_repair: 'תיקון עצמי'},
      en: {fl_title: 'Fault log', fl_hint: 'Faults the app noticed on this device, and its own repair actions. The log is kept on this device; a copy goes only to your own Google Drive or Telegram, when Log sync is on (Settings > The app). Addresses are kept without parameters; keys and ids are hidden.',
        fl_empty: 'No faults recorded', fl_empty_txt: 'When a fault happens it shows here, with the time, the screen and the version.', fl_copy: 'Copy the log', fl_export: 'Save as a file', fl_clear: 'Clear the log',
        fl_clear_q: 'Clear the fault log?', fl_clear_txt: 'Every entry is removed from this device.', fl_cleared: 'The log was cleared', fl_sum: '%s different faults · %s events in all', fl_times: '%s times',
        fl_first: 'First seen: %s', fl_screen: 'Screen: %s', fl_ver: 'Version %s', fl_devcheck: 'Device check', fl_saved: 'The file was saved',
        fl_k_error: 'Error', fl_k_rejection: 'Failed action', fl_k_module: 'Component load', fl_k_route: 'Screen load', fl_k_guard: 'Guarded action', fl_k_report: 'Report', fl_k_player: 'Player', fl_k_repair: 'Self-repair'},
      ru: {fl_title: 'Журнал сбоев', fl_hint: 'Сбои, которые приложение заметило на этом устройстве, и его действия по самовосстановлению. Журнал хранится на этом устройстве; копия попадает только в ваш Google Drive или Telegram, когда включена синхронизация журналов (Настройки > Приложение). Адреса сохраняются без параметров, ключи и идентификаторы скрыты.',
        fl_empty: 'Сбоев не записано', fl_empty_txt: 'Когда произойдёт сбой, он появится здесь - со временем, экраном и версией.', fl_copy: 'Скопировать журнал', fl_export: 'Сохранить в файл', fl_clear: 'Очистить журнал',
        fl_clear_q: 'Очистить журнал сбоев?', fl_clear_txt: 'Все записи будут удалены с этого устройства.', fl_cleared: 'Журнал очищен', fl_sum: 'Разных сбоев: %s · всего событий: %s', fl_times: '%s раз',
        fl_first: 'Впервые: %s', fl_screen: 'Экран: %s', fl_ver: 'Версия %s', fl_devcheck: 'Проверка устройства', fl_saved: 'Файл сохранён',
        fl_k_error: 'Ошибка', fl_k_rejection: 'Неудачное действие', fl_k_module: 'Загрузка компонента', fl_k_route: 'Загрузка экрана', fl_k_guard: 'Защищённое действие', fl_k_report: 'Отчёт', fl_k_player: 'Плеер', fl_k_repair: 'Самовосстановление'}
    });
    const t = (k, ...a) => TN.t(k, ...a);
    const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
    function css() {
      if (document.getElementById('fl_css')) return;
      const s = el('style'); s.id = 'fl_css';
      s.textContent = '.fl_acts{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.fl_list{display:grid;gap:8px;max-width:860px;list-style:none;margin:0;padding:0}' +
        '.fl_row{display:grid;gap:4px}.fl_top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.fl_top time{color:var(--muted);font-size:.85em}' +
        '.fl_msg{margin:0;font-family:ui-monospace,Consolas,monospace;font-size:.9em;overflow-wrap:anywhere;text-align:left}' +
        '.fl_meta{margin:0;color:var(--muted);font-size:.85em}.fl_n{font-weight:700}.fl_fix{background:var(--panel2);color:var(--muted)}';
      document.head.append(s);
    }
    // 23/12: logsync.js saves it the same way on every device (the Android app's folder, the iPhone / Mac apps' Files /
    // save panel, a browser's downloads, else the share sheet or a copy) under telenova_faults_<device>_<date_time>.txt.
    // Without it (an old cached copy): a plain download, as before.
    function saveFile(body) {
      const L = root.TNLogSync;
      if (L && typeof L.save === 'function') return L.save('faults', body);
      const a = el('a'), url = URL.createObjectURL(new Blob([body], {type: 'text/plain;charset=utf-8'}));
      a.href = url; a.download = 'telenova_faults_' + new Date().toISOString().slice(0, 10) + '.txt';
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* gone */ } }, 30000);
      TN.toast(t('fl_saved'), {kind: 'ok'});
      return Promise.resolve('download');
    }
    function pageFaults() {
      TN.page('faults', t('fl_title'));
      const view = TN.view();
      try {
        css();
        view.append(el('p', 'hint', t('fl_hint')));
        const acts = el('div', 'fl_acts'), body = el('div');
        const dc = el('a', 'btn ghost', t('fl_devcheck')); dc.href = '#/devcheck';
        const draw = () => {
          const list = api.list().sort((a, b) => (b.u || b.t) - (a.u || a.t));
          body.textContent = '';
          copyB.disabled = expB.disabled = clrB.disabled = !list.length;
          if (!list.length) { const box = el('div'); body.append(box); TN.state(box, {kind: 'empty', title: t('fl_empty'), text: t('fl_empty_txt'), action: null}); return; }
          body.append(el('p', 'hint', t('fl_sum', TN.fmtNum(list.length), TN.fmtNum(list.reduce((a, e) => a + (e.n || 1), 0)))));
          const ul = el('ul', 'fl_list');
          for (const e of list) {
            const li = el('li', 'panel fl_row'), top = el('div', 'fl_top');
            top.append(el('span', 'tag' + (e.k === 'repair' ? ' fl_fix' : ''), t('fl_k_' + e.k)));
            const tm = el('time', '', TN.fmtDate(e.u || e.t)); try { tm.dateTime = new Date(e.u || e.t).toISOString(); } catch (x) { /* bad date */ }
            top.append(tm);
            if ((e.n || 1) > 1) top.append(el('span', 'fl_n', '× ' + t('fl_times', TN.fmtNum(e.n))));
            const msg = el('p', 'fl_msg', e.m); msg.dir = 'ltr';
            const meta = [e.r ? t('fl_screen', e.r) : '', e.v ? t('fl_ver', e.v) : '', e.f ? e.f + (e.l ? ':' + e.l : '') : '', (e.n || 1) > 1 && e.u !== e.t ? t('fl_first', TN.fmtDate(e.t)) : ''].filter(Boolean);
            const mp = el('p', 'fl_meta', meta.join(' · ')); mp.dir = 'auto';
            li.append(top, msg, mp);
            ul.append(li);
          }
          body.append(ul);
        };
        const copyB = TN.button('btn', t('fl_copy'), () => { try { TN.copy(api.text()); } catch (e) { /* nothing to copy */ } });
        const expB = TN.button('btn ghost', t('fl_export'), () => {
          try { Promise.resolve(saveFile(api.text())).catch(() => { try { TN.copy(api.text()); } catch (e2) { /* nothing */ } }); } catch (e) { try { TN.copy(api.text()); } catch (e2) { /* nothing */ } }
        });
        const clrB = TN.button('btn ghost', t('fl_clear'), async () => {
          const yes = await TN.confirm({title: t('fl_clear_q'), text: t('fl_clear_txt'), ok: t('fl_clear'), danger: true});
          if (!yes) return;
          api.clear(); TN.toast(t('fl_cleared'), {kind: 'ok'});
          if (body.isConnected) draw();
        });
        acts.append(copyB, expB, clrB, dc);
        view.append(acts, body);
        draw();
        try { if (root.TNLogSync && root.TNLogSync.opened) root.TNLogSync.opened('faults'); } catch (e) { /* no copy now */ }
      } catch (e) {
        view.append(el('p', 'hint', t('core_load_fail')));
      }
    }
    TN.registerPage('faults', pageFaults);
  } catch (e) { /* the fault log must never be a fault */ }
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
