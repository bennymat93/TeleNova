'use strict';
// The Telegram side of BN Stream Web: login, the account's shared document in "Saved Messages", and the sync loop.
// Loaded by app.js only when the viewer chooses to connect (or was connected before); everything else in the app
// works without it. The sign-in screen is tglogin.js (page #/tglogin); other modules get the signed-in client from
// TG.client() (WP-1 interface, see MODULES.md). The browser signs in as its own device: Kodi's session is never used.
// The phone-number login is tested with a mocked client (src/qa/web/t_tglogin.js); a real sign-in needs a real account
// (see README.md, "How to test").
//
// Libraries, fetched here on first use:
//   vendor/gramjs-2.26.21-c69-nlb2.min.js  GramJS, the MTProto client (window.GramJS) - our own bundle, see src/qa/web/build_gramjs.py
//   vendor/fflate-0.8.2.umd.js + sealed.js  the build's sealed file format (zlib, zip, PBKDF2 / HMAC through WebCrypto)
//   qrcode-generator 1.4.4 (CDN)  draws the login QR code on a canvas (only for a QR sign-in)
// 6.5.1: the lifecycle (connect, resume, the supervisor, the QR loop, timeouts) is tested in src/qa/web/t_tglogin.js.
// A pending sign-in the viewer asked to keep is also in localStorage under tn_tg_pending (outside the bn_* keys).
// What is kept in this browser (localStorage, keys bn_*):
//   tg_api      {id, hash} - typed by the viewer or taken from the build's pairing link (#pair=<id>.<hash>)
//   tg_session  the GramJS session string - ONLY when the viewer ticked "keep me connected" under the warning
//   sync_meta   the mark of the document last seen, a hash of the local lists
//   synced      the few settings a browser may read from the document (TMDb key, metadata language)
// In sessionStorage (this tab only, gone when the tab closes):
//   bn_tg_pending  a phone login that waits for its code: {phone, hash, where, session, keep} - the session is NOT signed
//                  in; kept at most 10 minutes so that Cancel / "another number" / a reload do not ask Telegram for a new
//                  code (every new request cancels the previous code). Removed on success, expiry and logout.
//   bn_tg_flood    until when Telegram asked not to request codes (a time, nothing else)
// Nothing here is ever written to the console, put into an address, or shown: errors show Telegram's error CODE only.
(function (root) {
  // 6.5.1: fflate is a copy of ours (web/vendor, the same bytes as the pinned CDN file: the hash is unchanged), so
  // connecting no longer depends on jsDelivr; the QR drawing library stays on the CDN and is fetched only for a QR.
  const LIBS = {
    // 11.8.0: -nlb = the same bundle without its one look-behind regex, which stopped the whole file on iOS 15 - 16.3
    GramJS: ['vendor/gramjs-2.26.21-c69-nlb2.min.js', 'sha384-0zThPoRy/tero77sP77YXyKfvS1AqqYE39jRHFMICYHFClvQZGkEtr4W8QTwwVpK'],
    fflate: ['vendor/fflate-0.8.2.umd.js', 'sha384-DT0Ls0mO7JmjTnT+oBuMhEJzYJO1zUqzuuMXNdnOmOQRIpN2BgSjvBV/j50NngIT'],
    Sealed: ['sealed.js', 'sha384-3QiOYAjKOjUimzokSr13TVO6o8T7mwjpx2sVoXcfFSLnX+slMlEH14GsyFCW1hgC'],
    qrcode: ['https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js', 'sha384-8FWZA6BGMXhsfO+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE/NIAkl9z2k'],
  };
  // 6.5.1 timeouts (ms): every Telegram step ends in a definite state - connected, or a clear error with a retry
  const T_CONNECT = 20000, T_RECONNECT = 15000, T_STATE = 8000, T_STATE2 = 12000, T_RESUME = 30000, T_ME = 15000,
        T_STEP = 30000, T_CYCLE = 90000, T_LIB = 25000, GRACE = 4000, FRESH = 30000;
  const PERIOD = 45000, DEBOUNCE = 3000, MAX_DOC = 16 * 1024 * 1024;
  let A = null;                                  // what app.js hands over: SD, WS, store, get, put, drop, X, fmt, esc, button, loadScript, onSynced, onSettings
  let client = null, me = null, key = '';
  let state = 'off';                             // off | connecting | login | on | other_tab | offline
  let info = {sync: '', last: 0, error: '', busy: false, kept: false, note: ''};
  let memSession = '';                           // a login the viewer did not ask to keep: this tab only
  let panelEl = null, loginUi = null, cancelLogin = null, releaseLock = null;
  let timer = null, debounce = null, running = false, again = false, wired = false, loginGen = 0;
  let listeners = [];                            // TG.on(fn): fn(state) after every change of state or login step

  const G = () => root.GramJS;
  const BUILTIN_HELPER = 'https://telenova-helper.hmi-analyzer.workers.dev';
  const creds = () => { const c = A.get('tg_api', null); return c && /^\d{3,12}$/.test(String(c.id)) && /^[0-9a-f]{32}$/.test(String(c.hash)) ? c : null; };
  const savedSession = () => memSession || String(A.get('tg_session', '') || '');
  // a phone login that waits for its code, and the time Telegram asked to wait (see the header): this tab's
  // sessionStorage only. Called when a sign-in succeeds and when the login is wiped; storage that refuses must
  // never break a sign-in. (Both were called but not defined: every sign-in failed at its last step.)
  // 5.3: a phone sign-in that waits for its code survives a reload / the app going to the background: the number,
  // Telegram's code hash and the connection it was asked on are kept for this tab, 10 minutes at most (as the header
  // says). The code can then be typed without asking Telegram for a new one - every new request cancels the old code.
  // 6.5.1: when the viewer asked to stay connected, the pending sign-in (phone or QR) is also kept in localStorage
  // under tn_tg_pending - outside the app's bn_* keys, so the backup and the sync never see it - and so survives the
  // app being killed while the viewer reads the code in Telegram / SMS. Same 10-minute limit; removed from both.
  const PEND_S = 'bn_tg_pending', PEND_L = 'tn_tg_pending';
  const stores = () => [[() => root.sessionStorage, PEND_S], [() => root.localStorage, PEND_L]];
  const pendOk = (p) => !!(p && typeof p.session === 'string' && p.session && (p.how === 'qr' || (p.phone && p.hash)) && Date.now() - p.t < 600000);
  function setPending(p) {
    const rec = JSON.stringify(Object.assign({t: Date.now()}, p));
    try { root.sessionStorage.setItem(PEND_S, rec); } catch (e) { /* no storage */ }
    if (p && p.keep) { try { root.localStorage.setItem(PEND_L, rec); } catch (e) { /* no storage */ } }
  }
  function getPending() {
    for (const [S, k] of stores()) {
      try {
        const p = JSON.parse(S().getItem(k) || 'null');
        if (pendOk(p)) return p;
        if (p) S().removeItem(k);
      } catch (e) { /* no storage */ }
    }
    return null;
  }
  function dropPending() { for (const [S, k] of stores()) { try { S().removeItem(k); } catch (e) { /* no storage */ } } }
  function setFlood(until) {
    try { if (until) sessionStorage.setItem('bn_tg_flood', String(Number(until) || 0)); else sessionStorage.removeItem('bn_tg_flood'); } catch (e) { /* no storage */ }
  }
  // 11.10.0: the stored wait was never written nor read: a code was asked again during Telegram's FLOOD_WAIT (which
  // makes the block longer), also after a reload. Seconds left of it, 0 when none (tgauth.LoginState.flood_left)
  function floodWaitLeft() {
    try { const u = Number(sessionStorage.getItem('bn_tg_flood')) || 0; return u > Date.now() ? Math.ceil((u - Date.now()) / 1000) : 0; } catch (e) { return 0; }
  }
  function set(s, patch) { state = s; Object.assign(info, patch || {}); draw(); }

  // a promise that settles within ms: else it rejects with Error(code)
  function withTimeout(p, ms, code) {
    let t = null;
    return Promise.race([Promise.resolve(p).finally(() => clearTimeout(t)),
                         new Promise((res, rej) => { t = setTimeout(() => rej(new Error(code || 'TG_TIMEOUT')), ms); })]);
  }
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  // 6.5.1: only what a step needs: connecting = GramJS + sealed.js; the sync adds fflate; the QR code adds qrcode
  async function need(names) {
    for (const n of names) if (!root[n]) await withTimeout(A.loadScript(LIBS[n][0], LIBS[n][1]), T_LIB, 'offline');
    for (const n of names) if (!root[n]) throw new Error('offline');
  }
  const libsCore = () => need(['GramJS', 'Sealed']);
  const libsSync = () => need(['fflate']);
  const libsQr = () => need(['qrcode']);
  const libs = () => need(['GramJS', 'fflate', 'Sealed', 'qrcode']);
  // 6.5.1: the iOS / Mac offline copy (http://127.0.0.1): another origin with its own storage and no service worker -
  // a sign-in there would be lost when the live site is back, so Telegram is not offered there
  const localCopy = () => { try { return root.location.protocol === 'http:' && root.location.hostname === '127.0.0.1'; } catch (e) { return false; } };
  // what the viewer may see of an error: a text of ours, or Telegram's error code (PHONE_CODE_INVALID ...) - never anything else
  // the texts this file adds to the app's (he / en / ru, the same keys in each)
  const TEXTS = {
    he: {
      tge_flood_for: 'טלגרם מבקש להמתין %s לפני ניסיון נוסף. אל תבקשו קוד שוב עד אז - כל בקשה מאריכה את החסימה. כניסה בקוד QR עדיין אפשרית.',
      tge_flood_day: 'טלגרם חסם בקשות קוד למספר הזה לכמה שעות (יותר מדי בקשות). המתינו ואל תבקשו שוב. כניסה בקוד QR עדיין אפשרית.',
      tge_no_more_ways: 'טלגרם לא מציע דרך אחרת לשלוח את הקוד. הקוד נמצא באפליקציית טלגרם, בצ\'אט בשם "Telegram".',
      tge_too_early: 'אפשר לבקש משלוח נוסף בעוד %s.',
      tge_restart: 'טלגרם איפס את תהליך הכניסה. נסו שוב.',
      tge_w_sec: '%s שניות', tge_w_sec1: 'שנייה אחת', tge_w_min: '%s דקות', tge_w_hour: 'כ-%s שעות', tge_w_days: 'כ-%s ימים',
      tgx_relogin: 'החיבור לטלגרם נכשל כמה פעמים ברצף. הכניסה השמורה לא נמחקה - אם זה נמשך, התחברו מחדש.',
      tgx_local: 'זה העותק הלא-מקוון של האפליקציה. טלגרם עובד רק מול האתר החי - חזרו לרשת ומשכו לרענון.',
      tge_clock: 'השעון במכשיר לא נכון (הפרש של %s). תקנו את התאריך והשעה בהגדרות המכשיר (או הפעילו "תאריך ושעה אוטומטיים") ונסו שוב.',
      tge_old: 'הדפדפן במכשיר ישן מדי לטלגרם (חסר: %s). עדכנו את Android System WebView ואת Google Chrome ב-Google Play, או השתמשו בטלפון.',
      tge_blocked: 'החיבור לטלגרם חסום ברשת הזו (האתר עצמו נטען, אבל שרתי טלגרם לא נענים). נסו רשת אחרת, ספק DNS אחר (למשל 1.1.1.1), או נקודה חמה מהטלפון.',
      tge_noconn: 'אין חיבור לאינטרנט (או שהשעון במכשיר לא נכון). בדקו את הרשת ואת התאריך והשעה ונסו שוב.',
      e_phone_tg: 'טלגרם לא מכיר את המספר הזה. בדקו שהוא מספר אמיתי שרשום בטלגרם (למשל ‪+972 52 123 4567‬).',
      e_phone_empty: 'לא הוקלד מספר טלפון. הקלידו את המספר שלכם בשדה (המספר האפור בשדה הוא רק דוגמה).',
      e_phone_chars: 'במספר יש תווים שאינם ספרות. הקלידו ספרות בלבד, למשל 052-1234567.',
      e_phone_short: 'המספר קצר מדי. הקלידו את כל הספרות כולל קידומת, למשל 052-1234567.',
      e_phone_long: 'המספר ארוך מדי: יש בו ספרות מיותרות. בדקו אותו, למשל 052-1234567 או ‪+972 52 123 4567‬.',
      e_phone_example: 'זה המספר לדוגמה. הקלידו את מספר הטלפון שלכם.',
    },
    en: {
      tge_flood_for: 'Telegram asks you to wait %s before another attempt. Do not ask for a code again until then - every request makes the block longer. Signing in with the QR code still works.',
      tge_flood_day: 'Telegram blocked code requests for this number for some hours (too many requests). Wait and do not ask again. Signing in with the QR code still works.',
      tge_no_more_ways: 'Telegram offers no other way to send the code. The code is in the Telegram app, in the chat named "Telegram".',
      tge_too_early: 'Another delivery can be asked for in %s.',
      tge_restart: 'Telegram restarted the sign-in. Try again.',
      tge_w_sec: '%s seconds', tge_w_sec1: '1 second', tge_w_min: '%s minutes', tge_w_hour: 'about %s hours', tge_w_days: 'about %s days',
      tgx_relogin: 'Connecting to Telegram failed several times in a row. The saved sign-in was kept - if this continues, sign in again.',
      tgx_local: 'This is the offline copy of the app. Telegram works only with the live site - get back online and pull to refresh.',
      tge_clock: 'The clock on this device is wrong (off by %s). Fix the date and time in the device settings (or turn on automatic date and time) and try again.',
      tge_old: 'The browser on this device is too old for Telegram (missing: %s). Update Android System WebView and Google Chrome in Google Play, or use a phone.',
      tge_blocked: 'Telegram is blocked on this network (the site itself loads, but the servers of Telegram do not answer). Try another network, another DNS (for example 1.1.1.1), or a hotspot from your phone.',
      tge_noconn: 'No internet connection (or the clock on the device is wrong). Check the network and the date and time, then try again.',
      e_phone_tg: 'Telegram does not know this number. Check that it is a real number registered on Telegram (for example +972 52 123 4567).',
      e_phone_empty: 'No phone number was typed. Type your number in the box (the grey number in the box is only an example).',
      e_phone_chars: 'The number has characters that are not digits. Type digits only, for example 052-1234567.',
      e_phone_short: 'The number is too short. Type all the digits including the area code, for example 052-1234567.',
      e_phone_long: 'The number is too long: it has extra digits. Check it, for example 052-1234567 or +972 52 123 4567.',
      e_phone_example: 'This is the example number. Type your own phone number.',
    },
    ru: {
      tge_flood_for: 'Telegram просит подождать %s перед новой попыткой. Не запрашивайте код до этого - каждый запрос продлевает блокировку. Вход по QR-коду по-прежнему работает.',
      tge_flood_day: 'Telegram на несколько часов заблокировал запросы кода для этого номера (слишком много запросов). Подождите и не запрашивайте снова. Вход по QR-коду по-прежнему работает.',
      tge_no_more_ways: 'Telegram не предлагает другого способа отправить код. Код находится в приложении Telegram, в чате «Telegram».',
      tge_too_early: 'Запросить другую доставку можно через %s.',
      tge_restart: 'Telegram перезапустил вход. Попробуйте ещё раз.',
      tge_w_sec: '%s сек.', tge_w_sec1: '1 секунду', tge_w_min: '%s мин.', tge_w_hour: 'около %s ч.', tge_w_days: 'около %s дн.',
      tgx_relogin: 'Подключение к Telegram несколько раз подряд не удалось. Сохранённый вход не удалён - если так продолжится, войдите снова.',
      tgx_local: 'Это офлайн-копия приложения. Telegram работает только с сайтом онлайн - подключитесь к сети и потяните вниз для обновления.',
      tge_clock: 'Часы на устройстве неверны (расхождение %s). Исправьте дату и время в настройках устройства (или включите автоматическую настройку) и повторите.',
      tge_old: 'Браузер на устройстве слишком старый для Telegram (не хватает: %s). Обновите Android System WebView и Google Chrome в Google Play или используйте телефон.',
      tge_blocked: 'Telegram заблокирован в этой сети (сам сайт открывается, но серверы Telegram не отвечают). Попробуйте другую сеть, другой DNS (например 1.1.1.1) или точку доступа с телефона.',
      tge_noconn: 'Нет подключения к интернету (или часы на устройстве неверны). Проверьте сеть, дату и время и повторите.',
      e_phone_tg: 'Telegram не знает этот номер. Проверьте, что он настоящий и зарегистрирован в Telegram (например +972 52 123 4567).',
      e_phone_empty: 'Номер телефона не введён. Введите свой номер в поле (серый номер в поле - только пример).',
      e_phone_chars: 'В номере есть символы, не являющиеся цифрами. Вводите только цифры, например 052-1234567.',
      e_phone_short: 'Номер слишком короткий. Введите все цифры с кодом, например 052-1234567.',
      e_phone_long: 'Номер слишком длинный: в нём лишние цифры. Проверьте его, например 052-1234567 или +972 52 123 4567.',
      e_phone_example: 'Это номер для примера. Введите свой номер телефона.',
    },
  };
  let textsIn = false;
  function tx(k, a) {
    const N = root.TN;
    if (N && N.t) {
      if (!textsIn && N.i18n && N.i18n.add) { N.i18n.add(TEXTS); textsIn = true; }
      return a == null ? N.t(k) : N.t(k, a);
    }
    return a == null ? k : k + ':' + a;          // (no page around: the tests)
  }
  // 45 -> '45 seconds', 90 -> '2 minutes', 7300 -> 'about 2 hours' (tgauth.wait_text)
  function waitText(seconds) {
    const s = Math.max(1, Math.floor(Number(seconds) || 0));
    if (s === 1) return tx('tge_w_sec1');   // 9.4.4: not '1 seconds'
    if (s < 90) return tx('tge_w_sec', String(s));
    if (s < 5400) return tx('tge_w_min', String(Math.floor((s + 59) / 60)));
    if (s < 172800) return tx('tge_w_hour', String(Math.floor((s + 1800) / 3600)));
    return tx('tge_w_days', String(Math.round(s / 86400)));
  }
  // ---------------------------------------------------------------- 10.0.5: why Telegram cannot be reached
  // The browser reaches Telegram over a WebSocket (wss://<dc>.web.telegram.org/apiws, port 443). On an old Android TV it
  // fails for a few plain reasons: a WebView without BigInt / WebSocket, a clock that is years off (TLS certificates are
  // refused), a network that blocks Telegram while the site itself loads. diagnose() tells which one, in data; the page
  // (tglogin.js "בדיקת חיבור") and say() turn it into a sentence. The helper Worker has no MTProto relay (it only hands
  // out the API details, /tgapp), so there is no relay to fall back to: the other DCs are the only alternative route.
  const DCS = {1: {id: 1, host: 'pluto.web.telegram.org'}, 2: {id: 2, host: 'venus.web.telegram.org'}, 3: {id: 3, host: 'aurora.web.telegram.org'},
               4: {id: 4, host: 'vesta.web.telegram.org'}, 5: {id: 5, host: 'flora.web.telegram.org'}};
  // CLOCK_FLOOR: a date before this code was written cannot be right (a TV image that boots with its factory date); with such
  // a clock the site's own HTTPS fails too, so no server is needed to know
  const DEFAULT_DC = 4, CLOCK_OFF = 5 * 60 * 1000, CLOCK_FLOOR = Date.UTC(2026, 11, 11);
  let lastReason = null;
  // what the browser lacks for the Telegram transport (names), [] when nothing
  function missingCaps(g) {
    g = g || root;
    const miss = [], has = (f) => { try { return !!f(); } catch (e) { return false; } };
    if (!has(() => typeof g.WebSocket === 'function')) miss.push('WebSocket');
    if (!has(() => typeof g.BigInt === 'function')) miss.push('BigInt');
    if (!has(() => g.crypto && typeof g.crypto.getRandomValues === 'function')) miss.push('crypto');
    if (!has(() => typeof g.TextDecoder === 'function' && typeof g.TextEncoder === 'function')) miss.push('TextDecoder');
    if (!has(() => typeof g.Promise === 'function' && typeof g.Promise.prototype.finally === 'function')) miss.push('Promise.finally');
    return miss;
  }
  // this device's clock minus the server's, in ms (null when it cannot be read): the Date header of our own site
  async function clockSkew(ms) {
    try {
      const ctl = typeof root.AbortController === 'function' ? new root.AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), ms || 4000) : null;
      const t0 = Date.now();
      const r = await root.fetch(String(root.location.href).split('#')[0].split('?')[0] + '?tnclk=' + t0, {method: 'HEAD', cache: 'no-store', signal: ctl ? ctl.signal : undefined});
      if (timer) clearTimeout(timer);
      const t1 = Date.now(), d = Date.parse(r.headers.get('date') || '');
      if (!isFinite(d)) return {skew: null, reached: true};
      return {skew: (t0 + t1) / 2 - d, reached: true};            // (the answer's second is whole: +-1 s does not matter here)
    } catch (e) { return {skew: null, reached: false}; }
  }
  // one WebSocket to one DC: opens within ms or not
  function probeDc(dc, ms) {
    return new Promise((res) => {
      const t0 = Date.now(), d = DCS[dc];
      let ws = null, done = false, timer = null;
      const fin = (ok, why) => { if (done) return; done = true; clearTimeout(timer); try { if (ws) { ws.onopen = ws.onerror = ws.onclose = null; ws.close(); } } catch (e) { /* gone */ } res({dc, host: d.host, ok, ms: Date.now() - t0, why}); };
      try { ws = new root.WebSocket('wss://' + d.host + '/apiws', 'binary'); } catch (e) { return fin(false, 'ctor'); }
      ws.onopen = () => fin(true, '');
      ws.onerror = () => fin(false, 'error');
      ws.onclose = () => fin(false, 'closed');
      timer = setTimeout(() => fin(false, 'timeout'), ms);
    });
  }
  // {reason: null | {why: 'old'|'clock'|'offline'|'blocked', ...}, checks: [{k, ok, info}], reachable: [dc ids, fastest first]}
  async function diagnose(opt) {
    opt = opt || {};
    const ms = opt.ms || 5000, checks = [], out = {reason: null, checks, reachable: [], dcs: []};
    const miss = missingCaps(opt.g);
    checks.push({k: 'browser', ok: !miss.length, info: miss.join(', ')});
    const [clk, dcs] = await Promise.all([clockSkew(ms), miss.includes('WebSocket') ? Promise.resolve([]) : Promise.all([1, 2, 3, 4, 5].map((n) => probeDc(n, ms)))]);
    out.dcs = dcs;
    out.reachable = dcs.filter((x) => x.ok).sort((a, b) => a.ms - b.ms).map((x) => x.dc);
    const early = Date.now() < CLOCK_FLOOR;
    if (early && clk.skew == null) clk.skew = Date.now() - CLOCK_FLOOR;
    const bad = early || (clk.skew != null && Math.abs(clk.skew) > CLOCK_OFF);
    checks.push({k: 'clock', ok: !bad, info: clk.skew == null ? '' : String(Math.round(clk.skew / 1000)), skew: clk.skew});
    const netOk = clk.reached || out.reachable.length > 0;
    checks.push({k: 'net', ok: netOk && (root.navigator || {}).onLine !== false, info: ''});
    checks.push({k: 'tg', ok: out.reachable.length > 0, info: out.reachable.join(',')});
    if (miss.length) out.reason = {why: 'old', missing: miss};
    else if (bad) out.reason = {why: 'clock', skew: clk.skew};
    else if (!netOk || (root.navigator || {}).onLine === false) out.reason = {why: 'offline'};
    else if (!out.reachable.length) out.reason = {why: 'blocked'};
    return out;
  }
  function reasonText(r) {
    if (!r) return '';
    if (r.why === 'old') return tx('tge_old', (r.missing || []).join(', '));
    if (r.why === 'clock') return tx('tge_clock', waitText(Math.abs(r.skew) / 1000));
    if (r.why === 'offline') return tx('tge_noconn');
    if (r.why === 'blocked') return tx('tge_blocked');
    return '';
  }
  function say(e) {
    const code = e && typeof e.errorMessage === 'string' && /^[A-Z0-9_]{3,60}$/.test(e.errorMessage) ? e.errorMessage : '';
    if (e && e.seconds && /FLOOD/.test(code)) return tx('tge_flood_for', waitText(e.seconds));
    if (/^(PHONE_NUMBER_FLOOD|PHONE_PASSWORD_FLOOD)$/.test(code)) return tx('tge_flood_day');
    if (code === 'SEND_CODE_UNAVAILABLE') return tx('tge_no_more_ways');
    if (code === 'AUTH_RESTART') return tx('tge_restart');
    if (/^PHONE_CODE_(INVALID|EMPTY)$/.test(code)) return A.X('e_code');
    if (code === 'PHONE_CODE_EXPIRED') return A.X('e_code_expired');
    if (code === 'PASSWORD_HASH_INVALID') return A.X('e_pass');
    if (/^PHONE_NUMBER_(INVALID|BANNED)$/.test(code)) return tx('e_phone_tg');
    if (code === 'PHONE_NUMBER_UNOCCUPIED') return A.X('e_signup');
    if (/^API_ID_(INVALID|PUBLISHED_FLOOD)$/.test(code)) return A.X('e_api');
    if (dead(e)) return A.X('e_session');
    if (code) return A.fmt('e_generic', code);
    // a failed connection says WHY when it is known (clock, old browser, blocked network) - never a vague "no connection"
    const why = (e && e.tnReason) || (/TG_CONNECT_FAILED|TG_TIMEOUT|TG_OFFLINE/.test(String((e && e.message) || '')) ? lastReason : null);
    if (why) return reasonText(why);
    return root.navigator.onLine === false ? A.X('tg_offline') : A.X('e_net');
  }
  const dead = (e) => !!(e && typeof e.errorMessage === 'string' && /^(AUTH_KEY_UNREGISTERED|AUTH_KEY_INVALID|SESSION_REVOKED|SESSION_EXPIRED|USER_DEACTIVATED|USER_DEACTIVATED_BAN|AUTH_KEY_DUPLICATED)$/.test(e.errorMessage));

  // ---------------------------------------------------------------- the client
  // one tab of a browser holds the Telegram connection (two connections on one session disturb each other)
  function lock() {
    if (releaseLock) return Promise.resolve(true);
    if (!root.navigator.locks) { releaseLock = () => {}; return Promise.resolve(true); }
    return new Promise((got) => {
      root.navigator.locks.request('bn-tg', {ifAvailable: true}, (l) => {
        if (!l) { got(false); return undefined; }
        got(true);
        return new Promise((free) => { releaseLock = free; });
      }).catch(() => got(false));
    });
  }
  function unlock() { if (releaseLock) { releaseLock(); releaseLock = null; } }

  // ---------------------------------------------------------------- 7.0.2 (design_harmony 1B): one flood value, one line
  // floodAll: until when (ms) Telegram asked this account to wait (FLOOD_WAIT_n on any request). Set by the invoke
  // wrapper below and by TG.noteFlood(seconds) (tgplay's part reads); read by everyone as TG.flood().
  // 7.0.2 fix: Telegram's flood is per method. floodPlay is fed only by part reads (upload.getFile, TG.noteFlood from
  // tgplay) and is what TG.flood() gives the stream; a search / sync / sign-in flood only holds the background line.
  let floodAll = 0, floodPlay = 0;
  const FLOOD_CAP = 3600;                        // a longer answer is still at most an hour here
  function noteFlood(sec, notPlay) {
    const n = Math.min(Math.max(0, Number(sec) || 0), FLOOD_CAP);
    if (n > 0) {
      floodAll = Math.max(floodAll, Date.now() + n * 1000);
      if (!notPlay) floodPlay = Math.max(floodPlay, Date.now() + n * 1000);
    }
    return floodAll;
  }
  const isPartRead = (req) => /^upload\.Get(Cdn)?File$/i.test(String((req && req.className) || ''));
  const isAuthReq = (req) => /^auth\./i.test(String((req && req.className) || ''));   // 11.10.0
  const floodLeft = () => Math.max(0, floodAll - Date.now());
  function floodOf(e) {
    const m = e && /FLOOD_(?:PREMIUM_)?WAIT_?(\d+)?/.exec(String(e.errorMessage || e.message || ''));
    if (!m) return 0;
    return Number(e.seconds) || Number(m[1]) || 0;
  }
  // every request of a client goes through here: a FLOOD that reaches the code sets the shared value
  function wrapInvoke(cl) {
    if (!cl || cl.__tnWrapped || typeof cl.invoke !== 'function') return cl;
    const raw = cl.invoke.bind(cl);
    // 7.0.3 (harmony 1B): floodSleepThreshold is 0, so GramJS never sleeps inside a call (holding a slot): every FLOOD
    // reaches here at once and fails fast; only the play class waits it out - tgplay for its part reads, and TG.line
    // 'play' before it takes its slot
    // 11.10.0: a sign-in request's flood (auth.SendCode ... : per phone number, up to an hour) is not the account's
    // request rate: it held every link test / source check after a QR sign-in for that hour. It gates code requests only.
    cl.invoke = (req, ...rest) => raw(req, ...rest).catch((e) => { const sec = floodOf(e); if (sec && !isAuthReq(req)) noteFlood(sec, !isPartRead(req)); throw e; });
    cl.__tnWrapped = true;
    return cl;
  }
  // TG.line(fn, {cls}): who may talk to Telegram now. cls 'play' (a stream's parts; tgplay keeps its own PARALLEL
  // limit and waits floods out itself) always runs at once. 'probe' | 'search' | 'sync': at most LINE_BG at a time,
  // 1 while a play request runs, none while a stream waits; during a flood they fail fast with Error code 'FLOOD'
  // (e.seconds = what is left) instead of sleeping inside a slot.
  const LINE_BG = 2, PLAY_WAIT_MAX = 10;
  const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
  const floodPlayLeft = () => Math.max(0, floodPlay - Date.now());
  let linePlay = 0, lineBg = 0;
  const lineQ = [];
  function linePump() {
    while (lineQ.length) {
      const cap = linePlay > 0 ? 1 : LINE_BG;
      if (lineBg >= cap) return;
      const j = lineQ.shift();
      if (floodLeft() > 0) { j.no(floodErr()); continue; }
      lineBg++;
      lineRun(j.fn).then(j.ok, j.no).finally(() => { lineBg--; linePump(); });
    }
  }
  const lineRun = (fn) => { try { return Promise.resolve(fn()); } catch (e) { return Promise.reject(e); } };
  function floodErr() { const e = new Error('FLOOD'); e.code = 'FLOOD'; e.seconds = Math.ceil(floodLeft() / 1000); e.errorMessage = 'FLOOD_WAIT_' + e.seconds; return e; }
  function line(fn, o) {
    const cls = (o && o.cls) || 'sync';
    if (cls === 'play') {
      // 7.0.3: a play request waits a short part-read flood out before it takes its slot (never sleeps holding it)
      const w = floodPlayLeft();
      const go = () => { linePlay++; return lineRun(fn).finally(() => { linePlay--; linePump(); }); };
      if (w > 0 && w <= PLAY_WAIT_MAX * 1000) return sleepMs(w + 50).then(go);
      return go();
    }
    if (floodLeft() > 0) return Promise.reject(floodErr());
    return new Promise((ok, no) => { lineQ.push({fn, ok, no, cls}); linePump(); });
  }

  // ---------------------------------------------------------------- 7.0.2 (fix 9): the bn-tg lock is handed over
  // A visible tab that finds the lock taken asks for it ('want' on BroadcastChannel 'bn-tg'); a hidden holder that
  // streams nothing and runs no sign-in lets go ('freed'), and the asking tab connects. A holder that streams keeps it.
  let chan = null;
  const holderBusy = () => {
    try { if (state === 'login' || info.busy) return true; const N = root.TN; return !!(N && typeof N.busy === 'function' && N.busy()); } catch (e) { return true; }
  };
  const docHidden = () => { try { return !!(root.document && root.document.hidden); } catch (e) { return false; } };
  function channel() {
    if (chan || typeof root.BroadcastChannel !== 'function') return chan;
    try { chan = new root.BroadcastChannel('bn-tg'); } catch (e) { chan = null; return null; }
    chan.onmessage = (ev) => {
      const d = ev && ev.data;
      if (!d || typeof d !== 'object') return;
      // 7.0.2 fix: only a settled holder hands over ('connecting' would go on and connect without the lock); an
      // in-flight resume is given up (resumeGen), and the former holder asks again later (retryLater)
      if (d.t === 'want' && releaseLock && docHidden() && !holderBusy() && (state === 'on' || state === 'offline')) {
        resumeGen++;
        stopLoop();
        close().then(() => { unlock(); set('other_tab'); retryLater(PERIOD); try { chan.postMessage({t: 'freed'}); } catch (e) { /* closed */ } });
      } else if (d.t === 'freed' && state === 'other_tab' && !docHidden()) {
        resume();
      }
    };
    return chan;
  }
  function askLock() { const c = channel(); if (c && !docHidden()) { try { c.postMessage({t: 'want'}); } catch (e) { /* closed */ } } }
  // fresh: a new login. session: the not-yet-signed-in session a code was asked on (the code belongs to its key);
  // without it a fresh login starts on an empty session
  // 6.5.1: GramJS's connect() resolves false (and its later requests wait forever) when it could not connect, and
  // also false for "already connected" - so the result is never trusted: client.connected is checked after it, and
  // the whole call is limited to 20 s. A client that did not connect is destroyed here and TG_CONNECT_FAILED thrown.
  // stale (optional): () => true when the caller's attempt was given up meanwhile - then nothing is left connected.
  async function open(fresh, session, stale) {
    const c = creds();
    if (!c) throw new Error('no api');
    await libsCore();
    if (stale && stale()) throw new Error('TG_OFFLINE');
    if (client) return client;
    const sess = fresh ? (session || '') : savedSession();
    lastReason = null;
    // one connection attempt, on the default DC or (dc) another one; the client that did not connect is destroyed
    const attempt = async (dc, ms) => {
      const cl = new (G().TelegramClient)(new (G().sessions.StringSession)(sess), Number(c.id), c.hash,
                                          {connectionRetries: 5, floodSleepThreshold: 0, useWSS: true, deviceModel: 'BN Stream Web', appVersion: A.version, systemVersion: 'Browser'});
      if (dc) { try { cl.session.setDC(dc.id, dc.host, 443); } catch (e) { /* the default DC */ } }
      client = cl;
      wrapInvoke(cl);
      try { cl.setLogLevel('none'); } catch (e) { /* (older bundles) */ }
      let ok = false;
      try { await withTimeout(cl.connect(), ms, 'TG_CONNECT_FAILED'); ok = !!cl.connected; } catch (e) { ok = false; }
      if (ok && !(stale && stale())) return cl;
      if (client === cl) await close(); else { try { await cl.destroy(); } catch (e) { /* gone */ } }
      return ok ? 'stale' : null;
    };
    // 10.0.5: a login with no key yet (fresh) may use any DC: if the default does not answer, the diagnosis says which
    // DCs do (and why none does: old browser / wrong clock / blocked network) and the nearest others are tried
    let got = await attempt(null, sess ? T_CONNECT : 10000);
    if (got === 'stale') throw new Error('TG_OFFLINE');
    if (got) return finish(got);
    if (stale && stale()) throw new Error('TG_OFFLINE');
    const dg = await diagnose({ms: 4000});
    lastReason = dg.reason;
    if (!dg.reason && !sess) {
      for (const n of dg.reachable.filter((x) => x !== DEFAULT_DC).slice(0, 2)) {
        got = await attempt(DCS[n], 8000);
        if (got === 'stale') throw new Error('TG_OFFLINE');
        if (got) return finish(got);
        if (stale && stale()) throw new Error('TG_OFFLINE');
      }
    }
    const err = new Error('TG_CONNECT_FAILED');
    if (dg.reason) err.tnReason = dg.reason;
    throw err;
  }
  function finish(cl) { lastReason = null; watch(cl); return cl; }
  async function close(keepKey) {            // keepKey: a code is waiting on this connection's key - only hang up
    const c = client;
    client = null; me = null; key = '';
    if (c) { try { if (keepKey) await withTimeout(c.disconnect(), 5000); else await withTimeout(c.destroy(), 5000); } catch (e) {} }
  }

  // ---------------------------------------------------------------- 6.5.1: the connection supervisor
  // lastGood: the last time Telegram answered on this client (TG.touch() from a part read counts too). suspect: the
  // page came back / the network came back / the transport reported a break - the next use checks first.
  let lastGood = 0, suspect = false, aliveP = null, rebuildP = null, retryN = 0, resumeFails = 0, broken = 0, hiddenAt = 0;
  // the transport's own state events (GramJS UpdateConnectionState: 1 connected, -1 disconnected, 0 broken key).
  // A broken key on two fresh clients in a row means the server forgot the login: only then is it removed.
  function watch(cl) {
    try {
      const N = G().network || {}, U = N.UpdateConnectionState;
      if (!U || !cl.addEventHandler) return;
      cl.addEventHandler((u) => {
        if (!(u instanceof U) || client !== cl) return;
        if (u.state === -1) suspect = true;
        else if (u.state === 1) suspect = suspect && Date.now() - lastGood > FRESH;
        else if (u.state === 0 && !cl.__tnBroken) {
          cl.__tnBroken = true; broken++;
          if (broken >= 2) { forget().then(() => set('off', {error: A.X('e_session')})); return; }
          if (state === 'on') rebuild(cl).catch(() => {});
        }
      });
    } catch (e) { /* no events in this bundle: the health checks still run */ }
  }
  // one GetState (8 s, then once more 12 s): true when Telegram answered. An RPC error (FLOOD...) is an answer too;
  // a login the server no longer knows is thrown on.
  async function health(c) {
    c = c || client;
    if (!c) return false;
    const ask = (ms) => withTimeout(c.invoke(new (G().Api.updates.GetState)()), ms, 'TG_TIMEOUT');
    for (const ms of [T_STATE, T_STATE2]) {
      try { await ask(ms); } catch (e) {
        if (dead(e)) throw e;
        if (e && typeof e.errorMessage === 'string' && e.errorMessage) { /* answered */ } else continue;
      }
      if (client === c) { lastGood = Date.now(); suspect = false; broken = 0; }
      return true;
    }
    return false;
  }
  // a connected, answering client, or an Error TG_OFFLINE / TG_NO_LOGIN. Single-flight: four parallel callers share
  // one check. GramJS's own reconnect gets GRACE ms first, so two connections never run on one sender.
  function ensureAlive(force) {
    if (rebuildP) return rebuildP;             // a rebuild owns the client now: never touch it alongside open()
    if (!aliveP) aliveP = doAlive(!!force).finally(() => { aliveP = null; });
    return aliveP;
  }
  async function doAlive(force) {
    if (rebuildP) return rebuildP;
    const c = client;
    if (!c || state !== 'on') throw new Error('TG_OFFLINE');
    try {
      if (!c.connected) {
        for (let w = 0; w < GRACE && !c.connected && client === c; w += 250) await sleep(250);
        if (client !== c) return current();
        if (!c.connected) {
          try { await withTimeout(c.connect(), T_RECONNECT, 'TG_CONNECT_FAILED'); } catch (e) { /* tested below */ }
          if (!c.connected) throw new Error('TG_CONNECT_FAILED');
          suspect = true;
        }
      }
      if (force || suspect || Date.now() - lastGood > FRESH) { if (!(await health(c))) throw new Error('TG_TIMEOUT'); }
      return client === c ? c : current();
    } catch (e) {
      if (dead(e)) { await forget(); set('off', {error: A.X('e_session')}); throw new Error('TG_NO_LOGIN'); }
      return rebuild(c);
    }
  }
  const current = () => (state === 'on' && client ? client : Promise.reject(new Error('TG_OFFLINE')));
  // a new client from the saved session in place of a broken one. stale: the client the caller saw - when it was
  // already replaced this is a no-op. On failure: state offline, the session kept, a retry in 5 / 15 / 45 s.
  function rebuild(stale) {
    if (rebuildP) return rebuildP;
    if (stale && client !== stale) return Promise.resolve(current());
    rebuildP = doRebuild().finally(() => { rebuildP = null; });
    return rebuildP;
  }
  async function doRebuild() {
    if (state !== 'on') throw new Error('TG_OFFLINE');
    const m = me, k = key;
    await close();
    try {
      await open();
      if (!(await health(client))) throw new Error('TG_TIMEOUT');
      me = m; key = k;
      draw();
      return client;
    } catch (e) {
      await close();
      if (dead(e)) { await forget(); set('off', {error: A.X('e_session')}); throw new Error('TG_NO_LOGIN'); }
      stopLoop();
      set('offline', {error: say(e), busy: false});            // the lock stays: this tab keeps the connection
      retryLater();
      throw new Error('TG_OFFLINE');
    }
  }
  // back to the front (or the network is back, or the app says so): a quick check, then a sync round. Never during a
  // sign-in. native: the app shell asks (MainActivity.onResume / iOS); else only after 20 s or more in the background.
  async function wake(native) {
    if (state === 'on' && client) {
      if (!native && hiddenAt && Date.now() - hiddenAt < 20000) return false;
      suspect = true;
      try { await ensureAlive(true); } catch (e) { return false; }
      round('visible');
      return true;
    }
    if ((state === 'off' || state === 'offline' || state === 'other_tab') && A && creds() && savedSession()) { resume(); return true; }
    return false;
  }
  function wire() {
    if (wired || !root.document || !root.addEventListener) return;
    wired = true;
    root.document.addEventListener('visibilitychange', () => {
      if (root.document.hidden) { hiddenAt = Date.now(); return; }
      suspect = true;
      if (state === 'on') { wake(false).then((woke) => { if (!woke) round('visible'); }); try { linkStart(); } catch (e) { /* the sync round still runs */ } }
      else wake(false);
      hiddenAt = 0;
    });
    root.addEventListener('online', () => { suspect = true; if (state === 'on') round('online'); else wake(false); });
    root.addEventListener('pageshow', (e) => { if (e && e.persisted) { suspect = true; wake(true); } });
  }
  // ---------------------------------------------------------------- 5.4: automatic Telegram sign-in on a restored device
  // Telegram signs a new device in when an ALREADY signed-in device accepts its login token (this is what scanning the
  // QR code does). Here the token travels by itself: every device that is signed in keeps a household secret
  // (storage key tg_link; it travels inside the full backup and the hand-over). A device that restored one leaves its
  // login token - sealed with that secret - in the helper's mailbox (/link/<channel>); any device of the household
  // that is open and signed in finds it within seconds and accepts it. Each device gets its OWN login: a Telegram
  // session is never copied (two devices on one session lose both). Nobody without the secret can read the mailbox's
  // content or ask for approval.
  const LINK_BASE = 'https://telenova-helper.hmi-analyzer.workers.dev';
  const linkSecret = () => { const v = String(A.get('tg_link', '') || ''); return /^[\w-]{40,64}$/.test(v) ? v : ''; };
  function ensureLinkSecret() {
    if (linkSecret()) return linkSecret();
    const r = new Uint8Array(32);
    crypto.getRandomValues(r);
    let s = '';
    for (const b of r) s += String.fromCharCode(b);
    const v = btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    A.put('tg_link', v);
    return v;
  }
  // 5.4.1: the seal Kodi's engine can make too (its Python has no AES-GCM): a SHA-256 key stream and an HMAC-SHA-256
  // tag - plugin.video.telescope/resources/lib/linklogin.py, byte for byte the same.
  async function linkKeys(secret) {
    const enc = new TextEncoder();
    const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    const chan = hex(await crypto.subtle.digest('SHA-256', enc.encode('bn-link-channel:' + secret))).slice(0, 32);
    const encKey = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('bn-link-key:' + secret)));
    const mac = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode('bn-link-mac:' + secret)), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
    return {chan, encKey, mac};
  }
  async function linkStream(encKey, nonce, n) {
    const out = new Uint8Array(Math.ceil(n / 32) * 32);
    for (let i = 0; i * 32 < n; i++) {
      const blk = new Uint8Array(encKey.length + nonce.length + 4);
      blk.set(encKey); blk.set(nonce, encKey.length);
      new DataView(blk.buffer).setUint32(encKey.length + nonce.length, i);
      out.set(new Uint8Array(await crypto.subtle.digest('SHA-256', blk)), i * 32);
    }
    return out.subarray(0, n);
  }
  async function linkTag(mac, nonce, ct) {
    const m = new Uint8Array(nonce.length + ct.length);
    m.set(nonce); m.set(ct, nonce.length);
    return new Uint8Array(await crypto.subtle.sign('HMAC', mac, m)).subarray(0, 16);
  }
  async function linkSeal(secret, bytes, fixedNonce) {
    const {chan, encKey, mac} = await linkKeys(secret);
    const data = new Uint8Array(bytes);
    const nonce = fixedNonce ? new Uint8Array(fixedNonce) : crypto.getRandomValues(new Uint8Array(16));
    const ks = await linkStream(encKey, nonce, data.length);
    const ct = data.map((b, i) => b ^ ks[i]);
    const tag = await linkTag(mac, nonce, ct);
    const out = new Uint8Array(16 + ct.length + 16);
    out.set(nonce); out.set(ct, 16); out.set(tag, 16 + ct.length);
    return {chan, body: out};
  }
  async function linkOpen(secret, body) {
    const u = new Uint8Array(body);
    if (u.length < 33) throw new Error('size');
    const {encKey, mac} = await linkKeys(secret);
    const nonce = u.subarray(0, 16), ct = u.subarray(16, u.length - 16), tag = u.subarray(u.length - 16);
    const want = await linkTag(mac, nonce, ct);
    let diff = 0;
    for (let i = 0; i < 16; i++) diff |= want[i] ^ tag[i];
    if (diff) throw new Error('seal');
    const ks = await linkStream(encKey, nonce, ct.length);
    return ct.map((b, i) => b ^ ks[i]);
  }
  // 7.1 Transfer & Sync (web/transfer.js): every fresh login token is handed to these hooks (the tool sends it over its
  // encrypted channel to the sending device), and acceptToken() is what the sending device runs on it. The session
  // itself never leaves the device; each device gets its own login.
  const tokenHooks = [];
  function onLoginToken(fn) {
    if (typeof fn !== 'function') return () => {};
    tokenHooks.push(fn);
    return () => { const i = tokenHooks.indexOf(fn); if (i >= 0) tokenHooks.splice(i, 1); };
  }
  async function acceptToken(token) {
    if (state !== 'on' || !client) return {ok: false, error: 'not_signed_in'};
    const t = token instanceof Uint8Array ? token : new Uint8Array(token || []);
    if (!t.length || t.length > 512) return {ok: false, error: 'token'};
    try {
      await client.invoke(new (G().Api.auth.AcceptLoginToken)({token: G().Buffer.from(t)}));
      return {ok: true};
    } catch (e) { return {ok: false, error: String((e && e.errorMessage) || 'failed')}; }
  }
  // the device that wants in: its fresh login token goes to the mailbox (called for every token GramJS makes, ~30 s each)
  async function linkAsk(token) {
    const secret = linkSecret();
    if (!secret) return false;
    try {
      const {chan, body} = await linkSeal(secret, new Uint8Array(token));
      const r = await fetch(LINK_BASE + '/link/' + chan, {method: 'PUT', body, cache: 'no-store'});
      return r.ok;
    } catch (e) { return false; }
  }
  // the device that is in: looks into the mailbox while it is open and signed in, and accepts what it finds
  let linkTimer = null, linkBusy = false, linkN = 0;
  async function linkServe() {
    if (linkBusy || state !== 'on' || !client) return;
    const secret = linkSecret();
    if (!secret) return;
    linkBusy = true;
    try {
      const {chan} = await linkKeys(secret);
      // 7.0.3 (resilience N1): each mailbox call ends within 10 s (one hang stopped link sign-in for the session)
      const r = await withTimeout(fetch(LINK_BASE + '/link/' + chan, {cache: 'no-store'}), 10000, 'TG_TIMEOUT');
      if (r.status === 200) {
        const token = await linkOpen(secret, await r.arrayBuffer());       // throws for anything not sealed by this household
        await withTimeout(fetch(LINK_BASE + '/link/' + chan, {method: 'DELETE', cache: 'no-store'}), 10000, 'TG_TIMEOUT').catch(() => {});
        await withTimeout(client.invoke(new (G().Api.auth.AcceptLoginToken)({token: G().Buffer.from(token)})), 10000, 'TG_TIMEOUT');
        info.note = A.X('tg_link_ok');
        draw();
        if (A.toast) { try { A.toast(A.X('tg_link_ok')); } catch (e) { /* the note is on the page */ } }
      }
    } catch (e) { /* an expired token or no connection: the asking device sends a new one */ }
    finally { linkBusy = false; }
  }
  // 6.5.1: the mailbox is not asked every 7 s for as long as the tab lives (about 12,000 requests a day on a TV that
  // stays open). Every 7 s for the first ~5 minutes after a sign-in / a return to the tab, then every 20 s (a login
  // token lives about 30 s, so a new device is still answered in time), once a minute while the tab is hidden; the
  // timer ends by itself when the device signs out (the next sign-in calls linkStart() again).
  const linkDelay = () => (root.document.hidden ? 60000 : linkN < 40 ? 7000 : 20000);
  function linkTick() {
    linkTimer = null;
    if (state !== 'on' || !client) return;
    linkN++;
    linkServe();
    linkTimer = setTimeout(linkTick, linkDelay());
  }
  function linkStart() {
    ensureLinkSecret();
    linkN = 0;
    clearTimeout(linkTimer);
    linkTick();
  }
  // 11.14.0 (owner's decision: "so inactive connections do not pile up"): log out an older login of THIS browser that a
  // new sign-in replaced. It runs on the old login's OWN connection (its own key: never the new login's, never another
  // device's, never the call that ends all other sessions), in the background, 30 s at most; that connection is always destroyed and
  // nothing here touches the new login (client, state, storage). -> Promise<boolean> (true = Telegram ended it).
  function retireOld(old) {
    const c = creds();
    if (!old || !c || !G()) return Promise.resolve(false);
    let cl = null;
    const run = (async () => {
      cl = new (G().TelegramClient)(new (G().sessions.StringSession)(old), Number(c.id), c.hash,
                                    {connectionRetries: 1, floodSleepThreshold: 0, useWSS: true, deviceModel: 'BN Stream Web', appVersion: A.version, systemVersion: 'Browser'});
      try { cl.setLogLevel('none'); } catch (e) { /* (older bundles) */ }
      await withTimeout(cl.connect(), 15000, 'TG_CONNECT_FAILED');
      if (!cl.connected) return false;
      await withTimeout(cl.invoke(new (G().Api.auth.LogOut)()), 10000, 'TG_TIMEOUT');
      return true;
    })();
    return run.catch(() => false).then(async (r) => {
      if (cl) { try { await withTimeout(cl.destroy(), 5000); } catch (e) { /* gone */ } }
      return r;
    });
  }
  // 6.5.1: the session is stored FIRST (an authorization Telegram just accepted is never lost to a failing getMe),
  // then the account's name is asked, within 15 s
  // fresh (11.10.0): a new sign-in (not a resume). Not kept while an older kept login was still stored, the new
  // login was dropped: savedSession() gave the old one, so every reconnect / rebuild / reload went back to it (and
  // "kept" was shown). The new login now wins; the superseded stored one is removed.
  async function signedIn(keep, fresh) {
    dropPending(); setFlood(0);
    const c = client;
    const s = c.session.save();
    // 11.14.0 (owner's decision): the older login of THIS device that a fresh sign-in replaces (the stored one, or this
    // tab's own) is signed out at Telegram, so inactive sessions do not pile up in the account's list (retireOld)
    const olds = fresh ? [memSession, String(A.get('tg_session', '') || '')].filter((x, i, a) => x && x !== s && a.indexOf(x) === i) : [];
    if (keep) { A.put('tg_session', s); memSession = ''; } else if (fresh) { memSession = s; if (A.get('tg_session', '') !== s) A.drop('tg_session'); } else if (!A.get('tg_session', '')) memSession = s;
    info.kept = !!A.get('tg_session', '');
    // 11.14.0: in the background, 2 s later (the new login's own first steps go first) - never waited for, never fails it
    if (olds.length) setTimeout(() => { olds.forEach((o) => { retireOld(o); }); }, 2000);
    const user = await withTimeout(c.getMe(), T_ME, 'TG_TIMEOUT');
    if (client !== c) throw new Error('TG_OFFLINE');
    me = {id: String(user.id), name: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username || '', username: user.username || ''};
    key = root.Sealed.cloudKey(me.id);           // the document's password is made of the account's id, as the build makes it
    retryN = 0; resumeFails = 0; broken = 0; lastGood = Date.now(); suspect = false;
    set('on', {error: '', note: ''});
    startLoop();
    round('login');
    try { linkStart(); } catch (e) { /* the sign-in itself is done */ }
  }
  // a browser that was connected before: connect and start syncing, with nothing on the screen.
  // 6.5.1: ONE shared attempt for every caller (app start, the panel, getClient, the retry timer), so a caller that
  // comes while it runs waits for its real outcome instead of hearing "not signed in". It ends within 30 s.
  let resuming = null, resumeGen = 0;
  function resume() {
    // 7.0.3 (resilience B1): resume never rejects - a broken session at boot is reported, never an unhandled rejection
    if (!resuming) resuming = doResume().catch((e) => { try { if (root.TNSafe && root.TNSafe.report) root.TNSafe.report(e, 'tg.resume'); } catch (x) { /* none */ } }).finally(() => { resuming = null; });
    return resuming;
  }
  async function doResume() {
    if (state === 'on' || state === 'login' || !A || !creds() || !savedSession() || localCopy()) return;
    channel();
    if (!(await lock())) { set('other_tab'); askLock(); retryLater(PERIOD); return; }
    const g = ++resumeGen;
    set('connecting', {error: ''});
    try {
      const gone = () => g !== resumeGen;
      const work = (async () => {
        const c = await open(false, '', gone);
        if (gone()) { if (client === c) await close(); throw new Error('TG_OFFLINE'); }
        // our own check, not GramJS's checkAuthorization (that one says "signed out" for ANY error, and the login was
        // then wiped after a network hiccup): only a dead login (AUTH_KEY_UNREGISTERED ...) removes the session
        await withTimeout(c.invoke(new (G().Api.updates.GetState)()), 10000, 'TG_TIMEOUT');
        if (g !== resumeGen || client !== c) throw new Error('TG_OFFLINE');
        lastGood = Date.now();
        await signedIn(!!A.get('tg_session', ''));
      })();
      // after the outer timeout the attempt is given up (resumeGen++ below); open(.., gone) then destroys the client
      // it was still connecting (it would hold the saved key without the bn-tg lock); the late end is handled here
      work.catch(() => {});
      await withTimeout(work, T_RESUME, 'TG_TIMEOUT');
    } catch (e) {
      resumeGen++;
      if (dead(e)) { await forget(); set('off', {error: A.X('e_session')}); return; }
      await close();
      unlock();
      resumeFails++;
      set('offline', {error: say(e)});
      retryLater();
    }
  }
  let retry = null;
  function retryLater(ms) {
    clearTimeout(retry);
    const wait = ms != null ? ms : [5000, 15000, 45000][Math.min(retryN++, 2)];
    retry = setTimeout(() => { if (state !== 'on' && state !== 'login' && state !== 'connecting' && savedSession()) resume(); }, wait);
  }
  async function forget() {
    clearTimeout(retry); retryN = 0; resumeFails = 0; broken = 0; suspect = false; lastGood = 0;
    stopLoop();
    clearTimeout(linkTimer); linkTimer = null;
    await close();
    unlock();
    memSession = '';
    dropPending(); setFlood(0);
    A.drop('tg_session'); A.drop('sync_meta'); A.drop('synced');
    A.onSettings({});
  }
  // logs out at Telegram (the session stops existing) and wipes the login from this browser. The API details stay:
  // they are the app's, not the account's, and the next sign-in needs them (TG.forgetApi() deletes them).
  async function disconnect() {
    let reached = true;
    try { if (client) await client.invoke(new (G().Api.auth.LogOut)()); else reached = false; } catch (e) { reached = false; }
    await forget();
    set('off', {error: reached ? '' : A.X('tg_logout_fail'), sync: '', last: 0});
  }

  // ---------------------------------------------------------------- login
  // A login runs as a chain of steps; each step that needs the viewer publishes `loginUi` ({step, ...}) and waits for
  // answer(). The page that draws it (tglogin.js) only reads step() and calls
  // answer / resend / back / cancel. Steps: wait | qr {url, expires} | phone | code {phone, via, length, next, timeout,
  // canResend} | password {hint}.
  // The browser always signs in as a NEW device (its own authorization): the session of Kodi is never used here.
  const RESEND = {resend: true}, BACK = {back: true};
  function ask(step, extra) {
    return new Promise((answer, reject) => { loginUi = Object.assign({step, answer, reject}, extra || {}); draw(); });
  }
  // The phone number a viewer typed (any digits, any marks, a paste) -> '+972541234567', as tgauth.normalize_phone.
  // '054-123 4567', '+972 54 123 4567', '00972541234567', '972541234567', '541234567', Hebrew / Arabic-Indic / Persian /
  // full-width digits, invisible direction marks and spaces are all the same number. checkPhone says what is wrong when it
  // cannot be one: why = empty | chars | short | long.
  const DIGIT_ZEROS = [0x660, 0x6F0, 0x7C0, 0x966, 0x9E6, 0xA66, 0xAE6, 0xB66, 0xBE6, 0xC66, 0xCE6, 0xD66, 0xDE6, 0xE50, 0xED0, 0xF20,
    0x1040, 0x1090, 0x17E0, 0x1810, 0x1946, 0x19D0, 0x1A80, 0x1A90, 0x1B50, 0x1BB0, 0x1C40, 0x1C50, 0xA620, 0xA8D0, 0xA900, 0xA9D0,
    0xA9F0, 0xAA50, 0xABF0, 0xFF10, 0x104A0, 0x11066, 0x1D7CE, 0x1D7D8, 0x1D7E2, 0x1D7EC, 0x1D7F6, 0x1E950];
  const CC_OF = {IL: '972', PS: '972', US: '1', CA: '1', GB: '44', IE: '353', RU: '7', KZ: '7', UA: '380', BY: '375', DE: '49', FR: '33',
    ES: '34', IT: '39', NL: '31', BE: '32', CH: '41', AT: '43', PL: '48', CZ: '420', RO: '40', GR: '30', TR: '90', AU: '61', NZ: '64',
    BR: '55', AR: '54', MX: '52', IN: '91', ZA: '27', AE: '971', EG: '20', SE: '46', NO: '47', DK: '45', FI: '358', PT: '351', LT: '370', LV: '371', EE: '372', MD: '373', GE: '995', AM: '374', AZ: '994'};
  const EXAMPLE = '0521234567';                    // the example the label once showed: never a real number
  const NO_TRUNK = {'1': 1, '7': 1};               // the countries whose numbers have no leading 0 to drop (Russia's trunk digit is 8)
  // the country code a number without one is read in: the browser's region (he-IL, en-US, ru-RU), else Israel (the site's home)
  function defaultCc() {
    try {
      const ui = root.TN && root.TN.lang ? String(root.TN.lang() || '') : '';
      if (/^he/i.test(ui)) return '972';                   // the site in Hebrew: an Israeli number (a TV image is often en-US)
      const nav = (typeof navigator !== 'undefined' && navigator) || {};
      for (const l of [].concat(nav.languages || [], nav.language || [])) {
        const m = /[-_]([A-Za-z]{2})\b/.exec(String(l || ''));
        if (m && CC_OF[m[1].toUpperCase()]) return CC_OF[m[1].toUpperCase()];
      }
    } catch (e) { /* the default below */ }
    return '972';
  }
  // only the characters of a number, as ASCII: every Unicode digit set -> 0-9, invisible marks, spaces and the usual
  // separators dropped, the full-width / heavy plus -> '+'. Anything else (letters ...) is kept so the caller can see it.
  function phoneChars(text) {
    let out = '';
    for (const ch of String(text == null ? '' : text)) {
      const cp = ch.codePointAt(0);
      if (cp >= 48 && cp <= 57) { out += ch; continue; }
      if (ch === '+' || ch === '\uFF0B' || ch === '\u2795' || ch === '\u207A') { out += '+'; continue; }
      let z = -1;
      for (const b of DIGIT_ZEROS) if (cp >= b && cp <= b + 9) { z = b; break; }
      if (z >= 0) { out += String(cp - z); continue; }
      if (/[\s\u00A0\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202F\u2060-\u206F\u3000\uFEFF\uFFFC\-().,\/\_*#\u00B7\u2022\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/.test(ch)) continue;
      out += ch;
    }
    return out;
  }
  function checkPhone(text, cc) {
    let raw = String(text == null ? '' : text).replace(/^[\s\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]*(tel|callto|whatsapp):/i, '').replace(/\(\s*0\s*\)/g, '');
    const chars = phoneChars(raw);
    if (!chars) return {phone: '', why: 'empty'};
    if (!/^\+?[0-9]*$/.test(chars)) return {phone: '', why: 'chars'};
    if (chars.replace(/\+/g, '') === EXAMPLE) return {phone: '', why: 'example'};      // the sample of the label, typed as it is
    cc = String(cc || defaultCc()).replace(/\D/g, '') || '972';
    const plus = chars.charAt(0) === '+';
    let d = chars.replace(/\+/g, '');
    if (!d) return {phone: '', why: 'empty'};
    const fixedLen = (x) => (/^9725/.test(x) ? 12 : /^[17]/.test(x) ? 11 : 0);      // an Israeli mobile, +1 (US / Canada), +7 (Russia / Kazakhstan)
    if (plus) { /* already international */ } else if (d.startsWith('00')) d = d.slice(2);
    else if (/^9725\d{8}$/.test(d)) { /* 972521234567: an Israeli mobile with its code, whatever the device's region */ }
    else if (d.startsWith('0') && !NO_TRUNK[cc]) d = cc + d.slice(1);
    else if (d.startsWith('0')) d = '972' + d.slice(1);        // +1 / +7 have no trunk 0: a leading 0 is the Israeli 05X of an en-US / ru-RU device
    else if (d.startsWith(cc) && d.length >= cc.length + 8) { /* 4915112345678: the code is there without the plus */ }
    else if (cc === '7' && d.length === 11 && d.charAt(0) === '8') d = '7' + d.slice(1);      // 8 916 ...: the Russian trunk 8
    else if (/^5\d{8}$/.test(d) && fixedLen(cc + d) && fixedLen(cc + d) !== (cc + d).length) d = '972' + d;      // 52 123 4567 on an en-US / ru-RU device: no number of that country, an Israeli mobile
    else d = cc + d;
    if (/^9720\d/.test(d)) d = '972' + d.slice(4);            // +972 0 52...: the trunk 0 typed after the code
    // the countries whose length is fixed: a digit missing or doubled is said here, not as Telegram's "invalid number"
    const fixed = fixedLen(d);
    if (d.length < (fixed || 9)) return {phone: '', why: 'short'};
    if (d.length > (fixed || 15)) return {phone: '', why: 'long'};
    return {phone: '+' + d, why: ''};
  }
  function normalizePhone(text, cc) { return checkPhone(text, cc).phone; }
  // '+972521234567' -> '+972 52 123 4567' (what the viewer sees under the box before it is sent)
  function formatPhone(phone) {
    const d = String(phone || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('972') && d.length >= 11) { const r = d.slice(3); return '+972 ' + r.slice(0, 2) + ' ' + r.slice(2, 5) + ' ' + r.slice(5); }
    return '+' + d.replace(/(\d{3})(?=\d)/g, '$1 ');
  }
  // auth.SentCode -> where the code went (tgauth.sent_info)
  function sentInfo(sent) {
    const kind = (o) => {
      const n = String((o && (o.className || (o.constructor && o.constructor.name))) || '').toLowerCase();
      if (!n) return '';
      for (const [k, v] of [['app', 'app'], ['sms', 'sms'], ['flashcall', 'call'], ['missedcall', 'call'], ['call', 'call'], ['email', 'email']]) if (n.includes(k)) return v;
      return 'other';
    };
    const t = sent && sent.type;
    return {via: kind(t) || 'other', length: Number(t && t.length) || 0, next: kind(sent && sent.nextType),
            timeout: Number(sent && sent.timeout) || 0, canResend: !!(sent && sent.nextType)};
  }
  const isCls = (o, name) => !!(o && (o.className === name || (G().Api.auth[name.replace(/^auth\./, '')] && o instanceof G().Api.auth[name.replace(/^auth\./, '')])));

  // 11.10.0: a FLOOD_WAIT answer to a code request is kept (this tab, bn_tg_flood) until it ends
  const codeFlood = (e) => { const sec = Math.min(floodOf(e), 86400); if (sec > 0) setFlood(Date.now() + sec * 1000); };
  async function phoneFlow(apiCreds, password, onError, pend, keep) {
    const Api = G().Api;
    const remember = (phone, hash, where) => { try { setPending({how: 'phone', phone, hash, where, keep: !!keep, session: String(client.session.save() || '')}); } catch (e) { /* not kept */ } };
    for (;;) {
      let phone, hash, where;
      if (pend) {                               // the code step of a sign-in that was interrupted
        phone = pend.phone; hash = pend.hash; where = pend.where || {via: 'other', length: 0, next: '', timeout: 0, canResend: true};
        pend = null;
      } else {
        const raw = await ask('phone', {});
        const chk = checkPhone(raw);
        phone = chk.phone;
        if (!phone) { info.error = chk.why ? tx('e_phone_' + chk.why) : A.X('e_phone'); continue; }
        // 11.10.0: Telegram's wait still runs: no request (it would make the block longer), the time left is said
        const left = floodWaitLeft();
        if (left) { info.error = tx('tge_flood_for', waitText(left)); continue; }
        let sent;
        try {
          // 6.5.1: 30 s, then back to the number with "no connection" - never re-sent by itself (a new request cancels the code)
          sent = await withTimeout(client.invoke(new Api.auth.SendCode({phoneNumber: phone, apiId: apiCreds.apiId, apiHash: apiCreds.apiHash, settings: new Api.CodeSettings({})})), T_STEP, 'TG_TIMEOUT');
        } catch (e) { codeFlood(e); if (await onError(e)) throw new Error('AUTH_USER_CANCEL'); continue; }
        if (isCls(sent, 'auth.SentCodeSuccess')) return;
        hash = sent.phoneCodeHash; where = sentInfo(sent);
        remember(phone, hash, where);
      }
      for (;;) {
        const code = await ask('code', Object.assign({phone}, where));
        if (code === BACK) { dropPending(); break; }
        if (code === RESEND) {
          const left = floodWaitLeft();                // 11.10.0 (as for the first request above)
          if (left) { info.error = tx('tge_flood_for', waitText(left)); continue; }
          try {
            const r = await withTimeout(client.invoke(new Api.auth.ResendCode({phoneNumber: phone, phoneCodeHash: hash})), T_STEP, 'TG_TIMEOUT');
            if (isCls(r, 'auth.SentCodeSuccess')) return;
            hash = r.phoneCodeHash; where = sentInfo(r); info.error = '';
            remember(phone, hash, where);
          } catch (e) { codeFlood(e); if (await onError(e)) throw new Error('AUTH_USER_CANCEL'); }
          continue;
        }
        try {
          // 30 s, then the same code step with "no connection" (typing the same code again is safe)
          const r = await withTimeout(client.invoke(new Api.auth.SignIn({phoneNumber: phone, phoneCodeHash: hash, phoneCode: String(code)})), T_STEP, 'TG_TIMEOUT');
          if (isCls(r, 'auth.AuthorizationSignUpRequired')) { info.error = A.X('e_signup'); break; }
          return;
        } catch (e) {
          const m = e && e.errorMessage;
          if (m === 'SESSION_PASSWORD_NEEDED') { await client.signInWithPassword(apiCreds, {password, onError}); return; }
          if (await onError(e)) throw new Error('AUTH_USER_CANCEL');
          if (m === 'PHONE_CODE_EXPIRED' || m === 'PHONE_NUMBER_INVALID') { dropPending(); break; }      // back to the number
        }
      }
    }
  }
  // 6.5.1: the QR sign-in is our own loop (it was GramJS's signInUserWithQrCode, which threw "Unexpected" when the
  // confirmation came while the app was in the background and its update was missed - Telegram then said
  // "confirmed" and the app stayed signed out). Every turn exports the login token again: LoginToken = still waiting
  // (shown, and sent to the household's mailbox), LoginTokenSuccess = signed in, MigrateTo = the account lives on
  // another DC. A turn ends early when the update arrives, the page comes back to the front or the network is back.
  let qrKick = null;
  async function qrFlow(apiCreds, password, onError, live, keep) {
    const Api = G().Api;
    let wakeUp = null;
    const kick = () => { const w = wakeUp; wakeUp = null; if (w) w(); };
    const pause = (ms) => new Promise((res) => { const t = setTimeout(() => { wakeUp = null; res(); }, ms); wakeUp = () => { clearTimeout(t); res(); }; });
    const onUpd = (u) => { if (u && u.className === 'UpdateLoginToken') kick(); };
    const onVis = () => { if (!root.document.hidden) kick(); };
    const remember = () => { try { setPending({how: 'qr', keep: !!keep, session: String(client.session.save() || '')}); } catch (e) { /* not kept */ } };
    const c0 = client;
    let ev = null;
    try { ev = G().events && G().events.Raw ? new (G().events.Raw)({}) : undefined; c0.addEventHandler(onUpd, ev); } catch (e) { /* the timer still turns */ }
    root.document.addEventListener('visibilitychange', onVis);
    root.addEventListener('online', kick);
    qrKick = kick;
    try {
      for (let fails = 0; ;) {
        if (!live()) throw new Error('AUTH_USER_CANCEL');
        let r;
        try {
          r = await withTimeout(client.invoke(new Api.auth.ExportLoginToken({apiId: apiCreds.apiId, apiHash: apiCreds.apiHash, exceptIds: []})), T_STEP, 'TG_TIMEOUT');
        } catch (e) {
          if (!live()) throw new Error('AUTH_USER_CANCEL');
          if (e && e.errorMessage === 'SESSION_PASSWORD_NEEDED') { await client.signInWithPassword(apiCreds, {password, onError}); return; }
          if (await onError(e)) throw new Error('AUTH_USER_CANCEL');
          if (e && e.errorMessage) throw e;
          if (++fails >= 4) throw e;                 // no connection for ~2 minutes: the sign-in ends with "no connection"
          await pause(5000);
          continue;
        }
        fails = 0;
        if (!live()) throw new Error('AUTH_USER_CANCEL');
        if (isCls(r, 'auth.LoginTokenSuccess')) return;
        if (isCls(r, 'auth.LoginTokenMigrateTo')) {
          await withTimeout(client._switchDC(r.dcId), T_STEP, 'TG_TIMEOUT');
          remember();
          let s2;
          try { s2 = await withTimeout(client.invoke(new Api.auth.ImportLoginToken({token: r.token})), T_STEP, 'TG_TIMEOUT'); }
          catch (e) {
            if (e && e.errorMessage === 'SESSION_PASSWORD_NEEDED') { await client.signInWithPassword(apiCreds, {password, onError}); return; }
            throw e;
          }
          if (isCls(s2, 'auth.LoginTokenSuccess')) return;
          continue;
        }
        const code = {token: r.token, expires: Number(r.expires) || 0};
        loginUi = {step: 'qr', url: 'tg://login?token=' + b64url(code.token), expires: code.expires, auto: !!linkSecret()};
        info.error = ''; draw();
        linkAsk(code.token);                     // 5.4: a device of the household that is open approves it by itself
        for (const fn of tokenHooks.slice()) { try { fn(new Uint8Array(code.token), code.expires); } catch (e) { /* a hook never stops the sign-in */ } }
        remember();
        let left = code.expires * 1000 - Date.now();
        if (!(left > 3000)) left = 25000;        // (a clock far off)
        await pause(Math.min(left, 30000));
      }
    } finally {
      qrKick = null;
      try { c0.removeEventHandler(onUpd, ev); } catch (e) { /* gone with the client */ }
      root.document.removeEventListener('visibilitychange', onVis);
      root.removeEventListener('online', kick);
    }
  }
  async function login(how, keep, typed) {
    if (state === 'on') return;
    if (localCopy()) return set('off', {error: tx('tgx_local')});
    // an earlier attempt still running (a QR code, a phone login that never got an answer) is closed first:
    // before, a press here did nothing at all
    if (state === 'login') { try { if (cancelLogin) await cancelLogin(); } catch (e) { /* already gone */ } }
    if (!creds()) return set('off', {error: A.X('e_api')});
    if (!(await lock())) return set('other_tab');
    let cancelled = false;
    const gen = ++loginGen;                      // a cancelled login may end much later (GramJS waits out its QR timer): it must not touch a newer one
    loginUi = {step: 'wait'};
    set('login', {error: '', note: ''});
    cancelLogin = async () => {
      cancelled = true; loginGen++; cancelLogin = null;
      dropPending();                             // a cancelled sign-in must not come back by itself on the next #/tglogin
      if (qrKick) qrKick();
      const ui = loginUi;
      loginUi = null;
      if (ui && ui.reject) ui.reject(new Error('cancel'));
      await close();
      unlock();
      set('off', {error: ''});
    };
    const onError = async (e) => { if (!cancelled && gen === loginGen) { info.error = say(e); draw(); } return cancelled || gen !== loginGen || dead(e); };   // true = stop asking
    const password = (hint) => ask('password', {hint: typeof hint === 'string' ? hint : ''});
    try {
      if (client) await close();                 // a fresh connection for a fresh login
      // ... except for a phone sign-in that was interrupted: its code is good only on the connection it was asked on
      // 6.5.1: a pending sign-in of the same kind continues (phone: its code; QR: the key Telegram may already have
      // accepted while the app was away); one of the other kind is dropped
      let pend = getPending();
      if (pend && (pend.how || 'phone') !== how) { pend = null; dropPending(); }
      if (pend && how === 'phone' && typed && normalizePhone(typed) && normalizePhone(typed) !== pend.phone) { pend = null; dropPending(); }
      const opened = (s) => withTimeout(open(true, s), 55000, 'TG_TIMEOUT');
      try { await opened(pend ? pend.session : ''); }
      catch (e) { if (!pend) throw e; pend = null; dropPending(); if (client) await close(); await opened(''); }
      const apiCreds = {apiId: Number(creds().id), apiHash: creds().hash};
      if (how === 'qr') {
        if (cancelled || gen !== loginGen) return;
        await libsQr().catch(() => {});          // (only the drawing: the page shows the link without it)
        await qrFlow(apiCreds, password, onError, () => !cancelled && gen === loginGen, keep);
      } else await phoneFlow(apiCreds, password, onError, pend, keep);
      if (gen !== loginGen) return;
      loginUi = null; cancelLogin = null;
      try { await signedIn(keep, true); } catch (e) {
        // the sign-in was accepted and its session is already stored: the connection is made again from it
        if (dead(e)) { await forget(); return set('off', {error: A.X('e_session')}); }
        await close();
        set('offline', {error: say(e)});
        resume();
      }
    } catch (e) {
      if (gen !== loginGen) return;
      loginUi = null; cancelLogin = null;
      await close();
      unlock();
      set('off', {error: cancelled || (e && e.message === 'AUTH_USER_CANCEL') ? info.error : say(e)});
    }
  }
  const b64url = (buf) => G().Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  function drawQr(canvas, text) {
    const qr = root.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount(), cell = 6, pad = 4 * cell, ctx = canvas.getContext('2d');
    canvas.width = canvas.height = n * cell + 2 * pad;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect(pad + c * cell, pad + r * cell, cell, cell);
  }
  // the pairing link of the build (webpair.py): <site>/web/#pair=<id>.<hash>, or just "<id>.<hash>" / "<id> <hash>"
  function parsePair(text) {
    const s = String(text || '').trim();
    const m = /(?:#pair=|^)(\d{3,12})[.\s:]+([0-9a-f]{32})(?:$|[&\s])/i.exec(s);
    return m ? {id: m[1], hash: m[2].toLowerCase()} : null;
  }
  function setApi(id, hash) {
    id = String(id || '').trim(); hash = String(hash || '').trim().toLowerCase();
    if (!/^\d{3,12}$/.test(id) || !/^[0-9a-f]{32}$/.test(hash)) return false;
    const was = creds();
    if (was && (was.id !== id || was.hash !== hash) && state !== 'off') return false;      // not under a running login
    A.put('tg_api', {id, hash});
    info.error = ''; draw();
    return true;
  }

  // ---------------------------------------------------------------- the account's document (tgclient.py cloud_list / cloud_get / cloud_put)
  async function cloudList() {
    const msgs = await client.getMessages('me', {search: A.WS.TAG, limit: 30});
    const out = [];
    for (const m of msgs) {
      const doc = m && m.media && m.media.document, note = A.WS.noteOf(m && m.message);
      if (!doc || !note) continue;               // a file whose caption starts with the tag - nothing else is ever touched
      out.push({id: m.id, date: Number(m.date) || 0, size: Number(doc.size) || 0, note, msg: m});
    }
    return out.sort((a, b) => b.date - a.date);
  }
  const host = {
    loadMeta: () => A.get('sync_meta', {}) || {},
    saveMeta: (m) => A.put('sync_meta', m),
    users: () => A.store.users(),
    userData: (uid) => A.store.data(uid),
    setUsers: (list) => A.store.setUsers(list, true),
    putUserData: (uid, d) => A.store.putData(uid, d, true),
    // 7.1: the owner lock (store.js bn_acl), merged by SyncDoc.merge_acl in every round
    acl: () => (A.store.acl ? A.store.acl() : null),
    setAcl: (a, silent) => (A.store.setAcl ? A.store.setAcl(a, silent) : false),
    takeSettings: (v) => { A.put('synced', v); A.onSettings(v); },
    // 6.3.0: this browser's clock (the sync learns the server's offset at each upload), its name in the list of
    // devices, and the owner's passphrase for the keys (bn_sync_pass: this browser only, never synced - twins.LOCAL)
    clock: () => Date.now() / 1000,
    deviceName: () => { const ua = (root.navigator && root.navigator.userAgent) || ''; return /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : /Mac/i.test(ua) ? 'Mac' : /Windows/i.test(ua) ? 'Windows' : 'Browser'; },
    passphrase: () => { const p = A.get('sync_pass', ''); return typeof p === 'string' ? p : ''; },
    cloudFind: async () => A.WS.mine(await cloudList()),
    async cloudGet(item) {
      if (item.size > MAX_DOC) return null;
      const buf = await client.downloadMedia(item.msg, {});
      if (!buf || !buf.length) return null;
      try { return A.SD.parse(await root.Sealed.unpackDoc(new Uint8Array(buf.buffer, buf.byteOffset, buf.length), key)); } catch (e) { return null; }   // not readable: never written over
    },
    async cloudPut(doc) {
      const blob = await root.Sealed.packDoc(A.SD.canon(doc), key, A.WS.NOTE);
      const buf = G().Buffer.from(blob.buffer, blob.byteOffset, blob.length);
      const file = new (G().CustomFile)('TeleNova-setup-' + A.WS.DOC_DEVICE + '.tnsync', buf.length, '', buf);
      const msg = await client.sendFile('me', {file, caption: A.WS.caption(A.WS.NOTE), forceDocument: true, silent: true, parseMode: false, workers: 1});
      if (!msg || !msg.id) return '';
      // the older files of the document go, as after an upload of the build
      const old = (await cloudList()).filter((x) => x.id !== msg.id && x.note.device === A.WS.DOC_DEVICE).map((x) => x.id);
      if (old.length) await client.deleteMessages('me', old, {revoke: true});
      return msg.id + ':' + (Number(msg.date) || Math.floor(Date.now() / 1000));
    },
  };

  // ---------------------------------------------------------------- the loop: every 45 s while the page is visible, 3 s after a local
  // change, and when the page comes back to the front or the network comes back
  async function round(why) {
    if (state !== 'on' || !client) return;
    if (root.document.hidden && why === 'timer') return;
    if (root.navigator.onLine === false) return;
    if (running) { again = true; return; }
    running = true;
    info.busy = true; draw();
    try {
      await libsSync();
      await ensureAlive(why === 'online');
      const res = await withTimeout(A.WS.cycle(host), T_CYCLE, 'TG_TIMEOUT');     // (uploads are slow: 90 s)
      info.sync = res.state; info.last = Date.now(); info.error = '';
      if (state === 'on') lastGood = Date.now();
      if (res.users || res.data.length) A.onSynced(res);
    } catch (e) {
      if (dead(e)) { await forget(); set('off', {error: A.X('e_session')}); }
      else if (state === 'on') info.error = say(e);
    } finally {
      running = false; info.busy = false;      // 6.5.1: always (a hanging round kept "syncing" forever)
    }
    draw();
    if (again) { again = false; changed(); }
  }
  function changed() { clearTimeout(debounce); debounce = setTimeout(() => round('change'), DEBOUNCE); }
  let storeWired = false;
  function startLoop() {
    clearInterval(timer);
    timer = setInterval(() => round('timer'), PERIOD);
    wire();
    if (storeWired) return;
    storeWired = true;
    A.store.onChange(() => { if (state === 'on') changed(); });
  }
  function stopLoop() { clearInterval(timer); clearTimeout(debounce); timer = null; }


  // ---------------------------------------------------------------- the panel in Settings (the login itself is the page #/tglogin)
  function el(tag, cls, text) { const e = root.document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  const loginLink = (cls, text) => { const a = el('a', cls, text); a.href = '#/tglogin'; return a; };
  function draw() {
    for (const fn of listeners.slice()) { try { fn(state); } catch (e) {} }
    const box = panelEl;
    if (!box || !box.isConnected) return;
    const hadFocus = box.contains(root.document.activeElement) && root.document.activeElement.tagName === 'INPUT';
    if (hadFocus) return;                        // not under the viewer's fingers
    const X = A.X, parts = [];
    const err = () => { const p = el('p', 'tgerr', info.error || ''); p.setAttribute('role', 'alert'); return p; };
    if (localCopy()) parts.push(el('p', 'hint', tx('tgx_local')));
    else if (state === 'offline') {
      parts.push(el('p', 'hint', X('tg_offline')), err(), A.button('btn', X('tg_connect'), () => resume()));
      if (resumeFails >= 3 && root.navigator.onLine !== false) parts.push(el('p', 'hint', tx('tgx_relogin')), loginLink('btn ghost', X('tg_connect')));
    }
    else if (state === 'other_tab') parts.push(el('p', 'hint', X('tg_other_tab')), A.button('btn ghost', X('tg_connect'), () => { state = 'off'; if (savedSession()) resume(); else draw(); }));
    else if (state === 'connecting') parts.push(el('p', 'hint', X('tg_wait')));
    else if (state === 'login') parts.push(el('p', 'hint', X('tg_wait')), err(), loginLink('btn', X('tg_connect')));
    else if (state === 'on') {
      const st = el('div', 'tgstate ' + (info.error ? 'err' : 'on'));
      st.append(el('i'), el('span', '', A.fmt('tg_on', me ? me.name : '')));
      parts.push(st);
      const line = info.busy ? X('tg_syncing') : info.sync === 'nodoc' ? X('tg_nodoc') : info.sync === 'unreadable' ? X('tg_unreadable')
        : info.last ? A.fmt('tg_last', A.fmtTime ? A.fmtTime(info.last) : new Date(info.last).toLocaleTimeString()) : '';
      parts.push(el('p', 'hint', line));
      if (!info.kept) parts.push(el('p', 'hint', X('tg_memory')));
      parts.push(err());
      const row = el('div', 'links');
      row.append(A.button('btn', X('tg_sync_now'), () => round('asked')), A.button('btn ghost', X('tg_disconnect'), (e) => {
        if (e.target.dataset.sure) disconnect(); else { e.target.dataset.sure = '1'; e.target.textContent = X('tg_disconnect_q'); }
      }));
      parts.push(row);
    } else {
      if (info.note) parts.push(el('p', 'hint', info.note));
      parts.push(el('p', 'hint', X('tg_api_about')), err(), loginLink('btn', X('tg_connect')));
    }
    box.replaceChildren(...parts);
  }

  // the client for the other modules (search, playback...): connected and signed in, or an Error with message
  // TG_NO_LOGIN | TG_OTHER_TAB | TG_LOGIN_RUNNING | TG_OFFLINE
  // 6.5.1: while connecting it waits for the shared attempt; a state still "connecting" then is TG_OFFLINE, never
  // TG_NO_LOGIN (the login is only "gone" when the session is)
  async function getClient() {
    if (!A) throw new Error('TG_NO_LOGIN');
    if (rebuildP) return rebuildP;             // between close() and open() of a rebuild client is null for a moment
    if (state === 'on' && client) return ensureAlive(false);
    if (state === 'login') throw new Error('TG_LOGIN_RUNNING');
    if (!creds() || !savedSession()) throw new Error('TG_NO_LOGIN');
    await resume();
    if (state === 'on' && client) return client;
    throw new Error(state === 'other_tab' ? 'TG_OTHER_TAB' : !savedSession() ? 'TG_NO_LOGIN' : 'TG_OFFLINE');
  }
  const publicStep = () => {
    if (!loginUi) return state === 'login' ? {step: 'wait'} : null;
    const out = {};
    for (const [k, v] of Object.entries(loginUi)) if (typeof v !== 'function') out[k] = v;
    return out;
  };
  function answer(v) {
    const ui = loginUi;
    if (!ui || !ui.answer) return false;
    loginUi = {step: 'wait'}; info.error = '';
    draw();
    ui.answer(v);
    return true;
  }

  const api = {
    ready: false,
    // 6.5.1: the wake-up listeners from the start (they were wired only after a first successful sign-in, so a failed
    // first connect waited for the 45 s timer)
    init(app) { A = app; api.ready = true; wire(); },
    // ---- 6.5.1 connection supervisor (tgplay.js, the app shells)
    reconnect: (stale) => rebuild(stale),
    health: async () => { if (state !== 'on' || !client) return false; try { return await health(client); } catch (e) { return false; } },
    touch() { if (state === 'on') { lastGood = Date.now(); suspect = false; } },
    wake: (native) => { wake(!!native).catch(() => {}); return true; },
    localCopy, localText: () => tx('tgx_local'),
    // the small panel in Settings (state, sync, disconnect; "Connect" leads to #/tglogin)
    panel(box, paired) {
      panelEl = box;
      if (paired) {
        info.note = A.X('tg_paired');
        if (state === 'off' && !savedSession()) { root.location.hash = '#/tglogin'; return; }      // straight to the sign-in
      }
      if (state === 'off' && creds() && savedSession()) resume(); else draw();
    },
    resume, status: () => ({state, sync: info.sync, last: info.last, name: me ? me.name : ''}),
    syncNow: () => round('asked'),
    // 6.2.0: a synced setting changed on the page (TN.put / TN.settings.set): the round ~3 s later
    poke() { if (state === 'on') changed(); },
    busy: () => !!info.busy,
    // ---- for the other modules
    client: getClient,
    // 7.0.2 (design_harmony 1B): the shared flood value (ms timestamp, 0 = none) and the line arbiter
    flood: () => (floodPlay > Date.now() ? floodPlay : 0),        // the stream's gate (part reads only)
    floodAny: () => (floodLeft() > 0 ? floodAll : 0),              // any method (the background line)
    noteFlood: (sec) => noteFlood(sec),
    line,
    _wrapInvoke: wrapInvoke,                    // tests (src/qa/web/t_tgline.js)
    connected: () => state === 'on' && !!client,
    me: () => (me ? {id: me.id, name: me.name, username: me.username || ''} : null),
    on(fn) { listeners.push(fn); return () => { listeners = listeners.filter((f) => f !== fn); }; },
    // ---- for the login page (tglogin.js)
    state: () => state,
    error: () => info.error || '',
    note: () => info.note || '',
    step: publicStep,
    hasApi: () => !!creds(),
    // 5.2: API details that come with the build. The helper Worker hands them out (GET /tgapp) when its owner stored
    // them there as secrets - they are never in this repository. -> true when details are in place afterwards.
    async ensureApi() {
      if (creds()) return true;
      for (const base of [A.settings && A.settings.helper && A.settings.helper(), BUILTIN_HELPER]) {
        if (!base || !/^https:\/\//.test(base) || /\.invalid$/.test(base.split('/')[2] || '')) continue;
        try {
          const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 8000);
          const r = await fetch(base.replace(/\/+$/, '') + '/tgapp', {signal: ctl.signal, cache: 'no-store'});
          clearTimeout(tm);
          if (!r.ok) continue;
          const j = await r.json();
          if (j && /^\d{3,12}$/.test(String(j.id)) && /^[0-9a-f]{32}$/.test(String(j.hash))) { A.put('tg_api', {id: String(j.id), hash: String(j.hash), builtin: true}); draw(); return true; }
        } catch (e) { /* the next address, or none: the page then asks for the details as before */ }
      }
      return false;
    },
    apiId: () => (creds() ? creds().id : ''),
    setApi, parsePair,
    forgetApi() { if (state === 'off' || state === 'offline') { A.drop('tg_api'); info.error = ''; info.note = ''; draw(); return true; } return false; },
    hasSession: () => !!savedSession(),
    canAutoLink: () => !!linkSecret() && !!creds(),
    acceptToken, onLoginToken,
    isOn: () => state === 'on',
    _link: {linkSeal, linkOpen, linkKeys},
    pending: () => { const p = getPending(); return p ? {how: p.how || 'phone', phone: p.phone || '', keep: !!p.keep} : null; },
    login,
    answer,
    resend: () => answer(RESEND),
    back: () => answer(BACK),
    cancel: () => (cancelLogin ? cancelLogin() : Promise.resolve()),
    logout: () => disconnect(),
    drawQr,
    loadLibs: () => libs(),
    normalizePhone, checkPhone, formatPhone, phoneChars, defaultCc, sentInfo,
    diagnose, missingCaps, reasonText, reason: () => lastReason, skewText: (ms) => waitText(Math.abs(ms) / 1000), phoneText: (why) => tx('e_phone_' + why),
  };
  root.TG = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
