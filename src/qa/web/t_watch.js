'use strict';
// 6.7.0: web/watch.js ("where to watch", legal sources only) and what it touches: Archive PD / CC filter, ranking
// (legacy rows keep their order), APP rows never reach the player, intent: only with the shell flag, verified:false
// fields never used, TMDB call budget, watchlist, settings twins, the data file (+ its Kodi copy when present).
//   node src/qa/web/t_watch.js      (run by run_web_tests.py)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
const W = require(path.join(WEB, 'watch.js'));
const SRC = require(path.join(WEB, 'sources.js'));
const TW = require(path.join(WEB, 'twins.js'));
const DATA = JSON.parse(fs.readFileSync(path.join(WEB, 'data', 'watch_services.json'), 'utf8'));
const bad = [];
let n = 0;
const ok = (c, m) => { n++; if (!c) bad.push(m); };

(async () => {
  // ---- Archive: PD / CC only
  ok(W.isOpenLicense('https://creativecommons.org/publicdomain/mark/1.0/'), 'PD mark');
  ok(W.isOpenLicense('http://creativecommons.org/licenses/by/4.0/'), 'CC BY');
  ok(W.isOpenLicense(['https://creativecommons.org/publicdomain/zero/1.0/']), 'CC0 in a list');
  ok(!W.isOpenLicense(''), 'no licence');
  ok(!W.isOpenLicense('https://example.com/licenses/'), 'other host');
  ok(!W.isOpenLicense('https://creativecommons.org.evil.tv/licenses/x'), 'look-alike host');
  const docs = [{identifier: 'a', licenseurl: 'https://creativecommons.org/publicdomain/mark/1.0/'}, {identifier: 'b', collection: ['feature_films']},
    {identifier: 'c', collection: ['moviesandfilms', 'classic_tv']}, {identifier: 'd', licenseurl: 'http://creativecommons.org/licenses/by-sa/3.0/'}];
  const kept = docs.filter((d) => W.archiveKeep(d, 'feature_films')).map((d) => d.identifier).join();
  ok(kept === 'a,d', 'non-PD/CC Archive items dropped (feature_films / moviesandfilms / classic_tv alone are not enough): ' + kept);
  // app.js uses the same rule
  const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
  const m = app.match(/const IA_PD = (\[[^\]]*\]);[^\n]*\r?\nconst iaOpen = ([\s\S]*?\);)\r?\n/);
  ok(!!m, 'app.js iaOpen found');
  if (m) {
    const iaOpen = new Function('IA_PD', 'return ' + m[2].replace(/;$/, ''))(eval(m[1]));
    for (const d of docs) ok(iaOpen(d, 'feature_films') === W.archiveKeep(d, 'feature_films'), 'app.js and watch.js agree on ' + d.identifier);
    ok(/'licenseurl'/.test(app) && /\.filter\(\(d\) => iaOpen\(d, collection\)\)/.test(app), 'app.js archive() asks for licenseurl and filters');
  }
  // the Kodi add-on keeps the same curated list (empty until confirmed)
  const ia = path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'lib', 'ia.py');
  if (fs.existsSync(ia)) { const cm = fs.readFileSync(ia, 'utf8').match(/CURATED_PD = \(([^)]*)\)/); if (cm) ok(cm[1].replace(/[\s'",]/g, '') === W.PD_COLLECTIONS.join(''), 'curated PD list = ia.py CURATED_PD'); }

  // ---- ranking: legacy rows keep their order, play < app < info
  const legacy = [{id: 1}, {id: 2}, {id: 3}, {id: 4}];
  ok(W.rankRows(legacy).map((r) => r.id).join() === '1,2,3,4', 'legacy rows keep their order');
  const mixed = [{id: 'i', badge: 'info'}, {id: 'a', kind: 'app'}, {id: 'L1'}, {id: 'ia', badge: 'archive'}, {id: 'yt', badge: 'yt'}, {id: 'L2'}, {id: 'lv', badge: 'live'}];
  ok(W.rankRows(mixed).map((r) => r.id).join() === 'L1,L2,lv,yt,ia,a,i', 'play (live, yt, archive) < app < info: ' + W.rankRows(mixed).map((r) => r.id));
  // sources.js sortRows: legacy (no badge) rows sort exactly as before, app rows after them
  const rows = [{label: 'x1', url: 'https://a/1', quality: 720}, {label: 'x2', url: 'https://a/2', quality: 1080}, {label: 'x3', url: 'https://a/3', quality: 480}];
  const before = SRC.sortRows(rows.map((r) => Object.assign({}, r)), '').map((r) => r.label).join();
  const withApp = SRC.sortRows([{label: 'app', kind: 'app', badge: 'app'}].concat(rows.map((r) => Object.assign({}, r))), '').map((r) => r.label);
  ok(withApp.slice(0, 3).join() === before && withApp[3] === 'app', 'sortRows: existing order unchanged, APP row last: ' + withApp);
  ok(SRC.classRank({}) === 0 && SRC.classRank({kind: 'app'}) === 1 && SRC.classRank({badge: 'info'}) === 2, 'sources.classRank = watch.rankOf');
  for (const r of mixed) ok(SRC.classRank(r) === W.rankOf(r), 'same rank ' + r.id);
  // APP rows never reach the player
  const srcText = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
  ok(/const playable = \(r\) => r\.kind !== 'app' &&/.test(srcText), 'playable() excludes APP rows');
  const playFn = srcText.slice(srcText.indexOf('async function play(r, q, ctx)'));
  ok(playFn.indexOf("r.kind === 'app'") > 0 && playFn.indexOf("r.kind === 'app'") < playFn.indexOf('if (r.yt)'), 'play() checks kind===app before any play path');
  ok(W.isApp({kind: 'app'}) && !W.isApp({ext: 'https://x'}), 'r.ext rows are not APP rows');

  // ---- links: intent only with the shell flag, verified:false never used
  const nf = {key: 'nf', name: 'NF', web: 'https://nf.example/', search: {url: 'https://nf.example/s?q=%s', verified: true},
    android: {pkg: 'com.nf.app', verified: true}, androidtv: {pkg: 'com.nf.tv', verified: true}, ios: {id: 123, verified: true}};
  const kinds = (l) => l.map((x) => x.kind).join();
  ok(!W.appLinks(nf, 'Dune', {os: 'android'}).some((l) => /^intent:/.test(l.url)), 'no intent: link without the shell flag');
  ok(!W.appLinks(nf, 'Dune', {os: 'android', intents: 'yes'}).some((l) => /^intent:/.test(l.url)), 'the flag must be exactly true');
  const withFlag = W.appLinks(nf, 'Dune', {os: 'android', intents: true});
  ok(withFlag[0].kind === 'intent' && /package=com\.nf\.app;/.test(withFlag[0].url) && /S\.browser_fallback_url=/.test(withFlag[0].url), 'intent with the flag + fallback');
  ok(/package=com\.nf\.tv;/.test(W.appLinks(nf, 'Dune', {os: 'android', intents: true, tv: true})[0].url), 'TV package on a TV');
  ok(kinds(W.appLinks(nf, 'Dune', {os: 'ios'})) === 'web,store' && /apps\.apple\.com\/app\/id123/.test(W.appLinks(nf, 'x', {os: 'ios'})[1].url), 'iOS: web then App Store');
  ok(kinds(W.appLinks(nf, 'Dune', {os: 'other'})) === 'web' && W.appLinks(nf, 'Dune', {}).at(0).url === 'https://nf.example/s?q=Dune', 'desktop: verified search URL');
  const unv = {key: 'u', name: 'U', web: 'https://u.example/', search: {url: 'https://u.example/s?q=%s', verified: false},
    android: {pkg: 'com.u.app', verified: false}, androidtv: {pkg: 'com.u.tv', verified: false}, ios: {id: 9, verified: false}};
  for (const env of [{os: 'android', intents: true}, {os: 'android', intents: true, tv: true}, {os: 'ios'}, {os: 'other'}]) {
    const l = W.appLinks(unv, 'Dune', env);
    ok(l.length === 1 && l[0].kind === 'web' && l[0].url === 'https://u.example/', 'verified:false package / store id / search never used ' + JSON.stringify(env));
  }
  let opened = '';
  ok(W.openApp(unv, 'Dune', {os: 'android', intents: true}, (u) => { opened = u; }) === 'web' && opened === 'https://u.example/', 'openApp falls back to the web URL');
  ok(W.openApp({web: 'javascript:alert(1)'}, 'x', {}, () => {}) === false, 'non-https web URL refused');

  // ---- the data file: every unconfirmed field is null + verified:false; no Pluto stream, no private API
  const raw = fs.readFileSync(path.join(WEB, 'data', 'watch_services.json'), 'utf8');
  ok(!/boot\.pluto\.tv|\.m3u8|stitcher|InstallAddon|pvr\.plutotv/i.test(raw), 'no Pluto stream / private API / add-on install in the data');
  ok(['v', 'paid', 'free_app', 'bc_vod', 'yt_official', 'il_lineup', 'il_app_only'].every((k) => k in DATA) && !('partner_lineup' in DATA), 'keys (il_lineup, no partner_lineup)');
  const walk = (o, at) => {
    if (!o || typeof o !== 'object') return;
    if ('verified' in o && o.verified !== true) for (const k of ['pkg', 'id', 'url', 'channel', 'search']) if (k in o && o[k] != null && !(k === 'url' && o.verified === false)) {
      // a known-but-unconfirmed value may stay (Netflix packages, the Netflix / Plex search URL) - code ignores it; others must be null
      if (!['com.netflix.mediaclient', 'com.netflix.ninja', 'https://www.netflix.com/search?q=%s', 'https://watch.plex.tv/search?q=%s'].includes(o[k])) bad.push('unconfirmed value not null at ' + at + '.' + k);
    }
    for (const [k, v] of Object.entries(o)) walk(v, at + '.' + k);
  };
  walk(DATA, '$'); n++;
  for (const s of [].concat(DATA.paid, DATA.free_app, DATA.il_app_only, DATA.bc_vod)) ok(/^https:\/\/[^/]+\/$/.test(s.web), 'web is an https home page: ' + s.key);
  for (const s of [].concat(DATA.paid, DATA.free_app)) ok(s.tmdb === null, 'tmdb ids filled only from the live read: ' + s.key);
  const channels = JSON.parse(fs.readFileSync(path.join(WEB, 'channels_il.json'), 'utf8'));
  const keys = new Set(channels.map((c) => c.key));
  for (const e of DATA.il_lineup) ok(keys.has(e.ch), 'il_lineup channel exists in channels_il.json: ' + e.ch);
  for (const b of DATA.bc_vod) for (const c of b.channels) ok(keys.has(c), 'bc_vod channel exists: ' + c);
  const lineup = W.ilLineup(DATA, channels.concat([{key: 'x', name: 'X'}]));
  ok(lineup.filter((r) => r.kind === 'play').every((r) => keys.has(r.ch)), 'Israeli channels: PLAY only for channels_il.json streams');
  ok(lineup.filter((r) => r.kind === 'app').map((r) => r.svc.key).join() === 'partner,yes,hot,cellcom', 'APP-only rows for the operators');
  ok(W.ilLineup({il_lineup: [{ch: 'nostream'}]}, [{key: 'nostream', name: 'N', urls: []}]).length === 0, 'a channel without a free stream is not PLAY');
  // the Kodi copy is byte-identical (when the add-on side exists)
  const kodi = path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'data', 'watch_services.json');
  const h = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  if (fs.existsSync(kodi)) ok(h(kodi) === h(path.join(WEB, 'data', 'watch_services.json')), 'web and Kodi watch_services.json are identical');
  else console.log('note: the Kodi copy of watch_services.json does not exist yet (hash check skipped)');

  // ---- broadcasters' catch-up: YouTube only when verified, the site, the Partner app
  const acts = W.catchupActions(DATA, 'kan11', 'שעת חדשות');
  ok(acts.map((a) => a.kind).join() === 'yt,site,app' && acts[0].channel === 'UCKqFqiCe1dCUxRe0_YNZ6gg' && acts[1].url === 'https://www.kan.org.il/', 'catch-up: verified Kan 11 YouTube, home page (search unverified), Partner app');
  ok(W.catchupActions(DATA, 'keshet12', 'x').map((a) => a.kind).join() === 'site,app', 'catch-up: unverified mako YouTube skipped');

  // ---- 6.7.0 verified public data (sources in each field's src)
  const all = [].concat(DATA.paid, DATA.free_app, DATA.il_app_only);
  const by = (k) => all.find((e) => e.key === k);
  const pk = {netflix: 'com.netflix.mediaclient', prime: 'com.amazon.avod.thirdpartyclient', disney: 'com.disney.disneyplus', max: 'com.wbd.stream',
    plex: 'com.plexapp.android', tubi: 'com.tubitv', pluto: 'tv.pluto.android', partner: 'il.co.partnertv', hot: 'com.hotnext', cellcom: 'com.cellcom.cellcomtv'};
  for (const [k, p] of Object.entries(pk)) ok(by(k).android.verified === true && by(k).android.pkg === p, 'verified Android package ' + k);
  ok(by('netflix').androidtv.pkg === 'com.netflix.ninja' && by('prime').androidtv.pkg === 'com.amazon.amazonvideo.livingroom' && by('appletv').androidtv.pkg === 'com.apple.atve.androidtv.appletv', 'verified Android TV packages');
  const ios = {netflix: 363590051, prime: 545519333, disney: 1446075923, appletv: 1174078549, max: 1666653815, plex: 383457673, tubi: 886445756, pluto: 751712884, partner: 6742398938, yes: 809996016, hot: 1222419736, cellcom: 642315912};
  for (const [k, id] of Object.entries(ios)) ok(by(k).ios.verified === true && by(k).ios.id === id, 'verified iOS id ' + k);
  const walkSrc = (o) => { if (!o || typeof o !== "object") return; if (o.verified === true) ok(typeof o.src === 'string' && o.src.length > 8, 'verified field has a source ' + JSON.stringify(o).slice(0, 60)); for (const v of Object.values(o)) walkSrc(v); };
  walkSrc(DATA);
  for (const y of DATA.yt_official) ok(y.verified !== true || /^UC[\w-]{22}$/.test(y.channel), 'YouTube channel id format ' + y.key);
  ok(['kan', 'kanedu', 'kanarchive', '13', 'i24', 'knesset'].every((k) => DATA.yt_official.some((y) => y.key === k && y.verified === true)), 'verified broadcaster YouTube channels');
  ok(W.appLinks(by('netflix'), 'Dune', {os: 'android', shell: true}).some((l) => l.kind === 'intent' || /com\.netflix\.mediaclient/.test(l.url || '')), 'Netflix: Android app link from the verified package');
  ok(W.appLinks(by('prime'), 'Dune', {os: 'other'})[0].url === 'https://www.primevideo.com/search/?phrase=Dune', 'Prime: verified search URL');
  // name matching when tmdb is null: '+' == 'plus', aliases, the main name counts too
  const nm = W.matchProviders({results: {IL: {flatrate: [{provider_id: 1, provider_name: 'Disney+'}, {provider_id: 2, provider_name: 'HBO Max'}, {provider_id: 3, provider_name: 'Apple TV Plus'}, {provider_id: 4, provider_name: 'Amazon Video'}]}}}, DATA, 'IL');
  ok(['disney', 'max', 'appletv', 'prime'].every((k) => nm.some((s) => s.key === k)), 'providers matched by name / alias without tmdb ids');
  const vd = {bc_vod: [{key: 'k', channels: ['c'], web: 'https://k.example/', search: 'https://k.example/s?q=%s', verified: true}], yt_official: [{key: 'k', channel: 'UC1', verified: true}], il_app_only: []};
  ok(W.catchupActions(vd, 'c', 'A B').map((a) => a.kind + ':' + (a.url || a.channel)).join() === 'yt:UC1,site:https://k.example/s?q=A%20B', 'verified YouTube + search page');
  ok(W.catchupActions(DATA, 'nochannel', 'x').map((a) => a.kind).join() === 'app', 'unknown channel: Partner app only');

  // ---- TMDB providers: name match, budget, cache, gating
  const res = {results: {IL: {flatrate: [{provider_id: 8, provider_name: 'Netflix'}, {provider_id: 999, provider_name: 'Other'}], free: [{provider_id: 1, provider_name: 'Pluto TV'}]},
    US: {flatrate: [{provider_id: 2, provider_name: 'Tubi TV'}]}}};
  const found = W.matchProviders(res, DATA, 'IL');
  ok(found.map((s) => s.key).join() === 'netflix,pluto', 'matched by name for IL only (Tubi is US only here): ' + found.map((s) => s.key));
  ok(W.enabledServices(found, 'netflix', W.FREE_DEFAULT).map((s) => s.key).join() === 'netflix', 'Pluto shows only when enabled');
  ok(!W.FREE_DEFAULT.includes('pluto') && W.FREE_DEFAULT === 'official_live,yt_official,archive', 'free_on default without Pluto');
  ok(W.matchProviders({results: {}}, DATA, 'IL').length === 0, 'not listed for Israel: nothing');
  let calls = 0;
  const tmdb = async (p) => { calls++; return {p}; };
  const store = new Map(), cache = {get: (k) => store.get(k), set: (k, v) => store.set(k, v)};
  const items = Array.from({length: 8}, (_, i) => ({type: 'movie', id: i + 1}));
  await W.providersFor(items, {tmdb, cache, hasKey: false, paidOn: 'netflix', freeOn: ''});
  ok(calls === 0, 'no TMDB key: zero calls');
  await W.providersFor(items, {tmdb, cache, hasKey: true, paidOn: '', freeOn: ''});
  ok(calls === 0, 'nothing enabled: zero calls');
  const got = await W.providersFor(items, {tmdb, cache, hasKey: true, paidOn: 'netflix', freeOn: '', now: 1000});
  ok(calls === 5 && got.size === 5, 'at most 5 calls per search: ' + calls);
  await W.providersFor(items.slice(0, 5), {tmdb, cache, hasKey: true, paidOn: 'netflix', freeOn: '', now: 1000 + 3600e3});
  ok(calls === 5, 'cached for 24 h');
  await W.providersFor(items.slice(0, 1), {tmdb, cache, hasKey: true, paidOn: 'netflix', freeOn: '', now: 1000 + 25 * 3600e3});
  ok(calls === 6, 'fetched again after 24 h');
  ok(W.availNew(['netflix'], ['netflix', 'prime']).join() === 'prime' && W.availNew(['netflix'], ['netflix']).length === 0, 'availability change');

  // ---- settings: one paid_hint string, watchlist, twins
  ok(JSON.stringify(W.parseHint('netflix:tv;prime:phone')) === '{"netflix":"tv","prime":"phone"}', 'paid_hint parse');
  ok(W.formatHint({prime: 'phone', netflix: 'tv', disney: ''}) === 'netflix:tv;prime:phone', 'paid_hint format');
  let l = W.wlToggle([], {type: 'movie', id: 5, title: 'A', prov: ['netflix']});
  ok(W.wlHas(l, 'movie', '5') && W.wlParse(JSON.stringify(l)).length === 1, 'watchlist add');
  l = W.wlToggle(l, {type: 'movie', id: '5'});
  ok(l.length === 0 && W.wlParse('not json').length === 0, 'watchlist remove / bad text');
  for (const k of ['paid_on', 'free_on', 'paid_hint', 'watchlist_x']) {
    const r = TW.TWINS.find((x) => x[0] === k);
    ok(r && r[1] === TW.NOVA && r[2] === k && r[3] === 's' && !TW.isLocal(k) && !TW.KODI_LOCAL_RX.test(k), 'twin ' + k + ' (synced, not device-only)');
  }
  ok(!TW.TWINS.some((r) => /^paid_hint_/.test(r[0]) || /^paid_hint_/.test(r[2])), 'no paid_hint_<key> form');
  // the module is wired in
  ok(/watch: \{pages: \['watch'\], kinds: \['service'\]\}/.test(app) && /loadModule\('watch'\)/.test(app), 'app.js MODULES + title page load watch');
  ok(fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8').includes("'watch.js'"), 'sw.js precaches watch.js');
  const wsrc = fs.readFileSync(path.join(WEB, 'watch.js'), 'utf8');
  ok(!/boot\.pluto|type=["']?password|InstallAddon/i.test(wsrc), 'watch.js: no Pluto boot, no password field, no add-on install');
  ok(!/settings\.helper|TN\.settings\.helper/.test(wsrc), 'watch.js never routes through the helper Worker');
  ok(/w_attr/.test(wsrc) && /attribution\(/.test(wsrc), 'JustWatch / TMDB attribution shown with provider data');

  for (const b of bad) console.log('FAIL', b);
  console.log(bad.length ? `watch: ${bad.length} problems` : `watch: ${n} checks ok`);
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
