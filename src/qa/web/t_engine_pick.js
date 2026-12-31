'use strict';
// node src/qa/web/t_engine_pick.js - 6.7.5: which engine plays a source, and the host side of the embedded players.
//   1. player.js pickEngine: verdict x TV x the app's player x live x CORS x embed. A file the browser plays never
//      gets the built-in engine first; a host whose bytes cannot be read never gets it at all.
//   2. bytesOk (can the page read the bytes), isMp4Family (starts native at once), startAt (resume seek at the start)
//   3. embedded players: embedPage, cuesToVtt; subs.js cuesAt / cueHtml / overlay driven by a clock function, S.live
//      with a clock, aisubs.js refusing an embedded player in words
//   4. the wiring, read from the source: no way out of the app, the order of the failover, timing marks
// No network, no browser. Ends with "t_engine_pick OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const P = require(path.join(WEB, 'player.js'));
const S = require(path.join(WEB, 'subs.js'));
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// ------------------------------------------------------------ 1. pickEngine
const YES = {play: 'yes', why: ''}, MAYBE = {play: 'maybe', why: ''}, NO = {play: 'no', why: 'video', web: true}, NOWEB = {play: 'no', why: 'container', web: false};
const sn = (container, video, audio) => ({v: 2, container, video: video || 'h264', audio: audio || ['aac'], subs: false, he: false});
const U = 'https://h.example/a.bin';
const pick = (x) => P.pickEngine(Object.assign({url: U, mime: '', compat: true}, x));
eq(pick({sn: sn('mp4'), vd: YES, cors: true}), ['video', 'compat'], 'a file the browser plays: the <video>; the engine only as what comes after a failure');
eq(pick({sn: sn('mkv'), vd: MAYBE, cors: true}), ['video', 'compat'], 'maybe: the <video> first');
eq(pick({}), ['video', 'compat'], 'nothing known: the <video> first (the engine checks the host itself when its turn comes)');
eq(pick({sn: sn('mkv', 'hevc'), vd: NO, cors: true}), ['compat'], 'a known "no" with readable bytes: the engine, v.src is never set');
eq(pick({sn: sn('mkv', 'hevc'), vd: NO, cors: undefined}), ['compat'], 'a known "no", CORS not known: the engine asks the host');
eq(pick({sn: sn('mkv', 'hevc'), vd: NO, cors: false}), ['none'], 'a known "no" on a host without CORS: nothing here plays it');
eq(pick({sn: sn('mp4'), vd: YES, cors: false}), ['video'], 'no CORS: the <video> only');
eq(pick({sn: sn('mkv', 'hevc'), vd: NO, cors: true, compat: false}), ['none'], 'a browser without the engine (no WebAssembly)');
eq(pick({sn: sn('asf'), vd: NOWEB, cors: true}), ['none'], 'WMV / RealMedia: no engine in the web build');
eq(pick({sn: sn('avi'), vd: {play: 'no', why: 'container'}, cors: true}), ['compat'], 'a verdict without "web" reads as web: true');
// smart TVs: their own player first, always
eq(pick({sn: sn('mkv', 'hevc'), vd: NO, cors: true, tv: true}), ['video', 'compat'], 'TV: native first even for a "no"');
eq(pick({sn: sn('asf'), vd: NOWEB, cors: true, tv: true}), ['video'], 'TV: a type without an engine still gets the TV\'s player');
// HLS and DASH
eq([pick({url: 'https://h/x.m3u8', vd: NO, cors: false}), pick({url: 'https://h/x', mime: 'application/vnd.apple.mpegurl', ios: true})], [['hls'], ['hls']], 'HLS by address or type (native on iOS inside start())');
eq([pick({url: 'https://h/x.mpd', cors: true}), pick({url: 'https://h/x.mpd', cors: false}), pick({url: 'https://h/x.mpd', compat: false})], [['compat'], ['video'], ['video']], 'clear DASH: the engine\'s own loader where it can read');
// live
eq(pick({live: true, sn: sn('ts'), vd: {play: 'no', why: 'container', web: true}, cors: true}), ['compat'], 'a live MPEG-TS stream with readable bytes: the engine');
// the app's own player (P1, inert without the bridge)
const CAPS = {v: 1, engine: 'media3', containers: ['mkv', 'mp4', 'ts', 'avi']};
eq(pick({sn: sn('mkv'), vd: MAYBE, cors: true, native: CAPS}), ['nshell', 'video', 'compat'], 'the app\'s player takes MKV before the browser is asked');
eq(pick({sn: sn('mp4'), vd: YES, cors: true, native: CAPS}), ['video', 'compat'], 'a plain MP4 stays in the <video> (AI subtitles, PiP, AirPlay)');
eq(pick({sn: sn('mp4', 'hevc'), vd: NO, cors: false, native: CAPS}), ['nshell'], 'a "no" goes to the app\'s player also without CORS');
eq(pick({sn: sn('flv'), vd: NO, cors: true, native: CAPS}), ['compat'], 'a container the app\'s player does not list');
eq(pick({sn: sn('mkv'), vd: MAYBE, cors: true, native: null}), ['video', 'compat'], 'no bridge: as on the web');
// an official embedded player
eq([pick({embed: {kind: 'youtube', id: 'x'}}), pick({embed: {kind: 'dailymotion', id: 'y'}, vd: NO, cors: false, tv: true})], [['embed'], ['embed']], 'YouTube / Dailymotion: the embedded player, whatever else is known');
// the whole matrix: the two rules that must never break
let cells = 0;
for (const vd of [null, YES, MAYBE, NO, NOWEB]) for (const ios of [false, true]) for (const tv of [false, true]) for (const native of [null, CAPS]) for (const live of [false, true])
  for (const cors of [true, false, undefined]) for (const compat of [true, false]) for (const ct of ['mp4', 'mkv', 'avi', 'ts', 'asf', '']) {
    const o = P.pickEngine({sn: ct ? sn(ct) : null, vd, url: U, mime: '', ios, tv, native, live, cors, compat});
    cells++;
    assert.ok(Array.isArray(o) && o.length >= 1 && o.every((e) => ['nshell', 'video', 'hls', 'compat', 'none'].includes(e)), 'only known engines');
    assert.ok(new Set(o).size === o.length && (o.length === 1 || !o.includes('none')), 'no engine twice; "none" stands alone');
    if (!vd || vd.play !== 'no') assert.ok(o.indexOf('video') >= 0 && (o.indexOf('compat') < 0 || o.indexOf('compat') > o.indexOf('video')), 'a natively playable file never gets compat first');
    if (cors === false) assert.ok(!o.includes('compat'), 'unreadable bytes (the link test said ok: null) never get compat');
    if (!compat) assert.ok(!o.includes('compat'), 'no engine where the browser cannot run it');
    if (vd && vd.web === false) assert.ok(!o.includes('compat'), 'web: false never gets compat');
    if (!native) assert.ok(!o.includes('nshell'), 'no bridge, no nshell');
  }
