'use strict';
// TeleNova web, WP-8: hub search (plan rows 2 and 15) - the build's providers.run_search / rank on the web.
// #/hub: search box, recent searches, the topics and YouTube tiles.  #/search/<q>: every 'search' provider in parallel,
// each section drawn as soon as its provider answers (12 s each at most), ranked like providers.rank; a "best
// matches" row on top mixes the exact hits of all providers. "S01E02" / "עונה 1 פרק 2" in the query is parsed and
// passed on ({season, episode, show}).
// Providers registered here: tmdb (key-less: Cinemeta through catalog.js), archive, dailymotion (+ live / radio from app.js when
// WP-7's modules are absent). 6.7.5: Dailymotion plays INSIDE our own player through Dailymotion's official embedded
// player (embedplay.js -> player.open({embed})): no stream address is read and nothing opens dailymotion.com.
// A link pasted into the search box (t.me, YouTube, Dailymotion, archive.org) opens directly.
(function (TN) {
  if (!TN) return;
  // V10 U3: the new interface is on (theme.js sets <html data-ui="v10"> from the flag ui_v10); off = the 9.4.9 behaviour
  const v10 = () => document.documentElement.getAttribute('data-ui') === 'v10';
  TN.i18n.add({
    he: {hub_f_movie: 'סרטים', hub_f_tv: 'סדרות', hub_f_file: 'קבצים', hub_f_tor: 'טורנט', hub_tor: 'טורנט', hub_tor_ready: 'מוכן לניגון', hub_tor_seeds: '%s משתפים', hub_tor_more: 'הצגת כל %s הטורנטים', hub_tor_ep: 'מוצגים קבצים של עונה %s פרק %s. לכל פרק אחר: דף הסדרה, או חיפוש כמו S02E05', hub_f_lab: 'סינון התוצאות', hub_f_q4k: '4K', hub_f_fhd: '1080p ומעלה', hub_still: 'עדיין מחפש: %s', hub_and: '%s ועוד %s', hub_all_done: 'נבדקו %s מקורות · %s תוצאות', hub_links: 'קישורים לניגון', hub_eps: 'עונות ופרקים', hub_hisfiles: 'הצגת %s הקבצים שנמצאו',
      hub_t_tv: 'סדרה', hub_t_movie: 'סרט', hub_people: 'שחקנים ואנשים', hub_videos: 'סרטונים', hub_files: 'הקבצים שנמצאו, לפי סדרה וסרט', hub_files_open: 'הצגת כל %s הקבצים', hub_files_close: 'סגירת הקבצים', hub_nfiles: '%s קבצים', hub_nfile1: 'קובץ אחד', hub_files_other: 'קבצים נוספים', hub_titles_more: 'עוד %s סרטים וסדרות', hub_he_sub: 'כתוביות עברית', hub_best: 'ההתאמות הטובות ביותר', hub_titles: 'סרטים וסדרות', hub_ia: 'ארכיון האינטרנט', hub_dm: 'Dailymotion', hub_live: 'ערוצים',
      hub_radio: 'רדיו', hub_topics: 'אקטואליה וידע', hub_srcs: 'מקורות שנבדקו', hub_src_off: 'לא מחובר – לחצו לחיבור', hub_src_late: 'לא ענה', hub_src_none: 'אין', hub_none: 'לא נמצא כלום.', hub_fail: 'המקורות לא ענו. כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.', hub_ep: 'מחפש: %s', hub_wait: 'מחפש ב-%s מקורות...',
      hub_yt_need: 'YouTube: צריך מפתח או עוזר כדי לחפש גם שם.', hub_dm_open: 'פתיחה ב-Dailymotion', hub_dm_wait: 'טוען את הסרטון...',
      hub_dm_fail: 'הסרטון של Dailymotion לא נפתח בנגן. נסו תוצאה אחרת.', hub_dm_pid: 'Dailymotion לא מאפשר לנגן את הסרטון הזה כאן בלי Player ID, שזמין רק ללקוחות העסקיים שלו. בחרו מקור אחר.', hub_tg: 'חיפוש בטלגרם', hub_yt: 'YouTube', hub_live_tile: 'טלוויזיה חיה',
      hub_radio_tile: 'רדיו', hub_movies: 'סרטים', hub_series: 'סדרות', hub_more: 'עוד מקומות לחפש בהם', hub_all: 'הכול', hub_recent: 'חיפושים אחרונים',
      hub_grp_more: 'הצג עוד %s מ-%s', hub_grp_less: 'הצג פחות', hub_hidden_failed: 'הוסתרו %s קישורים שנמצאו שבורים', hub_hidden_junk: 'הוסתרו %s תוצאות שאינן התוכן המלא (טריילרים, קטעים, חדשות, ביקורות)', hub_show_hidden: 'הצג מוסתרות (%s)', hub_retry: 'חיפוש חוזר', hub_paste: 'קישור שהודבק נפתח ישר (t.me, YouTube, archive.org).'},
    en: {hub_f_movie: 'Movies', hub_f_tv: 'Series', hub_f_file: 'Files', hub_f_tor: 'Torrent', hub_tor: 'Torrent', hub_tor_ready: 'Ready to play', hub_tor_seeds: '%s seeds', hub_tor_more: 'Show all %s torrents', hub_tor_ep: 'Shown: season %s episode %s. For another episode open the series page, or search like S02E05', hub_f_lab: 'Filter the results', hub_f_q4k: '4K', hub_f_fhd: '1080p and up', hub_still: 'Still searching: %s', hub_and: '%s and %s more', hub_all_done: '%s sources searched · %s results', hub_links: 'Links to play', hub_eps: 'Seasons and episodes', hub_hisfiles: 'Show the %s files found',
      hub_t_tv: 'Series', hub_t_movie: 'Film', hub_people: 'People', hub_videos: 'Videos', hub_files: 'Files found, by series and film', hub_files_open: 'Show all %s files', hub_files_close: 'Hide the files', hub_nfiles: '%s files', hub_nfile1: '1 file', hub_files_other: 'Other files', hub_titles_more: '%s more films and series', hub_he_sub: 'Hebrew subtitles', hub_best: 'Best matches', hub_titles: 'Movies & series', hub_ia: 'Internet Archive', hub_dm: 'Dailymotion', hub_live: 'Channels',
      hub_radio: 'Radio', hub_topics: 'News & knowledge', hub_srcs: 'Sources searched', hub_src_off: 'not connected - press to connect', hub_src_late: 'no answer', hub_src_none: 'none', hub_none: 'Nothing found.', hub_fail: 'The sources did not answer. Check the internet connection and try again.', hub_ep: 'Looking for: %s', hub_wait: 'Searching %s sources...',
      hub_yt_need: 'YouTube: a key or the helper is needed to search there too.', hub_dm_open: 'Open on Dailymotion', hub_dm_wait: 'Loading the video...',
      hub_dm_fail: 'The Dailymotion video did not open in the player. Try another result.', hub_dm_pid: 'Dailymotion does not let this video play here without a Player ID, which only its business customers can get. Choose another source.', hub_tg: 'Telegram search', hub_yt: 'YouTube', hub_live_tile: 'Live TV',
      hub_radio_tile: 'Radio', hub_movies: 'Movies', hub_series: 'Series', hub_more: 'More places to search', hub_all: 'All', hub_recent: 'Recent searches',
      hub_grp_more: 'Show %s more from %s', hub_grp_less: 'Show less', hub_hidden_failed: '%s links hidden: found broken', hub_hidden_junk: '%s results hidden: not the full content (trailers, clips, news, reviews)', hub_show_hidden: 'Show hidden (%s)', hub_retry: 'Search again', hub_paste: 'A pasted link opens directly (t.me, YouTube, archive.org).'},
    ru: {hub_f_movie: 'Фильмы', hub_f_tv: 'Сериалы', hub_f_file: 'Файлы', hub_f_tor: 'Торрент', hub_tor: 'Торрент', hub_tor_ready: 'Готово к просмотру', hub_tor_seeds: 'Раздают: %s', hub_tor_more: 'Показать все торренты (%s)', hub_tor_ep: 'Показаны файлы: сезон %s, серия %s. Другая серия: страница сериала или поиск вида S02E05', hub_f_lab: 'Фильтр результатов', hub_f_q4k: '4K', hub_f_fhd: '1080p и выше', hub_still: 'Ещё ищу: %s', hub_and: '%s и ещё %s', hub_all_done: 'Проверено источников: %s · результатов: %s', hub_links: 'Ссылки для просмотра', hub_eps: 'Сезоны и серии', hub_hisfiles: 'Показать найденные файлы: %s',
      hub_t_tv: 'Сериал', hub_t_movie: 'Фильм', hub_people: 'Люди', hub_videos: 'Видео', hub_files: 'Найденные файлы по сериалам и фильмам', hub_files_open: 'Показать все файлы (%s)', hub_files_close: 'Скрыть файлы', hub_nfiles: 'Файлов: %s', hub_nfile1: '1 файл', hub_files_other: 'Другие файлы', hub_titles_more: 'Ещё фильмов и сериалов: %s', hub_he_sub: 'Субтитры на иврите', hub_best: 'Лучшие совпадения', hub_titles: 'Фильмы и сериалы', hub_ia: 'Интернет-архив', hub_dm: 'Dailymotion', hub_live: 'Каналы',
      hub_radio: 'Радио', hub_topics: 'Новости и знания', hub_srcs: 'Проверенные источники', hub_src_off: 'не подключён - нажмите', hub_src_late: 'нет ответа', hub_src_none: 'нет', hub_none: 'Ничего не найдено.', hub_fail: 'Источники не ответили. Проверьте подключение к интернету и попробуйте снова.', hub_ep: 'Ищем: %s', hub_wait: 'Поиск в %s источниках...',
      hub_yt_need: 'YouTube: для поиска нужен ключ или помощник.', hub_dm_open: 'Открыть в Dailymotion', hub_dm_wait: 'Загрузка видео...',
      hub_dm_fail: 'Видео Dailymotion не открылось в плеере. Попробуйте другой результат.', hub_dm_pid: 'Dailymotion не даёт воспроизвести это видео здесь без Player ID, который доступен только его бизнес-клиентам. Выберите другой источник.', hub_tg: 'Поиск в Telegram', hub_yt: 'YouTube', hub_live_tile: 'Прямой эфир',
      hub_radio_tile: 'Радио', hub_movies: 'Фильмы', hub_series: 'Сериалы', hub_more: 'Где ещё искать', hub_all: 'Все', hub_recent: 'Недавние запросы',
      hub_grp_more: 'Показать ещё %s: %s', hub_grp_less: 'Показать меньше', hub_hidden_failed: 'Скрыто ссылок: %s (не работают)', hub_hidden_junk: 'Скрыто результатов: %s (не полный материал: трейлеры, отрывки, новости, обзоры)', hub_show_hidden: 'Показать скрытые (%s)', hub_retry: 'Искать снова', hub_paste: 'Вставленная ссылка открывается сразу (t.me, YouTube, archive.org).'},
  });
  const PER_TIMEOUT = 20000;
  // 11.6.0: the sources whose rows are files / videos (one episode each); catalogue titles (tmdb, metaindex), channels and stations are not filtered
  const EXACT = {tgsearch: 1, telemedia: 1, rd: 1, tblib: 1, gdfiles: 1, mysrc: 1, yt: 1, dailymotion: 1, archive: 1, freevid: 1, topics: 1};                     // 5.2.1: Telegram's deep search and a cold helper need more than 12 s

  // ------------------------------------------------------------ pure logic (providers.py rank, epmatch.parse subset)
  // 6.7.1: niqqud / accents and Hebrew geresh do not split or change a word (the sources' normTitle rule)
  const words = (s) => String(s || '').replace(/\[\/?[A-Z]+[^\]]*\]/g, '').normalize('NFKD').replace(/[̀-֑ͯ-ׇ'׳״’]/g, '').toLowerCase().match(/[\p{L}\p{N}_]+/gu) || [];
  function score(title, q) {                     // 0 = whole query, 1 = every word, 2 = otherwise
    const qw = words(q);
    if (!qw.length) return 2;
    const w = words(title);
    return (' ' + w.join(' ') + ' ').includes(' ' + qw.join(' ') + ' ') || w.join(' ').includes(qw.join(' ')) ? 0
      : qw.every((x) => w.includes(x)) ? 1 : 2;
  }
  // a cleaned row (cleanItem) is ranked by the better of its clean title and its raw file name: cleaning never demotes
  const itemScore = (it, q) => (it && it.raw ? Math.min(score(it.title, q), score(it.raw, q)) : score(it && it.title, q));
  function rank(items, q) {                      // stable: equal scores keep the source's order
    if (!words(q).length) return items.slice();
    return items.map((it, i) => [itemScore(it, q), i, it]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
  }
  const N = '(\\d{1,3})';
  const SE = [
    new RegExp('(?:^|[^\\p{L}\\p{N}])s' + N + '[\\s._-]*e' + N + '(?![\\p{N}])', 'iu'),
    new RegExp('(?:^|[^\\p{L}\\p{N}])' + N + 'x' + N + '(?![\\p{N}])', 'iu'),
    new RegExp('season[\\s._-]*' + N + '[\\s,._-]*(?:episode|ep\\.?)[\\s._-]*' + N, 'iu'),
    new RegExp('(?:עונה|ע)[\\s\'"׳._-]*' + N + '[\\s,._-]*(?:פרק|פ)[\\s\'"׳._-]*' + N, 'u'),
    // 11.6.0: "2 сезон 3 серия" left "я" in the show name; "сезон 2 серия 3", "1 сезон", "серия 3" were not read
    new RegExp(N + '[\\s-]*(?:й|ой)?[\\s-]*сезон[\\s,._-]*' + N + '[\\s-]*(?:я|ая)?[\\s-]*(?:сери[яийю]|эпизод)', 'iu'),
    new RegExp('сезон[\\s._-]*' + N + '[\\s,._-]*(?:сери[яийю]|эпизод)[\\s._-]*' + N, 'iu'),
  ];
  const S_ONLY = [new RegExp('(?:^|[^\\p{L}\\p{N}])s' + N + '(?![\\p{N}e])', 'iu'), new RegExp('season[\\s._-]*' + N, 'iu'), new RegExp('עונה[\\s\'"׳._-]*' + N, 'u'),
    new RegExp('сезон[\\s._-]*' + N, 'iu'), new RegExp(N + '[\\s-]*(?:й|ой)?[\\s-]*сезон[а-яё]*', 'iu')];
  const E_ONLY = [new RegExp('(?:episode|ep\\.?)[\\s._-]*' + N, 'iu'), new RegExp('פרק[\\s\'"׳._-]*' + N, 'u'),
    new RegExp('(?:сери[яийю]|эпизод)[\\s._-]*' + N, 'iu'), new RegExp(N + '[\\s-]*(?:я|ая)?[\\s-]*(?:сери[яийю]|эпизод)', 'iu')];
  function parseQuery(q) {                       // -> {show, season, episode}  (null when not given)
    q = String(q || '');
    for (const rx of SE) {
      const m = q.match(rx);
      if (m) return {show: tidy(q.replace(m[0], ' ')), season: +m[1], episode: +m[2]};
    }
    let season = null, episode = null, rest = q;
    for (const rx of S_ONLY) { const m = rest.match(rx); if (m) { season = +m[1]; rest = rest.replace(m[0], ' '); break; } }
    for (const rx of E_ONLY) { const m = rest.match(rx); if (m) { episode = +m[1]; rest = rest.replace(m[0], ' '); break; } }
    return {show: season == null && episode == null ? tidy(q) : tidy(rest), season, episode};
  }
  const tidy = (s) => s.replace(/[\s,._-]+/g, ' ').trim();
  const seLabel = (w) => [w.season != null ? 'S' + String(w.season).padStart(2, '0') : '', w.episode != null ? 'E' + String(w.episode).padStart(2, '0') : ''].join('');
  // 11.6.0 (owner): the open catalogue's results (#/browse, metaindex.js) come first in every search list
  const TOP_SRC = 'metaindex';
  // 11.6.0: a stable partition - the open catalogue's rows (isTop), then the rows with Hebrew subtitles inside the file
  // (isHe, sources.heEmbedded), then the rest in the order they had; nothing is dropped
  function pinFirst(items, isTop, isHe) {
    const a = [], b = [], c = [];
    (items || []).forEach((it) => ((isTop && isTop(it)) ? a : (isHe && isHe(it)) ? b : c).push(it));
    return a.concat(b, c);
  }
  // the whole-query hits of every provider, interleaved. 11.6.0: groups = [{items, name}]; the open catalogue's hits
  // lead (on top of `limit`, so no other hit leaves the row), then the hits with Hebrew subtitles inside (isHe)
  function bestOf(groups, q, limit = 12, isHe) {
    const lists = groups.map((g) => g.items.filter((it) => itemScore(it, q) === 0));
    const out = [], seen = new Set(), lead = [];
    const add = (it, to) => { const k = (it.title || '').toLowerCase(); if (!seen.has(k)) { seen.add(k); to.push(it); } };
    groups.forEach((g, n) => { if (g.name === TOP_SRC) lists[n].slice(0, limit).forEach((it) => add(it, lead)); });
    const rest = lists.filter((l, n) => groups[n].name !== TOP_SRC);
    for (let i = 0; out.length < limit && rest.some((l) => i < l.length); i++) {
      for (const l of rest) {
        const it = l[i];
        if (it && out.length < limit) add(it, out);
      }
    }
    return lead.concat(pinFirst(out, null, isHe));
  }

  // a result's `kind` -> the card shape. Providers say what the thing IS (live / radio / tg / yt ...); the grid knows only
  // poster (''), wide and square - an unknown word must never become a CSS class (it drew tall empty poster cards).
  const SHAPES = {'': '', poster: '', movie: '', tv: '', series: '', title: '', wide: 'wide', live: 'wide', channel: 'wide', tg: 'wide', telegram: 'wide',
    video: 'wide', yt: 'wide', youtube: 'wide', dm: 'wide', square: 'square', radio: 'square', station: 'square', topic: 'square'};
  // 9.4.7: result cards fill their media box edge to edge (cover, sharp size by width x dpr, YouTube maxres -> sd -> hq)
  // for photos (posters / video stills); logos (channels, stations) keep contain; no picture = a coloured title plate
  const PHOTO = /(^|\.)(ytimg\.com|dmcdn\.net|dailymotion\.com|tmdb\.org|metahub\.space|strem\.io|media-amazon\.com)\//i;
  const hubCard = (it, shape) => {
    const u = it.img && it.img !== 'icon.png' ? it.img : '';
    let host = '';
    try { host = u ? new URL(u, document.baseURI).host + '/' : ''; } catch (e) { host = ''; }
    const photo = !!host && PHOTO.test(host);
    const el = TN.card(u, it.title, it.sub, () => it.open(), shape, null, {cover: photo, sharp: photo, mono: !u, href: it.href || ''});
    if (it.raw && el && el.setAttribute) el.setAttribute('title', it.raw);   // the file name: a detail, never the card's title
    return el;
  };
  // 9.4.9 (0ה): a source that answers with file names (Telegram files, Real-Debrid torrents, My sources indexes) used
  // to put the raw release name on the card. Their rows go through here: a release name becomes the clean name
  // (+ year / SxxEyy), its technical tags join the sub line, the raw name stays in it.raw (link details).
  // Only the sources that answer with FILE names are cleaned (by the source's name, or the row's kind): a channel
  // ("ESPN HD HEVC 1080p"), a station ("Kiss.FM.Ukraine"), a YouTube / Dailymotion video ("x264 vs x265 1080p") and
  // a catalogue title are names somebody wrote - the hub's own providers send them as kind 'wide' / 'square' / ''.
  const NAMED = {live: 1, channel: 1, radio: 1, station: 1, topic: 1};   // channel / station names are names, not files (My sources lists)
  const FILE_SRC = {tgsearch: 1, telemedia: 1, rd: 1, mysrc: 1, tblib: 1, gdfiles: 1}, FILE_KIND = {tg: 1, telegram: 1, download: 1, torrent: 1};
  function cleanItem(it, M, src) {
    if (!M || typeof M.displayName !== 'function' || !it || it.raw || typeof it.title !== 'string') return it;
    const kind = String(it.kind || '').trim().split(/\s+/)[0].toLowerCase();
    if (NAMED[kind] || !(FILE_SRC[String(src || '')] || FILE_KIND[kind])) return it;
    let d;
    try { d = M.displayName(it.title); } catch (e) { return it; }
    if (!d || !d.raw || !d.title) return it;
    const sub = String(it.sub || ''), low = sub.toLowerCase();
    const tags = (d.tags || []).filter((x) => !low.includes(String(x).toLowerCase()));
    return Object.assign({}, it, {title: d.title, raw: d.raw, sub: tags.concat(sub ? [sub] : []).join(' · ')});
  }
  const cleanItems = (items, M, src) => (items || []).map((it) => cleanItem(it, M, src));
  const shapeOf = (kind) => { const k = String(kind || '').trim().split(/\s+/)[0].toLowerCase(); return Object.prototype.hasOwnProperty.call(SHAPES, k) ? SHAPES[k] : ''; };
  // a pasted link in the search box -> where it opens ('' = an ordinary search)
  function linkTarget(q) {
    q = String(q || '').trim();
    if (/\s/.test(q)) return '';
    if (/^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/\S+$/i.test(q)) return TN.link('telegram', {link: /^http/i.test(q) ? q : 'https://' + q});
    if (/^(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\/\S+$/i.test(q)) return TN.link('youtube', {url: /^http/i.test(q) ? q : 'https://' + q});
    if (/^magnet:\?/i.test(q)) return 'mag:' + q;          // 11.16.0
    const dm = q.match(/^(?:https?:\/\/)?(?:www\.)?(?:dailymotion\.com\/(?:embed\/)?video|dai\.ly)\/([a-zA-Z0-9]{5,12})/i);
    if (dm) return 'dm:' + dm[1];
    const ia = q.match(/^(?:https?:\/\/)?archive\.org\/(?:details|embed)\/([A-Za-z0-9._-]{2,120})/i);
    if (ia) return 'ia:' + ia[1];
    return '';
  }


  // ------------------------------------------------------------ 24/12 (owner): grouped results - pure logic
  // The search page used to draw one section per source in the sources' fixed order (Telegram, Real-Debrid first) and
  // a "best matches" row that mixed every source's exact hits: loose files with no picture or data came first and the
  // series itself (picture, rating, seasons) was buried at the bottom. Now every row gets a class: catalogue titles
  // (films / series) on top as rich cards, then people, channels, radio and videos (compact), and every single file /
  // single link at the end in one "Single files" group, closed by default. A file whose release name belongs to a
  // title on the page is counted on that title's card and listed under its name inside the group.
  const CLASS_SRC = {torrents: 'torrent', tmdb: 'title', metaindex: 'title', iptv: 'live', radio: 'radio', yt: 'video', topics: 'video', dailymotion: 'video'};
  function classOf(name, it) {
    const k = String((it && it.kind) || '').trim().split(/\s+/)[0].toLowerCase();
    if (k === 'person') return 'person';
    if (k === 'live' || k === 'channel') return 'live';
    if (k === 'radio' || k === 'station') return 'radio';
    // 11.16.0 (owner): a torrent from any source has its own category; the rules of torlist.js isTor
    if (it && (it.torrent || (it.tg && it.tg.link && it.tg.link.kind === 'magnet') || /^magnet:/i.test(String(it.url || '')))) return 'torrent';
    if (CLASS_SRC[name]) return CLASS_SRC[name];
    if (it && it.meta && (it.meta.type === 'movie' || it.meta.type === 'tv') && !FILE_SRC[name]) return 'title';
    return 'file';
  }
  // "Dune 2021", "Dune (2021)": the year at the end -> {text, year}; a number that is the whole query or not a year stays
  function queryYear(q) {
    q = String(q || '').trim();
    const m = q.match(/^(.*?)[\s,._([-]*\b(19[2-9]\d|20\d\d)\b[)\]]?$/);
    if (!m || +m[2] > new Date().getFullYear() + 2 || !words(m[1]).length) return {text: q, year: null};
    return {text: m[1].replace(/[\s,._:([-]+$/, '').trim(), year: +m[2]};
  }
  const ART = {the: 1, a: 1, an: 1};
  const key0 = (s) => { const w = words(s); while (w.length > 1 && ART[w[0]]) w.shift(); return w.join(' '); };
  function lev(a, b) {
    a = Array.from(a).slice(0, 48); b = Array.from(b).slice(0, 48);
    let prev = Array.from({length: b.length + 1}, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  const close = (a, b) => { const n = Math.max(Array.from(a).length, Array.from(b).length); return n >= 4 && 1 - lev(a, b) / n >= 0.75; };
  // how well a title's names fit the query: 0 the whole name, 1 the name starts with it, 2 every word, 3 a close
  // spelling (a typo), 4 some word, 5 none (a title the catalogue found by another name, kept at the end)
  function tierOf(names, q) {
    const qk = key0(q), qw = qk.split(' ').filter(Boolean);
    if (!qw.length) return 5;
    let best = 5;
    for (const n of names || []) {
      const nk = key0(n);
      if (!nk) continue;
      const nw = nk.split(' ');
      const t = nk === qk ? 0 : nk.indexOf(qk) === 0 ? 1
        : qw.every((x) => nw.some((w) => w === x || (x.length >= 3 && w.indexOf(x) === 0))) ? 2
        : close(nk, qk) || qw.every((x) => nw.some((w) => w === x || close(w, x))) ? 3
        : qw.some((x) => nw.includes(x)) ? 4 : 5;
      if (t < best) best = t;
    }
    return best;
  }
  // a typo the catalogue does not forgive ("faudda"): the query again with every long word cut to its first three letters
  const looseQuery = (q) => { const w = words(q); const o = w.map((x) => (Array.from(x).length >= 5 ? Array.from(x).slice(0, 3).join('') : x)).join(' '); return o !== w.join(' ') ? o : ''; };
  // how well known a title is (TMDb votes / popularity; the open catalogue's rank; Cinemeta's rating)
  function fame(m) {
    if (m.votes != null || m.pop != null) return Math.log10(1 + (+m.votes || 0)) + Math.log10(1 + (+m.pop || 0)) / 2;
    if (m.rank != null) return Math.max(0, 2.5 - Math.log10(1 + (+m.rank || 0)) / 2);
    return (+m.rating || 0) / 4;
  }
  // one row per title: the same title from TMDb and the open catalogue (by TMDb / IMDb id, else name + year + kind)
  function mergeTitles(rows) {
    const out = [], idx = new Map();
    for (const it of rows || []) {
      const m = Object.assign({names: []}, it.meta || {});
      if (!m.names.length && it.title) m.names = [it.title];
      const keys = [m.tmdb ? 't:' + m.type + ':' + m.tmdb : '', m.imdb ? 'i:' + m.imdb : '', 'n:' + m.type + ':' + key0(m.names[0] || it.title) + ':' + (m.year || '')].filter(Boolean);
      const had = keys.map((k) => idx.get(k)).find((x) => x != null);
      if (had == null) {
        const T = Object.assign({}, it, {meta: m, k: keys[0]});
        idx.set(keys[0], out.length); keys.forEach((k) => idx.set(k, out.length)); out.push(T);
        continue;
      }
      const T = out[had], a = T.meta;
      keys.forEach((k) => { if (!idx.has(k)) idx.set(k, had); });
      m.names.forEach((n) => { if (n && !a.names.some((x) => key0(x) === key0(n))) a.names.push(n); });
      ['tmdb', 'imdb', 'year', 'rating', 'votes', 'pop', 'rank', 'overview', 'backdrop'].forEach((f) => { if ((a[f] == null || a[f] === '' || a[f] === 0) && m[f] != null && m[f] !== '') a[f] = m[f]; });
      const he = (s) => /[\u0590-\u05ff]/.test(s || '');
      if (!T.href && it.href) { T.href = it.href; T.open = it.open; }       // the title page (TMDb) wins over a sheet
      if ((!T.img || T.img === 'icon.png') && it.img && it.img !== 'icon.png') T.img = it.img;
      if (TN.lang && TN.lang() === 'he' && !he(T.title) && he(it.title)) T.title = it.title;  // the Hebrew name when one source has it
    }
    return out;
  }
  // o = {year, tv (a season was asked), full (the whole query, with its number)}; stable for equal rows
  function rankTitles(list, q, o) {
    o = o || {};
    return (list || []).map((T, i) => {
      const m = T.meta || {};
      let t = tierOf(m.names && m.names.length ? m.names : [T.title], q);
      if ((o.also || []).some((n) => tierOf(m.names || [T.title], n) === 0)) t = -1;      // 11.15.1: a title chosen or read out of the text (meant.js)
      if (o.full && o.full !== q && tierOf(m.names || [T.title], o.full) === 0) t = -1;   // "Wonder Woman 1984": the number is part of the name
      const yd = o.year ? (m.year ? Math.min(2, Math.abs(+m.year - o.year)) : 2) : 0;
      return [t, yd, o.tv && m.type !== 'tv' ? 1 : 0, -fame(m), -(+m.rating || 0), i, T];
    }).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3] || a[4] - b[4] || a[5] - b[5]).map((x) => { x[6].tier = x[0]; return x[6]; });
  }
  // a file's release name -> {name, year, season, episode, q (lines), pack}
  function fileInfo(it, M) {
    const raw = String((it && (it.raw || it.title)) || '');
    let p = null;
    try { p = M && typeof M.parse === 'function' ? M.parse(/\.[a-z0-9]{2,4}$/i.test(raw) ? raw : raw + '.mkv', '') : null; } catch (e) { p = null; }
    if (!p || !p.title) return {name: raw.replace(/\s*\((?:19|20)\d\d\)\s*$/, '').replace(/\s+S\d{1,3}(?:E\d{1,4})?$/i, '').trim(), year: null, season: null, episode: null, q: 0, pack: false};
    const s = p.season != null ? p.season : p.season_hint;
    return {name: p.title, year: p.year ? +p.year : null, season: s == null ? null : +s, episode: p.episode == null ? null : +p.episode, q: +p.quality || 0, pack: !!p.season_pack};
  }
  // the title (its key) a file belongs to, or '' - the same name (any of the title's names), a series for an episode /
  // season, a film's year within one
  function matchFile(info, titles, M) {
    if (!info || !info.name) return '';
    const sim = (a, b) => (M && typeof M.titleSimilarity === 'function' ? M.titleSimilarity(a, b) : key0(a) === key0(b) ? 1 : 0);
    const ser = info.season != null || info.episode != null || info.pack;
    let best = '', bs = 0;
    for (const T of (titles || []).slice(0, 30)) {
      const m = T.meta || {};
      if (ser && m.type !== 'tv') continue;
      if (!ser && m.type === 'movie' && info.year && m.year && Math.abs(info.year - m.year) > 1) continue;
      if (!ser && m.type === 'tv' && info.year && m.year && info.year < m.year - 1) continue;
      let s = 0;
      for (const n of m.names && m.names.length ? m.names : [T.title]) s = Math.max(s, sim(info.name, n));
      if (s >= 0.95 && s > bs + 1e-9) { bs = s; best = T.k; }
    }
    return best;
  }
  // 11.15.4: the same file from two sources (Telegram, Real-Debrid, TorBox, Drive) is one row that names both. The same =
  // the same whole release name (at least 3 words of it), and the same size when both say one
  const bytesOf = (it) => { const n = +(it && (it.size || (it.tg && it.tg.size))) || 0; if (n) return n; const m = /([\d.]+)\s*([GM])B/i.exec(String((it && it.sub) || '')); return m ? parseFloat(m[1]) * (/g/i.test(m[2]) ? 1073741824 : 1048576) : 0; };
  function sameKey(it) {
    const w = words(String((it && (it.raw || it.title)) || '').replace(/\.(?:mkv|mp4|m4v|avi|ts|m2ts|mov|webm|wmv|mpg|mpeg)$/i, '').replace(/_/g, ' '));
    return w.length >= 3 ? w.join(' ') : '';
  }
  const sameFile = (a, b) => { const x = bytesOf(a), y = bytesOf(b); return !x || !y || Math.abs(x - y) <= 0.03 * Math.max(x, y); };
  // the order inside the single-files group: the files of each title (in the titles' order), Hebrew subtitles inside
  // first, then by season / episode, then the better picture; the files of no title after them, in the sources' order
  function sortFiles(files, titles) {
    const at = new Map((titles || []).map((T, i) => [T.k, i]));
    const pos = (f) => (f.tk && at.has(f.tk) ? at.get(f.tk) : 1e6);
    return (files || []).slice().sort((a, b) => pos(a) - pos(b) || (b.he ? 1 : 0) - (a.he ? 1 : 0)
      || (pos(a) < 1e6 ? ((a.info.season == null ? 999 : a.info.season) - (b.info.season == null ? 999 : b.info.season)) || ((a.info.episode == null ? 9999 : a.info.episode) - (b.info.episode == null ? 9999 : b.info.episode)) || (b.info.q - a.info.q) : 0)
      || a.ji - b.ji || a.n - b.n);
  }

  // ------------------------------------------------------------ providers
  const fmt = (s) => { s = +s || 0; const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return s ? (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0') : ''; };
  const DM_ID = /^[a-zA-Z0-9]{5,12}$/;
  // Dailymotion's own player description -> its HLS stream. 6.7.5: NOT used for playing any more (owner rule R2: the
  // official embedded player only, no stream address); the pure function stays only because t_content.js still checks it.
  function pickDm(j) {
    const q = (j && j.qualities) || {};
    const ok = (x) => x && typeof x.url === 'string' && /^https:\/\//i.test(x.url);
    const hls = (q.auto || []).find((x) => ok(x) && /mpegurl/i.test(x.type || ''));
    if (hls) return {url: hls.url, mime: 'application/x-mpegURL'};
    const sizes = Object.keys(q).filter((k) => /^\d+$/.test(k)).sort((a, b) => b - a);
    for (const k of sizes) { const mp4 = (q[k] || []).find((x) => ok(x) && /mp4/i.test(x.type || '')); if (mp4) return {url: mp4.url, mime: 'video/mp4'}; }
    return null;
  }
  // may the page put a frame of this host on the screen (the Content-Security-Policy of index.html)?
  function frameAllowed(host, csp) {
    if (csp == null) { const m = document.querySelector('meta[http-equiv="Content-Security-Policy"]'); csp = m ? m.getAttribute('content') || '' : ''; }
    if (!csp) return true;
    const dir = csp.split(';').map((x) => x.trim().split(/\s+/)).find((x) => x[0] === 'frame-src') || csp.split(';').map((x) => x.trim().split(/\s+/)).find((x) => x[0] === 'default-src');
    if (!dir) return true;
    return dir.slice(1).some((src) => src === 'https:' || src === '*' || src === 'https://' + host || (src.startsWith('https://*.') && host.endsWith(src.slice(9))));
  }
  // 6.7.6: Dailymotion plays only in the owner's partner player (embedplay.js TNEmbed.dmReady)
  const dmOk = () => { try { return !!(self.TNEmbed && typeof self.TNEmbed.dmReady === 'function' && self.TNEmbed.dmReady()); } catch (e) { return false; } };
  const dmPage = (id) => 'https://www.dailymotion.com/video/' + encodeURIComponent(id);
  // ctx = {list, tried}: when the video cannot play here (removed, embedding forbidden) the next result of the list starts
  async function playDm(v, ctx) {
    if (!v || !DM_ID.test(v.id || '')) return;
    const hist = {key: 'dm:' + v.id, label: v.title || 'Dailymotion', play: dmPage(v.id), thumb: v.img || ''};
    const list = ctx && Array.isArray(ctx.list) ? ctx.list : null;
    const tried = (ctx && ctx.tried) || new Set();
    tried.add(v.id);
    const nx = list ? list.slice(list.findIndex((x) => x.id === v.id) + 1).find((x) => x && DM_ID.test(x.id || '') && !tried.has(x.id)) : null;
    const fail = (e) => { if (typeof TN.toast === 'function') TN.toast((e && e.text) || TN.t('hub_dm_fail'), {kind: 'error'}); };
    const req = {kind: 'dailymotion', id: v.id, title: v.title || 'Dailymotion', sub: [v.owner, fmt(v.secs)].filter(Boolean).join(' · '), poster: v.img || '',
      resumeKey: hist.key, history: hist, meta: {title: v.title || ''}};
    if (nx) req.alt = (e) => { if (e && e.text) fail(e); return playDm(nx, {list, tried}); };
    try {
      if (!self.TNEmbed) await TN.loadScript('embedplay.js');
      // 6.7.6: no Dailymotion Player ID - one plain message, no player and no run through the next results
      if (!dmOk()) { fail({text: TN.t('hub_dm_pid')}); return; }
      return await self.TNEmbed.open(req);
    } catch (e) { fail(e); }
  }
  TN.addHistoryHandler((e) => {
    const m = String((e && e.key) || '').match(/^dm:([a-zA-Z0-9]{5,12})$/);
    if (!m) return false;
    playDm({id: m[1], title: e.label, img: e.thumb});
    return true;
  });
  function parseDm(d) {
    // R1: a video whose owner forbids the embedded player could not play here - it is not listed
    return ((d && d.list) || []).filter((x) => DM_ID.test(x.id || '') && x.allow_embed !== false).map((x) => ({id: x.id, title: x.title || '', img: TN.httpsOnly(x.thumbnail_360_url || ''),
      secs: +x.duration || 0, owner: x['owner.screenname'] || ''}));
  }
  TN.registerProvider('dailymotion', {
    kinds: ['search'], label: 'Dailymotion', parse: parseDm, play: playDm, pick: pickDm,
    async search(q, {signal, limit = 20} = {}) {
      // 6.7.6: without a Player ID the results could not play - none are listed (no dead ends)
      try { if (!self.TNEmbed) await TN.loadScript('embedplay.js'); } catch (e) { return []; }
      if (!dmOk()) return [];
      const qs = new URLSearchParams({search: q, fields: 'id,title,thumbnail_360_url,duration,owner.screenname,allow_embed', limit: Math.min(limit, 50),
        sort: 'relevance', family_filter: 'true'});
      const r = await fetch('https://api.dailymotion.com/videos?' + qs, {signal});
      if (!r.ok) throw new Error('Dailymotion HTTP ' + r.status);      // 11.6.0: a failed answer is "no answer", not "nothing found"
      const list = parseDm(await r.json());
      return list.map((v) => ({title: v.title, sub: [v.owner, fmt(v.secs)].filter(Boolean).join(' · '), img: v.img, kind: 'wide', open: () => playDm(v, {list}),
        embed: {kind: 'dailymotion', id: v.id}}));
    },
  });
  // 5.2.1: the key-less catalogue (Cinemeta) knows English names only, so "פאודה" or "Бригада" found no title at all
  // without a TMDb key. Wikidata (open, CORS) knows a film or series by its name in any language and by its IMDb id:
  // -> [{imdb: 'tt...', en: 'English name'}], at most 4, [] on any failure.
  const WD = 'https://www.wikidata.org/w/api.php?format=json&origin=*&';
  const wikiCache = new Map();
  async function wikiTitles(q, signal) {
    const key = q.toLowerCase();
    if (wikiCache.has(key)) return wikiCache.get(key);
    const lang = /[\u0590-\u05ff]/.test(q) ? 'he' : /[\u0400-\u04ff]/.test(q) ? 'ru' : /[\u0600-\u06ff]/.test(q) ? 'ar' : 'en';
    let out = [];
    try {
      const r = await fetch(WD + new URLSearchParams({action: 'wbsearchentities', search: q, language: lang, uselang: lang, type: 'item', limit: '8'}), {signal});
      const ids = ((await r.json()).search || []).map((x) => x.id).filter((x) => /^Q\d+$/.test(x));
      if (ids.length) {
        const r2 = await fetch(WD + new URLSearchParams({action: 'wbgetentities', ids: ids.join('|'), props: 'claims|labels', languages: 'en'}), {signal});
        const ents = (await r2.json()).entities || {};
        for (const id of ids) {
          const e = ents[id] || {}, c = (e.claims && e.claims.P345 && e.claims.P345[0]) || null;
          const imdb = c && c.mainsnak && c.mainsnak.datavalue && String(c.mainsnak.datavalue.value || '');
          const en = e.labels && e.labels.en && String(e.labels.en.value || '');
          if (/^tt\d{6,10}$/.test(imdb || '') && en) out.push({imdb, en});
          if (out.length >= 4) break;
        }
      }
    } catch (e) { out = []; }
    if (!signal || !signal.aborted) wikiCache.set(key, out);
    return out;
  }
  TN.registerProvider('tmdb', {
    kinds: ['search'], label: TN.t('hub_titles'),
    async search(q, {want, signal} = {}) {
      const text = (want && want.show) || q;
      const se = want && want.season != null ? ' · ' + seLabel(want) : '';
      if (!TN.hasTmdbKey()) {                    // no key: the key-less catalogue (Cinemeta), films and series
        const C = await TN.provider('catalog');
        if (!C || !C.cineSearch) return [];
        let both = await Promise.all(['movie', 'tv'].map((m) => C.cineSearch(m, text).catch(() => [])));
        let out = [];
        for (let i = 0; i < Math.max(both[0].length, both[1].length) && out.length < 40; i++) for (const l of both) if (l[i]) out.push(l[i]);
        if (/[^\u0000-\u024f]/.test(text)) {     // a name not in Latin letters: by its IMDb id through Wikidata, exact titles first
          const exact = [], seen = new Set();
          for (const w of await wikiTitles(text, signal)) {
            both = await Promise.all(['movie', 'tv'].map((m) => C.cineSearch(m, w.en).catch(() => [])));
            for (const row of both[0].concat(both[1])) if (String(row.id) === w.imdb && !seen.has(row.media_type + row.id)) { seen.add(row.media_type + row.id); exact.push(row); }
          }
          out = exact.concat(out.filter((x) => !seen.has(x.media_type + x.id)));
        }
        // 24/12: what the grouped page needs to rank and draw a title card (kind, year, rating, names)
        return out.map((x) => ({title: x.title || x.name, sub: (x.release_date || x.first_air_date || '') + (x.media_type === 'tv' ? se : ''), img: x.poster || 'icon.png', kind: '',
          meta: {type: x.media_type === 'tv' ? 'tv' : 'movie', imdb: String(x.id || ''), year: +String(x.release_date || x.first_air_date || '').slice(0, 4) || null, rating: +x.vote_average || 0, names: [x.title || x.name].filter(Boolean), overview: x.overview || ''},
          open: () => (x.media_type === 'tv' ? TN.go(C.link({m: 'tv', v: 'cseasons', id: x.id})) : C.openCine(x))}));
      }
      // 24/12: "Dune 2021" asks for "Dune" (the year ranks the answer); a typo TMDb does not forgive ("faudda") asks once
      // more by the first letters, keeping only the names close to what was typed; people come back too (their own group)
      const qy = queryYear(text), ask = qy.text || text;
      const isTitle = (x) => x.media_type === 'movie' || x.media_type === 'tv';
      let res = ((await TN.tmdb('/search/multi', {query: ask, include_adult: 'false'})) || {}).results || [];
      const lq = !res.some(isTitle) ? looseQuery(ask) : '';
      if (lq) { try { res = (((await TN.tmdb('/search/multi', {query: lq, include_adult: 'false'})) || {}).results || []).filter((x) => isTitle(x) && tierOf([x.title || x.name, x.original_title || x.original_name], ask) <= 3); } catch (e) { void e; } }
      const people = res.filter((x) => x.media_type === 'person' && x.name && (x.profile_path || (x.known_for || []).length)).slice(0, 12).map((x) => {
        const href = '#/find/' + new URLSearchParams({m: 'actor', q: x.name, pid: String(x.id)});
        return {title: x.name, sub: (x.known_for || []).map((k) => k.title || k.name).filter(Boolean).slice(0, 2).join(', '), img: x.profile_path ? TN.tmdbImg(x.profile_path) : '', kind: 'person', href, open: () => TN.go(href)};
      });
      return res.filter(isTitle).map((x) => ({
        title: x.title || x.name, sub: (x.release_date || x.first_air_date || '').slice(0, 4) + (x.media_type === 'tv' ? se : ''),
        img: x.poster_path ? TN.tmdbImg(x.poster_path) : 'icon.png', kind: '', href: '#/title/' + (x.media_type === 'tv' ? 'tv' : 'movie') + '/' + x.id, open: () => TN.openTitle(x.media_type, x.id),
        meta: {type: x.media_type === 'tv' ? 'tv' : 'movie', tmdb: x.id, year: +String(x.release_date || x.first_air_date || '').slice(0, 4) || null, rating: +x.vote_average || 0, votes: +x.vote_count || 0, pop: +x.popularity || 0,
          names: [x.title || x.name, x.original_title || x.original_name].filter(Boolean), overview: x.overview || '', backdrop: x.backdrop_path ? TN.tmdbImg(x.backdrop_path, 'w780') : ''}})).concat(people);
    },
  });
  TN.registerProvider('archive', {
    kinds: ['search'], label: TN.t('hub_ia'),
    async search(q) {
      const docs = await TN.archive({q});
      return docs.map((d) => ({title: d.title, sub: String(d.year || ''), img: 'https://archive.org/services/img/' + encodeURIComponent(d.identifier), kind: '', open: () => TN.openArchive(d)}));
    },
  });
  // live / radio: app.js's own lists, only while WP-7's iptv / radio modules do not register their own search
  const fallbacks = [
    ['hub_live', async (q) => {
      const ql = q.toLowerCase(), seen = new Set();
      const all = await Promise.all(['tn', 'il', 'he', 'ru', 'en'].map((l) => TN.channels(l).catch(() => [])));
      return all.flat().filter((c) => (c.names && c.names.length ? c.names : [c.name]).join('\n').toLowerCase().includes(ql) && !seen.has(c.url || c.key) && seen.add(c.url || c.key))
        .slice(0, 40).map((c) => ({title: (TN.lang() === 'he' && c.name_he) || c.name, sub: c.group || '', img: c.logo || 'icon.png', kind: 'wide', open: () => TN.openChannel(c)}));
    }, 'iptv'],
    ['hub_radio', async (q) => (await TN.stations('', q)).map((s) => ({title: String(s.name || '').trim(), sub: [s.country, s.tags && s.tags.split(',')[0]].filter(Boolean).join(' · '),
      img: s.favicon || 'icon.png', kind: 'square', open: () => TN.playRadio(s)})), 'radio'],
  ];

  // the stored search history is rows {q, ts} (store.js, the build's search_history.json): -> the texts, newest first
  function recentSearches(list, limit) {
    const out = [];
    for (const h of list || []) {
      const q = String(h && typeof h === 'object' ? h.q || '' : h || '').trim();
      if (q && !out.includes(q)) out.push(q);
      if (out.length >= (limit || 12)) break;
    }
    return out;
  }

  // ------------------------------------------------------------ pages
  function box(q) {
    const f = document.createElement('form');
    f.className = 'hubform';
    f.innerHTML = `<input type="search" autocomplete="off" dir="auto" aria-label="${TN.esc(TN.t('m_hub'))}" placeholder="${TN.esc(TN.t('search'))}">`;
    f.querySelector('input').value = q || '';
    f.append(TN.button('btn', TN.t('core_search_go'), null));
    f.onsubmit = (e) => { e.preventDefault(); TN.doSearch(f.querySelector('input').value); };
    TN.view().append(f);
    mountAi(f, {box: 'hub'});
    return f;
  }
  // V7.1 (4ז): the AI search-type picker on the same row (aisearch.js / searchui.js, loaded on demand; absent = the plain box)
  function mountAi(f, o) {
    try { Promise.resolve(TN.provider('aisearch')).then((p) => (p && p.mount ? p.mount(f, o) : null)).catch(() => {}); } catch (e) { void e; }   // the text search stays (7.0.3: no block comment - the test scanners pair it with an earlier /* in a pattern)
  }
  function go(q) {
    const tgt = linkTarget(q);
    if (!tgt) return TN.doSearch(q);
    if (tgt.startsWith('dm:')) return playDm({id: tgt.slice(3), title: 'Dailymotion'});
    if (tgt.startsWith('mag:')) return TN.provider('services').then((V) => V.openAppLink(tgt.slice(4), 'magnet')).catch(() => {});
    if (tgt.startsWith('ia:')) return TN.openArchive({identifier: tgt.slice(3), title: tgt.slice(3)});
    TN.go(tgt);
  }
  TN.registerPage('hub', () => {
    TN.page('', TN.t('m_hub'));
    const f = box('');
    f.onsubmit = (e) => { e.preventDefault(); go(f.querySelector('input').value); };
    // V10 U3 (defects D2 / D9): on a TV or a phone the field is not focused on entry - that opened the keyboard / the
    // keyboard strip over the page by itself; the page's first other control takes the focus (app.js firstTarget)
    const sh = TN.shell ? TN.shell() : '';
    // V10 INPUT: nor on any touch screen, in both looks
    let touch = sh === 'tv' || sh === 'phone' || sh === 'tablet';
    try { touch = touch || matchMedia('(pointer:coarse)').matches; } catch (e) { /* a mouse */ }
    if (!touch) f.firstChild.focus();
    TN.view().insertAdjacentHTML('beforeend', `<p class="hint">${TN.esc(TN.t('core_hub_txt'))} ${TN.esc(TN.t('hub_paste'))}</p>`);
    const exs = document.createElement('div');
    TN.view().append(exs);
    Promise.resolve(self.TNSmart || (TN.loadScript && TN.loadScript('smart.js'))).then(() => { if (exs.isConnected && self.TNSmart) self.TNSmart.examples(exs); }, () => {});
    const recent = recentSearches(TN.store.searches(), 12);
    if (recent.length) {
      const c = TN.chips(recent.map((q) => [q, '↺ ' + q]), '', (q) => TN.doSearch(q));
      if (c && c.setAttribute) c.setAttribute('aria-label', TN.t('hub_recent'));
    }
    const g = TN.section(TN.t('hub_more'), null);
    if (g && g.classList) g.classList.add('hub-tiles');      // cinema.css: one low line per place, not a wall of boxes
    const tiles = [['topics', 'data/topics/img/topic_tech.png', 'hub_topics'], ['youtube', 'data/topics/img/topic_news_world.png', 'hub_yt'],
      ['telegram', 'data/topics/img/topic_control.png', 'hub_tg'], ['movies', 'media/cats/genre_28.png', 'hub_movies'], ['tv', 'media/cats/genre_18.png', 'hub_series'],
      ['live', 'data/topics/img/topic_news_il.png', 'hub_live_tile'], ['radio', 'media/cats/genre_10402.png', 'hub_radio_tile']];
    for (const [key, img, label] of tiles) g.append(TN.card(img, TN.t(label), null, () => TN.go('#/' + key), 'square'));
    // V9.4: the open metadata index and the System stats screen (own pictures: they repeated Series and News & knowledge)
    const lab = {he: ['קטלוג פתוח', 'נתוני המערכת'], en: ['Open catalogue', 'System stats'], ru: ['Открытый каталог', 'Статистика']}[TN.lang()] || ['Open catalogue', 'System stats'];
    g.append(TN.card('media/cats/genre_36.png', lab[0], null, () => TN.go('#/browse'), 'square'));
    g.append(TN.card('data/topics/img/topic_news_fin.png', lab[1], null, () => TN.go('#/settings/stats'), 'square'));
  });

  // 6.7.6: the hub's provider names as sources.js knows them (its fixed order and its "show more" rule)
  const SRC_KEY = {dailymotion: 'dm', archive: 'ia', torrents: 'torrent', tblib: 'torbox'};
  const keyOf = (name) => SRC_KEY[name] || name;
  function srcOrder(S, names) {                // -> the hub names in the sources' fixed order
    // 11.6.0 (owner): the open catalogue's section first, whatever the sources' order says
    const top = (l) => l.filter((x) => x === TOP_SRC).concat(l.filter((x) => x !== TOP_SRC));
    if (!S || typeof S.sourceOrder !== 'function') return top(names.slice());
    const keys = S.sourceOrder(names.map(keyOf));
    return top(names.slice().sort((a, b) => keys.indexOf(keyOf(a)) - keys.indexOf(keyOf(b))));
  }
  function cutOf(S, name, items, open) {       // -> {rows, total, more, open} (sources.cutGroups for one group)
    const keep = (S && S.GROUP_TOP) || 2;
    if (S && typeof S.cutGroups === 'function') return S.cutGroups([{name, rows: items}], open ? [name] : [], keep)[0];
    const isOpen = !!open && items.length > keep, rows = isOpen ? items : items.slice(0, keep);
    return {name, rows, total: items.length, more: items.length - rows.length, open: isOpen};
  }
  // one source's cards: the best three, then "show N more from <source>" / "show less" (style.css .morebtn); the
  // button follows the cards in the tab order; opening moves the focus to the first card that joined
  function groupCards(S, j, items, grid, slot) {
    let open = false;
    const more = TN.button('morebtn hub_mb', '', () => {
      open = !open;
      const had = grid.children.length, kb = document.activeElement === more;
      paint();
      if (open && kb && grid.children[had]) { try { grid.children[had].focus({preventScroll: true}); grid.children[had].scrollIntoView({block: 'nearest'}); } catch (e) { grid.children[had].focus(); } }
      else if (!open && more.scrollIntoView) more.scrollIntoView({block: 'nearest'});
    });
    more.setAttribute('data-k', 'more:' + j.name);
    const paint = () => {
      const c = cutOf(S, j.name, items, open);
      grid.textContent = '';
      c.rows.forEach((it) => grid.append(hubCard(it, shapeOf(it.kind))));
      const txt = c.open ? TN.t('hub_grp_less') : c.more ? TN.t('hub_grp_more', c.more, j.label) : '';
      more.textContent = txt;
      more.hidden = !txt;
      more.setAttribute('aria-expanded', c.open ? 'true' : 'false');
    };
    paint();
    more.showAll = () => { open = true; paint(); };      // 11.6.0: rows that join later (shown hidden ones) keep their place through "show more / less"
    more.repaint = paint;                                // 24/12: rows that arrive later join the list (a grouped section fed by several sources)
    slot.append(more);
    return more;
  }
  // 11.15.4 (owner: fast): everything the page needs is loaded side by side (one after another before), and already when the
  // search box is entered
  const LIBS = {TNSearchIQ: 'searchiq.js', TNMeant: 'meant.js', TNSmart: 'smart.js', TNResGroup: 'resgroup.js'}, MODS = {TNMatcher: 'matcher', TNEpmatch: 'epmatch', TNNames: 'names'};
  const quiet = (f) => Promise.resolve().then(f).catch(() => null);
  const warm = () => Promise.all([quiet(() => TN.providers('search')), quiet(() => TN.provider('sources'))]
    .concat(Object.keys(LIBS).map((k) => (self[k] || !TN.loadScript ? null : quiet(() => TN.loadScript(LIBS[k])))), Object.keys(MODS).map((k) => (self[k] || !TN.load ? null : quiet(() => TN.load(MODS[k]))))));
  try { document.addEventListener('focusin', function on(e) { if (e.target && e.target.type === 'search') { document.removeEventListener('focusin', on); warm(); } }); } catch (e) { /* no page */ }
  // the answers of one visit: Back from a title draws the page again at once, without asking anybody. 10 minutes; a change of
  // a setting, a source or a sign-in, and "search again", ask anew. Only a whole answer is kept
  let FORCE = '';                                      // "search again": the next draw of this text takes no kept answer
  const MEMO = new Map(), MEMO_MS = 600000, MEMO_MAX = 160;
  if (TN.on) ['settings', 'sources', 'providers', 'tgshelf', 'clearcache'].forEach((ev) => { try { TN.on(ev, () => MEMO.clear()); } catch (e) { /* no events */ } });
  async function askOnce(p, o, extra) {
    let tg = '';
    try { tg = self.TG && typeof self.TG.state === 'function' && self.TG.state() === 'on' ? 'on' : ''; } catch (e) { tg = ''; }
    const k = JSON.stringify([p.name, extra || '', o.query, o.limit, o.season, o.episode, TN.lang ? TN.lang() : '', tg]), hit = MEMO.get(k);
    if (hit && hit.of === p.of && !o.refresh && Date.now() - hit.at < MEMO_MS) { hit.late = o.onLate; return hit.rows; }
    const e = {of: p.of, at: Date.now(), rows: null, late: o.onLate};
    const rows = await p.run(o.onLate ? Object.assign({}, o, {onLate: (r) => { if (r) e.rows = r; if (e.late) e.late(r); }}) : o);
    if (Array.isArray(rows) && !(o.signal && o.signal.aborted)) {
      if (!e.rows) e.rows = rows;
      if (!e.rows.length) e.at -= MEMO_MS - 180000;      // ("nothing" is believed for 3 minutes)
      MEMO.delete(k); MEMO.set(k, e);
      while (MEMO.size > MEMO_MAX) MEMO.delete(MEMO.keys().next().value);
    }
    return rows;
  }
  TN.registerPage('search', async (q, ctx) => {
    q = String(q || '').trim();
    let cat = '';
    const cm = /^cat=([a-z]+)&q=([\s\S]*)$/.exec(q);
    if (cm) { cat = cm[1]; q = cm[2].trim(); }
    const qi = document.getElementById('q');
    if (qi) qi.value = q;
    // 6.5.1: an empty search (a cleared address, a bad link) is not a blank "Results" page: the search screen, in this
    // history entry (so Back does not come back here)
    if (!q) { setTimeout(() => { if (ctx.current()) TN.go('#/hub', {replace: true}); }, 0); return; }
    // V10 U3 (defect D4): the query is isolated (U+2068 ... U+2069), so a Latin query inside a Hebrew title keeps its
    // start and the ellipsis cuts the end
    TN.page('', v10() ? `${TN.t('results')} “\u2068${q}\u2069”` : `${TN.t('results')} “${q}”`);
    const direct = linkTarget(q);                 // a link typed into the search box opens, it is not searched for
    if (direct) { box(q); return go(q); }
    const view = TN.view();
    // 11.15.1 (owner): "did you mean": several chosen titles in one search ('A | B'), and what the AI understood is
    // searched beside the typed words - never instead of them
    const forced = FORCE === q;
    FORCE = '';
    const qAll = q, beside = q.split(/\s\|\s/).map((x) => x.trim()).filter(Boolean).slice(0, 6);
    q = beside.shift() || q;
    let also = beside.slice();
    const want = parseQuery(q);
    if (want.season != null || want.episode != null) view.insertAdjacentHTML('beforeend', `<p class="hint" dir="auto">${TN.esc(TN.t('hub_ep', (want.show + ' ' + seLabel(want)).trim()))}</p>`);
    // 24/12 (owner): the fixed places of the page, top to bottom - films and series (rich cards), people, channels,
    // radio, videos, then "Single files" (closed), then the line of the sources searched. Each place is made now, so
    // nothing moves when the sources answer in another order: a late file only changes the closed group's count.
    const status = document.createElement('p');
    status.className = 'hint';
    status.setAttribute('role', 'status');
    view.append(status);
    const covP = document.createElement('p');          // 11.15.1: how many of the account's Telegram sources were searched so far
    covP.className = 'hint hub_cov';
    const mnP = document.createElement('div');
    view.append(covP, mnP);
    groupCss();
    const place = (cls) => { const d = document.createElement('section'); d.className = 'hub_sec ' + cls; d.hidden = true; view.append(d); return d; };
    const secB = place('hub_sec_bar');
    const secS = place('hub_sec_smart');
    const secT = place('hub_sec_titles');
    const secC = {person: place('hub_sec_people'), live: place('hub_sec_live'), radio: place('hub_sec_radio'), video: place('hub_sec_video')};
    const secR = place('hub_sec_tor');
    const secF = place('hub_sec_files');
    const COMPACT_LABEL = {person: 'hub_people', live: 'hub_live', radio: 'hub_radio', video: 'hub_videos'};

    const warmP = warm();
    let list = (await TN.providers('search')).filter((p) => typeof p.search === 'function' && !(typeof p.idle === 'function' && p.idle()));
    let only = null;
    if (cat) { try { const SE = await TN.provider('srcedit'); only = SE && SE.providersOf(cat); } catch (e) { only = null; } }
    if (only) list = list.filter((p) => only.includes(p.name));
    if (!ctx.current()) return;
    const names = new Set(list.map((p) => p.name));
    const wantC = {video: 'video', live: 'live', radio: 'radio'}[cat] || '';   // 7.0.3 M: content filter for providers that declare content (mysrc)
    const jobs = list.map((p) => ({label: p.label || p.name, name: p.name, of: p, run: (o) => askOnce({name: p.name, of: p.search, run: (x) => p.search(x.query, x)}, wantC && p.content ? Object.assign({}, o, {content: wantC}) : o, wantC)}));
    // 9.4.8: My sources -> one chip and one group per source the owner added, exactly like a built-in source (one
    // shared search; each chip shows its own source's rows, count, hidden-broken note)
    const mi = jobs.findIndex((j) => j.name === 'mysrc');
    const MS = mi >= 0 ? list.find((p) => p.name === 'mysrc') : null;
    if (MS && typeof MS.list === 'function' && MS.chipsOf && MS.rowsFor) {
      let own = [];
      try { own = MS.chipsOf(MS.list(), wantC); } catch (e) { own = []; }
      if (own.length) {
        const run0 = jobs[mi].run;
        const shared = {};
        // 11.15.4: one shared search, and each source's chip and rows as soon as that source answered
        const ask = (o) => {
          if (shared[o.query]) return shared[o.query];
          const S = shared[o.query] = {by: {}, all: null};
          own.forEach((c) => { let ok; S.by[c.id] = {p: new Promise((r) => { ok = r; }), ok}; });
          S.all = Promise.resolve(run0(Object.assign({}, o, {onSource: (id, r) => { if (S.by[id]) S.by[id].ok(r); }}))).catch(() => []);
          return S;
        };
        jobs.splice(mi, 1, ...own.map((c) => ({label: c.name, name: 'mysrc', run: (o) => { const S = ask(o); return Promise.race([S.by[c.id].p, S.all]).then((r) => MS.rowsFor(r, c.name, c.id)); }})));
      }
    }
    for (const [k, fn, mod] of fallbacks) if (!names.has(mod) && TN.providerOn(mod) && (!only || only.includes(mod))) jobs.push({label: TN.t(k), name: mod, run: (o) => fn(o.query)});
    try {                                      // topics: only what this visit already loaded (no new requests)
      const tp = TN.providerOn('topics') && (!only || only.includes('topics')) ? await TN.provider('topics') : null;
      if (tp && tp.searchLoaded) jobs.push({label: TN.t('hub_topics'), name: 'topics', run: async (o) => {
        const Y = await TN.provider('yt');
        const found = tp.searchAll && Y && Y.ready && Y.ready() ? await tp.searchAll(o.query, {signal: o.signal}) : tp.searchLoaded(o.query);
        const shown = found.slice(0, 30);
        return shown.map((v) => ({title: v.title, sub: v.channel, img: v.img, kind: 'wide', open: () => Y.play(v, {list: shown}), embed: {kind: 'youtube', id: v.id}}));
      }});
    } catch (e) {}
    // 6.7.6: the sources in one fixed order (sources.js SRC_FIRST) - now the
    // order of the chips and of the files of no title inside the single-files group
    await warmP;
    let SRC = null;
    try { SRC = await TN.provider('sources'); } catch (e) { SRC = null; }
    // 11.6.0 (owner): a file / video row with Hebrew subtitles inside (its name or Telegram caption says so) comes first
    const heSub = SRC && typeof SRC.heEmbedded === 'function' ? (it) => { try { return SRC.heEmbedded(it); } catch (e) { return false; } } : null;
    // 9.4.9: the name cleaner (matcher.js) for every source's titles
    let MT = self.TNMatcher || null;
    if (!MT) { try { await TN.load('matcher'); } catch (e) {} MT = self.TNMatcher || null; }
    // 11.6.0: an episode search keeps only that episode (the build's providers.exact): files / videos of other episodes
    // ("S01E01" for "S01E10", a whole-show answer of the second, wider query) were listed as results
    let EP = null;
    if (want.season != null || want.episode != null) { EP = self.TNEpmatch || null; if (!EP) { try { await TN.load('epmatch'); } catch (e) {} EP = self.TNEpmatch || null; } }
    // (a video named "פרק 10" with no season is kept for "עונה 1 פרק 10": many channels name episodes that way)
    const epOk = (it, name) => {
      if (!EP || !EXACT[name] || typeof EP.parse !== 'function') return true;
      let p = EP.parse(String(it.raw || it.title));
      if (p[0] == null && p[1] == null) p = EP.parse(String(it.sub || ''));
      if (want.episode != null && p[1] !== want.episode) return false;
      if (want.season == null) return true;
      return p[0] === want.season || (p[0] == null && want.episode != null);
    };
    if (!ctx.current()) return;
    const order = srcOrder(SRC, jobs.map((j) => j.name));
    jobs.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    const yt = list.find((p) => p.name === 'yt');
    if (yt && yt.ready && !yt.ready()) status.insertAdjacentHTML('afterend', `<p class="hint"><a href="#/youtube">${TN.esc(TN.t('hub_yt_need'))}</a></p>`);

    // 5.2.1: "sources searched" - one chip per source with what it gave: a number, "nothing", "not connected" (a
    // link to the place that connects it) or "no answer". 24/12: at the end of the page (the titles take the focus first)
    const srcBar = document.createElement('div');
    srcBar.className = 'hub_srcs';
    srcBar.setAttribute('aria-label', TN.t('hub_srcs'));
    if (!document.getElementById('hub_srcs_css')) {
      const st = document.createElement('style');
      st.id = 'hub_srcs_css';
      // 6.5.1: 36 px pills (40 on touch, a TV size), theme colours, and a pill that does nothing is not a focus stop
      st.textContent = '.hub_srcs{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 14px}.hub_src{display:inline-flex;gap:6px;align-items:center;min-height:36px;padding:0 12px;border-radius:999px;' +
        'border:1px solid var(--line,rgba(127,127,127,.35));font-size:13px;color:inherit;text-decoration:none;background:none;cursor:pointer;font-family:inherit}' +
        '@media (pointer:coarse){.hub_src{min-height:44px}}html[data-shell="phone"] .hub_src{min-height:44px}html[data-shell="tv"] .hub_src{min-height:3.5rem;padding:0 1rem;font-size:inherit}' +
        '.hub_src[disabled]{cursor:default}.hub_src b{font-weight:600}.hub_src.ok{border-color:var(--ok,#3ddc84)}.hub_src.ok i{color:var(--ok,#3ddc84)}.hub_src.wait{opacity:.7}.hub_src.none{opacity:.6}' +
        '.hub_src.off,.hub_src.late{border-color:var(--accent-text,#ffc857)}.hub_src i{font-style:normal}';
      document.head.append(st);
    }
    const srcHead = document.createElement('p');
    srcHead.className = 'hint hub_srch';
    srcHead.textContent = TN.t('hub_srcs');
    view.append(srcHead, srcBar);
    const again = TN.button('btn ghost hub_again', TN.t('hub_retry'), () => research());       // 11.15.4: the answers of this visit are kept, so asking anew has its own button
    view.append(again);
    const research = () => { MEMO.clear(); FORCE = qAll; TN.route(); };
    const chips = jobs.map((j) => {
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'hub_src wait';
      c.disabled = true;                          // (a waiting pill does nothing; mark() enables the ones that do)
      c.innerHTML = `<b>${TN.esc(j.label)}</b><i>…</i>`;
      srcBar.append(c);
      return c;
    });
    const LINK = {tgsearch: '#/tglogin', yt: '#/services', rd: '#/services'};
    list.forEach((p) => { if (p.link && !LINK[p.name]) LINK[p.name] = p.link; });
    const secOf = [];                                  // the place each source's rows went to (its chip scrolls there)
    const mark = (i, state, n) => {
      const c = chips[i], name = jobs[i].name;
      c.className = 'hub_src ' + state;
      c.lastChild.textContent = state === 'ok' ? String(n) : TN.t(state === 'off' ? 'hub_src_off' : state === 'late' ? 'hub_src_late' : 'hub_src_none');
      c.onclick = state === 'ok' ? () => { const s = secOf[i]; if (s && s.scrollIntoView) s.scrollIntoView({behavior: 'smooth', block: 'start'}); const f = s && s.querySelector('.hub_fh,.card,button'); if (f) { try { f.focus({preventScroll: true}); } catch (e) { void e; } } }
        : state === 'off' && LINK[name] ? () => TN.go(LINK[name]) : null;
      c.disabled = !c.onclick;
    };
    // is a source that gave nothing simply not connected?
    const isOff = async (name) => {
      try {
        if (name === 'tgsearch') { const TG = await TN.tg(); return !(TG && TG.state && TG.state() === 'on'); }
        if (name === 'yt') return !!(yt && yt.ready && !yt.ready());
        // 11.6.0: Real-Debrid with no account answered "none" - its chip now says "not connected" and links to it
        { const op = list.find((p) => p.name === name); if (op && typeof op.connected === 'function') return !op.connected(); }
        if (name === 'rd') { const rp = list.find((p) => p.name === 'rd'); return !!(rp && typeof rp.hasToken === 'function' && !rp.hasToken()); }
      } catch (e) { return name === 'tgsearch'; }
      return false;
    };

    // ---- films and series: one rich card per title (poster, name, year, kind, rating, files found), ranked once the
    // catalogues answered (or 1.2 s after the first one); a later catalogue re-ranks only while the focus is not in it
    const qy = queryYear(want.show || q), full = (want.show || q).trim();
    const titleJobs = jobs.filter((j) => CLASS_SRC[j.name] === 'title').length;
    let titleLeft = titleJobs, tTimer = 0, tDrawn = false, tOpen = false, titles = [];
    const tPool = [];
    const tH = document.createElement('h2'), tG = document.createElement('div'), tMore = TN.button('morebtn hub_tmore', '', () => { tOpen = !tOpen; drawTitles(true); });
    tG.className = 'grid hub_tgrid';
    tMore.hidden = true;
    tMore.setAttribute('data-k', 'more:titles');
    const tSk = document.createElement('div');
    if (titleJobs) { secT.hidden = false; secT.append(tSk); if (TN.skeleton) TN.skeleton(6, 'poster', tSk); }
    const TOPN = 12;
    const isTv = !!(TN.shell && TN.shell() === 'tv');
    let akaT = null, aka = [];                          // 11.15.4: the title that carries the typed name, with its names in the other languages (names.js)
    // a file called "Fauda" belongs to the card "פאודה" also when the catalogue gave only the Hebrew name
    const giveNames = (l) => { if (akaT && aka.length) { const T = l.find((x) => x.meta && x.meta.type === akaT.type && akaT.id && String(x.meta.tmdb) === String(akaT.id)) || (!akaT.id && l.find((x) => x.meta && x.meta.type === akaT.type && tierOf(x.meta.names, full) === 0)); if (T) aka.forEach((n) => { if (!T.meta.names.some((x) => key0(x) === key0(n))) T.meta.names.push(n); }); } return l; };
    // ---- 11.15.4 (owner: the display): the filter line - what was found, by kind, with counts; one press shows only that kind
    let fil = '';
    const bar = document.createElement('div'), barB = {};
    bar.className = 'chips hub_bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', TN.t('hub_f_lab'));
    secB.append(bar);
    const KINDS = [['', 'hub_all'], ['movie', 'hub_f_movie'], ['tv', 'hub_f_tv'], ['torrent', 'hub_f_tor'], ['file', 'hub_f_file'], ['video', 'hub_videos'], ['live', 'hub_live'], ['radio', 'hub_radio'], ['person', 'hub_people']];
    const kindN = (k) => (k === 'movie' || k === 'tv' ? titles.filter((T) => (T.meta || {}).type === k).length : k === 'file' ? files.length : k === 'torrent' ? tors.length : k ? (comp[k] ? comp[k].items.length : 0) : 1);
    function drawBar() {
      if (!ctx.current()) return;
      const n = {};
      KINDS.forEach(([k]) => { n[k] = kindN(k); });
      if (fil && !n[fil]) { fil = ''; applyFil(); }
      KINDS.forEach(([k, l], x) => {
        let b = barB[k];
        if (!b && n[k]) {
          b = barB[k] = document.createElement('button');
          b.type = 'button'; b.className = 'chip'; b.setAttribute('data-key', 'hf:' + (k || 'all'));
          b.onclick = () => { fil = fil === k ? '' : k; applyFil(); };
          const next = KINDS.slice(x + 1).map(([y]) => barB[y]).find(Boolean);
          bar.insertBefore(b, next || null);
        }
        if (!b) return;
        b.hidden = !n[k];
        b.textContent = TN.t(l) + (k ? ' ' + n[k] : '');
        b.classList.toggle('on', fil === k);
        b.setAttribute('aria-pressed', String(fil === k));
      });
      // (a TV takes the focus to the first thing on the page: the line comes together with the titles, not before them)
      secB.hidden = isTv && (!tDrawn && titleLeft > 0) || KINDS.slice(1).filter(([k]) => n[k]).length < 2;
    }
    function applyFil() {
      const T = fil === 'movie' || fil === 'tv';
      secS.classList.toggle('hub_no', !!fil);
      secT.classList.toggle('hub_no', !!fil && !T);
      secF.classList.toggle('hub_no', !!fil && fil !== 'file');
      secR.classList.toggle('hub_no', !!fil && fil !== 'torrent');
      if (fil === 'torrent' && !rOpen) { rOpen = true; paintTor(true); }
      Object.keys(secC).forEach((c) => secC[c].classList.toggle('hub_no', !!fil && fil !== c));
      if (tDrawn) drawTitles(true);
      if (comp[fil] && comp[fil].more && comp[fil].more.showAll) comp[fil].more.showAll();
      if (fil === 'file' && !fOpen) { fOpen = true; paintFiles(true); }
      drawBar();
    }
    const isPhoto = (u) => { try { return PHOTO.test(new URL(u, document.baseURI).host + '/'); } catch (e) { return false; } };
    function titleCard(T) {
      const m = T.meta || {}, u = T.img && T.img !== 'icon.png' ? T.img : '';
      const sub = [m.year || '', TN.t(m.type === 'tv' ? 'hub_t_tv' : 'hub_t_movie')].filter(Boolean).join(' · ');
      const rt = +m.rating > 0 ? (+m.rating).toFixed(1) : '';
      // "Fauda season 2": a series opens at that season's episodes
      const seasonHref = m.type === 'tv' && want.season != null && m.tmdb && TN.hasTmdbKey() ? '#/catalog/' + new URLSearchParams({m: 'tv', v: 'episodes', id: String(m.tmdb), s: String(want.season)}) : '';
      const href = seasonHref || T.href || '';
      const ph = !!u && isPhoto(u);
      const el = TN.card(u, T.title, sub, seasonHref ? () => TN.go(seasonHref) : () => T.open(), '', '', {href, key: 'st:' + T.k, mono: !u, cover: ph, sharp: ph,
        hero: m.overview || m.backdrop ? {title: T.title, meta: sub + (rt ? ' · ★ ' + rt : ''), text: m.overview || '', backdrop: m.backdrop || ''} : undefined});
      const im = rt && el && el.querySelector ? el.querySelector('.img') : null;          // the rating on the poster (the line under it stays short)
      if (im) { const r = document.createElement('span'); r.className = 'hub_rt'; r.textContent = '★ ' + rt; r.setAttribute('aria-label', '★ ' + rt); im.append(r); }
      if (m.overview && el && el.append) { const d = document.createElement('div'); d.className = 'hub_ov'; d.dir = 'auto'; d.textContent = m.overview; el.append(d); }      // 11.15.1: the description beside the poster (not on a TV: the focused card shows it on top)
      const other = (m.names || []).filter((n) => key0(n) !== key0(T.title));
      if (el && el.setAttribute) { el.setAttribute('title', [T.title].concat(other.slice(0, 1)).join(' · ')); el.classList.add('hub_tcard'); }
      return el;
    }
    // the title that is called exactly what was typed: a wide card, and under it what is usually wanted next
    let bestB = null;
    function bestActs(T) {
      const m = T.meta, d = document.createElement('div');
      d.className = 'hub_bact';
      const add = (key, text, fn) => { const b = TN.button('btn' + (d.childElementCount ? ' ghost' : ''), text, fn); b.setAttribute('data-key', key); d.append(b); return b; };
      if (m.tmdb && /^\d+$/.test(String(m.tmdb)) && TN.hasTmdbKey()) {
        if (m.type === 'movie') add('hb:play', TN.t('hub_links'), async () => { const S = await TN.provider('sources').catch(() => null); if (S && S.open) S.open({type: 'movie', id: m.tmdb, title: T.title, original: (m.names || []).find((x) => key0(x) !== key0(T.title)) || '', year: m.year || undefined, poster: T.img || ''}); else T.open(); });
        else add('hb:eps', TN.t('hub_eps'), () => TN.go('#/catalog/' + new URLSearchParams({m: 'tv', v: 'episodes', id: String(m.tmdb), s: String(want.season != null ? want.season : 1)})));
      }
      const f = add('hb:files', '', () => filesOf(T));
      f.hidden = true;
      bestB = {T, files: f};
      return d;
    }
    function filesOf(T) {
      if (fil && fil !== 'file') { fil = ''; applyFil(); }
      fOpen = true;
      paintFiles(true);
      const h = Array.from(fB.querySelectorAll('.rg_h')).find((x) => { const b = x.querySelector('b'); return b && b.textContent === T.title; }) || fB.querySelector('.rg_h') || fH;
      if (h.getAttribute('aria-expanded') === 'false' && h !== fH) h.click();
      try { h.focus({preventScroll: true}); } catch (e) { void e; }
      if (h.scrollIntoView) h.scrollIntoView({behavior: 'smooth', block: 'start'});
    }
    function badges() {                                 // the "N files" mark on each title card, in place
      const n = new Map();
      files.forEach((f) => { if (f.tk) n.set(f.tk, (n.get(f.tk) || 0) + 1); });
      if (bestB) { const c = bestB.T ? n.get(bestB.T.k) || 0 : 0; bestB.files.hidden = !c; bestB.files.textContent = TN.t('hub_hisfiles', c); }
      tG.querySelectorAll('.hub_tcard').forEach((el) => {
        const k = String(el.getAttribute('data-key') || '').slice(3), c = n.get(k) || 0;
        let b = el.querySelector('.hub_nf');
        if (!c) { if (b) b.remove(); return; }
        if (!b) { b = document.createElement('span'); b.className = 'badge hub_nf'; el.insertBefore(b, el.firstChild); }
        b.textContent = TN.t(c === 1 ? 'hub_nfile1' : 'hub_nfiles', c);
      });
    }
    function drawTitles(force) {
      clearTimeout(tTimer); tTimer = 0;
      if (!ctx.current()) return;
      const next = rankTitles(giveNames(mergeTitles(tPool)), qy.text, {year: qy.year, tv: want.season != null || want.episode != null, full, also});
      const focusIn = tG.contains(document.activeElement);
      if (tDrawn && focusIn && !force) {               // the focus is on a card: the new titles join at the end, nothing moves
        const had = new Set(titles.map((T) => T.k));
        const add = next.filter((T) => !had.has(T.k));
        titles = titles.map((T) => next.find((x) => x.k === T.k) || T).concat(add);
      } else titles = next;
      tDrawn = true;
      if (tSk.parentNode) tSk.remove();
      if (!titles.length) { secT.hidden = !titleLeft; rematch(); drawBar(); return; }
      secT.hidden = false;
      if (!tH.parentNode) secT.append(tH, tG, tMore);
      const all = fil === 'movie' || fil === 'tv' ? titles.filter((T) => (T.meta || {}).type === fil) : titles;
      tH.innerHTML = `<span dir="auto">${TN.esc(TN.t(fil === 'movie' ? 'hub_f_movie' : fil === 'tv' ? 'hub_f_tv' : 'hub_titles'))}</span> <small>${all.length}</small>`;
      const shown = tOpen ? all : all.slice(0, TOPN);
      const keep = focusIn ? document.activeElement.getAttribute('data-key') : '';
      if (tDrawn && focusIn && !force) {
        const have = new Set(Array.from(tG.children).map((el) => el.getAttribute('data-key')));
        shown.forEach((T) => { if (!have.has('st:' + T.k)) tG.append(titleCard(T)); });
      } else {
        tG.textContent = '';
        bestB = null;
        shown.forEach((T, x) => {
          const el = titleCard(T);
          tG.append(el);
          if (x) return;
          if (isTv) { if (el && el.setAttribute) el.setAttribute('data-autofocus', ''); } else if (T.tier <= 0 && el && el.classList) { el.classList.add('hub_best'); tG.append(bestActs(T)); }
        });
        if (keep) { const el = Array.from(tG.children).find((x) => x.getAttribute('data-key') === keep); if (el) { try { el.focus({preventScroll: true}); } catch (e) { void e; } } }
      }
      const rest = all.length - TOPN;
      tMore.hidden = rest <= 0;
      tMore.textContent = tOpen ? TN.t('hub_grp_less') : TN.t('hub_titles_more', Math.max(0, rest));
      tMore.setAttribute('aria-expanded', tOpen ? 'true' : 'false');
      rematch();
      drawBar();
    }
    function titleDone() {
      titleLeft--;
      if (titleLeft <= 0 || tDrawn) drawTitles();
      else if (tPool.length && !tTimer) tTimer = setTimeout(drawTitles, 1200);
    }

    // ---- people / channels / radio / videos: compact (two cards and "show N more"), fed by every source of the kind
    const comp = {};
    function addCompact(cls, rows, j, i) {
      let C = comp[cls];
      if (!C) {
        const sec = secC[cls], h = document.createElement('h2'), g = document.createElement('div');
        g.className = 'grid';
        sec.hidden = false;
        sec.append(h, g);
        C = comp[cls] = {sec, h, g, items: [], hidden: [], more: null};
        C.more = groupCards(SRC, {name: 'grp_' + cls, label: TN.t(COMPACT_LABEL[cls])}, C.items, g, sec);
      }
      rows.forEach((it) => C.items.push(it));
      C.h.innerHTML = `<span dir="auto">${TN.esc(TN.t(COMPACT_LABEL[cls]))}</span> <small>${C.items.length}</small>`;
      if (C.more && C.more.repaint) C.more.repaint();
      if (!secOf[i]) secOf[i] = C.sec;
      drawBar();
    }
    function hideCompact(cls, rows) {                  // 11.4.x: the junk filter can be wrong - one tap shows what it hid
      const C = comp[cls];
      if (!C || !rows.length) return;
      rows.forEach((it) => C.hidden.push(it));
      if (!C.hb) {
        C.hb = document.createElement('button'); C.hb.type = 'button'; C.hb.className = 'chip hub_showhid';
        C.hb.onclick = () => { C.hidden.splice(0).forEach((it) => C.items.push(it)); if (C.more) C.more.showAll(); C.h.innerHTML = `<span dir="auto">${TN.esc(TN.t(COMPACT_LABEL[cls]))}</span> <small>${C.items.length}</small>`; C.hb.remove(); };
        C.sec.append(C.hb);
      }
      C.hb.textContent = TN.t('hub_show_hidden', C.hidden.length);
    }

    // ---- 11.16.0 (owner): torrents, a category of their own: what is ready first, then by picture and seeds; the first few
    // and one button for all. A late row never moves the list under the viewer's focus
    const tors = [], RN = 6;
    let rOpen = false, rf = '';
    const rH = document.createElement('h2'), rBar = document.createElement('div'), rG = document.createElement('div'), rP = document.createElement('p');
    const rM = TN.button('morebtn', '', () => { rOpen = !rOpen; paintTor(true); });
    rM.setAttribute('data-key', 'more:tor');
    rG.className = 'hub_tb'; rP.className = 'hint'; rBar.className = 'chips hub_bar hub_fbar';
    rBar.setAttribute('role', 'group'); rBar.setAttribute('aria-label', TN.t('hub_f_lab'));
    secR.append(rH, rP, rBar, rG, rM);
    const RF = [['', () => true, 'hub_all'], ['ready', (x) => x.it.ready, 'hub_tor_ready'], ['he', (x) => x.he, 'hub_he_sub'], ['4k', (x) => x.q >= 2000, 'hub_f_q4k'], ['fhd', (x) => x.q >= 1080, 'hub_f_fhd']];
    function torRow(x) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'hub_frow hub_trow'; b.setAttribute('data-key', x.key);
      const chip = (s, c) => `<span class="hub_fchip${c || ''}" dir="auto">${TN.esc(s)}</span>`;
      b.innerHTML = `<span class="hub_fi" aria-hidden="true">▶</span><span class="hub_ft"><b dir="auto">${TN.esc(x.it.title)}</b><span class="hub_fcs">${[x.it.ready ? chip(TN.t('hub_tor_ready'), ' src') : '', x.he ? chip(TN.t('hub_he_sub')) : '',
        x.it.seeds ? chip(TN.t('hub_tor_seeds', x.it.seeds)) : ''].concat([x.label === TN.t('hub_tor') ? '' : x.label].concat(String(x.it.sub || '').split(/\s*·\s*/)).filter((s, k, l) => s && l.indexOf(s) === k).map((s) => chip(s))).join('')}</span></span>`;
      if (x.it.raw) b.title = x.it.raw;
      b.onclick = () => x.it.open();
      return b;
    }
    function paintTor(force) {
      if (!ctx.current()) return;
      secR.hidden = !tors.length;
      if (secR.hidden) return;
      rH.innerHTML = `<span dir="auto">${TN.esc(TN.t('hub_tor'))}</span> <small>${tors.length}</small>`;
      const one = tors.find((x) => x.it.ep);              // (a series with no episode typed: its first one was asked for)
      rP.hidden = !one;
      if (one) rP.textContent = TN.t('hub_tor_ep', one.it.ep[0], one.it.ep[1]);
      const L = self.TNTorList, fit = (RF.find((f) => f[0] === rf) || RF[0])[1], l = (L ? L.order(tors.map((x) => ({ready: x.it.ready, q: x.q, seeds: x.it.seeds, x}))).map((o) => o.x) : tors).filter(fit);
      const show = rOpen ? l : l.slice(0, RN), at = document.activeElement, in0 = secR.contains(at), k0 = in0 ? at.getAttribute('data-key') : '';
      const cs = RF.map(([k, f, s]) => [k, TN.t(s), tors.filter(f).length]).filter((c) => !c[0] || c[0] === rf || (c[2] && c[2] < tors.length));
      rBar.hidden = tors.length < 4 || cs.length < 2;
      rBar.textContent = '';
      cs.forEach(([k, s, c]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'chip' + (k === rf ? ' on' : ''); b.setAttribute('aria-pressed', String(k === rf)); b.setAttribute('data-key', 'rf:' + k);
        b.textContent = s + ' ' + c;
        b.onclick = () => { rf = rf === k ? '' : k; paintTor(true); };
        rBar.append(b);
      });
      rM.hidden = l.length <= RN;
      rM.textContent = rOpen ? TN.t('hub_grp_less') : TN.t('hub_tor_more', l.length);
      if (!force && rG.contains(at)) { const had = new Set(Array.from(rG.children).map((e) => e.getAttribute('data-key'))); if (rOpen) l.filter((x) => !had.has(x.key)).forEach((x) => rG.append(torRow(x))); } else { rG.textContent = ''; show.forEach((x) => rG.append(torRow(x))); }
      if (in0 && !secR.contains(document.activeElement)) { const b = Array.from(secR.querySelectorAll('button')).find((e) => !e.hidden && e.getAttribute('data-key') === k0) || rG.firstChild; if (b) b.focus({preventScroll: true}); }
    }
    function addTor(rows, j, i) {
      rows.forEach((it0) => {
        const it = it0.raw ? it0 : cleanItem(it0, MT, 'rd'), m = it.tg && it.tg.link, r = it.torrent;
        const h = String((r && (r.hash || r.ih)) || (m && m.hash) || (/btih:([a-z0-9]{32,40})/i.exec(it.url || '') || [])[1] || '').toLowerCase(), key = 't:' + (h || it.title) + ':' + (r && r.hash ? r.fileIdx : -1);
        const had = tors.find((x) => x.key === key || (h && x.h === h && (!r || !x.it.torrent)));
        if (had) { if (it.ready && !had.it.ready) had.it = it; return; }
        tors.push({it, h, key, src: j.name, label: j.label, he: !!(heSub && heSub(it)), q: it.q || fileInfo(it, MT).q || 0});
      });
      paintTor(false);
      drawBar();
      if (!secOf[i]) secOf[i] = secR;
    }

    // ---- single files: always last, closed by default; its header counts every file / single link found
    const files = [], filesHid = [], byName = new Map();
    let fOpen = false, fBroken = 0, fn = 0, ff = '';
    const fH = TN.button('morebtn hub_fh', '', () => { fOpen = !fOpen; paintFiles(true); });
    fH.setAttribute('aria-expanded', 'false');
    fH.setAttribute('data-key', 'more:files');
    const fB = document.createElement('div');
    fB.className = 'hub_fb';
    fB.id = 'hub_fb_' + Date.now().toString(36);
    fB.hidden = true;
    fH.setAttribute('aria-controls', fB.id);
    const fT = document.createElement('h2');
    secF.append(fT, fH, fB);
    const srcOf = (f) => [f.label].concat((f.same || []).map((x) => x.label)).filter((x, k, l) => l.indexOf(x) === k).join(' + ');
    // 11.15.4: the open group has its own line: Hebrew subtitles, the picture, the source
    const FF = [['', () => true, () => TN.t('hub_all')], ['he', (f) => f.he, () => TN.t('hub_he_sub')], ['4k', (f) => f.info.q >= 2000, () => TN.t('hub_f_q4k')], ['fhd', (f) => f.info.q >= 1080, () => TN.t('hub_f_fhd')]];
    const ffOf = () => FF.concat([...new Set(files.reduce((l, f) => l.concat(srcOf(f).split(' + ')), []))].map((s) => ['s:' + s, (f) => srcOf(f).split(' + ').includes(s), () => s]));
    const fits = (f) => { const x = ffOf().find((y) => y[0] === ff); return !x || x[1](f); };
    const fBar = document.createElement('div');
    fBar.className = 'chips hub_bar hub_fbar';
    fBar.setAttribute('role', 'group');
    fBar.setAttribute('aria-label', TN.t('hub_f_lab'));
    function drawFBar() {
      const l = ffOf().map((x) => [x[0], x[2](), files.filter(x[1]).length]).filter((x) => !x[0] || x[0] === ff || (x[2] && x[2] < files.length)), at = document.activeElement, k0 = fBar.contains(at) ? at.getAttribute('data-key') : '';
      fBar.hidden = files.length < 4 || l.length < 2;
      fBar.textContent = '';
      l.forEach(([k, name, n]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'chip' + (k === ff ? ' on' : ''); b.setAttribute('aria-pressed', String(k === ff)); b.setAttribute('data-key', 'ff:' + k);
        b.textContent = name + ' ' + n;
        b.onclick = () => { ff = ff === k ? '' : k; paintFiles(true); const b2 = Array.from(fBar.children).find((x) => x.getAttribute('data-key') === 'ff:' + k) || fBar.firstChild; if (b2) b2.focus({preventScroll: true}); };
        fBar.append(b);
        if (k0 === 'ff:' + k) b.focus({preventScroll: true});
      });
    }
    function fileRow(f, label) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hub_frow';
      b.setAttribute('data-key', 'f:' + f.src + ':' + (f.it.raw || f.it.title));
      const parts = String(f.it.sub || '').split(/\s*·\s*/).filter(Boolean);
      const chipsH = [srcOf(f)].concat(f.he ? [TN.t('hub_he_sub')] : [], parts).map((x, k) => `<span class="hub_fchip${k === 0 ? ' src' : ''}" dir="auto">${TN.esc(x)}</span>`).join('');
      b.innerHTML = `<span class="hub_fi" aria-hidden="true">▶</span><span class="hub_ft"><b dir="auto">${TN.esc(label || f.it.title)}</b><span class="hub_fcs">${chipsH}</span></span>`;
      if (f.it.raw || label) b.title = f.it.raw || f.it.title;
      b.onclick = () => f.it.open();
      f.el = b;
      return b;
    }
    let RG = null;
    const sizeIn = (s) => { const m = /([\d.]+)\s*([GM])B/i.exec(String(s || '')); return m ? parseFloat(m[1]) * (/g/i.test(m[2]) ? 1e9 : 1e6) : 0; };      // (a torrent row states its size in words)
    const rgItem = (f) => { const r = f.it.tg || {}; return {raw: f.it.raw || f.it.title, caption: r.caption, secs: r.duration || (SIQ ? SIQ.secsOf(f.it) : 0), size: r.size || sizeIn(f.it.sub), sub: f.it.sub, he: f.he, f}; };
    if (!self.TNResGroup && TN.loadScript) await TN.loadScript('resgroup.js').catch(() => {});      // (missing: the flat list below)
    const real = (f) => !self.TNResGroup || !self.TNResGroup.core.junk(rgItem(f), MT);      // 11.15.1 (owner): no nameless files, no short clips
    function paintFiles(toggled) {
      if (!ctx.current()) return;
      const n = files.length;
      drawBar();
      secF.hidden = !n && !filesHid.length;
      if (secF.hidden) return;
      fT.innerHTML = `<span dir="auto">${TN.esc(TN.t('hub_files'))}</span> <small>${n}</small>`;
      fH.textContent = fOpen ? TN.t('hub_files_close') : TN.t('hub_files_open', n);
      fH.setAttribute('aria-expanded', fOpen ? 'true' : 'false');
      fB.hidden = !fOpen;
      if (!fOpen) { if (toggled) fB.textContent = ''; return; }
      if (!toggled && fB.firstChild) {                 // open: a late file joins at the end of the list (nothing moves)
        const end = fB.querySelector('.hub_fend');
        drawFBar();
        if (RG) { const add = files.filter((f) => !f.rg && fits(f)); if (add.length) { add.forEach((f) => { f.rg = true; }); RG.add(add.map(rgItem)); } else RG.rematch(); }
        else files.filter((f) => fits(f) && (!f.el || !f.el.isConnected)).forEach((f) => fB.insertBefore(fileRow(f), end));
        tail();
        return;
      }
      fB.textContent = '';
      RG = null;
      files.forEach((f) => { f.rg = false; });
      drawFBar();
      fB.append(fBar);
      if (self.TNResGroup) {                           // 11.15.1 (owner): folders - a series, a film
        RG = self.TNResGroup.mount(fB, {row: (x, label) => fileRow(x.f, label), match: (info) => { const k = matchFile(info, titles, MT); return k ? titles.find((T) => T.k === k) : null; }, on: () => { if (RG && !ff && fT.lastElementChild) fT.lastElementChild.textContent = RG.files(); }});
        const all = sortFiles(files.filter(fits), titles);
        all.forEach((f) => { f.rg = true; });
        RG.add(all.map(rgItem));
        const end = document.createElement('div');
        end.className = 'hub_fend';
        fB.append(end);
        tail();
        return;
      }
      let last = null;
      for (const f of sortFiles(files.filter(fits), titles)) {
        const T = f.tk ? titles.find((x) => x.k === f.tk) : null, g = T ? T.k : '';
        if (g !== last) {
          const n2 = files.filter((x) => (x.tk || '') === g && (!g || titles.some((t2) => t2.k === g))).length;
          const h3 = document.createElement('h3');
          h3.className = 'hub_fg';
          h3.setAttribute('dir', 'auto');
          h3.textContent = T ? T.title + (T.meta && T.meta.year ? ' (' + T.meta.year + ')' : '') + ' · ' + TN.t(n2 === 1 ? 'hub_nfile1' : 'hub_nfiles', n2) : TN.t('hub_files_other');
          fB.append(h3);
          last = g;
        }
        fB.append(fileRow(f));
      }
      const end = document.createElement('div');
      end.className = 'hub_fend';
      fB.append(end);
      tail();
    }
    function tail() {                                  // the notes at the end of the open group
      const end = fB.querySelector('.hub_fend');
      if (!end) return;
      end.textContent = '';
      if (fBroken) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = TN.t('hub_hidden_failed', fBroken); end.append(p); }
      if (filesHid.length) {
        const p = document.createElement('p'); p.className = 'hint'; p.textContent = TN.t('hub_hidden_junk', filesHid.length);
        const sb = document.createElement('button'); sb.type = 'button'; sb.className = 'chip hub_showhid'; sb.textContent = TN.t('hub_show_hidden', filesHid.length);
        sb.onclick = () => {
          const add = filesHid.splice(0);
          add.forEach((f) => { f.tk = matchFile(f.info, titles, MT); files.push(f); });
          badges(); paintFiles(false);
          const first = add[0] && add[0].el;
          if (first) { try { first.focus({preventScroll: true}); first.scrollIntoView({block: 'nearest'}); } catch (e) { void e; } }
        };
        end.append(p, sb);
      }
    }
    // (a file from any source shows its clean name in the group: "Fauda.S03E02.480p.mp4" -> "Fauda S03E02", tags as chips)
    const toFile = (it0, j, i) => { const it = classOf(j.name, it0) === 'file' && !it0.raw ? cleanItem(it0, MT, 'mysrc') : it0; return toFile0(it, j, i); };
    const toFile0 = (it, j, i) => ({it, src: j.name, label: j.label, ji: i, n: fn++, he: !!(heSub && heSub(it)), info: fileInfo(it, MT), tk: ''});
    function addFiles(rows, j, i) {
      rows.forEach((it) => { const f = toFile(it, j, i); if (!real(f)) return;
        // the same file from another source: one row, both sources named; the one that comes first in the sources' order plays
        const k = sameKey(f.it), twin = k && (byName.get(k) || []).find((x) => x.src !== f.src && sameFile(x.it, f.it));
        if (twin) {
          if (f.ji < twin.ji) { const a = {it: twin.it, label: twin.label, src: twin.src}; twin.it = f.it; twin.label = f.label; twin.src = f.src; twin.ji = f.ji; twin.same = [a].concat(twin.same || []); } else (twin.same = twin.same || []).push({it: f.it, label: f.label, src: f.src});
          const c = twin.el && twin.el.querySelector('.hub_fchip.src');
          if (c) c.textContent = srcOf(twin);
          return;
        }
        if (k) { if (!byName.has(k)) byName.set(k, []); byName.get(k).push(f); }
        f.tk = matchFile(f.info, titles, MT); files.push(f); });
      badges();
      paintFiles(false);
      if (!secOf[i]) secOf[i] = secF;
    }
    function rematch() {                               // the titles changed: which title each file belongs to
      let moved = false;
      files.concat(filesHid).forEach((f) => { const k = matchFile(f.info, titles, MT); if (k !== f.tk) { f.tk = k; moved = true; } });
      badges();
      if (moved && fOpen && !fB.contains(document.activeElement)) paintFiles(true);
      else paintFiles(false);
    }

    const groups = [];
    let left = jobs.length, total = 0;
    // 11.15.4: who is still searching, by name; at the end how much was searched and found
    const busy = jobs.map(() => 1);
    const say = () => {
      if (!ctx.current()) return;
      const l = [...new Set(jobs.filter((j, i) => busy[i] > 0).map((j) => j.label))];
      status.textContent = l.length === jobs.length ? TN.t('hub_wait', jobs.length) : l.length ? TN.t('hub_still', l.length > 3 ? TN.t('hub_and', l.slice(0, 3).join(', '), l.length - 3) : l.join(', ')) : total ? TN.t('hub_all_done', jobs.length, total) : '';
    };
    const free1 = (i) => { busy[i]--; say(); };
    say();
    const ctl = new AbortController();
    // 11.2 (searchiq.js): query understanding + junk filter + re-rank; the AI part never holds a source back
    let SIQ = self.TNSearchIQ || null;
    if (!SIQ && TN.loadScript) { try { await TN.loadScript('searchiq.js'); } catch (e) { void e; } SIQ = self.TNSearchIQ || null; }
    let qiq = SIQ ? SIQ.understand(q) : null;
    const qiqAi = SIQ ? SIQ.understandAi(q, {signal: ctl.signal, timeout: 5000}).then((v) => { if (v) qiq = v; return qiq; }).catch(() => qiq) : Promise.resolve(null);
    const offRoute = TN.on('route', () => { if (!ctx.current()) { ctl.abort(); offRoute(); } });
    let nFailed = 0;
    // 11.15.1 (owner: every source, in full): Telegram answers at once with what its search over all chats gives; then every
    // chat is searched by itself and the bots are asked, and what they find joins the page here
    const seenTg = new Set();
    let emptyEl = null, smart = null;
    const tgKeys = (it, i) => (it.tg ? ['m' + it.tg.chat_id + ':' + it.tg.msg_id].concat(it.tg.doc_id ? ['d' + it.tg.doc_id] : []) : ['t' + i + '|' + (it.raw || it.title) + '|' + (it.sub || '')]);
    const isNew = (it, i) => !tgKeys(it, i).some((x) => seenTg.has(x)), note = (rows, i) => rows.filter((it) => { const n = isNew(it, i); tgKeys(it, i).forEach((x) => seenTg.add(x)); return n; });
    // the typed words, and every other name the results may carry: a file called "Fauda" is no stray result of "פאודה"
    const qx = () => (SIQ && (also.length || aka.length) ? SIQ.mergeAi(qiq, {alt: also.concat(aka)}) : qiq);
    function lateRows(j, i, rows) {
      if (!ctx.current() || !rows) return;
      let add = rank(cleanItems(rows.filter((it) => it && it.title && typeof it.open === 'function' && epOk(it, j.name) && isNew(it, i)), MT, j.name), q);
      if (SIQ && add.length && CLASS_SRC[j.name] !== 'title' && j.name !== 'torrents') { const vid = VID.test(j.name); try { add = SIQ.refine(add, qx(), {video: vid, dropOff: vid}); } catch (e) { void e; } }
      add = note(add, i);
      if (!add.length) return;
      if (emptyEl) { emptyEl.remove(); emptyEl = null; }
      total += add.length;
      const g = groups[i] = groups[i] || {items: [], name: j.name};
      g.items = g.items.concat(add);
      mark(i, 'ok', g.items.length);
      const by = {};
      add.forEach((it) => { const c = classOf(j.name, it); (by[c] = by[c] || []).push(it); });
      Object.keys(by).forEach((c) => { if (c === 'title') { tPool.push(...by[c]); drawTitles(); } else if (c === 'file') addFiles(by[c], j, i); else if (c === 'torrent') addTor(by[c], j, i); else addCompact(c, by[c], j, i); });
      say();
    }
    const VID = /^(?:yt|dailymotion|tgsearch|ia|archive|freevid)$/;
    // what was probably meant: at once from the typed letters, else from the AI (one cheap call, kept a week)
    let MN = self.TNMeant || null;
    if (!MN && TN.loadScript) { try { await TN.loadScript('meant.js'); } catch (e) { void e; } MN = self.TNMeant || null; }
    // 11.15.1 (owner): an actor, conditions, "like X", a plot: its own answer on top of the page (smart.js). "Did you
    // mean" is for a name only
    const seen = MN && MN.watch && !beside.length ? MN.watch() : null;
    let SM = self.TNSmart || null;
    if (!SM && TN.loadScript) { try { await TN.loadScript('smart.js'); } catch (e) { void e; } SM = self.TNSmart || null; }
    const smartP = !SM || beside.length || cat || want.season != null || want.episode != null ? Promise.resolve(null) : SM.run(q, {signal: ctl.signal}).catch(() => null).then((a) => {
      if (!a || !ctx.current()) return null;
      const at = document.activeElement;
      if (a.under) secT.after(secS);
      SM.draw(secS, a, {q});
      secS.hidden = false;
      if (a.kind === 'people') secC.person.classList.add('hub_off');
      if (emptyEl) { emptyEl.remove(); emptyEl = null; }
      if (at && at !== document.body && at.scrollIntoView && secT.contains(at)) at.scrollIntoView({block: 'nearest'});      // (what came on top does not push away the card the viewer is on)
      smart = a;
      return a;
    });
    const meantP = !MN || beside.length ? Promise.resolve(null) : smartP.then((a) => (a && a.kind !== 'key' ? (seen && seen.end(), {exact: false, items: SM.names(a).map((title) => ({title, score: 1}))}) : !ctx.current() ? (seen && seen.end(), null) : MN.show(want.show || q, {signal: ctl.signal, watch: seen, current: () => ctx.current(), holder: mnP, go: (v) => TN.go('#/search/' + encodeURIComponent(v))}))).catch(() => null);
    const moreP = beside.length ? Promise.resolve(beside) : meantP.then((r) => { also = MN && r ? MN.names(r) : []; if (also.length && tDrawn) drawTitles(); return also; });
    // 11.15.4 (owner: every source, in full): the title's own other names. "פאודה" is a well known title, so no other name was
    // looked for, and a library full of "Fauda.S01E01" files answered "nothing"
    const akaP = beside.length || !self.TNNames ? Promise.resolve([]) : self.TNNames.of(qy.text).then((r) => {
      if (!r || !ctx.current()) return [];
      akaT = r; aka = r.names || [];
      if (tDrawn && aka.length) drawTitles();
      return aka;
    }).catch(() => []);
    // how many of them a source is asked for: a library is searched on the spot; YouTube has a daily allowance
    const akaMax = (j) => (['title', 'radio', 'live', 'torrent'].includes(CLASS_SRC[j.name]) || j.name === 'tgsearch' ? 0 : j.name === 'yt' || j.name === 'topics' || j.name === 'telemedia' ? 1 : /^(?:rd|tblib|gdfiles|shelf)$/.test(j.name) ? 6 : 3);
    // the other sources are asked for those names as well, beside the typed words
    const askMore = (j, i, opts) => {
      const had = new Set([key0(q)]);
      const each = (P, max) => { busy[i]++; return P.then((l) => Promise.all((j.name === 'tgsearch' || j.name === 'torrents' ? [] : l).filter((n) => !had.has(key0(n)) && had.add(key0(n))).slice(0, max)
        .map((n) => Promise.resolve().then(() => j.run(opts(n + (CLASS_SRC[j.name] !== 'title' && want.season != null ? ' ' + seLabel(want) : '')))).then((rows) => lateRows(j, i, rows), () => {})))).catch(() => {}).then(() => free1(i)); };
      return Promise.all([each(moreP, 6), akaMax(j) ? each(akaP, akaMax(j)) : null]);
    };
    const tgJob = jobs.some((j) => j.name === 'tgsearch');
    if (tgJob) TN.provider('tgsearch').then((S) => { if (S && S.showCover) S.showCover(covP, q, () => ctx.current()); }).catch(() => {});
    await Promise.all(jobs.map(async (j, i) => {
      // (another name than the typed one: the sources that go by want.show get that name)
      const opts = (query) => Object.assign({query: j.name === 'tgsearch' && query === q ? qAll : query, signal: ctl.signal, limit: FILE_SRC[j.name] ? 120 : 30, want: query === q ? want : Object.assign({}, want, {show: parseQuery(query).show || query}),
        season: want.season, episode: want.episode, show: query === q ? want.show : parseQuery(query).show || query},
        j.name === 'tgsearch' ? {ask: true, names: moreP, onLate: (rows) => lateRows(j, i, rows), onPartial: (rows) => lateRows(j, i, rows)} : j.name === 'torrents' ? {onLate: (rows) => lateRows(j, i, rows)} : {}, forced ? {refresh: true} : {});
      askMore(j, i, opts);
      let items = [], late = false, failed = false;
      const isT = CLASS_SRC[j.name] === 'title';
      // 6.7.1: soft deadline: the source is marked late but still drawn if it answers before the hard one (2.5x)
      const soft = setTimeout(() => { if (ctx.current()) mark(i, 'late', 0); }, PER_TIMEOUT);
      let hardT = 0;                                           // 11.6.0: cleared below (a 50 s timer was left behind per source)
      const timer = new Promise((res) => { hardT = setTimeout(() => { late = true; res([]); }, PER_TIMEOUT * 2.5); });
      try {
        items = await Promise.race([j.run(opts(q)), timer]) || [];
      } catch (e) { items = []; failed = true; }
      if (failed || late) nFailed++;                           // 11.5.2: every source failed -> say so, not 'nothing found' (11.6.0: a source past its hard deadline did not answer either)
      // 11.2: nothing under the typed words -> once more under the understood names (typo fixed, original / other title)
      if (SIQ && !late && (!items || !items.length) && ctx.current() && !(MN && j.name === 'tgsearch')) {      // (Telegram gets the other names with its one search)
        // (11.15.4: a title whose real names are known is asked by them, askMore, and not by a guess of its spelling)
        const [qa, known] = await Promise.all([qiqAi, isT ? [] : akaP]);
        const alt = known.length ? '' : SIQ.expand(qa || qiq, j.name).filter((x) => x !== q)[0];
        if (alt) { try { items = await Promise.race([j.run(opts(alt)), timer]) || []; } catch (e) { items = []; } }
      }
      clearTimeout(soft); clearTimeout(hardT);
      left--;
      if (!ctx.current()) return;
      busy[i]--;
      const hid = items && items.hidden && items.hidden.n ? items.hidden : null;   // 7.1: rows a provider hid (My sources: broken links)
      items = rank(cleanItems(items.filter((it) => it && it.title && typeof it.open === 'function' && epOk(it, j.name)), MT, j.name), q);
      let junkRows = [];
      if (SIQ && items.length && !isT && j.name !== 'torrents') {                       // (titles are ranked by the page's own title rules)
        const vid = /^(?:yt|dailymotion|tgsearch|ia|archive|freevid)$/.test(j.name);
        try { const r = SIQ.refine(items, qx(), {video: vid, dropOff: vid}); junkRows = r.hidden && r.hidden.rows ? r.hidden.rows : []; items = r; } catch (e) { void e; }
      }
      if (EXACT[j.name] && heSub) items = pinFirst(items, null, heSub);      // 11.6.0 (owner): Hebrew subtitles inside the file first
      if (hid) fBroken += hid.n;
      items = note(items, i); junkRows = note(junkRows, i);      // (what came as a first part of this answer is on the page already)
      const had = groups[i] ? groups[i].items : [];
      if (!items.length && !junkRows.length) {
        if (had.length) mark(i, 'ok', had.length);
        else { const st = (await isOff(j.name)) ? 'off' : late || failed ? 'late' : 'none'; if (!groups[i]) mark(i, st, 0); }
        if (isT) titleDone();
        if (hid) paintFiles(false);
        say();
        return;
      }
      mark(i, had.length + items.length ? 'ok' : 'none', had.length + items.length);
      total += items.length;
      groups[i] = {items: had.concat(items), name: j.name};             // 11.6.0: the name (24/12: the page's own record of what each source gave)
      // 24/12: every row to its place by what it is
      const by = {title: [], person: [], live: [], radio: [], video: [], file: [], torrent: []};
      items.forEach((it) => by[classOf(j.name, it)].push(it));
      ['person', 'live', 'radio', 'video'].forEach((c) => { if (by[c].length) addCompact(c, by[c], j, i); });
      if (by.torrent.length) addTor(by.torrent, j, i);
      if (by.file.length) addFiles(by.file, j, i);
      if (junkRows.length) {
        const jf = junkRows.filter((it) => classOf(j.name, it) === 'file'), jo = junkRows.filter((it) => classOf(j.name, it) !== 'file');
        jf.forEach((it) => { const f = toFile(it, j, i); if (real(f)) filesHid.push(f); });
        const jc = {};
        jo.forEach((it) => { const c = classOf(j.name, it); if (c === 'torrent') return; (jc[c] = jc[c] || []).push(it); });
        Object.keys(jc).forEach((c) => { if (comp[c]) hideCompact(c, jc[c]); });     // (a group of hidden rows only is not drawn)
        if (jf.length) paintFiles(false);
      }
      if (by.title.length) { by.title.forEach((it) => tPool.push(it)); if (!secOf[i]) secOf[i] = secT; }
      if (isT) titleDone();
      else if (by.title.length) drawTitles();
      say();
    }));
    offRoute();
    if (tSk.parentNode) tSk.remove();
    if (ctx.current() && titleJobs && !tDrawn) drawTitles();
    if (!total) await akaP;
    if (ctx.current() && !titles.length && files.length && !fOpen) { fOpen = true; paintFiles(true); }      // 11.15.4: only files were found: they are the answer, not a closed line
    if (!total) await smartP;
    if (ctx.current() && !total && !smart) {
      const allFailed = jobs.length > 0 && nFailed >= jobs.length;
      const holder = document.createElement('div');
      emptyEl = holder;
      view.insertBefore(holder, srcHead);
      let drawn = false;
      if (typeof TN.state === 'function') { try { TN.state(holder, {kind: 'empty', title: TN.t(allFailed ? 'hub_fail' : 'hub_none'), text: '', action: {label: TN.t('hub_retry'), onClick: () => research()}}); drawn = true; } catch (e) { holder.textContent = ''; } }
      if (!drawn) { holder.innerHTML = `<p class="msg">${TN.esc(TN.t(allFailed ? 'hub_fail' : 'hub_none'))}</p>`; holder.append(TN.button('btn ghost', TN.t('hub_retry'), () => research())); }
    }
  });
  // the grouped page's styles (one <style>, theme colours; 44 px rows on touch, a TV size)
  function groupCss() {
    if (document.getElementById('hub_grp_css')) return;
    const st = document.createElement('style');
    st.id = 'hub_grp_css';
    st.textContent = '.hub_sec[hidden],.hub_off,.hub_no{display:none}.hub_sec_bar .chips{margin-top:0}.hub_fbar{margin:0 0 4px;padding-inline:4px}.hub_again{margin:0 0 18px}' +
      // 11.15.4: the exact title: a wide card with a larger poster and the whole description, its actions under it
      'html:not([data-shell="tv"]) .hub_tcard.hub_best{grid-column:1/-1;grid-template-columns:clamp(116px,16vw,176px) minmax(0,1fr);column-gap:16px;padding:12px;border:1px solid var(--line,rgba(127,127,127,.3))}' +
      'html:not([data-shell="tv"]) .hub_tcard.hub_best .t{font-size:clamp(20px,2.2vw,28px);line-height:1.25;-webkit-line-clamp:3}html:not([data-shell="tv"]) .hub_tcard.hub_best .hub_ov{-webkit-line-clamp:9;font-size:var(--fs-3,16px);max-width:75ch}' +
      '.hub_bact{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:10px;margin-bottom:6px}.hub_bact .btn[hidden]{display:none}.hub_bar .chip[hidden]{display:none}' +
      '.hub_sec_files{margin-top:18px}.hub_sec_files>h2{margin-bottom:4px}' +
      '.hub_fh{width:100%;max-width:none;justify-content:space-between}.hub_srch{margin-top:22px}' +
      '.hub_nf{background:var(--accent,#ffc857);color:var(--on-accent,#111)}.hub_tcard .img{position:relative}' +
      '.hub_rt{position:absolute;bottom:6px;inset-inline-start:6px;z-index:1;padding:0 6px;border-radius:6px;background:rgba(0,0,0,.72);color:#ffd166;font-size:12px;font-weight:700;line-height:1.6}' +
      'html[data-shell="tv"] .hub_rt{font-size:max(.85rem,12px);bottom:.5rem;inset-inline-start:.5rem}html[data-shell="tv"] .hub_tgrid{padding-top:.9rem}' +
      // 11.15.1 (owner): a title is a row with its poster and description; a TV keeps the poster wall
      '.hub_ov{display:none}html:not([data-shell="tv"]) .hub_tgrid{grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))}' +
      'html:not([data-shell="tv"]) .hub_tcard{display:grid;grid-template-columns:96px minmax(0,1fr);grid-template-rows:auto auto 1fr;column-gap:12px;align-items:start;padding:8px;border-radius:var(--r,14px);background:var(--panel,rgba(127,127,127,.07))}' +
      'html:not([data-shell="tv"]) .hub_tcard .img{grid-column:1;grid-row:1/4}html:not([data-shell="tv"]) .hub_tcard .t,html:not([data-shell="tv"]) .hub_tcard .s,html:not([data-shell="tv"]) .hub_ov{grid-column:2}' +
      'html:not([data-shell="tv"]) .hub_tcard .t{margin-top:0;font-size:var(--fs-3,16px)}html:not([data-shell="tv"]) .hub_ov{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden;margin-top:6px;font-size:var(--fs-2,14px);line-height:1.4;opacity:.85}' +
      '.hub_fb,.hub_tb{display:flex;flex-direction:column;gap:6px;margin:6px 0 10px}.hub_fb[hidden]{display:none}.hub_fg{font-size:var(--fs-2,15px);margin:12px 0 2px;opacity:.85}' +
      '.hub_frow{display:flex;align-items:center;gap:12px;width:100%;min-height:48px;padding:8px 12px;border-radius:var(--r-s,10px);border:1px solid var(--line,rgba(127,127,127,.3));' +
      'background:var(--panel,rgba(127,127,127,.07));color:inherit;font:inherit;text-align:start;cursor:pointer}' +
      '.hub_frow:hover{background:var(--panel-hi,rgba(127,127,127,.14))}.hub_frow:focus-visible,html[data-shell="tv"] .hub_frow:focus{outline:3px solid var(--focus,#ffc857);outline-offset:2px}' +
      '.hub_fi{flex:none;opacity:.7}.hub_ft{display:flex;flex-direction:column;gap:4px;min-width:0}.hub_ft b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.hub_fcs{display:flex;flex-wrap:wrap;gap:6px}.hub_fchip{font-size:12px;line-height:1.6;padding:0 8px;border-radius:999px;border:1px solid var(--line,rgba(127,127,127,.35));opacity:.85}' +
      '.hub_fchip.src{border-color:var(--accent-text,#ffc857)}' +
      'html[data-shell="tv"] .hub_frow{min-height:3.5rem;padding:.5rem 1rem}html[data-shell="tv"] .hub_fchip{font-size:.8em}';
    document.head.append(st);
  }

  self.TNHub = {mountAi, rank, score, parseQuery, seLabel, bestOf, parseDm, pickDm, frameAllowed, shapeOf, linkTarget, recentSearches, SHAPES, srcOrder, cutOf, groupCards, cleanItem, cleanItems, pinFirst, TOP_SRC,
    classOf, queryYear, tierOf, looseQuery, fame, mergeTitles, rankTitles, fileInfo, matchFile, sortFiles, CLASS_SRC};     // for the tests
})(self.TN);
