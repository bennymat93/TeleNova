'use strict';
// node src/qa/web/t_like_next_1182.js - 11.19.0 (owner, 31/12): "next episode" looks for the link that is the same as the one
// that just played (source, Hebrew subtitles inside, sound, picture, release) and plays it by itself; OK on the remote presses
// the "next episode" popup without moving to it. Part 1 the rules (Node), part 2 the app in a browser (SKIPPED without one).
const assert = require('assert'), fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const S = require(path.join(WEB, 'sources.js'));
const row = (o) => Object.assign({group: 'addons', from: 'Comet', label: 'Show.S01E03.1080p.WEB-DL.H264-GRP.mkv', quality: 1080, status: 'direct', url: 'https://x/' + Math.random()}, o);
const heb = {ok: true, sniff: {container: 'mkv', video: 'h264', subs: true, he: true, trk: true, slang: ['he', 'en']}}, eng = {ok: true, sniff: {container: 'mkv', video: 'h264', subs: true, trk: true, slang: ['en']}};
const played = row({label: 'Show.S01E02.1080p.WEB-DL.H264-GRP.mkv', probe: heb}), L = S.likeFacts(played);
eq([L.he, L.q, L.from, L.codec, L.src], ['yes', 1080, 'Comet', 'H.264', 'WEB'], 'what is compared');
const A = row({probe: heb}), B = row({from: 'Torrentio', probe: heb}), C = row({probe: eng}), D = row({quality: 720, label: 'Show.S01E03.720p.WEB-DL.H264-GRP.mkv', probe: heb}), U = row({probe: null});
eq(S.likePick([B, C, D, A], L, {}).go, A, 'the same source, picture and subtitles: at once, before the search ends');
eq(S.likePick([B, D], L, {}).go, null, 'only similar ones: waits for the rest');
eq(S.likePick([B, D], L, {done: true}).go, D, 'the end: the same source with Hebrew subtitles inside before another source');
eq(S.likePick([C, B], L, {done: true}).go, B, 'the same source without the subtitles gives way to another source with them');
eq(S.likePick([C], L, {done: true}).go, null, 'known to have no Hebrew subtitles inside: never by itself');
eq(S.likePick([U, B], L, {need: () => true}).wait, [U], 'subtitles not known: that link is read first');
eq(S.likePick([U, B], L, {need: () => true, late: true}).go, U, 'waited long enough: the next file of the same release and source');
const V = row({label: 'Show S01E03 another group HDTV.mkv', quality: 720});
eq(S.likePick([V, B], L, {late: true}).go, B, 'another release of that source, nothing known of it: the sure one of another source');
eq(S.likePick([U], L, {done: true}).go, U, 'the same source, nothing can be read of it: it is taken');
eq(S.likePick([row({from: 'Torrentio'})], L, {done: true}).go, null, 'another source with nothing known: the viewer chooses');
{ const tg = (c, o) => row(Object.assign({group: 'tgsearch', from: 'Telegram', url: '', tg: {chat_id: c, msg_id: Math.random()}, status: 'tg', label: 'Show S01E03 1080p תרגום מובנה.mkv'}, o));
  const T = S.likeFacts(tg('-1', {label: 'Show S01E02 1080p תרגום מובנה.mkv'})), same = tg('-1'), other = tg('-2');
  eq(S.likePick([other, same], T, {}).go, same, 'Telegram: the same channel first'); }
{ const dub = S.likeFacts(row({label: 'Show S01E02 מדובב', probe: {ok: true, sniff: {alang: ['he'], trk: true}}}));
  eq(S.likeScore(row({probe: {ok: true, sniff: {alang: ['en'], trk: true}}}), dub).ok, false, 'Hebrew sound played: another language is not the same'); }
console.log('t_like_next_1182 rules OK (' + n + ')');

