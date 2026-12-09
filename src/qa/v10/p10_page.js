'use strict';
// V10 P10 in the real app (headless browser + the bench's mock; nothing leaves this PC): a mixed list - an index calls an
// info-hash row cached but Real-Debrid has to download it, a good direct link arrives 600 ms later. Once that link's
// test answered the FIRST row is pressed, flag
// rank_v10 off / on. SIMULATED numbers. --shots <folder> keeps pictures (he / en / ru).
//   node src/qa/v10/p10_page.js --pw %TEMP%\bn-v10-pw [--runs 5]
const fs = require('fs'), os = require('os'), path = require('path');
const {createRequire} = require('module');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const {chromium} = createRequire(path.join(arg('pw', process.env.BN_PW || ''), 'x.js'))('playwright-core');
const DL = 'https://dl.bench.invalid', H = 'a'.repeat(40), MEDIA = arg('media', '') || path.join(os.tmpdir(), 'telenova-bench-media');
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
(async () => {
  const mock = await require('./bench/mock.js').start({media: MEDIA});
  const b = await chromium.launch({executablePath: arg('browser', '') || ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p)), headless: true, args: ['--autoplay-policy=no-user-gesture-required']});
  async function run(on, lang, ui, size) {
    mock.set({dlBase: DL, rd: {mode: 'uncached', files: [{id: 1, path: '/Bench.Film.2024.1080p.mp4', bytes: 1.2e9}]}});
    const ctx = await b.newContext({serviceWorkers: 'block', viewport: size}), errs = [];
    await ctx.route('**/*', async (route) => {
      const u = route.request().url();
      if (u.indexOf(mock.base) === 0) return route.continue();
      if (u.indexOf(DL) !== 0) return route.abort();
      const r = await fetch(mock.base + u.slice(DL.length), {headers: {range: route.request().headers().range || 'bytes=0-'}}).catch(() => null);
      if (!r) return route.abort();
      return route.fulfill({status: r.status, headers: Object.assign(Object.fromEntries(r.headers), {'access-control-allow-origin': '*', 'access-control-expose-headers': '*'}), body: Buffer.from(await r.arrayBuffer())}).catch(() => null);
    });
    await ctx.addInitScript(([base, on, lang, ui]) => {
      localStorage.setItem('tn_dev_rd', base);
      const put = (k, v) => localStorage.setItem('bn_' + k, JSON.stringify(v));
      put('cfg', {lang}); put('rd_token', 'BENCH' + '0'.repeat(27));
      put('link_v10_rank_v10', on); if (ui) localStorage.setItem('bn_ui_v10', '1');
    }, [mock.base, on, lang, ui]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(mock.base + '/web/index.html');
    const out = await page.evaluate(async ([DL, base, h]) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f, ms) => { for (let i = 0; i < ms / 10 && !f(); i++) await wait(10); return !!f(); };
      await until(() => window.TN && TN.provider, 5000);
      const S = await TN.provider('sources');
      await TN.loadScript('linkspec.js'); await TN.loadScript('linkcore.js');
      S.register('rd', async () => [{hash: h, rd: true, label: '[RD+] Bench.Film.2024.1080p.BluRay.x264.mp4', status: 'cached', size: 1.2e9, quality: 1080}]);
      S.register('zz', async () => { await wait(600); return [{url: base + '/media/clip.mp4?x', label: 'Bench.Film.2024.720p.WEB-DL.x264.mp4', status: 'direct', size: 6e8, quality: 720}]; });
      const marks = {}; let t0 = 0;
      const mk = TNPerf.mark; TNPerf.mark = function (s) { if (marks[s] == null) marks[s] = Math.round(performance.now() - t0); return mk.apply(TNPerf, arguments); };
      S.pick({type: 'movie', id: 9, imdb: 'tt9', title: 'Bench Film', year: '2024', olang: 'en'}, {noAuto: true});
      await until(() => document.querySelectorAll('#src_list .src_row').length > 1, 8000); await until(() => [...document.querySelectorAll('#src_list .src_row')].some((x) => /720p/.test(x._r.label) && x._r.probe && x._r.probe.ok), 5000); await wait(400);
      window.__go = async () => {
        const rows = [...document.querySelectorAll('#src_list .src_row')], first = rows[0];
        const res = {first: /720p/.test(first._r.label) ? 'direct' : 'rd', heads: document.querySelectorAll('#src_list .src_g').length, rk: (first._r.rk || []).join(), badge: rows.every((x) => /🔊/.test(x.textContent))};
        Object.keys(marks).forEach((k) => delete marks[k]); t0 = performance.now();
        first.click();
        await until(() => marks.first_frame != null, 12000);
        return Object.assign(res, {frame: marks.first_frame == null ? null : marks.first_frame});
      };
      return {over: document.documentElement.scrollWidth - innerWidth};
    }, [DL, mock.base, H]);
    if (arg('shots', '') && lang) await page.screenshot({path: path.join(arg('shots', ''), ['p10', on ? 'on' : 'off', lang, ui ? 'v10' : 'old', size.width].join('_') + '.png')});
    Object.assign(out, await page.evaluate(() => window.__go()), {errs});
    await ctx.close();
    return out;
  }
  let bad = 0;
  const wide = {width: 1366, height: 768};
  for (const on of [false, true]) {
    const rs = [];
    for (let i = 0; i < +arg('runs', 5); i++) rs.push(await run(on, 'en', false, wide));
    const good = (r) => !r.errs.length && r.badge && (on ? r.frame != null && r.first === 'direct' && r.heads === 1 && /playable_now/.test(r.rk) : r.first === 'rd' && r.heads === 2 && !r.rk);
    const n = rs.filter(good).length, f = rs.map((r) => r.frame).filter((x) => x != null);
    if (n < rs.length) { bad++; console.log(JSON.stringify(rs.find((r) => !good(r)))); }
    console.log('rank_v10 ' + (on ? 'on ' : 'off'), 'as expected ' + n + '/' + rs.length, '| frame within 12 s ' + f.length + '/' + rs.length + ', press -> frame', f.length ? med(f) + ' / ' + Math.max(...f) : '-', '|', JSON.stringify(rs[0]));
  }
  if (arg('shots', '')) for (const [l, s] of [['he', wide], ['ru', {width: 360, height: 740}], ['he', {width: 360, height: 740}]]) { const r = await run(true, l, true, s); if (r.over > 0 || r.errs.length || r.first !== 'direct') { bad++; console.log('shot ' + l + ' ' + s.width, JSON.stringify(r)); } }
  await b.close(); await mock.close();
  console.log(bad ? 'FAILED' : 'p10_page OK (simulated, median / worst ms)');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
