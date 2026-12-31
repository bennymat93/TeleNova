'use strict';
// node src/qa/web/t_hubgroups.js - 6.7.6: the global search page (#/search/, hub.js) follows the links sheet's rule:
// sources in one fixed order (Telegram, Real-Debrid, YouTube, the others, Dailymotion last), three results per
// source, the rest behind a "show N more from <source>" / "show less" button (.morebtn) right after the cards.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const S = require('../../../web/sources.js');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// a tiny DOM: elements with children, text, attributes and focus
let active = null;
function el(tag) {
  const e = {tagName: tag, children: [], attrs: {}, hidden: false, textContent: '', className: '',
    append(...k) { k.forEach((c) => { c.parentNode = e; e.children.push(c); }); },
    setAttribute(k, v) { e.attrs[k] = String(v); }, getAttribute(k) { return e.attrs[k]; },
    focus() { active = e; }, scrollIntoView() {}};
  Object.defineProperty(e, 'textContent', {get() { return e._t || ''; }, set(v) { e._t = String(v); if (v === '') e.children = []; }});
  return e;
}
const L = {hub_grp_more: 'Show %s more from %s', hub_grp_less: 'Show less'};
const TN = {
  i18n: {add() {}}, addHistoryHandler() {}, registerProvider() {}, registerPage() {}, esc: (x) => x,
  t: (k, ...a) => { let s = L[k] || k; a.forEach((v) => { s = s.replace('%s', v); }); return s; },
  button: (cls, text, fn) => { const b = el('button'); b.className = cls; b.textContent = text; b.onclick = fn; return b; },
  card: (img, title) => { const c = el('a'); c.title = title; return c; },
};
const sb = {TN, self: null, document: {get activeElement() { return active; }}, console, URLSearchParams, setTimeout, clearTimeout};
sb.self = sb;
vm.runInNewContext(fs.readFileSync(path.join(WEB, 'hub.js'), 'utf8'), sb, {filename: 'hub.js'});
const H = sb.TNHub;

// ---- H1: the hub's providers in the sources' fixed order (hub names: dailymotion = dm, archive = ia)
eq(H.srcOrder(S, ['tmdb', 'dailymotion', 'yt', 'archive', 'tgsearch', 'topics']), ['tgsearch', 'yt', 'archive', 'tmdb', 'topics', 'dailymotion'], 'Telegram, YouTube, the others, Dailymotion last');
eq(H.srcOrder(S, ['dailymotion', 'rd', 'live']), ['rd', 'live', 'dailymotion'], 'Real-Debrid leads without Telegram');
eq(H.srcOrder(S, ['yt', 'tblib', 'torrents', 'rd', 'telemedia', 'tgsearch']), ['tgsearch', 'telemedia', 'rd', 'torrents', 'tblib', 'yt'], 'the owner\'s order in the general search');
eq(H.srcOrder(null, ['b', 'a']), ['b', 'a'], 'no sources service: the order kept');

// ---- H2: three per source, the same cut as the links sheet
const items = (k) => Array.from({length: k}, (_, i) => ({title: 't' + i, open() {}}));
eq(H.cutOf(S, 'yt', items(8), false).rows.length, 2, 'closed: two (11.2)');
eq(H.cutOf(S, 'yt', items(8), false).more, 6, 'six wait');
eq(H.cutOf(S, 'yt', items(8), true).rows.length, 8, 'opened: all');
eq(H.cutOf(null, 'yt', items(8), false).rows.length, 2, 'fallback without the service: two too');
eq(H.cutOf(S, 'yt', items(2), true).open, false, 'two results: nothing to open');

