'use strict';
// node src/qa/web/t_search_audit116.js - 11.6.0 search / link sources audit: a film and an episode search through every
// provider (hub text search and the title's link list). Pure parts run directly; the rest are checked in the source.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// ---- 1. hub.parseQuery: Russian season / episode wordings (the show name was "Фауда я", or nothing was read)
{
  const TN = {i18n: {add() {}}, addHistoryHandler() {}, registerProvider() {}, registerPage() {}, esc: (x) => x, t: (k) => k};
  const sb = {TN, self: null, document: {}, console, URLSearchParams, setTimeout, clearTimeout};
  sb.self = sb;
  vm.runInNewContext(src('hub.js'), sb, {filename: 'hub.js'});
  const P = sb.TNHub.parseQuery;
  eq(P('Фауда 2 сезон 3 серия'), {show: 'Фауда', season: 2, episode: 3}, 'N сезон N серия');
  eq(P('Фауда сезон 2 серия 3'), {show: 'Фауда', season: 2, episode: 3}, 'сезон N серия N');
  eq(P('Фауда 1 сезон'), {show: 'Фауда', season: 1, episode: null}, 'N сезон');
  eq(P('Бригада серия 5'), {show: 'Бригада', season: null, episode: 5}, 'серия N');
  eq(P('Fauda S01E10'), {show: 'Fauda', season: 1, episode: 10}, 'SxxEyy unchanged');
  eq(P('פאודה עונה 2 פרק 3'), {show: 'פאודה', season: 2, episode: 3}, 'Hebrew unchanged');
  eq(P('Сериал Фауда'), {show: 'Сериал Фауда', season: null, episode: null}, '"Сериал" is no episode word');
}

