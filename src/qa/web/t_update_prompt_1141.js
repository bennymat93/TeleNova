'use strict';
// node t_update_prompt_1141.js - 11.14.1 (owner): "If the user is in the middle of watching, don't interrupt in the
// middle, also when paused. If nothing is playing, show a message where the user chooses whether to do it now or later.
// And on every entry to the app, an update pop-up appears until the user updates."
//   app.js tabFollow           the prompt: never while a player session is open (playing or paused), at once when idle,
//                              Later = not again in this page session, Update now = apply
//   app.js tabUpd / updApply   the real wiring: what counts as a player session, the dialog (confirmBox), Update now
//                              (SKIP_WAITING to the worker that waits, then reload; a plain reload when none waits)
//   app.js swSetup             every start while a new version waits asks again (a first install asks nothing)
//   remote / TV                the focus starts on Update now; Back closes the dialog as Later; texts in he / en / ru
const assert = require('assert'), fs = require('fs'), path = require('path');
const APP = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'app.js'), 'utf8');
let n = 0;
const ok = (c, m) => { n++; assert(c, m); };
const slice = (from, to) => { const a = APP.indexOf(from), b = APP.indexOf(to, a + 1); assert(a > 0 && b > a, 'found: ' + from); return APP.slice(a, b); };
const TF = new Function(slice('// --- tabfollow', '// --- end tabfollow') + '\nreturn {tabFollow, verNewer};')();

// ---- tabFollow with a fake page: player state, media, dialogs, timers, the prompt
function page(o) {
  o = o || {};
  const timers = [], log = [], media = o.media || [];
  const st = {player: !!o.player, dialog: !!o.dialog};
  const e = {doc: {querySelectorAll: () => media}, playing: () => st.player, blocked: () => st.dialog,
    ask: (now, later) => { log.push('prompt'); e.now = now; e.later = later; }, apply: () => log.push('update'),
    setInterval: (f, ms) => { timers.push({f, ms, live: true}); return timers.length - 1; },
    clearInterval: (i) => { if (timers[i]) timers[i].live = false; }};
  const f = TF.tabFollow(e);
  const tick = (k) => { for (let i = 0; i < (k || 1); i++) timers.filter((t) => t.live).forEach((t) => t.f()); };
  return {f, e, log, st, tick, timers, media};
}

// no prompt and no reload while a player is open - playing or paused
{
  const p = page({player: true, media: [{paused: false, ended: false}]});
  p.f.offer(); p.tick(5);
  ok(p.log.length === 0, 'the player plays: no prompt, no update');
  p.media[0].paused = true; p.tick(5);
  ok(p.log.length === 0, 'the player is paused (still open): no prompt, no update');
  p.st.player = false; p.tick();
  ok(p.log.join() === 'prompt', 'the player closed: the prompt comes then');
  ok(!p.timers.some((t) => t.live), '... and the 2 s check ends');
}
{
  const p = page({media: [{paused: false, ended: false}]});
  p.f.offer();
  ok(p.log.length === 0 && p.f.busy(), 'a video / audio that sounds outside the player: nothing');
}
{
  const p = page({dialog: true});
  p.f.offer();
  ok(p.log.length === 0, 'another dialog / menu / the on-screen keyboard is open: the prompt waits (it would close it)');
  p.st.dialog = false; p.tick();
  ok(p.log.join() === 'prompt', '... and comes once it closed');
}
// prompt when idle; Later dismisses for this session
{
  const p = page();
  p.f.offer();
  ok(p.log.join() === 'prompt' && p.f.open && p.f.pending, 'nothing plays: the prompt at once');
  p.e.later();
  ok(!p.f.open && p.f.later && p.log.join() === 'prompt', 'Later: closed, nothing applied');
  p.f.offer(); p.f.offer(); p.tick(5);
  ok(p.log.join() === 'prompt', 'Later: no second prompt in this session, whatever signal comes');
  p.e.now();
  ok(p.log.join() === 'prompt', 'a late second answer to the same prompt does nothing');
}
// on every start the prompt comes again (a new page load = a new instance; swSetup offers while a worker waits)
{
  const first = page();
  first.f.offer(); first.e.later();
  const next = page();
  next.f.offer();
  ok(next.log.join() === 'prompt', 'the next start: the prompt again - Later never stops it for good');
  const tv = page({player: true});
  tv.f.offer();
  ok(tv.log.length === 0, 'a start that goes straight into a player (a resumed link): after the player, not over it');
  tv.st.player = false; tv.tick();
  ok(tv.log.join() === 'prompt', '... then the prompt');
}
// Update now applies
{
  const p = page();
  p.f.offer(); p.e.now();
  ok(p.log.join() === 'prompt,update' && !p.f.later, 'Update now: the update is applied');
}
{
  const p = page(); p.e.ask = () => { throw new Error('no dialog'); };
  p.f.offer();
  ok(!p.f.open && p.log.length === 0, 'a prompt that could not open counts as Later (no reload by itself)');
}

