// V10 release gate "computer": mouse + keyboard at 1366x768, 1920x1080 and 3840x2160, new interface first, then the old one.
//
//   node src/qa/v10/gate_desktop.mjs [--pw %TEMP%\bn-v10-pw] [--web web] [--only detect,tab,...] [--ui v10,old] [--shots dir] [--json out.json]
//
// Copies web/ to a temp folder and serves that copy with a small node server; TMDb, link add-on and media are mocked, every
// other host is aborted; no login, nothing written in the repo. Exit 1 when a check fails. One FAIL line = one behaviour.
import {createRequire} from 'node:module';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PW = arg('pw', process.env.BN_PW || path.join(os.tmpdir(), 'bn-v10-pw'));
const {chromium} = createRequire(path.join(PW, 'package.json'))('playwright');
const ONLY = arg('only', '') ? arg('only', '').split(',') : null, UIS = arg('ui', 'v10,old').split(','), SHOTS = arg('shots', '');
const links = (await import(pathToFileURL(path.join(HERE, 'mock_links.mjs')).href)).default;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bn-gate-desktop-'));
fs.cpSync(path.resolve(arg('web', path.join(HERE, '..', '..', '..', 'web'))), tmp, {recursive: true});
if (SHOTS) fs.mkdirSync(SHOTS, {recursive: true});

