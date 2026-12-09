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
  const made = make(getSetting, store);
  // 7.0.1: the key rows inside the player's AI panel (mountUi(el, {lang})). A key is typed into a password field,
  // cleaned, saved to the same settings as the Accounts page ('<p>_key' first, then '<p>_keys') and the field is
  // emptied; no key text is ever shown, only how many keys there are and whether one is resting.
  const UI = {
    he: {n: '%s מפתחות', one: 'מפתח אחד', none: 'אין מפתח', add: 'הוספה', ph: 'הדביקו מפתח %s', ok: 'נשמר', bad: 'זה לא נראה כמו מפתח %s',
         rest: '%s במנוחה (מכסה)', refused: '%s נדחו', more: 'ניהול מלא: חשבונות ושירותים'},
    en: {n: '%s keys', one: '1 key', none: 'No key', add: 'Add', ph: 'Paste a %s key', ok: 'Saved', bad: 'This does not look like a %s key',
         rest: '%s resting (quota)', refused: '%s refused', more: 'Full management: Accounts & services'},
    ru: {n: 'ключей: %s', one: '1 ключ', none: 'Нет ключа', add: 'Добавить', ph: 'Вставьте ключ %s', ok: 'Сохранено', bad: 'Это не похоже на ключ %s',
         rest: 'на паузе: %s (квота)', refused: 'отклонено: %s', more: 'Полное управление: «Аккаунты и сервисы»'},
  };
  const NAME = {gemini: 'Gemini', claude: 'Claude'};
  function mountUi(box, o) {
    const lang = (o && o.lang) || (TN && TN.lang ? TN.lang() : 'he');
    const L = UI[lang] || UI.he, f = (s, x) => String(s).replace('%s', x);
    const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
    const paint = () => {
      box.textContent = '';
      for (const p of PROVIDERS) {
        const st = made.status(p), n = st.length;
        const row = mk('div', 'pl-aikey');
        const head = mk('div', 'pl-aikey-h');
        head.append(mk('b', '', NAME[p]), mk('span', 'pl-aikey-n' + (n ? '' : ' pl-aikey-0'), n === 0 ? L.none : n === 1 ? L.one : f(L.n, n)));
        const parked = st.filter((x) => x.parked && x.reason !== 'auth').length, refused = st.filter((x) => x.parked && x.reason === 'auth').length;
        if (parked) head.append(mk('span', 'pl-aikey-w', f(L.rest, parked)));
        if (refused) head.append(mk('span', 'pl-aikey-e', f(L.refused, refused)));
        const line = mk('div', 'pl-aikey-in');
        const inp = mk('input', 'pl-aiq');
        inp.type = 'password'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.dir = 'ltr';
        inp.placeholder = f(L.ph, NAME[p]); inp.setAttribute('aria-label', inp.placeholder);
        const btn = mk('button', 'pl-cbtn', L.add); btn.type = 'button';
        const msg = mk('p', 'pl-pmsg');
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const Sv = root.TNServices, clean = Sv && typeof Sv.cleanKey === 'function' ? Sv.cleanKey : (x) => String(x || '').trim();
          const k = clean(inp.value);
          inp.value = '';
          const okShape = Sv && typeof Sv.keyOk === 'function' ? Sv.keyOk(p, k) : k.length >= 20;
          if (!k || k.length < 20) { msg.textContent = f(L.bad, NAME[p]); return; }
          try {
            const S = TN.settings;
            if (!String(S.get(p + '_key', '') || '').trim()) S.set(p + '_key', k);
            else if (splitKeys([S.get(p + '_key', '')].concat(splitKeys(S.get(p + '_keys', '')))).indexOf(k) < 0) S.set(p + '_keys', splitKeys(S.get(p + '_keys', '')).concat([k]).join('\n'));
          } catch (er) { return; }
          paint();
          const m2 = box.querySelectorAll('.pl-aikey .pl-pmsg')[PROVIDERS.indexOf(p)];
          if (m2) m2.textContent = okShape ? L.ok : L.ok + ' · ' + f(L.bad, NAME[p]);
        });
        inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') btn.click(); });
        line.append(inp, btn);
        row.append(head, line, msg);
        box.append(row);
      }
      const more = mk('a', 'pl-aikey-more', L.more); more.href = '#/settings/accounts';
      box.append(more);
    };
    paint();
    return box;
  }
  root.TNAiKeys = Object.freeze(Object.assign({}, made, {mountUi}));
})(typeof globalThis !== 'undefined' ? globalThis : this);
