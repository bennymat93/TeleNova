'use strict';
// node t_v10.js - V10 U2: the new shell behind the flag ui_v10 (web/v10.js, web/v10.css, the marked places of app.js,
// theme.js, sw.js). The plain logic runs here; the rest is checked as text. No DOM, no network.
//   - the 6-entry menu, and PLAN 7b: every page of 9.4.9 keeps a way in (walker routes, old menus, module pages)
//   - Back / the lit menu entry, the resume deck split, the time chips, the peek line
//   - flag off = nothing of V10 is fetched or applied (index.html, theme.js, v10.css selectors)
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
const V = require(path.join(WEB, 'v10.js')), SC = require(path.join(WEB, 'shell_core.js'));
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ')');

// ---- the menu
eq(V.NAV.map((x) => x[0]), ['', 'movies', 'tv', 'live', 'hub', 'menu'], 'six entries: Home, Movies, Series, Live, Search, More');
const idx = rd('index.html'), app = rd('app.js'), css = rd('v10.css'), theme = rd('theme.js'), sw = rd('sw.js'), src = rd('v10.js');
for (const it of V.NAV) ok(idx.indexOf('id="i-' + it[1] + '"') > 0, 'menu icon exists: ' + it[1]);
for (const g of V.GROUPS) for (const it of V.MORE[g]) ok(idx.indexOf('id="i-' + it[1] + '"') > 0, 'More icon exists: ' + it[1]);

