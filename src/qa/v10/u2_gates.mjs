// V10 step U2: gates G-c (layout shift), G-d (long tasks during a focus walk), G-e (DOM nodes / lazy images) and
// G-f (remote only) of PLAN section 7a, run on Home with the flag ui_v10 off (9.4.9) and on (V10), mock TMDb data.
//
//   node src/qa/v10/u2_gates.mjs --pw %TEMP%\bn-v10-pw [--cpu 6] [--runs 3] [--json out.json]
//
// Serves web/ itself (python http.server on a free port, 127.0.0.1), uses the Playwright build in --pw and the mock
// TMDb of mock_tmdb.mjs (every other non-local host is aborted). Home is measured on its SECOND load: the first load
// seeds six started items (the resume deck), the second is the one a viewer sees. Read-only: writes nothing in the repo.
//   G-c  CLS = sum of layout-shift values without recent input, load -> settled, CPU x6, TV 1920x1080 and desktop 1366
//   G-d  long tasks (> 100 ms) that START during a 10-press arrow walk on Home, CPU x6, TV shell
//   G-e  DOM nodes on Home after it settled; images without loading=lazy below the first screen
//   G-f  TV shell, keys only: first focus is not a text field; each of the 6 menu entries is reached from Home with
//        arrows, opened with Enter, has a focus inside the page, and Back (Escape) returns; every More tile is reached
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const PW = arg('pw', process.env.BN_PW || '');
const {chromium} = createRequire(path.join(PW, 'package.json'))('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(HERE, '..', '..', '..', 'web');
const CPU = Number(arg('cpu', 6)), RUNS = Number(arg('runs', 3));
const mock = (await import(pathToFileURL(path.join(HERE, 'mock_tmdb.mjs')).href)).default;
const TV_UA = 'Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2 Build/RTT2.211109.001) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Android TV';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

const SEED = () => {
  const S = TN.store, now = Date.now(), R = {};
  [['movie:1003', 'Echo Valley', 2400, 6900], ['tv:1005:2:4', 'A Long Way Home', 1500, 3100], ['movie:1009', 'Salt and Iron', 900, 5400],
   ['tv:1011:1:7', 'City of Sparrows', 300, 2700], ['movie:1013', 'The Cartographer', 4000, 7200], ['movie:1015', 'Lighthouse Keepers', 700, 6000]]
    .reverse().forEach((x, i) => { S.addHistory({key: x[0], label: x[1]}); R[x[0]] = {t: x[2], d: x[3], at: now + 60000 + i * 1000}; });
  localStorage.setItem('bn_player_resume', JSON.stringify(R));
  S.putData(S.current(), S.data(S.current()));
};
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
    localStorage.setItem('bn_ui_v10', f ? '1' : '0');
  }, flag);
  await ctx.addInitScript(OBS);
  await mock(ctx, {});
  return ctx;
}
async function homeOnce(browser, base, flag, tv) {
  const ctx = await context(browser, flag, tv), page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message || e).slice(0, 160)));
  await page.goto(base + '#/', {waitUntil: 'load'});
  await page.waitForTimeout(1200);
  await page.evaluate(SEED);
  const cdp = await ctx.newCDPSession(page);
  if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: CPU});
  await page.reload({waitUntil: 'load'});
  await page.waitForTimeout(2500 * Math.min(CPU, 3));
  const m = await page.evaluate(() => {
    const v = document.getElementById('view'), vh = innerHeight;
    const imgs = Array.from(v.querySelectorAll('img'));
    return {cls: Math.round(window.__cls * 10000) / 10000, nodes: document.getElementsByTagName('*').length, viewNodes: v.getElementsByTagName('*').length,
      ui: document.documentElement.getAttribute('data-ui') || '', deck: !!v.querySelector('.vdeck, [data-key^="h:"]'),
      imgs: imgs.length, eagerBelow: imgs.filter((i) => i.loading !== 'lazy' && i.getBoundingClientRect().top > vh).length,
      longRows: Array.from(v.querySelectorAll('.row')).filter((r) => r.children.length > 40).length};
  });
  let walk = null;
  if (tv) {                                         // G-d: 10 arrow presses on Home, 300 ms apart, CPU still slowed
    const t0 = await page.evaluate(() => performance.now());
    const seq = String(arg('keys', 'D,D,L,L,D,L,D,R,U,U')).split(',').map((k) => ({D: 'ArrowDown', U: 'ArrowUp', L: 'ArrowLeft', R: 'ArrowRight'})[k]);
    const foci = [];
    for (const k of seq) {
      const at = await page.evaluate(() => performance.now());
      await page.keyboard.press(k); await page.waitForTimeout(300);
      foci.push(await page.evaluate((a0) => { const a = document.activeElement; return [Math.round(a0), a && a !== document.body ? (a.getAttribute('data-key') || a.getAttribute('href') || a.className || a.tagName) : 'body']; }, at));
    }
    await page.waitForTimeout(600);
    const lt = await page.evaluate((s) => window.__lt.filter((x) => x[0] >= s), t0);
    walk = {over100: lt.filter((x) => x[1] > 100).length, longest: Math.round(lt.reduce((a, x) => Math.max(a, x[1]), 0)), moved: new Set(foci.map((f) => f[1])).size, body: foci.filter((f) => f[1] === 'body').length,
      trace: process.argv.includes('--trace') ? {foci, lt: lt.map((x) => [Math.round(x[0]), Math.round(x[1])])} : undefined};
  }
  await ctx.close();
  return Object.assign(m, {walk, errors: errs.length});
}

