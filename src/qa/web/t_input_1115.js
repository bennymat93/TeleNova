'use strict';
// node src/qa/web/t_input_1115.js - 11.15 input methods (pure / source checks; t_input_browser.js drives a real browser):
// the Menu / Info keys of a remote without names, the voice errors, and the wiring that keeps each control method safe
// (the game pad never inside the Android app, the long press, the Menu key, the media session state, the voice button).
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const SC = require(path.join(WEB, 'shell_core.js'));
const D = require(path.join(WEB, 'device.js'));
let fails = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { fails++; console.log('FAIL ' + what); } };
const read = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');

// ---- remote keys without names
ok(SC.remoteKey('Unidentified', 82) === 'ContextMenu' && SC.remoteKey('', 93) === 'ContextMenu', 'Menu key by its Android / Windows code');
ok(SC.remoteKey('Menu', 0) === 'ContextMenu' && SC.remoteKey('Apps', 0) === 'ContextMenu', 'Menu key by its other names');
ok(SC.remoteKey('ContextMenu', 93) === '', 'a named Menu key stays as it is');
ok(SC.remoteKey('r', 82) === '' && SC.remoteKey('Alt', 165) === '', 'a named key with the same code is never renamed (R, right Alt)');
ok(SC.remoteKey('Unidentified', 165) === 'Info', 'Info key by its Android code');
ok(SC.remoteKey('Unidentified', 19) === 'ArrowUp' && SC.remoteKey('Unidentified', 403) === 'ColorF0Red', 'the earlier codes stay');

// ---- voice: what a recogniser's error says
ok(D.voiceErr('not-allowed') === 'deny' && D.voiceErr('service-not-allowed') === 'deny' && D.voiceErr('audio-capture') === 'deny', 'a refused / missing microphone');
ok(D.voiceErr('no-speech') === 'quiet' && D.voiceErr('network') === 'net' && D.voiceErr('language-not-supported') === 'fail', 'silence, network, other');
ok(D.voiceErr('aborted') === '', 'stopped by the viewer: no words');
ok(typeof D.voiceWords === 'function' && ['deny', 'quiet', 'net', 'fail', 'on'].every((k) => typeof D.voiceWords(k) === 'string' && D.voiceWords(k).length > 3), 'the words of each case');
{ const dv0 = fs.readFileSync(path.join(WEB, 'device.js'), 'utf8'); ok(['he: {deny', 'en: {deny', 'ru: {deny'].every((k) => dv0.indexOf(k) > 0), 'in Hebrew, English and Russian'); }
ok(D.canVoice() === false, 'no recogniser in Node: no microphone');

// ---- app.js wiring
const app = read('app.js');
const pad = app.slice(app.indexOf("V10 INPUT: a game pad in a computer's browser"), app.indexOf('// ---------------------------------------------------------------- window: size'));
ok(/if \(!window\.TeleNovaAndroid && !\/BNStream\\\/\/\.test\(navigator\.userAgent \|\| ''\)\) window\.addEventListener\('gamepadconnected'/.test(pad), 'game pad: never inside the Android app (23/12: it broke the TV remotes)');
ok(/STD = \{2: 'MediaPlayPause', 3: 'MediaPlayPause', 4: 'MediaRewind', 5: 'MediaFastForward', 6: 'MediaRewind', 7: 'MediaFastForward', 9: 'ContextMenu'\}/.test(pad), 'game pad: X / Y, LB / RB / LT / RT, Start (as the Android app maps a pad)');
ok(/p\.mapping === 'standard' \? Object\.assign\(\{\}, KEYS, STD\) : KEYS/.test(pad), 'game pad: the extra buttons only with the standard layout');
ok(/Math\.abs\(x\) > Math\.abs\(y\) \?/.test(pad), 'game pad: the stick along its stronger axis');
ok(/REPEAT\[b\]/.test(pad) && !/Number\(b\) > 1/.test(pad), 'game pad: only directions and seek keys repeat');
ok(/if \(document\.hidden\) \{ down\[k\] = Infinity; continue; \}/.test(pad), 'game pad: nothing is sent to a hidden page');
const am = app.slice(app.indexOf('function attachMenu(el, items)'), app.indexOf('function menuKey(from)'));
ok(/webkitTouchCallout = 'none'/.test(am), 'long press: the iOS link preview is off');
ok(/Math\.abs\(t\.clientX - x0\) > 10 \|\| Math\.abs\(t\.clientY - y0\) > 10/.test(am) && /e\.touches\.length > 1/.test(am), 'long press: 10 px slop, a second finger cancels');
ok(/keyMenu\.el === el && Date\.now\(\) - keyMenu\.at < 800/.test(am), 'the Menu key and the browser contextmenu do not open two menus');
ok(/if \(e\.key === 'ContextMenu' && !editable && !popOpen && el && el !== document\.body && menuKey\(el\)\)/.test(app), 'the Menu key opens the focused item\'s menu');
ok(/DIR\[e\.key\] && sawPointer && \(was === 'pointer' \|\| was === 'touch'\) && !e\.defaultPrevented[^\n]*resumeAt\(\)\) e\.preventDefault\(\);/.test(app), 'arrows after a pointer start from the item under it when the focus is off the screen');
ok(/function resumeAt\(\) \{\n  if \(popOpen \|\| sheetOpen \|\| extraLayers\.length \|\| document\.querySelector\(OVER\)\) return false;/.test(app), 'resumeAt: never inside a menu, sheet, player or help layer');

// ---- player.js: the system's media controls know the state
const pl = read('player.js');
ok(/on\(v, 'play', \(\) => \{[^\n]*msState\('playing'\)/.test(pl) && /on\(v, 'pause', \(\) => \{[^\n]*msState\('paused'\); mediaPos\(\);/.test(pl), 'media session: playing / paused');
ok(/if \(!ms\) return;\s*msState\('none'\);/.test(pl), 'media session: none once the player closes');
for (const a of ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto', 'nexttrack', 'previoustrack']) ok(new RegExp("set\\('" + a + "'").test(pl), 'media session action ' + a + ' is set');
ok(/streak\.side === side && now - streak\.at < 700/.test(pl), 'touch: further taps on a side seek on');

// ---- live TV (iptv.js): next / previous channel by the media keys, the media session cleared with the sheet
const tv = read('iptv.js');
ok(/me\.go && \(e\.key === 'MediaTrackNext' \|\| e\.key === 'MediaTrackPrevious'\)/.test(tv), 'live: media next / previous = channel');
ok(/set\('nexttrack', me\.go \? \(\) => me\.go\(1\) : null\)/.test(tv) && /if \(msOff\) \{ msOff\(\); msOff = null; \}/.test(tv), 'live: media session next / previous, cleared on close');

// ---- voice buttons
const dv = read('device.js'), su = read('searchui.js');
ok(/if \(\/TeleNovaApp\\\/\|BNStream\\\/\/\.test\(ua\)\) return null;/.test(dv), 'browser speech never inside the apps\' web views (iOS closes an app that uses it without permission)');
ok(/if \(busy && rec\) \{ try \{ rec\.stop\(\); \}/.test(dv) && /aria-pressed/.test(dv), 'search microphone: a second press stops, the button shows the state');
ok(/if \(rec\) \{ try \{ rec\.stop\(\); \} catch \(e\) \{ \/\* ended \*\/ \} return; \}/.test(su) && /D\.voiceErr\(e && e\.error\)/.test(su), 'AI search voice: one recogniser, the right words');

console.log(fails ? `t_input_1115: ${fails}/${n} FAILED` : `t_input_1115 OK (${n})`);
process.exit(fails ? 1 : 0);
