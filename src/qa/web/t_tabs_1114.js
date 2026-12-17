'use strict';
// node t_tabs_1114.js - 11.14.0 (owner's decision "refresh automatically"): when one tab installs a new version, every
// other open tab of the site reloads itself onto it, without asking and without a popup - but never mid-play: a tab
// that plays reloads once playback stops or the player closes.
//   app.js tabFollow / verNewer   the reload that waits for playback (the block between the "tabfollow" markers)
//   app.js swSetup                controllerchange in a tab that did not ask: reload (a first install: none)
//   app.js tabSync                the localStorage signal (no service worker): a NEWER version announced -> reload
const assert = require('assert'), fs = require('fs'), path = require('path');
const APP = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'app.js'), 'utf8');
let n = 0;
const ok = (c, m) => { n++; assert(c, m); };
const slice = (from, to) => { const a = APP.indexOf(from), b = APP.indexOf(to, a + 1); assert(a > 0 && b > a, 'found: ' + from); return APP.slice(a, b); };
const TF = new Function(slice('// --- tabfollow', '// --- end tabfollow') + '\nreturn {tabFollow, verNewer};')();

// ---- verNewer
ok(TF.verNewer('11.14.0', '11.13.2') && TF.verNewer('11.14.1', '11.14.0') && TF.verNewer('12.0.0', '11.99.9'), 'newer versions');
ok(!TF.verNewer('11.14.0', '11.14.0') && !TF.verNewer('11.13.0', '11.14.0') && !TF.verNewer('', '11.14.0'), 'same / older / empty are not newer');

// ---- tabFollow: a fake document with media elements, fake interval timers
function env(o) {
  const media = o.media || [], timers = [], log = [];
  const e = {doc: {querySelectorAll: (q) => { assert(q === 'video, audio'); return media; }}, playing: () => !!o.player,
    reload: () => log.push('reload'), setInterval: (f, ms) => { timers.push({f, ms, live: true}); return timers.length - 1; },
    clearInterval: (i) => { if (timers[i]) timers[i].live = false; }};
  const tick = () => timers.filter((t) => t.live).forEach((t) => t.f());
  return {e, log, timers, tick, media, o};
}
{
  const t = env({}), f = TF.tabFollow(t.e);
  f.reload();
  ok(t.log.length === 1 && t.timers.length === 0, 'nothing plays: the tab reloads at once');
  f.reload();
  ok(t.log.length === 1, 'asked twice: one reload');
}
{
  const v = {paused: false, ended: false};
  const t = env({media: [v]}), f = TF.tabFollow(t.e);
  f.reload();
  ok(t.log.length === 0 && t.timers.length === 1 && t.timers[0].ms === 2000, 'a <video> that plays: no reload mid-play, checked every 2 s');
  t.tick(); t.tick();
  ok(t.log.length === 0, '... still playing: still no reload');
  v.paused = true;                                 // playback stops (pause)
  t.tick();
  ok(t.log.length === 1 && !t.timers[0].live, 'playback stopped: the tab reloads, the check ends');
  t.tick();
  ok(t.log.length === 1, 'one reload only');
}
{
  const v = {paused: false, ended: false};
  const t = env({media: [v]}), f = TF.tabFollow(t.e);
  f.reload(); v.ended = true; t.tick();
  ok(t.log.length === 1, 'the video ended: the tab reloads');
}
{
  const t = env({player: true}), f = TF.tabFollow(t.e);
  f.reload(); t.tick();
  ok(t.log.length === 0, 'the player is open (or the radio sounds): no reload');
  t.o.player = false; t.tick();
  ok(t.log.length === 1, 'the player closed: the tab reloads');
}
{
  const t = env({media: [{paused: true, ended: false}, {paused: false, ended: true}]}), f = TF.tabFollow(t.e);
  f.reload();
  ok(t.log.length === 1, 'paused / ended media do not hold the reload');
}
{
  const t = env({}); t.e.playing = () => { throw new Error('x'); };
  const f = TF.tabFollow(t.e); f.reload();
  ok(t.log.length === 1, 'a playing() that throws does not stop the reload');
}
ok(/playing: \(\) => HTML\.classList\.contains\('immersive'\) \|\| HTML\.classList\.contains\('nplay'\) \|\| \(!audio\.paused && !audio\.ended\)/.test(APP), 'the app counts the open player, the app\'s own player and the radio as playing');

// ---- swSetup: controllerchange in this tab
function sw(o) {
  const ls = {}, log = [];
  const src = slice('function swSetup() {', '\n// ---------------------------------------------------------------- start');
  const nav = {serviceWorker: {controller: o.controller || null, addEventListener: (t, f) => { (ls[t] = ls[t] || []).push(f); },
    register: () => new Promise(() => {})}};
  const win = {addEventListener() {}};
  const state = {swAsked: !!o.asked, swHold: !!o.hold};
  const fn = new Function('navigator', 'location', 'window', 'document', 'setTimeout', 'setInterval', 'toast', 'N', 'tabUpd', 'state',
    'let swAsked = state.swAsked, swHold = state.swHold;\n' + src + '\nswSetup();');
  fn(nav, {protocol: 'https:', reload: () => log.push('reload')}, win, {readyState: 'loading'}, () => 0, () => 0, () => {}, (k) => k,
    {reload: () => log.push('follow')}, state);
  const change = (ctl) => { nav.serviceWorker.controller = ctl; (ls.controllerchange || []).forEach((f) => f()); };
  return {log, change};
}
{
  const s = sw({controller: {id: 'old'}});
  s.change({id: 'new'});
  ok(s.log.join() === 'follow', 'another tab made the new version take over: this tab follows (after playback)');
}
{
  const s = sw({controller: null});
  s.change({id: 'first'});
  ok(s.log.length === 0, 'a first install (no controller before) reloads nothing');
  s.change({id: 'second'});
  ok(s.log.join() === 'follow', '... a later update after it does');
}
{
  const s = sw({controller: {id: 'old'}, asked: true});
  s.change({id: 'new'});
  ok(s.log.join() === 'reload', 'this tab asked (the notice / About): it reloads at once, as before');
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
    ver, TF.verNewer, {reload: () => log.push('follow')});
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
  ok(s.log.length === 0, 'the same / an older version, another key, a removal: no reload');
  s.fire('tn_webver', '11.14.1');
  ok(s.log.join() === 'follow', 'another tab started a newer version: this tab follows');
}
ok(/if \(!SAFE\) \{ swSetup\(\); tabSync\(\); \}/.test(APP), 'both are wired at start (not in safe mode)');
console.log('t_tabs_1114 OK (' + n + ' checks)');
