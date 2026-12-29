'use strict';
// node t_design_2812.js - 28/12 quality pass (owner: "a thorough quality upgrade; a realistic look"): the realism layer at
// the end of web/v10.css and the picture code of web/app.js (picFit / backFit / picShown / ambMix / ambient / grain).
//   static: the tokens (catch-light rim, spring, artwork colour, lift time); the spring's linear() only behind @supports
//           with a cubic-bezier before it; lite / reduced motion / the TV keep the cheap paths (no grain, no tint, no
//           fade, no lift on lite; no fade / spring / settle with reduced motion; no grain and no backdrop blur on the
//           TV, the lift by transform only); the score chip's blur gone on the TV / lite; the app.js wiring
//   browser (headless Chromium, mock TMDb with CORS, no network): an iPhone, an iPad, a computer, a computer with data
//           saver, a Google TV (full depth), a CarPlay box (lite) and reduced motion - every poster at the TMDb size
//           its box draws (never upscaled past 15 %, never two sizes too large), backdrops w1280 / original by width
//           (never the original on a TV / lite / data saver), the title card lit by the poster's colour (a dim light:
//           the title still reads), the decoded picture fades in (not on lite / reduced motion), the TV's focused card
//           lifts on transform only, grain only where it is cheap. SKIPPED (exit 0) without playwright-core / a Chromium.
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const css = fs.readFileSync(path.join(WEB, 'v10.css'), 'utf8');
const style = fs.readFileSync(path.join(WEB, 'style.css'), 'utf8');
const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
const i0 = css.indexOf('28/12 REALISM');
ok(i0 > 0, 'v10.css has the 28/12 realism layer');
const L = css.slice(i0).replace(/\/\*[\s\S]*?\*\//g, '');
const body = (sel) => { const i = L.indexOf(sel + '{'); if (i < 0) return ''; return L.slice(i + sel.length + 1, L.indexOf('}', i)); };
// every rule of the layer: [selector, declarations] (@media / @supports unwrapped)
const rules = [];
L.replace(/@(?:media|supports)[^{]*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g, '$1').replace(/([^{}]+)\{([^{}]*)\}/g, (a, s, d) => { rules.push([s.trim(), d]); return ''; });
ok(rules.length > 40, 'the layer has its rules (' + rules.length + ')');

// ---- tokens
const root = body('html[data-ui="v10"]');
for (const t of ['--rl-rim', '--rl-spring', '--rl-out', '--rl-t', '--amb-rgb', '--rl-amb-a']) ok(new RegExp(t + ':').test(root), 'token ' + t + ' on html[data-ui="v10"]');
ok(/--rl-rim:inset 0 1px 0 rgba\(255,255,255,\.\d+\)/.test(root), 'the catch-light rim is a 1 px inset line (no blur)');
ok(/--amb-rgb:11,13,18/.test(root), 'without a sampled colour the scrim keeps the house colour (11,13,18)');
ok(/--rl-spring:cubic-bezier\(/.test(root), 'the spring has a cubic-bezier for old engines');
ok(/@supports \(transition-timing-function:linear\(0,1\)\)\{\s*html\[data-ui="v10"\]\{--rl-spring:linear\(0,[^)]*,1\)\}/.test(L), 'the linear() spring only behind @supports, ending at 1');
ok(/--rl-rim:inset 0 1px 0 var\(--rim-c/.test(body('html[data-ui="v10"][data-theme-pack]')), 'a theme pack uses its own rim colour');
ok(/--rl-t:0ms/.test(body('html[data-ui="v10"].reduce-motion')) && /@media \(prefers-reduced-motion:reduce\)\{html\[data-ui="v10"\]\{--rl-t:0ms\}\}/.test(L), 'reduced motion (switch + system): no lift time');
ok(/@keyframes tnpicin\{from\{opacity:[.\d]+\}\}/.test(style), 'style.css has the fade-in keyframes (v10.css holds no @keyframes: t_v10.js selectors)');

// ---- cheap paths
const sels = (re) => rules.filter(([s, d]) => re.test(d)).map(([s]) => s);
{
  const g = sels(/var\(--rl-grain/);
  ok(g.length >= 3 && g.every((s) => s.split(',').every((x) => /:not\(\.lite\)/.test(x))), 'grain never on lite (' + g.length + ' rules)');
  const a = sels(/--amb-rgb\)|var\(--amb-rgb/).filter((s) => !/^html\[data-ui="v10"\](\[data-theme="light"\])?$/.test(s));
  ok(a.length >= 3 && a.every((s) => s.split(',').every((x) => /:not\(\.lite\)/.test(x))), 'the artwork tint never on lite (' + a.length + ' rules)');
  const f = rules.filter(([s, d]) => /animation:tnpicin/.test(d)).map(([s]) => s);
  ok(f.length === 1 && f[0].split(',').every((x) => /:not\(\.lite\)/.test(x)), 'the fade-in never on lite');
  ok(rules.some(([s, d]) => /\.reduce-motion \.card \.img\.pic-in/.test(s) && /animation:none/.test(d)) && /@media \(prefers-reduced-motion:reduce\)\{html\[data-ui="v10"\] \.card \.img\.pic-in[^{]*\{-webkit-animation:none;animation:none\}\}/.test(L), 'reduced motion: no fade (switch + system)');
  const lift = rules.filter(([s, d]) => /\.card:focus$/.test(s) && /transform:translateY/.test(d));
  ok(lift.length === 1 && /\[data-shell="tv"\]:not\(\.lite\)/.test(lift[0][0]) && /scale\(1\.0\d\)/.test(lift[0][1]), 'the TV focus lift: full depth only, up and a little larger');
  const tr = body('html[data-ui="v10"][data-shell="tv"]:not(.lite) .card');
  ok(/transition:transform var\(--rl-t\) var\(--rl-spring\)/.test(tr) && !/box-shadow|all/.test(tr), 'the TV card animates transform only, on the spring');
  ok(/transition:none/.test(body('html[data-ui="v10"][data-shell="tv"]:not(.lite).reduce-motion .card')) && /@media \(prefers-reduced-motion:reduce\)\{html\[data-ui="v10"\]\[data-shell="tv"\]:not\(\.lite\) \.card\{-webkit-transition:none;transition:none\}\}/.test(L), 'TV + reduced motion: the card does not animate');
  ok(/box-shadow:inset 0 0 0 1px var\(--dp-edge\),var\(--rl-rim\)/.test(body('html[data-ui="v10"].lite .card .img')), 'lite poster: the hairline + the catch-light only (both inset, no blur)');
  const tvRest = body('html[data-ui="v10"][data-shell="tv"]:not(.lite) .card .img');
  ok(/box-shadow:var\(--dp-rest\),inset 0 0 0 1px var\(--dp-edge\),var\(--rl-rim\)/.test(tvRest), 'full-depth TV poster: still one soft layer (+ the inset rim)');
  ok(/backdrop-filter:none/.test(body('html[data-ui="v10"][data-shell="tv"] .card .img .rate,html[data-ui="v10"].lite .card .img .rate')), 'the score chip has no blur behind it on the TV / lite');
  // no blur of the layer at all (its only backdrop-filter takes one away), no perspective, no filter
  ok(!/backdrop-filter:(?!none)/.test(L) && !/perspective\(|[{;]filter:/.test(L), 'the layer adds no blur, no perspective, no filter');
  // transitions of the layer: transform / opacity / colours / shadows of small controls only, never "all"
  ok(!/transition:all|transition:[^;}]*\bwidth\b|transition:[^;}]*\bheight\b/.test(L), 'no transition of layout properties');
  ok(/transform:scale\(1\.0\d+\)/.test(body('html[data-ui="v10"]:not(.lite) .hero-bg')) && /transform:none/.test(body('html[data-ui="v10"].reduce-motion .hero-bg')), 'the hero picture settles in (transform), not with reduced motion');
}
// ---- app.js wiring
ok(/function picFit\(u, el, cap\)/.test(app) && /const TMDB_PW = \[92, 154, 185, 342, 500, 780\]/.test(app), 'app.js: picFit over the TMDb poster sizes');
ok(/const list = \[picFit\(u, el\), u\]/.test(app), 'app.js: loadPic asks the fitted size first, the given address as the fallback');
ok(/im\.onload = \(\) => picShown\(im, \(\) => \{ picSeen\(v\);[^\n]*classList\.add\('pic-in'\)/.test(app), 'app.js: a poster shows once decoded, with the fade-in class');
ok(/el\.classList\.remove\('pic-in'\);/.test(app), 'app.js: paint() clears the fade-in of the last picture');
ok(/backFit\(new URL\(v\.backdrop, document\.baseURI\)\.href\)/.test(app) && /ambient\(el, src \|\| o\.poster\)/.test(app), 'app.js: hero() sizes the backdrop and samples the artwork colour');
ok(/hp\.decoding = 'async'/.test(app) && /bg\.decoding = 'async'/.test(app), 'app.js: the hero pictures decode async');
ok(/if \(!V10 \|\| shellName === 'tv' \|\| HTML\.classList\.contains\('lite'\)\) return;/.test(app) && /--rl-grain/.test(app), 'app.js: the grain tile only on a capable non-TV screen');
ok(/pics: \{fit: picFit, back: backFit, amb: ambMix, cap: picCap\}/.test(app), 'app.js: TN.pics for this test');

// ---------------------------------------------------------------- the browser part
function need(name) {
  const dirs = [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean);
  for (const d of dirs) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } }
  try { return require(name); } catch (e) { return null; }
}
const done = () => { console.log(fails ? 't_design_2812 FAILED (' + fails + ' of ' + n + ')' : 't_design_2812 OK (' + n + ' checks)'); process.exit(fails ? 1 : 0); };
const pw = need('playwright-core');
if (!pw) { console.log('t_design_2812: browser part SKIPPED (no playwright-core; set PW_DIR)'); done(); }

const SHELL_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'shell.js'), 'utf8');
const DEV_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'device.js'), 'utf8');
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm'};
const AUA = (m, tv) => 'Mozilla/5.0 (Linux; Android 12; ' + m + ') AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' + (tv ? ' Android TV' : '') + ' TeleNovaApp/11.16 BNStream/11.16';
const prof = (o) => Object.assign({v: 1, confidence: 1, folded: false, policy: {dpad: false}, safe: {t: 0, r: 0, b: 0, l: 0}, insets: {t: 0, r: 0, b: 0, l: 0}, reasons: []}, o);
const car = (model, w, h, d) => prof({type: 'car_box', cls: 'car_box', input: 'touch', inputs: ['touch'], scale: 1, touchMin: 48, screen: {wDp: w, hDp: h, density: d, pxW: w * d, pxH: h * d, inches: 0}, build: {model}});
const tv = (w, h, d) => prof({type: 'tv', cls: 'googletv', input: 'dpad', inputs: ['dpad'], policy: {dpad: true}, scale: 1, touchMin: 0, safe: {t: 27, r: 48, b: 27, l: 48}, screen: {wDp: w, hDp: h, density: d, pxW: w * d, pxH: h * d, inches: 0}, build: {model: 'Google TV Streamer'}});
const IOS = (d) => 'Mozilla/5.0 (' + d + ' OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
// name, w, h, dpr, touch, mobile, ua, Android profile, options
const DEV = [
  ['iphone', 390, 844, 3, true, true, IOS('iPhone; CPU iPhone'), null, {}],
  ['ipad', 820, 1180, 2, true, true, IOS('iPad; CPU'), null, {}],
  ['desktop', 1920, 1080, 1, false, false, WIN, null, {}],
  ['desktop saver', 1920, 1080, 1, false, false, WIN, null, {save: true}],
  ['desktop rm', 1920, 1080, 1, false, false, WIN, null, {rm: true}],
  ['gtv', 960, 540, 2, false, false, AUA('Google TV Streamer', true), tv(960, 540, 2), {}],
  ['carbox', 1280, 480, 1.5, true, false, AUA('TBOX'), car('TBOX', 1280, 480, 1.5), {}],
];
const ROUTES = ['', 'title/tv/1005', 'search/echo'];

// in the page: each TMDb picture on screen, its size and the device pixels its box draws
function picsOnScreen() {
  const out = [], dpr = devicePixelRatio;
  for (const el of document.querySelectorAll('#view .card .img, #view img.hero-poster, #view img.hero-bg')) {
    const u = el.tagName === 'IMG' ? el.currentSrc || el.getAttribute('src') || '' : (/url\("?([^")]+)/.exec(el.style.backgroundImage || '') || [])[1] || '';
    const m = /image\.tmdb\.org\/t\/p\/(\w+)\/([pbc])\d/.exec(u);
    if (!m) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    out.push({cls: String(el.className || el.tagName).split(' ')[0], kind: m[2], size: m[1], need: Math.round(r.width * dpr)});
  }
  return out;
}

