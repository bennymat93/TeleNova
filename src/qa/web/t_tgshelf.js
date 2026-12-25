'use strict';
// 11.15: the Telegram shelf (web/tgshelf.js, pure parts) and its store in the sync (web/websync.js shelf).
//   node src/qa/web/t_tgshelf.js
const path = require('path'), assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const S = require(path.join(WEB, 'tgshelf.js')), SH = require(path.join(WEB, 'websync.js')).shelf, SRC = require(path.join(WEB, 'sources.js')), TW = require(path.join(WEB, 'twins.js'));
let n = 0;
const ok = (c, what) => { n++; assert.ok(c, what); }, eq = (a, b, what) => { n++; assert.deepStrictEqual(a, b, what); };

// ---- season / episode of a video
const num = (x, drop) => { const r = S.numbersOf([].concat(x), drop || ''); return r ? [r.s, r.e] : null; };
[['הבורר עונה 2 פרק 5', [2, 5]], ['Show.S02E05.1080p.mkv', [2, 5]], ['show 2x05 720p', [2, 5]], ['ע2פ3', [2, 3]], ['3 сезон 7 серия', [3, 7]], ['2-й сезон 4-я серия', [2, 4]], ['Серия 7 Сезон 3', [3, 7]],
  ['פרק 4 עונה 1', [1, 4]], ['Season 3 Episode 10', [3, 10]], ['الموسم 2 الحلقة 9', [2, 9]], ['الحلقة ١٢', [null, 12]], ['Temporada 1 Capítulo 4', [1, 4]], ['Show S1 Ep 3', [1, 3]],
  ['פרק 12 - הסוף', [null, 12]], ['Name E12 1080p', [null, 12]], ['חדשות #14', [null, 14]], ['5 серия', [null, 5]],
  ['Show 1080p 2021 07 x264', [null, 7]], ['Clip 1920x1080', null], ['Movie 2019 1080p', null], ['Movie 5.1 720p', null], ['סוף', null]].forEach(([x, w]) => eq(num(x), w, x));
eq(num('24 05 720p', '24'), [null, 5], 'the number in the name of the show is no episode');
eq(num(['טקסט כלשהו', 'Show.S01E02']), [1, 2], 'the file name when the caption says nothing');

// ---- a channel as a series
const row = (m, f, c, o) => Object.assign({m, f, c: c || '', s: 1e9 + m, d: 1500, w: 0, h: 0, t: m}, o);
const ch = [row(10, 'Fauda.S01E01.1080p.mkv'), row(11, 'Fauda.S01E01.2160p.mkv'), row(12, 'Fauda.S01E02.720p.mkv'), row(13, 'Fauda.S02E01.mkv'), row(14, 'Shtisel S01E01.mkv'), row(15, 'Fauda special.mkv')];
let b = S.buildSeries(ch, {kw: ['fauda'], name: 'Fauda'});
eq(b.seasons.map((x) => [x.s, x.eps.map((e) => e.e)]), [[1, [1, 2]], [2, [1]]], 'only the chosen series, in order');
eq([b.n, b.out, b.dated], [4, 1, false], 'the video without a number is counted, not hidden');
eq(b.seasons[0].eps[0].files.map((f) => f.m), [10, 11], '1080p before 4K, both kept');
eq(S.epAfter(b, 1, 2).s, 2, 'the next episode crosses the season'); eq(S.epAfter(b, 2, 1), null, 'nothing after the last');
b = S.buildSeries([row(3, 'c.mp4'), row(1, 'a.mp4'), row(2, 'b.mp4')], {chat: 'My show season 4'});
eq([b.dated, b.seasons[0].s, b.seasons[0].eps.map((e) => e.files[0].m)], [true, 4, [1, 2, 3]], 'no numbers at all: by date, the season of the channel name');
eq(S.buildSeries([row(1, 'x.mkv', 'פרק 3')], {name: 'הבורר עונה 2'}).seasons[0].s, 2, 'the default season comes from the name');
eq(S.buildSeries([], {}).seasons, [], 'an empty channel');
ok(S.fitsWords(row(1, 'Café.Noir.mkv'), 'cafe') && S.fitsWords(row(1, 'x', 'הַבּוֹרֵר פרק 1'), 'הבורר') && !S.fitsWords(row(1, 'abc'), 'zzz'), 'words match without accents or vowel points');
eq(S.words('a, b ,, a,c').length, 3, 'words once each'); eq(S.words(Array.from({length: 20}, (_, i) => 'w' + i)).length, 10, 'ten at most');
const names = S.namesIn([1, 2, 3, 4].map((i) => row(i, 'Fauda.S01E0' + i + '.mkv')).concat([5, 6, 7].map((i) => row(i, '', 'שטיסל פרק ' + i)), row(9, 'one.mkv')));
eq(names.map((x) => x.name + ':' + x.count), ['fauda:4', 'שטיסל:3'], 'the names that repeat in a channel');
eq([S.qualityOf({f: 'a.720p.mkv'}), S.qualityOf({f: 'a', w: 1920, h: 800}), S.qualityOf({f: 'a', w: 1080, h: 1920}), S.qualityOf({f: 'x'})], [720, 1080, 1080, 0], 'the picture');

