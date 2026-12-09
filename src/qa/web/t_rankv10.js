'use strict';
// V10 P10: the merged list of the web (sources.js rankRows over linkcore.rank) and the words of its reasons
const assert = require('assert'), path = require('path'), W = path.join(__dirname, '../../../web');
const LC = require(path.join(W, 'linkcore.js')), S = require(path.join(W, 'sources.js')), P = S.pure || S;
const a = (codes) => ({codes, how: 'name'}), rows = [
  {label: 'Film 1080p', status: 'cached', url: 'x', quality: 1080, n: 'hint'},
  {label: 'Film.2160p.REMUX.HEVC', tg: {}, status: 'tg', quality: 2160, size: 6e10, probe: {ok: true}, st: {state: 'ready', why: 'tested'}, n: 'heavy'},
  {label: 'Film 720p', status: 'direct', url: 'x', quality: 720, size: 1e9, probe: {ok: true, mbit: 20}, st: {state: 'ready', why: 'tested'}, n: 'good'},
  {label: 'Film 1080p', status: 'direct', url: 'x', quality: 1080, probe: {ok: true, mbit: 0.3}, st: {state: 'ready', why: 'tested'}, n: 'slow'},
  {label: 'Film 1080p dead', status: 'cached', url: 'x', quality: 1080, st: {state: 'dead'}, n: 'dead'},
  {label: 'Film 1080p', tg: {}, status: 'tg', quality: 1080, n: 'held'},
  {label: 'Film 1080p', tg: {}, status: 'tg', quality: 1080, alang: a(['fr']), n: 'french'},
  {label: 'Film 1080p', tg: {}, status: 'tg', quality: 1080, alang: a(['he']), n: 'hebrew'},
  {label: 'Film 1080p CAM', tg: {}, status: 'tg', quality: 1080, n: 'cam'},
  {label: 'Film', dm: 'x', status: 'dm', n: 'dm'}];
const o = {LC, device: {engine: true, video: {h264: true, hevc: 'soft'}}, ready: (r) => r.st || {state: ''}, bad: () => '', lang: 'he', net: 2e7, runtime: 6000};
const got = P.rankRows(rows, o).map((r) => r.n);
assert.deepStrictEqual(got.slice(0, 5), ['good', 'hebrew', 'held', 'hint', 'french'], got.join());
assert.deepStrictEqual(got.slice(-2).sort(), ['cam', 'dead'], got.join());
assert(got.indexOf('slow') > 4 && got.indexOf('heavy') > 4 && got.indexOf('dm') > got.indexOf('slow'), got.join());
assert.deepStrictEqual(LC.whyText(rows[2].rk, 'en'), ['Ready to play']);
assert.deepStrictEqual(LC.whyText(rows[3].rk, 'en'), ['Too slow to play smoothly']);
assert.deepStrictEqual(LC.whyText(['avail_dead'], 'he'), []);
const R = LC.SPEC.rank;
R.textGood.concat(R.textBad, 'memory_good').forEach((k) => ['he', 'en', 'ru'].forEach((l) => assert(R.text[k] && R.text[k][l], k + ' ' + l)));
assert.strictEqual(LC.SPEC.flags.rank_v10, false);
console.log('t_rankv10 ok');
