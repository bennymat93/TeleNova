// V9.4 web/stats.js (System stats + credits): run with node.
//   node src/qa/web/t_stats.js
// 1. pure parts: grouping into categories with exact sizes, AI model ids from data/ai_models.json, repo/addons.xml parsing
// 2. static: the Settings tab and route are wired in app.js, MODULES declares metaindex + stats, TN.modules() exists,
//    every st_ / mi_ string exists in he / en / ru, the TMDB notice is in all three languages, no TMDB call without a key
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const S = require(path.join(WEB, 'stats.js'));
let n = 0, bad = 0;
function ok(c, what) { n++; if (!c) { bad++; console.log('FAIL ' + what); } }
function eq(a, b, what) { try { assert.deepStrictEqual(a, b); ok(true, what); } catch (e) { ok(false, what + ' -> ' + JSON.stringify(a)); } }

// ---- 1. pure
const items = [{name: 'a', cat: 'x'}, {name: 'b', cat: 'y'}, {name: 'c', cat: 'x'}, {name: 'd'}];
const g = S.groupBy(items, 'cat', 'other');
eq(g.map((x) => [x.cat, x.items.length]), [['x', 2], ['other', 1], ['y', 1]], 'groupBy: biggest first, then by name');
eq(S.tally(g), {cats: [['x', 2], ['other', 1], ['y', 1]], total: 4}, 'tally: exact per category and total');
eq(S.tally(g).total, items.length, 'nothing lost or doubled');
const ai = JSON.parse(fs.readFileSync(path.join(WEB, 'data', 'ai_models.json'), 'utf8'));
const models = S.aiModels(ai);
ok(models.length > 0 && models.every((m) => /^(claude|gemini)/i.test(m.name)), 'aiModels: model ids only');
eq(models.filter((m) => m.cat === 'claude').map((m) => m.name).sort(), ai.claude.models.slice().sort(), 'aiModels: the claude list exactly (fast / whole are not counted twice)');
eq(new Set(models.map((m) => m.cat + m.name)).size, models.length, 'aiModels: distinct');
const xml = '<?xml version="1.0"?><addons><addon id="plugin.video.nova" name="TeleNova" version="9.4.0"><extension/></addon>' +
  '<addon id="repository.telenova" name="Repo" version="1.0"/><addon id="script.module.x" version="2"/></addons>';
eq(S.parseAddons(xml), [{id: 'plugin.video.nova', name: 'TeleNova', version: '9.4.0'}, {id: 'repository.telenova', name: 'Repo', version: '1.0'}, {id: 'script.module.x', name: 'script.module.x', version: '2'}], 'parseAddons');
eq(['plugin.video.nova', 'repository.x', 'script.module.y', 'service.z', 'script.w', 'skin.q'].map(S.addonKind), ['video', 'repository', 'module', 'service', 'script', 'other'], 'addonKind');
const repoXml = path.join(WEB, '..', 'repo', 'addons.xml');
if (fs.existsSync(repoXml)) { const a = S.parseAddons(fs.readFileSync(repoXml, 'utf8')); ok(a.length >= 4 && a.some((x) => x.id === 'plugin.video.nova'), 'the real repo/addons.xml parses (' + a.length + ' add-ons)'); }

