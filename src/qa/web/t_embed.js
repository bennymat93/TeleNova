'use strict';
// 6.7.5: web/embedplay.js (TNEmbed) - YouTube and Dailymotion inside our own player through their official embedded
// players. A fake frame speaks the YouTube IFrame API protocol and the Dailymotion SDK protocol; nothing is loaded.
// Checks: can() / parse, the frame address (controls off, playsinline, enablejsapi, origin, nocookie host, sandbox
// with no pop-ups), the hand-shake, the clock between reports, every command, the error codes (101 / 150 -> a clear
// text, never a link out), ended / buffering, playlists, iPhone (muted start, "tap for sound"), Dailymotion events,
// its subtitle list, the "basic" fallback, the time-out, open() -> player.open({embed}), and that none of W5's
// files opens a window, a tab or another address (owner rule R3).      node src/qa/web/t_embed.js
// 6.7.6: Dailymotion through the owner's Player ID - geo.dailymotion.com/player/<id>.html?video=<id>, no id = no frame.
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const bad = [];
let n = 0;
const ok = (c, m) => { n++; if (!c) bad.push(m); };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- a very small DOM
function mkEl(tag) {
  const e = {tagName: tag, style: {}, attrs: {}, children: [], listeners: {}, className: '', parentNode: null,
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k]; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; },
    addEventListener(nm, f) { (this.listeners[nm] = this.listeners[nm] || []).push(f); }};
  if (tag === 'iframe') e.contentWindow = {posted: [], postMessage(d, o) { this.posted.push([d, o]); }};
  return e;
}
function mkWorld() {
  const win = {listeners: {}, addEventListener(nm, f) { (this.listeners[nm] = this.listeners[nm] || []).push(f); },
    removeEventListener(nm, f) { this.listeners[nm] = (this.listeners[nm] || []).filter((x) => x !== f); }};
  const doc = {createElement: mkEl, defaultView: win};
  const host = mkEl('div');
  host.ownerDocument = doc;
  const frame = () => host.children[0] && host.children[0].children[0];
  const say = (origin, data, source) => (win.listeners.message || []).slice().forEach((f) => f({origin, data, source: source || frame().contentWindow}));
  const sent = () => frame().contentWindow.posted.map((p) => { try { return JSON.parse(p[0]); } catch (e) { return p[0]; } });
  return {win, doc, host, frame, say, sent};
}
const setNav = (ua, touch) => Object.defineProperty(globalThis, 'navigator', {value: {userAgent: ua, maxTouchPoints: touch || 0}, configurable: true, writable: true});
globalThis.location = {origin: 'https://app.example'};
setNav('Mozilla/5.0 (Windows NT 10.0) Chrome/130');
const E = require(path.join(WEB, 'embedplay.js'));
const YT = 'https://www.youtube-nocookie.com', DM = 'https://www.dailymotion.com';
const VID = 'dQw4w9WgXcQ', LIST = 'UUabcdefghij1234567890ab';

