// V10 release gate: TOUCH. Drives a temp COPY of web/ with real touch events; exit 1 when a check fails.
//
//   node src/qa/v10/gate_touch.mjs [--pw %TEMP%\bn-v10-pw] [--only scan,act,player,safe,webkit] [--json out.json]
//                                  [--shots dir] [--screens home,live] [--quick] [-v]
//
//   scan    every screen x 5 sizes (V10 Hebrew), 3 sizes (V10 English), 2 sizes (old interface): target size (44 px, the
//           area that really answers a tap), covered targets, input font (16 px), page wider than the window
//   act     taps, swipes, long press, sheet dismissal, rotation, keyboard space, focus ring (CDP touch events)
//   player  buttons, double tap, hold, menus, seek bar, rotation, full screen;  safe = notch / home-bar insets
//   webkit  iPhone rules in Playwright's WebKit (tap delay, zoom on focus, long press)
// Nothing leaves this PC (mock TMDb + bench add-on, other hosts aborted), no login, nothing written in the repo.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import mock from './mock_links.mjs';
import media from './mock_media.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? (process.argv[i + 1] || true) : d; };
const PW = String(arg('pw', process.env.BN_PW || path.join(os.tmpdir(), 'bn-v10-pw')));
const {chromium, webkit, devices} = createRequire(path.join(PW, 'package.json'))('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ONLY = String(arg('only', 'scan,act,player,safe,webkit')).split(',');
const QUICK = process.argv.includes('--quick'), SHOTS = arg('shots', ''), SCR = arg('screens', '');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bn-touch-'));
fs.cpSync(path.join(HERE, '..', '..', '..', 'web'), tmp, {recursive: true, filter: (s) => !/[\\/](tests|_samples)$/.test(s)});
const MIME = {html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json', wasm: 'application/wasm'};
const srv = http.createServer((q, r) => {
  let p = path.join(tmp, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!p.startsWith(tmp)) { r.writeHead(403); return r.end(); }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, {'content-type': MIME[path.extname(p).slice(1)] || 'application/octet-stream', 'cache-control': 'no-store'});
  fs.createReadStream(p).pipe(r);
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = 'http://127.0.0.1:' + srv.address().port + '/';
const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

const results = [];
const ok = (group, name, pass, info) => {
  results.push({group, name, pass: !!pass, info: info === undefined ? '' : typeof info === 'string' ? info : JSON.stringify(info)});
  if (process.argv.includes('-v')) console.log(pass ? 'ok  ' : 'FAIL', group, name, results.at(-1).info.slice(0, 300));
};
const HIST = `(()=>{const S=TN.store,now=Date.now(),R={};[['movie:1003','Echo Valley',2400,6900],['tv:1005:2:4','A Long Way Home',1500,3100],['movie:1009','Salt and Iron',900,5400],['tv:1011:1:7','City of Sparrows',300,2700],['movie:1013','The Cartographer',4000,7200]].reverse().forEach((x,i)=>{S.addHistory({key:x[0],label:x[1]});R[x[0]]={t:x[2],d:x[3],at:now+60000+i*1000};});localStorage.setItem('bn_player_resume',JSON.stringify(R));S.putData(S.current(),S.data(S.current()));TN.route();return 1})()`;
const PLAY = (o) => `TN.provider('player').then(p=>p.open(Object.assign({url:location.origin+'/__t.wav',mime:'audio/wav',title:'Sample film with a rather long title',sub:'S01E02',resumeKey:'tv:5:1:2'},${JSON.stringify(o || {})}))).then(()=>1)`;

async function context(browser, o) {
  const ctx = await browser.newContext(Object.assign({viewport: {width: o.w, height: o.h}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA,
    locale: o.lang === 'en' ? 'en-US' : 'he-IL', timezoneId: 'Asia/Jerusalem', colorScheme: 'dark', serviceWorkers: 'block', reducedMotion: 'reduce'}, o.ctx || {}));
  await ctx.addInitScript(([lang, v10]) => {
    if (!/^http/.test(location.protocol) || localStorage.getItem('__g')) return;
    localStorage.setItem('__g', '1');
    localStorage.setItem('bn_cfg', JSON.stringify({lang, tmdb: 'mock-test-key'}));
    localStorage.setItem('bn_sources_addons', JSON.stringify(['https://bench-addon.test/addon']));
    localStorage.setItem('bn_ui_v10', v10 ? '1' : '0');
  }, [o.lang || 'he', o.v10 !== false]);
  if (o.player) await media(ctx); else await mock(ctx, {});
  return ctx;
}
const vis = (page, n) => SHOTS ? (fs.mkdirSync(String(SHOTS), {recursive: true}), page.screenshot({path: path.join(String(SHOTS), n.replace(/ /g, '_') + '.png'), scale: 'css'}).catch(() => {})) : null;
async function open(page, hash, settle) {
  await page.goto('about:blank');
  await page.goto(base + hash, {waitUntil: 'load'});
  await page.waitForFunction(() => window.TN && document.querySelector('#view') && document.querySelector('#view').children.length, null, {timeout: 20000}).catch(() => {});
  await page.waitForTimeout(settle || 1100);
}

// runs in the page: every interactive element of `scope` and its real tap area (probed with elementFromPoint)
function scan(scope) {
  const MIN = 43.4, root = document.querySelector(scope) || document.body, vw = innerWidth, vh = innerHeight;
  const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=switch],[role=option],[role=slider],[tabindex="0"]';
  const cls = (e, n) => String(e.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, n).join('.');
  const name = (e) => {
    const c = cls(e, 3), p = e.parentElement;
    return (p && !e.id ? (p.id ? '#' + p.id : '.' + (cls(p, 1) || p.tagName)) + '>' : '') + e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (c ? '.' + c : '') + (e.type && e.tagName === 'INPUT' ? '[' + e.type + ']' : '');
  };
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || e.closest('[inert],[aria-hidden="true"]') || (e.checkVisibility && !e.checkVisibility())) return false;   // also: inside a closed <details>
    for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.visibility === 'hidden' || s.display === 'none' || (s.opacity === '0' && p !== e)) return false; }
    return true;
  };
  const small = {}, covered = {}, font = {}, hover = {};
  let n = 0;
  const y0 = scrollY;
  for (const e of root.querySelectorAll(SEL)) {
    if (!shown(e) || e.disabled || e.matches('#view,main,.skip,iframe')) continue;
    const cs = getComputedStyle(e);
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && !/^(checkbox|radio|range|button|submit|color|file)$/.test(e.type) && parseFloat(cs.fontSize) < 16) font[name(e)] = cs.fontSize;
    // an invisible control laid over its own visible label (chip + native select, checkbox, file) is that label's tap target, not a hover-only control
    const ovl = e.tagName === 'SELECT' && e.parentElement && e.parentElement.matches('label') && e.offsetWidth >= e.parentElement.offsetWidth * .9 && e.offsetHeight >= e.parentElement.offsetHeight * .9;
    if (cs.opacity === '0' && !/^(checkbox|radio|file)$/.test(e.type || '') && !ovl) { hover[name(e)] = 1; continue; }
    n++;
    const lab = (/^(checkbox|radio|file)$/.test(e.type || '') || ovl) && e.closest('label') || e;
    let r = lab.getBoundingClientRect();
    if (r.top < 70 || r.bottom > vh - 80 || r.left < 0 || r.right > vw) { lab.scrollIntoView({block: 'center', inline: 'center', behavior: 'instant'}); r = lab.getBoundingClientRect(); }
    const cx = Math.max(1, Math.min(vw - 1, r.left + r.width / 2)), cy = r.top + r.height / 2;
    const hit = (x, y) => { const h = document.elementFromPoint(x, y), l = h && h.closest('label'); return !!h && (lab.contains(h) || (!!l && l.control === e)); };
    const inView = cy > 0 && cy < vh;
    // a link inside a sentence is exempt, as in WCAG 2.5.8
    const inline = e.tagName === 'A' && cs.display === 'inline' && e.parentElement && e.parentElement.textContent.trim().length > e.textContent.trim().length + 12;
    if (inView && !inline && !hit(cx, cy) && !hit(r.left + 6, cy) && !hit(r.right - 6, cy)) {
      const h = document.elementFromPoint(cx, cy);
      if (h && !h.contains(lab)) { const k = name(e); (covered[k] = covered[k] || {n: 0, by: name(h)}).n++; }
      continue;
    }
    if (inline || (r.width >= MIN && r.height >= MIN)) continue;
    let h = r.height, w = r.width;
    if (h < MIN && inView) { let u = 0, d = 0; while (u < 24 && hit(cx, r.top - u - 1)) u++; while (d < 24 && hit(cx, r.bottom + d + 1)) d++; h += u + d; }
    if (w < MIN && inView) { let a = 0, b = 0; while (a < 24 && hit(r.left - a - 1, cy)) a++; while (b < 24 && hit(r.right + b + 1, cy)) b++; w += a + b; }
    if (w >= 43 && h >= 43) continue;                // the probe counts whole pixels
    const k = name(e), s = small[k] = small[k] || {n: 0, w: 999, h: 999, t: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24)};
    s.n++; s.w = Math.min(s.w, Math.round(w)); s.h = Math.min(s.h, Math.round(h));
  }
  scrollTo(0, y0);
  return {n, small, covered, font, hover, ox: document.documentElement.scrollWidth - document.documentElement.clientWidth};
}
const SCREENS = [['home', '#/', HIST], ['menu', '#/menu'], ['mine', '#/mine'], ['hub', '#/hub'], ['search', '#/search/matrix'], ['searchhist', '#/searchhist'], ['movies', '#/movies'],
  ['catalog', '#/catalog/m=movie&v=list&path=%2Fmovie%2Fpopular'], ['title', '#/title/movie/603'], ['title-tv', '#/title/tv/1399'], ['browse', '#/browse'], ['live', '#/live'], ['radio', '#/radio'],
  ['youtube', '#/youtube'], ['topics', '#/topics'], ['telegram', '#/telegram'], ['tglogin', '#/tglogin'], ['favs', '#/favs'], ['history', '#/history', HIST], ['users', '#/users'], ['library', '#/library'],
  ['srcedit', '#/srcedit/video'], ['mysources', '#/mysources'], ['aio', '#/aio'], ['find', '#/find'], ['watch', '#/watch'], ['services', '#/services'], ['device', '#/device'], ['faults', '#/faults'],
  ['backup', '#/backup'], ['set-general', '#/settings'], ['set-playback', '#/settings/playback'], ['set-accounts', '#/settings/accounts'], ['set-data', '#/settings/data'], ['set-sources', '#/settings/sources'],
  ['set-app', '#/settings/app'], ['set-sleep', '#/settings/sleep'], ['stats', '#/stats'], ['status', '#/status'], ['help', '#/help'], ['about', '#/about'], ['premium', '#/premium'], ['freesrc', '#/freesrc'], ['drives', '#/drives'],
  ['links', '#/title/movie/603', null, 'links'], ['confirm', '#/searchhist', "(()=>{TN.confirm({title:'Delete',text:'Sure?',ok:'Delete',danger:true});return 1})()", '.dialog'],
  ['popmenu', '#/searchhist', "(()=>{TN.menu(document.querySelector('.top button')||document.body,[{label:'A',icon:'heart',onClick(){}},{label:'B',onClick(){}}]);return 1})()", '.popmenu'],
  ['toast', '#/searchhist', "(()=>{TN.toast('Added',{kind:'ok',ms:60000,action:{label:'Undo',onClick(){}}});return 1})()", '.toast']];