// the controls reachable with the four arrows from the focused one (focus() only puts the walker back on a state it
// already reached with keys; the moves themselves are key presses)
async function reachable(page) {
  await page.evaluate(() => {
    let n = 0;
    for (const x of document.querySelectorAll('#view a[href], #view button, #view input, #view select, #view [tabindex], #rail a[href], #rail button')) {
      if (x.offsetParent && !x.disabled && x.tabIndex >= 0) x.setAttribute('data-gid', String(n++));
    }
  });
  const cur = () => page.evaluate(() => { const a = document.activeElement; return a && a.getAttribute('data-gid') || ''; });
  const start = await cur(), seen = new Set([start]), q = [start], hash = await page.evaluate(() => location.hash);
  let states = 0;
  while (q.length && states < 120) {
    const g = q.shift(); states++;
    for (const k of ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']) {
      const moved = await page.evaluate(([id, h0]) => { const away = location.hash !== h0; if (away) location.hash = h0; return away; }, [g, hash]);
      if (moved) await page.waitForTimeout(900);              // an arrow opened a page: back to the page under test
      await page.evaluate((id) => { const x = document.querySelector('[data-gid="' + id + '"]'); if (x) x.focus(); }, g);
      await page.keyboard.press(k); await page.waitForTimeout(40);
      const h = await cur();
      if (h && !seen.has(h)) { seen.add(h); q.push(h); }
    }
  }
  return page.evaluate((ids) => ({
    tiles: Array.from(document.querySelectorAll('#view .tile[data-gid]')).map((x) => x.getAttribute('href') || x.textContent.trim().slice(0, 30)),
    got: ids.map((id) => { const x = document.querySelector('#view .tile[data-gid="' + id + '"]'); return x ? (x.getAttribute('href') || x.textContent.trim().slice(0, 30)) : ''; }).filter(Boolean),
    states: ids.length}), Array.from(seen)).then((r) => Object.assign(r, {hash}));
}

