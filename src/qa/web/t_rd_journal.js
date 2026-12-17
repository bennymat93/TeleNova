'use strict';
// node src/qa/web/t_rd_journal.js - V10 P2: the journal of the torrents this device added to Real-Debrid (web/rd.js
// makeJournal, flag `journal`), its wiring into rd.resolve (every exit that does not play deletes what it added; the
// one that plays is in_use; the one before is kept as ready; cap), and the sweep of web/rdv.js (4 h + read again
// first) and its rule-4 hook (o.failed). Fake RD, fake clock, no network.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const R = require(path.join(WEB, 'rd.js'));
const SPEC = require(path.join(WEB, 'linkspec.js'));
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };
const MIN = 60000;

// ---------------------------------------------------------------- the spec
eq(SPEC.flags.journal, true, 'flag journal is on (its bench gate passed: 22-pipeline-plan section 6)');
eq([SPEC.journal.addedMin, SPEC.journal.inUseMin, SPEC.journal.readyMin, SPEC.journal.readyCap, SPEC.journal.borrowedMin], [15, 240, 30, 6, 10], 'journal limits in linkspec');
eq(R.J_CFG, {addedMin: 15, inUseMin: 240, readyMin: 30, readyCap: 6, borrowedMin: 10}, 'rd.js defaults = linkspec');

