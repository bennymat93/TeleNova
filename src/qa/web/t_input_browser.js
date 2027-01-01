'use strict';
// node t_input_browser.js - 11.15 input methods in a real (headless) Chromium: the web app driven by each kind of
// control the owner's devices have.
//   A. computer: the Menu key opens a card's menu (once, also with the browser's own contextmenu), Escape closes it and
//      the focus comes back; a right click opens it too
//   B. game pad in a computer's browser (a fake pad on navigator.getGamepads): D-pad / stick move (a diagonal stick =
//      one step), A presses, B goes back, Start opens the item's menu, X / Y play / pause (once when held), LB / RB / LT / RT seek
//   C. touch (phone / tablet): a long press that stays put opens the menu, one that moves (a scroll) does not, a second
//      finger (a pinch) does not
//   D. air mouse on a TV box (the Android app's shell): the pointer switches the page to pointer mode, the arrows back
//      to keys; after the pointer scrolled the focused card away the first arrow lands on the card under the pointer
//   E. a car / tablet screen touched and then driven by keys (a rotary knob): the focused card redrawn away -> the focus
//      comes back to the page (it fell to <body> before)
//   F. voice: the browser's recogniser serves the search microphone (listening state, words, "no speech"); inside the
//      Android app its own recogniser, never the WebView's
//   G. live TV: the channel in the system's media controls, the steering wheel's Next zaps, closing clears it
// Needs playwright-core and a Chromium (see t_fit_browser.js): without them "SKIPPED" (exit 0). No external host is contacted.
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
function need(name) {
  const dirs = [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean);
  for (const d of dirs) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } }
  try { return require(name); } catch (e) { return null; }
}
const pw = need('playwright-core');
if (!pw) { console.log('t_input_browser SKIPPED (no playwright-core; set PW_DIR)'); process.exit(0); }
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const SHELL_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'shell.js'), 'utf8');
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm'};
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const GTV = 'Mozilla/5.0 (Linux; Android 12; Google TV Streamer) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Android TV TeleNovaApp/11.15 BNStream/11.15';
const ATAB = 'Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';

// a row of cards with a menu (the favourites / Continue watching cards have one) in the page
const ADD_ROW = () => {
  const sc = TN.row('Input test', {});
  for (let i = 0; i < 12; i++) sc.append(TN.card('', 'Card ' + i, 'sub', () => { window.__opened = (window.__opened || 0) + 1; }, '', '', {key: 'it' + i, menu: [{label: 'Menu item ' + i, onClick() { window.__picked = i; }}]}));
  return sc.children.length;
};
const SAY = () => { const a = document.activeElement; return a ? (a.title || a.id || a.tagName) : ''; };