// ---- the real tabUpd / updApply of app.js against fakes
function real(o) {
  o = o || {};
  const log = [], timers = [];
  const cls = new Set(o.cls || []);
  const HTML = {classList: {contains: (c) => cls.has(c)}};
  const document = {querySelectorAll: () => o.media || [], querySelector: (q) => (q === '.pl-root' && o.plRoot ? {} : null), pictureInPictureElement: o.pip ? {} : null};
  const audio = {paused: !o.radioSounds, ended: false};
  const radioBar = {hidden: !o.radioBar};
  const env = {popOpen: !!o.pop};
  let answer = null;
  const confirmBox = (x) => { log.push(['dialog', x.title, x.text, x.ok, x.cancel, !!x.danger]); return {then: (f) => { answer = f; }}; };
  const waiting = o.waiting ? {postMessage: (m) => log.push(['post', m.type])} : null;
  const location = {reload: () => log.push(['reload'])};
  const src = slice('let swReg = null;', 'function tabSync()');
  const R = new Function('tabFollow', 'HTML', 'document', 'audio', 'radioBar', 'radioNow', 'env', 'oskEl', 'confirmBox', 'N', 'location', 'setTimeout', 'setInterval', 'clearInterval', 'reg',
    'let swAsked = false; let popOpen = env.popOpen;\n' + src.replace('let swReg = null;', 'let swReg = reg;') +
    '\nreturn {tabUpd, asked: () => swAsked};')(TF.tabFollow, HTML, document, audio, radioBar, o.radioBar ? {stationuuid: 1} : null, env, () => (o.osk ? {} : null), confirmBox,
    (k) => k, location, (f, ms) => { timers.push({f, ms}); return 0; }, (f, ms) => { timers.push({f, ms, iv: true}); return timers.length; }, () => {}, {waiting});
  return {R, log, timers, press: (yes) => answer(yes), runTimeouts: () => timers.filter((t) => !t.iv).forEach((t) => t.f())};
}
for (const [o, what] of [[{cls: ['immersive']}, 'the player sheet (playing or paused)'], [{cls: ['nplay']}, 'the app\'s own player'], [{plRoot: true}, 'the player layer'],
  [{pip: true}, 'picture in picture'], [{radioBar: true}, 'the radio bar (paused too)'], [{radioSounds: true}, 'the radio sounding'],
  [{media: [{paused: false, ended: false}]}, 'a video that sounds'], [{pop: true}, 'another dialog'], [{osk: true}, 'the on-screen keyboard']]) {
  const r = real(o);
  r.R.tabUpd.offer();
  ok(!r.log.length, 'no prompt and no reload while: ' + what);
}
{
  const r = real({waiting: true});
  r.R.tabUpd.offer();
  const d = r.log[0];
  ok(d && d[0] === 'dialog' && d[1] === 'core_upd_title' && d[2] === 'core_upd_text' && d[3] === 'core_upd_now' && d[4] === 'core_upd_later' && d[5] === false,
    'idle: the app\'s own dialog (confirmBox, not window.confirm) with Update now / Later');
  r.press(false);
  ok(r.log.length === 1 && r.R.tabUpd.later, 'Later: nothing posted, no reload');
}
{
  const r = real({waiting: true});
  r.R.tabUpd.offer(); r.press(true);
  ok(r.log.length === 2 && r.log[1][0] === 'post' && r.log[1][1] === 'SKIP_WAITING' && r.R.asked(), 'Update now: the waiting worker is asked to take over (its controllerchange reloads)');
  r.runTimeouts();
  ok(r.log[2] && r.log[2][0] === 'reload', '... and a reload follows even if it never answers (3 s)');
}
{
  const r = real({});
  r.R.tabUpd.offer(); r.press(true);
  ok(r.log.length === 2 && r.log[1][0] === 'reload', 'Update now with no worker waiting (another tab already made it take over, or no service worker): reload');
}

