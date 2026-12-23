'use strict';
// node t_fit_browser.js - 11.15 screen fit in a real (headless) Chromium: the web app on the screens of the device
// presets (a car head unit 1280x720 / 1920x720, a CarPlay AI box 1280x480 @1.5 and 800x480, Google TV 960x540 @2,
// MeCool KM6 1920x1080 @1 and 4K @2, iPhone, iPad, an Android tablet, computers 1366x768 / 1920x1080 / 2560x1440 @1.5)
// on Home, Settings and Fit to screen: the shell / preset / scale the page chose, nothing wider than the screen, the
// car strip's menu fits its height, the calibration page's edges move the corner marks and its size steps are kept
// inside the screen. Writes screenshots to $FIT_SHOTS when it is set.
// Needs playwright-core and a Chromium: $PW_DIR (a folder with node_modules/playwright-core and optionally
// @sparticuz/chromium), or CHROME_BIN. Without them: "SKIPPED" (exit 0). External hosts are never contacted.
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
function need(name) {
  const dirs = [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean);
  for (const d of dirs) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } }
  try { return require(name); } catch (e) { return null; }
}
const pw = need('playwright-core');
if (!pw) { console.log('t_fit_browser SKIPPED (no playwright-core; set PW_DIR)'); process.exit(0); }
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const SHELL_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'shell.js'), 'utf8');
const DEV_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'device.js'), 'utf8');
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm'};
const AUA = (m, tv) => 'Mozilla/5.0 (Linux; Android 12; ' + m + ') AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' + (tv ? ' Android TV' : '') + ' TeleNovaApp/11.15 BNStream/11.15';
const prof = (o) => Object.assign({v: 1, confidence: 1, folded: false, policy: {dpad: false}, safe: {t: 0, r: 0, b: 0, l: 0}, insets: {t: 0, r: 0, b: 0, l: 0}, reasons: []}, o);
const car = (cls, model, w, h, d) => prof({type: cls, cls, input: 'touch', inputs: ['touch'], scale: 1, touchMin: 48, screen: {wDp: w, hDp: h, density: d, pxW: w * d, pxH: h * d, inches: 0}, build: {model}});
const tv = (cls, model, w, h, d) => prof({type: 'tv', cls, input: 'dpad', inputs: ['dpad'], policy: {dpad: true}, scale: 1, touchMin: 0, safe: {t: 27, r: 48, b: 27, l: 48}, screen: {wDp: w, hDp: h, density: d, pxW: w * d, pxH: h * d, inches: 0}, build: {model}});
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
// name: viewport, dpr, touch, user agent, Android profile, [preset, shell, zoom or rem scale]
const DEV = [
  ['car1280', 1280, 720, 1, true, AUA('T3L'), car('car_headunit', 'T3L', 1280, 720, 1), ['car', 'tablet', 1]],
  ['car1920', 1920, 720, 1, true, AUA('ums512_1h10_Natv'), car('car_headunit', 'ums512_1h10_Natv', 1920, 720, 1), ['car', 'tablet', 1]],
  ['carbox', 1280, 480, 1.5, true, AUA('TBOX'), car('car_box', 'TBOX', 1280, 480, 1.5), ['carbox', 'tablet', 0.8]],
  ['car800', 800, 480, 1, true, AUA('SM6225'), car('car_box', 'SM6225', 800, 480, 1), ['carbox', 'tablet', 0.8]],
  ['gtv', 960, 540, 2, false, AUA('Google TV Streamer', true), tv('googletv', 'Google TV Streamer', 960, 540, 2), ['gtv', 'tv', 1]],
  ['km6', 1920, 1080, 1, false, AUA('KM6 Deluxe', true), tv('androidtv', 'KM6 Deluxe', 1920, 1080, 1), ['km6', 'tv', 1]],
  ['km6_4k', 1920, 1080, 2, false, AUA('KM6 Deluxe', true), tv('androidtv', 'KM6 Deluxe', 1920, 1080, 2), ['km6', 'tv', 1]],
  ['iphone', 390, 844, 3, true, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1', null, ['iphone', 'phone', 1]],
  ['ipad', 820, 1180, 2, true, 'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1', null, ['ipad', 'tablet', 1]],
  ['atab', 800, 1280, 1.5, true, 'Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', null, ['atab', 'tablet', 1]],
  ['desk1366', 1366, 768, 1, false, WIN, null, ['computer', 'desktop', 1]],
  ['desk1920', 1920, 1080, 1, false, WIN, null, ['computer', 'desktop', 1]],
  ['desk2560', 1707, 960, 1.5, false, WIN, null, ['computer', 'desktop', 1]],
];
const ROUTES = ['', 'settings', 'fit'];
(async () => {
  let launchOpts = null;
  const sc = need('@sparticuz/chromium');
  if (process.env.CHROME_BIN) launchOpts = {executablePath: process.env.CHROME_BIN, headless: true};
  else if (sc) { try { launchOpts = {executablePath: await (sc.default || sc).executablePath(), args: (sc.default || sc).args.filter((a) => a !== '--single-process'), headless: true}; } catch (e) { launchOpts = null; } }
  if (!launchOpts) { console.log('t_fit_browser SKIPPED (no Chromium; set CHROME_BIN or PW_DIR)'); process.exit(0); }
  const srv = http.createServer((q, r) => {
    const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')));
    if (f.indexOf(WEB) !== 0) { r.writeHead(403); return r.end(); }
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); });
  });
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const shots = process.env.FIT_SHOTS || '';
  if (shots) fs.mkdirSync(shots, {recursive: true});
  const b = await pw.chromium.launch(launchOpts);
  try {
    for (const [name, w, h, dpr, touch, ua, nat, want] of DEV) {
      const ctx = await b.newContext({viewport: {width: w, height: h}, deviceScaleFactor: dpr, isMobile: touch && !nat, hasTouch: touch, userAgent: ua, serviceWorkers: 'block', colorScheme: 'dark'});
      await ctx.addInitScript(() => { if (!sessionStorage.getItem('_i')) { sessionStorage.setItem('_i', '1'); localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he'})); localStorage.setItem('bn_fit_offer', '1'); } });
      if (nat) {
        await ctx.addInitScript(() => { window.TNAndroid = {postMessage() {}, onmessage: null}; });
        await ctx.addInitScript(SHELL_JS);
        await ctx.addInitScript('window.__tnDevInit=' + JSON.stringify(nat) + ';window.TNAndroidJ={device:function(){return ' + JSON.stringify(JSON.stringify(nat)) + '}};');
        await ctx.addInitScript(DEV_JS);
      }
      await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (rt) => rt.abort());
      for (const r of ROUTES) {
        const p = await ctx.newPage();
        const errs = [];
        p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
        await p.goto(base + '#/' + r);
        try { await p.waitForFunction(() => window.TN && TN.view && TN.fit && TN.fit(), null, {timeout: 20000}); } catch (e) { errs.push('no app'); }
        await p.waitForTimeout(r === 'fit' ? 1500 : 1200);
        const at = name + ' #/' + r;
        const st = await p.evaluate(() => {
          const H = document.documentElement, f = TN.fit(), W = innerWidth, bad = [];
          for (const el of document.querySelectorAll('body *')) {
            const q = el.getBoundingClientRect();
            if (!q.width || !q.height || getComputedStyle(el).visibility === 'hidden') continue;
            // rows, chips and tab bars scroll sideways by design; an svg's own shapes are not boxes; the sample row clips
            if (el.closest('.row,.chips,.hlist,.tabs,.scroller,.pl-root,.fc-sample,svg,[hidden],.sr-only,#live,.skip')) continue;
            if (getComputedStyle(el).position === 'fixed') continue;
            if (q.right > W + 2 || q.left < -2) { bad.push(el.tagName.toLowerCase() + '.' + String(el.className || '').split(' ')[0] + ' ' + Math.round(q.left) + '..' + Math.round(q.right)); if (bad.length > 3) break; }
          }
          const rail = document.querySelector('.rail'), last = rail ? [...rail.querySelectorAll('.rail-i')].pop() : null;
          return {shell: H.getAttribute('data-shell'), preset: f.detected, scale: f.shell === 'tv' ? f.remScale : f.zoom, sw: H.scrollWidth, W, bad,
                  railFits: !rail || !last || getComputedStyle(rail).display === 'none' || last.getBoundingClientRect().bottom <= innerHeight + 1};
        });
        ok(!errs.length, at + ': no page errors ' + JSON.stringify(errs));
        ok(st.preset === want[0], at + ': preset ' + st.preset + ' (want ' + want[0] + ')');
        ok(st.shell === want[1], at + ': shell ' + st.shell + ' (want ' + want[1] + ')');
        ok(Math.abs(st.scale - want[2]) < 0.011, at + ': scale ' + st.scale + ' (want ' + want[2] + ')');
        ok(st.sw <= st.W + 2, at + ': page no wider than the screen (' + st.sw + ' > ' + st.W + ')');
        ok(!st.bad.length, at + ': nothing outside the screen ' + JSON.stringify(st.bad));
        if (r === '' && /^car/.test(name)) ok(st.railFits, at + ': the whole menu fits the car screen height');
        if (r === 'fit') {
          // the calibration: "narrower" moves the corner marks in, the size stays inside the screen, reset puts it back
          const t0 = await p.evaluate(() => document.querySelector('.fc-tl').getBoundingClientRect().top);
          const btns = await p.$$('.fc-sec:first-child .fc-ctl button');
          if (btns.length >= 4) { await btns[1].click(); await btns[3].click(); await btns[3].click(); }
          const t1 = await p.evaluate(() => ({top: document.querySelector('.fc-tl').getBoundingClientRect().top, cal: JSON.parse(localStorage.getItem('bn_fit_cal') || 'null')}));
          ok(t1.cal && t1.cal.x === 0.5 && t1.cal.y === 1, at + ': edges saved for this device ' + JSON.stringify(t1.cal));
          ok(t1.top > t0 + 2, at + ': the corner mark moved in (' + t0 + ' -> ' + t1.top + ')');
          const big = await p.$$('.fc-sec:nth-child(2) .fc-ctl button');
          for (let i = 0; i < 25 && big.length >= 2; i++) { if (await big[1].isDisabled()) break; await big[1].click(); }
          const st2 = await p.evaluate(() => ({u: TN.fit().user, hi: TN.fit().lim.hi, sw: document.documentElement.scrollWidth, W: innerWidth}));
          ok(st2.u === st2.hi, at + ': the size stops at the largest that fits (' + st2.u + ' / ' + st2.hi + ')');
          ok(st2.sw <= st2.W + 2, at + ': at the largest size the page is no wider than the screen');
          if (shots) await p.screenshot({path: path.join(shots, name + '_fit_max.png')});
          const reset = await p.$('.fc-acts .btn.ghost');
          if (reset) await reset.click();
          const st3 = await p.evaluate(() => ({u: TN.fit().user, cal: localStorage.getItem('bn_fit_cal')}));
          ok(st3.u === 100 && !st3.cal, at + ': reset = 100 % and no edges');
        } else if (shots) await p.screenshot({path: path.join(shots, name + '_' + (r || 'home') + '.png')});
        await p.close();
      }
      await ctx.close();
    }
  } finally { await b.close(); srv.close(); }
  console.log(fails ? 't_fit_browser FAILED (' + fails + ' of ' + n + ')' : 't_fit_browser OK (' + n + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL t_fit_browser crashed: ' + (e && e.stack || e)); process.exit(1); });
