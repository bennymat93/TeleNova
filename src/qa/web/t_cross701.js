'use strict';
// node src/qa/web/t_cross701.js - 7.1 cross-impact checks: parts shared by several features, so work on one must not
// break another (owner requirement). Mocks only, no network. Ends with "CROSS701 OK".
//   1. fast start (startctl.js) x the AI pre-roll (airesolve.js preroll + player.js switchLink): one video, one AI job,
//      the pre-roll cap kept, the engine moved to the new link
//   2. failover (slow, after an error) x subtitles / AI: the engine restarts on the new link too
//   3. player start changes x live channels, radio, YouTube / Dailymotion embeds
//   4. Transfer & Sync x the users lock, the sync loop, the translation library, the AI key lists
//   5. users acl x sync with an old-version document (an old device cannot remove locks)
//   6. web <-> Kodi: the same setting ids, the same acl merge (Python syncdoc.py = web syncdoc.js)
//   7. continue-watching strip x switching users
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const LIB = path.join(__dirname, '..', '..', 'plugin.video.nova', 'resources', 'lib');
const C = require(path.join(WEB, 'startctl.js'));
const R = require(path.join(WEB, 'airesolve.js'));
const SD = require(path.join(WEB, 'syncdoc.js'));
const Store = require(path.join(WEB, 'store.js'));
global.SyncDoc = SD;
const UI = require(path.join(WEB, 'users_ui.js'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
function storage() {
  const m = new Map();
  return {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k),
    key: (i) => Array.from(m.keys())[i], get length() { return m.size; }, _m: m};
}
const fnBody = (text, name) => { const i = text.indexOf('function ' + name + '('); assert.ok(i >= 0, name); const m = /\r?\n    \}\r?\n/.exec(text.slice(i)); return text.slice(i, i + (m ? m.index : 4000)); };
const PL = src('player.js');

