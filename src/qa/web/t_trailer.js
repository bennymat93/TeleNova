'use strict';
// node src/qa/web/t_trailer.js - web/trailer.js pure parts: TMDb pick, YouTube pick, query
const path = require('path'), assert = require('assert');
require(path.join(__dirname, '..', '..', '..', 'web', 'trailer.js'));
const T = globalThis.TNTrailer;
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const v = (key, type, o) => Object.assign({site: 'YouTube', key, type}, o || {});
ok(T.pick([v('AAAAAAAAAAA', 'Teaser'), v('BBBBBBBBBBB', 'Trailer')], 'he') === 'BBBBBBBBBBB', 'trailer before teaser');
ok(T.pick([v('AAAAAAAAAAA', 'Trailer', {iso_639_1: 'en'}), v('BBBBBBBBBBB', 'Trailer', {iso_639_1: 'he'})], 'he') === 'BBBBBBBBBBB', 'own language first');
ok(T.pick([v('AAAAAAAAAAA', 'Trailer'), v('BBBBBBBBBBB', 'Trailer', {official: true})], 'en') === 'BBBBBBBBBBB', 'official first');
ok(T.pick([Object.assign(v('AAAAAAAAAAA', 'Trailer'), {site: 'Vimeo'}), v('bad', 'Trailer'), v('CCCCCCCCCCC', 'Behind the Scenes')], 'en') === '', 'no usable video');
ok(T.pick(null) === '', 'null safe');
const y = (id, title, secs, o) => Object.assign({id, title, secs}, o || {});
ok(T.pickYt([y('AAAAAAAAAAA', 'Dune Part Two review', 120), y('BBBBBBBBBBB', 'Dune: Part Two | Official Trailer 3', 150)], 'Dune: Part Two') === 'BBBBBBBBBBB', 'named trailer');
ok(T.pickYt([y('AAAAAAAAAAA', 'Dune full movie trailer', 7200)], 'Dune') === '', 'too long');
ok(T.pickYt([y('AAAAAAAAAAA', 'Oppenheimer Trailer', 120)], 'Dune') === '', 'other film');
ok(T.pickYt([y('AAAAAAAAAAA', 'Dune trailer', 60, {short: true})], 'Dune') === '', 'shorts dropped');
ok(T.pickYt([y('AAAAAAAAAAA', 'שטיסל - טריילר עונה 3', 90)], 'שטיסל') === 'AAAAAAAAAAA', 'Hebrew title + word');
ok(T.query({title: 'Dune', year: '2021'}) === 'Dune 2021 trailer', 'movie query');
ok(T.query({title: 'Fauda', year: '2015', season: 2}) === 'Fauda season 2 trailer', 'season query');
// 11.13.0: trailer.js keeps a 60 s cache timer: exit at once (the test took 60 s), and fail on a rejected find()
T.find({}).then((r) => { ok(r === null, 'find without TN -> null'); console.log('t_trailer: ' + n + ' ok'); process.exit(0); }, (e) => { console.log('FAIL t_trailer: find() threw ' + (e && e.message)); process.exit(1); });
