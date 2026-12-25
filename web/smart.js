'use strict';
// 11.15.1 (owner): one search box that understands what is asked, not only a name: an actor or a director (everything they
// made, by year), several people together, "comedies with X from the 90s", a language, "like Fauda", or a few words
// about the plot. self.TNSmart = {
//   core      parse / same / creditRows / shared / keep / order: pure, tested in node
//   read(q)   the one AI call of a search ({kind, candidates, people, ...}); meant.js uses the same answer. Kept a week
//   run(q)    -> null (an ordinary name) or {kind: 'people' | 'find' | 'like' | 'plot', items, want, people, ...}
//   draw(holder, answer, {q})   the answer on the search page
//   byId(id, name)   the answer for one known person
//   names(answer)   titles of a plot search sure enough to be searched in the sources as well}
// Order of work: the words themselves and the catalogue first (no AI, no waiting); the AI only for what is left. What was
// typed is still searched in every source: this adds a place on top of the page and takes nothing away. A title or a
// person that the catalogue does not know is never shown. Research: aboutamazon.com "how Amazon developers built Fire TV
// AI search" (each kind of question to its own system), arXiv 2602.10321 (AI and a text index together find more).
(function (G) {
  const str = (v) => (v == null ? '' : String(v));
  const norm = (s) => (str(s).normalize('NFKD').replace(/[\u0300-\u036f\u0591-\u05c7'"\u05f3\u05f4\u2019]/g, '').toLowerCase().replace(/ё/g, 'е').match(/[\p{L}\p{N}]+/gu) || []).join(' ');
  // ------------------------------------------------------------ words with a meaning of their own
  // genre: [TMDb film genre, TMDb series genre, words]
  const GENRES = {
    comedy: [35, 35, 'קומדיה|קומדיות|קומדי|מצחיק|מצחיקים|מצחיקות|מצחיקה|comedy|comedies|funny|комедия|комедии|комедию|комедий|смешной|смешные'],
    action: [28, 10759, 'אקשן|פעולה|action|боевик|боевики|боевиков|экшен'],
    horror: [27, 9648, 'אימה|מפחיד|מפחידים|מפחידות|horror|scary|ужасы|ужасов|ужастик|ужастики|страшные'],
    thriller: [53, 9648, 'מתח|מותחן|מותחנים|מותח|מותחים|thriller|thrillers|suspense|триллер|триллеры|триллеров'],
    drama: [18, 18, 'דרמה|דרמות|drama|dramas|драма|драмы|драму'],
    romance: [10749, 18, 'רומנטי|רומנטית|רומנטיים|רומנטיות|רומנטיקה|romantic|romance|романтические|романтический|мелодрама|мелодрамы'],
    scifi: [878, 10765, 'מדב|מדע בדיוני|sci-fi|scifi|science fiction|фантастика|фантастику|фантастические'],
    fantasy: [14, 10765, 'פנטזיה|fantasy|фэнтези'],
    crime: [80, 80, 'פשע|crime|криминал|криминальные|криминальный'],
    war: [10752, 10768, 'מלחמה|war|военные|военный|про войну|о войне'],
    animation: [16, 16, 'אנימציה|מצויר|מצוירים|מצוירת|מצוירות|animation|animated|cartoon|cartoons|мультфильм|мультфильмы|анимация'],
    documentary: [99, 99, 'תיעודי|תיעודיים|תיעודית|תיעודיות|דוקומנטרי|דוקומנטריים|documentary|documentaries|документальный|документальные'],
    family: [10751, 10751, 'לכל המשפחה|משפחתי|משפחתיים|לילדים|family|for kids|семейный|семейные|детские|для детей'],
    adventure: [12, 10759, 'הרפתקאות|הרפתקה|adventure|adventures|приключения|приключенческие'],
    western: [37, 37, 'מערבון|מערבונים|western|westerns|вестерн|вестерны'],
    history: [36, 18, 'היסטורי|היסטוריים|היסטורית|היסטוריות|historical|исторический|исторические'],
    music: [10402, 18, 'מוזיקלי|מוזיקליים|מחזמר|musical|musicals|мюзикл|мюзиклы'],
    mystery: [9648, 9648, 'מסתורין|תעלומה|mystery|детектив|детективы'],
  };
  // a service (its titles by TMDb's list of who offers what) or a studio / a network: [name the catalogue knows, words]
  const SERVICES = {netflix: ['Netflix', 'נטפליקס|netflix|нетфликс|нетфликса'], disney: ['Disney Plus', 'דיסני פלוס|disney plus|disney\\+|дисней плюс'], apple: ['Apple TV', 'אפל טיוי|אפל טי וי|apple tv|apple tv\\+|apple tv plus'], prime: ['Amazon Prime Video', 'אמזון|אמזון פריים|פריים וידאו|prime video|amazon prime|amazon|амазон'], max: ['HBO Max', 'hbo max|אייץ בי או מקס'], paramount: ['Paramount Plus', 'פרמאונט פלוס|paramount plus|paramount\\+'], hulu: ['Hulu', 'הולו|hulu']};
  const STUDIOS = {marvel: ['Marvel Studios', 'מארוול|מארבל|marvel|марвел'], pixar: ['Pixar', 'פיקסאר|pixar|пиксар'], disneyst: ['Walt Disney Pictures', 'דיסני|disney|дисней'], a24: ['A24', 'a24'], ghibli: ['Studio Ghibli', 'סטודיו גיבלי|גיבלי|studio ghibli|ghibli|гибли'], dreamworks: ['DreamWorks Animation', 'דרימוורקס|dreamworks|дримворкс'], dc: ['DC Entertainment', 'די סי|dc|dc comics'], hbo: ['HBO', 'hbo|אייץ בי או'], bbc: ['BBC', 'bbc|בי בי סי']};
  const OF = '(?:של |ב|ב-|מ|on |from |by |от |на |у )?';
  const NOT = '(?:בלי|ללא|לא|without|no|not|без|не) ';
  const TREND = 'הכי נצפים השבוע|הכי נצפות השבוע|נצפים השבוע|נצפות השבוע|מה חם|מה חם עכשיו|פופולריים השבוע|פופולריות השבוע|trending|trending now|popular this week|в тренде|популярное на этой неделе|популярные на этой неделе';
  // every film of a series of films, in order; who played in it
  const SAGA = /^\s(?:כל (?:ה?סרטים של|סרטי)|סדרת (?:ה?סרטים של|ה?סרטים|סרטי)|סדר הצפייה של|סדר צפייה|סאגת|all the|all|every|все фильмы|все части)\s(?!the\s)(.+?)(?:\s(?:movies|films|לפי הסדר|in order|по порядку))?\s$/iu;
  const SAGA2 = /^\s(?:(?:סרטי|הסרטים של)\s)?(.+?)\s(?:לפי הסדר|סדר צפייה|בסדר הנכון|(?:movies |films )?in order|franchise|collection|saga|trilogy|по порядку|франшиза|трилогия)\s$/iu;
  const WHO = /^\s(?:מי (?:שיחק|שיחקה|שיחקו|משחק|משחקת|משחקים) ב-?|(?:ה?שחקנים|ה?שחקניות|צוות ה?שחקנים|ה?קאסט) (?:של |ב-?)|שחקני |who (?:played|plays|is|stars|starred|acted) in |(?:the )?cast of |кто (?:играл|играет|снимался|снялся) в |актеры |актёры |в ролях )(?:(?:ה?סרט|ה?סדרה|סרט|the (?:movie|film|series|show)|фильме|сериале|фильма|сериала)\s)?(.+)\s$/iu;
  const LANGS = {
    he: 'ישראלי|ישראלית|ישראליים|ישראלים|ישראליות|israeli|израильский|израильские', ru: 'רוסי|רוסית|רוסיים|רוסים|רוסיות|russian|русский|русские|российские',
    ko: 'קוריאני|קוריאנית|קוריאניים|קוריאנים|קוריאניות|korean|корейский|корейские', ja: 'יפני|יפנית|יפניים|יפנים|יפניות|japanese|японский|японские',
    fr: 'צרפתי|צרפתית|צרפתיים|צרפתים|צרפתיות|french|французский|французские', es: 'ספרדי|ספרדית|ספרדיים|ספרדים|ספרדיות|spanish|испанский|испанские',
    it: 'איטלקי|איטלקית|איטלקיים|איטלקים|איטלקיות|italian|итальянский|итальянские', de: 'גרמני|גרמנית|גרמניים|גרמנים|גרמניות|german|немецкий|немецкие',
    tr: 'טורקי|טורקית|טורקיים|טורקים|טורקיות|turkish|турецкий|турецкие', hi: 'הודי|הודית|הודיים|הודים|הודיות|indian|bollywood|индийский|индийские',
    ar: 'ערבי|ערבית|ערביים|ערבים|ערביות|arabic|арабский|арабские',
  };
  const TYPES = {movie: 'סרט|סרטים|סרטי|הסרטים|movie|movies|film|films|фильм|фильмы|фильмов|кино', tv: 'סדרה|סדרות|סדרת|הסדרות|series|show|shows|tv show|tv shows|tv series|сериал|сериалы|сериалов'};
  const SORT = {rating: 'הכי טובים|הכי טובות|הטובים ביותר|הטובות ביותר|מומלצים|מומלצות|best|top|top rated|лучшие|лучший', new: 'חדשים|חדשות|הכי חדשים|אחרונים|new|newest|latest|recent|новые|новинки|последние'};
  // words that say "a person comes now" ([words, role])
  const CUE = [['cast', 'בכיכובו של|בכיכובה של|בכיכוב|בהשתתפות|ששיחק בהם|ששיחקה בהם|ששיחק בהן|ששיחקה בהן|starring|featuring|acted by|в главной роли|с участием|в ролях'], ['crew', 'בבימויו של|בבימויה של|בבימוי|שביים|שביימה|של הבמאי|של הבמאית|מאת|directed by|written by|by director|режиссера|режиссер|снятые'],
    ['any', 'עם השחקן|עם השחקנית|של השחקן|של השחקנית|השחקן|השחקנית|עם|של|with|by|of|актера|актрисы|актер|актриса|с|со']];
  const AND = /\s*(?:,|&|\+|\sו-?(?=\s)|\sand\s|\swith\s|\sи\s|\sיחד עם\s|\sעם\s)\s*/iu;
  const FILL = 'את|כל|כל ה|הכל|תראה לי|תביא לי|חפש לי|מצא לי|אני רוצה לראות|אני מחפש|אני מחפשת|בא לי|show me|find me|find|all|all the|the|a|some|i want to watch|покажи|найди|все|хочу посмотреть|משנות|משנת|בשנות|בשנים|from|from the|in the|in|из|из-за|года|годов|г';
  const rx = (w) => new RegExp('(\\s)(?:' + w + ')(?=\\s)', 'iu');
  const HEB_DEC = {עשרים: 20, שלושים: 30, ארבעים: 40, חמישים: 50, שישים: 60, שבעים: 70, שמונים: 80, תשעים: 90, אלפיים: 2000};
  const decade = (n) => { n = +n; const y = n >= 1000 ? n : n >= 30 ? 1900 + n : 2000 + n; return [Math.floor(y / 10) * 10, Math.floor(y / 10) * 10 + 9]; };

  // the words themselves -> {rest, type, genres, lang, from, to, sort, max (minutes), role, cue, like, names, plain}
  function parse(q) {
    let s = ' ' + str(q).normalize('NFC').replace(/["\u05f4\u201c\u201d.!?]/g, '').replace(/[\s\u00a0]+/g, ' ').trim() + ' ';
    const w = {type: '', genres: [], lang: '', from: null, to: null, sort: '', max: null, role: 'any', cue: false, like: '', names: [], rest: '', words: 0, not: [], rate: null, service: '', studio: '', trend: false, saga: '', who: ''};
    let m;
    if ((m = WHO.exec(s))) return Object.assign(w, {who: m[1].trim(), rest: '', n: 0});
    // "like X"
    m = /^\s(?:(.*?)\s)?(?:דומים ל|דומות ל|דומה ל|שדומים ל|שדומות ל|בסגנון|similar to|в стиле|похож(?:ие|ий|ее|ая) на)\s?-?\s?(.+)\s$/iu.exec(s) || /^\s((?:סרטים|סדרות|סרט|סדרה|משהו|movies|films|shows|series|something|фильмы|сериалы|что-то|что-нибудь))\s(?:כמו|like|вроде|типа|как)\s(.+)\s$/iu.exec(s);
    if (m) { w.like = m[2].trim(); s = ' ' + str(m[1]).trim() + ' '; }
    const take = (re) => { const r = re.exec(s); if (r) s = (s.slice(0, r.index) + '  ' + s.slice(r.index + r[0].length)).replace(/ {3,}/g, '  '); return r; };
    // years
    if ((m = take(/\s(?:מ|ב|ה)?שנות\s(?:ה-?\s?)?(\d{2,4}|[א-ת]+)(?=\s)/u))) { const h = m[1].replace(/^ה/, ''), d = /^\d/.test(m[1]) ? m[1] : HEB_DEC[h]; if (d) [w.from, w.to] = decade(d); else s = ' ' + m[0].trim() + s; }
    else if ((m = take(/\s(?:(?:from|in)\s)?(?:the\s)?'?((?:19|20)?\d0)'?(?:s|х|-х|-е|-ых)(?:\s(?:годов|годы))?(?=\s)/iu))) [w.from, w.to] = decade(m[1]);
    else if ((m = take(/\s(?:בין|מ|משנת|from|between|с)?[\s-]*((?:19|20)\d\d)\s?(?:-|–|עד|ל|to|and|until|по|до)[\s-]?((?:19|20)\d\d)(?=\s)/iu))) { w.from = Math.min(+m[1], +m[2]); w.to = Math.max(+m[1], +m[2]); }
    else if ((m = take(/\s(?:אחרי|מאז|החל מ|after|since|после)[\s-]*(?:שנת\s)?((?:19|20)\d\d)(?=\s)/iu))) w.from = +m[1];
    else if ((m = take(/\s(?:לפני|before|until|до)[\s-]*(?:שנת\s)?((?:19|20)\d\d)(?=\s)/iu))) w.to = +m[1];
    // length
    if ((m = take(/\s(?:עד|פחות מ|under|less than|до|короче)[\s-]*(\d{2,3})\s?(?:דקות|דק|minutes|min|минут|мин)(?=\s)/iu))) w.max = +m[1];
    else if (take(/\s(?:עד|פחות מ)[\s-]?שעה וחצי(?=\s)/u)) w.max = 90;
    else if (take(/\s(?:עד|פחות מ)[\s-]?שעתיים(?=\s)/u)) w.max = 120;
    for (const k of Object.keys(TYPES)) if ((m = rx(TYPES[k]).exec(s))) { w.type = w.type && w.type !== k ? 'both' : w.type || k; take(rx(TYPES[k])); w.words++; }
    if (w.type === 'both') w.type = '';
    if ((m = take(/\s(?:עם\s|ב)?(?:דירוג|ציון|rating|rated|imdb|рейтинг|рейтингом)\s?(?:של\s)?(?:מעל|גבוה מ|לפחות|over|above|at least|выше|от)?[\s-]*(\d(?:[.,]\d)?)\+?(?=\s)/iu))) w.rate = Math.min(9.5, +m[1].replace(',', '.'));
    if (take(rx(TREND))) w.trend = true;
    for (const k of Object.keys(GENRES)) if (take(rx(NOT + '(?:' + GENRES[k][2] + ')'))) w.not.push(k);
    for (const k of Object.keys(GENRES)) if (take(rx(GENRES[k][2]))) w.genres.push(k);
    for (const k of Object.keys(LANGS)) if (!w.lang && take(rx(LANGS[k]))) w.lang = k;
    for (const k of Object.keys(SORT)) if (!w.sort && take(rx(SORT[k]))) w.sort = k;
    // (a service or a studio beside a kind, a genre or a time: the word alone is a name)
    if (w.words || w.genres.length || w.not.length || w.from || w.to || w.sort || w.trend || w.lang) {
      for (const k of Object.keys(SERVICES)) if (!w.service && take(rx(OF + '(?:' + SERVICES[k][1] + ')'))) w.service = k;
      if (!w.service) for (const k of Object.keys(STUDIOS)) if (!w.studio && take(rx(OF + '(?:' + STUDIOS[k][1] + ')'))) w.studio = k;
    }
    const n = w.genres.length + w.not.length + (w.rate ? 1 : 0) + (w.service ? 1 : 0) + (w.studio ? 1 : 0) + (w.trend ? 2 : 0) + (w.lang ? 1 : 0) + (w.from || w.to ? 1 : 0) + (w.max ? 1 : 0) + (w.sort ? 1 : 0) + w.words;
    // ("with", "of" alone are a part of many names: they count only after "films", "comedies", ...)
    for (const [role, list] of CUE) if (!w.cue && (role !== 'any' || n) && take(rx(list))) { w.cue = true; w.role = role; }
    if (n || w.cue || w.like) for (let i = 0; i < 4; i++) if (!take(rx(FILL))) break;
    // a year alone counts only beside something else ("Dune 2021" is a name and a year)
    if (n > 1 && !w.from && !w.to && (m = take(/\s(?:מ-?|ב-?|משנת\s|from\s|in\s)?((?:19|20)\d\d)(?=\s)/iu))) w.from = w.to = +m[1];
    w.rest = s.replace(/\s+/g, ' ').trim();
    w.n = n;
    // the films of one series: only when nothing but the kind was said beside the name
    if (!w.like && !w.cue && n <= 1 + (w.sort ? 1 : 0)) { const a = ' ' + str(q).replace(/["\u05f4]/g, '').replace(/\s+/g, ' ').trim() + ' '; if ((m = SAGA2.exec(a) || SAGA.exec(a)) && !w.service && !w.studio && norm(m[1]) && (!/^\s(?:all|every)\s/i.test(a) || /\s(?:movies|films)\s/i.test(a)) && !/^(?:ה?סרטים|ה?סדרות|movies|films|series)$/iu.test(m[1])) w.saga = m[1].trim(); }
    if (w.rest) w.names = (' ' + w.rest + ' ').replace(/\sו-?(?=[A-Za-z\u05d0-\u05ea]{2})/gu, (x, at, all) => (hebAnd(all, at) ? ' , ' : x)).split(AND).map((x) => x.trim()).filter(Boolean).slice(0, 4);
    return w;
  }
  // "טום הנקס ומג ראיין": a word that begins with ו after at least two words, with at least one word after it
  const hebAnd = (all, at) => all.slice(0, at).trim().split(' ').length >= 2 && /^\sו-?\S+\s\S/u.test(all.slice(at));

  function lev(a, b) {
    let p = Array.from({length: b.length + 1}, (x, i) => i);
    for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
    return p[b.length];
  }
  // is this the person whose name was typed? Another alphabet: the catalogue found them by another of their names
  function same(typed, p, cue) {
    const a = norm(typed), b = norm(p.name), two = a.split(' ').length > 1, known = !!(p.profile_path || (p.known_for || []).length);
    if (!a || !b) return false;
    if (a === b || a === norm(p.original_name)) return two || cue || (p.popularity || 0) >= 3;
    if (/[a-z]/.test(a)) return (two || cue) && known && 1 - lev(a, b) / Math.max(a.length, b.length) >= 0.8;
    return known && (two || cue);
  }
  // a person's combined_credits -> rows {media, id, title, year, date, part, eps, job, self, genres, lang, ...}, one per title
  const YEAR = (x) => +str(x.release_date || x.first_air_date).slice(0, 4) || null;
  const SELF = /\b(?:self|himself|herself|themselves|host|narrator)\b|עצמ[וה]|себя|самого себя|ведущ/i;
  const MADE = {Director: 'dir', 'Series Director': 'dir', Writer: 'wr', Screenplay: 'wr', Creator: 'cr', Story: 'wr', Author: 'wr'};
  function creditRows(c) {
    const by = new Map();
    const add = (x, f) => {
      if (!x || (x.media_type !== 'movie' && x.media_type !== 'tv') || !(x.title || x.name) || x.adult) return;
      const k = x.media_type + x.id;
      let r = by.get(k);
      if (!r) by.set(k, r = {k, media: x.media_type, id: x.id, title: x.title || x.name, year: YEAR(x), date: str(x.release_date || x.first_air_date), orig: str(x.original_title || x.original_name), poster: x.poster_path || '', overview: str(x.overview), genres: x.genre_ids || [], lang: x.original_language || '', rating: +x.vote_average || 0, votes: +x.vote_count || 0, pop: +x.popularity || 0, part: '', eps: 0, jobs: [], cast: false, self: false});
      f(r);
    };
    ((c && c.cast) || []).forEach((x) => add(x, (r) => { r.cast = true; if (x.character && !r.part.includes(x.character)) r.part = r.part ? r.part + ' / ' + x.character : x.character; r.eps += +x.episode_count || 0; }));
    ((c && c.crew) || []).forEach((x) => { const j = MADE[x.job]; if (j) add(x, (r) => { if (!r.jobs.includes(j)) r.jobs.push(j); }); });
    by.forEach((r) => { r.self = r.cast && !r.jobs.length && (SELF.test(r.part) || r.genres.some((g) => g === 10767 || g === 10763)); });
    return [...by.values()];
  }
  // the titles that all of them share
  function shared(lists) {
    if (lists.length < 2) return lists[0] || [];
    return lists[0].filter((r) => lists.every((l) => l.some((x) => x.k === r.k))).map((r) => Object.assign({}, r, {part: lists.map((l) => l.find((x) => x.k === r.k).part).filter(Boolean).join(' · '), self: lists.some((l) => l.find((x) => x.k === r.k).self),
      cast: lists.some((l) => l.find((x) => x.k === r.k).cast), jobs: [].concat(...lists.map((l) => l.find((x) => x.k === r.k).jobs)).filter((j, i, a) => a.indexOf(j) === i)}));
  }
  const gid = (g, media) => GENRES[g][media === 'tv' ? 1 : 0];
  // (genres that series do not have in the catalogue: its nearest one is used to ask, not to sort by)
  const LOOSE = {horror: 1, thriller: 1, romance: 1, history: 1, music: 1};
  // what the rows can be narrowed by: [genre, how many], the most common first; one that all of them have narrows nothing
  function facets(rows, w) {
    return Object.keys(GENRES).filter((g) => !(w.genres || []).includes(g) && !(w.not || []).includes(g)).map((g) => [g, rows.filter((r) => (r.media === 'movie' || !LOOSE[g]) && r.genres.includes(gid(g, r.media))).length])
      .filter((x) => x[1] >= 2 && x[1] < rows.length).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }
  const keep = (rows, w) => rows.filter((r) => (!w.type || r.media === w.type) && (!w.from || (r.year && r.year >= w.from)) && (!w.to || (r.year && r.year <= w.to)) && (!w.lang || r.lang === w.lang) && (w.genres || []).every((g) => r.genres.includes(gid(g, r.media))) && !(w.not || []).some((g) => r.genres.includes(GENRES[g][0]) || (!LOOSE[g] && r.genres.includes(gid(g, r.media)))) && (!w.rate || r.rating >= w.rate));
  const fame = (r) => Math.log10(1 + r.votes) + Math.log10(1 + r.pop) / 2;
  function order(rows, by) {
    const d = (r) => r.date || '9999';       // no date yet: announced, before everything
    return rows.slice().sort((a, b) => (by === 'old' ? d(a).localeCompare(d(b)) : by === 'known' ? fame(b) - fame(a) : by === 'rating' ? (b.votes >= 50) - (a.votes >= 50) || b.rating - a.rating : d(b).localeCompare(d(a))) || b.pop - a.pop);
  }
  const core = {parse, same, creditRows, shared, keep, facets, order, norm, GENRES, LANGS};
  if (typeof module === 'object' && module.exports) module.exports = core;
  const TN = G.TN;
  if (!TN || !TN.i18n || typeof document === 'undefined') return;

  const GN = {comedy: 'קומדיה|Comedy|Комедия', action: 'אקשן|Action|Боевик', horror: 'אימה|Horror|Ужасы', thriller: 'מתח|Thriller|Триллер', drama: 'דרמה|Drama|Драма', romance: 'רומנטי|Romance|Романтика', scifi: 'מדע בדיוני|Sci-fi|Фантастика', fantasy: 'פנטזיה|Fantasy|Фэнтези', crime: 'פשע|Crime|Криминал', war: 'מלחמה|War|Военный', animation: 'אנימציה|Animation|Анимация', documentary: 'תיעודי|Documentary|Документальный', family: 'לכל המשפחה|Family|Семейный', adventure: 'הרפתקאות|Adventure|Приключения', western: 'מערבון|Western|Вестерн', history: 'היסטורי|History|Исторический', music: 'מוזיקלי|Musical|Мюзикл', mystery: 'מסתורין|Mystery|Детектив'};
  const LN = {he: 'ישראלי|Israeli|Израиль', ru: 'רוסי|Russian|Россия', ko: 'קוריאני|Korean|Корея', ja: 'יפני|Japanese|Япония', fr: 'צרפתי|French|Франция', es: 'ספרדי|Spanish|Испания', it: 'איטלקי|Italian|Италия', de: 'גרמני|German|Германия', tr: 'טורקי|Turkish|Турция', hi: 'הודי|Indian|Индия', ar: 'ערבי|Arabic|Арабский'};
  const pickL = (v) => v.split('|')[{he: 0, ru: 2}[TN.lang()] === undefined ? 1 : {he: 0, ru: 2}[TN.lang()]];
  TN.i18n.add({
    he: {sm_find: 'לפי מה שביקשת', sm_like: 'דומים ל%s', sm_plot: 'לפי התיאור שלך', sm_plot_t: 'חיפשנו לפי העלילה. הראשון הוא הסביר ביותר.', sm_count: '%s סרטים · %s סדרות', sm_age: 'גיל %s', sm_born: 'נולד בשנת %s', sm_together: 'יחד: %s', sm_none2: 'לא נמצאו סרטים או סדרות שכולם משתתפים בהם.', sm_none: 'לא נמצאו תוצאות לסינון הזה. אפשר להסיר אחד מהתנאים.',
      sm_r_cast: 'משחק', sm_r_made: 'בימוי וכתיבה', sm_r_self: 'אירוח והופעה כעצמם', sm_all: 'הכול', sm_movies: 'סרטים', sm_tv: 'סדרות', sm_s_new: 'מהחדש לישן', sm_s_old: 'מהישן לחדש', sm_s_known: 'המוכרים ביותר', sm_s_rating: 'הדירוג הגבוה', sm_as: 'בתפקיד %s', sm_eps: '%s פרקים', sm_dir: 'בימוי', sm_wr: 'כתיבה', sm_cr: 'יצירה', sm_soon: 'בקרוב', sm_more: 'הצגת כל %s', sm_less: 'הצגת פחות', sm_x: 'הסרת התנאי %s', sm_other: 'התכוונת לאדם אחר?', sm_from: 'מ-%s', sm_to: 'עד %s', sm_max: 'עד %s דקות', sm_movie: 'סרט', sm_series: 'סדרה', sm_key: 'חיפוש לפי שחקן, ז\'אנר ושנים צריך מפתח TMDB.', sm_key_b: 'חיבור TMDB', sm_only: '%s בלבד', sm_sort: 'סדר', sm_role: 'תפקיד', sm_kind: 'סוג',
      sm_saga: 'כל הסרטים לפי הסדר: %s', sm_who: 'מי משתתף ב%s', sm_trend: 'הכי נצפים השבוע', sm_not: 'בלי %s', sm_rate: 'דירוג %s ומעלה', sm_narrow: 'צמצום:', sm_unseen: 'רק מה שעוד לא ראיתי', sm_seen: 'נצפה', sm_dice: 'תפתיע אותי', sm_have: 'מה מזה יש לי בטלגרם?', sm_having: 'בודק בטלגרם... %s מתוך %s', sm_had: 'בטלגרם נמצאו %s מתוך %s שנבדקו.', sm_haveb: 'יש בטלגרם', sm_havefail: 'טלגרם לא ענה. אפשר לנסות שוב בעוד רגע.', sm_noconn: 'צריך להתחבר לטלגרם כדי לבדוק.', sm_try: 'אפשר לכתוב כאן גם שחקן, במאי, ז\'אנר, שנים, שירות צפייה או תיאור של העלילה. לדוגמה:', sm_ex: 'טום הנקס|טום הנקס ומג ראיין|קומדיות עם אדם סנדלר משנות ה-90|סדרות דומות לפאודה|כל סרטי הארי פוטר|מי שיחק בטיטאניק|קומדיות בנטפליקס בלי רומנטי|אדם מתעורר כל בוקר באותו יום'},
    en: {sm_find: 'What you asked for', sm_like: 'Similar to %s', sm_plot: 'By your description', sm_plot_t: 'Searched by the plot. The first one is the most likely.', sm_count: '%s films · %s series', sm_age: 'age %s', sm_born: 'born in %s', sm_together: 'Together: %s', sm_none2: 'No film or series has all of them.', sm_none: 'Nothing fits these filters. You can remove one of them.',
      sm_r_cast: 'Acting', sm_r_made: 'Directing and writing', sm_r_self: 'As themselves', sm_all: 'All', sm_movies: 'Films', sm_tv: 'Series', sm_s_new: 'Newest first', sm_s_old: 'Oldest first', sm_s_known: 'Best known', sm_s_rating: 'Highest rated', sm_as: 'as %s', sm_eps: '%s episodes', sm_dir: 'Directing', sm_wr: 'Writing', sm_cr: 'Creator', sm_soon: 'Coming soon', sm_more: 'Show all %s', sm_less: 'Show less', sm_x: 'Remove the filter %s', sm_other: 'Someone else?', sm_from: 'from %s', sm_to: 'until %s', sm_max: 'up to %s minutes', sm_movie: 'Film', sm_series: 'Series', sm_key: 'Searching by actor, genre and years needs a TMDB key.', sm_key_b: 'Connect TMDB', sm_only: '%s only', sm_sort: 'Order', sm_role: 'Role', sm_kind: 'Kind',
      sm_saga: 'All the films in order: %s', sm_who: 'Who is in %s', sm_trend: 'Most watched this week', sm_not: 'no %s', sm_rate: 'rated %s and up', sm_narrow: 'Narrow:', sm_unseen: 'Only what I have not seen', sm_seen: 'Watched', sm_dice: 'Surprise me', sm_have: 'Which of these do I have in Telegram?', sm_having: 'Checking Telegram... %s of %s', sm_had: 'Found in Telegram: %s of the %s checked.', sm_haveb: 'In Telegram', sm_havefail: 'Telegram did not answer. Try again in a moment.', sm_noconn: 'Connect Telegram to check this.', sm_try: 'You can also type an actor, a director, a genre, years or a description of the plot. For example:', sm_ex: 'Tom Hanks|Tom Hanks and Meg Ryan|comedies with Adam Sandler from the 90s|series similar to Fauda|all the Harry Potter movies|who played in Titanic|comedies on Netflix without romance|a man wakes up on the same day every morning'},
    ru: {sm_find: 'По вашему запросу', sm_like: 'Похоже на %s', sm_plot: 'По вашему описанию', sm_plot_t: 'Искали по сюжету. Первый вариант самый вероятный.', sm_count: 'Фильмов: %s · сериалов: %s', sm_age: 'возраст: %s', sm_born: 'год рождения: %s', sm_together: 'Вместе: %s', sm_none2: 'Нет фильмов и сериалов, где участвуют все они.', sm_none: 'С этими условиями ничего нет. Одно из них можно убрать.',
      sm_r_cast: 'Роли', sm_r_made: 'Режиссура и сценарий', sm_r_self: 'В роли себя', sm_all: 'Все', sm_movies: 'Фильмы', sm_tv: 'Сериалы', sm_s_new: 'Сначала новые', sm_s_old: 'Сначала старые', sm_s_known: 'Самые известные', sm_s_rating: 'Высокий рейтинг', sm_as: 'роль: %s', sm_eps: 'серий: %s', sm_dir: 'Режиссёр', sm_wr: 'Сценарий', sm_cr: 'Создатель', sm_soon: 'Скоро', sm_more: 'Показать все (%s)', sm_less: 'Показать меньше', sm_x: 'Убрать условие %s', sm_other: 'Другой человек?', sm_from: 'с %s', sm_to: 'до %s', sm_max: 'до %s минут', sm_movie: 'Фильм', sm_series: 'Сериал', sm_key: 'Для поиска по актёру, жанру и годам нужен ключ TMDB.', sm_key_b: 'Подключить TMDB', sm_only: 'только %s', sm_sort: 'Порядок', sm_role: 'Роль', sm_kind: 'Тип',
      sm_saga: 'Все фильмы по порядку: %s', sm_who: 'Кто участвует: %s', sm_trend: 'Самое популярное за неделю', sm_not: 'без: %s', sm_rate: 'рейтинг от %s', sm_narrow: 'Уточнить:', sm_unseen: 'Только то, что я не видел(а)', sm_seen: 'Просмотрено', sm_dice: 'Удиви меня', sm_have: 'Что из этого есть у меня в Telegram?', sm_having: 'Проверка в Telegram... %s из %s', sm_had: 'Найдено в Telegram: %s из %s проверенных.', sm_haveb: 'Есть в Telegram', sm_havefail: 'Telegram не ответил. Попробуйте чуть позже.', sm_noconn: 'Чтобы проверить, подключите Telegram.', sm_try: 'Можно написать и актёра, режиссёра, жанр, годы или описание сюжета. Например:', sm_ex: 'Том Хэнкс|Том Хэнкс и Мег Райан|комедии 90-х|сериалы похожие на Фауда|все фильмы Гарри Поттер|кто играл в Титаник|комедии на netflix без мелодрамы|человек каждое утро просыпается в один и тот же день'},
  });
  const t = TN.t;
  const lib = async (name, file) => { if (!G[name]) await TN.loadScript(file).catch(() => {}); return G[name] || null; };
  const tmdb = (p, o) => TN.tmdb(p, o || {});

  // ------------------------------------------------------------ the one AI call of a search
  const TASK = 'The input is what a viewer typed in the search box of a film and series app, in any language. Work out what they are looking for and answer with JSON only, in this shape: ' +
    '{"kind":"title","candidates":[{"title":"","original_title":"","year":null,"type":"movie","evidence":"","conf":0.5}],"people":[],"role":"any","like":"","type":"any","genres":[],"year_from":null,"year_to":null,"language":null,"keywords":[],"sort":"known","exclude_genres":[],"service":"","studio":"","rating_min":null,"franchise":""}. ' +
    'kind: title = a name of a film or series, maybe wrong, misheard, translated, transliterated, partial or a nickname; plot = a description of a story, scene, character or a quote of a film they want to recall; people = titles of given actors or directors; find = any titles that meet conditions (genre, mood, subject, years, language); like = titles similar to a given one; cast = who plays in a given title (put its name in like); franchise = all the films of one series of films (its English name in franchise); none = a channel, a sport, a song or anything else. ' +
    'candidates: for title and plot only: up to 8 real, released titles they may mean, the most likely first, with an honest conf from 0 to 1. Never invent a title. evidence: at most 14 words on why it fits what they typed. ' +
    'people: full names in English as TMDb writes them. role: cast, crew or any. like: the original name of that title. type: movie, tv or any. genres: only from ' + Object.keys(GENRES).join(', ') + '. language: ISO 639-1 code of the original language or null. keywords: up to 4 short English TMDb keywords for the subject or the mood. sort: known, rating or new. exclude_genres: genres they do not want. service: one of ' + Object.keys(SERVICES).join(', ') + ' or empty. studio: one of ' + Object.keys(STUDIOS).join(', ') + ' or empty. rating_min: 0 to 10 or null.';
  const mem = new Map();
  function read(q, o) {
    const k = TN.lang() + '|' + norm(q);
    if (!mem.has(k)) { const p = readNow(str(q).trim(), o || {}); mem.set(k, p); p.then((r) => { if (r && r.failed) mem.delete(k); }, () => mem.delete(k)); if (mem.size > 40) mem.delete(mem.keys().next().value); }
    return mem.get(k);
  }
  async function readNow(q, o) {                 // -> {kind, candidates, ..., items (checked titles)} | {failed} | null (no key)
    const F = await lib('TNFind', 'aisearch.js'), AI = F ? await lib('TNAI', 'ai.js') : null;
    if (!AI || !AI.keys().any) return null;
    const key = 'read2:' + TN.lang() + ':' + await F.hash(F.norm(q)), had = await F.cacheGet(key).catch(() => null);
    if (had) return had;
    try {
      const user = TASK + '\n\nAnswer language for evidence: ' + ({he: 'Hebrew', ru: 'Russian'}[TN.lang()] || 'English') + '\n\nInput:\n' + q.slice(0, 400);
      const check = (text) => { const j = F.parseJson(text); if (!j || typeof j !== 'object') return false; if (!Array.isArray(j.candidates)) j.candidates = []; return F.validate(JSON.stringify(j)) || false; };
      const r = await F._withTimeout((sg) => AI.hedge(AI.route('draft'), {system: 'You help viewers find real films and series. Answer with JSON only, no prose and no code fences.', user, json: true, maxTokens: 1100, fast: true, signal: sg, timeout: 9000}, check, {after: 0}), 9000, o.signal);
      const v = r.value, names = (l, n) => (Array.isArray(l) ? l : []).map((x) => str(x).trim()).filter(Boolean).slice(0, n), year = (y) => (+y >= 1890 && +y <= 2100 ? Math.round(+y) : null);
      const a = {kind: /^(?:title|people|plot|find|like|cast|franchise|none)$/.test(v.kind) ? v.kind : 'title', people: names(v.people, 4), role: v.role === 'cast' || v.role === 'crew' ? v.role : 'any', like: str(v.like).trim(), type: v.type === 'movie' || v.type === 'tv' ? v.type : '',
        genres: names(v.genres, 3).filter((g) => GENRES[g]), from: year(v.year_from), to: year(v.year_to), lang: /^[a-z]{2}$/.test(str(v.language)) ? v.language : '', keywords: names(v.keywords, 4), sort: v.sort === 'rating' || v.sort === 'new' ? v.sort : '',
        not: names(v.exclude_genres, 3).filter((g) => GENRES[g]), service: SERVICES[v.service] ? v.service : '', studio: STUDIOS[v.studio] ? v.studio : '', rate: +v.rating_min >= 1 && +v.rating_min < 10 ? +v.rating_min : null, saga: str(v.franchise).trim()};
      // each candidate is looked up by itself, so that how sure the AI was counts as much as how well the name fits
      a.items = a.kind !== 'title' && a.kind !== 'plot' ? [] : [].concat(...await Promise.all(F.cleanCands(v.candidates, r.provider).slice(0, 8).map((c) => F.verify([c], {signal: o.signal, models: 1}).then((l) => l.map((x) =>
        ({media: x.media, id: x.id, title: x.title, year: x.year, poster: x.poster, overview: x.overview || '', cine: x.src === 'cinemeta', score: (x.score + c.conf) / 2, why: x.why || ''})), () => []))));
      if (a.items.length || a.kind !== 'title') F.cachePut(key, a);
      return a;
    } catch (e) { return {kind: 'none', items: [], people: [], genres: [], keywords: [], failed: true}; }
  }

  // ------------------------------------------------------------ people
  const WD = 'https://www.wikidata.org/w/api.php?format=json&origin=*&';
  const getJ = (u, signal) => fetch(u, {signal}).then((r) => (r.ok ? r.json() : null));
  const script = (q) => (/[\u0590-\u05ff]/.test(q) ? 'he' : /[\u0400-\u04ff]/.test(q) ? 'ru' : 'en');
  async function facts(ids, signal) {
    const d = await getJ(WD + new URLSearchParams({action: 'wbgetentities', ids: ids.join('|'), props: 'claims'}), signal), e = (d && d.entities) || {};
    const val = (id, p) => { const c = e[id] && e[id].claims && e[id].claims[p] && e[id].claims[p][0]; return c && c.mainsnak && c.mainsnak.datavalue ? str(c.mainsnak.datavalue.value) : ''; };
    return ids.map((id) => ({movie: val(id, 'P4947'), tv: val(id, 'P4983'), person: val(id, 'P4985')}));
  }
  // a name TMDb does not know in this alphabet: Wikidata knows people by their name in every language
  async function personByWiki(name, signal) {
    const l = script(name), d = await getJ(WD + new URLSearchParams({action: 'wbsearchentities', search: name, language: l, uselang: l, type: 'item', limit: '5'}), signal);
    const ids = ((d && d.search) || []).map((x) => x.id).filter((x) => /^Q\d+$/.test(x));
    const id = ids.length ? (await facts(ids, signal)).map((x) => x.person).find((x) => /^\d+$/.test(x)) : '';
    return id ? tmdb('/person/' + id) : null;
  }
  async function person(name, cue, signal) {     // -> {best, others} | null
    const l = ((await tmdb('/search/person', {query: name, include_adult: 'false'}).catch(() => null)) || {}).results || [];
    const fit = l.filter((p) => same(name, p, cue)).sort((a, b) => (norm(b.name) === norm(name)) - (norm(a.name) === norm(name)) || (b.popularity || 0) - (a.popularity || 0));
    if (fit.length) return {best: fit[0], others: fit.slice(1, 5).filter((p) => (p.known_for || []).length)};
    const n = name.split(' ').length;
    if (n > 4 || (n < 2 && !cue) || script(name) === 'en') return null;
    const w = await personByWiki(name, signal).catch(() => null);
    return w && w.id ? {best: w, others: []} : null;
  }
  // the name in the app's own alphabet, when the catalogue has one
  const ownName = (p) => { const re = {he: /^[\u05d0-\u05ea][\u05d0-\u05ea\s'"\u05f3\u05f4.-]+$/, ru: /^[\u0400-\u04ff][\u0400-\u04ff\s.-]+$/}[TN.lang()]; return (re && (p.also_known_as || []).find((n) => re.test(n))) || p.name; };
  async function peopleAnswer(found, w, signal) {
    const got = await Promise.all(found.map((f) => Promise.all([tmdb('/person/' + f.best.id).catch(() => f.best), tmdb('/person/' + f.best.id + '/combined_credits')])));
    if (signal && signal.aborted) return null;
    const people = got.map((g, i) => ({id: found[i].best.id, name: ownName(g[0]) || found[i].best.name, photo: g[0].profile_path || found[i].best.profile_path || '', dept: g[0].known_for_department || found[i].best.known_for_department || '', born: str(g[0].birthday).slice(0, 10), died: str(g[0].deathday).slice(0, 10), bio: str(g[0].biography)}));
    const rows = shared(got.map((g) => creditRows(g[1])));
    return {kind: 'people', people, others: found.length === 1 ? found[0].others : [], items: rows, want: w};
  }

  // ------------------------------------------------------------ titles that meet conditions
  const ITEM = (x, media) => ({k: media + x.id, media, id: x.id, title: x.title || x.name || '', year: YEAR(x), date: str(x.release_date || x.first_air_date), orig: str(x.original_title || x.original_name), poster: x.poster_path || '', overview: str(x.overview), genres: x.genre_ids || (x.genres || []).map((g) => g.id), lang: x.original_language || '', rating: +x.vote_average || 0, votes: +x.vote_count || 0, pop: +x.popularity || 0});
  // who offers what: the catalogue's own list (Israel first; a service that is not sold here: as in the US)
  let offers = null;
  async function serviceOf(k) {
    const name = norm(SERVICES[k][0]);
    offers = offers || Promise.all(['IL', 'US'].map((reg) => tmdb('/watch/providers/movie', {watch_region: reg}).then((d) => [reg, (d && d.results) || []])));
    offers.catch(() => { offers = null; });
    for (const [reg, l] of await offers) { const p = l.find((x) => norm(x.provider_name) === name || (k === 'apple' && /^apple tv(?: plus)?$/.test(norm(x.provider_name)))) || l.find((x) => norm(x.provider_name).startsWith(name)); if (p) return {id: p.provider_id, reg}; }
    return null;
  }
  async function studioOf(k) { const n = STUDIOS[k][0], l = ((await tmdb('/search/company', {query: n})) || {}).results || [], same1 = l.filter((x) => norm(x.name) === norm(n)); return (same1.length ? same1 : l.slice(0, 1)).map((x) => x.id).slice(0, 6); }
  async function find(w, signal) {
    if (w.trend && !w.service && !w.studio) {
      const m = w.type || 'all', got = await Promise.all([1, 2, 3].map((page) => tmdb('/trending/' + m + '/week', {page}).then((d) => ((d && d.results) || []).filter((x) => (x.media_type || m) !== 'person').map((x) => ITEM(x, x.media_type || m)), () => [])));
      return {kind: 'find', trend: true, items: keep([].concat(...got).filter((x) => x.title), Object.assign({}, w, {type: ''})), want: w};
    }
    const offer = w.service ? await serviceOf(w.service) : null, comp = w.studio ? await studioOf(w.studio) : null;
    if ((w.service && !offer) || (w.studio && !comp.length)) return {kind: 'find', items: [], want: w};      // (never everything in the place of what was asked)
    const kw = (await Promise.all((w.keywords || []).map((k) => tmdb('/search/keyword', {query: k}).then((d) => { const l = (d && d.results) || []; return (l.find((x) => norm(x.name) === norm(k)) || l[0] || {}).id; }, () => null)))).filter(Boolean);
    const get = async (media, useKw) => {
      const day = media === 'tv' ? 'first_air_date' : 'primary_release_date', p = {include_adult: 'false', sort_by: w.sort === 'rating' ? 'vote_average.desc' : w.sort === 'new' ? day + '.desc' : 'popularity.desc', 'vote_count.gte': w.sort === 'rating' ? (w.lang && w.lang !== 'en' ? 40 : 300) : w.sort === 'new' ? 5 : w.lang && w.lang !== 'en' ? 3 : 30};
      const g = w.genres.map((x) => gid(x, media)).filter((x, i, l) => l.indexOf(x) === i);
      if (g.length) p.with_genres = g.join(',');
      if (w.lang) p.with_original_language = w.lang;
      if (w.from) p[day + '.gte'] = w.from + '-01-01';
      p[day + '.lte'] = w.to ? w.to + '-12-31' : w.sort === 'new' ? new Date().toISOString().slice(0, 10) : '';
      if (!p[day + '.lte']) delete p[day + '.lte'];
      if (w.max) { p['with_runtime.lte'] = w.max; p['with_runtime.gte'] = 1; }
      const no = (w.not || []).filter((x) => media === 'movie' || !LOOSE[x]).map((x) => gid(x, media)).filter((x) => !g.includes(x));
      if (no.length) p.without_genres = no.join(',');
      if (w.rate) { p['vote_average.gte'] = w.rate; p['vote_count.gte'] = Math.max(p['vote_count.gte'], 100); }
      if (offer) { p.with_watch_providers = offer.id; p.watch_region = offer.reg; }
      if (comp) p.with_companies = comp.join('|');
      if (useKw && kw.length) p.with_keywords = kw.join('|');
      return [].concat(...await Promise.all([1, 2, 3].map((page) => tmdb('/discover/' + media, Object.assign({page}, p)).then((d) => ((d && d.results) || []).map((x) => ITEM(x, media)), () => []))));
    };
    const kinds = w.type ? [w.type] : ['movie', 'tv'];
    let l = await Promise.all(kinds.map((m) => get(m, true)));
    if (kw.length && l[0].length + (l[1] || []).length < 6 && (w.genres.length || w.lang || w.from || w.to)) { const more = await Promise.all(kinds.map((m) => get(m, false))); l = l.map((x, i) => x.concat(more[i])); }
    if (signal && signal.aborted) return null;
    const out = [], had = new Set();
    for (let i = 0; i < Math.max(...l.map((x) => x.length)); i++) l.forEach((x) => { const r = x[i]; if (r && r.title && !had.has(r.k)) { had.add(r.k); out.push(r); } });
    return {kind: 'find', items: w.sort === 'rating' ? order(out, 'rating') : w.sort === 'new' ? order(out, 'new') : out, want: w};
  }
  async function titleOf(name) {
    const l = (((await tmdb('/search/multi', {query: name, include_adult: 'false'}).catch(() => null)) || {}).results || []).filter((x) => x.media_type === 'movie' || x.media_type === 'tv');
    return l.filter((x) => [x.title, x.name, x.original_title, x.original_name].some((n) => norm(n) === norm(name))).sort((a, b) => (b.popularity || 0) - (a.popularity || 0))[0] || l[0] || null;
  }
  // every film of one series of films
  async function saga(name, w, signal) {
    const l = (((await tmdb('/search/collection', {query: name}).catch(() => null)) || {}).results || []), nm = norm(name);
    let c = l.find((x) => norm(x.name).startsWith(nm)) || l[0], id = c && c.id;
    if (!id) { const b = await titleOf(name), d = b && b.media_type === 'movie' ? await tmdb('/movie/' + b.id).catch(() => null) : null; id = d && d.belongs_to_collection && d.belongs_to_collection.id; }
    if (!id) return null;
    c = await tmdb('/collection/' + id);
    if ((signal && signal.aborted) || !c || !(c.parts || []).length) return null;
    return {kind: 'saga', base: c.name || name, items: c.parts.map((x) => ITEM(x, 'movie')).filter((x) => x.title), want: Object.assign({}, w, {type: '', sort: ''})};
  }
  // who is in it
  async function cast(name, signal) {
    const b = await titleOf(name);
    if (!b) return null;
    const tv = b.media_type === 'tv', d = await tmdb('/' + b.media_type + '/' + b.id + (tv ? '/aggregate_credits' : '/credits'));
    if (signal && signal.aborted) return null;
    const role = (x) => x.character || (x.roles || []).map((y) => y.character).filter(Boolean).slice(0, 2).join(' / '), job = (x) => x.job || ((x.jobs || [])[0] || {}).job;
    const made = ((d && d.crew) || []).filter((x) => /^(?:Director|Creator|Writer|Screenplay)$/.test(job(x) || '')), had = new Set();
    const ppl = ((d && d.cast) || []).slice(0, 60).map((x) => ({id: x.id, name: x.name, photo: x.profile_path || '', part: str(role(x)), known_for_department: x.known_for_department || ''}));
    return ppl.length ? {kind: 'cast', base: b.title || b.name, items: ppl, crew: made.filter((x) => !had.has(x.id) && had.add(x.id)).slice(0, 6).map((x) => ({id: x.id, name: x.name, photo: x.profile_path || '', part: t('sm_' + (MADE[job(x)] || 'wr'))})), want: NONE} : null;
  }
  async function like(name, w, signal) {
    const base = await titleOf(name);
    if (!base) return null;
    const m = base.media_type, got = await Promise.all([['recommendations', 1], ['recommendations', 2], ['similar', 1]].map(([k, page]) => tmdb('/' + m + '/' + base.id + '/' + k, {page}).then((d) => (d && d.results) || [], () => [])));
    if (signal && signal.aborted) return null;
    const had = new Set([base.id]), items = [].concat(...got).filter((x) => !had.has(x.id) && had.add(x.id)).map((x) => ITEM(x, m)).filter((x) => x.title);
    return items.length ? {kind: 'like', base: base.title || base.name, items, want: Object.assign({}, w, {type: ''})} : null;
  }

  // ------------------------------------------------------------ the plot: the AI's memory and the encyclopedia's articles together
  async function plotByWiki(q, signal) {
    const l = script(q), word = {he: 'סרט', ru: 'фильм', en: 'film'}[l];
    const d = await getJ('https://' + l + '.wikipedia.org/w/api.php?' + new URLSearchParams({action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: q.slice(0, 250) + ' ' + word, gsrlimit: '20', prop: 'pageprops', ppprop: 'wikibase_item'}), signal);
    const pages = Object.values((d && d.query && d.query.pages) || {}).sort((a, b) => a.index - b.index).map((p) => p.pageprops && p.pageprops.wikibase_item).filter(Boolean);
    if (!pages.length) return [];
    const ids = (await facts(pages, signal)).map((x) => (/^\d+$/.test(x.movie) ? ['movie', x.movie] : /^\d+$/.test(x.tv) ? ['tv', x.tv] : null)).filter(Boolean).slice(0, 8);
    return (await Promise.all(ids.map(([m, id]) => tmdb('/' + m + '/' + id).then((x) => ITEM(x, m), () => null)))).filter((x) => x && x.title);
  }
  async function plot(q, ai, w, signal) {
    const wiki = TN.hasTmdbKey() ? await plotByWiki(q, signal).catch(() => []) : [];
    const by = new Map();
    ((ai && ai.items) || []).forEach((x) => by.set(x.media + x.id, Object.assign({k: x.media + x.id, sure: x.score}, x)));
    wiki.forEach((x, i) => { const o = by.get(x.k), s = 0.42 - i * 0.03; if (o) { o.sure = Math.min(1, o.sure + 0.15); if (!o.overview) o.overview = x.overview; } else by.set(x.k, Object.assign(x, {sure: s})); });
    const items = [...by.values()].filter((x) => x.sure >= 0.2).sort((a, b) => b.sure - a.sure).slice(0, 12);
    return items.length ? {kind: 'plot', items, want: w} : null;
  }
  const names = (a) => (a && a.kind === 'plot' ? a.items.filter((x) => x.sure >= 0.7).slice(0, 2).map((x) => x.title) : []);

  // ------------------------------------------------------------ what is it?
  const NONE = {type: '', genres: [], lang: '', from: null, to: null, sort: '', max: null, role: 'any', keywords: [], not: [], rate: null, service: '', studio: '', trend: false};
  async function run(q, o) {
    o = o || {};
    const text = str(q).trim(), sg = o.signal;
    if (Array.from(text).length < 2 || /^(?:https?:|www\.|t\.me\/|@)/i.test(text)) return null;
    const p = parse(text), key = TN.hasTmdbKey(), w = Object.assign({}, NONE, p), nw = norm(text).split(' ').length;
    const MN = await lib('TNMeant', 'meant.js');
    const known = !MN || !MN.known ? Promise.resolve(false) : MN.known(text).catch(() => false);
    const local = async () => {
      if (!key) return null;
      if (p.who) return cast(p.who, sg);
      if (p.like) return like(p.like, w, sg);
      if (p.saga && !(await known)) { const r = await saga(p.saga, w, sg); if (r) return r; }
      if (p.names.length && (p.cue || p.names.every((n) => n.split(' ').length <= 4))) {
        // (a name that holds "and" may be one name, so the whole of it is asked for as well)
        const found = await Promise.all(p.names.map((n) => person(n, p.cue, sg).catch(() => null)));
        if (found.every(Boolean) && (p.names.length === 1 || !(await known) || p.cue)) return peopleAnswer(found, w, sg);
      }
      if (!p.rest && !p.cue && (p.n > 1 || (p.words && p.n)) && (p.genres.length || p.not.length || p.rate || p.service || p.studio || p.trend || p.lang || p.from || p.to || p.max || (p.sort && p.words)) && !(await known)) return find(w, sg);
      return null;
    };
    const mine = await local().catch(() => null);
    if (sg && sg.aborted) return null;
    if (mine) { mine.under = mine.kind === 'people' && !p.cue && await known; if (mine.items.length || mine.kind === 'people') return mine; }
    if (await known) return null;
    const asked = !!(p.cue && p.n) || !!p.like || !!p.who || !!p.saga || p.n > 1;
    const ai = await read(text, o);
    if (sg && sg.aborted) return null;
    if (ai && !ai.failed) {
      const a = Object.assign({}, w, {type: ai.type, genres: ai.genres, from: ai.from || w.from, to: ai.to || w.to, lang: ai.lang, sort: ai.sort, keywords: ai.keywords, role: ai.role, not: ai.not, rate: ai.rate, service: ai.service, studio: ai.studio, trend: false});
      if (key && ai.kind === 'people' && ai.people.length) { const f = await Promise.all(ai.people.map((n) => person(n, true, sg).catch(() => null))); if (f.every(Boolean)) return peopleAnswer(f, a, sg); }
      if (key && ai.kind === 'like' && ai.like) return like(ai.like, a, sg);
      if (key && ai.kind === 'cast' && ai.like) return cast(ai.like, sg);
      if (key && ai.kind === 'franchise' && ai.saga) return saga(ai.saga, NONE, sg);
      if (key && ai.kind === 'find' && (a.genres.length || a.lang || a.from || a.to || a.keywords.length || a.not.length || a.rate || a.service || a.studio)) { const r = await find(a, sg); return r && r.items.length ? r : null; }
      if (ai.kind === 'plot') return plot(text, ai, NONE, sg);
      return !key && asked ? {kind: 'key', items: [], want: NONE} : null;
    }
    if (!key && asked) return {kind: 'key', items: [], want: NONE};
    return key && nw >= 5 && !asked ? plot(text, null, NONE, sg) : null;      // no AI: the encyclopedia alone
  }

  // ------------------------------------------------------------ on the page
  const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };
  const iso = (s) => '\u2068' + s + '\u2069';
  function css() {
    if (document.getElementById('sm_css')) return;
    const s = el('style');
    s.id = 'sm_css';
    s.textContent = '.sm{margin:10px 0 22px}.sm_head{display:flex;gap:16px;align-items:center;margin:6px 0 12px}.sm_ph{flex:none;width:92px;height:92px;border-radius:50%;background:var(--s2,rgba(127,127,127,.2)) center 20%/cover no-repeat}.sm_two{display:flex}.sm_two .sm_ph+.sm_ph{margin-inline-start:-26px;box-shadow:0 0 0 3px var(--bg,#111)}' +
      '.sm_head>div:last-child{min-width:0}.sm_head h2{margin:0;overflow-wrap:anywhere}.sm_head p{margin:4px 0 0}.sm_bio{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;opacity:.8;font-size:var(--fs-2,14px)}' +
      '.sm_bar{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0;align-items:center}.sm_bar[hidden]{display:none}.sm_bar .chip[aria-pressed="true"]{border-color:var(--accent,#ffc857);box-shadow:inset 0 0 0 1px var(--accent,#ffc857)}.sm h3{margin:18px 0 8px}.sm .hub_tcard .s{font-weight:600;opacity:1}' +
      'html[data-shell="phone"] .sm_tools,html[data-shell="phone"] .sm_bar .sm_bar{flex-wrap:nowrap;overflow-x:auto;max-width:100%;padding-bottom:4px;scrollbar-width:none}html[data-shell="phone"] .sm_tools>*,html[data-shell="phone"] .sm_bar .sm_bar>*{flex:none}' +
      'html[data-shell="tv"] .sm_ph{width:7rem;height:7rem}html[data-shell="tv"] .sm .hub_tgrid{padding-top:.4rem}';
    document.head.append(s);
  }
  const img = (u) => (!u ? '' : /^https?:/.test(u) ? u : TN.tmdbImg(u, 'w342'));
  const openIt = (r) => { if (r.cine) return TN.doSearch(r.title); return TN.openTitle(r.media, r.id); };
  // what was already played on this device or this account, by title
  function watchedSet() {
    const out = new Set(), add = (k) => { const m = /^(movie|tv):(\d+)(?=$|:)/.exec(str(k)); if (m) out.add(m[1] + m[2]); };
    try { (TN.store.history() || []).forEach((h) => h && add(h.key)); Object.keys(TN.get('player_resume', {}) || {}).forEach(add); } catch (e) { /* an empty history */ }
    return out;
  }
  function cardOf(r, line, seen, got) {
    const u = img(r.poster), kind = t(r.media === 'tv' ? 'sm_series' : 'sm_movie'), rt = r.rating > 0 && (r.votes || 0) >= 5 ? r.rating.toFixed(1) : '';
    const sub = [r.year || (r.date === '' && !r.cine ? t('sm_soon') : ''), kind].filter(Boolean).join(' · ');
    const c = TN.card(u, r.title, sub, () => openIt(r), '', '', {href: r.cine ? '' : '#/title/' + r.media + '/' + r.id, key: 'sm:' + r.media + r.id, mono: !u, hero: {title: r.title, meta: [sub, rt ? '★ ' + rt : '', line].filter(Boolean).join(' · '), text: r.overview || ''}});
    c.classList.add('hub_tcard');
    if (seen || got) { const b = el('span', 'badge' + (got ? ' hub_nf' : ''), t(got ? 'sm_haveb' : 'sm_seen')); c.prepend(b); }
    if (rt) { const b = el('span', 'hub_rt', '★ ' + rt); c.querySelector('.img').append(b); }
    const about = [line, r.overview].filter(Boolean).join('\n');
    if (about) { const d = el('div', 'hub_ov'); d.dir = 'auto'; if (line) { const b = el('b', '', line); b.dir = 'auto'; d.append(b); if (r.overview) d.append(document.createElement('br')); } d.append(r.overview || ''); c.append(d); }
    return c;
  }
  function age(p) {
    if (!/^\d{4}-\d\d-\d\d$/.test(p.born)) return '';
    if (p.died) return p.born.slice(0, 4) + '–' + p.died.slice(0, 4);
    const n = new Date(), b = p.born.split('-').map(Number);
    return t('sm_age', n.getFullYear() - b[0] - (n.getMonth() + 1 < b[1] || (n.getMonth() + 1 === b[1] && n.getDate() < b[2]) ? 1 : 0));
  }
  function draw(holder, a, o) {
    o = o || {};
    css();
    holder.textContent = '';
    const box = el('section', 'sm');
    holder.append(box);
    if (a.kind === 'key') { const p = el('p', 'hint', t('sm_key') + ' '); p.append(TN.button('chip', t('sm_key_b'), () => TN.go('#/services'))); box.append(p); return; }
    if (a.kind === 'cast') return drawCast(box, holder, a, o);
    const w = Object.assign({}, a.want, {genres: (a.want.genres || []).slice(), not: (a.want.not || []).slice()}), ppl = a.kind === 'people', seen = watchedSet(), got = new Map();
    let role = '', sort = ppl ? 'new' : a.kind === 'saga' ? 'old' : '', all = false, unseen = false, note = '', busy = false;
    const has = {cast: 0, made: 0, self: 0};
    if (ppl) {
      a.items.forEach((r) => { if (r.self) has.self++; else if (r.cast) has.cast++; if (r.jobs.length) has.made++; });
      role = w.role === 'crew' && has.made ? 'made' : w.role === 'cast' && has.cast ? 'cast' : /Directing|Writing|Creator/.test(a.people[0].dept) && has.made ? 'made' : has.cast ? 'cast' : has.made ? 'made' : 'self';
      if (w.sort === 'rating') sort = 'rating';
      const h = el('div', 'sm_head'), ph = el('div', 'sm_two'), tx = el('div');
      a.people.forEach((p) => { const f = el('span', 'sm_ph'); f.setAttribute('aria-hidden', 'true'); if (p.photo) TN.paint(f, TN.tmdbImg(p.photo, 'w342')); ph.append(f); });
      const nm = el('h2', '', a.people.length > 1 ? t('sm_together', a.people.map((p) => iso(p.name)).join(', ')) : a.people[0].name); nm.dir = 'auto';
      tx.append(nm);
      const films = a.items.filter((r) => !r.self && r.media === 'movie').length, tv = a.items.filter((r) => !r.self && r.media === 'tv').length;
      tx.append(el('p', 'hint', [a.people.length === 1 ? age(a.people[0]) : '', t('sm_count', films, tv)].filter(Boolean).join(' · ')));
      if (a.people.length === 1 && a.people[0].bio) { const b = el('p', 'sm_bio', a.people[0].bio); b.dir = 'auto'; tx.append(b); }
      h.append(ph, tx); box.append(h);
    } else {
      const h = el('h2', '', a.kind === 'like' ? t('sm_like', TN.lang() === 'he' && !/^[\u05d0-\u05ea]/.test(a.base) ? '-' + iso(a.base) : iso(a.base)) : a.kind === 'saga' ? t('sm_saga', iso(a.base)) : t(a.kind === 'plot' ? 'sm_plot' : a.trend ? 'sm_trend' : 'sm_find'));
      box.append(h);
      if (a.kind === 'plot') box.append(el('p', 'hint', t('sm_plot_t')));
    }
    const cond = el('div', 'sm_bar'), bar = el('div', 'sm_bar'), tools = el('div', 'sm_bar sm_tools'), tell = el('p', 'hint'), out = el('div'), more = TN.button('morebtn', '', () => { all = !all; paint(); if (!all) box.scrollIntoView({block: 'start'}); });
    more.setAttribute('data-k', 'more:smart');
    tell.setAttribute('role', 'status');
    box.append(cond, bar, tools, tell, out, more);
    let seq = 0;
    // the conditions that were understood, each can be taken off with one press
    const drop = async (f) => {
      f(); all = false;
      if (a.kind === 'find') {
        const my = ++seq;
        if (!(w.genres.length || w.not.length || w.rate || w.service || w.studio || w.trend || w.lang || w.from || w.to || w.max || w.sort || w.type || (w.keywords || []).length)) return;
        const r = await find(w).catch(() => null);
        if (my !== seq || !box.isConnected) return;
        if (r) a = Object.assign({}, a, {items: r.items, trend: r.trend});
      }
      paint();
    };
    function chips() {
      cond.textContent = '';
      const add = (label, f) => { const b = TN.button('chip', label + ' ✕', () => drop(f)); b.setAttribute('aria-label', t('sm_x', label)); cond.append(b); };
      w.genres.forEach((g) => add(pickL(GN[g]), () => { w.genres = w.genres.filter((x) => x !== g); }));
      w.not.forEach((g) => add(t('sm_not', pickL(GN[g])), () => { w.not = w.not.filter((x) => x !== g); }));
      if (w.rate) add(t('sm_rate', w.rate), () => { w.rate = null; });
      if (a.kind === 'find' && w.service) add(SERVICES[w.service][0], () => { w.service = ''; });
      if (a.kind === 'find' && w.studio) add(STUDIOS[w.studio][0], () => { w.studio = ''; });
      if (a.kind === 'find' && w.trend && cond.children.length) add(t('sm_trend'), () => { w.trend = false; });
      if (a.kind === 'find') (w.keywords || []).forEach((k) => add(k, () => { w.keywords = w.keywords.filter((x) => x !== k); }));
      if (w.lang) add(LN[w.lang] ? pickL(LN[w.lang]) : w.lang, () => { w.lang = ''; });
      if (w.from && w.to) add(w.from === w.to ? str(w.from) : iso(w.from + '–' + w.to), () => { w.from = w.to = null; });
      else if (w.from) add(t('sm_from', w.from), () => { w.from = null; });
      else if (w.to) add(t('sm_to', w.to), () => { w.to = null; });
      if (w.max && a.kind === 'find') add(t('sm_max', w.max), () => { w.max = null; });
      if (cond.children.length < 2 && a.kind === 'find' && !w.type) cond.textContent = '';       // (the last condition cannot go)
      cond.hidden = !cond.children.length;
      bar.textContent = '';
      const seg = (label, list, now, set) => { if (list.length < 2) return; const g = el('div', 'sm_bar'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', label); g.style.margin = '0';
        list.forEach(([v, tx]) => { const b = TN.button('chip', tx, () => { set(v); all = false; paint(); const n = bar.querySelector(`[data-v="${label}${v}"]`); if (n) n.focus({preventScroll: true}); }); b.setAttribute('aria-pressed', String(v === now)); b.setAttribute('data-v', label + v); g.append(b); }); bar.append(g); };
      if (ppl) seg(t('sm_role'), [['cast', t('sm_r_cast') + ' (' + has.cast + ')'], ['made', t('sm_r_made') + ' (' + has.made + ')'], ['self', t('sm_r_self') + ' (' + has.self + ')']].filter((x) => has[x[0]]), role, (v) => { role = v; });
      if (a.kind !== 'plot') {
        const base = keep(a.items, Object.assign({}, w, {type: ''}));
        if (w.type || (base.some((r) => r.media === 'tv') && base.some((r) => r.media === 'movie'))) seg(t('sm_kind'), [['', t('sm_all')], ['movie', t('sm_movies')], ['tv', t('sm_tv')]], w.type, (v) => { if (a.kind === 'find') drop(() => { w.type = v; }); else w.type = v; });
        seg(t('sm_sort'), (ppl ? [] : [['', t('sm_all')]]).concat([['new', t('sm_s_new')], ['old', t('sm_s_old')], ['known', t('sm_s_known')], ['rating', t('sm_s_rating')]]).filter((x) => x[0] !== ''), sort, (v) => { sort = v; });
      }
      if (a.others && a.others.length) { const g = el('div', 'sm_bar'); g.append(el('span', 'hint', t('sm_other'))); a.others.forEach((p) => { const b = TN.button('chip', p.name, async () => {
        const r = await peopleAnswer([{best: p, others: [{id: a.people[0].id, name: a.people[0].name}].concat(a.others.filter((x) => x !== p))}], a.want).catch(() => null);
        if (r && box.isConnected) draw(holder, r, o);
      }); b.dir = 'auto'; g.append(b); }); bar.append(g); }
    }
    // narrowing by one press, only what was not seen, a surprise, and what of it is in the account's Telegram
    function drawTools(l, rows) {
      const kf = document.activeElement && tools.contains(document.activeElement) ? document.activeElement.getAttribute('data-v') : '';
      tools.textContent = '';
      const add = (v, tx, f, on) => { const b = TN.button('chip', tx, f); b.setAttribute('data-v', v); if (on !== undefined) b.setAttribute('aria-pressed', String(on)); tools.append(b); return b; };
      if (a.kind !== 'plot') {
        const f = facets(l, w);
        if (f.length) tools.append(el('span', 'hint', t('sm_narrow')));
        f.forEach(([g, n]) => add('f' + g, pickL(GN[g]) + ' (' + n + ')', () => drop(() => { w.genres.push(g); })));
      }
      if (unseen || l.some((r) => seen.has(r.media + r.id))) add('unseen', t('sm_unseen'), () => { unseen = !unseen; all = false; paint(); }, unseen);
      if (l.length > 3 && a.kind !== 'plot') add('dice', '🎲 ' + t('sm_dice'), () => {
        let p = l.filter((r) => !seen.has(r.media + r.id) && r.year && r.rating >= 6.5 && r.votes >= 50);
        if (p.length < 3) p = l.filter((r) => r.year);
        const r = p[Math.floor(Math.random() * p.length)];
        if (r) openIt(r);
      });
      if (rows.some((r) => !r.cine && !got.has(r.k)) || busy) { const b = add('have', t('sm_have'), () => check(rows)); b.disabled = busy; }
      tools.hidden = !tools.children.length;
      if (kf) { const b = tools.querySelector(`[data-v="${kf}"]`) || tools.querySelector('.chip'); if (b) b.focus({preventScroll: true}); }
      tell.textContent = note; tell.hidden = !note;
    }
    async function check(rows) {
      if (busy) return;
      busy = true;
      const list = rows.filter((r) => r.year && !got.has(r.k)).slice(0, 24);
      let n = 0, hit = 0, bad = '';
      const say = (x) => { note = x; tell.textContent = x; tell.hidden = !x; };
      say(t('sm_having', 0, list.length));
      try {
        const S = await TN.provider('tgsearch');
        for (const r of list) {
          if (!box.isConnected) return;
          const k = await S.have([r.title, r.orig].filter(Boolean), r.year);
          if (k == null) { bad = 'sm_noconn'; break; }
          got.set(r.k, k); n++; if (k) hit++;
          say(t('sm_having', n, list.length));
          if (k) { const c = out.querySelector(`[data-key="sm:${r.media}${r.id}"]`), b0 = c && c.querySelector('.badge'); if (c) { if (b0) b0.remove(); c.prepend(el('span', 'badge hub_nf', t('sm_haveb'))); } }
        }
      } catch (e) { bad = 'sm_havefail'; }
      busy = false;
      say(bad ? t(bad) : t('sm_had', hit, n));
      drawTools(now1.l, now1.rows);
    }
    let now1 = {l: [], rows: []};
    const lineOf = (r) => (a.kind === 'plot' ? r.why || '' : !ppl ? '' : [role === 'made' ? r.jobs.map((j) => t('sm_' + j)).join(', ') : r.part && !r.self ? t('sm_as', iso(r.part)) : '', r.media === 'tv' && r.eps ? t('sm_eps', r.eps) : ''].filter(Boolean).join(' · '));
    function paint() {
      chips();
      let l = a.items;
      if (ppl) l = l.filter((r) => (role === 'made' ? r.jobs.length : role === 'self' ? r.self : r.cast && !r.self));
      if (a.kind !== 'plot') l = keep(l, a.kind === 'find' ? {type: w.type, rate: w.rate, not: w.not} : w);
      if (unseen) l = l.filter((r) => !seen.has(r.media + r.id));
      if (sort) l = order(l, sort);
      const top = ppl ? 24 : 12, rows = all ? l : l.slice(0, top);
      now1 = {l, rows};
      drawTools(l, rows);
      out.textContent = '';
      if (!l.length) out.append(el('p', 'msg', t(ppl && a.people.length > 1 && !a.items.length ? 'sm_none2' : 'sm_none')));
      let grid = null, last = null;
      const now = new Date().toISOString().slice(0, 10);
      for (const r of rows) {
        // by years: a heading for every ten of them
        const d = sort !== 'new' && sort !== 'old' ? '' : !r.date || r.date > now ? t('sm_soon') : Math.floor(r.year / 10) * 10 + '–' + Math.min(new Date().getFullYear(), Math.floor(r.year / 10) * 10 + 9);
        if (!grid || d !== last) { if (d) { const h = el('h3', '', iso(d)); out.append(h); } grid = el('div', 'grid hub_tgrid'); out.append(grid); last = d; }
        grid.append(cardOf(r, lineOf(r), seen.has(r.media + r.id), got.get(r.k)));
      }
      more.hidden = l.length <= top;
      more.textContent = all ? t('sm_less') : t('sm_more', l.length);
      more.setAttribute('aria-expanded', String(all));
    }
    paint();
  }
  // who is in a film or a series: a press gives everything that person made
  function drawCast(box, holder, a, o) {
    const he = TN.lang() === 'he' && !/^[\u05d0-\u05ea]/.test(a.base);
    box.append(el('h2', '', t('sm_who', (he ? '-' : '') + iso(a.base))));
    let all = false;
    const g = el('div', 'grid'), more = TN.button('morebtn', '', () => { all = !all; paint(); });
    const card = (p) => {
      const c = TN.card(p.photo ? TN.tmdbImg(p.photo, 'w342') : '', p.name, p.part, async () => {
        const r = await peopleAnswer([{best: p, others: []}], Object.assign({}, NONE)).catch(() => null);
        if (r && box.isConnected) { draw(holder, r, o); holder.scrollIntoView({block: 'start'}); const f = holder.querySelector('.chip'); if (f) f.focus({preventScroll: true}); }
      }, '', '', {key: 'sp:' + p.id, mono: !p.photo});
      return c;
    };
    function paint() {
      const l = a.crew.concat(a.items), top = 18;
      g.textContent = '';
      (all ? l : l.slice(0, top)).forEach((p) => g.append(card(p)));
      more.hidden = l.length <= top; more.textContent = all ? t('sm_less') : t('sm_more', l.length); more.setAttribute('aria-expanded', String(all));
    }
    more.setAttribute('data-k', 'more:cast');
    box.append(g, more);
    paint();
  }
  // the search page before anything is typed: what can be asked
  function examples(into) {
    css();
    const p = el('p', 'hint', t('sm_try')), g = el('div', 'sm_bar');
    t('sm_ex').split('|').forEach((x) => { const b = TN.button('chip', x, () => TN.doSearch(x)); b.dir = 'auto'; g.append(b); });
    into.append(p, g);
  }
  // one person by the catalogue's number (a card of the people on the search page, #/find)
  const byId = (id, name) => peopleAnswer([{best: {id, name}, others: []}], Object.assign({}, NONE));
  G.TNSmart = {core, read, run, draw, names, examples, byId};
})(typeof self !== 'undefined' ? self : this);
