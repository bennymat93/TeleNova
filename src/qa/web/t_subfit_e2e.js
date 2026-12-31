'use strict';
// node src/qa/web/t_subfit_e2e.js - 11.19.0: the subtitle order in the real app, in a real browser, with the AI and the subtitle
// sources played by the test: (1) the first Hebrew subtitle found is of another film: the AI hears the film, the next one takes
// its place and its mistakes are corrected ahead of the viewer; (2) only a wrong one is found: the AI makes the subtitle.
// Needs playwright, a Chromium and ffmpeg (CHROME_BIN); SKIPPED without them.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), cp = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
const need = (name) => { for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(name, {paths: [d]})); } catch (e) { /* next */ } } try { return require(name); } catch (e) { return null; } };
const pw = need('playwright-core') || need('playwright');
const FF = (() => { try { cp.execFileSync('ffmpeg', ['-version'], {stdio: 'ignore'}); return true; } catch (e) { return false; } })();
if (!pw || !process.env.CHROME_BIN || !FF) { console.log('t_subfit_e2e: SKIPPED (needs CHROME_BIN, ffmpeg)'); process.exit(0); }
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png'};
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fit-')), film = path.join(dir, 'f.webm');
  cp.execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=200:sample_rate=24000', '-t', '240', '-c:v', 'libvpx', '-b:v', '200k', '-deadline', 'realtime', '-cpu-used', '8', '-g', '20', '-c:a', 'libopus', '-b:a', '32k', '-y', film]);
  const data = fs.readFileSync(film);
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0]);
    if (u === '/__f.webm') {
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
    await Promise.all([true, false].map(async (both) => {
      const cx = await b.newContext({viewport: {width: 1000, height: 580}}), errs = [], at = both ? 'two found: ' : 'one found: ';
      await cx.addInitScript(() => { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he'})); localStorage.setItem('bn_fit_offer', '1'); });
      await cx.route(/^https:/, (r) => r.abort());
      const p = await cx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
      await p.goto(base + '#/');
      await p.waitForFunction(() => window.TN && TN.view && TN.provider, null, {timeout: 20000});
      await p.evaluate(async ({base, both}) => {
        const P = await TN.provider('player'), S = await TN.provider('subs'); await TN.provider('sources').catch(() => null);
        for (let i = 0; i < 50 && !window.TNAI; i++) { if (i === 5) await TN.loadScript('ai.js').catch(() => null); await new Promise((r) => setTimeout(r, 100)); }
        const T = window.__T = {asr: 0, judge: 0, proof: 0, seen: []}, A = window.TNAI;
        A.keys = () => ({gemini: 'test', claude: '', any: true}); window.TNAiKeys = Object.assign({}, window.TNAiKeys, {has: () => true});
        A.asr = async (a) => { T.asr++; const st = a.start || 0, out = []; for (let k = Math.ceil(st / 4); k * 4 < st + (a.dur || 45) && out.length < 12; k++) out.push({s: k * 4 - st, e: k * 4 - st + 2, text: 'I am saying the line number ' + k}); return {cues: out, lang: 'en'}; };
        A.text = async (o) => {
          if (/HEARD/.test(o.user)) { T.judge++; const [h, s] = o.user.split('SUBTITLE'), pairs = []; const H = [...h.matchAll(/H(\d+) .*number (\d+)/g)], L = [...s.matchAll(/S(\d+) .*שורה מספר (\d+)/g)]; H.forEach((x) => { const y = L.find((z) => z[2] === x[2]); if (y) pairs.push([+x[1], +y[1]]); }); return {text: JSON.stringify({fit: pairs.length ? 'yes' : 'no', pairs})}; }
          T.proof++; return {text: [...o.user.split('Lines:')[1].matchAll(/(\d+)\|(.*שגיאח.*)/g)].map((m) => m[1] + '|' + m[2].replace('שגיאח', 'שגיאה')).join('\n') || 'NONE'};
        };
        const ts = (s) => new Date(s * 1000).toISOString().slice(11, 23);
        const make = (f) => 'WEBVTT\n\n' + Array.from({length: 58}, (_, i) => ts(i * 4 + 0.2) + ' --> ' + ts(i * 4 + 2.4) + '\n' + f(i)).join('\n\n');
        const w = make((i) => 'משפט של סרט אחר לגמרי ' + i), g = make((i) => 'אני אומר שורה מספר ' + i + (i > 8 && i % 4 === 0 ? ' שגיאח' : ''));
        const L = [{label: 'Wrong', lang: 'he', source: 'wizdom', score: 1, fetchVtt: async () => w}].concat(both ? [{label: 'Right', lang: 'he', source: 'ktuvit', score: 0.5, fetchVtt: async () => g}] : []);
        S.find = async () => { T.find = (T.find || 0) + 1; return L; };
        setInterval(() => { const v = document.querySelector('.pl-root video'), c = v && S.current(v); const x = c ? c.label : ''; if (x && T.seen[T.seen.length - 1] !== x) T.seen.push(x); T.eng = !!(window.TNSubEngine && !/^(off|idle)?$/.test(String(window.TNSubEngine.state().phase || ''))); }, 100);
        P.open({title: 'Film', url: base + '__f.webm', meta: {type: 'movie', title: 'Film', imdb: 'tt1234567', year: '2020'}, resumeKey: 'fit' + both});
      }, {base, both});
      const plays = await p.waitForFunction(() => { const v = document.querySelector('.pl-root video'); return v && v.currentTime > 1; }, null, {timeout: 30000}).then(() => true, () => false);
      ok(plays, at + 'it plays');
      if (both) {
        const right = await p.waitForFunction(() => window.__T.seen[window.__T.seen.length - 1] === 'Right', null, {timeout: 40000}).then(() => true, () => false);
        const fixed = await p.waitForFunction(() => { const v = document.querySelector('.pl-root video'); return [...v.textTracks].some((t) => t.mode !== 'disabled' && t.cues && [...t.cues].some((c) => /שגיאה/.test(c.text))); }, null, {timeout: 25000}).then(() => true, () => false);
        const T = await p.evaluate(() => window.__T);
        ok(right && T.seen[0] === 'Wrong', at + 'the wrong subtitle gives way to the right one ' + JSON.stringify(T));
        ok(fixed, at + 'its mistakes are corrected while it plays ' + JSON.stringify(T)); ok(!T.eng, at + 'the AI does not make a subtitle of its own');
      } else {
        const eng = await p.waitForFunction(() => window.__T.eng && window.__T.judge > 0, null, {timeout: 40000}).then(() => true, () => false);
        const T = await p.evaluate(() => window.__T);
        ok(eng && T.seen[0] === 'Wrong', at + 'none fits: the AI makes the subtitle ' + JSON.stringify(T));
      }
      ok(!errs.length, at + 'no page errors ' + JSON.stringify(errs.slice(0, 4)));
      await cx.close();
    }));
  } finally { await b.close(); srv.close(); fs.rmSync(dir, {recursive: true, force: true}); }
  console.log(bad ? 't_subfit_e2e FAILED (' + bad + ' of ' + n + ')' : 't_subfit_e2e OK (' + n + ' checks)');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL t_subfit_e2e crashed: ' + (e && e.stack || e)); process.exit(1); });
