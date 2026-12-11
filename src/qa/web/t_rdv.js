'use strict';
// node src/qa/web/t_rdv.js - 7.0.2: web/rdv.js (Real-Debrid verdicts through the owner's account; design_rd B1-B9).
// Fake RD API and a fake clock only: nothing leaves the machine.
const assert = require('assert');
const V = require('../../../web/rdv.js');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };
const H1 = 'a'.repeat(40), H2 = 'b'.repeat(40), H3 = 'c'.repeat(40);
const TOK = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnop';
const TOK2 = 'ZYXWVUTSRQPONMLKJIHGFEDCBA9876543210zyxwvutsrqponmlk';
const tio = (h, fi, tok) => `https://torrentio.strem.fun/resolve/realdebrid/${tok || TOK}/${h}/null/${fi}/Movie.2020.mkv`;

// ---------------------------------------------------------------- keys are token-free (B1)
eq(V.rdKey({url: tio(H1, 2)}), 'ih:' + H1 + ':2', 'hash + file from a Torrentio url');
eq(V.rdKey({url: tio(H1, 2)}), V.rdKey({url: tio(H1, 2, TOK2)}), 'same key after a token refresh');
eq(V.maskUrl(tio(H1, 0)), V.maskUrl(tio(H1, 0, TOK2)), 'masked url is the same across tokens');
ok(V.maskUrl(tio(H1, 0)).indexOf(TOK) < 0, 'no token in the masked url');
ok(V.swapToken(tio(H1, 0), TOK2).indexOf(TOK2) > 0, 'click swaps the current token in');
eq(V.rdKey({url: `https://x.test/${H1}/${H2}/1/a.mkv`}), '', 'two hash segments: no key (ambiguous)');
eq(V.rdKey({ih: H1.toUpperCase(), fi: 0, url: 'https://x.test/a'}), 'ih:' + H1 + ':0', 'row.ih wins');
eq(V.rdKey({hash: H3}), 'ih:' + H3 + ':-', 'hash-mode row without a file index');
['rd_verdicts', 'rdv_added', 'rd_stats', 'src_linkmem', 'src_linktest', 'src_health', 'rd_dead'].forEach((k) => ok(V.NEVER_KEYS.indexOf(k) >= 0, k + ' is never transferred'));

// 10.0.5: Comet's /playback/<hash>/<service index>/<file|n>/<season>/<episode>: the service index is no file index
for (const tail of ['0/7/2/5', '0/n/2/5', '0/n/n/n', '1/n/1/1']) eq(V.hashOf({url: `https://comet.test/cfg/playback/${H1}/${tail}?name=x`}), {ih: H1, fi: null}, 'Comet ' + tail + ': no file hint');
eq(V.rdKey({url: `https://comet.test/cfg/playback/${H1}/0/n/2/5`}), 'ih:' + H1 + ':-', 'Comet rows share one key, the request picks the file');
eq(V.hashOf({url: tio(H1, 2)}), {ih: H1, fi: 2}, 'Torrentio index still read');
// 10.0.5: the sample rule reads the file name, not the folder; nothing left -> every video
eq(V.videoIds([{id: 1, path: '/Trailer Park Boys S01/Trailer.Park.Boys.S01E01.mkv', bytes: 4e8}, {id: 2, path: '/Trailer Park Boys S01/Sample/sample.mkv', bytes: 1e7}]), [1], 'a folder or title with the word Trailer keeps its videos');
eq(V.videoIds([{id: 1, path: '/sample.mkv', bytes: 1e7}]), [1], 'only a sample-looking video: chosen anyway (never "no video")');
eq(V.videoIds([{id: 1, path: '/Film-trailer.mp4', bytes: 3e7}, {id: 2, path: '/Film.mkv', bytes: 4e9}]), [2], 'a real trailer file is still dropped');