(async () => {
  let launchOpts = null;
  const sc = need('@sparticuz/chromium');
  if (process.env.CHROME_BIN) launchOpts = {executablePath: process.env.CHROME_BIN, headless: true};
  else if (sc) { try { launchOpts = {executablePath: await (sc.default || sc).executablePath(), args: (sc.default || sc).args.filter((a) => a !== '--single-process'), headless: true}; } catch (e) { launchOpts = null; } }
  if (!launchOpts) { console.log('t_input_browser SKIPPED (no Chromium; set CHROME_BIN or PW_DIR)'); process.exit(0); }
  const srv = http.createServer((q, r) => {
    const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')));
    if (f.indexOf(WEB) !== 0) { r.writeHead(403); return r.end(); }
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); });
  });
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const b = await pw.chromium.launch(launchOpts);
  const open = async (o) => {
    const ctx = await b.newContext({viewport: {width: o.w || 1366, height: o.h || 768}, deviceScaleFactor: o.dpr || 1, isMobile: !!o.mobile, hasTouch: !!o.touch, userAgent: o.ua || WIN, serviceWorkers: 'block', colorScheme: 'dark'});
    await ctx.addInitScript(() => { if (!sessionStorage.getItem('_i')) { sessionStorage.setItem('_i', '1'); localStorage.setItem('bn_cfg', JSON.stringify({lang: 'en'})); localStorage.setItem('bn_fit_offer', '1'); localStorage.setItem('bn_tv_offer', '1'); } });
    if (o.android) { await ctx.addInitScript(() => { window.TNAndroid = {postMessage() {}, onmessage: null}; }); await ctx.addInitScript(SHELL_JS); }
    if (o.init) await ctx.addInitScript(o.init);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (rt) => rt.abort());
    const p = await ctx.newPage();
    p.errs = [];
    p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 160)));
    await p.goto(base + (o.route || '#/settings'));
    await p.waitForFunction(() => window.TN && TN.view, null, {timeout: 20000});
    await p.waitForTimeout(1200);
    p.ctx = ctx;
    return p;
  };
  const menuOpen = (p) => p.evaluate(() => document.querySelectorAll('#pop:not([hidden]) .popmenu, .pop:not([hidden]) .popmenu').length);
  try {
    // ---------------------------------------------------------------- A. computer: Menu key, right click
    {
      const p = await open({route: '#/settings'});
      ok(await p.evaluate(ADD_ROW) === 12, 'A: a row of cards with menus');
      await p.focus('.row .card[data-key="it2"]');
      await p.keyboard.press('ContextMenu');
      await p.waitForTimeout(250);
      ok(await menuOpen(p) === 1, 'A: the Menu key opens the card menu (once)');
      ok(await p.evaluate(() => /Menu item 2/.test(document.activeElement.textContent)), 'A: the focus is on the menu');
      await p.keyboard.press('Escape');
      await p.waitForTimeout(150);
      ok(await menuOpen(p) === 0 && await p.evaluate(() => document.activeElement.getAttribute('data-key')) === 'it2', 'A: Escape closes it and the focus is back on the card');
      // the Menu key of a remote that has no name (Android key code 82 under "Unidentified")
      await p.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Unidentified', keyCode: 82, bubbles: true, cancelable: true})));
      await p.waitForTimeout(150);
      ok(await menuOpen(p) === 0, 'A: an untrusted unnamed key is not remapped (only the remote\'s own events are)');
      await p.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'ContextMenu', bubbles: true, cancelable: true})));
      await p.waitForTimeout(150);
      ok(await menuOpen(p) === 1, 'A: a ContextMenu key from a remote / pad opens the menu');
      await p.keyboard.press('Escape');
      await p.click('.row .card[data-key="it4"]', {button: 'right'});
      await p.waitForTimeout(200);
      ok(await menuOpen(p) === 1, 'A: a right click opens the card menu');
      await p.keyboard.press('Escape');
      // typing in a field: no shortcut, no menu
      ok(!p.errs.length, 'A: no page errors ' + JSON.stringify(p.errs));
      await p.ctx.close();
    }
    // ---------------------------------------------------------------- B. game pad in a computer's browser
    {
      const PAD = () => {
        const btn = () => ({pressed: false, value: 0});
        window.__pad = {index: 0, id: 'Xbox 360 Controller (STANDARD GAMEPAD)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({length: 17}, btn), timestamp: 0};
        Object.defineProperty(navigator, 'getGamepads', {value: () => [window.__pad, null, null, null], configurable: true});
        window.__keys = [];
        document.addEventListener('keydown', (e) => { if (!e.isTrusted) window.__keys.push(e.key); }, true);
      };
      const p = await open({route: '#/settings', init: PAD});
      await p.evaluate(ADD_ROW);
      await p.evaluate(() => window.dispatchEvent(new Event('gamepadconnected')));
      const press = async (bn, ms) => { await p.evaluate((x) => { window.__pad.buttons[x].pressed = true; window.__pad.buttons[x].value = 1; }, bn); await p.waitForTimeout(ms || 80); await p.evaluate((x) => { window.__pad.buttons[x].pressed = false; window.__pad.buttons[x].value = 0; }, bn); await p.waitForTimeout(80); };
      await p.focus('.row .card[data-key="it1"]');
      await press(15);
      ok(await p.evaluate(() => document.activeElement.getAttribute('data-key')) === 'it2', 'B: D-pad right = the next card (' + await p.evaluate(SAY) + ')');
      // a diagonal stick: one step along the stronger axis only
      await p.evaluate(() => { window.__pad.axes[0] = 0.9; window.__pad.axes[1] = 0.7; window.__keys.length = 0; });
      await p.waitForTimeout(150);
      await p.evaluate(() => { window.__pad.axes[0] = 0; window.__pad.axes[1] = 0; });
      await p.waitForTimeout(80);
      const k1 = await p.evaluate(() => window.__keys.slice());
      ok(k1.length === 1 && k1[0] === 'ArrowRight', 'B: a diagonal stick is one step along its stronger axis ' + JSON.stringify(k1));
      // held X (play / pause) counts once; a held direction repeats
      await p.evaluate(() => { window.__keys.length = 0; });
      await press(2, 900);
      ok(await p.evaluate(() => window.__keys.filter((k) => k === 'MediaPlayPause').length) === 1, 'B: a held X is one play / pause');
      await p.evaluate(() => { window.__keys.length = 0; });
      await press(14, 900);
      ok(await p.evaluate(() => window.__keys.filter((k) => k === 'ArrowLeft').length) >= 3, 'B: a held D-pad repeats');
      // LB / RB = the seek keys of the player
      await p.evaluate(() => { window.__keys.length = 0; });
      await press(4); await press(5);
      ok(JSON.stringify(await p.evaluate(() => window.__keys.slice())) === '["MediaRewind","MediaFastForward"]', 'B: LB / RB = rewind / fast forward');
      // Start = the focused card's menu; B closes it
      await p.focus('.row .card[data-key="it3"]');
      await press(9);
      await p.waitForTimeout(100);
      ok(await menuOpen(p) === 1, 'B: Start opens the card menu');
      await press(1);
      await p.waitForTimeout(100);
      ok(await menuOpen(p) === 0, 'B: B closes it');
      // A presses the focused card
      await p.focus('.row .card[data-key="it3"]');
      await press(0);
      ok(await p.evaluate(() => window.__opened) === 1, 'B: A presses the card');
      // Y = play / pause too, LT / RT seek (as the Android app gives a pad)
      await p.evaluate(() => { window.__keys.length = 0; });
      await press(3); await press(6); await press(7);
      ok(JSON.stringify(await p.evaluate(() => window.__keys.slice())) === '["MediaPlayPause","MediaRewind","MediaFastForward"]', 'B: Y = play / pause, LT / RT = rewind / fast forward');
      ok(!p.errs.length, 'B: no page errors ' + JSON.stringify(p.errs));
      await p.ctx.close();
    }
    // ---------------------------------------------------------------- C. touch: long press
    // (iPhone / iPad Safari send no contextmenu for a long press: there only the page's own timer opens the menu)
    const NO_CTX = () => { document.addEventListener('contextmenu', (e) => { e.stopImmediatePropagation(); e.preventDefault(); }, true); };
    for (const [name, ua, w, h, init] of [['iphone', IPHONE, 390, 844, NO_CTX], ['android tablet', ATAB, 800, 1280, null]]) {
      const p = await open({route: '#/settings', ua, w, h, dpr: 2, touch: true, mobile: true, init});
      await p.evaluate(ADD_ROW);
      const cdp = await p.ctx.newCDPSession(p);
      const box = await p.evaluate(() => { const c = document.querySelector('.row .card[data-key="it0"]'); c.scrollIntoView({block: 'center'}); const r = c.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; });
      const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: pts.map((q, i) => ({x: q.x, y: q.y, id: i}))});
      ok(await p.evaluate(() => getComputedStyle(document.querySelector('.row .card[data-key="it0"]')).webkitTouchCallout === 'none' || !('webkitTouchCallout' in document.body.style)), name + ': the system link preview is off on cards with a menu');
      // a finger that stays put (moves 4 px): the menu
      await touch('touchStart', [box]); await p.waitForTimeout(200);
      await touch('touchMove', [{x: box.x + 4, y: box.y + 3}]); await p.waitForTimeout(600);
      await touch('touchEnd', []); await p.waitForTimeout(150);
      ok(await menuOpen(p) === 1, name + ': a long press that stays put opens the menu');
      ok(await p.evaluate(() => !window.__opened), name + ': ... and does not open the card');
      await p.evaluate(() => { const b = document.querySelector('#pop .popmenu button'); if (b) b.click(); });
      await p.waitForTimeout(100);
      // a finger that moves (a scroll of the row): no menu
      await touch('touchStart', [box]); await p.waitForTimeout(100);
      await touch('touchMove', [{x: box.x - 30, y: box.y}]); await p.waitForTimeout(700);
      await touch('touchEnd', []); await p.waitForTimeout(150);
      ok(await menuOpen(p) === 0, name + ': a press that moves 30 px (a scroll) opens no menu');
      // two fingers (a pinch): no menu
      await touch('touchStart', [box, {x: box.x + 60, y: box.y + 40}]); await p.waitForTimeout(750);
      await touch('touchEnd', []); await p.waitForTimeout(150);
      ok(await menuOpen(p) === 0, name + ': two fingers (a pinch) open no menu');
      ok(!p.errs.length, name + ': no page errors ' + JSON.stringify(p.errs));
      await p.ctx.close();
    }
    // ---------------------------------------------------------------- D. air mouse on a TV box (the Android app)
    {
      const p = await open({route: '#/settings', ua: GTV, w: 960, h: 540, dpr: 2, android: true});
      await p.evaluate(() => { for (let r = 0; r < 4; r++) { const sc = TN.row('Air ' + r, {}); for (let i = 0; i < 8; i++) sc.append(TN.card('', 'Air ' + r + '.' + i, '', () => { window.__opened = (window.__opened || 0) + 1; }, '', '', {key: 'a' + r + '_' + i})); } });
      await p.focus('.row .card[data-key="a0_0"]');
      await p.keyboard.press('ArrowRight');
      ok(await p.evaluate(() => document.documentElement.getAttribute('data-input')) === 'key', 'D: arrows = key mode');
      // the air mouse moves: pointer mode
      await p.mouse.move(200, 200); await p.mouse.move(260, 240, {steps: 6});
      ok(await p.evaluate(() => document.documentElement.getAttribute('data-input')) === 'pointer', 'D: an air mouse switches to pointer mode');
      // it scrolls the page so the focused card leaves the screen, then rests on a card of the last row
      const tgt = await p.evaluate(() => { const c = document.querySelector('.row .card[data-key="a3_1"]'); c.scrollIntoView({block: 'center'}); const r = c.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; });
      const off = await p.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return r.bottom < 0 || r.top > innerHeight; });
      ok(off, 'D: (the pointer scrolled the focused card off the screen)');
      await p.mouse.move(tgt.x, tgt.y, {steps: 4});
      await p.waitForTimeout(100);
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(150);
      const at = await p.evaluate(() => document.activeElement.getAttribute('data-key'));
      ok(!off || at === 'a3_1', 'D: the first arrow after the pointer lands on the card under it (' + at + ', focus was off screen: ' + off + ')');
      ok(await p.evaluate(() => document.documentElement.getAttribute('data-input')) === 'key', 'D: ... and the page is back in key mode');
      await p.keyboard.press('ArrowRight');
      ok(!off || await p.evaluate(() => document.activeElement.getAttribute('data-key')) === 'a3_2', 'D: the next arrow moves on from there');
      // a click of the air mouse presses the card
      await p.mouse.click(tgt.x, tgt.y);
      ok(await p.evaluate(() => window.__opened) === 1, 'D: a click of the air mouse presses the card');
      ok(!p.errs.length, 'D: no page errors ' + JSON.stringify(p.errs));
      await p.ctx.close();
    }
    // ---------------------------------------------------------------- E. a touched tablet / car screen driven by keys
    {
      const p = await open({route: '#/settings', ua: ATAB, w: 1280, h: 800, touch: true, mobile: true});
      await p.evaluate(ADD_ROW);
      await p.tap('.row .card[data-key="it0"]').catch(() => {});
      await p.waitForTimeout(100);
      await p.evaluate(() => { window.__opened = 0; });
      await p.focus('.row .card[data-key="it3"]');
      await p.keyboard.press('ArrowRight');           // the knob turns
      ok(await p.evaluate(() => document.activeElement.getAttribute('data-key')) === 'it4', 'E: the knob moves after a touch (' + await p.evaluate(SAY) + ')');
      await p.evaluate(() => document.activeElement.remove());     // a redraw takes the focused card away
      await p.waitForTimeout(700);
      const a = await p.evaluate(() => ({tag: document.activeElement.tagName, key: document.activeElement.getAttribute('data-key')}));
      ok(a.tag !== 'BODY' && /^it[35]$/.test(a.key || ''), 'E: after a redraw the focus is back on a neighbour ' + JSON.stringify(a));
      ok(!p.errs.length, 'E: no page errors ' + JSON.stringify(p.errs));
      await p.ctx.close();
    }
    // a computer keeps the browser's own behaviour there (no focus put anywhere by itself)
    {
      const p = await open({route: '#/settings'});
      await p.evaluate(ADD_ROW);
      await p.focus('.row .card[data-key="it3"]');
      await p.keyboard.press('ArrowRight');
      await p.evaluate(() => document.activeElement.remove());
      await p.waitForTimeout(700);
      ok(await p.evaluate(() => document.activeElement.tagName) === 'BODY', 'E: a computer: nothing takes the focus by itself');
      await p.ctx.close();
    }
    // ---------------------------------------------------------------- F. voice
    {
      const FAKE = () => {
        window.__sr = [];
        class SR { constructor() { window.__sr.push(this); this.lang = ''; } start() { this.started = true; } stop() { this.stopped = true; setTimeout(() => this.onend && this.onend(), 10); } abort() {} }
        window.SpeechRecognition = window.webkitSpeechRecognition = SR;      // (a new Chrome has the name without the prefix too)
      };
      const p = await open({route: '#/hub', init: FAKE});
      ok(await p.evaluate(() => !!document.getElementById('qvoice')), 'F: a browser with speech recognition gets the search microphone');
      await p.evaluate(() => { const q = document.getElementById('q'); if (q && q.closest('[hidden]') === null) q.focus(); document.getElementById('qvoice').click(); });
      await p.waitForTimeout(100);
      ok(await p.evaluate(() => window.__sr.length === 1 && window.__sr[0].started && window.__sr[0].lang === 'en-US'), 'F: it listens in the page language');
      ok(await p.evaluate(() => document.getElementById('qvoice').getAttribute('aria-pressed')) === 'true', 'F: the button shows that it listens');
      await p.evaluate(() => document.getElementById('qvoice').click());
      await p.waitForTimeout(100);
      ok(await p.evaluate(() => window.__sr.length === 1 && window.__sr[0].stopped), 'F: a second press stops it (no second recogniser)');
      ok(await p.evaluate(() => document.getElementById('qvoice').getAttribute('aria-pressed')) === 'false', 'F: ... and the button is back to normal');
      ok(await p.evaluate(() => /No speech heard/.test(document.body.textContent)), 'F: silence says so (not "no microphone")');
      // a result: the words go to the search
      await p.evaluate(() => document.getElementById('qvoice').click());
      await p.evaluate(() => { const r = window.__sr[1]; r.onresult({results: [[{transcript: 'the matrix'}]]}); r.onend(); });
      await p.waitForTimeout(300);
      ok(await p.evaluate(() => document.getElementById('q').value) === 'the matrix', 'F: what was said is searched');
      // refused microphone
      await p.evaluate(() => document.getElementById('qvoice').click());
      await p.evaluate(() => { const r = window.__sr[2]; r.onerror({error: 'not-allowed'}); r.onend(); });
      await p.waitForTimeout(150);
      ok(await p.evaluate(() => /No access to the microphone/.test(document.body.textContent)), 'F: a refused microphone says so');
      ok(!p.errs.length, 'F: no page errors ' + JSON.stringify(p.errs));
      await p.ctx.close();
      // the Android app: its own recogniser, never the WebView's
      const q = await open({route: '#/hub', init: FAKE, ua: GTV, w: 960, h: 540, android: true});
      ok(await q.evaluate(() => { const m = document.getElementById('qvoice'); if (!m) return false; m.click(); return window.__sr.length === 0; }), 'F: the Android app: its own recogniser, not the WebView\'s');
      await q.ctx.close();
      const r = await open({route: '#/hub', init: () => { window.webkitSpeechRecognition = function () { window.__made = 1; }; }, ua: GTV, w: 960, h: 540});
      ok(await r.evaluate(() => !document.getElementById('qvoice')), 'F: an app web view (BNStream) without the bridge: no microphone');
      await r.ctx.close();
    }
    // ---------------------------------------------------------------- G. live TV: the system's media controls
    {
      const p = await open({route: '#/live'});
      const first = await p.evaluate(() => { const c = document.querySelector('.card:not(.skel)'); return c ? c.title : ''; });
      await p.click('.card:not(.skel)');
      const title = () => p.evaluate(() => navigator.mediaSession && navigator.mediaSession.metadata ? navigator.mediaSession.metadata.title : null);
      await p.waitForFunction((t) => navigator.mediaSession.metadata && navigator.mediaSession.metadata.title === t, first, {timeout: 9000}).catch(() => {});
      ok(first && await title() === first, 'G: a live channel names itself to the system (car screen, lock screen): ' + first);
      await p.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', {key: 'MediaTrackNext', bubbles: true, cancelable: true})));
      await p.waitForFunction((t) => navigator.mediaSession.metadata && navigator.mediaSession.metadata.title !== t, first, {timeout: 9000}).catch(() => {});
      const second = await title();
      ok(second && second !== first && await p.evaluate((t) => document.getElementById('pl-root').querySelector('.pl-top b').textContent === t, second), 'G: the steering wheel\'s Next = the next channel (' + second + ')');
      await p.keyboard.press('Escape');
      await p.waitForTimeout(600);
      ok(await title() === null, 'G: closing the channel clears the media session');
      ok(!p.errs.length, 'G: no page errors ' + JSON.stringify(p.errs));
      await p.ctx.close();
    }
  } finally { await b.close(); srv.close(); }
  console.log(fails ? 't_input_browser FAILED (' + fails + ' of ' + n + ')' : 't_input_browser OK (' + n + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL t_input_browser crashed: ' + (e && e.stack || e)); process.exit(1); });
