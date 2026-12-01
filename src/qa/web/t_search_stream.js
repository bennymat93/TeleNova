'use strict';
// node src/qa/web/t_search_stream.js - 6.7.1 search pipeline, pure parts of web/sources.js: title forms, row keys,
// the frozen order, dedup alternates, the link-test cache (6 h ok / 20 min fail), the bounded test pool, deadlines.
// No network: everything here is fed by hand.
const assert = require('assert');
const S = require('../../../web/sources.js');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const yes = (c, m) => { assert.ok(c, m); n++; };

// normalisation and title forms
eq(S.normTitle('  The Matrix: Reloaded! '), 'the matrix reloaded');
eq(S.normTitle('שָׁלוֹם  עולם'), 'שלום עולם', 'niqqud removed');
eq(S.normTitle('Amélie'), 'amelie', 'accents removed');
eq(S.normTitle('צ׳ק פוינט'), 'צק פוינט', 'geresh does not split a word');
eq(S.searchForms({title: 'The Matrix', year: 1999}), ['the matrix 1999', 'the matrix']);
eq(S.searchForms({type: 'tv', title: 'הבורר', original: 'The Arbitrator', season: 2, episode: 3}),
  ['הבורר s02e03', 'הבורר עונה 2 פרק 3', 'the arbitrator s02e03', 'the arbitrator 2x03']);
eq(S.searchForms({title: 'Matrix', original: 'matrix', alts: ['MATRIX', 'Матрица'], year: 1999}), ['matrix 1999', 'matrix', 'матрица 1999', 'матрица'], 'the same name once');
eq(S.searchForms({title: 'a', alts: ['b', 'c', 'd', 'e', 'f'], year: 2000}, 3).length, 3, 'at most max');
eq(S.searchForms({}), []);
eq(S.altNames({alternative_titles: {titles: [{iso_3166_1: 'IL', title: 'מטריקס'}, {iso_3166_1: 'JP', title: 'マトリックス'}, {iso_3166_1: 'RU', title: 'Матрица'}]},
  translations: {translations: [{iso_639_1: 'he', data: {title: 'מטריקס'}}, {iso_639_1: 'en', data: {title: 'The Matrix'}}]}}), ['מטריקס', 'Матрица', 'The Matrix']);
eq(S.altNames(null), []);

// row keys
eq(S.rowKey({tg: {chat_id: -100, msg_id: 5}}), 'tg:-100:5');
eq(S.rowKey({hash: 'ABC', fileIdx: 2}), 'h:abc:2');
eq(S.rowKey({url: 'https://x/a.mp4'}), 'u:https://x/a.mp4');
eq(S.rowKey({group: 'ia', from: 'IA', label: 'Film', size: 0}), 'l:ia:IA:Film:0');
yes(S.rowKey({tg: {chat_id: 1, msg_id: 2}}) !== S.rowKey({tg: {chat_id: 1, msg_id: 3}}), 'different messages, different keys');

// frozen order: what was drawn keeps its place, late rows join at the end, gone rows leave
const R = (u, q) => ({url: 'https://h/' + u, quality: q || 0});
let [rows, keys] = S.frozenOrder([], [R('a'), R('b')]);
eq(rows.map((r) => r.url.slice(-1)), ['a', 'b']);
[rows, keys] = S.frozenOrder(keys, [R('c'), R('b'), R('a')]);     // c ranks first now: it still joins below
eq(rows.map((r) => r.url.slice(-1)), ['a', 'b', 'c'], 'no jumps');
[rows, keys] = S.frozenOrder(keys, [R('c'), R('a')]);
eq(rows.map((r) => r.url.slice(-1)), ['a', 'c'], 'a row that left the list leaves');
[rows] = S.frozenOrder(keys, [R('a'), R('a'), R('c')]);
eq(rows.length, 2, 'one row per key');

