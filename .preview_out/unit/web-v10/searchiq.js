'use strict';
// TeleNova web 11.2: search IQ - self.TNSearchIQ (require()-able in node; Kodi twin: resources/lib/searchiq.py).
// One layer over every search (hub search, source / link search): understand the query (year, SxxEyy, he/ru/en
// transliteration, AI: typos, original title, alternative names), expand it per source, then filter and re-rank the
// rows: films, series and full programmes first; trailers, short clips, news items, reviews, reactions and
// compilations out. Works with no AI key (heuristics); with a key one cheap batched call ranks, cached 7 days.
// Contract:
//   understand(q) -> qi {q, show, year, season, episode, variants[], wantsJunk{}}      (pure, sync)
//   understandAi(q, {signal, AI}) -> qi with .alt / .original / .type merged in        (cached, never throws)
//   expand(qi, source) -> [queries] (first = q)                                         (pure)
//   classify(row, qi, o) -> {junk: ''|'trailer'|'clip'|'review'|'news'|'reaction'|'compilation'|'short', full: bool}
//   refine(rows, qi, o) -> rows (filtered + ranked; .hidden = {n, why{}, rows[]}); o.video forces the video rules;
//     o.names / o.tmdbTitle = extra known titles, o.runtime = seconds of the film / episode
//   rerankAi(rows, qi, {signal, AI}) -> rows (AI order, junk dropped; heuristic order when no AI)
(function (G, factory) {
  const F = factory(G);
  if (typeof module === 'object' && module.exports) module.exports = F;
  G.TNSearchIQ = F;
})(typeof self !== 'undefined' ? self : globalThis, function (G) {
  const F = {_env: {}};
  const TTL = 7 * 24 * 3600 * 1000;
  const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-֑ͯ-ׇ'׳״’"]/g, '').toLowerCase().replace(/ё/g, 'е');
  const words = (s) => norm(s).match(/[\p{L}\p{N}]+/gu) || [];
  F.words = words;

  // ------------------------------------------------------------ transliteration (crude, both ways; enough for search)
  const RU = {а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
    у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'};
  const HE = {'א': 'a', 'ב': 'b', 'ג': 'g', 'ד': 'd', 'ה': 'h', 'ו': 'o', 'ז': 'z', 'ח': 'h', 'ט': 't', 'י': 'i', 'כ': 'k', 'ך': 'k', 'ל': 'l', 'מ': 'm', 'ם': 'm',
    'נ': 'n', 'ן': 'n', 'ס': 's', 'ע': 'a', 'פ': 'p', 'ף': 'f', 'צ': 'ts', 'ץ': 'ts', 'ק': 'k', 'ר': 'r', 'ש': 'sh', 'ת': 't'};
  const LAT_RU = [['shch', 'щ'], ['zh', 'ж'], ['kh', 'х'], ['ts', 'ц'], ['ch', 'ч'], ['sh', 'ш'], ['yu', 'ю'], ['ya', 'я'], ['a', 'а'], ['b', 'б'], ['v', 'в'], ['g', 'г'],
    ['d', 'д'], ['e', 'е'], ['z', 'з'], ['i', 'и'], ['y', 'й'], ['k', 'к'], ['c', 'к'], ['l', 'л'], ['m', 'м'], ['n', 'н'], ['o', 'о'], ['p', 'п'], ['r', 'р'],
    ['s', 'с'], ['t', 'т'], ['u', 'у'], ['f', 'ф'], ['h', 'х'], ['w', 'в'], ['x', 'кс'], ['j', 'дж'], ['q', 'к']];
  const map1 = (s, M) => String(s).split('').map((c) => (Object.prototype.hasOwnProperty.call(M, c) ? M[c] : c)).join('');
  F.translit = function (s) {
    const t = norm(s);
    if (/[֐-׿]/.test(t)) return map1(t, HE);
    if (/[а-я]/.test(t)) return map1(t, RU);
    if (/[a-z]/.test(t)) { let o = t; LAT_RU.forEach((p) => { o = o.split(p[0]).join(p[1]); }); return o; }
    return t;
  };
  F.script = (s) => (/[֐-׿]/.test(s) ? 'he' : /[Ѐ-ӿ]/.test(s) ? 'ru' : /[a-z]/i.test(s) ? 'en' : '');

  // ------------------------------------------------------------ query understanding
  const N = '(\\d{1,3})';
  const SE = [new RegExp('(?:^|[^\\p{L}\\p{N}])s' + N + '[\\s._-]*e' + N + '(?!\\d)', 'iu'), new RegExp('(?:^|\\s)' + N + 'x' + N + '(?!\\d)', 'iu'),
    new RegExp('season\\s*' + N + '[\\s,]*(?:episode|ep\\.?)\\s*' + N, 'iu'), new RegExp('עונה\\s*' + N + '[\\s,]*פרק\\s*' + N, 'u'),
    new RegExp(N + '\\s*сезон[\\s,]*' + N + '\\s*сери', 'iu'), new RegExp('сезон\\s*' + N + '[\\s,]*сери[яи]\\s*' + N, 'iu')];
  const S1 = [/(?:^|\s)s(\d{1,2})(?![\de])/i, /season\s*(\d{1,2})/i, /עונה\s*(\d{1,2})/, /(\d{1,2})\s*сезон/i, /сезон\s*(\d{1,2})/i];
  const E1 = [/(?:episode|ep\.?)\s*(\d{1,3})/i, /פרק\s*(\d{1,3})/, /(\d{1,3})\s*сери/i, /сери[яи]\s*(\d{1,3})/i];
  // words that ask FOR the "junk" (the user wants the trailer / a review): those kinds are then kept
  const JUNK = {
    trailer: /\b(?:official\s+)?(?:trailer|teaser|promo|tv spot|first look|sneak peek)s?\b|טריילר|טיזר|פרומו|трейлер|тизер|промо/i,
    review: /\breview(?:s|ed)?\b|\bexplained\b|\bbreakdown\b|\banalysis\b|\bending\b.{0,12}\bexplain|\brecap\b|ביקורת|סיכום|הסבר|обзор|рецензи|разбор|пересказ|объяснени/i,
    reaction: /\breact(?:s|ion|ing)?\b|ריאקשן|תגובה ל|реакци/i,
    news: /\bnews\b|\binterview\b|\bpress (?:conference|junket)\b|\bbehind the scenes\b|\bmaking of\b|\bred carpet\b|\bbox office\b|חדשות|ראיון|מאחורי הקלעים|новост|интервью|за кадром/i,
    compilation: /\btop\s*\d+\b|\bbest (?:moments|scenes)\b|\bfunniest\b|\bcompilation\b|\bmoments\b|\bfan ?(?:made|edit)\b|\bmashup\b|\btribute\b|\bamv\b|#shorts|\bhighlights?\b|רגעים|הקטעים|לקט|מיטב|подборк|нарезк|лучшие момент/i,
    clip: /\bclip\b|\bscene\b|\bfeaturette\b|\bbloopers?\b|\bdeleted scenes?\b|\bsoundtrack\b|\bost\b|\bmusic video\b|סצנה|קטע מ|קליפ|сцена|отрывок|клип|саундтрек/i,
  };
  F.JUNK = JUNK;
  const FULL = /\bfull (?:movie|film|episode|series|season)\b|\bentire (?:movie|film)\b|\bcomplete series\b|סרט מלא|פרק מלא|עונה מלאה|במלואו|фильм целиком|полный фильм|весь фильм|полностью|все серии|\bs\d{1,2}\s*e\d{1,3}\b|\b\d{1,2}x\d{1,3}\b|פרק\s*\d|серия\s*\d|\d\s*серия|episode\s*\d/i;
  const JUNK_CHANNEL = /\b(?:news|trailers?|movieclips|clips|reacts?|reaction|review|kinocheck|joblo|ign|screen ?rant|rotten tomatoes|fandango|cinemasins|looper|collider|filmselect|vanity fair|entertainment tonight|access hollywood)\b|חדשות|ynet|mako|n12|kan news|новости|кинопоиск трейлер/i;
  // junk kinds the query asks for; a junk word that IS the title ("Clip", "The Trailer", a known name) does not count
  const STOP = /^(?:the|a|an|of|from|(?:19|20)\d{2}|ה|של)$/;
  F.wantsOf = function (q, names) {
    const all = ' ' + words(q).join(' ') + ' ';
    let w = all;
    (names || []).forEach((n) => { const ph = ' ' + words(n).join(' ') + ' '; if (ph.trim()) w = w.split(ph).join(' '); });
    const out = {};
    Object.keys(JUNK).forEach((k) => {
      if (!JUNK[k].test(w)) return;
      const rest = all.replace(new RegExp(JUNK[k].source, 'giu'), ' ').trim().split(/\s+/).filter((x) => x && !STOP.test(x));
      if (rest.length) out[k] = 1;                                   // something besides the junk word: "Inception trailer"
    });
    return out;
  };
  F.understand = function (q) {
    q = String(q || '').trim();
    let show = q, season = null, episode = null, year = null;
    for (const rx of SE) { const m = show.match(rx); if (m) { season = +m[1]; episode = +m[2]; show = show.replace(m[0], ' '); break; } }
    if (season == null) for (const rx of S1) { const m = show.match(rx); if (m) { season = +m[1]; show = show.replace(m[0], ' '); break; } }
    if (episode == null) for (const rx of E1) { const m = show.match(rx); if (m) { episode = +m[1]; show = show.replace(m[0], ' '); break; } }
    const y = show.match(/(?:^|[\s(\[])((?:19|20)\d{2})(?:[\s)\]]|$)/);
    if (y && show.replace(y[0], ' ').trim()) { year = +y[1]; show = show.replace(y[0], ' '); }
    show = show.replace(/[\s,._:-]+/g, ' ').trim();
    const wantsJunk = F.wantsOf(q, []);
    const variants = [];
    const add = (s) => { s = String(s || '').replace(/\s+/g, ' ').trim(); if (s && !variants.some((v) => norm(v) === norm(s))) variants.push(s); };
    add(show);
    const deDup = norm(show).replace(/(\p{L})\1+/gu, '$1');   // "Breakinng Badd" -> "breaking bad"-ish (typo-tolerant compare)
    if (deDup !== norm(show)) add(deDup);
    const tl = F.translit(show);
    if (tl && tl !== norm(show)) add(tl);
    return {q, show, year, season, episode, variants, wantsJunk, alt: [], original: '', type: season != null || episode != null ? 'tv' : ''};
  };

  // ------------------------------------------------------------ per source expansion
  const pad = (n) => String(n).padStart(2, '0');
  F.expand = function (qi, source) {
    const src = String(source || ''), out = [];
    const add = (s) => { s = String(s || '').replace(/\s+/g, ' ').trim(); if (s && !out.some((v) => norm(v) === norm(s))) out.push(s); };
    add(qi.q);
    const names = [qi.show].concat(qi.original ? [qi.original] : [], qi.alt || []).filter(Boolean);
    const se = qi.season != null ? 'S' + pad(qi.season) + (qi.episode != null ? 'E' + pad(qi.episode) : '') : '';
    names.forEach((n) => {
      if (/^(?:yt|youtube|dailymotion|dm|ia|archive)$/.test(src)) {
        // video sites: the full thing, in the name's own language
        const sc = F.script(n);
        if (qi.season != null) add(n + ' ' + (sc === 'he' ? 'עונה ' + qi.season + (qi.episode != null ? ' פרק ' + qi.episode : '') : sc === 'ru' ? qi.season + ' сезон' + (qi.episode != null ? ' ' + qi.episode + ' серия' : '') : se));
        else add(n + ' ' + (sc === 'he' ? 'סרט מלא' : sc === 'ru' ? 'фильм целиком' : 'full movie') + (qi.year ? ' ' + qi.year : ''));
      } else {
        // file / torrent / Telegram / catalogue sources: release-name style
        add(n + (se ? ' ' + se : qi.year ? ' ' + qi.year : ''));
        add(n);
      }
    });
    (qi.variants || []).slice(1).forEach(add);
    return out.slice(0, 6);
  };

  // ------------------------------------------------------------ rows
  const secsOf = (r) => {
    if (r && +r.secs > 0) return +r.secs;
    if (r && +r.duration > 0) return +r.duration;
    const m = String((r && (r.sub || r.plot)) || '').match(/(?:^|[\s·|])(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?![\d:])/);
    return m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) : 0;
  };
  F.secsOf = secsOf;
  const VIDEO_KIND = {wide: 1, video: 1, yt: 1, youtube: 1, dm: 1, tg: 1, telegram: 1};
  const isVideo = (r, o) => !!(o && o.video) || !!VIDEO_KIND[String((r && r.kind) || '').split(/\s+/)[0].toLowerCase()];
  const titleOf = (r) => String((r && (r.title || r.label || r.name)) || '');
  const chanOf = (r) => String((r && (r.channel || r.owner)) || '') || String((r && r.sub) || '').split('·')[0];
  // 11.4.x: title-aware. The searched title (and its alt / original / TMDb names, transliterated too) is cut out of
  // the row title before the junk words are looked for, so "Scenes from a Marriage", "The Trailer" or "Clip" are never
  // junk by their own name. A junk word alone does not hide a row whose length fits a film / episode: it takes two
  // signals (a junk word + short, or a junk word / junk channel + unknown length). A row that IS the title is never hidden.
  const NOISE = /^(?:(?:19|20)\d{2}|\d{3,4}p|4k|uhd|hd|fhd|hdr|web|webrip|web-?dl|bluray|brrip|dvdrip|hdrip|x26[45]|h26[45]|hevc|full|movie|film|the|a|an|subs?|subtitles?|eng|english|heb|hebrew|rus|russian|dub|dubbed|мультфильм|фильм|сериал|полный|субтитры|דוב|סרט|מלא|מתורגם|כתוביות)$/;
  function namesOf(qi, o) {
    const out = [];
    [qi.show, qi.original].concat(qi.alt || [], (qi.variants || []), (o && o.names) || [], o && o.tmdbTitle ? [o.tmdbTitle] : []).forEach((n) => {
      const w = words(n).join(' ');
      if (w && out.indexOf(w) < 0) out.push(w);
      const tl = words(F.translit(n)).join(' ');
      if (tl && out.indexOf(tl) < 0) out.push(tl);
    });
    return out.sort((a, b) => b.length - a.length);
  }
  F.namesOf = namesOf;
  // -> {clean: title text with the searched names cut out, exact: the title is just the name (+ year / quality noise)}
  F.titleVsNames = function (title, names) {
    const tw = words(title), tl = words(F.translit(title));
    let best = null;
    [tw, tl].forEach((w) => {
      let j = ' ' + w.join(' ') + ' ', hit = false;
      names.forEach((n) => { const ph = ' ' + n + ' '; if (n && j.indexOf(ph) >= 0) { j = j.split(ph).join(' '); hit = true; } });
      const rest = j.trim().split(/\s+/).filter((x) => x && !NOISE.test(x));
      if (hit && (!best || rest.length < best.rest.length)) best = {rest, hit};
    });
    if (!best) return {clean: String(title || ''), exact: false, hit: false};
    return {clean: best.rest.join(' '), exact: !best.rest.length, hit: true};
  };
  F.classify = function (r, qi, o) {
    o = o || {}; qi = qi || F.understand('');
    const t = titleOf(r) + ' ' + String((r && r.raw) || ''), full = FULL.test(t);
    let junk = '';
    if (isVideo(r, o)) {
      const tv = F.titleVsNames(titleOf(r), namesOf(qi, o));
      if (tv.exact) return {junk: '', full};                          // the row is the searched title itself
      const tj = tv.hit ? tv.clean + ' ' + String((r && r.raw) || '') : t;
      const s = secsOf(r), anyWant = Object.keys(qi.wantsJunk).length;
      const rt = +o.runtime || 0;                                     // seconds of the film / the episode when known
      const min = rt ? rt * 0.6 : qi.episode != null || qi.season != null || qi.type === 'tv' ? 15 * 60 : qi.type === 'movie' ? 50 * 60 : 12 * 60;
      const tvq = qi.episode != null || qi.season != null || qi.type === 'tv';
      const short = s > 0 && s < min, fits = s > 0 && !short;
      const wShort = s > 0 && s < (rt ? rt * 0.6 : tvq ? 20 * 60 : 40 * 60);   // too short to be the film / episode
      const ch = chanOf(r), chanJunk = !!(ch && JUNK_CHANNEL.test(ch));
      let word = '';
      for (const k of ['trailer', 'reaction', 'review', 'news', 'compilation', 'clip']) if (!qi.wantsJunk[k] && JUNK[k].test(tj)) { word = k; break; }
      if (full && (word === 'clip' || word === 'compilation')) word = '';   // "full movie (with intro)"
      // two signals: junk word + (short | junk channel | unknown length); a film-length row needs word + junk channel
      if (word && (wShort || chanJunk || !s)) junk = word;
      if (!junk && chanJunk && !full && !anyWant && !fits) junk = 'news';
      if (!junk && short && !anyWant) junk = 'short';
    }
    return {junk, full};
  };
  // relevance: 0 best .. lower is better
  function rel(r, qi) {
    const names = [qi.show].concat(qi.original ? [qi.original] : [], qi.alt || [], (qi.variants || []).slice(1)).filter(Boolean);
    const tw = words(titleOf(r) + ' ' + String((r && r.raw) || '')), tj = ' ' + tw.join(' ') + ' ';
    const ttl = ' ' + words(F.translit(titleOf(r))).join(' ') + ' ';
    let best = 3;
    names.forEach((n) => {
      const qw = words(n);
      if (!qw.length) return;
      const ph = ' ' + qw.join(' ') + ' ';
      const s = tj.includes(ph) || ttl.includes(ph) ? 0 : qw.every((x) => tw.includes(x)) ? 1 : qw.filter((x) => tw.includes(x)).length * 2 >= qw.length ? 2 : 3;
      if (s < best) best = s;
    });
    if (!names.length) best = 0;
    const t = titleOf(r) + ' ' + String((r && r.raw) || '');
    let adj = 0;
    if (qi.year) { const ys = t.match(/(?:19|20)\d{2}/g); if (ys) adj += ys.includes(String(qi.year)) ? -0.3 : 0.6; }
    if (qi.season != null) {
      const m = t.match(/s(\d{1,2})\s*e(\d{1,3})|(\d{1,2})x(\d{1,3})|עונה\s*(\d{1,2})|(\d{1,2})\s*сезон/i);
      if (m) { const s = +(m[1] || m[3] || m[5] || m[6]), e = +(m[2] || m[4] || 0); adj += s === qi.season && (qi.episode == null || !e || e === qi.episode) ? -0.4 : 0.8; }
    }
    return best + adj;
  }
  F.rel = rel;
  F.refine = function (rows, qi, o) {
    o = o || {}; qi = qi || F.understand('');
    const hidden = {n: 0, why: {}};
    const scored = (rows || []).map((r, i) => {
      const c = F.classify(r, qi, o);
      return {r, i, c, s: rel(r, qi) - (c.full ? 0.5 : 0) + (isVideo(r, o) ? 0 : -0.2)};
    });
    let keep = scored.filter((x) => !x.c.junk);
    // nothing full-length found: show the best of the rest (demoted) rather than an empty source
    if (!keep.length && o.keepSome !== false) keep = scored.filter((x) => x.c.junk === 'short' || x.c.junk === 'clip');
    const hid = scored.filter((x) => keep.indexOf(x) < 0 && x.c.junk);
    hid.forEach((x) => { hidden.n++; hidden.why[x.c.junk] = (hidden.why[x.c.junk] || 0) + 1; });
    hidden.rows = hid.sort((a, b) => a.s - b.s || a.i - b.i).map((x) => x.r);   // for the "show hidden (N)" toggle
    if (o.dropOff !== false && keep.some((x) => x.s < 2.5)) keep = keep.filter((x) => x.s < 3.5);
    const out = keep.sort((a, b) => a.s - b.s || a.i - b.i).map((x) => x.r);
    if (hidden.n) out.hidden = hidden;
    return out;
  };

  // ------------------------------------------------------------ AI (one cheap call, cached)
  function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }
  const mem = new Map();
  const store = () => { try { return F._env.store || G.localStorage || null; } catch (e) { return null; } };
  const now = () => (F._env.now ? F._env.now() : Date.now());
  F.cacheGet = function (k) {
    if (mem.has(k)) return mem.get(k);
    const S = store();
    try { const v = S && JSON.parse(S.getItem('tn_siq_' + k) || 'null'); if (v && now() - v.t < TTL) { mem.set(k, v.v); return v.v; } } catch (e) { /* none */ }
    return null;
  };
  F.cachePut = function (k, v) {
    mem.set(k, v);
    const S = store();
    try { if (S) S.setItem('tn_siq_' + k, JSON.stringify({t: now(), v})); } catch (e) { /* full: memory only */ }
  };
  async function getAI(o) {
    if (o && o.AI) return o.AI;
    if (F._env.AI) return F._env.AI;
    if (G.TNAI) return G.TNAI;
    const T = G.TN;
    if (T && typeof T.loadAi === 'function') { try { return (await T.loadAi()) || G.TNAI || null; } catch (e) { return null; } }
    return null;
  }
  const parseJson = (text) => { try { const m = String(text || '').match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null; } catch (e) { return null; } };
  F.parseJson = parseJson;
  async function askJson(AI, system, user, validate, o) {
    const cands = AI && AI.route ? AI.route('draft') : [];
    if (!cands || !cands.length || !AI.hedge) return null;
    const ms = (o && o.timeout) || 6000;
    const r = await Promise.race([AI.hedge(cands, {system, user, json: true, maxTokens: 700, fast: true, signal: o && o.signal, timeout: ms}, (t) => validate(parseJson(t)), {after: 0}),
      new Promise((res) => setTimeout(() => res(null), ms + 500))]);
    return r && r.value ? r.value : null;
  }
  const Q_SYS = 'You normalise a search for a film, TV series or programme. Fix typos, recognise transliterated Hebrew / Russian / English names, give the original title, the English title and other known names (Hebrew and Russian too) of the most likely real title. JSON only: {"title":"","original":"","alt":[],"year":null,"type":"movie|tv|other","season":null,"episode":null}. Never invent a title: unknown -> title = the input, alt = [].';
  F.understandAi = async function (q, o) {
    o = o || {};
    const qi = F.understand(q);
    if (!qi.show || qi.show.length < 2) return qi;
    const k = 'q' + fnv(norm(q));
    let v = F.cacheGet(k);
    if (!v) {
      try {
        const AI = await getAI(o);
        v = AI ? await askJson(AI, Q_SYS, 'Search: ' + String(q).slice(0, 200), (j) => (j && typeof j.title === 'string' ? j : null), o) : null;
      } catch (e) { v = null; }
      if (v) F.cachePut(k, v);
    }
    return v ? F.mergeAi(qi, v) : qi;
  };
  F.mergeAi = function (qi, v) {
    const out = Object.assign({}, qi);
    const alt = [].concat(v.title && norm(v.title) !== norm(qi.show) ? [v.title] : [], Array.isArray(v.alt) ? v.alt : []).map(String).filter((x) => x && x.length < 120);
    out.alt = alt.filter((x, i) => alt.findIndex((y) => norm(y) === norm(x)) === i && norm(x) !== norm(qi.show)).slice(0, 6);
    out.original = typeof v.original === 'string' && norm(v.original) !== norm(qi.show) ? v.original : '';
    if (!out.year && +v.year > 1880 && +v.year < 2100) out.year = +v.year;
    if (out.season == null && +v.season > 0) out.season = +v.season;
    if (out.episode == null && +v.episode > 0) out.episode = +v.episode;
    if (v.type === 'movie' || v.type === 'tv') out.type = out.type || v.type;
    out.wantsJunk = F.wantsOf(qi.q, [v.title, out.original].concat(out.alt).filter(Boolean));   // "Scenes from a Marriage" asks for no scene
    return out;
  };
  const R_SYS = 'You filter search results for someone who wants to WATCH the full film, series episode or programme they searched for. Keep only rows that are the full content itself (a whole film, a whole episode, a whole programme or season). Drop trailers, teasers, short clips and scenes, news items, interviews, reviews, explanations, recaps, reactions, compilations, fan edits, songs, and other titles. JSON only: {"keep":[row numbers, best first]}.';
  F.rerankAi = async function (rows, qi, o) {
    o = o || {};
    rows = (rows || []).slice();
    if (rows.length < 2) return rows;
    const list = rows.slice(0, 40);
    const lines = list.map((r, i) => (i + 1) + '|' + titleOf(r).replace(/[\r\n|]+/g, ' ').slice(0, 140) + '|' + (secsOf(r) ? Math.round(secsOf(r) / 60) + ' min' : '') + '|' + chanOf(r).slice(0, 40));
    const k = 'r' + fnv(norm(qi.q) + '\n' + lines.join('\n'));
    let v = F.cacheGet(k);
    if (!v) {
      try {
        const AI = await getAI(o);
        v = AI ? await askJson(AI, R_SYS, 'Search: ' + qi.q + (qi.year ? ' (' + qi.year + ')' : '') + (qi.alt && qi.alt.length ? '\nAlso known as: ' + qi.alt.join(', ') : '') + '\nRows (n|title|length|channel):\n' + lines.join('\n'),
          (j) => (j && Array.isArray(j.keep) ? j : null), o) : null;
      } catch (e) { v = null; }
      if (v) F.cachePut(k, v);
    }
    if (!v) return rows;
    return F.applyKeep(rows, v.keep, list.length);
  };
  F.applyKeep = function (rows, keep, n) {
    const idx = [];
    (keep || []).forEach((x) => { const i = Math.round(+x) - 1; if (i >= 0 && i < n && !idx.includes(i)) idx.push(i); });
    if (!idx.length) return rows;                      // the model dropped everything: trust the heuristics instead
    const out = idx.map((i) => rows[i]).concat(rows.slice(n));
    out.hidden = {n: n - idx.length, why: {ai: n - idx.length}};
    return out;
  };
  return F;
});
