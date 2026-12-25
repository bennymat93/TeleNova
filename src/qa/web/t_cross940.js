// V9.4 cross-impact: open catalogue x hub/AI search x link sheet x My sources counts x offline cache x Back.
//   node src/qa/web/t_cross940.js
'use strict';
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0, bad = 0;
function ok(c, what) { n++; if (!c) { bad++; console.log('FAIL ' + what); } }
const mi = rd('metaindex.js'), st = rd('stats.js'), hub = rd('hub.js'), app = rd('app.js'), sw = rd('sw.js'), sc = rd('shell_core.js');
// hub search takes every 'search' provider, so the catalogue joins it with no hub.js change
ok(/TN\.providers\('search'\)\)\.filter\(\(p\) => typeof p\.search === 'function' && /.test(hub), 'hub search iterates search providers');
ok(/kinds: \['search'\][\s\S]{0,80}async search\(q, o\)/.test(mi), 'metaindex is a search provider with search(q, o)');
ok(/catch\(\(\) => \[\]\)/.test(mi.slice(mi.indexOf('async search(q, o)'))), 'catalogue search failure gives [] (never breaks hub / AI search)');
// details sheet -> sources: Find sources goes through the normal search route, Full page only with a key
ok(/mi_find'\), \(\) => \{ TN\.closeModal\(\); TN\.go\('#\/search\/' \+ encodeURIComponent\(row\.name\)\)/.test(mi), 'Find sources opens the normal source search for the title');
ok(/row\.ids\.tmdb && TN\.hasTmdbKey\(\)\) acts\.append/.test(mi), 'Full page (TMDB title + link sheet) only with a TMDB key');
// My sources count in stats = the mysrc provider list (same source as the My sources tab)
ok(/TN\.provider\('mysrc'\)[\s\S]{0,120}P\.list\(\)/.test(st), 'stats counts My sources from provider mysrc list()');
ok(/register\('live\.mysources'/.test(st), 'stats has the My sources row');
// no TMDB call without a key in either module
ok(!/api\.themoviedb\.org/.test(st), 'stats.js never calls TMDB directly');
ok(/TN\.hasTmdbKey\(\)/.test(mi), 'metaindex gates TMDB on a key');
// wiring: modules, offline cache, Back
ok(/metaindex: \{pages: \['browse'\]/.test(app) && /stats: \{pages: \['stats'\]/.test(app), 'app.js MODULES has metaindex + stats');
ok(/'metaindex\.js', 'stats\.js'/.test(sw), 'sw.js MODULES caches metaindex.js + stats.js offline');
ok(/browse: 'movies', stats: 'settings'/.test(sc), 'shell_core PARENT: browse -> movies, stats -> settings');
const SC = require(path.join(WEB, 'shell_core.js'));
const api = SC && (SC.parentOf ? SC : (SC.default || SC));
if (api && api.parentOf) { ok(api.parentOf('browse') === 'movies', 'parentOf(browse)'); ok(api.parentOf('stats') === 'settings', 'parentOf(stats)'); }
// es2019: no ?. ?? in the new modules
[['metaindex.js', mi], ['stats.js', st]].forEach(([f, s]) => ok(!/\?\.[a-zA-Z_(\[]|\?\?/.test(s.replace(/'(?:[^'\\n]|\.)*'|"(?:[^"\\n]|\.)*"|\/\/[^\n]*/g, '')), f + ': ES2019 (no ?. / ??)'));
console.log((bad ? 'CROSS940 FAILED ' : 'CROSS940 OK ') + (n - bad) + '/' + n);
process.exit(bad ? 1 : 0);
