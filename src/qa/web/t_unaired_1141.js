'use strict';
// node src/qa/web/t_unaired_1141.js - 11.14.1, the owner: "If the video does not exist anywhere yet, there is no need for
// a search button." An episode / film whose air or release day (the viewer's local day, app.js AIR = TN.air) is after
// today has no Play / link-search, whether the dimming is on or off; it keeps its name, day and plot. Unknown day = out.
//  1. catalog.js episodeRow: a not-aired row is a plain block (no press, not focusable); aired rows stay Play buttons;
//     no TN.air = every row a button as before; the list's focus comes back to a Play row after a redraw
//  2. sources.js title Play: none for a film not out yet; a bare year / no TN.air / a released film = Play
//  3. sources.js nextEpisode (title page "Next episode", the player's Next button, card and countdown): only an aired one
// No network, no browser. Ends with "t_unaired_1141 OK".
const path = require('path'), fs = require('fs'), vm = require('vm'), assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); };
const eq = (a, b, m) => { n++; assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m); };

const app = rd('app.js'), cat = rd('catalog.js'), src = rd('sources.js'), css = rd('style.css');
const block = /\/\/ 11\.8\.1: AIR start[\s\S]*?\/\/ 11\.8\.1: AIR end/.exec(app);
ok(block, 'app.js has the AIR block');
const AIR = vm.runInNewContext(block[0] + '\nAIR;', {Intl, Date, Math, Number, String, isNaN, Object});
const TZ = 'Asia/Jerusalem', FIX = Date.parse('2026-12-17T10:00:00Z');
// TN.air as app.js exports it, at a fixed "now" in Jerusalem
const fakeAir = (toasts) => ({today: () => AIR.today(FIX, TZ), day: (v) => AIR.day(v, TZ), unaired: (v) => AIR.unaired(v, FIX, TZ),
  episodes: (l, x) => AIR.episodes(l, Object.assign({now: FIX, tz: TZ}, x)), season: (s, x) => AIR.season(s, Object.assign({now: FIX, tz: TZ}, x)),
  lastOf: (s) => AIR.lastOf(s, {now: FIX, tz: TZ}), text: (d) => (d ? 'E:' + d : 'unknown'), toast: (d) => toasts.push(d)});

// ---------------------------------------------------------------- a tiny page for catalog.js
function el(tag) {
  const e = {tagName: tag, className: '', innerHTML: '', children: [], attrs: {}, style: {}, hidden: false, textContent: '', focused: 0,
    append(...a) { this.children.push(...a); }, remove() { e.gone = true; }, setAttribute(k, v) { this.attrs[k] = String(v); },
    querySelector(sel) { return sel === 'h1' ? H1 : sel === '.cat-eps' ? (VIEW.children.find((c) => /cat-eps/.test(c.className) && !c.gone) || null) : el('x'); },
    insertAdjacentHTML(p, h) { this.innerHTML += h; }, contains(x) { return this.children.indexOf(x) >= 0; }, focus() { e.focused++; }};
  e.classList = {add: (c) => { e.className = (e.className + ' ' + c).trim(); }, contains: (c) => e.className.split(/\s+/).includes(c), remove() {}, toggle() {}};
  return e;
}
let H1 = null, VIEW = null;
async function catalog(o) {
  H1 = el('h1'); VIEW = el('main');
  const provs = {}, opened = [], toasts = [], focused = [];
  let page = null;
  const doc = {getElementById: () => ({}), createElement: el, head: {append() {}}, activeElement: null};
  const TN = {i18n: {add() {}}, t: (k, ...a) => k + (a.length ? ':' + a.join(',') : ''), lang: () => o.lang || 'en', rtl: () => false, on() { return () => {}; },
    registerPage: (k, f) => { if (k === 'catalog') page = f; }, registerProvider: (k, v) => { provs[k] = v; }, get: (k, d) => d, put() {},
    settings: {get: (k, d) => (k === 'unaired_dim' ? o.dim : d), synced: () => ({})}, esc: (s) => String(s), store: {favs: () => [], history: () => []}, httpsOnly: (u) => u,
    provider: async (k) => (k === 'sources' ? {open: (q) => opened.push(q)} : provs[k] || null), load: () => Promise.resolve(),
    hasTmdbKey: () => !!o.tmdb, tmdb: async (p) => o.tmdb(p), tmdbImg: (p) => p, page() {}, view: () => VIEW, skeleton: () => ({remove() {}}),
    section: () => { const g = el('div'); VIEW.append(g); return g; }, card: (img, title, sub, onClick) => { const c = el('a'); c.title = title; c.sub = sub; c.onclick = onClick; return c; },
    button: () => el('button'), paint() {}, empty() {}, go() {}, focus: (x) => focused.push(x)};
  if (o.air !== false) TN.air = fakeAir(toasts);
  const ctx = vm.createContext({TN, console, setTimeout, clearTimeout, Promise, Map, Set, URLSearchParams, Intl, AbortController,
    fetch: async () => ({ok: true, json: async () => ({meta: o.meta || {}})}), document: doc});
  ctx.self = ctx;
  vm.runInContext(cat, ctx);
  await page(o.route, {current: () => true, rest: []});
  const list = VIEW.children.find((c) => /cat-eps/.test(c.className) && !c.gone);
  return {list, opened, toasts, focused, doc};
}
const META = {id: 'tt1234567', type: 'series', name: 'Show', videos: [
  {season: 1, episode: 1, name: 'One', released: '2026-12-10T01:00:00.000Z'},
  {season: 1, episode: 2, name: 'Two', released: '2026-12-17T01:00:00.000Z'},
  {season: 1, episode: 3, name: 'Three', released: '2026-12-24T01:00:00.000Z'}]};

