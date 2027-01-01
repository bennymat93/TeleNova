'use strict';
// node src/qa/web/t_filetypes_1200.js - 12.0: one file of every kind people have (ios-app/make_samples.sh, the same set the
//   iPhone, Mac and Android checks play) in the one built-in player of the website, in a real browser: the picture and the sound
//   play, by the browser itself or by the built-in engine, and a kind that cannot play here says so in words within seconds.
//   Needs playwright-core, a Chromium with H.264 and ffmpeg (CHROME_BIN); SKIPPED without them. ONLY=<regexp> picks files.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), cp = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
const need = (name) => { for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } } try { return require(name); } catch (e) { return null; } };
const pw = need('playwright-core') || need('playwright');
const FF = (() => { try { cp.execFileSync('ffmpeg', ['-version'], {stdio: 'ignore'}); return true; } catch (e) { return false; } })();
if (!pw || !process.env.CHROME_BIN || !FF) { console.log('t_filetypes_1200: SKIPPED (needs CHROME_BIN, ffmpeg)'); process.exit(0); }
// kinds no browser engine opens (the apps play them): they must say so, never stay on a black picture
const WORDS = {'wmv_wmv2_wma.wmv': /WMV/, 'ogv_theora_vorbis.ogv': /theora/i};
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
  '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4'};
let n = 0, bad = 0, kinds = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kinds-'));
  cp.execFileSync('bash', [path.join(ROOT, 'ios-app', 'make_samples.sh'), dir], {env: Object.assign({}, process.env, {SMALL: '1', LIMIT: '60'}), stdio: 'ignore'});
  const S = path.join(dir, '_samples');
  const names = JSON.parse(fs.readFileSync(path.join(S, 'index.json'), 'utf8')).filter((x) => !process.env.ONLY || new RegExp(process.env.ONLY).test(x));
  ok(process.env.ONLY || names.length >= 36, 'the files were made: ' + names.length);
  const srv = http.createServer((q, r) => {                 // answers ranges, as a real host does
    const u = decodeURIComponent(q.url.split('?')[0]), f = u.startsWith('/__s/') ? path.join(S, path.basename(u)) : path.join(WEB, path.normalize(u).replace(/\/$/, '/index.html'));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    const size = fs.statSync(f).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), a = m ? Number(m[1]) : 0, b = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (a >= size) { r.writeHead(416, {'content-range': 'bytes */' + size}); return r.end(); }
    const h = {'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'accept-ranges': 'bytes', 'content-length': b - a + 1};
    if (m) h['content-range'] = `bytes ${a}-${b}/${size}`;
    r.writeHead(m ? 206 : 200, h);
    if (q.method === 'HEAD') return r.end();
    const late = Number((/late=(\d+)/.exec(q.url) || [])[1]) || 0;
    if (late && q.headers['sec-fetch-dest'] === 'video') return setTimeout(() => fs.createReadStream(f, {start: a, end: b}).on('error', () => r.destroy()).pipe(r), late);
    return fs.createReadStream(f, {start: a, end: b}).on('error', () => r.destroy()).pipe(r);
  });
  await new Promise((y) => srv.listen(0, '127.0.0.1', y));
  const base = 'http://127.0.0.1:' + srv.address().port + '/', start = [];
  const b = await pw.chromium.launch({executablePath: process.env.CHROME_BIN, headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required']});
  const one = async (name, late) => {
    const cx = await b.newContext({viewport: {width: 1280, height: 720}, serviceWorkers: 'block'}), p = await cx.newPage(), errs = [];
    // the engine library itself (avplayer 1.3.1, VideoRenderPipeline.pause) throws this when the page pauses it before its first
    // picture is on: seen once in CI, the file plays on. Every other error counts.
    p.on('pageerror', (e) => { if (!/VideoRenderPipeline.*task has not played/.test(e.message)) errs.push(e.message); });
    await cx.addInitScript(() => localStorage.setItem('bn_cfg', JSON.stringify({lang: 'en'})));
    if (late) await p.route('**/avplayer.js*', (r) => setTimeout(() => r.continue().catch(() => null), 2000));      // an engine that takes its time
    await p.goto(base + '#/');
    await p.waitForFunction(() => window.TN && TN.provider, null, {timeout: 20000});
    const r = await p.evaluate(async ([u, sound]) => {
      const P = await TN.provider('player'), t0 = Date.now(), r = {t: 0, start: 0, w: 0, text: ''};
      P.open({url: u, title: 'kinds'});
      for (let i = 0; i < 150; i++) {
        await new Promise((k) => setTimeout(k, 200));
        const v = document.querySelector('.pl-video'), c = document.querySelector('.pl-card');
        if (v && v.currentTime > r.t) { if (!r.start && v.currentTime > 0.05) r.start = Date.now() - t0; r.t = v.currentTime; }
        r.w = (v && v.videoWidth) || 0;
        if (c && !c.hidden && c.offsetParent) { r.text = c.innerText.replace(/\s+/g, ' ').slice(0, 200); break; }
        if (r.t > 1.5 && (sound || r.w)) break;
      }
      P.close();
      return r;
    }, [base + '__s/' + name + (late ? '?late=' + late : ''), /^audio/.test(name)]).catch((e) => ({text: e.message}));
    await cx.close();
    const can = r.t > 1.5 && (/^audio/.test(name) || r.w > 0) && !r.text;
    ok(WORDS[name] ? can || WORDS[name].test(r.text) : can, name + (late ? ' (the browser gives up after ' + late + ' ms)' : '') + (WORDS[name] ? ': plays, or says why not ' : ': plays ') + JSON.stringify(r));
    ok(!errs.length, name + ': no page errors ' + errs.join(' | '));
    if (can) start.push(r.start);
    if (can && !late) kinds++;
  };
  try { const todo = names.slice(); await Promise.all([0, 1, 2].map(async () => { for (let x = todo.shift(); x; x = todo.shift()) await one(x); }));
    // the <video> gives the file up while the built-in engine is already opening it: that is not a failure of the link
    if (names.includes('flv_flv1_mp3.flv')) await one('flv_flv1_mp3.flv', 900);
  } finally { await b.close(); srv.close(); fs.rmSync(dir, {recursive: true, force: true}); }
  start.sort((x, y) => x - y);
  console.log(bad ? 't_filetypes_1200 FAILED (' + bad + ' of ' + n + ')' : 't_filetypes_1200 OK (' + n + ' checks; ' + kinds + ' of ' + names.length + ' kinds play, start: middle ' + start[start.length >> 1] + ' ms, longest ' + start[start.length - 1] + ' ms)');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