const MAIN = ['home', 'menu', 'hub', 'search', 'movies', 'title', 'title-tv', 'live', 'radio', 'telegram', 'tglogin', 'set-general', 'set-playback', 'links', 'premium', 'freesrc', 'library', 'help'];
async function openLinks(page) {
  await page.waitForSelector('#acts button', {timeout: 15000});
  await page.locator('#acts button').first().tap();
  await page.waitForSelector('#src_list .src_row', {timeout: 20000});
  await page.waitForTimeout(1200);
}
async function runScan(browser) {
  const agg = {small: {}, covered: {}, font: {}, hover: {}, ox: {}};
  const V = [[360, 800], [390, 844], [414, 896], [768, 1024], [1024, 768], [844, 390], [1024, 1366], [1366, 1024]];
  const plan = QUICK ? [[[360, 800], 'he', true]] : [...V.map((v) => [v, 'he', true]), [[390, 844], 'en', true], [[844, 390], 'en', true], [[1024, 768], 'en', true], [[360, 800], 'he', false], [[768, 1024], 'he', false]];
  await Promise.all(Array.from({length: 4}, async () => {
    for (let job; (job = plan.shift());) {
      const [[w, h], lang, v10] = job, id = w + 'x' + h + '-' + lang + (v10 ? '' : '-old');
      const ctx = await context(browser, {w, h, lang, v10}), page = await ctx.newPage(), errs = [], failed = [];
      page.on('pageerror', (e) => errs.push(String(e.message).slice(0, 120)));
      let n = 0, bad = 0;
      for (const [name, hash, js, scope] of SCREENS) {
        if (SCR ? !String(SCR).split(',').includes(name) : (!v10 || lang === 'en') && !MAIN.includes(name)) continue;
        try {
          await open(page, hash);
          if (js) { await page.evaluate(js); await page.waitForTimeout(900); }
          if (scope === 'links') await openLinks(page);
          await vis(page, id + '-' + name);
          const r = await page.evaluate(scan, scope === 'links' ? '#modal' : scope || 'body');
          n += r.n;
          if (!r.n) failed.push(name + ': nothing to tap');
          for (const k of ['small', 'covered', 'font', 'hover']) for (const s of Object.keys(r[k])) {
            bad++;
            const a = agg[k][s] = agg[k][s] || {v: r[k][s], at: []};
            if (k === 'small') { a.v.w = Math.min(a.v.w, r[k][s].w); a.v.h = Math.min(a.v.h, r[k][s].h); }
            a.at.push(id + ':' + name);
          }
          if (r.ox > 1) { bad++; (agg.ox[name] = agg.ox[name] || []).push(id + ' +' + r.ox); }
        } catch (e) { failed.push(name + ': ' + String(e.message).split('\n')[0].slice(0, 120)); }
      }
      ok('scan', id + ' all screens opened, no page error', !failed.length && !errs.length, {targets: n, problems: bad, failed, errs: [...new Set(errs)].slice(0, 4)});
      await ctx.close();
    }
  }));
  const list = (o, f) => Object.entries(o).map(([k, a]) => k + ' ' + f(a) + ' @' + a.at.length + ' ' + a.at.slice(0, 3).join(',')).sort();
  for (const [k, a] of Object.entries(agg.small)) ok('size', k, false, `${a.v.w}x${a.v.h} "${a.v.t}" in ${a.at.length}: ${a.at.slice(0, 4).join(', ')}`);
  if (!Object.keys(agg.small).length) ok('size', 'every target 44x44', true);
  ok('scan', 'no target covered by another layer', !Object.keys(agg.covered).length, list(agg.covered, (a) => 'by ' + a.v.by));
  ok('scan', 'input font >= 16 px (no zoom on focus)', !Object.keys(agg.font).length, list(agg.font, (a) => a.v));
  ok('scan', 'no control visible on hover only', !Object.keys(agg.hover).length, list(agg.hover, () => ''));
  ok('scan', 'page not wider than the window', !Object.keys(agg.ox).length, agg.ox);
}

