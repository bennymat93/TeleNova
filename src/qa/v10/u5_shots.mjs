// V10 U5: the before / after pictures of docs/v10/phase5/compare.html. Invented films and links, no network, no login.
//   node src/qa/v10/u5_shots.mjs --out <folder> [--only after-dark-he-tv-home,...] ; then python src/qa/v10/u5_page.py <folder>
// The new interface and rank_v10 are switched on only inside these throw-away browser profiles.
import {createRequire} from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import links from './mock_links.mjs';
import media from './mock_media.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const HERE = path.dirname(fileURLToPath(import.meta.url)), WEB = path.join(HERE, '..', '..', '..', 'web'), OUT = arg('out', path.join(os.tmpdir(), 'bn-u5-shots')), ONLY = arg('only', '').split(',').filter(Boolean);
const {chromium} = createRequire(path.join(arg('pw', process.env.BN_PW || path.join(os.tmpdir(), 'bn-v10-pw')), 'package.json'))('playwright');
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'};
const srv = http.createServer((q, r) => {
  let f = path.normalize(path.join(WEB, decodeURIComponent(new URL(q.url, 'http://x').pathname)));
  if (f.startsWith(WEB) && fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!f.startsWith(WEB) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); fs.createReadStream(f).pipe(r);
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const BASE = 'http://127.0.0.1:' + srv.address().port + '/';
const TV = 'Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Android TV';
const PHONE = 'Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const DEV = {phone: {w: 390, h: 844, ua: PHONE, touch: true}, desktop: {w: 1366, h: 768}, tv: {w: 1920, h: 1080, ua: TV}, tv720: {w: 1280, h: 720, ua: TV}};
const PAGES = {home: '#/', movies: '#/movies', title: '#/title/movie/603', series: '#/title/tv/1399', search: '#/search/matrix', live: '#/live', more: '#/menu', settings: '#/settings', catalog: '#/catalog/m=movie&v=list&path=%2Fmovie%2Fpopular', links: '#/'};
// started films for the resume deck
const seed = () => { const S = TN.store, now = Date.now(), R = {}; [['movie:1003', 'Echo Valley', 2400, 6900], ['tv:1005:2:4', 'A Long Way Home', 1500, 3100], ['movie:1009', 'Salt and Iron', 900, 5400], ['tv:1011:1:7', 'City of Sparrows', 300, 2700], ['movie:1013', 'The Cartographer', 4000, 7200]].reverse().forEach((x, i) => { S.addHistory({key: x[0], label: x[1]}); R[x[0]] = {t: x[2], d: x[3], at: now + 60000 + i * 1000}; }); localStorage.setItem('bn_player_resume', JSON.stringify(R)); S.putData(S.current(), S.data(S.current())); TN.route(); };
// one list with every kind of source, the same rows for both orders
const openLinks = async (host) => {
  const S = await TN.provider('sources'), h = (c) => c.repeat(40), GB = 1e9;
  await TN.loadScript('linkspec.js'); await TN.loadScript('linkcore.js');
  S.register('tgsearch', async () => [
    {url: host + '/v/1100000000.mp4', label: 'Echo.Valley.2024.720p.WEB-DL.HebSub.mp4', status: 'direct', size: 1.1 * GB, quality: 720, from: 'Telegram: Movies HD'},
    {url: host + '/v/2300000000.mkv', label: 'Echo.Valley.2024.1080p.WEBRip.x264.mkv', status: 'direct', size: 2.3 * GB, quality: 1080, from: 'Telegram: Cinema'},
    {url: host + '/v/600000000.mp4', label: 'Echo Valley 2024 480p.mp4', status: 'direct', size: 0.6 * GB, quality: 480, from: 'Telegram: Movies HD'}]);
  S.register('rd', async () => [
    {hash: h('a'), rd: true, label: 'Echo.Valley.2024.1080p.BluRay.x264.DDP5.1.mkv', status: 'cached', size: 9.4 * GB, quality: 1080, from: 'Real-Debrid', seeds: 210},
    {hash: h('b'), rd: true, label: 'Echo.Valley.2024.2160p.WEB-DL.HDR.HEVC.mkv', status: 'cached', size: 17.8 * GB, quality: 2160, from: 'Real-Debrid', seeds: 95},
    {hash: h('c'), rd: true, label: 'Echo.Valley.2024.720p.WEBRip.x264.mkv', status: '', size: 1.4 * GB, quality: 720, from: 'Real-Debrid', seeds: 4}]);
  S.register('library', async () => [{url: host + '/v/3200000000.mp4', label: 'Echo.Valley.2024.1080p.WEB-DL.x264.AAC.mp4', status: 'direct', size: 3.2 * GB, quality: 1080, from: 'My server'}]);
  S.pick({type: 'movie', id: 1003, imdb: 'tt9', title: 'Echo Valley', year: '2024', olang: 'en'}, {noAuto: true});
};
const jobs = [];
const add = (set, theme, lang, dev, page, x) => jobs.push(Object.assign({id: [set, theme, lang, dev, page].join('-'), set, theme, lang, dev, page}, x));
for (const d of ['phone', 'desktop', 'tv']) {
  for (const p of ['home', 'title', 'series', 'catalog', 'search', 'live', 'more', 'settings']) { add('before', 'dark', 'he', d, p); add('after', 'dark', 'he', d, p); }
  for (const p of ['home', 'title', 'settings']) add('after', 'light', 'he', d, p);
  for (const l of ['en', 'ru']) add('after', 'dark', l, d, 'home');
  add('grouped', 'dark', 'he', d, 'links'); add('merged', 'dark', 'he', d, 'links', {rank: true});
}
add('grouped', 'light', 'en', 'desktop', 'links'); add('merged', 'light', 'en', 'desktop', 'links', {rank: true});
add('after', 'dark', 'he', 'tv720', 'home');
fs.mkdirSync(OUT, {recursive: true});
const b = await chromium.launch(); let bad = 0;
for (const j of jobs) {
  if (ONLY.length && !ONLY.some((o) => j.id.includes(o))) continue;
  const d = DEV[j.dev], v10 = j.set !== 'before';
  const ctx = await b.newContext({viewport: {width: d.w, height: d.h}, isMobile: !!d.touch, hasTouch: !!d.touch, userAgent: d.ua, locale: {he: 'he-IL', en: 'en-US', ru: 'ru-RU'}[j.lang], timezoneId: 'Asia/Jerusalem', colorScheme: j.theme, serviceWorkers: 'block'});
  await ctx.addInitScript(([lang, on, rank, theme]) => {
    if (localStorage.getItem('__u5')) return;
    localStorage.setItem('__u5', '1');
    localStorage.setItem('bn_cfg', JSON.stringify({lang, tmdb: 'mock-test-key', theme}));
    if (on) localStorage.setItem('bn_ui_v10', '1');
    localStorage.setItem('bn_link_v10_rank_v10', JSON.stringify(!!rank));
    if (rank !== null) { /* both link lists: a made-up token, its host is never reached */ localStorage.setItem('bn_rd_token', JSON.stringify('BENCH' + '0'.repeat(27))); }
  }, [j.lang, v10, j.page === 'links' ? !!j.rank : null, j.theme]);
  await media(ctx); await links(ctx, {});
  // the direct links of the link list answer like a real file server: the first bytes of a film and its full size
  await ctx.route(/bench-addon\.test\/v\//, (rt) => { const n = +/\/v\/(\d+)/.exec(rt.request().url())[1], mkv = /\.mkv/.test(rt.request().url()), body = Buffer.alloc(262144); (mkv ? Buffer.from('1a45dfa3a34286810142f7810142f2810442f381084282886d6174726f736b61', 'hex') : Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom')])).copy(body);
    return rt.fulfill({status: 206, headers: {'access-control-allow-origin': '*', 'access-control-expose-headers': '*', 'content-type': mkv ? 'video/x-matroska' : 'video/mp4', 'accept-ranges': 'bytes', 'content-range': `bytes 0-262143/${n}`}, body}); });
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
  await p.goto(BASE + PAGES[j.page], {waitUntil: 'load'});
  await p.waitForTimeout(2500);
  if (j.page === 'home') { await p.evaluate(seed); await p.waitForTimeout(2500); }
  if (j.page === 'links') { await p.evaluate(openLinks, 'https://bench-addon.test'); await p.waitForTimeout(6000); }
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await p.screenshot({path: path.join(OUT, j.id + '.png'), animations: 'disabled', caret: 'hide'});
  if (errs.length || over > 1) bad++;
  console.log(j.id, over > 1 ? 'SIDEWAYS ' + over : '', errs.join(' | '));
  await ctx.close();
}
await b.close(); srv.close();
console.log(bad ? bad + ' with a problem' : 'all clean');
process.exit(bad ? 1 : 0);
