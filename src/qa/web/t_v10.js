'use strict';
// node t_v10.js - V10 U2: the new shell behind the flag ui_v10 (web/v10.js, web/v10.css, the marked places of app.js,
// theme.js, sw.js). The plain logic runs here; the rest is checked as text. No DOM, no network.
//   - the side menu (8 entries since 11.6.0) and the phone bar (7), and PLAN 7b: every page of 9.4.9 keeps a way in (walker routes, old menus, module pages)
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
// 11.6.0 (owner's ask): Favourites right under Series in the side menu; the phone bar keeps its seven cells
// 11.6.0 (owner's ask): Continue watching (web/marks.js) right after Favourites; on the phone it stays on More too
eq(V.NAV.map((x) => x[0]), ['', 'movies', 'tv', 'favs', 'continue', 'live', 'hub', 'ha', 'menu'], 'nine entries: Home, Movies, Series, Favourites, Continue watching, Live, Search, Smart home, More');
eq(V.TABS.map((x) => x[0]), ['', 'movies', 'tv', 'live', 'hub', 'ha', 'menu'], 'phone bar: seven cells, no Favourites / Continue watching');
ok(V.NAV.find((x) => x[0] === 'favs')[1] === 'heart', 'Favourites: the heart line icon');
ok(V.MORE.mine.some((it) => it[0] === 'continue'), 'Continue watching is on the More page (the phone reaches it there)');
eq([V.backHash('continue', '', SC), V.backHash('continue', 'history', SC), V.backHash('continue', 'history/tv:1:2:3', SC), V.owner('continue', 'history', SC)],
   ['#/', '#/continue', '#/continue/history', 'continue'], 'Continue watching: Back from History / one video\'s stops; the lit entry');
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
for (const k of ['mysources', 'radio', 'history', 'favs', 'browse', 'youtube', 'topics', 'telegram', 'srcedit', 'users', 'services', 'backup', 'settings', 'transfer', 'devcheck', 'faults', 'stats', 'info', 'sleep', 'update'])
  ok(inMore(k), '7b: "' + k + '" is on the More page');
