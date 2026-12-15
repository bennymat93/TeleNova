'use strict';
// node src/qa/web/t_sources.js - pure parts of web/sources.js (Stremio / Torrentio stream parsing, order, ids)
const assert = require('assert');
const S = require('../../../web/sources.js');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };
// 6.7.5 (review): the built-in engine on this device is the same test as compat.js supported() - WebAssembly alone is
// not enough (R1: a row is never promised to an engine that cannot run here)
{
  const keep = {A: globalThis.AudioContext, W: globalThis.webkitAudioContext, C: globalThis.TNCompat, B: globalThis.BigInt};
  delete globalThis.TNCompat; delete globalThis.AudioContext; delete globalThis.webkitAudioContext;
  ok(typeof WebAssembly === 'object' && S.engineHere() === false, 'engineHere: WebAssembly without a sound context is not an engine');
  globalThis.webkitAudioContext = function () {};
  ok(S.engineHere() === true, 'engineHere: WebAssembly + BigInt + a sound context');
  globalThis.BigInt = undefined;
  ok(S.engineHere() === false, 'engineHere: no BigInt (Safari 11-13, old TV browsers): no engine');
  globalThis.BigInt = keep.B;
  globalThis.TNCompat = {supported: () => false};
  ok(S.engineHere() === false, 'engineHere: compat.js itself is asked when it is loaded');
  globalThis.TNCompat = {supported: () => { throw new Error('x'); }};
  ok(S.engineHere() === true, 'engineHere: a broken answer falls back to the checks');
  delete globalThis.TNCompat; delete globalThis.webkitAudioContext;
  if (keep.A) globalThis.AudioContext = keep.A;
  if (keep.W) globalThis.webkitAudioContext = keep.W;
  if (keep.C) globalThis.TNCompat = keep.C;
  // a tested AVI on a device without the engine is "format" (hidden / marked with the reason), with it it is a row
  const avi = {url: 'https://h/x.avi', probe: {ok: true, sniff: {v: 2, container: 'avi', video: 'mpeg4', audio: ['mp3']}, verdict: {play: 'no', why: 'container', web: true}}};
  eq([S.unplayable(avi, {engine: false}), S.unplayable(avi, {engine: true})], ['format', ''], 'unplayable: an engine-only file needs the engine');
}
// 6.7.5 (review): a YouTube / Dailymotion row plays under the film's resume key only when it is the film itself
{
  const q = {id: 7, type: 'movie', title: 'Film', runtime: 100};
  eq([S.embedIsFilm({yt: 'a', dur: '1:35:00', why: []}, q), S.embedIsFilm({yt: 'a', dur: '1:35:00'}, q)], [true, true], 'embedIsFilm: clean and the right length');
  eq(S.embedIsFilm({yt: 'a', dur: '2:30', why: []}, q), false, 'embedIsFilm: a clip of 2:30 is not the film');
  eq(S.embedIsFilm({yt: 'a', dur: '1:35:00', why: ['trailer']}, q), false, 'embedIsFilm: a row judged as a trailer');
  eq(S.embedIsFilm({yt: 'a', dur: '1:35:00', why: ['duration']}, q), false, 'embedIsFilm: a row judged as the wrong length');
  eq(S.embedIsFilm({yt: 'a', dur: '', why: []}, q), false, 'embedIsFilm: an unknown length is not taken for the film');
  eq(S.embedIsFilm({yt: 'a', dur: '1:35:00', why: []}, {id: 7, title: 'Film'}), false, 'embedIsFilm: the film\'s length is unknown');
  eq([S.embedIsFilm(null, null), S.embedIsFilm({dur: '1:35:00', why: ['cam']}, q)], [false, true], 'embedIsFilm: nothing; a "cam" mark alone does not make it another work');
}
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
// 10.0.5: Comet / MediaFusion / StremThru mark a cached row with a lightning bolt, an uncached one with a down arrow
const cmt = (name) => S.parseStream({name, title: 'Film.2020.1080p.mkv', url: 'https://comet.test/cfg/playback/' + 'a'.repeat(40) + '/0/n/n/n'}, 'Comet');
eq([cmt('[RD⚡] Comet\n1080p').status, cmt('[RD ⚡] StremThru Torz').status, cmt('MediaFusion | RD ⚡️ 1080p').status, cmt('[RD C] Comet').status], ['cached', 'cached', 'cached', 'cached'], 'RD with a lightning bolt = cached');
eq([cmt('[RD⬇️] Comet\n1080p').status, cmt('[RD ⏳] Comet').status, cmt('[RD download] Torrentio').status], ['rd', 'rd', 'rd'], 'RD with a down arrow / hourglass = not cached');
ok(cmt('[RD⚡] Comet').rd === true && cmt('[RD+] Torrentio').rd === true, 'a cached RD row stays an RD row (rdFlagged)');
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

