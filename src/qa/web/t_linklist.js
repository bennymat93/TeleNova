'use strict';
// node t_linklist.js - the link list (web/linklist.js): short names, states in words, merging, filters, sorting, no jump
const fs = require('fs'), path = require('path'), W = path.join(__dirname, '../../../web/');
const L = require(W + 'linklist.js'), S = require(W + 'sources.js');
let n = 0, bad = 0;
const ok = (c, name) => { n++; if (!c) { bad++; console.log('FAIL ' + name); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name + ': ' + JSON.stringify(a));
const GB = 1073741824;
// ---- names
[['The.Matrix.1999.1080p.BluRay.x264-SPARKS.mkv', 'The Matrix 1999'], ['@MoviesHeb_Channel המטריקס 1999 תרגום מובנה 1080p.mp4', 'המטריקס 1999'], ['המטריקס (1999) מדובב לעברית 720p.mp4', 'המטריקס 1999'],
  ['Матрица.1999.BDRip.1080p.mkv', 'Матрица 1999'], ['[www.site.example] Film.2020.WEB-DL.mkv', 'Film 2020'], ['1080p.mkv', '1080p'], ['Show.S02E05.720p.WEB.mkv', 'Show S02E05'], ['', '']].forEach((x) => eq(L.shortName(x[0]), x[1], 'short name of ' + x[0]));
// ---- states
const st = (r, v) => L.stateOf(r, v).k;
eq([st({status: 'tg', tg: {}}), st({status: 'tg', probe: {ok: true}}), st({status: 'cached', url: 'x'}, {state: 'cached'}), st({status: 'rd', url: 'x'}), st({hash: 'h', status: 'torrent'}), st({hash: 'h', status: 'torrent', p2p: {state: 'verified'}}),
  st({status: 'direct', url: 'x', probe: {ok: true, verdict: {play: 'no', web: false}}}), st({status: 'direct', url: 'x', rec: {slow: true}}), st({why: ['notcached'], status: 'rd'}), st({testing: true, status: 'tg'})],
['soon', 'now', 'now', 'prep', 'prep', 'p2p', 'doubt', 'slow', 'prep', 'check'], 'states');
eq([L.stateOf({probe: {ok: false, why: 'tiny'}}), L.stateOf({why: ['notcached', 'cam']}), L.stateOf({}, {state: 'dead', why: 'rd_gone'})], [{k: 'bad', why: 'tiny'}, {k: 'bad', why: 'cam'}, {k: 'bad', why: 'rd_gone'}], 'the reason of a bad link');
// ---- merging
const row = (label, size, o) => Object.assign({label, size: Math.round(size), quality: 1080, from: 'a', group: 'rd'}, o);
let m = L.mergeSame([row('Film.1080p.WEB.x264.mkv', 2 * GB + 12345), row('another name.mp4', 2 * GB + 12345, {from: 'b'}), row('Film 4K', 2 * GB + 12345, {quality: 2160})], S.tags);
eq([m.length, m[0].also, m[0].alts.length], [2, ['b'], 1], 'the same bytes and quality = one row with its sources');
eq(L.mergeSame([row('Film.1080p.WEB.x264', 5.63 * GB), row('Film 1080p WEB H.264', 5.63 * GB), row('Film.1080p.BluRay.x264', 5.63 * GB), row('Film.1080p.WEB.x265', 5.63 * GB)], S.tags).length, 3, 'a rounded size merges only the same kind of release');
eq(L.mergeSame([row('F.1080p.WEB.x264', 5.63 * GB, {alang: {how: 'name', codes: ['ru']}}), row('F.1080p.WEB.x264', 5.63 * GB, {alang: {how: 'name', codes: ['en']}})], S.tags).length, 2, 'another sound language is another link');
eq(L.mergeSame([row('a', 0), row('b', 0), row('c', 0, {quality: 0})], S.tags).length, 3, 'no size: never merged');
// ---- filters
const F = [{label: '', status: 'tg', probe: {ok: true}, quality: 1080, lang: 'he_sub', alang: {codes: ['en']}}, {label: '', status: 'rd', quality: 2160, alang: {codes: ['en']}}, {label: '', status: 'tg', quality: 2160, lang: 'he', alang: {codes: ['he']}}, {label: '', status: 'yt', quality: 0, lang: 'he', alang: {codes: ['en']}}].map((r) => L.facts(r));
eq(F.map((f) => [f.ready, f.q, f.sub]), [[true, '1080p', 'he'], [false, '4K', ''], [false, '4K', ''], [false, '', 'q']], 'facts');
eq([L.facts({label: 'סרט מדובב.mp4', lang: 'he', alang: {codes: ['en'], how: 'guess'}}), L.facts({label: 'סרט תרגום מובנה.mp4', lang: 'he', alang: {codes: ['en'], how: 'guess'}})].map((f) => [f.langs, f.guess, f.sub]), [[['he'], false, ''], [['en'], true, 'he']], 'dubbed / burnt-in subtitles by the name');
eq(L.counts(F, {}), {ready: 1, sub: 2, q: {'1080p': 1, '4K': 2}, lang: {en: 3, he: 1}}, 'counts with no filter');
eq(L.counts(F, {q: '4K'}), {ready: 0, sub: 0, q: {'1080p': 1, '4K': 2}, lang: {en: 1, he: 1}}, 'a count = what the press will show');
eq([F.filter((f) => L.viewKeep({ready: true, lang: 'en'}, f)).length, F.filter((f) => L.viewKeep({q: '720p'}, f)).length, L.viewOn({sort: 'big'}), L.viewOn({sub: true})], [1, 0, false, true], 'filters together, the empty one, sorting is not a filter');
const q = [{quality: 720, size: 3}, {quality: 2160, size: 0}, {quality: 1080, size: 1}, {quality: 1080, size: 9}];
eq(['', 'quality', 'small', 'big'].map((s) => L.sortRows(q, s).map((r) => q.indexOf(r)).join('')), ['0123', '1230', '2031', '3021'], 'sort (an unknown size is never "smallest")');
// ---- grouping and no jump: what is on the screen stays, in its order
const k = (r) => r.k, R = (s) => s.split('').map((x) => ({k: x})), show = (h) => h.groups.map((g) => g.name + ':' + g.rows.map(k).join('')).join(' ');
let h = L.hold([{name: 'rd', rows: R('xbca')}], R('dz'), {rd: ['a', 'd', 'b']}, k, S.sourceOrder);
eq([show(h), h.bad.map(k)], ['rd:adbxc', ['z']], 'better rows join below, a row that died keeps its place');
h = L.hold([{name: 'yt', rows: R('y')}, {name: 'tgsearch', rows: R('t')}], R('r'), {rd: ['r']}, k, S.sourceOrder);
eq(show(h), 'tgsearch:t rd:r yt:y', 'Telegram first; a group whose only link died stays until the list is opened again');
// ---- wiring
const rd = (f) => fs.readFileSync(W + f, 'utf8').replace(/\r\n/g, '\n');   // checked-out files may have CRLF ends
const src = rd('sources.js'), ll = rd('linklist.js'), app = rd('app.js'), sw = rd('sw.js');
ok(/loadScript\('sources\.js'\), loadModule\('linklist'\)/.test(app) && /'linklist\.js'/.test(sw), 'loaded with sources.js, kept offline');
ok(!/\br\.url\b[^)]*TN\.copy|TN\.copy\([^)]*url/.test(ll), 'no address is copied');
ok(/PARTS\b/.test(src) && /host\.parts\(r\)/.test(ll), 'every badge of the old row is in the details');
const keys = (lg) => { const a = new RegExp('\\n    ' + lg + ': \\{([\\s\\S]*?)\\},\\n').exec(ll)[1]; return (a.match(/\bll_\w+(?=: ')/g) || []).sort().join(); };
ok(keys('he') === keys('en') && keys('en') === keys('ru') && keys('he').length > 400, 'the same texts in he, en, ru');
// ---- 11.2: the row's second line is small chips; the group button is a quiet focusable row; the order of the groups
ok(/class="lk_ch"/.test(ll) && /\.lk_ch\{/.test(ll), 'the language / subtitles / length / copies are chips, not a wall of text');
ok(/\.lkb \.src_mb\{/.test(ll) && /src_mb:focus/.test(ll), 'the "More ... links (N)" button is styled and shows its focus');
eq(L.hold([{name: 'torrent', rows: R('o')}, {name: 'yt', rows: R('y')}, {name: 'rd', rows: R('r')}, {name: 'tgsearch', rows: R('t')}], [], {}, k, S.sourceOrder).groups.map((g) => g.name), ['tgsearch', 'rd', 'torrent', 'yt'], 'held list: Telegram, Real-Debrid, torrents, YouTube');
// ---- 11.7.0: the subtitles-inside mark is drawn by linklist.js in the size cell (and kept by busy()); its "Hebrew" takes the
// "Hebrew subtitles" chip off; sources.js putMark makes the very same row, and adds nothing to a row that has the mark
{
  const MH = '<span class="lk_sb he" title="t"><svg class="lk_sbi" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="1"/></svg><span class="lk_sbp">כתוביות&nbsp;</span><span dir="auto">עברית, English</span></span>';
  const MN = '<span class="lk_sb no" title="t"><svg class="lk_sbi"></svg><span>ללא כתוביות</span></span>';
  const row = (z, a) => '<span class="lk_q" dir="ltr">1080p</span><span class="lk_s now"><span>x</span></span>' + z + '<span class="lk_a">' + a + '</span><span class="lk_n"><bdi>tg</bdi></span>';
  const plainZ = (s) => '<span class="lk_z"><bdi dir="ltr">' + s + '</bdi></span>';
  const he = '<i class="lk_ch">עברית</i><i class="lk_ch"><em class="lk_sh">כתוביות בעברית</em></i>', q = '<i class="lk_ch">עברית</i><i class="lk_ch"><em>יש עברית</em></i>';
  eq([L.zCell('1.1 GB', MN), L.zCell('', MN), L.zCell('1.1 GB', '')], ['<span class="lk_z">' + MN + '<i class="lk_sep" aria-hidden="true"></i><bdi dir="ltr">1.1 GB</bdi></span>', '<span class="lk_z">' + MN + '</span>', plainZ('1.1 GB')], 'size cell: mark, separator, size / the mark alone / the size alone');
  for (const s of ['1.1 GB', '']) {
    const own = row(L.zCell(s, MH), '<i class="lk_ch">עברית</i>');
    eq(S.putMark(row(plainZ(s), he), MH) === own, true, 'putMark (size "' + s + '") = the row linklist draws itself: mark in, Hebrew chip out');
    eq(S.putMark(own, MH) === own, true, 'a row that has its mark gets nothing twice');
    eq([L.markIn(own) === MH, L.heMark(L.markIn(own))], [true, true], 'busy() reads the mark back from the row (size "' + s + '")');
  }
  eq(S.putMark(row(plainZ('2 GB'), q), MH).indexOf('<em>יש עברית</em>') > 0, true, '"has Hebrew" (sound or subtitles not said) stays');
  eq(S.putMark(row(plainZ('2 GB'), he), MN).indexOf('class="lk_sh"') > 0, true, 'a mark without Hebrew leaves the chip');
  eq([L.markIn(row(plainZ('2 GB'), he)), L.heMark(MN), L.heMark('')], ['', false, false], 'no mark: nothing to keep');
  ok(/function html\(r, keep\)/.test(ll) && /const sb = subsOf\(r, keep\)/.test(ll) && /el\.innerHTML = el\._h = html\(el\._r, markIn\(el\._h\)\)/.test(ll), 'html() draws the mark (host.subs or the kept one), busy() keeps it');
  ok(/typeof host\.subs === 'function'/.test(ll), 'the host may hand the mark (subs(r) -> html)');
}
// ---- 11.18.1 (owner): rows that meet every condition come first in each source, in their own order
{
  const fo = (r) => L.facts(r, {state: 'ready'});
  const good = (id, o) => Object.assign({id, sure: true, lang: 'he_sub', alang: {codes: ['en'], how: 'tag'}, status: 'tg', probe: {ok: true}}, o);
  const rows = [good(1, {sure: false}), good(2, {alang: {codes: ['ru'], how: 'tag'}}), good(3), good(4, {lang: ''}), good(5, {alang: {codes: ['en'], how: 'guess'}}), good(6, {alang: {codes: ['he'], how: 'tag'}}), good(7, {probe: {ok: false}})];
  eq(L.ownerFirst(rows, (r) => L.facts(r)).map((r) => r.id), [3, 6, 1, 2, 4, 5, 7], 'owner conditions first: en / he sound, Hebrew subtitles, checked, sure');
  eq(L.ownerFirst([good(1, {lang: ''}), good(2, {lang: ''})], fo).map((r) => r.id), [1, 2], 'none meets them: the order stays');
  ok(!L.ownerOk(good(9, {probe: null, status: 'rd'}), L.facts(good(9, {probe: null, status: 'rd'}))), 'a link not checked yet does not meet them');
  const q = {title: 'The Matrix', year: 1999}, qt = {title: 'Fauda', type: 'tv', season: 2, episode: 3};
  eq([S.sureOf({group: 'yt', label: 'The Matrix 1999 full movie', why: []}, q), S.sureOf({group: 'yt', label: 'Matrix scene', why: []}, q), S.sureOf({group: 'yt', label: 'The Matrix', why: []}, q),
    S.sureOf({group: 'addon', label: 'The.Matrix.1080p', why: []}, q), S.sureOf({group: 'addon', label: 'x', why: ['year']}, q), S.sureOf({group: 'tgsearch', label: 'Fauda S02E03 720p', why: []}, qt),
    S.sureOf({group: 'tgsearch', label: 'Fauda 720p', why: []}, qt), S.sureOf({group: 'rd', label: 'Fauda.S02.pack', why: []}, qt), S.sureOf({group: 'rd', label: 'Fauda.S02.pack', fileIdx: 4, why: []}, qt), S.sureOf({group: 'yt', label: 'x', tagged: true, why: ['offtopic']}, q)],
  [true, false, false, true, false, true, false, false, true, true], 'sure to be the requested video');
  const src = fs.readFileSync(W + 'sources.js', 'utf8'), ll = fs.readFileSync(W + 'linklist.js', 'utf8');
  ok(/r\.sure = sureOf\(r, out\.req\)/.test(src) && /ownerBest/.test(src) && /sort: \(rows\) => ownerFirst\(sortRows\(rows, view\.sort\), fact\)/.test(ll), 'the list and the card use the owner conditions');
}
console.log((bad ? 'FAILED ' + bad + ' of ' : 'ok ') + n);
process.exit(bad ? 1 : 0);
