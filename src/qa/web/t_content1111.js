'use strict';
// 11.11.0 (QA round 10, content pages): the world-by-country lists follow a language switch and an HTTP error is not
// kept (iptv.js, radio.js), the TN channel file's HTTP error is not a cached empty list (iptv.js), the open catalogue's
// TMDB walk keeps the picked genre and decade (metaindex.js), a late full answer does not draw into another title's
// sheet (catalog.js), an English plot when the viewer's language has none (catalog.js seasons, app.js title).
//   node src/qa/web/t_content1111.js
const path = require('path'), fs = require('fs'), vm = require('vm'), assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); };

function context(fetchImpl, lang, extra) {
  const provs = {};
  const TN = {i18n: {add() {}}, t: (k, ...a) => k + (a.length ? ':' + a.join(',') : ''), lang: () => lang.v, rtl: () => true, on() { return () => {}; },
    registerPage() {}, registerProvider: (k, v) => { provs[k] = v; }, get: (k, d) => d, put() {}, settings: {get: (k, d) => d, helper: () => ''},
    esc: (s) => String(s), store: {favs: () => [], history: () => []}, httpsOnly: (u) => u, provider: async (k) => provs[k] || null,
    fmtNum: (x) => String(x), hasTmdbKey: () => true, card: () => ({}), tmdbImg: (p) => p};
  const ctx = vm.createContext(Object.assign({TN, console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Promise, Map, Set, URLSearchParams, Intl,
    AbortController, fetch: fetchImpl, location: {hash: ''}, document: {getElementById: () => ({}), createElement: () => ({}), head: {append() {}}}}, extra || {}));
  ctx.self = ctx;
  return {ctx, provs, TN};
}

(async () => {
  // ---- iptv.js: countries
  {
    const lang = {v: 'en'};
    let calls = 0, fail = true;
    const f = async (u) => {
      if (/countries\.json/.test(u)) { calls++; if (fail) return {ok: false, status: 503, json: async () => ({})}; return {ok: true, json: async () => [{code: 'DE', name: 'Germany'}, {code: 'IL', name: 'Israel'}, {code: 'xx'}]}; }
      return {ok: false, status: 404, json: async () => ({})};
    };
    const {ctx, provs} = context(f, lang);
    vm.runInContext(rd('iptv.js'), ctx);
    const P = provs.iptv_lib;
    ok(P && typeof P.countryList === 'function', 'iptv: countryList is reachable');
    let threw = false;
    try { await P.countryList(); } catch (e) { threw = true; }
    ok(threw, 'iptv: an HTTP error is an error, not an empty list');
    fail = false;
    const a = await P.countryList();
    ok(calls === 2 && a.length === 2 && a[0].code === 'IL', 'iptv: read again after the error; Israel first, bad codes left out');
    const deEn = a.find((c) => c.code === 'DE').name;
    lang.v = 'ru';
    const b = await P.countryList();
    const deRu = b.find((c) => c.code === 'DE').name;
    ok(calls === 2, 'iptv: the language switch does not read the file again');
    ok(deEn !== deRu || !Intl.DisplayNames, 'iptv: the names follow the language (' + deEn + ' / ' + deRu + ')');
  }
  const ip = rd('iptv.js');
  ok(/if \(!r\.ok\) throw new Error\('channels ' \+ r\.status\);/.test(ip), 'iptv: the TN channel file\'s HTTP error is thrown, not cached as empty');

  // ---- radio.js: the country names in the viewer's current language
  const ra = rd('radio.js');
  ok(/countryRows\.map\(\(c\) => \(\{code: c\.code, n: c\.n, name: regionName\(c\.code\)\}\)\)/.test(ra), 'radio: country names made per call');

  // ---- metaindex.js: the TMDB walk
  {
    const asked = [];
    const lang = {v: 'he'};
    const {ctx, provs, TN} = context(async () => ({ok: false, status: 404, json: async () => ({})}), lang);
    TN.tmdb = async (p, q) => { asked.push(Object.assign({path: p}, q)); return {total_pages: 900, total_results: 18000, results: []}; };
    vm.runInContext(rd('metaindex.js'), ctx);
    const MI = provs.metaindex;
    ok(MI.tmdbGenre('scifi', 'movie') === '878' && MI.tmdbGenre('scifi', 'tv') === '10765' && MI.tmdbGenre('nope', 'movie') === '', 'metaindex: genre codes map to TMDB ids');
    const head = {textContent: '', insertAdjacentHTML() {}};
    let step = MI.tmdbWalker({type: 'm', g: 'horror', d: '1990'}, head, {});
    await step();
    ok(asked[0].path === '/discover/movie' && asked[0].with_genres === '27', 'metaindex: the picked genre goes to TMDB');
    ok(asked[0]['primary_release_date.gte'] === '1990-01-01' && asked[0]['primary_release_date.lte'] === '1999-12-31', 'metaindex: the decade goes to TMDB');
    for (let i = 0; i < 500; i++) await step();   // past page 500 -> year mode
    const y = asked[asked.length - 1];
    ok(y['primary_release_date.gte'] === '1999-01-01', 'metaindex: the year walk starts at the decade\'s last year (' + y['primary_release_date.gte'] + ')');
    asked.length = 0;
    step = MI.tmdbWalker({type: 'a', g: 'comedy'}, head, {});
    await step();
    ok(asked[0].path === '/discover/tv' && asked[0].with_genres === '16,35', 'metaindex: anime keeps animation with the genre');
  }
  const mi = rd('metaindex.js');
  ok(/scifi: 'מדע בדיוני'|scifi: '[^']+'/.test(mi), 'metaindex: the scifi genre has a label');

  // ---- catalog.js
  const cat = rd('catalog.js');
  ok(/const mine = \+\+cineSeq;/.test(cat) && /mine === cineSeq/.test(cat), 'catalogue: a late full answer draws only into its own title\'s sheet');
  ok(/language: 'en-US'/.test(cat), 'catalogue: the seasons page asks for the English plot when there is none');

  // ---- app.js: the title page's English plot fallback, bounded in time
  const app = rd('app.js');
  ok(/const enPlot = !d\.overview && tmdbLang\(\) !== 'en-US'/.test(app) && /if \(enPlot\) d\.overview = await Promise\.race\(\[enPlot,/.test(app), 'title: the English plot when the viewer\'s language has none');

  // ES2019 guard on the changed files
  ['iptv.js', 'radio.js', 'metaindex.js', 'catalog.js'].forEach((f) => {
    const s = rd(f).replace(/\/\/.*$/gm, '').replace(/'(?:\\.|[^'\\])*'/g, "''");
    ok(!/\?\.[a-zA-Z_$[(]|\?\?|\|\|=|&&=/.test(s), 'ES2019: ' + f);
  });
  console.log('t_content1111 OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL', e && e.message || e); process.exit(1); });