// G-f: keys only, TV shell, no CPU slow-down (it measures reachability, not speed)
async function remote(browser, base, flag) {
  const ctx = await context(browser, flag, true), page = await ctx.newPage();
  await page.goto(base + '#/', {waitUntil: 'load'});
  await page.waitForTimeout(1200);
  await page.evaluate(SEED);
  await page.reload({waitUntil: 'load'});
  await page.waitForTimeout(2500);
  const act = () => page.evaluate(() => { const a = document.activeElement; return {tag: a ? a.tagName : '', type: a && a.type || '', href: a && a.getAttribute('href') || '', inRail: !!(a && a.closest('#rail')), inView: !!(a && a.closest('#view')), body: !a || a === document.body, key: a && (a.getAttribute('data-key') || a.getAttribute('data-k')) || ''}; });
  const first = await act();
  const out = {firstFocus: first, firstIsText: /^(INPUT|TEXTAREA)$/.test(first.tag), entries: [], traps: 0, unreachable: []};
  const items = await page.evaluate(() => Array.from(document.querySelectorAll('#rail a[href^="#/"]')).filter((a) => a.offsetParent).map((a) => a.getAttribute('href')));
  out.menu = items;
  for (const href of items) {
    await page.evaluate(() => { location.hash = '#/'; });
    await page.waitForTimeout(1500);
    let a = await act(), n = 0;
    // to the rail: the side the rail is on depends on the direction (RTL: right)
    for (const k of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft']) {
      if (a.inRail) break; await page.keyboard.press(k); await page.waitForTimeout(150); a = await act();
    }
    for (let dir = 0; dir < 2 && a.href !== href; dir++) {
      for (n = 0; n < 8 && a.href !== href; n++) { await page.keyboard.press(dir ? 'ArrowUp' : 'ArrowDown'); await page.waitForTimeout(120); a = await act(); }
    }
    const e = {href, reached: a.href === href};
    if (e.reached) {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1600);
      e.hash = await page.evaluate(() => location.hash);
      e.opened = e.hash === href || (href === '#/' && (e.hash === '' || e.hash === '#/'));
      let f = await act();
      if (f.inRail || f.body) { await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(200); f = await act(); }   // RTL: into the page
      if (f.inRail || f.body) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(200); f = await act(); }
      e.focusInPage = f.inView;
      const seen = new Set([f.href + f.key]);
      for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowDown'); await page.waitForTimeout(200); const g = await act(); seen.add(g.href + g.key + g.tag); }
      e.moves = seen.size;
      if (href === '#/menu') {                      // every More tile: breadth-first search over arrow presses from the first focus
        const r = await reachable(page);
        e.tiles = r.tiles.length; e.tilesReached = r.tiles.filter((x) => r.got.includes(x)).length; e.states = r.states;
        out.unreachable.push(...r.tiles.filter((x) => !r.got.includes(x)));
        await page.evaluate((h) => { if (location.hash !== h) location.hash = h; }, href);
        await page.waitForTimeout(800);
      }
      if (href !== '#/') {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(1200);
        e.back = await page.evaluate(() => location.hash);
        e.backToRail = (await act()).inRail;                 // 9.4.9 rule: Back on a menu page first goes to the menu
        e.backOk = e.back !== href || e.backToRail;
      } else e.backOk = true;
      if (!e.opened || !e.focusInPage || !e.backOk || e.moves < 2) out.traps++;
    } else out.unreachable.push('menu ' + href);
    out.entries.push(e);
  }
  await ctx.close();
  return out;
}

const port = await freePort();
const srv = spawn('python', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', WEB], {stdio: 'ignore'});
await sleep(1200);
const base = 'http://127.0.0.1:' + port + '/';
const res = {when: new Date().toISOString(), cpu: CPU, runs: RUNS};
try {
  const browser = await chromium.launch();
  res.browser = browser.version();
  // off and on alternate run by run, so a load change on the machine hits both sides alike
  for (const tv of process.argv.includes('--walk-only') ? [true] : [true, false]) {
    const rs = [[], []];
    for (let i = 0; i < RUNS; i++) for (const flag of [0, 1]) rs[flag].push(await homeOnce(browser, base, flag, tv));
    for (const flag of [0, 1]) {
      const r1 = rs[flag];
      res[(flag ? 'v10' : 'old') + (tv ? '_tv' : '_1366')] = {cls: med(r1.map((r) => r.cls)), clsMax: Math.max(...r1.map((r) => r.cls)), nodes: med(r1.map((r) => r.nodes)), viewNodes: med(r1.map((r) => r.viewNodes)),
        eagerBelow: med(r1.map((r) => r.eagerBelow)), longRows: Math.max(...r1.map((r) => r.longRows)), deck: r1.every((r) => r.deck), ui: r1[0].ui, errors: r1.reduce((a, r) => a + r.errors, 0),
        walk: tv ? {over100: med(r1.map((r) => r.walk.over100)), over100runs: r1.map((r) => r.walk.over100), longest: med(r1.map((r) => r.walk.longest)), moved: med(r1.map((r) => r.walk.moved)), body: Math.max(...r1.map((r) => r.walk.body)),
          trace: r1.map((r) => r.walk.trace).filter(Boolean)} : null};
    }
  }
  if (!process.argv.includes('--walk-only')) for (const flag of [0, 1]) res[(flag ? 'v10' : 'old') + '_remote'] = await remote(browser, base, flag);
  await browser.close();
} finally { srv.kill(); }
const j = arg('json', '');
if (j) fs.writeFileSync(j, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
