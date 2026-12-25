'use strict';
// node src/qa/web/t_meant.js [folder for pictures] - 11.15.1 (owner): "did you mean one or more of these?" (web/meant.js).
//   pure part, then headless Chromium with a stub catalogue, a stub AI and stub sources (no network): the window on the
//   search page, what is searched beside the typed words, one name, several names, a known name (no AI call), an
//   invented title, a viewer who already does something else. SKIPPED without Playwright.
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web'), OUT = process.argv[2] || '';
const C = require(path.join(WEB, 'meant.js'));
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
ok(C.join(['Fauda', 'A | B']) === 'Fauda | A B' && C.split('Fauda | Dune ').join() === 'Fauda,Dune' && C.split('a|b').length === 1, 'several titles in one search');
ok(C.names({items: [{title: 'a', score: 0.8}, {title: 'b', score: 0.5}, {title: 'c', score: 0.7}, {title: 'd', score: 0.7}]}).join() === 'a,c' && !C.names({exact: true, items: []}).length, 'only the sure ones are searched beside the text, two at most');
const SRC = fs.readFileSync(path.join(WEB, 'meant.js'), 'utf8');
ok(!/\(\?<[=!]/.test(SRC) && !/\?\?|\?\.[a-zA-Z(]/.test(SRC), 'no look-behind, ?? or ?.');
const done = () => { console.log(fails ? `t_meant FAILED (${fails} of ${n})` : `t_meant OK (${n} checks)`); process.exit(fails ? 1 : 0); };
function need(name) {
  for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } }
  try { return require(name); } catch (e) { return null; }
}
const pw = need('playwright-core') || need('playwright');
if (!pw) { console.log('t_meant: browser part SKIPPED (no playwright; set PW_DIR)'); done(); }
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'};
const FAKE = fs.readFileSync(path.join(__dirname, 'fixtures', 'tgshelf_fake.js'), 'utf8');
const T = [{id: 1, media_type: 'tv', name: 'פאודה', original_name: 'Fauda', first_air_date: '2015-02-15', popularity: 40, vote_count: 500}, {id: 2, media_type: 'tv', name: 'בית הנייר', original_name: 'La casa de papel', first_air_date: '2017-05-02', popularity: 200, vote_count: 9000, poster_path: '/a.jpg'},
  {id: 3, media_type: 'movie', title: 'פנים של כסף', original_title: 'Inside Man', release_date: '2006-03-17', popularity: 30, vote_count: 4000}];
