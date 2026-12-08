// V10 review fixes: the real app with ui_v10 on, mock TMDb and one invented add-on of 12 links (3 Hebrew, places 10-12).
//   node src/qa/v10/review_gates.mjs --pw %TEMP%\bn-v10-pw [--shots dir]
// 1 a tall link list at 3840x2160 (and 2560x1080) desktop stays inside the window   2 the filter chips count and find
// links behind "show more"   3 at 360 px every chip is on the screen   4 More on a TV starts on a tile; no cut tile name
// 5 a press that ends without a player leaves no "finding the link" label. Nothing leaves this PC.
import {createRequire} from 'node:module';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const {chromium} = createRequire(path.join(arg('pw', process.env.BN_PW || ''), 'package.json'))('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url)), WEB = path.join(HERE, '..', '..', '..', 'web'), SHOTS = arg('shots', '');
const mock = (await import(pathToFileURL(path.join(HERE, 'mock_links.mjs')).href)).default;
const TV_UA = 'Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2 Build/RTT2.211109.001) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Android TV';
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/json'};
const srv = http.createServer((q, s) => {
  const f = path.join(WEB, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  fs.readFile(f, (e, b) => { s.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); s.end(e ? '' : b); });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + srv.address().port + '/';
let n = 0, bad = 0;
const ok = (c, m, x) => { n++; if (!c) { bad++; console.log('FAIL ' + m, x === undefined ? '' : JSON.stringify(x)); } };
const streams = Array.from({length: 12}, (_, i) => ({name: 'Bench 1080p', title: 'The.Matrix.1999.1080p.WEB-DL.x264-G' + i + (i > 8 ? '.HebDub' : '') + '.mp4\n\u{1F4BE} ' + (3 + i / 10).toFixed(1) + ' GB', url: 'https://bench-addon.test/v/The.Matrix.1999.1080p.G' + i + '.mp4'}));
const browser = await chromium.launch({channel: arg('channel', 'msedge')}).catch(() => chromium.launch());
async function open(w, h, lang, tv, hash) {
  const ctx = await browser.newContext({viewport: {width: w, height: h}, userAgent: tv ? TV_UA : undefined, serviceWorkers: 'block', colorScheme: 'dark'});
  await ctx.addInitScript((l) => {
    localStorage.setItem('bn_cfg', JSON.stringify({lang: l, tmdb: 'mock-test-key'}));
    localStorage.setItem('bn_sources_addons', JSON.stringify(['https://bench-addon.test/addon']));
    localStorage.setItem('bn_ui_v10', '1');
    localStorage.setItem('bn_rd_token', JSON.stringify('TESTGATE'.repeat(4)));
  }, lang);
  await mock(ctx, {});
  await ctx.route('https://api.real-debrid.com/**', (rt) => rt.fulfill({status: 403, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}, contentType: 'application/json', body: '{"error":"infringing_file","error_code":35}'}));
  await ctx.route(/bench-addon\.test\/addon\/stream\//, (rt) => rt.fulfill({status: 200, headers: {'access-control-allow-origin': '*'}, contentType: 'application/json', body: JSON.stringify({streams})}));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => ok(false, w + ' page error', String(e.message).slice(0, 160)));
  await page.goto(base + hash, {waitUntil: 'load'});
  return {ctx, page};
}
const log = (m) => console.log(Math.round(performance.now() / 1000) + ' s ' + m);
const shot = async (p, f) => { if (SHOTS) { fs.mkdirSync(SHOTS, {recursive: true}); await p.screenshot({path: path.join(SHOTS, f + '.png')}); } };
const nums = (p) => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.vlchips .chip')].map((b) => [b.getAttribute('data-k').slice(3), Number(b.querySelector('bdi').textContent)])));
const rows = (p) => p.evaluate(() => [...document.querySelectorAll('#src_list .src_row')].filter((x) => x.offsetHeight > 0).length);
async function list(page) {
  log('list');
  await page.waitForSelector('#acts button', {timeout: 30000});
  await page.evaluate(() => (document.querySelector('#acts [data-autofocus]') || document.querySelector('#acts button')).click());
  await page.waitForSelector('#src_list .src_row', {timeout: 30000});
  await page.waitForTimeout(2500);
}
try {
  for (const [w, h] of [[3840, 2160], [2560, 1080], [1366, 768]]) {
    const {ctx, page} = await open(w, h, 'he', false, '#/title/movie/603');
    await list(page);
    const a = await nums(page);
    ok(a.all >= 12 && a.heb === 3, w + ': the chips count the links behind "show more"', a);
    await page.click('[data-k="vf:heb"]'); await page.waitForTimeout(400);
    ok(await rows(page) === 3 && await page.evaluate(() => document.querySelector('.vlnone').hidden), w + ': Hebrew shows its 3 links', await rows(page));
    await page.click('[data-k="vf:all"]'); await page.waitForTimeout(400);
    ok(await rows(page) === 3, w + ': All is the cut list again', await rows(page));
    await page.evaluate(() => document.querySelector('#src_list .morebtn:not([hidden])').click()); await page.waitForTimeout(500);
    const r = await page.evaluate(() => { const b = document.querySelector('.sheet').getBoundingClientRect(); return {top: b.top, bottom: b.bottom, zoom: document.documentElement.style.zoom}; });
    const z = Number(r.zoom) || 1, H = [h, h / z].sort((x, y) => Math.abs(x - r.bottom) - Math.abs(y - r.bottom))[0];
    ok(await rows(page) === 12 && r.top >= -1 && r.bottom <= H + 1 && r.bottom <= h + 1, w + ': a tall list stays inside the window', r);
    await shot(page, 'list_' + w);
    // a press that ends without a player: the label goes
    const left = await page.evaluate(async () => {
      const S = await TN.provider('sources'), row = document.querySelector('#src_list .src_row');
      await TN.loadScript('rdv.js');
      row.focus();
      let end = false, seen = false, said = '';
      new MutationObserver(() => { if (row.hasAttribute('data-vstage')) seen = true; }).observe(row, {attributes: true});
      setTimeout(() => { said = [...document.querySelectorAll('.sheet')].map((x) => x.innerText.slice(0, 120)).join(' | '); }, 3000);
      await Promise.race([new Promise((r) => setTimeout(r, 12000)), S.play({el: row, hash: 'f'.repeat(40), status: 'rd', rd: true, group: 'rd', label: 'x', probe: {ok: true}}, {type: 'movie', id: 603, title: 'The Matrix', year: 1999}, {rows: []}).catch(() => null).then(() => { end = true; })]);
      return [!!document.querySelector('.pl-root'), document.querySelectorAll('[data-vstage]').length, end, seen, said];
    });
    ok(!left[0] && left[1] === 0 && left[2] && left[3], w + ': no label is left after a press without a player', left);
    await ctx.close();
  }
  for (const lang of ['he', 'en', 'ru']) {
    const {ctx, page} = await open(360, 800, lang, false, '#/title/movie/603');
    await list(page);
    const out = await page.evaluate(() => [...document.querySelectorAll('.vlchips .chip')].filter((b) => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 1; }).length);
    ok(out === 0, '360 ' + lang + ': every filter chip is on the screen', out);
    await shot(page, 'chips_360_' + lang);
    await ctx.close();
    const m = await open(360, 800, lang, false, '#/menu');
    await m.page.waitForSelector('.vmore .tile'); await m.page.waitForTimeout(500);
    const cut = await m.page.evaluate(() => [...document.querySelectorAll('.vmore .tile b')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent));
    ok(!cut.length, '360 ' + lang + ': no tile name of More is cut', cut);
    ok(await m.page.evaluate(() => !!document.querySelector('.vmore a[href="#/mysources"]')), lang + ': My sources is a tile of More');
    await shot(m.page, 'more_360_' + lang);
    await m.ctx.close();
  }
  const t = await open(1920, 1080, 'he', true, '#/');
  await t.page.waitForTimeout(1500);
  await t.page.evaluate(() => { location.hash = '#/menu'; });
  await t.page.waitForSelector('.vmore .tile'); await t.page.waitForTimeout(1000);
  const f = await t.page.evaluate(() => { const a = document.activeElement; return a && (a.getAttribute('data-key') || a.className); });
  ok(f === 'm:radio', 'TV: More starts on its first tile, not on the zoom button', f);
  await t.ctx.close();
} finally { await browser.close(); srv.close(); }
console.log(bad ? 'REVIEW GATES FAILED (' + bad + ' of ' + n + ')' : 'REVIEW GATES OK (' + n + ' checks)');
process.exit(bad ? 1 : 0);
