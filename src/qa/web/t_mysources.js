'use strict';
// node src/qa/web/t_mysources.js - V7.1 My sources engine with mocks only (no network): parse, deep check (three
// states, 100 cap, 6 at a time, time budget, 100 -> 12), score vectors (shared with Python), per-type counts + totals,
// registry / tombstones / migration, secrets never in rows or AI payloads, AI review with a fake TN.AI.text.
const path = require('path');
const assert = require('assert');
const M = require(path.join(__dirname, '..', '..', '..', 'web', 'mysources.js'));
const vectors = require(path.join(__dirname, 'mysources', 'score_vectors.json'));
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };

(async () => {
  // ---- score vectors
  for (const [p, want, conf] of vectors) { const s = M.scoreOf(p); assert.strictEqual(s.score, want, JSON.stringify(p) + ' -> ' + s.score); assert.strictEqual(s.conf, conf); assert.strictEqual(s.why.length, 6); }
  ok('score vectors');

  // ---- parse
  const m3u = '#EXTM3U\n#EXTINF:-1 group-title="News",Ch 1\nhttps://a.test/1.m3u8\n#EXTINF:-1 tvg-type="movie" group-title="VOD",Film (2020)\nhttps://a.test/movie/u/p/1.mkv\n#EXTINF:-1 group-title="Shows",Show S01E02\nhttps://a.test/series/u/p/2.mkv\n#EXTINF:-1 group-title="Radio",FM\nhttps://a.test/fm.mp3\n';
  const rows = M.parseM3u(m3u);
  assert.deepStrictEqual(rows.map((r) => r.kind), ['live', 'movie', 'series', 'radio']);
  const dir = M.parseDir('<a href="../">..</a><a href="Movie.2020.1080p.mkv">Movie.2020.1080p.mkv</a><a href="sub/">sub/</a><a href="https://other.test/x.mp4">x</a>', 'https://d.test/m/');
  assert.strictEqual(dir.items.length, 1); assert.strictEqual(dir.items[0].kind, 'movie'); assert.deepStrictEqual(dir.subdirs, ['https://d.test/m/sub/']);
  const rss = M.parseRss('<rss><channel><item><title>E1</title><pubDate>Mon, 01 Dec 2026 10:00:00 GMT</pubDate><enclosure url="https://p.test/e1.mp3" type="audio/mpeg"/></item></channel></rss>');
  assert.strictEqual(rss.items[0].kind, 'radio'); assert.ok(rss.newest > 0);
  const xt = M.parseXmltv('<tv><channel id="a"/><channel id="b"/><programme start="20261203000000 +0000" stop="20261204000000 +0000" channel="a"/></tv>');
  assert.strictEqual(xt.channels.length, 2); assert.ok(xt.lastStop > 0);
  ok('parsers + kinds');

  // ---- deep check: 100 items, 12 valid, three states, cap + concurrency
  const items = [];
  for (let i = 0; i < 250; i++) items.push({name: 'Ch ' + i, url: 'https://a.test/' + i, kind: i % 2 ? 'live' : 'movie', group: 'G' + (i % 5)});
  let active = 0, maxActive = 0, calls = 0;
  const probe = async (url) => {
    const k = ++calls; active++; maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 1));
    active--;
    return k <= 12 ? {status: 206} : k <= 95 ? {status: 404} : {opaque: true};
  };
  const r = await M.checkItems(items, {probe});
  assert.strictEqual(r.n, 100); assert.strictEqual(calls, 100); assert.ok(maxActive <= 6 && maxActive > 1, 'conc ' + maxActive);
  assert.strictEqual(r.valid, 12); assert.strictEqual(r.broken, 83); assert.strictEqual(r.unknown, 5);
  assert.strictEqual(r.byKind.movie.total + r.byKind.live.total, 250);
  ok('100 sampled -> 12 valid, opaque = unknown, <= 6 at a time');
  // verdicts
  assert.strictEqual(M.verdictOf({timeout: true}), 'broken');
  assert.strictEqual(M.verdictOf({error: true}), 'unknown');
  assert.strictEqual(M.verdictOf({error: true, dns: true}), 'broken');
  assert.strictEqual(M.verdictOf({status: 200, placeholder: 'tiny'}), 'broken');
  assert.strictEqual(M.verdictOf({status: 451}), 'broken');
  assert.strictEqual(M.verdictOf({status: 200}), 'valid');
  ok('verdicts');
  // budget: a fake clock past 90 s stops the check -> partial
  let clock = 0;
  const r2 = await M.checkItems(items, {probe: async () => { clock += 5000; return {status: 200}; }, now: () => clock});
  assert.ok(r2.partial && r2.valid < 100 && r2.valid > 0, 'partial ' + r2.valid);
  ok('90 s budget -> partial');
  // abort
  const ctl = new AbortController(); ctl.abort();
  const r3 = await M.checkItems(items, {probe: async () => ({status: 200}), signal: ctl.signal});
  assert.strictEqual(r3.valid, 0); assert.ok(r3.partial);
  ok('abort');
  // makeProbe: Range header, opaque, timeout -> broken
  const seen = [];
  const pr = M.makeProbe(async (u, o) => { seen.push(o.headers.Range); if (/opaque/.test(u)) return {type: 'opaque'}; if (/slow/.test(u)) return new Promise((res, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted')))); return {status: 206, headers: {get: () => ''}}; }, {itemMs: 20});
  assert.deepStrictEqual(await pr('https://x.test/a'), {status: 206, placeholder: ''});
  assert.deepStrictEqual(await pr('https://x.test/opaque'), {opaque: true});
  assert.deepStrictEqual(await pr('https://x.test/slow'), {timeout: true});
  assert.strictEqual(seen[0], 'bytes=0-1');
  ok('probe: 2-byte range, opaque, timeout');

  // ---- deep check end to end: Stremio with a mock fetch
  const FIX = {
    'https://addon.test/manifest.json': {name: 'My Addon', types: ['movie'], resources: ['catalog', 'stream'], catalogs: [{type: 'movie', id: 'top', extra: [{name: 'search'}]}]},
    'https://addon.test/catalog/movie/top.json': {metas: [{id: 'tt0000001', type: 'movie', name: 'A'}, {id: 'tt0000002', type: 'movie', name: 'B'}, {id: 'kitsu:1', type: 'movie', name: 'C'}]},
    'https://addon.test/stream/movie/tt0000001.json': {streams: [{url: 'https://s.test/1.mkv', title: 'A 1080p'}, {url: 'https://s.test/2.mkv', title: 'A 480p'}]},
    'https://addon.test/stream/movie/tt0000002.json': {streams: [{url: 'https://s.test/dead.mkv', title: 'B 720p'}]},
  };
  const fetchText = async (u) => { if (!FIX[u]) throw new Error('404 ' + u); return JSON.stringify(FIX[u]); };
  const src = M.makeEntry(M.detectInput('https://addon.test/manifest.json'), {});
  const c = await M.deepCheck(src, {fetchText, probe: async (u) => (/dead/.test(u) ? {status: 404} : {status: 206}), now: () => 1e12});
  assert.strictEqual(c.valid, 2); assert.strictEqual(c.broken, 1); assert.ok(c.meta.search); assert.strictEqual(c.meta.name, 'My Addon');
  assert.ok(c.score > 0 && c.score <= 100);
  assert.strictEqual(c.byKind.movie.total, 3);
  ok('stremio deep check');
  const cErr = await M.deepCheck(M.makeEntry({type: 'm3u', url: 'https://gone.test/x.m3u'}, {}), {fetchText, probe});
  assert.strictEqual(cErr.err, 'fetch'); assert.strictEqual(cErr.score, 0);
  const cTok = await M.deepCheck(M.makeEntry({type: 'jellyfin', url: 'https://jf.test'}, {}), {fetchText, probe});
  assert.strictEqual(cTok.err, 'need_token');
  ok('fetch error / missing token never throw');
  // m3u from pasted rows + index for self types
  const pasted = M.detectInput('https://a.test/1.mp4\nhttps://a.test/2.mp4');
  const ls = M.makeEntry(Object.assign(pasted, {rows: M.parseItems('list', pasted.text, '')}), {});
  const cl = await M.deepCheck(ls, {fetchText, probe: async () => ({status: 200})});
  assert.strictEqual(cl.valid, 2); assert.strictEqual(cl._index.length, 2);
  assert.strictEqual(M.matchIndex(cl._index, '1.mp4').length, 1);
  ok('pasted list + search index');

  // ---- counts per type + totals (4ט2 addendum)
  const A = {id: 'a', on: true, check: {byKind: {movie: {valid: 3, total: 10}, series: {valid: 1, total: 2}, live: {valid: 0, total: 0}, radio: {valid: 0, total: 0}, other: {valid: 0, total: 1}}}};
  const B = {id: 'b', on: true, check: {byKind: {live: {valid: 40, total: 50}}}};
  const C = {id: 'c', on: false, check: {byKind: {live: {valid: 999, total: 999}}}};
  const D = {id: 'd', on: true, check: null};
  const T = M.totals([A, B, C, D]);
  assert.deepStrictEqual(T.per.movie, {valid: 3, total: 10}); assert.deepStrictEqual(T.per.live, {valid: 40, total: 50});
  assert.deepStrictEqual(T.all, {valid: 44, total: 63}); assert.strictEqual(T.unchecked, 1);
  ok('per-type counts + totals + grand total (disabled excluded)');

  // ---- registry
  let list = [];
  const e1 = M.makeEntry({type: 'm3u', url: 'https://l.test/a.m3u'}, {id: 'e1', now: () => 1});
  const e2 = M.makeEntry({type: 'rss', url: 'https://p.test/f.rss'}, {id: 'e2', now: () => 2});
  list = M.upsert(M.upsert(list, e1), e2);
  assert.deepStrictEqual(list.map((x) => x.id), ['e1', 'e2']);
  list = M.move(list, 'e2', -1); assert.deepStrictEqual(list.map((x) => x.id + x.prio), ['e20', 'e11']);
  list = M.toggle(list, 'e1'); assert.strictEqual(list.find((x) => x.id === 'e1').on, false);
  const rm = M.remove(list, 'e2', {}, () => 77); assert.deepStrictEqual(rm.tombs, {e2: 77}); assert.strictEqual(rm.list.length, 1);
  assert.deepStrictEqual(e1.target, {store: 'iptv', key: 'https://l.test/a.m3u'}); assert.strictEqual(e2.target, 'self');
  ok('upsert / move / toggle / delete + tombstone / targets');
  const dirty = [null, 5, {id: 'bad id!', type: 'm3u', url: 'x'}, {id: 'ok1', type: 'nope', url: 'x'}, {id: 'ok2', type: 'm3u', url: 'https://u:p@l.test/a.m3u?token=S', content: 'weird'}, {id: 'ok2', type: 'm3u', url: 'dup'}];
  const clean = M.sanitize(dirty);
  assert.strictEqual(clean.length, 1); assert.strictEqual(clean[0].url, 'https://l.test/a.m3u'); assert.strictEqual(clean[0].content, 'mixed');
  assert.deepStrictEqual(M.sanitize('garbage'), []);
  ok('sanitize: corrupt rows dropped, secrets stripped');
  // migration from the existing stores, idempotent, xtream flagged for the credential move
  const stores = {sources_addons: ['https://addon.test/manifest.json', 'https://addon.test'], iptv_own: [{name: 'L', url: 'https://l.test/a.m3u'}, {name: 'X', url: 'https://x.test/get.php?username=FAKE&password=FAKEPW'}],
    epg_own: ['https://e.test/g.xml'], radio_own: [{name: 'R', url: 'https://r.test/s.mp3'}], tg_pins: [{id: '1', username: 'chan1', title: 'Chan'}]};
  const mg = M.migrate([], stores);
  assert.deepStrictEqual(mg.map((x) => x.type), ['stremio', 'm3u', 'xtream', 'xmltv', 'radio', 'tg']);
  assert.ok(mg.every((x) => x.check === null));
  assert.ok(!JSON.stringify(mg).includes('FAKEPW'));
  assert.strictEqual(M.migrate(mg, stores).length, mg.length);
  ok('migration: every existing source, once, no password copied');

  // ---- AI: fake TN.AI.text, payload has no secrets / full urls; rules fallback without AI
  const sent = [];
  const fakeAI = {text: async (o) => { sent.push(o); return {text: '{"name":"Kids films","content":"movie","cats":["kids"],"explain":"הסבר","fixes":[]}'}; }};
  const xsrc = M.makeEntry(M.detectInput('https://iptv.example.test/get.php?username=FAKEUSER&password=FAKEPASS'), {});
  const ai = await M.aiReview(xsrc, c, [{name: 'A'}], {AI: fakeAI, lang: 'he'});
  assert.strictEqual(ai.name, 'Kids films'); assert.strictEqual(ai.content, 'movie'); assert.strictEqual(sent[0].task, 'mysrc');
  assert.ok(!/FAKEPASS|FAKEUSER/.test(JSON.stringify(sent))); assert.ok(/Never recommend/.test(sent[0].system));
  const rules = await M.aiReview(src, c, [], {AI: null});
  assert.strictEqual(rules.rules, true); assert.strictEqual(rules.content, 'movie'); assert.strictEqual(rules.name, 'My Addon');
  const bad = await M.aiReview(src, c, [], {AI: {text: async () => ({text: 'not json'})}});
  assert.strictEqual(bad.rules, true);
  const fx = await M.aiFix('https://addon.test/abc', 'type', {AI: {text: async () => ({text: '{"fixed":"https://addon.test/abc/manifest.json","why":"missing manifest"}'})}});
  assert.strictEqual(fx.fixed, 'https://addon.test/abc/manifest.json');
  const fx2 = await M.aiFix('https://addon.test/abc', 'type', {AI: {text: async () => ({text: '{"fixed":"https://elsewhere.test/manifest.json","why":"x"}'})}});
  assert.strictEqual(fx2.fixed, '');
  ok('AI review / fix (mock), no secrets, other hosts never suggested, rules fallback');

  // ---- content matching for search inclusion
  assert.ok(M.contentMatches('mixed', 'movie') && M.contentMatches('movie', 'video') && !M.contentMatches('live', 'movie') && M.contentMatches('radio', ''));
  ok('content matching');

  // ---- the browser half loads against a fake TN: providers registered, migration on first read, search by content
  const vm = require('vm'), fs = require('fs');
  const store = {sources_addons: ['https://addon.test/manifest.json'], iptv_own: [{name: 'L', url: 'https://l.test/a.m3u'}]};
  const reg = {}, pages = {};
  const TNf = {i18n: {add() {}}, t: (k) => k, esc: (s) => s, get: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), put: (k, v) => { store[k] = v; },
    registerPage: (k, f) => { pages[k] = f; }, registerProvider: (k, o) => { reg[k] = o; }, provider: async () => null, lang: () => 'he'};
  const ctx = {TN: TNf, document: {}, console, setTimeout, clearTimeout, setInterval: () => 0, URL, JSON, Promise, Math, Date, Map, Set};
  ctx.self = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'mysources.js'), 'utf8'), ctx);
  assert.ok(reg.mysrc && reg.mysources && pages.mysources); assert.strictEqual(JSON.stringify(reg.mysrc.kinds), '["search","service"]');
  assert.strictEqual(reg.mysrc.list().length, 0);   // nothing written before the page opens
  store.mysrc = [{id: 'r1', type: 'list', name: 'Mine', url: 'file:mine', on: true, content: 'movie', rows: [{name: 'Big Movie 1080p', url: 'https://f.test/big.mkv', kind: 'movie'}]},
    {id: 'r2', type: 'list', name: 'Off', url: 'file:off', on: false, content: 'movie', rows: [{name: 'Big Movie', url: 'https://f.test/b2.mkv', kind: 'movie'}]}];
  const hits = await reg.mysrc.search('big movie', {content: 'movie'});
  assert.strictEqual(hits.length, 1); assert.strictEqual(hits[0].source, 'Mine');
  assert.strictEqual((await reg.mysrc.search('big movie', {content: 'live'})).length, 0);
  ok('browser half: providers, search over enabled sources by content');
  console.log('MYSOURCES OK (' + n + ')');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
