'use strict';
// WP-9: Google Drive (Kodi K05-K09) with the BROWSER sign-in flow.
// Sign-in: OAuth 2 implicit flow, scope drive.file, in a pop-up (gdrive_cb.html posts the answer back) or - where pop-ups
//   are blocked (TV browsers, some phones) - in this tab (gdrive_cb.html keeps the answer in sessionStorage and returns).
//   Kodi's device flow needs a client secret and must not ship in a web page; a browser needs an OAuth client id of the
//   "Web application" type instead (a client id is public). The page shows the two addresses to register for it.
//   The token lives in this tab's memory and sessionStorage, and (23/12) in this device's localStorage until its hour
//   ends, so an app restart keeps it; never in an address, a backup, the sync or the console, and it is sent only in
//   the Authorization header.
// What it does: account name and space, backup to "BN Stream/Backups" (kept: the newest N), restore, sync of the active
//   user's favourites / history with "BN Stream/Sync" (the files Kodi's Drive sync keeps), browsing the BN Stream folder,
//   uploading a video, the diagnostic logs of each device (23/12, logsync.js -> putLog: BN Stream/logs), and PLAYING a Drive video in the site player: a <video> cannot send the Authorization header, so
//   the bytes are read with Range requests and handed to the page's stream proxy (tgplay.openSource, the service
//   worker's Range proxy); without a service worker a file up to 300 MB is read whole, a larger one opens in Drive.
// Note (Google's rule, the same for Kodi): with the drive.file scope an app sees only the files it created. The site and
//   Kodi share files when both clients belong to the same Google Cloud project.
// Service `gdrive`: {ready(), signIn(), signOut(), about(), folder(path), list(folderId), upload(folderId, name, blob), bytes(id), play(file)}
(function (root) {
  // ------------------------------------------------------------ pure (node: src/qa/web/t_services.js)
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  // 7.0 (addendum L): + drive.appdata - the hidden app-only folder that holds the translation library (tmlib.js).
  // A token from before 7.0 lacks it: appdata calls then answer 'noscope' and the library stays local until the next
  // sign-in (include_granted_scopes keeps the old grant).
  const APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  const SCOPES = SCOPE + ' ' + APPDATA_SCOPE;
  const CLIENT_RX = /^[0-9]{6,}-[a-z0-9]{8,}\.apps\.googleusercontent\.com$/;
  const clientOk = (v) => CLIENT_RX.test(String(v || '').trim());
  // the address of Google's consent page (nothing secret in it: client id, where to return, the random state)
  // 23/12: with the account this device signed in with before (hint), Google skips its account list: signing in again
  // after the hour is one tap (or none, when the grant is still there)
  const hintOk = (h) => typeof h === 'string' && h.length <= 254 && /^[^\s@<>"'&]{1,64}@[A-Za-z0-9.-]{1,180}\.[A-Za-z]{2,24}$/.test(h);
  function authUrl(cid, redirect, state, hint) {
    const o = {client_id: cid, redirect_uri: redirect, response_type: 'token', scope: SCOPES, state, include_granted_scopes: 'true'};
    if (hintOk(hint)) o.login_hint = hint; else o.prompt = 'select_account';
    return 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams(o);
  }
  // 23/12: a short error word (Google's answer, the apps') -> the text that explains it ('' = no special text). The
  // code sign-in has its own words for a wrong client (the TV client in the Worker, not the site's Web client).
  const ERR_KEYS = {access_denied: 'gd_denied', invalid_client: 'gd_e_client', unauthorized_client: 'gd_e_client', deleted_client: 'gd_e_client',
    redirect_uri_mismatch: 'gd_mismatch', origin_mismatch: 'gd_mismatch', invalid_scope: 'gd_e_scope', org_internal: 'gd_e_org', admin_policy_enforced: 'gd_e_org',
    no_browser: 'gd_nobrowser'};
  const TV_ERR_KEYS = {invalid_client: 'gd_e_tvclient', unauthorized_client: 'gd_e_tvclient', deleted_client: 'gd_e_tvclient', invalid_scope: 'gd_e_scope'};
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const errKey = (w, tv) => { w = String(w || ''); return tv && has(TV_ERR_KEYS, w) ? TV_ERR_KEYS[w] : has(ERR_KEYS, w) ? ERR_KEYS[w] : ''; };
  // the #fragment Google returns -> {state, token, expires, error}
  function parseAnswer(hash) {
    const h = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    const token = h.get('access_token') || '';
    return {state: h.get('state') || '', token: /^[A-Za-z0-9._~+/-]{20,4096}$/.test(token) ? token : '', expires: Math.max(0, Math.min(86400, Number(h.get('expires_in')) || 0)),
      error: String(h.get('error') || '').slice(0, 80)};
  }
  // backups to delete: all but the newest `keep` (files newest first) - gdrive.py prune
  function prune(files, keep) {
    return (files || []).filter((f) => /\.zip$/i.test((f && f.name) || '')).slice(Math.max(1, Number(keep) || 5));
  }
  // part i of a file -> the inclusive byte range, or null past the end
  function rangeOf(i, part, size) {
    const start = i * part;
    if (!(size > 0) || start >= size || start < 0) return null;
    return [start, Math.min(size, start + part) - 1];
  }
  const VIDEO_EXT = /\.(mp4|m4v|mkv|webm|mov|avi|ts|mpg|mpeg|wmv|flv|3gp)$/i;
  const isVideo = (f) => /^video\//.test((f && f.mimeType) || '') || VIDEO_EXT.test((f && f.name) || '');
  // what the browser is told the file is (a Matroska file is tried as WebM: the same container family)
  function mimeOf(f) {
    const m = String((f && f.mimeType) || ''), n = String((f && f.name) || '');
    if (/\.mkv$/i.test(n) || /matroska/i.test(m)) return 'video/webm';
    if (/^video\//.test(m)) return m;
    return /\.webm$/i.test(n) ? 'video/webm' : 'video/mp4';
  }
  const sizeText = (n) => { n = Number(n) || 0; return n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : n >= 1048576 ? Math.round(n / 1048576) + ' MB' : n ? Math.max(1, Math.round(n / 1024)) + ' KB' : ''; };
  // 6.6.4: the web client id. A "Web application" OAuth client (public in this implicit flow); empty until the owner
  // makes one. Kodi's Desktop client is never used here (it cannot accept the web redirect URI).
  const DEFAULT_WEB_CLIENT = '1014842847073-rbtep5moelacbn3bql6hai49i094toop.apps.googleusercontent.com';   // the owner's Web application client (public id, 03/12)
  const pickClient = (setting, dflt) => String(setting || '').trim() || String(dflt === undefined ? DEFAULT_WEB_CLIENT : dflt || '').trim();
  // a pop-up answer that arrives when nothing waits for it (see the message listener below)
  function lateAnswer(d, pend) {
    if (!d || d.type !== 'tn_gdrive' || !pend || !d.state || d.state !== pend.state || !(Date.now() - pend.at < 15 * 60000)) return null;
    const a = parseAnswer('#' + new URLSearchParams({access_token: String(d.token || ''), state: String(d.state), expires_in: String(d.expires || 0)}));
    return a.token ? a : null;
  }
  // 11.4.x: the DEVICE flow (RFC 8628) for TV streamers with no browser: the TV shows a code + google.com/device + a QR,
  // the user approves on a phone, the TV polls for the token. It needs an OAuth client of the type "TVs and Limited
  // Input devices" (client_id + client_secret; Google treats this secret as non-confidential). 11.14.x: the owner keeps
  // both as Worker secrets (GD_TV_ID / GD_TV_SECRET, worker/index.js /gdtv/*), so no secret is in the site; a filled-in
  // web/data/gdrive_tv.json is still used first. drive.file and drive.appdata are on Google's list of scopes this flow allows.
  const DEVICE_URL = 'https://oauth2.googleapis.com/device/code', TOKEN_URL = 'https://oauth2.googleapis.com/token';
  const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
  // the config file -> {id, secret} or null when it is not filled in (empty placeholders)
  function tvConfig(cfg) {
    const id = String((cfg && cfg.client_id) || '').trim(), secret = String((cfg && cfg.client_secret) || '').trim();
    return clientOk(id) && /^[A-Za-z0-9_-]{10,100}$/.test(secret) ? {id, secret} : null;
  }
  const form = (o) => String(new URLSearchParams(o));
  const deviceBody = (c) => form({client_id: c.id, scope: SCOPES});
  const pollBody = (c, code) => form({client_id: c.id, client_secret: c.secret, device_code: code, grant_type: DEVICE_GRANT});
  const refreshBody = (c, rt) => form({client_id: c.id, client_secret: c.secret, refresh_token: rt, grant_type: 'refresh_token'});
  // Google's /device/code answer -> {device, user, url, expires, interval} or null
  function parseDevice(j) {
    j = j || {};
    const device = String(j.device_code || ''), user = String(j.user_code || ''), url = String(j.verification_url || j.verification_uri || '');
    if (!/^[A-Za-z0-9._~+/=-]{8,512}$/.test(device) || !/^[A-Z0-9-]{4,20}$/i.test(user) || !/^https:\/\/[a-z0-9.-]+\.google\.com\//i.test(url)) return null;
    return {device, user, url, expires: Math.max(60, Math.min(1800, Number(j.expires_in) || 1800)), interval: Math.max(5, Math.min(60, Number(j.interval) || 5))};
  }
  // one token-poll answer -> {s: 'ok'|'wait'|'slow'|'denied'|'expired'|'error', token, expires, refresh, error}
  function pollStep(j) {
    j = j || {};
    const token = String(j.access_token || '');
    if (token) {
      if (!/^[A-Za-z0-9._~+/-]{20,4096}$/.test(token)) return {s: 'error', error: 'token'};
      const rt = String(j.refresh_token || '');
      return {s: 'ok', token, expires: Math.max(60, Math.min(86400, Number(j.expires_in) || 3600)), refresh: /^[A-Za-z0-9._~+/-]{10,1024}$/.test(rt) ? rt : ''};
    }
    const e = String(j.error || '');
    if (e === 'authorization_pending') return {s: 'wait'};
    if (e === 'slow_down') return {s: 'slow'};
    if (e === 'access_denied') return {s: 'denied'};
    if (e === 'expired_token') return {s: 'expired'};
    return {s: 'error', error: e.slice(0, 80) || 'unknown'};
  }
  // the device flow is the default where no browser can open the consent page: the TV shell, an Android TV app
  // profile, or an app that says so (TeleNovaNative.noBrowser / TNShell.hasBrowser === false)
  // 11.14.x: also a car head unit (Android Automotive or a head-unit profile) and the html classes device.js sets
  // (dev-tv / dev-car): these often have no browser app at all, and the code is approved on the phone
  const CAR_TYPE = /^(automotive|car)/;
  function wantDevice(shell, nat, tnshell, htmlClass) {
    if (shell === 'tv') return true;
    const dev = nat && nat.device;
    if (nat && (nat.noBrowser === true || (dev && (dev.type === 'tv' || CAR_TYPE.test(String(dev.type || '')) || CAR_TYPE.test(String(dev.cls || '')))))) return true;
    if (/(^|\s)dev-(tv|car)(\s|$)/.test(String(htmlClass || ''))) return true;
    return !!(tnshell && tnshell.hasBrowser === false);
  }
  // 11.14.x: the code sign-in through the helper Worker (worker/index.js /gdtv/code, /gdtv/token), which adds the TV
  // client's id and secret itself (Worker secrets GD_TV_ID / GD_TV_SECRET): no secret in the site or the repository.
  // web/data/gdrive_tv.json, when filled in, is still used first (Google straight from the page).
  const BUILTIN_HELPER = 'https://telenova-helper.hmi-analyzer.workers.dev';
  // the helper addresses to try, in order: the viewer's own, then the built-in one (never the apps' built-in relay
  // https://helper.telenova.invalid: it answers inside the app and holds no Drive client)
  function tvBases(setting, builtin) {
    const out = [];
    for (const v of [setting, builtin === undefined ? BUILTIN_HELPER : builtin]) {
      const b = String(v || '').trim().replace(/\/+$/, '');
      let u = null; try { u = new URL(b); } catch (e) { u = null; }
      if (!u || u.protocol !== 'https:' || /\.invalid$/i.test(u.hostname) || u.username || u.password || out.indexOf(b) >= 0) continue;
      out.push(b);
    }
    return out;
  }
  // the places to ask for a code, in order -> [{via, code, token, codeBody, poll(deviceCode), refresh(rt)}]
  function tvEnds(cfg, bases) {
    const out = [];
    if (cfg) out.push({via: 'direct', code: DEVICE_URL, token: TOKEN_URL, codeBody: deviceBody(cfg), poll: (d) => pollBody(cfg, d), refresh: (rt) => refreshBody(cfg, rt)});
    for (const b of bases || []) out.push({via: b, code: b + '/gdtv/code', token: b + '/gdtv/token', codeBody: form({scope: SCOPES}),
      poll: (d) => form({device_code: d, grant_type: DEVICE_GRANT}), refresh: (rt) => form({refresh_token: rt, grant_type: 'refresh_token'})});
    return out;
  }
  // an answer that means "this place has no code sign-in": the Worker without its two secrets (503 notset), or an
  // older Worker without the routes (403 host / 404)
  const tvUnset = (status, j) => status === 503 || status === 404 || (status === 403 && !!j && j.error === 'host');
  // 23/12: the Worker's GET /gdtv/status -> 'yes' (set up) | 'no' (not set up: 503, or an older Worker without the
  // routes: 403 host) | 'unknown' (no answer, another error, or a Worker with the code routes but before /status: 404)
  function tvState(status, j) {
    if (status === 200 && j && j.ok === true) return 'yes';
    if (status === 503 || (status === 403 && !!j && j.error === 'host')) return 'no';
    return 'unknown';
  }
  // 11.8.1: the layout of the Drive Sync folder (owner answer 7: "a shared folder with an internal division per user").
  //   BN Stream/Sync/                     shared by the household: users_index.json; Kodi's whole-file settings
  //                                       (iptv.json, providers.json); the flat files of layout 1 (kept, never deleted)
  //   BN Stream/Sync/<user id>/           one user: favourites.json, history.json, favourites_removed.json,
  //                                       continue-history.json (finished Continue watching entries, marks.js)
  // A folder is named by the user id (users.py / store.js: u1 or u + 8 hex - never renamed, never shared by two users);
  // the readable name is in users_index.json: {layout: 2, users: {<id>: {label, at}}, migrated: {flat: {to, at, by,
  // files}}}. The same names and format in Kodi: resources/lib/gdrive.py (src/qa/t_drive_layout.py runs both).
  const SYNC_DIR = 'Sync', LAYOUT = 2, INDEX_FILE = 'users_index.json', CONT_FILE = 'continue-history.json';
  const USER_FILES = ['favourites.json', 'history.json', 'favourites_removed.json'], HOUSE_FILES = ['iptv.json', 'providers.json'];
  const uidOk = (u) => typeof u === 'string' && /^[A-Za-z0-9]{1,16}$/.test(u);
  const userPath = (uid) => (uidOk(uid) ? SYNC_DIR + '/' + uid : '');
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const whole = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  // a readable name: no control characters, trimmed, up to 40 characters (code points, as Python counts them)
  const cleanLabel = (v) => (typeof v === 'string' ? Array.from(v.replace(/[\u0000-\u001f\u007f-\u009f\ufeff]/g, '').trim()).slice(0, 40).join('') : '');
  function normIndex(d) {
    d = isObj(d) ? d : {};
    const out = {};
    for (const k of Object.keys(d)) if (!/^(layout|users|migrated|__proto__)$/.test(k)) out[k] = d[k];   // (a later version's keys stay)
    const users = {}, src = isObj(d.users) ? d.users : {};
    for (const k of Object.keys(src).sort()) if (uidOk(k) && isObj(src[k])) users[k] = {label: cleanLabel(src[k].label), at: whole(src[k].at)};
    const mig = {}, m = isObj(d.migrated) ? d.migrated : {}, f = m.flat;
    if (isObj(f)) {
      const files = {}, fs = isObj(f.files) ? f.files : {};
      for (const n of USER_FILES) if (Object.prototype.hasOwnProperty.call(fs, n)) files[n] = whole(fs[n]);
      mig.flat = {to: uidOk(f.to) ? f.to : '', at: whole(f.at), by: f.by === 'web' || f.by === 'kodi' ? f.by : '', files};
    }
    out.layout = LAYOUT; out.users = users; out.migrated = mig;
    return out;
  }
  // -> [doc, changed]: the user's readable name in the index (an empty name never replaces a known one)
  function indexUser(d, uid, label, now) {
    d = normIndex(d);
    if (!uidOk(uid)) return [d, false];
    label = cleanLabel(label);
    const cur = d.users[uid];
    if (cur && (cur.label === label || !label)) return [d, false];
    d.users[uid] = {label, at: whole(now)};
    return [d, true];
  }
  const flatPending = (d) => !normIndex(d).migrated.flat;
  // the layout-1 files (BN Stream/Sync/*.json) were copied into user `to` ('' = there were none) and checked
  function indexFlat(d, to, now, by, files) {
    d = normIndex(d);
    const fs = {}, src = isObj(files) ? files : {};
    for (const n of USER_FILES) if (Object.prototype.hasOwnProperty.call(src, n)) fs[n] = whole(src[n]);
    d.migrated.flat = {to: uidOk(to) ? to : '', at: whole(now), by: by === 'web' || by === 'kodi' ? by : '', files: fs};
    return d;
  }
  // continue-history.json: {v: 1, entries: [...]} - merged by key, the newest (last / done / first) wins, nothing dropped
  const contEntries = (d) => (Array.isArray(d) ? d : isObj(d) && Array.isArray(d.entries) ? d.entries : []);
  const contStamp = (e) => Math.max(whole(e.last), whole(e.done), whole(e.first));
  function mergeContinue(old, entries) {
    const best = Object.create(null);
    for (const e of contEntries(old).concat(Array.isArray(entries) ? entries : [])) {
      if (!isObj(e) || typeof e.key !== 'string' || !e.key) continue;
      if (!Object.prototype.hasOwnProperty.call(best, e.key) || contStamp(e) >= contStamp(best[e.key])) best[e.key] = e;
    }
    const out = Object.keys(best).map((k) => best[k]).sort((a, b) => (contStamp(b) - contStamp(a)) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return {v: 1, entries: out};
  }
  const layout = {SYNC_DIR, LAYOUT, INDEX_FILE, CONT_FILE, USER_FILES, HOUSE_FILES, uidOk, userPath, cleanLabel, normIndex, indexUser, flatPending, indexFlat, contEntries, mergeContinue};
  const core = {hintOk, errKey, tvState, tvConfig, deviceBody, pollBody, refreshBody, parseDevice, pollStep, wantDevice, tvBases, tvEnds, tvUnset, BUILTIN_HELPER, DEVICE_URL, TOKEN_URL, lateAnswer, SCOPE, APPDATA_SCOPE, SCOPES, CLIENT_RX, clientOk, DEFAULT_WEB_CLIENT, pickClient, authUrl, parseAnswer, prune, rangeOf, isVideo, mimeOf, sizeText, layout};
  if (typeof module === 'object' && module.exports) { module.exports = core; return; }

  const TN = root.TN;
  if (!TN) return;
  root.TNGdrive = core;
  const API = 'https://www.googleapis.com/drive/v3/files', UP = 'https://www.googleapis.com/upload/drive/v3/files';
  const FOLDER = 'application/vnd.google-apps.folder', ROOT = 'BN Stream', BLOB_MAX = 300 * 1024 * 1024, WEEK = 7 * 864e5;
  TN.i18n.add({
    he: {gd_e_client: 'Google דחה את מזהה הלקוח (Client ID) של האתר: הוא נמחק, שגוי, או שאינו מסוג Web application. בעל האתר צריך לבדוק אותו ב-Google Cloud Console.', gd_e_scope: 'Google דחה את ההרשאות שהתבקשו. בעל האתר צריך להפעיל את Google Drive API באותו פרויקט Google Cloud.', gd_e_org: 'החשבון הזה חסום לאפליקציה הזו (היא מוגבלת לארגון, או שמנהל החשבון חסם אותה). נסו חשבון Google אחר.', gd_e_tvclient: 'הכניסה עם קוד נכשלה: המזהה שהוגדר ב-Worker העוזר אינו מסוג TVs and Limited Input devices, או שנמחק. בעל האתר צריך לבדוק את GD_TV_ID ו-GD_TV_SECRET.', gd_e_net: 'אין חיבור לשרת העזר של הכניסה (Worker). בדקו את החיבור לאינטרנט ונסו שוב.', gd_noanswer: 'לא חזרה תשובה מהדפדפן. אם אישרתם שם, חזרו לדפדפן ולחצו "חזרה לאפליקציה". אם לא נפתח דפדפן, אין במכשיר הזה דפדפן: היכנסו עם קוד, או התחברו ממכשיר אחר.', gd_again: 'החיבור ל-Google Drive הסתיים (כניסה דרך דפדפן תקפה לשעה). לחצו "כניסה עם Google" כדי להתחבר שוב, בדרך כלל בלחיצה אחת.', gd_blocked: 'אם Google הציג "הגישה נחסמה", האפליקציה ב-Google Cloud עדיין במצב Testing: בעל האתר צריך לפרסם אותה (In production) או להוסיף את החשבון כ-Test user.', gd_code: 'כניסה עם קוד (טלוויזיה)', gd_code_go: 'בטלפון או במחשב פתחו את %s והזינו את הקוד:', gd_code_qr: 'או סרקו את הקוד:', gd_code_wait: 'ממתין לאישור בטלפון...', gd_code_exp: 'הקוד פג. בקשו קוד חדש.', gd_cancel: 'ביטול', gd_tv_nocfg: 'כניסה עם קוד עדיין לא הוגדרה: מנהל האתר צריך להשלים את ההגדרה (מזהה לקוח של Google מסוג TVs and Limited Input devices, נשמר ב-Worker העוזר). עד אז אפשר להתחבר ל-Drive רק במכשיר שיש בו דפדפן.', gd_nobrowser: 'במכשיר הזה אין דפדפן, ולכן דף הכניסה של Google לא יכול להיפתח כאן (Google לא מאפשר כניסה בתוך האפליקציה). היכנסו עם קוד: הקוד מאושר בטלפון.', gd_code_hint: 'מומלץ בטלוויזיה וברכב: יופיע קוד קצר, ואותו מאשרים בטלפון או במחשב.', gd_browser_wait: 'דף הכניסה של Google נפתח בדפדפן. בסיום האישור חוזרים לאפליקציה (אם היא לא חוזרת לבד, לחצו "חזרה לאפליקציה").', gd_s1: 'Google Cloud Console > APIs & Services > Library: הפעילו את Google Drive API.', gd_s2: 'Credentials > Create credentials > OAuth client ID, סוג: Web application (לא Desktop app).', gd_s3: 'הוסיפו את ה-JavaScript origin ואת ה-redirect URI שלמעלה בדיוק כפי שהם (כפתורי ההעתקה).', gd_s4: 'שמרו, העתיקו את ה-Client ID והדביקו אותו כאן.', gd_mismatch: 'השגיאה redirect_uri_mismatch אומרת שהמזהה אינו מסוג Web application (למשל מזהה Desktop של Kodi) או שכתובת ה-redirect לא נוספה אליו.',
         gd_intro: 'גיבויים, סנכרון וסרטונים אישיים ב-Google Drive, בתיקייה "BN Stream" - אותה תיקייה של האפליקציה ב-Kodi.',
         gd_setup: 'הגדרה חד-פעמית', gd_noclient: 'כניסה ל-Google מדפדפן צריכה מזהה לקוח OAuth מסוג "Web application" (חינם). יוצרים אותו ב-Google Cloud Console > APIs & Services > Credentials, מפעילים את Google Drive API, ומזינים שם את שתי הכתובות האלה:',
         gd_origin: 'Authorized JavaScript origin', gd_redirect: 'Authorized redirect URI', gd_copy: 'העתקה', gd_copied: 'הועתק', gd_console: 'פתיחת Google Cloud Console',
         gd_same: 'כדי שהאתר ו-Kodi יראו את אותם קבצים, צרו את המזהה באותו פרויקט Google Cloud שבו נוצר המזהה של Kodi.',
         gd_client: 'מזהה לקוח OAuth (Client ID)', gd_save: 'שמירה', gd_in: 'כניסה עם Google', gd_in_tab: 'כניסה באותה לשונית', gd_out: 'ניתוק', gd_backup: 'גיבוי עכשיו',
         gd_backups: 'גיבויים ב-Drive', gd_restore: 'שחזור', gd_files: 'הקבצים שלי', gd_none: 'אין כאן קבצים', gd_done: 'בוצע', gd_wait: 'רגע...', gd_fail: 'לא הצליח: %s',
         gd_popup: 'הדפדפן חסם את חלון הכניסה. אפשרו חלונות קופצים לאתר, או בחרו "כניסה באותה לשונית".', gd_bad_client: 'זה לא נראה כמו מזהה לקוח של Google',
         gd_acc: 'מחובר: %s', gd_space: '%s מתוך %s בשימוש', gd_keep: 'גיבויים לשמור', gd_auto: 'גיבוי שבועי אוטומטי', gd_auto_hint: 'כשעמוד זה נפתח ואתם מחוברים, נוצר גיבוי אם האחרון בן יותר משבוע (דפדפן לא רץ ברקע).',
         gd_on: 'פעיל', gd_off: 'כבוי', gd_sync: 'סנכרון עכשיו', gd_synced: 'סונכרנו %s מועדפים ו-%s פריטי היסטוריה', gd_sync_hint: 'ממזג את המועדפים וההיסטוריה של המשתמש הפעיל עם התיקייה האישית שלו בתוך "BN Stream/Sync". לכל משתמש תיקייה משלו.',
         gd_upload: 'העלאת סרטון', gd_uploading: 'מעלה... %s%', gd_up: 'תיקייה למעלה', gd_play: 'נגן', gd_loading: 'טוען את הסרטון... %s%', gd_open_drive: 'פתיחה ב-Google Drive', gd_copy_link: 'העתקת הקישור ב-Drive', gd_copied: 'הקישור הועתק', gd_no_play: 'הנגן לא נטען או שגודל הקובץ לא ידוע. נסו שוב.', gd_download: 'הורדה',
         gd_too_big: 'הדפדפן הזה לא יכול להזרים את הקובץ (אין Service Worker) והוא גדול מדי לטעינה מלאה. אפשר להעתיק את הקישור שלו ב-Drive.',
         gd_expired: 'החיבור ל-Google פג (הוא תקף לשעה). התחברו שוב.', gd_closed: 'חלון הכניסה נסגר', gd_denied: 'הכניסה לא אושרה',
         gd_only_own: 'Google מציג לאתר רק קבצים שהאתר (או Kodi מאותו פרויקט) העלה. העלו סרטון מכאן כדי לנגן אותו בכל מכשיר.'},
    en: {gd_e_client: 'Google refused the site\'s client id: it was deleted, is wrong, or is not a Web application client. The site owner has to check it in the Google Cloud Console.', gd_e_scope: 'Google refused the permissions asked for. The site owner has to enable the Google Drive API in the same Google Cloud project.', gd_e_org: 'This account is blocked for this app (it is limited to an organisation, or the account\'s admin blocked it). Try another Google account.', gd_e_tvclient: 'Signing in with a code failed: the client set in the helper Worker is not of the TVs and Limited Input devices type, or was deleted. The site owner has to check GD_TV_ID and GD_TV_SECRET.', gd_e_net: 'The sign-in helper (Worker) cannot be reached. Check the internet connection and try again.', gd_noanswer: 'No answer came back from the browser. If you approved there, go back to the browser and tap "Back to the app". If no browser opened, this device has none: sign in with a code, or on another device.', gd_again: 'The Google Drive connection ended (a browser sign-in lasts one hour). Tap "Sign in with Google" to connect again, usually in one tap.', gd_blocked: 'If Google said "Access blocked", the Google Cloud app is still in Testing: the site owner has to publish it (In production) or add this account as a test user.', gd_code: 'Sign in with a code (TV)', gd_code_go: 'On a phone or computer open %s and enter the code:', gd_code_qr: 'Or scan this:', gd_code_wait: 'Waiting for approval on the phone...', gd_code_exp: 'The code expired. Ask for a new one.', gd_cancel: 'Cancel', gd_tv_nocfg: 'Signing in with a code is not set up yet: the site owner has to finish its setup (a Google client of the TVs and Limited Input devices type, kept in the helper Worker). Until then Drive can be signed in only on a device that has a browser.', gd_nobrowser: 'This device has no browser, so Google\'s sign-in page cannot open here (Google does not allow signing in inside the app). Sign in with a code: you approve it on your phone.', gd_code_hint: 'Recommended on a TV and in the car: a short code appears, and you approve it on a phone or computer.', gd_browser_wait: 'Google\'s sign-in page opened in the browser. When you have approved, come back to the app (if it does not return by itself, tap "Back to the app").', gd_s1: 'Google Cloud Console > APIs & Services > Library: enable the Google Drive API.', gd_s2: 'Credentials > Create credentials > OAuth client ID, type: Web application (not Desktop app).', gd_s3: 'Add the JavaScript origin and the redirect URI above exactly as shown (use the copy buttons).', gd_s4: 'Save, copy the Client ID and paste it here.', gd_mismatch: 'The error redirect_uri_mismatch means the client is not a Web application client (for example the Kodi Desktop client) or the redirect URI was not added to it.',
         gd_intro: 'Backups, sync and your own videos on Google Drive, in the "BN Stream" folder - the same folder the Kodi app uses.',
         gd_setup: 'One-time setup', gd_noclient: 'Signing in to Google from a browser needs an OAuth client id of the "Web application" type (free). Create it in the Google Cloud Console > APIs & Services > Credentials, enable the Google Drive API, and enter these two addresses there:',
         gd_origin: 'Authorized JavaScript origin', gd_redirect: 'Authorized redirect URI', gd_copy: 'Copy', gd_copied: 'Copied', gd_console: 'Open the Google Cloud Console',
         gd_same: 'For the site and Kodi to see the same files, create the client in the same Google Cloud project as Kodi\'s client.',
         gd_client: 'OAuth client id', gd_save: 'Save', gd_in: 'Sign in with Google', gd_in_tab: 'Sign in in this tab', gd_out: 'Disconnect', gd_backup: 'Back up now',
         gd_backups: 'Backups on Drive', gd_restore: 'Restore', gd_files: 'My files', gd_none: 'No files here', gd_done: 'Done', gd_wait: 'One moment...', gd_fail: 'Did not work: %s',
         gd_popup: 'The browser blocked the sign-in window. Allow pop-ups for this site, or choose "Sign in in this tab".', gd_bad_client: 'This does not look like a Google client id',
         gd_acc: 'Signed in: %s', gd_space: '%s of %s used', gd_keep: 'Backups to keep', gd_auto: 'Automatic weekly backup', gd_auto_hint: 'When this page opens and you are signed in, a backup is made if the last one is older than a week (a browser does not run in the background).',
         gd_on: 'On', gd_off: 'Off', gd_sync: 'Sync now', gd_synced: 'Synced %s favourites and %s history items', gd_sync_hint: 'Merges the active user\'s favourites and history with that user\'s own folder inside "BN Stream/Sync". Every user has a folder of their own.',
         gd_upload: 'Upload a video', gd_uploading: 'Uploading... %s%', gd_up: 'Up one folder', gd_play: 'Play', gd_loading: 'Loading the video... %s%', gd_open_drive: 'Open in Google Drive', gd_copy_link: 'Copy the Drive link', gd_copied: 'Link copied', gd_no_play: 'The player did not load, or the file size is unknown. Try again.', gd_download: 'Download',
         gd_too_big: 'This browser cannot stream the file (no service worker) and it is too large to load whole. Its Drive link can be copied.',
         gd_expired: 'The Google sign-in expired (it lasts one hour). Sign in again.', gd_closed: 'The sign-in window was closed', gd_denied: 'The sign-in was not approved',
         gd_only_own: 'Google shows the site only the files the site (or Kodi from the same project) uploaded. Upload a video here to play it on any device.'},
    ru: {gd_e_client: 'Google отклонил идентификатор клиента сайта: он удалён, неверен или не типа Web application. Владелец сайта должен проверить его в Google Cloud Console.', gd_e_scope: 'Google отклонил запрошенные разрешения. Владелец сайта должен включить Google Drive API в том же проекте Google Cloud.', gd_e_org: 'Этот аккаунт заблокирован для приложения (оно ограничено организацией, или администратор аккаунта его заблокировал). Попробуйте другой аккаунт Google.', gd_e_tvclient: 'Вход по коду не удался: клиент во вспомогательном Worker не типа TVs and Limited Input devices или удалён. Владелец сайта должен проверить GD_TV_ID и GD_TV_SECRET.', gd_e_net: 'Вспомогательный сервер входа (Worker) недоступен. Проверьте подключение к интернету и попробуйте снова.', gd_noanswer: 'Браузер не вернул ответ. Если вы подтвердили вход, вернитесь в браузер и нажмите «Вернуться в приложение». Если браузер не открылся, на этом устройстве его нет: войдите по коду или на другом устройстве.', gd_again: 'Подключение к Google Drive закончилось (вход через браузер действует час). Нажмите «Войти через Google», чтобы подключиться снова, обычно одним нажатием.', gd_blocked: 'Если Google написал «Доступ заблокирован», приложение в Google Cloud ещё в режиме Testing: владелец сайта должен опубликовать его (In production) или добавить этот аккаунт в тестовые пользователи.', gd_code: 'Войти по коду (ТВ)', gd_code_go: 'На телефоне или компьютере откройте %s и введите код:', gd_code_qr: 'Или отсканируйте:', gd_code_wait: 'Ожидание подтверждения на телефоне...', gd_code_exp: 'Срок кода истёк. Запросите новый.', gd_cancel: 'Отмена', gd_tv_nocfg: 'Вход по коду ещё не настроен: владелец сайта должен завершить настройку (клиент Google типа TVs and Limited Input devices во вспомогательном Worker). До тех пор войти в Drive можно только на устройстве с браузером.', gd_nobrowser: 'На этом устройстве нет браузера, поэтому страница входа Google здесь не откроется (Google не разрешает вход внутри приложения). Войдите по коду: его подтверждают на телефоне.', gd_code_hint: 'Рекомендуется на ТВ и в машине: появится короткий код, его подтверждают на телефоне или компьютере.', gd_browser_wait: 'Страница входа Google открылась в браузере. После подтверждения вернитесь в приложение (если оно не вернулось само, нажмите «Вернуться в приложение»).', gd_s1: 'Google Cloud Console > APIs & Services > Library: включите Google Drive API.', gd_s2: 'Credentials > Create credentials > OAuth client ID, тип: Web application (не Desktop app).', gd_s3: 'Добавьте JavaScript origin и redirect URI, указанные выше, точно как есть (кнопки копирования).', gd_s4: 'Сохраните, скопируйте Client ID и вставьте его сюда.', gd_mismatch: 'Ошибка redirect_uri_mismatch означает, что клиент не типа Web application (например, Desktop-клиент Kodi) или в нём не добавлен redirect URI.',
         gd_intro: 'Резервные копии, синхронизация и ваши видео в Google Drive, в папке «BN Stream» - той же, что использует приложение Kodi.',
         gd_setup: 'Разовая настройка', gd_noclient: 'Для входа в Google из браузера нужен идентификатор клиента OAuth типа «Web application» (бесплатно). Создайте его в Google Cloud Console > APIs & Services > Credentials, включите Google Drive API и введите там эти два адреса:',
         gd_origin: 'Authorized JavaScript origin', gd_redirect: 'Authorized redirect URI', gd_copy: 'Копировать', gd_copied: 'Скопировано', gd_console: 'Открыть Google Cloud Console',
         gd_same: 'Чтобы сайт и Kodi видели одни и те же файлы, создайте клиент в том же проекте Google Cloud, что и клиент Kodi.',
         gd_client: 'Идентификатор клиента OAuth', gd_save: 'Сохранить', gd_in: 'Войти через Google', gd_in_tab: 'Войти в этой вкладке', gd_out: 'Отключить', gd_backup: 'Создать копию',
         gd_backups: 'Копии в Drive', gd_restore: 'Восстановить', gd_files: 'Мои файлы', gd_none: 'Здесь нет файлов', gd_done: 'Готово', gd_wait: 'Минутку...', gd_fail: 'Не получилось: %s',
         gd_popup: 'Браузер заблокировал окно входа. Разрешите всплывающие окна или выберите «Войти в этой вкладке».', gd_bad_client: 'Это не похоже на идентификатор клиента Google',
         gd_acc: 'Вход выполнен: %s', gd_space: 'Занято %s из %s', gd_keep: 'Сколько копий хранить', gd_auto: 'Автоматическая еженедельная копия', gd_auto_hint: 'Когда эта страница открыта и вход выполнен, копия создаётся, если последней больше недели (браузер не работает в фоне).',
         gd_on: 'Вкл', gd_off: 'Выкл', gd_sync: 'Синхронизировать', gd_synced: 'Синхронизировано: избранное — %s, история — %s', gd_sync_hint: 'Объединяет избранное и историю активного пользователя с его личной папкой внутри «BN Stream/Sync». У каждого пользователя своя папка.',
         gd_upload: 'Загрузить видео', gd_uploading: 'Загрузка... %s%', gd_up: 'На папку выше', gd_play: 'Смотреть', gd_loading: 'Загрузка видео... %s%', gd_open_drive: 'Открыть в Google Drive', gd_copy_link: 'Скопировать ссылку Drive', gd_copied: 'Ссылка скопирована', gd_no_play: 'Плеер не загрузился или размер файла неизвестен. Попробуйте ещё раз.', gd_download: 'Скачать',
         gd_too_big: 'Этот браузер не может передавать файл потоком (нет service worker), а для полной загрузки он слишком велик. Можно скопировать его ссылку Drive.',
         gd_expired: 'Вход в Google истёк (он действует один час). Войдите снова.', gd_closed: 'Окно входа закрыто', gd_denied: 'Вход не подтверждён',
         gd_only_own: 'Google показывает сайту только файлы, загруженные сайтом (или Kodi из того же проекта). Загрузите видео отсюда, чтобы смотреть его на любом устройстве.'},
  });
  const t = TN.t, S = TN.settings;
  const client = () => pickClient(S.get('gdrive_web_client', ''));
  const redirectUri = () => new URL('gdrive_cb.html', location.href.split('#')[0].split('?')[0]).href;
  const fail = (code, msg) => Object.assign(new Error(msg || code), {code});
  // R3: a Drive file is never opened in another tab; its address can be copied instead
  const copyBtn = (cls, link) => TN.button(cls, t('gd_copy_link'), async (e) => {
    const u = TN.httpsOnly(link) || '';
    try { await navigator.clipboard.writeText(u); if (e && e.target) e.target.textContent = t('gd_copied'); } catch (er) { window.prompt(t('gd_copy_link'), u); }
  });
  // 23/12: the browser sign-in's token (one hour) is also kept in this device's localStorage (tn_gd_tok) until it
  // runs out: the apps restart often (Android closes a TV / car app, iOS ends it in the background), and the
  // sessionStorage copy alone was gone after every restart - "connected" turned into "signed out" within minutes,
  // and the logs / sync / Continue watching stopped without a word. Never in an address, a backup or the sync
  // (twins.js: tn_gd* is device-only); removed on sign-out and when Google refuses it (401).
  let tok = null;                                    // {token, until}
  const TOK_KEY = 'tn_gd_tok', HINT_KEY = 'tn_gd_hint';
  const readTok = (st, key) => { try { const v = JSON.parse(st.getItem(key) || 'null'); return v && typeof v.token === 'string' && v.token && Number(v.until) > Date.now() ? {token: v.token, until: Number(v.until)} : null; } catch (e) { return null; } };
  function loadTok() {
    let a = null, b = null;
    try { a = readTok(sessionStorage, 'tn_gd'); } catch (e) { a = null; }
    try { b = readTok(localStorage, TOK_KEY); } catch (e) { b = null; }
    tok = a && (!b || a.until >= b.until) ? a : b;
  }
  loadTok();
  const ready = () => !!(tok && tok.until > Date.now() + 30000);
  const newState = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  function keep(answer) {
    tok = {token: answer.token, until: Date.now() + (answer.expires || 3600) * 1000};
    try { sessionStorage.setItem('tn_gd', JSON.stringify(tok)); } catch (x) {}
    try { localStorage.setItem(TOK_KEY, JSON.stringify(tok)); } catch (x) {}
  }
  function dropTok() {
    tok = null;
    try { sessionStorage.removeItem('tn_gd'); } catch (e) {}
    try { localStorage.removeItem(TOK_KEY); } catch (e) {}
  }
  // the account this device signed in with (its address, from Drive's about): the next sign-in skips Google's list
  const getHint = () => { try { const h = String(localStorage.getItem(HINT_KEY) || ''); return hintOk(h) ? h : ''; } catch (e) { return ''; } };
  const setHint = (h) => { try { if (hintOk(h)) localStorage.setItem(HINT_KEY, h); else localStorage.removeItem(HINT_KEY); } catch (e) {} };
  // 11.8.1: the folder ids found belong to one Google account: a sign-out or a new sign-in (maybe another account)
  // forgets them - before, the next account's backup / sync went to the first account's folder ids (404)
  const folderIds = {}, indexed = {};
  const forget = () => { for (const o of [folderIds, indexed]) for (const k of Object.keys(o)) delete o[k]; };
  // 11.8.1: TN.emit('gdrive', 'signin') once a sign-in completed (pop-up, same tab, app sheet, TV code) - marks.js
  // retries its Continue watching outbox then
  const announce = () => { try { TN.emit('gdrive', 'signin'); } catch (x) {} };
  function signedIn(answer) { forget(); keep(answer); announce(); }

  // ---- the device flow (TV). The refresh token is kept in localStorage (a TV app restarts often and has no browser to
  // sign in again); it is sent only to oauth2.googleapis.com and revoked on sign-out.
  const RT_KEY = 'tn_gd_rt', VIA_KEY = 'tn_gd_rt_via';
  const getRt = () => { try { return String(localStorage.getItem(RT_KEY) || ''); } catch (e) { return ''; } };
  // 11.14.x: where the refresh token came from ('direct' = gdrive_tv.json, else the helper address): only the same
  // client can refresh it
  const setRt = (v, via) => { try { if (v) { localStorage.setItem(RT_KEY, v); localStorage.setItem(VIA_KEY, String(via || 'direct')); } else { localStorage.removeItem(RT_KEY); localStorage.removeItem(VIA_KEY); } } catch (e) {} };
  const getVia = () => { try { return String(localStorage.getItem(VIA_KEY) || ''); } catch (e) { return ''; } };
  let tvCfg;                                         // undefined = not read yet, null = not filled in
  async function loadTv() {
    if (tvCfg) return tvCfg;                         // (an empty file is read again next time: the owner may fill it meanwhile)
    try { const r = await fetch('data/gdrive_tv.json', {cache: 'no-cache', credentials: 'omit'}); tvCfg = r.ok ? tvConfig(await r.json()) : null; } catch (e) { tvCfg = null; }
    return tvCfg;
  }
  const helperSetting = () => { try { return S.helper ? S.helper() : ''; } catch (e) { return ''; } };
  // the places to ask, in order: gdrive_tv.json (when filled in), the viewer's helper, the built-in helper
  async function ends() { return tvEnds(await loadTv(), tvBases(helperSetting())); }
  // -> {status, j}; 20 s at most (a car's mobile connection can hang a request for minutes)
  async function postForm(url, body) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const tm = ctl ? setTimeout(() => ctl.abort(), 20000) : 0;
    try {
      const r = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body, credentials: 'omit', signal: ctl ? ctl.signal : undefined});
      let j = {}; try { j = await r.json(); } catch (e) { j = {}; }
      return {status: r.status, j: j && typeof j === 'object' ? j : {}};
    } finally { if (tm) clearTimeout(tm); }
  }
  let refreshing = null;
  function fresh() {                                 // -> true when a usable access token is (now) there
    if (ready()) return Promise.resolve(true);
    const rt = getRt();
    if (!rt) return Promise.resolve(false);
    if (!refreshing) refreshing = (async () => {
      const all = await ends(), via = getVia() || 'direct';
      const end = all.filter((e) => e.via === via)[0] || (via === 'direct' ? null : tvEnds(null, tvBases(via, ''))[0]);
      if (!end) return false;
      let a; try { a = pollStep((await postForm(end.token, end.refresh(rt))).j); } catch (e) { return false; }
      if (a.s !== 'ok') { if (a.error === 'invalid_grant') setRt(''); return false; }
      keep(a); if (a.refresh) setRt(a.refresh, end.via);
      return true;
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  // the device flow: onCode({user, url}) is called once the code is there; stop() -> true ends the polling
  async function deviceSignIn(onCode, stop) {
    let d = null, end = null, why = 'tvcfg', last = '';
    for (const e of await ends()) {                  // the first place that hands out a code
      let r; try { r = await postForm(e.code, e.codeBody); } catch (x) { why = 'net'; continue; }
      if (tvUnset(r.status, r.j)) continue;
      d = parseDevice(r.j);
      if (d) { end = e; break; }
      why = 'device'; last = String((errKey(r.j.error, true) && r.j.error) || r.j.error_description || r.j.error || 'device_code').slice(0, 80);
    }
    if (!d) {
      if (why === 'net') throw fail('net', t('gd_e_net'));
      if (why === 'device') throw fail('device', errKey(last, true) ? t(errKey(last, true)) : t('gd_fail', last));   // 23/12: explained
      throw fail('tvcfg', t('gd_tv_nocfg'));
    }
    onCode(d);
    const stopAt = Date.now() + d.expires * 1000;
    let wait = d.interval;
    while (Date.now() < stopAt) {
      await new Promise((ok) => setTimeout(ok, wait * 1000));
      if (stop && stop()) throw fail('cancel', '');
      let a; try { a = pollStep((await postForm(end.token, end.poll(d.device))).j); } catch (e) { continue; }
      if (stop && stop()) throw fail('cancel', '');
      if (a.s === 'ok') { setRt(a.refresh, end.via); signedIn(a); return true; }   // 11.8.1: signedIn (was keep)
      if (a.s === 'slow') wait += 5;
      else if (a.s === 'denied') throw fail('denied', t('gd_denied') + ' ' + t('gd_blocked'));   // 23/12: + the Testing hint
      else if (a.s === 'expired') break;
      else if (a.s === 'error') throw fail('device', errKey(a.error, true) ? t(errKey(a.error, true)) : t('gd_fail', a.error));
    }
    throw fail('expired', t('gd_code_exp'));
  }
  // 23/12: is the code sign-in set up anywhere? gdrive_tv.json filled in, or a helper whose GET /gdtv/status says so.
  // -> 'yes' | 'no' | 'unknown' (no answer: the button stays, and a press says what is wrong). Asked once in 5 minutes.
  let tvSeen = '', tvSeenAt = 0;
  async function tvAvailable() {
    if (await loadTv()) return 'yes';
    if (tvSeen && Date.now() - tvSeenAt < 5 * 60000) return tvSeen;
    let out = 'no';
    for (const b of tvBases(helperSetting())) {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const tm = ctl ? setTimeout(() => ctl.abort(), 8000) : 0;
      let st = 'unknown';
      try {
        const r = await fetch(b + '/gdtv/status', {credentials: 'omit', cache: 'no-store', signal: ctl ? ctl.signal : undefined});
        let j = {}; try { j = await r.json(); } catch (e) { j = {}; }
        st = tvState(r.status, j);
      } catch (e) { st = 'unknown'; } finally { if (tm) clearTimeout(tm); }
      if (st === 'yes') { out = 'yes'; break; }
      if (st === 'unknown') out = 'unknown';
    }
    if (out !== 'unknown') { tvSeen = out; tvSeenAt = Date.now(); }
    return out;
  }
  const nativeTv = () => { try { const h = document.documentElement; return wantDevice(h.getAttribute('data-shell'), root.TeleNovaNative || null, root.TNShell || null, h.className); } catch (e) { return false; } };
  // 11.14.x: inside the iPhone / Android app (its bridge defines TeleNovaNative). Google refuses its sign-in page inside
  // an app's web view (403 disallowed_useragent), so the app takes Google's page to the system sheet / a browser app.
  const inApp = () => { try { return !!(root.TeleNovaNative || root.TNShell || root.TeleNovaAndroid || root.__tnNative); } catch (e) { return false; } };
  // the app said this device has no browser app (Android: TeleNovaNative.noBrowser, or its answer to a sign-in)
  let noBrowserSeen = false;
  const noBrowser = () => noBrowserSeen || !!(root.TeleNovaNative && root.TeleNovaNative.noBrowser === true) || !!(root.TNShell && root.TNShell.hasBrowser === false);
  const QR_LIB = ['https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js', 'sha384-8FWZA6BGMXhsfO+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE/NIAkl9z2k'];
  function drawQr(canvas, text) {
    const qr = root.qrcode(0, 'M'); qr.addData(text); qr.make();
    const n = qr.getModuleCount(), cell = 6, pad = 4 * cell, g = canvas.getContext('2d');
    canvas.width = canvas.height = n * cell + 2 * pad;
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (qr.isDark(r, q)) g.fillRect(pad + q * cell, pad + r * cell, cell, cell);
  }

  // 23/12: the Android app (old or new): Google's page opens in another app (a browser), so this page goes to the
  // background meanwhile. The app 11.14.3 (on the owner's Google TV) had no "no browser" answer: on a device without a
  // browser it showed a toast and the page waited ten silent minutes.
  const androidApp = () => { try { return !!(root.TeleNovaAndroid || (root.TeleNovaNative && root.TeleNovaNative.platform === 'android')); } catch (e) { return false; } };
  const NO_BROWSER_MS = 20000, BACK_MS = 4000, CUT_MS = 5000, CUT_WAIT_MS = 5 * 60000;
  // 23/12: a pop-up that a browser cut off from this window (a security policy of the page it showed) cannot post
  // back; gdrive_cb.html then hands the answer over this channel (same origin only). Listeners: the running sign-in
  // and the late-answer check below.
  const chanSubs = [];
  let chan = null;
  try { if (typeof BroadcastChannel === 'function') { chan = new BroadcastChannel('tn_gdrive'); chan.onmessage = (e) => { for (const f of chanSubs.slice()) f({origin: location.origin, data: e && e.data}); }; } } catch (e) { chan = null; }
  const onChan = (f) => { chanSubs.push(f); return () => { const i = chanSubs.indexOf(f); if (i >= 0) chanSubs.splice(i, 1); }; };

  function signIn() {                                // the pop-up flow
    return new Promise((resolve, reject) => {
      const cid = client();
      if (!clientOk(cid)) return reject(fail('client', t('gd_bad_client')));
      const state = newState();
      // (a browser that cuts the pop-up off from this window lets gdrive_cb.html finish the sign-in inside the pop-up)
      try { sessionStorage.setItem('tn_gd_state', state); sessionStorage.setItem('tn_gd_mode', 'popup'); } catch (e) {}
      try { localStorage.setItem('tn_gd_pend', JSON.stringify({state, at: Date.now()})); } catch (e) {}
      const w = window.open(authUrl(cid, redirectUri(), state, getHint()), 'tn_gdrive', 'width=520,height=680');
      if (!w) return reject(fail('popup', t('gd_popup')));
      const t0 = Date.now(), app = androidApp();
      let watch = 0, over = false, hidden = false, back = 0, unChan = () => {};
      const onVis = () => {
        let v = '';
        try { v = String(document.visibilityState || ''); } catch (e) { v = ''; }
        if (v === 'hidden') { hidden = true; back = 0; } else if (v === 'visible' && hidden && !back) back = Date.now();
      };
      // (the window's focus as a second sign: a WebView that keeps 'visible' while another app is in front)
      const onBlur = () => { hidden = true; back = 0; }, onFocus = () => { if (hidden && !back) back = Date.now(); };
      const end = () => {
        over = true; clearInterval(watch); unChan();
        window.removeEventListener('message', done);
        if (app) { window.removeEventListener('blur', onBlur); window.removeEventListener('focus', onFocus); }
        try { if (document.removeEventListener) document.removeEventListener('visibilitychange', onVis); } catch (e) {}
      };
      const done = (e) => {
        if (over || e.origin !== location.origin || !e.data || e.data.type !== 'tn_gdrive') return;
        if (e.data.state && e.data.state !== state) return;   // 11.14.x: an answer to an earlier try is not this one's (it used to end this one as "not approved")
        end();
        // 11.14.x: the Android app found no browser app for Google's page (a car head unit, a Google TV): the code sign-in
        if (e.data.error === 'no_browser') { noBrowserSeen = true; return reject(fail('nobrowser', t('gd_nobrowser'))); }
        if (!e.data.token) {
          const k = errKey(e.data.error);             // 23/12: Google's reason in words (a wrong client, a blocked account...)
          return reject(k && k !== 'gd_denied' ? fail('google', t(k)) : fail('denied', t('gd_denied')));
        }
        signedIn({token: String(e.data.token), expires: Number(e.data.expires) || 3600});   // 11.8.1: signedIn (was keep)
        resolve(true);
      };
      window.addEventListener('message', done);
      unChan = onChan(done);
      if (app) {
        try { if (document.addEventListener) document.addEventListener('visibilitychange', onVis); } catch (e) {}
        window.addEventListener('blur', onBlur); window.addEventListener('focus', onFocus);
      }
      watch = setInterval(() => {
        if (over) return;
        if (!w.closed) {
          if (!app) return;
          try { if (document.visibilityState === 'hidden') { hidden = true; back = 0; } } catch (e) {}   // (a missed event; the return is the events' to tell)
          // the app's browser never came up (the page stayed in front): this device has no browser app
          if (!hidden && Date.now() - t0 > NO_BROWSER_MS) { end(); noBrowserSeen = true; return reject(fail('nobrowser', t('gd_nobrowser'))); }
          // back in the app with no answer (the browser closed, a "no browser" notice, Chrome did not hand it back):
          // said in words; an answer that still comes is taken by the late-answer check (15 minutes)
          if (back && Date.now() - back > BACK_MS) { end(); return reject(fail('noanswer', t('gd_noanswer'))); }
          return;
        }
        clearInterval(watch);
        setTimeout(() => {
          if (over) return;
          loadTok();
          if (ready()) { end(); forget(); announce(); return resolve(true); }   // 11.8.1: + forget, announce
          // 23/12: "closed" seconds after it opened is a pop-up the browser cut off from this window, not the viewer
          // (the answer then comes over the channel, or not at all)
          if (chan && !app && Date.now() - t0 < CUT_MS) { const until = Date.now() + CUT_WAIT_MS; watch = setInterval(() => { if (!over && Date.now() > until) { end(); reject(fail('closed', t('gd_closed'))); } }, 1000); return; }
          end(); reject(fail('closed', t('gd_closed')));
        }, 600);
      }, 700);
    });
  }
  function signInHere() {                            // the same flow in this tab (gdrive_cb.html returns to #/gdrive)
    // 11.14.x: inside the apps "this tab" is the app's web view, where Google refuses to sign in and which the app
    // sends to a browser whose answer never came back to the page. The apps' own route (the system sheet / a browser
    // app, the answer handed back to the page) is the pop-up's: use it. -> a promise there, nothing here.
    if (inApp()) return signIn();
    const cid = client();
    if (!clientOk(cid)) throw fail('client', t('gd_bad_client'));
    const state = newState();
    try { sessionStorage.setItem('tn_gd_state', state); sessionStorage.setItem('tn_gd_mode', 'tab'); } catch (e) { throw fail('storage', 'sessionStorage'); }
    try { localStorage.setItem('tn_gd_pend', JSON.stringify({state, at: Date.now()})); } catch (e) {}   // (an app that hands the answer back as a message)
    location.assign(authUrl(cid, redirectUri(), state, getHint()));
  }
  // 11.1.2: in the apps the sign-in runs in the browser / system sheet; when the app page was reloaded meanwhile (the
  // Android system closes the app on low memory) nothing waits for the answer any more. It is still taken when its
  // state is the one this device asked for in the last 15 minutes (kept in localStorage: survives the reload).
  function late(e) {
    if (e.origin !== location.origin) return;
    let pend = null;
    try { pend = JSON.parse(localStorage.getItem('tn_gd_pend') || 'null'); } catch (x) { pend = null; }
    const a = lateAnswer(e.data, pend);
    if (!a) return;
    try { localStorage.removeItem('tn_gd_pend'); } catch (x) {}
    if (ready()) return;                             // the pop-up flow already took it
    signedIn(a);                                     // 11.8.1: signedIn (was keep)
    try { if (/^#\/gdrive/.test(location.hash)) TN.route(); else TN.go('#/gdrive'); } catch (x) {}
  }
  if (typeof window.addEventListener === 'function') window.addEventListener('message', late);
  onChan(late);                                      // 23/12: + a cut-off pop-up's answer
  function signOut() {
    const old = tok; dropTok(); forget();            // 11.8.1: forget the account's folder ids
    setHint('');                                     // 23/12: a sign-out forgets the account too
    const rt = getRt(); setRt('');
    if (rt) fetch('https://oauth2.googleapis.com/revoke', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: 'token=' + encodeURIComponent(rt), credentials: 'omit'}).catch(() => {});
    if (old) fetch('https://oauth2.googleapis.com/revoke', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: 'token=' + encodeURIComponent(old.token), credentials: 'omit'}).catch(() => {});
  }
  async function call(url, opt) {
    opt = opt || {};
    if (!ready() && !(await fresh())) throw fail('expired', t('gd_expired'));
    let r = await fetch(url, Object.assign({}, opt, {headers: Object.assign({Authorization: 'Bearer ' + tok.token}, opt.headers || {}), credentials: 'omit'}));
    if (r.status === 401 && getRt()) {               // (a token revoked early: one refresh, one retry)
      dropTok();
      if (await fresh()) r = await fetch(url, Object.assign({}, opt, {headers: Object.assign({Authorization: 'Bearer ' + tok.token}, opt.headers || {}), credentials: 'omit'}));
    }
    if (r.status === 401) { dropTok(); throw fail('expired', t('gd_expired')); }
    if (!r.ok) throw fail('drive', 'Drive ' + r.status);
    return r;
  }
  const qs = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const idOk = (id) => /^[A-Za-z0-9_-]{5,120}$/.test(String(id || '')) || id === 'root';
  async function list(parent, foldersOnly, name) {
    if (!idOk(parent)) throw fail('drive', 'bad id');
    const q = ["'" + qs(parent) + "' in parents", 'trashed=false'];
    if (foldersOnly) q.push("mimeType='" + FOLDER + "'");
    if (name) q.push("name='" + qs(name) + "'");
    const out = []; let page = '';
    do {
      const p = new URLSearchParams({q: q.join(' and '), fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,thumbnailLink)', pageSize: '200', orderBy: 'modifiedTime desc'});
      if (page) p.set('pageToken', page);
      const j = await (await call(API + '?' + p)).json();
      out.push(...(j.files || [])); page = j.nextPageToken || '';
    } while (page && out.length < 1000);
    return out;
  }
  // 11.0.2: the drive by file name (link search for a title): video files only, newest first, up to 100. With the
  // drive.file scope these are the files this app put there (uploads / backups), Google's rule
  async function search(name, signal) {
    const words = String(name || '').replace(/[._\-:,'"()]+/g, ' ').split(/\s+/).filter((w) => w.length > 1).slice(0, 6);
    if (!words.length) return [];
    const q = words.map((w) => "name contains '" + qs(w) + "'").concat(['trashed=false', "(mimeType contains 'video/' or name contains '.mkv' or name contains '.mp4' or name contains '.avi')"]);
    const p = new URLSearchParams({q: q.join(' and '), fields: 'files(id,name,mimeType,size,modifiedTime)', pageSize: '100', orderBy: 'modifiedTime desc'});
    const j = await (await call(API + '?' + p, {signal})).json();
    return (j.files || []).filter((f) => f && f.id && f.mimeType !== FOLDER);
  }
  // 11.8.1: the lookup itself is shared - two callers at once (the page's folder('') and the weekly backup's
  // folder('Backups'), a sync and a Continue watching archive) used to create "BN Stream" / a user folder twice
  function folder(path) {                            // id of BN Stream[/path], created when missing
    const key = path || '';
    if (!folderIds[key]) {
      // 11.9.0: each level goes through its parent's shared lookup - folder('') and folder('Backups') (the page and the
      // weekly backup at once) each walked "BN Stream" by themselves and created it two or three times on a new Drive
      const parts = key ? key.split('/') : [];
      const p = folderIds[key] = (async () => {
        const up = parts.length ? await folder(parts.slice(0, -1).join('/')) : 'root';
        const name = parts.length ? parts[parts.length - 1] : ROOT;
        const found = (await list(up, true, name))[0];
        const id = found ? found.id : (await (await call(API, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name, mimeType: FOLDER, parents: [up]})})).json()).id;
        if (!idOk(id)) throw fail('drive', 'bad id');
        return id;
      })();
      p.catch(() => { if (folderIds[key] === p) delete folderIds[key]; });
    }
    return folderIds[key];
  }
  async function upload(parent, name, blob) {
    const meta = new Blob([JSON.stringify({name, parents: [parent]})], {type: 'application/json'});
    const body = new FormData(); body.append('metadata', meta); body.append('file', blob);
    return (await call(UP + '?uploadType=multipart', {method: 'POST', body})).json();
  }
  const fileUrl = (id) => API + '/' + encodeURIComponent(id);
  async function bytes(id) { return new Uint8Array(await (await call(fileUrl(id) + '?alt=media')).arrayBuffer()); }
  async function range(id, start, end) {
    const r = await call(fileUrl(id) + '?alt=media', {headers: {Range: 'bytes=' + start + '-' + end}});
    return new Uint8Array(await r.arrayBuffer());
  }
  const remove = (id) => call(fileUrl(id), {method: 'DELETE'});
  async function about() {
    const j = await (await call('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress),storageQuota(usage,limit)')).json();
    return {name: (j.user && (j.user.displayName || j.user.emailAddress)) || '', email: String((j.user && j.user.emailAddress) || ''), usage: Number((j.storageQuota || {}).usage) || 0, limit: Number((j.storageQuota || {}).limit) || 0};
  }
  // a JSON file of a folder: read (null when missing), write (the same file is replaced)
  async function readJson(parent, name) {
    const f = (await list(parent, false, name))[0];
    if (!f) return {id: '', data: null};
    // 11.8.1: only a file that is not JSON reads as empty; a failed download (network, 5xx, expired) is thrown - it
    // used to read as an empty file, and the sync then wrote this device's lists over the other devices' copy
    const raw = await bytes(f.id);
    try { return {id: f.id, data: JSON.parse(new TextDecoder().decode(raw))}; } catch (e) { return {id: f.id, data: null}; }
  }
  async function writeJson(parent, name, id, data) {
    const blob = new Blob([JSON.stringify(data)], {type: 'application/json'});
    if (id) return call(UP + '/' + encodeURIComponent(id) + '?uploadType=media', {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: blob});
    return upload(parent, name, blob);
  }

  // ---- 7.0 (addendum L): the appDataFolder (scope drive.appdata) for the translation library (tmlib.js). Only
  // library shards go here - never keys. A 403 (token without the scope) -> code 'noscope'.
  async function appCall(url, opt) {
    try { return await call(url, opt); } catch (e) {
      if (e && e.code === 'drive' && / 403$/.test(e.message)) throw fail('noscope', 'drive.appdata');
      throw e;
    }
  }
  const appdata = {
    ready,
    async list(prefix) {
      const out = []; let page = '';
      const q = prefix ? "name contains '" + qs(prefix) + "' and trashed=false" : 'trashed=false';
      do {
        const p = new URLSearchParams({spaces: 'appDataFolder', q, fields: 'nextPageToken,files(id,name,modifiedTime,createdTime,size)', pageSize: '1000'});
        if (page) p.set('pageToken', page);
        const j = await (await appCall(API + '?' + p)).json();
        out.push(...(j.files || [])); page = j.nextPageToken || '';
      } while (page && out.length < 20000);
      return out;
    },
    async read(id) {
      if (!idOk(id)) throw fail('drive', 'bad id');
      const r = await appCall(fileUrl(id) + '?alt=media');
      try { return JSON.parse(await r.text()); } catch (e) { return null; }
    },
    async write(name, id, data) {
      const blob = new Blob([JSON.stringify(data)], {type: 'application/json'});
      if (id) return (await appCall(UP + '/' + encodeURIComponent(id) + '?uploadType=media', {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: blob})).json();
      const meta = new Blob([JSON.stringify({name, parents: ['appDataFolder']})], {type: 'application/json'});
      const body = new FormData(); body.append('metadata', meta); body.append('file', blob);
      return (await appCall(UP + '?uploadType=multipart', {method: 'POST', body})).json();
    },
    // 7.0: two devices that created the same shard name leave two files; tmlib keeps one and removes the rest
    async remove(id) {
      if (!idOk(id)) throw fail('drive', 'bad id');
      await appCall(fileUrl(id), {method: 'DELETE'});
      return true;
    },
  };
  core.appdata = appdata;
  core.deviceSignIn = deviceSignIn; core.fresh = fresh; core.tvAvailable = tvAvailable;   // 11.14.x: the code sign-in, 23/12: + the status probe (src/qa/web/t_gdrive_signin.js drives them)

  // ---- backup (K06): upload, then keep only the newest N
  const keepN = () => Math.max(1, Math.min(20, Number(S.get('gdrive_keep', 5)) || 5));
  async function backupNow() {
    await TN.load('backup');
    const B = root.TNBackup, dir = await folder('Backups');
    await upload(dir, B.zipName(), await B.makeZip());
    for (const old of prune(await list(dir), keepN())) await remove(old.id).catch(() => {});
    TN.put('gdrive_last', Date.now());
  }
  // ---- sync (K07): the active user's favourites / history / removed marks, merged both ways with BN Stream/Sync
  // 11.8.1: owner answer 7 - each user syncs with BN Stream/Sync/<user id>/ (the layout above). The flat files of
  // layout 1 (BN Stream/Sync/*.json, written by whichever user was active) are merged ONCE into the user active at
  // the first sync of the new layout, read back and compared, and only then marked in users_index.json; they are
  // never deleted (an older Kodi / app keeps reading them until it is updated). Every step that writes into Sync
  // runs one at a time (a sync, a Continue watching archive), so two of them never write the index at once.
  const nowSec = () => Math.floor(Date.now() / 1000);
  let syncLine = Promise.resolve();
  function inLine(job) { const run = syncLine.then(job); syncLine = run.catch(() => {}); return run; }
  const userLabel = (uid) => { const u = ((TN.store && TN.store.users && TN.store.users()) || []).filter((x) => x && x.id === uid)[0]; return u ? String(u.name || '') : ''; };
  async function editIndex(top, fn) {                // read, change, write users_index.json (written only when it changed)
    const cur = await readJson(top, INDEX_FILE);     // (a damaged index is rebuilt: it holds names and one mark, no user's lists)
    const r = fn(normIndex(cur.data));
    if (r[1]) await writeJson(top, INDEX_FILE, cur.id, r[0]);
    return r[0];
  }
  async function userFolderNow(uid) {
    if (!uidOk(uid)) throw fail('no_user', 'no user');
    const top = await folder(SYNC_DIR), id = await folder(userPath(uid));
    if (!indexed[uid]) { await editIndex(top, (d) => indexUser(d, uid, userLabel(uid), nowSec())); indexed[uid] = true; }
    return id;
  }
  const userFolder = (uid) => inLine(() => userFolderNow(uid));
  async function syncNow() {
    if (!TN.store.current()) return [0, 0];   // 11.8.0: no active profile (every user PIN-locked): store.data('') is no user's lists - nothing to merge or write
    return inLine(() => syncUser(TN.store.current()));
  }
  async function syncUser(uid) {
    const SD = TN.SyncDoc, store = TN.store;
    if (!uidOk(uid)) return [0, 0];
    const top = await folder(SYNC_DIR), dir = await userFolderNow(uid);
    const mine = await Promise.all(USER_FILES.map((n) => readJson(dir, n)));
    const arr = (x) => (Array.isArray(x.data) ? x.data : []);
    const lists = (r) => ({favourites: arr(r[0]), history: arr(r[1]), removed: arr(r[2])});
    let remote = lists(mine), flat = null;
    const pending = flatPending((await readJson(top, INDEX_FILE)).data);
    if (pending) {
      const old = await Promise.all(USER_FILES.map((n) => readJson(top, n)));
      if (old.some((x) => x.id)) { flat = old; remote = SD.merge_user_data(remote, lists(old)); }
    }
    const local = store.data(uid);
    store.putData(uid, SD.merge_user_data(local, Object.assign({}, local, {favourites: remote.favourites, history: remote.history, removed: remote.removed})));
    const now = store.data(uid), out = [now.favourites || [], now.history || [], now.removed || []];
    for (let i = 0; i < USER_FILES.length; i++) await writeJson(dir, USER_FILES[i], mine[i].id, out[i]);
    if (pending) {
      let same = true;
      if (flat) {
        const back = await Promise.all(USER_FILES.map((n) => readJson(dir, n)));
        same = back.every((b, i) => b.data !== null && SD.canon(b.data) === SD.canon(out[i]));
      }
      const files = {};
      if (flat) USER_FILES.forEach((n, i) => { files[n] = arr(flat[i]).length; });
      if (same) await editIndex(top, (d) => (flatPending(d) ? [indexFlat(d, flat ? uid : '', nowSec(), 'web', files), true] : [d, false]));
    }
    return [out[0].length, out[1].length];
  }
  // SHARED INTERFACE (marks.js): finished Continue watching entries -> BN Stream/Sync/<uid>/continue-history.json.
  // -> {ok: true, count} | {ok: false, why: 'signed_out' | 'no_user' | 'offline' | 'error'}; never throws.
  function archiveMarks(uid, entries) {
    return inLine(() => archiveNow(uid, entries)).catch(() => ({ok: false, why: 'error'}));
  }
  async function archiveNow(uid, entries) {
    const known = ((TN.store && TN.store.users && TN.store.users()) || []).some((u) => u && u.id === uid);
    if (!uidOk(uid) || !known) return {ok: false, why: 'no_user'};
    if (!ready() && !getRt()) return {ok: false, why: 'signed_out'};
    if (root.navigator && root.navigator.onLine === false) return {ok: false, why: 'offline'};
    const add = (Array.isArray(entries) ? entries : []).filter((e) => isObj(e) && typeof e.key === 'string' && e.key);
    if (!add.length) return {ok: true, count: 0};
    try {
      const dir = await userFolderNow(uid);
      const files = await list(dir, false, CONT_FILE);
      let doc = null;
      for (const f of files) {                       // (two devices that created the file at once: both copies are read)
        const raw = await bytes(f.id);
        let d; try { d = JSON.parse(new TextDecoder().decode(raw)); } catch (e) { d = undefined; }
        if (d === undefined && f === files[0]) return {ok: false, why: 'error'};   // the file written to is never replaced unread
        doc = mergeContinue(doc, contEntries(d));
      }
      await writeJson(dir, CONT_FILE, files.length ? files[0].id : '', mergeContinue(doc, add));
      return {ok: true, count: add.length};
    } catch (e) {
      if (e && e.code === 'expired') return {ok: false, why: 'signed_out'};
      if ((root.navigator && root.navigator.onLine === false) || e instanceof TypeError) return {ok: false, why: 'offline'};   // (fetch's own network failure)
      return {ok: false, why: 'error'};
    }
  }
  // 23/12 SHARED INTERFACE (logsync.js): one diagnostic log of this device -> BN Stream/logs/<name>, written over IN
  // PLACE: the file id this device kept first (PATCH), else the file of that name in the folder (a device whose
  // storage was cleared), else a new file. A file the viewer deleted or moved to the bin is made again.
  // -> {ok: true, id, how: 'update'|'found'|'new'} | {ok: false, why: 'signed_out'|'offline'|'error'}; never throws.
  function putLog(name, text, id) {
    return inLine(() => putLogNow(name, text, id)).catch(() => ({ok: false, why: 'error'}));
  }
  async function putLogNow(name, text, id) {
    name = String(name || '');
    if (!/^[^\/\\]{1,120}\.txt$/.test(name)) return {ok: false, why: 'error'};
    if (!ready() && !getRt()) return {ok: false, why: 'signed_out'};
    if (root.navigator && root.navigator.onLine === false) return {ok: false, why: 'offline'};
    const body = () => new Blob([String(text == null ? '' : text)], {type: 'text/plain'});
    const over = async (fid) => (await call(UP + '/' + encodeURIComponent(fid) + '?uploadType=media&fields=id,trashed', {method: 'PATCH', headers: {'Content-Type': 'text/plain; charset=utf-8'}, body: body()})).json();
    try {
      if (id && idOk(id) && id !== 'root') {
        try {
          const j = await over(id);
          if (j && j.id === id && !j.trashed) return {ok: true, id, how: 'update'};
        } catch (e) { if (!(e && e.code === 'drive' && / 40[34]$/.test(e.message))) throw e; }   // (gone, or not this app's any more: found / made again)
      }
      const dir = await folder('logs');
      const found = (await list(dir, false, name))[0];
      if (found && idOk(found.id)) { await over(found.id); return {ok: true, id: found.id, how: 'found'}; }
      const j = await upload(dir, name, body());
      return j && idOk(j.id) ? {ok: true, id: j.id, how: 'new'} : {ok: false, why: 'error'};
    } catch (e) {
      if (e && e.code === 'expired') return {ok: false, why: 'signed_out'};
      if ((root.navigator && root.navigator.onLine === false) || e instanceof TypeError) return {ok: false, why: 'offline'};
      return {ok: false, why: 'error'};
    }
  }
  core.userFolder = userFolder;
  core.archiveMarks = archiveMarks;
  core.putLog = putLog;

  // ---- play (K08): Range requests with the header -> the page's stream proxy -> the site player
  let lastStream = null;
  async function play(f, say) {
    say = say || (() => {});
    const size = Number(f.size) || 0, mime = mimeOf(f);
    const pl = await TN.provider('player').catch(() => null);
    if (!pl || !pl.open || !size) throw fail('no_player', t('gd_no_play'));      // R3: nothing is handed to another tab
    const tgp = await TN.provider('tgplay').catch(() => null);
    const title = f.name || 'Google Drive', resumeKey = 'gd:' + f.id;
    if (tgp && tgp.openSource) {
      try {
        const h = await tgp.openSource({size, mime, name: title, readPart: (i, part) => { const r = rangeOf(i, part, size); return r ? range(f.id, r[0], r[1]) : Promise.resolve(new Uint8Array(0)); }});
        if (lastStream && tgp.close) tgp.close(lastStream);
        lastStream = h.key;
        return pl.open({url: h.url, title, mime, resumeKey, release: title});
      } catch (e) { const c = (e && (e.code || e.message)) || ''; if (!/^TGPLAY_NO_SW/.test(String(c))) throw e; }
    }
    if (size > BLOB_MAX) throw fail('too_big', t('gd_too_big'));
    // no service worker: the whole file, in parts, into memory
    const parts = [], PART = 4 * 1024 * 1024;
    for (let i = 0; i * PART < size; i++) {
      const r = rangeOf(i, PART, size);
      parts.push(await range(f.id, r[0], r[1]));
      say(t('gd_loading', Math.round(Math.min(100, (r[1] + 1) * 100 / size))));
    }
    const url = URL.createObjectURL(new Blob(parts, {type: mime}));
    setTimeout(() => URL.revokeObjectURL(url), 6 * 3600 * 1000);
    say('');
    return pl.open({url, title, mime, resumeKey, release: title});
  }
  // a large file in one resumable upload, with progress
  async function uploadBig(parent, file, onPct) {
    const start = await call(UP + '?uploadType=resumable', {method: 'POST', headers: {'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': file.type || 'video/mp4'},
      body: JSON.stringify({name: file.name, parents: [parent]})});
    const session = start.headers.get('Location');
    if (!session || !/^https:\/\/www\.googleapis\.com\//.test(session)) return upload(parent, file.name, file);      // (the header is not readable here: one plain upload)
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('PUT', session);
      x.upload.onprogress = (e) => { if (e.lengthComputable && onPct) onPct(Math.round(e.loaded * 100 / e.total)); };
      x.onload = () => (x.status >= 200 && x.status < 300 ? resolve(true) : reject(fail('drive', 'Drive ' + x.status)));
      x.onerror = () => reject(fail('drive', 'network'));
      x.send(file);
    });
  }

  TN.registerProvider('gdrive', {kinds: ['service'], label: 'Google Drive', ready, signIn, signInHere, signOut, about, folder, list, search, upload, bytes, range, play, backupNow, syncNow, userFolder, archiveMarks});
  if (ready() || getRt()) setTimeout(announce, 0);   // 11.8.1: signed in already (the same-tab sign-in came back, a TV's refresh token): marks.js may retry

  // ------------------------------------------------------------ the page
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function copyLine(label, value) {
    const line = el('div', 'gd_line');
    const code = el('code', '', value); code.dir = 'ltr';
    const b = TN.button('btn ghost', t('gd_copy'), () => {
      const ok = () => { b.textContent = t('gd_copied'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(value).then(ok, () => {});
      else { const r = document.createRange(); r.selectNodeContents(code); const s = getSelection(); s.removeAllRanges(); s.addRange(r); try { if (document.execCommand('copy')) ok(); } catch (e) {} }
    });
    line.append(el('small', '', label), code, b);
    return line;
  }
  function style() {
    if (document.getElementById('gd_css')) return;
    const s = el('style'); s.id = 'gd_css';
    s.textContent = '.gd_line{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0}.gd_line small{flex:1 1 100%;color:var(--muted)}' +
      '.gd_line code{flex:1 1 240px;background:var(--panel2);padding:8px 10px;border-radius:8px;overflow-wrap:anywhere;user-select:all}' +
      '.gd_in{flex:1 1 260px;min-width:0;min-height:44px;background:var(--panel);color:var(--text);border:1px solid var(--muted);border-radius:10px;padding:9px 14px;font:inherit}' +
      '.gd_in:focus-visible{outline:3px solid var(--ring)}.gd_row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.gd_row b{flex:1 1 200px;overflow-wrap:anywhere}' +
      '.gd_ucode{font-size:40px;font-weight:700;letter-spacing:4px;margin:8px 0}.gd_qr{width:180px;height:180px;image-rendering:pixelated;display:block;margin:6px 0 10px}' +
      '.gd_h2{margin:22px 0 8px;font-size:18px}.gd_list{display:grid;gap:8px;max-width:820px}.gd_sw{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:10px 0}' +
      '.gd_sw>span{flex:1 1 240px}.gd_sw small{display:block;color:var(--muted)}.gd_sel{min-height:44px;background:var(--panel);color:var(--text);border:1px solid var(--muted);border-radius:10px;padding:6px 10px;font:inherit}';
    document.head.append(s);
  }
  async function pageDrive(arg, ctx) {
    style();
    TN.page('gdrive', t('m_gdrive'));
    const view = TN.view(), p = TN.params(arg);
    loadTok();                                       // (the sign-in in this tab came back with a fresh one)
    const box = el('div', 'panel settings'); view.append(box);
    box.append(el('p', '', t('gd_intro')));
    const msg = el('p', 'hint'); msg.setAttribute('role', 'status');
    const say = (s) => { msg.textContent = s || ''; };
    const err = (e) => say(e && e.code && e.code !== 'drive' ? e.message : t('gd_fail', (e && e.message) || e));

    // ---------------- not set up / signed out
    if (!ready() && getRt()) {                       // (the device flow's refresh token: a new hour without signing in)
      if (await fresh()) { if (ctx.current()) TN.route(); return; }
    }
    if (!ready()) {
      // 11.14.x: a TV / car profile or a device with no browser app gets the code sign-in first, as the main button;
      // where the app said there is no browser the browser buttons are not shown at all (they cannot work there)
      const cid = client(), nob = noBrowser(), tv = nativeTv() || nob, app = inApp();
      // the device flow (TV / no browser): the code, google.com/device and a QR
      const codeBox = el('div', 'gd_code');
      const codeBtn = TN.button(tv ? 'btn' : 'btn ghost', t('gd_code'), async () => {
        codeBtn.disabled = true; say(t('gd_wait')); codeBox.textContent = '';
        let stopped = false;
        const cancel = TN.button('btn ghost', t('gd_cancel'), () => { stopped = true; codeBox.textContent = ''; codeBtn.disabled = false; say(''); });
        try {
          await deviceSignIn((d) => {
            const big = el('p', 'gd_ucode', d.user); big.dir = 'ltr';
            const cv = el('canvas', 'gd_qr'); cv.setAttribute('aria-hidden', 'true');
            codeBox.append(el('p', '', t('gd_code_go', d.url)), big, el('p', 'hint', t('gd_code_qr')), cv, cancel);
            (root.qrcode ? Promise.resolve() : TN.loadScript(QR_LIB[0], QR_LIB[1])).then(() => { if (root.qrcode) drawQr(cv, d.url); }, () => cv.remove());
            say(t('gd_code_wait'));
          }, () => stopped || !ctx.current());
          if (ctx.current()) TN.route();
        } catch (e) {
          if (!ctx.current() || stopped) return;
          codeBox.textContent = ''; codeBtn.disabled = false; err(e);
        }
      });
      const codeLine = el('div', 'links'); codeLine.append(codeBtn);
      const tvHint = el('p', 'hint', t(nob ? 'gd_nobrowser' : 'gd_code_hint'));
      if (getHint() && !getRt()) box.append(el('p', 'hint', t('gd_again')));   // 23/12: signed in here before: the hour ran out
      if (tv) box.append(codeLine, tvHint, codeBox);
      // 23/12: the code button only where the code sign-in is set up (gdrive_tv.json, or the helper Worker's
      // /gdtv/status): it was shown everywhere, and only a press said that nothing was set up. Where it is the only way
      // in (no browser) the reason stays on the page instead; with no answer the button stays (a press explains).
      tvAvailable().then((st) => {
        if (st !== 'no' || !ctx.current() || codeBtn.disabled) return;
        if (tv && codeLine.parentNode) { codeLine.parentNode.replaceChild(el('p', 'hint', t('gd_tv_nocfg')), codeLine); tvHint.remove(); } else codeLine.remove();
      }, () => {});
      const setup = el('details', ''); setup.open = !cid && !tv;
      setup.append(el('summary', '', t('gd_setup')), el('p', 'hint', t('gd_noclient')), copyLine(t('gd_origin'), location.origin), copyLine(t('gd_redirect'), redirectUri()),
        steps(), el('p', 'hint', t('gd_mismatch')), el('p', 'hint', t('gd_same')));
      function steps() { const o = el('ol', 'hint'); for (const k of ['gd_s1', 'gd_s2', 'gd_s3', 'gd_s4']) o.append(el('li', '', t(k))); return o; }
      const con = el('a', 'btn ghost', t('gd_console')); con.href = 'https://console.cloud.google.com/apis/credentials'; con.target = '_blank'; con.rel = 'noopener noreferrer';
      const f = el('form', 'links');
      const inp = el('input', 'gd_in'); inp.value = String(S.get('gdrive_web_client', '') || ''); inp.dir = 'ltr'; inp.autocomplete = 'off'; inp.spellcheck = false;
      inp.placeholder = '1234567890-abc123.apps.googleusercontent.com'; inp.setAttribute('aria-label', t('gd_client'));
      const sb = el('button', 'btn' + (cid ? ' ghost' : ''), t('gd_save')); sb.type = 'submit';
      f.append(inp, sb);
      f.onsubmit = (e) => { e.preventDefault(); const v = inp.value.trim(); if (v && !clientOk(v)) return say(t('gd_bad_client')); S.set('gdrive_web_client', v); TN.route(); };
      const conLine = el('div', 'links'); conLine.append(con);
      setup.append(conLine, el('label', '', t('gd_client')), f);
      if (!nob) box.append(setup);                   // (the Web client set-up is of no use where no browser exists)
      if (cid && !nob) {
        const acts = el('div', 'links');
        const viaBrowser = () => {
          if (root.TeleNovaAndroid) say(t('gd_browser_wait'));   // the Android app hands Google's page to a browser app
          return signIn().then(() => TN.route(), (e) => { if (e && e.code === 'nobrowser') { if (ctx.current()) TN.route(); return; } err(e); });
        };
        acts.append(TN.button(tv ? 'btn ghost' : 'btn', t('gd_in'), viaBrowser));
        // the same-tab sign-in is a browser's (pop-ups blocked); inside the apps it is the same as the button above
        if (!app) acts.append(TN.button('btn ghost', t('gd_in_tab'), () => { try { signInHere(); } catch (e) { err(e); } }));
        box.append(acts);
      }
      if (!tv) box.append(codeLine, codeBox);
      box.append(msg);
      if (p.err) { const k = errKey(p.err === 'denied' ? 'access_denied' : p.err); say(k ? t(k) : t('gd_fail', String(p.err).slice(0, 60))); }   // 23/12: Google's reason in words
      return;
    }

    // ---------------- signed in
    const who = el('p', 'hint', ''); box.append(who);
    about().then((a) => { setHint(a.email); if (ctx.current()) who.textContent = t('gd_acc', a.name) + (a.limit ? ' · ' + t('gd_space', sizeText(a.usage), sizeText(a.limit)) : ''); }, () => {});
    const acts = el('div', 'links');
    const result = (o) => (root.TNResult ? Promise.resolve() : TN.loadScript('result.js')).then(() => { if (root.TNResult) root.TNResult(o); }, () => {});
    acts.append(TN.button('btn', t('gd_backup'), async () => { say(t('gd_wait')); try { await backupNow(); say(t('gd_done')); TN.route(); result({ok: true, op: 'drive_backup', where: 'Google Drive > BN Stream > Backups'}); }
      catch (e) { err(e); result({ok: false, op: 'drive_backup', error: e}); } }),
      TN.button('btn ghost', t('gd_sync'), async () => { say(t('gd_wait')); try { const n = await syncNow(); say(t('gd_synced', n[0], n[1])); } catch (e) { err(e); } }),
      TN.button('btn ghost', t('gd_out'), () => { signOut(); TN.route(); }));
    box.append(acts, el('p', 'hint', t('gd_sync_hint')));
    // keep N and the weekly backup
    const keepLine = el('label', 'gd_sw'); const sel = el('select', 'gd_sel');
    for (let i = 1; i <= 20; i++) { const o = el('option', '', String(i)); o.value = String(i); if (i === keepN()) o.selected = true; sel.append(o); }
    sel.onchange = () => S.set('gdrive_keep', Number(sel.value) || 5);
    keepLine.append(el('span', '', t('gd_keep')), sel);
    const autoLine = el('div', 'gd_sw');
    const autoTxt = el('span', '', t('gd_auto')); autoTxt.append(el('small', '', t('gd_auto_hint')));
    const autoBtn = el('button', 'btn'); autoBtn.type = 'button'; autoBtn.setAttribute('role', 'switch');
    const paintAuto = () => { const on = S.get('gdrive_auto', false) === true; autoBtn.className = 'btn' + (on ? '' : ' ghost'); autoBtn.textContent = t(on ? 'gd_on' : 'gd_off'); autoBtn.setAttribute('aria-checked', String(on)); autoBtn.setAttribute('aria-label', t('gd_auto')); };
    autoBtn.onclick = () => { S.set('gdrive_auto', S.get('gdrive_auto', false) !== true); paintAuto(); };
    paintAuto();
    autoLine.append(autoTxt, autoBtn);
    box.append(keepLine, autoLine, msg);
    if (S.get('gdrive_auto', false) === true && Date.now() - (Number(TN.get('gdrive_last', 0)) || 0) > WEEK) backupNow().then(() => { if (ctx.current()) say(t('gd_done')); }, () => {});

    try {
      // ---------------- the folder being browsed (K08)
      const rootId = await folder('');
      if (!ctx.current()) return;
      const here = p.f && idOk(p.f) && p.f !== 'root' ? p.f : rootId;
      view.append(el('h2', 'gd_h2', here === rootId ? t('gd_files') : (p.n || t('gd_files'))));
      const tools = el('div', 'links');
      if (here !== rootId) tools.append(Object.assign(el('a', 'btn ghost', '↑ ' + t('gd_up')), {href: '#/gdrive'}));
      const pick = el('input'); pick.type = 'file'; pick.accept = 'video/*,.mkv,.mp4,.webm,.mov,.avi'; pick.hidden = true;
      tools.append(TN.button('btn ghost', t('gd_upload'), () => pick.click()), pick);
      pick.onchange = async () => {
        const f = pick.files && pick.files[0]; pick.value = '';
        if (!f) return;
        say(t('gd_uploading', 0));
        try { await uploadBig(here, f, (pct) => say(t('gd_uploading', pct))); say(t('gd_done')); TN.route(); } catch (e) { err(e); }
      };
      view.append(tools);
      const fl = el('div', 'gd_list'); view.append(fl);
      const sk = TN.skeleton(3);
      const files = await list(here);
      if (!ctx.current()) return;
      if (sk.isConnected) sk.remove();
      const dirs = files.filter((x) => x.mimeType === FOLDER), vids = files.filter((x) => x.mimeType !== FOLDER && isVideo(x));
      const rest = files.filter((x) => x.mimeType !== FOLDER && !isVideo(x) && !(here === rootId && /\.zip$/i.test(x.name)));
      if (!dirs.length && !vids.length && !rest.length) fl.append(el('p', 'hint', t('gd_none')));
      for (const d of dirs) {
        const a = el('a', 'panel gd_row'); a.href = TN.link('gdrive', {f: d.id, n: d.name}); a.style.textDecoration = 'none'; a.style.color = 'inherit';
        const nm = el('b', '', '📁 ' + d.name); nm.dir = 'auto';
        a.append(nm); fl.append(a);
      }
      for (const v of vids) {
        const r = el('div', 'panel gd_row');
        const nm = el('b', '', v.name); nm.dir = 'auto';
        const playBtn = TN.button('btn', '▶ ' + t('gd_play'), async () => {
          say(t('gd_wait'));
          try { await play(v, say); say(''); } catch (e) {
            err(e);
            if (e && e.code === 'too_big' && v.webViewLink) { const a = copyBtn('btn', v.webViewLink); msg.append(' ', a); a.focus(); }
          }
        });
        r.append(nm, el('span', 'hint', [sizeText(v.size), (v.modifiedTime || '').slice(0, 10)].filter(Boolean).join(' · ')), playBtn);
        if (v.webViewLink) r.append(copyBtn('btn ghost', v.webViewLink));
        fl.append(r);
      }
      for (const x of rest) {
        const r = el('div', 'panel gd_row');
        const nm = el('b', '', x.name); nm.dir = 'auto';
        r.append(nm, el('span', 'hint', sizeText(x.size)));
        if (x.webViewLink) r.append(copyBtn('btn ghost', x.webViewLink));
        fl.append(r);
      }
      if (here === rootId && !vids.length) view.append(el('p', 'hint', t('gd_only_own')));

      // ---------------- backups (K06)
      if (here === rootId) {
        view.append(el('h2', 'gd_h2', t('gd_backups')));
        const bl = el('div', 'gd_list'); view.append(bl);
        const backs = (await list(await folder('Backups'))).filter((x) => /\.zip$/i.test(x.name));
        if (!ctx.current()) return;
        if (!backs.length) bl.append(el('p', 'hint', t('gd_none')));
        for (const b of backs.slice(0, 30)) {
          const r = el('div', 'panel gd_row');
          const nm = el('b', '', b.name); nm.dir = 'ltr';
          r.append(nm, el('span', 'hint', [(b.modifiedTime || '').slice(0, 16).replace('T', ' '), sizeText(b.size)].filter(Boolean).join(' · ')), TN.button('btn ghost', t('gd_restore'), async () => {
            say(t('gd_wait'));
            try { await TN.load('backup'); say(await root.TNBackup.restoreBytes(await bytes(b.id), false)); } catch (e) { err(e); }
            msg.scrollIntoView && msg.scrollIntoView({block: 'center'});
          }));
          bl.append(r);
        }
      }
    } catch (e) {
      if (!ctx.current()) return;
      if (e && e.code === 'expired') return TN.route();
      err(e);
    }
  }
  TN.registerPage('gdrive', pageDrive);
})(typeof self !== 'undefined' ? self : globalThis);
