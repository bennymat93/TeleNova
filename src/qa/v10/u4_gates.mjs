// V10 step U4: the player chrome, the source strip and the readiness marks in the real app (web/ as it is), headless
// Edge / Chrome, the bench clip (bench.js writes it) as the film, other hosts aborted: nothing leaves this PC, nothing is written in the repo.
//   node src/qa/v10/u4_gates.mjs --pw %TEMP%\bn-v10-pw [--shots dir] [--only 1920,1366,360]
// Per size x language: the strip opens (TV: Up with the controls hidden; else the links button), no mark without a
// verdict, every control reached with arrows, nothing wider than the window, rows >= 44 px; a dead choice leaves the
// film playing; a good choice goes on from the same position; Back closes the strip only; the mark on Home after it.
// Flag off: the links button leaves the player for the list (9.4.9).
import {createRequire} from 'node:module';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const {chromium} = createRequire(path.join(arg('pw', process.env.BN_PW || ''), 'package.json'))('playwright');
const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'web'), SHOTS = arg('shots', ''), ONLY = String(arg('only', '1920,960,1366,360')).split(',').map(Number);
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml'};
const CLIP = fs.readFileSync(path.join(arg('media', path.join(os.tmpdir(), 'telenova-bench-media')), 'clip.mp4'));
const film = (q, r) => { const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), a = m ? +m[1] : 0, z = m && m[2] ? Math.min(+m[2], CLIP.length - 1) : CLIP.length - 1; r.writeHead(m ? 206 : 200, Object.assign({'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': z - a + 1}, m ? {'content-range': `bytes ${a}-${z}/${CLIP.length}`} : {})); r.end(CLIP.subarray(a, z + 1)); };
const srv = http.createServer((q, r) => { if (q.url.startsWith('/film.mp4')) return film(q, r); const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'))); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); }); });
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = 'http://127.0.0.1:' + srv.address().port + '/';
const TV_UA = 'Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Android TV';
let n = 0, bad = 0;
const ok = (c, m, x) => { n++; if (!c) { bad++; console.log('FAIL', m, x === undefined ? '' : JSON.stringify(x)); } };
const browser = await chromium.launch({executablePath: ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p)), args: ['--autoplay-policy=no-user-gesture-required']});
async function one(w, h, lang, flag) {
  const tv = w === 1920 || w === 960, g = w + ' ' + lang + (flag ? '' : ' old');
  const ctx = await browser.newContext({viewport: {width: w, height: h}, userAgent: tv ? TV_UA : undefined, hasTouch: w < 500, colorScheme: 'dark', serviceWorkers: 'block'});
  await ctx.addInitScript(([l, f]) => { localStorage.setItem('bn_cfg', JSON.stringify({lang: l})); localStorage.setItem('bn_ui_v10', f ? '1' : '0'); }, [lang, flag]);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (rt) => rt.abort());
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(base + '#/searchhist');
  await page.waitForFunction(() => window.TN && TN.provider);
  await page.evaluate(async () => {
    const S = await TN.provider('sources'), u = (k) => location.origin + '/film.mp4?' + k, t = {ok: true, status: 206, at: Date.now()};
    const q = {type: 'movie', id: 1, title: 'Bench Film', year: 2024};
    const L = 'Bench.Film.2024.1080p.WEB-DL.A.rather.long.release.name.x264-GROUP ';
    const rows = [{url: u('now'), label: L + 'now', from: 'A'}, {url: u('plain'), label: L + 'plain', from: 'B'}, {url: location.origin + '/gone.mp4', label: L + 'gone', from: 'C'}, {url: u('tested'), label: L + 'tested', from: 'D', probe: t}]
      .map((r) => Object.assign({status: 'direct', group: 'addons', quality: 1080, size: 0, lang: 'he'}, r));
    S.play(rows[0], q, {rows});
  });
  await page.waitForFunction(() => { const v = document.querySelector('.pl-root video'); return v && v.currentTime > 0.2; }, null, {timeout: 20000}).catch(async () => { throw new Error('no start: ' + await page.evaluate(() => { const p = document.querySelector('.pl-root'), v = p && p.querySelector('video'); return (p ? p.innerText.slice(0, 200) : document.body.innerText.slice(0, 200)) + (v ? ' src=' + v.src + ' err=' + (v.error && v.error.message) : ''); }) + errs.join('; ')); });
  await page.evaluate(() => { document.querySelector('.pl-root video').currentTime = 3; });
  await page.waitForTimeout(700);
  const st = () => page.evaluate(() => { const v = document.querySelector('.pl-root video'), p = document.querySelector('.pl-panel'); return {open: !!v, t: v && v.currentTime, paused: v && v.paused, src: v && v.src.split('?')[1], strip: !!p && !p.hidden && p.classList.contains('pl-strip'),
    rows: [...document.querySelectorAll('.pl-src')].map((b) => [b.querySelector('.vs-n').textContent.split(' ').pop(), (b.querySelector('.vmark') || {getAttribute: () => ''}).getAttribute('data-s')])}; });
  const shot = (k) => (SHOTS ? page.screenshot({path: path.join(SHOTS, 'u4_' + w + '_' + lang + (flag ? '' : '_old') + '_' + k + '.png')}) : null);
  const open = async () => {
    if (tv && flag) { await page.evaluate(() => { const r = document.querySelector('.pl-root'); r.focus(); r.classList.add('pl-idle'); }); await page.keyboard.press('ArrowUp'); } else { await page.mouse.move(w / 2, h / 3); await page.mouse.move(w / 2 + 5, h / 3); await page.waitForTimeout(250); await shot('chrome'); await page.click('.pl-other'); }
    await page.waitForTimeout(250);
  };
  if (tv && flag) { await page.keyboard.press('ArrowDown'); await page.waitForTimeout(250); await shot('chrome');
    const lap = await page.evaluate(() => { const b = [...document.querySelectorAll('.pl-row .pl-btn')].filter((x) => x.offsetWidth).map((x) => [x.className, x.getBoundingClientRect()]), out = []; b.forEach(([n, p], i) => { if (p.left < -1 || p.right > innerWidth + 1 || p.bottom > innerHeight + 1) out.push(n); b.slice(i + 1).forEach(([m, q]) => { if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) out.push(n + ' / ' + m); }); }); return b.length ? out : ['no buttons']; });
    ok(!lap.length, g + ': no player button over another', lap);
  }
  if (w < 500 && flag) {                                               // a tap on the bare picture shows the controls (and presses none), the next one hides them
    const idle = () => page.evaluate(() => document.querySelector('.pl-root').classList.contains('pl-idle'));
    await page.evaluate(() => { const r = document.querySelector('.pl-root'); r.focus(); r.classList.add('pl-idle'); });
    await page.touchscreen.tap(w / 2, h * 0.3); await page.waitForTimeout(500);
    const shown = !(await idle()), small = await page.evaluate(() => [...document.querySelectorAll('.pl-root button, .pl-root .pl-vol')].filter((b) => b.offsetWidth && (b.offsetHeight < 44 || (b.matches('button') && b.offsetWidth < 44))).map((b) => b.className + ' ' + b.offsetWidth + 'x' + b.offsetHeight));
    await page.waitForTimeout(500); await page.touchscreen.tap(w / 2, h * 0.3); await page.waitForTimeout(500);
    ok(shown && (await idle()) && !(await st()).paused, g + ': tap shows, tap hides, the film plays on', [shown, await st()]);
    ok(!small.length, g + ': player controls >= 44 px', small);
    await page.waitForTimeout(800);                                    // (a mouse move right after a touch is not taken for a mouse)
  }
  await open();
  let a = await st();
  if (!flag) { ok(!a.strip && !a.open, g + ': the links button leaves the player', a); await ctx.close(); return; }
  await shot('strip');
  ok(a.strip && !a.paused, g + ': the strip opens, the film plays on', a);
  ok(JSON.stringify(a.rows) === JSON.stringify([['now', ''], ['tested', 'ready'], ['plain', ''], ['gone', '']]), g + ': marks only with a verdict', a.rows);
  const box = await page.evaluate(() => ({over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('.pl-strip button')].filter((b) => b.offsetHeight < 44).map((b) => b.className + ' ' + b.offsetWidth + 'x' + b.offsetHeight), out: [...document.querySelectorAll('.pl-strip button, .pl-strip .vs-a>*')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1); }).length}));
  ok(box.over <= 0 && !box.small.length && !box.out, g + ': fits', box);
  const seen = new Set();
  for (const k of ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown']) { await page.keyboard.press(k); seen.add(await page.evaluate(() => [...document.querySelectorAll('.pl-strip button')].indexOf(document.activeElement))); }
  ok(seen.size === 6 && !seen.has(-1), g + ': every control of the strip reached with arrows', [...seen]);
  await page.keyboard.press('ArrowUp');                                // the dead link
  await page.keyboard.press('Enter'); await page.waitForTimeout(700);
  const b = await st();
  await shot('dead');
  ok(b.strip && !b.paused && b.src === 'now' && b.t > a.t && b.rows[3][1] === 'dead', g + ': a dead choice: marked, the film plays on', b);
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  a = await st(); ok(a.open && !a.strip, g + ': Back closes the strip only', a);
  await open();
  a = await st(); ok(a.strip && a.rows.length === 3, g + ': a dead link is not offered again', a.rows);
  await page.evaluate(() => document.querySelectorAll('.pl-src')[1].focus());
  await page.keyboard.press('Enter'); await page.waitForTimeout(1800);
  const c = await st();
  ok(c.open && !c.strip && c.src === 'tested' && !c.paused && c.t >= a.t - 1 && c.t < a.t + 8, g + ': the chosen link goes on from the same position', [a.t, c]);
  await open(); a = await st(); ok(a.rows[0] && a.rows[0][0] === 'tested', g + ': the strip knows what plays', a.rows);
  // Home: the mark of the title just played, from its kept verdict; none on another title
  await page.evaluate(async () => { const P = await TN.provider('player'); P.close(); await new Promise((r) => setTimeout(r, 500));
    for (const k of ['movie:2', 'movie:1']) TN.noteHistory({key: k, label: 'Bench ' + k});
    const hist = TN.store.history; TN.store.history = () => hist().map((h) => Object.assign({}, h, {progress: {t: 1200, d: 6000}}));
    TNV10.source({readyTitle: (k) => ({state: k === 'movie:1' ? 'ready' : '', until: Date.now() + 4000})});      // (a stand-in verdict: the clip is too short to be kept as a film)
    location.hash = '#/'; });
  await page.waitForTimeout(1800);
  const hm = await page.evaluate(() => [...document.querySelectorAll('[data-vr]')].map((x) => [x.getAttribute('data-vr'), (x.querySelector('.vmark') || {getAttribute: () => ''}).getAttribute('data-s')]));
  await shot('home');
  ok(JSON.stringify(hm) === JSON.stringify([['movie:1', 'ready'], ['movie:2', '']]), g + ': Home marks only the title with a verdict', hm);
  await page.waitForTimeout(4500);
  ok(!(await page.evaluate(() => document.querySelectorAll('.vmark').length)), g + ': the mark leaves when its verdict ends');
  ok(!errs.length, g + ': no page error', errs);
  await ctx.close();
}
try {
  for (const [w, h] of [[1920, 1080], [960, 540], [1366, 768], [360, 740]]) if (ONLY.includes(w)) for (const l of ['he', 'en', 'ru']) await one(w, h, l, true).catch((e) => { bad++; console.log('FAIL', w, l, String(e.message).slice(0, 300)); });
  if (ONLY.includes(1366)) await one(1366, 768, 'he', false);
} finally { await browser.close(); srv.close(); }
console.log(bad ? 'FAILED ' + bad + ' of ' + n : 'OK ' + n + ' checks');
process.exit(bad ? 1 : 0);
