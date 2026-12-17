'use strict';
// 9.4.9 web/faultlog.js (the local fault log, #/faults): run with node.
//   node src/qa/web/t_faultlog.js
// 1. redact(): addresses keep origin + path only, key=value secrets / tokens / e-mails / phone numbers are hidden
// 2. the ring: repeats are one counted entry, 200 entries / 64 KB caps, storage that is corrupt, full or blocked
// 3. sources: the REAL web/safe.js (log + live capture, no double count), the REAL web/perf.js (player errors),
//    the self-repair actions of safe.js (storage repair, one-time reload, safe mode) - return values unchanged
// 4. the export text holds no secret; the file never talks to the network
// 5. wiring (app.js MODULES / idle load, sw.js, not in index.html, he / en / ru) and the page under a fake DOM,
//    including "an exception inside never breaks the app"
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const F = require(path.join(WEB, 'faultlog.js'));
const S = require(path.join(WEB, 'safe.js'));
const P = require(path.join(WEB, 'perf.js'));
const {storage, harness} = require('./safe/fakes.js');
const {ok, eq, done} = harness();
const SRC = fs.readFileSync(path.join(WEB, 'faultlog.js'), 'utf8');

// a ring over a fake storage, saved at once (no timers in the tests)
function ringOn(ls, o) {
  let t = 1000;
  return F.makeRing(Object.assign({
    load: () => { try { return JSON.parse(ls.getItem(F.FL_KEY) || 'null'); } catch (e) { return null; } },
    save: (obj) => ls.setItem(F.FL_KEY, JSON.stringify(obj)),
    now: () => (t += 10), version: '9.4.8', route: () => 'home', later: (fn) => fn()
  }, o || {}));
}

