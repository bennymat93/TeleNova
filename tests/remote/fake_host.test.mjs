// Phone remote protocol: frame / handshake / address rules against protocol_fixtures.json, then the fake host end to
// end over a real WebSocket (node's built-in client): pairing, state, text, clip, player, live-view frames + ack.
//   node tests/remote/fake_host.test.mjs
import assert from 'node:assert/strict';
import {FIX, acceptKey, isLocal, encodeFrame, parseFrame, viewFrame, startFakeHost} from './fake_host.mjs';

let n = 0;
const ok = (what) => { n++; console.log('ok  ' + what); };

// ---- pure rules (the same cases as ios-app/Tests/RemoteProtoTests.swift)
assert.equal(acceptKey(FIX.wsHandshake.key), FIX.wsHandshake.accept); ok('handshake accept key (RFC 6455)');
for (const a of ['192.168.1.20', '10.0.0.5', '172.16.3.4', '172.31.255.1', '127.0.0.1', '100.101.102.103', '169.254.9.9',
  '::1', 'fe80::1%en0', 'fd7a:115c:a1e0::1', '::ffff:192.168.0.2']) assert.ok(isLocal(a), a);
for (const a of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '192.169.0.1', '2001:4860::8888', '', 'example.com', '1.2.3']) assert.ok(!isLocal(a), a);
ok('local address rule');
for (const len of [0, 5, 125, 126, 300, 70000]) {
  const p = Buffer.alloc(len, 7);
  const f = parseFrame(encodeFrame(1, p, true));
  assert.equal(f.used, encodeFrame(1, p, true).length); assert.ok(f.fin); assert.equal(f.op, 1); assert.deepEqual(f.payload, p);
  assert.ok(parseFrame(encodeFrame(1, p, true).subarray(0, -1)).need);
}
assert.equal(parseFrame(encodeFrame(1, 'x')).bad, 'unmasked');
assert.equal(parseFrame(encodeFrame(1, Buffer.alloc(FIX.limits.maxFrame + 1), true)).bad, 'too big');
assert.deepEqual([...encodeFrame(1, Buffer.alloc(200)).subarray(0, 4)], [0x81, 126, 0, 200]);
ok('frame encode / parse / limits');
const bf = FIX.binaryFrame;
assert.deepEqual([...viewFrame(bf.type, bf.seq, bf.image)], bf.bytes); ok('live-view frame layout');

// ---- fixtures: every message has t, and the two directions cover the spec's types
const c2h = new Set(Object.values(FIX.controllerToHost).map((m) => m.t));
const h2c = new Set(Object.values(FIX.hostToController).map((m) => m.t));
for (const t of ['hello', 'ping', 'key', 'ptr', 'ptrAbs', 'click', 'btn', 'scroll', 'zoom', 'text', 'compose', 'edit', 'clip.get',
  'focusNext', 'player', 'volume', 'open', 'nav', 'search', 'view', 'ack', 'rtc', 'bye']) assert.ok(c2h.has(t), 'fixture ' + t);
for (const t of ['welcome', 'deny', 'pong', 'state', 'statePatch', 'cursor', 'clip', 'thumb', 'toast', 'rtc']) assert.ok(h2c.has(t), 'fixture ' + t);
ok('fixtures cover every message type of 1.5');

// ---- end to end
const host = await startFakeHost({port: 0, host: '127.0.0.1', token: '0123456789abcdef0123456789abcdef', pin: '482913'});
const base = 'http://127.0.0.1:' + host.port;
const health = await (await fetch(base + '/health')).json();
assert.equal(health.app, 'telenova-remote'); ok('GET /health');
assert.equal((await fetch(base + '/r/../../package.json')).status !== 200, true); ok('no path traversal');

