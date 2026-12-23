'use strict';
// WP-7 (plan rows 18-20): Live TV. Replaces the built-in #/live page.
//   #/live                  the start list (setting 'live', default the build's Israeli table 'tn')
//   #/live/<list>           tn | il | he | ru | en | movies | kids | docs | news | music (the build's nine iptv-org lists)
//   #/live/own:<n>          one of the viewer's own playlists (Live TV > Sources)
//   #/live/c:<CC>           one country (iptv-org countries/<cc>.m3u)       #/live/countries   the world by country
//   #/live/<list>/g:<Group> one group of a list (Israel, News, Movies, ... like the build's iptv.classify)
//   #/live/favs             favourite channels        #/live/guide   the programme guide grid
//   #/live/sources          playlists, guide addresses, stream check (the build's "IPTV sources")
// The channel sheet (open) is the build's livefail.live in a browser: every source of a channel is tried in order -
// the broadcaster's https streams, the streams the free playlists carry for it, the official YouTube live broadcast
// (YouTube's own embedded player), Keshet's channels with a ticket from Keshet's own public ticket service (what the
// player on mako.co.il asks for), an https copy of an http stream, and the helper Worker for streams the browser
// may not read (no CORS) - with the state on the screen, and a clear reason plus real ways out (official site,
// another player, Kodi) when nothing plays. Unlicensed restream servers and paid Israeli channels are dropped from
// the free lists exactly as the build drops them (livefail.is_restream / is_paid_il).
// Provider 'iptv' (search) finds channels by name; open(channel) is the sheet for the other modules.
(function (TN) {
  TN.i18n.add({
    he: {iptv_why_http2: 'הערוץ משדר ב-http בלבד. הוא מתנגן באפליקציית Android או ב-Kodi.', iptv_why_ts: 'זה שידור MPEG-TS גולמי, והדפדפן הזה לא מצליח לנגן אותו. הוא מתנגן ב-Kodi.', iptv_why_dash: 'זה שידור DASH, והנגן המובנה לא הצליח לנגן אותו. נסו ב-Kodi.', iptv_why_drm: 'הערוץ מוצפן (DRM). הוא מתנגן רק ב-Kodi.', iptv_why_proto: 'כתובת מסוג %s מתנגנת רק ב-Kodi.', iptv_why_ticket: 'שירות השידור של קשת לא נתן כרגע אישור צפייה. נסו שוב בעוד דקה, או צפו באתר הרשמי.', iptv_src_kept: 'נשמרו %s ערוצים מתוך %s (אין מקום בדפדפן הזה).', iptv_src_full: 'אפשר לשמור עד %s רשימות. מחקו אחת ונסו שוב.', iptv_src_cut: 'הרשימה גדולה מאוד: נקראו %s הערוצים הראשונים.', iptv_src_big: 'הקובץ גדול מדי (עד %s MB).', iptv_src_ms: 'מנוהל ב"מקורות שלי"', iptv_src_portal: 'פורטל MAC (Stalker / MAG) לא נתמך. בקשו מהספק קישור M3U או פרטי Xtream.', grp_VOD: 'סרטים וסדרות',
         iptv_l_tn: 'ערוצי ישראל', iptv_l_il: 'ישראל (iptv-org)', iptv_l_he: 'עברית', iptv_l_ru: 'רוסית', iptv_l_en: 'אנגלית', iptv_l_movies: 'סרטים', iptv_l_kids: 'ילדים', iptv_l_docs: 'תעודה', iptv_l_news: 'חדשות', iptv_l_music: 'מוזיקה',
         iptv_countries: 'לפי מדינה', iptv_world: 'העולם לפי מדינה', iptv_all: 'הכול', iptv_check: 'בדיקת ערוצים',
         iptv_checking: 'בודק %s מתוך %s…', iptv_checked: '%s ערוצים לא עונים סומנו', iptv_dead: 'לא עונה',
         iptv_http: '%s ערוצים משדרים בכתובת http. דף מאובטח מנגן אותם רק דרך עותק https או שרת העזר; הם מסומנים ומופיעים בסוף.',
         iptv_filter: 'סינון לפי שם', iptv_guide: 'לוח שידורים', iptv_label: 'ערוצים חיים',
         iptv_favs: 'מועדפים', iptv_favs_none: 'אין עדיין ערוצים מועדפים. פתחו ערוץ ולחצו "הוסף למועדפים".', iptv_sources: 'מקורות',
         iptv_try: 'מתחבר… מקור %s מתוך %s', iptv_try_helper: 'מנסה דרך שרת העזר… מקור %s מתוך %s', iptv_playing: 'מנגן · מקור %s מתוך %s',
         iptv_next_src: 'מקור אחר', iptv_retry: 'נסו שוב', iptv_prev: 'הערוץ הקודם', iptv_next: 'הערוץ הבא',
         iptv_fail: '%s אינו זמין כרגע מאף מקור - נסו שוב בעוד כמה דקות.', iptv_fail_n: 'נוסו %s מקורות.',
         iptv_why_http: 'המקור משדר ב-http בלבד, ודף מאובטח לא יכול לנגן אותו ישירות.',
         iptv_why_cors: 'ייתכן שהשרת של הערוץ לא מאפשר ניגון מתוך דפדפן (CORS) או שהשידור מוגבל לישראל.',
         iptv_why_helper: 'אפשר להגדיר שרת עזר (שירותים וחיבורים) כדי לנגן מקורות כאלה.',
         iptv_why_refused: 'שרת העזר לא מורשה לגשת לכתובת הזאת. הוסיפו את שם השרת של הערוץ ל-ALLOW_HOSTS של שרת העזר.',
         iptv_why_idan: 'הערוץ הזה משודר רק דרך הנגן הרשמי של הגוף המשדר. אפשר לצפות בו באתר הרשמי או באפליקציית BN Stream ב-Kodi.',
         iptv_why_yt: 'השידור החי מגיע מערוץ היוטיוב הרשמי.',
         iptv_site: 'צפייה באתר הרשמי', iptv_site_info: 'משודר גם באתר הרשמי: %s', iptv_copy_site: 'העתקת כתובת האתר', iptv_yt_ads: 'צפייה ב-YouTube (עם פרסומות)', iptv_yt_noadfree: 'לא הצלחנו לנגן את השידור החי של YouTube ללא פרסומות. אפשר לצפות בו בנגן של YouTube, עם פרסומות.', iptv_yt_info: 'השידור החי נמצא ב-YouTube: %s', iptv_vlc: 'פתיחה ב-VLC', iptv_copy: 'העתקת הכתובת', iptv_copied: 'הכתובת הועתקה', iptv_kodi: 'BN Stream ל-Kodi',
         iptv_b_site: 'אתר', iptv_b_yt: 'YouTube', iptv_b_http: 'http',
         iptv_src_free: 'רשימות חינמיות', iptv_src_own: 'הרשימות שלי', iptv_src_name: 'שם הרשימה', iptv_src_url: 'כתובת M3U (https)',
         iptv_src_add: 'הוספה', iptv_src_file: 'או קובץ M3U מהמכשיר', iptv_src_del: 'מחיקה', iptv_src_none: 'אין עדיין רשימות משלך.',
         iptv_src_bad: 'צריך שם וכתובת https, או קובץ.', iptv_src_fail: 'הרשימה לא נקראה: %s', iptv_src_ok: 'נוספו %s ערוצים.',
         iptv_src_empty: 'לא נמצאו ערוצים ברשימה.', iptv_src_cors: 'האתר לא מאפשר קריאה מדפדפן. העלו את הקובץ מהמכשיר או הגדירו שרת עזר.',
         iptv_x_server: 'שרת (https://host:port)', iptv_x_user: 'שם משתמש', iptv_x_pass: 'סיסמה', iptv_x_http: 'השרת הזה ב-http: הדפדפן והאפליקציות קוראים רק https. ב-Kodi הוא עובד (עריכת מקורות ← טלוויזיה לייב).', iptv_x_ok: 'נוסף, עם לוח השידורים שלו.', iptv_src_epg: 'כתובות לוח שידורים (XMLTV)', iptv_src_epg_url: 'כתובת XMLTV (https, אפשר .gz)', iptv_src_epg_file: 'או קובץ XMLTV מהמכשיר (לביקור הזה)',
         iptv_src_check: 'בדיקת ערוצים', iptv_src_check_txt: 'תוצאות הבדיקה נשמרות יום אחד בדפדפן הזה. ערוץ שלא ענה מוצג בסוף הרשימה.',
         iptv_src_clear: 'איפוס תוצאות הבדיקה', iptv_src_cleared: 'אופס.', iptv_src_on: 'מוצג', iptv_src_off: 'מוסתר',
         iptv_src_note: 'הרשימות והכתובות נשמרות בדפדפן הזה בלבד.', iptv_load_fail: 'הרשימה לא נטענה. בדקו את החיבור ונסו שוב.',
         grp_Israel: 'ישראל', grp_News: 'חדשות', grp_Movies: 'סרטים', grp_Series: 'סדרות', grp_Kids: 'ילדים', grp_Sport: 'ספורט',
         grp_Documentary: 'תעודה', grp_Music: 'מוזיקה', grp_Russian: 'רוסית', grp_Other: 'אחר', grp_Mine: 'הרשימה שלי'},
    en: {iptv_why_http2: 'This channel broadcasts over http only. Use the Android app or Kodi.', iptv_why_ts: 'This is a raw MPEG-TS broadcast and this browser cannot play it. It plays in Kodi.', iptv_why_dash: 'This is a DASH broadcast and the built-in player could not play it. Try Kodi.', iptv_why_drm: 'This channel is encrypted (DRM). It plays only in Kodi.', iptv_why_proto: 'A %s address plays only in Kodi.', iptv_why_ticket: 'Keshet\'s service gave no viewing ticket right now. Try again in a minute, or watch on the official site.', iptv_src_kept: '%s of %s channels were kept (no room in this browser).', iptv_src_full: 'Up to %s lists can be kept. Delete one and try again.', iptv_src_cut: 'The list is very large: its first %s channels were read.', iptv_src_big: 'The file is too large (up to %s MB).', iptv_src_ms: 'Managed in My sources', iptv_src_portal: 'MAC portals (Stalker / MAG) are not supported. Ask the provider for an M3U link or Xtream details.', grp_VOD: 'Films and series',
         iptv_l_tn: 'Israeli channels', iptv_l_il: 'Israel (iptv-org)', iptv_l_he: 'Hebrew', iptv_l_ru: 'Russian', iptv_l_en: 'English', iptv_l_movies: 'Movies', iptv_l_kids: 'Kids', iptv_l_docs: 'Documentary', iptv_l_news: 'News', iptv_l_music: 'Music',
         iptv_countries: 'By country', iptv_world: 'The world by country', iptv_all: 'All', iptv_check: 'Check streams',
         iptv_checking: 'Checking %s of %s…', iptv_checked: '%s streams that do not answer were marked', iptv_dead: 'No answer',
         iptv_http: '%s channels broadcast over http. A secure page plays them only through an https copy or the helper server; they are marked and listed last.',
         iptv_filter: 'Filter by name', iptv_guide: 'TV guide', iptv_label: 'Live channels',
         iptv_favs: 'Favourites', iptv_favs_none: 'No favourite channels yet. Open a channel and press "Add to favourites".', iptv_sources: 'Sources',
         iptv_try: 'Connecting… source %s of %s', iptv_try_helper: 'Trying through the helper server… source %s of %s', iptv_playing: 'Playing · source %s of %s',
         iptv_next_src: 'Another source', iptv_retry: 'Try again', iptv_prev: 'Previous channel', iptv_next: 'Next channel',
         iptv_fail: '%s is not available from any source right now - try again in a few minutes.', iptv_fail_n: '%s sources were tried.',
         iptv_why_http: 'The source broadcasts over http only, and a secure page cannot play it directly.',
         iptv_why_cors: 'The channel\'s server may not allow playing inside a browser (CORS), or the broadcast is limited to Israel.',
         iptv_why_helper: 'You can set a helper server (Services) to play such sources.',
         iptv_why_refused: 'The helper server is not allowed to reach this address. Add the channel\'s host name to the helper\'s ALLOW_HOSTS.',
         iptv_why_idan: 'This channel is broadcast only through the broadcaster\'s official player. Watch it on the official site or in the BN Stream app in Kodi.',
         iptv_why_yt: 'The live broadcast comes from the official YouTube channel.',
         iptv_site: 'Watch on the official site', iptv_site_info: 'Also on the official site: %s', iptv_copy_site: 'Copy the site address', iptv_yt_ads: 'Watch on YouTube (with ads)', iptv_yt_noadfree: 'The YouTube live broadcast could not play ad-free. You can watch it in the YouTube player, with ads.', iptv_yt_info: 'The live broadcast is on YouTube: %s', iptv_vlc: 'Open in VLC', iptv_copy: 'Copy the address', iptv_copied: 'Address copied', iptv_kodi: 'BN Stream for Kodi',
         iptv_b_site: 'SITE', iptv_b_yt: 'YouTube', iptv_b_http: 'http',
         iptv_src_free: 'Free lists', iptv_src_own: 'My playlists', iptv_src_name: 'Playlist name', iptv_src_url: 'M3U address (https)',
         iptv_src_add: 'Add', iptv_src_file: 'or an M3U file from this device', iptv_src_del: 'Delete', iptv_src_none: 'No playlists of your own yet.',
         iptv_src_bad: 'A name and an https address, or a file, are needed.', iptv_src_fail: 'The playlist could not be read: %s', iptv_src_ok: '%s channels added.',
         iptv_src_empty: 'No channels were found in the playlist.', iptv_src_cors: 'The site does not allow reading from a browser. Upload the file from this device or set a helper server.',
         iptv_x_server: 'Server (https://host:port)', iptv_x_user: 'User name', iptv_x_pass: 'Password', iptv_x_http: 'This server is http: a browser and the apps read only https. In Kodi it works (Edit sources > Live TV).', iptv_x_ok: 'Added, with its guide.', iptv_src_epg: 'Guide addresses (XMLTV)', iptv_src_epg_url: 'XMLTV address (https, .gz allowed)', iptv_src_epg_file: 'or an XMLTV file from this device (for this visit)',
         iptv_src_check: 'Stream check', iptv_src_check_txt: 'Check results are kept for one day in this browser. A channel that did not answer is listed last.',
         iptv_src_clear: 'Reset the check results', iptv_src_cleared: 'Reset.', iptv_src_on: 'Shown', iptv_src_off: 'Hidden',
         iptv_src_note: 'Playlists and addresses are kept in this browser only.', iptv_load_fail: 'The list could not be loaded. Check the connection and try again.',
         grp_Israel: 'Israel', grp_News: 'News', grp_Movies: 'Movies', grp_Series: 'Series', grp_Kids: 'Kids', grp_Sport: 'Sport',
         grp_Documentary: 'Documentary', grp_Music: 'Music', grp_Russian: 'Russian', grp_Other: 'Other', grp_Mine: 'My playlist'},
    ru: {iptv_why_http2: 'Канал вещает только по http. Используйте приложение Android или Kodi.', iptv_why_ts: 'Это поток MPEG-TS, этот браузер не может его воспроизвести. В Kodi он работает.', iptv_why_dash: 'Это поток DASH, встроенный плеер не смог его воспроизвести. Попробуйте Kodi.', iptv_why_drm: 'Канал зашифрован (DRM). Он работает только в Kodi.', iptv_why_proto: 'Адрес %s работает только в Kodi.', iptv_why_ticket: 'Сервис Keshet сейчас не выдал разрешение на просмотр. Попробуйте через минуту или смотрите на официальном сайте.', iptv_src_kept: 'Сохранено каналов: %s из %s (в браузере нет места).', iptv_src_full: 'Можно хранить до %s списков. Удалите один и попробуйте снова.', iptv_src_cut: 'Список очень большой: прочитаны первые каналы, всего %s.', iptv_src_big: 'Файл слишком большой (до %s МБ).', iptv_src_ms: 'Управляется в «Моих источниках»', iptv_src_portal: 'MAC-порталы (Stalker / MAG) не поддерживаются. Попросите у провайдера ссылку M3U или данные Xtream.', grp_VOD: 'Фильмы и сериалы',
         iptv_l_tn: 'Каналы Израиля', iptv_l_il: 'Израиль (iptv-org)', iptv_l_he: 'Иврит', iptv_l_ru: 'Русский', iptv_l_en: 'Английский', iptv_l_movies: 'Кино', iptv_l_kids: 'Детям', iptv_l_docs: 'Документальные', iptv_l_news: 'Новости', iptv_l_music: 'Музыка',
         iptv_countries: 'По странам', iptv_world: 'Мир по странам', iptv_all: 'Все', iptv_check: 'Проверить каналы',
         iptv_checking: 'Проверка %s из %s…', iptv_checked: 'Отмечено неотвечающих каналов: %s', iptv_dead: 'Не отвечает',
         iptv_http: 'Каналов с http-потоком: %s. Защищённая страница играет их только через https-копию или вспомогательный сервер; они отмечены и стоят в конце.',
         iptv_filter: 'Фильтр по названию', iptv_guide: 'Телепрограмма', iptv_label: 'Каналы',
         iptv_favs: 'Избранное', iptv_favs_none: 'Избранных каналов пока нет. Откройте канал и нажмите «В избранное».', iptv_sources: 'Источники',
         iptv_try: 'Подключение… источник %s из %s', iptv_try_helper: 'Пробуем через вспомогательный сервер… источник %s из %s', iptv_playing: 'Идёт показ · источник %s из %s',
         iptv_next_src: 'Другой источник', iptv_retry: 'Повторить', iptv_prev: 'Предыдущий канал', iptv_next: 'Следующий канал',
         iptv_fail: '%s сейчас недоступен ни из одного источника - попробуйте через несколько минут.', iptv_fail_n: 'Проверено источников: %s.',
         iptv_why_http: 'Источник вещает только по http, защищённая страница не может играть его напрямую.',
         iptv_why_cors: 'Возможно, сервер канала не разрешает показ в браузере (CORS) или вещание ограничено Израилем.',
         iptv_why_helper: 'Для таких источников можно указать вспомогательный сервер (Сервисы).',
         iptv_why_refused: 'Вспомогательному серверу не разрешён этот адрес. Добавьте хост канала в ALLOW_HOSTS сервера.',
         iptv_why_idan: 'Этот канал идёт только через официальный плеер вещателя. Смотрите его на официальном сайте или в приложении BN Stream в Kodi.',
         iptv_why_yt: 'Прямой эфир идёт с официального канала YouTube.',
         iptv_site: 'Смотреть на официальном сайте', iptv_site_info: 'Также на официальном сайте: %s', iptv_copy_site: 'Скопировать адрес сайта', iptv_yt_ads: 'Смотреть на YouTube (с рекламой)', iptv_yt_noadfree: 'Не удалось воспроизвести прямой эфир YouTube без рекламы. Можно смотреть в плеере YouTube, с рекламой.', iptv_yt_info: 'Прямой эфир идёт на YouTube: %s', iptv_vlc: 'Открыть в VLC', iptv_copy: 'Скопировать адрес', iptv_copied: 'Адрес скопирован', iptv_kodi: 'BN Stream для Kodi',
         iptv_b_site: 'САЙТ', iptv_b_yt: 'YouTube', iptv_b_http: 'http',
         iptv_src_free: 'Бесплатные списки', iptv_src_own: 'Мои плейлисты', iptv_src_name: 'Название плейлиста', iptv_src_url: 'Адрес M3U (https)',
         iptv_src_add: 'Добавить', iptv_src_file: 'или файл M3U с устройства', iptv_src_del: 'Удалить', iptv_src_none: 'Своих плейлистов пока нет.',
         iptv_src_bad: 'Нужны название и адрес https либо файл.', iptv_src_fail: 'Плейлист не прочитан: %s', iptv_src_ok: 'Добавлено каналов: %s.',
         iptv_src_empty: 'В плейлисте не найдено каналов.', iptv_src_cors: 'Сайт не разрешает чтение из браузера. Загрузите файл с устройства или укажите вспомогательный сервер.',
         iptv_x_server: 'Сервер (https://host:port)', iptv_x_user: 'Имя пользователя', iptv_x_pass: 'Пароль', iptv_x_http: 'Сервер на http: браузер и приложения читают только https. В Kodi работает (Редактор источников > ТВ).', iptv_x_ok: 'Добавлено вместе с телепрограммой.', iptv_src_epg: 'Адреса телепрограммы (XMLTV)', iptv_src_epg_url: 'Адрес XMLTV (https, можно .gz)', iptv_src_epg_file: 'или файл XMLTV с устройства (на этот визит)',
         iptv_src_check: 'Проверка каналов', iptv_src_check_txt: 'Результаты проверки хранятся сутки в этом браузере. Неответивший канал стоит в конце списка.',
         iptv_src_clear: 'Сбросить результаты проверки', iptv_src_cleared: 'Сброшено.', iptv_src_on: 'Показан', iptv_src_off: 'Скрыт',
         iptv_src_note: 'Плейлисты и адреса хранятся только в этом браузере.', iptv_load_fail: 'Список не загрузился. Проверьте соединение и попробуйте снова.',
         grp_Israel: 'Израиль', grp_News: 'Новости', grp_Movies: 'Фильмы', grp_Series: 'Сериалы', grp_Kids: 'Детям', grp_Sport: 'Спорт',
         grp_Documentary: 'Документальные', grp_Music: 'Музыка', grp_Russian: 'Русские', grp_Other: 'Другое', grp_Mine: 'Мой плейлист'},
  });
  const t = TN.t, esc = TN.esc, M3 = self.TNM3u;
  // may this page ask an http address itself? (an http page, or the Android app: its web view allows it)
  const httpOk = () => { try { return location.protocol === 'http:' || /Android.*TeleNovaApp\//.test(navigator.userAgent); } catch (e) { return false; } };

  // the build's nine free lists (iptv.py FREE)
  const LISTS = {il: 'countries/il', he: 'languages/heb', ru: 'languages/rus', en: 'languages/eng', movies: 'categories/movies',
                 kids: 'categories/kids', docs: 'categories/documentary', news: 'categories/news', music: 'categories/music'};
  const BASE = 'https://iptv-org.github.io/iptv/';
  // the build's iptv.py: BLOCKS order and KEYWORDS
  const GROUPS = ['Mine', 'Israel', 'News', 'Movies', 'Series', 'Kids', 'Sport', 'Documentary', 'Music', 'Russian', 'Other'];
  const KEYWORDS = [
    ['Kids', /kid|cartoon|junior|disney|nick|мульт|детск|ילד|הופ|לוגי/],
    ['Sport', /sport|спорт|ספורט|eurosport|espn|football|футбол|матч/],
    ['News', /news|новост|חדשות|cnn|bbc world|euronews|sky news|россия 24|i24/],
    ['Movies', /movie|cinema|film|кино|фильм|סרט|hbo|cinemax/],
    ['Series', /series|сериал|סדרות|drama/],
    ['Documentary', /docu|discovery|nat.?geo|history|animal|природ|תעוד|viasat/],
    ['Music', /music|музык|מוזיק|mtv|vh1/],
  ];
  const HEB = /[֐-׿]/, CYR = /[Ѐ-ӿ]/;

  // ---- the build's livefail.py rules for the free lists
  const RESTREAM_HOSTS = ['iptvhd.ru', 'freeott.top', 'mcquack.net'];
  const IP_HOST = /^https?:\/\/\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\//i;
  const TOKEN_PATH = /\/(?:iptv|live|play)\/[A-Za-z0-9]{16,}(?:\/|$)|\/live\/[^/]+\/[^/]+\/\d+/i;
  const PAID_IL = /^(?:5\s?(?:sport|plus|live|gold|stars)|sport\s?[1-5]\b|hot\s|hot\d|yes\s|one\s?2?\b|disney|junior|luli|hop!?|nick\s?jr|teennick|jimjam|baby\s?first|viva\s|health channel|sport edge|eurosport)/i;
  function isRestream(url) {
    const u = String(url || '').split('|')[0];
    return RESTREAM_HOSTS.some((h) => u.includes(h)) || IP_HOST.test(u) || TOKEN_PATH.test(u);
  }
  const isPaidIl = (name) => PAID_IL.test(String(name || '').trim());
  // the build's epg.norm: 'Keshet 12 (1080p) [Geo-blocked]' -> 'keshet 12' (the same function as in epg.js)
  function norm(name) {
    let n = String(name || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').trim();
    n = n.replace(/\.(il|uk|us|de|fr|es|it|nl|tr|ru|[a-z]{2})$/i, '');
    n = n.replace(/[._-]/g, ' ');
    n = n.replace(/(^|[^\p{L}\p{N}_])(hd|fhd|uhd|4k|sd|live|tv)(?=$|[^\p{L}\p{N}_])/giu, '$1 ').replace(/שידור חי/g, ' ');
    return n.toLowerCase().replace(/[^\p{L}\p{N}_+! ]/gu, ' ').split(/\s+/).filter(Boolean).join(' ');
  }

  function country(attrs) {
    let c = (attrs['tvg-country'] || '').toUpperCase();
    if (!c) { const m = (attrs['tvg-id'] || '').match(/\.([a-z]{2})(?:@|$)/); c = m ? m[1].toUpperCase() : ''; }
    return c;
  }
  function classify(name, group, attrs, src) {
    const text = name + ' ' + group, low = text.toLowerCase(), cc = country(attrs);
    if (HEB.test(text) || /(^|[^a-z])(il|israel)([^a-z]|$)|ישראל/.test(low) || cc === 'IL' || src === 'il' || src === 'he') return 'Israel';
    if (CYR.test(text) || ['RU', 'UA', 'BY', 'KZ'].includes(cc) || src === 'ru') return 'Russian';
    for (const [g, rx] of KEYWORDS) if (rx.test(low)) return g;
    return 'Other';
  }
  // 'Kan 11 (1080p) [Not 24/7]' -> 'Kan 11'
  const displayName = (n) => String(n || '').replace(/\s*\((?:\d{3,4}[pi]|SD|HD|FHD|UHD|4K)\)|\s*\[[^\]]*\]/gi, '').trim() || n;
  const normKey = (n) => String(n || '').toLowerCase().replace(/\b(hd|fhd|uhd|4k|sd|hevc|h265|\+1)\b/g, '').replace(/[\W_]+/gu, '');

  // m3u -> [{name, logo, group, attrs, url, opts}]  (m3ulib.js, the one playlist reader)
  const listRow = (c) => Object.assign(c, {logo: c.attrs['tvg-logo'] || '', group: String(c.group || '').split(';')[0].replace(/^Undefined$/, '')});
  const parseM3u = (text, base) => M3.parse(text, base).items.map(listRow);
  // rows -> channels: one per name, every stream kept (https in 'urls', http in 'http'): the failover list.
  // free: a free public list - restream servers and paid Israeli channels are dropped, as the build does;
  // a viewer's own playlist (free = false) is theirs and stays exactly as it is, in its own order
  function merge(rows, src, free) {
    if (free === undefined) free = true;
    const by = new Map();
    let http = 0, dropped = 0;
    for (const r of rows) {
      const secure = /^https:\/\//i.test(r.url), plain = /^http:\/\//i.test(r.url);
      if (!secure && !plain && (free || !M3.STREAM.test(r.url))) continue;
      const cls = free ? classify(r.name, r.group, r.attrs, src) : M3.isVod(r) ? 'VOD' : 'Mine';
      if (free && (isRestream(r.url) || (isPaidIl(r.name) && cls === 'Israel'))) { dropped++; continue; }
      const name = displayName(r.name), k = free ? (normKey(name) || r.url) : r.url + '\n' + name;
      let c = by.get(k);
      if (!c) {
        c = {name, logo: TN.httpsOnly(r.logo) || '', group: r.group, cls, cc: country(r.attrs), url: '', urls: [], http: []};
        by.set(k, c);
      } else if (!c.logo && r.logo) c.logo = TN.httpsOnly(r.logo);
      const a = r.attrs || {};
      if (/^(true|1|yes)$/i.test(a.radio || '')) c.radio = true;   // 7.1: a station, not a TV channel
      if (a['tvg-id'] && !c.tid) c.tid = a['tvg-id'];              // the guide: by the list's own id, then its guide name
      if (a['tvg-name'] && !c.tname) c.tname = a['tvg-name'];
      if (a['tvg-shift'] && !c.shift) c.shift = a['tvg-shift'];
      if (a.drm || (r.opts || []).some((o) => /license_key|drm_legacy/i.test(o))) c.drm = true;
      if (!secure && !plain) { c.proto = r.url.split(':')[0].toLowerCase(); continue; }
      const into = secure ? c.urls : c.http;
      if (!into.includes(r.url)) into.push(r.url);
    }
    const all = [...by.values()];
    for (const c of all) { c.url = c.urls[0] || ''; if (!c.urls.length && !c.proto) http++; }
    if (!free) {                                             // own list: rows of the same channel help each other out
      const same = new Map();
      for (const c of all) if (c.cls === 'Mine') { const k = normKey(c.name); if (k) same.set(k, (same.get(k) || []).concat([c])); }
      for (const l of same.values()) if (l.length > 1 && l.length < 12) for (const c of l) c.more = l.filter((x) => x !== c).flatMap((x) => x.urls.concat(x.http)).slice(0, 6);
      return {items: all, http, dropped};
    }
    // order: Israel first, then A-Z (a viewer's own list keeps its order); channels with only http streams last
    const out = all.sort((a, b) => GROUPS.indexOf(a.cls) - GROUPS.indexOf(b.cls) || a.name.localeCompare(b.name));
    return {items: out.filter((c) => c.urls.length).concat(out.filter((c) => !c.urls.length)), http, dropped};
  }

  // ---- the build's own Israeli table (channels_il.json) + the streams the free Israeli list carries for its channels
  function tnChannel(c) {
    const urls = (c.urls || []).filter(TN.httpsOnly);
    return {key: c.key, name: c.name, name_he: c.name_he || '', names: c.names || [], logo: c.logo || '', group: 'BN Stream', cls: 'Israel', cc: 'IL',
            urls, url: urls[0] || '', http: (c.http || []).slice(), yt: c.yt || '', site: TN.httpsOnly(c.site) || '', guide: c.guide || '',
            mako: (Array.isArray(c.mako) ? c.mako : []).filter((x) => x && typeof x.link === 'string' && x.link.startsWith('/')),
            why: c.why || '', kodi_only: !urls.length && !(c.http || []).length && !c.yt && !(c.mako || []).length};
  }
  // iptv._merge / live_extra.json: a playlist stream of one of the build's channels plays after the broadcaster's own
  function addExtras(tn, listed) {
    const byName = new Map();
    for (const c of tn) for (const n of [c.name, c.name_he].concat(c.names || [])) { const k = norm(n); if (k && !byName.has(k)) byName.set(k, c); }
    let added = 0;
    for (const x of listed || []) {
      if (x.cc && x.cc !== 'IL') continue;                   // the Russian 'Channel12.ru' is not Keshet 12
      const c = byName.get(norm(x.name));
      if (!c) continue;
      for (const u of x.urls || []) if (!c.urls.includes(u)) { c.urls.push(u); added++; }
      for (const u of x.http || []) if (!c.http.includes(u)) { c.http.push(u); added++; }
      if (!c.logo && x.logo) c.logo = x.logo;
      c.url = c.urls[0] || '';
      if (c.urls.length || c.http.length) c.kodi_only = false;
    }
    return added;
  }

  // ---- lists
  const OWN = 'iptv_own', OFF = 'iptv_off';
  const CAP = 60;                                           // lists kept (an address is tiny; a file's rows live in IndexedDB)
  const ownLists = () => { const o = TN.get(OWN, []); return Array.isArray(o) ? o.filter((x) => x && typeof x === 'object' && x.name) : []; };
  // My sources keeps an Xtream login / a list's access key apart (mysrc_tokens, this browser only). The address is put
  // together here, in memory, when the list is read; it is never written anywhere
  const bare = (u) => String(u || '').replace(/^([a-z]+:\/\/)[^@/?#]*@/i, '$1').replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase();
  function mysrc() {
    const l = TN.get('mysrc', []), k = TN.get('mysrc_tokens', {});
    return (Array.isArray(l) ? l : []).filter((x) => x && x.on !== false && k && k[x.id]).map((x) => ({type: x.type, name: x.name, url: x.url, tok: k[x.id]}));
  }
  function xtreamLists() {
    const have = ownLists().map((o) => bare(o.url));
    return mysrc().filter((x) => x.type === 'xtream').map((x) => ({name: x.name || 'Xtream', x: M3.xtream(x.url, x.tok.user, x.tok.pass)})).filter((o) => {
      if (!o.x) return false;
      const u = new URL(o.x.m3u);
      return !have.some((h) => h.startsWith(u.origin.toLowerCase() + '/') && h.includes('username=' + u.searchParams.get('username').toLowerCase() + '&'));
    });
  }
  // the stored lists first (their place is their address: #/live/own:<n>), then My sources' Xtream accounts
  const allOwn = () => ownLists().concat(xtreamLists());
  const keyed = (u) => { const m = mysrc().find((x) => x.type === 'm3u' && x.tok.url && bare(x.url) === bare(u)); return m ? m.tok.url : u; };
  // a file's whole list: IndexedDB by the list's name; the first 3000 rows also stay in the stored entry
  const ROWS = 3000;
  function bigDb() {
    return new Promise((res) => {
      try { const q = indexedDB.open('tn_iptv', 1); q.onupgradeneeded = () => q.result.createObjectStore('rows'); q.onsuccess = () => res(q.result); q.onerror = () => res(null); } catch (e) { res(null); }
    });
  }
  function bigDo(mode, fn) {
    return bigDb().then((db) => (db ? new Promise((res) => {
      try { const tx = db.transaction('rows', mode), q = fn(tx.objectStore('rows')); tx.oncomplete = () => { db.close(); res(q.result === undefined ? true : q.result); }; tx.onabort = tx.onerror = () => { db.close(); res(null); }; } catch (e) { res(null); }
    }) : null));
  }
  const keepBig = (name, rows) => (rows.length > ROWS ? bigDo('readwrite', (st) => st.put(compactRows(rows), name)) : bigDo('readwrite', (st) => st.delete(name)).then(() => true));
  async function fileRows(o) {
    const big = o.rows.length >= ROWS ? await bigDo('readonly', (st) => st.get(o.name)) : null;
    return (Array.isArray(big) ? big : o.rows).map((x) => (Array.isArray(x) ? {name: x[0], url: x[1], logo: x[2] || '', group: x[3] || '', attrs: x[4] || {}}
      : {name: x.name, url: String(x.url || '').split('|')[0], logo: x.logo || '', group: x.group || '', attrs: x.attrs || {}}));
  }
  const offLists = () => { const o = TN.get(OFF, []); return Array.isArray(o) ? o : []; };
  const cache = {};
  let helperLoaded = null;
  function helper() {                                       // the Worker client, when a helper address is set
    const base = TN.settings.helper ? TN.settings.helper() : '';
    if (!base) return Promise.resolve(null);
    if (!helperLoaded) helperLoaded = TN.loadScript('helper.js').then(() => self.TNHelper || null).catch(() => null);
    return helperLoaded;
  }
  // a text file from another site (a list, a guide): directly, else through the helper; err.code 'cors' when neither
  // works, 'media' when the address is the broadcast itself. -> {text, base} (base = the address after redirects)
  async function fetchList(url) {
    const part = {};                                       // a huge list: its first part is better than none
    let r = null;
    url = M3.hlsForm(url);
    try { r = await fetch(url, {credentials: 'omit'}); } catch (e) { r = null; }
    if (r && r.ok) return {text: await M3.readText(r, 0, part), base: r.url || url, cut: !!part.cut};
    if (r && !r.ok && r.status !== 0) throw new Error('HTTP ' + r.status);
    const base = TN.settings.helper ? TN.settings.helper() : '';
    if (!base || !canHelp(url)) { const e = new Error(t('iptv_src_cors')); e.code = 'cors'; throw e; }
    const h = await fetch(base + '/p', {headers: {'X-TN-Target': url}, credentials: 'omit', cache: 'no-store'});
    if (!h.ok) { const e = new Error(h.status === 403 ? t('iptv_why_refused') : 'helper ' + h.status); e.code = 'helper'; throw e; }
    return {text: await M3.readText(h, 0, part), base: url, cut: !!part.cut};
  }
  const fetchText = (url, o) => fetchList(url).then((x) => { if (o && x.cut) o.cut = true; return x.text; });
  // the helper takes https on its usual port only (worker/index.js allowed)
  const canHelp = (u) => /^https:\/\/[^/:?#@]+(:443)?([/?#]|$)/i.test(u);
  // one address -> {rows, guides}: a channel list, or ONE channel when the address is itself a stream
  const ONE = /\.(ts|mpd|mp4|webm|mkv|mp3|aac|m4a|ogg)([?#]|$)/i;
  async function readList(url, name) {
    const one = {rows: [{name: name || url, url, logo: '', group: '', attrs: {}, opts: []}], guides: []};
    if (ONE.test(url) || M3.STREAM.test(url)) return one;
    let x;
    try { x = await fetchList(url); } catch (e) { if (e.code === 'media') return one; throw e; }
    if (M3.isHls(x.text) || /<MPD[\s>]/.test(x.text.slice(0, 2000))) return one;
    const p = M3.parse(x.text, x.base);
    return {rows: p.items.map(listRow), guides: M3.guides(p.head, x.base), cut: x.cut};
  }
  async function load(list) {
    if (cache[list] && !list.startsWith('own:')) return cache[list];
    if (list === 'tn') {
      const r = await fetch('channels_il.json');
      // 11.11.0: a failed read (HTTP error) was an empty channel list - "nothing here" with no Retry, and kept for the
      // whole visit once the free Israeli list had answered; now it is the list's error (Retry), never kept
      if (!r.ok) throw new Error('channels ' + r.status);
      const items = (await r.json()).map(tnChannel);
      // the free Israeli list may carry more streams of the same channels: wait for it a moment, never fail on it
      const il = await Promise.race([load('il').catch(() => null), new Promise((ok) => setTimeout(() => ok(null), 4000))]);
      if (il) addExtras(items, il.items);
      const data = {items, http: 0};
      if (il) cache.tn = data;
      return data;
    }
    if (list.startsWith('own:')) {
      const o = allOwn()[parseInt(list.slice(4), 10)];
      if (!o) return {items: [], http: 0};
      const sig = [o.name, o.x ? o.x.m3u : keyed(o.url), (o.rows || []).length].join(' ');      // another list in this place: read again
      if (cache[list] && cache[list].sig === sig) return cache[list];
      const got = Array.isArray(o.rows) ? {rows: await fileRows(o), guides: []} : await readList(o.x ? o.x.m3u : keyed(o.url), o.name);
      return (cache[list] = Object.assign(merge(got.rows, list, false), {sig, guides: got.guides.concat(o.x ? [o.x.xml] : [])}));
    }
    const path = list.startsWith('c:') ? 'countries/' + list.slice(2).toLowerCase() : LISTS[list];
    if (!path) return {items: [], http: 0};
    const r = await fetch(BASE + path + '.m3u');
    if (!r.ok) throw new Error('m3u ' + r.status);
    return (cache[list] = merge(parseM3u(await r.text()), list.startsWith('c:') ? '' : list, true));
  }
  TN.on('clearcache', () => { for (const k of Object.keys(cache)) delete cache[k]; });

  // ---- favourites (the store's kind 'web_channel': 'il:<key>' or a stream address, extra = logo)
  const favId = (c) => (c.key ? 'il:' + c.key : c.url || (c.http || [])[0] || (c.yt ? 'yt:' + c.yt : ''));
  async function favChannels() {
    const favs = (TN.store.favs() || []).filter((f) => f && f.kind === 'web_channel' && f.id);
    if (!favs.length) return [];
    const tn = favs.some((f) => String(f.id).startsWith('il:')) ? (await load('tn').catch(() => ({items: []}))).items : [];
    const out = [];
    for (const f of favs) {
      const id = String(f.id);
      if (id.startsWith('il:')) { const c = tn.find((x) => x.key === id.slice(3)); if (c) out.push(c); continue; }
      const secure = /^https:\/\//i.test(id);
      if (!secure && !/^http:\/\//i.test(id)) continue;
      out.push({name: f.label || id, logo: TN.httpsOnly(f.extra) || TN.store.art('web_channel', id) || '', group: '', cls: 'Other',
                urls: secure ? [id] : [], http: secure ? [] : [id], url: secure ? id : ''});
    }
    return out;
  }

  // ---- dead-stream probe: kept a day in this browser (url -> [ok, time])
  const PROBE_KEY = 'iptv_probe', DAY = 864e5;
  const probes = () => { const p = TN.get(PROBE_KEY, {}); return p && typeof p === 'object' ? p : {}; };
  const streamsOf = (c) => (c.urls && c.urls.length ? c.urls : c.url ? [c.url] : []);
  function isDead(c) {
    const p = probes(), now = Date.now(), all = streamsOf(c);
    const known = all.map((u) => p[u]).filter((x) => x && now - x[1] < DAY);
    return known.length === all.length && known.length > 0 && known.every((x) => !x[0]);
  }
  function mark(url, ok) {
    if (!url) return;
    const p = probes();
    p[url] = [!!ok, Date.now()];
    TN.put(PROBE_KEY, p);
  }
  async function probe(url, ms = 6000, fetchFn = fetch) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;   // 11.11.0: old TV engines
    const timer = setTimeout(() => { if (ctl) ctl.abort(); }, ms);
    try {
      const r = await fetchFn(url, {method: 'GET', mode: 'cors', cache: 'no-store', signal: ctl ? ctl.signal : undefined});
      try { if (r.body && r.body.cancel) r.body.cancel(); } catch (e) {}
      return !!r.ok;
    } catch (e) { return false; } finally { clearTimeout(timer); }
  }
  async function checkAll(items, onStep, fetchFn) {
    const urls = [...new Set(items.flatMap(streamsOf).filter(Boolean))];
    const p = probes(), now = Date.now();
    if (!fetchFn) {                                         // with a helper set, a stream without CORS is asked through it
      const H = await helper();
      if (H) fetchFn = (u, o) => H.fetch(u, {signal: o && o.signal, timeout: 6000});
    }
    let done = 0, i = 0;
    async function worker() {
      while (i < urls.length) {
        const u = urls[i++];
        if (!(p[u] && now - p[u][1] < DAY)) p[u] = [await probe(u, 6000, fetchFn), Date.now()];
        done++;
        if (onStep) onStep(done, urls.length);
      }
    }
    await Promise.all(Array.from({length: Math.min(6, urls.length)}, worker));
    for (const [u, v] of Object.entries(p)) if (Date.now() - v[1] > DAY) delete p[u];
    TN.put(PROBE_KEY, p);
    return items.filter(isDead).length;
  }

  // ---- Keshet's channels (channels_il.json 'mako'): the stream opens with a short-lived ticket that Keshet's public
  // ticket service gives any page without a login - the request the player on mako.co.il makes, and Idan+ in the build.
  // The ticket is the CDN's own access mark for that one stream; it is asked for when the channel opens, used in the
  // stream address as the CDN requires, never stored and never shown.
  const MAKO_TICKETS = 'https://mass.mako.co.il/ClicksStatistics/entitlementsServicesV2.jsp';
  const MAKO_HOST = 'https://mako-streaming.akamaized.net';
  const makoAsk = (feed) => MAKO_TICKETS + '?et=ngt&lp=' + feed.link + '&rv=' + (feed.cdn || 'AKAMAI');
  // the ticket service's answer -> the stream address, or '' (caseId 1 = granted)
  function makoStream(feed, answer) {
    const tk = answer && String(answer.caseId) === '1' && answer.tickets && answer.tickets[0] && answer.tickets[0].ticket;
    if (!tk || typeof tk !== 'string') return '';
    let ticket = tk;
    try { ticket = decodeURIComponent(tk.replace(/\+/g, ' ')); } catch (e) {}
    const host = TN.httpsOnly(feed.host) || MAKO_HOST;
    return host + feed.link + (feed.link.includes('?') ? '&' : '?') + ticket;
  }
  async function makoResolve(feed, fetchFn) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => ctl && ctl.abort(), 8000);
    try {
      const r = await (fetchFn || fetch)(makoAsk(feed), {credentials: 'omit', cache: 'no-store', signal: ctl ? ctl.signal : undefined});
      return r.ok ? makoStream(feed, await r.json()) : '';
    } catch (e) { return ''; } finally { clearTimeout(timer); }
  }

  // a granted ticket is used again while it is valid, requests while zapping are spaced out, and after the service
  // refused to talk twice in a row (its bot check) it is left alone for half a minute, unless the viewer presses Try again.
  // Our own 8 s timeout is a slow line, not a refusal
  const tickets = new Map();
  let makoNext = 0, makoRest = 0, makoNo = 0;
  const makoFresh = () => { makoRest = 0; makoNo = 0; };
  async function makoGet(feed, fetchFn) {
    const had = tickets.get(feed.link);
    if (had && had.until > Date.now()) return had.url;
    if (Date.now() < makoRest) return '';
    const wait = Math.max(0, makoNext - Date.now());
    makoNext = Date.now() + wait + 600;
    if (wait) await new Promise((ok) => setTimeout(ok, wait));
    const u = await makoResolve(feed, (a, o) => (fetchFn || fetch)(a, o).then((r) => { makoNo = 0; return r; }, (e) => {
      if (!e || e.name !== 'AbortError') { if (++makoNo >= 2) { makoRest = Date.now() + 30000; makoNo = 0; } }
      throw e;
    }));
    const exp = (/[~?&]exp=(\d{10})/.exec(u) || [])[1];
    if (u) tickets.set(feed.link, {url: u, until: exp ? exp * 1000 - 30000 : Date.now() + 120000});
    return u;
  }

  // ---- the sources of one channel, in the order they are tried (livefail.candidates)
  //   {kind: 'hls' | 'ts' | 'dash' | 'file' | 'yt', url, via: 'direct' | 'ticket' | 'upgrade' | 'helper', from}   from = the address as listed
  const FILE = /\.(mp4|webm|m4v|mov|mp3|aac|m4a|ogg)(\?|#|$)/i;
  // an Xtream channel: /live/U/P/ID.ts or /U/P/ID - the panel gives the same channel as HLS under /live/U/P/ID.m3u8
  const TSFILE = /\.ts([?#]|$)/i;
  const XT = /^(https?:\/\/[^/]+)\/(?:live\/)?([^/?#]+)\/([^/?#]+)\/(\d+)(?:\.ts)?$/i;
  // without '.ts' the address itself may also be a playlist (host/hls/name/11): tried before the raw broadcast
  function forms(u) {
    const x = XT.exec(u);
    if (x) return [{kind: 'hls', url: x[1] + '/live/' + x[2] + '/' + x[3] + '/' + x[4] + '.m3u8'}].concat(TSFILE.test(u) ? [] : [{kind: 'hls', url: u}], [{kind: 'ts', url: u}]);
    return [{kind: FILE.test(u) ? 'file' : TSFILE.test(u) ? 'ts' : /\.mpd([?#]|$)/i.test(u) ? 'dash' : 'hls', url: u}];
  }
  function candidates(c, hasHelper, plainOk) {
    if (c.drm) return [];
    const out = [], p = probes(), now = Date.now();
    const dead = (u) => !!(p[u] && now - p[u][1] < DAY && !p[u][0]);
    const add = (u, via, real) => forms(real || u).forEach((f) => out.push({kind: f.kind, url: f.url, via, from: u}));
    const https = streamsOf(c), http = (c.http || []).concat((c.more || []).filter((u) => /^http:/i.test(u)));
    for (const u of https.filter((x) => !dead(x)).concat(https.filter(dead))) add(u, 'direct');
    for (const f of c.mako || []) out.push({kind: 'hls', url: '', via: 'ticket', mako: f, from: 'mako:' + f.link});
    if (c.yt) out.push({kind: 'yt', url: c.yt, via: 'direct', from: 'yt:' + c.yt});
    if (plainOk) for (const u of http) add(u, 'plain');
    for (const u of c.more || []) if (/^https:/i.test(u)) add(u, 'direct');
    for (const u of http) add(u, 'upgrade', u.replace(/^http:/i, 'https:'));
    return out;
  }
  const ytEmbed = (ref) => (/^UC[0-9A-Za-z_-]{22}$/.test(ref) ? 'https://www.youtube-nocookie.com/embed/live_stream?channel=' + ref + '&playsinline=1' : '');
  // hls.js through the helper Worker: every request goes to <helper>/p with the real address in a header (never in
  // the query); the playlist keeps its own address, so relative parts resolve against the broadcaster
  function helperHls(Hls, base) {
    const Base = Hls.DefaultConfig.loader;
    class Loader extends Base {
      load(context, config, callbacks) {
        const real = context.url, done = callbacks.onSuccess;
        callbacks.onSuccess = (response, stats, ctx, net) => { response.url = real; done(response, stats, ctx, net); };
        super.load(context, config, callbacks);
      }
    }
    return {loader: Loader, xhrSetup(xhr, url) { xhr.open('GET', base + '/p', true); xhr.setRequestHeader('X-TN-Target', url); }};
  }

  const shown = (c) => (TN.lang() === 'he' && c.name_he ? c.name_he : c.name);
  let playing = null;                 // the open channel sheet: {stop()}
  function stopPlaying() { const p = playing; playing = null; if (p) p.stop(); }

  // ---- engines loaded on demand for what neither the browser nor hls.js reads -> {stop()} or null
  const TS_SRC = 'https://cdn.jsdelivr.net/npm/mpegts.js@1.7.3/dist/mpegts.js', TS_SRI = 'sha256-uD3MuhUlrmV2Ozc6haZRPwtTM1kpKpAIOyWymXenX5A=';
  async function playTs(video, url, onFail, onData) {        // onData: it really is MPEG-TS
    try {
      if (!self.mpegts) await TN.loadScript(TS_SRC, TS_SRI);
      const X = self.mpegts;
      if (!X || !X.getFeatureList().mseLivePlayback) return null;
      const p = X.createPlayer({type: 'mpegts', isLive: true, url, cors: true}, {enableWorker: false, lazyLoad: false, autoCleanupSourceBuffer: true, liveBufferLatencyChasing: false});
      p.on(X.Events.ERROR, () => onFail());
      if (X.Events.MEDIA_INFO) p.on(X.Events.MEDIA_INFO, () => onData());
      p.attachMediaElement(video);
      p.load();
      const q = p.play();
      if (q && q.catch) q.catch(() => {});
      return {stop() { p.destroy(); }};
    } catch (e) { return null; }
  }
  async function playDash(video, url) {                     // the built-in engine (compat.js), as player.js does for DASH
    try {
      const cp = await TN.provider('compat');
      if (!cp || !cp.supported()) return null;
      const h = await cp.attach(video, url, {at: 0, live: true, langs: [TN.lang()]});
      return h ? {stop() { h.detach(); }} : null;
    } catch (e) { return null; }
  }

  // ---- the channel sheet. ctx: {list: [channels], index} for previous / next channel
  async function open(c, ctx) {
    stopPlaying();
    if (TN.stopRadio) TN.stopRadio();
    style();
    const name = shown(c), id = favId(c);
    const zap = ctx && ctx.list && ctx.list.length > 1 ? ctx : null;
    TN.modal(`<div class="player iptv-player" id="iptv_box"><video id="iptv_v" controls autoplay playsinline></video></div>
      <div class="detail" style="grid-template-columns:1fr"><div><h3 dir="auto">${esc(name)}</h3>
      <div class="meta">${esc(c.cls ? t('grp_' + c.cls) : c.group || '')}</div>
      <p class="hint iptv-status" id="iptv_st" role="status" aria-live="polite"></p><div id="iptv_epg"></div>
      <div class="actions" id="acts"></div><div class="actions iptv-more" id="iptv_more"></div></div></div>`);
    const $ = (x) => document.getElementById(x);
    const box = $('iptv_box'), st = $('iptv_st'), acts = $('acts'), more = $('iptv_more');
    let v = $('iptv_v'), hls = null, alt = null, kinds = new Set(), timer = null, at = -1, tried = 0, refused = false, alive = true, hlsAsked = false;
    let tick = null, obs = null;                           // (set below; a sheet may be closed before it finished opening)
    let msOff = null;                                      // 11.15: clears the media session of this channel
    let ai = null;                                          // V7.0: AI subtitles on live (TN.liveAi, app.js), one per video
    // 6.7.5: start timing (perf.js): every stage of a live start, from the press to the picture
    const PF = self.TNPerf || null;
    const perfId = PF ? PF.begin('live', {title: name, from: 'iptv'}) : '';
    let perfOpen = !!perfId;
    const pmark = (stage, x) => { if (PF && perfOpen) PF.mark(stage, Object.assign({id: perfId}, x && typeof x === 'object' ? x : x == null ? {} : {x})); };
    const pend = (how) => { if (PF && perfOpen) { perfOpen = false; const cur = PF.current(); if (cur && cur.id === perfId) PF.end(how); } };
    pmark('open');
    const dropAlt = () => { const a = alt; alt = null; if (a) { try { a.stop(); } catch (e) { /* gone */ } } };     // the MPEG-TS / DASH engine
    const me = {stop() { pend('closed'); alive = false; if (msOff) { msOff(); msOff = null; } if (ai) { try { ai.stop(); } catch (e) {} ai = null; } clearTimeout(timer); clearInterval(tick); dropAlt(); try { if (hls) hls.destroy(); } catch (e) {} hls = null;
      try { if (obs) obs.disconnect(); } catch (e) {} document.removeEventListener('keydown', keys, true);
      try { if (v) { v.pause(); v.removeAttribute('src'); v.load(); } } catch (e) {} }};
    playing = me;
    // the app closes the sheet by emptying it: notice that and stop
    obs = new MutationObserver(() => { if (!document.body.contains(box)) { if (playing === me) playing = null; me.stop(); } });
    obs.observe($('sheet') || document.body, {childList: true, subtree: true});
    const say = (x) => { st.textContent = x || ''; };

    const H = await helper();
    if (!alive) return;
    const cands = candidates(c, !!H, httpOk());
    pmark('link_ready', {n: cands.length});
    // 6.7.5: the stream starts now; the guide line and the buttons are drawn while it loads (the start used to wait
    // for the guide module and its file). A start that fails at once waits with its message until the buttons exist.
    let built = false, failedEarly = false, nextBtn = null;
    start(cands.length ? 0 : -1);
    // the guide line, refreshed every minute; the buttons
    const epg = await TN.provider('epg').catch(() => null);
    // 11.13.0: the buttons wait for the guide 3 s at most (a slow guide file held them back); the line is drawn when it comes
    let epgIn = false;
    const epgWait = epg ? epg.ready().then(() => { epgIn = true; }, () => { epgIn = true; }) : null;
    if (epgWait) await Promise.race([epgWait, new Promise((r) => setTimeout(r, 3000))]);
    if (!alive) return;
    const drawEpg = () => { if (epg) { $('iptv_epg').innerHTML = ''; $('iptv_epg').append(epg.bar(c)); } };
    drawEpg();
    if (epgWait && !epgIn) epgWait.then(() => { if (alive) drawEpg(); });
    tick = setInterval(() => { if (!alive) return clearInterval(tick); if (!document.hidden) { if (epg) epg.ready(); drawEpg(); } }, 60000);      // (6.5.1: no redraw in a hidden tab; 11.8.0: ready() reads a newer guide file now and then)
    const keep = [];                                       // 6.5.1: the buttons that stay in the row; the rest go behind "more"
    if (id) { const fb = TN.favButton({kind: 'web_channel', id, label: name, extra: /^https:/.test(c.logo || '') ? c.logo : '', img: c.logo || ''}); acts.append(fb); keep.push(fb); }
    let guideBtn = null;
    if (epg) { guideBtn = TN.button('btn ghost', t('iptv_guide'), () => epg.sheet(c, name)); acts.append(guideBtn); }
    if (zap) {
      const go = (d) => { const n = zap.list.length, i = ((zap.index + d) % n + n) % n; open(zap.list[i], {list: zap.list, index: i}); };
      const pb = TN.button('btn ghost', t('iptv_prev'), () => go(-1)), nb = TN.button('btn ghost', t('iptv_next'), () => go(1));
      acts.append(pb, nb);
      keep.push(pb, nb);
      me.go = go;
    } else if (guideBtn) keep.push(guideBtn);
    nextBtn = TN.button('btn ghost', t('iptv_next_src'), () => { clearTimeout(timer); failed(true); });
    if (cands.length > 1) acts.append(nextBtn);
    // favourite + previous / next channel stay visible; the guide and "other source" open from the round "more" button
    if (TN.tidyActs) TN.tidyActs(acts, (b) => keep.indexOf(b) >= 0);
    function keys(e) {                                     // remote keys: channel up / down
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '') || e.ctrlKey || e.altKey || e.metaKey) return;
      if (me.go && (e.key === 'PageUp' || e.key === 'ChannelUp' || e.keyCode === 427)) { e.preventDefault(); me.go(-1); return; }      // 427 / 428: Samsung
      if (me.go && (e.key === 'PageDown' || e.key === 'ChannelDown' || e.keyCode === 428)) { e.preventDefault(); me.go(1); return; }
      // 11.15 INPUT: a car's steering-wheel / a headset's next and previous = the next / previous channel
      if (me.go && (e.key === 'MediaTrackNext' || e.key === 'MediaTrackPrevious')) { e.preventDefault(); me.go(e.key === 'MediaTrackNext' ? 1 : -1); return; }
      // V10 INPUT: the film player's keys, by their place on the keyboard
      if (!v || !v.isConnected || e.repeat) return;
      if (e.code === 'KeyM') { e.preventDefault(); v.muted = !v.muted; }
      // 23/12: the prefixed calls too - Safari / iPadOS before 16.4 and the Mac app on macOS 12 have only webkit*Fullscreen
      // (F did nothing there), and an iPhone with a keyboard only the video's own webkitEnterFullscreen
      else if (e.code === 'KeyF') {
        e.preventDefault();
        try {
          const d = document, fe = d.fullscreenElement || d.webkitFullscreenElement;
          if (fe) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
          else if (v.requestFullscreen || v.webkitRequestFullscreen) { const p = (v.requestFullscreen || v.webkitRequestFullscreen).call(v); if (p && p.catch) p.catch(() => {}); }
          else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
        } catch (er) { /* refused */ }
      }
      else if (e.key === 'MediaPlay' || e.key === 'MediaPause') { e.preventDefault(); if (e.key === 'MediaPause') v.pause(); else { const p = v.play(); if (p && p.catch) p.catch(() => {}); } }
      else if (e.code === 'KeyK' || e.key === 'MediaPlayPause' || (e.code === 'Space' && !(e.target && e.target.closest && e.target.closest('button,a,summary')))) { e.preventDefault(); if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); } else v.pause(); }
    }
    document.addEventListener('keydown', keys, true);
    // 11.15 INPUT: the system's media controls (a car's screen and steering wheel through Android Auto / CarPlay, a lock
    // screen, a headset, a keyboard's media keys in Chrome / Edge): the channel's name, play / pause, and next / previous =
    // the next / previous channel; cleared when the sheet closes
    try {
      const ms = navigator.mediaSession;
      if (ms) {
        const set = (a, f) => { try { ms.setActionHandler(a, f); } catch (e) { /* this browser has no such action */ } };
        if (self.MediaMetadata) ms.metadata = new self.MediaMetadata({title: name, artist: c.group || '', album: 'BN Stream', artwork: /^https:/.test(c.logo || '') ? [{src: c.logo}] : []});
        set('play', () => { const p = v && v.play(); if (p && p.catch) p.catch(() => {}); });
        set('pause', () => { if (v) v.pause(); });
        set('nexttrack', me.go ? () => me.go(1) : null);
        set('previoustrack', me.go ? () => me.go(-1) : null);
        const st = () => { try { if ('playbackState' in ms) ms.playbackState = v && !v.paused ? 'playing' : 'paused'; } catch (e) { /* none */ } };
        const vid = v;
        if (vid) { vid.addEventListener('play', st); vid.addEventListener('pause', st); }
        msOff = () => {
          if (vid) { vid.removeEventListener('play', st); vid.removeEventListener('pause', st); }
          // a newer channel already took the session over (zapping): leave its handlers
          if (playing && playing !== me) return;
          try { ms.metadata = null; if ('playbackState' in ms) ms.playbackState = 'none'; } catch (e) { /* none */ }
          for (const a of ['play', 'pause', 'nexttrack', 'previoustrack']) set(a, null);
        };
      }
    } catch (e) { /* no media session */ }

    // 6.7.5: everything plays inside the app. The other places a channel is shown at (the broadcaster's site, its
    // YouTube page) are information lines with "copy the address", never a way out; the stream address can be copied.
    function ways(url) {
      more.innerHTML = '';
      const copyBtn = (text, what) => TN.button('btn ghost', text, async (e) => {
        try { await navigator.clipboard.writeText(what); e.target.textContent = t('iptv_copied'); }
        catch (er) { window.prompt(text, what); }
      });
      const info = (text) => { const sp = document.createElement('span'); sp.className = 'hint'; sp.dir = 'auto'; sp.textContent = text; more.append(sp); };
      const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www[.]/, ''); } catch (e) { return ''; } };
      if (c.site && hostOf(c.site)) { info(t('iptv_site_info', hostOf(c.site))); more.append(copyBtn(t('iptv_copy_site'), c.site)); }
      if (c.yt && !ytEmbed(c.yt)) info(t('iptv_yt_info', c.yt));
      if (url && /^https?:/i.test(url)) more.append(copyBtn(t('iptv_copy'), url));
      const kodi = document.createElement('a');
      kodi.className = 'btn ghost'; kodi.href = '#/bn'; kodi.textContent = t('iptv_kodi');
      more.append(kodi);
    }
    function ok() {
      if (!alive) return;
      clearTimeout(timer);
      const cd = cands[at];
      cd.played = Date.now();
      if (cd.via === 'direct' && cd.kind !== 'yt') mark(cd.from, true);
      say(cands.length > 1 ? t('iptv_playing', at + 1, cands.length) : '');
    }
    function failed(manual) {
      if (!alive) return;
      clearTimeout(timer);
      const cd = cands[at];
      if (cd && cd.via === 'ticket') { cd.url = ''; tickets.delete(cd.mako.link); }     // a ticket lives a few minutes: a new one on the next try
      // a broadcast that was on the screen and broke off: the same source once more before the next one
      if (cd && !manual && cd.played && (!cd.again || Date.now() - cd.again > 60000)) { cd.again = Date.now(); return start(at); }
      // 'raw MPEG-TS, use Kodi' is said only of an address listed as one, or when TS data really came
      if (cd && cd.kind !== 'yt') kinds.add(cd.kind === 'ts' && !cd.ts && !TSFILE.test(cd.url) ? 'hls' : cd.kind);
      if (cd && cd.via === 'direct' && cd.kind !== 'yt' && !manual && !(cands[at + 1] && cands[at + 1].from === cd.from)) mark(cd.from, false);
      start(at + 1 < cands.length ? at + 1 : manual ? 0 : -1);
    }
    function allFailed() {
      if (!built) { failedEarly = true; return; }           // the buttons are not there yet: said right after they are
      pmark('error', 'all_failed'); pend('error');
      dropAlt();
      try { if (hls) hls.destroy(); } catch (e) {}
      hls = null;
      box.hidden = true;
      const why = [];
      if (c.drm) why.push(t('iptv_why_drm'));
      else if (c.proto) why.push(t('iptv_why_proto', c.proto));
      else if (c.kodi_only || !cands.length) why.push(t('iptv_why_idan'));
      else {
        why.push(t('iptv_fail', name) + (tried > 1 ? ' ' + t('iptv_fail_n', tried) : ''));
        if (refused) why.push(t('iptv_why_refused'));
        const onlyHttp = (c.http || []).length && !streamsOf(c).length;
        if (onlyHttp && !httpOk()) why.push(t('iptv_why_http2'));
        else if (kinds.has('ts')) why.push(t('iptv_why_ts'));
        else if (kinds.has('dash')) why.push(t('iptv_why_dash'));
        else if ((c.mako || []).length) why.push(t('iptv_why_ticket'));
        else why.push(t('iptv_why_cors'));
        if (!H && !onlyHttp && !kinds.has('ts') && !kinds.has('dash')) why.push(t('iptv_why_helper'));
      }
      st.className = 'msg iptv-status';
      say(why.join(' '));
      if (nextBtn) nextBtn.remove();
      if (cands.length) acts.insertBefore(TN.button('btn', t('iptv_retry'), () => { makoFresh(); open(c, ctx); }), acts.moreActs || null);
      for (const x of cands) if (x.via === 'ticket') x.url = '';               // a ticket lives a few minutes: a new one next time
      ways((cands.find((x) => /^https?:/i.test(x.from)) || {}).from || '');
    }
    function freshVideo() {
      dropAlt();
      try { if (hls) hls.destroy(); } catch (e) {}
      hls = null;
      box.innerHTML = '<video id="iptv_v" controls autoplay playsinline></video>';
      v = box.firstChild;
      // a new stream = a new engine run: the old one stops at once (no leftover cues); the channel's own subtitle track wins
      if (ai) { try { ai.stop(); } catch (e) {} ai = null; }
      if (TN.liveAi) { try { const mv = v; ai = TN.liveAi({video: mv, hls: () => (v === mv ? hls : null), acts, name, titleId: 'live:' + (id || name), src: cands[at] ? cands[at].url : ''}); } catch (e) { ai = null; } }
    }
    function start(i) {
      if (!alive) return;
      if (i < 0 || i >= cands.length) return allFailed();
      if (at >= 0 && i !== at) pmark('switch', {x: i});
      at = i; tried++;
      const cd = cands[i];
      box.hidden = false;
      st.className = 'hint iptv-status';
      say(t(cd.via === 'helper' ? 'iptv_try_helper' : 'iptv_try', i + 1, cands.length));
      ways(/^https?:/i.test(cd.from) ? cd.from : '');
      if (cd.via === 'ticket' && !cd.url) {                // Keshet: ask for the ticket, then play like any stream
        box.hidden = false;
        makoGet(cd.mako).then((u) => {
          if (!alive || at !== i) return;
          pmark('ticket', u ? 'ok' : 'none');
          if (!u) return failed();
          cd.url = u;
          tried--;
          start(i);
        });
        return;
      }
      if (cd.kind === 'yt' && !cd.ads) {                 // 11.4.x: YouTube live as plain HLS in our player (no iframe, no ads)
        box.hidden = false;
        const ref = cd.url;
        const withAds = () => {                           // the iframe only as the viewer's explicit choice
          if (!ytEmbed(ref)) return failed();
          box.innerHTML = '';
          const b = TN.button('btn', t('iptv_yt_ads'), () => { cd.ads = true; tried--; start(i); });
          box.append(b);
          say(t('iptv_yt_noadfree'));
        };
        if (cd.ask) return withAds();
        (self.TNYtStream ? Promise.resolve() : TN.loadScript('ytstream.js')).then(() => self.TNYtStream.live(ref)).then((r) => {
          if (!alive || at !== i) return;
          pmark('yt_live', r.via);
          cands.splice(i + 1, 0, {kind: 'yt', url: ref, via: 'direct', from: cd.from, ask: true});   // when it breaks: the 'with ads' button, never the iframe by itself
          cd.kind = 'hls'; cd.url = r.url; cd.live = true; cd.via = 'direct';
          tried--;
          start(i);
        }).catch((e) => {
          if (!alive || at !== i) return;
          pmark('yt_live', (e && e.code) || 'fail');
          withAds();
        });
        return;
      }
      if (cd.kind === 'yt') {
        const src = ytEmbed(cd.url);
        if (!src) return failed();
        dropAlt();
        try { if (hls) hls.destroy(); } catch (e) {}
        hls = null;
        if (ai) { try { ai.stop(); } catch (e) {} ai = null; }    // embedded YouTube live: its sound/captions are not reachable here
        box.innerHTML = `<iframe src="${esc(src)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" title="${esc(name)}"></iframe>`;
        v = null;
        say(t('iptv_why_yt'));
        pmark('engine_pick', {x: 'yt', host: 'www.youtube-nocookie.com'}); pmark('src_set');
        const fr = box.firstChild;
        if (fr && fr.addEventListener) fr.addEventListener('load', () => { pmark('metadata'); pend('playing'); }, {once: true});
        return;
      }
      // 6.5.1: hls.js is fetched when it is first needed (it no longer loads with the page): once per sheet, then this
      // source starts again; when the load failed the start goes on as before without the library
      if (!self.Hls && !hlsAsked && cd.kind === 'hls' && TN.ensureHls) {
        // the browser's own HLS goes first only where there is no MediaSource (iPhone): Chrome claims it too, and fails
        if (self.MediaSource || self.ManagedMediaSource || !document.createElement('video').canPlayType('application/vnd.apple.mpegurl')) {
          hlsAsked = true;
          TN.ensureHls().then(() => { pmark('module', 'loaded'); if (!alive || at !== i) return; tried--; start(i); });
          return;
        }
      }
      pmark('module', 'ready');
      const Hls = self.Hls;
      freshVideo();
      const mine = v;
      const shown1 = () => { if (v !== mine) return; pmark('first_frame'); pmark('playing'); pend('playing'); };
      mine.addEventListener('loadedmetadata', () => { if (v === mine) pmark('metadata'); }, {once: true});
      if (mine.requestVideoFrameCallback) { try { mine.requestVideoFrameCallback(shown1); } catch (e) { /* timing only */ } }
      else mine.addEventListener('timeupdate', () => { if (mine.currentTime > 0) shown1(); });
      mine.addEventListener('playing', () => { if (v === mine) ok(); }, {once: true});
      mine.addEventListener('loadeddata', () => { if (v === mine) ok(); }, {once: true});
      mine.addEventListener('error', () => { if (v === mine && !hls && !alt) failed(); });
      clearTimeout(timer);
      timer = setTimeout(() => { if (v === mine && mine.readyState < 2) failed(); }, 20000);
      const own = !!mine.canPlayType('application/vnd.apple.mpegurl');
      const native = () => { try { if (hls) hls.destroy(); } catch (e) {} hls = null; if (!alive || v !== mine) return; pmark('engine_pick', {x: 'video_hls', host: cd.url}); mine.src = cd.url; const q = mine.play && mine.play(); if (q && q.catch) q.catch(() => {}); };
      if (cd.kind === 'ts' || cd.kind === 'dash') {
        pmark('engine_pick', {x: cd.kind, host: cd.url});
        (cd.kind === 'ts' ? playTs : playDash)(mine, cd.url, () => { if (v === mine) failed(); }, () => { cd.ts = true; }).then((h) => {
          if (!h) { if (v === mine) failed(); return; }
          if (!alive || v !== mine) { try { h.stop(); } catch (e) { /* gone */ } return; }
          alt = h;
        });
      } else if (cd.kind === 'hls' && Hls && Hls.isSupported()) {
        const run = (useHelper) => {
          try { if (hls) hls.destroy(); } catch (e) {}
          hls = new Hls(TN.hlsCfg(Object.assign({}, TN.liveAiCfg ? TN.liveAiCfg() : {}, useHelper ? helperHls(Hls, H.url()) : {})));      // 5.1: tuned for weak connections (app.js)
          TN.hlsWatch(hls);
          hls.on(Hls.Events.ERROR, (ev, d) => {
            if (!d || !d.fatal || v !== mine) return;
            const code = d.response && d.response.code;
            if (useHelper && code === 403) refused = true;
            if (cd.played) return failed();
            if (/manifestParsing/i.test(d.details || '') && !useHelper) {        // the answer is no playlist: perhaps the raw broadcast
              const nx = cands[i + 1];
              if (nx && nx.kind === 'ts' && nx.url === cd.url) return failed();      // it is the next one anyway
              cd.kind = 'ts';
              return start(i);
            }
            // a stream the browser may not read (no CORS) looks like a network error with no answer: the helper once,
            // then the browser's own HLS where it has one (it needs no CORS)
            if (d.type === Hls.ErrorTypes.NETWORK_ERROR && (!code || useHelper)) {
              if (!useHelper && H && canHelp(cd.url)) { say(t('iptv_try_helper', i + 1, cands.length)); return run(true); }
              if (own) { say(t('iptv_try', i + 1, cands.length)); return native(); }
            }
            failed();
          });
          if (Hls.Events.MANIFEST_PARSED) hls.on(Hls.Events.MANIFEST_PARSED, () => { if (v === mine) pmark('manifest'); });
          hls.loadSource(cd.url);
          hls.attachMedia(mine);
        };
        pmark('engine_pick', {x: 'hls', host: cd.url});
        run(false);
      } else { pmark('engine_pick', {x: cd.kind === 'file' ? 'video' : 'video_hls', host: cd.url}); mine.src = cd.url; }
      pmark('src_set');
      const pl = mine.play && mine.play();
      if (pl && pl.catch) pl.catch(() => {});
    }
    if (id && cands.length) {
      try { TN.noteHistory({key: 'ch:' + id, label: name, play: streamsOf(c)[0] || '', thumb: TN.httpsOnly(c.logo) || ''}); } catch (e) {}
    }
    built = true;
    if (failedEarly) allFailed();
  }

  function badge(c, dead) {
    if (c.kodi_only) return t('iptv_b_site');
    if (dead) return t('iptv_dead');
    if (c.proto || c.drm) return 'Kodi';
    if (!streamsOf(c).length) return (c.mako || []).length ? 'LIVE' : c.yt ? t('iptv_b_yt') : t('iptv_b_http');
    return 'LIVE';
  }
  const cardCh = new WeakMap();                              // 11.8.0: a channel card -> its channel (barsAgain)
  function chCard(c, epg, ctx) {
    const dead = isDead(c);
    const el = TN.card(c.logo || 'icon.png', shown(c), (c.cls === 'Mine' && c.group) || t('grp_' + c.cls) || c.group, () => open(c, ctx),
                       'wide logo' + (c.kodi_only || dead ? ' dim' : ''), badge(c, dead));
    if (epg) { const b = epg.bar(c); if (b.childNodes.length) el.append(b); }
    cardCh.set(el, c);
    return el;
  }
  // 11.8.0: the now / next lines of the cards drawn in grid g, set again in place: every minute (they kept the
  // programme of the moment the page was drawn), and when a guide came in late (the viewer's own XMLTV guides, a
  // playlist's url-tvg: the whole list was drawn again, and the focus of a remote fell off the card it was on)
  function barsAgain(g, epg) {
    if (!epg || !g) return;
    for (const el of Array.from(g.children)) {
      const c = cardCh.get(el);
      if (!c) continue;
      const old = el.querySelector('.epgbar'), b = epg.bar(c);
      if (old) { if (b.childNodes.length) old.replaceWith(b); else old.remove(); } else if (b.childNodes.length) el.append(b);
    }
  }
  function style() {
    if (document.getElementById('iptv-style')) return;
    const s = document.createElement('style');
    s.id = 'iptv-style';
    s.textContent = '.iptv-player iframe{width:100%;aspect-ratio:16/9;border:0;display:block;background:#000}.iptv-status{min-height:1.4em}' +
      '.iptv-more{margin-top:8px}.iptv-more .btn{font-size:.9em}.iptv-src form{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0;align-items:center}' +
      '.iptv-src input[type=text],.iptv-src input[type=url],.iptv-src input[type=password]{flex:1 1 220px;min-width:0}.iptv-src .hrow{display:flex;gap:10px;align-items:center;justify-content:space-between}' +
      '.iptv-src .hrow span{overflow-wrap:anywhere;text-align:start}.iptv-src label.btn{cursor:pointer}';
    document.head.append(s);
  }

  // ---- the world by country (iptv-org's country list, names in the viewer's language)
  // 11.11.0: the list was kept with the names of the language it was first read in (a language switch in Settings kept
  // the old names) and a failed answer (an HTTP error) was kept as an empty list until a reload: the raw rows are kept
  // (only a good answer), the names are made in the viewer's language each time
  let countries = null, countryRaw = null, countryLang = '';
  async function countryList() {
    if (!countryRaw) {
      const r = await fetch('https://iptv-org.github.io/api/countries.json');
      if (!r.ok) throw new Error('countries ' + r.status);
      const rows = await r.json();
      countryRaw = (Array.isArray(rows) ? rows : []).filter((c) => c && /^[A-Z]{2}$/.test(c.code));
      countries = null;
    }
    if (!countries || countryLang !== TN.lang()) {
      let dn = null;
      try { dn = new Intl.DisplayNames([TN.lang()], {type: 'region'}); } catch (e) {}
      countryLang = TN.lang();
      countries = countryRaw.map((c) => ({code: c.code, flag: c.flag || '', name: (dn && dn.of(c.code)) || c.name || c.code}))
        .sort((a, b) => (a.code === 'IL' ? -1 : b.code === 'IL' ? 1 : a.name.localeCompare(b.name, TN.lang())));
    }
    return countries;
  }

  // ---- Live TV > Sources (the build's iptv.edit_sources): free lists on / off, own M3U lists, guide addresses
  const compactRows = (rows) => rows.map((x) => { const a = Object.assign(M3.rowAttrs(x.attrs), (x.opts || []).some((o) => /license_key/i.test(o)) ? {drm: '1'} : {}); return [x.name, x.url, TN.httpsOnly(x.logo) || '', x.group || ''].concat(Object.keys(a).length ? [a] : []); });
  async function pageSources(ctx) {
    style();
    const view = TN.view();
    const box = document.createElement('div');
    box.className = 'iptv-src';
    view.append(box);
    const epg = await TN.provider('epg').catch(() => null);
    if (!ctx.current()) return;
    const draw = () => {
      box.innerHTML = '';
      // free lists
      const p1 = document.createElement('div');
      p1.className = 'panel';
      p1.innerHTML = `<h2>${esc(t('iptv_src_free'))}</h2>`;
      const off = offLists(), list1 = document.createElement('div');
      list1.className = 'hlist';
      Object.keys(LISTS).forEach((k) => {
        const row = document.createElement('div');
        row.className = 'hrow';
        row.innerHTML = `<span dir="auto">${esc(t('iptv_l_' + k))}</span>`;
        const b = TN.button('btn ghost', t(off.includes(k) ? 'iptv_src_off' : 'iptv_src_on'), () => {
          const o = offLists();
          TN.put(OFF, o.includes(k) ? o.filter((x) => x !== k) : o.concat([k]));
          draw();
        });
        b.setAttribute('aria-pressed', String(!off.includes(k)));
        row.append(b);
        list1.append(row);
      });
      p1.append(list1);
      // own playlists
      const p2 = document.createElement('div');
      p2.className = 'panel';
      p2.innerHTML = `<h2>${esc(t('iptv_src_own'))}</h2>`;
      const own = ownLists(), list2 = document.createElement('div');
      list2.className = 'hlist';
      own.forEach((o, i) => {
        const row = document.createElement('div');
        row.className = 'hrow';
        const a = document.createElement('a');
        a.href = '#/live/own:' + i; a.dir = 'auto'; a.textContent = o.name + (o.rows ? ' (' + o.rows.length + ')' : '');
        row.append(a, TN.button('btn ghost', t('iptv_src_del'), () => {
          if (o.rows) bigDo('readwrite', (st) => st.delete(o.name));
          TN.put(OWN, ownLists().filter((x, j) => j !== i));
          Object.keys(cache).filter((k) => k.startsWith('own:')).forEach((k) => delete cache[k]);
          draw();
        }));
        list2.append(row);
      });
      xtreamLists().forEach((o, i) => {                     // accounts added in My sources: shown here, changed there
        const row = document.createElement('div');
        row.className = 'hrow';
        const a = document.createElement('a'), b = document.createElement('a');
        a.href = '#/live/own:' + (own.length + i); a.dir = 'auto'; a.textContent = o.name;
        b.className = 'btn ghost'; b.href = '#/mysources'; b.textContent = t('iptv_src_ms');
        row.append(a, b);
        list2.append(row);
      });
      if (!own.length && !list2.childNodes.length) list2.innerHTML = `<p class="hint">${esc(t('iptv_src_none'))}</p>`;
      const f = document.createElement('form');
      f.innerHTML = `<input type="text" name="n" dir="auto" maxlength="40" placeholder="${esc(t('iptv_src_name'))}" aria-label="${esc(t('iptv_src_name'))}">` +
        `<input type="url" name="u" dir="ltr" placeholder="${esc(t('iptv_src_url'))}" aria-label="${esc(t('iptv_src_url'))}">` +
        `<button class="btn" type="submit">${esc(t('iptv_src_add'))}</button>` +
        `<label class="btn ghost">${esc(t('iptv_src_file'))}<input type="file" name="f" accept=".m3u,.m3u8,.gz,.txt,audio/x-mpegurl,text/plain,application/gzip" hidden></label>` +
        '<span class="hint" role="status"></span>';
      const say = (x) => { f.lastChild.textContent = x; };
      const save = async (name, rows, url, cut) => {
        if (!rows.length) return say(t('iptv_src_empty'));
        const entry = url ? {name, url} : {name, rows: compactRows(rows.slice(0, ROWS))};
        const before = ownLists().filter((x) => (url ? x.url !== url : !(x.rows && x.name === name)));      // the same list again = a newer copy
        if (before.length >= CAP) return say(t('iptv_src_full', CAP));
        let lists = before.concat([entry]), kept = rows.length;
        if (entry.rows && !(await keepBig(name, rows))) kept = entry.rows.length;
        try { TN.put(OWN, lists); } catch (e) {}
        if (ownLists().length !== lists.length && entry.rows) {            // too large for this browser's storage: keep fewer
          entry.rows = entry.rows.slice(0, 600);
          kept = 600;
          lists = before.concat([entry]);
          TN.put(OWN, lists);
        }
        Object.keys(cache).filter((k) => k.startsWith('own:')).forEach((k) => delete cache[k]);
        draw();
        const s2 = box.querySelector('form span[role=status]');
        if (s2) s2.textContent = cut && kept >= rows.length ? t('iptv_src_cut', rows.length) : kept < rows.length ? t('iptv_src_kept', kept, rows.length) : t('iptv_src_ok', rows.length);
      };
      f.onsubmit = async (e) => {
        e.preventDefault();
        const name = f.n.value.trim(), url = f.u.value.trim();
        if (M3.isPortal(url)) return say(t('iptv_src_portal'));
        if (!name || !(/^https:\/\/\S+$/i.test(url) || (httpOk() && /^http:\/\/\S+$/i.test(url)))) return say(t('iptv_src_bad'));
        say('…');
        try { const x = await readList(url, name); await save(name, x.rows, url, x.cut); } catch (er) { say(er.code === 'cors' ? er.message : t('iptv_src_fail', er.message)); }
      };
      // 5.6: Xtream Codes (server + user name + password) -> the panel's own M3U and XMLTV addresses
      const xf = document.createElement('form');
      xf.innerHTML = `<b>Xtream Codes</b> <input type="url" name="s" dir="ltr" placeholder="${esc(t('iptv_x_server'))}" aria-label="${esc(t('iptv_x_server'))}">` +
        `<input type="text" name="u" dir="ltr" autocomplete="off" placeholder="${esc(t('iptv_x_user'))}" aria-label="${esc(t('iptv_x_user'))}">` +
        `<input type="password" name="p" dir="ltr" autocomplete="off" placeholder="${esc(t('iptv_x_pass'))}" aria-label="${esc(t('iptv_x_pass'))}">` +
        `<button class="btn" type="submit">${esc(t('iptv_src_add'))}</button><span class="hint" role="status"></span>`;
      xf.onsubmit = async (e) => {
        e.preventDefault();
        const x = M3.xtream(xf.s.value, xf.u.value, xf.p.value);
        const sayX = (m) => { xf.lastChild.textContent = m; };
        if (!x) return sayX(t('iptv_src_bad'));
        if (!/^https:/i.test(x.m3u) && !httpOk()) return sayX(t('iptv_x_http'));           // a browser may not read http from an https page
        sayX('…');
        try {
          const l = await readList(x.m3u, 'Xtream');
          await save('Xtream ' + new URL(x.m3u).hostname, l.rows, x.m3u, l.cut);
          if (epg && epg.addSource) { try { await epg.addSource(x.xml); } catch (er) { /* the channels are there; the guide can be added by hand */ } }
          sayX(t('iptv_x_ok'));
        } catch (er) { sayX(er.code === 'cors' ? er.message : t('iptv_src_fail', er.message)); }
      };
      setTimeout(() => { if (f.isConnected) f.after(xf); }, 0);
      f.f.onchange = async () => {
        const file = f.f.files && f.f.files[0];
        if (!file) return;
        const part = {};
        try { const text = await M3.readText(file, 0, part); await save(f.n.value.trim() || file.name.replace(/(\.m3u8?)?(\.gz)?$/i, ''), parseM3u(text), '', part.cut); }
        catch (er) { say(er.code === 'big' ? t('iptv_src_big', M3.LIMIT / 1048576) : t('iptv_src_fail', er.message)); }
      };
      p2.append(list2, f);
      // guide addresses
      const p3 = document.createElement('div');
      p3.className = 'panel';
      p3.innerHTML = `<h2>${esc(t('iptv_src_epg'))}</h2>`;
      if (epg) {
        const list3 = document.createElement('div');
        list3.className = 'hlist';
        const states = epg.ownState();
        epg.sources().forEach((u) => {
          const row = document.createElement('div');
          row.className = 'hrow';
          row.innerHTML = `<span dir="ltr">${esc(u)}<br><small class="hint" dir="auto">${esc((states[u] || {}).text || '…')}</small></span>`;
          row.append(TN.button('btn ghost', t('iptv_src_del'), () => { epg.removeSource(u); draw(); }));
          list3.append(row);
        });
        const g = document.createElement('form');
        g.innerHTML = `<input type="url" name="u" dir="ltr" placeholder="${esc(t('iptv_src_epg_url'))}" aria-label="${esc(t('iptv_src_epg_url'))}">` +
          `<button class="btn" type="submit">${esc(t('iptv_src_add'))}</button>` +
          `<label class="btn ghost">${esc(t('iptv_src_epg_file'))}<input type="file" name="f" accept=".xml,.gz,.xmltv,text/xml" hidden></label><span class="hint" role="status"></span>`;
        g.onsubmit = async (e) => {
          e.preventDefault();
          if (!epg.addSource(g.u.value)) { g.lastChild.textContent = t('iptv_src_bad'); return; }
          g.lastChild.textContent = '…';
          await epg.loadOwn(true);
          if (ctx.current()) draw();
        };
        g.f.onchange = async () => {
          const file = g.f.files && g.f.files[0];
          if (!file) return;
          try {
            const text = await M3.readText(file);
            const r = epg.addText(text);
            g.lastChild.textContent = t('epg_own_ok', r.channels, r.programmes);
          } catch (er) { g.lastChild.textContent = t('epg_own_fail', er.message); }
        };
        p3.append(list3, g);
        if (epg.sources().length && !Object.keys(states).length) epg.loadOwn().then(() => { if (ctx.current() && document.body.contains(box)) draw(); });
      }
      // stream check
      const p4 = document.createElement('div');
      p4.className = 'panel';
      p4.innerHTML = `<h2>${esc(t('iptv_src_check'))}</h2><p class="hint">${esc(t('iptv_src_check_txt'))}</p>`;
      p4.append(TN.button('btn ghost', t('iptv_src_clear'), (e) => { TN.put(PROBE_KEY, {}); e.target.textContent = t('iptv_src_cleared'); }));
      box.append(p1, p2, p3, p4);
      box.insertAdjacentHTML('beforeend', `<p class="hint">${esc(t('iptv_src_note'))}${TN.settings.helper && TN.settings.helper() ? '' : ' ' + esc(t('iptv_why_helper'))}</p>`);
    };
    draw();
  }

  const SPECIAL = ['countries', 'favs', 'guide', 'sources'];
  async function render(arg, ctx) {
    const [first = '', second = ''] = String(arg || '').split('/');
    const start = TN.settings.get('live', 'tn');
    const known = (k) => k === 'tn' || !!LISTS[k] || SPECIAL.includes(k) || k.startsWith('c:') || (k.startsWith('own:') && !!allOwn()[parseInt(k.slice(4), 10)]);
    const list = known(first) ? first : (start === 'tn' || LISTS[start] ? start : 'tn');
    const grp = second.startsWith('g:') ? second.slice(2) : '';
    TN.page('live');
    style();
    const names = {}, off = offLists();
    ['tn'].concat(Object.keys(LISTS).filter((k) => !off.includes(k) || k === list)).forEach((k) => { names[k] = t('iptv_l_' + k); });
    allOwn().forEach((o, i) => { names['own:' + i] = o.name; });
    TN.chips([['favs', '★ ' + t('iptv_favs')], ['guide', t('iptv_guide')]].concat(Object.entries(names))
               .concat([['countries', t('iptv_countries')], ['sources', '⚙ ' + t('iptv_sources')]]),
             list.startsWith('c:') ? 'countries' : list, (k) => TN.go('#/live/' + k));
    const view = TN.view();
    if (list === 'sources') return pageSources(ctx);
    if (list === 'countries') {
      const sk = TN.skeleton();
      const rows = await countryList().catch(() => []);
      if (!ctx.current()) return;
      sk.remove();
      const box = document.createElement('div');
      box.className = 'chips';
      rows.forEach((c) => { const a = document.createElement('a'); a.className = 'chip'; a.href = '#/live/c:' + c.code; a.textContent = (c.flag ? c.flag + ' ' : '') + c.name; box.append(a); });
      const h = document.createElement('h2');
      h.textContent = t('iptv_world');
      view.append(h, box);
      if (!rows.length) view.insertAdjacentHTML('beforeend', `<p class="msg">${esc(t('iptv_load_fail'))}</p>`);
      return;
    }
    const sk = TN.skeleton(12, 'wide');
    let data, epg;
    try {
      [data, epg] = await Promise.all([list === 'favs' ? favChannels().then((items) => ({items, http: 0})) : load(list === 'guide' ? 'tn' : list),
                                       TN.provider('epg').catch(() => null)]);
    } catch (e) {
      if (!ctx.current()) return;
      sk.remove();
      view.insertAdjacentHTML('beforeend', `<p class="msg">${esc(e && e.code ? e.message : t('iptv_load_fail'))}</p>`);
      view.append(TN.button('btn', t('iptv_retry'), () => TN.route()));
      return;
    }
    // 11.8.0: the viewer's own guides are read in the background (not awaited: the list does not wait for them);
    // when they come, the cards' guide lines (or the guide grid) are set again
    let ownLate = null;
    if (epg) { await epg.ready(); if (epg.sources().length) ownLate = epg.loadOwn(); }
    if (!ctx.current()) return;
    sk.remove();
    let items = data.items;
    if (list === 'guide') {
      const favs = await favChannels().catch(() => []);
      if (!ctx.current()) return;
      const all = items.concat(favs.filter((f) => !f.key));
      const h = document.createElement('h2');
      h.textContent = t('iptv_guide');
      view.append(h);
      if (epg) {
        const gr = epg.grid(view, all, {onPlay: (c) => open(c, {list: all, index: all.indexOf(c)}), name: shown});
        // 11.8.0: the grid was drawn before the viewer's own guides came, and never again
        if (ownLate && gr && gr.redraw) ownLate.then(() => { const a = document.activeElement; if (ctx.current() && !(a && a.closest && a.closest('.epgg'))) gr.redraw(); }).catch(() => {});
      } else view.insertAdjacentHTML('beforeend', `<p class="msg">${esc(t('iptv_load_fail'))}</p>`);
      return;
    }
    if (list === 'tn') items = items.filter((c) => !c.kodi_only).concat(items.filter((c) => c.kodi_only));
    // an own list is filtered by its own groups (addressed by place: a group name may hold any sign)
    const mine = list.startsWith('own:') ? [...new Set(items.map((c) => (c.cls === 'VOD' ? t('grp_VOD') : c.group)))].filter(Boolean) : null;
    if (mine && mine.length > 1) TN.chips([['', t('iptv_all')]].concat(mine.map((g, i) => ['~' + i, g])), grp, (g) => TN.go('#/live/' + list + (g ? '/g:' + g : '')));
    const present = mine ? [] : GROUPS.filter((g) => items.some((c) => c.cls === g));
    if (present.length > 1) {
      TN.chips([['', t('iptv_all')]].concat(present.map((g) => [g, t('grp_' + g)])), grp,
               (g) => TN.go('#/live/' + list + (g ? '/g:' + g : '')));
    }
    const grpName = mine ? mine[parseInt(grp.slice(1), 10)] || '' : grp ? t('grp_' + grp) : '';
    if (mine && grpName) items = items.filter((c) => (c.cls === 'VOD' ? t('grp_VOD') : c.group) === grpName);
    else if (grp && !mine) items = items.filter((c) => c.cls === grp);
    const tools = document.createElement('div');
    tools.className = 'links';
    const filter = document.createElement('input');
    filter.type = 'search'; filter.placeholder = t('iptv_filter'); filter.setAttribute('aria-label', t('iptv_filter')); filter.dir = 'auto';
    const status = document.createElement('span');
    status.className = 'hint'; status.setAttribute('role', 'status');
    tools.append(filter);
    tools.append(TN.button('btn ghost', t('iptv_check'), async (e) => {
      e.target.disabled = true;
      const n = await checkAll(items, (d, all) => { status.textContent = t('iptv_checking', d, all); });
      e.target.disabled = false;
      if (ctx.current()) { status.textContent = t('iptv_checked', n); draw(); }
    }));
    tools.append(status);
    view.append(tools);
    const title = list === 'favs' ? t('iptv_favs') : list.startsWith('c:') ? ((countries || []).find((c) => c.code === list.slice(2)) || {}).name || list.slice(2) : names[list] || list;
    const g = TN.section(title + (grpName ? ' · ' + grpName : ''), items.length);
    // 6.5.1: a long list (a country, an own playlist: hundreds to 3000 rows) is no longer rebuilt card by card in the
    // live page on every typed letter. The search text of each channel is made once; typing waits 180 ms; the cards
    // are built off the page in slices of 120 (the first one at once, so a short list draws exactly as before), and a
    // newer pass cancels an older one.
    const hay = new Map(items.map((c) => [c, [c.name, c.name_he].concat(c.names || []).filter(Boolean).join('\n').toLowerCase()]));
    let run = 0, near = null;
    function draw() {
      const me = ++run, q = filter.value.trim().toLowerCase();
      const hit = items.filter((c) => !q || hay.get(c).includes(q));
      const order = hit.filter((c) => !isDead(c)).concat(hit.filter(isDead));         // dead ones last
      g.innerHTML = '';
      g.classList.toggle('big', order.length > 60);
      if (!hit.length) { g.innerHTML = `<p class="msg">${esc(list === 'favs' && !q ? t('iptv_favs_none') : t('none'))}</p>`; return; }
      const STEP = 120;
      const part = (from) => {
        if (me !== run || (from && !g.isConnected)) return;
        const frag = document.createDocumentFragment();
        for (let i = from; i < Math.min(from + STEP, order.length); i++) frag.append(chCard(order[i], epg, {list: order, index: i}));
        g.append(frag);
        if (from + STEP >= order.length) return;
        // the next slice only when the viewer comes near the end: 100,000 cards at once choke a TV box
        const last = g.lastElementChild;
        if (typeof IntersectionObserver !== 'function' || !last) { setTimeout(() => part(from + STEP), 0); return; }
        if (near) near.disconnect();
        near = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) { near.disconnect(); part(from + STEP); } }, {rootMargin: '1500px'});
        near.observe(last);
      };
      part(0);
    }
    let ft = 0;
    filter.addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(draw, 180); });
    draw();
    // 11.8.0: a guide that comes late sets the cards' guide lines again in place (draw() rebuilt every card: the focus fell off)
    if (epg && epg.loadMore && data.guides && data.guides.length) epg.loadMore(data.guides).then((n) => { if (n && ctx.current() && g.isConnected) barsAgain(g, epg); }).catch(() => {});
    if (epg && ownLate) ownLate.then(() => { if (ctx.current() && g.isConnected) barsAgain(g, epg); }).catch(() => {});
    if (epg) {
      const bt = setInterval(() => { if (!ctx.current() || !g.isConnected) { clearInterval(bt); return; } if (!document.hidden) { epg.ready(); barsAgain(g, epg); } }, 60000);   // (ready(): reads a newer guide file now and then)
    }
    if (data.http) view.insertAdjacentHTML('beforeend', `<p class="hint">${esc(t('iptv_http', data.http))}</p>`);
    if (list === 'tn' && items.some((c) => c.kodi_only)) view.insertAdjacentHTML('beforeend', `<p class="hint">${esc(t('iptv_why_idan'))}</p>`);
  }
  TN.registerPage('live', render);

  // a history row of a channel ('ch:il:<key>' / 'ch:<address>') opens the sheet with failover
  if (TN.addHistoryHandler) {
    TN.addHistoryHandler((entry) => {
      const key = String((entry && entry.key) || '');
      if (!key.startsWith('ch:')) return false;
      const id = key.slice(3);
      if (id.startsWith('il:')) { load('tn').then((d) => { const c = d.items.find((x) => x.key === id.slice(3)); if (c) open(c, {list: d.items, index: d.items.indexOf(c)}); }).catch(() => {}); return true; }
      if (!/^https?:\/\//i.test(id)) return false;
      const secure = /^https:/i.test(id);
      open({name: entry.label || id, logo: TN.httpsOnly(entry.thumb) || '', group: '', cls: 'Other', urls: secure ? [id] : [], http: secure ? [] : [id], url: secure ? id : ''});
      return true;
    });
  }

  // 7.1: the channels of the viewer's own lists that the TV search leaves out: stations (radio="true") and channels
  // whose every link (urls + http) the My sources check found broken. Pure (unit-tested: t_iptv_filter)
  function ownSkip(own, bad) {
    return (own || []).flatMap((d) => (d && d.items) || []).filter((c) => {
      if (c.radio) return true;
      if (!bad || !bad.size) return false;
      const all = (c.urls || []).concat(c.http || []);
      return all.length > 0 && all.every((u) => bad.has(u));
    });
  }
  TN.registerProvider('iptv', {
    kinds: ['search'], label: t('iptv_label'),
    async search(q, opts = {}) {
      const n = String(q || '').trim().toLowerCase();
      if (n.length < 2) return [];
      const ids = ['tn', 'il'].concat(allOwn().map((o, i) => 'own:' + i));
      const lists = await Promise.all(ids.map((l) => load(l).catch(() => ({items: []}))));
      // 7.1: the viewer's own playlists are also My sources - their stations (radio="true") and the links its check
      // found broken are shown there (radio / hidden with the reason), not here as TV channels
      let bad = null;
      if (ids.length > 2 && typeof TN.providerOn === 'function' && TN.providerOn('mysources')) {
        try {
          const M = await TN.provider('mysrc');
          bad = M && M.brokenUrls ? M.brokenUrls() : null;
          // 7.1.1: playlists checked before 7.1 have no broken list yet - re-checked once in the background (bounded)
          if (M && M.recheckStale) Promise.resolve(M.recheckStale()).catch(() => null);
        } catch (e) { bad = null; }
      }
      const seen = new Set(), out = [];
      const skip = new Set(ownSkip(lists.slice(2), bad));
      for (const c of lists.flatMap((d) => d.items)) {
        const hit = [c.name, c.name_he].concat(c.names || []).some((x) => x && x.toLowerCase().includes(n));
        const k = normKey(c.name);
        if (!hit || seen.has(k) || skip.has(c)) continue;
        seen.add(k);
        out.push({title: shown(c), sub: t('live'), img: c.logo || '', kind: 'live', score: c.name.toLowerCase() === n ? 1 : 0.6, open: () => open(c)});
        if (out.length >= (opts.limit || 20)) break;
      }
      return out;
    },
    open, load, favChannels, close: stopPlaying, fetchText, keepBig,
    // one address (My sources, a favourite) in this player, with its engines for MPEG-TS / DASH / http
    openUrl(name, url, logo) { const c = merge([{name: name || url, url: String(url || ''), logo: logo || '', group: '', attrs: {}}], '', false).items[0]; return c ? open(c) : null; },
    // by the build's channel key ('kan11') - for favourites / history / the home row of another module
    async openKey(key) { const d = await load('tn'); const c = d.items.find((x) => x.key === key); if (c) open(c, {list: d.items, index: d.items.indexOf(c)}); return !!c; },
  });
  // tests
  TN.registerProvider('iptv_lib', {kinds: [], makoFresh, ownSkip, parseM3u, merge, classify, displayName, probe, checkAll, isDead, isRestream, isPaidIl, norm,
                                   tnChannel, addExtras, candidates, ytEmbed, helperHls, makoAsk, makoStream, makoResolve, makoGet, readList, allOwn, fileRows, LISTS, countryList});
})(self.TN);
