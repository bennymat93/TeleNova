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
    he: {hub_best: 'ההתאמות הטובות ביותר', hub_titles: 'סרטים וסדרות', hub_ia: 'ארכיון האינטרנט', hub_dm: 'Dailymotion', hub_live: 'ערוצים',
      hub_radio: 'רדיו', hub_topics: 'אקטואליה וידע', hub_srcs: 'מקורות שנבדקו', hub_src_off: 'לא מחובר – לחצו לחיבור', hub_src_late: 'לא ענה', hub_src_none: 'אין', hub_none: 'לא נמצא כלום.', hub_fail: 'המקורות לא ענו. כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.', hub_ep: 'מחפש: %s', hub_wait: 'מחפש ב-%s מקורות...',
      hub_yt_need: 'YouTube: צריך מפתח או עוזר כדי לחפש גם שם.', hub_dm_open: 'פתיחה ב-Dailymotion', hub_dm_wait: 'טוען את הסרטון...',
      hub_dm_fail: 'הסרטון של Dailymotion לא נפתח בנגן. נסו תוצאה אחרת.', hub_dm_pid: 'Dailymotion לא מאפשר לנגן את הסרטון הזה כאן בלי Player ID, שזמין רק ללקוחות העסקיים שלו. בחרו מקור אחר.', hub_tg: 'חיפוש בטלגרם', hub_yt: 'YouTube', hub_live_tile: 'טלוויזיה חיה',
      hub_radio_tile: 'רדיו', hub_movies: 'סרטים', hub_series: 'סדרות', hub_more: 'עוד מקומות לחפש בהם', hub_all: 'הכול', hub_recent: 'חיפושים אחרונים',
      hub_grp_more: 'הצג עוד %s מ-%s', hub_grp_less: 'הצג פחות', hub_hidden_failed: 'הוסתרו %s קישורים שנמצאו שבורים', hub_hidden_junk: 'הוסתרו %s תוצאות שאינן התוכן המלא (טריילרים, קטעים, חדשות, ביקורות)', hub_show_hidden: 'הצג מוסתרות (%s)', hub_retry: 'חיפוש חוזר', hub_paste: 'קישור שהודבק נפתח ישר (t.me, YouTube, archive.org).'},
    en: {hub_best: 'Best matches', hub_titles: 'Movies & series', hub_ia: 'Internet Archive', hub_dm: 'Dailymotion', hub_live: 'Channels',
      hub_radio: 'Radio', hub_topics: 'News & knowledge', hub_srcs: 'Sources searched', hub_src_off: 'not connected - press to connect', hub_src_late: 'no answer', hub_src_none: 'none', hub_none: 'Nothing found.', hub_fail: 'The sources did not answer. Check the internet connection and try again.', hub_ep: 'Looking for: %s', hub_wait: 'Searching %s sources...',
      hub_yt_need: 'YouTube: a key or the helper is needed to search there too.', hub_dm_open: 'Open on Dailymotion', hub_dm_wait: 'Loading the video...',
      hub_dm_fail: 'The Dailymotion video did not open in the player. Try another result.', hub_dm_pid: 'Dailymotion does not let this video play here without a Player ID, which only its business customers can get. Choose another source.', hub_tg: 'Telegram search', hub_yt: 'YouTube', hub_live_tile: 'Live TV',
      hub_radio_tile: 'Radio', hub_movies: 'Movies', hub_series: 'Series', hub_more: 'More places to search', hub_all: 'All', hub_recent: 'Recent searches',
      hub_grp_more: 'Show %s more from %s', hub_grp_less: 'Show less', hub_hidden_failed: '%s links hidden: found broken', hub_hidden_junk: '%s results hidden: not the full content (trailers, clips, news, reviews)', hub_show_hidden: 'Show hidden (%s)', hub_retry: 'Search again', hub_paste: 'A pasted link opens directly (t.me, YouTube, archive.org).'},
    ru: {hub_best: 'Лучшие совпадения', hub_titles: 'Фильмы и сериалы', hub_ia: 'Интернет-архив', hub_dm: 'Dailymotion', hub_live: 'Каналы',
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
        return out.map((x) => ({title: x.title || x.name, sub: (x.release_date || x.first_air_date || '') + (x.media_type === 'tv' ? se : ''), img: x.poster || 'icon.png', kind: '',
          open: () => (x.media_type === 'tv' ? TN.go(C.link({m: 'tv', v: 'cseasons', id: x.id})) : C.openCine(x))}));
      }
      const d = await TN.tmdb('/search/multi', {query: text, include_adult: 'false'});
      return (d.results || []).filter((x) => x.media_type === 'movie' || x.media_type === 'tv').map((x) => ({
        title: x.title || x.name, sub: (x.release_date || x.first_air_date || '').slice(0, 4) + (x.media_type === 'tv' ? se : ''),
        img: x.poster_path ? TN.tmdbImg(x.poster_path) : 'icon.png', kind: '', href: '#/title/' + (x.media_type === 'tv' ? 'tv' : 'movie') + '/' + x.id, open: () => TN.openTitle(x.media_type, x.id)}));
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
    const want = parseQuery(q);
    if (want.season != null || want.episode != null) view.insertAdjacentHTML('beforeend', `<p class="hint" dir="auto">${TN.esc(TN.t('hub_ep', (want.show + ' ' + seLabel(want)).trim()))}</p>`);
    const bestH = document.createElement('h2'), bestG = document.createElement('div');
    bestG.className = 'grid';
    bestH.hidden = bestG.hidden = true;
    bestH.textContent = TN.t('hub_best');
    const status = document.createElement('p');
    status.className = 'hint';
    status.setAttribute('role', 'status');
    view.append(status, bestH, bestG);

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
        let shared = null;
        jobs.splice(mi, 1, ...own.map((c) => ({label: c.name, name: 'mysrc', run: (o) => (shared = shared || Promise.resolve(run0(o)).catch(() => [])).then((r) => MS.rowsFor(r, c.name, c.id))})));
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
    // 6.7.6: every result list in one fixed order of sources (Telegram, Real-Debrid, YouTube, the others,
    // Dailymotion last) and three results per source, the rest behind the source's own button (sources.js rules)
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
    if (yt && yt.ready && !yt.ready()) view.insertAdjacentHTML('beforeend', `<p class="hint"><a href="#/youtube">${TN.esc(TN.t('hub_yt_need'))}</a></p>`);

    // 5.2.1: "sources searched" - one chip per source with what it gave: a number, "nothing", "not connected" (a
    // link to the place that connects it) or "no answer". Every search asks every source; this line shows it.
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
    view.insertBefore(srcBar, bestH);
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
    const mark = (i, state, n) => {
      const c = chips[i], name = jobs[i].name;
      c.className = 'hub_src ' + state;
      c.lastChild.textContent = state === 'ok' ? String(n) : TN.t(state === 'off' ? 'hub_src_off' : state === 'late' ? 'hub_src_late' : 'hub_src_none');
      c.onclick = state === 'ok' ? () => { if (slots[i] && slots[i].scrollIntoView) slots[i].scrollIntoView({behavior: 'smooth', block: 'start'}); }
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
    // one place per provider, in registry order, so sections never jump around as answers arrive
    const slots = jobs.map(() => { const d = document.createElement('div'); view.append(d); return d; });
    // 6.5.1: one shared placeholder until the first source brought something (or all answered with nothing)
    const sk = document.createElement('div');
    view.append(sk);
    if (TN.skeleton) TN.skeleton(6, 'poster', sk);
    const dropSk = () => { if (sk.parentNode) sk.remove(); };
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
    await Promise.all(jobs.map(async (j, i) => {
      let items = [], late = false, failed = false;
      // 6.7.1: soft deadline: the source is marked late but still drawn if it answers before the hard one (2.5x)
      const soft = setTimeout(() => { if (ctx.current()) mark(i, 'late', 0); }, PER_TIMEOUT);
      let hardT = 0;                                           // 11.6.0: cleared below (a 50 s timer was left behind per source)
      const timer = new Promise((res) => { hardT = setTimeout(() => { late = true; res([]); }, PER_TIMEOUT * 2.5); });
      try {
        items = await Promise.race([j.run({query: q, signal: ctl.signal, limit: 30, want, season: want.season, episode: want.episode, show: want.show}), timer]) || [];
      } catch (e) { items = []; failed = true; }
      if (failed || late) nFailed++;                           // 11.5.2: every source failed -> say so, not 'nothing found' (11.6.0: a source past its hard deadline did not answer either)
      // 11.2: nothing under the typed words -> once more under the understood names (typo fixed, original / other title)
      if (SIQ && !late && (!items || !items.length) && ctx.current()) {
        const alt = SIQ.expand((await qiqAi) || qiq, j.name).filter((x) => x !== q)[0];
        if (alt) { try { items = await Promise.race([j.run({query: alt, signal: ctl.signal, limit: 30, want, season: want.season, episode: want.episode, show: want.show}), timer]) || []; } catch (e) { items = []; } }
      }
      clearTimeout(soft); clearTimeout(hardT);
      left--;
      if (!ctx.current()) return;
      status.textContent = left ? TN.t('hub_wait', left) : '';
      const hid = items && items.hidden && items.hidden.n ? items.hidden : null;   // 7.1: rows a provider hid (My sources: broken links)
      items = rank(cleanItems(items.filter((it) => it && it.title && typeof it.open === 'function' && epOk(it, j.name)), MT, j.name), q);
      let junkN = 0, junkRows = [];
      if (SIQ && items.length) {
        const vid = /^(?:yt|dailymotion|tgsearch|ia|archive|freevid)$/.test(j.name);
        try { const r = SIQ.refine(items, qiq, {video: vid, dropOff: vid}); junkN = r.hidden ? r.hidden.n : 0; junkRows = r.hidden && r.hidden.rows ? r.hidden.rows : []; items = r; } catch (e) { void e; }
      }
      if (EXACT[j.name] && heSub) items = pinFirst(items, null, heSub);      // 11.6.0 (owner): Hebrew subtitles inside the file first
      if (!items.length) {
        slots[i].remove(); slots[i] = null;
        mark(i, (await isOff(j.name)) ? 'off' : late || failed ? 'late' : 'none', 0);
        return;
      }
      mark(i, 'ok', items.length);
      total += items.length;
      groups[i] = {items, name: j.name};             // 11.6.0: the name: the open catalogue's hits lead the best row
      const h = document.createElement('h2');
      h.innerHTML = TN.esc(j.label) + ` <small>${items.length}</small>`;
      const g = document.createElement('div');
      g.className = 'grid';
      dropSk();
      slots[i].append(h, g);
      const mb = groupCards(SRC, j, items, g, slots[i]);
      if (hid) { const hn = document.createElement('p'); hn.className = 'hint'; hn.textContent = TN.t('hub_hidden_failed', hid.n); slots[i].append(hn); }
      if (junkN) {
        const hn = document.createElement('p'); hn.className = 'hint'; hn.textContent = TN.t('hub_hidden_junk', junkN); slots[i].append(hn);
        if (junkRows.length) {                                       // 11.4.x: the filter can be wrong - one tap shows what it hid
          const sb = document.createElement('button'); sb.type = 'button'; sb.className = 'chip'; sb.textContent = TN.t('hub_show_hidden', junkRows.length);
          // 11.6.0: the shown rows join the group's list (they were added beside it: "show more / less" redrew the grid
          // without them, and the count stayed the old one)
          sb.onclick = () => {
            junkRows.forEach((it) => items.push(it));
            if (mb && mb.showAll) mb.showAll(); else junkRows.forEach((it) => g.append(hubCard(it, shapeOf(it.kind))));
            h.innerHTML = TN.esc(j.label) + ` <small>${items.length}</small>`;
            mark(i, 'ok', items.length);
            sb.remove(); hn.remove();
          };
          slots[i].append(sb);
        }
      }
      const best = bestOf(groups.filter(Boolean), q, 12, heSub);
      if (best.length >= 2 && groups.filter(Boolean).length > 1) {
        // 6.5.1: one shape for the whole "best matches" grid (posters next to 16:9 cards gave ragged rows): the cards'
        // own shape when they agree, else wide for all (a poster is letterboxed in it); the ranking order is kept
        // 9.4.7: mixed shapes -> the majority shape for all (rows stay aligned); the others are cropped to it (cover)
        const shapes = best.map((it) => shapeOf(it.kind)), cnt = {};
        shapes.forEach((x) => { cnt[x] = (cnt[x] || 0) + 1; });
        const one = Object.keys(cnt).sort((x, y) => cnt[y] - cnt[x] || shapes.indexOf(x) - shapes.indexOf(y))[0];
        bestG.textContent = '';
        if (one) bestG.setAttribute('data-shape', one); else bestG.removeAttribute('data-shape');
        best.forEach((it) => bestG.append(hubCard(it, one)));
        bestH.hidden = bestG.hidden = false;
      }
    }));
    dropSk();
    offRoute();
    // 11.2: the "best matches" row, checked by the AI (one cheap cached call; no key = the heuristic order stays)
    if (SIQ && ctx.current() && !bestG.hidden) {
      const best = bestOf(groups.filter(Boolean), q, 12, heSub);
      // 11.6.0: the AI's order never moves the open catalogue's hits (then the Hebrew-subtitled ones) off the top
      const cat = new Set(((groups.find((g) => g && g.name === TOP_SRC) || {}).items) || []);
      SIQ.rerankAi(best, (await qiqAi) || qiq, {timeout: 6000}).then((r0) => {
        const r = r0 && r0 !== best && r0.length ? pinFirst(r0, (it) => cat.has(it), heSub) : r0;
        if (!ctx.current() || !r || r === best || !r.length) return;
        const one = bestG.getAttribute('data-shape') || '';
        bestG.textContent = '';
        r.forEach((it) => bestG.append(hubCard(it, one)));
      }).catch(() => {});
    }
    if (ctx.current() && !total) {
      const allFailed = jobs.length > 0 && nFailed >= jobs.length;
      const holder = document.createElement('div');
      view.append(holder);
      let drawn = false;
      if (typeof TN.state === 'function') { try { TN.state(holder, {kind: 'empty', title: TN.t(allFailed ? 'hub_fail' : 'hub_none'), text: '', action: {label: TN.t('hub_retry'), onClick: () => TN.route()}}); drawn = true; } catch (e) { holder.textContent = ''; } }
      if (!drawn) { holder.innerHTML = `<p class="msg">${TN.esc(TN.t(allFailed ? 'hub_fail' : 'hub_none'))}</p>`; holder.append(TN.button('btn ghost', TN.t('hub_retry'), () => TN.route())); }
    }
  });

  self.TNHub = {mountAi, rank, score, parseQuery, seLabel, bestOf, parseDm, pickDm, frameAllowed, shapeOf, linkTarget, recentSearches, SHAPES, srcOrder, cutOf, groupCards, cleanItem, cleanItems, pinFirst, TOP_SRC};     // for the tests
})(self.TN);
