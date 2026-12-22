'use strict';
// TeleNova V7.0 - airesolve.js: the G6 decision (built-in / found subtitles vs the AI) and the pre-roll gate.
// Pure logic, no DOM, no network: player.js feeds it facts and acts on what it answers. Node tests: t_airesolve.js,
// t_preroll.js.
//
// PUBLIC API (window.TNAiResolve, and module.exports under Node)
//   normLang(code) -> 'he' | 'en' | ... ('iw' -> 'he', 'heb' -> 'he', region dropped, '' when unknown)
//   trackLang(track, scriptOf?) -> the language a track really has: its text when the text says so (scriptOf from
//       srt.js: 'he' | 'ru' | 'en' | 'zh' | 'ja' | 'ko' | 'th' | ''), otherwise its label. track = {lang, label, sample?, kind?}
//   readable(track) -> true when the track is text the AI can start from (not a picture: PGS / VobSub / kind 'image')
//   usable(x, want) -> a subtitle entry that can be the SOURCE of a translation into `want` (replaces the old
//       player.js usable(): an embedded track counts now, when its text can be read: x.fetchVtt / x.vtt / x.srcVtt)
//   decide(facts) -> plan. facts = {want, embedded: [track], given: [entry], found: [entry] | null, aiOn, keys,
//       live, embed}. plan = {mode, search, ai, source, why}
//         mode 'native'  : a built-in track already in `want`  -> show it, no search, the AI stays dormant
//         mode 'given'   : a subtitle in `want` came with the link -> show it, the AI stays dormant
//         mode 'text'    : a readable foreign track / subtitle  -> the AI starts from it now, the search runs in parallel
//         mode 'parallel': nothing built in                    -> the search and the AI warm-up run in parallel
//         mode 'off'     : AI off and nothing to show          -> the search only (search flag) or nothing
//         ai: 'dormant' | 'text' | 'sound' | 'warm' | 'off';  search: bool;  source: the entry the AI reads, or null
//   create(opts) -> G6 state machine {state(), feed(evt, data), on('state', fn) -> off()}
//       states: 'idle' -> 'deciding' -> 'native' | 'given' | 'ai' | 'searching' -> 'found' | 'ai' | 'off'
//       events: 'facts' (decide), 'found' ([entries]: a found subtitle in `want` wins over a warm AI only when
//               the AI is not on screen yet), 'aiReady', 'aiFailed', 'reset'
//   preroll(opts) -> the pre-roll gate. opts = {maxMs (hard cap, default 15000), now() (ms clock), onGo(why)}
//       {begin(), active(), request() -> true when the call was held, update(progress), tick() -> 'wait'|'go',
//        go(why), cancel(), left() -> ms left, stats() -> {requested, released, why}}
//       progress = {ready, pct, etaMs}. onGo runs at most ONCE, and only when play() was asked for while held.
//       'why': 'ready' | 'cap' | 'now' (Play now) | 'noai' (Without AI) | 'cancel'
(function (G) {
  const ALIAS = {iw: 'he', heb: 'he', eng: 'en', rus: 'ru', ara: 'ar', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', ita: 'it', por: 'pt', jpn: 'ja', kor: 'ko', chi: 'zh', zho: 'zh', tur: 'tr', ukr: 'uk', pol: 'pl', dut: 'nl', nld: 'nl', per: 'fa', fas: 'fa', hin: 'hi'};
  const NAMES = {hebrew: 'he', english: 'en', russian: 'ru', arabic: 'ar', french: 'fr', german: 'de', spanish: 'es', italian: 'it', 'עברית': 'he', 'אנגלית': 'en', 'русский': 'ru'};
  function normLang(code) {
    let c = String(code || '').trim().toLowerCase();
    if (!c) return '';
    if (NAMES[c]) return NAMES[c];
    c = c.split(/[-_ ]/)[0];
    if (ALIAS[c]) return ALIAS[c];
    return /^[a-z]{2}$/.test(c) ? c : '';
  }
  function readable(tr) {
    if (!tr) return false;
    if (tr.kind === 'image' || tr.image || /pgs|vobsub|dvd_?sub|hdmv/i.test(String(tr.codec || ''))) return false;
    return true;
  }
  function trackLang(tr, scriptOf) {
    if (!tr) return '';
    const label = normLang(tr.lang) || normLang(tr.label);
    if (tr.sample && typeof scriptOf === 'function') {
      let s = '';
      try { s = scriptOf(String(tr.sample)) || ''; } catch (e) { s = ''; }
      // the script decides he / ru; 'en' only means "latin letters": a latin label (fr, es...) keeps its own name
      // (QA B2: Chinese / Japanese / Korean / Thai text decides as well - a track labelled with the viewer's language that
      // holds Chinese text is a source for the AI, not "already Hebrew")
      if (s === 'he' || s === 'ru' || s === 'zh' || s === 'ja' || s === 'ko' || s === 'th') return s;
      if (s === 'en') return label && label !== 'he' && label !== 'ru' ? label : 'en';
    }
    return label;
  }
  const isAi = (x) => !!(x && (x.ai || x.source === 'subs_ai' || x.source === 'ai_audio' || x.source === 'subsrv'));
  function usable(x, want) {
    if (!x || isAi(x) || !readable(x)) return false;
    const l = normLang(x.realLang || x.lang);   // 11.12.0: the same language decide() uses (a mislabelled track)
    if (l && l === normLang(want)) return false;
    return x.vtt != null || typeof x.fetchVtt === 'function' || typeof x.srcVtt === 'function';
  }
  function decide(f) {
    f = f || {};
    const want = normLang(f.want) || 'he';
    const emb = (f.embedded || []).filter(Boolean), given = (f.given || []).filter(Boolean), found = f.found || null;
    const lang = (x) => normLang(x.realLang || x.lang);
    const aiOk = !!(f.aiOn && f.keys);
    const nat = emb.find((x) => readable(x) && lang(x) === want) || emb.find((x) => !readable(x) && lang(x) === want);
    if (nat) return {mode: 'native', search: false, ai: 'dormant', source: nat, why: 'builtin-' + want};
    const g = given.find((x) => lang(x) === want);
    if (g) return {mode: 'given', search: false, ai: 'dormant', source: g, why: 'given-' + want};
    const fw = (found || []).find((x) => !isAi(x) && lang(x) === want);
    if (fw) return {mode: 'given', search: false, ai: 'dormant', source: fw, why: 'found-' + want};
    // a readable foreign text: English first (the best source for every model), then any language
    const pool = emb.concat(given, found || []).filter((x) => usable(x, want));
    const src = pool.find((x) => lang(x) === 'en') || pool[0] || null;
    if (src && aiOk) return {mode: 'text', search: !found, ai: 'text', source: src, why: 'text-' + (lang(src) || '?')};
    if (aiOk) return {mode: 'parallel', search: !found && !f.live, ai: f.embed ? 'warm' : 'sound', source: null, why: f.embed ? 'embed' : 'sound'};
    return {mode: 'off', search: !found && !f.live, ai: 'off', source: null, why: f.aiOn ? 'nokeys' : 'aioff'};
  }

  function emitter() {
    const subs = [];
    return {on(fn) { subs.push(fn); return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; },
      emit(x) { subs.slice().forEach((fn) => { try { fn(x); } catch (e) { /* a listener's own problem */ } }); }};
  }
  function create(opts) {
    opts = opts || {};
    const ev = emitter();
    let st = {state: 'idle', plan: null, source: null, aiOnScreen: false};
    const set = (patch) => { st = Object.assign({}, st, patch); ev.emit(Object.assign({}, st)); return st; };
    function feed(evt, data) {
      switch (evt) {
        case 'facts': {
          set({state: 'deciding'});
          const plan = decide(Object.assign({}, opts.facts || {}, data || {}));
          const state = plan.mode === 'native' ? 'native' : plan.mode === 'given' ? 'given' : plan.ai !== 'off' ? 'ai' : plan.search ? 'searching' : 'off';
          return set({state, plan, source: plan.source, want: normLang(Object.assign({}, opts.facts || {}, data || {}).want) || 'he'});
        }
        case 'found': {
          const want = normLang(st.want || (opts.facts && opts.facts.want) || (data && data.want) || 'he') || 'he';   // the decided want wins
          const list = Array.isArray(data) ? data : (data && data.list) || [];
          const hit = list.find((x) => !isAi(x) && normLang(x.lang) === want);
          if (hit && !st.aiOnScreen) return set({state: 'found', source: hit});
          if (st.state === 'searching') return set({state: hit ? 'found' : 'off', source: hit || null});
          return st;
        }
        case 'aiReady': return set({state: 'ai', aiOnScreen: true});
        case 'aiFailed': return set({state: st.source && !isAi(st.source) && st.state === 'found' ? 'found' : 'off', aiOnScreen: false});
        case 'reset': return set({state: 'idle', plan: null, source: null, aiOnScreen: false});
        default: return st;
      }
    }
    return {state: () => Object.assign({}, st), feed, on: (evt, fn) => (evt === 'state' ? ev.on(fn) : () => {})};
  }

  // the pre-roll gate: holds play() while the AI prepares the first minutes; 15 s is a hard cap, never a target
  function preroll(opts) {
    opts = opts || {};
    const maxMs = Math.max(0, Number(opts.maxMs) > 0 ? Number(opts.maxMs) : 15000);
    const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    let t0 = 0, on = false, requested = false, released = false, why = '', last = {ready: false, pct: 0};
    function go(w) {
      if (released) return false;
      const was = on;
      on = false; released = true; why = w || 'ready';
      if (was && requested && typeof opts.onGo === 'function') { try { opts.onGo(why); } catch (e) { /* the player's own problem */ } }
      return true;
    }
    return {
      begin() { if (released || on) return; on = true; t0 = now(); },
      active: () => on,
      request() { if (!on) return false; requested = true; return true; },
      update(p) {
        if (!p) return;
        last = {ready: !!p.ready, pct: Math.max(0, Math.min(100, Number(p.pct) || 0)), etaMs: Number(p.etaMs) || 0};
        if (on && (last.ready || last.pct >= 100)) go('ready');
      },
      tick() { if (!on) return 'go'; if (now() - t0 >= maxMs) { go('cap'); return 'go'; } return 'wait'; },
      go,
      cancel() { if (!on) return; on = false; released = true; why = 'cancel'; },
      left: () => (on ? Math.max(0, maxMs - (now() - t0)) : 0),
      progress: () => Object.assign({}, last),
      stats: () => ({requested, released, why}),
    };
  }

  const api = {normLang, trackLang, readable, usable, decide, create, preroll};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else G.TNAiResolve = api;
})(typeof self !== 'undefined' ? self : globalThis);
