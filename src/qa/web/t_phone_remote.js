// Phone remote, controller side (web/remote/remote.js Core, qr.js, i18n.js) and the agent's pure helpers:
// protocol messages against tests/remote/protocol_fixtures.json, pairing (hash, PIN, hello, QR), reconnect backoff,
// text sync decisions, pointer coalescing, gestures. Node only, no network.
const path = require('path'), fs = require('fs');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const C = require(path.join(WEB, 'remote', 'remote.js'));
const Q = require(path.join(WEB, 'remote', 'qr.js'));
const I = require(path.join(WEB, 'remote', 'i18n.js'));
const A = require(path.join(WEB, 'remote_agent.js'));
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL ' + m); } };

// --- fixtures: every controller message the spec names is one the controller knows, every key name is valid
const FIX = path.join(__dirname, '..', '..', '..', 'tests', 'remote', 'protocol_fixtures.json');
if (fs.existsSync(FIX)) {
  const f = JSON.parse(fs.readFileSync(FIX, 'utf8'));
  Object.values(f.controllerToHost || {}).forEach((m) => {
    ok(C.C2H.includes(m.t), 'controller message type known: ' + m.t);
    if (m.t === 'key') ok(C.keyMsg(m.k) && A.keyName(m.k), 'key name mapped: ' + m.k);
  });
  Object.values(f.hostToController || {}).forEach((m) => {
    if (m && m.t) ok(C.H2C.includes(m.t) || m.t === 'ack', 'host message type known: ' + m.t);
    if (m && m.t) ok(C.parseIn(JSON.stringify(m)).t === m.t, 'parseIn round trip ' + m.t);
  });
  if (f.qr) {
    const h = C.parseHash(f.qr.split('#')[1]);
    ok(h.p && h.p.length >= 16 && h.n, 'fixture QR hash parsed');
  }
} else console.log('(no tests/remote/protocol_fixtures.json yet: fixture checks skipped)');

// --- every key of the protocol reaches a DOM key name the app handles
C.KEYS.forEach((k) => ok(A.keyName(k), 'agent maps key ' + k));
ok(A.keyName('Back') === 'GoBack' && A.keyName('PlayPause') === 'MediaPlayPause' && A.keyName('nope') === '', 'key names');
ok(C.keyMsg('Up').k === 'Up' && !('act' in C.keyMsg('Up')) && C.keyMsg('Down', 'down').act === 'down' && C.keyMsg('Bogus') === null, 'keyMsg');

// --- pairing
let h = C.parseHash('#p=abc%2Fdef&n=Living%20room&x');
ok(h.p === 'abc/def' && h.n === 'Living room' && h.x === '', 'parseHash');
ok(C.parseHash('#p=%E0%A4%A').p === undefined, 'parseHash: a bad escape is skipped');
ok(C.isPin('482913') && !C.isPin('48291') && !C.isPin('48291a') && !C.isPin(''), 'isPin');
let m = C.hello({pair: '482913', name: 'iPad'});
ok(m.t === 'hello' && m.v === 1 && m.pair === '482913' && !m.key, 'hello with PIN');
m = C.hello({key: 'K', pair: '482913', name: 'x'.repeat(80)});
ok(m.key === 'K' && !m.pair && m.name.length === 40, 'hello: a saved key wins over the code, name capped');
ok(A.pairUrl({ip: '192.168.1.20', port: 47900, token: 'tok', name: 'TV 1'}) === 'http://192.168.1.20:47900/r/#p=tok&n=TV%201', 'pairUrl');
ok(A.pairUrl({ip: 'fe80::1', port: 47901, token: 't'}) === 'http://[fe80::1]:47901/r/#p=t', 'pairUrl IPv6');
ok(A.pairUrl({}) === '', 'pairUrl without info');
ok(A.hostUrl('192.168.1.20') === 'http://192.168.1.20:47900/r/' && A.hostUrl('http://10.0.0.5:47901/r/') === 'http://10.0.0.5:47901/r/', 'hostUrl');
ok(A.hostUrl('100.101.1.2:47905') !== '' && A.hostUrl('8.8.8.8') === '' && A.hostUrl('example.com') === '' && A.hostUrl('192.168.1.300') === '', 'hostUrl: private / Tailscale only');

