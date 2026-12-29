// t_next1117.js - 11.17.0: the next episode is found without a TMDb key and for a file opened by itself (web/sources.js)
//   node src/qa/web/t_next1117.js
'use strict';
const assert = require('assert');
const {cineAfter} = require('../../../web/sources.js');
let n = 0;
const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const now = Date.parse('2026-12-29T00:00:00Z');
const V = [{season: 0, episode: 1, released: '2020-01-01'}, {season: 1, episode: 1, released: '2024-01-01'}, {season: 1, episode: 2, released: '2024-01-08'},
  {season: 2, number: 1, released: '2025-01-01'}, {season: 2, episode: 2, released: '2027-02-01'}];
eq(cineAfter(V, 1, 1, now), {season: 1, episode: 2}, 'the next one of the season');
eq(cineAfter(V, 1, 2, now), {season: 2, episode: 1}, 'the first one of the next season');
eq(cineAfter(V, 2, 1, now), null, 'one that has not aired is no next');
eq(cineAfter(V, 2, 2, now), null, 'nothing after the last');
eq(cineAfter([{season: 1, episode: 1}, {season: 1, episode: 3}], 1, 1, now), null, 'a hole in the list: not a guess');
eq(cineAfter(null, 1, 1, now), null, 'no list');
console.log('t_next1117 OK (' + n + ' checks)');
