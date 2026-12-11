// V10 release gate: REMOTE CONTROL (TV browser / Android TV WebView). Keys only: no pointer, no physical keyboard.
//   node src/qa/v10/gate_remote.mjs [--web <folder>] [--pw %TEMP%/bn-v10-pw] [--only crawl,back,rail,osk,player,late,hold,fields,live,input,activate,imebridge,grid]
//        [--screens home,live] [--modes v10-he-1920,...] [--json out.json] [--shots dir]
// Serves a temp COPY of web/ with a small node server; every outside host is mocked or aborted. Exit 1 = a failure.
// crawl: breadth-first walk with the four arrows from the first focus; every visible control must be reached, lie on the
//        screen when focused (not covered), keep a visible focus mark; text >= 1.48 % of the height (16 px at 1080).
// "key Back" = Escape (TV browsers); "app Back" = history.back() (a browser, an older app); "native Back" = TNBack(), what
// android MainActivity.goBack() asks first. input = held OK, the PIN pad, toasts, a field passed with the arrows, player cards.
import {createRequire} from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import links from './mock_links.mjs';
import media from './mock_media.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const {chromium} = createRequire(path.join(arg('pw', process.env.BN_PW || path.join(os.tmpdir(), 'bn-v10-pw')), 'package.json'))('playwright');
const ONLY = arg('only', 'crawl,back,rail,osk,player,late,hold,fields,live,input,activate,imebridge,grid').split(','), SCR = arg('screens', ''), SHOTS = arg('shots', '');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'bn-gate-remote-'));
fs.cpSync(arg('web', path.join(HERE, '..', '..', '..', 'web')), TMP, {recursive: true, filter: (s) => !/[\\/](tests|_samples)([\\/]|$)/.test(s)});
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.webmanifest': 'application/json', '.ico': 'image/x-icon'};
const srv = http.createServer((q, r) => {
  let f = path.normalize(path.join(TMP, decodeURIComponent(new URL(q.url, 'http://x').pathname)));
  if (!f.startsWith(TMP)) { r.writeHead(403); return r.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store'});
  fs.createReadStream(f).pipe(r);
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const BASE = 'http://127.0.0.1:' + srv.address().port + '/';
const TV_UA = 'Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2 Build/RTT2.211109.001) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Android TV';

// mode = ui-lang-width; 960 = what an Android TV WebView reports on a 1080p streamer (density 2)
const MODES = arg('modes', 'v10-he-1920,v10-en-1280,v10-he-960,old-he-1280').split(',').map((s) => { const [ui, lang, w] = s.split('-'); return {id: s, ui, lang, w: +w, h: +w * 9 / 16}; });
const MAIN = ['home', 'movies', 'title', 'search', 'live', 'settings', 'menu', 'ladder'];
const SCREENS = {home: '#/', menu: '#/menu', movies: '#/movies', tv: '#/tv', catalog: '#/catalog/m=movie&v=list&path=%2Fmovie%2Fpopular', title: '#/title/movie/603', series: '#/title/tv/1399',
  hub: '#/hub', search: '#/search/matrix', searchhist: '#/searchhist', browse: '#/browse', live: '#/live', livesrc: '#/live/sources', radio: '#/radio', youtube: '#/youtube', topics: '#/topics',
  telegram: '#/telegram', tglogin: '#/tglogin', favs: '#/favs', history: '#/history', library: '#/library', users: '#/users', mysources: '#/mysources', srcedit: '#/srcedit', aio: '#/aio', services: '#/services',
  device: '#/device', devcheck: '#/devcheck', backup: '#/backup', gdrive: '#/gdrive', drives: '#/drives', settings: '#/settings', playback: '#/settings/playback', accounts: '#/settings/accounts', data: '#/settings/data',
  sources: '#/settings/sources', sleepset: '#/settings/sleep', appset: '#/settings/app', sleep: '#/sleep', stats: '#/stats', help: '#/help', status: '#/status', about: '#/about', ladder: '#/title/movie/603'};
const rows = [];
const add = (mode, check, ok, info) => { rows.push({mode, check, ok: !!ok, info: info || ''}); console.log((ok ? 'ok    ' : 'FAIL  ') + mode.padEnd(13) + check + (info ? '  | ' + info : '')); };

async function open(browser, m, hash, extra) {
  const ctx = await browser.newContext({viewport: {width: m.w, height: m.h}, deviceScaleFactor: 1, userAgent: TV_UA, locale: m.lang === 'he' ? 'he-IL' : 'en-US', timezoneId: 'Asia/Jerusalem', colorScheme: 'dark', serviceWorkers: 'block'});
  await ctx.addInitScript(([lang, v10]) => {
    if (localStorage.getItem('__g')) return;
    localStorage.setItem('__g', '1');
    localStorage.setItem('bn_cfg', JSON.stringify({lang, tmdb: 'mock-test-key'}));
    localStorage.setItem('bn_sources_addons', JSON.stringify(['https://bench-addon.test/addon']));
    localStorage.setItem('bn_ui_v10', v10 ? '1' : '0');   // M+R: V10 is the default, the old look needs an explicit 0
  }, [m.lang, m.ui === 'v10']);
  await media(ctx); await links(ctx, {raster: !!(extra && extra.raster)});
  if (extra && extra.slow) await ctx.route(/api\.themoviedb\.org/, async (rt) => { await new Promise((r) => setTimeout(r, extra.slow)); await rt.fallback().catch(() => {}); });
  const page = await ctx.newPage();
  page.errs = []; page.on('pageerror', (e) => page.errs.push(String(e.message).slice(0, 120)));
  await page.goto(BASE + hash, {waitUntil: 'load'});
  await page.waitForTimeout(extra && extra.wait != null ? extra.wait : 3000);
  return page;
}
const who = (page) => page.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return 'BODY';
  return a.tagName.toLowerCase() + (a.id ? '#' + a.id : '') + '.' + String(a.className).split(' ').slice(0, 2).join('.') + ' "' + String(a.getAttribute('aria-label') || a.textContent || a.value || '').trim().replace(/\s+/g, ' ').slice(0, 28) + '"'; });
const press = async (page, k, ms) => { await page.keyboard.press(k); await page.waitForTimeout(ms == null ? 250 : ms); };
const shot = async (page, n) => { if (SHOTS) { fs.mkdirSync(SHOTS, {recursive: true}); await page.screenshot({path: path.join(SHOTS, n + '.png')}); } };
// a key the desktop keyboard has no name for (media, channel), as the TV browser sends it
const tvKey = (page, key, keyCode) => page.evaluate(([k, c]) => { const e = new KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true}); Object.defineProperty(e, 'keyCode', {value: c || 0}); (document.activeElement || document.body).dispatchEvent(e); }, [key, keyCode]);

