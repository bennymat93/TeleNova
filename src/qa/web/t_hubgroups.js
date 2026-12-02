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
eq(H.srcOrder(null, ['b', 'a']), ['b', 'a'], 'no sources service: the order kept');

// ---- H2: three per source, the same cut as the links sheet
const items = (k) => Array.from({length: k}, (_, i) => ({title: 't' + i, open() {}}));
eq(H.cutOf(S, 'yt', items(8), false).rows.length, 3, 'closed: three');
eq(H.cutOf(S, 'yt', items(8), false).more, 5, 'five wait');
eq(H.cutOf(S, 'yt', items(8), true).rows.length, 8, 'opened: all');
eq(H.cutOf(null, 'yt', items(8), false).rows.length, 3, 'fallback without the service: three too');
eq(H.cutOf(S, 'yt', items(2), true).open, false, 'two results: nothing to open');

// ---- H3: the cards and the button
{
  const grid = el('div'), slot = el('div');
  const more = H.groupCards(S, {name: 'tmdb', label: 'Titles'}, items(7), grid, slot);
  eq(grid.children.length, 3, 'three cards drawn');
  ok(slot.children[slot.children.length - 1] === more && /morebtn/.test(more.className), 'the .morebtn comes after the cards (tab order)');
  eq([more.textContent, more.hidden, more.getAttribute('aria-expanded')], ['Show 4 more from Titles', false, 'false'], 'closed button');
  active = more; more.onclick();
  eq(grid.children.length, 7, 'opened: seven cards');
  ok(active === grid.children[3], 'the focus moves to the first card that joined');
  eq([more.textContent, more.getAttribute('aria-expanded')], ['Show less', 'true'], 'show less');
  more.onclick();
  eq(grid.children.length, 3, 'closed again');
  const g2 = el('div'), s2 = el('div');
  const m2 = H.groupCards(S, {name: 'yt', label: 'YouTube'}, items(3), g2, s2);
  eq([g2.children.length, m2.hidden], [3, true], 'three results: no button');
}
const hub = fs.readFileSync(path.join(WEB, 'hub.js'), 'utf8');
ok(/jobs\.sort\(/.test(hub) && /groupCards\(SRC, j, items/.test(hub), 'the search page sorts its sources and cuts each group');
ok((hub.match(/hub_grp_more: '/g) || []).length === 3 && (hub.match(/hub_grp_less: '/g) || []).length === 3, 'texts in he/en/ru');
console.log('t_hubgroups OK (' + n + ' checks)');
