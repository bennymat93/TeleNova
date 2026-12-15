'use strict';
// 11.1.x: web/dmstream.js (TNDmStream) - Dailymotion as a plain HLS stream in our own player, no ads, no Player ID.
// Recorded answers (src/qa/fixtures_dm, tokens replaced by FAKE), a fake relay; nothing goes to the network.
// Checks: the metadata -> HLS master, errors (404 / geo / password / protected), the master -> variants, the first
// quality by line speed, one retry on a refused master, the 10-minute cache, no relay -> needs_helper, the ad
// manifest never used, the Worker / helper allow-lists, player.js wiring.          node src/qa/web/t_dmstream.js
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const FX = path.join(__dirname, '..', 'fixtures_dm');
const bad = [];
let n = 0;
const ok = (c, m) => { n++; if (!c) bad.push(m); };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b));
const fx = (f) => fs.readFileSync(path.join(FX, f), 'utf8');

const G = {};
new Function('self', fs.readFileSync(path.join(WEB, 'dmstream.js'), 'utf8'))(G);
const D = G.TNDmStream;
const resp = (status, body) => ({status, ok: status >= 200 && status < 300, json: async () => JSON.parse(body), text: async () => body});
function relay(meta, master) {
  const calls = [];
  const f = async (url, opts) => {
    calls.push(url);
    if (url.indexOf(D.META) === 0) return meta.shift();
    return master.shift();
  };
  f.calls = calls;
  return f;
}