// ---------------------------------------------------------------- a tiny page for sources.js
function sources(o) {
  const hooks = [], providers = {};
  const btn = (cls, label, fn) => ({cls, textContent: label, attrs: {}, onclick: fn, setAttribute(k, v) { this.attrs[k] = String(v); }, removeAttribute(k) { delete this.attrs[k]; }});
  const TN = {i18n: {add() {}}, t: (k, ...a) => [k].concat(a).join('|'), esc: (s) => String(s), lang: () => 'en', get: (k, d) => d, put() {},
    settings: {get: (k, d) => d, set() {}}, registerProvider(name, impl) { providers[name] = impl; }, provider: async (name) => providers[name] || null,
    providers: async () => [], addTitleAction(fn) { hooks.push(fn); }, addHistoryHandler() {}, hasTmdbKey: () => true, archive: async () => [],
    tmdb: async (p) => o.tmdb(p), button: btn, store: {history: () => o.history || []}, closeModal() {}, go() {}, link: () => '#', toast() {}, modal() {}};
  if (o.air !== false) TN.air = fakeAir([]);
  const sb = {TN, fetch: () => Promise.reject(new TypeError('offline')), AbortController, setTimeout, clearTimeout, URL, URLSearchParams, Promise, Date, console,
    document: {createElement: () => ({canPlayType: () => ''}), getElementById: () => null}, navigator: {onLine: true, userAgent: 'node'}, WebAssembly, BigInt};
  sb.self = sb; sb.window = sb;
  vm.runInNewContext(src, sb, {filename: 'sources.js'});
  // the title page: the buttons the hooks put in the actions row
  const title = (info) => {
    const acts = {list: [], prepend(b) { this.list.unshift(b); }, append(b) { this.list.push(b); }, querySelector: () => null};
    hooks.forEach((f) => f(acts, info));
    return acts.list;
  };
  return {SRC: providers.sources, title};
}

