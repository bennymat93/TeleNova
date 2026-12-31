'use strict';
// node src/qa/web/t_iptv_inputs.js - what Live TV and My sources accept on the web: the shared playlist cases (the Kodi
// twin runs them in src/qa/t_iptv_merge.py), bytes, guides, own lists, Xtream accounts of My sources, the order and the
// engine of a channel's sources. No network; every address and login is made up.
const path = require('path'), fs = require('fs'), vm = require('vm'), zlib = require('zlib');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const M3 = require(path.join(WEB, 'm3ulib.js')), MS = require(path.join(WEB, 'mysources.js'));
const CASES = require('./mysources/m3u_cases.json');
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log('FAIL', what); } };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + ': ' + JSON.stringify(a));

const dom = require('./live_fakedom.js').make();
const store = {}, provs = {}, files = {}, asked = [], engines = [];
let ua = 'Chrome', proto = 'https:';
const TN = Object.assign({i18n: {add() {}}, t: (k, ...a) => k + (a.length ? ':' + a.join(',') : ''), lang: () => 'en', rtl: () => false, registerPage() {}, registerProvider: (k, v) => { provs[k] = v; }, on() {},
  provider: async (k) => provs[k] || null, settings: {get: (k, d) => d, helper: () => ''}, get: (k, d) => (k in store ? JSON.parse(JSON.stringify(store[k])) : d), put: (k, v) => { store[k] = v; },
  store: {favs: () => [], art: () => ''}, noteHistory() {}, loadScript: async () => {}, ensureHls: async () => null, hlsCfg: (x) => x, hlsWatch() {}}, dom.ui);
const ctx = vm.createContext({TN, console, URLSearchParams, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, URL, Intl, TextDecoder, Uint8Array, document: dom.document, AbortController, MediaSource: class {},
  MutationObserver: class { observe() {} disconnect() {} }, navigator: {get userAgent() { return ua; }}, location: {get protocol() { return proto; }}, TNM3u: M3,
  fetch: async (u) => { asked.push(String(u)); if (!(u in files)) throw new Error('network'); return new Response(files[u]); }});
ctx.self = ctx;
for (const f of ['epg', 'iptv']) vm.runInContext(fs.readFileSync(path.join(WEB, f + '.js'), 'utf8'), ctx);
const I = provs.iptv, L = provs.iptv_lib, G = provs.epg;

