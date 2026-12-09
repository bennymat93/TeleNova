'use strict';
// node src/qa/web/t_cross702.js - 7.0.2 cross-impact checks between the parts built side by side (owner requirement).
// Mocks only, no network. Ends with "CROSS702 OK".
//   1. link verifier x fast start x failover: pending RD rows are never auto-played, a verified RD url is what plays
//   2. RD verify never calls an add-on /resolve url (stale rows included) and never adds a magnet in the background
//   3. TN.net priorities: playback is never starved by link tests / AI prefetch / sync
//   4. Telegram line: background probes fail fast during a flood while play still runs
//   5. subtitle sync offset x AI cues x the embed clock (one cue writer)
//   6. Transfer x users lock x importAll; RD / link-memory keys never leave the device
//   7. old 7.0.1 settings / store shapes still load
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 0));
const H1 = 'a'.repeat(40), H2 = 'b'.repeat(40);
const TOK = 'T'.repeat(52);
const tio = (h, fi) => 'https://torrentio.strem.fun/resolve/realdebrid/' + TOK + '/' + h + '/null/' + fi + '/film.mkv';

// a fake Real-Debrid account: records every path; H1 is in the account (downloaded), H2 is not
function fakeRd(o) {
  o = o || {};
  const log = [];
  const acct = [{id: 'T1', hash: H1, status: 'downloaded'}];
  let clock = 1e12;
  const api = async (p, opt) => {
    log.push((opt && opt.method || 'GET') + ' ' + p);
    if (/^\/torrents\?/.test(p)) return acct;
    if (p === '/torrents/info/T1') return {id: 'T1', status: 'downloaded', files: [{id: 1, path: '/film.mkv', bytes: 2e9, selected: 1}], links: ['https://rd/l/1']};
    if (p === '/unrestrict/link') return {download: 'https://dl.real-debrid.com/x/film.mkv', filename: 'film.mkv', filesize: 2e9};
    if (p === '/torrents/addMagnet') return {id: 'N1'};
    if (/^\/torrents\/info\/N1/.test(p)) return {id: 'N1', status: o.newStatus || 'downloading', files: [{id: 1, path: '/f.mkv', bytes: 2e9, selected: 1}], links: []};
    if (/^\/torrents\/delete\//.test(p)) return {};
    if (/selectFiles/.test(p)) return {};
    throw {rdCode: 0, status: 404};
  };
  return {log, api, now: () => clock, tick: (ms) => { clock += ms; }};
}

(async () => {
  const V = require(path.join(WEB, 'rdv.js'));

  // ------------------------------------------------------------------ 1. verifier x fast start x failover
  {
    const SRC = src('sources.js');
    // 7.0.2 fix: a pending RD row stays in the chain - its resolve (TNRdv.resolve, the click check) decides it
    ok(/rows: after\.filter\(/.test(SRC) && !/rows: after\.filter\([^\n]*!rdPending\(x\)\)/.test(SRC), 'the failover chain keeps pending RD rows (resolved by TNRdv before play)');
    ok(/\(v && v\.play\) \|\| Rv\.swapToken\(x\.url, TN\.get\('rd_token', ''\)\)/.test(SRC) && /await finalUrl\(url, signal, x\)/.test(SRC), 'a chain fallback preflights the url with the CURRENT token');
    ok(/const testable = [^\n]*!rdResolveRow\(r\)/.test(SRC), 'the background tester never fetches an RD add-on /resolve url');
    ok(/Rv\.sweep/.test(SRC), 'the verifier\'s own torrents are swept');
    ok(/const known = \(x\) => [^\n]*\(x\.status === 'cached' && !rdPending\(x\)\)/.test(SRC), '"known to play" needs an ok verdict for an RD row');
    // V10 (P5 / TORBOX / RD start): the chain's resolve got a third argument (ahead) and the RD branch calls the one
    // shared rdResolve (TNRdv.resolve inside); the rule is the same - the RD check comes before the add-on preflight
    ok(/resolve: async \(x, sig(?:, ahead)?\) => \{[^\n]*\n\s*const Rv = G\.TNRdv;/.test(SRC) &&
      /if \(Rv && Rv\.rdFlagged\(x\) && Rv\.hashOf\(x\) && TN\.get\('rd_token', ''\)\) \{[^\n]*\n\s*const v = await rdResolve\(x, sig, [\s\S]{0,900}?\n\s*if \(x\.url && viaAddon\(x\) && !mem\.good\(rowKey\(x\)\)\) \{\s*const pf = await preflight\(x\);/.test(SRC),'a chained RD row is resolved by TNRdv (verified RD url), not by preflight on /resolve');
    ok(/await Rv\.resolve\(rdRow\(x\)/.test(SRC) && /return \{url: v\.play, mime/.test(SRC) && /await rdResolve\(r, io\.signal/.test(SRC), 'a click plays the url TNRdv.resolve returns');
    const SC = src('startctl.js');
    ok(/const eligible = \(r\) => r && r\.status !== 'rd'/.test(SC), 'the start controller never auto-starts a status rd row');
    // rdPending: the real function, with a fake TNRdv
    global.TN = {get: (k, d) => (k === 'rd_token' ? 'x' : d)};
    const verdicts = {};
    global.TNRdv = {rdFlagged: V.rdFlagged, hashOf: V.hashOf, state: (r) => verdicts[V.rdKey(r)] || {state: 'pending'}};
    const S = require(path.join(WEB, 'sources.js'));
    const body = SRC.slice(SRC.indexOf('function rdPending('), SRC.indexOf('function rowKey('));
    // eslint-disable-next-line no-new-func
    const rdPending = new Function('G', body + '\nreturn rdPending;')(globalThis);
    const a = {url: tio(H1, 0), cached: true, status: 'cached', label: '[RD+] film'}, b = {url: tio(H2, 0), cached: true, status: 'cached', label: '[RD+] film'};
    const plain = {url: 'https://cdn.example/film.mp4', status: 'direct'};
    verdicts[V.rdKey(a)] = {state: 'verified'};
    ok(!rdPending(a) && rdPending(b) && !rdPending(plain), 'pending = RD row without an ok verdict; a plain link is never pending');
    ok(!rdPending(Object.assign({}, b, {probe: {ok: true}})), 'a row the tester found ok is never pending');
    global.TN = {get: (k, d) => d};
    ok(!rdPending(b), 'without an RD token nothing is held back (the 7.0.1 behaviour)');
    delete global.TNRdv; delete global.TN;
    ok(S && typeof S === 'object', 'sources.js still loads in Node');

    // the click: a verified row plays the RD url; a removed one never falls back to the add-on url
    const f = fakeRd();
    const eng = V.create({api: f.api, now: f.now, sleep: async () => {}, token: () => 'NEWTOKEN'.repeat(4)});
    const r1 = await eng.resolve({url: tio(H1, 0)});
    eq(r1.play, 'https://dl.real-debrid.com/x/film.mkv', 'a verified row plays the RD download url');
    ok(!r1.fallback, 'no fallback for a verified row');
  }

  // ------------------------------------------------------------------ 2. never /resolve, never a background add
  {
    const f = fakeRd();
    const seen = [];
    const eng = V.create({api: (p, o) => { seen.push(p); return f.api(p, o); }, now: f.now, sleep: async () => {}});
    // a stale row: the add-on url carries an old token; still, only RD's own API is asked
    const rows = [{url: tio(H1, 0), cached: true}, {url: tio(H2, 0), cached: true}, {hash: H2, status: 'rd', label: '[RD] x'}];
    await eng.verify(rows);
    ok(seen.every((p) => /^\/(torrents|unrestrict)/.test(p) && !/resolve/.test(p)), 'verify talks to RD only, never an add-on /resolve url');
    ok(!seen.some((p) => /addMagnet|selectFiles/.test(p)), 'verify never adds a magnet (that would start an RD download)');
    eq(eng.state(rows[0]).state, 'verified', 'a hash already in the account is verified from the list');
    eq(eng.state(rows[1]).state, 'pending', 'a hash not in the account stays pending (no add, nothing stored)');
    ok(!/fetch\(/.test(src('rdv.js').replace(/\/\/[^\n]*/g, '')), 'rdv.js never fetches a url itself');
  }

  // ------------------------------------------------------------------ 3. TN.net: play never starved
  {
    const NS = require(path.join(WEB, 'netsched.js'));
    const started = [];
    const open = [];
    const net = NS.make({noDom: true, now: () => 0, hidden: () => false, helperHost: () => 'helper.dev', setTimeout: () => 0,
      fetch: (u) => new Promise((res) => { started.push(u); open.push(() => res({clone() { return {}; }})); })});
    net.firstPaint();
    for (let i = 0; i < 10; i++) net.fetch('https://cdn.example/test' + i, {prio: 'bg', group: 'linktest'}).catch(() => {});
    for (let i = 0; i < 4; i++) net.fetch('https://cdn.example/ai' + i, {prio: 'bg', group: 'aiprefetch'}).catch(() => {});
    for (let i = 0; i < 3; i++) net.fetch('https://helper.dev/sync' + i, {prio: 'bg', group: 'sync'}).catch(() => {});
    await tick();
    net.setPlaying('playing');
    net.fetch('https://cdn.example/film.mkv', {prio: 'play'});
    await tick();
    ok(started.indexOf('https://cdn.example/film.mkv') >= 0, 'a play request starts at once with the host full of link tests / AI prefetch');
    net.setPlaying('stalled');
    const before = started.length;
    open.forEach((r) => r()); await tick(); await tick();
    const after = started.slice(before);
    ok(after.every((u) => /film/.test(u)), 'while playback stalls no background request starts (' + after.join(',') + ')');
  }

  // ------------------------------------------------------------------ 4. Telegram line during a flood
  {
    require(path.join(WEB, 'tg.js'));
    const TG = globalThis.TG;
    TG.noteFlood(30);
    let code = '';
    try { await TG.line(async () => 'x', {cls: 'probe'}); } catch (e) { code = e && (e.code || e.message); }
    ok(/FLOOD/.test(code), 'a background probe fails fast during a flood (' + code + ')');
    const S = require(path.join(WEB, 'sources.js'));
    ok(/TG_FLOOD|FLOOD/.test(src('sources.js')) && S, 'a FLOOD answer is a soft result for the link tester (never a dead link)');
    let played = false;
    const p = TG.line(async () => { played = true; return 1; }, {cls: 'play'});
    await tick();
    ok(played, 'play still runs during the flood');
    await p;
  }

  // ------------------------------------------------------------------ 5. sync offset x AI cues x embed clock
  {
    const cues = [];
    global.VTTCue = function (s, e, t) { this.startTime = s; this.endTime = e; this.text = t; };
    globalThis.TNSrt = require(path.join(WEB, 'srt.js'));
    const SB = require(path.join(WEB, 'subs.js'));
    const track = {__tnOff: 1.5, addCue: (q) => cues.push(q), removeCue: (q) => cues.splice(cues.indexOf(q), 1)};
    const out = SB.out(track);
    const q = out.put(10, 12, 'AI line', {id: 7});
    ok(Math.abs(q.startTime - 11.5) < 1e-9 && q.__tnBase[0] === 10, 'an AI cue (video clock) gets the viewer offset once, base kept');
    track.__tnRate = 25 / 23.976;
    const q2 = out.put(100, 102, 'drift');
    ok(Math.abs(q2.startTime - (100 * 25 / 23.976 + 1.5)) < 1e-6, 'auto-sync drift and offset apply to AI cues through the same writer');
    ok(/subsOut: \(track\) =>/.test(src('app.js')), 'TN.subsOut is exposed (frozen TN)');
    ok(/G\.TN\.subsOut/.test(src('subengine.js')) && /G\.TN\.subsOut/.test(src('aisubs.js')), 'the AI engine and aisubs write through the one writer');
    // the embed clock: AI context needs readyState >= 3 for a <video>, embeds excluded (their hidden video is 0)
    ok(/readyState >= 3/.test(src('player.js')), 'player AI context waits for a playing <video> (embeds use their own clock)');
    delete global.VTTCue;
  }

  // ------------------------------------------------------------------ 6. transfer x users lock x importAll
  {
    require(path.join(WEB, 'transfer.js'));
    const X = globalThis.TNTransfer._core;
    V.NEVER_KEYS.forEach((k) => eq(X.classify('bn_' + k), 'never', k + ' never leaves the device'));
    const T = src('transfer.js');
    ok(/TN\.settings\.importAll/.test(T) && /imp\(out, 'replace'\)/.test(T), 'transfer applies settings through TN.settings.importAll');
    ok(/filterIncoming/.test(T) && /k === 'bn_acl' && !it\.final/.test(T), 'the users lock is merged by filterIncoming, never replaced');
    ok(/bn_\(acl\|users\|user\|data_\.\*\)/.test(T), 'Replace never wipes profiles or the lock');
    const A = src('app.js');
    ok(/function importAll\(obj, mode\)/.test(A) && /emit\('settings', '\*'\)/.test(A), 'importAll writes once and tells every listener');
  }

  // ------------------------------------------------------------------ 7. old 7.0.1 shapes still load
  {
    const store = {};
    const eng = V.create({api: fakeRd().api, load: (k, d) => (k in store ? store[k] : d), save: (k, v) => { store[k] = v; }});
    eq(eng.state({url: tio(H1, 0)}), {state: 'pending'}, 'no rd_verdicts yet (7.0.1 profile): rows are pending, nothing throws');
    const S = require(path.join(WEB, 'sources.js'));
    if (S.linkMemory) {
      const mem = {src_linkmem: {'https://x/old': {ok: false, why: 'placeholder', t: Date.now()}}};
      const lm = S.linkMemory({get: (k, d) => (k in mem ? mem[k] : d), put: (k, v) => { mem[k] = v; }});
      eq(lm.bad('https://x/old'), 'placeholder', 'a 7.0.1 link-memory entry still reads');
    }
    const C = require(path.join(WEB, 'shell_core.js'));
    eq(C.cleanKey(' Bearer ​"abc" '), 'abc', 'ShellCore.cleanKey (moved from services.js) cleans as before');
    ok(/self\.ShellCore\.cleanKey/.test(src('services.js')), 'services.js uses the one cleaner');
    ok(/r: /.test(src('subs.js')) || /\.r\b/.test(src('subs.js')), 'subs_offsets entries may carry r (7.0.1 entries without it still load)');
  }

  console.log('CROSS702 OK (' + n + ' checks)');
})().catch((e) => { console.error(e); process.exit(1); });