// ---------------------------------------------------------------- makeJournal on a fake account
function account(o) {
  o = o || {};
  const acc = {}, calls = [];
  let clock = 1e12, store = {};
  const J = R.makeJournal({load: () => store, save: (v) => { store = JSON.parse(JSON.stringify(v)); }, now: () => clock,
    del: async (id) => { calls.push('del ' + id); if (o.failDel) throw {status: 503}; if (!acc[id]) throw {status: 404, rdCode: 7}; delete acc[id]; },
    info: async (id) => { calls.push('info ' + id); if (!acc[id]) throw {status: 404, rdCode: 7}; return acc[id]; }});
  return {J, acc, calls, tick: (ms) => { clock += ms; }, store: () => store};
}
(async () => {
  {
    const a = account();
    a.acc['1'] = {hash: 'aa'}; a.J.add('1', 'AA', 'press');
    eq(a.J.get('1').st, 'added', 'add -> added');
    eq(a.J.get('1').hash, 'aa', 'hash kept lower-case');
    await a.J.use('1');
    eq(a.J.get('1').st, 'in_use', 'use -> in_use');
    a.acc['2'] = {hash: 'bb'}; a.J.add('2', 'bb'); await a.J.use('2');
    eq([a.J.get('1').st, a.J.get('2').st], ['ready', 'in_use'], 'a new press: the one before is kept as ready');
    eq(a.J.get('1').until - a.J.get('2').ts <= 30 * MIN, true, 'ready for at most readyMin');
    eq(await a.J.release('2'), true, 'release deletes now');
    eq([a.J.get('2'), a.acc['2']], [null, undefined], 'released: gone from the journal and the account');
    eq(await a.J.release('nope'), false, 'an id that is not ours is never deleted');
    a.J.borrow('9', 'cc');
    eq(await a.J.release('9'), false, 'a borrowed torrent is never deleted');
  }
  {
    // cap: 8 presses -> at most 6 ready + 1 in_use
    const a = account();
    for (let i = 1; i <= 8; i++) { a.acc[String(i)] = {hash: 'h' + i}; a.J.add(String(i), 'h' + i); a.tick(1000); await a.J.use(String(i)); }
    const st = a.J.ids().map((k) => a.J.get(k).st);
    eq([st.filter((s) => s === 'in_use').length, st.filter((s) => s === 'ready').length], [1, 6], 'readyCap: the oldest ready one is deleted');
    eq(!!a.acc['1'], false, 'the oldest is gone from the account');
  }
  {
    // sweep: past its time only; read again first; 404 = forgotten; another torrent under that id = forgotten
    const a = account();
    a.acc['1'] = {hash: 'aa'}; a.J.add('1', 'aa'); await a.J.use('1');
    a.acc['2'] = {hash: 'bb'}; a.J.add('2', 'bb');                 // a press still at work (added, 15 min)
    eq(await a.J.sweep(), 0, 'nothing past its time: nothing deleted');
    eq(a.calls.length, 0, 'and nothing asked');
    eq(await a.J.sweep({ahead: 16 * MIN}), 1, 'added past 15 min: deleted');
    eq([!!a.acc['2'], !!a.acc['1']], [false, true], 'in_use (4 h) stays');
    a.acc['1'] = {hash: 'zz'};                                      // the id now names another torrent
    eq(await a.J.sweep({ahead: 241 * MIN}), 0, 'an id that changed is not deleted');
    eq([!!a.acc['1'], a.J.get('1')], [true, null], '... it is only forgotten');
    a.J.add('3', 'cc');                                             // not in the account any more
    eq(await a.J.sweep({ahead: 16 * MIN}), 0, 'gone already: forgotten');
    eq(a.J.ids(), [], 'journal empty');
    a.J.borrow('4', 'dd'); a.acc['4'] = {hash: 'dd'};
    await a.J.sweep({ahead: 11 * MIN});
    eq([!!a.acc['4'], a.J.get('4')], [true, null], 'borrowed past 10 min: forgotten, never deleted');
  }
  {
    // a delete that fails stays, until 0, so the next sweep tries again
    const a = account({failDel: true});
    a.acc['1'] = {hash: 'aa'}; a.J.add('1', 'aa');
    eq(await a.J.release('1'), false, 'delete failed');
    eq(a.J.get('1').until, 0, 'kept with until 0');
  }

  // ---------------------------------------------------------------- the wiring in rd.resolve (vm, fake RD over the helper)
  async function rdApp(o) {
    o = o || {};
    const acc = {}, store = {rd_token: 'A'.repeat(40)};
    if (o.flag != null) store.link_v10_journal = o.flag;
    let next = 100;
    const res = (status, body) => ({status, ok: status < 400, json: async () => body});
    const fetch = async (url, opts) => {
      const p = String(url).replace(/^https:\/\/api\.real-debrid\.com\/rest\/1\.0/, '');
      const m = opts && opts.method;
      if (p === '/torrents/addMagnet') { const id = String(next++); acc[id] = {status: 'waiting_files_selection', files: [{id: 1, path: '/Film.2024.mkv', bytes: 2e9}]}; return res(201, {id}); }
      let k = p.match(/^\/torrents\/info\/(\d+)/);
      if (k) { const t = acc[k[1]]; if (!t) return res(404, {error: 'unknown_ressource', error_code: 7}); if (o.dead) t.status = 'magnet_error'; return res(200, Object.assign({id: k[1], hash: 'x'}, t, t.status === 'downloaded' ? {links: ['https://rd/l/' + k[1]]} : {})); }
      k = p.match(/^\/torrents\/selectFiles\/(\d+)/);
      if (k) { acc[k[1]].status = 'downloaded'; return res(204, {}); }
      k = p.match(/^\/torrents\/delete\/(\d+)/);
      if (k && m === 'DELETE') { if (!acc[k[1]]) return res(404, {error: 'unknown_ressource', error_code: 7}); delete acc[k[1]]; return res(204, {}); }
      if (p === '/unrestrict/link') return res(200, {download: 'https://dl/' + next, filename: 'Film.2024.mkv', filesize: 2e9});
      return res(404, {});
    };
    const providers = {};
    const box = {console, URLSearchParams, setTimeout, clearTimeout, Promise, Date, Object, JSON};
    box.self = box;
    box.TNHelper = {fetch, has: () => false};
    box.TN = {i18n: {add() {}}, t: (k) => k, esc: String, get: (k, d) => (k in store ? store[k] : d), put: (k, v) => { store[k] = v; }, drop: (k) => { delete store[k]; },
      registerProvider: (nm, impl) => { providers[nm] = impl; }, loadScript: async () => null};
    vm.createContext(box);
    for (const f of ['linkspec.js', 'linkcore.js', 'rd.js']) vm.runInContext(fs.readFileSync(path.join(WEB, f), 'utf8'), box, {filename: f});
    return {rd: providers.rd, acc, store};
  }
  const hash = 'c'.repeat(40);
  {
    const a = await rdApp();
    const f = await a.rd.resolve({hash}, {say: () => true});
    eq(f.handle && f.handle.kind, 'rd', 'resolve returns a handle');
    eq(Object.keys(a.acc).length, 1, 'the playing torrent stays in the account');
    eq(a.store.rd_journal[f.handle.id].st, 'in_use', '... and is in_use in the journal');
    const g = await a.rd.resolve({hash}, {say: () => true});
    eq(a.store.rd_journal[f.handle.id].st, 'ready', 'the next press: the first one is ready');
    eq(a.store.rd_journal[g.handle.id].st, 'in_use', '... the new one in_use');
    eq(await a.rd.release(g.handle), true, 'release(handle) deletes');
    eq(Object.keys(a.acc).length, 1, 'one left: the ready one');
  }
  {
    const a = await rdApp({dead: true});
    await a.rd.resolve({hash}, {say: () => true}).then(() => ok(false, 'must throw'), (e) => eq(e.code, 'magnet_error', 'a dead torrent fails'));
    await new Promise((r) => setTimeout(r, 20));
    eq([Object.keys(a.acc).length, Object.keys(a.store.rd_journal || {}).length], [0, 0], 'a dead torrent leaves nothing (9.4.9 left it in the account)');
  }
  {
    const a = await rdApp();
    let left = false;
    const p = a.rd.resolve({hash}, {say: () => !left});
    left = true;                                                   // the viewer left before the address came
    await p.then(() => ok(false, 'must throw'), (e) => eq(e.code, 'closed', 'left -> closed'));
    await new Promise((r) => setTimeout(r, 20));
    eq(Object.keys(a.acc).length, 0, 'the viewer left: nothing stays in the account');
  }
  {
    const ac = new AbortController();
    const a = await rdApp();
    const p = a.rd.resolve({hash}, {say: () => true, signal: ac.signal});
    ac.abort();
    await p.then(() => ok(false, 'must throw'), () => ok(true, 'aborted -> throws'));
    await new Promise((r) => setTimeout(r, 20));
    eq(Object.keys(a.acc).length, 0, 'aborted: nothing stays in the account');
  }
  {
    const a = await rdApp({flag: false});
    const f = await a.rd.resolve({hash}, {say: () => true});
    eq([f.handle, a.store.rd_journal], [null, undefined], 'flag off: no journal (9.4.9)');
    eq(await a.rd.sweep(), 0, 'flag off: the sweep does nothing');
  }

  {   // review: one lost status answer does not end a wait; a verdict or an abort does
    const o = {tries: 5, ms: 1, sleep: async () => null};
    let k = 0;
    eq(await R.patient(async () => { if (k++ < 4) throw k % 2 ? new Error('timeout') : {status: 503}; return 'ok'; }, o), 'ok', '4 lost answers in a row are asked again');
    for (const [e, calls, lost] of [[{status: 404, rdCode: 7}, 1, undefined], [{name: 'AbortError'}, 1, undefined], [{code: 'network'}, 5, true]]) {
      k = 0;
      await R.patient(async () => { k++; throw e; }, o).then(() => ok(false, 'must throw'), (x) => eq([k, x.lostAnswer], [calls, lost], 'patient: ' + JSON.stringify(e)));
    }
    // 11.13.0: the check sat in .catch() only, so a patient() that resolved instead of throwing passed unchecked
    k = 0; await R.patient(async () => { k++; throw {code: 'network'}; }, Object.assign({}, o, {tries: 1})).then(() => ok(false, 'tries 1: must throw'), (e) => eq([k, e.lostAnswer], [1, undefined], 'another link is there: no second question, the torrent is released'));
    ok(/patient\(\(\) => rdFetch\('\/torrents\/info\/' \+ id/.test(fs.readFileSync(path.join(WEB, 'rd.js'), 'utf8')) && /patient\(\(\) => rdFetch\('\/torrents\/info\/' \+ tid\(a\)/.test(fs.readFileSync(path.join(WEB, 'rd.js'), 'utf8')), 'both resolvers wait patiently');
    // an add without an answer: remembered by its hash; the sweep deletes only an entry nobody chose a file of
    const H = 'e'.repeat(40);
    let clock = 1e12, store = {}, dels = [];
    const J = R.makeJournal({load: () => store, save: (v) => { store = JSON.parse(JSON.stringify(v)); }, now: () => clock, del: async (id) => { dels.push(id); },
      list: async () => [{id: 'A', hash: H, status: 'downloaded'}, {id: 'B', hash: H, status: 'waiting_files_selection'}, {id: 'C', hash: 'd'.repeat(40), status: 'waiting_files_selection'}]});
    await J.adding(H, async () => { throw new Error('timeout'); }).catch(() => null);
    eq([Object.keys(store), J.ids()], [['p:' + H], []], 'a lost add leaves its hash');
    eq([await J.sweep(), dels], [0, []], 'not before a minute');
    clock += 61000;
    eq([await J.sweep(), dels, Object.keys(store)], [1, ['B'], []], 'the sweep deletes the lost torrent only');
    await J.adding(H, async () => { throw {status: 403, rdCode: 35}; }).catch(() => null);
    eq(Object.keys(store), [], 'an answered refusal leaves nothing');
  }

  // ---------------------------------------------------------------- web/rdv.js: the sweep under the flag, and o.failed
  const V = require(path.join(WEB, 'rdv.js'));
  ok(V.NEVER_KEYS.indexOf('rd_journal') >= 0, 'rd_journal is never synced (rdv NEVER_KEYS)');
  ok(/\/\^rd_journal\$\//.test(fs.readFileSync(path.join(WEB, 'transfer.js'), 'utf8')), 'rd_journal is never synced (transfer.js NEVER_RX)');
  async function rdvSweep(jc, ahead, infoHash) {
    let clock = 1e12;
    const st = {rdv_added: {'5': {ih: 'a'.repeat(40), t: clock}}}, calls = [];
    const eng = V.create({api: async (p, o2) => { calls.push((o2 && o2.method || 'GET') + ' ' + p); if (/info/.test(p)) { if (infoHash === null) throw {rdCode: 7, status: 404}; return {hash: infoHash}; } return {}; },
      now: () => clock, sleep: async () => null, load: (k, d) => (k in st ? st[k] : d), save: (k, v) => { st[k] = v; }, journal: () => jc});
    const nDel = await eng.sweep({ahead});
    await Promise.resolve();
    return {nDel, calls};
  }
  const JC = {inUseMin: 240};
  eq((await rdvSweep(JC, 239 * MIN, 'a'.repeat(40))).calls, [], 'rdv sweep (flag on): nothing before 4 h');
  eq((await rdvSweep(JC, 241 * MIN, 'a'.repeat(40))).calls, ['GET /torrents/info/5', 'DELETE /torrents/delete/5'], 'after 4 h: read again, then deleted');
  eq((await rdvSweep(JC, 241 * MIN, 'b'.repeat(40))).calls, ['GET /torrents/info/5'], 'another torrent under that id: not deleted');
  eq((await rdvSweep(JC, 241 * MIN, null)).calls, ['GET /torrents/info/5'], 'gone already: not deleted again');
  eq((await rdvSweep(null, 241 * MIN, 'a'.repeat(40))).calls, [], 'flag off: 24 h as in 9.4.9');
  eq((await rdvSweep(null, 24 * 60 * MIN + MIN, 'a'.repeat(40))).calls, ['DELETE /torrents/delete/5'], 'flag off after 24 h: deleted without a read');
  const src = fs.readFileSync(path.join(WEB, 'rdv.js'), 'utf8');
  ok(/o\.failed && e && e\.v === 'ok' && e\.url === o\.failed/.test(src), 'rdv: a named dead address is not served again (rule 4 hook)');

  console.log('t_rd_journal: ' + n + ' checks OK');
})().catch((e) => { console.error('FAIL', e && e.message || e); process.exit(1); });