function encode(text, enc) {
  if (enc === 'utf-8') return Buffer.from(text);
  if (enc.startsWith('utf-16')) return Buffer.concat([enc.endsWith('bom') ? Buffer.from([255, 254]) : Buffer.alloc(0), Buffer.from(text, 'utf16le')]);
  const map = new Map();
  for (let b = 128; b < 256; b++) map.set(new TextDecoder(enc).decode(Uint8Array.of(b)), b);
  return Buffer.from([...text].map((c) => (c.charCodeAt(0) < 128 ? c.charCodeAt(0) : map.get(c))));
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  for (const c of CASES.lists) {
    const p = M3.parse(c.text, c.base || '');
    eq(p.items.map((x) => [x.name, x.url, x.group, x.attrs['tvg-id'] || '']), c.want, 'list: ' + c.what);
    if (c.guides) eq(M3.guides(p.head, c.base), c.guides, 'guide addresses');
    for (const k of Object.keys(c.attrs || {})) ok(p.items[0].attrs[k] === c.attrs[k], 'header ' + k);
  }
  for (const c of CASES.bytes) {
    const raw = encode(c.text, c.enc);
    ok(M3.decode(new Uint8Array(raw)) === c.text, 'bytes: ' + c.what);
    ok(await M3.readText(new Response(zlib.gzipSync(raw))) === c.text, 'bytes, gzip: ' + c.what);
  }
  ok(M3.decode(new Uint8Array(Buffer.concat([Buffer.from('ערוץ '.repeat(30)), Buffer.from([0xd7])]))).startsWith('ערוץ '), 'one broken byte: still UTF-8');
  const ts = new Uint8Array(1000); ts[0] = ts[188] = 0x47;
  ok(await M3.readText(new Response(ts)).catch((e) => e.code) === 'media' && await M3.readText(new Response('x'.repeat(50)), 10).catch((e) => e.code) === 'big', 'the broadcast itself / too large');
  const long = '#EXTM3U\n' + Array.from({length: 3000}, (_, i) => '#EXTINF:-1,C' + i + '\nhttps://s.test/' + i).join('\n');
  for (const [what, r, max] of [['an answer', new Response(long), 9000], ['with its length known', new Response(long, {headers: {'content-length': String(long.length)}}), 9000], ['a file', new Blob([long]), 9000],
    ['gzip, past the limit unpacked', new Response(zlib.gzipSync('x' + '\n'.repeat(99) + long)), 12000], ['half a gzip answer', new Response(new ReadableStream({start(c) { const z = zlib.gzipSync(long); for (let i = 0; i < z.length; i += 1000) c.enqueue(new Uint8Array(z.subarray(i, i + 1000))); c.close(); }})), 5000]]) {
    const part = {}, text = await M3.readText(r, max, part).catch((e) => e.code || String(e)), rows = M3.parse(text).items;
    ok(part.cut && rows.length > 100 && rows.length < 3000 && rows.every((x, i) => x.url === 'https://s.test/' + i), 'a huge list keeps the part that was read: ' + what + ' ' + rows.length + ' ' + text.slice(0, 40));
  }

  // My sources
  for (const [u, hint] of CASES.hints) ok(!!MS.detectInput(u).hint === hint, 'hint ' + u);
  for (const [u, type, url] of CASES.bare) { const d = MS.detectInput(u); ok(d.type === type && (d.url || '') === url, 'typed ' + u + ' ' + JSON.stringify(d)); }
  const pages = {'https://h.test/live': '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8', 'https://h.test/v.m3u8': '#EXTM3U\n#EXT-X-TARGETDURATION:6\n', 'https://h.test/ch.m3u8': '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-ENDLIST', 'https://h.test/epg/list.php': '#EXTM3U\n#EXTINF:-1,A\nhttps://s.test/1'};
  const got = [];
  for (const u of ['https://h.test/live', 'https://h.test/ch.m3u8', 'https://h.test/epg/list.php', 'https://h.test/no/epg']) got.push((await MS.sniff(MS.detectInput(u), async (v) => { if (!pages[v]) throw new Error('x'); return pages[v]; })).type);
  eq(got, ['m3u', 'direct', 'm3u', 'xmltv'], 'the content decides, the guess stays when nothing answers');
  const big = '#EXTM3U\n' + Array.from({length: 5000}, (_, i) => '#EXTINF:-1,C' + i + '\nhttps://s.test/' + i).join('\n');
  ok(MS.countM3u(big) === 5000 && MS.parseM3u(big).length === 3000, 'counts are whole');
  ok(MS.fullUrl({url: 'https://h.test/l.m3u?x=1'}, {url: 'https://u:p@h.test/l.m3u?token=D&x=1'}).includes('token=D') && typeof I.fetchText === 'function', 'a key kept apart joins the address; the helper path is exported');

  // the guide
  const now = Date.UTC(2026, 0, 1, 11, 30), X = (t) => G.parseXmltv(t, now);
  const a = X("<tv><channel lang=\"he\" id='kx1'><display-name><![CDATA[Guide Chan]]></display-name></channel><programme start=\"202601011100 +0000\" channel='kx1'><title>&#x5d0;&#1489;</title></programme><programme channel=\"kx1\" start=\"20260101120000 +0000\" stop=\"20260101130000 +0000\"><title>B</title></programme></tv>");
  ok(a.channels === 1 && a.programmes === 2, 'any attribute order and quotes, no seconds, no stop');
  eq(a.ch['x:kx1'].p.map((p) => [p[1] - p[0], p[2]]), [[3600, 'אב'], [3600, 'B']], 'the stop comes from the next programme; hex entities');
  ok(a.ch['x:kx1'].n === 'Guide Chan', 'CDATA display-name');
  G._set({index: a.index, ch: a.ch, generated: 1});
  const zed = L.merge(L.parseM3u('#EXTINF:-1 tvg-id="KX1" tvg-shift="1",Zed\nhttps://s.test/1'), 'own:0', false).items[0];
  ok(G.keyOf(zed) === 'x:kx1' && G.nowNext(zed, now + 3600000).now.title === 'אב', 'matched by tvg-id, tvg-shift applied');
  ok(G.keyOf({name: 'Q', tname: 'Guide Chan'}) === 'x:kx1', 'matched by tvg-name');

  // own lists
  const own = L.merge(L.parseM3u('#EXTINF:-1,A\nhttp://s.test/a\n#EXTINF:-1 group-title="G",N\nhttps://s.test/n1\n#EXTINF:-1,C\nhttp://s.test/c\n#EXTINF:-1,N HD\nhttps://s.test/n2\n#EXTINF:-1,F\nhttps://s.test/movie/u/p/1.mkv\n#EXTINF:-1,R\nrtmp://s.test/r\n#KODIPROP:inputstream.adaptive.license_key=x\n#EXTINF:-1,D\nhttps://s.test/d.mpd\n'), 'own:0', false);
  eq(own.items.map((c) => c.name), ['A', 'N', 'C', 'N HD', 'F', 'R', 'D'], 'an own list keeps its order');
  ok(own.items[1].more[0] === 'https://s.test/n2' && own.items[4].cls === 'VOD' && own.items[5].proto === 'rtmp' && own.items[6].drm, 'copies help each other; films apart; rtmp and DRM marked');
  store.iptv_own = [{name: 'One', url: 'https://h.test/one'}, {name: 'L', url: 'https://h.test/l.m3u.gz'}, {name: 'File', rows: [['ע', 'https://s.test/1', '', 'G', {'tvg-id': 'i', radio: 'true'}]]}];
  files['https://h.test/one'] = '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\ns1.ts\n#EXTINF:6,\ns2.ts';
  files['https://h.test/l.m3u.gz'] = zlib.gzipSync('#EXTM3U url-tvg="g.xml"\n#EXTINF:-1,Rel\nsub/a.m3u8');
  eq((await I.load('own:0')).items.map((c) => [c.name, c.url]), [['One', 'https://h.test/one']], 'a single stream is one channel');
  const l1 = await I.load('own:1');
  eq([l1.items.map((c) => c.name), l1.guides], [['Rel'], ['https://h.test/g.xml']], 'a gzip list, its guide');
  const f = (await I.load('own:2')).items[0];
  ok(f.tid === 'i' && f.radio, 'an uploaded row keeps tvg-id and radio');
  // an Xtream account added in My sources: a list of its own, built in memory
  store.mysrc = [{id: 'x1', type: 'xtream', name: 'Panel', url: 'https://p.test', on: true}, {id: 'x2', type: 'xtream', name: 'No login', url: 'https://q.test', on: true}];
  store.mysrc_tokens = {x1: {user: 'U', pass: 'P&1'}};
  const addr = M3.xtream('https://p.test', 'U', 'P&1');
  eq(M3.xtream('http://ex.test:8080', 'u 1', 'p&1').m3u, CASES.xtream, 'the stored address is the one Kodi stores: one account stays one list after a sync');
  ok(addr.m3u.endsWith('output=ts'), 'output=ts is stored');
  files[addr.m3u.replace('output=ts', 'output=m3u8')] = '#EXTM3U\n#EXTINF:-1,Panel One\nhttps://p.test/live/U/P/7.ts';
  files['channels_il.json'] = '[]';
  const keep = JSON.stringify(store);
  ok(L.allOwn().length === 4, 'one account with a login = one list');
  const x = await I.load('own:3');
  ok(x.items[0].name === 'Panel One' && x.guides[0] === addr.xml && JSON.stringify(store) === keep, 'its channels and guide; nothing written');
  ok(asked.some((u) => /output=m3u8$/.test(u)) && !asked.some((u) => /output=ts$/.test(u)) && /output=m3u8$/.test(MS.xtreamM3u('https://p.test', {user: 'U', pass: 'P'})), 'the panel is asked for the HLS form');
  ok((await I.search('panel one')).length === 1, 'search finds its channels');

  // the sources of a channel: kind and order
  const kinds = (u, plain) => L.candidates(/^http:/.test(u) ? {http: [u]} : {urls: [u]}, true, plain).map((c) => c.via + ' ' + c.kind + ' ' + c.url);
  eq(kinds('https://h.test/live/U/P/7.ts'), ['direct hls https://h.test/live/U/P/7.m3u8', 'direct ts https://h.test/live/U/P/7.ts'], 'Xtream: HLS first');
  eq(kinds('https://cdn.t/hls/kan/11'), ['direct hls https://cdn.t/live/hls/kan/11.m3u8', 'direct hls https://cdn.t/hls/kan/11', 'direct ts https://cdn.t/hls/kan/11'], 'no .ts: the address itself is tried as a playlist too');
  eq([kinds('https://h.test/a.ts')[0], kinds('https://h.test/d.mpd')[0]], ['direct ts https://h.test/a.ts', 'direct dash https://h.test/d.mpd'], 'raw TS and DASH');
  eq(kinds('http://h.test:81/a.m3u8', false), ['upgrade hls https://h.test:81/a.m3u8'], 'https page: no helper try that cannot work');
  eq(kinds('http://h.test:81/a.m3u8', true)[0], 'plain hls http://h.test:81/a.m3u8', 'http page / Android app: the address itself');

  // Keshet's ticket: used again while valid, a refusal is not hammered
  let asks = 0;
  const give = async () => { asks++; return {ok: true, json: async () => ({caseId: '1', tickets: [{ticket: 'hdnea%3Dst%3D1~exp%3D9999999999~hmac%3Da'}]})}; };
  await L.makoGet({link: '/a.m3u8'}, give); await L.makoGet({link: '/a.m3u8'}, give);
  ok(asks === 1, 'one ticket for two opens');
  const no = async () => { asks++; throw new Error('cors'); };
  await L.makoGet({link: '/b.m3u8'}, no); await L.makoGet({link: '/c.m3u8'}, no);
  ok(asks === 3, 'one failure does not stop the next channel: ' + asks);
  await L.makoGet({link: '/d.m3u8'}, no);
  ok(asks === 3, 'after two failures in a row the service rests');
  L.makoFresh();
  const slow = async () => { asks++; throw Object.assign(new Error('t'), {name: 'AbortError'}); };
  for (const l of ['/e', '/f', '/g']) await L.makoGet({link: l}, slow);
  ok(asks === 6, 'Try again asks at once; our own timeout is not a refusal');

  // the sources of an opened channel, as the built-in player (V12: player.js, o.chan) gets them; a stand-in player here
  let rec = null;
  provs.player = {open(o) {
    rec = {o, src: [], fail: null, on: true};
    const x = rec;
    x.run = o.chan.start({alive: () => x.on, say() {}, mark() {}, fail: (f) => { x.fail = f; }, play: (s) => { x.src.push(s); }});
    return x;
  }};
  await I.open({name: 'K', urls: ['https://s.test/k.m3u8'], http: []});
  await wait(10);
  ok(rec.o.live && rec.o.title === 'K' && rec.src.length === 1 && rec.src[0].kind === 'hls' && rec.src[0].url === 'https://s.test/k.m3u8', 'the channel opens in the built-in player with its stream');
  rec.run.started();
  rec.run.failed({played: true, hls: 'media'});
  ok(rec.src.length === 2 && rec.src[1].url === 'https://s.test/k.m3u8', 'a broadcast that broke off: the same source once more');
  rec.run.failed({played: true, hls: 'media'});
  ok(rec.fail && /iptv_fail/.test(rec.fail.text), 'and then the reason, not a loop');
  rec.on = false;
  // a web page behind .m3u8: the raw engine is tried, the viewer is not told that it is an MPEG-TS broadcast
  let tsSees = false;
  ctx.mpegts = {getFeatureList: () => ({mseLivePlayback: true}), Events: {ERROR: 'err', MEDIA_INFO: 'mi'}, createPlayer: () => { const h = {}; return {on(e, fn) { h[e] = fn; }, attachMediaElement() {}, load() { setTimeout(() => { if (tsSees) h.mi(); h.err(); }, 5); }, play() {}, destroy() {}}; }};
  const tells = async (url, sees, parsing) => {
    tsSees = sees;
    await I.open({name: 'D', urls: [url], http: []});
    await wait(10);
    if (parsing) rec.run.failed({hls: 'network', status: 200, parse: true});
    const last = rec.src[rec.src.length - 1];
    ok(last.kind === 'ts' && last.url === url, 'the raw engine is tried: ' + url);
    await last.attach({}, {fail: (e) => rec.run.failed(e)});
    await wait(30);
    rec.on = false;
    return rec.fail.text + ' ' + rec.fail.sub;
  };
  const said = await tells('https://s.test/dead.m3u8', false, true);
  ok(/iptv_fail/.test(said) && !/iptv_why_ts/.test(said), 'a dead .m3u8 is not called MPEG-TS');
  ok(/iptv_why_ts/.test(await tells('https://s.test/odd.m3u8', true, true)), 'TS data that did come is said');
  ok(/iptv_why_ts/.test(await tells('https://s.test/a.ts', false, false)), 'an address listed as .ts is said');
  // a YouTube broadcast: YouTube's own player (with its ads) only when the viewer asks for it, and inside our player
  await I.open({name: 'Y', urls: [], http: [], yt: 'UCvcdHbNAQvbe2GuIDLhlwaw'});
  await wait(20);
  ok(!rec.src.length && rec.fail && rec.fail.buttons.some((b) => b.label === 'iptv_yt_ads'), 'no ad-free stream: said, with the choice');
  rec.fail.buttons.find((b) => b.label === 'iptv_yt_ads').act();
  await wait(5);
  ok(rec.src.length === 1 && rec.src[0].embed.id === 'live:UCvcdHbNAQvbe2GuIDLhlwaw', 'the choice plays inside the built-in player');
  rec.on = false;
  // a failed channel: Try again asks Keshet at once
  ctx.fetch = async () => { asks++; throw new Error('net'); };
  L.makoFresh();
  await L.makoGet({link: '/h'}, no); await L.makoGet({link: '/i'}, no);
  asks = 0;
  const M = {name: 'M', urls: [], http: [], mako: [{link: '/j'}]};
  await I.open(M);
  await wait(30);
  const rested = asks;
  ok(rec.fail && rec.fail.retry === true, 'the card offers Try again');
  rec.on = false;
  await I.open(M);
  await wait(1300);
  ok(rested === 0 && asks === 1, 'Try again ends the rest: ' + rested + ' ' + asks);
  console.log(bad ? bad + ' of ' + n + ' FAILED' : 'all ' + n + ' passed');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
