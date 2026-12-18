'use strict';
// 11.8.1 (owner answer 2): episodes and seasons that have not aired yet are dimmed and say when they air; Play on such
// an episode shows a toast instead of searching (11.14.1: no Play at all, src/qa/web/t_unaired_1141.js); Settings > General has a switch (default on) and a level (Light 0.75 /
// Medium 0.6 / Strong 0.4, default Medium). The day boundary is the viewer's local day (Asia/Jerusalem here), across
// midnight and both DST changes.     node src/qa/web/t_unaired.js
const path = require('path'), fs = require('fs'), vm = require('vm'), assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); };
const eq = (a, b, m) => { n++; assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m); };      // (objects from the vm realm)

const app = rd('app.js');
const block = /\/\/ 11\.8\.1: AIR start[\s\S]*?\/\/ 11\.8\.1: AIR end/.exec(app);
ok(block, 'app.js has the AIR block');
const AIR = vm.runInNewContext(block[0] + '\nAIR;', {Intl, Date, Math, Number, String, isNaN, Object});
const TZ = 'Asia/Jerusalem', at = (iso) => Date.parse(iso);

(async () => {
  // ---- the local day: midnight and DST in Asia/Jerusalem
  eq(AIR.today(at('2026-12-17T21:59:59Z'), TZ), '2026-12-17', 'winter: 23:59:59 is still the same day');
  eq(AIR.today(at('2026-12-17T22:00:00Z'), TZ), '2026-12-18', 'winter: midnight (UTC+2) is the next day');
  eq(AIR.today(at('2026-03-26T21:59:59Z'), TZ), '2026-03-26', 'the night DST starts: before midnight');
  eq(AIR.today(at('2026-03-26T22:00:00Z'), TZ), '2026-03-27', 'the night DST starts: midnight at UTC+2');
  eq(AIR.today(at('2026-03-27T20:59:59Z'), TZ), '2026-03-27', 'after DST started: 23:59:59 at UTC+3');
  eq(AIR.today(at('2026-03-27T21:00:00Z'), TZ), '2026-03-28', 'after DST started: midnight at UTC+3');
  eq(AIR.today(at('2026-10-24T21:00:00Z'), TZ), '2026-10-25', 'the night DST ends: midnight still at UTC+3');
  eq(AIR.today(at('2026-10-25T21:59:59Z'), TZ), '2026-10-25', 'after DST ended: 23:59:59 at UTC+2');
  eq(AIR.today(at('2026-10-25T22:00:00Z'), TZ), '2026-10-26', 'after DST ended: midnight at UTC+2');
  ok(/^\d{4}-\d{2}-\d{2}$/.test(AIR.today(Date.now(), 'No/Such_Zone')), 'an unknown zone falls back to the device day');
  ok(/Asia\/Jerusalem/.test(block[0]) && typeof AIR.zone() === 'string' && AIR.zone(), 'the device zone, Asia/Jerusalem when none');

  // ---- an episode airing today counts as aired from the start of that local day
  ok(AIR.unaired('2026-12-18', at('2026-12-17T21:59:59Z'), TZ), '23:59:59 the day before: not aired yet');
  ok(!AIR.unaired('2026-12-18', at('2026-12-17T22:00:00Z'), TZ), '00:00 of the air day: aired');
  ok(!AIR.unaired('2026-03-27', at('2026-03-26T22:00:00Z'), TZ), 'DST night: aired at local midnight');
  ok(AIR.unaired('2026-03-28', at('2026-03-27T20:59:59Z'), TZ) && !AIR.unaired('2026-03-28', at('2026-03-27T21:00:00Z'), TZ), 'first DST day: boundary at 21:00 UTC');
  ok(!AIR.unaired('', at('2026-12-17T12:00:00Z'), TZ) && !AIR.unaired(null, 0, TZ), 'no date: not by itself a future one');
  // a Cinemeta time is taken as the viewer's local day
  eq(AIR.day('2026-12-17T23:30:00.000Z', TZ), '2026-12-18', 'a UTC time late at night is the next local day');
  eq(AIR.day('2026-12-17', TZ), '2026-12-17', 'a bare day stays');
  eq(AIR.day('2026', TZ), '', 'a bare year is no day');

  // ---- a season's episodes
  const now = at('2026-12-17T10:00:00Z');
  const o = {now, tz: TZ};
  eq(AIR.episodes([{n: 1, date: '2026-12-10'}, {n: 2, date: '2026-12-17'}, {n: 3, date: '2026-12-24'}, {n: 4, date: ''}], o).map((x) => x.off),
     [false, false, true, true], 'dated by the day; an undated one after the last aired one is not aired');
  eq(AIR.episodes([{n: 1, date: ''}, {n: 2, date: '2026-12-01'}], o).map((x) => x.off), [false, false], 'an undated one before an aired one has aired');
  eq(AIR.episodes([{n: 1, date: ''}, {n: 2, date: ''}], Object.assign({seasonOff: true}, o)).map((x) => x.off), [true, true], 'a season not aired: all its undated ones');
  eq(AIR.episodes([{n: 5, date: ''}, {n: 6, date: ''}], Object.assign({season: 2, last: {season: 2, episode: 5}}, o)).map((x) => x.off), [false, true],
     'TMDb: undated ones up to the last aired episode have aired, later ones not');
  eq(AIR.episodes([{n: 9, date: ''}], Object.assign({season: 1, last: {season: 2, episode: 1}}, o)).map((x) => x.off), [false], 'an earlier season has aired');
  eq(AIR.episodes([{n: 1, date: '2026-12-24'}], o)[0].day, '2026-12-24', 'the mark carries its day');

  // ---- seasons and the show's last aired episode
  ok(AIR.season({season_number: 3, air_date: '2027-01-05'}, o) && !AIR.season({season_number: 2, air_date: '2026-12-17'}, o), 'a season by its first day');
  ok(AIR.season({season_number: 4}, Object.assign({last: {season: 3, episode: 8}}, o)) && !AIR.season({season_number: 3}, Object.assign({last: {season: 3, episode: 8}}, o)),
     'an undated season after the last aired one');
  ok(!AIR.season({season_number: 0}, Object.assign({last: {season: 0, episode: 0}}, o)) && !AIR.season({season_number: 2}, o), 'specials and unknown: not marked');
  eq(AIR.lastOf({last_episode_to_air: {season_number: 2, episode_number: 7}}, o), {season: 2, episode: 7}, 'last_episode_to_air');
  eq(AIR.lastOf({first_air_date: '2027-02-01'}, o), {season: 0, episode: 0}, 'a show that starts later: nothing aired');
  eq(AIR.lastOf({first_air_date: '', status: 'In Production'}, o), {season: 0, episode: 0}, 'a show in production with no date');
  eq(AIR.lastOf({first_air_date: '2001-01-01'}, o), null, 'an old show without the fact: unknown');

  // ---- the label per language
  ok(/18/.test(AIR.label('2026-12-18', 'he-IL')) && /dic|Dec/i.test(AIR.label('2026-12-18', 'en-US')) && /18/.test(AIR.label('2026-12-18', 'ru-RU')), 'the day in each language');
  eq(AIR.label('2026-12-18', 'en-US'), 'Dec 18, 2026', 'English form (the day itself, no zone shift)');
  eq(AIR.label('', 'en-US'), '', 'no day, no label');

  // ---- settings: the levels and the CSS values
  eq([AIR.vars(true, 'light').art, AIR.vars(true, 'medium').art, AIR.vars(true, 'strong').art], [0.75, 0.6, 0.4], 'Light / Medium / Strong');
  eq(AIR.vars(undefined, undefined).art, 0.6, 'default: on, Medium');
  eq(AIR.vars(true, 'bogus').art, 0.6, 'an unknown level is Medium');
  eq(AIR.vars(false, 'strong'), {art: 1, text: 1}, 'off: nothing dimmed');
  ok(AIR.vars(true, 'medium').text > 0.6 && AIR.vars(true, 'medium').text < 1, 'the text is only slightly muted');
  ok(/function applyUnaired\(\)[\s\S]{0,300}AIR\.vars\(cfg\.unaired_dim !== false, cfg\.unaired_dim_lvl\)[\s\S]{0,200}--unaired-dim[\s\S]{0,200}--unaired-text/.test(app), 'the root values come from cfg (default on)');
  ok(/applyUnaired\(\);\s+\/\/ 11\.8\.1/.test(app), 'applyCfg applies it (start, change, synced change)');
  ok(/sw\.checked = cfg\.unaired_dim !== false/.test(app) && /setCfg\('unaired_dim', sw\.checked\)/.test(app) && /setCfg\('unaired_dim_lvl', v\)/.test(app), 'the two settings are stored as cfg keys');
  ok(/AIR\.LEVELS\[cfg\.unaired_dim_lvl\] \? cfg\.unaired_dim_lvl : 'medium'/.test(app) && /lvl\.hidden = !sw\.checked/.test(app), 'the level row: Medium by default, hidden when off');
  ok(/air: Object\.freeze\(\{today: AIR\.today, day: AIR\.day, unaired: AIR\.unaired, episodes: AIR\.episodes, season: AIR\.season, lastOf: AIR\.lastOf, text: airText, toast: airToast\}\)/.test(app), 'TN.air for catalog.js');
  // ---- texts in he / en / ru
  const tx = /\/\/ 11\.8\.1: the texts of the not-aired mark[^\n]*\nI18N\.add\((\{[\s\S]*?\n\})\);/.exec(app);
  ok(tx, 'the texts block');
  const T = new Function('return ' + tx[1])();
  eq(Object.keys(T), ['he', 'en', 'ru'], 'three languages');
  for (const l of ['he', 'ru']) eq(Object.keys(T[l]).sort(), Object.keys(T.en).sort(), 'the same keys in ' + l);
  for (const l of ['he', 'en', 'ru']) for (const k of Object.keys(T[l])) ok(String(T[l][k]).trim(), `${l}.${k} is not empty`);
  ok(/%s/.test(T.he.air_on) && /%s/.test(T.en.air_toast_d) && /%s/.test(T.ru.air_s_on), 'the day goes into the line');
  // ---- CSS: the row keeps full opacity (the focus ring), the root values drive the art / text
  const css = rd('style.css');
  ok(/\.unaired>\.img,\.unaired>\.ep-still\{opacity:var\(--unaired-dim,\.6\)/.test(css) && /opacity:var\(--unaired-text,\.8\)/.test(css), 'CSS: art and text from the root values');
  ok(/html \.unaired\.unaired\.unaired:focus>\*/.test(css) && !/\.unaired\{[^}]*opacity/.test(css), 'CSS: never the row itself; a focused row undimmed');

  // ---- catalog.js: the key-less episode list (Cinemeta) - class, label, Play toast; the season card
  const FIX = at('2026-12-17T10:00:00Z'), toasts = [], opened = [];
  const fakeAir = {day: (v) => AIR.day(v, TZ), episodes: (l, x) => AIR.episodes(l, Object.assign({now: FIX, tz: TZ}, x)),
    season: (s, x) => AIR.season(s, Object.assign({now: FIX, tz: TZ}, x)), lastOf: (s) => AIR.lastOf(s, {now: FIX, tz: TZ}),
    text: (d, isS) => (d ? (isS ? 'S:' : 'E:') + d : 'unknown'), toast: (d) => toasts.push(d)};
  const el = (tag) => {
    const e = {tagName: tag, className: '', innerHTML: '', children: [], attrs: {}, style: {}, hidden: false, textContent: '',
      append(...a) { this.children.push(...a); }, remove() {}, setAttribute(k, v) { this.attrs[k] = String(v); },
      querySelector(sel) { return sel === 'h1' ? h1 : el('x'); }, insertAdjacentHTML(p, h) { this.innerHTML += h; }};
    e.classList = {add: (c) => { e.className = (e.className + ' ' + c).trim(); }, contains: (c) => e.className.split(/\s+/).includes(c), remove() {}, toggle() {}};
    return e;
  };
  const h1 = el('h1'), view = el('main'), provs = {};
  let page = null;
  const meta = {id: 'tt1234567', type: 'series', name: 'Show', videos: [
    {season: 1, episode: 1, name: 'One', released: '2026-12-10T01:00:00.000Z'},
    {season: 1, episode: 2, name: 'Two', released: '2026-12-17T01:00:00.000Z'},
    {season: 1, episode: 3, name: 'Three', released: '2026-12-24T01:00:00.000Z'},
    {season: 2, episode: 1, name: 'Next', released: '2027-03-01T01:00:00.000Z'}]};
  const TN = {i18n: {add() {}}, t: (k, ...a) => k + (a.length ? ':' + a.join(',') : ''), lang: () => 'en', rtl: () => false, on() { return () => {}; },
    registerPage: (k, f) => { if (k === 'catalog') page = f; }, registerProvider: (k, v) => { provs[k] = v; }, get: (k, d) => d, put() {},
    settings: {get: (k, d) => d, synced: () => ({})}, esc: (s) => String(s), store: {favs: () => [], history: () => []}, httpsOnly: (u) => u,
    provider: async (k) => (k === 'sources' ? {open: (q) => opened.push(q)} : provs[k] || null), load: () => Promise.resolve(),
    hasTmdbKey: () => false, page() {}, view: () => view, skeleton: () => ({remove() {}}), section: () => { const g = el('div'); view.append(g); return g; },
    card: (img, title, sub, onClick) => { const c = el('a'); c.title = title; c.sub = sub; c.onclick = onClick; return c; },
    button: () => el('button'), paint() {}, empty() {}, go() {}, air: fakeAir};
  const ctx = vm.createContext({TN, console, setTimeout, clearTimeout, Promise, Map, Set, URLSearchParams, Intl, AbortController,
    fetch: async () => ({ok: true, json: async () => ({meta})}), document: {getElementById: () => ({}), createElement: el, head: {append() {}}, activeElement: null}});
  ctx.self = ctx;
  vm.runInContext(rd('catalog.js'), ctx);
  ok(typeof page === 'function', 'catalog page registered');
  const cur = {current: () => true, rest: []};
  await page('m=tv&v=cepisodes&id=tt1234567&s=1', cur);
  const list = view.children.find((c) => /cat-eps/.test(c.className));
  ok(list && list.children.length === 3, 'three episode rows');
  const [r1, r2, r3] = list.children;
  ok(!/unaired/.test(r1.className) && !/unaired/.test(r2.className), 'aired, and airing today (local day): not dimmed');
  ok(r3.classList.contains('unaired') && /E:2026-12-24/.test(r3.innerHTML), 'not aired: class "unaired" and its "Airs" line');
  // 11.14.1 (owner: "If the video does not exist anywhere yet, there is no need for a search button."): the row is a
  // plain block now (no Play, no toast, not focusable) - was: a focusable button whose press showed a toast
  ok(r3.tagName === 'div' && !r3.onclick && !r3.attrs['aria-label'], 'not aired: a plain block, no press, no label (its text is read)');
  eq(toasts, [], 'no toast either');
  eq(opened.length, 0, '... and no source search');
  r2.onclick();
  await new Promise((r) => setTimeout(r, 5));
  ok(opened.length === 1 && opened[0].episode === 2, 'Play on an aired one searches as before');
  // the seasons page: season 2 (all future) is dimmed with its day
  view.children.length = 0;
  await page('m=tv&v=cseasons&id=tt1234567', cur);
  const g = view.children[view.children.length - 1];                  // (TN.section: the last one appended)
  ok(g && g.children.length === 2, 'two season cards');
  ok(!/unaired/.test(g.children[0].className) && g.children[1].classList.contains('unaired') && g.children[1].sub === 'S:2027-03-01', 'season 2: dimmed, "Airs <day>"');
  // the TMDb pages use the same row and the show's last aired episode
  const cat = rd('catalog.js');
  ok(/const eps = season\.episodes \|\| \[\], marks = airMarks\(eps, s, show\);/.test(cat) && /air: marks\[i\], play: \(\) => playEpisode\(show, id, s, e\)/.test(cat), 'TMDb episodes: the same mark');
  ok(/const off = !!AIR && AIR\.season\(s, airO\);/.test(cat) && /const airO = \{last: AIR \? AIR\.lastOf\(show\) : null\};/.test(cat), 'TMDb seasons: the same mark');
  ok(/if \(off\) return b;[^\n]*\n[^\n]*\n    b\.onclick = o\.play;/.test(cat), 'the Play guard (11.14.1: no press at all)');
  // without TN.air (an older shell) nothing is marked and Play works as before
  ok(/const AIR = TN\.air \|\| null;/.test(cat) && /off = !!\(o\.air && o\.air\.off && AIR\)/.test(cat), 'no TN.air: no mark');
  // app.js: the title page's seasons and the key-less episode list
  ok(/const off = AIR\.season\(s, airO\); sc\.append\(card\(/.test(app) && /off \? 'unaired' : ''/.test(app), 'title page: the seasons row');
  ok(/r\.className = 'eprow' \+ \(future \? ' unaired' : ''\);/.test(app) && /esc\(airText\(mk\.day\)\)/.test(app), 'title page: the key-less episode rows');

  console.log(`unaired: ${n} checks OK`);
})().catch((e) => { console.error(e); process.exit(1); });
