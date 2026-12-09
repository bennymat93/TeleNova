'use strict';
// V10 TORBOX in the real app (headless browser, the bench's mock Real-Debrid and the mock TorBox; nothing leaves this PC).
//   node src/qa/v10/torbox_page.js --pw %TEMP%\bn-v10-pw [--runs 5] [--only name] [--shot folder]
// sources.play() of an info-hash row. SIMULATED numbers (60 ms a request at both services), median / worst ms.
const fs = require('fs'), os = require('os'), path = require('path');
const {createRequire} = require('module');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const {chromium} = createRequire(path.join(arg('pw', process.env.BN_PW || ''), 'x.js'))('playwright-core');
const RUNS = +arg('runs', 5), DL = 'https://dl.bench.invalid', H = (n) => n.toString(16).padStart(40, '0');
const FILM = [{id: 1, path: '/Bench.Film.2024.1080p.mp4', bytes: 2.4e9}], TBF = {[H(0xa1)]: [{id: 0, name: 'Bench.Film.2024.1080p.mp4', size: 2.4e9}]};
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
(async () => {
  const mock = await require('./bench/mock.js').start({media: path.join(os.tmpdir(), 'telenova-bench-media')});
  const tb = await require('./torbox/mock_tb.js').start();
  const b = await chromium.launch({executablePath: ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p)), headless: true, args: ['--autoplay-policy=no-user-gesture-required']});
  let bad = 0;
  async function open(o) {
    mock.set({dlBase: DL, rd: Object.assign({files: FILM}, o.rdCfg)});
    tb.set({latency: o.lat || 60, cached: o.tbHas ? TBF : {}, fail: o.tbFail || {}});
    const ctx = await b.newContext({serviceWorkers: 'block'}), errs = [];
    await ctx.route('**/*', async (route) => {
      const u = route.request().url();
      if (u.indexOf(mock.base) === 0 || u.indexOf(tb.base) === 0) return route.continue();
      if (u.indexOf(DL) !== 0) return route.abort();
      if (o.dlDead && /^\/dl\/\d+\/\d+\//.test(u.slice(DL.length))) return route.fulfill({status: 404, headers: {'access-control-allow-origin': '*'}, body: ''});
      // a TorBox address plays the same clip (and waits as long for its first byte) as a Real-Debrid one
      const r = await fetch(/^\/dl\/\d+\/\d+\//.test(u.slice(DL.length)) ? mock.base + '/media/clip.mp4' : mock.base + u.slice(DL.length), {headers: {range: route.request().headers().range || 'bytes=0-'}}).catch(() => null);
      if (!r) return route.abort();
      return route.fulfill({status: r.status, headers: Object.assign(Object.fromEntries(r.headers), {'access-control-allow-origin': '*', 'access-control-expose-headers': '*'}), body: Buffer.from(await r.arrayBuffer())}).catch(() => null);
    });
    await ctx.addInitScript(([rd, tbb, o]) => {
      localStorage.setItem('tn_dev_rd', rd); localStorage.setItem('tn_dev_tb', tbb);
      const put = (k, v) => localStorage.setItem('bn_' + k, JSON.stringify(v));
      put('cfg', {lang: o.lang || 'en'});
      if (o.rd) put('rd_token', 'BENCH' + '0'.repeat(27));
      if (o.tb) { put('tb_token', 'TEST0000-not-a-real-key-0000'); put('tb_enabled', true); }
      (o.flags || []).forEach((f) => put('link_v10_' + f, true));
    }, [mock.base, tb.base, o]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(mock.base + '/web/index.html' + (o.hash || ''));
    return {ctx, page, errs};
  }
  async function press(o) {
    const {ctx, page, errs} = await open(o);
    const out = await page.evaluate(async ([o, DL, h1, base]) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let i = 0; i < 100 && !(window.TN && TN.provider); i++) await wait(50);
      const S = await TN.provider('sources'), pl = await TN.provider('player');
      await TN.loadScript('linkspec.js'); await TN.loadScript('linkcore.js');
      if (o.rd) { await TN.provider('rd'); await TN.load('rdv'); }
      await wait(600);
      const q = {type: 'movie', id: 1, title: 'Bench Film', year: 2024};
      const r = o.addon ? {url: DL + '/addon/resolve/realdebrid/BENCH' + '0'.repeat(27) + '/' + h1 + '/0/Bench.Film.2024.1080p.mp4', label: '[RD+] Bench Film 2024 1080p', status: 'cached', group: 'rd', size: 0}
        : {hash: h1, fileIdx: 0, file: 'Bench.Film.2024.1080p.mp4', label: 'Bench Film 2024 1080p', status: o.st || (o.rd ? 'cached' : 'torrent'), verified: !!o.rd && !o.st, rd: !!o.rd, group: 'addons', size: 0};
      const first = {url: DL + '/nothing.mp4', label: 'dead', status: 'direct', group: 'addons', size: 0}, rows = o.chain ? [first, r] : [r];
      if (o.warm) { if (!window.TNTorBox) await TN.loadScript('torbox.js'); await TNTorBox.warm([h1]); await wait(150); }
      if (o.prepare) await TNTorBox.prepare({hash: h1, fileIdx: 0, file: r.file}, {want: q});
      const st = S.ready ? S.ready(r, q) : {}, t0 = performance.now(), m = {};
      const done = new Promise((ok) => {
        const real = TNPerf.mark;
        TNPerf.mark = function (s) { if (m[s] == null) m[s] = Math.round(performance.now() - t0); if (s === 'first_frame') setTimeout(ok, 50); return real.apply(TNPerf, arguments); };
        setTimeout(ok, o.limit || 9000);
      });
      S.play(rows[0], q, {rows}).catch((e) => { m.threw = String(e && e.message); });
      if (o.leave) { for (let i = 0; i < 500 && !document.getElementById('src_tbm'); i++) await wait(5); await wait(o.leave); if (TN.closeModal) TN.closeModal(); const x = document.getElementById('src_tbm') || document.getElementById('src_rdm'); if (x) x.remove(); }
      await done;
      return {m, asks: !!document.querySelector('[role=alertdialog]'), p2pBad: !!(r.p2p && r.p2p.state === 'rejected'), kept: !!(window.TNTorBox && TNTorBox.ready({hash: h1, fileIdx: 0, file: r.file}, q)), why: st.why || '', src: (document.querySelector('video') || {}).currentSrc || '', text: ((document.getElementById('src_tbm') || {}).textContent || ''), playing: pl.playing()};
    }, [o, DL, H(0xa1), mock.base]);
    await new Promise((x) => setTimeout(x, 300));
    Object.assign(out, {rd: mock.stats().rd || 0, left: mock.left().length, tb: tb.log.length, tbLeft: tb.items.length, by: /\/dl\/\d+\/\d+\//.test(out.src) ? 'tb' : out.src ? 'other' : '', errs});
    await ctx.close();
    return out;
  }
  async function sc(id, o, ok) {
    if (arg('only', '') && id.indexOf(arg('only', '')) !== 0) return;
    const rs = [];
    for (let i = 0; i < (o.once ? 1 : RUNS); i++) rs.push(await press(o));
    const n = rs.filter((r) => ok(r) && !r.errs.length).length, g = (k) => { const a = rs.map((r) => r.m[k]).filter((x) => x != null); return a.length ? med(a) + ' / ' + Math.max.apply(null, a) : '-'; };
    if (n < rs.length) { bad++; console.log(JSON.stringify(rs.find((r) => !ok(r) || r.errs.length))); }
    console.log((id + ' '.repeat(26)).slice(0, 26), 'ok ' + n + '/' + rs.length, '| address', g('link_ready'), '| first frame', g('first_frame'), '| RD requests', rs[0].rd, '| TorBox requests', rs[0].tb, '| by', rs[0].by || '-');
  }
  const frame = (r) => r.m.first_frame != null, byTb = (r) => frame(r) && r.by === 'tb' && r.tbLeft === 1, byRd = (r) => frame(r) && r.by === 'other' && r.tbLeft === 0;
  const un = {mode: 'uncached'}, RD = {rd: 1}, two = {rd: 1, tb: 1, tbHas: 1};
  await sc('rd_only', RD, byRd);
  await sc('rd_only_rdcore', {rd: 1, flags: ['rdcore']}, byRd);
  await sc('tb_only_cold', {tb: 1, tbHas: 1}, byTb);
  await sc('tb_only_sheet_open', {tb: 1, tbHas: 1, warm: 1}, (r) => byTb(r) && r.why === 'tb_ok');
  await sc('tb_only_prepared', {tb: 1, tbHas: 1, warm: 1, prepare: 1}, byTb);
  await sc('both_tb_has', two, (r) => byTb(r) && r.rd === 0);
  // a row marked "not ready at Real-Debrid": the "start a download?" question would hold the press; TorBox answers first
  await sc('both_tb_has_no_question', Object.assign({st: 'rd'}, two), (r) => byTb(r) && r.rd === 0);
  await sc('both_tb_has_playerfirst', Object.assign({flags: ['rdcore', 'playerfirst']}, two), (r) => byTb(r) && r.rd === 0);
  await sc('both_only_rd_has', {rd: 1, tb: 1}, byRd);
  await sc('rd_uncached_alone', {rd: 1, rdCfg: un, once: 1, limit: 6000}, (r) => !frame(r));
  await sc('both_rd_uncached', Object.assign({rdCfg: un}, two), (r) => byTb(r) && r.left === 0 && r.rd === 0);
  await sc('rdplus_lost_at_rd', Object.assign({addon: 1, rdCfg: {mode: 'infringing'}}, two), (r) => byTb(r) && r.left === 0);
  await sc('chain_to_tb_row', {tb: 1, tbHas: 1, warm: 1, chain: 1}, byTb);
  await sc('tb_not_ready', {tb: 1, once: 1, limit: 1500}, (r) => !frame(r) && r.tbLeft === 0 && /does not have/.test(r.text));
  await sc('tb_left', {tb: 1, tbHas: 1, leave: 70, once: 1, limit: 1500}, (r) => !frame(r) && !r.playing && r.tbLeft === 0);
  // review: TorBox said ready and then refused: Real-Debrid is not added to without the question; a dead address is not handed out again
  await sc('tb_refuses_asks', Object.assign({st: 'rd', warm: 1, once: 1, limit: 2500, rdCfg: un, tbFail: {requestdl: [429, 'MONTHLY_LIMIT']}}, two), (r) => !frame(r) && r.rd === 0 && r.asks && r.tbLeft === 0);
  await sc('tb_dead_address', {tb: 1, tbHas: 1, warm: 1, once: 1, limit: 4000, dlDead: 1}, (r) => !frame(r) && !r.kept && !r.p2pBad && r.tbLeft === 0);
  // the account panel: keyboard only, then the sizes of what a finger presses
  if (!arg('only', '') || arg('only') === 'panel') {
    const {ctx, page, errs} = await open({lang: 'he'});
    await page.setViewportSize({width: 390, height: 844});
    await page.evaluate(async () => { for (let i = 0; i < 100 && !(window.TN && TN.provider); i++) await new Promise((r) => setTimeout(r, 50)); location.hash = '#/services'; });
    const ok1 = await page.waitForSelector('#tb_in', {state: 'attached', timeout: 10000}).then(() => true, () => false);
    let ok = ok1;
    if (ok1) {
      await page.evaluate(() => { let p = document.getElementById('tb_in'); while ((p = p.parentElement)) if (p.tagName === 'DETAILS') p.open = true; });
      await page.focus('#tb_in'); await page.keyboard.type('TEST0000-not-a-real-key-0000'); await page.keyboard.press('Enter');
      const on = await page.waitForFunction(() => /bench@example/.test((document.getElementById('tb_st') || {}).textContent || ''), null, {timeout: 5000}).then(() => true, () => false);
      const small = await page.evaluate(() => Array.from(document.querySelectorAll('#tb_f input,#tb_f button,label:has(#tb_sw)')).filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.id || e.textContent));
      const shown = await page.evaluate(() => document.body.innerHTML.includes('TEST0000'));
      if (arg('shot', '')) { await page.evaluate(() => document.getElementById('tb_f').scrollIntoView({block: 'center'})); await page.screenshot({path: path.join(arg('shot'), 'torbox_panel_he.png')}); }
      await page.focus('#tb_x'); await page.keyboard.press('Enter');
      const off = await page.waitForFunction(() => !document.getElementById('tb_x') && TN.get('tb_token', 'x') === '', null, {timeout: 5000}).then(() => true, () => false);
      ok = on && off && !small.length && !shown && !errs.length;
      if (!ok) console.log(JSON.stringify({on, off, small, shown, errs}));
    }
    console.log('panel (keyboard, 390 px)  ', ok ? 'ok' : 'FAILED'); if (!ok) bad++;
    await ctx.close();
  }
  await b.close(); await mock.close(); tb.close();
  console.log(bad ? 'FAILED ' + bad : 'torbox_page OK (simulated numbers, median / worst ms)');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
