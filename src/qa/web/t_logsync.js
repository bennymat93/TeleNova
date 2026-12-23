'use strict';
// node src/qa/web/t_logsync.js - 23/12 (owner): the fault log and the remote log saved as a file, and copied by
// themselves to his Google Drive (one file per device per log, written over in place) and, when turned on, once a day
// to Telegram Saved Messages (web/logsync.js, web/gdrive.js putLog).
//   1. pure: file names, device names, scrub (no query / token / key=value secret / long opaque run), the header,
//      the signature, the schedule (2 min debounce, 10 min gap, a burst, a video start), the once-a-day rule
//   2. the engine with mocks: Drive written over by the kept id, unchanged = nothing sent, signed out / Data Saver /
//      a video start = nothing, a page opened = at once; Telegram off by default, once a day, only when changed,
//      the day before's message removed, through TG.line 'sync'
//   3. web/gdrive.js putLog against a mock Drive (fetch): PATCH by id; a deleted / binned file -> found by name or made
//      again in BN Stream/logs; signed out; offline
//   4. the page instance: Save as a file on the Android app (TNShell.save), a browser / the Apple apps (a[download]
//      on a Blob), an engine without a[download] (share sheet, else copy); the Settings row
//   5. wiring and texts: he / en / ru, app.js / sw.js / MODULES.md, faultlog.js still sends nothing
// Ends with "t_logsync OK".
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
const L = require(path.join(WEB, 'logsync.js'));
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const norm = (v) => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);          // (objects made inside a vm context)
const eq = (a, b, m) => { assert.deepStrictEqual(norm(a), norm(b), m); n++; };
const MIN = 60000;
const NOON = new Date(2026, 11, 23, 12, 34, 0).getTime();      // local time (the names and the day are local)

