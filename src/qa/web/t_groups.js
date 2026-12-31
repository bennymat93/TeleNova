'use strict';
// node src/qa/web/t_groups.js - 6.7.6: every list of links is grouped by source in one fixed order (Telegram,
// Telemedia, Real-Debrid, torrents, the others, Dailymotion last), each source shows its best two links (11.2; three before) and keeps the rest
// behind its own "show N more" button, and Dailymotion rows wait under "show hidden" until a Player ID is set.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const S = require('../../../web/sources.js');
let n = 0;
const plain = (x) => JSON.parse(JSON.stringify(x));
// (rows made inside the test page belong to another realm: values are compared as plain data)
const eq = (a, b, m) => { assert.deepStrictEqual(plain(a), plain(b), m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// ---- O1: the order of the sources
eq(S.sourceOrder(['dm', 'ia', 'yt', 'addons', 'rd', 'tgsearch']), ['tgsearch', 'rd', 'yt', 'addons', 'ia', 'dm'], 'every known source: Telegram, Real-Debrid, YouTube, the others, Dailymotion');
eq(S.sourceOrder(['dm', 'zeta', 'yt', 'alpha', 'tgsearch']), ['tgsearch', 'yt', 'zeta', 'alpha', 'dm'], 'unknown sources keep the order they came in, before Dailymotion');
eq(S.sourceOrder(['dm']), ['dm'], 'Dailymotion alone');
eq(S.sourceOrder(['ia', 'dm', 'rd']), ['rd', 'ia', 'dm'], 'no Telegram: Real-Debrid leads');
eq(S.sourceOrder(['yt', 'yt', 'dm', 'dm']), ['yt', 'dm'], 'a name twice is one group');
eq([S.sourceOrder([]), S.sourceOrder(null)], [[], []], 'nothing');
eq(S.sourceOrder(['zeta', 'torrent', 'addons', 'yt', 'torbox', 'rd', 'tgsearch']), ['tgsearch', 'rd', 'torrent', 'torbox', 'yt', 'addons', 'zeta'], 'Telegram, Real-Debrid, torrents, then the rest');
eq(S.sourceOrder(['yt', 'addons', 'torrent', 'torbox', 'rd', 'telemedia', 'tgsearch']), ['tgsearch', 'telemedia', 'rd', 'torrent', 'torbox', 'yt', 'addons'], 'the owner (31/12): Telegram, Telemedia, Real-Debrid, torrents, the rest');
eq([{group: 'addons', rd: true, url: 'https://h/a'}, {group: 'addons', status: 'cached', url: 'https://h/b'}, {group: 'tgsearch', rd: true, url: 'https://h/c'}].map(S.bucketOf), ['rd', 'addons', 'tgsearch'], 'an add-on\'s Real-Debrid link joins Real-Debrid; another debrid service stays with the add-ons');
eq([{group: 'tgsearch', tg: {}}, {group: 'tgsearch', status: 'torrent', hash: 'a'}, {group: 'rd', hash: 'b'}, {group: 'torbox', hash: 'c'}, {group: 'addons', yt: 'x'}, {group: 'addons', hash: 'd'}, {group: 'addons', url: 'magnet:?xt=1'}, {group: 'addons', url: 'https://h/f.mkv'}, {group: 'mysrc', url: 'https://h/g.mp4'}].map(S.bucketOf),
  ['tgsearch', 'torrent', 'rd', 'torbox', 'yt', 'torrent', 'torrent', 'addons', 'mysrc'], 'bucketOf: YouTube joins YouTube, a torrent not on a debrid service joins torrents');

// ---- O2: the best three of each source, the rest behind the group's button
{
  const rows = (g, k) => Array.from({length: k}, (_, i) => ({group: g, label: g + i}));
  const groups = [{name: 'tgsearch', rows: rows('tgsearch', 15)}, {name: 'rd', rows: rows('rd', 3)}, {name: 'yt', rows: rows('yt', 4)}, {name: 'dm', rows: rows('dm', 1)}];
  const cut = S.cutGroups(groups, new Set(), 3);
  eq(S.GROUP_TOP, 2, 'two links per source (11.2)');
  eq(S.cutGroups(groups, new Set()).map((g) => [g.rows.length, g.more]), [[2, 13], [2, 1], [2, 2], [1, 0]], 'default: the best two, the rest behind "More ... links (N)"');
  eq(cut.map((g) => [g.name, g.rows.length, g.total, g.more, g.open]), [['tgsearch', 3, 15, 12, false], ['rd', 3, 3, 0, false], ['yt', 3, 4, 1, false], ['dm', 1, 1, 0, false]], 'closed: three each, the rest counted');
  eq(cut[0].rows.map((r) => r.label), ['tgsearch0', 'tgsearch1', 'tgsearch2'], 'the first three of the ranked rows, in their order');
  const open = new Set(['tgsearch', 'rd']);
  const cut2 = S.cutGroups(groups, open, 3);
  eq(cut2.map((g) => [g.rows.length, g.more, g.open]), [[15, 0, true], [3, 0, false], [3, 1, false], [1, 0, false]], 'an opened source shows everything; a source of three has nothing to open');
  eq(S.cutGroups(groups, ['yt'], 3)[2].rows.length, 4, 'the opened sources may come as a list');
  eq(S.cutGroups(groups, null, 2).map((g) => g.rows.length), [2, 2, 2, 1], 'another number of top links');
  eq(groups[0].rows.length, 15, 'the lists given are not changed');
  eq(S.cutGroups(null, null), [], 'nothing');
  // the search goes on: rows join, another source answers - what the viewer opened stays open, the rest stay at three
  const later = [{name: 'tgsearch', rows: rows('tgsearch', 22)}, {name: 'rd', rows: rows('rd', 9)}, {name: 'yt', rows: rows('yt', 4)}, {name: 'ia', rows: rows('ia', 6)}, {name: 'dm', rows: rows('dm', 1)}];
  eq(S.cutGroups(later, open, 3).map((g) => [g.name, g.rows.length, g.more, g.open]),
    [['tgsearch', 22, 0, true], ['rd', 9, 0, true], ['yt', 3, 1, false], ['ia', 3, 3, false], ['dm', 1, 0, false]], 'a progressive update: opened groups stay opened, new ones start closed');
  // a group's best three may change while the search runs: the cut follows the ranking it is given
  const better = [{name: 'yt', rows: [{label: 'new best'}].concat(rows('yt', 4))}];
  eq(S.cutGroups(better, new Set(), 3)[0].rows.map((r) => r.label), ['new best', 'yt0', 'yt1'], 'a better link that arrives later joins the top three');
  open.delete('tgsearch');
  eq(S.cutGroups(later, open, 3)[0].rows.length, 3, '"show less": back to three');
}
// rows already on the screen keep their places when a group is opened (frozenOrder under the cut)
{
  const mk = (i) => ({group: 'rd', url: 'https://h/' + i + '.mkv', label: 'r' + i});
  const all = [0, 1, 2, 3, 4, 5].map(mk);
  const [top, keys] = S.frozenOrder(undefined, S.cutGroups([{name: 'rd', rows: all}], new Set(), 3)[0].rows);
  eq(top.map((r) => r.label), ['r0', 'r1', 'r2']);
  const reranked = [all[4], all[2], all[0], all[1], all[3], all[5]];            // a test result moved r4 to the top
  const [opened] = S.frozenOrder(keys, S.cutGroups([{name: 'rd', rows: reranked}], new Set(['rd']), 3)[0].rows);
  eq(opened.map((r) => r.label), ['r0', 'r1', 'r2', 'r4', 'r3', 'r5'], 'opened: the three on the screen stay first, the others join below in their order');
}

// ---- the list itself (arrange) in a small page
function page(o) {
  o = o || {};
  const store = Object.assign({}, o.store), cfg = Object.assign({}, o.cfg), providers = {}, said = [], opened = [];
  const TN = {
    i18n: {add() {}}, t: (k, ...a) => [k].concat(a).join('|'), esc: (s) => String(s), lang: () => 'en',
    get: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), put: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
    settings: {get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; }, synced: () => o.synced || {}},
    registerProvider(name, impl) { providers[name] = impl; }, provider: async (name) => providers[name] || null,
    providers: async (kind) => Object.keys(providers).map((k) => Object.assign({name: k}, providers[k])).filter((p) => (p.kinds || []).includes(kind)),
    addTitleAction() {}, addHistoryHandler() {}, hasTmdbKey: () => false, archive: async () => [],
    modal() {}, toast(m) { said.push(m); }, button: () => ({}),
  };
  const sb = {TN, fetch: o.fetch || (() => Promise.reject(new TypeError('offline'))), AbortController, setTimeout, clearTimeout, URL, URLSearchParams, Promise, Date, console,
    document: {createElement: () => ({canPlayType: (m) => (/avc1|mp4a|matroska|vp9|webm/.test(m) ? 'probably' : '')}), getElementById: () => null},
    navigator: {onLine: true, userAgent: 'node'}, WebAssembly, BigInt, AudioContext: function () {}, open: () => null};
  sb.self = sb; sb.window = sb;
  Object.assign(sb, o.globals);
  vm.runInNewContext(fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8'), sb, {filename: 'sources.js'});
  providers.player = {kinds: ['service'], open: async (x) => { opened.push(x); return {close() {}}; }};
  return {SRC: providers.sources, providers, store, cfg, said, opened, sb};
}
const dmApi = async (url) => (/api\.dailymotion\.com/.test(url) ? {ok: true, status: 200, json: async () => ({list: [{id: 'x8abc', title: 'Film 2020 on DM', duration: 6000}, {id: 'x8abd', title: 'Film 2020 full', duration: 6100}]})}
  : Promise.reject(new TypeError('offline')));
const file = (name, i, q) => ({label: 'Film.2020.' + (q || 1080) + 'p.' + name + i + '.mkv', url: 'https://cdn.example/' + name + i + '.mkv', quality: q || 1080, size: 2e9 + i * 1e8});
function fill(P) {
  // registered in an order that is NOT the order of the screen
  P.providers.zeta = {kinds: ['source'], label: 'Zeta', sources: async () => [file('zeta', 1), file('zeta', 2)]};
  P.providers.yt = {kinds: ['source'], label: 'YouTube', sources: async () => [1, 2, 3, 4, 5].map((i) => ({label: 'Film 2020 full movie ' + i, yt: 'dQw4w9WgXc' + i, size: '1:40:00'}))};
  P.providers.rd = {kinds: ['source'], label: 'Real-Debrid', sources: async () => [1, 2, 3, 4].map((i) => Object.assign(file('rd', i), {status: 'cached'}))};
  P.providers.tgsearch = {kinds: ['source'], label: 'Telegram', sources: async () => [1, 2, 3, 4, 5, 6, 7].map((i) => ({label: 'Film.2020.1080p.tg' + i + '.mkv', quality: 1080, size: 1e9 + i * 1e8, tg: {chat_id: -1001, msg_id: i}}))};
}
const REQ = {type: 'movie', title: 'Film', year: '2020'};

(async () => {
  // ---- O1 + O2 + O3 with a Player ID: every source, in the fixed order, whatever the old settings say
  for (const cfg of [{}, {sources_tgfirst: false}, {sources_order: 'src'}, {sources_order: 'best', sources_tgfirst: false, sources_ytall: true}]) {
    const P = page({fetch: dmApi, cfg: Object.assign({sources_autotest: false, dm_player_id: 'x1abc'}, cfg)});
    fill(P);
    const out = await P.SRC.find(REQ, {});
    const ar = P.SRC.arrange(out, false);
    eq(ar.groups.map((g) => g.name), ['tgsearch', 'rd', 'yt', 'zeta', 'dm'], 'arrange ' + JSON.stringify(cfg) + ': Telegram, Real-Debrid, YouTube, the rest, Dailymotion last');
    eq(ar.kinds.map((k) => k.name), ['tgsearch', 'rd', 'yt', 'zeta', 'dm'], 'the source chips stand in the same order');
    ok(ar.groups.every((g) => g.rows.every((r) => r.group === g.name)), 'each row stands in its own source');
    eq(ar.groups.map((g) => g.rows.length), [7, 4, 5, 2, 2], 'every good link is in the list (YouTube is not cut to two any more)');
    eq([ar.ytMore, ar.hidden], [0, 0], 'no separate YouTube expander; nothing hidden');
    const cut = P.SRC.cutGroups(ar.groups, new Set());
    eq(cut.map((g) => [g.rows.length, g.more]), [[2, 5], [2, 2], [2, 3], [2, 0], [2, 0]], 'on the screen: two per source, the rest behind the button');
    eq(cut.reduce((a, g) => a + g.rows.length, 0), 10, 'a calm screen: 10 rows instead of 20');
  }
  // ---- the top three are the ranking's: a link known to play comes first in its source
  {
    const good = 'https://cdn.example/rd4.mkv';
    const P = page({cfg: {sources_autotest: false}, store: {src_linkmem: {['u:' + good]: {t: Date.now(), ok: true, why: ''}}}});
    fill(P);
    const out = await P.SRC.find(REQ, {});
    const rd = P.SRC.cutGroups(P.SRC.arrange(out, false).groups, new Set()).find((g) => g.name === 'rd');
    eq([rd.rows[0].url, rd.rows[0].verified, rd.rows.length], [good, true, 2], 'the verified link leads its source\'s top two');
    // a link tested dead leaves the top three (it is hidden with its reason), the next one takes its place
    const first = out.groups.tgsearch[0];
    const tg0 = P.SRC.cutGroups(P.SRC.arrange(out, false).groups, new Set())[0].rows.map((r) => r.label);
    out.groups.tgsearch.find((r) => r.label === tg0[0]).probe = {ok: false, why: 'failed'};
    const tg1 = P.SRC.cutGroups(P.SRC.arrange(out, false).groups, new Set())[0].rows.map((r) => r.label);
    ok(first && !tg1.includes(tg0[0]) && tg1.length === 2 && tg1[0] === tg0[1], 'a dead link gives its place to the next best');
  }
  // ---- a progressive search: groups arrive one by one; the order holds at every step and an opened group stays open
  {
    const P = page({cfg: {sources_autotest: false, dm_player_id: 'x1abc'}, fetch: dmApi});
    const gates = {};
    const gate = (k) => new Promise((r) => { gates[k] = r; });
    P.providers.tgsearch = {kinds: ['source'], label: 'Telegram', sources: async (q, o) => {
      o.onPartial([1, 2].map((i) => ({label: 'Film.2020.1080p.tg' + i + '.mkv', quality: 1080, size: 1e9 + i, tg: {chat_id: -1001, msg_id: i}})));
      await gate('tg');
      return [1, 2, 3, 4, 5, 6].map((i) => ({label: 'Film.2020.1080p.tg' + i + '.mkv', quality: 1080, size: 1e9 + i, tg: {chat_id: -1001, msg_id: i}}));
    }};
    P.providers.zeta = {kinds: ['source'], label: 'Zeta', sources: async () => { await gate('zeta'); return [1, 2, 3, 4, 5].map((i) => file('zeta', i)); }};
    const open = new Set(), steps = [];
    const snap = (out) => { const cut = P.SRC.cutGroups(P.SRC.arrange(out, false).groups, open); steps.push(cut.map((g) => g.name + ':' + g.rows.length + '/' + g.total + (g.open ? '*' : ''))); return cut; };
    const done = P.SRC.find(REQ, {onRows: () => {}});
    const wait = async (fn) => { for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 5)); };
    await wait(() => gates.tg && gates.zeta);
    await new Promise((r) => setTimeout(r, 20));
    // (find() hands the same growing object to onRows; here it is read through a second search object)
    let live = null;
    const P2done = P.SRC.find(REQ, {onRows: (o) => { live = o; }});
    await wait(() => live && live.groups.tgsearch && live.groups.dm);
    snap(live);
    eq(steps[0], ['tgsearch:2/2', 'dm:2/2'], 'first rows: Telegram first, Dailymotion last');
    gates.zeta(); await wait(() => live.groups.zeta);
    snap(live);
    eq(steps[1], ['tgsearch:2/2', 'zeta:2/5', 'dm:2/2'], 'a source that answers later goes between them, two of its five on the screen');
    open.add('zeta');                              // the viewer presses "show 2 more from Zeta"
    snap(live);
    eq(steps[2], ['tgsearch:2/2', 'zeta:5/5*', 'dm:2/2'], 'opened');
    gates.tg(); await Promise.all([done, P2done]);
    snap(live);
    eq(steps[3], ['tgsearch:2/6', 'zeta:5/5*', 'dm:2/2'], 'Telegram grew while the search ran: it stays at two, Zeta stays opened');
  }
  // ---- O3: no Dailymotion Player ID - the rows are not links: hidden, with the reason; never a dead click
  {
    const P = page({fetch: dmApi, cfg: {sources_autotest: false}});
    fill(P);
    const out = await P.SRC.find(REQ, {});
    ok(out.groups.dm && out.groups.dm.length === 2, 'Dailymotion was searched');
    const ar = P.SRC.arrange(out, false);
    eq(ar.groups.map((g) => g.name), ['tgsearch', 'rd', 'yt', 'zeta'], 'without a Player ID no Dailymotion group shows');
    eq([ar.hidden, plain(ar.why)], [2, {needdm: 2}], 'its rows are counted under "show hidden" with the reason');
    const ar2 = P.SRC.arrange(out, true);
    eq([ar2.groups.map((g) => g.name).pop(), ar2.cant], ['dm', 2], '"show hidden": the Dailymotion group, last, marked as not playable');
    eq(plain(ar2.groups[ar2.groups.length - 1].rows.map((r) => r.why)), [['needdm'], ['needdm']], 'each row carries the reason');
    await P.SRC.play(ar2.groups[ar2.groups.length - 1].rows[0], REQ, {});
    eq([P.said, P.opened.length], [['src_no_needdm'], 0], 'a click on such a row says what is missing; nothing opens');
    // "only good links" off changes nothing: a row that cannot play is hidden whatever the setting says
    const Pn = page({fetch: dmApi, cfg: {sources_autotest: false, sources_onlygood: false}});
    const outn = await Pn.SRC.find(REQ, {});
    eq([Pn.SRC.arrange(outn, false).groups.length, Pn.SRC.arrange(outn, false).hidden], [0, 2], 'only Dailymotion answered and no Player ID: an empty list with "show hidden (2)"');
  }
  // the Player ID is read through TNEmbed.dmReady() when embedplay.js is loaded; a TNEmbed without it means "no"
  {
    for (const [globals, cfg, synced, want, why] of [
      [{TNEmbed: {dmReady: () => true}}, {}, null, true, 'TNEmbed.dmReady() true'],
      [{TNEmbed: {dmReady: () => false}}, {dm_player_id: 'x1abc'}, null, false, 'TNEmbed.dmReady() false wins over the raw setting'],
      [{TNEmbed: {}}, {dm_player_id: 'x1abc'}, null, false, 'a TNEmbed without dmReady: treated as no Player ID'],
      [{TNEmbed: {dmReady: () => { throw new Error('x'); }}}, {}, null, false, 'a dmReady that throws: no'],
      [{}, {dm_player_id: 'x1abc'}, null, true, 'embedplay.js not loaded yet: this browser\'s setting'],
      [{}, {}, {dm_player_id: 'x1abc'}, true, 'embedplay.js not loaded yet: the account\'s synced setting'],
      [{}, {dm_player_id: 'not an id!'}, null, false, 'something that is not an id'],
      [{}, {}, null, false, 'nothing set']]) {
      const P = page({fetch: dmApi, globals, cfg: Object.assign({sources_autotest: false}, cfg), synced});
      fill(P);
      const ar = P.SRC.arrange(await P.SRC.find(REQ, {}), false);
      const names = ar.groups.map((g) => g.name);
      eq([names.includes('dm'), names[names.length - 1] === 'dm', P.SRC.devEnv().dmReady], [want, want, want], why);
    }
    // the pure rule
    const dm = {dm: 'x8abc', status: 'dm', group: 'dm'};
    eq([S.unplayable(dm, {dmReady: false}), S.unplayable(dm, {dmReady: true}), S.unplayable(dm, {})], ['needdm', '', ''], 'unplayable: a Dailymotion row needs the Player ID');
    eq(S.unplayable({ext: 'https://www.dailymotion.com/video/x9zzz', status: 'external'}, {dmReady: false}), 'needdm', 'a row that only has the Dailymotion page address too');
    eq(S.unplayable({yt: 'dQw4w9WgXcQ', status: 'yt'}, {dmReady: false}), '', 'YouTube does not depend on it');
    ok(S.HARD_WHY.needdm === 1, 'hidden whatever "only good links" says');
  }
  // ---- the sheet's code: one button per group, in the keys' order, opened groups kept for the life of the sheet
  {
    const src = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
    ok(/const openG = openMemo\.set;/.test(src) && (src.match(/openG\.(clear|delete)\(/g) || []).length === 1, 'the opened groups are dropped only by "show less" (never by a redraw)');
    ok(/cutGroups\(groups, openG, topN\(/.test(src) && /const topN = \(\) => GROUP_TOP;/.test(src), 'every draw cuts the groups with the viewer\'s opened set');
    ok(/querySelectorAll\('\.src_row,\.src_mb'\)/.test(src), 'Up / Down stop on a group\'s button too');
    ok(/setAttribute\('data-k', 'more:' \+ gname\)/.test(src) && /aria-expanded/.test(src), 'the button is keyed (the focus survives a redraw) and says its state');
    ok(!/ib\('order'/.test(src) && !/id="src_ft"/.test(src), 'no "order" button and no "Telegram first" switch: the order is fixed');
    const keys = ['src_grp_more', 'src_grp_less', 'src_why_needdm', 'src_no_needdm'];
    for (const k of keys) eq((src.match(new RegExp('\\b' + k + ': \'', 'g')) || []).length, 3, k + ' in he / en / ru');
    const cat = fs.readFileSync(path.join(WEB, 'catalog.js'), 'utf8');
    for (const k of ['cat_grp_more', 'cat_grp_less']) eq((cat.match(new RegExp('\\b' + k + ': \'', 'g')) || []).length, 3, k + ' in he / en / ru');
    ok(cat.indexOf('TN.view().append(tgBox);') < cat.indexOf("const g = TN.section(t(m === 'movie' ? 'cat_movies' : 'cat_series'));"), 'catalogue search: the Telegram group stands first');
    const css = fs.readFileSync(path.join(WEB, 'style.css'), 'utf8');
    ok(/\.morebtn\{[^}]*min-height:var\(--ctl\)[^}]*var\(--accent-text\)[^}]*var\(--e1\)/.test(css.replace(/\s+/g, '')) || /\.morebtn\{[^}]*min-height:var\(--ctl\)/.test(css), 'the button uses the design tokens');
    ok(/html\[data-shell="phone"\] \.morebtn\{width:100%/.test(css), 'a full row on a phone');
  }
  // ---- O4: no advertising of our own in these files
  {
    for (const f of ['sources.js', 'tgsearch.js', 'catalog.js']) {
      const src = fs.readFileSync(path.join(WEB, f), 'utf8');
      ok(!/googlesyndication|doubleclick|adsbygoogle|googletag|admob|adservice|taboola|outbrain|prebid/i.test(src), f + ': no ad network code');
    }
  }
  // ---- review fixes: one Player ID rule in sources.js and embedplay.js; state kept across pick(); cross-source failover
  eq(S.dmPidOf('x8lr5'), 'x8lr5', 'plain id');
  eq(S.dmPidOf(' https://geo.dailymotion.com/player/x8lr5.html '), 'x8lr5', 'pasted player address gives its id');
  eq(S.dmPidOf('<script src="https://geo.dailymotion.com/libs/player/xab12.js"></script>'), 'xab12', 'pasted SDK script');
  eq(S.dmPidOf('abcdefghijklmnopq'), '', '17 characters is not an id (same as embedplay.js)');
  eq(S.dmPidOf('ab'), '', 'too short');
  {
    const src = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
    ok(/openMemo\.q !== pickId\(\)/.test(src), 'opened groups are kept per title across pick()');
    ok(/findIndex\(\(r\) => rowKey\(r\) === picked\.k\)/.test(src), 'the group holding the chosen row opens on the way back');
    ok(/const cross = rest\.filter/.test(src), 'failover takes known-good links of other sources first');
    const hub = fs.readFileSync(path.join(WEB, 'hub.js'), 'utf8');
    ok(/if \(!dmOk\(\)\) return \[\];/.test(hub), 'hub search lists no Dailymotion results without a Player ID');
    ok(/if \(!dmOk\(\)\) \{ fail/.test(hub), 'hub playDm stops without a Player ID (no alt cascade)');
    ok(/'dm_player_id'\]/.test(fs.readFileSync(path.join(WEB, 'websync.js'), 'utf8')), 'dm_player_id reaches the synced settings');
  }
  console.log('t_groups OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
