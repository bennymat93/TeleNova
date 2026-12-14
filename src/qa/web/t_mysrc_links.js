'use strict';
// node src/qa/web/t_mysrc_links.js - 11.0.2 My sources link search for ONE title (films AND episodes), mocks only:
// every name, Jellyfin / Emby / Plex episodes (series -> season -> episode), Xtream VOD + get_series_info, list /
// folder / drive / Google Drive by file name, page rows kept, skipped reasons, keys never in addresses.
const path = require('path');
const assert = require('assert');
const M = require(path.join(__dirname, '..', '..', '..', 'web', 'mysources.js'));
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };

(async () => {
  // ---- names and episode numbers
  assert.deepStrictEqual(M.titleForms({title: 'The Office', original: 'the office', alts: ['המשרד', 'Офис', '']}), ['The Office', 'המשרד', 'Офис']);
  const q = {type: 'tv', title: 'The Office', alts: ['המשרד'], season: 2, episode: 3};
  assert.ok(M.epHit('The.Office.S02E03.720p.mkv', q));
  assert.ok(M.epHit('the office 2x03.mp4', q));
  assert.ok(!M.epHit('The.Office.S02E13.mkv', q));
  assert.ok(!M.epHit('The.Office.S01E03.mkv', q));
  assert.ok(M.epHit('Episode 3.mkv', q, 'The Office/Season 2'));       // the season from the folder
  assert.ok(!M.epHit('Episode 3.mkv', q));                               // no season stated, season 2 asked
  assert.ok(M.nameHit('The.Office.S02E03', ['The Office']));
  assert.ok(!M.nameHit('Officer.Down.2013', ['The Office']));
  assert.ok(M.nameHit('המשרד עונה 2 פרק 3', ['The Office', 'המשרד']));
  ok('title forms, episode by number, whole words');

  // ---- index rows: episodes, films, year, page rows kept, live never
  const idx = [
    {n: 'The Office S02E03', u: 'https://a.test/o203.mkv', k: 'series'},
    {n: 'The Office S02E04', u: 'https://a.test/o204.mkv', k: 'series'},
    {n: 'המשרד עונה 2 פרק 3', u: 'https://www.youtube.com/watch?v=abcdefghijk', k: 'series'},
    {n: 'The Office live', u: 'https://a.test/live.m3u8', k: 'live'},
    {n: 'The Office S02E03 broken', u: 'https://a.test/b.mkv', k: 'series', b: 1},
  ];
  const r1 = M.matchFor(idx, q, 'L');
  assert.deepStrictEqual(r1.map((x) => x.url), ['https://a.test/o203.mkv', 'https://www.youtube.com/watch?v=abcdefghijk', 'https://a.test/b.mkv']);
  assert.ok(r1[1].page && r1[2].dead);
  const film = {type: 'movie', title: 'Heat', year: 1995};
  const r2 = M.matchFor([{n: 'Heat (1995)', u: 'https://a.test/h.mp4', k: 'movie'}, {n: 'Heat (2013)', u: 'https://a.test/h2.mp4', k: 'movie'}, {n: 'Heat S01E01', u: 'https://a.test/e.mp4', k: 'series'}], film, 'L');
  assert.deepStrictEqual(r2.map((x) => [x.url, !!x.pre]), [['https://a.test/h.mp4', false], ['https://a.test/h2.mp4', true]]);
  ok('index rows: episodes, films, year mark, pages kept, live out');

  // ---- the whole search with mocked servers
  const calls = [];
  const getJson = async (url, h) => {
    calls.push({url, h});
    assert.ok(!/api_key=|X-Plex-Token=/i.test(url), 'no key in an address');
    if (/jf\.test\/Items\?searchTerm=.*IncludeItemTypes=Series/.test(url)) return {Items: [{Id: 'S1', Name: 'The Office', Type: 'Series'}]};
    if (/jf\.test\/Shows\/S1\/Episodes\?season=2/.test(url)) return {Items: [{Id: 'E3', Name: 'Office Olympics', ParentIndexNumber: 2, IndexNumber: 3}, {Id: 'E4', ParentIndexNumber: 2, IndexNumber: 4}]};
    if (/jf\.test\/Items\?searchTerm=.*IncludeItemTypes=Movie/.test(url)) return {Items: [{Id: 'M1', Name: 'Heat', Type: 'Movie', ProductionYear: 1995}]};
    if (/px\.test\/hubs\/search/.test(url)) return {MediaContainer: {Hub: [{Metadata: [{type: 'show', ratingKey: '77', title: 'The Office'}]}]}};
    if (/px\.test\/library\/metadata\/77\/allLeaves/.test(url)) return {MediaContainer: {Metadata: [{type: 'episode', parentIndex: 2, index: 3, title: 'Olympics', Media: [{Part: [{key: '/library/parts/9/file.mkv'}]}]}, {type: 'episode', parentIndex: 1, index: 3, Media: [{Part: [{key: '/p/x'}]}]}]}};
    if (/xt\.test\/player_api\.php.*action=get_series_info&series_id=5/.test(url)) return {episodes: {2: [{id: '901', episode_num: 3, title: 'Olympics', container_extension: 'mkv'}, {id: '902', episode_num: 4, container_extension: 'mkv'}]}};
    if (/xt\.test\/player_api\.php.*action=get_series$/.test(url)) return [{series_id: 5, name: 'The Office (US)'}, {series_id: 6, name: 'Other'}];
    if (/xt\.test\/player_api\.php.*action=get_vod_streams/.test(url)) return [{stream_id: 11, name: 'Heat (1995)', container_extension: 'mp4'}];
    throw Object.assign(new Error('http 404'), {status: 404});
  };
  const list = [
    {id: 'j', type: 'jellyfin', name: 'JF', url: 'https://jf.test', content: 'mixed', on: true},
    {id: 'p', type: 'plex', name: 'PX', url: 'https://px.test', content: 'mixed', on: true},
    {id: 'x', type: 'xtream', name: 'XT', url: 'http://xt.test', content: 'mixed', on: true},
    {id: 'l', type: 'dir', name: 'DIR', url: 'https://d.test/', content: 'mixed', on: true},
    {id: 'nk', type: 'emby', name: 'NOKEY', url: 'https://em.test', content: 'mixed', on: true},
    {id: 'lv', type: 'm3u', name: 'LIVE', url: 'https://lv.test/a.m3u', content: 'live', on: true},
    {id: 'nc', type: 'rss', name: 'NEW', url: 'https://r.test/f.xml', content: 'mixed', on: true},
    {id: 'dr', type: 'drive', name: 'DRV', url: 'https://drive.google.com/drive/folders/abc', content: 'mixed', on: true},
    {id: 'off', type: 'dir', name: 'OFF', url: 'https://o.test/', content: 'mixed', on: false},
    {id: 'st', type: 'stremio', name: 'ST', url: 'https://s.test/manifest.json', content: 'mixed', on: true},
  ];
  const tokens = {j: {token: 'JK'}, p: {token: 'PK'}, x: {user: 'u1', pass: 'p1'}};
  const idxGet = async (id) => (id === 'l' ? idx : null);
  const drives = {list: async () => [{name: 'The.Office.S02E03.mkv', dir: 'Season 2', link: {url: 'https://drive.google.com/file/d/f1', drive: 'gdrive'}, size: 5}, {name: 'x.txt', folder: true}]};
  const gdrive = {ready: () => true, search: async () => [{id: 'g1', name: 'The Office S02E03.mp4', size: '10'}, {id: 'g2', name: 'The Office S03E03.mp4'}]};
  const res = await M.linkSearch(q, {list, tokens, idxGet, getJson, drives, gdrive});
  const by = (sid) => res.rows.filter((r) => r.sid === sid);
  assert.deepStrictEqual(by('j').map((r) => r.title), ['The Office S02E03 Office Olympics']);
  assert.ok(by('j')[0].msrc && !/api_key/.test(by('j')[0].url));
  assert.ok(calls.some((c) => c.h && c.h['X-Emby-Token'] === 'JK'));
  assert.deepStrictEqual(by('p').map((r) => r.url), ['https://px.test/library/parts/9/file.mkv']);
  assert.deepStrictEqual(by('x').map((r) => r.url), ['http://xt.test/series/_u_/_p_/901.mkv']);
  assert.strictEqual(M.xtKeyed(by('x')[0].url, tokens.x), 'http://xt.test/series/u1/p1/901.mkv');
  assert.strictEqual(by('l').length, 3);
  assert.strictEqual(by('dr').length, 1); assert.ok(by('dr')[0].drive);
  assert.deepStrictEqual(res.rows.filter((r) => r.gfile).map((r) => r.gfile.id), ['g1']);
  const sk = {}; res.skipped.forEach((x) => { sk[x.from] = x.why; });
  assert.deepStrictEqual(sk, {NOKEY: 'no_key', LIVE: 'content_live', NEW: 'not_checked'});
  assert.ok(!res.rows.some((r) => r.sid === 'off' || r.sid === 'st'));
  ok('episode: Jellyfin series->season->episode, Plex allLeaves, Xtream get_series_info, dir, drive, Google Drive, skipped reasons');

  const fr = await M.linkSearch(film, {list: list.slice(0, 3).concat([{id: 'bad', type: 'emby', name: 'BAD', url: 'https://bad.test', content: 'movie', on: true}]), tokens: Object.assign({bad: {token: 'B'}}, tokens), idxGet, getJson});
  assert.deepStrictEqual(fr.rows.map((r) => r.sid + ':' + r.url).sort(), ['j:https://jf.test/Videos/M1/stream?static=true', 'x:http://xt.test/movie/_u_/_p_/11.mp4']);
  assert.deepStrictEqual(fr.skipped, [{from: 'BAD', why: 'http_404'}]);      // a failing server is said, never swallowed
  ok('film: Jellyfin movies, Xtream VOD, http error reported');

  const gOut = await M.linkSearch(q, {list: [], gdrive: {ready: () => false, search: async () => []}});
  assert.deepStrictEqual(gOut.skipped, [{from: 'Google Drive', why: 'signed_out'}]);
  const none = await M.linkSearch({type: 'tv', title: 'Xyz'}, {list});
  assert.deepStrictEqual(none.skipped, [{from: 'My sources', why: 'no_episode'}]);
  ok('Google Drive signed out / no episode number reported');
  console.log('t_mysrc_links: all ' + n + ' passed');
})().catch((e) => { console.error(e); process.exit(1); });
