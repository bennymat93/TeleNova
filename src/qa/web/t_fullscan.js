'use strict';
// node src/qa/web/t_fullscan.js - 11.16.0 (owner: "scan everything, all of it", TorBox and Real-Debrid): both accounts behind
//   stand-in servers, in a Chromium, no network.
//   TorBox: torrents, Usenet and web downloads of the account, its torrent and Usenet search; each kind's file opens by its own id
//   Real-Debrid: every page of torrents and downloads, the files inside packs, the asked episode only; a file opens at the press
const fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const need = (name) => { for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } } try { return require(name); } catch (e) { return null; } };
const done = () => { console.log(bad ? `t_fullscan FAILED (${bad} of ${n})` : `t_fullscan OK (${n} checks)`); process.exit(bad ? 1 : 0); };
const TB = require(path.join(WEB, 'torbox.js')), ML = require(path.join(WEB, 'mylib.js'));
{
  ok(ML.isEpisode('Show.S02E05.mkv', {season: 2, episode: 5}) && ML.isEpisode('Show 2x05.mkv', {season: 2, episode: 5}) && ML.isEpisode('Show.S02E04-E06.mkv', {season: 2, episode: 5}) && !ML.isEpisode('Show.S02E15.mkv', {season: 2, episode: 5}) && !ML.isEpisode('Show.S01E05.mkv', {season: 2, episode: 5}) && !ML.isEpisode('Show.1920x1080.mkv', {season: 20, episode: 10}), 'isEpisode');
  ok(!ML.isEpisode('Show.S02E05 720p-1080p.mkv', {season: 2, episode: 9}), 'isEpisode: a picture size is no span');
  const u = TB.usenetRows({data: {nzbs: [{hash: 'a', raw_title: 'A.mkv', nzb: 'https://x/a', size: 5, cached: true}, {hash: 'b', raw_title: 'B.mkv', nzb: 'https://x/b', cached: false}, {hash: 'c', raw_title: 'C', nzb: '', cached: true}]}});
  ok(u.length === 1 && u[0].lazy.kind === 'usenet' && u[0].lazy.nzb === 'https://x/a', 'usenetRows: only what TorBox has ready, or the viewer\'s own');
  const l = TB.libRows([{id: 1, name: 'P', hash: 'AB', download_present: true, files: [{id: 0, name: 'P/a.mkv', size: 9}, {id: 1, name: 'P/sample.mkv'}, {id: 2, name: 'P/a.nfo'}]}, {id: 2, download_present: false, files: [{id: 0, name: 'b.mkv'}]}], 'webdl');
  ok(l.length === 1 && l[0].kind === 'webdl' && l[0].file === '0' && l[0].hash === '', 'libRows: finished video files only');
}
(async () => {
  const pw = need('playwright-core') || need('playwright');
  if (!pw || !process.env.CHROME_BIN) { console.log('t_fullscan: browser part SKIPPED (set CHROME_BIN / PW_DIR)'); return; }
  const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml'};
  const srv = http.createServer((q, r) => { const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'))); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const b = await pw.chromium.launch({executablePath: process.env.CHROME_BIN, headless: true}), log = [];
  try {
    const cx = await b.newContext({serviceWorkers: 'block'}), errs = [];
    await cx.addInitScript(() => { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he'})); localStorage.setItem('bn_fit_offer', '1'); });
    const vid = (id, name, size) => ({id, name, short_name: name, size, mimetype: 'video/x-matroska'}), H = (c) => c.repeat(40);
    const api = (u, m) => {
      const p = u.pathname, q = u.searchParams;
      if (/torbox/.test(u.hostname) && u.hostname[0] === 's') return /^\/usenet\//.test(p) ? {success: true, data: {nzbs: [{hash: 'z1', raw_title: 'Fauda.S01E02.2160p.WEB.mkv', nzb: 'https://nzb.example/1', size: 9e9, cached: true}]}} : {success: true, data: {torrents: [{hash: H('d'), raw_title: 'Fauda.S01E02.1080p.BluRay.mkv', size: 4e9, cached: true, last_known_seeders: 12}]}};
      if (/torbox/.test(u.hostname)) {
        if (/requestdl/.test(p)) return {success: true, data: 'https://dl.example' + p + '/' + [q.get('torrent_id'), q.get('usenet_id'), q.get('web_id'), q.get('file_id')].join('_') + '.mkv'};
        if (/createusenetdownload/.test(p)) return {success: true, data: {usenetdownload_id: 77}};
        if (/createwebdownload/.test(p)) return {success: true, data: {webdownload_id: 88}};
        if (/mylist/.test(p)) {
          if (q.get('id') === '77') return {success: true, data: {id: 77, name: 'N', download_present: true, files: [vid(3, 'Fauda.S01E02.2160p.WEB.mkv', 9e9)]}};
          if (q.get('id') === '88') return {success: true, data: {id: 88, name: 'W', download_present: true, files: [vid(4, 'Hosted.Film.mkv', 2e9)]}};
          const k = /usenet/.test(p) ? ['usenet', 21] : /webdl/.test(p) ? ['webdl', 31] : ['torrents', 11];
          return {success: true, data: +(q.get('offset') || 0) ? [] : [{id: k[1], hash: H('a'), name: 'Fauda.' + k[0], download_present: true, files: [vid(5, `Fauda.S01E02.${k[0]}.1080p.mkv`, 2e9 + k[1]), vid(6, `Fauda.S01E03.${k[0]}.1080p.mkv`, 2e9)]}]};
        }
        return {success: true, data: {}};
      }
      if (/\/torrents\/info\/PK/.test(p)) return {id: 'PK', filename: 'Fauda.S01.1080p', status: 'downloaded', files: [{id: 1, path: '/Fauda.S01E01.mkv', bytes: 1e9, selected: 1}, {id: 2, path: '/Fauda.S01E02.mkv', bytes: 2e9, selected: 1}], links: ['https://real-debrid.com/d/P1', 'https://real-debrid.com/d/P2']};
      const pg = +(q.get('page') || 1);
      if (/\/torrents$/.test(p)) return pg === 1 ? Array.from({length: 2500}, (x, i) => ({id: 'T' + i, filename: 'Other.' + i + '.mkv', bytes: 1e9, status: 'downloaded', links: ['https://real-debrid.com/d/' + i]})) : pg === 2 ? [{id: 'PK', filename: 'Fauda.S01.1080p', bytes: 3e9, status: 'downloaded', links: ['https://real-debrid.com/d/P1', 'https://real-debrid.com/d/P2']}] : [];
      if (/\/downloads$/.test(p)) return pg === 1 ? [{id: 'D1', filename: 'Fauda.S01E02.720p.mkv', filesize: 5e8, download: 'https://dl.example/rd/d1.mkv', link: 'https://real-debrid.com/d/D1'}] : [];
      if (/unrestrict/.test(p)) return {download: 'https://dl.example/rd/unres.mkv', filename: 'Fauda.S01E02.mkv', filesize: 2e9};
      return {};
    };
    await cx.route(/^https:/, (r) => {
      const rq = r.request(), cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*'};
      if (rq.method() === 'OPTIONS') return r.fulfill({status: 204, headers: cors});
      const target = rq.headers()['x-tn-target'], u = new URL(target || rq.url());
      if (!/(torbox\.app|real-debrid\.com)$/.test(u.hostname)) return r.abort();
      log.push(rq.method() + ' ' + u.hostname + u.pathname + u.search);
      return r.fulfill({status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(api(u, rq.method()))});
    });
    const p = await cx.newPage(); p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto('http://127.0.0.1:' + srv.address().port + '/#/');
    await p.waitForFunction(() => window.TN && TN.view && TN.providers);
    await p.evaluate(() => { TN.put('tb_token', 'TEST0000-not-a-real-key-0000'); TN.put('tb_enabled', true); TN.put('rd_token', 'TEST0000NOTAREALKEY0000'); TN.put('rd_torrentio_on', false); });
    const q = {type: 'tv', title: 'Fauda', imdb: 'tt4565380', season: 1, episode: 2};
    const tb = await p.evaluate(async (q) => { await TN.loadScript('torbox.js'); const rows = await TNTorBox.search(q, {}); const open = []; for (const r of rows.filter((x) => x.lazy)) open.push([r.lazy.kind, (await TNTorBox.openItem(r.lazy, {want: q})).url]); return {rows: rows.map((r) => [r.label, r.addon || '', r.hash ? 'hash' : r.lazy.kind]), open, web: (await TNTorBox.openItem({link: 'https://host.example/f/abc'}, {want: {type: 'movie'}})).url}; }, q).catch((e) => ({err: String(e)}));
    ok(tb.rows && ['hash', 'usenet', 'torrents', 'webdl'].every((k) => tb.rows.some((r) => r[2] === k)), 'TorBox: its search (torrents, Usenet) and all three parts of the account answer: ' + JSON.stringify(tb));
    ok(tb.rows && !tb.rows.some((r) => /S01E03/.test(r[0])), 'TorBox: only the asked episode');
    const dl = Object.fromEntries((tb.open || []).map((x) => [x[1].replace('https://dl.example/v1/api/', ''), 1]));
    ok(['torrents/requestdl/11___5.mkv', 'usenet/requestdl/_21__5.mkv', 'usenet/requestdl/_77__3.mkv', 'webdl/requestdl/__31_5.mkv'].every((x) => dl[x]), 'TorBox: every kind opens by its own id ' + JSON.stringify(tb.open));
    ok(/webdl\/requestdl\/__88_4/.test(tb.web || ''), 'TorBox: a pasted link of a file host is fetched and opened');
    const rd = await p.evaluate(async (q) => { const R = await TN.provider('rd'); const rows = await R.ownRows(q, {}); const open = []; for (const r of rows) open.push((await R.openItem(r.lazy)).url); const s = await R.search('fauda s01e02', {limit: 50}); return {rows: rows.map((r) => r.label), open, s: s.map((x) => x.title)}; }, q).catch((e) => ({err: String(e)}));
    ok(rd.rows && rd.rows.some((x) => /720p/.test(x)) && rd.rows.some((x) => /Fauda.S01E02.mkv/.test(x)) && rd.rows.length === 2, 'Real-Debrid: a download and a file inside a pack on the second page, only the asked episode ' + JSON.stringify(rd));
    ok(rd.open && rd.open.includes('https://dl.example/rd/unres.mkv'), 'Real-Debrid: a file inside a pack opens');
    ok(rd.s && rd.s.some((x) => /S01E02/.test(x)), 'Real-Debrid: the search page finds the file inside the pack ' + JSON.stringify(rd.s));
    ok(log.some((x) => /real-debrid.*torrents\?.*page=2/.test(x)), 'Real-Debrid: the next pages are read');
    ok(!log.some((x) => /addMagnet|createtorrent/.test(x)), 'nothing was added to an account by looking');
    ok(!errs.length, 'no page errors ' + JSON.stringify(errs));
  } finally { await b.close(); srv.close(); }
})().then(done).catch((e) => { console.log('FAIL', (e && e.stack) || e); process.exit(1); });
