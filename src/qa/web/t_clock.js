// node src/qa/web/t_clock.js - 7.0.2 web/clock.js (TN.every): bg timers pause while hidden and catch up once when the
// page is back, whilePlaying, the TV low-power 3x interval, stop(). Fake timers. Ends with CLOCK TESTS OK.
'use strict';
const path = require('path');
const C = require(path.join(__dirname, '..', '..', '..', 'web', 'clock.js'));
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
let now = 0, hidden = false, playing = false, low = false; const T = new Map(); let id = 0;
const run = (ms) => { const end = now + ms; for (;;) { let next = null; for (const [k, t] of T) if (t.at <= end && (!next || t.at < next[1].at)) next = [k, t]; if (!next) break; T.delete(next[0]); now = next[1].at; next[1].f(); } now = end; };
const clk = C.make({noDom: true, hidden: () => hidden, playing: () => playing, lowPower: () => low,
  setTimeout: (f, ms) => { T.set(++id, {f, at: now + ms}); return id; }, clearTimeout: (h) => T.delete(h)});
let a = 0, b = 0, c = 0, d = 0;
const stopA = clk.every(() => a++, 1000);
clk.every(() => b++, 1000, {bg: true});
clk.every(() => c++, 1000, {whilePlaying: true});
run(3000);
ok(a === 3 && b === 3 && c === 0, 'plain and bg timers tick; whilePlaying waits for playback');
hidden = true; run(3000);
ok(a === 6 && b === 3, 'a bg timer does not run while the page is hidden');
hidden = false; clk.visible();
ok(b === 4, 'it runs once when the page is visible again');
playing = true; run(2000);
ok(c === 2, 'whilePlaying runs during playback');
stopA(); run(2000);
ok(a === 8, 'stop() ends a timer');
low = true; clk.every(() => d++, 1000, {bg: true}); run(3000);
ok(d === 1, 'low power on a TV: bg interval x3');
ok(clk.count() === 3, 'count() of live timers');
console.log(fails ? 'CLOCK TESTS FAILED ' + fails : 'CLOCK TESTS OK');
process.exit(fails ? 1 : 0);
