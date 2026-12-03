'use strict';
// node src/qa/web/t_v711.js - 7.1.1: Real-Debrid pre-check of the top 3 rows (owner decision 03/12) on a mocked RD,
// plus the V7.1 leftovers: iptv.js own-list filter (radio / broken), My sources stale M3U re-check, add-form type reset.
// Mocks only: nothing leaves the machine.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const V = require(path.join(WEB, 'rdv.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const hx = (c) => c.repeat(40);
const TOK = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnop';
const tio = (h, fi) => `https://torrentio.strem.fun/resolve/realdebrid/${TOK}/${h}/null/${fi}/Movie.2020.mkv`;

// plan per hash: {st: status after addMagnet, err: {rdCode,status} thrown by addMagnet, slow: ms of latency}
function fake(o) {
  o = o || {};
  let clock = 1e6, nextId = 1;
  const torrents = Object.assign({}, o.account || {});
  const log = [], times = [], store = {};
  const api = async (p, opts) => {
    log.push((opts.method || 'GET') + ' ' + p + (opts.signal ? ' +sig' : ''));
    times.push(clock);
    clock += 20;
    if (opts.signal && opts.signal.aborted) throw {name: 'AbortError'};
    if (o.hook) await o.hook(p, opts);
    if (opts.signal && opts.signal.aborted) throw {name: 'AbortError'};
    if (o.r429 && o.r429(p)) throw {status: 429};
    if (p.indexOf('/torrents?') === 0) return Object.keys(torrents).map((id) => ({id, hash: torrents[id].hash, status: torrents[id].status}));
    if (p === '/torrents/addMagnet') {
      const ih = /btih%3A([a-f0-9]{40})/.exec(opts.body)[1];
      const plan = (o.plan || {})[ih] || {st: 'waiting_files_selection'};
      if (plan.err) throw plan.err;
      const id = 'T' + nextId++;
      const files = [{id: 1, path: '/Movie.mkv', bytes: 2e9, selected: plan.st === 'downloaded' ? 1 : 0}];
      torrents[id] = {hash: ih, status: plan.st, files, links: plan.st === 'downloaded' ? ['https://real-debrid.com/d/' + id] : []};
      return {id};
    }
    let m = /^\/torrents\/info\/(.+)$/.exec(p);
    if (m) { const t = torrents[m[1]]; return {status: t.status, files: t.files, links: t.links}; }
    if (/selectFiles/.test(p)) throw new Error('selectFiles must never run in a pre-check');
    m = /^\/torrents\/delete\/(.+)$/.exec(p);
    if (m) { delete torrents[m[1]]; return {}; }
    if (p === '/unrestrict/link') return {download: 'https://x1.download.real-debrid.com/d/' + decodeURIComponent(opts.body.slice(5)).split('/').pop() + '/f.mkv', filename: 'f.mkv', filesize: 2e9};
    throw {status: 404};
  };
  const eng = V.create({api, now: () => clock, sleep: async (ms) => { clock += o.frozen ? 0 : ms; }, load: (k, d) => store[k] || d, save: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }});
  return {eng, log, times, torrents, store, clock: () => clock, tick: (ms) => { clock += ms; }};
}
const adds = (f) => f.log.filter((l) => /addMagnet/.test(l)).length;
const dels = (f) => f.log.filter((l) => /delete/.test(l));

