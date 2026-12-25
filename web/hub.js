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
    he: {hub_t_tv: 'סדרה', hub_t_movie: 'סרט', hub_people: 'שחקנים ואנשים', hub_videos: 'סרטונים', hub_files: 'הקבצים שנמצאו, לפי סדרה וסרט', hub_files_open: 'הצגת כל %s הקבצים', hub_files_close: 'סגירת הקבצים', hub_nfiles: '%s קבצים', hub_nfile1: 'קובץ אחד', hub_files_other: 'קבצים נוספים', hub_titles_more: 'עוד %s סרטים וסדרות', hub_he_sub: 'כתוביות עברית', hub_best: 'ההתאמות הטובות ביותר', hub_titles: 'סרטים וסדרות', hub_ia: 'ארכיון האינטרנט', hub_dm: 'Dailymotion', hub_live: 'ערוצים',
      hub_radio: 'רדיו', hub_topics: 'אקטואליה וידע', hub_srcs: 'מקורות שנבדקו', hub_src_off: 'לא מחובר – לחצו לחיבור', hub_src_late: 'לא ענה', hub_src_none: 'אין', hub_none: 'לא נמצא כלום.', hub_fail: 'המקורות לא ענו. כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.', hub_ep: 'מחפש: %s', hub_wait: 'מחפש ב-%s מקורות...',
      hub_yt_need: 'YouTube: צריך מפתח או עוזר כדי לחפש גם שם.', hub_dm_open: 'פתיחה ב-Dailymotion', hub_dm_wait: 'טוען את הסרטון...',
      hub_dm_fail: 'הסרטון של Dailymotion לא נפתח בנגן. נסו תוצאה אחרת.', hub_dm_pid: 'Dailymotion לא מאפשר לנגן את הסרטון הזה כאן בלי Player ID, שזמין רק ללקוחות העסקיים שלו. בחרו מקור אחר.', hub_tg: 'חיפוש בטלגרם', hub_yt: 'YouTube', hub_live_tile: 'טלוויזיה חיה',
      hub_radio_tile: 'רדיו', hub_movies: 'סרטים', hub_series: 'סדרות', hub_more: 'עוד מקומות לחפש בהם', hub_all: 'הכול', hub_recent: 'חיפושים אחרונים',
      hub_grp_more: 'הצג עוד %s מ-%s', hub_grp_less: 'הצג פחות', hub_hidden_failed: 'הוסתרו %s קישורים שנמצאו שבורים', hub_hidden_junk: 'הוסתרו %s תוצאות שאינן התוכן המלא (טריילרים, קטעים, חדשות, ביקורות)', hub_show_hidden: 'הצג מוסתרות (%s)', hub_retry: 'חיפוש חוזר', hub_paste: 'קישור שהודבק נפתח ישר (t.me, YouTube, archive.org).'},
    en: {hub_t_tv: 'Series', hub_t_movie: 'Film', hub_people: 'People', hub_videos: 'Videos', hub_files: 'Files found, by series and film', hub_files_open: 'Show all %s files', hub_files_close: 'Hide the files', hub_nfiles: '%s files', hub_nfile1: '1 file', hub_files_other: 'Other files', hub_titles_more: '%s more films and series', hub_he_sub: 'Hebrew subtitles', hub_best: 'Best matches', hub_titles: 'Movies & series', hub_ia: 'Internet Archive', hub_dm: 'Dailymotion', hub_live: 'Channels',
      hub_radio: 'Radio', hub_topics: 'News & knowledge', hub_srcs: 'Sources searched', hub_src_off: 'not connected - press to connect', hub_src_late: 'no answer', hub_src_none: 'none', hub_none: 'Nothing found.', hub_fail: 'The sources did not answer. Check the internet connection and try again.', hub_ep: 'Looking for: %s', hub_wait: 'Searching %s sources...',
      hub_yt_need: 'YouTube: a key or the helper is needed to search there too.', hub_dm_open: 'Open on Dailymotion', hub_dm_wait: 'Loading the video...',
      hub_dm_fail: 'The Dailymotion video did not open in the player. Try another result.', hub_dm_pid: 'Dailymotion does not let this video play here without a Player ID, which only its business customers can get. Choose another source.', hub_tg: 'Telegram search', hub_yt: 'YouTube', hub_live_tile: 'Live TV',
      hub_radio_tile: 'Radio', hub_movies: 'Movies', hub_series: 'Series', hub_more: 'More places to search', hub_all: 'All', hub_recent: 'Recent searches',
      hub_grp_more: 'Show %s more from %s', hub_grp_less: 'Show less', hub_hidden_failed: '%s links hidden: found broken', hub_hidden_junk: '%s results hidden: not the full content (trailers, clips, news, reviews)', hub_show_hidden: 'Show hidden (%s)', hub_retry: 'Search again', hub_paste: 'A pasted link opens directly (t.me, YouTube, archive.org).'},
    ru: {hub_t_tv: 'Сериал', hub_t_movie: 'Фильм', hub_people: 'Люди', hub_videos: 'Видео', hub_files: 'Найденные файлы по сериалам и фильмам', hub_files_open: 'Показать все файлы (%s)', hub_files_close: 'Скрыть файлы', hub_nfiles: 'Файлов: %s', hub_nfile1: '1 файл', hub_files_other: 'Другие файлы', hub_titles_more: 'Ещё фильмов и сериалов: %s', hub_he_sub: 'Субтитры на иврите', hub_best: 'Лучшие совпадения', hub_titles: 'Фильмы и сериалы', hub_ia: 'Интернет-архив', hub_dm: 'Dailymotion', hub_live: 'Каналы',
      hub_radio: 'Радио', hub_topics: 'Новости и знания', hub_srcs: 'Проверенные источники', hub_src_off: 'не подключён - нажмите', hub_src_late: 'нет ответа', hub_src_none: 'нет', hub_none: 'Ничего не найдено.', hub_fail: 'Источники не ответили. Проверьте подключение к интернету и попробуйте снова.', hub_ep: 'Ищем: %s', hub_wait: 'Поиск в %s источниках...',
      hub_yt_need: 'YouTube: для поиска нужен ключ или помощник.', hub_dm_open: 'Открыть в Dailymotion', hub_dm_wait: 'Загрузка видео...',
      hub_dm_fail: 'Видео Dailymotion не открылось в плеере. Попробуйте другой результат.', hub_dm_pid: 'Dailymotion не даёт воспроизвести это видео здесь без Player ID, который доступен только его бизнес-клиентам. Выберите другой источник.', hub_tg: 'Поиск в Telegram', hub_yt: 'YouTube', hub_live_tile: 'Прямой эфир',
      hub_radio_tile: 'Радио', hub_movies: 'Фильмы', hub_series: 'Сериалы', hub_more: 'Где ещё искать', hub_all: 'Все', hub_recent: 'Недавние запросы',
      hub_grp_more: 'Показать ещё %s: %s', hub_grp_less: 'Показать меньше', hub_hidden_failed: 'Скрыто ссылок: %s (не работают)', hub_hidden_junk: 'Скрыто результатов: %s (не полный материал: трейлеры, отрывки, новости, обзоры)', hub_show_hidden: 'Показать скрытые (%s)', hub_retry: 'Искать снова', hub_paste: 'Вставленная ссылка открывается сразу (t.me, YouTube, archive.org).'},
  });
  const PER_TIMEOUT = 20000;
  // 11.6.0: the sources whose rows are files / videos (one episode each); catalogue titles (tmdb, metaindex), channels and stations are not filtered
  const EXACT = {tgsearch: 1, rd: 1, mysrc: 1, yt: 1, dailymotion: 1, archive: 1, freevid: 1, topics: 1};                     // 5.2.1: Telegram's deep search and a cold helper need more than 12 s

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
  const FILE_SRC = {tgsearch: 1, rd: 1, mysrc: 1}, FILE_KIND = {tg: 1, telegram: 1, download: 1, torrent: 1};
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
  const CLASS_SRC = {tmdb: 'title', metaindex: 'title', iptv: 'live', radio: 'radio', yt: 'video', topics: 'video', dailymotion: 'video'};
  function classOf(name, it) {
    const k = String((it && it.kind) || '').trim().split(/\s+/)[0].toLowerCase();
    if (k === 'person') return 'person';
    if (k === 'live' || k === 'channel') return 'live';
    if (k === 'radio' || k === 'station') return 'radio';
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
  const SRC_KEY = {dailymotion: 'dm', archive: 'ia'};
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
    const secS = place('hub_sec_smart');
    const secT = place('hub_sec_titles');
    const secC = {person: place('hub_sec_people'), live: place('hub_sec_live'), radio: place('hub_sec_radio'), video: place('hub_sec_video')};
    const secF = place('hub_sec_files');
    const COMPACT_LABEL = {person: 'hub_people', live: 'hub_live', radio: 'hub_radio', video: 'hub_videos'};

    let list = (await TN.providers('search')).filter((p) => typeof p.search === 'function');
    let only = null;
    if (cat) { try { const SE = await TN.provider('srcedit'); only = SE && SE.providersOf(cat); } catch (e) { only = null; } }
    if (only) list = list.filter((p) => only.includes(p.name));
    if (!ctx.current()) return;
    const names = new Set(list.map((p) => p.name));
    const wantC = {video: 'video', live: 'live', radio: 'radio'}[cat] || '';   // 7.0.3 M: content filter for providers that declare content (mysrc)
    const jobs = list.map((p) => ({label: p.label || p.name, name: p.name, run: (o) => p.search(o.query, wantC && p.content ? Object.assign({}, o, {content: wantC}) : o)}));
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
        jobs.splice(mi, 1, ...own.map((c) => ({label: c.name, name: 'mysrc', run: (o) => (shared[o.query] = shared[o.query] || Promise.resolve(run0(o)).catch(() => [])).then((r) => MS.rowsFor(r, c.name, c.id))})));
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
    // 6.7.6: the sources in one fixed order (Telegram, Real-Debrid, YouTube, the others, Dailymotion last) - now the
    // order of the chips and of the files of no title inside the single-files group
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
    function badges() {                                 // the "N files" mark on each title card, in place
      const n = new Map();
      files.forEach((f) => { if (f.tk) n.set(f.tk, (n.get(f.tk) || 0) + 1); });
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
      const next = rankTitles(mergeTitles(tPool), qy.text, {year: qy.year, tv: want.season != null || want.episode != null, full, also});
      const focusIn = tG.contains(document.activeElement);
      if (tDrawn && focusIn && !force) {               // the focus is on a card: the new titles join at the end, nothing moves
        const had = new Set(titles.map((T) => T.k));
        const add = next.filter((T) => !had.has(T.k));
        titles = titles.map((T) => next.find((x) => x.k === T.k) || T).concat(add);
      } else titles = next;
      tDrawn = true;
      if (tSk.parentNode) tSk.remove();
      if (!titles.length) { secT.hidden = !titleLeft; rematch(); return; }
      secT.hidden = false;
      if (!tH.parentNode) secT.append(tH, tG, tMore);
      tH.innerHTML = `<span dir="auto">${TN.esc(TN.t('hub_titles'))}</span> <small>${titles.length}</small>`;
      const shown = tOpen ? titles : titles.slice(0, TOPN);
      const keep = focusIn ? document.activeElement.getAttribute('data-key') : '';
      if (tDrawn && focusIn && !force) {
        const have = new Set(Array.from(tG.children).map((el) => el.getAttribute('data-key')));
        shown.forEach((T) => { if (!have.has('st:' + T.k)) tG.append(titleCard(T)); });
      } else {
        tG.textContent = '';
        shown.forEach((T) => tG.append(titleCard(T)));
        if (keep) { const el = Array.from(tG.children).find((x) => x.getAttribute('data-key') === keep); if (el) { try { el.focus({preventScroll: true}); } catch (e) { void e; } } }
      }
      const rest = titles.length - TOPN;
      tMore.hidden = rest <= 0;
      tMore.textContent = tOpen ? TN.t('hub_grp_less') : TN.t('hub_titles_more', Math.max(0, rest));
      tMore.setAttribute('aria-expanded', tOpen ? 'true' : 'false');
      rematch();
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

    // ---- single files: always last, closed by default; its header counts every file / single link found
    const files = [], filesHid = [];
    let fOpen = false, fBroken = 0, fn = 0;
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
    function fileRow(f, label) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hub_frow';
      b.setAttribute('data-key', 'f:' + f.src + ':' + (f.it.raw || f.it.title));
      const parts = String(f.it.sub || '').split(/\s*·\s*/).filter(Boolean);
      const chipsH = [f.label].concat(f.he ? [TN.t('hub_he_sub')] : [], parts).map((x, k) => `<span class="hub_fchip${k === 0 ? ' src' : ''}" dir="auto">${TN.esc(x)}</span>`).join('');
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
      secF.hidden = !n && !filesHid.length;
      if (secF.hidden) return;
      fT.innerHTML = `<span dir="auto">${TN.esc(TN.t('hub_files'))}</span> <small>${n}</small>`;
      fH.textContent = fOpen ? TN.t('hub_files_close') : TN.t('hub_files_open', n);
      fH.setAttribute('aria-expanded', fOpen ? 'true' : 'false');
      fB.hidden = !fOpen;
      if (!fOpen) { if (toggled) fB.textContent = ''; return; }
      if (!toggled && fB.firstChild) {                 // open: a late file joins at the end of the list (nothing moves)
        const end = fB.querySelector('.hub_fend');
        if (RG) { const add = files.filter((f) => !f.rg); if (add.length) { add.forEach((f) => { f.rg = true; }); RG.add(add.map(rgItem)); } else RG.rematch(); }
        else files.filter((f) => !f.el || !f.el.isConnected).forEach((f) => fB.insertBefore(fileRow(f), end));
        tail();
        return;
      }
      fB.textContent = '';
      RG = null;
      if (self.TNResGroup) {                           // 11.15.1 (owner): folders - a series, a film
        RG = self.TNResGroup.mount(fB, {row: (x, label) => fileRow(x.f, label), match: (info) => { const k = matchFile(info, titles, MT); return k ? titles.find((T) => T.k === k) : null; }, on: () => { if (RG && fT.lastElementChild) fT.lastElementChild.textContent = RG.files(); }});
        const all = sortFiles(files, titles);
        all.forEach((f) => { f.rg = true; });
        RG.add(all.map(rgItem));
        const end = document.createElement('div');
        end.className = 'hub_fend';
        fB.append(end);
        tail();
        return;
      }
      let last = null;
      for (const f of sortFiles(files, titles)) {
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
      rows.forEach((it) => { const f = toFile(it, j, i); if (!real(f)) return; f.tk = matchFile(f.info, titles, MT); files.push(f); });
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
    status.textContent = TN.t('hub_wait', left);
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
    const doneJ = {}, wait = {}, seenTg = new Set();
    let emptyEl = null, smart = null;
    const tgKeys = (it) => (it.tg ? ['m' + it.tg.chat_id + ':' + it.tg.msg_id].concat(it.tg.doc_id ? ['d' + it.tg.doc_id] : []) : ['t' + (it.raw || it.title) + '|' + (it.sub || '')]);
    const fresh = (rows) => rows.filter((it) => { const k = tgKeys(it); if (k.some((x) => seenTg.has(x))) return false; k.forEach((x) => seenTg.add(x)); return true; });
    function lateRows(j, i, rows) {
      if (!ctx.current() || !rows) return;
      if (!doneJ[i]) { wait[i] = rows; return; }
      let add = rank(cleanItems(fresh(rows.filter((it) => it && it.title && typeof it.open === 'function' && epOk(it, j.name))), MT, j.name), q);
      if (SIQ && add.length && CLASS_SRC[j.name] !== 'title') { const vid = VID.test(j.name); try { add = SIQ.refine(add, also.length ? SIQ.mergeAi(qiq, {alt: also}) : qiq, {video: vid, dropOff: vid}); } catch (e) { void e; } }
      if (!add.length) return;
      if (emptyEl) { emptyEl.remove(); emptyEl = null; }
      total += add.length;
      const g = groups[i] = groups[i] || {items: [], name: j.name};
      g.items = g.items.concat(add);
      mark(i, 'ok', g.items.length);
      const by = {};
      add.forEach((it) => { const c = classOf(j.name, it); (by[c] = by[c] || []).push(it); });
      Object.keys(by).forEach((c) => { if (c === 'title') { tPool.push(...by[c]); drawTitles(); } else if (c === 'file') addFiles(by[c], j, i); else addCompact(c, by[c], j, i); });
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
    // the other sources are asked for those names as well, after their first answer
    const askMore = (j, i, opts) => moreP.then((l) => Promise.all((j.name === 'tgsearch' ? [] : l).map((n) => Promise.resolve().then(() => j.run(opts(n + (CLASS_SRC[j.name] !== 'title' && want.season != null ? ' ' + seLabel(want) : '')))).then((rows) => lateRows(j, i, rows), () => {})))).catch(() => {});
    const tgJob = jobs.some((j) => j.name === 'tgsearch');
    if (tgJob) TN.provider('tgsearch').then((S) => { if (S && S.showCover) S.showCover(covP, q, () => ctx.current()); }).catch(() => {});
    await Promise.all(jobs.map(async (j, i) => {
      // (another name than the typed one: the sources that go by want.show get that name)
      const opts = (query) => Object.assign({query: j.name === 'tgsearch' && query === q ? qAll : query, signal: ctl.signal, limit: FILE_SRC[j.name] ? 120 : 30, want: query === q ? want : Object.assign({}, want, {show: parseQuery(query).show || query}),
        season: want.season, episode: want.episode, show: query === q ? want.show : parseQuery(query).show || query},
        j.name === 'tgsearch' ? {ask: true, names: moreP, onLate: (rows) => lateRows(j, i, rows)} : {});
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
        const alt = SIQ.expand((await qiqAi) || qiq, j.name).filter((x) => x !== q)[0];
        if (alt) { try { items = await Promise.race([j.run(opts(alt)), timer]) || []; } catch (e) { items = []; } }
      }
      clearTimeout(soft); clearTimeout(hardT);
      left--;
      if (!ctx.current()) return;
      status.textContent = left ? TN.t('hub_wait', left) : '';
      const hid = items && items.hidden && items.hidden.n ? items.hidden : null;   // 7.1: rows a provider hid (My sources: broken links)
      items = rank(cleanItems(items.filter((it) => it && it.title && typeof it.open === 'function' && epOk(it, j.name)), MT, j.name), q);
      let junkRows = [];
      if (SIQ && items.length && !isT) {                       // (titles are ranked by the page's own title rules)
        const vid = /^(?:yt|dailymotion|tgsearch|ia|archive|freevid)$/.test(j.name);
        try { const r = SIQ.refine(items, qiq, {video: vid, dropOff: vid}); junkRows = r.hidden && r.hidden.rows ? r.hidden.rows : []; items = r; } catch (e) { void e; }
      }
      if (EXACT[j.name] && heSub) items = pinFirst(items, null, heSub);      // 11.6.0 (owner): Hebrew subtitles inside the file first
      if (hid) fBroken += hid.n;
      fresh(items.concat(junkRows));
      doneJ[i] = true;
      setTimeout(() => askMore(j, i, opts), 0);
      if (wait[i]) setTimeout(() => lateRows(j, i, wait[i]), 0);
      if (!items.length && !junkRows.length) {
        mark(i, (await isOff(j.name)) ? 'off' : late || failed ? 'late' : 'none', 0);
        if (isT) titleDone();
        if (hid) paintFiles(false);
        return;
      }
      mark(i, 'ok', items.length);
      total += items.length;
      groups[i] = {items, name: j.name};             // 11.6.0: the name (24/12: the page's own record of what each source gave)
      // 24/12: every row to its place by what it is
      const by = {title: [], person: [], live: [], radio: [], video: [], file: []};
      items.forEach((it) => by[classOf(j.name, it)].push(it));
      ['person', 'live', 'radio', 'video'].forEach((c) => { if (by[c].length) addCompact(c, by[c], j, i); });
      if (by.file.length) addFiles(by.file, j, i);
      if (junkRows.length) {
        const jf = junkRows.filter((it) => classOf(j.name, it) === 'file'), jo = junkRows.filter((it) => classOf(j.name, it) !== 'file');
        jf.forEach((it) => { const f = toFile(it, j, i); if (real(f)) filesHid.push(f); });
        const jc = {};
        jo.forEach((it) => { const c = classOf(j.name, it); (jc[c] = jc[c] || []).push(it); });
        Object.keys(jc).forEach((c) => { if (comp[c]) hideCompact(c, jc[c]); });     // (a group of hidden rows only is not drawn)
        if (jf.length) paintFiles(false);
      }
      if (by.title.length) { by.title.forEach((it) => tPool.push(it)); if (!secOf[i]) secOf[i] = secT; }
      if (isT) titleDone();
      else if (by.title.length) drawTitles();
    }));
    offRoute();
    if (tSk.parentNode) tSk.remove();
    if (ctx.current() && titleJobs && !tDrawn) drawTitles();
    if (!total) await smartP;
    if (ctx.current() && !total && !smart) {
      const allFailed = jobs.length > 0 && nFailed >= jobs.length;
      const holder = document.createElement('div');
      emptyEl = holder;
      view.insertBefore(holder, srcHead);
      let drawn = false;
      if (typeof TN.state === 'function') { try { TN.state(holder, {kind: 'empty', title: TN.t(allFailed ? 'hub_fail' : 'hub_none'), text: '', action: {label: TN.t('hub_retry'), onClick: () => TN.route()}}); drawn = true; } catch (e) { holder.textContent = ''; } }
      if (!drawn) { holder.innerHTML = `<p class="msg">${TN.esc(TN.t(allFailed ? 'hub_fail' : 'hub_none'))}</p>`; holder.append(TN.button('btn ghost', TN.t('hub_retry'), () => TN.route())); }
    }
  });
  // the grouped page's styles (one <style>, theme colours; 44 px rows on touch, a TV size)
  function groupCss() {
    if (document.getElementById('hub_grp_css')) return;
    const st = document.createElement('style');
    st.id = 'hub_grp_css';
    st.textContent = '.hub_sec[hidden],.hub_off{display:none}.hub_sec_files{margin-top:18px}.hub_sec_files>h2{margin-bottom:4px}' +
      '.hub_fh{width:100%;max-width:none;justify-content:space-between}.hub_srch{margin-top:22px}' +
      '.hub_nf{background:var(--accent,#ffc857);color:var(--on-accent,#111)}.hub_tcard .img{position:relative}' +
      '.hub_rt{position:absolute;bottom:6px;inset-inline-start:6px;z-index:1;padding:0 6px;border-radius:6px;background:rgba(0,0,0,.72);color:#ffd166;font-size:12px;font-weight:700;line-height:1.6}' +
      'html[data-shell="tv"] .hub_rt{font-size:.85rem;bottom:.5rem;inset-inline-start:.5rem}html[data-shell="tv"] .hub_tgrid{padding-top:.9rem}' +
      // 11.15.1 (owner): a title is a row with its poster and description; a TV keeps the poster wall
      '.hub_ov{display:none}html:not([data-shell="tv"]) .hub_tgrid{grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))}' +
      'html:not([data-shell="tv"]) .hub_tcard{display:grid;grid-template-columns:96px minmax(0,1fr);grid-template-rows:auto auto 1fr;column-gap:12px;align-items:start;padding:8px;border-radius:var(--r,14px);background:var(--panel,rgba(127,127,127,.07))}' +
      'html:not([data-shell="tv"]) .hub_tcard .img{grid-column:1;grid-row:1/4}html:not([data-shell="tv"]) .hub_tcard .t,html:not([data-shell="tv"]) .hub_tcard .s,html:not([data-shell="tv"]) .hub_ov{grid-column:2}' +
      'html:not([data-shell="tv"]) .hub_tcard .t{margin-top:0;font-size:var(--fs-3,16px)}html:not([data-shell="tv"]) .hub_ov{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden;margin-top:6px;font-size:var(--fs-2,14px);line-height:1.4;opacity:.85}' +
      '.hub_fb{display:flex;flex-direction:column;gap:6px;margin:6px 0 10px}.hub_fb[hidden]{display:none}.hub_fg{font-size:var(--fs-2,15px);margin:12px 0 2px;opacity:.85}' +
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
