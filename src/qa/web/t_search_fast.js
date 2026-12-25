'use strict';
// node src/qa/web/t_search_fast.js - 11.15.4 (owner): one fast search over every source, and its page.
//   pure: names.js (which title gives its names, their order), mylib.js (a library by words, a pack's file names),
//         rd.js matchOwn, the whole Real-Debrid / TorBox library, tgsearch.js (typed words first, parts of the answer)
//   browser (Chromium, stub sources, no network): a Hebrew name finds the English files of every source, one file held by two
//         sources is one row, the filters, the wide card's actions, Back without a request, "search again", files alone open
const fs = require('fs'), path = require('path'), http = require('http'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = () => { console.log(bad ? `t_search_fast FAILED (${bad} of ${n})` : `t_search_fast OK (${n} checks)`); process.exit(bad ? 1 : 0); };

const NM = require(path.join(WEB, 'names.js')), ML = require(path.join(WEB, 'mylib.js'));
ok(NM.clean(['פאודה', 'Фауда', 'Fauda', 'fauda', 'فوضى'], 'פאודה').join() === 'Fauda,Фауда,فوضى', 'names: no copy of the typed one, Latin first');
{
  const rows = [{media_type: 'movie', id: 1, title: 'Dune', release_date: '1984-01-01', vote_count: 3000}, {media_type: 'movie', id: 2, title: 'Dune', release_date: '2021-01-01', vote_count: 12000}, {media_type: 'person', id: 3, name: 'Dune'}];
  ok(NM.pickTitle(rows, 'dune', 0).id === 2 && NM.pickTitle(rows, 'dune', 1984).id === 1, 'names: the best known title, or the one of the year asked');
  ok(NM.pickTitle([{media_type: 'tv', id: 4, name: 'Other'}, {media_type: 'tv', id: 5, name: 'Another'}], 'dune', 0) === null, 'names: no title is really called so - no names are guessed');
  ok(NM.bareOf('Dune (2021)') === 'Dune' && NM.yearOf('Dune 2021') === 2021 && NM.bareOf('1917') === '1917', 'names: the year apart');
}
{
  const L = [{t: 'S01E02.mkv', p: 'Fauda.S01.1080p.WEB'}, {t: 'Random.Fun.2020.mkv', p: ''}, {t: 'Fauda.S02E01.mkv', p: 'x'}];
  ok(ML.match(L, 'fauda', (x) => [x.t, x.p]).map((x) => x.t).join() === 'Fauda.S02E01.mkv,S01E02.mkv', 'library: by the file name, then by the name of its pack');
  ok(!ML.match(L, 'ran fau', (x) => [x.t, x.p]).length && ML.match(L, 'random', (x) => [x.t, x.p]).length === 1, 'library: every word, at the start of a word');
  ok(ML.fullName('S01E02.mkv', 'Fauda.S01.1080p.WEB') === 'Fauda S01E02.mkv' && ML.fullName('Fauda.S02E01.mkv', 'x') === 'Fauda.S02E01.mkv', 'library: a bare episode file carries the pack\'s name: ' + ML.fullName('S01E02.mkv', 'Fauda.S01.1080p.WEB'));
}
for (const f of ['names.js', 'mylib.js', 'hub.js']) ok(!/\(\?<[=!]/.test(src(f)) && !/\?\?|\?\.[a-z(\[]/i.test(src(f).replace(/'(?:[^'\\]|\\.)*'/g, '')), f + ': syntax old devices read');
ok(/names\.js/.test(src('sw.js')) && /mylib\.js/.test(src('sw.js')), 'the new files are kept for offline use');

// ---- Telegram: the typed words are asked before the names are known; parts of the answer come out as they arrive
async function telegram() {
  class O { constructor(a) { Object.assign(this, a); this.className = this.constructor.name; } }
  const mk = (name) => ({[name]: class extends O {}})[name];
  const Api = {messages: {SearchGlobal: mk('SearchGlobal')}, InputPeerEmpty: mk('P'), InputMessagesFilterEmpty: mk('E'), InputMessagesFilterVideo: mk('V'), InputMessagesFilterDocument: mk('D')};
  const ch = {className: 'Channel', id: 11, title: 'Films', broadcast: true}, log = [], t0 = Date.now();
  const msg = (id, name) => ({className: 'Message', id, date: 1, message: '', peerId: {channelId: 11}, media: {className: 'MessageMediaDocument', document: {className: 'Document', id, size: 2e9 + id * 9e7, mimeType: 'video/x-matroska',
    attributes: [{className: 'DocumentAttributeFilename', fileName: name}, {className: 'DocumentAttributeVideo', duration: 2700 + id, w: 1920, h: 1080}]}}});
  const client = {invoke: async (r) => { if (r.className !== 'SearchGlobal') return {}; log.push([r.q, r.filter.className, Date.now() - t0]); await sleep(60);
    return {className: 'messages.Messages', messages: r.q === 'פאודה' ? [msg(1, 'פאודה עונה 1 פרק 1.mkv')] : r.q === 'Fauda' ? [msg(2, 'Fauda.S01E02.1080p.mkv')] : [], chats: [ch], users: []}; },
    getDialogs: async () => [], getInputEntity: async (x) => x, getEntity: async () => ch, getMessages: async () => []};
  const provs = {}, store = {};
  const TN = {i18n: {add() {}}, t: (k) => k, lang: () => 'he', esc: String, registerPage() {}, registerProvider: (k, v) => { provs[k] = v; }, on() {}, emit() {},
    load: async (name) => { vm.runInContext(src(name + '.js'), cx); }, provider: async (k) => provs[k] || null, tg: async () => ({client: async () => client, connected: () => true, hasSession: () => true, state: () => 'on'}),
    settings: {synced: () => ({}), get: (k, d) => d}, get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; }, hasTmdbKey: () => true,
    tmdb: async (p) => { await sleep(250); return /search/.test(p) ? {results: [{media_type: 'tv', id: 7, name: 'פאודה', original_name: 'פאודה', first_air_date: '2015-01-01'}]} : {name: 'פאודה', translations: {translations: [{iso_639_1: 'en', data: {name: 'Fauda'}}]}}; }};
  const cx = vm.createContext({TN, console, URLSearchParams, setTimeout, clearTimeout, Promise, Map, Set, Buffer});
  cx.self = cx; cx.GramJS = {Api, helpers: {}};
  // (a database of one table, enough for the kept answers)
  const kept = new Map(), later = (r, v) => { r.result = v; setTimeout(() => r.onsuccess && r.onsuccess({target: r}), 0); return r; };
  const table = {get: (k) => later({}, kept.get(k)), put: (v, k) => { kept.set(k, v); return later({}, k); }, delete: (k) => { kept.delete(k); return later({}); }, clear: () => later({}), count: () => later({}, kept.size), openCursor: () => later({}, null)};
  cx.indexedDB = {open: () => later({}, {transaction: () => ({objectStore: () => table}), objectStoreNames: {contains: () => true}, close() {}})};
  vm.runInContext(src('tgsearch.js'), cx);
  const parts = [], rows = await provs.tgsearch.search('פאודה', {onPartial: (r) => parts.push([Date.now() - t0, r.map((x) => x.title)])});
  ok(log[0][0] === 'פאודה' && log[0][2] < 200, 'telegram: the typed words are asked at once, not after the names (' + log[0][2] + ' ms)');
  ok(log.some((x) => x[0] === 'Fauda') && rows.length === 2, 'telegram: the other name is asked too: ' + rows.map((x) => x.title));
  ok(parts.length >= 2 && parts[0][1].length === 1 && parts[0][0] < 450, 'telegram: the first file is handed on before the names came back ' + JSON.stringify(parts.map((x) => x[0])));
  const t1 = Date.now(), c0 = log.length;
  ok((await provs.tgsearch.search('פאודה', {})).length === 2 && Date.now() - t1 < 100 && log.length === c0, 'telegram: a kept answer is given at once');
}

// ---- Real-Debrid: the whole library, a pack is a row that opens
async function realDebrid() {
  const lib = Array.from({length: 2600}, (x, i) => ({id: 'T' + i, filename: i === 2550 ? 'Fauda.S04.COMPLETE.1080p' : 'Film.' + i + '.2010.mkv', status: 'downloaded', links: i === 2550 ? ['https://real-debrid.com/d/A', 'https://real-debrid.com/d/B'] : ['https://real-debrid.com/d/' + i], bytes: 1e9}));
  const R = src('rd.js');
  ok(/for \(let p = 1; p <= pages; p\+\+\)/.test(R) && /const LIB_PAGE = 2500/.test(R), 'Real-Debrid: page after page, not the newest 100');
  const own = require(path.join(WEB, 'rd.js')).matchOwn(lib, 'fauda');
  ok(own.length === 1 && own[0].pack === 2 && !own[0].link, 'Real-Debrid: a pack deep in the library is found, with its number of files');
  ok(!require(path.join(WEB, 'rd.js')).matchOwn(lib, 'ilm 2010').length, 'Real-Debrid: words begin a word');
}

function need(name) { for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } } try { return require(name); } catch (e) { return null; } }
async function browser() {
  const pw = need('playwright-core') || need('playwright');
  if (!pw || !process.env.CHROME_BIN) { console.log('t_search_fast: browser part SKIPPED (set CHROME_BIN / PW_DIR)'); return; }
  const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'};
  const mock = (await import(path.join(ROOT, 'src', 'qa', 'v10', 'mock_tmdb.mjs'))).default, fx = await import(path.join(__dirname, 'fixtures', 'search_2412.mjs'));
  const srv = http.createServer((q, r) => { const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'))); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port + '/', b = await pw.chromium.launch({executablePath: process.env.CHROME_BIN, headless: true});
  try {
    const cx = await b.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, serviceWorkers: 'block'}), errs = [];
    await cx.addInitScript(() => { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: 'mock-test-key'})); localStorage.setItem('bn_fit_offer', '1'); });
    await mock(cx, {raster: true}); await fx.route(cx, {tmdbDelay: 100});
    await cx.route(/api\.themoviedb\.org\/3\/tv\/61950\?/, (r) => r.fulfill({status: 200, contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: JSON.stringify({id: 61950, name: 'פאודה', original_name: 'פאודה', translations: {translations: [{iso_639_1: 'en', data: {name: 'Fauda'}}]}})}));
    const p = await cx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base + '#/');
    await p.waitForFunction(() => window.TN && TN.view && TN.providers);
    await p.evaluate(async () => {
      window.__q = [];
      const have = await TN.providers('search');
      window.__names = have.map((x) => x.name);
      const lib = {rd: ['Fauda.S03E02.1080p.WEB.mkv', 'Fauda.S01E02.720p.HDTV.HebSub.mkv'], tblib: ['Fauda.S02E01.2160p.WEB.mkv', 'Fauda.S01E02.720p.HDTV.HebSub.mkv'], gdfiles: ['Fauda.S02E05.1080p.WEB.mkv'], archive: ['Lonely.Home.Tape.1080p.2001.mkv'], tgsearch: []};
      for (const k of Object.keys(lib)) TN.registerProvider(k, {kinds: ['search'], label: k, hasToken: () => true, connected: () => true, async search(q) {
        window.__q.push([k, q]); await new Promise((r) => setTimeout(r, 60)); const w = q.toLowerCase().split(/\s+/);
        return lib[k].filter((x) => w.every((y) => x.toLowerCase().includes(y))).map((x) => ({title: x, sub: '1.4 GB', size: 1.4e9, kind: 'torrent', open() {}})); }});
      TN.registerProvider('yt', {kinds: ['search'], label: 'yt', ready: () => true, async search(q) { window.__q.push(['yt', q]); return []; }});
    });
    const names = await p.evaluate(() => window.__names);
    ok(['tblib', 'gdfiles'].every((x) => names.includes(x)), 'TorBox and Google Drive are search sources');
    const go = async (q) => { await p.evaluate((x) => { window.__q.length = 0; TN.go('#/search/' + encodeURIComponent(x)); }, q); };
    const nFiles = () => p.evaluate(() => +((document.querySelector('.hub_sec_files h2 small') || {}).textContent || 0));
    await go('פאודה');
    await p.waitForFunction(() => +((document.querySelector('.hub_sec_files h2 small') || {}).textContent || 0) >= 4 && document.querySelector('.hub_best'), null, {timeout: 9000});
    await p.waitForTimeout(300);
    ok(await nFiles() === 4, 'a Hebrew name finds the English files of Real-Debrid, TorBox and Drive; one held twice counts once (' + await nFiles() + ')');
    ok((await p.evaluate(() => window.__q)).filter((x) => x[0] === 'yt').length === 2, 'YouTube is asked for one more name at most');
    ok(/4/.test(await p.$eval('.hub_best .hub_nf', (x) => x.textContent)), 'the files belong to the Hebrew title\'s card');
    ok((await p.$$eval('.hub_bact .btn:not([hidden])', (l) => l.map((x) => x.textContent))).join('|') === 'עונות ופרקים|הצגת 4 הקבצים שנמצאו', 'the wide card\'s actions');
    await p.click('.hub_bact .btn:nth-of-type(2)');
    await p.waitForSelector('.hub_frow');
    ok((await p.$$eval('.hub_fchip.src', (l) => l.map((x) => x.textContent))).some((x) => /rd \+ tblib|tblib \+ rd/.test(x)), 'one file of two sources: one row that names both');
    await p.click('.hub_fbar .chip:has-text("4K")');
    ok(await p.$$eval('.rg_h', (l) => l.length) === 1 && /[^\d]1$/.test((await p.$eval('.rg_h small', (x) => x.textContent)).trim().replace(/[\u200e\u200f\u2066-\u2069]/g, '')) && await nFiles() === 4, 'the files\' own filter ' + JSON.stringify([await p.$$eval('.rg_h small', (l) => l.map((x) => x.textContent)), await nFiles(), await p.$$eval('.hub_fbar .chip', (l) => l.map((x) => x.textContent))]));
    await p.click('.hub_sec_bar .chip:has-text("סרטים")');
    ok(await p.evaluate(() => document.querySelectorAll('.hub_tgrid .hub_tcard').length === 1 && getComputedStyle(document.querySelector('.hub_sec_files')).display === 'none'), 'the page\'s filter: films only');
    await p.evaluate(() => TN.go('#/hub')); await p.waitForTimeout(200);
    await go('פאודה');
    await p.waitForSelector('.hub_best'); await p.waitForTimeout(500);
    ok(await nFiles() === 4 && (await p.evaluate(() => window.__q.length)) === 0, 'Back: the page again, nobody asked ' + JSON.stringify(await p.evaluate(() => window.__q)));
    await p.click('.hub_again');
    await p.waitForFunction(() => window.__q.length > 3, null, {timeout: 5000});
    ok(true, '"search again" asks anew');
    await go('Lonely Home Tape');
    await p.waitForSelector('.hub_frow,.rg_h,.hub_sec_files .hub_fb:not([hidden])', {timeout: 9000}).catch(() => {});
    ok(await p.evaluate(() => { const h = document.querySelector('.hub_fh'); return !!h && h.getAttribute('aria-expanded') === 'true'; }), 'only files were found: the list is open');
    ok(!errs.length, 'no page errors ' + JSON.stringify(errs));
  } finally { await b.close(); srv.close(); }
}
(async () => { await telegram(); await realDebrid(); await browser(); done(); })().catch((e) => { console.log('FAIL', (e && e.stack) || e); process.exit(1); });
