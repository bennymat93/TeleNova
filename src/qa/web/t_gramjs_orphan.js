'use strict';
// node t_gramjs_orphan.js [bundle] - 11.17.1: the owner's photo, "Missing MTProto Entity ... ID 0" over a film on the TV.
// The real sender of the shipped GramJS bundle is fed answers the way Telegram sends them (no network):
// 1) an answer whose request was already settled (repeated / late), of any kind, opens no dialog and throws nothing;
// 2) after it the next answer still reaches its request, and it is acknowledged, so the server stops repeating it;
// 3) a really broken answer fails its own request only, without a dialog;
// 4) one failed answer inside a container does not lose the answers after it.
// With the old bundle as argument (vendor/gramjs-2.26.21-c69-nlb.min.js) it shows the fault.
const path = require('path'), fs = require('fs'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const name = /'(vendor\/gramjs-[^']+)'/.exec(fs.readFileSync(path.join(WEB, 'tg.js'), 'utf8'))[1];
const file = process.argv[2] ? path.resolve(process.argv[2]) : path.join(WEB, name);
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log('FAIL', what); } };
const alerts = [];
globalThis.alert = (m) => { alerts.push(String(m)); };
vm.runInThisContext(fs.readFileSync(file, 'utf8') + '\n;globalThis.GramJS = GramJS;', {filename: path.basename(file)});
const {TelegramClient, Api, sessions, Buffer: B} = globalThis.GramJS;
class Conn { connect() { return new Promise(() => {}); } disconnect() { return Promise.resolve(); } send() { return Promise.resolve(); } recv() { return new Promise(() => {}); } }

(async () => {
  const cl = new TelegramClient(new sessions.StringSession(''), 12345, 'x'.repeat(32), {connectionRetries: 1, connection: Conn, useWSS: true});
  cl.setLogLevel('none');
  cl.connect().catch(() => {});
  for (let i = 0; i < 100 && !cl._sender; i++) await new Promise((r) => setTimeout(r, 20));
  const S = cl._sender;
  ok(S && typeof S._processMessage === 'function', 'the sender is there');
  const RPC = Object.keys(S._handlers).find((k) => Number(k) === 0xf35c6d01), BOX = Object.keys(S._handlers).find((k) => Number(k) === 0x73f1f8dc);
  ok(RPC && BOX, 'rpc_result and msg_container have handlers');
  let id = 1000;
  const answer = (req, body, error) => ({msgId: 'm' + (++id), obj: {CONSTRUCTOR_ID: RPC, reqMsgId: String(req), body, error}});
  const ask = (req, request) => {
    const st = {msgId: String(req), request: request || new Api.updates.GetState()};
    st.p = new Promise((res, rej) => { st.resolve = res; st.reject = rej; });
    st.end = st.p.then((v) => ({v}), (e) => ({e}));
    S._pendingState.set(st.msgId, st);
    return st;
  };
  const settled = (st) => Promise.race([st.end, new Promise((r) => setTimeout(() => r({none: true}), 200))]);
  const go = async (m) => { try { await S._processMessage(m); return null; } catch (e) { return e; } };
  const state = new Api.updates.State({pts: 7, qts: 1, date: 1, seq: 1, unreadCount: 0}).getBytes();

  // 1) nobody waits for these
  const kinds = {'a state (any answer that is not a file part)': [state], 'an unknown constructor': [B.from([9, 9, 9, 9])], 'zeros': [B.alloc(8)], 'an empty body': [B.alloc(0)],
    'an error': [undefined, {errorCode: 420, errorMessage: 'FLOOD_WAIT_3'}]};
  for (const k of Object.keys(kinds)) {
    alerts.length = 0;
    const m = answer(1, ...kinds[k]), e = await go(m);
    ok(!alerts.length, 'late answer, ' + k + ': a dialog: ' + alerts[0]);
    ok(!e, 'late answer, ' + k + ': threw ' + (e && e.message));
    ok(S._pendingAck.has(m.msgId), 'late answer, ' + k + ': acknowledged');
  }
  // 2) the same answer twice, then the next request
  alerts.length = 0;
  const a = ask(2);
  await go(answer(2, state)); await go(answer(2, state));
  const ra = await settled(a);
  ok(ra.v && ra.v.pts === 7 && !alerts.length, 'a repeated answer: the request has its answer, no dialog');
  const b = ask(3); await go(answer(3, state));
  ok(((await settled(b)).v || {}).pts === 7, 'the next request is answered');
  // 3) a broken answer to a waiting request
  for (const body of [B.alloc(8), B.from([9, 9, 9, 9])]) {
    alerts.length = 0;
    const c = ask(4); await go(answer(4, body));
    const rc = await settled(c);
    ok(rc.e && !alerts.length, 'a broken answer: its request fails (and can be asked again), no dialog');
  }
  // 4) a container: failed answer first, then two good ones
  const d = ask(5), e1 = ask(6), f = ask(7);
  const err = await go({msgId: 'box', obj: {CONSTRUCTOR_ID: BOX, messages: [answer(5, undefined, {errorCode: 400, errorMessage: 'FILE_REFERENCE_EXPIRED'}), answer(6, state), answer(7, state)]}});
  ok(/FILE_REFERENCE_EXPIRED/.test(String(((await settled(d)).e || {}).errorMessage)), 'container: the failed request gets its error');
  ok(((await settled(e1)).v || {}).pts === 7 && ((await settled(f)).v || {}).pts === 7, 'container: the answers after it arrive');
  ok(err && /FILE_REFERENCE_EXPIRED/.test(String(err.errorMessage)), 'container: the error still reaches the receive loop');

  console.log(bad ? 't_gramjs_orphan: ' + bad + ' of ' + n + ' failed' : 't_gramjs_orphan OK (' + n + ')');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e); process.exit(1); });
