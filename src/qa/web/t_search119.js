'use strict';
// node t_search119.js - 11.9.0 (QA round 1, search and link pipeline): a year inside the title, lengths in seconds,
// MB-rounded sizes in the merge, short names with a tech word in the title, the TV Back key in the details panel
const fs = require('fs'), path = require('path'), W = path.join(__dirname, '../../../web/');
const S = require(W + 'sources.js'), L = require(W + 'linklist.js'), M = require(W + 'mysources.js');
let n = 0, bad = 0;
const ok = (c, name) => { n++; if (!c) { bad++; console.log('FAIL ' + name); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name + ': ' + JSON.stringify(a));

// ---- 1. judge: a year that is part of the title is not the release year
const why = (label, q) => S.judge({label, url: 'https://x.example/a.mkv', status: 'direct', group: 'web'}, q).filter((w) => w === 'year');
eq(why('1917.1080p.BluRay.x264.mkv', {title: '1917', year: 2019}), [], '1917 (2019) is not a wrong year');
eq(why('1917.2019.1080p.mkv', {title: '1917', year: 2019}), [], '1917 2019');
eq(why('1917.1970.1080p.mkv', {title: '1917', year: 2019}), ['year'], 'another film called 1917 is still a wrong year');
eq(why('Blade.Runner.2049.1080p.WEB.mkv', {title: 'Blade Runner 2049', year: 2017}), [], 'Blade Runner 2049');
eq(why('Wonder.Woman.1984.2160p.mkv', {title: 'Wonder Woman 1984', year: 2020}), [], 'Wonder Woman 1984');
eq(why('WW84.2020.mkv', {title: 'Wonder Woman 1984', original: 'Wonder Woman 1984', year: 2020}), [], 'WW84 2020');
eq(why('Up.2015.1080p.mkv', {title: 'Up', year: 2009}), ['year'], 'a plain wrong year stays');
eq(why('Up.2009.1080p.mkv', {title: 'Up', year: 2009}), [], 'a plain right year');
eq(S.nameYears({title: '2012', original: 'Blade Runner 2049', alts: ['1984']}), [2012, 2049, 1984], 'nameYears');
// mysrcToRows: the same for the owner's own sources
const mr = S.mysrcToRows([{url: 'https://a.example/1917.mkv', title: '1917 1080p'}, {url: 'https://a.example/b.mkv', title: '1917 (1970)'},
  {url: 'https://a.example/c.mkv', title: '1917 (2019) 1080p'}], {title: '1917', year: 2019});
eq(mr.map((r) => r.pre || []), [[], ['year'], []], 'mysrcToRows years');
// mysources.yearOff (Jellyfin / Xtream / drive names)
const q17 = {title: '1917', year: 2019};
eq([M.yearOff('1917.1080p.mkv', q17), M.yearOff('1917 (2019).mkv', q17), M.yearOff('1917 (1970).mkv', q17), M.yearOff('2019', q17), M.yearOff('1970', q17)],
  [false, false, true, false, true], 'yearOff with a year in the title');
eq([M.yearOff('Up (2009)', {title: 'Up', year: 2009}), M.yearOff('Up (2015)', {title: 'Up', year: 2009}), M.yearOff('Up', {title: 'Up', year: 2009})], [false, true, false], 'yearOff plain');

// ---- 2. norm: a length in seconds is shown as h:mm:ss / m:ss (it showed "5423" in the size column)
eq(S.norm({label: 'a', url: 'https://www.youtube.com/watch?v=abcdefghijk', size: 0, secs: 5423}, 'yt', 'YouTube').dur, '1:30:23', 'YouTube secs');
eq(S.norm({label: 'b', url: 'https://x.example/y.mp4', size: 0, dur: 95}, 'free', 'PeerTube').dur, '1:35', 'PeerTube dur in seconds');
eq(S.norm({label: 'c', url: 'https://x.example/y.mp4', size: '1:02:03'}, 'free', 'x').dur, '1:02:03', 'a text length stays');
ok(!S.norm({label: 'd', url: 'https://x.example/y.mp4', size: 0, dur: 0}, 'free', 'x').dur, 'no length');
eq(S.durSec(S.norm({label: 'a', url: 'https://www.youtube.com/watch?v=abcdefghijk', size: 0, secs: 5423}, 'yt', 'YouTube').dur), 5423, 'durSec reads it back');

// ---- 3. mergeSame: sizes written in MB are rounded text, so two releases need the same kind to merge
const mb = S.sizeBytes('700 MB');
eq(L.mergeSame([{label: 'Film.2001.DVDRip.XviD-AAA.avi', size: mb, quality: 480, from: 'a'}, {label: 'Film.2001.WEB.x265.HDR-BBB.mkv', size: mb, quality: 480, from: 'b'}], S.tags).length, 2, '700 MB XviD vs x265 HDR');
eq(L.mergeSame([{label: 'Film.2001.DVDRip.XviD-AAA.avi', size: mb, quality: 480, from: 'a'}, {label: 'Film.2001.DVDRip.XviD-CCC.avi', size: S.sizeBytes('700.12 MB'), quality: 480, from: 'c'}], S.tags).length, 1, 'same kind, 700 vs 700.12 MB');
eq(L.mergeSame([{label: 'x', size: 734013999, quality: 480}, {label: 'y.x265', size: 734013999, quality: 480}], S.tags).length, 1, 'an exact byte size still merges');

// ---- 4. shortName: a tech word before the year belongs to the title
[['Uncut.Gems.2019.1080p.WEB-DL.mkv', 'Uncut Gems 2019'], ['The.Remastered.Saga.2010.720p.mkv', 'The Remastered Saga 2010'], ['Cam.2018.1080p.mkv', 'Cam 2018'],
  ['Blade.Runner.2049.2017.1080p.mkv', 'Blade Runner 2049 2017'], ['1917.1080p.BluRay.mkv', '1917'], ['Film (2020) [1080p].mkv', 'Film 2020'],
  ['The.Matrix.1999.1080p.BluRay.x264-SPARKS.mkv', 'The Matrix 1999'], ['Show.S02E05.720p.WEB.mkv', 'Show S02E05']].forEach((x) => eq(L.shortName(x[0]), x[1], 'short name of ' + x[0]));

// ---- 5. the details panel closes on the TV remote's Back (key code 10009 / 461, Backspace on the TV shell)
const src = fs.readFileSync(W + 'linklist.js', 'utf8');
ok(/e\.keyCode === 10009/.test(src) && /e\.keyCode === 461/.test(src) && /'Backspace' && HTML\.getAttribute\('data-shell'\) === 'tv'/.test(src), 'details panel reads the TV Back keys');

console.log((bad ? 'FAILED ' + bad + ' of ' : 'ok ') + n);
process.exit(bad ? 1 : 0);