(async () => {
  // ---- 1. the episode list (key-less Cinemeta page; the TMDb page uses the same row)
  for (const dim of [true, false]) {
    const P = await catalog({route: 'm=tv&v=cepisodes&id=tt1234567&s=1', meta: META, dim});
    const [r1, r2, r3] = P.list.children;
    ok(r1.tagName === 'button' && r2.tagName === 'button', `dimming ${dim ? 'on' : 'off'}: aired and airing today are Play buttons`);
    ok(r3.tagName === 'div' && r3.classList.contains('unaired') && !r3.onclick, `dimming ${dim ? 'on' : 'off'}: not aired - a plain block, no Play`);
    ok(/Three/.test(r3.innerHTML) && /E:2026-12-24/.test(r3.innerHTML), '... its name and "Airs <day>" stay');
    ok(!('aria-label' in r3.attrs) && !('tabindex' in r3.attrs), '... no label on a plain block, no tabindex (the remote does not land on it)');
    r2.onclick();
    await new Promise((r) => setTimeout(r, 5));
    eq([P.opened.length, P.opened[0].episode, P.toasts.length], [1, 2, 0], 'Play on an aired one searches; nothing toasts');
  }
  ok(!/unaired_dim/.test(cat), 'catalog.js never reads the dimming switch: the switch only changes the look');
  {
    const P = await catalog({route: 'm=tv&v=cepisodes&id=tt1234567&s=1', meta: META, air: false});
    ok(P.list.children.length === 3 && P.list.children.every((r) => r.tagName === 'button' && typeof r.onclick === 'function'), 'no TN.air (unknown): every row a Play button, as before');
  }
  // the TMDb page: undated episodes after the show's last aired one have no Play; with no fact they count by later aired ones
  {
    const show = {id: 9, name: 'Show', last_episode_to_air: {season_number: 1, episode_number: 2}, external_ids: {},
      'season/1': {name: 'S1', episodes: [{episode_number: 1, air_date: '2026-12-01', name: 'A'}, {episode_number: 2, air_date: '', name: 'B'},
                                         {episode_number: 3, air_date: '', name: 'C'}, {episode_number: 4, air_date: '2027-01-07', name: 'D'}]}};
    const P = await catalog({route: 'm=tv&v=episodes&id=9&s=1', tmdb: async () => show});
    eq(P.list.children.map((r) => r.tagName), ['button', 'button', 'div', 'div'], 'TMDb: undated after the last aired episode and a later day: no Play');
  }
  // the redraw (translated plots) gives the focus back to a Play row, never to a block that cannot take it
  ok(/const rows = Array\.prototype\.slice\.call\(list\.children\), can = \(x\) => !!x && \/\^button\$\/i\.test\(x\.tagName\);/.test(cat) &&
     /rows\.slice\(0, at\)\.reverse\(\)\.find\(can\) \|\| rows\.slice\(at\)\.find\(can\)/.test(cat), 'catalog.js: the focus returns to the nearest Play row');
  ok(/div\.hrow\.cat-ep\.unaired\{cursor:default\}/.test(css), 'style.css: a not-aired row shows no hand');
  ok(/11\.14\.1 \(owner\)/.test(cat) && /11\.14\.1 \(owner\)/.test(src), 'the 11.14.1 notes');

  // ---- 2. the title page's Play
  {
    const S = sources({tmdb: async () => ({})});
    const play = (d) => S.title({type: 'movie', id: '5', title: 'Film', detail: d, poster: ''});
    eq(play({release_date: '2027-02-01'}).length, 0, 'a film released after today: no Play');
    eq(play({release_date: '2026-12-18'}).length, 0, 'tomorrow (local day): no Play');
    eq(play({release_date: '2026-12-17'}).map((b) => b.textContent), ['src_play'], 'released today: Play');
    eq(play({release_date: '2026'}).length, 1, 'a bare year (Cinemeta, unknown day): Play');
    eq(play({}).length + play(null).length, 2, 'no date / no detail: Play');
    eq(S.title({type: 'tv', id: '9', title: 'Show', detail: {first_air_date: '2027-05-01'}, poster: ''}).length, 1, 'a series keeps its button (it opens the seasons)');
    const S0 = sources({air: false, tmdb: async () => ({})});
    eq(S0.title({type: 'movie', id: '5', title: 'Film', detail: {release_date: '2027-02-01'}, poster: ''}).length, 1, 'no TN.air: Play as before');
  }

  // ---- 3. the next episode
  {
    const season = (eps) => ({episodes: eps.map((x, i) => ({episode_number: i + 1, air_date: x}))});
    const mk = (s1, s2, show) => sources({tmdb: async (p) => (/season\/1$/.test(p) ? s1 : /season\/2$/.test(p) ? s2 : show)});
    const SHOW = {seasons: [{season_number: 1, episode_count: 4, air_date: '2026-11-01'}, {season_number: 2, episode_count: 8, air_date: '2027-03-01'}]};
    const req = (e, show) => ({type: 'tv', id: '9', season: 1, episode: e, show: show || null});
    let S = mk(season(['2026-11-01', '2026-11-08', '2026-12-17', '2026-12-24']), null, SHOW);
    eq((await S.SRC.nextEpisode(req(2))).episode, 3, 'the next one aired today (local day): offered');
    eq(await S.SRC.nextEpisode(req(3)), null, 'the next one airs next week: none (no search)');
    S = mk(season(['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22']), null, SHOW);
    eq(await S.SRC.nextEpisode(req(4)), null, 'the season is over and the next season starts later: none');
    const SHOW2 = {seasons: [{season_number: 1, episode_count: 4, air_date: '2026-11-01'}, {season_number: 2, episode_count: 8, air_date: '2026-12-15'}]};
    S = mk(season(['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22']), null, SHOW2);
    const nx = await S.SRC.nextEpisode(req(4));
    eq([nx.season, nx.episode], [2, 1], 'the next season has started: its first episode');
    const SHOW3 = {seasons: [{season_number: 1, episode_count: 4}, {season_number: 2, episode_count: 8}], last_episode_to_air: {season_number: 1, episode_number: 4}};
    S = mk(season(['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22']), null, SHOW3);
    eq(await S.SRC.nextEpisode(req(4, SHOW3)), null, 'an undated next season after the last aired episode: none');
    const SHOW4 = {seasons: [{season_number: 1, episode_count: 4}, {season_number: 2, episode_count: 8}]};
    S = mk(season(['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22']), null, SHOW4);
    eq((await S.SRC.nextEpisode(req(4, SHOW4))).season, 2, 'an undated next season, nothing known: offered (unknown = out)');
    // undated episodes: by the show's last aired episode, as the list's mark
    S = mk(season(['2026-11-01', '2026-11-08', '', '']), null, SHOW);
    eq((await S.SRC.nextEpisode(req(2, {seasons: SHOW.seasons, last_episode_to_air: {season_number: 1, episode_number: 3}}))).episode, 3, 'undated, up to the last aired: offered');
    eq(await S.SRC.nextEpisode(req(3, {seasons: SHOW.seasons, last_episode_to_air: {season_number: 1, episode_number: 3}})), null, 'undated, after the last aired: none');
    // no TN.air: the old test (UTC day, undated = aired)
    S = sources({air: false, tmdb: async (p) => (/season\/1$/.test(p) ? season(['2026-11-01', '', '2099-01-01']) : SHOW)});
    eq([(await S.SRC.nextEpisode(req(1))).episode, await S.SRC.nextEpisode(req(2))], [2, null], 'no TN.air: undated counts as aired, a far day not');
  }
  console.log('t_unaired_1141 OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
