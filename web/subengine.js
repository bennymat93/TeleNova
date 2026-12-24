'use strict';
// V7.0 AI subtitle engine (design700 D1, D2-A, D3-D6; addendum M, Q, W, T, L). One engine per page; the player (B)
// starts it, gates play() on its 'state' events and draws the UI from them. The engine NEVER pauses or plays the video:
// it only reads the clock. Pause = work ahead (read-only), polish in idle time.
//
// ---------------------------------------------------------------- PUBLIC API (self.TNSubEngine; require()-able)
//   start(ctx) -> Promise<state>   ctx = {video | clock() -> s, src, kind: 'file'|'hls'|'live'|'embed',
//                                         (11.6.0: hold.full = the whole video before playback, hold.fullMaxMs its cap;
//                                         state.full says the hold waits for that, state.eta counts down to it)
//                                         lang: {src: 'auto'|'en'..., dst: 'he'...}, titleId, hold: {maxMs: 15000, strict},
//                                         hls?, duration?, title?, meta? {title, year, genre, cast}, textCues? [{start, end, text}]
//                                         (a text source: found / built-in foreign subtitle - no hearing needed),
//                                         ytUrl? (a PUBLIC YouTube video for Gemini, D7), track? (a TextTrack to write),
//                                         show? (default true: the track is set 'showing'), playing?() -> bool, nativeBuf?() -> s}
//   stop()                         ends the run; the engine's cues leave the track (a channel change leaves nothing)
//   state() -> {phase: 'off'|'preroll'|'on'|'refining'|'error', ready, pct, eta, lead, level, model, provider, libShare,
//               k, kind, src, dst, srcLang, liveLead, msg, err: {code, text} | null, recover: [{t, what, act, text}], miss, track}
//   on(evt, fn) -> off()           evt: 'state' (state()), 'progress' ({pct, a, b, code, text}), 'cue' ({id, s, e, t, q}),
//                                  'recover' ({what, act, text, model})
//   setLang(dst)                   change target mid-play: starts at the current position, the previous language stays cached
//   backToLive()                   T: the player drops the time-shift; state.liveLead -> 0 (lines then lag slightly)
//   cuesAt(t) -> [{s, e, t}]       for a clock-only overlay (embedded players)
//   useText(cues, {lang}) -> Promise<false | {off, hits}>   11.6.0: a found subtitle becomes the source (checked and shifted)
//   warm(ctx, {asr}) / unwarm()     11.4.x: the head start at the link pick; 23/12: unwarm() drops it (its sound read stops)
//   11.6.0: the cache entry of the title may come from another link: its lines are checked against this video (hearAt +
//   TNAiCache.match) and shifted, or dropped; a run with no finished unit for 90 s while work was asked is reset from
//   what it has (twice per video), then state.err {code: 'stalled'} with the viewer's choice
//   create(deps) -> a separate engine (tests): deps = {ai, af, cache, lib, keys, now() ms, every(fn, ms) -> stop, VTTCue}
// Consumes defensively: TNAI (ai.js route/hedge/asr/translateRole/polishLines/freeTranslate), TNAudioFetch, TNAiCache,
// TNLib.lookup/put (builder L; missing -> no library), TNAICTX.Context, TNSubs.own.
(function (G) {
  if (G.TNSubEngine) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNSubEngine; return; }

  const TX = {
    he: {asr: 'מתמלל דקות %a–%b…', tr: 'מתרגם דקות %a–%b…', ready: 'מוכן', lib: '%p% מהספרייה', noear: 'תמלול מהקול דורש מפתח Gemini (מפתח Claude מתרגם טקסט בלבד). כתוביות טקסט ממשיכות.', rdcap: 'הגיעה מגבלת הקריאה מ-Real-Debrid לכותר הזה - תרגום מהקול נעצר (כתוביות טקסט ממשיכות אם יש).', earwait: 'Gemini עמוס כרגע (מגבלת קצב) - ננסה שוב בעוד דקה.',
      nokey: 'צריך מפתח Gemini או Claude: חשבונות ושירותים',
      nokeyapp: 'לאפליקציה יש הגדרות משלה: מפתח שהוזן באתר לא מגיע אליה לבד - הזינו אותו כאן, או העבירו מהאתר דרך הגדרות ← העברה וסנכרון.', cannot: 'אי אפשר לקרוא את הקול של הסרטון הזה כאן. נסו באפליקציה.', embed: 'בנגן מוטמע אפשר לתרגם רק מכתוביות שיש לסרטון.',
      offline: 'אין חיבור - ממשיך כשהחיבור יחזור', free: 'תרגום חינמי זמני - ישודרג כשהמכסה תחזור', hedge: 'איטי - נשלח גם למודל אחר', park: 'מודל הושבת לזמן קצר', invalid: 'תשובה פגומה - מתורגם מחדש',
      fast: 'הקדמה קטנה - עובר לשכבה המהירה', back: 'חוזר לאיכות', reattach: 'הכתוביות חוברו מחדש', restart: 'המנוע הופעל מחדש (העבודה נשמרה)', quota: 'מכסה - עובר למפתח/מודל הבא', online: 'החיבור חזר'},
    en: {asr: 'Transcribing minutes %a–%b…', tr: 'Translating minutes %a–%b…', ready: 'Ready', lib: '%p% from the library', noear: 'Hearing the sound needs a Gemini key (a Claude key translates text only). Text subtitles go on.', rdcap: 'The Real-Debrid reading limit for this title was reached - translating from the sound stopped (text subtitles go on if any).', earwait: 'Gemini is busy right now (rate limit) - retrying in a minute.',
      nokey: 'Needs a Gemini or Claude key: Accounts & services',
      nokeyapp: 'The app keeps its own settings: a key entered on the website is not here by itself - enter it here, or move it from the site with Settings > Transfer & Sync.', cannot: 'The sound of this video cannot be read here. Try the app.', embed: 'In an embedded player only the video’s own captions can be translated.',
      offline: 'Offline - going on when the connection is back', free: 'Temporary free translation - upgraded when quota returns', hedge: 'Slow - also sent to another model', park: 'A model was parked for a while', invalid: 'A broken answer - translated again',
      fast: 'Small lead - fast tier', back: 'Back to quality', reattach: 'Subtitles re-attached', restart: 'Engine restarted (work kept)', quota: 'Quota - next key / model', online: 'Connection is back'},
    ru: {asr: 'Расшифровка минут %a–%b…', tr: 'Перевод минут %a–%b…', ready: 'Готово', lib: '%p% из библиотеки', noear: 'Для распознавания звука нужен ключ Gemini (ключ Claude переводит только текст). Текстовые субтитры работают.', rdcap: 'Достигнут лимит чтения из Real-Debrid для этого фильма - перевод по звуку остановлен (текстовые субтитры работают, если есть).', earwait: 'Gemini сейчас перегружен (лимит запросов) - повтор через минуту.',
      nokey: 'Нужен ключ Gemini или Claude: «Аккаунты и сервисы»',
      nokeyapp: 'У приложения свои настройки: ключ, введённый на сайте, сюда сам не попадает - введите его здесь или перенесите с сайта: Настройки > Перенос и синхронизация.', cannot: 'Звук этого видео здесь недоступен. Попробуйте приложение.', embed: 'Во встроенном плеере переводятся только субтитры самого видео.',
      offline: 'Нет связи - продолжу, когда она вернётся', free: 'Временный бесплатный перевод - улучшится, когда вернётся квота', hedge: 'Медленно - отправлено и другой модели', park: 'Модель временно отключена', invalid: 'Испорченный ответ - перевожу заново',
      fast: 'Мало запаса - быстрый режим', back: 'Снова качество', reattach: 'Субтитры подключены заново', restart: 'Движок перезапущен (работа сохранена)', quota: 'Квота - следующий ключ / модель', online: 'Связь вернулась'},
  };
  // 9.4.5: the watchdog's reasons (no progress for 20 s) - shown in the AI panel and the repair log
  Object.assign(TX.he, {stuck_read: 'הקול לא הגיע 20 שניות - מחליף אסטרטגיה וקורא שוב', stuck_asr: 'התמלול לא התקדם - שולח שוב (מודל/מפתח אחר)',
    rev_net: 'החיבור חזר - ממשיך מהקטע האחרון', rev_vis: 'חזרה לאפליקציה - ממשיך מהקטע האחרון', dry: 'הכתוביות כמעט נגמרו - עוצר רגע עד שיהיה מספיק', d_flood: 'טלגרם ביקש להמתין', d_queue: 'הניגון תופס את הקו', d_read: 'הקו איטי', d_error: 'שגיאת קריאה: %e', to_text: 'עובר לכתוביות טקסט בינתיים', catchup: 'תרגום מדביק…'});
  Object.assign(TX.en, {stuck_read: 'No sound for 20 s - switching strategy and reading again', stuck_asr: 'Transcription made no progress - sending again (another model / key)',
    rev_net: 'Connection back - going on from the last chunk', rev_vis: 'Back in front - going on from the last chunk', dry: 'Subtitles nearly ran out - pausing until there is enough', d_flood: 'Telegram asked to wait', d_queue: 'playback holds the line', d_read: 'slow line', d_error: 'read error: %e', to_text: 'Using text subtitles meanwhile', catchup: 'Translation catching up…'});
  Object.assign(TX.ru, {stuck_read: 'Звук не пришёл 20 с - меняю стратегию и читаю снова', stuck_asr: 'Расшифровка не продвигается - отправляю снова (другая модель / ключ)',
    rev_net: 'Связь вернулась - продолжаю с последнего куска', rev_vis: 'Снова на экране - продолжаю с последнего куска', dry: 'Субтитры почти закончились - пауза, пока не наберётся запас', d_flood: 'Telegram попросил подождать', d_queue: 'воспроизведение занимает канал', d_read: 'медленный канал', d_error: 'ошибка чтения: %e', to_text: 'Пока беру текстовые субтитры', catchup: 'Перевод догоняет…'});
  // 11.6.0 (owner 17/12): reuse of the lines already made for this title (another link of the same episode, a stuck
  // run) after checking them against this video, the automatic reset of a stuck engine, a found subtitle as the source
  Object.assign(TX.he, {resume: 'ממשיך תרגום קיים מ-%t', verify: 'בודק שהתרגום השמור תואם לסרטון…', cache_bad: 'התרגום השמור לא תואם לסרטון הזה - מתרגם מחדש',
    cache_shift: 'התרגום השמור הותאם לסרטון (%o שנ׳)', autoreset: 'התרגום נתקע - מופעל מחדש אוטומטית (%n/2)',
    stalled: 'התרגום נתקע גם אחרי הפעלה מחדש. אפשר לנסות שוב, לנגן עכשיו או בלי AI.', text_src: 'מתרגם מכתובית שנמצאה (מהיר ומדויק יותר מהקול)'});
  Object.assign(TX.en, {resume: 'Continuing the saved translation from %t', verify: 'Checking that the saved translation fits this video…', cache_bad: 'The saved translation does not fit this video - translating again',
    cache_shift: 'The saved translation was fitted to this video (%o s)', autoreset: 'The translation got stuck - restarting by itself (%n/2)',
    stalled: 'The translation is still stuck after restarting. You can try again, play now or go without AI.', text_src: 'Translating from a subtitle found for it (faster and more exact than the sound)'});
  Object.assign(TX.ru, {resume: 'Продолжаю сохранённый перевод с %t', verify: 'Проверяю, что сохранённый перевод подходит к видео…', cache_bad: 'Сохранённый перевод не подходит к этому видео - перевожу заново',
    cache_shift: 'Сохранённый перевод подогнан к этому видео (%o с)', autoreset: 'Перевод завис - перезапускаю автоматически (%n/2)',
    stalled: 'Перевод завис и после перезапуска. Можно повторить, смотреть сейчас или без ИИ.', text_src: 'Перевожу по найденным субтитрам (быстрее и точнее, чем по звуку)'});
  // 11.15: the helper Worker (hearing in the cloud instead of the PC) and the text-first check
  Object.assign(TX.he, {wk_fb: 'השמיעה בענן לא ענתה - עובר ל-Gemini', wk_cap: 'המכסה היומית החינמית של השמיעה בענן נגמרה - מתחדשת בחצות UTC (כתוביות טקסט ממשיכות).',
    wk_token: 'קוד הספרייה נדחה על ידי ה-Worker - בדקו אותו בהגדרות (חשבונות ושירותים).', text_bad: 'הכתובית שנמצאה לא תואמת לקול הסרטון - מתרגם מהקול'});
  Object.assign(TX.en, {wk_fb: 'Cloud hearing did not answer - using Gemini', wk_cap: 'The free daily cloud hearing quota is used up - it renews at 00:00 UTC (text subtitles go on).',
    wk_token: 'The Worker refused the library code - check it in Settings (Accounts & services).', text_bad: 'The subtitle found does not match this video\'s sound - translating from the sound'});
  Object.assign(TX.ru, {wk_fb: 'Облачное распознавание не ответило - перехожу на Gemini', wk_cap: 'Бесплатная дневная квота облачного распознавания исчерпана - обновится в 00:00 UTC (текстовые субтитры работают).',
    wk_token: 'Worker отклонил код библиотеки - проверьте его в настройках («Аккаунты и сервисы»).', text_bad: 'Найденные субтитры не совпадают со звуком видео - перевожу по звуку'});
  // B2: the text tools of srt.js (Asian scripts): a long Chinese / Japanese / Korean cue is cut at its marks before it is
  // translated, a right-to-left line that starts with a Latin letter or a number gets U+200F, the script of a text names its language
  const SRT = () => G.TNSrt || (typeof require === 'function' ? (() => { try { return require('./srt.js'); } catch (e) { return null; } })() : null);
  function prepCues(cues) {
    const T = SRT();
    if (!T || !T.splitCues || !Array.isArray(cues)) return cues;
    try { return T.splitCues(cues.map((c) => ({start: c.start, end: c.end, text: String(c.text || '')}))); } catch (e) { return cues; }
  }
  const rtl = (x) => { const T = SRT(); try { return T && T.rtlFix ? T.rtlFix(x) : x; } catch (e) { return x; } };
  function scriptOfCues(cues) { const T = SRT(); try { return T && T.scriptOf ? T.scriptOf(cues.slice(0, 200).map((c) => ({text: String(c.text || '')}))) : ''; } catch (e) { return ''; } }
  const uiLang = () => { try { return (G.TN && G.TN.lang && G.TN.lang()) || 'he'; } catch (e) { return 'he'; } };
  // 11.1.x: the apps keep their own storage - keys typed on the website are not in the app until moved
  const inApp = () => !!(G.TNMediaRelay || G.TeleNovaNative || G.TNShell || G.webkit && G.webkit.messageHandlers && G.webkit.messageHandlers.telenova ||
    (G.navigator && /TeleNovaApp/i.test(String(G.navigator.userAgent || ''))));
  const tx = (k, o) => String(((TX[uiLang()] || TX.en)[k]) || k).replace(/%(\w)/g, (m, x) => (o && o[x] != null ? o[x] : m));

  const READ_STUCK = 20000;                       // 9.4.5: no sound bytes for this long -> the watchdog acts
  // 9.4.8: ONE hold before playback. After it the engine never asks for a pause again: under CATCH_LEAD while playing it
  // says "catching up" (a chip), switches to the fast tier and puts the chunk at the playhead first. Only a seek into an
  // unprocessed stretch holds again, once, for that point's first chunk (SEEK_MS at most).
  const CATCH_LEAD = 8, CATCH_OFF = 30, SAFETY = 1.3, SEEK_MS = 30000;
  // 9.4.8: up to 3 units in flight (read N+1 while transcribing N while translating N-1), a short first chunk for a
  // fast start (11.2.1: 20 s), then 2.5-minute chunks; 2 s overlap on both sides (the cue midpoint decides the owner: no duplicates)
  const KMIN = 1, KMAX = 3, K0 = 3, FIRST = 20, UNIT = 150, LIVE_UNIT = 20, OVERLAP = 2, HORIZON = 1200;
  // 11.14.6 (owner's car log 23/12: 10 s from the address to the film's header on mobile data while the sound of the
  // same file was read 3 units at a time): how many sound reads may run. x = {K, gs (the governor's slots; null = no
  // governor / the text path, nothing is read), playing, wants (play was asked and the picture is not running: a start
  // or a rebuffer), starting (the picture has no data yet, ctx.starting)}. The +KMAX of a free line (paused / held by
  // the hold) never goes to a picture that is starting or rebuffering, and until the picture has its first data only
  // the first unit reads (the head start's chunk): the film's header / first frame come first, the hold waits for
  // both either way. -> units in flight
  const START_MS = 20000;                         // a picture that never reports data does not slow the sound past this
  function readSlots(x) {
    const K = Number(x && x.K) || KMIN;
    if (!x || x.gs == null) return Math.min(K, KMAX);
    if (x.gs === 0) return 0;
    if (x.starting) return Math.min(K, 1);
    return Math.min(K, x.gs + (x.playing || x.wants ? 0 : KMAX));
  }
  const IDLE_BACKOFF = 30000;                     // 7.0: a paused refine pass that raised nothing waits this long
  const PROTECT_BEFORE = 1, PROTECT_AFTER = 30;
  // 11.6.0: the automatic reset: no unit finished for STALL_MS while work was in flight or failing (network up, no quota
  // wait, no final reason) -> the run starts again from what it has; AUTO_MAX times per video (the n-th after
  // AUTO_GAP * (n - 1) more), then the error with the viewer's choice
  const STALL_MS = 90000, AUTO_MAX = 2, AUTO_GAP = 30000;
  const mmss = (x) => { x = Math.max(0, Math.floor(x)); const h = Math.floor(x / 3600), m = Math.floor(x / 60) % 60, z = (n) => (n < 10 ? '0' : '') + n; return (h ? h + ':' + z(m) : m) + ':' + z(x % 60); };
  // 11.6.0: the whole-video hold (ctx.hold.full, the player's pre-roll; owner 16/12): playback starts by itself only when
  // the lines are ready from the start point to the last second. FULL_RATE0 = the throughput assumed (media s per wall s)
  // before this page measured one; FULL_MS = the hold's own cap when the player gives none
  const FULL_RATE0 = 8, FULL_MS = 4 * 3600000;
  let fullRate0 = 0;                              // learned at the end of the last whole-video hold of this page

  // 7.0.2: Gemini on a YouTube clip (video_metadata start/end offset) may answer in the clip's clock (0..len) or in
  // the video's clock (from..to). cues -> the same cues in the CLIP clock. The form most lines fit decides; a tie
  // (from near 0, both fit) keeps them as they are (relative).
  function clipTimes(cues, from, to) {
    const len = to - from, list = cues || [];
    if (!(from > 0) || !list.length) return list;
    const fitsRel = list.filter((c) => c.s >= -1 && c.s <= len + 2).length;
    const fitsAbs = list.filter((c) => c.s >= from - 2 && c.s <= to + 2).length;
    if (fitsAbs > fitsRel) return list.map((c) => Object.assign({}, c, {s: c.s - from, e: c.e - from}));
    return list.filter((c) => c.s >= -1 && c.s <= len + 2);
  }

  // ---------------------------------------------------------------- 11.15: the helper Worker as the AI engine
  // (owner's choice 24/12 "Cloudflare Worker"; worker/ai.js; docs/WORKER_AI_SETUP.md). The Worker hears with Workers AI
  // Whisper large-v3-turbo (the same model the PC ran) and can translate with Workers AI (Gemma 4 26B); the shared
  // library (/tlib) keeps lines, series sheets and whole-title files for every device. One secret: the library token
  // (TLIB_TOKEN), typed ONCE on a device (or moved with Settings > Transfer & Sync, which carries this device's bn_*
  // stores sealed); kept in this device's store 'wk_token' (bn_wk_token: never in the synced settings document, never in
  // an address). Off (null everywhere) until a token is typed AND /status answers. Order of use (research 24/12):
  //   hearing      Worker Whisper -> Gemini (the viewer's key) -> the PC server (player.js viaServer, when typed)
  //   translation  the viewer's Claude / Gemini key (better Hebrew) -> Worker /tr -> the free gtx fallback
  // makeWorker(o): o = {fetch, base() -> url, token() -> text, setToken(t), now() ms} (tests); defaults read the page.
  const WK_BUILTIN = 'https://telenova-helper.hmi-analyzer.workers.dev';
  const WKTX = {
    he: {title: 'תרגום AI בענן (ה-Worker שלך)', hint: 'קוד הספרייה (TLIB_TOKEN) שהגדרת ב-Cloudflare. מזינים פעם אחת; למכשיר אחר מעבירים בהגדרות ← העברה וסנכרון. בלי קוד – המפתחות שלך / המחשב כמו קודם.',
      ph: 'קוד הספרייה', save: 'שמירה', check: 'בדיקה', clear: 'מחיקת הקוד', none: 'לא מוגדר', off: 'ה-Worker לא מוכן (לא הותקן או בלי TLIB_TOKEN)', token: 'הקוד שגוי',
      locked: 'יותר מדי ניסיונות שגויים מהרשת הזו – נסו שוב בעוד 10 דקות', net: 'אין תשובה מה-Worker', ok: 'פועל · שמיעה %a · תרגום %t · ספרייה %l · נשארו היום %n מתוך %c נוירונים', yes: 'כן', no: 'לא',
      cap: 'המכסה היומית החינמית של השמיעה בענן נגמרה (מתחדשת ב-%h)', saved: 'נשמר'},
    en: {title: 'Cloud AI translation (your Worker)', hint: 'The library code (TLIB_TOKEN) you set in Cloudflare. Type it once; move it to another device with Settings > Transfer & Sync. Without it: your keys / the PC as before.',
      ph: 'Library code', save: 'Save', check: 'Check', clear: 'Remove the code', none: 'Not set', off: 'The Worker is not ready (not deployed, or no TLIB_TOKEN)', token: 'Wrong code',
      locked: 'Too many wrong tries from this network - try again in 10 minutes', net: 'No answer from the Worker', ok: 'On · hearing %a · translation %t · library %l · %n of %c neurons left today', yes: 'yes', no: 'no',
      cap: 'The free daily cloud hearing quota is used up (renews at %h)', saved: 'Saved'},
    ru: {title: 'Облачный ИИ-перевод (ваш Worker)', hint: 'Код библиотеки (TLIB_TOKEN), заданный в Cloudflare. Вводится один раз; на другое устройство - Настройки > Перенос и синхронизация. Без кода - ваши ключи / ПК, как раньше.',
      ph: 'Код библиотеки', save: 'Сохранить', check: 'Проверить', clear: 'Удалить код', none: 'Не задан', off: 'Worker не готов (не развёрнут или нет TLIB_TOKEN)', token: 'Неверный код',
      locked: 'Слишком много неверных попыток из этой сети - повторите через 10 минут', net: 'Worker не отвечает', ok: 'Работает · слух %a · перевод %t · библиотека %l · осталось %n из %c нейронов на сегодня', yes: 'да', no: 'нет',
      cap: 'Бесплатная дневная квота облачного распознавания исчерпана (обновится в %h)', saved: 'Сохранено'},
  };
  const fnv = (s) => { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };
  function b64of(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return G.btoa ? G.btoa(s) : Buffer.from(s, 'binary').toString('base64');
  }
  // a chunk too big for one /asr call, cut where the format allows it without decoding: ADTS AAC at frame boundaries,
  // a 16-bit WAV at sample boundaries. -> [{bytes, off (s), dur (s)}] | null (cannot be cut: Gemini takes that chunk)
  function splitAudio(audio, maxRaw) {
    const d = audio.bytes;
    if (!d || d.length <= maxRaw) return [{bytes: d, off: 0, dur: audio.dur}];
    const mime = String(audio.mime || '');
    if (/aac/.test(mime)) {
      const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
      const out = [];
      let p = 0, start = 0, t = 0, t0 = 0;
      while (p + 7 <= d.length) {
        if (d[p] !== 0xff || (d[p + 1] & 0xf6) !== 0xf0) return null;
        const len = ((d[p + 3] & 3) << 11) | (d[p + 4] << 3) | (d[p + 5] >> 5), rate = RATES[(d[p + 2] >> 2) & 15] || 48000;
        if (len < 7) return null;
        if (p + len - start > maxRaw && p > start) { out.push({bytes: d.subarray(start, p), off: t0, dur: t - t0}); start = p; t0 = t; }
        p += len; t += 1024 / rate;
      }
      out.push({bytes: d.subarray(start, Math.min(p, d.length)), off: t0, dur: t - t0});
      return out;
    }
    if (/wav/.test(mime) && d.length > 44 && d[0] === 0x52 && d[8] === 0x57) {
      const dv = new DataView(d.buffer, d.byteOffset, d.byteLength), ch = dv.getUint16(22, true), rate = dv.getUint32(24, true), bps = dv.getUint16(34, true);
      if (bps !== 16 || !rate || !ch) return null;
      const frame = 2 * ch, per = Math.floor((maxRaw - 44) / frame) * frame, out = [];
      for (let a = 44; a < d.length; a += per) {
        const body = d.subarray(a, Math.min(d.length, a + per)), w = new Uint8Array(44 + body.length);
        w.set(d.subarray(0, 44)); w.set(body, 44);
        const wv = new DataView(w.buffer);
        wv.setUint32(4, 36 + body.length, true); wv.setUint32(40, body.length, true);
        out.push({bytes: w, off: (a - 44) / frame / rate, dur: body.length / frame / rate});
      }
      return out;
    }
    return null;
  }
  function makeWorker(o) {
    o = o || {};
    const now = o.now || (() => Date.now());
    const F = (u, init) => (o.fetch || G.fetch)(u, init);
    const T = () => G.TN || null;
    const base = () => {
      if (o.base) return String(o.base() || '').replace(/\/+$/, '');
      let h = '';
      try { const t = T(); h = t && t.settings && t.settings.helper ? String(t.settings.helper() || '') : ''; } catch (e) { h = ''; }
      return (/^https:\/\//.test(h) && !/\.invalid(\/|$)/.test(h) ? h : WK_BUILTIN).replace(/\/+$/, '');
    };
    const token = () => {
      if (o.token) return String(o.token() || '');
      try { const t = T(); if (!t) return ''; const v = t.get ? t.get('wk_token', '') : ''; if (v) return String(v); return String((t.settings && t.settings.get && t.settings.get('tlib_token', '')) || ''); } catch (e) { return ''; }
    };
    const setToken = (v) => { if (o.setToken) return o.setToken(v); try { const t = T(); if (t && t.put) t.put('wk_token', String(v || '').trim()); } catch (e) { /* storage */ } };
    let st = null, stAt = 0, stP = null;
    const configured = () => token().length >= 16;
    function forget() { st = null; stAt = 0; stP = null; }
    // GET /status -> {ok, asr, tr, lib, left, cap, reset, maxBytes, maxSec, err}; 10 min when it answered, 1 min when not
    async function status(force) {
      if (!configured()) return {ok: false, err: 'none'};
      if (!force && st && now() - stAt < (st.ok ? 600000 : 60000)) return st;
      if (stP) return stP;
      stP = (async () => {
        let res;
        try {
          const r = await F(base() + '/status', {headers: {'x-tlib-token': token()}, cache: 'no-store', credentials: 'omit'});
          const j = await r.json().catch(() => ({}));
          res = r.ok && j && j.ok ? Object.assign({ok: true}, j) : {ok: false, err: r.status === 401 ? 'token' : r.status === 429 ? (j.error === 'locked' ? 'locked' : 'busy') : r.status === 404 ? 'off' : 'net'};
        } catch (e) { res = {ok: false, err: 'net'}; }
        st = res; stAt = now(); stP = null;
        return res;
      })();
      return stP;
    }
    // the cached answer within ms (a slow Worker never holds a start longer)
    async function ready(ms) {
      if (!configured()) return null;
      let t = null;
      const s = await Promise.race([status(false), new Promise((ok) => { t = setTimeout(() => ok(null), ms || 4000); })]).finally(() => clearTimeout(t));
      return s && s.ok ? s : null;
    }
    const readySync = () => (st && st.ok && now() - stAt < 1800000 ? st : null);
    const err = (code, extra) => Object.assign(new Error('worker: ' + code), {code, provider: 'worker'}, extra || {});
    async function call(path, init, signal, ms) {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms || 60000);
      const off = () => ctl.abort();
      if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', off, {once: true}); }
      let r;
      try { r = await F(base() + path, Object.assign({credentials: 'omit', cache: 'no-store', signal: ctl.signal}, init)); }
      catch (e) {
        if (signal && signal.aborted) throw Object.assign(new Error('aborted'), {name: 'AbortError', code: 'aborted'});
        throw err(ctl.signal.aborted ? 'timeout' : 'server');
      } finally { clearTimeout(tm); if (signal) signal.removeEventListener('abort', off); }
      const j = await r.json().catch(() => ({}));
      if (r.ok) return j;
      if (r.status === 401) { if (st) st = {ok: false, err: 'token'}; stAt = now(); throw err('wktoken'); }
      if (r.status === 429) throw err(j.error === 'cap' ? 'wkcap' : 'rate', {wait: (Number(r.headers.get('retry-after')) || Number(j.reset) || 60) * 1000});
      if (r.status === 413) throw err('wkbig');
      if (r.status === 404 || r.status === 503) { forget(); throw err('wkoff'); }
      throw err('server');
    }
    // audio {mime, bytes, start, dur} -> {cues: [{s, e, text, ...}], lang, provider: 'worker', model} (times inside the chunk)
    async function asr(audio, a) {
      a = a || {};
      const s = readySync() || await ready(4000);
      if (!s || !s.asr) throw err('wkoff');
      if (!audio || !audio.bytes || !audio.bytes.length) throw err('wkbig');
      const maxRaw = Math.floor(((s.maxBytes || 12582912) - 64) * 3 / 4);
      const parts = splitAudio(audio, Math.min(maxRaw, 9 * 1024 * 1024));
      if (!parts) throw err('wkbig');
      const prompt = [a.title ? String(a.title).slice(0, 120) + '.' : ''].concat((a.prev || []).slice(-2).map((x) => String(x).slice(0, 160))).filter(Boolean).join(' ').slice(0, 600);
      const out = [];
      let lang = '';
      for (const p of parts) {
        const q = '/asr?dur=' + Math.max(1, Math.round((p.dur || audio.dur || 0) * 10) / 10) + '&mime=' + encodeURIComponent(audio.mime || '') +
          (/^[a-z]{2}$/.test(String(a.lang || '')) ? '&lang=' + a.lang : '') + (a.fast ? '&fast=1' : '');
        const j = await call(q, {method: 'POST', headers: {'x-tlib-token': token(), 'content-type': 'text/plain', 'x-tn-prompt': encodeURIComponent(prompt)}, body: b64of(p.bytes)}, a.signal, a.timeout || 90000);
        lang = lang || String(j.lang || '');
        for (const c of j.cues || []) out.push({s: c.s + p.off, e: c.e + p.off, text: String(c.text || ''), spk: '', sg: '?', to: '', tg: '?', c: isFinite(c.c) ? c.c : 0.8, t: null});
        if (st && j.cap) { st.left = Math.max(0, Math.round(j.cap - j.used)); }
      }
      return {cues: out, lang, provider: 'worker', model: 'whisper-large-v3-turbo', worker: true};
    }
    // lines -> {lines: [text | null], provider: 'worker', model} in batches of 60
    async function tr(lines, dst, a) {
      a = a || {};
      const s = readySync() || await ready(4000);
      if (!s || !s.tr) throw err('wkoff');
      const out = [];
      let model = '';
      for (let i = 0; i < lines.length; i += 60) {
        const part = lines.slice(i, i + 60), pick = (x) => (Array.isArray(x) ? x.slice(i, i + 60).map((y) => String(y || '')) : undefined);
        const body = {dst, src: /^[a-z]{2}$/.test(String(a.src || '')) ? a.src : '', lines: part.map((x) => String(x == null ? '' : x)), tags: pick(a.tags), hints: pick(a.hints),
          context: String(a.context || '').slice(0, 6000), series: a.series || ''};
        const j = await call('/tr', {method: 'POST', headers: {'x-tlib-token': token(), 'content-type': 'application/json'}, body: JSON.stringify(body)}, a.signal, a.timeout || 60000);
        model = j.model || model;
        for (let k = 0; k < part.length; k++) out.push(j.lines && j.lines[k] != null ? String(j.lines[k]) : null);
      }
      return {lines: out, provider: 'worker', model: String(model).replace(/^@cf\/[\w.-]+\//, '')};
    }
    // the shared whole-title file (the cross-device aicache): title + target language, the title id hashed
    const tiOf = (titleId) => fnv(String(titleId));
    async function titleGet(titleId, dst, signal) {
      const s = readySync();
      if (!s || !s.lib || !titleId) return null;
      try {
        const j = await call('/tlib/title?ti=' + tiOf(titleId) + '&pair=en%3E' + dst, {headers: {'x-tlib-token': token()}}, signal, 5000);
        return j && Array.isArray(j.cues) && j.cues.length ? j : null;
      } catch (e) { return null; }
    }
    async function titlePut(titleId, dst, file) {
      const s = readySync();
      if (!s || !s.lib || !titleId || !file || !Array.isArray(file.cues) || !file.cues.length) return false;
      try { const j = await call('/tlib/title?ti=' + tiOf(titleId) + '&pair=en%3E' + dst, {method: 'PUT', headers: {'x-tlib-token': token(), 'content-type': 'application/json'}, body: JSON.stringify(file)}, null, 15000); return !!(j && j.ok); }
      catch (e) { return false; }
    }
    // this run's lines -> the shared library (worker/tlib.js /tlib/push: merged there, never replacing a human line)
    async function push(pair, entries) {
      const s = readySync();
      if (!s || !s.lib || !Array.isArray(entries) || !entries.length) return false;
      try { await call('/tlib/push', {method: 'POST', headers: {'x-tlib-token': token(), 'content-type': 'application/json'}, body: JSON.stringify({pair, entries: entries.slice(0, 200)})}, null, 15000); return true; }
      catch (e) { return false; }
    }
    // the settings row (mounted by tmem.js mountUi in Accounts & services, and usable anywhere)
    function mountUi(el, u) {
      u = u || {};
      const D = G.document;
      if (!el || !D) return null;
      const L = String(u.lang || (T() && T().lang && T().lang()) || 'he').slice(0, 2), x = WKTX[L] || WKTX.en;
      const box = D.createElement('div'); box.className = 'wk-ui';
      const h = D.createElement('h4'); h.textContent = x.title;
      const p = D.createElement('p'); p.className = 'hint'; p.textContent = x.hint;
      const inp = D.createElement('input'); inp.type = 'password'; inp.autocomplete = 'off'; inp.placeholder = configured() ? '••••••••' : x.ph; inp.className = 'wk-token'; inp.dir = 'ltr';
      const save = D.createElement('button'); save.type = 'button'; save.className = 'btn'; save.textContent = x.save;
      const chk = D.createElement('button'); chk.type = 'button'; chk.className = 'btn ghost'; chk.textContent = x.check;
      const del = D.createElement('button'); del.type = 'button'; del.className = 'btn ghost'; del.textContent = x.clear;
      const line = D.createElement('p'); line.className = 'hint wk-stat'; line.dir = 'auto';
      const hh = (sec) => { try { return new Date(now() + sec * 1000).toLocaleTimeString(L, {hour: '2-digit', minute: '2-digit'}); } catch (e) { return ''; } };
      const paint = async (force) => {
        if (!configured()) { line.textContent = x.none; return; }
        const s = await status(force);
        line.textContent = s.ok ? x.ok.replace('%a', s.asr ? x.yes : x.no).replace('%t', s.tr ? x.yes : x.no).replace('%l', s.lib ? x.yes : x.no).replace('%n', String(s.left)).replace('%c', String(s.cap)) +
          (s.left <= 0 ? ' · ' + x.cap.replace('%h', hh(s.reset || 0)) : '') : (x[s.err] || x.net);
      };
      save.onclick = () => { const v = String(inp.value || '').trim(); if (v.length < 16) { line.textContent = x.token; return; } setToken(v); inp.value = ''; inp.placeholder = '••••••••'; forget(); paint(true); };
      chk.onclick = () => paint(true);
      del.onclick = () => { setToken(''); forget(); inp.placeholder = x.ph; paint(true); };
      box.append(h, p, inp, save, chk, del, line);
      el.append(box);
      paint(false);
      return box;
    }
    return {configured, status, ready, readySync, asr, tr, titleGet, titlePut, push, setToken, forget, mountUi, base, tiOf, TX: WKTX,
      libOn: () => { const s = readySync(); return !!(s && s.lib); },
      cfg: () => (configured() ? {base: base(), token: token()} : null)};
  }
  const WK = makeWorker();

  function create(deps) {
    deps = deps || {};
    const D = {
      ai: () => deps.ai || G.TNAI || null,
      af: () => deps.af || G.TNAudioFetch || null,
      cache: () => deps.cache || G.TNAiCache || null,
      lib: () => { const L = deps.lib || G.TNLib; return L && typeof L.lookup === 'function' ? L : null; },
      // 11.6.0: the translation memory (tmem.js); when it is there it replaces the 7.0 library lookup (gender-safe reuse,
      // probes, the learned plan); switched off by the viewer -> no store at all
      tm: () => { const T = deps.tm || G.TNTMem; return T && typeof T.prepare === 'function' ? T : null; },
      // 11.15 draft: the shared library layer (tlib.js) - null unless it is loaded AND switched on (tlib_on = '1', default off)
      tl: () => { const T = deps.tl || G.TNTLib; try { return T && typeof T.annotate === 'function' && T.enabled() ? T : null; } catch (e) { return null; } },
      // 11.15: the helper Worker (hearing, translation, the shared library); deps.wk = false switches it off (tests)
      wk: () => (deps.wk === false ? null : deps.wk || WK),
      now: deps.now || (() => Date.now()),
      every: deps.every || ((fn, ms) => { const t = setInterval(fn, ms); return () => clearInterval(t); }),
      Cue: () => deps.VTTCue || G.VTTCue || G.TextTrackCue,
    };
    const listeners = {state: [], progress: [], cue: [], recover: []};
    const emit = (evt, x) => { for (const f of (listeners[evt] || []).slice()) { try { f(x); } catch (e) { /* the UI */ } } };
    let run = null;                          // the current run
    let pf = null;                           // 11.4.x: the head start of warm() (link pick / pre-roll), taken by the next start()
    const stats = {};                        // model -> {n, fail, lat: []}  (W: persisted)
    const auto = {key: '', n: 0, at: 0};     // 11.6.0: the automatic resets of the current video
    let quietStop = false;                   // 11.6.0: a reset replaces the run without the 'off' state (the player's hold stays)
    let statsLoaded = false, statsDirty = 0;

    // ---------------------------------------------------------- learned speed / reliability (W, C4)
    const p95 = (arr, dflt) => { if (!arr || !arr.length) return dflt; const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]; };
    const score = (provider, model) => {
      const s = stats[model];
      if (!s || !s.n) return 0;
      const rel = 1 - s.fail / Math.max(1, s.n);
      return rel * 100 - p95(s.lat, 8000) / 1000;
    };
    async function loadStats() {
      if (statsLoaded) return;
      statsLoaded = true;
      const C = D.cache();
      try { const got = C && C.getStats ? await C.getStats() : null; if (got) for (const k of Object.keys(got)) if (!stats[k]) stats[k] = got[k]; } catch (e) { /* none */ }
      const A = D.ai(); if (A && A.setPreference) A.setPreference(score);
    }
    function saveStats() {
      const C = D.cache();
      if (!C || !C.putStats) return;
      const t = D.now();
      if (t - statsDirty < 5000) return;
      statsDirty = t;
      try { C.putStats(stats); } catch (e) { /* storage */ }
    }

    // ---------------------------------------------------------- the single TextTrack writer (keeps __tnOff / __tnBase)
    function writer(ctx, dst) {
      const v = ctx.video;
      let track = ctx.track || null;
      if (!track && v && typeof v.addTextTrack === 'function') {
        track = v.__tnAiTrack && v.__tnAiTrack.language === dst ? v.__tnAiTrack : v.addTextTrack('subtitles', 'AI', dst);
        v.__tnAiTrack = track;
      }
      if (track) {
        try { track.__tnAi = true; if (track.__tnOff == null) track.__tnOff = 0; if (G.TNSubs && G.TNSubs.own) G.TNSubs.own(track); } catch (e) { /* frozen */ }
        try { for (const c of Array.from(track.cues || [])) track.removeCue(c); } catch (e) { /* none */ }
      }
      const byId = new Map();
      let outW = null;
      const out = () => {
        if (outW || !track) return outW;
        try { const f = (G.TN && typeof G.TN.subsOut === 'function') ? G.TN.subsOut : (G.TNSubs && typeof G.TNSubs.out === 'function') ? G.TNSubs.out : null; outW = f ? f(track) : null; } catch (e) { outW = null; }
        return outW;
      };
      return {
        track,
        put(c) {
          if (!track) return;
          const off = Number(track.__tnOff) || 0;
          const old = byId.get(c.id);
          if (old) {                                       // a refined line replaces the draft IN PLACE: no flicker
            if (old.text !== rtl(c.t)) old.text = rtl(c.t);
            return;
          }
          // 7.0.2 harmony E: one cue writer (subs.js S.out = TN.subsOut) when the page has it
          const O = out();
          if (O) { const q = O.put(c.s, c.e, c.t, {id: c.id}); if (q) byId.set(c.id, q); return; }
          try {
            const C = D.Cue();
            const qs = Math.max(0, c.s + off), q = new C(qs, Math.max(qs + 0.01, c.e + off), rtl(c.t));
            q.__tnBase = [c.s, c.e]; q.__tnId = c.id;
            track.addCue(q);
            byId.set(c.id, q);
          } catch (e) { /* a cue the browser refuses */ }
        },
        clear() { if (!track) return; try { for (const q of byId.values()) track.removeCue(q); } catch (e) { /* gone */ } byId.clear(); },
        // 11.6.0: one line leaves the track (cached lines that turned out not to fit this video)
        drop(id) { const q = byId.get(id); if (!q) return; byId.delete(id); try { if (q.remove) q.remove(); else if (track) track.removeCue(q); } catch (e) { /* gone */ } },
        show() { if (track && ctx.show !== false && track.mode !== 'showing') { try { track.mode = 'showing'; } catch (e) { /* gone */ } } },
        attached() { if (!track || !v || !v.textTracks) return true; return Array.from(v.textTracks).indexOf(track) >= 0; },
        count: () => byId.size,
      };
    }

    // ---------------------------------------------------------- one run
    async function start(ctx) {
      stop();
      quietStop = false;                       // 11.6.0: (set only for the reset's own stop)
      if (!(ctx && ctx.__carry)) { auto.key = ''; auto.n = 0; auto.at = 0; }   // 11.6.0: a new start (or "Try again") counts afresh
      ctx = Object.assign({}, ctx || {});
      const lang = Object.assign({src: 'auto', dst: 'he'}, ctx.lang || {});
      const r = {ctx, lang, stopped: false, ctl: new AbortController(), units: [], cues: new Map(), inflight: 0, K: K0,
        k429: 0, kRaise: D.now(), t0: D.now(), p0: 0, ready: false, phase: 'preroll', err: null, msg: '', recover: [], miss: 0,
        srcLang: lang.src === 'auto' ? '' : lang.src, model: '', provider: '', libLines: 0, allLines: 0, unitMs: [], prod: [],
        lastDone: D.now(), lastP: 0, lastTick: D.now(), tier: 'draft', backLive: false, idleBusy: false, offline: false, free: 0,
        noEar: false, stopFns: [], spd: []};
      run = r;
      // 11.4.x: a head start for this link and language (warm) is taken over by this run; any other one is dropped
      const w = pf && pf.key === pfKey(ctx, lang.dst) && D.now() - pf.t < PF_TTL ? pf : null;
      if (!w) pfDrop();
      pf = null; r.pf = w;
      if (w) r.stopFns.push(() => { try { w.ctl.abort(); } catch (e) { /* done */ } });
      await loadStats();
      const A = D.ai();
      if (A && A.loadPrompts) { try { await A.loadPrompts(); } catch (e) { /* built-in */ } }
      // 11.6.0: a newer start() or stop() during the awaits above: this run must not open a writer (it clears and reuses
      // the shared AI track of the newer run) nor go on
      if (r.stopped) return snapshot();
      // 11.15: the helper Worker (hearing / translation / shared library), when its code was typed and /status answers
      { const W = D.wk(); if (W && W.configured && W.configured()) { await wkOpen(r); if (r.stopped) return snapshot(); } }
      r.kind = ctx.kind || (ctx.textCues ? 'file' : 'file');
      r.live = r.kind === 'live';
      if (Array.isArray(ctx.textCues)) ctx.textCues = prepCues(ctx.textCues);
      r.text = Array.isArray(ctx.textCues) && ctx.textCues.length > 0;
      r.hint = String(ctx.srcHint || '').toLowerCase();
      if (r.text && !r.srcLang) r.srcLang = textLang(r);
      r.p0 = clock(r);
      r.lastP = r.p0;
      r.w = writer(ctx, lang.dst);
      r.duration = Number(ctx.duration) || (ctx.video && isFinite(ctx.video.duration) ? ctx.video.duration : 0) || 0;
      r.context = G.TNAICTX && G.TNAICTX.Context ? new G.TNAICTX.Context(ctx.meta || {title: ctx.title}, ctx.titleId ? String(ctx.titleId) : '') : null;
      // 11.15 draft (tlib.js, OFF unless tlib_on = '1'): the series sheet (names, genders) into this episode's context
      // 11.15: with the Worker library, the sheet all devices built for this series first (names, genders)
      { const TL = D.tl(); if (TL && r.context && ctx.titleId) { try { if (r.wkLib && typeof TL.pullSheet === 'function') await within(TL.pullSheet(String(ctx.titleId)), 2500); TL.applySheet(r.context, String(ctx.titleId)); } catch (e) { /* never in the way */ } } }
      if (r.stopped) return snapshot();
      const keys = A && A.keys ? A.keys() : {any: false};
      if (!keys.any && !r.wkEar && !r.wkTr) {
        if (!r.text) return fail(r, 'nokey');
      }
      // 11.6.0: the link this run reads (the cache entry says which link its lines came from)
      { const C0 = D.cache(); r.fp = C0 && typeof C0.fp === 'function' ? C0.fp(ctx.src) : String(ctx.src || '').split('?')[0]; }
      const carry = ctx.__carry || null;
      delete ctx.__carry;
      if (carry) {
        // 11.6.0: an automatic reset: the lines and finished stretches of the run it replaces go on (nothing heard again)
        for (const c of carry.cues) { r.cues.set(c.id, Object.assign({}, c)); r.w.put(c); }
        r.units = carry.units.map((u) => Object.assign({}, u));
        r.cached = carry.cached; r.recover = carry.recover.slice(-12); r.autoN = carry.n;
        if (carry.srcLang && !r.srcLang) r.srcLang = carry.srcLang;
        r.msg = tx('autoreset', {n: carry.n});
      }
      // the cache: a title already done starts at once at its best level
      else if (!r.live && ctx.titleId) {
        try {
          const C = D.cache();
          let got = C ? await C.getTitle(ctx.titleId, lang.dst) : null;
          // 11.15: nothing on this device -> the shared file another device made (always checked against this video)
          if (C && (!got || !got.cues.length) && r.wkLib && !r.stopped) got = (await wkTitle(r)) || got;
          // 11.6.0: not after a stop during getTitle (the old title's lines went into the newer run's track)
          if (got && got.cues.length && !r.stopped) {
            // 11.6.0 (owner 17/12): the entry is keyed by the title, so it may come from another link of the same
            // episode: a length that does not fit drops it; lines of another link are checked against this video first
            // (verifyCache, once the sound or the text is open) and moved by the measured shift; the same link, or an
            // entry made before 11.6.0 (no meta), is used at once as before
            const m = got.meta;
            if (m && m.dur > 0 && r.duration > 0 && typeof C.durOk === 'function' && !C.durOk(m.dur, r.duration)) dropCache(r, got, 'dur');
            else if (!m || !m.fp || m.fp === r.fp || typeof C.match !== 'function') adoptCache(r, got, 0, '');
            else {
              r.cachePend = got;
              r.units = (got.ranges || []).map((x) => ({a: x[0], b: x[1], st: 'vfy', q: got.level, cached: true}));
            }
          }
        } catch (e) { /* no cache */ }
        // 7.0 (live check): a cached title ends the pre-roll now, not after the audio reader opened (~3 s saved)
        // 11.6.0: not for a whole-video hold before the length is known (the 2-minute cache rule started the film at once)
        if (r.cached && !r.stopped && !(r.ctx.hold && r.ctx.hold.full && !r.duration)) { try { prerollCheck(r, r.p0, coveredTo(r, r.p0) - r.p0); } catch (e) { /* the tick decides */ } }
      }
      if (r.stopped) return snapshot();
      // the source
      // 9.4.8: the add-on gave subtitles in another language (Stremio stream.subtitles): translate that text first -
      // seconds instead of hearing the sound; the sound stays the fallback when the text gives nothing
      // 11.15 (the owner's strict order; research 24/12 "text first, everywhere"): a text subtitle in another language (the
      // file's own English track, an English subtitle the search found) is translated BEFORE any sound is heard - seconds,
      // human timing, no mishearing. ctx.textFirst = false keeps the sound first. A text that did not come with the stream
      // (add-on subtitles do) is checked against the sound in the background (vetText) and dropped when it does not fit.
      if (!r.text && typeof ctx.textFallback === 'function' && ctx.textFirst !== false) {
        if (await textInstead(r)) r.vetPend = !ctx.preferText;
        if (r.stopped) return snapshot();
      }
      if (!r.text) {
        // 9.4.5: an embed with no readable sound (Dailymotion...) tries the text path before it says 'embed'
        if (r.kind === 'embed' && !ctx.ytUrl && !(await textInstead(r))) { if (r.stopped) return snapshot(); return fail(r, 'embed'); }
        // 7.0.2: no dur for a YouTube clip - ai.js parseAsr drops lines past dur, which threw away answers given in the
        // video's own (absolute) clock; clipTimes() below decides relative vs absolute
        if (r.text) { /* the text path took it */ }
        else if (ctx.ytUrl) r.reader = {how: 'yt', live: false, read: async (a, b) => ({fileUri: ctx.ytUrl, from: a, to: b, clipLen: b - a, start: a, mime: 'video/*'})};
        else {
          const AF = D.af();
          const wr = r.pf && r.pf.kind === 'file' && r.kind === 'file' ? await r.pf.reader : null;
          r.reader = wr && wr.how !== 'none' ? wr : AF ? await openSound(r, AF) : null;
          r.gov = AF && AF.governor ? AF.governor(ctx.video, ctx.nativeBuf, ctx.src) : null;
          if (!r.reader || r.reader.how === 'none') {
            const why = (r.reader && r.reader.relay === 'debrid') ? 'debrid' : (r.reader && r.reader.why) || 'cannot';
            r.reader = null;
            // 7.1.4: before failing, the text path - subtitles found in any language / built-in text tracks / subsrv
            if (await textInstead(r)) { /* translated from text */ }
            else if (r.stopped) return snapshot();
            else if (!r.units.length) { waitFail(r, why === 'embed' ? 'embed' : why); return snapshot(); }
            else soundGuard(r, why);                           // cached part plays, the sound is retried for the rest
          }
          if (r.reader && r.reader.duration && !r.duration) r.duration = r.reader.duration;
        }
      }
      // 11.6.0: stopped while the sound reader opened -> no listeners and no tick timer after stop() already ran
      // (they were never removed: a leaked 250 ms tick per switched link)
      if (r.stopped) return snapshot();
      // 11.6.0: the cached lines of another link are checked against this video now (in the background; the scheduler
      // meanwhile works after them, so nothing is done twice)
      if (r.cachePend) verifyCache(r);
      if (r.vetPend) vetText(r);                 // 11.15
      // network drop / change (W)
      if (G.addEventListener) {
        const off = () => { r.offline = true; log(r, 'net', 'wait', tx('offline')); };
        const on = () => { r.offline = false; log(r, 'net', 'resume', tx('online')); revive(r, 'net'); };
        G.addEventListener('offline', off); G.addEventListener('online', on);
        r.stopFns.push(() => { G.removeEventListener('offline', off); G.removeEventListener('online', on); });
        // 9.4.5: iOS freezes a background page and drops its requests: back in front, the units that were running are
        // cancelled and planned again from the last finished chunk (done work kept, nothing duplicated)
        const doc = G.document;
        if (doc && doc.addEventListener) {
          const vis = () => { if (doc.visibilityState === 'hidden') r.hiddenAt = D.now(); else if (r.hiddenAt && D.now() - r.hiddenAt > 3000) { r.hiddenAt = 0; revive(r, 'visible'); } };
          doc.addEventListener('visibilitychange', vis);
          r.stopFns.push(() => doc.removeEventListener('visibilitychange', vis));
        }
      }
      if (r.phase !== 'error') { r.ticking = true; r.stopFns.push(D.every(() => tick(r), 250)); tick(r); }
      return snapshot();
    }
    // 7.1.4: the sound reader with the page's relay (helper Worker, non-debrid hosts only), if the player gave one
    async function openSound(r, AF) {
      const deps = {};
      if (typeof r.ctx.relay === 'function') deps.relay = r.ctx.relay;
      try { return await AF.open(r.ctx, deps); } catch (e) { return {how: 'none', why: 'cors'}; }
    }
    // 11.4.x: the head start. warm(ctx, {asr}) is called when the viewer picks a link (before play()): it opens the
    // sound reader, reads the first chunk at ctx.at and (asr !== false) hears it with the fastest model. Keyed by
    // link + target language; the next start() with the same key takes it over (the reader, then the first unit's
    // sound / lines), any other start drops it. -> {key} | null (nothing to warm: no Gemini key, live, embed, no src).
    const PF_TTL = 180000;
    const pfKey = (ctx, dst) => String((ctx && ctx.src) || '').split('#')[0] + '|' + String(dst || '');
    function pfDrop() { const x = pf; pf = null; if (x) { try { x.ctl.abort(); } catch (e) { /* done */ } } }
    function pfAsr(x) {
      const A = D.ai(), W = D.wk(), ws = W && W.readySync && W.readySync();
      // 11.15: the Worker hears the first chunk when it is set up (Whisper; the lines are translated in the unit)
      const viaWk = (audio) => !!(ws && ws.asr && audio.bytes);
      x.first = x.audio.then((audio) => (audio && (audio.bytes || audio.fileUri) && !x.ctl.signal.aborted && (viaWk(audio) || (A && typeof A.asr === 'function'))
        ? (viaWk(audio) ? W.asr(audio, {fast: true, title: x.ctx.title, signal: x.ctl.signal})
          : A.asr(audio, {combined: true, fast: true, lang: x.lang.dst, hint: String(x.ctx.srcHint || '').toLowerCase(), title: x.ctx.title, prev: [], signal: x.ctl.signal}))
          .then((asr) => ({audio, asr}), () => ({audio}))
        : (audio ? {audio} : null))).catch(() => null);
    }
    function warm(ctx, o) {
      o = o || {};
      ctx = Object.assign({}, ctx || {});
      const lang = Object.assign({src: 'auto', dst: 'he'}, ctx.lang || {});
      const A = D.ai(), AF = D.af(), keys = A && A.keys ? A.keys() : {}, W = D.wk();
      const kind = ctx.kind || 'file';
      // 11.15: the Worker's answer of an earlier status (asked now for the next time when it is set up but not known yet)
      const ws = W && W.readySync ? W.readySync() : null;
      if (W && !ws && W.configured && W.configured()) { try { W.status(false).catch(() => null); } catch (e) { /* next time */ } }
      if (!ctx.src || kind === 'live' || kind === 'embed' || !AF || typeof AF.open !== 'function' || !((A && typeof A.asr === 'function' && keys.gemini) || (ws && ws.asr))) return null;
      const key = pfKey(ctx, lang.dst), at = Math.max(0, Number(ctx.at) || 0);
      if (pf && pf.key === key && Math.abs(pf.a - at) < 1 && D.now() - pf.t < PF_TTL) { if (o.asr !== false && !pf.first) pfAsr(pf); return {key}; }
      pfDrop();
      const x = {key, a: at, b: at + FIRST, t: D.now(), ctl: new AbortController(), kind, ctx, lang};
      x.reader = Promise.resolve().then(() => openSound({ctx}, AF)).catch(() => null);
      x.audio = x.reader.then((rd) => (rd && rd.how !== 'none' && typeof rd.read === 'function' && !x.ctl.signal.aborted
        ? rd.read(Math.max(0, x.a - OVERLAP), x.b + OVERLAP, x.ctl.signal) : null)).catch(() => null);
      x.audio.catch(() => null);
      pf = x;
      if (o.asr !== false) pfAsr(x);
      return {key};
    }
    // the warmed first chunk, once, for the unit that starts where it was read -> Promise<{audio, asr?} | null> | null
    function pfTake(r, u) {
      const x = r.pf;
      if (!x || x.used || Math.abs(u.a - x.a) > 1 || u.b > x.b + 1) return null;
      x.used = true; r.pf = null;
      return (x.first || x.audio.then((audio) => (audio ? {audio} : null))).catch(() => null);
    }
    async function textInstead(r) {
      const tf = r.ctx.textFallback;
      if (typeof tf !== 'function') return false;
      let cues = null;
      try { cues = await tf(); } catch (e) { cues = null; }
      if (r.stopped || !Array.isArray(cues) || !cues.length) return false;
      r.ctx.textCues = prepCues(cues); r.text = true;
      if (!r.srcLang) r.srcLang = textLang(r);
      log(r, 'source', 'text', '');
      return true;
    }
    function widthOfCue(c) { const T = SRT(); return T && T.widthOf ? T.widthOf(c.text || '') : 0; }
    function splitAsr(cs) {
      const T = SRT();
      if (!T || !T.splitCue) return cs;
      const out = [];
      for (const c of cs) {
        const parts = widthOfCue(c) > 84 ? T.splitCue({start: c.s, end: c.e, text: c.text}) : [{start: c.s, end: c.e, text: c.text}];
        if (parts.length < 2) { out.push(c); continue; }
        parts.forEach((p) => out.push(Object.assign({}, c, {s: p.start, e: p.end, text: p.text, t: null})));
      }
      return out;
    }
    // B2: the language of a text source from its script ('' when it is the target language or unknown)
    function textLang(r) {
      const sc = scriptOfCues(r.ctx.textCues || []);
      return sc && sc !== r.lang.dst ? sc : '';
    }
    // the specific reason (audiofetch's code map) in the UI language
    function errOf(code) {
      const AF = D.af();
      if (AF && AF.WHY && AF.WHY[code]) { const x = AF.explain(code, uiLang()); return {code, text: x.text, act: x.act}; }
      return {code, text: tx(code), act: code === 'nokey' ? 'none' : 'app'};
    }
    // not a final fail: the reason is shown, and the guardian keeps trying (sound again, text again) in the background
    function waitFail(r, code) {
      r.phase = 'error'; r.err = errOf(code); r.ready = true;
      emitState(r, true);
      soundGuard(r, code);
    }
    // 30 s, 60 s, 120 s, then every 3 min; it switches on silently (no pause, no gate) when the sound or a text opens
    function soundGuard(r, code) {
      if (code === 'noaudio' || code === 'embed' && !r.ctx.textFallback) return;
      let next = D.now() + 30000, gap = 30000, busy = false;
      const stopG = D.every(async () => {
        if (r.stopped || busy || r.reader || D.now() < next) return;
        if (r.text && r.phase !== 'error') { stopG(); return; }
        busy = true;
        try {
          const AF = D.af();
          const rd = AF && code !== 'embed' ? await openSound(r, AF) : null;
          if (r.stopped) return;
          if (rd && rd.how !== 'none') {
            r.reader = rd;
            if (rd.duration && !r.duration) r.duration = rd.duration;
          } else if (!(await textInstead(r))) { gap = Math.min(180000, gap * 2); next = D.now() + gap; if (rd && rd.why && r.err && r.err.code !== rd.why && !r.units.length) { r.err = errOf(rd.why); emitState(r, true); } return; }
          stopG();
          r.err = null; r.phase = 'on'; r.ready = true;
          // 11.6.0: the player still holds for the whole video (it never passed): the hold goes on from here, it is not
          // ended by the sound coming back (before, ready = true started the film with nothing translated)
          if (r.ctx.hold && r.ctx.hold.full && !r.holdEnded && !r.live && !playing(r)) { r.phase = 'preroll'; r.ready = false; r.t0 = D.now(); r.p0 = clock(r); r.fEtaAt = null; }
          log(r, 'source', 'resume', '');
          if (!r.ticking) { r.ticking = true; r.stopFns.push(D.every(() => tick(r), 250)); }
          tick(r);
          emitState(r, true);
        } finally { busy = false; }
      }, 5000);
      r.stopFns.push(stopG);
    }
    function fail(r, code) {
      r.phase = 'error'; r.err = {code, text: tx(code) + (code === 'nokey' && inApp() ? ' ' + tx('nokeyapp') : '')}; r.ready = true;      // the player plays without AI
      emitState(r, true);
      return snapshot();
    }
    function stop() {
      const r = run;
      if (!r) return;
      r.stopped = true;
      try { r.ctl.abort(); } catch (e) { /* done */ }
      for (const f of r.stopFns) { try { f(); } catch (e) { /* gone */ } }
      try { r.w.clear(); } catch (e) { /* gone */ }
      saveStats();
      // 11.15 draft (tlib.js, OFF unless tlib_on = '1'): what this episode decided (names, genders) -> the series sheet
      { const TL = D.tl(); if (TL && r.context && r.ctx && r.ctx.titleId) { try { TL.learnSheet(r.context, String(r.ctx.titleId)); } catch (e) { /* never in the way */ } } }
      // 11.15: what this run made goes to the shared library (lines, the whole-title file) - not for an automatic reset
      if (!quietStop) { try { wkPush(r, true); wkPublish(r); } catch (e) { /* never in the way */ } }
      // 11.6.0: one video done for the translation memory's schedule (its optional AI check counts videos)
      if (!quietStop && r.allLines) { const T = D.tm(); if (T && typeof T.videoDone === 'function') { try { T.videoDone(); } catch (e) { /* the store */ } } }
      run = null;
      // 11.6.0: an automatic reset replaces the run at once: no 'off' (it read as "ready" and ended the player's hold)
      if (quietStop) { quietStop = false; return; }
      emit('state', {phase: 'off', ready: true, err: null});
    }
    // ---------------------------------------------------------- 11.6.0: reuse of cached lines, checked against this video
    const linkKey = (r) => r.fp + '|' + r.lang.dst + '|' + String(r.ctx.titleId || '');
    const ownRanges = (r) => r.units.filter((u) => u.st === 'done' && !u.cached).map((u) => [u.a, u.b]);
    function reId(id, s) {
      const x = String(id || '');
      if (/^a\d+$/.test(x)) return 'a' + Math.round(s * 10);
      if (/^x\d+$/.test(x)) return 'x' + Math.round(s * 1000);
      return x.replace(/@\d+$/, '') + '@' + Math.round(s * 10);
    }
    // the first second from the start point that is not done yet, said on the card ("continuing from 23:10")
    function sayResume(r) {
      // 11.6.0: a moved entry may start a few seconds after the start point (a longer intro): its stretch still counts
      const near = ((r.cached && r.cached.ranges) || []).find((x) => x[0] <= r.p0 + 30 && x[1] > r.p0);
      const p = near ? Math.max(r.p0, near[0]) : r.p0, to = coveredTo(r, p);
      if (to > p + 5 && (!r.duration || to < r.duration - 5)) { r.msg = tx('resume', {t: mmss(to)}); log(r, 'cache', 'resume', r.msg); }
    }
    function saveMeta(r) {
      const C = D.cache();
      if (!C || typeof C.setMeta !== 'function' || !r.ctx.titleId || r.live || r.cachePend) return;
      if (r.metaDur === r.duration && r.metaFp === r.fp) return;
      r.metaDur = r.duration; r.metaFp = r.fp;
      try { C.setMeta(r.ctx.titleId, r.lang.dst, {fp: r.fp, dur: r.duration || 0}); } catch (e) { /* storage */ }
    }
    // got = the cache entry; off = seconds added to its times (the measured shift of this link); how = '' (trusted: the
    // same link or an old entry), 'ok' (checked), 'unknown' (nothing to check it with: kept, as before 11.6.0)
    function adoptCache(r, got, off, how) {
      const sh = Math.abs(off) >= 0.3 ? off : 0;
      const cues = got.cues.map((c) => (sh ? Object.assign({}, c, {s: c.s + sh, e: c.e + sh, id: reId(c.id, c.s + sh)}) : Object.assign({}, c))).filter((c) => c.e > 0);
      const ranges = (got.ranges || []).map((x) => [Math.max(0, x[0] + sh), Math.max(0, x[1] + sh)]).filter((x) => x[1] > x[0]);
      r.units = r.units.filter((u) => u.st !== 'vfy');
      // 11.6.0: work this run already asked for (past the old cached end while the check ran) owns its stretch: a
      // moved line whose middle falls there is not added (no line twice)
      const own = r.units.filter((u) => !u.cached && (u.st === 'run' || u.st === 'done'));
      for (const c of cues) { const mid = (c.s + c.e) / 2; if (!r.cues.has(c.id) && !own.some((u) => mid >= u.a && mid < u.b)) { r.cues.set(c.id, c); r.w.put(c); } }
      r.cached = Object.assign({}, got, {cues, ranges});
      r.units = ranges.map((x) => ({a: x[0], b: x[1], st: 'done', q: got.level, cached: true})).concat(r.units);
      // a different link: these lines now belong to its clock (and its length) in the cache too
      r.adoptFrom = how && got.meta ? got.meta : null;
      if (how && !r.duration && got.meta && got.meta.dur > 0) r.durCheck = {dur: got.meta.dur, ids: cues.map((c) => c.id)};
      const C = D.cache();
      if (how && C && r.ctx.titleId) {
        if (sh && typeof C.rewrite === 'function') {
          const old = new Map(got.cues.map((c) => [c.id, c]));
          try {
            C.rewrite(r.ctx.titleId, r.lang.dst, (v) => ({cues: v.cues.filter((c) => { const o = old.get(c.id); return !(o && o.s === c.s && o.t === c.t); }).concat(cues),
              ranges: ranges.concat(ownRanges(r)), meta: {fp: r.fp, dur: r.duration || (got.meta && got.meta.dur) || 0}}));
          } catch (e) { /* storage */ }
          r.metaFp = r.fp; r.metaDur = r.duration;
          r.msg = tx('cache_shift', {o: (sh > 0 ? '+' : '') + sh.toFixed(1)}); log(r, 'cache', 'shift', r.msg);
        } else saveMeta(r);
      }
      if (!r.ready && fullOn(r)) fullEst(r);
      sayResume(r);
    }
    function dropCache(r, got, why) {
      r.cachePend = null;
      r.units = r.units.filter((u) => u.st !== 'vfy');
      const C = D.cache();
      if (C && r.ctx.titleId && typeof C.rewrite === 'function') {
        const old = new Map(got.cues.map((c) => [c.id, c]));
        try {
          C.rewrite(r.ctx.titleId, r.lang.dst, (v) => ({cues: v.cues.filter((c) => { const o = old.get(c.id); return !(o && o.s === c.s && o.t === c.t); }),
            ranges: ownRanges(r), meta: {fp: r.fp, dur: r.duration || 0}}));
        } catch (e) { /* storage */ }
        r.metaFp = r.fp; r.metaDur = r.duration;
      }
      r.msg = tx('cache_bad'); log(r, 'cache', 'drop:' + why, r.msg);
      if (!r.ready && fullOn(r)) fullEst(r);
    }
    // what this video says in [a, b]: its text source, else the sound heard (transcription only, the fastest model)
    // (not async: no extra await on the way - the cache check and the units keep their order)
    function hearAt(r, a, b) {
      if (r.text) return Promise.resolve((r.ctx.textCues || []).filter((c) => c.start >= a && c.start < b).map((c) => ({s: c.start, e: c.end, text: String(c.text || '')})));
      return hearSound(r, r.reader, a, b);
    }
    // 11.15: the sound of [a, b] through any reader, heard by the Worker or Gemini (null: nothing can hear it)
    async function hearSound(r, reader, a, b) {
      const A = D.ai();
      if (!reader || typeof reader.read !== 'function' || (r.noEar && !r.noEarUntil)) return null;
      let gem = false;
      try { gem = !!(A && typeof A.asr === 'function' && (!A.keys || A.keys().gemini)); } catch (e) { gem = false; }
      if (!gem && !wkEarOn(r)) return null;
      const audio = await reader.read(Math.max(0, a), b, r.ctl.signal);
      if (r.stopped || !audio || (!audio.bytes && !audio.fileUri) || (!audio.bytes && !gem)) return null;
      const asr = await hear(r, audio, {combined: false, fast: true, lang: r.lang.dst, hint: r.hint, title: r.ctx.title, prev: [], signal: r.ctl.signal, onAttempt: (x) => attempt(r, x)});
      if (asr && asr.lang && !r.srcLang) r.srcLang = asr.lang;
      const base = audio.start != null ? audio.start : a;
      return (audio.fileUri && audio.from != null ? clipTimes(asr.cues || [], audio.from, audio.to) : (asr.cues || [])).map((c) => ({s: c.s + base, e: c.e + base, text: String(c.text || '')}));
    }
    // two 45 s windows inside the cached stretches, the one at the start point first
    function vfyWindows(r, got) {
      const cs = got.cues;
      let rs = (got.ranges && got.ranges.length ? got.ranges : [[cs[0].s, cs[cs.length - 1].e]]).filter((x) => x[1] - x[0] >= 10);
      rs = rs.slice().sort((x, y) => (x[0] <= r.p0 && r.p0 < x[1] ? -1e9 : Math.abs(x[0] - r.p0)) - (y[0] <= r.p0 && r.p0 < y[1] ? -1e9 : Math.abs(y[0] - r.p0)));
      const out = [];
      for (const x of rs) {
        const a = Math.max(x[0], Math.min(x[0] <= r.p0 && r.p0 < x[1] ? r.p0 : x[0], x[1] - 45));
        out.push({a, b: Math.min(x[1], a + 45)});
        if (x[1] - a > 200) out.push({a: a + 120, b: Math.min(x[1], a + 165)});
        if (out.length >= 2) break;
      }
      return out.slice(0, 2);
    }
    async function verifyCache(r) {
      const got = r.cachePend, C = D.cache();
      if (!got || r.vfyBusy || !C) return;
      r.vfyBusy = true;
      r.msg = tx('verify'); emitState(r, true);
      let res = {verdict: 'unknown', off: 0};
      try {
        for (const w of vfyWindows(r, got)) {
          const heard = await hearAt(r, w.a, w.b);
          if (r.stopped || r.cachePend !== got) return;
          if (!heard) break;                              // nothing to check with (no sound reader, no ear)
          res = C.match(got.cues.filter((c) => c.s >= w.a - 75 && c.s <= w.b + 75), heard, {max: 60});
          if (res.verdict !== 'unknown') break;
        }
      } catch (e) { res = {verdict: 'unknown', off: 0}; }
      finally { r.vfyBusy = false; }
      if (r.stopped || r.cachePend !== got) return;
      r.cachePend = null;
      if (r.msg === tx('verify')) r.msg = '';
      // 11.15: a shared file (another device, another link) is used only when the check PASSED; nothing to drop locally
      if (got.shared && res.verdict !== 'ok') { r.units = r.units.filter((u) => u.st !== 'vfy'); log(r, 'cache', 'shared:' + res.verdict, ''); if (!r.ready && fullOn(r)) fullEst(r); }
      else if (res.verdict === 'no') dropCache(r, got, 'match');
      else adoptCache(r, got, res.verdict === 'ok' ? res.off : 0, res.verdict);
      emitState(r, true);
    }
    // the length became known after the lines of another link were taken without it: a length that does not fit takes them back
    function durCheck(r) {
      const x = r.durCheck, C = D.cache();
      if (!x || !r.duration) return;
      r.durCheck = null;
      if (!C || typeof C.durOk !== 'function' || C.durOk(x.dur, r.duration)) { saveMeta(r); return; }
      const ids = new Set(x.ids);
      for (const id of ids) { r.cues.delete(id); try { r.w.drop(id); } catch (e) { /* gone */ } }
      r.units = r.units.filter((u) => !u.cached);
      dropCache(r, {cues: (r.cached && r.cached.cues) || []}, 'dur');
      r.cached = null;
      emitState(r, true);
    }
    // ---------------------------------------------------------- 11.6.0: the automatic reset of a stuck run
    function stallCheck(r) {
      if (r.stopped || r.live || !r.ticking) return;
      // playing after the hold: the guardian owns it (restart in place, "catching up", no error card over the film)
      if (r.ready && playing(r)) return;
      if (r.offline || (G.navigator && G.navigator.onLine === false)) return;
      if (!r.reader && !r.text) return;                                   // the sound guard owns a missing source
      if (r.noEar || r.rdCap || r.codecBad) return;                        // a reason of its own, said on the chip
      if (/^(rate|quota_day|quota_all|nokey|badkey)$/.test(String(r.lastFail || ''))) return;   // a reset brings no quota back
      const now = D.now();
      const quiet = now - Math.max(r.lastDone || 0, r.t0 || 0, r.busySince || 0);
      if (quiet < Math.max(STALL_MS, 4 * p95(r.unitMs, 12000))) return;
      if (!(r.inflight > 0 || (r.lastFailAt || 0) > (r.lastDone || 0))) return;   // nothing asked: the scheduler waits by choice
      const key = linkKey(r);
      if (auto.key !== key) { auto.key = key; auto.n = 0; auto.at = 0; }
      if (auto.n >= AUTO_MAX) {
        if (!r.stallErr) {
          r.stallErr = true; r.err = {code: 'stalled', text: tx('stalled'), act: 'retry'}; r.phase = 'error';
          log(r, 'stall', 'give_up', r.err.text);
          emitState(r, true);
        }
        return;
      }
      if (auto.n && now - auto.at < AUTO_GAP * auto.n) return;
      auto.n++; auto.at = now;
      relaunch(r);
    }
    function relaunch(r) {
      log(r, 'stall', 'reset', tx('autoreset', {n: auto.n}));   // (first: the new run carries this log)
      const carry = {cues: Array.from(r.cues.values()).map((c) => Object.assign({}, c)),
        units: r.units.filter((u) => u.st === 'done').map((u) => ({a: u.a, b: u.b, st: 'done', q: u.q, cached: !!u.cached})),
        cached: r.cached || null, recover: r.recover.slice(), srcLang: r.srcLang, n: auto.n};
      // after playback started the new run is ready at once (no second hold); a hold that still waits goes on
      const hold = r.ready || r.holdEnded ? Object.assign({}, r.ctx.hold || {}, {full: false, maxMs: 1}) : r.ctx.hold;
      const ctx = Object.assign({}, r.ctx, {hold, __carry: carry});
      if (r.text) ctx.textCues = r.ctx.textCues;
      quietStop = true;
      Promise.resolve(start(ctx)).catch(() => { /* the next tick of the new run decides */ });
    }
    const clock = (r) => {
      const c = r.ctx;
      try { if (typeof c.clock === 'function') return Number(c.clock()) || 0; return (c.video && Number(c.video.currentTime)) || 0; } catch (e) { return 0; }
    };
    const playing = (r) => {
      const c = r.ctx;
      try { if (typeof c.playing === 'function') return !!c.playing(); return !!(c.video && !c.video.paused && !c.video.ended); } catch (e) { return true; }
    };
    // 11.14.6 (readSlots): the sound read from the line the picture also uses (a YouTube clip is heard by Gemini from its address)
    const sameLine = (r) => !r.text && !!r.gov && r.kind !== 'embed' && !(r.reader && r.reader.how === 'yt');
    // play was asked and the picture does not run (its start, a rebuffer): the line is not free
    const wants = (r) => { const vd = r.ctx.video; try { return sameLine(r) && !!vd && !vd.paused && !vd.ended && !playing(r); } catch (e) { return false; } };
    // the picture has no data yet (the player's ctx.starting); START_MS after the run began it counts no more
    const starting = (r) => {
      if (!sameLine(r) || r.live || typeof r.ctx.starting !== 'function') return false;
      if (r.st0 == null) r.st0 = D.now();
      if (D.now() - r.st0 >= START_MS) return false;
      try { return !!r.ctx.starting(); } catch (e) { return false; }
    };
    function log(r, what, act, text, model) {
      const x = {t: D.now(), what, act, text: text || '', model: model || ''};
      r.recover.push(x); if (r.recover.length > 12) r.recover.shift();
      emit('recover', x);
    }

    // ---------------------------------------------------------- coverage
    function coveredTo(r, p) {
      let t = p;
      const done = r.units.filter((u) => u.st === 'done').sort((a, b) => a.a - b.a);
      for (const u of done) { if (u.a <= t + 0.5 && u.b > t) t = u.b; }
      return t;
    }
    const busyAt = (r, t) => r.units.some((u) => (u.st === 'run' || u.st === 'done') && u.a <= t + 0.5 && u.b > t);
    function nextGap(r, from, limit) {
      let t = from;
      for (let guard = 0; guard < 400 && t < limit; guard++) {
        const u = r.units.find((x) => x.st !== 'fail' && x.a <= t + 0.5 && x.b > t + 0.5);
        if (!u) return t;
        t = u.b;
      }
      return -1;
    }
    function unitP95(r) { return p95(r.unitMs, 12000) / 1000; }
    // production rate over the last 20 s: seconds of media done per wall second
    function r20(r) {
      const now = D.now();
      r.prod = r.prod.filter((x) => now - x.t < 20000);
      const s = r.prod.reduce((a, x) => a + x.sec, 0);
      const span = Math.max(5, Math.min(20, (now - r.t0) / 1000));
      return s / span;
    }
    // 9.4.8: the throughput the hold plans with: the 20 s rate, never above what the slowest recent unit alone would
    // give at the concurrency in use, divided by the 1.3 safety margin
    function rate(r) {
      const R = r20(r);
      const last = r.prod.slice(-3), ms = r.unitMs.slice(-3);
      let worst = Infinity;
      for (let i = 0; i < Math.min(last.length, ms.length); i++) worst = Math.min(worst, (last[last.length - 1 - i].sec / Math.max(0.2, ms[ms.length - 1 - i] / 1000)) * Math.max(1, Math.min(r.K, KMAX)));
      return Math.min(R, worst) / SAFETY;
    }

    // ---------------------------------------------------------- 11.6.0: the whole-video hold
    // on while the player holds for the whole video (ctx.hold.full), the length is known, not live, not a seek hold and the
    // hold has not ended yet; otherwise the 9.4.8 lead rule (an unknown length / live keep the behaviour of before)
    const fullOn = (r) => !!(r.ctx.hold && r.ctx.hold.full) && !r.live && r.duration > 0 && !r.seekHold && !r.holdEnded;
    // media seconds in [a, b] that done units cover (overlaps counted once; parallel units finish out of order)
    function doneIn(r, a, b) {
      const xs = r.units.filter((u) => u.st === 'done' && u.b > a && u.a < b).map((u) => [Math.max(a, u.a), Math.min(b, u.b)]).sort((x, y) => x[0] - y[0]);
      let sum = 0, end = a;
      for (const x of xs) { const s0 = Math.max(x[0], end); if (x[1] > s0) { sum += x[1] - s0; end = x[1]; } }
      return sum;
    }
    const fullPrior = () => { let x = 0; try { x = G.TN && typeof G.TN.get === 'function' ? Number(G.TN.get('ai_tput', 0)) : 0; } catch (e) { x = 0; } return fullRate0 || (x > 0.5 && x < 200 ? x : FULL_RATE0); };
    // the measured throughput of the work this run did itself (cached / library stretches left out): media s per wall s.
    // At first from the units' own speed times the units in flight; once the pipeline is full (two to four unit times
    // after the first unit finished), what really came out since then (the steady pipeline); a blend between
    function fullRate(r) {
      const sp = r.spdW || [];
      if (!sp.length) return fullPrior();
      const use = sp.length > 1 ? sp.slice(1) : sp;                  // the first unit also paid for opening the sound
      const avg = use.reduce((a, x) => a + x, 0) / use.length;        // wall ms per media s, one unit
      const model = (Math.max(1, Math.min(r.K, KMAX)) * 1000) / Math.max(5, avg);
      const span = (D.now() - (r.wFirstAt || D.now())) / 1000, n = sp.length;
      // (the pipeline fills first: what came out is trusted from two unit times on, alone from four)
      const uw = r.unitMs.slice(-4).reduce((a, x) => a + x, 0) / Math.max(1, Math.min(4, r.unitMs.length)) / 1000;
      const from = Math.max(30, 2 * uw), full = Math.max(90, 4 * uw);
      if (span < from || n < 3) return model;
      const meas = Math.max(0.05, (r.workSec - r.wFirstSec) / span);
      const w = Math.min(1, (span - from) / Math.max(1, full - from));
      return model * (1 - w) + meas * w;
    }
    // a new estimate (s until the whole video is ready): at the start of the hold, after each finished unit, after a seek
    function fullEst(r) {
      const tot = Math.max(0, r.duration - r.p0), left = Math.max(0, tot - doneIn(r, r.p0, r.duration));
      r.fEta = Math.ceil(left / Math.max(0.2, fullRate(r))); r.fEtaAt = D.now();
    }

    // ---------------------------------------------------------- the scheduler tick (4 Hz; also the watchdog)
    function tick(r) {
      if (r.stopped || r !== run) return;
      // 11.6.0: the length may come only with the picture's metadata (HLS, a reader with no duration)
      if (!r.duration && !r.live && r.ctx.video) { const d = Number(r.ctx.video.duration); if (isFinite(d) && d > 0) r.duration = d; }
      const now = D.now(), p = clock(r);
      const wall = (now - r.lastTick) / 1000;
      r.lastTick = now;
      // a seek: the clock jumped more than the wall time explains
      if (Math.abs(p - r.lastP) > wall + 3) onSeek(r, p);
      r.lastP = p;
      const lead = coveredTo(r, p) - p;
      r.lead = lead;
      watchdog(r, p);
      stuckCheck(r);
      guardian(r, p, lead);
      if (r.durCheck) durCheck(r);                     // 11.6.0
      stallCheck(r);                                   // 11.6.0: may replace this run (it then returns stopped)
      if (r.stopped || r !== run) return;
      schedule(r, p, lead);
      if (!r.ready) prerollCheck(r, p, lead);
      else {
        // 9.4.8: no re-hold. The lead ran low while playing -> "catching up" (the video plays on), the playhead first
        catchUp(r, p, lead);
        if (r.phase !== 'error') r.phase = r.idleBusy ? 'refining' : 'on';
      }
      emitState(r);
      // idle time: paused, or playing with a wide lead (the refine pass replaces lines in place, never near the playhead)
      if (r.ready && !r.live && (!playing(r) || (lead > 240 && !r.catchup))) idle(r, p);
    }
    function onSeek(r, p) {
      if (!r.ready) r.p0 = p;                          // the pre-roll measures its window from the new position
      // units away from the new position are cancelled (their AbortControllers); done work stays
      // 11.6.0: a whole-video hold needs every unit after the new point: only those behind it go; a new estimate
      const full = !r.ready && fullOn(r);
      for (const u of r.units) if (u.st === 'run' && (u.b < p - 5 || (!full && u.a > p + 2 * UNIT))) { try { u.ctl.abort(); } catch (e) { /* gone */ } }
      if (full) fullEst(r);
      // 9.4.8: a seek into a stretch with nothing ready: one short hold for that point's first chunk only
      if (r.ready && !r.live && !r.text && r.reader && r.phase !== 'error' && !r.noEar && !r.err && r.ctx.rehold !== false
        && coveredTo(r, p) - p < 3 && (!r.duration || p < r.duration - 10)) {
        r.ready = false; r.dry = true; r.seekHold = true; r.catchup = false; r.phase = 'preroll'; r.t0 = D.now(); r.p0 = p; r.readyWhy = '';
        r.holds = (r.holds || 0) + 1;
        emitState(r, true);
      }
    }
    // 9.4.8: the lead is low while playing: never a pause. A chip says so, the fast tier (combined hear+translate),
    // units the playhead already passed are dropped, and when nothing covers the playhead the farthest unit in flight
    // makes room so the next tick plans the chunk AT the playhead.
    function catchUp(r, p, lead) {
      if (r.live || r.text || !r.reader || r.phase === 'error') { r.catchup = false; return; }
      const end = r.duration && p >= r.duration - 5;
      if (!r.catchup && playing(r) && !end && lead < CATCH_LEAD && r.units.some((u) => !u.cached)) {
        r.catchup = true; r.tier = 'fast'; r.msg = tx('catchup');
        log(r, 'lead', 'catchup', r.msg);
        emitState(r, true);
      } else if (r.catchup && (lead >= CATCH_OFF || end)) {
        r.catchup = false; if (r.msg === tx('catchup')) r.msg = '';
        emitState(r, true);
      }
      if (!r.catchup) return;
      for (const u of r.units) if (u.st === 'run' && u.b < p - 1) { try { u.ctl.abort(); } catch (e) { /* gone */ } }
      if (!busyAt(r, p)) {
        const far = r.units.filter((u) => u.st === 'run' && u.a > p + 1).sort((a, b) => b.a - a.a)[0];
        if (far && r.inflight >= r.K) { try { far.ctl.abort(); } catch (e) { /* gone */ } }
      }
    }
    function schedule(r, p, lead) {
      // 9.4.2: a temporary 'every Gemini model parked' (quota_all) clears itself after the park; only a missing
      // Gemini key ('noear') stays for the playback
      if (r.noEar && r.noEarUntil && D.now() >= r.noEarUntil) { r.noEar = false; r.noEarUntil = 0; r.msg = ''; log(r, 'quota', 'retry', 'ear back'); }
      if (r.offline || (!r.reader && !r.text) || r.noEar && !r.text) return;
      // 11.6.0: a whole-video hold plans every unit to the last second (the 20-minute horizon is for playback)
      const end = r.live ? (r.reader && r.reader.edge ? r.reader.edge() : p + 60) : !r.ready && fullOn(r) ? r.duration : (r.duration ? Math.min(r.duration, p + HORIZON) : p + HORIZON);
      // 7.0.2 (harmony 5): 0 governor slots (rebuffer, lead > 20 s) stay 0 - the next tick (250 ms) asks again
      // 11.14.6: the picture's start / a rebuffer keeps the line (readSlots)
      const slots = readSlots({K: r.K, gs: r.gov && !r.text ? r.gov.slots(r.lead) : null, playing: playing(r), wants: wants(r), starting: starting(r)});
      while (r.inflight < slots) {
        const a = nextGap(r, Math.max(0, r.live ? Math.max(p, (r.liveFrom || p)) : p), end);
        if (a < 0 || a >= end - 0.5) break;
        // 9.4.8: chunk length grows with the distance from the playhead: 20 s at the playhead (a fast first cue, also
        // after a seek / while catching up), 60 s next, then 120, then 150 - every chunk is due when the viewer gets there
        const ahead = a - p;
        const len = r.live ? LIVE_UNIT : ahead < 1 ? FIRST : ahead < 30 ? 40 : ahead < 60 ? 60 : ahead < 200 ? 120 : UNIT;   // 11.2.1: 20 -> 40 -> 60: the 2nd unit is due before the 1st runs out
        const u = {a, b: Math.min(end, a + len), st: 'run', tries: 0, ctl: new AbortController(), t0: D.now()};
        if (u.b - u.a < 1) break;
        // 11.6.0: the stall clock starts when work is asked again after an idle wait (not at the last finished unit)
        if (r.inflight === 0 && !((r.lastFailAt || 0) > (r.lastDone || 0))) r.busySince = D.now();
        r.units.push(u);
        r.inflight++;
        work(r, u, lead).then(() => { u.st = 'done'; }, (e) => { u.st = e && e.code === 'aborted' ? 'fail' : 'fail'; u.err = e; })
          .then(() => { r.inflight--; if (u.st === 'fail') unitFailed(r, u); else unitDone(r, u); });
      }
    }
    function unitDone(r, u) {
      const ms = D.now() - u.t0;
      r.unitMs.push(ms); if (r.unitMs.length > 30) r.unitMs.shift();
      r.prod.push({t: D.now(), sec: u.b - u.a});
      r.spd.push(ms / Math.max(1, u.b - u.a)); if (r.spd.length > 12) r.spd.shift();   // 9.4.8: wall ms per media s, one unit
      // 11.6.0: the whole-video hold measures this run's own work (from the hold's start) and estimates again
      if (!r.ready && fullOn(r)) {
        (r.spdW = r.spdW || []).push(ms / Math.max(1, u.b - u.a)); if (r.spdW.length > 8) r.spdW.splice(1, 1);   // (the first one stays: fullRate skips it)
        r.workSec = (r.workSec || 0) + (u.b - u.a);
        if (!r.wFirstAt) { r.wFirstAt = D.now(); r.wFirstSec = u.b - u.a; }
        fullEst(r);
      }
      r.lastDone = D.now();
      r.failRow = 0; r.stuckN = 0;
      // 11.6.0: work moves again after the reset gave up: the error goes, the hold / playback go on
      if (r.stallErr) { r.stallErr = false; if (r.err && r.err.code === 'stalled') r.err = null; r.phase = r.ready ? 'on' : 'preroll'; }
      saveMeta(r);                                      // 11.6.0: which link and length the cached lines come from
      if (/^stuck_/.test((r.err && r.err.code) || '')) r.err = null;
      if (r.stallMsg && r.msg === r.stallMsg) { r.msg = ''; r.stallMsg = ''; }
      if (r.err && r.phase !== 'error') r.err = null;
      const pct = pctOf(r);
      const head = r.units.filter((x) => x.st === 'run' && x !== u).sort((x, y) => x.a - y.a)[0];   // 9.4.8: name the next unit the viewer waits for
      const ha = head ? head.a : u.a, hb = head ? head.b : u.b;
      emit('progress', {pct, a: Math.floor(ha / 60), b: Math.ceil(hb / 60), code: 'done', text: tx(head ? (r.text ? 'tr' : 'asr') : 'tr', {a: Math.floor(ha / 60), b: Math.ceil(hb / 60)})});
      const C = D.cache();
      if (C && r.ctx.titleId && !r.live) { try { C.addRange(r.ctx.titleId, r.lang.dst, u.a, u.b); } catch (e) { /* storage */ } }
    }
    function unitFailed(r, u) {
      if (r.stopped) return;
      const e = u.err || {};
      // 7.0: a unit the stall restart already dropped is not in the table: indexOf -1 must not remove the last unit
      const drop = () => { const i = r.units.indexOf(u); if (i >= 0) r.units.splice(i, 1); };
      if (e.code === 'aborted' || (e.name === 'AbortError')) { drop(); return; }
      r.lastFail = e.code || e.why || 'error'; r.lastFailAt = D.now();     // 11.6.0: the automatic reset reads them
      // 11.15: the Worker could not hear and no Gemini key can: its day quota (wait for the next UTC day, retried every
      // 30 min at most), a refused code / a Worker without AI (final for this video)
      if (e.code === 'wkcap' || e.code === 'wktoken' || e.code === 'wkoff') {
        const msg = tx(e.code === 'wkcap' ? 'wk_cap' : e.code === 'wktoken' ? 'wk_token' : 'noear');
        if (!r.noEar) { r.noEar = true; r.msg = msg; log(r, 'quota', e.code, msg); }
        r.noEarUntil = e.code === 'wkcap' ? D.now() + Math.max(60000, Math.min(1800000, Number(e.wait) || 1800000)) : 0;
        drop();
        return;
      }
      if (e.code === 'noear' || e.code === 'quota_all') {
        if (!r.noEar) { r.noEar = true; r.msg = tx(e.code === 'quota_all' ? 'earwait' : 'noear'); log(r, 'quota', e.code, r.msg); }
        r.noEarUntil = e.code === 'quota_all' ? D.now() + Math.max(15000, Math.min(120000, Number(e.wait) || 60000)) : 0;
        drop();
        return;
      }
      // 9.4.2: the RD-safe byte limit of this title is final - no retry loop: the text path, or a clear message
      if (e.why === 'rdcap' || e.code === 'rdcap') {
        drop();
        if (r.rdCap) return;
        r.rdCap = true; r.noEar = true; r.noEarUntil = 0; r.msg = tx('rdcap');
        log(r, 'source', 'rdcap', r.msg);
        textInstead(r).then((ok) => { if (!ok && !r.stopped) { r.err = {code: 'rdcap', text: tx('rdcap'), act: 'app'}; emitState(r, true); } });
        return;
      }
      // 11.6.0: the sound of this file cannot be decoded here: final like rdcap - the reason in the UI language, then
      // the text path; before, it showed the "needs a Gemini key" message and never tried text subtitles
      if (e.code === 'codec') {
        drop();
        if (r.codecBad) return;
        r.codecBad = true; r.noEar = true; r.noEarUntil = 0;
        const why = errOf('codec');
        r.msg = why.text;
        log(r, 'source', 'codec', r.msg);
        textInstead(r).then((ok) => { if (!ok && !r.stopped) { r.err = why; emitState(r, true); } });
        return;
      }
      if (e.code === 'rate' || e.code === 'quota_day') aimd429(r);
      // an outage: three units in a row failed -> the chip goes red (state.err), the video plays on untouched
      r.failRow = (r.failRow || 0) + 1;
      if (r.failRow >= 3 && !r.err) {
        const A = D.ai();
        r.err = {code: e.code || 'server', text: A && A.explain ? A.explain(e) : String(e.message || e.code || 'error')};
        log(r, 'outage', 'retry', r.err.text);
      }
      // retry later: the unit leaves the table after a short wait (the next tick plans it again)
      u.st = 'fail';
      setTimeout(() => { const i = r.units.indexOf(u); if (i >= 0) r.units.splice(i, 1); }, Math.min(15000, 1000 * Math.pow(2, Math.min(4, (r.fails = (r.fails || 0) + 1)))));
    }
    function aimd429(r) {
      r.K = Math.max(KMIN, Math.floor(r.K / 2)); r.k429 = D.now(); r.kRaise = D.now();
      log(r, 'quota', 'k=' + r.K, tx('quota'));
    }
    // 9.4.8: "translated X%" = translated media seconds ahead of the playhead over the lead the hold requires (100 =
    // playback can start); after the hold, the share of the horizon ahead that is ready
    function pctOf(r) {
      const a = r.ready ? r.lastP : r.p0;
      const need = r.live ? liveTarget(r) : r.ready ? Math.max(1, Math.min(HORIZON, (r.duration || a + HORIZON) - a)) : requiredLead(r, a);
      let pc = Math.max(0, Math.min(100, Math.floor(((coveredTo(r, a) - a) / Math.max(1, need)) * 100)));
      if (r.ready || r.live) return pc;
      // 11.6.0: a whole-video hold: the share of the start point .. the last second that is done (any order)
      if (fullOn(r)) pc = Math.floor((doneIn(r, r.p0, r.duration) / Math.max(1, r.duration - r.p0)) * 100);
      // during a hold the figure only grows (a new throughput measure may raise the target), 100 = the hold ends
      const key = r.t0;
      if (r.pctKey !== key) { r.pctKey = key; r.pctShow = 0; }
      r.pctShow = Math.max(r.pctShow, Math.min(99, pc));
      return r.pctShow;
    }
    // T: the time-shift behind the live edge, from the measured production latency (8-15 s)
    const liveTarget = (r) => (r.backLive ? 0 : Math.max(8, Math.min(15, unitP95(r) + 3)));

    // ---------------------------------------------------------- the pre-roll start test (D4; 15 s is a cap)
    function prerollCheck(r, p, lead) {
      const F = fullOn(r);
      const maxMs = F ? (r.ctx.hold.fullMaxMs || FULL_MS) : (r.ctx.hold && r.ctx.hold.maxMs) || 15000;
      const elapsed = D.now() - r.t0;
      const C = D.cache();
      const target = r.duration ? Math.min(r.p0 + HORIZON, r.duration) : r.p0 + HORIZON;
      let why = '';
      // 11.6.0: the whole-video hold ends only when the start point .. the last second is done (the cached part
      // counts), when the viewer played anyway ("Play now": the work goes on behind, as before) or at its cap. The
      // 9.4.8 shortcuts below (the next 2 minutes cached, a lead enough at the measured speed) started the film at once.
      // A temporary Gemini park waits; a missing ear is a failure the player shows with the choice to play
      if (F) {
        if (r.duration && coveredTo(r, r.p0) >= r.duration - 0.5) why = 'covered';
        else if (playing(r)) why = 'play';
        else if (elapsed >= maxMs) why = 'cap';
        else if (r.noEar && !r.text && !r.noEarUntil && !r.err) { r.err = {code: r.rdCap ? 'rdcap' : r.codecBad ? 'codec' : 'noear', text: r.msg || tx('noear')}; emitState(r, true); }
        if (why) {
          if (why === 'covered' && (r.workSec || 0) >= 120) { const x = fullRate(r); if (x > 0.5 && x < 200) { fullRate0 = x; try { if (G.TN && typeof G.TN.put === 'function') G.TN.put('ai_tput', Math.round(x * 10) / 10); } catch (e) { /* not kept */ } } }
          r.holdEnded = true; r.ready = true; r.readyWhy = why; r.phase = 'on'; r.dry = false; r.w.show();
          emitState(r, true);
        }
        return;
      }
      if (r.cached && C && C.covered(r.cached, r.p0, target) >= 0.98 && r.cached.level >= 2) why = 'cache';
      // integration: a title seen before (draft level too) whose next 2 minutes are already done starts at once as
      // well; the units after that keep the usual lead and the idle passes upgrade the draft lines (second-run start)
      else if (r.cached && C && r.cached.cues && r.cached.cues.length && C.covered(r.cached, r.p0, Math.min(target, r.p0 + 120)) >= 0.98) why = 'cache';
      else if (coveredTo(r, r.p0) >= target - 0.5) why = 'covered';
      else if (r.live) { if (lead >= liveTarget(r)) why = 'live'; }
      else if (r.unitMs.length && coveredTo(r, r.p0) - r.p0 >= requiredLead(r, r.p0) - 0.5 && lateBy(r, r.p0) <= 0) why = r.seekHold ? 'seek' : 'lead';
      if (!why && elapsed >= (r.seekHold ? Math.min(maxMs, SEEK_MS) : maxMs)) why = 'cap';
      if (!why && (r.noEar && !r.text)) why = 'noear';
      if (why) {
        r.holdEnded = true;                            // 11.6.0: (a later seek hold is the 9.4.8 short one)
        r.ready = true; r.readyWhy = why; r.phase = 'on'; r.dry = false; r.seekHold = false; r.w.show();
        emitState(r, true);
      }
    }

    // 9.4.5: the lead that keeps playback continuous at production rate R (media s per wall s) over what is left of
    // the horizon: while playing the lead changes by (R - 1) per second, so L >= span * (1 - R) (+ one unit of slack)
    function needLead(r, p, R) {
      const span = Math.max(0, (r.duration ? r.duration : p + HORIZON) - p);
      return R >= 1 ? 0 : span * (1 - R) + unitP95(r);
    }
    // 9.4.8: the units in flight must each be done before the playhead reaches them (playing from now at 1x): their
    // finish is estimated from the measured wall time per media second (slowest recent, x1.3). -> the seconds the
    // hold still needs for that (<= 0: on time)
    function lateBy(r, p) {
      if (r.seekHold || !r.spd.length) return 0;
      const msPerSec = Math.max.apply(null, r.spd.slice(-4)) * SAFETY, now = D.now();
      let late = 0;
      for (const u of r.units) {
        if (u.st !== 'run' || u.b <= p + 0.5 || u.a > p + 400) continue;
        const fin = (u.t0 || now) + (u.b - u.a) * msPerSec;
        late = Math.max(late, (fin - now) / 1000 - Math.max(0, u.a - p));
      }
      return late;
    }
    // 9.4.8: the lead (media s ahead of p) the ONE hold waits for: the first chunk when the pipeline runs faster than
    // real time; else the lead that never empties until the end at the measured throughput (1.3x margin, slowest
    // recent unit). A seek hold waits for that point's first chunk only. The player's cap bounds the wait.
    function requiredLead(r, p) {
      const left = r.duration ? Math.max(1, r.duration - p) : HORIZON;
      const first = Math.min(FIRST, left) - 1;
      if (r.seekHold || !r.unitMs.length) return Math.max(1, first);
      const R = rate(r);
      return Math.max(first, Math.min(left, needLead(r, p, R)));
    }
    // 9.4.5: the real estimate (s) until the hold can end: the lead missing over the production rate; before any unit
    // finished, the learned unit time; never past the cap
    function etaSec(r) {
      if (r.ready) return 0;
      // 11.6.0: the whole-video hold: the last estimate (made at its start and after each finished unit from the
      // measured throughput) counting down by the wall clock; 0 while work remains = "almost ready" for the player
      if (fullOn(r)) {
        if (r.fEtaAt == null || r.fEtaKey !== r.t0) { r.fEtaKey = r.t0; fullEst(r); }
        const capF = Math.max(0, (r.ctx.hold.fullMaxMs || FULL_MS) / 1000 - (D.now() - r.t0) / 1000);
        return Math.max(0, Math.ceil(Math.min(capF, r.fEta - (D.now() - r.fEtaAt) / 1000)));
      }
      const maxMs = (r.ctx.hold && r.ctx.hold.maxMs) || 15000, el = (D.now() - r.t0) / 1000, capLeft = Math.max(0, maxMs / 1000 - el);
      const pu = unitP95(r), L = Math.max(0, coveredTo(r, r.p0) - r.p0);
      let eta;
      // 11.6.0: no floor of 1 s (the number stood on "1" through the whole first chunk): 0 = "almost ready" for the player
      if (!r.unitMs.length || !r.prod.length) eta = Math.max(0, Math.min(pu, FIRST) * 0.6 - el);
      else eta = Math.max(Math.max(0, requiredLead(r, r.p0) - L) / Math.max(0.05, rate(r) * SAFETY), lateBy(r, r.p0));
      eta = Math.max(0, Math.ceil(Math.min(eta, capLeft)));
      // 9.4.8: a countdown that counts down: a higher new estimate is shown only once the shown one ran out
      if (r.etaKey !== r.t0) { r.etaKey = r.t0; r.etaShow = eta; r.etaAt = D.now(); return eta; }
      const shown = Math.max(0, r.etaShow - (D.now() - r.etaAt) / 1000);
      if (eta <= shown || shown < 1) { r.etaShow = eta; r.etaAt = D.now(); return eta; }
      return Math.ceil(shown);
    }
    // ---------------------------------------------------------- 11.15: the helper Worker inside a run
    const within = (p, ms) => { let t = null; return Promise.race([Promise.resolve(p).catch(() => null), new Promise((ok) => { t = setTimeout(() => ok(null), ms); })]).finally(() => clearTimeout(t)); };
    const seriesOf = (ti) => { const m = /^(tv|movie):([^:]+)/.exec(String(ti || '')); return m ? m[1] + ':' + m[2] : ''; };
    async function wkOpen(r) {
      const W = D.wk();
      r.wkEar = r.wkTr = r.wkLib = false;
      if (!W || !W.configured || !W.configured()) return;
      const s = await within(W.ready(4000), 4500);
      if (!s || r.stopped) return;
      r.wkEar = !!s.asr; r.wkTr = !!s.tr; r.wkLib = !!s.lib;
      // the library layer (tlib.js) is not in the page's first load: it comes with the Worker library
      if (r.wkLib && !deps.tl && !G.TNTLib && G.TN && typeof G.TN.loadScript === 'function') await within(G.TN.loadScript('tlib.js'), 3000);
    }
    const wkEarOn = (r) => !!(r.wkEar && !(r.wkEarUntil > D.now()) && D.wk());
    // the ear: the Worker first, then Gemini (the viewer's key); a Worker failure falls to Gemini when there is a key
    // (not async when the Worker is not used: exactly the old call)
    function hear(r, audio, o) {
      if (wkEarOn(r) && audio && audio.bytes) return hearWk(r, audio, o);
      const A = D.ai();
      if (!A || typeof A.asr !== 'function') return Promise.reject(Object.assign(new Error('noear'), {code: 'noear'}));
      return A.asr(audio, o);
    }
    async function hearWk(r, audio, o) {
      const A = D.ai(), W = D.wk();
      {
        const t0 = D.now();
        try {
          const res = await W.asr(audio, {lang: /^[a-z]{2}$/.test(String(r.srcLang || '')) ? r.srcLang : '', fast: !!o.fast, prev: o.prev, title: r.ctx.title, signal: o.signal});
          attempt(r, {provider: 'worker', model: res.model, ok: true, ms: D.now() - t0});
          r.wkFails = 0;
          return res;
        } catch (e) {
          if ((o.signal && o.signal.aborted) || (e && e.name === 'AbortError')) throw e;
          attempt(r, {provider: 'worker', model: 'whisper-large-v3-turbo', ok: false, code: e && e.code});
          wkFail(r, e, 'ear');
          let gem = false;
          try { gem = !!(A && typeof A.asr === 'function' && A.keys && A.keys().gemini); } catch (x) { gem = false; }
          if (!gem) throw e;
          if (e.code !== 'wkbig') log(r, 'worker', 'fallback', tx('wk_fb'));
        }
      }
      if (!A || typeof A.asr !== 'function') throw Object.assign(new Error('noear'), {code: 'noear'});
      return A.asr(audio, o);
    }
    function wkFail(r, e, what) {
      const code = e && e.code;
      if (code === 'wktoken') { r.wkEar = r.wkTr = r.wkLib = false; log(r, 'worker', 'token', tx('wk_token')); return; }
      if (code === 'wkoff') { if (what === 'ear') r.wkEar = false; else r.wkTr = false; return; }
      const until = D.now() + (code === 'wkcap' ? Math.max(60000, Math.min(6 * 3600000, Number(e.wait) || 3600000)) : 120000);
      if (code === 'wkcap') { if (what === 'ear') r.wkEarUntil = until; else r.wkTrUntil = until; log(r, 'quota', 'wkcap', tx('wk_cap')); return; }
      if (code === 'wkbig') return;                                    // this chunk only
      r.wkFails = (r.wkFails || 0) + 1;
      if (r.wkFails >= 3) { if (what === 'ear') r.wkEarUntil = until; else r.wkTrUntil = until; }
    }
    // translation: the viewer's Claude / Gemini key first (A.translateRole: memory, hedging, levels); the Worker when
    // there is no key, or when the keys gave only the free machine translation (quota / outage)
    function translate(r, texts, role, o) {
      const A = D.ai();
      if (!(D.wk() && r.wkTr)) return A.translateRole(texts, r.lang.dst, role, o);      // no Worker: exactly the old call
      return translateWk(r, texts, role, o);
    }
    async function translateWk(r, texts, role, o) {
      const A = D.ai(), W = D.wk();
      let k = {};
      try { k = A && A.keys ? A.keys() : {}; } catch (e) { k = {}; }
      const wkOk = () => !!(W && r.wkTr && !(r.wkTrUntil > D.now()));
      const viaWk = async () => {
        let ctxText = '';
        try { ctxText = r.context && typeof r.context.block === 'function' ? String(r.context.block() || '') : ''; } catch (e) { ctxText = ''; }
        const t0 = D.now();
        const w = await W.tr(texts, r.lang.dst, {src: r.srcLang, tags: o.tags, hints: o.hints, context: ctxText, series: seriesOf(r.ctx.titleId), signal: o.signal});
        attempt(r, {provider: 'worker', model: w.model || 'worker', ok: true, ms: D.now() - t0});
        return w;
      };
      const aborted = (e) => (o.signal && o.signal.aborted) || (e && e.name === 'AbortError');
      if (wkOk() && !(k.gemini || k.claude)) {
        try {
          const w = await viaWk();
          const out = w.lines.slice(), miss = out.map((x, i) => (x == null && String(texts[i] || '').trim() ? i : -1)).filter((i) => i >= 0);
          if (miss.length && A && typeof A.freeTranslate === 'function') {
            try { const f = await A.freeTranslate(miss.map((i) => texts[i]), r.lang.dst, {src: r.srcLang, signal: o.signal}); miss.forEach((i, j) => { out[i] = f.lines[j]; }); } catch (e) { /* the source line */ }
          }
          const lines = out.map((x, i) => (x == null ? texts[i] : x));
          if (r.context && typeof r.context.add === 'function') { try { r.context.add(texts, lines); } catch (e) { /* context */ } }
          return {lines, level: 1, provider: 'worker', model: w.model, partialFree: miss.length};
        } catch (e) { if (aborted(e)) throw e; attempt(r, {provider: 'worker', model: 'worker-tr', ok: false, code: e && e.code}); wkFail(r, e, 'tr'); }
      }
      const res = await A.translateRole(texts, r.lang.dst, role, o);
      if (res && res.level === 0 && wkOk() && !(o.signal && o.signal.aborted)) {
        try {
          const w = await viaWk();
          let n = 0;
          const lines = res.lines.map((x, i) => (w.lines[i] != null ? (n++, w.lines[i]) : x));
          if (n) return {lines, level: n === texts.length ? 1 : 0, provider: 'worker', model: w.model, partialFree: texts.length - n};
        } catch (e) { if (aborted(e)) throw e; wkFail(r, e, 'tr'); }
      }
      return res;
    }
    // the shared whole-title file, in the cache entry's shape (always checked against this video before use)
    async function wkTitle(r) {
      const W = D.wk();
      if (!W || !W.titleGet || !r.ctx.titleId || r.live) return null;
      const j = await within(W.titleGet(String(r.ctx.titleId), r.lang.dst, r.ctl.signal), 3500);
      if (!j || r.stopped) return null;
      const lv = Math.max(1, Math.min(3, Number(j.lv) || 1));
      const cues = (j.cues || []).filter((c) => c && isFinite(c.s) && c.e > c.s && c.t).map((c) => ({id: 'w' + Math.round(c.s * 10), s: c.s, e: c.e, src: String(c.src || ''), t: String(c.t), q: lv, tags: ''}));
      if (cues.length < 10) return null;
      const ranges = Array.isArray(j.ranges) && j.ranges.length ? j.ranges.filter((x) => Array.isArray(x) && x[1] > x[0]) : [[cues[0].s, cues[cues.length - 1].e]];
      log(r, 'cache', 'shared', '');
      return {cues, ranges, level: lv, meta: {fp: 'shared', dur: Number(j.dur) || 0}, shared: true};
    }
    function wkPush(r, all) {
      const TL = D.tl(), W = D.wk(), K = TL && (TL.core || (G.TNTLib && G.TNTLib.core));
      if (!r.wkLib || !K || !W || !W.push || !r.wkOut || !r.wkOut.length) return;
      while (r.wkOut.length && (all || r.wkOut.length >= 200)) {
        const take = r.wkOut.splice(0, 200), ti = r.ctx.titleId ? K.hash(String(r.ctx.titleId)) : '';
        const tag = (g) => (/^[mfp]$/.test(String(g || '')) ? g : undefined);
        const entries = take.map((l) => ({k: K.key(l.src), s: String(l.src).slice(0, 400), v: [{t: String(l.t).slice(0, 400), sg: tag(l.sg), ag: tag(l.tg), src: 'ai', lv: Math.max(1, Math.min(3, l.q || 1)), n: 1, ts: ti ? [ti] : []}]}))
          .filter((e) => e.k);
        if (entries.length) W.push((r.srcLang || 'en').slice(0, 2) + '>' + r.lang.dst, entries).catch(() => false);
      }
    }
    function wkPublish(r) {
      const W = D.wk();
      if (!W || !W.titlePut || !r.wkLib || r.live || !r.ctx.titleId || !r.allLines) return;
      const cues = Array.from(r.cues.values()).filter((c) => c.t && (c.q || 0) >= 1).sort((a, b) => a.s - b.s);
      if (cues.length < 20) return;
      const rs = r.units.filter((u) => u.st === 'done').map((u) => [u.a, u.b]).sort((a, b) => a[0] - b[0]), ranges = [];
      for (const x of rs) { const l = ranges[ranges.length - 1]; if (l && x[0] <= l[1] + 0.5) l[1] = Math.max(l[1], x[1]); else ranges.push([x[0], x[1]]); }
      const lv = Math.max(1, Math.min(3, Math.min.apply(null, cues.map((c) => c.q || 1))));
      W.titlePut(String(r.ctx.titleId), r.lang.dst, {lv, dur: r.duration || 0, ranges: ranges.slice(0, 200),
        cues: cues.map((c) => Object.assign({s: c.s, e: c.e, t: String(c.t).slice(0, 400)}, c.src ? {src: String(c.src).slice(0, 400)} : {}))}).catch(() => false);
    }
    // a text taken before the sound (text first) that did not come with the stream: one 45 s window of the sound is
    // heard and compared with it (aicache match: by the words when it is the spoken language, else by the times).
    // 'no' -> the text is dropped and the sound is the source; 'ok' with a shift -> the text is moved and redone.
    async function vetText(r) {
      r.vetPend = false;
      const AF = D.af(), C = D.cache();
      if (!AF || typeof AF.open !== 'function' || !C || typeof C.match !== 'function' || r.live || r.kind === 'embed' || r.ctx.ytUrl) return;
      const A = D.ai();
      let gem = false;
      try { gem = !!(A && typeof A.asr === 'function' && A.keys && A.keys().gemini); } catch (e) { gem = false; }
      if (!gem && !wkEarOn(r)) return;
      let rd = null;
      try { rd = await openSound(r, AF); } catch (e) { rd = null; }
      if (r.stopped || !rd || rd.how === 'none' || !r.text) return;
      const list = r.ctx.textCues || [];
      let a = r.p0;
      for (let k = 0; k < 14 && list.filter((c) => c.start >= a && c.start < a + 45).length < 3; k++) a += 45;
      let heard = null;
      try { heard = await hearSound(r, rd, a, a + 45); } catch (e) { heard = null; }
      if (r.stopped || !r.text || !heard || heard.length < 2) return;
      const T = SRT(), sameScript = !!(T && T.scriptOf && T.scriptOf(heard.map((h) => ({text: h.text}))) === scriptOfCues(list));
      const res = C.match(list.filter((c) => c.start >= a - 75 && c.start <= a + 120).map((c) => ({s: c.start, e: c.end, src: sameScript ? c.text : ''})), heard, {max: 60});
      log(r, 'source', 'text_vet:' + res.verdict, '');
      const off = res.verdict === 'ok' && Math.abs(res.off) >= 0.4 ? res.off : 0;
      if (res.verdict !== 'no' && !off) return;
      // the lines made from the text go: from the track, the run and this title's cache
      for (const id of Array.from(r.cues.keys())) if (/^x\d/.test(String(id))) { r.w.drop(id); r.cues.delete(id); }
      for (const u of r.units) { try { if (u.ctl) u.ctl.abort(); } catch (e) { /* done */ } }
      r.units = [];
      if (r.ctx.titleId && typeof C.rewrite === 'function') { try { C.rewrite(r.ctx.titleId, r.lang.dst, (v) => ({cues: v.cues.filter((c) => !/^x\d/.test(String(c.id))), ranges: [], meta: v.meta})); } catch (e) { /* storage */ } }
      if (off) {
        r.ctx.textCues = list.map((c) => ({start: c.start + off, end: c.end + off, text: c.text})).filter((c) => c.end > 0);
        r.textOff = off; r.msg = tx('cache_shift', {o: (off > 0 ? '+' : '') + off.toFixed(1)});
      } else {
        r.text = false; r.ctx.textCues = null; r.ctx.textFallback = null;
        r.reader = rd;
        if (rd.duration && !r.duration) r.duration = rd.duration;
        r.gov = AF.governor ? AF.governor(r.ctx.video, r.ctx.nativeBuf, r.ctx.src) : null;
        r.msg = tx('text_bad');
      }
      log(r, 'source', off ? 'text_shift' : 'text_bad', r.msg);
      emitState(r, true);
      tick(r);
    }
    // ---------------------------------------------------------- one unit: hear -> library -> draft (hedged) -> write
    async function work(r, u, lead) {
      const A = D.ai();
      const signal = linked(r.ctl.signal, u.ctl.signal);
      let lines;
      const p = clock(r);
      // 9.4.8: the status line names the EARLIEST unit in flight (the one the viewer waits for), not the newest
      const head = r.units.filter((x) => x.st === 'run').sort((x, y) => x.a - y.a)[0] || u;
      if (head === u) emit('progress', {pct: pctOf(r), a: Math.floor(u.a / 60), b: Math.ceil(u.b / 60), code: r.text ? 'tr' : 'asr',
        text: tx(r.text ? 'tr' : 'asr', {a: Math.floor(u.a / 60), b: Math.ceil(u.b / 60)})});
      let combinedDone = false, producer = '';
      if (r.text) {
        lines = r.ctx.textCues.filter((c) => { const m = (c.start + c.end) / 2; return m >= u.a && m < u.b; })
          .map((c, i) => ({id: 'x' + Math.round(c.start * 1000), s: c.start, e: c.end, src: String(c.text || ''), tags: ''}));
      } else {
        const AF = D.af();
        u.stage = 'read'; u.stageAt = D.now();
        const pre = pfTake(r, u), got = pre ? await pre : null;      // 11.4.x: read (and heard) on the link pick
        const audio = got && got.audio ? got.audio : await r.reader.read(Math.max(0, u.a - OVERLAP), u.b + OVERLAP, signal);
        u.stage = 'asr'; u.stageAt = D.now();
        if (!audio || (!audio.bytes && !audio.fileUri)) {
          // 11.6.0: a sound format this device cannot decode is not "hearing needs a Gemini key" (code noear said so)
          if (audio && audio.why === 'codec') throw Object.assign(new Error('codec'), {code: 'codec'});
          return;                                            // nothing in that stretch (silence / end)
        }
        const keys = A.keys();
        // 11.15: the Worker hears (Whisper large-v3-turbo) when it is set up; its lines are translated in a second call
        const wkNow = wkEarOn(r) && !!audio.bytes;
        // C5: Gemini-only keys -> hear + translate in one call. 9.4.8: also the fast tier (the hold, catching up,
        // preset Fast): one round trip instead of two; Claude refines these lines later in idle time, in place
        let combined = !wkNow && (!keys.claude || !r.ready || r.catchup || r.tier === 'fast' || r.ctx.quality === 'fast');
        // 11.4.x: the first chunk of a run (nothing produced yet, the hold waits) asks the fastest (Flash-Lite) model first
        const warmUse = !!(got && got.asr && got.asr.cues && (got.asr.worker || combined || got.asr.cues.some((c) => c.t != null)));
        const asr = warmUse ? got.asr
          : await hear(r, audio, {combined, fast: !r.ready && !r.prod.length && Math.abs(u.a - r.p0) < 1, lang: r.lang.dst, hint: r.hint, title: r.ctx.title, prev: lastSrc(r, u.a), signal,
            after: r.ready ? -1 : hedgeAfter(r, 'gemini'), onAttempt: (x) => attempt(r, x)});
        if (asr.worker) combined = false;
        else if (warmUse) combined = asr.cues.some((c) => c.t != null);
        else if (wkNow) combined = false;            // the Worker failed and Gemini heard only (asked with combined false)
        if (asr.lang && !r.srcLang) r.srcLang = asr.lang;
        let cs = (audio.fileUri && audio.from != null ? clipTimes(asr.cues, audio.from, audio.to) : asr.cues).map((c) => Object.assign({}, c, {s: c.s + audio.start, e: c.e + audio.start}))
          .filter((c) => { const m = (c.s + c.e) / 2; return m >= u.a && m < u.b; });
        // VAD snap (D1): where the sound can be decoded on this device
        // 7.0.3: every container the browser's decoder takes (was AAC only), the cue STARTS move to the speech onsets
        // 11.15: not for Whisper's own segment times (it ran its own VAD in the Worker)
        if (AF && audio.bytes && !asr.worker && vadMime(audio.mime) && AF.decodeMono && AF.speechSegs && AF.align && r.ctx.vad !== false) {
          try {
            const d = await AF.decodeMono(audio.bytes);
            if (d) {
              const segs = AF.speechSegs(d.x, d.sr);
              cs = AF.align(cs.map((c) => Object.assign({}, c, {s: c.s - audio.start, e: c.e - audio.start, t: c.t || c.text})), segs, audio.dur || (u.b - u.a))
                .map((c) => Object.assign({}, c, {s: c.s + audio.start, e: c.e + audio.start}));
            }
          } catch (e) { /* Gemini's times */ }
        }
        // B2: one very long cue (Chinese / Japanese / Korean speech has no spaces) is cut at its marks; its translation (combined) then
        // is not valid for the pieces, so they are translated again
        if (cs.some((c) => widthOfCue(c) > 84)) cs = splitAsr(cs);
        lines = cs.map((c) => ({id: 'a' + Math.round(c.s * 10), s: c.s, e: c.e, src: c.text, t: combined ? c.t : null,
          tags: tagOf(c), sg: c.sg, tg: c.tg, c: c.c}));
        producer = asr.worker ? 'worker' : 'gemini';
        r.model = asr.model; r.provider = asr.provider;
        // M "Context": the speakers and their voice genders feed the character sheet Claude reads
        if (r.context && r.context.setSheet) { try { r.context.setSheet(cs.filter((c) => c.spk).map((c) => ({spk: c.spk, g: c.sg}))); } catch (e) { /* none */ } }
        combinedDone = combined;
      }
      if (!lines.length) return;
      if (r.stopped) return;
      // 11.15 draft (tlib.js, OFF unless tlib_on = '1'): genders / number the voices did not give, from a second subtitle
      // (Arabic / Russian ...) of the same video aligned by time - tags only, the words stay the source's
      { const TL = D.tl(); if (TL) { try { TL.annotate(lines, String(r.ctx.titleId || ''), r.text ? r.ctx.textCues : null); } catch (e) { /* never in the way */ } } }
      // L: the library first - an exact match with identical context is used directly, a near match is a hint
      // 11.15: the shared library's lines for these keys into the memory first (all devices' work; 1.5 s at most)
      if (r.wkLib && r.lang.dst === 'he') { const TL = D.tl(); if (TL && typeof TL.pull === 'function') { try { await within(TL.pull(lines.map((l) => l.src), {toTmem: true, pair: (r.srcLang || 'en').slice(0, 2) + '>' + r.lang.dst}), 1500); } catch (e) { /* the memory alone */ } } }
      if (r.stopped) return;
      const hints = new Array(lines.length).fill('');
      const TM = D.tm(), tmOn = !!(TM && TM.enabled());
      const L = TM ? null : D.lib();
      let tmPlan = null;
      if (tmOn) {
        // 11.6.0: the translation memory: a stored line is used directly only when its translation fits this speaker and
        // listener (Gemini's sg / tg); otherwise it is a hint for the model
        try {
          tmPlan = await TM.prepare(lines.map((l) => l.src), r.lang.dst, {src: r.srcLang || r.lang.src, titleId: r.ctx.titleId || '', context: r.context,
            tags: lines.map((l) => ({sg: l.sg, ag: l.tg})), level: 1});
          tmPlan.direct.forEach((d, i) => { const l = lines[i]; l.t = d.text; l.q = Math.max(1, Number(d.level) || 1); l.fromLib = true; });
          tmPlan.hint.forEach((h, i) => { if (h) hints[i] = h; });
        } catch (e) { tmPlan = null; }
      }
      if (L) {
        try {
          const ctxTags = {src: r.srcLang || r.lang.src, dst: r.lang.dst, titleId: r.ctx.titleId || '', genre: (r.ctx.meta && r.ctx.meta.genre) || '',
            tags: lines.map((l) => l.tags || '')};
          const got = await L.lookup(lines.map((l) => l.src), ctxTags);
          for (const h of got || []) {
            const l = lines[h.i];
            if (!l || !h.text) continue;
            if (h.exact) { l.t = h.text; l.q = Number(h.level) || 1; l.fromLib = true; }
            else hints[h.i] = h.text;
          }
        } catch (e) { /* no library */ }
      }
      r.allLines += lines.length; r.libLines += lines.filter((l) => l.fromLib).length;
      // the draft: lines without a translation yet (hedged: both providers' fastest model in parallel, M)
      const todo = lines.map((l, i) => (l.t ? -1 : i)).filter((i) => i >= 0);
      if (combinedDone) lines.forEach((l) => { if (l.t && !l.fromLib) l.q = 1; });
      let trFree = false;
      if (todo.length) {
        u.stage = 'tr'; u.stageAt = D.now();
        const urgent = !r.ready || r.live || lead < 45 || r.tier === 'fast' || r.ctx.quality === 'fast';   // the guardian's fast tier too   // preset Fast: the draft tier only
        const role = urgent ? 'draft' : 'quality';
        const res = await translate(r, todo.map((i) => lines[i].src), role, {context: r.context, tags: todo.map((i) => lines[i].tags),
          hints: todo.map((i) => hints[i]), signal, src: r.srcLang, producer, after: role === 'draft' ? 0 : hedgeAfter(r, 'claude'),
          onAttempt: (x) => attempt(r, x), onError: (e) => { if (e && (e.code === 'rate' || e.code === 'quota_day')) aimd429(r); }});
        todo.forEach((i, k) => { lines[i].t = res.lines[k]; lines[i].q = res.level; });
        trFree = res.level === 0 || !!res.partialFree;
        if (res.level === 0) { r.free += todo.length; if (r.free === todo.length) log(r, 'quota', 'free', tx('free')); }
        else { r.model = res.model || r.model; r.provider = res.provider || r.provider; producer = res.provider; }
      }
      // 11.6.0: what the AI gave (the lines sent with hints, and the probes - also when the hearing call translated them)
      if (tmPlan) {
        try { TM.done(tmPlan, lines.map((l, i) => (l.fromLib || !l.t || !(l.q > 0) || (todo.indexOf(i) >= 0 ? trFree : !tmPlan.probe.has(i)) ? null : l.t)), {learn: false}); } catch (e) { /* the store */ }
      }
      if (r.stopped) return;
      for (const l of lines) put(r, l);
      u.q = Math.min.apply(null, lines.map((l) => l.q || 0));
      persist(r, lines);
      // M: cross-check risky lines by the other provider (not awaited; live: fast tier only, no check)
      if (!r.live) crossCheck(r, lines.filter(risky), producer);
    }
    const tagOf = (c) => (c.spk || c.sg !== '?' || c.tg !== '?' ? (c.spk || 'A') + ':' + (c.sg || '?') + '>' + (c.to || '?') + ':' + (c.tg || '?') : '');
    const risky = (l) => !l.fromLib && l.q > 0 && ((l.c != null && l.c < 0.6) || (/\byou\b/i.test(l.src) && (l.tg === '?' || l.sg === '?')) || /(^|[a-z,] )[A-Z][a-z]{2,}/.test(l.src));
    function lastSrc(r, t) {
      return Array.from(r.cues.values()).filter((c) => c.s < t && c.s > t - 60 && c.src).sort((a, b) => a.s - b.s).slice(-3).map((c) => c.src);
    }
    function hedgeAfter(r, prov) {
      // W: a request beyond its learned p95 -> the next model starts too
      const all = Object.keys(stats).filter((m) => (prov === 'gemini' ? /^gemini/ : /^claude/).test(m)).map((m) => p95(stats[m].lat, 0)).filter((x) => x > 0);
      return all.length ? Math.max(3000, Math.min.apply(null, all)) : 8000;
    }
    function attempt(r, a) {
      const s = stats[a.model] = stats[a.model] || {n: 0, fail: 0, lat: []};
      s.n++;
      if (a.ok) { s.lat.push(a.ms || 0); if (s.lat.length > 40) s.lat.shift(); }
      else {
        s.fail++;
        if (a.code === 'invalid') log(r, 'invalid', 'redo', tx('invalid'), a.model);
        else if (a.code === 'rate' || a.code === 'quota_day') log(r, 'quota', 'rotate', tx('quota'), a.model);
        else if (a.code === 'timeout' || a.code === 'overloaded' || a.code === 'server') log(r, a.code, 'park', tx('park'), a.model);
      }
      saveStats();
    }
    function put(r, l) {
      if (r.stopped) return;      // 11.6.0: a late answer (cross-check, idle upgrade) after stop() wrote into the track
      const p = clock(r);
      const old = r.cues.get(l.id);
      if (old && (old.q || 0) > (l.q || 0)) return;
      // D1: a line within [p - 1, p + 30] is never rewritten (a draft is only replaced away from the playhead)
      if (old && old.t && old.t !== l.t && l.s >= p - PROTECT_BEFORE && l.s <= p + PROTECT_AFTER && r.ready && playing(r)) { old.pendingT = l.t; old.pendingQ = l.q; return; }
      const c = Object.assign({}, old || {}, {id: l.id, s: l.s, e: l.e, src: l.src, t: l.t, q: l.q || 0, tags: l.tags || ''});
      if (l.sg) c.sg = l.sg;                     // 11.6.0: the genders stay with the cue (the idle pass teaches the store with them)
      if (l.tg) c.tg = l.tg;
      r.cues.set(l.id, c);
      r.w.put(c);
      emit('cue', {id: c.id, s: c.s, e: c.e, t: c.t, q: c.q});
    }
    function persist(r, lines) {
      // 11.15: this run's lines for the shared library (sent in 200s, and at stop)
      if (r.wkLib && r.lang.dst === 'he' && !r.live) {
        r.wkOut = (r.wkOut || []).concat(lines.filter((l) => l && !l.fromLib && l.q > 0 && l.src && l.t)).slice(-2000);
        wkPush(r, false);
      }
      const C = D.cache();
      if (C && r.ctx.titleId && !r.live) { try { C.putCues(r.ctx.titleId, r.lang.dst, lines.map((l) => ({id: l.id, s: l.s, e: l.e, src: l.src, t: l.t, q: l.q, tags: l.tags}))); } catch (e) { /* storage */ } }
      // 11.6.0: the translation memory learns the AI's lines (with the speakers' genders); the 7.0 library keeps getting
      // them too (its Drive sync) unless the viewer switched the memory off
      const TM = D.tm();
      if (TM && TM.enabled()) {
        try {
          TM.learn(lines.filter((l) => l && !l.fromLib && l.q > 0 && l.src && l.t).map((l) => ({s: l.src, t: l.t, src: r.srcLang || r.lang.src, dst: r.lang.dst,
            ti: r.ctx.titleId || '', sg: l.sg, ag: l.tg, level: l.q, kind: 'ai'})), {context: r.context}).catch(() => 0);
        } catch (e) { /* the store */ }
      }
      const L = TM && !TM.enabled() ? null : D.lib();
      if (L && typeof L.put === 'function') {
        try {
          L.put(lines.filter((l) => !l.fromLib && l.q > 0 && l.src && l.t).map((l) => {
            // tmlib.js entry: s = source text, t = translation, src/dst = the language pair, sg/ag = speaker/addressee gender
            const e = {s: l.src, t: l.t, src: r.srcLang || r.lang.src, dst: r.lang.dst, level: l.q, titleId: r.ctx.titleId || '', genre: (r.ctx.meta && r.ctx.meta.genre) || ''};
            if (l.sg === 'm' || l.sg === 'f') e.sg = l.sg;
            if (l.tg === 'm' || l.tg === 'f') e.ag = l.tg;
            return e;
          }));
        } catch (e) { /* library */ }
      }
    }
    async function crossCheck(r, lines, producer) {
      if (!lines.length || r.stopped) return;
      const A = D.ai();
      try {
        const res = await A.polishLines(lines.map((l) => ({src: l.src, out: l.t, tags: l.tags})), r.lang.dst, 'check',
          {producer, context: r.context, signal: r.ctl.signal, onAttempt: (x) => attempt(r, x)});
        Object.keys(res.changed).forEach((i) => { const l = lines[i]; put(r, Object.assign({}, l, {t: res.changed[i], q: Math.max(2, l.q)})); });
        lines.forEach((l) => { if (!(l.id in res.changed)) { /* confirmed */ } });
      } catch (e) { /* the draft stays */ }
    }

    // ---------------------------------------------------------- idle time (pause / end): upgrade + polish, read-only
    async function idle(r, p) {
      if (r.idleBusy || r.stopped || r.offline || D.now() < (r.idleAt || 0)) return;   // backoff after a pass that gained nothing
      const A = D.ai();
      if (!A || !A.route) return;
      // first the lines below quality (free / draft), nearest ahead first, then polish (Opus / Sonnet, changed lines only)
      const list = Array.from(r.cues.values()).filter((c) => c.src && c.t).sort((a, b) => Math.abs(a.s - p) - Math.abs(b.s - p));
      const low = list.filter((c) => (c.q || 0) < 2).slice(0, 40);
      const role = low.length ? 'quality' : 'polish';
      if (role === 'polish' && r.ctx.quality === 'fast') return;          // preset Fast: no polish pass
      const batch = low.length ? low : list.filter((c) => (c.q || 0) === 2).slice(0, 40);
      if (!batch.length || !A.route(role).length) return;
      r.idleBusy = true;
      try {
        if (role === 'quality') {
          const res = await A.translateRole(batch.map((c) => c.src), r.lang.dst, 'quality', {context: r.context, tags: batch.map((c) => c.tags), signal: r.ctl.signal,
            src: r.srcLang, onAttempt: (x) => attempt(r, x)});
          if (res.level > 0) batch.forEach((c, k) => put(r, Object.assign({}, c, {t: res.lines[k], q: res.level})));
          if (!(res.level >= 2)) r.idleAt = D.now() + IDLE_BACKOFF;     // the same batch would come back next tick: wait
        } else {
          const res = await A.polishLines(batch.map((c) => ({src: c.src, out: c.t, tags: c.tags})), r.lang.dst, 'polish', {context: r.context, signal: r.ctl.signal, onAttempt: (x) => attempt(r, x)});
          batch.forEach((c, k) => put(r, Object.assign({}, c, {t: res.changed[k] != null ? res.changed[k] : c.t, q: 3})));
        }
        persist(r, batch.map((c) => r.cues.get(c.id)));
      } catch (e) { r.idleAt = D.now() + IDLE_BACKOFF; }
      finally { r.idleBusy = false; }
    }

    // ---------------------------------------------------------- the guardian (W)
    function guardian(r, p, lead) {
      const now = D.now();
      // AIMD: +1 per 20 s without a 429
      if (now - r.kRaise >= 20000 && now - r.k429 >= 20000 && r.K < KMAX) { r.K++; r.kRaise = now; }
      // Q: quota came back -> level-0 lines are upgraded (every 30 s; 9.4.8: also during a seek hold)
      if (r.free && now - (r.upAt || 0) > 30000) {
        r.upAt = now;
        const A = D.ai();
        if (A && A.route && A.route('draft').length) upgradeFree(r, p);
      }
      if (!r.ready || r.live) return;
      // production falling (lead shrinking under the safe line): more concurrency and the fast tier; back when safe
      const safe = Math.max(45, unitP95(r) + 15);
      if (playing(r) && lead < safe * 0.6 && r.tier !== 'fast') { r.tier = 'fast'; r.K = Math.min(KMAX, r.K + 2); log(r, 'lead', 'fast', tx('fast')); }
      else if (r.tier === 'fast' && lead >= safe * 1.2) { r.tier = 'quality'; log(r, 'lead', 'quality', tx('back')); }
      // pending refinements that waited for the playhead to move on
      for (const c of r.cues.values()) if (c.pendingT && (c.s < p - PROTECT_BEFORE || c.s > p + PROTECT_AFTER)) { const t = c.pendingT, q = c.pendingQ; delete c.pendingT; delete c.pendingQ; put(r, Object.assign({}, c, {t, q})); }
      // no unit finished for 90 s while playing and nothing covers the playhead: restart without losing work
      if (playing(r) && lead < 1 && now - r.lastDone > 90000 && (r.reader || r.text)) {
        r.lastDone = now;
        for (const u of r.units) if (u.st === 'run') { try { u.ctl.abort(); } catch (e) { /* gone */ } }
        r.units = r.units.filter((u) => u.st === 'done' || u.st === 'vfy');   // 11.6.0: a cache check under way stays
        r.K = K0;
        log(r, 'stall', 'restart', tx('restart'));
      }
    }
    async function upgradeFree(r, p) {
      const A = D.ai();
      const low = Array.from(r.cues.values()).filter((c) => (c.q || 0) === 0 && c.src && (c.s < p - PROTECT_BEFORE || c.s > p + PROTECT_AFTER))
        // 7.0 (live check): the lines the viewer meets next first (ahead, nearest first), the ones behind last
        .sort((a, b) => ((a.s < p ? 1e7 : 0) + Math.abs(a.s - p)) - ((b.s < p ? 1e7 : 0) + Math.abs(b.s - p))).slice(0, 40);
      if (!low.length) { r.free = 0; return; }
      try {
        const res = await A.translateRole(low.map((c) => c.src), r.lang.dst, 'draft', {context: r.context, signal: r.ctl.signal, src: r.srcLang, onAttempt: (x) => attempt(r, x)});
        if (res.level > 0) { low.forEach((c, k) => put(r, Object.assign({}, c, {t: res.lines[k], q: res.level}))); r.free = Math.max(0, r.free - low.length); log(r, 'quota', 'upgrade', tx('back')); }
      } catch (e) { /* later */ }
    }
    // 9.4.5: the progress watchdog. A unit whose sound read brought nothing for READ_STUCK (Telegram: no part arrived,
    // measured on tgplay's AI reader) or whose transcription runs far past its usual time is diagnosed, logged in the
    // repair log, shown in the panel, cancelled and planned again; on a second stuck read the text path is tried and,
    // with nothing produced yet, the reason stays on the chip (never a silent 0%).
    function aiDiag() {
      let st = null;
      try { st = typeof G.TNTgAiStatus === 'function' ? G.TNTgAiStatus() : null; } catch (e) { st = null; }
      return st;
    }
    function revive(r, why) {
      if (r.stopped) return;
      let n = 0;
      for (const u of r.units) if (u.st === 'run') { try { u.ctl.abort(); n++; } catch (e) { /* gone */ } }
      if (n) log(r, 'stall', why, tx(why === 'net' ? 'rev_net' : 'rev_vis'));
      if (r.ticking) tick(r);
    }
    function stuckCheck(r) {
      if (r.stopped || r.text) return;
      const now = D.now(), st = aiDiag();
      const mark = st ? st.parts + st.cached : -1;
      for (const u of r.units) {
        if (u.st !== 'run' || u.stuck || !u.stage) continue;
        if (u.stage === 'read' && st && mark !== u.mark) { u.mark = mark; u.stageAt = now; continue; }   // bytes still arrive
        const lim = u.stage === 'asr' || u.stage === 'tr' ? Math.max(60000, 3 * p95(r.unitMs, 12000)) : st ? READ_STUCK : 3 * READ_STUCK;
        if (now - (u.stageAt || u.t0) < lim) continue;
        u.stuck = true;
        r.stuckN = (r.stuckN || 0) + 1;
        r.lastFail = 'stuck'; r.lastFailAt = now;        // 11.6.0: a stuck unit is a failure for the automatic reset
        const code = u.stage === 'read' ? 'stuck_read' : 'stuck_asr';
        let why = '';
        if (code === 'stuck_read' && st) why = st.phase === 'flood' ? tx('d_flood') : st.phase === 'queue' ? tx('d_queue') : st.phase === 'error' ? tx('d_error', {e: st.last || '?'}) : tx('d_read');
        const text = tx(code) + (why ? ' (' + why + ')' : '');
        r.msg = r.stallMsg = text;
        log(r, 'stall', code, text);
        emit('progress', {pct: pctOf(r), a: Math.floor(u.a / 60), b: Math.ceil(u.b / 60), code, text});
        try { u.ctl.abort(); } catch (e) { /* gone */ }
        if (r.stuckN >= 2 && !r.units.some((x) => x.st === 'done' && !x.cached)) r.err = {code, text, act: 'wait'};
        if (code === 'stuck_read' && r.stuckN >= 2 && !r.textTried && typeof r.ctx.textFallback === 'function') {
          r.textTried = true;
          textInstead(r).then((ok) => { if (ok && !r.stopped) { r.err = null; r.msg = tx('to_text'); log(r, 'source', 'text', r.msg); emitState(r, true); } });
        }
        emitState(r, true);
      }
    }
    // a line ready for now but not on screen while the video plays -> re-attach / re-show, count `miss`
    function watchdog(r, p) {
      if (!r.ready || !r.w.track || r.ctx.show === false || !playing(r)) return;
      const off = Number(r.w.track.__tnOff) || 0;
      const due = Array.from(r.cues.values()).some((c) => c.s + off <= p && c.e + off > p);
      if (!due) return;
      const tr = r.w.track;
      const active = tr.activeCues;
      if (tr.mode !== 'showing' || !r.w.attached() || (active && active.length === 0 && r.missAt && D.now() - r.missAt > 1000)) {
        r.miss++;
        try { tr.mode = 'hidden'; tr.mode = 'showing'; } catch (e) { /* gone */ }
        log(r, 'display', 'reattach', tx('reattach'));
        r.missAt = 0;
      } else if (active && active.length === 0) { r.missAt = r.missAt || D.now(); }
      else r.missAt = 0;
    }

    // ---------------------------------------------------------- state
    function snapshot() {
      const r = run;
      if (!r) return {phase: 'off', ready: true, err: null};
      const levels = Array.from(r.cues.values()).filter((c) => { const p = r.lastP; return c.s >= p - 5 && c.s <= p + 60; }).map((c) => c.q || 0);
      return {phase: r.phase, ready: r.ready, pct: pctOf(r), eta: etaSec(r), dry: !!r.dry, catchup: !!r.catchup, holds: r.holds || 0,
        lead: Math.max(0, Math.round((r.lead || 0) * 10) / 10), level: levels.length ? Math.min.apply(null, levels) : 0,
        model: r.model, provider: r.provider, libShare: r.allLines ? Math.round((r.libLines / r.allLines) * 100) : 0,
        k: r.K, kind: r.kind, src: r.srcLang || r.lang.src, dst: r.lang.dst, srcLang: r.srcLang, live: r.live,
        liveLead: r.live ? liveTarget(r) : 0, msg: r.msg, err: r.err, recover: r.recover.slice(), miss: r.miss, track: r.w ? r.w.track : null,
        readyWhy: r.readyWhy || '', tier: r.tier, free: r.free, kindText: !!r.text, via: (r.reader && r.reader.via) || '',
        full: !r.ready && fullOn(r)};   // 11.6.0: the hold waits for the whole video (the player shows the error + choice instead of playing)
    }
    let lastSig = '';
    function emitState(r, force) {
      const s = snapshot();
      const sig = [s.phase, s.ready, s.pct, Math.round(s.lead), s.level, s.model, s.libShare, s.k, s.eta, s.err && s.err.code, s.recover.length, s.miss, s.liveLead, s.catchup, s.full].join('|');
      if (!force && sig === lastSig) return;
      lastSig = sig;
      emit('state', s);
    }
    function linked(a, b) {
      const c = new AbortController();
      const f = () => c.abort();
      for (const s of [a, b]) if (s) { if (s.aborted) c.abort(); else s.addEventListener('abort', f, {once: true}); }
      return c.signal;
    }

    const E = {
      start, stop,
      state: snapshot,
      on(evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); return () => { listeners[evt] = (listeners[evt] || []).filter((x) => x !== fn); }; },
      async setLang(dst) {
        const r = run;
        if (!r || !dst || dst === r.lang.dst) return snapshot();
        const ctx = Object.assign({}, r.ctx, {lang: Object.assign({}, r.lang, {dst}), hold: {maxMs: 1}});
        return start(ctx);
      },
      // 11.6.0 (owner 17/12): a subtitle in another language was found while the SOUND is translated: it becomes the
      // source of the rest (seconds per chunk instead of hearing it, and the exact words). Its clock is checked against
      // what this video says (the lines heard so far, else a 45 s sample) - by the words when it is in the spoken
      // language, else by the start times - and moved by the measured shift. No match -> false: the sound stays.
      // cues = [{start, end, text}], o = {lang: the subtitle's language}. -> Promise<false | {off, hits}>
      async useText(cues, o) {
        o = o || {};
        const r = run, C = D.cache();
        if (!r || r.stopped || r.text || r.live || !C || typeof C.match !== 'function' || !Array.isArray(cues)) return false;
        const list = prepCues(cues.map((c) => ({start: Number(c.start), end: Number(c.end), text: String((c && c.text) || '')}))
          .filter((c) => isFinite(c.start) && c.end > c.start && c.text.trim()));
        if (!list || list.length < 10) return false;
        const subLang = String(o.lang || '').toLowerCase().slice(0, 2).replace('iw', 'he') || scriptOfCues(list);
        if (subLang && subLang === r.lang.dst) return false;               // already the target language: not a source
        let heard = Array.from(r.cues.values()).filter((c) => c.src && /^a\d/.test(String(c.id))).sort((x, y) => x.s - y.s).map((c) => ({s: c.s, e: c.e, text: c.src}));
        if (heard.length < 6) { const p = clock(r); try { const h = await hearAt(r, p, p + 45); if (h) heard = heard.concat(h); } catch (e) { /* below */ } }
        if (run !== r || r.stopped || r.text || heard.length < 3) return false;
        const a = heard[0].s - 90, b = heard[heard.length - 1].s + 90;
        const T = SRT(), sameScript = !!(T && T.scriptOf && T.scriptOf(heard.map((h) => ({text: h.text}))) === scriptOfCues(list));
        const res = C.match(list.filter((c) => c.start >= a && c.start <= b).map((c) => ({s: c.start, e: c.end, src: sameScript ? c.text : ''})), heard, {max: 60});
        if (res.verdict !== 'ok') { log(r, 'source', 'text_nomatch', ''); return false; }
        const off = Math.abs(res.off) >= 0.2 ? res.off : 0;
        r.ctx.textCues = list.map((c) => ({start: c.start + off, end: c.end + off, text: c.text})).filter((c) => c.end > 0);
        r.text = true; r.textOff = off;
        if (subLang) r.srcLang = subLang;
        r.msg = tx('text_src'); log(r, 'source', 'text', r.msg);
        emitState(r, true);
        return {off, hits: res.hits};
      },
      // the Fast / Balanced / Best preset of the player panel (ai_quality): applies to the next unit / idle pass
      setQuality(q) { const r = run; if (r && /^(fast|balanced|best)$/.test(String(q))) { r.ctx.quality = String(q); emitState(r, true); } return snapshot(); },
      backToLive() { if (run && run.live) { run.backLive = true; emitState(run, true); } },
      cuesAt(t) { const r = run; if (!r) return []; return Array.from(r.cues.values()).filter((c) => c.s <= t && c.e > t).map((c) => ({s: c.s, e: c.e, t: c.t})); },
      // 7.0.1 leftover: warm the first minutes of a title BEFORE it plays (a focused result row / the link sheet).
      // A separate headless engine: no video, no track shown, the clock stands at 0; lines go to the cache (aicache)
      // under titleId, so the real start finds them. Ends when [0, upTo] is covered, after maxMs, or on signal.
      // -> Promise<{ok, covered}>. Nothing without a titleId or keys, never for live.
      prefetch(ctx, o) {
        o = o || {};
        ctx = ctx || {};
        const A = D.ai(), keys = A && A.keys ? A.keys() : {};
        const ws = D.wk() && D.wk().readySync ? D.wk().readySync() : null;      // 11.15: the Worker alone is enough
        if (!ctx.titleId || ctx.kind === 'live' || !(keys.any || (ws && ws.asr))) return Promise.resolve({ok: false, covered: 0});
        const sub = create(deps), upTo = o.upTo || 60, maxMs = o.maxMs || 120000;
        const c2 = Object.assign({}, ctx, {video: null, track: {addCue() {}, removeCue() {}, cues: []}, show: false, clock: () => 0, playing: () => false, hold: {maxMs: 1}});
        return new Promise((res) => {
          let done = false, t1 = null, poll = null;
          const end = () => { if (done) return; done = true; clearTimeout(t1); if (poll) poll(); const rr = sub._run(); const cov = rr ? coveredTo(rr, 0) : 0; sub.stop(); res({ok: cov >= upTo, covered: cov}); };
          t1 = setTimeout(end, maxMs);
          if (o.signal) { if (o.signal.aborted) return end(); o.signal.addEventListener('abort', end, {once: true}); }
          poll = D.every(() => { const rr = sub._run(); if (!rr || rr.stopped || rr.err || (coveredTo(rr, 0) >= upTo)) end(); }, 500);
          Promise.resolve(sub.start(c2)).catch(end);
        });
      },
      warm,
      // 23/12: the head start is dropped (a subtitle in the viewer's language came first: its sound read stops, nothing is heard)
      unwarm() { pfDrop(); },
      _tick() { if (run) tick(run); },
      _run: () => run,
      _stats: stats,
      create,
      _clipTimes: clipTimes,
      // 7.1.4: the player's error strings: code -> {text, act} in he/en/ru (audiofetch why codes + the engine's own)
      codes(lang) {
        const out = {}, AF = D.af(), L = lang || uiLang();
        for (const k of ['nokey', 'cannot', 'embed', 'noear']) out[k] = {text: (TX[L] || TX.en)[k], act: k === 'nokey' ? 'none' : k === 'noear' ? 'wait' : 'app'};
        if (AF && AF.WHY) for (const k of Object.keys(AF.WHY)) { const x = AF.explain(k, L); out[k] = {text: x.text, act: x.act}; }
        return out;
      },
    };
    return E;
  }

  // 7.0.3: the audio the device's decodeAudioData reads (ADTS AAC, MP4 / M4A, MP3, WebM / Ogg Opus, WAV)
  function vadMime(m) { return /^audio\/(aac|mp4|x-m4a|m4a|mpeg|mp3|webm|ogg|wav|x-wav|wave)(?![a-z0-9-])/i.test(String(m || '')); }
  const ENGINE = create();
  ENGINE.worker = WK;                              // 11.15: the helper Worker client (settings row, Kodi notes in docs)
  ENGINE._makeWorker = makeWorker;
  ENGINE._splitAudio = splitAudio;
  ENGINE._vadMime = vadMime;
  ENGINE._readSlots = readSlots;
  G.TNSubEngine = ENGINE;
  if (typeof module !== 'undefined' && module.exports) module.exports = ENGINE;
})(typeof self !== 'undefined' ? self : globalThis);
