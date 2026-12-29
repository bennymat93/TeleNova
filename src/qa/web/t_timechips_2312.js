'use strict';
// node t_timechips_2312.js - 23/12 (owner): "how much time do you have?" moved from the end of Home to between Continue
// watching and Favorites: one compact centred line (a raised tray: the question as a small label, then the five chips).
//   static: v10.js builds the bar right after the deck / shortcuts / marked row and before the banners and the rows
//           (no longer at the 'mainmenu' place or the end); the bar is the remote's group (.chips, full width), the chips
//           a .btnrow (fitrow.js keeps them one line); v10.css has the tray, the TV and phone rules, no flex gap
//   browser (headless Chromium, mock TMDb, no network): a Google TV Streamer (960x540 @2, TV shell, Hebrew) with a filled
//           resume deck and Favorites next - the order deck > shortcuts > bar > Favorites, the tray centred, <= 70 CSS
//           px high, one line; the remote: Down from the shortcuts lands on a chip, Down again on Favorites, Up back;
//           the focused chip is visible; a chip opens its shelf under the bar. No Continue watching: the bar is the first
//           block before the rows. An iPhone, a computer and a car strip: centred, nothing wider than the screen, the chips
//           one line. SKIPPED (exit 0) without playwright-core / a Chromium.
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const src = fs.readFileSync(path.join(WEB, 'v10.js'), 'utf8'), css = fs.readFileSync(path.join(WEB, 'v10.css'), 'utf8');

// ---- static
{
  const h = src.slice(src.indexOf('function home(arg, ctx, K)'), src.indexOf('// ---------------------------------------------------------------- More'));
  const iT = h.indexOf('timeChips('), iQ = h.indexOf('quick(rootEl'), iM = h.indexOf('K.marksRow(rootEl)'), iB = h.indexOf('K.homeBanners('), iR = h.indexOf('K.SC.homeRows(');
  ok(iT > 0 && iQ > 0 && iM > 0 && iT > iQ && iT > iM, 'home(): the time bar comes after the deck, the shortcuts and the marked row');
  ok(iB > iT && iR > iT, 'home(): the time bar comes before the banners and every row (Favorites included)');
  ok(h.split('timeChips(').length === 2 && !/r\.id === 'mainmenu'\) chips/.test(h), 'home(): one place only (not at the main-menu place / the end any more)');
  ok(/if \(cont\.length \|\| K\.tmdbKey\(\)\)/.test(h.slice(iT - 200, iT)), 'home(): shown as before (something watched or a catalogue key)');
  const t = src.slice(src.indexOf('function timeChips('), src.indexOf('function peek('));
  ok(/el\('section', 'chips wrap vtimebar'\)/.test(t), 'the bar is one .chips group (the remote moves to it as one block)');
  ok(/el\('div', 'btnrow vtime'\)/.test(t), 'the chips are a .btnrow (fitrow.js: one line)');
  ok(/aria-labelledby/.test(t) && /h\.id = 'vtime_h'/.test(t), 'the chips are a named group');
  ok(/tray\.append\(h, box\)/.test(t) && /root\.append\(bar, shelf\)/.test(t), 'label + chips on the tray, the shelf under the bar');
  const C = css.slice(css.indexOf('"how much time do you have?" between Continue')).replace(/\/\*[\s\S]*?\*\//g, '');
  ok(C.length > 200, 'v10.css has the time bar block');
  ok(/\.chips\.vtimebar\{[^}]*justify-content:center/.test(C), 'the bar centres its tray');
  ok(/\.vtime-tray\{[^}]*box-shadow:var\(--dp-in\),var\(--dp-1\)/.test(C), 'the tray is a raised plane of the depth layer');
  ok(/\.vtime>\.chip:first-child\{margin-inline-start:auto\}/.test(C) && /\.vtime>\.chip:last-child\{margin-inline-end:auto\}/.test(C), 'safe centring: the first chip stays reachable when the line scrolls');
  ok(/\[data-shell="tv"\] \.vtime-q\{[^}]*font-size:var\(--bn-fs-body\)/.test(C), 'TV: the label reads from the sofa');
  ok(/\[data-shell="phone"\] \.vtime-q\{[^}]*flex:0 0 100%/.test(C), 'phone: the label above the chips');
  ok((C.match(/(grid-gap:[^;}]*;)?gap:/g) || []).every((g) => g.indexOf('grid-gap:') === 0), 'no bare flex gap (old engines)');
  ok(!/\.vh\{/.test(css), 'the old big heading rule is gone');
}