// ==================================================================== 6.7.5
// YouTube / Dailymotion rows play in the official embedded players inside our player (the embed contract)
{
  eq([S.dmId('https://www.dailymotion.com/video/x8abc'), S.dmId('https://dailymotion.com/video/x8abc_some-title'), S.dmId('https://www.dailymotion.com/embed/video/x8abc?autoplay=1'), S.dmId('https://dai.ly/x8abc')],
    ['x8abc', 'x8abc', 'x8abc', 'x8abc'], 'dmId: page, old page form, embed, short link');
  eq([S.dmId('http://www.dailymotion.com/video/x8abc'), S.dmId('https://evil.example/dailymotion.com/video/x8abc'), S.dmId('https://www.dailymotion.com/playlist/x1'), S.dmId(''), S.dmId(null)], ['', '', '', '', ''], 'dmId: https only, the real host only, a video only');
  eq(S.embedOf({yt: 'dQw4w9WgXcQ'}), {kind: 'youtube', id: 'dQw4w9WgXcQ'});
  eq(S.embedOf({dm: 'x8abc'}), {kind: 'dailymotion', id: 'x8abc'});
  eq(S.embedOf({ext: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'}), {kind: 'youtube', id: 'dQw4w9WgXcQ'}, 'a row that only has the page address');
  eq(S.embedOf({url: 'https://youtu.be/dQw4w9WgXcQ'}), {kind: 'youtube', id: 'dQw4w9WgXcQ'});
  eq(S.embedOf({ext: 'https://www.dailymotion.com/video/x8abc'}), {kind: 'dailymotion', id: 'x8abc'});
  eq(S.embedOf({embed: {kind: 'youtube', id: 'abcdefghijk'}, url: 'https://cdn.example/a.mp4'}), {kind: 'youtube', id: 'abcdefghijk'}, 'a row that says so itself');
  eq([S.embedOf({url: 'https://cdn.example/a.mp4'}), S.embedOf({ext: 'https://vimeo.com/1'}), S.embedOf({}), S.embedOf(null)], [null, null, null, null], 'anything else is not an embed');
  // window.TNEmbed.can, when the embed script is loaded, is asked first
  const can = (u) => (/special/.test(u) ? {kind: 'dailymotion', id: 'k1'} : null);
  eq(S.embedOf({ext: 'https://x.example/special'}, can), {kind: 'dailymotion', id: 'k1'}, 'TNEmbed.can decides when it knows the address');
  eq(S.embedOf({ext: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'}, can), {kind: 'youtube', id: 'dQw4w9WgXcQ'}, 'what it does not know is still read here');
  eq(S.embedOf({ext: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'}, () => { throw new Error('x'); }).kind, 'youtube', 'a can() that throws changes nothing');
  eq([S.rowKey({dm: 'x8abc'}), S.rowKey({yt: 'dQw4w9WgXcQ'})], ['dm:x8abc', 'yt:dQw4w9WgXcQ'], 'one key per embedded video');
  ok(S.recOf({status: 'dm', label: 'x'}, '', 0).pct === S.recOf({status: 'yt', label: 'x'}, '', 0).pct && S.recOf({status: 'dm', label: 'x'}, '', 0).pct > S.recOf({status: 'external', label: 'x'}, '', 0).pct, 'a Dailymotion row is rated as a YouTube one, above a page link');
}
// R1: a row no engine of this device can play says why (it is hidden with the reason, and a click explains)
{
  const env = {engine: true, caps: null};
  const U = (r, e) => S.unplayable(r, e || env);
  eq(U({tg: {chat_id: 1, msg_id: 2}, label: 'Film.mkv'}), '', 'a Telegram file');
  eq(U({url: 'https://cdn.example/a.mkv', label: 'a.mkv'}), '', 'an address');
  eq(U({hash: 'a'.repeat(40), label: 'x'}), '', 'a torrent (Real-Debrid; "needs RD" is its own reason)');
  eq(U({open: () => 1, label: 'archive item'}), '', 'a row with its own way to start (Internet Archive)');
  eq(U({yt: 'dQw4w9WgXcQ'}), '', 'YouTube: the embed');
  eq(U({dm: 'x8abc'}), '', 'Dailymotion: the embed');
  eq(U({ext: 'https://www.dailymotion.com/video/x8abc', status: 'external'}), '', 'a Dailymotion page address is an embed row');
  eq(U({ext: 'https://some.site/watch/1', status: 'external', label: 'x'}), 'external', 'only a page on another site');
  eq(U({label: 'x', status: 'external'}), 'noplay', 'nothing to start');
  eq(U(null), 'noplay');
  eq([U({kind: 'app', svc: {name: 'Netflix'}}), U({badge: 'info', label: 'x'})], ['', ''], 'an app / information row is not a link: never "unplayable"');
  // by the file's first bytes, once tested
  const pr = (container, video, audio) => ({ok: true, sniff: {v: 2, container, video: video || '', audio: audio || [], subs: false, he: false}});
  eq(U({url: 'https://c.example/a', probe: pr('asf')}), 'format', 'ASF / WMV: no engine in a browser');
  eq(U({url: 'https://c.example/a', probe: pr('rm')}), 'format', 'RealMedia');
  eq(U({url: 'https://c.example/a', probe: pr('mpegvideo')}), 'format', 'a raw MPEG video stream');
  eq(U({url: 'https://c.example/a', probe: pr('avi', 'mpeg4', ['mp3'])}), '', 'AVI: the compatibility engine plays it');
  eq(U({url: 'https://c.example/a', probe: pr('avi', 'mpeg4', ['mp3'])}, {engine: false}), 'format', 'AVI on a device without the engine (no WebAssembly)');
  eq(U({url: 'https://c.example/a', probe: pr('mkv', 'hevc', ['ac3'])}, {engine: false}), 'format', 'HEVC / AC3 without the engine and without native support');
  eq(U({url: 'https://c.example/a', probe: pr('mp3')}, {engine: false}), '', 'a sound file plays natively');
  eq(U({url: 'https://c.example/a', probe: pr('asf')}, {engine: true, caps: ['asf', 'mkv']}), '', 'a native shell player that takes ASF');
  eq(U({url: 'https://c.example/a.wmv', label: 'a.wmv', probe: pr('mp4', 'h264', ['aac'])}, {engine: true, canType: () => true}), '', 'the first bytes win over the name');
  // by the name, before any test
  for (const name of ['Film.2001.wmv', 'Film.ASF', 'old.rm', 'old.RMVB']) eq(U({tg: {chat_id: 1, msg_id: 2}, label: name}), 'format', name + ': no engine, by its name');
  eq(U({tg: {chat_id: 1, msg_id: 2}, file: 'Film.wmv', label: 'Film'}), 'format', 'the file name is read before the label');
  eq(U({url: 'https://c.example/x', label: 'Film.wmv'}, {engine: true, caps: ['asf']}), '', 'the shell player takes it');
  eq(U({url: 'https://c.example/x', label: 'Film.wmv.mkv'}), '', 'only the real extension counts');
  // judge(): the device reason joins the others; HARD_WHY marks the ones that hide a row whatever the settings
  const j = S.judge({label: 'Film 2020', ext: 'https://some.site/x', status: 'external', group: 'addons'}, {title: 'Film', year: '2020'}, {rdOn: true, device: (x) => U(x)});
  eq(j, ['external'], 'judge: the device reason');
  eq(S.judge({label: 'Film 2020 1080p', url: 'https://c.example/a.mkv', group: 'addons'}, {title: 'Film', year: '2020'}, {rdOn: true, device: (x) => U(x)}), [], 'judge: a playable row has no reason');
  eq(S.judge({label: 'Film 2020', group: 'addons', url: 'https://c.example/a'}, {title: 'Film'}, {rdOn: true}), [], 'judge without a device check is as before');
  eq([!!S.HARD_WHY.external, !!S.HARD_WHY.format, !!S.HARD_WHY.noplay, !!S.HARD_WHY.cam, !!S.HARD_WHY.needrd], [true, true, true, false, false], 'only "nothing here plays it" is a hard reason');
  // the recommendation: what nothing plays is worth less than what the engine plays
  const no0 = S.recOf({status: 'direct', label: 'a', probe: {ok: true, verdict: {play: 'no', why: 'container', web: false}}}, '', 0).pct;
  const no8 = S.recOf({status: 'direct', label: 'a', probe: {ok: true, verdict: {play: 'no', why: 'container', web: true}}}, '', 0).pct;
  const no8b = S.recOf({status: 'direct', label: 'a', probe: {ok: true, verdict: {play: 'no', why: 'container'}}}, '', 0).pct;
  ok(no0 < no8 && no8 === no8b, 'recOf: web:false is below "the engine plays it"; a missing web reads as true');
}

// ---------------------------------------------------------------- the page part: play() and the list, against a fake page
const fs = require('fs'), path = require('path'), vm = require('vm');
function page(o) {
  o = o || {};
  const store = {}, cfg = Object.assign({}, o.cfg), providers = {}, said = [], opened = [], modals = [], winOpen = [];
  const TN = {
    i18n: {add() {}}, t: (k, ...a) => [k].concat(a).join('|'), esc: (s) => String(s), lang: () => 'en',
    get: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), put: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
    settings: {get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; }},
    registerProvider(name, impl) { providers[name] = impl; }, provider: async (name) => providers[name] || null,
    providers: async (kind) => Object.keys(providers).map((k) => Object.assign({name: k}, providers[k])).filter((p) => (p.kinds || []).includes(kind)),
    addTitleAction() {}, addHistoryHandler() {}, hasTmdbKey: () => false, archive: async () => [],
    modal(h) { modals.push(h); }, toast(m) { said.push(m); }, button: () => ({}),
  };
  const sb = {TN, fetch: o.fetch || (() => Promise.reject(new TypeError('offline'))), AbortController, setTimeout, clearTimeout, URL, URLSearchParams, Promise, Date, console,
    document: {createElement: () => ({canPlayType: (m) => (/avc1|mp4a|matroska|vp9|webm/.test(m) ? 'probably' : '')}), getElementById: () => null},
    navigator: {onLine: true, userAgent: o.ua || 'node'}, WebAssembly, BigInt, AudioContext: function () {},
    open: (u) => { winOpen.push(u); return null; }};
  sb.self = sb; sb.window = sb;
  Object.assign(sb, o.globals);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'sources.js'), 'utf8'), sb, {filename: 'sources.js'});
  providers.player = {kinds: ['service'], open: async (x) => { opened.push(x); return {close() {}}; }};
  return {SRC: providers.sources, providers, store, cfg, said, opened, modals, winOpen, sb, TN};
}
const plain = (x) => JSON.parse(JSON.stringify(x));
const resp = (o) => ({ok: o.status >= 200 && o.status < 300, status: o.status, url: o.final || o.url, headers: {get: (h) => (o.headers || {})[h.toLowerCase()] || null}, body: null,
  arrayBuffer: async () => (o.bytes || new Uint8Array(0)).buffer});
const head = (text, magic) => { const b = new Uint8Array(4096); (magic || []).forEach((x, i) => { b[i] = x; }); for (let i = 0; i < text.length; i++) b[64 + i] = text.charCodeAt(i) & 255; return b; };
const MKV = [0x1a, 0x45, 0xdf, 0xa3];
const tick = () => new Promise((r) => setTimeout(r, 0));
const Q = {type: 'movie', id: 603, title: 'Film', year: '2020', runtime: 100};

(async () => {
  // ---- A3: an address starts at once; the check runs beside it and reaches the player as `pre`
  {
    const asked = [];
    let release = null;
    const gate = new Promise((r) => { release = r; });
    const net = async (url, o) => {
      asked.push({url, range: o && o.headers && o.headers.Range});
      await gate;
      return resp({status: 206, url, headers: {'content-range': 'bytes 0-131071/2147483648'}, bytes: head('matroska V_MPEGH/ISO/HEVC A_AC3', MKV)});
    };
    const marks = [], unlocked = [];
    const P = page({fetch: net, globals: {
      TNPerf: {begin: (kind, meta) => { marks.push(['begin', kind, plain(meta)]); return 7; }, mark: (st, x) => { marks.push([st, x ? plain(x) : null]); }},
      TNCompat: {unlock: () => { unlocked.push(marks.length); }}}});
    const row = {label: 'Film.2020.1080p.mkv', url: 'https://cdn.example/secret-token/film.mkv', group: 'addons', from: 'addon.example', status: 'direct', size: 2147483648};
    let quieted = 0;
    const done = P.SRC.play(row, Q, {onPlay: () => { quieted++; }});
    eq(unlocked.length, 1, 'the engine\'s sound is unlocked inside the tap (before anything is awaited)');
    await done;
    eq([P.opened.length, quieted], [1, 1], 'the player opened while the check is still on its way (nothing blocks the start)');
    const o = P.opened[0];
    ok(o.pre && typeof o.pre.then === 'function', 'pre: the running check');
    eq([o.url, o.probe, o.perf], [row.url, null, 7], 'the address, no test on record, the timer id');
    eq(asked.map((a) => a.range), ['bytes=0-131071'], 'a link never tested: one request for the first 128 KB');
    eq(marks[0], ['begin', 'link', {title: 'Film', host: 'cdn.example', from: 'addons'}], 'the timer gets the host name only - never the address');
    ok(!JSON.stringify(marks).includes('secret-token'), 'no address or token reaches the timer');
    eq(marks.slice(1).map((m) => m[0]), ['click', 'link_ready'], 'click and link_ready are marked; pre is still pending');
    release();
    const pre = plain(await o.pre);
    eq([pre.state, pre.probe.ok, pre.probe.sniff.v, pre.probe.sniff.video, pre.probe.verdict.play, pre.probe.verdict.web], ['good', true, 2, 'hevc', 'no', true], 'pre: alive, and the codec verdict in the same request');
    ok(pre.probe.at > 0, 'pre.probe says when it was made');
    eq(marks[marks.length - 1], ['pre', {x: 'good'}], 'pre is marked with its outcome');
    eq(plain(row.probe.sniff).container, 'mkv', 'what was learned stays on the row');
    eq(P.store.src_linkmem['u:' + row.url].ok, true, 'and the link is remembered as one that answers');
    ok(P.store.src_linktest['u:' + row.url] && !('verdict' in P.store.src_linktest['u:' + row.url].p), 'and in the link-test cache, without a verdict');
    // the same row again within 2 minutes: nothing is asked, the facts travel as `probe`
    asked.length = 0;
    await P.SRC.play(row, Q, {});
    const o2 = P.opened[1];
    eq([o2.pre, asked.length], [null, 0], 'a test under 2 minutes old: no check at all');
    eq([o2.probe.ok, o2.probe.sniff.container, o2.probe.verdict.play, o2.probe.at > 0], [true, 'mkv', 'no', true], 'probe: {ok, sniff, verdict, at}');
    // an older test: the 2-byte check
    row.probe.at = Date.now() - 10 * 60000;
    await P.SRC.play(row, Q, {});
    const o3 = P.opened[2];
    eq(asked.map((a) => a.range), ['bytes=0-1'], 'an older test: only the 2-byte "does it still answer"');
    eq(plain(await o3.pre), {state: 'good'});
    ok(o3.probe && o3.probe.sniff.container === 'mkv', 'the codec facts of the old test still travel');
    // the links handed to the player keep their shape (6.7.4 contract)
    eq(['next', 'online', 'judge', 'played', 'more'].map((k) => typeof o.links[k]), ['function', 'function', 'function', 'function', 'function'], 'o.links');
  }
  // ---- a stand-in video of an add-on: the player is told "bad", the link is remembered as bad
  {
    const net = async (url) => (/addon\.example/.test(url) ? resp({status: 206, url, final: 'https://addon.example/videos/removed_copyright.mp4', headers: {'content-range': 'bytes 0-131071/3000000'}, bytes: head('ftyp')})
      : resp({status: 206, url, headers: {'content-range': 'bytes 0-1/1000000000'}}));
    const P = page({fetch: net});
    const row = {label: 'Film.2020.1080p.mkv', url: 'https://addon.example/resolve/abc', group: 'addons', from: 'addon.example', status: 'cached', size: 2147483648};
    const other = {label: 'Film.2020.720p.mkv', url: 'https://cdn2.example/b.mkv', group: 'addons', from: 'other.example', status: 'direct', size: 1e9};
    await P.SRC.play(row, Q, {rows: [row, other]});
    eq(P.opened.length, 1, 'the player opens at once');
    const pre = plain(await P.opened[0].pre);
    eq([pre.state, pre.why], ['bad', 'placeholder'], 'pre: bad, a stand-in video');
    eq([P.store.src_linkmem['u:' + row.url].ok, P.store.src_linkmem['u:' + row.url].why], [false, 'placeholder'], 'remembered as a bad link');
    eq(plain(row.probe).ok, false, 'the row shows as dead');
    // the player then asks for the next link: the other row, with what is known of it
    const nx = await P.opened[0].links.next('placeholder', {});
    eq([nx.url, nx.pre, nx.probe, nx.n], [other.url, null, null, 2], 'links.next: the next row; a chained link carries probe / pre / perf too');
    ok('perf' in nx, 'the timer id travels with a chained link');
  }
  // ---- a link that does not answer for this page (no CORS): unknown, never "bad"
  {
    const net = async (url, o) => { if (o && o.mode === 'no-cors') return resp({status: 0, url}); throw new TypeError('cors'); };
    const P = page({fetch: net});
    const row = {label: 'Film.mp4', url: 'https://nocors.example/a.mp4', group: 'ia', status: 'direct', size: 5e8};
    await P.SRC.play(row, Q, {});
    const pre = plain(await P.opened[0].pre);
    eq([pre.state, pre.probe.ok, pre.probe.sniff], ['unknown', null, null], 'no CORS: unknown; the player\'s own nets decide');
    ok(!P.store.src_linkmem, 'nothing is remembered about it');
  }
  // ---- a Telegram file and an HLS list: no check
  {
    const P = page({});
    await P.SRC.play({label: 'Film.mkv', tg: {chat_id: -1001, msg_id: 5}, status: 'tg', size: 1e9}, Q, {});
    eq([P.opened[0].pre, P.opened[0].tg.msg_id, P.opened[0].url], [null, 5, ''], 'Telegram: pre is null');
    await P.SRC.play({label: 'Live', url: 'https://cdn.example/x/index.m3u8?t=1', status: 'direct'}, Q, {});
    eq(P.opened[1].pre, null, 'HLS: pre is null');
  }
  // ---- R2: YouTube / Dailymotion open in OUR player as an embed; nothing is opened outside
  {
    const ytPlayed = [];
    const P = page({cfg: {dm_player_id: 'x1abc'}});          // (6.7.6: Dailymotion plays only with a Player ID)
    P.providers.yt = {kinds: ['source'], play: (v) => ytPlayed.push(v)};
    await P.SRC.play({label: 'Film - full movie', yt: 'dQw4w9WgXcQ', status: 'yt', group: 'yt', dur: '1:38:00', why: [], open: () => { throw new Error('the old YouTube sheet'); }}, Q, {});
    eq(plain(P.opened[0].embed), {kind: 'youtube', id: 'dQw4w9WgXcQ'}, 'a YouTube row: player.open({embed})');
    eq([P.opened[0].url, P.opened[0].resumeKey, P.opened[0].title, typeof P.opened[0].back, ytPlayed.length], ['', 'movie:603', 'Film', 'function', 0], 'under the title\'s own resume key, in our player (not the YouTube sheet)');
    eq(typeof P.opened[0].links.next, 'function', 'an embed that fails can move to the next link like any other');
    await P.SRC.play({label: 'Film on DM', dm: 'x8abc', status: 'dm', group: 'dm'}, {title: 'Film'}, {});
    eq([plain(P.opened[1].embed), P.opened[1].resumeKey], [{kind: 'dailymotion', id: 'x8abc'}, 'dm:x8abc'], 'a Dailymotion row: the embed, its own resume key when the title has none');
    await P.SRC.play({label: 'clip', ext: 'https://www.dailymotion.com/video/x9zzz', status: 'external'}, {title: 'Film'}, {});
    eq(plain(P.opened[2].embed), {kind: 'dailymotion', id: 'x9zzz'}, 'a row that only has the page address still plays as an embed');
    // 6.7.5 (review): a row that is not known to be the film (a clip, a trailer shown through "show hidden", no
    // length) keeps its own place: it never moves or overwrites the film's resume point and history entry
    await P.SRC.play({label: 'Film - trailer', yt: 'aaaaaaaaaaa', status: 'yt', group: 'yt', dur: '2:10', why: ['trailer', 'duration']}, Q, {});
    eq([P.opened[3].resumeKey, P.opened[3].history, P.opened[3].title], ['yt:aaaaaaaaaaa', null, 'Film - trailer'], 'a trailer row of a film: its own resume key, no film history entry');
    await P.SRC.play({label: 'Film (?)', dm: 'x8nolen', status: 'dm', group: 'dm', why: []}, Q, {});
    eq([P.opened[4].resumeKey, P.opened[4].history], ['dm:x8nolen', null], 'a row of unknown length: its own key too');
    eq(P.opened[0].history && P.opened[0].history.key, 'movie:603', '(the film itself keeps the film history entry)');
    eq(P.winOpen, [], 'window.open was never called');
    // with the embed script loaded, TNEmbed.can is asked
    const P2 = page({globals: {TNEmbed: {can: (u) => (/special/.test(String(u)) ? {kind: 'youtube', id: 'AAAAAAAAAAA'} : null)}}});
    await P2.SRC.play({label: 'x', url: 'https://x.example/special', status: 'direct'}, {title: 'Film'}, {});
    eq(plain(P2.opened[0].embed), {kind: 'youtube', id: 'AAAAAAAAAAA'}, 'window.TNEmbed.can is used when present');
    // the player module did not load: YouTube's own embed sheet inside the app, or one clear line - never a new tab
    const P3 = page({cfg: {dm_player_id: 'x1abc'}});
    P3.providers.yt = {play: (v) => ytPlayed.push(v)};
    P3.providers.player = null;
    await P3.SRC.play({label: 'Film', yt: 'dQw4w9WgXcQ', status: 'yt'}, Q, {});
    eq([ytPlayed.length, ytPlayed[0].id, P3.winOpen.length], [1, 'dQw4w9WgXcQ', 0], 'no player module: the in-app YouTube sheet');
    await P3.SRC.play({label: 'Film', dm: 'x8abc', status: 'dm'}, Q, {});
    eq([P3.said, P3.winOpen.length], [['src_no_embed'], 0], 'no player module, Dailymotion: a clear message, nothing opens');
  }
  // ---- R1 + R3: a row nothing here can play explains itself; an app row never leaves the page in a browser
  {
    const P = page({});
    let quieted = 0;
    await P.SRC.play({label: 'Film', ext: 'https://some.site/watch/1', status: 'external'}, Q, {onPlay: () => { quieted++; }});
    await P.SRC.play({label: 'Film.2001.wmv', tg: {chat_id: 1, msg_id: 2}, status: 'tg'}, Q, {});
    await P.SRC.play({label: 'x', status: 'external'}, Q, {});
    eq(P.said, ['src_no_external', 'src_no_format', 'src_no_noplay'], 'a page-only link, a WMV, an empty row: each says why');
    eq([P.opened.length, P.winOpen.length, quieted], [0, 0, 0], 'no player, no new tab, and the sheet keeps running');
    const apps = [];
    P.providers.watch = {openApp: (svc, title) => { apps.push([svc.name, title]); return 'web'; }};
    await P.SRC.play({kind: 'app', badge: 'app', svc: {name: 'Netflix', web: 'https://www.netflix.com'}, label: 'Netflix', ext: 'https://www.netflix.com'}, Q, {});
    eq([P.said[3], apps.length, P.opened.length, P.winOpen.length], ['src_app_info|Netflix', 0, 0, 0], 'a plain browser: "available on Netflix" - information, nothing opens');
    // inside the apps the in-app official player is used as before (watch.openApp, untouched)
    const A = page({globals: {TNShell: {intents: true}}});
    A.providers.watch = {openApp: (svc, title) => { apps.push([svc.name, title]); return 'web'; }};
    await A.SRC.play({kind: 'app', badge: 'app', svc: {name: 'Netflix'}, label: 'Netflix'}, Q, {});
    eq([apps, A.said, A.opened.length], [[['Netflix', 'Film']], [], 0], 'in the app shell: watch.openApp');
    eq([P.SRC.inShell(), A.SRC.inShell(), page({ua: 'Mozilla/5.0 BNStream/6.7'}).SRC.inShell()], [false, true, true], 'inShell');
  }
  // ---- the list: unplayable rows are hidden with the reason, whatever "only good links" says
  {
    const dmApi = async (url) => (/api\.dailymotion\.com/.test(url) ? {ok: true, status: 200, json: async () => ({list: [{id: 'x8abc', title: 'Film 2020 on DM', duration: 6000}]})} : Promise.reject(new TypeError('offline')));
    for (const onlygood of [true, false]) {
      const P = page({fetch: dmApi, cfg: {sources_onlygood: onlygood, sources_autotest: false, dm_player_id: 'x1abc'}});
      P.providers.addonx = {kinds: ['source'], label: 'Addon X', sources: async () => [
        {label: 'Film.2020.1080p.WEB.mkv', url: 'https://cdn.example/a.mkv', quality: 1080, size: 2e9},
        {label: 'Film 2020 page', ext: 'https://some.site/watch/1'},
        {label: 'Film.2020.DVDRip.wmv', url: 'https://cdn.example/b.wmv', size: 7e8},
        {label: 'Film 2020 - full movie', ext: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', size: 0, open: () => 0}]};
      const out = await P.SRC.find({type: 'movie', title: 'Film', year: '2020'}, {});
      const all = [].concat(...Object.keys(out.groups).map((g) => out.groups[g]));
      const by = (re) => all.find((r) => re.test(r.label));
      eq([by(/full movie/).yt, by(/full movie/).status, by(/full movie/).ext], ['dQw4w9WgXcQ', 'yt', ''], 'find: a YouTube page address becomes a YouTube row');
      eq([by(/on DM/).dm, by(/on DM/).status, by(/on DM/).ext], ['x8abc', 'dm', ''], 'find: a Dailymotion row carries the video id, no page to open');
      eq(by(/page/).status, 'external', 'find: a row with only a page is marked as such');
      const ar = P.SRC.arrange(out, false);
      const shown = [].concat(...ar.groups.map((g) => g.rows)).map((r) => r.label);
      eq(shown.sort(), ['Film 2020 - full movie', 'Film 2020 on DM', 'Film.2020.1080p.WEB.mkv'], 'onlygood=' + onlygood + ': the page-only row and the WMV are hidden; YouTube / Dailymotion stay');
      eq([ar.hidden, plain(ar.why)], [2, {external: 1, format: 1}], 'they are counted under "show hidden", each with its reason');
      const ar2 = P.SRC.arrange(out, true);
      const shown2 = [].concat(...ar2.groups.map((g) => g.rows));
      eq([shown2.length, ar2.hidden, ar2.cant], [5, 0, 2], '"show hidden": every row, two of them marked as not playable here');
      eq(plain(shown2.find((r) => /page/.test(r.label)).why), ['external'], 'the row carries its reason (drawn as a badge)');
      eq(plain(shown2.find((r) => /wmv/.test(r.label)).why), ['format']);
    }
    // when nothing at all can play, the list is empty (with "show hidden"), not a list of dead clicks
    const P = page({cfg: {sources_onlygood: true}});
    P.providers.addonx = {kinds: ['source'], label: 'Addon X', sources: async () => [{label: 'Film 2020 page', ext: 'https://some.site/watch/1'}]};
    const out = await P.SRC.find({type: 'tv', title: 'Film', season: 1, episode: 1}, {});
    const ar = P.SRC.arrange(out, false);
    eq([ar.groups.length, ar.hidden], [0, 1], 'only unplayable rows: none is shown');
  }
  // ---- 11.0.2 (all sources): every source starts for a film AND an episode; the episode forms reach DM / IA; a skipped source says why
  for (const ep of [false, true]) {
    const dmTerms = [], iaTerms = [], started = [];
    const fetchF = async (url) => {
      if (/api\.dailymotion\.com/.test(url)) { dmTerms.push(decodeURIComponent(url.split('search=')[1])); return {ok: true, status: 200, json: async () => ({list: [{id: 'x' + dmTerms.length, title: 'Film', duration: 3000}]})}; }
      return Promise.reject(new TypeError('offline'));
    };
    const P = page({fetch: fetchF, cfg: {sources_autotest: false}});
    P.providers.srcA = {kinds: ['source'], label: 'A', sources: async (q) => { started.push(['A', q.season]); return []; }};
    P.providers.srcSkip = {kinds: ['source'], label: 'Skip', sources: async () => { const e = new Error('x'); e.code = 'SKIP_RD_NO_TOKEN'; throw e; }};
    P.TN.archive = async (o) => { iaTerms.push(o.q); return []; };
    const req = ep ? {type: 'tv', title: 'Film', season: 2, episode: 5} : {type: 'movie', title: 'Film', year: '2020'};
    const out = await P.SRC.find(req, {});
    eq(started.length, 1, (ep ? 'episode' : 'film') + ': a registered source is started');
    ok(dmTerms.length >= 1 && iaTerms.length >= 1, (ep ? 'episode' : 'film') + ': Dailymotion and Internet Archive are both searched');
    if (ep) ok(dmTerms.some((x) => /s02e05/i.test(x)) && iaTerms.some((x) => /s02e05/i.test(x)), 'episode: SxxEyy form is searched on DM and IA');
    ok((out.skipped || []).some((k) => k.why === 'rd_no_token'), 'a skipped source is listed with its reason, not dropped');
    ok((out.skipped || []).some((k) => k.group === 'addons'), 'no Stremio add-on / no IMDb id is reported');
    ok(out.skippedN >= 1 && out.done === out.total, 'a skipped source is counted apart, not as done in the progress');
  }
  // ---- V10 POOL: files found after the list is complete join it (also a kept list), once, until the sheet is closed
  for (const kept of [false, true]) {
    const P = page({}), tg = (i) => ({label: 'Film.2020.' + i + '.mp4', quality: 1080, size: 1e9 + i, tg: {chat_id: 5, msg_id: i}}), ctl = new AbortController(), req = {type: 'movie', id: 7, title: 'Film', year: '2020'};
    let late = null, calls = 0, draws = 0;
    P.store.link_v10_findcache = kept;
    P.providers.tgsearch = {kinds: ['source'], label: 'TG', sources: async (q, o) => { calls++; late = o.onLate; return [tg(1)]; }};
    if (kept) await P.SRC.find(req, {});
    const out = await P.SRC.find(req, {signal: ctl.signal, onRows: () => { draws++; }}), first = out.groups.tgsearch[0];
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    eq([!!out.cached, calls], [kept, kept ? 2 : 1], 'a kept list asks Telegram again in the background');
    draws = 0; late([tg(1), tg(2)]); late([tg(1), tg(2)]); late(null);
    eq([plain(out.groups.tgsearch.map((r) => r.tg.msg_id)), out.groups.tgsearch[0] === first, draws], [[1, 2], true, 1], 'a late file joins the open list once, the rows there stay');
    ctl.abort(); late([tg(3)]);
    eq([out.groups.tgsearch.length, draws], [2, 1], 'closed: nothing more is drawn');
    if (kept) eq((await P.SRC.find(req, {})).groups.tgsearch.length, 2, 'and it is in the kept list');
  }
  // ---- R3: nothing in these files opens a tab, another site or another app to play
  {
    const web = path.join(__dirname, '..', '..', '..', 'web');
    for (const f of ['sources.js', 'tgsearch.js', 'catalog.js']) {
      const src = fs.readFileSync(path.join(web, f), 'utf8');
      ok(!/window\.open\(|target="_blank"|location\.(href|assign|replace)\s*[=(]/.test(src), f + ': no window.open / target=_blank / location change');
    }
    const src = fs.readFileSync(path.join(web, 'sources.js'), 'utf8');
    ok(/tp\.probe\(tgRef\(r\.tg\), \{signal\}\)/.test(src), 'a Telegram link test hears the sheet\'s signal (a starting stream ends it)');
    ok(/embed: \{kind: 'youtube', id: x\.trailer\}/.test(fs.readFileSync(path.join(web, 'catalog.js'), 'utf8')), 'catalog: a trailer plays as a YouTube embed in our player');
    ok(!/src_newtab/.test(src), 'no row says "opens in a new tab" any more');
  }
  await tick();
  // 11.0.3: Stremio add-ons - what the manifest accepts, by which ids; both add-on lists merged; skipped sources
  {
    eq(S.addonCaps(null, 'movie'), {ok: true, why: '', prefixes: null}, 'addonCaps: unread manifest = ask as before');
    eq(S.addonCaps({resources: ['catalog', 'meta']}, 'movie').why, 'no_stream', 'addonCaps: no stream resource');
    eq(S.addonCaps({resources: ['stream'], types: ['movie']}, 'tv').why, 'no_type', 'addonCaps: a films-only add-on skips episodes');
    eq(S.addonCaps({resources: [{name: 'stream', types: ['series'], idPrefixes: ['kitsu:']}], types: ['movie', 'series'], idPrefixes: ['tt']}, 'tv'),
      {ok: true, why: '', prefixes: ['kitsu:']}, 'addonCaps: the resource\'s own lists win');
    eq(S.addonCaps({resources: ['stream'], types: ['movie', 'series'], idPrefixes: ['tt', 'tmdb:']}, 'tv').prefixes, ['tt', 'tmdb:'], 'addonCaps: manifest-wide prefixes');
    const ep = {type: 'tv', imdb: 'tt0944947', id: 1399, season: 2, episode: 3, kitsu: 77, abs: 13, anime: true};
    eq(S.addonIds(ep, null), ['tt0944947:2:3', 'tt0944947:1:13'], 'addonIds: no prefixes = IMDb only (with the absolute try)');
    eq(S.addonIds(ep, ['tt', 'tmdb:', 'kitsu:']), ['tt0944947:2:3', 'tt0944947:1:13', 'tmdb:1399:2:3', 'kitsu:77:13'], 'addonIds: every kind it accepts');
    eq(S.addonIds({type: 'movie', imdb: '', id: 603}, ['tt', 'tmdb']), ['tmdb:603'], 'addonIds: no IMDb, a tmdb add-on is still asked');
    eq(S.addonIds({type: 'movie', imdb: '', id: 603}, ['tt']), [], 'addonIds: nothing it accepts');
    eq(S.mergeAddons(['https://a.test/x/manifest.json', 'stremio://b.test'], [{type: 'stremio', url: 'https://A.test/x/manifest.json'}, {type: 'stremio', url: 'https://c.test/manifest.json'},
      {type: 'stremio', url: 'https://d.test', on: false}, {type: 'm3u', url: 'https://e.test/l.m3u'}]), ['https://a.test/x', 'https://b.test', 'https://c.test'], 'mergeAddons: My sources Stremio entries join, once, only on ones');
    eq(S.skipInfo({why: 'rd_no_token'}), {key: 'src_skip_rd_no_token', fix: '#/services/rd', why: 'rd_no_token', text: '', n: 1}, 'skipInfo: Real-Debrid');
    eq(S.skipInfo({why: 'tb_no_key'}).fix, '#/services/torbox', 'skipInfo: TorBox');
    eq(S.skipInfo({why: 'none_added'}).fix, '#/mysources', 'skipInfo: add-ons');
    eq(S.skipInfo({why: 'weird'}), {key: 'src_skip_other', fix: '', why: 'weird', text: '', n: 1}, 'skipInfo: an unknown reason');
    eq(S.skipLines([{group: 'tgsearch', from: 'Telegram', why: 'tg_login'}, {group: 'rd', from: 'Real-Debrid', why: 'rd_off'}, {group: 'rd', from: 'Real-Debrid', why: 'rd_off'}, null]).map((x) => [x.from, x.key, x.fix]),
      [['Real-Debrid', 'src_skip_rd_off', '#/services/rd']], 'skipLines: Telegram has its own note, the same line once');
    // every reason has its words in he / en / ru (sources.js's own table)
    const I = require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'sources.js'), 'utf8');
    // 11.0.4: skips a source reports itself (tgsearch rows.skipped, My sources skipped()), counted per reason
    {
      const o = {skipped: []};
      S.takeSkips(o, 'tgsearch', 'Telegram', [{where: 'global:a', why: 'SKIP_FLOOD_30'}, {where: 'global:b', why: 'flood_12'}, {where: 'chat:1', why: 'time_budget'}]);
      S.takeSkips(o, 'mysrc', 'My sources', [{from: 'Jelly', why: 'http_401', text: 'HTTP 401'}]);
      const L = S.skipLines(o.skipped);
      eq(L.map((x) => [x.from, x.key, x.n]), [['Telegram', 'src_skip_flood', 2], ['Telegram', 'src_skip_time_budget', 1], ['Jelly', 'src_skip_other', 1]], 'takeSkips: one line per reason, with a count');
      eq(L[2].text, 'HTTP 401', 'takeSkips: My sources keeps its own words');
      eq(L[2].fix, '#/mysources', 'takeSkips: My sources fix goes to My sources');
      eq(S.skipText(L[0], (k) => k), 'src_skip_flood (2)', 'skipText: the count is said');
      S.takeSkips(o, 'tgsearch', 'Telegram', [{why: 'flood_1'}, {why: 'flood_1'}]);
      eq(S.skipLines(o.skipped).length, 3, 'takeSkips: the same reason again is not a new line');
    }
    // 11.0.4: no add-ons is a hint once, and only with no Real-Debrid
    S.noneHint(0, false, true);
    eq(S.noneHint(2, false), false, 'noneHint: add-ons added');
    eq(S.noneHint(0, true), false, 'noneHint: Real-Debrid covers it');
    eq(S.noneHint(0, false), true, 'noneHint: shown');
    eq(S.noneHint(0, false), false, 'noneHint: once');
    S.noneHint(0, false, true);
    // a skipped source leaves the progress total (counted apart), never as done
    eq(/out\.total--; out\.skippedN/.test(I), true, 'SKIP_ leaves out.total and counts in out.skippedN');
    eq(/withTimeout\(ap, 1500\)/.test(I), false, 'altTitles: no fixed 1.5 s wait after complete()');
    ['rd_no_token', 'rd_off', 'tb_no_key', 'tb_off', 'tb_auth', 'tb_error', 'yt_no_key', 'none_added', 'tg_login', 'no_imdb', 'no_stream', 'no_type', 'no_id', 'other', 'flood', 'time_budget', 'no_access', 'tg_offline', 'no_title', 'no_episode'].forEach((w) =>
      eq((I.match(new RegExp('src_skip_' + w + ':', 'g')) || []).length, 3, 'i18n: src_skip_' + w + ' in three languages'));
  }
  // 11.1.x: add-on error answers are never playable rows (fixtures: Comet / TorBox / RD / MediaFusion answers)
  {
    const fx = [
      [{name: '[TB] Comet', title: 'torbox: Invalid API key', url: 'https://comet.elfhosted.com/static/videos/invalid_api_key.mp4'}, 'addon_key', 'TorBox'],
      [{name: 'Comet [RD]', description: 'Real-Debrid: subscription expired', url: 'https://comet.example/playback/abc'}, 'addon_expired', 'Real-Debrid'],
      [{name: '[TB ⏳] Comet', title: 'Download in progress, try again later', url: 'https://comet.example/x/y'}, 'addon_wait', 'TorBox'],
      [{name: 'MediaFusion', title: 'Error: failed to fetch stream', url: 'https://mf.example/s/1'}, 'addon_error', ''],
      [{name: 'Torrentio', title: 'x', url: 'https://torrentio.example/static/videos/failed_infringement.mp4'}, 'addon_error', ''],
    ];
    fx.forEach((f) => {
      const r = S.parseStream(f[0], 'Comet');
      eq([r.addonErr && r.addonErr.code, r.addonErr && r.addonErr.svc], [f[1], f[2]], 'addonErr: ' + (f[0].title || f[0].description));
      eq(S.unplayable(r, {engine: true}), f[1], 'unplayable: ' + f[1]);
      ok(S.HARD_WHY[f[1]] === 1, 'hard why ' + f[1]);
    });
    // real films stay playable: a title with the word "Error", a big cached file
    const film = S.parseStream({name: '[RD+] Comet', title: 'Error.404.2019.1080p.WEB.x264.mkv\n💾 2.1 GB 👤 40', url: 'https://comet.example/playback/ok'}, 'Comet');
    eq([film.addonErr, S.unplayable(film, {engine: true})], [undefined, ''], 'addonErr: a film named "Error" is a film');
    eq(S.parseStream({name: 'Torrentio', title: 'The.Wait.2023.mkv\n💾 1.4 GB', url: 'https://t.example/a.mkv'}, 'T').addonErr, undefined, 'addonErr: a film named "Wait"');
    eq(S.parseStream({name: 'Torrentio', title: 'Expired.2022.1080p.mkv\n\u{1F464} 40 \u{1F4BE} 2.1 GB', url: 'https://t.example/e.mkv'}, 'T').addonErr, undefined, 'addonErr: a film named "Expired"');
    eq(S.parseStream({name: 'Torrentio', title: 'Unauthorized.2023.mkv\n\u{1F4BE} 1.5 GB', url: 'https://t.example/u.mkv'}, 'T').addonErr, undefined, 'addonErr: a film named "Unauthorized"');
    // Dailymotion rows: playable where the direct ad-free route exists
    const dm = {dm: 'x8abc', status: 'dm', url: 'https://www.dailymotion.com/video/x8abc'};
    eq([S.unplayable(dm, {dmReady: false}), S.unplayable(dm, {dmReady: false, dmDirect: true})], ['needdm', ''], 'needdm only without the direct route');
    const I = require('fs').readFileSync(require('path').join(__dirname, '../../../web/sources.js'), 'utf8');
    ['src_why_addon_key', 'src_no_addon_key', 'src_no_addon_expired', 'src_no_addon_wait', 'src_no_addon_error', 'src_ae_svc'].forEach((k) =>
      eq((I.match(new RegExp(k + ':', 'g')) || []).length, 3, 'i18n: ' + k + ' in three languages'));
  }
  console.log('t_sources OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
