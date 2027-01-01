'use strict';
// node src/qa/web/t_player_zoom_1201.js - 12.0.1 (the owner's iPhone, 1/1): with a smaller display size (Settings, html zoom) the
//   player opened from the links sheet covered 80 % of the screen. Here at every size: the player covers the whole window over
//   the sheet, upright, turned and back, filled and not; the transport is in the middle; no control is outside; a finger on
//   the middle of the seek bar is the middle of the film; the subtitle line is where the viewer put it.
//   Needs playwright-core and a browser: CHROME_BIN, and / or WEBKIT=1 (Playwright's own WebKit: Safari's rules for zoom).
//   SKIPPED without one. SHOTS_DIR keeps pictures.
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = process.env.WEB_DIR || path.join(ROOT, 'web');
const need = (name) => { for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } } try { return require(name); } catch (e) { return null; } };
const pw = need('playwright-core') || need('playwright'), KINDS = [process.env.CHROME_BIN && 'chromium', process.env.WEBKIT && 'webkit'].filter(Boolean);
if (!pw || !KINDS.length) { console.log('t_player_zoom_1201: SKIPPED (needs playwright-core and CHROME_BIN or WEBKIT)'); process.exit(0); }
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const near = (a, b, d) => Math.abs(a - b) <= d;
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2'};
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
// name, width, height, a finger, user agent, the app around the page
const LOOKS = [['iphone app', 393, 852, true, IOS, 'ios'], ['iphone site', 393, 852, true, IOS, ''], ['ipad app', 820, 1180, true, IOS.replace('iPhone;', 'iPad;'), 'ios'],
  ['android', 412, 915, true, DROID, ''], ['desktop', 1280, 720, false, undefined, '']];
