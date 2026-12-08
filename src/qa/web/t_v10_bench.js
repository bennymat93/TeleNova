'use strict';
// V10 P0: the link benchmark's mock (src/qa/v10/bench/mock.js) - the parts baseline v2 leans on. No ffmpeg, no browser:
// the "clips" are a few KB of filler. Also: the two timing marks P0 added to the product exist where the plan put them.
//   node src/qa/web/t_v10_bench.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const MS = require(path.join(ROOT, 'web', 'mysources.js'));
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log('FAIL ' + what); } };
const H = (x) => ('0'.repeat(40) + x.toString(16)).slice(-40);

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tn-benchmock-'));
  for (const f of ['clip.mp4', 'clip.mkv', 'seg000.ts', 'seg001.ts', 'seg002.ts', 'seg003.ts']) fs.writeFileSync(path.join(dir, f), Buffer.alloc(4096, f.length));
  const m = await require(path.join(ROOT, 'src', 'qa', 'v10', 'bench', 'mock.js')).start({media: dir, web: {'tg.js': '/* stand-in */'}});
  const auth = {Authorization: 'Bearer x', 'Content-Type': 'application/x-www-form-urlencoded'};
  const rd = (p, o) => fetch(m.base + '/rest/1.0' + p, Object.assign({headers: auth}, o));
  const add = async (h) => (await (await rd('/torrents/addMagnet', {method: 'POST', body: 'magnet=' + encodeURIComponent('magnet:?xt=urn:btih:' + h)})).json()).id;
  const link = async (id) => {
    await rd('/torrents/info/' + id); await rd('/torrents/selectFiles/' + id, {method: 'POST', body: 'files=all'});
    const info = await (await rd('/torrents/info/' + id)).json();
    return (await (await rd('/unrestrict/link', {method: 'POST', body: 'link=' + encodeURIComponent(info.links[0])})).json()).download;
  };
  try {
    // ---- orphans: what a press left in the account; a torrent the scenario owned beforehand is not one
    m.set({rd: {latency: 0, owned: true, ownedHash: H(7)}});
    ok(m.left().length === 0, 'a fresh account has no leftovers');
    const a = await add(H(1)), b = await add(H(2));
    await rd('/torrents');                                             // the owned torrent shows up in the list
    ok(m.left().length === 2 && m.left().every((t) => t.id === a || t.id === b), 'two added torrents are left, the owned one is not counted');
    ok((await (await fetch(m.base + '/_ctl')).json()).left.length === 2, '/_ctl reports the same list (the Kodi runner reads it)');
    await rd('/torrents/delete/' + a, {method: 'DELETE'});
    ok(m.left().length === 1 && m.left()[0].hash === H(2), 'a deleted torrent is no leftover');
    m.set({rd: {latency: 0}});
    ok(m.left().length === 0, 'set() starts a clean account');

    // ---- one link set apart by its hash; a link that dies with its torrent
    m.set({rd: {latency: 0}, media: {firstByteMs: 0, byHash: {[H(0xbad1)]: {status: 404}}}});
    const u1 = await link(await add(H(0xbad1))), u2 = await link(await add(H(0xc0de)));
    ok((await fetch(u1)).status === 404, 'byHash: the marked link answers 404');
    ok((await fetch(u2, {headers: {Range: 'bytes=0-9'}})).status === 206, 'byHash: another link is served');
    m.set({rd: {latency: 0, dieOnDelete: true}, media: {firstByteMs: 0}});
    const id3 = await add(H(3)), u3 = await link(id3);
    ok((await fetch(u3, {headers: {Range: 'bytes=0-9'}})).status === 206, 'dieOnDelete: alive while the torrent is there');
    await rd('/torrents/delete/' + id3, {method: 'DELETE'});
    ok((await fetch(u3)).status === 404, 'dieOnDelete: 404 after the delete');
    m.set({rd: {latency: 0}, media: {firstByteMs: 0}});
    const id4 = await add(H(4)), u4 = await link(id4);
    await rd('/torrents/delete/' + id4, {method: 'DELETE'});
    ok((await fetch(u4, {headers: {Range: 'bytes=0-9'}})).status === 206, 'without dieOnDelete the address outlives its torrent');

    // ---- live HLS, a viewer's own source, an archive item, the Telegram message
    m.set({hls: {latency: 0, segMs: 0}, mysrc: {latency: 0, key: 'K1'}, ia: {latency: 0}, tg: {partMs: 0}, media: {firstByteMs: 0}});
    const list = await (await fetch(m.base + '/hls/live.m3u8')).text();
    const segs = list.split('\n').filter((l) => l && l[0] !== '#');
    ok(/^#EXTM3U/.test(list) && !/ENDLIST/.test(list) && segs.length === 3, 'live list: 3 pieces, no end mark');
    ok((await fetch(new URL(segs[0], m.base + '/hls/live.m3u8'))).status === 200, 'the first piece is served');
    const rows = MS.parseM3u(await (await fetch(m.base + '/mysrc/list.m3u')).text());
    ok(rows.length === 2 && /\/media\/clip\.mp4$/.test(rows[0].url) && rows[0].kind === 'movie', 'own M3U: two entries the app reads as films');
    ok((await fetch(m.base + '/mysrc/jf/Videos/1/stream.mp4?static=true')).status === 401, 'media server: 401 without the key');
    ok((await fetch(m.base + '/mysrc/jf/Videos/1/stream.mp4?static=true&api_key=K1')).status === 200, 'media server: served with the key');
    const meta = await (await fetch(m.base + '/ia/metadata/bench_film')).json();
    ok(Array.isArray(meta.files) && meta.files.some((f) => /_512kb\.mp4$/.test(f.name) && /h\.264/.test(f.format)), 'archive item: an h.264 mp4 among its files');
    ok((await fetch(m.base + '/ia/download/bench_film/bench_film_512kb.mp4', {headers: {Range: 'bytes=0-9'}})).status === 206, 'archive item: the file is served');
    ok((await (await fetch(m.base + '/tg/info')).json()).size === 4096, 'the Telegram message knows the file size');

    // ---- the app's folder for the full-page run
    ok(/TeleNova|<html/i.test(await (await fetch(m.base + '/web/index.html')).text()), '/web/index.html is the app page');
    ok((await (await fetch(m.base + '/web/tg.js')).text()) === '/* stand-in */', 'one file can be replaced (the Telegram stand-in)');
    ok((await fetch(m.base + '/web/%2e%2e/src/HANDOFF.md')).status !== 200 && (await fetch(m.base + '/web/..%2f..%2fCLAUDE.md')).status !== 200, 'nothing outside web/ is served');
    ok((await fetch(m.base + '/web/no-such-file.js')).status === 404, 'a missing file is 404');
  } finally { await m.close(); fs.rmSync(dir, {recursive: true, force: true}); }

  // ---- the marks P0 added (docs/v10/phase2/22-pipeline-plan.md, step 0)
  const src = fs.readFileSync(path.join(ROOT, 'web', 'sources.js'), 'utf8');
  const at = src.indexOf('const v = await Rv.resolve(r, {timeout: 6000');   // V10 P1: the call also carries want: q
  ok(at > 0 && /perfMark\('rd', \{x:/.test(src.slice(at, at + 400)), "sources.js: an [RD+] row marks its 'rd' stage right after TNRdv.resolve");
  const Perf = require(path.join(ROOT, 'web', 'perf.js'));
  ok(Perf.STAGES.indexOf('rd') >= 0, "perf.js knows the 'rd' stage");
  const P = Perf.make({debug: true, load: () => [], save() {}});
  P.begin('link', {src: 'rd', from: 'test'}); P.mark('rd', {x: 'ok_fallback'});
  const rec = P.end('playing') || {};
  ok((rec.st || []).some((s) => s.s === 'rd' && s.x && s.x.x === 'ok_fallback'), 'the mark and its verdict word land in the record');
  const svc = fs.readFileSync(path.join(ROOT, 'src', 'plugin.video.nova', 'service.py'), 'utf8');
  const av = svc.indexOf('def onAVStarted(self):');
  ok(av > 0 && /tnperf\.mark\('av_started'/.test(svc.slice(av, av + 500)), "nova service.py: onAVStarted marks 'av_started'");

  console.log(bad ? 'V10 BENCH MOCK: ' + bad + ' of ' + n + ' failed' : 'V10 BENCH MOCK OK (' + n + ' checks)');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
