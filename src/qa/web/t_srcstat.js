'use strict';
// node src/qa/web/t_srcstat.js            the counting model of My sources (web/srcstat.js) and the check (web/srcscan.js), mocks only
// node src/qa/web/t_srcstat.js --write    also writes the files the Kodi twin reads: resources/srcstat.json and the shared vectors
// MYSRC_FILE=<old mysources.js> runs only the four fault tests against another version (they fail before 9.5)
const path = require('path'), fs = require('fs'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
const VEC = path.join(__dirname, 'mysources', 'srcstat_vectors.json'), WORDS = path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'srcstat.json');
const M = require(process.env.MYSRC_FILE || path.join(WEB, 'mysources.js'));
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };
const eq = assert.deepStrictEqual;
const H = (i) => i.toString(16).padStart(40, '0');
// an add-on made of fn(type, id) -> streams; log: every address asked for
const addon = (fn, man, log, extra) => async (u) => {
  if (log) log.push(u);
  if (/\/manifest\.json$/.test(u)) return JSON.stringify(Object.assign({name: 'Mock', types: ['movie', 'series'], resources: ['stream'], idPrefixes: ['tt'], catalogs: []}, man || {}));
  const m = /\/stream\/(\w+)\/([^/]+)\.json$/.exec(u);
  if (m) return JSON.stringify({streams: fn(m[1], decodeURIComponent(m[2]))});
  if (extra) return extra(u);
  throw Object.assign(new Error('404'), {status: 404});
};
const rd = (id, k) => ({name: '[RD+] Mock\n1080p', title: id + ' 1080p ' + k, url: 'https://add.test/resolve/realdebrid/KEY/' + H(k) + '/f' + id + k + '.mkv'});
const ADD = {id: 'a1', type: 'stremio', url: 'https://add.test', name: 'Mock', on: true};

async function faults() {
  // 1. what some titles returned is not the size of the add-on
  const bad = [];
  const t = async (name, fn) => { try { await fn(); ok(name); } catch (e) { bad.push(name); console.log('FAIL', name, '-', String(e.message).split('\n')[0]); } };
  const ready = await M.deepCheck(ADD, {fetchText: addon((ty, id) => Array.from({length: 100}, (x, k) => rd(id, k))), probe: async () => ({status: 206})});
  await t('fault 1: links of sample titles are never shown as the size of an add-on', () => { assert.ok(!ready.total_est && !ready.playable, 'claims ' + ready.total_est + ' files'); });
  // 2. a "cached" label is not a test
  await t('fault 2: a row labelled cached is not counted as tested or working', () => { eq(ready.valid, 0); eq(ready.n, 0); });
  // 3. one number everywhere: 13 links, 9 work, 1 broken, 3 could not be tested
  const rows = Array.from({length: 13}, (x, i) => ({name: 'Show S01E' + (i + 10), url: 'https://l.test/' + i, kind: 'series', group: ''}));
  const c = await M.deepCheck({id: 'l1', type: 'list', url: 'file:x', rows}, {probe: async (u) => { const i = +u.split('/').pop(); return i < 9 ? {status: 206} : i === 9 ? {status: 404} : {opaque: true}; }});
  const works = [c.valid, c.byKind ? c.byKind.series.valid : c.per.series[1], c.playable == null ? c.valid : c.playable];
  await t('fault 3: the same number of working links in every place of a card', () => { eq(works, [9, 9, 9]); });
  // 4. unknown parts give no points; a timeout is asked again before it counts
  await t('fault 4a: unknown speed, freshness and uniqueness give no points', () => {
    const parts = c.v === 2 ? require(path.join(WEB, 'srcstat.js')).score(Object.assign({}, c, {ms: undefined})).parts : c.why;
    eq(parts.filter((p) => ['speed', 'fresh', 'unique'].indexOf(p.k) >= 0 && p.v != null), []);
  });
  let asked = 0;
  const one = await M.deepCheck({id: 'l2', type: 'list', url: 'file:y', rows: rows.slice(0, 1)}, {probe: async () => (asked++ ? {status: 206} : {timeout: true})});
  await t('fault 4b: a link that timed out once is asked again', () => { eq([asked, one.valid, one.broken], [2, 1, 0]); });
  return bad;
}

