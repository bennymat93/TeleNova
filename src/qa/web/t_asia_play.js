'use strict';
// node src/qa/web/t_asia_play.js - Asian series / anime in web/sources.js: absolute numbering, the add-on ids asked
// in order (IMDb SxxEyy first, then the absolute number), title forms (English, original, absolute), the next
// episode across seasons, Cinemeta's IMDb fallback, and an episode resolving to playable rows from mocked add-ons.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const S = require('../../../web/sources.js');
let n = 0;
const plain = (x) => JSON.parse(JSON.stringify(x));
const eq = (a, b, m) => { assert.deepStrictEqual(plain(a), plain(b), m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// a 3-season anime: 12 + 13 (+ specials) + 12
const show = {original_language: 'ja', origin_country: ['JP'], genres: [{id: 16}, {id: 10759}], number_of_seasons: 3,
  seasons: [{season_number: 0, episode_count: 4}, {season_number: 1, episode_count: 12}, {season_number: 2, episode_count: 13}, {season_number: 3, episode_count: 12}]};
eq(S.absEpisode(show, 1, 5), 5, 'season 1: the same number');
eq(S.absEpisode(show, 2, 3), 15, 'season 2: after 12');
eq(S.absEpisode(show, 3, 1), 26, 'specials do not count');
eq([S.absEpisode(null, 2, 3), S.absEpisode(show, 0, 1)], [0, 0], 'unknown');
eq(S.asianOf(show), {asian: true, anime: true});
eq(S.asianOf({original_language: 'ko', origin_country: ['KR'], genres: [{id: 18}]}), {asian: true, anime: false}, 'a K-drama');
eq(S.asianOf({original_language: 'en', origin_country: ['US'], genre_ids: [16]}), {asian: false, anime: false}, 'western animation');

const req = {type: 'tv', imdb: 'tt1234567', season: 2, episode: 3, abs: 15, anime: true, asian: true, title: 'Frieren', original: 'Sousou no Frieren'};
eq(S.episodeIds(req), ['tt1234567:2:3', 'tt1234567:1:15'], 'IMDb SxxEyy first, then the absolute number');
eq(S.episodeIds(Object.assign({}, req, {season: 1, episode: 5, abs: 5})), ['tt1234567:1:5'], 'no second id when they match');
eq(S.episodeIds(Object.assign({}, req, {imdb: ''})), [], 'no IMDb id: none');
eq(S.episodeIds({type: 'tv', imdb: 'tt1', season: 2, episode: 3, abs: 15}), ['tt1:2:3'], 'not Asian: SxxEyy only');
eq(S.searchForms(req), ['frieren s02e03', 'frieren 2x03', 'frieren 15', 'frieren e15', 'sousou no frieren s02e03', 'sousou no frieren 2x03', 'sousou no frieren 15', 'sousou no frieren e15'],
  'English title first, then original; each with SxxEyy and the absolute number');

eq(S.nextInShow(show, 1, 5), {season: 1, episode: 6});
eq(S.nextInShow(show, 1, 12), {season: 2, episode: 1}, 'across seasons');
eq(S.nextInShow({seasons: show.seasons.concat([{season_number: 4, episode_count: 0}])}, 3, 12), null, 'an empty season is not next');

eq(S.cinemetaPick([{id: 'tt9', name: 'Frieren Movie'}, {imdb_id: 'tt22248376', name: 'Frieren: Beyond Journey\'s End', releaseInfo: '2023-'}, {id: 'tt5', name: 'Frieren'}], 'Frieren'), 'tt5', 'exact name');
eq(S.cinemetaPick([{id: 'tt5', name: 'Frieren', releaseInfo: '1999'}], 'Frieren', 2023), '', 'wrong year');
eq(S.cinemetaPick(null, 'x'), '');

// ---- the live module with a fake TN and mocked add-on answers: an episode resolves to playable rows
(async () => {
  const asked = [];
  const answers = {'tt1234567:2:3': {streams: []}, 'tt1234567:1:15': {streams: [{name: 'Anime\n1080p', title: '[Sub] Frieren - 15 [1080p].mkv\n1.4 GB', url: 'https://cdn.example/f15.mkv'}]}};
  const fetch = async (u) => {
    asked.push(u);
    const m = /\/stream\/series\/([^/]+)\.json$/.exec(u);
    const body = m ? answers[decodeURIComponent(m[1])] : null;
    return {ok: !!body, status: body ? 200 : 404, json: async () => body || {}};
  };
  let prov = null;
  const store = {};
  const dummy = () => new Proxy(function () {}, {get: (t, k) => (k === 'then' ? undefined : dummy()), apply: () => dummy()});
  const TN = new Proxy({
    get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; }, lang: () => 'en', t: (k) => k,
    hasTmdbKey: () => true, tmdb: async (p) => (/season\/2$/.test(p) ? {episodes: Array.from({length: 13}, (_, i) => ({episode_number: i + 1, air_date: '2023-01-01'}))}
      : Object.assign({name: 'Frieren', original_name: 'Sousou no Frieren', first_air_date: '2023-09-29', external_ids: {imdb_id: 'tt1234567'}}, show)),
    tmdbImg: () => '', registerProvider: (name, p) => { if (name === 'sources') prov = p; },
  }, {get: (t, k) => (k in t ? t[k] : dummy())});
  const sb = {TN, fetch, console, URL, URLSearchParams, setTimeout, clearTimeout, AbortController, Promise, Date, Math, JSON};
  sb.self = sb; sb.globalThis = sb;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'sources.js'), 'utf8'), sb, {filename: 'sources.js'});
  ok(prov && typeof prov.addonRows === 'function', 'the provider is registered with addonRows');

  const q = await prov.complete({type: 'tv', id: 209867, season: 2, episode: 3});
  eq([q.imdb, q.title, q.original, q.anime, q.abs, q.seriesKey, q.seasonKey], ['tt1234567', 'Frieren', 'Sousou no Frieren', true, 15, 'tv:209867', 'tv:209867:2'],
    'complete(): IMDb id, names, absolute number and the series / season keys for AI subtitles and skip intro');
  const rows = await prov.addonRows('https://addon.example', q);
  eq(asked.map((u) => u.replace('https://addon.example', '')), ['/stream/series/tt1234567%3A2%3A3.json', '/stream/series/tt1234567%3A1%3A15.json'], 'SxxEyy asked first, then the absolute number');
  ok(rows.length === 1 && /f15\.mkv$/.test(rows[0].url) && rows[0].quality === 1080, 'the episode resolves to a playable 1080p row');

  asked.length = 0;
  answers['tt1234567:2:3'] = {streams: [{name: 'X 720p', title: 'Frieren S02E03 720p.mkv', url: 'https://cdn.example/s2e3.mkv'}]};
  const rows2 = await prov.addonRows('https://addon.example', q);
  eq([asked.length, rows2.length], [1, 1], 'an answer by SxxEyy stops there');

  const nx = await prov.nextEpisode(Object.assign({}, q, {episode: 13, abs: 25}));
  eq([nx.season, nx.episode, nx.abs, nx.seasonKey, nx.resumeKey], [3, 1, 26, 'tv:209867:3', ''], 'next episode across seasons keeps the absolute number and keys');
  const nx2 = await prov.nextEpisode(q);
  eq([nx2.season, nx2.episode, nx2.abs], [2, 4, 16], 'next episode in the season');
  console.log('t_asia_play: ' + n + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
