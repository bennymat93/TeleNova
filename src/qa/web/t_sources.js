'use strict';
// node src/qa/web/t_sources.js - pure parts of web/sources.js (Stremio / Torrentio stream parsing, order, ids)
const assert = require('assert');
const S = require('../../../web/sources.js');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
// 6.5.1: "Continue S02E05" on a series page - the newest episode of that series in the history
{
  const H = [{key: 'movie:5'}, {key: 'tv:123:9:9'}, {key: 'tv:12:2:5', progress: {t: 600, d: 2400}}, {key: 'tv:12:1:1'}, {key: 'tv:12'}, null, {key: 'tv:12:x:1'}];
  const eqj = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) { console.log('FAIL ' + m + ' (got ' + JSON.stringify(a) + ')'); process.exitCode = 1; } };
  eqj(S.lastEpisodeOf(H, 12), {season: 2, episode: 5, key: 'tv:12:2:5', progress: {t: 600, d: 2400}}, 'lastEpisodeOf: the newest entry of the series wins (a number id)');
  eqj(S.lastEpisodeOf(H, '12'), {season: 2, episode: 5, key: 'tv:12:2:5', progress: {t: 600, d: 2400}}, 'lastEpisodeOf: a text id');
  eqj(S.lastEpisodeOf(H, 123), {season: 9, episode: 9, key: 'tv:123:9:9', progress: null}, 'lastEpisodeOf: 12 is not 123');
  eqj([S.lastEpisodeOf(H, 1), S.lastEpisodeOf(H, 5), S.lastEpisodeOf(null, 12), S.lastEpisodeOf([], 12)], [null, null, null, null], 'lastEpisodeOf: no episode of that series, a film key, no history');
  eqj([S.seCode(2, 5), S.seCode(1, 12), S.seCode('3', '7')], ['S02E05', 'S01E12', 'S03E07'], 'seCode');
}
const tor = S.parseStream({name: '[RD+] Torrentio\n1080p', title: 'The.Matrix.1999.1080p.BluRay.x264.mkv\n👤 120 💾 8.2 GB ⚙️ YTS\n🇬🇧 / 🇮🇱',
  url: 'https://torrentio.strem.fun/resolve/realdebrid/X/abc/null/0/a.mkv', behaviorHints: {bingeGroup: 'x'}}, 'Torrentio');
eq([tor.status, tor.quality, tor.lang, tor.seeds, tor.size], ['cached', 1080, 'he,en', 120, Math.round(8.2 * 1073741824)]);
eq(tor.label, 'The.Matrix.1999.1080p.BluRay.x264.mkv');
const dl = S.parseStream({name: '[RD download] Torrentio\n4k', title: 'M.2160p.mkv\n💾 40 GB', url: 'https://torrentio.strem.fun/r'});
eq([dl.status, dl.quality], ['rd', 2160]);
const tz = S.parseStream({name: 'Torrentio\n720p', title: 'x', infoHash: 'abc'});
eq([tz.status, tz.url], ['torrent', '']);
eq(S.parseStream({name: 'X', url: 'http://insecure/a.mp4'}).status, 'external');
eq(S.parseStream({name: 'X', externalUrl: 'https://e.com/p'}).ext, 'https://e.com/p');
eq(S.parseStream({name: 'Addon', title: 'Film 720p Hebrew', url: 'https://cdn/a.mp4'}).lang, 'he');
const rows = [{status: 'rd', quality: 1080, lang: '', size: 1}, {status: 'cached', quality: 2160, lang: '', size: 9},
  {status: 'cached', quality: 1080, lang: 'he', size: 2}, {status: 'cached', quality: 720, lang: '', size: 3}];