async function main() {
  const bad = await faults();
  if (process.env.MYSRC_FILE) { console.log(bad.length + ' of 5 fault tests fail on ' + process.env.MYSRC_FILE); process.exit(bad.length ? 1 : 0); }
  eq(bad, []);
  const S = require(path.join(WEB, 'srcstat.js')), X = require(path.join(WEB, 'srcscan.js')), matcher = require(path.join(WEB, 'matcher.js'));

  // ---- the model keeps its sums whatever goes in
  for (let i = 0; i < 2000; i++) { const r = () => Math.floor(Math.random() * 40) - 3, c = S.cell(r() * 5, r(), r(), r()); assert.ok(S.valid(c), JSON.stringify(c)); }
  const cells = [S.cell(100, 8, 2, 5), S.cell(7, 7, 0, 0), S.cell(3, 0, 1, 9)];
  assert.ok(S.valid(S.sum(cells))); eq(S.sum(cells).works, 15);
  ok('tested = works + broken, found = tested + not tested, for any input');
  eq(S.estimate(S.cell(1000, 80, 20)).exact, false); eq(S.estimate(S.cell(50, 40, 10)), {lo: 40, hi: 40, mid: 40, exact: true}); eq(S.estimate(S.cell(1000, 5, 0)), null);
  const e = S.estimate(S.cell(1000, 100, 0)); assert.ok(e.lo < 1000 && e.hi === 1000, 'all 100 of a sample work: still a range ' + e.lo);
  ok('estimate: a range, exact only when everything was tested, none from a few');

  // ---- the set: balanced, unique, every group in the small part
  eq(S.SET.length, 40); eq(new Set(S.SET.map((x) => x[0])).size, 40);
  eq(S.SET.filter((x, i) => S.kindAt(i) === 'movie').length, 20);
  S.SET.forEach((x) => { assert.ok(/^tt\d{7,8}(:\d+:\d+)?$/.test(x[0]) && (!x[4] || /^kitsu:\d+:\d+$/.test(x[4])), x[0]); });
  ['new', 'pop', 'classic', 'kids', 'doc', 'il', 'ru', 'ko', 'zh'].forEach((g) => assert.ok(S.SET.slice(0, S.SET_WEAK).some((x) => x[3] === g), g));
  ok('40 titles: 20 films, 20 episodes, every group also in the first 16');

  // ---- the sample: every row has the same chance, every kind is in it
  const many = Array.from({length: 1000}, (x, i) => ({i, kind: i < 900 ? 'live' : i < 990 ? 'movie' : 'series', group: 'g' + (i % 7)}));
  const p1 = S.pick(many, 100, 7);
  eq(p1.length, 100); eq(new Set(p1.map((x) => x.i)).size, 100); assert.ok(p1.filter((x) => x.kind === 'series').length === 10);
  const hit = new Array(1000).fill(0); for (let s = 1; s <= 400; s++) S.pick(many, 100, s).forEach((x) => hit[x.i]++);
  const live = hit.slice(0, 900), avg = live.reduce((a, b) => a + b) / 900; assert.ok(Math.min(...live) > avg * 0.35 && Math.max(...live) < avg * 1.9, 'fair ' + Math.min(...live) + ' ' + avg + ' ' + Math.max(...live));
  ok('stratified random sample: no duplicates, small kinds kept, every row has its chance');

  // ---- a debrid add-on: nothing of it is fetched; ready is not excellent
  const log = [], probed = [];
  const deb = await M.deepCheck(ADD, {fetchText: addon((ty, id) => (id === 'tt0118767' ? [] : [rd(id, 1), {name: 'Mock', title: id + ' 480p', infoHash: H(7)}, {name: '[RD download] Mock', title: 'x', url: 'https://add.test/resolve/realdebrid/K/' + H(3) + '/x'}]), null, log),
    probe: async (u) => { probed.push(u); return {status: 206}; }, matcher});
  eq(probed, []); assert.ok(!log.some((u) => /resolve|magnet/.test(u))); eq(log.filter((u) => /\/stream\//.test(u)).length, 40);
  const dc = S.coverage(deb.map); eq([dc.any, dc.ready, dc.works, dc.answered], [39, 39, 0, 40]);
  assert.ok(deb.score <= 84 && S.level(deb.score) < 3 && deb.cap === 'notest', 'score ' + deb.score + ' ' + deb.cap);
  assert.ok(!/Excellent/.test(S.view(deb, 'en').verdict), S.view(deb, 'en').verdict);
  ok('debrid add-on: 40 titles asked, no link fetched, "ready" kept apart, never "excellent"');
  // the verifier of the debrid service settles rows without a label
  const ver = await M.deepCheck(ADD, {fetchText: addon((ty, id) => [{name: 'RD Mock', title: id, url: 'https://add.test/playback/' + H(1) + '/' + id}]), probe: async () => { throw new Error('never'); },
    rdVerify: async (rows) => new Map(rows.slice(0, 5).map((r) => [r.url, {state: 'verified'}]))});
  eq([S.coverage(ver.map).ready, S.coverage(ver.map).open], [5, 35]);
  ok('debrid verifier -> ready, the rest stays not tested');

  // ---- a direct add-on: real tests, quality, languages, wrong titles, answer times
  let clock = 1e12;
  const dir = await M.deepCheck(ADD, {now: () => clock, sleep: async (ms) => { clock += ms; }, matcher,
    fetchText: addon((ty, id) => { clock += 800; const x = S.SET.find((y) => y[0] === id), ep = /:(\d+):(\d+)$/.exec(id);
      const f = (x[1] + (ep ? '.S0' + ep[1] + 'E0' + ep[2] : '.' + x[2])).replace(/[ :,']+/g, '.') + '.1080p.WEB.Hebrew.Dubbed.mkv';
      return ty === 'series' ? [] : [{name: 'D', title: f, url: 'https://cdn.test/' + (x[3] === 'new' ? 'dead/' : '') + id + '.mkv', behaviorHints: {filename: x[3] === 'kids' ? 'Other.Film.1999.720p.mkv' : f}}]; }),
    probe: async (u) => (/dead/.test(u) ? {status: 404} : {status: 206})});
  const c2 = S.coverage(dir.map); eq([c2.per.movie.any, c2.per.series.any], [20, 0]); eq(c2.broken, c2.groups.new.any); assert.ok(c2.works === 20 - c2.broken);
  assert.ok(dir.ms >= 800 && dir.lang.he === 20 && dir.q.of === 20, JSON.stringify([dir.ms, dir.lang, dir.q])); assert.ok(dir.wrong[0] > 0 && dir.wrong[0] < dir.wrong[1], 'wrong ' + dir.wrong);
  assert.ok(/weak for series/.test(S.view(dir, 'en').verdict) && /חלש בסדרות/.test(S.view(dir, 'he').verdict), S.view(dir, 'he').verdict);
  assert.ok(S.view(dir, 'he').rows.length <= 4);
  assert.ok(JSON.stringify(Object.assign({}, dir, {_keys: undefined})).length < 1500, 'the saved check stays small');
  ok('direct add-on: works / broken per title, languages, wrong titles, plain verdict, small record');

  // ---- manners: 429 obeyed, a long Retry-After ends the check, playback and cancel stop it, a weak device asks 16
  clock = 1e12; let hits = 0;
  const nap = [];
  const slow = await M.deepCheck(ADD, {now: () => clock, sleep: async (ms) => { nap.push(ms); clock += ms; }, fetchText: addon((ty, id) => { if (++hits === 3) throw Object.assign(new Error('429'), {status: 429, retryAfter: 12}); return [rd(id, 1)]; })});
  eq(S.coverage(slow.map).answered, 40); assert.ok(clock - 1e12 >= 12000, 'waited ' + (clock - 1e12)); eq(slow.partial, '');
  hits = 0;
  const lim = await M.deepCheck(ADD, {now: () => clock, sleep: async (ms) => { clock += ms; }, fetchText: addon((ty, id) => { if (++hits > 12) throw Object.assign(new Error('429'), {status: 429, retryAfter: 600}); return [rd(id, 1)]; })});
  assert.ok(lim.partial === 'limit' && hits < 18 && S.coverage(lim.map).answered >= 10, lim.partial + ' ' + hits);
  let play = false; hits = 0;
  const pl = await M.deepCheck(ADD, {playing: () => play, fetchText: addon((ty, id) => { if (++hits === 8) play = true; return [rd(id, 1)]; })});
  assert.ok(pl.partial === 'play' && hits <= 11, 'stopped at ' + hits);
  const ctl = new AbortController(); hits = 0;
  const cut = await M.deepCheck(ADD, {signal: ctl.signal, fetchText: addon((ty, id) => { if (++hits === 8) ctl.abort(); return [rd(id, 1)]; })}); eq(cut.partial, 'stop'); assert.ok(cut.score == null || cut.score <= 84);
  const wk = await M.deepCheck(ADD, {weak: true, fetchText: addon((ty, id) => [rd(id, 1)])}); eq([S.coverage(wk.map).asked, wk.weak, wk.partial], [16, 1, '']);
  ok('429 waits, long Retry-After ends it, playback and cancel stop it, weak device: 16 titles');
  let on = 0, most = 0;
  await M.deepCheck(ADD, {perHost: 2, fetchText: async (u) => { on++; most = Math.max(most, on); await new Promise((r) => setTimeout(r, 1)); on--; return addon((ty, id) => [])(u); }});
  assert.ok(most <= 2, 'at once ' + most);
  ok('at most N calls to one host at a time');

  // ---- catalogues: an add-on without streams is paged and counted, duplicates once
  const cat = await M.deepCheck(ADD, {fetchText: addon(() => [], {resources: ['catalog'], catalogs: [{type: 'movie', id: 'a', extra: [{name: 'skip'}]}, {type: 'movie', id: 'b'}, {type: 'movie', id: 'need', extra: [{name: 'genre', isRequired: true}]}]}, null,
    (u) => { const skip = +(/skip=(\d+)/.exec(u) || [0, 0])[1]; return JSON.stringify({metas: /\/b\.json/.test(u) ? [{id: 'm1'}, {id: 'x1'}] : skip >= 250 ? [] : Array.from({length: 100}, (x, i) => ({id: 'm' + (skip + i)})).slice(0, 250 - skip)}); })});
  eq([cat.mode, cat.cat, !!cat.more], ['cat', {movie: 251}, false]); eq(S.view(cat, 'en').verdict, 'Catalogue only, no links');
  // own ids only: titles from its own catalogue
  const own = await M.deepCheck(ADD, {fetchText: addon((ty, id) => [{name: 'x', url: 'https://cdn.test/' + id}], {types: ['tv'], idPrefixes: ['own:'], resources: ['catalog', 'stream'], catalogs: [{type: 'tv', id: 'c'}]}, null, () => JSON.stringify({metas: Array.from({length: 60}, (x, i) => ({id: 'own:' + i}))})), probe: async () => ({status: 200})});
  eq([own.ks, own.set, S.coverage(own.map, own.ks).works, own.cat.live], ['l'.repeat(20), undefined, 20, 60]);
  ok('catalogue add-ons: paged, distinct titles; own ids: 20 titles of its own');

  // ---- lists: exact totals, distinct titles, one retry, a range and no more
  const m3u = '#EXTM3U\n' + Array.from({length: 4000}, (x, i) => (i < 3000 ? '#EXTINF:-1 tvg-id="' + (i % 2 ? 'c' + i : '') + '" group-title="G' + (i % 9) + '",Ch ' + i + ' HD\nhttps://tv.test/' + i + '.m3u8' : '#EXTINF:-1 tvg-type="series",Show ' + (i % 10) + ' S01E' + (10 + i % 80) + '\nhttps://tv.test/series/' + i + '.mkv')).join('\n');
  const li = await M.deepCheck({id: 'm', type: 'm3u', url: 'https://tv.test/l.m3u', on: true}, {fetchText: async () => m3u, probe: async (u) => (+/(\d+)\.\w+$/.exec(u)[1] % 4 ? {status: 206} : {status: 404})});
  eq([li.per.live[0], li.per.series[0], li.uniq.series, li.tvg], [3000, 1000, 10, [1500, 3000]]);
  eq(li.per.live[1] + li.per.live[2] + li.per.series[1] + li.per.series[2], 100);
  const row = S.view(li, 'en').rows[0]; assert.ok(/^[\d,]+-[\d,]+ of 3,000$/.test(row.value), row.value); eq(S.view(li, 'en').foot, '100 of 4,000 tested');
  const gd = M.parseXmltv('<tv><channel id="a"/><channel id="b"/><programme start="20991203000000 +0200" stop="20991204000000 +0200" channel="a"/><programme stop="20101204000000" channel="b"/></tv>');
  eq(gd.stops.map((x) => x > Date.now()), [true, false]);
  const gu = await M.deepCheck({id: 'g', type: 'xmltv', url: 'https://g.test/x.xml'}, {fetchText: async () => '<tv><channel id="a"/><channel id="b"/><programme stop="20991204000000" channel="a"/></tv>'}); eq(gu.guide, [1, 2]);
  ok('lists: exact totals, distinct shows, a range with "of N tested"; guide: channels that are current');
  const jf = await M.deepCheck({id: 'j', type: 'jellyfin', url: 'https://jf.test'}, {token: {token: 'T'}, probe: async (u, s, h) => (h['X-Emby-Token'] === 'T' ? {status: 206} : {status: 401}),
    fetchText: async (u, o) => { eq(o.headers['X-Emby-Token'], 'T'); const t = /Types=(\w+)/.exec(u)[1]; return JSON.stringify({TotalRecordCount: {Movie: 900, Episode: 5000, Series: 70, Audio: 0}[t], Items: t === 'Series' || t === 'Audio' ? [] : Array.from({length: 40}, (x, i) => ({Id: t + i, Name: 'N' + i, Height: 1080, DateCreated: new Date().toISOString()}))}); }});
  eq([jf.per.movie, jf.per.series, jf.uniq, jf.fresh], [[900, 40, 0, 0], [5000, 40, 0, 0], {series: 70, episode: 5000}, 0]); assert.ok(!JSON.stringify(jf).includes('"T"'));
  ok('media server: exact totals per kind, random part tested');

  // ---- keep / due / overall / only
  const good = {v: 2, at: 5, mode: 'list', err: '', score: 80}, k = X.keep(good, {v: 2, at: 9, err: 'fetch', score: null});
  eq([k.score, k.fail.at], [80, 9]); eq(X.keep(good, {v: 2, at: 9, err: '', score: 60}).was, {score: 80, at: 5}); eq(X.keep({score: 99}, {v: 2, score: 5}).was, undefined);
  const D = 864e5, now = 100 * D;
  eq(X.due([{id: 1, check: {v: 2, at: now - D}}, {id: 2, check: {v: 2, at: now - 9 * D}}, {id: 3, check: {at: now - 8 * D}}, {id: 4, on: false}], now, 7).id, 2); eq(X.due([{id: 1, check: {v: 2, at: now - D}}], now, 7), null);
  const oldCheck = {at: 1, score: 84, n: 100, valid: 100, total_est: 1000, byKind: {movie: {valid: 600, total: 600}}};
  const all = S.overall([{on: true, name: 'deb', check: deb}, {on: true, name: 'dir', check: dir}, {on: true, check: li}, {on: true, check: oldCheck}, {on: true, check: {v: 2, err: 'fetch'}}, {on: false, check: li}, {on: true}]);
  eq([all.on, all.checked, all.old, all.failed, all.lists.live.found, all.lists.movie, all.union, all.of, all.best.series.name], [6, 3, 1, 1, 3000, undefined, 40, 40, 'deb']);
  eq(S.view(oldCheck, 'en').verdict, 'Old check, worth checking again'); eq(S.view(oldCheck, 'he').rows, []);
  eq([S.only(dir, [deb, dir]), S.only(deb, [dir]), S.only(dir, [])], [1, 23, null]);
  ok('a failed check keeps the good one, trend, quiet re-check order, totals without old checks');

  // ---- no number beyond what could be tested
  const mix = (n, f) => ({id: 'x', type: 'list', url: 'file:x', rows: Array.from({length: n}, (x, i) => ({name: 'Film ' + i + (i < 5 ? ' 1080p' : ''), url: f(i), kind: 'movie', group: ''}))});
  const mag = await M.deepCheck(mix(920, (i) => (i < 20 ? 'https://l.test/' + i : 'magnet:?xt=urn:btih:' + H(i))), {probe: async () => ({status: 206})});
  eq([mag.per.movie, S.estimate(S.cellsOf(mag).movie), mag.q], [[920, 20, 0, 0, 900], null, undefined]); assert.ok(mag.score <= 69 && S.view(mag, 'en').verdict === 'Most links were not tested', mag.score + S.view(mag, 'en').verdict);
  const opq = await M.deepCheck(mix(1000, (i) => 'https://l.test/' + i), {probe: async (u) => (+u.split('/').pop() % 4 ? {status: 206} : {opaque: true}), seed: 5});
  const oe = S.estimate(S.cellsOf(opq).movie); assert.ok(oe.hi < 900 && opq.per.movie[4] > 100, JSON.stringify([opq.per, oe]));
  const big = await M.deepCheck({id: 'b', type: 'm3u', url: 'https://tv.test/b.m3u'}, {fetchText: async (u, o) => { o.cut = true; return ['#EXTM3U', '#EXTINF:-1,A', 'https://t.test/1', '#EXTINF:-1,B', 'https://t.test/2'].join(String.fromCharCode(10)); }, probe: async () => ({status: 206})});
  eq([big.more, S.view(big, 'en').foot], [true, '2 of at least 2 tested']);
  ok('links that cannot be tested are never estimated as working; a list cut short says "at least"');
  hits = 0;
  const dead = await M.deepCheck(ADD, {fetchText: addon(() => { hits++; throw new Error('net'); })}); eq(dead.err, 'fetch'); assert.ok(hits <= 18, 'asked a dead add-on ' + hits);
  eq(X.keep(good, {v: 2, at: 9, err: '', partial: 'play', score: 60}).score, 80); eq(X.keep({...good, weak: 1}, {v: 2, at: 9, err: '', score: 60}).was, undefined);
  ok('an add-on that stops answering is left alone; a partial check never replaces a full one');

  // ---- files for the Kodi twin + the shared vectors
  const stats = [mag, opq, big, deb, ver, dir, slow, lim, pl, wk, cat, own, li, gu, jf, oldCheck, null, {v: 2, err: 'fetch'}].map((x) => (x ? JSON.parse(JSON.stringify(Object.assign({}, x, {_keys: undefined, _index: undefined, bad: undefined, at: 1}))) : null));
  [['radio', [1, 1, 0, 0]], ['movie', [1, 0, 1, 0]], ['live', [500, 3, 1, 0]], ['other', [12, 0, 0, 12]], ['movie', [40, 10, 30, 0]]].forEach(([a, b]) => { const x = {v: 2, at: 1, mode: 'list', err: '', partial: '', per: {[a]: b}}; x.score = S.score(x).score; stats.push(x); });
  const vec = {
    cells: [[100, 8, 2, 5], [7, 7, 0, 0], [3, 0, 1, 9], [1000, 100, 0, 0], [1000, 37, 63, 0], [0, 0, 0, 0]].map((a) => [a, S.cell(...a), S.estimate(S.cell(...a))]),
    pick: [[1000, 100, 7], [1000, 30, 4294967290], [35, 10, 1]].map((a) => [a, S.pick(many.slice(-a[0]), a[1], a[2]).map((x) => x.i)]),
    names: ['The.Show.S01E02.1080p.mkv', 'Film (2020) 4K', 'סדרה עונה 2 פרק 3', 'Сериал 1 сезон', '2001 A Space Odyssey 1968.mkv', 'A_b.c'].map((x) => [x, S.titleKey(x)]),
    grade: [{url: 'https://a/b.mkv', label: 'x'}, rd('tt1', 1), {url: 'magnet:?xt=1', name: 'm'}, {url: 'rtmp://x', name: 'r'}, {url: 'https://a/b', label: '[RD download] z'}, {url: 'https://a/b', name: 'Film trailer'}].map((r) => [r, S.grade(r, {links: true})]),
    verdict: [null, {timeout: true}, {opaque: true}, {error: true}, {error: true, dns: true}, {status: 206}, {status: 200, placeholder: 'x'}, {status: 429}, {status: 503}, {status: 451}, {status: 302}].map((r) => [r, S.verdict(r)]),
    stats: stats.map((st) => [st, st && st.v === 2 && !st.err ? S.score(st) : null, ['he', 'en', 'ru'].map((l) => S.view(st, l))]),
    overall: JSON.parse(JSON.stringify(S.overall(stats.map((check, i) => ({on: true, name: 's' + i, check}))))),
  };
  const words = {v: S.SET_V, weak: S.SET_WEAK, set: S.SET, txt: S.TXT};
  if (process.argv.includes('--write')) { fs.writeFileSync(VEC, JSON.stringify(vec)); fs.writeFileSync(WORDS, JSON.stringify(words, null, 0)); console.log('written'); }
  eq(JSON.parse(fs.readFileSync(WORDS, 'utf8')), JSON.parse(JSON.stringify(words)), 'run t_srcstat.js --write');
  const saved = JSON.parse(fs.readFileSync(VEC, 'utf8'));
  saved.stats.forEach(([st, sc, v]) => { if (sc) eq(JSON.parse(JSON.stringify(S.score(st))), sc); ['he', 'en', 'ru'].forEach((l, i) => eq(JSON.parse(JSON.stringify(S.view(st, l))), v[i])); });
  ok('shared words + vectors are up to date');
  ['he', 'en', 'ru'].forEach((l) => eq(Object.keys(S.TXT[l]).sort(), Object.keys(S.TXT.en).sort()));
  ok('every word in he / en / ru');
  console.log('SRCSTAT OK (' + n + ')');
}
main().catch((e) => { console.error('FAIL', e); process.exit(1); });