// the crawl runs in the page: the app's own key handler moves the focus synchronously
function crawl(page, osk) {
  return page.evaluate(async (oskToo) => {
    let lastText = null;
    const onF = (e) => { if (window.BN_OSK && BN_OSK.isText(e.target)) lastText = e.target; };
    document.addEventListener('focusin', onF, true);
    const SEL = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"]),[role=button]';
    const sheet = document.querySelector('#modal:not([hidden])'), pl = document.querySelector('.pl-root');
    const scope = pl || (sheet && sheet.getClientRects().length ? sheet : 0) || document.body;
    const vis = (e) => { if (!e.getClientRects().length || e.closest('[hidden],[inert],.skip') || (e.closest('details:not([open])') && !e.closest('summary'))) return false; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 2 && r.height > 2 && c.visibility !== 'hidden'; };
    const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + String(e.className).split(' ').slice(0, 2).join('.') + ' "' + String(e.getAttribute('aria-label') || e.textContent || e.placeholder || e.type || '').trim().replace(/\s+/g, ' ').slice(0, 26) + '"';
    const look = (e) => { const g = (x, p) => { const c = getComputedStyle(x, p); return [c.outlineStyle === 'none' ? '' : c.outlineStyle + c.outlineWidth + c.outlineColor, c.boxShadow, c.backgroundColor, c.borderColor, c.transform].join('|'); };
      return [g(e), g(e, '::after'), g(e.firstElementChild || e), g(e.parentElement)].join('~'); };
    let start = document.activeElement; const W = innerWidth, H = innerHeight, box = (r) => ' [' + [r.left, r.top, r.right, r.bottom].map(Math.round) + ']';
    const out = {first: start && start !== document.body ? name(start) : 'BODY', lost: [], off: [], safe: [], covered: [], nomark: [], small: {}, states: 0};
    const seen = new Set(), q = [], t0 = performance.now();
    if (start === document.body) { document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true, cancelable: true})); start = document.activeElement; }      // no first focus: one arrow must find one
    if (start !== document.body) { seen.add(start); q.push(start); }
    while (q.length && out.states < 420 && performance.now() - t0 < 60000) {
      const n = q.shift(); out.states++;
      for (const k of ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']) {
        if (!n.isConnected) break;
        n.focus({preventScroll: true});
        { const z = n.getBoundingClientRect(); if (z.top < 0 || z.bottom > innerHeight) n.scrollIntoView({block: 'nearest'}); }      // as after a real move: the walk looks only near the screen
        if (document.activeElement !== n && window.BN_OSK && BN_OSK.isText(n)) { BN_OSK.close(true); n.focus({preventScroll: true}); }      // the viewer closed the keyboard with its X
        if (!oskToo && !(window.BN_OSK && BN_OSK.isText(n))) { const o = document.querySelector('.osk'); if (o) o.hidden = true; }      // the app hides its bar 250 ms after the field lost the focus
        const go = () => n.dispatchEvent(new KeyboardEvent('keydown', {key: k, bubbles: true, cancelable: true}));
        go();
        // the viewer presses on: long text between two controls scrolls under the key, a caret walks to the end of its box
        if (n === document.activeElement && /Down|Up/.test(k)) for (let i = 0, y = 0, z; i < 60 && n === document.activeElement && (z = scrollY + n.scrollTop, i === 0 || z !== y); i++) { y = z; go(); }
        if (n === document.activeElement && /Left|Right/.test(k) && n.value && n.selectionStart != null) for (const at of [0, n.value.length]) if (n === document.activeElement) { n.setSelectionRange(at, at); go(); }
        const a = document.activeElement;
        if (!a || a === document.body) { if (vis(n)) out.lost.push(name(n) + ' ' + k); continue; }
        if (a.closest('.osk') && !oskToo) {                        // a field opened the keyboard: the field itself was reached
          const f = BN_OSK.target ? BN_OSK.target() : lastText; if (f && !seen.has(f)) { seen.add(f); q.push(f); }
          continue;
        }
        if (seen.has(a)) continue;
        seen.add(a); q.push(a);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));     // as the viewer sees it after the move
        const r = a.getBoundingClientRect();
        if (a !== document.activeElement || r.height > H * 0.9) continue;
        if (r.left < -2 || r.right > W + 2 || r.top < -2 || r.bottom > H + 2) out.off.push(name(a) + box(r));
        else {
          if (r.left < W * .02 || r.right > W * .98 || r.top < H * .02 || r.bottom > H * .98) out.safe.push(name(a) + box(r));
          const c = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
          if (c && !c.closest('.osk') && !a.contains(c) && !c.contains(a) && !(a.labels && [...a.labels].some((l) => l.contains(c)))) out.covered.push(name(a) + ' by ' + name(c));
        }
        const f = look(a); a.blur(); const g = look(a); a.focus({preventScroll: true});
        if (f === g) out.nomark.push(name(a));
      }
    }
    out.capped = q.length > 0;
    const all = [...scope.querySelectorAll(SEL)].filter(vis);
    out.total = all.length;
    const gone = new Set([...seen].filter((e) => !e.isConnected).map(name));          // redrawn under the walk: the same control by name
    out.missed = out.capped ? [] : all.filter((e) => !seen.has(e) && !e.querySelector(SEL) && !(e.closest('.osk') && !oskToo) && !gone.has(name(e)) && !e.matches('.cat-fav[tabindex="-1"]')).map((e) => name(e) + (e.tabIndex < 0 ? ' (tabindex -1)' : ''));
    const w = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT); let t;
    while ((t = w.nextNode())) {
      const p = t.parentElement;
      if (!t.data.trim() || !p || !vis(p) || p.closest('script,style,svg,.osk')) continue;
      const s = parseFloat(getComputedStyle(p).fontSize);
      if (s / H < 0.0147 && !p.closest(".tp-pv")) { const k = Math.round(s * 10800 / H) / 10 + 'px@1080 ' + p.tagName.toLowerCase() + '.' + String(p.className).split(' ')[0] + ' in .' + String((p.parentElement || p).className).split(' ')[0]; out.small[k] = (out.small[k] || 0) + 1; }
    }
    document.removeEventListener('focusin', onF, true);
    return out;
  }, !!osk);
}
const few = (a, n) => a.length + (a.length ? ': ' + [...new Set(a)].slice(0, n || 5).join('; ') : '');
async function ladder(page) {
  await page.waitForSelector('#acts button', {timeout: 15000});
  await page.evaluate(() => (document.querySelector('#acts [data-autofocus]') || document.querySelector('#acts button')).focus());
  await press(page, 'Enter', 5500);
}
const FIELD = '#view input[type=search],#view input[type=text],#view input:not([type])';
const MENUB = '.pl-root .pl-row button,.pl-root .pl-top button';