// dedup keeps the other copies as alternates (play() falls over to them); a second pass does not pile them up
const A1 = {label: 'Film.2020.1080p.WEB-DL.mkv', size: 2e9, from: 'A'}, A2 = {label: 'Film 2020 1080p WEB-DL.mkv', size: 2.01e9, from: 'B'}, B1 = {label: 'Other.Film.720p.mkv', size: 1e9};
let d = S.dedup([A1, A2, B1]);
eq([d[0].length, d[1]], [2, 1]);
yes(d[0][0].alts.length === 1 && d[0][0].alts[0] === A2, 'the folded copy is an alternate');
d = S.dedup([A1, A2, B1]);
eq([d[0][0].alts.length, d[0][0].also.length], [1, 1], 'redrawn: still one alternate');

// link-test cache
let clock = 1e12;
const mem = {};
const store = {get: (k, def) => (k in mem ? JSON.parse(mem[k]) : def), put: (k, v) => { mem[k] = JSON.stringify(v); }};
const lc = S.linkCache(store, () => clock);
lc.put('u:ok', {ok: true, mbit: 30});
lc.put('u:bad', {ok: false, status: 404});
eq([lc.get('u:ok').mbit, lc.get('u:bad').status, lc.get('u:none')], [30, 404, null]);
clock += 21 * 60 * 1000;
eq([!!lc.get('u:ok'), lc.get('u:bad')], [true, null], 'a failure is forgotten after 20 min, a working link is not');
clock += 6 * 3600 * 1000;
eq(lc.get('u:ok'), null, 'a working link is re-tested after 6 h');
const lc2 = S.linkCache(store, () => clock, 3);
for (let i = 0; i < 6; i++) { clock += 1; lc2.put('k' + i, {ok: true}); }
eq(Object.keys(JSON.parse(mem.src_linktest)).sort(), ['k3', 'k4', 'k5'], 'bounded, the newest kept');
{ // 6.7.1: a redraw of many rows parses the stored cache once, not once per row
  let reads = 0; const st = {get: (k, d) => { reads++; return {}; }, put: () => {}};
  const lc3 = S.linkCache(st, () => clock);
  for (let i = 0; i < 200; i++) lc3.get('r' + i);
  yes(reads <= 1, 'link cache read from storage once per burst, got ' + reads);
  lc3.put('r1', {ok: true}); eq(lc3.get('r1').ok, true, 'a put is seen at once');
}
const broken = S.linkCache({get: () => { throw new Error('x'); }, put: () => { throw new Error('x'); }});
eq(broken.get('a'), null, 'storage errors do not break the sheet'); broken.put('a', {ok: true}); n++;

// deadlines and title-only sources
yes(S.deadlineOf('tgsearch').hard >= 60000 && S.deadlineOf('tgsearch').soft < S.deadlineOf('tgsearch').hard, 'Telegram: long hard deadline');
yes(S.deadlineOf('whatever').soft > 0 && S.deadlineOf('whatever').hard > S.deadlineOf('whatever').soft, 'a default for every source');
eq(S.TITLE_ONLY, ['ia', 'dm']);

// the bounded pool
(async () => {
  let running = 0, peak = 0;
  const done = [];
  const pool = S.workPool(3, async (x) => { running++; peak = Math.max(peak, running); await new Promise((r) => setTimeout(r, 5)); running--; done.push(x); });
  pool.add([1, 2, 3, 4, 5]);
  pool.add([5, 6], (x) => x);                           // 5 again: already queued once
  await pool.idle();
  eq([peak, done.length], [3, 6], 'at most 3 at a time, each key once');
  const p2 = S.workPool(2, async () => { await new Promise((r) => setTimeout(r, 5)); });
  p2.add([1, 2, 3, 4]); p2.stop();
  await p2.idle();
  eq(p2.busy(), 0, 'stop() drops the queue');
  const p3 = S.workPool(1, async (x) => { if (x === 1) throw new Error('boom'); done.push('ok' + x); });
  p3.add([1, 2]); await p3.idle();
  yes(done.includes('ok2'), 'one failing test does not stop the others');
  console.log('t_search_stream: ' + n + ' checks ok');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