// ---- PLAN 7b: nothing is lost
const reach = V.reach();
const routes = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'qa', 'v10', 'routes.json'), 'utf8'));
const keyOf = (h) => String(h || '').replace(/^#\//, '').split('/')[0];
const need = {};
routes.forEach((r) => { const k = keyOf(r.hash); if (k !== 'no_such_page') need[k] = 'walker'; });
SC.MENU.forEach((m) => { need[m[0]] = 'menu 9.4.9'; });
SC.RAIL.filter(Boolean).forEach((m) => { need[m[0]] = 'rail 9.4.9'; });
SC.TABS.forEach((m) => { need[m[0]] = 'tabs 9.4.9'; });
Object.keys(SC.PARENT).forEach((k) => { need[k] = 'shell_core PARENT'; });
(app.match(/pages: \[[^\]]*\]/g) || []).forEach((s) => (s.match(/'([a-z0-9_]+)'/g) || []).forEach((q) => { need[q.replace(/'/g, '')] = 'module page'; }));
ok(Object.keys(need).length >= 35, 'the old-page list was read (' + Object.keys(need).length + ')');
for (const k of Object.keys(need)) ok(k in reach, 'page "' + k + '" (' + need[k] + ') has a place in V10');
// the named rows of the 7b table
const inMore = (k) => V.GROUPS.some((g) => V.MORE[g].some((it) => it[0] === k)) || V.MORE_ACTS.indexOf(k) >= 0;
for (const k of ['radio', 'history', 'favs', 'browse', 'youtube', 'topics', 'telegram', 'srcedit', 'users', 'services', 'backup', 'settings', 'transfer', 'devcheck', 'faults', 'stats', 'info', 'sleep', 'update'])
  ok(inMore(k), '7b: "' + k + '" is on the More page');
eq([reach.hub, reach.movies, reach.tv, reach.live, reach[''], reach.menu], ['nav', 'nav', 'nav', 'nav', 'nav', 'nav'], '7b: Search, Movies, Series, Live are menu entries');
eq([reach.aio, reach.mysources, reach.gdrive, reach.tglogin, reach.mine], ['via:services', 'via:settings', 'via:backup', 'via:settings', 'via:favs'], '7b: pages behind another page');
for (const k of Object.keys(V.VIA)) ok(V.VIA[k] in reach, 'the way in to "' + k + '" exists: ' + V.VIA[k]);

// ---- Back and the lit entry
eq([V.backHash('radio', '', SC), V.backHash('favs', '', SC), V.backHash('history', '', SC), V.backHash('telegram', '', SC), V.backHash('devcheck', '', SC)],
   ['#/live', '#/menu', '#/menu', '#/menu', '#/menu'], 'Back: Radio -> Live; the pages of More -> More');
eq([V.backHash('gdrive', '', SC), V.backHash('search', 'x', SC), V.backHash('catalog', '', SC), V.backHash('status', '', SC)],
   [SC.backHash('gdrive', ''), SC.backHash('search', 'x'), SC.backHash('catalog', ''), SC.backHash('status', '')], 'Back: unchanged where V10 says nothing');
eq([V.owner('', '', SC), V.owner('radio', '', SC), V.owner('live', '', SC), V.owner('search', 'x', SC), V.owner('settings', 'app', SC), V.owner('favs', '', SC), V.owner('gdrive', '', SC), V.owner('browse', '', SC)],
   ['', 'live', 'live', 'hub', 'menu', 'menu', 'menu', 'movies'], 'the lit menu entry');
for (const k of Object.keys(need)) { const o = V.owner(k, '', SC); ok(o === null || V.NAV.some((it) => it[0] === o), 'owner of "' + k + '" is a menu entry or none'); }
ok(V.owner('no_such_page', '', SC) === null, 'an unknown page lights nothing');

// ---- the resume deck
{
  const c = [1, 2, 3, 4, 5, 6].map((i) => ({id: i}));
  const d = V.deckSplit(c);
  eq([d.main.id, d.side.map((x) => x.id), d.rest.map((x) => x.id)], [1, [2, 3, 4], [5, 6]], 'deck: one large, three side rows, the rest');
  eq(V.deckSplit([]), {main: null, side: [], rest: []}, 'deck: nothing started');
  eq(V.deckSplit(null), {main: null, side: [], rest: []}, 'deck: bad input');
  eq(V.deckSplit(c.slice(0, 2)).side.length, 1, 'deck: two items');
}
// ---- the time chips
{
  const cont = [{left: 600, id: 'a'}, {left: 3000, id: 'b'}, {left: 7000, id: 'c'}, {left: 0, id: 'd'}];
  const pool = [{id: 1, media_type: 'movie', vote_average: 6, genre_ids: [16]}, {id: 2, media_type: 'tv', vote_average: 9, genre_ids: []}, {id: 2, media_type: 'tv'},
                {id: 3, title: 'x', vote_average: 8, genre_ids: [10751]}, {id: 4, name: 'y', vote_average: 1}, null, {}];
  const ids = (l) => l.map((x) => (x.kind === 'cont' ? x.c.id : x.r.id));
  eq(ids(V.timePick('t30', cont, pool)), ['a', 2, 4], 'under half an hour: what is nearly finished, then series');
  eq(ids(V.timePick('t90', cont, pool)), ['b', 1, 3], 'an hour and a half: 30-90 minutes left, then films');
  eq(ids(V.timePick('teve', cont, pool)), ['c', 2, 3, 1, 4], 'the evening: long ones, then by rating');
  eq(ids(V.timePick('tkids', cont, pool)), [1, 3], 'kids: family and animation only, no half-watched items');
  eq(ids(V.timePick('tsup', cont, pool, () => 0)).slice().sort(), [1, 2, 3, 4], 'surprise: a shuffle of what is loaded');
  eq(V.timePick('t30', null, null), [], 'no data, no list');
  eq(V.timePick('nope', cont, pool), [], 'unknown chip');
  ok(V.timePick('teve', [], Array.from({length: 50}, (x, i) => ({id: i, media_type: 'movie'}))).length === 20, 'at most 20 cards');
  eq(V.TIME.length, 5, 'five chips');
}
// ---- the peek line
eq(V.peekParts({title: 'A', meta: ['2020', '', '8.1']}, 'x', 'y'), ['A', '2020', '8.1'], 'peek: the facts the card carries');
eq(V.peekParts(null, ' T ', 'sub'), ['T', 'sub'], 'peek: title and subtitle');
eq(V.peekParts(null, '', null), [], 'peek: nothing to say');

// ---- texts: he / en / ru carry the same keys, none empty
{
  const keys = Object.keys(V.T.en).sort();
  for (const l of ['he', 'ru']) eq(Object.keys(V.T[l]).sort(), keys, 'texts ' + l + ' = the keys of en');
  for (const l of ['he', 'en', 'ru']) for (const k of keys) ok(typeof V.T[l][k] === 'string' && V.T[l][k].trim(), 'text ' + l + '.' + k);
  for (const k of V.TIME) ok(V.T.en[k] && V.T.en['s_' + k], 'chip texts: ' + k);
  eq(V.text('xx', 'deck'), V.T.en.deck, 'unknown language = English');
  // the switch in Settings is drawn while v10.js is not loaded: app.js carries the same four texts
  const m = /const V10_SET = (\{[\s\S]*?\n\});/.exec(app);
  ok(!!m, 'app.js V10_SET');
  if (m) { const S = (new Function('return ' + m[1]))(); for (const l of ['he', 'en', 'ru']) for (const k of ['set_ui', 'set_ui_txt', 'on', 'off']) eq(S[l][k], V.T[l][k], 'switch text ' + l + '.' + k); }
}

// ---- flag off = 9.4.9: nothing of V10 in the page, every CSS rule behind the attribute
ok(!/v10\.(js|css)/.test(idx) && !/data-ui/.test(idx), 'index.html does not name v10.js / v10.css / data-ui');
ok(/function uiInit\(\) \{\s*var d = root\.document;\s*if \(!uiWanted\(\)\) return false;/.test(theme), 'theme.js: nothing is written when the flag is off');
ok(/var UIKEY = 'bn_ui_v10'/.test(theme) && /\[\?&\]ui=/.test(theme), 'the flag: localStorage bn_ui_v10 or ?ui=');
ok(/const V10 = self\.TNV10 && HTML\.getAttribute\('data-ui'\) === 'v10' \? self\.TNV10 : null;/.test(app), 'app.js asks for both the attribute and the file');
{
  const body = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let bad = 0, rules = 0;
  const flat = body.replace(/@media[^{]*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g, '$1');
  flat.replace(/([^{}]+)\{[^{}]*\}/g, (all, sel) => { for (const s of sel.split(',')) { rules++; if (!/^\s*html\[data-ui="v10"\]/.test(s)) { bad++; console.log('  selector without the flag:', s.trim()); } } return ''; });
  ok(rules > 60 && bad === 0, 'every v10.css selector starts with html[data-ui="v10"] (' + rules + ' selectors)');
  ok(!/@font-face|@import|url\(/.test(body), 'v10.css loads nothing itself');
  // old engines: nothing that needs a new engine
  ok(!/:has\(|:is\(|:where\(|@container|@layer|\binset\s*:|aspect-ratio|clamp\(|color-mix\(/.test(body), 'v10.css: no new-engine CSS');
  // a grid "gap" is always preceded by the old "grid-gap"; flex layouts use margins (flex gap is Chromium 84+)
  const gaps = body.match(/(grid-gap:[^;}]*;)?gap:/g) || [];
  ok(gaps.every((g) => g.indexOf('grid-gap:') === 0), 'every gap has the grid-gap fallback (' + gaps.length + ')');
}
// the JS floor of app.js (ES2017): no optional chaining, nullish, object spread, named groups, lookbehind
ok(!/\?\.[a-zA-Z_(\[]|\?\?|\{\s*\.\.\.|\(\?<[=!a-zA-Z]/.test(src.replace(/\/\/.*$/gm, '')), 'v10.js: ES2017 syntax only');
// gate G-d: the peek line reads no layout on a focus move (it is moved after the rail and placed by CSS)
{ const pk = src.slice(src.indexOf('function peek('), src.indexOf('function home(')); ok(pk.length > 200 && !/getBoundingClientRect|offsetTop|offsetHeight|scrollIntoView/.test(pk), 'peek line: no layout read on focus'); }
// service worker: the shell and the three faces are in the tolerant list
for (const f of ['v10.css', 'v10.js', 'fonts/Rubik-Regular.woff2', 'fonts/Rubik-Medium.woff2', 'fonts/Rubik-Bold.woff2']) {
  ok(sw.indexOf("'" + f + "'") > 0, 'sw.js precache: ' + f);
  ok(fs.existsSync(path.join(WEB, f)), 'file exists: ' + f);
}
// D1 not answered: the 8 packs stay; Kav is drawn only without a pack
ok(require(path.join(WEB, 'theme.js')).list().length === 8, 'the 8 theme packs are still there');
ok(/html:root\[data-ui="v10"\]:not\(\[data-theme-pack\]\)\{--bg:var\(--bn-bg\)/.test(rd('tokens.css')), 'tokens.css: the Kav alias applies only without a pack');
// defects D5 / D6 of phase 0
ok(/if \(V10 && shellName === 'desktop'\) \{ const w = window\.innerWidth \|\| 0; if \(w > 1920\) z \*= w \/ 1920; \}/.test(app), 'D5: a desktop wider than 1920 is scaled');
ok(/reset\.hidden = z === 100/.test(app), 'D6: no second "100%" in the zoom control');

console.log(fails ? 'FAILED ' + fails + ' of ' + n : 'OK ' + n + ' checks');
process.exit(fails ? 1 : 0);