function client() {
  const ws = new WebSocket('ws://127.0.0.1:' + host.port + '/ws');
  ws.binaryType = 'arraybuffer';
  const q = [], waiters = [];
  ws.onmessage = (e) => {
    const m = typeof e.data === 'string' ? JSON.parse(e.data) : {t: '#frame', data: new Uint8Array(e.data)};
    const i = waiters.findIndex((w) => w.pred(m));
    if (i >= 0) waiters.splice(i, 1)[0].res(m); else q.push(m);
  };
  return {
    ws,
    open: new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }),
    send: (m) => ws.send(JSON.stringify(m)),
    next(pred, ms = 2000) {
      const i = q.findIndex(pred);
      if (i >= 0) return Promise.resolve(q.splice(i, 1)[0]);
      return new Promise((res, rej) => {
        const w = {pred, res};
        waiters.push(w);
        setTimeout(() => { const k = waiters.indexOf(w); if (k >= 0) { waiters.splice(k, 1); rej(new Error('timeout')); } }, ms);
      });
    }
  };
}

try {
  const bad = client(); await bad.open;
  bad.send({t: 'hello', v: 1, pair: '000000', name: 'X'});
  assert.equal((await bad.next((m) => m.t === 'deny')).reason, 'badPair'); ok('wrong PIN -> deny badPair');

  const a = client(); await a.open;
  a.send(FIX.controllerToHost.hello);
  const w = await a.next((m) => m.t === 'welcome');
  assert.equal(w.v, 1); assert.equal(w.key.length, 64); ok('QR token -> welcome with a session key');
  assert.equal((await a.next((m) => m.t === 'state')).screen, 'search'); ok('full state after welcome');

  const again = client(); await again.open;
  again.send(FIX.controllerToHost.hello);
  assert.equal((await again.next((m) => m.t === 'deny')).reason, 'badPair'); ok('QR token is single use');

  const b = client(); await b.open;
  b.send({t: 'hello', v: 1, key: w.key, name: 'Pixel 8'});
  await b.next((m) => m.t === 'welcome'); ok('reconnect with the saved key');

  a.send({t: 'text', s: 'שלום', mode: 'insert'});
  assert.equal((await b.next((m) => m.t === 'statePatch' && m.field)).field.value, 'שלום'); ok('text -> statePatch to every controller');
  a.send({t: 'clip.get', id: 7});
  const clip = await a.next((m) => m.t === 'clip');
  assert.deepEqual([clip.id, clip.s], [7, 'שלום']); ok('clip.get -> clip to the asker');

  a.send(FIX.controllerToHost.open);
  assert.equal((await a.next((m) => m.t === 'statePatch' && m.player)).player.state, 'playing');
  a.send({t: 'player', op: 'seekRel', v: 30});
  assert.ok((await a.next((m) => m.t === 'statePatch' && m.player && m.player.pos >= 30)).player.pos >= 30); ok('open + player seekRel');

  a.send({t: 'ping', ts: 1});
  assert.equal((await a.next((m) => m.t === 'pong')).ts, 1); ok('ping -> pong');

  a.send({t: 'view', mode: 'preview', fps: 10});
  const f1 = await a.next((m) => m.t === '#frame');
  assert.equal(f1.data[0], 1); assert.deepEqual([...f1.data.subarray(5, 7)], [0xff, 0xd8]);
  const seq1 = new DataView(f1.data.buffer).getUint32(1);
  a.send({t: 'ack', seq: seq1});
  const f2 = await a.next((m) => m.t === '#frame');
  assert.ok(new DataView(f2.data.buffer).getUint32(1) > seq1); ok('live-view JPEG frames, ack-paced');
  a.send({t: 'view', mode: 'off'});

  a.send({t: 'nosuchtype'}); a.send({t: 'ping', ts: 2});
  assert.equal((await a.next((m) => m.t === 'pong' && m.ts === 2)).ts, 2); ok('unknown t ignored');
  for (const c of [a, b, bad, again]) c.ws.close();
} finally {
  await host.close();
}
console.log(n + ' checks passed');
