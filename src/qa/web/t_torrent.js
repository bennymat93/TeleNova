'use strict';
// node src/qa/web/t_torrent.js - 7.2 (4יב): torrent rows from the owner's own sources on this device's engine.
// Mock engine + mock TorrServer only: no swarm, nothing leaves the machine.
const assert = require('assert');
const T = require('../../../web/torrent.js');
const S = require('../../../web/sources.js');
const V = require('../../../web/rdv.js');
const C = require('../../../web/startctl.js');
const M = require('../../../web/mysources.js');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };
const H = 'c12fe1c06bba254a9dc9f519b335aa7c1367a88a';

(async () => {
  // ---------------------------------------------------------------- magnet parsing
  eq(T.parseMagnet('magnet:?xt=urn:btih:' + H.toUpperCase() + '&dn=Movie.2020.mkv&tr=udp%3A%2F%2Ftr.example%3A80').hash, H, 'hex');
  const b32 = T.parseMagnet('magnet:?xt=urn:btih:YEX6DQDLXISUVHOJ6UM3GNNKPQJWPKEK&dn=A+B');
  eq(b32.hash, H, 'base32 -> hex'); eq(b32.dn, 'A B', 'dn');
  eq(T.parseMagnet('magnet:?xt=urn:btih:' + H + '&tr=udp%3A%2F%2Ft%3A1&tr=javascript:x').tr, ['udp://t:1'], 'only tracker schemes');
  eq(T.parseMagnet('https://x.test/a'), null, 'not a magnet'); eq(T.parseMagnet('magnet:?dn=x'), null, 'no hash');

  // ---------------------------------------------------------------- ingest (parseStream, My sources)
  const r1 = S.parseStream({url: 'magnet:?xt=urn:btih:' + H + '&dn=Movie.2020.1080p.mkv&tr=udp%3A%2F%2Ft%3A1', name: 'Own'}, 'Mine');
  eq([r1.status, r1.hash, r1.url, r1.file, r1.trackers], ['torrent', H, '', 'Movie.2020.1080p.mkv', ['udp://t:1']], 'magnet url -> info-hash row');
  const r2 = S.parseStream({infoHash: H, fileIdx: 2, sources: ['tracker:udp://a:1', 'dht:' + H], title: 'X'}, 'Mine');
  eq([r2.status, r2.fileIdx, r2.trackers], ['torrent', 2, ['udp://a:1']], 'infoHash row keeps its trackers');
  const mag = M.magnetOf({infoHash: H.toUpperCase(), sources: ['tracker:udp://a:1'], behaviorHints: {filename: 'f.mkv'}});
  eq(T.parseMagnet(mag).hash, H, 'My sources keeps an infoHash stream as its magnet');
  const rows = S.mysrcToRows([{url: mag, title: 'Film 2020', source: 'own'}, {url: 'https://x.test/a.mp4', title: 'b'}], {});
  eq([rows.length, rows[0].hash, rows[0].from], [2, H, 'own'], 'My sources search rows keep the magnet');

  // ---------------------------------------------------------------- gate: nothing before enable, notice, VPN rule
  const eng = {};
  eq(T.gate({}), 'p2p_off'); eq(T.gate({on: true}), 'p2p_notice');
  eq(T.gate({on: true, noticeAt: 1, vpnRequired: true, vpn: null, engine: eng}), 'vpn_needed');
  eq(T.gate({on: true, noticeAt: 1}), 'engine_missing'); eq(T.gate({on: true, noticeAt: 1, engine: eng}), '');

  // ---------------------------------------------------------------- mock engine
  function Mock(script) {
    const m = {calls: 0, active: 0, maxActive: 0, script};
    m.check = (row) => { m.calls++; m.active++; m.maxActive = Math.max(m.maxActive, m.active);
      const s = script[row.hash] || {};
      return new Promise((res, rej) => setTimeout(() => { m.active--; if (s.fail) rej(Object.assign(new Error('x'), {code: 'engine_error'})); else res(s.meta); }, s.ms || 5)); };
    m.open = (row) => ({url: 'http://127.0.0.1:8090/stream/x?link=' + row.hash, close() {}});
    return m;
  }
  const hx = (i) => (i.toString(16) + 'a'.repeat(40)).slice(0, 40);
  const files = (size) => [{name: 'Movie.2020.mkv', size}, {name: 'sample.mkv', size: 10}];
  const tor = (i, extra) => Object.assign({hash: hx(i), url: '', status: 'torrent', fileIdx: -1, size: 1000}, extra || {});
  const dev = (x) => Object.assign({on: true, noticeAt: 1, vpnRequired: false, acts: 0}, x || {});

  // gated: never a check call
  for (const d of [dev({on: false}), dev({noticeAt: 0}), dev({vpnRequired: true, vpn: false})]) {
    const m = Mock({}); const rs = [tor(1), tor(2)];
    await T.checkTop(rs, m, d, {});
    eq(m.calls, 0, 'no swarm contact before the gate opens');
    ok(rs.every((r) => r.p2p.state === 'pending' && r.p2p.why === T.gate(Object.assign({}, d, {engine: m}))), 'pending with the reason, never dropped');
  }
  // the verdicts
  const script = {};
  script[hx(1)] = {meta: {files: files(1000), peers: 9, seeds: 6, pieces: 1, rate: 5e6}};
  script[hx(2)] = {meta: {error: 'timeout'}, ms: 50};
  script[hx(3)] = {meta: {files: files(1000), peers: 0, seeds: 0}};
  script[hx(4)] = {meta: {files: files(1000), peers: 2, seeds: 1}};
  script[hx(5)] = {meta: {files: files(2000), peers: 9, seeds: 9}};
  script[hx(6)] = {meta: {files: files(1000), peers: 9, seeds: 9, pieces: 0.4}};
  script[hx(7)] = {meta: {files: files(1000), peers: 5, seeds: 5, browserPeers: 0}};
  script[hx(8)] = {fail: true};
  const want = {1: ['verified', 'ok'], 2: ['rejected', 'no_metadata'], 3: ['rejected', 'no_peers'], 4: ['rejected', 'seeds'], 5: ['rejected', 'size_mismatch'],
    6: ['rejected', 'pieces_missing'], 7: ['rejected', 'no_browser_peers'], 8: ['rejected', 'engine_error']};
  for (const i of Object.keys(want)) {
    const m = Mock(script), d = dev(); let acts = 0; d.onActivity = () => { acts++; };
    const r = tor(+i);
    await T.checkTop([r], m, d, {});
    eq([r.p2p.state, r.p2p.why], want[i], 'verdict ' + want[i][1]);
    eq(acts, 1, 'every check counts as P2P activity');
  }
  eq(T.verdict({files: files(1000)}, tor(1), null).why, 'no_peers');
  // episode / pack
  const ep = {files: [{name: 'Show.S01E01.mkv', size: 500}, {name: 'Show.S01E02.mkv', size: 500}], peers: 9, seeds: 9};
  eq(T.verdict(ep, tor(1, {size: 0}), {season: 1, episode: 2}).file, 'Show.S01E02.mkv', 'episode file picked from a pack');
  eq(T.verdict(ep, tor(1, {size: 0}), {season: 1, episode: 5}).why, 'pack', 'pack without the episode');
  eq(T.verdict(ep, tor(1, {size: 0, fileIdx: 0}), {season: 1, episode: 2}).why, 'file_mismatch', 'fileIdx points at another episode');
  // budget: at most 3 rows checked, at most 3 swarms at once, the rest pending p2p_unchecked
  {
    const sc = {}; for (let i = 1; i <= 7; i++) sc[hx(i)] = {meta: {files: files(1000), peers: 9, seeds: 9}, ms: 20};
    const m = Mock(sc), rs = []; for (let i = 1; i <= 7; i++) rs.push(tor(i));
    await T.checkTop(rs, m, dev(), {});
    eq(m.calls, 3, 'top 3 only'); ok(m.maxActive <= 3, 'never more than 3 swarms');
    eq(rs.slice(3).map((r) => r.p2p.why), ['p2p_unchecked', 'p2p_unchecked', 'p2p_unchecked', 'p2p_unchecked']);
    const sp = T.split(rs.concat([{url: 'https://x', status: 'direct'}]));
    eq(sp.shown.length + sp.hidden.length, 8, 'rows in == rows out (never a silent drop)');
  }
  // ---------------------------------------------------------------- ranking: cached > direct > p2p verified > rd > pending > rejected
  const ver = tor(1, {p2p: {state: 'verified', why: 'ok'}}), pen = tor(2, {p2p: {state: 'pending', why: 'checking'}}), rej = tor(3, {p2p: {state: 'rejected', why: 'no_peers'}});
  const cached = {url: 'https://rd/1', status: 'cached', label: 'c'}, direct = {url: 'https://d/1', status: 'direct', label: 'd'}, rdr = {url: 'https://rd/2', status: 'rd', label: 'r'};
  const order = S.sortRows([rej, pen, rdr, ver, direct, cached], {}).map((r) => r === cached ? 'cached' : r === direct ? 'direct' : r === ver ? 'p2p' : r === rdr ? 'rd' : r === pen ? 'pending' : 'rejected');
  eq(order, ['cached', 'direct', 'p2p', 'rd', 'pending', 'rejected'], 'ranking');
  // ---------------------------------------------------------------- judge: needrd only when there is no P2P route
  eq(S.judge(tor(1, {label: 'Movie 2020'}), {title: 'Movie', year: 2020}, {rdOn: false}).filter((w) => w === 'needrd').length, 1, 'no RD, no P2P: needrd');
  eq(S.judge(tor(1, {label: 'Movie 2020', p2p: {state: 'verified', why: 'ok'}}), {title: 'Movie', year: 2020}, {rdOn: false}), [], 'P2P verified: playable');
  eq(S.judge(tor(1, {label: 'Movie 2020', p2p: {state: 'rejected', why: 'no_peers'}}), {title: 'Movie', year: 2020}, {rdOn: false}), ['p2p_no_peers'], 'rejected: the P2P reason');
  eq(S.judge(tor(1, {label: 'Movie 2020'}), {title: 'Movie', year: 2020}, {rdOn: false, p2pOn: true}), [], 'device on, not checked yet: shown (pending)');
  // ---------------------------------------------------------------- autoOk with routes
  eq(V.autoOk(tor(1), null), false, 'RD-only torrent row: never automatic');
  eq(V.autoOk(tor(1, {p2p: {state: 'verified'}}), null), true, 'P2P-verified: automatic');
  eq(V.autoOk(tor(1, {p2p: {state: 'pending'}}), null), false, 'pending: never automatic');
  eq(V.autoOk(tor(1), null, 'p2p'), true, 'route argument');
  eq(T.routeOf(ver, dev({engine: {}})), 'p2p'); eq(T.routeOf(ver, dev({on: false, engine: {}})), '', 'device off: no route');
  // ---------------------------------------------------------------- link memory scoped by route
  {
    const st = {}; const mem = S.linkMemory({get: (k, d) => (k in st ? st[k] : d), put: (k, v) => { st[k] = v; }});
    const k = 'h:' + H + ':0';
    mem.put(k, false, 'p2p_no_peers', 'p2p');
    eq([mem.bad(k), mem.bad(k, 'p2p')], ['', 'p2p_no_peers'], 'a P2P failure never marks the RD route');
    mem.put(k, false, 'rd_notcached');
    eq(mem.bad(k, 'p2p'), 'p2p_no_peers', 'and the reverse');
    mem.put('h:x:1', false, 'p2p_no_browser_peers', 'p2p'); mem.put('h:x:1', false, 'engine_missing', 'p2p');
    eq(mem.get('h:x:1', 'p2p'), null, 'device reasons are never remembered');
    mem.put(k, true, '', 'p2p'); eq([mem.good(k, 'p2p'), mem.get(k, 'p2p').route], [true, 'p2p']);
    ok(!T.remember('no_browser_peers') && T.remember('no_peers'));
  }
  // ---------------------------------------------------------------- startctl kind 'p2p'
  eq(C.p2pDeadlines(), {meta: 8000, firstBytes: 15000});
  for (const picked of [true, false]) {
    let now = 0; const ctl = C.make({now: () => now, tick: 250});
    const p = {idx: 0, kind: 'p2p', picked, peers: 4}, alt = {idx: 1, kind: 'file', status: 'direct'};
    ctl.begin({kind: 'p2p', primary: p, candidates: [p, alt]});
    const acts = [];
    for (now = 0; now <= 16000; now += 250) { if (now === 250) ctl.on && ctl.on('resolved'); acts.push(...ctl.step()); }
    const prom = acts.find((a) => a.a === 'promote');
    if (picked) { ok(!prom, 'user-picked torrent: no promotion'); ok(acts.some((a) => a.a === 'miss' && a.stage === 'p2p'), 'miss stage p2p'); }
    else ok(prom && prom.why === 'p2p_slow', 'auto-chosen torrent: promoted at 3500');
    ok(acts.some((a) => a.a === 'status' && a.key === 'pl_st_p2p'), 'honest status line');
  }
  // ---------------------------------------------------------------- TorrServer adapter (mock server)
  eq(T.validServerUrl('http://192.168.1.5:8090', true), 'mixed_content', 'https page: LAN http blocked');
  eq(T.validServerUrl('http://localhost:8090', true), '', 'https page: localhost ok');
  eq(T.validServerUrl('http://192.168.1.5:8090', false), '');
  eq(T.validServerUrl('ftp://x', false), 'bad_url');
  {
    const log = [];
    const fetch = async (u, o) => { const b = o && o.body ? JSON.parse(o.body) : null; log.push([u.replace('http://localhost:8090', ''), b && b.action]);
      if (/\/echo$/.test(u)) return {ok: true, json: async () => ({})};
      if (b && b.action === 'add') return {ok: true, json: async () => ({hash: H, file_stats: [{path: 'Movie.2020.mkv', length: 1000}]})};
      if (b && b.action === 'get') return {ok: true, json: async () => ({active_peers: 7, connected_seeders: 5})};
      return {ok: true, json: async () => ({})}; };
    const srv = T.torrServer({url: 'http://localhost:8090/', https: true, fetch});
    ok(srv.usable && await srv.detect(), 'detect /echo');
    const r = tor(1, {hash: H});
    await T.checkTop([r], srv, dev(), {});
    eq([r.p2p.state, r.p2p.seeds, r.p2p.eng], ['verified', 5, 'torrserver']);
    await new Promise((res) => setTimeout(res, 5));
    ok(log.some((x) => x[1] === 'drop'), 'swarm dropped right after the check');
    eq(srv.open(r).url, 'http://localhost:8090/stream/Movie.2020.mkv?link=' + H + '&index=1&play', 'stream url (files counted from 1)');
    eq(T.torrServer({url: 'http://10.0.0.2:8090', https: true, fetch}).usable, false, 'LAN url from https: not usable');
  }
  // ---------------------------------------------------------------- Torrentio switch migration
  const g = (o) => (k, d) => (k in o ? o[k] : d);
  eq(T.torrentioMigrate(g({rd_token: 'TOKEN'})), true, 'RD connected before 7.2 -> ON (rows he relies on stay)');
  eq(T.torrentioMigrate(g({})), false, 'new install -> OFF');
  eq(T.torrentioMigrate(g({rd_token: 'TOKEN', rd_torrentio_on: false})), false, 'explicit choice wins');
  // settings never synced
  const W = require('../../../web/twins.js');
  ok(T.KEYS.every((k) => W.LOCAL.indexOf(k) >= 0), 'every torrent setting is device-local');
  ok(W.TWINS.some((r) => r[0] === 'bn:rd_torrentio_on' && r[2] === 'rd_torrentio_on'), 'rd_torrentio_on twin');
  // ---------------------------------------------------------------- review fixes (7.2)
  eq(V.autoOk(tor(1, {p2p: {state: 'verified'}}), null, ''), false, 'gate closed (route \'\'): a once-verified row is not automatic');
  const tio = {hash: H, url: '', status: 'rd', rd: true, label: 'Torrentio row'};
  eq(V.autoOk(tio, {v: 'ok'}, ''), true, 'RD-verified Torrentio hash row stays automatic (7.1.2 contract)');
  eq(V.autoOk(tio, null, ''), false, 'unverified Torrentio hash row: never automatic');
  eq(T.isTorrent(tio), false, 'Torrentio rows never take the P2P route');
  eq(T.isTorrent({hash: H, url: '', status: 'torrent', from: 'own'}), true, 'own-source hash row does');
  tio.p2p = {state: 'verified'};
  eq(T.routeOf(tio, {on: true, noticeAt: 1, engine: {}}), '', 'no P2P route for Torrentio even with a stale verdict');
  eq(await T.checkTop([{hash: H, url: '', status: 'rd', rd: true}], {check: () => { throw new Error('swarm contacted'); }}, {on: true, noticeAt: 1, engine: {}}).then((l) => l.length), 0, 'no swarm check for Torrentio');
  {
    // a P2P open failure stays on the P2P route of the link memory; the RD key is untouched
    const store = {}, st = {get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; }};
    const mem = S.linkMemory ? S.linkMemory(st) : null;
    if (mem) {
      mem.put('k1', false, 'p2p_engine_error', 'p2p'); eq(mem.bad('k1'), '', 'device reason: not stored, RD route clean');
      mem.put('k1', false, 'p2p_no_peers', 'p2p'); eq([mem.bad('k1'), !!mem.bad('k1', 'p2p')], ['', true], 'P2P bad mark kept apart from RD');
    }
  }
  {
    // Torrentio switch: decided at read time, never written (rd.js torrentioOn mirrors torrentioMigrate)
    const o = {}, get = (k, d) => (k in o ? o[k] : d);
    eq(T.torrentioMigrate(get), false, 'before sync: off');
    o.rd_token = 'TOKEN'; eq(T.torrentioMigrate(get), true, 'token arrives through sync later: on, without any write');
    ok(!('rd_torrentio_on' in o), 'nothing stored, nothing stamped or pushed');
  }
  // livecheck fixes (browser run against a mock TorrServer)
  {
    const SRC = require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'sources.js'), 'utf8');
    const PL = require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'player.js'), 'utf8');
    ok(/Rv\.autoOk\(x, undefined, route\)/.test(SRC) && /if \(x && x\.hash && !x\.url\) return route === 'p2p';/.test(SRC), 'rdAuto passes the P2P route; without rdv.js an unverified torrent never moves on by itself');
    ok(/isTorrent\(x\) && !\/\^\(p2p\|rd\)_\/\.test\(String\(why \|\| ''\)\)\) why = 'p2p_failed'/.test(SRC), 'a plain failure of a torrent row stays on the P2P route');
    const pAt = SRC.indexOf('async function play(r, q, ctx)');
    const vAt = SRC.indexOf('G.TNP2P.open(r, ', SRC.indexOf('p2m', pAt)), rAt = SRC.indexOf('if (r.hash && !url && !waitRd) {', pAt);
    ok(vAt > 0 && rAt > vAt && SRC.indexOf('return needRd((await devMore())', pAt) > rAt, 'a pressed torrent row opens on the engine before RD is asked for');
    ok(/p2p: !!p2pClose, close: p2pClose/.test(SRC), 'the first P2P stream hands its close to the player');
    ok(/nx\.p2p && typeof nx\.close === 'function'/.test(PL), 'a P2P link the player moved to is closed when the player is left');
  }
  // V10 P8: flag p2p (the adapter's v10), limits, an engine that cannot play
  {
    const mk = (o) => {
      const log = [], fetch = async (u, x) => {
        const b = x && x.body ? JSON.parse(x.body) : {};
        log.push(b.action || u);
        if (x && x.signal && x.signal.aborted) throw new Error('aborted');
        if (/settings/.test(u)) return {ok: true, json: async () => (b.action === 'get' ? {CacheSize: 64 * 1048576, UploadRateLimit: 5, Other: 7} : (log.push(b.sets), {}))};
        if (b.action === 'add') { if (o.slow) return {ok: true, json: async () => ({hash: H})}; await new Promise((r) => setTimeout(r, 520)); }
        return {ok: true, json: async () => ({hash: H, active_peers: o.peers, file_stats: [{path: 'F.mkv', length: 9e8}]})};
      };
      return {log, eng: T.torrServer({url: 'http://localhost:8090', fetch, v10: o.v10})};
    };
    const dev = {on: true, noticeAt: 1}, row = () => ({hash: H, status: 'torrent'});
    let m = mk({v10: true, peers: 9}), r = row();
    await T.checkTop([r], m.eng, dev, {});
    eq([r.p2p.state, m.log.indexOf('drop')], ['verified', -1], 'p2p on: a verified row keeps its swarm');
    m.eng.release([r]);
    ok(m.log.indexOf('drop') > 0, 'the list closed: the swarm is left');
    m = mk({v10: true, peers: 9, slow: true}); r = row();
    await T.checkTop([r], m.eng, dev, {});
    eq(r.p2p.state, 'verified', 'p2p on: an engine that answers before the metadata is asked again');
    m.eng.open(r); m.eng.release();
    eq(m.log.indexOf('drop'), -1, 'the opened row is not dropped when its list closes');
    m = mk({v10: true, peers: 1});
    eq((await T.pressCheck(m.eng, row(), null)).state, 'verified', 'one peer is enough for the viewer\'s own press'); m.eng.release();
    m = mk({v10: true, peers: 0});
    eq([(await T.pressCheck(m.eng, row(), null)).why, m.log.indexOf('drop') > 0], ['no_peers', true], 'no peers: said, and the swarm left');
    m = mk({v10: false, peers: 9}); r = row();
    await T.checkTop([r], m.eng, dev, {});
    ok(m.log.indexOf('drop') > 0, 'p2p off: dropped after the check, as before');
    m = mk({}); await m.eng.setLimits({torrent_up_kbps: 5, torrent_cache_mb: 64});
    eq(m.log, ['get'], 'limits already right: nothing is set');
    await m.eng.setLimits({torrent_up_kbps: 9, torrent_cache_mb: 64});
    eq(m.log[m.log.length - 1], {CacheSize: 64 * 1048576, UploadRateLimit: 9, Other: 7}, 'a changed limit keeps the server\'s other settings');
    r = row();
    await T.checkTop([r], {name: 'webtorrent', noPlay: true, check: () => { throw new Error('asked'); }}, dev, {});
    eq([r.p2p.state, r.p2p.why, T.split([r]).shown.length], ['pending', 'engine_missing', 1], 'WebTorrent row: shown, never checked, never verified');
    const C = require('../../../web/startctl.js'), run = (v10) => { let now = 0; const c = C.make({now: () => now}); c.begin({primary: {idx: 0, kind: 'p2p', picked: true, v10}, candidates: [{idx: 1, kind: 'file', status: 'direct'}]}); const a = []; for (; now <= 15500; now += 250) a.push(...c.step().filter((x) => /promote|stuck/.test(x.a)).map((x) => x.a + (x.why || ''))); return a; };
    eq([run(false), run(true)], [['stuck'], ['promotep2p_no_peers']], 'no piece in 15 s: the next link with the flag, the note without');
  }
  console.log('t_torrent OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
