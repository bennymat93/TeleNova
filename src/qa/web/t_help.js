// V8.0 help (web/help.js + web/data/help/he.json, en.json, ru.json): run with node.
//   node src/qa/web/t_help.js
// 1. every language holds exactly the TOPIC_IDS, each complete (summary, steps, options, tips, limits, trouble, kodi,
//    related that exist), in the same tree, with the same number of steps / options / trouble rows in he, en and ru
// 2. search, resolve, breadcrumbs, back / forward, deep-link parsing, layouts, Kodi text
// 3. static: help.js is ES2019 (no ?. / ??), its CSS uses theme tokens only (no colour literals), every UI string in he/en/ru
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const H = require(path.join(WEB, 'help.js'));
let n = 0, bad = 0;
function ok(c, what) { n++; if (!c) { bad++; console.log('FAIL ' + what); } }
function eq(a, b, what) { try { assert.deepStrictEqual(a, b); ok(true, what); } catch (e) { ok(false, what + ' -> ' + JSON.stringify(a)); } }

const D = {};
for (const l of H.LANGS) D[l] = JSON.parse(fs.readFileSync(path.join(WEB, 'data', 'help', l + '.json'), 'utf8'));

// ---- 1. the texts
for (const l of H.LANGS) {
  const d = D[l];
  ok(d.lang === l, l + ': lang field');
  eq(H.check(d), [], l + ': complete (check)');
  eq(Object.keys(d.topics).sort(), H.TOPIC_IDS.slice().sort(), l + ': exactly the TOPIC_IDS');
  for (const id of H.TOPIC_IDS) ok(H.ID_RE.test(id), 'topic id form ' + id);
  for (const id of H.TOPIC_IDS) {
    const t = d.topics[id];
    ok(t.summary.length >= 20, l + ' ' + id + ': summary is a sentence');
    ok(!/TODO|lorem/i.test(JSON.stringify(t)), l + ' ' + id + ': no placeholders');
  }
}
for (const l of ['en', 'ru']) {
  eq(D[l].groups.map((g) => [g.id, g.topics]), D.he.groups.map((g) => [g.id, g.topics]), l + ': the same tree as he');
  for (const id of H.TOPIC_IDS) {
    const a = D.he.topics[id], b = D[l].topics[id];
    eq(['steps', 'options', 'tips', 'limits', 'trouble'].map((k) => b[k].length), ['steps', 'options', 'tips', 'limits', 'trouble'].map((k) => a[k].length), l + ' ' + id + ': same shape as he');
    eq(b.related, a.related, l + ' ' + id + ': same related');
    ok(!!b.kodi === !!a.kodi, l + ' ' + id + ': kodi line in step');
  }
}
// Hebrew text is Hebrew, Russian is Cyrillic, English has neither
ok(/[א-ת]/.test(D.he.topics.player.summary) && /[а-я]/i.test(D.ru.topics.player.summary) && !/[א-תа-я]/i.test(JSON.stringify(D.en.topics)), 'scripts per language');
// the help topics cover every tool the owner listed (4טו)
for (const id of ['home', 'search', 'aisearch', 'links.status', 'realdebrid', 'torrents', 'player.toolbar', 'subs.ai', 'subs.language', 'player.keys',
  'subs.sync', 'player.skipintro', 'livetv', 'radio', 'telegram', 'youtube', 'mysources', 'mysources.score', 'accounts', 'transfer', 'users', 'backup',
  'themes', 'settings', 'kodi', 'troubleshooting', 'privacy']) ok(H.has(id), 'covers ' + id);

