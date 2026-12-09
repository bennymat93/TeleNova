'use strict';
// V10 P9 in the real app (headless browser + the bench's mock Real-Debrid; nothing leaves this PC): the search cache, the
// next episode prepared ahead, the early subtitle search. SIMULATED numbers.
//   node src/qa/v10/p9_page.js --pw %TEMP%\bn-v10-pw [--runs 5]
const fs = require('fs'), os = require('os'), path = require('path');
const {createRequire} = require('module');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const {chromium} = createRequire(path.join(arg('pw', process.env.BN_PW || ''), 'x.js'))('playwright-core');
const DL = 'https://dl.bench.invalid', MEDIA = arg('media', '') || path.join(os.tmpdir(), 'telenova-bench-media');
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
(async () => {
  const mock = await require('./bench/mock.js').start({media: MEDIA});
  const b = await chromium.launch({executablePath: arg('browser', '') || ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p)), headless: true, args: ['--autoplay-policy=no-user-gesture-required']});
  async function run(on) {
    mock.set({dlBase: DL, rd: {files: [{id: 1, path: '/Bench.Show.S01E04.1080p.mp4', bytes: 1.2e9}]}});
    const ctx = await b.newContext({serviceWorkers: 'block'}), errs = [];
    await ctx.route('**/*', async (route) => {
      const u = route.request().url();
      if (u.indexOf(mock.base) === 0) return route.continue();
      if (u.indexOf(DL) !== 0) return route.abort();
      const r = await fetch(mock.base + u.slice(DL.length), {headers: {range: route.request().headers().range || 'bytes=0-'}}).catch(() => null);
      if (!r) return route.abort();
      return route.fulfill({status: r.status, headers: Object.assign(Object.fromEntries(r.headers), {'access-control-allow-origin': '*', 'access-control-expose-headers': '*'}), body: Buffer.from(await r.arrayBuffer())}).catch(() => null);
    });
    await ctx.addInitScript(([base, on]) => {
      localStorage.setItem('tn_dev_rd', base);
      const put = (k, v) => localStorage.setItem('bn_' + k, JSON.stringify(v));
      put('cfg', {lang: 'en'}); put('rd_token', 'BENCH' + '0'.repeat(27));
      ['rdcore', 'playerfirst', 'preresolve'].forEach((f) => put('link_v10_' + f, true));
      ['findcache', 'nextready', 'subsearly'].forEach((f) => put('link_v10_' + f, on));
    }, [mock.base, on]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(mock.base + '/web/index.html');
    const out = await page.evaluate(async ([DL, base]) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f, ms) => { for (let i = 0; i < ms / 10 && !f(); i++) await wait(10); return !!f(); };
      await until(() => window.TN && TN.provider, 5000);
      const S = await TN.provider('sources'), pl = await TN.provider('player'), h = 'a'.repeat(40);
      await TN.load('rdv'); await TNRdv.prepare({url: DL + '/addon/resolve/realdebrid/x/' + h + '/0/x.mp4'}, {});
      let asked = 0, opened = null;
      S.register('bench', async (q) => { asked++; return [{url: DL + '/addon/resolve/realdebrid/BENCH' + '0'.repeat(27) + '/' + h + '/0/Bench.Show.S01E0' + q.episode + '.1080p.mp4', label: '[RD+] Bench.Show.S01E0' + q.episode + '.1080p.mp4', status: 'cached', size: 0}]; });
      const real = pl.open; pl.open = function (o) { opened = o; return real.apply(pl, arguments); };
      const marks = {}; let t0 = performance.now();
      const mk = TNPerf.mark; TNPerf.mark = function (s) { if (marks[s] == null) marks[s] = Math.round(performance.now() - t0); return mk.apply(TNPerf, arguments); };
      const q = {type: 'tv', id: 7, imdb: 'tt7', title: 'Bench Show', year: '2024', season: 1, episode: 3}, n = Object.assign({}, q, {episode: 4});
      const res = {};
      S.play({url: base + '/media/clip.mp4?e3', label: 'E03', status: 'direct', group: 'addons'}, q, {rows: []});
      await until(() => marks.first_frame != null, 8000);
      res.subsEarly = marks.subs_early != null ? marks.subs_early : null; res.metadata = marks.metadata;
      const stop = opened && opened.ahead ? opened.ahead(n) : null;
      res.hook = !!stop;
      if (stop) res.ready = await until(() => S.readyTitle(n).state === 'ready', 8000);
      const before = asked;
      pl.close(); if (stop) stop();
      await wait(200);
      Object.keys(marks).forEach((k) => delete marks[k]); opened = null; t0 = performance.now();
      S.openNext(n);
      // without the flag the list opens: the first row is pressed as soon as it is there
      if (!stop) { await until(() => document.querySelector('#src_list .src_row'), 8000); await wait(500); res.list = Math.round(performance.now() - t0); document.querySelector('#src_list .src_row').click(); }
      await until(() => marks.first_frame != null, 9000);
      res.frame = marks.first_frame == null ? null : marks.first_frame; res.askedAtPress = asked - before; if (res.frame == null) { const v = document.querySelector('video'); res.dbg = {marks: Object.assign({}, marks), card: (document.querySelector('.pl-card:not([hidden])') || {}).innerText, src: v && v.currentSrc.slice(0, 80), t: v && v.currentTime, paused: v && v.paused, err: v && v.error && v.error.message, playing: pl.playing()}; }
      pl.close(); await wait(100);
      const a1 = asked; await S.pick(n); res.askedBack = asked - a1; res.again = !!document.querySelector('#src_top [data-k="again"]'); res.rows = document.querySelectorAll('#src_list .src_row').length;
      const again = document.querySelector('#src_top [data-k="again"]');
      if (again) { const a2 = asked; again.click(); await wait(600); res.askedAgain = asked - a2; }
      return res;
    }, [DL, mock.base]);
    out.errs = errs;
    await ctx.close();
    return out;
  }
  let bad = 0;
  for (const on of [false, true]) {
    const rs = [];
    for (let i = 0; i < +arg('runs', 5); i++) rs.push(await run(on));
    const good = (r) => r.frame != null && !r.errs.length && r.rows > 0 && (on ? r.ready && r.askedAtPress === 0 && r.askedBack === 0 && r.again && r.askedAgain === 1 && r.subsEarly != null && r.subsEarly < r.metadata : !r.hook && r.askedBack === 1 && !r.again && r.subsEarly == null);
    const n = rs.filter(good).length, f = rs.map((r) => r.frame).filter((x) => x != null);
    if (n < rs.length) { bad++; console.log(JSON.stringify(rs.find((r) => !good(r)))); }
    console.log('flags ' + (on ? 'on ' : 'off'), 'ok ' + n + '/' + rs.length, '| next press -> first frame', f.length ? med(f) + ' / ' + Math.max(...f) : '-', '|', JSON.stringify(rs[0]));
  }
  await b.close(); await mock.close();
  console.log(bad ? 'FAILED' : 'p9_page OK (simulated, median / worst ms)');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
