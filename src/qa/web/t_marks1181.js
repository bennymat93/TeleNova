'use strict';
// 11.8.1 (owner's answers 1 and 3): Continue watching. (3) History keeps only the viewings not completed (all their
// stops); a finished one moves to an outbox (st.out), is saved to Google Drive (TNGdrive.archiveMarks, stubbed here) and
// then leaves the app (st.sent remembers it, also for the other devices); the outbox is retried (start, online, Drive
// sign-in) and travels in the sync under the cap. (1) a new Home row "Marked to continue" with exactly those videos.
//     node t_marks1181.js
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const SD = require(path.join(WEB, 'syncdoc.js'));
const M = require(path.join(WEB, 'marks.js'));
const WS = require(path.join(WEB, 'websync.js')).make(SD);
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { n++; assert.ok(c, m); };
const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const info = (key, pos) => ({sid: 1, key, pos, dur: 3600, title: key, sub: '', poster: '', history: {key, label: key}, meta: {type: 'movie'}});
const J = (x) => JSON.parse(JSON.stringify(x));

// ---- the plain logic
{
  let st = M.addStop(M.blank(), info('movie:1', 100), 'mark', 1000);
  st = M.addStop(st, info('movie:1', 900), 'close', 2000);
  st = M.finish(st, 'movie:1', 3000);
  ok(!st.items['movie:1'] && !st.hist['movie:1'], 'finished: out of Continue watching and out of History');
  eq(st.out['movie:1'].stops.map((x) => x.why), ['mark', 'close', 'end'], 'the outbox keeps every stop + the end');
  eq(st.out['movie:1'].done, 3000, '... with its finish time');
  eq(M.past(st), [], 'History lists only viewings not completed');
  // watched again and finished again before Drive took the first: one entry with the stops of both
  st = M.addStop(st, info('movie:1', 50), 'mark', 4000);
  ok(st.hist['movie:1'] && st.hist['movie:1'].stops.length === 1, 'watched again: a new History entry (the old stops are in the outbox)');
  st = M.finish(st, 'movie:1', 5000);
  eq([st.out['movie:1'].done, st.out['movie:1'].stops.length, st.out['movie:1'].first], [5000, 5, 1000], 'two finished viewings: one outbox entry, every stop, the first time');
  // Drive took it: out of the app, remembered
  const sentEnts = J(Object.values(st.out));
  st = M.archived(st, sentEnts);
  eq([Object.keys(st.out), st.sent['movie:1']], [[], 5000], 'archived: out of the outbox, sent remembered');
  // finished again during the upload: that newer viewing stays
  let s2 = M.finish(M.addStop(M.blank(), info('movie:2', 10), 'mark', 1000), 'movie:2', 2000);
  const up = J(Object.values(s2.out));
  s2 = M.finish(M.addStop(s2, info('movie:2', 20), 'mark', 2500), 'movie:2', 3000);
  s2 = M.archived(s2, up);
  ok(s2.out['movie:2'] && s2.out['movie:2'].done === 3000, 'a viewing finished during the upload is kept for the next one');
  // a finished History entry of before 11.8.1 (or from an 11.8.0 device): moved by outbox(); one Drive has: dropped
  const old = {items: {}, hist: {'movie:3': {key: 'movie:3', stops: [{t: 5, at: 1}], done: 900, last: 900, first: 1}, 'movie:4': {key: 'movie:4', stops: [], done: 800, last: 800}, 'movie:5': {key: 'movie:5', stops: [], done: 0, last: 10}},
    gone: {}, sent: {'movie:4': 800}};
  const o2 = M.outbox(M.norm(J(old)));
  eq([Object.keys(o2.hist), Object.keys(o2.out)], [['movie:5'], ['movie:3']], 'outbox(): finished entries move, one already saved goes');
  eq(M.norm({items: {}}).out, {}, 'norm: an outbox');
  // caps
  let big = M.blank();
  for (let i = 0; i < 1100; i++) big.out['movie:' + i] = {key: 'movie:' + i, done: 1000 + i, stops: []};
  M.trimOut(big);
  ok(Object.keys(big.out).length === M.MAX_OUT && !big.out['movie:0'] && big.out['movie:1099'], 'outbox: at most MAX_OUT, the oldest finished go first');
  big = M.blank();
  for (let i = 0; i < 400; i++) M.archived(big, [{key: 'k' + i, done: 1 + i}]);
  ok(Object.keys(big.sent).length === 300 && big.sent.k399, 'sent: the newest 300');
}