(async () => {
  // parse
  const m = D.parseMeta(JSON.parse(fx('meta_ok.json')));
  ok(/^https:\/\/cdndirector\.dailymotion\.com\/cdn\/manifest\/video\/x2fjogo\.m3u8/.test(m.hls), 'hls master');
  eq([m.title, m.duration, m.live], ['Trailer trailer trailer', 153, false], 'meta fields');
  ok(!/dmxleo/.test(m.hls), 'not the ad manifest');
  const v = D.parseMaster(fx('master.m3u8'), m.hls);
  eq(v.map((x) => x.h), [1080, 480, 288], 'variants sorted');
  ok(v[0].url.indexOf('https://vod3.cf.dmcdn.net/') === 0 && v[0].url.indexOf('#') < 0, 'variant url (no #cell)');
  // first quality
  eq(D.pick(v, {}).h, 1080, 'nothing known: up to 1080');
  eq(D.pick(v, {bw: 2000000}).h, 480, '2 Mbit/s: 480 (bw/1.5, cap 720)');
  eq(D.pick(v, {bw: 400000}).h, 288, 'slow: the lowest');
  eq(D.pick(v, {bw: 20000000, maxH: 480}).h, 480, 'maxH');
  ok(D.pick([], {}) === null, 'empty');
  // errors
  const why = (j) => { try { D.parseMeta(j); return 'none'; } catch (e) { return e.code; } };
  eq(why(JSON.parse(fx('meta_404.json'))), 'gone', '404');
  eq(why(JSON.parse(fx('meta_geo.json'))), 'geo', 'DM007');
  eq(why(Object.assign(JSON.parse(fx('meta_ok.json')), {is_password_protected: true})), 'password', 'password');
  eq(why(Object.assign(JSON.parse(fx('meta_ok.json')), {protected_delivery: true})), 'protected', 'protected');
  eq(why(Object.assign(JSON.parse(fx('meta_ok.json')), {qualities: {}})), 'no_stream', 'no stream');
  eq(why(null), 'bad_answer', 'null');

  // resolve through a fake relay
  let t = 1000;
  D._env.now = () => t;
  let f = relay([resp(200, fx('meta_ok.json'))], [resp(200, fx('master.m3u8'))]);
  D._env.fetch = f;
  let r = await D.resolve('x2fjogo', {bw: 20000000});
  ok(/FAKE1080/.test(r.url) && r.mime === 'application/vnd.apple.mpegurl' && r.height === 1080, 'resolve -> 1080 variant');
  ok(f.calls[0] === D.META + 'x2fjogo?app=com.dailymotion.neon', 'metadata address');
  eq(f.calls.length, 2, 'two requests');
  // cache: no request, another quality for another line
  t += 60000;
  D._env.fetch = relay([], []);
  r = await D.resolve('x2fjogo', {bw: 400000});
  ok(/FAKE380/.test(r.url), 'cached, picked again for a slow line');
  // expired: asked again
  t += 11 * 60000;
  f = relay([resp(200, fx('meta_ok.json')), resp(200, fx('meta_ok.json'))], [resp(403, ''), resp(200, fx('master.m3u8'))]);
  D._env.fetch = f;
  r = await D.resolve('x2fjogo', {bw: 20000000});
  ok(/FAKE1080/.test(r.url) && f.calls.length === 4, 'refused master: one fresh retry');
  D.clear();
  D._env.fetch = relay([resp(200, fx('meta_ok.json')), resp(200, fx('meta_ok.json'))], [resp(403, ''), resp(403, '')]);
  try { await D.resolve('x2fjogo'); ok(false, 'no error'); } catch (e) { eq(e.code, 'master', 'refused twice'); }
  D._env.fetch = relay([resp(200, fx('meta_geo.json'))], []);
  try { await D.resolve('x2fjogo'); ok(false, 'no error'); } catch (e) { eq(e.code, 'geo', 'geo through resolve'); }
  D._env.fetch = async () => { const e = new Error('x'); e.code = 'needs_helper'; throw e; };
  try { await D.resolve('x2fjogo'); ok(false, 'no error'); } catch (e) { eq(e.code, 'needs_helper', 'no relay'); }
  try { await D.resolve('../x'); ok(false, 'no error'); } catch (e) { eq(e.code, 'bad_id', 'bad id'); }
  // no TNHelper at all and no env.fetch -> needs_helper
  D._env.fetch = null;
  try { await D.resolve('x2fjogo'); ok(false, 'no error'); } catch (e) { eq(e.code, 'needs_helper', 'no helper.js'); }

  // 11.2.x: the apps' media reader (TNMediaRelay) first - works in apps whose helper relay refuses Dailymotion
  const enc = (x) => new TextEncoder().encode(x);
  function iosMedia(answers) {               // iOS bridge.js: play({url, headers}) registers, range() -> Uint8Array
    const m = {reg: null, log: [], play: async (o) => { m.reg = o; m.log.push(o ? 'play' : 'clear'); return true; },
      range: async (o) => {
        m.log.push({url: o.url, hdr: m.reg && m.reg.url === o.url ? m.reg.headers : null, start: o.start, end: o.end});
        const a = answers.shift();
        if (a instanceof Error) throw a;
        return enc(a);
      }};
    return m;
  }
  D.clear(); D._env.inApp = true;
  let im = iosMedia([fx('meta_ok.json'), fx('master.m3u8')]);
  D._env.media = im;
  D._env.fetch = relay([], []);
  r = await D.resolve('x2fjogo', {bw: 20000000});
  ok(/FAKE1080/.test(r.url) && r.via === 'media', 'ios media reader -> 1080 variant');
  const rq = im.log.filter((x) => typeof x === 'object');
  ok(rq[0].url === D.META + 'x2fjogo?app=com.dailymotion.neon' && rq[0].hdr === null, 'ios: metadata with no headers');
  ok(rq[1].hdr && rq[1].hdr.referer === 'https://www.dailymotion.com/' && /Safari/.test(rq[1].hdr['user-agent']), 'ios: master with Dailymotion headers');
  ok(rq[1].start === 0 && rq[1].end === 1048575, 'ios: one 1 MiB range');
  eq(im.log[im.log.length - 1], 'clear', 'ios: registration cleared after the master');
  eq(D._env.fetch.calls.length, 0, 'helper not asked when the media reader works');
  // Android shell.js: range({url, headers}) -> {status, headers, body: ArrayBuffer}
  D.clear();
  const am = {seen: [], range: async (o) => { am.seen.push(o); const b = enc(am.seen.length === 1 ? fx('meta_ok.json') : fx('master.m3u8')); return {status: 206, headers: {}, body: b.buffer}; }};
  D._env.media = am;
  r = await D.resolve('x2fjogo', {bw: 20000000});
  ok(/FAKE1080/.test(r.url), 'android media reader');
  ok(!am.seen[0].headers && am.seen[1].headers && am.seen[1].headers.referer === 'https://www.dailymotion.com/', 'android: headers only for the master');
  // media reader refused (status 403) -> helper relay takes over
  D.clear();
  const st = new Error('status'); st.status = 403;
  im = iosMedia([fx('meta_ok.json'), st, fx('meta_ok.json'), st]);
  D._env.media = im;
  f = relay([resp(200, fx('meta_ok.json'))], [resp(200, fx('master.m3u8'))]);
  D._env.fetch = f;
  r = await D.resolve('x2fjogo', {bw: 20000000});
  ok(/FAKE1080/.test(r.url) && f.calls.length === 2, 'media master refused twice -> the helper relay');
  // geo through the media reader: final, the helper is not asked
  D.clear();
  D._env.media = iosMedia([fx('meta_geo.json')]);
  f = relay([], []); D._env.fetch = f;
  try { await D.resolve('x2fjogo'); ok(false, 'no error'); } catch (e) { eq([e.code, f.calls.length], ['geo', 0], 'geo stops the chain'); }
  // an old app: no media reader, the helper relay refuses the host -> app_old (the card says "update the app")
  D.clear();
  D._env.media = null;
  D._env.fetch = async () => { const e = new Error('x'); e.code = 'helper_refused'; throw e; };
  try { await D.resolve('x2fjogo'); ok(false, 'no error'); } catch (e) { eq(e.code, 'app_old', 'old app -> app_old'); }
  D._env.inApp = false;
  try { await D.resolve('x2fjogo'); ok(false, 'no error'); } catch (e) { eq(e.code, 'needs_helper', 'website -> needs_helper'); }
  // both readers fail in other ways: the media error is kept (not app_old)
  D._env.inApp = true;
  D._env.media = iosMedia([fx('meta_ok.json'), st, fx('meta_ok.json'), st]);
  try { await D.resolve('x2fjogo'); ok(false, 'no error'); } catch (e) { eq(e.code, 'master', 'media refused + helper refused -> master'); }
  D._env.media = undefined; D._env.inApp = undefined; D._env.fetch = null;
  ok(/pl_dm_app_old: '[^']*עדכנו את האפליקציה/.test(fs.readFileSync(path.join(WEB, 'player.js'), 'utf8')), 'player: he app_old text');
  ok((fs.readFileSync(path.join(WEB, 'player.js'), 'utf8').match(/pl_dm_app_old: '/g) || []).length === 3, 'player: app_old in he/en/ru');
  ok(/s\.dmWhy === 'app_old'/.test(fs.readFileSync(path.join(WEB, 'player.js'), 'utf8')), 'player: app_old card');

  // allow-lists: the Worker passes only these paths and sets Dailymotion-like headers; helper.js routes the hosts
  const worker = fs.readFileSync(path.join(WEB, '..', 'worker', 'index.js'), 'utf8');
  ok(/'www\.dailymotion\.com': \['\/player\/metadata\/video\/'\]/.test(worker) && /'cdndirector\.dailymotion\.com': \['\/cdn\/manifest\/video\/'\]/.test(worker), 'worker allow-list');
  ok(/HOST_HEADERS\[host\]/.test(worker) && /'referer': 'https:\/\/www\.dailymotion\.com\/'/.test(worker), 'worker sets referer');
  const helper = fs.readFileSync(path.join(WEB, 'helper.js'), 'utf8');
  ok(/'www\.dailymotion\.com', 'cdndirector\.dailymotion\.com'/.test(helper), 'helper NO_CORS');
  const player = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
  ok(/em\.kind === 'dailymotion' && await dmDirect\(em, at, mine\)/.test(player), 'player tries the stream first');
  ok(/iosHls \|\| s\.nativeHls === url/.test(player), 'player: own HLS for the stream');
  ok(/'dmstream\.js'/.test(fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8')), 'sw precache');
  ok(!/[?][.]|[?][?]/.test(fs.readFileSync(path.join(WEB, 'dmstream.js'), 'utf8').replace(/\/\/.*$/gm, '').replace(/'[^'\n]*'/g, "''").replace(/\/[^/\n]*\/[gimsuy]*/g, '')), 'ES2019 (no ?. / ??)');

  if (bad.length) { console.log('t_dmstream FAIL\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log('t_dmstream OK (' + n + ')');
})().catch((e) => { console.log('t_dmstream CRASH', e); process.exit(1); });
