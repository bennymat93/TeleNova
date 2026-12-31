'use strict';
// node src/qa/web/t_channel_1200.js - 12.0: a TV channel in the one built-in player, in the real app and a real browser, on a
//   phone, a car's screen, a desktop and a TV: no video of its own in a sheet, a dead source is left for the next one, the
//   programme line, previous / next, the channel list, the guide, a favourite, the way back to the broadcast after a pause,
//   the channel keys, and the card when nothing plays.
//   Needs playwright-core, a Chromium, ffmpeg and hls.js (CHROME_BIN, HLS_JS=<hls.min.js>); SKIPPED without them. SHOTS_DIR keeps pictures.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), cp = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
const need = (name) => { for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } } try { return require(name); } catch (e) { return null; } };
const pw = need('playwright-core') || need('playwright');
const HLSJS = process.env.HLS_JS && fs.existsSync(process.env.HLS_JS) ? fs.readFileSync(process.env.HLS_JS) : null;
const FF = (() => { try { cp.execFileSync('ffmpeg', ['-version'], {stdio: 'ignore'}); return true; } catch (e) { return false; } })();
if (!pw || !process.env.CHROME_BIN || !FF || !HLSJS) { console.log('t_channel_1200: SKIPPED (needs CHROME_BIN, HLS_JS, ffmpeg)'); process.exit(0); }
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.m4s': 'video/iso.segment', '.mp4': 'video/mp4'};
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chan-')), SEG = 2, WIN = 10;
  let t0 = Date.now();
  cp.execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=330', '-t', '160', '-c:v', 'libvpx-vp9', '-b:v', '250k', '-deadline', 'realtime', '-cpu-used', '8', '-g', '30', '-c:a', 'aac',
    '-f', 'hls', '-hls_time', String(SEG), '-hls_list_size', '0', '-hls_segment_type', 'fmp4', '-strict', '-2', path.join(dir, 'x.m3u8')]);
  // Chromium has no AAC: the sound is left out of the pieces the test serves
  cp.execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(dir, 'x.m3u8'), '-an', '-c', 'copy', '-f', 'hls', '-hls_time', String(SEG), '-hls_list_size', '0', '-hls_segment_type', 'fmp4', '-hls_fmp4_init_filename', 'vi.mp4', '-strict', '-2', path.join(dir, 'v.m3u8')]);
  const live = () => {                                    // a broadcast: a window of ten pieces that moves with the clock
    const last = WIN + Math.floor((Date.now() - t0) / 1000 / SEG) % 60, first = last - WIN;
    let s = '#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:3\n#EXT-X-MEDIA-SEQUENCE:' + first + '\n#EXT-X-MAP:URI="/__live/vi.mp4"\n';
    for (let i = first; i < last; i++) s += '#EXTINF:2.0,\n/__live/v' + i + '.m4s\n';
    return s;
  };
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0]), H = {'access-control-allow-origin': '*'};
    if (/^\/__live\/(good|two)\.m3u8$/.test(u)) { r.writeHead(200, Object.assign({'content-type': 'application/vnd.apple.mpegurl', 'cache-control': 'no-store'}, H)); return r.end('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=300000,RESOLUTION=640x360,CODECS="vp09.00.21.08"\n/__live/media.m3u8\n'); }
    if (u === '/__live/media.m3u8') { r.writeHead(200, Object.assign({'content-type': 'application/vnd.apple.mpegurl', 'cache-control': 'no-store'}, H)); return r.end(live()); }
    if (u.startsWith('/__live/')) { const f = path.join(dir, path.basename(u)); return fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, Object.assign({'content-type': MIME[path.extname(f)] || 'text/plain'}, H)); r.end(e ? '' : d); }); }
    const f = path.join(WEB, path.normalize(u).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://localhost:' + srv.address().port + '/', errs = [];
  const b = await pw.chromium.launch({executablePath: process.env.CHROME_BIN, headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required']});
  const LOOKS = [['phone', 390, 844, true], ['land', 844, 390, true], ['car', 1000, 580, true], ['desk', 1280, 720, false], ['tv', 1920, 1080, false]].filter((x) => !process.env.ONLY || process.env.ONLY.split(',').includes(x[0]));
  try {
    for (const [name, w, h, touch] of LOOKS) {
      const cx = await b.newContext({viewport: {width: w, height: h}, hasTouch: touch, isMobile: touch, deviceScaleFactor: process.env.SHOTS_DIR ? 2 : 1, serviceWorkers: 'block',
        userAgent: name === 'tv' ? 'Mozilla/5.0 (Linux; Android 12; Google TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' : undefined});
      await cx.addInitScript(() => { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he'})); localStorage.setItem('bn_fit_offer', '1'); });
      await cx.route(/^https:/, (r) => (/hls\.js/.test(r.request().url()) ? r.fulfill({status: 200, contentType: 'text/javascript', headers: {'access-control-allow-origin': '*'}, body: HLSJS}) : r.abort()));
      const p = await cx.newPage(); p.on('pageerror', (e) => errs.push(name + ': ' + e.message));
      const shot = (x) => (process.env.SHOTS_DIR ? p.screenshot({path: path.join(process.env.SHOTS_DIR, 'chan_' + name + '_' + x + '.png')}) : null);
      t0 = Date.now();
      await p.goto(base + '#/');
      await p.waitForFunction(() => window.TN && TN.view && TN.provider, null, {timeout: 20000});
      await p.evaluate(async (base) => {
        const I = await TN.provider('iptv'), E = await TN.provider('epg'), now = Date.now(), H = 3600e3;
        const day = [['חדשות הבוקר', -3], ['תוכנית הבוקר', -2], ['המהדורה המרכזית', -0.4], ['סרט הערב: מסע אל הכוכבים', 0.6], ['לילה טוב', 2.5]];
        E.ready = async () => null; E.day = () => day.map((x, i) => ({title: x[0], start: now + x[1] * H, stop: now + (day[i + 1] ? day[i + 1][1] : 4) * H, desc: i === 3 ? 'מסע של צוות קטן אל קצה הגלקסיה.' : ''}));
        E.nowNext = (c) => { const l = E.day(); return {now: l[2], next: l[3]}; };
        const mk = (name, urls) => ({name, name_he: name, urls, url: urls[0], http: [], more: [], mako: [], logo: '', group: 'ישראל', cls: 'News'});
        window.__list = [mk('כאן 11', [base + '__live/none.m3u8', base + '__live/good.m3u8']), mk('ערוץ שני לבדיקה', [base + '__live/two.m3u8']), mk('ערוץ שאינו משדר', [base + '__live/dead.m3u8'])];
        for (let i = 4; i < 30; i++) window.__list.push(mk('ערוץ ' + i, [base + '__live/two.m3u8']));
        await I.open(window.__list[0], {list: window.__list, index: 0});
      }, base);
      const plays = () => p.waitForFunction(() => { const v = document.querySelector('.pl-root video'); return v && v.currentTime > 0.5 && !v.paused && v.readyState >= 3; }, null, {timeout: 25000}).then(() => true, () => false);
      ok(await plays(), name + ': plays after a dead source was left');
      const st = () => p.evaluate(() => { const g = (q) => document.querySelector('.pl-root ' + q), vis = (q) => { const e = g(q); return !!e && !!e.offsetWidth; };
        return {title: g('.pl-titles b').textContent, sub: g('.pl-titles span').textContent, live: vis('.pl-live'), behind: g('.pl-live').classList.contains('pl-behind'), prev: vis('.pl-chprev'), next: vis('.pl-chnext'), list: vis('.pl-chans'), guide: vis('.pl-guide'), fav: vis('.pl-fav'), rew: vis('.pl-rew'), seek: vis('.pl-seekrow'), epg: vis('.pl-epg'), epgT: g('.pl-epg').textContent, videos: document.querySelectorAll('video').length, sheet: !!document.querySelector('#sheet video, #modal video, #sheet iframe'), card: g('.pl-card').hidden ? '' : g('.pl-card').textContent, panel: g('.pl-panel').hidden ? '' : g('.pl-panel').textContent}; });
      await p.evaluate(() => document.querySelector('.pl-root').dispatchEvent(new MouseEvent('mousemove', {bubbles: true}))); await p.waitForTimeout(300);
      let a = await st();
      ok(a.title === 'כאן 11' && a.sub === 'המהדורה המרכזית', name + ': the channel and what is on now ' + a.title + ' / ' + a.sub);
      ok(a.live && !a.behind && a.prev && a.next && a.list && a.guide && a.fav && !a.rew && !a.seek && a.epg && /סרט הערב/.test(a.epgT), name + ': the controls of a channel ' + JSON.stringify(a));
      ok(a.videos === 1 && !a.sheet, name + ': one player, nothing in a sheet');
      await shot('play');
      // nothing lies on anything else, everything is inside the screen
      const over = await p.evaluate(() => { const R = document.querySelector('.pl-root'), L = [...R.querySelectorAll('.pl-top > *, .pl-row button, .pl-epg')].map((e) => [e.className, e.getBoundingClientRect()]).filter((x) => x[1].width), out = [];
        L.forEach((x) => { if (x[1].left < -1 || x[1].right > innerWidth + 1 || x[1].bottom > innerHeight + 1) out.push('outside ' + x[0]); });
        for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i][1], b = L[j][1]; if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1.5) out.push(L[i][0] + ' x ' + L[j][0]); } return out; });
      ok(!over.length, name + ': nothing overlaps ' + JSON.stringify(over));
      const press = (q) => p.evaluate((q) => { const e = document.querySelector('.pl-root ' + q); e.click(); }, q);
      await press('.pl-fav'); ok(await p.evaluate(() => TN.store.favs().some((f) => f.kind === 'web_channel') && document.querySelector('.pl-fav').getAttribute('aria-pressed') === 'true'), name + ': a favourite');
      await press('.pl-fav');
      await press('.pl-guide'); await p.waitForTimeout(150); a = await st(); ok(/לילה טוב/.test(a.panel) && /מסע של צוות/.test(a.panel), name + ': the guide'); await shot('guide');
      await p.keyboard.press('Escape');
      await press('.pl-chans'); await p.waitForTimeout(150); a = await st(); ok(/ערוץ שאינו משדר/.test(a.panel) && /המהדורה/.test(a.panel), name + ': the list with what is on'); await shot('list');
      await p.evaluate(() => [...document.querySelectorAll('.pl-ch')][1].click());
      ok(await plays(), name + ': a channel from the list plays'); a = await st(); ok(a.title === 'ערוץ שני לבדיקה' && !a.panel && a.videos === 1, name + ': its name, the list closed');
      // a pause: behind the broadcast, and back
      await p.evaluate(() => { const v = document.querySelector('.pl-root video'); v.pause(); });
      await p.waitForFunction(() => document.querySelector('.pl-live').classList.contains('pl-behind'), null, {timeout: 30000}).catch(() => 0);
      a = await st(); ok(a.behind, name + ': a pause leaves the broadcast ahead, and the button says so');
      if (name === 'phone') await shot('behind');
      await press('.pl-live'); await p.waitForTimeout(3500); a = await st(); { const pl = await plays(); ok(!a.behind && pl, name + ': back to live ' + JSON.stringify([a, await p.evaluate(() => { const v = document.querySelector('.pl-root video'), f = (r) => { const o = []; for (let i = 0; i < r.length; i++) o.push([r.start(i), r.end(i)]); return o; }; return {t: v.currentTime, p: v.paused, r: v.readyState, s: v.seeking, b: f(v.buffered), k: f(v.seekable)}; })])); }
      // the keys: the next channel is the one that does not broadcast -> the card says why, and the channel after it plays
      await p.keyboard.press('PageUp');
      await p.waitForFunction(() => !document.querySelector('.pl-card').hidden, null, {timeout: 30000}).catch(() => 0);
      a = await st(); ok(/ערוץ שאינו משדר/.test(a.title) && /אינו זמין/.test(a.card) && /הערוץ הבא/.test(a.card), name + ': the card of a channel that does not broadcast ' + a.card); await shot('fail');
      await p.keyboard.press('PageUp'); ok(await plays(), name + ': the channel after it'); a = await st(); ok(a.title === 'ערוץ 4' && !a.card, name + ': no card left');
      if (name === 'tv') {
        await p.evaluate(() => { document.querySelector('.pl-root').focus(); document.querySelector('.pl-root').classList.add('pl-idle'); });
        await p.keyboard.press('ArrowDown'); await p.waitForTimeout(200); a = await st(); ok(a.title === 'ערוץ שאינו משדר', 'tv: Down with the controls hidden = the channel before');
        await p.keyboard.press('2'); await p.waitForTimeout(1700); a = await st(); ok(a.title === 'ערוץ שני לבדיקה', 'tv: the digit 2 = the second channel');
        ok(await plays(), 'tv: it plays');
      }
      await p.evaluate(async () => (await TN.provider('player')).close());
      ok(await p.evaluate(() => !document.querySelector('.pl-root') && !document.querySelector('video')), name + ': closed, nothing left');
      await cx.close();
    }
  } finally { await b.close(); srv.close(); fs.rmSync(dir, {recursive: true, force: true}); }
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  console.log('t_channel_1200: ' + (n - bad) + '/' + n + ' OK');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('t_channel_1200: ERROR', e.stack); process.exit(1); });