// ---- 1. redaction
{
  const SECRETS = ['abc123tokenvalue', 'AIzaSyA-1234567890abcdefghijklmnop', 'hunter2', 'Dana', 'me@example.co', '972501234567', 'AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw', 'frag', 'pw', 'user:'];
  const r = F.redact('GET https://user:pw@a.example.com:8443/x/y.m3u8?token=abc123tokenvalue&u=1#frag failed key=AIzaSyA-1234567890abcdefghijklmnop password: hunter2 name: Dana ' +
    'mail me@example.co +972 50-123-4567 12345678:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw');
  ok(r.indexOf('https://a.example.com:8443/x/y.m3u8') >= 0, 'redact: an address keeps origin + path');
  ok(!/[?#]/.test(r), 'redact: no query, no fragment');
  for (const s of SECRETS) ok(r.indexOf(s) < 0, 'redact: hides ' + s);
  eq(F.redact('magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=My.Film'), 'magnet:***', 'redact: a magnet link keeps nothing');
  eq(F.redact('blob:https://site.example/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed'), 'blob:***', 'redact: blob address');
  eq(F.redact('HTTP error code: 404 at step 3'), 'HTTP error code: 404 at step 3', 'redact: an ordinary message stays readable');
  eq(F.redact('TypeError: Cannot read properties of undefined (reading \'map\')'), 'TypeError: Cannot read properties of undefined (reading \'map\')', 'redact: a JS error stays as it is');
  ok(F.redact('x https://h.example/p?code=1234&hash=deadbeef').indexOf('1234') < 0, 'redact: code= / hash= values go with the query');
  ok(F.redact('login failed hash=deadbeefcafe id=55').indexOf('deadbeefcafe') < 0, 'redact: hash=value outside an address');
  ok(F.redact('session 1BVtsOKABu7Xq3nZ0h5c9d8e7f6a5b4c3d2e1f0aBcDeFgHiJkLmNoPqRsTuVwXyZ').indexOf('1BVts') < 0, 'redact: a long opaque string (a session) is hidden');
  ok(F.redact('x'.repeat(50) + ' ' + 'word '.repeat(100)).length <= 200, 'redact: a message is at most 200 characters');
  eq(F.redact(null), '', 'redact: nothing in, nothing out');
  // review fix: short secrets in the shapes the first version let through
  eq(F.redact('Authorization: Bearer abc123shorttoken99'), 'Authorization=***', 'redact: the bearer token goes with the header, not only the word Bearer');
  ok(F.redact('got Bearer zzTok12 back').indexOf('zzTok12') < 0, 'redact: a bearer token on its own');
  ok(F.redact('{"password":"hunter2"}').indexOf('hunter2') < 0, 'redact: a JSON body ("key":"value")');
  { const r = F.redact('access_token=abc123 refresh_token=def456 client_secret=zzz x-api-key: qq11 apiKey=ab9');
    for (const s of ['abc123', 'def456', 'zzz', 'qq11', 'ab9']) ok(r.indexOf(s) < 0, 'redact: compound secret names hide ' + s); }
  ok(F.redact('RD refused: {"error":"bad_token","access_token":"k9Zp2Qx7"}').indexOf('k9Zp2Qx7') < 0, 'redact: a short token inside a response body');
  eq(F.redact('GET https://torrentio.example/realdebrid=SHORTKEY12345/stream/movie/tt123.json failed'), 'GET https://torrentio.example/***/stream/movie/tt123.json failed', 'redact: a secret in an address path (key=value part)');
  ok(F.redact('https://h.example/dl/a1B2c3D4e5F6g7H8i9J0k1/file.mkv').indexOf('a1B2c3D4') < 0, 'redact: a long opaque path part');
  { const r = F.redact('sess 1AbcdEFGH1234/abcdEFGH1234/ijklMNOP5678/qrstUVWX9012');
    for (const s of ['abcdEFGH1234', 'ijklMNOP5678', 'qrstUVWX9012']) ok(r.indexOf(s) < 0, 'redact: a base64 string session with slashes hides ' + s); }
  eq(F.redact('failed at src/qa/web/run_web_tests/more/path/here.js signal: aborted'), 'failed at src/qa/web/run_web_tests/more/path/here.js signal: aborted', 'redact: a plain path and "signal:" stay readable');
  const once = F.redact('a https://h.example/p?q=1 key=abcdef'), twice = F.redact(once);
  eq(twice, once, 'redact: doing it twice changes nothing');
  eq(F.utf8len('aב€😀'), 1 + 2 + 3 + 4, 'utf8len counts bytes');
}

// ---- 2. the ring
{
  const ls = storage(), ring = ringOn(ls);
  const a = ring.add({k: 'error', m: 'boom at https://h.example/a?token=secretsecret', f: 'https://site.example/web/app.js?v=3', l: 12});
  eq([a.k, a.m, a.f, a.l, a.r, a.v, a.n], ['error', 'boom at https://h.example/a', 'app.js', 12, 'home', '9.4.8', 1], 'add: kind, redacted message, file name only, line, route, version, count');
  ok(typeof a.t === 'number' && a.u === a.t, 'add: first and last time');
  const b = ring.add({k: 'error', m: 'boom at https://h.example/a?token=other', f: 'app.js'});
  eq([ring.count(), b.n, ring.total()], [1, 2, 2], 'a repeat is one entry with a count');
  ok(b.u > b.t, 'a repeat moves the last time, keeps the first');
  ring.add({k: 'error', m: 'another'});
  ring.add({k: 'error', m: 'boom at https://h.example/a', f: 'app.js'});
  eq(ring.list().map((e) => e.m + ' x' + e.n), ['another x1', 'boom at https://h.example/a x3'], 'a repeated fault moves to the newest place');
  eq(ring.add({k: 'nonsense', m: 'x'}).k, 'report', 'an unknown kind is kept as a report');
  eq(ring.add({k: 'error', m: ''}), null, 'an empty message is not kept');
  eq(ring.add(null), null, 'add(null) does not throw');
  ok(JSON.parse(ls.getItem(F.FL_KEY)).list.length === 3, 'saved to the storage');
  const again = ringOn(ls);
  eq(again.list().map((e) => e.n), [1, 3, 1], 'a new page load reads the saved log');
  ok(again.clear() && again.count() === 0 && JSON.parse(ls.getItem(F.FL_KEY)).list.length === 0, 'clear empties the log and the storage');
  ok(!/^(bn_|tn_)/.test(F.FL_KEY), 'the key is outside bn_* / tn_* (never synced, transferred or backed up)');
}
{
  const ls = storage(), ring = ringOn(ls);
  for (let i = 0; i < 260; i++) ring.add({k: 'error', m: 'fault number ' + i});
  eq(ring.count(), F.MAX, 'at most 200 entries');
  eq([ring.list()[0].m, ring.list()[199].m], ['fault number 60', 'fault number 259'], 'the oldest entries leave first');
  const big = ringOn(storage());
  for (let i = 0; i < 200; i++) big.add({k: 'error', m: 'שגיאה ארוכה מאוד '.repeat(10) + i, f: 'a-very-long-file-name-of-a-module.js'});
  big.flush();
  ok(big.bytes() <= F.MAX_BYTES, 'at most 64 KB of UTF-8 (' + big.bytes() + ')');
  ok(big.count() < 200 && big.count() > 50, 'the byte cap drops the oldest, keeps the rest (' + big.count() + ')');
  const small = ringOn(storage(), {max: 3, maxBytes: 100000});
  for (let i = 0; i < 5; i++) small.add({k: 'error', m: 'e' + i});
  eq(small.list().map((e) => e.m), ['e2', 'e3', 'e4'], 'the caps are options');
}
{
  const ls = storage();
  ls.setItem(F.FL_KEY, '{"v":1,"list":[{"t":1,');
  const r1 = ringOn(ls);
  eq(r1.count(), 0, 'a corrupt saved log reads as an empty one');
  ok(r1.add({k: 'error', m: 'after corrupt'}) && JSON.parse(ls.getItem(F.FL_KEY)).list.length === 1, 'and is rewritten by the next fault');
  ls.setItem(F.FL_KEY, JSON.stringify({v: 1, list: [null, 5, {k: 'error'}, {k: 'error', m: 'good', n: 2}]}));
  eq(ringOn(ls).list().map((e) => e.m), ['good'], 'malformed entries are dropped on load');
  const full = storage(60);
  const r2 = ringOn(full);
  let threw = false;
  try { for (let i = 0; i < 5; i++) r2.add({k: 'error', m: 'full disk ' + i}); } catch (e) { threw = true; }
  ok(!threw && r2.count() === 5, 'a full storage: nothing throws, the log stays in memory');
  const blocked = storage(); blocked.broken = true;
  const r3 = ringOn(blocked);
  threw = false;
  try { r3.add({k: 'error', m: 'blocked'}); r3.clear(); r3.list(); } catch (e) { threw = true; }
  ok(!threw, 'a blocked storage: nothing throws');
  // an error storm: at most 30 scheduled writes a minute, flush() still writes everything
  let saves = 0, clock = 0;
  const deferred = [];
  const storm = F.makeRing({save: () => { saves++; }, now: () => clock, later: (fn) => fn(), laterMs: (fn, ms) => deferred.push([fn, ms])});
  for (let i = 0; i < 100; i++) storm.add({k: 'error', m: 'storm ' + i});
  ok(saves === 30 && storm.count() === 100, 'an error storm writes at most 30 times a minute (' + saves + ')');
  // 11.11.0: what the storm left past the limit is written when the minute ends (it used to wait for the next fault)
  eq(deferred.map((d) => d[1]), [60000], '11.11.0: one write is scheduled for the end of the minute');
  deferred[0][0]();
  eq(saves, 31, '11.11.0: ... and it writes what the storm left');
  storm.flush();
  eq(saves, 31, 'flush after that has nothing left to write');
  // 11.11.0: faults coalesced into one pending write count once: 40 faults inside one write are 1 of the 30
  let saves2 = 0;
  const queue = [];
  const burst = F.makeRing({save: () => { saves2++; }, now: () => clock, later: (fn) => queue.push(fn), laterMs: () => { throw new Error('no limit expected'); }});
  for (let i = 0; i < 40; i++) burst.add({k: 'error', m: 'burst ' + i});
  eq([queue.length, saves2], [1, 0], '11.11.0: a burst inside one write schedules one write');
  queue.shift()();
  burst.add({k: 'error', m: 'one more'});
  eq(queue.length, 1, '11.11.0: the next fault after the burst still gets its write');
}

// ---- 3. sources: the real safe.js and perf.js
{
  const ls = storage(), ss = storage();
  let now = 5000, reloads = 0;
  const inst = S.make({ls, ss, version: '9.4.8', origin: 'https://site.example', now: () => (now += 7), reload: () => { reloads++; }});
  const T = Object.assign({}, inst);                       // the page object (safe.js copies the instance onto TNSafe)
  T.capture('error', {message: 'Uncaught TypeError: x is not a function', filename: 'https://site.example/web/app.js', lineno: 77});
  T.capture('rejection', {reason: new Error('manifest parse error for https://cdn.example/v/1.m3u8?sig=abcdefabcdef')});
  T.capture('rejection', {reason: new TypeError('Failed to fetch')});            // network noise: ignored by safe.js
  T.capture('error', {message: 'Uncaught TypeError: x is not a function', filename: 'https://site.example/web/app.js', lineno: 77});
  const fls = storage(), ring = ringOn(fls);
  const out = F.attach(ring, {TNSafe: T, TNPerf: null});
  eq([out.safe, out.live, out.repairs], [3, true, 4], 'attach: took the log of safe.js, listens, watches 4 repair functions');
  eq(ring.list().map((e) => [e.k, e.n, e.f, e.l]), [['rejection', 1, '', 0], ['error', 2, 'app.js', 77]], 'safe.js entries arrive deduplicated; ignored noise is skipped');
  ok(ring.list().every((e) => e.m.indexOf('abcdefabcdef') < 0 && !/[?]/.test(e.m)), 'nothing private came through');
  ok(ring.list()[0].v === '9.4.8', 'the app version of the fault');
  // live: a new capture arrives once
  T.capture('route', {error: new Error('page broke'), filename: 'stats'});
  eq(ring.list().map((e) => e.k + ' x' + e.n), ['rejection x1', 'error x2', 'route x1'], 'a live capture is added once');
  // a second page load: the same safe.js log is not counted again
  const ring2 = ringOn(fls);
  eq(F.importSafe(ring2, T.log()), 0, 'the log of safe.js is not imported twice (mark kept)');
  eq(ring2.list().map((e) => e.n), [1, 2, 1], 'counts unchanged after a reload');
  eq(F.importSafe(ring2, null), 0, 'importSafe(null) is calm');
  eq(F.importSafe(ring2, [null, 5, {t: 'x'}, {}]), 0, 'malformed safe.js entries are skipped');

  // self-repair actions leave a line; what the functions return is unchanged
  ls.setItem('tn_aisubs:x', '{"cues":[');
  const res = T.repairStorage();
  ok(res && res.ok === true && res.removed.length === 1, 'repairStorage still returns its result');
  const last = () => ring.list().slice(-1)[0];
  eq([last().k, last().m], ['repair', 'storage repair: removed 1 corrupt cache values'], 'a storage repair is logged with counts only');
  const n0 = ring.count();
  T.repairStorage();
  eq(ring.count(), n0, 'a repair that did nothing leaves no line');
  eq(T.reloadOnce('stale'), true, 'reloadOnce still reloads');
  eq([reloads, last().m], [1, 'automatic reload (once): stale'], 'the one-time reload is logged');
  eq(T.reloadOnce('stale'), false, 'the second reloadOnce is still refused');
  eq(ring.list().filter((e) => /automatic reload/.test(e.m))[0].n, 1, 'a refused reload is not logged');
  T.leaveSafe();
  eq(last().m, 'safe mode left', 'leaving safe mode is logged');
  eq(F.watchRepairs(ring, T), 0, 'watching twice wraps nothing again');
  eq(F.watchRepairs(ring, Object.freeze({repairStorage() {}})), 0, 'a frozen object is left alone');
  eq(F.watchRepairs(ring, null), 0, 'no TNSafe: nothing to watch');
  eq(F.repairLine({ok: false, evicted: ['a', 'b'], removed: [], corrupt: ['bn_lists']}),
    'storage repair: evicted 2 cache entries (storage was full), 1 corrupt saved values left for the next save, storage still refuses writes', 'repairLine: counts, never key names');
  // a ring that throws must not break the repair itself
  const T2 = {repairStorage: () => ({ok: true, removed: ['x'], evicted: [], corrupt: []})};
  F.watchRepairs({add() { throw new Error('ring broke'); }, flush() {}}, T2);
  let r2 = null, threw = false;
  try { r2 = T2.repairStorage(); } catch (e) { threw = true; }
  ok(!threw && r2.removed[0] === 'x', 'a broken log never breaks a repair');
  // safe mode at start
  const safeT = {safe: () => true}, ring3 = ringOn(storage());
  F.watchRepairs(ring3, safeT);
  eq(ring3.list().map((e) => e.m), ['started in safe mode (background tasks off)'], 'a start in safe mode is logged');
}
{
  // player errors from the real perf.js
  let clock = 0, wall = 1700000000000, saved = [];
  const perf = P.make({now: () => clock, wall: () => wall, load: () => saved, save: (l) => { saved = l; }});
  perf.begin('tg', {title: 'Private Film Name', host: 'https://cdn.example.com/secret/path?token=abcdef'});
  clock = 300; perf.mark('open');
  clock = 900; perf.mark('error', {x: 'decode'});
  perf.end('error');
  wall += 5000;
  perf.begin('hls', {host: 'live.example.org'});
  clock = 1500; perf.mark('first_frame');
  perf.end('playing');
  const ring = ringOn(storage());
  eq(F.importPerf(ring, perf.last(20)), 1, 'only the start that ended in an error is taken');
  const e = ring.list()[0];
  eq([e.k, e.m, e.r], ['player', 'playback failed: tg from cdn.example.com, last stage open (decode)', 'player'], 'a player error: kind, host name, last stage, reason');
  ok(e.m.indexOf('Private') < 0 && e.m.indexOf('token') < 0 && e.m.indexOf('secret') < 0, 'no title, no address in a player error');
  eq(F.importPerf(ring, perf.last(20)), 0, 'the same record is not taken twice');
  eq(F.importPerf(ring, [null, {}, {out: 'error'}]), 0, 'malformed perf records are skipped');
  const all = F.attach(ringOn(storage()), {TNSafe: null, TNPerf: perf});
  eq([all.safe, all.perf, all.live], [0, 1, false], 'attach works with perf.js alone');
  let threw = false;
  try { F.attach(ringOn(storage()), {TNSafe: {log() { throw new Error('x'); }, onCapture() { throw new Error('y'); }}, TNPerf: {last() { throw new Error('z'); }}}); } catch (x) { threw = true; }
  ok(!threw, 'attach survives sources that throw');
}

// ---- 4. the export text, and no network
{
  const ring = ringOn(storage());
  ring.add({k: 'error', m: 'failed https://h.example/a/b?token=SECRETTOKEN1 user=benny', f: 'player.js', l: 9, r: 'title'});
  ring.add({k: 'repair', m: 'storage repair: removed 1 corrupt cache values', f: 'safe.js'});
  const txt = F.text(ring.list(), {version: '9.4.8', now: Date.UTC(2026, 11, 7, 10, 0, 0)});
  const lines = txt.split('\n');
  eq(lines[0], 'TeleNova fault log (kept on this device only)', 'export: the title line');
  eq(lines[1], 'app 9.4.8 | 2026-12-07 10:00:00Z | entries 2', 'export: version, time, count');
  ok(/\| repair \| x1 \| v9\.4\.8 \| #\/home \| safe\.js \| storage repair/.test(lines[2]), 'export: newest first, one line per fault');
  ok(/\| error \| x1 \| v9\.4\.8 \| #\/title \| player\.js:9 \| failed https:\/\/h\.example\/a\/b user=\*\*\*$/.test(lines[3]), 'export: file:line and the redacted message');
  ok(txt.indexOf('SECRETTOKEN1') < 0 && txt.indexOf('benny') < 0 && txt.indexOf('?') < 0, 'export: no secret, no query, no name');
  // a tampered saved entry cannot smuggle a secret into the export
  const evil = F.text([{t: 1, u: 1, k: 'error<script>', m: 'x https://h.example/?key=TAMPERED1234', f: '../../etc/passwd?x=1', r: 'a b c?token=1', v: '9"x', n: 'many'}], {version: '9.4.8', now: 0});
  ok(evil.indexOf('TAMPERED1234') < 0 && evil.indexOf('<') < 0 && evil.indexOf('?') < 0, 'export: a tampered entry is cleaned again');
  eq(F.text([], {version: '9.4.8', now: 0}).split('\n').length, 2, 'export: an empty log is two header lines');
  ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|\.src\s*=|importScripts/.test(SRC.replace(/^\s*\/\/.*$/gm, '')), 'faultlog.js has no way to send anything (no fetch / XHR / beacon / socket)');
  ok(!/console\.(log|warn|error|info|debug)/.test(SRC), 'faultlog.js writes nothing to the console');
  ok(!/\?\.|\?\?/.test(SRC.replace(/\/\/.*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''")), 'ES2019 only (no ?. / ??)');
}

// ---- 5. wiring
const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
const sw = fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8');
const index = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
ok(/faultlog: \{pages: \['faults'\], kinds: \[\]\}/.test(app), 'app.js MODULES declares faultlog with the page faults');
ok(/setTimeout\(\(\) => \{ loadModule\('faultlog'\)\.catch\(\(\) => \{\}\); \}, 9000\);/.test(app), 'app.js loads the fault log once the app is idle, failure ignored');
ok(app.indexOf("loadModule('faultlog')") > app.indexOf('TNSafe.booted();'), 'the load comes after booted() (it can never count towards safe mode)');
ok(/'#\/faults'/.test(app), 'Settings > App links to #/faults');
ok(/'faultlog\.js'/.test(/const MODULES = \[([\s\S]*?)\];/.exec(sw)[1]), 'sw.js caches faultlog.js (tolerant list)');
ok(!/faultlog\.js/.test(index), 'index.html does not load faultlog.js at start-up');
ok(/\['hp_faults', '#\/faults'\]/.test(fs.readFileSync(path.join(WEB, 'help.js'), 'utf8')), 'the help centre links to the fault log');
ok(/\| `faultlog` \| `faultlog\.js` \|/.test(fs.readFileSync(path.join(WEB, 'MODULES.md'), 'utf8')), 'MODULES.md lists faultlog');
ok(/'t_faultlog'/.test(fs.readFileSync(path.join(__dirname, 'run_web_tests.py'), 'utf8')), 'run_web_tests.py runs this test');
ok(!/LOCAL_ONLY_RX|bn_/.test(F.FL_KEY) && !/^(bn_|tn_)/.test(F.FL_KEY), 'transfer.js / sync cannot pick the key up');
// texts: he / en / ru with the same keys, every key the page uses exists, every kind has a label
let I = null;
{
  const at = SRC.indexOf('TN.i18n.add(') + 'TN.i18n.add('.length;
  let depth = 0, end = at;
  for (; end < SRC.length; end++) { if (SRC[end] === '{') depth++; else if (SRC[end] === '}' && --depth === 0) break; }
  I = Function('return (' + SRC.slice(at, end + 1) + ')')();
  eq(Object.keys(I.en).sort(), Object.keys(I.he).sort(), 'en has every he string');
  eq(Object.keys(I.ru).sort(), Object.keys(I.he).sort(), 'ru has every he string');
  for (const l of ['he', 'en', 'ru']) ok(Object.values(I[l]).every((v) => typeof v === 'string' && v.trim().length > 0), l + ': no empty string');
  ok(/[֐-׿]/.test(I.he.fl_title) && /[Ѐ-ӿ]/.test(I.ru.fl_title) && /^[\x20-\x7e]+$/.test(I.en.fl_title), 'each language is in its own script');
  const used = new Set((SRC.match(/t\('(fl_\w+)'/g) || []).map((x) => x.slice(3, -1)));
  for (const k of used) if (!/_$/.test(k)) ok(k in I.he, 'the text ' + k + ' is defined');
  for (const k of F.KINDS) ok(('fl_k_' + k) in I.he, 'the kind ' + k + ' has a label');
  for (const k of Object.keys(I.he)) ok(used.has(k) || /^fl_k_/.test(k), 'the text ' + k + ' is used');
}

// ---- the page under a tiny fake DOM (the browser half of the file)
function fakeDom() {
  function El(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.attrs = {}; this.style = {}; this.className = ''; this.hidden = false; this.isConnected = true; this._text = ''; }
  El.prototype.append = function () { for (const c of arguments) this.children.push(c); };
  El.prototype.setAttribute = function (k, v) { this.attrs[k] = v; };
  El.prototype.remove = function () {};
  El.prototype.click = function () { if (this.onclick) return this.onclick(); };
  Object.defineProperty(El.prototype, 'textContent', {get() { return this._text + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(' '); }, set(v) { this._text = String(v); this.children = []; }});
  const all = (e, out) => { out.push(e); for (const c of e.children) if (c && c.children) all(c, out); return out; };
  const doc = {head: new El('head'), body: new El('body'), createElement: (t) => new El(t), createTextNode: (s) => String(s), getElementById: () => null};
  return {El, doc, all};
}
function browser(o) {
  o = o || {};
  const dom = fakeDom(), view = new dom.El('main'), pages = {}, toasts = [], copied = [], texts = {};
  const ls = o.ls || storage();
  const TN = {version: '9.4.8', kv: o.kv, i18n: {add(t) { Object.assign(texts, t.he); }, has: (k) => k in texts},
    t: (k, ...a) => { let i = 0; return String(texts[k] || k).replace(/%s/g, () => a[i++]); },
    registerPage(k, fn) { if (o.badRegister) throw new Error('registerPage broke'); pages[k] = fn; },
    page() {}, view: () => view, lang: () => 'he', fmtNum: (n) => String(n), fmtDate: (d) => new Date(d).toISOString(),
    button(cls, label, fn) { const b = new dom.El('button'); b.className = cls; b.textContent = label; b.onclick = fn; return b; },
    state(box, s) { box.textContent = s.title + ' ' + s.text; }, copy: (x) => { copied.push(x); }, toast: (x) => { toasts.push(x); }, confirm: async () => true};
  const safe = S.make({ls: storage(), ss: storage(), version: '9.4.8', origin: 'https://site.example'});
  const win = {TN: o.noTN ? undefined : TN, TNSafe: Object.assign({}, safe), TNPerf: null, document: dom.doc, location: {hash: '#/home'}, WEB_VERSION: '9.4.8',
    addEventListener() {}, setTimeout, clearTimeout, URL, Blob: global.Blob, Date, JSON, Math, Promise, console};
  Object.defineProperty(win, 'localStorage', {get() { if (o.noStorage) throw new Error('SecurityError'); return ls; }});
  win.self = win;
  let threw = null;
  try { vm.runInNewContext(SRC, win, {filename: 'faultlog.js'}); } catch (e) { threw = e; }
  return {win, TN, view, pages, toasts, copied, dom, ls, threw};
}
(async () => {
  {
    const b = browser();
    ok(!b.threw && b.win.TNFaults && typeof b.pages.faults === 'function', 'in the page: TNFaults exists and #/faults is registered');
    b.win.TNSafe.capture('error', {message: 'Uncaught ReferenceError: q is not defined', filename: 'https://site.example/web/hub.js', lineno: 4});
    b.win.TNSafe.capture('error', {message: 'Uncaught ReferenceError: q is not defined', filename: 'https://site.example/web/hub.js', lineno: 4});
    ok(b.win.TNFaults.note('player', 'stalled on https://cdn.example/x.mp4?sig=1234567'), 'TNFaults.note takes a line from a module');
    eq(b.win.TNFaults.list().map((e) => e.k + ' x' + e.n), ['error x2', 'player x1'], 'a live window error reaches the log, repeats counted');
    b.win.TNFaults.flush();
    ok(JSON.parse(b.ls.getItem(F.FL_KEY)).list.length === 2 && b.ls.getItem(F.FL_KEY).indexOf('sig=') < 0, 'kept in localStorage, redacted');
    b.pages.faults();
    const txt = b.view.textContent;
    ok(txt.indexOf('q is not defined') >= 0 && txt.indexOf('2 פעמים') >= 0 && txt.indexOf('נגן') >= 0, 'the page lists the faults with kind and count (Hebrew)');
    const btns = b.dom.all(b.view, []).filter((e) => e.tag === 'button');
    eq(btns.length, 3, 'copy, export, clear');
    btns[0].click();
    ok(b.copied.length === 1 && /^TeleNova fault log/.test(b.copied[0]) && b.copied[0].indexOf('sig=') < 0, 'copy gives the export text');
    await btns[2].click();
    eq(b.win.TNFaults.count(), 0, 'clear (after the confirmation) empties the log');
    ok(b.dom.all(b.view, []).some((e) => e.tag === 'a' && e.href === '#/devcheck'), 'the page links to the device check');
  }
  {
    // TN.kv: declared as the first key to evict, raw name, with a cap
    const defs = {}, raw = {};
    const b = browser({kv: {def(k, d) { defs[k] = d; }, setRaw(k, s) { raw[k] = s; }}});
    b.win.TNFaults.note('report', 'kv line'); b.win.TNFaults.flush();
    eq([defs[F.FL_KEY].raw, defs[F.FL_KEY].evictPrio, defs[F.FL_KEY].owner], [true, 0, 'faultlog'], 'TN.kv: raw key, first to evict');
    ok(JSON.parse(raw[F.FL_KEY]).list.length === 1, 'TN.kv.setRaw writes the log');
    const b2 = browser({kv: {def() {}, setRaw() { const e = new Error('QUOTA'); e.code = 'QUOTA'; throw e; }}});
    let threw = false;
    try { b2.win.TNFaults.note('report', 'x'); b2.win.TNFaults.flush(); } catch (e) { threw = true; }
    ok(!threw && b2.win.TNFaults.count() === 1, 'a full disk through TN.kv: no throw, the log stays in memory');
  }
  for (const [name, o] of [['a blocked localStorage', {noStorage: true}], ['a registerPage that throws', {badRegister: true}], ['no app object at all', {noTN: true}]]) {
    const b = browser(o);
    let threw = b.threw;
    try { if (b.win.TNFaults) { b.win.TNFaults.note('error', 'x'); b.win.TNFaults.list(); b.win.TNFaults.text(); b.win.TNFaults.clear(); b.win.TNFaults.flush(); } } catch (e) { threw = e; }
    ok(!threw, 'failure-proof with ' + name);
    ok(!!b.win.TNFaults, 'the log still works in memory with ' + name);
  }
  {
    // a page whose helpers throw draws nothing more, and throws nothing
    const b = browser();
    b.TN.button = () => { throw new Error('button broke'); };
    let threw = false;
    try { b.pages.faults(); } catch (e) { threw = true; }
    ok(!threw, 'the page itself never throws');
  }
  {
    // RD start: a failed or slow Real-Debrid start leaves the time of each stage and its code; a quick one leaves nothing
    let c = 0;
    const pf = P.make({now: () => c, wall: () => 5000 + c, load: () => [], save: () => {}}), ls = storage(), ring = ringOn(ls);
    const run = (how, end) => { pf.begin('link', {title: 'Secret Film', host: 'https://torrentio.strem.fun/realdebrid=ABCDEFGHIJ0123456789ABCDEFGHIJ/x'}); c += 3100; pf.mark('rd_again', 'timeout'); c += 1000; pf.mark('rd', {x: 'notcached'}); c += how; pf.mark('rd2', {x: 'ok'}); pf.mark('src_set', 'sgp1'); if (end === 'playing') pf.mark('playing'); pf.end(end); c += 1000; };
    run(500, 'playing'); run(9000, 'playing'); run(500, 'error');
    F.importPerf(ring, pf.last(20).reverse());
    const l = ring.list().map((e) => e.m);
    eq(l.length, 2, 'two lines: the slow one and the failed one');
    eq(l[0], 'RD start slow after 13.1s: rd_again 3.1(timeout), rd 4.1(notcached), rd2 13.1(ok), src_set 13.1(sgp1), playing 13.1', 'every stage with its time and code');
    ok(/^RD start failed after 4\.6s/.test(l[1]), 'the failed one');
    ok(!/Secret|ABCDEF|torrentio/.test(l.join()), 'no title, no token, no address');
  }
  done('t_faultlog');
})();
