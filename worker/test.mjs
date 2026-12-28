// node test.mjs - offline checks of the Worker with a mocked upstream fetch
import {handle, allowed, SECRET_HOSTS, XferHub, xferOp, XFER, netKey, AR_RD, safeHandle, limitDone, relayTarget as relayT} from './index.js';
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const O = 'https://bennymat93.github.io', env = {ALLOW_ORIGINS: O, ALLOW_HOSTS: ''};
let seen = null;
globalThis.fetch = async (u, init) => { seen = {u, init};
  if (u.includes('redir')) return new Response(null, {status: 302, headers: {location: 'https://evil.example/x'}});
  return new Response('{"x":1}', {status: 200, headers: {'content-type': 'application/json', 'set-cookie': 'a=1; Path=/'}}); };
const req = (t, o = {}) => new Request('https://w.dev/p', {method: o.m || 'GET', headers: Object.assign({origin: O}, t ? {'x-tn-target': t} : {}, o.h || {}), body: o.b});
for (const t of ['https://api.real-debrid.com/rest/1.0/user', 'https://api.torbox.app/v1/api/torrents/mylist', 'https://api.torbox.app/v1/api/usenet/mylist', 'https://api.torbox.app/v1/api/webdl/mylist', 'https://search-api.torbox.app/usenet/imdb:tt1', 'https://stremthru.13377001.xyz/v0/store/user',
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
  'https://api.real-debrid.com.evil.com/', 'https://api.torbox.app/v1/api/integration/jobs', 'https://search-api.torbox.app/meta/x', 'https://u:p@api.real-debrid.com/', 'https://api.real-debrid.com:8443/', '']) {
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
{ // 11.14.x: the PIN-protected APK download (/dl): a page for the Downloader app, a 10-minute token, the app's header PIN
  const {DL, dlToken, dlTokenOk, dlForget, dlSame} = await import('./index.js');
  const saved = globalThis.fetch;
  const PIN = '482915', GHT = 'github_pat_' + 'x'.repeat(40);
  const kvd = new Map(), KVD = {put: async (k, v) => { kvd.set(k, v); }, get: async (k) => (kvd.has(k) ? kvd.get(k) : null), delete: async (k) => { kvd.delete(k); }};
  const de = Object.assign({}, env, {DROP: KVD, DL_PIN: PIN, GH_DL_TOKEN: GHT});
  const APK = new Uint8Array(3000).map((_, i) => i & 255), OLD = new Uint8Array(1500).fill(4), HAND = new Uint8Array(700).fill(9);
  // the draft: the site's version (111405, see the version.json below), an older one, and a file put there by hand
  let calls = [], assetId = 77, draft = true, storageAuth = 'unset', siteHas = true;
  const files = () => Object.assign(siteHas ? {[assetId]: ['TeleNova-111405.apk', APK]} : {}, {60: ['TeleNova-111404.apk', OLD], 61: ['TeleNova.apk', HAND]});
  globalThis.fetch = async (u, init = {}) => {
    u = String(u); const hd = new Headers(init.headers || {}); calls.push({u, auth: hd.get('authorization'), accept: hd.get('accept'), range: hd.get('range')});
    if (u.startsWith('https://api.github.com/repos/bennymat93/TeleNova/releases?')) {
      if (hd.get('authorization') !== 'Bearer ' + GHT) return new Response('{}', {status: 401});
      const pub = Array.from({length: 100}, (_, i) => ({id: i + 1, tag_name: 'ios-1.0.' + i, draft: false, assets: [{id: 900 + i, name: 'TeleNova.apk', state: 'uploaded', size: 1}]}));
      const page = Number(new URL(u).searchParams.get('page'));
      // the draft sits on the second page (older than 100 public releases); a public TeleNova.apk elsewhere is never taken
      if (page === 1) return Response.json(pub);
      return Response.json([{id: 5, tag_name: 'apk-private', draft, assets: Object.entries(files()).map(([id, [name, b]]) => ({id: Number(id), name, state: 'uploaded', size: b.length}))
        .concat([{id: 1, name: 'x.txt', state: 'uploaded', size: 1}, {id: 2, name: 'TeleNova-111406.apk', state: 'starter', size: 5}])}]);
    }
    if (u.startsWith('https://api.github.com/repos/bennymat93/TeleNova/releases/assets/')) {
      if (hd.get('accept') !== 'application/octet-stream' || hd.get('authorization') !== 'Bearer ' + GHT) return new Response('', {status: 415});
      const id = u.slice(u.lastIndexOf('/') + 1);
      if (!files()[id]) return new Response('', {status: 404});
      return new Response(null, {status: 302, headers: {location: 'https://release-assets.githubusercontent.com/x/' + id + '?sig=abc'}});
    }
    if (u.startsWith('https://release-assets.githubusercontent.com/')) {
      storageAuth = hd.get('authorization');
      const APK = files()[new URL(u).pathname.split('/').pop()][1];
      const rg = /^bytes=(\d+)-(\d*)$/.exec(hd.get('range') || '');
      if (rg) { const a = Number(rg[1]), b = rg[2] ? Number(rg[2]) : APK.length - 1;
        return new Response(APK.slice(a, b + 1), {status: 206, headers: {'content-range': 'bytes ' + a + '-' + b + '/' + APK.length, 'content-length': String(b - a + 1)}}); }
      return new Response(APK, {status: 200, headers: {'content-length': String(APK.length), 'content-type': 'application/octet-stream'}});
    }
    if (u === DL.VERSION) return new Response('{"versionName":"11.14.5","versionCode":111405,"file":"TeleNova.apk","sha256":"' + 'a'.repeat(64) + '"}', {status: 200});
    return new Response('nope', {status: 599});
  };
  // a TV browser: no Origin header at all
  const tv = (p, o = {}) => handle(new Request('https://helper.dev' + p, {method: o.m || 'GET', redirect: 'manual',
    headers: Object.assign({'cf-connecting-ip': o.ip || '203.0.113.7'}, o.b ? {'content-type': 'application/x-www-form-urlencoded'} : {}, o.h || {}), body: o.b}), o.env || de);
  const page = await tv('/dl');
  const html = await page.text();
  ok(page.status === 200 && /text\/html/.test(page.headers.get('content-type')) && html.includes('dir="rtl"') && html.includes('Download')
     && (html.match(/data-k="\d"/g) || []).length === 10 && html.includes('data-k="del"') && html.includes('data-k="go"'), 'dl: the page has a 0-9 pad, Delete and Download, Hebrew RTL first');
  ok(!/(src|href)="(https?:)?\/\//.test(html) && !html.includes(PIN) && !html.includes(GHT) && /default-src 'none'/.test(page.headers.get('content-security-policy')), 'dl: no outside resource, no secret in the page');
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  ok(!/=>|`|\blet\b|\bconst\b|\bclass\b/.test(script), 'dl: the page script is plain ES5');
  { // the page script on a tiny fake DOM: remote arrows + OK, number keys, delete, submit
    const {parse} = await import('/opt/node-tools/node_modules/acorn/dist/acorn.mjs').catch(() => ({}));
    if (parse) { let es5 = true; try { parse(script, {ecmaVersion: 5}); } catch (e) { es5 = false; } ok(es5, 'dl: the page script parses as ECMAScript 5 (acorn)'); }
    const btns = [...html.matchAll(/<button type="button" data-k="([^"]+)" data-r="(\d)" data-c="(\d)"(?: class="([^"]*)")?/g)].map((x) => ({
      k: x[1], className: x[4] || '', getAttribute(a) { return {'data-k': x[1], 'data-r': x[2], 'data-c': x[3]}[a]; }, focus() { focused = this; } }));
    let focused = null, submitted = null;
    const els = {dots: {innerHTML: ''}, pin: {value: ''}, f: {submit() { submitted = els.pin.value; }}};
    const doc = {getElementsByTagName: () => btns, getElementById: (i) => els[i], onkeydown: null};
    new Function('document', 'window', script)(doc, {});
    const key = (c) => doc.onkeydown({keyCode: c, preventDefault() {}});
    ok(focused && focused.k === '1' && /\bf\b/.test(focused.className), 'dl: the focus starts on the pad (1) with a ring');
    key(39); key(40); ok(focused.k === '5', 'dl: arrows move over the pad (left-to-right even on an RTL page)');
    key(13); key(37); key(13); key(40); key(13);
    ok(els.dots.innerHTML.split('\u25CF').length - 1 === 3, 'dl: OK types the focused digit (5, 4, 7 = 3 dots)');
    key(40); ok(focused.k === 'del', 'dl: down from 7 is Delete');
    key(13); key(8); ok(els.dots.innerHTML.split('\u25CF').length - 1 === 1, 'dl: OK on Delete and Backspace each delete one');
    key(55); key(51); key(57); ok(focused.k === 'go', 'dl: a number key types and moves the focus to Download');
    key(13); ok(submitted === '5739', 'dl: Download submits the typed PIN');
    submitted = null; const go = btns.find((b) => b.k === 'go');
    btns.find((b) => b.k === 'del').onclick.call(btns.find((b) => b.k === 'del'));
    for (let i = 0; i < 4; i++) btns.find((b) => b.k === 'del').onclick.call(btns.find((b) => b.k === 'del'));
    go.onclick.call(go); ok(submitted === null, 'dl: under 4 digits nothing is sent');
  }
  const form = (pin, ip) => tv('/dl', {m: 'POST', b: 'pin=' + encodeURIComponent(pin), ip});
  const right = await form(PIN);
  const loc = right.headers.get('location') || '';
  ok(right.status === 303 && /^https:\/\/helper\.dev\/dl\/apk\?t=\d+\.[A-Za-z0-9_-]{43}$/.test(loc) && !loc.includes(PIN), 'dl: the right PIN -> 303 to /dl/apk with a token');
  calls = [];
  const got = await tv(new URL(loc).pathname + new URL(loc).search);
  const body = new Uint8Array(await got.arrayBuffer());
  ok(got.status === 200 && got.headers.get('content-type') === 'application/vnd.android.package-archive' && /attachment; filename="BN-Stream\.apk"/.test(got.headers.get('content-disposition'))
     && got.headers.get('content-length') === String(APK.length) && body.length === APK.length && body[2999] === APK[2999], 'dl: the token streams the APK (type, length, attachment)');
  ok(calls.some((c) => /releases\?per_page=/.test(c.u) && c.auth === 'Bearer ' + GHT) && calls.some((c) => c.u.endsWith('/releases/assets/77') && c.accept === 'application/octet-stream') && calls.some((c) => c.u === DL.VERSION)
     && storageAuth === null, 'dl: the draft is found on a later page, the file the SITE\'s version.json names is served, and the signed storage address gets no Authorization');
  calls = [];
  ok((await tv(new URL(loc).pathname + new URL(loc).search)).status === 200 && !calls.some((c) => /releases\?/.test(c.u)), 'dl: the asset id is kept for a minute (no second listing)');
  const part = await tv(new URL(loc).pathname + new URL(loc).search, {h: {range: 'bytes=1000-'}});
  ok(part.status === 206 && part.headers.get('content-range') === 'bytes 1000-2999/3000' && (await part.arrayBuffer()).byteLength === 2000, 'dl: a resumed download (Range) is answered 206');
  const hd = await tv(new URL(loc).pathname + new URL(loc).search, {m: 'HEAD'});
  ok(hd.status === 200 && hd.headers.get('content-length') === '3000', 'dl: HEAD answers the length');
  assetId = 78;   // a new upload (--clobber) has a new asset id: the cached id gets a 404 and is looked up again
  ok((await tv(new URL(loc).pathname + new URL(loc).search)).status === 200, 'dl: a replaced asset is found again');
  { // which file: the version the app asks for, else the site's, else TeleNova.apk
    const v4 = await tv('/dl/apk?v=111404', {h: {'x-tn-pin': PIN}, ip: '192.0.2.30'});
    ok(v4.status === 200 && (await v4.arrayBuffer()).byteLength === 1500, 'dl: the app gets the version it asked for (?v=, an older one kept in the draft)');
    const v9 = await tv('/dl/apk?v=999999', {h: {'x-tn-pin': PIN}, ip: '192.0.2.30'});
    ok(v9.status === 200 && (await v9.arrayBuffer()).byteLength === 3000, 'dl: a version not in the draft -> the site\'s version');
    dlForget(); siteHas = false;   // an android-* build not merged yet: the site still names 111405, the draft lacks it
    const vh = await tv('/dl/apk', {h: {'x-tn-pin': PIN}, ip: '192.0.2.30'});
    ok(vh.status === 200 && (await vh.arrayBuffer()).byteLength === 700, 'dl: no file for the site\'s version -> TeleNova.apk (put there by hand)');
    siteHas = true; dlForget();
    const {dlPick} = await import('./index.js');
    ok(dlPick({}, '1', '2') === null && dlPick({'TeleNova-1.apk': 1, 'TeleNova.apk': 3}, '../x', '1') === 1 && dlPick({'TeleNova.apk': 3}, '', '') === 3, 'dl: dlPick');
  }
  // wrong PINs: the page again with the tries left, then locked for 10 minutes per network (also for the right PIN)
  const w1 = await form('000000', '198.51.100.1');
  const w1t = await w1.text();
  ok(w1.status === 401 && w1t.includes('נשארו 4') && w1t.includes('data-k="go"') && !w1t.includes('000000'), 'dl: a wrong PIN -> the page again, 4 tries left, the PIN not echoed');
  for (let i = 0; i < 3; i++) await form('11111' + i, '198.51.100.1');
  const w5 = await form('999999', '198.51.100.1');
  ok(w5.status === 429 && !(await w5.text()).includes('data-k="go"'), 'dl: the 5th wrong PIN locks this network');
  ok((await form(PIN, '198.51.100.1')).status === 429, 'dl: while locked even the right PIN is refused');
  ok((await form(PIN, '198.51.100.2')).status === 303, 'dl: another network is not locked');
  const fk = [...kvd.keys()].filter((k) => k.startsWith('dlfail:'));
  ok(fk.length === 1 && !fk[0].includes('198.51') && Number(kvd.get(fk[0])) === 5, 'dl: the count is in KV under dlfail:, the address only hashed');
  let ttl = 0; const KVT = Object.assign({}, KVD, {put: async (k, v, o) => { ttl = o && o.expirationTtl; kvd.set(k, v); }});
  await tv('/dl', {m: 'POST', b: 'pin=1', ip: '198.51.100.9', env: Object.assign({}, de, {DROP: KVT})});
  ok(ttl === 600, 'dl: a wrong try is kept 600 s');
  ok((await form('')).status === 400, 'dl: an empty PIN asks again (not counted)');
  { // KV trouble never means unlimited guesses: a read or a write that fails locks
    const KVR = {get: async () => { throw new Error('kv'); }, put: async () => {}, delete: async () => {}};
    const KVW = {get: async () => null, put: async () => { throw new Error('KV PUT failed: 429'); }, delete: async () => {}};
    ok((await tv('/dl', {m: 'POST', b: 'pin=' + PIN, env: Object.assign({}, de, {DROP: KVR})})).status === 429, 'dl: a KV read that fails locks (even the right PIN)');
    ok((await tv('/dl', {m: 'POST', b: 'pin=000000', env: Object.assign({}, de, {DROP: KVW})})).status === 429
       && (await tv('/dl', {m: 'POST', b: 'pin=' + PIN, env: Object.assign({}, de, {DROP: KVW})})).status === 303, 'dl: a wrong PIN that cannot be counted locks; the right one still works');
  }
  // tokens: expired, forged, from another PIN
  const cfg = {pin: PIN, tok: GHT};
  const old = await dlToken(cfg, Date.now() - 11 * 60 * 1000);
  ok(!(await dlTokenOk(cfg, old)) && (await tv('/dl/apk?t=' + old)).status === 403, 'dl: a token older than 10 minutes is refused');
  const fresh = await dlToken(cfg);
  const forged = fresh.replace(/^\d+/, (n) => String(Number(n) + 30));
  ok((await tv('/dl/apk?t=' + forged)).status === 403 && (await tv('/dl/apk?t=' + fresh.slice(0, -1) + (fresh.endsWith('A') ? 'B' : 'A'))).status === 403, 'dl: a forged token is refused');
  ok((await tv('/dl/apk?t=' + (await dlToken({pin: '123456', tok: GHT})))).status === 403 && (await tv('/dl/apk')).status === 403, 'dl: a token of another PIN, or none, is refused');
  ok((await tv('/dl/apk?t=' + (await dlToken(cfg, Date.now() + 3600 * 1000)))).status === 403, 'dl: a token that claims a far expiry is refused');
  // the app's updater: header PIN, JSON errors, the same limit
  const appGet = (pin, ip) => tv('/dl/apk', {h: {'x-tn-pin': pin}, ip});
  const a1 = await appGet(PIN, '192.0.2.10');
  ok(a1.status === 200 && (await a1.arrayBuffer()).byteLength === 3000, 'dl: X-TN-Pin with the right PIN streams the APK');
  const a2 = await appGet('1234', '192.0.2.11');
  ok(a2.status === 401 && /json/.test(a2.headers.get('content-type')) && (await a2.json()).error === 'pin', 'dl: X-TN-Pin wrong -> 401 JSON');
  for (let i = 0; i < 4; i++) await appGet('1234', '192.0.2.11');
  const a3 = await appGet(PIN, '192.0.2.11');
  ok(a3.status === 429 && a3.headers.get('retry-after') === '600', 'dl: X-TN-Pin is limited the same way (429 + Retry-After)');
  ok((await tv('/dl/apk', {h: {'x-tn-pin': PIN}, ip: '2001:db8:5:5::1'})).status === 200, 'dl: IPv6 client works');
  // the secrets / the draft missing
  for (const [label, e2] of [['no secrets', Object.assign({}, env, {DROP: KVD})], ['no PIN', Object.assign({}, de, {DL_PIN: ''})], ['a PIN of letters', Object.assign({}, de, {DL_PIN: 'abcd'})],
    ['no GitHub token', Object.assign({}, de, {GH_DL_TOKEN: ''})], ['no KV', Object.assign({}, de, {DROP: undefined})]]) {
    const r1 = await tv('/dl', {env: e2}), t1 = await r1.text();
    const r2 = await tv('/dl', {m: 'POST', b: 'pin=' + PIN, env: e2});
    const r3 = await tv('/dl/apk', {h: {'x-tn-pin': PIN}, env: e2});
    ok(r1.status === 503 && t1.includes('not set up') && r2.status === 503 && r3.status === 503 && (await r3.json()).error === 'notset', 'dl: ' + label + ' -> 503 "not set up yet"');
  }
  dlForget(); draft = false;   // a PUBLISHED release named apk-private is not the private draft
  const nd = await tv('/dl/apk', {h: {'x-tn-pin': PIN}, ip: '192.0.2.20'});
  ok(nd.status === 503 && (await nd.json()).error === 'noapk', 'dl: no draft release -> 503 noapk');
  draft = true; dlForget();
  const badTok = Object.assign({}, de, {GH_DL_TOKEN: 'github_pat_' + 'y'.repeat(40)});
  const bt = await tv('/dl/apk', {h: {'x-tn-pin': PIN}, ip: '192.0.2.21', env: badTok});
  const btTxt = await bt.text();
  ok(bt.status === 503 && !btTxt.includes('github_pat') && !btTxt.includes('401'), 'dl: a refused GitHub token -> 503, nothing of it shown');
  dlForget();
  const vr = await tv('/dl/version');
  ok(vr.status === 200 && (await vr.json()).versionCode === 111405 && /json/.test(vr.headers.get('content-type')), 'dl: /dl/version passes the public version.json');
  ok((await tv('/dl/nothing')).status === 404 && (await tv('/dl', {m: 'PUT', b: 'x'})).status === 405, 'dl: other paths / methods refused');
  ok(await dlSame('abc', 'abc') && !(await dlSame('abc', 'abd')) && !(await dlSame('abc', 'abcd')), 'dl: constant-time compare');
  // the existing routes still answer as before (with an Origin), and still refuse a request without one
  ok((await (await handle(new Request('https://w.dev/ping', {headers: {origin: O}}), de)).json()).app === 'telenova-helper', 'dl: /ping still answers');
  ok((await handle(new Request('https://w.dev/ping'), de)).status === 403 && (await handle(new Request('https://w.dev/drop/' + 'ab'.repeat(16)), de)).status === 403, 'dl: other routes still need an allowed origin');
  ok((await handle(new Request('https://w.dev/dlx', {headers: {origin: O}}), de)).status === 403, 'dl: /dlx is not a /dl route');
  globalThis.fetch = saved;
}
{ // 11.14.x: the Google Drive sign-in with a code (/gdtv/code, /gdtv/token) - the secret stays in the Worker
  const {GDTV, gdtvScopes} = await import('./index.js');
  const ID = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com', SECRET = 'GOCSPX-test_secret_ABC123';
  const ge = Object.assign({}, env, {GD_TV_ID: ID, GD_TV_SECRET: SECRET});
  const saved = globalThis.fetch;
  let up = [], answer = null;
  globalThis.fetch = async (u, init) => { up.push({u: String(u), init}); return answer ? answer() : new Response('{}', {status: 200}); };
  const post = (p, body, o = {}) => handle(new Request('https://w.dev' + p, {method: o.m || 'POST', headers: Object.assign({origin: o.origin || O, 'content-type': 'application/x-www-form-urlencoded'}, o.h || {}),
    body: o.m === 'GET' ? undefined : body}), o.env || ge);
  const json = (o, st) => () => new Response(JSON.stringify(o), {status: st || 200, headers: {'content-type': 'application/json'}});
  // not set up: 503 notset, nothing sent to Google
  for (const [label, e2] of [['no secrets', env], ['no secret', Object.assign({}, env, {GD_TV_ID: ID})], ['a bad id', Object.assign({}, ge, {GD_TV_ID: 'nope'})]]) {
    up = [];
    const r = await post('/gdtv/code', '', {env: e2});
    ok(r.status === 503 && (await r.json()).error === 'notset' && !up.length && r.headers.get('access-control-allow-origin') === O, 'gdtv: ' + label + ' -> 503 notset, nothing sent');
  }
  // the code: the client id is added, the scopes are the Drive ones, the secret is not sent (the code call needs none)
  up = []; answer = json({device_code: 'AH-1Ng' + 'x'.repeat(40), user_code: 'GQVQ-JKEC', verification_url: 'https://www.google.com/device', expires_in: 1800, interval: 5, extra: 'dropped'});
  const rc = await post('/gdtv/code', 'scope=' + encodeURIComponent(GDTV.SCOPES.join(' ')));
  const jc = await rc.json(), fc = new URLSearchParams(up[0].init.body);
  ok(rc.status === 200 && jc.user_code === 'GQVQ-JKEC' && !('extra' in jc) && up[0].u === 'https://oauth2.googleapis.com/device/code', 'gdtv: code -> Google device/code, the answer passed (known fields only)');
  ok(fc.get('client_id') === ID && fc.get('scope') === GDTV.SCOPES.join(' ') && !fc.has('client_secret'), 'gdtv: code carries the client id and the Drive scopes, no secret');
  up = []; await post('/gdtv/code', '');
  ok(new URLSearchParams(up[0].init.body).get('scope') === GDTV.SCOPES.join(' '), 'gdtv: no scope asked -> drive.file + drive.appdata');
  up = [];
  ok((await post('/gdtv/code', 'scope=' + encodeURIComponent('https://www.googleapis.com/auth/drive'))).status === 400 && !up.length, 'gdtv: the full drive scope is refused');
  ok((await post('/gdtv/code', 'scope=openid%20email')).status === 400 && !up.length, 'gdtv: other scopes are refused');
  ok(gdtvScopes(GDTV.SCOPES[0]) === GDTV.SCOPES[0] && gdtvScopes('') === GDTV.SCOPES.join(' ') && gdtvScopes('x') === null, 'gdtv: scope check');
  // the token poll: the secret is added for Google, never returned
  up = []; answer = json({error: 'authorization_pending', error_description: 'Precondition Required'}, 428);
  const rp = await post('/gdtv/token', new URLSearchParams({grant_type: GDTV.DEVICE_GRANT, device_code: 'AH-1Ng' + 'x'.repeat(40)}).toString());
  const fp = new URLSearchParams(up[0].init.body);
  ok(rp.status === 428 && (await rp.json()).error === 'authorization_pending' && up[0].u === 'https://oauth2.googleapis.com/token', 'gdtv: pending passes with its status');
  ok(fp.get('client_secret') === SECRET && fp.get('client_id') === ID && fp.get('grant_type') === GDTV.DEVICE_GRANT, 'gdtv: the secret goes to Google only');
  up = []; answer = json({access_token: 'ya29.' + 'a'.repeat(60), expires_in: 3599, refresh_token: '1//0g' + 'r'.repeat(40), scope: GDTV.SCOPES.join(' '), token_type: 'Bearer', id_token: 'dropped', client_secret: SECRET});
  const rt = await post('/gdtv/token', new URLSearchParams({grant_type: GDTV.DEVICE_GRANT, device_code: 'AH-1Ng' + 'x'.repeat(40)}).toString());
  const tt = await rt.text();
  ok(rt.status === 200 && JSON.parse(tt).access_token.startsWith('ya29.') && JSON.parse(tt).refresh_token && !tt.includes(SECRET) && !tt.includes('id_token'), 'gdtv: the token comes back, the secret never');
  up = []; answer = json({access_token: 'ya29.' + 'b'.repeat(60), expires_in: 3599, scope: 'https://www.googleapis.com/auth/drive', token_type: 'Bearer'});
  ok((await post('/gdtv/token', new URLSearchParams({grant_type: 'refresh_token', refresh_token: '1//0g' + 'r'.repeat(40)}).toString())).status === 502, 'gdtv: a token of another scope is not handed out');
  answer = json({access_token: 'ya29.' + 'c'.repeat(60), expires_in: 3599, scope: GDTV.SCOPES[0], token_type: 'Bearer'});
  up = [];
  const rr = await post('/gdtv/token', new URLSearchParams({grant_type: 'refresh_token', refresh_token: '1//0g' + 'r'.repeat(40)}).toString());
  ok(rr.status === 200 && (await rr.json()).access_token && new URLSearchParams(up[0].init.body).get('refresh_token') === '1//0g' + 'r'.repeat(40), 'gdtv: refresh of the TV sign-in');
  // other grants / bad input / other origins / methods / sizes
  up = [];
  for (const [label, body] of [['authorization_code', 'grant_type=authorization_code&code=abc&redirect_uri=x'], ['password', 'grant_type=password&username=a&password=b'],
    ['client_credentials', 'grant_type=client_credentials'], ['no grant', 'device_code=abcdefghij'], ['a bad device code', 'grant_type=' + encodeURIComponent(GDTV.DEVICE_GRANT) + '&device_code=a%20b'],
    ['a bad refresh token', 'grant_type=refresh_token&refresh_token=x']]) {
    ok((await post('/gdtv/token', body)).status === 400, 'gdtv: ' + label + ' refused');
  }
  ok(!up.length, 'gdtv: nothing refused reached Google');
  ok((await post('/gdtv/code', '', {origin: 'https://evil.io'})).status === 403 && !up.length, 'gdtv: another origin is refused');
  ok((await post('/gdtv/code', '', {m: 'GET'})).status === 405, 'gdtv: GET refused');
  { // 23/12: the status probe - set up or not, never a secret, nothing asked of Google
    up = [];
    const s1 = await post('/gdtv/status', '', {m: 'GET'}), t1 = await s1.text();
    ok(s1.status === 200 && JSON.parse(t1).ok === true && !t1.includes(SECRET) && !t1.includes(ID) && s1.headers.get('access-control-allow-origin') === O, 'gdtv: status set up -> 200 ok, no id or secret');
    const s2 = await post('/gdtv/status', '', {m: 'GET', env});
    ok(s2.status === 503 && (await s2.json()).error === 'notset', 'gdtv: status not set up -> 503 notset');
    ok((await post('/gdtv/status', '')).status === 405, 'gdtv: status by POST refused');
    ok((await post('/gdtv/status', '', {m: 'GET', origin: 'https://evil.io'})).status === 403, 'gdtv: status from another origin refused');
    ok(!up.length, 'gdtv: the status asks nothing of Google');
  }
  ok((await post('/gdtv/other', '')).status === 404 && (await post('/gdtv', '')).status === 404, 'gdtv: other paths refused');
  ok((await post('/gdtv/token', 'x'.repeat(GDTV.MAX_BODY + 1))).status === 413 && !up.length, 'gdtv: a large body refused');
  answer = () => { throw new Error('offline'); };
  ok((await post('/gdtv/code', '')).status === 502, 'gdtv: Google unreachable -> 502');
  answer = () => new Response('<html>', {status: 500});
  ok((await post('/gdtv/code', '')).status === 502, 'gdtv: a non-JSON answer -> 502');
  answer = () => new Response('{"error":"' + 'x'.repeat(GDTV.MAX_ANSWER) + '"}', {status: 200});
  ok((await post('/gdtv/code', '')).status === 502, 'gdtv: an oversized answer -> 502');
  answer = null;
  globalThis.fetch = saved;
}

// ------------------------------------------------------------------------------------------------ 11.15 AI routes (ai.js)
{
  const AIm = await import('./ai.js');
  const TOK = 'tok-0123456789abcdefXYZ';
  const kvm = new Map(), KV = {put: async (k, v) => { kvm.set(k, v); }, get: async (k) => (kvm.has(k) ? kvm.get(k) : null), delete: async (k) => { kvm.delete(k); }};
  const runs = [];
  let answer = null;
  const AIB = {run: async (model, inp) => { runs.push({model, inp}); if (typeof answer === 'function') return answer(model, inp); return answer; }};
  const base = {ALLOW_ORIGINS: O, DROP: KV, AI: AIB, TLIB_TOKEN: TOK};
  const call = (p, o = {}) => handle(new Request('https://w.dev' + p, {method: o.m || 'GET', headers: Object.assign({}, o.origin === false ? {} : {origin: o.origin || O},
    o.tok === null ? {} : {'x-tlib-token': o.tok || TOK}, o.ip ? {'cf-connecting-ip': o.ip} : {}, o.h || {}), body: o.b}), Object.assign({}, base, o.env || {}));
  AIm.aiResetForTests();
  ok((await call('/status', {env: {TLIB_TOKEN: ''}})).status === 404, 'ai: no TLIB_TOKEN secret -> 404 off');
  ok((await call('/status', {env: {TLIB_TOKEN: 'short'}})).status === 404, 'ai: a secret under 16 characters counts as none');
  const st = await call('/status');
  const sj = await st.json();
  ok(st.status === 200 && sj.asr && sj.tr && !sj.lib && sj.cap === 9000 && sj.left === 9000 && st.headers.get('access-control-allow-origin') === O, 'ai: /status with the token, CORS for the app');
  ok((await call('/status', {origin: false})).status === 200, 'ai: no Origin (Kodi / the PC) is allowed with the token');
  ok((await call('/status', {origin: 'https://evil.example'})).status === 403, 'ai: a foreign web page is refused even with the token');
  { const lo = await call('/status', {origin: 'http://127.0.0.1:47615'});
    ok(lo.status === 200 && lo.headers.get('access-control-allow-origin') === 'http://127.0.0.1:47615', 'ai: the iPhone / Mac offline copy (127.0.0.1:47615) is allowed on the AI routes'); }
  ok((await handle(new Request('https://w.dev/p', {headers: {origin: 'http://127.0.0.1:47615', 'x-tn-target': 'https://api.real-debrid.com/'}}), base)).status === 403, 'ai: that origin is still refused by the relay');
  const pf = await call('/asr', {m: 'OPTIONS', tok: null, h: {'access-control-request-method': 'POST', 'access-control-request-headers': 'x-tlib-token,x-tn-prompt,content-type'}});
  ok(pf.status === 204 && /x-tlib-token/.test(pf.headers.get('access-control-allow-headers')) && /x-tn-prompt/.test(pf.headers.get('access-control-allow-headers')), 'ai: preflight names the token and prompt headers');
  const nt = await call('/status', {tok: null});
  ok(nt.status === 401 && (await nt.json()).error === 'token', 'ai: no token -> 401');
  let lastBad = 0;
  for (let i = 0; i < 10; i++) lastBad = (await call('/status', {tok: 'wrong-wrong-wrong-wrong', ip: '9.9.9.9'})).status;
  ok(lastBad === 401, 'ai: wrong tokens are counted');
  const locked = await call('/status', {ip: '9.9.9.9'});
  ok(locked.status === 429 && (await locked.json()).error === 'locked' && locked.headers.get('retry-after') === '600', 'ai: 10 wrong tokens lock that network, the right token too');
  ok((await call('/status', {ip: '8.8.8.8'})).status === 200, 'ai: another network is not locked');
  kvm.clear();
  // /asr: the base64 body goes to the model as it came (no decoding in the Worker); the prompt header; Whisper options
  const B64A = 'AAAAGGZ0eXBNNEEg' + 'QUFBQ'.repeat(800) + 'AAA=';
  answer = {transcription_info: {language: 'en', duration: 20}, text: 'x', segments: [
    {start: 0.5, end: 2, text: ' Hello there. ', avg_logprob: -0.1, no_speech_prob: 0.01, compression_ratio: 1.2},
    {start: 3, end: 4, text: 'Go!', avg_logprob: -0.2, no_speech_prob: 0.02, compression_ratio: 1.1},
    {start: 4, end: 5, text: 'Go!', avg_logprob: -0.2, no_speech_prob: 0.02, compression_ratio: 1.1},
    {start: 5, end: 6, text: 'Go!', avg_logprob: -0.2, no_speech_prob: 0.02, compression_ratio: 1.1},
    {start: 7, end: 9, text: 'Thanks for watching!', avg_logprob: -0.9, no_speech_prob: 0.7, compression_ratio: 1},
    {start: 10, end: 12, text: 'la la la la la la la la', avg_logprob: -0.3, no_speech_prob: 0.1, compression_ratio: 3.1},
    {start: 13, end: 14, text: 'mm', avg_logprob: -1.5, no_speech_prob: 0.95, compression_ratio: 1}]};
  const ar = await call('/asr?lang=en&dur=20&mime=audio%2Faac', {m: 'POST', b: B64A, h: {'x-tn-prompt': encodeURIComponent('Breaking Bad. Walter, Jesse.\nPrevious line')}});
  const aj = await ar.json();
  const r0 = runs[runs.length - 1];
  ok(ar.status === 200 && r0.model === '@cf/openai/whisper-large-v3-turbo' && r0.inp.audio === B64A, 'asr: the base64 text reaches Whisper unchanged');
  ok(r0.inp.language === 'en' && r0.inp.vad_filter === true && r0.inp.condition_on_previous_text === false && r0.inp.initial_prompt === 'Breaking Bad. Walter, Jesse. Previous line' && r0.inp.beam_size === 5,
    'asr: language, VAD, no conditioning on previous text, the initial prompt (decoded, one line)');
  ok(aj.cues.length === 3 && aj.cues[0].text === 'Hello there.' && aj.cues[0].s === 0.5 && aj.cues[1].text === 'Go!' && aj.cues[2].text === 'Go!' && aj.lang === 'en',
    'asr: segments -> cues; a loop keeps two, a hallucinated "thanks for watching", a repetitive and a no-speech segment are dropped');
  ok(aj.neurons === AIm.asrNeurons(20) && Math.abs(aj.neurons - 15.55) < 0.05 && Number(kvm.get('aiuse:' + AIm.dayOf())) === aj.neurons, 'asr: 20 s = 15.55 neurons (46.63 / min), counted in KV');
  ok((await (await call('/status')).json()).used === Math.round(aj.neurons), 'asr: /status shows the day\'s use');
  await call('/asr?fast=1&dur=20', {m: 'POST', b: B64A});
  ok(runs[runs.length - 1].inp.beam_size === 1 && !('language' in runs[runs.length - 1].inp), 'asr: fast=1 -> beam 1; no language -> Whisper detects it');
  const nRuns = runs.length;
  ok((await call('/asr?dur=20', {m: 'POST', b: 'not base64 !!'})).status === 400 && runs.length === nRuns, 'asr: a body that is not base64 -> 400, the model is not called');
  ok((await call('/asr?dur=20', {m: 'POST', b: B64A + 'QUFB'.repeat(20000), env: {AI_MAX_BYTES: '65536'}})).status === 413 && runs.length === nRuns, 'asr: over AI_MAX_BYTES -> 413');
  const big = new ReadableStream({start(c) { for (let i = 0; i < 30; i++) c.enqueue(new TextEncoder().encode('A'.repeat(100000))); c.close(); }});
  ok((await handle(new Request('https://w.dev/asr?dur=20', {method: 'POST', headers: {origin: O, 'x-tlib-token': TOK}, body: big, duplex: 'half'}), Object.assign({}, base, {AI_MAX_BYTES: '1000000'}))).status === 413,
    'asr: a chunked body (no length) is read only up to the limit');
  ok((await call('/asr?dur=400', {m: 'POST', b: B64A})).status === 413 && runs.length === nRuns, 'asr: longer than AI_MAX_SEC -> 413');
  const capR = await call('/asr?dur=150', {m: 'POST', b: B64A, env: {AI_DAY_NEURONS: '100'}});
  const capJ = await capR.json();
  ok(capR.status === 429 && capJ.error === 'cap' && Number(capR.headers.get('retry-after')) > 0 && runs.length === nRuns, 'asr: the day cap is checked BEFORE the call (429 cap, retry-after = the UTC day\'s end)');
  answer = () => { throw new Error('3036: you have used up your daily free allocation of 10,000 neurons'); };
  ok((await call('/asr?dur=20', {m: 'POST', b: B64A})).status === 429, 'asr: Cloudflare\'s own allocation refusal -> 429 cap');
  answer = () => { throw new Error('Internal server error'); };
  const e502 = await call('/asr?dur=20', {m: 'POST', b: B64A});
  ok(e502.status === 502 && (await e502.json()).error === 'ai', 'asr: another model failure -> 502 ai');
  ok((await call('/asr?dur=20', {m: 'POST', b: B64A, env: {AI: undefined}})).status === 503, 'asr: no [ai] binding -> 503 noai');
  ok((await call('/asr', {m: 'GET'})).status === 405, 'asr: GET -> 405');
  // /tr
  answer = (model, inp) => ({choices: [{message: {content: '1|שלום לך.\n2|Go away\n3|את בטוחה?'}}], usage: {prompt_tokens: 600, completion_tokens: 40}});
  const trR = await call('/tr', {m: 'POST', b: JSON.stringify({dst: 'he', src: 'en', lines: ['Hello to you.', 'Go away.', 'Are you sure?'], tags: ['', '', 'A:m>B:f'], hints: ['', '', 'את בטוחה?'], context: 'Title: X'})});
  const tj = await trR.json();
  const tIn = runs[runs.length - 1].inp;
  ok(trR.status === 200 && tj.lines[0] === 'שלום לך.' && tj.lines[1] === null && tj.lines[2] === 'את בטוחה?', 'tr: N|text parsed; an untranslated English echo is null (the app falls back for it)');
  ok(runs[runs.length - 1].model === '@cf/google/gemma-4-26b-a4b-it' && /3\|\[A:m>B:f\] Are you sure\? \{TM: את בטוחה\?\}/.test(tIn.messages[1].content) && /CONTEXT - do not translate\nTitle: X/.test(tIn.messages[1].content),
    'tr: Gemma 4 26B; gender tags, memory hints and the context reach the prompt');
  ok(tj.neurons === AIm.trNeurons('@cf/google/gemma-4-26b-a4b-it', 600, 40), 'tr: neurons from the real token counts');
  ok((await call('/tr', {m: 'POST', b: JSON.stringify({dst: 'he', lines: new Array(81).fill('x')})})).status === 413, 'tr: more than 80 lines -> 413');
  ok((await call('/tr', {m: 'POST', b: '{oops'})).status === 400, 'tr: bad JSON -> 400');
  ok((await call('/tr', {m: 'POST', b: JSON.stringify({dst: 'hebrew', lines: ['x']})})).status === 400, 'tr: a bad language -> 400');
  ok((await call('/tr', {m: 'POST', b: JSON.stringify({dst: 'he', lines: ['x']}), env: {TR_MODEL: '@cf/openai/gpt-oss-120b'}})).ok && runs[runs.length - 1].model === '@cf/openai/gpt-oss-120b', 'tr: TR_MODEL overrides the model');
  ok(AIm.trParse('<think>1|no</think>\n1) שלום\n2: היי ¶ שם', 2, 'he', ['Hi', 'Hey there']).join('|') === 'שלום|היי\nשם', 'tr: parse tolerates 1) / 2: and turns ¶ into a line break');
  // the burst limit
  AIm.aiResetForTests();
  let lastB = 0;
  answer = {segments: []};
  for (let i = 0; i < 121; i++) lastB = (await call('/asr?dur=1', {m: 'POST', b: B64A})).status;
  ok(lastB === 429, 'ai: more than 120 calls a minute in one isolate -> 429 busy');
  AIm.aiResetForTests();
  // the library and the counter on D1 (node:sqlite)
  let sqlite = null;
  try { sqlite = await import('node:sqlite'); } catch (e) { sqlite = null; }
  if (!sqlite) console.log('skip: node:sqlite missing (node >= 22.5)');
  else {
    const TL = await import('./tlib.js');
    TL.tlibResetForTests();
    const raw = new sqlite.DatabaseSync(':memory:');
    const stmt = (q, args) => ({q, args: args || [], bind(...a) { return stmt(q, a); },
      async all() { return {results: raw.prepare(q).all(...this.args)}; }, async first() { return raw.prepare(q).get(...this.args) || null; },
      async run() { raw.prepare(q).run(...this.args); return {success: true}; }});
    const DB = {prepare: (q) => stmt(q), async batch(list) { const out = []; for (const s of list) out.push(await s.run()); return out; }};
    const denv = {env: {TLIB_DB: DB}};
    const lj = await (await call('/status', denv)).json();
    ok(lj.lib === true && lj.used === 0, 'lib: /status says the library is on');
    const sh = await call('/tlib/sheet?s=tv:1396', Object.assign({m: 'POST', b: JSON.stringify({names: {Walter: {he: {'וולטר': 2}, g: {m: 2}}, Skyler: {he: {'סקיילר': 1}, g: {f: 1}}}})}, denv));
    ok(sh.status === 200 && sh.headers.get('access-control-allow-origin') === O, 'lib: /tlib/sheet through the token gate, with CORS');
    ok((await call('/tlib/stats', Object.assign({tok: 'wrong-wrong-wrong-wrong'}, denv))).status === 401, 'lib: a wrong token stops at the gate (401)');
    answer = () => ({choices: [{message: {content: '1|וולטר, תקשיב.'}}], usage: {prompt_tokens: 300, completion_tokens: 10}});
    const t2 = await call('/tr', Object.assign({m: 'POST', b: JSON.stringify({dst: 'he', lines: ['Walter, listen.'], series: 'tv:1396'})}, denv));
    const u2 = runs[runs.length - 1].inp.messages[1].content;
    ok(t2.ok && (await t2.json()).sheet === true && /Series characters: Walter \(man\) = וולטר; Skyler \(woman\) = סקיילר/.test(u2), 'tr: the series sheet (names, genders) from D1 goes into the prompt');
    answer = {transcription_info: {duration: 60}, segments: [{start: 1, end: 2, text: 'Hi', avg_logprob: -0.1}]};
    await call('/asr?dur=60', Object.assign({m: 'POST', b: B64A}, denv));
    const row = raw.prepare('SELECT n, asr, tr FROM tl_use WHERE day = ?').get(AIm.dayOf());
    ok(row && Math.abs(row.n - (AIm.trNeurons('@cf/google/gemma-4-26b-a4b-it', 300, 10) + AIm.asrNeurons(60))) < 0.02 && row.asr === 60 && row.tr === 1, 'lib: the day counter adds up in D1 (asr seconds, tr calls)');
    const pt = await call('/tlib/title?ti=abc123&pair=en>he', Object.assign({m: 'PUT', b: JSON.stringify({lv: 1, cues: [{s: 1, e: 2, t: 'שלום', src: 'Hello'}]})}, denv));
    const gt = await (await call('/tlib/title?ti=abc123&pair=en>he', denv)).json();
    ok(pt.ok && gt.cues[0].src === 'Hello' && gt.cues[0].t === 'שלום', 'lib: a shared title file keeps the source line (for the check against the video)');
  }
}
console.log(fails ? 'WORKER TESTS FAILED ' + fails : 'WORKER TESTS OK'); process.exit(fails ? 1 : 0);
