'use strict';
// node src/qa/web/t_smart.js [folder for pictures] - 11.15.1 (owner): the search box understands an actor (everything by
//   years), several people together, conditions, "like X" and a plot (web/smart.js). Pure part, then headless Chromium
//   with a stub catalogue, encyclopedia, AI and source (no network). SKIPPED without Playwright.
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web'), OUT = process.argv[2] || '';
const C = require(path.join(WEB, 'smart.js'));
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const P = (q, f) => { const w = C.parse(q); return f.split(' ').map((k) => (Array.isArray(w[k]) ? w[k].join('+') : String(w[k] == null ? '' : w[k]))).join('|'); };
const is = (q, f, want) => { const got = P(q, f); ok(got === want, `${q}: ${got} (wanted ${want})`); };
is('טום הנקס', 'names n cue', 'טום הנקס|0|false');
is('טום הנקס ומג ראיין', 'names', 'טום הנקס+מג ראיין');
is('Tom Hanks and Meg Ryan', 'names', 'Tom Hanks+Meg Ryan');
is('סרטים בכיכוב טום קרוז', 'names role type', 'טום קרוז|cast|movie');
is('סרטים שביים קלינט איסטווד', 'names role', 'קלינט איסטווד|crew');
is('קומדיות עם אדם סנדלר משנות ה-90', 'names genres from to', 'אדם סנדלר|comedy|1990|1999');
is('סרטי אימה משנות השמונים', 'genres from to rest', 'horror|1980|1989|');
is('סרטים קוריאניים אחרי 2015', 'lang from rest', 'ko|2015|');
is('סרט מתח עד 90 דקות', 'genres max rest', 'thriller|90|');
is('best thrillers 2010-2020', 'genres from to sort rest', 'thriller|2010|2020|rating|');
is('комедии 90-х', 'genres from to', 'comedy|1990|1999');
is('фильмы с Том Хэнкс', 'names', 'Том Хэнкс');
is('סדרות דומות לפאודה', 'like type', 'פאודה|tv');
is('movies like Inception', 'like', 'Inception');
// 11.15.2
is("כל סרטי ג'יימס בונד", 'saga', "ג'יימס בונד");
is('סרטי הארי פוטר לפי הסדר', 'saga', 'הארי פוטר');
is('all the Rocky movies', 'saga', 'Rocky');
is('סדרות של נטפליקס', 'service type rest', 'netflix|tv|');
is('סרטי מארוול', 'studio saga', 'marvel|');
is('קומדיות בנטפליקס בלי רומנטי', 'genres not service rest', 'comedy|romance|netflix|');
is('סרטי אימה דירוג מעל 7', 'genres rate rest', 'horror|7|');
is('סדרות הכי נצפות השבוע', 'trend type rest', 'true|tv|');
is('מי שיחק בסרט טיטאניק', 'who', 'טיטאניק');
is('cast of Friends', 'who', 'Friends');
for (const q of ['Netflix', 'Marvel', 'All the Money in the World', 'All About Eve', 'Not Okay', 'לא קל', 'No Country for Old Men']) { const w = C.parse(q); ok(w.rest === q && !w.saga && !w.who && !w.not.length && !w.service && !w.studio, 'an ordinary name is left alone: ' + q); }
{ const R = [{media: 'movie', genres: [35, 18], rating: 8}, {media: 'movie', genres: [35], rating: 5}, {media: 'movie', genres: [18, 27], rating: 7}, {media: 'tv', genres: [9648], rating: 7}, {media: 'movie', genres: [27], rating: 6}];
  ok(C.facets(R, {}).map((x) => x.join(':')).join() === 'comedy:2,horror:2,drama:2', 'what the rows can be narrowed by ' + C.facets(R, {}));
  ok(C.keep(R, {not: ['horror']}).length === 3 && C.keep(R, {rate: 7}).length === 3, 'without a genre, from a rating up'); }
