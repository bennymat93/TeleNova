'use strict';
// V9 (4טז): the shared intro store client (self.TNIntroStore). Contract: get(key) -> Promise<seg | null>, put(key, seg).
//   key = '<series>:<season>:<episode>'. Only sure segments are ever put (owner rule 03/12). If another script (the
//   kodi-sync worker client) already defined TNIntroStore, that one is kept. Without a remote base the store is the
//   device's own localStorage; with self.TN_INTRO_STORE_URL (the worker route) it also reads / writes there.
// ES2019.
(function (root) {
  if (root.TNIntroStore) { if (typeof module !== 'undefined' && module.exports) module.exports = root.TNIntroStore; return; }
  const LS = 'tn_introstore', MAX = 500;
  function readAll() { try { return JSON.parse(root.localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; } }
  function writeAll(all) {
    const ks = Object.keys(all);
    if (ks.length > MAX) ks.sort((a, b) => (all[a].at || 0) - (all[b].at || 0)).slice(0, ks.length - MAX).forEach((k) => { delete all[k]; });
    try { root.localStorage.setItem(LS, JSON.stringify(all)); } catch (e) { /* full / blocked */ }
  }
  function valid(g) { return !!(g && g.sure === true && isFinite(g.start) && isFinite(g.end) && g.end - g.start >= 5); }
  // the helper Worker's /intro route (9.0.x): explicit TN_INTRO_STORE_URL, else the user's helper, else the default one -
  // in a browser only (node tests stay offline unless they set the URL)
  function helper() {
    try { const h = root.TN && root.TN.settings && root.TN.settings.helper && root.TN.settings.helper(); if (h) return String(h).replace(/\/+$/, '') + '/intro'; } catch (e) { /* default */ }
    return root.document ? 'https://telenova-helper.hmi-analyzer.workers.dev/intro' : '';
  }
  function base() { const b = root.TN_INTRO_STORE_URL || helper(); return typeof b === 'string' && /^https:\/\//.test(b) ? b.replace(/\/+$/, '') : ''; }
  const api = {
    // 11.13.0: o = {signal, timeout}. The request had no time limit and no way to be stopped, and introwire.js waits for
    // it before the intro DB and the fingerprint: a helper that did not answer held the Skip intro button back for the
    // whole episode (and the read went on after the viewer left). Now 4 s, and the caller's signal stops it.
    async get(key, o) {
      o = o || {};
      const loc = readAll()[key];
      if (loc && valid(loc.seg)) return loc.seg;
      const b = base();
      if (!b || typeof root.fetch !== 'function' || (o.signal && o.signal.aborted)) return null;
      const ac = typeof AbortController === 'function' ? new AbortController() : null, stop = () => { if (ac) ac.abort(); };
      const tm = setTimeout(stop, o.timeout || 4000);
      if (o.signal) o.signal.addEventListener('abort', stop, {once: true});
      try {
        const r = await root.fetch(b + '/' + encodeURIComponent(key), ac ? {signal: ac.signal} : undefined);
        if (!r.ok) return null;
        const w = await r.json();
        // the Worker answers {start, end, sure: true, kind, conf: '<certain source>'} (conf is a string for Kodi);
        // it stores certain records only, so the web form gets a numeric conf the button accepts (skipintro external)
        const g = w && w.sure === true ? {kind: w.kind || 'intro', start: Number(w.start), end: Number(w.end), sure: true, conf: 0.9, src: w.src || 'store'} : null;
        if (!valid(g)) return null;
        const all = readAll(); all[key] = {seg: g, at: Date.now()}; writeAll(all);
        return g;
      } catch (e) { return null; } finally { clearTimeout(tm); if (o.signal) o.signal.removeEventListener('abort', stop); }
    },
    put(key, seg) {
      if (!key || !valid(seg)) return false;
      const all = readAll(); all[key] = {seg, at: Date.now()}; writeAll(all);
      const b = base();
      if (b && typeof root.fetch === 'function') { try { root.fetch(b + '/' + encodeURIComponent(key), {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(seg)}).catch(() => null); } catch (e) { /* offline */ } }
      return true;
    },
    valid
  };
  root.TNIntroStore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
