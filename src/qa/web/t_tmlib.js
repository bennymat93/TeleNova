'use strict';
// 7.0 (addendum L): web/tmlib.js - the translation library core (normalise, exact / near match, context rules, best
// level wins, shard merge) and the lookup speed (200 lines over 100k entries < 30 ms). Node only, no network, no keys.
//   node src/qa/web/t_tmlib.js
const path = require('path');
const L = require(path.join(__dirname, '..', '..', '..', 'web', 'tmlib.js'));
let fails = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { fails++; console.log('FAIL ' + what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b));

eq(L.normalize('<i>Hello,  WORLD!</i> {\\an8}'), 'hello world', 'normalise: tags, case, punctuation');
eq(L.normalize('שָׁלוֹם, עוֹלָם'), 'שלום עולם', 'normalise: niqqud gone');
ok(L.dice(L.grams('hello world'), L.grams('hello world')) === 1, 'dice 1 for the same text');

const idx = new L.Index();
const q = {src: 'en', dst: 'he'};
ok(idx.add(L.clean({s: 'Where are you going?', t: 'לאן את הולכת?', src: 'en', dst: 'he', sg: 'm', ag: 'f', level: 1}, 1)) === 'new', 'add');
ok(idx.add(L.clean({s: 'where are you going', t: 'x', src: 'en', dst: 'he', sg: 'm', ag: 'f', level: 0}, 2)) === '', 'a lower level never replaces');
ok(idx.add(L.clean({s: 'Where are you going!', t: 'לאן את הולכת', src: 'en', dst: 'he', sg: 'm', ag: 'f', level: 3}, 3)) === 'up', 'a higher level replaces');
let h = idx.lookup(['WHERE are you going?'], Object.assign({sg: 'm', ag: 'f'}, q));
eq(h, [{i: 0, text: 'לאן את הולכת', exact: true, level: 3, score: 1}], 'exact with the same context');
h = idx.lookup(['Where are you going?'], Object.assign({sg: 'm', ag: 'm'}, q));
eq(h, [], 'another addressee gender: never applied');
h = idx.lookup(['Where are you going?'], q);
ok(h.length === 1 && h[0].exact === false, 'unknown context: a hint only');
idx.add(L.clean({s: 'I will see you tomorrow at the station', t: 'נתראה מחר בתחנה', src: 'en', dst: 'he', level: 2}, 4));
h = idx.lookup(['I will see you tomorrow at the stations', 'nothing like it at all'], q);
ok(h.length === 1 && h[0].i === 0 && !h[0].exact && h[0].score >= L.NEAR_MIN, 'near match as a hint ' + JSON.stringify(h));
eq(idx.lookup(['I will see you tomorrow at the station'], {src: 'en', dst: 'ru'}), [], 'another language pair: nothing');

// shard merge: best level wins both ways
const a = new L.Index(), b = new L.Index();
a.add(L.clean({s: 'Hi', t: 'היי', src: 'en', dst: 'he', level: 1}, 1));
b.add(L.clean({s: 'hi', t: 'שלום', src: 'en', dst: 'he', level: 2}, 2));
b.add(L.clean({s: 'Bye', t: 'ביי', src: 'en', dst: 'he', level: 1}, 2));
const name = L.shardOf('en-he', 'hi');
const r = L.mergeShard(a, b.shard(name));
eq(a.lookup(['hi'], q)[0].text, 'שלום', 'merge: the better level wins');
ok(r.upgraded === 1, 'merge counts the upgrade');
const r2 = L.mergeShard(b, a.shard(name));
ok(r2.upgraded === 0 && r2.added === 0, 'merge back: nothing changes');
ok(/^tm_en-he_[0-9a-f]\.json$/.test(name), 'shard name');
ok(L.titleFile('tt/123 x', 'en-he') === 'tt_tt_123_x_en-he.json', 'title file name safe');
eq(L.bestTitle({level: 1, ts: 5}, {level: 2, ts: 1}).level, 2, 'whole title: best level wins');
ok(L.clean({s: '', t: 'x'}) === null && L.clean({s: 'x', t: ''}) === null, 'empty entries refused');
ok(!/key|token/i.test(JSON.stringify(Object.keys(L.clean({s: 'a', t: 'b', key: 'sk-ant-x'}, 1)))), 'no foreign field (a key) is stored');

// speed: 100k entries, 200 lines
{
  const W = 'the a you we they go come see know want love time man woman house car night day home friend money work tell ask ' +
    'think look give take find leave call keep feel try start run help talk turn mean play move live believe hold bring happen ' +
    'write sit stand lose pay meet include continue set learn change lead understand watch follow stop create speak read spend grow';
  const words = W.split(' ');
  let seed = 7;
  const rnd = (m) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % m; };
  const line = () => { const k = 3 + rnd(8), o = []; for (let i = 0; i < k; i++) o.push(words[rnd(words.length)] + (rnd(5) ? '' : rnd(1000))); return o.join(' '); };
  const big = new L.Index(), src = [];
  let t0 = Date.now();
  for (let i = 0; i < 100000; i++) { const s = line(); src.push(s); big.add({s, t: 'ת' + i, src: 'en', dst: 'he', lv: 1, ts: i}); }
  const build = Date.now() - t0;
  const qs = [];
  for (let i = 0; i < 200; i++) qs.push(i % 3 === 0 ? src[rnd(src.length)] : i % 3 === 1 ? src[rnd(src.length)] + ' now' : line());
  big.lookup(qs.slice(0, 20), q);                     // warm-up (JIT)
  let best = Infinity, hits = 0;
  for (let k = 0; k < 5; k++) { t0 = process.hrtime.bigint(); hits = big.lookup(qs, q).length; best = Math.min(best, Number(process.hrtime.bigint() - t0) / 1e6); }
  console.log('speed: 100k entries built in ' + build + ' ms; 200 lines looked up in ' + best.toFixed(1) + ' ms (' + hits + ' hits)');
  ok(best < 30, 'lookup of 200 lines < 30 ms (' + best.toFixed(1) + ')');
  ok(hits >= 67, 'every known line found');
}
console.log(fails ? fails + ' of ' + n + ' FAILED' : 'tmlib: ' + n + ' checks OK');
process.exit(fails ? 1 : 0);