// ---------------------------------------------------------------- touch helpers (real events through CDP)
async function finger(page) {
  const c = await page.context().newCDPSession(page);
  const ev = (type, pts) => c.send('Input.dispatchTouchEvent', {type, touchPoints: pts});
  return {
    cdp: c,
    async swipe(x0, y0, x1, y1, ms = 180, steps = 10) {
      await ev('touchStart', [{x: x0, y: y0}]);
      for (let i = 1; i <= steps; i++) { await ev('touchMove', [{x: x0 + (x1 - x0) * i / steps, y: y0 + (y1 - y0) * i / steps}]); await page.waitForTimeout(ms / steps); }
      await ev('touchEnd', []); await page.waitForTimeout(700);
    },
    async hold(x, y, ms, during) { await ev('touchStart', [{x, y}]); await page.waitForTimeout(ms); const r = during ? await during() : null; await ev('touchEnd', []); await page.waitForTimeout(500); return r; },
    async dbl(x, y) { for (let i = 0; i < 2; i++) { await ev('touchStart', [{x, y}]); await ev('touchEnd', []); await page.waitForTimeout(90); } },
  };
}
const mid = async (page, sel, i = 0) => { const l = page.locator(sel).nth(i); await l.scrollIntoViewIfNeeded(); const b = await l.boundingBox(); return {x: b.x + b.width / 2, y: b.y + b.height / 2, b}; };
const step = async (g, n, f) => { try { const r = await f(); ok(g, n, r[0], r[1]); } catch (e) { ok(g, n, false, 'step failed: ' + String(e.message).split('\n').slice(0, 3).join(' ').slice(0, 260)); } };
// the first sideways row, brought to the middle of the window
const aRow = (page) => page.evaluate(() => {
  const r = [...document.querySelectorAll('#view .row')].find((x) => x.scrollWidth > x.clientWidth + 50);
  if (!r) return null;
  document.querySelectorAll('[data-gr]').forEach((x) => x.removeAttribute('data-gr'));
  r.setAttribute('data-gr', '1'); r.scrollIntoView({block: 'center', behavior: 'instant'});
  const b = r.getBoundingClientRect();
  return {y: Math.max(90, Math.min(innerHeight - 100, b.top + b.height / 2)), sy: scrollY};
});