// ---- tags
const film = {type: 'movie', id: 550, imdb: 'tt0137523', title: 'Fight Club', year: 1999}, ep = {type: 'tv', id: 1668, imdb: 'tt0108778', title: 'Friends', original: 'Friends', season: 1, episode: 5};
eq([S.targetOf(film), S.targetOf(ep), S.targetOf({type: 'tv', id: 1668}), S.targetOf({title: 'x'})], ['movie:550', 'tv:1668:1:5', '', ''], 'targets');
eq([S.tagIds(film), S.tagIds(ep)], [['tt0137523', 'tmdb:550'], ['tt0108778:1:5', 'tmdb:1668:1:5']], 'the ids StreamGram writes');
ok(S.tagFits('/tag tt0137523', film) && S.tagFits('/TAG tmdb:550 ', film) && S.tagFits('/tag Fight Club 1999', film) && S.tagFits('/tag fight club', film) && S.tagFits('/tag@somebot tmdb:550', film), 'a tag of the film');
ok(!S.tagFits('/tag tt01375233', film) && !S.tagFits('/tag Fight Club 2', film) && !S.tagFits('look: /tag tt0137523', film) && !S.tagFits('/tag tmdb:5500', film) && !S.tagFits('tt0137523', film), 'not a tag of it');
ok(S.tagFits('/tag tt0108778:1:5', ep) && S.tagFits('/tag Friends S01E05', ep) && !S.tagFits('/tag tt0108778:1:50', ep) && !S.tagFits('/tag Friends S01E06', ep) && !S.tagFits('/tag tt0108778', ep), 'an episode');
let st = S.withItem(null, 't:-100123:7@movie:550', {f: 'x.1080p.mkv', c: 'Chan', u: 'chan', s: 5}, 1000);
let rows = S.tagsFor(st, film);
eq([rows.length, rows[0].chat_id, rows[0].msg_id, rows[0].tagged, rows[0].quality], [1, '-100123', 7, true, 1080], 'the tied file as a row');
eq(S.tagsFor(st, ep).length, 0, 'only for its own title');
const found = Object.assign([{chat_id: '-1', msg_id: 1, doc_id: 'a'}, {chat_id: '-100123', msg_id: 7, doc_id: 'b', size: 9}, {chat_id: '-2', msg_id: 3, doc_id: 'b'}], {skipped: [1], queries: 2});
const mixed = S.mix(rows, found);
eq(mixed.map((r) => r.msg_id + (r.tagged ? '*' : '')), ['7*', '1'], 'first, once (also as a copy in another chat)'); eq([mixed.skipped, mixed.queries, mixed[0].size], [[1], 2, 9], 'what the search said stays');
eq(S.mix([], found), found, 'nothing tied: the list as it was');
// in the list of links
const base = {label: 'clip.mkv', status: 'tg', tg: {}, group: 'tgsearch'};
ok(SRC.judge(Object.assign({}, base, {label: 'Trailer CAM.mkv'}), film, {}).length > 0, 'such a name is hidden ...');
eq(SRC.judge(Object.assign({}, base, {label: 'Trailer CAM.mkv', tagged: true}), film, {}), [], '... but not when the viewer tied it');
eq(SRC.judge(Object.assign({}, base, {tagged: true, dead: true}), film, {}), ['failed'], 'a file that is gone still says so');
eq(SRC.taggedFirst([{a: 1}, {a: 2, tagged: true}, {a: 3}]).map((r) => r.a), [2, 1, 3], 'tied first, the rest in its order');

// ---- folders
const f = S.folderOf({className: 'DialogFilter', id: 3, title: {text: 'סרטים'}, broadcasts: true, excludeArchived: true, pinnedPeers: [{c: 9}], includePeers: [{c: 5}], excludePeers: [{c: 6}]}, (p) => '-100' + p.c);
eq([f.id, f.title, f.includeIds, f.excludeIds], [3, 'סרטים', ['-1009', '-1005'], ['-1006']], 'a folder');
eq(S.folderOf({className: 'DialogFilterDefault'}, String), null, '"all chats" is no folder'); eq(S.folderOf({className: 'DialogFilterChatlist', id: 4, title: 'x', includePeers: []}, String).title, 'x', 'a shared folder, an older text title');
const chan = {broadcast: true, title: 'c'}, grp = {title: 'g'};
eq([S.inFolder(f, '-1005', grp), S.inFolder(f, '-1006', chan), S.inFolder(f, '-1007', chan), S.inFolder(f, '-1007', chan, {archived: true}), S.inFolder(f, '-1005', grp, {archived: true}), S.inFolder(f, '-1008', grp)], [true, false, true, false, true, false], 'who is in it');