const need = (x) => { for (const d of [process.env.PW_DIR, '/tmp/pwt', path.join(ROOT, 'node_modules')].filter(Boolean)) { try { return require(require.resolve(x, {paths: [d]})); } catch (e) { /* next */ } } try { return require(x); } catch (e) { return null; } };
const pw = need('playwright-core') || need('playwright');
if (!pw || !process.env.CHROME_BIN) { console.log('t_like_next_1182 browser: SKIPPED (needs CHROME_BIN)'); process.exit(0); }
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'};
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(WEB, path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/\/$/, '/index.html')); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream'}); r.end(e ? '' : d); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const b = await pw.chromium.launch({executablePath: process.env.CHROME_BIN, headless: true, args: ['--no-sandbox']});
  try {
    const cx = await b.newContext({viewport: {width: 1280, height: 720}, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 12; Google TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Android TV'});
    await cx.addInitScript(() => { localStorage.setItem('bn_cfg', JSON.stringify({lang: 'he'})); localStorage.setItem('bn_fit_offer', '1'); });
    await cx.route(/^https:/, (r) => (/cinemeta.*tt0000001/.test(r.request().url()) ? r.fulfill({json: {meta: {name: 'Show', videos: [2, 3].map((e) => ({season: 1, episode: e, released: '2020-01-01'}))}}, headers: {'access-control-allow-origin': '*'}}) : r.abort()));
    const p = await cx.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto('http://localhost:' + srv.address().port + '/#/');
    await p.waitForFunction(() => window.TN && TN.view && TN.provider, null, {timeout: 20000});
    // what: 'same' = the next episode has the same kind of link, 'none' = only links known to differ, 'touch' = the viewer takes over
    const run = (what) => p.evaluate(async (what) => {
      const src = await TN.provider('sources'), P = await TN.provider('player'), real = P.open, got = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const probe = (l) => ({ok: true, at: Date.now(), mbit: 50, sniff: {container: 'mp4', video: 'h264', audio: ['aac'], subs: true, trk: true, he: l === 'he', slang: [l]}, verdict: {play: 'yes'}});
      const mk = (e, res, l, i, who) => ({label: 'Show.S01E0' + e + '.' + res + 'p.WEB-DL.H264-GRP.mp4', from: who || 'Fake', quality: res, size: 1e9, status: 'direct', url: 'https://f.test/' + what + e + i + '.mp4', probe: probe(l), imdb: 1});
      let asked = 0;
      TN.registerProvider('fake', {kinds: ['source'], label: 'Fake', sources: async (q) => { asked = q.episode; await wait(300); return what === 'none' ? [mk(3, 1080, 'en', 1), mk(3, 720, 'en', 2)] : [mk(3, 2160, 'en', 1), mk(3, 720, 'he', 2), mk(3, 1080, 'he', 3), mk(3, 1080, 'en', 4)]; }});
      P.open = (o) => { got.push(o); };
      try {
        const req = {type: 'tv', title: 'Show', imdb: 'tt0000001', season: 1, episode: 2};
        const r0 = Object.assign(mk(2, 1080, 'he', 0), {group: 'fake'});
        await src.play(r0, req, {rows: [r0]});
        const nx = await got[0].next();
        src.openNext(nx, {});
        if (what === 'touch') { await wait(120); document.querySelector('#modal, .src_box').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true})); }
        for (let i = 0; i < 40 && got.length < 2; i++) await wait(150);
        return {asked, n: got.length, url: got[1] && got[1].url, sub: got[1] && got[1].sub, msg: document.body.innerText.includes('לא נמצא קישור דומה'), rows: document.querySelectorAll('.src_row').length, ask: !!document.querySelector('#src_auto button')};
      } finally { P.open = real; }
    }, what);
    let x = await run('same');
    ok(x.asked === 3 && x.n === 2 && /same33\.mp4$/.test(x.url), 'browser: the same source, picture and Hebrew subtitles plays by itself ' + JSON.stringify(x));
    x = await run('none');
    ok(x.n === 1 && x.rows > 0 && !x.ask, 'browser: nothing alike: the list stays for the viewer ' + JSON.stringify(x));
    x = await run('touch');
    ok(x.n === 1 && !x.ask, 'browser: a key in the list stops it ' + JSON.stringify(x));
    x = await p.evaluate(async () => { const src = await TN.provider('sources'); let k = 0; src.openNext({type: 'tv', title: 'Show', season: 1, episode: 3, tgRow: {}, open: () => { k++; }}); return k; });
    ok(x === 1, 'browser: an episode of a Telegram channel: its next file plays at once');
    ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  } finally { await b.close(); srv.close(); }
  console.log('t_like_next_1182 OK (' + n + ' checks)');
})().catch((e) => { console.log('FAIL t_like_next_1182: ' + (e && e.stack || e)); process.exit(1); });
