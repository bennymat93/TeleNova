// V10 step U3: gates of PLAN section 7a on the title page and the link list ("ladder"), flag ui_v10 off (9.4.9) and on
// (V10), mock TMDb + the bench Stremio add-on (mock_links.mjs: 3 rows, nothing leaves this PC).
//
//   node src/qa/v10/u3_gates.mjs --pw %TEMP%\bn-v10-pw [--cpu 6] [--runs 3] [--json out.json] [--only title,ladder,remote]
//
// Serves web/ itself (Node, a free port, 127.0.0.1). Read-only: writes nothing in the repo.
//   G-c    CLS on the title page, load -> settled, CPU x6, TV 1920x1080 and desktop 1366 (+ DOM nodes, images asked for)
//   G-d    long tasks (> 100 ms) that START during a 10-press arrow walk on the title page and in the ladder, CPU x6, TV
//   I7     press feedback: Enter on the torrent row, which must be resolved through Real-Debrid first (a test value as
//          the token, api.real-debrid.com answers 503 after 1.5 s here) -> the stage label painted, CPU x6, TV (flag on)
//   G-f    TV shell, keys only: first focus on the title page / the search page / services / catalogue is not a text
//          field; Play reached and opened with Enter; every chip and row of the ladder reached with arrows (breadth-
//          first search over key presses); Back closes the ladder and the focus returns to Play
import {createRequire} from 'node:module';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const PW = arg('pw', process.env.BN_PW || '');
const {chromium} = createRequire(path.join(PW, 'package.json'))('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(HERE, '..', '..', '..', 'web');
const CPU = Number(arg('cpu', 6)), RUNS = Number(arg('runs', 3)), ONLY = String(arg('only', 'title,ladder,remote')).split(',');
const mock = (await import(pathToFileURL(path.join(HERE, 'mock_links.mjs')).href)).default;
const TV_UA = 'Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2 Build/RTT2.211109.001) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Android TV';
const TITLE = '#/title/movie/603';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const KEY = {D: 'ArrowDown', U: 'ArrowUp', L: 'ArrowLeft', R: 'ArrowRight'};

const OBS = () => {
  window.__cls = 0; window.__lt = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({type: 'layout-shift', buffered: true}); } catch (e) {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([e.startTime, e.duration]); }).observe({type: 'longtask', buffered: true}); } catch (e) {}
};
async function context(browser, flag, tv) {
  const ctx = await browser.newContext({viewport: tv ? {width: 1920, height: 1080} : {width: 1366, height: 768}, userAgent: tv ? TV_UA : undefined,
    locale: 'he-IL', timezoneId: 'Asia/Jerusalem', colorScheme: 'dark', serviceWorkers: 'block'});
  await ctx.addInitScript((f) => {
    if (localStorage.getItem('__g')) return;
    localStorage.setItem('__g', '1');
    localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: 'mock-test-key'}));
    localStorage.setItem('bn_sources_addons', JSON.stringify(['https://bench-addon.test/addon']));
    localStorage.setItem('bn_rd_token', JSON.stringify('TEST-GATE'));
    localStorage.setItem('bn_ui_v10', f ? '1' : '0');
  }, flag);
  await ctx.addInitScript(OBS);
  await mock(ctx, {});
  await ctx.route('https://api.real-debrid.com/**', async (rt) => { await sleep(1500); await rt.fulfill({status: 503, headers: {'access-control-allow-origin': '*'}, contentType: 'application/json', body: '{"error":"test","error_code":-1}'}).catch(() => {}); });
  return ctx;
}
const act = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return {tag: a ? a.tagName : '', type: a && a.type || '', body: !a || a === document.body, k: a && (a.getAttribute('data-k') || a.getAttribute('data-key') || a.getAttribute('href') || a.className) || '',
          inSheet: !!(a && a.closest('#sheet')), row: !!(a && a.classList.contains('src_row')), autofocus: !!(a && a.hasAttribute('data-autofocus'))};
});
async function walk(page, seq) {
  const t0 = await page.evaluate(() => performance.now()), foci = [];
  for (const k of seq.split(',')) { await page.keyboard.press(KEY[k]); await page.waitForTimeout(300); foci.push((await act(page)).k); }
  await page.waitForTimeout(600);
  const lt = await page.evaluate((s) => window.__lt.filter((x) => x[0] >= s), t0);
  return {over100: lt.filter((x) => x[1] > 100).length, trace: lt.map((x) => [Math.round(x[0] - t0), Math.round(x[1])]), foci, longest: Math.round(lt.reduce((a, x) => Math.max(a, x[1]), 0)), moved: new Set(foci).size};
}

