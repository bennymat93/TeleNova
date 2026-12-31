'use strict';
// node src/qa/web/t_apple_compat.js - 23/12: the page on Apple engines - iPhone / iPad Safari and the iOS app (WKWebView,
// iOS 15.0 and up, ios-app/project.yml), Safari and the Mac app on macOS 12 (WebKit of Safari 15). Each part is a class of
// fault that was found once and must not come back. Ends with "t_apple_compat OK".
//   1. the native bridges: every op the page side posts (ios-app / mac-app Resources/bridge.js) has a case in the Swift
//      controller, and every webkit.messageHandlers.<name> the page reads is a handler the apps register
//   2. DecompressionStream (Safari / iOS 16.4, Chrome 80, 'deflate-raw' Chrome 103): no file uses it without the fflate
//      fallback; srt.unzip and m3ulib.unpack really work without it and with a DecompressionStream that has no deflate-raw
//   3. full screen: unprefixed requestFullscreen / fullscreenElement / exitFullscreen only beside their webkit forms
//      (Safari / iPadOS before 16.4 and the Mac app on macOS 12 have only those, an iPhone only webkitEnterFullscreen)
//   4. form.requestSubmit (Safari 16) only behind a feature check with a fallback
//   5. an iPad's Safari says "Macintosh": a user-agent test for iPad also looks at maxTouchPoints (KNOWN: labels only)
//   6. CSS: backdrop-filter and user-select keep their -webkit- twin (Safari has only the prefixed forms), no field
//      below 16 px (iOS zooms into it)
//   7. Safari's Date.parse has no "YYYY-MM-DD HH:MM" (a space): app.js day() of such a time is the viewer's day
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const webJs = fs.readdirSync(WEB).filter((f) => f.endsWith('.js')).sort();
const codeOf = (src) => src.split('\n').map((l) => (/^\s*(\/\/|\/?\*)/.test(l) ? '' : l.replace(/([;{}),])\s+\/\/ .*$/, '$1')));

