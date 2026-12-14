'use strict';
// node src/qa/web/t_torbox.js [--write] - V10 TORBOX: web/torbox.js against the local mock TorBox, the choice between two
// accounts, and the vectors shared with the Python twin (--write makes src/qa/v10/torbox/golden.json anew).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const T = require(path.join(ROOT, 'web', 'torbox.js')), LC = require(path.join(ROOT, 'web', 'linkcore.js'));
const GOLD = path.join(ROOT, 'src', 'qa', 'v10', 'torbox', 'golden.json');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a === undefined ? null : a)), b, m); n++; };
const KEY = 'TEST0000-not-a-real-key-0000', H = (x) => ('0'.repeat(40) + x.toString(16)).slice(-40);
const GB = 1e9;
const PACK = [1, 2, 3].map((e) => ({id: e, name: 'Show.S01/Show.S01E0' + e + '.1080p.mkv', size: (e === 2 ? 3 : 1) * GB}));
const FILM = [{id: 0, name: 'Film.2024/sample.mkv', size: 3e7}, {id: 1, name: 'Film.2024/Film.2024.1080p.mkv', size: 4 * GB}];
const E = (e) => ({type: 'tv', season: 1, episode: e}), M = {type: 'movie'};

// ---------------------------------------------------------------- the shared vectors
const url = (f) => 'https://x.invalid/a/' + f, look = {cached: true, files: PACK, have: '', ids: ['7']};
const CASES = [
  [{want: E(3)}, 0, [{ok: look, now: 50}, {ok: {id: 9}, now: 90}, {ok: {url: url('Show.S01E03.1080p.mkv')}, now: 130}]],
  [{want: E(9), look}, 0, []],
  [{want: E(3), look}, 0, [{ok: {id: 7}, now: 9}, {err: 'tb_limit', now: 10}]],
  [{want: M, look: {cached: false}}, 0, []],
  [{want: M, look: {cached: true, files: [], ids: []}}, 0, [{ok: {id: 9}, now: 10}, {ok: {ready: false, state: 'metaDL'}, now: 20}, {tick: 1, now: 170}, {ok: {ready: true, files: FILM}, now: 200}, {ok: {url: 'https://x.invalid/1'}, now: 240}]],
  [{want: E(1), look}, 0, [{ok: {id: 9}, now: 10}, {ok: {url: 'https://x.invalid/noname'}, now: 20}, {ok: {ready: true, files: PACK.map((f) => Object.assign({}, f, {id: f.id + 10}))}, now: 30}, {ok: {url: 'https://x.invalid/noname'}, now: 40}]],
  [{want: E(1), look}, 0, [{ok: {id: 9}, now: 10}, {err: 'tb_gone', now: 20}]],
  [{want: E(2), look: {cached: true, have: '5', files: PACK, kept: true}}, 0, [{err: 'tb_gone', now: 10}, {ok: look, now: 20}, {ok: {id: 9}, now: 30}, {ok: {url: 'http://plain.invalid/x'}, now: 40}]],
  [{want: E(2), look}, 0, [{err: 'tb_dup', now: 10}, {ok: Object.assign({}, look, {have: '8'}), now: 20}, {ok: {url: url('show%20s01e02+1080p.mkv')}, now: 30}]],
  [{want: M, hint: {fileIdx: 0}, look: {cached: true, files: PACK, ids: []}}, 0, [{ok: {id: 9}, now: 10}, {abort: 1, now: 11}]],
  [{want: M, hint: {fileIdx: 1}, look: {cached: true, files: PACK, ids: []}}, 0, [{ok: {}, now: 10}]],
  [{want: M, hint: {fileName: 'a/Show.S01E03.1080p.mkv', fileIdx: 1}, look: {cached: true, have: '5', files: PACK}}, 0, []],
  [{want: M, look: {cached: true, files: [], ids: []}}, 0, [{ok: {id: 9}, now: 10}, {ok: {state: 'stalled'}, now: 4010}]],
  [{want: E(3), look: {cached: true, files: PACK, ids: ['7', '*']}}, 0, [{ok: {id: 9}, now: 9}, {err: 'tb_limit', now: 10}]],
];
const jr = () => {
  const j = {}, out = [];
  for (let i = 1; i <= 8; i++) { T.jAdd(j, String(i), H(i % 3), i * 1000); out.push(T.jMark(j, String(i), i % 2 ? 'in_use' : 'ready', i * 1000)); }
  T.jAdd(j, '9', H(1), 9000);
  out.push(T.jMark(j, '10', 'in_use', 10000), T.jFind(j, H(1), 10000), T.jFind(j, H(5), 10000), T.jDue(j, 31 * 60000), j);
  return out;
};
const gold = {run: CASES.map((c) => ({in: c, out: T.tbRun(c[0], c[1], c[2], LC.matchFile)})), journal: jr(),
  err: [['BAD_TOKEN', 403], ['', 401], ['', 429], ['MONTHLY_LIMIT', 429], ['DOWNLOAD_NOT_CACHED', 404], ['X', 500]].map((c) => ({in: c, out: T.tbError(c[0], c[1])}))};