const EN = {'Money Heist': 2, 'Inside Man': 3};
const find = (q) => T.filter((x) => [x.name || x.title, x.original_name || x.original_title].concat(Object.keys(EN).filter((k) => EN[k] === x.id)).some((s) => s.toLowerCase().includes(q.toLowerCase())));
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
  try { b = await pw.chromium.launch(process.env.CHROME_BIN ? {executablePath: process.env.CHROME_BIN} : {}); } catch (e) { console.log('t_meant: browser part SKIPPED (no Chromium)'); return done(); }
  await Promise.all([['phone', 390, 844], ['tv', 1280, 720]].map(async ([name, width, height]) => {
    const phone = name === 'phone', cx = await b.newContext({viewport: {width, height}, serviceWorkers: 'block', bypassCSP: true, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce'});
    await cx.addInitScript((sh) => { if (!localStorage.getItem('bn_cfg')) { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: '0'.repeat(32), shell: sh})); localStorage.setItem('bn_tg_session', JSON.stringify('fake')); localStorage.setItem('bn_fit_offer', '1'); } }, name);
    const pg = await cx.newPage(), errs = [], at = (m) => name + ': ' + m;
    pg.setDefaultTimeout(8000);
    pg.on('pageerror', (e) => errs.push(String(e)));
    await pg.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
    await pg.route('**/tg.js*', (r) => r.fulfill({body: FAKE, contentType: 'text/javascript'}));
    await pg.route('https://api.themoviedb.org/**', (r) => { const u = new URL(r.request().url()), q = u.searchParams.get('query') || '', k = (/search\/(tv|movie)/.exec(u.pathname) || [])[1];
      return r.fulfill({body: JSON.stringify({results: /search\//.test(u.pathname) ? find(q).filter((x) => !k || x.media_type === k) : []}), contentType: 'application/json', headers: {'access-control-allow-origin': '*'}}); });
    const search = (q) => pg.evaluate((x) => TN.go('#/search/' + encodeURIComponent(x)), q);
    const titles = () => pg.$$eval('.mn_b b', (l) => l.map((x) => x.textContent));
    try {
      await pg.goto(base + '#/');
      await pg.waitForFunction(() => window.TN && TN.provider);
      await pg.evaluate(async () => {
        window.__ai = 0; window.__asked = [];
        const cand = (title, original_title, year, type, conf) => ({title, original_title, year, type, conf, evidence: 'שוד גדול'});
        await TN.loadScript('aisearch.js');
        TNFind._env.AI = null;
        const AI = {keys: () => ({any: true}), route: () => [{provider: 'x', model: 'm'}], hedge: async (c, o, validate) => {
          if (/typed in the search box/.test(o.user)) window.__ai++;
          await new Promise((r) => setTimeout(r, window.__slow || 100));
          return {provider: 'x', model: 'm', value: validate(JSON.stringify({candidates: [cand('Money Heist', 'La casa de papel', 2017, 'tv', 0.95), cand('Inside Man', 'Inside Man', 2006, 'movie', 0.4), cand('A Film That Is Not', '', 2020, 'movie', 0.9)], clarify: []}))};
        }};
        window.TNAI = AI; TN.loadAi = async () => AI;
        await TN.providers('search');
        const src = (name) => TN.registerProvider(name, {kinds: ['search', 'source'], label: name, hasToken: () => true, async search(q, o) {
          const names = o.names ? await o.names : null; window.__asked.push([name, q, names]); return q === 'הבית של הכסף' ? [] : [{title: q + '.S01E01.1080p.mkv', sub: '1 GB', kind: 'torrent', open() {}}]; }});
        src('tgsearch'); src('rd');
      });
      // ---- a name nobody gave: the window, by itself
      await search('הבית של הכסף');
      await pg.waitForSelector('.mn_b');
      ok((await titles()).join() === 'בית הנייר,פנים של כסף', at('real titles only, the surest first: ' + await titles()));
      ok(/האם התכוונת לאחד או יותר/.test(await pg.$eval('#sheet', (x) => x.textContent)), at('the question'));
      if (OUT) await pg.screenshot({path: path.join(OUT, 'mn_' + name + '.png')});
      await pg.waitForFunction(() => window.__asked.some((x) => x[0] === 'rd' && x[1] === 'בית הנייר'));
      const asked = await pg.evaluate(() => window.__asked);
      ok(asked.some((x) => x[0] === 'rd' && x[1] === 'הבית של הכסף') && asked.some((x) => x[0] === 'tgsearch' && x[1] === 'הבית של הכסף' && x[2].join() === 'בית הנייר'), at('the typed words are still searched, the name beside them ' + JSON.stringify(asked)));
      // ---- one name
      if (phone) await pg.click('.mn_b'); else { await pg.focus('.mn_b'); await pg.keyboard.press('Enter'); }
      await pg.waitForFunction(() => decodeURIComponent(location.hash) === '#/search/בית הנייר');
      await pg.waitForTimeout(500);
      ok(await pg.$eval('#modal', (x) => x.hidden) && await pg.evaluate(() => window.__ai) === 1, at('the search of that name; a known name asks no AI and opens no window'));
      // ---- back: no second window, the line stays; several names
      await search('הבית של הכסף');
      await pg.waitForSelector('.mn_line .chip');
      await pg.waitForTimeout(300);
      ok(await pg.$eval('#modal', (x) => x.hidden), at('the window opens by itself once'));
      if (OUT) await pg.screenshot({path: path.join(OUT, 'mn_' + name + '_line.png')});
      await pg.locator('.mn_line .chip').last().click();
      await pg.waitForSelector('.mn_c');
      await pg.locator('.mn_c').nth(0).click(); await pg.locator('.mn_c').nth(1).click();
      await pg.evaluate(() => { window.__asked = []; TN.emit('sources', null); });      // (11.15.4: the answers of this visit are kept)
      await pg.locator('.mn_a .btn').first().click();
      await pg.waitForFunction(() => window.__asked.length >= 3 && /בית הנייר \| פנים של כסף/.test(decodeURIComponent(location.hash)));
      const two = await pg.evaluate(() => window.__asked);
      ok(two.some((x) => x[0] === 'tgsearch' && x[1] === 'בית הנייר | פנים של כסף') && ['בית הנייר', 'פנים של כסף'].every((w) => two.some((x) => x[0] === 'rd' && x[1] === w)), at('several names in one search ' + JSON.stringify(two)));
      await pg.waitForFunction(() => ['בית הנייר', 'פנים של כסף'].every((w) => [...document.querySelectorAll('.hub_tgrid .card')].some((c) => c.textContent.includes(w))));
      ok(true, at('both titles on the page'));
      // ---- the viewer already does something else: no window over it
      await pg.evaluate(() => { window.__slow = 1200; });
      await search('השוד המושלם של הבנק');
      await pg.waitForTimeout(400);
      await pg.keyboard.press('Shift');
      await pg.waitForSelector('.mn_line .chip');
      ok(await pg.$eval('#modal', (x) => x.hidden), at('no window over a viewer who began to do something'));
      ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), at('nothing wider than the screen'));
      ok(!errs.length, at('no script errors ' + errs));
    } catch (e) { ok(false, at(String(e).slice(0, 400))); if (OUT) await pg.screenshot({path: path.join(OUT, 'mn_' + name + '_fail.png')}); }
    await cx.close();
  }));
  await b.close(); srv.close(); done();
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