// one cold title page (+ the ladder on the TV): G-c, G-e numbers, G-d walks, the press feedback
async function titleOnce(browser, base, flag, tv) {
  const ctx = await context(browser, flag, tv), page = await ctx.newPage();
  const errs = [], imgs = new Set();
  page.on('pageerror', (e) => errs.push(String(e.message || e).slice(0, 160)));
  page.on('request', (q) => { if (q.resourceType() === 'image') imgs.add(q.url()); });
  const cdp = await ctx.newCDPSession(page);
  if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: CPU});
  await page.goto(base + TITLE, {waitUntil: 'load'});
  await page.waitForSelector('#acts button', {timeout: 60000});
  await page.waitForTimeout(2500 * Math.min(CPU, 3));
  const m = await page.evaluate(() => ({cls: Math.round(window.__cls * 10000) / 10000, nodes: document.getElementsByTagName('*').length, ui: document.documentElement.getAttribute('data-ui') || ''}));
  m.images = imgs.size;
  if (tv && ONLY.includes('title')) m.titleWalk = await walk(page, 'D,D,D,U,U,D,L,R,D,U');
  if (tv && ONLY.includes('ladder')) {
    await page.evaluate(() => { const b = document.querySelector('#acts [data-autofocus]') || document.querySelector('#acts button'); b.focus(); });
    const t1 = await page.evaluate(() => performance.now());
    await page.keyboard.press('Enter');
    await page.waitForSelector('#src_list .src_row', {timeout: 60000});
    m.sheetMs = Math.round(await page.evaluate((s) => performance.now() - s, t1));
    await page.waitForTimeout(3000 * Math.min(CPU, 3));
    await page.evaluate(() => { const r = document.querySelector('#src_list .src_row'); if (r) r.focus(); });
    m.ladderWalk = await walk(page, 'D,D,U,U,D,U,U,D,D,U');
    m.rows = await page.evaluate(() => document.querySelectorAll('#src_list .src_row').length);
    if (flag) {                                      // I7: Enter on the second row -> its stage label painted
      const pr = page.evaluate(() => new Promise((res) => {
        const rows = Array.from(document.querySelectorAll('#src_list .src_row'));
        const row = rows.find((x) => x._r && x._r.hash && !x._r.url) || rows[0];
        let t0 = 0;
        // from the last key press: an uncached Real-Debrid row asks first ("play anyway?"), then the press is its OK
        document.addEventListener('keydown', () => { t0 = performance.now(); }, true);
        const mo = new MutationObserver(() => {
          if (!row.hasAttribute('data-vstage')) return;
          mo.disconnect();
          const set = performance.now() - t0;
          const hash = !!(row._r && row._r.hash && !row._r.url);
          requestAnimationFrame(() => setTimeout(() => res({set: Math.round(set), painted: Math.round(performance.now() - t0), hash, player: !!document.querySelector('.pl-root')}), 0));
        });
        mo.observe(row, {attributes: true});
        row.focus();
        setTimeout(() => res({set: -1, painted: -1}), 5000);
      })).catch(() => ({set: -1, painted: -1}));
      await page.waitForTimeout(150);
      await page.keyboard.press('Enter');          // the real key; the page measured from its keydown
      await page.waitForTimeout(600);
      if (await page.evaluate(() => { const y = document.querySelector('.dialog .btn.danger'); if (y) y.focus(); return !!y; })) await page.keyboard.press('Enter');
      m.press = await pr;
    }
  }
  await ctx.close();
  return Object.assign(m, {errors: errs.length, errs: errs.slice(0, 3)});
}

