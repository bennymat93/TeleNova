'use strict';
// BN Stream Web 5.0 - the shell: layout per device (phone tab bar, tablet / desktop rail, TV rail), Home with hero and
// rows, the title page, sheets, toasts, the focus / remote engine, settings, and the module registry (MODULES.md).
// Plain logic lives in shell_core.js (tested in node). Sources: TMDb with the viewer's or the account's key, Internet
// Archive, the build's own Israeli channel table, free iptv-org channels, radio-browser. No unlicensed sources.
// The same users, history, favourites and search history as the Kodi build (store.js, in the build's shapes), and,
// when the viewer connects a Telegram account, the build's continuous sync (websync.js + tg.js). See README.md.
// Syntax: ES2019 at most in this file (old TV browsers); version.js shows a plain panel when even that fails.
// 7.0.1: in a browser TAB (iPhone Safari 26 and others) the page must not run under the status bar: with
// viewport-fit=cover Safari draws its blurred glass edge over our top bar, so Back and the user button could not be
// seen or tapped (owner's screenshot 03/12). Cover stays only for the installed app (home-screen PWA) and our shells.
(function () {
  try {
    const app = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || /TeleNovaApp\//.test(navigator.userAgent || '');
    if (app) return;
    const m = document.querySelector('meta[name="viewport"]');
    if (m && /viewport-fit=cover/.test(m.content)) m.setAttribute('content', m.content.replace(/,?\s*viewport-fit=cover/, ''));
  } catch (e) { /* the page keeps its viewport */ }
})();
const L = {
  he: {home: 'תפריט ראשי', back: 'חזרה לתפריט הראשי', movies: 'סרטים', tv: 'סדרות', live: 'טלוויזיה', radio: 'רדיו',
       favs: 'מועדפים', history: 'היסטוריה', users: 'משתמשים', bn: 'BN Stream', settings: 'הגדרות', search: 'חיפוש בכל המקורות...', results: 'תוצאות עבור',
       none: 'לא נמצאו תוצאות', loading: 'טוען...', trailer: 'טריילר', archive: 'צפייה חינם ב-Internet Archive',
       app: 'פתח באפליקציית BN Stream', ch: 'ערוצים', ia: 'Internet Archive', titles: 'סרטים וסדרות', stations: 'תחנות',
       all: 'הכל', fav_add: '♡ הוסף למועדפים', fav_rm: '♥ הסר מהמועדפים', favs_none: 'עדיין אין מועדפים. לחצו ♡ בכל סרט, ערוץ או תחנה.',
       popular: 'הפופולריים', trendM: 'סרטים חמים השבוע', trendT: 'סדרות חמות השבוע', classics: 'סרטים קלאסיים',
       series_classic: 'סדרות קלאסיות', play: 'נגן', stop: 'עצור',
       sub: {movies: 'סרטים קלאסיים מלאים', tv: 'סדרות טלוויזיה', live: 'ערוצים חיים חינמיים', radio: 'תחנות מכל העולם',
             favs: 'מה ששמרתם', history: 'מה שנפתח לאחרונה', users: 'לכל אחד הרשימות שלו', bn: 'האפליקציה המלאה', settings: 'שפה, תצוגה ועוד'},
       lists: {tn: 'ערוצי ישראל · BN Stream', il: 'ישראל', he: 'עברית', ru: 'רוסית', en: 'אנגלית', kids: 'ילדים', docs: 'תעודה', news: 'חדשות', music: 'מוזיקה'},
       countries: {IL: 'ישראל', RU: 'רוסיה', US: 'ארה"ב', GB: 'בריטניה', FR: 'צרפת', DE: 'גרמניה', UA: 'אוקראינה', top: 'הכי מושמעות'},
       genres: {Comedy: 'קומדיה', Drama: 'דרמה', Horror: 'אימה', Western: 'מערבון', 'Science Fiction': 'מדע בדיוני',
                'Film Noir': 'פילם נואר', Animation: 'אנימציה', Silent: 'אילם', '@soviet': 'קולנוע סובייטי'},
       sorts: {popular: 'הנצפים ביותר', top: 'המדורגים ביותר', new: 'נוספו לאחרונה'}, f_sort: 'מיון', f_genre: 'סוגה', f_decade: 'עשור', f_lang: 'שפה', f_style: 'סגנון', f_country: 'מדינה',
       ialangs: {English: 'אנגלית', Russian: 'רוסית', French: 'צרפתית', German: 'גרמנית', Spanish: 'ספרדית', Italian: 'איטלקית'},
       rtags: {news: 'חדשות ודיבור', pop: 'פופ ולהיטים', rock: 'רוק', classical: 'קלאסית', jazz: 'ג׳אז', 'world middle east': 'מזרח תיכון', kids: 'ילדים', jewish: 'יהדות'},
       s_lang: 'שפה', s_theme: 'ערכת צבעים', t_auto: 'לפי המכשיר', t_dark: 'כהה', t_light: 'בהירה',
       s_live: 'רשימת ערוצים בפתיחה', s_radio: 'מדינת רדיו בפתיחה', s_clear: 'מחיקת המועדפים', s_cleared: 'המועדפים נמחקו',
       s_family: 'סינון תוכן למשפחה', s_family_txt: 'פעיל תמיד: תכנים למבוגרים מסוננים מ-Internet Archive.',
       s_store: 'ההגדרות והמועדפים נשמרים בדפדפן הזה בלבד.',
       bn_txt: 'BN Stream ב-Kodi היא האפליקציה המלאה לטלוויזיה: נגן שמנגן כל קובץ (MKV, HEVC, AC3), ערוצי Idan+ ורשימות הערוצים של המכשיר, והכול בשלט אחד. גרסת הדפדפן חולקת איתה משתמשים, היסטוריה, מועדפים והמשך צפייה.',
       bn_kodi: 'התקנה ב-Kodi (מאגר NovaTV)', bn_android: 'אנדרואיד (64 ביט)', bn_android32: 'אנדרואיד (32 ביט)',
       bn_win: 'Windows', bn_guide: 'מדריך למשתמש', bn_kodi_how: 'ב-Kodi: הגדרות ← מנהל קבצים ← הוספת מקור ← https://bennymat93.github.io/TeleNova/ ← הרחבות ← התקנה מקובץ zip'},
  en: {home: 'Main menu', back: 'Back to main menu', movies: 'Movies', tv: 'Series', live: 'Live TV', radio: 'Radio',
       favs: 'Favorites', history: 'History', users: 'Users', bn: 'BN Stream', settings: 'Settings', search: 'Search all sources...', results: 'Results for',
       none: 'Nothing found', loading: 'Loading...', trailer: 'Trailer', archive: 'Watch free on Internet Archive',
       app: 'Open in the BN Stream app', ch: 'Channels', ia: 'Internet Archive', titles: 'Movies & series', stations: 'Stations',
       all: 'All', fav_add: '♡ Add to favorites', fav_rm: '♥ Remove from favorites', favs_none: 'No favorites yet. Press ♡ on any film, channel or station.',
       popular: 'Popular', trendM: 'Trending movies', trendT: 'Trending series', classics: 'Classic films',
       series_classic: 'Classic series', play: 'Play', stop: 'Stop',
       sub: {movies: 'Full classic films', tv: 'TV series', live: 'Free live channels', radio: 'Stations worldwide',
             favs: 'What you saved', history: 'Recently opened', users: 'Everyone has their own lists', bn: 'The full app', settings: 'Language, display and more'},
       lists: {tn: 'Israeli channels · BN Stream', il: 'Israel', he: 'Hebrew', ru: 'Russian', en: 'English', kids: 'Kids', docs: 'Documentary', news: 'News', music: 'Music'},
       countries: {IL: 'Israel', RU: 'Russia', US: 'USA', GB: 'UK', FR: 'France', DE: 'Germany', UA: 'Ukraine', top: 'Most played'},
       genres: {Comedy: 'Comedy', Drama: 'Drama', Horror: 'Horror', Western: 'Western', 'Science Fiction': 'Sci-fi',
                'Film Noir': 'Film noir', Animation: 'Animation', Silent: 'Silent', '@soviet': 'Soviet cinema'},
       sorts: {popular: 'Most watched', top: 'Top rated', new: 'Recently added'}, f_sort: 'Sort', f_genre: 'Genre', f_decade: 'Decade', f_lang: 'Language', f_style: 'Style', f_country: 'Country',
       ialangs: {English: 'English', Russian: 'Russian', French: 'French', German: 'German', Spanish: 'Spanish', Italian: 'Italian'},
       rtags: {news: 'News & talk', pop: 'Pop & hits', rock: 'Rock', classical: 'Classical', jazz: 'Jazz', 'world middle east': 'Middle East', kids: 'Kids', jewish: 'Jewish'},
       s_lang: 'Language', s_theme: 'Theme', t_auto: 'Device', t_dark: 'Dark', t_light: 'Light',
       s_live: 'Channel list on open', s_radio: 'Radio country on open', s_clear: 'Clear favorites', s_cleared: 'Favorites cleared',
       s_family: 'Family filter', s_family_txt: 'Always on: adult uploads are filtered from Internet Archive.',
       s_store: 'Settings and favorites are kept in this browser only.',
       bn_txt: 'BN Stream in Kodi is the full TV app: a player for every file (MKV, HEVC, AC3), the Idan+ channels and the channel lists of the device, all with one remote. The browser version shares its users, history, favourites and resume points.',
       bn_kodi: 'Install in Kodi (NovaTV repository)', bn_android: 'Android (64-bit)', bn_android32: 'Android (32-bit)',
       bn_win: 'Windows', bn_guide: 'User guide', bn_kodi_how: 'In Kodi: Settings → File manager → Add source → https://bennymat93.github.io/TeleNova/ → Add-ons → Install from zip file'},
  ru: {home: 'Главное меню', back: 'Назад в главное меню', movies: 'Фильмы', tv: 'Сериалы', live: 'ТВ', radio: 'Радио',
       favs: 'Избранное', history: 'История', users: 'Пользователи', bn: 'BN Stream', settings: 'Настройки', search: 'Поиск по всем источникам...', results: 'Результаты для',
       none: 'Ничего не найдено', loading: 'Загрузка...', trailer: 'Трейлер', archive: 'Смотреть бесплатно в Internet Archive',
       app: 'Открыть в BN Stream', ch: 'Каналы', ia: 'Internet Archive', titles: 'Фильмы и сериалы', stations: 'Станции',
       all: 'Все', fav_add: '♡ В избранное', fav_rm: '♥ Убрать из избранного', favs_none: 'Пока пусто. Нажмите ♡ у фильма, канала или станции.',
       popular: 'Популярное', trendM: 'Популярные фильмы', trendT: 'Популярные сериалы', classics: 'Классика кино',
       series_classic: 'Классические сериалы', play: 'Играть', stop: 'Стоп',
       sub: {movies: 'Полные классические фильмы', tv: 'Телесериалы', live: 'Бесплатные каналы', radio: 'Станции мира',
             favs: 'Сохранённое', history: 'Недавно открытое', users: 'У каждого свои списки', bn: 'Полное приложение', settings: 'Язык, вид и другое'},
       lists: {tn: 'Каналы Израиля · BN Stream', il: 'Израиль', he: 'Иврит', ru: 'Русский', en: 'Английский', kids: 'Детям', docs: 'Документальные', news: 'Новости', music: 'Музыка'},
       countries: {IL: 'Израиль', RU: 'Россия', US: 'США', GB: 'Великобритания', FR: 'Франция', DE: 'Германия', UA: 'Украина', top: 'Популярные'},
       genres: {Comedy: 'Комедия', Drama: 'Драма', Horror: 'Ужасы', Western: 'Вестерн', 'Science Fiction': 'Фантастика',
                'Film Noir': 'Нуар', Animation: 'Мультфильмы', Silent: 'Немое кино', '@soviet': 'Советское кино'},
       sorts: {popular: 'Самые просматриваемые', top: 'Лучшие по рейтингу', new: 'Недавно добавленные'}, f_sort: 'Сортировка', f_genre: 'Жанр', f_decade: 'Десятилетие', f_lang: 'Язык', f_style: 'Стиль', f_country: 'Страна',
       ialangs: {English: 'Английский', Russian: 'Русский', French: 'Французский', German: 'Немецкий', Spanish: 'Испанский', Italian: 'Итальянский'},
       rtags: {news: 'Новости и разговор', pop: 'Поп и хиты', rock: 'Рок', classical: 'Классика', jazz: 'Джаз', 'world middle east': 'Ближний Восток', kids: 'Детям', jewish: 'Еврейское'},
       s_lang: 'Язык', s_theme: 'Тема', t_auto: 'Как на устройстве', t_dark: 'Тёмная', t_light: 'Светлая',
       s_live: 'Список каналов при открытии', s_radio: 'Страна радио при открытии', s_clear: 'Очистить избранное', s_cleared: 'Избранное очищено',
       s_family: 'Семейный фильтр', s_family_txt: 'Всегда включён: материалы для взрослых из Internet Archive отфильтрованы.',
       s_store: 'Настройки и избранное хранятся только в этом браузере.',
       bn_txt: 'BN Stream в Kodi - полное ТВ-приложение: плеер для любых файлов (MKV, HEVC, AC3), каналы Idan+ и списки каналов устройства, всё одним пультом. Браузерная версия делит с ним пользователей, историю, избранное и точки продолжения.',
       bn_kodi: 'Установка в Kodi (репозиторий NovaTV)', bn_android: 'Android (64 бит)', bn_android32: 'Android (32 бит)',
       bn_win: 'Windows', bn_guide: 'Руководство', bn_kodi_how: 'В Kodi: Настройки → Файловый менеджер → Добавить источник → https://bennymat93.github.io/TeleNova/ → Дополнения → Установить из zip'},
};
// 3.0: texts added with the all-devices version
// 11.12.0: tmdb_hint / s_store2 said the TMDb key and the site language stay in this browser - both travel with the sync
// (twins 'tmdb', section "web" 'lang'); what stays is the dark/light mode and the display size (twins LOCAL)
const X3 = {
  he: {tmdb: 'מפתח TMDb אישי (רשות)', tmdb_hint: 'עם מפתח חינמי מ-themoviedb.org מתקבל הקטלוג המלא של סרטים וסדרות, בלי שרת. עם סנכרון פעיל המפתח עובר גם למכשירים האחרים שלך.', install: 'התקן כאפליקציה במכשיר הזה'},
  en: {tmdb: 'Your TMDb key (optional)', tmdb_hint: 'A free key from themoviedb.org gives the full movie and series catalogue with no server. With sync on, the key also reaches your other devices.', install: 'Install as an app on this device'},
  ru: {tmdb: 'Ваш ключ TMDb (необязательно)', tmdb_hint: 'Бесплатный ключ с themoviedb.org открывает полный каталог без сервера. При включённой синхронизации ключ попадает и на другие ваши устройства.', install: 'Установить как приложение'},
};
// 4.2: texts added with users, history, the build's channels and the Telegram sync
const X4 = {
  he: {done: 'בוצע', kodi_only: 'מתנגן ב-Kodi בלבד', home_marked: 'המשך צפייה שסימנתי',
       kodi_idan: 'הערוץ הזה משודר דרך Idan+ (תוסף של Kodi לנגני השידור הרשמיים) ולכן אינו זמין בדפדפן. הוא מתנגן באפליקציית BN Stream.',
       kodi_yt: 'הערוץ הזה הוא שידור חי ביוטיוב שהאפליקציה מאתרת בעצמה. הוא מתנגן באפליקציית BN Stream.',
       kodi_pvr: 'זהו ערוץ מרשימת הערוצים של מכשיר Kodi. הוא מתנגן באפליקציית BN Stream באותו מכשיר.',
       kodi_entry: 'הפריט הזה נשמר במכשיר Kodi ואי אפשר לנגן אותו בדפדפן. הוא מתנגן באפליקציית BN Stream.',
       kodi_list_hint: 'ערוצים אפורים משודרים דרך Idan+ או יוטיוב ומתנגנים באפליקציית BN Stream ב-Kodi בלבד.',
       hist_none: 'עדיין אין היסטוריה. מה שתפתחו כאן או ב-BN Stream יופיע כאן.', hist_clear: 'נקה את ההיסטוריה', hist_clear_q: 'למחוק את כל ההיסטוריה? לחצו שוב לאישור',
       sh_clear: 'נקה את היסטוריית החיפושים', sh_remove: 'הסר מההיסטוריה',
       users_about: 'לכל משתמש היסטוריה, מועדפים והיסטוריית חיפושים משלו. עם חיבור לטלגרם הכול מסתנכרן לבד בין כל המכשירים שמחוברים לאותו חשבון.',
       u_main: 'ראשי', u_active: 'פעיל', u_new: 'משתמש חדש', u_name: 'שם המשתמש', u_switch: 'עבור למשתמש הזה', u_rename: 'שנה שם', u_delete: 'מחק משתמש',
       u_delete_q: 'למחוק את המשתמש "%s"? ההיסטוריה, המועדפים והחיפושים שלו יימחקו מכל המכשירים. לחצו שוב לאישור.',
       u_exists: 'כבר יש משתמש בשם הזה', u_now: 'המשתמש הפעיל: %s', u_save: 'שמור', u_cancel: 'ביטול',
       s_user: 'המשתמש הפעיל', s_tmdb_synced: 'כרגע נעשה שימוש במפתח מההגדרות המסונכרנות של החשבון.',
       s_store2: 'בלי חיבור לטלגרם ההגדרות, המשתמשים והרשימות נשמרים בדפדפן הזה בלבד. מצב כהה/בהיר וגודל התצוגה נשארים תמיד בדפדפן הזה.',
       tg_title: 'סנכרון עם BN Stream (טלגרם)',
       tg_about: 'חיבור לחשבון הטלגרם שלכם מסנכרן משתמשים, היסטוריה, מועדפים וחיפושים עם כל מכשירי BN Stream שמחוברים לאותו חשבון, בלי ללחוץ על דבר. המסמך המשותף נשמר חתום ב"הודעות שמורות" של החשבון; שום דבר לא נשלח לשרת אחר.',
       tg_connect: 'חיבור טלגרם', tg_offline: 'לא זמין ללא חיבור לאינטרנט',
       tg_api_about: 'נדרשים ה-API ID וה-API Hash של החשבון (my.telegram.org ← API development tools), או סריקת קוד החיבור ש-BN Stream מציג ב-Kodi. הם נשמרים בדפדפן הזה בלבד.',
       tg_api_id: 'API ID', tg_api_hash: 'API Hash', tg_continue: 'המשך', tg_api_bad: 'API ID הוא מספר, ו-API Hash הוא 32 תווים (0-9, a-f)',
       tg_paired: 'פרטי ה-API התקבלו מקוד החיבור ונשמרו בדפדפן הזה.',
       tg_keep: 'השאר אותי מחובר בדפדפן הזה',
       tg_keep_warn: 'בסימון, הכניסה לטלגרם נשמרת בדפדפן הזה: כל מי שיש לו גישה לפרופיל הדפדפן הזה יוכל להשתמש בחשבון. "התנתקות" מוחקת אותה. בלי הסימון החיבור נשאר רק עד סגירת הלשונית.',
       tg_qr: 'כניסה עם קוד QR', tg_phone: 'כניסה עם מספר טלפון', tg_forget: 'מחק את פרטי ה-API',
       tg_qr_how: 'בטלפון: טלגרם ← הגדרות ← מכשירים ← קישור מכשיר, וסרקו את הקוד. הקוד מתחלף כל חצי דקה.',
       tg_phone_label: 'מספר הטלפון שלך (עם קידומת, למשל ‪052⁠-⁠XXXXXXX‬)', tg_code_label: 'הקוד שנשלח אליכם בטלגרם', tg_code_sms: 'הקוד שנשלח אליכם ב-SMS',
       tg_pass_label: 'סיסמת האימות הדו-שלבי', tg_pass_hint: 'רמז: %s', tg_send: 'שלח', tg_cancel: 'ביטול', tg_wait: 'מתחבר לטלגרם...',
       tg_on: 'מחובר: %s', tg_sync_now: 'סנכרן עכשיו', tg_disconnect: 'התנתקות', tg_disconnect_q: 'להתנתק ולמחוק את הכניסה מהדפדפן הזה? לחצו שוב לאישור',
       tg_last: 'סנכרון אחרון: %s', tg_syncing: 'מסנכרן...', tg_memory: 'החיבור נשמר עד סגירת הלשונית בלבד.',
       tg_nodoc: 'בחשבון עדיין אין מסמך סנכרון. פתחו פעם אחת את BN Stream ב-Kodi כשהוא מחובר לאותו חשבון - הוא יוצר את המסמך, והדפדפן מצטרף לבד.',
       tg_unreadable: 'לא ניתן לקרוא כרגע את מסמך הסנכרון. ננסה שוב בסבב הבא.', tg_other_tab: 'הסנכרון פועל בלשונית אחרת של הדפדפן הזה.',
       tg_logout_fail: 'לא ניתן היה להגיע לטלגרם. הכניסה נמחקה מהדפדפן הזה; כדאי לסיים אותה גם בטלגרם ← הגדרות ← מכשירים.',
       e_code: 'הקוד שגוי. נסו שוב.', e_code_expired: 'תוקף הקוד פג. התחילו מחדש.', e_pass: 'הסיסמה שגויה. נסו שוב.', e_phone: 'מספר הטלפון אינו תקין',
       e_flood: 'יותר מדי ניסיונות. נסו שוב בעוד %s שניות.', tg_link_ok: 'מכשיר נוסף שלכם חובר עכשיו לחשבון הטלגרם (אושר אוטומטית אחרי שחזור גיבוי).', e_api: 'ה-API ID או ה-API Hash שגויים', e_net: 'אין חיבור לטלגרם', e_generic: 'הפעולה נכשלה (%s)',
       e_session: 'הכניסה לטלגרם אינה בתוקף עוד. התחברו מחדש.', e_signup: 'המספר הזה אינו רשום בטלגרם'},
  en: {done: 'Done', kodi_only: 'Plays in Kodi only', home_marked: 'Marked to continue',
       kodi_idan: 'This channel comes through Idan+ (a Kodi add-on for the broadcasters\' official players), so a browser cannot play it. It plays in the BN Stream app.',
       kodi_yt: 'This channel is a YouTube live broadcast that the app finds by itself. It plays in the BN Stream app.',
       kodi_pvr: 'This is a channel of a Kodi device\'s own channel list. It plays in the BN Stream app on that device.',
       kodi_entry: 'This item was saved on a Kodi device and a browser cannot play it. It plays in the BN Stream app.',
       kodi_list_hint: 'Greyed channels come through Idan+ or YouTube and play in the BN Stream app in Kodi only.',
       hist_none: 'No history yet. What you open here or in BN Stream shows up here.', hist_clear: 'Clear the history', hist_clear_q: 'Delete the whole history? Press again to confirm',
       sh_clear: 'Clear the search history', sh_remove: 'Remove from the history',
       users_about: 'Every user has their own history, favourites and search history. With Telegram connected, everything syncs by itself between all devices logged in to the same account.',
       u_main: 'Main', u_active: 'active', u_new: 'New user', u_name: 'User name', u_switch: 'Switch to this user', u_rename: 'Rename', u_delete: 'Delete user',
       u_delete_q: 'Delete the user "%s"? Their history, favourites and searches are removed from every device. Press again to confirm.',
       u_exists: 'A user with this name exists', u_now: 'Active user: %s', u_save: 'Save', u_cancel: 'Cancel',
       s_user: 'Active user', s_tmdb_synced: 'Right now the key from the account\'s synced settings is in use.',
       s_store2: 'Without a Telegram connection, settings, users and lists are kept in this browser only. The dark/light mode and the display size always stay in this browser.',
       tg_title: 'Sync with BN Stream (Telegram)',
       tg_about: 'Connecting your Telegram account syncs users, history, favourites and searches with every BN Stream device logged in to the same account, with nothing to press. The shared document is kept sealed in the account\'s "Saved Messages"; nothing is sent to any other server.',
       tg_connect: 'Connect Telegram', tg_offline: 'Not available offline',
       tg_api_about: 'The account\'s API ID and API Hash are needed (my.telegram.org → API development tools), or scan the pairing code BN Stream shows in Kodi. They are kept in this browser only.',
       tg_api_id: 'API ID', tg_api_hash: 'API Hash', tg_continue: 'Continue', tg_api_bad: 'The API ID is a number and the API Hash is 32 characters (0-9, a-f)',
       tg_paired: 'The API details arrived with the pairing code and are kept in this browser.',
       tg_keep: 'Keep me connected in this browser',
       tg_keep_warn: 'When ticked, the Telegram login is saved in this browser: anyone who can use this browser profile can use the account. "Disconnect" deletes it. Without the tick the connection lasts until the tab is closed.',
       tg_qr: 'Log in with a QR code', tg_phone: 'Log in with a phone number', tg_forget: 'Delete the API details',
       tg_qr_how: 'On your phone: Telegram → Settings → Devices → Link Desktop Device, and scan the code. The code changes every half minute.',
       tg_phone_label: 'Your phone number (with area code, e.g. 052⁠-⁠XXXXXXX)', tg_code_label: 'The code Telegram sent you', tg_code_sms: 'The code sent to you by SMS',
       tg_pass_label: 'Two-step verification password', tg_pass_hint: 'Hint: %s', tg_send: 'Send', tg_cancel: 'Cancel', tg_wait: 'Connecting to Telegram...',
       tg_on: 'Connected: %s', tg_sync_now: 'Sync now', tg_disconnect: 'Disconnect', tg_disconnect_q: 'Log out and delete the login from this browser? Press again to confirm',
       tg_last: 'Last sync: %s', tg_syncing: 'Syncing...', tg_memory: 'The connection is kept until the tab is closed only.',
       tg_nodoc: 'The account has no sync document yet. Open BN Stream in Kodi once while it is logged in to the same account - it creates the document, and the browser joins by itself.',
       tg_unreadable: 'The sync document cannot be read right now. The next round tries again.', tg_other_tab: 'The sync is running in another tab of this browser.',
       tg_logout_fail: 'Telegram could not be reached. The login was deleted from this browser; end it in Telegram → Settings → Devices as well.',
       e_code: 'Wrong code. Try again.', e_code_expired: 'The code has expired. Start again.', e_pass: 'Wrong password. Try again.', e_phone: 'The phone number is not valid',
       e_flood: 'Too many attempts. Try again in %s seconds.', tg_link_ok: 'Another device of yours was just connected to the Telegram account (approved by itself after a backup restore).', e_api: 'The API ID or the API Hash is wrong', e_net: 'No connection to Telegram', e_generic: 'It did not work (%s)',
       e_session: 'The Telegram login is no longer valid. Connect again.', e_signup: 'This number is not registered with Telegram'},
  ru: {done: 'Готово', kodi_only: 'Только в Kodi', home_marked: 'Отмеченное для продолжения',
       kodi_idan: 'Этот канал идёт через Idan+ (дополнение Kodi для официальных плееров каналов), поэтому в браузере он недоступен. Он работает в приложении BN Stream.',
       kodi_yt: 'Этот канал - прямой эфир YouTube, который приложение находит само. Он работает в приложении BN Stream.',
       kodi_pvr: 'Это канал из собственного списка каналов устройства Kodi. Он работает в приложении BN Stream на том устройстве.',
       kodi_entry: 'Этот элемент сохранён на устройстве Kodi, браузер не может его воспроизвести. Он работает в приложении BN Stream.',
       kodi_list_hint: 'Серые каналы идут через Idan+ или YouTube и работают только в приложении BN Stream в Kodi.',
       hist_none: 'Истории пока нет. Здесь появится то, что вы откроете здесь или в BN Stream.', hist_clear: 'Очистить историю', hist_clear_q: 'Удалить всю историю? Нажмите ещё раз для подтверждения',
       sh_clear: 'Очистить историю поиска', sh_remove: 'Убрать из истории',
       users_about: 'У каждого пользователя своя история, избранное и история поиска. С подключённым Telegram всё синхронизируется само между устройствами с одним аккаунтом.',
       u_main: 'Основной', u_active: 'активен', u_new: 'Новый пользователь', u_name: 'Имя пользователя', u_switch: 'Переключиться', u_rename: 'Переименовать', u_delete: 'Удалить пользователя',
       u_delete_q: 'Удалить пользователя «%s»? Его история, избранное и поиски будут удалены со всех устройств. Нажмите ещё раз для подтверждения.',
       u_exists: 'Пользователь с таким именем уже есть', u_now: 'Активный пользователь: %s', u_save: 'Сохранить', u_cancel: 'Отмена',
       s_user: 'Активный пользователь', s_tmdb_synced: 'Сейчас используется ключ из синхронизированных настроек аккаунта.',
       s_store2: 'Без подключения Telegram настройки, пользователи и списки хранятся только в этом браузере. Тёмный/светлый режим и размер интерфейса всегда остаются в этом браузере.',
       tg_title: 'Синхронизация с BN Stream (Telegram)',
       tg_about: 'Подключение вашего аккаунта Telegram синхронизирует пользователей, историю, избранное и поиски со всеми устройствами BN Stream с тем же аккаунтом - ничего нажимать не нужно. Общий документ хранится запечатанным в «Избранном» аккаунта; ни на какой другой сервер ничего не отправляется.',
       tg_connect: 'Подключить Telegram', tg_offline: 'Недоступно без интернета',
       tg_api_about: 'Нужны API ID и API Hash аккаунта (my.telegram.org → API development tools) или сканирование кода подключения, который BN Stream показывает в Kodi. Они хранятся только в этом браузере.',
       tg_api_id: 'API ID', tg_api_hash: 'API Hash', tg_continue: 'Далее', tg_api_bad: 'API ID - число, API Hash - 32 символа (0-9, a-f)',
       tg_paired: 'Данные API получены из кода подключения и сохранены в этом браузере.',
       tg_keep: 'Оставаться подключённым в этом браузере',
       tg_keep_warn: 'С галочкой вход в Telegram сохраняется в этом браузере: любой, у кого есть доступ к этому профилю браузера, сможет пользоваться аккаунтом. «Отключиться» удаляет его. Без галочки подключение действует до закрытия вкладки.',
       tg_qr: 'Войти по QR-коду', tg_phone: 'Войти по номеру телефона', tg_forget: 'Удалить данные API',
       tg_qr_how: 'На телефоне: Telegram → Настройки → Устройства → Подключить устройство, и отсканируйте код. Код меняется каждые полминуты.',
       tg_phone_label: 'Ваш номер телефона (с кодом, например 052⁠-⁠XXXXXXX)', tg_code_label: 'Код, который прислал Telegram', tg_code_sms: 'Код, присланный по SMS',
       tg_pass_label: 'Пароль двухэтапной аутентификации', tg_pass_hint: 'Подсказка: %s', tg_send: 'Отправить', tg_cancel: 'Отмена', tg_wait: 'Подключение к Telegram...',
       tg_on: 'Подключено: %s', tg_sync_now: 'Синхронизировать сейчас', tg_disconnect: 'Отключиться', tg_disconnect_q: 'Выйти и удалить вход из этого браузера? Нажмите ещё раз для подтверждения',
       tg_last: 'Последняя синхронизация: %s', tg_syncing: 'Синхронизация...', tg_memory: 'Подключение действует только до закрытия вкладки.',
       tg_nodoc: 'В аккаунте ещё нет документа синхронизации. Откройте один раз BN Stream в Kodi с тем же аккаунтом - он создаст документ, и браузер присоединится сам.',
       tg_unreadable: 'Документ синхронизации сейчас не читается. Следующая попытка - в следующем круге.', tg_other_tab: 'Синхронизация работает в другой вкладке этого браузера.',
       tg_logout_fail: 'Не удалось связаться с Telegram. Вход удалён из этого браузера; завершите его также в Telegram → Настройки → Устройства.',
       e_code: 'Неверный код. Попробуйте ещё раз.', e_code_expired: 'Срок действия кода истёк. Начните заново.', e_pass: 'Неверный пароль. Попробуйте ещё раз.', e_phone: 'Неверный номер телефона',
       e_flood: 'Слишком много попыток. Повторите через %s с.', tg_link_ok: 'Ещё одно ваше устройство только что подключено к аккаунту Telegram (подтверждено автоматически после восстановления копии).', e_api: 'Неверный API ID или API Hash', e_net: 'Нет связи с Telegram', e_generic: 'Не получилось (%s)',
       e_session: 'Вход в Telegram больше не действует. Подключитесь снова.', e_signup: 'Этот номер не зарегистрирован в Telegram'},
};
const SC = self.ShellCore;                           // shell_core.js: the shell's plain logic (tested in node, t_shell.js)
const SITE = 'https://bennymat93.github.io/TeleNova/';
const TMDB_LANG = {he: 'he-IL', en: 'en-US', ru: 'ru-RU'};
const CONTENT_LANG = {1: 'he-IL', 2: 'en-US', 3: 'ru-RU'};      // the build's "content_lang" setting (0 = follow the interface)
const IMG = 'https://image.tmdb.org/t/p/';
const RADIO = 'https://de1.api.radio-browser.info/json';
// 5.0: the main menu is SC.MENU = [page key, icon id, group] in the Kodi root order (plus YouTube and Topics, which are
// home-screen items in Kodi). Labels are I18N 'm_<key>' / 'ms_<key>'. Kodi settings and System update have no browser
// meaning: 'about' (version, update app, clear cache) replaces them.
const MENU = SC.MENU;
const IS_TV = SC.isTvUA(navigator.userAgent);
const WEB_VERSION = self.WEB_VERSION || '0';           // version.js (the one place it is written)
// 7.0.3 R: safe mode (safe.js counts bad boots; the second in a row opens the next start without background jobs)
const SAFE = !!(self.TNSafe && typeof TNSafe.safe === 'function' && TNSafe.safe());
const HTML = document.documentElement;
// 6.5.1: pinch zoom is allowed (index.html has no maximum-scale). iOS ignores maximum-scale for a pinch but uses it to
// stop its automatic zoom into a focused field, so it is put back there only.
try {
  if (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    const vp = document.querySelector('meta[name="viewport"]');
    if (vp && !/maximum-scale/.test(vp.getAttribute('content') || '')) vp.setAttribute('content', vp.getAttribute('content') + ', maximum-scale=1');
  }
} catch (e) { /* the page works without it */ }
// engines of 2019-2020 (old TV sets): the two newer calls the shell and the modules use
if (!Element.prototype.replaceChildren) {
  Element.prototype.replaceChildren = function () { while (this.lastChild) this.removeChild(this.lastChild); this.append.apply(this, arguments); };
}
if (!Object.fromEntries) Object.fromEntries = (it) => { const o = {}; for (const [k, v] of it) o[k] = v; return o; };

// ---------------------------------------------------------------- per-browser storage (never required)
// 6.5.1: SC.makeSafeStore - a write the browser refuses (storage full, private mode, blocked cookies) is kept in memory
// for this visit AND read back from there; the viewer is told once (after the start: toast and the texts exist then).
let storeWarned = false;
function storeFull() {
  if (storeWarned) return;
  storeWarned = true;
  setTimeout(() => { try { toast(N('core_store_full'), {ms: 9000}); } catch (e) { storeWarned = false; } }, 0);
}
const safeStore = SC.makeSafeStore(() => localStorage, storeFull);
function get(k, d) { try { const v = safeStore.getItem('bn_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
// 7.0.3: a refused write first evicts the disposable caches (TNSafe.repairStorage with the size needed), then retries once
// 9.4.8: a media-server key (Jellyfin / Emby api_key, Plex X-Plex-Token) is never stored outside the sealed token
// store: history, resume, favourites, sync and the error log keep the link without it (My sources adds it at play time)
const scrubKeys = (k, s) => (k === 'mysrc_tokens' || !/api_key=|x-plex-token=|x-emby-token=/i.test(s) ? s
  : s.replace(/\?(?:api_key|x-plex-token|x-emby-token)=[^&#"'\s]*&?/gi, '?').replace(/&(?:api_key|x-plex-token|x-emby-token)=[^&#"'\s]*/gi, ''));
function put(k, v) {
  try {
    const s = scrubKeys(k, JSON.stringify(v));
    // 11.12.0: a write that worked is not written a second time through safeStore (every put wrote the same text
    // twice: the resume table every 5 s of playback, the settings, the caches); only a refused one is retried there
    try { localStorage.setItem('bn_' + k, s); if (safeStore.wrote) { safeStore.wrote('bn_' + k); return; } } catch (e) {
      try { if (self.TNSafe && TNSafe.repairStorage) TNSafe.repairStorage({need: k.length + s.length + 3}); } catch (e2) {}
    }
    safeStore.setItem('bn_' + k, s);
  } catch (e) {}
}
function drop(k) { safeStore.removeItem('bn_' + k); }
// 6.2.0: a changed synced setting / store starts the sync round ~3 s later (tg.js "changed"), like the store's lists.
// Device-only keys (twins.LOCAL) and the Telegram session never do.
function syncedKey(name, key) {
  const TW = window.TNTwins;
  if (!TW || !name) return false;
  if (name === 'cfg') return !!key && !TW.isLocal(key) && !(WS && WS.LOCAL && WS.LOCAL.test(String(key)));
  if (TW.isLocal(name)) return false;
  if (TW.WEB_STORES.includes(name) || name === 'epg_own') return true;
  return TW.TWINS.some((r) => r[0] === 'bn:' + name || r[0].indexOf('bn:' + name + '.') === 0);
}
function syncPoke(name, key) {
  try { if (syncedKey(name, key) && window.TG && window.TG.ready && typeof window.TG.poke === 'function') window.TG.poke(); } catch (e) { /* no sync here */ }
}
// 6.5.1: a first visit takes the first supported language of the browser's list (uk + ru -> Russian, de -> English)
const cfg = Object.assign({lang: SC.pickLang(navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]), theme: 'auto', live: 'tn', radio: 'IL'}, get('cfg', {}));
try { const old = localStorage.getItem('bn_lang'); if (old && !get('cfg', null)) cfg.lang = old; } catch (e) {}
if (!L[cfg.lang]) cfg.lang = 'he';
const t = (k) => L[cfg.lang][k];
// the 5.x texts (i18n.js); falls back to the tables above, so TN.t() reads every text of the app
const I18N = self.I18N;
I18N.setLang(cfg.lang);
I18N.setFallback((k) => { const a = X4[cfg.lang] || X4.en, b = X3[cfg.lang] || X3.en, c = L[cfg.lang]; return k in a ? a[k] : k in b ? b[k] : (typeof c[k] === 'string' ? c[k] : null); });
const N = (k, ...a) => I18N.t(k, ...a);
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const view = $('#view');
const X = (k) => { const a = X4[cfg.lang] || X4.en, b = X3[cfg.lang] || X3.en; return k in a ? a[k] : b[k]; };
const fmt = (k, v) => String(X(k)).replace('%s', () => String(v));       // a function: '$&' in a user's name stays text
// 6.5.1: dates, times and counts follow the app's language, not the browser's (the viewer's own region when it matches)
const LOCALE = {he: 'he-IL', en: 'en-US', ru: 'ru-RU'};
function locale() { const n = String(navigator.language || ''); return n.toLowerCase().indexOf(cfg.lang) === 0 ? n : LOCALE[cfg.lang]; }
const asDate = (d) => (d instanceof Date ? d : new Date(d));
function fmtNum(n) { try { return Number(n || 0).toLocaleString(locale()); } catch (e) { return String(n); } }
function fmtDate(d) { const x = asDate(d); try { return x.toLocaleString(locale()); } catch (e) { return x.toLocaleString(); } }
function fmtTime(d, opts) { const x = asDate(d); try { return x.toLocaleTimeString(locale(), opts); } catch (e) { return x.toLocaleTimeString(); } }
// 11.8.1: AIR start - episodes and seasons that have not aired yet looked like any other, and Play found nothing (owner:
// "a subtle dimming, and settings to change the level and to turn it on/off"). Pure (node: src/qa/web/t_unaired.js):
// a TMDb day ("2026-12-18") or a Cinemeta time -> the viewer's local day; "today" in the device's time zone
// (Asia/Jerusalem when the browser names none). An episode airing today counts as aired from the start of that local day.
const AIR = (function () {
  const LEVELS = {light: 0.75, medium: 0.6, strong: 0.4};
  const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
  const pad = (n) => (n < 10 ? '0' : '') + n;
  function zone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jerusalem'; } catch (e) { return 'Asia/Jerusalem'; } }
  function dayIn(ms, tz) {
    try {
      const p = {};
      new Intl.DateTimeFormat('en-US', {timeZone: tz || zone(), year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(new Date(ms)).forEach((x) => { p[x.type] = x.value; });
      if (/^\d{4}$/.test(p.year) && p.month && p.day) return p.year + '-' + p.month + '-' + p.day;
    } catch (e) { /* an unknown zone or an old engine: the device's own day */ }
    const d = new Date(ms);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  const today = (now, tz) => dayIn(now == null ? Date.now() : now, tz);
  // a date as the viewer's local day ('' = no date): a bare day stays as it is, a time is turned into the local day
  function day(v, tz) {
    const s = String(v == null ? '' : v).trim();
    if (ISO_DAY.test(s)) return s;
    if (!/^\d{4}-\d{2}-\d{2}[T ]/.test(s)) return '';
    // 23/12: Safari's Date.parse gives NaN for "2026-12-23 21:00" (a space, not T): the day was then the source's day,
    // not the viewer's, on every iPhone / iPad / Mac; the T form means the same time in every engine
    let ms = Date.parse(s.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/, '$1T$2'));
    if (isNaN(ms)) ms = Date.parse(s);
    return isNaN(ms) ? s.slice(0, 10) : dayIn(ms, tz);
  }
  const unaired = (v, now, tz) => { const d = day(v, tz); return !!d && d > today(now, tz); };
  // one season's episodes [{n, date}] -> [{off, day}]. An episode with no date: not aired when its season has not
  // aired, or (TMDb) it is after the show's last aired episode, or (no such fact) no later episode has aired
  function episodes(list, o) {
    o = o || {};
    const td = o.today || today(o.now, o.tz), last = o.last || null, sn = Number(o.season);
    const rows = (list || []).map((x) => ({n: Number(x && x.n) || 0, day: day(x && x.date, o.tz)}));
    return rows.map((r) => {
      if (r.day) return {off: r.day > td, day: r.day};
      if (o.seasonOff) return {off: true, day: ''};
      if (last && !isNaN(sn)) return {off: !(sn < last.season || (sn === last.season && r.n <= last.episode)), day: ''};
      return {off: !rows.some((x) => x.n > r.n && x.day && x.day <= td), day: ''};
    });
  }
  // a season {season_number, air_date}: not aired when its first day is after today, or (no date) when it comes after
  // the show's last aired season. o.last: {season, episode} of the last aired episode (TMDb last_episode_to_air)
  function season(s, o) {
    o = o || {};
    const d = day(s && s.air_date, o.tz);
    if (d) return d > (o.today || today(o.now, o.tz));
    const n = Number(s && s.season_number) || 0;
    return !!(o.last && n > 0 && n > o.last.season);
  }
  // the show's last aired episode in TMDb's words -> {season, episode}; a show that has not started (no first day, or a
  // first day after today) -> {0, 0}; unknown -> null
  function lastOf(show, o) {
    o = o || {};
    const l = show && show.last_episode_to_air;
    if (l && l.season_number != null) return {season: Number(l.season_number) || 0, episode: Number(l.episode_number) || 0};
    if (!show) return null;
    const first = day(show.first_air_date, o.tz);
    return first ? (first > (o.today || today(o.now, o.tz)) ? {season: 0, episode: 0} : null)
      : /^(Planned|In Production|Pilot)$/.test(String(show.status || '')) ? {season: 0, episode: 0} : null;
  }
  function label(d, loc) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
    if (!m) return '';
    try { return new Intl.DateTimeFormat(loc, {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'}).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))); } catch (e) { return d; }
  }
  const level = (v) => LEVELS[v] || LEVELS.medium;
  // the two CSS values: the picture's opacity and the (slightly muted) text's; off = both 1
  const vars = (on, lvl) => { const a = on === false ? 1 : level(lvl); return {art: a, text: Math.round((1 - (1 - a) / 2) * 1000) / 1000}; };
  return {LEVELS, zone, today, day, unaired, episodes, season, lastOf, label, level, vars};
})();
// 11.8.1: AIR end
// 11.8.1: the texts of the not-aired mark (the episode says "שודר", a season "שודרה") and of its two settings
I18N.add({
  he: {air_on: 'טרם שודר · %s', air_unknown: 'טרם שודר', air_s_on: 'טרם שודרה · %s', air_s_unknown: 'טרם שודרה',
       air_toast_d: 'הפרק הזה עוד לא שודר (%s)', air_toast: 'הפרק הזה עוד לא שודר',
       set_unaired: 'עמעום פרקים שעוד לא שודרו', set_unaired_txt: 'פרקים ועונות שעוד לא יצאו מוצגים מעט חיוורים, עם תאריך השידור.',
       set_unaired_lvl: 'עוצמת העמעום', set_dim_light: 'קלה', set_dim_medium: 'בינונית', set_dim_strong: 'חזקה'},
  en: {air_on: 'Airs %s', air_unknown: 'Not aired yet', air_s_on: 'Airs %s', air_s_unknown: 'Not aired yet',
       air_toast_d: 'This episode hasn\'t aired yet (%s)', air_toast: 'This episode hasn\'t aired yet',
       set_unaired: 'Dim episodes that haven\'t aired', set_unaired_txt: 'Episodes and seasons that are not out yet are shown slightly faded, with their air date.',
       set_unaired_lvl: 'Dimming level', set_dim_light: 'Light', set_dim_medium: 'Medium', set_dim_strong: 'Strong'},
  ru: {air_on: 'Выход: %s', air_unknown: 'Ещё не в эфире', air_s_on: 'Выход: %s', air_s_unknown: 'Ещё не в эфире',
       air_toast_d: 'Эта серия ещё не вышла (%s)', air_toast: 'Эта серия ещё не вышла',
       set_unaired: 'Приглушать невышедшие серии', set_unaired_txt: 'Серии и сезоны, которые ещё не вышли, показаны чуть бледнее, с датой выхода.',
       set_unaired_lvl: 'Степень приглушения', set_dim_light: 'Слабая', set_dim_medium: 'Средняя', set_dim_strong: 'Сильная'},
});
// the mark's line ("Airs 18 Dec 2026"), the toast of Play on such an episode (11.14.1: the lists no longer show it: no Play there), and the CSS values on the root (no redraw)
const airText = (d, isSeason) => (d ? N(isSeason ? 'air_s_on' : 'air_on', AIR.label(d, locale())) : N(isSeason ? 'air_s_unknown' : 'air_unknown'));
const airToast = (d) => toast(d ? N('air_toast_d', AIR.label(d, locale())) : N('air_toast'), {ms: 3500});
function applyUnaired() {
  const v = AIR.vars(cfg.unaired_dim !== false, cfg.unaired_dim_lvl);
  try { document.documentElement.style.setProperty('--unaired-dim', String(v.art)); document.documentElement.style.setProperty('--unaired-text', String(v.text)); } catch (e) { /* no page */ }
}
// one icon of the sprite in index.html (24 px grid, stroke = currentColor); always decorative: the label is text beside it
const icon = (id, cls) => '<svg class="ico' + (cls ? ' ' + cls : '') + '" aria-hidden="true" focusable="false"><use href="#i-' + id + '" xlink:href="#i-' + id + '"></use></svg>';
// mixed-direction lines (a year, "S02E05", a rating inside Hebrew text): every part is isolated
const bdis = (parts, sep) => parts.filter(Boolean).map((p) => '<bdi>' + esc(p) + '</bdi>').join(sep == null ? ' · ' : sep);
const noGlyph = (s) => String(s).replace(/^[♡♥■↺🔍]\s*/, '');
let liveTimer = null;
function announce(text) {                      // the screen reader's line (a page title, a result count)
  const el = $('#live');
  if (!el) return;
  el.textContent = '';
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => { el.textContent = String(text || ''); }, 60);
}
const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion:reduce)').matches; } catch (e) { return false; } };
let shellName = HTML.getAttribute('data-shell') || 'desktop';
// V10 U2: the new shell behind the flag ui_v10. theme.js sets <html data-ui="v10"> and loads v10.js (self.TNV10) only
// when the flag is on; V10 is null otherwise and every "V10" branch below is skipped (the 9.4.9 behaviour).
const V10 = self.TNV10 && HTML.getAttribute('data-ui') === 'v10' ? self.TNV10 : null;
// 11.6.0: the phone bar has its own list (V10.TABS: the side menu without Favourites)
const RAIL_ITEMS = V10 ? V10.NAV : SC.RAIL, TAB_ITEMS = V10 ? (V10.TABS || V10.NAV) : SC.TABS;
const backHash = (key, arg) => (V10 ? V10.backHash(key, arg, SC) : SC.backHash(key, arg));
const isTvShell = () => shellName === 'tv';
// 11.4.2: a remote is in use even when the shell is not the TV one (a TV box seen as a tablet): the device profile says
// D-pad (<html class="dpad">), or the arrows came first and no pointer was ever seen. Then the TV focus rules apply too:
// something always has the focus, a frame never keeps it, arrows in a text box leave it at its ends.
let keyRemote = false, padOn = false;      // (padOn: a game pad in a computer's browser, below)
const remoteNav = () => isTvShell() || padOn || keyRemote || HTML.classList.contains('dpad');
// 23/12: a computer by its user agent. Linux desktops (Chrome / Firefox / Edge on Ubuntu, Fedora...: "X11; Linux x86_64")
// were not on the list, so the first arrow press before a click there counted as a TV remote: "Switch to the TV layout?"
// popped up and the TV focus rules took over (arrows leaving a text box). X11 with a mouse is a computer; an Android
// browser in desktop mode also says X11, so a set without any fine pointer (a TV box) still counts as a possible TV.
const computerUA = () => {
  const u = navigator.userAgent || '';
  if (/Windows|Macintosh|CrOS/.test(u)) return true;
  if (!/X11/.test(u) || /Android/.test(u)) return false;
  try { return matchMedia('(any-pointer:fine)').matches; } catch (e) { return true; }
};

// ---------------------------------------------------------------- the last input method (<html data-input>)
// 'key' (keyboard / remote), 'pointer' (mouse), 'touch'. Hover styles apply with a pointer only; a page drawn after a
// key press starts with the focus on its first item. Typing in a field is not "keyboard navigation".
const DIR = {ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down'};
let inputMode = 'pointer', sawPointer = false;
// 11.15 INPUT: the focus rules of a remote hold for any key navigation on a set that is not a computer: a car screen
// touched and then driven by its knob (or a tablet's keyboard) lost the focus to the page after every redraw
const keyNav = () => remoteNav() || (inputMode === 'key' && !computerUA());
// V10 U5: an arrow is held down: modules fetched ahead of time wait (compiling the player stopped the picture for 200 ms)
let heldAt = 0;
document.addEventListener('keydown', (e) => { if (e.repeat && DIR[e.key]) heldAt = Date.now(); }, true);
const calm = (fn) => { if (Date.now() - heldAt < 500) setTimeout(() => calm(fn), 300); else fn(); };
function setInput(m) { if (inputMode !== m) { inputMode = m; HTML.setAttribute('data-input', m); } }
// 23/12 (design pass): a touch-only screen (a phone, a tablet, the car) starts in touch mode, so the mouse-only extras
// (row arrows, hover lifts) are not drawn before the first touch; a mouse, keys or a remote switch it as before
try { if (matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches) setInput('touch'); } catch (e) { /* no matchMedia: pointer */ }
// remote "Back": Tizen 10009, webOS 461, Android TV browsers send BrowserBack / GoBack
const isBackKey = (e) => e.key === 'BrowserBack' || e.key === 'GoBack' || e.keyCode === 10009 || e.keyCode === 461;
// 11.1.2: a TV-box remote whose keys come without the standard names (only an Android key code, "Unidentified",
// "Select"): the same key again under its standard name, so the TV navigation below answers it (SC.remoteKey)
let remapped = false;                                  // 11.7.0: a key renamed below is being sent (the held-arrow brake counts it)
{
  const fix = (type) => (e) => {
    if (!e.isTrusted || e.altKey || e.ctrlKey || e.metaKey) return;
    const key = SC.remoteKey(e.key, e.keyCode || e.which);
    if (!key) return;
    e.preventDefault(); e.stopImmediatePropagation();
    // 11.7.0: a held OK of such a remote is one press, as for every other remote (the OK guard below sees only the
    // remote's own events, and this copy clicked again on every repeat: a held OK opened the title, a link, a film)
    if (type === 'keydown' && key === 'Enter' && e.repeat) return;
    // 11.5.2: the copy below is not trusted, so the remote detector never saw these remotes: mark it here
    if (DIR[key] && !sawPointer && !computerUA()) keyRemote = true;
    const a = document.activeElement || document.body;
    let free = true;
    remapped = true;
    try { free = a.dispatchEvent(new KeyboardEvent(type, {key, code: key, repeat: e.repeat, bubbles: true, cancelable: true})); } finally { remapped = false; }
    if (type !== 'keydown' || key !== 'Enter' || !free || a === document.body || !a.click) return;
    if (window.BN_OSK && BN_OSK.isText(a)) BN_OSK.openFor(a); else a.click();
  };
  window.addEventListener('keydown', fix('keydown'), true);
  window.addEventListener('keyup', fix('keyup'), true);
}
let appBack = false;                                   // TNBack() runs (the app's Back on a phone is not "keyboard navigation")
// 11.15 INPUT: the item last under a pointer (a mouse, an air mouse, a pen) or last touched: where the arrows start again
let lastHover = null;
document.addEventListener('keydown', (e) => {
  const was = inputMode;
  if (DIR[e.key] || e.key === 'Tab' || (isBackKey(e) && !appBack)) setInput('key');
  if (DIR[e.key] && e.isTrusted && !sawPointer && !computerUA()) keyRemote = true;
  // 11.15 INPUT: the arrows come back after a pointer (an air mouse on a TV box, a touch on a car screen and then its
  // knob, a mouse on a tablet): when the focus is off the screen (the pointer scrolled the page) or nowhere, the first
  // arrow lands on the item under the pointer (else the first item on the screen); it jumped back to the old place
  if (DIR[e.key] && sawPointer && (was === 'pointer' || was === 'touch') && !e.defaultPrevented && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && resumeAt()) e.preventDefault();
}, true);
function resumeAt() {
  if (popOpen || sheetOpen || extraLayers.length || document.querySelector(OVER)) return false;
  const a = document.activeElement, vw = window.innerWidth, vh = window.innerHeight;
  const onScreen = (el) => { if (!shown(el) || el.tabIndex < 0 || el.classList.contains('skip')) return false; const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw; };
  const none = !a || a === document.body || a === HTML || a === view;
  if (!none && (onScreen(a) || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return false;
  const h = lastHover && lastHover.isConnected && lastHover !== a && onScreen(lastHover) ? lastHover : null;
  const t = h || (none ? null : Array.from(view.querySelectorAll(FOCUSABLE)).find(onScreen));
  return !!t && focusEl(t, true);
}
{
  const hover = (e) => { const t = e.target && e.target.closest ? e.target.closest(FOCUSABLE) : null; if (t && (view.contains(t) || t.closest('#rail,#tabs'))) lastHover = t; };
  document.addEventListener('pointerover', (e) => { if (e.pointerType !== 'touch') hover(e); }, {capture: true, passive: true});
  document.addEventListener('pointerdown', hover, {capture: true, passive: true});
}
let touchT = 0, moved = 0, movedAt = 0;
document.addEventListener('pointerdown', (e) => { sawPointer = true; keyRemote = false; if (e.pointerType === 'touch') touchT = Date.now(); setInput(e.pointerType === 'touch' ? 'touch' : 'pointer'); }, true);
document.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') touchT = Date.now(); }, true);
// V10 INPUT: slow mouse movement adds up over 300 ms, and the mouse ends the touch mode too (a touch laptop); the moves
// a browser makes up after a tap do not count
document.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || inputMode === 'pointer' || Date.now() - touchT < 800) return;
  const now = Date.now();
  if (now - movedAt > 300) moved = 0;
  movedAt = now;
  moved += Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0);
  if (moved > 3) { moved = 0; sawPointer = true; setInput('pointer'); }
}, true);
document.addEventListener('wheel', () => { if (inputMode === 'key') { sawPointer = true; setInput('pointer'); } }, {capture: true, passive: true});
// V10 INPUT: one press of OK = one click. A held key repeats: it went through the title, the link list and into a film
// nobody chose. (On the window, before player.js.) Deleting on our keyboard and typing a space may repeat.
{
  let okAt = 0;
  const isOk = (e) => e.key === 'Enter' || e.key === ' ' || e.keyCode === 13;
  const typingIn = (el) => !!el && (el.tagName === 'TEXTAREA' || el.isContentEditable || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|range|file|color)$/.test(el.type)));
  window.addEventListener('keydown', (e) => {
    if (!e.isTrusted || !isOk(e)) return;
    const now = Date.now(), held = e.repeat || (okAt && now - okAt < 700), a = document.activeElement;
    okAt = now;
    if (!held || (typingIn(a) && (e.key === ' ' || a.tagName !== 'INPUT')) || (a && a.classList && a.classList.contains('osk_del'))) return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  window.addEventListener('keyup', (e) => { if (isOk(e)) okAt = 0; }, true);
  window.addEventListener('blur', () => { okAt = 0; });
}

// V10 INPUT: the whole line of a switch answers a press, not only the 24 px switch
document.addEventListener('click', (e) => {
  const r = e.target.closest && !e.defaultPrevented ? e.target.closest('.setrow,.hr-row,.lb_row') : null;
  if (!r || e.target.closest('a,button,input,select,textarea,label,summary')) return;
  const sw = r.querySelectorAll('input.switch');
  if (sw.length === 1 && !sw[0].disabled && !(window.getSelection && String(window.getSelection()))) sw[0].click();
});

let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; emit('install', null); });
window.addEventListener('appinstalled', () => { installEvt = null; put('install_seen', 1); emit('install', null); });
let hls = null;

// 4.2: the build's document model. Users and each user's lists live in store.js (in the build's shapes), merged by
// syncdoc.js; `synced` is what the account's document lets a browser read (the TMDb key, the metadata language).
const SD = window.SyncDoc, WS = window.WebSync.make(SD), store = window.Store.make(safeStore, SD, {session: (() => { try { return window.sessionStorage; } catch (e) { return null; } })()});
window.TNStore = store;                            // 7.1: users_ui.js (window.TNUsersAcl) works on this store
store.migrate();                               // the 3.x favourites of this browser become the first user's
// resume points (player.js / sources.js keep them in 'player_resume') travel inside the active user's history entries
// as Kodi's 'progress' field (syncdoc with_progress / progress_points), so "continue watching" crosses devices.
// The device profile, providers_off and tg_pins stay in this browser: Kodi has no such synced fields.
{
  const rawData = store.data, rawPut = store.putData, RES = 'player_resume';
  store.data = (uid) => {
    const d = rawData(uid);
    if (uid === store.current()) d.history = SD.with_progress(d.history, get(RES, {}) || {});
    return d;
  };
  store.putData = (uid, d, silent) => {
    if (d && uid === store.current()) {
      const mine = get(RES, {}) || {}, from = SD.progress_points(d.history);
      let n = 0;
      for (const k of Object.keys(from)) {
        const cur = mine[k], p = from[k];
        if (cur && Number(cur.at) >= p.at) continue;
        if (p.d && p.t >= p.d * 0.95) { if (cur) { delete mine[k]; n++; } continue; }
        mine[k] = p;
        n++;
      }
      if (n) put(RES, mine);
    }
    return rawPut(uid, d, silent);
  };
}
let synced = get('synced', {}) || {};
// a picture address that came from a list (maybe from another device): https or this site only, safe inside url("")
function cssUrl(u) {
  try {
    const x = new URL(String(u || ''), document.baseURI);
    if (x.protocol !== 'https:' && x.origin !== location.origin) return '';
    return 'url("' + x.href.replace(/["'\\()\s]/g, (c) => encodeURIComponent(c)) + '")';
  } catch (e) { return ''; }
}
const httpsOnly = SC.httpsOnly;
// Pictures are lazy: paint() only remembers the address; one shared observer loads it when the element comes near the
// screen, after a probe confirmed that it loads. A dead logo or favicon leaves the placeholder (class noimg), never
// an empty box. No address (or the app icon) = the placeholder at once.
const picOk = new Set();
// 11.8.0: the set of addresses known to load grew with every picture seen in a session (a TV left open for days);
// past 2000 it starts over (a forgotten address is only probed again)
const picSeen = (u) => { if (picOk.size >= 2000) picOk.clear(); picOk.add(u); };
function loadPic(el) {
  const u = el._pic, css = u && cssUrl(u);
  if (!u) return;
  if (!css) { el.classList.add('noimg'); return; }
  if (el._sharp) { if (picOk.has(u)) el.style.backgroundImage = css; else loadSharp(el, u); return; }
  // 28/12: a TMDb poster at the size the box really draws (picFit); the given address is the fallback
  const list = [picFit(u, el), u].filter((x, i, a) => a.indexOf(x) === i), hit = list.find((x) => picOk.has(x));
  if (hit) { el.style.backgroundImage = cssUrl(hit); if (window.TNCine) TNCine.plate(el, u); return; }
  const next = (i) => {
    if (el._pic !== u) return;
    if (i >= list.length) { el.style.backgroundImage = ''; el.classList.add('noimg'); return; }
    const v = list[i], im = new Image();
    im.onload = () => picShown(im, () => { picSeen(v); if (el._pic === u) { el.classList.remove('noimg'); el.style.backgroundImage = cssUrl(v); el.classList.add('pic-in'); if (window.TNCine) TNCine.plate(el, u, im); } });
    im.onerror = () => next(i + 1);
    try { im.src = new URL(v, document.baseURI).href; } catch (e) { next(i + 1); }
  };
  next(0);
}
// 9.4.7: the sharpest copy that suits the card: TMDB by box width x dpr (picFitW, 28/12: w92 .. w780), YouTube
// maxres -> sd -> hq (a missing maxres answers a 120 px grey still, so it counts as a miss); the first that loads wins,
// the given URL is the last resort. A soft pulse shows while it loads.
function sharpList(u, w) {
  const out = [];
  let m = /^(https:\/\/image\.tmdb\.org\/t\/p\/)w\d+(\/.+)$/.exec(u);
  if (m) out.push(picFitW(u, w));                    // 28/12: the size the box draws (was: never under w342)
  m = /^(https:\/\/i\d?\.ytimg\.com\/(?:vi_webp|vi)\/[\w-]{11}\/)(?:mq|hq|sd|maxres)?default(\.\w+)/.exec(u);
  if (m) out.push(m[1] + 'maxresdefault.jpg', m[1] + 'sddefault.jpg', m[1] + 'hqdefault.jpg');
  out.push(u);
  return out.filter((x, i) => out.indexOf(x) === i);
}
// 11.12.0: the copy that won for an address and a width is kept (at most 500), so a result list drawn again (every
// new source in the hub) shows it at once instead of asking maxres / sd / hq again (a missing maxres = one 404 per card)
const sharpWon = new Map();
function loadSharp(el, u) {
  const list = sharpList(u, (el.getBoundingClientRect && el.getBoundingClientRect().width) || el.clientWidth || 200), won = sharpWon.get(list[0] + '|' + u);
  if (won && picOk.has(won)) { el.classList.remove('ld', 'noimg'); el.style.backgroundImage = cssUrl(won); return; }
  el.classList.add('ld');
  const next = (i) => {
    if (el._pic !== u) return;
    if (i >= list.length) { el.classList.remove('ld'); el.style.backgroundImage = ''; el.classList.add('noimg'); return; }
    const v = list[i], im = new Image();
    im.onload = () => {
      if (/ytimg\.com/.test(v) && im.naturalWidth <= 120 && i < list.length - 1) { next(i + 1); return; }
      picSeen(v);
      if (sharpWon.size >= 500) sharpWon.clear();
      sharpWon.set(list[0] + '|' + u, v);
      if (el._pic === u) { el.classList.remove('ld', 'noimg'); el.style.backgroundImage = cssUrl(v); el.classList.add('pic-in'); }
    };
    im.onerror = () => next(i + 1);
    im.src = v;
  };
  next(0);
}
const picIO = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
  for (const en of entries) if (en.isIntersecting) { picIO.unobserve(en.target); loadPic(en.target); }
}, {rootMargin: '400px'}) : null;
function paint(el, u) {
  if (!el) return;
  if (picIO) picIO.unobserve(el);
  u = String(u || '');
  el.style.backgroundImage = '';
  el.classList.remove('pic-in');
  if (!u || u === 'icon.png') { el._pic = ''; el.classList.add('noimg'); return; }
  el.classList.remove('noimg');
  el._pic = u;
  if (picIO) picIO.observe(el); else loadPic(el);
}
// 11.15: the device pixels a poster really gets (devicePixelRatio x the fit's zoom: a car at 0.8 needs less, a 4K
// monitor scaled 1.33 more), capped by the device preset (a 2 GB box: w342) and by data saver
const TMDB_W = ['w92', 'w154', 'w185', 'w342', 'w500', 'w780'];
const posterSize = () => {
  const f = fitRes, w = (window.innerWidth || HTML.clientWidth) * (f ? f.remScale || 1 : 1);
  let s = SC.posterSize(shellName, f ? f.posterDpr : window.devicePixelRatio || 1, w);
  const cap = (c) => { if (c && TMDB_W.indexOf(s) > TMDB_W.indexOf(c) && TMDB_W.indexOf(c) >= 0) s = c; };
  if (f) cap(f.poster);
  try { const ff = window.TNFit && TNFit.facts0(); if (ff && ff.saveData) cap(shellName === 'phone' ? 'w185' : 'w342'); } catch (e) { /* no facts */ }
  return s;
};
const tmdbImg = (p, size) => (p ? IMG + (size === 'auto' ? posterSize() : size || 'w342') + p : '');
// 28/12 (owner: "a realistic look"): every picture as sharp as its box really draws it (a 145 px phone card at dpr 3 got
// w342 for 436 device px: soft), never more than that (a 96 px search result needs w154, not w342), decoded off the
// main thread before it shows (no hitch in a scrolling row), faded in; and the colour of the artwork for the light
// around it (a title card, a hero's scrim).
// picFit(u, el): a TMDb w92..w780 address -> the smallest size >= the box's device pixels x 1.1 (the TV focus growth,
// the hover lean). Caps: the device preset (a 2 GB box: w342), data saver, lite (no larger than posterSize()).
const TMDB_PW = [92, 154, 185, 342, 500, 780];
const pxOf = (sz) => Number(String(sz || '').slice(1)) || 780;
function picCap() {
  let c = 780;
  if (fitRes && fitRes.poster) c = Math.min(c, pxOf(fitRes.poster));
  try { const ff = window.TNFit && TNFit.facts0(); if (ff && ff.saveData) c = Math.min(c, shellName === 'phone' ? 185 : 342); } catch (e) { /* no facts */ }
  if (HTML.classList.contains('lite')) c = Math.min(c, pxOf(posterSize()));
  return c;
}
function picFit(u, el, cap) { return el && el.getBoundingClientRect ? picFitW(u, el.getBoundingClientRect().width, cap) : u; }
function picFitW(u, bw, cap) {
  const m = /^(https:\/\/image\.tmdb\.org\/t\/p\/)w(\d+)(\/.+)$/.exec(String(u || ''));
  if (!m || TMDB_PW.indexOf(Number(m[2])) < 0 || !(bw > 8)) return u;
  const need = bw * (window.devicePixelRatio || 1) * 1.1, lim = cap || picCap();
  let w = TMDB_PW.find((x) => x >= need) || 780;
  if (w > lim) w = TMDB_PW.filter((x) => x <= lim).pop() || 92;
  return m[1] + 'w' + w + m[3];
}
// a backdrop: w780 / w1280, the full-size original only for a hero wider than 1536 device pixels (w1280 + 20 %) on a capable screen
// (not the TV: a 4K bitmap per hero swap; not lite / data saver)
function backFit(u) {
  const m = /^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:w780|w1280)(\/.+)$/.exec(String(u || ''));
  if (!m) return u;
  const need = (window.innerWidth || 1280) * (window.devicePixelRatio || 1) * 0.9;     // a hero sits inside the rail / gutters
  let lean = HTML.classList.contains('lite') || shellName === 'tv';
  try { const ff = window.TNFit && TNFit.facts0(); if (ff && ff.saveData) lean = true; } catch (e) { /* no facts */ }
  return m[1] + (need <= 860 ? 'w780' : need <= 1536 || lean ? 'w1280' : 'original') + m[2];
}
// the picture is decoded before it is shown (Image.decode where the engine has it)
function picShown(im, show) {
  let p = null;
  try { p = im.decode ? im.decode() : null; } catch (e) { p = null; }
  if (p && p.then) p.then(show, show); else show();
}
// ambMix(rgba bytes) -> "r,g,b": the artwork's colour weighted to its vivid pixels, kept a dim light (saturation
// .25-.7, lightness .2-.42), so a tint never fights the text over it. ambient(el, url) puts it on el as --amb-rgb
// (+ .amb) from the w92 copy (CORS; a refused read leaves the house colours). Not on lite / data saver.
function ambMix(d) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i + 3 < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const R = d[i], G = d[i + 1], B = d[i + 2], mx = Math.max(R, G, B), mn = Math.min(R, G, B), sat = mx ? (mx - mn) / mx : 0;
    const k = 0.12 + sat * sat * (mx / 255);
    r += R * k; g += G * k; b += B * k; n += k;
  }
  if (!n) return '';
  r /= n * 255; g /= n * 255; b /= n * 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l0 = (mx + mn) / 2, dl = mx - mn;
  let h = 0, s = dl ? dl / (1 - Math.abs(2 * l0 - 1)) : 0;
  if (dl) h = mx === r ? ((g - b) / dl) % 6 : mx === g ? (b - r) / dl + 2 : (r - g) / dl + 4;
  h = (h * 60 + 360) % 360;
  s = dl ? Math.min(0.7, Math.max(0.25, s)) : 0;
  const l = Math.min(0.42, Math.max(0.2, l0)), c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  const q = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return q.map((v) => Math.round((v + m) * 255)).join(',');
}
const ambSeen = new Map();
function ambient(el, u) {
  const m = /^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:w\d+|original)(\/.+)$/.exec(String(u || ''));
  if (!el || !m || HTML.classList.contains('lite')) return;
  try { const ff = window.TNFit && TNFit.facts0(); if (ff && ff.saveData) return; } catch (e) { /* no facts */ }
  const src = m[1] + 'w92' + m[2];
  const put = (c) => { if (el._amb === src && c) { el.style.setProperty('--amb-rgb', c); el.classList.add('amb'); } };
  el._amb = src;
  if (ambSeen.has(src)) { put(ambSeen.get(src)); return; }
  const im = new Image();
  im.crossOrigin = 'anonymous';
  im.onload = () => {
    let c = '';
    try { const cv = document.createElement('canvas'); cv.width = 12; cv.height = 18; const x = cv.getContext('2d'); x.drawImage(im, 0, 0, 12, 18); c = ambMix(x.getImageData(0, 0, 12, 18).data); } catch (e) { c = ''; }
    if (ambSeen.size >= 300) ambSeen.clear();
    ambSeen.set(src, c); put(c);
  };
  im.src = src;
}

// ---------------------------------------------------------------- sources
const tmdbLang = () => CONTENT_LANG[synced.content_lang] || TMDB_LANG[cfg.lang];
const tmdbKey = () => String(cfg.tmdb || synced.tmdb_key || synced.tmdb_token || '').trim();
// TMDb with the viewer's own key, else the household's from the synced settings: the full catalogue with no server.
// No key = an error with code 'need-key' (the pages show "add a TMDb key", not "nothing found").
// 6.5.1: fetchT(url, opt, ms, read) - a request that gives up after `ms` (15 s), the body read included (`read(r)`
// runs inside the timed window: a stalled line can hang after the headers). So a page reaches its "could not load /
// try again" state instead of staying on "loading". Without AbortController (old TV engines) it is a plain fetch.
async function fetchT(url, opt, ms, read) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const tm = ctl ? setTimeout(() => ctl.abort(), ms || 15000) : 0;
  try {
    const r = await fetch(url, ctl ? Object.assign({}, opt, {signal: ctl.signal}) : (opt || {}));
    return read ? await read(r) : r;
  } finally { clearTimeout(tm); }
}
async function tmdb(path, params) {
  const key = tmdbKey();
  if (!key) { const e = new Error('no tmdb'); e.code = 'need-key'; throw e; }
  const qs = new URLSearchParams(Object.assign({language: tmdbLang()}, params || {}));
  const bearer = key.length > 40;
  if (!bearer) qs.set('api_key', key);
  return fetchT('https://api.themoviedb.org/3' + path + '?' + qs, bearer ? {headers: {Authorization: 'Bearer ' + key}} : {}, 15000, (r) => {
    if (!r.ok) { const e = new Error('TMDb ' + r.status); e.status = r.status; if (r.status === 401) e.code = 'need-key'; throw e; }
    return r.json();
  });
}
// what a failed request is, for TN.state: no connection, no key, or a plain error
const errKind = (e) => (navigator.onLine === false ? 'offline' : e && e.code === 'need-key' ? 'need-key' : 'error');
// same family filter as the Kodi add-on (resources/lib/ia.py)
const ADULT = '(naturis* OR nudis* OR nude OR nudity OR erot* OR porn* OR sex OR sexy OR xxx OR adult OR softcore OR hentai OR эрот* OR порн* OR секс* OR нудис* OR עירום OR ארוט*)';
// same list as the add-on's '@soviet' (exact subject phrases: loose words pulled in war documentaries)
const SOVIET = '(' + ['Soviet film', 'Soviet films', 'Soviet cinema', 'Soviet movie', 'Soviet animation', 'советский фильм', 'советское кино']
  .map((s) => `subject:("${s}")`).concat(['мосфильм', 'ленфильм', 'Mosfilm', 'Lenfilm', 'союзмультфильм', 'Soyuzmultfilm'].map((s) => `subject:(${s})`)).join(' OR ') + ')';
// 6.7.0: an Internet Archive item plays here only when its licenseurl is Public Domain / Creative Commons, or it is in a curated
// public-domain collection (the same rule as watch.js archiveKeep and the add-on's ia.py; t_watch.js checks they agree)
const IA_PD = [];                                   // curated PD collections: none confirmed yet (ia.py CURATED_PD)
const iaOpen = (d, col) => /^https?:\/\/(www\.)?creativecommons\.org\/(publicdomain\/(zero|mark)\/|licenses\/)/i.test(String([].concat((d && d.licenseurl) || '')[0] || '').trim()) ||
  [].concat((d && d.collection) || [], col || []).some((c) => IA_PD.includes(String(c)));
const SORTS = {popular: 'downloads desc', top: 'avg_rating desc', new: 'addeddate desc'};
async function archive({q = '', collection = 'feature_films', subject = '', rows = 40, sort = 'popular', decade = '', language = ''} = {}) {
  q = q.replace(/[:()[\]{}"^~*?\\/!+-]/g, ' ').trim();
  const what = subject === '@soviet' ? SOVIET : q ? `title:(${q})` : `collection:${collection}` + (subject ? ` AND subject:("${subject}")` : '');
  const extra = (decade ? ` AND year:[${decade} TO ${+decade + 9}]` : '') + (language ? ` AND language:(${language})` : '') +
                (sort === 'top' ? ' AND num_reviews:[3 TO 100000]' : '');      // "top rated" needs a few reviews to mean anything
  const qs = new URLSearchParams({q: `${what}${extra} AND mediatype:movies AND NOT subject:${ADULT} AND NOT title:${ADULT}`, rows, output: 'json'});
  qs.append('sort[]', SORTS[sort] || SORTS.popular);
  ['identifier', 'title', 'year', 'licenseurl', 'collection'].forEach((f) => qs.append('fl[]', f));
  return fetchT('https://archive.org/advancedsearch.php?' + qs, null, 15000, async (r) => {
    if (!r.ok) throw new Error('archive ' + r.status);
    return (await r.json()).response.docs.filter((d) => iaOpen(d, collection));   // 6.7.0: PD / CC only (watch.js archiveKeep)
  });
}
// 'tn' is the build's own Israeli table (channels_il.json, made from livefail.py by src/qa/web/gen_channels.py)
const LISTS = {tn: '', il: 'countries/il', he: 'languages/heb', ru: 'languages/rus', en: 'languages/eng',
               kids: 'categories/kids', docs: 'categories/documentary', news: 'categories/news', music: 'categories/music'};
function parseM3u(text) {
  const out = [], seen = new Set();
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#EXTINF')) {
      const attr = (k) => (line.match(new RegExp(k + '="([^"]*)"')) || [])[1] || '';
      const name = line.slice(line.lastIndexOf('",') > 0 ? line.lastIndexOf('",') + 2 : line.lastIndexOf(',') + 1).trim();
      cur = {name, logo: attr('tvg-logo'), group: attr('group-title').split(';')[0].replace(/^Undefined$/, '')};
    } else if (cur && line && !line.startsWith('#')) {
      if (line.startsWith('https://') && !seen.has(line)) { seen.add(line); out.push(Object.assign({}, cur, {url: line})); }
      cur = null;
    }
  }
  return out;
}
const chCache = {};
// 6.2.1: the promise is kept, so two pages asking at once share one fetch and one parse (a failure is not kept)
function channels(list) {
  if (!chCache[list]) chCache[list] = loadChannels(list).catch((e) => { delete chCache[list]; throw e; });
  return chCache[list];
}
async function loadChannels(list) {
  if (list === 'tn') {
    const rows = await fetchT('channels_il.json', null, 15000, (r) => { if (!r.ok) throw new Error('channels ' + r.status); return r.json(); });
    // direct https streams play here; Idan+ and YouTube-live channels are listed too, marked "plays in Kodi"
    return (rows.map((c) => ({key: c.key, name: c.name, name_he: c.name_he || '', names: c.names || [], logo: httpsOnly(c.logo) || (/^media\/[\w.\/-]+$/.test(c.logo || '') ? c.logo : ''), group: 'BN Stream',
                                            urls: (c.urls || []).filter(httpsOnly), url: (c.urls || []).filter(httpsOnly)[0] || '', kodi_only: !!c.kodi_only, why: c.why || ''})));
  }
  if (!LISTS[list]) return [];
  // (30 s: languages/eng is several MB - a slow but moving download on a TV is not cut off)
  return parseM3u(await fetchT(`https://iptv-org.github.io/iptv/${LISTS[list]}.m3u`, null, 30000, (r) => { if (!r.ok) throw new Error('channels ' + r.status); return r.text(); }));
}
async function stations(cc, q, tag) {
  const path = tag ? `/stations/bytagexact/${encodeURIComponent(tag)}?` + new URLSearchParams({limit: 120, hidebroken: true, order: 'clickcount', reverse: true})
    : q ? '/stations/search?' + new URLSearchParams({name: q, limit: 60, hidebroken: true, order: 'clickcount', reverse: true})
    : cc === 'top' ? '/stations/topclick/80?hidebroken=true'
      : `/stations/bycountrycodeexact/${cc}?` + new URLSearchParams({limit: 120, hidebroken: true, order: 'clickcount', reverse: true});
  // browsers block http audio on an https page: https streams only
  return fetchT(RADIO + path, null, 15000, async (r) => {
    if (!r.ok) throw new Error('radio ' + r.status);
    return (await r.json()).filter((s) => (s.url_resolved || '').startsWith('https://'));
  });
}

// ---------------------------------------------------------------- favourites and history (the active user's, in the build's shapes)
// item: {kind, id, label, extra, img}. kinds: movie / series (TMDb id), radio (station id, extra = stream) as the build
// writes them; web_ia (Internet Archive id), web_channel ('il:<key>' or a stream address, extra = logo), web_yt /
// web_ytc (YouTube video / channel, yt.js) are the browser's own - the build keeps and syncs them without showing them.
function toggleFav(item, quiet) {
  const was = store.isFav(item.kind, item.id);
  if (was) store.removeFav(item.kind, item.id);
  else { store.addFav(item.kind, item.id, item.label, item.extra || ''); if (item.img) store.setArt(item.kind, item.id, item.img); }
  if (!quiet) toast(N(was ? 'core_fav_removed' : 'core_fav_added'), {kind: 'ok', action: {label: N('core_undo'), onClick: () => { toggleFav(item, true); emit('favs', item); }}});
  emit('favs', item);
  return !was;
}
function favButton(item) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn ghost favbtn';
  const label = () => {
    const on = store.isFav(item.kind, item.id);
    b.innerHTML = icon('heart') + '<span class="favlabel">' + esc(noGlyph(t(on ? 'fav_rm' : 'fav_add'))) + '</span>';
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.setAttribute('aria-label', noGlyph(t(on ? 'fav_rm' : 'fav_add')));
  };
  label();
  b.onclick = () => { toggleFav(item); label(); };
  // 11.12.0: the button of a page that was left also lets go at the next page change: before, it waited for the next
  // favourite toggle, so every Home / title visit left one listener (and its detached button) behind for the session
  const drop = () => { off(); offR(); };
  const off = on('favs', (it) => { if (!b.isConnected) drop(); else if (it && it.kind === item.kind && String(it.id) === String(item.id)) label(); });
  const offR = on('route', () => { if (!b.isConnected) drop(); });
  return b;
}
// every history entry gets Kodi's play address when it is a film, so a film started here starts in Kodi too
const noteHistory = (e) => store.addHistory(SC.kodiPlay(e));

// ---------------------------------------------------------------- building blocks
const tidy = (n) => String(n || '').replace(/\s*\((\d{3,4}p|\d+i)\)|\s*\[[^\]]*\]/gi, '').trim();     // "Kan 11 (1080p) [Not 24/7]" -> "Kan 11"
const chName = (c) => (c.key ? ((cfg.lang === 'he' && c.name_he) || c.name) : tidy(c.name));
function hashKey(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return 'k' + (h >>> 0).toString(36); }
// card(img, title, sub, onClick, shape, badge, opts): button.card[.wide|.square|.land|.dim] > .badge? + .img + .t + .s?
// opts: progress 0..1 (a bar under the picture), cover (a 16:9 / 1:1 picture fills its box), href (an <a>: "open in a
// new tab" works), menu ([{label, icon, onClick, danger}] or a function returning it: long-press, right-click, the
// Menu key), key (a stable id for focus restore), hero ({title, meta, text, backdrop}: the TV hero follows the focus),
// mono (6.5.1: with no picture the card shows the title's initials on a coloured plate, not the app icon).
function monoOf(title) {
  const words = String(title == null ? '' : title).trim().split(/[\s\-_.]+/).filter(Boolean);
  if (!words.length) return '';
  const s = words.length > 1 ? Array.from(words[0])[0] + Array.from(words[1])[0] : Array.from(words[0]).slice(0, 2).join('');
  return s.toUpperCase();
}
function monoHue(title) { const s = String(title || ''); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0) % 360; }
function card(img, title, sub, onClick, kind, badge, opts) {
  opts = opts || {};
  const b = document.createElement(opts.href ? 'a' : 'button');
  if (opts.href) b.href = opts.href; else b.type = 'button';
  b.className = 'card' + (kind ? ' ' + kind : '') + (opts.cover ? ' cover' : '');
  const p = Number(opts.progress) > 0 ? Math.max(2, Math.min(100, Math.round(Number(opts.progress) * 100))) : 0;
  b.innerHTML = (badge ? `<span class="badge">${esc(badge)}</span>` : '') + '<div class="img">' + (p ? `<span class="prog"><i style="width:${p}%"></i></span>` : '') + '</div>' +
                `<div class="t" dir="auto">${esc(title)}</div>` + (sub != null ? `<div class="s" dir="auto">${esc(sub)}</div>` : '');
  b.title = String(title == null ? '' : title);
  b.setAttribute('data-key', opts.key ? String(opts.key) : hashKey(String(title) + '|' + String(img || '')));
  if (opts.mono) {
    const mo = monoOf(title), im = b.querySelector('.img');
    if (mo) { im.setAttribute('data-mono', mo); im.style.setProperty('--mono-h', String(monoHue(title))); }
  }
  if (opts.sharp) b.querySelector('.img')._sharp = true;
  paint(b.querySelector('.img'), img);
  // a link with its own action: a plain press runs the action, Ctrl / middle click is the browser's (a new tab)
  if (onClick) b.onclick = !opts.href ? onClick : (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); onClick(e); };
  if (opts.menu) attachMenu(b, opts.menu);
  if (opts.hero) b._hero = opts.hero;
  return b;
}
function section(title, count, into) {
  const h = document.createElement('h2');
  h.innerHTML = `<span dir="auto">${esc(title)}</span>` + (count != null ? ` <small>${esc(count)}</small>` : '');
  const g = document.createElement('div');
  g.className = 'grid';
  (into || view).append(h, g);
  return g;
}
// Every screen except Home: <div class="pagehead"><a class="backbtn"> <h1> <div class="pageacts">. The back link leads
// to the page's parent (SC.PARENT); when the previous screen of this visit IS that parent, it goes back in the
// history instead, so the place and the focus there come back. opts: {back: '#/...', actions: [elements], solo: true
// (the phone title bar already shows the title: hide the head there)}.
let pageTitleText = '';
function page(key, title, opts) {
  opts = opts || {};
  const here = hereNow(), text = String(title || (key ? (I18N.has('m_' + key) ? N('m_' + key) : t(key)) : '') || '');
  const back = opts.back || backHash(here.key, here.arg);
  view.innerHTML = `<div class="pagehead${opts.solo === false ? '' : ' solo'}"><a class="backbtn" href="${esc(back)}" aria-label="${esc(N('core_back'))}">${icon('back')}<span>${esc(N('core_back'))}</span></a>` +
                   `<h1 dir="auto">${esc(text)}</h1><div class="pageacts"></div></div>`;
  if (opts.actions) { const box = view.querySelector('.pageacts'); [].concat(opts.actions).forEach((a) => a && box.append(a)); view.firstChild.classList.remove('solo'); }
  if (key) { const hb = helpBtn('page_' + key), h1 = view.querySelector('.pagehead h1'); if (hb && h1) h1.after(hb); }   // v8: "?" beside every screen title
  setTitle(text);
  return view.firstChild;
}
function setTitle(text) {
  pageTitleText = String(text || '');
  document.title = pageTitleText ? pageTitleText + ' · BN Stream' : 'BN Stream Web';
  const p = $('#ptitle');
  if (p) p.textContent = pageTitleText;
  announce(pageTitleText || N('nav_home'));
}
function chips(items, on, go, into) {
  const box = document.createElement('div');
  box.className = 'chips';
  items.forEach(([k, name]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (k === on ? ' on' : '');
    b.setAttribute('aria-pressed', k === on ? 'true' : 'false');
    b.textContent = name;
    b.onclick = () => go(k);
    box.append(b);
  });
  (into || view).append(box);
  return box;
}
// skeleton(n, shape, into): placeholders of the real component's size. shape: poster (default) | wide | square | land |
// row (list rows) | detail (a hero box, two text lines, one row of cards - the shape of a title page)
function skeleton(n, shape, into) {
  n = n == null ? 12 : n;
  const g = document.createElement('div');
  if (shape === 'row') { g.className = 'hlist skelgrid'; g.innerHTML = '<div class="hrow skel"><span class="himg"></span><span class="htxt"><b></b></span></div>'.repeat(n); }
  else if (shape === 'detail') {
    g.className = 'skelgrid';
    g.innerHTML = '<div class="skelbox skelhero"></div><div class="skelbox skelline"></div><div class="skelbox skelline"></div>' +
      '<div class="row">' + '<div class="card skel"><div class="img"></div><div class="t"></div></div>'.repeat(6) + '</div>';
  }
  else {
    g.className = 'grid skelgrid';
    if (shape && shape !== 'poster') g.setAttribute('data-shape', shape);
    g.innerHTML = `<div class="card skel${shape && shape !== 'poster' ? ' ' + esc(shape) : ''}"><div class="img"></div><div class="t"></div><div class="s"></div></div>`.repeat(n);
  }
  g.setAttribute('aria-hidden', 'true');
  (into || view).append(g);
  return g;
}
// state(target, {kind, title, text, action}): what a list shows instead of items. kind: empty | error | offline |
// need-key | need-login | loading. One icon, one title, one sentence and at most one button ({label, onClick | href}).
// target: an element that is filled (null = a new box at the end of the view). Returns the box.
const STATE_ICON = {empty: 'empty', error: 'warn', offline: 'offline', 'need-key': 'key', 'need-login': 'lock', loading: 'refresh'};
function state(target, o) {
  o = o || {};
  const kind = STATE_ICON[o.kind] ? o.kind : 'empty';
  const box = target || document.createElement('div');
  if (!target) view.append(box);
  let title = o.title, text = o.text, action = o.action;
  if (title == null) title = kind === 'offline' ? N('core_offline') : kind === 'need-key' ? N('core_need_key') : kind === 'need-login' ? N('core_need_login') : kind === 'error' ? N('core_error') : kind === 'loading' ? t('loading') : t('none');
  if (text == null) text = kind === 'offline' ? N('core_offline_txt') : kind === 'need-key' ? N('core_need_key_txt') : kind === 'need-login' ? N('core_need_login_txt') : kind === 'error' ? N('core_error_txt') : '';
  if (action === undefined) {
    action = kind === 'need-key' ? {label: N('core_open_settings'), href: '#/settings/accounts'} : kind === 'need-login' ? {label: X('tg_connect'), href: '#/tglogin'}
      : kind === 'error' || kind === 'offline' ? {label: N('core_retry'), onClick: () => route(true)} : null;
  }
  box.classList.add('state', 'k-' + kind);
  box.setAttribute('role', kind === 'error' || kind === 'offline' ? 'alert' : 'status');
  box.innerHTML = (kind === 'loading' ? '<span class="spinner"></span>' : icon(STATE_ICON[kind])) + `<h3 dir="auto">${esc(title)}</h3>` + (text ? `<p dir="auto">${esc(text)}</p>` : '');
  if (action && action.label) {
    let b;
    if (action.href) { b = document.createElement('a'); b.className = 'btn'; b.href = action.href; b.textContent = action.label; }
    else b = button('btn', action.label, action.onClick);
    b.setAttribute('data-autofocus', '');
    box.append(b);
    // a state that replaced the list under a remote / keyboard: its one button takes the focus
    if ((inputMode === 'key' || isTvShell()) && view.contains(box) && (!document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected)) focusEl(b);
  }
  return box;
}
// empty(gridEl, text): the list had nothing - the element is replaced by the 'empty' state
function empty(where, text) {
  const box = document.createElement('div');
  if (where && where.parentNode) where.replaceWith(box); else view.append(box);
  return state(box, {kind: 'empty', title: text || t('none'), text: '', action: null});
}
const button = (cls, text, onClick) => { const b = document.createElement('button'); b.className = cls; b.textContent = text; b.onclick = onClick; return b; };
const iconButton = (cls, ic, label, onClick) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.innerHTML = icon(ic); b.setAttribute('aria-label', label); b.title = label; b.onclick = onClick; return b; };
const labelButton = (cls, ic, text, onClick) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.innerHTML = icon(ic) + '<span>' + esc(text) + '</span>'; b.onclick = onClick; return b; };
// row(title, opts): a horizontal carousel. Appends <h2 class="rowh"> and <div class="row"> (siblings: the h2 is the
// scroller's previousElementSibling, as with section) and returns the scroller; cards are appended to it.
// opts: more / href (the "see all" address), shape (poster | wide | square | land), into (a container, default the
// view), count, load(scroller) (an async filler: 8 skeletons until the row comes within one screen; a row that stays
// empty is removed, a failed one too).
function row(title, opts) {
  opts = opts || {};
  const more = opts.more || opts.href || '';
  const h = document.createElement('h2');
  h.className = 'rowh';
  h.innerHTML = `<span class="rowt" dir="auto">${esc(title)}${opts.count != null ? ` <small>${esc(opts.count)}</small>` : ''}</span>` +
    (more ? `<a class="more" href="${esc(more)}">${esc(N('core_see_all'))}${icon('next')}</a>` : '') +
    `<span class="rownav" aria-hidden="true"><button type="button" tabindex="-1" aria-label="${esc(N('rownav_prev'))}">${icon('back')}</button><button type="button" tabindex="-1" aria-label="${esc(N('rownav_next'))}">${icon('next')}</button></span>`;
  const sc = document.createElement('div');
  sc.className = 'row';
  sc.setAttribute('role', 'list');
  sc.setAttribute('aria-label', String(title || ''));     // 11.2: a screen reader names the list it enters
  if (opts.shape && opts.shape !== 'poster') sc.setAttribute('data-shape', opts.shape);
  const step = (fwd) => { const d = sc.clientWidth * 0.8 * (fwd ? 1 : -1) * (cfg.lang === 'he' ? -1 : 1); sc.scrollBy({left: d, behavior: reducedMotion() ? 'auto' : 'smooth'}); };
  const nav = h.querySelectorAll('.rownav button');
  nav[0].onclick = () => step(false);
  nav[1].onclick = () => step(true);
  // an arrow with nothing behind it is off
  const ends = () => { const x = Math.abs(sc.scrollLeft), max = sc.scrollWidth - sc.clientWidth; nav[0].disabled = x < 4; nav[1].disabled = max > 0 && x > max - 4; };
  nav[0].disabled = true;
  let endT = 0;
  sc.addEventListener('scroll', () => { if (!endT) endT = setTimeout(() => { endT = 0; if (!isTvShell() || inputMode === 'pointer') ends(); }, 120); }, {passive: true});
  h.addEventListener('pointerenter', ends);
  (opts.into || view).append(h, sc);
  if (typeof opts.load === 'function') {
    const n = 8, shape = opts.shape && opts.shape !== 'poster' ? ' ' + opts.shape : '';
    sc.innerHTML = `<div class="card skel${shape}"><div class="img"></div><div class="t"></div></div>`.repeat(n);
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      Promise.resolve().then(() => opts.load(sc, () => { sc.querySelectorAll('.skel').forEach((x) => x.remove()); })).catch(() => {}).then(() => {
        sc.querySelectorAll('.skel').forEach((x) => x.remove());
        // taking a row out makes the browser style the whole page again: while an arrow is held it is only hidden
        if (!sc.children.length) { h.hidden = sc.hidden = true; calm(() => { h.remove(); sc.remove(); }); }
      });
    };
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((en) => { if (en.some((x) => x.isIntersecting)) { io.disconnect(); start(); } }, {rootMargin: '100% 0px'});
      io.observe(sc);
    } else start();
  }
  return sc;
}
// hero({kicker, title, meta: [parts], text, backdrop, poster, actions: [elements], plain}) -> element (not appended).
// No video and no autoplay; the backdrop fades in when it loaded. set(o) swaps the texts and the picture (TV: the
// hero follows the focused card).
function hero(o) {
  o = o || {};
  const el = document.createElement('section');
  el.className = 'hero' + (o.backdrop ? '' : ' plain');
  el.innerHTML = '<img class="hero-bg" alt="" hidden><div class="hero-in">' + (o.poster && cssUrl(o.poster) ? `<img class="hero-poster" alt="" src="${esc(new URL(o.poster, document.baseURI).href)}">` : '') +
    '<div class="hero-txt"><div class="kicker"></div><div class="hero-t" dir="auto"></div><div class="hmeta"></div><p class="plot" dir="auto"></p><div class="actions hero-acts"></div></div></div>';
  const bg = el.querySelector('.hero-bg'), hp = el.querySelector('.hero-poster');
  bg.decoding = 'async';
  bg.onload = () => { bg.classList.add('on'); };
  // 28/12: the poster fades in once decoded, then a sharper copy replaces it where the box draws more pixels than it has
  if (hp) {
    hp.decoding = 'async';
    hp.onload = () => {
      hp.classList.add('pic-in');
      const cur = hp.currentSrc || hp.src, f = picFit(cur, hp);
      if (f === cur || hp._up) return;
      hp._up = 1;
      const im = new Image();
      im.onload = () => picShown(im, () => { hp.src = f; });
      im.src = f;
    };
  }
  bg.onerror = () => { bg.hidden = true; el.classList.add('plain'); };
  el.set = (v) => {
    el.querySelector('.kicker').textContent = v.kicker || '';
    const tt = el.querySelector('.hero-t');
    tt.textContent = v.title || '';
    tt.setAttribute('role', 'heading'); tt.setAttribute('aria-level', '1');
    el.querySelector('.hmeta').innerHTML = bdis(v.meta || [], '');
    el.querySelector('.plot').textContent = v.text || '';
    const raw = v.backdrop && cssUrl(v.backdrop) ? new URL(v.backdrop, document.baseURI).href : '';
    // cinema.js: the page's own full-bleed picture layer draws it (behind the menu and the top bar), and the title's logo
    if (o.cine && window.TNCine) { bg.hidden = true; el.classList.toggle('plain', !raw); TNCine.hero(el, v, raw, o.cine); return; }
    const src = raw ? backFit(new URL(v.backdrop, document.baseURI).href) : '';
    ambient(el, src || o.poster);
    if (src && bg.getAttribute('src') !== src) { bg.classList.remove('on'); bg.hidden = false; el.classList.remove('plain'); bg.src = src; }
    else if (!src) { bg.hidden = true; bg.removeAttribute('src'); el.classList.add('plain'); }
  };
  el.set(o);
  const acts = el.querySelector('.hero-acts');
  [].concat(o.actions || []).forEach((a) => a && acts.append(a));
  el.acts = acts;
  return el;
}
// 6.5: a tidy action row - the buttons keep(b) says are primary stay visible, the rest move behind one "⋯" button that
// opens menu() (keyboard / TV remote: the menu takes focus, Escape / Back returns to "⋯"). The moved buttons stay in the
// DOM (hidden), so their own listeners (e.g. the favourite toggle) keep working and the menu shows their current label.
I18N.add({he: {core_more_acts: 'פעולות נוספות'}, en: {core_more_acts: 'More actions'}, ru: {core_more_acts: 'Другие действия'}});
// 11.6.0: Continue watching (web/marks.js): the menu entry's name is needed before the module loads
// 12.0: the next episodes of the viewer's series (web/appkit.js), named here for the same reason
I18N.add({he: {m_upcoming: 'פרקים קרובים', ms_upcoming: 'מתי יוצא הפרק הבא בסדרות שלכם'}, en: {m_upcoming: 'Upcoming episodes', ms_upcoming: 'When the next episode of your series is out'}, ru: {m_upcoming: 'Ближайшие серии', ms_upcoming: 'Когда выйдет следующая серия ваших сериалов'}});
I18N.add({he: {m_continue: 'המשך צפייה', ms_continue: 'מה שסימנתם בנגן'}, en: {m_continue: 'Continue watching', ms_continue: 'What you marked in the player'}, ru: {m_continue: 'Продолжить просмотр', ms_continue: 'Отмеченное в плеере'}});
function tidyActs(acts, keep) {
  const rest = [...acts.children].filter((b) => b.matches('.btn,button,a') && !keep(b));
  if (rest.length < 2) return;                                           // one extra button is not worth a menu
  const hold = document.createElement('div');
  hold.className = 'acts-hold';
  hold.hidden = true;
  rest.forEach((b) => hold.append(b));
  const label = (b) => String(b.getAttribute('aria-label') || b.textContent || '').trim();
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'btn ghost iconbtn moreacts';
  more.innerHTML = icon('dots');
  more.setAttribute('aria-label', N('core_more_acts'));
  more.title = N('core_more_acts');
  more.setAttribute('aria-haspopup', 'menu');
  more.onclick = () => menu(more, [...hold.children].filter((b) => !b.hidden && !b.disabled && b.getAttribute('aria-disabled') !== 'true').map((b) => ({label: label(b), onClick: () => b.click()})));
  acts.append(more, hold);
  acts.moreActs = more;
}
const tmdbCard = (r, o) => rated(tmdbCard0(r, o), r);
const tmdbCard0 = (r, o) => {
  const type = r.media_type || (r.title ? 'movie' : 'tv'), title = r.title || r.name || '', year = (r.release_date || r.first_air_date || '').slice(0, 4);
  return card(r.poster_path ? tmdbImg(r.poster_path, 'auto') : '', title, year, null, '', '', Object.assign({
    href: '#/title/' + type + '/' + r.id, key: type + ':' + r.id,
    hero: {title, tmdb: [type, r.id], meta: [year, r.vote_average ? '★ ' + Number(r.vote_average).toFixed(1) : ''], text: r.overview || '', backdrop: r.backdrop_path ? IMG + SC.backdropSize(shellName) + r.backdrop_path : ''}}, o || {}));
};
// 11.0: the TMDb score on the poster (only with enough votes to mean something)
function rated(c, r) {
  const v = Number(r && r.vote_average), n = r && r.vote_count != null ? Number(r.vote_count) : 50;
  const im = c && c.querySelector && c.querySelector('.img');
  if (im && v >= 1 && n >= 20) im.insertAdjacentHTML('beforeend', `<span class="rate" aria-hidden="true">★ ${v.toFixed(1)}</span>`);
  return c;
}
const iaImg = (id) => `https://archive.org/services/img/${encodeURIComponent(id)}`;
const iaCard = (d) => card(iaImg(d.identifier), d.title, d.year || '', () => openArchive(d), '', '', {key: 'ia:' + d.identifier});
const chCard = (c) => card(c.logo || '', chName(c), c.kodi_only ? X('kodi_only') : c.group, () => openChannel(c),
                           'wide logo' + (c.kodi_only ? ' dim' : ''), c.kodi_only ? 'KODI' : 'LIVE', {key: 'ch:' + (c.key || c.url)});
// 6.7.4: a station card carries its id (.radio-card[data-id]) and an equaliser mark; markRadio() lights the one playing
const EQ_MARK = '<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>';
function radioMark(c, id) {
  c.classList.add('radio-card');
  c.dataset.id = String(id || '');
  const im = c.querySelector('.img');
  if (im && !im.querySelector('.eq')) im.insertAdjacentHTML('beforeend', EQ_MARK);
  if (c.dataset.id && c.dataset.id === radioId()) { c.classList.add('radio-on'); c.setAttribute('aria-current', 'true'); }
  return c;
}
const radioCard = (s) => radioMark(card(httpsOnly(s.favicon) || '', String(s.name || '').trim(), [s.country, s.tags && s.tags.split(',')[0]].filter(Boolean).join(' · '),
                               () => playRadio(s), 'square', '', {key: 'radio:' + s.stationuuid, mono: true}), s.stationuuid);
// a title that came from another device has no picture here: it is fetched once and remembered in this browser
function lazyPoster(el, media, id) {
  tmdb(`/${media}/${id}`).then((d) => {
    if (!d.poster_path) return;
    store.setArt(media === 'movie' ? 'movie' : 'series', id, IMG + 'w342' + d.poster_path);
    paint(el, IMG + 'w342' + d.poster_path);
  }).catch(() => {});
}

// ---------------------------------------------------------------- overlays: sheet, pop layer (menu / confirm), toasts
// The sheet (#modal > .sheet > #sheet) is a dialog: opening it adds a history entry, so the phone's Back gesture, the
// browser's Back, a remote's Back key, Escape, the scrim and the close button all end in the same closeModal().
// The focus goes to [data-autofocus] or the first control of the content and returns to the opener on close; Tab and
// the arrows stay inside. The page behind does not scroll.
// modal(html, opts): opts.size 's' 420 px | 'm' 640 px | 'l' 980 px | 'player' (the whole window; chosen by itself
// when the content starts with .player or .pl-host), opts.close === false hides the close button (the content has
// its own), opts.label names the dialog when it has no heading.
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
const modalEl = $('#modal'), sheetBox = modalEl.querySelector('.sheet'), sheetEl = $('#sheet'), closeBtn = modalEl.querySelector('.close');
let sheetOpen = false, sheetOpener = null, sheetSeq = 0, sheetPopPending = false, pendingNav = '', focusTimer = null;
let hIdx = 0;                                          // the index of the current history entry (router, below)
// V10 INPUT: what a closed <details> holds has a size in new browsers but takes no focus (only its summary does)
function inClosed(el) {
  for (let d = el.closest('details:not([open])'); d; d = d.parentElement && d.parentElement.closest('details:not([open])')) {
    const s = Array.from(d.children).find((c) => c.tagName === 'SUMMARY');
    if (!s || !s.contains(el)) return true;
  }
  return false;
}
const shown = (el) => !!(el && el.isConnected && (el.offsetWidth || el.offsetHeight || el.getClientRects().length) && !el.closest('[hidden]') && !inClosed(el) && (!el.checkVisibility || el.checkVisibility({visibilityProperty: true})));
function focusEl(el, quiet) {
  if (!el || !el.focus) return false;
  try { el.focus({preventScroll: true}); } catch (e) { try { el.focus(); } catch (e2) { return false; } }
  if (!quiet && el.scrollIntoView && (inputMode === 'key' || isTvShell())) {
    const inRow = isTvShell() && el.parentNode && el.parentNode.classList && el.parentNode.classList.contains('row');
    try { el.scrollIntoView({block: 'nearest', inline: inRow ? 'start' : 'nearest', behavior: isTvShell() || reducedMotion() ? 'auto' : 'smooth'}); } catch (e) { el.scrollIntoView(false); }
  }
  return document.activeElement === el;
}
function focusSheet() {
  clearTimeout(focusTimer);
  if (!modalEl.contains(document.activeElement)) focusEl(closeBtn, true);
  // modules add their buttons right after modal() returns: the content is looked at a moment later
  focusTimer = setTimeout(() => {
    if (!sheetOpen) return;
    const a = document.activeElement;
    if (a && a !== closeBtn && sheetEl.contains(a)) return;
    const target = sheetEl.querySelector('[data-autofocus]') || Array.from(sheetEl.querySelectorAll(FOCUSABLE)).find((x) => !x.closest('[data-nofirst]') && shown(x));
    if (target) focusEl(target, true);
  }, 60);
}
function modal(html, opts) {
  opts = opts || {};
  if (typeof html === 'string') sheetEl.innerHTML = html; else if (html) sheetEl.replaceChildren(html); else sheetEl.innerHTML = '';
  const first = sheetEl.firstElementChild;
  const size = opts.size || (first && (first.classList.contains('player') || first.classList.contains('pl-host')) ? 'player' : 'l');
  sheetBox.className = 'sheet sz-' + size + (opts.close === false ? ' noclose' : '');
  modalEl.classList.toggle('full', size === 'player');
  HTML.classList.toggle('immersive', size === 'player');
  closeBtn.innerHTML = icon(size === 'player' ? 'back' : 'close');
  closeBtn.classList.toggle('back', size === 'player');
  closeBtn.setAttribute('aria-label', N(size === 'player' ? 'core_back' : 'core_close'));
  const h = sheetEl.querySelector('h1,h2,h3');
  if (h) { if (!h.id) h.id = 'sheet_title'; modalEl.setAttribute('aria-labelledby', h.id); modalEl.removeAttribute('aria-label'); }
  else { modalEl.removeAttribute('aria-labelledby'); modalEl.setAttribute('aria-label', opts.label || pageTitleText || 'BN Stream'); }
  sheetEl.scrollTop = 0;
  if (!sheetOpen) {
    sheetOpen = true;
    const a = document.activeElement;
    sheetOpener = a && a !== document.body ? a : null;
    modalEl.hidden = false;
    HTML.classList.add('locked');
    try { if (matchMedia('(pointer:coarse)').matches) lockScroll(); } catch (e) {}
    try { history.pushState({i: hIdx, sheet: ++sheetSeq}, ''); } catch (e) {}
    emit('sheet', true);
  }
  focusSheet();
  return sheetEl;
}
// closeModal(): empties #sheet (player.js watches that to end a playback), gives the focus back, and takes the
// sheet's history entry away. `fromHistory` is true when Back already did that.
function closeModal(fromHistory) {
  if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
  const was = sheetOpen;
  clearTimeout(focusTimer);
  sheetEl.innerHTML = '';
  modalEl.hidden = true;
  sheetOpen = false;
  HTML.classList.remove('locked', 'immersive');
  unlockScroll();
  if (!was) return;
  const op = sheetOpener;
  sheetOpener = null;
  if (fromHistory !== true) { try { if (history.state && history.state.sheet) { sheetPopPending = true; history.back(); } } catch (e) {} }
  if (op && op.isConnected && shown(op)) focusEl(op, true);
  // 11.7.0: the opener was drawn again while the sheet was open (a list refreshed under it): the same item by its key
  else if (op && op.getAttribute && op.getAttribute('data-key') && (!document.activeElement || document.activeElement === document.body)) { const same = findKey(op.getAttribute('data-key')); if (same) focusEl(same, true); }
  emit('sheet', false);
}
closeBtn.onclick = () => closeModal();
modalEl.addEventListener('click', (e) => { if (e.target === modalEl) closeModal(); });
// a player inside a frame (YouTube, Archive, Dailymotion) swallows every key once it has the focus. On a remote there
// is no way out, so on TV the focus comes back to the sheet's Back button a moment after a click went into the frame.
window.addEventListener('blur', () => {
  setTimeout(() => {
    const a = document.activeElement;
    if (!remoteNav() || !a || a.tagName !== 'IFRAME') return;
    if (sheetOpen && sheetEl.contains(a)) { try { window.focus(); } catch (e) {} focusEl(closeBtn, true); }
    else if (view.contains(a)) { try { window.focus(); } catch (e) {} a.blur(); guard(); }   // 11.4.2: a frame in the page (a trailer) too
    // 11.6.0: a frame anywhere else (the player's embedded YouTube / Dailymotion layer, a pop-up) kept every key of the
    // remote: only Back (sent by the app) still worked. The focus goes back to the player's layer / the page
    else { try { window.focus(); } catch (e) {} a.blur(); const pl = a.closest('.pl-root'); if (pl) focusEl(pl, true); else guard(); }
  }, 400);
});
// swipe the bottom sheet down (phone) to close it
// 11.14.0: (owner: "fix the scrolling in the links, APK") scrolling a long sheet (the links list) closed it: a flick
// up the list that the momentum carried to the top, followed by the next flick (the list just stopped there), or one
// drag that went down the list and back up past its top, or a sideways swipe on the filter chips - each counted as
// "pull down at the top" and the sheet, with the whole search, was gone. Now only a pull that starts while the list
// rests at its top (no scrolling for 600 ms), in which the list never scrolled, and that goes mostly down closes it.
// (iOS: the rubber band at the top reports scrollTop <= 0 and is not "scrolling", so the pull works there as before)
// --- sheetswipe (t_linkscroll_1114.js runs this block)
function sheetSwipe() {
  const REST_MS = 600;
  let g = null, lastScroll = -1e12;
  return {
    // a scroll of the sheet's content (top = its scrollTop after the scroll)
    scrolled(t, top) { if (top > 0) { lastScroll = t; if (g) g.moved = true; } },
    start(x, y, top, fingers, t) { g = fingers === 1 && top <= 0 && t - lastScroll >= REST_MS ? {x, y, moved: false} : null; },
    cancel() { g = null; },
    // true = close the sheet
    end(x, y, top, h) {
      const s = g;
      g = null;
      if (!s || s.moved || top > 0) return false;
      const dy = y - s.y;
      return dy > Math.min(110, h * 0.2) && Math.abs(x - s.x) < dy;
    },
  };
}
// --- end sheetswipe
{
  const sw = sheetSwipe();
  sheetEl.addEventListener('scroll', () => sw.scrolled(Date.now(), sheetEl.scrollTop), {passive: true});
  sheetBox.addEventListener('touchstart', (e) => {
    if (sheetBox.classList.contains('sz-player')) { sw.cancel(); return; }
    const p = e.touches[0];
    sw.start(p.clientX, p.clientY, sheetEl.scrollTop, e.touches.length, Date.now());
  }, {passive: true});
  sheetBox.addEventListener('touchend', (e) => { const p = e.changedTouches[0]; if (!e.touches.length && p && sw.end(p.clientX, p.clientY, sheetEl.scrollTop, window.innerHeight)) closeModal(); else if (e.touches.length) sw.cancel(); }, {passive: true});
  sheetBox.addEventListener('touchcancel', () => sw.cancel(), {passive: true});
}
// playerHost(opts): the whole-window stage for a player module. Returns the <div class="pl-host"> inside the sheet
// (already open, size 'player'); the module puts its <video> and its overlay layers (.pl-top, .pl-center, .pl-bottom,
// .pl-panel ... - style.css section 6) into it. Back / Escape / the Back button close it through closeModal().
function playerHost(opts) {
  opts = opts || {};
  stopRadio();
  modal('<div class="pl-host" id="pl_host"></div>', {size: 'player', close: opts.close, label: opts.title || ''});
  return document.getElementById('pl_host');
}

// ---- the pop layer: one context menu or one confirmation at a time, above sheets
const popEl = $('#pop');
let popOpen = false, popOpener = null, popDone = null;
// 6.5.1: while the pop layer is open everything behind it is hidden from assistive technology - the page, the bars AND
// an open sheet (#modal is aria-modal: a screen reader treated the confirmation above it as outside the dialog and
// could not reach it). aria-hidden only (not inert): the Tab trap holds the keyboard, the scrim holds the pointer, and
// inert on #modal would stop a playing player sheet. The earlier values come back when the layer closes.
let popBack = null;
function popBackdrop(on) {
  if (on) {
    if (popBack) return;
    popBack = [];
    for (const el of [$('#rail'), $('#top'), view, $('#tabs'), modalEl]) {
      if (!el) continue;
      popBack.push([el, el.getAttribute('aria-hidden')]);
      el.setAttribute('aria-hidden', 'true');
    }
    modalEl.setAttribute('aria-modal', 'false');
  } else if (popBack) {
    for (const [el, was] of popBack) { if (was == null) el.removeAttribute('aria-hidden'); else el.setAttribute('aria-hidden', was); }
    popBack = null;
    modalEl.setAttribute('aria-modal', 'true');
  }
}
function openPop(node, at) {
  if (popOpen) closePop();
  const a = document.activeElement;
  popOpener = a && a !== document.body ? a : null;
  popEl.replaceChildren(node);
  popEl.className = 'pop' + (at ? ' at' : '');
  popEl.hidden = false;
  popOpen = true;
  // the focus leaves the page first: a browser refuses aria-hidden on an ancestor of the focused element
  popEl.setAttribute('tabindex', '-1');
  try { popEl.focus({preventScroll: true}); } catch (e) { /* menu() / confirmBox() focus their own control next */ }
  popBackdrop(true);
}
function closePop(result) {
  if (!popOpen) return;
  popOpen = false;
  popEl.hidden = true;
  popEl.replaceChildren();
  popBackdrop(false);                           // before the focus returns into the page
  const done = popDone, op = popOpener;
  popDone = null; popOpener = null;
  if (op && op.isConnected && shown(op)) focusEl(op, true);
  if (done) done(result === true);
}
popEl.addEventListener('click', (e) => { if (e.target === popEl) closePop(false); });
// menu(anchorEl, items, pos?): items = [{label, icon?, onClick, danger?}] (at most 7). A popover beside the anchor on
// desktop / tablet, a bottom sheet on phones, a centred list on TV.
function menu(anchor, items, pos) {
  items = (typeof items === 'function' ? items() : items || []).filter(Boolean).slice(0, 7);
  if (!items.length) return;
  const box = document.createElement('div');
  box.className = 'popmenu';
  box.setAttribute('role', 'menu');
  box.setAttribute('aria-orientation', 'vertical');
  box.setAttribute('aria-label', (anchor && anchor.getAttribute && (anchor.getAttribute('aria-label') || anchor.title)) || N('core_more_acts'));
  items.forEach((it) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    if (it.danger) b.className = 'danger';
    b.innerHTML = (it.icon ? icon(it.icon) : '') + '<span dir="auto">' + esc(it.label) + '</span>';
    b.onclick = () => { closePop(); try { if (it.onClick) it.onClick(); } catch (e) {} };
    box.append(b);
  });
  const at = !!anchor && (shellName === 'desktop' || shellName === 'tablet');
  openPop(box, at);
  if (at) {
    // V10 INPUT: under a page zoom (a 4K window, the display size setting) a style px is not a pointer px: the ratio is measured
    box.style.left = '0px'; box.style.top = '0px';
    const b0 = box.getBoundingClientRect(), full = popEl.getBoundingClientRect();
    box.style.left = '100px';
    const k = (box.getBoundingClientRect().left - b0.left) / 100 || 1;
    const r = anchor.getBoundingClientRect(), w = b0.width, h = b0.height, vw = full.width || window.innerWidth, vh = full.height || window.innerHeight;
    const given = pos && (pos.x || pos.y);
    let x = given ? pos.x : (cfg.lang === 'he' ? r.right - w : r.left), y = given ? pos.y : r.bottom + 6;
    if (!given && y + h > vh - 8) y = r.top - h - 6;
    box.style.left = Math.max(8, Math.min(x, vw - w - 8)) / k + 'px';
    box.style.top = Math.max(8, Math.min(y, vh - h - 8)) / k + 'px';
  }
  focusEl(box.firstChild, true);
}
// V10 INPUT: the options of a <select> as our own list (a remote: OK opens it, the arrows only move)
function pickOption(sel) {
  const box = document.createElement('div');
  box.className = 'popmenu';
  box.setAttribute('role', 'listbox');
  box.setAttribute('aria-label', sel.getAttribute('aria-label') || sel.title || (sel.labels && sel.labels[0] && sel.labels[0].textContent) || '');
  let on = null;
  Array.from(sel.options).forEach((o, i) => {
    if (o.disabled || o.hidden) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(i === sel.selectedIndex));
    b.innerHTML = (i === sel.selectedIndex ? icon('check') : '') + '<span dir="auto">' + esc(o.textContent) + '</span>';
    b.onclick = () => {
      closePop();
      if (sel.selectedIndex === i) return;
      sel.selectedIndex = i;
      sel.dispatchEvent(new Event('input', {bubbles: true}));
      sel.dispatchEvent(new Event('change', {bubbles: true}));
    };
    if (i === sel.selectedIndex) on = b;
    box.append(b);
  });
  if (!box.firstChild) return;
  openPop(box, false);
  focusEl(on || box.firstChild);
}
function attachMenu(el, items) {
  el._menu = items;
  // 11.15 INPUT: iPhone / iPad show their own link preview on a long press (and never send contextmenu): ours only
  try { el.style.webkitTouchCallout = 'none'; } catch (e) { /* old engine */ }
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (popOpen && keyMenu.el === el && Date.now() - keyMenu.at < 800) return;      // the Menu key opened it a moment ago
    const list = [].concat(typeof items === 'function' ? items() : items || []);
    if (inputMode === 'pointer' && el.href) list.unshift({label: N('core_new_tab'), icon: 'next', onClick: () => window.open(el.href, '_blank', 'noopener')});
    menu(el, list, {x: e.clientX, y: e.clientY});
  });
  // a long press of one finger that stays put (a finger always moves a pixel or two: only a real move of 10 px, a
  // scroll of the row, or a second finger - a pinch - cancels it)
  let timer = null, fired = false, x0 = 0, y0 = 0;
  const cancel = () => clearTimeout(timer);
  el.addEventListener('touchstart', (e) => {
    fired = false; cancel();
    const t = e.touches && e.touches[0];
    if (!t || e.touches.length > 1) return;
    x0 = t.clientX; y0 = t.clientY;
    timer = setTimeout(() => { if (!popOpen) { fired = true; menu(el, items); emit('longpress', el); } }, 600);
  }, {passive: true});
  el.addEventListener('touchmove', (e) => { const t = e.touches && e.touches[0]; if (!t || e.touches.length > 1 || Math.abs(t.clientX - x0) > 10 || Math.abs(t.clientY - y0) > 10) cancel(); }, {passive: true});
  el.addEventListener('touchcancel', cancel);
  el.addEventListener('touchend', (e) => { cancel(); if (fired && e.cancelable) e.preventDefault(); });
}
// 11.15 INPUT: the Menu key (a keyboard's, a TV remote's, a game pad's Start) opens the focused item's menu, as a long
// press and a right click do. Desktop browsers send contextmenu for it as well: that one is not opened twice.
const keyMenu = {el: null, at: 0};
function menuKey(from) {
  let el = from;
  while (el && el !== document.body && !el._menu) el = el.parentElement;
  if (!el || !el._menu || !shown(el)) return false;
  keyMenu.el = el; keyMenu.at = Date.now();
  menu(el, el._menu);
  return popOpen;
}
// confirm({title, text, ok, cancel, danger}) -> Promise<boolean>. Replaces every "press again to confirm".
function confirmBox(o) {
  o = o || {};
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'dialog';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML = `<h3 id="dlg_t" dir="auto">${esc(o.title || '')}</h3>` + (o.text ? `<p id="dlg_p" dir="auto">${esc(o.text)}</p>` : '') + '<div class="actions"></div>';
    box.setAttribute('aria-labelledby', 'dlg_t');
    if (o.text) box.setAttribute('aria-describedby', 'dlg_p');
    const no = button('btn ghost', o.cancel || X('u_cancel'), () => closePop(false));
    const yes = button('btn' + (o.danger ? ' danger' : ''), o.ok || N('core_ok'), () => closePop(true));
    no.type = yes.type = 'button';
    box.lastChild.append(no, yes);
    openPop(box, false);
    popDone = resolve;
    focusEl(o.danger ? no : yes, true);
  });
}
// toast(text, {kind: 'ok' | 'error', action: {label, onClick}, ms}) -> close(). One line, at most three at a time,
// 4 s (8 s with an action). Things that need a decision are not toasts (TN.state / TN.confirm).
let toastKey = null;
function toastMove(dir) {                              // true = the key was used for the toast's button
  const k = toastKey;
  if (!k) return false;
  if (!k.b.isConnected) { toastKey = null; return false; }
  if (document.activeElement === k.b) { toastKey = null; const f = k.from; k.close(); if (f && shown(f)) focusEl(f); else guardSoon(); return true; }
  if (dir !== 'up' || k.from || sheetOpen || popOpen) return false;
  k.from = document.activeElement;
  return focusEl(k.b, true);
}
function toast(text, o) {
  o = o || {};
  const box = $('#toasts');
  if (!box) return () => {};
  const el = document.createElement('div');
  el.className = 'toast' + (o.kind ? ' k-' + String(o.kind).replace(/[^a-z]/g, '') : '');
  el.innerHTML = (o.kind === 'error' ? icon('warn') : o.kind === 'ok' ? icon('check') : '') + '<span dir="auto"></span>';
  el.querySelector('span').textContent = String(text == null ? '' : text);
  let timer = null, tk = null;
  const close = () => {
    clearTimeout(timer);
    // 11.7.0: the line timed out (or was pushed out) while its button had the focus: the focus goes back to where it came
    // from; before, it was left on nothing and the next arrow started again at the top of the page
    const had = el.contains(document.activeElement), from = had && tk ? tk.from : null;
    el.remove();
    if (!had) return;
    if (toastKey === tk) toastKey = null;
    if (from && shown(from)) focusEl(from, true); else guardSoon();
  };
  if (o.action && o.action.label) {
    const b = button('', o.action.label, () => {
      const k = toastKey && toastKey.b === b ? toastKey.from : null;
      close();
      if (isTvShell()) { if (k && shown(k)) focusEl(k); else guardSoon(); }
      try { if (o.action.onClick) o.action.onClick(); } catch (e) {} });
    b.type = 'button';
    el.append(b);
    // V10 INPUT: a remote could never reach it: the first Up after the line appears goes to its button (marked with an
    // arrow), the next arrow or Back returns to the place before
    if (isTvShell()) { el.classList.add('tvact'); toastKey = tk = {b, close, from: null}; }
  }
  while (box.children.length >= 3) { const f = box.firstChild; if (f._close) f._close(); else f.remove(); }     // 11.7.0: through its close (the focus)
  el._close = close;
  box.append(el);
  const ms = o.ms === 0 ? 0 : Number(o.ms) || (o.action ? (isTvShell() ? 15000 : 8000) : 4000);
  if (ms) timer = setTimeout(close, ms);
  return close;
}
function copyText(text) {
  const done = () => toast(N('core_copied'), {kind: 'ok'});
  const old = () => {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove();
    if (ok) done(); else toast(text, {ms: 12000});
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, old); else old();
}

// ---------------------------------------------------------------- players
// the trailer: a YouTube frame, opened only when the viewer asks for it (no third-party request before that)
// 6.7.5: the trailer plays in the app's own player (YouTube's official embedded player behind our controls, the
// same as every YouTube video); the plain frame in a sheet stays for a player module that cannot take an embed
function openTrailer(key, title) {
  stopRadio();
  const em = {kind: 'youtube', id: String(key || '')};
  provider('player').catch(() => null).then((pl) => {
    let can = false;
    try { can = !!(pl && pl.open && pl.pickEngine && pl.pickEngine({embed: em})[0] === 'embed' && /^[\w-]{6,20}$/.test(em.id)); } catch (e) { can = false; }
    if (can) { try { Promise.resolve(pl.open({embed: em, title: title || t('trailer'), from: 'trailer'})).catch(() => trailerFrame(key, title)); return; } catch (e) { /* the frame below */ } }
    trailerFrame(key, title);
  });
}
function trailerFrame(key, title) {
  modal(`<div class="player"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(key)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="${esc(t('trailer'))}"></iframe></div>` +
        `<div class="detail one"><div><h3 dir="auto">${esc(title || t('trailer'))}</h3><div class="meta">${esc(t('trailer'))} · YouTube</div></div></div>`);
}
function openArchive(d) {
  const title = d.title || d.identifier;
  stopRadio();
  modal(`<div class="player"><iframe src="https://archive.org/embed/${encodeURIComponent(d.identifier)}" allow="autoplay; fullscreen" allowfullscreen title="${esc(title)}"></iframe></div>
    <div class="detail one"><div><h3 dir="auto">${esc(title)}</h3><div class="meta">${bdis([d.year, 'Internet Archive'])}</div>
    <div class="actions" id="acts"></div></div></div>`);
  // 6.7.5: everything plays inside the app; the page on archive.org is offered as an address to copy, not as a way out
  $('#acts').append(favButton({kind: 'web_ia', id: d.identifier, label: title, extra: '', img: iaImg(d.identifier)}),
    button('btn ghost', N('core_copy_link'), () => copyText('https://archive.org/details/' + encodeURIComponent(d.identifier))));
  noteHistory({key: 'ia:' + d.identifier, label: title, thumb: iaImg(d.identifier)});
}
// something only the Kodi build can play (an Idan+ channel, a PVR favourite, a file found through an add-on)
function kodiOnly(title, text, fav) {
  modal(`<div class="detail one"><div><h3 dir="auto">${esc(title)}</h3><div class="meta"><span class="tag alt">${esc(X('kodi_only'))}</span></div>
    <p dir="auto">${esc(text)}</p><div class="actions" id="acts"><a class="btn" href="#/bn" data-autofocus>${esc(N('m_bn'))}</a></div></div></div>`, {size: 'm'});
  if (fav) $('#acts').append(favButton(fav));
}
// ---- V7.0 (addendum T): AI subtitles on live TV, shared by openChannel (here) and iptv.js open().
// PUBLIC API (exported as TN.liveAi):
//   liveAi({video, hls: () => hlsInstance|null, acts: Element, name, titleId}) -> handle
//     handle.reset()      channel/source changed: engine stopped at once (no leftover cues), started again on the next
//                         'loadedmetadata' of the video
//     handle.stop()       sheet closed / channel changed: engine stopped, timers cleared, button removed
//     handle.toLive()     "Back to live": drop the delay (subtitles then lag)
//     handle.delayS()     the current time-shift target in seconds (0 when at the live edge / AI off)
//   Only one handle lives at a time: a new liveAi() stops the previous one (channel change).
//   liveAiCfg() -> extra hls.js config (liveSyncDuration) for a new live hls instance when AI is on.
// CONSUMES (feature-checked, all optional): window.TNSubEngine.start(ctx)/stop()/state()/on(evt, fn)/enabled?(),
//   evt 'progress' payload {targetLeadMs?, leadMs?, latencyMs?}; window.TNAiUi.button?({engine, ctx, compact}) -> Element.
//   ctx = {video, hls, src, kind: 'live', lang: {src: 'auto', dst}, titleId, hold: {maxMs: 0}, track?, tier: 'fast'}
const LIVE_AI_TX = {
  he: {ai_live_back: 'חזרה לשידור החי', ai_live_delay: 'השהיה לכתוביות', ai_live_short: 'AI', ai_live_on: 'תרגום AI בשידור חי', ai_live_off: 'תרגום AI כבוי'},
  en: {ai_live_back: 'Back to live', ai_live_delay: 'Delay for subtitles', ai_live_short: 'AI', ai_live_on: 'AI translation on live', ai_live_off: 'AI translation off'},
  ru: {ai_live_back: 'Вернуться в прямой эфир', ai_live_delay: 'Задержка для субтитров', ai_live_short: 'ИИ', ai_live_on: 'Перевод ИИ в прямом эфире', ai_live_off: 'Перевод ИИ выключен'},
};
I18N.add(LIVE_AI_TX);
const LIVE_LEAD_MIN = 6, LIVE_LEAD_MAX = 20, LIVE_LEAD_DEF = 10;
let liveAiNow = null;
function liveEngine() { const E = window.TNSubEngine; return E && typeof E.start === 'function' ? E : null; }
// V7.0 integration: the AI engine and what it uses are loaded on demand, in order (keys, cache, library, sound reader,
// engine). One shared promise; resolves to TNSubEngine or null (never rejects). aikeys.js is in index.html already.
let aiLoading = null;
function loadAi() {
  if (liveEngine()) return Promise.resolve(liveEngine());
  if (!aiLoading) {
    // 11.6.0: tmem.js (the translation memory) before the engine
    const need = [['TNAiKeys', 'aikeys.js'], ['TNAiCache', 'aicache.js'], ['TNLib', 'tmlib.js'], ['TNTMem', 'tmem.js'], ['TNAudioFetch', 'audiofetch.js'], ['TNSubEngine', 'subengine.js']];
    aiLoading = need.reduce((p, x) => p.then(() => (window[x[0]] ? null : loadAny(x[1]).catch(() => null))), Promise.resolve())
      .then(() => { const E = liveEngine(); if (!E) aiLoading = null; return E; });
  }
  return aiLoading;
}
// AI wanted on live at all: not switched off, and a key of some provider exists
function liveAiWanted() {
  try {
    if (String(cfg.ai_mode || 'auto') === 'off') return false;
    const A = window.TNAI;
    return !!(A && typeof A.keys === 'function' && A.keys().any);
  } catch (e) { return false; }
}
function liveAiOn() {
  const E = liveEngine();
  if (!E) return false;
  try { return typeof E.enabled === 'function' ? !!E.enabled() : true; } catch (e) { return false; }
}
function liveAiCfg() { return liveAiOn() ? {liveSyncDuration: LIVE_LEAD_DEF, liveMaxLatencyDuration: LIVE_LEAD_MAX + 15} : {}; }
// the target lead from what the engine reports (ms) -> seconds, clamped
function liveLeadS(p) {
  if (!p) return 0;
  let ms = Number(p.targetLeadMs) || 0;
  if (!ms && Number(p.latencyMs)) ms = Number(p.latencyMs) * 1.3 + 2000;
  if (!ms) return 0;
  return Math.max(LIVE_LEAD_MIN, Math.min(LIVE_LEAD_MAX, Math.round(ms / 1000)));
}
// the channel's own subtitle track (hls.js first, then the video's text tracks): translated from instead of the sound
function liveOwnTrack(v, h, dst) {
  try {
    const tr = h && h.subtitleTracks;
    if (tr && tr.length) {
      let i = tr.findIndex((x) => x && x.lang && String(x.lang).slice(0, 2) !== dst);
      if (i < 0) i = 0;
      try { h.subtitleTrack = i; h.subtitleDisplay = false; } catch (e) { /* read-only on old builds */ }
      return {kind: 'hls', index: i, lang: tr[i].lang || ''};
    }
    const tt = v && v.textTracks;
    for (let i = 0; tt && i < tt.length; i++) {
      const x = tt[i];
      if (x && (x.kind === 'subtitles' || x.kind === 'captions') && String(x.label || '').indexOf('AI') < 0) {
        try { if (x.mode === 'disabled') x.mode = 'hidden'; } catch (e) { /* engine reads it */ }
        return {kind: 'native', index: i, lang: x.language || ''};
      }
    }
  } catch (e) { /* no track: the sound is used */ }
  return null;
}
function liveAi(o) {
  if (liveAiNow) { try { liveAiNow.stop(); } catch (e) { /* old handle */ } }
  const v = o.video, getHls = typeof o.hls === 'function' ? o.hls : () => null;
  let alive = true, running = false, atLive = false, delay = 0, timer = null, offs = [], btnAi = null, btnLive = null;
  let E = liveEngine();
  const dst = cfg.lang || 'he';
  const hd = {reset, stop, toLive, delayS: () => (running && !atLive ? delay : 0), running: () => running};
  liveAiNow = hd;
  function edge() {
    const h = getHls();
    if (h && Number(h.liveSyncPosition) > 0 && h.latency != null) { try { return v.currentTime + Number(h.latency || 0); } catch (e) { /* below */ } }
    try { const s = v.seekable; if (s && s.length) return s.end(s.length - 1); } catch (e) { /* none */ }
    return 0;
  }
  // keep the picture `delay` seconds behind the live edge (only ever moves back; no pause)
  function shift() {
    if (!alive || !running || atLive || !delay || !v) return;
    const h = getHls();
    if (h && h.config) { try { h.config.liveSyncDuration = delay; h.config.liveMaxLatencyDuration = delay + 15; } catch (e) { /* frozen config */ } }
    const end = edge();
    if (!end) return;
    const behind = end - v.currentTime;
    if (behind < delay - 1.5) { try { v.currentTime = Math.max(0, end - delay); } catch (e) { /* not seekable yet */ } }
    if (btnLive) btnLive.hidden = false;
  }
  function begin() {
    if (!alive || !E || running || !v) return;
    const h = getHls();
    const ctx = {video: v, hls: h, src: o.src || '', kind: 'live', lang: {src: 'auto', dst}, titleId: o.titleId || '', hold: {maxMs: 0}, tier: 'fast'};
    const track = liveOwnTrack(v, h, dst);
    if (track) ctx.track = track;
    try { E.start(ctx); running = true; } catch (e) { running = false; return; }
    delay = LIVE_LEAD_DEF;
    if (typeof E.on === 'function') {
      try {
        const off = E.on('progress', (p) => { const s = liveLeadS(p); if (s && running) { delay = s; shift(); } });
        if (typeof off === 'function') offs.push(off);
        // the real engine reports the measured lead as state.liveLead (seconds)
        const off2 = E.on('state', (st) => { const s = st && Number(st.liveLead) ? liveLeadS({targetLeadMs: Number(st.liveLead) * 1000}) : 0; if (s && running && !atLive) { delay = s; shift(); } });
        if (typeof off2 === 'function') offs.push(off2);
      } catch (e) { /* events optional */ }
    }
    clearInterval(timer);
    timer = setInterval(shift, 3000);
    shift();
    paint();
  }
  function halt() {
    clearInterval(timer); timer = null;
    offs.forEach((f) => { try { f(); } catch (e) { /* gone */ } }); offs = [];
    if (running && E && typeof E.stop === 'function') { try { E.stop(); } catch (e) { /* stopped */ } }
    running = false;
    if (btnLive) btnLive.hidden = true;
    paint();
  }
  function reset() { halt(); atLive = false; if (alive && liveAiOn() && v && v.readyState >= 1) begin(); }
  function stop() { alive = false; halt(); if (v) v.removeEventListener('loadedmetadata', onMeta); [btnAi, btnLive].forEach((b) => { if (b) b.remove(); }); if (liveAiNow === hd) liveAiNow = null; }
  function toLive() {
    atLive = true;
    const end = edge();
    if (end && v) { try { v.currentTime = Math.max(0, end - 1); } catch (e) { /* stays */ } }
    const h = getHls();
    if (h && h.config) { try { h.config.liveSyncDuration = 3; } catch (e) { /* frozen */ } }
    if (E && typeof E.backToLive === 'function') { try { E.backToLive(); } catch (e) { /* engine gone */ } }
    paint();
  }
  function paint() {
    if (btnLive) { btnLive.hidden = !running; btnLive.textContent = N(atLive ? 'ai_live_delay' : 'ai_live_back'); }
    if (btnAi && !btnAi.tnExternal) { btnAi.setAttribute('aria-pressed', String(running)); btnAi.title = N(running ? 'ai_live_on' : 'ai_live_off'); btnAi.classList.toggle('on', running); }
  }
  function onMeta() { if (alive && !running && liveAiOn()) begin(); }
  if (!E) {                                         // not loaded yet: load it when AI is wanted, then set up
    if (liveAiWanted()) loadAi().then((x) => { if (x && alive && liveAiNow === hd) { E = x; setup(); } });
    return hd;
  }
  setup();
  return hd;
  function setup() {
  if (v) v.addEventListener('loadedmetadata', onMeta);
  if (o.acts) {
    const UI = window.TNAiUi;
    if (UI && typeof UI.button === 'function') {
      try { btnAi = UI.button({engine: E, compact: true, ctx: {video: v, kind: 'live', titleId: o.titleId || ''}, onStart: () => { if (!running) begin(); }, onStop: halt}); } catch (e) { btnAi = null; }
      if (btnAi) btnAi.tnExternal = true;
    }
    if (!btnAi) {
      btnAi = button('btn ghost ai-live', N('ai_live_short'), () => { if (running) halt(); else { atLive = false; begin(); } });
    }
    btnLive = button('btn ghost ai-live-back', N('ai_live_back'), () => { if (atLive) { atLive = false; shift(); paint(); } else toLive(); });
    btnLive.hidden = true;
    o.acts.append(btnAi, btnLive);
  }
  if (v && v.readyState >= 1) onMeta();
  }
}
// A live channel in the sheet. hls.js when the browser can run it (also on Chrome for Android, which only says
// "maybe" for native HLS), the browser's own HLS otherwise (Safari, iOS). The build's table may name several streams
// of a channel: the next one is tried when one fails; when all failed the viewer gets a message with "try again" and
// "copy the address" (for VLC / Kodi) instead of a black box.
function openChannel(c) {
  // IPTV shapes hls.js cannot read (raw MPEG-TS, DASH, an Xtream address, http): the Live TV player has their engines
  if (!c.key && !c.kodi_only && (/^http:/i.test(c.url || '') || /\.(ts|mpd)([?#]|$)|\/[^/?]+\/[^/?]+\/\d+$/i.test(c.url || ''))) {
    provider('iptv').then((I) => { if (I && I.openUrl) I.openUrl(c.name, c.url, c.logo); });
    return undefined;
  }
  const name = chName(c), favId = c.key ? 'il:' + c.key : c.url;
  const fav = {kind: 'web_channel', id: favId, label: name, extra: httpsOnly(c.logo), img: c.logo || ''};
  if (c.kodi_only || !httpsOnly(c.url)) return kodiOnly(name, X(c.why === 'youtube' ? 'kodi_yt' : 'kodi_idan'), store.isFav('web_channel', favId) ? fav : null);
  stopRadio();
  modal(`<div class="player" id="chp"><video id="vid" controls autoplay playsinline x-webkit-airplay="allow"></video><span class="spinner pwait" id="chw"></span></div>
    <div class="detail one"><div><h3 dir="auto">${esc(name)}</h3><div class="meta">${bdis([c.group, 'LIVE'])}</div>
    <div class="actions" id="acts"></div></div></div>`);
  $('#acts').append(favButton(fav));
  noteHistory({key: 'ch:' + favId, label: name, play: c.url, thumb: httpsOnly(c.logo)});
  const urls = c.urls && c.urls.length ? c.urls : [c.url], v = $('#vid'), wait = $('#chw'), box = $('#chp');
  let at = 0;
  const mine = () => $('#vid') === v;
  // V7.0: AI subtitles on live (liveAi above); a new channel stops the previous one, closing the sheet stops this one
  const ai = liveAi({video: v, hls: () => (mine() ? hls : null), acts: $('#acts'), name, titleId: 'live:' + favId, src: urls[0]});
  if (typeof MutationObserver === 'function') {
    const mo2 = new MutationObserver(() => { if (!mine()) { ai.stop(); mo2.disconnect(); } });
    try { mo2.observe($('#sheet') || document.body, {childList: true, subtree: true}); } catch (e) { /* stopped with the next channel */ }
  }
  // 6.7.5: start timing (perf.js). Every stage of a live start is marked; the record ends at the picture, at the
  // "could not play" card, or when the sheet is closed before either.
  const PF = self.TNPerf || null;
  let perfId = PF ? PF.begin('live', {title: name, host: urls[0], from: 'channel'}) : '', perfOpen = !!perfId;
  const pmark = (stage, x) => { if (PF && perfOpen) PF.mark(stage, x == null ? {id: perfId} : {id: perfId, x}); };
  const pend = (how) => { if (PF && perfOpen) { perfOpen = false; const cur = PF.current(); if (cur && cur.id === perfId) PF.end(how); } };
  pmark('open');
  if (PF && typeof MutationObserver === 'function') {                // the sheet was closed (it is emptied) before the picture came
    const mo = new MutationObserver(() => { if (!perfOpen) return mo.disconnect(); if (!mine()) { pend('closed'); mo.disconnect(); } });
    try { mo.observe($('#sheet') || document.body, {childList: true, subtree: true}); } catch (e) { /* timing only */ }
  }
  const over = (html) => { const old = box.querySelector('.perr'); if (old) old.remove(); if (html == null) return null; const d = document.createElement('div'); d.className = 'perr'; d.setAttribute('role', 'alert'); d.innerHTML = html; box.append(d); return d; };
  const failed = () => {
    if (!mine()) return;
    pmark('error', 'all_failed'); pend('error');
    wait.hidden = true;
    const d = over(`<b dir="auto">${esc(N('core_live_fail'))}</b>`);
    const acts = document.createElement('div');
    acts.className = 'actions';
    const again = button('btn', N('core_retry'), () => {
      at = 0; over(null);
      if (PF) { perfId = PF.begin('live', {title: name, host: urls[0], from: 'retry'}); perfOpen = !!perfId; pmark('open'); }
      start();
    });
    again.setAttribute('data-autofocus', '');
    acts.append(again, button('btn ghost', N('core_copy_link'), () => copyText(urls[0])));
    d.append(acts);
    if (inputMode === 'key' || isTvShell()) focusEl(again, true);
  };
  const next = () => { if (!mine()) return; if (at + 1 < urls.length) { at++; pmark('switch', at); start(); } else failed(); };
  // 6.5.1: hls.js is no longer loaded with the page (index.html): it is fetched when something plays. With the library
  // there, or on a browser that plays HLS itself (iPhone), the start stays synchronous, so the press still reaches play().
  function start() {
    wait.hidden = false;
    ai.reset();                                   // another stream of the channel: no leftover cues
    if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
    const nativeHls = !!v.canPlayType('application/vnd.apple.mpegurl') && !window.MediaSource && !window.ManagedMediaSource;
    if (window.Hls || nativeHls) { pmark('module', 'ready'); return begin(); }
    const my = at;
    ensureHls().then(() => { pmark('module', 'loaded'); if (mine() && at === my && !hls) begin(); });
  }
  function begin() {
    if (window.Hls && window.Hls.isSupported()) {
      pmark('engine_pick', 'hls');
      hls = new window.Hls(hlsCfg(liveAiCfg()));
      hlsWatch(hls);
      hls.on(window.Hls.Events.ERROR, (ev, data) => { if (data && data.fatal) next(); });
      if (window.Hls.Events.MANIFEST_PARSED) hls.on(window.Hls.Events.MANIFEST_PARSED, () => pmark('manifest'));
      hls.loadSource(urls[at]);
      hls.attachMedia(v);
    } else { pmark('engine_pick', 'video'); v.src = urls[at]; }
    pmark('src_set');
    const p = v.play();
    if (p && p.catch) p.catch((e) => {          // the browser refused to start with sound: one clear button
      if (!mine() || !e || e.name !== 'NotAllowedError') return;
      wait.hidden = true;
      const d = over('');
      const b = labelButton('btn', 'play', N('core_press_play'), () => { over(null); v.play().catch(() => {}); });
      d.append(b);
    });
  }
  v.addEventListener('error', () => { if (!hls) next(); });
  v.addEventListener('waiting', () => { wait.hidden = false; });
  v.addEventListener('playing', () => { wait.hidden = true; over(null); pmark('playing'); if (!v.requestVideoFrameCallback) { pmark('first_frame'); pend('playing'); } });
  v.addEventListener('canplay', () => { wait.hidden = true; });
  v.addEventListener('loadedmetadata', () => pmark('metadata'));
  // the first picture: the frame callback where the browser has one, else the first moment the clock moved
  if (v.requestVideoFrameCallback) { try { v.requestVideoFrameCallback(() => { pmark('first_frame'); pmark('playing'); pend('playing'); }); } catch (e) { /* timing only */ } }
  else v.addEventListener('timeupdate', () => { if (v.currentTime > 0) { pmark('first_frame'); pend('playing'); } });
  start();
}
// radio plays in the mini player above the tab bar / at the bottom of the content, so the viewer can keep browsing
const audio = new Audio();
audio.preload = 'none';
let radioNow = null;
const radioBar = $('#radiobar');
const radioId = () => (radioNow && radioNow.stationuuid != null ? String(radioNow.stationuuid) : '');
// the card of the station in the bar: .radio-on (+ .radio-paused while it is not sounding), on every list that shows it
function markRadio() {
  const id = radioId(), idle = !!id && (audio.paused || !!audio.error);
  document.querySelectorAll('.radio-card').forEach((c) => {
    const on = !!id && c.dataset.id === id;
    c.classList.toggle('radio-on', on);
    c.classList.toggle('radio-paused', on && idle);
    if (on) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current');
  });
  emit('radio', id);
}
function radioState() {
  markRadio();
  if (!radioNow || radioBar.hidden) return;
  const b = radioBar.querySelector('#rbplay'), sub = radioBar.querySelector('.rb-t span');
  const err = !!audio.error && !!audio.getAttribute('src');
  if (b) { b.innerHTML = icon(audio.paused || err ? 'play' : 'pause'); b.setAttribute('aria-label', audio.paused || err ? t('play') : N('core_pause')); }
  if (sub) { sub.textContent = err ? N('core_radio_fail') : radioNow.country || ''; sub.classList.toggle('err', err); }
  if (err) radioBar.classList.remove('wait');
}
['playing', 'pause', 'error', 'emptied'].forEach((ev) => audio.addEventListener(ev, () => { if (ev !== 'pause') radioBar.classList.remove('wait'); radioState(); }));
['waiting', 'loadstart', 'stalled'].forEach((ev) => audio.addEventListener(ev, () => { if (radioNow && !audio.paused) radioBar.classList.add('wait'); }));
function radioStart() {
  if (!radioNow) return;
  radioBar.classList.add('wait');
  if (audio.error || audio.getAttribute('src') !== radioNow.url_resolved) audio.src = radioNow.url_resolved;
  const p = audio.play();
  if (p && p.catch) p.catch(() => { radioBar.classList.remove('wait'); radioState(); });
}
function playRadio(s) {
  const name = String(s.name || '').trim();
  radioNow = Object.assign({}, s, {name});
  radioBar.hidden = false;
  HTML.classList.add('has-radio');
  radioBar.innerHTML = `<i class="rb-line"></i><img alt=""><div class="rb-t" dir="auto"><b></b><span></span></div><span id="rbfav"></span>`;
  const img = radioBar.querySelector('img');
  img.onerror = () => { img.onerror = null; img.src = 'icon.png'; };
  img.src = httpsOnly(s.favicon) || 'icon.png';
  radioBar.querySelector('b').textContent = name;
  $('#rbfav').append(favButton({kind: 'radio', id: s.stationuuid, label: name, extra: s.url_resolved, img: httpsOnly(s.favicon)}));
  const pp = iconButton('iconbtn', 'pause', N('core_pause'), () => { if (audio.paused || audio.error) radioStart(); else audio.pause(); });
  pp.id = 'rbplay';
  const stop = iconButton('iconbtn', 'close', t('stop'), stopRadio);
  stop.id = 'rbstop';
  radioBar.append(pp, stop);
  audio.src = s.url_resolved;
  radioStart();
  radioState();
  noteHistory({key: 'radio:' + s.stationuuid, label: name, play: s.url_resolved, thumb: httpsOnly(s.favicon)});
  if ('mediaSession' in navigator && window.MediaMetadata) {
    try {
      navigator.mediaSession.metadata = new window.MediaMetadata({title: name, artist: s.country || 'BN Stream', artwork: httpsOnly(s.favicon) ? [{src: s.favicon}] : [{src: 'icon-192.png', sizes: '192x192', type: 'image/png'}]});
      navigator.mediaSession.setActionHandler('play', radioStart);
      navigator.mediaSession.setActionHandler('pause', () => audio.pause());
      navigator.mediaSession.setActionHandler('stop', stopRadio);
    } catch (e) {}
  }
}
function stopRadio() {
  if (!radioNow && radioBar.hidden) return;
  radioNow = null;
  audio.pause();
  audio.removeAttribute('src');
  try { audio.load(); } catch (e) {}
  radioBar.hidden = true;
  radioBar.classList.remove('wait');
  HTML.classList.remove('has-radio');
  markRadio();
  // 11.15 INPUT: the handlers go too: a car's / lock screen's Play after a stop started a station that was no longer there
  if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = null; for (const a of ['play', 'pause', 'stop']) { try { navigator.mediaSession.setActionHandler(a, null); } catch (e) { /* none */ } } } catch (e) {} }
}

// ---------------------------------------------------------------- screens: menu and Home
function menuTile(k, ic) {
  const a = document.createElement('a');
  a.className = 'tile';
  a.href = '#/' + k;
  a.setAttribute('data-key', 'm:' + k);
  a.innerHTML = `<span class="ic">${icon(ic)}</span><b>${esc(N('m_' + k))}</b><small>${esc(N('ms_' + k))}</small>`;
  return a;
}
// every page of the app in three groups (Watch, My things, System): the Kodi root list, nothing lost
function menuGroups(into) {
  for (const g of SC.GROUPS) {
    const h = document.createElement('h2');
    h.className = 'menuh';
    h.textContent = N('grp_' + g);
    const box = document.createElement('div');
    box.className = 'menu';
    MENU.filter((m) => m[2] === g).forEach((m) => box.append(menuTile(m[0], m[1])));
    into.append(h, box);
    if (g === 'system') into.append(transferBox(box));
  }
}
// 7.1: Transfer & Sync - one box below the last row of the System tiles, centred (its width = one tile, kept in the
// CSS custom property --xfer-w). Up from it lands on the tile above its middle (data-nav-up="overlap", see move()).
const XFER_T = {he: ['העברה וסנכרון', 'העברת הגדרות וחשבונות למכשיר אחר'], en: ['Transfer & Sync', 'Move settings and accounts to another device'],
                ru: ['Перенос и синхронизация', 'Перенос настроек и аккаунтов на другое устройство']};
function transferBox(grid) {
  const row1 = document.createElement('div');
  row1.className = 'xferrow';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'tile tile_xfer';
  b.setAttribute('data-key', 'm:transfer');
  b.setAttribute('data-nav-up', 'overlap');
  const tx = XFER_T[cfg.lang] || XFER_T.en;
  b.innerHTML = `<span class="ic">${icon('device')}</span><b>${esc(tx[0])}</b><small>${esc(tx[1])}</small>`;
  b.onclick = () => {
    // 7.1: transfer.js loads on demand; the box opens the receiver (code box + QR); the sender / manual windows are inside
    (window.TNTransfer ? Promise.resolve(window.TNTransfer) : loadModule('transfer').then(() => window.TNTransfer, () => null)).then((T) => {
      if (T && typeof T.openReceive === 'function') { try { T.openReceive(); } catch (e) { toast(String(e && e.message || e), {kind: 'err'}); } }
      else toast(N('core_soon') || tx[0], {kind: 'info'});
    });
  };
  // 7.1.3 (owner 03/12): full-width boxes, same outer edges as the tiles above; the sleep-aware tool (V9.0) sits above
  const sl = document.createElement('button');
  sl.type = 'button';
  sl.className = 'tile tile_xfer tile_sleep';
  sl.setAttribute('data-key', 'm:sleep');
  const st = ({he: ['מעקב ערנות', 'זיהוי הירדמות בצפייה עם שעון או צמיד'], en: ['Sleep watch', 'Pause when you fall asleep, with a watch or band'], ru: ['Контроль сна', 'Пауза, когда вы уснули, по часам или браслету']})[cfg.lang] || ['Sleep watch', ''];
  sl.innerHTML = `<span class="ic">${icon('eye')}</span><b>${esc(st[0])}</b><small>${esc(st[1])}</small>`;
  sl.onclick = () => go('#/sleep');                // V9.0 (4יד): web/sleep.js draws #/sleep (TNSleep.open() goes there too)
  row1.append(sl, b);
  // width = one tile; centre = the middle of the last row of tiles (--xfer-x, from the row's start edge)
  const fit = () => {
    const ts = Array.from(grid.querySelectorAll('.tile')), t = ts[0];
    if (!t || !t.offsetWidth) return;
    row1.style.setProperty('--xfer-w', t.offsetWidth + 'px');
    const lastTop = Math.max.apply(null, ts.map((x) => x.offsetTop)), last = ts.filter((x) => Math.abs(x.offsetTop - lastTop) < 4);
    const gr = grid.getBoundingClientRect(), rs = last.map((x) => x.getBoundingClientRect());
    const mid = (Math.min.apply(null, rs.map((r) => r.left)) + Math.max.apply(null, rs.map((r) => r.right))) / 2 - gr.left;
    row1.style.setProperty('--xfer-x', (cfg.lang === 'he' ? gr.width - mid : mid) + 'px');
  };
  // 7.0.2 fix (live check at 375 px): the first fit ran before the phone layout settled (box 239 px wide and 52 px off
  // the middle of 168 px tiles) and only a window resize fixed it. Now the grid's own size changes re-fit the box too;
  // the observer / listener let go once the page is left.
  let ro = null;
  const refit = () => {
    if (!row1.isConnected && row1.dataset.fitted) { if (ro) ro.disconnect(); window.removeEventListener('resize', refit); return; }
    fit(); if (row1.isConnected) row1.dataset.fitted = '1';
  };
  setTimeout(refit, 0);
  setTimeout(refit, 400);
  if (typeof window.ResizeObserver === 'function') { ro = new window.ResizeObserver(() => refit()); ro.observe(grid); }
  window.addEventListener('resize', refit);
  return row1;
}
// 5.1: display size. 100 % by default; the viewer changes it with - / + or by typing a percentage (50-200), kept in
// the browser settings of this device (never synced). CSS zoom scales the whole interface, the player included.
// 6.5: the lite look of this device ('auto' | 'on' | 'off'), browser storage only (never synced, never backed up)
function litePref() { try { return localStorage.getItem('bn_lite') || 'auto'; } catch (e) { return 'auto'; } }
function setLite(v) { try { if (v === 'auto') localStorage.removeItem('bn_lite'); else localStorage.setItem('bn_lite', v); } catch (e) {} applyCfg(); }
const ZOOM_MIN = 50, ZOOM_MAX = 200, ZOOM_STEP = 10;
const zoomOf = (x) => { const n = Math.round(Number(String(x).replace('%', '').trim())); return n >= ZOOM_MIN && n <= ZOOM_MAX ? n : (n > ZOOM_MAX ? ZOOM_MAX : n > 0 ? ZOOM_MIN : 100); };
// 23/12: CSS zoom exists in Chrome / Edge / Safari and in Firefox only since 126. In an older Firefox (ESR 115: the last
// one for Windows 7 / 8.1 and macOS 10.12-10.14) the zoom did nothing, but --uiz still divided the "in windows" heights
// (style.css / v10.css): on a monitor wider than 1920 px the player filled only 3/4 of the screen and dialogs were cut
// short, and the display-size buttons did nothing. There: no --uiz, and the display-size row is hidden (the browser's
// own Ctrl + / Ctrl - still works).
const zoomWorks = () => { try { return !window.CSS || !CSS.supports || CSS.supports('zoom', '2'); } catch (e) { return true; } };
// 11.15: the zoom is the screen fit's scale (web/fit.js decide: the automatic scale of this screen x the viewer's own
// size, cfg.zoom) - decided in applyCfg. The TV shell is never zoomed: its rem follows --fit-rem (style.css).
let fitRes = null;
function applyZoom() {
  if (!zoomWorks()) { HTML.style.removeProperty('zoom'); HTML.style.removeProperty('--uiz'); return; }
  let z = fitRes ? fitRes.zoom : zoomOf(cfg.zoom || 100) / 100;
  if (!fitRes && V10 && shellName === 'desktop') { const w = window.innerWidth || 0; if (w > 1920) z *= w / 1920; }
  HTML.style.zoom = Math.abs(z - 1) < 0.001 ? '' : String(Math.round(z * 1000) / 1000);
  HTML.style.setProperty('--uiz', String(Math.round(z * 1000) / 1000));      // the zoom scales vh too: v10.css divides by it
}
function zoomControl() {
  const box = document.createElement('div');
  box.className = 'zoomctl';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', N('set_zoom'));
  const mk = (txt, label) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost zoombtn'; b.textContent = txt; b.setAttribute('aria-label', label); return b; };
  // (V10 U2, defect D6: the reset button is named "Reset" and shows only when the size is not 100 % - no second "100%")
  const minus = mk('\u2212', N('set_zoom_out')), plus = mk('+', N('set_zoom_in')), reset = mk(V10 ? V10.text(cfg.lang, 'zoom_reset') : '100%', N('set_zoom_reset'));
  const inp = document.createElement('input');
  inp.type = 'text'; inp.inputMode = 'numeric'; inp.className = 'input zoominp'; inp.setAttribute('aria-label', N('set_zoom_pct')); inp.maxLength = 4; inp.dir = 'ltr';
  const show = () => {
    const ae = document.activeElement;      // 11.12.0: − / + disabled at 50 % / 200 % under the focus: keep the focus in the control (TV)
    const z = fitRes ? fitRes.user : zoomOf(cfg.zoom || 100), lim = fitRes ? fitRes.lim : {lo: ZOOM_MIN, hi: ZOOM_MAX};
    inp.value = z + '%'; minus.disabled = z <= lim.lo; plus.disabled = z >= lim.hi;
    if (ae === minus && minus.disabled) focusEl(plus, true); else if (ae === plus && plus.disabled) focusEl(minus, true);
    if (V10) { const had = document.activeElement === reset; reset.hidden = z === 100; if (had && reset.hidden) focusEl(inp, true); }
  };
  // 11.15: within the sizes where this screen's layout still fits (TNFit.limits); applyCfg re-decides shell and zoom
  const cur = () => (fitRes ? fitRes.user : zoomOf(cfg.zoom || 100));
  const set = (z) => {
    let v = zoomOf(z);
    if (fitRes) v = Math.max(fitRes.lim.lo, Math.min(fitRes.lim.hi, v));
    cfg.zoom = v; put('cfg', cfg); const was = shellName; applyCfg(); if (was !== shellName) emit('shell', shellName); show(); emit('settings', 'zoom');
  };
  minus.onclick = () => set(cur() - ZOOM_STEP);
  plus.onclick = () => set(cur() + ZOOM_STEP);
  reset.onclick = () => set(100);
  inp.onchange = () => set(inp.value);
  inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); set(inp.value); } };
  inp.onfocus = () => { try { inp.select(); } catch (e) { /* not selectable */ } };
  box.append(minus, inp, plus, reset);
  show();
  // 23/12: no CSS zoom in this browser (above): the row that holds the control is not shown
  if (!zoomWorks() && shellName !== 'tv') { box.hidden = true; setTimeout(() => { const r = box.closest('.setrow,.zoomrow'); if (r) r.hidden = true; }, 0); }
  return box;
}
function pageMenu() {
  if (V10) return V10.more(v10kit());                // V10 U2: the More page of the 6-entry menu (v10.js)
  page('menu', N('nav_more'));
  const z = document.createElement('div');
  z.className = 'zoomrow';
  const lab = document.createElement('b');
  lab.textContent = N('set_zoom');
  z.append(lab, zoomControl());
  view.append(z);
  menuGroups(view);
}
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => { try { return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; } catch (e) { return false; } };
function installNow() {
  if (!installEvt) return;
  const ev = installEvt;
  installEvt = null;
  try { ev.prompt(); if (ev.userChoice) ev.userChoice.then(() => emit('install', null), () => {}); } catch (e) {}
  put('install_seen', 1);
}
function banner(ic, title, text, acts) {
  const el = document.createElement('div');
  el.className = 'banner';
  el.innerHTML = icon(ic) + `<div class="btxt"><b dir="auto">${esc(title)}</b>${text ? `<small dir="auto">${esc(text)}</small>` : ''}</div><div class="bacts"></div>`;
  acts.forEach((a) => a && el.lastChild.append(a));
  return el;
}
const linkBtn = (cls, text, href) => { const a = document.createElement('a'); a.className = cls; a.href = href; a.textContent = text; return a; };
// the picture of a history entry's wide artwork (Kodi keeps image://<encoded address>/)
const fanartOf = (h) => SC.picOf({thumb: h && typeof h.fanart === 'string' ? h.fanart : ''});
// V9.0.x: ☾ on the history / continue-watching cards of a title with a sleep mark (web/sleep.js marks: this device's
// store tnsleep_marks {v: 1, m: {<history key>: mark}}; read straight from the store while sleep.js is not loaded)
function sleepMarks() {
  try { return (window.TNSleep && TNSleep.marks ? TNSleep.marks() : (JSON.parse(localStorage.getItem('tnsleep_marks') || 'null') || {}).m) || {}; } catch (e) { return {}; }
}
function sleepBadge(marks, key) {
  if (!marks || !key || !marks[key]) return null;
  const s = document.createElement('span');
  s.className = 'slp-mark';
  s.textContent = '☾ ';
  s.title = ({he: 'נרדמת כאן', en: 'You fell asleep here', ru: 'Здесь вы уснули'})[cfg.lang] || 'You fell asleep here';
  s.setAttribute('role', 'img');
  s.setAttribute('aria-label', s.title);
  return s;
}
function continueCard(c) {
  const h = c.entry, tg = SC.histTarget(h), m = /^tv:\d+:(\d+):(\d+)$/.exec(String(h.key));
  const se = m ? 'S' + String(m[1]).padStart(2, '0') + 'E' + String(m[2]).padStart(2, '0') : '';
  const sub = [se, c.left ? N('home_left', SC.leftText(c.left)) : ''].filter(Boolean).join(' · ');
  const pic = fanartOf(h) || SC.picOf(h) || (tg.type === 'title' ? store.art(tg.media === 'movie' ? 'movie' : 'series', tg.id) : '');
  const el = card(pic, String(h.label || h.key), sub, () => openHistory(h, tg), 'land', '', {progress: c.frac || 0.02, key: 'h:' + h.key,
    hero: {kicker: N('home_continue'), title: String(h.label || ''), meta: [se, c.left ? N('home_left', SC.leftText(c.left)) : ''], text: typeof h.plot === 'string' ? h.plot : '', backdrop: fanartOf(h)}});
  if (!pic && tg.type === 'title') lazyPoster(el.querySelector('.img'), tg.media, tg.id);
  { const sm = sleepBadge(sleepMarks(), h.key), tt = sm && el.querySelector('.t'); if (tt) tt.prepend(sm); }   // the same labelled ☾ as the history / continue cards
  return el;
}
let homeHero = null, heroFollow = null;
// 11.8.1 (owner's answer 1): a Home row of its own with exactly the videos of the Continue watching page (#/continue,
// marks.js: bn_marks of the current user, newest first), each opening at its locked place; none when it is empty. Read
// from the store (marks.js loads 1.5 s after start); a press loads it if needed. The history row above stays as it was.
// Kept in its own box (.mk-home), drawn again when the marks change (a viewing finished under the player, the sync).
let mkHomeT = 0, mkHomeOn = false;
function marksRow(root) {
  const box = document.createElement('div');
  box.className = 'mk-home';
  root.append(box);
  marksFill(box);
  if (!mkHomeOn) { mkHomeOn = true; on('marks', marksRedraw); }     // once (LISTENERS exists only after start)
}
function marksRedraw() {
  clearTimeout(mkHomeT);
  mkHomeT = setTimeout(() => {
    const box = view.querySelector('.mk-home');
    if (!box) return;
    const a = document.activeElement, had = a && box.contains(a) ? a.getAttribute('data-key') || '' : '';
    box.replaceChildren();
    marksFill(box);
    if (!had) return;
    let f = null;
    try { f = box.querySelector('[data-key="' + had.replace(/["\\]/g, '\\$&') + '"]'); } catch (e) { f = null; }
    f = f || box.querySelector('.card') || view.querySelector('.card, .btn, a[href]');
    if (f) focusEl(f, true);
  }, 150);
}
function marksFill(root) {
  let st = null;
  try { const a = get('marks', null); st = a && a.u && typeof a.u === 'object' ? a.u[String(store.current ? store.current() : 'u1')] : null; } catch (e) { st = null; }
  const its = st && st.items && typeof st.items === 'object' && !Array.isArray(st.items) ?
    Object.keys(st.items).map((k) => st.items[k]).filter((x) => x && typeof x === 'object' && x.key != null).sort((a, b) => (b.at || 0) - (a.at || 0)) : [];
  if (!its.length) return;
  const clk = (x) => { x = Math.max(0, Math.floor(Number(x) || 0)); const h = Math.floor(x / 3600), m = Math.floor(x / 60) % 60, ss = String(x % 60).padStart(2, '0'); return h ? h + ':' + String(m).padStart(2, '0') + ':' + ss : m + ':' + ss; };
  const sc = row(X('home_marked'), {into: root, shape: 'land', more: '#/continue'});
  its.slice(0, 20).forEach((it) => {
    const key = String(it.key), lock = it.lock > 0 ? it.lock : Number(it.t) || 0, d = Number(it.d) || 0, m = /^(movie|tv):(\d+)/.exec(key);
    let pic = httpsOnly(typeof it.poster === 'string' ? it.poster : '') || '';
    if (!pic && m) { try { pic = store.art(m[1] === 'movie' ? 'movie' : 'series', m[2]) || ''; } catch (e) { pic = ''; } }
    const sub = [typeof it.sub === 'string' ? it.sub : '', clk(lock) + (d ? ' / ' + clk(d) : '')].filter(Boolean).join(' · ');
    const el = card(pic, String(it.title || key), sub, () => {
      loadModule('marks').then(() => (window.TNMarks && typeof TNMarks.reopen === 'function' ? TNMarks.reopen(it) : null)).catch(() => toast(N('core_error'), {kind: 'error'}));
    }, 'land', '', {progress: d ? lock / d : 0.02, key: 'hm:' + key});
    if (!pic && m) lazyPoster(el.querySelector('.img'), m[1], m[2]);
    sc.append(el);
  });
}
function tmdbRow(root, title, path, params, type, more, rank) {
  if (!tmdbKey()) return;
  row(title, {into: root, more, load: async (sc) => {
    const d = await tmdb(path, params);
    if (V10) V10.note(type, d.results);              // V10 U2: the time chips filter what Home already loaded
    (d.results || []).filter((r) => r.poster_path).slice(0, 20).forEach((r) => sc.append(tmdbCard(Object.assign({media_type: type}, r))));
    if (rank && window.TNCine) TNCine.rank(sc);      // the week's first ten carry their number
  }});
}
// 7.0: phone/tablet/desktop show "continue watching" as one compact strip at the very top of Home (small thumb,
// title, what is left, a thin progress line); the TV keeps the big hero + landscape row
function continueStrip(cont) {
  const box = document.createElement('section');
  box.className = 'cw-strip';
  const head = document.createElement('div');
  head.className = 'cw-h';
  const t = document.createElement('span');
  t.textContent = N('home_continue');
  head.append(t, linkBtn('cw-all', N('core_see_all'), '#/history'));
  const sc = document.createElement('div');
  sc.className = 'cw-row';
  cont.slice(0, 12).forEach((c, i) => {
    const h = c.entry, tg = SC.histTarget(h), m = /^tv:\d+:(\d+):(\d+)$/.exec(String(h.key));
    const se = m ? 'S' + String(m[1]).padStart(2, '0') + 'E' + String(m[2]).padStart(2, '0') : '';
    const pic = fanartOf(h) || SC.picOf(h) || (tg.type === 'title' ? store.art(tg.media === 'movie' ? 'movie' : 'series', tg.id) : '');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cw-mini';
    if (i === 0) b.setAttribute('data-autofocus', '');
    const img = document.createElement('span');
    img.className = 'cw-img';
    if (pic) img.style.backgroundImage = 'url("' + String(pic).replace(/["\\\n]/g, '') + '")';
    const play = document.createElement('span');
    play.className = 'cw-play';
    play.setAttribute('aria-hidden', 'true');
    img.append(play);
    const txt = document.createElement('span');
    txt.className = 'cw-txt';
    const a = document.createElement('b');
    a.textContent = String(h.label || h.key);
    { const sm = sleepBadge(sleepMarks(), h.key); if (sm) a.prepend(sm); }       // V9.0.x: fell asleep on this one
    const s = document.createElement('small');
    s.textContent = [se, c.left ? N('home_left', SC.leftText(c.left)) : ''].filter(Boolean).join(' · ');
    txt.append(a, s);
    const bar = document.createElement('i');
    bar.className = 'cw-bar';
    bar.style.width = Math.max(4, Math.min(100, Math.round((c.frac || 0.02) * 100))) + '%';
    b.append(img, txt, bar);
    b.title = String(h.label || '');
    b.addEventListener('click', () => openHistory(h, tg));
    if (!pic && tg.type === 'title') { try { lazyPoster(img, tg.media, tg.id); } catch (e) {} }
    sc.append(b);
  });
  box.append(head, sc);
  return box;
}
const HOME = {
  continue(root, cont) {
    if (!cont.length || !isTvShell()) return;   // 7.0: off TV it is the compact strip at the top
    const sc = row(N('home_continue'), {into: root, shape: 'land', more: '#/history'});
    cont.forEach((c) => sc.append(continueCard(c)));
  },
  favs(root) {
    const all = favItems().filter((x) => x[1].group === 'movies' || x[1].group === 'tv').slice(0, 20);
    if (!all.length) return;
    const sc = row(N('m_favs'), {into: root, more: '#/favs'});
    all.forEach(([f, v]) => sc.append(favCard(f, v)));
  },
  live(root) {
    row(N('home_live'), {into: root, shape: 'wide', more: '#/live', load: async (sc) => {
      const list = (await channels('tn')).filter((c) => !c.kodi_only).slice(0, 20);
      let epg = null;
      try { epg = await provider('epg'); if (epg && typeof epg.ready === 'function') await epg.ready(); } catch (e) { epg = null; }
      list.forEach((c) => {
        const el = chCard(c);
        try { const nn = epg && epg.nowNext && epg.nowNext(c); if (nn && nn.now && nn.now.title) {
          const s = el.querySelector('.s'); s.textContent = nn.now.title; s.classList.add('np');
          const span = nn.now.stop - nn.now.start;
          if (!nn.now.own && span > 0) { const pct = Math.min(100, Math.max(0, (Date.now() - nn.now.start) / span * 100)); s.insertAdjacentHTML('afterend', `<div class="prog lprog"><i style="width:${pct.toFixed(0)}%"></i></div>`); }
        } } catch (e) {}
        sc.append(el);
      });
    }});
  },
  // 11.0: "Because you watched X" - TMDb recommendations for the last titles watched (up to two rows, nothing
  // already watched, nothing shown twice)
  because(root) {
    if (!tmdbKey()) return;
    const seeds = [], seen = new Set();
    for (const h of store.history()) {
      if (!h || typeof h !== 'object' || Array.isArray(h)) continue;
      const tg = SC.histTarget(h);
      if (tg.type !== 'title' || !/^\d+$/.test(String(tg.id))) continue;
      const media = tg.media === 'movie' ? 'movie' : 'tv', k = media + ':' + tg.id;
      seen.add(k);
      if (seeds.length < 2 && !seeds.some((x) => x.k === k)) seeds.push({k, media, id: String(tg.id), label: String(h.label || '').replace(/\s+S\d+E\d+.*$/i, '').trim()});
    }
    const shown = new Set();
    seeds.forEach((sd) => {
      row(sd.label ? N('home_because', sd.label) : N('home_because_any'), {into: root, more: '#/title/' + sd.media + '/' + sd.id, load: async (sc) => {
        let d = await tmdb('/' + sd.media + '/' + sd.id + '/recommendations');
        if (!(d && d.results && d.results.length)) d = await tmdb('/' + sd.media + '/' + sd.id + '/similar');
        ((d && d.results) || []).filter((r) => r.poster_path && !seen.has(sd.media + ':' + r.id) && !shown.has(sd.media + ':' + r.id)).slice(0, 20).forEach((r) => {
          shown.add(sd.media + ':' + r.id);
          sc.append(tmdbCard(Object.assign({media_type: sd.media}, r)));
        });
      }});
    });
  },
  // 11.0: Home Assistant - the pinned devices (ha.js draws the row); nothing when it is not connected on this device
  smarthome(root) {
    if (!(cfg.ha_url && (cfg.ha_token || cfg.ha_refresh_token))) return;   // 11.5: or a user-name sign-in
    const slot = document.createElement('div');
    root.append(slot);
    loadModule('ha').then(() => { if (slot.isConnected && self.TNHa && self.TNHa.homeRow) self.TNHa.homeRow(slot, row); }).catch(() => slot.remove());
  },
  trend_movie(root) { tmdbRow(root, t('trendM'), '/trending/movie/week', {}, 'movie', '#/movies', true); },
  trend_tv(root) { tmdbRow(root, t('trendT'), '/trending/tv/week', {}, 'tv', '#/tv', true); },
  popular(root) { tmdbRow(root, t('popular'), '/movie/popular', {}, 'movie', '#/movies'); },
  il_movies(root) { tmdbRow(root, N('home_il_movies'), '/discover/movie', {with_original_language: 'he', sort_by: 'popularity.desc'}, 'movie', '#/movies'); },
  il_series(root) { tmdbRow(root, N('home_il_series'), '/discover/tv', {with_original_language: 'he', sort_by: 'popularity.desc'}, 'tv', '#/tv'); },
  family(root) { tmdbRow(root, N('home_family'), '/discover/movie', {with_genres: '10751', sort_by: 'popularity.desc', 'vote_count.gte': '200'}, 'movie', '#/movies'); },
  radio(root) {
    row(N('m_radio'), {into: root, shape: 'square', more: '#/radio', load: async (sc) => {
      const mine = store.favs().filter((f) => f && f.kind === 'radio' && httpsOnly(f.extra)).slice(0, 20)
        .map((f) => ({stationuuid: String(f.id), name: String(f.label || ''), url_resolved: f.extra, favicon: store.art('radio', String(f.id)), country: ''}));
      // 6.5.1: one card per station - the directory lists some twice (the same name under two ids)
      const seen = new Set(), nk = (n) => { const s = String(n || '').toLowerCase(); try { return s.replace(new RegExp('[^\\p{L}\\p{N}]+', 'gu'), ''); } catch (e) { return s.replace(/\s+/g, ''); } };
      const fresh1 = (s) => {
        const id = 'id:' + s.stationuuid, name = nk(s.name);
        if (seen.has(id) || (name && seen.has('n:' + name))) return false;
        seen.add(id); if (name) seen.add('n:' + name);
        return true;
      };
      const own = mine.filter(fresh1);
      own.forEach((s) => sc.append(radioCard(s)));
      if (own.length >= 6) return;
      (await stations(t('countries')[cfg.radio] ? cfg.radio : 'IL')).filter(fresh1).slice(0, 20 - own.length).forEach((s) => sc.append(radioCard(s)));
    }});
  },
  searches(root) {
    const recent = store.searches().slice(0, 12);
    if (!recent.length) return;
    const sc = row(N('m_searchhist'), {into: root, more: '#/searchhist'});
    recent.forEach((q) => { const b = labelButton('chip', 'searchhist', q, () => doSearch(q)); b.dir = 'auto'; sc.append(b); });
  },
  telegram(root) {
    const pins = get('tg_pins', []), sh = (get('tg_shelf', null) || {}).items;
    if (!get('tg_session', '')) return;
    // 11.15: channels, folders and series the viewer put on Home (tgshelf.js)
    if (sh && Object.keys(sh).some((k) => /^[scfl]:/.test(k))) {
      const slot = document.createElement('div');
      root.append(slot);
      provider('tgshelf').then((S) => { if (S && slot.isConnected) S.homeRows(slot); }).catch(() => {});
    }
    if (!Array.isArray(pins) || !pins.length) return;
    const sc = row(N('m_telegram'), {into: root, shape: 'square', more: '#/telegram'});
    pins.slice(0, 20).forEach((p) => { if (p && p.id) sc.append(card('', String(p.title || p.username || p.id), p.username ? '@' + p.username : '', null, 'square', '', {href: '#/telegram/' + new URLSearchParams({v: 'chat', c: String(p.id)}), key: 'tg:' + p.id})); });
  },
  // 9.4.8: each enabled source of My sources with browsable content - its own row, like a built-in row (newest of a
  // media server, a Stremio catalog, playlist channels, a folder / feed / list); the Home layout switch covers them all
  mysources(root) {
    const slot = document.createElement('div');
    root.append(slot);
    provider('mysrc').then((M) => {
      if (!M || typeof M.homeSources !== 'function' || !slot.isConnected) return;
      M.homeSources().slice(0, 12).forEach((s) => {
        const live = s.type === 'm3u';
        // 11.15: a Stremio add-on: a row for each catalog that opens (it used to be the first one only)
        if (s.type === 'stremio' && M.homeCats) {
          const own = document.createElement('div');
          slot.append(own);
          M.homeCats(s).then((cats) => cats.forEach((cat) => row(String(s.name || s.type) + (cats.length > 1 ? ' · ' + String(cat.name || cat.id) : ''), {into: own, more: '#/settings/sources', load: async (sc) => {
            (await M.homeItems(s, {cat})).forEach((x) => sc.append(card(x.img || '', x.title, '', x.open, x.kind === 'live' || !x.img ? 'wide' : '', '', {key: x.key})));
          }}))).catch(() => {});
          return;
        }
        row(String(s.name || s.type), {into: slot, shape: live ? 'wide' : '', more: '#/settings/sources', load: async (sc) => {
          (await M.homeItems(s)).forEach((x) => sc.append(card(x.img || '', x.title, x.kind === 'radio' ? N('hr_radio') : '', x.open,
            x.kind === 'radio' ? 'square' : x.kind === 'live' || !x.img ? 'wide' : '', '', {key: 'ms:' + s.id + ':' + (x.url || x.title)})));
        }});
      });
    }).catch(() => {});
  },
  classics(root) {
    row(t('classics'), {into: root, more: '#/movies', load: async (sc) => { (await archive({rows: 20})).forEach((d) => sc.append(iaCard(d))); }});
  },
  // 5.2: the main menu of the Kodi build, as large tiles at the top of Home: what to watch, my things, accounts
  mainmenu(root) {
    // (6.5.1: the first-run "All in one" button moved into the welcome card / the banner of pageHome - one call to action)
    const box = document.createElement('div');
    box.className = 'menu mainmenu compact';
    box.setAttribute('role', 'navigation');
    box.setAttribute('aria-label', N('home_mainmenu'));
    for (const key of ['movies', 'tv', 'live', 'radio', 'telegram', 'youtube', 'hub', 'favs', 'history', 'services', 'settings']) {
      const m = MENU.find((x) => x[0] === key);
      if (m) box.append(menuTile(m[0], m[1]));
    }
    // 6.1: update everything - the last tile, as the System update of the Kodi build's main menu
    const up = document.createElement('button');
    up.type = 'button';
    up.className = 'tile tile_upd';
    up.setAttribute('data-key', 'm:update');
    up.innerHTML = `<span class="ic">${icon('download')}</span><b>${esc(N('home_upd'))}</b><small>${esc(N('home_upd_s'))}</small>`;
    up.onclick = () => { if (up.disabled) return; up.disabled = true; fullUpdate((m) => { up.querySelector('small').textContent = m; }).then((r) => { if (r === false) up.disabled = false; }, () => { up.disabled = false; }); };   // 11.11.0: offline: pressable again
    box.append(up);
    root.append(box);
  },
  sections(root) {
    const h = document.createElement('h2');
    h.textContent = N('home_sections');
    root.append(h);
    menuGroups(root);
  },
};
let v10k = null;
function v10kit() {
  if (!v10k) {
    v10k = {N, X, t, cfg, SC, I18N, store, get, view, esc, icon, bdis, card, row, hero, page, setTitle, go, on, toast, button, labelButton, linkBtn,
            openHistory, fanartOf, lazyPoster, sleepBadge, sleepMarks, continueCard, tmdbKey, tmdb, tmdbCard, HOME, transferBox, fullUpdate, zoomControl,
            focusEl, isTvShell, shell: () => shellName,
            homeWelcome: (slot, ctx) => homeWelcome((el) => { el.classList.add('hero-home'); slot.replaceChildren(el); }, ctx),
            homeBanners: (root, cont, ctx) => homeBanners(root, cont, isTvShell(), ctx),
            featured: (root, ctx) => featuredHero(root, ctx), marksRow};   // 11.8.1: + marksRow
  }
  return v10k;
}
function pageHome(arg, ctx) {
  if (V10) { homeHero = null; return V10.home(arg, ctx, v10kit()); }     // V10 U2: resume deck, time chips, peek line (v10.js)
  setTitle('');
  view.innerHTML = '<div class="home"></div>';
  const root = view.firstChild, tv = isTvShell();
  const cont = SC.continueWatching(store.history(), 20);
  if (cont.length && !tv) root.append(continueStrip(cont));
  const slot = document.createElement('div');
  root.append(slot);
  homeHero = null;
  // 6.7.4: on Home the hero is a banner card (.hero-home: inside the gutter, rounded, --e2); the TV keeps the full-width one
  const put1 = (el) => { el.classList.add('hero-home'); slot.replaceChildren(el); homeHero = el; };
  if (cont.length && tv) {
    const c = cont[0], h = c.entry, tg = SC.histTarget(h);
    const play = labelButton('btn', 'play', N('home_resume'), () => openHistory(h, tg));
    play.setAttribute('data-autofocus', '');
    const more = tg.type === 'title' ? linkBtn('btn ghost', N('home_details'), '#/title/' + tg.media + '/' + tg.id) : null;
    put1(hero({kicker: N('home_continue'), title: String(h.label || ''), meta: [c.left ? N('home_left', SC.leftText(c.left)) : ''], text: typeof h.plot === 'string' ? h.plot : '',
               backdrop: fanartOf(h), poster: SC.picOf(h), actions: tv ? [] : [play, more]}));
  } else if (tmdbKey()) {
    slot.innerHTML = '<div class="skelbox skelhero hero-home"></div>';
    tmdb('/trending/all/week').then((d) => {
      if (!ctx.current() || !slot.isConnected) return;
      const r = (d.results || []).find((x) => x.backdrop_path && (x.media_type === 'movie' || x.media_type === 'tv'));
      if (!r) { slot.innerHTML = ''; return; }
      const title = r.title || r.name || '', kind = r.media_type === 'movie' ? 'movie' : 'series';
      const open = linkBtn('btn', N('home_details'), '#/title/' + r.media_type + '/' + r.id);
      open.setAttribute('data-autofocus', '');
      put1(hero({kicker: N('home_trending'), title, meta: [(r.release_date || r.first_air_date || '').slice(0, 4), r.vote_average ? '★ ' + Number(r.vote_average).toFixed(1) : ''], text: r.overview || '',
                 backdrop: IMG + SC.backdropSize(shellName) + r.backdrop_path,
                 actions: tv ? [] : [open, favButton({kind, id: r.id, label: title, extra: '', img: r.poster_path ? IMG + 'w342' + r.poster_path : ''})]}));
    }).catch(() => { if (slot.isConnected) slot.innerHTML = ''; });
  } else homeWelcome(put1, ctx);
  homeBanners(root, cont, tv, ctx);
  marksRow(root);                                  // 11.8.1: the marked Continue watching row (owner's answer 1)
  for (const r of SC.homeRows(get('home_rows', null), get('home_rows_v', 0))) {
    if (!r.on || !HOME[r.id]) continue;
    try { HOME[r.id](root, cont); } catch (e) {}
  }
}
// 11.0: the week's top title as a banner on Home (V10 Home with nothing to continue): backdrop, score, details + list
function featuredHero(root, ctx) {
  const slot = document.createElement('div');
  slot.innerHTML = '<div class="skelbox skelhero hero-home"></div>';
  root.append(slot);
  const tv = isTvShell(), cine = window.TNCine;
  tmdb('/trending/all/week').then((d) => {
    if (!ctx.current() || !slot.isConnected) return;
    const list = (d.results || []).filter((x) => x.backdrop_path && (x.media_type === 'movie' || x.media_type === 'tv')), r0 = list[0];
    if (!r0) { slot.remove(); return; }
    const titleOf = (r) => r.title || r.name || '', yearOf = (r) => (r.release_date || r.first_air_date || '').slice(0, 4);
    const facts = (r) => ({kicker: N('home_trending'), title: titleOf(r), tmdb: [r.media_type, r.id], meta: [yearOf(r), r.vote_average ? '★ ' + Number(r.vote_average).toFixed(1) : ''], text: r.overview || '',
      backdrop: IMG + SC.backdropSize(shellName) + r.backdrop_path});
    let shown = r0;
    // details, trailer (11.2: asked of TMDb / YouTube only when pressed), my list
    const buttons = (r) => {
      const title = titleOf(r), kind = r.media_type === 'movie' ? 'movie' : 'series';
      const open = linkBtn('btn', N('home_details'), '#/title/' + r.media_type + '/' + r.id);
      if (!tv) loadModule('trailer').then(() => { if (open.isConnected && shown === r) open.after(self.TNTrailer.button({type: r.media_type, id: r.id, title, original: r.original_title || r.original_name || '', year: yearOf(r)})); }).catch(() => {});
      return [open, favButton({kind, id: r.id, label: title, extra: '', img: r.poster_path ? IMG + 'w342' + r.poster_path : ''})];
    };
    const own = facts(r0), el = hero(Object.assign({cine: cine ? 'home' : '', actions: tv ? [] : buttons(r0)}, own));
    el.classList.add('hero-home');
    slot.replaceWith(el);
    if (cine) {
      cine.pin(el, own);
      // the banner turns through the week's first titles (cinema.js: never under a pointer / focus, not on a TV or the lite look)
      cine.billboard(el, list.slice(0, 6), (r) => { shown = r; el.set(facts(r)); el.acts.replaceChildren(...buttons(r)); });
    }
    if (!tv) homeHero = null;
  }).catch(() => { if (slot.isConnected) slot.remove(); });
}
// (V10 U2: the welcome card and the one-time banners of Home are functions now - the V10 Home shows the same ones)
function homeWelcome(put1, ctx) {
  {
    // 6.5.1: one welcome card, one main button. A device with nothing connected (aio.fresh) gets "All in one" as that
    // button - it connects Telegram too - with "add a key" beside it; the swap happens inside the card (no box that
    // arrives later and pushes the page down, no second primary button, the focus follows).
    const a = linkBtn('btn', N('home_add_key'), '#/settings/accounts');
    a.setAttribute('data-autofocus', '');
    const h = hero({kicker: '', title: N('home_welcome'), text: N('home_welcome_txt'), actions: [a, linkBtn('btn ghost', X('tg_connect'), '#/tglogin')]});
    put1(h);
    provider('aio').then((A) => {
      if (!ctx.current() || !h.isConnected || !A || !A.fresh()) return;
      const had = h.acts.contains(document.activeElement);
      const primary = labelButton('btn', 'key', N('aio_first_btn'), () => go('#/aio'));
      primary.setAttribute('data-autofocus', '');
      primary.title = N('aio_first');
      a.removeAttribute('data-autofocus');
      a.className = 'btn ghost';
      h.acts.replaceChildren(primary, a);
      // (on TV the card may already show a focused title of the rows below: its text is left alone then)
      if (h.querySelector('.hero-t').textContent === N('home_welcome')) h.set({kicker: '', title: N('home_welcome'), text: N('aio_first')});
      if (had) focusEl(primary, true);
    }).catch(() => {});
  }
}
function homeBanners(root, cont, tv, ctx) {
  // one-time banners: install the app (with the iOS way), add a TMDb key. The very first screen (nothing watched, no
  // key) shows one decision only: the install banner waits for the next visit to Home.
  if (!get('install_seen', 0) && !standalone() && (installEvt || IOS) && !tv && (cont.length || tmdbKey())) {
    const el = banner('install', N('pwa_title'), IOS && !installEvt ? N('pwa_ios') : N('pwa_txt'),
      [installEvt ? button('btn', X('install'), () => { installNow(); el.remove(); }) : null, button('btn ghost', N('pwa_later'), () => { put('install_seen', 1); el.remove(); })]);
    root.append(el);
  }
  if (!tmdbKey() && cont.length) {
    // something was watched but nothing is connected here: "All in one" in the banner's place, else "add a key"
    const need = banner('key', N('core_need_key'), N('core_need_key_txt'), [linkBtn('btn ghost', N('core_open_settings'), '#/settings/accounts')]);
    root.append(need);
    provider('aio').then((A) => {
      if (!ctx.current() || !need.isConnected || !A || !A.fresh()) return;
      need.replaceWith(banner('key', N('aio_first'), '', [button('btn', N('aio_first_btn'), () => go('#/aio'))]));
    }).catch(() => {});
  }
}
// TV: the hero shows the focused card of the rows below (texts and backdrop swap after 400 ms of rest; no video)
document.addEventListener('focusin', (e) => {
  clearTimeout(heroFollow);
  const el = e.target;
  if (!isTvShell() || !homeHero || !homeHero.isConnected || !el || !el._hero) return;
  heroFollow = setTimeout(() => { if (document.activeElement === el && homeHero && homeHero.isConnected) homeHero.set(el._hero); }, 400);
});

// ---------------------------------------------------------------- favourites, history, users
const ilChannel = async (key) => (await channels('tn').catch(() => [])).find((c) => c.key === key);
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
// one favourite (maybe added on a Kodi device) -> how the browser shows and opens it; null = a kind the browser does not know
function favView(f) {
  const id = String(f.id), label = String(f.label || id), extra = typeof f.extra === 'string' ? f.extra : '';
  const fav = {kind: f.kind, id, label, extra};
  const viaYt = (shape, img) => ({group: 'youtube', shape, cover: shape === 'wide', img, open: async () => {
    const y = await provider('yt'), v = y && typeof y.favView === 'function' ? y.favView(f) : null;
    if (v && typeof v.open === 'function') v.open(); else kodiOnly(label, X('kodi_entry'), fav);
  }});
  switch (f.kind) {
    case 'movie': return {group: 'movies', img: store.art('movie', id), lazy: /^\d+$/.test(id) ? 'movie' : '', href: /^\d+$/.test(id) ? '#/title/movie/' + id : '', open: () => openTitle('movie', id)};
    case 'series': return {group: 'tv', img: store.art('series', id), lazy: /^\d+$/.test(id) ? 'tv' : '', href: /^\d+$/.test(id) ? '#/title/tv/' + id : '', open: () => openTitle('tv', id)};
    case 'web_ia': return {group: 'movies', img: iaImg(id), open: () => openArchive({identifier: id, title: label})};
    case 'web_channel':
      if (id.startsWith('il:')) return {group: 'live', shape: 'wide', img: '', open: async () => { const c = await ilChannel(id.slice(3)); if (c) openChannel(c); else kodiOnly(label, X('kodi_entry'), fav); }};
      return {group: 'live', shape: 'wide', logo: true, img: extra, open: () => openChannel({name: label, url: id, logo: extra, group: ''})};
    case 'channel':                                // a channel of Kodi's own TV list: its number means something on that device only
      return {group: 'live', shape: 'wide', img: '', dim: true, open: () => kodiOnly(label, X('kodi_pvr'), fav)};
    case 'radio':
      if (httpsOnly(extra)) return {group: 'radio', shape: 'square', img: store.art('radio', id), open: () => playRadio({stationuuid: id, name: label, url_resolved: extra, favicon: store.art('radio', id)})};
      return {group: 'radio', shape: 'square', img: '', dim: true, open: () => kodiOnly(label, X('kodi_entry'), fav)};
    case 'web_yt': return YT_ID.test(id) ? viaYt('wide', store.art('web_yt', id) || 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg') : null;
    case 'web_ytc': return viaYt('square', store.art('web_ytc', id));
    default: {                                     // a YouTube favourite made in Kodi (its play address names the video)
      const m = /plugin\.video\.youtube\/play\/\?video_id=([A-Za-z0-9_-]{11})/.exec(extra);
      return m ? viaYt('wide', 'https://i.ytimg.com/vi/' + m[1] + '/mqdefault.jpg') : null;
    }
  }
}
const favItems = () => store.favs().filter((f) => f && typeof f === 'object' && !Array.isArray(f) && f.id != null).map((f) => [f, favView(f)]).filter((x) => x[1]);
function favCard(f, v, redraw) {
  const label = String(f.label || f.id);
  const c = card(v.img || '', label, v.dim ? X('kodi_only') : null, v.href ? null : v.open, (v.shape || '') + (v.logo ? ' logo' : '') + (v.dim ? ' dim' : ''), v.dim ? 'KODI' : '', {
    href: v.href || '', cover: !!v.cover, key: 'f:' + f.kind + ':' + f.id,
    menu: [{label: noGlyph(t('fav_rm')), icon: 'trash', danger: true, onClick: () => {
      const item = {kind: f.kind, id: f.id, label, extra: typeof f.extra === 'string' ? f.extra : '', img: v.img || ''};
      store.removeFav(f.kind, f.id);
      emit('favs', item);
      if (redraw) redraw();
      toast(N('core_fav_removed'), {kind: 'ok', action: {label: N('core_undo'), onClick: () => { toggleFav(item, true); if (redraw) redraw(); }}});
    }}]});
  if (!v.img && v.lazy) lazyPoster(c.querySelector('.img'), v.lazy, String(f.id));
  return c;
}
function drawFavs(root) {
  root.innerHTML = '';
  const all = favItems();
  if (!all.length) { state(root.appendChild(document.createElement('div')), {kind: 'empty', title: N('m_favs'), text: noGlyph(t('favs_none')), action: {label: N('m_movies'), href: '#/movies'}}); return; }
  const names = {movies: N('m_movies'), tv: N('m_tv'), live: N('m_live'), radio: N('m_radio'), youtube: N('m_youtube')};
  for (const kind of ['movies', 'tv', 'live', 'radio', 'youtube']) {
    const mine = all.filter((x) => x[1].group === kind);
    if (!mine.length) continue;
    const g = section(names[kind], mine.length, root);
    const shape = mine[0][1].shape;
    if (shape) g.setAttribute('data-shape', shape);
    mine.forEach(([f, v]) => g.append(favCard(f, v, () => drawFavs(root))));
  }
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = N('core_fav_hint');
  root.append(hint);
}
function pageFavs() {
  page('favs');
  const root = document.createElement('div');
  view.append(root);
  drawFavs(root);
}
async function openHistory(h, tg) {
  tg = tg || SC.histTarget(h);
  const label = String(h.label || h.key), pic = SC.picOf(h);
  // the modules that resume a play (sources, yt, hub, tgsearch) register their handlers when they load
  const need = tg.type === 'module' ? tg.module : tg.type === 'title' ? 'sources' : '';
  if (need && MODULES[need]) await loadModule(need).catch(() => {});
  for (const fn of HOOKS.history) { try { if (fn(h, tg)) return; } catch (e) {} }     // a module took it (e.g. resume a web play)
  if (tg.type === 'title') return openTitle(tg.media, tg.id);
  if (tg.type === 'ia') return openArchive({identifier: tg.id, title: label});
  if (tg.type === 'radio') return playRadio({stationuuid: tg.id, name: label, url_resolved: h.play, favicon: pic});
  if (tg.type === 'il') return ilChannel(tg.id).then((c) => (c ? openChannel(c) : kodiOnly(label, X('kodi_entry'))));
  if (tg.type === 'stream') return openChannel({name: label, url: h.play, logo: pic, group: ''});
  return kodiOnly(label, X('kodi_entry'));
}
function drawHistory(root) {
  root.innerHTML = '';
  const all = store.history().filter((h) => h && typeof h === 'object' && !Array.isArray(h) && h.key);
  if (!all.length) { state(root.appendChild(document.createElement('div')), {kind: 'empty', title: N('m_history'), text: X('hist_none'), action: {label: N('nav_home'), href: '#/'}}); return; }
  const prog = {}, slMarks = sleepMarks();
  SC.continueWatching(all).forEach((c) => { prog[c.entry.key] = c; });
  const box = document.createElement('div');
  box.className = 'hlist';
  all.forEach((h) => {
    const tg = SC.histTarget(h), pic = SC.picOf(h) || (tg.type === 'ia' ? iaImg(tg.id) : tg.type === 'title' ? store.art(tg.media === 'movie' ? 'movie' : 'series', tg.id) : '');
    const c = prog[h.key];
    const link = tg.type === 'title' && tg.media && tg.id;                // a title is a link (a new tab works)
    const b = document.createElement(link ? 'a' : 'button');
    if (link) b.href = '#/title/' + (tg.media === 'movie' ? 'movie' : 'tv') + '/' + encodeURIComponent(String(tg.id)); else b.type = 'button';
    b.className = 'hrow' + (tg.type === 'kodi' ? ' dim' : '');
    b.setAttribute('data-key', 'h:' + h.key);
    b.innerHTML = `<span class="himg">${c ? `<span class="prog"><i style="width:${Math.round(c.frac * 100)}%"></i></span>` : ''}</span><span class="htxt"><b dir="auto">${esc(h.label || h.key)}</b>` +
                  `<span>${bdis([typeof h.when === 'string' ? h.when : '', c && c.left ? N('home_left', SC.leftText(c.left)) : '', tg.type === 'kodi' ? X('kodi_only') : ''])}</span></span>`;
    paint(b.firstChild, pic);
    { const sm = sleepBadge(slMarks, h.key), hb = sm && b.querySelector('.htxt b'); if (hb) hb.prepend(sm); }       // V9.0.x: fell asleep on this one
    if (!pic && tg.type === 'title') lazyPoster(b.firstChild, tg.media, tg.id);
    b.onclick = (e) => { if (link) { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); } openHistory(h, tg); };
    box.append(b);
  });
  root.append(box);
}
const clearHistoryBtn = (redraw) => labelButton('btn ghost', 'trash', X('hist_clear'), async () => {
  if (!(await confirmBox({title: X('hist_clear'), text: N('core_hist_clear_q'), ok: N('core_delete'), danger: true}))) return;
  store.clearHistory();
  toast(X('done'), {kind: 'ok'});
  redraw();
});
function pageHistory() {
  const root = document.createElement('div');
  page('history', '', {actions: store.history().length ? [clearHistoryBtn(() => pageHistory())] : []});
  view.append(root);
  drawHistory(root);
}
// phone tab "My things": favourites and history on one page with two tabs
// 6.5.1: a tab is a view state, not a page: pressing one replaces the history entry (go(hash, {replace: true})), so
// one Back leaves the screen however many tabs were looked at. tabFocus is a one-shot mark: after a tab press with a
// keyboard / remote the focus lands on the pressed tab again (the page was drawn anew).
let tabFocus = false;
function tabChips(pairs, cur, base) {
  const box = chips(pairs, cur, (k) => { tabFocus = true; go(base + k, {replace: true}); });
  if (tabFocus) {
    tabFocus = false;
    if (inputMode === 'key' || isTvShell()) { const on = box.querySelector('.chip[aria-pressed="true"]'); if (on) on.setAttribute('data-autofocus', ''); }
  }
  return box;
}
function pageMine(arg) {
  const tab = arg === 'history' ? 'history' : 'favs';
  page('mine', N('nav_mine'));
  tabChips([['favs', N('m_favs')], ['history', N('m_history')]], tab, '#/mine/');
  const root = document.createElement('div');
  view.append(root);
  if (tab === 'favs') drawFavs(root);
  else { drawHistory(root); if (store.history().length) { const l = document.createElement('div'); l.className = 'links'; l.append(clearHistoryBtn(() => pageMine('history'))); view.append(l); } }
}
// users: the build's model (users.py) - everyone has their own history, favourites and searches
const userName = (u) => String(u.name || '') || X('u_main');
const initial = (name) => Array.from(String(name || '').trim())[0] || '';
// 7.1: the Users page with the owner lock lives in users_ui.js (loaded on demand); this list is the fallback when it
// cannot be loaded (offline before it was cached)
let usersUiLoading = null;
function loadUsersUi() {
  if (window.TNUsersUI) return Promise.resolve(window.TNUsersUI);
  if (!usersUiLoading) usersUiLoading = loadModule('users_ui').then(() => window.TNUsersUI || null, () => { usersUiLoading = null; return null; });
  return usersUiLoading;
}
function usersCtx() {
  return {store, view, page, esc, button, labelButton, toast, focusEl, confirmBox, drawMe, userName, initial, X, N, fmt, lang: cfg.lang,
          rerender: () => { if (location.hash.indexOf('#/users') === 0) pageUsers(); }};
}
function pageUsers() {
  if (window.TNUsersUI && window.TNUsersUI.render) {
    try { window.TNUsersUI.render(usersCtx()); return; } catch (e) { /* the plain list below */ }
  } else loadUsersUi().then((ui) => { if (ui && location.hash.indexOf('#/users') === 0) pageUsers(); });
  pageUsersPlain();
}
function pageUsersPlain() {
  page('users');
  view.insertAdjacentHTML('beforeend', `<p class="hint">${esc(X('users_about'))}</p><div class="panel ulist" id="ulist"></div><p class="err" id="unote" role="alert"></p>`);
  const box = $('#ulist'), cur = store.current(), live = store.live();
  const say = (text) => { $('#unote').textContent = text; };
  const form = (value, onSave) => {             // a name box in place of the row's buttons
    const f = document.createElement('form');
    f.className = 'uform';
    f.innerHTML = `<input type="text" maxlength="30" autocomplete="off" dir="auto" aria-label="${esc(X('u_name'))}" placeholder="${esc(X('u_name'))}">`;
    f.firstChild.value = value;
    const cancel = button('btn ghost', X('u_cancel'), () => pageUsersPlain());
    cancel.type = 'button';
    f.append(button('btn', X('u_save'), null), cancel);
    f.onsubmit = (e) => {
      e.preventDefault();
      try { onSave(f.firstChild.value); } catch (err) { say(err.message === 'name exists' ? X('u_exists') : X('u_name')); }
    };
    return f;
  };
  live.forEach((u) => {
    const row1 = document.createElement('div');
    row1.className = 'urow';
    row1.innerHTML = `<b dir="auto"><span class="avatar">${esc(initial(userName(u)))}</span>${esc(userName(u))}</b>` + (u.id === cur ? `<span class="tag">${esc(X('u_active'))}</span>` : '') + '<span class="uacts"></span>';
    const acts = row1.lastChild;
    if (u.id !== cur) acts.append(button('btn', X('u_switch'), () => { store.switchTo(u.id); drawMe(); pageUsers(); toast(fmt('u_now', userName(u)), {kind: 'ok'}); }));
    acts.append(button('btn ghost', X('u_rename'), () => { acts.replaceWith(form(String(u.name || ''), (name) => { store.rename(u.id, name); drawMe(); pageUsers(); })); focusEl(row1.querySelector('input'), true); }));
    if (u.id !== cur && live.length > 1) {
      acts.append(button('btn ghost danger', X('u_delete'), async () => {
        if (!(await confirmBox({title: X('u_delete'), text: N('core_user_delete_q', userName(u)), ok: N('core_delete'), danger: true}))) return;
        store.remove(u.id);
        pageUsers();
        toast(X('done'), {kind: 'ok'});
      }));
    }
    box.append(row1);
  });
  const add = document.createElement('div');
  add.className = 'urow';
  add.append(labelButton('btn ghost', 'plus', X('u_new'), () => {
    add.replaceChildren(form('', (name) => { const uid = store.create(name); store.switchTo(uid); drawMe(); pageUsers(); toast(fmt('u_now', store.cleanName(name)), {kind: 'ok'}); }));   // (as the build: a new user becomes the active one)
    focusEl(add.querySelector('input'), true);
  }));
  box.append(add);
}
function pageBn() {
  page('bn');
  view.insertAdjacentHTML('beforeend', `<div class="panel bnpanel"><img src="icon.png" alt=""><p>${esc(t('bn_txt'))}</p></div>
    <div class="links">
      <a class="btn" href="${SITE}repository.telenova-11.16.1.zip" data-autofocus>${esc(t('bn_kodi'))}</a>
      <a class="btn ghost" href="https://github.com/bennymat93/novatv/releases/latest" target="_blank" rel="noopener">${esc(t('bn_win'))}</a>
      <a class="btn ghost" href="${SITE}guide.html">${esc(t('bn_guide'))}</a>
    </div><p class="hint" dir="auto">${esc(t('bn_kodi_how'))}</p>`);
}

// ---------------------------------------------------------------- the title page  #/title/<movie|tv>/<id>
// One request (details + videos + credits + recommendations + ratings). The actions row keeps the id "acts" and the
// hooks of TN.addTitleAction run on it exactly as on the old sheet (sources.js adds Play there - it is loaded first,
// so Play exists on a fresh page load). The trailer frame is created only when the viewer presses Trailer.
// History: nothing is written by just looking at a title; an entry is made when something is played (the player,
// the trailer).
const openTitle = (type, id) => go('#/title/' + (type === 'tv' || type === 'series' ? 'tv' : 'movie') + '/' + encodeURIComponent(String(id)));
async function pageTitle(arg, ctx) {
  // 11.18.0: an IMDb number in the address (a shared link, another app): its digits were read as a TMDb number, another title.
  const type = ctx.rest[0] === 'tv' ? 'tv' : 'movie', tt = /^tt\d{5,12}$/.test(String(ctx.rest[1] || '')) ? String(ctx.rest[1]) : '';
  let id = tt ? '' : String(ctx.rest[1] || '').replace(/[^0-9]/g, '');
  const head = page('title', N(type === 'tv' ? 'm_tv' : 'm_movies'), {back: '#/' + (type === 'tv' ? 'tv' : 'movies')});
  if (tt) {
    const wait = skeleton(1, 'detail');
    const f = await tmdb('/find/' + tt, {external_source: 'imdb_id'}).catch(() => null), hit = f && ((f[type + '_results'] || [])[0]);
    if (!ctx.current()) return;
    if (hit && hit.id) id = String(hit.id);
    else {
      const cm = await cineTitle(type, tt).catch(() => null);
      if (!ctx.current()) return;
      if (cm) await loadModule('sources').catch(() => {});      // (its Play button: a page opened by its address had none)
      if (!ctx.current()) return;
      wait.remove();
      if (cm) drawCineTitle(type, '', cm, head); else state(null, {kind: 'empty', title: t('none'), action: {label: N('nav_home'), href: '#/'}});
      return;
    }
    wait.remove();
  }
  if (!id) { state(null, {kind: 'empty', action: {label: N('nav_home'), href: '#/'}}); return; }
  const sk = skeleton(1, 'detail');
  let d;
  try {
    d = await tmdb(`/${type}/${id}`, {append_to_response: 'videos,credits,recommendations,external_ids,images,' + (type === 'movie' ? 'release_dates' : 'content_ratings'),
                                      include_video_language: `${cfg.lang},en,null`, include_image_language: `${cfg.lang},en,null`});
  } catch (e) {
    if (!ctx.current()) return;
    // v8 (AUDIT S1#1): no TMDb key -> the key-less Cinemeta meta (TMDb id -> IMDb id through Wikidata), with episodes
    if (errKind(e) === 'need-key') {
      const cm = await cineTitle(type, id).catch(() => null);
      if (!ctx.current()) return;
      if (cm) { await loadModule('sources').catch(() => {}); if (!ctx.current()) return; sk.remove(); drawCineTitle(type, id, cm, head); return; }
    }
    sk.remove();
    state(null, {kind: errKind(e), title: e && e.status === 404 ? t('none') : undefined});
    return;
  }
  // 11.11.0: TMDb answers an empty plot when the title has none in the viewer's language (most films in Hebrew): the
  // page had no plot at all. The English plot then (asked while the modules load), as the open catalogue sheet does
  const enPlot = !d.overview && tmdbLang() !== 'en-US' ? tmdb(`/${type}/${id}`, {language: 'en-US'}).then((x) => (x && x.overview) || '', () => '') : null;
  await loadModule('sources').catch(() => {});
  await loadModule('watch').catch(() => {});        // 6.7.0: watchlist + where to watch (its title action)
  await loadModule('appkit').catch(() => {});       // 12.0: share
  if (enPlot) d.overview = await Promise.race([enPlot, new Promise((ok) => setTimeout(() => ok(''), 4000))]);     // (a slow line: no plot, not a held page)
  if (!ctx.current()) return;
  loadModule('player').catch(() => {});          // (not awaited: the viewer is one press from playing)
  ensureHls();
  sk.remove();
  const title = d.title || d.name || '', year = (d.release_date || d.first_air_date || '').slice(0, 4);
  const poster = d.poster_path ? IMG + 'w342' + d.poster_path : '', kind = type === 'movie' ? 'movie' : 'series';
  const vids = (d.videos && d.videos.results) || [];
  const tr = vids.find((x) => x.site === 'YouTube' && x.type === 'Trailer') || vids.find((x) => x.site === 'YouTube');
  const mins = type === 'movie' ? d.runtime : (d.episode_run_time || [])[0];
  let cert = '';
  try {
    if (type === 'movie') { const rs = (d.release_dates.results || []); const r = rs.find((x) => x.iso_3166_1 === 'IL') || rs.find((x) => x.iso_3166_1 === 'US'); cert = ((r && r.release_dates) || []).map((x) => x.certification).find(Boolean) || ''; }
    else { const rs = (d.content_ratings.results || []); const r = rs.find((x) => x.iso_3166_1 === 'IL') || rs.find((x) => x.iso_3166_1 === 'US'); cert = (r && r.rating) || ''; }
  } catch (e) {}
  const genres = (d.genres || []).map((g) => g.name).slice(0, 3).join(', ');
  // 11.10.0: one season / one episode in the singular (title_season_1 / title_ep_1)
  const meta = [year, mins ? mins + ' ' + N('core_min') : '', type === 'tv' && d.number_of_seasons ? N(d.number_of_seasons === 1 ? 'title_season_1' : 'title_seasons_n', d.number_of_seasons) : '', cert, genres];
  head.querySelector('h1').textContent = title;
  setTitle(title);
  if (poster) store.setArt(kind, id, poster);
  // V10 U3: the Kav title page has no backdrop picture (no scrim, one large image less): poster + type (v10.css .vtitle)
  const h = hero({title, meta, text: d.overview || '', backdrop: d.backdrop_path && !V10 ? IMG + SC.backdropSize(shellName) + d.backdrop_path : '', poster});
  if (V10) h.classList.add('vtitle');
  // the cinema look: the picture fills the top of the page behind the title block (cinema.js), with the title's logo
  if (V10 && window.TNCine) TNCine.title(h, {type, id, title, images: d.images, original: d.original_language}, d.backdrop_path ? IMG + SC.backdropSize(shellName) + d.backdrop_path : '');
  const acts = h.acts;
  acts.id = 'acts';
  addGem(h, d.vote_average, d.vote_count);
  view.append(h);
  const entry = {key: type + ':' + id, label: title, thumb: poster, plot: d.overview || '', fanart: d.backdrop_path ? IMG + 'w1280' + d.backdrop_path : ''};
  if (tr) { const tb = labelButton('btn ghost', 'play', t('trailer'), () => { openTrailer(tr.key, title); noteHistory(entry); }); tb.setAttribute('data-trailer', ''); acts.append(tb); }
  else {
    // 11.2: no TMDb trailer -> a YouTube search (trailer.js); the button appears only when one is found
    loadModule('trailer').then(() => self.TNTrailer.find({type, id, title, year, original: d.original_title || d.original_name || ''})).then((r) => {   // 11.8.0: the original title for trailer.js's fallback search
      if (!r || !ctx.current() || !acts.isConnected || acts.querySelector('[data-trailer]')) return;
      const tb = labelButton('btn ghost', 'play', t('trailer'), () => { openTrailer(r.key, title); noteHistory(entry); }); tb.setAttribute('data-trailer', '');
      acts.insertBefore(tb, acts.children[1] || null);
    }).catch(() => {});
  }
  acts.append(favButton({kind, id, label: title, extra: '', img: poster}));
  const iaBox = document.createElement('div');
  // (the 'free on Internet Archive' button is gone: the owner asked to remove it, 2026-11-19)
  try { d.imdb_id = d.imdb_id || (d.external_ids && d.external_ids.imdb_id) || ''; } catch (e) {}
  runHooks('title', acts, {type, id: String(id), title, detail: d, poster});      // e.g. the sources module's "Play"
  if (type === 'tv' && !acts.querySelector('[data-autofocus]')) {                 // (the sources module did not load: the seasons are still one press away)
    const s = linkBtn('btn', N('title_seasons'), '#/catalog/' + new URLSearchParams({m: 'tv', v: 'seasons', id}));
    s.setAttribute('data-autofocus', '');
    acts.prepend(s);
  }
  const first = acts.querySelector('[data-autofocus]') || acts.querySelector('.btn');
  if (first) { first.classList.remove('ghost'); first.setAttribute('data-autofocus', ''); }
  tidyActs(acts, (b) => b === first || b.hasAttribute('data-trailer'));
  if (V10 && first) V10.titleMark(acts, first);      // V10 U4: the readiness mark of Play / Continue (only from a kept verdict)
  // 23/12 (design pass): on the V10 title card the whole plot sits inside the card (beside the title block on a wide
  // screen, under it on a narrow one: v10.css), instead of under an empty half of the card
  if (d.overview) { const p = document.createElement('p'); p.className = 'plotfull'; p.dir = 'auto'; p.textContent = d.overview; (V10 ? h : view).append(p); }
  if (V10 && window.TNCine) { const wb = h.querySelector('.w-box'); if (wb) h.append(wb); }      // "where to watch" reads after the plot
  view.append(iaBox);
  if (type === 'tv' && (d.seasons || []).length) {
    const sc = row(N('title_seasons'), {more: '#/catalog/' + new URLSearchParams({m: 'tv', v: 'seasons', id})});
    // 11.8.1: a season that has not aired yet is dimmed and says when it airs (still opens: its episodes are listed)
    const airO = {last: AIR.lastOf(d)};
    d.seasons.filter((s) => s.season_number > 0 || d.seasons.length === 1).forEach((s) => { const off = AIR.season(s, airO); sc.append(card(s.poster_path ? tmdbImg(s.poster_path, 'auto') : poster, s.name || N('title_season_n', s.season_number),
      off ? airText(AIR.day(s.air_date), true) : s.episode_count ? N(s.episode_count === 1 ? 'title_ep_1' : 'title_eps_n', s.episode_count) : '', null, off ? 'unaired' : '', '', {href: '#/catalog/' + new URLSearchParams({m: 'tv', v: 'episodes', id, s: String(s.season_number)}), key: 's:' + id + ':' + s.season_number})); });
  }
  const cast = ((d.credits && d.credits.cast) || []).slice(0, 20);
  if (cast.length) {
    const sc = row(N('title_cast'), {shape: 'square'});
    cast.forEach((c) => sc.append(card(c.profile_path ? IMG + 'w185' + c.profile_path : '', c.name, c.character || '', null, 'square cover round', '', {href: '#/search/' + encodeURIComponent(c.name), key: 'p:' + c.id})));
  }
  const sim = ((d.recommendations && d.recommendations.results) || []).filter((r) => r.poster_path).slice(0, 20);
  if (sim.length) { const sc = row(N('title_similar')); sim.forEach((r) => sc.append(tmdbCard(Object.assign({media_type: type}, r)))); }
  const facts = [[N('title_original'), d.original_title || d.original_name], [N('title_date'), d.release_date || d.first_air_date], [N('title_genres'), (d.genres || []).map((g) => g.name).join(', ')],
                 [N('title_lang'), (d.spoken_languages || []).map((l) => l.name || l.english_name).filter(Boolean).join(', ')], [N('title_status'), d.status]].filter((f) => f[1]);
  const sec = document.createElement('section');
  sec.className = 'title-sec';
  sec.innerHTML = `<h2>${esc(N('title_details'))}</h2><dl class="facts">${facts.map((f) => `<dt>${esc(f[0])}</dt><dd dir="auto">${esc(f[1])}</dd>`).join('')}</dl><div class="links">` +
    `<a class="btn ghost" target="_blank" rel="noopener" href="https://www.themoviedb.org/${type}/${esc(id)}">TMDb</a>` +
    (d.imdb_id && /^tt\d+$/.test(d.imdb_id) ? `<a class="btn ghost" target="_blank" rel="noopener" href="https://www.imdb.com/title/${esc(d.imdb_id)}/">IMDb</a>` : '') + '</div>';
  view.append(sec);
}

// ---------------------------------------------------------------- v8 "Nova Night": rating gem (icon B motif) + key-less title
I18N.add({
  he: {gem_label: 'דירוג %s מתוך 10', gem_votes: '%s דירוגים', gem_few: 'מעט דירוגים', gem_none: 'אין דירוג', ep_nosyn: 'עדיין אין תקציר לפרק זה', ep_n: 'פרק %s', syn_more: 'עוד', syn_less: 'פחות', s_themepack: 'ערכת נושא', s_themepack_txt: 'בחרו מראה. השינוי נשמר ומסתנכרן בין המכשירים.', gem_tier: 'דירוג', cine_src: 'מידע מ-Cinemeta (בלי מפתח TMDb)', rownav_prev: 'הקודם', rownav_next: 'הבא', set_autoskip: 'דילוג אוטומטי על הפתיח', set_autoskip_txt: 'מדלג לבד על פתיח שזוהה בוודאות (פרק בקובץ, או אחרי שדילגתם פעמיים באותה עונה)'},
  en: {gem_label: 'Rating %s out of 10', gem_votes: '%s ratings', gem_few: 'Few ratings', gem_none: 'No rating', ep_nosyn: 'No synopsis for this episode yet', ep_n: 'Episode %s', syn_more: 'More', syn_less: 'Less', s_themepack: 'Theme', s_themepack_txt: 'Pick a look. It is saved and synced across your devices.', gem_tier: 'Rating', cine_src: 'Info from Cinemeta (no TMDb key)', rownav_prev: 'Previous', rownav_next: 'Next', set_autoskip: 'Skip intros automatically', set_autoskip_txt: 'Skips an intro found for sure (a chapter in the file, or after you skipped twice in the same season)'},
  // 11.10.0: a count as 'label: n' - the Russian noun after a number changes with it (21 названий, 22 оценок were wrong)
  ru: {gem_label: 'Рейтинг %s из 10', gem_votes: 'Оценок: %s', gem_few: 'Мало оценок', gem_none: 'Нет рейтинга', ep_nosyn: 'Описания этой серии пока нет', ep_n: 'Серия %s', syn_more: 'Ещё', syn_less: 'Свернуть', s_themepack: 'Тема оформления', s_themepack_txt: 'Выберите оформление. Оно сохраняется и синхронизируется между устройствами.', gem_tier: 'Рейтинг', cine_src: 'Данные Cinemeta (без ключа TMDb)', rownav_prev: 'Назад', rownav_next: 'Вперёд', set_autoskip: 'Пропускать заставку автоматически', set_autoskip_txt: 'Пропускает заставку, найденную наверняка (глава в файле или после двух ваших пропусков в одном сезоне)'}
});
// TNHelp.button(topic) when help.js offers it (one line per tool / screen / group); nothing otherwise
function helpBtn(topic, into) {
  try { if (window.TNHelp && typeof TNHelp.button === 'function') { const b = TNHelp.button(topic); if (b && into) into.append(b); return b || null; } } catch (e) {}
  return null;
}
const fmtVotes = (n) => { n = Number(n) || 0; return n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1000 ? (n / 1000).toFixed(1) + 'K' : String(n); };
function gemTier(s) { return !(s > 0) ? 'none' : s < 5 ? 'copper' : s < 6.5 ? 'amber' : s < 7.5 ? 'jade' : s < 8.5 ? 'teal' : 'nova'; }
// ratingGem(score, votes, size) -> SVG string. Icon B "Orbit Lens": a lit sphere (the gem face) inside a tilted orbit
// ring that carries the score arc. Colours come from tokens (--gem-*), the tier from data-tier. Size 28 = arc + number.
let gemSeq = 0;
function ratingGem(score, votes, size) {
  score = Number(score) || 0; votes = Number(votes) || 0; size = size || 56;
  const tier = gemTier(score), id = 'g' + (++gemSeq), few = score > 0 && votes > 0 && votes < 50;
  const C = 2 * Math.PI * 42, len = score > 0 ? Math.max(0, Math.min(1, score / 10)) * C : 0;
  const lab = score > 0 ? N('gem_label', score.toFixed(1)) + (votes ? ', ' + N('gem_votes', fmtVotes(votes)) : '') : N('gem_none');
  const face = size > 28 ? `<radialGradient id="${id}f" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="var(--gem-l)"/><stop offset=".55" stop-color="var(--gem-m)"/><stop offset="1" stop-color="var(--gem-d)"/></radialGradient>` : '';
  return `<span class="gem s${size > 28 ? (size >= 72 ? 'l' : 'm') : 's'}" data-tier="${tier}" role="img" aria-label="${esc(lab)}" style="--gem-size:${size}px;--gem-len:${len.toFixed(1)};--gem-c:${C.toFixed(1)}">` +
    `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><defs>${face}</defs>` +
    `<circle class="gem-bezel" cx="50" cy="50" r="48"/><circle class="gem-track" cx="50" cy="50" r="42"/>` +
    `<circle class="gem-arc${few ? ' few' : ''}" cx="50" cy="50" r="42" transform="rotate(-90 50 50)"/>` +
    (size > 28 ? `<ellipse class="gem-orbit back" cx="50" cy="50" rx="38" ry="12" transform="rotate(-20 50 50)"/><circle class="gem-face" cx="50" cy="50" r="27" fill="url(#${id}f)"/>` +
      `<ellipse class="gem-spec" cx="41" cy="38" rx="10" ry="6" transform="rotate(-25 41 38)"/><path class="gem-orbit front" d="M14 63 A38 12 -20 0 0 86 37" transform="rotate(0 50 50)"/>` : '') +
    `<text x="50" y="50" class="gem-n" text-anchor="middle" dominant-baseline="central">${score > 0 ? score.toFixed(1) : '—'}</text></svg>` +
    (size >= 56 ? `<small class="gem-v">${esc(score > 0 ? (few ? N('gem_few') : votes ? N('gem_votes', fmtVotes(votes)) : '') : N('gem_none'))}</small>` : '') + '</span>';
}
function addGem(h, score, votes) {
  const m = h.querySelector('.hmeta');
  if (!m) return;
  const w = document.createElement('div');
  w.className = 'gemrow';
  w.innerHTML = ratingGem(score, votes, isTvShell() ? 96 : shellName === 'phone' ? 56 : 72);
  m.parentNode.insertBefore(w, m.nextSibling);
}
// key-less title: TMDb id -> IMDb id (Wikidata P4947 film / P4983 series, CORS-open, cached) -> Cinemeta meta
const CINE_BASE = 'https://v3-cinemeta.strem.io';
async function tmdbToImdb(type, id) {
  const k = 'imdbmap', map = get(k, {}) || {}, mk = type + ':' + id;
  if (map[mk]) return map[mk];
  const W = 'https://www.wikidata.org/w/api.php?format=json&origin=*&';
  const s = await fetch(W + 'action=query&list=search&srsearch=' + encodeURIComponent('haswbstatement:' + (type === 'tv' ? 'P4983' : 'P4947') + '=' + id)).then((r) => r.json());
  const q = s && s.query && s.query.search && s.query.search[0] && s.query.search[0].title;
  if (!q || !/^Q\d+$/.test(q)) return '';
  const c = await fetch(W + 'action=wbgetclaims&property=P345&entity=' + q).then((r) => r.json());
  const v = c && c.claims && c.claims.P345 && c.claims.P345[0] && c.claims.P345[0].mainsnak.datavalue.value;
  if (!/^tt\d+$/.test(v || '')) return '';
  map[mk] = v;
  try { put(k, map); } catch (e) {}
  return v;
}
async function cineTitle(type, id) {
  const tt = /^tt/.test(String(id)) ? String(id) : await tmdbToImdb(type, id);
  if (!tt) return null;
  const r = await fetch(`${CINE_BASE}/meta/${type === 'tv' ? 'series' : 'movie'}/${tt}.json`);
  if (!r.ok) return null;
  const j = await r.json();
  return j && j.meta && j.meta.name ? j.meta : null;
}
// localised runtime ("175 min" -> "175 דק'") and genres through the catalogue's i18n where it has them
function cineRuntime(s) { const m = /(\d+)/.exec(String(s || '')); return m ? m[1] + ' ' + N('core_min') : ''; }
function synBlock(text, cls) {
  const p = document.createElement('div');
  p.className = 'syn ' + (cls || '');
  const tx = document.createElement('p');
  tx.dir = 'auto';
  tx.className = 'syn-t' + (text ? '' : ' muted');
  tx.textContent = text || N('ep_nosyn');
  p.append(tx);
  if (text && text.length > 120) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'syn-more'; b.textContent = N('syn_more'); b.setAttribute('aria-expanded', 'false');
    b.onclick = () => { const o = p.classList.toggle('open'); b.textContent = N(o ? 'syn_less' : 'syn_more'); b.setAttribute('aria-expanded', String(o)); };
    p.append(b);
  }
  return p;
}
function drawCineTitle(type, id, m, head) {
  const title = m.name || '', year = String(m.releaseInfo || m.year || '').slice(0, 4);
  head.querySelector('h1').textContent = title;
  setTitle(title);
  const score = parseFloat(m.imdbRating) || 0;
  const genres = (m.genres || m.genre || []).slice(0, 2).map((g) => { try { const k = 'g_' + String(g).toLowerCase().replace(/[^a-z]/g, ''); const x = N(k); return x && x !== k ? x : g; } catch (e) { return g; } });
  const cine = V10 && window.TNCine && httpsOnly(m.background || '');
  const h = hero({title, meta: [year, cineRuntime(m.runtime), m.certification || ''].concat(genres), text: m.description || '', backdrop: cine ? '' : m.background || '', poster: m.poster || ''});
  if (cine) { h.classList.add('vtitle'); TNCine.title(h, {type, id: ''}, m.background); }      // the cinema look here too (no TMDb logo without a key)
  addGem(h, score, 0);
  view.append(h);
  const acts = h.acts;
  acts.id = 'acts';
  runHooks('title', acts, {type, id: String(id), title, detail: {id: Number(id), imdb_id: m.imdb_id || m.id, title, name: title, overview: m.description || '', release_date: year, first_air_date: year}, poster: m.poster || ''});
  const first = acts.querySelector('[data-autofocus]') || acts.querySelector('.btn');
  if (first) { first.classList.remove('ghost'); first.setAttribute('data-autofocus', ''); }
  if (m.description) view.append(synBlock(m.description, 'plotfull'));
  const note = document.createElement('p'); note.className = 'hint'; note.textContent = N('cine_src'); view.append(note);
  if (type === 'tv') drawCineEpisodes(m);
  const cast = (m.cast || []).slice(0, 20);
  if (cast.length) { const sc = row(N('title_cast'), {shape: 'square'}); cast.forEach((c) => sc.append(card('', c, '', null, 'square cover round', '', {href: '#/search/' + encodeURIComponent(c), key: 'p:' + c}))); }
}
// per-episode synopsis (DESIGN 9.7): season chips + episode rows, synopsis always shown (2 lines + "more")
function drawCineEpisodes(m) {
  const eps = (m.videos || []).filter((v) => v.season > 0);
  if (!eps.length) return;
  const seasons = Array.from(new Set(eps.map((v) => v.season))).sort((a, b) => a - b);
  const sec = document.createElement('section');
  sec.className = 'eps';
  const hd = document.createElement('h2'); hd.textContent = N('title_seasons'); sec.append(hd); helpBtn('episodes', hd);
  const chips = document.createElement('div'); chips.className = 'chips eps-seasons'; chips.setAttribute('role', 'tablist');
  const list = document.createElement('div'); list.className = 'eplist';
  const draw = (s) => {
    chips.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.s === String(s))));
    list.replaceChildren();
    const these = eps.filter((v) => v.season === s).sort((a, b) => (a.episode || a.number) - (b.episode || b.number));
    // 11.8.1: the not-aired mark by the viewer's local day (was: the exact time, so a "today" episode stayed future until
    // its UTC hour) - dimmed, with "Airs <day>" in the language's own form
    const marks = AIR.episodes(these.map((v) => ({n: v.episode || v.number, date: v.released})));
    these.forEach((v, i) => {
      const r = document.createElement('article');
      const n = v.episode || v.number, mk = marks[i], future = mk.off;
      r.className = 'eprow' + (future ? ' unaired' : '');
      r.innerHTML = `<div class="ep-still">${v.thumbnail ? `<img alt="" loading="lazy" decoding="async" src="${esc(v.thumbnail)}">` : ''}</div>` +
        `<div class="ep-body"><div class="ep-hd"><span class="ep-n">${esc(N('ep_n', n))}</span><b class="ep-t" dir="auto">${esc(v.name || v.title || '')}</b>${parseFloat(v.rating) > 0 ? ratingGem(parseFloat(v.rating), 0, 28) : ''}</div>` +
        `<div class="ep-meta">${future ? `<span class="pill muted air">${esc(airText(mk.day))}</span>` : v.released ? `<span class="pill">${esc(new Date(v.released).toLocaleDateString(cfg.lang === 'he' ? 'he-IL' : cfg.lang))}</span>` : ''}</div></div>`;
      const im = r.querySelector('.ep-still img');   // CSP blocks inline onerror: a broken still is removed here
      if (im) im.addEventListener('error', () => im.remove(), {once: true});
      r.querySelector('.ep-body').append(synBlock(v.overview || v.description || '', ''));
      list.append(r);
    });
  };
  seasons.forEach((s) => { const b = button('chip', N('title_season_n', s), () => draw(s)); b.dataset.s = String(s); b.setAttribute('role', 'tab'); chips.append(b); });
  sec.append(chips, list);
  view.append(sec);
  draw(seasons[0]);
}
// iOS Safari ignores overflow:hidden for touch scrolling: fix the body in place while a sheet is open (AUDIT S2#9)
let lockY = -1;
function lockScroll() {
  if (lockY >= 0) return;
  lockY = window.pageYOffset || 0;
  const b = document.body.style;
  b.position = 'fixed'; b.top = -lockY + 'px'; b.insetInlineStart = '0'; b.width = '100%';
}
function unlockScroll() {
  if (lockY < 0) return;
  const y = lockY, b = document.body.style;
  lockY = -1;
  b.position = ''; b.top = ''; b.insetInlineStart = ''; b.width = '';
  try { window.scrollTo({top: y, left: 0, behavior: 'instant'}); } catch (e) { window.scrollTo(0, y); }
}

// ---------------------------------------------------------------- Telegram (tg.js is loaded only when the viewer connects, or was connected)
// 11.11.0: a <script> taken out after its 20 s still runs when its file arrives later (removal does not cancel it), so a
// retry added a second tag and the module ran twice (listeners, timers, pages twice). Such a late tag is kept here and
// the next load of the same file waits for it (or is done at once when it already ran) instead of adding another.
const lateScripts = new Map();
function loadScript(src, integrity) {
  return new Promise((ok, fail) => {
    let was = lateScripts.get(src);
    if (was && was.ran) { lateScripts.delete(src); ok(); return; }
    if (was && Date.now() - was.lateAt > 120000) { lateScripts.delete(src); was.remove(); was = null; }   // 2 min more: taken as dead
    const s = was || document.createElement('script');
    if (!was) { s.src = src; if (integrity) { s.integrity = integrity; s.crossOrigin = 'anonymous'; } }
    // 6.5.1: a request that never answers (a stalled CDN) ends after 20 s, so nothing waits for it forever
    const tm = setTimeout(() => {
      lateScripts.set(src, s); if (!s.lateAt) s.lateAt = Date.now();
      s.onload = () => { s.ran = true; };
      s.onerror = () => { if (lateScripts.get(src) === s) lateScripts.delete(src); s.remove(); };
      fail(new Error('offline'));
    }, 20000);
    s.onload = () => { clearTimeout(tm); lateScripts.delete(src); ok(); };
    s.onerror = () => { clearTimeout(tm); if (lateScripts.get(src) === s) lateScripts.delete(src); s.remove(); fail(new Error('offline')); };
    if (!was) document.head.append(s);
  });
}
// 6.5.1: hls.js (pinned, jsDelivr) on demand - one shared load for the live sheet here, iptv.js and player.js. Never
// rejects: null when the CDN cannot be reached (the callers fall back to the browser's own HLS), and the next play
// tries again. It used to be the first deferred script of index.html, so every app script waited for a 400 KB file
// that only playback needs (and an installed app opened offline waited for that request to fail).
const HLS_SRC = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js';
const HLS_SRI = 'sha384-w6Gb3fXHb5e1LUYa/hYA5Q41bEDglN5ZPCG7Jvnoo8/X90oGnlPqBlBJCe38mEMm';
let hlsLoading = null;
function ensureHls() {
  if (window.Hls) return Promise.resolve(window.Hls);
  if (!hlsLoading) hlsLoading = loadScript(HLS_SRC, HLS_SRI).then(() => window.Hls || null, () => null).then((H) => { if (!H) hlsLoading = null; return H; });
  return hlsLoading;
}
let tgLoading = null, paired = false;
function loadTg() {
  if (!tgLoading) {
    tgLoading = loadScript('tg.js').then(() => {
      window.TG.init({SD, WS, store, get, put, drop, X, fmt, fmtTime, esc, button, loadScript, version: WEB_VERSION, onSynced,
                      onSettings: (v) => { synced = v || {}; }});
      try { if (typeof window.TG.on === 'function') window.TG.on(() => drawMe()); } catch (e) {}
      drawMe();
      return window.TG;
    });
    tgLoading.catch(() => { tgLoading = null; });
  }
  return tgLoading;
}
// the pairing link the build shows as a QR code: <site>/web/#pair=<api id>.<api hash>. A fragment never leaves the
// browser; it is taken out of the address bar and the history at once and kept in this browser only.
function takePair() {
  // optional extras after '&' (k=, lang=, ...) are allowed and dropped with the fragment
  const m = /^#pair=(\d{3,12})\.([0-9a-f]{32})(?:&.*)?$/i.exec(location.hash);
  if (!m) return false;
  put('tg_api', {id: m[1], hash: m[2].toLowerCase()});
  paired = true;
  try { history.replaceState({i: hIdx}, '', location.pathname + location.search + '#/settings/accounts'); } catch (e) { location.hash = '#/settings/accounts'; }
  return true;
}
// 5.2.1: the transfer link of another device (<site>/web/#setup=<sealed setup>): kept for this tab only and taken out of
// the address at once; the backup page asks for the six-digit code and opens it.
function takeSetup() {
  const m = /^#setup=(@[0-9a-f]{32}|[\w-]{40,})$/.exec(location.hash);
  if (!m) return false;
  try { sessionStorage.setItem('bn_setup', m[1]); } catch (e) { return false; }
  try { history.replaceState({i: hIdx}, '', location.pathname + location.search + '#/backup'); } catch (e) { location.hash = '#/backup'; }
  return true;
}
// settings stay until the viewer changes them or removes the app: ask the browser not to evict this site's storage
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* older browsers */ }
function drawTgBox() {
  const ui = $('#tgui');
  if (!ui) return;
  if (window.TG && window.TG.ready) { window.TG.panel(ui, paired); paired = false; return; }
  const open = () => {
    ui.innerHTML = `<p class="hint">${esc(t('loading'))}</p>`;
    loadTg().then((TG) => { if ($('#tgui')) { TG.panel($('#tgui'), paired); paired = false; } },
                  () => { if ($('#tgui')) $('#tgui').innerHTML = `<p class="hint">${esc(X('tg_offline'))}</p>`; });
  };
  if (paired || get('tg_session', '')) return open();
  ui.replaceChildren(button('btn', X('tg_connect'), open));
}
// the sync brought something: the pages that show the active user's lists are drawn again - not under the viewer's
// hands (an open sheet, a name being typed), and the place on the page is kept
let refreshTimer = null;
function refreshView() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    const p = location.hash.split('/')[1] || '';
    if (!['favs', 'history', 'users', 'mine'].includes(p)) return;
    const a = document.activeElement;
    if (sheetOpen || popOpen || (a && a.tagName === 'INPUT' && view.contains(a))) return refreshView();
    const y = window.scrollY, key = a && view.contains(a) ? a.getAttribute('data-key') : '';
    route(true);
    window.scrollTo(0, y);
    if (key) { const el = findKey(key); if (el) focusEl(el, true); }
  }, 400);
}
function onSynced(res) { if (res.users || res.data.includes(store.current())) { refreshView(); drawMe(); } }
window.addEventListener('storage', (e) => {     // another tab of this browser changed the lists (or synced them)
  if (e.key === 'bn_synced') synced = get('synced', {}) || {};
  if (e.key && /^bn_(data_|users$|user$)/.test(e.key)) refreshView();
});

// ---------------------------------------------------------------- 11.15: device type and fit to screen
// The device type is a preset of web/fit.js (one table row per device: shell, scale rules, input, keyboard, lite look,
// posters, player hints). Settings shows the current one; a press opens the list. "Fit to screen" (#/fit, fitcal.js)
// calibrates the edges and the size by hand.
I18N.add({
  he: {fit_dev_auto: 'אוטומטי', fit_dev_auto_is: 'זוהה: %s', fit_dev_auto_none: 'לפי גודל החלון', fit_dev_title: 'סוג המכשיר',
       fit_dev_txt: 'כל בחירה מפעילה את ההתאמות של המכשיר: פריסה, גודל, שלט או מגע, מקלדת, איכות תמונות. "אוטומטי" מזהה בעצמו.',
       fit_cal: 'התאמה למסך', fit_cal_txt: 'כיול ידני של שולי המסך והגודל של כל הממשק, למסך הזה בלבד', fit_cal_btn: 'התאמה למסך…',
       fit_offer: 'הממשק מותאם למסך הזה אוטומטית. רוצים לכוונן את השוליים והגודל?', fit_kind_phone: 'טלפון', fit_kind_tablet: 'טאבלט', fit_kind_desktop: 'מחשב', fit_kind_tv: 'טלוויזיה', fit_kind_car: 'רכב'},
  en: {fit_dev_auto: 'Automatic', fit_dev_auto_is: 'Detected: %s', fit_dev_auto_none: 'By the window size', fit_dev_title: 'Device type',
       fit_dev_txt: 'Each choice turns on what suits the device: layout, size, remote or touch, keyboard, picture quality. "Automatic" detects it by itself.',
       fit_cal: 'Fit to screen', fit_cal_txt: 'Set the screen edges and the size of the whole interface by hand, for this screen only', fit_cal_btn: 'Fit to screen…',
       fit_offer: 'The interface fits this screen automatically. Fine-tune the edges and the size?', fit_kind_phone: 'Phone', fit_kind_tablet: 'Tablet', fit_kind_desktop: 'Computer', fit_kind_tv: 'TV', fit_kind_car: 'Car'},
  ru: {fit_dev_auto: 'Автоматически', fit_dev_auto_is: 'Определено: %s', fit_dev_auto_none: 'По размеру окна', fit_dev_title: 'Тип устройства',
       fit_dev_txt: 'Каждый вариант включает то, что подходит устройству: раскладку, размер, пульт или касание, клавиатуру, качество картинок. «Автоматически» определяет сам.',
       fit_cal: 'Подгонка под экран', fit_cal_txt: 'Ручная настройка краёв экрана и размера всего интерфейса, только для этого экрана', fit_cal_btn: 'Подогнать под экран…',
       fit_offer: 'Интерфейс подогнан под этот экран автоматически. Настроить края и размер?', fit_kind_phone: 'Телефон', fit_kind_tablet: 'Планшет', fit_kind_desktop: 'Компьютер', fit_kind_tv: 'ТВ', fit_kind_car: 'Машина'},
});
// the name of a preset, and for Automatic what it found ("Automatic · Detected: MeCool KM6 Deluxe")
function fitName(id) {
  const F = window.TNFit;
  if (!F) return N('fit_dev_auto');
  const p = F.presetOf(id, navigator.userAgent);
  if (p.id !== 'auto') return F.label(p, cfg.lang);
  const f = fitRes, d = f && f.detected ? F.BY_ID[f.detected] : null;
  return N('fit_dev_auto') + ' · ' + (d ? N('fit_dev_auto_is', F.label(d, cfg.lang)) : N('fit_dev_auto_none') + (f ? ' (' + N('fit_kind_' + f.kind) + ')' : ''));
}
function openDevicePicker(after) {
  const F = window.TNFit;
  if (!F) return;
  const cur = F.presetOf(cfg.device || 'auto', navigator.userAgent).id;
  const box = document.createElement('div');
  box.className = 'fit-sheet';
  const h = document.createElement('h2');
  h.textContent = N('fit_dev_title');
  const p = document.createElement('p');
  p.className = 'fit-hint'; p.textContent = N('fit_dev_txt');
  const list = document.createElement('div');
  list.className = 'fit-list'; list.setAttribute('role', 'radiogroup'); list.setAttribute('aria-label', N('fit_dev_title'));
  for (const row of F.PRESETS) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'fit-opt'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(row.id === cur));
    b.setAttribute('data-key', 'fit:' + row.id);
    if (row.id === cur) b.setAttribute('data-autofocus', '');
    const name = row.id === 'auto' ? N('fit_dev_auto') : F.label(row, cfg.lang);
    const sub = row.id === 'auto' ? fitName('auto').split(' · ')[1] || '' : N('fit_kind_' + row.kind);
    b.innerHTML = F.iconSvg(row.icon) + `<span><b>${esc(name)}</b><small>${esc(sub)}</small></span>`;
    b.onclick = () => {
      closeModal();
      if (row.id !== cur) { cfg.device = row.id; put('cfg', cfg); const was = shellName; applyCfg(); if (was !== shellName) emit('shell', shellName); emit('settings', 'device'); saved(); }
      if (after) after();
    };
    list.append(b);
  }
  box.append(h, p, list);
  modal(box, {label: N('fit_dev_title')});
}
function devicePickButton(onDone) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'fit-pick';
  const F = window.TNFit, id = F ? F.presetOf(cfg.device || 'auto', navigator.userAgent).id : 'auto';
  const ic = F ? (id === 'auto' && fitRes && fitRes.detected ? F.BY_ID[fitRes.detected].icon : F.BY_ID[id].icon) : 'auto';
  b.innerHTML = (F ? F.iconSvg(ic) : '') + `<span>${esc(fitName(id))}</span>`;
  b.setAttribute('aria-haspopup', 'dialog');
  b.setAttribute('aria-label', N('fit_dev_title') + ': ' + fitName(id));
  b.onclick = () => openDevicePicker(onDone);
  return b;
}
// ---------------------------------------------------------------- settings
// Groups of rows: a label (+ one line of help) at the start, the control at the end. Changes are saved at once and
// answered with a toast. Tabs: #/settings/<general | playback | accounts | data | app>.
function setRow(label, help, ctl, short) {
  const r = document.createElement('div');
  r.className = 'setrow';
  r.innerHTML = `<div class="lab"><b>${esc(label)}</b>${help ? `<small dir="auto">${esc(help)}</small>` : ''}</div><div class="ctl${short ? ' short' : ''}"></div>`;
  [].concat(ctl || []).forEach((c) => c && r.lastChild.append(c));
  return r;
}
function seg(pairs, cur, onPick, label) {
  const box = document.createElement('div');
  box.className = 'seg';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', label);
  pairs.forEach(([v, n]) => {
    const b = button('', n, () => { box.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false')); onPick(v); });
    b.type = 'button';
    b.setAttribute('aria-pressed', v === cur ? 'true' : 'false');
    box.append(b);
  });
  return box;
}
function selectBox(pairs, cur, onPick, label) {
  const s = document.createElement('select');
  s.className = 'input';
  s.setAttribute('aria-label', label);
  pairs.forEach(([v, n]) => { const o = document.createElement('option'); o.value = v; o.textContent = n; if (v === cur) o.selected = true; s.append(o); });
  s.onchange = () => onPick(s.value);
  return s;
}
// 6.2.0: the "Sync" panel (Settings > Accounts): state of the account's document, "Sync now", what travels and what stays
// 11.12.0: sy_local named the theme as staying on the device - the theme pack syncs (twins bn:theme_pack); dark/light stays
I18N.add({
  he: {sy_title: 'סנכרון', sy_need_tg: 'כדי לסנכרן, התחברו לטלגרם (למעלה).', sy_nodoc: 'עדיין אין מסמך סנכרון בחשבון - הוא ייווצר בסנכרון הראשון.',
       sy_ok: 'מסונכרן. סנכרון אחרון: %s', sy_wait: 'מסנכרן...', sy_err: 'שגיאת סנכרון: %s', sy_now: 'סנכרן עכשיו',
       sy_shared: 'משותף בין כל המכשירים שלך: משתמשים, היסטוריה, מועדפים, נקודות המשך, חיפושים, הגדרות, IPTV, שרתי Stremio, Real-Debrid, מפתחות (TMDb, Gemini, Claude, OpenSubtitles)',
       sy_local: 'נשאר במכשיר הזה: גודל מסך ומצב כהה/בהיר, מהירות רשת, כניסה לטלגרם (כל מכשיר מתחבר בעצמו), כניסה ל-Google Drive',
       sy_update: 'מכשיר אחר כתב את מסמך הסנכרון בגרסה חדשה יותר. עדכנו את האתר/האפליקציה (רעננו את הדף) - עד אז הסנכרון כאן לקריאה בלבד.',
       sy_locked: 'המפתחות בסנכרון נעולים בסיסמת סנכרון. הקלידו כאן את אותה סיסמה שהוגדרה ב-Kodi (או שהסיסמה שהוקלדה שגויה).',
       sy_pass: 'סיסמת סנכרון', sy_pass_ph: 'הקלידו סיסמה', sy_pass_set: 'סיסמה שמורה בדפדפן הזה', sy_pass_save: 'שמור סיסמה', sy_pass_clear: 'מחק סיסמה',
       sy_pass_txt: 'מצפינה את המפתחות (Real-Debrid, TMDb ועוד) במסמך הסנכרון. אותה סיסמה בכל המכשירים. נשמרת רק בדפדפן הזה - לא מסונכרנת ולא נכנסת לגיבוי.'},
  en: {sy_title: 'Sync', sy_need_tg: 'To sync, connect Telegram (above).', sy_nodoc: 'No sync document in the account yet - the first sync creates it.',
       sy_ok: 'In sync. Last sync: %s', sy_wait: 'Syncing...', sy_err: 'Sync error: %s', sy_now: 'Sync now',
       sy_shared: 'Shared between all your devices: users, history, favourites, resume points, searches, settings, IPTV, Stremio servers, Real-Debrid, keys (TMDb, Gemini, Claude, OpenSubtitles)',
       sy_local: 'Stays on this device: screen size and dark/light mode, network speed, Telegram login (each device logs in itself), Google Drive login',
       sy_update: 'Another device wrote the sync document with a newer version. Update the site/app (reload the page) - until then sync here is read only.',
       sy_locked: 'The keys in the sync are locked with a sync passphrase. Type here the same passphrase set in Kodi (or the one typed is wrong).',
       sy_pass: 'Sync passphrase', sy_pass_ph: 'Type a passphrase', sy_pass_set: 'A passphrase is saved in this browser', sy_pass_save: 'Save passphrase', sy_pass_clear: 'Remove passphrase',
       sy_pass_txt: 'Encrypts the keys (Real-Debrid, TMDb and more) in the sync document. Use the same passphrase on every device. Kept only in this browser - never synced, never backed up.'},
  ru: {sy_title: 'Синхронизация', sy_need_tg: 'Для синхронизации подключите Telegram (выше).', sy_nodoc: 'В аккаунте ещё нет документа синхронизации - он появится при первой синхронизации.',
       sy_ok: 'Синхронизировано. Последний раз: %s', sy_wait: 'Синхронизация...', sy_err: 'Ошибка синхронизации: %s', sy_now: 'Синхронизировать сейчас',
       sy_shared: 'Общее для всех ваших устройств: пользователи, история, избранное, точки продолжения, поиски, настройки, IPTV, серверы Stremio, Real-Debrid, ключи (TMDb, Gemini, Claude, OpenSubtitles)',
       sy_local: 'Остаётся на этом устройстве: размер экрана и тёмный/светлый режим, скорость сети, вход в Telegram (каждое устройство входит само), вход в Google Drive',
       sy_update: 'Другое устройство записало документ синхронизации более новой версией. Обновите сайт/приложение (перезагрузите страницу) - до тех пор синхронизация здесь только для чтения.',
       sy_locked: 'Ключи в синхронизации закрыты паролем синхронизации. Введите здесь тот же пароль, что задан в Kodi (или введённый пароль неверен).',
       sy_pass: 'Пароль синхронизации', sy_pass_ph: 'Введите пароль', sy_pass_set: 'Пароль сохранён в этом браузере', sy_pass_save: 'Сохранить пароль', sy_pass_clear: 'Удалить пароль',
       sy_pass_txt: 'Шифрует ключи (Real-Debrid, TMDb и др.) в документе синхронизации. Один и тот же пароль на всех устройствах. Хранится только в этом браузере - не синхронизируется и не попадает в резервную копию.'},
});
// 6.5: the sync passphrase of this browser (bn_sync_pass, read by tg.js host.passphrase); typed by the owner,
// stays on this device only (twins.LOCAL: never synced, never backed up), shown masked
function passRow(after) {
  const wrap = document.createElement('div');
  wrap.className = 'passrow';
  const lab = document.createElement('label');
  lab.className = 'passlab';
  lab.textContent = N('sy_pass');
  const inp = document.createElement('input');
  inp.type = 'password';
  inp.className = 'input';
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  inp.setAttribute('aria-label', N('sy_pass'));
  const has = !!get('sync_pass', '');
  inp.placeholder = has ? N('sy_pass_set') : N('sy_pass_ph');
  lab.append(inp);
  const row = document.createElement('div');
  row.className = 'btnrow';
  const store = () => { const v = inp.value.trim(); if (!v) return; put('sync_pass', v); inp.value = ''; saved(); syncPanelRedraw(); after(); };
  inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); store(); } };
  row.append(button('btn', N('sy_pass_save'), store));
  if (has) row.append(button('btn ghost', N('sy_pass_clear'), () => { drop('sync_pass'); saved(); syncPanelRedraw(); after(); }));
  const q = document.createElement('p');
  q.className = 'hint';
  q.textContent = N('sy_pass_txt');
  wrap.append(lab, row, q);
  return wrap;
}
let syncOff = null, syncPanelRedraw = () => {}, syncPanelStatus = () => {};
function syncPanel(group) {
  const h = document.createElement('h2');
  h.textContent = N('sy_title');
  const box = document.createElement('div');
  box.className = 'panel settings syncpanel';
  box.id = 'syncui';
  box.style.marginTop = '0';
  group.append(h, box);
  // 6.5.1: the parts are made once and only updated - the focus stays on "Sync now" through every status change, the
  // button shows that a round is running (and ignores presses meanwhile), and without a connection the line says so
  // instead of a stale "In sync".
  const p = document.createElement('p');
  p.setAttribute('role', 'status');
  const spin = document.createElement('span'), txt = document.createElement('span');
  spin.className = 'spinner sm';
  spin.hidden = true;
  p.append(spin, txt);
  const now = button('btn', N('sy_now'), () => { const TG = window.TG; if (!TG || !TG.syncNow || (TG.busy && TG.busy())) return; TG.syncNow(); setTimeout(draw, 50); });
  now.type = 'button';
  const link = linkBtn('btn ghost', X('tg_connect'), '#/tglogin');
  box.append(p, now, link);
  for (const k of ['sy_shared', 'sy_local']) { const q = document.createElement('p'); q.className = 'hint'; q.textContent = N(k); box.append(q); }
  function draw() {
    if (!box.isConnected) { if (syncOff) { syncOff(); syncOff = null; } if (syncPanelStatus === draw) syncPanelStatus = () => {}; return; }
    const TG = window.TG, on = !!(TG && TG.ready && TG.connected && TG.connected());
    const st = on && TG.status ? TG.status() : {}, err = on && TG.error ? TG.error() : '';
    const offline = on && navigator.onLine === false, busy = on && !offline && !!(TG.busy && TG.busy());
    const locked = st.sync === 'locked' || !!st.locked, warn = on && (offline || err || locked || st.sync === 'update');
    const line = !on ? N('sy_need_tg') : offline ? N('core_offline') : busy ? N('sy_wait') : err ? N('sy_err', err)
      : st.sync === 'nodoc' ? N('sy_nodoc') : st.sync === 'update' ? N('sy_update') : locked ? N('sy_locked')
      : st.sync === 'unreadable' ? X('tg_unreadable')
      : st.last ? N('sy_ok', fmtTime(st.last)) : N('sy_wait');
    p.className = warn ? 'tgerr' : 'hint';
    txt.textContent = line;
    spin.hidden = !busy;
    const ae = document.activeElement;
    now.hidden = !on;
    link.hidden = on;
    if (ae === now && !on) focusEl(link, true); else if (ae === link && on) focusEl(now, true);
    now.setAttribute('aria-disabled', busy ? 'true' : 'false');
    now.classList.toggle('busy', busy);
    box.setAttribute('aria-busy', busy ? 'true' : 'false');
  }
  syncPanelStatus = draw;
  // the passphrase row lives outside the status box, so a status redraw never wipes what the owner is typing
  let pr = null;
  const drawPass = () => {
    const n = passRow(() => { const TG = window.TG; if (TG && TG.connected && TG.connected() && TG.syncNow) { TG.syncNow(); setTimeout(draw, 50); } });
    // 6.5: saving/removing rebuilds the row; keep TV/keyboard focus inside it (input stays input, a button -> Save)
    const ae = document.activeElement, had = !!(pr && ae && pr.contains(ae)), wasInp = had && ae.tagName === 'INPUT';
    if (pr) pr.replaceWith(n); else box.after(n);
    pr = n;
    if (had) { const tgt = wasInp ? n.querySelector('input') : n.querySelector('.btnrow button'); if (tgt) focusEl(tgt); }
  };
  syncPanelRedraw = drawPass;
  draw();
  drawPass();
  if (syncOff) syncOff();
  syncOff = null;
  if (window.TG && typeof window.TG.on === 'function') syncOff = window.TG.on(draw);
  else if (get('tg_session', '')) loadTg().then((TG) => { if (box.isConnected && typeof TG.on === 'function') { syncOff = TG.on(draw); draw(); } }, () => {});
}
const saved = () => toast(N('core_saved'), {kind: 'ok', ms: 2000});
function setCfg(k, v) { cfg[k] = v; put('cfg', cfg); applyCfg(); emit('settings', k); syncPoke('cfg', k); saved(); }
const SET_TABS = ['general', 'playback', 'accounts', 'data', 'sources', 'stats', 'sleep', 'remote', 'app'];   // 11.5: 'remote' = Phone remote (remote_agent.js settingsPanel: QR, code, trusted phones)
//   // V9.0.x: 'sleep' = Sleep watch (sleep.js settingsPanel, opens #/sleep)   // V9.4: 'stats' = System stats (stats.js)   // 7.0.3 M: 'sources' = My sources (mysources.js)
// 7.0.3 M: the tab label until i18n.js carries set_sources
const setLabel = (k) => (k === 'sources' && !I18N.has('set_sources') ? ({he: 'מקורות שלי', en: 'My sources', ru: 'Мои источники'})[cfg.lang] || 'My sources'
  : k === 'stats' ? ({he: 'נתוני המערכת', en: 'System stats', ru: 'Статистика'})[cfg.lang] || 'System stats'
  : k === 'sleep' ? ({he: 'מעקב ערנות', en: 'Sleep watch', ru: 'Контроль сна'})[cfg.lang] || 'Sleep watch'
  : k === 'remote' ? ({he: 'שלט מהטלפון', en: 'Phone remote', ru: 'Пульт с телефона'})[cfg.lang] || 'Phone remote' : N('set_' + k));
// 24/12 (owner, from his car screen): Settings is the same on every device - the sections as a side column (style.css
// .settings-2col) beside the open one. Each pill carries its icon (shown on the narrowest phones only). With a remote /
// the keys: Up / Down stay inside the column (its ends do not jump into the section), resting on a section opens it,
// the arrow towards the section enters it where it was last left, and Back inside the section returns to the column.
const SET_ICONS = {general: 'settings', playback: 'play', accounts: 'user', data: 'library', sources: 'globe', stats: 'status', sleep: 'eye', remote: 'device', app: 'info'};
let setPeekT = 0;
function setColumn(col, group) {
  const pills = Array.from(col.querySelectorAll('.chip'));
  pills.forEach((b, i) => b.insertAdjacentHTML('afterbegin', icon(SET_ICONS[SET_TABS[i]] || 'settings', 'setic')));
  let lastIn = null, stepAt = 0;
  // the page opens on the open section's pill (not the first one) when a remote / the keys drive it
  if (keyNav()) { const on = col.querySelector('.chip[aria-pressed="true"]'); if (on) on.setAttribute('data-autofocus', ''); }
  const onScreen = (el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; };
  const usable = (el) => !!el && el.isConnected && group.contains(el) && el.tabIndex >= 0 && shown(el);
  const enter = () => {
    if (usable(lastIn) && onScreen(lastIn)) return lastIn;
    const all = Array.from(group.querySelectorAll(FOCUSABLE)).filter(usable);
    return all.find(onScreen) || all[0] || null;
  };
  col.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const i = pills.indexOf(document.activeElement);
    if (i < 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const j = i + (e.key === 'ArrowDown' ? 1 : -1);
      stepAt = Date.now();
      if (j >= 0 && j < pills.length) focusEl(pills[j]);
    } else if (e.key === (cfg.lang === 'he' ? 'ArrowLeft' : 'ArrowRight')) {
      const t = enter();
      if (t && focusEl(t)) e.preventDefault();
    }
  });
  col.addEventListener('focusin', (e) => {
    clearTimeout(setPeekT);
    const b = e.target;
    // (only a step of Up / Down along the column: a focus put back after a redraw opens nothing)
    if (!keyNav() || Date.now() - stepAt > 400 || pills.indexOf(b) < 0 || b.getAttribute('aria-pressed') === 'true') return;
    setPeekT = setTimeout(() => { if (b.isConnected && document.activeElement === b) b.click(); }, 450);
  });
  group.addEventListener('focusin', (e) => { lastIn = e.target; });
  group.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !keyNav()) return;
    const el = e.target, tag = el.tagName;
    const editable = tag === 'TEXTAREA' || el.isContentEditable || (tag === 'INPUT' && !/^(checkbox|radio|button|submit|reset|range|file|color)$/.test(el.type));
    if (!(isBackKey(e) || (isTvShell() && (e.key === 'Escape' || (e.key === 'Backspace' && !editable && tag !== 'SELECT'))))) return;
    if (closeLayer()) { e.preventDefault(); return; }
    if (sheetOpen) return;
    const on = col.querySelector('.chip[aria-pressed="true"]');
    if (on && focusEl(on)) e.preventDefault();
  });
}
function pageSettings(arg) {
  const tab = SET_TABS.includes(arg) ? arg : 'general';
  page('settings');
  const two = document.createElement('div');
  two.className = 'settings-2col';
  view.append(two);
  const col = tabChips(SET_TABS.map((k) => [k, setLabel(k)]), tab, '#/settings/');   // 7.0.3 M
  two.append(col);
  const group = document.createElement('div');
  group.className = 'setgroup';
  two.append(group);
  setColumn(col, group);       // 24/12: the side column on every device (keys, icons)
  const list = (title) => { const h = document.createElement('h2'); h.textContent = title; const l = document.createElement('div'); l.className = 'setlist'; group.append(h, l); return l; };
  const note = (text) => { const p = document.createElement('p'); p.className = 'hint'; p.textContent = text; group.append(p); };
  // 7.0.3 M: My sources - the one place to add / check / remove a source (single-tool rule)
  // V9.4: System stats - exact catalogue (snapshot) and live counts, each opens a categorised list; credits below
  if (tab === 'sleep') {       // V9.0.x: the sleep watch keeps its own screen (#/sleep); this tab is the way in from Settings
    loadModule('sleep').then(() => { if (window.TNSleep && TNSleep.settingsPanel && group.isConnected) return TNSleep.settingsPanel(group); note(N('core_load_fail')); })
      .catch(() => { if (group.isConnected) note(N('core_load_fail')); });
    return;
  }
  if (tab === 'remote') {      // 11.5: the phone remote (docs/PHONE_REMOTE.md): pairing QR + code + trusted phones
    if (window.TNRemoteAgent && TNRemoteAgent.settingsPanel) TNRemoteAgent.settingsPanel(group); else note(N('core_load_fail'));
    return;
  }
  if (tab === 'stats') {
    provider('stats').then((M) => { if (M && M.settingsPanel && group.isConnected) return M.settingsPanel(group); note(N('core_load_fail')); })
      .catch(() => { if (group.isConnected) note(N('core_load_fail')); });
    return;
  }
  if (tab === 'sources') {
    provider('mysources').then((M) => { if (M && M.settingsPanel && group.isConnected) return M.settingsPanel(group); note(N('core_load_fail')); })
      .catch(() => { if (group.isConnected) note(N('core_load_fail')); });
    return;
  }
  if (tab === 'general') {
    // v8: the theme pack picker (TNTheme, themes.js) - every theme with a live preview
    if (window.TNTheme && typeof TNTheme.mountPicker === 'function') {
      const tl = list(N('s_themepack'));
      note(N('s_themepack_txt'));
      const box = document.createElement('div');
      box.className = 'themepick';
      tl.append(box);
      try { TNTheme.mountPicker(box); } catch (e) { box.remove(); }
    }
    const l = list(N('set_general'));
    helpBtn('settings_general', l.previousElementSibling);
    l.append(setRow(t('s_lang'), '', seg([['he', 'עברית'], ['en', 'English'], ['ru', 'Русский']], cfg.lang, (v) => { cfg.lang = v; put('cfg', cfg); applyCfg(); shell(); emit('settings', 'lang'); route(true); saved(); }, t('s_lang'))));
    l.append(setRow(t('s_theme'), '', seg([['auto', t('t_auto')], ['dark', t('t_dark')], ['light', t('t_light')]], cfg.theme, (v) => setCfg('theme', v), t('s_theme'))));
    {   // 11.8.1: the not-aired dimming - a switch (default on) and its level (default Medium); synced like the other cfg
      // settings, applied at once through the root's CSS values (applyCfg -> applyUnaired); the level row hides when off
      const sw = document.createElement('input');
      sw.type = 'checkbox'; sw.className = 'switch'; sw.setAttribute('role', 'switch'); sw.checked = cfg.unaired_dim !== false; sw.setAttribute('aria-label', N('set_unaired'));
      const lvl = setRow(N('set_unaired_lvl'), '', seg([['light', N('set_dim_light')], ['medium', N('set_dim_medium')], ['strong', N('set_dim_strong')]],
        AIR.LEVELS[cfg.unaired_dim_lvl] ? cfg.unaired_dim_lvl : 'medium', (v) => setCfg('unaired_dim_lvl', v), N('set_unaired_lvl')));
      lvl.hidden = !sw.checked;
      sw.onchange = () => { lvl.hidden = !sw.checked; setCfg('unaired_dim', sw.checked); };
      l.append(setRow(N('set_unaired'), N('set_unaired_txt'), sw, true), lvl);
    }
    l.append(setRow(N('set_zoom'), N('set_zoom_txt'), zoomControl()));
    l.append(setRow(N('set_lite'), N('set_lite_txt'), seg([['auto', N('set_dev_auto')], ['on', N('set_lite_on')], ['off', N('set_lite_off')]], litePref(), (v) => { setLite(v); saved(); }, N('set_lite'))));
    // 11.15: the device type as a list of devices (was a 4-button switch) and the manual fit to screen
    l.append(setRow(N('fit_dev_title'), N('fit_dev_txt'), devicePickButton(() => route(true))));
    { const a = document.createElement('a'); a.className = 'btn ghost'; a.href = '#/fit'; a.textContent = N('fit_cal_btn'); l.append(setRow(N('fit_cal'), N('fit_cal_txt'), a)); }
    if (shellName === 'desktop') {       // 6.5.1: osk.js keeps its bar off a computer with a mouse and a keyboard unless asked for here
      const sw = document.createElement('input');
      sw.type = 'checkbox'; sw.className = 'switch'; sw.setAttribute('role', 'switch'); sw.checked = !!get('osk_show', false); sw.setAttribute('aria-label', N('set_osk'));
      sw.onchange = () => { put('osk_show', sw.checked); saved(); };
      l.append(setRow(N('set_osk'), N('set_osk_txt'), sw, true));
    }
    const hl = list(N('set_home_rows'));
    hl.classList.add('homerows');
    const drawRows = () => {
      hl.innerHTML = '';
      const rows = SC.homeRows(get('home_rows', null), get('home_rows_v', 0));
      const save = (next) => { put('home_rows', next); put('home_rows_v', SC.HOME_ROWS_V); drawRows(); };
      rows.forEach((r, i) => {
        const el = document.createElement('div');
        el.className = 'hr-row';
        el.innerHTML = `<b>${esc(N('hr_' + r.id))}</b>`;
        const sw = document.createElement('input');
        sw.type = 'checkbox'; sw.className = 'switch'; sw.setAttribute('role', 'switch'); sw.checked = r.on; sw.setAttribute('aria-label', N('hr_' + r.id));
        // 11.12.0: save() redraws the list, which removed the switch under the focus (a TV remote lost its place): focus the new one
        sw.onchange = () => { save(rows.map((x) => (x.id === r.id ? {id: x.id, on: sw.checked} : x))); const b = hl.children[i]; if (b) focusEl(b.querySelector('input'), true); };
        const up = iconButton('iconbtn', 'up', N('set_up') + ': ' + N('hr_' + r.id), () => { save(SC.moveRow(rows, r.id, -1)); const b = hl.children[Math.max(0, i - 1)]; if (b) focusEl(b.querySelector('.iconbtn:not([disabled])') || b.querySelector('input'), true); });
        const down = iconButton('iconbtn', 'down', N('set_down') + ': ' + N('hr_' + r.id), () => { save(SC.moveRow(rows, r.id, 1)); const b = hl.children[Math.min(rows.length - 1, i + 1)]; if (b) focusEl(b.querySelectorAll('.iconbtn:not([disabled])')[1] || b.querySelector('.iconbtn:not([disabled])') || b.querySelector('input'), true); });
        up.disabled = i === 0; down.disabled = i === rows.length - 1;
        el.append(up, down, sw);
        hl.append(el);
      });
    };
    drawRows();
    note(N('set_home_rows_txt'));
  } else if (tab === 'playback') {
    const l = list(N('set_playback'));
    l.append(setRow(t('s_live'), '', selectBox(Object.entries(t('lists')), cfg.live, (v) => setCfg('live', v), t('s_live'))));
    l.append(setRow(t('s_radio'), '', selectBox(Object.entries(t('countries')), cfg.radio, (v) => setCfg('radio', v), t('s_radio'))));
    l.append(setRow(t('s_family'), t('s_family_txt'), null));
    {   // v8 (4יג): auto skip intro (web/skipintro.js reads cfg auto_skip_intro)
      const sw = document.createElement('input');
      sw.type = 'checkbox'; sw.className = 'switch'; sw.setAttribute('role', 'switch'); sw.checked = cfg.auto_skip_intro === true; sw.setAttribute('aria-label', N('set_autoskip'));
      sw.onchange = () => setCfg('auto_skip_intro', sw.checked);
      l.append(setRow(N('set_autoskip'), N('set_autoskip_txt'), sw, true));
    }
    provider('subs').catch(() => {});      // (6.5.1: subs.js puts its settings block under this tab - make sure it is loaded)
  } else if (tab === 'accounts') {
    const me = store.live().find((u) => u.id === store.current());
    const l = list(N('set_accounts'));
    l.append(setRow(X('s_user'), me ? userName(me) : '', null, true));
    const fromAccount = !cfg.tmdb && (synced.tmdb_key || synced.tmdb_token);
    const box = document.createElement('div');
    box.className = 'secret';
    box.innerHTML = `<input class="input" id="s_tmdb" type="password" autocomplete="off" spellcheck="false" dir="ltr" aria-label="${esc(X('tmdb'))}">`;
    const inp = box.firstChild;
    inp.value = cfg.tmdb || '';
    inp.onchange = () => { cfg.tmdb = inp.value.trim(); put('cfg', cfg); emit('settings', 'tmdb'); syncPoke('cfg', 'tmdb'); saved(); };
    box.append(iconButton('iconbtn', 'eye', N('set_show'), () => { inp.type = inp.type === 'password' ? 'text' : 'password'; }));
    l.append(setRow(X('tmdb'), X('tmdb_hint') + (fromAccount ? ' ' + X('s_tmdb_synced') : ''), box));
    group.insertAdjacentHTML('beforeend', `<h2>${esc(X('tg_title'))}</h2><div class="panel settings tgpanel" style="margin-top:0"><p class="hint">${esc(X('tg_about'))}</p><div id="tgui"></div></div>`);
    drawTgBox();
    syncPanel(group);
    note(X('s_store2'));
  } else if (tab === 'data') {
    const l = list(N('set_data'));
    const wipe = (title, q, run) => labelButton('btn ghost danger', 'trash', N('core_delete'), async () => {
      if (!(await confirmBox({title, text: q, ok: N('core_delete'), danger: true}))) return;
      run();
      toast(X('done'), {kind: 'ok'});
    });
    l.append(setRow(t('s_clear'), '', wipe(t('s_clear'), N('core_favs_clear_q'), () => { store.clearFavs(); emit('favs', null); }), true));
    l.append(setRow(X('hist_clear'), '', wipe(X('hist_clear'), N('core_hist_clear_q'), () => store.clearHistory()), true));
    l.append(setRow(X('sh_clear'), '', wipe(X('sh_clear'), N('core_sh_clear_ask'), () => store.clearSearches()), true));
    note(X('s_store2'));
  } else {
    const l = list(N('set_app'));
    const isIn = standalone();
    // (12.0: not inside the Android / iPhone app: it is the installed app, and has no browser menu to point at)
    if (!window.TeleNovaNative) l.append(setRow(X('install'), isIn ? N('pwa_installed') : installEvt ? N('pwa_txt') : IOS ? N('pwa_ios') : N('pwa_manual'),
      installEvt && !isIn ? labelButton('btn', 'install', X('install'), () => { installNow(); route(true); }) : null, true));
    l.append(setRow(N('core_version', SC.verLabel(WEB_VERSION) + ' (' + WEB_VERSION + ')'), N('core_sw', N(navigator.serviceWorker && navigator.serviceWorker.controller ? 'core_sw_on' : 'core_sw_off')), null, true));
    // V10 U2: the new interface, on by default (M+R; 'off' = the old interface, stored as 0). Kept in this browser only (bn_ui_v10; theme.js reads it at the start,
    // before anything is drawn); the page reloads because the shell is built once.
    {
      const VT = (self.TNV10 && self.TNV10.T) || V10_SET, vt = VT[cfg.lang] || VT.en, isOn = !!V10;
      const sw = seg([['off', vt.off], ['on', vt.on]], isOn ? 'on' : 'off', (v) => {
        try { localStorage.setItem('bn_ui_v10', v === 'on' ? '1' : '0'); } catch (e) { return; }
        if ((v === 'on') !== isOn) setTimeout(() => { try { history.replaceState(null, '', location.pathname + '#/settings/app'); } catch (e) { /* a ?ui= in the address stays */ } try { location.reload(); } catch (e) { /* stays until the next start */ } }, 150);
      }, vt.set_ui);
      l.append(setRow(vt.set_ui, vt.set_ui_txt, sw));
    }
    // 12.0: the app's own menu, reminders, Continue watching outside the app - first in the list, where the app has them
    if (!SAFE) loadModule('appkit').then(() => { const K = self.TNAppKit; if (K && l.isConnected) l.prepend(...K.settingsRows()); }).catch(() => {});
    // 9.4.9: Device check (devcheck.js) and the local fault log (faultlog.js) - both load only when opened
    {
      const dcT = ({he: ['בדיקת מכשיר', 'בדיקה עצמית מהירה של המכשיר והדפדפן. שום דבר לא נשלח.', 'יומן תקלות', 'יומן שלט'], en: ['Device check', 'A quick self-test of this device and browser. Nothing is sent.', 'Fault log', 'Remote log'],
        ru: ['Проверка устройства', 'Быстрая самопроверка устройства и браузера. Ничего не отправляется.', 'Журнал сбоев', 'Журнал пульта']})[cfg.lang] || ['Device check', '', 'Fault log', 'Remote log'];
      const dcA = document.createElement('a'), flA = document.createElement('a'), rlA = document.createElement('a');
      dcA.className = 'btn'; dcA.href = '#/devcheck'; dcA.textContent = dcT[0];
      flA.className = 'btn ghost'; flA.href = '#/faults'; flA.textContent = dcT[2];
      rlA.className = 'btn ghost'; rlA.href = '#/remotelog'; rlA.textContent = dcT[3];        // 11.4.4: remote log (web/remotelog.js)
      const dcRow = setRow(dcT[0], dcT[1], [dcA, flA, rlA], true);
      l.append(dcRow);
      // 23/12 (owner): Log sync - this device's fault log and remote log copied to his Google Drive / Telegram (logsync.js)
      if (!SAFE) loadModule('logsync').then(() => { const L = self.TNLogSync; if (L && L.settingsRow && dcRow.isConnected) dcRow.after(L.settingsRow({setRow, seg})); }).catch(() => {});
    }
    // V9.4: credits and licences (TMDB notice and logo, open-data licences) - stats.js draws them
    const ch = document.createElement('h2');
    ch.textContent = ({he: 'קרדיטים ורישיונות', en: 'Credits and licences', ru: 'Авторы и лицензии'})[cfg.lang] || 'Credits and licences';
    group.append(ch);
    provider('stats').then((M) => { if (M && M.credits && group.isConnected) M.credits(group); }).catch(() => {});
  }
}

// V10 U2: the texts of the "new interface" switch while v10.js is not loaded (flag off); v10.js carries the same ones
// 11.7.0: set_ui_txt counted six menu entries (the side menu has nine now): "a short side menu"
const V10_SET = {
  he: {set_ui: 'הממשק החדש (V10)', set_ui_txt: 'תפריט צד קצר, מסך בית חדש ומראה "קו". אפשר לחזור בכל רגע. נשמר רק במכשיר הזה.', on: 'פועל', off: 'כבוי'},
  en: {set_ui: 'The new interface (V10)', set_ui_txt: 'A short side menu, a new Home and the "Kav" look. You can go back at any time. Kept on this device only.', on: 'On', off: 'Off'},
  ru: {set_ui: 'Новый интерфейс (V10)', set_ui_txt: 'Короткое боковое меню, новая главная и вид «Кав». Вернуться можно в любой момент. Хранится только на этом устройстве.', on: 'Вкл', off: 'Выкл'},
};

// ---------------------------------------------------------------- search box: a combobox with history and suggestions (the build's searchhist.py)
// nothing typed = the latest searches; while typing = earlier searches that contain the text, then catalogue titles
// (TMDb, the best known first). Choosing one searches for it. Only what is searched is remembered, never what is typed.
// Keys: Down / Up move inside the list, Enter searches, Escape closes the list, then clears the field.
// Phone: the search icon of the title bar opens the field as a full-screen layer, so the keyboard never covers the list.
const sug = $('#sug'), qEl = $('#q');
let sugTimer = null, sugSeq = 0, sugAt = -1;
const sugItems = () => Array.from(sug.querySelectorAll('.sugitem[role="option"]'));
function sugMark(i) {
  const items = sugItems();
  sugAt = items.length ? Math.max(-1, Math.min(i, items.length - 1)) : -1;
  items.forEach((b, n) => b.setAttribute('aria-selected', n === sugAt ? 'true' : 'false'));
  if (sugAt >= 0) { qEl.setAttribute('aria-activedescendant', items[sugAt].id); try { items[sugAt].scrollIntoView({block: 'nearest'}); } catch (e) {} }
  else qEl.removeAttribute('aria-activedescendant');
}
function hideSug() { sugSeq++; clearTimeout(sugTimer); sug.hidden = true; sug.replaceChildren(); sugAt = -1; qEl.setAttribute('aria-expanded', 'false'); qEl.removeAttribute('aria-activedescendant'); }
function closeSearchLayer() { HTML.classList.remove('searching'); hideSug(); }
function doSearch(q) {
  q = store.clean(q);
  if (!q) return;
  store.addSearch(q);
  closeSearchLayer();
  qEl.blur();
  go('#/search/' + encodeURIComponent(q));
}
// 6.5.1: #sug is the box; the listbox inside it (#sug_list, what the field's aria-controls names) owns options only.
// The "remove" crosses are for the mouse / finger (hidden from assistive technology); with the keyboard Shift+Delete
// removes the marked earlier search. "Clear" is an ordinary button after the list.
function drawSug(rows, typed) {
  sug.replaceChildren();
  const lb = document.createElement('div');
  lb.id = 'sug_list';
  lb.setAttribute('role', 'listbox');
  lb.setAttribute('aria-label', N('nav_search'));
  rows.forEach(([q, src, sub], i) => {
    const row1 = document.createElement('div');
    row1.className = 'sugrow';
    row1.setAttribute('role', 'presentation');
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'sugitem'; b.id = 'sug_' + i; b.tabIndex = -1;
    b.setAttribute('role', 'option'); b.setAttribute('aria-selected', 'false');
    b.setAttribute('data-q', q); b.setAttribute('data-src', src || '');
    b.innerHTML = icon(src === 'history' ? 'searchhist' : 'search') + '<span dir="auto">' + esc(q) + '</span>' + (sub ? '<small>' + esc(sub) + '</small>' : '');
    b.onclick = () => doSearch(q);
    row1.append(b);
    if (src === 'history') {
      const x = iconButton('sugx', 'close', X('sh_remove') + ': ' + q, () => { store.removeSearch(q); qEl.focus(); refreshSug(); });
      x.tabIndex = -1;
      x.setAttribute('aria-hidden', 'true');
      row1.append(x);
    }
    lb.append(row1);
  });
  if (rows.length) sug.append(lb);
  if (!typed && rows.length) {
    const c = button('sugitem sugclear', X('sh_clear'), () => { store.clearSearches(); hideSug(); qEl.focus(); });
    c.type = 'button'; c.tabIndex = -1;
    sug.append(c);
  }
  sug.hidden = !rows.length;
  qEl.setAttribute('aria-expanded', rows.length ? 'true' : 'false');
  sugAt = -1;
  qEl.removeAttribute('aria-activedescendant');
}
// 6.7.1: a late answer of an earlier keystroke is ignored and answers are kept 10 minutes per
// typed text and language, so typing back or refocusing shows the suggestions without a new request
let sugLib = null;
const suggestLib = () => sugLib || (sugLib = loadScript('suggest.js').then(() => self.TNSuggest, (e) => { sugLib = null; throw e; }));
// every other search box (a form's search field) gets its suggestions at its first focus
document.addEventListener('focusin', (e) => {
  const i = e.target;
  if (!i || i.tagName !== 'INPUT' || i.type !== 'search' || i === qEl || i._sug || !i.closest('form')) return;
  const typed = () => { i._sugTyped = true; };
  i.addEventListener('input', typed, {once: true});
  suggestLib().then((L) => L.attach(i)).catch(() => {});
});
function refreshSug() {
  const text = qEl.value, typed = store.clean(text), mine = store.match(store.searches(), text);
  clearTimeout(sugTimer);
  const seq = ++sugSeq;
  const cache = refreshSug.cache || (refreshSug.cache = new Map());
  const ck = tmdbLang() + '|' + typed.toLowerCase();
  const withTitles = (l) => store.mergeSuggest(mine.slice(0, 4), l.map((x) => x.name), text).map(([q, src]) => [q, src, src === 'title' ? (l.find((x) => x.name === q) || {}).sub : '']);
  const hit = cache.get(ck);
  if (hit && Date.now() - hit.t < 600000) { drawSug(withTitles(hit.v), typed); return; }
  drawSug(store.mergeSuggest(mine, [], text), typed);
  if (Array.from(typed).length < 2) return;
  sugTimer = setTimeout(() => {
    // 11.15.1 (owner): suggest.js also finds a name that is typed roughly (its own answers are kept 10 minutes)
    suggestLib().then((L) => L.titles(typed)).then((l) => {
      cache.set(ck, {t: Date.now(), v: l});
      if (cache.size > 60) cache.delete(cache.keys().next().value);
      if (seq !== sugSeq || document.activeElement !== qEl) return;        // the viewer typed on, or moved away
      const at = sugAt;
      drawSug(withTitles(l), typed);
      if (at >= 0) sugMark(at);
    }).catch(() => {});
  }, 250);
}
qEl.addEventListener('focus', refreshSug);
qEl.addEventListener('input', refreshSug);
$('#search').addEventListener('focusout', () => { setTimeout(() => { if (!$('#search').contains(document.activeElement) && !HTML.classList.contains('searching')) hideSug(); }, 200); });
qEl.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (sug.hidden) { if (e.key === 'ArrowDown' && !isTvShell()) { refreshSug(); if (!sug.hidden) { e.preventDefault(); e.stopPropagation(); } } return; }   // (nothing to show: the arrows move the focus)
    const n = sugItems().length;
    if (e.key === 'ArrowUp' && sugAt < 0) { hideSug(); return; }
    if (e.key === 'ArrowDown' && sugAt >= n - 1) { e.preventDefault(); e.stopPropagation(); return; }
    e.preventDefault(); e.stopPropagation();
    sugMark(sugAt + (e.key === 'ArrowDown' ? 1 : -1));
  } else if (e.key === 'Enter' && sugAt >= 0 && !sug.hidden) {
    const b = sugItems()[sugAt];
    if (b) { e.preventDefault(); b.click(); }
  } else if (e.key === 'Delete' && e.shiftKey && sugAt >= 0 && !sug.hidden) {       // (plain Delete edits the text)
    const b = sugItems()[sugAt];
    if (b && b.getAttribute('data-src') === 'history') {
      e.preventDefault();
      const at = sugAt;
      store.removeSearch(b.getAttribute('data-q'));
      refreshSug();
      sugMark(Math.min(at, sugItems().length - 1));
    }
  } else if (e.key === 'Escape') {
    e.stopPropagation();
    if (!sug.hidden) hideSug();
    else if (qEl.value) qEl.value = '';
    else { closeSearchLayer(); qEl.blur(); }
  }
});
$('#search').onsubmit = (e) => { e.preventDefault(); doSearch(qEl.value); };
$('#sopen').onclick = () => { HTML.classList.add('searching'); qEl.focus(); refreshSug(); };
$('#sclose').onclick = () => { closeSearchLayer(); qEl.value = ''; focusEl($('#sopen'), true); };
// 7.0.3 A (4ז): the AI search-type picker on the top bar, loaded on the first focus / tap of the box, or at idle.
// The mount wraps the onsubmit above: the text type still calls doSearch. A failed load leaves #smode disabled.
let aisMounted = false;
const mountAis = () => {
  if (aisMounted) return;
  aisMounted = true;
  const off = () => { const b = $('#smode'); if (b) b.disabled = true; };
  provider('aisearch').then((p) => { if (p && p.mount) return p.mount($('#search'), {box: 'top'}); off(); }).catch(off);
};
$('#search').addEventListener('focusin', mountAis, {once: true});
$('#search').addEventListener('pointerdown', mountAis, {once: true});
(window.requestIdleCallback || ((f) => setTimeout(f, 3000)))(mountAis);
// 7.0.3 A end

// ---------------------------------------------------------------- 5.x: module registry (see MODULES.md)
// Each package's file is a plain script (no build step) that calls TN.registerPage / TN.registerProvider. A module is
// loaded the first time one of its pages is opened, or when its providers are asked for (TN.providers(kind)).
// name -> {pages: page keys it draws, kinds: provider kinds it registers}. Module names are file names without '.js'.
const MODULES = {
  tglogin: {pages: ['tglogin'], kinds: []},                                     // WP-1
  matcher: {pages: [], kinds: []}, epmatch: {pages: [], kinds: []},             // WP-2 (libraries)
  names: {pages: [], kinds: []},                                               // 11.15.4: the other names of a title, for every search (window.TNNames)
  tgforms: {pages: [], kinds: []}, tgsearch: {pages: [], kinds: ['search', 'source']}, telegram: {pages: ['telegram'], kinds: []},
  tgshelf: {pages: ['shelf'], kinds: ['service']}, tglive: {pages: [], kinds: []},      // 11.15: a channel as a series, folders, tied files (#/shelf); live broadcasts
  tgplay: {pages: [], kinds: ['service']},                                      // WP-3
  catalog: {pages: ['movies', 'tv', 'catalog'], kinds: []},                     // WP-4
  linklist: {pages: [], kinds: []}, linkai: {pages: [], kinds: []}, sources: {pages: [], kinds: ['service']}, player: {pages: [], kinds: ['service']}, rd: {pages: [], kinds: ['source', 'search']},     // WP-5
  srt: {pages: [], kinds: []}, subs: {pages: [], kinds: ['subs']},             // WP-6
  compat: {pages: [], kinds: ['service']},                                      // 5.1: MKV / HEVC / AC3 / DTS through vendor/avplayer
  m3ulib: {pages: [], kinds: []},                                               // playlist / guide reader (window.TNM3u), before its users: NEEDS
  iptv: {pages: ['live'], kinds: ['search']}, epg: {pages: [], kinds: ['service']}, radio: {pages: ['radio'], kinds: ['search']},   // WP-7
  trailer: {pages: [], kinds: []},                                              // 11.2: trailers (web/trailer.js)
  yt: {pages: ['youtube'], kinds: ['search', 'source']}, topics: {pages: ['topics'], kinds: []}, hub: {pages: ['hub', 'search'], kinds: ['search']},   // WP-8
  services: {pages: ['services', 'device'], kinds: []}, library: {pages: ['library'], kinds: []}, backup: {pages: ['backup'], kinds: []},            // WP-9
  aio: {pages: ['aio'], kinds: ['service']},                                    // 5.5: All in one
  srcedit: {pages: ['srcedit', 'info'], kinds: ['service']},                    // 5.6: Edit sources, Information and help
  drives: {pages: ['drives'], kinds: ['service']},                              // V10 DRIVES: cloud drive links (#/drives)
  ha: {pages: ['ha'], kinds: []},
  srcpages: {pages: ['premium', 'freesrc'], kinds: []},                          // 11.0.2: More > Premium / Free sources                                               // 11.0: Home Assistant (#/ha, window.TNHa)
  gdrive: {pages: ['gdrive'], kinds: ['service']}, help: {pages: ['help'], kinds: []}, status: {pages: ['status'], kinds: []},
  watch: {pages: ['watch'], kinds: ['service']},                                // 6.7.0: where to watch (official links, legal sources only)
  embedplay: {pages: [], kinds: []},                                            // 6.7.5: YouTube / Dailymotion official embeds inside the player (window.TNEmbed)
  nativeplay: {pages: [], kinds: ['service']},                                  // 6.7.5: the app shells' native player bridge (inert until an app ships it)
  // 7.0.2 (design_harmony 2): every on-demand script goes through TN.load (one promise each, modState); TN.loadScript
  // of '<module>.js' is the same load, so a second caller never adds a second <script> tag
  startctl: {pages: [], kinds: []}, transfer: {pages: [], kinds: []}, users_ui: {pages: [], kinds: []},
  aicache: {pages: [], kinds: []}, tmlib: {pages: [], kinds: []}, audiofetch: {pages: [], kinds: []}, subengine: {pages: [], kinds: []},
  tmem: {pages: [], kinds: []},                                                 // 11.6.0: translation memory (window.TNTMem; with the AI, on demand)
  rdv: {pages: [], kinds: []},
  p2p: {pages: [], kinds: []},                                                  // 7.2 (4יב): torrent rows on this device's engine (window.TNP2P)                                                  // 7.0.2: Real-Debrid link verdicts (window.TNRdv)
  aisearch: {pages: ['find'], kinds: ['service']},                              // 7.0.3 A: AI search (#/find, the type picker)
  mysources: {pages: ['mysources'], kinds: ['search', 'service', 'source']},             // 7.0.3 M: My sources (providers mysrc + mysources)
  addons: {pages: ['addons'], kinds: ['service']}, nuvio: {pages: [], kinds: ['source', 'service']},      // 31/12: Stremio add-ons + Nuvio plugins (#/addons)
  srccheck: {pages: ['srccheck'], kinds: []},                                  // V10: source checker (#/srccheck)
  sleep: {pages: ['sleep'], kinds: []},                                         // V9.0 (4יד): sleep watch (#/sleep, window.TNSleep)
  metaindex: {pages: ['browse'], kinds: ['search']},                            // V9.4: open metadata index (#/browse, TeleNova/catalog/v1)
  stats: {pages: ['stats'], kinds: []},                                         // V9.4: System stats + credits (#/stats, Settings tab)
  archscan: {pages: ['archscan'], kinds: []},                                   // 9.5.1: forms of links in the Telegram archive (#/archscan)
  devcheck: {pages: ['devcheck'], kinds: []}, faultlog: {pages: ['faults'], kinds: []},   // 9.4.9: Device check (#/devcheck), local fault log (#/faults, window.TNFaults)
  torlist: {pages: [], kinds: ['search']},                                      // 11.16.0: torrents of the typed title from the viewer's add-ons, TorBox and Real-Debrid
  telemedia: {pages: ['telemedia'], kinds: ['search']},                         // Telemedia's channels through the app's own Telegram (#/telemedia)
  mylib: {pages: [], kinds: ['search']},                                        // 11.15.4: TorBox library, Google Drive files, the Telegram shelf in the general search
  freevid: {pages: [], kinds: ['source', 'search']},                            // 11.5.0: PeerTube + Wikimedia Commons (free, no key)
  remotelog: {pages: ['remotelog'], kinds: []},                                // 11.4.4: remote log (#/remotelog, window.TNRemoteLog; loaded 1.2 s after start)
  logsync: {pages: [], kinds: []},                                             // 23/12: the two logs saved as a file / copied to Drive and Telegram (window.TNLogSync; 12 s after start)
  appkit: {pages: ['upcoming'], kinds: []},                                    // 12.0: share, upcoming episodes and reminders, the app's menu row (window.TNAppKit)
  marks: {pages: ['continue'], kinds: []},
  fitcal: {pages: ['fit'], kinds: []},                                         // 11.15: Fit to screen (#/fit, the manual calibration; web/fitcal.js)                                     // 11.6.0: Continue watching (#/continue, window.TNMarks; loaded 1.5 s after start)
};
const MODULE_OF = {};
for (const [m, d] of Object.entries(MODULES)) for (const p of d.pages) MODULE_OF[p] = m;
// 6.5.1: the placeholder of a module page has the shape of what the module draws (others: posters)
const SKEL_OF = {live: 'wide', radio: 'square', youtube: 'wide'};
const PAGES = {}, PROVIDERS = new Map(), HOOKS = {title: [], history: []}, LISTENERS = {};
const modState = {};                                   // name -> promise of its load (dropped when the load failed: it may be tried again)
let routeSeq = 0, rerouteTimer = null;
function rerouteSoon(key) {                            // a page arrived late: draw it, if it is the one on the screen
  if ((location.hash.split('/')[1] || '') !== key) return;      // V10 INPUT: another page's module must not cancel the draw of this one
  clearTimeout(rerouteTimer);
  rerouteTimer = setTimeout(() => { if ((location.hash.split('/')[1] || '') === key) route(true); }, 0);
}
function registerPage(key, render, opts = {}) {
  if (!/^[a-z][a-z0-9_]*$/.test(key) || typeof render !== 'function') throw new Error('registerPage: bad key or render');
  const was = PAGES[key];
  PAGES[key] = {render, stub: false, title: opts.title || ''};
  if (was && was.stub) rerouteSoon(key);
}
function registerProvider(name, impl) {
  if (!/^[a-z][a-z0-9_]*$/.test(name) || !impl || typeof impl !== 'object') throw new Error('registerProvider: bad name or impl');
  impl.name = name;
  impl.kinds = [].concat(impl.kinds || impl.kind || []);
  PROVIDERS.set(name, impl);
  emit('provider', impl);
}
const NEEDS = {nuvio: 'addons', iptv: 'm3ulib', epg: 'm3ulib', mysources: 'm3ulib'};
function loadModule(name) {
  if (!MODULES[name]) return Promise.reject(new Error('unknown module ' + name));
  if (!modState[name]) {
    // V10 LINKS: how the link list looks comes with sources.js (beside it; without it the old rows are drawn)
    const p = name === 'sources' ? Promise.all([loadScript('sources.js'), loadModule('linklist').catch(() => {}), loadModule('addons').catch(() => {}), loadModule('linkai').catch(() => {})]).then((a) => a[0]) : NEEDS[name] ? loadModule(NEEDS[name]).then(() => loadScript(name + '.js')) : loadScript(name + '.js');
    modState[name] = p;
    p.catch(() => { if (modState[name] === p) delete modState[name]; });
  }
  return modState[name];
}
// 7.0.2: TN.loadScript - a module file ('startctl.js') shares its TN.load promise; anything else loads as before
function loadAny(src, integrity) {
  const m = !integrity && /^([a-z][a-z0-9_]*)\.js$/.exec(String(src || ''));
  return m && MODULES[m[1]] ? loadModule(m[1]) : loadScript(src, integrity);
}
// the Library's switches (browser setting providers_off). A switch may stand for several providers: 'hub' covers
// dailymotion / tmdb / archive, 'subs' covers every subtitle provider (SC.PROVIDER_GROUP).
const providerOn = (name) => SC.providerOnIn(cfg.providers_off, name);
async function providers(kind) {
  await Promise.all(Object.entries(MODULES).filter(([, d]) => d.kinds.includes(kind)).map(([m]) => loadModule(m).catch(() => {})));
  return [...PROVIDERS.values()].filter((p) => p.kinds.includes(kind) && providerOn(p.name));
}
async function provider(name) {
  if (!PROVIDERS.has(name) && MODULES[name]) await loadModule(name).catch(() => {});
  return PROVIDERS.get(name) || null;
}
function on(ev, fn) { (LISTENERS[ev] = LISTENERS[ev] || []).push(fn); return () => { LISTENERS[ev] = (LISTENERS[ev] || []).filter((f) => f !== fn); }; }
function emit(ev, data) { for (const fn of (LISTENERS[ev] || []).slice()) { try { fn(data); } catch (e) {} } }
function runHooks(name, ...args) { for (const fn of HOOKS[name]) { try { fn(...args); } catch (e) {} } }
const pageName = (key) => (key && I18N.has('m_' + key) ? N('m_' + key) : '');
// a page that threw or whose request failed: the half-drawn view is cleared, then "could not load" with one button.
// No connection reads "No connection", a missing TMDb key reads "add a key" - never "Nothing found".
function failPage(key, e) {
  page('', pageName(key) || pageTitleText);
  state(null, {kind: errKind(e), text: errKind(e) === 'error' ? N('core_load_fail') : undefined});
}
function stubPage(key) {
  return () => {
    page('', pageName(key));
    view.insertAdjacentHTML('beforeend', `<div class="panel soonpanel"><span class="tag">${esc(N('core_soon'))}</span><p>${esc(N('core_soon_txt'))}</p>` +
      `<div class="links"><a class="btn ghost" href="#/bn" data-autofocus>${esc(N('m_bn'))}</a></div></div>`);
  };
}
// the pages app.js draws itself (a module's registerPage may replace one)
const builtin = (key, render) => { PAGES[key] = {render, stub: false}; };
builtin('menu', () => pageMenu()); builtin('mine', (a) => pageMine(a)); builtin('title', (a, ctx) => pageTitle(a, ctx));
builtin('favs', () => pageFavs()); builtin('history', () => pageHistory()); builtin('users', () => pageUsers()); builtin('bn', () => pageBn());
builtin('settings', (a) => pageSettings(a)); builtin('searchhist', () => pageSearchHist()); builtin('about', () => pageAbout());
// every other page belongs to a module: a placeholder until its file registered it
for (const k of [...MENU.map((m) => m[0]), ...Object.keys(MODULE_OF)]) if (!PAGES[k]) PAGES[k] = {render: stubPage(k), stub: true};

// search history (the build's searchhist.py): every search, remove one, clear all
function pageSearchHist() {
  const all = store.searches();
  const clear = labelButton('btn ghost', 'trash', N('core_sh_clear'), async () => {
    if (!(await confirmBox({title: N('core_sh_clear'), text: N('core_sh_clear_ask'), ok: N('core_delete'), danger: true}))) return;
    store.clearSearches();
    pageSearchHist();
    toast(X('done'), {kind: 'ok'});
  });
  page('searchhist', '', {actions: all.length ? [clear] : []});
  if (!all.length) { state(null, {kind: 'empty', title: N('m_searchhist'), text: N('core_sh_none'), action: {label: N('nav_search'), href: '#/hub'}}); return; }
  const box = document.createElement('div');
  box.className = 'hlist';
  all.forEach((q) => {
    const row1 = document.createElement('div');
    row1.className = 'shrow';
    const goBtn = document.createElement('button');
    goBtn.type = 'button'; goBtn.className = 'hrow'; goBtn.dir = 'auto';
    goBtn.setAttribute('data-key', 'q:' + q);
    goBtn.innerHTML = icon('searchhist') + '<span class="htxt"><b>' + esc(q) + '</b></span>';
    goBtn.onclick = () => doSearch(q);
    const x = iconButton('iconbtn', 'close', N('core_sh_remove') + ': ' + q, () => {
      store.removeSearch(q);
      pageSearchHist();
      toast(N('core_sh_removed'), {action: {label: N('core_undo'), onClick: () => { store.addSearch(q); if (hereNow().key === 'searchhist') pageSearchHist(); }}});
    });
    row1.append(goBtn, x);
    box.append(row1);
  });
  view.append(box);
}
// about / version / update app / clear cache (replaces Kodi settings + System update, plan rows 1, 46, 48)
// 11.11.0: keep(name) -> true spares that cache (fullUpdate: the precache of the version that is taking over)
async function clearCaches(keep) {
  try { for (const k of await caches.keys()) if (k.indexOf('pv:') !== 0 && !(typeof keep === 'function' && keep(k))) await caches.delete(k); } catch (e) {}
  emit('clearcache', null);
}
let swAsked = false, swHold = false;
// 6.1: "Update everything" on Home - the build's System update, for the site and the apps: the app itself (when its
// shell offers BNNative.fullUpdate - the Android / iOS / Mac wrappers), the newest site files through the service
// worker, every cached list and picture dropped, then a fresh start. Settings, accounts and lists stay.
async function fullUpdate(say) {
  say(N('home_upd_run'));
  // 6.6: one progress display over the four parts; the percent counts finished parts (true numbers only)
  const pg = window.TNProgress ? window.TNProgress.open({title: N('home_upd'), steps: [1, 2, 3, 4].map((i) => N('prg_upd_' + i)), keepAcrossSteps: true}) : null;
  const part = (i) => { if (pg) { pg.step(i); pg.set(i, 4); } };
  part(0);
  try { if (window.BNNative && typeof window.BNNative.fullUpdate === 'function') window.BNNative.fullUpdate(); } catch (e) { /* the site part still runs */ }
  let latest = '', ctl = null, netDown = navigator.onLine === false;
  try { const r = await fetch('version.js?u=' + Date.now(), {cache: 'reload'}); latest = ((await r.text()).match(/WEB_VERSION = '([^']+)'/) || [])[1] || ''; } catch (e) { latest = ''; netDown = true; }
  part(1);
  try {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration().catch(() => null);
    if (reg) {
      await reg.update().catch(() => { netDown = true; });   // 11.11.0: sw.js not reached (offline; a TV on Wi-Fi without internet)
      // 6.2.1: wait for the new worker to finish its install (precache) before it is asked to take over; a fixed
      // 1.5 s reload ran under the old worker on a slow line
      let w = reg.installing || reg.waiting;
      if (w && w.state !== 'installed' && w.state !== 'activated') {
        const iw = w;
        await new Promise((ok) => {
          const to = setTimeout(ok, 15000);
          iw.addEventListener('statechange', () => { if (iw.state === 'installed' || iw.state === 'redundant' || iw.state === 'activated') { clearTimeout(to); ok(); } });
        });
      }
      w = reg.waiting;
      if (w) {
        swHold = true; swAsked = true;       // swSetup's controllerchange reload waits: this function reloads itself
        ctl = new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, {once: true}));
        try { w.postMessage({type: 'SKIP_WAITING'}); } catch (e) { /* the reload still brings the files */ }
      }
    }
  } catch (e) { /* no service worker: the cache drop and the reload do it */ }
  part(2);
  // 11.11.0: without a connection nothing is dropped or reloaded: the cache drop + reload wiped the offline copy and the
  // reload ended on the browser's "no internet" page (a worker older than 11.11.0 answers version.js?u= from its cache
  // offline, so navigator.onLine and reg.update() tell it too). A waiting new version (ctl) still takes over.
  if (netDown && !ctl) { say(N('core_offline')); if (pg) pg.fail(N('core_offline')); return false; }
  // 11.11.0: the new version's own cache (bn-web-<new>, filled by its install a moment ago) is kept: deleting it left the
  // new worker with an empty precache, so the app that had just been "updated everything" no longer opened offline
  await clearCaches(ctl ? (k) => k.indexOf('bn-web-') === 0 && k !== 'bn-web-' + WEB_VERSION : null);
  say(latest && latest !== WEB_VERSION ? N('home_upd_new', SC.verLabel(latest)) : N('home_upd_same', SC.verLabel(WEB_VERSION)));
  part(3);
  await Promise.race([ctl || Promise.resolve(), new Promise((ok) => setTimeout(ok, 4000))]);
  setTimeout(() => location.reload(), ctl ? 300 : 1500);
}
// 9.4.16: "what's new" on the update page: the running version open, the earlier ones behind a button, by series
// (web/data/changelog.json, newest first; a new release adds its line there - src/qa/web/t_changelog.js checks it)
async function changeLog(box) {
  let list;
  try { list = await (await fetch('data/changelog.json')).json(); } catch (e) { box.remove(); return; }
  if (!box.isConnected || !Array.isArray(list) || !list.length) return;
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; };
  const item = (r) => {
    const d = mk('div', 'clog'), h = mk('b', '', r.v), ul = mk('ul');
    d.tabIndex = 0;                                    // a remote scrolls the list by moving over it
    h.dir = 'ltr';
    (r[cfg.lang] || r.en).forEach((x) => { const li = mk('li', '', x); li.dir = 'auto'; ul.append(li); });
    d.append(h, mk('span', 'hint', r.d), ul);
    return d;
  };
  const at = Math.max(0, list.findIndex((r) => r.v === WEB_VERSION)), old = list.slice(at + 1), all = mk('div');
  all.hidden = true;
  const fold = (label, body, cls) => { const b = button(cls, label, () => { body.hidden = !body.hidden; b.setAttribute('aria-expanded', String(!body.hidden)); }); b.setAttribute('aria-expanded', 'false'); return b; };
  // 11.5.2 (owner's ask): every version has its own line, behind a button per series (11.5, 11.4 ...); the
  // running major's series sit straight under "earlier versions", older majors behind V10, V9 ... with their series inside
  const key = (r, n) => r.v.split('.').slice(0, n).join('.'), uniq = (a) => Array.from(new Set(a));
  const series = (rows, into) => {
    for (const m of uniq(rows.map((r) => key(r, 2)))) {
      const part = rows.filter((r) => key(r, 2) === m), g = mk('div', 'clogs');
      g.hidden = true;
      part.forEach((r) => g.append(item(r)));
      into.append(fold(m + ' (' + part.length + ')', g, 'btn ghost clogb'), g);
    }
  };
  const cur = key(list[at], 1);
  series(old.filter((r) => key(r, 1) === cur), all);
  for (const s of uniq(old.map((r) => key(r, 1))).filter((x) => x !== cur)) {
    const rows = old.filter((r) => key(r, 1) === s), g = mk('div', 'clogs');
    g.hidden = true;
    series(rows, g);
    all.append(fold('V' + s + ' (' + rows.length + ')', g, 'btn ghost clogb'), g);
  }
  box.append(mk('h2', '', N('core_news')), item(list[at]), fold(N('core_news_old', old.length), all, 'btn ghost'), all);
}
function pageAbout() {
  page('about');
  const swOn = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  view.insertAdjacentHTML('beforeend', `<div class="panel settings"><p>${esc(N('core_about_txt'))}</p>
    <div class="kv"><b>${esc(N('core_version', SC.verLabel(WEB_VERSION) + ' (' + WEB_VERSION + ')'))}</b><span>${esc(N('core_sw', N(swOn ? 'core_sw_on' : 'core_sw_off')))}</span></div>
    <div class="links" id="ab_acts"></div><span id="ab_done" class="hint" role="status"></span>
    <div class="links"><a class="btn ghost" href="${SITE}guide.html">${esc(N('core_guide'))}</a><a class="btn ghost" href="${SITE}privacy.html">${esc(N('core_privacy'))}</a></div></div>
    <p class="foot">${esc(N('core_legal', SC.verLabel(WEB_VERSION)))}</p>`);
  // 9.4.7: TMDB attribution (official logo + notice) on About too, from stats.js credits
  const abNews = document.createElement('div'); abNews.className = 'panel settings'; view.querySelector('.foot').before(abNews); changeLog(abNews);
  const abCred = document.createElement('div'); abCred.className = 'panel settings'; view.append(abCred);
  provider('stats').then((M) => { if (M && M.credits && abCred.isConnected) M.credits(abCred); }).catch(() => {});
  const say = (k) => { $('#ab_done').textContent = N(k); };
  const upd = button('btn', N('core_update'), async () => {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration().catch(() => null);
    if (!reg) { say('core_update_none'); return; }
    // 11.11.0: a check that could not reach the site (offline) said "This is the latest version"; it says so now
    let failed = false;
    await reg.update().catch(() => { failed = true; });
    const w = reg.installing || reg.waiting;        // 11.11.0: the newest one (an older waiting worker is replaced by it)
    if (!w) { say(failed || navigator.onLine === false ? 'core_offline' : 'core_update_none'); return; }
    say('core_update_got');
    swAsked = true;
    const ask = () => { try { w.postMessage({type: 'SKIP_WAITING'}); } catch (e) {} };
    if (w.state === 'installed') ask(); else w.addEventListener('statechange', () => { if (w.state === 'installed') ask(); });
    setTimeout(() => location.reload(), 4000);       // (an older worker that never answers: the reload still brings the new files)
  });
  upd.setAttribute('data-autofocus', '');
  $('#ab_acts').append(upd, button('btn ghost', N('core_clear_cache'), async () => { await clearCaches(); say('core_cleared'); setTimeout(() => location.reload(), 800); }));
}

// the one object every module uses (frozen: modules add to it only through the functions)
const hereNow = () => { const [, p = '', ...rest] = location.hash.split('/'); let a = rest.join('/'); try { a = decodeURIComponent(a); } catch (e) {} return {key: p, arg: a, rest}; };
// go(hash): while a sheet is open (or is just being closed) the sheet's history entry is taken away first, so the
// new page does not land on top of it
// 6.5.1: go(hash, {replace: true}) swaps the current entry (tabs, a redirect): no new history entry, no hashchange -
// the page is drawn from here.
function go(hash, o) {
  hash = String(hash || '');
  hash = hash.startsWith('#') ? hash : '#/' + hash;
  if (sheetPopPending) { pendingNav = hash; return; }
  if (sheetOpen && history.state && history.state.sheet) { pendingNav = hash; closeModal(); return; }
  if (o && o.replace) {
    if (hash === location.hash) return;                     // the tab that is already open
    try { history.replaceState({i: hIdx}, '', location.pathname + location.search + hash); } catch (e) { location.hash = hash; return; }
    lastHash = location.hash;
    pendingAfter = {restore: null, nav: false};
    route();
    return;
  }
  location.hash = hash;
}
// 5.1, weak connections - one tuning for every HLS stream of the site (live channels here and in iptv.js; the film
// player has the same values): start from what this device's line gave last time (1 Mbit/s when nothing is known,
// never the top level first), go up carefully and down quickly, hold a long buffer, ask again for a segment that did
// not arrive. hlsWatch keeps the measured speed and, after three waits within a minute, caps the picture one level
// lower for that stream - a lower picture that keeps playing is better than a sharp one that stops.
function hlsCfg(extra) {
  let last = 0;
  try { last = Number(get('net_bw', 0)) || 0; } catch (e) { /* nothing kept */ }
  // 6.7.5: a live start asks for the first segment while the playlist is still being read (startFragPrefetch); with a
  // saved line speed the first segment is not spent on a bandwidth test (testBandwidth off) - the saved figure is used
  return Object.assign({enableWorker: true, capLevelToPlayerSize: true, startLevel: -1, startFragPrefetch: true, testBandwidth: !last,
    abrEwmaDefaultEstimate: Math.max(300000, Math.min(last || 1000000, 8000000)), abrBandWidthFactor: 0.8, abrBandWidthUpFactor: 0.6,
    maxBufferLength: 60, maxMaxBufferLength: 180, backBufferLength: 30, maxBufferHole: 0.5, nudgeMaxRetry: 12,
    fragLoadingMaxRetry: 8, fragLoadingRetryDelay: 800, fragLoadingMaxRetryTimeout: 16000,
    manifestLoadingMaxRetry: 4, manifestLoadingRetryDelay: 800, levelLoadingMaxRetry: 6, levelLoadingRetryDelay: 800}, extra || {});
}
function hlsWatch(h, onLower) {
  const Hls = window.Hls;
  if (!h || !Hls) return;
  let n = 0, stalls = [];
  h.on(Hls.Events.FRAG_BUFFERED, () => { if (++n % 5) return; try { const b = Math.round(h.bandwidthEstimate || 0); if (b > 50000) put('net_bw', b); } catch (e) { /* not kept */ } });
  h.on(Hls.Events.ERROR, (ev, d) => {
    if (!d || d.fatal || d.details !== 'bufferStalledError') return;
    const now = Date.now();
    stalls = stalls.filter((x) => now - x < 60000); stalls.push(now);
    if (stalls.length < 3 || !h.levels || h.levels.length < 2 || !h.autoLevelEnabled) return;
    const cur = h.currentLevel >= 0 ? h.currentLevel : h.loadLevel;
    if (cur > 0) { h.autoLevelCapping = cur - 1; stalls = []; if (onLower) { try { onLower(); } catch (e) { /* the note is optional */ } } }
  });
}
// ---------------------------------------------------------------- 7.0.2: shared infrastructure (design_harmony 1A-1D)
// TN.net (netsched.js), TN.every (clock.js), TN.kv (store.js makeKv) and TN.settings.importAll. Each falls back to a
// plain pass-through when its file is missing (an old cached shell), so callers never need two paths.
const NET = (() => {
  const S = window.TNNetSched;
  const helperHost = () => { try { return new URL(String(cfg.helper || 'https://telenova-helper.hmi-analyzer.workers.dev')).host; } catch (e) { return ''; } };
  if (S && typeof S.make === 'function') { try { return S.make({helperHost}); } catch (e) { /* the fallback below */ } }
  const groups = {};
  const group = (n) => { if (!groups[n] || groups[n].signal.aborted) groups[n] = new AbortController(); return groups[n]; };
  return {
    fetch: (u, o) => fetch(u, Object.assign({}, (o && o.init) || {}, o && o.signal ? {signal: o.signal} : {})),
    run: (fn, o) => Promise.resolve().then(() => fn((o && o.signal) || null)),
    group, abort: (n) => { const g = groups[n]; delete groups[n]; if (g) g.abort(); },
    setPlaying() {}, firstPaint() {}, stats: () => ({fallback: true}), pump() {},
  };
})();
on('route', () => { try { NET.abort('route'); } catch (e) { /* nothing queued */ } });
let painted = false;
function firstPaint() { if (painted) return; painted = true; try { NET.firstPaint(); } catch (e) {} emit('firstpaint', null); }
const CLOCK = (() => {
  const C = window.TNClock;
  const playing = () => { try { const st = NET.stats(); return !!st.playing; } catch (e) { return false; } };
  const lowPower = () => IS_TV && !!cfg.low_power;
  if (C && typeof C.make === 'function') { try { return C.make({playing, lowPower}); } catch (e) { /* below */ } }
  return {every(fn, ms) { const h = setInterval(fn, ms); return () => clearInterval(h); }, count: () => 0};
})();
const KV = (() => {
  const St = window.Store;
  const kv = St && typeof St.makeKv === 'function' ? St.makeKv(localStorage) : null;
  if (kv) {
    // caches that may be dropped when the storage is full, cheapest first (design_harmony 1D)
    // 7.0.2 fix: the REAL keys - the legacy AI line cache (tn_aisubs:*), perf.js (bn_pl_perf), aiusage.js (ai_usage:*)
    [['tn_aisubs:*', 1, 'aicache'], ['bn_pl_perf', 2, 'perf'], ['ai_usage:*', 3, 'aiusage']]
      .forEach((x) => kv.def(x[0], {owner: x[2], evictPrio: x[1], raw: true}));
    kv.def('cfg', {owner: 'app', sync: true});
  }
  return kv;
})();
// 7.0.2 (fix 2): the only writer of a whole settings object (Transfer, backup "move"). It writes bn_cfg, brings the
// in-memory cfg to the same state (so the next setCfg cannot overwrite what was imported), applies and announces.
// mode 'merge' (default) keeps keys the import does not have; 'replace' drops them. Throws Error code 'QUOTA' when
// the storage is full (nothing in memory changes then). Returns the list of keys that changed.
function importAll(obj, mode) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('importAll: not an object');
  const base = mode === 'replace' ? {} : Object.assign({}, get('cfg', {}));
  const next = Object.assign(base, obj);
  const text = JSON.stringify(next);
  if (KV) KV.setRaw('bn_cfg', text);
  else { try { localStorage.setItem('bn_cfg', text); } catch (e) { const q = new Error('QUOTA'); q.code = 'QUOTA'; throw q; } }
  const changed = Object.keys(Object.assign({}, cfg, next)).filter((k) => JSON.stringify(cfg[k]) !== JSON.stringify(next[k]));
  if (mode === 'replace') Object.keys(cfg).forEach((k) => { if (!(k in next)) delete cfg[k]; });
  Object.assign(cfg, next);
  try { applyCfg(); } catch (e) { /* drawn again on the reload */ }
  emit('settings', '*');
  changed.forEach((k) => syncPoke('cfg', k));
  return changed;
}
const TN = Object.freeze({
  hlsCfg, hlsWatch, ensureHls, liveAi, liveAiCfg,
  progress: window.TNProgress || null,         // 6.6: the shared progress display (progress.js)
  version: WEB_VERSION,
  // registry
  registerPage, registerProvider, providers, provider, providerOn,
  modules: () => JSON.parse(JSON.stringify(MODULES)),   // V9.4: a copy of the module registry (System stats)
  setProviderOn(name, onOff) { const off = new Set(cfg.providers_off || []); if (onOff) off.delete(name); else off.add(name); cfg.providers_off = [...off]; put('cfg', cfg); emit('providers', null); },
  load: loadModule,
  addTitleAction(fn) { HOOKS.title.push(fn); },
  addHistoryHandler(fn) { HOOKS.history.push(fn); },
  on, emit,
  // texts
  i18n: I18N, t: N, lang: () => cfg.lang, rtl: () => cfg.lang === 'he', locale, fmtNum, fmtDate, fmtTime,
  // 11.8.1: the not-aired mark for the episode lists (catalog.js): the pure rules, the line and the Play toast
  // 11.14.1 (owner): such an episode / film has no Play any more (catalog.js episodeRow, sources.js title Play and
  // nextEpisode use unaired / episodes / season); the toast stays for any other caller
  air: Object.freeze({today: AIR.today, day: AIR.day, unaired: AIR.unaired, episodes: AIR.episodes, season: AIR.season, lastOf: AIR.lastOf, text: airText, toast: airToast}),
  // storage: per browser (bn_ prefix, JSON); the user's synced lists are in store
  get, put(k, v) {
    put(k, v);
    // v8: a theme pack written here (picker or a sync pull in this tab) is shown at once; it is a choice now, not the seed
    if (k === 'theme_pack') { drop('theme_pack_seeded'); try { if (self.TNTheme && TNTheme.sync) TNTheme.sync(); } catch (e) {} }
    syncPoke(k);
  }, drop(k) { drop(k); syncPoke(k); }, store, SyncDoc: SD, WebSync: WS,
  // settings: this browser's (cfg) and the account's synced ones (read only here)
  settings: Object.freeze({
    get: (k, d) => (k in cfg ? cfg[k] : d),
    set(k, v) { cfg[k] = v; put('cfg', cfg); applyCfg(); emit('settings', k); syncPoke('cfg', k); },
    synced: () => Object.assign({}, synced),
    importAll,
    // the helper Worker is built in: the project's own deployment (worker/) unless the viewer typed another address
    helper: () => httpsOnly(String(cfg.helper || 'https://telenova-helper.hmi-analyzer.workers.dev').replace(/\/+$/, '')),
  }),
  // HTML / UI helpers
  esc, $, button, card, section, page, chips, skeleton, empty, modal, closeModal, favButton, cssUrl, paint, httpsOnly, kodiOnly,
  view: () => view,
  remoteNav,                                   // 11.4.4: remote log (web/remotelog.js) records the remote-navigation state
  loadScript: loadAny,
  loadAi,
  // 7.0.2 shared infrastructure (design_harmony 1A, 1C, 1D)
  net: NET, every: (fn, ms, o) => CLOCK.every(fn, ms, o), kv: KV, painted: () => painted,
  // 7.0.2 harmony E: the one cue writer (subs.js S.out); null when subs.js is not loaded
  subsOut: (track) => (self.TNSubs && typeof self.TNSubs.out === 'function' ? self.TNSubs.out(track) : null),
  // 6.5.1: the app shells ask this before an automatic reload (network back on the bundled copy): true while a
  // Telegram sign-in / connect / sync runs or a Telegram stream is open. Never throws.
  busy() {
    try {
      const G = window.TG;
      if (G && G.state && /^(login|connecting)$/.test(G.state())) return true;
      if (G && G.busy && G.busy()) return true;
      const P = PROVIDERS.get('tgplay');
      return !!(P && P.stats && P.stats().streams > 0);
    } catch (e) { return false; }
  },
  // 5.0 interface: icons, rows, hero, states, toasts, confirmation, context menu, the player stage
  trailer: openTrailer,                         // 11.2: (youtubeKey, title) -> our player, ad-free first (trailer.js)
  pics: {fit: picFit, back: backFit, amb: ambMix, cap: picCap},   // 28/12: picture sizes and the artwork's colour (t_design_2812.js)
  icon, row, hero, state, toast, confirm: confirmBox, menu, attachMenu, tidyActs, playerHost, announce, copy: copyText, bdi: bdis,
  shell: () => shellName, input: () => inputMode, focus: (el) => focusEl(el), setTitle,
  // 11.15: the screen fit of this device (web/fit.js decide) and a fresh decision after a calibration change (fitcal.js)
  fit: () => fitRes, refit: () => { const was = shellName; applyCfg(); if (was !== shellName) emit('shell', shellName); return fitRes; }, fitName,
  // router
  go,
  route: () => route(true),
  here: hereNow,
  params: (arg) => Object.fromEntries(new URLSearchParams(arg || '')),
  link: (key, params) => '#/' + key + (params ? '/' + (typeof params === 'string' ? encodeURIComponent(params) : new URLSearchParams(params)) : ''),
  back: () => goBack(),
  // catalogue
  tmdb, fetchT, tmdbLang, tmdbImg, hasTmdbKey: () => !!tmdbKey(),
  openTitle, openArchive, openChannel, playRadio, stopRadio, radioId, radioMark, archive, channels, stations, doSearch,
  noteHistory, openHistory,
  // Telegram (tg.js is loaded on demand: TN.tg() -> window.TG)
  tg: () => loadTg(),
  clearCaches,
  // 29/12: the ☰ (channels) button of the app's official-player overlay (OfficialPlayer.java) hides the overlay and
  // calls this: before, nothing answered it, so the button only closed the overlay. Our list of live channels opens.
  officialList: () => go('#/live'),
});
self.TN = TN;

// ---------------------------------------------------------------- shell
// The layout shell is chosen here and written to <html data-shell>: the device setting when it names one, else 'tv'
// for a TV browser, else by the window width (phone < 600 <= tablet < 1024 <= desktop). CSS is keyed on it.
function applyCfg() {
  if (cfg.theme === 'auto') HTML.removeAttribute('data-theme');
  else HTML.setAttribute('data-theme', cfg.theme);
  I18N.setLang(cfg.lang);
  HTML.lang = cfg.lang;
  HTML.dir = cfg.lang === 'he' ? 'rtl' : 'ltr';
  // device profile (plan row 49): 'auto' goes back to what the browser says; never synced (Kodi 4.2.3 rule)
  // 11.15: cfg.device is a preset of web/fit.js ('auto', 'iphone', 'km6', 'carbox' ...; the old 'tv' / 'phone' /
  // 'desktop' still work); the fit decides the shell, the scale, the safe area and the device's defaults at once
  const dev = cfg.device && cfg.device !== 'auto' ? String(cfg.device) : 'auto';
  let natDev = null; try { natDev = window.TeleNovaNative && window.TeleNovaNative.device || null; } catch (e) { natDev = null; }
  // 22/12: the Android app on an old WebView: its script arrives after this first layout; the app's Java bridge already
  // knows the device (a TV box drew the tablet layout before)
  if (!natDev) try { const j = window.TNAndroidJ && TNAndroidJ.device && TNAndroidJ.device(); if (j) natDev = JSON.parse(j); } catch (e) { natDev = null; }
  const legacyDev = ['tv', 'phone', 'desktop'].includes(dev) ? dev : 'auto';
  const legacyShell = SC.pickShell(legacyDev, IS_TV, window.innerWidth || HTML.clientWidth, natDev);
  const F = window.TNFit;
  let facts = null;
  fitRes = null;
  if (F) {
    try {
      facts = F.facts({isTv: IS_TV, nat: natDev});
      fitRes = F.decide(facts, dev, {zoom: zoomWorks() || legacyShell === 'tv' ? zoomOf(cfg.zoom || 100) : 100, cal: F.readCal(), v10: !!V10, legacyShell});
      if (!zoomWorks() && fitRes.shell !== 'tv') { fitRes.zoom = 1; fitRes.scale = 1; }
    } catch (e) { fitRes = null; }
  }
  shellName = fitRes ? fitRes.shell : legacyShell;
  HTML.setAttribute('data-shell', shellName);
  if (fitRes) { try { F.apply(fitRes, facts); } catch (e) { /* the old layout stays */ } }
  applyZoom();                                     // (the scale needs the shell that was just chosen)
  // (html.phone / html.desktop: a device type chosen by hand, as before 11.15 - player.js reads html.phone)
  const chosenKind = fitRes && fitRes.choice !== 'auto' ? fitRes.kind : '';
  for (const c of ['phone', 'desktop']) HTML.classList.toggle(c, legacyDev === c || chosenKind === c);
  HTML.classList.toggle('tv', shellName === 'tv');
  // the lite look: this device's own choice, else the preset's (a 2 GB box, a car unit), else data saver, else auto
  // (23/12: the Google TV Streamer / KM6 presets answer 'off' = full depth, or 'on' on 2 GB / data saver: fit.js liteOf)
  let lp = litePref();
  if (lp === 'auto' && /[?&]lite=1(?:&|$)/.test(location.search)) lp = 'on';
  if (lp === 'auto' && fitRes && fitRes.lite !== 'auto') lp = fitRes.lite;
  if (lp === 'auto' && facts && facts.saveData) lp = 'on';
  HTML.classList.toggle('lite', SC.wantLite(lp, shellName, navigator.deviceMemory, location.search));
  let light = cfg.theme === 'light';
  try { if (cfg.theme === 'auto') light = matchMedia('(prefers-color-scheme: light)').matches; } catch (e) {}
  // 6.5: index.html has one theme-color per colour scheme; a chosen theme overrides both
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    const own = /light/.test(meta.getAttribute('media') || '') ? '#f4f5f8' : '#0b0d12';
    meta.setAttribute('content', cfg.theme === 'auto' ? own : light ? '#f4f5f8' : '#0b0d12');
  }
  // v8: a theme pack owns the browser chrome colour (theme.js apply sets it from the pack's --bg)
  try { if (self.TNTheme && TNTheme.current() !== 'classic') TNTheme.apply(TNTheme.current(), {instant: true}); } catch (e) {}
  applyUnaired();                                  // 11.8.1: the not-aired dimming (start, a change here, a synced change)
}
const navLabel =(k) => (k === '' ? N('nav_home') : k === 'hub' ? N('nav_search') : k === 'menu' ? N('nav_more') : k === 'mine' ? N('nav_mine') : N('m_' + k));
function drawMe() {
  const me = store.live().find((u) => u.id === store.current()), name = me ? userName(me) : '';
  const av = $('#avatar'), dot = $('#medot');
  if (av) { if (initial(name)) av.textContent = initial(name); else av.innerHTML = icon('user'); }
  // 7.1: a lock badge on the avatar when the active profile has a PIN
  try { if (av) av.classList.toggle('ulocked', !!(me && store.hasPin && store.hasPin(me.id))); } catch (e) {}
  $('#me').setAttribute('aria-label', N('m_users') + (name ? ': ' + name : ''));
  $('#me').title = name;
  let st = '';
  try { if (window.TG && window.TG.ready) st = window.TG.state(); } catch (e) {}
  if (dot) { dot.hidden = !st || st === 'off'; dot.className = 'dot' + (st === 'on' ? ' on' : st === 'connecting' || st === 'login' ? ' busy' : st ? ' err' : ''); }
}
function shell() {
  HTML.lang = cfg.lang;
  HTML.dir = cfg.lang === 'he' ? 'rtl' : 'ltr';
  qEl.placeholder = t('search');
  qEl.setAttribute('aria-label', N('nav_search'));
  $('#skip').textContent = N('core_skip');
  const rail = $('#rail'), tabs = $('#tabs');
  rail.setAttribute('aria-label', N('nav_main'));
  tabs.setAttribute('aria-label', N('nav_main'));
  let seps = 0;
  rail.innerHTML = '<a class="rail-brand" href="#/" tabindex="-1" aria-hidden="true"><img src="icon.png" alt="" width="32" height="32"><span>BN Stream</span></a>' +
    RAIL_ITEMS.map((it) => (it ? `<a class="rail-i" href="#/${it[0]}" data-p="${it[0]}" title="${esc(navLabel(it[0]))}">${icon(it[1])}<span>${esc(navLabel(it[0]))}</span></a>`
      : seps++ ? '<i class="rail-sp"></i>' : '<i class="rail-sep"></i>')).join('') +
    `<a class="rail-i rail-me" href="#/users" data-p="users" title="${esc(N('m_users'))}">${icon('user')}<span>${esc(N('m_users'))}</span></a>`;
  // (V10: the phone bar has six cells; "Live TV" is shortened there)
  tabs.innerHTML = TAB_ITEMS.map((it) => `<a class="tab" href="#/${it[0]}" data-p="${it[0]}">${icon(it[1])}<span>${esc(V10 && it[0] === 'live' ? V10.text(cfg.lang, 'live_short') : navLabel(it[0]))}</span></a>`).join('');
  const hb = $('#hback');
  hb.innerHTML = icon('back'); hb.setAttribute('aria-label', N('core_back'));
  const so = $('#sopen'), sc = $('#sclose');
  so.innerHTML = icon('search'); so.setAttribute('aria-label', N('nav_search'));
  sc.innerHTML = icon('close'); sc.setAttribute('aria-label', N('core_close'));
  $('#brand').setAttribute('aria-label', N('nav_home'));
  closeBtn.setAttribute('aria-label', N('core_close'));
  $('#netbar').innerHTML = icon('offline') + '<span>' + esc(N('core_offline')) + '</span>';
  drawMe();
  const h = hereNow();
  markNav(h.key, h.arg);
}
function markNav(p, a) {
  const mark = (sel, items) => {
    let own = V10 ? V10.owner(p, a, SC) : SC.navOwner(p, a, items);
    // 11.6.0: a side-menu entry the phone bar does not have (Favourites) lights More there, where the page is listed
    if (V10 && own && !items.some((it) => it && it[0] === own)) own = 'menu';
    document.querySelectorAll(sel).forEach((el) => {
      const onIt = el.getAttribute('data-p') === own && !(sel === '#rail .rail-i' && el.classList.contains('rail-me') && own !== 'users');
      el.classList.toggle('on', onIt);
      if (onIt) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
  };
  mark('#rail .rail-i', RAIL_ITEMS.filter(Boolean).concat([['users', 'user']]));
  mark('#tabs .tab', TAB_ITEMS);
}

// ---------------------------------------------------------------- router
// Every history entry of this visit carries an index (history.state.i). Leaving a page stores its scroll position and
// the focused item under that index; coming back with Back / Forward restores both once the page is drawn again
// (Design Rule 25). A new page starts at the top, with the focus on its first item when the last input was a key
// or the shell is TV - never on the back link, never on a skeleton.
const hSaved = {};
let lastHash = location.hash, pendingAfter = null;
try { history.scrollRestoration = 'manual'; } catch (e) {}
{
  const st = history.state;
  if (st && typeof st.i === 'number') { hIdx = st.i; if (st.sheet) { try { history.replaceState({i: hIdx}, ''); } catch (e) {} } }
  else { try { history.replaceState({i: 0}, ''); } catch (e) {} }
}
function findKey(key) {
  if (!key) return null;
  for (const el of view.querySelectorAll('[data-key]')) if (el.getAttribute('data-key') === key) return shown(el) ? el : null;
  return null;
}
function saveEntry() {
  const a = document.activeElement, inView = !!a && view.contains(a);
  hSaved[hIdx] = {hash: lastHash, y: window.scrollY || 0, key: inView ? a.getAttribute('data-key') || '' : '',
                  idx: inView ? Array.from(view.querySelectorAll(FOCUSABLE)).indexOf(a) : -1};
}
// fn() is tried now and after each change of the view, until it says true, the page changes, the viewer acts, or
// `ms` passed (then one last try with `last` = true)
function tryUntil(fn, ms) {
  const seq = routeSeq;
  if (fn(false)) return;
  let timer = null, stop = null;
  const end = () => { if (mo) mo.disconnect(); clearTimeout(timer); clearTimeout(stop); document.removeEventListener('keydown', cancel, true); document.removeEventListener('pointerdown', cancel, true); document.removeEventListener('wheel', cancel, true); document.removeEventListener('touchmove', cancel, true); };
  const cancel = () => end();
  const run = (last) => { if (seq !== routeSeq) return end(); if (fn(last) || last) end(); };
  const mo = 'MutationObserver' in window ? new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(() => run(false), 80); }) : null;
  if (mo) mo.observe(view, {childList: true, subtree: true});
  stop = setTimeout(() => run(true), ms);
  document.addEventListener('keydown', cancel, true);
  document.addEventListener('pointerdown', cancel, true);
  document.addEventListener('wheel', cancel, {capture: true, passive: true});
  document.addEventListener('touchmove', cancel, {capture: true, passive: true});
}
let navFocus = null, guardEl = null, lastSpot = null;  // what had the focus when the page changed; a stand-in of ours; the last place
function firstTarget(strict) {
  const auto = view.querySelector('[data-autofocus]');
  if (auto && shown(auto)) return auto;
  if (isTvShell()) {                                   // content before a search line above it
    const f = view.querySelector('form.ais-form,form.cat-form'), c = f && Array.from(view.querySelectorAll('.card:not(.skel),a.tile')).find(shown);
    if (c && (f.compareDocumentPosition(c) & 4)) return c;
    if (f && !c && strict && view.querySelector('.card.skel')) return null;
  }
  for (const el of view.querySelectorAll(FOCUSABLE)) {
    if (el.tabIndex < 0 || el.closest('.pagehead') || el.closest('.skel') || el.classList.contains('more') || el.closest('.vtabs')) continue;
    // V10 U3 (defects D2 / D9): the first focus of a page is never a text field - on a TV it opened the keyboard by itself
    if (V10 && /^(INPUT|TEXTAREA)$/.test(el.tagName) && !/^(button|checkbox|radio|range|submit|reset|color|file)$/.test(el.type || '')) continue;
    if (shown(el)) return el;
  }
  return null;
}
function afterRender() {
  firstPaint();
  const info = pendingAfter;
  pendingAfter = null;
  if (!info) return;
  const s = info.restore;
  if (s) {
    tryUntil((last) => {
      const el = s.key ? findKey(s.key) : null, tall = HTML.scrollHeight >= s.y + window.innerHeight * 0.6 || s.y < 40;
      if (!last && ((s.key && !el) || !tall || view.querySelector('.skelgrid'))) return false;
      window.scrollTo(0, s.y);
      const target = el || (s.idx >= 0 && !s.key ? Array.from(view.querySelectorAll(FOCUSABLE))[s.idx] : null);
      if (target && shown(target) && (inputMode === 'key' || isTvShell())) focusEl(target, true);
      return true;
    }, 5000);
  } else if (inputMode === 'key' || isTvShell()) {
    tryUntil((last) => {
      const a = document.activeElement;
      // the viewer is somewhere else by now (the side menu, a dialog): the page that arrives does not pull the focus away
      if (a && a !== document.body && a !== navFocus && a !== guardEl && a !== view && !a.classList.contains('skip') && !view.contains(a) && shown(a)) return true;
      if (!last && view.querySelector('.skelgrid')) return false;
      if (a && a !== document.body && a !== guardEl && a !== view && view.contains(a)) return true;       // the page already put the focus somewhere
      const el = firstTarget(!last);
      if (!el) {
        if (!last) return false;
        // AUDIT S1#2: an empty page never leaves the focus on <body> - the page heading takes it
        const h = view.querySelector('h1') || view;
        if (h !== view && !h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
        focusEl(h, true);
        return true;
      }
      focusEl(el);
      return true;
    }, isTvShell() ? 15000 : 4000);
  } else if (info.nav) { try { view.focus({preventScroll: true}); } catch (e) {} }
}
// 7.1: a phone camera opened '#xfer=<sid>.<k>' (the receiver's QR): transfer.js takes the fragment out and opens the sender
function takeXfer() {
  const h = location.hash;
  if (!/^#xfer=/.test(h)) return false;
  try { history.replaceState({i: hIdx}, '', location.pathname + location.search + '#/'); } catch (e) { /* kept below */ }
  loadModule('transfer').then(() => { if (window.TNTransfer) window.TNTransfer.takeHash(h); }, () => toast(X('tg_offline') || 'offline', {kind: 'err'}));
  return true;
}
function route(keep) {
  if (takePair() || takeSetup() || takeXfer()) return route();
  if (keep !== true) { closeModal(); closePop(); closeSearchLayer(); navFocus = document.activeElement; guardEl = null; }
  const here = hereNow(), p = here.key, a = here.arg;
  markNav(p, a);
  if (p !== 'search') qEl.value = '';
  const seq = ++routeSeq;
  const ctx = {key: p, arg: a, rest: here.rest.slice(), view, keep: keep === true, current: () => seq === routeSeq};
  $('#top').classList.toggle('sub', !!p);
  const hb = $('#hback');
  hb.hidden = !p;
  hb.setAttribute('href', backHash(p, a));
  homeHero = null;
  HTML.classList.remove('hdr-hide');
  const pg = p ? PAGES[p] : {render: pageHome};
  let done = null, real = true;
  if (!pg) {
    page('', N('core_notfound'));
    state(null, {kind: 'empty', title: N('core_notfound'), text: N('core_notfound_txt'), action: {label: N('nav_home'), href: '#/'}});
  } else if (pg.stub && MODULE_OF[p]) {       // its module draws this page: load it, then draw (the registration re-routes)
    real = false;
    page('', pageName(p));
    skeleton(6, SKEL_OF[p]);
    loadModule(MODULE_OF[p]).then(() => {
      if (seq !== routeSeq) return;
      // 7.0.3 R: the module loaded but never registered the page (it threw): the error card, not "Coming soon"
      if (PAGES[p].stub) { delete modState[MODULE_OF[p]]; failPage(p, Object.assign(new Error('module'), {code: 'module'})); afterRender(); } else rerouteSoon(p);
    }, (e) => { if (seq === routeSeq) { failPage(p, e); afterRender(); } });
  } else {
    // 7.0.3 R: TNSafe.boundary - a throw, a rejection or 25 s of skeleton only gives the error card (once)
    const render = self.TNSafe && TNSafe.boundary ? TNSafe.boundary(pg.render, {
      name: p, timeout: 45000,   // above Telegram's 30 s resume (tg.js T_RESUME), so a slow first await is not an error
      empty: () => !view.querySelector('.state') && !view.querySelector(':scope > :not(.pagehead):not(.skelgrid)'),
      onFail: (v, e) => { if (seq === routeSeq) failPage(p, e); }
    }) : null;
    try {
      const r = render ? render(a, ctx) : pg.render(a, ctx);
      if (r && r.then) done = render ? r.then(null, () => {}) : r.then(null, (e) => { if (seq === routeSeq) failPage(p, e); });
    } catch (e) { failPage(p, e); }
  }
  if (keep !== true && !(pendingAfter && pendingAfter.restore)) window.scrollTo(0, 0);
  const bh = view.querySelector('.backbtn');
  if (bh && hb.getAttribute('href') !== bh.getAttribute('href')) hb.setAttribute('href', bh.getAttribute('href'));
  emit('route', ctx);
  if (real) Promise.resolve(done).then(() => { if (seq === routeSeq) afterRender(); });
}
function onHash() {
  const st = history.state;
  if (undoing || (location.hash === lastHash && st && st.i === hIdx)) return;      // V10 INPUT: a Back that only closed a layer (popstate below)
  saveEntry();
  let restore = null;
  if (st && typeof st.i === 'number') {       // Back / Forward to an entry of this visit
    if (st.sheet && !sheetOpen) { try { history.back(); } catch (e) {} }      // an entry a sheet left behind: step over it
    hIdx = st.i;
    const s = hSaved[hIdx];
    if (s && s.hash === location.hash) restore = s;
  } else {                                    // a new entry
    hIdx += 1;
    try { history.replaceState({i: hIdx}, ''); } catch (e) {}
  }
  lastHash = location.hash;
  pendingAfter = {restore, nav: true};
  route();
}
window.addEventListener('hashchange', onHash);
// ---- V10 INPUT: one Back order for the key, the history (browser button, gesture) and the Android app:
// the PIN pad (TNLayers), a menu / confirmation, our keyboard, the player / help / sheet (each has a history entry),
// the search-type menu, the suggestions, then the page. The layers without a history entry are closed here; a history
// Back that closed one of them is taken back (go(1)), so the page and the sheet under it stay.
const extraLayers = window.TNLayers = [];             // functions that close their layer; the newest is last
const OVER = '.pl-root,.tnh';
function closeLayer() {
  if (oskEl() && BN_OSK.back()) return true;
  if (extraLayers.length) { extraLayers[extraLayers.length - 1](); return true; }
  if (popOpen) { closePop(false); return true; }
  if (window.BN_OSK && BN_OSK.back && BN_OSK.back()) return true;
  if (sheetOpen || document.querySelector(OVER)) return false;
  const m = Array.from(document.querySelectorAll('.ais-mbtn[aria-expanded="true"]')).find(shown);
  if (m) { m.click(); focusEl(m, true); return true; }
  if (HTML.classList.contains('searching') || !sug.hidden) { closeSearchLayer(); return true; }
  return false;
}
let undoing = 0;
window.addEventListener('popstate', (e) => {
  const st = e.state;
  const known = !!st && typeof st.i === 'number';             // an entry already visited; a new #address has no state yet: never a Back
  if (undoing && !known) { clearTimeout(undoing); undoing = 0; }
  if (undoing) { clearTimeout(undoing); undoing = 0; e.stopImmediatePropagation(); return; }      // back where we were
  const own = sheetPopPending || Date.now() - (window.TNOwnBack || 0) < 400;       // the app's own history.back()
  if (!own && known && st.i <= hIdx && closeLayer()) {
    e.stopImmediatePropagation();
    undoing = setTimeout(() => { undoing = 0; }, 1500);
    try { history.go(1); } catch (er) { /* the layer is closed either way */ }
    return;
  }
  sheetPopPending = false;
  if (!own) closePop(false);
  if (sheetOpen && !(st && st.sheet)) closeModal(true);       // Back (gesture, button, remote) closed the sheet
  if (pendingNav && !(st && st.sheet)) { const h = pendingNav; pendingNav = ''; setTimeout(() => { location.hash = h; }, 0); }
});
// the Android app's Back (MainActivity.goBack): the same path as a remote's Back key. false = Home with nothing open:
// the app offers to leave
window.TNBack = () => {
  appBack = true;
  try {
    const e = new KeyboardEvent('keydown', {key: 'GoBack', bubbles: true, cancelable: true});
    (document.activeElement || document.body).dispatchEvent(e);
    return e.defaultPrevented;
  } finally { appBack = false; }
};
// "Back": inside the app's own history when there is one, else up to the page's parent
function goBack() {
  const here = hereNow();
  window.TNOwnBack = Date.now();
  if (hIdx > 0) history.back(); else if (here.key) go(backHash(here.key, here.arg));
}
// the back links (page head, phone title bar): when the previous entry IS the link's target, go back in the history,
// so that page returns with its scroll position and focus; else follow the link
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const a = e.target.closest ? e.target.closest('a.backbtn,a.hback') : null;
  if (!a) return;
  const prev = hSaved[hIdx - 1];
  if (hIdx > 0 && prev && prev.hash === a.getAttribute('href')) { e.preventDefault(); window.TNOwnBack = Date.now(); history.back(); }
});
// 11.7.0: "Skip to content" (the first Tab stop) moves the focus into the page. As a plain link to #view it changed the
// address, and the router read "#view" as Home: the viewer was taken from any page to Home, with a new history entry
$('#skip').addEventListener('click', (e) => {
  e.preventDefault();
  const t = firstTarget() || view;
  if (!focusEl(t)) focusEl(view, true);
});

// ---------------------------------------------------------------- the view decorator
// Modules build their lists with TN.card / TN.section or by hand. For what they add to the view or to a sheet, this
// observer marks each grid / row with the shape of its cards (data-shape: the grid then uses that shape's column
// width - channel and radio cards no longer sit in poster columns) and gives hand-made cards a data-key for focus
// restore. It wraps nothing and moves nothing, so previousElementSibling / querySelector contracts hold.
const shapeOf = (c) => (c.classList.contains('land') ? 'land' : c.classList.contains('wide') || c.classList.contains('live') || c.classList.contains('tg') ? 'wide'
  : c.classList.contains('square') || c.classList.contains('radio') ? 'square' : '');
function decorate(node) {
  if (node.nodeType !== 1) return;
  const cards = node.classList.contains('card') ? [node] : node.querySelector ? node.querySelectorAll('.card') : [];
  let lastBox = null;
  for (const c of cards) {
    if (!c.hasAttribute('data-key') && !c.classList.contains('skel')) { const tt = c.querySelector('.t'); c.setAttribute('data-key', hashKey((tt ? tt.textContent : c.textContent) || '')); }
    const box = c.closest('.grid,.row');
    if (!box || box === lastBox) continue;
    lastBox = box;
    if (!box.hasAttribute('data-shape')) { const s = shapeOf(c); if (s) box.setAttribute('data-shape', s); else box.setAttribute('data-shape', 'poster'); }
    if (box.classList.contains('grid') && box.children.length > 60) box.classList.add('big');
  }
}
if ('MutationObserver' in window) {
  const mo = new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) decorate(n); guardSoon(); });
  mo.observe(view, {childList: true, subtree: true});
  mo.observe(sheetEl, {childList: true, subtree: true});
}

// ---------------------------------------------------------------- focus, arrows, remote
// The arrows move the focus by groups, not over the whole document: a group is the rail, the header, the tab bar, a
// row, a grid, a chips line, a list, an actions / links block, a form. Inside a row: the neighbour. Inside a grid:
// by column. Between groups: the nearest group in that direction, landing on the item that group had last (else the
// one under / beside the current item). Only the two groups' rectangles are read per key press.
// A module that wants a key for itself listens on its own element (or in the capture phase) and calls
// preventDefault(): the handler below then leaves the event alone.
const GROUP_SEL = '.row,.grid,.chips,.hlist,.menu,.tglist,.actions,.links,.seg,.rail,.tabs,.top,.pagehead,.sug,.popmenu,.dialog,.toasts,.radiobar,.setlist,.ulist,.banner,.pl-controls,.pl-row,.pl-panel,.pl_bar,.pl_menu,form';
const grpLast = new WeakMap();
let lastContent = null;
// V10 INPUT: on a television something always has the focus. When the focused item is redrawn away (or the app comes
// back from another screen) the same item by its key, its place in the page, or the first item takes it; while a page
// still loads its Back link stands in.
var guardT = 0;                                        // (var: a toast may ask before this line has run)
function guardSoon() { if (keyNav() && !guardT) guardT = setTimeout(() => { guardT = 0; guard(); }, 250); }
function guard() {
  const a = document.activeElement;
  if (!keyNav() || document.hidden || extraLayers.length || document.querySelector(OVER)) return;
  if (a && a !== document.body && a !== HTML && !a.classList.contains('skip') && a !== view) return;
  const root = popOpen ? popEl : sheetOpen ? sheetEl : view;
  const s = lastSpot && lastSpot.root === root && (root !== view || lastSpot.seq === routeSeq) ? lastSpot : null;
  if (s) {
    if (shown(s.el) && focusEl(s.el, true)) return;
    const same = s.key && Array.from(root.querySelectorAll('[data-key]')).find((x) => x.getAttribute('data-key') === s.key && shown(x));
    if (same && focusEl(same)) return;
    const list = Array.from(root.querySelectorAll(FOCUSABLE)), ok = (x) => x && x.tabIndex >= 0 && !x.closest('.skel') && shown(x);
    for (let d = 0, i = Math.min(s.idx, list.length - 1); d < list.length; d++) { const x = ok(list[i - d]) ? list[i - d] : ok(list[i + d]) ? list[i + d] : null; if (x && focusEl(x)) return; }
  }
  if (root !== view) { if (root === sheetEl) focusSheet(); return; }
  const first = view.querySelector('.skelgrid') ? null : firstTarget(true);
  if (first && focusEl(first)) return;
  const b = view.querySelector('.pagehead .backbtn');
  guardEl = shown(b) ? b : $('#rail [aria-current="page"]') || $('#rail .rail-i');
  if (guardEl) focusEl(guardEl, true);
}
window.addEventListener('focus', guardSoon);
document.addEventListener('visibilitychange', guardSoon);
document.addEventListener('focusin', (e) => {
  const el = e.target;
  if (!el || !el.closest) return;
  if (keyNav()) {                       // 22/12: any remote use (a box seen as a tablet too), as guard() is: the place survives a redraw
    const r = popEl.contains(el) ? popEl : sheetEl.contains(el) ? sheetEl : view.contains(el) ? view : null;
    if (el.classList.contains('skip')) guardSoon();
    else if (r && el !== view && el !== guardEl) lastSpot = {el, root: r, seq: routeSeq, key: el.getAttribute('data-key') || '', idx: Array.prototype.indexOf.call(r.querySelectorAll(FOCUSABLE), el)};
  }
  const g = el.closest(GROUP_SEL);
  if (g) grpLast.set(g, el);
  if (g && g.classList.contains('row') && !g.classList.contains('open') && Array.prototype.indexOf.call(g.children, el) > 1) g.classList.add('open');
  if (view.contains(el)) lastContent = el;
  HTML.classList.toggle('rail-open', isTvShell() && !!el.closest('#rail'));
});
// V10 U5: a row on a light device draws its first ten cards; the rest (off the screen) wait until the viewer goes along
// the row (style.css .row:not(.open)). They are in the page all the time: focus, Back and search by key find them
for (const ev of ['scroll', 'pointerover', 'touchstart']) document.addEventListener(ev, (e) => { const r = e.target && e.target.closest ? e.target.closest('.row:not(.open)') : null; if (r) r.classList.add('open'); }, {capture: true, passive: true});
const oskEl = () => { const a = document.activeElement; return a && a.closest ? a.closest('.osk') : null; };
const scopeEl = () => (popOpen ? popEl : oskEl() || (sheetOpen ? modalEl : document.body));
function move(dir) {
  const scope = scopeEl(), cur = document.activeElement, rtl = cfg.lang === 'he';
  if (scope === document.body && toastMove(dir)) return true;
  const can = (el) => el.tabIndex >= 0 && !el.classList.contains('skip') && shown(el);
  const raw = (box) => Array.from(box.querySelectorAll(FOCUSABLE));
  if (!cur || cur === document.body || !scope.contains(cur) || !cur.matches(FOCUSABLE) || !can(cur)) {
    const first = (scope === document.body ? firstTarget() : null) || raw(scope).find(can);
    return first ? focusEl(first) : false;
  }
  // the focus is on a block of text that holds controls (a help article): Down reads on, and stops at each control on the screen
  if (!cur.matches('a,button,input,select,textarea,summary') && (dir === 'down' || dir === 'up')) {
    const inner = raw(cur).filter(can), H = window.innerHeight;
    if (inner.length) {
      const box = document.scrollingElement || HTML, y = box.scrollTop, r = cur.getBoundingClientRect();
      const on = dir === 'down' ? inner.find((el) => { const q = el.getBoundingClientRect(); return q.top >= 0 && q.bottom <= H; }) : null;
      if (on && focusEl(on)) return true;
      if (dir === 'down' ? r.bottom > H : r.top < 0) { box.scrollTop = y + (dir === 'down' ? 0.6 : -0.6) * H; if (box.scrollTop !== y) return true; }
    }
  }
  const groupOf = (el) => { const g = el.closest(GROUP_SEL); return g && scope.contains(g) && g !== scope ? g : null; };
  // the TV's Home banner stays on the screen while the rows scroll under it (cinema.css, sticky): for the arrows it is
  // where it belongs, above the first row - or Up from any row would jump to its buttons over all the rows between
  const ban = isTvShell() ? view.querySelector('.cine-hero.hero-home') : null, stuck = ban ? ban.getBoundingClientRect().top - ban.parentNode.getBoundingClientRect().top : 0;
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return stuck > 2 && ban.contains(el) && (r.width || r.height) ? {left: r.left, right: r.right, top: r.top - stuck, bottom: r.bottom - stuck, width: r.width, height: r.height} : r; };
  const g = groupOf(cur), cr = rectOf(cur);
  const horiz = dir === 'left' || dir === 'right';
  // a control drawn over another one (the actions button on a user card, show / hide in a key field): Left / Right switch
  if (horiz) {
    const pair = cur.closest('.ucard,.secret'), mid = (r) => (r.left + r.right) / 2;
    const to = pair && scope.contains(pair) ? raw(pair).find((el) => el !== cur && can(el) && (dir === 'left' ? mid(el.getBoundingClientRect()) < mid(cr) - 4 : mid(el.getBoundingClientRect()) > mid(cr) + 4)) : null;
    if (to && focusEl(to)) return true;
  }
  // 1. inside the current group (only its own items are measured)
  if (g) {
    const items = raw(g).filter((el) => groupOf(el) === g && can(el)), i = items.indexOf(cur);
    let target = null;
    if (g.classList.contains('row')) {
      if (horiz) { const j = i + ((dir === 'left') === rtl ? 1 : -1); if (j >= 0 && j < items.length) target = items[j]; else if ((dir === 'left') === rtl) return true; }   // the end of a row: no wrap, nothing happens
    } else if ((g.classList.contains('grid') || g.classList.contains('menu') || g.classList.contains('tglist')) && items.length === g.children.length && items.length > 1) {
      // offsetTop, not the drawn rectangle: the focused card is drawn larger (transform), so its top edge is a few px higher than
      // its neighbours' - the first row then counted as 1-3 columns: Down went sideways and Left / Right did nothing there
      // (of the grid's own child: a card may sit in a wrapper)
      const topOf = (el) => { while (el.parentElement && el.parentElement !== g) el = el.parentElement; return el.offsetTop; };
      const top0 = topOf(items[0]);
      let cols = 1;
      while (cols < items.length && Math.abs(topOf(items[cols]) - top0) < 4) cols++;
      const j = SC.gridStep(i, items.length, cols, dir, rtl);
      if (j >= 0) target = items[j];
    } else {
      const lo = Math.max(0, i - 80), part = items.slice(lo, i + 81);
      const rs = part.map((el) => (el === cur ? null : el.getBoundingClientRect()));
      for (let k = SC.pickDir(cr, rs, dir); k >= 0; k = SC.pickDir(cr, rs, dir)) { if (focusEl(part[k])) return true; rs[k] = null; }
    }
    if (target && focusEl(target)) return true;
    // the rail is a column and the tab bar a line: at their ends nothing happens (the focus does not jump into the page)
    if ((g.id === 'rail' && !horiz) || (g.id === 'tabs' && horiz)) return true;
  }
  // 2. leaving the rail towards the content: back to the item that had the focus there
  if (g && g.id === 'rail' && horiz && (dir === 'right') !== rtl && shown(lastContent) && scope === document.body && focusEl(lastContent)) return true;
  // 23/12: a floating control outside the page and every group (the Android app's round Files button in a corner, drawn
  // over the list): nothing lies wholly beyond its edges, so the arrows found nothing and the focus stayed on it, or Up jumped to the
  // top of the screen (seen in a streamer's remote log). Any arrow but Down (the end of the page) goes back to the page item it came from
  if (!g && dir !== 'down' && scope === document.body && !view.contains(cur) && lastContent && lastContent !== cur && shown(lastContent) && focusEl(lastContent)) return true;
  // 3. another group (one rectangle each), or a control that belongs to no group. Up / Down never leave the content for
  // the side menu or the tab bar. Whether an item can take the focus is asked only for what was picked.
  const bars = !horiz && view.contains(cur), buckets = new Map(), cands = [], rects = [], vh = window.innerHeight;
  for (const el of raw(scope)) {
    if (el.contains(cur) || el.tabIndex < 0 || el.classList.contains('skip')) continue;
    const gg = groupOf(el);
    if (gg && (gg === g || (bars && (gg.id === 'rail' || gg.id === 'tabs')) || (isTvShell() && gg.classList.contains('toasts')))) continue;
    if (gg && !gg.contains(cur)) { if (!buckets.has(gg)) { const r = rectOf(gg); buckets.set(gg, []); cands.push(gg); rects.push(r.width || r.height ? r : null); } buckets.get(gg).push(el); continue; }
    const r = rectOf(el);           // loose (or of a group around the current one): only near the screen
    if ((r.width || r.height) && r.bottom > -vh && r.top < 2 * vh) { cands.push(el); rects.push(r); }
  }
  // 7.1: Up from the centred Transfer box: the tile of the last row whose centre is nearest its centre
  const overlap = dir === 'up' && cur.getAttribute('data-nav-up') === 'overlap';
  if (overlap) {
    const above = cur.parentElement && cur.parentElement.previousElementSibling;
    const tiles = above && above.classList.contains('menu') ? Array.from(above.children).filter((el) => el.matches(FOCUSABLE) && can(el)) : [];
    if (tiles.length) {
      const rs = tiles.map((el) => el.getBoundingClientRect()), lastTop = Math.max.apply(null, rs.map((r) => r.top)), mid = (cr.left + cr.right) / 2;
      let best = -1, bd = Infinity;
      rs.forEach((r, i) => { if (Math.abs(r.top - lastTop) < 4) { const d = Math.abs((r.left + r.right) / 2 - mid); if (d < bd) { bd = d; best = i; } } });
      if (best >= 0) return focusEl(tiles[best]);
    }
  }
  for (let k = SC.pickDir(cr, rects, dir); k >= 0; k = SC.pickDir(cr, rects, dir)) {
    const pick = cands[k];
    rects[k] = null;                                 // when nothing there takes the focus: the next one
    if (!buckets.has(pick)) { if (shown(pick) && focusEl(pick)) return true; continue; }
    const items = buckets.get(pick).filter(shown);
    if (!items.length) continue;
    let target = overlap ? null : grpLast.get(pick);
    if (!target || items.indexOf(target) < 0) target = null;
    if (!target && (pick.id === 'rail' || pick.id === 'tabs')) { const c = pick.querySelector('[aria-current="page"]'); if (c && items.indexOf(c) >= 0) target = c; }
    if (!target) {
      const part = dir === 'up' ? items.slice(-80) : items.slice(0, 80);
      const j = SC.pickOverlap(cr, part.map((el) => el.getBoundingClientRect()), dir);
      target = part[j >= 0 ? j : 0];
    }
    if (focusEl(target)) return true;
  }
  if (scope !== document.body && scope !== modalEl) return isTvShell();
  // nothing more to focus, but text below / above: the page scrolls (results, long texts)
  if (isTvShell() && !horiz) {
    const box = scope === modalEl ? sheetEl : document.scrollingElement || HTML, y = box.scrollTop;
    box.scrollTop = y + (dir === 'down' ? 0.6 : -0.6) * box.clientHeight;
    return box.scrollTop !== y;
  }
  return false;
}
function trapTab(e) {
  const scope = scopeEl();
  const all = Array.from(scope.querySelectorAll(FOCUSABLE)).filter((el) => el.tabIndex >= 0 && shown(el));
  if (!all.length) { e.preventDefault(); return; }
  const a = document.activeElement, first = all[0], last = all[all.length - 1];
  if (!scope.contains(a)) { e.preventDefault(); focusEl(first, true); }
  else if (e.shiftKey && a === first) { e.preventDefault(); focusEl(last, true); }
  else if (!e.shiftKey && a === last) { e.preventDefault(); focusEl(first, true); }
}
function focusRail() {
  const rail = $('#rail');
  const el = rail.querySelector('[aria-current="page"]') || rail.querySelector('.rail-i');
  return el && shown(el) ? focusEl(el) : false;
}
let moving = false;
const sideways = (d) => d === 'left' || d === 'right';
// with a remote the caret moves inside the text, and past its first / last character the focus leaves the field
function caretCan(el, d) {
  const s = el.selectionStart, n = el.value.length;
  if (!n || s == null) return !!n && sideways(d) && el.type !== 'number';
  const fwd = d === 'down' || (d !== 'up' && (d === 'right') !== (getComputedStyle(el).direction === 'rtl'));
  return fwd ? el.selectionEnd < n : s > 0;
}
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented) return;
  const el = document.activeElement, tag = el && el.tagName;
  const editable = !!el && (tag === 'TEXTAREA' || el.isContentEditable || (tag === 'INPUT' && !/^(checkbox|radio|button|submit|reset|range|file|color)$/.test(el.type)));
  if (e.key === 'Tab') { if (sheetOpen || popOpen) trapTab(e); return; }
  // 6.5.1: Enter (a remote's OK key) flips a switch / checkbox like Space does
  if (e.key === 'Enter' && tag === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio') && !el.disabled && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); el.click(); return; }
  const remote = remoteNav();
  if (e.key === 'Enter' && remote && tag === 'SELECT' && !el.disabled && !el.multiple) { e.preventDefault(); pickOption(el); return; }
  if (DIR[e.key] && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    const dir = DIR[e.key];
    // a held arrow: one step per picture, no queue of steps on a slow device
    // 11.7.0: also the arrows of a remote whose keys are renamed above (their copies are not trusted: a held arrow flooded)
    if (e.repeat && (e.isTrusted || remapped)) { if (moving) { e.preventDefault(); return; } moving = true; requestAnimationFrame(() => setTimeout(() => { moving = false; }, 0)); }
    // the browser's own behaviour: lists, text areas, sliders, date / number fields, radio groups, a frame.
    // V10 INPUT: with a remote the arrows only move (a setting changed without a word); a slider keeps Left / Right
    if (tag === 'IFRAME' || (el && el.isContentEditable)) return;
    if (remote) {
      if (tag === 'TEXTAREA' && caretCan(el, dir)) return;
      if (tag === 'INPUT' && sideways(dir) && /^(range|date|time|datetime-local|month|week)$/.test(el.type)) return;
      if (editable && tag === 'INPUT' && sideways(dir) && caretCan(el, dir)) return;
    } else {
      if (tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (tag === 'INPUT' && /^(range|number|date|time|datetime-local|month|week|radio|color)$/.test(el.type)) return;
      if (editable && sideways(dir) && el.value) return;      // the caret can still move
    }
    if (tag === 'VIDEO' || tag === 'AUDIO') {       // Left / Right seek 10 s; Up / Down always leave the player (a remote has no Tab)
      if (dir === 'left' || dir === 'right') {
        if (isFinite(el.duration) && el.duration > 0) { el.currentTime = Math.max(0, Math.min(el.duration, el.currentTime + (dir === 'right' ? 10 : -10))); e.preventDefault(); }
        return;
      }
    }
    if (move(dir)) e.preventDefault();
    return;
  }
  // 11.15 INPUT: the Menu key on an item that has a menu (a card: long press / right click do the same)
  if (e.key === 'ContextMenu' && !editable && !popOpen && el && el !== document.body && menuKey(el)) { e.preventDefault(); return; }
  // Back: the remote's Back keys everywhere; Escape and Backspace count as Back on TV only (Backspace never inside a
  // field). Order: the menu / confirmation, the sheet, the search layer, then (TV) the rail, then one page back.
  const tvBack = isBackKey(e) || (isTvShell() && (e.key === 'Escape' || (e.key === 'Backspace' && !editable && tag !== 'SELECT')));
  if (e.key === 'Escape' || tvBack) {
    if (el && el.closest('.toasts') && toastMove('')) { e.preventDefault(); return; }
    if (closeLayer()) { e.preventDefault(); return; }
    if (sheetOpen) { e.preventDefault(); closeModal(); return; }
    if (!tvBack) return;                             // Escape on a desktop never leaves a page
    const here = hereNow();
    // 11.7.0: a page under a menu entry's own page (#/continue/history, its back link leads to #/continue) goes one page
    // back like any other; before, Back jumped to the side menu there and a second Back was needed
    const up = (view.querySelector('.pagehead .backbtn') || {getAttribute: () => ''}).getAttribute('href') || backHash(here.key, here.arg);
    const sub = !!here.key && (up === '#/' + here.key || up.indexOf('#/' + here.key + '/') === 0);
    if (isTvShell() && el && view.contains(el) && !sub && RAIL_ITEMS.some((it) => it && it[0] === here.key) && focusRail()) { e.preventDefault(); return; }
    if (!here.key) return;                           // Home with nothing open: the browser / the TV decides
    e.preventDefault();
    goBack();
    return;
  }
  if ((e.key === 'PageDown' || e.key === 'PageUp' || e.key === 'ChannelDown' || e.key === 'ChannelUp') && isTvShell() && !editable) {    // the channel / page keys: the focus goes with the page
    e.preventDefault();
    const at = () => document.activeElement.getBoundingClientRect().top + (window.scrollY || 0), y0 = at();
    for (let n = 0; n < 12 && move(e.key === 'PageDown' || e.key === 'ChannelDown' ? 'down' : 'up') && Math.abs(at() - y0) < window.innerHeight * 0.7; n++) { /* one more step */ }
    return;
  }
  if ((e.key === '/' || (e.code === 'Slash' && !e.shiftKey)) && !editable && !sheetOpen && !popOpen && !e.ctrlKey && !e.metaKey && !e.altKey) {     // desktop habit: "/" = search
    e.preventDefault();
    if (shellName === 'phone') HTML.classList.add('searching');
    if (shown(qEl)) qEl.focus(); else go('#/hub');
  }
});
// a set whose first input is a D-pad key and that never showed a pointer is probably a television the user agent did
// not give away: TV mode is offered once (never forced)
document.addEventListener('keydown', (e) => {
  if (!DIR[e.key] || padOn || computerUA() || sawPointer || isTvShell() || get('tv_offer', 0) || (cfg.device && cfg.device !== 'auto') || window.innerWidth < 900) return;
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  put('tv_offer', 1);
  toast(N('tv_offer'), {ms: 15000, action: {label: N('set_dev_tv'), onClick: () => setCfg('device', 'tv')}});
}, true);

// ---------------------------------------------------------------- V10 INPUT: a game pad in a computer's browser
// (a browser sends no keys for it; the apps and TV browsers do). D-pad / left stick = arrows, A = OK, B = Back.
// 11.15: the other buttons of a pad with the standard layout (Xbox / PlayStation / Switch Pro in Chrome, Edge, Firefox,
// Safari - by place, so A = Cross and B = Circle): X / Y (Square / Triangle) = play / pause, LB / RB and LT / RT (L1 / R1,
// L2 / R2) = 10 s back / on - the same as the Android app gives a pad (RemoteKeys.padMedia) - and Start (Options / +) =
// the focused item's menu. The stick moves along its stronger axis only (a diagonal did two steps at once) and only
// past 0.6 (a worn stick drifts). A held direction or LB / RB / LT / RT repeats (after 450 ms, then every 110 ms); a
// held A / B / X / Y / Start counts once.
{
  const KEYS = {12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight', 0: 'Enter', 1: 'GoBack'}, down = {};
  const STD = {2: 'MediaPlayPause', 3: 'MediaPlayPause', 4: 'MediaRewind', 5: 'MediaFastForward', 6: 'MediaRewind', 7: 'MediaFastForward', 9: 'ContextMenu'};
  const REPEAT = {12: 1, 13: 1, 14: 1, 15: 1, 4: 1, 5: 1, 6: 1, 7: 1};
  let on = false;
  const send = (key, repeat) => {
    const a = document.activeElement || document.body;
    const free = a.dispatchEvent(new KeyboardEvent('keydown', {key, code: key, repeat, bubbles: true, cancelable: true}));
    if (key !== 'Enter' || !free || a === document.body || !a.click) return;
    if (window.BN_OSK && BN_OSK.isText(a)) BN_OSK.openFor(a); else a.click();
  };
  // which buttons of this pad are down now: {button number: true}
  const pressed = (p) => {
    const out = {}, x = p.axes[0] || 0, y = p.axes[1] || 0, map = p.mapping === 'standard' ? Object.assign({}, KEYS, STD) : KEYS;
    for (const b of Object.keys(map)) if (p.buttons[b] && p.buttons[b].pressed) out[b] = true;
    if (Math.max(Math.abs(x), Math.abs(y)) > 0.6) out[Math.abs(x) > Math.abs(y) ? (x < 0 ? 14 : 15) : (y < 0 ? 12 : 13)] = true;
    return {out, map};
  };
  const tick = () => {
    if (!on) return;
    let any = false;
    const now = Date.now();
    for (const p of Array.from(navigator.getGamepads ? navigator.getGamepads() : [])) {
      if (!p || !p.connected) continue;
      any = true;
      const {out, map} = pressed(p);
      for (const b of Object.keys(map)) {
        const k = p.index + ':' + b;
        if (!out[b]) { delete down[k]; continue; }
        if (document.hidden) { down[k] = Infinity; continue; }              // a pad held while the tab was away: nothing on return
        if (!down[k]) { down[k] = now + 450; padOn = true; send(map[b], false); } else if (now > down[k] && REPEAT[b]) { down[k] = now + 110; send(map[b], true); }
      }
    }
    if (!any) { on = false; padOn = false; return; }
    setTimeout(tick, document.hidden ? 500 : 16);
  };
  // 23/12: never inside the Android app. Only listening for a game pad switches the WebView's game pad support on, and
  // from then on the D-pad arrows of every input device that Android counts as a game pad (a streamer's remote: the
  // Google TV one, and many Bluetooth remotes) went to the page's game pad state instead of the page as keys: on such a
  // box only OK and Back worked (seen on a Google TV streamer). The app hands a real game pad's keys to the page itself.
  // 23/12: and in the iPhone / iPad / Mac apps too (WebKit sends no keys for a controller there; was off by !BNNative)
  if (!window.TeleNovaAndroid && !/BNStream\//.test(navigator.userAgent || '')) window.addEventListener('gamepadconnected', () => { if (!on && !isTvShell()) { on = true; tick(); } });
  document.addEventListener('pointerdown', () => { padOn = false; }, true);
}

// ---------------------------------------------------------------- window: size, connection, keyboard, scrolling
let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { const was = shellName; applyCfg(); if (was !== shellName) emit('shell', shellName); }, 150);
});
// 22/12: the Android app's device profile changed (a remote woke up after the start, the box is a TV after all): the
// layout follows at once, as on a resize (before this the page kept the tablet layout until the app restarted)
window.addEventListener('tn-device', () => { const was = shellName; applyCfg(); if (was !== shellName) emit('shell', shellName); });
try { const mq = matchMedia('(prefers-color-scheme: light)'); const f = () => applyCfg(); if (mq.addEventListener) mq.addEventListener('change', f); else if (mq.addListener) mq.addListener(f); } catch (e) {}
// 11.15: the screen fit follows every change of the screen facts it uses: the pixel ratio (a window moved to another
// monitor, the browser's own zoom), the orientation / a fold (when no resize comes), contrast, motion, HDR, the pointer
{
  const refit = () => { const was = shellName; applyCfg(); if (was !== shellName) emit('shell', shellName); };
  const watch = (q, fn) => { try { const mq = matchMedia(q); const f = () => fn(mq); if (mq.addEventListener) mq.addEventListener('change', f); else if (mq.addListener) mq.addListener(f); } catch (e) { /* not supported */ } };
  // (each pixel ratio has its own query: after a change the next one is watched)
  let lastDpr = window.devicePixelRatio || 1;
  try { const mq = matchMedia('(resolution: ' + lastDpr + 'dppx)'); const f = () => { if ((window.devicePixelRatio || 1) !== lastDpr) { lastDpr = window.devicePixelRatio || 1; refit(); try { if (mq.removeEventListener) mq.removeEventListener('change', f); else if (mq.removeListener) mq.removeListener(f); } catch (e) {} setTimeout(() => { try { const m2 = matchMedia('(resolution: ' + lastDpr + 'dppx)'); if (m2.addEventListener) m2.addEventListener('change', f); else if (m2.addListener) m2.addListener(f); } catch (e) {} }, 0); } }; if (mq.addEventListener) mq.addEventListener('change', f); else if (mq.addListener) mq.addListener(f); } catch (e) {}
  for (const q of ['(orientation: portrait)', '(prefers-contrast: more)', '(prefers-reduced-motion: reduce)', '(dynamic-range: high)', '(pointer: coarse)', '(any-pointer: fine)', '(horizontal-viewport-segments: 2)']) watch(q, refit);
  try { if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', () => setTimeout(refit, 120)); } catch (e) {}
  // a TV or a car screen on its first start: offer the manual fit once (never forced; Settings > General keeps it)
  setTimeout(() => {
    try {
      if (!fitRes || !(fitRes.kind === 'tv' || fitRes.kind === 'car') || get('fit_offer', 0) || window.TNFit && TNFit.readCal()) return;
      put('fit_offer', 1);
      toast(N('fit_offer'), {ms: 15000, action: {label: N('fit_cal'), onClick: () => go('#/fit')}});
    } catch (e) { /* no offer */ }
  }, 6000);
}
function netState(first) {
  const off = navigator.onLine === false;
  $('#netbar').hidden = !off;
  if (!first) { toast(N(off ? 'core_offline' : 'core_online'), {kind: off ? 'error' : 'ok'}); try { syncPanelStatus(); } catch (e) { /* the panel is not on the screen */ } }
}
window.addEventListener('offline', () => netState(false));
window.addEventListener('online', () => netState(false));
// phone: the title bar hides while scrolling down and returns on the way up; the tab bar hides under the on-screen keyboard
{
  let lastY = 0, ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking || shellName !== 'phone') return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = window.scrollY || 0;
      if (Math.abs(y - lastY) > 12) { HTML.classList.toggle('hdr-hide', y > lastY && y > 96); lastY = y; }
      ticking = false;
    });
  }, {passive: true});
  // 23/12: times the zoom - iOS keeps the pinch zoom (it ignores maximum-scale for a pinch): a zoomed page has a small
  // visual viewport too, and the tab bar went away as if the keyboard were open
  if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { const vv = window.visualViewport; HTML.classList.toggle('kbd', vv.height * (vv.scale || 1) < window.innerHeight - 140); });
}

// ---------------------------------------------------------------- a new version: "Update now / Later"
// 5.0 - 11.13: the tab that found a new version showed the "new version - Reload" line and the viewer decided (owner:
// "no pop-up, the user decides"). 11.14.0: owner's decision ("refresh automatically"): when one tab installed a new
// version (Update everything, the notice, About, Status > Update now, Device check > Reload), every other open tab of
// the site reloaded itself onto it, without asking - never mid-play.
// 11.14.1 (owner): "If the user is in the middle of watching, don't interrupt in the middle, also when paused. If
// nothing is playing, show a message where the user chooses whether to do it now or later. And on every entry to the
// app, an update pop-up appears until the user updates." So no tab reloads by itself any more; every signal of a new
// version leads to one prompt (confirmBox: Update now / Later), in this tab and in every other open tab alike:
//   (1) a new worker installed and waiting (swSetup: at every start while one waits, and when one finishes installing);
//   (2) the service worker's controllerchange in a tab that did not ask for it (another tab, Status or Device check made
//       the new version take over; a first install - no controller before - is not an update);
//   (3) localStorage 'tn_webver' (outside the bn_* keys, so no backup / sync carries it): each tab that starts writes its
//       version, and a tab that sees a NEWER one knows it runs an old one (the path without a service worker).
// While a player session is open - the player (playing OR paused), the app's own player, picture in picture, the radio
// bar (sounding or paused) or any <video> / <audio> that sounds - nothing is shown and nothing reloads: the prompt comes
// once it closes (checked every 2 s). It also waits while another dialog / menu / the on-screen keyboard is open (it
// would close it). Later: not again in this page session; the next start of the app (any load) asks again while the
// new version still waits. Update now: the waiting worker is asked to take over (SKIP_WAITING) and the page reloads
// (at once when the new version already took over). Remote: the focus starts on Update now; Back = Later.
I18N.add({he: {core_upd_title: 'יש גרסה חדשה של האפליקציה', core_upd_text: 'העדכון טוען מחדש את האפליקציה (כמה שניות). בחירה ב"אחר כך" תציג את ההודעה שוב בפתיחה הבאה של האפליקציה.', core_upd_now: 'עדכון עכשיו', core_upd_later: 'אחר כך'},
  en: {core_upd_title: 'A new version of the app is ready', core_upd_text: 'Updating reloads the app (a few seconds). If you choose Later, this message shows again the next time you open the app.', core_upd_now: 'Update now', core_upd_later: 'Later'},
  ru: {core_upd_title: 'Готова новая версия приложения', core_upd_text: 'Обновление перезагрузит приложение (несколько секунд). Если выбрать «Позже», это сообщение появится снова при следующем запуске приложения.', core_upd_now: 'Обновить сейчас', core_upd_later: 'Позже'}});
// --- tabfollow (t_tabs_1114.js and t_update_prompt_1141.js run this block)
function verNewer(a, b) {                          // is version a newer than b? ('11.14.0' > '11.13.2')
  const pa = String(a || '').split('.').map(Number), pb = String(b || '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x > y; }
  return false;
}
// env: {doc, playing() -> bool (an open player session, paused too), blocked() -> bool (another dialog is open),
//       ask(now, later) (shows the prompt and calls one of the two), apply() (the update), setInterval, clearInterval}
// -> {offer() (a new version is there), busy(), pending, later, open}
function tabFollow(env) {
  let have = false, later = false, open = false, iv = null;
  const busy = () => {
    try { if (env.playing()) return true; } catch (e) { /* not known: the media check below */ }
    const ms = env.doc.querySelectorAll('video, audio');
    for (let i = 0; i < ms.length; i++) if (!ms[i].paused && !ms[i].ended) return true;
    return false;
  };
  const stop = () => { if (iv !== null) { env.clearInterval(iv); iv = null; } };
  const show = () => {
    if (!have || later || open) { stop(); return true; }
    let wait = busy();
    try { wait = wait || !!(env.blocked && env.blocked()); } catch (e) { /* not known: shown */ }
    if (wait) return false;
    stop();
    open = true;
    let answered = false;
    const end = (now) => { if (answered) return; answered = true; open = false; if (now) env.apply(); else later = true; };
    try { env.ask(() => end(true), () => end(false)); } catch (e) { open = false; later = true; }
    return true;
  };
  return {busy, get pending() { return have; }, get later() { return later; }, get open() { return open; },
    offer() { have = true; if (!show() && iv === null) iv = env.setInterval(show, 2000); },
    // 11.14.1: back to the app after a while counts as a new entry (the apps keep the page; the owner asked for the
    // message "on every entry until the user updates"): "Later" is forgotten and the message comes again
    again() { if (!have || open) return; later = false; this.offer(); }};
}
// --- end tabfollow
let swReg = null;                                  // swSetup's registration: Update now asks the worker that waits then
function updApply() {
  swAsked = true;                                  // swSetup's controllerchange reloads at once
  const w = swReg && swReg.waiting;
  if (w) { try { w.postMessage({type: 'SKIP_WAITING'}); } catch (e) { /* the reload below still runs */ } setTimeout(() => location.reload(), 3000); return; }
  try { location.reload(); } catch (e) { /* stays */ }
}
const tabUpd = tabFollow({doc: document, apply: updApply,
  setInterval: (f, ms) => setInterval(f, ms), clearInterval: (i) => clearInterval(i),
  playing: () => HTML.classList.contains('immersive') || HTML.classList.contains('nplay') || !!document.querySelector('.pl-root') ||
    !!document.pictureInPictureElement || (!!radioNow && !radioBar.hidden) || (!audio.paused && !audio.ended),
  blocked: () => popOpen || !!oskEl(),
  ask: (now, later) => { confirmBox({title: N('core_upd_title'), text: N('core_upd_text'), ok: N('core_upd_now'), cancel: N('core_upd_later')}).then((yes) => (yes ? now() : later())); }});
function tabSync() {
  const K = 'tn_webver';
  try { const seen = localStorage.getItem(K); if (!seen || verNewer(WEB_VERSION, seen)) localStorage.setItem(K, WEB_VERSION); } catch (e) { /* no storage: the worker's signal still works */ }
  window.addEventListener('storage', (e) => { if (e.key === K && e.newValue && verNewer(e.newValue, WEB_VERSION)) tabUpd.offer(); });
}

// 11.14.1: away 5 minutes or more (the app in the background, another tab) and back: a new entry for tabUpd
(function () {
  let away = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { away = Date.now(); return; }
    if (away && Date.now() - away >= 300000) setTimeout(() => tabUpd.again(), 1500);
    away = 0;
  });
})();

// ---------------------------------------------------------------- the service worker: offline shell and the new version
// The new worker waits; the page asks the viewer (tabUpd above) and, on Update now, asks the worker to take over
// (SKIP_WAITING) and reloads once it did. A first install announces nothing.
// 6.5.1: the registration waits for the page's load + 3 s (15 s at most: a stalled picture holds `load` back), so the
// worker's precache (about 50 files) does not compete with the requests and posters of the first screen.
function swSetup() {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  // 11.11.0: Update now asks the worker that waits NOW (reg.waiting, updApply): a notice shown hours ago (a TV left on)
  // held a worker that a newer one had made redundant, so Reload only reloaded the old version and the notice came back
  const offer = (w) => { if (w && navigator.serviceWorker.controller) tabUpd.offer(); };
  let done = false;
  const reg1 = () => {
    if (done) return;
    done = true;
    // 11.11.0: updateViaCache 'none': the update check reads sw.js AND version.js (importScripts) past the HTTP cache. The
    // default ('imports') took version.js from the browser cache (GitHub Pages: 10 minutes), so a check right after a
    // release ("Update everything", Status > Update now) found no new worker and the new version was missed
    navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'}).then((reg) => {
      swReg = reg;
      if (reg.waiting) offer(reg.waiting);           // 11.14.1: every start while a new version waits asks again
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
      });
      setInterval(() => { reg.update().catch(() => {}); }, 3600000);       // a tab that stays open for days (a TV)
    }).catch(() => {});
  };
  if (document.readyState === 'complete') setTimeout(reg1, 3000); else window.addEventListener('load', () => setTimeout(reg1, 3000), {once: true});
  setTimeout(reg1, 15000);
  let reloaded = false;
  // 11.14.0 / 11.14.1: a worker that takes over in a tab that did not ask for it (another tab installed the new version,
  // or Status / Device check here) means this tab runs an old version: the prompt (after the player closes), never a
  // reload by itself; a first install (no controller before) asks nothing. 2 s later, so a Status / Device check update
  // in this tab (which reloads by itself right after the change) shows no prompt for a moment.
  let hadCtl = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const had = hadCtl;
    hadCtl = !!navigator.serviceWorker.controller;
    if (swHold || reloaded) return;
    if (swAsked) { reloaded = true; location.reload(); return; }
    if (had) setTimeout(() => { if (!swHold && !swAsked) tabUpd.offer(); }, 2000);
  });
}

// ---------------------------------------------------------------- start
applyCfg(); shell(); netState(true);
if (V10) { try { V10.boot(v10kit()); } catch (e) { /* the shell works without the extras */ } }
pendingAfter = {restore: null, nav: false};
route();
self.TNStarted = true;   // 11.11.0: the first page was drawn (safe.js rescues a start that threw after TN existed)
if (!SAFE) { swSetup(); tabSync(); }   // 7.0.3 R: not in safe mode. 11.14.0: + the other tabs follow a new version
// 7.0.3 R: safe mode banner; a good boot is marked 8 s after the first draw; idle storage repair outside safe mode
if (SAFE) {
  const stx = (k) => (I18N.has(k) ? N(k) : TNSafe.text(k, cfg.lang));
  const bar = document.createElement('div');
  bar.className = 'panel safebar'; bar.setAttribute('role', 'status');
  const msg = document.createElement('p'); msg.textContent = stx('res_safe_on');
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = stx('res_safe_off');
  b.onclick = () => { try { TNSafe.leaveSafe(); } catch (e) { /* reload anyway */ } location.reload(); };
  bar.append(msg, b);
  view.parentNode.insertBefore(bar, view);
}
setTimeout(() => { if (self.TNSafe && TNSafe.booted) TNSafe.booted(); }, 8000);
// 9.4.9: the local fault log (faultlog.js) starts once the app is up and idle - after booted(), so it can never count
// towards safe mode; it takes what safe.js captured so far and listens from here on. Nothing is sent anywhere.
setTimeout(() => { loadModule('faultlog').catch(() => {}); }, 9000);
// 23/12 (owner): the logs' copy to his Google Drive / Telegram (logsync.js; it waits 3 more minutes before its first
// look, never during a video start, never with Data Saver). Not in safe mode: it is a background task.
if (!SAFE) setTimeout(() => { loadModule('logsync').catch(() => {}); }, 12000);
// 11.4.4: the remote log (remotelog.js) records keys from early on - a module, so the start-up script budget holds
setTimeout(() => { loadModule('remotelog').catch(() => {}); }, 1200);
// 11.6.0: the marks (Continue watching) answer the player at its start (the place to start at): loaded early, not on the first visit of #/continue
setTimeout(() => { loadModule('marks').catch(() => {}); }, 1500);
// 12.0: the app's menu row, reminders and the running titles outside the app (appkit.js)
setTimeout(() => { loadModule('appkit').catch(() => {}); }, 3000);
if (!SAFE && self.TNSafe && TNSafe.repairStorage) (window.requestIdleCallback || ((f) => setTimeout(f, 4000)))(() => { try { TNSafe.repairStorage(); } catch (e) { /* best effort */ } });
if (!SAFE) {   // 7.0.3 R: background preloads skipped in safe mode
// the module that adds Play to a title and resumes history rows is fetched in the background, so both are there
// on a fresh page load without waiting for the first title
setTimeout(() => { loadModule('sources').catch(() => {}); ensureHls(); }, 2500);
// 7.0.2 (fix 1): the start controller (8 KB) before the first Play can need it
setTimeout(() => { loadModule('startctl').catch(() => {}); }, 300);
// 6.5.1: the player module too (120 KB), a little later, so the first Play does not wait for it (not on a data saver)
setTimeout(() => { const c = navigator.connection; if (c && c.saveData) return; calm(() => { loadModule('player').catch(() => {}); }); }, 5000);
// 28/12: the film grain tile of v10.css (--rl-grain on glass and hero pictures): a noise canvas made once, only on
// a capable screen (not the TV shell, not lite, not reduced transparency); v10.css names no url() itself
setTimeout(() => {
  if (!V10 || shellName === 'tv' || HTML.classList.contains('lite')) return;
  try { if (matchMedia('(prefers-reduced-transparency: reduce)').matches) return; } catch (e) { /* old engine */ }
  try {
    // one grain per device pixel (a 3x phone would show 3 px specks): the tile is drawn at 192 px and shown at 192 / dpr
    const N = 192, c = document.createElement('canvas'); c.width = N; c.height = N;
    const x = c.getContext('2d'), im = x.createImageData(N, N), d = im.data;
    for (let i = 0; i < d.length; i += 4) { const v = (Math.random() < 0.5 ? 0 : 255); d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = (Math.random() * 8) | 0; }
    x.putImageData(im, 0, 0);
    HTML.style.setProperty('--rl-grain-s', (N / Math.max(1, window.devicePixelRatio || 1)).toFixed(2) + 'px');
    HTML.style.setProperty('--rl-grain', 'url(' + c.toDataURL('image/png') + ')');
  } catch (e) { /* no canvas: no grain */ }
}, 600);
// 6.7.5: the small modules the first Play needs next (subtitles, the 21 KB compatibility layer - not its engine - and,
// with Telegram connected, its stream module), one by one while the page is idle; not on a data saver
setTimeout(() => {
  const c = navigator.connection;
  if (c && c.saveData) return;
  const names = ['srt', 'subs', 'compat'].concat(get('tg_session', '') && get('tg_api', null) ? ['tgplay'] : []);
  const idle = window.requestIdleCallback ? (fn) => window.requestIdleCallback(fn, {timeout: 4000}) : (fn) => setTimeout(fn, 400);
  const step = () => { const n = names.shift(); if (n) idle(() => calm(() => loadModule(n).then(step, step))); };
  step();
}, 7000);
// V10 source checker: a join request that waits for an admin is finished by that module once it is loaded
setTimeout(() => { const p = get('srccheck_pending', []); if (Array.isArray(p) && p.length) loadModule('srccheck').catch(() => {}); }, 15000);
// a browser that was connected: the sync starts again by itself, after the page is on the screen
if (get('tg_session', '') && get('tg_api', null)) setTimeout(() => loadTg().then((TG) => TG.resume()).catch((e) => { if (self.TNSafe) TNSafe.report(e, 'tg.resume'); }), 1500);   // 7.0.3 R
// 6.5.1: a sign-in that waited for its code / QR confirmation when the app was closed (tg.js keeps it 10 minutes
// under tn_tg_pending): back to the sign-in page once, where it continues without asking Telegram for a new code
else if (get('tg_api', null)) {
  try {
    const p = JSON.parse(localStorage.getItem('tn_tg_pending') || 'null');
    if (p && p.session && Date.now() - Number(p.t) < 600000 && !/^#\/tglogin/.test(location.hash)) setTimeout(() => loadTg().then(() => { location.hash = '#/tglogin'; }, () => {}), 800);
  } catch (e) { /* no storage */ }
}
}   // 7.0.3 R end: background preloads, TG.resume, the pending sign-in jump
// 10.0.2: a magnet / stremio:// / media link that the Android app received from outside (it fires this event
// after the page is up): played or added for real instead of landing on the Services page
window.addEventListener('tn-open-link', (e) => {
  const d = (e && e.detail) || {};
  if (!/^(magnet|stremio|media)$/.test(String(d.kind || ''))) return;
  e.preventDefault();
  provider('services').then((S) => (S && S.openAppLink ? S.openAppLink(String(d.url || ''), d.kind) : false))
    .then((ok) => { if (!ok) location.hash = '#/services'; }, () => { location.hash = '#/services'; });
});
