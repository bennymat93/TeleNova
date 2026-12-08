// BN Stream V10 - screenshot walker for the web app (baseline now, "after" set later: same script, other --out).
//
//   node src/qa/v10/shots.mjs --base http://127.0.0.1:8792/ --out design/v10/baseline \
//        --routes src/qa/v10/routes.json --viewports 360x800,768x1024,1366x768,1920x1080:tv,3840x2160:tv \
//        --lang he [--only home,menu] [--mock src/qa/v10/mock_tmdb.mjs] [--full] [--pw %TEMP%/bn-v10-pw]
//
// Playwright lives OUTSIDE the repo (default %TEMP%/bn-v10-pw, or --pw / env BN_PW):
//   mkdir %TEMP%\bn-v10-pw && cd %TEMP%\bn-v10-pw && npm init -y && npm i playwright && npx playwright install chromium
// Serve the app first:  python -m http.server 8792 --bind 127.0.0.1 --directory web
//
// A viewport is WxH[:tag]. Tag "tv" sends a smart-TV user agent, so the app itself picks its TV shell (shell_core.js
// isTvUA / pickShell) - nothing is forced through settings. Widths under 600 get a touch + mobile context.
// routes.json: [{name, hash, title, what, langs?, viewports?, local?, session?, offline?, block?, steps?, wait?, mock?}]
//   local   {key: value}  written to localStorage before the app starts (value JSON-encoded unless a string)
//   block   ["substring", ...] requests whose URL contains one are aborted (error states)
//   offline true = the context goes offline AFTER the first load, then the hash is opened (offline state)
//   steps   [{click: sel} | {press: key} | {type: text} | {fill: [sel, text]} | {focus: sel} | {hover: sel} |
//            {wait: ms} | {waitFor: sel} | {eval: "js"} | {hash: "#/x"} | {scroll: y}]  - a failing step is logged, not fatal
// Output: <out>/<WxH>/<name>[.<lang>].png and <out>/_log.<lang>.json (console errors, failed requests, horizontal
// overflow, clipped elements, focused element, shell) - the raw material of the defect log.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) continue;
  const k = a.slice(2), n = process.argv[i + 1];
  if (n === undefined || n.startsWith('--')) args[k] = true; else { args[k] = n; i++; }
}
const BASE = String(args.base || 'http://127.0.0.1:8792/').replace(/\/?$/, '/');
const OUT = path.resolve(String(args.out || 'design/v10/baseline'));
const ROUTES = path.resolve(String(args.routes || 'src/qa/v10/routes.json'));
const LANG = String(args.lang || 'he');
const VPS = String(args.viewports || '360x800,768x1024,1366x768,1920x1080:tv,3840x2160:tv').split(',').map((s) => {
  const m = /^(\d+)x(\d+)(?::(\w+))?$/.exec(s.trim());
  if (!m) throw new Error('bad viewport ' + s);
  return {w: +m[1], h: +m[2], tag: m[3] || '', id: m[1] + 'x' + m[2] + (m[3] ? '-' + m[3] : '')};
});
const ONLY = args.only ? String(args.only).split(',') : null;
const PW = String(args.pw || process.env.BN_PW || path.join(os.tmpdir(), 'bn-v10-pw'));
const SETTLE = Number(args.settle || 1500);
const TV_UA = 'Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2 Build/RTT2.211109.001) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Android TV';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

const {chromium} = createRequire(path.join(PW, 'package.json'))('playwright');
const routes = JSON.parse(fs.readFileSync(ROUTES, 'utf8')).filter((r) => !ONLY || ONLY.includes(r.name));
const mock = args.mock ? (await import(pathToFileURL(path.resolve(String(args.mock))).href)).default : null;