const T = {
  async crawl(b, m) {
    for (const [n, h] of Object.entries(SCREENS)) {
      if (SCR ? !SCR.split(',').includes(n) : m !== MODES[0] && !MAIN.includes(n)) continue;
      const p = await open(b, m, h);
      try {
        if (n === 'ladder') await ladder(p);
        await shot(p, m.id + '-' + n);
        if (n === 'ladder') add(m.id, 'ladder: the first focus is a working link', await p.evaluate(() => document.activeElement.matches('.src_row:not(.dead),#src_best .src_play')), await who(p));
        const r = await crawl(p), sm = Object.keys(r.small), bad = [];
        if (r.first === 'BODY') bad.push('no first focus'); else if (/^(input|textarea)/.test(r.first) && !/checkbox|radio|switch/.test(r.first)) { if (await p.evaluate(() => !!document.querySelector('.osk_kbd:not([hidden])'))) bad.push('the first focus is a field and the keyboard is open ' + r.first); };
        for (const k of ['lost', 'missed', 'off', 'safe', 'covered', 'nomark']) if (r[k].length) bad.push(k + ' ' + few(r[k]));
        if (sm.length) bad.push('small text ' + few(sm));
        if (p.errs.length) bad.push('page error ' + p.errs[0]);
        add(m.id, 'crawl ' + n, !bad.length, (bad.join(' || ') || 'first ' + r.first) + ' (' + r.states + '/' + r.total + (r.capped ? ', capped' : '') + ')');
      } catch (e) { add(m.id, 'crawl ' + n, false, 'script: ' + String(e.message).split('\n')[0]); }
      await p.context().close();
    }
  },
  async back(b, m) {
    const fwd = m.lang === 'he' ? 'ArrowLeft' : 'ArrowRight', TITLE = '#/title/movie/603';
    for (const [kind, back] of [['key', (p) => press(p, 'Escape', 1800)], ['app', async (p) => { await p.evaluate(() => history.back()); await p.waitForTimeout(1800); }], ['native', async (p) => { await p.evaluate(() => TNBack()); await p.waitForTimeout(1800); }]]) {
      let p = await open(b, m, SCREENS.catalog);
      for (const k of ['ArrowDown', 'ArrowDown', fwd, fwd]) await press(p, k);
      const f0 = await who(p), y0 = await p.evaluate(() => scrollY), h0 = await p.evaluate(() => location.hash);
      await press(p, 'Enter', 2500);
      const h1 = await p.evaluate(() => location.hash);
      await back(p);
      const f1 = await who(p), y1 = await p.evaluate(() => scrollY), vis1 = await p.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return r.top > -5 && r.bottom < innerHeight + 5; });
      add(m.id, `back: ${kind} Back restores the list`, h1 !== h0 && f1 === f0 && Math.abs(y1 - y0) < 60 && vis1, `${f0} y${Math.round(y0)} -> ${h1} -> ${f1} y${Math.round(y1)}${vis1 ? '' : ', focus OFF the screen'}`);
      await p.context().close();
      p = await open(b, m, '#/');
      await p.evaluate((t) => { location.hash = t; }, TITLE); await p.waitForTimeout(3000);
      await ladder(p);
      const o1 = await p.evaluate(() => !!document.querySelector('#sheet .src_row'));
      await back(p);
      let s = await p.evaluate(() => ({h: location.hash, open: !document.querySelector('#modal').hidden, f: !!document.activeElement.closest('#acts')}));
      add(m.id, `back: ${kind} Back closes the link list`, o1 && s.h === TITLE && !s.open && s.f, JSON.stringify(s));
      for (const what of ['menu', 'confirm']) {
        await p.evaluate((w) => { const o = document.querySelector('#acts button'); o.focus(); if (w === 'menu') TN.menu(o, [{label: 'A', onClick() {}}, {label: 'B', onClick() {}}]); else TN.confirm({title: 'x', text: 'y', ok: 'z'}); }, what);
        await p.waitForTimeout(500);
        const f = await who(p);
        await back(p);
        s = await p.evaluate(() => { const d = document.querySelector('.popmenu,.dialog'); return {h: location.hash, f: document.activeElement.tagName, acts: !!document.activeElement.closest('#acts'), open: !!(d && d.getClientRects().length)}; });
        add(m.id, `back: ${kind} Back closes a ${what}`, s.h === TITLE && !s.open && s.acts, 'focus in it ' + f + ' -> ' + JSON.stringify(s));
        await p.evaluate((t) => { location.hash = t; }, TITLE); await p.waitForTimeout(2000);
      }
      await p.context().close();
    }
    const p = await open(b, m, '#/');
    await press(p, 'Escape', 600);
    add(m.id, 'back: key Back on Home goes to the menu', await p.evaluate(() => !!document.activeElement.closest('#rail')), await who(p));
    const trail = [];
    await p.waitForTimeout(800);
    for (const h of ['#/movies', '#/']) { await p.evaluate((x) => document.querySelector('#rail a.rail-i[href="' + x + '"]').focus(), h); await press(p, 'Enter', 4500); trail.push(await p.evaluate(() => location.hash)); }
    // the app's Back on Home: first the side menu, then TNBack() says false and the app offers to leave
    const said = await p.evaluate(() => [TNBack(), TNBack()].pop()); await p.waitForTimeout(1200);
    const h = await p.evaluate(() => location.hash);
    add(m.id, 'back: app Back on Home does not reopen an old page', said === false && trail[1] === '#/' && (h === '#/' || h === ''), 'Home > ' + trail.join(' > ') + ' > Back = ' + h);
    await p.context().close();
  },
  // a page that is still loading must not pull the focus out of the side menu
  async rail(b, m) {
    let p = await open(b, m, '#/', {slow: 2500, wait: 1500});
    await press(p, 'Escape', 300); await p.evaluate(() => document.querySelector('#rail a[href="#/movies"]').focus()); await press(p, 'Enter', 400);
    await p.evaluate(() => document.querySelector('#rail a[href="#/live"]').focus()); await p.waitForTimeout(8000);
    add(m.id, 'rail: a late page does not take the focus from the menu', await p.evaluate(() => !!document.activeElement.closest('#rail')), await who(p));
    await p.context().close();
    for (const h of ['telegram', 'stats', 'users', 'sleep', 'library']) {         // opened inside the app, after a key press
      p = await open(b, m, '#/menu', {wait: 1500}); await press(p, 'ArrowDown'); await p.evaluate((x) => { location.hash = x; }, '#/' + h); await p.waitForTimeout(7000);
      add(m.id, 'rail: #/' + h + ' opened from More has a focus after 7 s', await who(p) !== 'BODY', await who(p));
      await p.context().close();
    }
  },
  async osk(b, m) {
    const p = await open(b, m, '#/hub');
    const grab = () => p.evaluate((s) => { const i = [...document.querySelectorAll(s)].find((x) => x.offsetParent); if (i) { window.__fld = i; i.focus(); } return !!i; }, FIELD).then(async (x) => { if (x) await press(p, 'Enter', 200); return x; });
    if (!await grab()) { add(m.id, 'osk: a search field', false, 'none on #/hub'); await p.context().close(); return; }
    await p.waitForTimeout(500); await shot(p, m.id + '-osk');
    const st = () => p.evaluate(() => { const a = document.activeElement, k = document.querySelector('.osk_kbd'), f = window.__fld.getBoundingClientRect(), r = k && k.parentNode.getBoundingClientRect();
      return {key: !!a.closest('.osk'), open: !!(k && k.getClientRects().length), v: window.__fld.value, hid: !!r && (f.bottom > r.top + 2 || f.top < 0), kh: r ? Math.round(r.height / innerHeight * 100) : 0, body: a === document.body, hash: location.hash, over: !!r && (r.left < -1 || r.right > innerWidth + 1)}; });
    let s = await st();
    add(m.id, 'osk: opens with the focus on its keys', s.open && s.key, 'height ' + s.kh + '% of the screen');
    add(m.id, 'osk: leaves the field visible', !s.hid && !s.over, JSON.stringify(s));
    await press(p, 'ArrowDown'); const k1 = await who(p); await press(p, 'Enter'); s = await st();
    add(m.id, 'osk: after a letter the focus stays on the key', s.key && s.v.length === 1, `pressed ${k1}, then focus ${await who(p)}, value "${s.v}"`);
    await press(p, 'Enter', 600); const s2 = await st();
    add(m.id, 'osk: a second OK types again', s2.v.length === 2 && s2.hash === '#/hub', JSON.stringify({v: s2.v, hash: s2.hash, open: s2.open}));
    const again = async () => { await p.evaluate(() => { location.hash = '#/menu'; }); await p.waitForTimeout(1500); await p.evaluate(() => { location.hash = '#/hub'; }); await p.waitForTimeout(2200); await grab(); await p.waitForTimeout(400); };
    await again();
    for (const [q, n] of [['.osk_row:last-child .osk_w', 'the language key'], ['.osk_row:last-child .osk_w:nth-child(2)', 'Shift']]) {
      await p.evaluate((x) => { const e = document.querySelector('.osk_kbd ' + x); if (e) e.focus(); }, q);
      const was = await who(p); await press(p, 'Enter'); s = await st();
      add(m.id, 'osk: focus kept after ' + n, s.key, was + ' -> ' + await who(p));
    }
    await again();
    const r = await crawl(p, true), ms = r.missed.filter((x) => /osk_/.test(x));
    add(m.id, 'osk: every key reachable', !ms.length, few(ms));
    const sf = r.safe.concat(r.off).filter((x) => /osk_/.test(x)); add(m.id, 'osk: inside the safe area', !sf.length, few(sf, 2));
    for (const how of ['key', 'app']) {
      await again();
      if (how === 'key') await press(p, 'Escape', 900); else { await p.evaluate(() => history.back()); await p.waitForTimeout(1200); }
      s = await st();
      add(m.id, `osk: ${how} Back closes the keyboard only`, !s.open && s.hash === '#/hub' && !await p.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest('#rail')), JSON.stringify({open: s.open, hash: s.hash, focus: await who(p)}));
    }
    await p.context().close();
  },
  async player(b, m) {
    const start = async (o) => { const p = await open(b, m, '#/menu', {wait: 1800});
      await p.evaluate((x) => { TN.provider('player').then((pl) => { pl.open(Object.assign({url: location.origin + '/__t.wav', mime: 'audio/wav', title: 'Sample film', sub: '2020', resumeKey: 'movie:1'}, x)); }); }, o || {});
      await p.waitForTimeout(2800); return p; };
    const vs = (p) => p.evaluate(() => { const r = document.querySelector('.pl-root'); if (!r) return {gone: true, hash: location.hash}; const v = r.querySelector('video'), pn = r.querySelector('.pl-panel');
      return {t: v.currentTime, paused: v.paused, panel: !!(pn && !pn.hidden && pn.getClientRects().length), inP: !!document.activeElement.closest('.pl-panel'), f: document.activeElement.className}; });
    const bare = (p) => p.evaluate(() => { const r = document.querySelector('.pl-root'); r.focus(); r.classList.add('pl-idle'); });
    let p = await start(), s = await vs(p);
    add(m.id, 'player: plays, focus inside', !s.gone && !s.paused && await p.evaluate(() => !!document.activeElement.closest('.pl-root')), JSON.stringify(s));
    await bare(p); const t0 = (await vs(p)).t; await press(p, 'ArrowRight', 900); const t1 = (await vs(p)).t;
    add(m.id, 'player: Right seeks forward', t1 - t0 > 4, `${t0.toFixed(1)} -> ${t1.toFixed(1)}`);
    await bare(p); await press(p, 'ArrowLeft', 900); const t2 = (await vs(p)).t;
    add(m.id, 'player: Left seeks back', t2 < t1, `${t1.toFixed(1)} -> ${t2.toFixed(1)}`);
    await bare(p); await press(p, 'Enter'); s = await vs(p); add(m.id, 'player: OK pauses', s.paused);
    for (const [k, c, want] of [['MediaPlay', 415, false], ['MediaPause', 19, true], ['MediaPlayPause', 179, false]]) { await tvKey(p, k, c); await p.waitForTimeout(300); s = await vs(p); add(m.id, 'player: ' + k, s.paused === want); }
    await p.evaluate(() => document.querySelector('.pl-root video').pause()); await bare(p); await press(p, 'ArrowDown'); await shot(p, m.id + '-player');
    let r = await crawl(p);
    const bad = ['lost', 'missed', 'off', 'covered', 'nomark'].filter((k) => r[k].length).map((k) => k + ' ' + few(r[k], 8)), sm = Object.keys(r.small);
    if (sm.length) bad.push('small text ' + few(sm));
    add(m.id, 'player: every control by arrows', !bad.length, bad.join(' || ') + ' (' + r.states + ')');
    // each menu: OK opens it, all rows reachable, Back closes only the menu and its button has the focus again
    const tag = () => p.evaluate((q) => [...document.querySelectorAll(q)].filter((x) => x.getClientRects().length && !x.closest('.pl-panel')).map((x, i) => { x.setAttribute('data-gm', i); return x.getAttribute('aria-label') || x.textContent; }), MENUB);
    const isMenu = [], menus = await tag();
    for (let i = 0; i < menus.length; i++) {
      if (/סגיר|חזר|חזור|יציאה|close|back|exit|מסך מלא|full|חלון|picture|נגן|השה|play|pause|השתק|mute|עוצמ/i.test(menus[i])) continue;
      await p.evaluate((n) => { const e = document.querySelector('[data-gm="' + n + '"]'); if (e) e.focus(); }, i); await press(p, 'Enter', 500);
      if ((await vs(p)).panel) { isMenu.push(i); await press(p, 'Escape', 300); if ((await vs(p)).panel) await press(p, 'Escape', 300); }
      if ((await vs(p)).gone) break;
    }
    add(m.id, 'player: menu buttons', isMenu.length > 2, isMenu.map((i) => menus[i]).join(', ') + ' | all: ' + menus.join(', '));
    for (const i of isMenu) for (const how of ['key', 'app']) {
      if ((await vs(p)).gone) { await p.context().close(); p = await start(); await p.evaluate(() => document.querySelector('.pl-root video').pause()); await tag(); }
      await p.evaluate((n) => { const e = document.querySelector('[data-gm="' + n + '"]'); if (e) e.focus(); }, i); await press(p, 'Enter', 700); s = await vs(p);
      let extra = '', good = s.panel && s.inP;
      if (good && how === 'key') { await shot(p, m.id + '-pmenu' + i); r = await crawl(p); const ms = r.missed.filter((x) => !/pl-(btn|seek|x|tap|big|vol)/.test(x)); if (ms.length) { good = false; extra = 'missed ' + few(ms); } if (r.off.length) { good = false; extra += ' off ' + few(r.off); } }
      if (how === 'key') await press(p, 'Escape', 500); else { await p.evaluate(() => history.back()); await p.waitForTimeout(900); }
      const e = await vs(p), fb = !e.gone && await p.evaluate((n) => document.activeElement.getAttribute('data-gm') === String(n), i);
      add(m.id, `player: menu "${menus[i]}", ${how} Back`, good && !e.gone && !e.panel && fb, (good ? '' : 'open ' + JSON.stringify(s) + ' ' + extra + ' ') + (e.gone ? 'the whole player closed' : e.panel ? 'still open' : fb ? '' : 'focus ' + await who(p)));
      if (e.panel) { await press(p, 'Escape', 300); await press(p, 'Escape', 300); }
    }
    if ((await vs(p)).gone) { await p.context().close(); p = await start(); }
    if (await p.evaluate(() => { const x = document.querySelector('.pl-aib'); if (x) x.focus(); return !!x; })) {
      await press(p, 'Enter', 700);
      if (await p.evaluate(() => { const x = document.querySelector('.pl-panel input.pl-aiq'); if (x) x.focus(); return !!x; })) {
        await press(p, 'Enter', 400); const z = () => p.evaluate(() => { const k = document.activeElement, r = k.getBoundingClientRect(), c = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return {osk: !!k.closest('.osk'), seen: !!c && (c === k || k.contains(c)), key: k.textContent.slice(0, 12), t: Math.round(document.querySelector('.pl-root video').currentTime)}; });
        const z0 = await z(); await shot(p, m.id + '-posk'); await press(p, 'ArrowDown', 300); const z1 = await z();
        add(m.id, 'player: the keyboard works in a player field', z0.osk && z0.seen && z1.osk && z1.key !== z0.key, JSON.stringify(z0) + ' Down -> ' + JSON.stringify(z1));
        await p.context().close(); p = await start();
      }
    }
    for (let i = 0; i < 3 && !(await vs(p)).gone; i++) await press(p, 'Escape', 900);
    s = await vs(p); add(m.id, 'player: Back leaves to the page, focus kept', s.gone && s.hash === '#/menu' && await who(p) !== 'BODY', JSON.stringify(s) + ' ' + await who(p));
    await p.context().close();
    p = await start({url: BASE + 'nothing.mp4', mime: 'video/mp4'}); await p.waitForTimeout(6000); await shot(p, m.id + '-perr');
    const e1 = await p.evaluate(() => { const c = document.querySelector('.pl-card'); return {card: !!(c && c.getClientRects().length), inC: !!document.activeElement.closest('.pl-card')}; });
    add(m.id, 'player: error card takes the focus', e1.card && e1.inC, JSON.stringify(e1) + ' ' + await who(p));
    await p.context().close();
  },
  // data that arrives late: the focus must land in the page and stay; then an item removed under the focus
  async late(b, m) {
    for (const ms of [2500, 6000]) for (const h of ['#/', '#/movies', '#/title/movie/603']) {
      const p = await open(b, m, h, {slow: ms, wait: 1200}), seq = [await who(p)];
      let body = 0;
      for (let i = 0; i < Math.ceil((ms * 2.5 + 4500) / 500); i++) { await p.waitForTimeout(500); const w = await who(p); if (w === 'BODY') body++; if (w !== seq[seq.length - 1]) seq.push(w); }
      const z = seq[seq.length - 1];
      add(m.id, `late: data after ${ms / 1000} s ${h}`, z !== 'BODY' && !/^h1|^main/.test(z), `focus ${seq.join(' > ')}${body ? ' (on body ' + body / 2 + ' s)' : ''}`);
      await p.context().close();
    }
    for (const pg of ['#/searchhist', '#/favs', '#/history']) {
      const p = await open(b, m, '#/', {wait: 1500});
      await p.evaluate(() => { const S = TN.store; for (const x of [1003, 1005, 1009]) { try { S.addHistory({key: 'movie:' + x, label: 'T' + x}); } catch (e) {} try { S.addFav('movie', String(x), 'T' + x, ''); } catch (e) {} } });
      for (const q of ['alpha', 'beta']) { await p.evaluate((x) => { location.hash = '#/search/' + x; }, q); await p.waitForTimeout(1500); }
      await p.evaluate((x) => { location.hash = x; }, pg); await p.waitForTimeout(2000);
      const d = await p.evaluate(() => { const x = [...document.querySelectorAll('#view button')].find((e) => e.offsetParent && (/✕|×|מחק|מחיק|הסר|נק|clear|delete|remove/i.test((e.getAttribute('aria-label') || '') + e.title + e.textContent) || e.matches('[aria-pressed=true]'))); if (x) x.focus(); return x ? x.className + ' ' + (x.getAttribute('aria-label') || x.textContent) : ''; });
      if (!d) { console.log('skip  ' + m.id.padEnd(13) + 'late: remove an item on ' + pg + ' (no remove button found)'); await p.context().close(); continue; }
      await press(p, 'Enter', 900);
      if (await p.evaluate(() => { const x = document.querySelector('.dialog .btn.danger,.dialog .btn'); if (x && x.getClientRects().length) { x.focus(); return 1; } return 0; })) await press(p, 'Enter', 1200);
      add(m.id, 'late: remove an item on ' + pg, await who(p) !== 'BODY', d + ' -> ' + await who(p));
      await p.context().close();
    }
  },
  // an arrow held for 2.4 s (a repeat each 80 ms), CPU x6; bitmap posters, as TMDB sends
  async hold(b, m) {
    const fwd = m.lang === 'he' ? 'ArrowLeft' : 'ArrowRight';
    for (const [n, k] of [['home', 'ArrowDown'], ['home', fwd], ['movies', 'ArrowDown'], ['catalog', 'ArrowDown'], ['live', 'ArrowDown'], ['settings', 'ArrowDown']]) {
      const p = await open(b, m, SCREENS[n], {wait: 4000, raster: true}), c = await p.context().newCDPSession(p);
      await press(p, 'ArrowDown', 500);
      await c.send('Emulation.setCPUThrottlingRate', {rate: 6}); await p.waitForTimeout(1000);
      const r = p.evaluate(() => new Promise((ok) => { const gaps = [], lat = []; let last = performance.now(); const end = last + 3400;
        addEventListener('keydown', (e) => { const t = e.timeStamp; requestAnimationFrame(() => setTimeout(() => lat.push(performance.now() - t), 0)); }, true);
        const f = () => { const t = performance.now(); gaps.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else ok({max: Math.round(Math.max(...gaps)), over100: gaps.filter((x) => x > 100).length, n: lat.length, p95: Math.round(lat.sort((x, y) => x - y)[Math.floor(lat.length * .95)] || 0)}); }; requestAnimationFrame(f); }));
      await p.waitForTimeout(50);
      const code = {ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39}[k];
      for (let i = 0; i < 30; i++) { c.send('Input.dispatchKeyEvent', {type: 'rawKeyDown', key: k, code: k, windowsVirtualKeyCode: code, autoRepeat: i > 0}).catch(() => {}); await new Promise((z) => setTimeout(z, 80)); }
      const x = await r;
      add(m.id, `hold: ${k} on ${n}, cpu x6`, x.n > 20 && x.p95 <= 200 && x.max <= 350, `key->paint p95 ${x.p95} ms, longest frame ${x.max} ms, frames > 100 ms: ${x.over100}, keys ${x.n}`);
      await p.context().close();
    }
  },
  // real keys on lists, number boxes and sliders: Down must leave them and must not change the value on the way past
  async fields(b, m) {
    for (const n of ['settings', 'playback', 'accounts', 'data', 'sources', 'sleepset', 'appset', 'sleep', 'browse', 'mysources', 'gdrive', 'services', 'livesrc', 'aio', 'stats', 'radio']) {
      const p = await open(b, m, SCREENS[n], {wait: 2500});
      const els = await p.evaluate(() => { document.querySelectorAll('details').forEach((d) => { d.open = true; }); return [...document.querySelectorAll('#view select,#view input[type=number],#view input[type=range],#view input[type=time],#view input[type=date],#view input[type=radio],#view textarea')].filter((x) => x.offsetParent && !x.disabled).map((x, i) => { x.setAttribute('data-gf', i); return x.tagName === 'INPUT' ? x.type : x.tagName.toLowerCase(); }); });
      for (const ty of new Set(els)) {
        const i = els.indexOf(ty), q = '[data-gf="' + i + '"]';
        const g = await p.evaluate((j) => { const e = document.querySelector(j); if (!e) return null; e.focus(); if (document.activeElement !== e && window.BN_OSK) { window.BN_OSK.close(true); e.focus(); } return {v: e.value, n: e.id || e.getAttribute('aria-label') || (e.closest('label') || e).textContent.slice(0, 20)}; }, q);
        if (!g) continue;
        await press(p, 'ArrowDown', 200);
        const d = await p.evaluate((j) => { const e = document.querySelector(j); return {still: document.activeElement === e, v: e && e.value}; }, q);
        add(m.id, `fields: ${ty} on ${n}, Down leaves it unchanged`, !d.still && d.v === g.v, `"${g.n}" ${g.v} -> ${d.v}${d.still ? ', focus stuck' : ''}`);
      }
      await p.context().close();
    }
  },
  async input(b, m) {
    const hold = async (p, ms) => { const c = await p.context().newCDPSession(p), k = {key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'};
      for (let t = 0; t < ms; t += t ? 50 : 500) { await c.send('Input.dispatchKeyEvent', {type: 'keyDown', autoRepeat: t > 0, ...k}); await p.waitForTimeout(t ? 50 : 500); }
      await c.send('Input.dispatchKeyEvent', {type: 'keyUp', ...k}); await p.waitForTimeout(1500); };
    let p = await open(b, m, '#/title/movie/603');
    await p.evaluate(() => { (document.querySelector('#acts [data-autofocus]') || document.querySelector('#acts button')).focus(); window.__c = 0; addEventListener('click', () => { window.__c++; }, true); });
    await hold(p, 2000);
    add(m.id, 'input: a held OK is one click', await p.evaluate(() => window.__c === 1 && !document.querySelector('.pl-root')), await p.evaluate(() => window.__c + ' clicks, player ' + !!document.querySelector('.pl-root')));
    await p.context().close();
    p = await open(b, m, '#/live', {wait: 4000});
    await p.evaluate(() => { const x = document.querySelector('#view .chip'); if (x) x.focus(); });
    let opened = false;
    for (let i = 0; i < 8; i++) { await press(p, 'ArrowDown', 200); opened = opened || await p.evaluate(() => !!document.activeElement.closest('.osk')); }
    add(m.id, 'input: Down on Live passes the filter field', !opened && await p.evaluate(() => !!document.activeElement.closest('.card')), await who(p));
    await p.evaluate(() => { window.__u = 0; TN.toast('removed', {ms: 0, action: {label: 'Undo', onClick() { window.__u++; }}}); });
    await press(p, 'ArrowUp'); const tf = await who(p); await press(p, 'Enter', 700);
    add(m.id, 'input: a toast button is one Up away', await p.evaluate(() => window.__u === 1) && await who(p) !== 'BODY', tf + ' -> ' + await who(p));
    await p.context().close();
    p = await open(b, m, '#/menu', {wait: 1500}); await p.evaluate(() => { location.hash = '#/users'; }); await p.waitForTimeout(3000);
    const pad = async () => { await p.evaluate(() => { TNUsersAcl._pad({title: 'x'}); }); await p.waitForTimeout(300); };
    if (await p.evaluate(() => !!(window.TNUsersAcl && TNUsersAcl._pad))) {
      await pad(); await press(p, 'ArrowRight'); const d = await p.evaluate(() => document.activeElement.textContent);
      add(m.id, 'input: PIN pad, Right goes from 5 to 6', d === '6', d);
      for (const [n, f] of [['key 10009', () => tvKey(p, 'XF86Back', 10009)], ['app', () => p.evaluate(() => history.back())], ['native', () => p.evaluate(() => TNBack())]]) {
        if (!await p.evaluate(() => !!document.querySelector('.pinpad'))) await pad();
        await f(); await p.waitForTimeout(900);
        const z = await p.evaluate(() => ({open: !!document.querySelector('.pinpad'), hash: location.hash}));
        add(m.id, `input: ${n} Back closes the PIN pad only`, !z.open && z.hash === '#/users', JSON.stringify(z));
      }
    } else add(m.id, 'input: PIN pad', false, 'TNUsersAcl._pad is missing');
    await p.context().close();
    p = await open(b, m, '#/menu', {wait: 1800});
    await p.evaluate((u) => { TN.provider('player').then((pl) => pl.open({url: u, mime: 'video/mp4', title: 'x', resumeKey: 'movie:9'})); }, BASE + 'nothing.mp4'); await p.waitForTimeout(7000);
    const bx = () => p.evaluate(() => { const l = [...document.querySelectorAll('.pl-card .pl-cbtn')].filter((e) => e.offsetWidth), r = document.activeElement.getBoundingClientRect(); return {n: l.length, x: Math.round(r.left), y: Math.round(r.top), same: l.filter((e) => Math.abs(e.getBoundingClientRect().top - r.top) < 4).length}; });
    const c0 = await bx(), key = m.lang === 'he' ? 'ArrowLeft' : 'ArrowRight'; await press(p, key); const c1 = await bx();
    add(m.id, 'input: player card, ' + key + ' moves that way', c0.same < 2 || (m.lang === 'he' ? c1.x < c0.x : c1.x > c0.x), JSON.stringify([c0, c1]));
    await p.context().close();
  },
  // OK on every control the arrows can reach: a real key press (trusted), the control must answer with a click (a div with a
  // tabindex and no key handler is a dead button on a remote); then real arrow presses never lose the focus to the page body
  async activate(b, m) {
    const SK = ['home', 'movies', 'title', 'search', 'live', 'radio', 'settings', 'services', 'drives', 'gdrive', 'mysources', 'library', 'help', 'users', 'telegram', 'device', 'backup'];
    for (const n of SK) {
      if (SCR && !SCR.split(',').includes(n)) continue;
      const p = await open(b, m, SCREENS[n], {wait: 2500});
      const names = await p.evaluate(() => {
        const out = [];
        document.querySelectorAll('[tabindex]:not([tabindex="-1"]),[role=button],[role=link],[role=tab],[role=menuitem],[role=switch]').forEach((e, i) => {
          if (!e.getClientRects().length || e.closest('[hidden],.skip') || e.matches('.tnh-art') || /^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(e.tagName)) return;
          e.setAttribute('data-act', String(i)); out.push(i + ' ' + e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0] + ' "' + String(e.getAttribute('aria-label') || e.textContent).trim().replace(/\s+/g, ' ').slice(0, 24) + '"');
        });
        return out;
      });
      const dead = [];
      for (const nm of names.slice(0, 40)) {
        const i = nm.split(' ')[0];
        const hit = await p.evaluate(async (i) => { const e = document.querySelector('[data-act="' + i + '"]'); if (!e) return -1; window.__c = 0; e.addEventListener('click', () => { window.__c++; }, {once: true}); e.focus({preventScroll: true}); return document.activeElement === e ? 1 : 0; }, i);
        if (hit < 1) continue;
        await p.keyboard.press('Enter'); await p.waitForTimeout(120);
        if (!await p.evaluate(() => window.__c > 0)) dead.push(nm);
        if (!await p.evaluate(() => location.hash).then((h) => h === SCREENS[n])) { await p.goto(BASE + SCREENS[n], {waitUntil: 'load'}); await p.waitForTimeout(1800); await p.evaluate((ns) => {
          document.querySelectorAll('[tabindex]:not([tabindex="-1"]),[role=button],[role=link],[role=tab],[role=menuitem],[role=switch]').forEach((e, j) => { if (!/^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(e.tagName) && e.getClientRects().length) e.setAttribute('data-act', String(j)); }); }); }
      }
      add(m.id, 'activate: OK on ' + n + ' reaches a click on every div control (' + names.length + ')', !dead.length, dead.slice(0, 6).join(' | '));
      await p.context().close();
    }
  },
  // the Android app (TV): the system keyboard must be kept out while a text box has the focus, or it takes OK before the page
  // hears it (found on the TV emulator: D-pad centre on a search box gave no keydown at all). A stub of window.TNAndroid records the
  // 'osk' messages: on at the focus, still on after our keyboard closes (shell.js turns it off then), off when the focus leaves
  async imebridge(b, m) {
    const p = await open(b, m, '#/hub', {wait: 2500});
    await p.evaluate(() => { window.__osk = []; window.TNAndroid = {postMessage: (x) => { try { const o = JSON.parse(x); if (o.t === 'osk') window.__osk.push(o.on); } catch (e) { /* not ours */ } }}; });
    const last = () => p.evaluate(() => window.__osk.slice(-1)[0]);
    await p.evaluate(() => { const i = [...document.querySelectorAll('input[type=search],input[type=text],input:not([type])')].find((x) => x.offsetParent); i.focus(); });
    await p.waitForTimeout(300);
    add(m.id, 'imebridge: a text box gets the focus -> the app keeps the system keyboard out', (await last()) === true, JSON.stringify(await p.evaluate(() => window.__osk)));
    await press(p, 'Enter', 500);
    await press(p, 'Escape', 500);
    const n0 = await p.evaluate(() => window.__osk.length);
    await p.waitForTimeout(300);
    add(m.id, 'imebridge: our keyboard closed, the box still focused -> still no system keyboard', (await last()) === true && await p.evaluate(() => document.activeElement.tagName === 'INPUT'), JSON.stringify(await p.evaluate(() => window.__osk)) + ' ' + n0);
    await p.evaluate(() => { document.activeElement.blur(); });
    await p.waitForTimeout(700);
    add(m.id, 'imebridge: the focus left the text box -> the system keyboard is allowed again', (await last()) === false, JSON.stringify(await p.evaluate(() => window.__osk)));
    await p.context().close();
  },
  async live(b, m) {
    const p = await open(b, m, '#/live', {wait: 4000});
    const c = await p.evaluate(() => { const x = [...document.querySelectorAll('#view .card')].filter((e) => e.offsetParent); if (x[1]) x[1].focus(); return x.length; });
    if (c < 3) { add(m.id, 'live: channel list', false, c + ' cards'); await p.context().close(); return; }
    const f0 = await who(p); await press(p, 'Enter', 3500); await shot(p, m.id + '-livesheet');
    const ttl = () => p.evaluate(() => { const h = document.querySelector('#sheet h2,#sheet h3,.pl-title'); return h ? h.textContent.trim().slice(0, 40) : ''; });
    const t0 = await ttl();
    add(m.id, 'live: OK opens a channel, focus inside', !!t0 && await p.evaluate(() => !!document.activeElement.closest('#modal,.pl-root')), t0 + ' ' + await who(p));
    await tvKey(p, 'ChannelUp', 427); await p.waitForTimeout(2500); const t1 = await ttl();
    add(m.id, 'live: ChannelUp changes the channel', !!t1 && t1 !== t0, `${t0} -> ${t1}`);
    add(m.id, 'live: focus kept after the channel change', await p.evaluate(() => !!document.activeElement.closest('#modal,.pl-root')), await who(p));
    await tvKey(p, 'Unidentified', 428); await p.waitForTimeout(2500); const t2 = await ttl();
    add(m.id, 'live: channel key by key code only (Tizen 428)', t2 !== t1, `${t1} -> ${t2}`);
    for (let i = 0; i < 4 && await p.evaluate(() => !document.querySelector('#modal').hidden || !!document.querySelector('.pl-root')); i++) await press(p, 'Escape', 900);
    add(m.id, 'live: Back returns to the channel list', await p.evaluate(() => location.hash === '#/live' && !!document.activeElement.closest('#view .card')), f0 + ' -> ' + await who(p));
    const y = await who(p); await press(p, 'PageDown', 600);
    add(m.id, 'live: the page / channel key in the list keeps the focus on screen', await p.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }), y + ' -> ' + await who(p));
    await p.context().close();
  },
  // the focused card is drawn larger: its top edge is not its neighbours' - the grid must still count its columns right
  async grid(b, m) {
    for (const n of ['catalog', 'search', 'live', 'favs']) {
      const p = await open(b, m, SCREENS[n], {wait: 4000});
      const at = () => p.evaluate(() => { const a = document.activeElement, g = a.closest('.grid'); if (!g) return null; const r = a.getBoundingClientRect(); const kids = [...g.children].filter((c) => c.getClientRects().length); let cols = 1; while (cols < kids.length && Math.abs(kids[cols].offsetTop - kids[0].offsetTop) < 4) cols++;
        return {x: Math.round((r.left + r.right) / 2), y: Math.round(r.top + scrollY), i: kids.findIndex((c) => c.contains(a)), cols, n: kids.length}; });
      await p.evaluate(() => { const c = document.querySelector('#view .grid .card'); if (c) c.focus(); });
      const s0 = await at();
      if (!s0 || s0.cols < 2) { if (n !== 'favs') add(m.id, 'grid: ' + n, false, 'no grid of two columns: ' + JSON.stringify(s0)); await p.context().close(); continue; }
      const fwd = m.lang === 'he' ? 'ArrowLeft' : 'ArrowRight', bk = m.lang === 'he' ? 'ArrowRight' : 'ArrowLeft';
      if (s0.n < s0.cols * 2) {                                  // one row only: along it and back
        await press(p, fwd); const s1 = await at(); await press(p, bk); const s2 = await at();
        add(m.id, 'grid: ' + n + ', one row: ' + fwd.slice(5) + ' is the next card', !!s1 && !!s2 && s1.i === 1 && s2.i === 0, s0.cols + ' columns, places ' + [s0, s1, s2].map((x) => (x ? x.i : '-')).join(' > '));
        await p.context().close(); continue;
      }
      await press(p, 'ArrowDown'); const s1 = await at();
      await press(p, 'ArrowUp'); const s2 = await at();
      await press(p, fwd); const s3 = await at();
      await press(p, 'ArrowDown'); const s4 = await at();
      await press(p, bk); const s5 = await at();
      const ok = s1 && s2 && s3 && s4 && s5 && s1.i === s0.cols && Math.abs(s1.x - s0.x) < 6 && s2.i === 0 && s3.i === 1 && s4.i === s0.cols + 1 && s5.i === s0.cols;
      add(m.id, 'grid: ' + n + ', first row: Down / Up keep the column, ' + fwd.slice(5) + ' is the next card', ok, s0.cols + ' columns, places ' + [s0, s1, s2, s3, s4, s5].map((x) => (x ? x.i : '-')).join(' > '));
      await p.context().close();
    }
  },
};
const b = await chromium.launch();
for (const m of MODES) for (const k of ONLY) {
  if ((k === 'fields' && (m !== MODES[0])) || (k === 'hold' && m.w === 960)) continue;
  try { await T[k](b, m); } catch (e) { add(m.id, k, false, 'script: ' + String(e.message).split('\n')[0]); for (const c of b.contexts()) await c.close().catch(() => {}); }
}
await b.close().catch(() => {}); srv.close();
fs.rmSync(TMP, {recursive: true, force: true});
const g = {}, bad = rows.filter((r) => !r.ok);
for (const r of rows) { const k = r.mode.padEnd(14) + r.check.split(/[ :]/)[0].padEnd(10); g[k] = g[k] || [0, 0]; g[k][r.ok ? 0 : 1]++; }
console.log('\nmode          group      pass fail');
for (const k in g) console.log(k + String(g[k][0]).padStart(5) + String(g[k][1]).padStart(5));
console.log(`\n${rows.length} checks, ${bad.length} failed`);
if (arg('json', '')) fs.writeFileSync(arg('json'), JSON.stringify(rows, null, 1));
process.exit(bad.length ? 1 : 0);
