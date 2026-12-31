'use strict';
// WP-4: the Movies / Series catalogue, the same lists as the Kodi add-on's media_root (default.py):
// trending, popular, top rated, the new / Israeli / family / documentary rows, genres, 11 languages, years back to 1950,
// infinite paging, category search (TMDb + Telegram files), seasons and episodes (Hebrew plots), and the Kukhnya tile.
// Pages: #/movies, #/tv, #/catalog/<v=list|genres|langs|years|search|seasons|episodes|kukhnya&...>
// Provider 'catalog' (no kinds; TN.provider('catalog')): roots(m), link(def), fetchPage(def, page), CATS for other modules
// (telegram.js / TeleScope root uses the same discover filters).
// Engine rows too (TeleScope router.py): Upcoming, Airing today, Turkish / Korean series, the Hebrew, Russian (Soviet films
// up to 1991, animation) and Kids groups (#/catalog/v=group&g=hebrew|russian|kids).
// With no TMDb key the catalogue is never empty: the key-less Cinemeta lists (meta.py _cm_list / _cm_search / _cm_details):
// popular, new, featured, genres, years, search, seasons and episodes, ids are IMDb ids (v=cine | cgenres | cyears | cseasons | cepisodes).
(function (TN) {
  if (!TN) return;
  const esc = TN.esc, t = (k, ...a) => TN.t(k, ...a);
  const AIR = TN.air || null;                      // 11.8.1: the not-aired mark (app.js); none = no mark, Play as before

  TN.i18n.add({
    he: {cat_search: 'חיפוש', cat_trending: 'חם השבוע', cat_popular: 'פופולרי', cat_top: 'המדורגים ביותר',
      cat_now: 'עכשיו בקולנוע', cat_il_movies: 'סרטים ישראליים', cat_il_series: 'סדרות ישראליות', cat_family: 'משפחה וילדים',
      cat_docu: 'תעודה', cat_on_air: 'משודרות עכשיו', cat_kids_tv: 'סדרות ילדים', cat_genres: 'לפי ז\'אנר', cat_langs: 'לפי שפה',
      cat_years: 'לפי שנה', cat_kukhnya: 'קוכניה (המטבח)', cat_movies: 'סרטים', cat_series: 'סדרות', cat_more: 'עוד',
      cat_empty: 'אין כאן כלום', cat_specials: 'פרקים מיוחדים', cat_season: 'עונה', cat_episode: 'פרק', cat_watched: 'נצפה', cat_seasons: 'עונות',
      cat_tg: 'קבצים בטלגרם', cat_grp_more: 'הצג עוד %s מ-%s', cat_grp_less: 'הצג פחות', cat_no_key: 'לקטלוג המלא צריך מפתח TMDb (בהגדרות, או מחובר לחשבון). בינתיים - מהארכיון:',
      cat_fav_add: 'הוסף למועדפים', cat_fav_rm: 'הסר ממועדפים', cat_q: 'חפש %s...', cat_plot_tr: 'תורגם אוטומטית',
      cat_settings: 'הגדרות', cat_play: 'נגן',
      cat_upcoming: 'בקרוב', cat_airing: 'משודרות היום', cat_tr: 'סדרות טורקיות', cat_ko: 'סדרות קוריאניות', cat_cn: 'סדרות סיניות', cat_jp: 'סדרות יפניות (כולל אנימה)', cat_anime: 'אנימה', cat_g_hebrew: 'עברית וישראל',
      cat_g_russian: 'רוסית', cat_g_kids: 'ילדים', cat_he_movies: 'סרטים בעברית', cat_he_series: 'סדרות בעברית', cat_he_movies_top: 'סרטים בעברית - המדורגים ביותר',
      cat_he_series_top: 'סדרות בעברית - המדורגות ביותר', cat_anim_ilus: 'אנימציה (ישראל וארה"ב)', cat_ru_movies: 'סרטים רוסיים', cat_ru_series: 'סדרות רוסיות',
      cat_ru_movies_top: 'סרטים רוסיים - המדורגים ביותר', cat_ru_series_top: 'סדרות רוסיות - המדורגות ביותר', cat_soviet: 'סרטים סובייטיים', cat_anim: 'אנימציה',
      cat_kids_movies: 'סרטי ילדים ומשפחה', cat_new: 'חדשים', cat_featured: 'מומלצים', cat_keyless: 'הקטלוג פועל בלי מפתח (Cinemeta). מפתח TMDb חינמי מוסיף עברית, רשימות ישראליות, שפות ומועדפים.',
      cat_add_key: 'הוספת מפתח TMDb', cat_classics: 'קלאסיקות מארכיון האינטרנט', cat_all_sources: 'חיפוש בכל המקורות', cat_trailer: 'טריילר', cat_fail: 'הקטלוג לא נטען. בדקו את החיבור ונסו שוב.',
      cat_retry: 'נסו שוב', cat_see_all: 'הכול', cat_details: 'פרטים', cat_continue: 'המשך צפייה',
      cat_l_he: 'עברית', cat_l_en: 'אנגלית', cat_l_ru: 'רוסית', cat_l_fr: 'צרפתית', cat_l_es: 'ספרדית', cat_l_ko: 'קוריאנית',
      cat_l_ja: 'יפנית', cat_l_tr: 'טורקית', cat_l_de: 'גרמנית', cat_l_it: 'איטלקית', cat_l_hi: 'הודית'},
    en: {cat_search: 'Search', cat_trending: 'Trending This Week', cat_popular: 'Popular', cat_top: 'Top Rated',
      cat_now: 'Now in cinemas', cat_il_movies: 'Israeli films', cat_il_series: 'Israeli series', cat_family: 'Family & kids',
      cat_docu: 'Documentary', cat_on_air: 'On the air now', cat_kids_tv: 'Kids series', cat_genres: 'By Genre', cat_langs: 'By Language',
      cat_years: 'By Year', cat_kukhnya: 'Kukhnya (Kitchen)', cat_movies: 'Movies', cat_series: 'Series', cat_more: 'More',
      cat_empty: 'Nothing here', cat_specials: 'Specials', cat_season: 'Season', cat_episode: 'Episode', cat_watched: 'Watched', cat_seasons: 'Seasons',
      cat_tg: 'Telegram files', cat_grp_more: 'Show %s more from %s', cat_grp_less: 'Show less', cat_no_key: 'The full catalogue needs a TMDb key (in Settings, or a connected account). Meanwhile, from the Archive:',
      cat_fav_add: 'Add to favourites', cat_fav_rm: 'Remove from favourites', cat_q: 'Search %s...', cat_plot_tr: 'machine translated',
      cat_settings: 'Settings', cat_play: 'Play',
      cat_upcoming: 'Upcoming', cat_airing: 'Airing today', cat_tr: 'Turkish series', cat_ko: 'Korean series', cat_cn: 'Chinese series', cat_jp: 'Japanese series (incl. anime)', cat_anime: 'Anime', cat_g_hebrew: 'Hebrew & Israel',
      cat_g_russian: 'Russian', cat_g_kids: 'Kids', cat_he_movies: 'Hebrew films', cat_he_series: 'Hebrew series', cat_he_movies_top: 'Hebrew films - top rated',
      cat_he_series_top: 'Hebrew series - top rated', cat_anim_ilus: 'Animation (Israel & USA)', cat_ru_movies: 'Russian films', cat_ru_series: 'Russian series',
      cat_ru_movies_top: 'Russian films - top rated', cat_ru_series_top: 'Russian series - top rated', cat_soviet: 'Soviet films', cat_anim: 'Animation',
      cat_kids_movies: 'Kids & family films', cat_new: 'New', cat_featured: 'Featured', cat_keyless: 'The catalogue works without a key (Cinemeta). A free TMDb key adds Hebrew texts, Israeli lists, languages and favourites.',
      cat_add_key: 'Add a TMDb key', cat_classics: 'Classics from the Internet Archive', cat_all_sources: 'Search all sources', cat_trailer: 'Trailer', cat_fail: 'The catalogue did not load. Check the connection and try again.',
      cat_retry: 'Try again', cat_see_all: 'See all', cat_details: 'Details', cat_continue: 'Continue watching',
      cat_l_he: 'Hebrew', cat_l_en: 'English', cat_l_ru: 'Russian', cat_l_fr: 'French', cat_l_es: 'Spanish', cat_l_ko: 'Korean',
      cat_l_ja: 'Japanese', cat_l_tr: 'Turkish', cat_l_de: 'German', cat_l_it: 'Italian', cat_l_hi: 'Hindi'},
    ru: {cat_search: 'Поиск', cat_trending: 'Популярное за неделю', cat_popular: 'Популярное', cat_top: 'Лучшие по рейтингу',
      cat_now: 'Сейчас в кино', cat_il_movies: 'Израильские фильмы', cat_il_series: 'Израильские сериалы', cat_family: 'Для всей семьи',
      cat_docu: 'Документальные', cat_on_air: 'Сейчас в эфире', cat_kids_tv: 'Детские сериалы', cat_genres: 'По жанрам', cat_langs: 'По языку',
      cat_years: 'По году', cat_kukhnya: 'Кухня', cat_movies: 'Фильмы', cat_series: 'Сериалы', cat_more: 'Ещё',
      cat_empty: 'Здесь пусто', cat_specials: 'Спецвыпуски', cat_season: 'Сезон', cat_episode: 'Серия', cat_watched: 'Просмотрено', cat_seasons: 'Сезоны',
      cat_tg: 'Файлы в Telegram', cat_grp_more: 'Показать ещё %s: %s', cat_grp_less: 'Показать меньше', cat_no_key: 'Для полного каталога нужен ключ TMDb (в настройках или через аккаунт). Пока - из архива:',
      cat_fav_add: 'В избранное', cat_fav_rm: 'Убрать из избранного', cat_q: 'Искать %s...', cat_plot_tr: 'машинный перевод',
      cat_settings: 'Настройки', cat_play: 'Смотреть',
      cat_upcoming: 'Скоро', cat_airing: 'Сегодня в эфире', cat_tr: 'Турецкие сериалы', cat_ko: 'Корейские сериалы', cat_cn: 'Китайские сериалы', cat_jp: 'Японские сериалы (вкл. аниме)', cat_anime: 'Аниме', cat_g_hebrew: 'Иврит и Израиль',
      cat_g_russian: 'Русское', cat_g_kids: 'Детям', cat_he_movies: 'Фильмы на иврите', cat_he_series: 'Сериалы на иврите', cat_he_movies_top: 'Фильмы на иврите - лучшие',
      cat_he_series_top: 'Сериалы на иврите - лучшие', cat_anim_ilus: 'Мультфильмы (Израиль и США)', cat_ru_movies: 'Русские фильмы', cat_ru_series: 'Русские сериалы',
      cat_ru_movies_top: 'Русские фильмы - лучшие', cat_ru_series_top: 'Русские сериалы - лучшие', cat_soviet: 'Советские фильмы', cat_anim: 'Мультфильмы',
      cat_kids_movies: 'Детские и семейные фильмы', cat_new: 'Новинки', cat_featured: 'Рекомендуем', cat_keyless: 'Каталог работает без ключа (Cinemeta). Бесплатный ключ TMDb добавляет иврит, израильские списки, языки и избранное.',
      cat_add_key: 'Добавить ключ TMDb', cat_classics: 'Классика из Интернет-архива', cat_all_sources: 'Искать во всех источниках', cat_trailer: 'Трейлер', cat_fail: 'Каталог не загрузился. Проверьте соединение и попробуйте снова.',
      cat_retry: 'Повторить', cat_see_all: 'Все', cat_details: 'Подробнее', cat_continue: 'Продолжить просмотр',
      cat_l_he: 'Иврит', cat_l_en: 'Английский', cat_l_ru: 'Русский', cat_l_fr: 'Французский', cat_l_es: 'Испанский', cat_l_ko: 'Корейский',
      cat_l_ja: 'Японский', cat_l_tr: 'Турецкий', cat_l_de: 'Немецкий', cat_l_it: 'Итальянский', cat_l_hi: 'Хинди'},
  });

  // the same ids and order as default.py GENRES / LANGS (tile art: media/cats/genre_<id>.png, lang_<code>.png, year_<y>.png)
  const GENRES = {
    movie: [28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 53, 10752, 37],
    tv: [10759, 16, 35, 80, 99, 18, 10751, 10762, 9648, 10763, 10764, 10765, 10766, 10767, 10768, 37],
  };
  // built-in names (he/en/ru) for every id in GENRES, used when TMDb gives no list - a tile never shows a bare number
  const GENRE_NAMES = {
    28: ['פעולה', 'Action', 'Боевик'], 12: ['הרפתקאות', 'Adventure', 'Приключения'], 16: ['אנימציה', 'Animation', 'Мультфильм'],
    35: ['קומדיה', 'Comedy', 'Комедия'], 80: ['פשע', 'Crime', 'Криминал'], 99: ['תעודה', 'Documentary', 'Документальный'],
    18: ['דרמה', 'Drama', 'Драма'], 10751: ['משפחה', 'Family', 'Семейный'], 14: ['פנטזיה', 'Fantasy', 'Фэнтези'],
    36: ['היסטוריה', 'History', 'История'], 27: ['אימה', 'Horror', 'Ужасы'], 10402: ['מוזיקה', 'Music', 'Музыка'],
    9648: ['מסתורין', 'Mystery', 'Детектив'], 10749: ['רומנטיקה', 'Romance', 'Мелодрама'], 878: ['מדע בדיוני', 'Science Fiction', 'Фантастика'],
    53: ['מתח', 'Thriller', 'Триллер'], 10752: ['מלחמה', 'War', 'Военный'], 37: ['מערבון', 'Western', 'Вестерн'],
    10759: ['אקשן והרפתקאות', 'Action & Adventure', 'Боевик и приключения'], 10762: ['ילדים', 'Kids', 'Детский'],
    10763: ['חדשות', 'News', 'Новости'], 10764: ['ריאליטי', 'Reality', 'Реалити-шоу'],
    10765: ['מדע בדיוני ופנטזיה', 'Sci-Fi & Fantasy', 'НФ и фэнтези'], 10766: ['אופרת סבון', 'Soap', 'Мыльная опера'],
    10767: ['אירוח', 'Talk', 'Ток-шоу'], 10768: ['מלחמה ופוליטיקה', 'War & Politics', 'Война и политика'],
  };
  const genreName = (id) => { const n = GENRE_NAMES[id]; return n ? n[TN.lang() === 'he' ? 0 : TN.lang() === 'ru' ? 2 : 1] : ''; };
  const LANGS = ['he', 'en', 'ru', 'fr', 'es', 'ko', 'ja', 'tr', 'de', 'it', 'hi'];
  const FIRST_YEAR = 1950;
  const ART = 'media/cats/';
  const yearField = (m) => (m === 'movie' ? 'primary_release_year' : 'first_air_date_year');
  const disc = (m, f) => Object.assign({path: '/discover/' + m, sort_by: 'popularity.desc'}, f);

  // media_root(m): [key, icon id of the sprite (6.5.1: line icons, as on Home - no colour emoji), list definition | page def]  (hub rows first, then the engine's rows - router.py movies / tvshows)
  function roots(m) {
    const r = [['cat_trending', 'fire', {path: `/trending/${m}/week`}], ['cat_popular', 'star', {path: `/${m}/popular`}],
               ['cat_top', 'trophy', {path: `/${m}/top_rated`}]];
    if (m === 'movie') {
      r.push(['cat_now', 'ticket', {path: '/movie/now_playing'}], ['cat_upcoming', 'calendar', {path: '/movie/upcoming'}],
             ['cat_il_movies', 'globe', disc(m, {with_origin_country: 'IL', 'vote_count.gte': 3})],
             ['cat_family', 'family', disc(m, {with_genres: 10751})], ['cat_docu', 'film', disc(m, {with_genres: 99})]);
    } else {
      r.push(['cat_il_series', 'globe', disc(m, {with_origin_country: 'IL', 'vote_count.gte': 3})],
             ['cat_on_air', 'live', {path: '/tv/on_the_air'}], ['cat_airing', 'tv', {path: '/tv/airing_today'}],
             ['cat_kids_tv', 'kids', disc(m, {with_genres: 10762})], ['cat_docu', 'film', disc(m, {with_genres: 99})],
             ['cat_tr', 'globe', disc(m, {with_original_language: 'tr'})], ['cat_ko', 'globe', disc(m, {with_origin_country: 'KR', 'vote_count.gte': 5})],
             ['cat_cn', 'globe', disc(m, {with_origin_country: 'CN', 'vote_count.gte': 5})],
             ['cat_jp', 'globe', disc(m, {with_origin_country: 'JP', 'vote_count.gte': 5})],
             ['cat_anime', 'kids', disc(m, {with_origin_country: 'JP', with_genres: '16', 'vote_count.gte': 5})]);
    }
    r.push(['cat_g_hebrew', 'globe', {v: 'group', g: 'hebrew'}], ['cat_g_russian', 'globe', {v: 'group', g: 'russian'}], ['cat_g_kids', 'kids', {v: 'group', g: 'kids'}],
           ['cat_genres', 'masks', {v: 'genres'}], ['cat_langs', 'globe', {v: 'langs'}], ['cat_years', 'calendar', {v: 'years'}]);
    if (m === 'tv') r.push(['cat_kukhnya', 'tv', {v: 'kukhnya'}]);
    return r.map(([key, ic, d]) => ({key, ic, def: Object.assign({m, v: d.v || 'list', title: key}, d)}));
  }
  // the engine's Hebrew / Russian / Kids menus (router.py hebrew, russian, kids): [key, emoji, kind, filters]
  const top = (lang, votes) => ({with_original_language: lang, sort_by: 'vote_average.desc', 'vote_count.gte': votes});
  const GROUPS = {
    hebrew: [['cat_he_movies', 'movies', 'movie', {with_original_language: 'he', 'vote_count.gte': 1}],
             ['cat_he_series', 'tv', 'tv', {with_original_language: 'he', 'vote_count.gte': 1}],
             ['cat_he_movies_top', 'trophy', 'movie', top('he', 20)], ['cat_he_series_top', 'trophy', 'tv', top('he', 10)],
             ['cat_il_movies', 'globe', 'movie', {with_origin_country: 'IL', 'vote_count.gte': 3}],
             ['cat_il_series', 'globe', 'tv', {with_origin_country: 'IL', 'vote_count.gte': 3}],
             ['cat_anim_ilus', 'kids', 'movie', {with_genres: 16, with_origin_country: 'IL|US'}]],
    russian: [['cat_ru_movies', 'movies', 'movie', {with_original_language: 'ru', 'vote_count.gte': 5}],
              ['cat_ru_series', 'tv', 'tv', {with_original_language: 'ru', 'vote_count.gte': 2}],
              ['cat_ru_movies_top', 'trophy', 'movie', top('ru', 100)], ['cat_ru_series_top', 'trophy', 'tv', top('ru', 30)],
              ['cat_soviet', 'film', 'movie', {with_original_language: 'ru', 'primary_release_date.lte': '1991-12-31', sort_by: 'vote_count.desc', 'vote_count.gte': 1}],
              ['cat_anim', 'kids', 'movie', {with_original_language: 'ru', with_genres: 16, 'vote_count.gte': 1}]],
    kids: [['cat_kids_movies', 'family', 'movie', {with_genres: 10751}], ['cat_anim', 'kids', 'movie', {with_genres: 16}],
           ['cat_kids_tv', 'kids', 'tv', {with_genres: 10762}]],
  };
  function groupRows(g) {
    return (GROUPS[g] || []).map(([key, ic, m, f]) => ({key, ic, def: Object.assign({m, v: 'list', title: key}, disc(m, f))}));
  }
  function genreDef(m, id, name) { return Object.assign({m, v: 'list', name}, disc(m, {with_genres: String(id)})); }
  function langDef(m, code) { return Object.assign({m, v: 'list', title: 'cat_l_' + code}, disc(m, {with_original_language: code})); }
  function yearDef(m, y) { return Object.assign({m, v: 'list', name: String(y)}, disc(m, {[yearField(m)]: String(y)})); }
  function years(now) { const out = []; for (let y = now || new Date().getFullYear(); y >= FIRST_YEAR; y--) out.push(y); return out; }

  const link = (def) => '#/catalog/' + new URLSearchParams(def);
  const META = ['m', 'v', 'title', 'name', 'path', 'page', 'g', 'cat', 'genre', 'q', 'id', 's'];
  // the TMDb query a list definition makes (default.py list_: discover lists hide stubs with vote_count.gte 15)
  function query(def, page) {
    const q = {};
    for (const [k, v] of Object.entries(def)) if (!META.includes(k) && v !== '' && v != null) q[k] = String(v);
    if (String(def.path || '').startsWith('/discover/') && !('vote_count.gte' in q)) q['vote_count.gte'] = '15';
    q.page = String(page || 1);
    return q;
  }
  const okPath = (p) => /^\/(trending\/(movie|tv)\/(day|week)|(movie|tv)\/(popular|top_rated|now_playing|on_the_air|airing_today|upcoming)|discover\/(movie|tv))$/.test(p || '');
  async function fetchPage(def, page) {
    if (def.v === 'cine') return cinePage(def, page);
    if (!okPath(def.path)) throw new Error('bad list');
    const d = await TN.tmdb(def.path, query(def, page));
    const rows = (d.results || []).filter((it) => it.media_type !== 'person');
    return {rows, page: d.page || page || 1, pages: Math.min(d.total_pages || 1, 500)};
  }

  // ------------------------------------------------------------- Cinemeta: the key-less catalogue (meta.py)
  const CINE = 'https://v3-cinemeta.strem.io';
  const CINE_CATS = ['top', 'year', 'imdbRating'];
  const CINE_GENRES = {
    movie: ['Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'History', 'Horror',
            'Mystery', 'Romance', 'Sci-Fi', 'Sport', 'Thriller', 'War', 'Western'],
    tv: ['Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'History', 'Horror',
         'Mystery', 'Romance', 'Sci-Fi', 'Sport', 'Thriller', 'War', 'Western', 'Reality-TV', 'Talk-Show', 'Game-Show'],
  };
  // Cinemeta genre name -> the TMDb genre id whose art and translated name the tile uses
  const CINE_ART = {Action: 28, Adventure: 12, Animation: 16, Comedy: 35, Crime: 80, Documentary: 99, Drama: 18, Family: 10751, Fantasy: 14, History: 36,
    Horror: 27, Mystery: 9648, Romance: 10749, 'Sci-Fi': 878, Thriller: 53, War: 10752, Western: 37, 'Reality-TV': 10764, 'Talk-Show': 10767};
  const IMDB = /^tt\d{5,10}$/;
  const cineType = (m) => (m === 'tv' ? 'series' : 'movie');
  const PAGE = 50;                                  // Cinemeta gives ~50 a page and pages by skip=
  function cineUrl(def, page) {
    const cat = CINE_CATS.includes(def.cat) ? def.cat : 'top';
    const extra = [];
    if (def.q) extra.push('search=' + encodeURIComponent(def.q));
    else {
      if (def.genre) extra.push('genre=' + encodeURIComponent(def.genre));
      if (page > 1) extra.push('skip=' + (page - 1) * PAGE);
    }
    return `${CINE}/catalog/${cineType(def.m)}/${cat}${extra.length ? '/' + extra.join('&') : ''}.json`;
  }
  // a Cinemeta meta -> the TMDb-like row the cards use (id = the IMDb id, cine: true)
  function cineNorm(it, m) {
    const id = String((it && (it.imdb_id || it.id)) || '');
    if (!IMDB.test(id) || !(it.name || it.title)) return null;
    const year = (String(it.releaseInfo || it.year || it.released || '').match(/\d{4}/) || [''])[0];
    const o = {id, imdb: id, cine: true, media_type: m, overview: String(it.description || ''), poster: TN.httpsOnly(it.poster || ''),
      backdrop: TN.httpsOnly(it.background || ''), vote_average: Number(it.imdbRating) || 0, genres: (it.genres || it.genre || []).slice(0, 3),
      runtime: String(it.runtime || ''), trailer: ((it.trailers || [])[0] || {}).source || ((it.trailerStreams || [])[0] || {}).ytId || ''};
    if (m === 'tv') { o.name = it.name || it.title; o.first_air_date = year; } else { o.title = it.name || it.title; o.release_date = year; }
    return o;
  }
  async function cineJson(url) {
    const r = await fetch(url, {credentials: 'omit'});
    if (!r.ok) throw new Error('Cinemeta ' + r.status);
    return r.json();
  }
  async function cinePage(def, page) {
    page = Number(page) || 1;
    const d = await cineJson(cineUrl(def, page));
    const rows = (d.metas || []).map((x) => cineNorm(x, def.m)).filter(Boolean);
    // a search answers once; a list goes on while full pages come
    return {rows, page, pages: !def.q && rows.length >= PAGE - 10 && page < 40 ? page + 1 : page};
  }
  const cineSearch = (m, q) => cinePage({m, v: 'cine', q}, 1).then((r) => r.rows);
  const cineMetaCache = {};
  function cineMeta(m, id) {
    if (!IMDB.test(String(id))) return Promise.reject(new Error('bad id'));
    const k = m + id;
    if (!cineMetaCache[k]) {
      cineMetaCache[k] = cineJson(`${CINE}/meta/${cineType(m)}/${id}.json`).then((d) => d.meta || {});
      cineMetaCache[k].catch(() => { delete cineMetaCache[k]; });
    }
    return cineMetaCache[k];
  }
  // meta.videos -> {season number: [episodes in order]}
  function cineSeasons(meta) {
    const out = {};
    for (const v of (meta && meta.videos) || []) {
      const s = Number(v.season), e = Number(v.episode != null ? v.episode : v.number);
      if (!(s >= 0) || !(e > 0)) continue;
      (out[s] = out[s] || []).push({episode_number: e, name: v.name || v.title || '', air_date: String(v.released || v.firstAired || '').slice(0, 10),
        aired_at: String(v.released || v.firstAired || ''),       // 11.8.1: the whole time, for the viewer's local day (not-aired mark)
        overview: v.overview || v.description || '', still: TN.httpsOnly(v.thumbnail || ''), vote_average: Number(v.rating) || 0,
        runtime: Number(String(v.runtime || '').replace(/\D+/g, '')) || 0});
    }
    for (const k of Object.keys(out)) out[k].sort((a, b) => a.episode_number - b.episode_number);
    return out;
  }
  function cineRoots(m) {
    const y = String(new Date().getFullYear());
    return [['cat_popular', 'star', {cat: 'top'}], ['cat_new', 'sparkles', {cat: 'year', genre: y}], ['cat_featured', 'trophy', {cat: 'imdbRating'}],
            ['cat_family', 'family', {cat: 'top', genre: 'Family'}], ['cat_anim', 'kids', {cat: 'top', genre: 'Animation'}], ['cat_docu', 'film', {cat: 'top', genre: 'Documentary'}],
            ['cat_genres', 'masks', {v: 'cgenres'}], ['cat_years', 'calendar', {v: 'cyears'}]]
      .map(([key, ic, d]) => ({key, ic, def: Object.assign({m, v: 'cine', title: key}, d)}));
  }
  const pageTitle = (def) => (def.title ? t(def.title) : def.name || '');

  // ------------------------------------------------------------- Asian series (4ב4ב): category -> grid -> series -> seasons -> episodes
  // with a TMDb key: TMDb discover by origin country (anime: JP + genre 16); without one: the curated list
  // web/data/asia_series.json (IMDb ids, src/tools/asia_series.py) whose series pages are Cinemeta's (meta videos[])
  const ASIA = {kr: ['cat_ko', {with_origin_country: 'KR', 'vote_count.gte': 5}], cn: ['cat_cn', {with_origin_country: 'CN', 'vote_count.gte': 5}],
                jp: ['cat_jp', {with_origin_country: 'JP', 'vote_count.gte': 5}], anime: ['cat_anime', {with_origin_country: 'JP', with_genres: '16', 'vote_count.gte': 5}]};
  const ASIA_CATS = Object.keys(ASIA);
  const asiaCat = (c) => (ASIA[c] ? c : 'kr');
  const asiaLink = (c) => link({m: 'tv', v: 'asia', c: asiaCat(c)});
  const asiaDef = (c) => Object.assign({m: 'tv', v: 'list', title: ASIA[asiaCat(c)][0]}, disc('tv', ASIA[asiaCat(c)][1]));
  // a curated row -> the key-less catalogue row (poster by IMDb id from the public metahub image store)
  function asiaNorm(r) {
    const id = String((r && r.id) || '');
    if (!IMDB.test(id) || !r.name) return null;
    return {id, imdb: id, cine: true, media_type: 'tv', name: String(r.name), first_air_date: String(r.year || ''), overview: '',
            poster: `https://images.metahub.space/poster/medium/${id}/img`};
  }
  let asiaData = null;
  const asiaList = () => (asiaData = asiaData || fetch('data/asia_series.json').then((r) => {
    if (!r.ok) throw new Error('asia ' + r.status);
    return r.json();
  }).catch((e) => { asiaData = null; throw e; }));
  async function pageAsia(def, ctx) {
    const c = asiaCat(def.c);
    if (TN.hasTmdbKey()) return pageList(asiaDef(c), ctx);
    style();
    head(t(ASIA[c][0]), TN.link('topics', {s: 'asian'}));
    TN.view().insertAdjacentHTML('beforeend', `<p class="hint">${esc(t('cat_keyless'))} <a href="#/services">${esc(t('cat_add_key'))}</a></p>`);
    const g = TN.section(t(ASIA[c][0]));
    const sk = TN.skeleton(8);
    let d;
    try { d = await asiaList(); } catch (e) { if (sk.isConnected) sk.remove(); return failed(ctx); }
    if (!ctx.current()) return;
    if (sk.isConnected) sk.remove();
    const rows = (d[c] || []).map(asiaNorm).filter(Boolean);
    for (const it of rows) g.append(titleCell(it, 'tv', ''));
    if (!rows.length) TN.empty(g, t('cat_empty'));
  }

  // ------------------------------------------------------------- small helpers
  const pool = async (items, n, fn) => {
    const out = new Array(items.length);
    let i = 0;
    await Promise.all(Array.from({length: Math.min(n, items.length)}, async () => {
      while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch (e) { out[k] = null; } }
    }));
    return out;
  };
  let genreNames = {};
  async function genreList(m) {
    const k = m + ':' + TN.lang();
    if (!genreNames[k]) genreNames[k] = TN.tmdb(`/genre/${m}/list`).then((d) => d.genres || []).catch(() => { delete genreNames[k]; return []; });
    return genreNames[k];
  }
  function head(title, back) {
    TN.page('', title);
    const b = TN.view().querySelector('.backbtn');
    if (b && back) b.href = back;
  }
  function style() {
    if (document.getElementById('cat-style')) return;
    const s = document.createElement('style');
    s.id = 'cat-style';
    s.textContent = '.cat-cell{position:relative}.cat-cell>.card{width:100%}' +
      '.cat-fav{position:absolute;top:6px;inset-inline-end:6px;z-index:2;width:34px;height:34px;border-radius:50%;border:0;' +
      'background:rgba(0,0,0,.55);color:#fff;font-size:18px;line-height:34px;cursor:pointer;padding:0}.cat-fav.on{color:gold}' +
      '.cat-fav:focus-visible{outline:3px solid #fff}.cat-more{display:block;margin:20px auto}' +
      '.cat-form{display:flex;gap:8px;margin:0 0 16px;max-width:720px}.cat-form input{flex:1;min-width:0;background:var(--panel);color:var(--text);' +
      'border:1px solid var(--panel2);border-radius:10px;padding:10px 14px;font:inherit;min-height:44px}.cat-form input:focus-visible{outline:3px solid var(--ring)}' +
      // 6.5.1: the sheet has its own padding, theme colours, and the title keeps clear of the round close button (the
      // reserve is on .cat-head, which follows the page direction - the h2 is dir=auto and may run the other way)
      '.cat-sheet{display:grid;grid-template-columns:minmax(120px,220px) 1fr;gap:var(--sp-5);align-items:start;padding:var(--sp-5)}' +
      '.cat-sheet .img{aspect-ratio:2/3;border-radius:var(--r);background:var(--s2) center/cover no-repeat;box-shadow:var(--e2)}' +
      '.cat-sheet .cat-txt{min-width:0}.cat-sheet .cat-head{padding-inline-end:60px;min-height:44px}.cat-sheet h2{margin-top:0}' +
      '@media (max-width:520px){.cat-sheet{grid-template-columns:96px 1fr;gap:var(--sp-4);padding:var(--sp-4)}}.cat-rowcard{flex:0 0 auto;width:var(--card-w,150px)}' +
      '.cat-ep{display:grid;grid-template-columns:160px 1fr;gap:12px;align-items:start;text-align:start;width:100%}' +
      '.cat-ep .img{aspect-ratio:16/9;border-radius:8px;background:#222 center/cover no-repeat}.cat-ep p{margin:4px 0 0;opacity:.85;font-size:.92em}' +
      '.cat-ep .w{color:limegreen}.cat-ep small{opacity:.7}@media (max-width:520px){.cat-ep{grid-template-columns:110px 1fr}}';
    document.head.append(s);
  }
  // a card with a favourite star (a separate button: a button cannot hold another one)
  function titleCell(it, m, extraSub) {
    const kind = it.media_type || m;
    const name = it.title || it.name || '';
    const year = (it.release_date || it.first_air_date || '').slice(0, 4);
    const poster = it.cine ? it.poster || 'icon.png' : it.poster_path ? TN.tmdbImg(it.poster_path, 'w342') : 'icon.png';
    const sub = [year, it.vote_average ? '★ ' + Number(it.vote_average).toFixed(1) : '', extraSub || ''].filter(Boolean).join(' · ');
    const open = it.cine ? (kind === 'tv' ? () => TN.go(link({m: 'tv', v: 'cseasons', id: it.id})) : () => openCine(it))
      : kind === 'tv' ? () => TN.go(link({m: 'tv', v: 'seasons', id: String(it.id)})) : () => TN.openTitle('movie', it.id);
    const cell = document.createElement('div');
    cell.className = 'cat-cell';
    const c = TN.card(poster, name, sub, open, '', '', it.cine ? null : {href: kind === 'tv' ? link({m: 'tv', v: 'seasons', id: String(it.id)}) : '#/title/movie/' + it.id});
    if (it.overview) c.title = it.overview.slice(0, 300);
    // an IMDb id is not a favourite the other devices understand (they keep TMDb ids): no star on key-less rows
    if (it.cine) { cell.append(c); return cell; }
    const favKind = kind === 'movie' ? 'movie' : 'series', label = year ? `${name} (${year})` : name;
    const f = document.createElement('button');
    f.type = 'button';
    if (TN.shell && TN.shell() === 'tv') f.tabIndex = -1;      // a remote: one press per poster (the title page has the favourite button)
    const paint = () => { const on = TN.store.isFav(favKind, it.id); f.className = 'cat-fav' + (on ? ' on' : ''); f.textContent = on ? '★' : '☆';
                          f.title = t(on ? 'cat_fav_rm' : 'cat_fav_add'); f.setAttribute('aria-label', f.title); };
    f.onclick = (e) => {
      e.stopPropagation();
      if (TN.store.isFav(favKind, it.id)) TN.store.removeFav(favKind, it.id);
      else { TN.store.addFav(favKind, it.id, label, ''); if (it.poster_path) TN.store.setArt(favKind, it.id, poster); }
      paint();
    };
    paint();
    cell.append(c, f);
    return cell;
  }
  function tile(href, ic, label, img) {
    const a = document.createElement('a');
    a.className = 'tile';
    a.href = href;
    if (img) {
      a.className = 'card square';
      a.innerHTML = `<div class="img"></div><div class="t" dir="auto">${esc(label)}</div>`;
      TN.paint(a.querySelector('.img'), img);
    } else a.innerHTML = `<span class="ic">${/^[a-z]+$/.test(ic) ? TN.icon(ic) : esc(ic)}</span><b>${esc(label)}</b>`;
    return a;
  }
  function searchForm(m, q) {
    const f = document.createElement('form');
    f.className = 'hubform cat-form';
    f.setAttribute('role', 'search');
    f.innerHTML = `<input type="search" data-sug="${m === 'movie' ? 'movie' : 'tv'}" dir="auto" enterkeyhint="search" class="input" autocomplete="off" aria-label="${esc(t('cat_search'))}" placeholder="${esc(t('cat_q', t(m === 'movie' ? 'cat_movies' : 'cat_series')))}">` +
                  `<button class="btn">${esc(t('cat_search'))}</button>`;
    const inp = f.querySelector('input');
    inp.value = q || '';
    f.onsubmit = (e) => { e.preventDefault(); const v = inp.value.trim(); if (v) TN.go(link({m, v: 'search', q: v})); };
    TN.view().append(f);
    // V7.1 (4ז): the AI search-type picker on the same row, limited to this catalogue's kind (absent = the plain box)
    try { Promise.resolve(TN.provider('aisearch')).then((p) => (p && p.mount ? p.mount(f, {box: 'catalog', scope: m}) : null)).catch(() => {}); } catch (e) { /* the text search stays */ }
    return inp;
  }

  // ------------------------------------------------------------- pages
  // TN.state when the shell has it (ui-redesign 5.8), else the plain message line; action: {label, href | onClick}
  function state(kind, text, action) {
    const box = document.createElement('div');
    TN.view().append(box);
    if (typeof TN.state === 'function') { try { TN.state(box, {kind, title: text, text: '', action}); return box; } catch (e) { box.innerHTML = ''; } }
    box.innerHTML = `<p class="msg">${esc(text)}</p>`;
    if (action) {
      const b = action.href ? Object.assign(document.createElement('a'), {className: 'btn ghost', href: action.href, textContent: action.label})
        : TN.button('btn ghost', action.label, action.onClick);
      box.append(b);
    }
    return box;
  }
  const failed = (ctx) => { if (ctx.current()) state(navigator.onLine === false ? 'offline' : 'error', t('cat_fail'), {label: t('cat_retry'), onClick: () => TN.route()}); };
  // a horizontal row (TN.row of the new shell) of the first titles of a list; nothing when the shell has no rows
  async function previewRow(m, key, def, ctx) {
    if (typeof TN.row !== 'function') return;
    let sc;
    try { sc = TN.row(t(key), {more: link(def), href: link(def)}); } catch (e) { return; }
    if (!sc || !sc.append) return;
    try {
      const r = await fetchPage(def, 1);
      if (!ctx.current()) return;
      for (const it of r.rows.slice(0, 20)) {
        const kind = it.media_type || m;
        if (kind !== 'movie' && kind !== 'tv') continue;
        const cell = titleCell(Object.assign({media_type: kind}, it), m);
        cell.classList.add('cat-rowcard');
        sc.append(cell);
      }
    } catch (e) {}
    if (!sc.children.length) { const h = sc.previousElementSibling; if (h && /^H\d$/.test(h.tagName)) h.remove(); sc.remove(); }
  }
  // episodes the viewer stopped in the middle of / watched last (history rows tv:<id>:<s>:<e>): the newest per show
  function continueRows(m) {
    const seen = new Set(), out = [];
    for (const h of TN.store.history() || []) {
      const k = String((h && h.key) || '').match(m === 'tv' ? /^tv:(\d+|tt\d+):(\d+):(\d+)$/ : /^movie:(\d+|tt\d+)$/);
      if (!k || seen.has(k[1])) continue;
      seen.add(k[1]);
      out.push({id: k[1], s: k[2], e: k[3], label: String(h.label || ''), thumb: TN.httpsOnly(h.thumb || '')});
      if (out.length >= 12) break;
    }
    return out;
  }
  function drawContinue(m) {
    const rows = continueRows(m);
    if (!rows.length || typeof TN.row !== 'function') return;
    let sc;
    try { sc = TN.row(t('cat_continue')); } catch (e) { return; }
    if (!sc || !sc.append) return;
    for (const r of rows) {
      const cine = /^tt/.test(r.id);
      const go = m === 'tv' ? () => TN.go(link({m: 'tv', v: cine ? 'cepisodes' : 'episodes', id: r.id, s: r.s}))
        : cine ? () => openCine({id: r.id, imdb: r.id, cine: true, media_type: 'movie', title: r.label}) : () => TN.openTitle('movie', r.id);
      const c = TN.card(r.thumb || 'icon.png', r.label, m === 'tv' ? `S${String(r.s).padStart(2, '0')}E${String(r.e).padStart(2, '0')}` : '', go, '', '', {href: m === 'tv' ? link({m: 'tv', v: cine ? 'cepisodes' : 'episodes', id: r.id, s: r.s}) : cine ? '' : '#/title/movie/' + r.id});
      c.classList.add('cat-rowcard');
      sc.append(c);
    }
  }
  function menuOf(rows) {
    const box = document.createElement('div');
    box.className = 'menu';
    for (const r of rows) box.append(tile(link(r.def), r.ic, t(r.key)));
    TN.view().append(box);
    return box;
  }
  async function noKey(m, ctx) {
    TN.view().insertAdjacentHTML('beforeend', `<p class="hint">${esc(t('cat_keyless'))} <a href="#/services">${esc(t('cat_add_key'))}</a></p>`);
    menuOf(cineRoots(m)).classList.add('cat-nav');
    drawContinue(m);
    const rows = cineRoots(m);
    await previewRow(m, 'cat_popular', rows[0].def, ctx);
    if (!ctx.current()) return;
    // the Internet Archive classics stay, under the lists
    const g = TN.section(t('cat_classics'));
    const docs = await TN.archive({collection: m === 'movie' ? 'feature_films' : 'classic_tv', rows: 24}).catch(() => []);
    if (!ctx.current()) return;
    if (!docs.length) { if (g.previousElementSibling) g.previousElementSibling.remove(); g.remove(); return; }
    docs.forEach((d) => g.append(TN.card(`https://archive.org/services/img/${encodeURIComponent(d.identifier)}`, d.title, d.year || '', () => TN.openArchive(d))));
  }
  // V9.4: the open metadata index (metaindex.js, #/browse) - hundreds of thousands of titles, with or without a key
  function browseLinks(m) {
    const ty = m === 'movie' ? 'm' : 's';
    const bar = document.createElement('div');
    bar.className = 'chips mi-entry';
    const L = {he: ['קטלוג פתוח', 'אנימה', 'קלאסיקות חופשיות', 'מישראל'], en: ['Open catalogue', 'Anime', 'Free classics', 'From Israel'],
      ru: ['Открытый каталог', 'Аниме', 'Свободная классика', 'Из Израиля']}[TN.lang()] || ['Open catalogue', 'Anime', 'Free classics', 'From Israel'];
    [[L[0], {type: ty}], [L[1], {type: 'a'}], [L[2], {type: 'p'}], [L[3], {type: ty, c: 'IL'}]].forEach(([label, f]) => {
      const a = document.createElement('a');
      a.className = 'chip';
      a.href = '#/browse/' + new URLSearchParams(f);
      a.textContent = label;
      bar.append(a);
    });
    TN.view().append(bar);
    TN.load('metaindex').catch(() => {});   // its strings (mi_*) and the manifest come in the background
  }
  async function pageRoot(m, ctx) {
    style();
    head(t(m === 'movie' ? 'cat_movies' : 'cat_series'));
    searchForm(m);
    if (!TN.hasTmdbKey()) { browseLinks(m); return noKey(m, ctx); }
    // 12.0: the categories are one line (apps.css .cat-nav), the posters follow at once and go on: popular, the best rated,
    // what is on now, Israeli; the open catalogue's links close the page (they stood above every poster)
    const r = roots(m);
    menuOf(r).classList.add('cat-nav');
    drawContinue(m);
    for (const i of m === 'movie' ? [0, 1, 3, 2, 5] : [0, 1, 4, 2, 3]) {
      if (!ctx.current()) return;
      await previewRow(m, r[i].key, r[i].def, ctx);
    }
    if (ctx.current()) browseLinks(m);
  }
  function pageGroup(def) {
    style();
    const g = GROUPS[def.g] ? def.g : 'hebrew';
    head(t('cat_g_' + g), '#/' + (def.m === 'movie' ? 'movies' : 'tv'));
    menuOf(groupRows(g));
  }
  function pageCineGenres(def) {
    const m = def.m;
    head(t('cat_genres'), '#/' + (m === 'movie' ? 'movies' : 'tv'));
    const g = TN.section(t('cat_genres'));
    for (const name of CINE_GENRES[m]) {
      const id = CINE_ART[name];
      g.append(tile(link({m, v: 'cine', cat: 'top', genre: name, name: (id && genreName(id)) || name}), '', (id && genreName(id)) || name,
        id && GENRES.movie.concat(GENRES.tv).includes(id) ? ART + `genre_${id}.png` : 'icon.png'));
    }
  }
  function pageCineYears(def) {
    const m = def.m;
    head(t('cat_years'), '#/' + (m === 'movie' ? 'movies' : 'tv'));
    const g = TN.section(t('cat_years'));
    for (const y of years()) g.append(tile(link({m, v: 'cine', cat: 'year', genre: String(y), name: String(y)}), '', String(y), y <= 2027 ? ART + `year_${y}.png` : 'icon.png'));
  }
  // the key-less title sheet: poster, plot, Play through the sources service (by IMDb id), trailer, search everywhere
  let cineSeq = 0;
  async function openCine(it) {
    style();
    const m = it.media_type === 'tv' ? 'tv' : 'movie';
    const mine = ++cineSeq;                         // 11.11.0: see below
    const draw = (x) => {
      const name = x.title || x.name || '', year = (x.release_date || x.first_air_date || '');
      const meta = [year, x.runtime, x.vote_average ? '★ ' + Number(x.vote_average).toFixed(1) : '', (x.genres || []).join(', ')].filter(Boolean).join(' · ');
      TN.modal(`<div class="cat-sheet"><div class="img"></div><div class="cat-txt"><div class="cat-head"><h2 dir="auto">${esc(name)}</h2></div><p class="hint" dir="auto">${esc(meta)}</p>` +
        `<p dir="auto">${esc(x.overview || '')}</p><div class="actions" id="cat_acts"></div></div></div>`);
      const sheet = document.getElementById('cat_acts');
      if (!sheet) return;
      TN.paint(sheet.closest('.cat-sheet').querySelector('.img'), x.poster || 'icon.png');
      const play = TN.button('btn', '▶ ' + t('cat_play'), async () => {
        const svc = await TN.provider('sources').catch(() => null);
        const q = {type: m, id: x.id, imdb: x.id, title: name, original: name, year: String(year).slice(0, 4)};
        if (svc && typeof svc.open === 'function') return svc.open(q);
        TN.closeModal(); TN.doSearch(name);
      });
      play.setAttribute('data-autofocus', '');
      sheet.append(play);
      if (/^[A-Za-z0-9_-]{11}$/.test(x.trailer || '')) {
        sheet.append(TN.button('btn ghost', t('cat_trailer'), async () => {
          // 6.7.5: the trailer plays in YouTube's official embedded player inside our own player window (the embed
          // contract of player.open); the YouTube sheet of the app only when the player module did not load
          const title = name + ' - ' + t('cat_trailer');
          const pl = await TN.provider('player').catch(() => null);
          if (pl && pl.open) return pl.open({embed: {kind: 'youtube', id: x.trailer}, url: '', title, resumeKey: 'yt:' + x.trailer, back: () => { if (TN.closeModal) TN.closeModal(); }});
          const Y = await TN.provider('yt').catch(() => null);
          if (Y && Y.play) Y.play({id: x.trailer, title});
        }));
      }
      sheet.append(TN.button('btn ghost', t('cat_all_sources'), () => { TN.closeModal(); TN.doSearch(name); }));
      play.focus();
    };
    draw(it);
    try {
      const full = cineNorm(await cineMeta(m, it.id), m);
      // 11.11.0: the full meta of a title came late into the sheet of ANOTHER title opened meanwhile (closed A, opened B:
      // A's plot, poster and Play replaced B's) - only the sheet this call opened is drawn again
      if (full && mine === cineSeq && document.getElementById('cat_acts')) draw(Object.assign({}, it, full));
    } catch (e) {}
  }
  function pageGenres(def, ctx) {
    const m = def.m;
    head(t('cat_genres'), '#/' + (m === 'movie' ? 'movies' : 'tv'));
    const g = TN.section(t('cat_genres'));
    return genreList(m).then((list) => {
      if (!ctx.current()) return;
      const names = Object.fromEntries(list.map((x) => [x.id, x.name]));
      const ids = list.length ? list.map((x) => x.id) : GENRES[m];
      for (const id of ids) {
        const name = names[id] || genreName(id);
        if (!name) continue;
        const img = GENRES[m].includes(id) ? ART + `genre_${id}.png` : 'icon.png';
        g.append(tile(link(genreDef(m, id, name)), '', name, img));
      }
    });
  }
  function pageLangs(def) {
    const m = def.m;
    head(t('cat_langs'), '#/' + (m === 'movie' ? 'movies' : 'tv'));
    const g = TN.section(t('cat_langs'));
    for (const c of LANGS) g.append(tile(link(langDef(m, c)), '', t('cat_l_' + c), ART + `lang_${c}.png`));
  }
  function pageYears(def) {
    const m = def.m;
    head(t('cat_years'), '#/' + (m === 'movie' ? 'movies' : 'tv'));
    const g = TN.section(t('cat_years'));
    const art = (y) => (y <= 2027 ? ART + `year_${y}.png` : 'icon.png');
    for (const y of years()) g.append(tile(link(yearDef(m, y)), '', String(y), art(y)));
  }
  async function pageList(def, ctx) {
    style();
    const m = def.m;
    head(pageTitle(def), '#/' + (m === 'movie' ? 'movies' : 'tv'));
    const g = TN.section(pageTitle(def));
    const sk = TN.skeleton(8);
    const gl = def.v === 'cine' ? [] : await genreList(m);
    const gname = Object.fromEntries(gl.map((x) => [x.id, x.name]));
    let page = 0, pages = 1, busy = false, io = null;
    // 11.8.0: TMDb pages shift while one scrolls (popularity changes between two requests): the same title came twice
    // in the grid (two cards, two favourite stars). Each title once
    const shown = new Set();
    const more = TN.button('btn ghost cat-more', t('cat_more'), () => next());
    more.hidden = true;
    TN.view().append(more);
    async function next() {
      if (busy || page >= pages || !ctx.current()) return;
      busy = true;
      const had = document.activeElement === more ? g.lastElementChild : null;
      let fresh = 0;
      more.disabled = true;
      try {
        const r = await fetchPage(def, page + 1);
        if (!ctx.current()) return;
        page = r.page;
        pages = r.pages;
        if (sk.isConnected) sk.remove();
        if (page === 1 && !r.rows.length) { g.insertAdjacentHTML('afterend', `<p class="msg">${esc(t('cat_empty'))}</p>`); }
        let n = 0;
        for (const it of r.rows) {
          const kind = it.media_type || m;
          if (kind !== 'movie' && kind !== 'tv') continue;
          if (shown.has(kind + ':' + it.id)) continue;
          shown.add(kind + ':' + it.id);
          fresh++;
          // V10 U5: a slow television gets the next page one line of the grid per picture, so a held arrow does not stop
          if (g.children.length > 20 && n && n % 6 === 0 && document.documentElement.classList.contains('lite')) { await new Promise((ok) => { requestAnimationFrame(() => setTimeout(ok, 0)); setTimeout(ok, 250); }); if (!ctx.current()) return; }
          n++;
          g.append(titleCell(Object.assign({media_type: kind}, it), m, it.cine ? '' : (it.genre_ids || []).slice(0, 2).map((id) => gname[id] || genreName(id)).filter(Boolean).join(', ')));
        }
      } finally {
        busy = false;
        more.disabled = false;
        more.hidden = page >= pages;
        // a remote standing on "more": the new titles went in above it, the focus goes to the first of them
        if (had && had.nextElementSibling && (document.activeElement === more || document.activeElement === document.body)) { const c = had.nextElementSibling, f = c.matches('a,button') ? c : c.querySelector('a,button'); if (f) f.focus(); }
        if (page >= pages && io) io.disconnect();
      }
      // 11.8.0: a page whose titles were all shown already added nothing: "more" stayed where it was in view, the
      // observer (it fires on a change only) never asked again and the endless list stopped - the next page now
      if (page > 1 && !fresh && page < pages && ctx.current()) setTimeout(() => { next().catch(() => {}); }, 0);
    }
    try { await next(); } catch (e) { if (sk.isConnected) sk.remove(); more.hidden = true; return failed(ctx); }
    if ('IntersectionObserver' in window && ctx.current() && page < pages) {
      io = new IntersectionObserver((es) => { if (!ctx.current()) return io.disconnect(); if (es.some((e) => e.isIntersecting)) next().catch(() => {}); },
                                    {rootMargin: '600px'});
      io.observe(more);
    }
  }

  // series / movie search: TMDb titles of that kind, then the Telegram files the engine finds for the same text
  // (series: files that state an episode; movies: files that do not) - default.py search()
  const EP_RE = /(?:^|[^a-z0-9])(?:s\d{1,2}[ ._-]?e\d{1,3}|\d{1,2}x\d{2,3}|(?:ep|episode|серия|פרק)[ ._-]?\d{1,3})(?![0-9])/i;
  function statesEpisode(label) {
    const em = self.EPMATCH || self.epmatch;
    if (em && typeof em.parse === 'function') {
      try { const p = em.parse(label); return Array.isArray(p) ? p[1] != null : !!(p && p.episode != null); } catch (e) {}
    }
    return EP_RE.test(label || '');
  }
  async function pageSearch(def, ctx) {
    style();
    const m = def.m, q = String(def.q || '').trim();
    head(q || t('cat_search'), '#/' + (m === 'movie' ? 'movies' : 'tv'));
    searchForm(m, q);
    if (!q) return;
    try { TN.store.addSearch(q); } catch (e) {}
    // 6.7.6: Telegram is always the first group of a result list; its best three files show, the rest wait behind
    // one clear button ("show N more from Telegram")
    const tgBox = document.createElement('div');
    TN.view().append(tgBox);
    const g = TN.section(t(m === 'movie' ? 'cat_movies' : 'cat_series'));
    const tgWork = (async () => {
      const p = await TN.provider('tgsearch');
      if (!p || !TN.providerOn('tgsearch') || typeof p.search !== 'function') return;
      if (!(self.EPMATCH || self.epmatch)) await TN.load('epmatch').catch(() => {});
      const rows = (await p.search(q, {limit: 60}) || []).filter((r) => statesEpisode(r.title || r.sub || '') === (m === 'tv')).slice(0, 30);
      if (!ctx.current() || !rows.length) return;
      // (the group joins above the titles: a viewer who already scrolled keeps the place)
      const sc = document.scrollingElement || document.documentElement, y0 = sc ? sc.scrollTop : 0;
      tgBox.innerHTML = `<h2 class="grp_h">${esc(t('cat_tg'))} <small>${rows.length}</small></h2><div class="grid"></div>`;
      const grid = tgBox.lastChild, TOP = 3;
      const cardOf = (r) => TN.card(r.img || 'icon.png', r.title || '', r.sub || '', () => r.open && r.open(), 'wide');
      const cells = rows.map(cardOf);
      cells.slice(0, TOP).forEach((c) => grid.append(c));
      if (rows.length > TOP) {
        let open = false;
        const b = TN.button('morebtn', t('cat_grp_more', rows.length - TOP, t('cat_tg')), () => {
          open = !open;
          if (open) cells.slice(TOP).forEach((c) => grid.append(c)); else cells.slice(TOP).forEach((c) => c.remove());
          b.textContent = open ? t('cat_grp_less') : t('cat_grp_more', rows.length - TOP, t('cat_tg'));
          b.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
        b.setAttribute('aria-expanded', 'false');
        tgBox.append(b);
      }
      if (sc && y0 > 0) { try { sc.scrollTop = y0 + tgBox.offsetHeight; } catch (e) { /* the place is not kept */ } }
    })().catch(() => {});
    let rows = [], bad = false;
    // 11.8.0: a search that failed (offline, TMDb down) said "nothing found"; now the catalogue's error with Retry
    try { rows = TN.hasTmdbKey() ? (await TN.tmdb(`/search/${m}`, {query: q})).results || [] : await cineSearch(m, q); } catch (e) { bad = true; }
    if (!ctx.current()) return;
    if (bad) failed(ctx);
    else if (!rows.length) TN.empty(g, t('cat_empty'));
    for (const it of rows) g.append(titleCell(Object.assign({media_type: m}, it), m));
    await tgWork;
  }

  async function pageSeasons(def, ctx, show) {
    style();
    const id = String(def.id || '');
    if (!/^\d+$/.test(id)) throw new Error('bad id');
    head('…', '#/tv');
    const sk = TN.skeleton(6);
    try { show = show || await TN.tmdb('/tv/' + id); } catch (e) { sk.remove(); return failed(ctx); }
    if (!ctx.current()) return;
    sk.remove();
    retitle(show.name || '');
    const acts = document.createElement('div');
    acts.className = 'actions';
    acts.append(TN.favButton({kind: 'series', id: Number(id), label: show.name || '', extra: '', img: show.poster_path ? TN.tmdbImg(show.poster_path) : ''}),
                TN.button('btn ghost', 'ⓘ ' + t('cat_details'), () => TN.openTitle('tv', id)),
                TN.button('btn ghost', t('cat_all_sources'), () => TN.doSearch(show.name || '')));
    TN.view().append(acts);
    if (show.overview) TN.view().insertAdjacentHTML('beforeend', `<p class="hint" dir="auto">${esc(show.overview)}</p>`);
    // 11.13.0: by the language TMDb was asked in (the content language may differ from the app's), as app.js pageTitle does
    else if ((typeof TN.tmdbLang === 'function' ? TN.tmdbLang() : TN.lang()) !== (typeof TN.tmdbLang === 'function' ? 'en-US' : 'en')) {
      // 11.11.0: no plot in the viewer's language (TMDb answers an empty one): the English plot, in the same place
      const pe = document.createElement('p');
      pe.className = 'hint'; pe.dir = 'auto';
      TN.view().append(pe);
      TN.tmdb('/tv/' + id, {language: 'en-US'}).then((x) => { if (x && x.overview && pe.isConnected) pe.textContent = x.overview; else if (!(x && x.overview)) pe.remove(); }, () => pe.remove());
    }
    const g = TN.section(t('cat_seasons'));
    const showPoster = show.poster_path ? TN.tmdbImg(show.poster_path) : 'icon.png';
    // 11.8.0: the specials (season 0) after the numbered seasons, as on the key-less page (TMDb lists them first, so a
    // remote landed on "Specials" before season 1); a season with no year has no dangling " · "
    const seasons = (show.seasons || []).slice().sort((a, b) => (a.season_number === 0) - (b.season_number === 0) || a.season_number - b.season_number);
    const airO = {last: AIR ? AIR.lastOf(show) : null};
    for (const s of seasons) {
      if (s.season_number === 0 && !s.episode_count) continue;
      const name = s.name || `${t('cat_season')} ${s.season_number}`;
      // 11.8.1: a season that has not aired yet: dimmed, "Airs <day>" in place of the count (it still opens)
      const off = !!AIR && AIR.season(s, airO);
      const a = TN.card(s.poster_path ? TN.tmdbImg(s.poster_path) : showPoster, name, off ? AIR.text(AIR.day(s.air_date), true)
                        : s.episode_count ? [s.episode_count, (s.air_date || '').slice(0, 4)].filter(Boolean).join(' · ') : '',
                        () => TN.go(link({m: 'tv', v: 'episodes', id, s: String(s.season_number)})));
      if (off) a.classList.add('unaired');
      g.append(a);
    }
    if (!g.children.length) TN.empty(g, t('cat_empty'));
  }

  // Hebrew interface: episodes TMDb has no Hebrew text for get the English text, translated once through the
  // household's AI key (Gemini or Claude, ai.js) (kept in this browser), else shown in English - default.py hebrew_plots()
  const PLOTS = 'cat_plots_he';
  function geminiKey() {                           // (any AI key: Gemini or Claude)
    const s = TN.settings.synced() || {};
    return String(TN.settings.get('gemini_key', '') || s.gemini_key || TN.settings.get('claude_key', '') || s.claude_key || '').trim();
  }
  // the build's own way (default.py translate_he): Google's public translate endpoint, one text a request, no key.
  // Used when there is no AI key; null when it does not answer (the English text is shown then).
  async function gtx(texts) {
    const out = [];
    for (const text of texts) {
      try {
        const r = await fetch('https://translate.googleapis.com/translate_a/single?' + new URLSearchParams({client: 'gtx', sl: 'en', tl: 'iw', dt: 't', q: String(text).slice(0, 1800)}),
          {credentials: 'omit'});
        if (!r.ok) return null;
        const j = await r.json();
        const he = ((j && j[0]) || []).map((p) => (p && p[0]) || '').join('').trim();
        if (!he) return null;
        out.push(he);
      } catch (e) { return null; }
    }
    return out;
  }
  // 6.7: through ai.js - Gemini or Claude (each the other's fallback), numbered lines; null when no AI answers
  async function aiPlots(texts) {
    const A = (typeof self !== 'undefined' ? self : globalThis).TNAI;
    if (!A || !A.keys().any) return null;
    try {
      const out = await A.translateLines(texts.map((x) => String(x).replace(/\s*\n+\s*/g, ' ')), 'he', {strict: true, perLine: 400, fast: true});
      return out.length === texts.length && out.every((x) => typeof x === 'string' && x.trim()) ? out : null;
    } catch (e) { return null; }
  }
  async function hebrewPlots(tvId, s, season, translate) {
    if (TN.lang() !== 'he' || (season.episodes || []).every((e) => e.overview)) return {plots: {}, tr: false};
    const key = `${tvId}:${s}`, cache = TN.get(PLOTS, {}) || {};
    if (cache[key]) return {plots: cache[key], tr: true};
    let en;
    try { en = await TN.tmdb(`/tv/${tvId}/season/${s}`, {language: 'en-US'}); } catch (e) { return {plots: {}, tr: false}; }
    const have = new Set((season.episodes || []).filter((e) => e.overview).map((e) => e.episode_number));
    const todo = (en.episodes || []).filter((e) => e.overview && !have.has(e.episode_number));
    const plots = Object.fromEntries(todo.map((e) => [e.episode_number, e.overview]));
    const gk = geminiKey();
    if (!todo.length) return {plots, tr: false};
    const texts = todo.map((e) => e.overview);
    const out = translate ? await translate(texts, gk) : (gk && await aiPlots(texts)) || await gtx(texts.slice(0, 40)).then((a) => (a && a.length === texts.length ? a : null));
    if (!out) return {plots, tr: false};
    todo.forEach((e, i) => { plots[e.episode_number] = out[i]; });
    cache[key] = plots;
    const keys = Object.keys(cache);
    TN.put(PLOTS, keys.length > 400 ? Object.fromEntries(keys.slice(-300).map((k) => [k, cache[k]])) : cache);
    return {plots, tr: true};
  }
  // the page's name once it is known: the heading, the phone's top bar (it stayed on "…") and the browser tab
  function retitle(text) {
    const h = TN.view().querySelector('h1'), p = document.getElementById('ptitle');
    if (h) h.textContent = text;
    if (p) p.textContent = text;
    if (text) document.title = text + ' · BN Stream';
  }
  const epKey = (id, s, e) => `tv:${id}:${s}:${e}`;
  // one row of an episode list: still, "1x05. name", date / runtime / rating, the watched mark (green dot + date), the plot
  // 11.8.1: o.air = {off, day}: an episode that has not aired yet is dimmed (class unaired, the root's --unaired-dim) and
  // says "Airs <day>" in place of the bare date
  // 11.14.1 (owner): "If the video does not exist anywhere yet, there is no need for a search button." Such a row is no
  // longer a button (it was one that showed a toast): a plain block with the same still, name, day and plot, no press,
  // not in the remote's focus order (Down past the last aired row scrolls the page on to it). The same whether the
  // dimming is on or off (the switch only changes the look). No mark (unknown day, no TN.air) = a Play row as before
  function episodeRow(o) {
    const e = o.e, h = o.h, off = !!(o.air && o.air.off && AIR);
    const b = document.createElement(off ? 'div' : 'button');
    b.className = 'hrow cat-ep' + (off ? ' unaired' : '');
    b.innerHTML = '<div class="img"></div><div>' +
      `<b dir="auto">${h ? `<span class="w" title="${esc(t('cat_watched'))}">● </span>` : ''}${esc(`${o.s}x${String(e.episode_number).padStart(2, '0')}. ${e.name || ''}`)}</b>` +
      `<br><small>${esc([off ? AIR.text(o.air.day) : e.air_date || '', e.runtime ? e.runtime + "'" : '', e.vote_average ? '★ ' + Number(e.vote_average).toFixed(1) : '',
                         h ? `${t('cat_watched')} ${h.when || ''}` : ''].filter(Boolean).join(' · '))}</small>` +
      (o.plot ? `<p dir="auto">${esc(o.plot)}${o.tr ? ` <small>(${esc(t('cat_plot_tr'))})</small>` : ''}</p>` : '') + '</div>';
    TN.paint(b.querySelector('.img'), o.still);
    if (off) return b;                              // 11.14.1: its text is read as it is (no label on a plain block)
    if (h) b.setAttribute('aria-label', `${o.s}x${e.episode_number} ${e.name || ''} - ${t('cat_watched')}`);
    b.onclick = o.play;
    return b;
  }
  // 11.8.1: the marks of one season's episodes (TMDb: by the show's last aired episode too)
  const airMarks = (eps, s, show, key) => (AIR ? AIR.episodes(eps.map((e) => ({n: e.episode_number, date: key ? e[key] || e.air_date : e.air_date})),
    {season: Number(s), last: show && AIR.lastOf(show)}) : eps.map(() => ({off: false, day: ''})));
  async function playEpisode(show, id, s, e) {
    const svc = await TN.provider('sources').catch(() => null);
    const q = {type: 'tv', id: String(id), title: show.name || '', original: show.original_name || '', season: Number(s), episode: Number(e.episode_number),
               year: (show.first_air_date || '').slice(0, 4), imdb: (show.external_ids || {}).imdb_id || ''};
    if (svc && typeof svc.open === 'function') return svc.open(q);
    if (svc && typeof svc.pick === 'function') return svc.pick(q);
    TN.openTitle('tv', id);
  }
  async function pageEpisodes(def, ctx) {
    style();
    const id = String(def.id || ''), s = String(def.s || '');
    if (!/^\d+$/.test(id) || !/^\d+$/.test(s)) throw new Error('bad id');
    head('…', link({m: 'tv', v: 'seasons', id}));
    const sk = TN.skeleton(6);
    let show, season;
    try {
      show = await TN.tmdb('/tv/' + id, {append_to_response: `season/${s},external_ids`});
      season = show['season/' + s];
      if (!season || !season.episodes) season = await TN.tmdb(`/tv/${id}/season/${s}`);
    } catch (e) { sk.remove(); return failed(ctx); }
    if (!ctx.current()) return;
    retitle(`${show.name || ''} · ${season.name || t('cat_season') + ' ' + s}`);
    if (typeof window !== 'undefined' && window.TNCine && show.backdrop_path) TNCine.art(TN.tmdbImg(show.backdrop_path, 'w1280'), 'page');
    const seen = Object.fromEntries((TN.store.history() || []).filter((h) => h && h.key).map((h) => [h.key, h]));
    const draw = (plots, tr) => {
      sk.remove();
      const old = TN.view().querySelector('.cat-eps');
      // 11.8.0: the translated plots come seconds later and the list is drawn again: a remote standing on an episode
      // lost its place (the focus fell to the page); it goes back to the same row
      const a = document.activeElement, at = old && a && old.contains(a) ? Array.prototype.indexOf.call(old.children, a.closest('.cat-ep')) : -1;
      if (old) old.remove();
      const list = document.createElement('div');
      list.className = 'hlist cat-eps';
      const still = (e) => (e.still_path ? TN.tmdbImg(e.still_path, 'w300') : show.backdrop_path ? TN.tmdbImg(show.backdrop_path, 'w300') : 'icon.png');
      const eps = season.episodes || [], marks = airMarks(eps, s, show);
      eps.forEach((e, i) => {
        list.append(episodeRow({id, s, e, h: seen[epKey(id, s, e.episode_number)], plot: e.overview || plots[e.episode_number] || '',
          tr: !e.overview && tr && !!plots[e.episode_number], still: still(e), air: marks[i], play: () => playEpisode(show, id, s, e)}));
      });
      if (!list.children.length) list.innerHTML = `<p class="msg">${esc(t('cat_empty'))}</p>`;
      TN.view().append(list);
      // 11.14.1: a not-aired row takes no focus: the nearest Play row above it (else below) gets it back
      const rows = Array.prototype.slice.call(list.children), can = (x) => !!x && /^button$/i.test(x.tagName);
      const back = at >= 0 ? (can(rows[at]) ? rows[at] : rows.slice(0, at).reverse().find(can) || rows.slice(at).find(can)) : null;
      if (back) { if (TN.focus) TN.focus(back); else back.focus(); }
    };
    draw({}, false);
    const {plots, tr} = await hebrewPlots(id, s, season);
    if (ctx.current() && Object.keys(plots).length) draw(plots, tr);
  }
  async function pageKukhnya(def, ctx) {
    head(t('cat_kukhnya'), '#/tv');
    const res = await TN.tmdb('/search/tv', {query: 'Кухня', first_air_date_year: '2012', language: 'ru-RU'});
    const hit = (res.results || []).find((r) => r.original_language === 'ru');
    if (!ctx.current()) return;
    if (!hit) { TN.view().insertAdjacentHTML('beforeend', `<p class="msg">${esc(t('cat_empty'))}</p>`); return; }
    return pageSeasons({id: String(hit.id)}, ctx);
  }


  // ------------------------------------------------------------- key-less series pages (Cinemeta ids)
  async function pageCineSeasons(def, ctx) {
    style();
    const id = String(def.id || '');
    if (!IMDB.test(id)) throw new Error('bad id');
    head('…', '#/tv');
    const sk = TN.skeleton(6);
    let meta;
    try { meta = await cineMeta('tv', id); } catch (e) { sk.remove(); return failed(ctx); }
    if (!ctx.current()) return;
    sk.remove();
    const show = cineNorm(meta, 'tv') || {name: '', id};
    retitle(show.name || '');
    const acts = document.createElement('div');
    acts.className = 'actions';
    acts.append(TN.button('btn ghost', 'ⓘ ' + t('cat_details'), () => openCine(show)), TN.button('btn ghost', t('cat_all_sources'), () => TN.doSearch(show.name || '')));
    TN.view().append(acts);
    if (show.overview) TN.view().insertAdjacentHTML('beforeend', `<p class="hint" dir="auto">${esc(show.overview)}</p>`);
    const g = TN.section(t('cat_seasons'));
    const by = cineSeasons(meta);
    const nums = Object.keys(by).map(Number).sort((a, b) => (a === 0) - (b === 0) || a - b);
    for (const n of nums) {
      // 11.8.1: a season none of whose episodes has aired yet: dimmed, "Airs <day of its first episode>"
      const mk = airMarks(by[n], n, null, 'aired_at'), off = mk.length > 0 && mk.every((x) => x.off);
      const c = TN.card(show.poster || 'icon.png', n === 0 ? t('cat_specials') : `${t('cat_season')} ${n}`, off ? AIR.text(mk[0].day, true) : [by[n].length, (by[n][0].air_date || '').slice(0, 4)].filter(Boolean).join(' · '),   // 11.8.0: no dangling " · " 
        () => TN.go(link({m: 'tv', v: 'cepisodes', id, s: String(n)})));
      if (off) c.classList.add('unaired');
      g.append(c);
    }
    if (!g.children.length) TN.empty(g, t('cat_empty'));
  }
  async function pageCineEpisodes(def, ctx) {
    style();
    const id = String(def.id || ''), s = String(def.s || '');
    if (!IMDB.test(id) || !/^\d+$/.test(s)) throw new Error('bad id');
    head('…', link({m: 'tv', v: 'cseasons', id}));
    const sk = TN.skeleton(6);
    let meta;
    try { meta = await cineMeta('tv', id); } catch (e) { sk.remove(); return failed(ctx); }
    if (!ctx.current()) return;
    sk.remove();
    const show = cineNorm(meta, 'tv') || {name: '', id};
    retitle(`${show.name || ''} · ${Number(s) === 0 ? t('cat_specials') : t('cat_season') + ' ' + s}`);
    if (typeof window !== 'undefined' && window.TNCine && show.backdrop) TNCine.art(show.backdrop, 'page');
    const eps = cineSeasons(meta)[Number(s)] || [];
    const seen = Object.fromEntries((TN.store.history() || []).filter((h) => h && h.key).map((h) => [h.key, h]));
    const list = document.createElement('div');
    list.className = 'hlist cat-eps';
    const marks = airMarks(eps, s, null, 'aired_at');          // 11.8.1: the not-aired mark
    eps.forEach((e, i) => list.append(episodeRow({id, s, e, h: seen[epKey(id, s, e.episode_number)], plot: e.overview, tr: false, still: e.still || show.backdrop || show.poster || 'icon.png',
      air: marks[i], play: () => playEpisode({name: show.name, original_name: show.name, first_air_date: show.first_air_date, external_ids: {imdb_id: id}}, id, s, e)})));
    if (!list.children.length) list.innerHTML = `<p class="msg">${esc(t('cat_empty'))}</p>`;
    TN.view().append(list);
  }
  // ------------------------------------------------------------- routing
  function parse(ctx, arg) {
    // the raw rest of the hash, so an encoded '&' in a search stays inside its value
    const raw = ctx && ctx.rest && ctx.rest.length ? ctx.rest.join('/') : String(arg || '');
    const p = Object.fromEntries(new URLSearchParams(raw));
    p.m = p.m === 'tv' ? 'tv' : 'movie';
    return p;
  }
  const VIEWS = {list: pageList, cine: pageList, genres: pageGenres, langs: pageLangs, years: pageYears, search: pageSearch, group: pageGroup,
                 cgenres: pageCineGenres, cyears: pageCineYears, asia: pageAsia, cseasons: pageCineSeasons, cepisodes: pageCineEpisodes,
                 seasons: (d, c) => pageSeasons(d, c), episodes: pageEpisodes, kukhnya: pageKukhnya};
  // the lists that need the TMDb key; without one the same address shows the key-less root instead of an error
  const NEED_KEY = ['list', 'genres', 'langs', 'years', 'group', 'seasons', 'episodes', 'kukhnya'];
  TN.registerPage('movies', (arg, ctx) => pageRoot('movie', ctx));
  TN.registerPage('tv', (arg, ctx) => pageRoot('tv', ctx));
  TN.registerPage('catalog', (arg, ctx) => {
    const d = parse(ctx, arg);
    const v = VIEWS[d.v] ? d.v : 'list';
    if (v === 'list' && !okPath(d.path)) return pageRoot(d.m, ctx);
    if (NEED_KEY.includes(v) && !TN.hasTmdbKey()) return pageRoot(d.m, ctx);
    return VIEWS[v](d, ctx);
  });
  TN.registerProvider('catalog', {kinds: [], label: 'Catalog', roots, groupRows, GROUPS, link, fetchPage, query, years, hebrewPlots, statesEpisode,
                                  genreDef, langDef, yearDef, GENRES, LANGS, FIRST_YEAR, continueRows,
                                  ASIA_CATS, asiaLink, asiaDef, asiaNorm, cineUrl, cineNorm, cinePage, cineSearch, cineMeta, cineSeasons, cineRoots, openCine, CINE_GENRES});
  // the title sheet's Play button and the history resume come from sources.js (TN.addTitleAction): load it with the
  // catalogue, so a film opened on a fresh page has its Play button
  TN.load('sources').catch(() => {});
})(self.TN);