function need(name) {
  const dirs = [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean);
  for (const d of dirs) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } }
  try { return require(name); } catch (e) { return null; }
}
const done = () => { console.log(fails ? 't_timechips_2312 FAILED (' + fails + ' of ' + n + ')' : 't_timechips_2312 OK (' + n + ' checks)'); process.exit(fails ? 1 : 0); };
const pw = need('playwright-core');
if (!pw) { console.log('t_timechips_2312: browser part SKIPPED (no playwright-core; set PW_DIR)'); done(); }

const SHELL_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'shell.js'), 'utf8');
const DEV_JS = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'device.js'), 'utf8');
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm'};
const TVUA = 'Mozilla/5.0 (Linux; Android 12; Google TV Streamer) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Android TV TeleNovaApp/11.15 BNStream/11.15';
const TVP = {v: 1, confidence: 1, folded: false, type: 'tv', cls: 'googletv', input: 'dpad', inputs: ['dpad'], policy: {dpad: true}, scale: 1, touchMin: 0, safe: {t: 27, r: 48, b: 27, l: 48},
  insets: {t: 0, r: 0, b: 0, l: 0}, reasons: [], screen: {wDp: 960, hDp: 540, density: 2, pxW: 1920, pxH: 1080, inches: 0}, build: {model: 'Google TV Streamer'}};
// five started titles (a filled deck), five favourites; Favorites right after Continue watching (the owner's Home)
const FILL = `(()=>{const S=TN.store,now=Date.now(),R={};[['movie:1003','Echo Valley',2400,6900],['tv:1005:2:4','A Long Way Home',1500,3100],['movie:1009','Salt and Iron',900,5400],['tv:1011:1:7','City of Sparrows',300,2700],['movie:1013','The Cartographer',4000,7200]].reverse().forEach((x,i)=>{S.addHistory({key:x[0],label:x[1]});R[x[0]]={t:x[2],d:x[3],at:now+60000+i*1000};});localStorage.setItem('bn_player_resume',JSON.stringify(R));['1003','1007','1009','1013'].forEach((id)=>S.addFav('movie',id,'Film '+id));S.addFav('series','1005','Series 1005');S.putData(S.current(),S.data(S.current()));TN.route();return 1})()`;
const FAVS_FIRST = () => { localStorage.setItem('bn_home_rows', JSON.stringify([{id: 'favs', on: true}, {id: 'because', on: false}, {id: 'trend_movie', on: false}, {id: 'trend_tv', on: false}, {id: 'il_movies', on: false}, {id: 'il_series', on: false}])); localStorage.setItem('bn_home_rows_v', '11'); };
// in the page: where the focus is (which block of Home)
const WHERE = () => {
  const a = document.activeElement;
  if (!a || a === document.body) return 'none';
  if (a.closest('.vtimebar')) return 'time';
  if (a.closest('.vdeck,.cine-resume')) return 'deck';
  if (a.closest('.vreach')) return 'reach';
  const r = a.closest('.row');
  return r ? 'row:' + (r.getAttribute('aria-label') || '') : 'other';
};
const MEASURE = () => {
  const bar = document.querySelector('.vtimebar'), tray = bar && bar.querySelector('.vtime-tray'), list = bar && bar.querySelector('.vtime');
  if (!bar || !tray || !list) return null;
  const b = bar.getBoundingClientRect(), t = tray.getBoundingClientRect(), chips = Array.from(list.querySelectorAll('.chip')).map((c) => c.getBoundingClientRect());
  const q = bar.querySelector('.vtime-q').getBoundingClientRect();
  const kids = Array.from(document.querySelector('.v10home').children);
  const idx = (sel) => kids.findIndex((k) => k.matches(sel) || !!k.querySelector(sel));
  const favH = Array.from(document.querySelectorAll('.v10home .rowh')).find((x) => /מועדפים|Favou?rites/.test(x.textContent));
  const t0 = kids.indexOf(bar.parentNode), heads = kids.map((k, i) => (k.classList.contains('rowh') ? i : -1)).filter((i) => i >= 0);
  // the rows above the bar may only be Continue watching's own ("more to continue"); the first one after it
  const before = heads.filter((i) => i < t0 && !/בהמשך צפייה|to continue/i.test(kids[i].textContent)).length, firstRow = heads.filter((i) => i > t0).concat([-1])[0];
  return {barH: Math.round(b.height), trayH: Math.round(t.height), dl: Math.round(t.left - b.left), dr: Math.round(b.right - t.right), bw: Math.round(b.width),
    oneLine: chips.every((c) => Math.abs(c.top - chips[0].top) < 3), chipsIn: chips.every((c) => c.left >= -1 && c.right <= innerWidth + 1), labelSide: q.top < chips[0].bottom - 2 && q.bottom > chips[0].top + 2,
    labelAbove: q.bottom <= chips[0].top + 2, sw: document.documentElement.scrollWidth, W: innerWidth,
    // 29/12: on a wide screen and a TV the deck is the page's banner (.cine-resume, cinema.js) with its rail; a phone keeps .vdeck
    deck: idx('.vdeck,.cine-resume'), reach: idx('.vreach'), time: idx('.vtimebar'), fav: favH ? kids.indexOf(favH) : -1, firstRow, before, n: chips.length, txt: bar.querySelector('.vtime-q').textContent.trim()};
};

