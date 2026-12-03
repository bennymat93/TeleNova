// 9.4.1 web: Global catalogue switches (4יז), full lists behind every System data number (0ג), the details sheet
// (0ה: close button, poster), endless lists on iPhone WebKit (0ה). Run with node: node src/qa/web/t_v941.js
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const S = require(path.join(WEB, 'stats.js'));
const MI = require(path.join(WEB, 'metaindex.js'));
const TW = require(path.join(WEB, 'twins.js'));
let n = 0, bad = 0;
function ok(c, what) { n++; if (!c) { bad++; console.log('FAIL ' + what); } }
function eq(a, b, what) { try { assert.deepStrictEqual(a, b); ok(true, what); } catch (e) { ok(false, what + ' -> ' + JSON.stringify(a)); } }

// a fake page: no IntersectionObserver (old WebKit), scroll / resize listeners, a marker whose position we move
function fakeG(withIO) {
  const L = {};
  const G = {innerHeight: 800, document: {addEventListener(ev, f) { (L[ev] = L[ev] || []).push(f); }, removeEventListener(ev, f) { L[ev] = (L[ev] || []).filter((x) => x !== f); },
    createElement: () => ({append() {}})}, addEventListener(ev, f) { (L['w' + ev] = L['w' + ev] || []).push(f); }, removeEventListener(ev, f) { L['w' + ev] = (L['w' + ev] || []).filter((x) => x !== f); }};
  if (withIO) G.IntersectionObserver = function (cb) { G._io = cb; this.observe = () => {}; this.disconnect = () => { G._ioOff = true; }; };
  return {G, L, fire: (ev) => (L[ev] || []).slice().forEach((f) => f())};
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // ---- tally with paged groups
  eq(S.tally([{cat: 'All', all: true, n: 66936}, {cat: 'IL', n: 120}, {cat: 'US', n: 9000}]), {cats: [['IL', 120], ['US', 9000]], total: 66936}, 'tally: the all group is the total');
  eq(S.tally([{cat: 'a', items: [1, 2]}, {cat: 'b', n: 5}]).total, 7, 'tally: paged + eager');
  // ---- switches
  const st = (o) => S.gcState((k, d) => (k in o ? o[k] : d));
  eq(st({}), {on: true, parts: {wikidata: true, tvmaze: true, animedb: true, archive: true, tmdb: true}, all: true, any: true}, 'stats gcState = metaindex activeParts (defaults)');
  for (const o of [{}, {gcat_on: false}, {gcat_tmdb: false}, {gcat_wikidata: false, gcat_tvmaze: 'false'}, {gcat_wikidata: false, gcat_tvmaze: false, gcat_animedb: false, gcat_archive: false}]) {
    eq(st(o), MI.activeParts((k, d) => (k in o ? o[k] : d)), 'the same state in stats.js and metaindex.js ' + JSON.stringify(o));
  }
  ok(S.rowVisible({part: 'tmdb'}, st({})) && !S.rowVisible({part: 'tmdb'}, st({gcat_tmdb: false})), 'TMDB rows follow the TMDB switch');
  ok(!S.rowVisible({part: 'open'}, st({gcat_on: false})) && S.rowVisible({}, st({gcat_on: false})), 'master off: catalogue rows hidden, device rows stay');
  ok(!S.rowVisible({part: 'open'}, st({gcat_wikidata: false, gcat_tvmaze: false, gcat_animedb: false, gcat_archive: false})), 'every open part off: open rows hidden');
  ok(!S.rowVisible({part: 'tvmaze'}, st({gcat_tvmaze: false})), 'episodes row follows TVmaze');
  // ---- synced: twins rows to Kodi nova, boolean, the same ids
  const rows = TW.TWINS.filter((r) => /^gcat_/.test(r[0]));
  eq(rows.map((r) => r[0]), ['gcat_on', 'gcat_wikidata', 'gcat_tvmaze', 'gcat_animedb', 'gcat_archive', 'gcat_tmdb'], 'twins: master + 5 parts');
  ok(rows.every((r) => r[1] === 'plugin.video.nova' && r[2] === r[0] && r[3] === 'b'), 'twins: nova, same id, boolean');
  ok(rows.every((r) => !TW.isLocal || !TW.isLocal(r[0])), 'twins: not device-only');
  eq(MI.GC_PARTS, ['wikidata', 'tvmaze', 'animedb', 'archive', 'tmdb'], 'the parts web and Kodi share');
  // ---- autoMore: works with no IntersectionObserver (scroll fallback), stops on false / when not alive
  for (const withIO of [false, true]) {
    const F = fakeG(withIO);
    let top = 2000, calls = 0, live = true;
    const marker = {isConnected: true, getBoundingClientRect: () => ({top, bottom: top + 40}), append() {}};
    for (const fn of [S.autoMore, MI.autoMore]) {
      calls = 0; top = 2000;
      const stop = fn(F.G, marker, async () => { calls++; return calls < 3; }, () => live, 'More');
      await wait(10);
      eq(calls, 1, (withIO ? 'IO' : 'no IO') + ': first page at once');
      F.fire('scroll'); await wait(150);
      eq(calls, 1, (withIO ? 'IO' : 'no IO') + ': far from the end - nothing more');
      top = 600; F.fire('scroll'); await wait(200);
      ok(calls === 3, (withIO ? 'IO' : 'no IO') + ': near the end via scroll (capture) - fills until done (' + calls + ')');
      F.fire('scroll'); await wait(150);
      eq(calls, 3, (withIO ? 'IO' : 'no IO') + ': done stops it');
      stop();
    }
  }
  // ---- static: the switches UI, the full lists, the sheet CSS, the poster fallback, CORS on the client paths
  const st2 = fs.readFileSync(path.join(WEB, 'stats.js'), 'utf8'), mi = fs.readFileSync(path.join(WEB, 'metaindex.js'), 'utf8'), css = fs.readFileSync(path.join(WEB, 'style.css'), 'utf8');
  ok(/switches\(box, draw\)/.test(st2) && /TN\.settings\.set\(key, sw\.checked\)/.test(st2), 'Settings > System data: master + part switches');
  ok(/register\('live\.radio_world'[\s\S]{0,900}all: true, n: st\.stations, stream: radioStream\(''\)/.test(st2), 'radio window lists every station it counts (paged)');
  ok(/register\('open\.total'[\s\S]{0,300}all: true, n: r\.n, stream: titleStream\(\{\}\)/.test(st2), 'all titles window lists every title (paged)');
  ok(/flag: 8/.test(st2), 'TMDB rows list the index titles TMDB knows');
  ok(/register\('live\.providers'[\s\S]{0,200}count\(\) \{[^}]*provs\(\)\.length[\s\S]{0,80}groupBy\(provs\(\)/.test(st2), 'providers: count = the window list');
  ok(/\.cat-sheet \.cat-head\{padding-inline-end:60px/.test(css) && /\.cat-sheet\{display:grid/.test(css), 'sheet layout in style.css, title clear of the close button');
  ok(/padding-inline-end:60px/.test(fs.readFileSync(path.join(WEB, 'catalog.js'), 'utf8')), 'catalog.js does not undo it');
  ok(/if \(!row\.img\) poster\(row\)/.test(mi) && /async function poster\(row\)/.test(mi), 'details: poster fallback (TMDB key, TVmaze, Cinemeta)');
  ok(/autoMore\(G, more, step/.test(mi) && !/new IntersectionObserver\(\(es\) => \{ if \(!ctx\.current\(\)/.test(mi), 'browse uses autoMore');
  for (const f of ['metaindex.js', 'stats.js']) {
    const src = fs.readFileSync(path.join(WEB, f), 'utf8').replace(/\/\/[^\n]*/g, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
    ok(!/\?\.(?!\d)/.test(src) && !/\?\?/.test(src), f + ': ES2019');
  }
  console.log(bad ? `t_v941: ${bad} of ${n} FAILED` : `t_v941: ${n} checks OK`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack)); process.exit(1); });
