'use strict';
// node t_fit.js - 11.15 screen fit (web/fit.js + web/fitcal.js pure parts): the device presets table, Automatic
// detection (the Android / iOS profile, the model string, the user agent), the scale math on real screens, the
// viewer's size limits, the safe area, the old cfg.device values, and the wiring in app.js / style.css / osk.js /
// twins.js / sw.js / index.html.
const path = require('path'), fs = require('fs');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const F = require(path.join(WEB, 'fit.js'));
const SC = require(path.join(WEB, 'shell_core.js'));
const CAL = require(path.join(WEB, 'fitcal.js'));
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');
const near = (a, b, d, m) => ok(Math.abs(a - b) <= d, m + ' (got ' + a + ', want ' + b + ' +- ' + d + ')');

// ---------------------------------------------------------------- the table
const IDS = F.PRESETS.map((p) => p.id);
eq(IDS[0], 'auto', 'Automatic is first');
ok(new Set(IDS).size === IDS.length, 'preset ids are unique');
for (const id of ['iphone', 'ipad', 'aphone', 'atab', 'computer', 'gtv', 'km6', 'partner', 'firetv', 'tvbox', 'smarttv', 'carbox', 'car', 'fold']) ok(IDS.includes(id), 'preset ' + id);
for (const p of F.PRESETS) {
  if (p.id === 'auto') continue;
  ok(F.KINDS.includes(p.kind), p.id + ': kind ' + p.kind);
  ok(['touch', 'remote', 'pointer', 'mixed'].includes(p.input), p.id + ': input');
  ok(['on', 'off', 'auto'].includes(p.osk) && ['on', 'off', 'auto'].includes(p.lite), p.id + ': osk / lite');
  ok(p.poster === '' || /^w\d+$/.test(p.poster), p.id + ': poster cap');
  ok([720, 1080, 2160].includes(p.maxH) && Array.isArray(p.codecs) && typeof p.hdr === 'boolean', p.id + ': player hints');
  ok(p.overscan >= 0 && p.overscan <= 10 && p.dist > 0, p.id + ': overscan / distance');
  ok(p.kind !== 'tv' || p.input !== 'touch', p.id + ': a TV is not touch-only');
  ok(p.kind !== 'car' || p.touchMin >= 48, p.id + ': car touch targets >= 48');
  for (const l of ['he', 'en', 'ru']) ok(typeof p.names[l] === 'string' && p.names[l].length > 1, p.id + ': name ' + l);
  ok(/[\u0590-\u05ff]/.test(p.names.he) && /[\u0400-\u04ff]/.test(p.names.ru) || /^[\w .()/-]+$/.test(p.names.ru), p.id + ': he / ru names in their script');
  ok(F.iconSvg(p.icon).indexOf('<svg') === 0 && F.iconSvg(p.icon).indexOf('M12 3v3') < 0, p.id + ': own icon ' + p.icon);
}
// the old values of the 4-button switch keep working
eq(F.presetOf('tv').id, 'tvbox', "old 'tv'");
eq(F.presetOf('desktop').id, 'computer', "old 'desktop'");
eq(F.presetOf('phone', 'Mozilla/5.0 (Linux; Android 14; Pixel 8)').id, 'aphone', "old 'phone' on Android");
eq(F.presetOf('phone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)').id, 'iphone', "old 'phone' on an iPhone");
eq(F.presetOf('auto').id, 'auto', 'auto');
eq(F.presetOf('nonsense').id, 'auto', 'an unknown value = Automatic');
eq(F.presetOf(undefined).id, 'auto', 'nothing = Automatic');