(async () => {
  let launch = null;
  const sc = need('@sparticuz/chromium');
  if (process.env.CHROME_BIN) launch = {executablePath: process.env.CHROME_BIN, headless: true};
  else if (sc) { try { launch = {executablePath: await (sc.default || sc).executablePath(), args: (sc.default || sc).args.filter((a) => a !== '--single-process').concat(['--no-proxy-server']), headless: true}; } catch (e) { launch = null; } }
  if (!launch) { console.log('t_design_2812: browser part SKIPPED (no Chromium; set CHROME_BIN or PW_DIR)'); return done(); }
  const mock = (await import(path.join(ROOT, 'src', 'qa', 'v10', 'mock_tmdb.mjs'))).default;
  const srv = http.createServer((q, r) => {
    const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')));
    if (f.indexOf(WEB) !== 0) { r.writeHead(403); return r.end(); }
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); });
  });
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const b = await pw.chromium.launch(launch);
  const PX = {w92: 92, w154: 154, w185: 185, w342: 342, w500: 500, w780: 780, w1280: 1280, original: 3840};
  const TIERS = [92, 154, 185, 342, 500, 780];
  try {
    // ---- TN.pics in a page (a computer): the colour mix and the size choice
    {
      const ctx = await b.newContext({viewport: {width: 1440, height: 900}, serviceWorkers: 'block'});
      await mock(ctx, {raster: true});
      const p = await ctx.newPage();
      await p.goto(base + '#/');
      await p.waitForFunction(() => window.TN && TN.view && TN.pics, null, {timeout: 20000}).catch(() => 0);
      const u = await p.evaluate(() => {
        const P = TN.pics, px = (a) => new Uint8ClampedArray([].concat(...Array.from({length: 40}, () => a)));
        const hsl = (s) => { const [r, g, b] = s.split(',').map((x) => x / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b); return {l: (mx + mn) / 2, d: mx - mn, r, g, b}; };
        const box = (w) => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;top:0;left:0;width:' + w + 'px;height:10px'; document.body.append(d); return d; };
        const I = 'https://image.tmdb.org/t/p/w342/p1.jpg';
        const r = {red: P.amb(px([220, 20, 20, 255])), grey: P.amb(px([128, 128, 128, 255])), white: P.amb(px([255, 255, 255, 255])), none: P.amb(px([10, 200, 10, 0])),
          mixed: P.amb(new Uint8ClampedArray([].concat(...Array.from({length: 30}, () => [120, 120, 120, 255]), ...Array.from({length: 10}, () => [20, 60, 230, 255]))))};
        r.H = {red: hsl(r.red), grey: hsl(r.grey), white: hsl(r.white), mixed: hsl(r.mixed)};
        r.fit = {w96: P.fit(I, box(96)), w200: P.fit(I, box(200)), w400: P.fit(I, box(400)), w900: P.fit(I, box(900)), cap342: P.fit(I, box(400), 342), back: P.fit('https://image.tmdb.org/t/p/w1280/b1.jpg', box(300)),
          other: P.fit('https://example.org/x.jpg', box(300)), zero: P.fit(I, box(0))};
        r.back = {b780: P.back('https://image.tmdb.org/t/p/w780/b1.jpg'), poster: P.back(I)};
        return r;
      });
      ok(/^\d+,\d+,\d+$/.test(u.red) && u.H.red.r > u.H.red.g * 2 && u.H.red.l <= 0.43, 'ambMix: a red artwork gives a dim red light (' + u.red + ')');
      ok(u.H.grey.d < 0.02 && u.H.grey.l >= 0.19 && u.H.grey.l <= 0.43, 'ambMix: a grey artwork stays grey and dim (' + u.grey + ')');
      ok(u.H.white.l <= 0.43, 'ambMix: a white artwork never lights the card white (' + u.white + ')');
      ok(u.none === '', 'ambMix: a transparent picture gives no colour');
      ok(u.H.mixed.b > u.H.mixed.r, 'ambMix: the vivid pixels lead (blue over a grey field: ' + u.mixed + ')');
      ok(/\/w154\//.test(u.fit.w96) && /\/w342\//.test(u.fit.w200) && /\/w500\//.test(u.fit.w400) && /\/w780\//.test(u.fit.w900), 'picFit: the smallest size over the box (96 / 200 / 400 / 900 px -> ' + [u.fit.w96, u.fit.w200, u.fit.w400, u.fit.w900].map((x) => x.split('/')[5]).join(' / ') + ')');
      ok(/\/w342\//.test(u.fit.cap342), 'picFit: never over the cap');
      ok(u.fit.back === 'https://image.tmdb.org/t/p/w1280/b1.jpg' && u.fit.other === 'https://example.org/x.jpg' && /\/w342\//.test(u.fit.zero), 'picFit: other sizes / hosts / a box without width keep their address');
      ok(/\/w1280\//.test(u.back.b780) && /\/w342\//.test(u.back.poster), 'backFit: a 1440 px window gets w1280; a poster address is left alone');
      await ctx.close();
    }
    for (const [name, w, h, dpr, touch, mobile, ua, nat, o] of DEV) {
      const ctx = await b.newContext({viewport: {width: w, height: h}, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: touch, userAgent: ua, serviceWorkers: 'block', colorScheme: 'dark', reducedMotion: o.rm ? 'reduce' : 'no-preference'});
      await ctx.addInitScript((x) => {
        if (!sessionStorage.getItem('_i')) { sessionStorage.setItem('_i', '1'); localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: 'mock-test-key'})); localStorage.setItem('bn_fit_offer', '1'); }
        if (x.save) Object.defineProperty(Navigator.prototype, 'connection', {configurable: true, get: () => ({saveData: true, effectiveType: '4g', addEventListener() {}})});
      }, o);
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
        await p.waitForTimeout(2200);
        const st = await p.evaluate(() => {
          const H = document.documentElement, cs = getComputedStyle(H), img = document.querySelector('#view .card .img.pic-in'), rate = document.querySelector('#view .card .img .rate');
          return {lite: H.classList.contains('lite'), shell: H.getAttribute('data-shell'), grain: H.style.getPropertyValue('--rl-grain'), rim: cs.getPropertyValue('--rl-rim').trim(),
            anim: img ? getComputedStyle(img).animationName : null, anyPic: !!document.querySelector('#view .card .img[style*="image.tmdb.org"]'),
            rateBd: rate ? (getComputedStyle(rate).backdropFilter || getComputedStyle(rate).webkitBackdropFilter || 'none') : null};
        });
        ok(!errs.length, at + ': no page errors ' + JSON.stringify(errs));
        ok(!!st.rim, at + ': the realism tokens are live');
        ok(st.anyPic, at + ': the posters loaded');
        const pics = await p.evaluate(picsOnScreen);
        const cards = pics.filter((x) => x.kind !== 'b');
        const up = cards.filter((x) => x.need > PX[x.size] * 1.15 && PX[x.size] < 780 && !(st.lite || o.save));
        ok(!up.length, at + ': no poster upscaled past 15 % ' + JSON.stringify(up.slice(0, 3)));
        const big = cards.filter((x) => { const t = TIERS.indexOf(PX[x.size]); return t > 0 && TIERS[t - 1] >= x.need * 1.1 && x.cls === 'img'; });
        ok(!big.length, at + ': no card poster a size larger than its box needs ' + JSON.stringify(big.slice(0, 3)));
        if (st.lite || o.save) ok(cards.every((x) => PX[x.size] <= 342), at + ': lite / data saver: no poster over w342 ' + JSON.stringify(cards.filter((x) => PX[x.size] > 342).slice(0, 2)));
        const backs = pics.filter((x) => x.kind === 'b' && x.cls === 'hero-bg');
        for (const x of backs) {
          if (st.lite || o.save || st.shell === 'tv') ok(x.size !== 'original', at + ': no original backdrop on a TV / lite / data saver (' + x.size + ')');
          else ok(x.need > 1536 ? x.size === 'original' : x.size === 'w1280' || x.size === 'w780', at + ': the backdrop fits the hero (' + x.size + ' for ' + x.need + ' px)');
        }
        // grain: a capable non-TV screen only (not lite, not data saver)
        const wantGrain = !st.lite && !o.save && st.shell !== 'tv';
        ok(wantGrain ? /^url\("?data:image\/png/.test(st.grain) : !st.grain, at + ': grain ' + (wantGrain ? 'made' : 'not made') + ' (' + String(st.grain).slice(0, 30) + ')');
        // the fade-in: on a capable screen, not lite / reduced motion
        if (st.anim !== null) ok(st.lite || o.rm ? st.anim === 'none' : st.anim === 'tnpicin', at + ': fade-in ' + st.anim);
        if (st.rateBd !== null && (st.lite || st.shell === 'tv')) ok(st.rateBd === 'none', at + ': the score chip has no blur behind it (' + st.rateBd + ')');
        if (r === 'title/tv/1005') {
          await p.waitForTimeout(500);
          const t = await p.evaluate(() => {
            const c = document.querySelector('.hero.vtitle'), hp = c && c.querySelector('.hero-poster'), tt = c && c.querySelector('.hero-t');
            if (!c) return null;
            const rgb = getComputedStyle(c).getPropertyValue('--amb-rgb').trim(), bgc = getComputedStyle(c).backgroundColor, fg = getComputedStyle(tt).color;
            const nums = (s) => (/rgba?\(([^)]+)\)/.exec(s) || [0, '0,0,0'])[1].split(',').map(Number);
            const a = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rl-amb-a')) || 0.3, base = nums(bgc), amb = rgb.split(',').map(Number);
            const mix = base.slice(0, 3).map((v, i) => amb[i] * a + v * (1 - a));
            const Lm = (cc) => { const v = cc.slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
            const l1 = Lm(nums(fg)), l2 = Lm(mix);
            // 29/12 (cinema.js): with a wide picture the title stands on the picture itself; the poster's colour lights the
            // title where there is none (html without data-cine), so that is what is measured here
            const H = document.documentElement, cine = H.getAttribute('data-cine'), pic = !!document.querySelector('#cine .cine-pic img');
            if (cine) H.removeAttribute('data-cine');
            const spill = getComputedStyle(c).backgroundImage.slice(0, 60);
            if (cine) H.setAttribute('data-cine', cine);
            return {amb: c.classList.contains('amb'), cine, pic, spill, rgb, contrast: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05), bgi: getComputedStyle(c).backgroundImage.slice(0, 60),
              poster: hp ? (hp.currentSrc || hp.src).split('/')[5] : '', need: hp ? Math.round(hp.getBoundingClientRect().width * devicePixelRatio) : 0};
          });
          ok(!!t, at + ': the title card is there');
          if (t) {
            if (st.lite || o.save) ok(!t.amb, at + ': lite / data saver: no artwork colour (' + t.rgb + ')');
            else {
              ok(t.amb && /^\d+,\d+,\d+$/.test(t.rgb) && t.rgb !== '11,13,18', at + ': the title card is lit by the poster colour (' + t.rgb + ')');
              ok(/radial-gradient/.test(t.spill), at + ': without a wide picture the colour spills as a radial light (' + t.spill + ')');
              ok(t.cine === 'title' ? t.pic : /radial-gradient/.test(t.bgi), at + ': the title stands on its picture, or on the poster colour');
              ok(t.contrast >= 7, at + ': the title still reads over the light (contrast ' + t.contrast.toFixed(2) + ')');
            }
            if (t.poster && t.need) ok(t.need <= (PX[t.poster] || 0) * 1.15 || st.lite || o.save, at + ': the title poster is sharp (' + t.poster + ' for ' + t.need + ' px)');
          }
        }
        if (name === 'gtv' && r === '') {
          ok(!st.lite, at + ': full depth');
          for (let i = 0; i < 4; i++) { await p.keyboard.press('ArrowDown'); await p.waitForTimeout(150); }
          await p.waitForTimeout(700);
          const f = await p.evaluate(() => { const a = document.activeElement; if (!a || !a.matches('.card')) return null; const cs = getComputedStyle(a); return {tf: cs.transform, tp: cs.transitionProperty}; });
          ok(f && /^matrix\(1\.0[4-8]\d*, 0, 0, 1\.0[4-8]\d*, 0, -\d/.test(f.tf), at + ': the focused card is lifted (up and larger: ' + (f && f.tf) + ')');
          ok(f && f.tp === 'transform', at + ': the card animates transform only (' + (f && f.tp) + ')');
        }
        if (name === 'carbox' && r === '') ok(st.lite, at + ': a car box stays lite');
        await p.close();
      }
      await ctx.close();
    }
  } finally { await b.close(); srv.close(); }
  done();
})().catch((e) => { console.log('FAIL t_design_2812 crashed: ' + (e && e.stack || e)); process.exit(1); });
