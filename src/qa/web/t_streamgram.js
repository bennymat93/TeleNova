'use strict';
// 11.15: a StreamGram server as a Stremio add-on (sources.js, mysources.js, srcscan.js): its tag assistant row is an address
// that WRITES to the account when it is read, so it is never listed, tested or played; all its catalogs open, with seasons.
//   node src/qa/web/t_streamgram.js
const path = require('path'), assert = require('assert'), fs = require('fs');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const S = require(path.join(WEB, 'sources.js')), M = require(path.join(WEB, 'mysources.js'));
let n = 0;
const ok = (c, what) => { n++; assert.ok(c, what); }, eq = (a, b, what) => { n++; assert.deepStrictEqual(a, b, what); };
const B = 'https://sg.example/0123456789abcdef0123456789abcdef';
const helper = (id) => ({name: 'StreamGram', title: 'x', url: B + '/tag/' + id + '?q=cam', behaviorHints: {notWebReady: true, filename: 'streamgram-tag-assistant.CAM.uncached.mpeg2.multi.m3u8'}});
const file = {name: 'StreamGram\n1080p', title: '🏷️ Fight.Club.1999.1080p.mkv\n📣 Movies\n💾 2.1GB', url: B + '/watch/channel/1/2/3'};
const acts = [helper('tt0137523'), helper('tmdb%3A550'), helper('tt0108778%3A1%3A5'), {url: B + '/tag/tmdb:1668:1:5'}, {url: 'https://a.b/tag/tt1'}];
const fine = [file, {url: 'https://cdn.example/tag/action/movie.mp4'}, {url: 'https://x.example/watch?next=/tag/tt0137523'}, {infoHash: 'a'.repeat(40)}, {url: 'https://x.example/tag/tt12/film.mkv'}];
acts.forEach((s) => ok(S.actionStream(s) && M.actionStream(s), 'an action: ' + (s.url || '')));
fine.forEach((s) => ok(!S.actionStream(s) && !M.actionStream(s), 'a link: ' + (s.url || s.infoHash)));
eq(S.streamsOf({streams: [helper('tt1'), file]}), [file], 'left out of the links of a title');
eq(M.stremioRows({id: 'x', name: 'F', type: 'movie'}, [helper('tt1'), file], 'SG', 3).map((r) => r.url), [file.url], 'and of the search');
ok(/actionStream/.test(fs.readFileSync(path.join(WEB, 'srcscan.js'), 'utf8')), 'and of the source checker');
(async () => {
  let asked = 0;
  const was = global.fetch;
  global.fetch = async () => { asked++; throw new Error('no'); };
  if (S.probeUrl) eq([(await S.probeUrl(acts[0].url)).ok, asked], [false, 0], 'never tested, even from an old list');
  global.fetch = was;
  const src = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
  ok(/async function probeUrl\([^)]*\) \{\n\s+if \(actionUrl\(url\)\) return/.test(src), 'the first thing the link test does');
  const row = S.parseStream(file, 'StreamGram');
  eq([row.tagged, row.quality, /^\u{1F3F7}/u.test(row.label)], [true, 1080, false], 'a file tagged in StreamGram is first here too');
  // the manifest of StreamGram
  const cats = M.browseCats({catalogs: [{type: 'tv', id: 'telegram_live', name: 'Live'}, {type: 'movie', id: 'telegram_channels'}, {type: 'series', id: 'telegram_series', extra: [{name: 'search'}]}, {type: 'series', id: 'telegram_folders'}, {type: 'movie', id: 'tg_library', extra: [{name: 'search', isRequired: true}]}]});
  eq(cats.map((c) => c.id), ['telegram_live', 'telegram_channels', 'telegram_series', 'telegram_folders'], 'every catalog that opens, not only the first');
  eq(M.browseCats({}), [], 'none');
  const eps = M.metaEpisodes({videos: [{id: 'a:2:1', season: 2, episode: 1, title: 'c'}, {id: 'a:0:1', season: 0, episode: 1}, {id: 'a:1:2', season: 1, episode: 2}, {id: 'a:1:1', season: 1, number: 1, name: 'n'}, {title: 'no id'}]});
  eq(eps.map((e) => e.s + 'x' + e.e), ['1x1', '1x2', '2x1', '0x1'], 'its seasons in order, specials last'); eq(eps[0].title, 'n', 'titles under either name');
  eq(M.metaEpisodes(null), [], 'no meta');
  console.log('STREAMGRAM OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
