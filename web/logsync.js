'use strict';
// 23/12 (owner): the two diagnostic logs - the fault log (faultlog.js, #/faults) and the remote log (remotelog.js,
// #/remotelog) - can be SAVED AS A FILE, and a copy of each is kept by itself where the owner (and his assistant, who
// reads his Google Drive) can see it:
//   Google Drive    BN Stream/logs/faults_<device>.txt and remote_<device>.txt: ONE file per device per log, written over
//                   in place (the file id is kept on this device), only while this device is signed in to Drive.
//                   On by default (DRIVE_DEFAULT).
//   Telegram        the log as a document in Saved Messages, at most once a day per log per device and only when it
//                   changed; the message of the day before is removed (TG_REPLACE). Only while this device is already
//                   connected to Telegram (the existing client and its line, TG.line 'sync'; tg.js is never loaded or
//                   connected for this). On by default (TG_DEFAULT, owner 23/12).
// When: a new fault / a new remote warning (2 min later, so a burst is one upload), the log page is opened, and at most
//   every 10 minutes while a log changes. Never in the first 30 s of a video start (or while a video waits for data),
//   never with the browser's Data Saver on, never in safe mode (app.js does not load this file there).
// Privacy: what is saved or copied is the logs' own text (no typed character: remotelog keeps a printable key as
//   "char"; faultlog redacts addresses and keys) and goes through scrub() once more: an address keeps scheme, host and
//   path (no user, query or fragment), key=value / token=... / Bearer ... secrets and long opaque runs become ***.
// The choice and the Drive file ids live under 'telenova_logsync' (outside bn_* / tn_*: never synced, transferred or
// backed up - each device decides for itself).
//   self.TNLogSync = {saveText(name, text) -> Promise<'app'|'download'|'share'|'copy'|''>, save(kind, text?),
//     fileName(kind), opened(kind), note(kind), runNow(), settingsRow({setRow, seg}), core}
// Node: module.exports = the pure core + make() (src/qa/web/t_logsync.js).
(function (root) {
  // ------------------------------------------------------------ the owner's switches (flip here)
  const DRIVE_DEFAULT = true;      // copy the logs to Google Drive when signed in (each device can turn it off in Settings)
  const TG_DEFAULT = true;        // copy the logs to Telegram Saved Messages (owner 23/12: "Both" - Drive for the assistant, Telegram for him)
  const TG_REPLACE = true;         // a new daily copy removes this device's copy of the day before (Saved Messages stays tidy)
  // ------------------------------------------------------------ timing
  const MIN = 60000;
  const DEBOUNCE = 2 * MIN, GAP = 10 * MIN, PLAY_QUIET = 30000, PAGE_GAP = MIN, FIRST_CHECK = 3 * MIN, MAX_CHARS = 400 * 1024;
  const KEY = 'telenova_logsync', KINDS = ['faults', 'remote'];

  // ------------------------------------------------------------ pure: names
  const pad = (n) => String(n).padStart(2, '0');
  // a device or file name part: letters (Latin, Hebrew, Cyrillic), digits, '-' and '_'; nothing a file system refuses
  function cleanName(s, max) {
    return String(s == null ? '' : s).replace(/[^A-Za-z0-9\u05d0-\u05ea\u0400-\u04ff_-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, max || 40)
      .replace(/[-_]+$/, '');
  }
  // the kind of device from the user agent (no model, no version): android-tv, android, iphone, ipad, mac, windows ...
  function kindOf(ua, touch) {
    ua = String(ua || '');
    if (/Android TV|GoogleTV|\bAFT|BRAVIA|SHIELD|\bTV\b.*Android|Android.*\bTV\b/i.test(ua)) return 'android-tv';
    if (/Tizen|Web0S|webOS|SmartTV|SMART-TV|HbbTV|NetCast/i.test(ua)) return 'tv';
    if (/Android/i.test(ua)) return 'android';
    if (/iPhone|iPod/i.test(ua)) return 'iphone';
    if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && touch > 1)) return 'ipad';
    if (/Macintosh|Mac OS X/i.test(ua)) return 'mac';
    if (/Windows/i.test(ua)) return 'windows';
    if (/CrOS/i.test(ua)) return 'chromebook';
    if (/Linux/i.test(ua)) return 'linux';
    return 'web';
  }
  // this device's name in file names: the app's own device name when it gives one (the Android app's "BN Stream - X"),
  // else the kind (+ "app" inside one of the apps), always with this device's short random id (two phones of the same
  // kind must never write over each other's file)
  function deviceName(o) {
    o = o || {};
    const id = cleanName(o.id, 8) || 'x';
    const given = cleanName(String(o.given || '').replace(/^BN Stream\s*-\s*/i, ''), 28);
    const base = given || (cleanName(o.kind, 16) || 'web') + (o.app ? '-app' : '');
    return base + '_' + id;
  }
  const stamp = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes());
  // the saved file: telenova_faults_<device>_<yyyy-mm-dd_HHMM>.txt (local time)
  function fileName(kind, device, now) {
    return 'telenova_' + (kind === 'remote' ? 'remote' : 'faults') + '_' + (cleanName(device, 48) || 'web') + '_' + stamp(new Date(now)) + '.txt';
  }
  // the one Drive file per device per log: faults_<device>.txt / remote_<device>.txt
  const driveName = (kind, device) => (kind === 'remote' ? 'remote' : 'faults') + '_' + (cleanName(device, 48) || 'web') + '.txt';
  const dayOf = (now) => { const d = new Date(now); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };

  // ------------------------------------------------------------ pure: the text
  // one more pass over a whole log before it leaves the page: addresses lose user / query / fragment, secrets go
  const SECRET = '(?:[A-Za-z0-9]+[_-])*(?:access|refresh|api|client|auth|session|bot|private|secret|id)?' +
    '(?:key|apikey|token|auth|authorization|bearer|session|sig|signature|password|passwd|pass|pwd|secret|cookie)(?:[_-][A-Za-z0-9]+)*';
  const SECRET_RX = new RegExp('\\b(' + SECRET + ')(\\\\?["\']?\\s*[=:]\\s*\\\\?["\']?)(?:bearer\\s+)?([^&\\s\'",;)}\\]\\\\]+)', 'gi');
  function cutUrl(u) {
    const m = /^([a-z][a-z0-9+.-]*:\/\/)(?:[^@\/?#\s]*@)?([^\/?#\s]*)([^?#\s]*)/i.exec(u);
    return m ? m[1] + m[2] + m[3] : '';
  }
  function scrubLine(s) {
    return String(s)
      .replace(/\b(magnet|blob|data):[^\s'"<>)\\]*/gi, '$1:***')
      .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"<>)\\]+/gi, cutUrl)
      .replace(SECRET_RX, (all, k, sep) => (/^(?:keyCode|key|code)$/i.test(k) ? all : k + sep + '***'))   // (the remote log's "key":"ArrowUp" stays)
      .replace(/\bbearer\s+[^\s'",;)\\]+/gi, 'Bearer ***')
      .replace(/\b\d{5,}:[A-Za-z0-9_-]{20,}/g, '***')                                      // bot tokens
      .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+)?/g, '***')   // JWTs
      .replace(/\bya29\.[A-Za-z0-9._-]{10,}/g, '***')                                       // Google access tokens
      .replace(/[A-Za-z0-9+_-]{32,}={0,2}/g, (w) => (/\d/.test(w) && /[A-Za-z]/.test(w) ? '***' : w));
  }
  function scrub(text) {
    return String(text == null ? '' : text).split('\n').map(scrubLine).join('\n');
  }
  // the text that is saved / copied: a first line that says what it is, then the log (cut at MAX_CHARS)
  function wrap(kind, device, now, body) {
    let b = scrub(body);
    if (b.length > MAX_CHARS) b = b.slice(0, MAX_CHARS) + '\n... (cut at ' + Math.round(MAX_CHARS / 1024) + ' KB)';
    const d = new Date(now);
    return 'BN Stream ' + (kind === 'remote' ? 'remote' : 'fault') + ' log | device ' + (cleanName(device, 48) || 'web') + ' | saved ' + dayOf(now) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) +
      ' (UTC' + (d.getTimezoneOffset() <= 0 ? '+' : '-') + pad(Math.floor(Math.abs(d.getTimezoneOffset()) / 60)) + ':' + pad(Math.abs(d.getTimezoneOffset()) % 60) + ')\n' + b.replace(/\n?$/, '\n');
  }
  // a short signature of a text (FNV-1a, 32 bit): "did it change since the last copy"
  function sig(s) {
    s = String(s == null ? '' : s);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return s.length.toString(36) + '.' + h.toString(36);
  }

  // the signature of a log without its first two lines (the header: the time of the export, the screen size)
  const sigOf = (body) => sig(scrub(String(body || '').split('\n').slice(2).join('\n')));

  // ------------------------------------------------------------ pure: when
  // st = {at: the last copy (ms, 0 = never), ev: the newest unsent event (0 = none), first: the oldest unsent event}
  // -> the time of the next copy. An event waits DEBOUNCE after the newest one (at most GAP after the oldest, so a
  // storm cannot hold it back for ever); nothing is copied sooner than GAP after the last copy. Without an event the
  // log is looked at GAP after the last copy (and copied only if it changed).
  function due(st, o) {
    st = st || {}; o = o || {};
    const debounce = o.debounce || DEBOUNCE, gap = o.gap || GAP, at = Number(st.at) || 0;
    if (!(Number(st.ev) > 0)) return at + gap;
    const first = Number(st.first) || Number(st.ev);
    return Math.max(Math.min(Number(st.ev) + debounce, first + gap), at + gap);
  }
  // a video start keeps the line free: nothing in the first PLAY_QUIET after a start, nor while a video waits for data.
  // -> the earliest time a copy may run (t itself when nothing plays)
  function afterPlay(t, now, play) {
    play = play || {};
    let out = t;
    if (Number(play.start) > 0) out = Math.max(out, Number(play.start) + PLAY_QUIET);
    if (play.waiting) out = Math.max(out, now + PLAY_QUIET);
    return out;
  }
  // Telegram: at most one copy a day per log, only when the log changed since the last copy that went there
  const tgDue = (st, s, now) => !!s && (!st || (st.sig !== s && st.day !== dayOf(now)));

  // ------------------------------------------------------------ the engine (pure deps: tests give mocks)
  // env: {store: localStorage-like, now(), kind: {ua, touch, app}, given() -> Promise<string> (the app's device name),
  //   text(kind) -> Promise<string> (the log's own text), drive() -> Promise<{putLog} | null>, tg() -> TG | null,
  //   gram() -> {Buffer, CustomFile} | null, play() -> {start, waiting}, saveData() -> bool, signedIn() -> bool,
  //   setTimeout, clearTimeout, log(msg)}
  function make(env) {
    const now = () => env.now();
    const setT = env.setTimeout || ((f, ms) => setTimeout(f, ms)), clrT = env.clearTimeout || ((h) => clearTimeout(h));
    const started = now();
    let timer = null, timerAt = 0, line = Promise.resolve(), busy = 0;
    const pend = {faults: {ev: 0, first: 0}, remote: {ev: 0, first: 0}};
    function rec() {
      let r = null;
      try { r = JSON.parse((env.store && env.store.getItem(KEY)) || 'null'); } catch (e) { r = null; }
      r = r && typeof r === 'object' && !Array.isArray(r) ? r : {};
      for (const k of ['d', 't']) if (!r[k] || typeof r[k] !== 'object') r[k] = {};
      return r;
    }
    function put(r) { try { if (env.store) env.store.setItem(KEY, JSON.stringify(r)); } catch (e) { /* full: next time */ } }
    function edit(fn) { const r = rec(); fn(r); put(r); return r; }
    const on = (r, which) => (which === 'drive' ? (typeof r.drive === 'boolean' ? r.drive : DRIVE_DEFAULT) : (typeof r.tg === 'boolean' ? r.tg : TG_DEFAULT));
    function id() {
      let r = rec();
      if (!/^[a-z0-9]{4,8}$/.test(String(r.id || ''))) {
        const rnd = (env.random || Math.random)();
        r = edit((x) => { x.id = Math.floor(rnd * 1679616).toString(36).padStart(4, '0').slice(-4); });
      }
      return r.id;
    }
    let given = '';
    const device = () => deviceName({id: id(), given, kind: kindOf(env.kind && env.kind.ua, env.kind && env.kind.touch), app: !!(env.kind && env.kind.app)});
    const ready = (env.given ? Promise.resolve().then(() => env.given()).then((g) => { given = String(g || ''); }, () => {}) : Promise.resolve());

    // one copy round for the logs that are due (or the one asked for). Every log looked at gets a new "looked" time,
    // whatever came of it, so a log that cannot go anywhere is looked at again only GAP later
    let idleUntil = 0;
    async function round(only, force) {
      await ready;
      const r = rec(), t = now(), out = {};
      const idle = (why) => { idleUntil = t + GAP; return {skipped: why}; };
      if (env.saveData && env.saveData()) return idle('saveData');
      const driveOn = on(r, 'drive') && (!env.signedIn || env.signedIn()), tgOn = on(r, 'tg');
      const T = tgOn && env.tg ? env.tg() : null;
      const tgReady = !!(T && typeof T.connected === 'function' && T.connected());
      if (!driveOn && !tgReady) return idle('off');
      idleUntil = 0;
      const dev = device(), pl = env.play && env.play();
      for (const kind of only ? [only] : KINDS) {
        const d = r.d[kind] || {}, p = pend[kind];
        const when = force ? t : due({at: d.at, ev: p.ev, first: p.first});
        if (when > t) continue;
        if (afterPlay(when, t, pl) > t) { if (!p.ev) { p.ev = t; p.first = t; } continue; }   // a video is starting: later
        p.ev = 0; p.first = 0;
        let body = '';
        try { body = String((await env.text(kind)) || ''); } catch (e) { body = ''; }
        edit((x) => { x.d[kind] = Object.assign({}, x.d[kind], {at: t}); });
        if (!body) continue;
        const s = sigOf(body), res = out[kind] = {};
        if (driveOn && s !== d.sig) res.drive = await toDrive(kind, dev, t, body, s);
        if (tgReady && tgDue(r.t[kind], s, t)) res.tg = await toTg(T, kind, dev, t, body, s);
      }
      return out;
    }
    async function toDrive(kind, dev, t, body, s) {
      let D = null;
      try { D = await env.drive(); } catch (e) { D = null; }
      if (!D || typeof D.putLog !== 'function') return 'no_drive';
      const old = (rec().d[kind] || {}).id || '';
      let a = null;
      try { a = await D.putLog(driveName(kind, dev), wrap(kind, dev, t, body), old); } catch (e) { a = null; }
      if (a && a.ok && a.id) { edit((x) => { x.d[kind] = {id: a.id, sig: s, at: t, up: t, name: driveName(kind, dev)}; }); return a.how || 'ok'; }
      return (a && a.why) || 'error';                    // (signed out / offline / an error: the sig stays, the next look copies it)
    }
    async function toTg(T, kind, dev, t, body, s) {
      const G = env.gram && env.gram();
      if (!G || !G.Buffer || !G.CustomFile) return 'no_gram';
      const name = fileName(kind, dev, t), text = wrap(kind, dev, t, body);
      const bytes = typeof TextEncoder === 'function' ? new TextEncoder().encode(text) : null;
      if (!bytes) return 'no_encoder';
      const caption = '#BNStreamLog ' + (kind === 'remote' ? 'remote log' : 'fault log') + ' | ' + dev + ' | ' + dayOf(t);
      const job = async () => {
        const client = await T.client();
        const buf = G.Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
        const msg = await client.sendFile('me', {file: new G.CustomFile(name, buf.length, '', buf), caption, forceDocument: true, silent: true, parseMode: false, workers: 1});
        const prev = Number(((rec().t[kind]) || {}).msg) || 0;
        if (msg && msg.id && TG_REPLACE && prev && prev !== msg.id) { try { await client.deleteMessages('me', [prev], {revoke: true}); } catch (e) { /* stays */ } }
        return (msg && msg.id) || 0;
      };
      let mid = 0;
      try { mid = await (typeof T.line === 'function' ? T.line(job, {cls: 'sync'}) : job()); } catch (e) { return (e && e.code === 'FLOOD') ? 'flood' : 'error'; }
      if (!mid) return 'error';
      edit((x) => { x.t[kind] = {day: dayOf(t), sig: s, msg: mid}; });
      return 'sent';
    }

    // the queue: one round at a time; the timer is set to the earliest due time
    function run(only, force) {
      busy++;
      const p = line.then(() => round(only, force)).catch(() => ({}));
      line = p.then(() => { busy--; if (!busy) schedule(); });
      return p;
    }
    function nextAt() {
      const r = rec(), t = now();
      let best = Infinity;
      for (const k of KINDS) {
        const d = r.d[k] || {}, p = pend[k];
        // (a fresh start: the first look waits FIRST_CHECK, the app's own start has the line first)
        const at = Math.max(Number(d.at) || 0, started + FIRST_CHECK - GAP);
        best = Math.min(best, afterPlay(due({at, ev: p.ev, first: p.first}), t, env.play && env.play()));
      }
      return Math.max(best, idleUntil);
    }
    function schedule() {
      const at = nextAt();
      if (!isFinite(at)) return;
      if (timer && Math.abs(timerAt - at) < 1000) return;
      if (timer) clrT(timer);
      timerAt = at;
      timer = setT(() => { timer = null; run(); }, Math.max(1000, Math.min(at - now(), 2 * GAP)));
    }
    // a new fault / a new remote warning
    function note(kind) {
      const p = pend[kind];
      if (!p) return;
      const t = now();
      p.ev = t; if (!p.first) p.first = t;
      schedule();
    }
    // the log page was opened: a copy now when the last one is older than PAGE_GAP (and the log changed)
    function opened(kind) {
      if (!pend[kind]) return Promise.resolve(null);
      const d = rec().d[kind] || {};
      if (now() - (Number(d.at) || 0) < PAGE_GAP) return Promise.resolve(null);
      return run(kind, true);
    }
    function settings() { const r = rec(); return {drive: on(r, 'drive'), tg: on(r, 'tg'), d: r.d, t: r.t}; }
    function set(which, v) { edit((x) => { x[which === 'tg' ? 'tg' : 'drive'] = !!v; }); if (v) setT(() => run(null, false), 0); }
    return {note, opened, run: (only) => run(only, true), schedule, settings, set, device, ready, _pend: pend, _round: round};
  }

  const core = {DRIVE_DEFAULT, TG_DEFAULT, TG_REPLACE, DEBOUNCE, GAP, PLAY_QUIET, PAGE_GAP, FIRST_CHECK, MAX_CHARS, KEY, KINDS,
    cleanName, kindOf, deviceName, fileName, driveName, dayOf, scrub, scrubLine, wrap, sig, sigOf, due, afterPlay, tgDue, make};
  if (typeof module === 'object' && module.exports) { module.exports = core; return; }

  // ------------------------------------------------------------ the page instance
  try {
    if (root.TNLogSync) return;
    const TN = root.TN || null;
    let ls = null, ss = null;
    try { ls = root.localStorage; } catch (e) { ls = null; }
    try { ss = root.sessionStorage; } catch (e) { ss = null; }
    const nav = root.navigator || {};
    const S = root.TNShell || null;
    const H = root.webkit && root.webkit.messageHandlers;
    const appleApp = !!(H && (H.telenova || H.tnRemote));
    const androidApp = !!(S && S.android);

    // ---- a video start (the first 30 s) and "a video waits for data"
    const play = {start: 0};
    try {
      const mark = (e) => { const v = e && e.target; if (v && v.tagName === 'VIDEO') play.start = Date.now(); };
      root.document.addEventListener('loadstart', mark, true);
      root.document.addEventListener('play', mark, true);
      root.addEventListener('tn-nplayer', (e) => { const d = e && e.detail; if (d && /^(ready|firstframe)$/.test(String(d.ev || ''))) play.start = Date.now(); });
    } catch (e) { /* no DOM */ }
    const playNow = () => {
      let waiting = false;
      try { const st = TN && TN.net && TN.net.stats ? TN.net.stats() : null; waiting = !!(st && st.stalled); } catch (e) { waiting = false; }
      return {start: play.start, waiting};
    };
    // Drive: signed in on this device (this tab's token, or a TV / car code sign-in's refresh token) - read without
    // loading gdrive.js; nothing of the token is used here
    // 23/12: + the browser sign-in's copy in localStorage (tn_gd_tok, kept until it runs out). Never a sign-in prompt:
    // signed out (or the hour over) is 'off', and the logs wait for the next sign-in (TN 'gdrive' 'signin' below).
    const live = (st, k) => { try { const v = JSON.parse((st && st.getItem(k)) || 'null'); return !!(v && Number(v.until) > Date.now() + 30000); } catch (e) { return false; } };
    const signedIn = () => {
      try { if (ls && ls.getItem('tn_gd_rt')) return true; } catch (e) { /* none */ }
      return live(ss, 'tn_gd') || live(ls, 'tn_gd_tok');
    };
    const loadMod = async (name, global) => {
      if (root[global]) return root[global];
      if (TN && typeof TN.load === 'function') { try { await TN.load(name); } catch (e) { /* not now */ } }
      return root[global] || null;
    };
    async function textOf(kind) {
      if (kind === 'faults') { const F = await loadMod('faultlog', 'TNFaults'); return F && F.text ? F.text() : ''; }
      const R = await loadMod('remotelog', 'TNRemoteLog');
      return R && R.full ? R.full({noSnap: true}) : '';
    }
    const engine = make({
      store: ls, now: () => Date.now(), random: Math.random,
      kind: {ua: nav.userAgent || '', touch: Number(nav.maxTouchPoints) || 0, app: appleApp || androidApp},
      given: async () => {
        if (!(S && typeof S.remoteInfo === 'function')) return '';
        const v = await S.remoteInfo();
        const o = typeof v === 'string' ? JSON.parse(v || '{}') : v;
        return (o && o.name) || '';
      },
      text: textOf,
      drive: async () => { const G = await loadMod('gdrive', 'TNGdrive'); return G && typeof G.putLog === 'function' ? G : null; },
      tg: () => root.TG || null,
      gram: () => root.GramJS || null,
      play: playNow,
      saveData: () => { try { return !!(nav.connection && nav.connection.saveData); } catch (e) { return false; } },
      signedIn,
    });

    // ---- saving a text as a file, the same way on every device
    //  Android app: TNShell.save (the app saves it in its folder - Downloads for .txt - and says where, with "Files")
    //  iPhone / iPad / Mac apps and browsers: a[download] on a Blob (the iPhone app saves it in Files › BN Stream and
    //    offers the share sheet; the Mac app asks where; a browser puts it in Downloads)
    //  an engine without a[download]: the share sheet with the file, else the text is copied
    const t = (k, a) => { try { return TN.t(k, a); } catch (e) { return k; } };
    const say = (m, kind) => { try { TN.toast(m, {kind: kind || 'ok'}); } catch (e) { /* no UI */ } };
    // the share sheet with the file -> 'share' | '' (cancelled) | null (no share sheet for files here)
    async function shareFile(name, text) {
      try {
        if (nav.share && root.File) {
          const file = new root.File([text], name, {type: 'text/plain'});
          if (!nav.canShare || nav.canShare({files: [file]})) { await nav.share({files: [file], title: name}); return 'share'; }
        }
      } catch (e) { if (e && e.name === 'AbortError') return ''; }
      return null;
    }
    async function saveText(name, text) {
      const blob = new Blob([text], {type: 'text/plain;charset=utf-8'});
      if (androidApp && typeof S.save === 'function') {
        try { if (await S.save(blob, name)) return 'app'; } catch (e) { /* the page's own way below */ }
      }
      // the iPhone / iPad home-screen app (Safari's "Add to Home Screen") opens a blob download as a preview it cannot
      // leave: the share sheet ("Save to Files") there
      const k = kindOf(nav.userAgent, Number(nav.maxTouchPoints) || 0);
      if (!appleApp && nav.standalone === true && (k === 'iphone' || k === 'ipad')) { const s = await shareFile(name, text); if (s !== null) return s; }
      const D = root.document, a = D.createElement('a');
      if ('download' in a && root.URL && URL.createObjectURL) {
        const url = URL.createObjectURL(blob);
        a.href = url; a.download = name; a.rel = 'noopener'; a.style.display = 'none';
        D.body.append(a); a.click(); a.remove();
        setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* gone */ } }, 30000);
        if (!appleApp) say(t('ls_saved', name));      // (the apps say it themselves: Files › BN Stream / the save panel)
        return 'download';
      }
      const s = await shareFile(name, text);
      if (s !== null) return s;
      try { if (TN && TN.copy) { TN.copy(text); say(t('ls_copied')); return 'copy'; } } catch (e) { /* none */ }
      say(t('ls_fail'), 'err');
      return '';
    }
    const fileNameOf = (kind) => fileName(kind, engine.device(), Date.now());
    async function save(kind, text) {
      const body = text != null ? text : await textOf(kind);
      return saveText(fileNameOf(kind), wrap(kind, engine.device(), Date.now(), body));
    }

    // ---- Settings > the app > "Log sync": two switches (this device only)
    function settingsRow(o) {
      const st = engine.settings(), lang = (TN && TN.lang && TN.lang()) || 'en';
      const onOff = (which) => o.seg([['off', t('ls_off')], ['on', t('ls_on')]], st[which] ? 'on' : 'off', (v) => engine.set(which, v === 'on'), which === 'tg' ? 'Telegram' : 'Google Drive');
      const last = Math.max(Number((st.d.faults || {}).up) || 0, Number((st.d.remote || {}).up) || 0);
      const ids = (st.d.faults || {}).id || (st.d.remote || {}).id;
      let line = t('ls_txt');
      if (st.drive && !signedIn()) line += ' ' + t('ls_need_drive');
      else if (st.drive && ids && last) line += ' ' + t('ls_last', TN.fmtDate ? TN.fmtDate(last) : new Date(last).toLocaleString(lang));
      const box = root.document.createElement('div');
      box.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;align-items:center';
      const lab = (txt, ctl) => { const s = root.document.createElement('span'); s.style.cssText = 'display:inline-flex;gap:6px;align-items:center'; s.append(txt, ctl); return s; };
      box.append(lab('Google Drive', onOff('drive')), lab('Telegram', onOff('tg')));
      return o.setRow(t('ls_title'), line, box);
    }

    if (TN && TN.i18n && TN.i18n.add) TN.i18n.add({
      he: {ls_title: 'סנכרון היומנים', ls_txt: 'עותק של יומן התקלות ויומן השלט של המכשיר הזה נשמר לבד ב-Google Drive (בתיקייה BN Stream/logs, קובץ אחד לכל מכשיר שמתעדכן במקום), ואם מפעילים - פעם ביום גם ב"הודעות שמורות" בטלגרם. בלי טקסט שהוקלד, בלי מפתחות ובלי פרמטרים של כתובות.',
        ls_on: 'פועל', ls_off: 'כבוי', ls_need_drive: 'כדי שהעותק יגיע ל-Drive, התחברו ל-Google Drive במכשיר הזה.', ls_last: 'עותק אחרון ב-Drive: %s', ls_saved: 'הקובץ נשמר: %s',
        ls_copied: 'המכשיר הזה לא שומר קבצים, אז היומן הועתק', ls_fail: 'הקובץ לא נשמר'},
      en: {ls_title: 'Log sync', ls_txt: 'A copy of this device\'s fault log and remote log is kept by itself on Google Drive (folder BN Stream/logs, one file per device, updated in place) and, if you turn it on, once a day in Telegram Saved Messages. No typed text, no keys and no address parameters.',
        ls_on: 'On', ls_off: 'Off', ls_need_drive: 'For the copy to reach Drive, sign in to Google Drive on this device.', ls_last: 'Last copy on Drive: %s', ls_saved: 'The file was saved: %s',
        ls_copied: 'This device does not save files, so the log was copied', ls_fail: 'The file was not saved'},
      ru: {ls_title: 'Синхронизация журналов', ls_txt: 'Копия журнала сбоев и журнала пульта этого устройства сама сохраняется в Google Drive (папка BN Stream/logs, один файл на устройство, обновляется на месте), а если включить - раз в день и в «Избранном» Telegram. Без набранного текста, ключей и параметров адресов.',
        ls_on: 'Вкл', ls_off: 'Выкл', ls_need_drive: 'Чтобы копия попадала в Drive, войдите в Google Drive на этом устройстве.', ls_last: 'Последняя копия в Drive: %s', ls_saved: 'Файл сохранён: %s',
        ls_copied: 'Это устройство не сохраняет файлы, поэтому журнал скопирован', ls_fail: 'Файл не сохранён'},
    });

    root.TNLogSync = {saveText, save, fileName: fileNameOf, device: () => engine.device(),
      opened: (k) => (safeMode ? Promise.resolve(null) : engine.opened(k).catch(() => null)), note: (k) => { try { if (!safeMode) engine.note(k); } catch (e) { /* never a fault */ } },
      runNow: () => engine.run(), settings: () => engine.settings(), set: (w, v) => engine.set(w, v), settingsRow, core};
    // the automatic copy is a background task: not in safe mode (a page that loads this file there only saves files)
    let safeMode = false;
    try { safeMode = !!(root.TNSafe && typeof root.TNSafe.safe === 'function' && root.TNSafe.safe()); } catch (e) { safeMode = false; }
    if (!safeMode) {
      engine.ready.then(() => engine.schedule());
      try { if (TN && TN.on) TN.on('gdrive', (w) => { if (w === 'signin') root.setTimeout(() => engine.run(), 5000); }); } catch (e) { /* no events */ }
    }
  } catch (e) { /* the log copy must never be a fault */ }
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
