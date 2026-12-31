'use strict';
// node src/qa/web/t_play_e2e.js - 11.18.0: a whole episode in the real app, in a real browser, on a phone, a car's screen and a TV:
//   a film with speech in known places is made here and played from a plain address and through the Telegram pipe (the service
//   worker), with a Hebrew subtitle that is 2.6 s late: the automatic sync puts it right with no key, a line sits in the
//   middle of the screen and inside it, the small "next episode" popup comes in the last 30 seconds, its button opens the
//   next episode, its x closes it for good, and going back brings it again.
//   Needs playwright-core, a Chromium and ffmpeg (CHROME_BIN); SKIPPED without them. SHOTS_DIR=<dir> keeps pictures.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), cp = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
const need = (name) => { for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } } try { return require(name); } catch (e) { return null; } };
const pw = need('playwright-core') || need('playwright');
const FF = (() => { try { cp.execFileSync('ffmpeg', ['-version'], {stdio: 'ignore'}); return true; } catch (e) { return false; } })();
if (!pw || !process.env.CHROME_BIN || !FF) { console.log('t_play_e2e: SKIPPED (needs CHROME_BIN, ffmpeg)'); process.exit(0); }
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const DUR = 200, LATE = 2.6, SR = 24000;
// where somebody speaks: irregular lines, known to the test
const lines = []; for (let t = 2.2, i = 0; t < DUR - 6; i++) { const d = 1.1 + ((i * 7919) % 17) / 10; lines.push([t, t + d]); t += d + 0.7 + ((i * 104729) % 29) / 10; }
function wav() {                                       // a voice (120 Hz and its harmonics in syllables) over quiet music and hiss
  const N = DUR * SR, b = Buffer.alloc(44 + N * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + N * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(N * 2, 40);
  let k = 0, r = 1;
  for (let i = 0; i < N; i++) {
    const t = i / SR; while (k < lines.length - 1 && t > lines[k][1]) k++;
    r = (r * 16807) % 2147483647;
    let x = 0.02 * Math.sin(2 * Math.PI * 80 * t) + 0.006 * (r / 1073741823 - 1);
    if (t >= lines[k][0] && t <= lines[k][1]) { const syl = 0.55 + 0.45 * Math.sin(2 * Math.PI * 4 * (t - lines[k][0])), f = 120 + 15 * Math.sin(t * 3); let y = 0; for (let h = 2; h < 18; h++) y += Math.sin(2 * Math.PI * f * h * t) / h; x += 0.16 * syl * y; }
    b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(x * 32767))), 44 + i * 2);
  }
  return b;
}
const ts = (s) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23);
const VTT = 'WEBVTT\n\n' + lines.map((l, i) => ts(l[0] + LATE) + ' --> ' + ts(l[1] + LATE) + '\n' + (i % 3 ? 'שורה ' + i + ', טקסט בעברית.' : 'זאת שורה ארוכה יותר, מספר ' + i + ',\nשנשברת לשתי שורות על המסך?')).join('\n\n') + '\n';
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.woff2': 'font/woff2', '.png': 'image/png'};
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-')), film = path.join(dir, 'film.webm');
  fs.writeFileSync(path.join(dir, 'a.wav'), wav());
  cp.execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=12', '-i', path.join(dir, 'a.wav'), '-t', String(DUR), '-c:v', 'libvpx', '-b:v', '500k', '-deadline', 'realtime', '-cpu-used', '8', '-g', '24', '-c:a', 'libopus', '-b:a', '64k', film]);
  const data = fs.readFileSync(film);
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0]);
    if (u === '/__film.webm') {
      const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), a = m ? +m[1] : 0, z = m && m[2] ? Math.min(+m[2], data.length - 1) : data.length - 1;
      r.writeHead(m ? 206 : 200, {'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': z - a + 1, 'content-range': `bytes ${a}-${z}/${data.length}`});
      return r.end(data.subarray(a, z + 1));
    }
    const f = path.join(WEB, path.normalize(u).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const b = await pw.chromium.launch({executablePath: process.env.CHROME_BIN, headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required']});
  try {
    for (const [name, w, h, touch, tg] of [['phone', 390, 844, true, false], ['land', 844, 390, true, true], ['car', 1000, 580, true, false], ['tv', 1920, 1080, false, true]].filter((x) => !process.env.E2E_ONLY || x[0] === process.env.E2E_ONLY)) {
      const cx = await b.newContext({viewport: {width: w, height: h}, hasTouch: touch, isMobile: touch, userAgent: name === 'tv' ? 'Mozilla/5.0 (Linux; Android 12; Google TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Android TV' : undefined}), errs = [];
      await cx.addInitScript(() => { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he'})); localStorage.setItem('bn_fit_offer', '1'); window.__tnDomCues = true; });
      await cx.route(/^https:/, (r) => r.abort());
      const p = await cx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
      await p.goto(base + '#/');
      await p.waitForFunction(() => window.TN && TN.view && TN.provider && navigator.serviceWorker && navigator.serviceWorker.controller, null, {timeout: 20000}).catch(() => {});
      await p.evaluate(async ({base, vtt, tg, size}) => {
        const P = await TN.provider('player'), src = await TN.provider('sources');
        window.__next = []; src.openNext = (x) => { window.__next.push(x); };
        const o = {title: 'סדרה לבדיקה', sub: 'S01E02', meta: {type: 'tv', title: 'Test Show', season: 1, episode: 2}, resumeKey: 'e2e', size,
          subs: [{label: 'he', lang: 'he', vtt}], next: async () => ({type: 'tv', title: 'סדרה לבדיקה', season: 1, episode: 3})};
        if (tg) o.tg = {source: {size, mime: 'video/webm', name: 'e2e.webm', readPart: async (i, part) => { if (i * part >= size) return new Uint8Array(0); const r = await fetch(base + '__film.webm', {headers: {Range: 'bytes=' + i * part + '-' + (Math.min(size, (i + 1) * part) - 1)}}); return new Uint8Array(await r.arrayBuffer()); }}};
        else o.url = base + '__film.webm';
        P.open(o);
      }, {base, vtt: VTT, tg, size: data.length});
      const at = name + (tg ? ' (Telegram pipe)' : '') + ': ';
      const plays = await p.waitForFunction(() => { const v = document.querySelector('.pl-root video'); return v && v.currentTime > 1 && !v.paused; }, null, {timeout: 25000}).then(() => true, () => false);
      ok(plays, at + 'it plays');
      // the subtitle: on by itself or picked from the list the film came with
      const cues = await p.waitForFunction(() => { const v = document.querySelector('.pl-root video'); return [...v.textTracks].some((t) => t.mode !== 'disabled' && t.cues && t.cues.length > 10); }, null, {timeout: 12000}).then(() => true, () => false);
      ok(cues, at + 'the subtitle that came with it is on');
      const first = () => p.evaluate(() => { const v = document.querySelector('.pl-root video'), t = [...v.textTracks].find((x) => x.mode !== 'disabled' && x.cues && x.cues.length > 10); return t ? t.cues[0].startTime : -1; });
      let c0 = -1; for (let i = 0; i < 40; i++) { c0 = await first(); if (Math.abs(c0 - lines[0][0]) < 0.35) break; await p.waitForTimeout(1000); }
      ok(Math.abs(c0 - lines[0][0]) < 0.35, at + 'the late subtitle is put right by itself (first line at ' + c0 + ', spoken at ' + lines[0][0] + ')');
      const seek = (t) => p.evaluate((t) => { document.querySelector('.pl-root video').currentTime = t; }, t);
      const long = lines.findIndex((l, i) => i % 3 === 0 && l[0] > 80 && l[1] - l[0] > 2);
      await seek(lines[long][0] + 0.3); await p.waitForTimeout(700);
      await p.evaluate(() => document.querySelector('.pl-root video').pause()); await p.waitForTimeout(500);
      const box = await p.evaluate(() => { const c = [...document.querySelectorAll('.pl-cues > span')].filter((e) => /שורה/.test(e.textContent)); if (!c.length) return null; const g = document.createRange(); g.selectNodeContents(c[0]); const q = g.getBoundingClientRect(); return {mid: q.left + q.width / 2, l: q.left, r: q.right, t: q.top, b: q.bottom, W: innerWidth, H: innerHeight}; });
      ok(box && Math.abs(box.mid - box.W / 2) < 3, at + 'the line is in the middle ' + JSON.stringify(box));
      ok(box && box.l >= 0 && box.r <= box.W && box.t > box.H * 0.4 && box.b <= box.H, at + 'and inside the screen, low');
      if (process.env.SHOTS_DIR) await p.screenshot({path: path.join(process.env.SHOTS_DIR, 'e2e_' + name + '_sub.png')});
      // the buttons of the panel do not lie on each other, on the time line or on the drag grip
      const over = await p.evaluate(() => { const R = document.querySelector('.pl-root'), L = [...R.querySelectorAll('.pl-row button, .pl-row input, .pl-subgrip')].filter((e) => e.getBoundingClientRect().width && getComputedStyle(e).visibility !== 'hidden').map((e) => [e.className, e.getBoundingClientRect()]), k = R.querySelector('.pl-seek'); if (k) L.push(['pl-seek', k.getBoundingClientRect()]);
        const out = []; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i][1], b = L[j][1], x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (x > 2 && y > 2) out.push(L[i][0] + ' / ' + L[j][0] + ' ' + Math.round(x) + 'x' + Math.round(y)); } return out; });
      ok(!over.length, at + 'nothing in the panel lies on another thing ' + JSON.stringify(over));
      const popup = () => p.evaluate(() => { const c = document.querySelector('.pl-root .pl-nextup'); if (!c || c.hidden) return null; const q = c.getBoundingClientRect(); return {l: q.left, r: q.right, t: q.top, b: q.bottom, W: innerWidth, H: innerHeight, bar: document.querySelector('.pl-root').classList.contains('pl-idle') ? 1e9 : document.querySelector('.pl-row').getBoundingClientRect().top, tx: c.innerText, foc: c.contains(document.activeElement)}; });
      const popIn = async (ms) => { for (let i = 0; i < ms / 250; i++) { const x = await popup(); if (x) return x; await p.waitForTimeout(250); } return null; };
      ok(!(await popup()), at + 'no popup in the middle');
      await seek(DUR - 25); await p.evaluate(() => document.querySelector('.pl-root video').play()); 
      let x = await popIn(8000);
      ok(x && x.l >= 0 && x.r <= x.W && x.t >= 0 && x.b <= x.H, at + 'the next-episode popup is on the screen ' + JSON.stringify(x));
      ok(x && (x.r - x.l) * (x.b - x.t) < x.W * x.H * 0.3, at + 'and small');
      await p.waitForTimeout(400); { const y = await popup(); ok(y && y.b <= y.bar, at + 'and not over the buttons ' + JSON.stringify(y)); }
      ok(x && /S01E03/.test(x.tx), at + 'it names the episode');
      if (name === 'tv') ok(x && x.foc, at + 'the remote is on its button');
      if (process.env.SHOTS_DIR) await p.screenshot({path: path.join(process.env.SHOTS_DIR, 'e2e_' + name + '_next.png')});
      await seek(60); await p.waitForTimeout(1200); ok(!(await popup()), at + 'went back: it goes');
      await seek(DUR - 22); x = await popIn(8000); ok(x, at + 'and comes again at the end');
      if (name === 'car') {
        await p.click('.pl-nextup .pl-cbtn:nth-child(2)'); await seek(DUR - 12); await p.waitForTimeout(2500); ok(!(await popup()), at + 'closed: it stays closed');
        await p.waitForFunction(() => document.querySelector('.pl-root video').ended, null, {timeout: 20000}).catch(() => {}); await p.waitForTimeout(1500);
        ok((await p.evaluate(() => window.__next.length)) === 0, at + 'and the next one is not opened by itself');
      } else {
        // 11.18.2: on a TV the remote's OK presses it, also when the focus is on the picture and not on the button
        if (name === 'tv') { await p.evaluate(() => document.querySelector('.pl-root').focus()); await p.waitForTimeout(200); ok(!(await popup()).foc, at + 'the focus is on the picture'); await p.keyboard.press('Enter'); }
        else await p.click('.pl-nextup .pl-pri');
        await p.waitForTimeout(1200);
        ok((await p.evaluate(() => window.__next.map((n) => n.episode).join())) === '3', at + 'its button opens the next episode, once');
      }
      ok(!errs.length, at + 'no page errors ' + JSON.stringify(errs.slice(0, 4)));
      await cx.close();
    }
  } finally { await b.close(); srv.close(); fs.rmSync(dir, {recursive: true, force: true}); }
  console.log(bad ? 't_play_e2e FAILED (' + bad + ' of ' + n + ')' : 't_play_e2e OK (' + n + ' checks)');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL t_play_e2e crashed: ' + (e && e.stack || e)); process.exit(1); });
