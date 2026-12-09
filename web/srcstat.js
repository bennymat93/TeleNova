'use strict';
// TNSrcStat - the one counting model behind every number about a source (no network, no DOM, no storage).
// Kodi twin: src/plugin.video.nova/resources/lib/srcstat.py (texts and title set: resources/srcstat.json, written by
// `node src/qa/web/t_srcstat.js --write`). Shared vectors: src/qa/web/mysources/srcstat_vectors.json.
//
// FOUR STATES of a link, in three grades that are never added together:
//   really tested: 'works' | 'broken'      said by the source or a debrid service: 'ready'      not tested: 'open'
//   cell = {found, works, broken, ready, open, tested, untested}
//   always: tested = works + broken, untested = ready + open, found = tested + untested        (valid(cell) checks it)
//
// API
//   cell(found, works, broken, ready)  -> cell           sum(cells) -> cell           valid(cell) -> bool
//   tally({kind: found}, [{kind, state}]) -> {kind: cell}     what a list holds + what a sample of it gave
//   estimate(cell) -> {lo, hi, mid, exact} | null        how many of all work (95% range); null = too few tested, or most
//                                                        of them cannot be tested (cell.skip: never counted as working)
//   pick(items, n, seed) -> items                        stratified random sample (kind, then category)
//   grade(row, {host, debrid}) -> {state, why} | null    a row settled by its label; null = may be probed
//   verdict(probeResult) -> 'works' | 'broken' | 'retry' | 'open'        'retry' = ask once more before judging
//   SET / SET_V                                          the fixed titles every stream add-on is asked for
//   coverage(map, ks) -> {of, asked, answered, any, ready, works, broken, open, per, groups}
//       map: one character per title: '-' not asked, 'x' no answer, '0' no link, '1' link, '2' ready, '3' works, 'b' broken
//       ks:  kinds per title ('m' / 's' / 'l' / 'r') when the titles are the add-on's own and not SET
//   score(stat) -> {score | null, conf, parts: [{k, w, v | null}], cap}        known parts only, weights re-normalised
//   view(stat, lang) -> {verdict, word, level, rows: [{k, label, value, pct, pct2}] (at most 4), foot}
//   isOld(stat)                                          a check saved before this model: shown apart, never summed
//   overall([{name, on, check}]) -> {on, checked, old, failed, lists: {kind: {found, lo, hi, more}}, union, of, best}
//   only(stat, others) -> titles of SET that no other source has a link for       titleKey(name)       text(lang, key, ...)
//
// stat (saved as `check` in a source row, small on purpose):
//   {v: 2, at, mode: 'list' | 'addon' | 'cat' | 'guide', err, partial: '' | 'time' | 'stop' | 'play' | 'limit', weak,
//    per: {kind: [found, works, broken, ready, skip]} (skip: share of them that cannot be tested here), more (the count is "at least"), uniq: {movie, series, episode},
//    set, map, ks, q: {hd, uhd, of}, lang: {en, he, ru, of}, ms, slow, links, lpt, wrong: [n, of], dup: [n, of],
//    fresh (days), guide: [current, all], cat: {kind: n}, score, conf, cap, was: {score, at}, fail: {at, err}}
(function (root) {
  const KINDS = ['movie', 'series', 'live', 'radio', 'other'];
  const str = (v) => (v == null ? '' : String(v));
  const clamp = (x) => (x > 1 ? 1 : x > 0 ? x : 0);
  const round = (x) => Math.floor(x + 0.5);

  // ------------------------------------------------------------------ the fixed title set
  // [imdb id, name, year, group(, the same title's Kitsu id)]; an id with :s:e is an episode. The first 16 hold every
  // group (weak devices ask for those only). A change of the set needs a new SET_V: maps of two sets are not compared.
  const SET_V = 'a';
  const SET = [
    ['tt15239678', 'Dune: Part Two', 2024, 'new'], ['tt0903747:1:1', 'Breaking Bad', 2008, 'pop'], ['tt0068646', 'The Godfather', 1972, 'classic'], ['tt7678620:1:1', 'Bluey', 2018, 'kids'],
    ['tt7775622', 'Free Solo', 2018, 'doc'], ['tt4565380:1:1', 'Fauda', 2015, 'il'], ['tt0118767', 'Brother', 1997, 'ru'], ['tt10919420:1:1', 'Squid Game', 2021, 'ko'],
    ['tt0190332', 'Crouching Tiger, Hidden Dragon', 2000, 'zh'], ['tt31806037:1:1', 'Adolescence', 2025, 'new'], ['tt1375666', 'Inception', 2010, 'pop'], ['tt0108778:1:1', 'Friends', 1994, 'classic'],
    ['tt0114709', 'Toy Story', 1995, 'kids'], ['tt5491994:1:1', 'Planet Earth II', 2016, 'doc'], ['tt1445520', 'Footnote', 2011, 'il'], ['tt9151230:1:1', 'To the Lake', 2019, 'ru'],
    ['tt31193180', 'Sinners', 2025, 'new'], ['tt31938062:1:1', 'The Pitt', 2025, 'new'], ['tt4154796', 'Avengers: Endgame', 2019, 'pop'], ['tt0944947:1:1', 'Game of Thrones', 2011, 'pop'],
    ['tt0034583', 'Casablanca', 1942, 'classic'], ['tt0098904:2:1', 'Seinfeld', 1989, 'classic'], ['tt26443597', 'Zootopia 2', 2025, 'kids'], ['tt0417299:1:1', 'Avatar: The Last Airbender', 2005, 'kids'],
    ['tt12888462', 'My Octopus Teacher', 2020, 'doc'], ['tt2395695:1:1', 'Cosmos: A Spacetime Odyssey', 2014, 'doc'], ['tt1185616', 'Waltz with Bashir', 2008, 'il'], ['tt3069894:1:1', 'Shtisel', 2013, 'il'],
    ['tt2802154', 'Leviathan', 2014, 'ru'], ['tt28429213:1:1', "The Boy's Word", 2023, 'ru'], ['tt6751668', 'Parasite', 2019, 'ko'], ['tt10850932:1:1', 'Crash Landing on You', 2019, 'ko'],
    ['tt7605074', 'The Wandering Earth', 2019, 'zh'], ['tt20242042:1:1', 'Three-Body', 2023, 'zh'], ['tt30144839', 'One Battle After Another', 2025, 'new'], ['tt11280740:2:1', 'Severance', 2022, 'new'],
    ['tt15398776', 'Oppenheimer', 2023, 'pop'], ['tt2560140:1:1', 'Attack on Titan', 2013, 'anime', 'kitsu:7442:1'], ['tt0110912', 'Pulp Fiction', 1994, 'classic'], ['tt1355642:1:1', 'Fullmetal Alchemist: Brotherhood', 2009, 'anime', 'kitsu:3936:1'],
  ];
  const SET_WEAK = 16;
  const kindAt = (i, ks) => (ks ? ({m: 'movie', s: 'series', l: 'live', r: 'radio'})[ks[i]] || 'other' : /:/.test((SET[i] || [''])[0]) ? 'series' : 'movie');

  // ------------------------------------------------------------------ counting
  function cell(found, works, broken, ready) {
    const c = {found: 0, works: Math.max(0, +works || 0), broken: Math.max(0, +broken || 0), ready: Math.max(0, +ready || 0), open: 0, tested: 0, untested: 0};
    c.tested = c.works + c.broken;
    c.found = Math.max(+found || 0, c.tested + c.ready);
    c.untested = c.found - c.tested;
    c.open = c.untested - c.ready;
    return c;
  }
  const valid = (c) => c.tested === c.works + c.broken && c.untested === c.ready + c.open && c.found === c.tested + c.untested && c.open >= 0;
  const sum = (cells) => cells.reduce((a, c) => cell(a.found + c.found, a.works + c.works, a.broken + c.broken, a.ready + c.ready), cell(0));
  function tally(found, rows) {
    const n = {}, per = {};
    (rows || []).forEach((r) => { const k = KINDS.indexOf(r.kind) >= 0 ? r.kind : 'other'; n[k] = n[k] || {seen: 0, works: 0, broken: 0, ready: 0, open: 0}; n[k].seen++; n[k][r.state]++; });
    KINDS.forEach((k) => { const x = n[k] || {}, f = Math.max((found && found[k]) || 0, x.seen || 0); if (f) per[k] = cell(f, x.works, x.broken, x.ready); });
    return per;
  }
  // Wilson 95% range of the working share, applied only to the part that was not tested
  function estimate(c) {
    if (!c || !c.tested) return null;
    const skip = Math.min(c.skip || 0, c.found - c.tested), rest = c.found - c.tested - skip;
    if (skip * 2 > c.found) return null;
    if (!rest) return {lo: c.works, hi: c.works, mid: c.works, exact: true};
    if (c.tested < 8) return null;
    const n = c.tested, p = c.works / n, z2 = 3.8416, d = 1 + z2 / n, m = (p + z2 / (2 * n)) / d, h = 1.96 * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / d;
    return {lo: c.works + round(rest * clamp(m - h)), hi: c.works + round(rest * clamp(m + h)), mid: c.works + round(rest * p), exact: false};
  }
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function pick(items, n, seed) {
    items = items || [];
    if (items.length <= n) return items.slice();
    const r = rng(seed || 1), kinds = {}, order = [];
    items.forEach((x) => { const k = str(x.kind); if (!kinds[k]) { kinds[k] = []; order.push(k); } kinds[k].push(x); });
    // every kind first gets a floor, the rest is shared by size
    const floor = Math.max(1, Math.floor(n / order.length / 2)), want = {};
    let left = n;
    order.forEach((k) => { want[k] = Math.min(floor, kinds[k].length); left -= want[k]; });
    const room = order.reduce((s, k) => s + kinds[k].length - want[k], 0), spare = left;
    order.forEach((k) => { const add = Math.min(kinds[k].length - want[k], Math.floor(spare * (kinds[k].length - want[k]) / room)); want[k] += add; left -= add; });
    order.forEach((k) => { const add = Math.min(left, kinds[k].length - want[k]); want[k] += add; left -= add; });
    const out = [];
    order.forEach((k) => {
      // shuffled, put in order of category, then an even walk from a random start: every row has the same chance
      const l = kinds[k].map((x) => ({x, g: str(x.group), r: r()})).sort((a, b) => (a.g < b.g ? -1 : a.g > b.g ? 1 : a.r - b.r));
      const step = l.length / want[k], at = r() * step;
      for (let i = 0; i < want[k]; i++) out.push(l[Math.min(l.length - 1, Math.floor(at + i * step))].x);
    });
    return out;
  }

  // ------------------------------------------------------------------ one link
  const DEBRID = /real-?debrid|all-?debrid|premiumize|debrid-?link|torbox|offcloud|easydebrid|put\.?io|debrid/i;
  const DEBRID_URL = /\/resolve\/|\/playback\/|streaming_provider|[?&/|](?:realdebrid|alldebrid|premiumize|debridlink|torbox|offcloud|easydebrid|putio)(?:=|\/)|[/=|][a-f0-9]{40}(?:[/?&|.]|$)/i;
  const READY = /\[(?:RD|AD|PM|TB|DL|OC|ED)\+\]|⚡|\b(?:instant|cached)\b/i, UNREADY = /\[(?:RD|AD|PM|TB|DL|OC|ED) ?download\]|⏳|⬇|\b(?:uncached|not cached)\b/i;
  const TAG = /(?:^|[\s[|(])(?:RD|AD|PM|TB|DL|OC|ED)(?:[+\s\]|)⚡⏳⬇]|$)/;
  // does this add-on play through a debrid service? (then none of its links is fetched: a request could start a download)
  const isDebrid = (text, rows) => DEBRID.test(str(text)) || (rows || []).some((r) => READY.test(str(r.label)) || UNREADY.test(str(r.label)) || TAG.test(str(r.label)) || DEBRID.test(str(r.label)) || DEBRID_URL.test(str(r.url)));
  function grade(row, o) {
    const u = str(row && row.url), label = str(row && (row.label || row.name)), magnet = /^magnet:/i.test(u);
    if (/\b(sample|trailer)\b/i.test(str(row && row.name)) && !/\b(1080p|720p|2160p)\b/i.test(str(row && row.name)) && (o || {}).links) return {state: 'open', why: 'sample'};
    if (UNREADY.test(label)) return {state: 'open', why: 'uncached'};
    if ((o || {}).links && READY.test(label)) return {state: 'ready', why: 'cached'};
    if (magnet) return {state: 'open', why: 'torrent'};
    if ((o || {}).debrid || DEBRID_URL.test(u)) return {state: 'open', why: 'debrid'};
    if (!/^https?:/i.test(u)) return {state: 'open', why: 'scheme'};
    return null;
  }
  function verdict(r) {
    if (!r) return 'open';
    if (r.timeout) return 'retry';
    if (r.opaque) return 'open';
    if (r.error) return r.dns ? 'broken' : 'retry';
    if (r.placeholder) return 'broken';
    const s = +r.status || 0;
    if (s === 200 || s === 206) return 'works';
    if (s === 429 || s === 408 || (s >= 500 && s < 600)) return 'retry';
    return s >= 400 && s < 500 ? 'broken' : 'open';
  }

  // ------------------------------------------------------------------ what a stream add-on covers
  function coverage(map, ks) {
    const zero = () => ({of: 0, asked: 0, answered: 0, any: 0, ready: 0, works: 0, broken: 0, open: 0});
    const out = Object.assign(zero(), {per: {}, groups: {}});
    str(map).split('').forEach((c, i) => {
      const k = kindAt(i, ks), g = ks ? '' : (SET[i] || [])[3];
      const cells = [out, out.per[k] = out.per[k] || zero()];
      if (g) cells.push(out.groups[g] = out.groups[g] || zero());
      cells.forEach((x) => {
        x.of++;
        if (c === '-') return;
        x.asked++;
        if (c === 'x') return;
        x.answered++;
        if (c === '0') return;
        x.any++;
        x[({2: 'ready', 3: 'works', b: 'broken'})[c] || 'open']++;
      });
    });
    return out;
  }

  // ------------------------------------------------------------------ score: known parts only
  const cellsOf = (st) => { const o = {}; KINDS.forEach((k) => { const p = st && st.per && st.per[k]; if (p) { o[k] = cell(p[0], p[1], p[2], p[3]); if (p[4]) o[k].skip = p[4]; } }); return o; };
  const speedPart = (ms) => (ms == null ? null : clamp(1 - (ms - 500) / 7500));
  const share = (n, of) => (of ? clamp(n / of) : null);
  function worksShare(cells) {
    let n = 0, of = 0;
    Object.keys(cells).forEach((k) => { const c = cells[k]; if (c.tested) { n += c.found * c.works / c.tested; of += c.found; } });
    return share(n, of);
  }
  function score(st) {
    let parts = [], tested = 0, n = 0, exact = false, cap = '', main = null, top = 100;
    const hold = (max, why) => { if (max < top) { top = max; cap = why; } };
    const dup = st.dup && st.dup[1] ? 1 - st.dup[0] / st.dup[1] : null;
    const hd = st.q && st.q.of ? share(st.q.hd, st.q.of) : null;
    if (st.mode === 'addon') {
      const c = coverage(st.map, st.ks), nw = c.groups.new;
      tested = c.works + c.broken; n = c.answered; main = c.answered >= 3 || (c.answered && c.answered === c.of) ? share(c.any, c.answered) : null;
      parts = [['cover', 0.30, main], ['ready', 0.30, c.works + c.ready + c.broken ? share(c.works + c.ready, c.any) : null], ['quality', 0.15, hd], ['speed', 0.10, speedPart(st.ms)],
        ['right', 0.05, st.wrong && st.wrong[1] ? 1 - st.wrong[0] / st.wrong[1] : null], ['fresh', 0.05, nw ? share(nw.any, nw.answered) : null], ['unique', 0.05, dup]];
      if (!c.any) hold(0, 'none');
      else if (!tested && !c.ready) hold(69, 'notest');
      if (c.any && main != null && main < 0.5) hold(49, 'narrow');
    } else if (st.mode === 'guide') {
      main = st.guide ? (st.guide[1] ? share(st.guide[0], st.guide[1]) : 0) : null; n = st.guide ? st.guide[1] : 0; tested = n; exact = true;
      parts = [['fresh', 0.80, main], ['size', 0.20, n ? clamp(Math.log10(1 + n) / 2.5) : 0]];
    } else if (st.mode === 'list') {
      const cells = cellsOf(st), all = sum(Object.keys(cells).map((k) => cells[k]));
      tested = all.tested; n = tested; exact = !!all.found && all.tested === all.found && !st.more; main = worksShare(cells);
      parts = [['works', 0.45, main], ['size', 0.15, all.found > 1 ? clamp(Math.log10(1 + all.found) / 3.5) : null], ['quality', 0.15, hd], ['speed', 0.10, speedPart(st.ms)],
        ['fresh', 0.05, st.fresh == null ? null : st.fresh < 30 ? 1 : st.fresh < 365 ? 0.6 : 0.3], ['unique', 0.10, dup]];
      if (tested && !all.works) hold(0, 'none');
      else if (tested >= 8 && main < 0.5) hold(49, 'broken');
      else if (tested && main < 0.85) hold(84, 'some');
      if (!exact && (tested < 8 || 2 * Object.keys(cells).reduce((s, k) => s + (cells[k].skip || 0), 0) > all.found)) hold(69, 'few');
    }
    parts = parts.map((p) => ({k: p[0], w: p[1], v: p[2] == null ? null : round(p[2] * 100) / 100}));
    const known = parts.filter((p) => p.v != null), w = known.reduce((s, p) => s + p.w, 0);
    if (main == null || !w) return {score: null, conf: 'low', parts, cap: ''};
    if (!tested) hold(84, 'notest');
    if (st.partial) hold(84, 'partial');
    const raw = round(100 * known.reduce((s, p) => s + p.w * p.v, 0) / w + 1e-9);
    return {score: Math.min(raw, top), conf: exact || (w >= 0.75 && n >= 30) ? 'high' : w >= 0.5 && n >= 10 ? 'mid' : 'low', parts, cap: raw > top ? cap : ''};
  }
  const level = (s) => (s == null ? -1 : s >= 85 ? 3 : s >= 70 ? 2 : s >= 50 ? 1 : 0);

  // ------------------------------------------------------------------ names
  // "Show S01E02 1080p" -> "show": one key per film / show (a year stays with a film: two films may share a name)
  function titleKey(name) {
    const s = str(name).toLowerCase().replace(/\.(mkv|mp4|avi|m4v|mov|ts|webm|wmv|flv)$/, '').replace(/[._]/g, ' ');
    const cut = s.search(/\bs\d{1,2} ?e\d{1,3}\b|\b\d{1,2}x\d{2,3}\b|\b(?:2160p|1080p|720p|576p|480p|4k|uhd|fhd|hdr|bluray|blu-ray|web-?dl|webrip|bdrip|brrip|hdtv|dvdrip|x26[45]|h ?26[45]|hevc)\b|עונה|פרק \d|сезон|серия/);
    return (cut > 0 ? s.slice(0, cut) : s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  // ------------------------------------------------------------------ words
  const TXT = {
    he: {w3: 'מצוין', w2: 'טוב', w1: 'בינוני', w0: 'חלש', wn: 'ללא ציון', l3: 'מצוין ל%s', l2: 'טוב ל%s', l1: 'בינוני ב%s', l0: 'חלש ב%s', and: ' וב', andl: ' ול',
      movie: 'סרטים', series: 'סדרות', live: 'ערוצים', radio: 'רדיו', other: 'קבצים', g_movie: 'סרטים', g_series: 'סדרות', g_live: 'ערוצים', g_radio: 'רדיו', g_other: 'קבצים',
      one: 'התחנה עובדת', one0: 'לא עובד', links: 'יש קישורים, הניגון לא נבדק', none: 'לא נמצאו קישורים', untested: 'אפשר לקרוא את המקור, אבל לא לבדוק את הקישורים', most: 'רוב הקישורים לא נבדקו', cat: 'קטלוג בלבד, בלי קישורים',
      guide: 'לוח שידורים מעודכן', guide1: 'לוח שידורים מעודכן בחלקו', guide0: 'לוח השידורים לא מעודכן', old: 'בדיקה ישנה, כדאי לבדוק שוב', never: 'עוד לא נבדק', err: 'הבדיקה לא הצליחה', stopped: 'הבדיקה נעצרה לפני שהיו מספיק תוצאות',
      quality: 'איכות', speed: 'מהירות', guide_r: 'ערוצים מעודכנים', of: '%s מתוך %s', hd: '%s% ב-1080p ומעלה', hd7: '%s% ב-HD', sec: '%s שניות', least: 'לפחות %s', nt: '%s, לא נבדקו', titles: 'כותרים', f_titles: '%s מתוך %s כותרים', f_files: 'נבדקו %s מתוך %s', all: 'נבדקו כל ה-%s'},
    en: {w3: 'Excellent', w2: 'Good', w1: 'Fair', w0: 'Weak', wn: 'No score', l3: 'Excellent for %s', l2: 'Good for %s', l1: 'Fair for %s', l0: 'Weak for %s', and: ' and ', andl: ' and ',
      movie: 'Films', series: 'Series', live: 'Channels', radio: 'Radio', other: 'Files', g_movie: 'films', g_series: 'series', g_live: 'channels', g_radio: 'radio', g_other: 'files',
      one: 'The station works', one0: 'Does not work', links: 'Has links, playback not tested', none: 'No links found', untested: 'Readable, but its links could not be tested', most: 'Most links were not tested', cat: 'Catalogue only, no links',
      guide: 'Guide is up to date', guide1: 'Guide is partly up to date', guide0: 'Guide is out of date', old: 'Old check, worth checking again', never: 'Not checked yet', err: 'The check did not succeed', stopped: 'Stopped before there were enough results',
      quality: 'Quality', speed: 'Speed', guide_r: 'Current channels', of: '%s of %s', hd: '%s% in 1080p or better', hd7: '%s% in HD', sec: '%s seconds', least: 'at least %s', nt: '%s, not tested', titles: 'Titles', f_titles: '%s of %s titles', f_files: '%s of %s tested', all: 'all %s tested'},
    ru: {w3: 'Отлично', w2: 'Хорошо', w1: 'Средне', w0: 'Слабо', wn: 'Без оценки', l3: 'Отлично для %s', l2: 'Хорошо для %s', l1: 'Средне для %s', l0: 'Слабо для %s', and: ' и ', andl: ' и ',
      movie: 'Фильмы', series: 'Сериалы', live: 'Каналы', radio: 'Радио', other: 'Файлы', g_movie: 'фильмов', g_series: 'сериалов', g_live: 'каналов', g_radio: 'радио', g_other: 'файлов',
      one: 'Станция работает', one0: 'Не работает', links: 'Ссылки есть, воспроизведение не проверено', none: 'Ссылок не найдено', untested: 'Читается, но ссылки проверить не удалось', most: 'Большинство ссылок не проверено', cat: 'Только каталог, без ссылок',
      guide: 'Программа актуальна', guide1: 'Программа актуальна частично', guide0: 'Программа устарела', old: 'Старая проверка, стоит повторить', never: 'Ещё не проверено', err: 'Проверка не удалась', stopped: 'Остановлено раньше, чем набралось достаточно данных',
      quality: 'Качество', speed: 'Скорость', guide_r: 'Актуальные каналы', of: '%s из %s', hd: '%s% в 1080p и выше', hd7: '%s% в HD', sec: '%s сек', least: 'не менее %s', nt: '%s, не проверено', titles: 'Названия', f_titles: '%s из %s названий', f_files: 'проверено %s из %s', all: 'проверены все %s'},
  };
  const num = (n) => String(round(+n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  function text(lang, key) {
    const a = Array.prototype.slice.call(arguments, 2);
    let i = 0;
    return str((TXT[lang] || TXT.en)[key] || TXT.en[key] || key).replace(/%s/g, () => str(a[i++]));
  }
  const secs = (ms) => (ms < 9950 ? (Math.max(1, round(ms / 100)) / 10).toFixed(1) : String(round(ms / 1000)));
  const isOld = (st) => !!st && st.v !== 2;

  // kinds by level, best first: "Excellent for films, weak for series"
  function sayKinds(lv, lang) {
    const by = {};
    KINDS.forEach((k) => { if (lv[k] != null) (by[lv[k]] = by[lv[k]] || []).push(k); });
    return [3, 2, 1, 0].filter((l) => by[l]).map((l, i) => {
      const s = text(lang, 'l' + l, by[l].map((k) => text(lang, 'g_' + k)).join(text(lang, l >= 2 ? 'andl' : 'and')));
      return i ? s.charAt(0).toLowerCase() + s.slice(1) : s;
    }).join(', ');
  }
  const lvl = (x) => (x >= 0.85 ? 3 : x >= 0.65 ? 2 : x >= 0.5 ? 1 : 0);
  function view(st, lang) {
    const T = function () { return text.apply(null, [lang].concat(Array.prototype.slice.call(arguments))); };
    const out = {verdict: '', word: T('wn'), level: -1, rows: [], foot: ''};
    if (!st) { out.verdict = T('never'); return out; }
    if (isOld(st)) { out.verdict = T('old'); return out; }
    if (st.err) { out.verdict = T('err'); return out; }
    out.level = level(st.score);
    out.word = out.level < 0 ? T('wn') : T('w' + out.level);
    const row = (k, label, value, pct, pct2) => { if (out.rows.length < 4) out.rows.push({k, label, value, pct: pct == null ? null : round(pct * 100), pct2: pct2 == null ? null : round(pct2 * 100)}); };
    const lv = {};
    if (st.mode === 'addon') {
      const c = coverage(st.map, st.ks), known = c.works + c.ready + c.broken > 0;
      KINDS.forEach((k) => {
        const p = c.per[k];
        if (!p || !p.answered) return;
        const good = p.works + p.ready;
        row(k, T(k), T('of', p.any, p.answered), p.any / p.answered, known ? good / p.answered : null);
        if (p.answered >= 3 || p.answered === p.of) lv[k] = Math.min(c.works ? 3 : 2, lvl((p.any + (known ? good : p.any)) / 2 / p.answered));
      });
      out.verdict = !c.answered || st.score == null ? T(st.partial ? 'stopped' : 'err') : !c.any ? T('none') : !known ? T('links') : sayKinds(lv, lang) || T('stopped');
      out.foot = T('f_titles', c.answered, c.of);
    } else if (st.mode === 'guide') {
      const g = st.guide || [0, 0], s = g[1] ? g[0] / g[1] : 0;
      out.verdict = T(s >= 0.7 ? 'guide' : s > 0 ? 'guide1' : 'guide0');
      row('guide', T('guide_r'), T('of', num(g[0]), num(g[1])), s);
    } else if (st.mode === 'cat') {
      out.verdict = T('cat');
      KINDS.forEach((k) => { if (st.cat && st.cat[k]) row(k, T(k), st.more ? T('least', num(st.cat[k])) : num(st.cat[k]), null); });
    } else {
      const cells = cellsOf(st), ks = KINDS.filter((k) => cells[k]), all = sum(ks.map((k) => cells[k]));
      ks.slice().sort((a, b) => cells[b].found - cells[a].found || KINDS.indexOf(a) - KINDS.indexOf(b)).slice(0, st.q && st.q.of ? 2 : 3).forEach((k) => {
        const c = cells[k], e = estimate(c), f = st.more ? T('least', num(c.found)) : num(c.found);
        if (!e) return row(k, T(k), c.tested ? T('f_files', num(c.tested), f) : T('nt', f), null);
        row(k, T(k), T('of', e.lo === e.hi ? num(e.lo) : num(e.lo) + '-' + num(e.hi), f), e.mid / c.found);
      });
      ks.forEach((k) => { const c = cells[k], e = estimate(c); if (e) lv[k] = lvl(e.mid / (c.found - (c.skip || 0))); });
      out.verdict = !all.found ? T('none') : !all.tested ? T(st.partial ? 'stopped' : 'untested') : all.found === 1 ? T(all.works ? (cells.radio ? 'one' : 'l2') : 'one0', ks[0] ? T('g_' + ks[0]) : '') : sayKinds(lv, lang) || T(st.partial ? 'stopped' : 'most');
      out.foot = all.found > 1 && all.tested ? (all.tested === all.found && !st.more ? T('all', num(all.found)) : T('f_files', num(all.tested), st.more ? T('least', num(all.found)) : num(all.found))) : '';
    }
    if (st.q && st.q.of) row('quality', T('quality'), T(st.q.sd ? 'hd7' : 'hd', round(100 * st.q.hd / st.q.of)), st.q.hd / st.q.of);
    if (st.ms != null) row('speed', T('speed'), T('sec', secs(st.ms)), speedPart(st.ms));
    return out;
  }

  // ------------------------------------------------------------------ all sources together (old checks are only counted)
  const hasLink = (c) => c === '1' || c === '2' || c === '3';
  function overall(list) {
    const o = {on: 0, checked: 0, old: 0, failed: 0, lists: {}, union: 0, of: 0, best: {}};
    const u = [], ask = [];
    (list || []).forEach((s) => {
      if (!s || s.on === false) return;
      o.on++;
      const st = s.check;
      if (!st) return;
      if (isOld(st)) { o.old++; return; }
      if (st.err) { o.failed++; return; }
      o.checked++;
      if (st.mode === 'list') {
        const cells = cellsOf(st);
        Object.keys(cells).forEach((k) => {
          const e = estimate(cells[k]), t = o.lists[k] = o.lists[k] || {found: 0, lo: 0, hi: 0, more: false};
          t.found += cells[k].found; t.lo += e ? e.lo : cells[k].works; t.hi += e ? e.hi + (cells[k].skip || 0) : cells[k].found - cells[k].broken; t.more = t.more || !!st.more;
        });
      } else if (st.mode === 'addon' && st.set === SET_V) {
        str(st.map).split('').forEach((c, i) => { if (c !== '-' && c !== 'x') ask[i] = 1; if (hasLink(c)) u[i] = 1; });
      }
      if (st.mode === 'addon' && !st.ks) {
        const c = coverage(st.map);
        ['movie', 'series'].forEach((k) => {
          const p = c.per[k];
          if (!p || p.answered < 5 || !p.any) return;
          const v = (p.any + p.works + p.ready) / p.answered;
          if (!o.best[k] || v > o.best[k].v) o.best[k] = {v, name: str(s.name)};
        });
      }
    });
    o.union = u.filter(Boolean).length; o.of = ask.filter(Boolean).length;
    return o;
  }
  function only(st, others) {
    if (!st || st.set !== SET_V || !st.map) return null;
    const maps = (others || []).filter((x) => x && x !== st && x.v === 2 && x.set === SET_V && x.map);
    if (!maps.length) return null;
    return st.map.split('').filter((c, i) => hasLink(c) && !maps.some((m) => hasLink(m.map[i]))).length;
  }

  const S = {KINDS, SET, SET_V, SET_WEAK, TXT, kindAt, cell, sum, valid, tally, estimate, pick, isDebrid, grade, verdict, coverage, cellsOf, score, level, titleKey, view, text, num, secs, isOld, overall, only};
  root.TNSrcStat = S;
  if (typeof module !== 'undefined' && module.exports) module.exports = S;
})(typeof self !== 'undefined' ? self : globalThis);
