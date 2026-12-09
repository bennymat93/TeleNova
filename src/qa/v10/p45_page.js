'use strict';
// V10 P4 + P5 in the real app (web/ as it is, headless Chromium, the bench's mock Real-Debrid; nothing leaves this PC).
//   node src/qa/v10/p45_page.js --pw %TEMP%\bn-v10-pw [--runs 5]
// sources.play() of a Real-Debrid row with the flags on. SIMULATED numbers (60 ms a Real-Debrid request).
const fs = require('fs'), os = require('os'), path = require('path');
const {createRequire} = require('module');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const {chromium} = createRequire(path.join(arg('pw', process.env.BN_PW || ''), 'x.js'))('playwright-core');
const RUNS = +arg('runs', 5), DL = 'https://dl.bench.invalid', H = (n) => n.toString(16).padStart(40, '0');
const MEDIA = [arg('media', ''), path.join(os.tmpdir(), 'telenova-bench-media')].find((d) => d && fs.existsSync(path.join(d, 'clip.mp4')));
if (!MEDIA) { console.error('no bench media (run bench.js once, or --media <folder with clip.mp4>)'); process.exit(2); }
const FILM = [{id: 1, path: '/Bench.Film.2024.1080p.mp4', bytes: 2.4e9}];
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
(async () => {
  const mock = await require('./bench/mock.js').start({media: MEDIA});
  const b = await chromium.launch({executablePath: arg('browser', '') || ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p)), headless: true, args: ['--autoplay-policy=no-user-gesture-required']});
  let bad = 0;
  async function press(cfg, o) {
    mock.set(Object.assign({dlBase: DL, rd: {files: FILM}}, cfg));
    const ctx = await b.newContext({serviceWorkers: 'block'}), errs = [];
    await ctx.route('**/*', async (route) => {
      const u = route.request().url();
      if (u.indexOf(mock.base) === 0) return route.continue();
      if (u.indexOf(DL) !== 0) return route.abort();
      const r = await fetch(mock.base + u.slice(DL.length), {headers: {range: route.request().headers().range || 'bytes=0-'}}).catch(() => null);
      if (!r) return route.abort();
      return route.fulfill({status: r.status, headers: Object.assign(Object.fromEntries(r.headers), {'access-control-allow-origin': '*', 'access-control-expose-headers': '*'}), body: Buffer.from(await r.arrayBuffer())}).catch(() => null);
    });
    await ctx.addInitScript(([base, on, race]) => {
      localStorage.setItem('tn_dev_rd', base);
      const put = (k, v) => localStorage.setItem('bn_' + k, JSON.stringify(v));
      put('cfg', {lang: 'en'}); put('rd_token', 'BENCH' + '0'.repeat(27));
      put('link_v10_rdcore', on); put('link_v10_playerfirst', on); put('link_v10_preresolve', on); put('link_v10_race', race);
    }, [mock.base, o.flags !== false, !!o.race]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(mock.base + '/web/index.html');
    const out = await page.evaluate(async ([o, DL, h1, h2]) => {
      for (let i = 0; i < 100 && !(window.TN && TN.provider); i++) await new Promise((r) => setTimeout(r, 50));
      const S = await TN.provider('sources'), pl = await TN.provider('player');
      await TN.load('rdv');
      const url = (h) => DL + '/addon/resolve/realdebrid/BENCH' + '0'.repeat(27) + '/' + h + '/0/Bench.Film.2024.1080p.mp4';
      const r = o.hash ? {hash: h1, rd: true, status: 'rd', rdOk: true, label: 'Bench', group: 'rd', size: 0} : {url: url(h1), label: '[RD+] Bench 1080p', status: 'cached', group: 'rd', size: 0};
      const q = {type: 'movie', id: 1, imdb: 'tt1', title: 'Bench Film', year: 2024};
      if (o.direct) { delete r.hash; Object.assign(r, {url: location.origin + '/media/clip.mp4?a=' + Math.random(), label: 'Direct 1', status: 'direct', group: 'addons'}); }
      const rows = o.nextRd ? [r, {url: url(h2), label: '[RD+] Two 1080p', status: 'cached', group: 'rd', size: 0}] : o.next ? [r, {url: DL + '/media/clip.mp4', label: 'Direct', status: 'direct', group: 'addons', size: 0}] : [r];
      await TNRdv.prepare({url: url(h2)}, {});                       // loads linkcore (no row is asked: not an RD row)
      const st = [S.ready(r, q).state];
      if (o.prepare) { const p = S.prepare(r, q); await new Promise((x) => setTimeout(x, 100)); st.push(S.ready(r, q).state); await p; st.push(S.ready(r, q).state); }
      const t0 = performance.now(), m = {};
      const done = new Promise((ok) => {
        const real = TNPerf.mark;
        TNPerf.mark = function (s) { if (m[s] == null) m[s] = Math.round(performance.now() - t0); if (s === 'first_frame') setTimeout(ok, 50); return real.apply(TNPerf, arguments); };
        const iv = setInterval(() => { if (m.surface == null && document.getElementById('pl-root')) m.surface = Math.round(performance.now() - t0); if (document.querySelector('.pl-card:not([hidden]) button') && !/switch/.test(m.card || '')) m.cardAt = Math.round(performance.now() - t0); }, 4);
        setTimeout(() => { clearInterval(iv); ok(); }, o.limit || 8000);
      });
      S.play(r, q, {rows}).catch((e) => { m.threw = String(e && e.message); });
      if (o.close) { await new Promise((x) => setTimeout(x, o.close)); pl.close(); }
      await done;
      const card = document.querySelector('.pl-card:not([hidden])');
      return {m, st, src: (document.querySelector('video') || {}).currentSrc || '', title: S.readyTitle(q).state, card: card ? card.innerText.slice(0, 80) : '', playing: pl.playing()};
    }, [o, DL, H(0xa1), H(0xa2)]);
    await new Promise((x) => setTimeout(x, o.race ? 400 : 0));
    out.left = mock.left().length; out.rd = mock.stats().rd || 0; out.errs = errs; out.race = !!o.race;
    out.known = await page.evaluate(() => Object.keys(TN.get('rdv_added', {}) || {}).length + Object.keys(TN.get('rd_journal', {}) || {}).length);
    await ctx.close();
    return out;
  }
  async function sc(id, cfg, o, ok) {
    if (arg('only', '') && id.indexOf(arg('only', '')) !== 0) return;
    const rs = [];
    for (let i = 0; i < (o.once ? 1 : RUNS); i++) rs.push(await press(cfg, o));
    const n = rs.filter((r) => ok(r) && !r.errs.length && r.left <= r.known).length, g = (k) => { const a = rs.map((r) => r.m[k]).filter((x) => x != null); return a.length ? med(a) + ' / ' + Math.max.apply(null, a) : '-'; };
    if (n < rs.length) { bad++; console.log(JSON.stringify(rs.find((r) => !ok(r) || r.errs.length || r.left > r.known))); }
    console.log((id + ' '.repeat(26)).slice(0, 26), 'ok ' + n + '/' + rs.length, '| player visible', g('surface'), '| address', g('link_ready'), '| first frame', g('first_frame'), '| states', JSON.stringify(rs[0].st), '| left in account', rs[0].left, '| RD requests', rs[0].rd);
    if (arg('marks', '')) console.log('   ', JSON.stringify(rs[0].m));
  }
  const frame = (r) => r.m.first_frame != null;
  await sc('cold_flags_off', {}, {flags: false}, frame);
  await sc('cold_player_first', {}, {}, (r) => frame(r) && r.m.surface < r.m.link_ready && r.st[0] === '');
  await sc('prepared', {}, {prepare: 1}, (r) => frame(r) && r.st[2] === 'ready' && r.st[1] === 'preparing' && r.title === 'ready');
  await sc('hash_player_first', {}, {hash: 1}, frame);
  await sc('uncached_next_link', {rd: {mode: 'uncached', files: FILM}}, {next: 1, once: 1}, (r) => frame(r) && r.left === 0);
  await sc('uncached_alone_card', {rd: {mode: 'uncached', files: FILM}}, {once: 1, limit: 5000}, (r) => !frame(r) && !!r.card && r.left === 0);
  await sc('closed_while_resolving', {}, {close: 250, once: 1, limit: 2500}, (r) => !frame(r) && !r.playing && r.left === 0 && r.m.link_ready == null);
  await sc('hash_closed', {}, {hash: 1, close: 250, once: 1, limit: 2500}, (r) => !frame(r) && !r.playing && r.left === 0);
  // V10 P6: each case with the flag `race` off, then on (p6_ ... _race)
  const slow = (ms) => ({media: {byHash: {[H(0xa1)]: {firstByteMs: ms}}}}), deadA = {media: {byHash: {[H(0xa1)]: {status: 404}}}};
  for (const [id, cfg, o, ok] of [
    ['direct_slow3', {media: {firstByteMs: 3000}}, {direct: 1}, frame],
    ['hash_slow3', slow(3000), {hash: 1}, frame],
    ['hash_slow3_next', slow(3000), {hash: 1, next: 1}, frame],
    ['slow9_next', slow(9000), {next: 1, limit: 14000}, frame],
    ['slow9_nextRd', slow(9000), {nextRd: 1, limit: 14000}, frame],
    ['both_slow', {media: {byHash: {[H(0xa1)]: {firstByteMs: 9000}, [H(0xa2)]: {firstByteMs: 3500}}}}, {nextRd: 1, limit: 14000}, frame],
    ['dead_nextRd', deadA, {nextRd: 1}, frame],
    ['good_nextRd', {}, {nextRd: 1}, (r) => frame(r) && (!r.race || r.left === 1)],
    ['closed_nextRd', {}, {nextRd: 1, close: 250, once: 1, limit: 2500}, (r) => !frame(r) && (!r.race || r.left === 0)],
  ]) for (const race of [0, 1]) await sc('p6_' + id + (race ? '_race' : ''), cfg, Object.assign({race}, o), ok);
  await b.close(); await mock.close();
  console.log(bad ? 'FAILED ' + bad : 'p45_page OK (simulated numbers, median / worst ms)');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