// ---- swSetup: every start while a new version waits asks again; a first install asks nothing
async function start(o) {
  const log = [];
  const reg = {waiting: o.waiting ? {} : null, installing: null, ls: {}, addEventListener(t, f) { (this.ls[t] = this.ls[t] || []).push(f); }, update: () => Promise.resolve()};
  const nav = {serviceWorker: {controller: o.controller ? {} : null, addEventListener() {}, register: () => Promise.resolve(reg)}};
  const src = slice('function swSetup() {', '\n// ---------------------------------------------------------------- start');
  const tm = [];
  new Function('navigator', 'location', 'window', 'document', 'setTimeout', 'setInterval', 'tabUpd',
    'let swAsked = false, swHold = false, swReg = null;\n' + src + '\nswSetup();')(nav, {protocol: 'https:', reload: () => log.push('reload')}, {addEventListener() {}},
    {readyState: 'complete'}, (f, ms) => { tm.push({f, ms}); return 0; }, () => 0, {offer: () => log.push('prompt')});
  ok(tm.some((t) => t.ms === 3000), 'the registration (and so the start prompt) comes after start-up (load + 3 s)');
  tm.forEach((t) => t.f());
  await new Promise((r) => setTimeout(r, 5));
  return {log, reg};
}
(async () => {
  let s = await start({controller: true, waiting: true});
  ok(s.log.join() === 'prompt', 'a start while a new version waits: the prompt');
  s = await start({controller: true});
  ok(s.log.length === 0, 'a start with nothing waiting: no prompt');
  const w = {state: 'installing', ls: [], addEventListener(t, f) { this.ls.push(f); }};
  s.reg.installing = w; (s.reg.ls.updatefound || []).forEach((f) => f());
  w.state = 'installed'; w.ls.forEach((f) => f());
  ok(s.log.join() === 'prompt', 'a new version finishes installing while the app is open: the prompt');
  s = await start({controller: false, waiting: true});
  ok(s.log.length === 0, 'a first install (no controller yet) asks nothing');

  // ---- remote / TV and texts
  const cb = slice('function confirmBox(o) {', '\n// toast(');
  ok(/focusEl\(o\.danger \? no : yes, true\)/.test(cb), 'remote: the focus starts on Update now (confirmBox, no danger)');
  ok(/if \(popOpen\) \{ closePop\(false\); return true; \}/.test(APP), 'remote: Back closes the dialog as Later (closePop(false))');
  ok(/const scopeEl = \(\) => \(popOpen \? popEl/.test(APP), 'remote: the arrows move inside the dialog');
  let table = null;
  new Function('I18N', slice('I18N.add({he: {core_upd_title', '\n// --- tabfollow'))({add: (t) => { table = t; }});
  ok(table && Object.keys(table).join() === 'he,en,ru', 'texts in he / en / ru');
  const keys = Object.keys(table.en).sort().join();
  ok(keys === 'core_upd_later,core_upd_now,core_upd_text,core_upd_title' && ['he', 'ru'].every((l) => Object.keys(table[l]).sort().join() === keys) &&
    ['he', 'en', 'ru'].every((l) => Object.values(table[l]).every((v) => typeof v === 'string' && v.trim())), 'the same four keys in each language, none empty');
  ok(!/window\.confirm|\bconfirm\(/.test(slice('let swReg = null;', 'function tabSync()')), 'no window.confirm');
  ok(!/toast\(N\('pwa_update'\)/.test(APP), 'the old "new version - Reload" line is gone (the prompt replaces it)');
  // 11.14.1: back after 5 minutes or more is a new entry: "Later" is forgotten and the prompt comes again
  {
    const p = page();
    p.f.offer(); p.e.later();
    ok(p.f.later && p.log.join() === 'prompt', 'Later: no second prompt in this entry');
    p.f.again();
    ok(p.log.join() === 'prompt,prompt' && !p.f.later, 'back to the app after a while: the prompt again');
    const q = page(); q.f.again();
    ok(q.log.length === 0, 'no new version: coming back asks nothing');
    ok(/visibilitychange[\s\S]{0,200}300000[\s\S]{0,80}tabUpd\.again\(\)/.test(APP), 'the app calls again() after 5 minutes away');
  }
  console.log('t_update_prompt_1141 OK (' + n + ' checks)');
})().catch((e) => { console.error('t_update_prompt_1141 FAIL', e && e.message); process.exit(1); });
