// node test.mjs - offline checks of the Worker with a mocked upstream fetch
import {handle, allowed, SECRET_HOSTS, XferHub, xferOp, XFER, netKey, AR_RD, safeHandle, limitDone, relayTarget as relayT} from './index.js';
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const O = 'https://bennymat93.github.io', env = {ALLOW_ORIGINS: O, ALLOW_HOSTS: ''};
let seen = null;
globalThis.fetch = async (u, init) => { seen = {u, init};
  if (u.includes('redir')) return new Response(null, {status: 302, headers: {location: 'https://evil.example/x'}});
  return new Response('{"x":1}', {status: 200, headers: {'content-type': 'application/json', 'set-cookie': 'a=1; Path=/'}}); };
const req = (t, o = {}) => new Request('https://w.dev/p', {method: o.m || 'GET', headers: Object.assign({origin: O}, t ? {'x-tn-target': t} : {}, o.h || {}), body: o.b});
for (const t of ['https://api.real-debrid.com/rest/1.0/user', 'https://api.torbox.app/v1/api/torrents/mylist', 'https://stremthru.13377001.xyz/v0/store/user',
  'https://www.ktuvit.me/Services/x', 'https://epgshare01.online/epgshare01/epg_ripper_IL1.xml.gz',
  'https://www.youtube.com/youtubei/v1/search']) {
  const r = await handle(req(t, {h: {authorization: 'Bearer T'}}), env);
  ok(r.status === 200 && r.headers.get('access-control-allow-origin') === O, 'allowed ' + new URL(t).host);
  // a secret header goes only to the hosts it belongs to (SECRET_HOSTS in index.js); every other host gets none
  const mine = SECRET_HOSTS.authorization.includes(new URL(t).host);
  ok(seen.init.headers.get('authorization') === (mine ? 'Bearer T' : null) && !seen.init.headers.get('origin'),
     mine ? '  auth passed, origin dropped' : '  auth kept back from a host it does not belong to, origin dropped');
}
ok((await handle(req('https://www.ktuvit.me/x'), env)).headers.get('x-tn-set-cookie') === 'a=1', 'set-cookie exposed');
for (const t of ['https://evil.example/', 'http://api.real-debrid.com/x', 'https://www.youtube.com/watch?v=1',
  'https://api.real-debrid.com.evil.com/', 'https://api.torbox.app/v1/api/usenet/mylist', 'https://u:p@api.real-debrid.com/', 'https://api.real-debrid.com:8443/', '']) {
  const r = await handle(req(t), env);
  ok(r.status === 403 && r.headers.get('access-control-allow-origin') === O, 'rejected ' + (t || '(none)'));
}
ok((await handle(new Request('https://w.dev/p', {headers: {origin: 'https://other.io', 'x-tn-target': 'https://api.real-debrid.com/'}}), env)).status === 403, 'other origin rejected');
const pre = await handle(new Request('https://w.dev/p', {method: 'OPTIONS', headers: {origin: O}}), env);
ok(pre.status === 204 && /x-tn-target/.test(pre.headers.get('access-control-allow-headers')), 'preflight');
{ // 9.4.1 (0ה): the iPhone WebKit preflight of a {cache:'no-store'} fetch asks for cache-control + pragma
  const p2 = await handle(new Request('https://w.dev/p', {method: 'OPTIONS', headers: {origin: O, 'access-control-request-method': 'GET', 'access-control-request-headers': 'x-tn-target,cache-control,pragma,x-odd-one'}}), env);
  const ah = String(p2.headers.get('access-control-allow-headers'));
  ok(p2.status === 204 && p2.headers.get('access-control-allow-origin') === O && ['x-tn-target', 'cache-control', 'pragma', 'x-odd-one'].every((x) => ah.split(', ').includes(x)), 'preflight: WebKit cache headers allowed');
  ok((await handle(new Request('https://w.dev/p', {method: 'OPTIONS', headers: {origin: 'https://evil.io', 'access-control-request-headers': 'pragma'}}), env)).status === 403, 'preflight: other origin still rejected');
}
const rd = await handle(req('https://api.real-debrid.com/redir'), env);
ok(rd.headers.get('x-tn-status') === '302' && (await rd.json()).redirect === null, 'redirect to non-allowlisted host blocked');
ok(allowed('https://my.st.io/x', {ALLOW_HOSTS: 'my.st.io'}) !== null, 'ALLOW_HOSTS extra host');
ok(allowed('https://t.me/telegram', {}) !== null && allowed('https://t.me/s/telegram', {}) !== null && allowed('https://web.t.me/x', {}) === null, 't.me public pages (source checker)');
const noApp = await handle(new Request('https://w.dev/tgapp', {headers: {origin: O}}), env);
ok(noApp.status === 404, 'tgapp: nothing set -> 404');
const app = await handle(new Request('https://w.dev/tgapp', {headers: {origin: O}}), Object.assign({}, env, {TG_API_ID: '12345', TG_API_HASH: '0123456789abcdef0123456789ABCDEF'}));
ok(app.status === 200 && (await app.json()).hash === '0123456789abcdef0123456789abcdef', 'tgapp: the stored details, to an allowed origin');
ok((await handle(new Request('https://w.dev/tgapp', {headers: {origin: 'https://other.io'}}), Object.assign({}, env, {TG_API_ID: '12345', TG_API_HASH: '0123456789abcdef0123456789abcdef'}))).status === 403, 'tgapp: another origin gets nothing');
ok((await handle(new Request('https://w.dev/ai', {headers: {origin: O}}), env)).status === 404, 'ai: nothing set -> 404');
const aiEnv = Object.assign({}, env, {AI_SERVER_URL: 'https://a-b-c.trycloudflare.com/', AI_SERVER_TOKEN: 'abcdefghijklmnopqrstuvwxyz012345'});
const ai = await handle(new Request('https://w.dev/ai', {headers: {origin: O}}), aiEnv);
ok(ai.status === 200 && (await ai.json()).url === 'https://a-b-c.trycloudflare.com', 'ai: the address and token, to an allowed origin');
ok((await handle(new Request('https://w.dev/ai', {headers: {origin: 'https://other.io'}}), aiEnv)).status === 403, 'ai: another origin gets nothing');
ok((await handle(new Request('https://w.dev/ai', {headers: {origin: O}}), Object.assign({}, aiEnv, {AI_SERVER_URL: 'http://192.168.1.2:8765'}))).status === 404, 'ai: an http address is never handed out');
// the drop box, with an in-memory KV
const kv = new Map(), DROP = {put: async (k, v) => { kv.set(k, v); }, get: async (k) => kv.get(k) || null, delete: async (k) => { kv.delete(k); }};
const dEnv = Object.assign({}, env, {DROP});
const put = await handle(new Request('https://w.dev/drop', {method: 'POST', headers: {origin: O}, body: new Uint8Array([1, 2, 3, 4])}), dEnv);
const dropId = (await put.json()).id;
ok(put.status === 200 && /^[0-9a-f]{32}$/.test(dropId), 'drop: a blob is taken and gets a random id');
const got1 = await handle(new Request('https://w.dev/drop/' + dropId, {headers: {origin: O}}), dEnv);
ok(got1.status === 200 && new Uint8Array(await got1.arrayBuffer()).join() === '1,2,3,4', 'drop: the other device reads it');
ok((await handle(new Request('https://w.dev/drop/' + dropId, {headers: {origin: O}}), dEnv)).status === 404, 'drop: only once');
ok((await handle(new Request('https://w.dev/drop', {method: 'POST', headers: {origin: 'https://other.io'}, body: 'x'}), dEnv)).status === 403, 'drop: another origin is refused');
ok((await handle(new Request('https://w.dev/drop', {method: 'POST', headers: {origin: O}, body: new Uint8Array(3 * 1024 * 1024 + 1)}), dEnv)).status === 413, 'drop: too large is refused');
ok((await handle(new Request('https://w.dev/drop', {method: 'POST', headers: {origin: O}, body: 'x'}), env)).status === 503, 'drop: no store configured -> 503');
const ch = 'https://w.dev/link/' + 'ab'.repeat(16);
ok((await handle(new Request(ch, {headers: {origin: O}}), dEnv)).status === 204, 'link: an empty mailbox answers 204');
ok((await handle(new Request(ch, {method: 'PUT', headers: {origin: O}, body: new Uint8Array([9, 8, 7])}), dEnv)).status === 204, 'link: a request is left');
const lg = await handle(new Request(ch, {headers: {origin: O}}), dEnv);
ok(lg.status === 200 && new Uint8Array(await lg.arrayBuffer()).join() === '9,8,7', 'link: the approving device reads it');
ok((await handle(new Request(ch, {method: 'DELETE', headers: {origin: O}}), dEnv)).status === 204 && (await handle(new Request(ch, {headers: {origin: O}}), dEnv)).status === 204, 'link: and removes it');
ok((await handle(new Request(ch, {method: 'PUT', headers: {origin: O}, body: new Uint8Array(2049)}), dEnv)).status === 413, 'link: too large is refused');
ok((await handle(new Request('https://w.dev/link/xyz', {headers: {origin: O}}), dEnv)).status === 400, 'link: a bad channel name is refused');
ok((await handle(new Request(ch, {headers: {origin: 'https://other.io'}}), dEnv)).status === 403, 'link: another origin gets nothing');
const vid = 'https://w.dev/aio/' + 'cd'.repeat(32);
ok((await handle(new Request(vid, {headers: {origin: O}}), dEnv)).status === 404, 'aio: an unknown vault -> 404');
ok((await handle(new Request(vid, {method: 'PUT', headers: {origin: O}, body: new Uint8Array([5, 6])}), dEnv)).status === 204, 'aio: a vault is saved');
const av = await handle(new Request(vid, {headers: {origin: O}}), dEnv);
ok(av.status === 200 && new Uint8Array(await av.arrayBuffer()).join() === '5,6', 'aio: and read back');
let last = 0;
for (let i = 0; i < 25; i++) last = (await handle(new Request('https://w.dev/aio/' + String(i).padStart(64, '0'), {headers: {origin: O, 'cf-connecting-ip': '1.2.3.4'}}), dEnv)).status;
ok(last === 429, 'aio: many misses from one network are stopped');
ok((await handle(new Request(vid, {headers: {origin: O, 'cf-connecting-ip': '5.6.7.8'}}), dEnv)).status === 200, 'aio: other networks are not');
ok((await handle(new Request('https://w.dev/aio/short', {headers: {origin: O}}), dEnv)).status === 400, 'aio: a malformed address is refused');
ok((await handle(new Request(vid, {headers: {origin: 'https://other.io'}}), dEnv)).status === 403, 'aio: another origin gets nothing');
const pg = await handle(new Request('https://w.dev/ping', {headers: {origin: O}}), env);
ok((await pg.json()).app === 'telenova-helper', 'ping');
// ---- 7.1 Transfer & Sync relay, on mocked Durable Objects (one in-memory storage per name) and on the KV fallback
{
  const objs = new Map();
  const XFERNS = {idFromName: (n) => n, get: (id) => {
    if (!objs.has(id)) { const m = new Map(); objs.set(id, new XferHub({storage: {get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); },
      delete: async (k) => { m.delete(k); }, list: async () => new Map(m), setAlarm: async () => {}}})); }
    const o = objs.get(id); return {fetch: (u, init) => o.fetch(new Request(u, init))}; }};
  for (const [label, xEnv] of [['do', Object.assign({}, env, {XFER: XFERNS})], ['kv', Object.assign({}, env, {XFERKV: DROP})]]) {
    const X = (p, o = {}) => handle(new Request('https://w.dev' + p, {method: o.m || 'GET', headers: Object.assign({origin: O, 'cf-connecting-ip': o.ip || '9.9.9.' + label.length}, o.h || {}), body: o.b}), xEnv);
    const J = (o) => JSON.stringify(o);
    const open = await X('/xfer/open', {m: 'POST', b: J({role: 'send', c: 'Y29tbWl0bWVudA', info: {kind: 'phone', shell: 'web', name: 'x'.repeat(80)}})});
    const o = await open.json();
    ok(open.status === 200 && /^[0-9a-f]{32}$/.test(o.sid) && /^\d{4}$/.test(o.code), label + ': a sender gets a session and a 4-digit code');
    const look = await X('/xfer/code/' + o.code); const lk = await look.json();
    ok(look.status === 200 && lk.sid === o.sid && lk.c === 'Y29tbWl0bWVudA' && lk.info.name.length === 40, label + ': the code finds the session, its commitment and a trimmed name');
    ok((await X('/xfer/code/' + o.code)).status === 200, label + ': 9.0.2: a found code can be looked up again (a dropped receiver retries)');
    ok((await X('/xfer/' + o.sid + '/m/o/0', {m: 'PUT', b: new Uint8Array([1])})).status === 409, label + ': no frames before the other device joins');
    ok((await X('/xfer/' + o.sid + '/join', {m: 'POST', b: J({y: 'cmVjZWl2ZXJrZXk', info: {kind: 'tv'}})})).status === 204, label + ': the first join is taken');
    ok((await X('/xfer/' + o.sid + '/join', {m: 'POST', b: J({y: 'YXR0YWNrZXJrZXk'})})).status === 409, label + ': a second join is refused');
    const pj = await (await X('/xfer/' + o.sid + '/peer?as=o')).json();
    ok(pj.join && pj.join.y === 'cmVjZWl2ZXJrZXk' && pj.join.info.kind === 'tv', label + ': the opener sees the join');
    ok((await X('/xfer/' + o.sid + '/reveal', {m: 'POST', b: J({y: 'c2VuZGVya2V5MTIz', n: 'bm9uY2Vub25jZQ'})})).status === 204, label + ': the opener reveals its half');
    const pr = await (await X('/xfer/' + o.sid + '/peer?as=j')).json();
    ok(pr.reveal && pr.reveal.n === 'bm9uY2Vub25jZQ' && pr.role === 'send', label + ': the joiner sees it');
    ok((await X('/xfer/' + o.sid + '/m/o/0')).status === 204, label + ': no frame yet -> 204');
    ok((await X('/xfer/' + o.sid + '/m/o/0', {m: 'PUT', b: new Uint8Array([7, 7, 7])})).status === 204, label + ': a frame is left');
    ok((await X('/xfer/' + o.sid + '/m/o/0', {m: 'PUT', b: new Uint8Array([8])})).status === 409, label + ': the same seq cannot be replaced');
    const fr = await X('/xfer/' + o.sid + '/m/o/0');
    ok(fr.status === 200 && new Uint8Array(await fr.arrayBuffer()).join() === '7,7,7', label + ': and read');
    ok((await X('/xfer/' + o.sid + '/m/o/0')).status === 204, label + ': once');
    ok((await X('/xfer/' + o.sid + '/m/j/0', {m: 'PUT', b: new Uint8Array(XFER.FRAME_MAX + 1)})).status === 413, label + ': a frame over 1 MB is refused');
    ok((await X('/xfer/' + o.sid, {m: 'DELETE'})).status === 204 && (await X('/xfer/' + o.sid + '/peer?as=o')).status === 404, label + ': DELETE ends the session');
    const rv = await (await X('/xfer/open', {m: 'POST', b: J({role: 'recv', info: {kind: 'tv'}})})).json();
    ok(rv.sid && !rv.code, label + ': a receiver (QR path) gets a session and no code');
    ok((await X('/xfer/open', {m: 'POST', b: J({role: 'send'})})).status === 400, label + ': a sender must commit');
    ok((await X('/xfer/open', {m: 'POST', b: J({role: 'recv'}), h: {origin: 'https://other.io'}})).status === 403, label + ': another origin is refused');
    let st = 0; for (let i = 0; i < 8; i++) st = (await X('/xfer/code/' + String(9000 + i), {ip: '7.7.7.7'})).status;
    ok(st === 429, label + ': code guessing from one network stops after 5 misses');
    ok((await X('/xfer/code/0001', {ip: '7.7.7.8'})).status === 404, label + ': other networks are not');
    let os = 0, os59 = 0; for (let i = 0; i < 62; i++) { if (i === 58) os59 = os; os = (await X('/xfer/open', {m: 'POST', ip: '6.6.6.6', b: J({role: 'recv'})})).status; }
    ok(os59 === 200 && os === 429, label + ': 9.0.2: 60 sessions an hour from one network (a home of many devices), then 429');
    ok((await X('/xfer/' + o.sid.replace(/./, 'f') + '/peer?role=send')).status === 400, label + ': 9.0.2: the old Kodi role= query gets a clear 400');
  }
  ok((await handle(new Request('https://w.dev/xfer/open', {method: 'POST', headers: {origin: O}, body: '{"role":"recv"}'}), env)).status === 503, 'xfer: no backend -> 503');
  const mem = new Map(), mst = {get: async (k) => mem.get(k), put: async (k, v) => { mem.set(k, v); }, delete: async (k) => { mem.delete(k); }};
  await xferOp(mst, 'init', {sid: 'a', role: 'send', info: {}}, 1000);
  ok((await xferOp(mst, 'peer', {sid: 'a', as: 'o'}, 1000 + XFER.SESSION_TTL * 1000 + 1)).status === 404, 'xfer: a session ends after 15 minutes');
  const code = await xferOp(mst, 'alloc', {sid: 'a', c: 'x', info: {}}, 1000);
  ok((await xferOp(mst, 'take', {code}, 1000 + XFER.CODE_TTL * 1000 + 1)) === null, 'xfer: a code ends after 10 minutes');
  // 7.1 (fix): the limits are per /64, plus a global miss budget
  ok(netKey('2001:db8:1:2:aaaa::1') === netKey('2001:db8:1:2:ffff:1:2:3'), 'xfer: one /64 is one network');
  ok(netKey('2001:db8:1:2::1') !== netKey('2001:db8:1:3::1'), 'xfer: another /64 is another network');
  ok(netKey('1.2.3.4') === '1.2.3.4', 'xfer: IPv4 stays the address');
  const lm = new Map(), lst = {get: async (k) => lm.get(k), put: async (k, v) => { lm.set(k, v); }, delete: async (k) => { lm.delete(k); }};
  let rot = true;
  for (let i = 0; i < 12; i++) rot = await xferOp(lst, 'limit', {ip: '2001:db8:9:9:' + i.toString(16) + '::1', what: 'miss', count: true}, 5000);
  ok(rot === false, 'xfer: rotating addresses inside one /64 does not reset the miss limit');
  const gm = new Map(), gst = {get: async (k) => gm.get(k), put: async (k, v) => { gm.set(k, v); }, delete: async (k) => { gm.delete(k); }};
  let gl = true;
  for (let i = 0; i < XFER.MISS_ALL_10MIN + 2; i++) gl = await xferOp(gst, 'limit', {ip: '10.0.' + (i >> 8) + '.' + (i & 255), what: 'miss', count: true}, 5000);
  ok(gl === false, 'xfer: the global miss budget stops a many-network guess');
  const cm = new Map(), cst = {get: async (k) => cm.get(k), put: async (k, v) => { cm.set(k, v); }, delete: async (k) => { cm.delete(k); }};
  const c2 = await xferOp(cst, 'alloc', {sid: 'b', c: 'x', info: {}}, 1000);
  const other = String((Number(c2) + 1) % 10000).padStart(4, '0');
  ok((await xferOp(cst, 'take', {code: other}, 1000)) === null && cm.has('c:' + c2), 'xfer: a miss leaves the live code in place');
}
// 7.1.4: the ranged audio relay - one host per token, Range <= 4 MB, never a debrid host (also not by a redirect)
{
  const {relayTarget} = await import('./index.js');
  ok(!!relayTarget('https://abc.download.real-debrid.com/d/x.mkv', '') && !relayTarget('https://192.168.1.2/a', '')
     && !relayTarget('http://cdn.example.com/a', '') && !relayTarget('https://nas.local/a', '') && !!relayTarget('https://cdn.example.com/a', ''), 'arelay: IP / http / local refused, debrid allowed (RD-safe)');
  const rq = (path, o = {}) => new Request('https://w.dev' + path, {method: o.m || 'GET', headers: Object.assign({origin: O}, o.h || {}), body: o.b});
  const bad = await handle(rq('/arelay/reg', {m: 'POST', b: JSON.stringify({u: 'https://192.168.1.2/d/x'})}), dEnv);
  ok(bad.status === 400, 'arelay: an IP literal cannot be registered');
  const reg = await handle(rq('/arelay/reg', {m: 'POST', b: JSON.stringify({u: 'https://cdn.example.com/s.mkv'})}), dEnv);
  const {tok} = await reg.json();
  ok(reg.status === 200 && /^[0-9a-f]{32}$/.test(tok), 'arelay: token for the playing host');
  const saved = globalThis.fetch;
  globalThis.fetch = async (u, init) => { seen = {u, init};
    if (u.includes('hop')) return new Response(null, {status: 302, headers: {location: 'https://z.download.real-debrid.com/x'}});
    return new Response(new Uint8Array(100), {status: 206, headers: {'content-range': 'bytes 0-99/1000', 'content-length': '100'}}); };
  const g = await handle(rq('/arelay/' + tok + '?u=' + encodeURIComponent('https://cdn.example.com/s.mkv'), {h: {range: 'bytes=0-99'}}), dEnv);
  ok(g.status === 206 && g.headers.get('content-range') === 'bytes 0-99/1000' && seen.init.headers.Range === 'bytes=0-99', 'arelay: ranged read relayed');
  ok((await handle(rq('/arelay/' + tok + '?u=' + encodeURIComponent('https://other.example.com/s.mkv'), {h: {range: 'bytes=0-99'}}), dEnv)).status === 403, 'arelay: another host refused');
  ok((await handle(rq('/arelay/' + tok + '?u=' + encodeURIComponent('https://cdn.example.com/s.mkv'), {h: {range: 'bytes=0-9999999'}}), dEnv)).status === 416, 'arelay: over 4 MB refused');
  ok((await handle(rq('/arelay/' + tok + '?u=' + encodeURIComponent('https://cdn.example.com/hop'), {h: {range: 'bytes=0-9'}}), dEnv)).status === 403, 'arelay: a redirect to RD refused');
  // 8.0.1 RD-safe mode: one exact URL per token, <= 2 MB a request, one at a time, a per-title cap
  const RDU = 'https://abc.download.real-debrid.com/d/XYZ/film.mkv';
  const rreg = await handle(rq('/arelay/reg', {m: 'POST', b: JSON.stringify({u: RDU})}), dEnv);
  const rj = await rreg.json();
  ok(rreg.status === 200 && rj.rd === true && rj.max === AR_RD.MAX && /^[0-9a-f]{32}$/.test(rj.tok), 'arelay RD: token in RD-safe mode');
  const rget = (u, range) => handle(rq('/arelay/' + rj.tok + '?u=' + encodeURIComponent(u), {h: {range}}), dEnv);
  const STEP0 = AR_RD.STEP; AR_RD.STEP = 150;   // 11.11.0: KV gets the count each STEP; a small STEP here so it is written at 200
  const r1 = await rget(RDU, 'bytes=0-99');
  ok(r1.status === 206 && (await r1.arrayBuffer()).byteLength === 100, 'arelay RD: a small range is read');
  ok((await rget('https://abc.download.real-debrid.com/d/OTHER/x.mkv', 'bytes=0-99')).status === 403, 'arelay RD: another RD URL on the same token refused');
  ok((await rget(RDU, 'bytes=0-' + (AR_RD.MAX))).status === 416, 'arelay RD: over 2 MB refused');
  let release; globalThis.fetch = (u, init) => new Promise((res) => { release = () => res(new Response(new Uint8Array(100), {status: 206, headers: {'content-range': 'bytes 0-99/1000', 'content-length': '100'}})); });
  const pend = rget(RDU, 'bytes=0-99');
  await new Promise((r) => setTimeout(r, 5));
  ok((await rget(RDU, 'bytes=100-199')).status === 429, 'arelay RD: a parallel request is refused (busy)');
  release(); ok((await pend).status === 206, '  and the first one completes');
  const capKey = [...kv.keys()].find((k) => k.startsWith('arc:'));
  ok(capKey && Number(kv.get(capKey)) === 200, 'arelay RD: bytes counted per URL');
  kv.set(capKey, String(AR_RD.CAP - 50));
  globalThis.fetch = async () => new Response(new Uint8Array(100), {status: 206, headers: {'content-range': 'bytes 0-99/1000', 'content-length': '100'}});
  ok((await rget(RDU, 'bytes=0-99')).status === 429, 'arelay RD: the per-title cap stops it (never the whole file)');
  AR_RD.STEP = STEP0;
  { // 11.11.0: a whole title read in 2 MB pieces writes KV only each 64 MB, and a KV write that fails keeps the answer
    const U2 = 'https://abc.download.real-debrid.com/d/QQQ/other.mkv';
    let puts = 0, fail = false;
    const kv4 = new Map(), D4 = {put: async (k, v) => { if (k.startsWith('arc:')) { puts++; if (fail) throw new Error('KV PUT failed: 429'); } kv4.set(k, v); },
      get: async (k) => kv4.get(k) || null, delete: async (k) => { kv4.delete(k); }};
    const e4 = Object.assign({}, env, {DROP: D4});
    const tk4 = (await (await handle(rq('/arelay/reg', {m: 'POST', b: JSON.stringify({u: U2})}), e4)).json()).tok;
    const M = AR_RD.MAX;
    globalThis.fetch = async (u, init) => { const m = /bytes=(\d+)-(\d+)/.exec(init.headers.Range);
      return new Response(new Uint8Array(M), {status: 206, headers: {'content-range': 'bytes ' + m[1] + '-' + m[2] + '/9999999999', 'content-length': String(M)}}); };
    // a fresh network address per read: this test is about KV writes, not the 90-a-minute rate
    const rd4 = (i) => handle(rq('/arelay/' + tk4 + '?u=' + encodeURIComponent(U2), {h: {range: 'bytes=' + i * M + '-' + ((i + 1) * M - 1), 'cf-connecting-ip': '10.4.' + (i >> 8) + '.' + (i & 255)}}), e4);
    let st = 206;
    for (let i = 0; i < 100 && st === 206; i++) st = (await rd4(i)).status;
    ok(st === 206 && puts === Math.floor(100 * M / AR_RD.STEP), 'arelay RD: 200 MB read with ' + puts + ' KV writes (was one per read)');
    fail = true;
    let got = 0;
    for (let i = 100; i < 140; i++) if ((await rd4(i)).status === 206) got++;
    ok(got === 40 && puts > 3, 'arelay RD: a failing KV write (1 write/s per key, daily quota) still answers the bytes');
  }
  globalThis.fetch = saved;
}
// 9.0.x (4טז): the shared intro store
{
  const mem = new Map(), kv = {get: async (k) => (mem.has(k) ? mem.get(k) : null), put: async (k, v) => { mem.set(k, v); }, delete: async (k) => { mem.delete(k); }};
  const ie = Object.assign({}, env, {DROP: kv});
  const ir = (key, m, b, ip) => handle(new Request('https://w.dev/intro/' + key, {method: m || 'GET', headers: {origin: O, 'cf-connecting-ip': ip || '1.2.3.4'}, body: b}), ie);
  let r = await ir('tv-1399-s1-e2');
  ok(r.status === 404 && (await r.json()).miss === true, 'intro: miss is 404 {miss:true}');
  ok((await ir('tv-1399-s1-e2', 'PUT', JSON.stringify({start: 10, end: 60, sure: false, src: 'fp'}))).status === 400, 'intro: unsure web segment refused');
  ok((await ir('tv-1399-s1-e2', 'PUT', JSON.stringify({s: 10, e: 60, kind: 'intro', conf: 'guess'}))).status === 400, 'intro: uncertain Kodi conf refused');
  ok((await ir('tv-1399-s1-e2', 'PUT', JSON.stringify({start: 10, end: 900, sure: true, src: 'fp'}))).status === 400, 'intro: 15-min intro refused');
  ok((await ir('tv-1399-s1-e2', 'PUT', JSON.stringify({s: 10, e: 60, kind: 'intro', conf: 'fingerprint', user: 'x', ip: '9'}))).status === 204, 'intro: Kodi form stored');
  const g = await (await ir('tv-1399-s1-e2')).json();
  ok(g.s === 10 && g.e === 60 && g.conf === 'fingerprint' && g.sure === true && g.start === 10 && !('user' in g) && !('ip' in g), 'intro: both forms answered, extra fields dropped');
  ok((await ir(encodeURIComponent('Show Name:1:3'), 'PUT', JSON.stringify({start: 0, end: 85.24, sure: true, conf: 0.9, src: 'fp'}))).status === 204, 'intro: web form + colon key stored');
  ok((await (await ir(encodeURIComponent('Show Name:1:3'))).json()).end === 85.2, 'intro: web key read back');
  ok((await ir('a%2Fb', 'PUT', '{}')).status === 400, 'intro: bad key refused');
  ok(![...mem.keys()].some((k) => k.includes('1.2.3.4')), 'intro: no raw IP kept');
  let last = 0; for (let i = 0; i < 125; i++) last = (await ir('k-rate', 'PUT', JSON.stringify({s: 1, e: 30, kind: 'intro', conf: 'chapters'}), '5.6.7.8')).status;
  ok(last === 429, 'intro: PUT rate limit');
  ok((await ir('k-rate', 'DELETE')).status === 405, 'intro: no DELETE');
}
{ // 11.8.0: the fixes of round 10
  const saved = globalThis.fetch;
  // a relayed answer varies by its target (the browser caches /p by these headers, never across targets)
  globalThis.fetch = async () => new Response('seg', {status: 200, headers: {'content-type': 'video/mp2t', 'cache-control': 'max-age=600'}});
  const r = await handle(req('https://api.real-debrid.com/rest/1.0/x'), env);
  const vary = String(r.headers.get('vary') || '').toLowerCase();
  ok(r.status === 200 && ['origin', 'x-tn-target', 'range', 'authorization'].every((k) => vary.split(', ').includes(k)), 'proxy: Vary names the target');
  // a thrown error answers a readable JSON 500 with CORS
  const boom = {DROP: {get: async () => { throw new Error('kv'); }, put: async () => { throw new Error('kv'); }, delete: async () => {}}};
  const b = await safeHandle(new Request('https://w.dev/drop/' + 'ab'.repeat(16), {headers: {origin: O}}), Object.assign({}, env, boom));
  ok(b.status === 500 && b.headers.get('access-control-allow-origin') === O && (await b.json()).error === 'internal', 'a thrown error -> JSON 500 with CORS');
  // aio misses count per IPv6 /64, not per address
  const kv2 = new Map(), D2 = {put: async (k, v) => { kv2.set(k, v); }, get: async (k) => kv2.get(k) || null, delete: async (k) => { kv2.delete(k); }};
  let st = 0;
  for (let i = 0; i < 25; i++) st = (await handle(new Request('https://w.dev/aio/' + String(i).padStart(64, '0'), {headers: {origin: O, 'cf-connecting-ip': '2001:db8:1:2::' + (i + 1).toString(16)}}), Object.assign({}, env, {DROP: D2}))).status;
  ok(st === 429, 'aio: misses from one IPv6 /64 are counted together');
  // limit counters live until their own period ends
  const now = 1700000000000;
  ok(!limitDone('ld:1.2.3.4:' + Math.floor(now / 86400000), now + 20 * 60000) && limitDone('ld:1.2.3.4:' + Math.floor(now / 86400000), now + 86400000)
     && limitDone('lm:2001:db8::/64:' + Math.floor(now / 600000), now + 600000) && !limitDone('lo:x:' + Math.floor(now / 3600000), now), 'xfer: limitDone by period');
  const m = new Map([['ld:1.2.3.4:' + Math.floor(Date.now() / 86400000), 7], ['lm:1.2.3.4:1', 3], ['s:old', {exp: 1}]]);
  let alarmAt = 0;
  const hub = new XferHub({storage: {list: async () => new Map(m), delete: async (k) => { m.delete(k); }, setAlarm: async (t) => { alarmAt = t; }}});
  await hub.alarm();
  ok(m.size === 1 && m.has('ld:1.2.3.4:' + Math.floor(Date.now() / 86400000)) && alarmAt > Date.now(), 'xfer: the alarm keeps the running day count (and a later alarm)');
  // arelay: a 206 longer than the limit, or with no Content-Range, is refused
  const kv3 = new Map(), D3 = {put: async (k, v) => { kv3.set(k, v); }, get: async (k) => kv3.get(k) || null, delete: async (k) => { kv3.delete(k); }};
  const e3 = Object.assign({}, env, {DROP: D3});
  const rq3 = (p, o = {}) => new Request('https://w.dev' + p, {method: o.m || 'GET', headers: Object.assign({origin: O, 'cf-connecting-ip': '9.9.9.9'}, o.h || {}), body: o.b});
  const tk = (await (await handle(rq3('/arelay/reg', {m: 'POST', b: JSON.stringify({u: 'https://cdn.example.com/s.mkv'})}), e3)).json()).tok;
  const get3 = () => handle(rq3('/arelay/' + tk + '?u=' + encodeURIComponent('https://cdn.example.com/s.mkv'), {h: {range: 'bytes=0-99'}}), e3);
  globalThis.fetch = async () => new Response(new Uint8Array(10), {status: 206, headers: {'content-range': 'bytes 0-99999999/999999999'}});
  ok((await get3()).status === 416, 'arelay: a 206 wider than the limit (no length) refused');
  globalThis.fetch = async () => new Response(new Uint8Array(10), {status: 206});
  ok((await get3()).status === 416, 'arelay: a 206 with no Content-Range refused');
  globalThis.fetch = async () => new Response(new Uint8Array(100), {status: 206, headers: {'content-range': 'bytes 0-99/1000'}});
  ok((await get3()).status === 206, 'arelay: a proper 206 still relayed');
  ok(!relayT('https://localhost./x', '') && !relayT('https://nas.local./x', ''), 'arelay: a trailing-dot local name refused');
  globalThis.fetch = saved;
}
{ // 11.11.0: round 11
  const objs = new Map();
  const NS = {idFromName: (n) => n, get: (id) => {
    if (!objs.has(id)) { const m = new Map(); objs.set(id, {m, o: new XferHub({storage: {get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); },
      delete: async (k) => { m.delete(k); }, list: async () => new Map(m), setAlarm: async () => {}}})}); }
    const x = objs.get(id); return {fetch: (u, init) => x.o.fetch(new Request(u, init))}; }};
  let kvPuts = 0;
  const K = new Map(), KV = {put: async (k, v) => { kvPuts++; K.set(k, v); }, get: async (k) => K.get(k) || null, delete: async (k) => { K.delete(k); }};
  const e = Object.assign({}, env, {XFER: NS, DROP: KV});
  const W = (p, o = {}) => handle(new Request('https://w.dev' + p, {method: o.m || 'GET', headers: Object.assign({origin: O, 'cf-connecting-ip': '8.8.4.4'}, o.h || {}), body: o.b}), e);
  // the sleep / link mailboxes live on the Durable Object, not in KV (1,000 KV writes a day on the free plan)
  const ch = 'ef'.repeat(16);
  for (let i = 0; i < 30; i++) await W('/sleep/' + ch, {m: 'PUT', b: JSON.stringify({v: 1, seq: i, state: 'DROWSY', conf: 0.5, tier: 'C', hr: 60})});
  const sg = await W('/sleep/' + ch);
  const sj = await sg.json();
  ok(sg.status === 200 && sj.state === 'DROWSY' && sj.seq === 29 && sj.age_s >= 0 && sj.hr === undefined && kvPuts === 0, 'sleep: 30 hub posts, no KV write');
  ok((await W('/link/' + ch, {m: 'PUT', b: new Uint8Array([3, 1, 4])})).status === 204 && kvPuts === 0, 'link: PUT on the Durable Object');
  const lg2 = await W('/link/' + ch);
  ok(lg2.status === 200 && new Uint8Array(await lg2.arrayBuffer()).join() === '3,1,4', 'link: read back');
  ok((await W('/link/' + ch, {m: 'DELETE'})).status === 204 && (await W('/link/' + ch)).status === 204, 'link: DELETE empties it');
  ok((await W('/sleep/' + ch, {m: 'DELETE'})).status === 204 && (await W('/sleep/' + ch)).status === 204, 'sleep: DELETE empties it');
  // a mailbox entry ends by its own time and the alarm removes it
  const hubSt = objs.get('mb:' + ch).m;
  await W('/link/' + ch, {m: 'PUT', b: new Uint8Array([1])});
  for (const [k, v] of hubSt) if (k.startsWith('b:')) v.exp = Date.now() - 1;
  ok((await W('/link/' + ch)).status === 204, 'link: an ended entry reads as empty');
  const al = new Map([['b:l', {exp: 1, b: new Uint8Array([1])}]]);
  await new XferHub({storage: {list: async () => new Map(al), delete: async (k) => { al.delete(k); }, setAlarm: async () => {}}}).alarm();
  ok(al.size === 0, 'mailbox: the alarm removes an ended entry');
  // a Hebrew / Russian device name passes the Durable Object call (a header takes Latin-1 only)
  const op = await W('/xfer/open', {m: 'POST', b: JSON.stringify({role: 'send', c: 'Y29tbWl0bWVudA', info: {kind: 'kodi', name: 'קודי סלון · Гостиная'}})});
  const oj = await op.json();
  const lk = await (await W('/xfer/code/' + oj.code)).json();
  ok(op.status === 200 && lk.info && lk.info.name === 'קודי סלון · Гостиная', 'xfer: a Hebrew / Russian device name arrives intact');
  ok((await W('/xfer/' + oj.sid + '/join', {m: 'POST', b: JSON.stringify({y: 'cmVjZWl2ZXJrZXk', info: {kind: 'tv', name: 'טלוויזיה'}})})).status === 204
     && (await (await W('/xfer/' + oj.sid + '/peer?as=o')).json()).join.info.name === 'טלוויזיה', 'xfer: and in a join');
  // a chunked body (no Content-Length) larger than the limit is refused without being read whole
  const big = (n) => new ReadableStream({start(c) { for (let i = 0; i < n; i++) c.enqueue(new Uint8Array(1024)); c.close(); }});
  const bodyReq = (p, n) => new Request('https://w.dev' + p, {method: p === '/drop' ? 'POST' : 'PUT', headers: {origin: O}, body: big(n), duplex: 'half'});
  ok((await handle(bodyReq('/link/' + ch, 3), e)).status === 413, 'link: a chunked 3 KB body refused');
  ok((await handle(bodyReq('/link/' + ch, 1), e)).status === 204, 'link: a chunked 1 KB body taken');
  ok((await handle(bodyReq('/drop', 3 * 1024 + 1), e)).status === 413, 'drop: a chunked body over 3 MB refused');
  ok((await handle(new Request('https://w.dev/p', {method: 'POST', headers: {origin: O, 'x-tn-target': 'https://api.real-debrid.com/rest/1.0/x'}, body: big(5 * 1024 + 1), duplex: 'half'}), e)).status === 413, 'proxy: a chunked body over 5 MB refused');
  // without a Durable Object the mailboxes still work on KV
  const e2 = Object.assign({}, env, {DROP: KV});
  ok((await handle(new Request('https://w.dev/sleep/' + ch, {method: 'PUT', headers: {origin: O}, body: JSON.stringify({v: 1, state: 'AWAKE'})}), e2)).status === 204
     && typeof K.get('s:' + ch) === 'string', 'sleep: KV fallback when no Durable Object is bound');
}
console.log(fails ? 'WORKER TESTS FAILED ' + fails : 'WORKER TESTS OK'); process.exit(fails ? 1 : 0);
