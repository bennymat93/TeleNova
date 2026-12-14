'use strict';
// node src/qa/web/t_mysources.js - V7.1 My sources engine with mocks only (no network): parse, probe (the counting
// model and the check itself: t_srcstat.js), registry / tombstones / migration, secrets never in rows or AI payloads, AI review with a fake TN.AI.text.
const path = require('path');
const assert = require('assert');
const fs0 = require('fs');
const M = require(path.join(__dirname, '..', '..', '..', 'web', 'mysources.js'));
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };

(async () => {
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

  // makeProbe: Range header, opaque, timeout -> broken
  const seen = [];
  const pr = M.makeProbe(async (u, o) => { seen.push(o.headers.Range); if (/opaque/.test(u)) return {type: 'opaque'}; if (/slow/.test(u)) return new Promise((res, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted')))); return {status: 206, headers: {get: () => ''}}; }, {itemMs: 20});
  assert.deepStrictEqual(await pr('https://x.test/a'), {status: 206, placeholder: ''});
  assert.deepStrictEqual(await pr('https://x.test/opaque'), {opaque: true});
  assert.deepStrictEqual(await pr('https://x.test/slow'), {timeout: true});
  assert.strictEqual(seen[0], 'bytes=0-1');
  ok('probe: 2-byte range, opaque, timeout');

  // ---- deep check end to end
  const fetchText = async (u) => { if (u !== 'https://addon.test/manifest.json' && !/\/stream\/movie\//.test(u)) throw Object.assign(new Error('404 ' + u), {status: 404});
    return JSON.stringify(/manifest/.test(u) ? {name: 'My Addon', types: ['movie'], resources: ['catalog', 'stream'], catalogs: [{type: 'movie', id: 'top', extra: [{name: 'search'}]}]} : {streams: [{url: 'https://s.test/1.mkv', title: 'A 1080p'}]}); };
  const probe = async () => ({status: 206});
  const src = M.makeEntry(M.detectInput('https://addon.test/manifest.json'), {});
  const c = await M.deepCheck(src, {fetchText, probe});
  assert.strictEqual(c.valid, 20); assert.strictEqual(c.broken, 0); assert.ok(c.meta.search); assert.strictEqual(c.meta.name, 'My Addon'); assert.ok(c.score > 0 && c.score <= 100);
  ok('stremio deep check');
  const cErr = await M.deepCheck(M.makeEntry({type: 'm3u', url: 'https://gone.test/x.m3u'}, {}), {fetchText, probe});
  assert.strictEqual(cErr.err, 'fetch'); assert.strictEqual(cErr.score, null);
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

  {
    const KEY = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345678901234567';
    const base = 'https://torr.test/sort=qualitysize|realdebrid=' + KEY;
    const so = M.makeEntry(M.detectInput(base + '/manifest.json'), {});
    // masking: secrets never shown in clear
    const mk = M.maskSecrets(base + '/manifest.json');
    assert.ok(mk.indexOf(KEY) < 0 && /realdebrid=••••/.test(mk) && /sort=qualitysize/.test(mk), mk);
    assert.strictEqual(M.maskSecrets('https://u:p@x.test/a.m3u?token=abc123&x=1&api_key=zz'), 'https://••••@x.test/a.m3u?token=••••&x=1&api_key=••••');
    assert.ok(M.maskSecrets('https://x.test/eyJhbGciOiJIUzI1NiJ9abcdef1234/manifest.json').indexOf('eyJ') < 0, 'long key-like path segment');
    assert.strictEqual(M.maskSecrets('https://x.test/live/channel/manifest.json'), 'https://x.test/live/channel/manifest.json');
    assert.ok(M.hasSecrets(base) && !M.hasSecrets('https://x.test/list.m3u'));
    assert.ok(M.redact(base).indexOf(KEY) < 0, 'logs / AI never carry the key');
    assert.ok(JSON.stringify(M.aiPayload(so, c, [])).indexOf(KEY) < 0);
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
  assert.ok(reg.mysrc && reg.mysources && pages.mysources); assert.strictEqual(JSON.stringify(reg.mysrc.kinds), '["search","service","source"]');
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