// ---------------------------------------------------------------- codes (B2 table)
eq([35, 28, 24, 7, 21, 8, 9, 22, 37, 34].map((c) => V.codeVerdict(c)), ['removed', 'removed', 'gone', 'gone', 'busy', 'token', 'account', 'account', 'ignore', 'rate']);
eq(V.codeVerdict(undefined, 429), 'rate');
eq(V.codeVerdict(undefined, 503), 'temp');

// ---------------------------------------------------------------- P2 verdicts (B3): never hide good links
eq(V.p2Verdict({opaque: true}).v, 'unknown', 'CORS-opaque is never hidden');
eq(V.p2Verdict({finalHost: 'stremthru.test', path: '/s/Movie.mkv', size: 3e9, promised: 3e9, type: 'video/x-matroska'}).v, 'ok', 'proxied large file is ok');
eq(V.p2Verdict({finalHost: 'x.download.real-debrid.com', path: '/d/Ep3.mkv', size: 1.5e9, promised: 50e9, type: 'application/force-download'}).v, 'ok', 'season-pack size in the title: not tiny; force-download is fine');
eq(V.p2Verdict({finalHost: 'torrentio.strem.fun', path: '/videos/failed_infringement_v2.mp4', size: 2e6, promised: 2e9}).v, 'removed');
eq(V.p2Verdict({finalHost: 'torrentio.strem.fun', path: '/videos/downloading_v2.mp4', size: 2e6, promised: 2e9}).v, 'notcached');
eq(V.p2Verdict({finalHost: 'torrentio.strem.fun', path: '/videos/limits_exceeded_v2.mp4', size: 2e6}).hide, undefined, 'limits: temp, not hidden');
eq(V.p2Verdict({finalHost: 'x.test', path: '/a', type: 'text/html'}).v, 'placeholder');
eq(V.p2Verdict({finalHost: 'x.download.real-debrid.com', path: '/d/Waiting.for.Godot.mkv', size: 1e9}).v, 'ok', 'a word in a real film name on RD: ok');

// ---------------------------------------------------------------- files
const files = [{id: 1, path: '/S01E01.mkv', bytes: 9e8}, {id: 2, path: '/Sample/sample.mkv', bytes: 1e7}, {id: 3, path: '/S01E02.mkv', bytes: 9e8}, {id: 4, path: '/info.nfo', bytes: 1}];
eq(V.videoIds(files), [1, 3], 'all videos, no samples (mirrors Torrentio)');
const sel = files.map((f) => Object.assign({}, f, {selected: f.id === 1 || f.id === 3 ? 1 : 0}));
eq(V.linkFor({files: sel, links: ['L1', 'L3']}, 2), 'L3', 'Torrentio index 2 -> RD id 3 -> second link');
eq(V.linkFor({files: sel, links: ['L1', 'L3']}, 1), '', 'unselected file: no link');

