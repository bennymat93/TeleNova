'use strict';
// node src/qa/web/t_telemedia_browser.js [folder for pictures] - 12.0: Telemedia from end to end in a real browser with a made-up
//   Telegram account (fixtures/tgshelf_fake.js + a Telemedia channel): the page without a sign-in, finding and marking the
//   channel, its own group in the links after Telegram's, the general search, a press plays the file from that channel, and
//   nothing is ever written to Telegram. No real account. SKIPPED (exit 0) without Playwright / CHROME_BIN.
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web'), OUT = process.argv[2] || '';
const need = (name) => { for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } } try { return require(name); } catch (e) { return null; } };
const pw = need('playwright-core') || need('playwright');
if (!pw || !process.env.CHROME_BIN) { console.log('t_telemedia_browser: SKIPPED (needs CHROME_BIN)'); process.exit(0); }
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
let FAKE = fs.readFileSync(path.join(__dirname, 'fixtures', 'tgshelf_fake.js'), 'utf8');
const put = (a, b) => { if (!FAKE.includes(a)) throw new Error('the fixture changed: ' + a); FAKE = FAKE.replace(a, b); };
put("ch(104, 'Empty channel'),", "ch(104, 'Empty channel'), ch(105, 'טלמדיה סרטים', {username: 'some_movies'}), ch(106, 'Films', {username: 'cha1m_films'}),");
put("  const tags = [", "  vid(chats[1], 510, 'Fight.Club.1999.720p.BluRay.x264.mkv', 'Fight Club 1999', {dur: 8340});\n" +
  "  vid(chats[4], 700, 'Fight.Club.1999.1080p.BluRay.x264.mkv', 'מועדון קרב Fight Club 1999', {dur: 8340, size: 8e9}); vid(chats[4], 701, 'Heat.1995.1080p.mkv', 'Heat 1995', {dur: 10200});\n  const tags = [");