// ---- 2. logic
eq(H.topics(), H.TOPIC_IDS, 'topics() is the tree order');
ok(H.topics() !== H.TOPIC_IDS, 'topics() is a copy');
eq(H.resolve(D.he, 'subs.ai'), 'subs.ai', 'resolve: exact');
eq(H.resolve(D.he, 'subs.ai.panel'), 'subs.ai', 'resolve: parent');
eq(H.resolve(D.he, 'Player.Keys'), 'player.keys', 'resolve: case');
eq(H.resolve(D.he, 'nothing'), null, 'resolve: unknown');
eq(H.tree(D.en).length, 6, 'tree: six groups');
eq(H.tree(D.en)[0].topics[0], {id: 'home', title: 'Home screen'}, 'tree: titles');
eq(H.find(D.en, '')[0], undefined, 'find: empty query');
eq(H.find(D.en, 'skip intro')[0].id, 'player.skipintro', 'find: title first (en)');
ok(H.find(D.he, 'דלג על הפתיח')[0].id === 'player.skipintro', 'find: Hebrew');
ok(H.find(D.ru, 'торренты').some((x) => x.id === 'torrents'), 'find: Russian');
ok(H.find(D.en, 'real-debrid').length >= 3, 'find: across topics');
eq(H.find(D.en, 'zzzqqq'), [], 'find: nothing');
ok(H.find(D.en, 'pin')[0].snip.length > 0, 'find: a snippet');
eq(H.crumbs(D.en, 'subs.ai', 'Help').map((c) => c.label), ['Help', 'Watching', 'AI subtitles'], 'crumbs');
ok(H.related(D.he, 'subs.ai').length >= 3, 'related');
eq(H.neighbours(D.en, 'home'), {prev: null, next: 'install'}, 'neighbours: first');
eq(H.neighbours(D.en, 'privacy').next, null, 'neighbours: last');
{
  const h = H.history();
  h.go('a'); h.go('b'); h.go('c');
  eq([h.back(), h.back(), h.back(), h.canBack(), h.canFwd()], ['b', 'a', 'a', false, true], 'history: back');
  eq([h.fwd(), h.cur()], ['b', 'b'], 'history: forward');
  h.go('x');
  eq([h.canFwd(), h.cur(), h.back()], [false, 'x', 'b'], 'history: a new topic drops forward');
  h.go('b');
  eq(h.cur(), 'b', 'history: same topic twice is one step');
}
eq(H.parseArg(''), {}, 'parseArg: root');
eq(H.parseArg('subs.ai'), {topic: 'subs.ai'}, 'parseArg: topic');
eq(H.parseArg('Subs.AI'), {topic: 'subs.ai'}, 'parseArg: case');
eq(H.parseArg('s=subs'), {legacy: true}, 'parseArg: 6.x section link');
eq(H.parseArg('q=telegram%20code'), {legacy: true}, 'parseArg: 6.x search link');
eq(H.parseArg('<script>'), {}, 'parseArg: junk');
eq(['phone', 'tablet', 'desktop', 'tv'].map((s) => H.layoutFor(s)), ['sheet', 'side', 'side', 'full'], 'layouts per device');
eq([H.layoutFor('desktop', 375), H.layoutFor('tv', 375), H.layoutFor('tablet', 900)], ['sheet', 'full', 'side'], 'layout: a narrow window is a sheet');
eq(H.anchor('player.skipintro'), 't-player-skipintro', 'guide anchor');
{
  const k = H.kodiText(D.he, 'subs.sync', {how: 'איך'});
  ok(k.indexOf('[B]איך[/B]') >= 0 && /\n1\. /.test(k) && k.indexOf('<') < 0, 'kodiText: Kodi marks, numbered steps');
  eq(H.kodiText(D.he, 'nothing'), '', 'kodiText: unknown');
}
// the 6.x helpers are still there (t_content.js)
ok(typeof H.search === 'function' && typeof H.text === 'function' && typeof H.fold === 'function', '6.x helpers kept');

// ---- 3. static
{
  const src = fs.readFileSync(path.join(WEB, 'help.js'), 'utf8').replace(/\r/g, '');
  ok(!/\?\.[a-zA-Z_(\[]|\?\?/.test(src.replace(/'[^'\n]*'/g, "''")), 'ES2019: no ?. / ??');
  const cssStart = src.indexOf('s.textContent = ['), cssEnd = src.indexOf("].join('')", cssStart);
  const cssText = src.slice(cssStart, cssEnd);
  ok(cssStart > 0 && cssEnd > cssStart, 'css block found');
  ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(cssText), 'CSS: theme tokens only, no colour literals');
  ok(/prefers-reduced-motion/.test(cssText), 'CSS: reduced motion');
  // every tnh_ key in he, en and ru
  const block = src.slice(src.indexOf('const I = {'), src.indexOf('if (TN && TN.i18n'));
  const keys = (l) => { const m = new RegExp('\\b' + l + ': \\{([\\s\\S]*?)\\},\\n').exec(block); return m ? (m[1].match(/\b(?:tnh|hp)_[a-z]+(?=:)/g) || []).sort() : []; };
  ok(keys('he').length > 20, 'ui strings found');
  eq(keys('en'), keys('he'), 'ui strings: en = he');
  eq(keys('ru'), keys('he'), 'ui strings: ru = he');
  for (const k of (src.match(/t\('(tnh_[a-z]+)'/g) || []).map((x) => x.slice(3, -1))) ok(keys('he').indexOf(k) >= 0, 'ui string defined: ' + k);
}
// the Kodi map lists every topic
{
  const md = fs.readFileSync(path.join(__dirname, 'help', 'KODI_HOOKS.md'), 'utf8');
  for (const id of H.TOPIC_IDS) ok(md.indexOf('`' + id + '`') >= 0, 'KODI_HOOKS.md maps ' + id);
}

console.log(bad ? `t_help: ${bad} of ${n} FAILED` : `t_help: ${n} checks OK`);
process.exit(bad ? 1 : 0);
