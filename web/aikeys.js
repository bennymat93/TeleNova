'use strict';
// 7.0 (addendum Q): several API keys per AI provider, and their rotation / park state.
//
// PUBLIC API  window.TNAiKeys (Node: module.exports = {make, fp, splitKeys, PROVIDERS})
//   providers()                    -> ['gemini', 'claude']
//   count(provider)                -> number of distinct keys (the main key + the extra list)
//   has(provider)                  -> count > 0
//   pick(provider, model?)         -> {id, key} | null   the first key not parked for (provider, model); the ONLY
//                                     call that returns a key; `id` is a non-secret fingerprint ('gemini#1a2b3c')
//   park(id, ms, model?, reason?)  -> parks that key (for that model, or for every model) for ms (429 retry-after,
//                                     quota); reason is a short code ('429', 'quota', 'auth'), never text of a reply
//   good(id, model?)               -> clears the park / fail count of that key after a good answer
//   bad(id)                        -> a refused key (401/403): parked 6 h for every model
//   nextWait(provider, model?)     -> ms until the first parked key returns (0 = one is free now)
//   status(provider)               -> [{id, parked: bool, until, model, reason, fails}] (no key text)
//   on(fn)                         -> fn({provider, id, state: 'park'|'good'|'bad'}) on every change; returns off()
//   reset()                        -> forget every park (tests, "try again" in the UI)
//
// Where the keys live (exactly like the existing keys, services.js / twins.js): TN.settings 'gemini_key' /
// 'claude_key' (the main key, unchanged) + 'gemini_keys' / 'claude_keys' (extra keys, newline text). They sync as
// the main keys do (twins rows, never in .tncfg); they are never put in the translation library, Drive appdata or a
// log. This module keeps no copy of a key: it reads the settings on each pick. The park state (fingerprints only)
// stays on this device (raw localStorage 'tn_ai_park', not a TN setting, so it never enters sync).
(function (root) {
  const PROVIDERS = Object.freeze(['gemini', 'claude']);
  const MAX_KEYS = 12, BAD_MS = 6 * 3600e3;
  // a 32-bit FNV-1a hash -> 6 hex: enough to tell keys apart, says nothing about the key
  function fp(provider, key) {
    let h = 0x811c9dc5;
    const s = String(key);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return provider + '#' + ('00000' + (h >>> 8).toString(16)).slice(-6);
  }
  // newline / comma / space separated text (or an array) -> distinct trimmed keys
  function splitKeys(v) {
    const arr = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[\s,;]+/);
    const out = [];
    for (const k of arr) { const s = String(k == null ? '' : k).trim(); if (s.length >= 20 && out.indexOf(s) < 0) out.push(s); }
    return out.slice(0, MAX_KEYS);
  }
  // make(getSetting, store, now): getSetting(name) -> value; store {get(), set(obj)} for the park state
  function make(getSetting, store, now) {
    now = now || (() => Date.now());
    const subs = [];
    let park = {};                                  // fingerprint -> {until, model, reason, fails}
    try { const p = store && store.get(); if (p && typeof p === 'object') park = p; } catch (e) {}
    const save = () => { try { if (store) store.set(park); } catch (e) {} };
    const emit = (ev) => { for (const f of subs.slice()) { try { f(ev); } catch (e) {} } };
    const keys = (provider) => {
      if (PROVIDERS.indexOf(provider) < 0) return [];
      return splitKeys([String(getSetting(provider + '_key') || '')].concat(splitKeys(getSetting(provider + '_keys'))));
    };
    const parkedFor = (id, model) => {
      const p = park[id];
      if (!p) return 0;
      if (p.until <= now()) return 0;
      if (p.model && model && p.model !== model) return 0;
      return p.until;
    };
    const provOf = (id) => String(id).split('#')[0];
    const api = {
      providers: () => PROVIDERS.slice(),
      count: (provider) => keys(provider).length,
      has: (provider) => keys(provider).length > 0,
      pick(provider, model) {
        for (const k of keys(provider)) {
          const id = fp(provider, k);
          if (!parkedFor(id, model)) return {id, key: k, toJSON: () => ({id})};   // a logged pick shows the id only
        }
        return null;
      },
      park(id, ms, model, reason) {
        if (!id) return;
        const old = park[id] || {};
        park[id] = {until: now() + Math.max(1000, Number(ms) || 60000), model: model || '', reason: String(reason || '').slice(0, 16), fails: (old.fails || 0) + 1};
        save(); emit({provider: provOf(id), id, state: 'park'});
      },
      good(id) {
        if (!id || !park[id]) return;
        delete park[id]; save(); emit({provider: provOf(id), id, state: 'good'});
      },
      bad(id) {
        if (!id) return;
        park[id] = {until: now() + BAD_MS, model: '', reason: 'auth', fails: ((park[id] || {}).fails || 0) + 1};
        save(); emit({provider: provOf(id), id, state: 'bad'});
      },
      nextWait(provider, model) {
        const ks = keys(provider);
        if (!ks.length) return Infinity;
        let min = Infinity;
        for (const k of ks) {
          const u = parkedFor(fp(provider, k), model);
          if (!u) return 0;
          min = Math.min(min, u - now());
        }
        return min;
      },
      status(provider) {
        return keys(provider).map((k) => {
          const id = fp(provider, k), p = park[id] || {}, u = parkedFor(id, '');
          return {id, parked: !!u, until: u || 0, model: p.model || '', reason: u ? p.reason || '' : '', fails: p.fails || 0};
        });
      },
      on(fn) { subs.push(fn); return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; },
      reset() { park = {}; save(); },
      toJSON: () => ({providers: PROVIDERS.slice()}),
    };
    return Object.freeze(api);
  }
  const lib = {make, fp, splitKeys, PROVIDERS, MAX_KEYS};
  if (typeof module === 'object' && module.exports) { module.exports = lib; return; }
  const TN = root.TN;
  const getSetting = (k) => { try { return TN && TN.settings ? TN.settings.get(k, '') : ''; } catch (e) { return ''; } };
  const store = {
    get() { try { return JSON.parse(localStorage.getItem('tn_ai_park') || '{}'); } catch (e) { return {}; } },
    set(o) { try { localStorage.setItem('tn_ai_park', JSON.stringify(o)); } catch (e) {} },
  };
  root.TNAiKeys = make(getSetting, store);
})(typeof globalThis !== 'undefined' ? globalThis : this);