async function runAct(browser) {
  const V = [{w: 390, h: 844, lang: 'he'}, {w: 390, h: 844, lang: 'en'}, {w: 844, h: 390, lang: 'he'}, {w: 768, h: 1024, lang: 'he'}, {w: 1024, h: 768, lang: 'he'}, {w: 360, h: 800, lang: 'he', v10: false}];
  await Promise.all([0, 1, 2].map(async () => { for (let o; (o = V.shift());) await actOne(browser, o); }));
}
async function actOne(browser, o) {
  const g = 'act ' + o.w + 'x' + o.h + ' ' + o.lang + (o.v10 === false ? ' old' : '');
  const ctx = await context(browser, o), page = await ctx.newPage(), f = await finger(page);
  const kb = Math.max(190, o.h - (o.h < 500 ? 200 : 320));                        // what the system keyboard leaves
  await open(page, '#/'); await page.evaluate(HIST); await page.waitForTimeout(1200);
  await step(g, 'row swipes sideways, page stays, nothing opens', async () => {
    const p = await aRow(page), s = o.lang === 'he' ? 1 : -1, u = page.url(), x = o.w / 2 - s * 100;
    await f.swipe(x, p.y, x + s * 200, p.y);
    const r = await page.evaluate(() => ({left: Math.round(document.querySelector('[data-gr]').scrollLeft), y: scrollY}));
    return [Math.abs(r.left) > 60 && Math.abs(r.y - p.sy) < 12 && page.url() === u, Object.assign(r, {sy: p.sy})];
  });
  await step(g, 'vertical scroll that starts on a row works, nothing opens', async () => {
    const p = await aRow(page), u = page.url();
    await f.swipe(o.w / 2, p.y, o.w / 2, p.y - 80); const z = await page.evaluate(() => scrollY);
    await f.swipe(o.w / 2, p.y, o.w / 2, p.y + 80); const y = await page.evaluate(() => scrollY);
    return [Math.max(Math.abs(z - p.sy), Math.abs(y - z)) > 40 && page.url() === u, {from: p.sy, down: z, up: y}];
  });
  await step(g, 'long press opens the menu of an item, release keeps it, outside tap only closes it', async () => {
    const out = {};
    await page.evaluate(() => { for (const i of ['1003', '1009', '1013']) if (!TN.store.isFav('movie', i)) TN.store.addFav('movie', i, {label: 'Film ' + i}); });
    for (const h of ['#/', '#/movies', '#/history', '#/live', '#/favs']) {
      await open(page, h, 1700);
      const k = await page.evaluate(() => { let n = 0; document.querySelectorAll('#view *').forEach((e) => { if (e._menu && e.offsetWidth) e.setAttribute('data-lp', n++); }); return n; });
      if (!k) { out[h] = 'no menus'; continue; }
      await page.evaluate(() => document.querySelector('[data-lp="0"]').scrollIntoView({block: 'center', inline: 'center', behavior: 'instant'}));
      const p = await mid(page, '[data-lp="0"]'), u = page.url();
      await f.hold(Math.min(p.x, o.w - 20), p.y, 900);
      const r = {items: k, menus: await page.locator('.popmenu').count(), moved: page.url() !== u};
      await vis(page, g + '_longpress' + h.slice(2));
      if (r.menus) { await page.touchscreen.tap(4, 4); await page.waitForTimeout(600); r.closed = !(await page.locator('.popmenu').count()); r.movedAfter = page.url() !== u; }
      out[h] = r;
    }
    const a = Object.values(out).filter((x) => x.items);
    return [a.length && a.every((r) => r.menus === 1 && !r.moved && r.closed && !r.movedAfter), out];
  });
  await step(g, 'no focus ring left after a tap (chip, button, tab, segment)', async () => {
    const bad = [], seen = [];
    for (const [h, sel] of [['#/', '#view .chip, #view .chips button'], ['#/live', '#view .chips button, #view .chip'], ['#/settings', '#view .seg button[aria-pressed="true"]'], ['#/title/tv/1399', '#acts button'], ['#/', '.tabs a, .rail a']]) {
      await open(page, h);
      const l = page.locator(sel).locator('visible=true'), n = await l.count();
      if (!n) continue;
      await l.nth(n > 1 ? 1 : 0).tap({timeout: 4000}).catch(() => {}); await page.waitForTimeout(700);
      const r = await page.evaluate(() => { const a = document.activeElement, c = getComputedStyle(a); return {el: a.tagName + '.' + a.className, fv: a.matches(':focus-visible'), ol: c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0, bg: c.backgroundColor, shadow: c.boxShadow.slice(0, 60), input: document.documentElement.dataset.input, body: a === document.body}; });
      seen.push(h + ' ' + r.el);
      if (!r.body && r.ol && !/^(INPUT|TEXTAREA)/.test(r.el)) { bad.push([h, r]); await vis(page, g + '_ring' + bad.length); }
    }
    return [!bad.length, {bad, seen}];
  });
  await step(g, 'sheet: opens with one click; pull down closes it', async () => {
    await open(page, '#/title/movie/603', 1500);
    await page.evaluate(() => { window.__c = 0; document.addEventListener('click', () => window.__c++, true); });
    await openLinks(page);
    const clicks = await page.evaluate(() => window.__c), b = await page.locator('#modal .sheet').boundingBox(); await vis(page, g + '_links');
    await f.swipe(b.x + b.width / 2, b.y + 14, b.x + b.width / 2, Math.min(o.h - 5, b.y + 240));
    const left = await page.locator('#src_list .src_row').count();
    return [clicks === 1 && !left, {clicks, rowsStillThere: left, sheet: b}];
  });
  await step(g, 'sheet: the list scrolls; scrolling back up does not close it', async () => {
    if (!(await page.locator('#src_list .src_row').count())) { await open(page, '#/title/movie/603', 1500); await openLinks(page); }
    const b = await page.locator('#modal .sheet').boundingBox(), cx = b.x + b.width / 2, lo = Math.min(o.h - 20, b.y + b.height - 30);
    await page.evaluate(() => { const l = document.querySelector('#src_list'); for (let i = 0; i < 14; i++) { const d = document.createElement('div'); d.style.height = '90px'; d.textContent = 'filler'; l.append(d); } });
    await f.swipe(cx, lo, cx, lo - 130);
    const moved = await page.evaluate(() => [document.querySelector('#sheet'), ...document.querySelectorAll('#sheet *')].filter((e) => e.scrollTop > 20).map((e) => [e.id || e.className, Math.round(e.scrollTop)]));
    await f.swipe(cx, lo - 150, cx, lo - 10);
    const still = await page.locator('#src_list').count();
    return [moved.length && still, {moved, still}];
  });
  await step(g, 'sheet: close button and system Back', async () => {
    await open(page, '#/title/movie/603', 1500); await openLinks(page);
    await page.locator('#modal .close').tap(); await page.waitForTimeout(600);
    const a = await page.locator('#src_list').count();
    await openLinks(page); await page.goBack(); await page.waitForTimeout(800);
    const b = await page.locator('#src_list').count();
    return [!a && !b && /title\/movie/.test(page.url()), {afterX: a, afterBack: b, at: page.url().split('#')[1]}];
  });
  await step(g, 'text fields stay visible above the keyboard, no second (app) keyboard', async () => {
    const bad = [], seen = [];
    for (const h of ['#/settings/accounts', '#/settings', '#/tglogin', '#/hub', '#/aio', '#/mysources', '#/live', '#/find']) {
      await open(page, h);
      const l = page.locator('#view input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=hidden]), #view textarea').locator('visible=true'), n = await l.count();
      if (!n) continue;
      const el = await l.nth(n - 1).elementHandle();
      await el.scrollIntoViewIfNeeded(); await el.tap({timeout: 4000}).catch((e) => bad.push([h, 'cannot tap', String(e.message).split('\n').slice(-3).join(' ').slice(0, 160)]));
      await page.setViewportSize({width: o.w, height: kb}); await page.waitForTimeout(500);
      const r = await el.evaluate((x) => { x.scrollIntoView({block: 'nearest'}); const b = x.getBoundingClientRect(), q = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2), k = document.querySelector('.osk_kbd'); return {id: x.id || x.className || x.placeholder, top: Math.round(b.top), bottom: Math.round(b.bottom), focus: document.activeElement === x, hit: !!q && (q === x || x.contains(q)), by: q && (q.id || String(q.className)), osk: !!(k && k.offsetHeight)}; });
      seen.push(h + ' ' + r.id);
      if (!r.hit || !r.focus || r.bottom > kb + 2 || r.osk) { bad.push([h, kb, r]); await vis(page, g + '_kbd' + bad.length); }
      await page.setViewportSize({width: o.w, height: o.h});
    }
    return [seen.length && !bad.length, {bad, seen}];
  });
  await step(g, 'top search: opens by touch, the field and the suggestions are above the keyboard', async () => {
    await open(page, '#/');
    const q = page.locator('#search input, input#q').first();
    if (!(await q.isVisible())) await page.locator('.top button, .top a, .tabs a, .rail a').locator('visible=true').filter({has: page.locator('use[href*="search"]')}).first().tap({timeout: 4000});
    await page.waitForTimeout(700);
    const v = await q.isVisible();
    if (!v) return [/hub|search/.test(page.url()), 'search is a page: ' + page.url().split('#')[1]];
    await q.tap(); await page.keyboard.type('mat'); await page.setViewportSize({width: o.w, height: kb}); await page.waitForTimeout(900); await vis(page, g + '_search');
    const r = await page.evaluate(() => { const i = document.activeElement, b = i.getBoundingClientRect(), s = [...document.querySelectorAll('.sug')].find((x) => x.offsetHeight), sb = s && s.getBoundingClientRect(); return {tag: i.tagName, top: b.top, bottom: b.bottom, vh: innerHeight, sug: sb && [Math.round(sb.top), Math.round(sb.bottom)]}; });
    await page.setViewportSize({width: o.w, height: o.h});
    return [r.tag === 'INPUT' && r.top >= 0 && r.bottom <= r.vh && (!r.sug || r.sug[0] < r.vh - 44), r];
  });
  await step(g, 'rotation keeps the page place and an open sheet', async () => {
    await open(page, '#/catalog/m=movie&v=list&path=%2Fmovie%2Fpopular', 1500); await page.evaluate(() => scrollTo(0, 500)); await page.waitForTimeout(300);
    const y = await page.evaluate(() => scrollY), u = page.url();
    await page.setViewportSize({width: o.h, height: o.w}); await page.waitForTimeout(1000);
    const r = {before: y, y: await page.evaluate(() => scrollY), ox: await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), same: page.url() === u};
    await page.setViewportSize({width: o.w, height: o.h}); await open(page, '#/title/movie/603', 1500); await openLinks(page);
    await page.setViewportSize({width: o.h, height: o.w}); await page.waitForTimeout(1000);
    r.sheetRows = await page.locator('#src_list .src_row').count(); await vis(page, g + '_rot');
    await page.setViewportSize({width: o.w, height: o.h});
    return [(y < 100 || r.y > 60) && r.ox <= 1 && r.same && r.sheetRows > 0, r];
  });
  await step(g, 'settings: the section tabs are at the top of the page', async () => {
    await open(page, '#/settings');
    const r = await page.evaluate(() => { const c = document.querySelector('.settings-2col>.chips'), b = c && c.children[0].getBoundingClientRect(); return {tabTop: b && Math.round(b.top), bar: c && Math.round(c.getBoundingClientRect().height), vh: innerHeight}; });
    await vis(page, g + '_settabs');
    return [r.tabTop > 0 && r.tabTop < r.vh, r];
  });
  await step(g, 'no text field takes the focus by itself when a page opens', async () => {
    const bad = [];
    for (const h of ['#/hub', '#/telegram', '#/tglogin', '#/find', '#/live', '#/youtube']) { await open(page, h, 1500); const a = await page.evaluate(() => { const a = document.activeElement; return /^(INPUT|TEXTAREA)$/.test(a.tagName) ? a.type + ' ' + (a.placeholder || a.id) : ''; }); if (a) bad.push(h + ' ' + a); }
    return [!bad.length, bad];
  });
  await step(g, 'display size 120 %: a long sheet keeps its close button in the window', async () => {
    const zoom = (z) => page.evaluate((z) => { const c = JSON.parse(localStorage.getItem('bn_cfg')); c.zoom = z; localStorage.setItem('bn_cfg', JSON.stringify(c)); }, z);
    await zoom(120); await open(page, '#/title/movie/603', 1500); await openLinks(page);
    await page.evaluate(() => { const l = document.querySelector('#src_list'); for (let i = 0; i < 14; i++) { const d = document.createElement('div'); d.style.height = '90px'; l.append(d); } });
    await page.waitForTimeout(300); const b = await page.locator('#modal .close').boundingBox(); await vis(page, g + '_zoom120'); await zoom(100);
    return [b && b.y >= 0 && b.x >= 0 && b.x + b.width <= o.w, b];
  });
  await step(g, 'late content does not move the page under the finger', async () => {
    await open(page, '#/', 150); await f.swipe(o.w / 2, o.h - 100, o.w / 2, Math.max(60, o.h - 260));
    const pick = () => page.evaluate(() => { const e = window.__a || (window.__a = document.elementFromPoint(innerWidth / 2, innerHeight / 2)); return {live: e.isConnected, y: scrollY, top: Math.round(e.getBoundingClientRect().top)}; });
    const a = await pick(); await page.waitForTimeout(2500); const b = await pick();
    return [!b.live || Math.abs(b.top - a.top) < 40, {a, b}];
  });
  await step(g, 'one-line button rows (data-fit) really swipe to their last button', async () => {
    const bad = []; let n = 0;
    for (const h of ['#/', '#/hub', '#/live', '#/settings', '#/movies', '#/radio', '#/telegram', '#/title/movie/603', '#/title/tv/1399']) {
      await open(page, h);
      const k = await page.evaluate(() => { const a = [...document.querySelectorAll('[data-fit="scroll"]')].filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 4); a.forEach((e, i) => e.setAttribute('data-gf', i)); return a.length; });
      for (let i = 0; i < Math.min(k, 2); i++) {
        n++;
        await page.evaluate((i) => document.querySelector(`[data-gf="${i}"]`).scrollIntoView({block: 'center', behavior: 'instant'}), i);
        const b = await page.locator(`[data-gf="${i}"]`).boundingBox(), s = o.lang === 'he' ? 1 : -1, cx = b.x + b.width / 2, d = Math.min(b.width / 2 - 10, 140);
        const pos = () => page.evaluate((i) => document.querySelector(`[data-gf="${i}"]`).scrollLeft, i), a = await pos();
        await f.swipe(cx - s * d, b.y + b.height / 2, cx + s * d, b.y + b.height / 2); const z = await pos();
        if (Math.abs(z - a) < 3) bad.push([h, await page.evaluate((i) => { const e = document.querySelector(`[data-gf="${i}"]`); return [e.className, getComputedStyle(e).overflowX, e.scrollWidth, e.clientWidth]; }, i)]);
      }
    }
    return [!bad.length, {rows: n, bad}];
  });
  // the owner's case: "my Telegram sources", three buttons under every source (same markup as web/telegram.js)
  if (o.w <= 390) await step(g, 'Telegram sources: the three buttons of a row stay on one line and inside the screen', async () => {
    const bad = [];
    for (const w of [360, o.w]) {
      await page.setViewportSize({width: w, height: o.h}); await open(page, '#/telegram');
      for (const T of [['פתיחה בטלגרם', 'פתח באפליקציה', 'להוציא מהחיפוש'], ['Open in Telegram', 'Open in the app', 'Take out of the search'], ['Открыть в Telegram', 'Открыть в приложении', 'Убрать из поиска']]) {
        const r = await page.evaluate(async (T) => {
          const x = document.createElement('span'); x.className = 'btnrow'; x.style.cssText = 'display:flex;gap:8px;min-width:0;max-width:100%';
          T.forEach((t, i) => { const b = document.createElement('button'); b.className = i ? 'btn ghost' : 'btn'; b.textContent = t; x.append(b); });
          const li = document.createElement('div'); li.style.cssText = 'display:flex;flex-wrap:wrap'; li.append(x); document.querySelector('#view').append(li); x.scrollIntoView({block: 'center'});
          await new Promise((k) => setTimeout(k, 500));
          const q = [...x.children].map((b) => b.getBoundingClientRect()), v = x.getBoundingClientRect(), one = q.every((a) => Math.abs(a.top - q[0].top) < 2 && a.height >= 44 && a.height < 60);
          li.remove(); return {one, inside: v.left >= 0 && v.right <= innerWidth + 1, wide: document.documentElement.scrollWidth - innerWidth, h: q.map((a) => Math.round(a.height))};
        }, T);
        if (!r.one || !r.inside || r.wide > 1) bad.push([w, T[0], r]);
      }
    }
    return [!bad.length, bad];
  });
  await ctx.close();
}

