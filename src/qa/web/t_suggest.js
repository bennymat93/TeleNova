'use strict';
// node src/qa/web/t_suggest.js [folder for pictures] - 11.15.1 (owner): suggestions in every search box, also for a name
// typed roughly (web/suggest.js).  Pure part, then headless Chromium with a stub catalogue (no network): the top bar, the
// hub, a catalogue, Telegram, radio; finger and keyboard. SKIPPED without Playwright.
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web'), OUT = process.argv[2] || '';
const C = require(path.join(WEB, 'suggest.js'));
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const row = (names, pop, sure) => ({names, pop, kind: 'tv', year: '2015', sure});
const got = (t, l) => C.pick(t, l).map((x) => x.name).join();
const L = [row(['פאודה', 'Fauda'], 40), row(['משחקי הכס', 'Game of Thrones'], 300), row(['חולית', 'Dune'], 90), row(['The Matrix'], 80)];
for (const [t, w] of [['faudda', 'Fauda'], ['fuada', 'Fauda'], ['פאוד', 'פאודה'], ['משחקי הקס', 'משחקי הכס'], ['game of trones', 'Game of Thrones'], ['כשוגש', 'Fauda'], ['matrx', 'The Matrix']]) ok(got(t, L) === w, t + ' -> ' + w + ': ' + got(t, L));
ok(got('xylophone', L) === '' && got('du', L) === 'Dune', 'another word suggests nothing; two letters only complete');
ok(got('money heist', [row(['בית הנייר', 'La casa de papel'], 50, true)]) === 'בית הנייר', 'found by the catalogue under another name: kept');
ok(C.variants('faudda').includes('fauda') && C.swapKeys('כשוגש') === 'fauda' && C.swapKeys('ptusv') === 'פאודה', 'wordings: a doubled letter, the other keyboard');
const SRC = fs.readFileSync(path.join(WEB, 'suggest.js'), 'utf8');
ok(!/\(\?<[=!]/.test(SRC) && !/\?\?|\?\.[a-zA-Z(]/.test(SRC), 'no look-behind, ?? or ?.');
const done = () => { console.log(fails ? `t_suggest FAILED (${fails} of ${n})` : `t_suggest OK (${n} checks)`); process.exit(fails ? 1 : 0); };
function need(name) {
  for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } }
  try { return require(name); } catch (e) { return null; }
}
const pw = need('playwright-core') || need('playwright');
if (!pw) { console.log('t_suggest: browser part SKIPPED (no playwright; set PW_DIR)'); done(); }
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'};
const FAKE = fs.readFileSync(path.join(__dirname, 'fixtures', 'tgshelf_fake.js'), 'utf8');
const TV = [{id: 1, media_type: 'tv', name: 'פאודה', original_name: 'Fauda', first_air_date: '2015-02-15', popularity: 40}, {id: 2, media_type: 'tv', name: 'משחקי הכס', original_name: 'Game of Thrones', first_air_date: '2011-04-17', popularity: 300}];
const MV = [{id: 3, media_type: 'movie', title: 'חולית', original_title: 'Dune', release_date: '2021-09-15', popularity: 90}];
// like the real one: it completes a beginning, it knows no typing mistakes
const find = (q) => TV.concat(MV).filter((x) => [x.name || x.title, x.original_name || x.original_title].some((s) => s.toLowerCase().includes(q.toLowerCase())));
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
  try { b = await pw.chromium.launch(process.env.CHROME_BIN ? {executablePath: process.env.CHROME_BIN} : {}); } catch (e) { console.log('t_suggest: browser part SKIPPED (no Chromium)'); return done(); }
  await Promise.all([['phone', 390, 844], ['tv', 1280, 720]].map(async ([name, width, height]) => {
    const phone = name === 'phone', cx = await b.newContext({viewport: {width, height}, serviceWorkers: 'block', bypassCSP: true, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce'});
    await cx.addInitScript((sh) => { if (!localStorage.getItem('bn_cfg')) { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: '0'.repeat(32), shell: sh})); localStorage.setItem('bn_tg_session', JSON.stringify('fake')); localStorage.setItem('bn_fit_offer', '1'); } }, name);
    const pg = await cx.newPage(), errs = [], at = (m) => name + ': ' + m;
    pg.setDefaultTimeout(8000);
    pg.on('pageerror', (e) => errs.push(String(e)));
    await pg.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
    await pg.route('**/tg.js*', (r) => r.fulfill({body: FAKE, contentType: 'text/javascript'}));
    await pg.route('https://api.themoviedb.org/**', (r) => { const u = new URL(r.request().url()); const l = /search\/multi/.test(u.pathname) ? find(u.searchParams.get('query') || '') : /tv\/popular/.test(u.pathname) ? TV : /movie\/popular/.test(u.pathname) ? MV : [];
      return r.fulfill({body: JSON.stringify({results: l}), contentType: 'application/json', headers: {'access-control-allow-origin': '*'}}); });
    const list = (sel) => pg.$$eval(sel + ' .sugitem[role="option"]', (l) => l.map((x) => x.getAttribute('data-q')));
    try {
      await pg.goto(base + '#/');
      await pg.waitForFunction(() => window.TN && TN.provider);
      // ---- the top bar
      if (phone) await pg.click('#sopen'); else await pg.focus('#q');
      await pg.locator('#q').pressSequentially('faudda', {delay: 10});
      await pg.waitForSelector('#sug .sugitem[data-q="Fauda"]');
      ok((await pg.$eval('#sug .sugitem[data-q="Fauda"]', (x) => x.textContent)).includes('סדרה · 2015'), at('top bar: a rough name finds the title, with its kind and year'));
      if (OUT) await pg.screenshot({path: path.join(OUT, 'sug_' + name + '_top.png')});
      await pg.keyboard.press('Escape');
      // ---- page boxes
      const box = async (hash, sel, typed, want) => {
        await pg.evaluate((h) => TN.go(h), hash);
        const inp = pg.locator(sel).first();
        await inp.waitFor();
        if (phone) await inp.click(); else await inp.focus();
        await inp.fill('');
        await inp.pressSequentially(typed, {delay: 10});
        await pg.waitForSelector('.sug_in .sugitem[data-q="' + want + '"]');
        const g = await pg.evaluate((s) => { const f = document.querySelector(s).form, w = f.offsetWidth < 560 ? f.getBoundingClientRect() : document.querySelector(s).getBoundingClientRect(), i = document.querySelector(s).getBoundingClientRect(), q = document.querySelector('.sug_in:not([hidden])'), x = q.getBoundingClientRect(); return [q.contains(document.elementFromPoint(x.left + x.width / 2, x.bottom - 12)) ? 1 : 99, Math.round(x.top - i.bottom), Math.round(x.left - w.left), Math.round(x.width - w.width), document.documentElement.scrollWidth - innerWidth]; }, sel);
        ok(g[0] === 1 && Math.abs(g[1]) <= 8 && Math.abs(g[2]) <= 1 && Math.abs(g[3]) <= 1 && g[4] <= 1, at(hash + ': the list is right under the field and over the page ' + g));
        return inp;
      };
      await box('#/hub', '#view .hubform input', 'משחקי הקס', 'משחקי הכס');
      if (OUT) await pg.screenshot({path: path.join(OUT, 'sug_' + name + '_hub.png')});
      await pg.keyboard.press('ArrowDown');
      ok(await pg.$eval('#view .hubform input', (i) => document.activeElement === i && !!document.getElementById(i.getAttribute('aria-activedescendant'))), at('Down marks a row, the focus stays in the field'));
      await pg.keyboard.press('Enter');
      await pg.waitForFunction((w) => decodeURIComponent(location.hash).includes('search/' + w), 'משחקי הכס');
      ok(true, at('Enter searches for the marked name'));
      await box('#/telegram/v=find', '#view .tgm-form input', 'fuada', 'Fauda');
      await pg.locator('.sug_in .sugitem[data-q="Fauda"]').click();
      await pg.waitForFunction(() => /q=Fauda/.test(location.hash));
      ok(true, at('Telegram: a press on a row searches there'));
      await box('#/catalog/m=movie&v=search', '#view .cat-form input', 'dnue', 'Dune');
      await pg.locator('#view .cat-form input').first().fill('fauda');
      await pg.waitForTimeout(700);
      ok(!(await list('.sug_in')).includes('Fauda'), at('the films box suggests films only: ' + await list('.sug_in')));
      ok(!errs.length, at('no script errors ' + errs));
    } catch (e) { ok(false, at(String(e).slice(0, 400))); if (OUT) await pg.screenshot({path: path.join(OUT, 'sug_' + name + '_fail.png')}); }
    await cx.close();
  }));
  await b.close(); srv.close(); done();
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
