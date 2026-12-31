'use strict';
// TeleNova web, WP-6: subtitles (plan row 37). Ports player_menus.py wizdom_search/wizdom_download + auto_subtitles.
//
// Providers (kind 'subs', the MODULES.md shape: find(q) -> [{label, lang, source, score, fetchVtt() -> string}]):
//   wizdom    Hebrew, wizdom.xyz (search + zip file both send ACAO *, checked 2026-11-17), helper as fallback
//   opensubs  OpenSubtitles REST with the viewer's key (browser setting subs_os_key, else the synced os_key /
//             opensubs_key). The key goes in the Api-Key header only.
//   yify      yifysubtitles.ch movie pages (ACAO *; the site can answer with a bot check: then the helper is used,
//             which needs the host added to the Worker's ALLOW_HOSTS)
//   ktuvit    ktuvit.me through the helper Worker + the viewer's ktuvit login (the password is never stored: only
//             the site's own hashed form and the login cookie, in this browser)
//   subsrv    the owner's AI subtitle server (NovaTV Subtitle Server on the PC, same /jobs API as service.py), only
//             when the browser setting subs_server_url (https only: a page on https cannot call http) is set and
//             q.url is a plain http(s) video address the PC can open itself
//   subs_ai   AI translation (ai.js: Gemini or Claude) of the best English subtitle into the app language, in real time
//
// Service 'subs' (const S = await TN.provider('subs')), for player.js (WP-5):
//   S.find(q)                 all providers, Hebrew/app language first, best release match first
//                             q = {type:'movie'|'tv', imdb, tmdb, title, year, season, episode, release, lang}
//   S.attach(video, vtt, {label, lang, select=true}) -> TextTrack   (a <track> with a blob: URL)
//   S.auto(video, q)          picks the best subtitle in the app language (else AI-translates English) and attaches it
//   S.setOffset(video, sec) / S.offset(video)     moves every cue of the showing track (positive = later)
//   S.style() / S.setStyle({size, color, bg})     ::cue appearance (browser settings subs_size/subs_color/subs_bg)
//   S.menu(video, q, {container})                 an in-player panel: list, offset slider, appearance, Ktuvit login
//   S.embedded(video, hls) / S.off(video, hls)    the file's own subtitle tracks (HLS renditions, MP4 text tracks)
//   S.auto(video, q, {hls, key, say})             the build's order: embedded track -> best human subtitle (text
//                                                 checked to really be in that language) -> AI; S.autoOn() = the switch
//   S.fromFile(file) -> {label, lang, vtt}        a subtitle file from this device (.srt / .vtt / .ass / .zip)
//   S.settingsPanel(el)                           the settings block: automatic, language, appearance + sample, source
//                                                 switches, subs_os_key, subs_server_url (+ test), Ktuvit login.
//                                                 Drawn on the Settings page when this file is loaded; services.js or
//                                                 app.js may call it directly: (await TN.provider('subs')).settingsPanel(el)
//   Browser settings: subs_auto, subs_lang, subs_size, subs_color, subs_bg, subs_os_key, subs_server_url;
//   TN.get('subs_offsets') remembers the offset per video key.
//   S.translate(srtOrCues, toLang, {signal, onProgress}) -> VTT (the whole file)
//   S.live(video, srtOrCues, lang, {key, label, say}) -> {stop(), track, first}   real time (6.7)
//   S.ktuvitLogin(email, password) / S.ktuvitLogout()
//   6.7.3 - the one place that knows what the AI subtitles are doing on a <video>:
//   S.aiState(video) -> {phase, mode: 'text'|'audio'|'server', lang, provider, model, done, total, lead, pct, until,
//                        cached, text, err: {code, text, hard}}
//     phase: idle | finding | server | listening | prep | translating | on | waiting | fallback | done | failed
//   S.onAi(video, fn(state)) -> unsubscribe();  S.setAi(video, patch[, token]);  S.aiClaim(video) -> token (a newer
//   claim makes the updates of an older run fall on the floor);  S.adopt(video, track, {label, lang, source, stop})
//   registers a track somebody else made (aisubs.js) so S.current / S.detach / S.off see it and stop its run.
(function (G) {
  const TN = G.TN;
  const LANG3 = {he: 'heb', en: 'eng', ru: 'rus'};
  const LANG_NAME = {he: 'Hebrew', en: 'English', ru: 'Russian'};

  if (TN) TN.i18n.add({
    he: {subs_title: 'כתוביות', subs_none: 'לא נמצאו כתוביות.', subs_off: 'ללא כתוביות', subs_offset: 'סנכרון: %s שנ׳',
      subs_reset: 'איפוס', subs_size: 'גודל', subs_color: 'צבע', subs_bg: 'רקע', subs_loading: 'מחפש כתוביות…',
      subs_failed: 'טעינת הכתוביות נכשלה: %s', subs_ai: 'תרגום AI', subs_ai_run: 'מתרגם… %s%', subs_need_key: 'צריך מפתח %s',
      subs_need_helper: 'דורש את שרת העזר (Worker)', subs_ktuvit_login: 'כניסה לכתוביות (Ktuvit)', subs_email: 'דוא״ל',
      subs_password: 'סיסמה', subs_login: 'התחברות', subs_logout: 'התנתקות', subs_logged: 'מחובר ל-Ktuvit', subs_os_key: 'מפתח OpenSubtitles',
      subs_save: 'שמירה', subs_srv: 'שרת כתוביות AI (במחשב)', subs_srv_hint: 'כתובת https בלבד. השרת במחשב חייב להיות נגיש ב-https (למשל דרך Cloudflare Tunnel או Tailscale Funnel) - כתובת http://IP:8765 לא תעבוד מדף https.', subs_srv_bad: 'צריך כתובת https://', subs_srv_wait: 'שרת ה-AI מכין כתוביות… %s%', subs_loaded: 'נטענו כתוביות: %s', subs_close: 'סגירה',
      subs_auto: 'כתוביות אוטומטיות בתחילת ניגון', subs_lang: 'שפת כתוביות', subs_lang_app: 'שפת האפליקציה', subs_look: 'מראה הכתוביות',
      subs_sz_s: 'קטן', subs_sz_m: 'רגיל', subs_sz_l: 'גדול', subs_sz_xl: 'ענק', subs_c_white: 'לבן', subs_c_yellow: 'צהוב', subs_c_cyan: 'תכלת',
      subs_bg_none: 'בלי רקע', subs_bg_half: 'רקע שקוף למחצה', subs_bg_full: 'רקע שחור', subs_preview: 'כך ייראו הכתוביות', subs_settings: 'הגדרות כתוביות',
      subs_embedded: 'בתוך הקובץ', subs_srv_test: 'בדיקה', subs_srv_ok: 'השרת עונה', subs_srv_fail: 'השרת לא עונה', subs_saved: 'נשמר', subs_keys: 'חשבונות ומפתחות',
      subs_os_hint: 'מפתח API חינמי מ-opensubtitles.com (Consumers). נשמר בדפדפן הזה בלבד ונשלח רק בכותרת הבקשה.', subs_file: 'טעינת קובץ כתוביות מהמכשיר',
      subs_auto_found: 'כתוביות: %s', subs_auto_none: 'לא נמצאו כתוביות אוטומטיות', subs_wrong_lang: 'הקובץ אינו בשפה שסומנה', subs_synced_key: 'מפתח מסונכרן מהחשבון בשימוש',
      subs_clear: 'מחיקה', subs_src_on: 'מקורות כתוביות',
      subs_e_slow: 'לא ענה בזמן', subs_e_net: 'אין תשובה מהרשת', subs_e_bad: 'תשובה לא תקינה', subs_e_busy: 'השירות עמוס (%s), נסו שוב מאוחר יותר'},
    en: {subs_title: 'Subtitles', subs_none: 'No subtitles found.', subs_off: 'Subtitles off', subs_offset: 'Sync: %s s',
      subs_reset: 'Reset', subs_size: 'Size', subs_color: 'Color', subs_bg: 'Background', subs_loading: 'Looking for subtitles…',
      subs_failed: 'Could not load the subtitles: %s', subs_ai: 'AI translation', subs_ai_run: 'Translating… %s%', subs_need_key: 'Needs a %s key',
      subs_need_helper: 'Needs the helper (Worker)', subs_ktuvit_login: 'Subtitle login (Ktuvit)', subs_email: 'E-mail',
      subs_password: 'Password', subs_login: 'Log in', subs_logout: 'Log out', subs_logged: 'Logged in to Ktuvit', subs_os_key: 'OpenSubtitles key',
      subs_save: 'Save', subs_srv: 'AI subtitle server (PC)', subs_srv_hint: 'https address only. The server on the PC must be reachable over https (for example through Cloudflare Tunnel or Tailscale Funnel) - http://IP:8765 does not work from an https page.', subs_srv_bad: 'Needs an https:// address', subs_srv_wait: 'AI server preparing subtitles… %s%', subs_loaded: 'Subtitles loaded: %s', subs_close: 'Close',
      subs_auto: 'Automatic subtitles when playback starts', subs_lang: 'Subtitle language', subs_lang_app: 'App language', subs_look: 'Subtitle appearance',
      subs_sz_s: 'Small', subs_sz_m: 'Normal', subs_sz_l: 'Large', subs_sz_xl: 'Huge', subs_c_white: 'White', subs_c_yellow: 'Yellow', subs_c_cyan: 'Cyan',
      subs_bg_none: 'No background', subs_bg_half: 'Half-transparent background', subs_bg_full: 'Black background', subs_preview: 'This is how subtitles will look', subs_settings: 'Subtitle settings',
      subs_embedded: 'Inside the file', subs_srv_test: 'Test', subs_srv_ok: 'The server answers', subs_srv_fail: 'The server does not answer', subs_saved: 'Saved', subs_keys: 'Accounts and keys',
      subs_os_hint: 'A free API key from opensubtitles.com (Consumers). Kept in this browser only and sent only in the request header.', subs_file: 'Load a subtitle file from this device',
      subs_auto_found: 'Subtitles: %s', subs_auto_none: 'No automatic subtitles found', subs_wrong_lang: 'The file is not in the language it is labelled as', subs_synced_key: 'Using the key synced from the account',
      subs_clear: 'Remove', subs_src_on: 'Subtitle sources',
      subs_e_slow: 'no answer in time', subs_e_net: 'no answer from the network', subs_e_bad: 'an answer that is not valid', subs_e_busy: 'the service is busy (%s), try again later'},
    ru: {subs_title: 'Субтитры', subs_none: 'Субтитры не найдены.', subs_off: 'Без субтитров', subs_offset: 'Сдвиг: %s с',
      subs_reset: 'Сброс', subs_size: 'Размер', subs_color: 'Цвет', subs_bg: 'Фон', subs_loading: 'Ищем субтитры…',
      subs_failed: 'Не удалось загрузить субтитры: %s', subs_ai: 'Перевод ИИ', subs_ai_run: 'Перевод… %s%', subs_need_key: 'Нужен ключ %s',
      subs_need_helper: 'Нужен помощник (Worker)', subs_ktuvit_login: 'Вход для субтитров (Ktuvit)', subs_email: 'Эл. почта',
      subs_password: 'Пароль', subs_login: 'Войти', subs_logout: 'Выйти', subs_logged: 'Вход в Ktuvit выполнен', subs_os_key: 'Ключ OpenSubtitles',
      subs_save: 'Сохранить', subs_srv: 'Сервер ИИ-субтитров (ПК)', subs_srv_hint: 'Только адрес https. Сервер на ПК должен быть доступен по https (например через Cloudflare Tunnel или Tailscale Funnel) - http://IP:8765 со страницы https не работает.', subs_srv_bad: 'Нужен адрес https://', subs_srv_wait: 'Сервер ИИ готовит субтитры… %s%', subs_loaded: 'Субтитры загружены: %s', subs_close: 'Закрыть',
      subs_auto: 'Автоматические субтитры при запуске', subs_lang: 'Язык субтитров', subs_lang_app: 'Язык приложения', subs_look: 'Вид субтитров',
      subs_sz_s: 'Мелкий', subs_sz_m: 'Обычный', subs_sz_l: 'Крупный', subs_sz_xl: 'Огромный', subs_c_white: 'Белый', subs_c_yellow: 'Жёлтый', subs_c_cyan: 'Голубой',
      subs_bg_none: 'Без фона', subs_bg_half: 'Полупрозрачный фон', subs_bg_full: 'Чёрный фон', subs_preview: 'Так будут выглядеть субтитры', subs_settings: 'Настройки субтитров',
      subs_embedded: 'Внутри файла', subs_srv_test: 'Проверить', subs_srv_ok: 'Сервер отвечает', subs_srv_fail: 'Сервер не отвечает', subs_saved: 'Сохранено', subs_keys: 'Аккаунты и ключи',
      subs_os_hint: 'Бесплатный API-ключ с opensubtitles.com (Consumers). Хранится только в этом браузере и отправляется только в заголовке запроса.', subs_file: 'Загрузить файл субтитров с устройства',
      subs_auto_found: 'Субтитры: %s', subs_auto_none: 'Автоматические субтитры не найдены', subs_wrong_lang: 'Файл не на том языке, который указан', subs_synced_key: 'Используется ключ, синхронизированный с аккаунтом',
      subs_clear: 'Удалить', subs_src_on: 'Источники субтитров',
      subs_e_slow: 'нет ответа вовремя', subs_e_net: 'сеть не отвечает', subs_e_bad: 'неверный ответ', subs_e_busy: 'сервис перегружен (%s), попробуйте позже'},
  });

  const t = (k, ...a) => (TN ? TN.t(k, ...a) : k);
  const appLang = () => (TN ? TN.lang() : 'he');
  const synced = () => (TN && TN.settings.synced ? TN.settings.synced() || {} : {});
  const getS = (k, d) => (TN ? TN.settings.get(k, d) : d);
  // the language subtitles are wanted in: the viewer's choice (browser setting subs_lang), else the app language
  const prefLang = () => { const v = String(getS('subs_lang', '') || ''); return LANG3[v] ? v : appLang(); };

  async function srt() {
    if (G.TNSrt) return G.TNSrt;
    await TN.load('srt');
    return G.TNSrt;
  }
  // every network call goes through here: TNHelper when present (CORS fallback to the Worker), else fetch
  const S = {};
  S._fetch = async function (url, opts) {
    opts = opts || {};
    if (!G.TNHelper && TN) { try { await TN.loadScript('helper.js'); } catch (e) { /* plain fetch below */ } }
    if (G.TNHelper) return G.TNHelper.fetch(url, opts);
    return fetch(url, {method: opts.method || 'GET', headers: opts.headers, body: opts.body, signal: opts.signal, credentials: 'omit'});
  };
  const errMsg = (e) => {
    const c = e && e.code;
    if (c === 'needs_helper' || c === 'helper_refused') return t('subs_need_helper');
    // 11.13.0: network failures in the viewer's language (the menu said "Wizdom: timeout", "Failed to fetch",
    // "Unexpected token <" for an HTML error page, "OpenSubtitles 503")
    const m = String((e && e.message) || e || ''), nm = e && e.name;
    if (G.navigator && G.navigator.onLine === false) return t('core_offline');
    if (c === 'timeout' || /^(timeout|aborted)$/i.test(m) || nm === 'AbortError' || nm === 'TimeoutError') return t('subs_e_slow');
    if (nm === 'TypeError' && /fetch|network|load failed/i.test(m)) return t('subs_e_net');
    if (nm === 'SyntaxError') return t('subs_e_bad');
    const busy = /^[\w .-]{1,30} (429|50[0234])$/.exec(m);
    if (busy) return t('subs_e_busy', busy[1]);
    return m.replace(/key=[^&\s]+/gi, 'key=***').slice(0, 120);
  };

  async function bytesToText(buf, lang) {
    const T = await srt();
    let b = new Uint8Array(buf);
    if (T.isZip(b)) {
      const f = T.pickFile(await T.unzip(b));
      if (!f) throw new Error('no subtitle in the zip');
      b = f.bytes;
    }
    return T.decode(b, lang);
  }
  async function toVttText(buf, lang) {
    const T = await srt();
    const text = await bytesToText(buf, lang);
    const cues = T.repair ? T.repair(T.parse(text)) : T.parse(text);
    if (!cues.length) throw new Error('empty subtitle');
    return T.toVtt(cues);
  }
  function memo(fn) { let p = null; return () => (p = p || fn().catch((e) => { p = null; throw e; })); }

  async function imdbOf(q) {
    if (q.imdb) return String(q.imdb).startsWith('tt') ? q.imdb : 'tt' + q.imdb;
    if (!q.tmdb || !TN || !TN.tmdb) return '';
    try {
      const kind = q.type === 'tv' || q.episode ? 'tv' : 'movie';
      return (await TN.tmdb(`/${kind}/${q.tmdb}/external_ids`)).imdb_id || '';
    } catch (e) { return ''; }
  }

  // ------------------------------------------------------------ Wizdom (Hebrew)
  const wizdom = {
    kinds: ['subs'], label: 'Wizdom', langs: ['he'],
    async find(q) {
      const imdb = await imdbOf(q);
      if (!imdb) return [];
      const p = new URLSearchParams({action: 'by_id', imdb});
      if (q.episode) { p.set('season', q.season || 1); p.set('episode', q.episode); }
      const r = await S._fetch('https://wizdom.xyz/api/search?' + p, {timeout: 15000});
      if (!r.ok) throw new Error('Wizdom ' + r.status);
      const list = (await r.json()) || [];
      const T = await srt();
      return list.filter((x) => x && x.id).map((x) => ({
        label: x.versioname || ('Wizdom ' + x.id), lang: 'he', source: 'wizdom',
        score: T.releaseScore(q.release || q.title, x.versioname || ''),
        fetchVtt: memo(async () => {
          const f = await S._fetch('https://wizdom.xyz/api/files/sub/' + encodeURIComponent(x.id), {timeout: 30000});
          if (!f.ok) throw new Error('Wizdom ' + f.status);
          return toVttText(await f.arrayBuffer(), 'he');
        }),
      }));
    },
  };

  // ------------------------------------------------------------ OpenSubtitles (viewer's API key)
  const OS = 'https://api.opensubtitles.com/api/v1';
  // B2: the title's original language (TMDb olang) as OpenSubtitles asks for it: Korean, Japanese, Thai, Chinese (TMDb 'cn' =
  // Cantonese) - a subtitle in the original language is a text source for the AI when no English one exists
  const ASIA_OS = {ko: 'ko', ja: 'ja', th: 'th', zh: 'zh-CN,zh-TW', cn: 'zh-TW,zh-CN', vi: 'vi', id: 'id', ms: 'ms', tl: 'tl'};
  const osLang = (c) => ASIA_OS[String(c || '').toLowerCase().slice(0, 2)] || '';
  const osKey = () => String(getS('subs_os_key', '') || synced().os_key || synced().opensubs_key || '').trim();
  const osHeaders = () => ({'Api-Key': osKey(), 'X-User-Agent': 'TeleNova v' + ((TN && TN.version) || '1'), Accept: 'application/json'});
  const opensubs = {
    kinds: ['subs'], label: 'OpenSubtitles', langs: ['he', 'en', 'ru'],
    enabled: () => !!osKey(),
    async find(q) {
      if (!osKey()) return [];
      const imdb = await imdbOf(q);
      if (!imdb) return [];
      const langs = [...new Set([q.lang || prefLang(), 'he', 'en', osLang(q.olang)].filter(Boolean))].join(',');
      const p = new URLSearchParams({languages: langs});
      if (q.episode) { p.set('parent_imdb_id', String(parseInt(imdb.slice(2), 10))); p.set('season_number', q.season || 1); p.set('episode_number', q.episode); }
      else p.set('imdb_id', String(parseInt(imdb.slice(2), 10)));
      const r = await S._fetch(OS + '/subtitles?' + p, {headers: osHeaders(), timeout: 15000});
      // 11.5.0: 401 / 403 = the key is wrong, blocked or over its daily quota; the free source (osfree) still answers
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error('OpenSubtitles ' + r.status + ' (key)'), {code: 'os_key'});
      if (!r.ok) throw new Error('OpenSubtitles ' + r.status);
      const j = await r.json();
      const T = await srt();
      const out = [];
      for (const it of (j && j.data) || []) {
        const a = it.attributes || {};
        const file = (a.files || [])[0];
        if (!file || !file.file_id) continue;
        const lang = String(a.language || '').slice(0, 2).toLowerCase();
        out.push({
          label: a.release || file.file_name || 'OpenSubtitles', lang: lang === 'iw' ? 'he' : lang, source: 'opensubs',
          score: T.releaseScore(q.release || q.title, a.release || '') + Math.min(0.2, (a.download_count || 0) / 1e6),
          fetchVtt: memo(async () => {
            const d = await S._fetch(OS + '/download', {method: 'POST', timeout: 15000,
              headers: Object.assign({'Content-Type': 'application/json'}, osHeaders()), body: JSON.stringify({file_id: file.file_id})});
            if (!d.ok) throw new Error('OpenSubtitles ' + d.status);
            const link = (await d.json()).link;
            if (!link) throw new Error('OpenSubtitles: no link');
            const f = await S._fetch(link, {timeout: 30000});
            if (!f.ok) throw new Error('OpenSubtitles ' + f.status);
            return toVttText(await f.arrayBuffer(), lang);
          }),
        });
      }
      return out;
    },
  };

  // ------------------------------------------------------------ YIFY (movies only)
  const YIFY = 'https://yifysubtitles.ch';
  const YIFY_LANG = {Hebrew: 'he', English: 'en', Russian: 'ru'};
  function parseYify(html) {
    const rows = [];
    const re = /<tr data-id="(\d+)"[\s\S]*?<span class="sub-lang">([^<]+)<\/span>[\s\S]*?<a href="(\/subtitles\/[^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/tr>/g;
    let m;
    while ((m = re.exec(html))) {
      const rating = Number((/<span class="label[^"]*">(-?\d+)/.exec(m[0]) || [])[1] || 0);
      rows.push({id: m[1], lang: YIFY_LANG[m[2].trim()] || '', page: m[3],
        name: m[4].replace(/<[^>]*>/g, ' ').replace(/^\s*subtitle\s+/i, '').replace(/\s+/g, ' ').trim(), rating});
    }
    return rows;
  }
  const yify = {
    kinds: ['subs'], label: 'YIFY', langs: ['he', 'en', 'ru'],
    async find(q) {
      if (q.episode || q.type === 'tv') return [];
      const imdb = await imdbOf(q);
      if (!imdb) return [];
      const r = await S._fetch(YIFY + '/movie-imdb/' + imdb, {timeout: 15000});
      if (!r.ok) throw new Error('YIFY ' + r.status);
      const want = new Set([q.lang || prefLang(), 'he', 'en']);
      return parseYify(await r.text()).filter((x) => want.has(x.lang)).map((x) => ({
        label: (x.name || 'YIFY').slice(0, 90), lang: x.lang, source: 'yify', score: Math.min(0.3, x.rating / 100),
        fetchVtt: memo(async () => {
          // /subtitles/<slug> -> /subtitle/<slug>.zip (the page's own download link)
          const zip = YIFY + x.page.replace(/^\/subtitles\//, '/subtitle/') + '.zip';
          const f = await S._fetch(zip, {timeout: 30000});
          if (!f.ok) throw new Error('YIFY ' + f.status);
          return toVttText(await f.arrayBuffer(), x.lang);
        }),
      }));
    },
  };

  // ------------------------------------------------------------ Ktuvit (helper Worker + viewer login)
  const KT = 'https://www.ktuvit.me';
  const KT_SALT = 'C8928DC731EC4E30AE6C523A34BE353A';     // the site's inline `var encryptionSalt` (ktuvitauth.py)
  const ktGet = () => (TN ? TN.get('subs_ktuvit', null) : null);
  // CryptoJS.enc.Hex.parse(email) with JS parseInt leniency (ktuvitauth._js_hex_iv)
  function ktIv(email) {
    const words = [0, 0, 0, 0];
    for (let j = 0; j < Math.min(email.length, 32); j += 2) {
      const v = parseInt(email.substr(j, 2), 16);
      if (isNaN(v)) continue;
      words[j >> 3] = (words[j >> 3] | (v << (24 - (j % 8) * 4))) >>> 0;
    }
    const iv = new Uint8Array(16);
    words.forEach((w, i) => { iv[i * 4] = w >>> 24; iv[i * 4 + 1] = (w >>> 16) & 255; iv[i * 4 + 2] = (w >>> 8) & 255; iv[i * 4 + 3] = w & 255; });
    return iv;
  }
  async function ktEncode(email, password) {
    const enc = new TextEncoder(), cs = G.crypto.subtle;
    const base = await cs.importKey('raw', enc.encode(KT_SALT), 'PBKDF2', false, ['deriveKey']);
    const key = await cs.deriveKey({name: 'PBKDF2', hash: 'SHA-1', salt: enc.encode(email), iterations: 3000}, base,
      {name: 'AES-CBC', length: 128}, false, ['encrypt']);
    const ct = await cs.encrypt({name: 'AES-CBC', iv: ktIv(email)}, key, enc.encode(password));
    const h = new Uint8Array(await cs.digest('SHA-256', ct));
    let s = '';
    h.forEach((c) => { s += String.fromCharCode(c); });
    return btoa(s);
  }
  async function ktPost(path, request, cookie) {
    const r = await S._fetch(KT + path, {method: 'POST', via: 'helper', cookie, timeout: 20000,
      headers: {'Content-Type': 'application/json', Accept: 'application/json, text/javascript, */*; q=0.01', 'X-Requested-With': 'XMLHttpRequest'},
      body: JSON.stringify({request})});
    if (!r.ok) throw new Error('Ktuvit ' + r.status);
    let d = (await r.clone().json()).d;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { /* plain string */ } }
    return {d, setCookie: r.headers.get('x-tn-set-cookie') || ''};
  }
  S.ktuvitLogin = async function (email, password) {
    const encoded = await ktEncode(email, password);
    const {d, setCookie} = await ktPost('/Services/MembershipService.svc/Login', {Email: email, Password: encoded});
    if (!d || !d.IsSuccess) throw new Error(String((d && d.ErrorMessage) || 'login refused').slice(0, 120));
    if (!/(^|;\s*)Login=/.test(setCookie)) throw new Error('no login cookie');
    TN.put('subs_ktuvit', {email, cookie: setCookie});     // the cookie only; the password is not kept
    return true;
  };
  S.ktuvitLogout = () => TN.drop('subs_ktuvit');
  S.ktuvitLogged = () => !!(ktGet() && ktGet().cookie);
  function parseKtuvitRows(html) {
    const rows = [];
    const re = /<tr[\s\S]*?<\/tr>/g;
    let m;
    while ((m = re.exec(html))) {
      const id = (/data-subtitle-id="([^"]+)"/.exec(m[0]) || [])[1];
      if (!id) continue;
      const name = ((/<div[^>]*font-weight:\s*bold[^>]*>([\s\S]*?)<(?:br|\/div)/i.exec(m[0]) || [])[1] || '')
        .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      rows.push({id, name});
    }
    return rows;
  }
  const ktuvit = {
    kinds: ['subs'], label: 'Ktuvit', langs: ['he'],
    enabled: () => S.ktuvitLogged(),
    async find(q) {
      const acc = ktGet();
      if (!acc || !acc.cookie || !q.title) return [];
      const imdb = await imdbOf(q);
      const {d} = await ktPost('/Services/ContentProvider.svc/SearchPage_search', {FilmName: q.title, Actors: [], Studios: null,
        Directors: [], Genres: [], Countries: [], Languages: [], Year: q.year ? String(q.year) : '', Rating: [], Page: 1,
        SearchType: q.episode ? '1' : '0', WithSubsOnly: false}, acc.cookie);
      const films = (d && d.Films) || [];
      const film = films.find((f) => imdb && String(f.IMDB_Link || '').replace(/\/+$/, '').endsWith(imdb)) ||
        films.find((f) => String(f.EngName || '').toLowerCase() === String(q.title).toLowerCase());
      if (!film) return [];
      const url = q.episode
        ? `${KT}/Services/GetModuleAjax.ashx?moduletype=episode&seriesID=${encodeURIComponent(film.ID)}&season=${q.season || 1}&episode=${q.episode}`
        : `${KT}/MovieInfo.aspx?ID=${encodeURIComponent(film.ID)}`;
      const r = await S._fetch(url, {via: 'helper', cookie: acc.cookie, timeout: 20000});
      if (!r.ok) throw new Error('Ktuvit ' + r.status);
      const T = await srt();
      return parseKtuvitRows(await r.text()).map((x) => ({
        label: x.name || 'Ktuvit', lang: 'he', source: 'ktuvit', score: T.releaseScore(q.release || q.title, x.name) + 0.05,
        fetchVtt: memo(async () => {
          const {d: dl} = await ktPost('/Services/ContentProvider.svc/RequestSubtitleDownload',
            {FilmID: film.ID, SubtitleID: x.id, FontSize: 0, FontColor: '', PredefinedLayout: -1}, acc.cookie);
          const ident = dl && dl.DownloadIdentifier;
          if (!ident) throw new Error('Ktuvit: no download');
          const f = await S._fetch(`${KT}/Services/DownloadFile.ashx?DownloadIdentifier=${encodeURIComponent(ident)}`,
            {via: 'helper', cookie: acc.cookie, timeout: 30000});
          if (!f.ok) throw new Error('Ktuvit ' + f.status);
          return toVttText(await f.arrayBuffer(), 'he');
        }),
      }));
    },
  };

  // ------------------------------------------------------------ AI translation (ai.js: Gemini or Claude, each the other's fallback)
  // 6.7: real time. The player no longer waits for the whole file: the lines from the playback position are translated
  // first (a small fast batch: the first line in a few seconds), then batches of 40, two at a time, keeping 3 minutes
  // ahead of the picture; a seek starts again from the new position; finished lines stay on this device per video and
  // language (localStorage) and are never sent again.
  const AI = () => G.TNAI || (typeof require === 'function' ? require('./ai.js') : null);
  const aiReady = () => { const A = AI(); return !!(A && A.keys().any); };
  const geminiKey = () => { const A = AI(); return A ? A.keys().gemini : ''; };
  const needKeyErr = () => Object.assign(new Error(t('subs_need_key', 'Gemini / Claude')), {code: 'nokey'});
  // 6.7.1: what the translator knows about the title (aictx.js): opts.context, or one made from opts.meta / opts.title
  // with the series glossary under opts.glossKey (a TMDb id); null when aictx.js is not loaded
  const aiContext = (opts) => {
    if (opts.context) return opts.context;
    const X = G.TNAICTX || (typeof require === 'function' ? (() => { try { return require('./aictx.js'); } catch (e) { return null; } })() : null);
    const meta = opts.meta || (opts.title ? {title: opts.title} : null);
    return X && (meta || opts.glossKey) ? new X.Context(meta || {}, opts.glossKey) : null;
  };
  // the whole file at once (downloads, tests, the old callers): -> VTT
  S.translate = async function (input, toLang, opts) {
    opts = opts || {};
    if (!aiReady()) throw needKeyErr();
    const T = await srt();
    const cues = typeof input === 'string' ? T.parse(input) : input;
    const lang = toLang || appLang();
    // 6.7.2: the shared PC cache first; then batches of 40 with two in flight (a pool of 2), in file order
    const texts = cues.map((c) => c.text);
    const key = opts.noShared ? '' : await S._cacheKey(texts, lang).catch(() => '');
    const hit = key ? await sharedCache('GET', key) : null;
    if (hit && hit.length === cues.length) {
      if (opts.onProgress) opts.onProgress(100);
      return T.toVtt(cues.map((c, k) => ({start: c.start, end: c.end, text: T.cleanText(String(hit[k] || ''))})));
    }
    const res = new Array(cues.length);
    const CHUNK = 40, POOL = opts.pool || 2;
    const ctx = aiContext(opts);
    let next = 0, doneN = 0, allAi = true;              // false once any chunk was filled by gtx or kept untranslated
    const onProvider = (p, m, full) => {
      if (full !== true || p === 'gtx') allAi = false;
      if (opts.onProvider) { try { opts.onProvider(p, m, full); } catch (e) { /* the caller's display */ } }
    };
    const worker = async () => {
      while (next < cues.length) {
        const i = next; next += CHUNK;
        const part = cues.slice(i, i + CHUNK);
        const tr = await AI().translateLines(part.map((c) => c.text), lang, {signal: opts.signal, strict: !!opts.strict, whole: true, src: opts.src || '',
          context: ctx || undefined, onProvider});
        part.forEach((c, k) => { res[i + k] = String(tr[k] || ''); });
        doneN += part.length;
        if (opts.onProgress) opts.onProgress(Math.round(Math.min(1, doneN / cues.length) * 100));
      }
    };
    await Promise.all(Array.from({length: Math.max(1, Math.min(POOL, Math.ceil(cues.length / CHUNK)))}, worker));
    // only a file the AI translated in full goes into the shared cache (Kodi mtrans: ai == len(norm)); a gtx or untranslated
    // fallback would be served to every device as a hit until PROMPT_VER changes
    if (key && allAi) sharedCache('PUT', key, res);            // not awaited: the viewer does not wait for it
    return T.toVtt(cues.map((c, k) => ({start: c.start, end: c.end, text: T.cleanText(res[k] || '')})));
  };
  // 6.7.2: the shared translation cache on the owner's PC server (GET/PUT /cache/<key>), the same key as Kodi mtrans:
  // <sha256 of the lines (\n -> space, trimmed) joined by \n, 32 hex>-<lang, he = iw>-<PROMPT_VER>. Best effort only.
  S._cacheKey = async function (lines, lang) {
    const C = G.crypto && G.crypto.subtle;
    if (!C || !G.TextEncoder) return '';
    const norm = lines.map((x) => String(x || '').replace(/\n/g, ' ').trim()).join('\n');
    const h = Array.from(new Uint8Array(await C.digest('SHA-256', new G.TextEncoder().encode(norm))))
      .map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
    const l = String(lang || 'iw').toLowerCase() === 'he' ? 'iw' : String(lang || 'iw').toLowerCase().slice(0, 3);
    const v = (AI() && AI().PROMPT_VER) || '';
    return v ? h + '-' + l + '-' + v : '';
  };
  // V7.0 (design700 D2-A): the PC is no longer asked (it was up to ~36 s of waiting when it was off); the whole-file
  // results live in this device's IndexedDB (aicache.js) and, through the translation library (TNLib), on the owner's
  // Drive. The old PC GET/PUT stays only when the viewer typed a server address himself.
  async function sharedCache(method, key, lines) {
    if (!key) return null;
    const C = G.TNAiCache;
    if (C && C.getBlob) {
      try {
        if (method === 'PUT') await C.putBlob(key, lines);
        else { const got = await C.getBlob(key); if (got) return got; }
      } catch (e) { /* storage */ }
    }
    if (!srvUrl()) return null;
    try {
      const srv = await srvLookup(false);
      if (!srv || !srv.url) return null;
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 5000);
      const headers = Object.assign({}, srv.token ? {'X-BN-Token': srv.token} : {}, method === 'PUT' ? {'Content-Type': 'application/json'} : {});
      const r = await fetch(srv.url + '/cache/' + key, {method, headers, signal: ctl.signal, credentials: 'omit', cache: 'no-store',
        body: method === 'PUT' ? JSON.stringify({lines}) : undefined});
      clearTimeout(tm);
      if (method !== 'GET' || !r.ok) return null;
      const j = await r.json();
      return j && Array.isArray(j.lines) ? j.lines : null;
    } catch (e) { return null; }
  }
  S._sharedCache = sharedCache;
  // The scheduler of the real-time translation, without the DOM (t_srt.js drives it):
  //   o = {cues: [{start, end, text}], now() -> playback seconds, translate(lines, {fast}) -> Promise<[string]>,
  //        add(i, text), done: {index: text} (the device cache), window = 180, first = 60, big = 40, busy = 2,
  //        slowMs = 6000 (a slower first batch -> the fast model for prefetch while the lead is under 90 s), clock() -> ms}
  //   6.7.2: translate(lines, {fast, first, signal, onLine(k, text)}) - signal: each batch has its own AbortController,
  //   aborted when a seek leaves the batch outside the new window; onLine (the first batch only): lines as they stream in;
  //   adaptive: the measured ms per line of the normal batches -> the fast model when a big batch would not finish
  //   in half of the current lead
  //   6.7.3: onState({done, total, lead, busy, ok?, first?, err?, seek?, cached?}) after every batch, error and seek;
  //   a key / billing refusal (nokey, badkey, billing, denied) stops the run: firstDone -> false when nothing came yet
  //   -> {tick(), seek(), stop(), done, firstDone: Promise<boolean>, lead(), progress(), stats: {calls: [{from, n, fast}]}}
  S._liveCore = function (o) {
    const cues = o.cues || [], WIN = o.window || 180, FIRST = o.first || 60, BIG = o.big || 40, MAXBUSY = o.busy || 2;
    const clock = o.clock || (() => Date.now());
    const done = Object.assign({}, o.done || {}), inflight = new Set();
    const stats = {calls: []};
    let busy = 0, stopped = false, firstSent = false, firstOk = false, slow = false, urgent = false, msLine = 0;
    let doneN = Object.keys(done).length, calls = 0;
    const HARD = {nokey: 1, badkey: 1, billing: 1, denied: 1};
    const flights = new Set();                       // {idx, ctl} of the batches in flight
    let firstResolve;
    const firstDone = new Promise((r) => { firstResolve = r; });
    const idxAt = (p) => { let i = 0; while (i < cues.length && cues[i].end < p) i++; return i; };
    const pending = (i) => i < cues.length && done[i] == null && !inflight.has(i);
    const lead = (p) => { let i = idxAt(p); while (i < cues.length && done[i] != null) i++; return i < cues.length ? cues[i].start - p : Infinity; };
    const posNow = () => Math.max(0, Number(o.now()) || 0);
    const report = (x) => {
      if (!o.onState) return;
      try { o.onState(Object.assign({done: doneN, total: cues.length, lead: lead(posNow()), busy}, x)); } catch (e) { /* the caller's display */ }
    };
    function pick() {
      const p = Math.max(0, Number(o.now()) || 0);
      let i = idxAt(p);
      while (i < cues.length && !pending(i)) i++;
      if (i >= cues.length || (firstOk && cues[i].start > p + WIN)) return null;   // the window is full: wait for timeupdate
      const first = !firstSent;
      const lim = first ? 20 : BIG, until = first ? Math.max(p, cues[i].start) + FIRST : p + WIN;
      const idx = [];
      for (let j = i; j < cues.length && idx.length < lim && pending(j) && cues[j].start <= until; j++) idx.push(j);
      const ld = lead(p), tooSlow = msLine > 0 && ld !== Infinity && msLine * idx.length > ld * 500;   // 6.7.2: adaptive
      return {idx, fast: first || (slow && ld < 90) || tooSlow, first};
    }
    // 6.7.4: a batch that failed (offline, a passing refusal) is asked again after 1, 2, 4 ... 30 s, not at once: a
    // translate() that fails right away used to be called again without a pause, for as long as the video played
    let fails = 0, holdUntil = 0, holdT = 0;
    const retryMs = typeof o.retryMs === 'function' ? o.retryMs : (k) => Math.min(30000, 1000 * Math.pow(2, Math.max(0, k - 1)));
    function pump() {
      if (!stopped && holdUntil && Date.now() < holdUntil) return;
      while (!stopped && (busy < MAXBUSY || (urgent && busy < MAXBUSY + 1))) {
        const b = pick();
        if (!b) { if (!firstOk && !busy) { firstOk = true; firstResolve(true); report({cached: calls === 0}); } return; }   // all there already (the cache)
        b.idx.forEach((i) => inflight.add(i));
        if (b.first) firstSent = true;
        urgent = false;
        busy++; calls++;
        const t0 = clock();
        stats.calls.push({from: b.idx[0], n: b.idx.length, fast: b.fast});
        const fl = {idx: b.idx, ctl: typeof AbortController === 'function' ? new AbortController() : null};
        flights.add(fl);
        const early = {};                              // lines shown while the first batch streams
        const onLine = b.first ? (k, x) => {
          const i = b.idx[k];
          if (stopped || (fl.ctl && fl.ctl.signal.aborted) || i == null || done[i] != null || early[i] != null) return;
          early[i] = x;
          if (o.add) o.add(i, x);
        } : undefined;
        Promise.resolve().then(() => o.translate(b.idx.map((i) => cues[i].text), {fast: b.fast, first: b.first,
          signal: fl.ctl ? fl.ctl.signal : undefined, onLine})).then((tr) => {
          if (stopped || (fl.ctl && fl.ctl.signal.aborted)) return;
          fails = 0; holdUntil = 0; clearTimeout(holdT);
          b.idx.forEach((i, k) => {
            const x = tr && tr[k] != null ? String(tr[k]) : cues[i].text;
            if (done[i] == null) doneN++;
            done[i] = x;
            if (o.add && early[i] !== x) o.add(i, x, early[i] != null);   // third arg: replaces a streamed line
          });
          if (!b.fast && b.idx.length) { const m = (clock() - t0) / b.idx.length; msLine = msLine ? (msLine + m) / 2 : m; }
          if (b.first && !firstOk) { firstOk = true; if (clock() - t0 > (o.slowMs || 6000)) slow = true; firstResolve(true); }
          report({ok: true, first: b.first});
        }, (e) => {
          if (stopped || (fl.ctl && fl.ctl.signal.aborted)) { if (b.first) firstSent = false; return; }   // aborted by a seek
          if (b.first) firstSent = false;            // the next pick is a small fast one again
          if (o.onError) o.onError(e);
          const hard = !!(e && HARD[e.code]);
          if (hard) { stopped = true; firstResolve(false); }
          else {
            const wait = Math.max(0, Number(retryMs(++fails, e)) || 0);
            holdUntil = Date.now() + wait;
            clearTimeout(holdT); holdT = setTimeout(() => { holdUntil = 0; pump(); }, wait);
          }
          report({err: e, hard});
        }).then(() => { flights.delete(fl); b.idx.forEach((i) => inflight.delete(i)); busy--; pump(); });
      }
    }
    // 6.7.1: a seek makes the next batch a small urgent one again (the fast model, the first line in seconds)
    // whatever is still in flight; that one batch may go one over MAXBUSY so it does not wait behind the old ones
    // 6.7.2: batches wholly outside the new window are aborted at once (their lines are asked again when needed)
    const seek = () => {
      const p = Math.max(0, Number(o.now()) || 0);
      for (const fl of flights) {
        const a = cues[fl.idx[0]], z = cues[fl.idx[fl.idx.length - 1]];
        if (fl.ctl && !fl.ctl.signal.aborted && a && z && (z.end < p || a.start > p + WIN)) {
          fl.ctl.abort();
          stats.aborted = (stats.aborted || 0) + 1;
        }
      }
      if (firstOk) { firstSent = false; urgent = true; }
      holdUntil = 0;                                 // the viewer moved: one try now, the pause grows again if it fails
      pump();
      report({seek: true});
    };
    // a stopped run settles firstDone too (false; nothing happens when it already resolved): nobody waits for ever
    const stop = () => { stopped = true; clearTimeout(holdT); for (const fl of flights) if (fl.ctl) fl.ctl.abort(); firstResolve(false); };
    return {tick: pump, seek, stop, done, firstDone, stats, lead: () => lead(posNow()), progress: () => ({done: doneN, total: cues.length}),
      get busy() { return busy; }, get msPerLine() { return msLine; }, get stopped() { return stopped; }};
  };
  // the real-time translation on a <video>. input = SRT / VTT text or cues.
  // opts = {key (the video), label, say(text), aiTok} -> {stop(), track, first: Promise<boolean>, core}
  // 6.7.3: the subtitle that is showing stays until the first translated lines are there (first -> true: the new track
  // takes over; first -> false: the new track is removed and nothing changed on screen). What happens on the way is in
  // S.aiState(video).
  S.live = async function (video, input, lang, opts) {
    opts = opts || {};
    if (!aiReady()) throw needKeyErr();
    const T = await srt();
    const cues = (typeof input === 'string' ? T.parse(input) : input).slice().sort((a, b) => a.start - b.start);
    if (!cues.length) throw new Error('empty subtitle');
    lang = lang || appLang();
    const old = pending.get(video);
    if (old) old.cancel();
    const tok = opts.aiTok || S.aiClaim(video);
    const st = makeTrack(video, 'WEBVTT\n\n', {label: opts.label || t('subs_ai'), lang, key: opts.key, source: 'subs_ai', ref: opts.ref});
    st.ai = true; st.aiTok = tok;
    // 6.7.1: the rules version is part of the key - a new prompt does not reuse translations made with the old one
    const id = 'tn_subsai:' + ((AI() && AI().PROMPT_VER) || '') + ':' + lang + ':' + String(opts.key || '').slice(0, 200) + ':' + cues.length + ':' + Math.round(cues[0].start);
    let cached = {};
    try { cached = (opts.key && JSON.parse(localStorage.getItem(id) || 'null')) || {}; } catch (e) { cached = {}; }
    let saveT = 0, core = null, dead = false, live = false;
    const save = () => { if (!opts.key || !core) return; clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(id, JSON.stringify(core.done)); } catch (e) { /* full */ } }, 1500); };
    const C = G.VTTCue || G.TextTrackCue;
    const shown = {};                                   // 6.7.2: index -> the cue on the track (a streamed line is replaced)
    const add = (i, text, replace) => {
      if (dead) return;
      const c = cues[i], off = st.offset || 0, rt = st.rate || 1;   // 7.0.2 fix: the drift rate too (as S.setOffset)
      try {
        if (shown[i]) {                                 // any older cue for this line (a failed / aborted streamed flight too)
          try { st.track.removeCue(shown[i]); } catch (e) { /* already gone */ }
          if (st.cues) st.cues = st.cues.filter((x) => x.cue !== shown[i]);
        }
        const q = new C(Math.max(0, c.start * rt + off), Math.max(0.01, c.end * rt + off), T.cleanText(text));
        q.__tnBase = [c.start, c.end];                  // 7.0.2 fix: a nudge moves it from its base, never twice
        st.track.addCue(q);
        shown[i] = q;
        if (st.cues) st.cues.push({cue: q, start: c.start, end: c.end});
      } catch (e) { /* a cue the browser refuses */ }
      save();
    };
    const SOFT = {rate: 1, quota_day: 1, overloaded: 1}, HARD = {nokey: 1, badkey: 1, billing: 1, denied: 1};
    const errOf = (e, hard) => ({code: String((e && e.code) || ''), text: S.aiExplain(e), hard: !!hard, provider: String((e && e.provider) || '')});
    const say = (e) => {
      if (dead) return;
      const code = e && e.code;
      if (SOFT[code]) setAi(video, {phase: 'waiting', until: Date.now() + (Number(e.retryAfter) || 30000), provider: (e && e.provider) || S.aiState(video).provider, err: errOf(e, false)}, tok);
      else if (!HARD[code]) setAi(video, {err: errOf(e, false)}, tok);
      if (opts.say) { try { opts.say(S.aiExplain(e)); } catch (e2) { /* the player is gone */ } }
    };
    const onProvider = (p, m, full) => {
      if (!dead) {
        const fb = p === 'gtx' || full === false;       // said as it is: these lines are not the AI's
        setAi(video, Object.assign({provider: p || '', model: m || '', phase: fb ? 'fallback' : 'translating'}, fb ? {fb: true} : {}), tok);
      }
      if (opts.onProvider) { try { opts.onProvider(p, m, full); } catch (e) { /* the caller's display */ } }
    };
    let lastErr = null;
    const onState = (x) => {
      if (dead) return;
      if (x.err) { lastErr = x.err; if (x.hard && live) setAi(video, {phase: 'failed', err: errOf(x.err, true)}, tok); return; }
      const cur = S.aiState(video).phase, patch = {done: x.done, total: x.total, lead: x.lead};
      if (x.cached) patch.cached = true;
      if (x.done >= x.total) patch.phase = 'done';
      else if (cur === 'done' || (x.ok && cur === 'waiting') || cur === 'finding') patch.phase = 'translating';
      setAi(video, patch, tok);
    };
    const ctx = aiContext(opts);
    const nCached = Object.keys(cached).length;
    setAi(video, {phase: 'translating', mode: 'text', lang, provider: '', model: '', done: nCached, total: cues.length, lead: 0, pct: 0, until: 0,
      cached: nCached > 0, text: '', err: null}, tok);
    // 6.7.5: opts.clock - seconds of the picture when it is not this <video> (an embedded YouTube / Dailymotion player)
    const clockNow = () => { if (typeof opts.clock === 'function') { try { const x = Number(opts.clock()); if (isFinite(x)) return x; } catch (e) { /* the element's own time */ } } return video.currentTime || 0; };
    core = S._liveCore({cues, done: cached, now: clockNow, add, onError: say, onState,
      translate: (lines, f) => AI().translateLines(lines, lang, {src: opts.src || (opts.ref && opts.ref.srcLang) || '', fast: f.fast, urgent: !!f.first, onError: say, signal: f.signal, onLine: f.onLine,
        context: ctx || undefined, onProvider})});
    for (const k of Object.keys(cached)) add(Number(k), cached[k]);
    let lastTick = 0;
    const onTime = () => {
      core.tick();
      const n = Date.now();
      if (n - lastTick < 1000 || dead) return;
      lastTick = n;
      const ph = S.aiState(video).phase;
      if (ph === 'translating' || ph === 'fallback' || ph === 'done') setAi(video, {lead: core.lead()}, tok);
    };
    const onSeek = () => core.seek();
    video.addEventListener('timeupdate', onTime);
    video.addEventListener('seeked', onSeek);
    const stop = () => {
      if (dead) return;
      dead = true;
      core.stop(); video.removeEventListener('timeupdate', onTime); video.removeEventListener('seeked', onSeek);
      if (pending.get(video) === pend) pending.delete(video);
    };
    st.stopLive = stop;
    // the new track takes the screen (the one before it goes away)
    const commit = () => {
      if (dead || live) return;
      live = true;
      if (pending.get(video) === pend) pending.delete(video);
      S.detach(video);
      state.set(video, st);
      showOnly(video, st.track);
      applyStyle();                                     // the viewer's size / colour, also when this is the first subtitle of the page
    };
    const pend = {cancel() { if (live) return; stop(); dropTrack(st); }};
    pending.set(video, pend);
    if (nCached) commit();                              // lines from the device are there at once
    core.tick();
    const first = core.firstDone.then((ok) => {
      if (dead) return false;
      if (ok) { commit(); return true; }
      const e = lastErr || needKeyErr();
      // lines from the device were on screen already (commit ran): that track goes too, nothing half-translated stays
      if (live) { if (state.get(video) === st) S.detach(video); else stop(); } else pend.cancel();
      setAi(video, {phase: 'failed', err: errOf(e, true)}, tok);
      return false;
    });
    return {stop, track: st.track, first, core};
  };
  const subsAi = {
    kinds: ['subs'], label: 'AI', langs: ['he', 'ru', 'en'],
    enabled: () => aiReady(),
    // one entry built on the best English candidate other providers found (S.find adds it). live: the player starts it
    // with S.live (real time) instead of waiting for fetchVtt (the whole file).
    fromEnglish(en, lang, o) {
      const src = (o && o.src) || '';
      return {label: t('subs_ai') + ' · ' + en.label, lang, source: 'subs_ai', score: -1, live: true, srcLang: src,
        srcVtt: memo(() => en.fetchVtt()),
        fetchVtt: memo(async () => S.translate(await en.fetchVtt(), lang, {src, onProgress: (p) => subsAi.onProgress && subsAi.onProgress(p)})),
      };
    },
    async find() { return []; },
  };

  // ------------------------------------------------------------ the owner's AI subtitle server (service.py /jobs API)
  const srvUrl = () => {
    const v = String(getS('subs_server_url', '') || '').trim().replace(/\/+$/, '');
    try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password && !u.search ? u.origin + u.pathname.replace(/\/+$/, '') : ''; }
    catch (e) { return ''; }
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // 5.2.2: the owner's server over https with nothing to set up. The PC opens a tunnel and stores its current address
  // and access token in the helper Worker; the site asks the helper (GET /ai). Kept 10 minutes; asked again after a
  // failure, because the free tunnel gets a new address whenever the PC restarts.
  const BUILTIN_HELPER = 'https://telenova-helper.hmi-analyzer.workers.dev';
  let srvAuto = null, srvAutoAt = 0, srvAutoP = null;
  async function srvLookup(force) {
    if (srvUrl()) return {url: srvUrl(), token: ''};          // an address the viewer typed wins
    if (!force && srvAuto && Date.now() - srvAutoAt < 600000) return srvAuto;
    if (!srvAutoP) {
      srvAutoP = (async () => {
        const bases = [];
        try { const h = TN && TN.settings && TN.settings.helper && TN.settings.helper(); if (h && !/\.invalid(\/|$)/.test(h)) bases.push(h); } catch (e) { /* no setting */ }
        if (!bases.includes(BUILTIN_HELPER)) bases.push(BUILTIN_HELPER);
        for (const b of bases) {
          try {
            const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 8000);
            const r = await fetch(b.replace(/\/+$/, '') + '/ai', {signal: ctl.signal, cache: 'no-store'});
            clearTimeout(tm);
            if (!r.ok) continue;
            const j = await r.json();
            if (j && /^https:\/\/[a-z0-9.-]+$/i.test(String(j.url)) && /^[\w-]{20,80}$/.test(String(j.token))) return {url: String(j.url), token: String(j.token)};
          } catch (e) { /* the next address */ }
        }
        return null;
      })();
    }
    try { srvAuto = await srvAutoP; srvAutoAt = Date.now(); } finally { srvAutoP = null; }
    return srvAuto;
  }
  const subsrv = {
    kinds: ['subs'], label: 'AI server', langs: ['he'],
    enabled: () => true,                         // its address comes from the setting or from the helper, at use
    lookup: srvLookup,
    async find(q) {
      if (!/^https:\/\//i.test(String(q.url || ''))) return [];      // the server reads the video itself: it needs a public address
      const srv = await srvLookup(false);
      const base = srv && srv.url;
      if (!base) return [];
      const job = {url: q.url, title: q.title || '', season: q.season || 0, episode: q.episode || 0, imdb: q.imdb || '',
        tmdb: q.tmdb || '', position: Number(q.position) || 0, mode: 'ai'};
      if (q.youtube_id) job.youtube_id = q.youtube_id;
      const gk = geminiKey(), A = AI(), ck = A ? A.keys().claude : '';
      if (gk) job.gemini_key = gk;                 // request body only, as Kodi sends it; never in the address
      if (ck) { job.claude_key = ck; job.claude_model = A.claudeModel(); job.ai_provider = A.pref(); }   // 6.7 (same rule)
      const entry = {
        label: 'BN AI', lang: 'he', source: 'subsrv', score: -0.5, onProgress: null,     // onProgress(percent, stage): this entry's own job
        fetchVtt: memo(async () => {
          const opt = (m, b) => ({method: m, via: 'direct', timeout: 20000, body: b ? JSON.stringify(b) : undefined,
            headers: Object.assign({}, b ? {'Content-Type': 'application/json'} : {}, srv.token ? {'X-BN-Token': srv.token} : {})});
          let r;
          try { r = await S._fetch(base + '/jobs', opt('POST', job)); }
          catch (e) { srvAutoAt = 0; throw new Error('AI server: no answer (is the PC on?)'); }     // the address may have changed: asked again next time
          if (r.status === 401 || r.status >= 500) srvAutoAt = 0;
          if (!r.ok) throw new Error('AI server ' + r.status);
          const id = String(((await r.json()) || {}).id || '');
          if (!/^[\w-]{1,80}$/.test(id)) throw new Error('AI server: no job');
          const until = Date.now() + 15 * 60000;
          while (Date.now() < until) {
            r = await S._fetch(`${base}/jobs/${id}?pos=${Math.round(Number(q.position) || 0)}`, opt('GET'));
            if (!r.ok) throw new Error('AI server ' + r.status);
            const st = (await r.json()) || {};
            if (subsrv.onProgress) subsrv.onProgress(Number(st.progress) || 0);
            if (entry.onProgress) { try { entry.onProgress(Number(st.progress) || 0, String(st.stage || '').slice(0, 60)); } catch (e) { /* the caller's display */ } }
            if (st.state === 'error') throw new Error('AI server: ' + String(st.stage || 'error').slice(0, 60));
            if (st.state === 'done' || Number(st.ready_until) > 0) {
              const f = await S._fetch(`${base}/jobs/${id}/srt`, Object.assign(opt('GET'), {timeout: 30000}));
              if (!f.ok) throw new Error('AI server ' + f.status);
              const buf = await f.arrayBuffer();
              if (new TextDecoder().decode(buf).includes('-->')) return toVttText(buf, 'he');
              if (st.state === 'done') throw new Error('AI server: empty');
            }
            await sleep(S._pollMs || 5000);
          }
          throw new Error('AI server: timeout');
        }),
      };
      return [entry];
    },
  };

  // ------------------------------------------------------------ 11.5.0: OpenSubtitles with no key (Stremio's free
  // "OpenSubtitles v3" add-on: the same database, every language incl. Hebrew, no key, browser CORS). It answers
  // even when the viewer's own key is missing or refused (403), so "subtitles without AI" always has a text to start.
  const OSV3 = 'https://opensubtitles-v3.strem.io';
  const L3TO2 = {heb: 'he', eng: 'en', rus: 'ru', ara: 'ar', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', ita: 'it', por: 'pt', pob: 'pt',
    rum: 'ro', ron: 'ro', pol: 'pl', tur: 'tr', ukr: 'uk', jpn: 'ja', kor: 'ko', chi: 'zh', zho: 'zh', tha: 'th', vie: 'vi', dut: 'nl', nld: 'nl', gre: 'el', ell: 'el',
    hun: 'hu', cze: 'cs', ces: 'cs', swe: 'sv', fin: 'fi', dan: 'da', nor: 'no', per: 'fa', fas: 'fa', ind: 'id', may: 'ms', msa: 'ms', hin: 'hi', bul: 'bg', hrv: 'hr', srp: 'sr'};
  const osfree = {
    kinds: ['subs'], label: 'OpenSubtitles (free)', langs: ['he', 'en', 'ru'],
    async find(q) {
      const imdb = await imdbOf(q);
      if (!imdb) return [];
      const tv = !!(q.episode || q.type === 'tv');
      const id = tv ? imdb + ':' + (q.season || 1) + ':' + (q.episode || 1) : imdb;
      const r = await S._fetch(OSV3 + '/subtitles/' + (tv ? 'series' : 'movie') + '/' + id + '.json', {timeout: 12000});
      if (!r.ok) throw new Error('OpenSubtitles free ' + r.status);
      const j = await r.json();
      const own = String(q.olang || '').toLowerCase().slice(0, 2);
      const want = new Set([q.lang || prefLang(), 'he', 'en', own === 'cn' ? 'zh' : own].filter(Boolean));
      const seen = {}, out = [], far = [];
      for (const it of (j && j.subtitles) || []) {
        const lang = L3TO2[String(it.lang || '').toLowerCase()] || String(it.lang || '').slice(0, 2).toLowerCase();
        if (!lang || !/^https:\/\//i.test(String(it.url || ''))) continue;
        seen[lang] = (seen[lang] || 0) + 1;
        if (seen[lang] > (want.has(lang) ? 6 : 2)) continue;                     // the first few per language are the most downloaded
        (want.has(lang) ? out : far).push({
          label: 'OpenSubtitles #' + seen[lang], lang, source: 'osfree', score: 0.05 - seen[lang] * 0.005,
          fetchVtt: memo(async () => {
            const f = await S._fetch(String(it.url), {timeout: 30000});
            if (!f.ok) throw new Error('OpenSubtitles free ' + f.status);
            return toVttText(await f.arrayBuffer(), lang);
          }),
        });
      }
      // 11.19.0: nothing in the languages asked for: a subtitle in any other one is still a text the AI can translate from
      return out.length ? out : far.slice(0, 12);
    },
  };

  // 11.19.0 (owner: the search runs in every playback): a file that came with no id - its name says the title. Only a name with
  // an episode (S01E02 / 1x02) or a year, and only a title of exactly that name (and year) counts; else nothing is searched
  S.nameParts = function (name) {
    const x = String(name || '').replace(/^.*[\\/]/, '').replace(/^\[[^\]]*\]\s*/, '');
    const e = /^(.{2,}?)[\s._\-\[(]+s(\d{1,2})[\s._-]*e(\d{1,3})(?!\d)/i.exec(x) || /^(.{2,}?)[\s._\-\[(]+(\d{1,2})x(\d{2,3})(?!\d)/i.exec(x);
    const clean = (y) => y.replace(/[._]+/g, ' ').replace(/[\s\-[(]+$/, '').replace(/\s+/g, ' ').trim();
    const ok = (y) => y.replace(/[^0-9A-Za-z\u0590-\u05FF\u0400-\u04FF]/g, '').length >= 2;
    if (e) {
      let title = clean(e[1]), year = '';
      const y = /\s*[\[(]?((?:19|20)\d\d)[\])]?$/.exec(title);
      if (y && y.index > 0) { year = y[1]; title = clean(title.slice(0, y.index)); }
      return ok(title) ? {type: 'tv', title, year, season: Number(e[2]), episode: Number(e[3])} : null;
    }
    // the last year of the name before the quality words ("2012 2009 1080p" = the film 2012 of 2009)
    const head = x.split(/[\s._\-\[(]+(?:\d{3,4}p|4k|uhd|web|web-?dl|bluray|brrip|bdrip|hdtv|dvdrip|x26[45]|h26[45]|hevc)\b/i)[0];
    const m = /^(.{2,})[\s._\-\[(]+((?:19[2-9]|20[0-4])\d)(?!\d)/.exec(head);
    const title = m ? clean(m[1]) : '';
    return title && ok(title) ? {type: 'movie', title, year: m[2]} : null;
  };
  const flatName = (n) => String(n || '').toLowerCase().normalize('NFKD').replace(/&/g, 'and').replace(/[^0-9a-z\u05D0-\u05EA\u0400-\u04FF]+/g, '');
  const idents = {};
  S.ident = async function (q) {
    if (q.imdb || q.tmdb) return q;
    for (const name of [q.release, q.title]) {
      const p = S.nameParts(name);
      if (!p) continue;
      const key = [p.type, flatName(p.title), p.year].join('|');
      if (!(key in idents)) {
        let hit = null;
        const near = (y) => !p.year || !y || Math.abs(parseInt(y, 10) - Number(p.year)) <= 1;
        try {
          if (TN && TN.tmdb && TN.hasTmdbKey && TN.hasTmdbKey()) {
            const r = ((await TN.tmdb(p.type === 'tv' ? '/search/tv' : '/search/movie', {query: p.title})) || {}).results || [];
            const h = r.find((y) => [y.name, y.original_name, y.title, y.original_title].some((n) => n && flatName(n) === flatName(p.title)) && near(y.first_air_date || y.release_date));
            if (h) hit = {tmdb: h.id, title: h.original_name || h.original_title || p.title, olang: h.original_language || ''};
          }
        } catch (e) { hit = null; }
        if (!hit) {
          try {
            const r = await S._fetch('https://v3-cinemeta.strem.io/catalog/' + (p.type === 'tv' ? 'series' : 'movie') + '/top/search=' + encodeURIComponent(p.title) + '.json', {timeout: 8000});
            const h = r.ok ? (((await r.json()) || {}).metas || []).find((y) => y && /^tt\d+$/.test(String(y.imdb_id || y.id)) && flatName(y.name) === flatName(p.title) && near(y.releaseInfo)) : null;
            if (h) hit = {imdb: String(h.imdb_id || h.id), title: h.name};
          } catch (e) { continue; }                         // (no answer: asked again next time)
        }
        idents[key] = hit;
      }
      if (idents[key]) return Object.assign({}, q, {type: p.type, year: q.year || p.year, season: p.season, episode: p.episode, release: q.release || q.title}, idents[key]);
    }
    return q;
  };

  // ------------------------------------------------------------ aggregate
  const SOURCES = {wizdom, ktuvit, opensubs, osfree, yify, subsrv};
  S.find = async function (q, opts) {
    q = Object.assign({}, q);
    if (TN && TN.providerOn && !TN.providerOn('subs')) return [];      // the Library switch "subtitles"
    q = await S.ident(q);                            // 11.19.0: a file without an id
    q.imdb = await imdbOf(q);
    const lang = q.lang || prefLang();
    q.lang = lang;
    // V7.0 (design700 A12): the PC server is never awaited by default - subsrv only when the viewer typed its address
    const on = (n) => (TN ? TN.providerOn(n) : true) && (!SOURCES[n].enabled || SOURCES[n].enabled()) && (n !== 'subsrv' || !!srvUrl());
    const errors = {};
    const lists = await Promise.all(Object.keys(SOURCES).filter(on).map((n) =>
      SOURCES[n].find(q).catch((e) => { errors[n] = errMsg(e); return []; })));
    let all = [].concat(...lists);
    // B2: the title's own language (Korean, Chinese, Japanese, Thai ...) ranks after English and before the rest
    const own = String(q.olang || '').toLowerCase().slice(0, 2), ownL = own === 'cn' ? 'zh' : own;
    const rank = (x) => (x.lang === lang ? 0 : x.lang === 'he' ? 1 : x.lang === 'en' ? 2 : ownL && x.lang === ownL ? 2.5 : 3);
    all.sort((a, b) => rank(a) - rank(b) || b.score - a.score);
    if (!all.some((x) => x.lang === lang) && lang !== 'en' && (TN ? TN.providerOn('subs_ai') : true) && subsAi.enabled()) {
      // the AI translates from English when there is one, else from the original language (or any other foreign one)
      const en = all.find((x) => x.lang === 'en') || (ownL && all.find((x) => x.lang === ownL)) || all.find((x) => x.lang && x.lang !== lang);
      if (en) all.push(subsAi.fromEnglish(en, lang, {src: en.lang === 'en' ? '' : en.lang}));
    }
    if (opts && opts.errors) Object.assign(opts.errors, errors);
    return all;
  };

  // ------------------------------------------------------------ tracks on a <video>
  const state = new WeakMap();      // video -> {track, el, url, cues: [{cue, start, end}], offset}
  const pending = new WeakMap();    // video -> {cancel()}: an AI track that waits for its first lines (S.live)
  const ours = typeof WeakSet === 'function' ? new WeakSet() : {add() {}, has: () => false};   // tracks made here or adopted
  // ---- 6.7.3: the AI subtitle state of a video (one source of truth for the menu mark, the status line, the chip)
  const aiSt = new WeakMap();       // video -> {state, subs: Set<fn>, tok}
  const aiIdle = () => ({phase: 'idle', mode: '', lang: '', provider: '', model: '', done: 0, total: 0, lead: 0, pct: 0, until: 0, cached: false, text: '', fb: false, back: false, err: null});
  const aiBox = (video) => { let b = aiSt.get(video); if (!b) { b = {state: aiIdle(), subs: new Set(), tok: null}; aiSt.set(video, b); } return b; };
  function setAi(video, patch, tok) {
    if (!video) return;
    const b = aiBox(video);
    if (tok && b.tok !== tok) return;                 // an older run: a newer one owns the display
    b.state = patch && patch.phase === 'idle' ? aiIdle() : Object.assign({}, b.state, patch);
    const snap = Object.assign({}, b.state);
    for (const fn of Array.from(b.subs)) { try { fn(snap); } catch (e) { /* the listener's own problem */ } }
  }
  S.setAi = setAi;
  S.aiState = (video) => Object.assign({}, video && aiSt.get(video) ? aiSt.get(video).state : aiIdle());
  S.onAi = (video, fn) => { const b = aiBox(video); b.subs.add(fn); return () => { b.subs.delete(fn); }; };
  S.aiClaim = (video) => { const tok = {}; aiBox(video).tok = tok; return tok; };
  S.aiExplain = (e) => {
    const A = AI();
    let x = '';
    try { x = A && A.explain && e && e.code ? A.explain(e) : ''; } catch (e2) { x = ''; }
    return String(x || errMsg(e) || 'AI').slice(0, 200);
  };
  function subSig(text) {
    const s = String(text || '');
    let h = 5381;
    const step = Math.max(1, Math.floor(s.length / 4096));
    for (let i = 0; i < s.length; i += step) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return s.length.toString(36) + '.' + h.toString(36);
  }
  // a <track> of ours that is not on screen yet and replaced nothing
  function makeTrack(video, vtt, opts) {
    const url = URL.createObjectURL(new Blob([vtt], {type: 'text/vtt'}));
    const el = document.createElement('track');
    el.kind = 'subtitles'; el.label = opts.label || 'TeleNova'; el.srclang = opts.lang || 'he'; el.src = url;
    el.dataset.tn = 'subs';
    video.appendChild(el);
    try { ours.add(el.track); } catch (e) { /* no track object */ }
    const st = {el, url, track: el.track, cues: null, offset: 0, label: el.label, lang: el.srclang, key: String(opts.key || ''), source: opts.source || '',
      ref: opts.ref || null, ai: !!opts.ai, aiTok: opts.aiTok || null};
    el.track.mode = 'hidden';
    // every video starts clean (Kodi: forget_file_settings); only this video's own remembered offset comes back
    // 7.0.2 fix: a stable id of this subtitle FILE (the blob: url is new at every attach): the auto-sync cache key and
    // the owner of a remembered drift rate (a rate found for subtitle A never stretches subtitle B of the same title)
    st.sig = subSig(vtt);
    let rem = st.key ? offsets()[st.key] || {} : {};
    // 11.17.0: a remembered shift belongs to the subtitle FILE and the release it was made on. It was put on every other
    // subtitle and every other link of the title too, and there it counted as the viewer's own, so the automatic sync never
    // touched it again. (as: found by the automatic sync, not by hand)
    st.vdur = Number(video && video.duration) > 0 && isFinite(video.duration) ? Math.round(video.duration) : 0;
    if ((rem.os && rem.os !== st.sig) || (rem.d && st.vdur && Math.abs(rem.d - st.vdur) > 2)) rem = {};
    st.offset = Number(rem.o) || 0;
    if (rem.as && st.offset) st.autoOff = st.offset;
    st.rate = rem.r && (!rem.rs || rem.rs === st.sig) ? Number(rem.r) || 1 : 1;
    st.ready = new Promise((res) => { el.addEventListener('load', res, {once: true}); el.addEventListener('error', res, {once: true}); setTimeout(res, 5000); });
    el.addEventListener('load', () => { st.cues = null; if ((st.offset || st.rate !== 1) && state.get(video) === st) S.setOffset(video, st.offset); }, {once: true});
    return st;
  }
  function dropTrack(st) {
    try { st.track.mode = 'disabled'; if (st.el) st.el.remove(); } catch (e) { /* gone */ }
    if (st.url) URL.revokeObjectURL(st.url);
  }
  function showOnly(video, track) {
    const tl = video.textTracks || [];
    for (let i = 0; i < tl.length; i++) if (tl[i] !== track) tl[i].mode = 'disabled';
    try { track.mode = 'showing'; } catch (e) { /* gone */ }
  }
  // opts = {label, lang, key, source, select = true, ref (the list entry it came from), ai, aiTok}
  S.attach = function (video, vtt, opts) {
    opts = opts || {};
    S.detach(video);
    const st = makeTrack(video, vtt, opts);
    state.set(video, st);
    if (opts.select === false) { const tl = video.textTracks || []; for (let i = 0; i < tl.length; i++) if (tl[i] !== st.track) tl[i].mode = 'disabled'; }
    else showOnly(video, st.track);
    applyStyle();
    return st.track;
  };
  // a track made elsewhere (aisubs.js: the AI that listens) becomes the current one: S.current knows it, S.detach /
  // S.off stop its run. opts = {label, lang, source, stop(), ref, aiTok}
  S.adopt = function (video, track, opts) {
    opts = opts || {};
    S.detach(video);
    try { ours.add(track); } catch (e) { /* not an object */ }
    // grow: lines keep arriving from outside, so the offset is worked out per cue at every change (S.setOffset)
    const st = {el: null, url: '', track, cues: null, offset: 0, label: opts.label || track.label || 'AI', lang: opts.lang || track.language || '', key: '',
      source: opts.source || 'ai_audio', ref: opts.ref || null, ai: true, aiTok: opts.aiTok || null, stopLive: opts.stop || null, grow: true, base: null};
    try { st.offset = Number(track.__tnOff) || 0; } catch (e) { st.offset = 0; }
    state.set(video, st);
    showOnly(video, track);
    applyStyle();
    return track;
  };
  // the current track of ours on screen again (after something else hid it)
  // a track made elsewhere is ours from the moment it exists (never listed as a track "inside the file")
  S.own = function (track) { try { if (track) ours.add(track); } catch (e) { /* not an object */ } };
  // an AI track that still waits for its first lines is dropped (nothing on screen changes)
  S.cancelPending = function (video) {
    const pend = pending.get(video);
    if (pend) { pending.delete(video); try { pend.cancel(); } catch (e) { /* gone */ } }
  };
  S.show = function (video) { const st = state.get(video); if (st) showOnly(video, st.track); return !!st; };
  // remembered subtitle offsets, per video key (sub_offsets.json of the build): {key: {o: seconds, at: ms}}, 200 newest
  function offsets() { return (TN && TN.get('subs_offsets', {})) || {}; }
  function rememberOffset(key, sec, st) {
    if (!TN || !key) return;
    const all = offsets();
    const old = all[key] || {};
    if (sec || old.r) all[key] = {o: sec || 0, at: Date.now(), r: old.r}; else delete all[key];
    if (all[key] && !all[key].r) delete all[key].r;
    if (all[key] && st) { if (st.sig) all[key].os = st.sig; if (st.vdur) all[key].d = st.vdur; if (st.autoSet) all[key].as = 1; if (old.rs && all[key].r) all[key].rs = old.rs; }
    const ks = Object.keys(all);
    if (ks.length > 200) ks.sort((a, b) => all[a].at - all[b].at).slice(0, ks.length - 200).forEach((k) => delete all[k]);
    TN.put('subs_offsets', all);
  }
  // 24/12 (owner: the file's own Hebrew track first, on every player): the language of a track of the file from its tag
  // ('he', 'heb', 'iw', 'he-IL'), else from a tag / name that is a language name ('Hebrew', 'עברית', 'Track 2 - [Hebrew]');
  // before, the first two letters of the tag only ('עברית' -> 'עב', 'und' + the name 'Hebrew' -> 'un': the track was missed)
  const TRK_ISO = {heb: 'he', iw: 'he', eng: 'en', rus: 'ru', ara: 'ar', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', ukr: 'uk', yid: 'yi'};
  const TRK_NAME = [['he', /hebrew|עברית|(?:^|[^a-z])heb(?![a-z])/i], ['en', /english|(?:^|[^a-z])eng(?![a-z])/i], ['ru', /russian|русск|(?:^|[^a-z])rus(?![a-z])/i], ['ar', /arabic|العربية/i]];
  function trackLang(lang, name) {
    const raw = String(lang || '').trim().toLowerCase(), l = raw.split(/[-_\s]/)[0];
    if (/^[a-z]{2,3}$/.test(l) && !/^(und|mul|zxx|mis|unk)$/.test(l)) return TRK_ISO[l] || l.slice(0, 2);
    for (const x of TRK_NAME) if (x[1].test(raw) || x[1].test(String(name || ''))) return x[0];
    return '';
  }
  // a 'forced' track (only the lines of foreign speech) is no subtitle of the film: never the automatic pick
  const trackForced = (name, flag) => flag === true || /forced|כפוי|форсир/i.test(String(name || ''));
  S.trackLang = trackLang;
  // subtitle tracks that came with the video itself (HLS renditions, MP4 text tracks where the browser shows them):
  // [{label, lang, on, forced, select()}]. hls = the hls.js object when one plays the stream.
  S.embedded = function (video, hls) {
    const out = [];
    const mine = state.get(video);
    if (hls && hls.subtitleTracks && hls.subtitleTracks.length) {
      // V7.0 (design700 A14): 'iw' is Hebrew on the hls.js branch too (a built-in Hebrew track was missed)
      hls.subtitleTracks.forEach((tr, i) => out.push({label: tr.name || tr.lang || 'Track ' + (i + 1), lang: trackLang(tr.lang, tr.name), embedded: true,
        on: hls.subtitleTrack === i && hls.subtitleDisplay !== false, forced: trackForced(tr.name, tr.forced),
        select() { S.detach(video); hls.subtitleDisplay = true; hls.subtitleTrack = i; }}));
      return out;
    }
    const tl = (video && video.textTracks) || [];
    for (let i = 0; i < tl.length; i++) {
      const tr = tl[i];
      if ((mine && tr === mine.track) || ours.has(tr) || tr.__tnAi || tr === video.__tnAiTrack || !/^(subtitles|captions)$/.test(tr.kind)) continue;
      out.push({label: tr.label || tr.language || 'Track ' + (i + 1), lang: trackLang(tr.language, tr.label), embedded: true,
        on: tr.mode === 'showing', forced: trackForced(tr.label),
        select() { S.detach(video); for (let j = 0; j < tl.length; j++) tl[j].mode = tl[j] === tr ? 'showing' : 'disabled'; }});
    }
    return out;
  };
  // no subtitle at all: ours removed, the file's own tracks hidden
  S.off = function (video, hls) {
    S.detach(video);
    if (hls && hls.subtitleTracks && hls.subtitleTracks.length) { try { hls.subtitleTrack = -1; hls.subtitleDisplay = false; } catch (e) { /* no such track */ } }
    const tl = (video && video.textTracks) || [];
    for (let i = 0; i < tl.length; i++) if (tl[i].mode === 'showing') tl[i].mode = 'disabled';
  };
  // a subtitle file the viewer picked on this device (.srt / .vtt / .ass / .zip) -> {label, lang, vtt}
  S.fromFile = async function (file) {
    const T = await srt();
    const buf = await (file.arrayBuffer ? file.arrayBuffer() : new Response(file).arrayBuffer());
    const text = await bytesToText(buf, prefLang());
    const cues = T.repair(T.parse(text));
    if (!cues.length) throw new Error('empty subtitle');
    return {label: String(file.name || 'file').slice(0, 90), lang: T.scriptOf(cues) || prefLang(), source: 'file', vtt: T.toVtt(cues)};
  };
  S.prefLang = prefLang;
  S.detach = function (video) {
    const pend = pending.get(video);
    if (pend) { pending.delete(video); try { pend.cancel(); } catch (e) { /* gone */ } }   // an AI track still waiting for its first lines
    const st = state.get(video);
    if (!st) return;
    state.delete(video);
    if (st.stopLive) { try { st.stopLive(); } catch (e) { /* stopped */ } }
    dropTrack(st);
    // its AI run is over (a failure stays on display until the viewer answers it)
    if (st.aiTok && S.aiState(video).phase !== 'failed') setAi(video, {phase: 'idle'}, st.aiTok);
  };
  // ---- 6.7.5: subtitles over a picture that is not the <video> itself (an embedded YouTube / Dailymotion player).
  // The tracks stay where they are (S.attach / S.live / S.adopt, the offset, the menu): only the drawing moves - the
  // lines that are due at clock() seconds are written into host, in the viewer's size and colours.
  // tracks = [{mode, cues: [{startTime, endTime, text}]}] (a TextTrackList too) -> the texts to show at t seconds
  S.cuesAt = function (tracks, t) {
    const out = [];
    const n = (tracks && tracks.length) || 0;
    for (let i = 0; i < n; i++) {
      const tr = tracks[i];
      let cs = null;
      try { cs = tr && tr.mode === 'showing' ? tr.cues : null; } catch (e) { cs = null; }
      if (!cs) continue;
      for (let j = 0; j < cs.length; j++) { const c = cs[j]; if (c && c.startTime <= t && t < c.endTime) out.push(String(c.text || '')); }
    }
    return out;
  };
  // WebVTT cue text -> safe HTML: <i> <b> <u> stay, every other tag goes, line breaks kept
  S.cueHtml = function (text) {
    return String(text || '').replace(/\r/g, '').replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]))
      .replace(/&lt;(\/?)([ibu])&gt;/gi, '<$1$2>').replace(/&lt;\/?[a-z][^&]*?&gt;/gi, '').replace(/\n/g, '<br>');
  };
  // 11.17.0: the direction of a line: Hebrew / Arabic letters anywhere = right to left (a line that starts with a name in
  // Latin letters, a dash or a number kept its full stop on the wrong side with 'auto')
  S.cueDir = (text) => (/[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.test(String(text || '')) ? 'rtl' : 'auto');
  // opts = {host (an element over the picture), clock() -> seconds}; -> {draw(), stop()}
  S.overlay = function (video, opts) {
    opts = opts || {};
    const host = opts.host;
    let last = null, dead = false, lastStyle = '';
    const draw = () => {
      if (dead || !host) return;
      let now = 0;
      try { now = Number(opts.clock()) || 0; } catch (e) { now = 0; }
      const html = S.cuesAt(video && video.textTracks, now).map(S.cueHtml).join('<br>');
      const st = S.style(), key = st.size + '|' + st.color + '|' + st.bg;
      if (html === last && key === lastStyle) return;
      last = html; lastStyle = key;
      host.innerHTML = html ? '<span dir="' + S.cueDir(html) + '" style="font-size:' + (SIZES[st.size] || '100%') + ';color:' + (COLORS[st.color] || '#fff') + ';background:' + (BGS[st.bg] || BGS.half) +
        ';padding:.08em .4em;border-radius:.2em;box-decoration-break:clone;-webkit-box-decoration-break:clone">' + html + '</span>' : '';
    };
    const tm = setInterval(draw, opts.every || 100);
    draw();
    return {draw, stop() { if (dead) return; dead = true; clearInterval(tm); try { host.innerHTML = ''; } catch (e) { /* gone */ } }};
  };
  // subtitle text in any format srt.js reads (SRT, VTT, ASS, timed text) -> WebVTT text
  S.textToVtt = async function (text) {
    const T = await srt();
    const cues = T.repair ? T.repair(T.parse(String(text || ''))) : T.parse(String(text || ''));
    if (!cues.length) throw new Error('empty subtitle');
    return T.toVtt(cues);
  };
  S.current = (video) => { const st = state.get(video); return st ? {label: st.label, offset: st.offset, lang: st.lang, source: st.source, ref: st.ref || null, ai: !!st.ai} : null; };
  S.offset = (video) => (state.get(video) || {}).offset || 0;
  S.setOffset = function (video, sec) {
    const st = state.get(video);
    if (!st) return 0;
    const cl = st.track.cues;
    const want = Math.max(-600, Math.min(600, Math.round((Number(sec) || 0) * 10) / 10));
    // a track that grows (the AI that listens): aisubs.js adds the lines to come with this offset, and the lines that
    // are there are moved from their own base times (kept per cue), so a second nudge never shifts a line twice
    if (st.grow) { try { st.track.__tnOff = want; } catch (e) { /* a frozen object */ } }
    if (!cl || !cl.length) { st.offset = want; rememberOffset(st.key, want, st); return st.offset; }
    if (st.grow) {
      const base = st.base || (st.base = typeof WeakMap === 'function' ? new WeakMap() : new Map()), was = st.offset || 0;
      st.cues = Array.from(cl, (c) => {
        // a line of aisubs.js carries its own base, and aisubs.js shortens it when the next line starts inside it:
        // read it at every nudge (a kept copy would bring the old, longer end back)
        if (c.__tnBase) return {cue: c, start: c.__tnBase[0], end: c.__tnBase[1]};
        let b = base.get(c);
        if (!b) { b = {start: c.startTime - was, end: c.endTime - was}; base.set(c, b); }
        return {cue: c, start: b.start, end: b.end};
      });
    }
    // a cue that carries its base (S.live / S.out) is moved from it; else the times as loaded (no offset yet)
    if (!st.cues || cl.length !== st.cues.length) st.cues = Array.from(cl, (c) => (c.__tnBase ? {cue: c, start: c.__tnBase[0], end: c.__tnBase[1]} : {cue: c, start: c.startTime, end: c.endTime}));
    st.offset = want;
    // set end first when moving later so start <= end holds at every step
    const rt = st.rate || 1;                            // 7.0.2 auto-sync: a frame-rate drift (25 <-> 23.976) on top of the offset
    for (const o of st.cues) {
      const s = Math.max(0, o.start * rt + st.offset), e = Math.max(s + 0.01, o.end * rt + st.offset);
      if (s > o.cue.endTime) { o.cue.endTime = e; o.cue.startTime = s; } else { o.cue.startTime = s; o.cue.endTime = e; }
    }
    rememberOffset(st.key, st.offset, st);
    return st.offset;
  };


  // ------------------------------------------------------------ 7.0.2: one cue writer (harmony E) - TN.subsOut
  // S.out(track) -> {put(s, e, text, meta) -> cue, drop(cue), clear(), count()}: every module that writes subtitle
  // lines (subs.js AI translation, subengine.js, aisubs.js) goes through it. Times in are the VIDEO's own times; the
  // viewer's offset (track.__tnOff) and an auto-sync drift (track.__tnRate) are applied here, the base is kept on the
  // cue (__tnBase) so a later nudge never shifts a line twice. app.js exposes it as TN.subsOut (frozen TN).
  // B2: a right-to-left line that begins with a Latin letter / number is marked (srt.js rtlFix); other text is not touched
  const rtlText = (x) => { const T = G.TNSrt; const t0 = String(x == null ? '' : x); try { return T && T.rtlFix ? T.rtlFix(t0) : t0; } catch (e) { return t0; } };
  S.out = function (track) {
    const made = new Set();
    const C = () => G.VTTCue || G.TextTrackCue;
    return {
      track,
      put(s, e, text, meta) {
        if (!track || !(e > s)) return null;
        const off = Number(track.__tnOff) || 0, rt = Number(track.__tnRate) || 1;
        try {
          const K = C(), qs = Math.max(0, s * rt + off), q = new K(qs, Math.max(qs + 0.01, e * rt + off), rtlText(text));
          q.__tnBase = [s, e];
          if (meta && meta.id != null) q.__tnId = meta.id;
          track.addCue(q); made.add(q);
          return q;
        } catch (er) { return null; }                    // a cue the browser refuses
      },
      drop(q) { if (!q) return; try { track.removeCue(q); } catch (er) { /* gone */ } made.delete(q); },
      clear() { made.forEach((q) => { try { track.removeCue(q); } catch (er) { /* gone */ } }); made.clear(); },
      count: () => made.size,
    };
  };

  // ------------------------------------------------------------ 7.0.2: automatic subtitle sync
  // Language-free: the START times of speech heard by a short ASR sample (Gemini) are matched against the cue starts
  // of the subtitle by a sliding count (no text comparison - the subtitle may be in another language). 2-3 sample
  // points give an offset each; a line through them gives the drift, snapped to the known frame-rate ratios.
  const RATES = [1, 25 / 23.976, 23.976 / 25, 25 / 24, 24 / 25];
  // starts = cue starts (s), onsets = speech starts heard (s, same clock) -> {off, hits, n} best shift (onset - cue)
  S.localOffset = function (starts, onsets, opts) {
    opts = opts || {};
    const max = opts.max != null ? opts.max : 12, step = opts.step || 0.1, tol = opts.tol || 0.35;
    const cs = (starts || []).filter(isFinite).slice().sort((a, b) => a - b), os = (onsets || []).filter(isFinite);
    if (!cs.length || os.length < 3) return null;
    const near = (x) => { let lo = 0, hi = cs.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cs[m] < x) lo = m + 1; else hi = m; }
      let d = Math.abs(cs[lo] - x); if (lo > 0) d = Math.min(d, Math.abs(cs[lo - 1] - x)); return d; };
    let best = null;
    for (let k = -Math.round(max / step); k <= Math.round(max / step); k++) {
      const off = k * step;
      let hits = 0, err = 0;
      for (const o of os) { const d = near(o - off); if (d <= tol) { hits++; err += d; } }
      if (!best || hits > best.hits || (hits === best.hits && (err < best.err - 1e-9 || (Math.abs(err - best.err) < 1e-9 && Math.abs(off) < Math.abs(best.off))))) best = {off: Math.round(off * 10) / 10, hits, err, n: os.length};
    }
    // weak evidence: under 3 matches or under 40% of what was heard -> nothing (rejection only on hard evidence)
    if (!best || best.hits < 3 || best.hits < 0.4 * os.length) return null;
    return {off: best.off, hits: best.hits, n: best.n};
  };
  // points = [{t (position of the sample, s), off (localOffset)}] -> {offset, rate} with shown = base * rate + offset
  S.fitSync = function (points) {
    const ps = (points || []).filter((p) => p && isFinite(p.t) && isFinite(p.off));
    if (!ps.length) return null;
    if (ps.length === 1) return {offset: ps[0].off, rate: 1};
    let best = null;
    for (const r of RATES) {
      // shown(t) = t*r + off  and the truth needs shown(t) = t + o_i  ->  off = o_i + t - t*r ; spread = disagreement
      const offs = ps.map((p) => p.off + p.t - p.t * r);
      const m = offs.reduce((a, b) => a + b, 0) / offs.length;
      const spread = Math.max.apply(null, offs.map((x) => Math.abs(x - m)));
      if (!best || spread < best.spread - 0.05) best = {offset: Math.round(m * 10) / 10, rate: r, spread};
    }
    return best.spread <= 0.6 ? {offset: best.offset, rate: best.rate} : null;
  };
  // 7.0.2 fix: base cue starts + ASR samples [{at, on: [onset s]}] -> {offset, rate} | null. Each candidate rate scales
  // the base starts FIRST (a 25 <-> 23.976 drift is ~4% of t: 75-230 s on a film, far over a plain search), then a
  // constant offset up to +-60 s is searched per sample; the rate whose points agree (spread <= 0.6 s) with the most
  // matches wins. With 2+ samples heard, a non-1 rate needs 2 agreeing points.
  S.matchSync = function (starts, samples, len) {
    const bs = (starts || []).filter(isFinite), ss = (samples || []).filter((x) => x && x.on && x.on.length);
    if (!bs.length || !ss.length) return null;
    len = len || 60;
    let best = null;
    for (const r of RATES) {
      const pts = [];
      for (const sm of ss) {
        const win = bs.map((x) => x * r).filter((x) => x >= sm.at - 75 && x <= sm.at + len + 75);
        const lo = S.localOffset(win, sm.on, {max: 60});
        if (lo) pts.push(lo);
      }
      if (!pts.length || (r !== 1 && ss.length >= 2 && pts.length < 2)) continue;
      const m = pts.reduce((a, p) => a + p.off, 0) / pts.length;
      if (Math.max.apply(null, pts.map((p) => Math.abs(p.off - m))) > 0.6) continue;
      const hits = pts.reduce((a, p) => a + p.hits, 0);
      if (!best || hits > best.hits || (hits === best.hits && r === 1)) best = {offset: Math.round(m * 10) / 10, rate: r, hits};
    }
    return best ? {offset: best.offset, rate: best.rate} : null;
  };
  // for AI lines: each start moves to the nearest speech onset within max seconds (ends keep their length)
  S.snapToOnsets = function (cues, onsets, max) {
    max = max == null ? 0.5 : max;
    const os = (onsets || []).filter(isFinite).slice().sort((a, b) => a - b);
    return (cues || []).map((c) => {
      let bestD = max + 1, to = c.s;
      for (const o of os) { const d = Math.abs(o - c.s); if (d < bestD) { bestD = d; to = o; } }
      if (bestD > max) return c;
      const len = c.e - c.s;
      return Object.assign({}, c, {s: to, e: to + len});
    });
  };
  // 11.17.0 (owner: "the sync does not work well at all"): all samples together against the subtitle. base = [{s, e}] the
  // cues as loaded, wins = [{a, b, segs: [{s, e}]}] where speech was heard (the video's clock). Every shift up to
  // o.max (60 s) at every frame rate is scored on two things: how well "somebody speaks" and "a line is up" cover
  // each other, and how many lines start where speech starts. The best shift counts only when it stands clear of every
  // other one -> {offset, rate, z, lead, sure}. Before, starts alone were compared, each sample for itself, and the best
  // of 1,200 shifts was taken at 40 % matches: chance alone reaches that, so wrong shifts went on screen
  S.matchSpeech = function (base, wins, o) {
    o = o || {};
    const H = 0.1, max = o.max || 60, K = Math.round(max / H), ws = (wins || []).filter((w) => w && w.segs && w.segs.length && w.b > w.a);
    const cs = (base || []).filter((c) => c && c.e > c.s).slice().sort((p, q) => p.s - q.s);
    if (cs.length < 5 || !ws.length) return null;
    // the text of a cue stays up after the words end: only as long as they can take
    const rates = o.rates || (ws.length >= 2 ? RATES : [1]);
    const W = ws.map((w) => {
      const n = Math.round((w.b - w.a) / H), m = new Float32Array(n), on = [];
      for (const g of w.segs) { for (let i = Math.max(0, Math.round((g.s - w.a) / H)); i < Math.min(n, Math.round((g.e - w.a) / H)); i++) m[i] = 1; const q = Math.round((g.s - w.a) / H); if (q > 2 && q < n) on.push(q); }
      return {a: w.a, n, m, on};
    });
    let N = 0, M = 0, O = 0;
    for (const w of W) { N += w.n; O += w.on.length; for (let i = 0; i < w.n; i++) M += w.m[i]; }
    if (M < 20 || M > N * 0.97 || O < 3) return null;
    const runs = [];
    for (const r of rates) {
      const phi = new Float32Array(2 * K + 1), hit = new Float32Array(2 * K + 1);
      const cq = new Float32Array(2 * K + 1), xy = new Float32Array(2 * K + 1);
      for (const w of W) {
        const L = w.n + 2 * K, c = new Float32Array(L + 1), st = new Float32Array(L), a0 = w.a - max;
        for (const x of cs) {
          const p = Math.round((x.s * r - a0) / H), q = Math.round((x.e * r - a0) / H);
          if (q < 0 || p >= L) continue;
          for (let i = Math.max(0, p); i < Math.min(L, q); i++) c[i] = 1;
          for (let d = -4; d <= 4; d++) if (p + d >= 0 && p + d < L) st[p + d] = Math.max(st[p + d], 1 - Math.abs(d) / 5);
        }
        const pre = new Float32Array(L + 1);
        for (let i = 0; i < L; i++) pre[i + 1] = pre[i] + c[i];
        const idx = []; for (let i = 0; i < w.n; i++) if (w.m[i]) idx.push(i);
        for (let k = 0; k <= 2 * K; k++) {               // a shift of +off: the cue at t - off is heard at t
          const j = 2 * K - k;
          cq[k] += pre[j + w.n] - pre[j];
          let t = 0; for (let i = 0; i < idx.length; i++) t += c[idx[i] + j];
          xy[k] += t;
          let h = 0; for (let i = 0; i < w.on.length; i++) h += st[w.on[i] + j];
          hit[k] += h;
        }
      }
      for (let k = 0; k <= 2 * K; k++) { const C = cq[k], d = Math.sqrt(M * (N - M) * C * (N - C)); phi[k] = d > 0 ? (N * xy[k] - M * C) / d : 0; hit[k] /= O; }
      runs.push({r, phi, hit});
    }
    // one scale for every rate: how far a shift is above the usual one
    const stat = (key) => { let a = 0, b = 0, n = 0; for (const x of runs) for (const y of x[key]) { a += y; b += y * y; n++; } const m = a / n; return {m, sd: Math.sqrt(Math.max(1e-9, b / n - m * m))}; };
    const P = stat('phi'), T = stat('hit');
    let best = null;
    for (const x of runs) { x.z = new Float32Array(2 * K + 1); for (let k = 0; k <= 2 * K; k++) { x.z[k] = ((x.phi[k] - P.m) / P.sd + (x.hit[k] - T.m) / T.sd) / 1.5 + (x.r === 1 ? 0.15 : 0); if (!best || x.z[k] > best.z) best = {z: x.z[k], k, r: x.r, phi: x.phi[k], hit: x.hit[k]}; } }
    // the best of the others: another place at this rate, or another rate that puts the samples elsewhere
    let second = 0;
    const mid = ws.reduce((a, w) => a + (w.a + w.b) / 2, 0) / ws.length;
    for (const x of runs) for (let k = 0; k <= 2 * K; k++) {
      const same = Math.abs((k - best.k) * H - mid * (best.r - x.r) / best.r) <= 2;   // (nearly the same place in the samples)
      if (!same && x.z[k] > second) second = x.z[k];
    }
    let off = (best.k - K) * H;
    const res = [];                                     // to the hundredth: the middle of what the matching starts say
    const at = cs.map((c) => c.s * best.r + off);
    for (const w of ws) for (const g of w.segs) { if (g.s - w.a < 0.3) continue; let d = 9; for (const x of at) if (Math.abs(g.s - x) < Math.abs(d)) d = g.s - x; if (Math.abs(d) <= 0.5) res.push(d); }
    if (res.length >= 4) { res.sort((a, b) => a - b); off += res[res.length >> 1]; }
    const lead = best.z / Math.max(0.5, second);
    return {offset: Math.round(off * 10) / 10, rate: best.r, z: best.z, lead, phi: best.phi, hit: best.hit,
sure: best.phi >= 0.15 && (ws.length === 1 ? best.z >= 5.3 && lead >= 1.45 : ws.length === 2 ? best.z >= 5.2 && lead >= 1.35 : best.z >= 5.6 && lead >= 1.4)};
  };
  S.setSync = function (video, sync) {
    const st = state.get(video);
    if (!st || !sync) return 0;
    st.rate = Number(sync.rate) || 1;
    try { st.track.__tnRate = st.rate; } catch (e) { /* frozen */ }
    if (sync.note != null) st.syncNote = sync.note;
    if (st.key) { const all = offsets(); if (st.rate !== 1) all[st.key] = Object.assign(all[st.key] || {}, {r: st.rate, rs: st.sig || '', at: Date.now()}); else if (all[st.key]) { delete all[st.key].r; delete all[st.key].rs; } TN && TN.put('subs_offsets', all); }
    st.autoSet = sync.note != null;
    const got = S.setOffset(video, sync.offset != null ? sync.offset : st.offset);
    st.autoSet = false;
    st.autoOff = got;                                   // what auto-sync set: a later different offset is the viewer's
    return got;
  };
  // 7.0.2 fix: Reset = offset 0 AND no drift rate (setOffset(0) alone kept the stretch)
  S.resetSync = function (video) {
    const st = state.get(video);
    if (!st) return 0;
    st.syncNote = '';
    const r = S.setSync(video, {offset: 0, rate: 1});
    st.autoOff = undefined;
    return r;
  };
  // 11.17.0: another release plays under the same subtitle (a link switch): what the automatic sync found for the old one goes,
  // a shift the viewer made stays. -> true when the sync has to be looked for again
  S.newVideo = function (video) {
    const st = state.get(video);
    if (!st || st.ai || st.grow) return false;
    st.vdur = Number(video.duration) > 0 && isFinite(video.duration) ? Math.round(video.duration) : 0;
    if (st.offset && (st.autoOff == null || Math.abs(st.offset - st.autoOff) >= 0.05)) return false;
    if (st.offset || (st.rate || 1) !== 1) S.resetSync(video);
    return true;
  };
  // 11.17.0: by the viewer's ear: the line they hear right now -> the whole subtitle moves so that it starts there
  S.linesNear = function (video, t, n) {
    const st = state.get(video), cl = st && st.track && st.track.cues;
    if (!cl) return [];
    return Array.from(cl, (c) => ({s: c.startTime, e: c.endTime, text: String(c.text || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()})).filter((c) => c.text)
      .sort((a, b) => Math.abs(a.s - t) - Math.abs(b.s - t)).slice(0, n || 7).sort((a, b) => a.s - b.s);
  };
  S.syncPhase = (video) => (state.get(video) || {}).syncPhase || '';
  S.syncNote = (video) => (state.get(video) || {}).syncNote || '';
  // the whole automatic run. o = {asr(from, to, signal) -> [{s, e}] in the video's clock, dur, points (2-3),
  //   len (sample seconds, 60), recheck (ms, 0 = never), t (texts)} -> {stop(), done: Promise<{offset, rate}|null>}
  // cached per video key: a second play applies the stored result at once and samples nothing
  const SYNC_KEY = 'subs_autosync';
  S.autoSync = function (video, o) {
    o = o || {};
    const st = state.get(video);
    if (!st || (typeof o.asr !== 'function' && typeof o.listen !== 'function')) return {stop() {}, near: () => Promise.resolve(null), done: Promise.resolve(null)};
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    let dead = false, timer = null;
    // 11.17.0: with the length of the video: another release of the same title has another clock (its cuts, its intro), and
    // the shift found for the first one was put on it. 'v2|': what the older comparison found is not taken over
    const cacheId = st.key ? 'v2|' + st.key + '|' + (st.sig || st.label || '') + '|' + Math.round(Number(o.dur) || 0) : '';
    // 7.0.2 fix: the viewer's own offset wins - a manual offset (no auto-sync before it) or a nudge away from what
    // auto-sync set is never overwritten by the cached result or the re-check
    const manual = () => (st.autoOff != null ? Math.abs((st.offset || 0) - st.autoOff) >= 0.05 : !!st.offset);
    const say = (sync) => (o.t ? o.t(sync) : 'Auto-sync ' + (sync.offset > 0 ? '+' : '') + sync.offset.toFixed(1) + ' s' + (sync.rate !== 1 ? ' (' + (sync.rate > 1 ? '23.976→25' : '25→23.976') + ')' : ''));
    const apply = (sync) => { if (dead || state.get(video) !== st) return; S.setSync(video, {offset: sync.offset, rate: sync.rate, note: say(sync)}); };
    const phase = (x) => { st.syncPhase = x; if (o.onPhase) { try { o.onPhase(x); } catch (e) { /* the caller's display */ } } };
    // the lines WITHOUT the current sync: the base times -> [{s, e}] | null
    const baseOf = async () => {
      let cl = st.track && st.track.cues;
      // 7.0.2 fix: a blob <track> loads in a later task - wait for it (5 s at most) before reading its cues
      if ((!cl || cl.length < 5) && st.ready) { await st.ready; cl = st.track && st.track.cues; }
      if (!cl || cl.length < 5) return null;
      const rt = st.rate || 1, off = st.offset || 0;
      return st.cues ? st.cues.map((x) => ({s: x.start, e: x.end})) : Array.from(cl, (c) => (c.__tnBase ? {s: c.__tnBase[0], e: c.__tnBase[1]} : {s: (c.startTime - off) / rt, e: (c.endTime - off) / rt}));
    };
    // 11.17.0: where speech is in from..to: found on the device itself (o.listen: no key, no server), else / also the AI's ears
    const hear = async (ears, a, b) => {
      let g = null;
      try { g = await ears(a, b, ctl && ctl.signal); } catch (e) { g = null; }
      return g && g.length ? {a: g.a != null ? g.a : a, b: g.b != null ? g.b : b, segs: g} : null;
    };
    const run = async () => {
      const base = await baseOf();
      if (!base) return null;
      const dur = o.dur || base[base.length - 1].s || 0, len = o.len || 60, n = Math.max(2, Math.min(3, o.points || 3));
      // 11.0.2: a resumed film (o.near) is sampled where the viewer is first, so the sync lands before the next lines
      const pts = [];
      if (o.near > len && dur > len) pts.push(o.near);
      for (let i = 0; pts.length < n; i++) pts.push(dur * (i + 1) / (n + 1));
      pts.push(dur * 0.12, dur * 0.88);                  // only while the first three leave a doubt
      const ears = [o.listen, o.asr].filter((f) => typeof f === 'function');
      let sync = null;
      for (let q = 0; q < ears.length && !dead; q++) {
        const wins = [];
        for (let i = 0; i < pts.length && !dead; i++) {
          if (i >= n && (!wins.length || q > 0)) break;
          const at = Math.max(0, Math.min(Math.max(0, dur - len), pts[i])), w = await hear(ears[q], at, at + len);
          if (w) wins.push(w); else if (i === 1 && !wins.length) break;      // (nothing can be read or decoded here)
          if (!w || dead) continue;
          const m = S.matchSpeech(base, wins, wins.length > 1 ? null : {rates: [st.rate || 1]});
          if (!m || !m.sure) { if (i >= n - 1) sync = null; continue; }
          sync = {offset: m.offset, rate: m.rate};
          if (i < n - 1 && !manual() && (Math.abs(m.offset - (st.offset || 0)) >= 0.15 || m.rate !== (st.rate || 1))) apply(sync);      // on screen at once; the other samples make it exact
          if (i >= n - 1) return sync;
        }
        if (sync) return sync;
      }
      return null;
    };
    const done = (async () => {
      let cached = null;
      try { cached = cacheId ? (TN && TN.get(SYNC_KEY, {}) || {})[cacheId] : null; } catch (e) { cached = null; }
      if (cached && isFinite(cached.offset) && !o.force) {
        if (!manual() || Math.abs((st.offset || 0) - cached.offset) < 0.05) apply(cached);
        phase('done');
        return cached;
      }
      phase('listening');
      const sync = await run();
      if (!dead) phase(sync ? 'done' : 'unsure');
      if (sync && !dead) {
        // a manual offset the viewer set wins: auto-sync only applies over a clean (0) offset
        if (!manual()) apply(sync);
        if (cacheId && TN) { try { const all = TN.get(SYNC_KEY, {}) || {}; all[cacheId] = {offset: sync.offset, rate: sync.rate, at: Date.now()};
          const ks = Object.keys(all); if (ks.length > 100) ks.sort((a, b) => all[a].at - all[b].at).slice(0, ks.length - 100).forEach((k) => delete all[k]); TN.put(SYNC_KEY, all); } catch (e) { /* storage */ } }
      }
      return sync;
    })();
    // periodic re-check (silent): once per recheck ms, through TN.every when the shell has it. 11.18.0: at the viewer's
    // place (near) and not at the first samples again: a release with a part cut out or added in the middle (an advert, a
    // "previously on") is right until there and wrong after it. When the first run stayed in doubt: once more 2 minutes on
    let again = null;
    if (o.recheck) {
      const tick = () => { if (!dead && !manual() && !video.paused && !video.ended) near((Number(video.currentTime) || 0) + 2).then((sy) => { if (sy && !dead) phase('done'); }, () => {}); };
      try { timer = TN && typeof TN.every === 'function' ? TN.every(tick, o.recheck, {whilePlaying: true}) : null; } catch (e) { timer = null; }
      if (!timer) { const id = setInterval(tick, o.recheck); timer = () => clearInterval(id); }
      done.then((sy) => { if (!sy && !dead) again = setTimeout(tick, o.again || 120000); }, () => {});
    }
    // 11.6.0 (owner 17/12): after a big seek the stretch the viewer jumped to is checked at once (one sample there, at
    // the rate already found): a shift of 0.3 s or more from the offset on screen is applied, unless the viewer set it
    // by hand. -> Promise<{offset, rate} | null>
    let nearBusy = false;
    const near = async (pos) => {
      if (dead || nearBusy || manual()) return null;
      nearBusy = true;
      try {
        const base = await baseOf();
        if (dead || !base) return null;
        const rt = st.rate || 1, len = o.len || 60, at = Math.max(0, Number(pos) || 0);
        let m = null;
        for (const ears of [o.listen, o.asr]) {
          if (typeof ears !== 'function' || (m && m.sure)) continue;
          const w = await hear(ears, at, at + len);
          m = w ? S.matchSpeech(base, [w], {rates: [rt]}) : null;
        }
        if (dead || !m || !m.sure || manual() || state.get(video) !== st) return null;
        const sync = {offset: m.offset, rate: rt};
        if (Math.abs(sync.offset - (st.offset || 0)) >= 0.3) apply(sync);
        return sync;
      } finally { nearBusy = false; }
    };
    return {done, near, stop() { dead = true; clearTimeout(again); if (ctl) { try { ctl.abort(); } catch (e) { /* done */ } } if (typeof timer === 'function') timer(); }};
  };

  // ------------------------------------------------------------ appearance (::cue)
  const SIZES = {s: '80%', m: '100%', l: '130%', xl: '160%'};
  const COLORS = {white: '#fff', yellow: '#ffeb3b', cyan: '#7ff'};
  const BGS = {none: 'transparent', half: 'rgba(0,0,0,.55)', full: 'rgba(0,0,0,.9)'};
  S.style = () => ({size: getS('subs_size', 'm'), color: getS('subs_color', 'white'), bg: getS('subs_bg', 'half')});
  // 11.14.11: the same look as CSS values, for a layer that draws the lines itself (nativeplay.js: the app's own player)
  S.cueCss = () => { const s = S.style(); return {size: SIZES[s.size] || '100%', color: COLORS[s.color] || '#fff', bg: BGS[s.bg] || BGS.half}; };
  S.setStyle = function (o) {
    for (const k of ['size', 'color', 'bg']) if (o && o[k]) TN.settings.set('subs_' + k, o[k]);
    applyStyle();
  };
  function applyStyle() {
    if (typeof document === 'undefined') return;
    const s = S.style();
    let el = document.getElementById('subs-style');
    if (!el) { el = document.createElement('style'); el.id = 'subs-style'; document.head.appendChild(el); }
    el.textContent = `video::cue{font-size:${SIZES[s.size] || '100%'};color:${COLORS[s.color] || '#fff'};` +
      `background:${BGS[s.bg] || BGS.half};text-shadow:0 0 4px #000,0 0 2px #000;font-family:system-ui,Arial,sans-serif}` +
      '.subs-panel{position:absolute;inset-block-end:12%;inset-inline-end:12px;z-index:30;max-width:min(440px,92%);max-height:70%;' +
      'overflow:auto;background:rgba(18,20,28,.95);color:#fff;border-radius:12px;padding:12px;box-shadow:0 8px 30px #0008;text-align:start}' +
      '.subs-panel h3{margin:0 0 8px;font-size:1.05rem}.subs-panel .subs-list{display:flex;flex-direction:column;gap:4px;margin:6px 0}' +
      '.subs-panel .subs-list button{text-align:start;white-space:normal;word-break:break-word}' +
      '.subs-panel .subs-list button[aria-pressed="true"]{outline:2px solid var(--accent,#4da3ff)}' +
      '.subs-panel .subs-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:6px 0}' +
      '.subs-panel input[type=range]{flex:1;min-width:140px}.subs-panel input[type=email],.subs-panel input[type=password],.subs-panel input[type=text]{flex:1;min-width:120px}' +
      '.subs-panel .tag{font-size:.75rem;margin-inline-end:6px}' +
      '#subs_settings_box{margin-top:var(--sp-5,24px)}.subs-set{text-align:start}.subs-set h3{margin:0 0 10px}.subs-set h4{margin:16px 0 6px;font-size:.95rem;opacity:.8}' +
      '.subs-set-row{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;min-height:44px;margin:4px 0}' +
      '.subs-set-row.sw{justify-content:flex-start}.subs-set-row.sw input{width:22px;height:22px;flex:none}' +
      '.subs-set select,.subs-set input[type=url],.subs-set input[type=password],.subs-set input[type=email]{min-height:44px;min-width:0;flex:1 1 160px;' +
      'background:var(--panel,#1a1d26);color:var(--text,#fff);border:1px solid var(--muted,#888);border-radius:10px;padding:8px 12px;font:inherit}' +
      '.subs-set-row select{flex:0 1 220px}.subs-set-form{margin:12px 0}.subs-set-form label{display:block;margin-bottom:4px}' +
      '.subs-set-line{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.subs-set-src{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:0 12px}' +
      '.subs-sample{background:#333 linear-gradient(135deg,#345,#222);border-radius:10px;padding:22px 10px;text-align:center;margin:8px 0;overflow:hidden}' +
      '.subs-sample span{padding:2px 8px;text-shadow:0 0 4px #000,0 0 2px #000;font-family:system-ui,Arial,sans-serif;font-size:100%}';
  }

  // ------------------------------------------------------------ auto pick (auto_subtitles in player_menus.py)
  // The order of the build's flow: (1) a track inside the file in the wanted language, (2) the best human subtitle in
  // that language (a file labelled Hebrew whose text is not Hebrew is skipped, the next one is tried), (3) the AI
  // paths (Gemini translation of an English subtitle, the home AI server) when they are set up.
  // opts = {hls, key (remembers the offset per video), embeddedOnly, say(text), list (reuse a finished search)}
  // -> {label, lang, source, embedded?} or null. S.autoOn() is the viewer's switch (browser setting subs_auto).
  S.autoOn = () => getS('subs_auto', true) !== false;
  S.pickAuto = function (list, lang) {
    const human = list.filter((x) => x.lang === lang && !x.bad && x.source !== 'subs_ai' && x.source !== 'subsrv');
    const ai = list.filter((x) => x.source === 'subs_ai').concat(list.filter((x) => x.source === 'subsrv'));
    return human.slice(0, 4).concat(ai);
  };
  S.auto = async function (video, q, opts) {
    opts = opts || {};
    q = Object.assign({}, q);
    const lang = q.lang || prefLang();
    q.lang = lang;
    const say = opts.say || (() => {});
    // 11.6.0: opts.skipEmbedded - the player found the file's own track empty (no line in 2 minutes): not taken again
    const emb = opts.skipEmbedded ? null : S.embedded(video, opts.hls).find((x) => x.lang === lang && !x.forced);   // 24/12: never a forced track
    if (emb) { emb.select(); return {label: emb.label, lang, source: 'embedded', embedded: true}; }
    if (opts.embeddedOnly) return null;
    const list = opts.list || await S.find(q);
    const T = await srt();
    for (const cand of S.pickAuto(list, lang)) {
      if (opts.alive && !opts.alive()) return null;       // the viewer chose something meanwhile: no next candidate
      try {
        if (cand.live && cand.srcVtt) {             // 6.7: AI translation in real time (Gemini or Claude)
          say(t('subs_ai_run', 0));
          const src = await cand.srcVtt();
          if (opts.alive && !opts.alive()) return null;
          const run = await S.live(video, src, cand.lang, {key: opts.key, label: cand.label, say, ref: cand});
          if (!(await run.first)) continue;               // nothing was put on screen
          return cand;
        }
        if (cand.source === 'subsrv') subsrv.onProgress = (p) => say(t('subs_srv_wait', p));
        let vtt = await cand.fetchVtt();
        const parsed = T.parse(vtt);
        const sc = T.scriptOf(parsed);
        if (sc && sc !== lang && cand.lang === lang && LANG3[lang]) continue;        // labelled wrong: not this one
        // 11.6.0 (owner 17/12): a subtitle in the viewer's language is checked before it is shown: broken encoding, mostly
        // untranslated lines, times out of order or a file covering too little of the video -> the next candidate; the
        // fixes that need no translator (reversed punctuation, a cue running into the next, one left on screen far too
        // long) are made here; the weak lines are improved after it is on screen (S.improve, called by the player)
        if (T.audit && cand.lang === lang && cand.source !== 'subsrv') {
          const au = T.audit(parsed, {lang, dur: opts.dur});
          if (!au.ok) continue;
          if (au.bad.some((b) => b.why === 'rev' || b.why === 'overlap' || b.why === 'long')) vtt = T.toVtt(T.fixLocal(parsed, au));
        }
        if (opts.alive && !opts.alive()) return null;
        S.attach(video, vtt, {label: cand.label, lang: cand.lang, key: opts.key, source: cand.source, ref: cand, ai: cand.source === 'subsrv'});
        // 11.6.0: translation memory - a human subtitle that passed the check above teaches the store (aligned by time with
        // a free English subtitle of the list, in the background 20 s later; once per title; nothing when it is off)
        if (G.TNTMem && G.TNTMem.harvestFrom && T.audit && cand.lang === lang && cand.source !== 'subsrv') {
          try { G.TNTMem.harvestFrom({cues: parsed, lang, list, titleId: opts.key, dur: opts.dur}); } catch (e) { /* never in the way */ }
        }
        return cand;
      } catch (e) { /* the next candidate */ }
    }
    return null;
  };

  // 11.6.0 (owner 17/12): one fast, cheap pass over the subtitle on screen in the viewer's language: reversed lines are
  // turned back here, and only the weak lines (left untranslated / English words left in a translation) go to the
  // translator in batches of 40 - the viewer's own AI key when there is one (the draft role: Flash-Lite / Haiku),
  // else the free translators (freetr.js). The text of the cues changes in place; their times (and the offset / auto-sync
  // on them) stay. o = {lang, signal, max (lines, 200), track (a built-in track when nothing was attached here)}
  // -> Promise<{fixed, weak, rev} | null>
  S.improve = async function (video, o) {
    o = o || {};
    const lang = String(o.lang || prefLang()).toLowerCase().slice(0, 2).replace('iw', 'he');
    const st0 = state.get(video) || null;
    const track = o.track || (st0 && !st0.ai && !st0.grow ? st0.track : null);
    if (!track) return null;
    const st = st0 && st0.track === track ? st0 : null;          // (a built-in track: no attached state of ours)
    if (st && st.ready) await st.ready;
    const live = () => !(o.signal && o.signal.aborted) && (st ? state.get(video) === st : true);
    const T = await srt();
    const cl = Array.from(track.cues || []);
    if (cl.length < 5 || !live() || !T.audit) return null;
    const au = T.audit(cl.map((c) => ({start: c.startTime, end: c.endTime, text: String(c.text || '')})), {lang});
    let fixed = 0, rev = 0;
    const loc = T.fixLocal(cl.map((c) => ({start: c.startTime, end: c.endTime, text: String(c.text || '')})), {bad: au.bad.filter((b) => b.why === 'rev')});
    for (const b of au.bad) if (b.why === 'rev' && loc[b.i].text !== cl[b.i].text) { try { cl[b.i].text = loc[b.i].text; rev++; } catch (e) { /* read-only cue */ } }
    const weak = au.bad.filter((b) => b.why === 'en' || b.why === 'mixed').slice(0, o.max || 200);
    const A = AI(), FT = G.TNFreeTr || null;
    const script = lang === 'he' ? /[\u05d0-\u05ea]/ : null;
    for (let k = 0; k < weak.length && live(); k += 40) {
      const part = weak.slice(k, k + 40), src = part.map((b) => String(cl[b.i].text || ''));
      let out = null;
      try {
        if (A && typeof A.translateRole === 'function' && A.keys && A.keys().any) out = (await A.translateRole(src, lang, 'draft', {signal: o.signal, src: 'en'})).lines;
        else if (FT && typeof FT.translateLines === 'function') out = (await FT.translateLines(src, lang, {src: 'en', signal: o.signal})).lines;
      } catch (e) { out = null; }
      if (!out || !live()) break;
      part.forEach((b, j) => {
        const x = out[j] == null ? '' : String(out[j]).trim();
        if (x && x !== src[j].trim() && (!script || script.test(x))) { try { cl[b.i].text = x; fixed++; } catch (e) { /* read-only cue */ } }
      });
    }
    return {fixed, weak: weak.length, rev};
  };

  // ------------------------------------------------------------ the in-player panel
  S.menu = async function (video, q, opts) {
    opts = opts || {};
    const host = opts.container || video.parentElement || document.body;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    let panel = host.querySelector(':scope > .subs-panel');
    if (panel) { if (panel._tnClose) panel._tnClose(); else panel.remove(); return null; }        // the same button toggles it (11.8.0: through close(): its Escape / Back listener stayed on the document and swallowed every later Back)
    applyStyle();
    panel = document.createElement('div');
    panel.className = 'subs-panel';
    panel.setAttribute('role', 'dialog');
    panel.dir = TN.rtl() ? 'rtl' : 'ltr';
    host.appendChild(panel);
    const close = () => { panel.remove(); document.removeEventListener('keydown', onKey, true); if (opts.onClose) opts.onClose(); };
    panel._tnClose = close;                             // 11.8.0
    const onKey = (e) => {
      // 11.8.0: the panel went with its host (the player closed): let go of the key without swallowing it
      if (!panel.isConnected) { document.removeEventListener('keydown', onKey, true); return; }
      if (e.key === 'Escape' || e.key === 'Backspace' && !/INPUT/.test(e.target.tagName)) { e.preventDefault(); e.stopPropagation(); close(); }
    };
    document.addEventListener('keydown', onKey, true);

    const head = document.createElement('div');
    head.className = 'subs-row';
    head.innerHTML = `<h3 style="flex:1">${TN.esc(t('subs_title'))}</h3>`;
    head.append(TN.button('btn ghost', t('subs_close'), close));
    const msg = document.createElement('p'); msg.className = 'hint'; msg.textContent = t('subs_loading');
    const list = document.createElement('div'); list.className = 'subs-list';
    panel.append(head, msg, list, offsetRow(video), styleRow(), accountRow(() => { close(); S.menu(video, q, opts); }));

    const errors = {};
    let found = [];
    try { found = await S.find(q, {errors}); } catch (e) { errors.all = errMsg(e); }
    if (!panel.isConnected) return panel;
    const cur = S.current(video);
    const off = TN.button('btn ghost', t('subs_off'), () => { S.detach(video); mark(off); });
    off.setAttribute('aria-pressed', String(!cur));
    list.append(off);
    const mark = (b) => list.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    for (const s of found.slice(0, 40)) {
      const b = TN.button('btn ghost', '', async () => {
        msg.textContent = s.source === 'subs_ai' ? t('subs_ai_run', 0) : t('subs_loading');
        // 6.6: the shared progress display; a true percent only from the AI run's own progress
        const pg = TN.progress ? TN.progress.open({title: t('subs_loading'), host: panel}) : null;
        subsAi.onProgress = (p) => { if (s.source === 'subs_ai') { msg.textContent = t('subs_ai_run', p); if (pg) pg.set(+p || 0, 100); } };
        try {
          if (s.live && s.srcVtt) {                  // 6.7: real time - the track fills from the playback position
            const run = await S.live(video, await s.srcVtt(), s.lang, {label: s.label, ref: s, say: (x) => { msg.textContent = x; }});
            const ok = await run.first;
            if (!ok) throw new Error(msg.textContent || 'AI');
          } else S.attach(video, await s.fetchVtt(), {label: s.label, lang: s.lang, ref: s});
          msg.textContent = t('subs_loaded', s.label);
          mark(b);
          if (pg) pg.done(true);
        } catch (e) { msg.textContent = t('subs_failed', errMsg(e)); if (pg) pg.fail(t('subs_failed', errMsg(e))); }
      });
      b.innerHTML = `<span class="tag">${TN.esc(s.lang || '?')}</span><span class="tag">${TN.esc(SOURCES[s.source] ? SOURCES[s.source].label : t('subs_ai'))}</span><span dir="auto">${TN.esc(s.label)}</span>`;
      if (cur && (cur.ref ? cur.ref === s : cur.label === s.label)) b.setAttribute('aria-pressed', 'true');
      list.append(b);
    }
    const errs = Object.entries(errors).map(([n, m]) => `${SOURCES[n] ? SOURCES[n].label : n}: ${m}`);
    msg.textContent = (found.length ? '' : t('subs_none')) + (errs.length ? ' ' + errs.join(' · ') : '');
    const first = list.querySelector('button[aria-pressed="true"]') || list.querySelector('button');
    if (first) first.focus();
    return panel;
  };
  function offsetRow(video) {
    const row = document.createElement('div'); row.className = 'subs-row';
    const lab = document.createElement('label');
    const r = document.createElement('input');
    r.type = 'range'; r.min = '-30'; r.max = '30'; r.step = '0.1'; r.value = String(S.offset(video));
    lab.textContent = t('subs_offset', S.offset(video).toFixed(1));
    r.setAttribute('aria-label', t('subs_offset', ''));
    const set = (v) => { const o = S.setOffset(video, v); r.value = String(o); lab.textContent = t('subs_offset', o.toFixed(1)); };
    r.oninput = () => set(Number(r.value));
    const minus = TN.button('btn ghost', '−0.5', () => set(S.offset(video) - 0.5));
    const plus = TN.button('btn ghost', '+0.5', () => set(S.offset(video) + 0.5));
    const reset = TN.button('btn ghost', t('subs_reset'), () => set(0));
    row.append(lab, minus, r, plus, reset);
    return row;
  }
  function styleRow() {
    const row = document.createElement('div'); row.className = 'subs-row';
    const sel = (key, label, opts) => {
      const s = document.createElement('select');
      s.setAttribute('aria-label', label);
      for (const o of Object.keys(opts)) { const op = document.createElement('option'); op.value = o; op.textContent = optName(key, o); s.append(op); }
      s.value = S.style()[key];
      s.onchange = () => S.setStyle({[key]: s.value});
      const l = document.createElement('label'); l.textContent = label + ' '; l.append(s);
      return l;
    };
    row.append(sel('size', t('subs_size'), SIZES), sel('color', t('subs_color'), COLORS), sel('bg', t('subs_bg'), BGS));
    return row;
  }
  function accountRow(reopen) {
    const box = document.createElement('details');
    const sum = document.createElement('summary');
    sum.textContent = S.ktuvitLogged() ? t('subs_logged') : t('subs_ktuvit_login');
    box.append(sum);
    const helper = !!(TN.settings.helper && TN.settings.helper());
    if (S.ktuvitLogged()) {
      box.append(TN.button('btn ghost', t('subs_logout'), () => { S.ktuvitLogout(); reopen(); }));
    } else if (!helper) {
      const p = document.createElement('p'); p.className = 'hint'; p.textContent = t('subs_need_helper'); box.append(p);
    } else {
      const f = document.createElement('form'); f.className = 'subs-row';
      f.innerHTML = `<input type="email" autocomplete="username" required placeholder="${TN.esc(t('subs_email'))}" dir="ltr">` +
        `<input type="password" autocomplete="current-password" required placeholder="${TN.esc(t('subs_password'))}" dir="ltr">` +
        `<button class="btn" type="submit">${TN.esc(t('subs_login'))}</button><span class="hint" role="status"></span>`;
      f.onsubmit = async (e) => {
        e.preventDefault();
        const [em, pw] = f.querySelectorAll('input');
        const st = f.querySelector('[role=status]');
        st.textContent = '…';
        try { await S.ktuvitLogin(em.value, pw.value); pw.value = ''; reopen(); } catch (err) { pw.value = ''; st.textContent = errMsg(err); }
      };
      box.append(f);
    }
    // the owner's AI subtitle server (this browser): https only, the PC server has to be published over https
    {
      const f = document.createElement('form'); f.className = 'subs-row';
      f.innerHTML = `<input type="url" inputmode="url" autocomplete="off" placeholder="${TN.esc(t('subs_srv'))} - https://" dir="ltr">` +
        `<button class="btn ghost" type="submit">${TN.esc(t('subs_save'))}</button><p class="hint">${TN.esc(t('subs_srv_hint'))}</p>` +
        `<span class="hint" role="status"></span>`;
      f.querySelector('input').value = getS('subs_server_url', '');
      f.onsubmit = (e) => {
        e.preventDefault();
        const v = f.querySelector('input').value.trim();
        if (v && !/^https:\/\/[^\s/?#@]+/i.test(v)) { f.querySelector('[role=status]').textContent = t('subs_srv_bad'); return; }
        TN.settings.set('subs_server_url', v.replace(/\/+$/, '')); reopen();
      };
      box.append(f);
    }
    // OpenSubtitles key (this browser), when the account has none synced
    if (!synced().os_key && !synced().opensubs_key) {
      const f = document.createElement('form'); f.className = 'subs-row';
      f.innerHTML = `<input type="password" autocomplete="off" placeholder="${TN.esc(t('subs_os_key'))}" dir="ltr">` +
        `<button class="btn ghost" type="submit">${TN.esc(t('subs_save'))}</button>`;
      f.querySelector('input').value = getS('subs_os_key', '');
      f.onsubmit = (e) => { e.preventDefault(); TN.settings.set('subs_os_key', f.querySelector('input').value.trim()); reopen(); };
      box.append(f);
    }
    return box;
  }

  // ------------------------------------------------------------ settings UI (Settings / Services pages, the player)
  const optName = (key, o) => t({size: 'subs_sz_', color: 'subs_c_', bg: 'subs_bg_'}[key] + o);
  S.styleOptions = () => ({size: Object.keys(SIZES).map((k) => [k, optName('size', k)]), color: Object.keys(COLORS).map((k) => [k, optName('color', k)]),
    bg: Object.keys(BGS).map((k) => [k, optName('bg', k)])});
  S.cssOf = (st) => { st = st || S.style(); return {fontSize: SIZES[st.size] || '100%', color: COLORS[st.color] || '#fff', background: BGS[st.bg] || BGS.half}; };
  // draws the whole subtitle settings block into el: automatic on/off, language, appearance with a live sample,
  // the sources' switches, the OpenSubtitles key, the home AI server address, the Ktuvit login.
  // opts.compact = true leaves out the heading (inside the player's panel).
  S.settingsPanel = function (el, opts) {
    if (!el || !TN) return;
    opts = opts || {};
    applyStyle();
    const esc = TN.esc;
    const draw = () => {
      const st = S.style(), css = S.cssOf(st), so = S.styleOptions();
      const sel = (id, label, list, cur) => `<label class="subs-set-row"><span>${esc(label)}</span><select id="${id}">` +
        list.map(([v, n]) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(n)}</option>`).join('') + '</select></label>';
      const helper = !!(TN.settings.helper && TN.settings.helper());
      const syncedOs = !!(synced().os_key || synced().opensubs_key);
      el.innerHTML = `<div class="subs-set">${opts.compact ? '' : `<h3>${esc(t('subs_settings'))}</h3>`}` +
        `<label class="subs-set-row sw"><input type="checkbox" id="subs_s_auto"${S.autoOn() ? ' checked' : ''}><span>${esc(t('subs_auto'))}</span></label>` +
        sel('subs_s_lang', t('subs_lang'), [['', t('subs_lang_app')], ['he', 'עברית'], ['en', 'English'], ['ru', 'Русский']], getS('subs_lang', '')) +
        `<h4>${esc(t('subs_look'))}</h4>` + sel('subs_s_size', t('subs_size'), so.size, st.size) + sel('subs_s_color', t('subs_color'), so.color, st.color) +
        sel('subs_s_bg', t('subs_bg'), so.bg, st.bg) +
        `<div class="subs-sample" aria-hidden="true"><span style="font-size:${css.fontSize};color:${css.color};background:${css.background}">${esc(t('subs_preview'))}</span></div>` +
        `<h4>${esc(t('subs_src_on'))}</h4><div class="subs-set-src">` +
        ['wizdom', 'ktuvit', 'opensubs', 'yify', 'subsrv', 'subs_ai'].map((n) => `<label class="subs-set-row sw"><input type="checkbox" data-src="${n}"${TN.providerOn(n) ? ' checked' : ''}>` +
          `<span>${esc(n === 'subs_ai' ? t('subs_ai') : SOURCES[n].label)}${n === 'subsrv' ? ' · ' + esc(t('subs_srv')) : ''}</span></label>`).join('') + '</div>' +
        `<h4>${esc(t('subs_keys'))}</h4>` +
        `<form class="subs-set-form" id="subs_s_os"><label for="subs_s_osk">${esc(t('subs_os_key'))}</label><div class="subs-set-line">` +
        `<input id="subs_s_osk" type="password" autocomplete="off" spellcheck="false" dir="ltr" placeholder="${getS('subs_os_key', '') ? '••••••••' : ''}">` +
        `<button class="btn" type="submit">${esc(t('subs_save'))}</button>` +
        (getS('subs_os_key', '') ? `<button class="btn ghost" type="button" id="subs_s_osx">${esc(t('subs_clear'))}</button>` : '') + '</div>' +
        `<p class="hint">${esc(t('subs_os_hint'))}${syncedOs ? ' ' + esc(t('subs_synced_key')) : ''}</p><p class="hint" role="status"></p></form>` +
        `<form class="subs-set-form" id="subs_s_srv"><label for="subs_s_srvu">${esc(t('subs_srv'))}</label><div class="subs-set-line">` +
        `<input id="subs_s_srvu" type="url" inputmode="url" autocomplete="off" spellcheck="false" dir="ltr" placeholder="https://" value="${esc(getS('subs_server_url', '') || '')}">` +
        `<button class="btn" type="submit">${esc(t('subs_save'))}</button><button class="btn ghost" type="button" id="subs_s_srvt">${esc(t('subs_srv_test'))}</button></div>` +
        `<p class="hint">${esc(t('subs_srv_hint'))}</p><p class="hint" role="status"></p></form>` +
        `<div class="subs-set-form" id="subs_s_kt"><b>${esc(S.ktuvitLogged() ? t('subs_logged') : t('subs_ktuvit_login'))}</b></div></div>`;
      const $ = (id) => el.querySelector('#' + id);
      $('subs_s_auto').onchange = (e) => TN.settings.set('subs_auto', !!e.target.checked);
      $('subs_s_lang').onchange = (e) => TN.settings.set('subs_lang', e.target.value);
      for (const k of ['size', 'color', 'bg']) $('subs_s_' + k).onchange = (e) => { S.setStyle({[k]: e.target.value}); const c = S.cssOf(), sp = el.querySelector('.subs-sample span'); if (sp) { sp.style.fontSize = c.fontSize; sp.style.color = c.color; sp.style.background = c.background; } };
      el.querySelectorAll('input[data-src]').forEach((cb) => { cb.onchange = () => { if (TN.setProviderOn) TN.setProviderOn(cb.dataset.src, !!cb.checked); }; });
      const osf = $('subs_s_os');
      osf.onsubmit = (e) => {
        e.preventDefault();
        const v = $('subs_s_osk').value.trim();
        if (!v) return;
        TN.settings.set('subs_os_key', v);
        $('subs_s_osk').value = '';
        draw();
        const s2 = el.querySelector('#subs_s_os [role=status]'); if (s2) s2.textContent = t('subs_saved');
      };
      if ($('subs_s_osx')) $('subs_s_osx').onclick = () => { TN.settings.set('subs_os_key', ''); draw(); };
      const srvf = $('subs_s_srv'), srvSay = (x) => { srvf.querySelector('[role=status]').textContent = x; };
      const srvVal = () => $('subs_s_srvu').value.trim().replace(/\/+$/, '');
      srvf.onsubmit = (e) => {
        e.preventDefault();
        const v = srvVal();
        if (v && !/^https:\/\/[^\s/?#@]+/i.test(v)) { srvSay(t('subs_srv_bad')); return; }
        TN.settings.set('subs_server_url', v);
        srvSay(t('subs_saved'));
      };
      $('subs_s_srvt').onclick = async () => {
        const v = srvVal();
        if (!/^https:\/\/[^\s/?#@]+/i.test(v)) { srvSay(t('subs_srv_bad')); return; }
        srvSay('…');
        try {
          const r = await S._fetch(v + '/health', {via: 'direct', timeout: 8000});
          srvSay(r.ok ? t('subs_srv_ok') : t('subs_srv_fail') + ' (' + r.status + ')');
        } catch (e) { srvSay(t('subs_srv_fail')); }
      };
      const kt = $('subs_s_kt');
      if (S.ktuvitLogged()) kt.append(' ', TN.button('btn ghost', t('subs_logout'), () => { S.ktuvitLogout(); draw(); }));
      else if (!helper) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = t('subs_need_helper'); kt.append(p); }
      else {
        const f = document.createElement('form'); f.className = 'subs-set-line';
        f.innerHTML = `<input type="email" autocomplete="username" required placeholder="${esc(t('subs_email'))}" aria-label="${esc(t('subs_email'))}" dir="ltr">` +
          `<input type="password" autocomplete="current-password" required placeholder="${esc(t('subs_password'))}" aria-label="${esc(t('subs_password'))}" dir="ltr">` +
          `<button class="btn" type="submit">${esc(t('subs_login'))}</button><span class="hint" role="status"></span>`;
        f.onsubmit = async (e) => {
          e.preventDefault();
          const ins = f.querySelectorAll('input'), stt = f.querySelector('[role=status]');
          stt.textContent = '…';
          try { await S.ktuvitLogin(ins[0].value, ins[1].value); ins[1].value = ''; draw(); } catch (err) { ins[1].value = ''; stt.textContent = errMsg(err); }
        };
        kt.append(f);
      }
    };
    draw();
  };
  S.servicesPanel = S.settingsPanel;
  // The Settings page gets the block by itself when this file is loaded (and at once when the shell offers
  // TN.addSettingsPanel); another page can call (await TN.provider('subs')).settingsPanel(el).
  function hookSettings() {
    if (!TN || typeof document === 'undefined') return;
    if (typeof TN.addSettingsPanel === 'function') { try { TN.addSettingsPanel('subs', {title: t('subs_settings'), render: (el) => S.settingsPanel(el, {compact: true})}); return; } catch (e) { /* the route hook below */ } }
    // 6.5.1: on the Watching tab only (it used to be appended under every Settings tab - also under the Delete rows of
    // Data), inside the list column
    const put = (ctx) => {
      if (!ctx || ctx.key !== 'settings' || ctx.arg !== 'playback') return;
      setTimeout(() => {
        const view = TN.view && TN.view();
        const h = TN.here && TN.here();           // (asked again: the viewer may have switched tabs within these 60 ms)
        if (!view || (h && (h.key !== 'settings' || h.arg !== 'playback')) || view.querySelector('#subs_settings_box')) return;
        const box = document.createElement('section');
        box.className = 'panel'; box.id = 'subs_settings_box';
        (view.querySelector('.setgroup') || view).append(box);
        S.settingsPanel(box);
      }, 60);
    };
    if (TN.on) TN.on('route', put);
    try { if (TN.here) put(TN.here()); } catch (e) { /* no router yet */ }
  }

  // ------------------------------------------------------------ register
  S._internal = {AI, parseYify, parseKtuvitRows, ktIv, ktEncode, imdbOf, toVttText, SOURCES, subsAi, subsrv, srvUrl};
  G.TNSubs = S;
  if (typeof module !== 'undefined' && module.exports) module.exports = S;
  if (TN && TN.registerProvider) {
    TN.registerProvider('wizdom', wizdom);
    TN.registerProvider('opensubs', opensubs);
    TN.registerProvider('osfree', osfree);
    TN.registerProvider('yify', yify);
    TN.registerProvider('ktuvit', ktuvit);
    TN.registerProvider('subsrv', subsrv);
    TN.registerProvider('subs_ai', subsAi);
    S.kinds = ['service']; S.label = 'Subtitles';
    TN.registerProvider('subs', S);            // the object itself, so S._fetch overrides (tests) reach the providers
    hookSettings();
  }
})(typeof self !== 'undefined' ? self : globalThis);
