// V9.4 web/metaindex.js (the open metadata index client): run with node.
//   node src/qa/web/t_metaindex.js
// A small index is built here in memory in the SCHEMA.md format (16-byte records, ids / names / search files), then:
// decoding, filters + facet part skipping, a resumable cursor in rank order, exact count(), search in he (niqqud,
// final letters) / ru (ё) / en, image URLs per imgKind (never a TMDB path), and the ES2019 guard on the new files.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const MI = require(path.join(WEB, 'metaindex.js'));
let n = 0, bad = 0;
function ok(c, what) { n++; if (!c) { bad++; console.log('FAIL ' + what); } }
function eq(a, b, what) { try { assert.deepStrictEqual(a, b); ok(true, what); } catch (e) { ok(false, what + ' -> ' + JSON.stringify(a)); } }

// ---- normalisation
eq(MI.norm('הַמַּטְרִיקְס'), ['המטריקס'], 'he: niqqud dropped');
eq(MI.norm('שלום עולם'), ['שלומ', 'עולמ'], 'he: final letters to regular');
eq(MI.norm('Ёлки'), ['елки'], 'ru: ё -> е, lower case');
eq(MI.norm('Amélie: (2001)'), ['amelie', '2001'], 'accents and punctuation');
eq(MI.norm('A b cd'), ['cd'], 'tokens of 2+ characters only');
eq(MI.keyOf('matrix'), '006d00610074', 'key: hex of the first 3 code points');
eq(MI.keyOf('ab'), '00610062_', 'key: 2-char tokens');
const vec = path.join(__dirname, '..', 'catalog', 'norm_vectors.json');
if (fs.existsSync(vec)) {
  const V = JSON.parse(fs.readFileSync(vec, 'utf8'));
  (Array.isArray(V) ? V : V.vectors || []).forEach((v) => { const i = v.in, o = v.tokens; eq(MI.norm(i), o, 'shared vector ' + JSON.stringify(i)); });
}