ok(cells === 5 * 2 * 2 * 2 * 2 * 3 * 2 * 6, 'the matrix: ' + cells + ' cells');

// ------------------------------------------------------------ 2. bytesOk, isMp4Family, startAt
const O = 'https://site.example';
eq([P.bytesOk('blob:https://site.example/1', null, O), P.bytesOk('https://site.example/web/tgstream/0123456789abcdef', null, O), P.bytesOk('https://site.example/web/_samples/a.mkv', null, O),
  P.bytesOk('_samples/a.mkv', null, O)], [true, true, true, true], 'blob:, the Telegram stream of this page, this site: readable');
eq([P.bytesOk(U, {ok: true}, O), P.bytesOk(U, {ok: null}, O), P.bytesOk(U, null, O), P.bytesOk(U, {ok: false, status: 404}, O), P.bytesOk('https://site.example.evil.test/a.mkv', null, O)],
  [true, false, undefined, undefined, undefined], 'another host: what the link test said; not known without one');
eq([P.isMp4Family('Film.2020.MP4', ''), P.isMp4Family('a.m4v'), P.isMp4Family('a.mov?x=1'), P.isMp4Family('', 'video/mp4'), P.isMp4Family('x', 'video/quicktime'), P.isMp4Family('a.mkv', 'video/x-matroska'),
  P.isMp4Family('a.mp4.mkv', ''), P.isMp4Family('', '')], [true, true, true, true, true, false, false, false], 'the MP4 family by name or type');
