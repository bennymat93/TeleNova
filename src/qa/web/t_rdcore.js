'use strict';
// node src/qa/web/t_rdcore.js - V10 P3: the wiring of the Real-Debrid state machine (linkcore.rdDrive, flag `rdcore`)
// into web/rd.js (resolve, request budget, pause after a 429) and web/rdv.js (chainCore). The machine itself is in the
// shared vectors (t_linkcore). Fake RD, no network.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };
eq(require(path.join(WEB, 'linkspec.js')).flags.rdcore, false, 'flag rdcore ships off (the owner turns it on at release)');
const LC = require(path.join(WEB, 'linkcore.js')), V = require(path.join(WEB, 'rdv.js'));

const PACK = [1, 2, 3, 4].map((i) => ({id: i, path: '/Show.S01E0' + i + '.1080p.mkv', bytes: 1.2e9 + i}));
function account(o) {
  const a = {t: {}, log: [], next: 100, mode: o.mode || 'cached', limit: !!o.limit};
  // -> [http status, body]
  a.ask = (m, p, body) => {
    a.log.push(m + ' ' + p.replace(/\/\d+$/, ''));
    if (a.limit) return [429, {error: 'too_many_requests', error_code: 34}];
    if (p.indexOf('/torrents?') === 0) return [200, Object.keys(a.t).map((id) => ({id, hash: a.t[id].hash, status: a.t[id].status}))];
    if (p === '/torrents/addMagnet') {
      const id = String(a.next++);
      a.t[id] = {hash: /btih(?:%3A|:)([a-f0-9]{40})/i.exec(body)[1], status: 'waiting_files_selection', files: (o.files || [{id: 1, path: '/Film.2024.mkv', bytes: 2e9}]).map((f) => Object.assign({selected: 0}, f)), links: []};
      return [201, {id}];
    }
    if (p === '/unrestrict/link') return [200, {download: 'https://dl.example/' + decodeURIComponent(body).split('/').pop(), filename: 'f.mkv', filesize: 2e9}];
    const id = p.split('/').pop(), t = a.t[id];
    if (!t) return [404, {error: 'unknown_ressource', error_code: 7}];
    if (m === 'DELETE') { delete a.t[id]; return [204, {}]; }
    if (p.indexOf('/torrents/selectFiles/') === 0) {
      const f = +body.split('=')[1];
      t.files.forEach((x) => { x.selected = x.id === f ? 1 : 0; });
      t.status = a.mode === 'cached' ? 'downloaded' : 'queued';
      t.links = a.mode === 'cached' ? ['https://rd/l/' + id + '_' + f] : [];
      return [204, {}];
    }
    return [200, {id, hash: t.hash, status: t.status, files: t.files, links: t.links, progress: 0}];
  };
  return a;
}
function app(o) {
  o = o || {};
  const a = account(o), store = {rd_token: 'A'.repeat(40), link_v10_rdcore: o.flag !== false}, providers = {};
  const box = {console, URLSearchParams, setTimeout, clearTimeout, Promise, Date, Object, JSON};
  box.self = box;
  box.TNHelper = {has: () => false, fetch: async (url, x) => {
    const [status, b] = a.ask((x && x.method) || 'GET', String(url).replace(/^.*\/rest\/1\.0/, ''), String((x && x.body) || ''));
    return {status, ok: status < 400, json: async () => JSON.parse(JSON.stringify(b))};
  }};
  box.TN = {i18n: {add() {}}, t: (k) => k, esc: String, get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; }, drop: (k) => { delete store[k]; },
    registerProvider: (nm, impl) => { providers[nm] = impl; }, loadScript: async () => null};
  vm.createContext(box);
  for (const f of ['linkspec.js', 'linkcore.js', 'rd.js']) vm.runInContext(fs.readFileSync(path.join(WEB, f), 'utf8'), box, {filename: f});
  return {rd: providers.rd, a, store};
}
const hash = 'c'.repeat(40), say = () => true;
const codeOf = (p) => p.then(() => 'played', (e) => e.code);
const settle = () => new Promise((r) => setTimeout(r, 30));
(async () => {
  {
    const x = app();
    const f = await x.rd.resolve({hash}, {say});
    eq(x.a.log.length, 5, 'cold press, RD answers at once: add, info, select, info, unrestrict');
    x.a.log.length = 0;
    const g = await x.rd.resolve({hash}, {say});
    eq(x.a.log, ['GET /torrents/info', 'POST /unrestrict/link'], 'the kept torrent is used again');
    eq([g.handle.id, Object.keys(x.a.t).length], [f.handle.id, 1], '... the same one');
    delete x.a.t[f.handle.id];
    ok((await x.rd.resolve({hash}, {say})).url, 'the kept torrent is gone: added anew');
  }
  {
    const x = app({files: PACK}), row = (e) => ({hash, file: 'Show.S01E0' + e + '.1080p.mkv', fileIdx: e - 1});
    ok(/_3$/.test((await x.rd.resolve(row(3), {say})).url), 'E03 of a pack');
    ok(/_4$/.test((await x.rd.resolve(row(4), {say})).url), 'then E04 (the kept torrent holds E03 only): never E03 again');
    eq(await codeOf(x.rd.resolve({hash}, {say, want: {type: 'tv', season: 1, episode: 9}})), 'pack_no_match', 'E09 is not in the pack');
  }
  {
    const x = app({mode: 'uncached'}), t0 = Date.now();
    eq(await codeOf(x.rd.resolve({hash}, {say, cut: true})), 'rd_notcached', 'another link exists: not cached is answered');
    ok(Date.now() - t0 < 4500, '... within 4.5 s (RD start: a ready torrent gets 3.5 s after the choice)');
    await settle();
    eq(Object.keys(x.a.t).length, 0, '... and nothing stays in the account');
  }
  {
    const x = app({limit: true});
    eq(await codeOf(x.rd.resolve({hash}, {say})), 'rd_rate', '429 -> rd_rate');
    eq(await codeOf(x.rd.resolve({hash}, {say})), 'rd_rate', 'the next press fails at once');
    eq(x.a.log.length, 1, '... without a request');
    await codeOf(x.rd.api('/torrents/delete/7', {method: 'DELETE'}));
    eq(x.a.log.length, 2, 'a delete goes out during the pause');
    const left = x.rd.budget().pausedUntil - Date.now();
    ok(left > 25000 && left <= 30000, 'the 429 of that delete does not lengthen the pause');
  }
  {
    const x = app();
    for (let i = 0; i < 50; i++) await x.rd.api('/torrents?limit=1', {prio: 'pre'});
    eq(await codeOf(x.rd.api('/torrents?limit=1', {prio: 'pre'})), 'rd_rate', 'a pre-check stops at half the budget');
    for (let i = 0; i < 50; i++) await x.rd.api('/torrents?limit=1', {});
    eq([await codeOf(x.rd.api('/torrents?limit=1', {})), x.a.log.length], ['rd_rate', 100], 'a press stops at 100 a minute; refused requests are not sent');
  }
  {
    const x = app({flag: false});
    await x.rd.resolve({hash}, {say}); await x.rd.resolve({hash}, {say});
    eq([x.rd.coreOn(), Object.keys(x.a.t).length], [false, 2], 'flag off: the old resolver (each press adds)');
  }
  // ---------------------------------------------------------------- rdv.js chainCore
  function eng(o) {
    const a = account(o), store = {};
    let clock = 1e6;
    const e = V.create({core: () => LC, link: () => LC, now: () => clock, sleep: async (ms) => { clock += ms; }, load: (k, d) => store[k] || d, save: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
      refresh: async () => null, token: () => 'A'.repeat(40),
      api: async (p, x) => { clock += 60; const [s, b] = a.ask((x && x.method) || 'GET', p, (x && x.body) || ''); if (s >= 400) throw {rdCode: b.error_code, status: s}; return JSON.parse(JSON.stringify(b)); }});
    return {e, a, clock: () => clock, tick: (ms) => { clock += ms; }};
  }
  const row = {hash, status: 'rd'};
  {
    const x = eng({});
    eq((await x.e.check(row, {noAdd: true})).v, 'unknown', 'a background check adds nothing');
    eq(Object.keys(x.a.t).length, 0, '... the account is empty');
    eq((await x.e.check(row, {wantUrl: true})).v, 'ok', 'a click: ok');
    eq(Object.keys(x.a.t).length, 1, '... kept');
  }
  {
    const x = eng({files: PACK});
    const r = await x.e.check(row, {wantUrl: true, want: {type: 'tv', season: 1, episode: 2}});
    ok(r.v === 'ok' && /_2$/.test(r.url), 'a pack: the wanted episode alone is chosen');
  }
  {
    const x = eng({mode: 'uncached'}), t0 = x.clock();
    eq((await x.e.check(row, {wantUrl: true})).v, 'notcached', 'not cached');
    ok(x.clock() - t0 <= 4300, 'within 4300 ms (60 ms a request; RD start: 3.5 s after the choice)');
    eq(Object.keys(x.a.t).length, 0, 'deleted');
  }
  {
    const x = eng({limit: true});
    eq((await x.e.check(row, {wantUrl: true})).v, 'rate', '429: rate');
    await x.e.check(row, {wantUrl: true});
    eq(x.a.log.length, 1, 'no second request during the pause');
  }
  // ---------------------------------------------------------------- V10 P5: rdv.js prepare / ready (flag `preresolve`)
  const FL = require(path.join(WEB, 'linkspec.js')).flags;
  eq([FL.preresolve, FL.playerfirst], [false, false], 'flags preresolve and playerfirst ship off');
  const H2 = (i) => i.toString(16).padStart(40, '0'), url = (i) => ({url: 'https://addon.example/resolve/realdebrid/K/' + H2(i) + '/0/Film.mkv', status: 'cached', label: '[RD+] Film'});
  const M = 60000;
  {
    const x = eng({}), r = url(1);
    eq(x.e.ready(r), null, 'no verdict: not ready');
    ok((await x.e.prepare(r, {})).url, 'a row the add-on calls cached is resolved ahead');
    const n0 = x.a.log.length;
    const p = await x.e.resolve(r, {});
    eq([!!p.play, x.a.log.length - n0], [true, 0], 'the press: no request');
    x.tick(31 * M);
    await x.e.sweep();
    eq(Object.keys(x.a.t).length, 1, 'a pressed one is not swept as "ready"');
  }
  {
    const x = eng({});
    for (let i = 1; i <= 8; i++) await x.e.prepare(url(i), {});
    eq([Object.keys(x.a.t).length, x.e.ready(url(1)), !!x.e.ready(url(8))], [6, null, true], 'at most 6 are kept; a deleted one is not ready any more');
    x.tick(19 * M); ok(x.e.ready(url(8)), 'ready after 19 minutes');
    x.tick(2 * M); eq(x.e.ready(url(8)), null, '... not after 21 (the age of the address)');
    x.tick(10 * M); await x.e.sweep();
    eq(Object.keys(x.a.t).length, 0, 'after 30 minutes the account is clean');
  }
  {
    const x = eng({});
    eq([await x.e.prepare({hash, status: 'rd', fileIdx: 0}, {}), Object.keys(x.a.t).length, x.a.log.indexOf('POST /torrents/addMagnet')], [null, 0, -1], 'an info-hash row is never added ahead (it could start a download)');
  }
  {
    const x = eng({mode: 'uncached'});
    eq([await x.e.prepare(url(1), {}), Object.keys(x.a.t).length, x.e.state(url(1)).state], [null, 0, 'rejected'], 'called cached, but it is not: nothing stays, the row is marked');
  }
  for (const adopt of [true, false]) {
    const x = eng({}), r = url(1), ac = new AbortController(), p = x.e.prepare(r, {signal: ac.signal});
    ok(x.e.preparing(r), 'preparing');
    await null; await null;
    if (adopt) x.e.adopt(r);
    ac.abort();
    const v = await x.e.resolve(r, {});
    await p;
    eq([!!v.play, !!v.fallback, x.a.log.filter((l) => /addMagnet/.test(l)).length, Object.keys(x.a.t).length], [true, false, 1, 1], 'a press while it is prepared (' + (adopt ? 'adopted' : 'aborted') + '): it plays, one torrent');
  }
  {
    const x = eng({}), ac = new AbortController(), p = x.e.prepare(url(1), {signal: ac.signal});
    while (x.a.log.indexOf('POST /torrents/addMagnet') < 0) await null;
    ac.abort();
    eq([await p, Object.keys(x.a.t).length], [null, 0], 'the sheet closed right after the add: deleted');
  }
  {
    const x = eng({files: PACK}), r = {url: 'https://addon.example/resolve/realdebrid/K/' + hash + '/Show.S01', status: 'cached', label: '[RD+] Show S01'}, w = (e) => ({type: 'tv', season: 1, episode: e});
    ok(/_2$/.test((await x.e.prepare(r, {want: w(2)})).url), 'a pack: E02 is prepared');
    eq([!!x.e.ready(r, w(2)), x.e.ready(r, w(3))], [true, null], '... ready for E02, not for E03');
    await x.e.unready(r);
    eq([x.e.ready(r, w(2)), Object.keys(x.a.t).length], [null, 0], 'an address that did not answer: not ready, deleted');
  }
  {
    const x = eng({}), r = {hash, status: 'rd', fileIdx: 1};
    x.e.keep(r, null, {url: 'https://dl.example/k', name: 'f.mkv'});
    eq([x.e.ready(r).url, x.e.ready(Object.assign({}, r, {fileIdx: 2}))], ['https://dl.example/k', null], 'an info-hash row pressed before: its address, for the same file only');
    x.tick(11 * M); eq(x.e.ready(r), null, '... for 10 minutes');
  }
  console.log('t_rdcore OK (' + n + ' checks)');
  process.exit(0);
})().catch((e) => { console.error('FAIL t_rdcore:', (e && e.stack) || e); process.exit(1); });