eq(S.sortRows(rows, 'he').map((r) => r.status + r.quality), ['cached1080', 'cached2160', 'cached720', 'rd1080']);
eq(S.streamId({type: 'movie', imdb: 'tt0133093'}), 'tt0133093');
eq(S.streamId({type: 'tv', imdb: 'tt0944947', season: 1, episode: 2}), 'tt0944947:1:2');
eq(S.streamId({type: 'movie'}), '');
eq(S.addonBase('stremio://v3-cinemeta.strem.io/manifest.json'), 'https://v3-cinemeta.strem.io');
eq(S.addonBase('https://a.b/c/manifest.json?x=1'), 'https://a.b/c');
eq(S.addonBase('http://a.b/manifest.json'), '');
eq(S.addonBase('javascript:alert(1)'), '');
eq(S.keyOf({type: 'tv', id: '1399', season: 1, episode: 3}), 'tv:1399:1:3');
eq(S.keyOf({type: 'movie', id: '603'}), 'movie:603');
eq([S.quality('Film.WEB-DL.720p'), S.quality('x'), S.sizeBytes('💾 700 MB'), S.sizeText(1610612736)], [720, 0, 734003200, '1.5 GB']);
// 5.1: the recommendation number (recOf) and the order it gives
const yes = (c, m) => { assert.ok(c, m); n++; };
const row = (label, o) => Object.assign({label, quality: S.quality(label), lang: '', size: 2e9, status: 'direct'}, o || {});
const good = S.recOf(row('Film.2020.1080p.WEB-DL.x264.AAC.mp4', {lang: 'he', probe: {ok: true, mbit: 40, verdict: {play: 'yes'}}}), 'he', 0);
yes(good.pct >= 90 && good.tier === 'top' && good.flags.includes('tested'), 'tested, fast, plays here, wanted language: highly recommended (' + good.pct + ')');
const untested = S.recOf(row('Film.2020.1080p.WEB-DL.x264.AAC.mp4', {lang: 'he'}), 'he', 0);
yes(untested.pct <= 60 && untested.flags.includes('untested'), 'not tested: at most 60 (' + untested.pct + ')');
eq(S.recOf(row('x.1080p.mp4', {dead: true}), '', 0).pct, 0, 'a dead link');
eq(S.recOf(row('x.1080p.mp4', {probe: {ok: false}}), '', 0).pct, 0, 'a link that failed its test');
const cached = S.recOf(row('Film.1080p.mkv', {status: 'cached'}), '', 0), rdLater = S.recOf(row('Film.1080p.mkv', {status: 'rd'}), '', 0);
yes(cached.pct > rdLater.pct && cached.flags.includes('cached'), 'a cached file is above one Real-Debrid must download first');
yes(S.recOf(row('Film.1080p.mkv', {status: 'torrent'}), '', 0).pct <= 30, 'what cannot play here is at the bottom');
const hard = S.recOf(row('Film.2160p.HEVC.DTS.mkv', {probe: {ok: true, mbit: 80, verdict: {play: 'no', why: 'video'}}}), '', 0);
const easy = S.recOf(row('Film.1080p.x264.AAC.mp4', {probe: {ok: true, mbit: 80, verdict: {play: 'yes'}}}), '', 0);
yes(easy.pct > hard.pct, 'a file this browser plays itself is above one that needs the built-in engine');
// a weak line: 4 Mbit/s measured last time
const slow4k = S.recOf(row('Film.2160p.x264.mp4', {probe: {ok: true, mbit: 60, verdict: {play: 'yes'}}}), '', 4e6);
const slow720 = S.recOf(row('Film.720p.x264.mp4', {probe: {ok: true, mbit: 60, verdict: {play: 'yes'}}}), '', 4e6);
yes(slow720.pct > slow4k.pct, 'on a weak connection the lighter picture is recommended more (' + slow720.pct + ' > ' + slow4k.pct + ')');
const fast4k = S.recOf(row('Film.2160p.x264.mp4', {probe: {ok: true, mbit: 60, verdict: {play: 'yes'}}}), '', 80e6);
const fast720 = S.recOf(row('Film.720p.x264.mp4', {probe: {ok: true, mbit: 60, verdict: {play: 'yes'}}}), '', 80e6);
yes(fast4k.pct >= fast720.pct, 'on a fast one the sharper picture is not behind');
const sorted = S.sortRows([row('C.720p.mp4'), row('A.1080p.mp4', {probe: {ok: true, mbit: 30, verdict: {play: 'yes'}}}), row('D.1080p.mp4', {dead: true}),
  row('B.1080p.mp4', {status: 'cached'})], '');