// ---- the store: item by item, on two devices
const A = SH.withItem(null, 's:abcdef', {name: 'A'}, 1000), B = SH.withItem(SH.withItem(null, 'c:-1005', {name: 'C'}, 1500), 's:abcdef', {name: 'B'}, 2000);
const m = SH.mergeShelf(A, B);
eq([Object.keys(m.items), m.items['s:abcdef'].name], [['c:-1005', 's:abcdef'], 'B'], 'both kept, the newer one wins');
eq(SH.mergeShelf(A, B), SH.mergeShelf(B, A), 'the same from either side'); eq(SH.mergeShelf(m, m), m, 'and again changes nothing');
const D = SH.without(m, 's:abcdef', 3000);
ok(!SH.mergeShelf(D, B).items['s:abcdef'], 'a removal is not undone by the other device'); ok(SH.mergeShelf(D, SH.withItem(B, 's:abcdef', {name: 'again'}, 4000)).items['s:abcdef'], 'adding it again later works');
ok(SH.withItem(SH.without(m, 's:abcdef', 9e12), 's:abcdef', {name: 'x'}, 5).items['s:abcdef'], 'a device whose clock is behind can still add it again');
ok(SH.ahead(m, A) && SH.ahead(D, m) && !SH.ahead(A, m) && !SH.ahead(m, m) && SH.ahead(A, null), 'what the account lacks');
eq(SH.mergeShelf({v: 1, items: {'s:abcdef': {b: 1, a: 2, at: 5}}}, null), SH.mergeShelf(null, {v: 1, items: {'s:abcdef': {at: 5, a: 2, b: 1}}}), 'the order of the fields does not matter');
eq(SH.clean({items: {'__proto__x': {at: 1}, 'x:1': {at: 1}, 't:1:2@movie:3': 'str'}, gone: 5}).items, {}, 'anything else is dropped'); eq(SH.clean('x'), {v: 1, items: {}, gone: {}}, 'a broken store');
let big = {v: 1, items: {}, gone: {}};
for (let i = 1; i <= 900; i++) big.items['t:-100123:' + i + '@movie:' + i] = {f: 'x'.repeat(160), at: i};
big = SH.mergeShelf(big, null);
ok(JSON.stringify(big).length <= 65536 && big.items['t:-100123:900@movie:900'] && !big.items['t:-100123:1@movie:1'], 'it always fits the sync, the newest stay');
ok(TW.WEB_STORES.includes('tg_shelf'), 'synced between the web, the iPhone and the Android app');
console.log('TGSHELF OK (' + n + ' checks)');

// ---- two browsers through the real sync round
(async () => {
  const SD = require(path.join(WEB, 'syncdoc.js')), W = require(path.join(WEB, 'websync.js')), WS = W.make(SD), S = W.shelf;
  const acc = {doc: SD.empty(), n: 1, puts: 0};
  acc.doc.users = [{id: 'u1', name: '', created: 1, renamed: 0, deleted: 0}];
  const browser = () => {
    const stores = {}, data = {history: [], favourites: [], removed: [], searches: [], marks: SD.dict()};
    const port = {cfgKeys: () => [], cfgGet: () => undefined, cfgSet() {}, get: (k) => (k in stores ? JSON.parse(stores[k]) : undefined), put: (k, v) => { stores[k] = JSON.stringify(v); }, drop: (k) => { delete stores[k]; }};
    let meta = {}, users = acc.doc.users.slice();
    return {port, host: {port, sleep: null, loadMeta: () => JSON.parse(JSON.stringify(meta)), saveMeta: (m) => { meta = JSON.parse(JSON.stringify(m)); }, users: () => users,
      userData: () => data, setUsers: (l) => { users = l; return false; }, putUserData: () => false, takeSettings() {}, cloudFind: async () => ({id: acc.n, date: acc.n}),
      cloudGet: async () => SD.parse(SD.canon(acc.doc)), cloudPut: async (d) => { acc.doc = SD.parse(SD.canon(d)); acc.n++; acc.puts++; return acc.n + ':' + acc.n; }}};
  };
  const A = browser(), B = browser(), T = Date.now();
  let t = 1800000000;
  const round = async (...ds) => { for (const d of ds) { t += 10; await WS.cycle(d.host, t); } };
  const keys = (d) => Object.keys(S.clean(d.port.get('tg_shelf')).items).sort();
  const add = (d, k, now) => d.port.put('tg_shelf', S.withItem(d.port.get('tg_shelf'), k, {n: k}, now));
  add(A, 'f:1', T);
  await round(A, B, A, B);
  assert.deepStrictEqual(keys(B), ['f:1'], 'sync: the other browser gets it');
  add(A, 'f:2', T + 5); add(B, 'f:3', T + 6);
  await round(A, B, A, B, A);
  assert.deepStrictEqual([keys(A), keys(B)], [['f:1', 'f:2', 'f:3'], ['f:1', 'f:2', 'f:3']], 'sync: two changes of the same period are both kept');
  B.port.put('tg_shelf', S.without(B.port.get('tg_shelf'), 'f:1', T + 9));
  await round(A, B, A, B, A);
  assert.deepStrictEqual([keys(A), keys(B)], [['f:2', 'f:3'], ['f:2', 'f:3']], 'sync: a removal holds on both');
  const p = acc.puts;
  await round(A, B, A, B);
  assert.strictEqual(acc.puts, p, 'sync: settled, no more uploads');
  console.log('TGSHELF SYNC OK (4 checks)');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
