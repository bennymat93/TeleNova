'use strict';
// node src/qa/web/t_addons.js - the viewer's own Stremio add-ons (web/addons.js, sources.js, page #/addons).
//   pure: addresses, manifests, how long an answer is kept, health and rest, order
//   browser (Chromium, stub add-ons, no network): one request for one address, kept answers, a retry, the rest of a dead add-on,
//     on / off / order / remove (also when it stands in My sources), the apps' reader, a Nuvio list given in the wrong box
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' ' + JSON.stringify(a));
const done = () => { console.log(bad ? `t_addons FAILED (${bad} of ${n})` : `t_addons OK (${n} checks)`); process.exit(bad ? 1 : 0); };
const A = require(path.join(WEB, 'addons.js'));

eq(['stremio://a.io/x/manifest.json', 'https://a.io/x/configure', 'https://a.io/', 'http://a.io/', 'https://a.io/x/manifest.json?b=1', 'a'].map(A.baseOf), ['https://a.io/x', 'https://a.io/x', 'https://a.io', '', 'https://a.io/x', ''], 'addresses');
eq([A.slim({}), A.slim([]), A.slim({resources: ['stream'], name: ' N ', behaviorHints: {configurable: true}, logo: 'javascript:1'}).name, A.slim({resources: ['stream'], logo: 'http://x'}).logo], [null, null, 'N', ''], 'a manifest');
eq([A.keepMs({streams: [1]}), A.keepMs({streams: []}), A.keepMs({streams: [1], cacheMaxAge: 9e9}), A.keepMs({streams: [1], cacheMaxAge: 0})], [120000, 30000, 1800000, 0], 'how long an answer is kept');
{
  let h = null; for (let i = 0; i < 3; i++) h = A.noteHealth(h, false, 0, 'timeout', 1000);
  ok(A.restLeft(h, 1000) === 120000 && A.restLeft(h, 121000) === 0 && A.restLeft(A.noteHealth(h, true, 500, '', 2000), 2000) === 0, 'three failures in a row: a rest of two minutes, one answer ends it');
  for (let i = 0; i < 30; i++) h = A.noteHealth(h, false, 0, 'x', 1000);
  ok(A.restLeft(h, 1000) === 900000, 'a rest is never longer than a quarter of an hour');
}
eq([A.moved(['a', 'b', 'c'], 'c', -1), A.moved(['a', 'b'], 'a', -1)], [['a', 'c', 'b'], ['a', 'b']], 'order');

