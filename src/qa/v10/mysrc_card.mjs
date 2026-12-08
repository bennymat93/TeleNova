// My sources: the source cards in the real app (web/ as it is) with seven mock sources, checked through "Check all".
// Headless Edge / Chrome; every other host is answered here or aborted: nothing leaves this PC.
//   node src/qa/v10/mysrc_card.mjs --pw %TEMP%\bn-v10-pw [--shots dir] [--web dir]
// Per size x language x look: nothing wider than its card, actions on one line, every button >= 44 px, no date with
// seconds, no separator at a line end, the switch / details / menu work by key, sort by score, the old check is not summed.
import {createRequire} from 'node:module';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const {chromium} = createRequire(path.join(arg('pw', process.env.BN_PW || ''), 'package.json'))('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url)), WEB = path.resolve(arg('web', path.join(HERE, '..', '..', '..', 'web'))), SHOTS = arg('shots', '');
const S = createRequire(import.meta.url)(path.join(WEB, 'srcstat.js'));
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml'};
const srv = http.createServer((q, r) => { const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'))); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(d || ''); }); });
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = 'http://127.0.0.1:' + srv.address().port + '/';
let n = 0, bad = 0;
const ok = (c, m, x) => { n++; if (!c) { bad++; console.log('FAIL', m, x === undefined ? '' : JSON.stringify(x)); } };
const H = (i) => i.toString(16).padStart(40, '0');

// the sources as they came from the owner's screen: long names, keys in the address, one checked the old way
const KEY = 'eyJtb2NrIjoibm90IGEgcmVhbCBrZXkiLCJuIjoxMjM0NTY3ODkwfQ';
const row = (id, type, name, url, content, x) => Object.assign({id, type, name, url, content, on: true, kinds: [], prio: 0, added: 1, check: null, target: 'self'}, x || {});
const old = {at: Date.now() - 864e5 * 2, score: 84, n: 100, valid: 100, broken: 0, unknown: 0, total_est: 1000, playable: 1000, conf: 'ok', why: [], byKind: {movie: {valid: 600, total: 600}, series: {valid: 400, total: 400}}};
const LIST = [row('s1', 'stremio', 'MediaFusion | ElfHosted RD', 'https://fusion.mock/' + KEY, 'movie'), row('s2', 'stremio', 'Comet | Direct films', 'https://comet.mock', 'movie'),
  row('s3', 'stremio', 'yastream.tamthai.mock', 'https://asia.mock/' + KEY, 'mixed'), row('s4', 'm3u', 'ערוצים מהעולם', 'https://tv.mock/world.m3u', 'live'), row('s5', 'xmltv', 'EPG guide', 'https://tv.mock/guide.xml', 'live'),
  row('s6', 'json_list', 'Old list of films', 'https://gone.mock/list.json', 'movie', {check: old}), row('s7', 'stremio', 'Torrentio', 'https://torr.mock', 'mixed', {on: false, check: old})].map((x, i) => Object.assign(x, {prio: i}));
const streams = (host, type, id) => {
  const i = S.SET.findIndex((x) => x[0] === id), t = S.SET[i], ep = /:(\d+):(\d+)$/.exec(id), f = (q) => (t[1] + (ep ? '.S0' + ep[1] + 'E0' + ep[2] : '.' + t[2])).replace(/[ :,']+/g, '.') + '.' + q + '.WEB-DL.mkv';
  if (/fusion/.test(host)) return i % 13 === 12 ? [] : Array.from({length: 24}, (x, k) => ({name: '[RD+] MediaFusion\n' + (k < 3 ? '2160p' : '1080p'), title: f(k < 3 ? '2160p' : '1080p') + (k === 1 ? '\n🇬🇧 🇮🇱' : ''), url: 'https://fusion.mock/playback/' + H(i * 100 + k) + '/v.mkv', behaviorHints: {filename: f('1080p')}}));
  if (/comet/.test(host)) return type === 'series' && i % 3 ? [] : [1, 2, 3].map((k) => ({name: 'Comet', title: f(k === 1 ? '1080p.English' : '720p'), url: 'https://cdn.mock/' + (type === 'series' && k < 3 ? 'dead/' : '') + i + '-' + k + '.mkv', behaviorHints: {filename: f('1080p')}}));
  return ['ko', 'zh', 'anime'].includes(t[3]) && type === 'series' ? [{name: 'ya', title: f('720p'), url: 'https://cdn.mock/opaque/' + i + '.m3u8'}] : [];
};
const M3U = '#EXTM3U\n' + Array.from({length: 2400}, (x, i) => '#EXTINF:-1 tvg-id="' + (i % 4 ? 'c' + i : '') + '" group-title="G' + (i % 9) + '",Channel ' + i + (i % 3 ? ' HD' : ' SD') + '\nhttps://cdn.mock/' + (i % 6 ? '' : 'dead/') + i + '.m3u8').join('\n');
const XML = '<tv>' + Array.from({length: 180}, (x, i) => '<channel id="c' + i + '"/><programme start="20260101000000" stop="' + (i < 150 ? 2099 : 2020) + '0101000000 +0200" channel="c' + i + '"/>').join('') + '</tv>';
function answer(url) {
  const u = new URL(url), m = /\/stream\/(\w+)\/([^/]+)\.json$/.exec(u.pathname);
  if (/\/manifest\.json$/.test(u.pathname)) return [200, JSON.stringify({id: 'x', name: u.host, types: ['movie', 'series'], resources: ['stream'], idPrefixes: ['tt'], catalogs: []})];
  if (m) return [200, JSON.stringify({streams: streams(u.host, m[1], decodeURIComponent(m[2]))})];
  if (/world\.m3u/.test(url)) return [200, M3U];
  if (/guide\.xml/.test(url)) return [200, XML];
  if (u.host === 'cdn.mock') return /dead/.test(url) ? [404, ''] : [206, 'xx'];
  return null;
}
const browser = await chromium.launch({executablePath: ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p))});
let saved = null;
async function one(w, h, lang, v10) {
  const tv = w === 1920, g = [w, lang, v10 ? 'v10' : 'old'].join(' ');
  const ctx = await browser.newContext({viewport: {width: w, height: h}, userAgent: tv ? 'Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Android TV' : undefined, hasTouch: w < 900, colorScheme: 'dark', serviceWorkers: 'block'});
  await ctx.addInitScript(([l, f, list]) => { if (sessionStorage.seeded) return; sessionStorage.seeded = 1; localStorage.setItem('bn_cfg', JSON.stringify({lang: l})); localStorage.setItem('bn_mysrc', JSON.stringify(list)); if (f) localStorage.setItem('bn_ui_v10', '1'); }, [lang, v10, saved || LIST]);
  const asked = [], errs = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (rt) => { const u = rt.request().url(), a = answer(u); if (/\.mock/.test(u)) asked.push(u); return a ? rt.fulfill({status: a[0], body: a[1], headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'text/plain'}}) : rt.abort(); });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(base + '#/mysources');
  await page.waitForSelector('.ms-card', {timeout: 30000});
  const shot = async (k, el) => { if (SHOTS) await (el ? page.locator(el).first() : page).screenshot({path: path.join(SHOTS, [w, lang, v10 ? 'v10' : 'old', k].join('_') + '.png'), ...(el ? {} : {fullPage: k === 'all'})}); };
  if (!saved) {
    await page.locator('[data-k="all"]').click();
    await page.waitForTimeout(900); await shot('run');
    await page.waitForFunction(() => { const l = JSON.parse(localStorage.bn_mysrc); return l.slice(0, 6).every((x) => x.check && (x.check.v === 2 || x.check.fail)); }, null, {timeout: 120000}).catch(() => {});
    await page.waitForTimeout(500);
    saved = await page.evaluate(() => JSON.parse(localStorage.bn_mysrc));
    const c = Object.fromEntries(saved.map((x) => [x.id, x.check]));
    ok(!asked.some((u) => /fusion\.mock\/playback/.test(u)), 'no debrid link was requested');
    ok(c.s1.valid === 0 && S.coverage(c.s1.map).ready === 37 && c.s1.score <= 84, 'debrid: ready, not tested', c.s1);
    ok(S.coverage(c.s2.map).per.movie.works === 20, 'direct films tested', S.coverage(c.s2.map).per);
    ok(c.s4.per.live[0] === 2400 && c.s4.n === 100, 'playlist: exact total, 100 tested', c.s4.per);
    ok(c.s5.guide[0] === 150 && c.s5.guide[1] === 180, 'guide', c.s5);
    ok(c.s6.err === 'fetch', 'a dead source says so', c.s6);
    console.log(JSON.stringify(saved.map((x) => [x.name, x.check && x.check.score, JSON.stringify(x.check).length])));
    c.s6 = null; saved[5].check = old; saved[0].check.was = {score: saved[0].check.score - 6, at: 1};
    await page.evaluate((l) => { localStorage.bn_mysrc = JSON.stringify(l); }, saved);
    await page.reload(); await page.waitForSelector('.ms-card');
  }
  await page.waitForTimeout(400);
  const look = () => page.evaluate(() => {
    const vis = (b) => b.offsetWidth > 0, cards = [...document.querySelectorAll('.ms-card,.ms-sum')];
    return {over: document.documentElement.scrollWidth - innerWidth,
      wide: cards.filter((c) => [...c.querySelectorAll('*')].some((e) => { const a = e.getBoundingClientRect(), b = c.getBoundingClientRect(); return a.width && (a.right > b.right + 1 || a.left < b.left - 1); })).length,
      small: [...document.querySelectorAll('.ms-card button,.ms-acts button')].filter((b) => vis(b) && (b.offsetHeight < 44 || b.offsetWidth < 44)).map((b) => b.textContent + b.offsetHeight),
      wrap: [...document.querySelectorAll('.ms-acts')].filter((r) => new Set([...r.children].filter(vis).map((b) => b.offsetTop)).size > 1 || r.scrollWidth > r.clientWidth + 1).length,
      text: cards.map((c) => c.innerText).join('\n'), rows: Math.max(...cards.map((c) => c.querySelectorAll(':scope > .ms-rows > span').length))};
  });
  let a = await look();
  ok(a.over <= 0 && !a.wide && !a.small.length && !a.wrap && a.rows <= 4, g + ': fits', Object.assign({}, a, {text: ''}));
  ok(!/\d:\d\d:\d\d/.test(a.text) && !/[·,]\s*$/m.test(a.text) && !/undefined|NaN|ms_|%s/.test(a.text), g + ': clean text', a.text);
  ok(!/1,000|600/.test(a.text), g + ': the old check is not shown');
  await shot('top'); await shot('all');
  const key = async (sel) => { await page.locator(sel).first().focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(250); };
  await key('[data-id="s1"] [data-k="det"]');
  a = await look(); ok(a.over <= 0 && !a.wide && !a.small.length, g + ': details fit', Object.assign({}, a, {text: ''}));
  ok(await page.evaluate(() => document.activeElement.dataset.k === 'det'), g + ': focus stays on Details');
  ok(!(await page.locator('[data-id="s1"]').innerText()).includes(KEY), g + ': the key in the address is masked');
  await shot('details', '[data-id="s1"]');
  await key('[data-id="s4"] [data-k="det"]'); await shot('details_list', '[data-id="s4"]');
  await key('[data-id="s2"] [data-k="more"]'); await page.waitForTimeout(200); await shot('menu');
  ok(await page.evaluate(() => [...document.querySelectorAll('[role="menu"] button,[role="menuitem"]')].filter((b) => b.offsetHeight >= 44).length >= 4), g + ': the menu opens');
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  await key('[data-k="soscore"]');
  const sc = await page.evaluate(() => [...document.querySelectorAll('.ms-card:not(.off) .ms-badge b')].map((b) => +b.textContent));
  ok(sc.length >= 4 && sc.every((x, i) => !i || x <= sc[i - 1]), g + ': sorted by score', sc);
  await key('[data-id="s2"] [data-k="sw"]');
  ok(await page.evaluate(() => document.querySelector('[data-id="s2"] [data-k="sw"]').getAttribute('aria-checked') === 'false' && !JSON.parse(localStorage.bn_mysrc).find((x) => x.id === 's2').on), g + ': the switch');
  await page.evaluate(() => { location.hash = '#/settings/sources'; }); await page.waitForSelector('.ms-card'); await page.waitForTimeout(400);
  a = await look(); ok(a.over <= 0 && !a.wide && !a.small.length && !a.wrap, g + ': fits in Settings', Object.assign({}, a, {text: ''}));
  await shot('settings');
  ok(!errs.length, g + ': no page error', errs);
  await ctx.close();
}
const V10 = fs.existsSync(path.join(WEB, 'v10.js'));
for (const [w, h, lang, v] of [[390, 844, 'he', 0], [390, 844, 'en', 0], [390, 844, 'he', 1], [390, 844, 'ru', 1], [820, 1180, 'he', 0], [820, 1180, 'en', 1], [1366, 768, 'en', 0], [1366, 768, 'he', 1], [1920, 1080, 'he', 0], [1920, 1080, 'en', 1]]) {
  if (v && !V10) continue;
  try { await one(w, h, lang, v); } catch (e) { bad++; console.log('FAIL', w, lang, v, e.message.slice(0, 300)); }
}
await browser.close(); srv.close();
console.log(bad ? 'MYSRC CARD: ' + bad + ' of ' + n + ' FAILED' : 'MYSRC CARD OK (' + n + ')');
process.exit(bad ? 1 : 0);
