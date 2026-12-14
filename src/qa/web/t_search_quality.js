'use strict';
// node src/qa/web/t_search_quality.js - 6.7.2 result quality and add-on placeholder videos, pure parts of
// web/sources.js: placeholder detection, the "only good links" reasons, link memory, source health, YouTube folding,
// first-line labels and the verified-first order. No network: everything is fed by hand.
const assert = require('assert');
const S = require('../../../web/sources.js');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const yes = (c, m) => { assert.ok(c, m); n++; };
const MB = 1048576;

// placeholder videos
eq(S.placeholderWhy({url: 'https://addon.example/rd/abc/1', final: 'https://addon.example/videos/failed_infringement_v2.mp4'}), 'placeholder');
eq(S.placeholderWhy({url: 'https://addon.example/rd/abc/1', final: 'https://addon.example/videos/downloading_v2.mp4'}), 'placeholder');
eq(S.placeholderWhy({url: 'https://addon.example/rd/abc/1', final: 'https://addon.example/videos/x.mp4'}), 'placeholder', 'own host /videos/');
eq(S.placeholderWhy({url: 'https://addon.example/rd/abc/1', final: 'https://cdn9.rdeb.io/d/XYZ/Film.2020.1080p.mkv', size: 2000 * MB, want: 2100 * MB}), '');
eq(S.placeholderWhy({url: 'https://addon.example/rd/abc/1', final: 'https://cdn9.rdeb.io/d/XYZ/videos/a.mp4'}), '', 'a debrid host is never a placeholder by path');
eq(S.placeholderWhy({url: 'https://addon.example/rd/abc/1', final: 'https://cdn9.rdeb.io/d/XYZ/a.mkv', size: 3 * MB, want: 1500 * MB}), 'tiny');
eq(S.placeholderWhy({url: 'https://addon.example/rd/abc/1', final: 'https://other.example/s.mp4', size: 2 * MB}), 'tiny', 'small file off a debrid host');
eq(S.placeholderWhy({url: 'https://addon.example/x.mkv', size: 0}), '');
eq(S.placeholderWhy({url: 'not a url'}), '');

// labels, title match, durations
eq(S.firstLine('Film.2020.1080p.mkv\n💾 2 GB 👤 30'), 'Film.2020.1080p.mkv');
eq(S.titleMatch('The.Matrix.1999.1080p.mkv', ['The Matrix']), 1);
eq(S.titleMatch('מטריקס 1999', ['The Matrix', 'מטריקס']), 1, 'Hebrew alternate');
eq(S.titleMatch('והבורר עונה 2', ['הבורר']), 1, 'Hebrew prefix letter');
yes(S.titleMatch('Cooking with Bob', ['The Matrix']) < 0.5, 'off topic');
eq(S.titleMatch('anything', []), -1);
eq(S.durSec('1:45:00'), 6300); eq(S.durSec('45:10'), 2710); eq(S.durSec(''), 0); eq(S.durSec(90), 90);

