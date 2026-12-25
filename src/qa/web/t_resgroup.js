'use strict';
// node src/qa/web/t_resgroup.js [folder for pictures] - 11.15.1 (owner): search results as folders (web/resgroup.js).
//   pure: which folder a file starts in, episodes with their versions, short clips, names a phone gives
//   browser (headless Chromium, a stub catalogue, no network): the Telegram search page on a phone and a TV - a series
//   with its picture and description, one folder for two languages, late files, the plain list. SKIPPED without Playwright.
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web'), OUT = process.argv[2] || '';
const C = require(path.join(WEB, 'resgroup.js')), M = require(path.join(WEB, 'matcher.js'));
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const f = (raw, caption, secs, size) => ({raw, caption: caption || '', secs: secs || 0, size: size || 0});
const names = (l) => C.build(l, M).map((g) => g.k + '=' + g.items.length).join(' ');
ok(names([f('Fauda.S01E01.1080p.mkv', '', 2400), f('The.Fauda.S01E02.720p.mkv', '', 2400), f('video_1.mp4', 'שטיסל פרק 1', 2400)]) === 'tv:fauda=2 tv:שטיסל=1', 'a series by its file names or captions: ' + names([f('video_1.mp4', 'שטיסל פרק 1', 2400)]));
ok(names([f('Dune.2021.1080p.BluRay.mkv', '', 9300), f('Dune (2021) 720p.mp4', '', 9300), f('Dune.1984.mkv', '', 8000)]) === 'movie:dune:2021=2 movie:dune:1984=1', 'versions of one film together, another year apart');
ok(names([f('Dune trailer.mp4', '', 120), f('Peppa Pig S02E05.mp4', '', 300), f('Fauda.S04.COMPLETE.1080p.WEB', '', 0, 18e9)]) === 'clips=1 tv:peppa pig=1 tv:fauda=1', 'short clips aside; a short episode and a whole season stay in their series');
ok(C.junk(f('IMG_2222.mp4', '', 3000), M) && C.junk(f('Dune trailer.mp4', '', 120), M) && !C.junk(f('Dune.2021.mkv', '', 9000), M) && !C.junk(f('video_1.mp4', 'שטיסל פרק 1', 2400), M), 'files that are never shown: a name that says nothing, a short clip');
ok(names([f('IMG_2222.mp4', '', 3000), f('VID_20230101.mp4', '', 1500), f('document.mp4', '', 1500)]) === 'other=3', 'names a phone gives are not titles');
{
  const E = C.episodes(C.build([f('X.S02E01.720p.mkv', '', 2400), f('X.S01E02.720p.mkv', '', 2400), f('X.S01E02.1080p.mkv', '', 2400), f('X.S01.COMPLETE.1080p.WEB-DL.mkv')], M)[0].items);
  ok(JSON.stringify(E.map((s) => [s.season, s.eps.map((e) => [e.episode, e.files.map((x) => x.i.q)])])) === '[[1,[[null,[1080]],[2,[1080,720]]]],[2,[[1,[720]]]]]', 'seasons and episodes in order, the better picture first: ' + JSON.stringify(E.map((s) => [s.season, s.eps.map((e) => [e.episode, e.files.length])])));
}
const SRC = fs.readFileSync(path.join(WEB, 'resgroup.js'), 'utf8');
ok(!/\(\?<[=!]/.test(SRC) && !/\?\?|\?\.[a-zA-Z(]/.test(SRC), 'no look-behind, ?? or ?. (old WebKit / WebView)');
for (const k of ['rg_tv', 'rg_movie', 'rg_season', 'rg_ep', 'rg_more', 'rg_page_tv', 'rg_nodesc']) ok((SRC.match(new RegExp('\\b' + k + ": '", 'g')) || []).length === 3, k + ' in he / en / ru');

const done = () => { console.log(fails ? `t_resgroup FAILED (${fails} of ${n})` : `t_resgroup OK (${n} checks)`); process.exit(fails ? 1 : 0); };
function need(name) {
  for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } }
  try { return require(name); } catch (e) { return null; }
}
const pw = need('playwright-core') || need('playwright');
if (!pw) { console.log('t_resgroup: browser part SKIPPED (no playwright; set PW_DIR)'); done(); }
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'};
const FAKE = fs.readFileSync(path.join(__dirname, 'fixtures', 'tgshelf_fake.js'), 'utf8');
const TV = [{id: 61950, name: 'פאודה', original_name: 'Fauda', first_air_date: '2015-02-15', vote_average: 8.1, poster_path: '/a.jpg', overview: 'יחידת מסתערבים יוצאת לפעולה.'}, {id: 5, name: 'שטיסל', original_name: 'שטיסל', first_air_date: '2013-06-29', vote_average: 8.3, poster_path: '/b.jpg', overview: 'משפחה חרדית בירושלים.'}];
const HEIST = {id: 71446, name: 'בית הנייר', original_name: 'La casa de papel', first_air_date: '2017-05-02', vote_average: 8.2, poster_path: '/c.jpg', overview: ''};
const DUNE = {id: 438631, title: 'חולית', original_title: 'Dune', release_date: '2021-09-15', vote_average: 7.8, poster_path: '/d.jpg', overview: 'פול אטריידס יוצא לכוכב המסוכן ביקום.'};
function tmdb(u) {
  const q = (u.searchParams.get('query') || '').toLowerCase(), en = /^en/.test(u.searchParams.get('language') || '');
  if (/search\/tv/.test(u.pathname)) return /fauda|פאודה/.test(q) ? [TV[0]] : /שטיסל/.test(q) ? [TV[1]] : /money heist/.test(q) ? [en ? Object.assign({}, HEIST, {name: 'Money Heist', overview: 'A robbery of the mint.'}) : HEIST] : [];
  if (/search\/movie/.test(u.pathname)) return /dune/.test(q) ? [DUNE] : [];
  return [];
}
const srv = http.createServer((q, r) => {
  const p = path.join(WEB, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(WEB) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, {'content-type': MIME[path.extname(p)] || 'application/octet-stream'});
  return r.end(fs.readFileSync(p));
});
(async () => {
  await new Promise((y) => srv.listen(0, '127.0.0.1', y));
  const base = `http://127.0.0.1:${srv.address().port}/`;
  let b;
  try { b = await pw.chromium.launch(process.env.CHROME_BIN ? {executablePath: process.env.CHROME_BIN} : {}); } catch (e) { console.log('t_resgroup: browser part SKIPPED (no Chromium)'); return done(); }
  await Promise.all([['phone', 390, 844], ['tv', 1280, 720]].map(async ([name, width, height]) => {
    const phone = name === 'phone', cx = await b.newContext({viewport: {width, height}, serviceWorkers: 'block', bypassCSP: true, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce'});
    await cx.addInitScript((sh) => { if (!localStorage.getItem('bn_cfg')) { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: '0'.repeat(32), shell: sh})); localStorage.setItem('bn_tg_session', JSON.stringify('fake')); localStorage.setItem('bn_fit_offer', '1'); } }, name);
    const pg = await cx.newPage(), errs = [], at = (m) => name + ': ' + m;
    pg.setDefaultTimeout(8000);
    pg.on('pageerror', (e) => errs.push(String(e)));
    await pg.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
    await pg.route('**/tg.js*', (r) => r.fulfill({body: FAKE, contentType: 'text/javascript'}));
    let asked = 0;
    await pg.route('https://api.themoviedb.org/**', (r) => { const u = new URL(r.request().url()); if (/search\/(tv|movie)/.test(u.pathname)) asked++; return r.fulfill({body: JSON.stringify({results: tmdb(u)}), contentType: 'application/json', headers: {'access-control-allow-origin': '*'}}); });
    try {
      await pg.goto(base + '#/');
      await pg.waitForFunction(() => window.TN && TN.provider);
      await pg.evaluate(async () => {
        const S = await TN.provider('tgsearch');
        let id = 1;
        const r = (file, duration, o) => Object.assign({chat_id: '-100101', msg_id: id++, chat_title: 'ערוץ', file, duration, size: 9e8, caption: '', langs: [], quality: +((/(\d{3,4})p/.exec(file) || [])[1] || 0), doc_id: 'd' + id}, o);
        const rows = [r('Fauda.S01E02.720p.mkv', 2400), r('Fauda.S01E01.1080p.mkv', 2400), r('Fauda.S01E02.1080p.mkv', 2400), r('פאודה עונה 2 פרק 1.mp4', 2400), r('video_1.mp4', 2400, {caption: 'שטיסל פרק 1'}),
          r('Money.Heist.S01E01.1080p.mkv', 3000), r('Dune.2021.1080p.mkv', 9300), r('Dune.2021.2160p.mkv', 9300), r('Dune teaser.mp4', 60, {size: 1e7}), r('VID_20230101.mp4', 1500), r('Unknown Words Here.mp4', 1500), r('A Lost Film 1970.mkv', 5400)];
        window.__late = null; window.__r = r; window.__played = [];
        S.free = async (q, o) => { window.__late = o.onLate; return rows; };
        S.freeHasMore = () => false;
        S.play = (x) => { window.__played.push(x.file); };
      });
      await pg.evaluate(() => TN.go('#/telegram/v=find&q=x'));
      await pg.waitForFunction(() => /פאודה/.test((document.querySelector('.rg') || {}).innerText || '') && /חולית/.test(document.querySelector('.rg').innerText) && /בית הנייר/.test(document.querySelector('.rg').innerText));
      await pg.waitForFunction(() => !/Unknown Words/.test(document.querySelector('.rg').innerText) && /אין תיאור/.test(document.querySelector('.rg').innerText));
      const see = () => pg.evaluate(() => [...document.querySelectorAll('.rg section')].filter((s) => !s.hidden).map((s) => [...s.querySelectorAll('.rg_f')].map((x) => [x.querySelector('b').textContent, x.querySelector('small').textContent, x.querySelector('.rg_o').textContent])));
      const s = await see(), flat = s.flat();
      const by = (t) => flat.find((x) => x[0] === t) || [];
      ok(s.length === 2 && s[0].map((x) => x[0]).join() === 'פאודה,שטיסל,בית הנייר' && s[1].map((x) => x[0]).join() === 'חולית,A Lost Film', at('series and films, nothing else: ' + JSON.stringify(s.map((x) => x.map((y) => y[0])))));
      ok(/2015/.test(by('פאודה')[1]) && /8\.1/.test(by('פאודה')[1]) && /עונות:\s2/.test(by('פאודה')[1]) && /פרקים:\s3/.test(by('פאודה')[1]) && /מסתערבים/.test(by('פאודה')[2]), at('two languages, one series, with its data and description: ' + by('פאודה')));
      ok(by('בית הנייר')[2] === 'A robbery of the mint.', at('found by its English name, the English description when there is no Hebrew one: ' + by('בית הנייר')));
      ok(/קבצים:\s2/.test(by('חולית')[1]) && by('A Lost Film')[2] === 'אין תיאור.', at('a film with its versions; one the catalogue does not know says so'));
      ok(!/VID_|teaser|Unknown/.test(await pg.evaluate(() => document.querySelector('#view').innerText)), at('files that say nothing and short clips are not shown'));
      ok(await pg.locator('.rg .hrow').count() === 0, at('no loose file is drawn before a folder is opened'));
      if (OUT) await pg.screenshot({path: path.join(OUT, 'rg_' + name + '.png')});
      // ---- open the series
      const head = pg.locator('.rg_h').first();
      if (phone) await head.click(); else { await head.focus(); await pg.keyboard.press('Enter'); }
      await pg.locator('.rg_b .hrow').first().waitFor();
      ok(JSON.stringify(await pg.$$eval('.rg_b h3, .rg_b .hrow .t', (l) => l.map((x) => x.textContent))) === JSON.stringify(['עונה 1', 'פרק 1', 'פרק 2', 'עונה 2', 'פרק 1']), at('inside: seasons and one row per episode'));
      await pg.locator('.rg_b .chip').first().click();
      ok(await pg.locator('.rg_v .hrow').count() === 1, at('the other versions of an episode'));
      if (OUT) await pg.screenshot({path: path.join(OUT, 'rg_' + name + '_open.png')});
      await pg.locator('.rg_b .hrow').nth(1).click();
      ok((await pg.evaluate(() => window.__played)).join() === 'Fauda.S01E02.1080p.mkv', at('an episode plays its best version'));
      // ---- late files join their folder, the focus stays
      if (!phone) await head.focus();
      const before = asked;
      await pg.evaluate(() => window.__late([window.__r('Fauda.S01E03.1080p.mkv', 2400), window.__r('Dune.2021.720p.mkv', 9300)]));
      await pg.waitForFunction(() => /פרקים:\s4/.test(document.querySelector('.rg').innerText));
      ok(asked === before && await pg.locator('.rg_f').count() === flat.length && /קבצים:\s3/.test((await see()).flat().find((x) => x[0] === 'חולית')[1]), at('late files join their folders and ask nothing again'));
      if (!phone) ok(await pg.evaluate(() => /rg_h/.test(document.activeElement.className)), at('the focus did not move'));
      ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), at('nothing wider than the screen'));
      // ---- the plain list
      await pg.locator('.chip', {hasText: 'רשימת קבצים'}).click();
      await pg.waitForFunction(() => document.querySelectorAll('.tgm-list > .hrow').length === 10 && !document.querySelector('.rg'));
      ok(true, at('the plain list'));
      ok(!errs.length, at('no script errors ' + errs));
    } catch (e) { ok(false, at(String(e).slice(0, 300))); if (OUT) await pg.screenshot({path: path.join(OUT, 'rg_' + name + '_fail.png')}); }
    await cx.close();
  }));
  await b.close(); srv.close(); done();
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