(async () => {
  let launch = null;
  const sc = need('@sparticuz/chromium');
  if (process.env.CHROME_BIN) launch = {executablePath: process.env.CHROME_BIN, headless: true};
  else if (sc) { try { launch = {executablePath: await (sc.default || sc).executablePath(), args: (sc.default || sc).args.filter((a) => a !== '--single-process').concat(['--no-proxy-server']), headless: true}; } catch (e) { launch = null; } }
  if (!launch) { console.log('t_timechips_2312: browser part SKIPPED (no Chromium; set CHROME_BIN or PW_DIR)'); return done(); }
  const mock = (await import(path.join(ROOT, 'src', 'qa', 'v10', 'mock_tmdb.mjs'))).default;
  const srv = http.createServer((q, r) => {
    const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')));
    if (f.indexOf(WEB) !== 0) { r.writeHead(403); return r.end(); }
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); });
  });
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const b = await pw.chromium.launch(launch);
  async function open(o) {
    const ctx = await b.newContext(Object.assign({serviceWorkers: 'block', colorScheme: 'dark'}, o.ctx));
    await ctx.addInitScript(() => { if (!sessionStorage.getItem('_i')) { sessionStorage.setItem('_i', '1'); localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he', tmdb: 'mock-test-key'})); localStorage.setItem('bn_fit_offer', '1'); } });
    if (o.tv) {
      await ctx.addInitScript(() => { window.TNAndroid = {postMessage() {}, onmessage: null}; });
      await ctx.addInitScript(SHELL_JS);
      await ctx.addInitScript('window.__tnDevInit=' + JSON.stringify(TVP) + ';window.TNAndroidJ={device:function(){return ' + JSON.stringify(JSON.stringify(TVP)) + '}};');
      await ctx.addInitScript(DEV_JS);
    }
    await mock(ctx, {raster: true});
    const p = await ctx.newPage(), errs = [];
    p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
    await p.goto(base + '#/');
    try { await p.waitForFunction(() => window.TN && TN.view && document.documentElement.getAttribute('data-ui') === 'v10', null, {timeout: 20000}); } catch (e) { errs.push('no app'); }
    await p.waitForTimeout(800);
    if (o.favsFirst) await p.evaluate(FAVS_FIRST);
    if (o.fill) await p.evaluate(FILL);
    await p.waitForTimeout(1800);
    return {ctx, p, errs};
  }
  try {
    // ---- the owner's TV: filled deck, Favorites right after it
    {
      const {ctx, p, errs} = await open({tv: true, fill: true, favsFirst: true, ctx: {viewport: {width: 960, height: 540}, deviceScaleFactor: 2, userAgent: TVUA}});
      const at = 'gtv';
      const m = await p.evaluate(MEASURE);
      ok(!!m, at + ': the time bar is on Home');
      if (m) {
        ok(m.txt === 'כמה זמן יש לך?' && m.n === 5, at + ': the question and its five chips (' + m.txt + ', ' + m.n + ')');
        ok(m.deck >= 0 && m.reach > m.deck && m.time > m.reach, at + ': after the resume deck and its shortcuts (' + [m.deck, m.reach, m.time] + ')');
        ok(m.fav > m.time && m.fav === m.firstRow && m.before === 0, at + ': right before Favorites, the first row after it (' + [m.time, m.fav, m.firstRow, m.before] + ')');
        ok(Math.abs(m.dl - m.dr) <= 4, at + ': the tray is centred (' + m.dl + ' / ' + m.dr + ')');
        ok(m.barH <= 70, at + ': compact - the bar is <= 70 CSS px high (' + m.barH + ')');
        ok(m.oneLine && m.labelSide, at + ': one line, the label beside the chips');
        ok(m.sw <= m.W + 2 && m.chipsIn, at + ': nothing wider than the screen');
      }
      // the remote: deck > shortcuts > chips > Favorites, and back
      await p.evaluate(() => { const a = document.querySelector('.vreach .chip'); if (a) a.focus(); });
      ok(await p.evaluate(WHERE) === 'reach', at + ': start on the shortcuts under the deck');
      await p.keyboard.press('ArrowDown'); await p.waitForTimeout(300);
      ok(await p.evaluate(WHERE) === 'time', at + ': Down from the shortcuts lands on the time chips (' + await p.evaluate(WHERE) + ')');
      const f = await p.evaluate(() => { const a = document.activeElement, cs = getComputedStyle(a), r = a.getBoundingClientRect(); return {sh: cs.boxShadow, ow: cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth) || 0, top: r.top, bottom: r.bottom}; });
      ok(((f.sh && f.sh !== 'none') || f.ow >= 2) && f.top >= 0 && f.bottom <= 540, at + ': the focused chip is visible and on the screen');
      await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(250);
      ok(await p.evaluate(WHERE) === 'time', at + ': Left moves along the chips');
      await p.keyboard.press('ArrowDown'); await p.waitForTimeout(300);
      const w = await p.evaluate(WHERE);
      ok(/^row:/.test(w) && /מועדפים/.test(w), at + ': Down again lands on Favorites (' + w + ')');
      await p.keyboard.press('ArrowUp'); await p.waitForTimeout(300);
      ok(await p.evaluate(WHERE) === 'time', at + ': Up from Favorites back on the chips');
      await p.keyboard.press('ArrowUp'); await p.waitForTimeout(300);
      ok(await p.evaluate(WHERE) === 'reach', at + ': Up again back on the shortcuts');
      // behaviour unchanged: a chip opens its shelf under the bar, pressed again closes it
      await p.evaluate(() => { const c = document.querySelector('.vtimebar .chip[data-k="t90"]'); c.focus(); });
      await p.keyboard.press('Enter'); await p.waitForTimeout(500);
      const s = await p.evaluate(() => { const c = document.querySelector('.vtimebar .chip[data-k="t90"]'), sh = document.querySelector('.vtimewrap>.vshelf'); return {pressed: c.getAttribute('aria-pressed'), rows: sh ? sh.querySelectorAll('.row,.vnone').length : 0, under: !!(sh && sh.previousElementSibling === document.querySelector('.vtimebar'))}; });
      ok(s.pressed === 'true' && s.rows > 0 && s.under, at + ': a chip opens its shelf under the bar ' + JSON.stringify(s));
      await p.keyboard.press('Enter'); await p.waitForTimeout(300);
      ok(await p.evaluate(() => document.querySelector('.vtimewrap>.vshelf').children.length === 0), at + ': pressed again, the shelf closes');
      ok(!errs.length, at + ': no page errors ' + JSON.stringify(errs));
      await ctx.close();
    }
    // ---- the TV with nothing watched: the bar where Continue watching would be (before the rows)
    {
      const {ctx, p, errs} = await open({tv: true, ctx: {viewport: {width: 960, height: 540}, deviceScaleFactor: 2, userAgent: TVUA}});
      const m = await p.evaluate(MEASURE);
      ok(m && m.time >= 0 && m.before === 0, 'gtv, nothing watched: the bar comes before every row ' + JSON.stringify(m && [m.time, m.before]));
      ok(m && Math.abs(m.dl - m.dr) <= 4 && m.barH <= 70, 'gtv, nothing watched: centred and compact');
      ok(!errs.length, 'gtv, nothing watched: no page errors ' + JSON.stringify(errs));
      await ctx.close();
    }
    // ---- phone, computer, car strip: centred, inside the screen, the chips one line
    const OTHER = [
      ['iphone', {viewport: {width: 390, height: 844}, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'}],
      ['small phone', {viewport: {width: 320, height: 640}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 12; SM-A125F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'}],
      ['desktop', {viewport: {width: 1440, height: 900}}],
      ['carstrip', {viewport: {width: 1280, height: 480}, deviceScaleFactor: 1.5, hasTouch: true}],
    ];
    for (const [name, c] of OTHER) {
      const {ctx, p, errs} = await open({fill: true, ctx: c});
      const m = await p.evaluate(MEASURE);
      ok(!!m, name + ': the time bar is on Home');
      if (m) {
        ok(m.time > m.deck && m.time > m.reach && m.before === 0, name + ': between the deck and the rows ' + JSON.stringify([m.deck, m.reach, m.time, m.before]));
        ok(Math.abs(m.dl - m.dr) <= 4, name + ': centred (' + m.dl + ' / ' + m.dr + ')');
        ok(m.sw <= m.W + 2, name + ': page no wider than the screen (' + m.sw + ')');
        ok(m.oneLine, name + ': the chips on one line');
        if (/phone/.test(name)) ok(m.labelAbove, name + ': the label above the chips');
        if (!/phone/.test(name)) ok(m.chipsIn && m.labelSide, name + ': the label beside the chips, all on the screen');
      }
      ok(!errs.length, name + ': no page errors ' + JSON.stringify(errs));
      await ctx.close();
    }
  } finally { await b.close(); srv.close(); }
  done();
})().catch((e) => { console.log('FAIL t_timechips_2312 crashed: ' + (e && e.stack || e)); process.exit(1); });
