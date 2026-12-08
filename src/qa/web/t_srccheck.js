'use strict';
// web/srccheck.js with a fake Telegram account and a fake network.   node src/qa/web/t_srccheck.js
const path = require('path'), zlib = require('zlib'), WEB = path.join(__dirname, '..', '..', '..', 'web'), w = (f) => require(path.join(WEB, f));
require('./fix_srccheck.js');
const FakeTg = globalThis.FakeTg;
const M = w('matcher.js'), MS = w('mysources.js'), P = w('srccheck.js'), fflate = w('vendor/fflate-0.8.2.umd.js'), TT = w('torrent.js');
let n = 0, bad = 0, NOW = 1800000000, slept = 0;
const ok = (c, what, x) => { n++; if (!c) { bad++; console.log('FAIL', what, x === undefined ? '' : JSON.stringify(x)); } };
const enc = (s) => new TextEncoder().encode(s);
function world(net) {
  const F = FakeTg(Math.floor(NOW)), kv = {}, seen = [];
  const entityId = (e) => (e.className === 'Channel' ? '-100' + e.id : String(e.id));
  const S = {entityId, allDialogs: () => F.c.getDialogs(), resolve: async (id) => Object.values(F.W.ents).find((e) => entityId(e) === String(id)), bots: {isSystem: (u) => u === 'botfather'},
    toCand: (m) => { const d = m.media && m.media.document; if (!d) return null; const v = d.attributes[1]; return {file: d.attributes[0].fileName, size: d.size, duration: v.duration, height: v.h, mime: d.mimeType, caption: m.message, date: m.date}; },
    isVideoCand: (x) => /^video/.test(x.mime), join: (j) => F.c.invoke(j.invite ? new F.Api.messages.ImportChatInvite({hash: j.invite}) : new F.Api.channels.JoinChannel({channel: j.name}))};
  let s = 7;
  const d = {MS, M: () => M, fflate: async () => fflate, ytLink: null, yt: async () => null, ytCheck: async () => ({}), p2p: null, parseMagnet: TT.parseMagnet, relay: null, restream: () => false, https: true,
    sleep: async (ms) => { slept += ms; NOW += ms / 1000; }, now: () => Math.floor(NOW), rnd: () => { s = (s * 16807) % 2147483647; return s / 2147483647; }, get: (k, v) => (k in kv ? kv[k] : v), put: (k, v) => { kv[k] = v; },
    tg: async () => ({c: F.c, Api: F.Api, S, line: null}), save: async () => ({id: 1}), read: async () => true, unsave: async () => { kv.gone = 1; },
    fetch: async (u) => { seen.push(u); const r = net && net(u); if (r === undefined || r === null) throw new TypeError('Failed to fetch'); return typeof r === 'number' ? new Response('x', {status: r}) : new Response(r, {headers: {'content-type': 'application/octet-stream'}}); }};
  return Object.assign(F, {E: P.make(d), kv, d, seen});
}
const err = async (p) => { try { await p; return ''; } catch (e) { return e.sc || String(e); } };
(async () => {
  { // a channel of 5000 files, all read
    const w1 = world(), x = w1.W.expect.filmshub, st = [];
    w1.W.floodOnce = 12;
    const L = await w1.E.run('https://t.me/filmshub', {onStage: (...a) => st.push(a)}), R = L.R, T = R.types;
    ok(R.read === 5000 && R.total === 5000 && !R.sampled, 'all 5000 read', [R.read, R.total]);
    ok(T.film.found === x.film && T.series.found === x.series, 'found per type', [T, x]);
    ok(T.film.avail === Math.round(x.filmU * T.film.ok / T.film.tested), 'available = different films x tested share', [T.film, x.filmU]);
    ok(R.bad.dup === x.dup, 'duplicates', [R.bad, x.dup]); ok(R.bad.sample > 0 && T.other.avail === 0, 'trailers never count as available', T.other);
    ok(T.series.titles === 3, 'distinct series', T.series);
    ok(R.tested === 24 && R.ok < 24 && R.ok > 15, 'a sample of 24 with dead files', [R.tested, R.ok]);
    ok(R.spam.pct === 20, 'adverts', R.spam); ok(R.lic === 'reup' && R.verdict === 'warn', 're-upload names = warning', [R.lic, R.verdict, R.because, R.signs]);
    ok(st.some((a) => a[0] === 'wait' && a[1] === 12), 'flood wait obeyed and shown'); ok(slept >= 60000, 'paced', slept);
    ok(!w1.W.log.length, 'the check changed nothing', w1.W.log);
    const a = w1.E.adder(L); await a.run();
    ok(a.state === 'ok' && w1.W.log.join() === 'join 11,mute 11,folder 11 1', 'add: join, mute, archive, verified, in the pool', [a.steps, w1.W.log]);
    const L2 = await w1.E.run('@scamhub'); ok(L2.R.verdict === 'no' && L2.R.because === 'scam', 'scam mark', L2.R.because);
    w1.kv.srccheck_gate = {until: NOW + 15, why: 'gap'};
    const b = w1.E.adder(L2); await b.run(); ok(b.state === 'fail' && b.steps[0].code === 'gap' && w1.W.log.length === 3, 'one join at a time', b.steps[0]);
    ok(await w1.E.poolHas('-10011'), 'pool has it'); await w1.E.undo(L); ok(w1.W.log[3] === 'leave 11' && !(await w1.E.poolHas('-10011')), 'undo leaves it');
  }
  { // above the limit: a spread sample
    const w1 = world(), x = w1.W.expect.hugehub, R = (await w1.E.run('@hugehub')).R, near = (a, b) => Math.abs(a - b) < b * 0.06;
    ok(R.sampled && R.total === 20000 && R.read <= 5100 && near(R.types.film.found, x.film) && near(R.types.series.found, x.series), 'sample of 20000', [R.total, R.read, R.types, x]);
    const ac = new AbortController(); let k = 0;
    const p = (await world().E.run('@filmshub', {signal: ac.signal, onStage: (s) => { if (s === 'read' && ++k === 5) ac.abort(); }})).R;
    ok(p.partial && p.err === 'cancel' && p.read >= 400 && p.read < 1000 && p.conf === 'low', 'cancel keeps partial results', [p.partial, p.err, p.read]);
  }
  { // names, person, bot, private invite
    const w1 = world(), c = await w1.E.run('films');
    ok(c.choices && c.choices.length === 2 && c.choices[0].mine, 'a typed name gives matches only', c.choices && c.choices.map((y) => y.label));
    ok((await err(w1.E.run('@person'))) === 'person', 'a person is refused'); ok((await err(w1.E.run('@nobodyhere'))) === 'gone', 'unknown name');
    const B = await w1.E.run('https://t.me/filmbot?start=abc'); ok(B.R.sub === 'bot' && !w1.W.log.length && B.R.needs.includes('join') && B.R.conf === 'low', 'a bot is described, not started', [B.R.needs, w1.W.log]);
    w1.W.muteFails = 1;
    const a = w1.E.adder(B); await a.run(); ok(a.state === 'fail' && a.steps[1].code === 'flood' && a.steps[1].seconds === 33, 'a flood on mute is shown', a.steps[1]);
    await a.run(); ok(w1.W.log.join() === 'send 90 /start abc', 'a retry inside the wait sends nothing', [a.steps, w1.W.log]);
    NOW += 40; await a.run(); ok(a.state === 'ok' && w1.W.log.join() === 'send 90 /start abc,mute 90,folder 90 1', 'later retry goes on, /start sent once', [a.steps, w1.W.log]);
    const I = await w1.E.run('https://t.me/+PRIVHASH12345678'); ok(I.R.preview === 'invite' && I.R.needs.includes('approval') && !Object.keys(I.R.types).length, 'private invite: preview only', I.R);
    w1.W.joinError = 'INVITE_REQUEST_SENT';
    const j = w1.E.adder(I); await j.run(); ok(j.state === 'pending' && w1.E.pendings().length === 1, 'join request pending', j.steps[0]);
    w1.kv.srccheck_pending.unshift({invite: 'DEADHASH', title: 'x', kind: 'channel', at: NOW});
    ok(!(await w1.E.tick()).length, 'not approved yet'); w1.W.approve();
    ok((await w1.E.tick()).length === 1 && w1.W.ds.get(14).folder === 1 && w1.W.ds.get(14).mute > NOW && w1.E.pendings().length === 1, 'approved: finished by itself, a dead invite does not block', w1.E.pendings());
    w1.W.joinError = 'PEER_FLOOD';
    const f = w1.E.adder(await w1.E.run('@scamhub')); await f.run(); ok(f.steps[0].code === 'danger' && w1.E.gate().until > NOW + 80000, 'PEER_FLOOD stops adding for a day', f.steps[0]);
  }
  { // M3U with dead channels and a copy
    const m3u = '#EXTM3U\n' + Array.from({length: 60}, (_, i) => `#EXTINF:-1 group-title="${i % 6 === 0 ? 'Sports' : 'News'}",Channel ${i}\nhttps://tv.example/${i}.m3u8`).join('\n') + '\n#EXTINF:-1,Channel 1 copy\nhttps://tv.example/1.m3u8\n';
    const w1 = world((u) => (/list\.m3u$/.test(u) ? m3u : +/(\d+)\.m3u8/.exec(u)[1] % 5 === 0 ? 404 : '#EXTM3U\n#EXT-X-VERSION:3\n'));
    const L = await w1.E.run('https://tv.example/list.m3u'), T = L.R.types, f = Object.values(T).reduce((s, v) => s + v.found, 0), a = Object.values(T).reduce((s, v) => s + v.avail, 0);
    ok(f === 61 && a === 48 && L.R.tested === 60 && L.R.ok === 48 && L.R.bad.dead === 12 && L.R.bad.dup === 1, 'M3U: 61 found, 48 of 60 work', [T, L.R.tested, L.R.ok, L.R.bad]);
    const Z = await w1.E.run({file: {name: 'a.zip', bytes: fflate.zipSync({'a.m3u': enc(m3u)})}}); ok(Z.R.kind === 'm3u' && Z.add.det.rows.length >= 60, 'zip with a list', Z.add);
    ok((await w1.E.run({file: {name: 'a.m3u.gz', bytes: new Uint8Array(zlib.gzipSync(m3u))}})).R.kind === 'm3u', 'gz with a list');
    const zb = await err(w1.E.run({file: {name: 'b.zip', bytes: fflate.zipSync({'b.txt': new Uint8Array(60e6)}, {level: 9})}})); ok(zb === 'bomb', 'zip bomb stopped', zb);
    const gb = await err(w1.E.run({file: {name: 'b.gz', bytes: new Uint8Array(zlib.gzipSync(Buffer.alloc(60e6)))}})); ok(gb === 'bomb', 'gz bomb stopped', gb);
    ok((await err(w1.E.run('http://tv.example/list.m3u'))) === 'mixed', 'http on a secure site is said');
    const many = await w1.E.run('https://t.me/filmshub\n@scamhub\nhttps://tv.example/list.m3u'); ok(many.choices && many.choices.length === 3, 'several links: a list to choose from', many.choices);
  }
  { // Xtream: credentials only to its own server, never in the report
    const w1 = world((u) => {
      const a = /action=(\w+)/.exec(u);
      if (/player_api/.test(u) && !a) return JSON.stringify({user_info: {auth: 1, status: 'Active', exp_date: '1900000000', max_connections: '1', active_cons: '0'}});
      if (!a) return '#EXTM3U\n';
      if (/categories/.test(a[1])) return '[{"category_id":"1","category_name":"General"}]';
      return a[1] === 'get_live_streams' ? JSON.stringify([1, 2, 3].map((i) => ({name: 'TV ' + i, stream_id: i, category_id: '1'}))) : a[1] === 'get_vod_streams' ? '[{"name":"A Film 2020","stream_id":9,"container_extension":"mp4","category_id":"1"}]' : a[1] === 'get_series' ? '[{"name":"A Show","series_id":5,"category_id":"1"}]' : '{"episodes":{"1":[{}]}}';
    });
    const L = await w1.E.run('https://panel.example/get.php?username=joe77&password=fakepw99&type=m3u_plus'), R = L.R;
    ok(R.kind === 'xtream' && R.types.live.found === 3 && R.types.film.found === 1 && R.types.series.found === 1 && R.lic === 'unknown', 'Xtream counts', [R.kind, R.types]);
    ok(!/fakepw99|joe77/.test(JSON.stringify(R)), 'no credentials in the report', R.input); ok(w1.seen.every((u) => u.startsWith('https://panel.example/')), 'sent only to its own server');
  }
  { // torrent, magnet, abuse
    const w1 = world(), b = 'd4:infod5:filesld6:lengthi900000000e4:pathl21:A.Film.2020.1080p.mkveed6:lengthi10e4:pathl5:a.txteee4:name4:Pack12:piece lengthi1e6:pieces0:ee';
    const R = (await w1.E.run({file: {name: 'p.torrent', bytes: enc(b)}})).R; ok(R.kind === 'torrent' && R.read === 2 && !w1.seen.length, 'torrent file list, nothing downloaded', R);
    const m = await w1.E.run('magnet:?xt=urn:btih:' + 'a'.repeat(40) + '&dn=Film'); ok(m.R.preview === 'magnet' && m.R.score === null, 'magnet without an engine: said, no mark', m.R.parts);
    w1.W.ents.scamhub.title = 'child porn'; const s = await w1.E.run('@scamhub'); ok(s.R.stop && s.R.verdict === 'no' && s.R.because === 'abuse' && !s.ent, 'abusive content: stopped, no Add', s.R.because);
    const j = w1.E.adder(s); await j.run(); ok(j.state === 'fail' && !w1.W.log.length, 'and adding it is refused');
  }
  console.log(bad ? `t_srccheck: ${bad} of ${n} FAILED` : `t_srccheck OK (${n})`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