// ---- 2. sources.episodeMark / judge: the episode of a link's name in every wording, ranges, underscores
{
  const S = require(path.join(WEB, 'sources.js'));
  const q = {type: 'tv', title: 'Fauda', season: 2, episode: 3};
  const why = (label) => S.judge({label, group: 'addons', url: 'https://a.example/b.mp4'}, q, {rdOn: true});
  eq(why('Fauda.S02E03.1080p'), [], 'the episode');
  eq(why('Fauda_S02E01_720p'), ['episode'], 'underscore after the code: another episode is said');
  eq(why('Fauda.S02E01E02'), ['episode'], 'a double episode without the one asked');
  eq(why('Fauda.S02E01-E08.1080p'), [], 'a range holding the episode is not "another episode"');
  eq(why('Fauda.S02E02-04'), [], 'a short range');
  eq(why('פאודה עונה 1 פרק 3'), ['episode'], 'Hebrew: another season');
  eq(why('פאודה עונה 2 פרק 3'), [], 'Hebrew: the episode');
  eq(why('Фауда 2 сезон 4 серия'), ['episode'], 'Russian: another episode');
  eq(why('Фауда сезон 2 серия 3'), [], 'Russian: the episode');
  eq(why('Fauda Episode 5'), ['episode'], 'episode number only: another one');
  eq(why('Fauda 1920x1080'), [], 'a resolution is no episode');
  eq(why('Fauda.S02.1080p'), ['pack'], 'a season pack is still a pack');
  eq(S.episodeMark('שבוע 2 פרק 3'), {s: null, e: 3, end: null}, 'the ע ending a word is no season mark');
  eq(S.episodeMark('Show S01E01 - 720p'), {s: 1, e: 1, end: null}, 'a resolution after a dash is no range');
  // 11.6.0 (C): a left edge for the Russian forms, dots as separators, a resolution after פרק; no look-behind in the file
  eq(S.episodeMark('Фауда S2 серия 3'), {s: null, e: 3, end: null}, '"S2 серия 3" is episode 3, not 2');
  eq(S.episodeMark('Фауда.2.сезон.03.серия'), {s: 2, e: 3, end: null}, 'dots between the Russian words');
  eq(S.episodeMark('Фауда 2-й сезон 3-я серия'), {s: 2, e: 3, end: null}, 'Russian ordinal endings');
  eq(S.episodeMark('פרק 720p'), null, 'a resolution after פרק is no episode');
  eq(S.episodeMark('Бригада 5 серия'), {s: null, e: 5, end: null}, 'N серия');
  eq(S.episodeMark('x12 серия 4'), {s: null, e: 4, end: null}, 'a number glued to a letter is no episode');
  ok(!/\(\?<[=!]/.test(src('sources.js')), 'sources.js: no look-behind (iOS 15 / macOS 12 WebKit does not parse it)');
  eq(S.judge({label: 'Lost.S01E04.720p.mkv', status: 'cached', group: 'rd'}, {type: 'tv', title: 'Lost', season: 1, episode: 5}, {rdOn: true}), ['episode'], 'as before');
}

// ---- 3. Real-Debrid own-account rows for the hub: a playable link is kept, a pack has none
{
  const R = require(path.join(WEB, 'rd.js'));
  const own = R.matchOwn([{id: 'A', filename: 'Film 2010', status: 'downloaded', links: ['https://real-debrid.com/d/X']},
    {id: 'B', filename: 'Film 2010 Pack', status: 'downloaded', links: ['https://real-debrid.com/d/1', 'https://real-debrid.com/d/2']},
    {id: 'C', filename: 'Film 2010 Cam', status: 'downloading', links: []}], 'film');
  eq(own.map((x) => x.link || ''), ['https://real-debrid.com/d/X', '', ''], 'only a ready one-file torrent keeps its link');
  const RS = src('rd.js');
  ok(/const attachOpen = /.test(RS) && /a = matchOwn\(items, q, o\.limit\)/.test(RS) && /return attachOpen\(a\.concat\(matchPacks\(items, q, o\.limit\)/.test(RS), 'hub rows get open()');
  ok(/if \(!bad && tok === token\(\)\) \{ ownCache = /.test(RS), 'a failed read, or one of another account, is not kept for 10 minutes');
}

// ---- 4. Telegram free search: the show name without any season / episode wording
{
  const T = src('tgsearch.js');
  const line = T.split('\n').findIndex((l) => /const SE_WORDS = /.test(l));
  ok(line > 0, 'SE_WORDS');
  const code = T.split('\n').slice(line, line + 2).join('\n').replace('const SE_WORDS', 'globalThis.SE_WORDS_T');
  vm.runInThisContext(code);
  const strip = (q) => q.replace(globalThis.SE_WORDS_T, '$1 ').replace(/\s+/g, ' ').trim();
  eq(['Fauda Season 2 Episode 4', 'fauda ep 3', 'פאודה ע2 פ3', 'Фауда сезон 2 серия 3', 'Фауда 2-й сезон 3-я серия', 'Sex Education S01E02', "Ocean's 11", 'Се7en'].map(strip),
    ['Fauda', 'fauda', 'פאודה', 'Фауда', 'Фауда', 'Sex Education', "Ocean's 11", 'Се7en'], 'show names');
  ok(/const show = want\[0\] !== null \|\| want\[1\] !== null \? q\.replace\(SE_WORDS, '\$1 '\)/.test(T), 'stripped only when an episode is asked');
  ok(!/\(\?<[=!]/.test(T), 'tgsearch.js: no look-behind (iOS 15 WebKit)');
}

// ---- 5. freevid: a service that failed is a failure, not "nothing" (each query failure was an empty list)
(async () => {
  const fetchFail = async () => ({ok: false, status: 503, json: async () => ({})});
  const prov = {};
  const TN = {i18n: {add() {}}, t: (k) => k, registerProvider: (name, p) => { prov[name] = p; }, provider: async () => null};
  const sb = {TN, fetch: fetchFail, setTimeout, clearTimeout, AbortController, console};
  vm.runInNewContext(src('freevid.js'), sb, {filename: 'freevid.js'});
  const F = prov.freevid;
  let err = null;
  try { await F.sources({title: 'Film', year: 2000}, {}); } catch (e) { err = e; }
  ok(err && /503/.test(err.message), 'both services down: the error');
  err = null;
  try { await F.sources({title: 'Show', season: 1, episode: 2}, {}); } catch (e) { err = e; }
  ok(err && /503/.test(err.message), 'an episode (Commons not asked): PeerTube down is the error');
  err = null;
  try { await F.search('Film', {}); } catch (e) { err = e; }
  ok(!!err, 'the hub search hears the failure');
  sb.fetch = async () => ({ok: true, status: 200, json: async () => ({data: [], query: {pages: {}}})});
  eq(await F.sources({title: 'Film', year: 2000}, {}), [], 'answered with nothing: no rows, no error');

  // ---- 6. the rest, in the source
  const H = src('hub.js');
  ok(/if \(name === 'rd'\) \{ const rp = list\.find/.test(H), 'Real-Debrid without an account: "not connected"');
  ok(/clearTimeout\(soft\); clearTimeout\(hardT\);/.test(H), 'the hard deadline timer is cleared');
  ok(/if \(failed \|\| late\) nFailed\+\+;/.test(H), 'a source past its hard deadline counts as not answering');
  ok(/epOk\(it, j\.name\)/.test(H) && /const EXACT = \{tgsearch: 1, telemedia: 1, rd: 1, tblib: 1, gdfiles: 1, mysrc: 1, yt: 1, dailymotion: 1, archive: 1, freevid: 1, topics: 1\}/.test(H), 'episode searches keep only that episode');
  ok(/more\.showAll = \(\) =>/.test(H) && /C\.hidden\.splice\(0\)\.forEach\(\(it\) => C\.items\.push\(it\)\)/.test(H) && /const add = filesHid\.splice\(0\);/.test(H), 'shown hidden rows join the group (24/12: a compact group, the single files)');
  ok(/if \(!r\.ok\) throw new Error\('Dailymotion HTTP '/.test(H), 'Dailymotion failure is said');
  const S2 = src('sources.js');
  ok(/if \(q\.title && TN\.provider && onP\('mysrc'\)\) start\('mysrc'/.test(S2), 'My sources off: not asked');
  ok(/if \(signal && signal\.aborted\) \{ Promise\.resolve\(p\)\.catch/.test(S2), 'withTimeout: an earlier abort ends it at once');
  const MS = src('mysources.js');
  ok(/if \(!\(o\.signal && o\.signal\.aborted\) && !skippedNow\.length\) CACHE\.set\(key/.test(MS), 'My sources: a cut-short search is not kept');
  const MI = src('metaindex.js');
  ok(/const text = \(o\.want && o\.want\.show\) \|\| q;/.test(MI), 'open index: the show name of an episode search');
  console.log('t_search_audit116 OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