// ---- the sync merge (websync.js marksUser / marksCopy / mkAhead)
{
  const a0 = M.addStop(M.addStop(M.blank(), info('movie:7', 100), 'mark', 1000), info('movie:7', 600), 'close', 1500);
  const B = J(a0);                                          // device B: the same, unfinished
  let A = M.finish(J(a0), 'movie:7', 2000);                 // device A: finished -> outbox
  let m = WS.marksMerge({v: 1, u: {u1: B}}, {v: 1, u: {u1: A}}, null, 3000).u.u1;
  ok(m.out['movie:7'] && !m.hist['movie:7'] && !m.items['movie:7'], 'B takes A\'s finish: outbox entry, no History, no item');
  A = M.archived(A, J(Object.values(A.out)));
  m = WS.marksMerge({v: 1, u: {u1: m}}, {v: 1, u: {u1: A}}, null, 3000).u.u1;
  ok(!m.out['movie:7'] && m.sent['movie:7'] === 2000, 'Drive took it on A: B drops its outbox copy');
  m = WS.marksMerge({v: 1, u: {u1: B}}, {v: 1, u: {u1: A}}, null, 3000).u.u1;
  ok(!m.hist['movie:7'] && !m.out['movie:7'], 'an old device\'s unfinished copy of that viewing does not come back');
  // watched again on B after A's finish: History kept with only the new stops
  const B2 = M.addStop(J(B), info('movie:7', 30), 'mark', 2500);
  m = WS.marksMerge({v: 1, u: {u1: B2}}, {v: 1, u: {u1: A}}, null, 3000).u.u1;
  eq(m.hist['movie:7'] && m.hist['movie:7'].stops.map((x) => x.t), [30], 'watched again after the finish: History holds the new viewing only');
  ok(m.items['movie:7'], '... and it is in Continue watching again');
  // what travels
  ok(WS.mkAhead({v: 1, u: {u1: A}}, {v: 1, u: {u1: B}}), 'a device that sent to Drive is ahead (the others must learn it)');
  const fin = M.finish(J(a0), 'movie:7', 2000);
  ok(WS.mkAhead({v: 1, u: {u1: fin}}, {v: 1, u: {u1: B}}), 'a new outbox entry is ahead');
  ok(!WS.mkAhead({v: 1, u: {u1: fin}}, {v: 1, u: {u1: J(fin)}}), 'the same outbox: not ahead');
  let st = M.blank();
  for (let i = 0; i < 300; i++) {
    for (let j = 0; j < 20; j++) st = M.addStop(st, info('movie:o' + i, 100 + j * 10), 'close', 1000 + i * 100 + j);
    st = M.finish(st, 'movie:o' + i, 1000 + i * 100 + 50);
  }
  ok(SD.canon({v: 1, u: {u1: st}}).length > 65536 && Object.keys(st.out).length === 300, 'a big outbox (300 finished, 20 stops each)');
  const c = WS.marksCopy({v: 1, u: {u1: st}});
  ok(c && SD.canon(c).length <= WS.MK_CAP, 'the copy that travels stays under the cap');
  ok(c.u.u1.out['movie:o299'] && c.u.u1.sent, 'the newest outbox entries travel');
  eq(Object.keys(WS.marksMerge({v: 1, u: {u1: st}}, c, null, 1e6).u.u1.out).length, 300, 'merging the short copy back keeps the whole local outbox');
}

