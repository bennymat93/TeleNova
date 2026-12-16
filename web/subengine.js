'use strict';
// V7.0 AI subtitle engine (design700 D1, D2-A, D3-D6; addendum M, Q, W, T, L). One engine per page; the player (B)
// starts it, gates play() on its 'state' events and draws the UI from them. The engine NEVER pauses or plays the video:
// it only reads the clock. Pause = work ahead (read-only), polish in idle time.
//
// ---------------------------------------------------------------- PUBLIC API (self.TNSubEngine; require()-able)
//   start(ctx) -> Promise<state>   ctx = {video | clock() -> s, src, kind: 'file'|'hls'|'live'|'embed',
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
  const IDLE_BACKOFF = 30000;                     // 7.0: a paused refine pass that raised nothing waits this long
  const PROTECT_BEFORE = 1, PROTECT_AFTER = 30;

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

  function create(deps) {
    deps = deps || {};
    const D = {
      ai: () => deps.ai || G.TNAI || null,
      af: () => deps.af || G.TNAudioFetch || null,
      cache: () => deps.cache || G.TNAiCache || null,
      lib: () => { const L = deps.lib || G.TNLib; return L && typeof L.lookup === 'function' ? L : null; },
      now: deps.now || (() => Date.now()),
      every: deps.every || ((fn, ms) => { const t = setInterval(fn, ms); return () => clearInterval(t); }),
      Cue: () => deps.VTTCue || G.VTTCue || G.TextTrackCue,
    };
    const listeners = {state: [], progress: [], cue: [], recover: []};
    const emit = (evt, x) => { for (const f of (listeners[evt] || []).slice()) { try { f(x); } catch (e) { /* the UI */ } } };
    let run = null;                          // the current run
    let pf = null;                           // 11.4.x: the head start of warm() (link pick / pre-roll), taken by the next start()
    const stats = {};                        // model -> {n, fail, lat: []}  (W: persisted)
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
        show() { if (track && ctx.show !== false && track.mode !== 'showing') { try { track.mode = 'showing'; } catch (e) { /* gone */ } } },
        attached() { if (!track || !v || !v.textTracks) return true; return Array.from(v.textTracks).indexOf(track) >= 0; },
        count: () => byId.size,
      };
    }

    // ---------------------------------------------------------- one run
    async function start(ctx) {
      stop();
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
      const keys = A && A.keys ? A.keys() : {any: false};
      if (!keys.any) {
        if (!r.text) return fail(r, 'nokey');
      }
      // the cache: a title already done starts at once at its best level
      if (!r.live && ctx.titleId) {
        try {
          const C = D.cache();
          const got = C ? await C.getTitle(ctx.titleId, lang.dst) : null;
          if (got && got.cues.length) {
            for (const c of got.cues) { r.cues.set(c.id, Object.assign({}, c)); r.w.put(c); }
            r.cached = got;
            r.units = (got.ranges || []).map((x) => ({a: x[0], b: x[1], st: 'done', q: got.level, cached: true}));
          }
        } catch (e) { /* no cache */ }
        // 7.0 (live check): a cached title ends the pre-roll now, not after the audio reader opened (~3 s saved)
        if (r.cached && !r.stopped) { try { prerollCheck(r, r.p0, coveredTo(r, r.p0) - r.p0); } catch (e) { /* the tick decides */ } }
      }
      if (r.stopped) return snapshot();
      // the source
      // 9.4.8: the add-on gave subtitles in another language (Stremio stream.subtitles): translate that text first -
      // seconds instead of hearing the sound; the sound stays the fallback when the text gives nothing
      if (!r.text && ctx.preferText && typeof ctx.textFallback === 'function') { await textInstead(r); if (r.stopped) return snapshot(); }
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
      const A = D.ai();
      x.first = x.audio.then((audio) => (audio && (audio.bytes || audio.fileUri) && !x.ctl.signal.aborted
        ? A.asr(audio, {combined: true, fast: true, lang: x.lang.dst, hint: String(x.ctx.srcHint || '').toLowerCase(), title: x.ctx.title, prev: [], signal: x.ctl.signal})
          .then((asr) => ({audio, asr}), () => ({audio}))
        : (audio ? {audio} : null))).catch(() => null);
    }
    function warm(ctx, o) {
      o = o || {};
      ctx = Object.assign({}, ctx || {});
      const lang = Object.assign({src: 'auto', dst: 'he'}, ctx.lang || {});
      const A = D.ai(), AF = D.af(), keys = A && A.keys ? A.keys() : {};
      const kind = ctx.kind || 'file';
      if (!ctx.src || kind === 'live' || kind === 'embed' || !A || typeof A.asr !== 'function' || !AF || typeof AF.open !== 'function' || !keys.gemini) return null;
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
      run = null;
      emit('state', {phase: 'off', ready: true, err: null});
    }
    const clock = (r) => {
      const c = r.ctx;
      try { if (typeof c.clock === 'function') return Number(c.clock()) || 0; return (c.video && Number(c.video.currentTime)) || 0; } catch (e) { return 0; }
    };
    const playing = (r) => {
      const c = r.ctx;
      try { if (typeof c.playing === 'function') return !!c.playing(); return !!(c.video && !c.video.paused && !c.video.ended); } catch (e) { return true; }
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

    // ---------------------------------------------------------- the scheduler tick (4 Hz; also the watchdog)
    function tick(r) {
      if (r.stopped || r !== run) return;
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
      for (const u of r.units) if (u.st === 'run' && (u.b < p - 5 || u.a > p + 2 * UNIT)) { try { u.ctl.abort(); } catch (e) { /* gone */ } }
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
      const end = r.live ? (r.reader && r.reader.edge ? r.reader.edge() : p + 60) : (r.duration ? Math.min(r.duration, p + HORIZON) : p + HORIZON);
      // 7.0.2 (harmony 5): 0 governor slots (rebuffer, lead > 20 s) stay 0 - the next tick (250 ms) asks again
      const gs = r.gov && !r.text ? r.gov.slots(r.lead) : KMAX;
      const slots = Math.min(r.K, gs === 0 ? 0 : r.gov && !r.text ? gs + (playing(r) ? 0 : KMAX) : KMAX);
      while (r.inflight < slots) {
        const a = nextGap(r, Math.max(0, r.live ? Math.max(p, (r.liveFrom || p)) : p), end);
        if (a < 0 || a >= end - 0.5) break;
        // 9.4.8: chunk length grows with the distance from the playhead: 20 s at the playhead (a fast first cue, also
        // after a seek / while catching up), 60 s next, then 120, then 150 - every chunk is due when the viewer gets there
        const ahead = a - p;
        const len = r.live ? LIVE_UNIT : ahead < 1 ? FIRST : ahead < 30 ? 40 : ahead < 60 ? 60 : ahead < 200 ? 120 : UNIT;   // 11.2.1: 20 -> 40 -> 60: the 2nd unit is due before the 1st runs out
        const u = {a, b: Math.min(end, a + len), st: 'run', tries: 0, ctl: new AbortController(), t0: D.now()};
        if (u.b - u.a < 1) break;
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
      r.lastDone = D.now();
      r.failRow = 0; r.stuckN = 0;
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
      const pc = Math.max(0, Math.min(100, Math.floor(((coveredTo(r, a) - a) / Math.max(1, need)) * 100)));
      if (r.ready || r.live) return pc;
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
      const maxMs = (r.ctx.hold && r.ctx.hold.maxMs) || 15000;
      const elapsed = D.now() - r.t0;
      const C = D.cache();
      const target = r.duration ? Math.min(r.p0 + HORIZON, r.duration) : r.p0 + HORIZON;
      let why = '';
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
      const maxMs = (r.ctx.hold && r.ctx.hold.maxMs) || 15000, el = (D.now() - r.t0) / 1000, capLeft = Math.max(0, maxMs / 1000 - el);
      const pu = unitP95(r), L = Math.max(0, coveredTo(r, r.p0) - r.p0);
      let eta;
      if (!r.unitMs.length || !r.prod.length) eta = Math.max(1, Math.min(pu, FIRST) * 0.6 - el);
      else eta = Math.max(Math.max(0, requiredLead(r, r.p0) - L) / Math.max(0.05, rate(r) * SAFETY), lateBy(r, r.p0));
      eta = Math.max(0, Math.ceil(Math.min(eta, capLeft)));
      // 9.4.8: a countdown that counts down: a higher new estimate is shown only once the shown one ran out
      if (r.etaKey !== r.t0) { r.etaKey = r.t0; r.etaShow = eta; r.etaAt = D.now(); return eta; }
      const shown = Math.max(0, r.etaShow - (D.now() - r.etaAt) / 1000);
      if (eta <= shown || shown < 1) { r.etaShow = eta; r.etaAt = D.now(); return eta; }
      return Math.ceil(shown);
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
          if (audio && audio.why === 'codec') throw Object.assign(new Error('codec'), {code: 'noear'});
          return;                                            // nothing in that stretch (silence / end)
        }
        const keys = A.keys();
        // C5: Gemini-only keys -> hear + translate in one call. 9.4.8: also the fast tier (the hold, catching up,
        // preset Fast): one round trip instead of two; Claude refines these lines later in idle time, in place
        const combined = !keys.claude || !r.ready || r.catchup || r.tier === 'fast' || r.ctx.quality === 'fast';
        // 11.4.x: the first chunk of a run (nothing produced yet, the hold waits) asks the fastest (Flash-Lite) model first
        const asr = got && got.asr && combined && got.asr.cues ? got.asr
          : await A.asr(audio, {combined, fast: !r.ready && !r.prod.length && Math.abs(u.a - r.p0) < 1, lang: r.lang.dst, hint: r.hint, title: r.ctx.title, prev: lastSrc(r, u.a), signal,
            after: r.ready ? -1 : hedgeAfter(r, 'gemini'), onAttempt: (x) => attempt(r, x)});
        if (asr.lang && !r.srcLang) r.srcLang = asr.lang;
        let cs = (audio.fileUri && audio.from != null ? clipTimes(asr.cues, audio.from, audio.to) : asr.cues).map((c) => Object.assign({}, c, {s: c.s + audio.start, e: c.e + audio.start}))
          .filter((c) => { const m = (c.s + c.e) / 2; return m >= u.a && m < u.b; });
        // VAD snap (D1): where the sound can be decoded on this device
        // 7.0.3: every container the browser's decoder takes (was AAC only), the cue STARTS move to the speech onsets
        if (AF && audio.bytes && vadMime(audio.mime) && AF.decodeMono && AF.speechSegs && AF.align && r.ctx.vad !== false) {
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
        producer = 'gemini';
        r.model = asr.model; r.provider = asr.provider;
        // M "Context": the speakers and their voice genders feed the character sheet Claude reads
        if (r.context && r.context.setSheet) { try { r.context.setSheet(cs.filter((c) => c.spk).map((c) => ({spk: c.spk, g: c.sg}))); } catch (e) { /* none */ } }
        combinedDone = combined;
      }
      if (!lines.length) return;
      if (r.stopped) return;
      // L: the library first - an exact match with identical context is used directly, a near match is a hint
      const hints = new Array(lines.length).fill('');
      const L = D.lib();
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
      if (todo.length) {
        u.stage = 'tr'; u.stageAt = D.now();
        const urgent = !r.ready || r.live || lead < 45 || r.tier === 'fast' || r.ctx.quality === 'fast';   // the guardian's fast tier too   // preset Fast: the draft tier only
        const role = urgent ? 'draft' : 'quality';
        const res = await A.translateRole(todo.map((i) => lines[i].src), r.lang.dst, role, {context: r.context, tags: todo.map((i) => lines[i].tags),
          hints: todo.map((i) => hints[i]), signal, src: r.srcLang, producer, after: role === 'draft' ? 0 : hedgeAfter(r, 'claude'),
          onAttempt: (x) => attempt(r, x), onError: (e) => { if (e && (e.code === 'rate' || e.code === 'quota_day')) aimd429(r); }});
        todo.forEach((i, k) => { lines[i].t = res.lines[k]; lines[i].q = res.level; });
        if (res.level === 0) { r.free += todo.length; if (r.free === todo.length) log(r, 'quota', 'free', tx('free')); }
        else { r.model = res.model || r.model; r.provider = res.provider || r.provider; producer = res.provider; }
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
      const p = clock(r);
      const old = r.cues.get(l.id);
      if (old && (old.q || 0) > (l.q || 0)) return;
      // D1: a line within [p - 1, p + 30] is never rewritten (a draft is only replaced away from the playhead)
      if (old && old.t && old.t !== l.t && l.s >= p - PROTECT_BEFORE && l.s <= p + PROTECT_AFTER && r.ready && playing(r)) { old.pendingT = l.t; old.pendingQ = l.q; return; }
      const c = Object.assign({}, old || {}, {id: l.id, s: l.s, e: l.e, src: l.src, t: l.t, q: l.q || 0, tags: l.tags || ''});
      r.cues.set(l.id, c);
      r.w.put(c);
      emit('cue', {id: c.id, s: c.s, e: c.e, t: c.t, q: c.q});
    }
    function persist(r, lines) {
      const C = D.cache();
      if (C && r.ctx.titleId && !r.live) { try { C.putCues(r.ctx.titleId, r.lang.dst, lines.map((l) => ({id: l.id, s: l.s, e: l.e, src: l.src, t: l.t, q: l.q, tags: l.tags}))); } catch (e) { /* storage */ } }
      const L = D.lib();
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
        r.units = r.units.filter((u) => u.st === 'done');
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
        readyWhy: r.readyWhy || '', tier: r.tier, free: r.free, kindText: !!r.text, via: (r.reader && r.reader.via) || ''};
    }
    let lastSig = '';
    function emitState(r, force) {
      const s = snapshot();
      const sig = [s.phase, s.ready, s.pct, Math.round(s.lead), s.level, s.model, s.libShare, s.k, s.eta, s.err && s.err.code, s.recover.length, s.miss, s.liveLead, s.catchup].join('|');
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
        if (!ctx.titleId || ctx.kind === 'live' || !keys.any) return Promise.resolve({ok: false, covered: 0});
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
  ENGINE._vadMime = vadMime;
  G.TNSubEngine = ENGINE;
  if (typeof module !== 'undefined' && module.exports) module.exports = ENGINE;
})(typeof self !== 'undefined' ? self : globalThis);
