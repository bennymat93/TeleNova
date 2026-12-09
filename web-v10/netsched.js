'use strict';
// 7.0.2 (design_harmony 1A): one network scheduler for the page, exposed by app.js as TN.net. It wraps the calls a
// module hands it (it never patches window.fetch; the service worker does not use it).
//   TN.net.fetch(url, {prio, host, key, signal, group, init, fetch})  -> Promise<Response>
//     prio  'play' | 'first' | 'user' | 'bg'  (default 'user')
//     host  the queue the request counts in (default URL host; the helper Worker is host 'helper')
//     key   same key in flight = one shared promise (the Response is cloned for every later caller)
//     group a name: TN.net.group(name) gives its AbortController; aborting it cancels queued and running requests
//   TN.net.run(fn, opts)  -> the same queue for any async job: fn(signal) returns a promise
//   TN.net.setPlaying(state)  'playing' | 'waiting' | 'stalled' | 'pause' | 'closed' | false
//   TN.net.firstPaint()       the first route has drawn (bg waits for it, 8 s at most)
//   TN.net.group(name), TN.net.abort(name), TN.net.stats()
// Rules: play is never queued behind other traffic; while playing bg waits and user runs 1 per host; while stalled
// only play runs; per-host cap 6 (helper 2); bg waits while the page is hidden (and while playing, TV or not).
// ES2019, plain script; Node tests load it with require() and make({...}) (src/qa/web/t_netsched.js).
(function (root) {
  const RANK = {play: 0, first: 1, user: 2, bg: 3};
  function make(opt) {
    opt = opt || {};
    const now = opt.now || (() => Date.now());
    const doFetch = opt.fetch || ((u, i) => root.fetch(u, i));
    const isHidden = opt.hidden || (() => { try { return !!(root.document && root.document.hidden); } catch (e) { return false; } });
    const helperHost = opt.helperHost || (() => '');
    const setT = opt.setTimeout || ((f, ms) => setTimeout(f, ms));
    const CAP = opt.cap || 6, HELPER_CAP = opt.helperCap || 2, PAINT_MAX = opt.paintMax == null ? 8000 : opt.paintMax;
    const born = now();
    let playing = false, stalled = false, painted = false, paintTimer = null;
    const queue = [];                 // waiting jobs, in arrival order
    const running = {};               // host -> count
    const keyed = {};                 // key -> shared promise
    const groups = {};                // name -> AbortController
    const err = (code) => { const e = new Error(code); e.code = code; e.name = code === 'ABORTED' ? 'AbortError' : 'Error'; return e; };

    function hostOf(url, given) {
      if (given) return String(given);
      try {
        const h = new URL(String(url), (root.location && root.location.href) || 'https://local/').host;
        const hh = helperHost();
        return hh && h === hh ? 'helper' : h;
      } catch (e) { return 'local'; }
    }
    function capOf(host, prio) {
      if (playing && prio === 'user') return 1;
      return host === 'helper' ? HELPER_CAP : CAP;
    }
    function allowed(job) {
      if (job.prio === 'play') return true;
      if (stalled) return false;
      if (job.prio === 'bg') {
        if (playing || isHidden()) return false;
        if (!painted && now() - born < PAINT_MAX) return false;
      }
      return (running[job.host] || 0) < capOf(job.host, job.prio);
    }
    function pump() {
      queue.sort((a, b) => (RANK[a.prio] - RANK[b.prio]) || (a.seq - b.seq));
      for (let i = 0; i < queue.length;) {
        const j = queue[i];
        if (j.signal && j.signal.aborted) { queue.splice(i, 1); j.fail(err('ABORTED')); continue; }
        if (!allowed(j)) { i++; continue; }
        queue.splice(i, 1);
        start(j);
      }
      // the paint gate opens on its own after PAINT_MAX
      if (!painted && !paintTimer && queue.some((j) => j.prio === 'bg')) {
        paintTimer = setT(() => { paintTimer = null; painted = true; pump(); }, Math.max(0, PAINT_MAX - (now() - born)));
      }
    }
    function start(j) {
      running[j.host] = (running[j.host] || 0) + 1;
      let p;
      try { p = Promise.resolve(j.fn(j.signal)); } catch (e) { p = Promise.reject(e); }
      p.then((v) => { done(j); j.ok(v); }, (e) => { done(j); j.fail(e); });
    }
    function done(j) { running[j.host] = Math.max(0, (running[j.host] || 1) - 1); pump(); }
    let seq = 0;
    // -> {signal, off()}: off() removes the listeners (a long-lived signal keeps no closure of a finished request)
    function linkSignals(a, b) {
      const none = () => {};
      if (!a) return {signal: b, off: none}; if (!b) return {signal: a, off: none};
      const AC = root.AbortController; if (!AC) return {signal: a, off: none};
      const c = new AC(); const go = () => c.abort();
      if (a.aborted || b.aborted) { c.abort(); return {signal: c.signal, off: none}; }
      a.addEventListener('abort', go); b.addEventListener('abort', go);
      return {signal: c.signal, off: () => { try { a.removeEventListener('abort', go); b.removeEventListener('abort', go); } catch (e) {} }};
    }
    function run(fn, o) {
      o = o || {};
      const prio = RANK[o.prio] != null ? o.prio : 'user';
      const g = o.group ? group(o.group).signal : null;
      const ln = linkSignals(o.signal || null, g), signal = ln.signal;
      return new Promise((ok0, fail0) => {
        if (signal && signal.aborted) { ln.off(); fail0(err('ABORTED')); return; }
        let onAb = null;
        const clean = () => { ln.off(); if (signal && onAb) { try { signal.removeEventListener('abort', onAb); } catch (e) {} } };
        const ok = (v) => { clean(); ok0(v); }, fail = (e) => { clean(); fail0(e); };
        const j = {fn, prio, host: o.host || 'local', signal, ok, fail, seq: seq++};
        if (signal) { onAb = () => { const i = queue.indexOf(j); if (i >= 0) { queue.splice(i, 1); fail(err('ABORTED')); } }; signal.addEventListener('abort', onAb); }
        queue.push(j);
        pump();
      });
    }
    // 7.0.2 fix: a shared (keyed) request runs on its OWN signal (the first caller's prio); each caller's
    // own signal / group only ends that caller's wait, and the shared job is aborted when every caller has left
    function netFetch(url, o) {
      o = o || {};
      const host = hostOf(url, o.host);
      const clone = (r) => (r && typeof r.clone === 'function' ? r.clone() : r);
      if (!o.key) return run((signal) => doFetch(url, Object.assign({}, o.init || {}, signal ? {signal} : {})), Object.assign({}, o, {host}));
      const k = String(o.key);
      let sh = keyed[k];
      if (!sh) {
        const AC = root.AbortController, ctl = AC ? new AC() : null;
        sh = {n: 0, ctl};
        sh.p = run((signal) => doFetch(url, Object.assign({}, o.init || {}, signal ? {signal} : {})), {prio: o.prio, host, signal: ctl ? ctl.signal : null});
        keyed[k] = sh;
        const drop = () => { if (keyed[k] === sh) delete keyed[k]; };
        sh.p.then(drop, drop);
      }
      sh.n++;
      const mine = linkSignals(o.signal || null, o.group ? group(o.group).signal : null);
      const sig = mine.signal;
      return new Promise((ok, fail) => {
        let left = false;
        const leave = () => {
          if (left) return; left = true; mine.off();
          if (sig) { try { sig.removeEventListener('abort', onAb); } catch (e) {} }
          if (--sh.n <= 0 && sh.ctl && keyed[k] === sh) { delete keyed[k]; try { sh.ctl.abort(); } catch (e) {} }
        };
        const onAb = () => { leave(); fail(err('ABORTED')); };
        if (sig && sig.aborted) { onAb(); return; }
        if (sig) sig.addEventListener('abort', onAb);
        sh.p.then((r) => { if (!left) { left = true; mine.off(); if (sig) { try { sig.removeEventListener('abort', onAb); } catch (e) {} } sh.n--; ok(clone(r)); } },
          (e) => { if (!left) { left = true; mine.off(); if (sig) { try { sig.removeEventListener('abort', onAb); } catch (e2) {} } sh.n--; fail(e); } });
      });
    }
    function group(name) {
      const AC = root.AbortController;
      if (!groups[name] || groups[name].signal.aborted) groups[name] = AC ? new AC() : {signal: {aborted: false, addEventListener() {}}, abort() { this.signal.aborted = true; }};
      return groups[name];
    }
    function abort(name) { const g = groups[name]; if (g) { delete groups[name]; try { g.abort(); } catch (e) {} } pump(); }
    function setPlaying(state) {
      const s = state == null ? false : state;
      playing = s !== false && s !== 'closed' && s !== 'pause' && s !== 'paused';
      stalled = s === 'waiting' || s === 'stalled';
      if (s === 'closed' || s === false) abort('play');
      pump();
    }
    function firstPaint() { if (!painted) { painted = true; pump(); } }
    function stats() {
      const by = {}; queue.forEach((j) => { by[j.prio] = (by[j.prio] || 0) + 1; });
      return {queued: queue.length, byPrio: by, running: Object.assign({}, running), playing, stalled, painted, keys: Object.keys(keyed).length};
    }
    // visibility: wake the queue when the page comes back; the TV pauses bg while playing as the rules say
    try { if (root.document && root.document.addEventListener && !opt.noDom) root.document.addEventListener('visibilitychange', () => pump()); } catch (e) {}
    const api = {fetch: netFetch, run, group, abort, setPlaying, firstPaint, stats, pump};
    return api;
  }
  const api = {make};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TNNetSched = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