async function runPlayer(browser) {
  const V = [{w: 360, h: 800, lang: 'he'}, {w: 390, h: 844, lang: 'en'}, {w: 844, h: 390, lang: 'he'}, {w: 768, h: 1024, lang: 'he'}, {w: 1024, h: 768, lang: 'en'}, {w: 360, h: 800, lang: 'he', v10: false}];
  await Promise.all([0, 1].map(async () => { for (let o; (o = V.shift());) await playerOne(browser, o); }));
}
async function playerOne(browser, o) {
  const g = 'player ' + o.w + 'x' + o.h + ' ' + o.lang + (o.v10 === false ? ' old' : '');
  const ctx = await context(browser, Object.assign({player: true}, o)), page = await ctx.newPage(), f = await finger(page);
  // a free point of the picture (the tap layer), near the given share of the width
  const free = (fx) => page.evaluate((fx) => { for (const fy of [0.4, 0.35, 0.45, 0.3, 0.5, 0.55, 0.25]) { const e = document.elementFromPoint(innerWidth * fx, innerHeight * fy); if (e && e.matches('.pl-tap')) return [innerWidth * fx, innerHeight * fy]; } const e = document.elementFromPoint(innerWidth * fx, innerHeight * 0.4); return [innerWidth * fx, innerHeight * 0.4, e && e.className]; }, fx);
  const tapAt = async (fx) => { const p = await free(fx); await page.touchscreen.tap(p[0], p[1]); await page.waitForTimeout(600); };
  const st = () => page.evaluate(() => { const r = document.querySelector('.pl-root'), v = r && r.querySelector('video'); return {t: v && v.currentTime, p: v && v.paused, rate: v && v.playbackRate, idle: !!r && r.classList.contains('pl-idle'), fs: !!document.fullscreenElement, open: !!r}; });
  const start = async (x) => { await open(page, '#/searchhist'); await page.evaluate(PLAY(x)); await page.waitForTimeout(2200); await page.evaluate(() => { const v = document.querySelector('.pl-root video'); if (!v) return; if (isFinite(v.duration)) v.currentTime = 1; if (v.paused) return v.play().catch(() => {}); }); await page.waitForTimeout(400); };
  const wake = async () => { await page.evaluate(() => { const r = document.querySelector('.pl-root'); if (r) r.dispatchEvent(new MouseEvent('mousemove', {bubbles: true})); }); await page.waitForTimeout(80); };   // not through a tap: that is a check of its own
  await start();
  await step(g, 'controls: 44x44, not covered, inside the window', async () => {
    await wake(); await vis(page, g);
    const r = await page.evaluate(scan, '.pl-root');
    const out = await page.evaluate(() => [...document.querySelectorAll('.pl-root button,.pl-root [role=slider]')].filter((e) => e.offsetWidth).map((e) => [e.className + ' ' + (e.getAttribute('aria-label') || ''), e.getBoundingClientRect()]).filter(([, b]) => b.left < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.top < -1).map((x) => x[0]));
    return [r.n > 4 && !Object.keys(r.small).length && !Object.keys(r.covered).length && !out.length, {n: r.n, small: r.small, covered: r.covered, out}];
  });
  await step(g, 'one tap hides / shows the controls, never pauses', async () => {
    await page.waitForTimeout(500); await wake(); const a = await st(); await tapAt(0.5); const b = await st(); await tapAt(0.5); const c = await st();
    return [a.open && a.idle !== b.idle && b.idle !== c.idle && !b.p && !c.p, {a, b, c}];
  });
  await step(g, 'hidden controls do not answer: the first tap only shows them', async () => {
    await wake();
    const p = await page.evaluate(() => { const b = [...document.querySelectorAll('.pl-bottom button')].find((x) => x.offsetWidth && /השהה|^pause/i.test(x.getAttribute('aria-label') || '')).getBoundingClientRect(); return {x: b.left + b.width / 2, y: b.top + b.height / 2}; });
    await page.evaluate(() => document.querySelector('.pl-root').classList.add('pl-idle')); await page.waitForTimeout(300);
    const a = await st(); await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(700); const b = await st();
    return [a.idle && a.p === b.p && !b.idle, {a, b}];
  });
  await start();
  await step(g, 'double tap: right forward, left back, middle pause / play', async () => {
    const at = async (fx) => { const p = await free(fx); await f.dbl(p[0], p[1]); await page.waitForTimeout(1100); return st(); };
    const a = await st(), b = await at(0.85), c = await at(0.12), d = await at(0.5), e = await at(0.5);
    return [b.t - a.t > 7 && c.t < b.t - 4 && d.p && !e.p, {t: [a.t, b.t, c.t], paused: [d.p, e.p]}];
  });
  await step(g, 'press and hold = 2x, release restores', async () => { const p = await free(0.5), r = await f.hold(p[0], p[1], 800, st), z = await st(); return [r.rate === 2 && z.rate === 1 && !z.p, {held: r.rate, after: z.rate}]; });
  await step(g, 'seek bar: a finger drag seeks', async () => {
    await wake(); const p = await mid(page, '.pl-seek'); await f.swipe(p.b.x + p.b.width * 0.2, p.y, p.b.x + p.b.width * 0.75, p.y); const b = await st();
    return [b.t > 35 && b.open, {after: b.t, height: p.b.height}];
  });
  await start();
  await step(g, 'menus: every panel fits, rows 44 px, Back closes only the panel', async () => {
    const bad = [], opened = [], SEL = '.pl-root .pl-bottom button, .pl-root .pl-top button', n = await page.locator(SEL).count();
    for (let i = 0; i < n; i++) {
      await wake();
      const b = page.locator(SEL).nth(i);
      if (!(await b.isVisible())) continue;
      const lab = (await b.getAttribute('aria-label')) || (await b.textContent()) || '';
      if (/חזר|סגור|סגיר|מסך|תמונה בתוך|השתק|השה|נגן|קדימה|אחורה|שניות|back|close|screen|picture|mute|pause|^play|forward|seconds|rewind/i.test(lab)) continue;
      await b.tap({timeout: 3000}).catch(() => bad.push([lab, 'tap failed'])); await page.waitForTimeout(600);
      const pn = page.locator('.pl-panel').locator('visible=true');
      if (!(await pn.count())) continue;
      opened.push(lab.trim().slice(0, 20)); await vis(page, g + '_panel' + i);
      const r = await page.evaluate(scan, '.pl-panel:not([hidden])');
      if (Object.keys(r.small).length || Object.keys(r.covered).length || Object.keys(r.font).length) bad.push([lab, {small: r.small, covered: r.covered, font: r.font}]);
      const fr = await pn.first().boundingBox();
      if (fr.x < -1 || fr.x + fr.width > o.w + 1 || fr.height > o.h + 1) bad.push([lab, 'outside', fr]);
      await page.goBack(); await page.waitForTimeout(600);
      if (!(await st()).open) { bad.push([lab, 'Back with a panel open closed the whole player']); await start(); } else if (await pn.count()) { bad.push([lab, 'Back did not close the panel']); await start(); }
    }
    return [opened.length && !bad.length, {opened, bad}];
  });
  await start();
  await step(g, 'full screen button; rotation keeps playing', async () => {
    await wake();
    const b = page.locator('.pl-root button[aria-label*="מסך מלא"], .pl-root button[aria-label*="ull screen"], .pl-root button[aria-label*="ullscreen"]').locator('visible=true'), has = await b.count();
    if (has) { await b.first().tap(); await page.waitForTimeout(900); }
    const a = await st();
    if (a.fs) { await page.evaluate(() => document.exitFullscreen()); await page.waitForTimeout(500); }
    await page.setViewportSize({width: o.h, height: o.w}); await page.waitForTimeout(900); const c = await st(); await page.setViewportSize({width: o.w, height: o.h}); await page.waitForTimeout(500);
    return [has && a.fs && c.open && !c.p, {button: has, fs: a.fs, afterRotate: c}];
  });
  await step(g, 'Back leaves the player', async () => { await page.goBack(); await page.waitForTimeout(800); const r = await st(); return [!r.open && /searchhist/.test(page.url()), r]; });
  await step(g, 'live: controls 44x44, not covered', async () => { await start({live: true, resumeKey: ''}); await wake(); await vis(page, g + '_live'); const r = await page.evaluate(scan, '.pl-root'); return [r.n > 2 && !Object.keys(r.small).length && !Object.keys(r.covered).length, {n: r.n, small: r.small, covered: r.covered}]; });
  await ctx.close();
}

