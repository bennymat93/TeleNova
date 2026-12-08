'use strict';
// node src/qa/web/t_mysources.js - V7.1 My sources engine with mocks only (no network): parse, deep check (three
// states, 100 cap, 6 at a time, time budget, 100 -> 12), score vectors (shared with Python), per-type counts + totals,
// registry / tombstones / migration, secrets never in rows or AI payloads, AI review with a fake TN.AI.text.
const path = require('path');
const assert = require('assert');
const fs0 = require('fs');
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

  // ---- 9.0.1: stream-only Stremio add-on (Torrentio-like, no catalogs): 10 fixed popular titles, rules, no /resolve fetch
  {
    const H40 = (i) => ('0123456789abcdef'.repeat(3) + String(i).padStart(8, '0')).slice(0, 40);
    const KEY = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345678901234567';
    const base = 'https://torr.test/sort=qualitysize|realdebrid=' + KEY;
    const fetched = [];
    const mf = async (u) => {
      fetched.push(u);
      if (/\/manifest\.json$/.test(u)) return JSON.stringify({name: 'Torr', types: ['movie', 'series'], resources: ['stream'], idPrefixes: ['tt'], catalogs: []});
      const m = /\/stream\/(movie|series)\/([^/]+)\.json$/.exec(u);
      if (!m) throw new Error('404');
      const id = decodeURIComponent(m[2]);
      if (id === 'tt0108778:1:1') return JSON.stringify({streams: []});            // a title with no streams
      const st = [];
      for (let i = 0; i < 4; i++) st.push({name: '[RD+] Torr\n1080p', title: id + ' 1080p ' + i, url: 'https://torr.test/resolve/realdebrid/' + KEY + '/' + H40(i) + '/null/0/f.mkv'});
      st.push({name: '[RD download] Torr', title: id + ' 720p', url: 'https://torr.test/resolve/realdebrid/' + KEY + '/' + H40(9) + '/null/0/g.mkv'});
      st.push({name: 'Torr', title: id + ' 480p', infoHash: H40(7)});
      st.push({name: 'Direct', title: id + ' 1080p direct', url: 'https://cdn.test/' + id + '.mkv'});
      st.push({name: 'Direct', title: id + ' dead 720p', url: 'https://cdn.test/dead/' + id + '.mkv'});
      return JSON.stringify({streams: st});
    };
    const probed = [], steps = [];
    const so = M.makeEntry(M.detectInput(base + '/manifest.json'), {});
    const cs = await M.deepCheck(so, {fetchText: mf, now: () => 1e12, onStep: (x) => steps.push(x),
      probe: async (u) => { probed.push(u); return /dead/.test(u) ? {status: 404} : {status: 206}; }});
    const streamCalls = fetched.filter((u) => /\/stream\//.test(u));
    assert.strictEqual(streamCalls.length, 10, 'ten fixed titles');
    assert.ok(streamCalls.some((u) => /series\/tt0903747%3A1%3A1\.json$/.test(u)), 'series sampled as an episode');
    assert.ok(!fetched.concat(probed).some((u) => /\/resolve\//.test(u)), 'a debrid /resolve url is never fetched');
    assert.ok(!probed.some((u) => /^magnet:/.test(u)), 'a magnet is never probed');
    // 9 titles x 8 streams = 72 rows; 36 [RD+] valid, 9 direct valid, 9 dead broken, 9 RD download + 9 torrent pending
    assert.strictEqual(cs.total_est, 72); assert.strictEqual(cs.n, 72);
    assert.strictEqual(cs.valid, 45); assert.strictEqual(cs.broken, 9); assert.strictEqual(cs.unknown, 18);
    assert.strictEqual(cs.reasons.debrid_cached, 36); assert.strictEqual(cs.reasons.torrent, 9); assert.strictEqual(cs.reasons.debrid_uncached, 9); assert.strictEqual(cs.reasons.http_404, 9);
    assert.strictEqual(cs.playable, 45, 'playable after filtering = valid');
    assert.ok(cs.meta.streamOnly); assert.strictEqual(cs.meta.sampleTitles, 10); assert.strictEqual(cs.meta.titlesAnswered, 9);
    assert.strictEqual(cs.byKind.movie.total + cs.byKind.series.total, 72); assert.strictEqual(cs.byKind.movie.total, 48);
    assert.strictEqual(cs.byKind.movie.sampledValid, 30); assert.strictEqual(cs.byKind.series.sampledValid, 15);
    assert.ok(cs.score > 40, 'score from real data ' + cs.score);
    assert.deepStrictEqual(cs.nums.valid, {n: 45, of: 54});
    assert.strictEqual(cs.nums.quantity.n, 72);
    assert.ok(cs.nums.quality.of > 0 && cs.nums.quality.n <= cs.nums.quality.of);
    assert.ok(steps.some((x) => x.phase === 'gather' && x.of === 10) && steps.some((x) => x.n === 72), 'live counts while checking');
    ok('stream-only Stremio sampling: 10 titles, rules, counts, playable');
    // the RD verifier, when present, settles pending debrid rows (no downloads: only its verdicts are read)
    const cs2 = await M.deepCheck(so, {fetchText: mf, now: () => 1e12, probe: async () => ({status: 206}),
      rdVerify: async (rows) => new Map(rows.map((r) => [r.url, {state: /\/g\.mkv$/.test(r.url) ? 'rejected' : 'verified', why: 'notcached'}]))});
    assert.strictEqual(cs2.reasons.notcached, 9); assert.strictEqual(cs2.unknown, 9);
    // only-pending source: validShare 0.5, not 0
    assert.strictEqual(M.scoreOf({valid: 0, broken: 0, unknown: 10, pending: 10}).parts.validShare, 0.5);
    ok('RD verify for debrid rows + pending-only score');
    // bar numbers for every part
    ['validShare', 'quantity', 'quality', 'unique'].forEach((k) => assert.ok(M.barNums(cs, k).d, 'numbers for ' + k));
    assert.strictEqual(M.barNums(cs, 'validShare').pct, 83);
    ok('bar numbers');
    // masking: secrets never shown in clear
    const mk = M.maskSecrets(base + '/manifest.json');
    assert.ok(mk.indexOf(KEY) < 0 && /realdebrid=••••/.test(mk) && /sort=qualitysize/.test(mk), mk);
    assert.strictEqual(M.maskSecrets('https://u:p@x.test/a.m3u?token=abc123&x=1&api_key=zz'), 'https://••••@x.test/a.m3u?token=••••&x=1&api_key=••••');
    assert.ok(M.maskSecrets('https://x.test/eyJhbGciOiJIUzI1NiJ9abcdef1234/manifest.json').indexOf('eyJ') < 0, 'long key-like path segment');
    assert.strictEqual(M.maskSecrets('https://x.test/live/channel/manifest.json'), 'https://x.test/live/channel/manifest.json');
    assert.ok(M.hasSecrets(base) && !M.hasSecrets('https://x.test/list.m3u'));
    assert.ok(M.redact(base).indexOf(KEY) < 0, 'logs / AI never carry the key');
    assert.ok(JSON.stringify(M.aiPayload(so, cs, [])).indexOf(KEY) < 0);
    const SRC = fs0.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'mysources.js'), 'utf8');
    assert.ok(/maskedAddr\(s\.url\)/.test(SRC) && /ta\.value = shown \? real : maskSecrets\(real\)/.test(SRC), 'list + edit field show masked');
    assert.ok(!/console\.(log|info|warn)\([^)]*url/i.test(SRC), 'no url in console logs');
    ok('secret masking (list, edit field, logs)');
  }

  // ---- the browser half loads against a fake TN: providers registered, migration on first read, search by content
  const vm = require('vm'), fs = require('fs');
  const store = {sources_addons: ['https://addon.test/manifest.json'], iptv_own: [{name: 'L', url: 'https://l.test/a.m3u'}]};
  const reg = {}, pages = {};
  const TNf = {i18n: {add() {}}, t: (k) => k, esc: (s) => s, get: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), put: (k, v) => { store[k] = v; },
    registerPage: (k, f) => { pages[k] = f; }, registerProvider: (k, o) => { reg[k] = o; }, provider: async () => null, lang: () => 'he'};
  const ctx = {TN: TNf, document: {}, console, setTimeout, clearTimeout, setInterval: () => 0, URL, JSON, Promise, Math, Date, Map, Set};
  ctx.self = ctx;
  ctx.TNM3u = require('../../../web/m3ulib.js');
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'mysources.js'), 'utf8'), ctx);
  assert.ok(reg.mysrc && reg.mysources && pages.mysources); assert.strictEqual(JSON.stringify(reg.mysrc.kinds), '["search","service"]');
  assert.strictEqual(reg.mysrc.list().length, 0);   // nothing written before the page opens
  store.mysrc = [{id: 'r1', type: 'list', name: 'Mine', url: 'file:mine', on: true, content: 'movie', rows: [{name: 'Big Movie 1080p', url: 'https://f.test/big.mkv', kind: 'movie'}]},
    {id: 'r2', type: 'list', name: 'Off', url: 'file:off', on: false, content: 'movie', rows: [{name: 'Big Movie', url: 'https://f.test/b2.mkv', kind: 'movie'}]}];
  const hits = await reg.mysrc.search('big movie', {content: 'movie'});
  assert.strictEqual(hits.length, 1); assert.strictEqual(hits[0].source, 'Mine');
  assert.strictEqual((await reg.mysrc.search('big movie', {content: 'live'})).length, 0);
  ok('browser half: providers, search over enabled sources by content');

  // ---- 9.0.1: every source the owner adds joins the search pool at once (each type -> its search path), and leaves
  // it on Off / Delete; an edit moves it; the search cache never serves a removed source
  {
    const asked = [];
    const FX = {
      'https://st9.test/manifest.json': {name: 'St9', resources: ['catalog', 'stream'], types: ['movie'], catalogs: [{type: 'movie', id: 'c', extra: [{name: 'search'}]}]},
      'https://st9.test/catalog/movie/c/search=dune.json': {metas: [{id: 'tt1160419', type: 'movie', name: 'Dune'}]},
      'https://st9.test/stream/movie/tt1160419.json': {streams: [{url: 'https://cdn9.test/dune.mkv', title: '1080p'}]},
    };
    ctx.fetch = async (u) => { asked.push(u); const b = FX[u]; return {ok: !!b, status: b ? 200 : 404, text: async () => JSON.stringify(b || {})}; };
    ctx.AbortController = AbortController;
    store.mysrc = []; store.sources_addons = []; store.iptv_own = []; store.radio_own = []; store.epg_own = []; store.tg_pins = [];
    const P = reg.mysrc;
    const mk = (type, url, content, extra) => Object.assign(M.makeEntry({type, url}, {name: type + '9', content}), extra || {});
    const eSt = P.saveEntry(mk('stremio', 'https://st9.test', 'movie'), null);
    const eM3u = P.saveEntry(mk('m3u', 'https://tv9.test/list.m3u', 'live'), null, {index: [{n: 'News Nine HD', u: 'https://tv9.test/news.m3u8', k: 'live'}]});
    const eRad = P.saveEntry(mk('radio', 'https://fm9.test/live.mp3', 'radio'), null);
    const eEpg = P.saveEntry(mk('xmltv', 'https://epg9.test/guide.xml', 'live'), null);
    const eTg = P.saveEntry(mk('tg', 'https://t.me/chan_nine', 'mixed'), null);
    const eList = P.saveEntry(mk('json_list', 'https://j9.test/list.json', 'movie', {rows: [{name: 'Dune Part Two 2160p', url: 'https://j9.test/d2.mkv', kind: 'movie'}]}), null);
    assert.deepStrictEqual(store.sources_addons, ['https://st9.test'], 'Stremio -> per-title link sheet pool');
    assert.ok(store.iptv_own.some((x) => x.url === 'https://tv9.test/list.m3u'), 'M3U -> live (IPTV) pool');
    assert.ok(store.radio_own.some((x) => x.url === 'https://fm9.test/live.mp3'), 'radio -> radio search');
    assert.ok(store.epg_own.indexOf('https://epg9.test/guide.xml') >= 0, 'XMLTV -> guide');
    assert.ok(store.tg_pins.some((x) => x.username === 'chan_nine'), 'Telegram -> pinned channels');
    // global search: the Stremio add-on is queried (catalog search + /stream), the self list and the M3U index answer
    const g = await P.search('dune', {content: 'movie'});
    assert.ok(asked.indexOf('https://st9.test/catalog/movie/c/search=dune.json') >= 0 && asked.indexOf('https://st9.test/stream/movie/tt1160419.json') >= 0, 'Stremio queried by the global search');
    assert.ok(g.some((x) => x.url === 'https://cdn9.test/dune.mkv') && g.some((x) => x.url === 'https://j9.test/d2.mkv'), 'rows from the add-on and the list');
    // the link sheet path (sources.js mysrcRows: noStremio, the add-on is asked there through sources_addons)
    asked.length = 0;
    const ls = await P.search('dune', {content: 'movie', noStremio: true});
    assert.ok(!asked.length && ls.some((x) => x.url === 'https://j9.test/d2.mkv'), 'link sheet: own list rows, no double Stremio query');
    const lv = await P.search('news nine', {content: 'live'});
    assert.ok(lv.some((x) => x.url === 'https://tv9.test/news.m3u8'), 'live search finds the M3U channel');
    // Off -> out of every pool and of the (cached) search; On -> back
    P.setOn(eList.id, false); P.setOn(eSt.id, false); P.setOn(eM3u.id, false); P.setOn(eRad.id, false);
    assert.deepStrictEqual(store.sources_addons, []); assert.ok(!store.iptv_own.length && !store.radio_own.length);
    assert.ok(!(await P.search('dune', {content: 'movie'})).length, 'switched-off sources are not searched (cache dropped)');
    P.setOn(eSt.id, true); P.setOn(eList.id, true);
    assert.deepStrictEqual(store.sources_addons, ['https://st9.test']);
    assert.ok((await P.search('dune', {content: 'movie', noStremio: true})).some((x) => x.url === 'https://j9.test/d2.mkv'));
    // edit: a new address replaces the old one in its pool
    const moved = Object.assign({}, P.list().find((x) => x.id === eRad.id), {url: 'https://fm9.test/hq.mp3'});
    P.setOn(eRad.id, true);
    P.saveEntry(moved, P.list().find((x) => x.id === eRad.id));
    assert.deepStrictEqual(store.radio_own.map((x) => x.url), ['https://fm9.test/hq.mp3'], 'edit moves the radio entry');
    // delete: gone from the pools and the search
    [eSt, eEpg, eTg, eList, eRad, eM3u].forEach((x) => P.deleteEntry(x.id));
    assert.ok(!store.sources_addons.length && !store.epg_own.length && !store.tg_pins.length && !store.radio_own.length && !P.list().length);
    assert.ok(!(await P.search('dune', {content: 'movie'})).length);
    ok('every added source joins its search pools at once; off / edit / delete update them');
  }
  console.log('MYSOURCES OK (' + n + ')');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