// names stay names
for (const q of ['Dune 2021', 'Like Crazy', 'מלחמת הכוכבים', 'The Crown', 'Gone with the Wind', 'הילדה עם קעקוע הדרקון', 'בית הנייר', 'Lord of the Rings', 'ואדים']) { const w = C.parse(q); ok(w.rest === q && !w.cue && !w.like && !w.n, 'an ordinary name is left alone: ' + q + ' ' + JSON.stringify(w)); }
const H = {id: 1, name: 'Tom Hanks', popularity: 50, known_for: [{}]};
ok(C.same('Tom Hanks', H) && C.same('tom hank', H) && C.same('טום הנקס', H) && !C.same('Tom Hardy', H) && !C.same('Hanks', H) && !C.same('הנקס', H) && C.same('הנקס', H, true), 'the person whose name was typed');
ok(!C.same('Tim Honks', {id: 2, name: 'Tim Honks', popularity: 0.1}) || C.same('Tim Honks', {id: 2, name: 'Tim Honks'}), 'an exact name');
const rows = C.creditRows({cast: [{media_type: 'movie', id: 1, title: 'A', release_date: '1994-01-01', character: 'X', genre_ids: [35]}, {media_type: 'tv', id: 1, name: 'Talk', first_air_date: '2001-01-01', character: 'Self', genre_ids: [10767]}, {media_type: 'movie', id: 2, title: 'B', release_date: '', character: 'Y'}, {media_type: 'movie', id: 1, title: 'A', release_date: '1994-01-01', character: 'Z'}],
  crew: [{media_type: 'movie', id: 3, title: 'C', release_date: '2011-01-01', job: 'Director'}, {media_type: 'movie', id: 3, title: 'C', release_date: '2011-01-01', job: 'Writer'}, {media_type: 'movie', id: 4, title: 'D', job: 'Thanks'}]});
ok(rows.length === 4 && rows[0].part === 'X / Z' && rows[1].self && !rows[0].self && rows[3].jobs.join() === 'dir,wr', 'one row a title; appearances as themselves apart; thanks are no work');
ok(C.order(rows, 'new').map((r) => r.title).join() === 'B,C,Talk,A' && C.order(rows, 'old').map((r) => r.title).join() === 'A,Talk,C,B', 'by years, both ways, an announced one as the newest');
ok(C.shared([rows, rows.slice(0, 1)]).map((r) => r.title).join() === 'A' && C.keep(rows, {genres: ['comedy']}).length === 1 && C.keep(rows, {from: 2000, to: 2009, genres: []}).map((r) => r.title).join() === 'Talk', 'together, and by conditions');
const SRC = fs.readFileSync(path.join(WEB, 'smart.js'), 'utf8');
ok(!/\(\?<[=!]/.test(SRC) && !/\?\?|\?\.[a-zA-Z(]/.test(SRC), 'no look-behind, ?? or ?.');
const done = () => { console.log(fails ? `t_smart FAILED (${fails} of ${n})` : `t_smart OK (${n} checks)`); process.exit(fails ? 1 : 0); };
function need(name) {
  for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } }
  try { return require(name); } catch (e) { return null; }
}
const pw = need('playwright-core') || need('playwright');
if (!pw) { console.log('t_smart: browser part SKIPPED (no playwright; set PW_DIR)'); done(); }
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'};
const cr = (id, t, y, g, ch, extra) => Object.assign({media_type: 'movie', id, title: t, original_title: t, release_date: y, genre_ids: g, character: ch, popularity: 20, vote_count: 900, vote_average: 7.4, original_language: 'en', overview: 'תיאור קצר של ' + t + ', כמה מילים על העלילה שלו.'}, extra);
const M = [cr(858, 'נדודי שינה בסיאטל', '1993-06-24', [35, 10749], 'Sam Baldwin'), cr(9489, 'יש לך הודעה', '1998-12-18', [35, 10749], 'Joe Fox'), cr(13, 'פורסט גאמפ', '1994-06-23', [35, 18], 'Forrest Gump', {poster_path: '/f.jpg'}), cr(857, 'להציל את טוראי ריאן', '1998-07-24', [18, 10752], 'Captain Miller'), cr(8358, 'להתחיל מחדש', '2000-12-22', [12, 18], 'Chuck Noland'), cr(137, 'לקום אתמול בבוקר', '1993-02-11', [35, 14], 'x'),
  cr(77, 'סרט שעוד לא יצא', '', [18], 'Hero')];