// judge: why a row is hidden
const mv = {type: 'movie', title: 'The Matrix', year: 1999, runtime: 136};
eq(S.judge({label: 'The.Matrix.1999.1080p.mkv', status: 'cached', url: 'https://x/a', group: 'addons'}, mv, {rdOn: true}), []);
eq(S.judge({label: 'The Matrix 1999 Official Trailer', group: 'yt', yt: 'abc', dur: '2:31'}, mv), ['trailer', 'duration']);
eq(S.judge({label: 'The.Matrix.1999.sample.mkv', status: 'direct', group: 'addons'}, mv), ['sample']);
// 11.0.1: the length of the title unknown (no TMDB key): a short video is not offered as the film / the episode
{
  const nk = {title: 'The Matrix', year: '1999', type: 'movie'}, ep = {title: 'Fauda', type: 'tv', season: 1, episode: 2};
  eq(S.judge({label: 'The Matrix (1999) full movie', group: 'yt', yt: 'abc', dur: '12:40'}, nk), ['duration']);
  eq(S.judge({label: 'The Matrix (1999)', group: 'yt', yt: 'abc', dur: '2:16:10'}, nk), []);
  eq(S.judge({label: 'The Matrix (1999)', group: 'yt', yt: 'abc'}, nk), []);
  eq(S.judge({label: 'Fauda S01E02', group: 'dm', dm: 'x1', dur: '1:30'}, ep), ['duration']);
  eq(S.judge({label: 'Fauda S01E02', group: 'dm', dm: 'x1', dur: '44:10'}, ep), []);
  eq(S.judge({label: 'The.Matrix.1999.1080p.mkv', group: 'tgsearch', dur: '0:40'}, nk), []);
}
eq(S.judge({label: 'The.Matrix.1999.CAM.mkv', status: 'direct', group: 'addons'}, mv), ['cam']);
eq(S.judge({label: 'The.Matrix.Resurrections.2021.mkv', status: 'cached', group: 'rd'}, mv, {rdOn: true}), ['year']);
eq(S.judge({label: 'The.Matrix.1999.mkv', hash: 'a'.repeat(40), status: 'torrent', seeds: 1, seedsKnown: true, group: 'rd'}, mv, {rdOn: false}), ['seeds', 'needrd']);
eq(S.judge({label: 'The.Matrix.1999.mkv', hash: 'a'.repeat(40), status: 'torrent', seeds: 0, seedsKnown: false, group: 'rd'}, mv, {rdOn: true}), ['notcached']);
eq(S.judge({label: 'The.Matrix.1999.mkv', status: 'cached', group: 'rd', probe: {ok: false, why: 'placeholder'}}, mv, {rdOn: true}), ['placeholder']);
eq(S.judge({label: 'The.Matrix.1999.mkv', status: 'cached', group: 'rd', url: 'https://x/1'}, mv, {rdOn: true, bad: () => 'failed'}), ['failed']);
eq(S.judge({label: 'Cooking with Bob', group: 'dm', status: 'external'}, mv), ['offtopic']);
eq(S.judge({label: 'The Matrix', group: 'ia', status: 'direct', dur: '2:16:00'}, mv), []);
const ep = {type: 'tv', title: 'Lost', season: 1, episode: 3};
eq(S.judge({label: 'Lost.S01E03.720p.mkv', status: 'cached', group: 'rd'}, ep, {rdOn: true}), []);
eq(S.judge({label: 'Lost.S01E04.720p.mkv', status: 'cached', group: 'rd'}, ep, {rdOn: true}), ['episode']);
eq(S.judge({label: 'Lost.S01.Complete.720p', status: 'cached', group: 'rd'}, ep, {rdOn: true}), ['pack']);
eq(S.judge({label: 'Lost.S01.Complete.720p', status: 'cached', group: 'rd', hash: 'b'.repeat(40), fileIdx: 2}, ep, {rdOn: true}), [], 'a pack with the episode file chosen is fine');

// memories
const box = {}; let now = 1e9;
const store = {get: (k, d) => (k in box ? JSON.parse(box[k]) : d), put: (k, v) => { box[k] = JSON.stringify(v); }};
const mem = S.linkMemory(store, () => now);
mem.put('u:a', false, 'placeholder'); mem.put('u:b', true); mem.put('u:c', false);
eq(mem.bad('u:a'), 'placeholder'); eq(mem.good('u:b'), true); eq(mem.bad('u:b'), ''); eq(mem.bad('u:c'), 'failed');
now += 2 * 86400000;
eq(mem.bad('u:c'), '', 'a plain failure is forgotten after a day'); eq(mem.bad('u:a'), 'placeholder', 'a placeholder stays 3 days');
now += 2 * 86400000;
eq(mem.bad('u:a'), ''); eq(mem.good('u:b'), true, 'a good link 7 days');
const h = S.sourceHealth(store, () => now);
eq(h.rank('srv'), 0);
h.note('srv', false); h.note('srv', false); eq(h.rank('srv'), 0, 'two failures are not enough');
h.note('srv', false); eq(h.rank('srv'), 1);
h.note('srv', true); h.note('srv', true); eq(h.rank('srv'), 0, 'good answers bring it back');

// YouTube folding
const yt = (i) => ({group: 'yt', yt: 'v' + i, label: 'v' + i});
const [rows, more] = S.compactYt([{group: 'rd', label: 'a'}, yt(1), yt(2), yt(3), yt(4)], false);
eq(rows.length, 3); eq(more, 2);
eq(S.compactYt([yt(1), yt(2), yt(3)], true)[1], 0);