eq([reach.hub, reach.movies, reach.tv, reach.live, reach[''], reach.menu, reach.favs], ['nav', 'nav', 'nav', 'nav', 'nav', 'nav', 'nav'], '7b: Search, Movies, Series, Live, Favourites are menu entries');
eq([reach.aio, reach.gdrive, reach.tglogin, reach.mine], ['via:services', 'via:backup', 'via:settings', 'via:favs'], '7b: pages behind another page');
for (const k of Object.keys(V.VIA)) ok(V.VIA[k] in reach, 'the way in to "' + k + '" exists: ' + V.VIA[k]);
// review: the VIA table is hand-written, so each page in it must really be linked by the app's code (a comment is no link)
const code = fs.readdirSync(path.join(ROOT, 'web')).filter((f) => /\.js$/.test(f) && f !== 'v10.js').map((f) => rd(f).replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')).join('\n') + idx;
// 11.5.2: 'library' (the on / off switches) is linked from Edit sources too
for (const k of Object.keys(V.VIA)) ok(new RegExp("#/" + k + "(?![a-z_])|go\\('" + k + "'|\\['" + k + "', '").test(code), 'some page links to "' + k + '"');
{
  const pl = rd('player.js'), sw1 = pl.slice(pl.indexOf('async function switchLink('));
  ok(/s\.jumpCtl = null; s\.jumpRow = null; c\.abort\(\)/.test(sw1.slice(0, 500)) && /const busy = !!s\.jumpCtl && x\.row === s\.jumpRow/.test(pl), 'review: a failover takes the "checking" mark off the strip');
  ok(/if \(r\.tg\) return out\('ready', 'tested'\);\s+const until = \(p\.at \|\| 0\) \+ TESTED_MS;/.test(rd('sources.js')), 'review: a tested web address is "ready" for a limited time');
}

// ---- Back and the lit entry
eq([V.backHash('radio', '', SC), V.backHash('favs', '', SC), V.backHash('history', '', SC), V.backHash('telegram', '', SC), V.backHash('devcheck', '', SC)],
   ['#/live', '#/', '#/menu', '#/menu', '#/menu'], 'Back: Radio -> Live; Favourites (a menu entry, 11.6.0) -> Home; the pages of More -> More');
eq([V.backHash('gdrive', '', SC), V.backHash('search', 'x', SC), V.backHash('catalog', '', SC), V.backHash('status', '', SC)],
   [SC.backHash('gdrive', ''), SC.backHash('search', 'x'), SC.backHash('catalog', ''), SC.backHash('status', '')], 'Back: unchanged where V10 says nothing');
eq([V.owner('', '', SC), V.owner('radio', '', SC), V.owner('live', '', SC), V.owner('search', 'x', SC), V.owner('settings', 'app', SC), V.owner('favs', '', SC), V.owner('gdrive', '', SC), V.owner('browse', '', SC)],
   ['', 'live', 'live', 'hub', 'menu', 'favs', 'menu', 'movies'], 'the lit menu entry');
eq([V.owner('mine', 'favs', SC), V.owner('history', '', SC)], ['menu', 'menu'], 'My list tabs / History still light More');
ok(/TAB_ITEMS = V10 \? \(V10\.TABS \|\| V10\.NAV\)/.test(app) && /if \(V10 && own && !items\.some\(\(it\) => it && it\[0\] === own\)\) own = 'menu';/.test(app), 'app.js: the phone bar uses TABS; Favourites lights More there');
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
ok(theme.indexOf("getItem(UIKEY) !== '0'") > 0, 'M+R: V10 is on unless bn_ui_v10 = 0 (old interface fallback)');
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
// 11.15: the rule moved to web/fit.js autoScale (v10 && w > 1920 -> w / 1920); applyZoom keeps it where fit.js is missing
ok(/if \(!fitRes && V10 && shellName === 'desktop'\) \{ const w = window\.innerWidth \|\| 0; if \(w > 1920\) z \*= w \/ 1920; \}/.test(app) &&
   /if \(o && o\.v10 && w > 1920\) \{ s = w \/ 1920;/.test(rd('fit.js')), 'D5: a desktop wider than 1920 is scaled');
ok(/reset\.hidden = z === 100/.test(app), 'D6: no second "100%" in the zoom control');

// ================================================================ U3: title page, ladder, search, press feedback, dialogs
{
  const sources = rd('sources.js');
  // the ladder's facts (filter chips) come only from what a row carries
  const F = V.ladderFacts;
  eq(V.LAD_F, ['all', 'ready', 'q4', 'q3', 'heb', 'subs'], 'ladder chips: all, ready, 4K, 1080p, Hebrew, subtitles');
  eq(F({quality: 2160}).q4 && !F({quality: 2160}).q3, true, '2160 = 4K, not 1080p');
  eq(F({quality: 1080}).q3 && !F({quality: 1080}).q4, true, '1080 = 1080p');
  eq(F({quality: 720}).q3 || F({quality: 720}).q4, false, '720 is neither');
  eq(F({probe: {ok: true}}).ready, true, 'a link that answered the test is ready');
  eq(F({verified: true}).ready, true, 'a kept good start is ready');
  eq(F({}, {state: 'cached'}).ready, true, 'a Real-Debrid ok verdict is ready');
  eq(F({verified: true, probe: {ok: false}}).ready, false, 'a failed test is never ready');
  eq(F({dead: true, verified: true}).ready, false, 'a dead row is never ready');
  eq(F({status: 'cached'}).ready, false, '"cached" alone is not ready (phase1/13: error 35)');
  eq(F({lang: 'en,he'}).heb, true, 'Hebrew from the row language list');
  eq(F({alang: {codes: ['en', 'he'], how: 'file'}}).heb, true, 'Hebrew from the sound tracks of the file');
  eq(F({lang: 'he_sub'}).subs && !F({lang: 'he_sub'}).heb, true, 'Hebrew subtitles count as subtitles, not as Hebrew sound');
  eq(F({lang: 'hebrew'}).heb, false, 'only the parsed code counts');
  eq(F({subs: [{}]}).subs && F({probe: {sniff: {subs: true}}}).subs && !F({subs: []}).subs, true, 'subtitles: external list or an embedded track');
  eq(F(null).all && !F(undefined).ready, true, 'no row: counted under "all" only');
  eq(V.ladderCount([{quality: 2160, probe: {ok: true}}, {quality: 1080, lang: 'he'}, {quality: 1080, subs: [1], dead: true}]),
     {all: 3, ready: 1, q4: 1, q3: 2, heb: 1, subs: 1}, 'counts per chip');
  // every part of the 9.4.9 row is placed exactly once in the ladder row (nothing dropped)
  const pm = /const PARTS = \[([^\]]+)\]/.exec(sources);
  ok(!!pm, 'sources.js names the parts of a row');
  const PARTS = pm ? pm[1].split(',').map((s) => s.trim().replace(/'/g, '')) : [];
  const P = {};
  PARTS.concat(['name', 'st']).forEach((k) => { P[k] = '<' + k + '/>'; });
  const row = V.ladderRow(P, {});
  PARTS.concat(['name', 'st']).forEach((k) => ok(row.split('<' + k + '/>').length === 2, 'ladder row places "' + k + '" once'));
  ok((row.match(/<span class="vl-/g) || []).length === 6, 'ladder row: 5 columns + the caption line');
  ok(V.ladderRow({}, {}).indexOf('undefined') < 0, 'ladder row: missing parts are empty');
  // flag off = the 9.4.9 row, byte for byte: the parts are built in the order of PARTS and joined the old way
  const body = sources.slice(sources.indexOf('return {', sources.indexOf('function rowParts(')), sources.indexOf('const v10ui = ')).replace(/^\s*\/\/.*$/gm, '');
  const keys = (body.match(/(?:^ {6}|, )([a-z0-9]+): /gm) || []).map((s) => s.replace(/^,/, '').trim().replace(/:$/, ''));
  eq(keys, PARTS.concat(['name', 'st']), 'rowParts builds the parts in the 9.4.9 order');
  ok(/return P\.name \+ P\.st \+ `<span class="src_meta">\$\{PARTS\.map\(\(k\) => P\[k\]\)\.filter\(Boolean\)\.join\(''\)\}<\/span>`;/.test(sources), 'flag off: the old row join');
  ok(/const v10ui = \(\) => G\.TNV10 && typeof G\.TNV10\.ladderRow === 'function' && document\.documentElement\.getAttribute\('data-ui'\) === 'v10'/.test(sources), 'sources.js asks V10 only with the flag on');
  ok(/b\._r = r;/.test(sources) && /V\.ladder\(box, \{rows: /.test(sources) && /V\.stage\(r\.el, 'resolve', r\)/.test(sources), 'sources.js hooks: row facts, chips, press stage');
  // press feedback: the label is set inside the press, before anything is awaited; no layout read
  const pl = sources.slice(sources.indexOf('async function playRow(r, q, ctx)'), sources.indexOf('const perf = perfBegin(r, q);'));
  const sti = pl.indexOf("V.stage(r.el, 'resolve', r)"), ci = pl.indexOf('const cant = unplayable(');
  ok(sti > 0 && ci > 0 && pl.slice(ci, sti).indexOf('await ') < 0, 'press stage: set right after the last check, nothing awaited before it');
  ok(/if \(!r\.url && !r\.tg && !r\.yt && !r\.dm && V\.painted\) await V\.painted\(\);/.test(sources), 'press stage: a row that needs the network first lets the label paint (one frame)');
  const st = src.slice(src.indexOf('function stage('), src.indexOf('const api = '));
  ok(st.length > 100 && !/getBoundingClientRect|offsetTop|offsetHeight|offsetWidth/.test(st), 'press stage: no layout read');
  // texts of U3 in the three languages
  for (const k of ['lf', 'lf_all', 'lf_ready', 'lf_q4', 'lf_q3', 'lf_heb', 'lf_subs', 'lf_none', 'st_resolve', 'st_buffer']) {
    for (const l of ['he', 'en', 'ru']) ok(typeof V.T[l][k] === 'string' && V.T[l][k].length > 1, 'text ' + l + '.' + k);
  }
  ok(V.text('he', 'st_resolve') !== V.text('en', 'st_resolve'), 'stage label is translated');
  // flag off: every U3 change of a 9.4.9 file is behind the flag
  const hub = rd('hub.js'), player = rd('player.js'), meta = rd('metaindex.js');
  ok(/backdrop: d\.backdrop_path && !V10 \?/.test(app) && /if \(V10\) h\.classList\.add\('vtitle'\)/.test(app), 'title page: no backdrop only with V10');
  ok(/if \(V10 && \/\^\(INPUT\|TEXTAREA\)\$\/\.test\(el\.tagName\)/.test(app), 'D2 / D9: first focus never a text field (V10)');
  ok(/let touch = sh === 'tv' \|\| sh === 'phone' \|\| sh === 'tablet';/.test(hub) && /if \(!touch\) f\.firstChild\.focus\(\);/.test(hub), 'D2 / D9: the hub field is not focused on a TV / phone / tablet (both looks)');
  ok(/v10\(\) \? `\$\{TN\.t\('results'\)\} “\\u2068\$\{q\}\\u2069”` : `\$\{TN\.t\('results'\)\} “\$\{q\}”`/.test(hub), 'D4: the query is isolated in the title (V10)');
  ok(/goLbl === 'cat_search' && document\.documentElement\.getAttribute\('data-ui'\) === 'v10'/.test(meta), 'D3: no raw key on the catalogue search button (V10)');
  // (RD start, 9.7.2, made this the rule of both interfaces: the "v10 &&" guard is gone, the V10 behaviour is the same)
  ok(/if \((?:v10 && )?x && !s\.started\) poke\(\);/.test(player) && /\((?:v10 && )?!s\.started && !!status\.textContent\)/.test(player), 'D13: a status line before the start keeps the controls up (V10)');
  // D12: no inline grid style on dialogs - the existing .detail.one class
  for (const f of ['epg.js', 'radio.js', 'telegram.js', 'tgsearch.js']) ok(rd(f).indexOf('style="grid-template-columns:1fr"') < 0, 'D12: ' + f + ' uses .detail.one');
  ok(/\.detail\.one\{grid-template-columns:1fr\}/.test(rd('style.css')), 'D12: .detail.one exists');
  // D1 / D11 in v10.css: the mode button after the field; the menu with names the theme defines
  ok(/\.search>\.ais-mbtn[^{]*\{[^}]*order:2/.test(css), 'D1: the mode selector sits after the field');
  ok(!/--hover|--panel\b/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'D11: v10.css uses no undefined token');
  ok(/html\[data-ui="v10"\] \.ais-opt:focus\{/.test(css), 'D11: the search-mode menu has the V10 focus');
}

// ---- U4: readiness marks, the source strip
(async () => {
  const sources = rd('sources.js'), player = rd('player.js');
  eq([null, undefined, {}, {state: ''}, {state: 'x'}, {state: 'ready', until: Date.now() - 1}].map((v) => V.markHtml(v, 'en')), ['', '', '', '', '', ''], 'no mark without a live verdict');
  for (const l of ['he', 'en', 'ru']) for (const s of V.MARKS) ok(V.markHtml({state: s}, l).indexOf('data-s="' + s + '"') > 0 && V.markHtml({state: s}, l).indexOf(V.T[l]['rd_' + s]) > 0, 'mark ' + s + ' has its word (' + l + ')');
  for (const k of ['sp_title', 'sp_now', 'sp_all', 'sp_go']) for (const l of ['he', 'en', 'ru']) ok(typeof V.T[l][k] === 'string' && V.T[l][k].length > 2, 'text ' + l + '.' + k);
  for (const r of [{}, {status: 'cached', label: '[RD+] x'}, {verified: true}, {rdv: {ok: true}}]) ok(V.ladderRow({}, r, {state: ''}).indexOf('vmark') < 0 && V.ladderRow({}, r).indexOf('vmark') < 0, 'ladder row: no verdict, no mark, whatever the row says of itself');
  eq([V.ladderFacts({rdv: {ok: true}}).ready, V.ladderFacts({}, {state: 'cached'}).ready, V.ladderFacts({}, {state: ''}).ready, V.ladderFacts({dead: true}, {state: 'ready'}).ready], [false, true, false, false], 'the "works" chip reads the verdict, not row.rdv');
  const b = [['a', ''], ['b', 'dead'], ['c', 'cached'], ['n', 'ready', 1], ['d', ''], ['e', 'ready'], ['f', 'preparing']].map((x) => ({id: x[0], ready: {state: x[1]}, now: !!x[2]}));
  eq(V.stripPick(b).map((x) => x.id), ['n', 'e', 'c', 'f'], 'strip: now, then ready / cached / being checked; never a dead one');
  eq(V.stripPick(b.slice(0, 2)).map((x) => x.id), ['a'], 'strip: an unknown link is offered (without a mark)');
  ok(V.stripRow({name: '<b>"x'}, {state: ''}, 'en').indexOf('vmark') < 0 && V.stripRow({name: '<b>"x'}, null, 'en').indexOf('&lt;b&gt;') > 0, 'strip row: no verdict, no mark; the name is escaped');
  ok((src.match(/class="vmark"/g) || []).length === 1 && sources.indexOf('vmark') < 0 && player.indexOf('vmark') < 0 && app.indexOf('vmark') < 0, 'markHtml is the one place that draws a mark');
  ok(/function stripOn\(\) \{ return !!\(v10 && /.test(player) && /if \(V10 && first\) V10\.titleMark/.test(app), 'flag off: no strip, no title mark');
  // the chain: the viewer's choice
  const C = require(path.join(WEB, 'sources.js')), mk = (k) => ({id: k, url: 'https://x/' + k});
  const x1 = mk('1'), x2 = mk('2'), x3 = mk('3'), bad = [];
  const ch = C.linkChain({first: x1, rows: [x2, x3], onBad: (r, w) => bad.push(r.id + w), resolve: async (r) => (r === x2 ? {bad: 'gone'} : {url: r.url})});
  eq([(await ch.jump(x2)).bad, ch.current().id, bad, ch.n()], ['gone', '1', ['2gone'], 1], 'jump: a dead choice leaves the playing link as it is');
  const j = await ch.jump(x3);
  eq([j.url, ch.current().id, ch.n(), ch.peek().map((r) => r.id)], ['https://x/3', '3', 1, ['1']], 'jump: the choice plays, is no "try", and the link that worked is next in line');
  const nx = await ch.next('failed');
  eq([nx && nx.row.id, bad], ['1', ['2gone', '3failed']], 'the choice fails later: back to the link that worked');
  const ac = new AbortController(); let closed = 0;
  const p = ch.jump(mk('4'), ac.signal, async () => { await new Promise((r) => setTimeout(r, 5)); return {url: 'u', close: () => { closed++; }}; });
  ac.abort();
  eq([await p, ch.current().id, closed], [null, '1', 1], 'a cancelled choice changes nothing and closes what it opened');
})().catch((e) => { fails++; console.log('FAIL U4 threw', e); }).then(() => {
console.log(fails ? 'FAILED ' + fails + ' of ' + n : 'OK ' + n + ' checks');
process.exit(fails ? 1 : 0);
});
