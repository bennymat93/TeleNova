'use strict';
// 7.0.2 (design_harmony 1C): one timer / visibility manager, exposed by app.js as TN.every.
//   TN.every(fn, ms, {bg, whilePlaying, now}) -> stop()
//     bg            a background timer: it does not run while the page is hidden; on a TV in low-power mode
//                   (opts.lowPower()) its interval is 3x longer
//     whilePlaying  runs only while TN.net says something plays (opts.playing())
//     now           also run once at once
// One visibilitychange listener for the whole app: when the page comes back, every bg timer that missed its turn
// runs once. Modules migrate when they are next touched (no big-bang rewrite).
// ES2019, plain script; Node tests: src/qa/web/t_clock.js (make({hidden, playing, lowPower, setTimeout, clearTimeout})).
(function (root) {
  function make(opt) {
    opt = opt || {};
    const hidden = opt.hidden || (() => { try { return !!(root.document && root.document.hidden); } catch (e) { return false; } });
    const playing = opt.playing || (() => false);
    const lowPower = opt.lowPower || (() => false);
    const setT = opt.setTimeout || ((f, ms) => setTimeout(f, ms));
    const clrT = opt.clearTimeout || ((t) => clearTimeout(t));
    const timers = new Set();
    function every(fn, ms, o) {
      o = o || {};
      const t = {fn, ms: Math.max(10, Number(ms) || 1000), bg: !!o.bg, whilePlaying: !!o.whilePlaying, h: null, missed: false, live: true};
      const period = () => (t.bg && lowPower() ? t.ms * 3 : t.ms);
      const tick = () => {
        t.h = null;
        if (!t.live) return;
        if (t.bg && hidden()) t.missed = true;
        else if (t.whilePlaying && !playing()) { /* skipped */ }
        else { try { t.fn(); } catch (e) {} }
        if (t.live) t.h = setT(tick, period());
      };
      t.wake = () => { if (t.missed && t.live) { t.missed = false; try { t.fn(); } catch (e) {} } };
      timers.add(t);
      if (o.now) { try { fn(); } catch (e) {} }
      t.h = setT(tick, period());
      return function stop() { t.live = false; if (t.h != null) clrT(t.h); t.h = null; timers.delete(t); };
    }
    function visible() { if (hidden()) return; timers.forEach((t) => t.wake()); }
    try { if (root.document && root.document.addEventListener && !opt.noDom) root.document.addEventListener('visibilitychange', visible); } catch (e) {}
    return {every, visible, count: () => timers.size};
  }
  const api = {make};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TNClock = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
