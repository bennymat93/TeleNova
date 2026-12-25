'use strict';
// node src/qa/web/t_tor_browser.js - 11.16.0 (owner): a magnet really plays inside the page. Two browsers and a small tracker on this
//   machine, nothing outside: one shares a film (WebRTC), the other opens its magnet with no account connected: the card
//   offers this device, the notice is accepted, the engine of p2p.js brings the pieces, the page's own player shows the
//   picture, a jump to the end works, the other file of the torrent is not downloaded, and closing leaves nothing behind.
//   Needs ffmpeg, a Chromium and webtorrent.min.js 1.9.7 (WT_JS=<path>); SKIPPED without them.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), cp = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
const need = (name) => { for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } } try { return require(name); } catch (e) { return null; } };
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const pw = need('playwright-core') || need('playwright'), WT = process.env.WT_JS || '';
const FF = (() => { try { cp.execFileSync('ffmpeg', ['-version'], {stdio: 'ignore'}); return true; } catch (e) { return false; } })();
if (!pw || !process.env.CHROME_BIN || !WT || !fs.existsSync(WT) || !FF) { console.log('t_tor_browser: SKIPPED (needs CHROME_BIN, WT_JS, ffmpeg)'); process.exit(0); }

// the tracker: one swarm, offers handed to the other peer, answers back to who asked
const peers = new Map();
function tracker(ws) {
  let me = '';
  ws.onMessage((d) => {
    let m; try { m = JSON.parse(String(d)); } catch (e) { return; }
    if (m.action !== 'announce') return;
    me = m.peer_id; peers.set(me, ws);
    if (m.answer) { const to = peers.get(m.to_peer_id); if (to) to.send(JSON.stringify({action: 'announce', info_hash: m.info_hash, peer_id: me, answer: m.answer, offer_id: m.offer_id})); return; }
    ws.send(JSON.stringify({action: 'announce', info_hash: m.info_hash, interval: 5, complete: 1, incomplete: 1}));
    const others = Array.from(peers.keys()).filter((k) => k !== me);
    (m.offers || []).slice(0, others.length).forEach((o, i) => peers.get(others[i]).send(JSON.stringify({action: 'announce', info_hash: m.info_hash, peer_id: me, offer: o.offer, offer_id: o.offer_id})));
  });
  ws.onClose(() => { if (me) peers.delete(me); });
}
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tor-')), film = path.join(dir, 'film.webm');
  cp.execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24,noise=alls=40:allf=t', '-t', '40', '-c:v', 'libvpx', '-b:v', '5M', '-minrate', '5M', '-maxrate', '5M', '-deadline', 'realtime', '-cpu-used', '8', '-g', '48', film]);
  const size = fs.statSync(film).size, MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.woff2': 'font/woff2', '.png': 'image/png'};
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0]);
    if (u === '/__seed') { r.writeHead(200, {'content-type': 'text/html'}); return r.end('<!doctype html><title>seed</title><script src="/__wt.js"></script>'); }
    const f = u === '/__wt.js' ? WT : u === '/__film' ? film : path.join(WEB, path.normalize(u).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://localhost:' + srv.address().port + '/', b = await pw.chromium.launch({executablePath: process.env.CHROME_BIN, headless: true, args: ['--autoplay-policy=no-user-gesture-required']});
  try {
    const cs = await b.newContext(); await cs.routeWebSocket(/tracker/, tracker);
    const s = await cs.newPage(); await s.goto(base + '__seed');
    const hash = await s.evaluate(async () => {
      const d = await (await fetch('/__film')).arrayBuffer(), junk = new Uint8Array(24 << 20); for (let i = 0; i < junk.length; i += 997) junk[i] = i & 255;
      window.c = new WebTorrent({uploadLimit: -1});
      return new Promise((res) => c.seed([new File([junk], 'a-extras.bin'), new File([d], 'Film.Test.2020.360p.webm')], {name: 'Film.Test.2020', announceList: [['wss://tracker.openwebtorrent.com']], pieceLength: 262144}, (t) => { window.t = t; res(t.infoHash); }));
    });
    const cx = await b.newContext({viewport: {width: 1100, height: 700}, deviceScaleFactor: process.env.SHOTS_DIR ? 2 : 1}), errs = [], csp = [];
    await cx.addInitScript(() => { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he'})); localStorage.setItem('bn_fit_offer', '1'); });
    await cx.routeWebSocket(/^wss:/, (ws) => { if (/openwebtorrent/.test(ws.url())) tracker(ws); });
    await cx.route(/^https:/, (r) => (/webtorrent@1\.9\.7\/webtorrent\.min\.js/.test(r.request().url()) ? r.fulfill({status: 200, contentType: 'text/javascript', headers: {'access-control-allow-origin': '*'}, body: fs.readFileSync(WT)}) : r.abort()));
    const p = await cx.newPage();
    p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (/Content Security|integrity/i.test(m.text())) csp.push(m.text().slice(0, 200)); });
    await p.goto(base + '#/');
    await p.waitForFunction(() => window.TN && TN.view && TN.provider && navigator.serviceWorker && navigator.serviceWorker.controller, null, {timeout: 15000}).catch(() => {});
    const shot = async (x) => { if (process.env.SHOTS_DIR) await p.screenshot({path: path.join(process.env.SHOTS_DIR, 'torplay_' + x + '.png')}); };
    await p.evaluate((h) => { TN.provider('services').then((V) => V.openAppLink('magnet:?xt=urn:btih:' + h + '&dn=Film.Test.2020.360p.webm&tr=' + encodeURIComponent('wss://tracker.openwebtorrent.com'), 'magnet')); }, hash);
    const dev = p.locator('button', {hasText: 'במכשיר הזה'}).first();
    ok(await dev.waitFor({timeout: 10000}).then(() => true, () => false), 'no account: the card offers to play on this device'); await shot('offer');
    p.setDefaultTimeout(8000);
    if (await dev.isVisible()) await dev.click();
    const ack = p.locator('#p2p_ack');
    ok(await ack.waitFor({timeout: 5000}).then(() => true, () => false), 'the notice comes before any peer is contacted');
    ok(peers.size === 1, 'nobody was contacted before it (' + peers.size + ')');
    await ack.check(); await shot('notice'); await p.click('#p2p_go');
    const again = await p.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 0.5 && v.videoWidth === 640; }, null, {timeout: 40000}).then(() => true, () => false);
    await shot('play');
    const st = () => p.evaluate(() => { const v = document.querySelector('video'); return v ? {t: v.currentTime, w: v.videoWidth, d: v.duration, e: v.error && v.error.message, src: String(v.currentSrc).slice(0, 80)} : null; });
    ok(again, 'the film plays in the page\'s own player ' + JSON.stringify(await st()) + ' ' + JSON.stringify(await p.evaluate(() => document.body.innerText.slice(-500))));
    if (again) {
      await p.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 33; });
      ok(await p.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 33.4 && !v.seeking; }, null, {timeout: 20000}).then(() => true, () => false), 'a jump near the end plays ' + JSON.stringify(await st()));
      const up = await s.evaluate(() => t.uploaded);
      ok(up < size * 1.25 + (2 << 20), 'only the film was downloaded, not the other file: ' + Math.round(up / 1048576) + ' MB of ' + Math.round(size / 1048576) + ' + 24');
      await p.evaluate(() => history.back()); await p.waitForTimeout(2500);
      ok(await p.evaluate(() => { const v = document.querySelector('video'); return !v || v.paused; }), 'Back leaves the player');
      ok(await s.evaluate(() => t.numPeers) === 0, 'leaving the player leaves the swarm');
      ok((await p.evaluate(async () => (await indexedDB.databases()).filter((d) => /^tn_tor_/.test(d.name)).length)) === 0, 'and nothing stays on the disk');
    }
    ok(!errs.length && !csp.length, 'no page errors, nothing blocked by the page\'s policy ' + JSON.stringify([errs, csp]));
  } finally { await b.close(); srv.close(); fs.rmSync(dir, {recursive: true, force: true}); }
  console.log(bad ? `t_tor_browser FAILED (${bad} of ${n})` : `t_tor_browser OK (${n} checks)`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL', (e && e.stack) || e); process.exit(1); });