// ---- H3: the cards and the button
{
  const grid = el('div'), slot = el('div');
  const more = H.groupCards(S, {name: 'tmdb', label: 'Titles'}, items(7), grid, slot);
  eq(grid.children.length, 2, 'two cards drawn');
  ok(slot.children[slot.children.length - 1] === more && /morebtn/.test(more.className), 'the .morebtn comes after the cards (tab order)');
  eq([more.textContent, more.hidden, more.getAttribute('aria-expanded')], ['Show 5 more from Titles', false, 'false'], 'closed button');
  active = more; more.onclick();
  eq(grid.children.length, 7, 'opened: seven cards');
  ok(active === grid.children[2], 'the focus moves to the first card that joined');
  eq([more.textContent, more.getAttribute('aria-expanded')], ['Show less', 'true'], 'show less');
  more.onclick();
  eq(grid.children.length, 2, 'closed again');
  const g2 = el('div'), s2 = el('div');
  const m2 = H.groupCards(S, {name: 'yt', label: 'YouTube'}, items(2), g2, s2);
  eq([g2.children.length, m2.hidden], [2, true], 'two results: no button');
}
const hub = fs.readFileSync(path.join(WEB, 'hub.js'), 'utf8');
// 24/12: the sections are by what a row is (titles, people, channels, radio, videos, single files); each compact one is cut like a source group
ok(/jobs\.sort\(/.test(hub) && /groupCards\(SRC, \{name: 'grp_' \+ cls/.test(hub), 'the search page sorts its sources and cuts each compact group');
ok((hub.match(/hub_grp_more: '/g) || []).length === 3 && (hub.match(/hub_grp_less: '/g) || []).length === 3, 'texts in he/en/ru');
// ---- H4 (9.4.9, 0ה): no source puts a raw release / file name on a card - every source's rows are cleaned
{
  const M = require('../../../web/matcher.js');
  const open = () => {};
  const tg = H.cleanItem({title: 'Movie.2023.1080p.WEB-DL.x264-GROUP', sub: '2.1 GB', kind: 'tg', open}, M);
  eq([tg.title, tg.raw, tg.sub], ['Movie (2023)', 'Movie.2023.1080p.WEB-DL.x264-GROUP', '1080p · WEB · H.264 · 2.1 GB'], 'Telegram file name -> clean title, tags in the sub line, raw kept apart');
  ok(typeof tg.open === 'function' && tg.kind === 'tg', 'the row still opens');
  const rd = H.cleanItem({title: 'Show.Name.S02E05.720p.HDTV.x264-LOL.mkv', sub: '720p', open}, M, 'rd');
  eq([rd.title, rd.sub], ['Show Name S02E05', 'HDTV · H.264 · 720p'], 'a tag the source already shows is not repeated');
  for (const name of ['2001: A Space Odyssey', 'Mr. Robot', 'Blade Runner 2049', 'הבורר', 'Costa Rica 4K', 'S.W.A.T.']) {
    const it = {title: name, sub: 'x', open};
    ok(H.cleanItem(it, M, 'tgsearch') === it, 'a real title is left alone: ' + name);
  }
  const ch = {title: 'Sport.5.HD.1080p.H264', kind: 'live', open};
  ok(H.cleanItem(ch, M, 'mysrc') === ch, 'channel / station names are not file names');
  // review fix: the kinds the hub's own providers really send ('wide' = IPTV / YouTube / Dailymotion, 'square' = radio,
  // '' = TMDB / Internet Archive) - names somebody wrote are never rewritten, whatever technical words they carry
  for (const [title, kind, src] of [['ESPN HD HEVC 1080p', 'wide', 'iptv'], ['Sport 5 FHD HEVC', 'wide', 'iptv'], ['Costa Rica in 4K HDR 60fps HEVC', 'wide', 'yt'],
    ['x264 vs x265 1080p comparison', 'wide', 'yt'], ['BluRay vs 4K', 'wide', 'topics'], ['Web 2.0 Summit HD 720p', 'wide', 'dailymotion'], ['Kiss.FM.Ukraine', 'square', 'radio'],
    ['kan.org.il', 'square', 'radio'], ['Blade.Runner.2049.1080p.BluRay', '', 'tmdb'], ['Some.Archive.Item.1950.720p.x264', '', 'archive'], ['Movie.2023.1080p.WEB-DL.x264', 'wide', undefined]]) {
    const row = {title, sub: 's', kind, open};
    ok(H.cleanItem(row, M, src) === row, 'not a file source (' + (src || 'no name') + ', kind "' + kind + '"): untouched - ' + title);
  }
  ok(H.cleanItem({title: 'Movie.2023.1080p.WEB-DL.x264', kind: 'movie', open}, M, 'mysrc').title === 'Movie (2023)' && H.cleanItem({title: 'Movie.2023.1080p.WEB-DL.x264', kind: 'torrent', open}, M).raw,
    'file sources are still cleaned: by the source\'s name or the row\'s kind');
  { // a number that belongs to the title stays, and cleaning never demotes the exact hit
    const br = H.cleanItem({title: 'Blade.Runner.2049.2017.2160p.UHD.BluRay.x265-GRP', kind: 'tg', open}, M);
    eq(br.title, 'Blade Runner 2049 (2017)', 'the title keeps its number');
    const other = {title: 'Runner Blade documentary 2049', kind: 'tg', open};
    ok(H.rank([other, br], 'blade runner 2049')[0] === br, 'the exact title sorts first after cleaning');
    { const best = H.bestOf([{items: [other, br]}], 'blade runner 2049'); ok(best.length === 1 && best[0] === br, '... and is in the "best" strip'); }
    const odd = Object.assign({}, br, {title: 'Blade Runner (2017)'});      // even if a title lost a word, the raw name still ranks
    ok(H.rank([other, odd], 'blade runner 2049')[0] === odd, 'rank looks at the raw name too'); }
  const it = {title: 'A.B.2020.mkv', open};
  ok(H.cleanItem(it, null, 'rd') === it && H.cleanItem(H.cleanItem(it, M, 'rd'), M, 'rd').title === 'A B (2020)', 'no cleaner: unchanged; cleaning twice is the same');
  // every source in one list: after cleaning nothing looks like a release name
  const mixed = ['Dune.Part.Two.2024.2160p.WEB-DL.DDP5.1.HEVC-GRP', '[TGx] Dune Part Two (2024) 1080p WEBRip', 'Dune_Part_Two_2024.mp4', 'Dune: Part Two', 'חולית.חלק.שני.2024.1080p.mkv']
    .map((title, i) => ({title, kind: ['tg', '', 'video', '', 'tg'][i], open}));
  const out = H.cleanItems(mixed, M, 'mysrc');
  ok(out.every((x) => !M.isReleaseName(x.title)), 'no release name left as a title: ' + out.map((x) => x.title).join(' | '));
  eq(out.map((x) => !!x.raw), [true, true, true, false, true], 'raw names kept for the details');
  // the card: clean title on the card, raw name only as its tooltip
  sb.document.baseURI = 'http://x/';
  const g = el('div'), sl = el('div');
  H.groupCards(S, {name: 'tgsearch', label: 'Telegram'}, out.slice(0, 1), g, sl);
  eq([g.children[0].title, g.children[0].attrs.title], ['Dune Part Two (2024)', mixed[0].title], 'card title is clean; the raw name is a detail');
  ok(/rank\(cleanItems\(items\.filter\([^;]*MT, j\.name\), q\)/.test(hub) && /TN\.load\('matcher'\)/.test(hub), 'the search page cleans the file sources\' rows (by the source\'s name) before ranking');
}
console.log('t_hubgroups OK (' + n + ' checks)');