// ------------------------------------------------------------------ 1. fast start x AI pre-roll
{
  // the player modelled as player.js does it: one <video>, play() passes the pre-roll gate, a fast promotion keeps
  // the gate up (keepPre) and restarts the engine (engStop + engStart), the new link's play() is held again
  let now = 0;
  const videos = [], aiJobs = [], plays = [];
  let engOn = false, curVideo = null;
  const pr = R.preroll({maxMs: 15000, now: () => now, onGo: (why) => { plays.push({why, video: curVideo}); ctl.signal('preroll_off', {}); }});
  const ctl = C.make({now: () => now, net: {bw: 8e6, rtt: 80}, plat: 'desktop'});
  const startVideo = (idx) => { if (curVideo != null) videos.find((x) => x.idx === curVideo).open = false; videos.push({idx, open: true}); curVideo = idx; if (pr.active()) pr.request(); else plays.push({why: 'direct', video: idx}); };
  const engStart = (idx) => { aiJobs.push({idx, on: true}); engOn = true; };
  const engStop = () => { aiJobs.forEach((j) => { j.on = false; }); engOn = false; };
  ctl.begin({kind: 'movie', primary: {idx: 0, kind: 'file', status: 'cached'}, candidates: [{idx: 1, kind: 'file', status: 'cached'}, {idx: 2, kind: 'file', status: 'cached'}]});
  pr.begin(); ctl.signal('preroll_on', {}); ctl.signal('eng_on', {});
  startVideo(0); engStart(0);
  ctl.signal('resolved', {idx: 0}); ctl.signal('src_set', {idx: 0, host: 'slow'});
  const promotes = [];
  for (now = 0; now <= 16000; now += 250) {
    pr.tick();
    if (curVideo === 1 && now >= 1500 + (promotes[0] ? promotes[0].t : 0)) { ctl.signal('bytes', {idx: 1, n: 600000}); ctl.signal('held_ready', {idx: 1}); }
    ctl.step().forEach((a) => {
      // 7.1 (fix): a promotion needs a live scout (no blind 3500 move) - the healthy candidate answers its scout
      if (a.a === 'scout') { ctl.signal('scout', {idx: a.idx, verdict: a.idx === 1 ? 'ok' : 'timeout', bytes: a.bytes}); return; }
      if (a.a !== 'promote') return;
      promotes.push({t: now, idx: a.idx, restartAi: a.restartAi});
      const keepPre = pr.active();                 // switchLink(…, {fast: true})
      ok(keepPre, 'a fast promotion during the pre-roll keeps the pre-roll up');
      if (engOn) engStop();
      startVideo(a.idx);
      ctl.signal('resolved', {idx: a.idx}); ctl.signal('src_set', {idx: a.idx, host: 'h' + a.idx});
      engStart(a.idx);
    });
    if (pr.stats().released) break;
  }
  ok(promotes.length === 1 && promotes[0].idx === 1, 'one promotion away from the dead link: ' + JSON.stringify(promotes));
  ok(promotes[0].t <= 3500, 'promoted before the last switch point (3.5 s)');
  eq(videos.filter((x) => x.open).length, 1, 'exactly one video element source open');
  eq(aiJobs.filter((j) => j.on).length, 1, 'exactly one AI job running');
  eq(aiJobs.filter((j) => j.on)[0].idx, 1, 'the AI job reads the new link');
  ok(plays.length === 1 && plays[0].video === 1 && plays[0].why === 'cap', 'one real play, of the new link, at the pre-roll cap: ' + JSON.stringify(plays));
  ok(now <= 15000, 'the pre-roll cap (15 s) is respected across the promotion');
  // player.js really does what the model does
  const sw = fnBody(PL, 'switchLink');
  ok(/const keepPre = fast && s\.pre && s\.pre\.active\(\);\s*if \(!keepPre\) preCancel\(\);/.test(sw), 'switchLink keeps the pre-roll only on a fast promotion');
  ok((sw.match(/engStart\(/g) || []).length === 1 && (sw.match(/engStop\(\)/g) || []).length === 1, 'switchLink stops the engine once and starts it once');
  ok(sw.indexOf('engStop()') < sw.indexOf('o.links.next(') && sw.indexOf('engStart(') > sw.indexOf('startLink(o.url'), 'engine stopped before the next link is fetched, started after the new source');
  ok(/dropCompat\(\); dropEmbed\(\);/.test(sw) && /v\.removeAttribute\('src'\); v\.load\(\);/.test(sw), 'the old source is dropped before the new one (one video)');
  ok(/if \(!s\.switching\) \{[^]*?\}|if \((?:!canSwitch\(\)|\(!own && !canSwitch\(\)\)) \|\| s\.switching\) return false;/.test(sw), 'no second switch while one runs (a promotion during a failover is refused)');
  ok(/stSig\('preroll_on'\); stSig\('eng_on'\);/.test(PL) && /stSig\('preroll_off'\)/.test(PL), 'the controller hears the pre-roll (hold time is not counted as start time)');
}

// ------------------------------------------------------------------ 2. slow failover x subtitles / AI
{
  const sw = fnBody(PL, 'switchLink');
  ok(/const engWas = !!s\.engOn[;,]/.test(sw),   // 11.9.0: + rearm (the first pre-roll given back)
     'any move (not only a fast one) restarts a running AI engine on the new link');
  ok(sw.indexOf('subsUnbind()') >= 0 && sw.indexOf('subsUnbind()') < sw.indexOf('o.links.next('), 'subtitles bound to the failed link are unbound before the next link');
  // 24/12: the viewer's own engine at once; one that had started by itself after the new file's own tracks (aiLate)
  ok(/if \(engWas && alive\(\)(?: && !\(rearm && !o\.embed\))?\) \{\s*if \(engSelf\) \{ clearInterval\(s\.aiLateT\); s\.aiLateT = 0; aiLate\(\); \}\s*else \{ try \{ engStart\(s\.swAt \|\| 0\); \}/.test(sw),   // 11.9.0: not over a re-armed first pre-roll
     'the engine resumes at the switch position');
  const f = fnBody(PL, 'fail');
  ok(/preCancel\(\);/.test(f), 'a hard failure ends the pre-roll (the new link plays without a second wait)');
  // controller: a hard error after 3.5 s still promotes (failover is never blocked by the start budget)
  let now = 0;
  const ctl = C.make({now: () => now, net: {bw: 8e6, rtt: 80}, plat: 'desktop'});
  ctl.begin({kind: 'movie', primary: {idx: 0, kind: 'file'}, candidates: [{idx: 1, kind: 'file'}]});
  ctl.signal('resolved', {idx: 0}); ctl.signal('src_set', {idx: 0}); ctl.signal('bytes', {idx: 0, n: 300000}); ctl.signal('metadata', {idx: 0});
  let acts = [];
  for (now = 0; now <= 6000; now += 250) { if (now === 4500) ctl.signal('error', {idx: 0, why: 'dead', hard: true}); acts = acts.concat(ctl.step()); }
  ok(acts.some((a) => a.a === 'promote' && a.idx === 1), 'a hard error after 3.5 s still moves to the next link');
}

// ------------------------------------------------------------------ 3. player changes x live, radio, embeds
{
  const stb = fnBody(PL, 'stBegin');
  ok(/s\.live\)\s*return;/.test(stb), 'no start controller for a live channel (no promotion away from a channel)');
  ok(/live: !!o\.live/.test(PL), 'a live channel is known before its first byte (o.live)');
  const calls = PL.split('stBegin();').length - 1;
  eq(calls, 1, 'stBegin() runs from startLink only');
  const emb = fnBody(PL, 'openEmbed');
  ok(!/stBegin|TNStart/.test(emb), 'YouTube / Dailymotion embeds never get the start controller (no promotion away from the player)');
  ok(!/TNStart|startctl/.test(src('radio.js')), 'radio does not use the start controller');
  ok(!/needs_media_relay|via: ?'media'/.test(src('radio.js')) && !/via: ?'media'/.test(src('yt.js')), 'radio / YouTube do not use the media range path');
  ok(/if \(s\.live && !s\.started\) \{ aiLate\(\); return false; \}/.test(PL), 'live: no pre-roll, the AI engine starts on the fly');
  ok(/\(s\.started \|\| s\.live \|\| s\.embed \|\| !aiWanted\(\)/.test(PL), 'no pre-roll for an embed');
  // the embed helper keeps its own allow-list (no stream extraction): YouTube is the official iframe
  ok(!/googlevideo|get_video_info|timedtext/.test((src('embedplay.js') + src('yt.js') + src('player.js')).split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join(' ')), 'no YouTube stream / caption scraping anywhere in the player');
}

// ------------------------------------------------------------------ 4. Transfer & Sync x users lock / sync / library / keys
(async () => {
  global.atob = global.atob || ((s) => Buffer.from(s, 'base64').toString('binary'));
  global.btoa = global.btoa || ((s) => Buffer.from(s, 'binary').toString('base64'));
  const X = require(path.join(WEB, 'transfer.js'));
  const T = (X && X._core) || (global.TNTransfer && global.TNTransfer._core);
  const k = T.classify;
  eq(k('bn_sync_meta'), 'never', 'the sync loop state never travels (its device id / marks would make two devices one)');
  eq(k('bn_synced'), 'never', 'the synced settings cache never travels');
  eq(k('bn_tg_session'), 'never', 'the Telegram session never travels');
  eq(k('tn_ai_park'), 'never', 'the AI key park state stays on its device');
  eq(k('bn_user'), 'copy', '(bn_user is classified copy, but apply() never writes it - checked below)');
  ok(src('transfer.js').indexOf("{name: 'tn_tmlib'") >= 0, 'the translation library travels (IndexedDB tn_tmlib)');
  ok(!/gemini_key|claude_key/.test(String(T.classify)) && k('bn_cfg') === 'copy', 'AI keys travel inside the settings (cfg), like the other keys');

  // receiver: two profiles, an owner with a PIN, a locked second profile; nobody unlocked
  let t = 1800000000;
  const rls = storage(), rss = storage();
  const rs = Store.make(rls, SD, {now: () => t, session: rss});
  const owner = rs.live()[0].id;
  rls.setItem('bn_user', JSON.stringify(owner));
  const kid = rs.create('Kid');
  rs.ensureAcl();
  const rec = await UI.TNUsersAcl.hash('123456');
  rs.setOwner(owner, rec, await UI.TNUsersAcl.hash('ABCDEFGHJKLM'), {by: 'r', name: 'r'});
  rs.setPin(kid, await UI.TNUsersAcl.hash('4444'));
  rs.putData(kid, {history: [{key: 'movie:1', at: 5}], favourites: [], removed: [], searches: [], marks: {}});
  rs.switchTo(kid);                                  // kid's PIN was set by the owner, still in the unlock window
  t += 700; rs.lock();
  rs.grant(kid);                                     // the kid is active and unlocked, the owner is not
  global.TNStore = rs;
  const aclBefore = SD.canon(rs.acl()), kidBefore = SD.canon(rs.data(kid));
  ok(!rs.ownerOpen() && rs.ownerLocked(), 'receiver: owner locked');
  // sender: another account state - its own "owner" without a PIN, a new profile, lists of the receiver's kid
  const sls = storage();
  const ss = Store.make(sls, SD, {now: () => t + 50});
  const sOwner = ss.live()[0].id;
  ss.ensureAcl();
  const intruder = ss.create('Intruder');
  sls.setItem('bn_user', JSON.stringify(intruder));
  const forged = {admin: [intruder, t + 99999], pin: {}};
  forged.pin[owner] = [null, t + 99999];             // tries to remove the receiver owner's PIN with a later stamp
  const payload = {v: 1, app: 'tn-xfer', from: {kind: 'desktop'}, tg: {on: false}, skipped: {never: 0, device: 0},
    web: {cfg: {lang: 'he', gemini_keys: 'k1\nk2'}, idb: {}, stores: {
      bn_users: {v: SD.canon(ss.users().concat([{id: kid, name: 'renamed', created: 1}])), c: 'copy'},
      bn_acl: {v: SD.canon(forged), c: 'copy'},
      bn_user: {v: JSON.stringify(intruder), c: 'copy'},
      ['bn_data_' + kid]: {v: SD.canon({history: [{key: 'movie:666', at: 9}], favourites: [], removed: [], searches: [], marks: {}}), c: 'copy'},
      ['bn_data_' + owner]: {v: SD.canon({history: [{key: 'movie:777', at: 9}], favourites: [], removed: [], searches: [], marks: {}}), c: 'copy'},
      bn_sync_meta: {v: '{"device_id":"SENDER"}', c: 'copy'}}}};
  global.TNUsersAcl = UI.TNUsersAcl;
  const env = {ls: rls, info: {kind: 'desktop'}, tgOn: false, noIdb: true, noUndo: true, noAclLoad: true};
  await T.apply(JSON.parse(JSON.stringify(payload)), 'replace', env);
  ok(rs.ownerLocked() && SD.acl_pin(rs.acl(), owner) && SD.acl_admin(rs.acl()) === owner, 'transfer cannot replace the owner or remove the owner PIN');
  eq(JSON.parse(rls.getItem('bn_user')), kid, 'the active profile is this device\'s (bn_user never comes in)');
  ok(!rs.live().some((u) => u.id === intruder) && sOwner === owner, 'without the owner no profile is added');
  eq(rs.live().find((u) => u.id === kid).name, 'Kid', 'a protected profile is not renamed by a transfer');
  ok(SD.canon(rs.data(owner)).indexOf('movie:777') < 0, 'another profile\'s lists are not applied without the owner');
  ok(SD.canon(rs.data(kid)).indexOf('movie:666') >= 0 && SD.canon(rs.data(kid)).indexOf('movie:1') >= 0, 'the active profile\'s lists are merged (nothing lost)');
  ok(rls.getItem('bn_sync_meta') == null, 'the sender\'s sync state does not land on the receiver (existing auto-sync untouched)');
  ok(JSON.parse(rls.getItem('bn_cfg')).gemini_keys === 'k1\nk2', 'the AI key lists arrive with the settings');
  // owner unlocked: the new profiles come in, the forged acl still loses to the PIN stamp rules
  rs.grantOwner();
  await T.apply(JSON.parse(JSON.stringify(payload)), 'merge', env);
  ok(rs.live().some((u) => u.id === intruder), 'with the owner unlocked new profiles come in');
  ok(SD.canon(rs.data(owner)).indexOf('movie:777') >= 0, 'with the owner unlocked every profile\'s lists come in');
  ok(rs.live().filter((u) => u.id === kid).length === 1 && rs.users().filter((u) => u.id === kid).length === 1, 'users are merged by id, never doubled');
  ok(SD.acl_pin(rs.acl(), owner), 'the owner PIN survives a merge transfer too');
  // without the lock module the acl never comes in as a plain value
  delete global.TNUsersAcl;
  const r2 = storage(); r2.setItem('bn_acl', aclBefore);
  await T.apply({v: 1, app: 'tn-xfer', from: {kind: 'desktop'}, tg: {on: false}, web: {cfg: {}, idb: {}, stores: {bn_acl: {v: SD.canon(forged), c: 'copy'}}}}, 'merge', {ls: r2, info: {kind: 'desktop'}, tgOn: false, noIdb: true, noUndo: true, noAclLoad: true});
  eq(r2.getItem('bn_acl'), aclBefore, 'no lock module: the receiver\'s acl stays');
  await T.apply({v: 1, app: 'tn-xfer', from: {kind: 'desktop'}, tg: {on: false}, web: {cfg: {}, idb: {}, stores: {}}}, 'replace', {ls: r2, info: {kind: 'desktop'}, tgOn: false, noIdb: true, noUndo: true, noAclLoad: true});
  eq(r2.getItem('bn_acl'), aclBefore, 'Replace never wipes the lock');
  ok(kidBefore, 'kid data captured');
  // sender gate: sending everything needs the owner, and with no lock at all it is open (no PIN pad for nothing)
  const fls = storage(), fs2 = Store.make(fls, SD, {now: () => t});
  ok(fs2.can('transfer', null), 'no owner PIN: sending is open (as before the lock)');
  rs.lock();
  ok(!rs.can('transfer', null), 'owner PIN set and locked: sending needs the owner');

  // ---------------------------------------------------------------- 5. acl x an old-version sync document
  {
    const mine = SD.empty();
    mine.users = rs.users(); mine.acl = rs.acl();
    for (const u of SD.live_users(mine.users)) mine.data[u.id] = rs.data(u.id);
    const old = JSON.parse(SD.canon(mine));
    old.v = 2; delete old.acl;                                   // a 7.0 device: knows no acl
    old.users = old.users.map((u) => (u.id === kid ? Object.assign({}, u, {deleted: t + 5000}) : u));   // and deletes the kid
    const m = SD.merge(mine, old), m2 = SD.merge(old, mine);
    ok(SD.live_users(m.users).some((u) => u.id === kid), 'an old device cannot delete a PIN-protected profile');
    eq(SD.canon(m), SD.canon(m2), 'the merge is the same either way round');
    eq(SD.canon(SD.merge(m, old)), SD.canon(m), 'it settles (a second round changes nothing - no push loop)');
    ok(m.acl && SD.acl_pin(m.acl, owner), 'the old document does not drop the locks');
    eq(m.v, 3, 'a locked account writes v=3: 7.0 devices go read-only instead of fighting the lock');
    const ws = src('websync.js');
    ok(/if \(host\.acl\) \{ const a = host\.acl\(\);/.test(ws) && /host\.setAcl\(merged\.acl, true\)/.test(ws), 'the browser sync loop sends and takes the acl');
    ok(ws.indexOf('host.setAcl(merged.acl') < ws.indexOf('host.setUsers(merged.users)'), 'the acl is taken before the users (the fallback reads the locks)');
    ok(/acl: \(\) => \(A\.store\.acl/.test(src('tg.js')), 'the Telegram / Drive sync host gives the acl');

    // ---------------------------------------------------------------- 6. web <-> Kodi
    const TW = src('twins.js');
    const xml = fs.readFileSync(path.join(LIB, '..', 'settings.xml'), 'utf8');
    for (const id of ['ai_mode', 'ai_dst_lang', 'ai_pc_boost', 'gemini_keys', 'claude_keys']) {
      ok(new RegExp("\\['" + id + "', NOVA, '" + id + "'").test(TW) && new RegExp('id="' + id + '"').test(xml), 'same setting id on web and Kodi: ' + id);
    }
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'x701-'));
    fs.writeFileSync(path.join(tmp, 'a.json'), SD.canon(mine)); fs.writeFileSync(path.join(tmp, 'b.json'), SD.canon(old));
    const code = 'import sys,json;sys.path.insert(0,sys.argv[1]);import syncdoc as S\n' +
      'a=json.load(open(sys.argv[2],encoding="utf-8"));b=json.load(open(sys.argv[3],encoding="utf-8"))\n' +
      'sys.stdout.write(S.canon(S.merge(a,b)))';
    const r = cp.spawnSync(py, ['-c', code, LIB, path.join(tmp, 'a.json'), path.join(tmp, 'b.json')], {encoding: 'utf8'});
    fs.rmSync(tmp, {recursive: true, force: true});
    if (r.status === 0) eq(r.stdout, SD.canon(m), 'Kodi syncdoc.py merges the acl document to the same text as the browser');
    else ok(false, 'python syncdoc merge failed: ' + (r.stderr || r.error));
  }

  // ---------------------------------------------------------------- 7. continue watching x switching users
  {
    const ls = storage(), ss2 = storage();
    let tt = 1800000000;
    const s = Store.make(ls, SD, {now: () => tt, session: ss2});
    const a = s.live()[0].id;
    ls.setItem('bn_user', JSON.stringify(a));
    const b = s.create('B');
    s.addHistory({key: 'movie:11', title: 'A film', pos: 600, dur: 6000});
    s.switchTo(b);
    eq(s.history().length, 0, 'a switched-to profile starts with its own (empty) continue-watching');
    s.addHistory({key: 'movie:22', title: 'B film', pos: 600, dur: 6000});
    s.switchTo(a);
    ok(s.history().length === 1 && s.history()[0].key === 'movie:11', 'switching back shows the first profile\'s strip only');
    s.ensureAcl();
    s.setOwner(a, await UI.TNUsersAcl.hash('123456'), await UI.TNUsersAcl.hash('ABCDEFGHJKLM'), {by: 'x', name: 'x'});
    s.setPin(b, await UI.TNUsersAcl.hash('4444'));
    tt += 700;
    let threw = false;
    try { s.switchTo(b); } catch (e) { threw = true; }
    ok(threw && s.current() === a && !s.history().some((h) => h.key === 'movie:22'), 'a locked profile\'s strip is never shown without its PIN');
    const app = src('app.js');
    ok(/const cont = SC\.continueWatching\(store\.history\(\), 20\);/.test(app), 'the strip is built from the active profile\'s history at each Home render');
    ok(/store\.switchTo\(u\.id\); drawMe\(\); pageUsers\(\);/.test(app) && /s\.switchTo\(u\.id\); ctx\.drawMe\(\); rerender\(\);/.test(src('users_ui.js')), 'switching redraws (both Users pages)');
  }
  console.log('CROSS701 OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL', e && e.message || e); process.exit(1); });