// what the page looks like to a layout checker (runs in the page)
function probe() {
  const d = document.documentElement, vw = window.innerWidth, vh = window.innerHeight;
  const sel = (el) => {
    if (!el || el === document.body) return el ? 'body' : '';
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    const c = String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').trim().split(/\s+/).filter(Boolean).slice(0, 3);
    if (c.length) s += '.' + c.join('.');
    return s;
  };
  const out = [], clip = [];
  const seen = new Set();
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    // sticks out of the window sideways although its scroller is not a horizontal strip
    if ((r.right > vw + 1 || r.left < -1) && r.top < vh && r.bottom > 0) {
      let p = el.parentElement, strip = false;
      while (p && p !== document.body) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') { strip = true; break; } p = p.parentElement; }
      if (!strip && cs.position !== 'fixed' && out.length < 8) { const k = sel(el); if (!seen.has(k)) { seen.add(k); out.push(k + ' [' + Math.round(r.left) + '..' + Math.round(r.right) + ']'); } }
    }
    // text cut without an ellipsis: a leaf with text, overflow hidden, content wider than the box
    if (clip.length < 8 && el.children.length === 0 && el.textContent.trim() && el.scrollWidth > el.clientWidth + 2 &&
        (cs.overflowX === 'hidden' || cs.overflowX === 'clip') && cs.textOverflow !== 'ellipsis' && cs.whiteSpace === 'nowrap' && r.top < vh && r.bottom > 0) {
      clip.push(sel(el) + ' "' + el.textContent.trim().slice(0, 30) + '" ' + el.scrollWidth + '>' + el.clientWidth);
    }
  }
  const a = document.activeElement;
  return {
    shell: d.getAttribute('data-shell'), dir: d.dir, lang: d.lang, cls: d.className, theme: d.getAttribute('data-theme') || '',
    hash: location.hash, title: document.title, h1: (document.querySelector('#view h1') || {}).textContent || '',
    overflowX: Math.max(0, d.scrollWidth - vw), docH: d.scrollHeight, outside: out, clipped: clip,
    focus: a && a !== document.body ? sel(a) : '',
    states: [...document.querySelectorAll('.state')].map((s) => s.className + ': ' + ((s.querySelector('h3') || {}).textContent || '')).slice(0, 4),
    modal: !!document.querySelector('.modal:not([hidden]), .sheet:not([hidden]), dialog[open]'),
    imgsBroken: [...document.images].filter((i) => i.complete && !i.naturalWidth && i.getBoundingClientRect().width > 0).length,
  };
}

async function runSteps(page, steps, log) {
  for (const s of steps || []) {
    try {
      if (s.click) await page.click(s.click, {timeout: 6000});
      else if (s.press) await page.keyboard.press(s.press);
      else if (s.type) await page.keyboard.type(s.type, {delay: 20});
      else if (s.fill) await page.fill(s.fill[0], s.fill[1], {timeout: 6000});
      else if (s.focus) await page.focus(s.focus, {timeout: 6000});
      else if (s.hover) await page.hover(s.hover, {timeout: 6000});
      else if (s.wait) await page.waitForTimeout(s.wait);
      else if (s.waitFor) await page.waitForSelector(s.waitFor, {timeout: 12000});
      else if (s.eval) await page.evaluate(s.eval);
      else if (s.hash) await page.evaluate((h) => { location.hash = h; }, s.hash);
      else if (s.scroll !== undefined) await page.evaluate((y) => window.scrollTo(0, y), s.scroll);
    } catch (e) { log.stepErrors.push(JSON.stringify(s) + ' -> ' + String(e.message || e).split('\n')[0]); }
  }
}

