'use strict';
// node t_tabs_1114.js - 11.14.0 (owner's decision "refresh automatically"): when one tab installed a new version, every
// other open tab of the site reloaded itself onto it - never mid-play.
// 11.14.1 (owner): "If the user is in the middle of watching, don't interrupt in the middle, also when paused. If nothing
// is playing, show a message where the user chooses whether to do it now or later." The other tabs follow the same rule:
// no reload by themselves; the Update now / Later prompt, never while a player session is open (paused too).
//   app.js tabFollow / verNewer   the prompt that waits for the player (the block between the "tabfollow" markers)
//   app.js swSetup                controllerchange in a tab that did not ask: the prompt (a first install: none)
//   app.js tabSync                the localStorage signal (no service worker): a NEWER version announced -> the prompt
// (the prompt itself - Later, the next start, Update now: t_update_prompt_1141.js)
const assert = require('assert'), fs = require('fs'), path = require('path');
const APP = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'app.js'), 'utf8');
let n = 0;
const ok = (c, m) => { n++; assert(c, m); };
const slice = (from, to) => { const a = APP.indexOf(from), b = APP.indexOf(to, a + 1); assert(a > 0 && b > a, 'found: ' + from); return APP.slice(a, b); };
const TF = new Function(slice('// --- tabfollow', '// --- end tabfollow') + '\nreturn {tabFollow, verNewer};')();

// ---- verNewer
ok(TF.verNewer('11.14.0', '11.13.2') && TF.verNewer('11.14.1', '11.14.0') && TF.verNewer('12.0.0', '11.99.9'), 'newer versions');
ok(!TF.verNewer('11.14.0', '11.14.0') && !TF.verNewer('11.13.0', '11.14.0') && !TF.verNewer('', '11.14.0'), 'same / older / empty are not newer');

// ---- tabFollow: a fake document with media elements, fake interval timers, a fake prompt
function env(o) {
  const media = o.media || [], timers = [], log = [];
  const e = {doc: {querySelectorAll: (q) => { assert(q === 'video, audio'); return media; }}, playing: () => !!o.player, blocked: () => !!o.dialog,
    ask: (now, later) => { log.push('prompt'); e.now = now; e.later = later; }, apply: () => log.push('update'),
    setInterval: (f, ms) => { timers.push({f, ms, live: true}); return timers.length - 1; },
    clearInterval: (i) => { if (timers[i]) timers[i].live = false; }};
  const tick = () => timers.filter((t) => t.live).forEach((t) => t.f());
  return {e, log, timers, tick, media, o};
}
{
  const t = env({}), f = TF.tabFollow(t.e);
  f.offer();
  ok(t.log.join() === 'prompt' && t.timers.length === 0, 'nothing plays: the prompt at once - no reload by itself');
  f.offer();
  ok(t.log.join() === 'prompt', 'a second signal while the prompt is open: one prompt');
}
{
  const v = {paused: false, ended: false};
  const t = env({media: [v]}), f = TF.tabFollow(t.e);
  f.offer();
  ok(t.log.length === 0 && t.timers.length === 1 && t.timers[0].ms === 2000, 'a <video> that plays: no prompt and no reload mid-play, checked every 2 s');
  t.tick(); t.tick();
  ok(t.log.length === 0, '... still playing: still nothing');
  v.ended = true;
  t.tick();
  ok(t.log.join() === 'prompt' && !t.timers[0].live, 'the video ended: the prompt, the check ends');
  t.tick();
  ok(t.log.join() === 'prompt', 'one prompt only');
}
{
  const t = env({player: true}), f = TF.tabFollow(t.e);
  f.offer(); t.tick();
  ok(t.log.length === 0, 'the player is open (playing or paused) or the radio bar is up: nothing');
  t.o.player = false; t.tick();
  ok(t.log.join() === 'prompt', 'the player closed: the prompt');
}
{
  const t = env({media: [{paused: true, ended: false}, {paused: false, ended: true}]}), f = TF.tabFollow(t.e);
  f.offer();
  ok(t.log.join() === 'prompt', 'paused / ended media outside a player session do not hold the prompt');
}
{
  const t = env({}); t.e.playing = () => { throw new Error('x'); };
  const f = TF.tabFollow(t.e); f.offer();
  ok(t.log.join() === 'prompt', 'a playing() that throws does not stop the prompt');
}
{
  const src = APP.slice(APP.indexOf('const tabUpd = tabFollow('), APP.indexOf('function tabSync()'));
  ok(/HTML\.classList\.contains\('immersive'\)/.test(src) && /HTML\.classList\.contains\('nplay'\)/.test(src) && /document\.querySelector\('\.pl-root'\)/.test(src) &&
    /document\.pictureInPictureElement/.test(src) && /!!radioNow && !radioBar\.hidden/.test(src) && /!audio\.paused && !audio\.ended/.test(src),
    'the app counts the player sheet, its own player, the player layer, picture in picture and the radio bar (paused too) as an open player session');
  ok(/apply: updApply/.test(src) && !/location\.reload/.test(src), 'the other tabs never reload by themselves: only Update now (updApply) does');
}

