'use strict';
// node src/qa/web/t_torlist.js - 11.16.0 (owner): torrents under a category of their own in the search results, and magnet links
//   that open from everywhere.
//   pure: torlist.js (what is a torrent row, one row per torrent, the order), hub.js classOf / linkTarget
//   browser (Chromium, a stub Stremio add-on, no network): the category with its count, filters and "ready" marks, a magnet of
//         Telegram in the same list, the first episode note, a press goes to sources.play, a pasted magnet opens
const fs = require('fs'), path = require('path'), http = require('http'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
const done = () => { console.log(bad ? `t_torlist FAILED (${bad} of ${n})` : `t_torlist OK (${n} checks)`); process.exit(bad ? 1 : 0); };
const H = (c) => c.repeat(40), L = require(path.join(WEB, 'torlist.js'));
ok(L.isTor({torrent: {}}) && L.isTor({tg: {link: {kind: 'magnet'}}}) && L.isTor({url: 'magnet:?xt=x'}) && !L.isTor({url: 'https://x/a.mkv'}) && !L.isTor({kind: 'torrent'}), 'what is a torrent row');
{
  const u = L.unique([{hash: H('a'), fileIdx: 0, seeds: 5, status: 'torrent'}, {hash: H('a'), fileIdx: 0, seeds: 2, status: 'cached'}, {hash: H('a'), fileIdx: 1, seeds: 1}, {hash: H('b'), fileIdx: 0, dead: true}, {url: 'https://x/a.mkv'}, {hash: H('c'), lazy: {}}]);
  ok(u.length === 2 && u[0].status === 'cached', 'one row per torrent file, the ready copy stays; dead rows, plain links and own files are left out');
  const o = L.order([{q: 2160, seeds: 900}, {q: 1080, seeds: 3}, {q: 1080, seeds: 40}, {q: 480, ready: true}, {q: 720, seeds: 1000}]);
  ok(o.map((x) => x.q + ':' + (x.seeds || 0)).join() === '480:0,1080:40,1080:3,2160:900,720:1000', 'ready first, then the picture, then the seeds ' + JSON.stringify(o));
}
{
  const sb = {TN: {i18n: {add() {}}, addHistoryHandler() {}, registerProvider() {}, registerPage() {}, esc: (x) => x, t: (k) => k, lang: () => 'he'}, document: {}, console, URLSearchParams, setTimeout, clearTimeout};
  sb.self = sb; vm.runInNewContext(src('hub.js'), sb);
  const h = sb.TNHub;
  ok(h.classOf('torrents', {torrent: {}}) === 'torrent' && h.classOf('tgsearch', {kind: 'tg', tg: {link: {kind: 'magnet'}}}) === 'torrent' && h.classOf('mysrc', {kind: 'movie', url: 'magnet:?xt=urn'}) === 'torrent', 'classOf: torrents of every source');
  ok(h.classOf('rd', {kind: 'torrent'}) === 'file' && h.classOf('tgsearch', {kind: 'tg', tg: {}}) === 'file', 'classOf: a file already in an account stays a file');
  ok(h.linkTarget('magnet:?xt=urn:btih:' + H('a')).indexOf('mag:magnet:') === 0, 'a magnet in the search box is opened, not searched for');
}
{
  const T = src('torlist.js'), M = src('mysources.js'), V = src('services.js'), HB = src('hub.js');
  for (const [f, s] of [['torlist.js', T]]) ok(!/\(\?<[=!]/.test(s) && !/\?\?|\?\.[a-z(\[]/i.test(s.replace(/'(?:[^'\\]|\\.)*'/g, '')), f + ': syntax old devices read');
  ok(!/https?:\/\//.test(T.replace(/\/\/.*$/gm, '')), 'torlist.js names no site of its own');
  ok(/'torlist\.js'/.test(src('sw.js')) && /torlist: \{pages: \[\], kinds: \['search'\]\}/.test(src('app.js')), 'registered, kept for offline use');
  ok(/magnet:\\\?\/i\.test\(str\(x\.url\)\)/.test(M) && /S\.playMagnet/.test(M), 'My sources: a magnet row opens as a torrent');
  ok((V.match(/sv_web_try: '/g) || []).length === 3 && ['hub_f_tor', 'hub_tor', 'hub_tor_ready', 'hub_tor_seeds', 'hub_tor_more', 'hub_tor_ep'].every((k) => (HB.match(new RegExp('\\b' + k + ": '", 'g')) || []).length === 3), 'texts in he / en / ru');
}

function need(name) { for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } } try { return require(name); } catch (e) { return null; } }
async function browser() {
  const pw = need('playwright-core') || need('playwright');
  if (!pw || !process.env.CHROME_BIN) { console.log('t_torlist: browser part SKIPPED (set CHROME_BIN / PW_DIR)'); return; }
  const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'};
  const mock = (await import(path.join(ROOT, 'src', 'qa', 'v10', 'mock_tmdb.mjs'))).default, fx = await import(path.join(__dirname, 'fixtures', 'search_2412.mjs'));
  const srv = http.createServer((q, r) => { const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'))); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port + '/', b = await pw.chromium.launch({executablePath: process.env.CHROME_BIN, headless: true});
  const J = (r, o) => r.fulfill({status: 200, contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: JSON.stringify(o)});
  try {
    for (const [dev, vp] of [['phone', {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}], ['desktop', {viewport: {width: 1366, height: 860}}]]) {
      const cx = await b.newContext(Object.assign({serviceWorkers: 'block', deviceScaleFactor: process.env.SHOTS_DIR ? 2 : 1}, vp)), errs = [], asked = [];
      await cx.addInitScript(() => { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: 'mock-test-key'})); localStorage.setItem('bn_fit_offer', '1'); localStorage.setItem('bn_sources_addons', JSON.stringify(['https://addon.example'])); });
      await mock(cx, {raster: true}); await fx.route(cx, {tmdbDelay: 50});
      await cx.route(/api\.themoviedb\.org\/3\/tv\/61950\?/, (r) => J(r, {id: 61950, name: 'פאודה', original_name: 'פאודה', first_air_date: '2015-02-15', external_ids: {imdb_id: 'tt4565380'}, translations: {translations: [{iso_639_1: 'en', data: {name: 'Fauda'}}]}}));
      await cx.route('https://addon.example/**', (r) => {
        asked.push(r.request().url());
        if (/manifest/.test(r.request().url())) return J(r, {id: 'x', name: 'Mine', version: '1', types: ['movie', 'series'], resources: ['stream'], idPrefixes: ['tt'], catalogs: []});
        return J(r, {streams: ['1080p.WEB', '2160p.WEB.HEVC', '720p.HDTV.HebSub', '1080p.BluRay', '480p.DVDRip', '1080p.x265', '720p.WEB', '2160p.HDR'].map((q, i) => ({name: 'Mine ' + q.split('.')[0], title: `Fauda.S01E01.${q}-GRP.mkv\n👤 ${10 * (i + 1)} 💾 ${1 + i}.5 GB`, infoHash: String(i + 1).repeat(40), fileIdx: 0}))
          .concat([{name: 'Mine', title: 'Fauda.S01E01.1080p.WEB-GRP.mkv\n👤 3', infoHash: H('1'), fileIdx: 0}, {name: 'Mine', url: 'https://x.example/a.mp4', title: 'plain'}])});
      });
      const p = await cx.newPage();
      p.on('pageerror', (e) => errs.push(e.message));
      await p.goto(base + '#/');
      await p.waitForFunction(() => window.TN && TN.view && TN.providers);
      await p.evaluate(async (h) => {
        await TN.providers('search');
        const S = await TN.provider('sources');
        window.__played = [];
        S.play = async (r, q) => { window.__played.push([r.hash, q && q.season, q && q.episode]); };
        TN.registerProvider('tgsearch', {kinds: ['search'], label: 'Telegram', connected: () => true, async search() { return [
          {title: 'Fauda.S02E03.1080p.WEB.mkv', sub: 'Telegram · Films', kind: 'tg', tg: {chat_id: 'lk', msg_id: 'mag:' + h, doc_id: 'mag:' + h, file: 'Fauda.S02E03.1080p.WEB.mkv', link: {kind: 'magnet', hash: h}}, open() { window.__tg = 1; }},
          {title: 'Fauda.S02E04.1080p.WEB.mkv', sub: '1.4 GB', size: 1.4e9, kind: 'tg', open() {}}]; }});
      }, H('f'));
      await p.evaluate(() => TN.go('#/search/' + encodeURIComponent('פאודה')));
      await p.waitForFunction(() => +((document.querySelector('.hub_sec_tor h2 small') || {}).textContent || 0) >= 9, null, {timeout: 12000}).catch(() => {});
      await p.waitForTimeout(500);
      const st = await p.evaluate(() => ({n: (document.querySelector('.hub_sec_tor h2 small') || {}).textContent, h: (document.querySelector('.hub_sec_tor h2 span') || {}).textContent, rows: Array.from(document.querySelectorAll('.hub_trow')).map((x) => x.textContent), chip: Array.from(document.querySelectorAll('.hub_sec_bar .chip')).map((x) => x.textContent),
        note: Array.from(document.querySelectorAll('.hub_sec_tor p.hint:not([hidden])')).map((x) => x.textContent), files: (document.querySelector('.hub_sec_files h2 small') || {}).textContent}));
      ok(st.n === '9' && st.h === 'טורנט', dev + ': the category holds the add-on\'s torrents (one per torrent) and Telegram\'s magnet: ' + JSON.stringify(st));
      ok(st.rows.length === 6 && /1080p/.test(st.rows[0]) && /60 משתפים/.test(st.rows[0]), dev + ': the first six, best picture and seeds on top');
      ok(st.chip.some((x) => x === 'טורנט 9') && st.files === '1', dev + ': a filter of its own; the file is not in it ' + JSON.stringify(st.chip));
      ok(/עונה 1 פרק 1/.test(st.note.join()), dev + ': says which episode is shown');
      ok(asked.some((u) => /stream\/series\/tt4565380(?::|%3A)1(?::|%3A)1\.json/.test(u)), dev + ': the viewer\'s own add-on was asked for that episode ' + asked.join(' '));
      if (process.env.SHOTS_DIR) { await p.evaluate(() => document.querySelector('.hub_sec_tor').scrollIntoView()); await p.screenshot({path: path.join(process.env.SHOTS_DIR, 'tor_' + dev + '.png')}); }
      await p.click('.hub_trow');
      ok(JSON.stringify(await p.evaluate(() => window.__played)) === JSON.stringify([[H('6'), 1, 1]]), dev + ': a press plays that torrent, as that episode ' + JSON.stringify(await p.evaluate(() => window.__played)));
      await p.click('.hub_sec_bar .chip:has-text("טורנט")');
      ok(await p.evaluate(() => document.querySelectorAll('.hub_trow').length === 9 && getComputedStyle(document.querySelector('.hub_sec_files')).display === 'none'), dev + ': the filter shows all of them, alone');
      await p.click('.hub_sec_tor .hub_fbar .chip:has-text("4K")');
      ok(await p.$$eval('.hub_trow', (l) => l.length) === 2, dev + ': 4K only');
      if (dev === 'phone') {
        await p.evaluate(async (h) => { const S = await TN.provider('sources'); S.playMagnet = async (u) => { window.__mag = u; return true; }; TN.go('#/search/' + encodeURIComponent('magnet:?xt=urn:btih:' + h + '&dn=Film')); }, H('a'));
        await p.waitForFunction(() => window.__mag, null, {timeout: 6000}).catch(() => {});
        ok(/^magnet:\?xt=urn:btih:a{40}/.test(await p.evaluate(() => window.__mag || '')), 'a pasted magnet opens at once');
      }
      ok(!errs.length, dev + ': no page errors ' + JSON.stringify(errs));
      await cx.close();
    }
  } finally { await b.close(); srv.close(); }
}
browser().then(done).catch((e) => { console.log('FAIL', (e && e.stack) || e); process.exit(1); });