// ---------------------------------------------------------------- real screens
const AUA = (m, tv) => 'Mozilla/5.0 (Linux; Android 12; ' + m + ') AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' + (tv ? ' Android TV' : '') + ' BNStream/11.15';
const prof = (o) => Object.assign({v: 1, confidence: 1, safe: {t: 0, r: 0, b: 0, l: 0}, policy: {}}, o);
const S = {
  car1280: {w: 1280, h: 720, dpr: 1, touch: true, ua: AUA('T3L'), nat: prof({type: 'car_headunit', cls: 'car_headunit', screen: {pxW: 1280, pxH: 720, density: 1, inches: 9.2}, build: {model: 'T3L'}})},
  car1920: {w: 1920, h: 720, dpr: 1, touch: true, ua: AUA('ums512_1h10_Natv'), nat: prof({type: 'car_headunit', cls: 'car_headunit', build: {model: 'ums512_1h10_Natv'}})},
  carbox: {w: 1280, h: 480, dpr: 1.5, touch: true, ua: AUA('TBOX'), nat: prof({type: 'car_box', cls: 'car_box', build: {brand: 'CARLINKIT', model: 'TBOX'}})},
  car800: {w: 800, h: 480, dpr: 1, touch: true, ua: AUA('SM6225'), nat: prof({type: 'car_box', cls: 'car_box', build: {brand: 'qti', model: 'SM6225'}})},
  car1024: {w: 1024, h: 600, dpr: 1, touch: true, ua: AUA('px5'), nat: prof({type: 'car_headunit', cls: 'car_headunit', build: {model: 'px5'}})},
  gtv: {w: 960, h: 540, dpr: 2, ua: AUA('Google TV Streamer', true), nat: prof({type: 'tv', cls: 'googletv', build: {model: 'Google TV Streamer'}})},
  km6: {w: 1920, h: 1080, dpr: 1, ua: AUA('KM6 Deluxe', true), nat: prof({type: 'tv', cls: 'androidtv', build: {brand: 'MECOOL', model: 'KM6 Deluxe'}})},
  km6_4k: {w: 1920, h: 1080, dpr: 2, ua: 'Mozilla/5.0 (Linux; Android 11; KM6 Deluxe Build/RP1A.201005.004) AppleWebKit/537.36 Chrome/120 Safari/537.36 Android TV'},
  partner: {w: 960, h: 540, dpr: 2, ua: AUA('UZW4054PTN', true), nat: prof({type: 'tv', cls: 'androidtv', build: {brand: 'Vantiva', model: 'UZW4054PTN'}})},
  firetv: {w: 960, h: 540, dpr: 2, ua: 'Mozilla/5.0 (Linux; Android 9; AFTSSS Build/PS7633) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'},
  tizen: {w: 1920, h: 1080, dpr: 1, ua: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36'},
  tv219: {w: 2560, h: 1080, dpr: 1, ua: AUA('Box', true), nat: prof({type: 'tv', cls: 'androidtv', build: {model: 'X96'}})},
  iphone: {w: 390, h: 844, dpr: 3, touch: true, touchPoints: 5, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1'},
  iphoneApp: {w: 393, h: 793, dpr: 3, touch: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) TeleNovaApp/1', nat: prof({type: 'phone', cls: 'phone', ios: {idiom: 'phone'}, screen: {pxW: 1179, pxH: 2556, density: 3, inches: 6.1}, build: {model: 'iPhone15,4'}})},
  ipad: {w: 820, h: 1180, dpr: 2, touch: true, touchPoints: 5, ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.2 Safari/605.1.15'},
  atab: {w: 800, h: 1280, dpr: 1.5, touch: true, touchPoints: 10, ua: 'Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'},
  smallPhone: {w: 320, h: 568, dpr: 2, touch: true, touchPoints: 5, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) Mobile/15E148'},
  d1366: {w: 1366, h: 768, dpr: 1, fine: true, hover: true, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0'},
  d1920: {w: 1920, h: 1080, dpr: 1, fine: true, hover: true, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0'},
  d2560: {w: 1707, h: 960, dpr: 1.5, fine: true, hover: true, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0'},
  d4k: {w: 3840, h: 2160, dpr: 1, fine: true, hover: true, ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_2) Safari/605.1.15'},
  narrowWin: {w: 540, h: 800, dpr: 1, fine: true, hover: true, ua: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0'},
};
const run = (k, choice, o) => {
  const f = S[k], legacyShell = SC.pickShell('auto', SC.isTvUA(f.ua), f.w, f.nat);
  return F.decide(f, choice || 'auto', Object.assign({zoom: 100, v10: true, legacyShell}, o || {}));
};
// [screen, detected preset, shell, automatic scale, variants]
const WANT = [
  ['car1280', 'car', 'tablet', 1, []], ['car1920', 'car', 'tablet', 1, ['strip']], ['carbox', 'carbox', 'tablet', 0.8, ['short', 'strip']],
  ['car800', 'carbox', 'tablet', 0.8, ['short']], ['car1024', 'car', 'tablet', 1, ['short']],
  ['gtv', 'gtv', 'tv', 1, []], ['km6', 'km6', 'tv', 1, []], ['km6_4k', 'km6', 'tv', 1, []], ['partner', 'partner', 'tv', 1, []], ['firetv', 'firetv', 'tv', 1, []],
  ['tizen', 'smarttv', 'tv', 1, []], ['tv219', 'tvbox', 'tv', 0.75, ['strip']],
  ['iphone', 'iphone', 'phone', 1, []], ['ipad', 'ipad', 'tablet', 1, []], ['atab', 'atab', 'tablet', 1, []], ['smallPhone', 'iphone', 'phone', 0.89, []],
  ['d1366', 'computer', 'desktop', 1, []], ['d1920', 'computer', 'desktop', 1, []], ['d2560', 'computer', 'desktop', 1, []], ['d4k', 'computer', 'desktop', 2, []],
  ['narrowWin', 'computer', 'phone', 1, []],
];
for (const [k, id, shell, s, v] of WANT) {
  const r = run(k);
  eq(r.detected, id, k + ': detected');
  eq(r.shell, shell, k + ': shell');
  near(r.auto, s, 0.011, k + ': automatic scale');
  eq(r.variant, v, k + ': variants');
  ok(r.scale >= 0.5 && r.scale <= 4, k + ': scale in range');
  // the layout never overflows: the effective layout is at least the shell's minimum
  const m = F.MIN_EFF[r.shell];
  if (m && m.w) ok(r.eff.w >= m.w, k + ': effective width ' + r.eff.w + ' >= ' + m.w);
  // a TV is never zoomed (its rem follows --fit-rem), the rest never through the root font
  ok(r.shell === 'tv' ? r.zoom === 1 && r.remScale === r.scale : r.remScale === 1 && r.zoom === r.scale, k + ': zoom / rem');
  // touch targets: a touch device's scale keeps the 44 px controls at >= 35 CSS px
  if (S[k].touch) ok(44 * r.scale >= 35, k + ': touch target ' + (44 * r.scale));
}
// the car: a 1280x480 CarPlay strip keeps 600 layout px of height, nothing larger than the tablet layout by itself
const cb = run('carbox');
eq(cb.eff.h, 600, 'car strip: 600 layout px tall');
ok(run('car1280').auto <= 1 && run('car1920').auto <= 1, 'a car screen is never enlarged by itself (owner 23/12)');
eq(cb.input, 'touch', 'car: touch'); eq(cb.lite, 'on', 'car: lite look'); eq(cb.poster, 'w342', 'car: poster cap');
// the TV: a remote, our keyboard bar, the player hints
const g = run('gtv');
ok(g.dpad && g.osk === 'on' && g.player.maxH === 2160 && g.player.codecs.includes('av1'), 'Google TV: remote, keyboard, 4K AV1');
eq(run('partner').lite, 'on', 'Partner TV (2 GB): lite');
eq(run('partner').poster, 'w342', 'Partner TV: smaller posters');
// 23/12 "Full depth" (owner): the Google TV Streamer and the KM6 Deluxe get the full depth look (not lite), and lite
// again on a 2 GB device / Android's low-RAM flag / data saver; every other TV preset stays lite
{
  const dec = (k, extra, choice) => F.decide(Object.assign({}, S[k], extra || {}), choice || 'auto', {zoom: 100, v10: true, legacyShell: SC.pickShell('auto', SC.isTvUA(S[k].ua), S[k].w, S[k].nat)});
  // app.js applyCfg: the viewer's own choice, else the preset's answer, else data saver, else shell_core wantLite
  const look = (r, pref, f) => { let lp = pref || 'auto'; if (lp === 'auto' && r.lite !== 'auto') lp = r.lite; if (lp === 'auto' && f && f.saveData) lp = 'on'; return SC.wantLite(lp, r.shell, f && f.mem, ''); };
  eq(F.PRESETS.filter((p) => p.depth === 'full').map((p) => p.id), ['gtv', 'km6'], 'full depth: only the Google TV Streamer and the KM6 Deluxe presets');
  for (const k of ['gtv', 'km6', 'km6_4k']) {
    const r = dec(k);
    eq([r.id, r.lite, r.liteWhy], [k === 'km6_4k' ? 'km6' : k, 'off', 'full'], k + ': full depth by default');
    eq(look(r), false, k + ': no html.lite by default');
    eq(look(dec(k, {mem: 4})), false, k + ': 4 GB reported - still full depth');
    eq([dec(k, {mem: 2}).lite, dec(k, {mem: 2}).liteWhy], ['on', 'memory'], k + ': deviceMemory 2 - lite again');
    eq(look(dec(k, {mem: 1}), 'auto', {mem: 1}), true, k + ': deviceMemory 1 - html.lite');
    eq(dec(k, {ramMb: 1900}).lite, 'on', k + ': the Android profile says 1.9 GB of RAM - lite');
    eq(dec(k, {ramMb: 3800}).lite, 'off', k + ': 3.8 GB of RAM - full depth');
    eq(dec(k, {lowRam: true}).lite, 'on', k + ': Android low-RAM device - lite');
    eq([dec(k, {saveData: true}).lite, dec(k, {saveData: true}).liteWhy], ['on', 'savedata'], k + ': data saver - lite');
    eq(look(dec(k, {saveData: true}), 'auto', {saveData: true}), true, k + ': data saver - html.lite');
    eq(look(r, 'on'), true, k + ': the viewer\'s own lite choice in Settings still wins');
    eq(dec(k, {motion: 'reduce'}).lite, 'off', k + ': reduced motion keeps the look (only the motion stops, v10.css)');
  }
  // chosen by hand in Settings (Device type) on a screen that detects as something else
  eq(dec('tv219', {}, 'gtv').lite, 'off', 'Google TV chosen in Settings: full depth');
  eq(dec('tv219', {mem: 2}, 'km6').lite, 'on', 'KM6 chosen in Settings on a 2 GB box: lite');
  // the other TV presets stay lite (detected or chosen)
  for (const [k, id] of [['partner', 'partner'], ['firetv', 'firetv'], ['tv219', 'tvbox'], ['tizen', 'smarttv']]) {
    const r = dec(k);
    eq(r.id, id, k + ': preset ' + id);
    eq(look(r), true, id + ': still lite');
    eq(look(dec(k, {mem: 8})), true, id + ': still lite with 8 GB');
  }
  for (const id of ['partner', 'firetv', 'tvbox', 'smarttv']) eq(look(dec('d1920', {}, id)), true, id + ' chosen in Settings: lite');
  eq(look(dec('carbox', {mem: 8})), true, 'a car box: still lite');
  // facts(): the Android profile's RAM / low-RAM flag when it sends them (not sent yet: then 0 / false)
  const G0 = globalThis.TNAndroidJ;
  globalThis.TNAndroidJ = {device: () => JSON.stringify({v: 1, type: 'tv', ramMb: 1900, lowRam: true})};
  const ff = F.facts();
  eq([ff.ramMb, ff.lowRam], [1900, true], 'facts: ramMb / lowRam from the Android profile');
  globalThis.TNAndroidJ = {device: () => JSON.stringify({v: 1, type: 'tv', memory: {totalMb: 3900}})};
  eq([F.facts().ramMb, F.facts().lowRam], [3900, false], 'facts: memory.totalMb');
  globalThis.TNAndroidJ = {device: () => JSON.stringify({v: 1, type: 'tv'})};
  eq([F.facts().ramMb, F.facts().lowRam], [0, false], 'facts: no memory in the profile - 0 / false');
  if (G0 === undefined) delete globalThis.TNAndroidJ; else globalThis.TNAndroidJ = G0;
  // app.js: ?lite=1 still forces the lite look over a full-depth preset
  const appSrc = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
  const i = appSrc.indexOf("let lp = litePref();"), seg = appSrc.slice(i, i + 600);
  ok(i > 0 && seg.indexOf("lite=1") > 0 && seg.indexOf("lite=1") < seg.indexOf('fitRes.lite') && /SC\.wantLite\(lp, shellName/.test(seg), 'app.js: ?lite=1 checked before the preset answer, then wantLite');
}
eq(run('km6').why, 'model:KM6 Deluxe', 'KM6 by its model string');
eq(run('firetv').why, 'ua:AFT', 'Fire TV by its user agent');
ok(run('d1366').hover && run('d1366').osk === 'off' && !run('d1366').dpad, 'computer: hover, no keyboard bar, no remote');
// HDR only where the screen reports it
eq(F.decide(Object.assign({}, S.gtv, {hdr: true}), 'auto', {}).player.hdr, true, 'HDR screen + HDR device');
eq(F.decide(Object.assign({}, S.car1280, {hdr: true}), 'auto', {}).player.hdr, false, 'a car unit: no HDR hint');
eq(run('gtv').player.hdr, false, 'no HDR screen: no HDR hint');
// a choice by hand wins over the detection; the old values still work
eq(run('d1366', 'tv').shell, 'tv', "cfg.device 'tv' on a computer: the TV layout");
eq(run('d1366', 'carbox').kind, 'car', 'a car box chosen by hand');
eq(run('gtv', 'phone').shell, 'phone', "cfg.device 'phone' on a TV");
eq(run('iphone', 'desktop').choice, 'computer', "cfg.device 'desktop' = computer");
eq(run('carbox', 'ipad').shell, 'tablet', 'an iPad chosen on a 1280 px screen: tablet');
// a model string decides only in its own kind: a phone named like a box stays a phone
eq(F.decide({w: 400, h: 860, dpr: 3, touch: true, ua: AUA('MMB'), nat: prof({type: 'phone', cls: 'phone', build: {model: 'MMB'}})}, 'auto', {}).detected, 'aphone', 'a phone called MMB');
// an Android box on tablet firmware (no touch, no fine pointer): a TV
eq(F.detect({w: 1920, h: 1080, ua: 'Mozilla/5.0 (Linux; Android 9; X96Max) Chrome/120 Safari/537.36', touchPoints: 0, fine: false}).id, 'tvbox', 'Android without touch = box');
eq(F.detect({w: 1920, h: 1080, ua: 'Mozilla/5.0 (Linux; Android 9; X96Max) Chrome/120 Safari/537.36', touchPoints: 0, fine: true}).id, 'atab', 'Android with a mouse = tablet');
eq(F.detect({ua: ''}).id, '', 'nothing known: the width decides');
eq(F.decide({w: 700, h: 900, ua: ''}, 'auto', {legacyShell: 'tablet'}).shell, 'tablet', 'unknown device: the old rule');

// ---------------------------------------------------------------- physical size (handhelds only)
near(F.cssDpi({screen: {pxW: 1179, pxH: 2556, density: 3, inches: 6.1}}), 153.8, 1, 'iPhone 15: 154 CSS px per inch');
eq(F.cssDpi({screen: {pxW: 1280, pxH: 720, density: 1, inches: 0}}), 0, 'no inches: nothing');
eq(F.cssDpi({screen: {pxW: 1280, pxH: 720, density: 1, inches: 55}}), 0, 'a made-up 55 inch: nothing');
const mini = F.decide({w: 744, h: 1133, dpr: 2, touch: true, ua: 'iPad TeleNovaApp/1', nat: prof({type: 'tablet', cls: 'tablet', ios: {idiom: 'pad'}, screen: {pxW: 1488, pxH: 2266, density: 2, inches: 8.3}})}, 'auto', {});
ok(mini.auto > 1 && mini.auto <= 1.1, 'iPad mini (8.3"): a little larger, at most 1.1 (' + mini.auto + ')');
eq(mini.detected, 'ipad', 'iPad by the iOS profile');
const carIn = F.decide(Object.assign({}, S.car1280, {nat: prof({type: 'car_headunit', cls: 'car_headunit', screen: {pxW: 1280, pxH: 720, density: 1, inches: 4}})}), 'auto', {});
eq(carIn.auto, 1, 'a car unit\'s inches never count (made-up xdpi)');

// ---------------------------------------------------------------- the viewer's size and its limits
const big = run('carbox', 'auto', {zoom: 200});
ok(big.user < 200 && big.user === big.lim.hi, 'car strip: 200 % is cut to the largest size that fits (' + big.user + ')');
ok(big.eff.h >= F.MIN_EFF.tablet.h - 5, 'car strip at the largest size still has ' + big.eff.h + ' layout px');
eq(run('gtv', 'auto', {zoom: 200}).user, 150, 'TV: at most 150 %');
eq(run('gtv', 'auto', {zoom: 120}).remScale, 1.2, 'TV: the size is the root font (rem)');
eq(run('gtv', 'auto', {zoom: 10}).user, 60, 'TV: at least 60 %');
eq(run('d1366', 'auto', {zoom: 50}).user, 50, 'computer: 50 %');
eq(run('iphone', 'auto', {zoom: 200}).user, 130, 'iPhone: up to where 300 px of layout remain');
for (const k of Object.keys(S)) { const r = run(k, 'auto', {zoom: 200}); const m = F.MIN_EFF[r.shell]; if (m && m.w) ok(r.eff.w >= m.w - 2, k + ' at the largest size: ' + r.eff.w + ' layout px wide'); }

// ---------------------------------------------------------------- the safe area
eq(F.safeOf({w: 1000, h: 500}, null, null), {t: 0, r: 0, b: 0, l: 0, x: 0, y: 0}, 'no calibration: no edge');
eq(F.safeOf({w: 1000, h: 500}, {x: 2.5, y: 4}, null), {t: 20, r: 25, b: 20, l: 25, x: 2.5, y: 4}, 'calibrated edges in % of the screen');
eq(F.safeOf({w: 1000, h: 500}, {x: 99, y: -3}, null), {t: 0, r: 100, b: 0, l: 100, x: 10, y: 0}, 'edges kept in 0-10 %');
eq(F.safeOf({w: 844, h: 390, env: {t: 0, r: 47, b: 21, l: 47}}, {x: 1, y: 0}, null), {t: 0, r: 8, b: 0, l: 8, x: 1, y: 0}, 'a notch is not added again (style.css keeps env() insets itself)');
eq(run('carbox', 'auto', {cal: {x: 2, y: 2}}).safe.t, 10, 'decide carries the calibration');

// ---------------------------------------------------------------- the calibration page's steps
eq(CAL.step(0, 0.5, 0, 10), 0.5, 'edge +0.5');
eq(CAL.step(10, 0.5, 0, 10), 10, 'edge stops at 10');
eq(CAL.step(0, -0.5, 0, 10), 0, 'edge stops at 0');
eq(CAL.step(2.4999, 0.5, 0, 10), 3, 'rounded to the step');
eq(CAL.step(100, 5, 50, 155), 105, 'size +5');
eq(CAL.step(155, 5, 50, 155), 155, 'size stops at the limit');
for (const k of Object.keys(CAL.TEXTS.en)) ok(CAL.TEXTS.he[k] && CAL.TEXTS.ru[k], 'fitcal text ' + k + ' in he / ru');
ok(Object.keys(CAL.TEXTS.he).length === Object.keys(CAL.TEXTS.en).length && Object.keys(CAL.TEXTS.ru).length === Object.keys(CAL.TEXTS.en).length, 'fitcal: same keys in he / en / ru');
for (const l of ['he', 'en', 'ru']) ok((CAL.TEXTS[l].fc_info.match(/%s/g) || []).length === 4, 'fc_info has 4 places (' + l + ')');

// ---------------------------------------------------------------- the wiring
const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
ok(/F\.decide\(facts, dev,/.test(app) && /F\.apply\(fitRes, facts\)/.test(app), 'applyCfg decides and applies the fit');
ok(/fitcal: \{pages: \['fit'\]/.test(app), '#/fit is a module page (fitcal.js)');
ok(!/seg\(\[\['auto', N\('set_dev_auto'\)\], \['tv'/.test(app), 'the 4-button device switch is gone');
ok(/devicePickButton\(/.test(app) && /href = '#\/fit'/.test(app), 'Settings: the device list and Fit to screen');
ok(/\(resolution: /.test(app) && /prefers-contrast: more/.test(app) && /screen\.orientation/.test(app), 'pixel ratio / contrast / orientation changes re-fit');
ok(/fit_offer/.test(app), 'the first-start offer on a TV / car');
for (const l of ['he', 'en', 'ru']) {
  const m = new RegExp('\\n  ' + l + ': \\{fit_dev_auto: ').exec(app);
  ok(!!m, 'app.js fit texts in ' + l);
}
const keys = (l) => { const m = new RegExp('\\n  ' + l + ': \\{(fit_dev_auto[\\s\\S]*?)\\},\\n').exec(app); return m ? (m[1].match(/\b(fit_\w+):/g) || []).sort().join() : ''; };
ok(keys('he') && keys('he') === keys('en') && keys('en') === keys('ru'), 'app.js fit texts: same keys in he / en / ru');
const css = fs.readFileSync(path.join(WEB, 'style.css'), 'utf8');
ok(/html\[data-shell="tv"\]\{font-size:calc\(100vw \/ 120 \* var\(--fit-rem\)\)\}/.test(css), 'TV rem follows --fit-rem');
ok(/html\.fit-safe \.rail\{top:var\(--fit-t\)/.test(css) && /html\.fit-safe body\{/.test(css), 'safe area on the content and the menu');
ok(/html\[data-screen~="short"\]/.test(css) && /html\[data-screen~="car"\]/.test(css), 'short / car variants');
ok(/'fit\.js', 'fitcal\.js'/.test(fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8')), 'sw.js caches fit.js / fitcal.js');
const idx = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
ok(idx.indexOf('fit.js') > idx.indexOf('device.js') && idx.indexOf('fit.js') < idx.indexOf('app.js'), 'index.html loads fit.js before app.js');
ok(/'fit_offer', 'fit_cal'/.test(fs.readFileSync(path.join(WEB, 'twins.js'), 'utf8')), 'the calibration is never synced (twins.LOCAL)');
ok(/TNFit/.test(fs.readFileSync(path.join(WEB, 'osk.js'), 'utf8')), 'osk.js follows the preset');
// <html data-fit> would match fitrow.js's own [data-fit]>* {white-space:nowrap} rule (the whole body stopped wrapping)
ok(!/setAttribute\('data-fit'/.test(fs.readFileSync(path.join(WEB, 'fit.js'), 'utf8')) && !/html\[data-fit/.test(css), 'the screen fit never writes data-fit (fitrow.js owns it)');
eq(SC.parentOf('fit'), 'settings', 'Back from #/fit leads to Settings');
// the browser side of decide (facts / apply) uses nothing an old engine lacks
for (const f of ['fit.js', 'fitcal.js']) {
  const src = fs.readFileSync(path.join(WEB, f), 'utf8');
  ok(!/\?\.|\?\?/.test(src.replace(/\/\/.*$/gm, '').replace(/'[^'\n]*'/g, "''")), f + ': no ?. / ?? (Chrome 69 WebView)');
}

console.log(fails ? 't_fit FAILED (' + fails + ' of ' + n + ')' : 't_fit OK (' + n + ' checks)');
process.exit(fails ? 1 : 0);