// notch / home bar: Chromium overrides env(safe-area-inset-*); nothing to read or tap may sit inside an inset
function insetProbe({i, n}) {
  const out = {}, root = n === 'links' ? document.querySelector('#modal') : n === 'player' ? document.querySelector('.pl-root') : document.body;
  for (const e of root.querySelectorAll('a[href],button,input,h1,h2,h3')) {
    const r = e.getBoundingClientRect();
    if (!e.offsetWidth || r.right < 2 || r.left > innerWidth - 2 || r.bottom < 2 || r.top > innerHeight - 2) continue;
    const t = document.elementFromPoint(Math.max(2, Math.min(innerWidth - 2, r.left + r.width / 2)), r.top + r.height / 2);
    if (!t || !(e.contains(t) || t.contains(e))) continue;
    let fixed = false, strip = false;
    for (let p = e; p && p !== document.body; p = p.parentElement) { const c = getComputedStyle(p); if (/fixed|sticky/.test(c.position)) fixed = true; if (/auto|scroll/.test(c.overflowX) && p.scrollWidth > p.clientWidth + 4) strip = true; }
    const why = r.left < i.left - 1 && !strip ? 'left' : r.right > innerWidth - i.right + 1 && !strip ? 'right' : fixed && r.top < i.top - 1 ? 'top' : fixed && !e.closest('#sheet') && r.bottom > innerHeight - i.bottom + 1 ? 'bottom' : '';
    if (why) { const k = why + ' ' + e.tagName + (e.id ? '#' + e.id : '') + '.' + String(e.className).split(' ').slice(0, 2).join('.'); out[k] = out[k] || [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; }
  }
  return out;
}
async function runSafe(browser) {
  for (const o of [{w: 390, h: 844, ins: {top: 47, bottom: 34, left: 0, right: 0}}, {w: 844, h: 390, ins: {top: 0, bottom: 21, left: 47, right: 47}}]) for (const v10 of [true, false]) {
    const g = 'safe ' + o.w + 'x' + o.h + (v10 ? '' : ' old');
    for (const [n, h, js] of [['home', '#/', HIST], ['movies', '#/movies'], ['settings', '#/settings'], ['title', '#/title/movie/603'], ['links', '#/title/movie/603', 'links'], ['player', '#/searchhist', PLAY()], ['toast', '#/searchhist', "(()=>{TN.toast('A',{ms:60000,action:{label:'Undo',onClick(){}}});return 1})()"]]) {
      const ctx = await context(browser, {w: o.w, h: o.h, v10, player: n === 'player'}), page = await ctx.newPage(), f = await finger(page);
      await step(g, n + ': clear of the notch and the home bar', async () => {
        await f.cdp.send('Emulation.setSafeAreaInsetsOverride', {insets: o.ins});
        await open(page, h);
        if (js === 'links') await openLinks(page); else if (js) { await page.evaluate(js); await page.waitForTimeout(1200); }
        await page.evaluate(() => scrollTo(0, 0)); await vis(page, g + '_' + n);
        const on = await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;padding-left:env(safe-area-inset-left);padding-bottom:env(safe-area-inset-bottom)'; document.body.append(d); const c = getComputedStyle(d), r = parseFloat(c.paddingLeft) + parseFloat(c.paddingBottom); d.remove(); return r; });
        const bad = await page.evaluate(insetProbe, {i: o.ins, n});
        return [on > 0 && !Object.keys(bad).length, on > 0 ? bad : 'insets not emulated'];
      });
      await ctx.close();
    }
  }
}

async function runWebkit() {
  let b;
  try { b = await webkit.launch(); } catch (e) { return ok('webkit', 'WebKit starts', false, String(e.message).split('\n')[0]); }
  for (const name of ['iPhone 13', 'iPhone 13 landscape']) {
    const d = devices[name], g = 'webkit ' + name;
    const ctx = await context(b, {w: d.viewport.width, h: d.viewport.height, lang: 'he', ctx: {userAgent: d.userAgent}}), page = await ctx.newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e.message).slice(0, 140)));
    await step(g, 'tap to click under 100 ms, one click', async () => {
      await open(page, '#/menu', 1500);
      await page.evaluate(() => { window.__t = []; for (const e of ['touchend', 'click']) document.addEventListener(e, () => window.__t.push([e, Math.round(performance.now())]), true); });
      await page.locator('#view a, #view button').locator('visible=true').first().tap(); await page.waitForTimeout(700);
      const t = await page.evaluate(() => window.__t), c = t.filter((x) => x[0] === 'click'), e = t.find((x) => x[0] === 'touchend');
      return [c.length === 1 && e && c[0][1] - e[1] < 100, t];
    });
    await step(g, 'items with a long-press menu: no text selection, no Safari link preview', async () => {
      await open(page, '#/', 800); await page.evaluate(HIST); await page.waitForTimeout(1500);
      const r = await page.evaluate(() => [...document.querySelectorAll('#view *')].filter((e) => e._menu).map((e) => ({el: e.tagName + '.' + e.className, callout: getComputedStyle(e).webkitTouchCallout, select: getComputedStyle(e).webkitUserSelect})));
      return [r.every((x) => (x.callout === undefined || x.callout === 'none') && x.select === 'none'), {n: r.length, first: r[0]}];
    });
    await step(g, 'input font 16 px', async () => {
      const bad = [];
      for (const h of ['#/', '#/hub', '#/settings/accounts', '#/settings', '#/tglogin', '#/aio', '#/live', '#/find']) { await open(page, h); bad.push(...await page.evaluate((h) => [...document.querySelectorAll('input,select,textarea')].filter((e) => !/checkbox|radio|range|file|hidden/.test(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => h + ' ' + (e.id || e.className) + ' ' + getComputedStyle(e).fontSize), h)); }
      return [!bad.length, {coarse: await page.evaluate(() => matchMedia('(pointer:coarse)').matches), bad}];
    });
    ok(g, 'no page errors', !errs.length, [...new Set(errs)].slice(0, 5));
    await ctx.close();
  }
  await b.close();
}

