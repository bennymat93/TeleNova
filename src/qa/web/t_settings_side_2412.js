'use strict';
// node t_settings_side_2412.js - 24/12 (owner, a photo of Settings on his car screen: "set the settings menu to appear
// like in the photo on all devices and in all configurations"). Settings is one master-detail layout everywhere: the
// sections as a column of pills at the start side (right in Hebrew, left in English) and the open section beside it.
//   static: the grid holds on every width and shell (no media query turns it back into a strip on top); the column is
//           sticky; each pill carries an icon (shown under 360 px only); the remote wiring in app.js
//   browser (headless Chromium, mock TMDb, no network): car box, Google TV, iPhone (portrait / landscape), a 320 px phone,
//           iPad (portrait / landscape), a computer (Hebrew and English): the column is present, beside the content and
//           stacked; it stays in view while the page scrolls; no page is wider than the screen at 320 px / 390 px on any
//           section; the remote path on the TV (Up / Down inside the column with stops at the ends, resting on a section
//           opens it, Left enters the section, Back returns to the column); deep links open their section.
//   SKIPPED (exit 0) without playwright-core / a Chromium.
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const css = fs.readFileSync(path.join(WEB, 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');

// ---- static
ok(/(^|\n)\.settings-2col\{display:grid;grid-template-columns:var\(--setcol\) minmax\(0,1fr\)/.test(css), 'the two-pane grid is the base rule (no width gate)');
{
  // no rule anywhere sets .settings-2col back to block / flex, and every rule naming it is outside a min-width gate
  const bad = [];
  const re = /\.settings-2col\{([^}]*)\}/g; let m;
  while ((m = re.exec(css))) if (/display:(block|flex|none)/.test(m[1])) bad.push(m[0]);
  ok(!bad.length, 'nothing turns the grid off ' + JSON.stringify(bad));
  const re2 = /@media[^{]*min-width[^{]*\{[^@]*?\.settings-2col/g;
  ok(!re2.test(css), 'no min-width media query carries a .settings-2col rule (same layout on every width)');
}
ok(/\.settings-2col>\.chips\{flex-direction:column;[^}]*position:sticky;top:calc\(var\(--top-h\)/.test(css), 'the column is a sticky column under the top bar');
ok(/\.settings-2col>\.chips\{[^}]*max-height:calc\(100vh[^}]*overflow-y:auto/.test(css), 'a column taller than the window scrolls by itself');
ok(/html\[data-shell="tv"\] \.settings-2col\{--setcol:22rem/.test(css), 'TV column 22rem');
ok(/html\[data-shell="phone"\] \.settings-2col\{--setcol:clamp\(84px,28vw,150px\)/.test(css), 'phone column 84-150 px');
ok(/@media \(max-width:359px\)\{[\s\S]*?\.setic\{display:block/.test(css), 'under 360 px the pills show their icons');
ok(/function setColumn\(col, group\)/.test(app) && /setColumn\(col, group\);/.test(app), 'pageSettings wires the column');
ok(/const SET_ICONS = \{general: 'settings'/.test(app), 'every section has an icon');
ok(/if \(!keyNav\(\) \|\| Date\.now\(\) - stepAt > 400 \|\| pills\.indexOf\(b\) < 0 \|\| b\.getAttribute\('aria-pressed'\) === 'true'\) return;/.test(app), 'resting on a section opens it with a remote / keys only, after a step along the column');

// ---------------------------------------------------------------- the browser part
function need(name) {
  const dirs = [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean);
  for (const d of dirs) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } }
  try { return require(name); } catch (e) { return null; }
}
const done = () => { console.log(fails ? 't_settings_side_2412 FAILED (' + fails + ' of ' + n + ')' : 't_settings_side_2412 OK (' + n + ' checks)'); process.exit(fails ? 1 : 0); };
const pw = need('playwright-core');
if (!pw) { console.log('t_settings_side_2412: browser part SKIPPED (no playwright-core; set PW_DIR)'); done(); }

const SHELL_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'shell.js'), 'utf8');
const DEV_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'device.js'), 'utf8');
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm'};
const AUA = (m, tv) => 'Mozilla/5.0 (Linux; Android 12; ' + m + ') AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' + (tv ? ' Android TV' : '') + ' TeleNovaApp/11.15 BNStream/11.15';
const prof = (o) => Object.assign({v: 1, confidence: 1, folded: false, policy: {dpad: false}, safe: {t: 0, r: 0, b: 0, l: 0}, insets: {t: 0, r: 0, b: 0, l: 0}, reasons: []}, o);
const car = (model, w, h, d) => prof({type: 'car_box', cls: 'car_box', input: 'touch', inputs: ['touch'], scale: 1, touchMin: 48, screen: {wDp: w, hDp: h, density: d, pxW: w * d, pxH: h * d, inches: 0}, build: {model}});
const tv = (w, h, d) => prof({type: 'tv', cls: 'googletv', input: 'dpad', inputs: ['dpad'], policy: {dpad: true}, scale: 1, touchMin: 0, safe: {t: 27, r: 48, b: 27, l: 48}, screen: {wDp: w, hDp: h, density: d, pxW: w * d, pxH: h * d, inches: 0}, build: {model: 'Google TV Streamer'}});
const IPH = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
// name, w, h, dpr, touch, mobile, ua, Android profile, lang, every section checked for overflow
const DEV = [
  ['carbox', 1280, 720, 1, true, false, AUA('QCM6125'), car('QCM6125', 1280, 720, 1), 'he', false],
  ['gtv', 960, 540, 2, false, false, AUA('Google TV Streamer', true), tv(960, 540, 2), 'he', false],
  ['iphone', 390, 844, 3, true, true, IPH, null, 'he', true],
  ['iphone-land', 844, 390, 3, true, true, IPH, null, 'he', false],
  ['phone320', 320, 640, 2, true, true, IPH, null, 'he', true],
  ['tablet', 820, 1180, 2, true, true, IPAD, null, 'he', false],
  ['tablet-land', 1180, 820, 2, true, true, IPAD, null, 'he', false],
  ['desktop', 1440, 900, 1, false, false, WIN, null, 'he', false],
  ['desktop-en', 1440, 900, 1, false, false, WIN, null, 'en', false],
];
const TABS = ['general', 'playback', 'accounts', 'data', 'sources', 'stats', 'sleep', 'remote', 'app'];

// in the page: the layout of the column and the section
function layout() {
  const two = document.querySelector('#view .settings-2col'), col = two && two.querySelector(':scope>.chips'), grp = two && two.querySelector(':scope>.setgroup');
  if (!col || !grp) return null;
  const c = col.getBoundingClientRect(), g = grp.getBoundingClientRect(), pills = Array.from(col.querySelectorAll('.chip'));
  const pr = pills.map((p) => p.getBoundingClientRect());
  return {display: getComputedStyle(two).display, pos: getComputedStyle(col).position, dir: getComputedStyle(two).direction,
    c: {l: c.left, r: c.right, t: c.top, b: c.bottom, w: c.width}, g: {l: g.left, r: g.right, t: g.top, w: g.width},
    pills: pills.length, stacked: pr.every((r, i) => !i || r.top >= pr[i - 1].bottom - 1), sameCol: pr.every((r) => Math.abs(r.left - pr[0].left) < 2),
    pressed: (col.querySelector('.chip[aria-pressed="true"]') || {}).textContent || '', W: innerWidth, sw: document.documentElement.scrollWidth};
}
function overflow() {
  const W = innerWidth, bad = [];
  for (const el of document.querySelectorAll('#view *')) {
    const q = el.getBoundingClientRect();
    if (!q.width || !q.height || getComputedStyle(el).visibility === 'hidden' || getComputedStyle(el).position === 'fixed') continue;
    if (el.closest('.row,.hlist,.scroller,svg,[hidden],.sr-only,.skip,.themepick')) continue;
    if (q.right > W + 2 || q.left < -2) { bad.push(el.tagName.toLowerCase() + '.' + String(el.className || '').split(' ')[0] + ' ' + Math.round(q.left) + '..' + Math.round(q.right)); if (bad.length > 3) break; }
  }
  return {sw: document.documentElement.scrollWidth, W, bad};
}

(async () => {
  let launch = null;
  const sc = need('@sparticuz/chromium');
  if (process.env.CHROME_BIN) launch = {executablePath: process.env.CHROME_BIN, headless: true};
  else if (sc) { try { launch = {executablePath: await (sc.default || sc).executablePath(), args: (sc.default || sc).args.filter((a) => a !== '--single-process').concat(['--no-proxy-server']), headless: true}; } catch (e) { launch = null; } }
  if (!launch) { console.log('t_settings_side_2412: browser part SKIPPED (no Chromium; set CHROME_BIN or PW_DIR)'); return done(); }
  const mock = (await import(path.join(ROOT, 'src', 'qa', 'v10', 'mock_tmdb.mjs'))).default;
  const srv = http.createServer((q, r) => {
    const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')));
    if (f.indexOf(WEB) !== 0) { r.writeHead(403); return r.end(); }
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); });
  });
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const b = await pw.chromium.launch(launch);
  try {
    for (const [name, w, h, dpr, touch, mobile, ua, nat, lang, everyTab] of DEV) {
      const ctx = await b.newContext({viewport: {width: w, height: h}, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: touch, userAgent: ua, serviceWorkers: 'block', colorScheme: 'dark'});
      await ctx.addInitScript((lg) => { if (!sessionStorage.getItem('_i')) { sessionStorage.setItem('_i', '1'); localStorage.setItem('bn_cfg', JSON.stringify({lang: lg, tmdb: 'mock-test-key'})); localStorage.setItem('bn_fit_offer', '1'); } }, lang);
      if (nat) {
        await ctx.addInitScript(() => { window.TNAndroid = {postMessage() {}, onmessage: null}; });
        await ctx.addInitScript(SHELL_JS);
        await ctx.addInitScript('window.__tnDevInit=' + JSON.stringify(nat) + ';window.TNAndroidJ={device:function(){return ' + JSON.stringify(JSON.stringify(nat)) + '}};');
        await ctx.addInitScript(DEV_JS);
      }
      await mock(ctx, {raster: true});
      const p = await ctx.newPage(), errs = [];
      p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
      await p.goto(base + '#/settings');
      try { await p.waitForFunction(() => window.TN && TN.view && document.querySelector('#view .settings-2col>.chips'), null, {timeout: 20000}); } catch (e) { errs.push('no settings'); }
      await p.waitForTimeout(1500);
      const L = await p.evaluate(layout), at = name;
      ok(!!L, at + ': the column and the section are drawn');
      if (L) {
        ok(L.display === 'grid', at + ': two panes (' + L.display + ')');
        ok(L.pills === TABS.length && L.stacked && L.sameCol, at + ': nine pills stacked in one column ' + JSON.stringify({n: L.pills, st: L.stacked, col: L.sameCol}));
        const beside = L.dir === 'rtl' ? L.c.l >= L.g.r - 2 : L.c.r <= L.g.l + 2;
        ok(beside, at + ': the column is beside the section at the ' + (L.dir === 'rtl' ? 'right' : 'left') + ' ' + JSON.stringify({c: L.c, g: L.g}));
        ok(L.dir === (lang === 'he' ? 'rtl' : 'ltr'), at + ': direction ' + L.dir);
        ok(Math.abs(L.c.t - L.g.t) < 40, at + ': both start at the same height (' + Math.round(L.c.t) + ' / ' + Math.round(L.g.t) + ')');
        ok(L.pos === 'sticky', at + ': the column is sticky');
        ok(L.g.w >= L.c.w, at + ': the section is the wider pane (' + Math.round(L.g.w) + ' vs ' + Math.round(L.c.w) + ')');
        ok(L.sw <= L.W + 2, at + ': no page wider than the screen (' + L.sw + ' > ' + L.W + ')');
      }
      // sticky: the page scrolls, the column stays in view
      const st = await p.evaluate(async () => {
        const se = document.scrollingElement; se.scrollTop = Math.min(700, se.scrollHeight - innerHeight);
        await new Promise((r) => setTimeout(r, 250));
        const c = document.querySelector('#view .settings-2col>.chips').getBoundingClientRect();
        return {y: se.scrollTop, t: c.top, b: c.bottom, vh: innerHeight};
      });
      if (st.y > 100) ok(st.t >= 0 && st.t < st.vh * 0.5, at + ': after scrolling ' + st.y + ' px the column is still in view (top ' + Math.round(st.t) + ')');
      if (name === 'phone320') {
        const ic = await p.evaluate(() => { const i = document.querySelector('#view .settings-2col>.chips>.chip .setic'); return i ? getComputedStyle(i).display : 'none'; });
        ok(ic === 'block', at + ': under 360 px the pills show icons (' + ic + ')');
      } else if (/iphone|desktop/.test(name)) {
        const ic = await p.evaluate(() => { const i = document.querySelector('#view .settings-2col>.chips>.chip .setic'); return i ? getComputedStyle(i).display : 'none'; });
        ok(ic === 'none', at + ': the pills read as text only, like the photo (' + ic + ')');
      }
      if (everyTab) {
        for (const t of TABS) {
          await p.evaluate((h) => { location.hash = h; }, '#/settings/' + t);
          await p.waitForTimeout(900);
          const o = await p.evaluate(overflow), lt = await p.evaluate(layout);
          ok(o.sw <= o.W + 2 && !o.bad.length, at + ' #/settings/' + t + ': nothing wider than the screen ' + JSON.stringify(o));
          ok(lt && lt.display === 'grid' && (lt.dir === 'rtl' ? lt.c.l >= lt.g.r - 2 : lt.c.r <= lt.g.l + 2), at + ' #/settings/' + t + ': still two panes');
        }
      }
      // deep link to a section
      await p.evaluate(() => { location.hash = '#/settings/remote'; });
      await p.waitForTimeout(900);
      const dl = await p.evaluate(() => { const on = document.querySelector('#view .settings-2col>.chips>.chip[aria-pressed="true"]'), all = Array.from(document.querySelectorAll('#view .settings-2col>.chips>.chip')); return all.indexOf(on); });
      ok(dl === TABS.indexOf('remote'), at + ': #/settings/remote opens Phone remote (' + dl + ')');
      if (name === 'gtv') {       // a cold start on a deep link: the remote's first focus is the open section, and it stays open
        const q = await ctx.newPage();
        await q.goto(base + '#/settings/sleep');
        await q.waitForFunction(() => window.TN && TN.view && document.querySelector('#view .settings-2col>.chips'), null, {timeout: 20000}).catch(() => {});
        await q.waitForTimeout(2200);
        const c = await q.evaluate(() => { const all = Array.from(document.querySelectorAll('#view .settings-2col>.chips>.chip')); return {f: all.indexOf(document.activeElement), on: all.findIndex((x) => x.getAttribute('aria-pressed') === 'true'), hash: location.hash}; });
        ok(c.f === TABS.indexOf('sleep') && c.on === c.f && /sleep$/.test(c.hash), 'gtv: a cold start on #/settings/sleep focuses and keeps that section ' + JSON.stringify(c));
        await q.close();
      }
      // the remote path on the TV
      if (name === 'gtv') {
        await p.evaluate(() => { location.hash = '#/settings'; });
        await p.waitForTimeout(1200);
        const foc = () => p.evaluate(() => { const a = document.activeElement, all = Array.from(document.querySelectorAll('#view .settings-2col>.chips>.chip')); return {pill: all.indexOf(a), inGroup: !!(a && a.closest('#view .setgroup')), hash: location.hash, pressed: all.findIndex((x) => x.getAttribute('aria-pressed') === 'true')}; });
        let f = await foc();
        if (f.pill < 0) { await p.evaluate(() => document.querySelector('#view .settings-2col>.chips>.chip').focus()); f = await foc(); }
        ok(f.pill === 0, 'gtv: the first focus is the open section (General) (' + JSON.stringify(f) + ')');
        await p.keyboard.press('ArrowUp'); await p.waitForTimeout(150);
        f = await foc();
        ok(f.pill === 0, 'gtv: Up at the top of the column stays there ' + JSON.stringify(f));
        await p.keyboard.press('ArrowDown'); await p.waitForTimeout(150);
        f = await foc();
        ok(f.pill === 1 && f.pressed === 0, 'gtv: Down moves inside the column ' + JSON.stringify(f));
        await p.waitForTimeout(900);
        f = await foc();
        ok(f.pill === 1 && f.pressed === 1 && /#\/settings\/playback$/.test(f.hash), 'gtv: resting on a section opens it, the focus stays on its pill ' + JSON.stringify(f));
        for (let i = 0; i < 9; i++) { await p.keyboard.press('ArrowDown'); await p.waitForTimeout(90); }
        f = await foc();
        ok(f.pill === TABS.length - 1, 'gtv: Down at the end of the column stays on the last section ' + JSON.stringify(f));
        await p.waitForTimeout(1300);
        await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(300);
        f = await foc();
        ok(f.inGroup, 'gtv: Left (towards the section) enters it ' + JSON.stringify(f));
        await p.keyboard.press('ArrowDown'); await p.waitForTimeout(300);
        await p.keyboard.press('Escape'); await p.waitForTimeout(300);
        f = await foc();
        ok(f.pill === f.pressed && f.pill === TABS.length - 1 && /#\/settings\/app$/.test(f.hash), 'gtv: Back inside the section returns to its pill ' + JSON.stringify(f));
        await p.evaluate(() => { location.hash = '#/settings/general'; }); await p.waitForTimeout(1200);
        await p.evaluate(() => document.querySelector('#view .settings-2col>.chips>.chip').focus());
        await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(300);
        await p.evaluate(() => window.TNBack && TNBack()); await p.waitForTimeout(300);
        f = await foc();
        ok(f.pill === 0, 'gtv: the app\'s Back (TNBack) inside the section returns to the column too ' + JSON.stringify(f));
      }
      ok(!errs.length, at + ': no page errors ' + JSON.stringify(errs));
      await ctx.close();
    }
  } finally {
    await b.close();
    srv.close();
  }
  done();
})().catch((e) => { console.log('t_settings_side_2412 FAILED', e && e.stack); process.exit(1); });