// ---- swSetup: controllerchange in this tab
function sw(o) {
  const ls = {}, log = [];
  const src = slice('function swSetup() {', '\n// ---------------------------------------------------------------- start');
  const nav = {serviceWorker: {controller: o.controller || null, addEventListener: (t, f) => { (ls[t] = ls[t] || []).push(f); },
    register: () => new Promise(() => {})}};
  const win = {addEventListener() {}};
  const state = {swAsked: !!o.asked, swHold: !!o.hold};
  const fn = new Function('navigator', 'location', 'window', 'document', 'setTimeout', 'setInterval', 'toast', 'N', 'tabUpd', 'state',
    'let swAsked = state.swAsked, swHold = state.swHold, swReg = null;\n' + src + '\nswSetup();');
  const later = [];
  fn(nav, {protocol: 'https:', reload: () => log.push('reload')}, win, {readyState: 'loading'}, (f, ms) => { if (ms === 2000) later.push(f); return 0; }, () => 0, () => {}, (k) => k,
    {offer: () => log.push('prompt'), reload: () => log.push('reload by itself')}, state);
  const wait = () => { while (later.length) later.shift()(); };
  const change = (ctl) => { nav.serviceWorker.controller = ctl; (ls.controllerchange || []).forEach((f) => f()); wait(); };
  return {log, change};
}
{
  const s = sw({controller: {id: 'old'}});
  s.change({id: 'new'});
  ok(s.log.join() === 'prompt', '11.14.1: another tab made the new version take over: this tab asks (after the player), no reload by itself');
}
{
  const s = sw({controller: null});
  s.change({id: 'first'});
  ok(s.log.length === 0, 'a first install (no controller before) reloads nothing');
  s.change({id: 'second'});
  ok(s.log.join() === 'prompt', '... a later update after it asks');
}
{
  const s = sw({controller: {id: 'old'}, asked: true});
  s.change({id: 'new'});
  ok(s.log.join() === 'reload', 'this tab asked (Update now / About): it reloads at once, as before');
}
{
  const s = sw({controller: {id: 'old'}, hold: true});
  s.change({id: 'new'});
  ok(s.log.length === 0, 'Update everything runs in this tab: it reloads by itself (no second reload)');
}

// ---- tabSync: the localStorage signal
function sync(stored, ver) {
  const m = new Map(stored ? [['tn_webver', stored]] : []), ls = {}, log = [];
  const src = slice('function tabSync() {', '\n}\n') + '\n}';
  new Function('localStorage', 'window', 'WEB_VERSION', 'verNewer', 'tabUpd', src + '\ntabSync();')(
    {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v)}, {addEventListener: (t, f) => { (ls[t] = ls[t] || []).push(f); }},
    ver, TF.verNewer, {offer: () => log.push('prompt'), reload: () => log.push('reload by itself')});
  const fire = (key, nv) => (ls.storage || []).forEach((f) => f({key, newValue: nv}));
  return {m, log, fire};
}
{
  let s = sync(null, '11.14.0');
  ok(s.m.get('tn_webver') === '11.14.0', 'a starting tab writes its version');
  s = sync('11.13.0', '11.14.0');
  ok(s.m.get('tn_webver') === '11.14.0', 'a newer tab replaces an older stored version');
  s = sync('11.15.0', '11.14.0');
  ok(s.m.get('tn_webver') === '11.15.0', 'an older tab never writes its older version over a newer one');
  s = sync(null, '11.14.0');
  s.fire('tn_webver', '11.14.0'); s.fire('tn_webver', '11.13.0'); s.fire('bn_cfg', '99.0.0'); s.fire('tn_webver', null);
  ok(s.log.length === 0, 'the same / an older version, another key, a removal: nothing');
  s.fire('tn_webver', '11.14.1');
  ok(s.log.join() === 'prompt', '11.14.1: another tab started a newer version: this tab asks (no reload by itself)');
}
ok(/if \(!SAFE\) \{ swSetup\(\); tabSync\(\); \}/.test(APP), 'both are wired at start (not in safe mode)');
console.log('t_tabs_1114 OK (' + n + ' checks)');