try {
  const browser = await chromium.launch({args: ['--autoplay-policy=no-user-gesture-required']});
  if (ONLY.includes('scan')) await runScan(browser);
  if (ONLY.includes('act')) await runAct(browser);
  if (ONLY.includes('player')) await runPlayer(browser);
  if (ONLY.includes('safe')) await runSafe(browser);
  await browser.close();
  if (ONLY.includes('webkit')) await runWebkit();
} catch (e) { ok('run', 'script finished', false, String(e.stack || e).slice(0, 400)); } finally { srv.close(); try { fs.rmSync(tmp, {recursive: true, force: true}); } catch (e) { /* locked */ } }
const W = Math.max(0, ...results.map((r) => r.group.length));
for (const r of results.filter((r) => !r.pass)) console.log('FAIL ' + r.group.padEnd(W) + ' | ' + r.name + ' | ' + r.info.slice(0, 900));
const by = {};
for (const r of results) { const b = by[r.group] = by[r.group] || {pass: 0, fail: 0}; b[r.pass ? 'pass' : 'fail']++; }
console.table(by);
const bad = results.filter((r) => !r.pass).length;
console.log(`TOUCH GATE: ${bad || !results.length ? 'FAIL' : 'PASS'} (${results.length - bad} of ${results.length} checks passed)`);
if (arg('json', '')) fs.writeFileSync(String(arg('json')), JSON.stringify(results, null, 1));
process.exit(bad || !results.length ? 1 : 0);