put('chats: chats.slice(0, 4)', 'chats: chats.filter((x) => x.className === "Channel")');
const FILM = {id: 550, title: 'Fight Club', original_title: 'Fight Club', release_date: '1999-10-15', runtime: 139, media_type: 'movie', overview: 'x', external_ids: {imdb_id: 'tt0137523'}, imdb_id: 'tt0137523'};
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'};
const srv = http.createServer((q, r) => {
  const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/\/$/, '/index.html'));
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); });
});
(async () => {
  await new Promise((y) => srv.listen(0, '127.0.0.1', y));
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const b = await pw.chromium.launch({executablePath: process.env.CHROME_BIN, args: ['--no-sandbox']});
  const open = async (w, h, inn) => {
    const cx = await b.newContext({viewport: {width: w, height: h}, serviceWorkers: 'block', bypassCSP: true, hasTouch: w < 800, isMobile: w < 800});
    await cx.addInitScript(() => { if (!localStorage.getItem('bn_cfg')) localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: '0'.repeat(32)})); });
    const p = await cx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e))); p.setDefaultTimeout(10000);
    await p.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
    await p.route('**/tg.js*', (r) => r.fulfill({contentType: 'text/javascript', body: inn ? FAKE : FAKE.replace('hasSession: () => true, connected: () => true', 'hasSession: () => false, connected: () => false')}));
    await p.route('https://api.themoviedb.org/**', (r) => r.fulfill({contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: JSON.stringify(/movie\/550/.test(r.request().url()) ? FILM : /search\/(multi|movie)/.test(r.request().url()) ? {results: [FILM]} : {results: []})}));
    return p;
  };
  const shot = async (p, x) => { if (OUT) await p.screenshot({path: path.join(OUT, 'tm_' + x + '.png')}); };
  try {
    // ---- no sign-in: the page says what to do first, and the button leads there
    const q = await open(390, 844, false);
    await q.goto(base + '#/telemedia');
    await q.locator('#view button', {hasText: 'התחברות לטלגרם'}).click();
    ok(/^#\/tglogin/.test(await q.evaluate(() => location.hash)), 'without a sign-in: to the Telegram sign-in page');
    await shot(q, '0_login');
    ok(!q.errs.length, 'no page errors (signed out) ' + q.errs);
    for (const [name, w, h] of [['phone', 390, 844], ['desk', 1280, 720]]) {
      const p = await open(w, h, true);
      // ---- it is found from the services page
      await p.goto(base + '#/services');
      await p.waitForFunction(() => !!document.querySelector('#view a[href="#/telemedia"], #view [data-href="#/telemedia"]') || /Telemedia/.test(document.getElementById('view').innerText));
      ok(true, name + ': on the services page');
      await p.goto(base + '#/telemedia');
      const rows = () => p.$$eval('#view .sv_list button[aria-pressed]', (l) => l.map((x) => [x.querySelector('bdi').textContent, x.getAttribute('aria-pressed')]));
      await p.locator('#view .sv_list button').first().waitFor();
      let l = await rows();
      ok(l.length === 6 && l[0][0] === 'טלמדיה סרטים' && l[1][0] === 'Films', name + ': the likely channels come first ' + JSON.stringify(l));
      await p.fill('#view input[type=search]', 'טלמדיה');
      l = await rows(); ok(l.length === 1, name + ': the find box');
      await p.locator('#view .sv_list button').first().click();
      ok((await rows())[0][1] === 'true' && /1/.test(await p.locator('#view p[role=status]').innerText()), name + ': marked');
      await shot(p, name + '_1_marked');
      await p.reload(); await p.locator('#view .sv_list button').first().waitFor();
      l = await rows(); ok(l[0][0] === 'טלמדיה סרטים' && l[0][1] === 'true' && l.filter((x) => x[1] === 'true').length === 1, name + ': still marked after a restart');
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + ': nothing wider than the screen');
      // ---- the links of a film: Telegram's own group, then Telemedia's
      await p.evaluate(() => { window.__opened = []; return TN.provider('player').then((P) => { P.open = async (o) => { window.__opened.push(o); return {}; }; }); });
      await p.evaluate(() => { TN.provider('sources').then((S) => S.pick({type: 'movie', id: 550, imdb: 'tt0137523', title: 'Fight Club', year: 1999, runtime: 139}, {noAuto: true})); });
      await p.waitForFunction(() => /Telemedia/.test((document.getElementById('sheet') || {}).innerText || ''), null, {timeout: 40000});
      await p.waitForTimeout(1500);
      const g = await p.evaluate(async () => { const S = await TN.provider('tgsearch'); return (await S.sources({type: 'movie', id: 550, imdb: 'tt0137523', title: 'Fight Club', year: 1999, runtime: 139}, {})).map((x) => [String(x.tg.chat_id), x.tg.file]); });
      ok(g.some((x) => x[0] === '-100105' && /Fight/.test(x[1])) && !g.some((x) => /Heat/.test(x[1])), name + ': only the film asked for, from the marked channel ' + JSON.stringify(g));
      const txt = await p.evaluate(() => document.getElementById('sheet').innerText);
      ok(txt.indexOf('Telemedia') > 0 && /Fight\.?.?Club/.test(txt), name + ': the group in the links');
      await shot(p, name + '_2_links');
      const heads = await p.evaluate(() => { const o = []; document.querySelectorAll('#sheet *').forEach((e) => { if (e.children.length > 2) return; const t = e.textContent.trim(); if (/^(טלגרם|Telemedia)\b/.test(t) || /^טלגרם/.test(t)) o.push(t.slice(0, 20)); }); return o; });
      ok(heads.length && heads.some((x) => /Telemedia/.test(x)), name + ': its heading ' + JSON.stringify(heads));
      await p.evaluate(() => TN.closeModal()); await p.waitForTimeout(700);
      // ---- the general search, and a press plays that channel's file
      const r = await p.evaluate(async () => { const T = await TN.provider('telemedia'), l = await T.search('Fight', {}); window.__opened.length = 0; if (l[0]) await l[0].open(); await new Promise((k) => setTimeout(k, 800)); const o = window.__opened[0] || {}; return {n: l.length, title: l[0] && l[0].title, tg: o.tg && [String(o.tg.chat_id || o.tg.chat || o.tg.peer), o.tg.msg_id || o.tg.msg]}; });
      ok(r.n === 1 && /Fight/.test(r.title) && r.tg && r.tg[0] === '-100105' && r.tg[1] === 700, name + ': found and played from the channel ' + JSON.stringify(r));
      ok(await p.evaluate(() => TN.settings.get('telemedia_chats').length) === 1, name + ': one channel kept');
      // ---- unmarked again: no group, no search
      await p.goto(base + '#/telemedia'); await p.locator('#view .sv_list button').first().click();
      ok(await p.evaluate(async () => { const T = await TN.provider('telemedia'); return T.idle() && !(await T.search('Fight', {})).length; }), name + ': unmarked = not asked');
      ok(await p.evaluate(() => window.__sent.length) === 0, name + ': nothing was written to Telegram');
      ok(!p.errs.length, name + ': no page errors ' + p.errs.slice(0, 3));
      await p.context().close();
    }
  } catch (e) { ok(false, e.stack.slice(0, 900)); } finally { await b.close(); srv.close(); }
  console.log(bad ? `t_telemedia_browser FAILED (${bad} of ${n})` : `t_telemedia_browser OK (${n} checks)`);
  process.exit(bad ? 1 : 0);
})();