// --- QR: the pairing URL encodes, every version fits, a long text fails cleanly
const url = A.pairUrl({ip: '192.168.100.200', port: 47909, token: 'aZ09-_'.repeat(6), name: 'סלון'});
const q = Q.matrix(url);
ok(q.size === q.version * 4 + 17 && q.version >= 3 && q.version <= 8, 'QR version for the pairing URL: ' + q.version);
ok(q.dark(0, 0) && q.dark(6, 6) && !q.dark(7, 7) && q.dark(q.size - 1, 0) && q.dark(0, q.size - 1), 'QR finder patterns');
for (let x = 8; x < q.size - 8; x++) ok(q.dark(x, 6) === (x % 2 === 0), 'QR timing ' + x);
ok(q.dark(8, q.size - 8), 'QR dark module');
ok(/^<svg[^>]+viewBox="0 0 \d+ \d+"/.test(Q.svg(url, {label: 'a"<b'})) && !/a"<b/.test(Q.svg(url, {label: 'a"<b'})), 'QR svg, label escaped');
let threw = false; try { Q.matrix('x'.repeat(2000)); } catch (e) { threw = true; } ok(threw, 'QR: too long throws');
ok(Q.utf8('א').length === 2 && Q.utf8('😀').length === 4, 'utf8');
const masks = new Set(); for (let k = 0; k < 8; k++) masks.add(JSON.stringify(Q.matrix('abc', {mask: k}).modules)); ok(masks.size === 8, 'QR: 8 distinct masks');

// --- reconnect backoff 0.25 s -> 4 s
ok(C.backoff(0) === 250 && C.backoff(1) === 500 && C.backoff(4) === 4000 && C.backoff(50) === 4000 && C.backoff(-3) === 250, 'backoff');

// --- keyboard sync: append = insert, anything else = replace; caret not at the end = replace
ok(JSON.stringify(C.textOp('abc', 'abcd', {selStart: 3, selEnd: 3})) === '{"t":"text","s":"d","mode":"insert"}', 'textOp append');
ok(C.textOp('abc', 'ab', {selStart: 3, selEnd: 3}).mode === 'replace', 'textOp delete');
ok(C.textOp('abc', 'abcd', {selStart: 1, selEnd: 1}).mode === 'replace', 'textOp caret in the middle');
ok(C.textOp('שלו', 'שלום 😀', null).s === 'ם 😀', 'textOp Hebrew + emoji');
ok(C.textOp('x', 'x', null) === null, 'textOp no change');

// --- pointer: coalesced, dropped while backed up, acceleration keeps the sign
const sent = [];
const co = C.Coalescer((x) => sent.push(x));
co.move(1, 2); co.move(3.04, -1); co.scroll(0, 10); co.scroll(0, 5);
ok(co.flush(0) === 2 && sent[0].t === 'ptr' && sent[0].dx === 4 && sent[0].dy === 1 && sent[1].t === 'scroll' && sent[1].dy === 15, 'coalesce');
co.move(5, 5);
ok(co.flush(70000) === 0 && co.pending(), 'drop while bufferedAmount > 64 KB (kept for later)');
ok(co.flush(0) === 1 && !co.pending(), 'flush after the buffer drained');
ok(C.accel(2, 1) > 2 && C.accel(-30, 1) < -30 && C.accel(30, 1) / 30 > C.accel(2, 1) / 2 && C.accel(0, 2) === 0, 'acceleration');

// --- gestures
ok(C.classify(1, 120, 3, 0) === 'tap' && C.classify(2, 150, 4, 0) === 'right' && C.classify(1, 600, 2, 0) === 'none', 'tap / two-finger tap / long');
ok(C.classify(3, 300, 120, -100) === 'back' && C.classify(1, 120, 40, 0) === 'none', 'three-finger swipe = back, move = no click');

// --- state: patches merge, diff sends only what changed
let st = C.applyPatch({}, {t: 'state', screen: 'home', field: null});
st = C.applyPatch(st, {t: 'statePatch', field: {value: 'a'}});
ok(st.screen === 'home' && st.field.value === 'a' && !('t' in st), 'applyPatch');
ok(A.diffState({a: 1, b: {c: 2}}, {a: 1, b: {c: 2}}) === null, 'diff: nothing');
ok(JSON.stringify(A.diffState({a: 1, b: 2}, {a: 1, c: 3})) === '{"b":null,"c":3}', 'diff: removed + added');
ok(C.parseIn('{"t":"pong"}').t === 'pong' && C.parseIn('nope') === null && C.parseIn('{"x":1}') === null && C.parseIn(5) === null, 'parseIn');

// --- binary frame header
const fr = new Uint8Array([2, 0, 0, 1, 2, 9, 9]).buffer, pf = C.parseFrame(fr);
ok(pf && pf.type === 'image/webp' && pf.seq === 258 && pf.img.length === 2, 'parseFrame');
ok(C.parseFrame(new Uint8Array([7, 0, 0, 0, 0, 1]).buffer) === null && C.parseFrame(new Uint8Array([1]).buffer) === null, 'parseFrame rejects');

// --- texts: he / en / ru carry the same keys
['he', 'ru'].forEach((l) => Object.keys(I.T.en).forEach((k) => ok(I.T[l][k], 'remote text ' + l + ':' + k)));
ok(C.fmtTime(3725) === '1:02:05' && C.fmtTime(65) === '1:05' && C.fmtTime(-1) === '0:00', 'fmtTime');
ok(A.screenOf('#/hub') === 'search' && A.screenOf('') === 'home' && A.screenOf('#/movies/x') === 'vod' && A.screenOf('#/zz') === 'other', 'screenOf');

// --- every data-t / data-tl / data-tp key of the page exists
const html = fs.readFileSync(path.join(WEB, 'remote', 'index.html'), 'utf8');
(html.match(/data-t[lp]?="([\w]+)"/g) || []).forEach((a) => { const k = a.replace(/.*="|"/g, ''); ok(I.T.en[k], 'page text key ' + k); });
// every id the script looks up exists in the page
const js = fs.readFileSync(path.join(WEB, 'remote', 'remote.js'), 'utf8');
new Set((js.match(/\$\('([\w-]+)'\)|bind\('([\w-]+)'/g) || []).map((s) => s.replace(/.*\('|'\)?/g, ''))).forEach((id) => ok(html.includes('id="' + id + '"'), 'page has #' + id));
// ES2019 (old TV WebViews): no ?. / ??
['remote/remote.js', 'remote/qr.js', 'remote/i18n.js', 'remote_agent.js'].forEach((n) => {
  const s = fs.readFileSync(path.join(WEB, n), 'utf8').replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|\/\/[^\n]*/g, '');
  ok(!/\?\.[^\d]|\?\?/.test(s), 'ES2019 syntax in ' + n);
});
console.log(fails ? 'PHONE REMOTE TESTS FAILED ' + fails : 'PHONE REMOTE TESTS OK');
process.exit(fails ? 1 : 0);
