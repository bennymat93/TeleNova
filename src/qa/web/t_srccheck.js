'use strict';
// web/srccheck.js with a fake Telegram account and a fake network.   node src/qa/web/t_srccheck.js
const path = require('path'), zlib = require('zlib'), WEB = path.join(__dirname, '..', '..', '..', 'web'), w = (f) => require(path.join(WEB, f));
require('./fix_srccheck.js');
const FakeTg = globalThis.FakeTg;
const M = w('matcher.js'), MS = w('mysources.js'), P = w('srccheck.js'), fflate = w('vendor/fflate-0.8.2.umd.js'), TT = w('torrent.js');
let n = 0, bad = 0, NOW = 1800000000, slept = 0;
const ok = (c, what, x) => { n++; if (!c) { bad++; console.log('FAIL', what, x === undefined ? '' : JSON.stringify(x)); } };
const enc = (s) => new TextEncoder().encode(s);
function world(net, o) {
  const F = FakeTg(Math.floor(NOW)), kv = {}, seen = [];
  const entityId = (e) => (e.className === 'Channel' ? '-100' + e.id : String(e.id));
  const S = {entityId, allDialogs: () => F.c.getDialogs(), resolve: async (id) => Object.values(F.W.ents).find((e) => entityId(e) === String(id)), bots: {isSystem: (u) => u === 'botfather'}, forgot: [], forget: (id) => S.forgot.push(id),
    poolWhy: async (id) => { const g = (await F.c.getDialogs()).find((v) => entityId(v.entity) === String(id)); return !g ? 'none' : g.folderId !== 1 ? 'archive' : F.W.poolSays || ''; },
    toCand: (m) => { const d = m.media && m.media.document; if (!d) return null; const v = d.attributes[1]; return {file: d.attributes[0].fileName, size: d.size, duration: v.duration, height: v.h, mime: d.mimeType, caption: m.message, date: m.date}; },
    isVideoCand: (x) => /^video/.test(x.mime), join: (j) => F.c.invoke(j.invite ? new F.Api.messages.ImportChatInvite({hash: j.invite}) : new F.Api.channels.JoinChannel({channel: j.name}))};
  let s = 7;
  const d = {MS, M: () => M, fflate: async () => fflate, ytLink: null, yt: async () => null, ytCheck: async () => ({}), p2p: null, parseMagnet: TT.parseMagnet, relay: null, restream: () => false, https: true, ms: () => NOW * 1000,
    sleep: async (ms) => { slept += ms; NOW += ms / 1000; }, now: () => Math.floor(NOW), rnd: () => { s = (s * 16807) % 2147483647; return s / 2147483647; }, get: (k, v) => (k in kv ? kv[k] : v), put: (k, v) => { kv[k] = v; },
    tg: async () => ({c: F.c, Api: F.Api, S, line: null}), save: async () => ({id: 1}), read: async () => true, unsave: async () => { kv.gone = 1; },
    fetch: async (u) => { seen.push(u); const r = net && net(u); if (r === undefined || r === null) throw new TypeError('Failed to fetch'); return typeof r === 'number' ? new Response('x', {status: r}) : new Response(r, {headers: {'content-type': 'application/octet-stream'}}); }};
  Object.assign(d, o);
  return Object.assign(F, {E: P.make(d), kv, d, seen, S});
}
const err = async (p) => { try { await p; return ''; } catch (e) { return e.sc || String(e); } };
(async () => {
  { // a channel of 5000 files, all read
    const w1 = world(), x = w1.W.expect.filmshub, st = [];
    w1.W.floodOnce = 12;
    const L = await w1.E.run('https://t.me/filmshub', {onStage: (...a) => st.push(a)}), R = L.R, T = R.types;
    ok(R.read === 5000 && R.total === 5000 && !R.sampled, 'all 5000 read', [R.read, R.total]);
    ok(T.film.found === x.film && T.series.found === x.series, 'found per type', [T, x]);
    ok(Math.abs(T.film.avail - x.filmU * T.film.ok / T.film.tested) <= 1 && T.film.lo < T.film.avail && T.film.hi > T.film.avail, 'available = different films x tested share, with its range', [T.film, x.filmU]);
    ok(R.bad.dup === x.dup, 'duplicates', [R.bad, x.dup]); ok(R.bad.sample > 0 && T.other.avail === 0, 'trailers never count as available', T.other);
    ok(T.series.titles === 3, 'distinct series', T.series);
    ok(R.tested === 40 && R.ok < 40 && R.ok > 26, 'a sample of 40 with dead files', [R.tested, R.ok]);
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
    ok(near(R.bad.dup, x.dup) && near(R.types.film.avail, x.filmU * R.types.film.ok / R.types.film.tested), 'copies beside each other are not overstated in a sample', [R.bad.dup, x.dup, R.types.film, x.filmU]);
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
    w1.W.botMsgs = [{out: true, message: '/start abc'}]; NOW += 40; await a.run(); ok(a.state === 'ok' && w1.W.log.join() === 'send 90 /start abc,mute 90,folder 90 1', 'later retry goes on, /start sent once', [a.steps, w1.W.log]);
    const I = await w1.E.run('https://t.me/+PRIVHASH12345678'); ok(I.R.preview === 'invite' && I.R.needs.includes('approval') && !Object.keys(I.R.types).length, 'private invite: preview only', I.R);
    w1.W.joinError = 'INVITE_REQUEST_SENT';
    const j = w1.E.adder(I); await j.run(); ok(j.state === 'pending' && w1.E.pendings().length === 1, 'join request pending', j.steps[0]);
    w1.kv.srccheck_pending.unshift({invite: 'DEADHASH', title: 'x', kind: 'channel', at: NOW});
    ok(!(await w1.E.tick()).length, 'not approved yet'); w1.W.approve(); NOW += 200;
    ok((await w1.E.tick()).length === 1 && w1.W.ds.get(14).folder === 1 && w1.W.ds.get(14).mute > NOW && w1.E.pendings().length === 1, 'approved: finished by itself, a dead invite does not block', w1.E.pendings());
    NOW += 60; w1.W.joinError = 'PEER_FLOOD';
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
      return a[1] === 'get_live_streams' ? JSON.stringify([1, 2, 3].map((i) => ({name: 'TV ' + i, stream_id: i, category_id: '1'}))) : a[1] === 'get_vod_streams' ? '[{"name":"A Film 2020","stream_id":9,"container_extension":"mp4","category_id":"1"}]' : a[1] === 'get_series' ? '[{"name":"A Show","series_id":5,"category_id":"1"}]' : '{"episodes":{"1":[{"id":"7"}]}}';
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
  { // ---- review TRUTH: the abuse filter, names, adverts
    for (const s of ['child porn videos, 100% protected links', 'child porn links. no police', 'детское порно, защита от бана', 'ch​ild porn', 'nobody arrested for child porn']) ok(P.abusive(s), 'stopped: ' + s);
    for (const s of ['New on the channel:\nSpy Kids\nNaked Gun', 'Spy Kids - Naked Gun', 'Police arrested a man over child porn videos', 'Jailbait.2014.720p.mkv', 'The Naked Gun 2025']) ok(!P.abusive(s), 'not abuse: ' + s);
    const k = (name, o) => P.item(Object.assign({M, name, size: 1e9, dur: 3000}, o));
    for (const [n, w0] of [['Inception.2010.1080p.BluRay.mkv', 'film'], ['Доктор Стрэндж В мультивселенной безумия 2022', 'film'], ['קליפורניקיישן עונה 1 פרק 2', 'series'], ['Паспорт 1990', 'film'], ['Эклипс 2010', 'film'], ['The Karate Kid 1984', 'film'],
      ['이상한 변호사 우영우 1화.mkv', 'series'], ['오징어 게임 시즌1 제3회.mp4', 'series'], ['猎冰 第05集.mp4', 'series'], ['Слово пацана 3-я серия.mkv', 'series'], ['Trailer Park Boys S01E02.mkv', 'series'], ['NBA Finals 2024 Game 1 720p', 'sport'], ['Мультфильм Шрек 2001', 'kids']]) ok(k(n).k === w0 && !k(n).bad, n + ' = ' + w0, [k(n).k, k(n).bad]);
    ok(k('Слово пацана 3-я серия.mkv').ep === 'слово пацана|1|3' && k('오징어 게임 시즌1 제3회.mp4').ep === k('오징어 게임 시즌1 제3회 1080p.mp4').ep, 'the episodes of one show share its name', k('Слово пацана 3-я серия.mkv').ep);
    ok(k('A', {group: 'Sports', kind: 'movie'}).k === 'sport' && k('Film.2020.Trailer.mp4', {size: 2e7, dur: 100}).bad === 'sample', 'a group still says the type; a real trailer is a sample');
    for (const s of ['Casino Royale 2006 1080p', 'קזינו רויאל']) ok(!P.RX.ad.test(s), 'no advert: ' + s); ok(P.RX.ad.test('Best online casino bonus'), 'a casino advert');
    const w1 = world(); w1.W.ents.mychan.title = 'Movies, Series & Sport'; const R = (await w1.E.run('@mychan')).R; ok(R.types.film && R.types.series && !R.types.sport, 'the channel name does not turn its films into sport', R.types);
  }
  { // ---- review TRUTH: Xtream, every type by its own tests
    const panel = (dead) => (u) => {
      const a = /action=(\w+)/.exec(u), many = (n, f) => JSON.stringify(Array.from({length: n}, (_, i) => f(i + 1)));
      if (/player_api/.test(u) && !a) return '{"user_info":{"auth":1,"status":"Active","max_connections":"2"}}';
      if (a) return /categories/.test(a[1]) ? '[]' : a[1] === 'get_live_streams' ? many(5000, (i) => ({name: 'TV ' + i, stream_id: i})) : a[1] === 'get_vod_streams' ? many(20000, (i) => ({name: 'Film ' + i, stream_id: i})) : a[1] === 'get_series' ? many(3000, (i) => ({name: 'Show ' + i, series_id: i})) : '{"episodes":{"1":[{"id":"5"}]}}';
      return dead(u);
    }, url = 'https://panel.example/get.php?username=joe77&password=fakepw99&type=m3u_plus';
    const N = (await world(panel(() => null)).E.run(url)).R; ok(['film', 'live', 'series'].every((k) => N.types[k].avail === null) && N.verdict !== 'add' && !N.ok, 'nothing readable = no available number, also not for series', [N.types, N.verdict, N.score]);
    const L = await world(panel((u) => (/\/movie\//.test(u) ? 'this is not a video' : '#EXTM3U\n'))).E.run(url), R = L.R;
    ok(R.types.film.avail === 0 && R.types.live.avail === 5000 && R.score < 50 && R.verdict === 'no', 'a dead film library is said, live keeps its own number', [R.types, R.score, R.verdict]);
    const S = w('srcstat.js'); ok(L.add.check === R.stat && S.score(R.stat).score === R.score && S.estimate(S.cellsOf(R.stat).live).mid === R.types.live.avail && !L.add.index, 'My sources gets the same check: same score, same numbers', R.stat);
  }
  { // ---- review TRUTH: archive.org clips, an unverified licence; Dailymotion without a Player ID; a Stremio add-on = the 40 titles
    const docs = Array.from({length: 100}, (_, i) => ({identifier: 'cat' + i, title: 'My cat clip ' + i, mediatype: 'movies', licenseurl: 'http://creativecommons.org/licenses/by/4.0/'}));
    const w1 = world((u) => (/advancedsearch/.test(u) ? JSON.stringify({response: {numFound: 100, docs}}) : /dailymotion/.test(u) ? '{"list":[{"id":"x1aaaa","title":"A","duration":60}],"total":1}' : /metadata\/cats/.test(u) ? '{"metadata":{"identifier":"cats","title":"Cats","mediatype":"collection"}}' : '{"metadata":{"identifier":"c"},"files":[{"name":"a.mp4","size":"90000"}]}'));
    const R = (await w1.E.run('https://archive.org/details/cats')).R; ok(!R.types.film && R.types.other.found === 100 && R.lic === 'open' && R.parts.find((p) => p.k === 'trust').got === null, 'clips are no films, a declared licence gives no trust points', [R.types, R.lic]);
    const D = (await w1.E.run('https://www.dailymotion.com/user/abc')).R; ok(D.types.other.avail === null && D.notes.includes('dmid'), 'Dailymotion without a Player ID: nothing is called available', D.types);
    const base = 'https://addon.example', man = {id: 'a', name: 'Addon', types: ['movie', 'series'], resources: ['stream'], idPrefixes: ['tt']};
    const w2 = world((u) => (/manifest/.test(u) ? JSON.stringify(man) : /stream\/movie/.test(u) ? '{"streams":[{"name":"X 1080p","url":"https://cdn.example/a.mkv"}]}' : /stream/.test(u) ? '{"streams":[]}' : new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0, 0])));
    const A = await w2.E.run(base + '/manifest.json'); ok(A.R.stat.map.length === 40 && A.R.stat.map.includes('3') && A.R.stat.map.includes('0') && A.R.score === w('srcstat.js').score(A.R.stat).score && A.add.check === A.R.stat, 'an add-on is asked for the 40 titles of My sources', [A.R.stat, A.R.score]);
    const w3 = world((u) => (/manifest/.test(u) ? JSON.stringify({id: 'b', name: 'B', types: ['movie'], resources: ['catalog'], catalogs: [{type: 'movie', id: 'c'}]}) : '{"metas":[{"id":"1","type":"movie","name":"child porn"}]}'));
    ok((await w3.E.run(base + '/manifest.json')).R.stop, 'abusive names inside an add-on catalogue stop it');
  }
  { // ---- ADD FLOW: orders that go wrong
    const w1 = world(), L = await w1.E.run('@filmshub'), j = w1.E.adder(L), two = await Promise.all([j.run(), j.run()]);
    ok(two[0].state === 'ok' && w1.W.log.filter((x) => x === 'join 11').length === 1, 'a double press joins once and ends well', [two[0].state, w1.W.log]);
    w1.W.me = 2; ok((await err(w1.E.undo(L))) === 'gone' && !w1.W.log.includes('leave 11'), 'another account: undo touches nothing'); w1.W.me = 1;
    await w1.E.undo(L); ok(w1.S.forgot.includes('-10011'), 'after undo the search forgets the chat');
    // a kept report whose name belongs to another chat now
    const w2 = world(), K = JSON.parse(JSON.stringify((await w2.E.run('@filmshub')).R)); w2.S.resolve = async () => w2.W.ents.scamhub;
    const t = w2.E.adder({R: K}); await t.run(); ok(t.state === 'fail' && t.steps[0].code === 'gone' && !w2.W.log.length, 'a name that moved to another chat is not joined', [t.steps[0], w2.W.log]);
    // joined on the phone between the check and the press
    const w3 = world(), I = await w3.E.run('https://t.me/+PRIVHASH12345678'); w3.W.approve(); w3.W.joinError = 'USER_ALREADY_PARTICIPANT';
    const i = w3.E.adder(I); await i.run(); ok(i.state === 'ok' && w3.E.added()['-10014'].was === 1, 'joined elsewhere meanwhile: undo will not leave it', w3.E.added());
    await w3.E.undo(I); ok(!w3.W.log.includes('leave 14') && w3.W.ds.get(14).folder === 0 && w3.W.ds.get(14).mute === 0, 'undo gives back folder and sound', w3.W.log);
    // signed out is not a limited account
    const w4 = world(); w4.W.joinError = 'AUTH_KEY_UNREGISTERED'; const s = w4.E.adder(await w4.E.run('@filmshub')); await s.run(); ok(s.steps[0].code === 'login' && !(w4.E.gate().until > NOW), 'a lost session does not block adding for a day', [s.steps[0], w4.E.gate()]);
    // waiting requests: asked rarely, only in the account that sent them, not archived again because of a search setting
    const w5 = world(); w5.W.joinError = 'INVITE_REQUEST_SENT'; const q = w5.E.adder(await w5.E.run('https://t.me/+PRIVHASH12345678')); await q.run();
    const c0 = w5.W.calls.filter((x) => x === 'CheckChatInvite').length; for (let m = 0; m < 360; m++) { NOW += 120; await w5.E.tick(); }
    const c1 = w5.W.calls.filter((x) => x === 'CheckChatInvite').length - c0; ok(c1 > 10 && c1 < 60, 'a waiting request is asked about ever more rarely (12 hours)', c1);
    w5.W.approve(); w5.W.me = 2; NOW += 4000; await w5.E.tick(); ok(!w5.W.log.length && w5.E.pendings().length === 1, 'a request of another account changes nothing here', w5.W.log);
    w5.W.me = 1; w5.W.poolSays = 'off'; NOW += 4000; await w5.E.tick(); ok(!w5.E.pendings().length && w5.W.ds.get(14).folder === 1, 'finished also when searching it is off', w5.E.pendings());
    // bots
    const w6 = world(); w6.W.ds.set(90, {folder: 0, mute: 0}); w6.W.botMsgs = [{message: 'Your code'}]; const b = w6.E.adder(await w6.E.run('@filmbot')); w6.W.poolSays = 'guard'; await b.run();
    ok(w6.W.log[0] === 'send 90 /start' && w6.E.added()['90'].was === 1 && b.steps[4].code === 'v_guard', 'a bot that only wrote is started, its chat is never deleted, the real pool reason is shown', [w6.W.log, b.steps[4]]);
    // hostile files
    const t0 = Date.now(), big = new Uint8Array(8e6); for (let x = 0; x < big.length; x += 2) { big[x] = 48; big[x + 1] = 58; } big.set(enc('d1:al'));
    ok((await err(w1.E.run({file: {name: 'x.torrent', bytes: big}}))) === 'badtorrent' && Date.now() - t0 < 3000, 'a torrent of millions of empty parts is refused', Date.now() - t0);
    const sec = 'https://addon.example/realdebrid=SECRETKEY123456789/manifest.json'; ok(!/SECRETKEY/.test(P.mask(MS, sec)) && !/joe|pw9/.test(P.mask(MS, 'https://p.example/live/joe/pw9/5.m3u8')), 'keys inside an address are masked');
  }
  { // a bot and a channel from the public t.me page, with and without a Telegram login
    const noTg = async () => { throw Object.assign(new Error('TG_NO_LOGIN'), {errorMessage: 'TG_NO_LOGIN'}); };
    const pageBot = '<div class="tgme_page_title" dir="auto">\n  <span dir="auto">Lulu Films</span>\n</div>\n<div class="tgme_page_extra">@LuluFilesBOT</div>\n<a class="tgme_action_button_new shine" href="tg://resolve?domain=LuluFilesBOT">Start Bot</a>';
    const post = (id, extra, text, t) => '<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message" data-post="chan/' + id + '">' + extra + '<div class="tgme_widget_message_text js-message_text" dir="auto">' + text + '</div><time datetime="' + t + '" class="time"></time></div></div>';
    const pageChan = '<div class="tgme_page_title" dir="auto">\n  <span dir="auto">Public Films</span><i class="verified-icon"> V</i>\n</div>\n<div class="tgme_page_extra">12 345 subscribers</div><div class="tgme_page_description" dir="auto">New films &amp; series<br/>daily</div><a class="tgme_action_button_new" href="x">View in Telegram</a>';
    const iso = (d) => new Date((NOW - d * 86400) * 1000).toISOString();
    const pageS = '<div class="tgme_channel_info_counters"><div class="tgme_channel_info_counter"><span class="counter_value">12.3K</span> <span class="counter_type">subscribers</span></div><div class="tgme_channel_info_counter"><span class="counter_value">40</span> <span class="counter_type">videos</span></div><div class="tgme_channel_info_counter"><span class="counter_value">10</span> <span class="counter_type">files</span></div></div>'
      + post(100, '<a class="tgme_widget_message_video_player"><time class="message_video_duration js-message_video_duration">1:40:05</time></a>', 'Great Story 2019 1080p BluRay', iso(1))
      + post(101, '<a class="tgme_widget_message_video_player"><time class="message_video_duration js-message_video_duration">0:44:10</time></a>', 'Show ABC S01E02 720p WEB-DL', iso(3))
      + post(102, '<div class="tgme_widget_message_document_title" dir="auto">Other.Film.2020.1080p.mkv</div><div class="tgme_widget_message_document_extra">2.1 GB</div>', 'doc', iso(5))
      + post(103, '', 'hello everyone', iso(6));
    // the live page of a known bot: two "extra" lines (the name, then the monthly users) and a description class with a space after it
    const pageBig = '<div class="tgme_page_title"><span dir="auto">Big Bot</span><i class="verified-icon"> V</i></div>\n<div class="tgme_page_extra">\n  @BigBot\n</div>\n<div class="tgme_page_extra">7 800 564 monthly users</div>\n<div class="tgme_page_description ">The one bot to rule them all.</div>\n<a class="tgme_action_button_new shine" href="tg://resolve?domain=BigBot">Start Bot</a>';
    const net = (u) => (u === 'https://t.me/LuluFilesBOT' ? pageBot : u === 'https://t.me/pubfilms' ? pageChan : u === 'https://t.me/s/pubfilms' ? pageS : u === 'https://t.me/ghostbot' ? '<html><body>If you have Telegram</body></html>' : u === 'https://t.me/BigBot' || u === 'https://t.me/gif' ? pageBig : null);
    const pw = (o) => world(net, Object.assign({tg: noTg}, o || {}));
    const wb = pw(), B = (await wb.E.run('@LuluFilesBOT')).R;
    ok(B.sub === 'bot' && B.title === 'Lulu Films' && B.login && B.notes.includes('login') && B.notes.includes('nodesc1') && B.notes.includes('pubbot') && !wb.W.log.length && wb.seen.every((u) => /^https:..t.me./.test(u)), 'a bot without a login: public page only, nothing sent', [B.sub, B.title, B.notes, wb.seen]);
    ok(B.verdict !== 'add' && B.parts.some((x) => x.k === 'users'), 'a profile-only bot is never "add"', [B.verdict, B.parts]);
    const wc = pw(), C = (await wc.E.run('https://t.me/pubfilms')).R;
    ok(C.sub === 'channel' && C.title === 'Public Films' && C.verified && C.about === 'New films & series\ndaily' && C.members === 12345, 'channel: title without the badge, text, subscribers', [C.title, C.verified, C.about, C.members]);
    ok(C.counters.video === 40 && C.counters.file === 10 && C.posts === 103 && C.types.film && C.types.series && C.perWeek > 0, 'channel: counters, post count, types from the visible posts', [C.counters, C.posts, C.types, C.perWeek]);
    ok(C.lic === 'official' && C.score != null && C.score <= 60 && C.login && C.notes.includes('pub'), 'channel: a score from what is known, capped, login asked', [C.score, C.lic, C.notes]);
    ok((await err(pw().E.run('@ghostbot'))) === 'gone', 'no such page = not found, not "sign in"');
    ok((await err(pw({fetch: async () => { throw new TypeError('Failed to fetch'); }}).E.run('@LuluFilesBOT'))) === 'login', 'page not readable by the browser and no login: sign-in message');
    const G = (await pw().E.run('https://t.me/BigBot')).R;
    ok(G.sub === 'bot' && G.about === 'The one bot to rule them all.' && G.members === 7800564 && G.prof.users === 7800564 && G.prof.desc && G.verified && !G.notes.includes('nodesc1') && G.score > 0 && G.score <= 60, 'a known bot without a login: description, monthly users, badge, capped score', [G.about, G.members, G.prof, G.notes, G.score]);
    ok(P.detect('@gif', MS).name === 'gif' && P.detect('t.me/vid', MS).name === 'vid' && P.detect('https://t.me/share/url?url=x', MS).t === 'bad' && P.detect('@ab', MS).t === 'name', 'names of three letters are names, t.me service paths are not');
    const N1 = (await pw().E.run('gif')).R, e2 = await pw().E.run('two words').catch((e) => e), e3 = await pw().E.run('ghostbot').catch((e) => e);
    ok(N1.sub === 'bot' && N1.title === 'Big Bot' && e2.sc === 'login' && e2.byName && e3.sc === 'login' && e3.byName, 'a typed name without a login: the public page of that exact name, else "a name search needs a login"', [N1.title, e2.sc, e2.byName, e3.sc]);
    const wl = world(), L = (await wl.E.run('@filmbot')).R;
    ok(L.prof && L.prof.mentions === 2 && L.prof.channels === 2 && L.prof.users === 5000 && L.score > 0 && L.score <= 60 && !wl.W.log.length, 'logged-in bot: users, mentions from a read-only search, capped score', [L.prof, L.score, wl.W.log]);
  }
  console.log(bad ? `t_srccheck: ${bad} of ${n} FAILED` : `t_srccheck OK (${n})`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