function need(name) { for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } } try { return require(name); } catch (e) { return null; } }
async function browser() {
  const pw = need('playwright-core') || need('playwright');
  if (!pw || !process.env.CHROME_BIN) { console.log('t_addons: browser part SKIPPED (set CHROME_BIN / PW_DIR)'); return; }
  const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'};
  const mock = (await import(path.join(ROOT, 'src', 'qa', 'v10', 'mock_tmdb.mjs'))).default;
  const srv = http.createServer((q, r) => { const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'))); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port + '/', b = await pw.chromium.launch({executablePath: process.env.CHROME_BIN, headless: true});
  const cors = {'access-control-allow-origin': '*'}, asked = {}, errs = [];
  let busy = 1;
  const J = (r, body, st) => r.fulfill({status: st || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body)});
  try {
    const cx = await b.newContext({serviceWorkers: 'block', viewport: {width: 390, height: 844}, deviceScaleFactor: process.env.SHOTS_DIR ? 2 : 1});
    await cx.addInitScript(() => { if (!localStorage.getItem('bn_cfg')) localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he'})); localStorage.setItem('bn_fit_offer', '1'); });
    await mock(cx, {raster: true});
    await cx.route(/\.tst\.io/, async (r) => {
      const u = new URL(r.request().url()), host = u.hostname.split('.')[0]; asked[u.href] = (asked[u.href] || 0) + 1;
      if (host === 'dead') return r.abort();
      if (host === 'list') return J(r, {name: 'Plugins', scrapers: [{id: 'p', name: 'P', filename: 'p.js'}]});
      if (/manifest/.test(u.pathname)) return J(r, {id: host, name: host === 'one' ? 'Alpha' : 'Beta', version: '2.1', description: 'About it', resources: ['stream', 'subtitles'], types: ['movie', 'series'], idPrefixes: ['tt'], behaviorHints: {configurable: host === 'one'}});
      if (host === 'two' && busy-- > 0) return J(r, {}, 503);
      await new Promise((x) => setTimeout(x, 60));
      return J(r, {streams: [{name: 'N', title: 'Film 1080p ' + host, url: 'https://cdn.io/' + host + '.mp4'}]});
    });
    const p = await cx.newPage(); p.on('pageerror', (e) => { if (!/serviceWorker/.test(String(e))) errs.push(String(e)); });
    await p.goto(base + '#/addons'); await p.waitForSelector('.ad_page .ad_f', {timeout: 20000});
    const box = p.locator('.ad_page .panel').nth(0), give = async (s) => { await box.locator('.ad_f input').fill(s); await box.locator('.ad_f button').click(); await p.waitForFunction(() => { const b = document.querySelector('.ad_page .ad_f button'); return !b.disabled || document.querySelector('[role=alertdialog]'); }); };
    await give('stremio://one.tst.io/key123/manifest.json'); await give('https://two.tst.io/manifest.json');
    ok((await box.locator('.ad_it b').allTextContents()).join() === 'Alpha,Beta', 'added by address, shown by their own names');
    ok(!(await box.innerText()).includes('key123'), 'an address that carries a key is not shown in full');
    await give('https://one.tst.io/key123/configure'); ok(/כבר ברשימה/.test(await box.innerText()), 'the same one is not added twice');
    await give('https://dead.tst.io/manifest.json'); ok(await box.locator('.ad_it').count() === 2 && /לא ענתה/.test(await box.innerText()), 'one that does not answer is not added');
    if (process.env.SHOTS_DIR) await p.screenshot({path: path.join(process.env.SHOTS_DIR, 'addons.png'), fullPage: true});
    const q = {type: 'movie', id: 603, title: 'Film', year: '1999', imdb: 'tt0133093'};
    const find = () => p.evaluate(async (q) => { const S = await TN.provider('sources'), o = await S.find(q); return {g: (o.groups.addons || []).map((r) => [r.from, r.url]), sk: (o.skipped || []).filter((x) => x.group === 'addons').map((x) => x.why || x.text)}; }, q);
    const streamsAsked = (h) => Object.keys(asked).filter((u) => u.includes('//' + h + '.') && /stream/.test(u)).reduce((a, u) => a + asked[u], 0);
    const [f1] = await Promise.all([find(), find()]);
    eq(f1.g.map((x) => x[0]).sort(), ['Alpha', 'Beta'], 'links of both, each with its add-on\'s name');
    ok(streamsAsked('one') === 1 && streamsAsked('two') === 2, 'two searches at once ask each add-on once; a busy one (503) is asked again ' + streamsAsked('one') + ' ' + streamsAsked('two'));
    await find(); ok(streamsAsked('one') === 1, 'the answer is kept for the next search');
    // a dead add-on slows only the first searches
    await p.evaluate(() => { TN.put('sources_addons', TN.get('sources_addons', []).concat('https://dead.tst.io')); });
    for (let i = 0; i < 4; i++) await find();
    const was = streamsAsked('dead'), f2 = await find();
    ok(was === 3 && streamsAsked('dead') === 3 && f2.g.length === 2, 'after three failures it rests and nobody waits for it ' + was + ' ' + JSON.stringify(f2.sk));
    // off, order, remove
    await p.evaluate(() => TNAddons.setOn('https://two.tst.io', false));
    eq((await find()).g.map((x) => x[0]), ['Alpha'], 'switched off: not asked');
    await p.evaluate(() => { TNAddons.setOn('https://two.tst.io', true); const l = TN.get('mysrc', []) || []; TN.put('mysrc', l.concat({id: 'x1', type: 'stremio', url: 'https://two.tst.io/manifest.json', on: true, name: 'B'})); });
    await p.evaluate(() => TNAddons.remove('https://two.tst.io'));
    eq(await p.evaluate(() => TNAddons.all()), ['https://one.tst.io/key123', 'https://dead.tst.io'], 'removed for good, also from My sources');
    // the apps: an add-on without CORS is read by the app
    const nat = await p.evaluate(async () => { window.TeleNovaNative = {platform: 'ios', xfetch: async (o) => ({status: 200, url: o.url, headers: {'content-type': 'application/json'}, body: btoa(JSON.stringify({streams: [{url: 'https://cdn.io/z.mp4'}]}))})}; const j = await TNAddons.streams('https://dead.tst.io', 'movie', 'tt1', {fresh: true}); delete window.TeleNovaNative; return j.streams.length; });
    ok(nat === 1, 'in the apps an add-on the browser may not read still answers');
    // a list of Nuvio plugins given in the Stremio box
    await box.locator('.ad_f input').fill('https://list.tst.io/manifest.json'); await box.locator('.ad_f button').click();
    await p.waitForSelector('[role=alertdialog]'); await p.locator('[role=alertdialog] button').last().click();
    await p.waitForFunction(() => window.TNNuvio.repos().length === 1 && document.querySelectorAll('.ad_page .panel')[1].querySelectorAll('.ad_it').length === 1, null, {timeout: 6000});
    ok(await p.evaluate(() => TNAddons.all().length) === 2, 'a Nuvio list given in the Stremio box goes to the Nuvio list');
    ok(!errs.length, 'no page errors ' + errs.slice(0, 2).join(' | '));
  } finally { await b.close(); srv.close(); }
}
browser().catch((e) => { bad++; console.log('FAIL', e && e.stack || e); }).then(done);
