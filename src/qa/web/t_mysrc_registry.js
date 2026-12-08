'use strict';
// node src/qa/web/t_mysrc_registry.js - 9.4.8: every source added in My sources behaves like a built-in source.
// One registry (SURFACES; an unknown / future type joins search + links on its own), one chip + count per source in
// the search (hub.js split), rows play through the sources player (links / fail-over / resume / AI subtitles live
// there), broken links hidden with the reason. Mock source of every type, no network.
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };

(async () => {
  const store = {}, reg = {}, played = [];
  const fakeSources = {play: async (r, q) => { played.push([r, q]); }};
  const TNf = {i18n: {add() {}}, t: (k) => k, esc: (s) => s, get: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), put: (k, v) => { store[k] = v; },
    registerPage() {}, registerProvider: (k, o) => { reg[k] = o; }, provider: async (k) => (k === 'sources' ? fakeSources : null), lang: () => 'en',
    openChannel: (c) => played.push(['ch', c]), playRadio: (s) => played.push(['radio', s])};
  const answers = {
    'https://st.test/manifest.json': {id: 'x', name: 'Stremio Lite', resources: ['catalog', 'stream'], types: ['movie'], catalogs: [{type: 'movie', id: 'top', extra: [{name: 'search'}]}]},
    'https://st.test/catalog/movie/top/search=dune.json': {metas: [{id: 'tt1160419', type: 'movie', name: 'Dune'}]},
    'https://st.test/stream/movie/tt1160419.json': {streams: [{title: '1080p', url: 'https://cdn.test/dune.mp4'}]},
    'https://jf.test/Items?searchTerm=dune&Recursive=true&Limit=30': {Items: [{Name: 'Dune', Id: 'j1', Type: 'Movie'}]}};
  const seenHdr = [];
  const fetchFn = async (u, o) => { seenHdr.push((o && o.headers) || {}); const a = answers[u]; return a ? {ok: true, status: 200, text: async () => JSON.stringify(a)} : {ok: false, status: 404, text: async () => ''}; };
  const ctx = {TN: TNf, document: {}, console, setTimeout, clearTimeout, setInterval: () => 0, URL, JSON, Promise, Math, Date, Map, Set, fetch: fetchFn, AbortController};
  ctx.self = ctx;
  ctx.TNM3u = require('../../../web/m3ulib.js');
  vm.runInNewContext(fs.readFileSync(path.join(WEB, 'mysources.js'), 'utf8'), ctx);
  const P = reg.mysrc;
  assert.ok(P && P.kinds.indexOf('search') >= 0, 'mysrc is a search provider (hub fan-out, srcedit video/live/radio)');

  // 1. the registry
  assert.strictEqual(P.surfacesOf('dir').join(), 'index,links,search');
  assert.strictEqual(P.surfacesOf('webdav_future').join(), 'index,links,search', 'a future type joins search + links by itself');
  assert.ok(P.surfacesOf('m3u').indexOf('live') >= 0 && P.surfacesOf('radio').indexOf('radio') >= 0 && P.surfacesOf('tg').indexOf('tg') >= 0);
  for (const t of P.TYPES) assert.ok(P.surfacesOf(t).length, 'every type has a place: ' + t);
  ok('one registry: every type has its surfaces; an unknown future type gets search + links');

  // 2. one source of every 'self' form + Stremio + Jellyfin -> one chip each, own rows, own count
  const rows = (name, url, kind) => [{name, url, kind}];
  store.mysrc = [
    {id: 's1', type: 'stremio', name: 'st.test', url: 'https://st.test', on: true, content: 'mixed'},
    {id: 'd1', type: 'direct', name: 'Direct', url: 'https://f.test/dune.mkv', on: true, content: 'movie', rows: rows('Dune 2021 1080p', 'https://f.test/dune.mkv', 'movie')},
    {id: 'r1', type: 'rss', name: 'Pod', url: 'https://p.test/feed', on: true, content: 'mixed', rows: rows('Dune talk', 'https://p.test/dune.mp3', 'radio')},
    {id: 'f1', type: 'dir', name: 'Folder', url: 'https://dir.test/', on: true, content: 'mixed', rows: rows('Dune.Part.Two.2024.2160p.mkv', 'https://dir.test/Dune.Part.Two.2024.2160p.mkv', 'movie')},
    {id: 'l1', type: 'json_list', name: 'Json', url: 'https://j.test/l.json', on: true, content: 'series', rows: rows('Dune Prophecy S01E01', 'https://j.test/dp101.mkv', 'series')},
    {id: 'jf', type: 'jellyfin', name: 'Home JF', url: 'https://jf.test', on: true, content: 'mixed'},
    {id: 'off', type: 'list', name: 'Off', url: 'https://o.test/l', on: false, content: 'mixed', rows: rows('Dune off', 'https://o.test/dune.mp4', 'movie')},
    {id: 't1', type: 'tg', name: '@chan', url: 'https://t.me/chan', on: true, content: 'mixed'}];
  store.mysrc_tokens = {jf: {token: 'SECRET-JF'}};
  const chips = P.chipsOf(P.list(), '');
  assert.strictEqual(chips.map((c) => c.id).join(), 's1,d1,r1,f1,l1,jf', 'one chip per enabled searchable source (tg = Telegram search, off = none)');
  const all = await P.search('dune', {content: ''});
  const counts = {};
  chips.forEach((c) => { counts[c.id] = P.rowsFor(all, c.name, c.id).length; });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(counts)), {s1: 1, d1: 1, r1: 1, f1: 1, l1: 1, jf: 1}, JSON.stringify(counts));
  assert.ok(!all.some((h) => /o\.test/.test(h.url)), 'a switched-off source is never searched');
  assert.ok(all.every((h) => typeof h.open === 'function' && h.sid), 'every row opens and names its source');
  assert.ok(seenHdr.some((h) => h['X-Emby-Token'] === 'SECRET-JF') && !all.some((h) => /SECRET/.test(h.url)), 'the key goes in a header, never in a row');
  ok('every manual source type: own chip, own rows, own count (Stremio named by its manifest still maps to its chip)');

  // 3. content filters (hub category video / radio) keep to the source's content
  const vid = P.chipsOf(P.list(), 'video').map((c) => c.id);
  assert.ok(vid.indexOf('l1') >= 0 && vid.indexOf('d1') >= 0);
  const radioOnly = P.chipsOf(P.list(), 'radio').map((c) => c.id);
  assert.ok(radioOnly.indexOf('d1') < 0 && radioOnly.indexOf('l1') < 0);
  ok('the category search (video / radio) keeps each source to its content');

  // 4. plays like every other row: films / episodes through the sources player, radio in the radio bar
  await all.find((h) => h.sid === 'f1').open();
  assert.strictEqual(played[0][0].url, 'https://dir.test/Dune.Part.Two.2024.2160p.mkv');
  assert.strictEqual(played[0][0].status, 'direct'); assert.strictEqual(played[0][0].group, 'mysrc');
  await all.find((h) => h.sid === 'r1').open();
  assert.strictEqual(played[1][0], 'radio');
  ok('a row plays through the sources player (fail-over, resume, AI subtitles) / radio bar');

  // 5. broken links: hidden per source with the reason, counted on that source's chip only
  store.mysrc = [{id: 'b1', type: 'list', name: 'B', url: 'https://b.test/l', on: true, content: 'mixed', check: {_index: null},
    rows: [{name: 'Dune ok', url: 'https://b.test/ok.mp4', kind: 'movie'}]}];
  P.CACHE_CLEAR && P.CACHE_CLEAR();
  const dead = P.splitDead([{title: 'x', url: 'u1', source: 'B', sid: 'b1'}, {title: 'y', url: 'u2', source: 'B', sid: 'b1', dead: true}, {title: 'z', url: 'u3', source: 'C', sid: 'c1', dead: true}]);
  const b = P.rowsFor(dead, 'B', 'b1');
  assert.strictEqual(b.length, 1); assert.strictEqual(b.hidden.n, 1); assert.strictEqual(JSON.stringify(b.hidden.why), '{"failed":1}');
  ok('broken links hidden on their own source chip with the reason "failed"');

  // 6. hub.js wires the split: the mysrc job becomes one job per source (static check of the call site)
  const hub = fs.readFileSync(path.join(WEB, 'hub.js'), 'utf8');
  assert.ok(/MS\.chipsOf\(MS\.list\(\), wantC\)/.test(hub) && /MS\.rowsFor\(r, c\.name, c\.id\)/.test(hub));
  const src = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
  assert.ok(/start\('mysrc'/.test(src), 'every title page asks My sources (links list, where to watch, episodes)');
  ok('hub search gives each source its own chip; every title link list asks My sources');
  // 7. media-server keys: rows carry none, the key joins only at play time, storage scrubs it everywhere
  store.mysrc = [{id: 'jf', type: 'jellyfin', name: 'Home JF', url: 'https://jf.test', on: true, content: 'mixed'},
    {id: 'px', type: 'plex', name: 'Plex', url: 'https://px.test', on: true, content: 'mixed'}];
  store.mysrc_tokens = {jf: {token: 'SECRET-JF'}, px: {token: 'SECRET-PX'}};
  answers['https://px.test/hubs/search?query=dune'] = {MediaContainer: {Hub: [{type: 'movie', Metadata: [{type: 'movie', title: 'Dune', Media: [{Part: [{key: '/library/parts/9/file.mkv'}]}]}]}]}};
  answers['https://jf.test/Items?searchTerm=dune2&Recursive=true&Limit=30'] = {Items: [{Name: 'Dune', Id: 'j2', Type: 'Movie'}]};
  answers['https://px.test/hubs/search?query=dune2'] = answers['https://px.test/hubs/search?query=dune'];
  const srv = await P.search('dune2', {content: ''});
  assert.strictEqual(srv.length, 2);
  assert.ok(srv.every((h) => !/SECRET/.test(JSON.stringify(Object.assign({}, h, {open: null})))), 'no key inside a search row');
  assert.strictEqual(P.playUrl(srv.find((h) => h.sid === 'jf')), 'https://jf.test/Videos/j2/stream?static=true&api_key=SECRET-JF');
  assert.strictEqual(P.playUrl(srv.find((h) => h.sid === 'px')), 'https://px.test/library/parts/9/file.mkv?X-Plex-Token=SECRET-PX');
  played.length = 0;
  await srv.find((h) => h.sid === 'px').open();
  assert.ok(/X-Plex-Token=SECRET-PX/.test(played[0][0].url), 'plays with the key');
  const hist = {history: [{url: 'https://jf.test/Videos/j2/stream?static=true&api_key=SECRET-JF', t: 5}], resume: {'https://px.test/p.mkv?X-Plex-Token=SECRET-PX&a=1': 30},
    errlog: ['GET https://jf.test/x?api_key=SECRET-JF failed'], sync: {fav: 'https://e.test/a?X-Emby-Token=SECRET-E'}};
  const scrubbed = P.scrubKeys(JSON.stringify(hist));
  assert.ok(!/SECRET/.test(scrubbed), scrubbed);
  const back = JSON.parse(scrubbed);
  assert.strictEqual(back.history[0].url, 'https://jf.test/Videos/j2/stream?static=true');
  assert.ok(Object.keys(back.resume)[0] === 'https://px.test/p.mkv?a=1');
  const appSrc = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
  const m = /const scrubKeys = \(k, s\) => ([^;]+);/.exec(appSrc);
  assert.ok(m && /const s = scrubKeys\(k, JSON\.stringify\(v\)\)/.test(appSrc), 'app.js put scrubs every write');
  const appScrub = new Function('k', 's', 'return ' + m[1]);
  assert.ok(!/SECRET/.test(appScrub('history', JSON.stringify(hist))) && /SECRET/.test(appScrub('mysrc_tokens', '{"t":"x?api_key=SECRET"}')));
  ok('media-server keys: never in a row, added at play time, scrubbed from history / resume / sync / error log writes');

  // 8. home rows: one per enabled browsable source, items playable
  answers['https://jf.test/Items?Recursive=true&SortBy=DateCreated&SortOrder=Descending&IncludeItemTypes=Movie,Episode&Limit=20'] = {Items: [{Name: 'New', Id: 'n1', Type: 'Movie'}]};
  answers['https://px.test/library/recentlyAdded?X-Plex-Container-Start=0&X-Plex-Container-Size=20'] = {MediaContainer: {Metadata: [{type: 'movie', title: 'PNew', Media: [{Part: [{key: '/p/1.mkv'}]}]}]}};
  answers['https://st.test/catalog/movie/top.json'] = {metas: [{id: 'tt1160419', type: 'movie', name: 'Dune', poster: 'https://img.test/p.jpg'}]};
  store.mysrc = [{id: 'jf', type: 'jellyfin', name: 'Home JF', url: 'https://jf.test', on: true, content: 'mixed'},
    {id: 'px', type: 'plex', name: 'Plex', url: 'https://px.test', on: true, content: 'mixed'},
    {id: 's1', type: 'stremio', name: 'St', url: 'https://st.test', on: true, content: 'mixed'},
    {id: 'f1', type: 'dir', name: 'Folder', url: 'https://dir.test/', on: true, content: 'mixed', rows: [{name: 'A.mkv', url: 'https://dir.test/A.mkv', kind: 'movie'}]},
    {id: 'o1', type: 'dir', name: 'Off', url: 'https://off.test/', on: false, content: 'mixed', rows: [{name: 'B.mkv', url: 'https://off.test/B.mkv', kind: 'movie'}]},
    {id: 't1', type: 'tg', name: '@c', url: 'https://t.me/c', on: true, content: 'mixed'}];
  assert.strictEqual(P.homeSources().map((s) => s.id).join(), 'jf,px,s1,f1');
  const hi = {};
  for (const s of P.homeSources()) hi[s.id] = await P.homeItems(s);
  assert.strictEqual(hi.jf[0].title, 'New'); assert.strictEqual(hi.px[0].title, 'PNew'); assert.strictEqual(hi.s1[0].title, 'Dune'); assert.strictEqual(hi.f1[0].title, 'A.mkv');
  assert.ok(Object.values(hi).every((l) => l.every((x) => typeof x.open === 'function' && !/SECRET/.test(String(x.url || '') + String(x.img || '')))));
  played.length = 0;
  await hi.jf[0].open(); await hi.s1[0].open();
  assert.ok(/api_key=SECRET-JF/.test(played[0][0].url) && played[1][0].url === 'https://cdn.test/dune.mp4');
  const sc = fs.readFileSync(path.join(WEB, 'shell_core.js'), 'utf8');
  assert.ok(/'telegram', 'mysources'/.test(sc) && /  mysources\(root\) \{/.test(appSrc), 'a Home layout row (on/off + order) draws the source rows');
  ok('home: one row per enabled browsable source (media server newest, Stremio catalog, folder), items play');
  console.log('MYSRC REGISTRY OK (' + n + ')');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