// ---- a fixture index (2 parts x 4 records, partSize 4)
const dict = {genre: ['action', 'comedy', 'drama'], country: ['US', 'IL', 'RU'], lang: ['en', 'he', 'ru']};
const T = [   // type, year, genres bits, country idx+1, country2, lang+1, flags, imgKind, ids, names {he,en,ru,o}
  [1, 1999, 1, 1, 0, 1, 4 | 8 | 16, 1, ['wQ83495', 603, 'tt0133093', 0, 0, '', 'מטריקס', ''], {he: 'הַמַּטְרִיקְס', en: 'The Matrix', ru: 'Матрица', o: 'The Matrix'}],
  [2, 2008, 4, 1, 0, 1, 4, 2, ['t169', 0, 'tt0903747', 169, 0, '', '', '/uploads/images/medium_portrait/0/2400.jpg'], {he: '', en: 'Breaking Bad', ru: 'Во все тяжкие', o: 'Breaking Bad'}],
  [1, 2014, 2 | 4, 2, 1, 2, 1, 0, ['wQ1', 0, '', 0, 0, '', '', ''], {he: 'גט', en: 'Gett', ru: '', o: 'גט'}],
  [3, 1998, 1, 0, 0, 0, 4, 3, ['n5', 0, '', 0, 1, '', '', 'https://cdn.myanimelist.net/images/anime/4/19644.jpg'], {he: '', en: 'Cowboy Bebop', ru: 'Ковбой Бибоп', o: 'カウボーイビバップ'}],
  [4, 1922, 0, 0, 0, 0, 4, 4, ['iNosferatu', 0, '', 0, 0, 'nosferatu', '', ''], {he: '', en: 'Nosferatu', ru: 'Носферату', o: 'Nosferatu'}],
  [1, 2003, 1, 1, 0, 1, 4 | 8 | 16, 1, ['wQ2', 604, 'tt0234215', 0, 0, '', '', ''], {he: 'מטריקס רילודד', en: 'The Matrix Reloaded', ru: 'Матрица: Перезагрузка', o: 'The Matrix Reloaded'}],
  [2, 2019, 4, 3, 0, 3, 2, 0, ['wQ3', 0, '', 0, 0, '', '', ''], {he: '', en: 'Ёлки series', ru: 'Ёлки', o: 'Ёлки'}],
  [1, 2016, 2, 2, 0, 2, 1, 0, ['wQ4', 0, '', 0, 0, '', '', ''], {he: 'שלום עולם', en: 'Hello World', ru: '', o: 'שלום עולם'}],
];
const PS = 4, parts = 2;
const files = {};
const toks = new Map();
for (let p = 0; p < parts; p++) {
  const buf = new ArrayBuffer(PS * 16), v = new DataView(buf), ids = [], names = {he: [], en: [], ru: [], o: []};
  for (let i = 0; i < PS; i++) {
    const r = T[p * PS + i], o = i * 16;
    v.setUint8(o, r[0]); v.setUint8(o + 1, r[1] ? r[1] - 1870 : 0); v.setUint32(o + 2, r[2], true); v.setUint16(o + 6, r[3], true); v.setUint16(o + 8, r[4], true);
    v.setUint16(o + 10, r[5], true); v.setUint8(o + 12, r[6]); v.setUint8(o + 13, r[7]); v.setUint16(o + 14, 0, true);
    ids.push(r[8]);
    for (const l of ['he', 'en', 'ru', 'o']) { names[l].push(r[9][l]); MI.norm(r[9][l]).forEach((tk) => { if (!toks.has(tk)) toks.set(tk, new Set()); toks.get(tk).add(p * PS + i); }); }
  }
  files['core/' + MI.pad(p) + '.bin'] = buf;
  files['ids/' + MI.pad(p) + '.json'] = ids;
  for (const l of ['he', 'en', 'ru', 'o']) files['names/' + l + '/' + MI.pad(p) + '.json'] = names[l];
}
for (const [tk, rs] of toks) {
  const k = MI.keyOf(tk), f = files['search/' + k + '.json'] = files['search/' + k + '.json'] || {t: [], r: []};
  f.t.push(tk); f.r.push(Array.from(rs).sort((a, b) => a - b));
}
const open = {m: 0, s: 0, a: 0, p: 0};
T.forEach((r) => { open[{1: 'm', 2: 's', 3: 'a', 4: 'p'}[r[0]]]++; });
files['manifest.json'] = {schema: 1, build: '2026-12-06T04:12:00Z', partSize: PS, parts, total: T.length, dict, counts: {open},
  facetParts: {g: {}, c: {IL: [0, 1], RU: [1], US: [0, 1]}, l: {}, d: {}}, search: {keyLen: 3, cap: 3000}};
let fetched = [];
const io = {json: async (u) => { fetched.push(u); const k = u.replace('mem://', ''); if (!(k in files)) throw new Error('404 ' + k); return JSON.parse(JSON.stringify(files[k])); },
  bin: async (u) => { fetched.push(u); return files[u.replace('mem://', '')]; }};
const IX = MI.makeIndex(io, () => 'mem://');

