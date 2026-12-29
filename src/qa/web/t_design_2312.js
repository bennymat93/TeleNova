'use strict';
// node t_design_2312.js - 23/12 design pass (owner: "raise the style by several levels: 3D, shading, clear separation
// between the parts"): the depth layer at the end of web/v10.css.
//   static: the tokens exist (elevation 1-4, rim, radii, glow, selected tint, touch size); the cheap paths (lite =
//           every TV shell, car boxes, Fire TV, Partner, data saver; reduced motion; reduced transparency) drop the
//           heavy effects; blur behind things only behind @supports and never on lite; the 3D lean only on capable
//           pointers; a TV row carries no blurred shadow on a poster that has no focus; the app.js wiring
//   full depth (owner 23/12): the Google TV Streamer / KM6 Deluxe presets are not lite (one soft shadow under a resting
//           poster, the deep lift on the focused one, transform-only motion, never a backdrop blur on a TV), lite again
//           on 2 GB / data saver; Partner, Fire TV, other boxes, car boxes stay lite
//   browser (headless Chromium, mock TMDb, no network): a Google TV, a car head unit, a CarPlay strip at 0.8, an iPhone,
//           a computer - the tokens are live, nothing is wider than the screen, the focus is visible (remote / Tab),
//           every touch control in the car and on the phone is >= 44 px on the real screen, the selected chip reads
//           (WCAG AA), reduced motion stops the lift. SKIPPED (exit 0) without playwright-core / a Chromium.
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const css = fs.readFileSync(path.join(WEB, 'v10.css'), 'utf8');
const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
const i0 = css.indexOf('23/12 DEPTH');
ok(i0 > 0, 'v10.css has the 23/12 depth layer');
const D = css.slice(i0).replace(/\/\*[\s\S]*?\*\//g, '');
// one rule body by its exact selector (first match)
const body = (sel) => { const i = D.indexOf(sel + '{'); if (i < 0) return ''; return D.slice(i + sel.length + 1, D.indexOf('}', i)); };

// ---- tokens
const root = body('html[data-ui="v10"]');
for (const t of ['--dp-1', '--dp-2', '--dp-3', '--dp-4', '--dp-in', '--dp-hi', '--dp-edge', '--dp-face', '--dp-gloss', '--dp-glow', '--dp-sel', '--dp-scrim', '--dp-glass',
  '--dp-blur', '--dp-lift', '--dp-press', '--dp-tt', '--dp-r-s', '--dp-r', '--dp-r-l']) ok(new RegExp(t + ':').test(root), 'token ' + t + ' on html[data-ui="v10"]');
ok(/--dp-r-s:\.625rem;--dp-r:\.75rem;--dp-r-l:1rem/.test(body('html[data-ui="v10"][data-shell="tv"]')), 'TV radii in rem of the 1920 canvas');
ok(/--dp-1:var\(--e1\);--dp-2:var\(--e2\);--dp-3:var\(--e3\);--dp-4:var\(--e4\)/.test(body('html[data-ui="v10"][data-theme-pack]')), 'a theme pack uses its own --e1..--e4 (its colour of shadow)');
ok(/--dp-hi:rgba\(255,255,255,\.95\)/.test(body('html[data-ui="v10"]:not([data-theme-pack])[data-theme="light"]')), 'Kav light has its own (lighter) depth');
ok(D.indexOf('@media (prefers-color-scheme:light){html[data-ui="v10"]:not([data-theme-pack]):not([data-theme="dark"])') >= 0, 'Kav light by the system too');

// ---- cheap paths
const lite = body('html[data-ui="v10"].lite');
ok(/--dp-blur:none/.test(lite), 'lite: no blur behind anything');
for (const k of ['--dp-1', '--dp-2', '--dp-3', '--dp-4']) {
  const m = new RegExp(k + ':([^;]+)').exec(lite);
  const v = m ? m[1] : '';
  ok(v && v.split(/,(?![^(]*\))/).length === 1, 'lite ' + k + ' is one shadow layer (' + v + ')');
  const blur = /\S+\s+\S+\s+(\d+)px/.exec(v);
  ok(blur && Number(blur[1]) <= 18, 'lite ' + k + ' blur <= 18 px');
}
ok(/box-shadow:inset 0 0 0 1px var\(--dp-edge\)/.test(body('html[data-ui="v10"].lite .card .img')), 'lite: an unfocused poster has a rim only (no blurred shadow: 60 fps rows)');
ok(/display:none/.test(body('html[data-ui="v10"].lite .card .img::before,html[data-ui="v10"] .card .img.noimg::before,html[data-ui="v10"] .card.skel .img::before')), 'lite: no gloss layer on posters');
ok(/--dp-lift:0px;--dp-press:1;--dp-t:0ms/.test(body('html[data-ui="v10"].reduce-motion')), 'reduced motion (the app switch): no lift, no press, no transition');
ok(/@media \(prefers-reduced-motion:reduce\)\{html\[data-ui="v10"\]\{--dp-lift:0px;--dp-press:1;--dp-t:0ms\}\}/.test(D), 'reduced motion (the system): the same');
ok(/@media \(prefers-reduced-transparency:reduce\)\{html\[data-ui="v10"\]\{--dp-blur:none/.test(D), 'reduced transparency: solid glass');
// every backdrop-filter of the layer sits inside @supports and excludes lite
{
  // (28/12: "backdrop-filter:none" - the cheap path that takes a blur away, e.g. the score chip on the TV / lite - is no blur)
  const re = /[{;](?:-webkit-)?backdrop-filter:(?!none)/g; let m, bad = 0, cnt = 0;
  while ((m = re.exec(D))) {
    cnt++;
    const before = D.slice(0, m.index), sup = before.lastIndexOf('@supports'), close = before.lastIndexOf('\n}');
    const own = D.lastIndexOf('{', m.index + 1), selStart = Math.max(D.lastIndexOf('}', own), D.lastIndexOf('{', own - 1)) + 1, sel = D.slice(selStart, own);
    if (sup < 0 || close > sup || !/:not\(\.lite\)/.test(sel)) bad++;
  }
  ok(cnt >= 2 && bad === 0, 'backdrop-filter only behind @supports and never on lite (' + cnt + ', bad ' + bad + ')');
}
// the 3D lean: a capable pointer only, not lite, not reduced motion
{
  const i = D.indexOf('perspective(');
  const head = D.slice(D.lastIndexOf('@media', i), i);
  ok(i > 0 && /hover:hover/.test(head) && /pointer:fine/.test(head) && /prefers-reduced-motion:no-preference/.test(head) && /:not\(\.lite\):not\(\.reduce-motion\)/.test(head), 'perspective only for a mouse, not lite, not reduced motion');
  ok(D.split('perspective(').length === 3, 'perspective appears in that one rule only');
}
// TV: a blurred shadow only on the focused poster
ok(/box-shadow:0 \.75rem 2rem/.test(body('html[data-ui="v10"][data-shell="tv"] .card:focus .img')), 'TV: the focused poster is lifted by a shadow');
ok(!/html\[data-ui="v10"\]\[data-shell="tv"\] \.card \.img\{/.test(D), 'TV: no shadow rule for every poster of a row');
// TV full depth (23/12, owner: "Full depth" for the Google TV Streamer / KM6 Deluxe = a TV shell without html.lite)
{
  const rest = body('html[data-ui="v10"][data-shell="tv"]:not(.lite) .card .img');
  const sh = (/box-shadow:([^;]+)/.exec(rest) || [])[1] || '';
  ok(sh === 'var(--dp-rest),inset 0 0 0 1px var(--dp-edge)', 'full-depth TV: a resting poster = one soft layer + the rim (' + sh + ')');
  const tv = /html\[data-ui="v10"\]\[data-shell="tv"\]\{--dp-rest:([^;}]+)/.exec(D);
  ok(tv && tv[1].split(/,(?![^(]*\))/).length === 1 && Number((/\S+\s+\S+\s+([\d.]+)rem/.exec(tv[1]) || [])[1]) <= 1, 'full-depth TV: --dp-rest is one layer, blur <= 1rem (' + (tv && tv[1]) + ')');
  ok(/transition:transform var\(--dp-t\)/.test(rest) && !/box-shadow var/.test(rest), 'full-depth TV: a poster animates transform only (the shadow swaps at once: no repaint of a blur per frame)');
  const foc = body('html[data-ui="v10"][data-shell="tv"]:not(.lite) .card:focus .img');
  ok(/box-shadow:0 1rem 2\.5rem/.test(foc) && foc.split(/,(?![^(]*\))/).length === 3, 'full-depth TV: the focused poster carries the deep two-layer lift + rim');
  ok(/@media \(prefers-reduced-motion:reduce\)\{html\[data-ui="v10"\]\[data-shell="tv"\] \.card,html\[data-ui="v10"\]\[data-shell="tv"\] \.card \.img/.test(D), 'TV + reduced motion: the poster grows at once (no transition)');
  // no backdrop-filter on the TV shell at all (a full-screen blur over a scrolling page / a playing video)
  const re = /[{;](?:-webkit-)?backdrop-filter:(?!none)/g; let m, bad = 0;
  while ((m = re.exec(D))) { const own = D.lastIndexOf('{', m.index + 1), sel = D.slice(Math.max(D.lastIndexOf('}', own), D.lastIndexOf('{', own - 1)) + 1, own); if (sel.split(',').some((x) => !/:not\(\[data-shell="tv"\]\)/.test(x))) bad++; }
  ok(bad === 0, 'no backdrop-filter selector of the layer reaches the TV shell (' + bad + ')');
}
// old engines: max() behind @supports, a plain fallback first
ok(/--ctl:56px;--ctl-s:48px;--dp-tt:56px/.test(D) && /@supports \(width:max\(1px,2px\)\)\{\s*html\[data-ui="v10"\]:root\[data-screen~="car"\]/.test(D), 'car sizes: a plain value, then max() behind @supports');
// app.js wiring
ok(/matchMedia\('\(pointer: coarse\)'\)\.matches && !matchMedia\('\(any-pointer: fine\)'\)\.matches\) setInput\('touch'\)/.test(app), 'app.js: a touch-only screen starts in touch mode (no mouse-only row arrows before the first touch)');
ok(/\(V10 \? h : view\)\.append\(p\)/.test(app), 'app.js: the V10 title card holds the plot');

// ---------------------------------------------------------------- the browser part
function need(name) {
  const dirs = [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean);
  for (const d of dirs) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } }
  try { return require(name); } catch (e) { return null; }
}
const done = () => { console.log(fails ? 't_design_2312 FAILED (' + fails + ' of ' + n + ')' : 't_design_2312 OK (' + n + ' checks)'); process.exit(fails ? 1 : 0); };
const pw = need('playwright-core');
if (!pw) { console.log('t_design_2312: browser part SKIPPED (no playwright-core; set PW_DIR)'); done(); }

const SHELL_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'shell.js'), 'utf8');
const DEV_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'device.js'), 'utf8');
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm'};
const AUA = (m, tv) => 'Mozilla/5.0 (Linux; Android 12; ' + m + ') AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' + (tv ? ' Android TV' : '') + ' TeleNovaApp/11.15 BNStream/11.15';
const prof = (o) => Object.assign({v: 1, confidence: 1, folded: false, policy: {dpad: false}, safe: {t: 0, r: 0, b: 0, l: 0}, insets: {t: 0, r: 0, b: 0, l: 0}, reasons: []}, o);
const car = (model, w, h, d) => prof({type: 'car_box', cls: 'car_box', input: 'touch', inputs: ['touch'], scale: 1, touchMin: 48, screen: {wDp: w, hDp: h, density: d, pxW: w * d, pxH: h * d, inches: 0}, build: {model}});
const tv = (w, h, d) => prof({type: 'tv', cls: 'googletv', input: 'dpad', inputs: ['dpad'], policy: {dpad: true}, scale: 1, touchMin: 0, safe: {t: 27, r: 48, b: 27, l: 48}, screen: {wDp: w, hDp: h, density: d, pxW: w * d, pxH: h * d, inches: 0}, build: {model: 'Google TV Streamer'}});
// name, w, h, dpr, touch, mobile, ua, Android profile, touch targets checked
const DEV = [
  ['gtv', 960, 540, 2, false, false, AUA('Google TV Streamer', true), tv(960, 540, 2), false],
  ['car1280', 1280, 720, 1, true, false, AUA('QCM6125'), car('QCM6125', 1280, 720, 1), true],
  ['carstrip', 1280, 480, 1.5, true, false, AUA('TBOX'), car('TBOX', 1280, 480, 1.5), true],
  ['iphone', 390, 844, 3, true, true, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1', null, true],
  ['desktop', 1440, 900, 1, false, false, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', null, false],
];
const ROUTES = ['', 'title/movie/1003', 'live', 'settings'];

// in the page: controls under 44 px on the real screen (getBoundingClientRect already counts the CSS zoom)
function smallTargets() {
  const sel = 'button, a[href], input:not([type=hidden]), select, [role=button], [role=tab], [role=switch], [role=radio], summary';
  const bad = [];
  for (const el of document.querySelectorAll(sel)) {
    if ((el.closest('.card') && !el.matches('.cat-fav')) || el.matches('.card, .sr, .skip, input[type=checkbox]:not(.switch), input[type=radio]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    const hit = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)));
    if (!hit || (hit !== el && !el.contains(hit) && !hit.contains(el))) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || (el.tagName === 'A' && cs.display === 'inline')) continue;
    if (Math.min(r.width, r.height) < 43.5) bad.push(el.tagName.toLowerCase() + '.' + String(el.className || '').trim().split(/\s+/).slice(0, 2).join('.') + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    if (bad.length > 5) break;
  }
  return bad;
}
// in the page: the contrast of an element's text over the colour that is really under it (alpha layers composited)
function contrastOf(el) {
  const rgba = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s) || [0, '0,0,0,0']; const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const layers = [];
  for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break; }
  let bg = [0, 0, 0];
  for (let i = layers.length - 1; i >= 0; i--) { const c = layers[i]; bg = [0, 1, 2].map((k) => c[k] * c[3] + bg[k] * (1 - c[3])); }
  const fg = rgba(getComputedStyle(el).color);
  const L = (c) => { const v = c.slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const a = L(fg), b = L(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

(async () => {
  let launch = null;
  const sc = need('@sparticuz/chromium');
  if (process.env.CHROME_BIN) launch = {executablePath: process.env.CHROME_BIN, headless: true};
  else if (sc) { try { launch = {executablePath: await (sc.default || sc).executablePath(), args: (sc.default || sc).args.filter((a) => a !== '--single-process').concat(['--no-proxy-server']), headless: true}; } catch (e) { launch = null; } }
  if (!launch) { console.log('t_design_2312: browser part SKIPPED (no Chromium; set CHROME_BIN or PW_DIR)'); return done(); }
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
    for (const [name, w, h, dpr, touch, mobile, ua, nat, targets] of DEV) {
      const ctx = await b.newContext({viewport: {width: w, height: h}, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: touch, userAgent: ua, serviceWorkers: 'block', colorScheme: 'dark'});
      await ctx.addInitScript(() => { if (!sessionStorage.getItem('_i')) { sessionStorage.setItem('_i', '1'); localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: 'mock-test-key'})); localStorage.setItem('bn_fit_offer', '1'); } });
      if (nat) {
        await ctx.addInitScript(() => { window.TNAndroid = {postMessage() {}, onmessage: null}; });
        await ctx.addInitScript(SHELL_JS);
        await ctx.addInitScript('window.__tnDevInit=' + JSON.stringify(nat) + ';window.TNAndroidJ={device:function(){return ' + JSON.stringify(JSON.stringify(nat)) + '}};');
        await ctx.addInitScript(DEV_JS);
      }
      await mock(ctx, {raster: true});
      for (const r of ROUTES) {
        const p = await ctx.newPage(), errs = [], at = name + ' #/' + r;
        p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
        await p.goto(base + '#/' + r);
        try { await p.waitForFunction(() => window.TN && TN.view && document.documentElement.getAttribute('data-ui') === 'v10', null, {timeout: 20000}); } catch (e) { errs.push('no app'); }
        await p.waitForTimeout(1800);
        const st = await p.evaluate(() => {
          const H = document.documentElement, cs = getComputedStyle(H), W = innerWidth, bad = [];
          for (const el of document.querySelectorAll('body *')) {
            const q = el.getBoundingClientRect();
            if (!q.width || !q.height || getComputedStyle(el).visibility === 'hidden') continue;
            if (el.closest('.row,.chips,.hlist,.tabs,.scroller,.pl-root,.fc-sample,svg,[hidden],.sr-only,#live,.skip,.vpeek')) continue;
            if (getComputedStyle(el).position === 'fixed') continue;
            if (q.right > W + 2 || q.left < -2) { bad.push(el.tagName.toLowerCase() + '.' + String(el.className || '').split(' ')[0] + ' ' + Math.round(q.left) + '..' + Math.round(q.right)); if (bad.length > 3) break; }
          }
          const img = document.querySelector('#view .card:not(:focus) .img:not(.noimg)');
          return {sw: H.scrollWidth, W, bad, shell: H.getAttribute('data-shell'), lite: H.classList.contains('lite'), dp2: cs.getPropertyValue('--dp-2').trim(), tt: cs.getPropertyValue('--dp-tt').trim(),
            imgShadow: img ? getComputedStyle(img).boxShadow : null, input: H.getAttribute('data-input')};
        });
        ok(!errs.length, at + ': no page errors ' + JSON.stringify(errs));
        ok(!!st.dp2, at + ': the depth tokens are live');
        ok(st.sw <= st.W + 2, at + ': page no wider than the screen (' + st.sw + ' > ' + st.W + ')');
        ok(!st.bad.length, at + ': nothing outside the screen ' + JSON.stringify(st.bad));
        if (name === 'gtv') ok(!st.lite, at + ': the Google TV Streamer gets the full depth (no html.lite)');
        if (name === 'gtv' && st.imgShadow) ok(st.imgShadow.split(/,(?![^(]*\))/).filter((x) => !/inset/.test(x)).length === 1, at + ': full depth - a poster without focus has one soft shadow (' + st.imgShadow + ')');
        if (/car/.test(name)) ok(st.lite, at + ': a car box stays lite');
        if (st.lite && st.imgShadow) ok(st.imgShadow.split(/,(?![^(]*\))/).every((s) => /inset/.test(s)), at + ': lite - a poster without focus has no blurred shadow (' + st.imgShadow + ')');
        if (touch && r === '') ok(st.input === 'touch', at + ': a touch screen starts in touch mode (' + st.input + ')');
        if (targets) { const small = await p.evaluate(smallTargets); ok(!small.length, at + ': every touch control >= 44 px on the real screen ' + JSON.stringify(small)); }
        if (targets && r === '') {
          // the seek bar is a thin line with a taller touch strip (::after)
          const pl = await p.evaluate(async () => {
            const P = await TN.provider('player'); await P.open({url: location.origin + '/none.mp4', title: 'x', resumeKey: 'movie:1'});
            await new Promise((ok2) => setTimeout(ok2, 900));
            const s = document.querySelector('.pl-root .pl-seek'); if (!s) return null;
            const q = s.getBoundingClientRect(), a = getComputedStyle(s, '::after'), z = q.height / (s.offsetHeight || 1);
            return (s.offsetHeight - (parseFloat(a.top) || 0) - (parseFloat(a.bottom) || 0)) * z;
          }).catch(() => null);
          if (pl !== null) ok(pl >= 43.5, at + ': the seek bar can be touched over >= 44 px (' + Math.round(pl) + ')');
        }
        if (r === 'live') {
          const c = await p.evaluate('(() => { const el = document.querySelector(\'#view .chip.on, #view .chip[aria-pressed="true"]\'); if (!el) return null; el.blur(); return (' + contrastOf.toString() + ')(el); })()');
          if (c !== null) ok(c >= 4.5, at + ': the selected chip text reads (contrast ' + (c && c.toFixed(2)) + ')');
        }
        if (r === 'title/movie/1003') {
          const t = await p.evaluate(() => { const c = document.querySelector('.hero.vtitle'), pf = document.querySelector('.plotfull'); return {card: !!c, inCard: !!(c && pf && c.contains(pf)), sh: c ? getComputedStyle(c).boxShadow : '', cine: !!(c && c.classList.contains('cine-title') && document.documentElement.getAttribute('data-cine') === 'title' && document.querySelector('#cine .cine-pic img'))}; });
          ok(t.card && t.inCard, at + ': the plot is inside the title card');
          // 29/12 (owner: a far more realistic look): the title stands on its own wide picture (cinema.js) instead of a raised card
          ok(t.cine || (t.sh && t.sh !== 'none'), at + ': the title stands on its picture, or on a raised card');
        }
        // focus is visible: the remote on a TV, Tab on a computer
        if (name === 'gtv' && r === '') {
          await p.keyboard.press('ArrowDown'); await p.waitForTimeout(300);
          const f = await p.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return null; const cs = getComputedStyle(a); return {tag: a.className, ow: parseFloat(cs.outlineWidth) || 0, os: cs.outlineStyle, sh: cs.boxShadow, bg: cs.backgroundColor}; });
          ok(f && ((f.ow >= 2 && f.os !== 'none') || (f.sh && f.sh !== 'none')), at + ': the remote focus is visible ' + JSON.stringify(f));
        }
        if (name === 'desktop' && r === 'settings') {
          for (let i = 0; i < 6; i++) await p.keyboard.press('Tab');
          const f = await p.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return null; const cs = getComputedStyle(a); return {tag: a.tagName, ow: parseFloat(cs.outlineWidth) || 0, os: cs.outlineStyle, sh: cs.boxShadow, bg: cs.backgroundColor}; });
          ok(f && ((f.ow >= 2 && f.os !== 'none') || (f.sh && f.sh !== 'none')), at + ': the keyboard focus is visible ' + JSON.stringify(f));
        }
        await p.close();
      }
      await ctx.close();
    }
    // full depth on the TV boxes: lite again on 2 GB / data saver; the other TV presets stay lite; reduced motion keeps
    // the look and stops the motion only
    {
      const TVS = [
        ['gtv 2 GB', AUA('Google TV Streamer', true), 'Google TV Streamer', {mem: 2}, true],
        ['gtv data saver', AUA('Google TV Streamer', true), 'Google TV Streamer', {save: true}, true],
        ['gtv reduced motion', AUA('Google TV Streamer', true), 'Google TV Streamer', {rm: true}, false],
        ['km6', AUA('KM6 Deluxe', true), 'KM6 Deluxe', {mem: 4}, false],
        ['partner', AUA('UZW4054PTN', true), 'UZW4054PTN', {mem: 8}, true],
        ['firetv', 'Mozilla/5.0 (Linux; Android 9; AFTSSS Build/PS7633) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36', null, {}, true],
        ['other box', AUA('X96', true), 'X96', {mem: 4}, true],
      ];
      for (const [name, ua, model, o, wantLite] of TVS) {
        const ctx = await b.newContext({viewport: {width: 960, height: 540}, deviceScaleFactor: 2, userAgent: ua, serviceWorkers: 'block', colorScheme: 'dark', reducedMotion: o.rm ? 'reduce' : 'no-preference'});
        await ctx.addInitScript((x) => {
          if (!sessionStorage.getItem('_i')) { sessionStorage.setItem('_i', '1'); localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: 'mock-test-key'})); localStorage.setItem('bn_fit_offer', '1'); }
          if (x.mem) Object.defineProperty(Navigator.prototype, 'deviceMemory', {configurable: true, get: () => x.mem});
          if (x.save) Object.defineProperty(Navigator.prototype, 'connection', {configurable: true, get: () => ({saveData: true, effectiveType: '4g', addEventListener() {}})});
        }, o);
        if (model) {
          const nat = tv(960, 540, 2); nat.build = {model}; if (model !== 'Google TV Streamer') nat.cls = 'androidtv';
          await ctx.addInitScript(() => { window.TNAndroid = {postMessage() {}, onmessage: null}; });
          await ctx.addInitScript(SHELL_JS);
          await ctx.addInitScript('window.__tnDevInit=' + JSON.stringify(nat) + ';window.TNAndroidJ={device:function(){return ' + JSON.stringify(JSON.stringify(nat)) + '}};');
          await ctx.addInitScript(DEV_JS);
        }
        await mock(ctx, {raster: true});
        const p = await ctx.newPage(), errs = [];
        p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
        await p.goto(base + '#/');
        try { await p.waitForFunction(() => window.TN && TN.view && document.documentElement.getAttribute('data-ui') === 'v10', null, {timeout: 20000}); } catch (e) { errs.push('no app'); }
        await p.waitForTimeout(1500);
        const st = await p.evaluate(() => {
          const H = document.documentElement, cs = getComputedStyle(H), img = document.querySelector('#view .card:not(:focus) .img');
          const m = document.querySelector('.modal') || document.body;
          return {shell: H.getAttribute('data-shell'), preset: H.getAttribute('data-preset'), lite: H.classList.contains('lite'), t: cs.getPropertyValue('--dp-t').trim(),
            tr: img ? getComputedStyle(img).transitionProperty : '', bd: getComputedStyle(m).backdropFilter || getComputedStyle(m).webkitBackdropFilter || 'none'};
        });
        const at = 'TV ' + name + ' (' + st.preset + ')';
        ok(!errs.length, at + ': no page errors ' + JSON.stringify(errs));
        ok(st.shell === 'tv', at + ': the TV shell');
        ok(st.lite === wantLite, at + ': lite ' + st.lite + ', want ' + wantLite);
        if (o.rm) ok(st.t === '0ms' && (st.tr === 'none' || st.tr === 'all'), at + ': reduced motion - no transition (' + st.t + ', ' + st.tr + ')');
        if (!wantLite && !o.rm) ok(st.tr === 'transform', at + ': a poster animates transform only (' + st.tr + ')');
        ok(st.bd === 'none', at + ': no backdrop blur on the TV shell (' + st.bd + ')');
        await ctx.close();
      }
    }
    // reduced motion: no lift
    {
      const ctx = await b.newContext({viewport: {width: 1440, height: 900}, reducedMotion: 'reduce', serviceWorkers: 'block'});
      await mock(ctx, {raster: true});
      const p = await ctx.newPage();
      await p.goto(base + '#/');
      await p.waitForFunction(() => window.TN && TN.view, null, {timeout: 20000}).catch(() => 0);
      const v = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dp-lift').trim());
      ok(v === '0px', 'reduced motion: --dp-lift is 0px (' + v + ')');
      await ctx.close();
    }
  } finally { await b.close(); srv.close(); }
  done();
})().catch((e) => { console.log('FAIL t_design_2312 crashed: ' + (e && e.stack || e)); process.exit(1); });