(async () => {
  // ---- can / parse
  eq(E.can('https://www.youtube.com/watch?v=' + VID + '&t=1m5s'), {kind: 'youtube', id: VID, start: 65}, 'watch link with a time');
  eq([E.can('https://youtu.be/' + VID), E.can('youtube.com/shorts/' + VID), E.can('https://www.youtube-nocookie.com/embed/' + VID), E.can('https://m.youtube.com/live/' + VID)].map((x) => x && x.id), [VID, VID, VID, VID], 'short, shorts, embed and live links');
  eq(E.can('plugin://plugin.video.youtube/play/?video_id=' + VID), {kind: 'youtube', id: VID}, 'the Kodi play address');
  eq([E.can('https://www.dailymotion.com/video/x8abc12_a-title'), E.can('https://dai.ly/x8abc12'), E.can('https://geo.dailymotion.com/player.html?video=x8abc12'), E.can('https://www.dailymotion.com/embed/video/x8abc12')].map((x) => x && x.kind + ':' + x.id),
    ['dailymotion:x8abc12', 'dailymotion:x8abc12', 'dailymotion:x8abc12', 'dailymotion:x8abc12'], 'Dailymotion links');
  eq([E.can('https://evil.example/watch?v=' + VID), E.can('https://www.youtube.com/@name'), E.can('https://www.youtube.com/channel/UCEK3tT7DcfWGWJpNEDBdWog'), E.can('the matrix'), E.can(''), E.can(null),
    E.can('https://youtube.com.evil.tv/watch?v=' + VID), E.can('https://vimeo.com/123')], [null, null, null, null, null, null, null, null], 'not a video of the two services');
  eq([E.can({embed: {kind: 'youtube', id: VID}}), E.can({yt: VID}), E.can({kind: 'dailymotion', id: 'x8abc12'}), E.can({ext: 'https://www.youtube.com/watch?v=' + VID}), E.can({url: 'https://a/b.mp4'}), E.can({embed: {kind: 'youtube', id: 'x'}})].map((x) => x && x.kind),
    ['youtube', 'youtube', 'dailymotion', 'youtube', null, null], 'items: embed, yt, kind + id, ext');
  eq(E.can({embed: {kind: 'youtube', id: 'list:' + LIST}}), {kind: 'youtube', id: 'list:' + LIST}, 'a playlist id');
  eq([E.reason('youtube', 101), E.reason('youtube', 150), E.reason('youtube', '153'), E.reason('youtube', 100), E.reason('youtube', 5), E.reason('dailymotion', 'DM007'), E.reason('dailymotion', 'dm016'), E.reason('dailymotion', 'DM002'), E.reason('dailymotion', 'x')],
    ['no_embed', 'no_embed', 'no_embed', 'gone', 'failed', 'geo', 'no_embed', 'gone', 'failed'], 'error codes -> reasons');

  // ---- texts: he / en / ru in step
  const langs = Object.keys(E.TEXTS);
  eq(langs, ['he', 'en', 'ru'], 'three languages');
  const want = Object.keys(E.TEXTS.en).sort().join('|');
  for (const l of langs) {
    ok(Object.keys(E.TEXTS[l]).sort().join('|') === want, l + ': the same keys as en');
    for (const k of Object.keys(E.TEXTS[l])) {
      const v = E.TEXTS[l][k];
      ok(typeof v === 'string' && v.trim() && k.indexOf('emb_') === 0, l + '.' + k + ' is a text with the emb_ prefix');
      ok((v.match(/%s/g) || []).length === (E.TEXTS.en[k].match(/%s/g) || []).length, l + '.' + k + ': the same number of %s');
    }
  }
  for (const why of ['no_embed', 'gone', 'geo', 'failed', 'timeout']) ok(('emb_' + why) in E.TEXTS.en, 'a text for the reason ' + why);
  eq(E.text('emb_failed', 'YouTube'), 'The YouTube player could not play this video.', 'text() fills %s');

  // ---- YouTube: the frame, the hand-shake, the clock, the commands
  {
    const w = mkWorld();
    const p = E.create('youtube', VID, w.host, {start: 30, muted: false, lang: 'he'});
    const fr = w.frame(), u = new URL(fr.src), q = u.searchParams;
    eq([u.origin, u.pathname], [YT, '/embed/' + VID], 'the official embed on the nocookie host');
    eq([q.get('enablejsapi'), q.get('controls'), q.get('playsinline'), q.get('origin'), q.get('autoplay'), q.get('mute'), q.get('start'), q.get('hl'), q.get('fs'), q.get('rel')],
      ['1', '0', '1', 'https://app.example', '1', '0', '30', 'iw', '0', '0'], 'IFrame API parameters');
    ok(fr.attrs.sandbox && !/allow-popups|allow-top-navigation/.test(fr.attrs.sandbox) && /allow-scripts/.test(fr.attrs.sandbox), 'the frame cannot open a window or leave the app (sandbox)');
    ok(!/encrypted-media/.test(fr.attrs.allow) && /autoplay/.test(fr.attrs.allow), 'allow: autoplay, no encrypted-media');
    ok(fr.attrs.referrerpolicy === 'strict-origin-when-cross-origin', 'a referrer is sent (YouTube error 153 otherwise)');
    const wrap = w.host.children[0];
    ok(wrap.children.length === 2 && wrap.children[1].className === 'emb-shield', 'a shield over the frame takes the taps');
    (fr.listeners.load || []).forEach((f) => f());
    eq(w.sent()[0], {event: 'listening', id: 1, channel: 'widget'}, 'the hand-shake asks the player to report');
    ok(fr.contentWindow.posted[0][1] === YT, 'messages go to the YouTube origin only');
    let settled = false;
    p.then(() => { settled = true; }, () => { settled = true; });
    w.say('https://evil.example', JSON.stringify({event: 'onReady'}));
    w.say(YT, JSON.stringify({event: 'onReady'}), {other: 1});
    await wait(5);
    ok(!settled, 'a message from another origin or another window is ignored');
    w.say(YT, JSON.stringify({event: 'initialDelivery', info: {duration: 200, currentTime: 30, playerState: -1, availablePlaybackRates: [0.5, 1, 1.5, 2], volume: 80, muted: false}}));
    w.say(YT, JSON.stringify({event: 'onReady'}));
    const eng = await p;
    ok(eng && eng.el === wrap && eng.kind === 'youtube', 'create resolves with the engine once the player is ready');
    const listened = w.sent().filter((m) => m.func === 'addEventListener').map((m) => m.args[0]);
    ok(listened.includes('onStateChange') && listened.includes('onError'), 'state and error events are asked for');
    const ev = [];
    ['playing', 'pause', 'time', 'ended', 'error', 'buffering', 'needgesture'].forEach((k) => eng.on(k, (d) => ev.push(k === 'time' ? 'time' : k === 'error' ? 'error:' + d.reason : k)));
    eq([eng.duration(), eng.time(), eng.paused(), eng.rates(), Math.round(eng.volume() * 100), eng.qualities()], [200, 30, true, [0.5, 1, 1.5, 2], 80, []], 'the first report');
    const realNow = Date.now;
    let clock = realNow();
    Date.now = () => clock;
    // V7.0: the clock between reports runs on performance.now (monotonic): the same fake time drives both
    const perf = globalThis.performance, realPerf = perf && perf.now;
    if (perf) perf.now = () => clock;
    w.say(YT, JSON.stringify({event: 'infoDelivery', info: {playerState: 1, currentTime: 31}}));
    ok(!eng.paused() && ev.includes('playing'), 'playing');
    clock += 2000;
    ok(Math.abs(eng.time() - 33) < 0.01, 'the clock runs between two reports (subtitle sync): ' + eng.time());
    w.say(YT, JSON.stringify({event: 'onPlaybackRateChange', info: 2}));
    clock += 1000;
    ok(Math.abs(eng.time() - 35) < 0.01 && eng.rate() === 2, 'the clock follows the speed: ' + eng.time());
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 3}));
    clock += 5000;
    ok(Math.abs(eng.time() - 35) < 0.01 && ev.includes('buffering'), 'buffering stops the clock');
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 1}));
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 2}));
    clock += 5000;
    ok(eng.paused() && Math.abs(eng.time() - 35) < 0.01 && ev.includes('pause'), 'pause stops the clock');
    Date.now = realNow;
    if (perf) perf.now = realPerf;
    fr.contentWindow.posted.length = 0;
    eng.play(); eng.pause(); eng.seek(90); eng.setRate(1.5); eng.setVolume(0.4); eng.mute(true);
    eq(w.sent().map((m) => [m.func].concat(m.args)), [['playVideo'], ['pauseVideo'], ['seekTo', 90, true], ['setPlaybackRate', 1.5], ['setVolume', 40], ['mute']], 'the commands of the IFrame API');
    ok(eng.time() === 90 && eng.setQuality('hd720') === false, 'seek moves the clock at once; the quality cannot be chosen on YouTube');
    eq(await eng.captions(), [], 'YouTube gives no caption text: captions() is empty (the player shows the message)');
    fr.contentWindow.posted.length = 0;
    eng.cc.set('en', 'he');
    eq(w.sent().map((m) => [m.func, m.args]).pop(), ['setOption', ['captions', 'track', {languageCode: 'en', translationLanguage: {languageCode: 'iw'}}]], 'YouTube\'s own captions with its own translation');
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 0}));
    ok(ev.includes('ended') && eng.time() === 200, 'ended');
    w.say(YT, JSON.stringify({event: 'onError', info: 150}));
    w.say(YT, JSON.stringify({event: 'onError', info: 100}));
    ok(ev.includes('error:no_embed') && ev.includes('error:gone'), 'errors 150 and 100 reach the player with a reason: ' + ev.filter((x) => /error/.test(x)));
    let errText = '';
    eng.on('error', (d) => { errText = d.text; });
    w.say(YT, JSON.stringify({event: 'onError', info: 101}));
    ok(errText === E.TEXTS.en.emb_no_embed && !/youtube\.com/i.test(errText), 'embedding disabled: a clear text, no address');
    eng.destroy();
    ok(w.host.children.length === 0 && (w.win.listeners.message || []).length === 0, 'destroy removes the frame and the listener');
    eng.destroy();
  }
  // ---- V9: a playlist steps over an item the player refuses; the last item still reports the error
  {
    const w = mkWorld();
    const p = E.create('youtube', 'list:PLabcdefghij', w.host, {muted: true, lang: 'en', ytKey: ''});
    w.say(YT, JSON.stringify({event: 'initialDelivery', info: {duration: 100, playerState: -1, playlist: ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'], playlistIndex: 0, videoData: {video_id: 'aaaaaaaaaaa'}}}));
    w.say(YT, JSON.stringify({event: 'onReady'}));
    const eng = await p;
    const ev = [];
    eng.on('skipped', (d) => ev.push('skip:' + d.id));
    eng.on('error', (d) => ev.push('error:' + d.reason));
    w.say(YT, JSON.stringify({event: 'onError', info: 150}));
    ok(ev[0] === 'skip:aaaaaaaaaaa' && w.sent().some((m) => m.func === 'nextVideo') && !ev.some((x) => /^error/.test(x)), 'a refused playlist item is skipped, not an error: ' + ev);
    w.say(YT, JSON.stringify({event: 'infoDelivery', info: {playlistIndex: 2, videoData: {video_id: 'ccccccccccc'}}}));
    w.say(YT, JSON.stringify({event: 'onError', info: 150}));
    ok(ev.includes('error:no_embed'), 'the last item of the list reports the error: ' + ev);
    eng.destroy();
  }
  // ---- an error before "ready" rejects; the time-out rejects
  {
    const w = mkWorld();
    const p = E.create('youtube', VID, w.host, {});
    w.say(YT, JSON.stringify({event: 'onError', info: 150}));
    const r = await p.then(() => null, (e) => e);
    ok(r && r.reason === 'no_embed' && r.text && w.host.children.length === 0, 'an error before ready: rejected with the reason, the frame removed');
    const keep = E.cfg.readyMs;
    E.cfg.readyMs = 30;
    const w2 = mkWorld();
    const r2 = await E.create('youtube', VID, w2.host, {}).then(() => null, (e) => e);
    E.cfg.readyMs = keep;
    ok(r2 && r2.reason === 'timeout' && /YouTube/.test(r2.text), 'no answer: a time-out with a text');
    const r3 = await E.create('youtube', 'bad', w2.host, {}).then(() => null, (e) => e);
    ok(r3 && r3.reason === 'gone', 'a bad id never makes a frame');
  }
  // ---- 8.0.2 (4ב6): YouTube Data API v3 metadata, controls stay off
  {
    const calls = [];
    const item = (o) => ({items: [Object.assign({id: VID, snippet: {title: 'T', description: 'line one\nmore', channelTitle: 'C', thumbnails: {high: {url: 'https://i/h.jpg'}, bad: {url: 'http://x'}}},
      contentDetails: {duration: 'PT1H2M3S'}, status: {embeddable: true, privacyStatus: 'public'}}, o || {})]});
    let answer = item();
    const fetch = async (u, i) => { calls.push([u, i]); return {ok: true, json: async () => answer}; };
    eq([E._isoDur('PT1H2M3S'), E._isoDur('PT45S'), E._isoDur('P1DT1M'), E._isoDur('x')], [3723, 45, 86460, 0], 'ISO 8601 durations');
    eq(await E.ytMeta(VID, {fetch, ytKey: ''}), null, 'no key: no request, no verdict');
    eq(calls.length, 0, 'no key: nothing asked');
    const m = await E.ytMeta(VID, {fetch, ytKey: 'K-SECRET'});
    eq([m.title, m.description, m.duration, m.thumbs, m.ok, m.privacy], ['T', 'line one\nmore', 3723, {high: 'https://i/h.jpg'}, true, 'public'], 'metadata parsed');
    const [u0, i0] = calls[0];
    ok(/^https:\/\/www\.googleapis\.com\/youtube\/v3\/videos\?/.test(u0) && /part=snippet,contentDetails,status/.test(u0) && !/K-SECRET/.test(u0) && i0.headers['X-Goog-Api-Key'] === 'K-SECRET', 'videos.list with the key in the header, never in the address');
    await E.ytMeta(VID, {fetch, ytKey: 'K-SECRET'}); eq(calls.length, 1, 'kept in memory');
    E._metaMemo.clear();
    answer = item({status: {embeddable: false, privacyStatus: 'public'}});
    eq((await E.ytMeta(VID, {fetch, ytKey: 'k'})).ok, false, 'not embeddable: not ok');
    E._metaMemo.clear(); answer = {items: []};
    const g = await E.ytMeta(VID, {fetch, ytKey: 'k'}); ok(g && !g.ok && g.privacy === 'private', 'no item: private / gone');
    E._metaMemo.clear();
    eq(await E.ytMeta(VID, {fetch: async () => ({ok: false, status: 403, json: async () => ({})}), ytKey: 'k'}), null, 'a refused key: no verdict');
    // the engine: a non-embeddable video is refused before it plays; a good one emits 'meta'
    const keepF = globalThis.fetch;
    globalThis.fetch = fetch;
    globalThis.TN = {settings: {get: (k, d) => (k === 'yt_key' ? 'k' : d)}};
    E._metaMemo.clear(); answer = item({status: {embeddable: false, privacyStatus: 'public'}});
    const w = mkWorld();
    const r = await E.create('youtube', VID, w.host, {}).then(() => null, (e) => e);
    ok(r && r.reason === 'no_embed' && w.host.children.length === 0, 'Data API: not embeddable -> refused, no frame left');
    E._metaMemo.clear(); answer = item({status: {embeddable: true, privacyStatus: 'private'}});
    const wp = mkWorld();
    const rp = await E.create('youtube', VID, wp.host, {}).then(() => null, (e) => e);
    ok(rp && rp.reason === 'gone', 'Data API: private -> refused');
    E._metaMemo.clear(); answer = item();
    const w2 = mkWorld();
    const p2 = E.create('youtube', VID, w2.host, {});
    ok(new URL(w2.frame().src).searchParams.get('controls') === '0', 'controls=0: only our toolbar');
    const got = [];
    await wait(5);
    w2.say(YT, JSON.stringify({event: 'onReady'}));
    const eng = await p2;
    eng.on('meta', (x) => got.push(x));
    ok(eng.meta() && eng.meta().title === 'T', 'eng.meta() holds the record');
    eng.destroy();
    globalThis.fetch = keepF; delete globalThis.TN; E._metaMemo.clear();
  }
  // ---- a playlist
  {
    const w = mkWorld();
    const p = E.create('youtube', 'list:' + LIST, w.host, {});
    const u = new URL(w.frame().src);
    eq([u.pathname, u.searchParams.get('list'), u.searchParams.get('listType')], ['/embed/videoseries', LIST, 'playlist'], 'a playlist plays through the embed (no key)');
    w.say(YT, JSON.stringify({event: 'onReady'}));
    const eng = await p;
    const ev = [];
    eng.on('ended', () => ev.push('ended'));
    eng.on('video', (d) => ev.push('video:' + d.id));
    w.say(YT, JSON.stringify({event: 'infoDelivery', info: {playlist: ['aaaaaaaaaaa', 'bbbbbbbbbbb'], playlistIndex: 0, videoData: {video_id: 'aaaaaaaaaaa', title: 'A'}, playerState: 1, duration: 100, currentTime: 99}}));
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 0}));
    ok(!ev.includes('ended'), 'the end of one video inside a list is not the end');
    w.say(YT, JSON.stringify({event: 'infoDelivery', info: {playlistIndex: 1, videoData: {video_id: 'bbbbbbbbbbb', title: 'B'}, playerState: 1}}));
    ok(ev.includes('video:bbbbbbbbbbb') && eng.time() < 1 && eng.video() === 'bbbbbbbbbbb', 'the next video starts the clock again');
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 0}));
    ok(ev.includes('ended'), 'the end of the last video is the end');
    eng.next();
    ok(w.sent().some((m) => m.func === 'nextVideo'), 'next()');
    eng.destroy();
  }
  // ---- iPhone: muted start, sound needs a tap on the video
  {
    setNav('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari');
    const w = mkWorld();
    const p = E.create('youtube', VID, w.host, {});
    ok(new URL(w.frame().src).searchParams.get('mute') === '1', 'iPhone: the video starts muted (autoplay with sound is refused there)');
    w.say(YT, JSON.stringify({event: 'initialDelivery', info: {muted: true, playerState: 1}}));
    const eng = await p;
    let need = null;
    eng.on('needgesture', (d) => { need = d; });
    ok(eng.muted(), 'muted() says so (the player shows "tap for sound")');
    eng.mute(false);
    ok(w.sent().some((m) => m.func === 'unMute'), 'unMute is asked for');
    await wait(1000);
    const shield = w.host.children[0].children[1];
    ok(need && need.text && eng.isDirect && shield.style.pointerEvents === 'none', 'still muted: the shield steps aside so the tap reaches the video');
    w.say(YT, JSON.stringify({event: 'infoDelivery', info: {muted: false, playerState: 2}}));
    w.say(YT, JSON.stringify({event: 'infoDelivery', info: {playerState: 1}}));
    ok(!eng.isDirect && shield.style.pointerEvents === 'auto' && !eng.muted(), 'sound is on: our controls take the taps again');
    eng.destroy();
    setNav('Mozilla/5.0 (Windows NT 10.0) Chrome/130');
  }
  // ---- autoplay refused -> 'blocked'
  {
    const keep = E.cfg.blockedMs;
    E.cfg.blockedMs = 30;
    const w = mkWorld();
    const p = E.create('youtube', VID, w.host, {});
    w.say(YT, JSON.stringify({event: 'onReady'}));
    const eng = await p;
    let blocked = null;
    eng.on('blocked', (d) => { blocked = d; });
    await wait(80);
    E.cfg.blockedMs = keep;
    ok(blocked && blocked.text && eng.isDirect, 'ready but nothing starts: the shield steps aside so a tap on the video starts it');
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 1}));
    ok(!eng.isDirect, 'the picture runs: our controls take the taps again');
    eng.destroy();
  }
  // ---- 6.7.5: buffering is not a start. YouTube -1, 3, -1 (autoplay refused after a short buffering) is still 'blocked'
  {
    const keep = E.cfg.blockedMs;
    E.cfg.blockedMs = 30;
    const w = mkWorld();
    const p = E.create('youtube', VID, w.host, {});
    w.say(YT, JSON.stringify({event: 'onReady'}));
    const eng = await p;
    let blocked = null;
    eng.on('blocked', (d) => { blocked = d; });
    w.say(YT, JSON.stringify({event: 'onStateChange', info: -1}));
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 3}));
    ok(eng.paused() === true, 'buffering before the first picture is not "playing"');
    w.say(YT, JSON.stringify({event: 'onStateChange', info: -1}));
    await wait(80);
    ok(blocked && eng.isDirect && eng.paused(), 'unstarted after a buffering: refused autoplay is still found (the shield steps aside)');
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 1}));
    ok(!eng.isDirect && !eng.paused(), 'the tap inside the frame started it');
    // a video that was running keeps "playing" through a buffering; a seek while paused does not claim it
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 3}));
    ok(!eng.paused(), 'buffering while it runs: still playing');
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 2}));
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 3}));
    ok(eng.paused(), 'buffering after a seek while paused: still paused');
    eng.destroy();
    E.cfg.blockedMs = keep;
  }
  // ---- a video that is still buffering at the check is not called refused at once
  {
    const keep = E.cfg.blockedMs;
    E.cfg.blockedMs = 30;
    const w = mkWorld();
    const p = E.create('youtube', VID, w.host, {});
    w.say(YT, JSON.stringify({event: 'onReady'}));
    const eng = await p;
    let blocked = null;
    eng.on('blocked', (d) => { blocked = d; });
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 3}));
    await wait(60);
    ok(!blocked && !eng.isDirect, 'slow start (buffering): no "tap to start" yet');
    w.say(YT, JSON.stringify({event: 'onStateChange', info: 1}));
    await wait(600);
    ok(!blocked, 'it started: never called refused');
    eng.destroy();
    E.cfg.blockedMs = keep;
  }
  // ---- 6.7.6 Dailymotion: the owner's Player ID (setting 'dm_player_id')
  const GEO = 'https://geo.dailymotion.com';
  const load = (w) => (w.frame().listeners.load || []).slice().forEach((f) => f({}));
  {
    eq(['x8lr5', '  x8k2m9p\n', '<iframe src="https://geo.dailymotion.com/player/x8lr5.html?video=x8abc12"></iframe>', 'https://geo.dailymotion.com/libs/player/xAb12.js', '"x8lr5"',
      '', 'ab', 'x8-lr5', 'https://www.dailymotion.com/video/x8abc12', 'x'.repeat(17), null].map(E.dmPlayerId),
      ['x8lr5', 'x8k2m9p', 'x8lr5', 'xAb12', 'x8lr5', '', '', '', '', '', ''], 'dmPlayerId(): a plain id or a player\'s embed code, nothing else');
    ok(E.dmReady() === false && E.dmSrc('x8abc12') === '', 'no Player ID: not ready, no address');
    // no Player ID -> nothing is created, a clear reason
    const w = mkWorld();
    const r = await E.create('dailymotion', 'x8abc12', w.host, {}).then(() => null, (e) => e);
    ok(r && r.reason === 'need_pid' && r.text === E.text('emb_need_pid') && /Player ID/.test(r.text), 'no Player ID: create() says "needs a Dailymotion Player ID"');
    eq(w.host.children.length, 0, 'no Player ID: no frame at all');
    for (const l of ['he', 'en', 'ru']) ok(/Player ID/.test(E.TEXTS[l].emb_need_pid) && /Player ID/.test(E.TEXTS[l].emb_dm_noanswer) && /Player ID/.test(E.TEXTS[l].emb_basic), l + ': the Dailymotion texts name the Player ID');
    // an ordinary account cannot create a player: no text may ask for it, and no sample id (somebody's real player) is shown
    {
      const rd = (f) => require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', f), 'utf8');
      const hints = rd('web/services.js').match(/sv_dm_hint: '(?:[^'\\]|\\.)*'/g) || [];
      eq(hints.length, 3, 'the Dailymotion hint in three languages');
      ok(hints.every((h) => /Dailymotion Edge/.test(h) && !/Studio/.test(h)) && !/x8lr5/.test(rd('web/services.js') + rd('web/hub.js') + rd('web/embedplay.js')), 'the hint says who can get a Player ID; no sample id');
      for (const l of ['he', 'en', 'ru']) {
        const h = rd('web/data/help/' + l + '.json');
        ok(/Dailymotion Edge/.test(h), l + ': the help says it too');
        eq(JSON.parse(h), JSON.parse(rd('src/plugin.video.nova/resources/help/web/' + l + '.json')), l + ': the add-on copy of the help is the same');
      }
    }
    // the setting: this browser's, else the account's synced one; a broken value is no id
    const cfgS = {};
    let synced = {};
    globalThis.TN = {settings: {get: (k, d) => (k in cfgS ? cfgS[k] : d), synced: () => synced}};
    ok(E.dmReady() === false, 'setting empty: not ready');
    synced = {dm_player_id: 'xsync1'};
    ok(E.dmReady() && /\/player\/xsync1\.html\?/.test(E.dmSrc('x8abc12')), 'the account\'s synced Player ID is used');
    cfgS.dm_player_id = ' x8lr5 ';
    ok(/\/player\/x8lr5\.html\?/.test(E.dmSrc('x8abc12')), 'this browser\'s own Player ID goes first (trimmed)');
    cfgS.dm_player_id = '../../evil?x=';
    synced = {};
    ok(E.dmReady() === false && E.dmSrc('x8abc12') === '', 'a value that is not an id never reaches an address');
    delete globalThis.TN;
    ok(E.dmSrc('../x', {pid: 'x8lr5'}) === '', 'a bad video id: no address');
  }
  E.cfg.dmPlayerId = 'x8lr5';
  // ---- Dailymotion: the official iframe embed of the owner's player; its own buttons once the frame has loaded
  {
    const keep = E.cfg.dmApiMs;
    E.cfg.dmApiMs = 50;
    const w = mkWorld();
    let done = false;
    const p = E.create('dailymotion', 'x8abc12', w.host, {start: 12, muted: true});
    p.then(() => { done = true; }, () => { done = true; });
    const fr = w.frame(), u = new URL(fr.src), q = u.searchParams;
    eq([u.origin, u.pathname, q.get('video'), q.get('mute'), q.get('startTime'), Array.from(q.keys()).sort().join()], [GEO, '/player/x8lr5.html', 'x8abc12', 'true', '12', 'mute,startTime,video'],
      'the official embed: geo.dailymotion.com/player/<Player ID>.html?video=<id>');
    ok(fr.attrs.sandbox && !/allow-popups|allow-top-navigation/.test(fr.attrs.sandbox), 'Dailymotion frame: no pop-ups either');
    ok(fr.attrs.referrerpolicy === 'strict-origin-when-cross-origin', 'Dailymotion frame: a referrer is sent (its embed rules ask for one)');
    await wait(200);
    ok(!done, 'before the frame has loaded nothing is decided');
    load(w);
    const eng = await p;
    E.cfg.dmApiMs = keep;
    ok(eng.basic === true && eng.isDirect && w.frame().src === fr.src, 'loaded, no script control: Dailymotion\'s own buttons, the taps go to the frame, the frame is not loaded again');
    eng.play(); eng.seek(5);
    eq(w.sent(), [], 'basic: no command is sent');
    ok(eng.basicText === E.text('emb_basic'), 'basic: the words for it are on the engine (its event came before anyone could listen)');
    // subtitles from the public Data API
    let asked = '';
    globalThis.fetch = async (url) => { asked = String(url); return {ok: true, json: async () => ({list: [{language: 'en', language_label: 'English', url: 'https://static.example/s.srt'}, {language: 'he', url: 'http://bad/x.srt'}]})}; };
    eq(await eng.captions(), [{lang: 'en', label: 'English', url: 'https://static.example/s.srt'}], 'captions(): the owner\'s subtitle files, https only');
    ok(/^https:\/\/api\.dailymotion\.com\/video\/x8abc12\/subtitles\?/.test(asked), 'asked from the public API');
    globalThis.fetch = async () => { throw new Error('offline'); };
    eq(await eng.captions(), [], 'captions(): [] when the list cannot be read');
    eng.destroy();
    ok(w.host.children.length === 0, 'destroy() takes the frame away');
  }
  // ---- Dailymotion: the frame never answers (no load) -> an error with its own words, the frame is removed
  {
    const keep = E.cfg.readyMs;
    E.cfg.readyMs = 80;
    const w = mkWorld();
    const r = await E.create('dailymotion', 'x8abc12', w.host, {}).then(() => null, (e) => e);
    E.cfg.readyMs = keep;
    ok(r && r.reason === 'timeout' && r.text === E.text('emb_dm_noanswer') && /Player ID/.test(r.text), 'no answer from the frame: an error that names the connection and the Player ID');
    eq(w.host.children.length, 0, 'no answer: the frame is removed');
  }
  // ---- Dailymotion: a player that announces itself with the SDK messages is driven by our buttons
  {
    const w = mkWorld();
    const p = E.create('dailymotion', 'x8abc12', w.host, {muted: true, pid: 'xOther9'});
    const fr = w.frame();
    ok(/\/player\/xOther9\.html\?/.test(fr.src), 'opts.pid goes before the setting');
    const send = (o, origin) => w.say(origin || GEO, JSON.stringify(o));
    eq(w.sent(), [], 'nothing is sent before the player says it is ready');
    send({event: 'playing'});                                   // not announced yet: ignored
    w.say('https://evil.example', JSON.stringify({event: 'apiready'}));
    load(w);
    send({event: 'apiready'});
    const eng = await p;
    ok(eng.basic === false && !eng.isDirect && eng.paused(), 'announced: our own buttons; what came before the announcement or from another origin was ignored');
    const ev = [];
    ['playing', 'pause', 'ended', 'buffering'].forEach((k) => eng.on(k, () => ev.push(k)));
    eng.on('error', (d) => ev.push('error:' + d.reason));
    send({event: 'durationchange', duration: '300.5'});
    w.say(GEO, 'event=timeupdate&time=42.5');
    send({event: 'playing'});
    ok(eng.duration() === 300.5 && eng.time() >= 42.5 && eng.time() < 43.5 && !eng.paused(), 'duration and time (JSON and query-string events)');
    eng.pause(); eng.seek(60); eng.setVolume(0.5); eng.mute(false); eng.play();
    eq(w.sent(), [{command: 'pause', parameters: []}, {command: 'seek', parameters: [60]}, {command: 'volume', parameters: [0.5]}, {command: 'muted', parameters: [false]}, {command: 'play', parameters: []}], 'SDK commands');
    ok(fr.contentWindow.posted.every((x) => x[1] === GEO), 'commands go to the origin that answered');
    send({event: 'qualitiesavailable', qualities: ['1080', '720', '380']});
    ok(eng.qualities().join() === '1080,720,380' && eng.setQuality('720') === true && eng.setQuality('4320') === false, 'the quality list and choice');
    ok(eng.setRate(2) === false && eng.rates().join() === '1', 'no speed command in this protocol');
    send({event: 'waiting'});
    send({event: 'playing'});
    send({event: 'pause'});
    send({event: 'video_end'});
    send({event: 'end'});
    send({event: 'error', code: 'DM007', title: 'x'});
    eq(ev, ['playing', 'buffering', 'playing', 'pause', 'ended', 'error:geo'], 'events in order, the end once');
    await wait(E.cfg.dmApiMs > 300 ? 0 : E.cfg.dmApiMs + 200);
    ok(eng.basic === false, 'an announced player never falls back to "basic"');
    eng.destroy();
  }
  // ---- O4: the official parameters that cut promotion are on the YouTube frame; nothing of ours shows an ad
  {
    const w = mkWorld();
    const p = E.create('youtube', VID, w.host, {});
    const q = new URL(w.frame().src).searchParams;
    eq([q.get('rel'), q.get('iv_load_policy'), q.get('modestbranding'), q.get('controls')], ['0', '3', '1', '0'], 'YouTube: rel=0 (no other channels\' videos at the end), no annotations, no big logo');
    w.say(YT, JSON.stringify({event: 'onReady'}));
    (await p).destroy();
    const code = fs.readFileSync(path.join(WEB, 'embedplay.js'), 'utf8');
    ok(!/doubleclick|googlesyndication|adsbygoogle|googletag|imasdk|adservice/i.test(code), 'embedplay.js: no ad code of our own');
  }
  // ---- open(): the player gets {embed}; nothing else is called
  {
    const calls = [];
    globalThis.TN = {provider: async (nm) => (nm === 'player' ? {open: (o) => { calls.push(o); return {close() {}}; }} : null)};
    const alt = () => {};
    await E.open({kind: 'youtube', id: VID, start: 7, title: 'T', resumeKey: 'yt:' + VID, history: {key: 'yt:' + VID}, meta: {youtube_id: VID}, alt});
    eq([calls.length, calls[0].embed, calls[0].title, calls[0].resumeKey, calls[0].meta, calls[0].alt === alt, calls[0].autoAlt, 'url' in calls[0]],
      [1, {kind: 'youtube', id: VID, start: 7}, 'T', 'yt:' + VID, {youtube_id: VID}, true, true, false], 'open() -> player.open({embed, title, resumeKey, history, meta, alt}), no address');
    const w = mkWorld();
    const p = E.create('youtube', VID, w.host, {start: 0, muted: false});
    ok(new URL(w.frame().src).searchParams.get('start') === '7', 'the start time of the link reaches the frame when the player has no resume point');
    w.say(YT, JSON.stringify({event: 'onReady'}));
    (await p).destroy();
    delete globalThis.TN;
  }
  // ---- 10.0.9 YouTube Premium ('yt_premium'): web = www.youtube.com frame, apps = the YouTube app, off = as before
  {
    const setting = {v: ''};
    globalThis.TN = {settings: {get: (k, d) => (k === 'yt_premium' ? setting.v : d)}};
    const w0 = mkWorld();
    let p0 = E.create('youtube', VID, w0.host, {doc: w0.doc, win: w0.win});
    ok(String(w0.frame().src).indexOf(YT + '/embed/') === 0, 'premium off: the nocookie host');
    p0.catch(() => {}); try { (await Promise.race([p0, wait(5)])); } catch (e) { /* not ready */ }
    setting.v = '1';
    ok(E.ytPremium() && E.ytOrigin() === 'https://www.youtube.com', 'premium on: www.youtube.com');
    const w1 = mkWorld();
    const p1 = E.create('youtube', VID, w1.host, {doc: w1.doc, win: w1.win});
    p1.catch(() => {});
    ok(String(w1.frame().src).indexOf('https://www.youtube.com/embed/') === 0, 'premium on, web site: the frame carries the browser sign-in (www.youtube.com)');
    w1.say('https://www.youtube.com', JSON.stringify({event: 'onReady'}));
    globalThis.TeleNovaNative = {};
    const before = globalThis.location.href;
    let err = null;
    try { await E.create('youtube', VID, mkWorld().host, {start: 42}); } catch (e) { err = e; }
    ok(err && err.reason === 'premium_app' && /emb|YouTube/.test(err.text), 'premium on, in an app: no frame, the reason premium_app with its text');
    eq(globalThis.location.href, 'https://www.youtube.com/watch?v=' + VID + '&t=42s', 'premium on, in an app: the YouTube app address (with the start time)');
    globalThis.location.href = before;
    setting.v = '';
    err = null;
    const w2 = mkWorld();
    const p2 = E.create('youtube', VID, w2.host, {doc: w2.doc, win: w2.win});
    p2.catch(() => {});
    ok(w2.frame() && String(w2.frame().src).indexOf(YT + '/embed/') === 0 && globalThis.location.href === before, 'premium off, in an app: our player as before');
    delete globalThis.TeleNovaNative;
    delete globalThis.TN;
  }
  // ---- R3 + the hard limits, in the text of W5's files
  const strip = (s) => s.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '/' ? ' ' : m)).replace(/(^|[^:\\])\/\/.*$/gm, '$1');
  for (const f of ['embedplay.js', 'yt.js', 'watch.js', 'hub.js', 'library.js', 'topics.js']) {
    // 10.0.9: the one exception to R3 is the owner's own opt-in 'yt_premium' in the apps (the YouTube app, signed in =
    // no ads); that block is checked by the premium tests above and cut out here
    const code = strip(fs.readFileSync(path.join(WEB, f), 'utf8')).replace(/if \(kind === 'youtube' && ytPremium\(\) && inShell\(\)[\s\S]*?\n    \}\n/, '');
    ok(!/window\.open\s*\(|target\s*[=:]\s*['"]_blank|_blank|location\.(href|assign|replace)\s*[=(]/.test(code), f + ': nothing opens a window, a tab or another address');
    ok(!/requestMediaKeySystemAccess|MediaKeys|emeEnabled\s*:\s*true|widevine|playready|fairplay/i.test(code), f + ': no DRM / EME code');
    ok(!/\?\.[A-Za-z_$([]|\?\?/.test(code.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g, "''").replace(/\/(?:\\.|[^\/\\\n])+\/[gimsuy]*/g, '0')), f + ': ES2019 only (no ?. and no ??)');
  }
  const emb = strip(fs.readFileSync(path.join(WEB, 'embedplay.js'), 'utf8'));
  ok(!/googlevideo|timedtext|get_video_info|player\/metadata|youtubei/.test(emb), 'embedplay.js reads no stream or caption address of the services');
  ok(!/createElement\(\s*'script'|loadScript|iframe_api/.test(emb), 'embedplay.js loads no outside script (the page policy allows none)');
  const hub = strip(fs.readFileSync(path.join(WEB, 'hub.js'), 'utf8'));
  ok(!/player\/metadata\/video/.test(hub) && /TNEmbed\.open\(/.test(hub), 'hub.js: Dailymotion plays through the embed, its stream description is not read any more');
  const yt = strip(fs.readFileSync(path.join(WEB, 'yt.js'), 'utf8'));
  ok(/TNEmbed/.test(yt) && !/TN\.modal\(`<div class="player"><iframe/.test(yt), 'yt.js: a video plays through TNEmbed, not in a bare frame');
  ok(/videoEmbeddable: 'true'/.test(yt) && /embeddable === false/.test(yt), 'yt.js: results that cannot be embedded are not listed (R1)');
  // watch.js: plain web = information, a shell = its in-app overlay
  const W = require(path.join(WEB, 'watch.js'));
  const svc = {key: 'nf', name: 'NF', web: 'https://nf.example/'};
  eq([W.openApp(svc, 'Dune', {os: 'other'}, null, {}), W.openApp({web: 'javascript:alert(1)'}, 'x', {os: 'other'}, null, {})], ['info', false], 'plain web: a paid service is information, nothing opens');
  const got = [];
  eq(W.openApp(svc, 'Dune', {os: 'ios'}, null, {TeleNovaNative: {official: (o) => got.push(o)}}), 'official', 'app shell: the in-app official player');
  eq(got, [{url: 'https://nf.example/', title: 'Dune', service: 'nf'}], 'what the shell is asked to show');
  const posted = [];
  eq(W.openApp(svc, 'Dune', {os: 'android', intents: true}, null, {TNShell: {android: true}, TNAndroid: {postMessage: (m) => posted.push(JSON.parse(m))}}), 'official', 'Android shell: the same overlay, never an intent to another app');
  eq(posted, [{op: 'official', url: 'https://nf.example/', title: 'Dune', service: 'nf'}], 'the Android message');

  for (const b of bad) console.log('FAIL', b);
  console.log(bad.length ? `embed: ${bad.length} problems of ${n}` : `embed: ${n} checks ok`);
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