// ---- server (with byte ranges; /__t.wav = 10 minutes of silence for the player)
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.woff2': 'font/woff2', '.webmanifest': 'application/json', '.wasm': 'application/wasm', '.ico': 'image/x-icon', '.wav': 'audio/wav'};
const n0 = 8000 * 600, WAV = Buffer.alloc(44 + n0, 128);
WAV.write('RIFF', 0); WAV.writeUInt32LE(36 + n0, 4); WAV.write('WAVEfmt ', 8); WAV.writeUInt32LE(16, 16); WAV.writeUInt16LE(1, 20); WAV.writeUInt16LE(1, 22);
WAV.writeUInt32LE(8000, 24); WAV.writeUInt32LE(8000, 28); WAV.writeUInt16LE(1, 32); WAV.writeUInt16LE(8, 34); WAV.write('data', 36); WAV.writeUInt32LE(n0, 40);
const server = http.createServer((q, s) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const f = path.join(tmp, path.normalize(p));
  let b;
  if (p === '/__t.wav') b = WAV; else { if (!f.startsWith(tmp) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { s.writeHead(404); s.end(); return; } b = fs.readFileSync(f); }
  const h = {'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-store'};
  const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
  if (m) { const a = +m[1], z = m[2] ? Math.min(+m[2], b.length - 1) : b.length - 1; s.writeHead(206, {...h, 'content-range': `bytes ${a}-${z}/${b.length}`}); s.end(b.subarray(a, z + 1)); } else { s.writeHead(200, h); s.end(b); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// ---- results
const results = [];
let where = '';
function check(name, ok, info) {
  const r = {where, name, ok: !!ok, info: info === undefined ? '' : typeof info === 'string' ? info : JSON.stringify(info)};
  results.push(r);
  console.log((r.ok ? 'ok    ' : 'FAIL  ') + where + ' | ' + name + (r.info && (!r.ok || process.argv.includes('--verbose')) ? ' | ' + r.info.slice(0, 1200) : ''));
}
const skip = (name, why) => { results.push({where, name, ok: null, info: why}); console.log('skip  ' + where + ' | ' + name + ' | ' + why); };

const browser = await chromium.launch({args: ['--autoplay-policy=no-user-gesture-required']});
// o = {ui, lang, w, h, touch, delay (ms added to every TMDb answer), init}
async function open(o, hash = '#/') {
  const ctx = await browser.newContext({viewport: {width: o.w || 1366, height: o.h || 768}, hasTouch: !!o.touch, locale: o.lang === 'en' ? 'en-US' : 'he-IL',
    timezoneId: 'Asia/Jerusalem', colorScheme: 'dark', serviceWorkers: 'block', reducedMotion: 'reduce'});
  ctx.setDefaultTimeout(8000); ctx.setDefaultNavigationTimeout(40000);
  await ctx.addInitScript(([ui, lang]) => {
    if (localStorage.getItem('__g')) return;
    localStorage.setItem('__g', '1');
    localStorage.setItem('bn_cfg', JSON.stringify({lang, tmdb: 'mock-test-key'}));
    localStorage.setItem('bn_sources_addons', JSON.stringify(['https://bench-addon.test/addon']));
    localStorage.setItem('bn_ui_v10', ui === 'v10' ? '1' : '0');   // M+R: V10 is the default, the old look needs an explicit 0
  }, [o.ui, o.lang || 'he']);
  // (headless Chromium reports the touch points of this PC, which change with a remote desktop session)
  await ctx.addInitScript((n) => { Object.defineProperty(Navigator.prototype, 'maxTouchPoints', {get: () => n, configurable: true}); }, o.touch ? 10 : 0);
  if (o.init) await ctx.addInitScript(o.init);
  await links(ctx, {});
  if (o.delay) await ctx.route('https://api.themoviedb.org/**', async (rt) => { await new Promise((r) => setTimeout(r, o.delay)); await rt.fallback().catch(() => {}); });
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', (e) => page.errs.push(String(e.message || e).slice(0, 160)));
  await page.goto(BASE + hash, {waitUntil: 'load'});
  if (!o.delay) await page.waitForTimeout(1500);
  await page.addStyleTag({content: '*,*::before,*::after{transition:none!important;animation:none!important}html{scroll-behavior:auto!important}'});
  await page.evaluate(LOOK);
  return page;
}
const goto = async (p, hash, ms = 1200) => { await p.evaluate((h) => { location.hash = h; }, hash); await p.waitForTimeout(ms); };
const active = (p) => p.evaluate(() => { const a = document.activeElement; return !a || a === document.body ? 'body' : window.__name(a); });
const input = (p) => p.evaluate(() => document.documentElement.getAttribute('data-input'));
const shell = (p) => p.evaluate(() => document.documentElement.getAttribute('data-shell'));
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2);
const shot = async (p, n) => { if (SHOTS) await p.screenshot({path: path.join(SHOTS, n + '.png')}).catch(() => {}); };
// the look of an element and what surrounds it: compared with / without focus, hover, press
function LOOK() {
  window.__look = (el) => {
    const out = [], add = (e, ps) => { const c = getComputedStyle(e, ps); out.push([c.outlineStyle === 'none' ? '' : c.outlineStyle + c.outlineWidth + c.outlineColor, c.boxShadow, c.backgroundColor, c.backgroundImage, c.color, c.borderColor, c.borderWidth, c.transform, c.filter, c.opacity, c.textDecorationLine].join('|')); };
    add(el); add(el, '::before'); add(el, '::after');
    for (const k of Array.from(el.querySelectorAll('*')).slice(0, 8)) { add(k); add(k, '::after'); }
    if (el.parentElement) add(el.parentElement);
    return out.join('\n');
  };
  window.__name = (a) => a.tagName.toLowerCase() + (a.id ? '#' + a.id : '') + '.' + String(a.className.baseVal === undefined ? a.className : '').trim().split(/\s+/).slice(0, 3).join('.') + ' "' + (a.getAttribute('aria-label') || a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 20) + '"';
}
const play = async (p, x = {}) => {
  await p.evaluate((o) => TN.provider('player').then((pl) => pl.open(Object.assign({url: location.origin + '/__t.wav', mime: 'audio/wav', title: 'Sample', sub: '2020', resumeKey: 'movie:1'}, o))).then(() => 1), x);
  await p.waitForSelector('.pl-root video', {state: 'attached'}); await p.waitForTimeout(1800);
};
const vid = (p) => p.evaluate(() => { const v = document.querySelector('.pl-root video'); return v ? {t: v.currentTime, paused: v.paused, muted: v.muted, vol: Math.round(v.volume * 100), fs: !!document.fullscreenElement} : null; });

const PAGES = ['#/', '#/movies', '#/title/movie/603', '#/title/tv/1399', '#/search/matrix', '#/hub', '#/live', '#/radio', '#/telegram', '#/tglogin', '#/favs', '#/history', '#/settings', '#/settings/playback', '#/services', '#/menu', '#/help', '#/backup', '#/users', '#/premium', '#/freesrc', '#/drives', '#/library'];
const MAIN = ['#/', '#/movies', '#/title/movie/603', '#/search/matrix', '#/live', '#/settings', '#/menu'];

const T = {
  // ---------------------------------------------------------------- input type and layout
  async detect(ui) {
    for (const [w, h] of [[1366, 768], [1920, 1080], [3840, 2160]]) {
      const p = await open({ui, w, h, lang: w === 1920 ? 'en' : 'he'});
      check(`start at ${w}x${h}: desktop layout, mouse input, no sideways page scroll`, await shell(p) === 'desktop' && await input(p) === 'pointer' && await fits(p), [await shell(p), await input(p), await fits(p)]);
      await shot(p, `${ui}-home-${w}`);
      if (w === 1366) {
        await p.mouse.move(600, 400); await p.keyboard.press('Tab');
        check('Tab switches to keyboard input', await input(p) === 'key');
        await p.mouse.move(680, 430, {steps: 8});
        check('mouse movement switches back to mouse input', await input(p) === 'pointer');
        await p.keyboard.press('Tab');
        await p.mouse.move(681, 430); await p.mouse.move(801, 430, {steps: 60});
        check('a slow mouse movement (2 px per event, 120 px) switches back to mouse input', await input(p) === 'pointer', await input(p));
        await p.mouse.click(700, 4); await p.keyboard.press('Tab');
        await p.mouse.wheel(0, 200); await p.waitForTimeout(150);
        check('the mouse wheel switches back to mouse input', await input(p) === 'pointer', await input(p));
        for (const [cw, want] of [[900, 'tablet'], [500, 'phone'], [1366, 'desktop']]) {
          await p.setViewportSize({width: cw, height: 768}); await p.waitForTimeout(450);
          check(`window resized to ${cw}: ${want} layout, nothing wider than the window`, await shell(p) === want && await fits(p), [await shell(p), await fits(p)]);
        }
        for (const d of ['tv', 'phone', 'desktop', 'auto']) {
          let hit = false;
          for (const h of ['#/settings', '#/settings/app', '#/device']) {
            await goto(p, h, 800);
            hit = await p.evaluate((i) => { for (const s of document.querySelectorAll('#view .seg')) { const b = [...s.querySelectorAll('button')]; if (b.length === 4 && /טלוויזיה|TV/i.test(b[1].textContent)) { b[i].click(); return true; } } return false; }, ['auto', 'tv', 'phone', 'desktop'].indexOf(d));
            if (hit) break;
          }
          await p.waitForTimeout(400);
          check(`manual override "${d}" is offered and works at once`, hit && await shell(p) === (d === 'auto' ? 'desktop' : d), [hit, await shell(p)]);
        }
      }
      await p.context().close();
    }
    // a touch laptop
    const p = await open({ui, touch: true});
    check('touch laptop starts with the desktop layout', await shell(p) === 'desktop');
    await p.touchscreen.tap(700, 4); await p.waitForTimeout(200);
    check('touch laptop: a tap switches to touch input', await input(p) === 'touch', await input(p));
    await p.waitForTimeout(800);                       // a hand needs that long; the page ignores the mouse moves a browser makes up after a tap
    await p.mouse.move(300, 300); await p.mouse.move(700, 420, {steps: 10}); await p.waitForTimeout(100);
    check('touch laptop: moving the mouse after a tap switches back to mouse input (hover, row arrows)', await input(p) === 'pointer', await input(p));
    await goto(p, ui === 'v10' ? '#/hub' : '#/', 1000);
    await p.evaluate(() => { const q = [...document.querySelectorAll('#view input,#q')].find((x) => x.offsetWidth && /text|search/.test(x.type)); q.focus(); }); await p.waitForTimeout(400); await p.keyboard.type('abc'); await p.waitForTimeout(300);
    const osk = await p.evaluate(() => { const o = document.querySelector('.osk_bar'); if (!o || !o.offsetWidth) return null; const r = o.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); });
    check('touch laptop: typing on the real keyboard puts the on-screen key bar away', !osk, osk);
    await shot(p, ui + '-touchlaptop');
    await goto(p, '#/movies', 800); await play(p); await p.evaluate(() => document.querySelector('.pl-root').focus()); await p.keyboard.press('s'); await p.waitForTimeout(500);
    // (a stand-in for the AI language filter, which needs an AI key)
    await p.evaluate(() => { const x = document.createElement('input'); x.type = 'text'; document.querySelector('.pl-panel').append(x); x.focus(); }); await p.keyboard.type('f m s'); await p.waitForTimeout(300);
    await p.keyboard.press('Escape'); await p.waitForTimeout(1200); await p.mouse.move(600, 300); await p.mouse.move(640, 330);
    const top = await p.evaluate(() => { const b = document.querySelector('.pl-root .pl-mute').getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return [!!e.closest('.pl-root'), window.__name(e)]; });
    check('touch laptop: the on-screen key bar leaves the player controls after a field of its menu closes', top[0], top[1]); await shot(p, ui + '-touchlaptop-player');
    await p.context().close();
    // keyboard only computer: the first arrow key
    const k = await open({ui});
    await k.keyboard.press('ArrowDown'); await k.waitForTimeout(400);
    const toasts = await k.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
    check('a computer whose first input is an arrow key is not told that it is a television', !toasts.some((t) => /טלוויזיה|TV/.test(t)), toasts);
    await k.context().close();
  },
  async gamepad(ui) {
    const p = await open({ui, init: () => {
      const b = Array.from({length: 17}, () => ({pressed: false, touched: false, value: 0}));
      window.__pad = {id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: b, timestamp: 1};
      window.__padReads = 0;
      navigator.getGamepads = () => { window.__padReads++; window.__pad.timestamp = performance.now(); return [window.__pad, null, null, null]; };
    }});
    await p.evaluate(() => { const e = new Event('gamepadconnected'); e.gamepad = window.__pad; dispatchEvent(e); });
    const a0 = await active(p);
    for (let i = 0; i < 3; i++) { await p.evaluate(() => { window.__pad.buttons[13].pressed = true; window.__pad.buttons[13].value = 1; }); await p.waitForTimeout(150); await p.evaluate(() => { window.__pad.buttons[13].pressed = false; window.__pad.buttons[13].value = 0; }); await p.waitForTimeout(150); }
    check('a game pad on a PC moves the focus (D-pad down)', await active(p) !== a0, {reads: await p.evaluate(() => window.__padReads), focus: await active(p)});
    // a PC remote / media keyboard sends ordinary keys
    await p.evaluate(() => document.activeElement.blur()); await goto(p, '#/movies');
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');
    check('a remote that sends arrow keys moves the focus', await active(p) !== 'body', await active(p));
    await p.context().close();
  },
  // ---------------------------------------------------------------- Tab order, visible focus
  async tab(ui) {
    for (const lang of ui === 'v10' ? ['he', 'en'] : ['he']) {
      const p = await open({ui, lang});
      const noRing = {}, off = {}, cov = {}, dead = [];
      for (const h of lang === 'he' && ui === 'v10' ? PAGES : MAIN) {
        await goto(p, h);
        await p.evaluate(() => { if (document.activeElement) document.activeElement.blur(); scrollTo(0, 0); const s = document.createElement('span'); s.tabIndex = -1; s.id = '__s'; document.querySelector('#view').prepend(s); s.focus(); });
        const seen = new Set(); let n = 0;
        for (let i = 0; i < 45; i++) {
          await p.keyboard.press('Tab'); await p.waitForTimeout(25);
          const r = await p.evaluate(() => {
            const a = document.activeElement; if (!a || a === document.body) return null;
            if (!a.dataset.gi) a.dataset.gi = String(window.__gi = (window.__gi || 0) + 1);
            const f = window.__look(a), b = a.getBoundingClientRect(), vis = b.width > 0 && b.right > 1 && b.left < innerWidth - 1 && b.bottom > 1 && b.top < innerHeight - 1;
            const x = Math.max(1, Math.min(innerWidth - 2, (b.left + b.right) / 2)), y = Math.max(1, Math.min(innerHeight - 2, (b.top + b.bottom) / 2)), e = document.elementFromPoint(x, y);
            const cover = vis && e && !a.contains(e) && !e.contains(a) && !(a.labels && [...a.labels].some((l) => l.contains(e))) ? window.__name(e) : '';
            const y0 = scrollY; a.blur(); const g = window.__look(a); a.focus({preventScroll: true, focusVisible: true}); scrollTo(0, y0);
            return {id: a.dataset.gi, name: window.__name(a), ring: f !== g, vis, cover};
          });
          if (!r || seen.has(r.id)) break;
          seen.add(r.id); n++;
          const k = r.name.replace(/ ".*/, '');
          if (!r.ring && !noRing[k]) noRing[k] = h + ' ' + r.name;
          if (!r.vis && !off[k]) off[k] = h + ' ' + r.name;
          if (r.cover && !cov[k]) cov[k] = h + ' ' + r.name + ' under ' + r.cover;
        }
        if (n < 2) dead.push(h + ':' + n);
      }
      check(`Tab (${lang}): every focused control has a visible focus mark`, !Object.keys(noRing).length, noRing);
      check(`Tab (${lang}): every focused control is on the screen`, !Object.keys(off).length, off);
      check(`Tab (${lang}): no focused control is covered by another element`, !Object.keys(cov).length, cov);
      check(`Tab (${lang}): every page has Tab stops`, !dead.length, dead);
      check(`no script errors while walking (${lang})`, !p.errs.length, p.errs.slice(0, 4));
      await p.context().close();
    }
  },
  // ---------------------------------------------------------------- arrows do not jump over text
  async arrows(ui) {
    const p = await open({ui});
    const bad = {}, lost = {};
    for (const h of ui === 'v10' ? ['#/', '#/movies', '#/title/movie/603', '#/help', '#/about', '#/info', '#/settings', '#/live', '#/menu'] : MAIN) {
      await goto(p, h);
      let y = 0, same = 0, last = '';
      for (let i = 0; i < 25; i++) {
        await p.keyboard.press('ArrowDown'); await p.waitForTimeout(60);
        const s = await p.evaluate(() => { const a = document.activeElement, b = a && a !== document.body ? a.getBoundingClientRect() : null; return {y: scrollY, vh: innerHeight, off: !!b && (b.bottom <= 0 || b.top >= innerHeight || b.right <= 0 || b.left >= innerWidth)}; });
        if (s.y - y > s.vh) bad[h] = Math.max(bad[h] || 0, Math.round(s.y - y));
        const a = await active(p);
        if (s.off && s.y === y) lost[h] = a;
        same = a === last && s.y === y ? same + 1 : 0; last = a; y = s.y;
        if (same > 2) break;
      }
    }
    check('ArrowDown never jumps over more than one screen of content', !Object.keys(bad).length, bad);
    check('ArrowDown never leaves the focus outside the window', !Object.keys(lost).length, lost);
    await p.context().close();
  },
  // ---------------------------------------------------------------- hover, press, pointer shape
  async hover(ui) {
    const p = await open({ui});
    const noHover = {}, noPress = {}, noCursor = {};
    for (const h of ui === 'v10' ? PAGES : MAIN) {
      await goto(p, h); await p.mouse.move(700, 2); await p.mouse.move(710, 8);
      const list = await p.evaluate(() => {
        const seen = new Set(), out = [];
        for (const a of document.querySelectorAll('#rail a,.top button,.top a,#view a[href],#view button')) {
          const r = a.getBoundingClientRect();
          if (a.disabled || a.getAttribute('aria-current') || a.classList.contains('on') || ['aria-pressed', 'aria-checked', 'aria-selected'].some((x) => a.getAttribute(x) === 'true') || r.width < 5 || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) continue;
          const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2, e = document.elementFromPoint(x, y);
          if (!e || !a.contains(e)) continue;
          const k = a.tagName + '.' + [...a.classList].slice(0, 3).join('.') + '<' + [...(a.parentElement.classList || [])].slice(0, 1);
          if (seen.has(k)) continue;
          seen.add(k); a.dataset.hv = k; out.push({k, x, y, name: window.__name(a), l: window.__look(a), cur: getComputedStyle(a).cursor});
        }
        return out;
      });
      for (const it of list) {
        const look = () => p.evaluate((k) => { const e = [...document.querySelectorAll('[data-hv]')].find((x) => x.dataset.hv === k); return e ? window.__look(e) : null; }, it.k);
        await p.mouse.move(it.x, it.y, {steps: 2});
        const a = await look();
        // (no click: the button goes down, then up outside the control)
        await p.mouse.down(); const b = await look(); await p.mouse.move(700, 2); await p.mouse.up();
        if (a === null) break;
        if (a === it.l && !noHover[it.k]) noHover[it.k] = h + ' ' + it.name;
        if (b !== null && b === a && !noPress[it.k]) noPress[it.k] = h;
        if (it.cur !== 'pointer' && !noCursor[it.k]) noCursor[it.k] = h + ' ' + it.cur;
        await p.evaluate(() => { const a = document.activeElement; if (a && a !== document.body) a.blur(); getSelection().removeAllRanges(); });
      }
    }
    check('every kind of control changes under the mouse', !Object.keys(noHover).length, noHover);
    check('every kind of control changes while pressed', !Object.keys(noPress).length, noPress);
    check('every kind of control has the hand cursor', !Object.keys(noCursor).length, noCursor);
    await p.context().close();
  },
  // ---------------------------------------------------------------- sideways rows
  async rows(ui) {
    for (const lang of ['he', 'en']) {
      const p = await open({ui, lang}, '#/movies');
      await p.waitForFunction(() => [...document.querySelectorAll('#view .row')].some((x) => x.scrollWidth > x.clientWidth + 50 && x.querySelector('.card:not(.skel)')), null, {timeout: 20000}).catch(() => {});
      await p.mouse.move(400, 300); await p.mouse.move(420, 320);
      const box = await p.evaluate(() => { const r = [...document.querySelectorAll('#view .row')].find((x) => x.scrollWidth > x.clientWidth + 50 && x.querySelector('.card:not(.skel)')); if (!r) return null; r.id = '__r'; r.scrollIntoView({block: 'center'}); const b = r.getBoundingClientRect(); return {x: b.left + b.width / 2, y: b.top + b.height / 2}; });
      if (!box) { check(`${lang}: a sideways row exists`, false); await p.context().close(); continue; }
      const left = () => p.evaluate(() => Math.abs(document.querySelector('#__r').scrollLeft));
      const nav = await p.evaluate(() => { const h = document.querySelector('#__r').previousElementSibling, bs = h ? [...h.querySelectorAll('.rownav button')] : []; return bs.map((b) => { const r = b.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, dis: b.disabled, op: getComputedStyle(b).opacity}; }); });
      check(`${lang}: the row shows its arrows with a mouse`, nav.length === 2 && nav[1].w > 0, nav);
      if (nav.length === 2 && nav[1].w) {
        await p.mouse.click(nav[1].x, nav[1].y); await p.waitForTimeout(300); const a = await left();
        await p.mouse.click(nav[0].x, nav[0].y); await p.waitForTimeout(300);
        check(`${lang}: the arrows scroll the row both ways`, a > 100 && await left() < 5, [a, await left()]);
        check(`${lang}: the "previous" arrow is dimmed at the start of the row`, nav[0].dis || Number(nav[0].op) < 0.9, nav[0]);
      }
      await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(100);
      const at = async () => { const b = await p.evaluate(() => { const r = document.querySelector('#__r').getBoundingClientRect(); return {x: r.left + r.width / 2, y: Math.min(innerHeight - 20, r.top + r.height / 2)}; }); await p.mouse.move(b.x, b.y); };
      await at(); await p.mouse.wheel(0, 200); await p.waitForTimeout(250);
      check(`${lang}: the plain wheel over a row scrolls the page`, await p.evaluate(() => scrollY) > 50);
      await p.evaluate(() => document.querySelector('#__r').scrollIntoView({block: 'center'})); await p.waitForTimeout(100); await at();
      await p.mouse.wheel(lang === 'he' ? -300 : 300, 0); await p.waitForTimeout(300);
      check(`${lang}: a sideways wheel / touch pad scrolls the row`, await left() > 50, await left());
      await p.evaluate(() => { document.querySelector('#__r').scrollLeft = 0; });
      await p.keyboard.press('Tab');
      await p.evaluate(() => document.querySelector('#__r .card').focus());
      for (let i = 0; i < 12; i++) { await p.keyboard.press(lang === 'he' ? 'ArrowLeft' : 'ArrowRight'); await p.waitForTimeout(40); }
      await p.waitForTimeout(200);
      check(`${lang}: 12 arrow presses along a row keep the focused card in view`, await p.evaluate(() => { const a = document.activeElement, r = a.getBoundingClientRect(); return document.querySelector('#__r').contains(a) && a !== document.querySelector('#__r .card') && r.left >= -1 && r.right <= innerWidth + 1; }), await active(p));
      await p.context().close();
    }
    { const p = await open({ui, w: 560}, '#/movies'); await p.waitForSelector('#view .row .card:not(.skel)', {timeout: 20000}).catch(() => {}); await p.mouse.move(200, 300); await p.mouse.move(240, 330);
      check('a narrow window (560 px) with a mouse still shows the row arrows', await p.evaluate(() => [...document.querySelectorAll('#view .rownav')].some((x) => x.getBoundingClientRect().width > 0)), [await shell(p), await input(p)]); await p.context().close(); }
    // every other sideways strip: can a plain mouse (a wheel, no touch pad) reach its end?
    const p = await open({ui});
    const strips = {}, hid = {};
    for (const w of [1366, 1024]) {
      await p.setViewportSize({width: w, height: 768}); await p.waitForTimeout(300);
      for (const h of ui === 'v10' ? PAGES : MAIN) {
        await goto(p, h); await p.mouse.move(500, 300); await p.mouse.move(540, 330); await p.mouse.move(590, 380);
        const found = await p.evaluate(async () => {
          const out = [];
          for (const e of document.querySelectorAll('#view *, .top *')) {
            if (e.clientWidth < 40 || e.clientHeight < 8 || e.scrollWidth <= e.clientWidth + 4 || !/auto|scroll/.test(getComputedStyle(e).overflowX) || getComputedStyle(e).visibility === 'hidden') continue;
            const pr = e.previousElementSibling, nv = (pr && pr.querySelector('.rownav')) || (e.parentElement && e.parentElement.querySelector(':scope > .rownav'));
            if (nv && nv.getBoundingClientRect().width) continue;
            if (e.offsetHeight - e.clientHeight >= 6) continue;       // a visible scroll bar
            // arrows made by anyone else, or a wheel handler: try the plain wheel
            const s0 = e.scrollLeft; const ev = new WheelEvent('wheel', {deltaY: 120, bubbles: true, cancelable: true}); e.dispatchEvent(ev); const wheel = ev.defaultPrevented || e.scrollLeft !== s0;
            const last = [...e.querySelectorAll('a[href],button:not([disabled]),input')].filter((x) => x.offsetWidth).slice(-3)[0];
            let seen = null;
            if (last) { last.focus(); await new Promise((z) => setTimeout(z, 700)); const r = last.getBoundingClientRect(), b = e.getBoundingClientRect(); seen = r.left >= b.left - 2 && r.right <= b.right + 2; last.blur(); e.scrollLeft = 0; }
            out.push({k: e.tagName.toLowerCase() + '.' + [...e.classList].slice(0, 3).join('.') + (e.dataset.fit ? '[data-fit=' + e.dataset.fit + ']' : ''), over: e.scrollWidth - e.clientWidth, seen, wheel, geo: last ? (() => { const a = last.getBoundingClientRect(), b = e.getBoundingClientRect(); return [b.left, b.right, a.width].map(Math.round); })() : 0});
          }
          return out;
        });
        for (const s of found) { if (!s.wheel && !strips[s.k]) strips[s.k] = `${h} @${w} +${s.over}px`; if (s.seen === false) hid[s.k] = `${h} @${w} ${s.geo}`; }
      }
    }
    check('every sideways strip has arrows, a scroll bar or answers the plain wheel', !Object.keys(strips).length, strips);
    check('an item near the end of every strip scrolls fully into view on focus', !Object.keys(hid).length, hid);
    await p.context().close();
  },
  // ---------------------------------------------------------------- links: ctrl+click, middle click, right click
  async links(ui) {
    const p = await open({ui});
    await p.evaluate(() => { const S = TN.store, now = Date.now(), R = {}; [['movie:1003', 'Echo Valley', 2400, 6900], ['tv:1005:2:4', 'A Long Way Home', 1500, 3100], ['movie:1009', 'Salt and Iron', 900, 5400]].forEach((x, i) => { S.addHistory({key: x[0], label: x[1]}); R[x[0]] = {t: x[2], d: x[3], at: now + i}; }); localStorage.setItem('bn_player_resume', JSON.stringify(R)); });
    await goto(p, '#/menu', 600);
    const notLink = {}, noTab = {};
    for (const [h, sel] of [['#/', '#view .row .card:not(.logo)'], ['#/movies', '#view .row .card'], ['#/catalog/m=movie&v=list&path=%2Fmovie%2Fpopular', '#view .card'], ['#/search/matrix', '#view .card'], ['#/title/movie/603', '#view .row .card'], ['#/history', '#view .card, #view .hrow'], ['#/menu', '#view .tile'], ['rail', '#rail a, #rail button']]) {
      if (h !== 'rail') await goto(p, h, 1500);
      const el = p.locator(sel).filter({visible: true}).nth(1);
      if (!await el.count()) { noTab[h] = 'nothing found for ' + sel; continue; }
      const tag = await el.evaluate((e) => (e.closest('a[href]') || e.querySelector('a[href]') ? 'a' : e.tagName.toLowerCase() + '.' + e.className));
      if (tag !== 'a') { notLink[h] = tag; continue; }
      for (const [n, o] of [['ctrl+click', {modifiers: ['Control']}], ['middle click', {button: 'middle'}]]) {
        const u0 = p.url(), w = p.context().waitForEvent('page', {timeout: 2500}).catch(() => null);
        await el.click(o).catch(() => {});
        const t = await w;
        if (!t || p.url() !== u0) noTab[h + ' ' + n] = t ? 'a tab opened but this page moved too' : 'no tab; now at ' + p.url().split('/').slice(3).join('/');
        if (t) await t.close();
        if (p.url() !== u0) { await p.goBack(); await p.waitForTimeout(800); }
      }
    }
    check('title / menu items are real links on every screen', !Object.keys(notLink).length, notLink);
    check('ctrl+click and middle click open a tab and leave this page', !Object.keys(noTab).length, noTab);
    await p.evaluate(() => { for (const [id, l] of [['1001', 'Paper Moons'], ['1002', 'Blue Hour'], ['1003', 'Echo Valley'], ['1004', 'Red Desert']]) TN.store.addFav('movie', id, l); });
    for (const [w, hh] of [[1366, 768], [3840, 2160]]) {
      await p.setViewportSize({width: w, height: hh}); await goto(p, '#/menu', 500); await goto(p, '#/favs');
      if (await p.locator('#view .card').count() < 4) { check('favourites show the test titles', false, await p.locator('#view .card').count()); break; }
      const c = p.locator('#view .card').filter({visible: true}).nth(3); await c.scrollIntoViewIfNeeded();
      const b = await c.boundingBox(), pt = {x: b.x + b.width / 2, y: b.y + b.height / 3};
      await p.mouse.move(pt.x, pt.y); await p.mouse.click(pt.x, pt.y, {button: 'right'}); await p.waitForTimeout(300);
      const m = await p.evaluate(() => { const e = document.querySelector('.popmenu'); if (!e || !e.offsetWidth) return null; const r = e.getBoundingClientRect(); return {l: r.left, r: r.right, t: r.top, b: r.bottom, vw: innerWidth, vh: innerHeight, txt: [...e.children].map((x) => x.textContent.trim()), a: e.querySelectorAll('a[target=_blank]').length}; });
      await shot(p, `${ui}-ctx-${w}`);
      if (!m) { check(`right click at ${w} opens a menu (the browser's own)`, true); continue; }
      const near = (pt.x >= m.l - 30 && pt.x <= m.r + 30) && (pt.y >= m.t - 30 && pt.y <= m.b + 30);
      check(`the right-click menu opens at the mouse, inside the window (${w}x${hh})`, near && m.l >= 0 && m.r <= m.vw && m.t >= 0 && m.b <= m.vh, {click: pt, m});
      check(`the right-click menu of a title offers "open in a new tab" (${w}x${hh})`, m.a > 0 || m.txt.some((x) => /כרטיסי|לשונית|new tab|new window/i.test(x)), m.txt);
      await p.keyboard.press('Escape'); await p.waitForTimeout(150);
      check(`Escape closes the menu and the focus returns to the title (${w}x${hh})`, await p.evaluate(() => { const e = document.querySelector('.popmenu'); return !(e && e.offsetWidth) && !!document.activeElement.closest('.card'); }), await active(p));
    }
    await p.context().close();
  },
  // ---------------------------------------------------------------- search, Enter / Space / Escape, dialogs
  async keys(ui) {
    const p = await open({ui, lang: 'en'});
    await p.keyboard.press('/'); await p.waitForTimeout(700);
    const inField = () => p.evaluate(() => document.activeElement.tagName === 'INPUT');
    check('"/" puts the cursor in a search field', await inField(), [await active(p), await p.evaluate(() => location.hash)]);
    if (!await inField()) await p.evaluate(() => { const q = [...document.querySelectorAll('#view input,#q')].find((x) => x.offsetWidth && /text|search/.test(x.type)); if (q) q.focus(); });
    await p.keyboard.type('/mfk s 1'); await p.waitForTimeout(500);
    check('typing in search keeps every character', await p.evaluate(() => document.activeElement.value) === '/mfk s 1', [await p.evaluate(() => document.activeElement.value || ''), await active(p)]);
    await p.keyboard.press('Control+a'); await p.keyboard.type('matrix'); await p.waitForTimeout(700);
    await p.keyboard.press('Home'); await p.keyboard.press('ArrowRight'); await p.keyboard.type('X');
    check('arrows move the caret inside the text', await p.evaluate(() => document.activeElement.value) === 'mXatrix', await p.evaluate(() => document.activeElement.value || ''));
    await p.keyboard.press('Enter'); await p.waitForTimeout(2000);
    check('Enter searches', /search|hub/.test(await p.evaluate(() => location.hash)) && await p.locator('#view .card').count() > 0, await p.evaluate(() => location.hash));
    await goto(p, '#/movies'); await p.evaluate(() => document.activeElement.blur());
    await p.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', {key: '.', code: 'Slash', keyCode: 191, bubbles: true, cancelable: true}))); await p.waitForTimeout(500);
    check('the "/" shortcut works with a Hebrew keyboard layout', await inField() || /hub/.test(await p.evaluate(() => location.hash)), await active(p));
    // Enter on a card, Back returns to it
    await goto(p, '#/'); await goto(p, '#/movies'); await p.keyboard.press('Tab');
    await p.evaluate(() => { const l = [...document.querySelectorAll('#view .row .card')], c = l[Math.min(25, l.length - 1)]; c.focus(); c.scrollIntoView({block: 'center'}); }); await p.waitForTimeout(400);
    const k0 = await p.evaluate(() => [document.activeElement.dataset.key, Math.round(scrollY)]);
    await p.keyboard.press('Enter'); await p.waitForTimeout(1500);
    check('Enter on a title opens it', /#\/title\//.test(await p.evaluate(() => location.hash)));
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    check('Escape does not leave a page on a computer', /#\/title\//.test(await p.evaluate(() => location.hash)));
    await p.goBack(); await p.waitForTimeout(1800);
    const k1 = await p.evaluate(() => [document.activeElement.dataset.key, Math.round(scrollY)]);
    check('the browser Back returns to the same title and scroll place', k0[0] === k1[0] && Math.abs(k0[1] - k1[1]) < 60, [k0, k1]);
    // dialogs
    await goto(p, '#/title/movie/603', 1800);
    const act1 = p.locator('#acts button').filter({visible: true}).nth(1);
    const ins = () => p.evaluate(() => { const a = document.activeElement; return !!a.closest('#modal,#sheet,.dialog,#pop,[role=dialog],[role=alertdialog]'); });
    for (const [n, js] of [['sheet', "TN.modal('<div class=\"detail one\"><h3>T</h3><button class=\"btn\" id=\"d1\">A</button> <button class=\"btn ghost\" id=\"d2\">B</button></div>',{size:'m'});0"], ['confirmation', "TN.confirm({title:'T',text:'x',ok:'OK',danger:true}).then(r=>{window.__cf=r});0"]]) {
      await act1.focus(); const a0 = await active(p);
      await p.evaluate(js); await p.waitForTimeout(350);
      const first = await ins(); let all = true;
      for (let i = 0; i < 7; i++) { await p.keyboard.press(i % 3 === 2 ? 'Shift+Tab' : 'Tab'); if (!await ins()) all = false; }
      check(`${n}: the focus enters it and Tab stays inside`, first && all, [first, all, await active(p)]);
      await p.keyboard.press('Escape'); await p.waitForTimeout(350);
      check(`${n}: Escape closes it and the focus returns`, !await ins() && await active(p) === a0, [a0, await active(p)]);
    }
    await p.evaluate("window.__cf=null;TN.confirm({title:'T',text:'x',ok:'OK'}).then(r=>{window.__cf=r});0"); await p.waitForTimeout(300); await p.mouse.click(8, 400); await p.waitForTimeout(300);
    check('a click outside closes a confirmation as "no"', await p.evaluate(() => window.__cf) === false);
    await p.keyboard.press('Escape');
    // resize with typed text
    await goto(p, '#/hub'); await p.evaluate(() => { const i = [...document.querySelectorAll('#view input,#q')].find((x) => x.offsetWidth && /text|search/.test(x.type)); i.focus(); i.select(); }); await p.keyboard.type('keep me');
    for (const w of [800, 1366]) { await p.setViewportSize({width: w, height: 768}); await p.waitForTimeout(400); }
    check('resizing between layouts keeps the typed text and the focus', await p.evaluate(() => document.activeElement.value) === 'keep me', [await p.evaluate(() => document.activeElement.value || ''), await active(p)]);
    await p.keyboard.type('x'); await goto(p, '#/movies');
    check('a new page opens while the search list is open (not taken for a Back)', await p.evaluate(() => !document.querySelector('#view .hub_srcs,#view form.hub_form') && /movies/.test(location.hash) && !!document.querySelector('#view .row,#view .tile')), p.url());
    // text selection
    await goto(p, '#/title/movie/1004', 2500);
    const pb = await p.evaluate(() => { const e = [...document.querySelectorAll('#view .plotfull,#view .syn-t,#view .plot')].filter((x) => x.offsetWidth && x.textContent.length > 5 && !x.querySelector('p')).pop(); if (!e) return null; e.scrollIntoView({block: 'center'}); const r = e.getBoundingClientRect(); return {x: r.left, y: r.top, w: r.width, h: r.height, c: e.className}; });
    if (pb) { await p.mouse.move(pb.x + pb.w - 4, pb.y + 10); await p.mouse.down(); await p.mouse.move(pb.x + pb.w - 180, pb.y + 12, {steps: 5}); await p.mouse.up(); }
    check('the plot text can be selected with the mouse', pb && await p.evaluate(() => getSelection().toString().length > 5), pb);
    check('no script errors', !p.errs.length, p.errs.slice(0, 4));
    await p.context().close();
  },
  async late(ui) {
    { // two modules that finish loading together: the page on the screen is still drawn (app.js rerouteSoon)
      const p = await open({ui});
      await p.evaluate(() => { new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.tagName === 'SCRIPT' && /catalog.js/.test(n.src)) n.addEventListener('load', () => { window.__second = 1; TN.registerPage('stats', () => {}); }); }).observe(document.head, {childList: true}); });
      await goto(p, '#/movies', 5000);
      const r = await p.evaluate(() => [!!window.__second, document.querySelectorAll('#view .card:not(.skel)').length, document.querySelectorAll('#view .skel').length]);
      if (!r[0]) skip('a page is drawn when a second module registers at the same moment', 'catalog.js was already loaded'); else check('a page is drawn when a second module registers at the same moment (not an endless skeleton)', r[1] > 0, {secondRegistered: r[0], cards: r[1], skeletons: r[2]});
      await p.context().close();
    }
    const p = await open({ui, delay: 2500}, '#/movies');
    await p.waitForTimeout(700);
    await p.keyboard.press('ArrowDown'); await p.waitForTimeout(100); const a = await active(p);
    await p.waitForTimeout(4500); const b = await active(p);
    check('lists that load late do not throw the focus away', a === 'body' || b !== 'body', [a, b]);
    for (let i = 0; i < 12 && !await p.evaluate(() => !!document.activeElement.closest('#view .card')); i++) { await p.keyboard.press('ArrowDown'); await p.waitForTimeout(60); }
    check('the arrows reach the titles of a late list', await p.evaluate(() => !!document.activeElement.closest('#view .card')), await active(p));
    await p.context().close();
    const q = await open({ui, delay: 2500}, '#/hub');
    await q.waitForTimeout(500);
    await q.evaluate(() => { const i = [...document.querySelectorAll('#view input,#q')].find((x) => x.offsetWidth && /text|search/.test(x.type)); i.focus(); }); await q.keyboard.type('ab', {delay: 50}); await q.waitForTimeout(4500); await q.keyboard.type('cd');
    check('answers that arrive late do not take the focus or text from the search field', await q.evaluate(() => document.activeElement.value) === 'abcd', [await q.evaluate(() => document.activeElement.value || ''), await active(q)]);
    await q.context().close();
  },
  // ---------------------------------------------------------------- the link list
  async ladder(ui) {
    for (const lang of ['he', 'en']) {
      const p = await open({ui, lang}, '#/title/movie/603');
      await p.waitForSelector('#acts button'); await p.keyboard.press('Tab');
      await p.evaluate(() => (document.querySelector('#acts [data-autofocus]') || document.querySelector('#acts button')).focus()); const a0 = await active(p);
      await p.keyboard.press('Enter');
      if (!await p.waitForSelector('#src_list .src_row').catch(() => null)) { check(`${lang}: the link list opens with Enter`, false); await p.context().close(); continue; }
      await p.waitForTimeout(2000); await shot(p, `${ui}-ladder-${lang}`);
      const rows = p.locator('#src_list .src_row').filter({visible: true});
      check(`${lang}: the link list opens with Enter and the focus is on a link or a filter`, await p.evaluate(() => !!document.activeElement.closest('#sheet .src_row,#sheet .chip,#src_best')), await active(p));
      await rows.first().focus(); const r0 = await active(p); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(100);
      check(`${lang}: arrows walk the links`, await p.evaluate(() => [...document.querySelectorAll('#src_list .src_row')].indexOf(document.activeElement)) === 1, [r0, await active(p)]);
      const bb = await rows.first().boundingBox(); await p.mouse.move(5, 5); await p.mouse.move(9, 12); const l0 = await rows.first().evaluate((e) => window.__look(e));
      await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2, {steps: 3}); const l1 = await rows.first().evaluate((e) => window.__look(e));
      check(`${lang}: a link changes under the mouse`, l0 !== l1);
      const clip = await p.evaluate(() => [...document.querySelectorAll('#sheet button,#sheet a')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && !e.closest('[data-fit="scroll"],.chips') && (r.left < -1 || r.right > innerWidth + 1); }).map(window.__name));
      check(`${lang}: nothing in the link list sticks out sideways`, !clip.length, clip);
      await p.keyboard.press('Escape'); await p.waitForTimeout(500);
      check(`${lang}: Escape closes the link list and the focus returns to Play`, await active(p) === a0, [a0, await active(p)]);
      await p.context().close();
    }
  },
  // ---------------------------------------------------------------- wide screens and window resizing: no sideways page, no control cut off, readable text
  async wide(ui) {
    const probe = () => { const W = innerWidth, cut = [], tiny = []; for (const e of document.querySelectorAll('#view button,#view a,#view input,#view select,header button,nav button,nav a')) { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || e.closest('[data-fit="scroll"],.row,.chips,[inert],[aria-hidden="true"]')) continue; let sc = false; for (let q = e.parentElement; q && q !== document.body; q = q.parentElement) if (/auto|scroll/.test(getComputedStyle(q).overflowX) && q.scrollWidth > q.clientWidth + 2) { sc = true; break; } if (!sc && (r.left < -1 || r.right > W + 1)) cut.push(window.__name(e)); }
      for (const e of document.querySelectorAll('#view *')) { if (!e.childNodes.length || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue; const r = e.getBoundingClientRect(); if (!r.width || e.closest('[aria-hidden="true"]')) continue; if (parseFloat(getComputedStyle(e).fontSize) < 11) tiny.push(window.__name(e)); }
      return {ox: document.documentElement.scrollWidth - document.documentElement.clientWidth, cut: cut.slice(0, 5), tiny: [...new Set(tiny)].slice(0, 5)}; };
    for (const [w, h, lang] of ui === 'v10' ? [[1920, 1080, 'he'], [3840, 2160, 'en'], [3840, 2160, 'he']] : [[1920, 1080, 'he']]) {
      const p = await open({ui, w, h, lang}), bad = {};
      for (const hs of ui === 'v10' ? PAGES : MAIN) { await goto(p, hs); const r = await p.evaluate(probe); if (r.ox > 2 || r.cut.length || r.tiny.length) bad[hs] = r; }
      check(`${w}x${h} ${lang}: every page fits, nothing cut off, text >= 11 px`, !Object.keys(bad).length, bad);
      await p.context().close();
    }
    const p = await open({ui, w: 1366, h: 768}), bad = {};
    for (const hs of ['#/', '#/title/movie/603', '#/settings', '#/premium', '#/help']) { await goto(p, hs);
      for (const [w, h] of [[1280, 720], [1024, 700], [800, 600], [600, 800], [1920, 1080], [2560, 1440]]) { await p.setViewportSize({width: w, height: h}); await p.waitForTimeout(350); const r = await p.evaluate(probe); if (r.ox > 2 || r.cut.length) bad[hs + ' ' + w] = r; } await p.setViewportSize({width: 1366, height: 768}); }
    check('window resizing (600..2560): every page re-fits', !Object.keys(bad).length, bad);
    check('no script errors', !p.errs.length, p.errs.slice(0, 4));
    await p.context().close();
  },
  // ---------------------------------------------------------------- the player
  async player(ui) {
    for (const [w, h, lang] of ui === 'v10' ? [[1366, 768, 'he'], [1920, 1080, 'en'], [3840, 2160, 'he']] : [[1366, 768, 'he']]) {
      const z = `${w} ${lang}: `;
      const p = await open({ui, w, h, lang}, '#/title/movie/603');
      await p.waitForSelector('#acts button'); await p.locator('#acts button').first().focus(); const a0 = await active(p);
      await play(p); await shot(p, `${ui}-player-${w}`);
      const root = () => p.evaluate(() => document.querySelector('.pl-root').focus({preventScroll: true}));
      await root();
      let v = await vid(p);
      if (v.paused) { await p.keyboard.press('Space'); await p.waitForTimeout(300); v = await vid(p); }
      check(z + 'the player plays', !v.paused, v);
      await p.keyboard.press('Space'); await p.waitForTimeout(200); check(z + 'Space pauses', (await vid(p)).paused);
      await p.keyboard.press('Space'); await p.waitForTimeout(200);
      await p.keyboard.press('3'); await p.waitForTimeout(500); const t0 = (await vid(p)).t;
      await p.keyboard.press('ArrowRight'); await p.waitForTimeout(1200); const t1 = (await vid(p)).t; await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(1200); const t2 = (await vid(p)).t;
      check(z + 'Right / Left arrows seek forward / back', t1 - t0 > 5 && t1 - t2 > 5, [t0, t1, t2]);
      const vo = (await vid(p)).vol; await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); const vd = (await vid(p)).vol; await p.keyboard.press('ArrowUp');
      check(z + 'Up / Down change the volume', vd === vo - 10 && (await vid(p)).vol === vo - 5, [vo, vd, (await vid(p)).vol]);
      await p.keyboard.press('m'); const mu = (await vid(p)).muted; await p.keyboard.press('m'); check(z + 'm mutes', mu && !(await vid(p)).muted);
      await p.keyboard.press('f'); await p.waitForTimeout(500); check(z + 'f opens full screen', (await vid(p)).fs);
      const cur = () => p.evaluate(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 3); return [getComputedStyle(e).cursor, window.__name(e), document.querySelector('.pl-root').className]; });
      await p.mouse.move(w / 2, h / 3); await p.mouse.move(w / 2 + 9, h / 3 + 9); await p.waitForTimeout(150);
      const c0 = await cur(); await p.waitForTimeout(3600); const c1 = await cur();
      check(z + 'the cursor hides in full screen after 3 s and shows on movement', c0[0] !== 'none' && c1[0] === 'none', [c0, c1]);
      await p.keyboard.press('f'); await p.waitForTimeout(500); check(z + 'f leaves full screen', !(await vid(p)).fs);
      // a mouse click on a button, then the shortcuts
      await p.mouse.move(w / 2, h / 3); await p.mouse.move(w / 2 + 5, h / 3 + 5);
      const mb = await p.evaluate(() => { const b = [...document.querySelectorAll('.pl-root button')].find((x) => x.offsetWidth && /mute|השתק|עוצמ|sound|volume/i.test((x.getAttribute('aria-label') || '') + ' ' + x.title)); if (!b) return null; const r = b.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2, n: window.__name(b)}; });
      if (mb) {
        await p.mouse.click(mb.x, mb.y); await p.waitForTimeout(150); const s0 = await vid(p);
        await p.keyboard.press('Space'); await p.waitForTimeout(250); const s = await vid(p);
        check(z + 'after a mouse click on Mute, Space still plays / pauses', s.paused !== s0.paused && s.muted === s0.muted, {button: mb.n, muted: [s0.muted, s.muted], paused: [s0.paused, s.paused]});
        await root(); if (s.paused) await p.keyboard.press('Space');
        await p.mouse.move(w / 2, h / 3); await p.mouse.click(mb.x, mb.y); await p.waitForTimeout(150);
        const q0 = (await vid(p)).t; await p.keyboard.press('ArrowRight'); await p.waitForTimeout(1000); const q1 = (await vid(p)).t;
        check(z + 'after a mouse click on a button, the Right arrow still seeks', q1 - q0 > 5, [q0, q1, await active(p)]);
      } else skip(z + 'shortcuts after a click on a button', 'mute button not found');
      await root(); await p.waitForTimeout(400);
      v = await vid(p); await p.mouse.click(w / 2, h / 4); await p.waitForTimeout(600); check(z + 'a click on the picture plays / pauses', (await vid(p)).paused !== v.paused);
      await p.waitForTimeout(300); v = await vid(p); await p.mouse.dblclick(w / 2, h / 4); await p.waitForTimeout(700); const v2 = await vid(p); check(z + 'a double click toggles full screen and keeps playing as before', v2.fs && v2.paused === v.paused, [v, v2]);
      if (v2.fs) { await p.keyboard.press('f'); await p.waitForTimeout(500); }
      // seek bar with the mouse
      await p.mouse.move(w / 2 + 20, h / 3); await p.mouse.move(w / 2, h / 3);
      const sb = await p.evaluate(() => { const r = document.querySelector('.pl-root .pl-seek,.pl-root [role=slider]').getBoundingClientRect(); return {x: r.left, w: r.width, y: r.top + r.height / 2}; });
      const sx = sb.x + sb.w * 0.5; await p.mouse.move(sx, sb.y - 60); await p.mouse.move(sx, sb.y);
      const bub = await p.evaluate(() => { const b = document.querySelector('.pl-root .pl-bubble'); if (!b) return null; const r = b.getBoundingClientRect(); return {x: (r.left + r.right) / 2, t: b.textContent, w: r.width}; });
      await p.mouse.click(sx, sb.y); await p.waitForTimeout(700);
      check(z + 'the seek bar shows the time under the mouse and a click goes there', Math.abs((await vid(p)).t - 300) < 15 && (!bub || (bub.w > 0 && Math.abs(bub.x - sx) < 12)), [bub, sb, (await vid(p)).t]);
      for (const [k, n] of [['s', 'subtitles'], ['a', 'audio']]) {
        await root(); await p.mouse.move(w / 2 + Math.random() * 50, h / 3); await p.keyboard.press(k); await p.waitForTimeout(700);
        const o = await p.evaluate(() => { const e = document.querySelector('.pl-panel'), r = e.getBoundingClientRect(); return {open: !e.hidden && r.width > 0, in: r.left >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, foc: e.contains(document.activeElement)}; });
        check(z + `the ${n} menu opens with "${k}", inside the window, with the focus`, o.open && o.in && o.foc, o); await shot(p, `${ui}-panel-${n}-${w}`);
        if (!o.open) continue;
        const f0 = await active(p); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(80);
        const many = await p.evaluate(() => [...document.querySelectorAll('.pl-panel button')].filter((b) => b.offsetWidth && !b.disabled).length);
        check(z + `${n} menu: arrows move inside`, many < 3 || await active(p) !== f0, [f0, await active(p), many]);
        const txt = await p.evaluate(() => { const i = [...document.querySelectorAll('.pl-panel input')].find((x) => x.offsetWidth && /text|search/.test(x.type)); if (i) { i.focus(); return i.type; } const x = document.createElement('input'); x.type = 'text'; x.id = '__fld'; document.querySelector('.pl-panel').append(x); x.focus(); return 'text'; });   // (the AI language filter is such a field; without AI a stand-in)
        if (txt) { const b = await vid(p); await p.keyboard.type('f m s'); await p.waitForTimeout(150); const a = await vid(p); check(z + `${n} menu: typing in its field does not run shortcuts`, a.fs === b.fs && a.muted === b.muted && a.paused === b.paused && /f m s$/.test(await p.evaluate(() => document.activeElement.value || '')), [b, a]); } 
        await p.keyboard.press('Escape'); await p.waitForTimeout(200); if (await p.evaluate(() => { const e = document.querySelector('.pl-panel'); return e && !e.hidden; })) { await p.keyboard.press('Escape'); await p.waitForTimeout(150); }
        check(z + `${n} menu: Escape closes the menu, not the player`, await p.evaluate(() => { const e = document.querySelector('.pl-panel'); return !!e && e.hidden; }));
      }
      const cnt = await p.evaluate(() => document.querySelectorAll('.pl-root .pl-bottom button,.pl-root .pl-top button').length);
      const noH = [], noF = [], Q = '.pl-root .pl-bottom button,.pl-root .pl-top button';
      for (let i = 0; i < cnt; i++) {
        await p.mouse.move(w / 2, h / 3 + (i % 2));
        const b = await p.evaluate(([n, q]) => { const e = document.querySelectorAll(q)[n]; if (!e || !e.offsetWidth || e.disabled) return null; const r = e.getBoundingClientRect(); document.querySelector('.pl-root').focus(); return {x: r.left + r.width / 2, y: r.top + r.height / 2, n: window.__name(e), l: window.__look(e)}; }, [i, Q]);
        if (!b) continue;
        await p.mouse.move(b.x, b.y, {steps: 2}); if (await p.evaluate(([n, q]) => window.__look(document.querySelectorAll(q)[n]), [i, Q]) === b.l) noH.push(b.n);
        await p.mouse.move(w / 2, h / 3);
        if (await p.evaluate(([n, q]) => { const e = document.querySelectorAll(q)[n]; e.focus({focusVisible: true}); return window.__look(e); }, [i, Q]) === b.l) noF.push(b.n);
      }
      check(z + 'player buttons change under the mouse', cnt && !noH.length, noH); check(z + 'player buttons show the keyboard focus', cnt && !noF.length, noF);
      await p.setViewportSize({width: 700, height: 600}); await p.waitForTimeout(500);
      const out = await p.evaluate(() => [...document.querySelectorAll('.pl-root button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).map(window.__name));
      check(z + 'resizing the window while playing keeps the player and its buttons inside', !!(await vid(p)) && !out.length, out);
      await p.setViewportSize({width: w, height: h}); await p.waitForTimeout(500);
      await root(); await p.keyboard.press('Escape'); await p.waitForTimeout(1000);
      const still = await vid(p); if (still) { await p.keyboard.press('Escape'); await p.waitForTimeout(700); }
      check(z + 'Escape leaves the player and the focus returns', !still && await active(p) === a0, [a0, await active(p), still]);
      check(z + 'no script errors', !p.errs.length, p.errs.slice(0, 4));
      await p.context().close();
    }
  },
  // ---------------------------------------------------------------- live TV
  async live(ui) {
    const p = await open({ui}, '#/live');
    await p.waitForTimeout(1500); await shot(p, ui + '-live');
    const cards = p.locator('#view .card:not(.skel)').filter({visible: true}), n = await cards.count();
    check('live TV shows channels', n > 0, n);
    if (n) {
      await p.keyboard.press('Tab'); await cards.first().focus(); const a0 = await active(p); await p.keyboard.press('Enter'); await p.waitForTimeout(2500); await shot(p, ui + '-live-open');
      const o = await p.evaluate(() => ({sheet: !!(document.querySelector('#sheet') || {}).offsetWidth, v: !!document.querySelector('#iptv_v,.pl-root video'), foc: !!document.activeElement.closest('#sheet,#modal,.pl-root')}));
      const ov = await p.evaluate(() => { const c = document.querySelector('#modal .close'), h = document.querySelector('#sheet h1,#sheet h2,#sheet h3'); if (!c || !h) return null; const g = document.createRange(); g.selectNodeContents(h); const a = c.getBoundingClientRect(), b = g.getBoundingClientRect(); return a.width && b.width ? [Math.round(Math.min(a.right, b.right) - Math.max(a.left, b.left)), Math.round(Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))] : null; });
      check('the Back button of the channel screen does not cover the channel name', !ov || ov[0] <= 0 || ov[1] <= 0, {overlapPx: ov});
      check('Enter on a channel opens it with the focus inside', (o.sheet || o.v) && o.foc, [o, await active(p)]);
      if (await p.evaluate(() => !!document.querySelector('#iptv_v'))) {
        const m0 = await p.evaluate(() => { const v = document.querySelector('#iptv_v'); v.hidden = false; v.style.display = 'block'; v.src = location.origin + '/__t.wav'; window.__fs = 0; Element.prototype.requestFullscreen = function () { window.__fs++; return Promise.resolve(); }; return document.querySelector('#iptv_v').muted; });
        await p.keyboard.press('f'); await p.keyboard.press('m'); await p.waitForTimeout(200);
        const r = await p.evaluate(() => [window.__fs, document.querySelector('#iptv_v').muted]);
        check('a live channel answers f (full screen) and m (mute) like the film player', r[0] > 0 && r[1] !== m0, {fullscreenCalls: r[0], muted: [m0, r[1]], focus: await active(p)});
      }
      for (let i = 0; i < 3 && await p.evaluate(() => !!document.querySelector('.pl-root') || !!(document.querySelector('#sheet') || {}).offsetWidth); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(400); }
      check('Escape closes the channel and the focus returns to it', await active(p) === a0, [a0, await active(p)]);
    }
    check('no script errors', !p.errs.length, p.errs.slice(0, 4));
    await p.context().close();
  },
};

