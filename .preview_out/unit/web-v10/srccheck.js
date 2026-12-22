'use strict';
// web/srccheck.js - V10 source checker (#/srccheck): the viewer gives a source he already has, gets a report, and only
// then may press "Add". Nothing is suggested, bundled or searched for on its own.
//   input   Telegram name / @name / t.me link / invite / bot; M3U, Xtream, XMLTV, Stremio manifest, RSS, folder; YouTube /
//           Dailymotion / archive.org; a direct video; magnet / .torrent; .m3u .txt .json .xml .zip .gz .torrent files
//   report  every type: found in total + available to use. "Available" is measured (tested, or the share of a stated
//           random sample) - with nothing tested it is null and the screen says so
//   check   never joins, never starts a bot, never presses a bot button, never downloads a torrent
//   add     Telegram: join / start -> mute -> archive -> asked back from Telegram -> poolHas(). The rest: My sources
// Pure part: self.TNSrcCheck (Node: module.exports), tests src/qa/web/t_srccheck.js. ES2019.
(function (root) {
  const TN = root.TN || null;
  const ST = () => root.TNSrcStat || require('./srcstat.js');      // the counting model My sources uses too
  const str = (v) => (v == null ? '' : String(v));
  const num = (v) => Number(str(v)) || 0;
  const MB = 1048576, DAY = 86400;
  const TYPES = ['film', 'series', 'live', 'radio', 'kids', 'doc', 'sport', 'music', 'other'];
  const LIM = {bytes: 40 * MB, out: 100 * MB, ratio: 400, zipFiles: 50, full: 5000, pages: 50, gap: 1000, tests: 100, tgTests: 40, xtTests: 48, nodes: 400000,
    reports: 12, rows: 3000, index: 50000, waitS: 90, joinGapS: 20, pollMs: 120000};

  // ------------------------------------------------------------------ 1. what is in a name
  // whole words only (a Hebrew / Russian word inside another one is another word)
  const W = (list) => new RegExp('(?:^|[^\\p{L}\\p{N}])(?:' + list + ')(?=$|[^\\p{L}\\p{N}])', 'iu');
  const KIDS = 'cartoons?|nick ?jr|baby ?tv|peppa pig|paw patrol|[הלו]?ילדים|מצויר(?:ים|ת|ות)?|мульт(?:ик\\p{L}*|фильм\\p{L}*|сериал\\p{L}*|ы)?|для детей';
  const DOC = 'documentar(?:y|ies)|docu|nat(?:ional)? ?geo(?:graphic)?|דוקו(?:מנטרי(?:ם)?)?|תיעודי(?:ים|ת)?|документал\\p{L}*';
  const RX = {
    // what a group / a plain name says
    kids: W('kids|' + KIDS + '|детск\\p{L}*'), doc: W(DOC),
    sport: W('sports?\\d*|espn\\d*|football|soccer|nba|ufc|champions league|ספורט|כדורגל|כדורסל|спорт\\p{L}*|футбол\\p{L}*|хоккей\\p{L}*'),
    music: W('music(?: videos?)?|concerts?|official (?:video|audio)|קליפ(?:ים)?|הופעה חיה|מוזיקה|музык\\p{L}*|концерт\\p{L}*|клипы?'),
    // the name of a film or an episode: only words that are no part of ordinary titles
    kids2: W(KIDS.replace('[הלו]?ילדים', 'לילדים').replace('|ы)?', ')')), sport2: W('nba|ufc|nfl|uefa|champions league|ליגת האלופות|лига чемпионов'), music2: W('music video|official (?:video|audio)|live concert|הופעה חיה'),
    ad: /(online|crypto|best) casino|casino (bonus|online|slots)|1xbet|1win|melbet|jackpot|forex|binance|airdrop|\busdt\b|promo ?code|giveaway|sponsored|paid promotion|(онлайн|бонус)[ -]?казино|казино (онлайн|бонус)|букмекер|заработ|реклам|промокод|קזינו (אונליין|חי|בונוס)|הימורים|פרסומת|הלוואות|קוד קופון/i,
    scam: /double your|guaranteed (profit|income)|send .{0,20}(btc|usdt|eth)\b|investment plan|seed phrase|verify your account|free (premium|crypto)|רווח מובטח|הכפל(ה|ת) כסף|гарантированн\S* (доход|прибыль)/i,
    pay: /subscription (price|plan)|\bpaid (channel|access|subscription)\b|pay(ment)? (via|with|by)|paypal|buy (access|premium)|מנוי בתשלום|לרכישת מנוי|платн\S* (доступ|подписк)|оплат/i,
    mustJoin: /(join|subscribe to) (our|the|this|all|these) .{0,20}(channel|group)s?|must (join|subscribe)|חובה להצטרף|הצטרפו לערוץ|подпишитесь на|подпишись/i,
    phone: /(share|send|confirm|verify) (your )?(phone|contact)|your phone number|מספר (ה)?טלפון|номер телефона/i,
    adult: /\bporn|onlyfans|\bnsfw\b|hentai|sex ?tape|xvideos|xhamster|brazzers|порно|хентай|секс ?видео|פורנו|נערות ליווי|סקס (חינם|ישראלי|לוהט)/i,
    pass: /(password|pass ?code|\bpass\b|\bpwd\b|סיסמ[הא]|пароль)/i,
    release: /web-?dl|web-?rip|blu-?ray|bdrip|brrip|hdrip|dvdrip|hdtv|hdcam|x\.?26[45]|h\.?26[45]|hevc|remux|(2160|1080|720|480)p/i,
  };
  // content that sexualises minors or shows real abuse: a minor word next to a sexual one on the same line, or a term that means only that
  const MINOR = '(child(ren)?|kids?|under ?aged?|minors?|pre-?teens?|toddlers?|(little|young|school) ?(girls?|boys?)|1[0-7] ?(yo|y\\.o\\.|years? old)|ילדים|ילדות|קטינ(ה|ות|ים)|детск\\p{L}*|несовершеннолетн\\p{L}*|малолет\\p{L}*)';
  const HARD = '(porn\\p{L}*|sex(ual)? ?(videos?|pics?|tapes?|photos?)|פורנו|порно)', SOFT = '(nudes?|naked|xxx|עירום|סקס|секс|голы[ех])';
  const B = '(^|[^\\p{L}\\p{N}])', E = '($|[^\\p{L}\\p{N}])', WIDE = '[ \\t._-]{1,3}', CLOSE = '( {1,2}|[._-])', OF = '((with|of|with a|עם|с) )?';
  const STOP = new RegExp(B + '(lolicon|shotacon|pedo ?(mom|porn|videos?|links?)|cp (links?|videos?|mega)|jailbait(?![ ._(]*(19|20)\\d\\d)|zoophilia|real rape|rape videos?|hidden cam(era)? (sex|girls?)|leaked nudes|детское порно|зоофилия|сливы? (девушек|школьниц)|פורנו ילדים|סרטוני אונס)' + E +
    [[HARD, WIDE], [SOFT, CLOSE]].map((x) => '|' + B + MINOR + x[1] + x[0] + E + '|' + B + x[0] + x[1] + OF + MINOR + E).join(''), 'iu');
  // a news report about a crime is no offer: somebody was arrested / convicted, nothing is denied, and nothing is offered
  const NEWS = W('arrest(?:ed|s)|convicted|sentenced|jailed|charged with|נעצרו?|הורשעו?|נידון|арестова\\p{L}*|осужд[её]н\\p{L}*|приговор\\p{L}*|задержа\\p{L}*');
  const OFFER = W('links?|mega|join|buy|price|dm|download|free|protected|ban|no|not|never|nobody|without|don.?t|won.?t|קישור(?:ים)?|להורדה|למכירה|חינם|לא|בלי|ссылк\\p{L}*|скача\\p{L}*|купить|цена|бесплатно|защит\\p{L}*|не|нет|без|никого');
  const abusive = (s) => { s = str(s).slice(0, 5000).normalize('NFKC').replace(/[­​-‏⁠﻿]/g, '').replace(/\r/g, '\n'); return STOP.test(s) && (!NEWS.test(s) || OFFER.test(s) || /https?:|t\.me|@\w/i.test(s)); };
  const norm = (s) => str(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const catOf = (text) => (RX.sport.test(text) ? 'sport' : RX.kids.test(text) ? 'kids' : RX.doc.test(text) ? 'doc' : RX.music.test(text) ? 'music' : '');
  const catOf2 = (text) => (RX.sport2.test(text) ? 'sport' : RX.kids2.test(text) ? 'kids' : RX.doc.test(text) ? 'doc' : RX.music2.test(text) ? 'music' : '');
  // episode marks the shared matcher does not read: 1화 / 제3회 / 시즌1, 第05集 / 第二季, "3-я серия" / "2-й сезон"
  const HAN = '零一二三四五六七八九十', han = (v) => { if (/\d/.test(v)) return +v; const p = v.split('十'); return p.length > 1 ? (p[0] ? HAN.indexOf(p[0]) : 1) * 10 + (p[1] ? HAN.indexOf(p[1]) : 0) : HAN.indexOf(v); };
  const EPI = /(?:^|[^\p{N}])제? ?(\d{1,4}) ?[화회](?!\p{L})|第 ?(\d{1,4}|[一二三四五六七八九十]{1,3}) ?[集话話回]|(?:^|[^\p{N}])(\d{1,4})(?:[ -]?(?:я|ая|ья))? ?серия(?!\p{L})/iu;
  const SEA = /시즌 ?(\d{1,2})|第 ?(\d{1,2}|[一二三四五六七八九十]{1,3}) ?季|(?:^|[^\p{N}])(\d{1,2})(?:[ -]?(?:й|ый|ой|ий))? ?сезон(?!\p{L})/iu;
  function epOf(name) {
    const s = str(name).replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[._]/g, ' '), e = EPI.exec(s), k = SEA.exec(s);
    if (!e) return null;
    const v = (m) => han(m[1] || m[2] || m[3]);
    return {episode: v(e), season: k ? v(k) : null, title: s.slice(0, k ? Math.min(k.index, e.index) : e.index)};
  }
  const AUDIO = {he_dub: 'he', ru_audio: 'ru', en: 'en'}, SUBS = {he_sub: 'he', ru_sub: 'ru'};

  // one file / link -> the item every report is made of. o: {name, caption, size, dur, kind, group, date, key, M, h}
  // kind: what the source itself says ('live' | 'radio' | 'movie' | 'series' | 'music' | 'other' | '')
  function item(o) {
    const M = o.M, name = str(o.name), p = Object.assign({}, M && M.parse ? M.parse(name, str(o.caption), '') : {});
    if (!Number.isInteger(p.episode)) { const e = epOf(name); if (e) Object.assign(p, {episode: e.episode, season: e.season == null ? p.season : e.season}, norm(e.title) ? {title: e.title} : {}); }
    const line = (name + ' ' + str(o.caption).split(/[\r\n]/)[0]).replace(/[._]/g, ' '), ep = Number.isInteger(p.episode);
    const h = o.h || 0;
    const x = {name, key: o.key || norm(name) + '|' + (o.size || 0), size: o.size || 0, dur: o.dur || 0, date: o.date || 0, q: p.quality || (h >= 1900 ? 2160 : h >= 800 ? 1080 : h >= 600 ? 720 : h >= 300 ? 480 : 0),
      audio: (p.langs || []).map((l) => AUDIO[l]).filter(Boolean), subs: (p.langs || []).map((l) => SUBS[l]).filter(Boolean),
      title: norm(p.title || name), bad: '', w: 1, src: o.src, url: o.url || ''};
    if (o.lang) x.audio = [o.lang];
    if (ep) x.ep = x.title + '|' + (p.season == null ? 1 : p.season) + '|' + p.episode;
    const work = ep || o.kind === 'movie' || o.kind === 'series' || p.year || RX.release.test(name) || x.dur >= 2400, cat = catOf(str(o.group).replace(/[._]/g, ' ')) || (work ? catOf2(line) : catOf(line));
    x.mk = o.kind === 'live' || o.kind === 'radio' ? o.kind : o.kind === 'series' || ep ? 'series' : o.kind === 'movie' ? 'movie' : 'other';      // its kind in My sources
    if (o.kind === 'live' || o.kind === 'radio' || o.kind === 'music' || o.kind === 'other') x.k = o.kind;
    else x.k = cat || (o.kind === 'series' || ep || p.season_pack ? 'series' : o.kind === 'movie' ? 'film' : '');
    if (!x.k) x.k = p.year || RX.release.test(name) || x.dur >= 2400 || x.size >= 400 * MB ? 'film' : 'other';
    // a file that cannot be what it says
    const file = x.size > 0 || x.dur > 0, ar = p.is_archive || /\.(rar|zip|7z|r\d\d|00\d)$/i.test(name);
    if (ar) { x.k = 'other'; x.bad = RX.pass.test(str(o.caption)) ? 'password' : 'archive'; }
    else if (o.notMedia) { x.k = 'other'; x.bad = 'notmedia'; }
    else if (file && (p.is_trailer || p.is_junk) && (x.dur ? x.dur < 900 : x.size < 200 * MB)) { x.k = 'other'; x.bad = 'sample'; }
    else if (file && (x.k === 'film' || x.k === 'series') && x.size) {
      const kbps = x.dur ? x.size * 8 / 1000 / x.dur : 0;
      if (x.k === 'film' && x.dur && x.dur < 600) x.k = 'other';                  // a clip, whatever its name says
      else if (x.size < (x.k === 'series' ? 15 : 40) * MB || (kbps && kbps < 60)) x.bad = 'fake';
    }
    if (/\.(exe|apk|bat|scr|msi|vbs)$/i.test(name)) x.danger = true;
    return x;
  }

  // ------------------------------------------------------------------ 2. counting
  function shuffle(a, rnd) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function uniq(items) { const s = new Set(); return items.filter((x) => (s.has(x.key) ? false : s.add(x.key))); }
  // the items to test: a random sample over every kind and category (srcstat.js pick), in random order. A link whose
  // answer is settled by its form (magnet, rtmp, debrid) is never asked
  function pickTests(items, n, rnd, by) {
    const R = rnd || Math.random, can = uniq(items).filter((x) => !x.bad && !(x.set = !!x.url && !/^series:/.test(x.url) && !!ST().grade({url: x.url, name: ''})));
    return shuffle(ST().pick(can.map((x) => ({kind: x[by || 'k'], group: x.group, x})), n, 1 + Math.floor(R() * 1e9)).map((v) => v.x), R);
  }
  // which part of a source of N files is different files. Exact when everything was read. From windows of neighbouring
  // posts (x.win): copies inside a window are seen as often as they are; a copy far away is met only when both windows
  // were read, so those pairs are scaled by (N/n)^2
  function distinctShare(items, N) {
    const n = items.length;
    if (!n) return 1;
    const all = new Map(), near = new Set();
    items.forEach((x) => { const k = x.win + '|' + x.key; if (near.has(k)) return; near.add(k); all.set(x.key, (all.get(x.key) || 0) + 1); });
    if (n >= N) return all.size / n;
    let pairs = 0;
    all.forEach((c) => { pairs += c * (c - 1) / 2; });
    const s = near.size / n, p = pairs * (N / n) * (N / n) / (N * s);
    return Math.min(all.size / n, s * (p <= 0.5 ? 1 - p : 1 / (1 + 2 * p)));
  }
  const isDone = (x) => x.t === 'ok' || x.t === 'dead';
  // good (different, usable) items -> the cell of srcstat.js; est: how many of them the whole source holds
  function cellOf(good, est) {
    const d = good.filter(isDone), ok = d.filter((x) => x.t === 'ok').length, no = good.filter((x) => x.t === 'unknown').length, set = good.filter((x) => x.set).length;
    const f = Math.max(Math.round(est == null ? good.length : est), good.length), c = ST().cell(f, ok, d.length - ok, 0), s2 = good.length ? Math.round(set * f / good.length) : 0;
    c.skip = s2 + (no ? Math.round((f - s2) * no / (d.length + no)) : 0);
    return c;
  }
  // items: x.t = 'ok' | 'dead' | 'unknown' once tested; x.w = how many items of the source this sampled one stands for.
  // o.atLeast: the source did not give its whole list (the numbers are "at least")
  function tally(items, o) {
    o = o || {};
    const N = Math.round(items.reduce((s, x) => s + x.w, 0)), sampled = items.some((x) => x.w > 1), share = distinctShare(items, N);
    const u = uniq(items), T = {}, done = u.filter(isDone), ok = done.filter((x) => x.t === 'ok').length;
    TYPES.forEach((k) => {
      const all = items.filter((x) => x.k === k);
      if (!all.length) return;
      const good = u.filter((x) => x.k === k && !x.bad), c = cellOf(good, sampled ? all.filter((x) => !x.bad).reduce((s, x) => s + x.w, 0) * share : null), e = ST().estimate(c);
      const r = {found: Math.round(all.reduce((s, x) => s + x.w, 0)), good: good.length ? c.found : 0, tested: c.tested, ok: c.works, avail: null};
      if (!good.length) r.avail = r.lo = r.hi = 0;
      else if (e) Object.assign(r, {avail: e.mid, lo: e.lo, hi: e.hi});              // too few tests of this type = no number, never another type's
      r.sure = !sampled && (!good.length || !!(e && e.exact));
      if (k === 'series' || k === 'film') r.titles = new Set(good.map((x) => x.title)).size;
      if (k === 'series') r.eps = new Set(good.map((x) => x.ep || x.key)).size;
      T[k] = r;
    });
    const bad = {dup: Math.round(N * (1 - share))};
    u.forEach((x) => { const b = x.t === 'dead' ? 'dead' : x.bad; if (b) bad[b] = (bad[b] || 0) + 1; });
    const cnt = (f) => { const c = {}; u.forEach((x) => [].concat(f(x)).forEach((v) => { if (v) c[v] = (c[v] || 0) + 1; })); return c; };
    const sz = u.filter((x) => x.size && !x.bad).map((x) => x.size).sort((a, b) => a - b);
    let newest = 0;
    items.forEach((x) => { if (x.date > newest) newest = x.date; });
    return {types: T, sampled, atLeast: !!o.atLeast, total: N, read: items.length, tested: done.length, ok, unknown: u.filter((x) => x.t === 'unknown').length, bad, badOf: u.length,
      quality: cnt((x) => (x.q && x.k !== 'live' && x.k !== 'radio' ? String(x.q) : '')), audio: cnt((x) => [...new Set(x.audio)]), subs: cnt((x) => [...new Set(x.subs)]),
      size: sz.length ? {min: sz[0], mid: sz[sz.length >> 1], max: sz[sz.length - 1]} : null, newest, danger: u.some((x) => x.danger)};
  }
  // the same items as the check My sources keeps (srcstat.js, mode 'list'): one number for a source on both screens
  function statOf(items, o) {
    const S = ST(), u = uniq(items).filter((x) => !x.bad), st = {v: 2, at: o.now * 1000, mode: 'list', err: '', partial: o.partial ? 'stop' : '', per: {}, uniq: {}};
    S.KINDS.forEach((k) => { const l = u.filter((x) => x.mk === k); if (!l.length) return; const c = cellOf(l); st.per[k] = [c.found, c.works, c.broken, 0].concat(c.skip || []); if (k === 'movie' || k === 'series') st.uniq[k] = new Set(l.map((x) => S.titleKey(x.name))).size; });
    const v = u.filter((x) => x.mk !== 'radio'), q = v.map((x) => x.q || (/\bfhd\b/i.test(x.name) ? 1080 : /\bhd\b/i.test(x.name) ? 720 : /\bsd\b/i.test(x.name) ? 480 : 0)).filter(Boolean);
    if (q.length >= 3 && q.length * 2 >= v.length) st.q = {hd: q.filter((h) => h >= 720).length, uhd: q.filter((h) => h >= 2160).length, of: q.length, sd: 1};
    const ms = u.filter((x) => x.t === 'ok' && x.ms != null).map((x) => x.ms).sort((a, b) => a - b);
    if (ms.length) st.ms = ms[ms.length >> 1];
    if (o.newest) st.fresh = Math.max(0, Math.round((o.now - o.newest) / DAY));
    if (o.atLeast) st.more = true;
    return rate(st);
  }
  function rate(st) { const s = ST().score(st); st.score = s.score; st.conf = s.conf; if (s.cap) st.cap = s.cap; return st; }
  // items of the last 30 days, per week (only for a list whose newest part was read without holes)
  const perWeek = (dates, now) => Math.round(dates.filter((d) => d > now - 30 * DAY).length / 30 * 7 * 10) / 10;
  const steps = (v, l) => l.reduce((r, s) => (v >= s[0] ? s[1] : r), 0);

  // ------------------------------------------------------------------ 3. the mark and the advice
  // a part nothing is known about is left out (null) and the rest is scaled to 100; that lowers the confidence
  function judge(R, now) {
    const T = R.types || {}, ks = Object.keys(T), avail = ks.reduce((s, k) => s + (T[k].avail || 0), 0), anyAvail = ks.some((k) => T[k].avail != null);
    const q = R.quality || {}, qs = Object.keys(q), qn = qs.reduce((s, k) => s + q[k], 0), age = R.newest ? (now - R.newest) / DAY : null, bad = R.bad || {};
    const junk = R.badOf ? ['sample', 'fake', 'password', 'archive', 'notmedia'].reduce((s, k) => s + (bad[k] || 0), 0) / R.badOf : 0;
    const has = (k) => (R.signs || []).indexOf(k) >= 0, JUNK = ['sample', 'fake', 'password', 'archive', 'notmedia'].reduce((s, k) => s + (bad[k] || 0), 0);
    // every type weighs what it holds; a large part without enough tests = low confidence
    const T2 = ks.map((k) => T[k]).filter((x) => x.tested), wOf = T2.reduce((s, x) => s + x.good, 0), wN = T2.reduce((s, x) => s + x.good * x.ok / x.tested, 0);
    const goodN = ks.reduce((s, k) => s + (T[k].good || 0), 0), blind = ks.reduce((s, k) => s + (T[k].avail == null ? T[k].good || 0 : 0), 0);
    const P = {
      works: [35, wOf ? 35 * wN / wOf : R.tested ? 35 * R.ok / R.tested : null],
      amount: [20, R.single || !anyAvail ? null : steps(avail, [[1, 3], [10, 7], [50, 11], [200, 15], [1000, 18], [3000, 20]])],
      quality: [10, qn >= 3 ? 10 * qs.filter((k) => +k >= 720).reduce((s, k) => s + q[k], 0) / qn : null],
      fresh: [10, age == null ? null : age < 8 ? 10 : age < 31 ? 8 : age < 180 ? 5 : age < 365 ? 2 : 0],
      clean: [15, R.badOf || R.spam ? Math.max(0, 15 - 15 * junk - (R.total ? 5 * (bad.dup || 0) / R.total : 0) - (R.spam ? R.spam.pct / 4 : 0)) : null],
      users: [20, !R.prof ? null : R.prof.users ? steps(R.prof.users, [[1, 4], [100, 8], [1000, 12], [10000, 16], [100000, 20]]) : R.prof.mentions ? steps(R.prof.mentions, [[1, 3], [5, 7], [20, 11], [40, 14]]) : null],
      info: [15, !R.prof ? null : (R.prof.desc ? 6 : 0) + (R.prof.cmds >= 2 ? 5 : R.prof.cmds ? 2 : 0) + (R.prof.inline ? 4 : 0)],
      trust: [10, has('scam') || has('fake') ? 0 : R.lic === 'official' ? 10 : R.lic === 'reup' ? 3 : null],
    };
    if (R.stat) {                                                                     // a kind My sources checks too: its score, its parts
      R.parts = ST().score(R.stat).parts.map((x) => ({k: x.k === 'size' ? 'amount' : x.k, max: Math.round(x.w * 100), got: x.v == null ? null : Math.round(x.v * x.w * 100)}));
      R.score = R.stat.score; R.cap = R.stat.cap || '';
      R.conf = R.stat.conf === 'low' && !(R.single && R.tested) ? 'low' : 'ok';
    } else {
      R.parts = Object.keys(P).filter((k) => R.prof || (k !== 'users' && k !== 'info')).map((k) => ({k, max: P[k][0], got: P[k][1] == null ? null : Math.round(P[k][1])}));
      const known = R.parts.filter((x) => x.got != null), max = known.reduce((s, x) => s + x.max, 0);
      R.score = max >= (R.prof || R.login ? 25 : 45) ? Math.round(100 * known.reduce((s, x) => s + x.got, 0) / max) : null;
      if ((R.prof || R.login) && R.score != null && !R.tested) R.score = Math.min(R.score, 60);                 // a profile alone never proves that anything plays   // too little known = no mark
      R.conf = R.score == null || R.partial || (max < 70 && !R.single) || (R.tested < 10 && R.tested < R.badOf - JUNK) || blind > goodN * 0.3 ? 'low' : 'ok';
    }
    const no = R.stop ? 'abuse' : has('scam') || has('fake') ? 'scam' : has('restricted') ? 'restricted' : has('system') ? 'system' : R.tested >= 3 && !R.ok ? 'dead' : R.single && R.tested && !R.ok ? 'dead'
      : (ks.length && ks.every((k) => T[k].avail === 0)) || (R.empty && !R.partial) || (R.stat && R.stat.mode === 'addon' && R.score === 0) ? 'nothing' : R.score != null && R.conf === 'ok' && R.score < 50 ? 'low' : '';
    const warn = R.lic === 'reup' ? 'reup' : has('scamtext') ? 'scamtext' : has('danger') ? 'danger' : has('adult') ? 'adult' : (R.needs || []).length ? 'needs' : R.conf === 'low' ? 'conf' : R.score < 70 ? 'mid' : '';
    R.verdict = no ? 'no' : warn ? 'warn' : 'add';
    R.because = no || warn || 'good';
    if (R.stop) { R.score = 0; R.conf = 'ok'; }
    return R;
  }

  // ------------------------------------------------------------------ 4. files: gz, zip, torrent
  const fail = (code, x) => Object.assign(new Error(code), {sc: code}, x || {});
  function inflate(F, cls, bytes, max, ratio) {
    const out = [];
    let n = 0;
    const z = new F[cls]((c) => { n += c.length; if (n > max || (n > 8 * MB && n > bytes.length * ratio)) throw fail('bomb'); out.push(c.slice()); });
    for (let i = 0; i < bytes.length; i += 16384) z.push(bytes.subarray(i, i + 16384), i + 16384 >= bytes.length);
    const r = new Uint8Array(n);
    let at = 0;
    out.forEach((c) => { r.set(c, at); at += c.length; });
    return r;
  }
  // zip -> the list files in it. The sizes written in the zip are not trusted: what really comes out is counted
  const LISTFILE = /\.(m3u8?|txt|json|xml|xmltv|torrent)$/i;
  function unzip(F, b) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let e = -1;
    for (let i = b.length - 22; i >= 0 && i > b.length - 65558; i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw fail('badzip');
    const count = dv.getUint16(e + 10, true), out = [], skipped = {n: 0, locked: 0};
    let p = dv.getUint32(e + 16, true), left = LIM.out;
    if (count === 0xffff || p === 0xffffffff) throw fail('badzip');
    for (let i = 0; i < count; i++) {
      if (p + 46 > b.length || dv.getUint32(p, true) !== 0x02014b50) throw fail('badzip');
      const flag = dv.getUint16(p + 8, true), how = dv.getUint16(p + 10, true), cs = dv.getUint32(p + 20, true), us = dv.getUint32(p + 24, true);
      const nl = dv.getUint16(p + 28, true), at = dv.getUint32(p + 42, true), name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
      if (/\/$/.test(name)) continue;
      if (flag & 1) { skipped.locked++; continue; }
      if (!LISTFILE.test(name) || (how !== 0 && how !== 8) || out.length >= LIM.zipFiles) { skipped.n++; continue; }
      if (us > left || (us > 8 * MB && us > cs * LIM.ratio)) throw fail('bomb');
      if (at + 30 > b.length) throw fail('badzip');
      const s = at + 30 + dv.getUint16(at + 26, true) + dv.getUint16(at + 28, true);
      if (s + cs > b.length) throw fail('badzip');
      const raw = b.subarray(s, s + cs), data = how ? inflate(F, 'Inflate', raw, left, LIM.ratio) : raw.slice();
      left -= data.length;
      if (left < 0) throw fail('bomb');
      out.push({name: name.split('/').pop(), bytes: data});
    }
    return {files: out, skipped};
  }
  // .torrent -> {name, files: [{name, size}], raw: the info part (its SHA-1 is the hash), trackers}
  function torrent(b) {
    let i = 0, span = null, deep = 0, nodes = 0;
    const td = new TextDecoder(), bad = () => fail('badtorrent');
    const read = (top) => {
      const c = b[i];
      if (c === undefined || ++deep > 60 || ++nodes > LIM.nodes) throw bad();
      let v;
      if (c === 105) { const e = b.indexOf(101, i); if (e < 0) throw bad(); v = Number(td.decode(b.subarray(i + 1, e))); i = e + 1; }
      else if (c === 108) { i++; v = []; while (b[i] !== 101) v.push(read()); i++; }
      else if (c === 100) {
        i++; v = new Map();
        while (b[i] !== 101) { const k = td.decode(read()), s = i, x = read(); v.set(k, x); if (top && k === 'info') span = b.slice(s, i); }
        i++;
      } else if (c >= 48 && c <= 57) {
        const e = b.indexOf(58, i), n = e < 0 ? NaN : Number(td.decode(b.subarray(i, Math.min(e, i + 12))));
        if (!(n >= 0) || e + 1 + n > b.length) throw bad();
        v = b.subarray(e + 1, e + 1 + n); i = e + 1 + n;
      } else throw bad();
      deep--;
      return v;
    };
    let d;
    try { d = read(true); } catch (e) { throw bad(); }
    const inf = d instanceof Map ? d.get('info') : null;
    if (!(inf instanceof Map) || !span) throw bad();
    const s = (v) => (v instanceof Uint8Array ? td.decode(v) : ''), name = s(inf.get('name')), fs = inf.get('files'), tr = [];
    if (d.get('announce')) tr.push(s(d.get('announce')));
    (Array.isArray(d.get('announce-list')) ? d.get('announce-list') : []).forEach((l) => [].concat(l).forEach((t) => tr.push(s(t))));
    return {name, raw: span, trackers: [...new Set(tr)].filter((t) => /^(udp|https?|wss?):\/\//.test(t)).slice(0, 12),
      files: Array.isArray(fs) ? fs.slice(0, 5000).filter((f) => f instanceof Map).map((f) => ({name: [].concat(f.get('path') || []).map(s).join('/'), size: num(f.get('length'))})) : [{name, size: num(inf.get('length'))}]};
  }

  // ------------------------------------------------------------------ 5. addresses
  // an address inside the home network / this device: asked directly or not at all, never through the helper
  function isLocal(url) {
    let h = '';
    try { h = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, ''); } catch (e) { return true; }
    if (h.indexOf(':') >= 0) return /^(::|f[cd]|fe[89ab])/.test(h);
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|22[4-9]|23\d|24\d|25\d)\./.test(h);
    return h.indexOf('.') < 0 || /\.(local|lan|localhost|internal|home|corp|arpa)$/.test(h);
  }
  // what the screen and the kept reports show of an address: no key, no user name, no password
  const mask = (MS, u) => MS.maskSecrets(str(u).replace(/(\/(?:live|movie|series|timeshift)\/)[^/]+\/[^/]+\//i, '$1••••/••••/'));
  // text -> {t, ...}: what the checker does with it. MS = TNMySrc, ytLink = yt.parseLink
  function detect(raw, MS, ytLink) {
    const s = str(raw).trim();
    let m;
    if (!s) return {t: ''};
    if (/^magnet:\?/i.test(s)) return {t: 'magnet', url: s.split(/\s/)[0]};
    if (/[\n\r]/.test(s) || /^#EXTM3U|^<\?xml|^<tv[\s>]|^[[{]/i.test(s)) return {t: 'text', text: s};
    if ((m = /^tg:\/\/resolve\?(\S+)/i.exec(s))) { const q = new URLSearchParams(m[1]); if (/^[A-Za-z]\w{2,31}$/.test(q.get('domain') || '')) return {t: 'tg', name: q.get('domain'), start: q.get('start') || ''}; }
    if ((m = /^tg:\/\/join\?invite=([\w-]+)/i.exec(s))) return {t: 'tg', invite: m[1]};
    if ((m = /^@([A-Za-z]\w{2,31})$/.exec(s))) return {t: 'tg', name: m[1]};
    if ((m = /^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.(?:me|dog)\/(.+)$/i.exec(s))) {
      const r = m[1].split('#')[0], q = new URLSearchParams(r.split('?')[1] || ''), g = r.split('?')[0].replace(/^s\//, '').split('/').filter(Boolean), a = g[0] || '';
      if (/^\+[\w-]+$/.test(a)) return {t: 'tg', invite: a.slice(1)};
      if (a === 'joinchat' && /^[\w-]+$/.test(g[1] || '')) return {t: 'tg', invite: g[1]};
      if (a === 'c' && /^\d+$/.test(g[1] || '')) return {t: 'tg', id: '-100' + g[1]};
      if (a === 'addlist') return {t: 'bad', why: 'addlist'};
      if (/^(share|addstickers|addemoji|proxy|socks|login|setlanguage|addtheme|invoice|confirmphone|giftcode|contact)$/i.test(a)) return {t: 'bad', why: 'type'};
      return /^[A-Za-z]\w{2,31}$/.test(a) ? {t: 'tg', name: a, start: /^[\w-]{0,64}$/.test(q.get('start') || '') ? q.get('start') || '' : ''} : {t: 'bad', why: 'type'};
    }
    const web = /^https?:\/\//i.test(s) ? s : !/\s/.test(s) && /^stremio:\/\//i.test(s) ? s : !/\s/.test(s) && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}([/:?].*|)$/i.test(s) ? 'https://' + s : '';
    const y = /^https?:\/\/([\w-]+\.)*(youtube\.com|youtu\.be)\//i.test(web) && ytLink ? ytLink(web) : null;
    if (y && (y.ch || y.handle || y.list || y.v)) return Object.assign({t: 'yt', url: web}, y);
    if ((m = /dailymotion\.com\/playlist\/(\w+)/i.exec(web))) return {t: 'dm', list: m[1], url: web};
    if ((m = /(?:dailymotion\.com\/(?:embed\/)?video|dai\.ly)\/([a-zA-Z0-9]{5,12})/i.exec(web))) return {t: 'dm', v: m[1], url: web};
    if ((m = /^https?:\/\/(?:www\.)?dailymotion\.com\/(?:user\/)?([\w.-]{2,60})\/?(?:\?|$)/i.exec(web))) return {t: 'dm', user: m[1], url: web};
    if ((m = /^https?:\/\/(?:www\.)?archive\.org\/(?:details|embed)\/(@?[A-Za-z0-9._-]{2,120})/i.exec(web))) return m[1][0] === '@' ? {t: 'bad', why: 'iauser'} : {t: 'ia', id: m[1], url: web};
    if (web) {
      if (/\.torrent(\?|$)/i.test(web)) return {t: 'fetch', url: web};
      const d = MS.detectInput(web);
      if (d.needs === 'token') return {t: 'bad', why: 'server'};
      if (d.type === 'xtream') return {t: 'xtream', url: d.url, user: d.user, pass: d.pass};
      if (d.type === 'stremio') return {t: 'stremio', url: d.url};
      if (d.type === 'radio') return {t: 'direct', url: web, radio: true};
      return d.type === 'direct' && !/\.m3u8/i.test(web) ? {t: 'direct', url: web} : {t: 'fetch', url: web, hint: d.type};
    }
    return {t: 'name', q: s.replace(/^@/, '')};
  }
  // first bytes of a file -> 'ok' a media file, 'dead' empty or something else
  function sniff(b) {
    if (!b || b.length < 12) return 'dead';
    const s = String.fromCharCode.apply(null, b.subarray(0, 16)), h = b[0] << 16 | b[1] << 8 | b[2];
    return h === 0x1a45df || /^(ftyp|moov|mdat|free|skip|wide|styp)/.test(s.slice(4)) || /^(RIFF|FLV|OggS|ID3|fLaC|#EXTM3U)/.test(s) || b[0] === 0x47 || h === 1 || h === 0x3026b2 || (b[0] === 255 && (b[1] & 224) === 224) ? 'ok' : 'dead';
  }
  // Telegram's answer -> what it means for the viewer
  function tgErr(e) {
    const raw = str(e && (e.errorMessage || e.message) || e), t = raw.toUpperCase();
    if (e && e.sc) return {code: e.sc, seconds: e.seconds || 0, raw};
    if (/PEER_FLOOD|FROZEN|USER_DEACTIVATED/.test(t)) return {code: 'danger', raw};
    if (/AUTH_KEY|SESSION_REVOKED|SESSION_EXPIRED/.test(t)) return {code: 'login', raw};      // signed out is no limit of the account
    if (/FLOOD|SLOWMODE|A WAIT OF/.test(t) || (e && e.code === 'FLOOD')) return {code: 'flood', seconds: Number(e && e.seconds) || Number((/(\d+)/.exec(raw) || [])[1]) || 60, raw};
    if (/INVITE_REQUEST_SENT/.test(t)) return {code: 'pending', raw};
    if (/USER_ALREADY_PARTICIPANT/.test(t)) return {code: 'already', raw};
    if (/CHANNELS_TOO_MUCH/.test(t)) return {code: 'toomany', raw};
    if (/INVITE_HASH|USERNAME|CHANNEL_PRIVATE|CHANNEL_INVALID|NO USER HAS|CANNOT FIND|COULD NOT FIND|TG_NO_CHAT|PEER_ID_INVALID/.test(t)) return {code: 'gone', raw};
    if (/TG_NO_LOGIN|TG_LOGIN/.test(t)) return {code: 'login', raw};
    return {code: 'rpc', raw};
  }


  // ------------------------------------------------------------------ the public t.me page (no account, nothing is sent to anyone)
  // t.me/<name> -> {title, about, extra, members, verified, kind: bot|channel|group|user|'', counters: {subscribers, photos, videos, files, links, audio}, msgs}; t.me/s/<name> adds the last ~20 posts
  const ent = (v) => str(v).replace(/&nbsp;|&#160;/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
  const plain = (h) => ent(str(h).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').trim();
  // "8 970 804", "8.97M", "1,2K", "12 members, 3 online" -> a number (the first one)
  function cnum(v) {
    const s = str(v).replace(/\u00a0/g, ' ').trim();
    let m = /^([\d.,]+)\s*([KMB])\b/i.exec(s);
    if (m) return Math.round(parseFloat(m[1].replace(',', '.')) * ({k: 1e3, m: 1e6, b: 1e9}[m[2].toLowerCase()]));
    m = /^\d[\d ,]*/.exec(s);
    return m ? parseInt(m[0].replace(/\D/g, ''), 10) || 0 : 0;
  }
  const clock = (v) => str(v).split(':').reduce((a, b) => a * 60 + (parseInt(b, 10) || 0), 0);
  const bytesOf = (v) => { const m = /([\d.,]+)\s*(KB|MB|GB|TB|B)\b/i.exec(str(v)); return m ? Math.round(parseFloat(m[1].replace(',', '.')) * {b: 1, kb: 1024, mb: 1048576, gb: 1073741824, tb: 1099511627776}[m[2].toLowerCase()]) : 0; };
  function pubParse(html) {
    const h = str(html), all = (cls) => { const r = new RegExp('<div class="' + cls + '[ "][^>]*>([\\s\\S]*?)</div>', 'g'), o = []; let q; while ((q = r.exec(h))) o.push(q[1]); return o; }, g = (cls) => all(cls)[0] || '';
    const tr = g('tgme_page_title') || g('tgme_channel_info_header_title'), extras = all('tgme_page_extra').map(plain).filter(Boolean), extra = extras.join(' · '), ex = (rx) => extras.find((v) => rx.test(v)) || '', act = plain((/tgme_action_button_new[^>]*>([^<]*)</.exec(h) || [])[1]);
    const out = {title: plain(tr.replace(/<i class="verified-icon">[^<]*<\/i>/g, '')), about: plain(g('tgme_page_description') || g('tgme_channel_info_description')), extra, verified: /verified-icon/.test(tr), action: act, counters: {}, msgs: [], members: 0, kind: ''};
    const cr = /<span class="counter_value">([^<]*)<\/span>\s*<span class="counter_type">([^<]*)<\/span>/g;
    let m;
    while ((m = cr.exec(h))) out.counters[plain(m[2]).toLowerCase().replace(/s$/, '')] = cnum(plain(m[1]));
    if (out.counters.subscriber) { out.counters.subscribers = out.counters.subscriber; delete out.counters.subscriber; }
    if (out.counters.member) { out.counters.members = out.counters.member; delete out.counters.member; }
    out.members = out.counters.subscribers || out.counters.members || cnum(ex(/\b(subscribers?|members?)\b/i));
    out.users = cnum(ex(/\bmonthly users?\b/i));
    out.kind = !out.title ? '' : /start bot/i.test(act) ? 'bot' : /send message/i.test(act) ? 'user' : /join group|\bmembers?\b/i.test(act + ' ' + extra) && !/subscribers?/i.test(extra) ? 'group' : /view in telegram|join channel|subscribers?/i.test(act + ' ' + extra) ? 'channel' : '';
    h.split('tgme_widget_message_wrap').slice(1).forEach((c) => {
      const id = /data-post="[^"/]+\/(\d+)"/.exec(c), tx = /tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(c), dt = [...c.matchAll(/<time[^>]*datetime="([^"]+)"/g)].pop();
      const dc = /tgme_widget_message_document_title[^>]*>([\s\S]*?)<\/div>/.exec(c), de = /tgme_widget_message_document_extra[^>]*>([\s\S]*?)<\/div>/.exec(c), du = /message_video_duration[^>]*>([^<]*)</.exec(c);
      out.msgs.push({id: id ? +id[1] : 0, text: tx ? plain(tx[1]) : '', date: dt ? Math.floor(Date.parse(dt[1]) / 1000) || 0 : 0, video: /tgme_widget_message_video|message_video_player|roundvideo/.test(c), dur: du ? clock(plain(du[1])) : 0, doc: dc ? plain(dc[1]) : '', size: de ? bytesOf(plain(de[1])) : 0});
    });
    return out;
  }

  const pure = {pubParse, cnum, TYPES, LIM, RX, abusive, item, uniq, pickTests, distinctShare, tally, statOf, rate, judge, perWeek, inflate, unzip, torrent, isLocal, mask, detect, sniff, tgErr, fail, norm, RXLIST: LISTFILE};
  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  root.TNSrcCheck = pure;
})(typeof self !== 'undefined' ? self : globalThis);

// ====================================================================== the checks and "Add" (every outside thing comes in
// through d, so the tests run it with a fake Telegram client and a fake network)
(function (root) {
  const P = root.TNSrcCheck, {LIM, RX, fail, item, tgErr, norm} = P;
  const str = (v) => (v == null ? '' : String(v)), num = (v) => Number(str(v)) || 0, MB = 1048576;
  const ST = () => root.TNSrcStat || require('./srcstat.js'), SCAN = () => root.TNSrcScan || require('./srcscan.js');
  const FOREVER = 2147483647, RETRY_OK = 3;
  // d: {tg() -> {c, Api, S, line}, MS, M(), fflate(), ytLink, yt(), ytCheck(ids), p2p(magnet), relay(url, signal) | null, restream(url),
  //     fetch, https, dmOk(), ms() (a clock in ms), sleep(ms), now() s, rnd(), get(k, d), put(k, v), mysrc(), read(A, R), save(A, R), unsave(A, R)}
  function make(d) {
    const MS = d.MS;
    const now = () => d.now();
    const kindOf = (e) => (!e ? '' : e.bot ? 'bot' : e.broadcast ? 'channel' : e.title !== undefined ? 'group' : 'user');
    const titleOf = (e) => e.title || [e.firstName, e.lastName].filter(Boolean).join(' ') || e.username || '';
    const nameOf = (e) => e.username || ((e.usernames || [])[0] || {}).username || '';

    // ---------------------------------------------------------------- one check
    // run(input, {signal, onStage(key, a, b)}) -> {choices: [{label, sub, input}]} | report. input: text | {file: {name, bytes}}
    async function run(input, o) {
      o = o || {};
      const x = {signal: o.signal, say: o.onStage || (() => {}), R: {at: now(), signs: [], needs: [], notes: [], lic: 'unknown', licWhy: 'none'}, items: [], tallyOpt: {}, live: {}};
      const stop = () => { if (x.signal && x.signal.aborted) throw fail('cancel'); };
      x.stop = stop;
      x.nap = async (ms) => { for (let t = ms; t > 0; t -= 1000) { stop(); await d.sleep(Math.min(1000, t)); } stop(); };
      const R = x.R;
      let out = null, err = null;
      try {
        x.say('detect');
        if (input && input.file) { R.input = str(input.file.name); x.name = input.file.name; out = await content(input.file.bytes, x, ''); }
        else if (input && input.tg) { R.input = nameOf(input.tg) ? '@' + nameOf(input.tg) : titleOf(input.tg); out = await tgEnt(await d.tg(), input.tg, x, {}); }
        else {
          const D = P.detect(input, MS, d.ytLink);
          R.input = D.t === 'text' ? '' : P.mask(MS, str(input).trim()).slice(0, 200);
          if (!D.t) throw fail('type');
          if (D.t === 'bad') throw fail(D.why);
          out = await ({tg: tgIn, name: tgName, text: (D2) => content(new TextEncoder().encode(D2.text), x, ''), fetch: web, direct, xtream, stremio, yt, dm, ia, magnet}[D.t])(D, x);
        }
        if (out && out.choices) return out;
      } catch (e) {
        err = e && e.sc ? e : Object.assign(fail('rpc'), {raw: str(e && (e.errorMessage || e.message) || e)});
        const t = tgErr(e);
        if (!(e && e.sc)) { err.sc = t.code === 'rpc' ? (x.tg ? 'rpc' : 'net') : t.code; err.seconds = t.seconds; }
        if (err.sc === 'stop') { R.stop = true; x.items = []; }
        else if (!R.title || (!x.items.length && !R.kind)) throw err;                         // nothing to show at all
        else { R.partial = true; R.err = err.sc; R.errSec = err.seconds || 0; }
      }
      return finish(x);
    }
    function finish(x) {
      const R = x.R, its = x.items;
      if (!R.stop && its.some((i) => P.abusive(i.name))) { R.stop = true; }
      if (R.stop) { x.live = {}; if (!R.kind) R.kind = x.tg ? 'tg' : 'file'; if (R.kind === 'tg' && !R.sub) R.sub = 'channel'; R.title = R.title || R.input; Object.assign(R, {types: {}, total: 0, tested: 0, ok: 0, badOf: 0, notes: [], about: ''}); }
      else {
        Object.assign(R, P.tally(its, x.tallyOpt), R.testedFix || {});
        delete R.testedFix;
        if (x.newest > (R.newest || 0)) R.newest = x.newest;
        const A = x.live.add;
        if (x.list && its.length) R.stat = P.statOf(its, {now: now(), newest: R.newest, atLeast: x.tallyOpt.atLeast, partial: R.partial});
        if (R.stat && A) A.check = R.stat;
        if (R.stat && A && A.det && A.det.type === 'm3u') {                           // as My sources keeps it: broken links and stations only
          const b = new Set(its.filter((i) => i.t === 'dead' && !MS.hasSecrets(i.url)).map((i) => i.url));
          A.check = Object.assign({}, R.stat, {bad: [...b].slice(0, 500)});
          A.index = its.filter((i) => i.mk === 'radio' || b.has(i.url)).map((i) => Object.assign({n: i.name, u: i.url, k: i.mk}, b.has(i.url) ? {b: 1} : {}));
        }
        if (R.danger) R.signs.push('danger');
        if (its.filter((i) => RX.adult.test(i.name + ' ' + (i.group || ''))).length > its.length * 0.08) R.signs.push('adult');
        const named = its.filter((i) => i.size > 100 * MB), rel = named.filter((i) => RX.release.test(i.name)).length;
        if (R.lic === 'unknown' && rel >= 3 && rel >= named.length * 0.3) { R.lic = 'reup'; R.licWhy = 'release'; R.licN = [rel, named.length]; }
        R.empty = !its.length && !R.preview && !R.guide;
      }
      R.signs = [...new Set(R.signs)]; R.needs = [...new Set(R.needs)]; R.notes = [...new Set(R.notes)];
      P.judge(R, now());
      its.forEach((i) => { i.src = null; });
      R.id = 'r' + now().toString(36) + Math.floor(d.rnd() * 1e6).toString(36);
      x.live.R = R;
      return Object.assign(x.live, {R});
    }
    const guard = (x, text) => { if (P.abusive(text)) throw fail('stop'); };
    async function pool(list, n, fn, x) { let i = 0; await Promise.all(Array.from({length: Math.min(n, list.length)}, async () => { while (i < list.length) { x.stop(); const k = i++; await fn(list[k]); } })); }
    async function test(x, n, conc, fn) {
      const list = P.pickTests(x.items, n, d.rnd, x.list ? 'mk' : 'k');
      let k = 0;
      x.say('test', 0, list.length);
      await pool(list, conc, async (i) => { const t0 = d.ms(); i.t = await fn(i); if (x.list) i.ms = d.ms() - t0; x.say('test', ++k, list.length); }, x);
    }

    // ---------------------------------------------------------------- Telegram, reading only
    async function call(T, x, fn) {
      for (let i = 0; ; i++) {
        x.stop();
        try { return await (T.line ? T.line(fn, {cls: 'search'}) : fn()); } catch (e) {
          const t = tgErr(e);
          if (t.code !== 'flood') throw e;
          if (t.seconds > LIM.waitS || i >= RETRY_OK) throw fail('flood', {seconds: t.seconds});
          x.say('wait', t.seconds);
          await x.nap(t.seconds * 1000 + 500);
        }
      }
    }
    // a typed name is never an address: the matches are shown and the viewer chooses
    async function tgName(D, x) {
      x.tg = true;
      let T;
      try { T = await d.tg(); } catch (e) {
        if (tgErr(e).code !== 'login') throw e;
        if (/^[A-Za-z]\w{2,31}$/.test(D.q)) { try { return await tgPub({name: D.q}, x); } catch (e2) { if (!e2 || e2.sc !== 'gone') throw e2; } }
        throw fail('login', {byName: true});
      }
      const q = norm(D.q), seen = new Set(), out = [];
      const add = (e, mine) => {
        const id = T.S.entityId(e), k = kindOf(e);
        if (!id || k === 'user' || !k || e.deleted || seen.has(id)) return;
        seen.add(id);
        out.push({label: titleOf(e), kind: k, mine, sub: [nameOf(e) ? '@' + nameOf(e) : '', e.participantsCount || ''].filter(Boolean), verified: !!e.verified, scam: !!(e.scam || e.fake), input: {tg: e}});
      };
      const ds = await call(T, x, () => T.S.allDialogs(T.c));
      ds.forEach((g) => { if (g.entity && norm(titleOf(g.entity) + ' ' + nameOf(g.entity)).includes(q)) add(g.entity, true); });
      const r = await call(T, x, () => T.c.invoke(new T.Api.contacts.Search({q: D.q, limit: 20})));
      (r.chats || []).concat(r.users || []).forEach((e) => add(e, ds.some((g) => g.entity && T.S.entityId(g.entity) === T.S.entityId(e))));
      if (!out.length) throw fail('nomatch');
      return {choices: out.slice(0, 40)};
    }
    async function tgIn(D, x) {
      x.tg = true;
      let T;
      try { T = await d.tg(); } catch (e) { if (D.name && tgErr(e).code === 'login') return tgPub(D, x); throw e; }
      const R = x.R;
      if (D.invite) {
        const r = await call(T, x, () => T.c.invoke(new T.Api.messages.CheckChatInvite({hash: D.invite})));
        if (r.chat) return tgEnt(T, r.chat, x, {invite: D.invite, peek: r.className === 'ChatInvitePeek'});
        guard(x, r.title + ' ' + str(r.about));
        Object.assign(R, {kind: 'tg', sub: r.broadcast ? 'channel' : 'group', title: r.title, about: str(r.about).slice(0, 400), members: r.participantsCount || 0, verified: !!r.verified, preview: 'invite', ref: {invite: D.invite}});
        ['scam', 'fake'].forEach((k) => { if (r[k]) R.signs.push(k); });
        if (r.requestNeeded) R.needs.push('approval');
        if (r.subscriptionPricing) R.needs.push('pay');
        if (r.verified) { R.lic = 'official'; R.licWhy = 'verified'; }
        textSigns(R, r.about, [], true);
        R.notes.push('invite');
        return null;
      }
      const e = D.id ? await call(T, x, () => T.S.resolve(D.id)) : await call(T, x, () => T.c.getEntity(D.name));
      return tgEnt(T, e, x, {start: D.start});
    }
    // the public t.me page (and, for a channel, its preview of the last posts). null = nothing public, x.pubFail = why it could not be read
    async function pubRead(name, x) {
      if (!/^[A-Za-z]\w{2,31}$/.test(name)) return null;
      const get = async (u) => P.pubParse(new TextDecoder().decode(await bytes(u, x, {ms: 15000})));
      let p = null;
      try { p = await get('https://t.me/' + name); } catch (e) { if (e && e.sc === 'cancel') throw e; x.pubFail = (e && e.sc) || 'net'; return null; }
      if (!p.title) return null;
      if (p.kind === 'channel' || p.kind === 'group') {
        try { const q = await get('https://t.me/s/' + name); p.msgs = q.msgs; Object.assign(p.counters, q.counters); } catch (e) { if (e && e.sc === 'cancel') throw e; }
      }
      return p;
    }
    // what a public page says, in the report's words. Items come only from the visible posts, weighted by Telegram's own counters
    function pubFill(x, p, name) {
      const R = x.R, own = name.toLowerCase(), ms = p.msgs || [];
      if (!R.title) R.title = p.title;
      if (!R.about) R.about = p.about.slice(0, 400);
      if (!R.members) R.members = p.members || 0;
      if (p.verified) { R.verified = true; R.lic = 'official'; R.licWhy = 'verified'; }
      guard(x, p.title + ' ' + p.about);
      ms.forEach((m) => guard(x, m.text + ' ' + m.doc));
      const c = p.counters || {}, files = [];
      if (c.video || c.file || c.audio) R.counters = {video: c.video || 0, file: c.file || 0, music: c.audio || 0, link: c.link || 0};
      ms.forEach((m) => {
        if (!m.video && !m.doc) return;
        const name2 = m.doc || m.text.split('\n')[0].slice(0, 120);
        files.push(item({M: d.M(), name: name2, caption: m.text, size: m.size, dur: m.dur, date: m.date, key: m.id ? 'p' + m.id : '', notMedia: !!m.doc && !/\.(mkv|mp4|avi|m4v|webm|ts|m2ts|mov|wmv|mpg|mpeg|flv|mp3|flac|m4a|ogg)$/i.test(m.doc)}));
      });
      const all = (c.video || 0) + (c.file || 0) + (c.audio || 0), w = files.length && all > files.length ? all / files.length : 1;
      files.forEach((i) => { i.w = w; x.items.push(i); });
      const dates = ms.map((m) => m.date).filter(Boolean);
      if (dates.length) { x.newest = Math.max.apply(null, dates); if (dates.length > 1) R.perWeek = Math.round(dates.length / Math.max(1, (now() - Math.min.apply(null, dates)) / 604800) * 10) / 10; }
      const mid = ms.reduce((v, m) => Math.max(v, m.id), 0);
      if (mid) R.posts = mid;
      if (ms.length) {
        const ads = ms.filter((m) => !m.video && !m.doc && (RX.ad.test(m.text) || outside({message: m.text}, own) >= 2)).length;
        R.spam = {pct: Math.round(100 * ads / ms.length), n: ads, of: ms.length};
      }
      textSigns(R, p.about, ms.map((m) => m.text).filter(Boolean), p.kind === 'bot');
      x.tallyOpt.atLeast = false;
      R.notes.push(p.kind === 'bot' || !ms.length ? 'pubbot' : 'pub');
    }
    // no Telegram login: only what t.me shows to anyone. Nothing is joined, started or sent
    async function tgPub(D, x) {
      const R = x.R;
      x.say('about');
      const p = await pubRead(D.name, x);
      if (!p) throw fail(x.pubFail ? 'login' : 'gone', {pubFail: x.pubFail || ''});
      if (p.kind === 'user') throw fail('person');
      Object.assign(R, {kind: 'tg', sub: p.kind || 'channel', title: p.title, members: p.kind === 'bot' ? p.users || 0 : p.members, verified: p.verified, ref: {id: '', username: D.name, invite: '', start: D.start || ''}, login: true, preview: 'public'});
      pubFill(x, p, D.name);
      if (R.sub === 'bot') { R.prof = {users: p.users || 0, mentions: 0, channels: 0, desc: !!p.about, cmds: 0, inline: false}; R.notes.push('bot'); x.tallyOpt.atLeast = true; if (!R.about) R.notes.push('nodesc1'); }
      R.notes.push('login');
      return null;
    }
    // what the words around the files say
    function textSigns(R, about, texts, bot) {
      const many = (rx, n) => rx.test(str(about)) || texts.filter((t) => rx.test(t)).length >= n;
      const all = Math.max(3, Math.ceil(texts.length * 0.2));
      if (many(RX.pay, bot ? 1 : 3)) R.needs.push('pay');
      if (many(RX.mustJoin, bot ? 1 : all)) R.needs.push('join');
      if (many(RX.phone, bot ? 1 : all)) R.needs.push('phone');
      if (many(RX.scam, 2)) R.signs.push('scamtext');
      if (RX.adult.test(R.title + ' ' + str(about))) R.signs.push('adult');
    }
    async function tgEnt(T, e, x, o) {
      x.tg = true;
      const R = x.R, A = T.Api, k = kindOf(e);
      if (k === 'user') throw fail('person');
      if (!k || e.deleted) throw fail('gone');
      const id = T.S.entityId(e);
      Object.assign(R, {kind: 'tg', sub: k, title: titleOf(e), members: e.participantsCount || 0, verified: !!e.verified, mine: !!(e.creator || e.adminRights), ref: {id, username: nameOf(e), invite: o.invite || '', start: o.start || ''}});
      x.live.ent = e;
      ['scam', 'fake'].forEach((s) => { if (e[s]) R.signs.push(s); });
      const why = e.restrictionReason || [];
      if (e.restricted && why.length) R.signs.push('restricted');
      if (why.some((r) => /porn|sensitive/i.test(str(r && r.reason)))) R.signs.push('adult');
      if (e.verified) { R.lic = 'official'; R.licWhy = 'verified'; }
      x.say('about');
      const ds = await call(T, x, () => T.S.allDialogs(T.c));
      R.already = ds.some((g) => g.entity && T.S.entityId(g.entity) === id);
      return k === 'bot' ? tgBot(T, e, x) : tgChat(T, e, x);
    }
    const textsOf = (ms) => (ms || []).filter((m) => m && m.message).map((m) => m.message);
    const outside = (m, own) => ((str(m.message).match(/https?:\/\/\S+|t\.me\/\S+|@\w{5,}/gi) || []).filter((u) => !own || u.toLowerCase().indexOf(own) < 0).length) + (m.entities || []).filter((y) => y.url).length;
    function fileItem(T, m, e) {
      const cd = T.S.toCand(m, e, true);
      if (!cd) return null;
      const audio = /^audio\//.test(str(cd.mime)), vid = T.S.isVideoCand(cd), name = /^video_\d+\./.test(cd.file) ? '' : cd.file;
      return item({M: d.M(), name: name || str(cd.caption).split('\n')[0] || cd.file, caption: cd.caption, size: cd.size, dur: cd.duration, h: cd.height, date: cd.date,
        kind: audio ? 'music' : '', notMedia: !vid && !audio, key: cd.duration > 60 ? cd.size + '|' + cd.duration : norm(cd.file) + '|' + cd.size, src: m});
    }
    // the first bytes of a file, read the way the player reads them: does it exist, is it a video
    async function tgTest(T, m, x) {
      const doc = m.media.document;
      try {
        return await call(T, x, async () => {
          const it = T.c.iterDownload({file: new T.Api.InputDocumentFileLocation({id: doc.id, accessHash: doc.accessHash, fileReference: doc.fileReference, thumbSize: ''}), dcId: doc.dcId, fileSize: doc.size, requestSize: 4096, chunkSize: 4096, limit: 1});
          for await (const c of it) return P.sniff(new Uint8Array(c));
          return 'dead';
        });
      } catch (e) {
        const c = tgErr(e).code;
        if (c === 'cancel' || c === 'flood' || c === 'danger') throw e;
        return /FILE_ID_INVALID|LOCATION_INVALID|FILE_REFERENCE_INVALID/i.test(str(e && e.errorMessage)) ? 'dead' : 'unknown';
      }
    }
    async function tgChat(T, e, x) {
      const R = x.R, A = T.Api;
      const f = (await call(T, x, () => T.c.invoke(e.className === 'Chat' ? new A.messages.GetFullChat({chatId: e.id}) : new A.channels.GetFullChannel({channel: e})))).fullChat || {};
      R.about = str(f.about).slice(0, 400); R.members = f.participantsCount || R.members;
      guard(x, R.title + ' ' + R.about);
      if (e.joinRequest) R.needs.push('approval');
      // the last 100 posts and two older windows: words, adverts, demands
      const last = await call(T, x, () => T.c.getMessages(e, {limit: 100})), posts = (last || []).slice(), all = num(last && last.total) || posts.length;
      R.posts = all;
      for (const at of all > 1000 ? [0.4, 0.8] : []) { await x.nap(LIM.gap); (await call(T, x, () => T.c.getMessages(e, {limit: 50, addOffset: Math.floor(all * at)}))).forEach((m) => posts.push(m)); }
      const own = nameOf(e).toLowerCase(), ps = posts.filter((m) => m && m.className !== 'MessageService' && (m.message || m.media)), texts = textsOf(ps);
      texts.forEach((t) => guard(x, t));
      const ads = ps.filter((m) => !(m.media && m.media.document) && (RX.ad.test(str(m.message)) || outside(m, own) >= 2)).length;
      R.spam = {pct: ps.length ? Math.round(100 * ads / ps.length) : 0, n: ads, of: ps.length};
      textSigns(R, R.about, texts, false);
      // Telegram's own counters, then the files: all of them up to LIM.full, else windows spread over the whole history
      x.say('count');
      const F = [A.InputMessagesFilterVideo, A.InputMessagesFilterDocument, A.InputMessagesFilterMusic], cnt = [0, 0, 0];
      const got = await call(T, x, () => T.c.invoke(new A.messages.GetSearchCounters({peer: e, filters: F.map((K) => new K())})));
      (got || []).forEach((r, i) => { const j = F.findIndex((K) => r.filter instanceof K); cnt[j >= 0 ? j : i] = num(r.count); });
      R.counters = {video: cnt[0], file: cnt[1], music: cnt[2]};
      const total = cnt[0] + cnt[1] + cnt[2], full = total <= LIM.full, recent = [];
      let read = 0;
      for (let j = 0; j < F.length; j++) {
        const N = cnt[j];
        if (!N) continue;
        const mine = [], seen = new Set(), pages = full ? Math.ceil(N / 100) : Math.min(Math.ceil(N / 100), Math.max(2, Math.round(LIM.pages * N / total)));
        const take = (ms, win) => { (ms || []).forEach((m) => { if (!m || seen.has(m.id)) return; seen.add(m.id); read++; const it = fileItem(T, m, e); if (it) { it.win = j + '.' + win; guard(x, it.name + '\n' + str(m.message)); mine.push(it); } }); };
        try {
          if (full) {
            for (let off = 0, p = 0; p <= pages + 2; p++) {
              if (read) await x.nap(LIM.gap);
              const ms = await call(T, x, () => T.c.getMessages(e, {limit: 100, offsetId: off, filter: new F[j]()}));
              take(ms, p);
              x.say('read', read, total);
              if (!ms || ms.length < 100) break;
              off = ms[ms.length - 1].id;
            }
          } else {
            for (let p = 0; p < pages; p++) {
              if (read) await x.nap(LIM.gap);
              take(await call(T, x, () => T.c.getMessages(e, {limit: 100, addOffset: Math.floor(p * Math.max(0, N - 100) / Math.max(1, pages - 1)), filter: new F[j]()})), p);
              x.say('read', read, total);
              if (!p) mine.forEach((i) => recent.push(i.date));
            }
          }
        } finally {
          const w = mine.length && seen.size < N ? N / seen.size : 1;                // cancelled half way: still the share that was read
          mine.forEach((i) => { i.w = w; x.items.push(i); });
        }
      }
      const t30 = now() - 30 * 86400, ds2 = full ? x.items.map((i) => i.date) : recent;
      const oldest = ds2.reduce((m, v) => (v < m ? v : m), now());
      if (full || oldest <= t30) R.perWeek = P.perWeek(ds2, now());
      else if (now() - oldest > 3600) R.perWeek = Math.round(ds2.length / ((now() - oldest) / 604800));
      await test(x, LIM.tgTests, 1, async (i) => { await x.nap(300); return tgTest(T, i.src, x); });
      return null;
    }
    // a bot is only described: its public profile and what is already in the viewer's own chat with it
    async function tgBot(T, e, x) {
      const R = x.R, r = await call(T, x, () => T.c.invoke(new T.Api.users.GetFullUser({id: e}))), f = r.fullUser || {}, b = f.botInfo || {};
      R.about = [f.about, b.description].filter(Boolean).join(' · ').slice(0, 400);
      R.members = e.botActiveUsers || 0;
      R.commands = (b.commands || []).slice(0, 12).map((c) => '/' + c.command);
      guard(x, R.title + ' ' + R.about);
      let ms = [];
      if (R.already) ms = (await call(T, x, () => T.c.getMessages(e, {limit: 100}))).filter((m) => m && !m.out);
      textsOf(ms).forEach((t) => guard(x, t));
      textSigns(R, R.about, textsOf(ms), true);
      if (T.S.bots && T.S.bots.isSystem(nameOf(e))) R.signs.push('system');
      ms.forEach((m) => { const i = fileItem(T, m, e); if (i) x.items.push(i); });
      R.preview = 'bot'; R.notes.push(x.items.length ? 'botchat' : 'bot');
      x.tallyOpt.atLeast = true;
      // how many public posts name the bot (a read-only search: nothing is written to the bot or to anyone)
      if (!R.about && !R.commands.length) R.notes.push('nodesc');
      R.prof = {users: num(e.botActiveUsers), mentions: 0, channels: 0, desc: !!R.about, cmds: (b.commands || []).length, inline: !!(e.botInlinePlaceholder || e.botInlineGeo)};
      if (nameOf(e) && T.Api.messages && T.Api.messages.SearchGlobal && !R.already) {
        try {
          const A = T.Api, g = await call(T, x, () => T.c.invoke(new A.messages.SearchGlobal({q: '@' + nameOf(e), filter: new A.InputMessagesFilterEmpty(), minDate: 0, maxDate: 0, offsetRate: 0, offsetPeer: new A.InputPeerEmpty(), offsetId: 0, limit: 50}))), l = (g && g.messages) || [];
          const own = nameOf(e).toLowerCase(), hit = l.filter((m) => m && new RegExp('@' + own + '\\b', 'i').test(str(m.message)));
          R.prof.mentions = hit.length; R.prof.channels = new Set(hit.map((m) => str(m.peerId && (m.peerId.channelId || m.peerId.chatId || m.peerId.userId)))).size;
          hit.slice(0, 20).forEach((m) => guard(x, str(m.message)));
        } catch (er) { if (er && er.sc) throw er; }
      }
      if (x.items.length) await test(x, 16, 1, async (i) => { await x.nap(300); return tgTest(T, i.src, x); });
      return null;
    }

    // ---------------------------------------------------------------- the network
    // direct first; the helper (the app's existing relay) only for a public https address the browser may not read itself
    async function bytes(url, x, o) {
      o = o || {};
      url = url.replace(/^stremio:\/\//i, 'https://');
      if (d.https && /^http:\/\//i.test(url)) throw fail('mixed');
      const ac = new AbortController(), ab = () => ac.abort(), tm = setTimeout(ab, o.ms || 45000);
      if (x.signal) x.signal.addEventListener('abort', ab);
      try {
        let r;
        try { r = await d.fetch(url, {signal: ac.signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer'}); } catch (e) {
          x.stop();
          if (ac.signal.aborted) throw fail('timeout');
          if (!d.relay || !/^https:/i.test(url) || P.isLocal(url)) throw fail('blocked');
          try { r = await d.relay(url, ac.signal); } catch (e2) { throw fail('blocked'); }
        }
        if (!r.ok) throw fail('http', {status: r.status, seconds: r.status});
        const ct = str(r.headers && r.headers.get && r.headers.get('content-type')).toLowerCase();
        if (o.sniff && (/^(video|audio)\//.test(ct) && !/mpegurl/.test(ct) || (r.headers.get('icy-name')))) { ab(); return {media: ct}; }
        if (num(r.headers && r.headers.get && r.headers.get('content-length')) > LIM.bytes) throw fail('big');
        const out = [];
        let n = 0;
        if (r.body && r.body.getReader) {
          const rd = r.body.getReader();
          for (;;) { const c = await rd.read(); if (c.done) break; n += c.value.length; if (n > LIM.bytes) throw fail('big'); out.push(c.value); }
        } else { const b = new Uint8Array(await r.arrayBuffer()); n = b.length; if (n > LIM.bytes) throw fail('big'); out.push(b); }
        const b = new Uint8Array(n);
        let at = 0;
        out.forEach((c) => { b.set(c, at); at += c.length; });
        return b;
      } catch (e) { x.stop(); throw e && e.sc ? e : fail('net'); } finally { clearTimeout(tm); if (x.signal) x.signal.removeEventListener('abort', ab); ac.abort(); }
    }
    const textOf = async (url, x) => new TextDecoder().decode(await bytes(url, x));
    const json = async (url, x) => { try { return JSON.parse(await textOf(url, x)); } catch (e) { throw e.sc ? e : fail('badjson'); } };
    // one look at a stream, in the words of srcstat.verdict(); what the browser may not read is never counted as working
    async function look(url, x, home, signal) {
      if (!/^https?:\/\//i.test(url)) return {opaque: true};
      if (d.https && /^http:\/\//i.test(url)) { x.http = (x.http || 0) + 1; return {opaque: true}; }
      if (P.isLocal(url) && !(home && P.isLocal(home))) { x.R.notes.push('local'); return {opaque: true}; }
      const ac = new AbortController(), ab = () => ac.abort(), hls = /\.m3u8(\?|#|$)/i.test(url);
      let late = false;
      const tm = setTimeout(() => { late = true; ab(); }, 8000), sg = signal || x.signal;
      if (sg) sg.addEventListener('abort', ab);
      try {
        const r = await d.fetch(url, {signal: ac.signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', headers: hls ? {} : {Range: 'bytes=0-2047'}});
        if (!r.ok) return {status: r.status, retryAfter: num(r.headers.get('retry-after'))};
        const c = /text\/html/i.test(str(r.headers.get('content-type'))) ? null : r.body && r.body.getReader ? (await r.body.getReader().read()).value : new Uint8Array(await r.arrayBuffer());
        const m3u = c && /^\s*#EXTM3U/.test(new TextDecoder().decode(c.subarray(0, 64)).replace(/^﻿/, ''));
        return {status: r.status, placeholder: !c || !c.length || !(m3u || (!hls && P.sniff(c) === 'ok'))};
      } catch (e) { x.stop(); return late ? {timeout: true} : {opaque: true}; } finally { clearTimeout(tm); if (sg) sg.removeEventListener('abort', ab); ac.abort(); }
    }
    // 'ok' | 'dead' | 'unknown'; a timeout or a server error is judged only after a second try (as My sources does)
    async function probe(url, x, home) {
      for (let i = 0; ; i++) {
        const r = await look(url, x, home), v = ST().verdict(r);
        if (v === 'works') return 'ok';
        if (v === 'broken') return 'dead';
        if (v === 'open') return 'unknown';
        if (i) return r.timeout || r.status >= 500 || r.status === 408 ? 'dead' : 'unknown';
        await x.nap(Math.min(30, r.retryAfter || 2) * 1000);
      }
    }
    const probeNotes = (x) => { if (x.items.some((i) => i.t === 'unknown')) x.R.notes.push(x.http ? 'httponly' : 'cors'); };
    const hostName = (u) => { try { return new URL(u).hostname; } catch (e) { return ''; } };

    async function web(D, x) {
      x.say('fetch');
      const b = await bytes(D.url, x, {sniff: true});
      return b.media ? direct({url: D.url, radio: /^audio/.test(b.media)}, x) : content(b, x, D.url);
    }
    // what a file or an answer holds
    async function content(b, x, url, depth) {
      const R = x.R, name = str(x.name || (url ? url.split(/[?#]/)[0].split('/').pop() : ''));
      depth = depth || 0;
      if (b.length > LIM.bytes && !depth) throw fail('big');
      if (b[0] === 0x1f && b[1] === 0x8b && depth < 2) { x.name = name.replace(/\.gz$/i, ''); return content(P.inflate(await d.fflate(), 'Gunzip', b, LIM.out, LIM.ratio), x, url, depth + 1); }
      if (b[0] === 0x50 && b[1] === 0x4b && depth < 2) {
        const z = P.unzip(await d.fflate(), b);
        if (z.skipped.locked) R.notes.push('ziplocked');
        if (z.skipped.n) R.notes.push('zipother');
        if (!z.files.length) throw fail(z.skipped.locked ? 'ziplocked' : 'zipempty');
        if (z.files.length > 1) return {choices: z.files.map((f) => ({label: f.name, kind: 'file', sub: [Math.ceil(f.bytes.length / 1024) + ' KB'], input: {file: f}}))};
        x.name = z.files[0].name;
        return content(z.files[0].bytes, x, '', 2);
      }
      if (b[0] === 0x64 && b[1] >= 48 && b[1] <= 57) return torrentFile(b, x);
      const text = new TextDecoder().decode(b).replace(/^\ufeff/, ''), c = MS.detectContent({text});
      const base = {name: (c.title || name.replace(/\.[a-z0-9]{2,5}$/i, '') || hostName(url) || 'list').slice(0, 120)};
      R.title = base.name;
      guard(x, R.title);
      if (c.type === 'direct') { if (!url) throw fail('type'); return direct({url}, x); }
      if (c.type === 'm3u') return m3u(text, x, url, base);
      if (c.type === 'xmltv') {
        const g = MS.parseXmltv(text), cur = Math.min(g.channels.length, g.stops.filter((v) => v / 1000 > now()).length);
        R.stat = P.rate({v: 2, at: now() * 1000, mode: 'guide', err: '', partial: '', guide: [cur, g.channels.length]});
        Object.assign(R, {kind: 'xmltv', single: true, guide: {channels: g.channels.length, until: Math.round(g.lastStop / 1000)}, testedFix: {tested: 1, ok: cur ? 1 : 0, badOf: 1}, newest: 0});
        if (!url) R.notes.push('epgfile'); else x.live.add = {det: {type: 'xmltv', url, name: base.name}};
        return null;
      }
      if (c.type === 'stremio') { if (!url) throw fail('manifestfile'); return stremio({url: MS.addonBase(url)}, x); }
      // a text file of other sources: each one is checked on its own
      const lines = [...new Set(text.slice(0, 2 * MB).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && l.length < 2000 && l[0] !== '#'))];
      const srcs = c.type === 'rss' || c.type === 'dir' || c.type === 'json_list' || c.type === 'json_catalog' ? [] : lines.filter((l) => { const D = P.detect(l, MS, d.ytLink); return ['tg', 'xtream', 'stremio', 'magnet'].indexOf(D.t) >= 0 || (D.t === 'yt' && !D.v) || (D.t === 'fetch' && /m3u|xmltv/.test(D.hint) && !/\.m3u8/i.test(l)); });
      if (srcs.length) return {choices: srcs.slice(0, 100).map((l) => ({label: P.mask(MS, l).slice(0, 160), kind: 'link', sub: [], input: l}))};
      if (!c.type) throw fail('type');
      x.say('read');
      let items = [], newest = 0;
      if (c.type === 'rss') { const f = MS.parseRss(text); items = f.items; newest = f.newest; }
      else if (c.type === 'dir') items = (await MS.gather({type: 'dir', url}, {fetchText: (u) => textOf(u, x), signal: x.signal, budgetMs: 60000})).items;
      else items = MS.parseItems(c.type, text, url);
      x.tallyOpt.atLeast = items.length >= (c.type === 'dir' ? 300 : 3000);
      links(items, x);
      R.kind = c.type === 'rss' ? 'rss' : c.type === 'dir' ? 'dir' : 'list';
      if (newest) R.feedNewest = Math.round(newest / 1000);
      items.forEach((v, i) => { if (v.at) x.items[i].date = Math.round(v.at / 1000); });
      x.live.add = {det: Object.assign({type: c.type === 'json_catalog' ? 'json_list' : c.type, url: url || 'file:' + name}, base, url ? {} : {rows: rowsOf(items)}), index: idx(items)};
      await test(x, LIM.tests, 6, (i) => probe(i.url, x, url));
      probeNotes(x);
      return null;
    }
    const rowsOf = (its) => its.slice(0, LIM.rows).map((v) => ({name: v.name, url: v.url, kind: v.kind, group: v.group || ''}));
    const idx = (its) => its.filter((v) => v.url).slice(0, LIM.index).map((v) => ({n: v.name, u: v.url, k: v.kind}));
    const KIND = {live: 'live', radio: 'radio', movie: 'movie', series: 'series'};
    function links(items, x) {
      x.list = true;
      items.forEach((v) => { const i = item({M: d.M(), name: v.name, kind: KIND[v.kind] || '', group: v.group, url: v.url, key: str(v.url).trim() || norm(v.name)}); i.group = v.group; if (!KIND[v.kind]) i.mk = 'other'; x.items.push(i); });
      x.items.forEach((i) => guard(x, i.name));
    }
    async function m3u(text, x, url, base) {
      const R = x.R, items = MS.parseM3u(text, url, 300000);
      R.kind = 'm3u';
      links(items, x);
      const re = items.filter((v) => d.restream(v.url) || /\/(live|movie|series)\/[^/]+\/[^/]+\/\d+/i.test(v.url)).length;
      if (re > items.length * 0.5 && items.length) { R.lic = 'reup'; R.licWhy = 'restream'; R.licN = [re, items.length]; }
      x.live.add = {det: Object.assign({type: 'm3u', url: url || 'file:' + base.name}, base, url ? {} : {rows: rowsOf(items)})};
      if (!url && items.length > LIM.rows) R.notes.push('cut');
      // every panel link of one account counts against its connection limit: those are tried one at a time
      await test(x, re > items.length * 0.5 ? LIM.xtTests : LIM.tests, re > items.length * 0.5 ? 1 : 6, (i) => probe(i.url, x, url));
      probeNotes(x);
      return null;
    }
    async function xtream(D, x) {
      const R = x.R, u = encodeURIComponent(D.user), p = encodeURIComponent(D.pass), base = D.url.replace(/\/+$/, ''), api = base + '/player_api.php?username=' + u + '&password=' + p;
      x.say('fetch');
      const tok = {user: D.user, pass: D.pass};
      let a = null;
      try { a = await json(api, x); } catch (e) { if (['cancel', 'mixed', 'blocked'].indexOf(e.sc) >= 0) throw e; }
      R.kind = 'xtream'; R.licWhy = 'panel';
      const ui = a && a.user_info;
      if (ui && (num(ui.auth) === 0 || (ui.status && !/^active$/i.test(ui.status)))) throw fail('xtauth');
      R.title = hostName(base);
      const all = [], cats = {};
      let busy = false;
      if (ui) {
        R.expires = num(ui.exp_date); R.conns = num(ui.max_connections);
        busy = R.conns > 0 && num(ui.active_cons) >= R.conns;
        for (const k of ['live', 'vod', 'series']) {
          x.say('read', k === 'live' ? 1 : k === 'vod' ? 2 : 3, 3);
          try {
            (await json(api + '&action=get_' + k + '_categories', x)).forEach((c) => { cats[k + c.category_id] = str(c.category_name); });
            (await json(api + '&action=get_' + (k === 'series' ? k : k + '_streams'), x)).forEach((s) => {
              const g = cats[k + s.category_id] || '', radio = k === 'live' && /radio|רדיו|радио/i.test(g + ' ' + str(s.stream_type)), id = k === 'series' ? s.series_id : s.stream_id;
              all.push({name: str(s.name), group: g, kind: k === 'live' ? (radio ? 'radio' : 'live') : k === 'vod' ? 'movie' : 'series', at: num(s.added || s.last_modified), sid: k === 'series' ? id : 0,
                url: k === 'series' ? '' : base + (k === 'live' ? '/live/' : '/movie/') + u + '/' + p + '/' + id + '.' + (k === 'live' ? 'm3u8' : str(s.container_extension || 'mp4'))});
            });
          } catch (e) { if (e.sc === 'cancel') throw e; R.notes.push('xtpart'); R.partial = true; }
        }
      } else MS.parseM3u(await textOf(MS.xtreamM3u(base, tok), x), '', 300000).forEach((v) => all.push(v));
      links(all.map((v) => (v.sid ? Object.assign({}, v, {url: 'series:' + v.sid}) : v)), x);
      all.forEach((v, i) => { x.items[i].date = v.at || 0; });
      if (all.some((v) => v.sid)) R.notes.push('xtseries');
      R.noEps = all.some((v) => v.sid);
      x.live.add = {det: {type: 'xtream', url: base, name: hostName(base), user: D.user, pass: D.pass}};      // read and searched by iptv.js (My sources' own way)
      if (busy) R.notes.push('busy');
      else await test(x, LIM.xtTests, 1, async (i) => {
        const m = /^series:(\d+)$/.exec(i.url);
        if (!m) return probe(i.url, x, base);
        try { const s = await json(api + '&action=get_series_info&series_id=' + m[1], x); const e = [].concat(...Object.keys(s.episodes || {}).map((k) => s.episodes[k])).filter(Boolean)[0]; if (!e) return 'dead'; return e.id ? await probe(base + '/series/' + u + '/' + p + '/' + e.id + '.' + str(e.container_extension || 'mp4'), x, base) : 'unknown'; } catch (e) { if (e.sc === 'cancel') throw e; return 'unknown'; }
      });
      probeNotes(x);
      return null;
    }
    async function stremio(D, x) {
      const R = x.R, base = MS.addonBase(D.url);
      x.say('fetch');
      const man = await json(base + '/manifest.json', x);
      if (!man || !man.id || !Array.isArray(man.resources)) throw fail('type');
      Object.assign(R, {kind: 'stremio', title: str(man.name || hostName(base)).slice(0, 120), about: str(man.description).slice(0, 400)});
      guard(x, R.title + ' ' + R.about);
      const bh = man.behaviorHints || {}, streams = man.resources.some((r) => (r && r.name || r) === 'stream');
      if (bh.adult) R.signs.push('adult');
      if (bh.configurationRequired) R.needs.push('config');
      R.noEps = true;
      x.tallyOpt.atLeast = true;
      x.live.add = {det: {type: 'stremio', url: base, name: R.title}};
      // the same check My sources runs: the fixed titles (or its own catalogue), the label rules, real tests; never a debrid link
      let hit = false;
      const st = await SCAN().scan({type: 'stremio', url: base}, {signal: x.signal, matcher: d.M(), now: d.ms, sleep: d.sleep, seed: 1 + Math.floor(d.rnd() * 1e9), gapMs: 120, perHost: 3, conc: 6,
        onStep: (s) => x.say(s.phase === 'titles' ? 'test' : 'read', s.done, s.of),
        playing: () => hit,
        fetchText: async (u) => {
          const t = await textOf(u, x);
          if (/\/catalog\//.test(u)) { let j = null; try { j = JSON.parse(t); } catch (e) { /* the scan judges it */ } ((j && j.metas) || []).forEach((m) => { if (m && P.abusive(m.name)) hit = true; }); }
          return t;
        },
        probe: (u, sg) => look(u, x, base, sg)}, MS);
      if (hit) throw fail('stop');
      const cat = st.cat || {}, cv = ST().coverage(st.map, st.ks), types = {};
      [['movie', 'film'], ['series', 'series'], ['live', 'live'], ['radio', 'radio'], ['other', 'other']].forEach((k) => { if (cat[k[0]]) types[k[1]] = {found: cat[k[0]], good: cat[k[0]], tested: 0, ok: 0, avail: null}; });
      R.testedFix = {types, total: Object.keys(cat).reduce((s, k) => s + cat[k], 0), atLeast: !!st.more, tested: cv.works + cv.broken, ok: cv.works, badOf: 0};
      ['_keys', '_index', 'why', 'meta', 'title'].forEach((k) => { delete st[k]; });
      R.stat = st; R.preview = 'addon';
      if (Object.keys(types).length) R.notes.push('catalog');
      if (!streams) R.notes.push('nostreams');
      else { if (!Object.keys(types).length) R.notes.push('streamonly'); if (cv.open || cv.ready) R.notes.push('torrents'); }
      if (st.partial || st.err) R.partial = true;
      x.stop();
      return null;
    }
    async function direct(D, x) {
      const R = x.R;
      let name = D.url.split(/[?#]/)[0].split('/').pop() || hostName(D.url);
      try { name = decodeURIComponent(name); } catch (e) { /* as it is */ }
      Object.assign(R, {kind: 'direct', title: (D.radio ? hostName(D.url) + ' ' : '') + name, single: true});
      const kind = D.radio ? 'radio' : /\.m3u8(\?|$)/i.test(D.url) ? 'live' : MS.videoKind(name, D.url);
      links([{name, url: D.url, kind}], x);
      if (!D.radio) x.items[0].k = x.items[0].k === 'other' ? 'film' : x.items[0].k;
      x.live.add = {det: {type: D.radio ? 'radio' : 'direct', url: D.url, name: R.title}, index: D.radio ? null : [{n: name, u: D.url, k: kind}]};
      await test(x, 1, 1, (i) => probe(i.url, x, D.url));
      probeNotes(x);
      return null;
    }
    // YouTube / Dailymotion / archive.org: what their own lists say; kept as rows that open in the app's player
    const pageAdd = (x, url, name) => { const its = x.items.map((i) => ({name: i.name, url: i.url, kind: i.k === 'series' ? 'series' : i.k === 'music' && /archive/.test(url) ? 'radio' : 'movie'})); x.live.add = {det: {type: 'list', url, name, rows: rowsOf(its).slice(0, 500)}, index: idx(its)}; };
    const clip = (o) => { const i = item(Object.assign({M: d.M(), kind: ''}, o)); if (i.k === 'film' && i.dur < 4200) i.k = 'other'; return i; };
    async function yt(D, x) {
      const R = x.R, Y = await d.yt();
      Object.assign(R, {kind: 'youtube', title: D.handle || D.ch || D.list || D.v, single: !!D.v && !D.list});
      x.say('read');
      let vs = [], ch = D.ch || '';
      try {
        if (D.list) vs = await Y.playlistVideos(D.list, 10);
        else if (D.v) vs = [{id: D.v, title: D.v}];
        else { ch = ch || await Y.resolveHandle(D.handle); if (!ch) throw fail('gone'); vs = await Y.channelVideos(ch, 10); }
      } catch (e) { if (e.sc) throw e; throw fail(e && e.code === 'needs_key' ? 'ytkey' : 'net'); }
      x.stop();
      if (ch && vs[0] && vs[0].channel) R.title = vs[0].channel;
      vs.forEach((v) => x.items.push(clip({name: str(v.title), dur: v.secs || v.seconds || 0, key: v.id, date: v.published ? Math.round(+v.published / 1000) : 0, url: 'https://www.youtube.com/watch?v=' + v.id})));
      x.items.forEach((i) => guard(x, i.name));
      x.tallyOpt.atLeast = vs.length >= 290;
      const pick = P.pickTests(x.items, 40, d.rnd);
      x.say('test', 0, pick.length);
      const a = await d.ytCheck(pick.map((i) => i.key)).catch(() => ({}));
      pick.forEach((i) => { i.t = a[i.key] === undefined ? 'unknown' : a[i.key] ? 'dead' : 'ok'; });
      if (ch) x.live.add = {fav: ['web_ytc', ch, R.title, 'https://www.youtube.com/channel/' + ch], ch}; else pageAdd(x, D.url, R.title);
      return null;
    }
    async function dm(D, x) {
      const R = x.R, api = 'https://api.dailymotion.com/', F = 'id,title,duration,created_time,language,allow_embed,private';
      R.kind = 'dailymotion'; R.title = D.user || D.list || D.v; R.single = !!D.v;
      x.say('read');
      const vs = [];
      let total = 0;
      if (D.v) vs.push(await json(api + 'video/' + D.v + '?fields=' + F, x));
      else {
        const o = await json(api + (D.user ? 'user/' + D.user + '?fields=screenname,verified,description' : 'playlist/' + D.list + '?fields=name'), x);
        R.title = str(o.screenname || o.name || R.title); R.about = str(o.description).slice(0, 400); R.verified = !!o.verified;
        guard(x, R.title + ' ' + R.about);
        if (o.verified) { R.lic = 'official'; R.licWhy = 'verified'; }
        for (let p = 1; p <= 10; p++) {
          const j = await json(api + (D.user ? 'user/' + D.user : 'playlist/' + D.list) + '/videos?limit=100&page=' + p + '&fields=' + F, x);
          (j.list || []).forEach((v) => vs.push(v));
          total = Math.max(total, num(j.total), vs.length);
          x.say('read', vs.length, total);
          if (!j.has_more) break;
        }
      }
      // Dailymotion answers for every video itself: may it be shown in a player outside its site
      vs.forEach((v) => { const i = clip({name: str(v.title), dur: v.duration, key: str(v.id), date: num(v.created_time), lang: /^(he|en|ru)$/.test(v.language) ? v.language : '', url: 'https://www.dailymotion.com/video/' + v.id}); i.t = v.allow_embed === false || v.private ? 'dead' : d.dmOk && d.dmOk() ? 'ok' : 'unknown'; x.items.push(i); });
      x.items.forEach((i) => guard(x, i.name));
      if (R.single && x.items[0]) R.title = x.items[0].name;
      x.tallyOpt.atLeast = total > vs.length || vs.length >= 1000;
      R.notes.push(d.dmOk && d.dmOk() ? 'dmfield' : 'dmid');
      pageAdd(x, D.url, R.title);
      return null;
    }
    async function ia(D, x) {
      const R = x.R, meta = (id) => json('https://archive.org/metadata/' + encodeURIComponent(id), x), m0 = await meta(D.id), md = m0.metadata || {};
      if (!md.identifier) throw fail('gone');
      Object.assign(R, {kind: 'archive', title: str([].concat(md.title)[0] || D.id), about: str(md.description).replace(/<[^>]*>/g, ' ').slice(0, 400), single: md.mediatype !== 'collection'});
      guard(x, R.title + ' ' + R.about);
      const open = (v) => /publicdomain|creativecommons/i.test(str(v.licenseurl));
      // archive.org calls every video 'movies': a film only with a film's length or in a feature-film collection
      const len = (v) => str(v).split(':').reduce((a, p) => a * 60 + (parseFloat(p) || 0), 0) * (/min/i.test(str(v)) ? 60 : 1);
      const isFilm = (v) => len([].concat(v.runtime)[0]) >= 2400 || (v.long || 0) >= 2400 || /feature_?films|full_?length/i.test([].concat(v.collection || []).join(' '));
      const add = (v) => { const music = /audio|etree/.test(v.mediatype); const i = item({M: d.M(), name: str([].concat(v.title)[0] || v.identifier), kind: music ? 'music' : v.mediatype === 'movies' && isFilm(v) ? 'movie' : 'other', key: v.identifier, date: Math.round(Date.parse(v.publicdate) / 1000) || 0, notMedia: !music && v.mediatype !== 'movies', url: 'https://archive.org/details/' + v.identifier}); i.open = open(v); x.items.push(i); return i; };
      const test1 = (j) => ((j.files || []).some((f) => /\.(mp4|m4v|webm|ogv|mp3|m3u8|mkv|avi|flac|ogg)$/i.test(str(f.name)) && num(f.size) > 0) && !j.is_dark ? 'ok' : 'dead');
      x.say('read');
      if (R.single) { const i = add(Object.assign({}, md, {long: Math.max(0, ...(m0.files || []).map((f) => len(f.length)))})); if (!i.bad) i.t = test1(m0); }
      else {
        const j = await json('https://archive.org/advancedsearch.php?q=' + encodeURIComponent('collection:' + D.id + ' AND mediatype:(movies OR audio OR etree)') + '&rows=2000&output=json&sort%5B%5D=publicdate+desc' + ['identifier', 'title', 'mediatype', 'publicdate', 'licenseurl', 'runtime', 'collection'].map((f) => '&fl%5B%5D=' + f).join(''), x);
        const r = j.response || {};
        (r.docs || []).forEach(add);
        x.tallyOpt.atLeast = num(r.numFound) > x.items.length; R.listed = num(r.numFound);
        x.items.forEach((i) => guard(x, i.name));
        await test(x, 32, 3, async (i) => { try { return test1(await meta(i.key)); } catch (e) { if (e.sc === 'cancel') throw e; return 'unknown'; } });
      }
      const n = x.items.filter((i) => i.open).length;
      if (n && n >= x.items.length * 0.8) { R.lic = 'open'; R.licWhy = 'openlic'; R.licN = [n, x.items.length]; }
      if (x.items.some((i) => i.k === 'other' && !i.bad)) R.notes.push('iakind');
      pageAdd(x, D.url, R.title);
      return null;
    }
    function torrentItems(files, x) { files.forEach((f) => x.items.push(item({M: d.M(), name: f.name.split('/').pop(), size: f.size, key: f.name, notMedia: !/\.(mkv|mp4|avi|m4v|webm|ts|m2ts|mov|wmv|mpg|mpeg|flv|mp3|flac|m4a|ogg)$/i.test(f.name), kind: /\.(mp3|flac|m4a|ogg)$/i.test(f.name) ? 'music' : ''}))); x.items.forEach((i) => guard(x, i.name)); }
    const torrentAdd = (x, name, url) => { const kind = x.items.some((i) => i.k === 'series') ? 'series' : 'movie'; x.live.add = {det: {type: 'list', url: 'file:' + name, name, rows: [{name, url, kind, group: ''}]}, index: [{n: name, u: url, k: kind}]}; };
    async function torrentFile(b, x) {
      const t = P.torrent(b), h = [...new Uint8Array(await root.crypto.subtle.digest('SHA-1', t.raw))].map((v) => v.toString(16).padStart(2, '0')).join('');
      Object.assign(x.R, {kind: 'torrent', title: t.name || h, single: true});
      guard(x, t.name);
      torrentItems(t.files, x);
      x.R.notes.push('torrentlist');
      torrentAdd(x, t.name || h, 'magnet:?xt=urn:btih:' + h + '&dn=' + encodeURIComponent(t.name) + t.trackers.map((u) => '&tr=' + encodeURIComponent(u)).join(''));
      return null;
    }
    async function magnet(D, x) {
      const m = d.parseMagnet(D.url), R = x.R;
      if (!m) throw fail('type');
      Object.assign(R, {kind: 'torrent', title: m.dn || m.hash, single: true, input: 'magnet ' + m.hash});
      guard(x, m.dn);
      // the list inside a magnet is known only to the swarm: asked only through the torrent engine the viewer turned on
      const got = d.p2p ? await d.p2p(m, D.url, x.signal).catch(() => null) : null;
      x.stop();
      if (got && got.files && got.files.length) { torrentItems(got.files, x); R.peers = got.peers || got.seeds || 0; R.notes.push('torrentlist'); }
      else { R.preview = 'magnet'; R.notes.push('magnet'); }
      torrentAdd(x, R.title, D.url);
      return null;
    }

    // ================================================================ "Add": only after a press
    const one = {busy: false};
    const gate = () => d.get('srccheck_gate', null) || {};
    const added = () => d.get('srccheck_added', {}) || {};
    const keep = (id, v) => { const a = added(); if (v) a[id] = v; else delete a[id]; const ks = Object.keys(a); if (ks.length > 200) delete a[ks[0]]; d.put('srccheck_added', a); };
    const pendings = () => { const l = d.get('srccheck_pending', []); return Array.isArray(l) ? l : []; };
    const samePend = (a, b) => (a.invite ? a.invite === b.invite : !!a.id && a.id === b.id);
    // THE adapter to the search pool (tgsearch.js): '' = a title search really asks this chat, else why not
    const poolWhy = async (chatId) => (await d.tg()).S.poolWhy(String(chatId));
    const poolHas = async (chatId) => (await poolWhy(chatId)) === '';
    const meOf = async (T) => { const m = await T.c.getMe(); return String((m && m.id) || ''); };
    // what Telegram said about writing / joining, kept for every step here and for the bot search
    const limits = (T, c) => {
      if (c.code === 'flood') d.put('srccheck_gate', {until: now() + c.seconds, why: 'flood'});
      if (c.code === 'danger') d.put('srccheck_gate', {until: now() + 86400, why: 'danger'});
      if (c.code === 'danger' && T && T.S.pace) T.S.pace.error({errorMessage: 'PEER_FLOOD'});
    };
    async function stateOf(T, e) {
      const peer = await T.c.getInputEntity(e), r = await T.c.invoke(new T.Api.messages.GetPeerDialogs({peers: [new T.Api.InputDialogPeer({peer})]}));
      const g = (r.dialogs || [])[0], id = T.S.entityId(e), ch = (r.chats || []).find((c) => T.S.entityId(c) === id), n = (g && g.notifySettings) || {};
      return {member: e.bot ? !!(g && g.topMessage) : !!(g && ch && !ch.left && !ch.kicked && !ch.deactivated), muteUntil: num(n.muteUntil), muted: num(n.muteUntil) > now() + 30 * 86400, folder: g ? g.folderId || 0 : 0};
    }
    const mute = async (T, e, until) => T.c.invoke(new T.Api.account.UpdateNotifySettings({peer: new T.Api.InputNotifyPeer({peer: await T.c.getInputEntity(e)}), settings: new T.Api.InputPeerNotifySettings({muteUntil: until})}));
    const folder = async (T, e, f) => T.c.invoke(new T.Api.folders.EditPeerFolders({folderPeers: [new T.Api.InputFolderPeer({peer: await T.c.getInputEntity(e), folderId: f})]}));
    const need = (ok, code) => { if (!ok) throw fail(code); };
    // adder(live) -> {steps: [{k, st, code, seconds, raw}], run(onStep)}: run() goes on from the first step that is not done
    function adder(live) {
      const R = live.R, ref = R.ref || {}, J = {steps: [], state: ''};
      const S = (k, fn) => J.steps.push({k, st: '', fn});
      if (R.kind === 'tg') {
        const ent = async (T) => { if (!live.ent) { need(ref.id, 'gone'); const e = await T.S.resolve(ref.id, ref.username); need(e && T.S.entityId(e) === String(ref.id), 'gone'); live.ent = e; } return live.ent; };      // (a name may belong to another chat by now)
        S(R.sub === 'bot' ? 'start' : 'join', async (T) => {
          const g = gate();
          if (g.until > now()) throw fail(g.why || 'flood', {seconds: g.until - now(), held: 1});
          need(R.signs.indexOf('system') < 0, 'v_system');
          const off = R.sub === 'bot' && T.S.pace ? T.S.pace.blocked() : '';
          if (off) throw fail(off === 'PEER_FLOOD' ? 'danger' : 'flood', {seconds: num((/\d+/.exec(off) || [])[0]), held: 1});
          const me = await meOf(T), had = (id) => { const a = added()[id]; return a && (!a.me || a.me === me) ? a : null; };
          const own = async (e) => { const id = T.S.entityId(e); if (had(id)) return; const s = await stateOf(T, e); keep(id, {was: 1, me, folder: s.folder, mute: s.muteUntil, title: R.title, kind: R.sub, username: nameOf(e)}); };
          if (live.ent || ref.id) {
            const e = await ent(T), id = T.S.entityId(e), mine = (await T.S.allDialogs(T.c, true)).some((v) => v.entity && T.S.entityId(v.entity) === id && !v.entity.left);
            if (mine) {
              await own(e);
              // a bot that only wrote to the account was never started
              if (!e.bot || [...(await T.c.getMessages(e, {limit: 5, reverse: true})), ...(await T.c.getMessages(e, {limit: 100}))].some((m) => m && m.out)) return;
            }
          }
          let e = live.ent, was = false;
          const sent = now();
          try {
            if (R.sub === 'bot') { await T.c.sendMessage(e, {message: '/start' + (ref.start ? ' ' + ref.start : '')}); if (T.S.pace) T.S.pace.sent(); }
            else { const r = await T.S.join(ref.invite ? {invite: ref.invite} : {name: e}, false); e = (r && r.chats && r.chats[0]) || e; }
          } catch (er) {
            const c = tgErr(er);
            if (c.code === 'already' && ref.invite) { const r = await T.c.invoke(new T.Api.messages.CheckChatInvite({hash: ref.invite})); need(r.chat, 'gone'); e = r.chat; was = true; }
            else if (c.code === 'already') was = true; else throw er;
          }
          need(e, 'gone');
          live.ent = e; ref.id = T.S.entityId(e); ref.username = nameOf(e);
          if (was) await own(e);                                                          // joined elsewhere meanwhile: undo must not leave it
          else if (!had(ref.id)) keep(ref.id, {was: 0, me, at: sent, title: R.title, kind: R.sub, username: ref.username});
          d.put('srccheck_gate', {until: now() + LIM.joinGapS, why: 'gap'});
        });
        S('mute', async (T) => { await mute(T, await ent(T), FOREVER); });
        S('archive', async (T) => { await folder(T, await ent(T), 1); });
        S('verify', async (T) => {
          let s = null;
          for (let i = 0; i < RETRY_OK; i++) { s = await stateOf(T, await ent(T)); if (s.member && s.muted && s.folder === 1) return; await d.sleep(1500); }
          need(s.member, 'v_member'); need(s.muted, 'v_mute'); need(s.folder === 1, 'v_folder');
        });
        S('pool', async () => {
          let w = '';
          for (let i = 0; i < RETRY_OK; i++) { w = await poolWhy(ref.id); if (!w) return; if (['none', 'archive', 'unused', 'unsure'].indexOf(w) < 0) break; await d.sleep(3000); }   // (a new bot needs a moment to answer)
          throw fail({system: 'v_system', off: 'v_off', bots: 'v_bots', guard: 'v_guard', unsure: 'v_unsure', unused: 'v_unsure'}[w] || 'v_pool');
        });
      } else {
        const A = live.add || {};
        S('save', async () => { const s = await d.save(A, R); R.saved = s; });
        S('read', async () => { need(await d.read(A, R), 'v_read'); });
      }
      J.run = async (onStep) => {
        const step = onStep || (() => {});
        if (J.state === 'run') return J;                                                  // a second press on the same button
        if (one.busy) { J.state = 'busy'; step(J); return J; }
        one.busy = true; J.state = 'run';
        try {
          need(!R.stop, 'stop');
          const T = R.kind === 'tg' ? await d.tg() : null;
          for (const s of J.steps) {
            if (s.st === 'ok') continue;
            s.st = 'run'; s.code = ''; step(J);
            try { const g = gate(); if (T && g.until > now() && g.why !== 'gap') throw fail(g.why, {seconds: g.until - now(), held: 1}); await s.fn(T); s.st = 'ok'; step(J); }   // a wait Telegram asked for holds every step
            catch (e) {
              const c = tgErr(e);
              Object.assign(s, {st: c.code === 'pending' ? 'pending' : 'fail', code: c.code, seconds: c.seconds || 0, raw: c.raw});
              if (s.k === 'save' || s.k === 'read') s.raw = P.mask(d.MS, c.raw).slice(0, 120);
              if (!e.held) limits(T, c);
              if (c.code === 'pending') {
                d.put('srccheck_gate', {until: now() + LIM.joinGapS, why: 'gap'});
                const p = {me: await meOf(T).catch(() => ''), invite: ref.invite || '', id: ref.id || '', username: ref.username || '', title: R.title, kind: R.sub, at: now()};
                d.put('srccheck_pending', pendings().filter((v) => !samePend(v, p)).concat(p).slice(-20));
              }
              J.state = s.st; step(J);
              return J;
            }
          }
          J.state = 'ok';
          d.put('srccheck_pending', pendings().filter((v) => !samePend(v, ref)));
        } catch (e) { const c = tgErr(e), s = J.steps.find((v) => v.st !== 'ok'); if (s) Object.assign(s, {st: 'fail', code: c.code, seconds: c.seconds || 0, raw: c.raw}); J.state = 'fail'; } finally { one.busy = false; }
        step(J);
        return J;
      };
      return J;
    }
    // join requests that were sent: when the admin approved, the rest (mute, archive, checks) runs by itself
    // (asked 2 minutes after the request, then ever more rarely, up to every 30 minutes; two at a time)
    async function tick() {
      const done = [], set = (p, v) => d.put('srccheck_pending', pendings().map((x) => (samePend(x, p) ? Object.assign({}, x, v) : x)));
      let n = 0, me = '';
      for (const p of pendings()) {
        if (now() - p.at > 30 * 86400) { d.put('srccheck_pending', pendings().filter((v) => !samePend(v, p))); continue; }
        if (p.last && now() - p.last < Math.min(1800, Math.max(LIM.pollMs / 1000 - 5, (now() - p.at) / 4))) continue;
        if (one.busy || gate().until > now() || n >= 2) break;
        let T = null;
        try {
          T = await d.tg(); me = me || await meOf(T);
          if (p.me && p.me !== me) continue;                                                // sent from another account: nothing is touched in this one
          n++;
          set(p, {last: now()});
          let e = null;
          if (p.invite) { const r = await T.c.invoke(new T.Api.messages.CheckChatInvite({hash: p.invite})); e = r.className === 'ChatInviteAlready' ? r.chat : null; }
          else { const v = await T.c.getEntity(p.username); e = v && !v.left && (!p.id || T.S.entityId(v) === p.id) ? v : null; }
          if (!e || e.left) continue;
          const id = T.S.entityId(e);
          if (!added()[id]) keep(id, {was: 0, me, at: now(), title: p.title, kind: p.kind, username: nameOf(e)});
          const J = adder({ent: e, R: {kind: 'tg', sub: p.kind, title: p.title, signs: [], ref: {id, username: nameOf(e)}}});
          J.steps[0].st = 'ok';
          await J.run();
          // muted, archived and confirmed = finished, whatever the search settings say (it is never archived twice by itself)
          if (J.steps[3].st === 'ok') { d.put('srccheck_pending', pendings().filter((v) => !samePend(v, p))); done.push(Object.assign({}, p, {id, steps: J.steps, state: J.state})); }
        } catch (er) { const c = tgErr(er); limits(T, c); if (c.code === 'flood' || c.code === 'danger' || c.code === 'login') break; }   // (an expired invite does not hold up the others)
      }
      return done;
    }
    // back to what it was: a chat that was joined here is left, one the viewer already had gets its old folder and sound
    async function undo(live) {
      const R = live.R, ref = R.ref || {};
      if (R.kind !== 'tg') return d.unsave(live.add || {}, R);
      need(!one.busy, 'busy');
      one.busy = true;
      try { return await undoTg(live, R, ref); } finally { one.busy = false; }
    }
    async function undoTg(live, R, ref) {
      const T = await d.tg(), was = added()[ref.id], A = T.Api, g = gate();
      if (g.until > now() && g.why !== 'gap') throw fail(g.why, {seconds: g.until - now()});
      need(was && (!was.me || was.me === await meOf(T)), 'gone');
      const e = live.ent || await T.S.resolve(ref.id, ref.username);
      need(e && T.S.entityId(e) === String(ref.id), 'gone');
      if (was.was) { await folder(T, e, was.folder || 0); await mute(T, e, was.mute || 0); }
      else if (e.bot) await T.c.invoke(new A.messages.DeleteHistory({peer: e, maxId: 0, revoke: false}));
      else if (e.className === 'Chat') await T.c.invoke(new A.messages.DeleteChatUser({chatId: e.id, userId: new A.InputUserSelf()}));
      else await T.c.invoke(new A.channels.LeaveChannel({channel: e}));
      keep(ref.id, null);
      R.already = !!was.was;
      if (!was.was && T.S.forget) T.S.forget(ref.id);
      await T.S.allDialogs(T.c, true).catch(() => {});
      return true;
    }
    return {run, adder, tick, undo, poolHas, pendings, added, gate, stateOf};
  }
  P.make = make;
})(typeof self !== 'undefined' ? self : globalThis);

// ====================================================================== the screen (#/srccheck)
(function (root) {
  const TN = root.TN, P = root.TNSrcCheck;
  if (!TN || !TN.i18n || typeof document === 'undefined') return;
  TN.i18n.add({
    he: {srck_lic_open: 'המעלים מצהיר על רישיון פתוח. ההצהרה לא אומתה', srck_u_dmid: 'Dailymotion לא מנגן כאן בלי Player ID עסקי, לכן אין מספר זמינים.', srck_u_iakind: 'archive.org לא מבדיל בין סרט לסרטון. רק פריט באורך של סרט נספר כסרט.', srck_e_v_off: 'החיפוש בצ\'אט הזה כבוי אצלכם', srck_e_v_bots: 'חיפוש בבוטים כבוי בהגדרות', srck_e_v_guard: 'האפליקציה לא פונה לבד לבוט מסוג זה (תשלום, כניסה, שירות או מאומת)', srck_e_v_unsure: 'עוד לא נראה שזה בוט של סרטים, ולכן החיפוש לא פונה אליו', srck_few: '%s מתוך %s שנבדקו עובדים. מעט מדי להערכה', srck_sumpart: '%s: %s פריטים. זמינים: %s, בלי סוגים שלא נבדקו מספיק.', srck_addon: 'בדיקה כמו ב"מקורות שלי": %s',
      srck_title: 'בודק מקורות', srck_intro: 'הדביקו או כתבו מקור שיש לכם, או בחרו קובץ. הבדיקה רק קוראת: לא מצטרפת, לא מפעילה בוט ולא מורידה. הוספה רק אחרי הדוח, בלחיצה שלכם.',
      srck_ph: 'שם, ‎@שם, קישור, כתובת רשימה, magnet', srck_go: 'בדיקה', srck_paste: 'הדבקה', srck_file: 'בחירת קובץ', srck_cancel: 'עצירה', srck_again: 'בדיקה חוזרת', srck_last: 'בדיקות אחרונות', srck_clear: 'ניקוי הרשימה',
      srck_choose: 'נמצאו %s התאמות. בחרו מה לבדוק', srck_mine: 'כבר אצלכם', srck_verified: 'מאומת', srck_scam: 'סומן כהונאה',
      srck_s_detect: 'מזהה את המקור', srck_s_about: 'קורא פרטים ופוסטים', srck_s_count: 'סופר קבצים', srck_s_fetch: 'קורא את המקור', srck_s_read: 'קורא את הרשימה', srck_s_test: 'בודק מדגם אקראי', srck_s_wait: 'טלגרם ביקש להמתין %s שניות. ממשיך לבד',
      srck_k_film: 'סרטים', srck_k_series: 'סדרות', srck_k_live: 'ערוצי טלוויזיה', srck_k_radio: 'רדיו', srck_k_kids: 'ילדים', srck_k_doc: 'דוקומנטרי', srck_k_sport: 'ספורט', srck_k_music: 'מוזיקה', srck_k_other: 'אחר',
      srck_c_type: 'סוג תוכן', srck_c_found: 'נמצאו בסך הכול', srck_c_avail: 'זמינים לשימוש', srck_once: 'כל פריט נספר בשורה אחת בלבד. כפילויות נספרות פעם אחת בזמינים.', srck_notest: 'לא נבדק', srck_about: 'כ-%s', srck_least: '%s לפחות',
      srck_titles: '%s שמות', srck_eps: '%s פרקים', srck_testline: 'נבדקו %s פריטים אקראיים: %s עובדים.', srck_unkline: 'עוד %s לא ניתנו לבדיקה מהדפדפן.', srck_notested: 'שום קישור לא נבדק, לכן אין מספר זמינים.',
      srck_full: 'נקראה כל הרשימה (%s פריטים).', srck_samp: 'נקרא מדגם של %s מתוך %s, מפוזר על כל ההיסטוריה. המספרים הם הערכה.', srck_part: 'הבדיקה לא הושלמה. אלה תוצאות חלקיות.',
      srck_h_types: 'מה יש במקור', srck_h_more: 'פרטים', srck_h_risk: 'סיכונים ודרישות', srck_h_un: 'מה לא נבדק', srck_h_score: 'ממה מורכב הציון', srck_h_end: 'מסקנה',
      srck_d_q: 'איכות (לפי שם הקובץ או גודל התמונה)', srck_d_a: 'שפת שמע (לפי השם)', srck_d_s: 'כתוביות (לפי השם)', srck_d_new: 'הפריט החדש ביותר', srck_d_rate: 'קצב עדכון', srck_rate: 'כ-%s בשבוע', srck_d_size: 'גודל קובץ', srck_size: 'מ-%s עד %s, אמצע %s',
      srck_d_mem: 'חברים', srck_d_users: 'משתמשים פעילים', srck_d_posts: 'פוסטים', srck_d_owner: 'בעלים', srck_own_v: 'מאומת על ידי %s', srck_own_u: 'לא ידוע, בלי סימן אימות', srck_own_me: 'ערוץ שלכם', srck_d_cmd: 'פקודות הבוט', srck_d_until: 'מנוי עד', srck_d_conn: 'חיבורים במקביל', srck_d_peers: 'משתפים כרגע',
      srck_d_guide: 'לוח שידורים', srck_guide: '%s ערוצים, עד %s', srck_unknown: 'לא ידוע',
      srck_b_dup: 'כפולים', srck_b_dead: 'לא עובדים, מתוך אלה שנבדקו', srck_b_fake: 'גודל לא סביר', srck_b_sample: 'טריילר או דוגמה', srck_b_password: 'ארכיון עם סיסמה', srck_b_archive: 'קובץ ארכיון', srck_b_notmedia: 'לא וידאו או שמע', srck_b_none: 'לא נמצאו קבצים פסולים', srck_spam: 'פרסומות: %s מתוך %s פוסטים (%s%)',
      srck_lic: 'רישוי', srck_lic_official: 'נראה כמפרסם רשמי או תוכן פתוח', srck_lic_reup: 'נראה כהעלאה חוזרת בלי רישיון', srck_lic_unknown: 'לא ידוע אם המפרסם מורשה',
      srck_lw_verified: 'יש סימן אימות', srck_lw_openlic: 'ל-%s מתוך %s פריטים יש רישיון פתוח', srck_lw_release: 'ל-%s מתוך %s קבצים שמות של עותקים מועתקים, ואין אימות', srck_lw_restream: '%s מתוך %s כתובות הן של שרתי הפצה חוזרת', srck_lw_panel: 'אי אפשר לאמת את הרישיון של ספק מסוג זה', srck_lw_none: 'אין אימות ואין סימן ברור',
      srck_g_scam: 'טלגרם סימן כהונאה', srck_g_fake: 'טלגרם סימן כמתחזה', srck_g_restricted: 'מוגבל בטלגרם', srck_g_scamtext: 'יש טקסטים שמתאימים להונאה', srck_g_adult: 'יש סימנים לתוכן למבוגרים', srck_g_danger: 'יש קבצי תוכנה. לא לפתוח', srck_g_system: 'בוט שירות, לא מקור תוכן', srck_g_none: 'לא נמצאו סימני הונאה',
      srck_n_pay: 'מוזכר תשלום', srck_n_join: 'דורש להצטרף לערוצים נוספים', srck_n_phone: 'מבקש מספר טלפון', srck_n_approval: 'דורש אישור מנהל', srck_n_config: 'דורש הגדרה באתר התוסף', srck_n_none: 'לא נמצאו דרישות',
      srck_u_invite: 'התוכן של קבוצה פרטית לא נראה לפני הצטרפות.', srck_u_bot: 'הבוט לא הופעל, ולכן התוכן שלו לא ידוע.', srck_u_botchat: 'נספר רק מה שכבר נמצא בצ\'אט שלכם עם הבוט.', srck_u_cors: 'חלק מהשרתים לא מרשים לדפדפן לבדוק.', srck_u_httponly: 'קישורי http לא נפתחים באתר מאובטח ולא נבדקו.', srck_u_local: 'כתובות ברשת הביתית לא נבדקו.',
      srck_u_busy: 'כל חיבורי המנוי תפוסים כרגע, לכן הזרמים לא נבדקו.', srck_u_xtseries: 'פרקי הסדרות לא נספרו, רק הסדרות.', srck_u_xtpart: 'השרת לא החזיר חלק מהרשימות.', srck_u_catalog: 'נספרו רק הדפים הראשונים של הקטלוגים.', srck_u_streamonly: 'לתוסף אין רשימה. הוא נשאל על כותרים מוכרים בלבד.', srck_u_nostreams: 'התוסף נותן מידע בלבד, בלי קישורים.', srck_u_torrents: 'קישורי טורנט ו-debrid לא נוגנו.',
      srck_u_dmfield: 'זמינות לפי התשובה של Dailymotion לכל סרטון. הניגון לא נבדק.', srck_u_torrentlist: 'רק רשימת הקבצים. שום דבר לא הורד.', srck_u_magnet: 'רשימת הקבצים של magnet נמצאת רק אצל המשתפים. מנוע הטורנטים כבוי או לא ענה.', srck_u_epgfile: 'לוח מקובץ פועל עד סגירת האפליקציה. להוספה קבועה צריך כתובת.', srck_u_ziplocked: 'ב-zip יש קבצים עם סיסמה. לא נקראו.', srck_u_zipother: 'קבצים אחרים ב-zip לא נקראו.', srck_u_cut: 'מקובץ נשמרים עד 3,000 פריטים.', srck_u_play: 'נבדקה תחילת הקבצים, לא הניגון המלא.', srck_u_rights: 'זכויות היוצרים של כל פריט.',
      srck_p_works: 'עובד', srck_p_speed: 'מהירות', srck_p_unique: 'לא קיים במקורות אחרים', srck_p_cover: 'כיסוי כותרים', srck_p_ready: 'קישורים מוכנים', srck_p_right: 'הכותר הנכון', srck_p_amount: 'כמות', srck_p_quality: 'איכות', srck_p_fresh: 'עדכניות', srck_p_clean: 'ניקיון', srck_p_trust: 'אמינות', srck_noscore: 'אין ציון: חסר מידע', srck_lowconf: 'ודאות נמוכה', srck_okconf: 'ודאות טובה',
      srck_v_add: 'מומלץ להוסיף', srck_v_warn: 'אפשר להוסיף, עם אזהרה', srck_v_no: 'לא מומלץ להוסיף',
      srck_w_good: 'הקישורים שנבדקו עובדים ולא נמצאה בעיה.', srck_w_abuse: 'נמצאו סימנים לתוכן פוגעני או למין בקטינים. הבדיקה נעצרה ואין הוספה.', srck_w_scam: 'טלגרם סימן את המקור כהונאה או כמתחזה.', srck_w_system: 'זה בוט שירות. הוא לא נכלל בחיפוש.', srck_w_restricted: 'המקור מוגבל בטלגרם.', srck_w_dead: 'שום קישור שנבדק לא עובד.', srck_w_nothing: 'לא נמצא תוכן שאפשר להשתמש בו.', srck_w_low: 'הציון נמוך.',
      srck_w_reup: 'נראה כתוכן שהועלה בלי רישיון.', srck_w_scamtext: 'יש טקסטים שמתאימים להונאה. לא לשלם ולא למסור פרטים.', srck_w_danger: 'יש במקור קבצי תוכנה. לא לפתוח אותם.', srck_w_adult: 'ייתכן תוכן למבוגרים.', srck_w_needs: 'למקור יש דרישות. קראו אותן לפני ההוספה.', srck_w_conf: 'לא היה מספיק מידע לבדיקה ודאית.', srck_w_mid: 'הציון בינוני.',
      srck_sum: '%s: %s פריטים, מהם %s זמינים.', srck_sum0: '%s. התוכן לא נספר.', srck_t_channel: 'ערוץ טלגרם', srck_t_group: 'קבוצת טלגרם', srck_t_bot: 'בוט טלגרם', srck_t_m3u: 'רשימת ערוצים', srck_t_xtream: 'מנוי Xtream', srck_t_xmltv: 'לוח שידורים', srck_t_stremio: 'תוסף Stremio', srck_t_youtube: 'YouTube', srck_t_dailymotion: 'Dailymotion', srck_t_archive: 'Internet Archive', srck_t_direct: 'קישור ישיר', srck_t_torrent: 'טורנט', srck_t_list: 'רשימת קישורים', srck_t_rss: 'פיד', srck_t_dir: 'תיקייה ברשת', srck_t_file: 'קובץ', srck_t_link: 'קישור',
      srck_add: 'הוספה', srck_addfix: 'השתקה והעברה לארכיון', srck_addask: 'בקשת הצטרפות', srck_have: 'כבר נמצא אצלכם.', srck_undo: 'ביטול ההוספה', srck_undo_q: 'לבטל את ההוספה?', srck_undo_leave: 'האפליקציה תצא מ"%s".', srck_undo_bot: 'הצ\'אט עם "%s" יימחק אצלכם.', srck_undo_back: 'ההשתקה והתיקייה של "%s" יחזרו למה שהיו.', srck_undo_src: '"%s" יוסר מהמקורות.', srck_undone: 'ההוספה בוטלה.', srck_retry: 'ניסיון נוסף', srck_noadd: 'פתחו בדיקה חוזרת כדי להוסיף.',
      srck_a_join: 'הצטרפות', srck_a_start: 'הפעלת הבוט', srck_a_mute: 'השתקה', srck_a_archive: 'העברה לארכיון', srck_a_verify: 'אימות מול טלגרם: חבר, מושתק, בארכיון', srck_a_pool: 'נמצא במאגר החיפוש של האפליקציה', srck_a_save: 'שמירה במקורות', srck_a_read: 'קריאה אמיתית דרך האפליקציה', srck_done: 'נוסף ונבדק.', srck_waiting: 'הבקשה נשלחה. אחרי אישור המנהל ההשתקה, הארכיון והבדיקה יושלמו לבד כשהאפליקציה פתוחה.', srck_pend: 'ממתינים לאישור מנהל', srck_approved: 'אושר ונוסף: %s',
      srck_e_type: 'לא זוהה מקור שאפשר לבדוק.', srck_e_addlist: 'קישור לתיקיית צ\'אטים. פתחו אותו בטלגרם והדביקו כאן ערוץ אחד.', srck_e_iauser: 'דף משתמש של archive.org לא ניתן לקריאה. הדביקו אוסף או פריט.', srck_e_server: 'שרת מדיה עם חשבון מוסיפים ב"מקורות שלי".', srck_e_person: 'זה אדם, לא ערוץ, קבוצה או בוט.', srck_e_nomatch: 'לא נמצאו התאמות.', srck_e_gone: 'לא נמצא, נמחק, או שהקישור פג.', srck_e_login: 'צריך להתחבר לטלגרם קודם.', srck_e_flood: 'טלגרם ביקש להמתין %s שניות.', srck_e_gap: 'הצטרפות אחת בכל פעם. נסו שוב בעוד %s שניות.', srck_e_danger: 'טלגרם הגביל את החשבון. ההוספות נעצרו ליממה. בדקו ב-SpamBot@.', srck_e_toomany: 'החשבון הגיע למספר הערוצים המרבי.',
      // 11.10.0: srck_e_badtorrent in Hebrew / Russian ('torrent' was left in English; the app says טורנט / торрент everywhere else)
      srck_e_cancel: 'הבדיקה נעצרה.', srck_e_mixed: 'כתובת http לא ניתנת לקריאה באתר מאובטח. נסו https, או בחרו את הרשימה כקובץ.', srck_e_blocked: 'השרת לא מרשה לדפדפן לקרוא או שאינו זמין. אפשר לשמור את הרשימה ולבחור אותה כקובץ.', srck_e_http: 'השרת החזיר שגיאה %s.', srck_e_timeout: 'השרת לא ענה בזמן.', srck_e_net: 'אין תשובה מהרשת.', srck_e_big: 'הקובץ גדול מדי (עד 40MB).', srck_e_bomb: 'הקובץ הדחוס מתנפח באופן חשוד. נעצר.', srck_e_badzip: 'קובץ zip לא תקין.', srck_e_zipempty: 'אין ב-zip רשימות שאפשר לקרוא.', srck_e_ziplocked: 'ה-zip מוגן בסיסמה.', srck_e_badtorrent: 'קובץ טורנט לא תקין.', srck_e_badjson: 'השרת החזיר תשובה לא תקינה.', srck_e_manifestfile: 'לתוסף Stremio צריך כתובת, לא קובץ.', srck_e_xtauth: 'המנוי לא פעיל או שהפרטים שגויים.', srck_e_ytkey: 'קריאת YouTube דורשת מפתח או שרת עזר במסך "שירותים".', srck_e_rpc: 'טלגרם החזיר שגיאה: %s', srck_e_stop: 'התוכן נחסם.', srck_e_busy: 'הוספה אחרת עדיין רצה.',
      srck_e_v_member: 'טלגרם עדיין לא מציג חברות', srck_e_v_mute: 'טלגרם מציג שהצ\'אט לא מושתק', srck_e_v_folder: 'טלגרם מציג שהצ\'אט לא בארכיון', srck_e_v_pool: 'לא נמצא במאגר החיפוש', srck_e_v_system: 'בוט שירות לא נכלל בחיפוש', srck_e_v_read: 'נשמר, אבל הקריאה דרך האפליקציה נכשלה', srck_e_full: 'רשימת המקורות מלאה', srck_l_he: 'עברית', srck_l_en: 'אנגלית', srck_l_ru: 'רוסית'},
    en: {srck_lic_open: 'The uploader declares an open licence. The claim was not verified', srck_u_dmid: 'Dailymotion does not play here without a business Player ID, so there is no available number.', srck_u_iakind: 'archive.org does not tell films from clips. Only an item as long as a film counts as a film.', srck_e_v_off: 'Searching this chat is switched off', srck_e_v_bots: 'Searching bots is switched off in the settings', srck_e_v_guard: 'The app never writes by itself to this kind of bot (payment, sign-in, service or verified)', srck_e_v_unsure: 'Not yet seen to be a film bot, so the search does not write to it', srck_few: '%s of %s tested work. Too few for an estimate', srck_sumpart: '%s: %s items. Available: %s, without types that had too few tests.', srck_addon: 'Checked as in "My sources": %s',
      srck_title: 'Source checker', srck_intro: 'Paste or type a source you have, or pick a file. The check only reads: it never joins, starts a bot or downloads. Adding happens after the report, when you press.',
      srck_ph: 'Name, @name, link, list address, magnet', srck_go: 'Check', srck_paste: 'Paste', srck_file: 'Pick a file', srck_cancel: 'Stop', srck_again: 'Check again', srck_last: 'Recent checks', srck_clear: 'Clear the list',
      srck_choose: '%s matches. Choose what to check', srck_mine: 'already yours', srck_verified: 'verified', srck_scam: 'marked as scam',
      srck_s_detect: 'Recognising the source', srck_s_about: 'Reading details and posts', srck_s_count: 'Counting files', srck_s_fetch: 'Reading the source', srck_s_read: 'Reading the list', srck_s_test: 'Testing a random sample', srck_s_wait: 'Telegram asked to wait %s seconds. It goes on by itself',
      srck_k_film: 'Films', srck_k_series: 'Series', srck_k_live: 'TV channels', srck_k_radio: 'Radio', srck_k_kids: 'Kids', srck_k_doc: 'Documentaries', srck_k_sport: 'Sport', srck_k_music: 'Music', srck_k_other: 'Other',
      srck_c_type: 'Content type', srck_c_found: 'Found in total', srck_c_avail: 'Available to use', srck_once: 'Every item is counted in one row only. Duplicates count once under available.', srck_notest: 'not tested', srck_about: 'about %s', srck_least: 'at least %s',
      srck_titles: '%s titles', srck_eps: '%s episodes', srck_testline: '%s random items tested: %s work.', srck_unkline: 'Another %s could not be tested from the browser.', srck_notested: 'No link was tested, so there is no available number.',
      srck_full: 'The whole list was read (%s items).', srck_samp: 'A sample of %s out of %s was read, spread over the whole history. The numbers are an estimate.', srck_part: 'The check did not finish. These are partial results.',
      srck_h_types: 'What is in the source', srck_h_more: 'Details', srck_h_risk: 'Risks and requirements', srck_h_un: 'What was not checked', srck_h_score: 'How the score is made', srck_h_end: 'Conclusion',
      srck_d_q: 'Quality (by file name or picture size)', srck_d_a: 'Sound language (by name)', srck_d_s: 'Subtitles (by name)', srck_d_new: 'Newest item', srck_d_rate: 'Update rate', srck_rate: 'about %s a week', srck_d_size: 'File size', srck_size: '%s to %s, middle %s',
      srck_d_mem: 'Members', srck_d_users: 'Active users', srck_d_posts: 'Posts', srck_d_owner: 'Owner', srck_own_v: 'verified by %s', srck_own_u: 'unknown, no verified mark', srck_own_me: 'your own channel', srck_d_cmd: 'Bot commands', srck_d_until: 'Subscription until', srck_d_conn: 'Connections at once', srck_d_peers: 'Sharing now',
      srck_d_guide: 'TV guide', srck_guide: '%s channels, until %s', srck_unknown: 'unknown',
      srck_b_dup: 'duplicates', srck_b_dead: 'not working, among those tested', srck_b_fake: 'impossible size', srck_b_sample: 'trailer or sample', srck_b_password: 'archive with a password', srck_b_archive: 'archive file', srck_b_notmedia: 'not video or sound', srck_b_none: 'No bad files found', srck_spam: 'Adverts: %s of %s posts (%s%)',
      srck_lic: 'Licence', srck_lic_official: 'Looks like an official publisher or open content', srck_lic_reup: 'Looks like an unlicensed re-upload', srck_lic_unknown: 'Unknown whether the publisher is licensed',
      srck_lw_verified: 'it carries a verified mark', srck_lw_openlic: '%s of %s items have an open licence', srck_lw_release: '%s of %s files carry copied-release names, and there is no verified mark', srck_lw_restream: '%s of %s addresses belong to restream servers', srck_lw_panel: 'the licence of this kind of provider cannot be verified', srck_lw_none: 'no verified mark and no clear sign',
      srck_g_scam: 'Telegram marked it as a scam', srck_g_fake: 'Telegram marked it as fake', srck_g_restricted: 'Restricted by Telegram', srck_g_scamtext: 'Some texts match known scams', srck_g_adult: 'Signs of adult content', srck_g_danger: 'Contains program files. Do not open them', srck_g_system: 'A service bot, not a content source', srck_g_none: 'No scam signs found',
      srck_n_pay: 'Payment is mentioned', srck_n_join: 'Requires joining other channels', srck_n_phone: 'Asks for a phone number', srck_n_approval: 'Needs an admin\'s approval', srck_n_config: 'Needs to be set up on the add-on\'s site', srck_n_none: 'No requirements found',
      srck_u_invite: 'The content of a private group is not visible before joining.', srck_u_bot: 'The bot was not started, so its content is unknown.', srck_u_botchat: 'Only what is already in your chat with the bot was counted.', srck_u_cors: 'Some servers do not let a browser test them.', srck_u_httponly: 'http links do not open on a secure site and were not tested.', srck_u_local: 'Home network addresses were not tested.',
      srck_u_busy: 'All connections of the subscription are in use, so streams were not tested.', srck_u_xtseries: 'Series were counted, not their episodes.', srck_u_xtpart: 'The server did not return some of the lists.', srck_u_catalog: 'Only the first pages of the catalogs were counted.', srck_u_streamonly: 'The add-on has no list. It was asked about known titles only.', srck_u_nostreams: 'The add-on gives information only, no links.', srck_u_torrents: 'Torrent and debrid links were not played.',
      srck_u_dmfield: 'Availability is Dailymotion\'s own answer for every video. Playing was not tested.', srck_u_torrentlist: 'Only the file list. Nothing was downloaded.', srck_u_magnet: 'A magnet\'s file list is held only by those who share it. The torrent engine is off or did not answer.', srck_u_epgfile: 'A guide from a file works until the app closes. Adding for good needs an address.', srck_u_ziplocked: 'The zip has files with a password. They were not read.', srck_u_zipother: 'Other files in the zip were not read.', srck_u_cut: 'Up to 3,000 items are kept from a file.', srck_u_play: 'The start of the files was tested, not full playback.', srck_u_rights: 'The copyright of each item.',
      srck_p_works: 'Works', srck_p_speed: 'Speed', srck_p_unique: 'Not in other sources', srck_p_cover: 'Titles covered', srck_p_ready: 'Links ready', srck_p_right: 'Right title', srck_p_amount: 'Amount', srck_p_quality: 'Quality', srck_p_fresh: 'Freshness', srck_p_clean: 'Cleanliness', srck_p_trust: 'Trust', srck_noscore: 'No score: not enough is known', srck_lowconf: 'Low confidence', srck_okconf: 'Good confidence',
      srck_v_add: 'Recommended to add', srck_v_warn: 'Can be added, with a warning', srck_v_no: 'Not recommended to add',
      srck_w_good: 'The tested links work and no problem was found.', srck_w_abuse: 'Signs of abusive content or of sexualised minors. The check stopped and it cannot be added.', srck_w_scam: 'Telegram marked this source as a scam or a fake.', srck_w_system: 'This is a service bot. It is not part of the search.', srck_w_restricted: 'The source is restricted by Telegram.', srck_w_dead: 'None of the tested links works.', srck_w_nothing: 'No usable content was found.', srck_w_low: 'The score is low.',
      srck_w_reup: 'It looks like content uploaded without a licence.', srck_w_scamtext: 'Some texts match known scams. Do not pay or share details.', srck_w_danger: 'The source has program files. Do not open them.', srck_w_adult: 'It may contain adult content.', srck_w_needs: 'The source has requirements. Read them before adding.', srck_w_conf: 'There was not enough information for a sure answer.', srck_w_mid: 'The score is average.',
      srck_sum: '%s: %s items, %s of them available.', srck_sum0: '%s. The content was not counted.', srck_t_channel: 'Telegram channel', srck_t_group: 'Telegram group', srck_t_bot: 'Telegram bot', srck_t_m3u: 'Channel list', srck_t_xtream: 'Xtream subscription', srck_t_xmltv: 'TV guide', srck_t_stremio: 'Stremio add-on', srck_t_youtube: 'YouTube', srck_t_dailymotion: 'Dailymotion', srck_t_archive: 'Internet Archive', srck_t_direct: 'Direct link', srck_t_torrent: 'Torrent', srck_t_list: 'Link list', srck_t_rss: 'Feed', srck_t_dir: 'Web folder', srck_t_file: 'File', srck_t_link: 'Link',
      srck_add: 'Add', srck_addfix: 'Mute and archive', srck_addask: 'Ask to join', srck_have: 'You already have it.', srck_undo: 'Undo adding', srck_undo_q: 'Undo adding?', srck_undo_leave: 'The app will leave "%s".', srck_undo_bot: 'Your chat with "%s" will be deleted on your side.', srck_undo_back: 'The sound and folder of "%s" go back to what they were.', srck_undo_src: '"%s" will be removed from the sources.', srck_undone: 'Adding was undone.', srck_retry: 'Try again', srck_noadd: 'Check it again to add it.',
      srck_a_join: 'Join', srck_a_start: 'Start the bot', srck_a_mute: 'Mute', srck_a_archive: 'Move to the archive', srck_a_verify: 'Confirmed by Telegram: member, muted, archived', srck_a_pool: 'Found in the app\'s search pool', srck_a_save: 'Save to the sources', srck_a_read: 'A real read through the app', srck_done: 'Added and checked.', srck_waiting: 'The request was sent. Once an admin approves, muting, archiving and the checks finish by themselves while the app is open.', srck_pend: 'Waiting for an admin', srck_approved: 'Approved and added: %s',
      srck_e_type: 'No source that can be checked was recognised.', srck_e_addlist: 'This is a link to a chat folder. Open it in Telegram and paste one channel here.', srck_e_iauser: 'An archive.org user page cannot be read. Paste a collection or an item.', srck_e_server: 'A media server with an account is added in "My sources".', srck_e_person: 'This is a person, not a channel, group or bot.', srck_e_nomatch: 'No matches.', srck_e_gone: 'Not found, deleted, or the link expired.', srck_e_login: 'Sign in to Telegram first.', srck_e_flood: 'Telegram asked to wait %s seconds.', srck_e_gap: 'One join at a time. Try again in %s seconds.', srck_e_danger: 'Telegram limited the account. Adding stopped for a day. Check @SpamBot.', srck_e_toomany: 'The account reached its channel limit.',
      srck_e_cancel: 'The check was stopped.', srck_e_mixed: 'An http address cannot be read on a secure site. Try https, or pick the list as a file.', srck_e_blocked: 'The server does not let a browser read it, or it is down. You can save the list and pick it as a file.', srck_e_http: 'The server answered with error %s.', srck_e_timeout: 'The server did not answer in time.', srck_e_net: 'No answer from the network.', srck_e_big: 'The file is too large (up to 40 MB).', srck_e_bomb: 'The compressed file grows suspiciously. Stopped.', srck_e_badzip: 'The zip file is not valid.', srck_e_zipempty: 'The zip has no lists that can be read.', srck_e_ziplocked: 'The zip has a password.', srck_e_badtorrent: 'The torrent file is not valid.', srck_e_badjson: 'The server gave an answer that is not valid.', srck_e_manifestfile: 'A Stremio add-on needs an address, not a file.', srck_e_xtauth: 'The subscription is not active or the details are wrong.', srck_e_ytkey: 'Reading YouTube needs a key or a helper, set under "Services".', srck_e_rpc: 'Telegram answered with an error: %s', srck_e_stop: 'The content is blocked.', srck_e_busy: 'Another add is still running.',
      srck_e_v_member: 'Telegram does not show membership yet', srck_e_v_mute: 'Telegram shows the chat is not muted', srck_e_v_folder: 'Telegram shows the chat is not archived', srck_e_v_pool: 'Not found in the search pool', srck_e_v_system: 'A service bot is not part of the search', srck_e_v_read: 'Saved, but the read through the app failed', srck_e_full: 'The source list is full', srck_l_he: 'Hebrew', srck_l_en: 'English', srck_l_ru: 'Russian'},
    ru: {srck_lic_open: 'Загрузивший заявляет открытую лицензию. Это не проверено', srck_u_dmid: 'Dailymotion не воспроизводится здесь без бизнес-Player ID, поэтому числа доступных нет.', srck_u_iakind: 'archive.org не отличает фильмы от роликов. Фильмом считается только видео длиной с фильм.', srck_e_v_off: 'Поиск в этом чате выключен', srck_e_v_bots: 'Поиск в ботах выключен в настройках', srck_e_v_guard: 'Приложение само не пишет таким ботам (оплата, вход, сервис или подтверждённый)', srck_e_v_unsure: 'Пока не видно, что это бот с фильмами, поэтому поиск ему не пишет', srck_few: 'работают %s из %s проверенных. Мало для оценки', srck_sumpart: '%s: элементов %s. Доступно: %s, без типов, где мало проверок.', srck_addon: 'Проверено как в «Моих источниках»: %s',
      srck_title: 'Проверка источника', srck_intro: 'Вставьте или введите свой источник либо выберите файл. Проверка только читает: не вступает, не запускает бота и не скачивает. Добавление только после отчёта, по вашему нажатию.',
      srck_ph: 'Имя, @имя, ссылка, адрес списка, magnet', srck_go: 'Проверить', srck_paste: 'Вставить', srck_file: 'Выбрать файл', srck_cancel: 'Остановить', srck_again: 'Проверить снова', srck_last: 'Последние проверки', srck_clear: 'Очистить список',
      srck_choose: 'Совпадений: %s. Выберите, что проверить', srck_mine: 'уже у вас', srck_verified: 'подтверждён', srck_scam: 'отмечен как мошенник',
      srck_s_detect: 'Определяю источник', srck_s_about: 'Читаю описание и посты', srck_s_count: 'Считаю файлы', srck_s_fetch: 'Читаю источник', srck_s_read: 'Читаю список', srck_s_test: 'Проверяю случайную выборку', srck_s_wait: 'Telegram просит подождать %s с. Продолжится само',
      srck_k_film: 'Фильмы', srck_k_series: 'Сериалы', srck_k_live: 'Телеканалы', srck_k_radio: 'Радио', srck_k_kids: 'Детям', srck_k_doc: 'Документальные', srck_k_sport: 'Спорт', srck_k_music: 'Музыка', srck_k_other: 'Другое',
      srck_c_type: 'Тип', srck_c_found: 'Всего найдено', srck_c_avail: 'Доступно', srck_once: 'Каждый элемент считается только в одной строке. Дубликаты в доступных считаются один раз.', srck_notest: 'не проверено', srck_about: 'около %s', srck_least: 'не менее %s',
      srck_titles: 'названий: %s', srck_eps: 'серий: %s', srck_testline: 'Проверено случайных: %s, работают: %s.', srck_unkline: 'Ещё %s нельзя проверить из браузера.', srck_notested: 'Ни одна ссылка не проверена, поэтому числа доступных нет.',
      srck_full: 'Прочитан весь список (%s).', srck_samp: 'Прочитана выборка %s из %s по всей истории. Числа приблизительные.', srck_part: 'Проверка не завершена. Это частичный результат.',
      srck_h_types: 'Что есть в источнике', srck_h_more: 'Подробности', srck_h_risk: 'Риски и требования', srck_h_un: 'Что не проверено', srck_h_score: 'Из чего состоит оценка', srck_h_end: 'Вывод',
      srck_d_q: 'Качество (по имени или размеру кадра)', srck_d_a: 'Язык звука (по имени)', srck_d_s: 'Субтитры (по имени)', srck_d_new: 'Самое новое', srck_d_rate: 'Обновления', srck_rate: 'около %s в неделю', srck_d_size: 'Размер файла', srck_size: 'от %s до %s, середина %s',
      srck_d_mem: 'Участники', srck_d_users: 'Активные пользователи', srck_d_posts: 'Посты', srck_d_owner: 'Владелец', srck_own_v: 'подтверждён: %s', srck_own_u: 'неизвестен, отметки нет', srck_own_me: 'ваш канал', srck_d_cmd: 'Команды бота', srck_d_until: 'Подписка до', srck_d_conn: 'Одновременных подключений', srck_d_peers: 'Раздают сейчас',
      srck_d_guide: 'Телепрограмма', srck_guide: 'каналов: %s, до %s', srck_unknown: 'неизвестно',
      srck_b_dup: 'дубликаты', srck_b_dead: 'не работают, из проверенных', srck_b_fake: 'невозможный размер', srck_b_sample: 'трейлер или отрывок', srck_b_password: 'архив с паролем', srck_b_archive: 'архив', srck_b_notmedia: 'не видео и не звук', srck_b_none: 'Плохих файлов не найдено', srck_spam: 'Реклама: %s из %s постов (%s%)',
      srck_lic: 'Лицензия', srck_lic_official: 'Похоже на официального издателя или открытый контент', srck_lic_reup: 'Похоже на перезалив без лицензии', srck_lic_unknown: 'Неизвестно, есть ли лицензия',
      srck_lw_verified: 'есть отметка подтверждения', srck_lw_openlic: 'у %s из %s открытая лицензия', srck_lw_release: 'у %s из %s файлов имена скопированных релизов, отметки нет', srck_lw_restream: '%s из %s адресов ведут на серверы ретрансляции', srck_lw_panel: 'лицензию такого поставщика проверить нельзя', srck_lw_none: 'нет отметки и явных признаков',
      srck_g_scam: 'Telegram отметил как мошенника', srck_g_fake: 'Telegram отметил как подделку', srck_g_restricted: 'Ограничен в Telegram', srck_g_scamtext: 'Есть тексты, похожие на мошенничество', srck_g_adult: 'Признаки контента для взрослых', srck_g_danger: 'Есть программы. Не открывайте их', srck_g_system: 'Служебный бот, не источник', srck_g_none: 'Признаков мошенничества не найдено',
      srck_n_pay: 'Упоминается оплата', srck_n_join: 'Требует вступить в другие каналы', srck_n_phone: 'Просит номер телефона', srck_n_approval: 'Нужно одобрение администратора', srck_n_config: 'Нужна настройка на сайте дополнения', srck_n_none: 'Требований не найдено',
      srck_u_invite: 'Содержимое закрытой группы не видно до вступления.', srck_u_bot: 'Бот не запускался, поэтому его содержимое неизвестно.', srck_u_botchat: 'Посчитано только то, что уже есть в вашем чате с ботом.', srck_u_cors: 'Некоторые серверы не дают браузеру проверить.', srck_u_httponly: 'Ссылки http не открываются на защищённом сайте и не проверены.', srck_u_local: 'Адреса домашней сети не проверялись.',
      srck_u_busy: 'Все подключения подписки заняты, потоки не проверены.', srck_u_xtseries: 'Посчитаны сериалы, а не серии.', srck_u_xtpart: 'Сервер не отдал часть списков.', srck_u_catalog: 'Посчитаны только первые страницы каталогов.', srck_u_streamonly: 'У дополнения нет списка. Его спросили только об известных названиях.', srck_u_nostreams: 'Дополнение даёт только сведения, без ссылок.', srck_u_torrents: 'Торренты и debrid не воспроизводились.',
      srck_u_dmfield: 'Доступность по ответу Dailymotion для каждого видео. Воспроизведение не проверено.', srck_u_torrentlist: 'Только список файлов. Ничего не скачано.', srck_u_magnet: 'Список файлов magnet есть только у раздающих. Торрент-движок выключен или не ответил.', srck_u_epgfile: 'Программа из файла работает до закрытия приложения. Для постоянной нужен адрес.', srck_u_ziplocked: 'В zip есть файлы с паролем. Они не прочитаны.', srck_u_zipother: 'Другие файлы в zip не прочитаны.', srck_u_cut: 'Из файла сохраняется до 3000 элементов.', srck_u_play: 'Проверено начало файлов, не полное воспроизведение.', srck_u_rights: 'Авторские права на каждый элемент.',
      srck_p_works: 'Работает', srck_p_speed: 'Скорость', srck_p_unique: 'Нет в других источниках', srck_p_cover: 'Охват названий', srck_p_ready: 'Готовые ссылки', srck_p_right: 'То самое название', srck_p_amount: 'Количество', srck_p_quality: 'Качество', srck_p_fresh: 'Свежесть', srck_p_clean: 'Чистота', srck_p_trust: 'Доверие', srck_noscore: 'Без оценки: мало данных', srck_lowconf: 'Низкая уверенность', srck_okconf: 'Хорошая уверенность',
      srck_v_add: 'Рекомендуется добавить', srck_v_warn: 'Можно добавить, с предупреждением', srck_v_no: 'Не рекомендуется добавлять',
      srck_w_good: 'Проверенные ссылки работают, проблем не найдено.', srck_w_abuse: 'Признаки насилия или сексуализации детей. Проверка остановлена, добавить нельзя.', srck_w_scam: 'Telegram отметил источник как мошенника или подделку.', srck_w_system: 'Это служебный бот. Он не входит в поиск.', srck_w_restricted: 'Источник ограничен в Telegram.', srck_w_dead: 'Ни одна проверенная ссылка не работает.', srck_w_nothing: 'Пригодного содержимого не найдено.', srck_w_low: 'Низкая оценка.',
      srck_w_reup: 'Похоже на контент, выложенный без лицензии.', srck_w_scamtext: 'Есть тексты, похожие на мошенничество. Не платите и не давайте данных.', srck_w_danger: 'В источнике есть программы. Не открывайте их.', srck_w_adult: 'Возможен контент для взрослых.', srck_w_needs: 'У источника есть требования. Прочитайте их.', srck_w_conf: 'Мало данных для уверенного ответа.', srck_w_mid: 'Средняя оценка.',
      srck_sum: '%s: элементов %s, доступно %s.', srck_sum0: '%s. Содержимое не посчитано.', srck_t_channel: 'Канал Telegram', srck_t_group: 'Группа Telegram', srck_t_bot: 'Бот Telegram', srck_t_m3u: 'Список каналов', srck_t_xtream: 'Подписка Xtream', srck_t_xmltv: 'Телепрограмма', srck_t_stremio: 'Дополнение Stremio', srck_t_youtube: 'YouTube', srck_t_dailymotion: 'Dailymotion', srck_t_archive: 'Internet Archive', srck_t_direct: 'Прямая ссылка', srck_t_torrent: 'Торрент', srck_t_list: 'Список ссылок', srck_t_rss: 'Лента', srck_t_dir: 'Папка в сети', srck_t_file: 'Файл', srck_t_link: 'Ссылка',
      srck_add: 'Добавить', srck_addfix: 'Без звука и в архив', srck_addask: 'Попросить вступить', srck_have: 'Уже есть у вас.', srck_undo: 'Отменить добавление', srck_undo_q: 'Отменить добавление?', srck_undo_leave: 'Приложение выйдет из «%s».', srck_undo_bot: 'Чат с «%s» будет удалён у вас.', srck_undo_back: 'Звук и папка «%s» станут прежними.', srck_undo_src: '«%s» будет удалён из источников.', srck_undone: 'Добавление отменено.', srck_retry: 'Повторить', srck_noadd: 'Проверьте снова, чтобы добавить.',
      srck_a_join: 'Вступление', srck_a_start: 'Запуск бота', srck_a_mute: 'Без звука', srck_a_archive: 'В архив', srck_a_verify: 'Подтверждено Telegram: участник, без звука, в архиве', srck_a_pool: 'Есть в поиске приложения', srck_a_save: 'Сохранение в источниках', srck_a_read: 'Настоящее чтение через приложение', srck_done: 'Добавлено и проверено.', srck_waiting: 'Запрос отправлен. После одобрения звук, архив и проверка завершатся сами, пока приложение открыто.', srck_pend: 'Ждут администратора', srck_approved: 'Одобрено и добавлено: %s',
      srck_e_type: 'Источник не распознан.', srck_e_addlist: 'Это ссылка на папку чатов. Откройте её в Telegram и вставьте один канал.', srck_e_iauser: 'Страницу пользователя archive.org прочитать нельзя. Вставьте коллекцию или элемент.', srck_e_server: 'Медиасервер с аккаунтом добавляется в «Моих источниках».', srck_e_person: 'Это человек, а не канал, группа или бот.', srck_e_nomatch: 'Совпадений нет.', srck_e_gone: 'Не найдено, удалено или ссылка устарела.', srck_e_login: 'Сначала войдите в Telegram.', srck_e_flood: 'Telegram просит подождать %s с.', srck_e_gap: 'По одному вступлению. Повторите через %s с.', srck_e_danger: 'Telegram ограничил аккаунт. Добавление остановлено на сутки. Проверьте @SpamBot.', srck_e_toomany: 'Достигнут предел каналов аккаунта.',
      srck_e_cancel: 'Проверка остановлена.', srck_e_mixed: 'Адрес http нельзя прочитать на защищённом сайте. Попробуйте https или выберите список файлом.', srck_e_blocked: 'Сервер не даёт браузеру читать или недоступен. Можно сохранить список и выбрать его файлом.', srck_e_http: 'Сервер ответил ошибкой %s.', srck_e_timeout: 'Сервер не ответил вовремя.', srck_e_net: 'Сеть не отвечает.', srck_e_big: 'Файл слишком большой (до 40 МБ).', srck_e_bomb: 'Сжатый файл подозрительно растёт. Остановлено.', srck_e_badzip: 'Неверный файл zip.', srck_e_zipempty: 'В zip нет читаемых списков.', srck_e_ziplocked: 'Zip защищён паролем.', srck_e_badtorrent: 'Неверный торрент-файл.', srck_e_badjson: 'Сервер дал неверный ответ.', srck_e_manifestfile: 'Для Stremio нужен адрес, а не файл.', srck_e_xtauth: 'Подписка не активна или данные неверны.', srck_e_ytkey: 'Для чтения YouTube нужен ключ или помощник в «Сервисах».', srck_e_rpc: 'Ошибка Telegram: %s', srck_e_stop: 'Содержимое заблокировано.', srck_e_busy: 'Другое добавление ещё идёт.',
      srck_e_v_member: 'Telegram пока не показывает участие', srck_e_v_mute: 'Telegram показывает, что звук включён', srck_e_v_folder: 'Telegram показывает, что чат не в архиве', srck_e_v_pool: 'Нет в поиске приложения', srck_e_v_system: 'Служебный бот не входит в поиск', srck_e_v_read: 'Сохранено, но чтение через приложение не удалось', srck_e_full: 'Список источников полон', srck_l_he: 'иврит', srck_l_en: 'английский', srck_l_ru: 'русский'},
  });
  TN.i18n.add({
    he: {srck_sumnt: '%s: %s פריטים. עוד לא נבדקו, ולכן אין מספר זמינים.', srck_p_users: 'פופולריות', srck_p_info: 'פרטי הבוט', srck_nobot: 'לא נבדק: הבוט לא הופעל', srck_nologin: 'לא נבדק: דרושה התחברות לטלגרם', srck_needlogin: 'נקרא רק הדף הציבורי של t.me, בלי התחברות. כדי לבדוק גם קבצים, תיאור מלא ופקודות, התחברו לטלגרם. הבדיקה רק קוראת: היא לא מצטרפת ולא מפעילה בוט.', srck_ment: '%s פוסטים ציבוריים מזכירים את הבוט, ב-%s ערוצים', srck_d_ment: 'אזכורים ברשת', srck_d_cnt: 'לפי מונה הערוץ', srck_c_video: '%s סרטונים', srck_c_file: '%s קבצים', srck_c_music: '%s קטעי שמע', srck_u_nodesc: 'לבוט אין תיאור ציבורי ואין פקודות מוגדרות, ולכן אין ממה לשפוט את התוכן שלו.', srck_u_login: 'בלי התחברות לטלגרם לא נבדקו קבצים, ולכן אין מספר זמינים.', srck_u_pub: 'הוצגו נתוני הדף הציבורי של t.me ו-20 הפוסטים האחרונים בלבד.', srck_u_pubblock: 'הדפדפן לא יכול לקרוא את t.me בלי העוזר.', srck_e_pubfail: 'דף t.me לא נקרא', srck_loginbtn: 'התחברות לטלגרם', srck_notrust: 'אין סימן אימות', srck_nopub: 'אין נתון ציבורי', srck_samppub: 'נקראו %s הפריטים האחרונים מתוך %s. המספרים הם הערכה.', srck_u_pubbot: 'הוצגו נתוני הדף הציבורי של t.me בלבד.', srck_u_nodesc1: 'לבוט אין תיאור ציבורי.', srck_u_namelogin: 'חיפוש לפי שם פועל רק אחרי התחברות לטלגרם. בלי התחברות אפשר לבדוק @שם או קישור t.me.',},
    en: {srck_sumnt: '%s: %s items. None was tested yet, so there is no available number.', srck_p_users: 'Popularity', srck_p_info: 'Bot details', srck_nobot: 'Not checked: the bot was not started', srck_nologin: 'Not checked: needs a Telegram login', srck_needlogin: 'Only the public t.me page was read, without a login. To check files, the full description and commands as well, sign in to Telegram. The check only reads: it never joins and never starts a bot.', srck_ment: '%s public posts mention the bot, in %s channels', srck_d_ment: 'Mentions', srck_d_cnt: 'By the channel counters', srck_c_video: '%s videos', srck_c_file: '%s files', srck_c_music: '%s audio clips', srck_u_nodesc: 'The bot has no public description and no commands, so there is nothing to judge its content by.', srck_u_login: 'Without a Telegram login no files were tested, so there is no available number.', srck_u_pub: 'Only the public t.me page and its last 20 posts were used.', srck_u_pubblock: 'The browser cannot read t.me without the helper.', srck_e_pubfail: 'The t.me page could not be read', srck_loginbtn: 'Sign in to Telegram', srck_notrust: 'No verified badge', srck_nopub: 'No public figure', srck_samppub: 'The last %s items out of %s were read. The numbers are an estimate.', srck_u_pubbot: 'Only the public t.me page was used.', srck_u_nodesc1: 'The bot has no public description.', srck_u_namelogin: 'Searching by name works only after signing in to Telegram. Without a login you can check an @name or a t.me link.',},
    ru: {srck_sumnt: '%s: элементов %s. Пока не проверены, поэтому числа доступных нет.', srck_p_users: 'Популярность', srck_p_info: 'Данные бота', srck_nobot: 'Не проверено: бот не запускался', srck_nologin: 'Не проверено: нужен вход в Telegram', srck_needlogin: 'Прочитана только публичная страница t.me, без входа. Чтобы проверить файлы, полное описание и команды, войдите в Telegram. Проверка только читает: не вступает и не запускает бота.', srck_ment: 'Публичных постов с упоминанием бота: %s, каналов: %s', srck_d_ment: 'Упоминания', srck_d_cnt: 'По счётчикам канала', srck_c_video: 'видео: %s', srck_c_file: 'файлов: %s', srck_c_music: 'аудио: %s', srck_u_nodesc: 'У бота нет публичного описания и команд, поэтому его содержимое оценить не по чему.', srck_u_login: 'Без входа в Telegram файлы не проверялись, поэтому числа доступных нет.', srck_u_pub: 'Использованы только публичная страница t.me и 20 последних постов.', srck_u_pubblock: 'Браузер не может прочитать t.me без помощника.', srck_e_pubfail: 'Страницу t.me не удалось прочитать', srck_loginbtn: 'Войти в Telegram', srck_notrust: 'Нет значка подтверждения', srck_nopub: 'Нет открытых данных', srck_samppub: 'Прочитаны последние %s из %s. Числа приблизительные.', srck_u_pubbot: 'Использована только публичная страница t.me.', srck_u_nodesc1: 'У бота нет публичного описания.', srck_u_namelogin: 'Поиск по названию работает только после входа в Telegram. Без входа можно проверить @имя или ссылку t.me.',},
  });
  const str = (v) => (v == null ? '' : String(v));
  const t = (k, ...a) => TN.t('srck_' + k, ...a), fmt = (n) => (TN.fmtNum ? TN.fmtNum(n) : String(n));
  const date = (s) => new Date(s * 1000).toLocaleDateString(TN.locale ? TN.locale() : undefined);
  const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
  const sizeText = (b) => '⁨' + (b >= 1 << 30 ? (b / (1 << 30)).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1048576)) + ' MB') + '⁩';
  const errText = (x) => { const c = str(x.code || x.sc || 'net'), v = t('e_' + c, c === 'rpc' ? str(x.raw).slice(0, 80) : fmt(x.seconds || 0)); return /^srck_/.test(v) || !v ? str(x.raw || c).slice(0, 120) : v; };

  // ---------------------------------------------------------------- the app behind the engine
  const REPORTS = 'srccheck_reports';
  let engP = null, E = null;
  const engine = () => engP || (engP = (async () => {
    await TN.loadScript('srcstat.js'); await TN.loadScript('srcscan.js');
    await Promise.all(['matcher', 'mysources', 'yt', 'iptv'].map((m) => TN.load(m)));
    const MS = root.TNMySrc, [Y, IL] = await Promise.all([TN.provider('yt'), TN.provider('iptv_lib')]);
    const mine = () => TN.provider('mysrc');
    // the same source = the same address and, at a panel, the same account (Live keeps one list per address: another key replaces, undo gives it back); a file = the same rows
    const toks = () => { const v = TN.get('mysrc_tokens', {}); return v && typeof v === 'object' ? v : {}; }, links = (l) => JSON.stringify((l || []).map((x) => x.url));
    const same = (M, A) => M.list().find((e) => {
      if (e.type !== A.det.type) return false;
      if (A.det.rows) return links(e.rows) === links(A.det.rows);
      if (M.normUrl(e.url) !== M.normUrl(M.stripSecrets(A.det.url))) return false;
      const a = M.tokenOf(A.det), b = toks()[e.id];
      return a && a.user ? !!b && a.user === b.user : true;
    });
    const sameKey = (M, A, e) => A.det.rows || JSON.stringify(M.tokenOf(A.det)) === JSON.stringify(toks()[e.id] || null);
    const setTok = (id, tok) => { const v = Object.assign({}, toks()); if (tok) v[id] = tok; else delete v[id]; TN.put('mysrc_tokens', v); };
    const own = () => (Array.isArray(TN.get('iptv_own', [])) ? TN.get('iptv_own', []) : []);
    E = P.make({
      MS, M: () => root.TNMatcher, fetch: root.fetch.bind(root), https: location.protocol === 'https:', sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: () => Math.floor(Date.now() / 1000), ms: () => Date.now(), dmOk: () => !!str(TN.settings.get('dm_player_id', '')).trim(), rnd: Math.random,
      get: TN.get, put: TN.put, restream: IL.isRestream, parseMagnet: root.TNTorrent.parseMagnet, ytLink: Y.parseLink || null,
      tg: async () => { const G = await TN.tg(), S = await TN.provider('tgsearch'), c = await G.client(); return {c, S, Api: root.GramJS.Api, line: G.line ? (f, o) => G.line(f, o) : null}; },
      fflate: async () => { if (!root.fflate) await TN.loadScript('vendor/fflate-0.8.2.umd.js', 'sha384-DT0Ls0mO7JmjTnT+oBuMhEJzYJO1zUqzuuMXNdnOmOQRIpN2BgSjvBV/j50NngIT'); return root.fflate; },
      relay: TN.settings.helper && TN.settings.helper() ? async (u, signal) => { await TN.loadScript('helper.js'); return root.TNHelper.fetch(u, {via: 'helper', signal, timeout: 45000}); } : null,
      yt: async () => Y,
      ytCheck: async (ids) => { const S = await TN.provider('sources'), h = TN.settings.helper(); if (h) await TN.loadScript('helper.js'); return S.ytCheck(ids, {key: str(TN.settings.get('yt_key', '')).trim(), fetch: root.fetch.bind(root), helper: h ? (u) => root.TNHelper.fetch(u, {via: 'helper'}) : null, store: null}); },
      p2p: async (m, url, signal) => { await TN.load('p2p'); const Q = root.TNP2P; if (!Q || Q.gateNow()) return null; return Promise.race([Q.device().engine.check({hash: m.hash, magnet: url, trackers: m.tr}, signal), new Promise((r) => setTimeout(() => r(null), 30000))]); },
      // the place the app already keeps this kind (My sources and the stores behind it; a YouTube channel = favourites)
      async save(A, R) {
        if (A.fav) { TN.store.addFav(...A.fav); return {fav: 1}; }
        if (!A.det) throw P.fail('type');
        const M = await mine(), old = same(M, A);
        if (!old && A.det.type === 'stremio' && M.list().filter((x) => x.type === 'stremio').length >= 40) throw P.fail('full');
        if (old) { A.old = {on: old.on, tok: toks()[old.id] || null}; M.saveEntry(Object.assign(old, {on: true, check: A.check || old.check}), null, {}); if (!A.det.rows) setTok(old.id, M.tokenOf(A.det)); return {id: old.id}; }
        // another file of the same name: lists from files are told apart by their names
        if (/^file:/.test(A.det.url)) { const n0 = A.det.name; for (let i = 2; M.list().some((x) => x.name === A.det.name) || own().some((x) => x && !x.url && x.name === A.det.name); i++) { A.det.name = n0 + ' (' + i + ')'; A.det.url = 'file:' + A.det.name; } }
        const e = M.makeEntry(A.det, {name: A.det.name, prio: 999, check: A.check || null, local: !!(A.det.rows && A.det.rows.length > 300), content: A.det.type === 'xtream' || (A.det.type === 'list' && R.types.series) ? 'mixed' : undefined});
        M.saveEntry(e, null, {index: A.index || null, token: M.tokenOf(A.det)});
        return {id: e.id};
      },
      // one real read, through the module that will use the source from now on
      async read(A, R) {
        if (A.fav) return TN.store.isFav(A.fav[0], A.fav[1]) && (await Y.channelVideos(A.ch, 1)).length > 0;
        const M = await mine(), ty = A.det.type;
        if (ty === 'm3u') {
          const l = own().filter((x) => x && typeof x === 'object' && x.name), i = l.findIndex((x) => (A.det.rows ? !x.url && x.name === A.det.name : x.url && M.normUrl(x.url) === M.normUrl(M.stripSecrets(A.det.url))));
          return i >= 0 && (await (await TN.provider('iptv')).load('own:' + i)).items.length > 0;
        }
        if (ty === 'xtream') {                                                             // iptv.js: the stored lists first, then the Xtream accounts
          const I = await TN.provider('iptv'), n = own().filter((x) => x && typeof x === 'object' && x.name).length, host = new URL(A.det.url).host, mark = '/' + encodeURIComponent(A.det.user) + '/';
          const c = M.list().filter((x) => x.type === 'xtream' && x.on).length;
          for (let i = n; i < n + c; i++) { if ((await I.load('own:' + i)).items.some((v) => str(v.url).indexOf(mark) > 0 && str(v.url).indexOf(host) > 0)) return true; }
          return false;
        }
        if (ty === 'xmltv') { const G = await TN.provider('epg').then((g) => g || TN.load('epg').then(() => TN.provider('epg'))), s = await G.loadOwn(true); return Object.keys(s).some((u) => M.normUrl(M.stripSecrets(u)) === M.normUrl(M.stripSecrets(A.det.url)) && s[u].ok); }
        if (ty === 'radio') return (await (await TN.provider('radio')).search(A.det.name)).some((x) => x.title === A.det.name);
        if (ty === 'stremio') {
          const S = await TN.provider('sources');
          if (!S.addons().some((u) => M.addonBase(u) === M.addonBase(A.det.url))) return false;
          const st = R.stat || {}, i = st.ks ? -1 : str(st.map).search(/[123b]/);
          if (i >= 0) { const w = root.TNSrcStat.SET[i], p = w[0].split(':'); return (await S.addonRows(M.addonBase(A.det.url), Object.assign({type: p[1] ? 'series' : 'movie', imdb: p[0], title: w[1]}, p[1] ? {season: +p[1], episode: +p[2]} : {}))).length > 0; }
          return (await M.homeItems(M.list().find((x) => x.id === R.saved.id))).length > 0;
        }
        const x = (A.index || []).slice(0, 50).sort((a, b) => b.n.length - a.n.length)[0];
        return !!x && (await M.search(x.n, {})).some((r) => r.sid === R.saved.id);
      },
      async unsave(A, R) {
        if (A.fav) return TN.store.removeFav(A.fav[0], A.fav[1]);
        const M = await mine(), e = M.list().find((x) => x.id === (R.saved || {}).id);
        if (!e) return null;
        if (!A.old) return M.deleteEntry(e.id);
        setTok(e.id, A.old.tok);      // it was the viewer's before: back to how it was
        return M.setOn(e.id, A.old.on);
      },
    });
    E.has = async (A) => (A.fav ? TN.store.isFav(A.fav[0], A.fav[1]) : !A.det ? false : await mine().then((M) => { const e = same(M, A); return !!e && e.on && !!sameKey(M, A, e); }));
    return E;
  })().catch((e) => { engP = null; throw e; }));

  // ---------------------------------------------------------------- what is kept on this device: numbers and texts, no links
  const reports = () => { const l = TN.get(REPORTS, []); return Array.isArray(l) ? l.filter((r) => r && r.id && r.kind) : []; };
  const LIVE = new Map();
  let want = null;                     // a check asked for by another screen: TN.provider('srccheck').check('@name')
  function remember(live, again) {
    const R = live.R;
    LIVE.set(R.id, Object.assign(live, {again}));
    if (LIVE.size > 12) LIVE.delete(LIVE.keys().next().value);
    if (typeof again === 'string' && again.length < 500 && !/[\r\n]/.test(again) && P.mask(root.TNMySrc, again) === again) R.re = again;
    else if (R.kind === 'tg' && R.ref && R.ref.username) R.re = '@' + R.ref.username;
    TN.put(REPORTS, [R].concat(reports().filter((r) => r.id !== R.id && !(r.kind === R.kind && r.title === R.title && r.input === R.input))).slice(0, P.LIM.reports));
  }
  function style() {
    if (document.getElementById('srck-style')) return;
    const s = el('style');
    s.id = 'srck-style';
    s.textContent = '.srck{max-width:60rem}.srck .panel{padding:16px;margin-top:12px}.srck h2,.srck h3{margin:0 0 8px}.srck>div>h3{margin-top:20px}.srck p{margin:6px 0;overflow-wrap:anywhere}.srck .input{width:100%;box-sizing:border-box}' +
      '.srck .actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.srck-top{display:flex;gap:16px;align-items:center}.srck-top>div{min-width:0;flex:1}.srck-top>.srck-n{flex:none;width:5rem;text-align:center;font-size:2.4em;font-weight:700;line-height:1;font-variant-numeric:tabular-nums}' +
      '.srck-n small{display:block;font-size:.36em;font-weight:400;margin-top:4px}.srck table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}.srck th,.srck td{text-align:start;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top}.srck th{font-weight:500;color:var(--text2)}' +
      '.srck td small{display:block;color:var(--text2)}.srck td:nth-child(3){font-weight:700}.srck dl{display:grid;grid-template-columns:minmax(7rem,2fr) 3fr;gap:8px 12px;margin:0}.srck dt{color:var(--text2)}.srck dd{margin:0;overflow-wrap:anywhere}' +
      '.srck ul{margin:4px 0;padding-inline-start:1.2em}.srck .hrow{width:100%;text-align:start;display:block;min-height:56px}.srck .hrow small{display:block;color:var(--text2)}.srck meter{width:100%;height:12px;display:block;margin-top:.4em}.srck td.m{width:45%}' +
      '.srck-st{list-style:none;padding:0!important}.srck-st li{display:flex;gap:10px;padding:6px 0}.srck-st b{flex:none;width:1.4em;text-align:center}.srck-st span{min-width:0;overflow-wrap:anywhere}.srck .panel:focus{outline-offset:-2px}';
    document.head.append(s);
  }
  const panel = (into, h) => { const p = el('section', 'panel'); p.tabIndex = 0; if (h) { p.append(el('h3', '', h)); p.setAttribute('aria-label', h); } into.append(p); return p; };   // focusable: a remote walks the report
  const ul = (into, list) => { const u = el('ul'); list.forEach((x) => { const l = el('li', '', x); l.dir = 'auto'; u.append(l); }); into.append(u); return u; };
  const typeName = (R) => t('t_' + (R.kind === 'tg' ? R.sub : R.kind));

  // ---------------------------------------------------------------- the report
  function draw(R, into, acts) {
    into.textContent = '';
    const T = R.types || {}, ks = P.TYPES.filter((k) => T[k]), found = ks.reduce((s, k) => s + T[k].found, 0), known = ks.filter((k) => T[k].avail != null), av = known.reduce((s, k) => s + T[k].avail, 0);
    const exact = !R.sampled && ks.every((k) => T[k].sure || T[k].avail === 0), cnt = (n) => (R.atLeast ? t('least', fmt(n)) : R.sampled ? t('about', fmt(n)) : fmt(n)), avt = (x) => (x.avail == null ? (x.tested ? t('few', fmt(x.ok), fmt(x.tested)) : t('notest')) : x.lo === x.hi || x.lo == null ? fmt(x.avail) : '⁦' + fmt(x.lo) + '-' + fmt(x.hi) + '⁩');
    const gap = known.length && known.length < ks.length, sumA = known.length ? (exact ? fmt(av) : t('about', fmt(av))) : t('notest');
    const FILEP = ['works', 'amount', 'quality', 'fresh', 'clean'], noFile = !!(R.prof || R.login) && !R.tested;      // nothing was tested (a bot that was not started, no login): the file parts are one line, not rows of "not checked"
    const why = (k) => (k === 'trust' && R.kind === 'tg' ? t('notrust') : k === 'users' ? t('nopub') : R.prof && !R.tested && k !== 'info' ? t('nobot') : R.login && !R.tested ? t('nologin') : t('unknown'));
    const top = panel(into, ''), row = el('div', 'srck-top'), n = el('div', 'srck-n', R.score == null ? '?' : String(R.score)), tx = el('div');
    n.append(el('small', '', R.score == null ? t('noscore') : '⁦/ 100⁩'));
    const h = el('h2', '', R.title); h.dir = 'auto';
    tx.append(h, el('p', '', ks.length ? (known.length ? t(gap ? 'sumpart' : 'sum', typeName(R), cnt(found), sumA) : t('sumnt', typeName(R), cnt(found))) : t('sum0', typeName(R))), el('p', 'hint', t(R.conf === 'low' ? 'lowconf' : 'okconf')));
    if (R.about) { const a = el('p', 'hint', R.about); a.dir = 'auto'; tx.append(a); }
    row.append(n, tx); top.append(row); top.setAttribute('aria-label', R.title);
    if (R.login) { const lp = el('p', 'msg', t('needlogin')); top.append(lp, Object.assign(el('a', 'btn', t('loginbtn')), {href: '#/tglogin'})); }
    if (R.partial) { top.append(el('p', 'msg', t('part') + (R.err ? ' ' + errText({code: R.err, seconds: R.errSec}) : ''))); }
    if (!R.stop) {
      const p = panel(into, t('h_types'));
      if (ks.length) {
        const tb = el('table'), tr = (a, tag) => { const r = el('tr'); a.forEach((v) => r.append(v && v.nodeType ? v : el(tag || 'td', '', v))); tb.append(r); return r; };
        tr([t('c_type'), t('c_found'), t('c_avail')], 'th');
        ks.forEach((k) => {
          const x = T[k], c = el('td', '', t('k_' + k)), more = x.titles && !R.noEps && (k === 'film' || k === 'series') ? [R.sampled ? t('least', t('titles', fmt(x.titles))) : t('titles', fmt(x.titles)), k === 'series' ? (R.sampled ? t('least', t('eps', fmt(x.eps))) : t('eps', fmt(x.eps))) : ''].filter(Boolean).join(' · ') : '';
          if (more) c.append(el('small', '', more));
          tr([c, cnt(x.found), avt(x)]);
        });
        p.append(tb, el('p', 'hint', t('once')));
        p.append(el('p', '', (R.stat && R.stat.mode === 'addon' ? '' : R.tested ? t('testline', fmt(R.tested), fmt(R.ok)) : t('notested')) + (R.unknown ? ' ' + t('unkline', fmt(R.unknown)) : '')));
        p.append(el('p', 'hint', R.sampled ? t(R.preview === 'public' ? 'samppub' : 'samp', fmt(R.read), fmt(R.total)) : R.atLeast ? '' : t('full', fmt(R.read))));
      } else if (!R.stat || R.stat.mode !== 'addon') p.append(el('p', '', R.guide ? t('guide', fmt(R.guide.channels), R.guide.until ? date(R.guide.until) : t('unknown')) : t('w_' + (R.preview ? 'conf' : 'nothing'))));
      if (R.stat && R.stat.mode === 'addon' && root.TNSrcStat) { const v = root.TNSrcStat.view(R.stat, TN.lang ? TN.lang() : 'he'); p.append(el('p', '', t('addon', v.verdict))); ul(p, v.rows.map((x) => x.label + ': ' + x.value).concat(v.foot || [])); }
      const dl = el('dl'), add = (k, v) => { if (v) { const dd = el('dd', '', v); dd.dir = 'auto'; dl.append(el('dt', '', t('d_' + k)), dd); } };
      const split = (o, name) => { const s = Object.keys(o || {}).reduce((a, k) => a + o[k], 0); return Object.keys(o || {}).sort((a, b) => o[b] - o[a]).map((k) => name(k) + ' ' + Math.round(100 * o[k] / s) + '%').join(' · '); };
      const hasF = ks.some((k) => k !== 'live' && k !== 'radio');
      const unk = R.preview === 'public' ? '' : t('unknown');                          // the public page shows no file names: no three rows of "unknown"
      if (hasF) { add('q', split(R.quality, (k) => k + 'p') || unk); add('a', split(R.audio, (k) => t('l_' + k)) || unk); add('s', split(R.subs, (k) => t('l_' + k)) || unk); }
      add('new', R.newest ? date(R.newest) : hasF ? t('unknown') : '');
      add('rate', R.perWeek != null ? t('rate', fmt(R.perWeek)) : '');
      add('size', R.size ? t('size', sizeText(R.size.min), sizeText(R.size.max), sizeText(R.size.mid)) : '');
      add(R.sub === 'bot' ? 'users' : 'mem', R.members ? fmt(R.members) : ''); add('posts', R.posts ? fmt(R.posts) : '');
      add('owner', R.mine ? t('own_me') : R.verified ? t('own_v', R.kind === 'tg' ? 'Telegram' : typeName(R)) : t('own_u'));
      add('ment', R.prof && R.prof.mentions ? t('ment', fmt(R.prof.mentions), fmt(R.prof.channels)) : ''); add('cnt', R.counters ? [R.counters.video ? t('c_video', fmt(R.counters.video)) : '', R.counters.file ? t('c_file', fmt(R.counters.file)) : '', R.counters.music ? t('c_music', fmt(R.counters.music)) : ''].filter(Boolean).join(' · ') : '');
      add('cmd', (R.commands || []).join(' ')); add('until', R.expires ? date(R.expires) : ''); add('conn', R.conns ? fmt(R.conns) : ''); add('peers', R.peers ? fmt(R.peers) : '');
      panel(into, t('h_more')).append(dl);
      const bad = Object.keys(R.bad || {}).filter((k) => R.bad[k] > 0);
      ul(panel(into, t('h_risk')), [t('lic') + ': ' + t('lic_' + R.lic) + ' (' + t('lw_' + R.licWhy, ...(R.licN || []).map(fmt)) + ')'].concat(
        R.signs.length ? R.signs.map((k) => t('g_' + k)) : [t('g_none')], R.needs.length ? R.needs.map((k) => t('n_' + k)) : [t('n_none')],
        bad.length ? bad.map((k) => t('b_' + k) + ': ' + fmt(R.bad[k])) : ks.length ? [t('b_none')] : [], R.spam ? [t('spam', fmt(R.spam.n), fmt(R.spam.of), R.spam.pct)] : []));
      ul(panel(into, t('h_un')), R.notes.map((k) => t('u_' + k)).concat(R.tested && !R.guide ? [t('u_play')] : [], [t('u_rights')]));
      const sp = panel(into, t('h_score')), tb = el('table');
      const hid = R.parts.filter((x) => noFile && x.got == null && FILEP.indexOf(x.k) >= 0);
      R.parts.filter((x) => hid.indexOf(x) < 0).forEach((x) => { const r = el('tr'), m = el('meter'), c = el('td', 'm'); m.max = x.max; m.value = x.got || 0; m.setAttribute('aria-label', t('p_' + x.k)); c.append(m); r.append(el('td', '', t('p_' + x.k)), c, el('td', '', x.got == null ? why(x.k) : '⁨' + x.got + ' / ' + x.max + '⁩')); tb.append(r); });
      sp.append(tb);
      if (hid.length) sp.append(el('p', 'hint', hid.map((x) => t('p_' + x.k)).join(', ') + ' – ' + t(R.prof ? 'nobot' : 'nologin')));
    }
    const end = panel(into, t('h_end'));
    end.append(el('p', '', t('v_' + R.verdict))); end.lastChild.style.fontWeight = '700';
    end.append(el('p', '', t('w_' + R.because) + (R.conf === 'low' && R.because !== 'conf' ? ' ' + t('lowconf') + '.' : '')));
    addBox(R, end, acts);
    return top;
  }
  const ICON = {ok: '✓', fail: '✕', run: '…', pending: '⧖', '': '·'};
  async function addBox(R, end, acts) {
    const box = el('div'), bar = el('div', 'actions'), st = el('ul', 'srck-st'), msg = el('p');
    msg.setAttribute('role', 'status');
    box.append(st, msg, bar); end.append(box);
    const L = LIVE.get(R.id), again = L ? L.again : R.re, re = again ? TN.button('btn ghost', t('again'), () => acts.start(again)) : null;
    if (R.stop) return;
    if (R.login) { if (re) bar.append(re); return; }                                   // read without a login: nothing to add yet
    const live = L || (R.kind === 'tg' && R.ref && (R.ref.id || R.ref.invite) ? {R} : null);
    if (!live || (R.kind !== 'tg' && !(live.add && (live.add.fav || live.add.det)))) { if (re) { if (!L) msg.textContent = t('noadd'); bar.append(re); } return; }
    await engine();
    const J = live.J || (live.J = E.adder(live));
    live.paint = () => { if (box.isConnected) paint(); };
    const isAdded = () => (R.kind === 'tg' ? !!(R.ref.id && E.added()[R.ref.id]) : J.steps[0].st === 'ok');
    if (R.kind !== 'tg') J.have = await E.has(live.add);
    const undo = async () => {
      const a = E.added()[R.ref && R.ref.id], k = R.kind !== 'tg' ? 'src' : a && a.was ? 'back' : R.sub === 'bot' ? 'bot' : 'leave';
      if (!(await TN.confirm({title: t('undo_q'), text: t('undo_' + k, R.title), danger: true}))) return;
      try { await E.undo(live); J.steps.forEach((s) => { s.st = ''; }); J.state = ''; J.have = false; paint(); msg.textContent = t('undone'); } catch (e) { msg.textContent = errText(P.tgErr(e)); }
    };
    const go = async () => { const had = box.contains(document.activeElement); await J.run(paint); paint(); if (had) { const b = bar.querySelector('button'); if (b) b.focus(); } };
    function paint() {
      st.textContent = ''; bar.textContent = '';
      if (J.state) J.steps.forEach((s) => { const l = el('li'), x = el('span', '', t('a_' + s.k) + (s.code ? ': ' + errText(s) : '')); if (s.st === 'pending') x.textContent = t('waiting'); l.append(el('b', '', ICON[s.st]), x); st.append(l); });
      const run = J.state === 'run';
      msg.textContent = J.state === 'ok' ? t('done') : J.state === 'busy' ? t('e_busy') : !J.state && (R.already || J.have) ? t('have') : '';
      const label = J.state === 'fail' || J.state === 'busy' ? t('retry') : R.kind === 'tg' && R.already ? t('addfix') : R.needs.indexOf('approval') >= 0 ? t('addask') : t('add');
      if (J.state !== 'ok' && J.state !== 'pending' && !(J.have && !J.state)) { const b = TN.button('btn' + (R.verdict === 'no' ? ' ghost' : ''), label, go); b.setAttribute('aria-disabled', String(run)); bar.append(b); }
      if (!run && isAdded()) bar.append(TN.button('btn ghost', t('undo'), undo));
      if (!run && re) bar.append(re);
    }
    paint();
  }

  // ---------------------------------------------------------------- the page
  async function page(arg, ctx) {
    style();
    TN.page('srccheck', t('title'));
    const v = el('div', 'srck'), f = el('form'), inp = el('input', 'input'), bar = el('div', 'actions'), file = el('input'), out = el('div'), hist = el('div');
    TN.view().append(v);
    inp.type = 'text'; inp.dir = 'auto'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.placeholder = t('ph'); inp.setAttribute('aria-label', t('ph')); inp.setAttribute('autocapitalize', 'off');
    file.type = 'file'; file.accept = '.m3u,.m3u8,.txt,.json,.xml,.zip,.gz,.torrent'; file.hidden = true; file.tabIndex = -1;
    let real = '', ctl = null;
    // a pasted list keeps its lines; an address with a key or a password is shown masked, the real one stays in memory
    const put = (s) => { real = s; const one = s.replace(/\s*[\r\n]+\s*/g, ' ⏎ ').slice(0, 400); inp.value = root.TNMySrc ? P.mask(root.TNMySrc, one) : one; };
    inp.addEventListener('input', () => { real = ''; });
    inp.addEventListener('paste', (e) => { const s = e.clipboardData && e.clipboardData.getData('text'); if (s && (!inp.value || inp.selectionEnd - inp.selectionStart === inp.value.length)) { e.preventDefault(); put(s.trim()); } });
    const ask = () => { const s = (real || inp.value).trim(); if (s) start(s); else inp.focus(); };
    f.onsubmit = (e) => { e.preventDefault(); ask(); };
    const go = el('button', 'btn', t('go')); go.type = 'submit';
    const pasteB = TN.button('btn ghost', t('paste'), async () => { try { put((await navigator.clipboard.readText()).trim()); go.focus(); } catch (e) { inp.focus(); } }), fileB = TN.button('btn ghost', t('file'), () => file.click());
    pasteB.type = fileB.type = 'button';
    file.onchange = async () => { const x = file.files && file.files[0]; if (!x) return; if (x.size > P.LIM.bytes) { say(t('e_big')); return; } start({file: {name: x.name, bytes: new Uint8Array(await x.arrayBuffer())}}); file.value = ''; };
    bar.append(go, pasteB, fileB); f.append(inp, bar, file);
    v.append(el('p', 'hint', t('intro')), f, out, hist);
    // a remote reads the report top to bottom: a part taller than the screen scrolls, then the next part, then its buttons
    // (the app's own arrows would go to the fixed tab bar, which is nearer than a part below the screen)
    out.addEventListener('keydown', (e) => {
      const down = e.key === 'ArrowDown', cur = document.activeElement, pn = cur && cur.closest && cur.closest('.srck .panel');
      if ((!down && e.key !== 'ArrowUp') || !pn || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const all = Array.from(out.querySelectorAll('.panel')), i = all.indexOf(pn), bs = Array.from(pn.querySelectorAll('button')), r = cur.getBoundingClientRect(), tabs = document.getElementById('tabs'), tr = tabs && tabs.getBoundingClientRect();
      const top = 72, low = (tr && tr.height && tr.top > innerHeight / 2 ? tr.top : innerHeight) - 8, hb = hist.querySelector('button');
      let to = null;
      if (cur === pn) {
        const step = (low - top) * 0.7;
        if (down && r.bottom > low + 4 && r.top <= top + 40) { e.preventDefault(); window.scrollBy(0, Math.min(step, r.bottom - low)); return; }
        if (!down && r.top < top - 4) { e.preventDefault(); window.scrollBy(0, -Math.min(step, top - r.top)); return; }
        to = down ? all[i + 1] || bs[0] || hb : all[i - 1] || go;
      } else {
        if (bs.some((b) => { const q = b.getBoundingClientRect(); return down ? q.top >= r.bottom - 2 : q.bottom <= r.top + 2; })) return;   // a second line of buttons
        to = down ? hb : pn;
      }
      if (!to) return;
      e.preventDefault(); to.focus({preventScroll: true});
      const q = to.getBoundingClientRect();
      if (q.top < top || q.bottom > low) window.scrollBy(0, q.height > low - top || q.top < top ? (!down && q.height > low - top ? q.bottom - low : q.top - top) : q.bottom - low);
    });
    const say = (s) => { out.textContent = ''; const p = el('p', 'msg', s); p.setAttribute('role', 'status'); out.append(p); return p; };
    async function start(what) {
      if (ctl) ctl.abort();
      const my = ctl = new AbortController(), st = say(t('s_detect')), meter = el('progress'), stop = TN.button('btn ghost', t('cancel'), () => my.abort());
      meter.style.width = '100%'; meter.max = 1; meter.value = 0;
      out.append(meter, stop); hist.hidden = true;
      stop.focus();
      if (typeof what === 'string' && what !== real) put(what);
      try {
        await engine();
        if (typeof what === 'string') put(what);
        const r = await E.run(what, {signal: my.signal, onStage: (k, a, b) => { if (ctl !== my) return; st.textContent = k === 'wait' ? t('s_wait', a) : t('s_' + k) + (b ? ' ' + fmt(a) + ' / ' + fmt(b) : ''); meter.hidden = !b; if (b) { meter.max = b; meter.value = a; } }});
        if (ctl !== my || !ctx.current()) return;
        if (r.choices) return choose(r.choices);
        remember(r, what);
        draw(r.R, out, {start}).focus();
      } catch (e) {
        if (ctl !== my || !ctx.current()) return;
        say(errText(e) + (e && e.pubFail === 'blocked' ? ' ' + t('u_pubblock') : '') + (e && e.byName ? ' ' + t('u_namelogin') : ''));
        const b = el('div', 'actions'), c = e && e.sc;
        if (c === 'login') b.append(Object.assign(el('a', 'btn', t('loginbtn')), {href: '#/tglogin'}));
        b.append(TN.button('btn ghost', t('retry'), () => start(what)));
        out.append(b); b.firstChild.focus();
      } finally { if (ctl === my) { ctl = null; history(); } }
    }
    function choose(list) {
      out.textContent = '';
      out.append(el('h3', '', t('choose', fmt(list.length))));
      const g = el('div', 'hlist');
      list.forEach((c) => {
        const b = TN.button('hrow', '', () => start(c.input)), n = el('span', 't', c.label);
        n.dir = 'auto';
        b.append(n, el('small', '', [t('t_' + c.kind)].concat(c.sub.map((s) => (typeof s === 'number' ? fmt(s) : s)), c.mine ? t('mine') : [], c.verified ? t('verified') : [], c.scam ? t('scam') : []).join(' · ')));
        g.append(b);
      });
      out.append(g);
      if (g.firstChild) g.firstChild.focus();
    }
    function history() {
      const l = reports(), p = E ? E.pendings() : TN.get('srccheck_pending', []) || [];
      hist.textContent = ''; hist.hidden = false;
      if (p.length) { hist.append(el('h3', '', t('pend'))); ul(hist, p.map((x) => x.title)); }
      if (!l.length) return;
      hist.append(el('h3', '', t('last')));
      const g = el('div', 'hlist');
      l.forEach((R) => { const b = TN.button('hrow', '', () => { draw((LIVE.get(R.id) || {R}).R, out, {start}).focus(); scrollTo(0, 0); }), n = el('span', 't', R.title); n.dir = 'auto'; b.append(n, el('small', '', [typeName(R), R.score == null ? '?' : R.score + ' / 100', t('v_' + R.verdict), date(R.at)].join(' · '))); g.append(b); });
      const c = el('div', 'actions'); c.append(TN.button('btn ghost', t('clear'), () => { TN.put(REPORTS, []); history(); inp.focus(); }));
      hist.append(g, c);
    }
    history();
    const w = want; want = null;
    if (w) start(w);
    const off = TN.on('route', (c) => { if (c && c.key !== 'srccheck') { if (ctl) ctl.abort(); if (typeof off === 'function') off(); } });
  }
  TN.registerPage('srccheck', page);

  // join requests waiting for an admin: asked about every 2 minutes while the app is open and visible
  let ticking = false;
  async function poll() {
    const p = TN.get('srccheck_pending', []);
    if (ticking || document.hidden || !Array.isArray(p) || !p.length) return;
    ticking = true;
    try { await engine(); (await E.tick()).forEach((x) => {
      LIVE.forEach((L) => {                                                                // the report that still says "waiting"
        const r = L.R.ref || {};
        if (!L.J || L.J.state !== 'pending' || !(x.invite ? r.invite === x.invite : r.id === x.id)) return;
        r.id = x.id; L.J.state = x.state; L.J.steps.forEach((s, i) => Object.assign(s, {st: x.steps[i].st, code: x.steps[i].code}));
        if (L.paint) L.paint();
      });
      if (TN.toast) TN.toast(t('approved', x.title), {kind: 'ok'});
    }); } catch (e) { /* next round */ } finally { ticking = false; }
  }
  setInterval(poll, P.LIM.pollMs);
  setTimeout(poll, 3000);
  TN.registerProvider('srccheck', {kinds: [], label: t('title'), check: (text) => { want = str(text); TN.go('#/srccheck'); }, poll, engine, poolHas: async (id) => (await engine()).poolHas(id)});
})(typeof self !== 'undefined' ? self : globalThis);