const SHOW = {media_type: 'tv', id: 500, name: 'אחים לנשק', original_name: 'Band of Brothers', first_air_date: '2001-09-09', genre_ids: [18], character: 'Officer', episode_count: 1, popularity: 9, vote_count: 500, vote_average: 8.5, overview: 'מלחמה'};
const TALK = {media_type: 'tv', id: 501, name: 'תוכנית אירוח', first_air_date: '1992-05-25', genre_ids: [10767], character: 'Self', episode_count: 12};
const FAUDA = {media_type: 'tv', id: 600, name: 'פאודה', original_name: 'Fauda', first_air_date: '2015-02-15', popularity: 40, vote_count: 500, genre_ids: [18]};
const PEOPLE = {31: {id: 31, name: 'Tom Hanks', popularity: 60, known_for_department: 'Acting', profile_path: '/h.jpg', known_for: [{title: 'פורסט גאמפ'}], birthday: '1956-07-09', also_known_as: ['톰 행크스', 'טום הנקס'], biography: 'שחקן ובמאי אמריקאי.'}, 5344: {id: 5344, name: 'Meg Ryan', popularity: 20, known_for_department: 'Acting', known_for: [{title: 'יש לך הודעה'}], birthday: '1961-11-19'}};
const CREDITS = {31: {cast: M.filter((x) => x.id !== 137).concat([SHOW, TALK]), crew: [Object.assign({}, M[4], {id: 900, title: 'לארי קראון', release_date: '2011-06-30', job: 'Director'})]}, 5344: {cast: [M[0], M[1]], crew: []}};
const NAMES = {31: /^(tom hanks?|טום הנקס)$/i, 5344: /^(meg ryan|מג ראיין)$/i};
const calls = [];
function tmdb(u) {
  const p = u.pathname.replace('/3', ''), q = u.searchParams.get('query') || '';
  calls.push(p + (u.search || ''));
  const people = () => Object.keys(PEOPLE).filter((k) => NAMES[k].test(q)).map((k) => PEOPLE[k]);
  if (p === '/search/person') return {results: people()};
  if (p === '/search/multi') return {results: M.concat([FAUDA]).filter((x) => [x.title, x.name, x.original_name].some((s) => s && s.includes(q))).concat(people().map((x) => Object.assign({media_type: 'person'}, x)))};
  if (p === '/search/keyword') return {results: [{id: 4344, name: q}]};
  if (/^\/search\/(movie|tv)$/.test(p)) return {results: M.filter((x) => x.title.includes(q) || (q === 'Groundhog Day' && x.id === 137))};
  if (p === '/search/collection') return {results: /הארי/.test(q) ? [{id: 1241, name: 'הארי פוטר - האוסף'}] : []};
  if (p === '/collection/1241') return {name: 'הארי פוטר - האוסף', parts: [cr(672, 'הארי פוטר 2', '2002-11-13', [12, 14], ''), cr(671, 'הארי פוטר 1', '2001-11-16', [12, 14], ''), cr(673, 'הארי פוטר 3', '2004-05-31', [12, 14], '')]};
  if (p === '/watch/providers/movie') return {results: [{provider_id: 8, provider_name: 'Netflix'}]};
  if (p === '/tv/600/aggregate_credits') return {cast: [{id: 31, name: 'Tom Hanks', profile_path: '/h.jpg', roles: [{character: 'דורון'}]}, {id: 5344, name: 'Meg Ryan', roles: [{character: 'שירין'}]}], crew: []};
  if (/^\/trending\/tv\/week/.test(p)) return {results: u.searchParams.get('page') === '1' ? [FAUDA, SHOW] : []};
  let m = /^\/person\/(\d+)(\/combined_credits)?$/.exec(p);
  if (m) return m[2] ? CREDITS[m[1]] : PEOPLE[m[1]];
  if (/^\/discover\/movie/.test(p)) return {results: u.searchParams.get('page') === '1' ? M.slice(0, 3) : []};
  if (/^\/tv\/600\/recommendations/.test(p)) return {results: [SHOW]};
  m = /^\/movie\/(\d+)$/.exec(p);
  if (m) return M.find((x) => x.id === +m[1]) || {};
  return {results: [], genres: []};
}
const srv = http.createServer((q, r) => {
  const p = path.join(WEB, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(WEB) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, {'content-type': MIME[path.extname(p)] || 'application/octet-stream'});
  return r.end(fs.readFileSync(p));
});
(async () => {
  await new Promise((y) => srv.listen(0, '127.0.0.1', y));
  const base = `http://127.0.0.1:${srv.address().port}/`;
  let b;
  try { b = await pw.chromium.launch(process.env.CHROME_BIN ? {executablePath: process.env.CHROME_BIN} : {}); } catch (e) { console.log('t_smart: browser part SKIPPED (no Chromium)'); return done(); }
  await Promise.all([['phone', 390, 844], ['tv', 1280, 720]].map(async ([name, width, height]) => {
    const phone = name === 'phone', cx = await b.newContext({viewport: {width, height}, serviceWorkers: 'block', bypassCSP: true, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce'});
    await cx.addInitScript((sh) => { if (!localStorage.getItem('bn_cfg')) { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: '0'.repeat(32), shell: sh})); localStorage.setItem('bn_fit_offer', '1'); localStorage.setItem('bn_player_resume', JSON.stringify({'movie:13': {t: 100, d: 100, at: 1}})); } }, name);
    const pg = await cx.newPage(), errs = [], at = (m) => name + ': ' + m, J = (o) => ({body: JSON.stringify(o), contentType: 'application/json', headers: {'access-control-allow-origin': '*'}});
    pg.setDefaultTimeout(8000);
    pg.on('pageerror', (e) => errs.push(String(e)));
    await pg.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
    await pg.route('https://api.themoviedb.org/**', (r) => r.fulfill(J(tmdb(new URL(r.request().url())))));
    await pg.route('https://*.wikipedia.org/**', (r) => r.fulfill(J({query: {pages: {5: {index: 1, pageprops: {wikibase_item: 'Q488655'}}, 6: {index: 2, pageprops: {wikibase_item: 'Q1'}}}}})));
    await pg.route('https://www.wikidata.org/**', (r) => r.fulfill(J({search: [], entities: {Q488655: {claims: {P4947: [{mainsnak: {datavalue: {value: '137'}}}]}}, Q1: {claims: {}}}})));
    const search = async (q) => { await pg.evaluate((x) => TN.go('#/search/' + encodeURIComponent(x)), q); await pg.waitForFunction((x) => decodeURIComponent(location.hash).endsWith(x), q); };
    const cards = () => pg.$$eval('.sm .hub_tcard .t', (l) => l.map((x) => x.textContent)), shot = async (n2) => { if (OUT) { await pg.waitForTimeout(300); await pg.screenshot({path: path.join(OUT, 'sm_' + name + '_' + n2 + '.png')}); } };
    const chip = (tx) => pg.locator('.sm .chip', {hasText: tx}).first().click();
    try {
      await pg.goto(base + '#/');
      await pg.waitForFunction(() => window.TN && TN.provider);
      await pg.evaluate(async () => {
        window.__ai = 0; window.__asked = []; window.__key = true;
        await TN.loadScript('aisearch.js');
        const AI = {keys: () => ({any: window.__key}), route: () => [{provider: 'x', model: 'm'}], hedge: async (c, o, validate) => {
          if (/typed in the search box/.test(o.user)) window.__ai++;
          const a = /יום המרמיטה|באותו יום/.test(o.user) ? {kind: 'plot', candidates: [{title: 'Groundhog Day', original_title: 'לקום אתמול בבוקר', year: 1993, type: 'movie', evidence: 'אדם חי שוב ושוב את אותו היום', conf: 0.95}, {title: 'Not A Film', year: 2001, type: 'movie', conf: 0.9}]} : {kind: 'find', genres: ['comedy'], keywords: ['feel good'], type: 'movie'};
          return {provider: 'x', model: 'm', value: validate(JSON.stringify(a))};
        }};
        window.TNAI = AI; TN.loadAi = async () => AI;
        await TN.providers('search');
        TN.registerProvider('rd', {kinds: ['search', 'source'], label: 'rd', hasToken: () => true, async search(q) { window.__asked.push(q); return [{title: q + '.1080p.mkv', sub: '1 GB', kind: 'torrent', open() {}}]; }});
      });
      // ---- what can be asked, on the empty search page
      await pg.evaluate(() => TN.go('#/hub'));
      await pg.waitForSelector('.sm_bar .chip');
      await shot('hub');
      // ---- an actor
      await search('טום הנקס');
      await pg.waitForSelector('.sm_head');
      ok(/טום הנקס/.test(await pg.$eval('.sm_head h2', (x) => x.textContent)), at('the person'));
      ok((await cards()).join() === 'סרט שעוד לא יצא,אחים לנשק,להתחיל מחדש,יש לך הודעה,להציל את טוראי ריאן,פורסט גאמפ,נדודי שינה בסיאטל', at('everything, the newest first ' + await cards()));
      ok((await pg.$$eval('.sm h3', (l) => l.map((x) => x.textContent.replace(/[\u2066-\u2069]/g, '')).join())) === 'בקרוב,2000–2009,1990–1999', at('under its years'));
      ok(await pg.evaluate(() => window.__ai) === 0 && await pg.$eval('#modal', (x) => x.hidden), at('no AI and no window for a plain name'));
      await pg.waitForFunction(() => window.__asked.includes('טום הנקס'));
      await shot('actor');
      await chip('מהישן לחדש');
      ok((await cards())[0] === 'נדודי שינה בסיאטל', at('the oldest first'));
      await chip('בימוי וכתיבה');
      ok((await cards()).join() === 'לארי קראון', at('what they directed'));
      await chip('אירוח');
      ok((await cards()).join() === 'תוכנית אירוח', at('appearances as themselves apart'));
      // ---- two people, conditions that can be taken off
      await search('טום הנקס ומג ראיין');
      await pg.waitForFunction(() => /יחד/.test((document.querySelector('.sm_head h2') || {}).textContent || ''));
      ok((await cards()).join() === 'יש לך הודעה,נדודי שינה בסיאטל', at('only what they share ' + await cards()));
      await shot('two');
      await search('קומדיות עם טום הנקס משנות ה-90');
      await pg.waitForFunction(() => document.querySelectorAll('.sm .hub_tcard').length === 3);
      ok((await cards()).join() === 'יש לך הודעה,פורסט גאמפ,נדודי שינה בסיאטל', at('a genre and years ' + await cards()));
      await chip('קומדיה');
      ok((await cards()).length === 4 && (await cards()).includes('להציל את טוראי ריאן'), at('a condition taken off ' + await cards()));
      await shot('cond');
      // ---- conditions alone, like X
      calls.length = 0;
      await search('סרטי אימה משנות השמונים');
      await pg.waitForFunction(() => /לפי מה שביקשת/.test((document.querySelector('.sm h2') || {}).textContent || ''));
      for (let x = 0; x < 40 && !calls.some((c) => /discover\/movie/.test(c)); x++) await pg.waitForTimeout(50);      // (the last answer's heading may still be there)
      ok(calls.some((c) => /discover\/movie/.test(c) && /with_genres=27/.test(c) && /primary_release_date.gte=1980-01-01/.test(c) && /primary_release_date.lte=1989-12-31/.test(c)), at('asked from the catalogue'));
      await search('סדרות דומות לפאודה');
      await pg.waitForFunction(() => /דומים ל/.test((document.querySelector('.sm h2') || {}).textContent || ''));
      ok((await cards()).join() === 'אחים לנשק', at('like a series'));
      ok(await pg.evaluate(() => window.__ai) === 0, at('all of it with no AI'));
      // ---- 11.15.2: a series of films in order, a service, the week, who is in it
      await search('כל סרטי הארי פוטר');
      await pg.waitForFunction(() => /לפי הסדר/.test((document.querySelector('.sm h2') || {}).textContent || ''));
      ok((await cards()).join() === 'הארי פוטר 1,הארי פוטר 2,הארי פוטר 3', at('all of them in order ' + await cards()));
      await shot('saga');
      calls.length = 0;
      await search('קומדיות בנטפליקס בלי רומנטי דירוג מעל 7');
      await pg.waitForFunction(() => /לפי מה שביקשת/.test((document.querySelector('.sm h2') || {}).textContent || ''));
      for (let x = 0; x < 40 && !calls.some((c) => /discover\/movie/.test(c)); x++) await pg.waitForTimeout(50);      // (as above: the last answer's heading)
      ok(calls.some((c) => /discover\/movie/.test(c) && /with_watch_providers=8/.test(c) && /watch_region=IL/.test(c) && /without_genres=10749/.test(c) && /vote_average.gte=7/.test(c)), at('a service, without a genre, a rating ' + calls.filter((c) => /discover/.test(c)).slice(0, 1)));
      await shot('service');
      await search('סדרות הכי נצפות השבוע');
      await pg.waitForFunction(() => /נצפים השבוע/.test((document.querySelector('.sm h2') || {}).textContent || ''));
      ok((await cards()).join() === 'פאודה,אחים לנשק', at('the week'));
      await search('מי שיחק בפאודה');
      await pg.waitForFunction(() => /מי משתתף/.test((document.querySelector('.sm h2') || {}).textContent || ''));
      ok((await pg.$$eval('.sm .card', (l) => l.map((x) => x.textContent).join())).includes('דורון'), at('the cast with their parts'));
      await shot('cast');
      await pg.locator('.sm .card').first().click();
      await pg.waitForSelector('.sm_head');
      ok((await cards()).length === 7, at('a press on an actor: everything they made'));
      // ---- narrowing, seen, what is in Telegram
      ok(await pg.$$eval('.sm .hub_tcard .badge', (l) => l.map((x) => x.textContent + x.parentNode.querySelector('.t').textContent).join()) === 'נצפהפורסט גאמפ', at('what was seen is marked'));
      await chip('עוד לא ראיתי');
      ok(!(await cards()).includes('פורסט גאמפ') && (await cards()).length === 6, at('only what was not seen'));
      await chip('קומדיה (');
      ok((await cards()).join() === 'יש לך הודעה,נדודי שינה בסיאטל', at('narrowed by a press ' + await cards()));
      await pg.evaluate(async () => { const S = await TN.provider('tgsearch'); S.have = async (names) => (names[0] === 'יש לך הודעה' ? 2 : 0); });
      await chip('יש לי בטלגרם');
      await pg.waitForFunction(() => /נמצאו 1 מתוך 2/.test(document.querySelector('.sm').textContent));
      ok(await pg.$$eval('.sm .hub_nf', (l) => l.map((x) => x.parentNode.querySelector('.t').textContent).join()) === 'יש לך הודעה', at('what is in Telegram is marked'));
      await shot('tools');
      ok(await pg.evaluate(() => window.__ai) === 0, at('all of it with no AI'));
      // ---- a plot
      await search('אדם מתעורר כל בוקר באותו יום');
      await pg.waitForFunction(() => /לפי התיאור/.test((document.querySelector('.sm h2') || {}).textContent || ''));
      ok((await cards()).join() === 'לקום אתמול בבוקר' && /שוב ושוב/.test(await pg.$eval('.sm .hub_ov', (x) => x.textContent)), at('the plot, with why; an invented title is not shown ' + await cards()));
      ok(await pg.$eval('#modal', (x) => x.hidden), at('no window over the answer'));
      await pg.waitForFunction(() => window.__asked.includes('לקום אתמול בבוקר') && window.__asked.includes('אדם מתעורר כל בוקר באותו יום'));
      ok(await pg.evaluate(() => window.__ai) === 1, at('one AI call'));
      await shot('plot');
      // ---- a plot with no AI key: the encyclopedia alone
      await pg.evaluate(() => { window.__key = false; });
      await search('איש אחד תקוע בעיירה וחי שוב את היום');
      await pg.waitForFunction(() => /לפי התיאור/.test((document.querySelector('.sm h2') || {}).textContent || ''));
      ok((await cards()).join() === 'לקום אתמול בבוקר', at('a plot with no AI key'));
      // ---- a name stays a name
      await search('פאודה');
      await pg.waitForSelector('.hub_sec_titles .hub_tcard');
      await pg.waitForTimeout(800);
      ok(!(await pg.$('.sm')), at('an ordinary name: nothing on top'));
      ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), at('nothing wider than the screen'));
      await pg.evaluate(() => TN.go('#/find/' + new URLSearchParams({m: 'actor', q: 'Tom Hanks', pid: '31'})));
      await pg.waitForSelector('.ais-out .sm_head');
      ok((await cards()).length === 7, at('the same page from a card of a person'));
      ok(!errs.length, at('no script errors ' + errs));
    } catch (e) { ok(false, at(String(e).slice(0, 400))); if (OUT) await pg.screenshot({path: path.join(OUT, 'sm_' + name + '_fail.png')}); }
    await cx.close();
  }));
  await b.close(); srv.close(); done();
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