eq(sorted.map((r) => r.label[0]).join(''), 'ABCD', 'the list: tested and recommended first, dead last');
yes(sorted.every((r) => r.rec && typeof r.rec.pct === 'number'), 'every row carries its number');
// 6.1.3: one list over all sources, smooth-now first; filter by source
const big = row('A.2160p.HEVC.mkv', {group: 'tgsearch', status: 'tg', size: 40e9, probe: {ok: true, mbit: 20, verdict: {play: 'yes'}}});
const sure = row('B.1080p.mp4', {group: 'rd', status: 'cached', size: 3e9});
const dead = row('C.720p.mp4', {group: 'addons', probe: {ok: false}});
const best = S.bestRows([big, dead, sure], '', 30e6, 6000);
eq(best.map((r) => r.label[0]).join(''), 'BAC', 'a ready link the line carries beats a tested 4K that is too heavy; dead last');
yes(best[0].rec.safe && !best[1].rec.safe, 'safe flag');
yes(S.needMbit({size: 3e9}, 6000) > 4 && S.needMbit({quality: 2160}, 0) === 18, 'need from size and length, else from quality');
eq(S.onlyKinds([big, sure, dead], ['rd']).map((r) => r.label[0]).join(''), 'AC', 'a hidden source is left out');
eq(S.onlyKinds([big], ['tgsearch']).length, 1, 'hiding everything shows everything');
yes(!S.recOf(row('slow.1080p.mp4', {status: 'cached', size: 4e9}), '', 3e6, 6000).safe, 'a connection slower than the file needs: not safe');
eq([S.streamsOf({streams: {a: 1}}), S.streamsOf(null), S.streamsOf({}), S.streamsOf({streams: [1]})], [[], [], [], [1]], '6.2.1: streams that are not a list');
// 6.7.3: the link list under the hand - keys, the row that keeps the focus / the scroll position, the tap guard
{
  // keys: row by row, no wrap (-1 = the page's own focus moving takes over at the ends), Home / End, pages clamped
  eq([S.listStep(0, 150, 'ArrowDown'), S.listStep(148, 150, 'ArrowDown'), S.listStep(149, 150, 'ArrowDown')], [1, 149, -1], 'Down: the next row, nothing after the last');
  eq([S.listStep(5, 150, 'ArrowUp'), S.listStep(0, 150, 'ArrowUp')], [4, -1], 'Up: the row before, nothing before the first');
  eq([S.listStep(77, 150, 'Home'), S.listStep(77, 150, 'End'), S.listStep(0, 1, 'End'), S.listStep(0, 1, 'Home')], [0, 149, 0, 0], 'Home / End');
  eq([S.listStep(10, 150, 'PageDown', 6), S.listStep(147, 150, 'PageDown', 6), S.listStep(10, 150, 'PageUp', 6), S.listStep(2, 150, 'PageUp', 6)], [16, 149, 4, 0], 'pages stop at the ends');
  eq([S.listStep(3, 10, 'PageDown'), S.listStep(3, 10, 'PageDown', 0), S.listStep(3, 10, 'PageDown', 2.9)], [4, 4, 5], 'a page is at least one row, whole rows');
  eq([S.listStep(3, 10, 'ArrowLeft'), S.listStep(3, 10, 'Enter'), S.listStep(-1, 10, 'ArrowDown'), S.listStep(10, 10, 'ArrowUp'), S.listStep(0, 0, 'Home')], [-1, -1, -1, -1, -1], 'other keys, no row, an empty list: not ours');
  let at = 0;
  for (let i = 0; i < 149; i++) at = S.listStep(at, 150, 'ArrowDown');
  eq(at, 149, '150 rows are walked one by one');

  // the row that stands in after a redraw
  eq(S.nearKey(['a', 'b', 'c'], 'b', ['a', 'b', 'c', 'd']), 'b', 'the row stayed: itself (rows that arrive change nothing)');
  eq(S.nearKey(['a', 'b', 'c', 'd'], 'b', ['a', 'c', 'd']), 'c', 'the row left: the next one of the old order');
  eq(S.nearKey(['a', 'b', 'c', 'd'], 'c', ['a', 'b']), 'b', 'nothing after it stayed: the one before');
  eq(S.nearKey(['a', 'b', 'c', 'd'], 'b', ['d', 'a']), 'd', 'the order of the new list does not matter, the old one does');
  eq([S.nearKey(['a', 'b'], 'b', ['x', 'y']), S.nearKey(['a'], 'zz', ['x']), S.nearKey(['a'], 'a', []), S.nearKey(null, 'a', ['q'])], ['x', 'x', null, 'q'], 'a new list: its first row; an empty one: none');

  // the row that holds the scroll position: under the pointer / focused when on the screen, else the middle one
  const boxes = [];
  for (let i = 0; i < 150; i++) boxes.push({top: -1000 + i * 100, bottom: -1000 + i * 100 + 90});       // rows 10..15 are on a 0..600 screen
  eq(S.anchorAt(boxes, 0, 600, 12), 12, 'the preferred row is on the screen: that one');
  eq(S.anchorAt(boxes, 0, 600, 80), 13, 'the preferred row is off the screen: the row in the middle');
  eq(S.anchorAt(boxes, 0, 600, -1), 13, 'no preferred row: the row in the middle');
  eq(S.anchorAt(boxes, 95, 600, -1), 13, 'under a sticky header the band is shorter, the middle moves with it');
  eq(S.anchorAt([{top: 10, bottom: 100}, {top: 110, bottom: 200}, {top: 400, bottom: 500}], 0, 600, -1), 0, 'the middle falls in a gap: the first row on the screen');
  eq(S.anchorAt([{top: 10, bottom: 100}, {top: 500, bottom: 590}], 0, 600, -1), 0, 'no row at the middle: the first one on the screen');
  eq([S.anchorAt(boxes, 20000, 20600, 3), S.anchorAt([], 0, 600, 0), S.anchorAt(boxes, 0, 600, 999)], [-1, -1, 13], 'nothing on the screen / no rows / a bad index');

  // the tap guard: a row that jumped by a good part of its height does not take a tap for a moment
  yes(!S.rowJumped(120, 22) && !S.rowJumped(120, -40) && S.rowJumped(120, 60) && S.rowJumped(120, -123), 'one more line of badges is not a jump, half a row is');
  yes(!S.rowJumped(20, 12) && S.rowJumped(20, 17) && !S.rowJumped(0, 0) && !S.rowJumped(100, NaN), 'short rows: 16 px at least');
  eq([S.tapTooSoon(1000, 1000), S.tapTooSoon(1000, 1399), S.tapTooSoon(1000, 1400), S.tapTooSoon(0, 5000), S.tapTooSoon(undefined, 5000)], [true, true, false, false, false], 'ignored for TAP_GUARD_MS only');
  yes(!S.tapTooSoon(5000, 1000), 'a clock that went back does not block taps');
  eq(S.TAP_GUARD_MS, 400);
}
// 6.7.4: the keys of the link list - two different links that have only a name are two rows; the same link twice is one
{
  const a = {group: 'ia', from: 'Internet Archive', label: 'Night of the Living Dead', size: 0, open() {}};
  const b = {group: 'ia', from: 'Internet Archive', label: 'Night of the Living Dead', size: 0, open() {}};
  const c = {group: 'ia', from: 'Internet Archive', label: 'Night of the Living Dead', size: 0, open() {}};
  const [rows, keys] = S.frozenOrder([], [a, b, c]);
  eq([rows.length, new Set(keys).size, rows[0] === a, rows[1] === b, rows[2] === c], [3, 3, true, true, true], 'three items with the same title: three rows, three keys');
  eq([S.rowKey(a), S.rowKey(b), S.rowKey(c)], keys, 'the key stays on the row (the element, the link test and the focus find it again)');
  const [rows2, keys2] = S.frozenOrder(keys, [c, b, a]);
  eq([rows2[0] === a, rows2[1] === b, rows2[2] === c, keys2], [true, true, true, keys], 'the next redraw: every row keeps its key and its place');
  const [rows3] = S.frozenOrder(keys, [a, a]);
  eq(rows3.length, 1, 'the same row twice is one row');
  const u1 = {url: 'https://h.example/a.mkv', label: 'x'}, u2 = {url: 'https://h.example/a.mkv', label: 'y'};
  eq(S.frozenOrder([], [u1, u2])[0].length, 1, 'the same address from two sources is still one row');
  const h1 = {hash: 'ABC', label: 'x'}, h2 = {hash: 'abc', label: 'y'};
  eq(S.frozenOrder([], [h1, h2])[0].length, 1, 'the same torrent twice is still one row');
}
console.log('t_sources OK (' + n + ' checks)');