// verified first
const a = {label: 'a', status: 'cached', quality: 2160}, b = {label: 'b', status: 'direct', quality: 720, verified: true};
eq(S.bestRows([a, b], 'en', 0, 0)[0].label, 'b', 'a link that passed its check comes first');
eq(S.sortRows([a, b], 'en')[0].label, 'b');
// parseStream keeps whether seeds were given
eq(S.parseStream({name: 'Torrentio', title: 'x.mkv\n👤 2', infoHash: 'c'.repeat(40)}).seedsKnown, true);
eq(S.parseStream({name: 'Torrentio', title: 'x.mkv', infoHash: 'c'.repeat(40)}).seedsKnown, false);
// 9.4.9 (0ה): release / file names are recognised and turned into display names (matcher.js)
{
  const M = require('../../../web/matcher.js');
  for (const x of ['Movie.2023.1080p.WEB-DL.x264-GROUP', 'Film.mkv', 'Some_Show_Season_2', 'Oppenheimer 2023 2160p UHD BluRay REMUX', 'a.b.c.rar', 'Show.S01E02']) yes(M.isReleaseName(x), 'release name: ' + x);
  for (const x of ['', 'Mr. Robot', 'Dr. Strangelove', 'S.W.A.T', 'Blade Runner 2049', '2001: A Space Odyssey', 'Costa Rica 4K', 'Kan 11 HD', 'WALL·E', 'מטריקס 1999']) yes(!M.isReleaseName(x), 'a title: ' + x);
  eq(M.displayName('Movie.2023.1080p.WEB-DL.x264-GROUP'), {title: 'Movie (2023)', raw: 'Movie.2023.1080p.WEB-DL.x264-GROUP', tags: ['1080p', 'WEB', 'H.264']});
  eq(M.displayName('The.Matrix.1999.2160p.BluRay.x265.HDR.mkv'), {title: 'The Matrix (1999)', raw: 'The.Matrix.1999.2160p.BluRay.x265.HDR.mkv', tags: ['4K', 'BluRay', 'HEVC', 'HDR']});
  eq(M.displayName('הבורר.עונה.2.פרק.3.1080p.mkv').title, 'הבורר S02E03', 'Hebrew season / episode');
  eq(M.displayName('Blade Runner 2049'), {title: 'Blade Runner 2049', raw: '', tags: []}, 'a title passes through');
  eq(M.displayName('1080p.mkv').title.length > 0, true, 'never an empty title');
  // review fixes: a number that belongs to the title stays (only the last possible year is the release year)
  for (const [raw, title] of [['Blade.Runner.2049.2017.2160p.UHD.BluRay.x265-GRP', 'Blade Runner 2049 (2017)'], ['Blade Runner 2049 (2017) 1080p BluRay', 'Blade Runner 2049 (2017)'],
    ['Wonder.Woman.1984.2020.2160p.WEB.x265', 'Wonder Woman 1984 (2020)'], ['Death.Race.2000.1975.720p.BluRay', 'Death Race 2000 (1975)'], ['Blade.Runner.2049.1080p.BluRay.x264', 'Blade Runner 2049'],
    ['2012.2009.1080p.BluRay', '2012 (2009)'], ['IMG_2034.mov', 'IMG 2034'], ['my.podcast.episode', 'my podcast episode'], ['Some.Song.mp3', 'Some Song'], ['Show.2019.S01E02.1080p', 'Show S01E02']])
    eq(M.displayName(raw).title, title, 'display name of ' + raw);
  // ... and the technical tags count only in the tail of the name: title words are not tags, no invented resolution
  eq(M.displayName('Episode 5: The Web We Weave HDTV 720p'), {title: 'Episode 5: The Web We Weave', raw: 'Episode 5: The Web We Weave HDTV 720p', tags: ['720p', 'HDTV']}, '"Web" / "Episode 5" in a title');
  eq([M.displayName('Web.of.Lies.S01E01.720p.HDTV').title, M.displayName('Web.of.Lies.S01E01.720p.HDTV').tags], ['Web of Lies S01E01', ['720p', 'HDTV']], 'the source is the tail\'s, not the first word that looks like one');
  eq([M.displayName('Cam.2018.1080p.WEB').title, M.displayName('Cam.2018.1080p.WEB').tags], ['Cam (2018)', ['1080p', 'WEB']], '"Cam" as a title');
  eq(M.displayName('Avatar HD BluRay'), {title: 'Avatar', raw: 'Avatar HD BluRay', tags: ['BluRay']}, 'a bare HD is not shown as 720p');
  for (const x of ['The Web We Weave HD', 'Cam and the Web', 'Episode 5: The Web We Weave', 'HD Web Cam review', 'x264 vs x265']) yes(!M.isReleaseName(x), 'technical words inside a written title: ' + x);
}
console.log('t_search_quality: %d checks ok', n);