// G-f: keys only, TV shell, no CPU slow-down (it measures reachability, not speed)
async function reachIn(page, scope) {
  const ids = await page.evaluate((sc) => {
    let n = 0; const out = [];
    for (const x of document.querySelectorAll(sc + ' a[href], ' + sc + ' button, ' + sc + ' input, ' + sc + ' select, ' + sc + ' summary')) {
      if (x.offsetParent && !x.disabled && x.tabIndex >= 0 && !x.hidden && !x.closest('[hidden]')) { x.setAttribute('data-gid', String(n)); out.push({id: String(n), k: x.getAttribute('data-k') || x.className || x.tagName}); n++; }
    }
    return out;
  }, scope);
  const cur = () => page.evaluate(() => { const a = document.activeElement; return a && a.getAttribute('data-gid') || ''; });
  const start = await cur(), seen = new Set([start]), q = [start];
  let states = 0;
  while (q.length && states < 80) {
    const g = q.shift(); states++;
    for (const k of ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']) {
      await page.evaluate((id) => { const x = document.querySelector('[data-gid="' + id + '"]'); if (x) x.focus(); }, g);
      await page.keyboard.press(k); await page.waitForTimeout(40);
      const h = await cur();
      if (h && !seen.has(h)) { seen.add(h); q.push(h); }
    }
  }
  const missed = ids.filter((x) => !seen.has(x.id)).map((x) => x.k);
  return {controls: ids.length, reached: ids.length - missed.length, missed, start: !!start};
}
async function remote(browser, base, flag) {
  const ctx = await context(browser, flag, true), page = await ctx.newPage();
  const out = {traps: 0, unreachable: []};
  for (const h of ['#/hub', '#/services', '#/browse']) {
    await page.goto(base + h, {waitUntil: 'load'});
    await page.waitForTimeout(2500);
    const a = await act(page);
    out['first_' + h.slice(2)] = {tag: a.tag, k: a.k, text: /^(INPUT|TEXTAREA)$/.test(a.tag), kbd: await page.evaluate(() => { const k = document.querySelector('.osk_kbd, .osk_k'); return !!(k && k.offsetParent); })};
  }
  await page.goto(base + TITLE, {waitUntil: 'load'});
  await page.waitForSelector('#acts button');
  await page.waitForTimeout(2500);
  let a = await act(page);
  out.titleFirst = {tag: a.tag, k: a.k, autofocus: a.autofocus, text: /^(INPUT|TEXTAREA)$/.test(a.tag)};
  const playKey = a.k;
  await page.keyboard.press('Enter');
  await page.waitForTimeout(6000);
  a = await act(page);
  out.sheetOpened = await page.evaluate(() => !!document.querySelector('#sheet #src_list .src_row'));
  out.focusInSheet = a.inSheet;
  const r = await reachIn(page, '#sheet');
  out.ladder = r;
  out.unreachable.push(...r.missed);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
  a = await act(page);
  out.backClosed = await page.evaluate(() => !document.querySelector('#sheet #src_list'));
  out.focusBack = a.k === playKey;
  if (!out.sheetOpened || !out.focusInSheet || !out.backClosed || !out.focusBack) out.traps++;
  for (const h of ['hub', 'services', 'browse']) if (out['first_' + h].text) out.traps++;
  if (out.titleFirst.text) out.traps++;
  await ctx.close();
  return out;
}

// a Node server: Python's http.server refuses parallel loads now and then (a missing module = a false timeout)
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm'};
const srv = http.createServer((q, r) => {
  const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')));
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const port = srv.address().port;
const base = 'http://127.0.0.1:' + port + '/';
const res = {when: new Date().toISOString(), cpu: CPU, runs: RUNS};
try {
  const browser = await chromium.launch();
  res.browser = browser.version();
  if (ONLY.includes('title') || ONLY.includes('ladder')) {
    for (const tv of [true, false]) {
      const rs = [[], []];
      // off and on alternate run by run, so a load change on the machine hits both sides alike
      for (let i = 0; i < RUNS; i++) for (const flag of [0, 1]) rs[flag].push(await titleOnce(browser, base, flag, tv));
      for (const flag of [0, 1]) {
        const r1 = rs[flag], w = (k, f) => med(r1.map((r) => r[k] && r[k][f]));
        res[(flag ? 'v10' : 'old') + (tv ? '_tv' : '_1366')] = {ui: r1[0].ui, cls: med(r1.map((r) => r.cls)), clsMax: Math.max(...r1.map((r) => r.cls)), nodes: med(r1.map((r) => r.nodes)),
          images: med(r1.map((r) => r.images)), errors: r1.reduce((a, r) => a + r.errors, 0), errs: r1.map((r) => r.errs).flat().slice(0, 3),
          titleWalk: tv ? {over100: w('titleWalk', 'over100'), runs: r1.map((r) => r.titleWalk && r.titleWalk.over100), longest: w('titleWalk', 'longest'), moved: w('titleWalk', 'moved')} : undefined,
          ladderWalk: tv ? {over100: w('ladderWalk', 'over100'), runs: r1.map((r) => r.ladderWalk && r.ladderWalk.over100), longest: w('ladderWalk', 'longest'), moved: w('ladderWalk', 'moved')} : undefined,
          sheetMs: tv ? med(r1.map((r) => r.sheetMs)) : undefined, rows: tv ? med(r1.map((r) => r.rows)) : undefined,
          traces: tv ? r1.map((r) => ({title: r.titleWalk && [r.titleWalk.trace, r.titleWalk.foci], ladder: r.ladderWalk && r.ladderWalk.trace})) : undefined,
          press: tv && flag ? {set: w('press', 'set'), painted: w('press', 'painted'), runs: r1.map((r) => r.press)} : undefined};
      }
    }
  }
  if (ONLY.includes('remote')) for (const flag of [0, 1]) res[(flag ? 'v10' : 'old') + '_remote'] = await remote(browser, base, flag);
  await browser.close();
} finally { srv.close(); }
const j = arg('json', '');
if (j) fs.writeFileSync(j, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