(async () => {
  // decoding
  const d0 = MI.decode(files['core/p000.bin'], 0);
  eq([d0.type, d0.year, d0.genres, d0.country, d0.lang, d0.flags, d0.imgKind], [1, 1999, 1, 1, 1, 28, 1], 'record round-trip');
  eq(MI.decode(files['core/p001.bin'], 0).year, 1922, 'year offset 1870');
  // filters
  const man = await IX.manifest();
  ok(MI.compile({g: 'nope'}, man) === null, 'unknown genre -> no match');
  eq(MI.partsFor({c: 'RU'}, man), [1], 'facetParts skip a part');
  eq(MI.partsFor({g: 'action'}, man), [0, 1], 'no facet list -> every part');
  const all = async (f) => { const c = IX.cursor(f, 'en'), out = []; while (!c.done) (await c.next(3)).forEach((r) => out.push(r)); return out; };
  eq((await all({})).map((r) => r.r), [0, 1, 2, 3, 4, 5, 6, 7], 'cursor: every rank, in order, in pages of 3');
  eq((await all({type: 'm'})).map((r) => r.name), ['The Matrix', 'Gett', 'The Matrix Reloaded', 'Hello World'], 'type filter');
  eq((await all({c: 'IL'})).map((r) => r.key), ['wQ1', 'wQ4'], 'country filter (primary or second)');
  eq((await all({c: 'US'})).map((r) => r.key), ['wQ83495', 't169', 'wQ1', 'wQ2'], 'second country counts too');
  eq((await all({g: 'drama', d: '2010'})).map((r) => r.key), ['wQ1', 'wQ3'], 'genre + decade combine');
  eq((await all({he: '1'})).map((r) => r.key), ['wQ1', 'wQ4'], 'hasHe flag');
  eq((await all({y: '1922'})).map((r) => r.type), [4], 'exact year');
  // exact counts
  for (const f of [{}, {type: 'm'}, {type: 's'}, {c: 'IL'}, {g: 'action'}, {g: 'drama', d: '2010'}, {l: 'ru'}, {he: '1'}]) eq(await IX.count(f), (await all(f)).length, 'count() is exact ' + JSON.stringify(f));
  eq(await IX.count({type: 'a'}), open.a, 'count(type) = manifest counts.open');
  // search
  const s = async (q, l) => (await IX.search(q, l || 'en')).map((r) => r.key);
  eq(await s('המטריקס', 'he'), ['wQ83495'], 'he search');
  eq(await s('הַמַּטְרִיקְס', 'he'), ['wQ83495'], 'he search with niqqud');
  eq(await s('matrix'), ['wQ83495', 'wQ2'], 'en search, prefix rank order');
  eq(await s('матрица'), ['wQ83495', 'wQ2'], 'ru search');
  eq(await s('елки'), ['wQ3'], 'ru: е finds ё');
  eq(await s('שלום עולם'), ['wQ4'], 'he: final letters, two tokens intersect');
  eq(await s('matrix reloaded'), ['wQ2'], 'two tokens intersect');
  eq(await s('reload'), ['wQ2'], 'token prefix');
  eq(await s('zz'), [], 'no hit');
  eq((await IX.search('матрица', 'ru'))[0].name, 'Матрица', 'names in the UI language');
  eq((await IX.search('gett', 'ru'))[0].name, 'Gett', 'fallback to en when the language has no name');
  // 11.0.1: aliases() - the names of one title for the link search without a TMDB key
  const al = await IX.aliases({title: 'המטריקס', type: 'movie', tmdb: 603});
  eq(al && al.names, ['The Matrix', 'המטריקס', 'Матрица'], 'aliases: by TMDB id, every language once (en, original, he, ru), no Hebrew points');
  eq(al && [al.year, al.ids.imdb], [1999, 'tt0133093'], 'aliases: year and IMDb id');
  eq((await IX.aliases({title: 'The Matrix', type: 'movie', year: 1999})).names[1], 'המטריקס', 'aliases: by the exact name and year when there is no id');
  eq(await IX.aliases({title: 'The Matrix', type: 'movie', year: 2010}), null, 'aliases: a year far off is another film - nothing');
  eq(await IX.aliases({title: 'The Matrix', type: 'tv'}), null, 'aliases: a series is not the film of the same name');
  eq(await IX.aliases({title: 'The Matrix', type: 'movie', tmdb: 999}), null, 'aliases: another TMDB id is another title');
  eq(await IX.aliases({title: 'Matrix', type: 'movie'}), null, 'aliases: a name that is only close is not taken');
  eq((await IX.aliases({title: 'Во все тяжкие', type: 'tv'})).names, ['Breaking Bad', 'Во все тяжкие'], 'aliases: a series by its Russian name');
  // images: never a TMDB path
  const rows = await all({});
  eq(rows.map((r) => r.img), ['https://images.metahub.space/poster/medium/tt0133093/img', 'https://static.tvmaze.com/uploads/images/medium_portrait/0/2400.jpg', '',
    'https://cdn.myanimelist.net/images/anime/4/19644.jpg', 'https://archive.org/services/img/nosferatu', 'https://images.metahub.space/poster/medium/tt0234215/img', '', ''], 'image per imgKind');
  ok(!rows.some((r) => /themoviedb|tmdb\.org|\/t\/p\//.test(r.img)), 'no TMDB image in the index');
  eq(rows[0].ids, {tmdb: 603, imdb: 'tt0133093', tvmaze: 0, anilist: 0, ia: '', hewiki: 'מטריקס', wd: 'Q83495'}, 'ids');
  // one fetch per file (the part promises are shared)
  fetched = [];
  await Promise.all([IX.part(0, 'en'), IX.part(0, 'en')]);
  eq(fetched.length, 0, 'parts already fetched are not fetched again');
  // 9.4.3: a site manifest (hashes, order, nested search) - same answers, versioned URLs
  {
    eq(MI.BASE, 'https://bennymat93.github.io/TeleNova/catalog/v1/', 'base inside the TeleNova site');
    eq(MI.searchPath('05d405de05d8', {search: {nest: 1}, order: '2026-12-01'}), 'search/05d4/05de/05d8.json?o=2026-12-01', 'nested search path + order');
    eq(MI.searchPath('00610062_', {search: {nest: 1}}), 'search/0061/0062/_.json', 'nested 2-char search path');
    eq(MI.searchPath('00610062_', {search: {}}), 'search/00610062_.json', 'flat search path');
    const sf = {}, hs = {};
    Object.keys(files).forEach((k) => {
      const m = /^search\/(.{4})(.{4})(.*)\.json$/.exec(k);
      if (m) sf['search/' + m[1] + '/' + m[2] + '/' + (m[3] || '_') + '.json'] = files[k];
      else if (k !== 'manifest.json') { sf[k] = files[k]; hs[k] = 'h' + k.length; }
    });
    sf['manifest.json'] = Object.assign({}, files['manifest.json'], {order: '2026-12-01', appendFrom: 2, files: hs, search: {keyLen: 3, cap: 3000, nest: 1}});
    const sfetched = [];
    const strip = (u) => u.replace('mem://', '').replace(/\?.*$/, '');
    const sio = {json: async (u) => { sfetched.push(u); const k = strip(u); if (!(k in sf)) throw new Error('404 ' + k); return JSON.parse(JSON.stringify(sf[k])); },
      bin: async (u) => { sfetched.push(u); return sf[strip(u)]; }};
    const SX = MI.makeIndex(sio, () => 'mem://');
    eq((await SX.search('matrix', 'en')).map((r) => r.key), ['wQ83495', 'wQ2'], 'site layout: en search');
    ok(sfetched.some((u) => u === 'mem://core/p000.bin?h=' + hs['core/p000.bin']), 'part URL carries its hash');
    ok(sfetched.some((u) => /^mem:\/\/search\/[0-9a-f]{4}\/[0-9a-f]{4}\/[0-9a-f_]+\.json\?o=2026-12-01$/.test(u)), 'search URL nested + order');
  }
  // the builder's own fixture (src/qa/web/fixtures/catalog/v1, B1), when it is there: counts and search agree
  const FX = path.join(__dirname, 'fixtures', 'catalog', 'v1');
  if (fs.existsSync(path.join(FX, 'manifest.json'))) {
    const fio = {json: async (u) => JSON.parse(fs.readFileSync(path.join(FX, u.replace('fx://', '')), 'utf8')),
      bin: async (u) => { const b = fs.readFileSync(path.join(FX, u.replace('fx://', ''))); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }};
    const FIX = MI.makeIndex(fio, () => 'fx://');
    const fm = await FIX.manifest();
    const cAll = FIX.cursor({}, 'en'), every = [];
    while (!cAll.done) (await cAll.next(500)).forEach((r) => every.push(r));
    eq(every.length, fm.total, 'fixture: every record reached');
    for (const [k, ty] of [['m', 1], ['s', 2], ['a', 3], ['p', 4]]) eq(every.filter((r) => r.type === ty).length, fm.counts.open[k], 'fixture: counts.open.' + k);
    eq(every.filter((r) => r.rec.flags & 1).length, fm.counts.open.withHe, 'fixture: withHe');
    eq(every.filter((r) => r.rec.flags & 64).length, fm.counts.open.withEps, 'fixture: withEps (flag 64)');
    eq(await FIX.count({flag: 64}), fm.counts.open.withEps, 'fixture: count flag 64 = withEps');
    const cE = FIX.cursor({flag: 64}, 'en'); let nE = 0;
    while (!cE.done) nE += (await cE.next(500)).length;
    eq(nE, fm.counts.open.withEps, 'fixture: Episodes list length = header count');
    for (const g of Object.keys(fm.counts.byGenre || {}).slice(0, 5)) eq(await FIX.count({g}), fm.counts.byGenre[g], 'fixture: count genre ' + g);
    for (const c of Object.keys(fm.counts.byCountry || {}).slice(0, 5)) {
      const i = fm.dict.country.indexOf(c) + 1;
      eq(every.filter((r) => r.rec.country === i || r.rec.country2 === i).length, fm.counts.byCountry[c], 'fixture: byCountry ' + c);
    }
    const named = every.filter((r) => r.name && MI.norm(r.name).length).slice(0, 8);
    for (const r of named) ok((await FIX.search(r.name, 'en', 3000)).some((x) => x.r === r.r), 'fixture: search finds ' + r.name);
    ok(!every.some((r) => /\/t\/p\/|themoviedb/.test(r.img)), 'fixture: no TMDB image');
  }
  // 9.4.1 (4יז): the Global catalogue switches - master + per part; counts, cursor and search follow them exactly
  {
    const S = {};
    const get = (k, d) => (k in S ? S[k] : d);
    const GX = MI.makeIndex(io, () => 'mem://', () => MI.activeParts(get));
    const keys = async (f) => { const c = GX.cursor(f || {}, 'en'), out = []; while (!c.done) (await c.next(3)).forEach((r) => out.push(r.key)); return out; };
    eq(MI.activeParts(get), {on: true, parts: {wikidata: true, tvmaze: true, animedb: true, archive: true, tmdb: true}, all: true, any: true}, 'switches: all on by default');
    eq(MI.srcsOf(['wQ1', 0, '', 169, 0, '']), ['wikidata', 'tvmaze'], 'srcsOf: key + every source id');
    eq(MI.srcsOf(['iNosferatu', 0, '', 0, 0, 'nosferatu']), ['archive'], 'srcsOf: archive');
    eq(MI.srcsOf(['n5', 0, '', 0, 1, '']), ['animedb'], 'srcsOf: animedb');
    eq((await keys()).length, 8, 'all on: every title');
    S.gcat_wikidata = false;
    eq(await keys(), ['t169', 'n5', 'iNosferatu'], 'wikidata off: only the other parts');
    eq(await GX.count({}), 3, 'wikidata off: exact count');
    eq(await GX.count({type: 'm'}), 0, 'wikidata off: count by type scans, not the build totals');
    eq((await GX.search('matrix', 'en')).length, 0, 'wikidata off: search follows');
    S.gcat_wikidata = 'false'; S.gcat_tvmaze = false;
    eq(await keys(), ['n5', 'iNosferatu'], 'two parts off (a synced "false" string counts as off)');
    S.gcat_wikidata = true; S.gcat_tvmaze = true; S.gcat_on = false;
    eq(MI.activeParts(get).parts, {wikidata: false, tvmaze: false, animedb: false, archive: false, tmdb: false}, 'master off: every part off');
    eq(await keys(), [], 'master off: nothing listed (the app as before 9.4)');
    eq(await GX.count({}), 0, 'master off: count 0');
    eq(await GX.search('matrix', 'en'), [], 'master off: no search');
    delete S.gcat_on;
    eq(await GX.count({flag: 8}), 2, 'flag filter (hasTmdb) for the TMDB rows');
    eq(await GX.count({flag: 1}), await IX.count({he: '1'}), 'flag 1 = hasHe');
  }  // ES2019 guard on the V9.4 web files
  for (const f of ['metaindex.js', 'stats.js']) {
    const src = fs.readFileSync(path.join(WEB, f), 'utf8').replace(/\/\/[^\n]*/g, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
    ok(!/\?\.(?!\d)/.test(src), f + ': no ?.');
    ok(!/\?\?/.test(src), f + ': no ??');
    ok(!/allSettled|\b\d+n\b/.test(src), f + ': no allSettled / BigInt');
  }
  // the browser side loads in a stub shell and registers the page and the search provider
  {
    const vm = require('vm');
    const reg = {}, pages = {};
    const TN = {esc: String, t: (k) => k, i18n: {add() {}}, registerPage(k, f) { pages[k] = f; }, registerProvider(nm, impl) { reg[nm] = impl; }, settings: {get: (k, d) => d},
      lang: () => 'he', hasTmdbKey: () => false, fetchT: async () => { throw new Error('no network in tests'); }};
    const ctx = {TN, console, URLSearchParams, Intl, DataView, ArrayBuffer, Promise};
    ctx.self = ctx;
    try { vm.runInNewContext(fs.readFileSync(path.join(WEB, 'metaindex.js'), 'utf8'), ctx); ok(true, 'metaindex.js loads in a shell'); } catch (e) { ok(false, 'metaindex.js loads in a shell: ' + e.message); }
    ok(typeof pages.browse === 'function', 'page #/browse registered');
    ok(reg.metaindex && reg.metaindex.kinds.indexOf('search') >= 0 && typeof reg.metaindex.search === 'function', 'search provider registered');
    eq(reg.metaindex ? (await reg.metaindex.search('matrix')).length : -1, 0, 'offline search -> [] (never throws into the hub)');
    eq(reg.metaindex.base(), MI.BASE, 'default base URL');
  }
  // ---- 9.4.9 (0ה): endless scroll on WebKit - the fallback logic of autoMore (no IntersectionObserver at all)
  {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    eq(MI.viewH({innerHeight: 0, document: {documentElement: {clientHeight: 640}}, visualViewport: {height: 600}}), 640, 'viewH: innerHeight 0 (iOS standalone) -> clientHeight');
    eq(MI.viewH({innerHeight: 700, document: {documentElement: {clientHeight: 640}}}), 700, 'viewH: the largest');
    eq(MI.viewH({}), 800, 'viewH: nothing known -> 800');
    ok(MI.nearView({top: 1500, bottom: 1520}, 700) && !MI.nearView({top: 1700, bottom: 1720}, 700), 'nearView: within 900 px below the screen');
    ok(!MI.nearView({top: 0, bottom: 0}, 700, false), 'nearView: a marker that is not rendered (display:none) is not near');
    ok(MI.nearView({top: 0, bottom: 0}, 700, true) && MI.nearView({top: 10, bottom: 30}, 700), 'nearView: on screen');
    ok(!MI.nearView(null, 700) && !MI.nearView({top: -900, bottom: -880}, 700), 'nearView: no rect / far above');
    function world(opt) {
      opt = opt || {};
      const L = [];
      const hook = (who) => ({
        addEventListener: (ev, fn, o) => L.push([who, ev, fn, o]),
        removeEventListener: (ev, fn) => { const i = L.findIndex((x) => x[0] === who && x[1] === ev && x[2] === fn); if (i >= 0) L.splice(i, 1); },
      });
      const W = Object.assign({innerHeight: 700, polls: [], cleared: 0, setTimeout, clearTimeout,
        setInterval: (fn) => { W.polls.push(fn); return W.polls.length; }, clearInterval: () => { W.cleared++; },
        document: Object.assign({documentElement: {clientHeight: 700}}, hook('doc')), visualViewport: Object.assign({height: 700}, hook('vv'))}, hook('win'));
      if (opt.io) W.IntersectionObserver = opt.io;
      const marker = {top: 5000, rendered: true, isConnected: true, getBoundingClientRect() { return {top: this.top, bottom: this.top + 20}; }, getClientRects() { return this.rendered ? [1] : []; }};
      const fire = (who, ev) => L.filter((x) => x[0] === who && x[1] === ev).forEach((x) => x[2]({type: ev}));
      return {W, L, marker, fire};
    }
    // a: no IO - the first page loads at once, the next ones on scroll (throttled), nothing while the marker is far
    {
      const {W, L, marker, fire} = world();
      let steps = 0, aliveNow = true;
      const stop = MI.autoMore(W, marker, async () => { steps++; return true; }, () => aliveNow, null);
      await sleep(20);
      eq(steps, 1, 'fallback: the first step runs without any observer');
      ok(L.some((x) => x[0] === 'doc' && x[1] === 'scroll' && x[3] && x[3].capture === true && x[3].passive === true), 'fallback: capture + passive scroll listener on the document');
      ok(['resize', 'orientationchange', 'pageshow'].every((ev) => L.some((x) => x[0] === 'win' && x[1] === ev)) && L.some((x) => x[0] === 'doc' && x[1] === 'touchend'), 'fallback: resize / orientationchange / pageshow / touchend too');
      ok(L.some((x) => x[0] === 'vv' && x[1] === 'scroll') && L.every((x) => x[3] && x[3].passive === true), 'fallback: the visual viewport too; every listener is passive');
      fire('doc', 'scroll'); fire('doc', 'scroll'); fire('doc', 'scroll');
      await sleep(180);
      eq(steps, 1, 'fallback: scrolling far from the end loads nothing');
      marker.top = 1200;
      fire('doc', 'scroll'); fire('doc', 'scroll');
      await sleep(180);
      ok(steps >= 2, 'fallback: a scroll that brings the marker near loads the next page (' + steps + ')');
      marker.top = 5000;
      await sleep(30);
      const s0 = steps;
      // the poll: no event at all (momentum scrolling), the marker came near
      marker.top = 900;
      W.polls.forEach((fn) => fn());
      await sleep(30);
      marker.top = 5000;
      await sleep(30);
      ok(steps > s0, 'fallback: the poll loads more when no event arrives');
      // not rendered (the page is hidden): never near
      const s1 = steps;
      marker.top = 0; marker.rendered = false;
      fire('doc', 'scroll'); W.polls.forEach((fn) => fn());
      await sleep(180);
      eq(steps, s1, 'fallback: a hidden marker loads nothing');
      // the list went away: the next event unhooks everything
      aliveNow = false; marker.rendered = true; marker.top = 100;
      fire('win', 'resize');
      await sleep(180);
      eq([steps, L.length, W.cleared], [s1, 0, 1], 'fallback: a dead list stops - listeners removed, poll cleared');
      stop();
      eq(W.cleared, 1, 'stop() twice is harmless');
    }
    // b: a short page on a tall screen keeps filling until the source ends, then everything is unhooked
    {
      const {W, L, marker} = world();
      marker.top = 300;
      let steps = 0;
      MI.autoMore(W, marker, async () => { steps++; return steps < 5; }, () => true, null);
      await sleep(80);
      eq([steps, L.length, W.cleared], [5, 0, 1], 'short page: fills to the end, then stops');
    }
    // c: an IntersectionObserver that throws (old WebKit) or never fires does not break the list; a step that rejects neither
    {
      const {W, marker, fire} = world({io: function () { throw new Error('no'); }});
      let steps = 0;
      MI.autoMore(W, marker, async () => { steps++; if (steps === 2) throw new Error('net'); return true; }, () => true, null);
      await sleep(20);
      marker.top = 800; fire('doc', 'touchend');
      await sleep(180);
      marker.top = 5000;
      await sleep(30);
      ok(steps >= 3, 'IO throws / a step rejects: the scroll fallback still loads (' + steps + ')');
      let seen = null;
      const w2 = world({io: function (cb, o) { seen = o; this.observe = () => {}; this.disconnect = () => { seen.off = true; }; }});
      const st = MI.autoMore(w2.W, w2.marker, async () => false, () => true, null);
      await sleep(20);
      ok(seen && seen.rootMargin === '900px' && !('root' in seen) && seen.off === true, 'IO: viewport root, 900px margin, disconnected at the end');
      st();
    }
    // d: stats.js carries the same function (its windows scroll inside a sheet)
    {
      const cut = (f) => { const s = fs.readFileSync(path.join(WEB, f), 'utf8').replace(/\r\n/g, '\n'); const a = s.indexOf('  function viewH('), b = s.indexOf('    return stop;', a); return s.slice(a, b).replace(/(mi|st)-morebtn/, 'X'); };
      ok(cut('metaindex.js').length > 1500 && cut('metaindex.js') === cut('stats.js'), 'stats.js and metaindex.js share one autoMore');
      const src = fs.readFileSync(path.join(WEB, 'metaindex.js'), 'utf8');
      ok(/const start = \(\) => autoMore\(G, more, step/.test(src) && /if \(failed\) \{ failed = false;/.test(src), '#/browse: a failed page can be retried (tap), the list is not dead');
    }
  }
  console.log(bad ? `t_metaindex: ${bad} of ${n} FAILED` : `t_metaindex: ${n} checks OK`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack)); process.exit(1); });