(async () => {
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0]);
    if (u === '/__slow') return;                          // a link that is still loading, as in the owner's picture
    fs.readFile(path.join(WEB, path.normalize(u).replace(/\/$/, '/index.html')), (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(u) || '.html'] || 'application/octet-stream'}); r.end(e ? '' : d); });
  });
  await new Promise((y) => srv.listen(0, '127.0.0.1', y));
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const one = async (b, kind, [name, w, h, touch, ua, app], zoom, lang) => {
    const id = [kind, name, zoom + '%', lang].join(' '), errs = [];
    const cx = await b.newContext({viewport: {width: w, height: h}, hasTouch: touch, isMobile: touch, userAgent: ua, serviceWorkers: 'block'});
    await cx.addInitScript(([zoom, lang, app]) => {
      localStorage.setItem('bn_cfg', JSON.stringify({lang, zoom})); localStorage.setItem('bn_fit_offer', '1');
      if (app) window.TeleNovaNative = {platform: app, fill: () => Promise.resolve(true)};
    }, [zoom, lang, app]);
    await cx.route(/^https:/, (r) => r.abort());
    const p = await cx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base + '#/');
    await p.waitForFunction(() => window.TN && TN.provider && TN.modal, null, {timeout: 20000});
    await p.evaluate(async (base) => {
      TN.modal('<div style="height:1600px;background:#256">' + 'קישור '.repeat(200) + '</div>', {label: 'links'});
      const P = await TN.provider('player');
      P.open({url: base + '__slow', title: 'לילית', sub: 'S01E02'});
      const v = document.querySelector('.pl-video'); Object.defineProperty(v, 'duration', {configurable: true, get: () => 1000}); v.dispatchEvent(new Event('durationchange'));
    }, base);
    await p.waitForTimeout(500);
    ok(near(await p.evaluate(() => parseFloat(document.documentElement.style.zoom) || 1), zoom / 100, 0.11), id + ': the page is drawn at the chosen size');
    const look = (what) => p.evaluate(() => {
      const R = document.querySelector('.pl-root'), W = innerWidth, H = innerHeight, b = R.getBoundingClientRect(), k = W / b.width;
      const at = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && R.contains(e); };
      const mid = (e) => { const r = e.getBoundingClientRect(); return [(r.left + r.width / 2 - b.left) / b.width, (r.top + r.height / 2 - b.top) / b.height]; };
      const out = [...R.querySelectorAll('.pl-top button, .pl-row button, .pl-seek')].filter((e) => e.offsetWidth).map((e) => [e.className, e.getBoundingClientRect()]).filter(([, r]) => r.left < b.left - 1 || r.right > b.right + 1 || r.bottom > b.bottom + 1 || r.top < b.top - 1).map((x) => x[0]);
      return {corners: [at(2, 2), at(W - 3, 2), at(2, H - 3), at(W - 3, H - 3)], shape: [b.width / W, b.height / H], k, mid: mid(R.querySelector('.pl-zc')), out, fill: R.classList.contains('pl-fill')};
    }).then((a) => {
      ok(a.corners.every(Boolean), id + ', ' + what + ': the player covers all four corners ' + JSON.stringify(a));
      ok(near(a.shape[0], a.shape[1], 0.01), id + ', ' + what + ': as wide and as high as the window ' + JSON.stringify(a.shape));
      if (touch) ok(near(a.mid[0], 0.5, 0.01) && near(a.mid[1], 0.5, 0.01), id + ', ' + what + ': the transport is in the middle ' + a.mid);
      ok(!a.out.length, id + ', ' + what + ': every control is inside ' + a.out);
      return a;
    });
    const a = await look('upright');
    if (app) ok(a.fill, id + ': the app opens a film over the whole screen');
    if (process.env.SHOTS_DIR) await p.screenshot({path: path.join(process.env.SHOTS_DIR, 'zoom_' + id.replace(/\W+/g, '_') + '.png')});
    await p.setViewportSize({width: h, height: w}); await p.waitForTimeout(250); await look('turned');
    await p.setViewportSize({width: w, height: h}); await p.waitForTimeout(250); await look('turned back');
    // the full-screen button: the same area with it and without it (on a computer the browser's own full screen)
    await p.evaluate(() => document.querySelector('.pl-full').click()); await p.waitForTimeout(350); await look('the other full-screen state');
    await p.evaluate(() => document.querySelector('.pl-full').click()); await p.waitForTimeout(350);
    // a real press in the middle of the seek bar. Where it is on the screen is found by asking the page what is there
    const y = await p.evaluate(() => { const S = document.querySelector('.pl-seek'); for (let y = innerHeight - 2; y > 0; y -= 2) { const e = document.elementFromPoint(innerWidth / 2, y); if (e && S.contains(e)) return y - 4; } return 0; });
    ok(y > 0, id + ': the seek bar is under the finger');
    const X = await p.evaluate((y) => { const S = document.querySelector('.pl-seek'), on = (x) => { const e = document.elementFromPoint(x, y); return !!e && S.contains(e); }; let l = innerWidth / 2, r = l; while (l > 0 && on(l - 1)) l--; while (r < innerWidth && on(r + 1)) r++; return [l, r]; }, y);
    for (const f of [0.25, 0.5, 0.9]) {
      await p.mouse.move(X[0] + (X[1] - X[0]) * f, y); await p.mouse.down(); await p.waitForTimeout(60);
      const got = await p.evaluate(() => { const b = document.querySelector('.pl-bubble'); return b && !b.hidden ? parseFloat(b.style.left) / 100 : -1; });
      await p.mouse.up();
      ok(near(got, f, 0.03), id + ': a press at ' + f + ' of the seek bar is that place in the film (' + got + ')');
    }
    // the subtitle line: the viewer's place, in % of the player
    const sub = await p.evaluate(async () => {
      if (!window.TNSubPos) return null;
      TNSubPos.set({pos: 50}); dispatchEvent(new Event('resize')); await new Promise((r) => setTimeout(r, 400));
      const R = document.querySelector('.pl-root'), px = parseFloat(R.style.getPropertyValue('--dom-pos')); return px ? px / R.offsetHeight : null;
    });
    if (sub != null) ok(near(sub, 0.5, 0.02), id + ': subtitles at half the height are at half the height (' + sub + ')');
    ok(!errs.length, id + ': no page errors ' + errs.join(' | '));
    await cx.close();
  };
  try {
    for (const kind of KINDS) {
      const b = await pw[kind].launch(kind === 'chromium' ? {executablePath: process.env.CHROME_BIN, headless: true, args: ['--no-sandbox']} : {headless: true});
      const todo = [];
      for (const L of LOOKS) for (const z of [60, 80, 100, 120]) todo.push([L, z, z === 100 ? 'en' : 'he']);
      await Promise.all([0, 1, 2, 3].map(async () => { for (let x = todo.shift(); x; x = todo.shift()) await one(b, kind, ...x); }));
      await b.close();
    }
  } finally { srv.close(); }
  console.log(bad ? 't_player_zoom_1201 FAILED (' + bad + ' of ' + n + ')' : 't_player_zoom_1201 OK (' + n + ' checks; ' + KINDS.join(' + ') + ')');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