// ---- 2. static
const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
ok(/const SET_TABS = \[[^\]]*'stats'/.test(app), 'Settings has the stats tab');
ok(/tab === 'stats'[\s\S]{0,200}provider\('stats'\)/.test(app), 'the stats tab draws stats.js settingsPanel');
ok(/metaindex: \{pages: \['browse'\], kinds: \['search'\]\}/.test(app) && /stats: \{pages: \['stats'\], kinds: \[\]\}/.test(app), 'MODULES declares metaindex + stats');
ok(/modules: \(\) => JSON\.parse\(JSON\.stringify\(MODULES\)\)/.test(app), 'TN.modules() is a copy of MODULES');
const MOD = {};
for (const m of /const MODULES = \{([\s\S]*?)\n\};/.exec(app)[1].matchAll(/(\w+): \{pages: \[([^\]]*)\], kinds: \[([^\]]*)\]\}/g)) MOD[m[1]] = 1;
ok(Object.keys(MOD).length >= 40, 'MODULES parsed (' + Object.keys(MOD).length + ')');
for (const m of Object.keys(MOD)) ok(fs.existsSync(path.join(WEB, m + '.js')), 'module file exists: ' + m + '.js');
for (const f of ['stats.js', 'metaindex.js']) {
  const src = fs.readFileSync(path.join(WEB, f), 'utf8');
  const at = src.indexOf('TN.i18n.add(') + 'TN.i18n.add('.length;
  let depth = 0, end = at;
  for (; end < src.length; end++) { if (src[end] === '{') depth++; else if (src[end] === '}' && --depth === 0) break; }
  const I = Function('return (' + src.slice(at, end + 1) + ')')();
  const blocks = {he: Object.keys(I.he), en: Object.keys(I.en), ru: Object.keys(I.ru)};
  for (const l of ['he', 'en', 'ru']) ok(Object.values(I[l]).every((v) => typeof v === 'string' && v.length > 0), f + ': ' + l + ' strings are non-empty');
  ok(blocks.he.length > 10, f + ': strings found');
  eq(blocks.en.slice().sort(), blocks.he.slice().sort(), f + ': en has every he string');
  eq(blocks.ru.slice().sort(), blocks.he.slice().sort(), f + ': ru has every he string');
  const used = new Set((src.match(/t\('((?:st|mi)_\w+)'/g) || []).map((x) => x.slice(3, -1)).concat((src.match(/label: '((?:st|mi)_\w+)'/g) || []).map((x) => x.slice(8, -1))));
  for (const k of used) if (!/_$/.test(k) && !k.startsWith('st_tmdb_') && !k.startsWith('st_open_')) ok(blocks.he.includes(k) || /mi_/.test(k) && f === 'stats.js', f + ': ' + k + ' is defined');
}
const st = fs.readFileSync(path.join(WEB, 'stats.js'), 'utf8');
const notice = 'This product uses the TMDB API but is not endorsed or certified by TMDB';
const cred = /const CREDITS = \[([\s\S]*?)\n  \];/.exec(st)[1];
const tm = /name: 'TMDB'[\s\S]*?text: \{he: '([^']*)',\s*en: '([^']*)',\s*ru: '([^']*)'\}/.exec(cred);
ok(tm && tm.slice(1).every((x) => x.includes(notice)), 'TMDB notice in he / en / ru');
ok(/מוצר זה משתמש ב-API של TMDB/.test(tm[1]) && /использует API TMDB/.test(tm[3]), 'TMDB notice also translated');
for (const k of ['Wikidata', 'Wikipedia', 'TVmaze', 'anime-offline-database', 'Internet Archive', 'JustWatch']) ok(cred.includes("'" + k) || cred.includes(k), 'credit: ' + k);
// no TMDB request without a key: every TMDB call in metaindex.js sits behind hasTmdbKey()
const mi = fs.readFileSync(path.join(WEB, 'metaindex.js'), 'utf8');
ok(!/api\.themoviedb\.org/.test(mi) && !/api\.themoviedb\.org/.test(st), 'no direct TMDB address in the new files (only via TN.tmdb / TN.meta)');
for (const line of mi.split('\n').filter((l) => /\btmdb\('/.test(l) && !/const tmdb =/.test(l))) ok(/hasTmdbKey\(\)|tmdbCards\(\)|useTmdb|M\(\)\.walk|discover/.test(line) || /pump|\.then\(\(d\)/.test(line), 'TMDB call guarded: ' + line.trim().slice(0, 70));
ok(/if \(!\(\(row\.ids\.tmdb && tmdbCards\(\)\) \|\|/.test(mi) && /if \(!\(row\.ids\.tmdb && tmdbCards\(\)\)\) \{ poster\(row\)/.test(mi), 'card upgrade: TMDB only with a key, else the open posters');
ok(/const useTmdb = TN\.hasTmdbKey\(\)/.test(mi), 'the TMDB walk only with a key');
// the browser side registers every row without throwing (a stub shell)
let epsCheck = Promise.resolve();
{
  const vm = require('vm');
  const reg = {};
  const TN = {esc: (x) => String(x), t: (k) => k, i18n: {add() {}}, registerPage() {}, registerProvider(nm, impl) { reg[nm] = impl; }, provider: async () => null,
    lang: () => 'en', fmtNum: String, get: () => [], on: () => () => {}};
  const ctx = {TN, self: null, document: {}, navigator: {onLine: true}, console};
  ctx.self = ctx;
  try { vm.runInNewContext(fs.readFileSync(path.join(WEB, 'stats.js'), 'utf8'), ctx); ok(true, 'stats.js loads in a shell'); } catch (e) { ok(false, 'stats.js loads in a shell: ' + e.message); }
  const rows = reg.stats ? reg.stats.rows() : [];
  ok(rows.length >= 30, 'rows registered (' + rows.length + ')');
  eq(new Set(rows.map((r) => r.id)).size, rows.length, 'row ids are unique');
  ok(rows.every((r) => typeof r.count === 'function' && typeof r.list === 'function' && /^st_/.test(r.label)), 'every row counts and lists');
  ok(rows.some((r) => r.group === 'cat') && rows.some((r) => r.group === 'live'), 'both groups');
  // 9.4.1 gate: the Episodes window lists exactly the series it counts (flag 64); an old pack shows the number only
  epsCheck = (async () => {
    const ep = rows.find((r) => r.id === 'open.episodes');
    let mf = {build: 'x', counts: {open: {episodes: 900, episodesShows: 149, episodesCoverage: 0.4, withEps: 149}}, sources: {}};
    TN.provider = async () => ({manifest: async () => mf});
    const L = await ep.list();
    eq(L[0].n, 149, 'episodes: header = counted series');
    ok(!!L[0].stream && !L[0].items, 'episodes: the list streams (flag 64 filter)');
    ok(/stream: titleStream\(\{flag: 64\}\)/.test(fs.readFileSync(path.join(WEB, 'stats.js'), 'utf8')), 'episodes: streams flag 64, not every series');
    mf = {build: 'x', counts: {open: {episodes: 900, episodesShows: 149, episodesCoverage: 0.4}}, sources: {}};
    const O = await ep.list();
    ok(O[0].n === 149 && !O[0].stream && O[0].items.length === 0, 'episodes: old pack -> number only');
    // ---- 9.4.9 (0ג) "number = window": no number opens a list of another size without saying so
    eq(S.describe(10, 10), {mode: 'full', key: '', args: []}, 'describe: same size -> full');
    eq(S.describe(10, 7), {mode: 'partial', key: 'st_sum_partial', args: [7, 10]}, 'describe: undeclared difference -> partial, both numbers');
    eq(S.describe(null, 5).mode, 'full', 'describe: the number is unknown -> nothing to contradict');
    eq(S.describe(4000000, 0, 'counts'), {mode: 'counts', key: 'st_sum_counts', args: []}, 'describe: counts only');
    eq(S.describe(1000000, 312, 'sample'), {mode: 'sample', key: 'st_sum_sample', args: [312]}, 'describe: sample');
    eq(S.describe(900, 149, 'grouped'), {mode: 'grouped', key: 'st_sum_grouped', args: [149]}, 'describe: grouped');
    eq(S.describe(5, 5, 'bogus').mode, 'full', 'describe: an unknown declaration is ignored');
    eq([L.mode, !!L.by, L.browse, O.mode], ['grouped', true, '#/browse/type=s', 'grouped'], 'episodes: the window says it lists series');
    mf = {build: 'x', tmdb: {date: '2026-01-01', person: 4000000, movie: 1000000}, counts: {open: {}}, sources: {}, dict: {}};
    TN.provider = async () => ({manifest: async () => mf, count: async () => 312, link: (f) => '#/browse/type=' + f.type});
    const pe = await rows.find((r) => r.id === 'tmdb.person').list();
    eq([pe.mode, pe.browse, pe.length, S.tally(pe).total], ['counts', undefined, 0, 0], 'TMDB people: counts only, no fake one-row list, and no "Full list - Browse" link (Browse lists titles, not people)');
    ok(/st_tmdb_only/.test(pe.note), 'TMDB people: the note says why');
    const mv = await rows.find((r) => r.id === 'tmdb.movie').list();
    eq([mv.mode, mv.browse, mv[0].n, mv[0].all, (await rows.find((r) => r.id === 'tmdb.movie').count()).n], ['sample', '#/browse/type=m', 312, true, 1000000], 'TMDB movies: 1,000,000 opens a declared sample of 312 + Browse');
    for (const k of ['tv', 'collection', 'network', 'company', 'keyword']) { const x = await rows.find((r) => r.id === 'tmdb.' + k).list(); ok(x.mode === (k === 'tv' ? 'sample' : 'counts') && (k === 'tv' ? x.browse === '#/browse/type=s' : !x.browse), 'TMDB ' + k + ': declared ' + x.mode + (k === 'tv' ? ', Browse opens the series' : ', no list link')); }
    // Stremio add-ons: the number counts add-ons, so does the window (resources are categories, not more add-ons)
    TN.provider = async (nm) => (nm === 'sources' ? {addons: () => [{manifest: {name: 'A', version: '1', resources: ['stream', 'meta', {name: 'catalog'}]}}, {name: 'B', resources: []}]} : null);
    const ad = rows.find((r) => r.id === 'live.addons');
    const AL = await ad.list();
    eq([(await ad.count()).n, S.tally(AL).total, AL[0].all, AL[0].items.length], [2, 2, true, 2], 'add-ons: number = window (was 4 rows for 2 add-ons)');
    eq(JSON.parse(JSON.stringify(S.tally(AL).cats.map((c) => c[0]).sort())), ['catalog', 'meta', 'stream', '—'], 'add-ons: resources are the chips');
    // world radio: the same set on both sides (working stations), every country chip from the same filter
    const urls = [];
    ctx.URLSearchParams = URLSearchParams;
    TN.fetchT = async (u) => { urls.push(u); if (/\/stats/.test(u)) return {stations: 67270, stations_broken: 3216}; if (/\/countries/.test(u)) return [{name: 'X', iso_3166_1: 'XX', stationcount: 5}, {name: 'none', iso_3166_1: '', stationcount: 3}, {name: 'Y', iso_3166_1: 'YY', stationcount: 9}]; return [{name: 's1', countrycode: 'XX', codec: 'MP3', bitrate: 128}]; };
    const rw = rows.find((r) => r.id === 'live.radio_world');
    const RL = await rw.list();
    eq([(await rw.count()).n, S.tally(RL).total, RL[0].all, RL.mode], [67270, 67270, true, undefined], 'radio: the window is the full station list of the number');
    eq(JSON.parse(JSON.stringify(RL.slice(1).map((g) => [g.cat, g.n]))), [['Y', 9], ['X', 5]], 'radio: countries are chips of that list, biggest first');
    const pg = await RL[0].stream('').next(200);
    eq([pg.items.length, pg.done], [1, true], 'radio: the list streams stations, not countries');
    await RL[2].stream('rock').next(50);
    ok(urls.some((u) => /\/countries\?hidebroken=true/.test(u)) && urls.filter((u) => /stations\/search/.test(u)).every((u) => /hidebroken=true/.test(u)) && !urls.some((u) => /hidebroken=false/.test(u)), 'radio: broken stations are left out on both sides (the number counts working ones)');
    ok(urls.some((u) => /countrycode=XX/.test(u) && /name=rock/.test(u)), 'radio: a country chip + filter text search on the server');
    // rows that run on the stub shell: the plain lists tally to their own number
    TN.provider = async () => null;
    for (const id of ['live.ui', 'live.radio_own', 'lib.history', 'lib.favs', 'lib.searches', 'live.tools']) {
      const r = rows.find((x) => x.id === id), c = await r.count(), l = await r.list();
      ok(S.describe(c.n, S.tally(l).total, l.mode).mode === 'full', id + ': number = window (' + c.n + ')');
    }
    const stSrc = fs.readFileSync(path.join(WEB, 'stats.js'), 'utf8');
    ok(/const ds = describe\(shown, tl\.total, groups\.mode\)/.test(stSrc) && /if \(ds\.mode !== 'full'\) box\.querySelector\('h2'\)\.textContent = t\(row\.label\) \+ ' – ' \+ t\('st_mode_' \+ ds\.mode/.test(stSrc), 'the window title names a sample / grouping / counts-only / partial list');
    ok(/a\.href = groups\.browse/.test(stSrc) && /st_browse_all/.test(stSrc), 'such a window links to #/browse');
    for (const m of ['counts', 'sample', 'grouped', 'partial']) ok((stSrc.match(new RegExp('st_mode_' + m + ": '", 'g')) || []).length === 3 && (stSrc.match(new RegExp('st_sum_' + m + ": '", 'g')) || []).length === 3, 'mode ' + m + ': title + summary texts in he / en / ru');
  })();
}
epsCheck.catch((e) => ok(false, 'episodes: ' + e.message)).then(() => {
console.log(bad ? `t_stats: ${bad} of ${n} FAILED` : `t_stats: ${n} checks OK`);
process.exit(bad ? 1 : 0);
});