// ---------------------------------------------------------------- the engine on a fake RD
function fakeRd(o) {
  o = o || {};
  let clock = 1e6, nextId = 1;
  const torrents = Object.assign({}, o.account || {});   // id -> {hash, status, files, links}
  const log = [];
  const store = {};
  const api = async (path, opts) => {
    log.push((opts.method || 'GET') + ' ' + path + (opts.signal ? ' +sig' : ''));
    clock += o.lat || 50;
    const fe = o.fail && o.fail(path, log);
    if (fe) throw fe;
    if (path.indexOf('/torrents?') === 0) return Object.keys(torrents).map((id) => ({id, hash: torrents[id].hash, status: torrents[id].status}));
    if (path === '/torrents/addMagnet') {
      const ih = /btih%3A([a-f0-9]{40})/.exec(opts.body)[1];
      const id = 'T' + nextId++;
      const plan = (o.plan || {})[ih] || {final: 'downloaded'};
      torrents[id] = {hash: ih, status: 'waiting_files_selection', files: plan.files || [{id: 1, path: '/Movie.mkv', bytes: 2e9}], links: [], plan};
      return {id};
    }
    let m = /^\/torrents\/info\/(.+)$/.exec(path);
    if (m) { const t = torrents[m[1]]; return {status: t.status, files: t.files, links: t.links}; }
    m = /^\/torrents\/selectFiles\/(.+)$/.exec(path);
    if (m) {
      const t = torrents[m[1]], ids = decodeURIComponent(opts.body.split('=')[1]).split(',').map(Number);
      t.files = t.files.map((f) => Object.assign({}, f, {selected: ids.indexOf(f.id) >= 0 ? 1 : 0}));
      t.status = t.plan.final;
      t.links = t.status === 'downloaded' ? ids.map((i) => 'https://real-debrid.com/d/' + m[1] + '_' + i) : [];
      return {};
    }
    m = /^\/torrents\/delete\/(.+)$/.exec(path);
    if (m) { delete torrents[m[1]]; return {}; }
    if (path === '/unrestrict/link') return {download: 'https://x1.download.real-debrid.com/d/' + decodeURIComponent(opts.body.slice(5)).split('/').pop() + '/f.mkv', filename: 'f.mkv', filesize: 2e9};
    throw {status: 404};
  };
  const eng = V.create({api, now: () => clock, sleep: async (ms) => { clock += ms; }, load: (k, d) => store[k] || d, save: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
    refresh: async () => { log.push('REFRESH'); }, token: () => TOK2});
  return {eng, api, log, torrents, store, clock: () => clock, tick: (ms) => { clock += ms; }};
}

