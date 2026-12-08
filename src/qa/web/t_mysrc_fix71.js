'use strict';
// node src/qa/web/t_mysrc_fix71.js - V7.1 My sources fixes from the live browser check: (1) Stremio results reach the
// global search, (2) broken links hidden with a reason, (3) radio="true" / RSS video kinds, (4) source named by its
// title, (5) a result row plays through the sources player. Mocks only, no network.
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const M = require(path.join(WEB, 'mysources.js'));
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };

(async () => {
  // (3) kinds
  const m3u = '#EXTM3U\n#EXTINF:-1 radio="true" group-title="Music",Kan 88\nhttps://r.test/kan88\n#EXTINF:-1 group-title="News",Ch 1\nhttps://a.test/1.m3u8\n';
  assert.deepStrictEqual(M.parseM3u(m3u).map((r) => r.kind), ['radio', 'live']);
  const rss = M.parseRss('<rss><channel><title>My Feed</title><item><title>Clip one</title><enclosure url="https://v.test/a.mp4" type="video/mp4"/></item>' +
    '<item><title>Show S01E02</title><enclosure url="https://v.test/b" type="video/mp4"/></item><item><title>Pod</title><enclosure url="https://v.test/c.mp3" type="audio/mpeg"/></item></channel></rss>');
  assert.deepStrictEqual(rss.items.map((r) => r.kind), ['movie', 'series', 'radio']);
  ok('radio="true" is radio; RSS video enclosures are movies / series');

  // (4) titles
  assert.strictEqual(M.titleOf('#EXTM3U\n#PLAYLIST:Family TV\n#EXTINF:-1,A\nhttps://a.test/1'), 'Family TV');
  assert.strictEqual(M.titleOf('#EXTM3U x-tvg-url="https://e.test" title="Kids"\n'), 'Kids');
  assert.strictEqual(M.titleOf('<rss><channel><title><![CDATA[Daily &amp; News]]></title><item><title>x</title></item></channel></rss>'), 'Daily & News');
  assert.strictEqual(M.titleOf('{"id":"org.x","name":"Torrentio Lite","resources":["stream"]}'), 'Torrentio Lite');
  assert.strictEqual(M.detectContent({text: '#EXTM3U\n#PLAYLIST:Fam\n#EXTINF:-1,A\nhttps://a.test/1'}).title, 'Fam');
  const e = M.makeEntry({type: 'm3u', url: 'https://host.test/list.m3u', title: 'Fam'}, {name: 'host.test'});
  assert.strictEqual(e.name, 'Fam');
  assert.strictEqual(M.makeEntry({type: 'm3u', url: 'https://host.test/list.m3u', title: 'Fam'}, {name: 'Mine'}).name, 'Mine');
  const ck = await M.deepCheck({type: 'm3u', url: 'https://host.test/list.m3u', name: 'host.test'}, {fetchText: async () => '#EXTM3U\n#PLAYLIST:Fam\n#EXTINF:-1,A\nhttps://a.test/1.m3u8\n', probe: async () => ({status: 200})});
  assert.strictEqual(ck.title, 'Fam');
  assert.strictEqual(M.ruleClassify({type: 'm3u', url: 'https://host.test/list.m3u', name: 'host.test'}, ck).name, 'Fam');
  ok('a source is named by its playlist / feed / manifest title, not its host');

  // (2) broken -> index b:1 -> dead rows with reason
  const ck2 = await M.deepCheck({type: 'list', url: 'https://h.test/l.txt', name: 'L'}, {fetchText: async () => 'https://f.test/Good.Movie.2020.mkv\nhttps://f.test/Bad.Movie.2020.mkv\n',
    probe: async (u) => (/Bad/.test(u) ? {status: 404} : {status: 200})});
  const bad = ck2._index.find((x) => /Bad/.test(x.u)), good = ck2._index.find((x) => /Good/.test(x.u));
  assert.strictEqual(bad.b, 1); assert.ok(!good.b);
  const rows = M.splitDead(M.rowsOf(ck2._index, 'movie', 'movie', 'L'));
  assert.strictEqual(rows.length, 1); assert.ok(/Good/.test(rows[0].url));
  assert.strictEqual(rows.dead.length, 1); assert.deepStrictEqual(rows.hidden, {n: 1, why: {failed: 1}});
  const S = require(path.join(WEB, 'sources.js'));
  const srows = S.mysrcToRows(rows.concat(rows.dead), {title: 'movie'});
  const sb = srows.find((r) => /Bad/.test(r.url));
  assert.ok(sb.pre.includes('failed')); assert.ok(S.judge(sb, {title: 'movie'}).includes('failed'));
  ok('a link the check found broken is hidden with the reason failed (hub count + links page reason)');

  // (1) + (5) browser half: Stremio search rows reach the hub and play through the sources player
  const store = {}, reg = {}, pages = {}, played = [];
  const fakeSources = {play: async (r, q) => { played.push([r, q]); }};
  const TNf = {i18n: {add() {}}, t: (k) => k, esc: (s) => s, get: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), put: (k, v) => { store[k] = v; },
    registerPage: (k, f) => { pages[k] = f; }, registerProvider: (k, o) => { reg[k] = o; }, provider: async (k) => (k === 'sources' ? fakeSources : null), lang: () => 'en',
    openChannel: (c) => played.push(['ch', c]), playRadio: (s) => played.push(['radio', s])};
  const answers = {
    'https://st.test/manifest.json': {id: 'x', name: 'Stremio Lite', resources: ['catalog', 'stream'], types: ['movie'], catalogs: [{type: 'movie', id: 'top', extra: [{name: 'search'}]}]},
    'https://st.test/catalog/movie/top/search=dune.json': {metas: [{id: 'tt1160419', type: 'movie', name: 'Dune'}]},
    'https://st.test/stream/movie/tt1160419.json': {streams: [{title: '1080p\nmore', url: 'https://cdn.test/dune.mp4'}, {infoHash: 'abc'}]}};
  const fetchFn = async (u) => { const a = answers[u]; return a ? {ok: true, status: 200, text: async () => JSON.stringify(a)} : {ok: false, status: 404, text: async () => ''}; };
  const ctx = {TN: TNf, document: {}, console, setTimeout, clearTimeout, setInterval: () => 0, URL, JSON, Promise, Math, Date, Map, Set, fetch: fetchFn, AbortController};
  ctx.self = ctx;
  ctx.TNM3u = require('../../../web/m3ulib.js');
  vm.runInNewContext(fs.readFileSync(path.join(WEB, 'mysources.js'), 'utf8'), ctx);
  store.mysrc = [{id: 's1', type: 'stremio', name: 'st.test', url: 'https://st.test', on: true, content: 'mixed', check: null},
    {id: 'r1', type: 'list', name: 'Mine', url: 'file:mine', on: true, content: 'movie', rows: [{name: 'Dune Live', url: 'https://f.test/dune.m3u8', kind: 'live'}, {name: 'Dune 2021', url: 'https://f.test/dune.mkv', kind: 'movie'}]}];
  const hits = await reg.mysrc.search('dune', {content: 'video'});
  const st = hits.find((h) => h.url === 'https://cdn.test/dune.mp4');
  assert.ok(st, 'stremio row in the global search'); assert.strictEqual(st.source, 'Stremio Lite'); assert.strictEqual(st.title, 'Dune - 1080p');
  assert.strictEqual(typeof st.open, 'function');
  await st.open();
  assert.strictEqual(played[0][0].url, 'https://cdn.test/dune.mp4'); assert.strictEqual(played[0][0].status, 'direct');
  const fm = hits.find((h) => h.url === 'https://f.test/dune.mkv'); await fm.open();
  assert.strictEqual(played[1][0].url, 'https://f.test/dune.mkv');
  const ns = await reg.mysrc.search('dune', {content: 'video', noStremio: true});
  assert.ok(!ns.some((h) => h.url === 'https://cdn.test/dune.mp4'));
  ok('Stremio results reach the global search; a row plays through the sources player');
  console.log('MYSRC FIX71 OK (' + n + ')');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