(async () => {
  // 1. only the top 3 RD rows per title; cached -> verified with the unrestricted url kept; torrent deleted at once
  const H = ['a', 'b', 'c', 'd', 'e'].map(hx);
  let f = fake({plan: {[H[0]]: {st: 'downloaded'}}});
  let out = await f.eng.pre(H.map((h) => ({url: tio(h, 0)})), {title: 'tt1'});
  eq(out.length, 3, 'top 3 rows only');
  eq(adds(f), 3, 'three magnets added, no more');
  eq(Object.keys(f.torrents).length, 0, 'every added torrent deleted at once');
  ok(!f.log.some((l) => /selectFiles/.test(l)), 'never selectFiles');
  ok(dels(f).every((l) => !/\+sig/.test(l)), 'deletes carry no abort signal');
  eq(out[0].r.v, 'ok'); ok(/download\.real-debrid\.com/.test(out[0].r.url), 'unrestricted url kept');
  eq(f.eng.state({url: tio(H[0], 0)}).state, 'verified');
  eq(out[1].r.v, 'unknown', 'waiting_files_selection -> pending, not rejected');
  eq(f.eng.state({url: tio(H[1], 0)}).state, 'pending');
  // the click reuses the kept url: no new RD call
  const before = f.log.length;
  const click = await f.eng.resolve({url: tio(H[0], 0)});
  ok(click.play === out[0].r.url && f.log.length === before, 'click plays the kept url without new calls');
  // same title again: nothing more; another title gets its own 3
  out = await f.eng.pre(H.map((h) => ({url: tio(h, 0)})), {title: 'tt1'});
  eq(out.length, 0, 'a title is pre-checked once');
  // 2. short TTL: the ok verdict expires (RD removes files)
  f.tick(V.TTL.pre + 1000);
  eq(f.eng.state({url: tio(H[0], 0)}).state, 'pending', 'pre ok verdict expires after TTL.pre');
  ok(V.TTL.pre <= 30 * 60000, 'short TTL');

  // 3. infringing -> rejected with the reason; magnet_error -> rejected 'gone'
  f = fake({plan: {[H[0]]: {err: {rdCode: 35, status: 403}}, [H[1]]: {st: 'magnet_error'}}});
  out = await f.eng.pre([{url: tio(H[0], 0)}, {url: tio(H[1], 0)}], {title: 'x'});
  eq(f.eng.state({url: tio(H[0], 0)}), {state: 'rejected', why: 'removed'}, 'infringing_file -> rejected');
  eq(f.eng.state({url: tio(H[1], 0)}), {state: 'rejected', why: 'gone'});
  eq(Object.keys(f.torrents).length, 0, 'magnet_error torrent deleted');

  // 4. rate limit: >= 1 s between pre-check requests; per-minute cap
  f = fake();
  await f.eng.pre(H.slice(0, 3).map((h) => ({url: tio(h, 0)})), {title: 'r'});
  const gaps = f.times.slice(1).map((t, i) => t - f.times[i]);
  // the paced calls: everything but deletes (cleanup is never held back by the pace... it is paced by drop order)
  const paced = f.log.map((l, i) => [l, f.times[i]]).filter((x) => !/delete/.test(x[0]));
  ok(paced.slice(1).every((x, i) => x[1] - paced[i][1] >= V.PRE_GAP - 1), 'about 1 request a second');
  ok(gaps.length > 0, 'calls made');
  f = fake({frozen: true});                                                 // the pace sleeps but the clock stays in one minute
  let total = 0;
  for (let i = 0; i < 20; i++) { const r = await f.eng.pre([{url: tio(hx('0123456789abcdef'[i % 16]) , i)}], {title: 't' + i}); total += r.filter((x) => x.r.v === 'rate').length; }
  ok(f.log.filter((l) => !/delete/.test(l)).length <= V.PRE_CAP + 1 && total > 0, 'per-minute cap holds (later rows: rate, pending)');
  // 429: backs off, verdict stays pending, nothing remembered as bad
  f = fake({r429: (p) => /addMagnet/.test(p)});
  out = await f.eng.pre([{url: tio(H[0], 0)}, {url: tio(H[1], 0)}], {title: 'z'});
  eq(out[0].r.v, 'rate'); eq(f.eng.state({url: tio(H[0], 0)}).state, 'pending', '429 -> pending');
  ok(f.eng._t.rate() > f.clock(), 'backs off after 429');
  eq(adds(f), 1, 'no more adds during the back-off');

  // 5. abort after addMagnet: the torrent is still deleted (signal-free); cleanup() drops leftovers
  const ctl = new AbortController();
  f = fake({hook: async (p) => { if (/\/torrents\/info\//.test(p)) ctl.abort(); }});
  out = await f.eng.pre([{url: tio(H[0], 0)}, {url: tio(H[1], 0)}], {title: 'ab', signal: ctl.signal});
  eq(adds(f), 1, 'abort stops further rows');
  eq(Object.keys(f.torrents).length, 0, 'aborted check still deleted its torrent');
  ok(dels(f).length === 1 && !/\+sig/.test(dels(f)[0]), 'delete without the signal');
  eq(f.eng.state({url: tio(H[0], 0)}).state, 'pending', 'aborted row stays pending');
  // a failed delete stays recorded and cleanup() retries it
  let failDel = true;
  f = fake({hook: async (p) => { if (/delete/.test(p) && failDel) throw {status: 503}; }});
  await f.eng.pre([{url: tio(H[2], 0)}], {title: 'cl'});
  eq(f.eng._t.pre().length, 1, 'failed delete kept for cleanup');
  failDel = false; f.tick(5 * 60000);
  eq(await f.eng.cleanup(), 1); eq(Object.keys(f.torrents).length, 0, 'cleanup deleted it'); eq(f.eng._t.pre().length, 0);
  // the owner's own downloaded torrent: verified read-only, never deleted
  f = fake({account: {OWN: {hash: H[3], status: 'downloaded', files: [{id: 1, path: '/a.mkv', bytes: 2e9, selected: 1}], links: ['https://real-debrid.com/d/OWN']}}});
  out = await f.eng.pre([{url: tio(H[3], 0)}], {title: 'own'});
  eq(out[0].r.v, 'ok'); eq(adds(f), 0); ok(f.torrents.OWN, 'owner torrent untouched'); eq(dels(f).length, 0);
  // livecheck: a pre-check started while the background verify (no-add) runs on the same row still pre-checks it
  f = fake({plan: {[H[0]]: {st: 'downloaded'}}});
  const vp = f.eng.verify([{url: tio(H[0], 0)}], {});
  out = await f.eng.pre([{url: tio(H[0], 0)}], {title: 'race'});
  await vp;
  eq(out[0].r.v, 'ok', 'pre does not take the verify no-add unknown'); eq(adds(f), 1);
  // livecheck: cleanup() during the finally-drop sends ONE delete per torrent
  let rel = null;
  f = fake({hook: (p) => (/delete/.test(p) ? new Promise((r) => { rel = r; }) : null)});
  const pp = f.eng.pre([{url: tio(H[1], 0)}], {title: 'dd'});
  while (!rel) await new Promise((r) => setImmediate(r));
  const cp = f.eng.cleanup(); rel(); await pp; await cp;
  eq(dels(f).length, 1, 'no double delete');

  // 6. iptv.js own-list filter (radio / broken): tested in t_live.js (needs its TN harness)

  // 7. My sources: playlists checked before 7.1 are stale (no check.bad) -> re-checked; add-form type resets
  const M = require(path.join(WEB, 'mysources.js'));
  const list = [{id: 1, type: 'm3u', on: true, check: {valid: 3}}, {id: 2, type: 'm3u', check: {bad: []}}, {id: 3, type: 'xtream', check: {n: 1}},
    {id: 4, type: 'm3u', on: false, check: {}}, {id: 5, type: 'm3u', check: null}, {id: 6, type: 'stremio', check: {}}];
  eq(M.staleSources(list).map((x) => x.id), [1, 3], 'stale = enabled m3u/xtream checked without a broken list');
  ok(M.STALE_MAX > 0 && M.STALE_MAX <= 5, 'bounded');
  const src = fs.readFileSync(path.join(WEB, 'mysources.js'), 'utf8');
  ok(/typeSel\.value = det\.type \|\| ''/.test(src) && /o0\.value = ''/.test(src), 'type box resets to empty for an undetected input');
  ok(/recheckStale\(\)/.test(fs.readFileSync(path.join(WEB, 'iptv.js'), 'utf8')), 'iptv search triggers the stale re-check');
  const S = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
  ok(/Rv\.pre\(rows/.test(S) && /Rv\.cleanup/.test(S), 'sources.js wires pre + cleanup on close');
  ok(/rdvPreIv = setInterval\(\(\) => \{ if \(!alive\(\)\) stop\(\); \}/.test(S) && /signal: rdvPreCtl\.signal/.test(S), 'closing the sheet (not only ctl abort) stops the pre-check');
  ok(/DEV_RD/.test(fs.readFileSync(path.join(WEB, 'rd.js'), 'utf8')) && /hostname; const v = \(h === '127\.0\.0\.1' \|\| h === 'localhost'\)/.test(fs.readFileSync(path.join(WEB, 'rd.js'), 'utf8')), 'dev RD override only on a local origin');
  console.log('t_v711: ' + n + ' checks OK');
})().catch((e) => { console.error(e); process.exit(1); });