const browser = await chromium.launch();
const report = [];
const t0 = Date.now();
for (const vp of VPS) {
  fs.mkdirSync(path.join(OUT, vp.id), {recursive: true});
  for (const r of routes) {
    if (r.langs && !r.langs.includes(LANG)) continue;
    if (!r.langs && LANG !== 'he' && !args.all) continue;      // other languages: only the routes that ask for them
    if (r.viewports && !r.viewports.includes(vp.id) && !r.viewports.includes(vp.tag || 'std')) continue;
    if (args.skip && fs.existsSync(path.join(OUT, vp.id, r.name + (LANG === 'he' ? '' : '.' + LANG) + '.png'))) continue;
    const touch = vp.w < 600;
    const ctx = await browser.newContext({
      viewport: {width: vp.w, height: vp.h}, deviceScaleFactor: 1, isMobile: touch, hasTouch: touch,
      userAgent: vp.tag === 'tv' ? TV_UA : touch ? PHONE_UA : undefined,
      locale: LANG === 'he' ? 'he-IL' : LANG === 'ru' ? 'ru-RU' : 'en-US', timezoneId: 'Asia/Jerusalem',
      colorScheme: r.scheme || 'dark', serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    const local = Object.assign({bn_cfg: Object.assign({lang: LANG}, (r.local && r.local.bn_cfg) || {})}, r.local || {});
    local.bn_cfg = Object.assign({lang: LANG}, (r.local && r.local.bn_cfg) || {});
    // --set key=value[,key=value]: one more localStorage entry for every route (V10: --set bn_ui_v10=1 turns the flag on)
    for (const kv of args.set ? String(args.set).split(',') : []) { const i = kv.indexOf('='); if (i > 0) local[kv.slice(0, i)] = kv.slice(i + 1); }
    await ctx.addInitScript(([l, s]) => {
      try {
        if (!sessionStorage.getItem('__shots')) {
          for (const k of Object.keys(l)) localStorage.setItem(k, typeof l[k] === 'string' ? l[k] : JSON.stringify(l[k]));
          for (const k of Object.keys(s || {})) sessionStorage.setItem(k, typeof s[k] === 'string' ? s[k] : JSON.stringify(s[k]));
          sessionStorage.setItem('__shots', '1');
        }
      } catch (e) { /* storage refused */ }
    }, [local, r.session || null]);
    const page = await ctx.newPage();
    const log = {viewport: vp.id, tag: vp.tag, route: r.name, hash: r.hash, lang: LANG, console: [], pageErrors: [], failed: [], stepErrors: []};
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.console.push(m.type() + ': ' + m.text().slice(0, 300)); });
    page.on('pageerror', (e) => log.pageErrors.push(String(e.message || e).slice(0, 300)));
    page.on('requestfailed', (q) => { const u = q.url(); if (!/^data:|^blob:/.test(u)) log.failed.push((q.failure() || {}).errorText + ' ' + u.split('?')[0].slice(0, 120)); });
    page.on('response', (p) => { if (p.status() >= 400) log.failed.push(p.status() + ' ' + p.url().split('?')[0].slice(0, 120)); });
    if (mock && r.mock !== false) await mock(ctx, r);
    for (const b of r.block || []) await ctx.route((u) => u.href.includes(b), (rt) => rt.abort());
    try {
      if (r.offline) {
        await page.goto(BASE + '#/', {waitUntil: 'load', timeout: 30000});
        await page.waitForTimeout(800);
        await ctx.setOffline(true);
        await page.evaluate((h) => { window.dispatchEvent(new Event('offline')); location.hash = h; }, r.hash || '#/');
      } else {
        await page.goto(BASE + (r.query || '') + (r.hash || '#/'), {waitUntil: 'load', timeout: 30000});
      }
      await page.waitForTimeout(r.wait || SETTLE);
      try { await page.waitForLoadState('networkidle', {timeout: r.idle || Number(args.idle || 6000)}); } catch (e) { /* streams keep the line busy */ }
      await runSteps(page, r.steps, log);
      if (r.steps && r.steps.length) await page.waitForTimeout(500);
      Object.assign(log, await page.evaluate(probe));
      const file = path.join(OUT, vp.id, r.name + (LANG === 'he' ? '' : '.' + LANG) + '.png');
      await page.screenshot({path: file, fullPage: !!(args.full || r.full), animations: 'disabled', caret: 'hide'});
      log.file = path.relative(OUT, file).replace(/\\/g, '/');
    } catch (e) { log.fatal = String(e.message || e).split('\n')[0]; }
    log.failed = [...new Set(log.failed)].slice(0, 12);
    log.console = [...new Set(log.console)].slice(0, 12);
    report.push(log);
    process.stdout.write(`${vp.id} ${r.name} ${log.fatal ? 'FAILED ' + log.fatal : 'ok'}${log.overflowX ? ' overflowX=' + log.overflowX : ''}${log.pageErrors.length ? ' pageErrors=' + log.pageErrors.length : ''}${log.stepErrors.length ? ' stepErrors=' + log.stepErrors.length : ''}\n`);
    await ctx.close();
  }
}
await browser.close();
const logFile = path.join(OUT, `_log.${LANG}${args.logtag ? '.' + args.logtag : ''}.json`);
fs.writeFileSync(logFile, JSON.stringify({base: BASE, lang: LANG, when: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), shots: report}, null, 1));
console.log(`${report.filter((x) => x.file).length} shots, ${report.filter((x) => x.fatal).length} failed, ${Math.round((Date.now() - t0) / 1000)} s -> ${logFile}`);