eq([P.startAt({t: 100, d: 200}), P.startAt({t: 100, d: 0}), P.startAt({t: 199, d: 200}), P.startAt(null), P.startAt({t: 0, d: 200})], [100, 100, 0, 0, 0], 'the position asked for at the start: a real resume point only');
eq([P.isDashUrl('https://h/a.mpd?x'), P.isDashUrl('https://h/a', 'application/dash+xml'), P.isDashUrl('https://h/a.mp4')], [true, true, false]);

// ------------------------------------------------------------ 3. embedded players
eq([P.embedPage({kind: 'youtube', id: 'dQw4w9WgXcQ'}), P.embedPage({kind: 'dailymotion', id: 'x8abc'}), P.embedPage({kind: 'vimeo', id: '1'}), P.embedPage({kind: 'youtube', id: ''}), P.embedPage({kind: 'youtube', id: 'a&b=c'})],
  ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.dailymotion.com/video/x8abc', '', '', 'https://www.youtube.com/watch?v=a%26b%3Dc'], 'the page address of an embedded video (copy link, the subtitle server)');
eq(P.cuesToVtt([{start: 1.5, end: 3, text: 'Hello\r\nthere'}, {start: 3661.25, end: 3662, text: 'a --> b'}, {start: 5, end: 4, text: 'bad'}, {start: 6, end: 7, text: '  '}, null]),
  'WEBVTT\n\n00:00:01.500 --> 00:00:03.000\nHello\nthere\n\n01:01:01.250 --> 01:01:02.000\na -> b\n\n', 'captions as WebVTT: bad and empty lines dropped, no arrow inside a text');
// subs.js: the lines due at a clock time, of the tracks that are showing
const tracks = [{mode: 'showing', cues: [{startTime: 1, endTime: 3, text: 'one'}, {startTime: 2, endTime: 4, text: '<i>two</i>\n<c.red>x</c> & <script>'}]}, {mode: 'hidden', cues: [{startTime: 0, endTime: 9, text: 'hidden'}]},
  {mode: 'showing', cues: null}, null];
eq([S.cuesAt(tracks, 0.5), S.cuesAt(tracks, 1), S.cuesAt(tracks, 2.5), S.cuesAt(tracks, 3), S.cuesAt(tracks, 4), S.cuesAt(null, 1)], [[], ['one'], ['one', '<i>two</i>\n<c.red>x</c> & <script>'], ['<i>two</i>\n<c.red>x</c> & <script>'], [], []],
  'cuesAt: start inclusive, end exclusive, only tracks that are showing');
eq(S.cueHtml('<i>two</i>\n<c.red>x</c> & <script>alert(1)</script>"'), '<i>two</i><br>x &amp; alert(1)&quot;', 'cueHtml: <i> <b> <u> stay, everything else is text');
{
  // the overlay: drawn by a clock function, not by a media element
  const timers = [];
  const realSI = global.setInterval, realCI = global.clearInterval;
  global.setInterval = (fn) => { timers.push(fn); return timers.length; };
  global.clearInterval = (id) => { timers[id - 1] = null; };
  try {
    const host = {innerHTML: 'x'};
    let now = 0;
    const video = {textTracks: tracks, currentTime: 999};
    const ov = S.overlay(video, {host, clock: () => now});
    eq(host.innerHTML, '', 'nothing due: empty');
    now = 1.2; timers[0]();
    ok(/^<span dir="auto" style="[^"]*font-size:[^"]*">one<\/span>$/.test(host.innerHTML), 'the line due at the clock\'s time, in the viewer\'s style: ' + host.innerHTML);
    now = 2.5; ov.draw();
    ok(/>one<br>&lt;?/.test(host.innerHTML) === false && />one<br><i>two<\/i><br>x &amp; <\/span>$/.test(host.innerHTML), 'two lines; the element\'s own currentTime (999) is never read');
    now = 50; ov.draw();
    eq(host.innerHTML, '', 'past the last line');
    host.innerHTML = 'kept'; now = 1.2; ov.stop();
    eq([host.innerHTML, timers[0]], ['', null], 'stop(): cleared, the timer ended');
    ov.draw();
    eq(host.innerHTML, '', 'a stopped overlay draws nothing');
    ok(typeof S.textToVtt === 'function', 'S.textToVtt exists (captions given as an address)');
  } finally { global.setInterval = realSI; global.clearInterval = realCI; }
}
const sj = fs.readFileSync(path.join(WEB, 'subs.js'), 'utf8'), aj = fs.readFileSync(path.join(WEB, 'aisubs.js'), 'utf8'), pj = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
ok(/typeof opts\.clock === 'function'/.test(sj) && /S\._liveCore\(\{cues, done: cached, now: clockNow,/.test(sj), 'subs.js S.live: the real-time translation follows opts.clock when one is given');
ok(/if \(o\.embed\) \{ say\('embed', tx\('embed'\)\); throw Object\.assign\(new Error\('embed'\), \{code: 'embed'\}\); \}/.test(aj) && ['he', 'en', 'ru'].every((l) => new RegExp('TX\\.' + l + "\\.embed = '").test(aj)),
  'aisubs.js: an embedded player is refused with a text in he / en / ru');

// ------------------------------------------------------------ 4. the wiring
// everything plays inside the app (R3)
ok(!/window\.open\(|\.target = '_blank'|target="_blank"|location\.(href|assign|replace)\s*[=(]/.test(pj.replace(/location\.reload\(\)/g, '')), 'player.js: no window.open, no target=_blank, no location change');
ok(!/href: (vl|kd|link|f\.url)\b/.test(pj) && !/navigator\.share\(/.test(pj) && /function elsewhereButtons\(\) \{\s*if \(linkKind\(s\.url\) !== 'http'\) return \[\];\s*return \[\{label: t\('pl_copy'\), act: copyLink, keep: true\}\];/.test(pj),
  'player.js: no hand-off to VLC / Kodi / Telegram / share; the address can be copied');
ok(/const dl = !!\(b\.href && b\.download\);\s*const e = el\(dl \? 'a' : 'button'/.test(pj), 'player.js: a card button is a button; only a file saved to the device is a link');
// the embed host
ok(/if \(!G\.TNEmbed\) await TN\.loadScript\('embedplay\.js'\);/.test(pj) && /E\.create\(em\.kind, em\.id, embedBox, \{start: at, muted: false, lang: TN\.lang\(\)\}\)/.test(pj), 'player.js: TNEmbed is loaded on demand and made with {start, muted, lang}');
ok(/S\.overlay\(v, \{host: cuesEl, clock: \(\) => h\.time\(\)\}\)/.test(pj) && /clock: emb \? \(\) => emb\.time\(\) : null/.test(pj), 'player.js: the subtitle overlay and the AI translation get the embed\'s clock');
ok(/if \(s\.embed\) \{ whySound = \{code: 'embed', text: t\('pl_ai_embed', embedName\(\)\)\}; return false; \}/.test(pj), 'player.js: AI from the sound of an embed: the reason in words');
ok(/if \(o\.embed\) openEmbed\(\);\s*else if \(o\.tg\) openTg\(\);\s*else if \(o\.url\) startLink\(o\.url, o\.mime \|\| '', at0\);/.test(pj), 'player.js: open() routes embed / Telegram / link; a link starts at the resume point');
// failover: switchLink is the only way to move on, and it lets go of the old link first
ok(/subsUnbind\(\);[^\n]*\n\s*dropCompat\(\); dropEmbed\(\);/.test(pj) && /if \(o\.embed\) openEmbed\(\); else if \(o\.tg\) openTg\(\); else startLink\(o\.url, o\.mime, s\.swAt\);/.test(pj),
  'player.js: switchLink unbinds the subtitles, drops both engines, then starts the next link by its kind');
ok(/if \(r\.state === 'bad'\) \{ preBad\(/.test(pj) && /switchLink\(why, at\)\.then\(/.test(pj) && /if \(s\.verdict && s\.verdict\.play === 'no'\) engineNow\(\);/.test(pj), 'player.js: o.pre "bad" -> switchLink; a verdict of "no" -> the engine');
ok(/if \(cors === false\) \{ s\.noCors = true; return false; \}/.test(pj) && /if \(bytesOk\(s\.url, probe \|\| s\.probe, ORIGIN\) === false\) noEngine = 'nocors';/.test(pj), 'player.js: a host without CORS never reaches compat.attach');
ok(/if \(s\.sniff && s\.alive && s\.alive\.ok && Date\.now\(\) - s\.alive\.at < 60000\) probe = /.test(pj) && /probe = await diagnose\(\);/.test(pj), 'player.js: diagnose() only without fresh facts');
// engine-mode full screen / PiP, the sound unlock, timing
ok(/\} else setFill\(true\);/.test(pj) && !/webkitEnterFullscreen/.test(pj) && /pipB\.hidden = !natPip\(\); castB\.hidden = !\(natCast\(\) && linkKind\(s\.url\) === 'http'\);/.test(pj) && /case 'pip': if \(\(canPip && !engineOn\(\)\) \|\| natPip\(\)\) pip\(\); break;/.test(pj),
  'player.js: engine mode: iPhone fills the page instead of the system player; PiP and cast are hidden unless the app offers its own');
ok(/big\.addEventListener\('click', \(e\) => \{ e\.stopPropagation\(\); unlock\(\); compatSound\(\);/.test(pj) && /const c = G\.TNCompat; if \(c && typeof c\.unlock === 'function'\) c\.unlock\(\);/.test(pj), 'player.js: the engine\'s sound is unlocked inside the tap');
for (const st of ['module', 'open', 'engine_pick', 'src_set', 'manifest', 'metadata', 'first_frame', 'playing', 'resume_seek', 'subs_start', 'switch', 'error']) {
  ok(new RegExp("perfMark\\('" + st + "'").test(pj), 'player.js marks the stage "' + st + '"');
}
ok(/const P = G\.TNPerf;\s*if \(!P \|\| !P\.mark\) return;/.test(pj) && /if \(perfId\) extra\.id = perfId;\s*P\.mark\(stage, extra\);/.test(pj) && !/TNPerf\.(mark|begin)\(/.test(pj.replace(/\/\/[^\n]*/g, '')), 'player.js: TNPerf is optional (read as G.TNPerf, guarded)');
ok(/testBandwidth: !\(lastBw > 0\)/.test(pj), 'player.js: HLS skips the bandwidth test segment when the line was measured');
// the styles the new parts need
const css = fs.readFileSync(path.join(WEB, 'player.css'), 'utf8');
for (const c of ['.pl-embed{', '.pl-root.pl-embedded .pl-video{visibility:hidden}', '.pl-root.pl-embed-tap .pl-tap{pointer-events:none}', '.pl-cues{', '.pl-root.pl-prewait .pl-video{opacity:0}', '.pl-root.pl-fill{', '.pl-dbg{']) {
  ok(css.includes(c), 'player.css has ' + c);
}
// 10.0.2: an untested link (no sniff) that is an MKV / AVI by name or type goes to the app's player first - only with the bridge
{
  const nat = {containers: ['mkv', 'avi', 'mp4']};
  eq(P.pickEngine({url: 'http://h/a.mkv?t=1', native: nat, compat: true}), ['nshell', 'video', 'compat'], 'mkv by name, app player first');
  eq(P.pickEngine({url: 'http://h/a', mime: 'video/x-matroska', native: nat}), ['nshell', 'video'], 'mkv by type');
  eq(P.pickEngine({url: 'http://h/a.avi', native: nat, compat: true}), ['nshell', 'video', 'compat'], 'avi by name');
  eq(P.pickEngine({url: 'http://h/a.mkv', compat: true}), ['video', 'compat'], 'no bridge: unchanged');
  eq(P.pickEngine({url: 'http://h/a.mp4', native: nat, compat: true}), ['video', 'compat'], 'mp4: the browser first');
  ok(css.includes('html.nplay body>main'), 'player.css hides the page under the native picture');
  ok(css.includes('html.nplay ::backdrop'), 'player.css: no black backdrop over the native picture in full screen');
}
// 11.6.0: a TV box in the Android app (or the viewer's choice "App player"): the app's Media3 player first for every stream
{
  const nat = {containers: ['mp4', 'mkv', 'avi', 'hls', 'dash']};
  eq(P.enginePrefOf('auto', {type: 'tv'}, true), 'app', 'auto on a TV device in the app: the app player');
  eq([P.enginePrefOf('auto', {type: 'phone'}, true, true), P.enginePrefOf('auto', {type: 'phone'}, false, true)], ['app', 'web'], 'V12: auto on an Android phone in the app: the app engine too');
  eq(P.enginePrefOf('auto', {type: 'phone'}, true), 'web', 'auto on an iPhone / a Mac: the browser engine first');
  eq(P.enginePrefOf('app', null, false), 'web', 'no bridge: always the browser');
  eq([P.enginePrefOf('web', {type: 'tv'}, true), P.enginePrefOf('app', {type: 'phone'}, true)], ['web', 'app'], 'an explicit setting wins');
  eq(P.pickEngine({url: 'https://h/x.m3u8', native: nat, pref: 'app'}), ['nshell', 'hls'], 'HLS: the app player, hls.js after it');
  eq(P.pickEngine({url: 'https://h/x.m3u8', native: {containers: ['mp4']}, pref: 'app'}), ['hls'], 'HLS without the app\'s HLS: hls.js');
  eq(P.pickEngine({url: 'https://h/x.mpd', native: nat, pref: 'app', compat: true, cors: true}), ['nshell', 'compat'], 'DASH: the app player first');
  eq(P.pickEngine({url: 'https://h/a.mp4', native: nat, pref: 'app', compat: true}), ['nshell', 'video', 'compat'], 'mp4: the app player, then the <video>');
  eq(P.pickEngine({url: 'https://h/a', native: nat, pref: 'app'}), ['nshell', 'video'], 'unknown type: the app player says at once');
  eq(P.pickEngine({url: 'https://h/a.mp4', native: nat, pref: 'web', compat: true}), ['video', 'compat'], 'pref web: unchanged');
  eq(P.pickEngine({url: 'https://h/x.m3u8', native: nat}), ['hls'], 'no pref: HLS unchanged');
  const src = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
  ok(/swapAudioCodec\(\)/.test(src), 'hls.js: a second media error swaps the audio codec before giving up');
  ok(/Promise\.all\(\[TN\.provider\('compat'\)/.test(src), 'the engine and the app bridge are awaited together');
  ok(/video_after_app/.test(src), 'the app player failing falls back to the <video> once');
  const st = fs.readFileSync(path.join(WEB, 'style.css'), 'utf8');
  ok(/11\.6\.0: a compact player bar on a TV/.test(st) && /html\[data-shell="tv"\] body \.pl-root/.test(st), 'style.css: the compact TV bar');
}
console.log('t_engine_pick OK (' + n + ' checks)');
