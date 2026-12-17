'use strict';
// node src/qa/web/t_preroll.js - V7.0 the AI pre-roll gate (web/airesolve.js preroll) and its place in web/player.js:
//   1. the gate with a fake clock: play() asked for from many places (start, MANIFEST_PARSED, the watchdog's recovery,
//      the network retry) while it holds -> the real play exactly ONCE at the end; 15 s is a hard cap; Play now /
//      Without AI; a gate that is never asked plays nothing; nothing after the release is held
//   2. player.js: the gate sits inside play() itself (every caller passes it), the watchdog and toggle know it, the
//      engine is stopped with the session. The real browser run is scenario P of t_player_dom.js.
// No network. Ends with "t_preroll OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const R = require(path.join(WEB, 'airesolve.js'));
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

function rig(maxMs) {
  let now = 1000;
  const plays = [];
  const pr = R.preroll({maxMs, now: () => now, onGo: (why) => plays.push(why)});
  // what player.js does: play() = gate first, else the real play
  const play = () => { if (pr.active() && pr.request()) return; plays.push('direct'); };
  return {pr, plays, play, adv: (ms) => { now += ms; return pr.tick(); }};
}

// 1a. ready before the cap: one play, from the release
{
  const x = rig(15000);
  x.pr.begin(); x.play();
  ['MANIFEST_PARSED', 'recovery', 'net retry', 'canplay', 'netwatch', 'replay', 'remote'].forEach(() => x.play());
  eq(x.plays, [], 'held: nothing plays');
  eq(x.adv(4000), 'wait', 'still waiting at 4 s');
  ok(x.pr.left() === 11000, 'left() counts down');
  x.pr.update({pct: 60});
  eq(x.plays, [], '60 % is not ready');
  x.pr.update({pct: 100, ready: true});
  eq(x.plays, ['ready'], 'ready: exactly one play');
  x.play(); x.play();
  eq(x.plays, ['ready', 'direct', 'direct'], 'after the release play() is not held');
  x.pr.update({ready: true}); x.pr.go('now'); x.adv(60000);
  eq(x.plays.filter((w) => w !== 'direct').length, 1, 'the release never runs twice');
  eq(x.pr.stats(), {requested: true, released: true, why: 'ready'}, 'stats');
}
// 1b. the cap: 15 s at most, whatever the engine says
{
  const x = rig(15000);
  x.pr.begin(); x.play(); x.play();
  eq(x.adv(14999), 'wait', 'not at 14.999 s');
  eq(x.adv(1), 'go', 'at 15 s');
  eq(x.plays, ['cap'], 'one play at the cap');
  x.pr.update({ready: true});
  eq(x.plays, ['cap'], 'a late "ready" changes nothing');
}
// 1c. Play now / Without AI / cancel
{
  const a = rig(15000); a.pr.begin(); a.play(); a.pr.go('now'); a.pr.go('noai');
  eq(a.plays, ['now'], 'Play now: one play');
  const b = rig(15000); b.pr.begin(); b.play(); b.pr.go('noai');
  eq(b.plays, ['noai'], 'Without AI: one play');
  const c = rig(15000); c.pr.begin(); c.play(); c.pr.cancel(); c.adv(20000); c.pr.update({ready: true});
  eq(c.plays, [], 'cancel (player closed): nothing plays');
  const d = rig(15000); d.pr.begin(); d.pr.update({ready: true});
  eq(d.plays, [], 'released before anyone asked: no play of its own');
  d.play();
  eq(d.plays, ['direct'], 'the next play() goes straight through');
  const e = rig(0);
  e.pr.begin(); e.play(); e.adv(15000);
  eq(e.plays, ['cap'], 'a missing / zero cap is the 15 s default');
  const f = rig(15000); f.pr.begin(); f.pr.begin(); f.play(); f.adv(8000); f.pr.begin(); f.adv(7000);
  eq(f.plays, ['cap'], 'begin() twice does not restart the clock');
}

// 2. player.js
const src = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
ok(/function play\(\) \{\s*if \(preGate\(\)\) return;\s*playNow\(\);\s*\}/.test(src), 'the gate is inside play() itself');
const calls = (src.match(/\bplayNow\(\)/g) || []).length;
ok(calls === 4, 'playNow() is called only by play(), the end of the pre-roll and of the 9.4.5 dry re-hold (and defined once): ' + calls);
ok(/\(s\.pre && s\.pre\.active\(\)\)\) \{ mark = -1;/.test(src), 'the stall watchdog idles during the pre-roll (no failover from a held start)');
ok(/function toggle\(\) \{[^\n]*s\.pre && s\.pre\.active\(\)\) \{ s\.pre\.go\('now'\)/.test(src), 'Space / OK during the pre-roll = Play now');
ok(/R\.preroll\(\{maxMs: PRE_MS/.test(src) && /const PRE_MS = 90000;/.test(src), 'the pre-roll cap is 90 s (9.4.8: ONE hold that ends on the real estimate, the cap is a backstop)');
ok(/s\.preDone = true;/.test(src) && /if \(s\.preDone\) return false;/.test(src), 'one pre-roll per player (a link switch does not start a second one)');
ok(/s\.live \|\| s\.embed \|\| !aiWanted\(\) \|\| !aiKeys\(\) \|\| wantSubHere\(\)\) return false;/.test(src), 'no pre-roll for live, embeds, AI off, no keys, or a subtitle already in the target language (G6)');
ok(/if \(!R \|\| typeof R\.preroll !== 'function' \|\| !ENG\(\)\) \{[\s\S]*?return true;\s*\}\s*s\.preDone = true;/.test(src), 'preDone is set only after the AI scripts are loaded');
// 7.0 live check: the first play() right after the page loads waits for the scripts (3 s at most), then plays with
// the engine starting on the fly (aiLate) - the "AI on" setting is never lost to the script race
ok(/s\.preWait = Date\.now\(\);/.test(src) && /Date\.now\(\) - s\.preWait < 3000/.test(src) && /function aiLate\(\)/.test(src), 'the first play() waits for the AI scripts, else the engine starts late');
ok(/s\.failed = true;\s*preCancel\(\);/.test(src) && /swCtl = ctl; s\.switching = true; s\.failed = true;\s*const keepPre = fast && s\.pre && s\.pre\.active\(\);\s*if \(!keepPre\) preCancel\(\);/.test(src), 'a failed / switched link cancels the pre-roll (7.1: a fast promotion by the start controller keeps it)');
ok(/if \(alive\(\) && !s\.failed\) playNow\(\);/.test(src), 'the pre-roll end never plays a failed link');
ok(/aiWanted\(\) && !wantSubHere\(\);/.test(src), 'the app-player hold skips the pre-roll when a target-language subtitle exists');
ok(/s\.cleanup\.push\(\(\) => \{ offs\.forEach[^\n]*engStop\(\); \}\);/.test(src), 'the engine stops with the session');
ok(/paused: hold(, tg: th)?(, headers: o\.headers \|\| null)?\}/.test(src) && /if \(hold\) play\(\);/.test(src), 'the app player opens paused and passes the gate');
ok(/t: 'aiToggle'/.test(src) && /case 'aiToggle': aiToggle\(\); break;/.test(src), 'key T toggles the AI (A, G, H keep their jobs)');
const P = require(path.join(WEB, 'player.js'));
eq([P.keyAction({key: 't'}, {}), P.keyAction({key: 'a'}, {}), P.keyAction({key: 'g'}, {}), P.keyAction({key: 'h'}, {})], ['aiToggle', 'audioPanel', 'subEarlier', 'subLater'], 'the key map');

console.log('t_preroll OK (' + n + ' checks)');
