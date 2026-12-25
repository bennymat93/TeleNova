'use strict';
// node src/qa/web/t_search_groups_2412.js - 24/12 (owner): the free-text search page (#/search/<q>, hub.js) shows the
// films and series first as rich cards (poster, name, year, kind, rating; a press opens the title page with its
// seasons), then people / channels / radio / videos (compact), and every single file / single link at the end in one
// "Single files" group, closed by default, whose header counts them. A file that belongs to a title on the page is
// counted on that title's card and listed under its name inside the group. Late answers never move what is drawn.
//   pure: classOf, queryYear, tierOf, looseQuery, mergeTitles, rankTitles, fileInfo, matchFile, sortFiles
//   browser (headless Chromium, stub TMDb + stub sources from fixtures/search_2412.mjs, no network): TV and phone -
//   the order of the places, the card's data, files grouped, the closed group, stable order while a late source
//   answers, Hebrew / English / typo / "name season 2" queries, the remote's path to the group and into it.
//   The browser part is SKIPPED (exit 0) without playwright-core / a Chromium.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const eq = (a, b, m) => { let same = true; try { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b); } catch (e) { same = false; } ok(same, m + (same ? '' : ' - got ' + JSON.stringify(a))); };

// ---------------------------------------------------------------- pure
const TN = {i18n: {add() {}}, addHistoryHandler() {}, registerProvider() {}, registerPage() {}, esc: (x) => x, t: (k) => k, lang: () => 'he'};
const sb = {TN, self: null, document: {}, console, URLSearchParams, setTimeout, clearTimeout};
sb.self = sb;
const HUB = fs.readFileSync(path.join(WEB, 'hub.js'), 'utf8');
vm.runInNewContext(HUB, sb, {filename: 'hub.js'});
const H = sb.TNHub, M = require(path.join(WEB, 'matcher.js'));
{
  const c = (name, kind, meta) => H.classOf(name, {title: 'x', kind, meta});
  eq([c('tmdb', ''), c('metaindex', ''), c('tmdb', 'person'), c('iptv', 'wide'), c('radio', 'square'), c('yt', 'wide'), c('topics', 'wide'), c('dailymotion', 'wide')],
    ['title', 'title', 'person', 'live', 'radio', 'video', 'video', 'video'], 'classOf: catalogues, people, channels, radio, videos');
  eq([c('tgsearch', 'tg'), c('rd', 'torrent'), c('archive', ''), c('freevid', 'wide'), c('mysrc', 'video'), c('mysrc', 'live'), c('mysrc', 'radio'), c('other', '', {type: 'tv'}), c('rd', '', {type: 'movie'})],
    ['file', 'file', 'file', 'file', 'file', 'live', 'radio', 'title', 'file'], 'classOf: every single link is a file (a My sources channel / station is not)');
  eq([H.queryYear('Dune 2021'), H.queryYear('Dune (2021)'), H.queryYear('Blade Runner 2049'), H.queryYear('1917'), H.queryYear('פאודה')],
    [{text: 'Dune', year: 2021}, {text: 'Dune', year: 2021}, {text: 'Blade Runner 2049', year: null}, {text: '1917', year: null}, {text: 'פאודה', year: null}], 'queryYear: a year at the end, never the whole query or a number of the name');
  const T = (names, q) => H.tierOf(names, q);
  eq([T(['Fauda'], 'fauda'), T(['The Office'], 'office'), T(['Fauda: Behind the Scenes'], 'fauda'), T(['Captain Fauda'], 'fauda'), T(['פאודה', 'Fauda'], 'Fauda'), T(['Fauda'], 'faudda'), T(['Breaking Bad'], 'breking bad'), T(['Other Show'], 'fauda')],
    [0, 0, 1, 2, 0, 3, 3, 5], 'tierOf: exact (articles ignored) / starts with / every word / any of the names / a typo / none');
  eq([H.looseQuery('faudda'), H.looseQuery('fau'), H.looseQuery('breking bad')], ['fau', '', 'bre bad'], 'looseQuery: long words cut to three letters');
  const tm = {title: 'Fauda', href: '#/title/tv/61950', open() {}, img: 'https://image.tmdb.org/p.jpg', meta: {type: 'tv', tmdb: 61950, year: 2015, rating: 8.1, votes: 1200, pop: 60, names: ['Fauda']}};
  const mi = {title: 'פאודה', open() {}, img: '', meta: {type: 'tv', tmdb: 61950, imdb: 'tt4565380', year: 2015, rank: 300, names: ['פאודה']}};
  const other = {title: 'Fauda', open() {}, meta: {type: 'movie', year: 2015, names: ['Fauda']}};
  const m = H.mergeTitles([mi, tm, other]);
  eq(m.length, 2, 'mergeTitles: TMDb and the open catalogue give one card per title (a film of the same name stays)');
  eq([m[0].title, m[0].href, m[0].img, m[0].meta.names, m[0].meta.imdb, m[0].meta.votes], ['פאודה', '#/title/tv/61950', 'https://image.tmdb.org/p.jpg', ['פאודה', 'Fauda'], 'tt4565380', 1200],
    'mergeTitles: the Hebrew name, the title page and the poster of TMDb, every name and id');
  const t = (title, o) => ({title, open() {}, meta: Object.assign({type: 'movie', names: [title]}, o)});
  const dune = [t('Dune Drifter', {year: 2020, votes: 50, pop: 5}), t('Dune', {year: 1984, votes: 3000, pop: 30}), t('Dune', {year: 2021, votes: 12000, pop: 90}), t('Dune', {type: 'tv', year: 2000, votes: 400, pop: 10})];
  eq(H.rankTitles(dune, 'dune').map((x) => x.meta.year), [2021, 1984, 2000, 2020], 'rankTitles: the whole name first, the best known first among them');
  eq(H.rankTitles(dune, 'Dune', {year: 1984}).map((x) => x.meta.year), [1984, 2021, 2000, 2020], 'rankTitles: "Dune 1984" - the year asked first');
  eq(H.rankTitles(dune, 'dune', {tv: true}).map((x) => x.meta.year)[0], 2000, 'rankTitles: "Dune season 1" - the series first');
  const ww = [t('Wonder Woman', {year: 2017, votes: 20000, pop: 80}), t('Wonder Woman 1984', {year: 2020, votes: 9000, pop: 40})];
  eq(H.rankTitles(ww, 'Wonder Woman', {year: 1984, full: 'Wonder Woman 1984'})[0].title, 'Wonder Woman 1984', 'rankTitles: a number that is part of the name is not taken for a year');
  const fz = [t('Faust', {votes: 900, pop: 9}), t('Fauda', {type: 'tv', votes: 1200, pop: 60})];
  eq(H.rankTitles(fz, 'faudda')[0].title, 'Fauda', 'rankTitles: a typo still finds the close name first');
}
{
  const titles = H.rankTitles(H.mergeTitles([
    {title: 'פאודה', href: '#/title/tv/61950', open() {}, meta: {type: 'tv', tmdb: 61950, year: 2015, votes: 1200, pop: 60, names: ['פאודה', 'Fauda']}},
    {title: 'פאודה: מאחורי הקלעים', open() {}, meta: {type: 'movie', tmdb: 70001, year: 2019, votes: 14, pop: 3, names: ['פאודה: מאחורי הקלעים', 'Fauda: Behind the Scenes']}},
    {title: 'קפטן פאודה', open() {}, meta: {type: 'tv', tmdb: 70003, year: 2021, votes: 8, pop: 2, names: ['קפטן פאודה', 'Captain Fauda']}}]), 'פאודה');
  const k = (raw) => { const tk = H.matchFile(H.fileInfo({title: raw}, M), titles, M); const T = titles.find((x) => x.k === tk); return T ? T.meta.tmdb : 0; };
  eq(['Fauda.S01E01.1080p.WEB-DL.x264-GRP.mkv', 'פאודה עונה 3 פרק 1.mp4', 'Fauda.S04.COMPLETE.1080p.WEB-DL.x265-GRP', 'Fauda.Behind.the.Scenes.2019.720p.WEB.mkv', 'Fauda.Behind.the.Scenes.2010.720p.mkv',
    'Fauda lecture 2017', 'Random.Home.Video.2020.mp4', 'Captain.Fauda.S01E02.mkv'].map(k), [61950, 61950, 61950, 70001, 0, 0, 0, 70003],
    'matchFile: episodes / packs to the series (English or Hebrew name), a film by its year (within one), another name to nothing');
  eq(H.fileInfo({title: 'Fauda S02E03', raw: 'Fauda.S02E03.1080p.NF.WEB-DL.mkv'}, M), {name: 'Fauda', year: null, season: 2, episode: 3, q: 1080, pack: false}, 'fileInfo reads the raw release name');
  const f = (raw, ji, he) => { const info = H.fileInfo({title: raw}, M); return {it: {title: raw}, info, he: !!he, ji, n: ji * 10 + raw.length, tk: H.matchFile(info, titles, M)}; };
  const files = [f('Random.Home.Video.2020.mp4', 0), f('Fauda.S02E01.720p.mkv', 0), f('Fauda.Behind.the.Scenes.2019.mkv', 1), f('Fauda.S01E02.1080p.mkv', 1), f('Fauda.S01E05.HebSub.mkv', 2, true), f('Fauda.S01E02.2160p.mkv', 2)];
  eq(H.sortFiles(files, titles).map((x) => x.it.title), ['Fauda.S01E05.HebSub.mkv', 'Fauda.S01E02.2160p.mkv', 'Fauda.S01E02.1080p.mkv', 'Fauda.S02E01.720p.mkv', 'Fauda.Behind.the.Scenes.2019.mkv', 'Random.Home.Video.2020.mp4'],
    'sortFiles: by title (page order), Hebrew subtitles first, then season / episode, then the better picture; files of no title last');
}
{
  // the page in the source: the fixed places, the closed group, no "best matches" row, people from TMDb, texts in three languages
  ok(/const secT = place\('hub_sec_titles'\);[\s\S]*const secF = place\('hub_sec_files'\);/.test(HUB) && HUB.indexOf("view.append(srcHead, srcBar)") > HUB.indexOf("const secF = place("), 'places made in order: titles, compact groups, single files, then the sources line');
  ok(/let fOpen = false/.test(HUB) && /fH\.setAttribute\('aria-expanded', 'false'\)/.test(HUB), 'the single-files group starts closed');
  ok(!/bestG/.test(HUB) && !/rerankAi\(best/.test(HUB), 'no mixed "best matches" row');
  ok(/x\.media_type === 'person'/.test(HUB) && /m: 'actor', q: x\.name, pid: String\(x\.id\)/.test(HUB), 'TMDb people open the actor search');
  ok(/v: 'episodes', id: String\(m\.tmdb\), s: String\(want\.season\)/.test(HUB), '"name season 2" opens that season');
  const MI = fs.readFileSync(path.join(WEB, 'metaindex.js'), 'utf8');
  ok(/meta: \{type: tv \? 'tv' : 'movie', year: r\.year \|\| null, tmdb:/.test(MI), 'the open catalogue gives the page its kind / year / ids');
  for (const k of ['hub_t_tv', 'hub_t_movie', 'hub_people', 'hub_videos', 'hub_files', 'hub_files_open', 'hub_files_close', 'hub_nfiles', 'hub_nfile1', 'hub_files_other', 'hub_titles_more', 'hub_he_sub'])
    ok((HUB.match(new RegExp('\\b' + k + ": '", 'g')) || []).length === 3, k + ' in he / en / ru');
  ok(!/\(\?<[=!]/.test(HUB), 'hub.js: no look-behind (iOS 15 WebKit)');
}

// ---------------------------------------------------------------- browser
function need(name) {
  const dirs = [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean);
  for (const d of dirs) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } }
  try { return require(name); } catch (e) { return null; }
}
const done = () => { console.log(fails ? 't_search_groups_2412 FAILED (' + fails + ' of ' + n + ')' : 't_search_groups_2412 OK (' + n + ' checks)'); process.exit(fails ? 1 : 0); };
const pw = need('playwright-core');
if (!pw) { console.log('t_search_groups_2412: browser part SKIPPED (no playwright-core; set PW_DIR)'); done(); }
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm'};
const SHELL_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'shell.js'), 'utf8');
const DEV_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'device.js'), 'utf8');
const prof = (o) => Object.assign({v: 1, confidence: 1, folded: false, policy: {dpad: false}, safe: {t: 0, r: 0, b: 0, l: 0}, insets: {t: 0, r: 0, b: 0, l: 0}, reasons: []}, o);
const TVP = prof({type: 'tv', cls: 'googletv', input: 'dpad', inputs: ['dpad'], policy: {dpad: true}, scale: 1, touchMin: 0, safe: {t: 27, r: 48, b: 27, l: 48}, screen: {wDp: 960, hDp: 540, density: 2, pxW: 1920, pxH: 1080, inches: 0}, build: {model: 'Google TV Streamer'}});
const DEV = [
  ['tv', 960, 540, 2, false, false, 'Mozilla/5.0 (Linux; Android 12; Google TV Streamer) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Android TV TeleNovaApp/11.15 BNStream/11.15', TVP],
  ['phone', 390, 844, 3, true, true, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1', null],
];
// in the page: what the search page shows now
function pageState() {
  const vis = (el) => !!el && !el.hidden && !el.closest('[hidden]');
  const secs = Array.from(document.querySelectorAll('#view .hub_sec')).filter(vis).map((s) => s.className.replace('hub_sec ', '')).filter((x) => x !== 'hub_sec_bar');
  const cards = Array.from(document.querySelectorAll('#view .hub_tgrid .card')).map((c) => ({k: c.getAttribute('data-key'), t: (c.querySelector('.t') || {}).textContent, s: (c.querySelector('.s') || {}).textContent,
    rt: (c.querySelector('.hub_rt') || {}).textContent || '', nf: (c.querySelector('.hub_nf') || {}).textContent || '', href: c.getAttribute('href') || ''}));
  const fh = document.querySelector('#view .hub_fh'), fb = document.querySelector('#view .hub_fb');
  const fsec = document.querySelector('#view .hub_sec_files');
  const n = fsec ? Number((fsec.querySelector('h2 small') || {}).textContent || 0) : 0;
  const srcAfter = !!(fsec && document.querySelector('#view .hub_srcs') && (fsec.compareDocumentPosition(document.querySelector('#view .hub_srcs')) & 4));
  return {secs, cards, files: n, open: fh ? fh.getAttribute('aria-expanded') : '', bodyHidden: fb ? fb.hidden : null, rows: fb ? fb.querySelectorAll('.hub_frow').length : 0, desc: Array.from(document.querySelectorAll('#view .hub_tgrid .hub_ov')).filter((d) => d.offsetHeight > 0).length,
    groups: fb ? Array.from(fb.querySelectorAll('.rg_h')).map((h) => h.querySelector('b').textContent + ' · ' + h.querySelector('small').textContent) : [], skel: !!document.querySelector('#view .hub_sec_titles .skelgrid'), srcAfter,
    best: !!Array.from(document.querySelectorAll('#view h2')).find((h) => /hub_best|ההתאמות הטובות/.test(h.textContent))};
}

(async () => {
  let launch = null;
  const sc = need('@sparticuz/chromium');
  if (process.env.CHROME_BIN) launch = {executablePath: process.env.CHROME_BIN, headless: true};
  else if (sc) { try { launch = {executablePath: await (sc.default || sc).executablePath(), args: (sc.default || sc).args.filter((a) => a !== '--single-process').concat(['--no-proxy-server']), headless: true}; } catch (e) { launch = null; } }
  if (!launch) { console.log('t_search_groups_2412: browser part SKIPPED (no Chromium; set CHROME_BIN or PW_DIR)'); return done(); }
  const mock = (await import(path.join(ROOT, 'src', 'qa', 'v10', 'mock_tmdb.mjs'))).default;
  const fx = await import(path.join(__dirname, 'fixtures', 'search_2412.mjs'));
  const srv = http.createServer((q, r) => {
    const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')));
    if (f.indexOf(WEB) !== 0) { r.writeHead(403); return r.end(); }
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); });
  });
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const b = await pw.chromium.launch(launch);
  const SHOTS = process.env.SHOTS_DIR || '';
  try {
    for (const [name, w, h, dpr, touch, mobile, ua, nat] of DEV) {
      const ctx = await b.newContext({viewport: {width: w, height: h}, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: touch, userAgent: ua, serviceWorkers: 'block', colorScheme: 'dark'});
      await ctx.addInitScript(() => { if (!sessionStorage.getItem('_i')) { sessionStorage.setItem('_i', '1'); localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: 'mock-test-key'})); localStorage.setItem('bn_fit_offer', '1'); } });
      if (nat) {
        await ctx.addInitScript(() => { window.TNAndroid = {postMessage() {}, onmessage: null}; });
        await ctx.addInitScript(SHELL_JS);
        await ctx.addInitScript('window.__tnDevInit=' + JSON.stringify(nat) + ';window.TNAndroidJ={device:function(){return ' + JSON.stringify(JSON.stringify(nat)) + '}};');
        await ctx.addInitScript(DEV_JS);
      }
      await mock(ctx, {raster: true});
      await fx.route(ctx, {tmdbDelay: 1200});
      const p = await ctx.newPage(), errs = [];
      p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
      await p.goto(base + '#/');
      await p.waitForFunction(() => window.TN && TN.view, null, {timeout: 20000});
      await p.evaluate(fx.install, {});
      const search = async (q) => { await p.evaluate((x) => TN.go('#/search/' + encodeURIComponent(x)), q); };
      const at = (s) => name + ': ' + s;

      // ---- 1. files answer first, the catalogue 1.2 s later, Internet Archive last (2.6 s)
      await search('פאודה');
      await p.waitForTimeout(700);
      const s1 = await p.evaluate(pageState);
      ok(s1.skel && s1.secs[0] === 'hub_sec_titles', at('while the catalogue is still searching, its place is held on top (' + JSON.stringify(s1.secs) + ')'));
      ok(s1.files > 0 && s1.open === 'false' && s1.bodyHidden === true && s1.rows === 0, at('files that answered first only count in the closed group (' + s1.files + ')'));
      await p.waitForTimeout(1700);
      const s2 = await p.evaluate(pageState);
      await p.waitForTimeout(2400);
      const s3 = await p.evaluate(pageState);
      ok(!s3.best, at('no mixed "best matches" row'));
      ok(name === 'tv' ? s3.desc === 0 : s3.desc >= 1, at('11.15.1: the description beside the poster, not on a TV (' + s3.desc + ')'));
      eq(s3.secs, ['hub_sec_titles', 'hub_sec_people', 'hub_sec_video', 'hub_sec_files'], at('the places: titles, people, videos, single files last'));
      ok(s3.srcAfter, at('the sources line comes after the single files'));
      eq(s3.cards.map((c) => c.k), ['st:t:tv:61950', 'st:t:movie:70001', 'st:t:tv:70003'], at('the series itself first, then the others'));
      const c0 = s3.cards[0] || {};
      ok(c0.t === 'פאודה' && /2015/.test(c0.s) && /סדרה/.test(c0.s) && /8\.1/.test(c0.rt) && c0.href === '#/title/tv/61950', at('the title card: Hebrew name, year, kind, rating, the title page ' + JSON.stringify(c0)));
      ok(/7/.test(c0.nf), at('the series card counts the files found for it (' + c0.nf + ')'));
      eq(s2.cards.map((c) => c.k), s3.cards.map((c) => c.k), at('a late source (Internet Archive) moves no title'));
      eq(s2.secs.filter((x) => x !== 'hub_sec_files'), s3.secs.filter((x) => x !== 'hub_sec_files'), at('... and no place'));
      ok(s3.files > s2.files && s3.open === 'false' && s3.rows === 0, at('... it only raises the closed group\'s count (' + s2.files + ' -> ' + s3.files + ')'));
      if (SHOTS) await p.screenshot({path: path.join(SHOTS, 'test-' + name + '.png')});

      // ---- 2. into the group: the remote (TV) / a tap (phone); the focus stays on the header
      if (name === 'tv') {
        await p.evaluate(() => { const c = document.querySelector('#view .hub_tgrid .card'); if (c) c.focus(); });
        const trail = [];
        for (let k = 0; k < 25; k++) {
          const c = await p.evaluate(() => (document.activeElement ? document.activeElement.className : ''));
          trail.push(c);
          if (/hub_fh/.test(c)) break;
          await p.keyboard.press('ArrowDown'); await p.waitForTimeout(120);
        }
        ok(/hub_tcard/.test(trail[0]) && /hub_fh/.test(trail[trail.length - 1]), at('the remote goes from the titles down to the closed group\'s header ' + JSON.stringify(trail)));
        await p.keyboard.press('Enter'); await p.waitForTimeout(400);
      } else await p.click('#view .hub_fh');
      await p.waitForTimeout(300);
      const s4 = await p.evaluate(pageState);
      const foc = await p.evaluate(() => document.activeElement && document.activeElement.className);
      const inF = s4.groups.reduce((a, g) => a + Number((/קבצים:\s(\d+)/.exec(g) || [])[1] || 0), 0);
      ok(s4.open === 'true' && !s4.bodyHidden && s4.rows === 0 && inF === s4.files, at('11.15.1: open: folders, every file is in one (' + inF + ' of ' + s4.files + ')'));
      ok(/hub_fh/.test(foc || ''), at('the focus stays on the header after opening (' + foc + ')'));
      ok(/^פאודה · סדרה · 2015/.test(s4.groups[0] || '') && !s4.groups.some((g) => /Random|לא זוהו/.test(g)), at('files under their title, an unknown home video is not shown ' + JSON.stringify(s4.groups)));
      if (name === 'tv') {
        await p.keyboard.press('ArrowDown'); await p.waitForTimeout(200);
        // 11.15.4: the group's own filter line comes first
        ok(await p.evaluate(() => /chip/.test(document.activeElement.className) && !!document.activeElement.closest('.hub_fbar')), at('Down from the header goes to the group\'s filters'));
        await p.keyboard.press('ArrowDown'); await p.waitForTimeout(200);
        const f2 = await p.evaluate(() => document.activeElement && document.activeElement.className);
        ok(/rg_h/.test(f2 || ''), at('Down from the header goes to the first folder (' + f2 + ')'));
        await p.keyboard.press('Enter'); await p.waitForTimeout(300);
        for (let k = 0; k < 4 && !(await p.evaluate(() => /hub_frow/.test(document.activeElement.className))); k++) { await p.keyboard.press('ArrowDown'); await p.waitForTimeout(150); }
        ok(await p.evaluate(() => /hub_frow/.test(document.activeElement.className)), at('... and into the folder'));
        await p.keyboard.press('Enter'); await p.waitForTimeout(200);
      } else { await p.click('#view .rg_h'); await p.click('#view .hub_frow'); }
      ok((await p.evaluate(() => (window.__opened || []).length)) === 1, at('a file row opens its file'));
      if (SHOTS) await p.screenshot({path: path.join(SHOTS, 'test-' + name + '-open.png'), fullPage: name === 'phone'});
      await p.evaluate(() => { try { TN.closeModal(); } catch (e) { void e; } });

      // ---- 11.15.1: what Telegram's sweep of every chat finds later joins the open group, once
      const late = await p.evaluate(async () => {
        const it = {title: 'Fauda.S04E06.1080p.WEB-DL.mkv', sub: '2 GB', kind: 'tg', tg: {chat_id: '-1009', msg_id: 5, doc_id: 'x5', duration: 2400, size: 2e9}, open() {}};
        const n = () => +document.querySelector('.hub_sec_files h2 small').textContent, a = n(), so = window.__tgLate;
        so.onLate([it]); so.onLate([it, Object.assign({}, it, {tg: Object.assign({}, it.tg, {chat_id: '-1010'})})]);
        await new Promise((r) => setTimeout(r, 200));
        return [a, n(), so.ask, so.limit];
      });
      ok(late[1] === late[0] + 1 && late[2] === true && late[3] === 120, at('late Telegram files join the page, no copies ' + JSON.stringify(late)));
      // ---- 3. English, a typo, "name season 2"
      for (const [q, want] of [['Fauda', 'st:t:tv:61950'], ['Faudda', 'st:t:tv:61950'], ['פאודה עונה 2', 'st:t:tv:61950']]) {
        await search(q);
        await p.waitForTimeout(3400);
        const s = await p.evaluate(pageState);
        ok((s.cards[0] || {}).k === want && s.secs[0] === 'hub_sec_titles', at('"' + q + '": the series first (' + JSON.stringify(s.cards.map((c) => c.k)) + ')'));
        if (/עונה 2/.test(q)) ok(/v=episodes/.test((s.cards[0] || {}).href) && /s=2/.test((s.cards[0] || {}).href), at('"name season 2" opens season 2 (' + (s.cards[0] || {}).href + ')'));
      }
      ok(!errs.length, at('no page errors ' + JSON.stringify(errs)));
      await ctx.close();
    }
  } finally { await b.close(); srv.close(); }
  done();
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
