'use strict';
// 12.0: web/appkit.js (share, upcoming episodes, reminders, the titles outside the app, the app's menu row), web/apps.css,
// and the two app bridges that answer it (Android assets/shell.js, iOS Resources/bridge.js).
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..'), W = path.join(ROOT, 'web'), read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
process.env.TZ = 'Asia/Jerusalem';
const K = require(path.join(W, 'appkit.js'));
let n = 0, bad = 0;
const ok = (c, name) => { n++; if (!c) { bad++; console.log('FAIL ' + name); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name + ': ' + JSON.stringify(a));

// ---- the plain logic
eq(K.shareUrl('tv', 1399), 'https://bennymat93.github.io/TeleNova/web/#/title/tv/1399', 'a title\'s address');
eq([K.shareUrl('person', 5), K.shareUrl('movie', 'x/../1')], ['', ''], 'nothing but a title is shared');
const now = new Date(2026, 11, 31, 18, 0).getTime(), sec = now / 1000;
eq(K.seriesIds([{kind: 'series', id: 7}, {kind: 'movie', id: 8}, null, {kind: 'series', id: 'x'}], [{key: 'tv:9:1:2', ts: sec - 86400}, {key: 'tv:7:1:1', ts: sec}, {key: 'tv:10:1:1', ts: sec - 200 * 86400}, {key: 'movie:3', ts: sec}], now, 40), ['7', '9'], 'favourites, then what was watched lately');
eq(new Date(K.outAt('2027-01-05', ['US'])).toString().slice(0, 21), 'Wed Jan 06 2027 10:00', 'an American episode: the next morning');
eq(new Date(K.outAt('2027-01-05', ['IL'])).toString().slice(0, 21), 'Tue Jan 05 2027 20:00', 'any other: the same evening');
eq([K.outAt('', ['US']), K.outAt('soon')], [0, 0], 'no date, no time');
const D = (id, date) => ({id, name: 'S' + id, origin_country: ['GB'], next_episode_to_air: date ? {air_date: date, season_number: 2, episode_number: 3, name: 'N'} : null});
eq(K.nextOf(D(1, null)), null, 'a series that ended has no next episode');
const nx = [K.nextOf(D(1, '2027-01-09')), K.nextOf(D(2, '2027-01-01')), K.nextOf(D(3, '2026-12-30'))];
eq(K.daysTo(nx[1].at, now), 1, 'tomorrow, also over the turn of the year');
const rem = K.reminders(nx, now, (x) => 'E' + x.e);
eq(rem.map((x) => [x.id, x.body, x.hash]), [['ep-2-2-3', 'E3', '#/title/tv/2'], ['ep-1-2-3', 'E3', '#/title/tv/1']], 'reminders: only what is ahead, the nearest first');
const sh = K.shelfItems([{entry: {key: 'tv:5:2:4', label: 'A', thumb: 'http://192.168.1.4/x.jpg', ts: 10}, t: 100.7, d: 3000}, {entry: {key: 'movie:6', label: 'B', thumb: 'https://image.tmdb.org/t/p/w342/a.jpg'}, t: 5, d: 9}, {entry: {key: 'tg:77', label: 'private'}, t: 5, d: 9}]);
eq(sh.map((x) => [x.id, x.s, x.e, x.t, x.poster, x.hash]), [['tv:5', 2, 4, 100, '', '#/title/tv/5'], ['movie:6', 0, 0, 5, 'https://image.tmdb.org/t/p/w342/a.jpg', '#/title/movie/6']], 'outside the app: films and series only, no private address');
for (const l of ['en', 'ru']) eq(Object.keys(K.T[l]).sort(), Object.keys(K.T.he).sort(), 'every text in ' + l);

// ---- old engines, and where the files are named
const js = read('web', 'appkit.js').replace(/^\s*\/\/.*$/gm, ''), css = read('web', 'apps.css').replace(/\/\*[\s\S]*?\*\//g, '');
ok(!/\?\.[a-zA-Z(\[]|\?\?|\(\?<[=!]/.test(js), 'appkit.js: no ES2020 syntax');
ok(!/:has\(|:is\(|:where\(|(^|[;{\s])inset:|[;{\s]aspect-ratio:|clamp\(|color-mix|@container|@layer|backdrop-filter/.test(css), 'apps.css: nothing an old engine drops, no blur');
ok(!/\.pl-(top|bottom|root)/.test(css), 'apps.css leaves the player alone');
let loose = '';
css.split(/[{}]/).forEach((x) => { const s = x.trim(); if (/^html|^\.|^#/.test(s)) s.split(/,(?![^(]*\))/).forEach((y) => { if (y.trim() && !/^html:root:root:root:root\[data-ui="v10"\]/.test(y.trim())) loose = y; }); });
eq(loose, '', 'every rule is limited to the V10 interface');
const sw = read('web', 'sw.js'), th = read('web', 'theme.js'), app = read('web', 'app.js');
ok(/'apps\.css', 'appkit\.js'/.test(sw), 'both files are kept for offline');
ok((th.match(/apps\.css/g) || []).length >= 2, 'theme.js loads apps.css both ways');
ok(/appkit: \{pages: \['upcoming'\]/.test(app) && /await loadModule\('appkit'\)/.test(app), 'the module is known, and a title page waits for it');
ok(/if \(!window\.TeleNovaNative\) l\.append\(setRow\(X\('install'\)/.test(app), 'no "install" line inside the apps');

// ---- the two apps answer the same names
const sh1 = read('android', 'app', 'src', 'main', 'assets', 'shell.js'), br = read('ios-app', 'Resources', 'bridge.js');
const java = read('android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova', 'MainActivity.java'), swift = read('ios-app', 'Sources', 'WebViewController.swift');
for (const t of ['share', 'haptic', 'rem-state', 'rem-ask', 'rem-set', 'shelf-set', 'menu']) ok(sh1.indexOf("t: '" + t + "'") > 0 && java.indexOf('case "' + t + '"') > 0, 'Android: ' + t);
for (const t of ['share', 'haptic', 'remState', 'remAsk', 'remSet', 'shelfSet', 'menu', 'menuRow']) ok(br.indexOf("op: '" + t + "'") > 0 && swift.indexOf('case "' + t + '"') > 0, 'iOS: ' + t);
ok(/hasAttribute\('data-app-row'\)/.test(sh1), 'Android: no floating button over a page that has the row');
const mf = read('android', 'app', 'src', 'main', 'AndroidManifest.xml');
ok(/android:name="\.Reminders" android:exported="false"/.test(mf) && !/SCHEDULE_EXACT_ALARM|USE_EXACT_ALARM/.test(mf), 'Android: the reminders receiver is private and needs no exact alarms');

console.log(bad ? bad + ' of ' + n + ' FAILED' : 't_appkit OK (' + n + ')');
process.exit(bad ? 1 : 0);