const t00 = Date.now();
for (const ui of UIS) for (const k of Object.keys(T)) {
  if (ONLY && !ONLY.includes(k)) continue;
  where = ui + ' ' + k;
  try { await T[k](ui); } catch (e) { check('the group ran to its end', false, String(e.stack || e).split('\n').slice(0, 8).join(' / ')); }
  for (const c of browser.contexts()) await c.close().catch(() => {});
}
await browser.close(); server.close(); server.closeAllConnections();
try { fs.rmSync(tmp, {recursive: true, force: true}); } catch (e) { /* in use */ }
console.log('\ngroup                ok  fail  skip');
for (const g of new Set(results.map((r) => r.where))) { const l = results.filter((r) => r.where === g); console.log(g.padEnd(18), String(l.filter((r) => r.ok === true).length).padStart(4), String(l.filter((r) => r.ok === false).length).padStart(5), String(l.filter((r) => r.ok === null).length).padStart(5)); }
const bad = results.filter((r) => r.ok === false).length;
console.log(`\ncomputer gate: ${bad ? 'FAIL' : 'PASS'} - ${results.filter((r) => r.ok).length} ok, ${bad} failed, ${Math.round((Date.now() - t00) / 1000)} s`);
if (arg('json', '')) fs.writeFileSync(arg('json', ''), JSON.stringify(results, null, 1));
process.exit(bad ? 1 : 0);
