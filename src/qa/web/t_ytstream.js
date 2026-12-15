'use strict';
// 11.1.x: web/ytstream.js (TNYtStream) - YouTube as a plain HLS stream in our own player (no iframe, no YouTube ads,
// AI reads the sound). Recorded innertube /player answers (src/qa/fixtures_yt, addresses replaced by FAKE), a fake
// relay; nothing goes to the network. Also checks the app-only gate, the cache, player.js / sw.js / iOS AdBlock wiring.
//                                                                                   node src/qa/web/t_ytstream.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
const FX = path.join(__dirname, '..', 'fixtures_yt');
const bad = [];
let n = 0;
const ok = (c, m) => { n++; if (!c) bad.push(m); };
const fx = (f) => fs.readFileSync(path.join(FX, f), 'utf8');
const G = {};
new Function('self', fs.readFileSync(path.join(WEB, 'ytstream.js'), 'utf8'))(G);
const Y = G.TNYtStream;
const resp = (body) => ({status: 200, ok: true, json: async () => JSON.parse(body)});
const code = async (p) => { try { await p; return 'resolved'; } catch (e) { return e.code; } };

(async () => {
  const m = Y.parse(JSON.parse(fx('player_ok.json')));
  ok(/^https:\/\/manifest\.googlevideo\.com\//.test(m.hls), 'hls master');
  ok(m.title === 'Fake title' && m.duration === 213 && m.live === false, 'meta fields');
  ok(/itag=140/.test(m.audio), 'audio m4a itag 140 preferred');
  const pe = (f) => { try { Y.parse(JSON.parse(fx(f))); return 'none'; } catch (e) { return e.code; } };
  ok(pe('player_nohls.json') === 'no_stream', 'no HLS -> no_stream');
  ok(pe('player_login.json') === 'login', 'bot check -> login');
  ok(pe('player_drm.json') === 'protected', 'DRM -> protected');

  // gate: only the app's built-in relay
  Y._env.relayUrl = 'https://my-worker.example.workers.dev';
  ok(!Y.usable(), 'a helper Worker is not usable (IP-locked addresses)');
  ok(await code(Y.resolve('dQw4w9WgXcQ')) === 'needs_app', 'Worker -> needs_app');
  Y._env.relayUrl = Y.APP_RELAY;
  ok(Y.usable(), 'app relay usable');
  ok(await code(Y.resolve('bad')) === 'bad_id', 'bad id');

  const calls = [];
  Y._env.fetch = async (url, o) => { calls.push({url, o}); return resp(fx('player_ok.json')); };
  const r = await Y.resolve('dQw4w9WgXcQ');
  ok(r.url === m.hls && r.mime === 'application/vnd.apple.mpegurl', 'resolve -> hls');
  const b = JSON.parse(calls[0].o.body);
  ok(calls[0].url === Y.PLAYER && calls[0].o.method === 'POST', 'POST innertube player');
  ok(b.context.client.clientName === 'IOS' && b.videoId === 'dQw4w9WgXcQ', 'IOS client body');
  ok(calls[0].o.headers['X-YouTube-Client-Name'] === '5', 'client header');
  await Y.resolve('dQw4w9WgXcQ');
  ok(calls.length === 1, 'cached');
  Y._env.fetch = async () => resp(fx('player_nohls.json'));
  ok(await code(Y.resolve('9bZkp7q19f0')) === 'no_stream', 'resolve no_stream');
  Y._env.fetch = async () => { const e = new Error('x'); e.code = 'helper_refused'; throw e; };
  ok(await code(Y.resolve('kJQP7kiw5Fk')) === 'needs_app', 'relay refused -> needs_app');

  // 11.1.x desktop: the PC server route (adfree.py)
  Y.clear(); Y._env.pc = {url: 'http://127.0.0.1:8765', token: 'tk'};
  const pcCalls = [];
  Y._env.fetch = async (url, o) => { pcCalls.push({url, o}); return {ok: true, status: 200, json: async () => ({url: 'adfree/relay?u=x&k=y', mime: 'application/vnd.apple.mpegurl', via: 'innertube'})}; };
  const pr = await Y.pc('yt', 'dQw4w9WgXcQ');
  ok(pr.url === 'http://127.0.0.1:8765/adfree/relay?u=x&k=y' && pcCalls[0].url === 'http://127.0.0.1:8765/adfree/yt/dQw4w9WgXcQ', 'pc -> relay url');
  ok(pcCalls[0].o.headers['x-tn-token'] === 'tk', 'pc sends the token');
  Y._env.fetch = async () => ({ok: false, status: 404, json: async () => ({error: 'no_stream'})});
  ok(await code(Y.pc('dm', 'x8abcd1')) === 'no_stream', 'pc error passed on');
  ok(await code(Y.pc('yt', 'bad')) === 'bad_id', 'pc bad id');
  Y._env.pc = null;
  ok(await code(Y.pc('yt', 'dQw4w9WgXcQ')) === 'no_pc', 'no PC server -> no_pc');
  delete Y._env.pc;

  // wiring
  const pl = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
  ok(/em\.kind === 'youtube' && await ytDirect\(em, at, mine\)/.test(pl), 'player.js openEmbed -> ytDirect');
  ok(/s\.ytNo = s\.ytStream; s\.ytStream = ''; s\.failed = false; openEmbed/.test(pl), 'player.js fail -> embed fallback');
  ok(/!s\.adsOk && em\.ads !== true/.test(pl) && /reason: 'ads'/.test(pl), 'player.js: no ad-bearing embed unless chosen');
  ok(/pl_with_ads/.test(pl) && (pl.match(/pl_with_ads:/g) || []).length === 3, 'player.js: "with ads" button, he/en/ru');
  ok(/pcDirect\('yt'/.test(pl) && /pcDirect\('dm'/.test(pl), 'player.js: PC route for YouTube + Dailymotion');
  ok(/'ytstream\.js'/.test(fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8')), 'sw.js caches ytstream.js');
  const src = fs.readFileSync(path.join(WEB, 'ytstream.js'), 'utf8');
  ok(!/\?\?|\?\./.test(src.replace(/\/\/.*$/gm, '').replace(/'[^'\n]*'/g, "''")), 'ES2019 (no ?? / ?.)');
  ok(/\r\n/.test(src), 'CRLF');
  const ab = fs.readFileSync(path.join(ROOT, 'ios-app', 'Sources', 'AdBlock.swift'), 'utf8');
  ok(/ytPaths/.test(ab) && /JSONSerialization/.test(ab) && !/"[^"\n]*\|[^"\n]*"/.test(ab.split('ytPaths')[1].split('\n')[0]), 'iOS AdBlock YouTube paths, no | in rules');
  const aj = fs.readFileSync(path.join(ROOT, 'android/app/src/main/java/io/github/bennymat93/telenova/AdBlock.java'), 'utf8');
  ok(/YT_PATHS/.test(aj) && /"\/pagead\/"/.test(aj) && /ad_type=/.test(aj) && /"flashtalking\.com"/.test(aj), 'Android AdBlock: YouTube ad paths + iOS host list');
  ok(/exact = \["ads\.dailymotion\.com"/.test(ab) && /tn-adblock-3/.test(ab), 'iOS AdBlock: Dailymotion ad hosts, new rule-list id');
  ok(fs.readFileSync(path.join(ROOT, 'mac-app/Sources/AdBlock.swift'), 'utf8') === ab, 'Mac AdBlock = iOS AdBlock');
  for (const h of ['ios-app/Sources/HelperRelay.swift', 'android/app/src/main/java/io/github/bennymat93/telenova/HelperRelay.java'])
    ok(/www\.youtube\.com"[^\n]*\/youtubei\/v1\//.test(fs.readFileSync(path.join(ROOT, h), 'utf8')), h + ' allows /youtubei/v1/');

  if (bad.length) { console.log('FAIL ' + bad.length + '/' + n); bad.forEach((x) => console.log('  - ' + x)); process.exit(1); }
  console.log('t_ytstream OK ' + n + ' checks');
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