// ---- the browser side: retries, every user, Drive stubbed
(async () => {
  const store = {};
  const listeners = {};
  let timers = [], clock = 1e12;
  const calls = [];
  let answer = {ok: false, why: 'signed_out'};
  const TN = {
    i18n: {add() {}}, registerPage() {}, t: (k) => k, lang: () => 'en',
    get: (k, d) => (k in store ? J(store[k]) : d), put: (k, v) => { store[k] = J(v); },
    on: (ev, f) => { (listeners[ev] = listeners[ev] || []).push(f); }, emit: (ev, x) => { for (const f of listeners[ev] || []) f(x); },
    store: {current: () => 'u1'},
    load: async (name) => { if (name === 'gdrive') ctx.TNGdrive = gdrive; },
  };
  const gdrive = {archiveMarks: async (uid, ents) => {
    for (const e of ents) assert.ok(e.key && e.label && Array.isArray(e.stops) && e.done > 0 && 'first' in e && 'last' in e, 'the shared interface: key, label, stops, first, last, done');
    calls.push([uid, ents.map((e) => e.key)]);
    return answer;
  }};
  const winL = {};
  const ctx = {TN, console, JSON, Date: {now: () => clock}, Math, Object, Array, String, Number, Set, Promise, RegExp, isFinite,
    setTimeout: (f, ms) => { timers.push({f, at: clock + (ms || 0), iv: 0}); return timers.length; }, clearTimeout: () => {},
    setInterval: (f, ms) => { timers.push({f, at: clock + ms, iv: ms}); return timers.length; },
    addEventListener: (ev, f) => { winL[ev] = f; }};
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(rd('marks.js'), ctx);
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  const tick = async (ms) => {
    clock += ms;
    for (;;) {
      const due = timers.filter((x) => x.at <= clock);
      if (!due.length) break;
      for (const x of due) { if (x.iv) x.at += x.iv; else timers.splice(timers.indexOf(x), 1); x.f(); }
      await settle();
    }
  };
  // u1 finished a video; u2 (another profile) has a finished History entry of an older version
  const u1 = M.finish(M.addStop(M.blank(), info('movie:10', 100), 'mark', 1000), 'movie:10', 2000);
  const u2 = {items: {}, hist: {'movie:11': {key: 'movie:11', stops: [{t: 1, at: 1}], done: 500, last: 500}}, gone: {}};
  TN.put('marks', {v: 1, u: {u1, u2}});
  await tick(5000);
  eq(calls.map((c) => c[0]).sort(), ['u1'], 'at start: tried (signed out: the other users wait for the next try)');
  ok(TN.get('marks').u.u2.out['movie:11'] && !TN.get('marks').u.u2.hist['movie:11'], 'an older finished History entry moved to the outbox');
  ok(TN.get('marks').u.u1.out['movie:10'], 'not saved: the outbox keeps it');
  answer = {ok: true, count: 1};
  calls.length = 0;
  winL.online();
  await tick(3000);
  eq(calls.map((c) => c[0]).sort(), ['u1', 'u2'], 'back online: every profile\'s outbox is sent');
  const after = TN.get('marks');
  ok(!Object.keys(after.u.u1.out).length && !Object.keys(after.u.u2.out).length && after.u.u1.sent['movie:10'] === 2000, 'Drive took them: gone from the app');
  // a later finish under the player: sent a few seconds after the close
  calls.length = 0;
  const t2 = M.addStop(M.norm(after.u.u1), info('movie:12', 10), 'mark', 3000);
  after.u.u1 = t2; TN.put('marks', after);
  ctx.TNMarks.event('close', Object.assign(info('movie:12', 3590), {started: true}));
  await tick(4000);
  eq(calls, [['u1', ['movie:12']]], 'a viewing finished in the player goes to Drive');
  // a Drive error: kept, retried on the 10-minute timer and after a Drive sign-in
  answer = {ok: false, why: 'error'};
  const t3 = M.finish(M.addStop(M.norm(TN.get('marks').u.u1), info('movie:13', 10), 'mark', 4000), 'movie:13', 4100);
  const a3 = TN.get('marks'); a3.u.u1 = t3; TN.put('marks', a3);
  calls.length = 0;
  await tick(10 * 60 * 1000);
  ok(calls.length >= 1 && TN.get('marks').u.u1.out['movie:13'], 'the 10-minute retry; an error keeps the entry');
  answer = {ok: true, count: 1};
  TN.emit('gdrive', 'signin');
  await tick(2000);
  ok(!TN.get('marks').u.u1.out['movie:13'], 'after a Drive sign-in it is saved');
  // nothing waiting: Drive is not even loaded
  calls.length = 0;
  await tick(10 * 60 * 1000);
  eq(calls, [], 'nothing waiting: no call');

  // ---- the wiring
  const app = rd('app.js'), v10 = rd('v10.js'), src = rd('marks.js'), ws = rd('websync.js');
  ok(/function marksRow\(root\)/.test(app) && /homeBanners\(root, cont, tv, ctx\);\n {2}marksRow\(root\);/.test(app), 'app.js: the marked row on Home (classic Home)');
  ok(/marksRow\}/.test(app) && /if \(K\.marksRow\) K\.marksRow\(rootEl\);/.test(v10), 'v10.js: the marked row under the deck');
  ok(/row\(X\('home_marked'\), \{into: root, shape: 'land', more: '#\/continue'\}\)/.test(app), 'the row uses the shared row component (D-pad), see all -> #/continue');
  ok(/home_marked: 'המשך צפייה שסימנתי'/.test(app) && /home_marked: 'Marked to continue'/.test(app) && /home_marked: 'Отмеченное для продолжения'/.test(app), 'its own title in he / en / ru');
  ok(/m_continue: 'המשך צפייה'/.test(app), 'the side menu name stays');
  ok(/if \(!its\.length\) return;/.test(app), 'no row when Continue watching is empty');
  ok(/TN\.on\('gdrive', \(what\) => \{ if \(what === 'signin'\)/.test(src) && /addEventListener\('online'/.test(src), 'marks.js: retries on sign-in and online');
  ok(/out: ob, sent:/.test(ws), 'websync.js: the outbox travels');
  for (const l of ['he', 'en', 'ru']) {
    const a = rd('data/help/' + l + '.json'), b = fs.readFileSync(path.join(__dirname, '..', '..', 'plugin.video.nova', 'resources', 'help', 'web', l + '.json'), 'utf8');
    ok(a === b, 'help ' + l + ': the add-on copy is the same');
    ok(/Google Drive/.test(JSON.parse(a).topics.continue.tips[0]), 'help ' + l + ': finished -> Google Drive');
  }
  console.log('MARKS 11.8.1 OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
