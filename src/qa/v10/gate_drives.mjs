// V10 DRIVES in a real browser, keys only: paste a folder link, list, play, seek, next file; a dead link; a Google file in
// its own player. Every drive is a fake.   node src/qa/v10/gate_drives.mjs [--pw dir] [--shots dir]      (needs ffmpeg)
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import media from './mock_media.mjs';
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'web'), SHOTS = arg('shots', '');
const {chromium} = createRequire(path.join(arg('pw', path.join(os.tmpdir(), 'bn-v10-pw')), 'package.json'))('playwright');
const cors = {'access-control-allow-origin': '*', 'access-control-expose-headers': '*'};
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bn-drv-')), 'a.webm');
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=d=40:s=320x180:r=10', '-f', 'lavfi', '-i', 'sine=d=40', '-c:a', 'libopus', '-b:a', '32k', '-c:v', 'libvpx', '-g', '10', '-b:v', '80k', tmp]);
const FILM = fs.readFileSync(tmp);
// the film comes from a real local https server (a faked media answer breaks on a seek)
const pem = (n) => path.join(path.dirname(tmp), n), served = [];
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', pem('k'), '-out', pem('c')], {stdio: 'ignore', env: {...process.env, MSYS_NO_PATHCONV: '1'}});
const film = https.createServer({key: fs.readFileSync(pem('k')), cert: fs.readFileSync(pem('c'))}, (q, r) => {
  served.push(decodeURIComponent(q.url));
  const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), a = m ? +m[1] : 0, z = m && m[2] ? +m[2] : FILM.length - 1;
  r.writeHead(m ? 206 : 200, {...cors, 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': z + 1 - a, ...(m ? {'content-range': `bytes ${a}-${z}/${FILM.length}`} : {})}); r.end(FILM.subarray(a, z + 1));
});
await new Promise((ok) => film.listen(0, '127.0.0.1', ok));
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm'};
const srv = http.createServer((q, r) => {
  let f = path.normalize(path.join(WEB, decodeURIComponent(new URL(q.url, 'http://x').pathname)));
  if (!f.startsWith(WEB)) { r.writeHead(403); return r.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); fs.createReadStream(f).pipe(r);
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const BASE = 'http://127.0.0.1:' + srv.address().port + '/';
let bad = 0;
const ok = (c, m, info) => { if (!c) bad++; console.log((c ? 'ok    ' : 'FAIL  ') + m + (c || info == null ? '' : '  | ' + info)); };
const b = await chromium.launch({args: ['--ignore-certificate-errors', '--host-resolver-rules=MAP downloader.disk.yandex.ru 127.0.0.1:' + film.address().port]});
try {
  for (const lang of arg('langs', 'he,en').split(',')) {
    const ctx = await b.newContext({viewport: {width: 1280, height: 720}, serviceWorkers: 'block', colorScheme: 'dark', ignoreHTTPSErrors: true});
    served.length = 0;
    await ctx.addInitScript((l) => { localStorage.setItem('bn_cfg', JSON.stringify({lang: l, tmdb: 'mock-test-key'})); localStorage.setItem('bn_ui_v10', '1'); }, lang);
    await media(ctx);
    await ctx.route(/cloud-api\.yandex\.net/, (rt) => {
      const u = new URL(rt.request().url()), p = u.searchParams.get('path') || '', file = (n) => ({type: 'file', name: n, path: '/' + n, mime_type: 'video/webm', size: FILM.length});
      if (u.searchParams.get('public_key').includes('Gone')) return rt.fulfill({status: 404, headers: cors, json: {error: 'DiskNotFoundError'}});
      if (u.pathname.endsWith('/download')) return rt.fulfill({headers: cors, json: {href: 'https://downloader.disk.yandex.ru/disk' + encodeURI(p)}});
      return rt.fulfill({headers: cors, json: p ? file(p.slice(1)) : {type: 'dir', name: 'Show', path: '/', _embedded: {total: 3, items: ['Show S01E10.webm', 'Show S01E02.webm', 'Show S01E01.webm'].map(file)}}});
    });
    await ctx.route(/downloader\.disk\.yandex\.ru/, (rt) => rt.continue());
    let framed = '';
    await ctx.route(/^https:\/\/drive\.google\.com\//, (rt) => { framed = rt.request().url(); return rt.fulfill({contentType: 'text/html', body: '<body style="color:#fff;background:#222">fake drive player</body>'}); });
    const p = await ctx.newPage(), errs = [];
    p.on('pageerror', (e) => { if (!/ReadableStream/.test(e.message)) errs.push(e.message); })      /* a reload cuts a download */; ctx.on('page', () => errs.push('a window was opened'));
    const shot = async (n) => { if (SHOTS) { fs.mkdirSync(SHOTS, {recursive: true}); await p.screenshot({path: path.join(SHOTS, 'drives_' + lang + '_' + n + '.png')}); } };
    const vid = () => p.evaluate(() => { const v = document.querySelector('.pl-root video'); return v ? {t: v.currentTime, d: v.duration, e: v.error && v.error.code} : null; });
    const paste = async (u) => { await p.goto(BASE + '#/'); await p.goto(BASE + '#/drives'); await p.waitForSelector('main form input[type=url], form input[type=url]'); await p.locator('input[type=url]').first().focus(); await p.keyboard.type(u); await p.keyboard.press('Enter'); };
    await paste('https://disk.yandex.ru/d/AbCdEf_12345');
    await p.waitForSelector('.hlist .hrow', {timeout: 15000});
    ok((await p.locator('.hlist .hrow .t').allTextContents()).join() === 'Show S01E01.webm,Show S01E02.webm,Show S01E10.webm', lang + ' folder in episode order');
    await shot('folder');
    let at = '';
    for (let i = 0; i < 25 && !at.includes('S01E01'); i++) { await p.keyboard.press('ArrowDown'); await p.waitForTimeout(80); at = await p.evaluate(() => (document.activeElement && document.activeElement.matches('.hrow') ? document.activeElement.textContent : '')); }
    ok(at.includes('S01E01'), lang + ' arrows reach the first file', at);
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => { const v = document.querySelector('.pl-root video'); return v && v.currentTime > 0.5; }, null, {timeout: 20000}).catch(() => {});
    let v = await vid();
    ok(v && v.t > 0.5 && served.every((x) => x.includes('S01E01')), lang + ' the file plays in the app\'s player', JSON.stringify(v) + served + await p.locator('#modal').textContent());
    await shot('play');
    await p.evaluate(() => { document.querySelector('.pl-root video').currentTime = 30; }); await p.waitForTimeout(1500);
    v = await vid(); ok(v && v.t > 30.2, lang + ' seek', JSON.stringify(v));
    await p.evaluate(() => { document.querySelector('.pl-root video').currentTime = 39.5; });
    for (let i = 0; i < 60 && !served.some((x) => x.includes('S01E02')); i++) await p.waitForTimeout(500);
    await p.waitForTimeout(1500); v = await vid();
    ok(served.some((x) => x.includes('S01E02')) && !served.some((x) => x.includes('E10')) && v && v.t > 0, lang + ' the next file follows', JSON.stringify([v, served.slice(-1), (await p.locator('.pl-root').textContent().catch(() => '')).slice(0, 300)]));
    await p.reload();
    await paste('https://disk.yandex.ru/i/Gone_1234567');
    await p.waitForSelector('#drv_acts', {timeout: 15000}).catch(() => {});
    ok(/הוסר|removed/.test(await p.locator('#modal').textContent()), lang + ' a removed file says so'); await shot('gone');
    await p.reload();
    await paste('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view');
    await p.waitForSelector('.pl-root iframe', {timeout: 15000}).catch(() => {}); await p.waitForTimeout(1500);
    ok(/\/preview$/.test(framed), lang + ' a Google file opens in its frame inside the app', framed); await shot('google');
    await p.keyboard.press('Escape'); await p.waitForTimeout(600); if (await p.locator('.pl-root iframe').count()) { await p.keyboard.press('Escape'); await p.waitForTimeout(600); }      // (the first may close the bar)
    ok(!(await p.locator('.pl-root iframe').count()), lang + ' Back leaves the frame');
    ok(!errs.length, lang + ' no page error', errs.slice(0, 3).join(' / '));
    await ctx.close();
  }
} finally { await b.close(); srv.close(); film.close(); fs.rmSync(path.dirname(tmp), {recursive: true, force: true}); }
console.log(bad ? bad + ' failed' : 'DRIVES GATE OK');
process.exit(bad ? 1 : 0);
