'use strict';
// TeleNova web 6.7.6: YouTube and Dailymotion INSIDE our own player (owner rules R2 + R3).
// The picture is always the service's own official embedded player in a frame; this file wraps it in one small
// engine shape so player.js drives it with the same toolbar, resume store and subtitle clock as a <video>.
// No stream address is ever read or extracted, and nothing here opens a window, a tab or another app:
//   - the frame is sandboxed without allow-popups / top navigation, so a logo or a title inside it cannot leave the app;
//   - a transparent shield over the frame takes the taps (our controls), the frame's own controls are off.
//
// self.TNEmbed = {
//   can(urlOrItem)                    -> {kind: 'youtube'|'dailymotion', id, start?} | null
//   create(kind, id, hostEl, opts)    -> Promise<eng>      opts {start, muted, lang}
//   open(o)                           plays through player.open({embed}) - or, when the player module is missing,
//                                     in a small host of our own (still inside the app)
//   text(key, ...args), reason(kind, code), cfg
//   dmReady()                         -> is a Dailymotion Player ID set (setting 'dm_player_id')? Without one no
//                                     Dailymotion video can play: text('emb_need_pid') says why
//   dmPlayerId(typed)                 -> the Player ID in what was typed / pasted, '' when there is none
//   dmSrc(videoId, {pid, muted, start}) -> the embed address, '' without a Player ID
// }
// eng = {kind, id, el, play(), pause(), seek(sec), time(), duration(), paused(), setRate(x), rates(), setVolume(0..1),
//   mute(bool), qualities(), setQuality(q), captions() -> Promise<[{lang, label, url}]>, on(evt, fn), destroy(),
//   + extras: off(evt, fn), muted(), volume(), rate(), quality(), basic, direct(bool), cc {list(), set(lang, to), off()},
//   YouTube playlist (id 'list:<playlist id>[:<first video>]'): next(), prev(), video(), event 'video' {id, title, index}}
// events: 'ready', 'playing', 'pause', 'time' (sec), 'ended', 'error' ({kind, code, reason, text}), 'buffering',
//   + extras: 'blocked' (autoplay refused: the shield steps aside, a tap on the video starts it), 'needgesture'
//   (sound needs a tap ON the video: same),
//   'rate', 'volume', 'qualities', 'ad' (bool), 'basic' (Dailymotion answered no API: its own buttons are shown),
//   'meta' (8.0.2, YouTube with a Data API key: {title, description, duration, thumbs, embeddable, privacy}; eng.meta()).
//
// YouTube: the IFrame Player API protocol (enablejsapi=1, controls=0, playsinline=1, origin). The page's
//   Content-Security-Policy allows no script from youtube.com, so the frame is spoken to directly with the same
//   postMessage messages the API's own script (iframe_api / www-widgetapi) sends - no outside script is loaded.
//   Host: youtube-nocookie.com (already in frame-src).
// Dailymotion (6.7.6): the official iframe embed of a Player the owner created in Dailymotion Studio:
//   https://geo.dailymotion.com/player/<Player ID>.html?video=<video id> (developers.dailymotion.com/docs/iframe-web,
//   read 2026-12). The Player ID is the setting 'dm_player_id' (a plain id, not a secret). Without one nothing is
//   created: create() rejects with reason 'need_pid' and dmReady() is false (lists keep such rows out of the way).
//   The documented iframe has no script control (the SDK script is not loaded: the page's Content-Security-Policy
//   allows no outside script), so once the frame has loaded the engine is "basic": Dailymotion's own buttons, still
//   inside our player. Should the frame announce itself with the old SDK messages ('apiready'), they are used.
//   Ads, logo, autoplay and the end screen of that player are set by the owner in Dailymotion Studio, not here.
//   A frame that never loads is an error with its own text.
//   No key-less way (checked 2026-12-08). Dailymotion's migration guide: "The default Player embed is no longer
//   supported". Live, from our origin: geo.dailymotion.com/player.html?video= / ?playlist= and the old /embed/video/
//   answer 403 (38 of 40 requests; the rare 200 is their phase-out, not something to build on or to retry for).
//   Players are created only in Dailymotion Edge (business), so an ordinary account has no way to get an id.
//   With a valid id, headless Chrome and Edge played 4 videos and a playlist in this sandboxed frame, with sound and
//   autoplay allowed by the browser; the frame sent no SDK messages to the page (= "basic"). An unknown id is a 404
//   inside the frame. Never put somebody else's id here (the documentation's samples included): it is their player,
//   their ads and their statistics.
// Captions: YouTube gives a page no caption text (the Data API's captions.download needs the video owner's OAuth
//   login; reading the player's timedtext addresses would be scraping) -> captions() is [] and cc.* switches
//   YouTube's OWN captions (with its own auto-translation) on and off. Dailymotion's public Data API lists subtitle
//   files (/video/<id>/subtitles) -> captions() returns them.
// Syntax: ES2019 only (TV browsers).
(function (G) {
  const YT_NOCOOKIE = 'https://www.youtube-nocookie.com', YT_WWW = 'https://www.youtube.com';
  // 10.0.9: with 'yt_premium' on the player uses www.youtube.com, which carries the browser's YouTube sign-in
  // (Premium = no ads); in the apps the video goes to the YouTube app instead (premiumApp below)
  const ytPremium = () => { try { const S = G.TN && G.TN.settings; return String((S && S.get ? S.get('yt_premium', '') : '') || '') === '1'; } catch (e) { return false; } };
  const ytOrigin = () => (ytPremium() ? YT_WWW : YT_NOCOOKIE);
  const inShell = () => !!(G.TeleNovaNative || (G.TNShell && (G.TNShell.android === true || G.TNShell.ios === true)));
  const DM_ORIGINS = ['https://www.dailymotion.com', 'https://geo.dailymotion.com'];
  const DM_API = 'https://api.dailymotion.com/';
  const DM_PLAYER = 'https://geo.dailymotion.com';
  const YT_ID = /^[A-Za-z0-9_-]{11}$/, DM_ID = /^[a-zA-Z0-9]{5,12}$/, DM_PID = /^[A-Za-z0-9]{3,16}$/;
  // a whole YouTube playlist is the id 'list:<playlist id>' (or 'list:<playlist id>:<first video>')
  const YT_LIST = /^list:((?:PL|UU|FL|OLAK5uy_|RD|LL)[A-Za-z0-9_-]{10,60})(?::([A-Za-z0-9_-]{11}))?$/;
  // dmApiMs: how long after the Dailymotion frame loaded an 'apiready' is waited for; dmPlayerId: a Player ID that
  // goes before the setting (tests)
  const cfg = {sandbox: true, readyMs: 15000, dmApiMs: 2500, helloMs: 400, blockedMs: 2500, dmPlayerId: ''};
  const startAsk = new Map();                   // 'kind:id' -> seconds: a link that carried its own start time (open() -> create())

  // ------------------------------------------------------------ texts (he / en / ru in step)
  const TEXTS = {
    he: {emb_premium_app: 'הסרטון נפתח באפליקציית YouTube (Premium, בלי פרסומות).', emb_no_embed: 'בעל הסרטון לא מאפשר להציג אותו בתוך אפליקציות אחרות, ולכן אי אפשר לנגן אותו כאן.',
      emb_gone: 'הסרטון הוסר, פרטי או לא זמין.', emb_geo: 'בעל הסרטון חסם אותו במדינה שלך.',
      emb_failed: 'הנגן של %s לא הצליח לנגן את הסרטון הזה.', emb_timeout: 'הנגן של %s לא נטען. בדקו את החיבור ונסו שוב.',
      emb_sound: 'הקישו על הסרטון כדי להפעיל את הקול', emb_blocked: 'הקישו כדי להתחיל לנגן',
      emb_nocaps_yt: 'YouTube לא מוסר לאפליקציה את הטקסט של הכתוביות, ולכן אי אפשר להציג אותן בעיצוב שלנו או לתרגם אותן ישירות. אפשר להפעיל את הכתוביות של YouTube עצמו (כולל תרגום אוטומטי), או תרגום AI דרך שרת התרגום.',
      emb_nocaps: 'לסרטון הזה אין כתוביות, ואת הקול של נגן חיצוני אי אפשר לשמוע כדי לתרגם אותו.',
      emb_basic: 'הסרטון מתנגן עם הכפתורים של Dailymotion עצמו (הכפתורים והכתוביות שלנו לא מגיעים לנגן שלו). אם המסגרת ריקה או מופיעה בה שגיאה, בדקו את ה-Player ID של Dailymotion בהגדרות, או שבעל הסרטון לא מאפשר הטמעה.',
      emb_need_pid: 'Dailymotion לא מאפשר לנגן כאן בלי Player ID, שזמין רק ללקוחות העסקיים שלו. בחרו מקור אחר.', emb_dm_noanswer: 'הנגן של Dailymotion לא ענה. בדקו את החיבור ואת ה-Player ID בהגדרות ונסו שוב.',
      emb_cc_own: 'הכתוביות של %s', emb_cc_off: 'כיבוי הכתוביות של %s', emb_play: 'נגן', emb_pause: 'השהה', emb_mute: 'השתק', emb_unmute: 'קול',
      emb_speed: 'מהירות', emb_next: 'הסרטון הבא'},
    en: {emb_premium_app: 'The video opened in the YouTube app (Premium, no ads).', emb_no_embed: 'The owner of this video does not allow it to be shown inside other apps, so it cannot play here.',
      emb_gone: 'This video was removed, is private or is not available.', emb_geo: 'The owner of this video blocked it in your country.',
      emb_failed: 'The %s player could not play this video.', emb_timeout: 'The %s player did not load. Check the connection and try again.',
      emb_sound: 'Tap the video to turn the sound on', emb_blocked: 'Tap to start playing',
      emb_nocaps_yt: 'YouTube does not give an app the text of its captions, so they cannot be shown in our style or translated directly. You can turn on YouTube\'s own captions (with its automatic translation), or AI translation through the translation server.',
      emb_nocaps: 'This video has no subtitles, and the sound of an outside player cannot be heard in order to translate it.',
      emb_basic: 'This video plays with Dailymotion\'s own buttons (our buttons and subtitles do not reach its player). If the frame is empty or shows an error, check the Dailymotion Player ID in Settings, or the owner of the video does not allow embedding.',
      emb_need_pid: 'Dailymotion does not allow playing here without a Player ID, which only its business customers can get. Choose another source.', emb_dm_noanswer: 'The Dailymotion player did not answer. Check the connection and the Player ID in Settings, then try again.',
      emb_cc_own: '%s\'s own captions', emb_cc_off: 'Turn %s\'s captions off', emb_play: 'Play', emb_pause: 'Pause', emb_mute: 'Mute', emb_unmute: 'Sound',
      emb_speed: 'Speed', emb_next: 'Next video'},
    ru: {emb_premium_app: 'Видео открыто в приложении YouTube (Premium, без рекламы).', emb_no_embed: 'Владелец этого видео не разрешает показывать его в других приложениях, поэтому здесь оно не воспроизводится.',
      emb_gone: 'Это видео удалено, закрыто или недоступно.', emb_geo: 'Владелец видео заблокировал его в вашей стране.',
      emb_failed: 'Плеер %s не смог воспроизвести это видео.', emb_timeout: 'Плеер %s не загрузился. Проверьте соединение и попробуйте ещё раз.',
      emb_sound: 'Коснитесь видео, чтобы включить звук', emb_blocked: 'Коснитесь, чтобы начать воспроизведение',
      emb_nocaps_yt: 'YouTube не передаёт приложению текст субтитров, поэтому их нельзя показать в нашем оформлении или перевести напрямую. Можно включить собственные субтитры YouTube (с его автопереводом) или перевод ИИ через сервер перевода.',
      emb_nocaps: 'У этого видео нет субтитров, а звук внешнего плеера нельзя услышать, чтобы перевести его.',
      emb_basic: 'Видео идёт с кнопками самого Dailymotion (наши кнопки и субтитры до его плеера не доходят). Если рамка пустая или в ней ошибка, проверьте Player ID Dailymotion в настройках, либо владелец видео не разрешает встраивание.',
      emb_need_pid: 'Dailymotion не разрешает воспроизведение здесь без Player ID, который доступен только его бизнес-клиентам. Выберите другой источник.', emb_dm_noanswer: 'Плеер Dailymotion не ответил. Проверьте соединение и Player ID в настройках и попробуйте ещё раз.',
      emb_cc_own: 'Субтитры %s', emb_cc_off: 'Выключить субтитры %s', emb_play: 'Пуск', emb_pause: 'Пауза', emb_mute: 'Без звука', emb_unmute: 'Звук',
      emb_speed: 'Скорость', emb_next: 'Следующее видео'},
  };
  if (G.TN && G.TN.i18n && typeof G.TN.i18n.add === 'function') { try { G.TN.i18n.add(TEXTS); } catch (e) { /* the English texts below still work */ } }
  function text(key) {
    const args = Array.prototype.slice.call(arguments, 1);
    const TN = G.TN;
    if (TN && typeof TN.t === 'function') { try { const s = TN.t.apply(TN, [key].concat(args)); if (s && s !== key) return s; } catch (e) { /* fall through */ } }
    let i = 0;
    return String(TEXTS.en[key] || key).replace(/%s/g, () => (i < args.length ? String(args[i++]) : ''));
  }
  const NAME = {youtube: 'YouTube', dailymotion: 'Dailymotion', gdrive: 'Google Drive', mega: 'MEGA'};
  // V10 DRIVES: the drives' own embedded players, with their own buttons. gdrive id = <file>[/<resource key>], mega id = <file>#<key>
  const DRIVE = {gdrive: /^([A-Za-z0-9_-]{10,100})(?:\/([A-Za-z0-9_-]{1,80}))?$/, mega: /^([A-Za-z0-9_-]{8})#([A-Za-z0-9_-]{43})$/};
  function driveSrc(kind, id) {
    const m = DRIVE[kind].exec(String(id));
    return kind === 'mega' ? 'https://mega.nz/embed/' + m[1] + '#' + m[2] : 'https://drive.google.com/file/d/' + m[1] + '/preview' + (m[2] ? '?resourcekey=' + m[2] : '');
  }

  // ------------------------------------------------------------ the Dailymotion Player ID (setting 'dm_player_id')
  // what was typed or pasted -> the Player ID, '' when it is not one. The whole embed code / address of a player
  // (geo.dailymotion.com/player/<id>.html, .../libs/player/<id>.js) is accepted too.
  function dmPlayerId(v) {
    let s = String(v == null ? '' : v).replace(/[\s\u00a0\u200b-\u200f\u2028\u2029\u2060\ufeff]+/g, '');
    const m = /geo\.dailymotion\.com\/(?:libs\/)?player\/([A-Za-z0-9]+)\.(?:html|js)/i.exec(s);
    if (m) s = m[1];
    s = s.replace(/^["'`<]+|["'`>]+$/g, '');
    return DM_PID.test(s) ? s : '';
  }
  // the Player ID in force: this browser's setting, else the account's synced one
  function dmPid() {
    if (cfg.dmPlayerId) return dmPlayerId(cfg.dmPlayerId);
    const S = G.TN && G.TN.settings;
    if (!S || typeof S.get !== 'function') return '';
    try {
      const own = dmPlayerId(S.get('dm_player_id', ''));
      if (own) return own;
      return typeof S.synced === 'function' ? dmPlayerId((S.synced() || {}).dm_player_id) : '';
    } catch (e) { return ''; }
  }
  const dmReady = () => !!dmPid();
  // the official embed address of one video in the owner's player ('' without a Player ID)
  function dmSrc(id, o) {
    o = o || {};
    const pid = dmPlayerId(o.pid) || dmPid();
    if (!pid || !DM_ID.test(String(id || ''))) return '';
    const p = {video: String(id), mute: o.muted ? 'true' : 'false'};
    if (o.start > 0) p.startTime = String(Math.floor(o.start));
    return DM_PLAYER + '/player/' + encodeURIComponent(pid) + '.html?' + Object.keys(p).map((k) => k + '=' + encodeURIComponent(p[k])).join('&');
  }

  // ------------------------------------------------------------ pure helpers (node: t_embed.js)
  function startOf(u) {
    const v = u.searchParams.get('t') || u.searchParams.get('start') || '';
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(\d+)s?$/.exec(v);
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  }
  // an address -> {kind, id, start?}; null when it is not a YouTube / Dailymotion VIDEO (a channel or a list is not one)
  function parse(textIn) {
    let s = String(textIn == null ? '' : textIn).trim();
    if (!s) return null;
    const kodi = /plugin\.video\.youtube\/play\/\?(?:.*&)?video_id=([A-Za-z0-9_-]{11})(?:&|$)/.exec(s);
    if (kodi) return {kind: 'youtube', id: kodi[1]};
    if (!/^https?:\/\//i.test(s)) { if (!/^[\w.-]+\.[a-z]{2,}\//i.test(s)) return null; s = 'https://' + s; }
    let u;
    try { u = new URL(s); } catch (e) { return null; }
    const host = u.hostname.toLowerCase().replace(/^(www|m|music|gaming|geo)\./, '');
    const seg = u.pathname.split('/').filter(Boolean);
    let out = null;
    if (host === 'youtu.be') { if (YT_ID.test(seg[0] || '')) out = {kind: 'youtube', id: seg[0]}; }
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v') || '';
      if (seg[0] === 'watch' && YT_ID.test(v)) out = {kind: 'youtube', id: v};
      else if (['shorts', 'embed', 'live', 'v'].indexOf(seg[0]) >= 0 && YT_ID.test(seg[1] || '')) out = {kind: 'youtube', id: seg[1]};
    } else if (host === 'dai.ly') { if (DM_ID.test(seg[0] || '')) out = {kind: 'dailymotion', id: seg[0]}; }
    else if (host === 'dailymotion.com') {
      const q = u.searchParams.get('video') || '';
      const i = seg.indexOf('video');
      const raw = i >= 0 ? String(seg[i + 1] || '').split('_')[0] : '';
      if (DM_ID.test(raw)) out = {kind: 'dailymotion', id: raw};
      else if (/^player/.test(seg[0] || '') && DM_ID.test(q)) out = {kind: 'dailymotion', id: q};
    }
    if (!out) return null;
    const st = startOf(u);
    if (st > 0) out.start = st;
    return out;
  }
  const valid = (kind, id) => (kind === 'youtube' ? YT_ID.test(String(id || '')) || YT_LIST.test(String(id || '')) : kind === 'dailymotion' ? DM_ID.test(String(id || '')) : DRIVE[kind] ? DRIVE[kind].test(String(id || '')) : false);
  function can(x) {
    if (!x) return null;
    if (typeof x === 'string') return parse(x);
    if (typeof x !== 'object') return null;
    if (x.embed && valid(x.embed.kind, x.embed.id)) return {kind: x.embed.kind, id: String(x.embed.id)};
    if (typeof x.yt === 'string' && YT_ID.test(x.yt)) return {kind: 'youtube', id: x.yt};
    if (typeof x.dm === 'string' && DM_ID.test(x.dm)) return {kind: 'dailymotion', id: x.dm};
    if ((x.kind === 'youtube' || x.kind === 'dailymotion') && valid(x.kind, x.id)) return {kind: x.kind, id: String(x.id)};
    for (const k of ['url', 'ext', 'play', 'href']) { if (typeof x[k] === 'string') { const p = parse(x[k]); if (p) return p; } }
    return null;
  }
  // an error code of the embedded player -> why, in our words
  function reason(kind, code) {
    const c = String(code == null ? '' : code).toUpperCase();
    if (kind === 'youtube') {
      if (c === '101' || c === '150' || c === '153' || c === 'NOEMBED') return 'no_embed';
      if (c === 'PRIVATE') return 'gone';
      if (c === '100') return 'gone';
      if (c === '2') return 'gone';
      return 'failed';
    }
    // Dailymotion's player error codes (DM001...), from its player documentation; from memory, not re-checked
    if (c === 'DM007') return 'geo';
    if (c === 'DM009' || c === 'DM014' || c === 'DM016') return 'no_embed';
    if (c === 'DM001' || c === 'DM002' || c === 'DM003' || c === 'DM005' || c === 'DM010') return 'gone';
    return 'failed';
  }
  const reasonText = (kind, why) => text('emb_' + why, NAME[kind] || kind);
  function qsDecode(s) {
    const o = {};
    for (const part of String(s).split('&')) {
      if (!part) continue;
      const i = part.indexOf('=');
      let k = i < 0 ? part : part.slice(0, i), v = i < 0 ? '' : part.slice(i + 1);
      try { k = decodeURIComponent(k.replace(/\+/g, ' ')); v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { /* kept raw */ }
      if (k.slice(-2) === '[]') { k = k.slice(0, -2); (o[k] = o[k] || []).push(v); } else o[k] = v;
    }
    return o;
  }
  const truthy = (v) => v === true || v === 1 || v === '1' || v === 'true';
  const listOf = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : []).map(String).filter(Boolean);
  function findKey(o, key, depth) {
    if (!o || typeof o !== 'object' || (depth || 0) > 5) return undefined;
    if (Object.prototype.hasOwnProperty.call(o, key)) return o[key];
    for (const k of Object.keys(o)) { const r = findKey(o[k], key, (depth || 0) + 1); if (r !== undefined) return r; }
    return undefined;
  }
  const isApple = () => { const n = G.navigator || {}; return /iPhone|iPad|iPod/.test(n.userAgent || '') || (/Macintosh/.test(n.userAgent || '') && n.maxTouchPoints > 1); };
  // 9.0.2: the Android app's WebView (and any Android WebView) refuses to start a video with sound without a real tap:
  // it starts muted there too, then "tap for sound" follows
  const isAndroidView = () => { const n = G.navigator || {}; return !!G.TeleNovaAndroid || /TeleNovaAndroid/.test(n.userAgent || '') || (/Android/.test(n.userAgent || '') && /; wv\)/.test(n.userAgent || '')); };
  const startMuted = () => isApple() || isAndroidView();
  const pageOrigin = () => { const o = G.location && G.location.origin; return /^https?:\/\//.test(o || '') ? o : ''; };

  // ------------------------------------------------------------ the shared part of both engines
  function base(kind, id, hostEl, opts) {
    const doc = hostEl.ownerDocument || G.document;
    const win = (doc && doc.defaultView) || G;
    const st = {t: Math.max(0, +opts.start || 0), at: Date.now(), dur: 0, playing: false, buffering: false, ended: false, ready: false, dead: false,
      rate: 1, rates: [1], vol: 1, muted: !!opts.muted, quals: [], qual: '', ad: false, started: false, want: true};
    const subs = {};
    const timers = [];
    const eng = {kind, id, basic: false};
    const emit = (evt, data) => { for (const fn of (subs[evt] || []).slice()) { try { fn(data); } catch (e) { /* a listener's own problem */ } } };
    eng.on = (evt, fn) => { (subs[evt] = subs[evt] || []).push(fn); return eng; };
    eng.off = (evt, fn) => { subs[evt] = (subs[evt] || []).filter((f) => f !== fn); return eng; };
    // V7.0 (D6): the clock between the frame's reports runs on a monotonic timer (performance.now: a wall-clock change
    // never jumps it), and a report that differs from the running clock by less than 0.25 s while playing is smoothed
    // instead of taken: the subtitle overlay reads this every 100 ms and a jitter of the reports made cues blink
    const mono = () => { try { const pf = win.performance || G.performance; if (pf && typeof pf.now === 'function') return pf.now(); } catch (e) { /* none */ } return Date.now(); };
    st.at = mono();
    const now = () => {
      if (!st.playing || st.buffering || st.ad) return st.t;
      const t = st.t + (mono() - st.at) / 1000 * st.rate;
      return st.dur > 0 ? Math.min(t, st.dur) : t;
    };
    const setT = (t) => {
      if (typeof t !== 'number' || !isFinite(t) || t < 0) return;
      if (st.playing && !st.buffering && !st.ad) {
        const d = t - now();
        if (Math.abs(d) < 0.25) { const cur = now(); st.t = cur + d * 0.3; st.at = mono(); return; }
      }
      st.t = t; st.at = mono();
    };
    const freeze = () => setT(now());
    const every = (ms, fn) => { const h = setInterval(fn, ms); timers.push(h); return h; };
    const stop = (h) => { clearInterval(h); const i = timers.indexOf(h); if (i >= 0) timers.splice(i, 1); };

    const wrap = doc.createElement('div');
    wrap.className = 'emb-wrap emb-' + kind;
    wrap.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;background:#000;overflow:hidden';
    const frame = doc.createElement('iframe');
    frame.className = 'emb-frame';
    frame.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;border:0;background:#000';
    frame.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture');
    frame.setAttribute('allowfullscreen', '');
    frame.setAttribute('playsinline', '');
    frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');   // YouTube refuses (error 153) a frame that sends no referrer
    frame.setAttribute('title', NAME[kind]);
    frame.setAttribute('tabindex', '-1');
    // R3: no allow-popups, no allow-top-navigation -> nothing inside the frame can open a tab or leave the app
    if (cfg.sandbox) frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
    const shield = doc.createElement('div');
    shield.className = 'emb-shield';
    shield.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;z-index:1;background:transparent';
    wrap.appendChild(frame);
    wrap.appendChild(shield);
    eng.el = wrap;
    // direct(true): the taps go to the frame itself (the service's own "tap to unmute" / its own buttons)
    eng.direct = (on, why) => { shield.style.pointerEvents = on ? 'none' : 'auto'; shield.style.display = on ? 'none' : ''; eng.isDirect = !!on; eng.directWhy = on ? (why || 'asked') : ''; };
    eng.directWhy = '';
    eng.isDirect = false;

    const onMsg = (e) => { if (!st.dead && e && e.source === frame.contentWindow && eng._msg) eng._msg(e); };
    win.addEventListener('message', onMsg);
    every(250, () => { if (st.playing && !st.buffering && !st.ad) emit('time', now()); });

    eng.time = now;
    eng.duration = () => st.dur;
    eng.paused = () => !st.playing;
    eng.rate = () => st.rate;
    eng.rates = () => st.rates.slice();
    eng.volume = () => st.vol;
    eng.muted = () => st.muted;
    eng.qualities = () => st.quals.slice();
    eng.quality = () => st.qual;
    eng.destroy = () => {
      if (st.dead) return;
      st.dead = true; st.playing = false;
      timers.splice(0).forEach((h) => clearInterval(h));
      try { win.removeEventListener('message', onMsg); } catch (e) { /* gone */ }
      try { frame.src = 'about:blank'; } catch (e) { /* gone */ }
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      for (const k of Object.keys(subs)) delete subs[k];
    };
    // the player's state, in one place for both engines
    const set = {
      ready() { if (!st.ready) { st.ready = true; emit('ready'); } },
      playing() {
        const was = st.playing && !st.buffering;
        if (!st.playing) st.at = mono();
        if (st.buffering) st.at = mono();
        st.playing = true; st.buffering = false; st.ended = false; st.started = true; st.want = true;
        if (!was) emit('playing');
        // the tap inside the frame arrived (it started the video / turned the sound on): our controls take the taps again
        if (eng.isDirect && !eng.basic && (eng.directWhy === 'blocked' || (eng.directWhy === 'sound' && !st.muted))) eng.direct(false);
      },
      pause() { st.want = false; if (st.playing || st.buffering) { freeze(); st.playing = false; st.buffering = false; emit('pause'); } },
      // buffering is not playing: before the first picture (autoplay may still be refused) and after a seek made while
      // paused, the engine stays "not playing"; only a video that was running keeps its playing state through it
      buffering() { if (!st.buffering) { freeze(); st.buffering = true; if (st.started && st.want) st.playing = true; emit('buffering'); } },
      // YouTube "unstarted" / "cued": nothing runs. Before the first picture that ends a buffering that led nowhere
      idle() { if (!st.started && (st.buffering || st.playing)) { st.buffering = false; st.playing = false; } },
      ended() { if (!st.ended) { freeze(); if (st.dur > 0) st.t = st.dur; st.playing = false; st.buffering = false; st.ended = true; emit('ended'); } },
      error(code) {
        const why = reason(kind, code);
        freeze(); st.playing = false; st.buffering = false;
        emit('error', {kind, code, reason: why, text: reasonText(kind, why), message: reasonText(kind, why)});
      },
    };
    return {eng, st, emit, set, setT, freeze, every, stop, frame, wrap, doc};
  }

  // ------------------------------------------------------------ 8.0.2 (4ב6): YouTube Data API v3 metadata
  // videos.list part=snippet,contentDetails,status with the viewer's key (setting 'yt_key', sent in the
  // X-Goog-Api-Key header as yt.js does, never in the address). -> {id, title, description, duration (s), thumbs,
  // embeddable, privacy, live, ok} | null (no key / no answer). ok is false for a private or non-embeddable video:
  // such a video is never framed (create() rejects with that reason). Kept 6 h per id in memory.
  const YT_API = 'https://www.googleapis.com/youtube/v3/videos';
  const metaMemo = new Map();
  function isoDur(x) {
    const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(x || ''));
    return m ? (Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3] || 0) * 60 + Number(m[4] || 0)) : 0;
  }
  function ytKey(opts) {
    if (opts && typeof opts.ytKey === 'string') return opts.ytKey.trim();
    try { const S = G.TN && G.TN.settings; return String((S && S.get ? S.get('yt_key', '') : '') || '').trim(); } catch (e) { return ''; }
  }
  function metaOf(item) {
    if (!item || typeof item !== 'object') return null;
    const sn = item.snippet || {}, cd = item.contentDetails || {}, stt = item.status || {};
    const th = sn.thumbnails || {}, thumbs = {};
    ['default', 'medium', 'high', 'standard', 'maxres'].forEach((k) => { if (th[k] && /^https:\/\//.test(String(th[k].url || ''))) thumbs[k] = String(th[k].url); });
    const embeddable = stt.embeddable !== false, privacy = String(stt.privacyStatus || 'public');
    return {id: String(item.id || ''), title: String(sn.title || ''), description: String(sn.description || ''), channel: String(sn.channelTitle || ''),
      duration: isoDur(cd.duration), thumbs, embeddable, privacy, live: sn.liveBroadcastContent === 'live',
      ok: embeddable && privacy !== 'private'};
  }
  async function ytMeta(id, opts) {
    opts = opts || {};
    if (!YT_ID.test(String(id || ''))) return null;
    const key = ytKey(opts);
    const f = opts.fetch || G.fetch;
    if (!key || typeof f !== 'function') return null;
    const hit = metaMemo.get(id);
    if (hit && hit.until > Date.now()) return hit.v;
    let v = null;
    try {
      const r = await f(YT_API + '?part=snippet,contentDetails,status&id=' + encodeURIComponent(id), {headers: {'X-Goog-Api-Key': key}, credentials: 'omit', referrerPolicy: 'no-referrer'});
      if (!r || !r.ok) return null;                        // a bad key / quota: no verdict, the video is still tried
      const j = await r.json();
      const items = j && Array.isArray(j.items) ? j.items : null;
      if (!items) return null;
      // no item for a valid id: deleted or private
      v = items.length ? metaOf(items[0]) : {id, title: '', description: '', channel: '', duration: 0, thumbs: {}, embeddable: false, privacy: 'private', live: false, ok: false, gone: true};
    } catch (e) { return null; }
    if (metaMemo.size > 300) metaMemo.clear();
    metaMemo.set(id, {v, until: Date.now() + 6 * 3600 * 1000});
    return v;
  }

  // ------------------------------------------------------------ YouTube (IFrame Player API protocol)
  function youtube(id, hostEl, opts) {
    const b = base('youtube', id, hostEl, opts), eng = b.eng, st = b.st;
    const hl = {he: 'iw', ru: 'ru'}[opts.lang] || opts.lang || 'en';
    const p = {enablejsapi: 1, controls: 0, playsinline: 1, rel: 0, modestbranding: 1, iv_load_policy: 3, fs: 0, disablekb: 1, autoplay: 1,
      mute: st.muted ? 1 : 0, hl, widgetid: 1};
    if (pageOrigin()) p.origin = pageOrigin();
    const lm = YT_LIST.exec(id);                 // a playlist: YouTube walks it by itself, video after video
    if (lm) { p.listType = 'playlist'; p.list = lm[1]; }
    if (st.t > 0 && !lm) p.start = Math.floor(st.t);
    let plist = null, pidx = -1, vid = lm ? (lm[2] || '') : id;
    const YT_ORIGIN = ytOrigin();
    const src = YT_ORIGIN + '/embed/' + (lm ? (lm[2] || 'videoseries') : encodeURIComponent(id)) + '?' + Object.keys(p).map((k) => k + '=' + encodeURIComponent(p[k])).join('&');
    const post = (o) => { try { b.frame.contentWindow.postMessage(JSON.stringify(Object.assign(o, {id: 1, channel: 'widget'})), YT_ORIGIN); } catch (e) { /* not loaded yet */ } };
    const cmd = (func, args) => post({event: 'command', func, args: args || []});
    const hello = () => post({event: 'listening'});
    let heard = false, capInfo = null, muteCheck = null;
    const helloT = b.every(cfg.helloMs, hello);          // the player answers only once it is ready; asking again is harmless
    b.frame.addEventListener('load', hello);
    function info(i) {
      if (!i || typeof i !== 'object') return;
      if (typeof i.duration === 'number' && i.duration > 0) st.dur = i.duration;
      if (typeof i.playbackRate === 'number' && i.playbackRate > 0 && i.playbackRate !== st.rate) { b.freeze(); st.rate = i.playbackRate; b.emit('rate', st.rate); }
      if (Array.isArray(i.availablePlaybackRates) && i.availablePlaybackRates.length) st.rates = i.availablePlaybackRates.slice();
      if (typeof i.muted === 'boolean' && i.muted !== st.muted) { st.muted = i.muted; b.emit('volume', {volume: st.vol, muted: st.muted}); }
      if (typeof i.volume === 'number') st.vol = Math.max(0, Math.min(1, i.volume / 100));
      if (typeof i.playbackQuality === 'string') st.qual = i.playbackQuality;
      if (Array.isArray(i.playlist)) plist = i.playlist;
      if (typeof i.playlistIndex === 'number') pidx = i.playlistIndex;
      const nv = i.videoData && typeof i.videoData.video_id === 'string' ? i.videoData.video_id : '';
      if (nv && nv !== vid) {                    // the next video of a playlist started
        const first = !vid;
        vid = nv; st.ended = false;
        if (!first) { b.setT(0); if (!(typeof i.duration === 'number' && i.duration > 0)) st.dur = 0; }
        b.emit('video', {id: nv, title: String(i.videoData.title || ''), index: pidx});
      }
      if (typeof i.playerState === 'number') state(i.playerState);
      if (typeof i.currentTime === 'number') b.setT(i.currentTime);
      const tl = findKey(i, 'tracklist');
      if (Array.isArray(tl)) capInfo = tl;
    }
    function state(s) {
      if (s === 1) b.set.playing();
      else if (s === 2) b.set.pause();
      else if (s === 3) b.set.buffering();
      else if (s === -1 || s === 5) b.set.idle();
      else if (s === 0) { if (!lm || (plist && pidx >= plist.length - 1)) b.set.ended(); }     // inside a playlist the next video follows
    }
    eng._msg = (e) => {
      if (e.origin !== YT_ORIGIN) return;
      let d = e.data;
      try { if (typeof d === 'string') d = JSON.parse(d); } catch (err) { return; }
      if (!d || typeof d !== 'object' || !d.event) return;
      if (!heard) {
        heard = true; b.stop(helloT);
        ['onStateChange', 'onError', 'onPlaybackRateChange', 'onPlaybackQualityChange', 'onApiChange'].forEach((n) => cmd('addEventListener', [n]));
        // 9.0.2: autoplay=1&mute=1&playsinline=1 in the address, and once the player answers: mute first, then play
        // (the Android WebView starts a muted video without a tap; the order matters)
        if (st.muted) cmd('mute');
        if (st.want) cmd('playVideo');
      }
      if (d.event === 'initialDelivery' || d.event === 'infoDelivery' || d.event === 'apiInfoDelivery') { info(d.info); if (d.event !== 'apiInfoDelivery') b.set.ready(); }
      else if (d.event === 'onReady') b.set.ready();
      else if (d.event === 'onStateChange') state(typeof d.info === 'number' ? d.info : Number(d.info));
      else if (d.event === 'onPlaybackRateChange') info({playbackRate: Number(d.info)});
      else if (d.event === 'onPlaybackQualityChange') info({playbackQuality: String(d.info || '')});
      else if (d.event === 'onError' && lm && plist && pidx >= 0 && pidx < plist.length - 1 && skips < 25) {
        // the player itself refused one item of a playlist (101/150 not embeddable, 100 gone): go on to the next
        skips++; b.emit('skipped', {id: vid, why: String(typeof d.info === 'object' && d.info ? d.info.errorCode || d.info.code : d.info)}); cmd('nextVideo');
      }
      else if (d.event === 'onError') b.set.error(typeof d.info === 'object' && d.info ? d.info.errorCode || d.info.code : d.info);
    };
    eng.play = () => { st.want = true; cmd('playVideo'); };
    eng.pause = () => { st.want = false; cmd('pauseVideo'); };
    eng.seek = (sec) => { sec = Math.max(0, +sec || 0); cmd('seekTo', [sec, true]); b.setT(sec); st.ended = false; b.emit('time', sec); };
    eng.setRate = (x) => { x = +x; if (!(x > 0)) return false; cmd('setPlaybackRate', [x]); return true; };
    eng.setVolume = (v) => { v = Math.max(0, Math.min(1, +v || 0)); st.vol = v; cmd('setVolume', [Math.round(v * 100)]); };
    eng.mute = (on) => {
      cmd(on ? 'mute' : 'unMute');
      if (on) { st.muted = true; return; }
      // iPhone: sound may start only from a tap INSIDE the frame. If the player stays muted (or stops) after our
      // request, the shield steps aside so the next tap reaches the service's own "tap to unmute".
      const was = st.playing;
      clearTimeout(muteCheck);
      muteCheck = setTimeout(() => {
        if (st.dead) return;
        if (st.muted || (was && !st.playing)) { eng.direct(true, 'sound'); b.emit('needgesture', {text: text('emb_sound')}); }
      }, 900);
    };
    // 8.0.2: the Data API record of the video (title, description, length; a private / non-embeddable one is an
    // error before anything plays). Asked again for every next video of a playlist.
    let metaNow = null, skips = 0;
    const askMeta = (v) => {
      if (!v || !YT_ID.test(v)) return;
      ytMeta(v, opts).then((m) => {
        if (!m || st.dead || vid !== v) return;
        metaNow = m;
        if (!m.ok) {
          // V9: inside a playlist a private / non-embeddable item is stepped over (the Data API says so) instead of
          // ending the whole list on an error; the last item of the list still reports the error.
          const last = plist && pidx >= 0 && pidx >= plist.length - 1;
          if (lm && !last && skips < 25) { skips++; b.emit('skipped', {id: v, why: m.privacy === 'private' ? 'PRIVATE' : 'NOEMBED'}); cmd('nextVideo'); return; }
          b.set.error(m.privacy === 'private' ? 'PRIVATE' : 'NOEMBED'); return;
        }
        skips = 0;
        if (m.duration > 0 && !(st.dur > 0)) st.dur = m.duration;
        b.emit('meta', m);
      }).catch(() => null);
    };
    eng.meta = () => metaNow;
    askMeta(vid);
    eng.on('video', (x) => { metaNow = null; askMeta(x && x.id); });
    eng.next = () => { if (lm) cmd('nextVideo'); return !!lm; };
    eng.prev = () => { if (lm) cmd('previousVideo'); return !!lm; };
    eng.video = () => vid;
    eng.setQuality = () => false;                 // the IFrame API no longer lets a page choose the quality (YouTube picks it)
    eng.captions = () => Promise.resolve([]);     // see the head of the file
    // YouTube's OWN captions, drawn by YouTube inside the frame. The option names are the API's "captions" module;
    // the answer with the track list is NOT VERIFIED (it is searched for in whatever the player sends back).
    eng.cc = {
      list() {
        cmd('loadModule', ['captions']);
        cmd('getOption', ['captions', 'tracklist']);
        return new Promise((res) => {
          let n = 0;
          const h = b.every(150, () => {
            if (capInfo || ++n > 12 || st.dead) { b.stop(h); res((capInfo || []).map((x) => ({lang: String(x.languageCode || ''), label: String(x.displayName || x.languageName || x.languageCode || '')})).filter((x) => x.lang)); }
          });
        });
      },
      set(lang, to) {
        cmd('loadModule', ['captions']);
        const tr = {languageCode: String(lang || '')};
        if (to) tr.translationLanguage = {languageCode: {he: 'iw'}[to] || String(to)};
        cmd('setOption', ['captions', 'track', tr]);
      },
      off() { cmd('setOption', ['captions', 'track', {}]); cmd('unloadModule', ['captions']); },
    };
    const destroy = eng.destroy;
    eng.destroy = () => { clearTimeout(muteCheck); destroy(); };
    b.frame.src = src;
    eng.src = src;
    return b;
  }

  // ------------------------------------------------------------ Dailymotion (the owner's Player, official iframe embed)
  function dailymotion(id, hostEl, opts) {
    const b = base('dailymotion', id, hostEl, opts), eng = b.eng, st = b.st;
    const src = dmSrc(id, {pid: opts.pid, muted: st.muted, start: st.t});
    let origin = '', apiReady = false, queue = [], silent = null;
    const send = (command, parameters) => {
      if (eng.basic) return;
      if (!apiReady) { queue.push([command, parameters]); return; }
      try { b.frame.contentWindow.postMessage(JSON.stringify({command, parameters: parameters || []}), origin); } catch (e) { /* the frame is gone */ }
    };
    const num = (v) => { const n = Number(v); return isFinite(n) ? n : NaN; };
    eng._msg = (e) => {
      if (DM_ORIGINS.indexOf(e.origin) < 0 || typeof e.data !== 'string' || eng.basic) return;
      let d;
      if (e.data.charAt(0) === '{') { try { d = JSON.parse(e.data); } catch (err) { return; } } else d = qsDecode(e.data);
      if (!d || !d.event || (!apiReady && d.event !== 'apiready')) return;     // only a player that announced itself is listened to
      origin = origin || e.origin;
      if (silent) { b.stop(silent); silent = null; }
      switch (d.event) {
        case 'apiready': apiReady = true; queue.splice(0).forEach((q) => send(q[0], q[1])); b.set.ready(); break;
        case 'durationchange': { const n = num(d.duration); if (n > 0) st.dur = n; break; }
        case 'timeupdate': case 'seeked': case 'seeking': { const n = num(d.time); if (n >= 0 && !st.ad) b.setT(n); break; }
        case 'playing': st.ad = false; b.set.playing(); break;
        case 'pause': b.set.pause(); break;
        case 'waiting': b.set.buffering(); break;
        case 'rebuffer': if (truthy(d.rebuffering)) b.set.buffering(); else if (st.buffering) b.set.playing(); break;
        case 'video_end': case 'end': b.set.ended(); break;
        case 'ad_start': b.freeze(); st.ad = true; b.emit('ad', true); break;
        case 'ad_end': st.ad = false; b.setT(st.t); b.emit('ad', false); break;
        case 'volumechange': { const v = num(d.volume); if (v >= 0) st.vol = Math.min(1, v); st.muted = truthy(d.muted); b.emit('volume', {volume: st.vol, muted: st.muted}); break; }
        case 'qualitiesavailable': st.quals = listOf(d.qualities); b.emit('qualities', st.quals.slice()); break;
        case 'qualitychange': st.qual = String(d.quality || ''); break;
        case 'error': b.set.error(d.code || ''); break;
        default: break;
      }
    };
    // the frame loaded and announced nothing (the documented iframe has no script control): Dailymotion's own
    // buttons, in our frame. A frame that never loads never gets here: create() ends it with 'emb_dm_noanswer'.
    const basic = () => {
      eng.basic = true; queue = [];
      eng.basicText = text('emb_basic');         // (the 'basic' event below comes before create() resolves: the host reads the flag)
      eng.direct(true, 'basic');
      b.set.ready();
      b.emit('basic', {text: text('emb_basic')});
    };
    b.frame.addEventListener('load', () => {
      if (st.dead || apiReady || eng.basic || silent) return;
      const at = Date.now();
      silent = b.every(100, () => {
        if (Date.now() - at < cfg.dmApiMs) return;
        b.stop(silent); silent = null;
        if (!apiReady && !st.dead) basic();
      });
    });
    eng.play = () => { st.want = true; send('play'); };
    eng.pause = () => { st.want = false; send('pause'); };
    eng.seek = (sec) => { sec = Math.max(0, +sec || 0); send('seek', [sec]); b.setT(sec); st.ended = false; b.emit('time', sec); };
    eng.setRate = () => false;                    // the protocol has no speed command
    eng.setVolume = (v) => { v = Math.max(0, Math.min(1, +v || 0)); st.vol = v; send('volume', [v]); };
    eng.mute = (on) => { st.muted = !!on; send('muted', [!!on]); };
    eng.setQuality = (q) => { if (st.quals.indexOf(String(q)) < 0) return false; send('quality', [String(q)]); return true; };
    // subtitle files the video's owner published, from Dailymotion's public Data API (no key)
    eng.captions = () => {
      if (typeof G.fetch !== 'function') return Promise.resolve([]);
      return G.fetch(DM_API + 'video/' + encodeURIComponent(id) + '/subtitles?fields=id,language,language_label,url&limit=50', {credentials: 'omit'})
        .then((r) => (r && r.ok ? r.json() : null))
        .then((j) => ((j && j.list) || []).filter((x) => x && /^https:\/\//i.test(x.url || '')).map((x) => ({lang: String(x.language || '').slice(0, 2).toLowerCase(),
          label: String(x.language_label || x.language || ''), url: x.url})))
        .catch(() => []);
    };
    eng.cc = {list: () => Promise.resolve([]), set: (lang) => send('subtitle', [String(lang || '')]), off: () => send('subtitle', [''])};
    b.frame.src = src;
    eng.src = src;
    return b;
  }

  // ------------------------------------------------------------ Google Drive / MEGA: no script control, always "basic"
  function driveFrame(kind, id, hostEl, opts) {
    const b = base(kind, id, hostEl, opts), eng = b.eng, none = () => {};
    b.frame.setAttribute('referrerpolicy', 'no-referrer');
    let at = 0;                                      // Back keeps working: only OK / Play of a remote or a keyboard steps into the drive's own buttons
    b.frame.addEventListener('load', () => { if (b.st.dead || eng.basic) return; eng.basic = true; eng.direct(true, 'basic'); b.set.ready(); b.emit('basic', {}); at = Date.now(); });
    eng.play = () => { if (at && Date.now() - at > 800) try { b.frame.focus(); } catch (e) { /* no focus */ } };
    eng.pause = eng.seek = eng.setVolume = eng.mute = none;
    eng.setRate = eng.setQuality = () => false;
    eng.captions = () => Promise.resolve([]);
    eng.cc = {list: () => Promise.resolve([]), set: none, off: none};
    b.frame.src = eng.src = driveSrc(kind, id);
    return b;
  }

  // ------------------------------------------------------------ create
  function create(kind, id, hostEl, opts) {
    opts = Object.assign({}, opts || {});
    if (!valid(kind, id)) return Promise.reject(Object.assign(new Error('embed: bad id'), {reason: 'gone', text: reasonText(kind, 'gone')}));
    if (!hostEl || typeof hostEl.appendChild !== 'function') return Promise.reject(new Error('embed: no host'));
    // Dailymotion plays only through the owner's own Player: without its id there is nothing to show
    if (kind === 'dailymotion' && !(dmPlayerId(opts.pid) || dmPid())) {
      return Promise.reject(Object.assign(new Error('embed: need_pid'), {kind, code: 'need_pid', reason: 'need_pid', text: text('emb_need_pid'), message: text('emb_need_pid')}));
    }
    // 10.0.9: YouTube Premium in the apps: the video opens in the YouTube app (signed in there = no ads). A main-frame
    // navigation to youtube.com is handed to the system by both shells (Android openExternal, iOS openOutside), so
    // the page stays where it is.
    if (kind === 'youtube' && ytPremium() && inShell() && !opts.noApp) {
      const lm = YT_LIST.exec(String(id));
      const url = lm ? 'https://www.youtube.com/playlist?list=' + encodeURIComponent(lm[1]) : 'https://www.youtube.com/watch?v=' + encodeURIComponent(String(id)) + (+opts.start > 0 ? '&t=' + Math.floor(+opts.start) + 's' : '');
      try { G.location.href = url; } catch (e) { /* no window (tests) */ }
      return Promise.reject(Object.assign(new Error('embed: premium_app'), {kind, code: 'premium_app', reason: 'premium_app', text: text('emb_premium_app'), message: text('emb_premium_app'), url}));
    }
    if (opts.muted == null) opts.muted = startMuted();       // iPhone / iPad / Android WebView start only without sound; "tap for sound" follows
    const asked = startAsk.get(kind + ':' + id);
    startAsk.delete(kind + ':' + id);
    if (!(+opts.start > 0) && asked > 0) opts.start = asked;   // no resume point: the time the link itself asked for
    const b = DRIVE[kind] ? driveFrame(kind, String(id), hostEl, opts) : (kind === 'youtube' ? youtube : dailymotion)(String(id), hostEl, opts);
    const eng = b.eng;
    hostEl.appendChild(eng.el);
    return new Promise((resolve, reject) => {
      let done = false;
      const fail = (err) => {
        if (done) return;
        done = true; clearTimeout(tm);
        const e = Object.assign(new Error('embed: ' + err.reason), err);
        eng.destroy();
        reject(e);
      };
      const tm = setTimeout(() => fail({kind, code: 'timeout', reason: 'timeout', text: kind === 'dailymotion' ? text('emb_dm_noanswer') : reasonText(kind, 'timeout')}), cfg.readyMs);
      eng.on('error', (err) => fail(err));
      eng.on('ready', () => {
        if (done) return;
        done = true; clearTimeout(tm);
        // autoplay refused (no picture and no buffering a while after "ready"; iPhone with sound): only a tap INSIDE the
        // frame can start it, so the shield steps aside until the picture runs, and the player is told
        // (a video that still buffers is given three times as long before it is called refused)
        let t = 0;
        const born = Date.now();
        const check = () => {
          if (b.st.dead || b.st.started || eng.basic) return;
          if (b.st.buffering && Date.now() - born < cfg.blockedMs * 3) { t = setTimeout(check, 500); return; }
          eng.direct(true, 'blocked');
          b.emit('blocked', {text: text('emb_blocked'), muted: b.st.muted});
        };
        t = setTimeout(check, cfg.blockedMs);
        const destroy = eng.destroy;
        eng.destroy = () => { clearTimeout(t); destroy(); };
        resolve(eng);
      });
    });
  }

  // ------------------------------------------------------------ open: the one way my pages start an embed
  // o = {kind, id, start, title, sub, poster, resumeKey, history, meta, alt, live}
  function open(o) {
    const TN = G.TN;
    const ask = TN && typeof TN.provider === 'function' ? Promise.resolve().then(() => TN.provider('player')).catch(() => null) : Promise.resolve(null);
    return ask.then((pl) => {
      if (pl && typeof pl.open === 'function' && pl.embed !== false) {
        const req = {embed: {kind: o.kind, id: o.id, start: o.start || 0}, title: o.title || NAME[o.kind], sub: o.sub || '', poster: o.poster || '',
          resumeKey: o.resumeKey || '', history: o.history || null, meta: o.meta || null, live: !!o.live};
        if (typeof o.alt === 'function') { req.alt = o.alt; req.autoAlt = true; }     // cannot play here: the next result by itself
        if (o.start > 0) startAsk.set(o.kind + ':' + o.id, +o.start);
        return pl.open(req);
      }
      if (o.history && TN && TN.noteHistory) TN.noteHistory(o.history);
      return mini(o);
    });
  }
  // the small host: only when the player module is not there. Play / pause, a seek bar, sound, speed, messages.
  function mini(o) {
    const TN = G.TN, doc = G.document;
    const esc = TN.esc;
    const sheet = TN.modal('<div class="player emb-mini" id="emb_stage"></div><div class="links" id="emb_bar"></div>' +
      '<p class="hint" id="emb_st" role="status"></p><h2 dir="auto">' + esc(o.title || '') + '</h2><p class="hint" dir="auto">' + esc(o.sub || '') + '</p>');
    const stage = sheet.querySelector('#emb_stage'), bar = sheet.querySelector('#emb_bar'), say = sheet.querySelector('#emb_st');
    return create(o.kind, o.id, stage, {start: o.start || 0, muted: startMuted(), lang: TN.lang ? TN.lang() : 'en'}).then((eng) => {
      if (!stage.isConnected) { eng.destroy(); return null; }
      const clock = (s) => { s = Math.max(0, Math.floor(s || 0)); const m = Math.floor(s / 60) % 60, h = Math.floor(s / 3600); return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
      const pp = TN.button('btn', text('emb_pause'), () => (eng.paused() ? eng.play() : eng.pause()));
      const snd = TN.button('btn ghost', text(eng.muted() ? 'emb_unmute' : 'emb_mute'), () => { eng.mute(!eng.muted()); });
      const range = doc.createElement('input');
      range.type = 'range'; range.min = '0'; range.max = '1000'; range.value = '0'; range.style.flex = '1 1 160px';
      range.setAttribute('aria-label', o.title || NAME[o.kind]);
      const tm = doc.createElement('span');
      tm.className = 'tag';
      let drag = false;
      range.addEventListener('input', () => { drag = true; });
      range.addEventListener('change', () => { drag = false; if (eng.duration() > 0) eng.seek(eng.duration() * Number(range.value) / 1000); });
      bar.append(pp, range, tm, snd);
      if (eng.rates().length > 1) {
        const sp = doc.createElement('select');
        sp.setAttribute('aria-label', text('emb_speed'));
        eng.rates().forEach((r) => { const op = doc.createElement('option'); op.value = String(r); op.textContent = r + '×'; if (r === 1) op.selected = true; sp.append(op); });
        sp.addEventListener('change', () => eng.setRate(Number(sp.value)));
        bar.append(sp);
      }
      if (typeof o.alt === 'function') bar.append(TN.button('btn ghost', text('emb_next'), () => { eng.destroy(); o.alt(); }));
      const paint = () => {
        const d = eng.duration(), t = eng.time();
        if (!drag && d > 0) range.value = String(Math.round(t / d * 1000));
        tm.textContent = clock(t) + (d > 0 ? ' / ' + clock(d) : '');
        pp.textContent = text(eng.paused() ? 'emb_play' : 'emb_pause');
        snd.textContent = text(eng.muted() ? 'emb_unmute' : 'emb_mute');
      };
      const h = setInterval(() => { if (!stage.isConnected) { clearInterval(h); eng.destroy(); return; } paint(); }, 500);
      eng.on('error', (e) => { say.textContent = e.text; if (typeof o.alt === 'function') { eng.destroy(); clearInterval(h); o.alt(e); } });
      eng.on('needgesture', (e) => { say.textContent = e.text; });
      eng.on('blocked', (e) => { say.textContent = e.text; });
      const basic = (e) => { say.textContent = (e && e.text) || eng.basicText || text('emb_basic'); bar.hidden = true; };
      eng.on('basic', basic);
      if (eng.basic) basic();
      eng.on('playing', () => { if (!eng.basic) say.textContent = eng.muted() ? text('emb_sound') : ''; });
      if (eng.muted()) say.textContent = text('emb_sound');
      return eng;
    }, (err) => {
      if (stage.isConnected) { stage.hidden = true; say.className = 'msg'; say.textContent = (err && err.text) || text('emb_failed', NAME[o.kind]); }
      if (typeof o.alt === 'function' && err && err.reason !== 'timeout') o.alt(err);
      return null;
    });
  }

  const api = {ytPremium, ytOrigin, ytMeta, _isoDur: isoDur, _metaMemo: metaMemo, can, create, open, mini, text, reason, parse, cfg, TEXTS, NAME, dmReady, dmPlayerId, dmSrc, _qsDecode: qsDecode};
  if (typeof module === 'object' && module.exports) module.exports = api;
  G.TNEmbed = api;
})(typeof self !== 'undefined' ? self : globalThis);