(async () => {
  // ================================================================ 1. pure
  eq(L.DRIVE_DEFAULT, true, 'Drive copy on by default');
  eq(L.TG_DEFAULT, true, 'Telegram copy on by default (owner 23/12: both Drive and Telegram)');
  eq([L.DEBOUNCE, L.GAP, L.PLAY_QUIET], [2 * MIN, 10 * MIN, 30000], '2 min debounce, 10 min gap, 30 s video start');
  ok(/^const DRIVE_DEFAULT = (true|false);/m.test(rd('logsync.js').replace(/^\s+/gm, '')) && /^const TG_DEFAULT = (true|false);/m.test(rd('logsync.js').replace(/^\s+/gm, '')), 'each default is one constant');
  eq(L.cleanName('Mi Box S / 4K: "x"'), 'Mi-Box-S-4K-x', 'a device name: no spaces, slashes, quotes or colons');
  eq(L.cleanName('הטלפון של בני'), 'הטלפון-של-בני', 'Hebrew letters stay');
  eq(L.cleanName('../../etc'), 'etc', 'no path');
  eq(L.kindOf('Mozilla/5.0 (Linux; Android 12; BRAVIA 4K) AppleWebKit'), 'android-tv', 'an Android TV');
  eq(L.kindOf('Mozilla/5.0 (Linux; Android 14; Pixel 8)'), 'android', 'an Android phone');
  eq(L.kindOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X)'), 'iphone', 'an iPhone');
  eq(L.kindOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'ipad', 'an iPad with the desktop user agent (touch points)');
  eq(L.kindOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0), 'mac', 'a Mac');
  eq(L.kindOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'windows', 'Windows');
  eq(L.kindOf('Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0)'), 'tv', 'a TV browser');
  eq(L.deviceName({id: 'ab12', given: 'BN Stream - Mi Box S', kind: 'android-tv'}), 'Mi-Box-S_ab12', 'the Android app\'s own device name, without "BN Stream - "');
  eq(L.deviceName({id: 'ab12', kind: 'iphone', app: true}), 'iphone-app_ab12', 'inside an app: kind-app');
  eq(L.deviceName({id: 'ab12', kind: 'windows'}), 'windows_ab12', 'a browser: the kind');
  ok(L.deviceName({id: 'x1y2', kind: 'android'}) !== L.deviceName({id: 'k9k9', kind: 'android'}), 'two phones of one kind never share a file');
  const fn = L.fileName('faults', 'Mi-Box-S_ab12', NOON), fr = L.fileName('remote', 'iphone-app_ab12', NOON);
  eq(fn, 'telenova_faults_Mi-Box-S_ab12_2026-12-23_1234.txt', 'fault log file name');
  eq(fr, 'telenova_remote_iphone-app_ab12_2026-12-23_1234.txt', 'remote log file name');
  ok(/^telenova_(faults|remote)_[^\\/:*?"<>|\s]+_\d{4}-\d\d-\d\d_\d{4}\.txt$/.test(L.fileName('remote', 'a b/c:d', NOON)), 'a safe file name whatever the device');
  eq([L.driveName('faults', 'Mi-Box-S_ab12'), L.driveName('remote', 'Mi-Box-S_ab12')], ['faults_Mi-Box-S_ab12.txt', 'remote_Mi-Box-S_ab12.txt'], 'one Drive file per device per log');
  // scrub
  const dirty = [
    'load failed https://user:pw@cdn.example.com/v/movie.mp4?token=abc123&sig=zzz#t=10 (x)',
    'GET https://api.real-debrid.com/rest/1.0/unrestrict/link?auth_token=SECRETSECRET',
    '{"type":"key","key":"ArrowUp","code":"ArrowUp","keyCode":38,"target":"input#q.search[text]"}',
    'Authorization: Bearer ya29.a0AfH6SMBx1234567890abcdefghijklmnop', 'api_key=AIzaSyA1234567890abcdefghijklmnopqrstu',
    '"access_token":"tok123456"', 'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sflKxwRJSMeKKF2QT4fw', 'bot 123456789:AAH-abcdefghijklmnopqrstuvwxyz012345',
    'opaque 4f8b2c9d1e7a6b3c5d8e9f0a1b2c3d4e5f6a7b8c9d0e mixed', 'magnet:?xt=urn:btih:abcdef1234567890', 'session=1BVtsOK8Bu7xyz', 'password: hunter2', 'plain words stay: נגן 1080p ArrowDown',
  ].join('\n');
  const clean = L.scrub(dirty).split('\n');
  eq(clean[0], 'load failed https://cdn.example.com/v/movie.mp4 (x)', 'an address keeps scheme, host and path (no user, query, fragment)');
  eq(clean[1], 'GET https://api.real-debrid.com/rest/1.0/unrestrict/link', 'a token in the query goes with the query');
  eq(clean[2], dirty.split('\n')[2], 'the remote log\'s "key":"ArrowUp" / keyCode stay as they are');
  ok(!/ya29|1234567890abc/.test(clean[3]) && /\*\*\*/.test(clean[3]), 'a bearer token goes: ' + clean[3]);
  ok(!/AIza/.test(clean[4]), 'key=value goes: ' + clean[4]);
  ok(!/tok123456/.test(clean[5]), '"access_token":"..." goes: ' + clean[5]);
  ok(!/eyJ/.test(clean[6]), 'a JWT goes');
  ok(!/AAH-/.test(clean[7]), 'a bot token goes');
  ok(!/4f8b2c9d1e7a6b3c5d8e/.test(clean[8]) && /mixed$/.test(clean[8]), 'a long opaque run goes');
  eq(clean[9], 'magnet:***', 'a magnet link goes');
  ok(!/1BVts/.test(clean[10]) && !/hunter2/.test(clean[11]), 'session= / password: go');
  eq(clean[12], 'plain words stay: נגן 1080p ArrowDown', 'plain text stays');
  const w = L.wrap('faults', 'Mi-Box-S_ab12', NOON, 'line one\nhttps://x.example/a?k=1');
  ok(/^BN Stream fault log \| device Mi-Box-S_ab12 \| saved 2026-12-23 12:34 \(UTC[+-]\d\d:\d\d\)\nline one\nhttps:\/\/x\.example\/a\n$/.test(w), 'the saved text: a header line, then the scrubbed log: ' + JSON.stringify(w));
  ok(L.wrap('remote', 'd', NOON, 'x'.repeat(L.MAX_CHARS + 50)).length < L.MAX_CHARS + 200, 'a text is cut at MAX_CHARS');
  ok(L.sig('a') !== L.sig('b') && L.sig('abc') === L.sig('abc'), 'the signature');
  eq(L.sigOf('head1 12:00\nhead2\nbody'), L.sigOf('head1 12:05\nhead2 other\nbody'), 'the signature ignores the two header lines (the export time)');
  // the schedule
  eq(L.due({at: 0}), L.GAP, 'nothing happened: looked at GAP after the last look');
  eq(L.due({at: NOON}), NOON + L.GAP, 'GAP after the last look');
  eq(L.due({at: 0, ev: NOON, first: NOON}), NOON + L.DEBOUNCE, 'a new fault: 2 min later');
  eq(L.due({at: NOON - 3 * MIN, ev: NOON, first: NOON}), NOON + 7 * MIN, 'never sooner than GAP after the last copy');
  eq(L.due({at: 0, ev: NOON + 9.5 * MIN, first: NOON}), NOON + L.GAP, 'a burst cannot hold the copy back past GAP after its first fault');
  eq(L.afterPlay(NOON, NOON, {start: NOON - 10000}), NOON + 20000, 'a video started 10 s ago: 20 s later');
  eq(L.afterPlay(NOON, NOON, {start: NOON - 60000}), NOON, 'a video playing for a minute: no wait');
  eq(L.afterPlay(NOON, NOON, {waiting: true}), NOON + L.PLAY_QUIET, 'a video waiting for data: later');
  ok(L.tgDue(null, 's1', NOON) && !L.tgDue({day: L.dayOf(NOON), sig: 's0'}, 's1', NOON) && !L.tgDue({day: '2026-12-22', sig: 's1'}, 's1', NOON) && L.tgDue({day: '2026-12-22', sig: 's0'}, 's1', NOON),
    'Telegram: once a day, only when it changed');

  // ================================================================ 2. the engine with mocks
  function mem() { const m = new Map(); return {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m}; }
  function rig(o) {
    o = o || {};
    const clock = {t: o.t || NOON}, store = o.store || mem(), timers = [], puts = [], sent = [], deleted = [], lines = [];
    const texts = {faults: 'TeleNova fault log (from this device)\napp 11 | time | entries 1\nerror x1 a', remote: 'BN Stream remote log | web\nUA: x\n== LOG (1) =='};
    const D = {async putLog(name, text, id) { puts.push({name, text, id}); return o.drive ? o.drive(name, text, id) : {ok: true, id: id || 'NEW' + puts.length, how: id ? 'update' : 'new'}; }};
    let msgId = 100;
    const client = {async sendFile(peer, a) { sent.push({peer, name: a.file.name, caption: a.caption, size: a.file.size, doc: a.forceDocument, text: Buffer.from(a.file.buf).toString('utf8')}); return {id: ++msgId}; },
      async deleteMessages(peer, ids, x) { deleted.push({peer, ids, revoke: x && x.revoke}); }};
    const T = {connected: () => o.tgOn !== false, client: async () => client, line: (fn, x) => { lines.push(x && x.cls); return fn(); }};
    const gram = {Buffer, CustomFile: function (name, size, p, buf) { this.name = name; this.size = size; this.buf = buf; }};
    const E = L.make({store, now: () => clock.t, random: () => 0.5, kind: {ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)', app: true}, given: async () => o.given || '',
      text: async (k) => texts[k], drive: async () => (o.noDrive ? null : D), tg: () => (o.noTg ? null : T), gram: () => gram, play: () => o.play || {}, saveData: () => !!o.saveData,
      signedIn: () => o.signedIn !== false, setTimeout: (f, ms) => { timers.push({f, ms}); return timers.length; }, clearTimeout() {}});
    return {E, clock, store, timers, puts, sent, deleted, lines, texts, rec: () => JSON.parse(store.getItem(L.KEY) || '{}')};
  }
  { // Drive: a new file, then written over by the kept id; nothing sent when nothing changed (Telegram not signed in here)
    const R = rig({noTg: true});
    await R.E.ready;
    const dev = R.E.device();
    ok(/^android-app_[a-z0-9]{4}$/.test(dev), 'the device name: ' + dev);
    let res = await R.E.run();
    eq(R.puts.map((p) => [p.name, p.id]), [['faults_' + dev + '.txt', ''], ['remote_' + dev + '.txt', '']], 'first copy: one file per log, no id yet');
    ok(/^BN Stream fault log \| device /.test(R.puts[0].text) && /error x1 a/.test(R.puts[0].text), 'the Drive file is the wrapped, scrubbed log');
    eq([res.faults.drive, res.remote.drive], ['new', 'new'], 'made');
    eq([R.rec().d.faults.id, R.rec().d.remote.id], ['NEW1', 'NEW2'], 'the file ids are kept on this device');
    R.clock.t += 11 * MIN;
    res = await R.E._round(null, false);
    eq(R.puts.length, 2, 'nothing changed: nothing is sent');
    R.texts.faults += '\nerror x1 b';
    R.clock.t += 11 * MIN;
    await R.E._round(null, false);
    eq(R.puts.slice(2).map((p) => [p.name, p.id]), [['faults_' + dev + '.txt', 'NEW1']], 'a changed log: written over by its kept id (same file)');
    eq(R.lines, [], 'Telegram not signed in: nothing sent there');
    eq(R.sent.length, 0, 'no Telegram message');
  }
  { // the schedule: a fault -> 2 min later; GAP since the last copy holds; a video start waits
    const R = rig();
    await R.E.ready;
    await R.E.run();                                        // a copy now (as a page open does)
    const n0 = R.puts.length;
    R.texts.faults += '\nnew fault';
    R.clock.t += 1 * MIN;
    R.E.note('faults');
    await R.E._round(null, false);
    eq(R.puts.length, n0, 'a fault 1 min after a copy: not yet (GAP)');
    R.clock.t += 9.5 * MIN;
    await R.E._round(null, false);
    eq(R.puts.length, n0 + 1, 'GAP after the last copy: the new fault goes');
    R.texts.faults += '\nanother';
    R.clock.t += 20 * MIN;
    R.E.note('faults');
    await R.E._round(null, false);
    eq(R.puts.length, n0 + 1, 'a fault right now: waits the 2 min debounce');
    R.clock.t += 2 * MIN;
    await R.E._round(null, false);
    eq(R.puts.length, n0 + 2, '2 min later: copied');
    const last = R.timers[R.timers.length - 1];
    ok(last && last.ms >= 1000 && last.ms <= 2 * L.GAP, 'a timer is set for the next look (' + (last && last.ms) + ' ms)');
  }
  { // a video start, Data Saver, signed out
    const P = rig({play: {start: NOON - 5000}});
    await P.E.ready;
    P.clock.t = NOON + 20 * MIN;
    P.E._pend.faults.ev = 0;
    const p2 = rig({play: {start: NOON + 20 * MIN - 5000}, t: NOON + 20 * MIN});
    await p2.E.ready;
    await p2.E._round(null, false);
    eq(p2.puts.length, 0, 'a video started 5 s ago: nothing is copied');
    const S = rig({saveData: true});
    eq((await S.E.run()).skipped, 'saveData', 'Data Saver: nothing');
    eq(S.puts.length, 0, 'Data Saver: no upload');
    const O = rig({signedIn: false, noTg: true});
    eq((await O.E.run()).skipped, 'off', 'not signed in to Drive, no Telegram: nothing');
    eq(O.puts.length, 0, 'signed out: no upload');
    const N = rig({noTg: true});
    N.E.set('drive', false);
    eq((await N.E.run()).skipped, 'off', 'Drive turned off on this device: nothing');
    eq(N.rec().drive, false, 'the choice is kept on this device');
  }
  { // Drive refused (signed out meanwhile / offline): the next look tries again
    let first = true;
    const R = rig({drive: (name, text, id) => { if (first) { first = false; return {ok: false, why: 'offline'}; } return {ok: true, id: 'ID9', how: 'new'}; }});
    await R.E.ready;
    const r1 = await R.E.run('faults');
    eq(r1.faults.drive, 'offline', 'offline: reported, nothing kept');
    ok(!R.rec().d.faults.sig, 'the signature is not kept: the next look copies it');
    R.clock.t += 11 * MIN;
    await R.E._round('faults', false);
    eq(R.rec().d.faults.id, 'ID9', 'the next look copies it');
  }
  { // a log page opened: at once (when the last look is older than a minute)
    const R = rig();
    await R.E.ready;
    await R.E.opened('remote');
    eq(R.puts.map((p) => p.name.split('_')[0]), ['remote'], 'the remote log page opened: its log is copied at once');
    R.texts.remote += '\nmore';
    R.clock.t += 20000;
    eq(await R.E.opened('remote'), null, 'opened again 20 s later: no second copy');
  }
  { // Telegram: off by default; on -> once a day, only when changed, the day before's message removed, through TG.line
    const R = rig();
    await R.E.ready;
    R.E.set('tg', true);
    await R.E.run();
    eq(R.sent.length, 2, 'Telegram on: both logs sent');
    ok(R.sent.every((s) => s.peer === 'me' && s.doc === true && /^telenova_(faults|remote)_android-app_[a-z0-9]{4}_2026-12-23_1234\.txt$/.test(s.name)), 'to Saved Messages, as documents, named like the saved file');
    ok(/^#BNStreamLog fault log \| android-app_[a-z0-9]{4} \| 2026-12-23$/.test(R.sent[0].caption), 'a short caption: ' + R.sent[0].caption);
    ok(/^BN Stream fault log \| device/.test(R.sent[0].text), 'the document is the wrapped log');
    eq(R.lines, ['sync', 'sync'], 'through the Telegram line, class sync');
    R.texts.faults += '\nlater the same day';
    R.clock.t += 3 * 3600000;
    await R.E.run();
    eq(R.sent.length, 2, 'changed the same day: not sent again');
    R.clock.t = new Date(2026, 11, 24, 9, 0).getTime();
    await R.E.run();
    eq(R.sent.map((s) => s.name.split('_')[1]), ['faults', 'remote', 'faults'], 'the next day: only the log that changed');
    eq(R.deleted, [{peer: 'me', ids: [101], revoke: true}], 'the day before\'s message of that log is removed');
    R.clock.t += 86400000;
    await R.E.run();
    eq(R.sent.length, 3, 'unchanged the day after: nothing');
    const X = rig({tgOn: false});
    await X.E.ready;
    X.E.set('tg', true); X.E.set('drive', false);
    eq((await X.E.run()).skipped, 'off', 'Telegram on but this device is not connected: nothing (tg.js is never connected for this)');
  }

  // ================================================================ 3. gdrive.js putLog against a mock Drive
  function drivePage(o) {
    o = o || {};
    const ls = new Map(Object.entries(o.ls || {})), ss = new Map(Object.entries(o.ss || {})), calls = [];
    const store = (m) => ({getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k)});
    const files = o.files || {};       // id -> {name, parent, trashed, text}
    let nid = 0;
    const reply = (status, j) => ({status, ok: status >= 200 && status < 300, json: async () => j, text: async () => JSON.stringify(j), headers: {get: () => null}});
    const fetch = async (url, init) => {
      url = String(url); init = init || {};
      const m = init.method || 'GET';
      if (o.offline) throw new TypeError('Failed to fetch');
      const auth = init.headers && init.headers.Authorization;
      calls.push({m, url: url.split('?')[0], q: url.split('?')[1] || '', auth: !!auth, type: init.headers && init.headers['Content-Type'], body: init.body});
      let mm = /\/upload\/drive\/v3\/files\/([^?]+)\?uploadType=media/.exec(url);
      if (mm && m === 'PATCH') {
        const f = files[decodeURIComponent(mm[1])];
        if (!f) return reply(404, {error: {code: 404}});
        f.text = await init.body.text(); f.writes = (f.writes || 0) + 1;
        return reply(200, {id: decodeURIComponent(mm[1]), trashed: !!f.trashed});
      }
      if (/\/upload\/drive\/v3\/files\?uploadType=multipart/.test(url) && m === 'POST') {
        const meta = JSON.parse(await init.body.get('metadata').text()), id = 'newFile' + (++nid) + 'xyz';
        files[id] = {name: meta.name, parent: meta.parents[0], text: await init.body.get('file').text()};
        return reply(200, {id});
      }
      if (/\/drive\/v3\/files$/.test(url.split('?')[0]) && m === 'POST') {        // a new folder
        const meta = JSON.parse(init.body), id = 'folder' + (++nid) + 'xyz';
        files[id] = {name: meta.name, parent: meta.parents[0], folder: true};
        return reply(200, {id});
      }
      if (/\/drive\/v3\/files$/.test(url.split('?')[0]) && m === 'GET') {
        const q = new URLSearchParams(url.split('?')[1]).get('q');
        const parent = /'([^']+)' in parents/.exec(q)[1], name = (/name='([^']+)'/.exec(q) || [])[1], folders = /mimeType='application\/vnd\.google-apps\.folder'/.test(q);
        const out = Object.keys(files).filter((id) => files[id].parent === parent && !files[id].trashed && (!name || files[id].name === name) && (!folders || files[id].folder)).map((id) => ({id, name: files[id].name}));
        return reply(200, {files: out});
      }
      return reply(500, {});
    };
    const TN = {i18n: {add() {}}, t: (k) => k, settings: {get: (k, d) => d, set() {}, helper: () => ''}, registerProvider() {}, registerPage() {}, emit() {}, put() {}, get: () => 0, load: async () => {}, store: {users: () => []}};
    const win = {TN, fetch, localStorage: store(ls), sessionStorage: store(ss), crypto: require('crypto').webcrypto, URL, URLSearchParams, TextDecoder, TextEncoder, Blob, FormData,
      AbortController, setTimeout: (f) => setImmediate(f), clearTimeout() {}, setInterval: () => 0, clearInterval() {}, navigator: {onLine: !o.offline},
      location: {origin: 'https://bennymat93.github.io', href: 'https://bennymat93.github.io/TeleNova/web/#/home', hash: '#/home'},
      document: {documentElement: {getAttribute: () => '', className: ''}}, open: () => null, addEventListener() {}, removeEventListener() {},
      console, Promise, Date, JSON, Math, Object, Array, String, Number, RegExp, Error, Uint8Array, TypeError};
    win.self = win; win.window = win;
    vm.runInNewContext(rd('gdrive.js'), win);
    return {core: win.TNGdrive, calls, files};
  }
  const TOKEN = JSON.stringify({token: 'ya29.' + 'a'.repeat(60), until: Date.now() + 3600000});
  {
    const base = {rootDir01: {name: 'BN Stream', parent: 'root', folder: true}, logsDir01: {name: 'logs', parent: 'rootDir01', folder: true}, File0001AB: {name: 'faults_dev_ab12.txt', parent: 'logsDir01', text: 'old'}};
    const P = drivePage({ss: {tn_gd: TOKEN}, files: base});
    ok(typeof P.core.putLog === 'function', 'gdrive.js offers putLog');
    let a = await P.core.putLog('faults_dev_ab12.txt', 'NEW TEXT', 'File0001AB');
    eq(a, {ok: true, id: 'File0001AB', how: 'update'}, 'the kept id: written over in place');
    eq([P.files.File0001AB.text, P.files.File0001AB.writes], ['NEW TEXT', 1], 'the same file holds the new text');
    eq(P.calls.map((c) => c.m + ' ' + c.url.replace('https://www.googleapis.com', '')), ['PATCH /upload/drive/v3/files/File0001AB'], 'one request: no search, no new file');
    ok(P.calls[0].auth && /^text\/plain/.test(P.calls[0].type), 'the token in the header only; plain text');
    ok(!/ya29/.test(P.calls[0].url + P.calls[0].q), 'never a token in an address');
    // no id kept (a cleared device): found by name in BN Stream/logs, written over
    a = await P.core.putLog('faults_dev_ab12.txt', 'AGAIN', '');
    eq(a, {ok: true, id: 'File0001AB', how: 'found'}, 'no id: the file of that name in BN Stream/logs');
    eq(Object.keys(P.files).length, 3, 'no second file');
    // the kept id was deleted on Drive: made again in logs
    a = await P.core.putLog('remote_dev_ab12.txt', 'R', 'Gone0001AB');
    eq([a.ok, a.how], [true, 'new'], 'a deleted file: made again');
    eq([P.files[a.id].name, P.files[a.id].parent, P.files[a.id].text], ['remote_dev_ab12.txt', 'logsDir01', 'R'], 'in BN Stream/logs, with the text');
    // a file in the bin: a new one (the viewer threw it away)
    P.files.File0001AB.trashed = true;
    a = await P.core.putLog('faults_dev_ab12.txt', 'X', 'File0001AB');
    ok(a.ok && a.how === 'new' && a.id !== 'File0001AB', 'a binned file: a new one');
    eq((await P.core.putLog('bad/name.txt', 'x', '')).ok, false, 'a name with a slash is refused');
  }
  {
    const P = drivePage({ss: {tn_gd: TOKEN}, files: {}});
    const a = await P.core.putLog('faults_d_x.txt', 'T', '');
    ok(a.ok && a.how === 'new', 'an empty Drive: the folders and the file are made');
    const names = Object.values(P.files).map((f) => f.name).sort();
    eq(names, ['BN Stream', 'faults_d_x.txt', 'logs'], 'BN Stream/logs/faults_d_x.txt');
    eq((await drivePage({}).core.putLog('a.txt', 'x', '')), {ok: false, why: 'signed_out'}, 'signed out: nothing sent');
    eq((await drivePage({ss: {tn_gd: TOKEN}, offline: true}).core.putLog('a.txt', 'x', '')), {ok: false, why: 'offline'}, 'offline');
  }

  // ================================================================ 4. the page instance (saving a file on each device)
  function pageRig(o) {
    o = o || {};
    const toasts = [], copied = [], clicks = [], made = [], shared = [];
    const body = {append: (a) => { a.isConnected = true; }};
    const doc = {body, createElement: (t) => { const e = {tagName: String(t).toUpperCase(), style: {}, click() { clicks.push({href: this.href, download: this.download}); }, remove() {}, append() {}};
      if (t === 'a' && !o.noDownload) e.download = ''; return e; }, addEventListener() {}};
    const texts = {};
    const TN = {i18n: {add: (tb) => Object.assign(texts, tb.en)}, t: (k, a) => String(texts[k] || k).replace('%s', a), toast: (m, x) => toasts.push([m, x && x.kind]), copy: (s) => copied.push(s), lang: () => 'en', fmtDate: () => 'D',
      load: async () => {}, on() {}, net: {stats: () => ({stalled: false})}};
    const win = {TN, document: doc, navigator: Object.assign({userAgent: o.ua || 'Mozilla/5.0 (Windows NT 10.0)', maxTouchPoints: 0}, o.nav || {}), Blob, URL: {createObjectURL: (b) => { made.push(b); return 'blob:x/1'; }, revokeObjectURL() {}},
      localStorage: mem(), sessionStorage: mem(), setTimeout: () => 0, addEventListener() {}, JSON, Math, Date, Promise, Object, Array, String, Number, RegExp, Error, TextEncoder};
    if (o.TNShell) win.TNShell = o.TNShell;
    if (o.webkit) win.webkit = o.webkit;
    if (o.File) win.File = o.File;
    if (o.TNSafe) win.TNSafe = o.TNSafe;
    win.self = win;
    vm.runInNewContext(rd('logsync.js'), win);
    return {win, L: win.TNLogSync, toasts, copied, clicks, made, shared, texts};
  }
  {
    const B = pageRig();
    const how = await B.L.saveText('telenova_faults_windows_ab12_2026-12-23_1234.txt', 'TEXT');
    eq(how, 'download', 'a browser: a download');
    eq(B.clicks, [{href: 'blob:x/1', download: 'telenova_faults_windows_ab12_2026-12-23_1234.txt'}], 'a[download] on a Blob address, with the name');
    ok(B.made[0] instanceof Blob && /^text\/plain/.test(B.made[0].type), 'a plain-text Blob');
    eq(B.toasts, [['The file was saved: telenova_faults_windows_ab12_2026-12-23_1234.txt', 'ok']], 'the viewer is told the file name');
    ok(/^telenova_remote_windows_[a-z0-9]{4}_\d{4}-\d\d-\d\d_\d{4}\.txt$/.test(B.L.fileName('remote')), 'the page names files the same way: ' + B.L.fileName('remote'));
    await B.L.save('faults', 'line https://a.example/x?token=zz');
    ok(B.clicks.length === 2 && /^telenova_faults_/.test(B.clicks[1].download), 'save(kind): named and downloaded');
    ok(!/token=zz/.test(await B.made[1].text()) && /^BN Stream fault log \| device /.test(await B.made[1].text()), 'the saved file is scrubbed and has its header');
  }
  {
    const saves = [];
    const A = pageRig({ua: 'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K) BNStream/11', TNShell: {android: true, save: async (blob, name) => { saves.push([name, await blob.text()]); return true; }, remoteInfo: async () => ({name: 'BN Stream - Living room TV'})}});
    await new Promise((r) => setImmediate(r));
    eq(await A.L.saveText('n.txt', 'T'), 'app', 'the Android app: its own save (Downloads in its folder)');
    eq(saves, [['n.txt', 'T']], 'the whole text to TNShell.save');
    eq(A.clicks.length + A.toasts.length, 0, 'no page download and no page toast (the app says where the file went, with "Files")');
    ok(/^Living-room-TV_[a-z0-9]{4}$/.test(A.L.device()), 'the Android app\'s device name: ' + A.L.device());
    const failing = pageRig({TNShell: {android: true, save: async () => false}});
    eq(await failing.L.saveText('n.txt', 'T'), 'download', 'the app\'s save failed: the page\'s own download (shell.js hands it to the app again)');
    const I = pageRig({ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X)', webkit: {messageHandlers: {telenova: {postMessage() {}}}}});
    eq(await I.L.saveText('n.txt', 'T'), 'download', 'the iPhone / iPad / Mac apps: a[download] (WKDownload -> Files › BN Stream, or the save panel)');
    eq(I.toasts.length, 0, 'the Apple apps say where the file went themselves (no second message)');
    ok(/^iphone-app_/.test(I.L.device()), 'inside the iPhone app: iphone-app');
    const F = function (parts, name) { this.name = name; };
    const Sh = pageRig({noDownload: true, File: F, nav: {share: async (x) => { Sh.shared.push(x.files[0].name); }, canShare: () => true}});
    eq(await Sh.L.saveText('n.txt', 'T'), 'share', 'an engine without a[download]: the share sheet with the file');
    eq(Sh.shared, ['n.txt'], 'the file shared under its name');
    const W = pageRig({ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X)', File: F, nav: {standalone: true, share: async (x) => { W.shared.push(x.files[0].name); }, canShare: () => true}});
    eq(await W.L.saveText('n.txt', 'T'), 'share', 'the iPhone home-screen web app: the share sheet ("Save to Files"), not a blob preview');
    eq(W.clicks.length, 0, 'no a[download] there');
    const C = pageRig({noDownload: true});
    eq(await C.L.saveText('n.txt', 'T'), 'copy', 'no download, no share: the text is copied');
    eq(C.copied, ['T'], 'copied');
    const SM = pageRig({TNSafe: {safe: () => true}, ss: {}});
    SM.win.sessionStorage.setItem('tn_gd', JSON.stringify({until: Date.now() + 3600000}));
    eq(await SM.L.opened('faults'), null, 'safe mode: no automatic copy (a page there can still save a file)');
    eq(await SM.L.saveText('n.txt', 'T'), 'download', 'safe mode: Save as a file still works');
    // the Settings row: two switches, the texts
    const rows = [];
    const Z = pageRig();
    const row = Z.L.settingsRow({setRow: (label, help, ctl) => { rows.push({label, help, ctl}); return {label}; }, seg: (pairs, cur, pick, label) => ({pairs, cur, pick, label})});
    eq(rows[0].label, 'Log sync', 'the Settings row');
    ok(/Google Drive/.test(rows[0].help) && /sign in to Google Drive/.test(rows[0].help), 'not signed in to Drive: the row says so');
    ok(row && row.label === 'Log sync', 'the row is returned for Settings to place');
  }

  // ================================================================ 5. wiring and texts
  const src = rd('logsync.js');
  {
    const at = src.indexOf('TN.i18n.add({') + 'TN.i18n.add('.length;
    let depth = 0, end = at;
    for (; end < src.length; end++) { if (src[end] === '{') depth++; else if (src[end] === '}' && --depth === 0) break; }
    const T = Function('return (' + src.slice(at, end + 1) + ')')();
    eq(Object.keys(T), ['he', 'en', 'ru'], 'logsync.js: three languages');
    for (const l of ['he', 'ru']) eq(Object.keys(T[l]).sort(), Object.keys(T.en).sort(), 'logsync.js: the same keys in ' + l);
    for (const l of ['he', 'en', 'ru']) for (const k of Object.keys(T[l])) ok(typeof T[l][k] === 'string' && T[l][k].trim(), l + '.' + k + ' not empty');
    for (const k of Object.keys(T.en)) { const c = (s) => (s.match(/%s/g) || []).length; ok(c(T.he[k]) === c(T.en[k]) && c(T.ru[k]) === c(T.en[k]), k + ': %s count'); }
    ok(/[֐-׿]/.test(T.he.ls_title) && /[Ѐ-ӿ]/.test(T.ru.ls_title), 'each language in its own script');
    for (const m of src.matchAll(/\bt\('(ls_[a-z_]+)'/g)) ok(m[1] in T.en, 'the text ' + m[1] + ' exists');
    for (const k of Object.keys(T.en)) ok(new RegExp("t\\('" + k + "'").test(src), 'the text ' + k + ' is used');
  }
  for (const [f, k] of [['remotelog.js', 'rl_save'], ['faultlog.js', 'fl_export']]) {
    const s = rd(f);
    for (const l of ['he', 'en', 'ru']) ok(new RegExp('\\b' + l + ': \\{[^]*?\\b' + k + ": '").test(s), f + ': ' + k + ' in ' + l);
  }
  for (const f of ['faultlog.js', 'remotelog.js']) {
    const s = rd(f);
    ok(!/never sent anywhere|не отправляется|לא נשלח לשום מקום/.test(s.replace(/^\s*\/\/.*$/gm, '')), f + ': no text says "never sent" now that a copy may go to the owner\'s Drive');
  }
  const app = rd('app.js');
  ok(/logsync: \{pages: \[\], kinds: \[\]\}/.test(app), 'app.js: the module registry');
  ok(/if \(!SAFE\) setTimeout\(\(\) => \{ loadModule\('logsync'\)/.test(app), 'app.js: loaded after start, not in safe mode');
  ok(/L\.settingsRow\(\{setRow, seg\}\)/.test(app) && /dcRow\.after\(/.test(app), 'app.js: the Settings row under Device check');
  ok(/'logsync\.js'/.test(rd('sw.js')), 'sw.js caches it (works offline)');
  ok(/\| `logsync` \| `logsync\.js` \|/.test(rd('MODULES.md')), 'MODULES.md lists it');
  ok(!/logsync\.js/.test(rd('index.html')), 'not a start-up script');
  ok(/'t_logsync\.js'/.test(fs.readFileSync(path.join(__dirname, 'run_web_tests.py'), 'utf8')), 'run_web_tests.py runs this test');
  ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/.test(rd('faultlog.js').replace(/^\s*\/\/.*$/gm, '')), 'faultlog.js still sends nothing itself');
  ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon/.test(src.replace(/^\s*\/\/.*$/gm, '')), 'logsync.js talks to no server itself (only gdrive.js putLog and the Telegram client)');
  ok(/TNLogSync\.note\('faults'\)/.test(rd('faultlog.js')) && /TNLogSync\.note\('remote'\)/.test(rd('remotelog.js')), 'a new fault / warning tells logsync');
  ok(/TNLogSync\.opened\('faults'\)/.test(rd('faultlog.js')) && /TNLogSync\.opened\('remote'\)/.test(rd('remotelog.js')), 'opening a log page tells logsync');
  ok(/noSnap/.test(rd('remotelog.js')) && /full\(\{noSnap: true\}\)/.test(src), 'the automatic copy takes no session snapshot in the app\'s journal');
  ok(!/^(bn_|tn_)/.test(L.KEY), 'the key is outside bn_* / tn_*: never synced, transferred or backed up');
  ok(/forceDocument: true/.test(src) && /sendFile\('me'/.test(src) && /cls: 'sync'/.test(src), 'Telegram: a document to Saved Messages through the line');
  // the Android app saves a .txt in its Downloads folder and says so; the iPhone app saves a[download] blobs in Files
  const java = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova', 'Storage.java'), 'utf8');
  ok(/default: return DOWNLOADS;/.test(java), 'Android: a .txt goes to the app\'s Downloads folder');
  ok(/private void saved\(File f\)/.test(fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'io', 'github', 'bennymat93', 'telenova', 'MainActivity.java'), 'utf8')), 'Android: the app says where the file went');
  ok(/save: function \(blob, name\)/.test(fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'shell.js'), 'utf8')), 'Android: TNShell.save');
  const ios = fs.readFileSync(path.join(ROOT, 'ios-app', 'Sources', 'WebViewController.swift'), 'utf8');
  ok(/scheme == "blob"/.test(ios) && /private func saved\(_ url: URL\)/.test(ios) && /UIActivityViewController/.test(ios), 'iPhone / iPad: a blob download is saved in Files and offers the share sheet');
  ok(/NSSavePanel/.test(fs.readFileSync(path.join(ROOT, 'mac-app', 'Sources', 'MacWebController.swift'), 'utf8')), 'Mac: the save panel');
  console.log('t_logsync OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL', e && e.stack || e); process.exit(1); });