(async () => {
  // ---- 1. bridges
  for (const [bridge, swift] of [['ios-app/Resources/bridge.js', 'ios-app/Sources/WebViewController.swift'], ['mac-app/Resources/bridge.js', 'mac-app/Sources/MacWebController.swift']]) {
    const b = read(bridge), s = read(swift);
    const sw = s.slice(s.indexOf('switch op {'));
    const cases = new Set();
    for (const m of sw.matchAll(/case ((?:"\w+"(?:, )?)+):/g)) for (const x of m[1].matchAll(/"(\w+)"/g)) cases.add(x[1]);
    ok(cases.size > 10, swift + ': the op switch found (' + cases.size + ' cases)');
    // the remote host's ops go to RemoteHost.fromPage (rh.postMessage / rop), not to this switch
    const sent = new Set();
    for (const m of b.replace(/rop\('\w+'/g, '').matchAll(/\bop: *'(\w+)'/g)) sent.add(m[1]);
    ok(sent.size > 5, bridge + ': ops found (' + sent.size + ')');
    for (const op of sent) ok(cases.has(op), `${bridge} posts op '${op}' that ${swift} has no case for (answers "unknown op")`);
    const names = new Set([...s.matchAll(/addScriptMessageHandler\(self, contentWorld: \.page, name: "(\w+)"\)/g)].map((m) => m[1]));
    ok(names.has('telenova') && names.has('tnRemote'), swift + ': registers telenova + tnRemote');
    for (const f of webJs) {
      const src = codeOf(fs.readFileSync(path.join(WEB, f), 'utf8')).join('\n');
      for (const m of src.matchAll(/messageHandlers\.(\w+)/g)) ok(names.has(m[1]), `web/${f}: webkit.messageHandlers.${m[1]} - ${swift} registers only ${[...names].join(', ')}`);
    }
  }
  {
    const G = {webkit: {messageHandlers: {telenova: {postMessage() {}}}}};
    const src = fs.readFileSync(path.join(WEB, 'remotelog.js'), 'utf8');
    const m = /function shellName\(\) \{[\s\S]*?\n  \}/.exec(src);
    ok(m && new Function('G', m[0] + '; return shellName();')(G) === 'apple', 'remotelog shellName() says apple inside the iOS / Mac app');
  }

  // ---- 2. DecompressionStream
  for (const f of webJs) {
    const src = codeOf(fs.readFileSync(path.join(WEB, f), 'utf8')).join('\n');
    if (/DecompressionStream/.test(src)) ok(/fflate/.test(src), `web/${f}: DecompressionStream without the fflate fallback (iOS 15 - 16.3, macOS 12, old Android WebViews)`);
  }
  {
    const F = require(path.join(WEB, 'vendor', 'fflate-0.8.2.umd.js'));
    const zlib = require('zlib');
    const keep = globalThis.DecompressionStream, keepTN = globalThis.TN;
    const srtText = '1\n00:00:01,000 --> 00:00:02,000\nשלום עולם\n\n';
    const zip = F.zipSync({'Movie.2024.heb.srt': new TextEncoder().encode(srtText)}, {level: 6});
    const list = '#EXTM3U\n' + '#EXTINF:-1 tvg-id="a",Channel\nhttp://example.invalid/a.m3u8\n'.repeat(3000);
    const gz = new Uint8Array(zlib.gzipSync(Buffer.from(list)));
    for (const [label, DS] of [['no DecompressionStream (iOS 15 - 16.3)', undefined],
      ['gzip only, no deflate-raw (Chrome 80 - 102)', class { constructor(f) { if (f !== 'gzip' && f !== 'deflate') throw new TypeError('format'); return new keep(f); } }]]) {
      for (const k of ['srt.js', 'm3ulib.js']) delete require.cache[require.resolve(path.join(WEB, k))];
      delete globalThis.fflate;
      let loads = 0;
      globalThis.TN = {loadScript: async (src, sri) => { loads++; ok(src === 'vendor/fflate-0.8.2.umd.js' && /^sha384-/.test(sri || ''), 'fflate loaded from web/vendor with its hash'); globalThis.fflate = F; }};
      if (DS) globalThis.DecompressionStream = DS; else delete globalThis.DecompressionStream;
      try {
        const S = require(path.join(WEB, 'srt.js')), M = require(path.join(WEB, 'm3ulib.js'));
        const ents = await S.unzip(zip);
        ok(ents.length === 1 && new TextDecoder().decode(ents[0].bytes) === srtText, label + ': a zipped subtitle opens');
        const whole = await M.unpack(gz);
        ok(new TextDecoder().decode(whole) === list, label + ': a .gz playlist opens');
        const part = {cut: true}, half = await M.unpack(gz.subarray(0, gz.length >> 1), part, 1e9);
        ok(half.length > 1000 && half.length < list.length && part.cut, label + ': half a .gz gives what could be read');
        ok(loads >= 1, label + ': fflate was asked for');
      } catch (e) { ok(false, label + ': ' + (e && e.stack || e)); }
    }
    if (keep) globalThis.DecompressionStream = keep;
    if (keepTN) globalThis.TN = keepTN; else delete globalThis.TN;
    delete globalThis.fflate;
    for (const k of ['srt.js', 'm3ulib.js']) delete require.cache[require.resolve(path.join(WEB, k))];
  }

  // ---- 3. full screen, 4. requestSubmit, 5. iPad
  // a label made from the user agent alone (no navigator at hand, or only a name shown / sent), or a Chromium test
  const KNOWN_IPAD = {'devcheck.js': "? 'iOS' : /Tizen/", 'tg.js': 'deviceName', 'transfer.js': 'const what', 'tgplay.js': 'Chrome|Firefox'};
  for (const f of webJs) {
    const lines = codeOf(fs.readFileSync(path.join(WEB, f), 'utf8'));
    lines.forEach((l, i) => {
      const at = `web/${f}:${i + 1}`;
      if (/\.requestFullscreen\b/.test(l)) ok(/webkitRequestFullscreen/.test(l), at + ': requestFullscreen without webkitRequestFullscreen');
      if (/\.fullscreenElement\b/.test(l)) ok(/webkitFullscreenElement/.test(l), at + ': fullscreenElement without webkitFullscreenElement');
      if (/\.exitFullscreen\b/.test(l)) ok(/webkitExitFullscreen/.test(l), at + ': exitFullscreen without webkitExitFullscreen');
      if (/\.requestSubmit\(\)/.test(l)) {
        const after = l.slice(l.indexOf('.requestSubmit()')) + (lines[i + 1] || '') + (lines[i + 2] || '');
        ok(/\.requestSubmit\)/.test(l) && /else|'submit'/.test(after), at + ': requestSubmit() without a feature check and a fallback (Safari 16)');
      }
      if (/iPad/.test(l) && /test\(|userAgent|\bua\b/.test(l) && /\/[^/\n]*iPad[^/\n]*\/[gimsuy]*\.test\(/.test(l)) {
        const known = KNOWN_IPAD[f] && l.includes(KNOWN_IPAD[f]);
        ok(known || /maxTouchPoints|\bipad\b/.test(l), at + ': iPad found by its user agent only (an iPad says Macintosh): ' + l.trim().slice(0, 120));
      }
    });
  }
  for (const [f, k] of Object.entries(KNOWN_IPAD)) ok(fs.readFileSync(path.join(WEB, f), 'utf8').includes(k), `KNOWN_IPAD ${f}: '${k}' still there`);

  // ---- 6. CSS
  const cssFiles = fs.readdirSync(WEB).filter((x) => x.endsWith('.css')).map((x) => 'web/' + x)
    .concat(fs.readdirSync(path.join(WEB, 'remote')).filter((x) => x.endsWith('.css')).map((x) => 'web/remote/' + x));
  for (const f of cssFiles) {
    const s = read(f).replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
    const rx = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = rx.exec(s))) {
      const sel = m[1].trim(), body = m[2], line = s.slice(0, m.index + m[1].length).split('\n').length;
      for (const p of ['backdrop-filter', 'user-select']) {
        if (new RegExp('(^|[;\\s])' + p + '\\s*:').test(body)) ok(new RegExp('-webkit-' + p + '\\s*:').test(body), `${f}:${line}: ${p} without -webkit-${p} (Safari): ${sel.slice(0, 80)}`);
      }
      if (/(^|[\s,>+~(])(input|select|textarea)\b/.test(sel)) {
        const fs1 = /(?:^|;)\s*font-size\s*:\s*([\d.]+)(px|r?em)\b/.exec(body);
        if (fs1) ok(fs1[2] === 'px' ? +fs1[1] >= 16 : +fs1[1] >= 1, `${f}:${line}: a field below 16 px (iOS zooms the page into it): ${sel.slice(0, 80)}`);
      }
    }
  }

  // ---- 7. app.js day(): a space between day and time (Safari's Date.parse has no such form)
  {
    const src = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
    const m = /function day\(v, tz\) \{[\s\S]*?\n  \}/.exec(src);
    ok(!!m, 'app.js day() found');
    if (m) {
      const realParse = Date.parse;
      const safariParse = (s) => (/^\d{4}-\d{2}-\d{2} \d/.test(String(s)) ? NaN : realParse(s));   // WebKit's answer
      const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/, dayIn = (ms) => new Date(ms).toISOString().slice(0, 10);
      const day = new Function('ISO_DAY', 'dayIn', 'Date', m[0] + '; return day;')(ISO_DAY, dayIn, {parse: safariParse});
      ok(day('2026-12-23 23:30:00-05:00') === '2026-12-24' && day('2026-12-24 01:30:00+02:00') === '2026-12-23', 'day() of "YYYY-MM-DD HH:MM..." with an offset is parsed under WebKit too');
      ok(day('2026-12-23T23:30:00-05:00') === '2026-12-24', 'day() of an ISO time is the viewer\'s (here UTC) day');
    }
  }

  // ---- 8. 23/12: the apps' input methods: the system's media controls (lock screen, Control Center, AirPods, a car,
  //         CarPlay's Now Playing, a Mac's media keys) drive the app's own player; an iPad keyboard has the player's keys
  //         and the Mac's ⌘ shortcuts; every plain key stays the page's
  {
    const np = read('ios-app/Sources/NowPlaying.swift'), ipl = read('ios-app/Sources/NativePlayer.swift');
    const iwv = read('ios-app/Sources/WebViewController.swift'), mwv = read('mac-app/Sources/MacWebController.swift'), my = read('mac-app/project.yml');
    for (const c of ['playCommand', 'pauseCommand', 'togglePlayPauseCommand', 'stopCommand', 'nextTrackCommand', 'previousTrackCommand', 'skipForwardCommand', 'skipBackwardCommand', 'changePlaybackPositionCommand']) ok(new RegExp('on\\(c\\.' + c + '\\)').test(np), 'NowPlaying: ' + c);
    ok(/t\.command\.removeTarget\(t\.target\)/.test(np) && /t\.command\.isEnabled = t\.was/.test(np) && /nowPlayingInfo = nil/.test(np), 'NowPlaying.stop takes every handler and the info off');
    ok(/#if os\(macOS\)\s*MPNowPlayingInfoCenter\.default\(\)\.playbackState/.test(np) && (np.match(/playbackState/g) || []).length === (np.match(/#if os\(macOS\)\s*MPNowPlayingInfoCenter\.default\(\)\.playbackState/g) || []).length, 'playbackState only on macOS (iOS has none)');
    ok(/if !live \{[\s\S]{0,300}skipForwardCommand/.test(np), 'a live channel: no ±10 s, no scrubbing');
    ok(/path: \.\.\/ios-app\/Sources\/NowPlaying\.swift/.test(my), 'the Mac app compiles NowPlaying.swift');
    ok(/path: \.\.\/ios-app\/Sources\/NativePlayer\.swift/.test(my) && !fs.existsSync(path.join(ROOT, 'mac-app', 'Sources', 'NativePlayer.swift')), 'V12: one player source for the iPhone, the iPad and the Mac');
    for (const [name, src] of [['iPhone / iPad / Mac', ipl]]) {
      ok(/nowPlaying = NowPlaying\(live: live, NowPlaying\.Actions\(/.test(src), name + ' player registers the system media controls');
      ok(/nowPlaying\?\.update\(title:/.test(src.slice(src.indexOf('private func tick()'))), name + ' player keeps Now Playing current');
      const fin = src.slice(src.indexOf('func finish('), src.indexOf('func finish(') + 400);
      ok(/nowPlaying\?\.stop\(\)/.test(fin), name + ' player gives the controls back when it closes');
    }
    for (const [name, src] of [['iOS', iwv], ['Mac', mwv]]) ok(/p\.onPageKey = \{ \[weak self\] k in self\?\.pageMediaKey\(k\) \}/.test(src) && /guard \["MediaTrackNext", "MediaTrackPrevious", "MediaStop"\]\.contains\(name\)/.test(src), name + ': next / previous / stop of the system go to the page');
ok(!/keyCommands|UIViewController/.test(ipl), 'V12: the app player is a picture under the page; the keys are the page player\'s');
    const at = iwv.indexOf('override var keyCommands'), kc = at < 0 ? '' : iwv.slice(at, at + 900);
    ok(kc.length > 100 && /modifierFlags: mods/.test(kc) && !/modifierFlags: \[\]/.test(kc) && !/input(Escape|LeftArrow|RightArrow|UpArrow|DownArrow|Tab)/.test(kc), "iOS page: only ⌘ shortcuts, every plain key stays the page's");
  }

  console.log(fails ? `t_apple_compat: ${fails} of ${n} FAILED` : `t_apple_compat OK (${n} checks)`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