(async () => {
  // cached torrent not in the account: add, select all videos, downloaded -> ok; kept (it was ok) for fast replays
  let f = fakeRd();
  let r = await f.eng.check({url: tio(H1, 0)});
  eq(r.v, 'ok', 'cached -> ok');
  ok(Object.keys(f.torrents).length === 1, 'an ok torrent is kept for replays');
  // the click: a fresh url from unrestrict, no Torrentio hop
  r = await f.eng.resolve({url: tio(H1, 0)});
  ok(r.play && /download\.real-debrid\.com/.test(r.play) && !r.fallback, 'click plays the RD url');
  ok(!f.log.some((l) => /resolve/.test(l)), 'never fetched a /resolve url');
  // not cached: deleted at once, verdict notcached, delete runs without the abort signal
  f = fakeRd({plan: {[H2]: {final: 'downloading'}}});
  const ctl = new AbortController();
  r = await f.eng.check({url: tio(H2, 0)}, {signal: ctl.signal});
  eq(r.v, 'notcached');
  eq(Object.keys(f.torrents).length, 0, 'not-cached torrent deleted');
  ok(f.log.some((l) => l === 'DELETE /torrents/delete/T1'), 'delete has no signal');
  // owner's own downloading torrent: not a verdict on the link (7.0.2 fix) - a background check says unknown (not
  // stored, row not hidden), never deleted
  f = fakeRd({account: {OWN: {hash: H3, status: 'downloading'}}});
  r = await f.eng.check({hash: H3, status: 'rd'}, {noAdd: true});
  eq(r.v, 'unknown', 'owner\'s downloading entry: unknown'); ok(f.torrents.OWN, 'the owner\'s torrent is untouched');
  eq(f.eng.state({hash: H3, status: 'rd'}).state, 'pending', 'and the row is not hidden');
  // a stale magnet_error entry of the owner never blocks a click: the add path runs and finds it cached
  f = fakeRd({account: {OLD: {hash: H3, status: 'magnet_error'}}});
  r = await f.eng.resolve({hash: H3, status: 'rd'});
  ok(r.play && !r.fallback, 'stale owner entry: the click still plays'); ok(f.torrents.OLD, 'the owner\'s stale entry is untouched');
  // two entries for one hash: the downloaded one wins
  f = fakeRd({account: {A1: {hash: H3, status: 'downloaded', files: [{id: 1, path: '/a.mkv', selected: 1, bytes: 2e9}], links: ['https://real-debrid.com/d/own']}, A2: {hash: H3, status: 'dead'}}});
  r = await f.eng.check({hash: H3, status: 'rd'}, {noAdd: true});
  eq(r.v, 'ok', 'a downloaded duplicate wins over a dead one');
  // owner's season pack with only E01 selected: E05 is unknown in the background, never 'gone'
  f = fakeRd({account: {P: {hash: H3, status: 'downloaded', files: [{id: 1, path: '/E01.mkv', selected: 1, bytes: 1e9}, {id: 5, path: '/E05.mkv', selected: 0, bytes: 1e9}], links: ['https://real-debrid.com/d/e1']}}});
  r = await f.eng.check({url: tio(H3, 4)}, {noAdd: true});
  eq(r.v, 'unknown', 'unselected file of an owned pack: unknown, not gone');
  // a stored ok verdict whose link died (code 24): the account is asked again, never 'gone' for 6 h
  {
    let dead = false;
    f = fakeRd({fail: (p, log) => (dead && p === '/unrestrict/link' && log.filter((l) => /unrestrict/.test(l)).length === 1 ? {status: 404, rdCode: 24} : null)});
    await f.eng.check({url: tio(H1, 0)});
    f.tick(25 * 60e3); dead = true;
    r = await f.eng.resolve({url: tio(H1, 0)});
    ok(r.v === 'ok' && r.play, 'dead stored link: the chain runs again and plays (' + r.v + ')');
  }
  // owner's own downloaded torrent: one info + unrestrict, no addMagnet
  f = fakeRd({account: {OWN: {hash: H3, status: 'downloaded', files: [{id: 1, path: '/a.mkv', selected: 1, bytes: 2e9}], links: ['https://real-debrid.com/d/own']}}});
  r = await f.eng.resolve({hash: H3, status: 'rd'});
  ok(r.play && !f.log.some((l) => /addMagnet/.test(l)), 'account hit: no addMagnet');
  // code 35 -> removed, stored 30 days
  f = fakeRd({fail: (p) => p === '/torrents/addMagnet' ? {status: 403, rdCode: 35} : null});
  r = await f.eng.check({url: tio(H1, 0)});
  eq(r.v, 'removed'); f.tick(29 * 24 * 3600e3); eq(f.eng.verdictOf({url: tio(H1, 0)}).v, 'removed', 'removed kept 30 days');
  eq(f.eng.state({url: tio(H1, 0)}), {state: 'rejected', why: 'removed'}, 'rejected with a reason');
  // code 21 -> temp and no adds for 5 min
  f = fakeRd({fail: (p) => p === '/torrents/addMagnet' ? {status: 509, rdCode: 21} : null});
  r = await f.eng.check({url: tio(H1, 0)});
  eq(r.v, 'temp'); eq(f.eng.verdictOf({url: tio(H1, 0)}), null, 'temp is not stored');
  const adds = f.log.filter((l) => /addMagnet/.test(l)).length;
  await f.eng.check({url: tio(H2, 0)});
  eq(f.log.filter((l) => /addMagnet/.test(l)).length, adds, 'code 21 stops adds');
  // code 8 -> one refresh, then account (checks stop)
  f = fakeRd({fail: (p) => /torrents\?/.test(p) ? {status: 401, rdCode: 8} : null});
  r = await f.eng.check({url: tio(H1, 0)});
  eq(r.v, 'account'); eq(f.log.filter((l) => l === 'REFRESH').length, 1, 'one refresh');
  r = await f.eng.resolve({url: tio(H1, 0)});
  ok(r.fallback && r.play.indexOf(TOK2) > 0, 'account problem: click falls back to the add-on url with the current token');
  // in-flight dedup: a click adopts a running check
  f = fakeRd({lat: 200});
  const a = f.eng.check({url: tio(H1, 0)}), b = f.eng.check({url: tio(H1, 0)});
  eq(await a, await b, 'same promise');
  eq(f.log.filter((l) => /addMagnet/.test(l)).length, 1, 'one add for two asks');
  // verify(): eager cap of 6, pending rows beyond it untouched
  f = fakeRd();
  const rows = [];
  for (let i = 0; i < 10; i++) rows.push({url: tio(i.toString(16).repeat(40), 0), cached: true});
  // 7.0.2 integrator: the background check never adds a magnet (that starts RD downloads); only the account list
  await f.eng.verify(rows);
  eq(f.log.filter((l) => /addMagnet|selectFiles/.test(l)).length, 0, 'background verify never adds a magnet');
  const out = await f.eng.verify(rows, {allowAdd: true});
  eq(out.length, 6, 'eager verify covers 6 rows');
  eq(f.eng.state(rows[9]), {state: 'pending'}, 'row 10 stays pending');
  // sweep: verifier-added ok torrents leave after 24 h idle
  f.tick(25 * 3600e3);
  eq(await f.eng.sweep(), 6, 'six old verifier torrents removed');
  eq(Object.keys(f.torrents).length, 0);
  // 7.0.2 fix: a cleanup delete that fails (rate) is retried by sweep after a minute, not after 24 h
  {
    let block = false;
    f = fakeRd({plan: {[H2]: {final: 'downloading'}}, fail: (p) => (block && /delete/.test(p) ? {status: 429} : null)});
    block = true;
    r = await f.eng.check({url: tio(H2, 0)});
    eq(r.v, 'notcached');
    ok(Object.keys(f.torrents).length === 1 && f.store.rdv_added && Object.keys(f.store.rdv_added).length >= 0, 'failed delete: the torrent is still there');
    block = false; f.tick(3 * 60e3);
    eq(await f.eng.sweep(), 1, 'sweep retries the failed delete');
    eq(Object.keys(f.torrents).length, 0, 'and it is gone');
    // a not-ready torrent WE added that is still in the account is deleted on the next check, not read as a verdict
    f = fakeRd({plan: {[H2]: {final: 'downloading'}}, fail: (p, log) => (/delete/.test(p) && log.filter((l) => /delete/.test(l)).length === 1 ? {status: 429} : null)});
    await f.eng.check({url: tio(H2, 0)});
    f.tick(31 * 60e3);
    r = await f.eng.check({url: tio(H2, 0)}, {noAdd: true});
    eq(r.v, 'unknown', 'our own leftover in the account is not a verdict');
    eq(Object.keys(f.torrents).length, 0, 'and it is deleted on that check');
  }
  // the token bucket: 120 calls a minute at most
  f = fakeRd();
  const many = [];
  for (let i = 0; i < 60; i++) many.push(f.eng.check({url: tio((1000 + i).toString(16).padStart(40, '0'), 0)}));
  await Promise.all(many);
  ok(f.log.filter((l) => !/^DELETE/.test(l)).length <= 120, 'at most 120 RD calls in a minute, cleanup aside (' + f.log.length + ')');
  eq(Object.keys(f.torrents).length, 0, 'over the budget: what was added is still deleted');
  // 9.4.2: a click carries the signal on every call after the add (abandon = stop); the delete never does
  {
    f = fakeRd({plan: {[H2]: {final: 'downloading'}}});
    const c0 = f.clock();
    r = await f.eng.resolve({url: tio(H2, 0)});
    eq(r.v, 'notcached', '9.4.2 uncached click: notcached');
    ok(f.log.filter((l) => /info|selectFiles/.test(l)).every((l) => / \+sig$/.test(l)), '9.4.2 info / selectFiles carry the click signal');
    ok(f.log.some((l) => l === 'DELETE /torrents/delete/T1'), '9.4.2 cleanup delete without a signal');
    ok(f.clock() - c0 <= 4500, 'RD start: uncached verdict within ~4 s of RD time (' + (f.clock() - c0) + ' ms)');
    f = fakeRd();
    const c1 = f.clock();
    r = await f.eng.resolve({url: tio(H1, 0)});
    ok(r.play && !r.fallback, '9.4.2 cached click plays');
    ok(f.clock() - c1 < 600, '9.4.2 cached click: no fixed sleeps (' + (f.clock() - c1) + ' ms at 50 ms/call)');
  }
  // 9.4.2: a hung RD call: resolve answers by its budget, aborts the check, and the added torrent is deleted
  {
    let hang = null;
    const gate = new Promise((ok2) => { hang = ok2; });
    f = fakeRd();
    const api0 = f.eng;
    const store = {}, log = [];
    let added = 0, deleted = 0;
    const eng = V.create({now: Date.now, sleep: (ms) => new Promise((ok2) => setTimeout(ok2, Math.min(ms, 5))), load: (k, d) => store[k] || d, save: (k, v) => { store[k] = v; },
      api: (path, o) => {
        log.push(path);
        if (path.indexOf('/torrents?') === 0) return Promise.resolve([]);
        if (path === '/torrents/addMagnet') { added++; return Promise.resolve({id: 'X1'}); }
        if (path.indexOf('/torrents/delete/') === 0) { deleted++; return Promise.resolve({}); }
        return new Promise((ok2, no) => { if (o.signal) o.signal.addEventListener('abort', () => no({status: 0})); gate.then(() => ok2({status: 'downloaded'})); });
      }, token: () => TOK2});
    const t0 = Date.now();
    r = await eng.resolve({url: tio(H3, 0)}, {timeout: 200});
    ok(Date.now() - t0 < 1500, '9.4.2 hung RD call: answered by the budget (' + (Date.now() - t0) + ' ms)');
    ok(r.fallback, '9.4.2 hung RD call: falls back');
    eq([added, deleted], [1, 1], '9.4.2 the torrent our check added is deleted BEFORE the fallback is returned');
    hang(); void api0;
  }
  // 9.4.2: keepFresh renews an aged verified link with unrestrict only (no add, no select)
  {
    f = fakeRd();
    await f.eng.check({url: tio(H1, 0)}, {wantUrl: true});
    f.tick(16 * 60e3);
    const n0 = f.log.length;
    const fr = await f.eng.keepFresh([{url: tio(H1, 0)}], 2);
    eq(fr.length, 1, '9.4.2 keepFresh renewed one link');
    ok(f.log.slice(n0).every((l) => /unrestrict/.test(l)), '9.4.2 keepFresh only unrestricts');
    ok(await f.eng.warm(), '9.4.2 warm loads the account list');
  }
  // ---------------------------------------------------------------- review fixes
  const LC = require('../../../web/linkcore.js');
  const G = (id, path, b) => ({id, path, bytes: b});
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const core of [false, true]) {
    const tag = core ? ' (rdcore)' : '';
    const mk = (o) => {                                                     // fakeRd with linkcore, real time for slow adds
      const base = fakeRd(o), raw = o.store || base.store;
      const api = async (p, x) => {
        if (p === '/torrents/addMagnet' && o.slowAdd) { const r = await base.api(p, x); await new Promise((r2, no) => { const tm = setTimeout(r2, o.slowAdd); if (x.signal) x.signal.addEventListener('abort', () => { clearTimeout(tm); no({name: 'AbortError'}); }); }); if (o.loseAdd) throw {code: 'timeout'}; return r; }
        if (o.gate) await wait(o.gate);
        return base.api(p, x);
      };
      const dep = {api, now: base.clock, sleep: async (ms) => { base.tick(ms); }, load: (k, d) => raw[k] || d, save: (k, v) => { raw[k] = JSON.parse(JSON.stringify(v)); }, link: () => LC, core: () => (core ? LC : null), journal: () => LC.SPEC.journal, token: () => TOK};
      return Object.assign(base, {raw, eng: V.create(dep), again: () => V.create(dep)});
    };
    const pack = {url: 'https://x.test/resolve/' + H1 + '/pack'};
    const films = {[H1]: {final: 'downloaded', files: [G(1, '/Film 1 (2001).mkv', 5e9), G(2, '/Film 2 (2003).mkv', 9e9)]}};
    let a = mk({plan: films});
    for (const y of [2001, 2003, 2001]) { const r = await a.eng.resolve(pack, {want: {type: 'movie', year: y}}); ok(new RegExp('_' + (y === 2001 ? 1 : 2) + '/').test(r.play || ''), 'review: the ' + y + ' film of a collection' + tag + ' ' + r.play + ' ' + r.why); }
    a = mk({account: {OWN: {hash: H1, status: 'downloaded', files: films[H1].files.map((f) => Object.assign({selected: f.id === 2 ? 1 : 0}, f)), links: ['https://real-debrid.com/d/OWN_2']}}, plan: films});
    ok(/T1_1\//.test((await a.eng.resolve(pack, {want: {type: 'movie', year: 2001}})).play || ''), 'review: the account holds only the other film: not that one' + tag);
    const eps = {[H1]: {final: 'downloaded', files: [G(1, '/S.S01E01.mkv', 9e8), G(2, '/S.S01E02.mkv', 8e8)]}};
    // 10.0.5: the account holds the pack with ONLY E01 chosen (a one-file download kept earlier): E02 adds a new torrent with every video chosen
    a = mk({account: {OWN1: {hash: H1, status: 'downloaded', files: eps[H1].files.map((f) => Object.assign({selected: f.id === 1 ? 1 : 0}, f)), links: ['https://real-debrid.com/d/OWN1_1']}}, plan: eps});
    const r10 = await a.eng.resolve(pack, {want: {type: 'tv', season: 1, episode: 2}});
    ok(/T1_2\//.test(r10.play || '') && r10.v !== 'gone', 'review 10.0.5: the account holds only E01 selected: E02 is added anew, not "file_mismatch"' + tag + ' ' + JSON.stringify(r10).slice(0, 120));
    a = mk({plan: eps, gate: 5});
    const two = await Promise.all([1, 2].map((e) => a.eng.resolve(pack, {want: {type: 'tv', season: 1, episode: e}})));
    ok(/_1\//.test(two[0].play) && /_2\//.test(two[1].play), 'review: a press for E02 does not join the run of E01' + tag);
    a = mk({plan: eps, slowAdd: 40});
    const ac = new AbortController(), pr = a.eng.resolve(pack, {want: {type: 'tv', season: 1, episode: 1}, signal: ac.signal});
    await wait(15); ac.abort(); await pr; await wait(60);
    eq([Object.keys(a.torrents), Object.keys(a.raw.rdv_added || {})], [[], []], 'review: aborted while the add is on the wire: nothing stays' + tag);
    a = mk({plan: eps, slowAdd: 5, loseAdd: true, account: {OWN: {hash: H2, status: 'waiting_files_selection'}}});
    await a.eng.resolve(pack, {want: {type: 'tv', season: 1, episode: 1}});
    eq([Object.keys(a.torrents), Object.keys(a.raw.rdv_added)], [core ? ['OWN', 'T1'] : ['OWN', 'T1', 'T2'], ['p:' + H1]], 'review: the answer of the add was lost: its hash is remembered (RD start: the press asked once more)' + tag);
    a.tick(11 * 60e3);
    await a.again().sweep(); await wait(1);
    eq([Object.keys(a.torrents), Object.keys(a.raw.rdv_added)], [['OWN'], []], 'review: and the sweep of the next page deletes it' + tag);
    // two tabs, one store
    a = mk({plan: {}});
    const B = a.again(), uA = {url: tio(H1, 0)}, uB = {url: tio(H2, 0)};
    await B.sweep();                                                        // tab B read its ledger
    await a.eng.resolve(uA, {}); await B.resolve(uB, {}); await wait(1);
    eq(Object.keys(a.raw.rdv_added).sort(), ['T1', 'T2'], 'review: two tabs keep one ledger' + tag);
    await B.sweep({ahead: 5 * 3600e3}); await wait(1);
    eq([Object.keys(a.torrents).length, Object.keys(a.raw.rdv_added).length], [0, 0], 'review: any tab sweeps both' + tag);
    // a 429 after the file was chosen: the delete still goes out
    let hit = 0;
    a = mk({plan: {[H2]: {final: 'downloading'}}, fail: (p, log) => (/info/.test(p) && log.some((l) => /selectFiles/.test(l)) && !hit++ ? {status: 429} : null)});
    a.eng._t.rate();
    const r9 = await a.eng.resolve({url: tio(H2, 0)}, {});
    eq([r9.v, Object.keys(a.torrents).length], ['notcached', 0], 'review: one 429 after the choice: asked once more (RD start), the verdict stands, what was added is deleted' + tag);
  }
  // ---------------------------------------------------------------- RD start (slow / cancelled starts)
  {
    // a ready torrent that Real-Debrid calls "downloading" for 2.5 s first is played, not called "not cached"
    const mk = (over) => {
      let c = 0, at = 0; const log = [], T = {};
      const eng = V.create({now: () => c, sleep: async (ms) => { c += ms; }, load: (k, d) => d, save: () => {}, token: () => TOK2, api: async (p, o) => {
        log.push((o.method || 'GET') + ' ' + p); c += 100;
        const x = over && over(p, o, log, c); if (x) { if (x.err) throw x.err; return x; }
        if (p.indexOf('/torrents?') === 0) return [];
        if (p === '/torrents/addMagnet') { T.X = 1; return {id: 'X'}; }
        if (/selectFiles/.test(p)) { at = c; return {}; }
        if (/delete/.test(p)) { delete T.X; return {}; }
        if (/unrestrict/.test(p)) return {download: 'https://h' + log.filter((l) => /unrestrict/.test(l)).length + '.download.real-debrid.com/d/a.mkv'};
        const files = [{id: 1, path: '/a.mkv', bytes: 2e9, selected: at ? 1 : 0}];
        return !at ? {status: 'waiting_files_selection', files} : c - at < 2500 ? {status: 'downloading', files} : {status: 'downloaded', files, links: ['https://real-debrid.com/d/x']};
      }});
      return {eng, log, T, tick: (ms) => { c += ms; }};
    };
    let m = mk();
    r = await m.eng.resolve({url: tio(H1, 0)});
    ok(r.play && !r.fallback, 'ready after 2.5 s: plays (' + r.v + ')');
    ok(m.log.length < 16, 'and is not asked too often (' + m.log.length + ' requests)');
    // the address did not answer: a new one from the same link, nothing added again
    const r2 = await m.eng.resolve({url: tio(H1, 0)}, {failed: r.play});
    ok(r2.play && r2.play !== r.play && m.log.filter((l) => /addMagnet/.test(l)).length === 1, 'a fresh address without a new add');
    // one 503 / 429 / lost answer anywhere is asked again once
    for (const err of [{status: 503}, {status: 429, rdCode: 34}, {code: 'timeout'}]) for (const at of ['addMagnet', 'info', 'selectFiles', 'unrestrict']) {
      let once = 0;
      m = mk((p) => (p.indexOf(at) > 0 && !once++ ? {err} : null));
      r = await m.eng.resolve({url: tio(H1, 0)});
      ok(r.play && !r.fallback, 'one ' + (err.status || err.code) + ' at ' + at + ': still plays');
    }
    // a pause that a background check earned does not refuse the press
    m = mk((p, o) => (!o.press && p.indexOf('/torrents?') === 0 ? {err: {status: 429, rdCode: 34}} : null));
    r = await m.eng.check({url: tio(H1, 0)}, {noAdd: true});
    eq(r.v, 'rate', 'background: rate');
    r = await m.eng.resolve({url: tio(H1, 0)});
    ok(r.play && !r.fallback, 'the press right after it plays');
  }
  console.log('t_rdv OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL t_rdv:', e && e.stack || e); process.exit(1); });