if (process.argv.includes('--write')) fs.writeFileSync(GOLD, JSON.stringify(gold, null, 1) + '\n');
eq(gold, JSON.parse(fs.readFileSync(GOLD, 'utf8')), 'the shared vectors');
const last = (i) => gold.run[i].out[gold.run[i].out.length - 1];
eq([last(0).file, last(0).mine, last(1).error, gold.run[1].out.length, last(2).del, last(3).error], [3, true, 'pack_no_match', 1, false, 'tb_notcached'], 'the wanted episode; a pack without it adds nothing; an id that was there before is not ours');
eq([last(4).file, gold.run[5].out[4], last(6).do, last(7).error, last(8).via, last(9).error, last(9).del, last(11).file, last(12).error, last(13).del],
  [1, {do: 'done', id: '9', url: 'https://x.invalid/noname', name: 'Show.S01E01.1080p.mkv', size: GB, file: 11, mine: true, via: 'added'}, 'info', 'tb_dead', 'owned', 'aborted', true, 3, 'tb_notcached', false], 'the other ends; a cut account list: nothing is deleted');

(async () => {
  const mock = await require(path.join(ROOT, 'src', 'qa', 'v10', 'torbox', 'mock_tb.js')).start();
  let clock = 1e6;
  const make = (store) => T.create({key: () => KEY, load: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), save: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }, now: () => clock, sleep: async (ms) => { clock += ms; },
    match: LC.matchFile, http: async (m, p, o) => {
      let body; const headers = {Authorization: 'Bearer ' + KEY};
      if (o.json) { body = JSON.stringify(o.json); headers['Content-Type'] = 'application/json'; }
      if (o.form) { body = new FormData(); Object.keys(o.form).forEach((k) => body.append(k, o.form[k])); }
      const r = await fetch(mock.base + p, {method: m, headers, body});
      return {status: r.status, body: await r.json()};
    }});
  const code = (p) => p.then((x) => x.url, (e) => e.code), settle = async () => { for (let i = 0; i < 100 && Object.keys(st.tb_journal || {}).length; i++) await new Promise((r) => setTimeout(r, 20)); };
  let st = {};
  const taken = () => { const l = mock.log.slice().sort(); mock.log.length = 0; return l; };

  let X = make(st);
  mock.set({cached: {[H(1)]: PACK}});
  eq((await X.resolve({hash: H(1)}, {want: E(3)})).name, 'Show.S01E03.1080p.mkv', 'a cold press');
  eq(taken(), ['checkcached', 'createtorrent', 'mylist', 'requestdl'], '4 requests, two of them side by side; no download started');
  await X.resolve({hash: H(1)}, {want: E(3)}); eq(taken(), [], 'the same press again: nothing is asked');
  await X.resolve({hash: H(1)}, {want: E(2)}); eq(taken(), ['requestdl'], 'the next episode of the pack: the link alone');
  const X2 = make(st); await X2.resolve({hash: H(1)}, {want: E(2)}); eq(taken(), ['requestdl'], 'after a restart: the journal knows the torrent and its files');
  eq(await X.sweep(), 0, 'nothing is due'); clock += 241 * 60000;
  eq([await X.sweep(), mock.items, st.tb_journal], [1, [], {}], 'deleted 4 h after its last use');

  mock.set({cached: {[H(1)]: PACK}, own: [{id: 70, hash: H(1), files: PACK}, {id: 71, hash: H(2), files: FILM}]}); st = {}; X = make(st);
  eq((await X.resolve({hash: H(1)}, {want: E(1)})).handle.id, '70', 'the viewer\'s own torrent is used');
  eq([taken(), st.tb_journal || {}], [['checkcached', 'mylist', 'requestdl'], {}], 'and nothing is added or written down');
  await X.forget({hash: H(1)}, E(1)); await X.sweep(1e12); eq(mock.items, ['70', '71'], 'and it is never deleted');
  eq((await X.resolve({hash: H(2)}, {want: M})).name, 'Film.2024.1080p.mkv', 'owned, not in the cache list');

  mock.set({cached: {[H(1)]: PACK}, realIds: true}); st = {}; X = make(st);
  eq([(await X.resolve({hash: H(1)}, {want: E(2)})).url.split('/').slice(-2), st.tb_journal[mock.items[0]].files[0].id], [['12', 'Show.S01E02.1080p.mkv'], 11], 'other file numbers: the torrent\'s own list decides and is kept');
  mock.set({cached: {[H(1)]: PACK}, noName: true, readyAfter: 2}); X = make(st = {});
  eq((await X.resolve({hash: H(1)}, {want: E(2)})).name, 'Show.S01E02.1080p.mkv', 'an address without a name: checked through the list');

  // review: the cache list's file numbers are a guess until the torrent's own list or a full file name confirms them
  const played = (p) => p.then((f) => { const m = /\/dl\/(\d+)\/(\d+)/.exec(f.url); return +m[2]; }, (e) => e.code);
  eq([T.names('https://x.invalid/a/11.mkv', 'a/1.mkv'), T.names('https://x.invalid/a?t=1&n=1.mkv', 'a/1.mkv')], [false, true], 'a name inside another name is not that file');
  const two2 = [{id: 1, name: 'Show/S01/E01.mkv', size: GB}, {id: 2, name: 'Show/S02/E01.mkv', size: GB}], nums = (l, ids) => l.map((f, i) => Object.assign({}, f, {id: ids[i]}));
  mock.set({cached: {[H(1)]: two2}, real: {[H(1)]: nums(two2, [2, 1])}}); X = make(st = {});
  eq(await played(X.resolve({hash: H(1)}, {want: {type: 'tv', season: 2, episode: 1}})), 1, 'the same file name in two seasons: the own list of the torrent decides');
  mock.set({cached: {[H(1)]: PACK}, real: {[H(1)]: nums(PACK, [1, 3, 2])}}); X = make(st = {});
  eq([await played(X.resolve({hash: H(1)}, {want: E(1)})), await played(X.resolve({hash: H(1)}, {want: E(2)}))], [1, 3], 'the second episode of a kept torrent is checked too');
  mock.set({cached: {[H(1)]: PACK}, own: [{id: 70, hash: H(1), files: nums(PACK, [11, 12, 13])}]}); X = make(st = {});
  eq(await played(X.resolve({hash: H(1)}, {want: E(2)})), 12, 'an owned torrent with other file numbers plays');
  const films = [{id: 0, name: 'Film.One.2001.mkv', size: 3 * GB}, {id: 1, name: 'Film.Two.2004.mkv', size: 3 * GB}];
  mock.set({cached: {[H(1)]: FILM, [H(2)]: films}}); X = make(st = {});
  eq([await played(X.resolve({hash: H(1), fileIdx: 0}, {want: M})), await played(X.resolve({hash: H(2), fileIdx: 0}, {want: {type: 'movie', year: 2004}}))], [1, 1], 'a file index of the add-on never beats the film (a sample, another year)');

  mock.set({cached: {[H(1)]: PACK}}); X = make(st = {});
  eq([await code(X.resolve({hash: H(9)}, {want: M})), await code(X.resolve({hash: H(1)}, {want: E(8)})), mock.items], ['tb_notcached', 'pack_no_match', []], 'not cached / not in the pack: nothing was added');
  mock.set({cached: {[H(1)]: PACK}, fail: {requestdl: [429, 'DAILY_BANDWIDTH_LIMIT_EXCEEDED']}}); X = make(st = {});
  eq(await code(X.resolve({hash: H(1)}, {want: E(1)})), 'tb_limit', 'a limit has its own code'); await settle(); eq([mock.items, st.tb_journal], [[], {}], 'what was added is gone');
  mock.set({fail: {checkcached: [429, 'RATE_LIMIT_EXCEEDED']}}); X = make(st = {});
  eq(await code(X.resolve({hash: H(1)}, {want: M})), 'tb_rate', '429'); taken(); eq([await code(X.resolve({hash: H(1)}, {want: M})), taken()], ['tb_rate', []], 'and no request for 30 s');
  mock.set({fail: {checkcached: [403, 'BAD_TOKEN']}}); X = make(st = {}); eq(await code(X.resolve({hash: H(1)}, {want: M})), 'tb_auth', 'a refused key');
  mock.set({cached: {[H(1)]: PACK}, latency: 15}); X = make(st = {});
  const ac = new AbortController(), p = code(X.resolve({hash: H(1)}, {want: E(1), signal: ac.signal})); { const iv = setInterval(() => { if (mock.log.includes('createtorrent')) { clearInterval(iv); ac.abort(); } }, 1); }
  eq(await p, 'closed', 'the viewer left during the add'); await settle(); eq([mock.items, st.tb_journal], [[], {}], 'what was added is gone');
  mock.set({cached: {[H(1)]: PACK}, latency: 5}); X = make(st = {});
  await X.check([H(1), H(2), H(1)]); await X.account(); taken();
  const pr = X.resolve({hash: H(1)}, {want: E(1), pre: true}), ps = X.resolve({hash: H(1)}, {want: E(1)});
  eq([(await pr).url === (await ps).url, taken(), Object.values(st.tb_journal)[0].st, X.cached(H(1)), X.cached(H(2)), X.cached(H(3))], [true, ['createtorrent', 'requestdl'], 'in_use', true, false, null], 'a press joins the run that prepares it: one add');
  mock.close();

  // ---------------------------------------------------------------- two accounts
  const run = async (o) => {
    const log = [];
    const io = {cuts: !!o.cuts, known: o.known || '', rdKnown: !!o.rdKnown, look: async () => { log.push('look'); await new Promise((r) => setTimeout(r, o.lookMs || 0)); if (o.lookBad) throw new Error('x'); return {cached: !!o.tbHas}; },
      rd: async (x) => { log.push('rd' + (x.cut ? ':cut' : '')); if (o.rdErr && !(o.rdWait && !x.cut)) throw Object.assign(new Error('e'), {code: o.rdErr}); return {url: 'r'}; },
      tb: async () => { log.push('tb'); if (o.tbErr) throw Object.assign(new Error('e'), {code: o.tbErr}); return {url: 't'}; }, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), won: (w) => log.push('won:' + w)};
    log.push(await T.both(io).then((r) => r.by, (e) => e.code));
    return log.join(' ');
  };
  eq(await run({tbHas: true}), 'look tb won:tb tb', 'TorBox has it: Real-Debrid is not added to');
  eq(await run({}), 'look rd won:rd rd', 'TorBox has not: Real-Debrid, by its own rules');
  eq(await run({rdKnown: true, tbHas: true}), 'rd:cut won:rd rd', 'known at Real-Debrid: nothing is asked of TorBox');
  eq(await run({rdKnown: true, tbHas: true, rdErr: 'rd_notcached'}), 'rd:cut look tb won:tb tb', 'Real-Debrid lost it: TorBox');
  eq(await run({rdKnown: true, rdErr: 'timeout', rdWait: true}), 'rd:cut look rd rd', 'neither has it: Real-Debrid waits as without TorBox');
  eq(await run({rdKnown: true, rdErr: 'rd_notcached', cuts: true}), 'rd:cut look rd_notcached', 'there is another link: Real-Debrid is not added to twice');
  eq(await run({rdKnown: true, rdErr: 'rd_rate'}), 'rd:cut look rd_rate', 'a rate limit is not asked again');
  eq(await run({known: 'tb', tbHas: true, tbErr: 'tb_limit'}), 'tb rd won:rd rd', 'TorBox had it last and is at its limit');
  eq(await run({tbHas: true, lookMs: 330}), 'look rd:cut won:rd rd', 'a slow TorBox does not hold the press');
  eq(await run({tbHas: true, tbErr: 'closed'}), 'look tb closed', 'the viewer left: no other account is started');
  eq(await run({lookBad: true, rdErr: 'rd_auth'}), 'look rd rd_auth', 'both refuse: Real-Debrid\'s reason');

  // the worker lets the key reach TorBox only; the sync and the backup treat it as a secret; the device's own state stays
  const TW = require(path.join(ROOT, 'web', 'twins.js')), rows = (TW.TWINS || []).filter((r) => /^bn:tb_/.test(r[0])).map((r) => r[2]);
  eq(rows, ['tb_token', 'tb_enabled'], 'synced as the Real-Debrid token');
  // 11.0.3: TorBox as a link source - the search path and its rows (only ready ones)
  eq(T.searchPath({type: 'movie', imdb: 'tt0133093'}), '/torrents/imdb:tt0133093?metadata=false&check_cache=true&check_owned=true&search_user_engines=true', 'searchPath: a film');
  eq(T.searchPath({type: 'tv', imdb: 'tt0944947', season: 2, episode: 3}).slice(-19), '&season=2&episode=3', 'searchPath: an episode');
  eq([T.searchPath({type: 'movie', imdb: ''}), T.searchPath({imdb: 'tt1 OR 1'})], ['', ''], 'searchPath: no / bad IMDb id');
  const sr = T.searchRows({data: {torrents: [{hash: H(1).toUpperCase(), raw_title: 'Film.1999.1080p.mkv', size: 2e9, last_known_seeders: 40, cached: true},
    {hash: H(2), title: 'Film.1999.720p', cached: false}, {hash: H(3), title: 'Owned', owned: true, seeders: -1}, {hash: H(1), cached: true}, {hash: 'zz', cached: true}]}});
  eq(sr.map((r) => [r.hash, r.label, r.status, r.seeds, r.tb]), [[H(1), 'Film.1999.1080p.mkv', 'cached', 40, true], [H(3), 'Owned', 'cached', 0, true]], 'searchRows: ready ones, once, never an uncached one');
  eq([T.searchRows(null), T.searchRows({data: []}), T.searchRows({data: 'x'})], [[], [], []], 'searchRows: nothing');
  console.log('t_torbox: ' + n + ' checks ok');
})().catch((e) => { console.error(e); process.exit(1); });
