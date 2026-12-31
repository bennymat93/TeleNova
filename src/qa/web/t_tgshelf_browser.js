'use strict';
// node t_tgshelf_browser.js [folder for pictures] - 11.15: the Telegram shelf in headless Chromium with a fake account
// (fixtures/tgshelf_fake.js): a channel as series, two in one channel, folders, Home rows, tying a file, /tag replies, small
// pictures, a live broadcast through MediaSource. No network, no real account. SKIPPED (exit 0) without Playwright / Chromium.
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web'), OUT = process.argv[2] || '';
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } else if (OUT) console.log('ok  ', m); };
function need(name) {
  for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } }
  try { return require(name); } catch (e) { return null; }
}
const pw = need('playwright-core') || need('playwright');
if (!pw) { console.log('t_tgshelf_browser: SKIPPED (no playwright; set PW_DIR)'); process.exit(0); }
const le = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; };
const PART = Buffer.concat([le(0xa12e810d), Buffer.from('\u0003mp4'), le(1), le(0), fs.readFileSync(path.join(__dirname, 'fixtures', 'live_part.mp4'))]);
const FAKE = fs.readFileSync(path.join(__dirname, 'fixtures', 'tgshelf_fake.js'), 'utf8') + `;window.__part = Uint8Array.from(atob('${PART.toString('base64')}'), (c) => c.charCodeAt(0));`;
const FILM = {id: 550, title: 'Fight Club', original_title: 'Fight Club', release_date: '1999-10-15', runtime: 139, media_type: 'movie', overview: 'x', external_ids: {imdb_id: 'tt0137523'}, imdb_id: 'tt0137523'};
const SHOW = {id: 1668, name: 'Fauda', original_name: 'Fauda', first_air_date: '2015-02-15', media_type: 'tv', number_of_seasons: 2, seasons: [], external_ids: {imdb_id: 'tt4565380'}};
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm'};
const srv = http.createServer((q, r) => {
  const f = path.join(WEB, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'});
  return r.end(fs.readFileSync(f));
});
(async () => {
  await new Promise((y) => srv.listen(0, '127.0.0.1', y));
  const base = `http://127.0.0.1:${srv.address().port}/`;
  let b;
  try { b = await pw.chromium.launch(process.env.CHROME_BIN ? {executablePath: process.env.CHROME_BIN} : {}); } catch (e) { console.log('t_tgshelf_browser: SKIPPED (no Chromium)'); process.exit(0); }
  const cx = await b.newContext({viewport: {width: 390, height: 844}, serviceWorkers: 'block', bypassCSP: true, hasTouch: true, isMobile: true});
  await cx.addInitScript(() => { if (!localStorage.getItem('bn_cfg')) { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', live: 'tn', radio: 'IL', tmdb: '0'.repeat(32)})); localStorage.setItem('bn_tg_session', JSON.stringify('fake')); } });
  const pg = await cx.newPage(), errs = [];
  pg.setDefaultTimeout(8000);
  pg.on('pageerror', (e) => errs.push(String(e)));
  await pg.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
  await pg.route('**/tg.js*', (r) => r.fulfill({body: FAKE, contentType: 'text/javascript'}));
  await pg.route('https://api.themoviedb.org/**', (r) => {
    const u = r.request().url();
    const d = /search\/multi/.test(u) ? {results: [FILM, SHOW]} : /search\/tv/.test(u) ? {results: [SHOW]} : /movie\/550/.test(u) ? FILM : /tv\/1668/.test(u) ? SHOW : {results: []};
    return r.fulfill({body: JSON.stringify(d), contentType: 'application/json', headers: {'access-control-allow-origin': '*'}});
  });
  const shot = async (x) => { if (OUT) await pg.screenshot({path: path.join(OUT, x + '.png')}); };
  const shelf = () => pg.evaluate(() => (JSON.parse(localStorage.getItem('bn_tg_shelf') || 'null') || {items: {}}).items);
  const go = (h) => pg.goto(base + h), L = (s, t) => pg.locator(s, t ? {hasText: t} : undefined);
  try {
    // ---- the channel page: small pictures, a row on Home, "show as a series"
    await go('#/telegram/v=chat&c=-100101');
    await L('.tgm-pic').first().waitFor();
    await pg.waitForFunction(() => document.querySelectorAll('.tgm-th.sh-pic').length > 2);
    const th = await pg.evaluate(() => window.__thumbs);
    ok(th > 0 && th < 40, 'small pictures only for what is near the screen: ' + th);
    await shot('1_channel');
    await L('.tgm-acts button', 'הוספה למסך הבית').click();
    ok('c:-100101' in await shelf(), 'the channel is a Home row');
    await L('.tgm-acts a', 'הצגה כסדרה').click();
    await L('[data-b="names"] .chip', 'פאודה').click();
    const sum = await L('[data-b="sum"]').innerText();
    ok(/2/.test(sum) && /140/.test(sum), 'preview: ' + sum);
    await L('[data-b="link"] button').click();
    await L('.sh-pick .hrow').first().click();
    await pg.waitForFunction(() => /Fauda/.test(document.querySelector('[data-b="link"]').textContent));
    await shot('2_edit');
    await L('button', 'שמירה והוספת עוד סדרה').click();
    await L('[data-b="names"] .chip', 'שטיסל').click();
    await L('[data-b="acts"] button[type=submit]').click();
    await pg.waitForFunction(() => /v=series/.test(location.hash));
    await L('.sh-ep').first().waitFor();
    const items = await shelf(), s = Object.keys(items).filter((k) => k.startsWith('s:')).map((k) => items[k]);
    ok(s.length === 2 && s.filter((x) => x.tm === '1668').length === 1, 'two series of one channel, one linked: ' + JSON.stringify(s.map((x) => [x.name, x.kw])));
    ok(await L('.sh-ep').count() === 5, 'the episodes of the second');
    await shot('3_series');
    // ---- playing an episode, and what comes next
    await pg.evaluate(() => { window.__opened = []; return TN.provider('player').then((P) => { window.__po = P.open; P.open = async (o) => { window.__opened.push(o); return {}; }; }); });
    await L('.sh-ep').nth(1).click();
    await pg.waitForFunction(() => window.__opened.length === 1);
    const o = await pg.evaluate(async () => { const x = window.__opened[0], m = await x.next(); return {e: x.meta.episode, msg: x.tg.msg, n: [m.episode, m.tgRow.msg_id]}; });
    ok(o.e === 2 && o.n[0] === 3 && o.n[1] === o.msg + 1, 'the next episode of the channel: ' + JSON.stringify(o));
    // ---- the shelf, folders, a folder on Home
    await go('#/shelf');
    await L('a.card').nth(1).waitFor();
    await shot('4_shelf');
    await go('#/shelf/v=folders');
    await L('a.card', 'הסרטים שלי').click();
    await L('.card .sh-pic').first().waitFor();
    await L('.tgm-acts button').first().click();
    await shot('5_folder');
    // ---- 11.15.1: the archive and the main list, each a folder of its own; a folder that hides its archived chats shows them last
    const names = async () => { await pg.waitForFunction(() => !document.querySelector('.skel') && document.querySelectorAll('a.card').length); return pg.$$eval('a.card', (l) => l.map((x) => x.getAttribute('href'))); };
    const inF = async (id) => { await go('#/shelf/v=folder&f=' + id); return names(); };
    const total = await pg.evaluate(async () => { const S = await TN.provider('tgsearch'), c = await (await TN.tg()).client(); return (await S.allDialogs(c)).length; });
    const arc = await inF('900001'), main = await inF('900002'), chans = await inF('3');
    ok(arc.length === 1 && main.length >= 1 && main.indexOf(arc[0]) < 0 && arc.length + main.length <= total, 'archive and main list: ' + JSON.stringify([arc, main, total]));
    ok(chans[chans.length - 1] === arc[0] && chans.length > 1, 'the archived channel of a folder comes last: ' + JSON.stringify(chans));
    await go('#/telegram/v=chats&a=arc');
    await L('.chip', 'ארכיון').first().waitFor();
    await shot('5b_chats_archive');
    ok(await pg.evaluate(() => document.querySelectorAll('.card').length) === 1, 'the chats page: only the archive');
    await go('#/telegram/v=sources&k=channel');
    await L('.tgm-srclist').waitFor(); await shot('5c_sources');
    // ---- tying a file (hold = the menu), to a film chosen in the catalogue
    await go('#/telegram/v=chat&c=-100102');
    const f = L('.tgm-pic', 'home movie');
    await f.waitFor();
    await f.dispatchEvent('contextmenu');
    await L('.popmenu button', 'שיוך לסרט').click();
    await L('.sh-pick input').fill('fight club');
    await L('.sh-pick button[type=submit]').click();
    await L('.sh-pick .hrow').first().click();
    await pg.waitForFunction(() => 't:-100102:501@movie:550' in ((JSON.parse(localStorage.getItem('bn_tg_shelf')) || {}).items || {}));
    ok(await pg.evaluate(() => window.__sent.length) === 0, 'nothing is written to Telegram');
    // ---- the links of that film: the tied file and the one with a /tag reply
    const r = await pg.evaluate(async () => { const P = await TN.provider('tgsearch'); return (await P.sources({type: 'movie', id: 550, imdb: 'tt0137523', title: 'Fight Club', year: 1999, runtime: 139}, {})).map((x) => [x.tg.msg_id, !!x.tagged]); });
    ok(JSON.stringify(r.slice(0, 2)) === '[[501,true],[502,true]]', 'both first in the links: ' + JSON.stringify(r));
    const q = await pg.evaluate(async () => { const P = await TN.provider('tgsearch'); return (await P.sources({type: 'tv', id: 1668, title: 'Fauda', season: 2, episode: 3}, {})).filter((x) => x.tagged).map((x) => x.tg.file); });
    ok(q.length && /S02E03/.test(q[0]), 'the linked channel on the usual page of the series: ' + q);
    await pg.evaluate(() => { TN.provider('sources').then((S) => S.pick({type: 'movie', id: 550, imdb: 'tt0137523', title: 'Fight Club', year: 1999, runtime: 139}, {noAuto: true})); });
    await pg.waitForFunction(() => /🏷️/.test((document.getElementById('sheet') || {}).innerText || ''), null, {timeout: 30000});
    await pg.waitForTimeout(1500);
    await shot('6_links');
    await pg.evaluate(() => TN.closeModal());
    await pg.waitForTimeout(800);                 // (closing goes one step back in the history)
    // ---- Home
    await go('#/');
    await pg.reload();
    await pg.waitForFunction(() => /הסרטים שלי/.test(document.body.innerText) && /סדרות מערוצים/.test(document.body.innerText));
    await pg.evaluate(() => [...document.querySelectorAll('h2')].find((x) => /סדרות מערוצים/.test(x.textContent)).scrollIntoView());
    await pg.waitForTimeout(1200);
    await shot('7_home');
    // ---- a live broadcast
    await go('#/shelf/v=live');
    await L('.card', 'Live sports').click();
    const can = await pg.evaluate(() => MediaSource.isTypeSupported('video/mp4; codecs="avc1.64000c,mp4a.40.2"'));
    if (!can) console.log('t_tgshelf_browser: the live part SKIPPED (this Chromium has no H.264)');
    else {
      const T = () => pg.evaluate(() => { const v = document.querySelector('.pl-root video'); return v ? v.currentTime : -1; });
      await pg.waitForFunction(() => (document.querySelector('.pl-root video') || {}).currentTime > 2, null, {timeout: 30000});
      ok(await pg.evaluate(() => document.querySelector('.pl-root video').videoWidth) === 160 && await pg.evaluate(() => window.__liveq) === 2, 'the live picture plays');
      const t0 = await T();
      await pg.waitForTimeout(4000);
      const t1 = await T();
      ok(t1 - t0 > 3 && t1 - t0 < 5, 'and goes on: ' + (t1 - t0).toFixed(1) + ' s in 4 s');
      await shot('8_live');
    }
    await pg.evaluate(async () => (await TN.provider('player')).close());         // 12.0: the broadcast is in the one built-in player
    await pg.waitForFunction(() => window.__sent.some((x) => x[0] === 'LeaveGroupCall'));
    ok(JSON.stringify(await pg.evaluate(() => window.__sent)) === '[["JoinGroupCall"],["LeaveGroupCall"]]', 'joined on the press, left on closing');
    // ---- three languages: every text there, nothing wider than the screen
    for (const lang of ['en', 'ru', 'he']) {
      await pg.evaluate((l) => TN.settings.set('lang', l), lang);
      for (const h of ['#/shelf', '#/shelf/v=tags', '#/shelf/v=live', '#/telegram/v=settings', '#/telegram']) {
        await go(h); await pg.reload(); await pg.waitForTimeout(500);
        const w = await pg.evaluate(() => [document.documentElement.scrollWidth <= innerWidth + 1, !/(?:^|[^a-z])(?:sh|tl|tgm)_[a-z]/.test(document.body.innerText)]);
        ok(w[0] && w[1], lang + ' ' + h + ' ' + w);
      }
    }
    await shot('9_telegram');
  } catch (e) {
    await shot('fail');
    console.log(errs, pg.url(), await pg.evaluate(() => document.body.innerText.slice(0, 100)).catch(() => ''));
    ok(false, String(e).slice(0, 2500));
  }
  ok(!errs.length, 'no script errors: ' + errs.slice(0, 3));
  await b.close(); srv.close();
  console.log(fails ? `t_tgshelf_browser FAILED (${fails} of ${n})` : `t_tgshelf_browser OK (${n} checks)`);
  process.exit(fails ? 1 : 0);
})();
