'use strict';
// TeleNova web, V7.1 (HANDOFF 4ז): AI search engine - self.TNFind (also TN.provider('aisearch'); require()-able in node).
// Modes: text (the old hub search, untouched), desc, actor, image, clip (link or file), quote, audio, similar, mood, now.
// Every title the AI names is checked against TMDb (or, with no TMDb key, Cinemeta): a title that does not exist is
// never shown. Results (never the files) are cached 7 days in TNAiCache. ES2019 only.
// Contract (design_aisearch §1):
//   MODES, modesFor(box), available(mode), classify(text), parseClipLink(url), stash(file) / unstash(id) / dropStash(id)
//   run({mode, q, id, scope, strong, signal, onStage}) -> {items, chips, note, used, cached, person?}
//   errors carry .code: nokey | nogem | notmdb | bad_file | too_big | fmt | lost | link_bad | link_private | offline | aborted | none
//   score / verify / norm / sim / parseJson / validate / PROMPTS exported for the tests and the Kodi twin (aisearch.py).
// Hard rules: no private social APIs (public oEmbed only, Instagram/Facebook only through the owner's Worker route),
// no face identification (the prompts forbid naming a person from a face), keys never logged.
(function (G, factory) {
  const F = factory(G);
  if (typeof module === 'object' && module.exports) module.exports = F;
  G.TNFind = F;
  F._register();
})(typeof self !== 'undefined' ? self : globalThis, function (G) {
  const MODES = ['text', 'desc', 'actor', 'image', 'clip', 'quote', 'audio', 'similar', 'mood', 'now'];
  const FILE_MODES = ['image', 'clip', 'audio'];
  const BOX_MODES = {
    top: MODES, hub: MODES,
    catalog: ['text', 'desc', 'actor', 'image', 'clip', 'quote', 'audio', 'similar', 'mood'],
    telegram: ['text', 'desc', 'actor', 'image', 'clip', 'quote'],
    youtube: ['text', 'desc'],
    radio: ['text'], topics: ['text'], srcedit: ['text'],
  };
  const PROMPT_VER = 'find1';
  const TTL = 7 * 24 * 3600 * 1000;
  const SHOW_MIN = 0.35, HI = 0.7;
  // PROMPTS-BEGIN (strict JSON: the Kodi twin aisearch.py holds a byte-identical copy, src/qa/t_aisearch.py compares)
  const PROMPTS = {
    "rules": "You identify real, released films and TV series. Never invent a title: return fewer candidates, or none, rather than guess. Answer with JSON only, no prose and no code fences, in exactly this shape: {\"candidates\":[{\"title\":\"\",\"original_title\":\"\",\"year\":null,\"type\":\"movie\",\"season\":null,\"episode\":null,\"evidence\":\"\",\"conf\":0.5}],\"clarify\":[]}. type is movie or tv. year is the first release year or null. conf is 0 to 1. evidence is one short line in the answer language. At most 10 candidates, best first. clarify holds up to 3 short follow-up questions when the input is too vague.",
    "desc": "The user describes a film or series from memory (plot, scene, characters, place, era). Name the titles it most likely is.",
    "quote": "The user gives a line of dialogue, maybe misremembered or translated. Name the film or series where this line is said.",
    "image": "The image is a still, a screenshot, a poster or a photo of a screen. Identify the film or series from visible context only: on-screen text, titles, logos, captions, set, costume, props and the scene. Never identify or name a real person from their face, and do not name any person who is visible. If it is a series and the scene suggests it, add season and episode.",
    "clip": "The input is a short video clip (frames, sound, or a link) and any caption that came with it. Identify the film or series it is taken from, using visible text, logos, the scene, dialogue and music. Never identify or name a real person from their face.",
    "audio": "The audio is dialogue, a theme tune, a song or someone humming. Identify the film or series it comes from.",
    "actor": "Write the most likely English spelling of this actor's or actress's name as used on TMDb. Answer with JSON only: {\"name\":\"\"}.",
    "mood": "Turn the user's wish into discover filters. Answer with JSON only: {\"type\":\"movie\",\"with_genres\":[],\"without_genres\":[],\"runtime_lte\":null,\"year_gte\":null,\"year_lte\":null,\"vote_average_gte\":null,\"original_language\":null}. Genres are English TMDb genre names. type is movie or tv. original_language is an ISO 639-1 code or null."
  };
  // PROMPTS-END
  const LANG_NAME = {he: 'Hebrew', en: 'English', ru: 'Russian'};
  const SCHEMA = {type: 'OBJECT', properties: {
    candidates: {type: 'ARRAY', items: {type: 'OBJECT', properties: {
      title: {type: 'STRING'}, original_title: {type: 'STRING'}, year: {type: 'INTEGER', nullable: true},
      type: {type: 'STRING', enum: ['movie', 'tv']}, season: {type: 'INTEGER', nullable: true}, episode: {type: 'INTEGER', nullable: true},
      evidence: {type: 'STRING'}, conf: {type: 'NUMBER'}}, required: ['title', 'type', 'conf']}},
    clarify: {type: 'ARRAY', items: {type: 'STRING'}}}, required: ['candidates']};

  const F = {MODES, FILE_MODES, BOX_MODES, PROMPTS, PROMPT_VER, SCHEMA, SHOW_MIN, HI, TTL};
  // ------------------------------------------------------------ environment (overridable by the tests)
  F._env = {};
  const TN = () => F._env.TN || G.TN || null;
  const sleep = (ms) => (F._env.sleep ? F._env.sleep(ms) : new Promise((r) => setTimeout(r, ms)));
  const now = () => (F._env.now ? F._env.now() : Date.now());
  async function getAI() {
    if (F._env.AI) return F._env.AI;
    if (G.TNAI) return G.TNAI;
    const T = TN();
    if (T && typeof T.loadAi === 'function') { try { return (await T.loadAi()) || G.TNAI || null; } catch (e) { return null; } }
    return null;
  }
  async function getImg() {
    if (F._env.Img) return F._env.Img;
    if (G.TNImg) return G.TNImg;
    const T = TN();
    if (T && T.loadScript) { try { await T.loadScript('imgnorm.js'); } catch (e) { /* below */ } }
    if (!G.TNImg) throw err('fmt');
    return G.TNImg;
  }
  async function getCat() {
    if (F._env.cat) return F._env.cat;
    const T = TN();
    if (T && T.provider) { try { return await T.provider('catalog'); } catch (e) { return null; } }
    return null;
  }
  const lang = () => { const T = TN(); try { return (T && T.lang && T.lang()) || 'he'; } catch (e) { return 'he'; } };
  const hasTmdb = () => { const T = TN(); try { return !!(T && T.hasTmdbKey && T.hasTmdbKey()); } catch (e) { return false; } };
  const inApp = () => /TeleNovaApp\//.test(String((G.navigator && G.navigator.userAgent) || ''));
  function err(code, extra) { const e = new Error('find: ' + code); e.code = code; return Object.assign(e, extra || {}); }
  F.err = err;
  const aborted = (signal) => { if (signal && signal.aborted) throw err('aborted'); };

  // ------------------------------------------------------------ text helpers
  // hub.js words() rule: NFKD, niqqud / accents / geresh removed, lower case (escaped ranges: hub.js's literal range
  // U+0300..U+0591 also swallowed Cyrillic and Greek letters)
  const words = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f\u0591-\u05c7'\u05f3\u05f4\u2019]/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const norm = (s) => words(s).join(' ');
  F.norm = norm;
  function grams(s) {
    const t = ' ' + norm(s) + ' ', out = new Set();
    if (t.trim().length === 0) return out;
    const a = Array.from(t);
    for (let i = 0; i + 3 <= a.length; i++) out.add(a.slice(i, i + 3).join(''));
    if (!out.size) out.add(t);
    return out;
  }
  function sim1(a, b) {
    const na = norm(a), nb = norm(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    const A = grams(a), B = grams(b);
    let inter = 0;
    A.forEach((g) => { if (B.has(g)) inter++; });
    return inter / (A.size + B.size - inter || 1);
  }
  // the best match of any name of the candidate against any name of the hit
  F.sim = function (cNames, hNames) {
    let best = 0;
    for (const a of [].concat(cNames).filter(Boolean)) for (const b of [].concat(hNames).filter(Boolean)) best = Math.max(best, sim1(a, b));
    return best;
  };
  // a sequel number the AI made up ("The Martian 2") never matches the real title: the numbers must agree
  const nums = (s) => words(s).filter((w) => /^\d+$/.test(w) && !/^(19|20)\d\d$/.test(w)).join(',');
  F.numsAgree = (cNames, hNames) => [].concat(hNames).filter(Boolean).some((h) => [].concat(cNames).filter(Boolean).some((c) => nums(c) === nums(h)));

  F.classify = function (text) {
    const s = String(text || '').trim();
    if (!s) return {mode: 'text', conf: 0};
    if (/^https?:\/\/\S+$/i.test(s) || /^(www\.)?[a-z0-9-]+\.[a-z]{2,}\/\S*$/i.test(s)) return F.parseClipLink(s) ? {mode: 'clip', conf: 0.9} : {mode: 'text', conf: 0.3};
    if (/^["“”«»„'׳״].{3,}["“”«»„'׳״]$/.test(s)) return {mode: 'quote', conf: 0.7};
    if (words(s).length >= 6) return {mode: 'desc', conf: 0.6};
    return {mode: 'text', conf: 0.5};
  };

  // ------------------------------------------------------------ links (public forms only)
  const MEDIA_EXT = /\.(mp4|m4v|mov|webm|mkv|avi|mpe?g|3gp|ogv|mp3|m4a|aac|ogg|opus|wav|flac)(\?|#|$)/i;
  F.parseClipLink = function (url) {
    let s = String(url || '').trim();
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) { if (/^(www\.|m\.|vm\.|vt\.)?[a-z0-9-]+(\.[a-z0-9-]+)+\//i.test(s)) s = 'https://' + s; else return null; }
    let u;
    try { u = new URL(s); } catch (e) { return null; }
    const h = u.hostname.toLowerCase().replace(/^(www\.|m\.|mobile\.)/, ''), p = u.pathname;
    let m;
    const yt = (id) => (id && /^[\w-]{11}$/.test(id) ? {net: 'youtube', id, canon: 'https://www.youtube.com/watch?v=' + id} : null);
    if (h === 'youtube.com' || h === 'music.youtube.com' || h === 'youtube-nocookie.com') {
      if (p === '/watch') return yt(u.searchParams.get('v'));
      if ((m = /^\/(shorts|embed|live|v)\/([\w-]{11})/.exec(p))) return yt(m[2]);
      return null;
    }
    if (h === 'youtu.be') return yt(p.slice(1, 12));
    if (h === 'tiktok.com' || h === 'vm.tiktok.com' || h === 'vt.tiktok.com') {
      if ((m = /^\/@[^/]+\/(video|photo)\/(\d+)/.exec(p))) return {net: 'tiktok', id: m[2], canon: 'https://www.tiktok.com' + m[0]};
      if ((m = /^\/v\/(\d+)/.exec(p))) return {net: 'tiktok', id: m[1], canon: 'https://www.tiktok.com/video/' + m[1]};
      if (h !== 'tiktok.com' && (m = /^\/([\w-]{5,})\/?$/.exec(p))) return {net: 'tiktok', id: m[1], canon: 'https://' + h + '/' + m[1] + '/'};
      if ((m = /^\/t\/([\w-]{5,})/.exec(p))) return {net: 'tiktok', id: m[1], canon: 'https://www.tiktok.com/t/' + m[1] + '/'};
      return null;
    }
    if (h === 'instagram.com') {
      if ((m = /^\/(?:[\w.]+\/)?(reels?|p|tv)\/([\w-]+)/.exec(p))) return {net: 'instagram', id: m[2], canon: 'https://www.instagram.com/' + (m[1] === 'reels' ? 'reel' : m[1]) + '/' + m[2] + '/'};
      return null;
    }
    if (h === 'facebook.com' || h === 'fb.watch' || h === 'fb.com') {
      if (h === 'fb.watch' && (m = /^\/([\w-]+)/.exec(p))) return {net: 'facebook', id: m[1], canon: 'https://fb.watch/' + m[1] + '/'};
      if (p === '/watch' || p === '/watch/') { const v = u.searchParams.get('v'); return v ? {net: 'facebook', id: v, canon: 'https://www.facebook.com/watch/?v=' + v} : null; }
      if ((m = /^\/(?:[\w.-]+\/)?(videos|reel)\/(?:[\w.-]+\/)?(\d+)/.exec(p))) return {net: 'facebook', id: m[2], canon: 'https://www.facebook.com' + m[0] + '/'};
      if ((m = /^\/share\/[vr]\/([\w-]+)/.exec(p))) return {net: 'facebook', id: m[1], canon: 'https://www.facebook.com' + m[0] + '/'};
      return null;
    }
    if (h === 'x.com' || h === 'twitter.com') {
      if ((m = /^\/([\w]+)\/status(?:es)?\/(\d+)/.exec(p))) return {net: 'x', id: m[2], canon: 'https://twitter.com/' + m[1] + '/status/' + m[2]};
      return null;
    }
    if (h === 'vimeo.com' || h === 'player.vimeo.com') {
      if ((m = /^\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{5,})/.exec(p))) return {net: 'vimeo', id: m[1], canon: 'https://vimeo.com/' + m[1]};
      return null;
    }
    if (h === 'dailymotion.com' || h === 'dai.ly') {
      if (h === 'dai.ly' && (m = /^\/([a-z0-9]+)/i.exec(p))) return {net: 'dailymotion', id: m[1], canon: 'https://www.dailymotion.com/video/' + m[1]};
      if ((m = /^\/(?:embed\/)?video\/([a-z0-9]+)/i.exec(p))) return {net: 'dailymotion', id: m[1], canon: 'https://www.dailymotion.com/video/' + m[1]};
      return null;
    }
    if (MEDIA_EXT.test(p)) return {net: 'file', id: '', canon: u.href};
    return null;
  };
  F.isSocial = (s) => { const c = F.parseClipLink(s); return !!(c && c.net !== 'file'); };

  // ------------------------------------------------------------ boxes and availability
  F.modesFor = (box) => (BOX_MODES[box] || BOX_MODES.hub).slice();
  F.available = function (mode, keys) {
    const k = keys || F._keys();
    const online = !(G.navigator && G.navigator.onLine === false);
    if (!online && mode !== 'text') return {ok: false, why: 'offline'};
    if (mode === 'actor' || mode === 'similar' || mode === 'mood') return hasTmdb() || F._env.tmdbOn ? {ok: true, why: ''} : {ok: false, why: 'notmdb'};
    if (mode === 'image' || mode === 'clip') return k.any ? {ok: true, why: ''} : {ok: false, why: 'nokey'};
    if (mode === 'audio') return k.gemini ? {ok: true, why: ''} : {ok: false, why: 'nogem'};
    return {ok: true, why: ''};
  };
  F._keys = function () {
    const AI = F._env.AI || G.TNAI;
    try { return AI && AI.keys ? AI.keys() : {gemini: '', claude: '', any: false}; } catch (e) { return {gemini: '', claude: '', any: false}; }
  };
  F.micOk = () => !inApp() && !!(G.navigator && G.navigator.mediaDevices && G.navigator.mediaDevices.getUserMedia && G.MediaRecorder);

  // ------------------------------------------------------------ the file stash (memory only, 3 files, LRU)
  const STASH = new Map();
  let sn = 0;
  F.stash = function (file) {
    const id = 'f' + (++sn).toString(36) + Math.random().toString(36).slice(2, 6);
    STASH.set(id, {file, prep: null});
    while (STASH.size > 3) STASH.delete(STASH.keys().next().value);
    return id;
  };
  F.unstash = (id) => { const v = STASH.get(String(id || '')); if (!v) return null; STASH.delete(id); STASH.set(id, v); return v.file; };
  F.stashPrep = (id, prep) => { const v = STASH.get(String(id || '')); if (v && prep !== undefined) v.prep = prep; return v ? v.prep : null; };
  F.dropStash = (id) => STASH.delete(String(id || ''));

  // ------------------------------------------------------------ cache (results only)
  function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); }
  F.hash = async function (s) {
    s = String(s || '');
    const sub = G.crypto && G.crypto.subtle;
    if (sub && G.TextEncoder) {
      try {
        const d = new Uint8Array(await sub.digest('SHA-256', new G.TextEncoder().encode(s)));
        return Array.from(d.slice(0, 12)).map((b) => ('0' + b.toString(16)).slice(-2)).join('');
      } catch (e) { /* insecure context */ }
    }
    return fnv(s) + fnv(s.split('').reverse().join('')) + s.length.toString(36);
  };
  const cacheApi = () => F._env.cache || G.TNAiCache || null;
  F.cacheGet = async function (key) {
    const C = cacheApi();
    if (!C || !C.getBlob) return null;
    try {
      const got = await C.getBlob(key);
      const v = got && got[0] ? JSON.parse(got[0]) : null;
      if (!v || !v.t || now() - v.t > TTL) return null;
      return v.v;
    } catch (e) { return null; }
  };
  F.cachePut = async function (key, v) {
    const C = cacheApi();
    if (!C || !C.putBlob) return;
    try { await C.putBlob(key, [JSON.stringify({t: now(), v})]); } catch (e) { /* the cache is optional */ }
  };

  // ------------------------------------------------------------ AI calls
  F.parseJson = function (text) {
    let s = String(text || '').trim();
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  };
  // shape only (design C4): a TMDb miss must never park a model
  F.validate = function (text) {
    const j = F.parseJson(text);
    if (!j || !Array.isArray(j.candidates) || j.candidates.length > 12) return false;
    if (!j.candidates.every((c) => c && typeof c.title === 'string' && c.title.trim())) return false;
    return j;
  };
  function cleanCands(list, by) {
    return (list || []).slice(0, 12).map((c) => ({
      title: String(c.title || '').trim(), original_title: String(c.original_title || '').trim(),
      year: Number.isFinite(Number(c.year)) && Number(c.year) > 1880 ? Math.round(Number(c.year)) : null,
      type: c.type === 'tv' ? 'tv' : 'movie', season: Number(c.season) > 0 ? Math.round(Number(c.season)) : null,
      episode: Number(c.episode) > 0 ? Math.round(Number(c.episode)) : null, evidence: String(c.evidence || '').slice(0, 200),
      conf: Math.max(0, Math.min(1, Number(c.conf) || 0)), by: [by]})).filter((c) => c.title);
  }
  F.cleanCands = cleanCands;
  // the user message: the mode's task, then the input, then the answer language
  F.userText = (mode, q) => PROMPTS[mode] + '\n\nAnswer language for evidence: ' + (LANG_NAME[lang()] || 'English') + '\n\nInput:\n' + String(q || '').slice(0, 2000);
  const hasClaudeContent = (AI) => { try { const b = AI.claudeBody({content: [{type: 'text', text: 'x'}]}); return Array.isArray(b.messages[0].content); } catch (e) { return false; } };
  // o: {mode, q, parts (Gemini media parts), content (Claude blocks), cands, after, strong, signal, timeout}
  async function ask(AI, o) {
    const user = F.userText(o.mode, o.q);
    const call = {system: PROMPTS.rules, user, json: true, schema: SCHEMA, maxTokens: 1500, signal: o.signal, timeout: o.timeout,
      parts: o.parts ? o.parts.concat([{text: user}]) : undefined,
      content: o.content ? o.content.concat([{type: 'text', text: user}]) : undefined};
    let cands = o.cands;
    if (o.content === null) cands = cands.filter((c) => c.provider !== 'claude');           // media Claude cannot take
    if (o.content && !hasClaudeContent(AI)) cands = cands.filter((c) => c.provider !== 'claude');   // ai.js hook missing
    if (!cands.length) throw err(o.parts ? 'nogem' : 'nokey');
    if (o.strong && cands.length > 1) {
      // both answers, merged (agreement raises the score)
      const two = [cands[0], cands.find((c) => c.provider !== cands[0].provider) || cands[1]];
      const res = await Promise.all(two.map((c) => AI.hedge([c], call, F.validate, {}).catch(() => null)));
      const ok = res.filter(Boolean);
      if (!ok.length) throw err('none');
      let all = [], clar = [];
      ok.forEach((r) => { all = all.concat(cleanCands(r.value.candidates, r.provider)); clar = clar.concat(r.value.clarify || []); });
      return {cands: all, clarify: clar, used: {provider: ok.map((r) => r.provider).join('+'), model: ok.map((r) => r.model).join('+')}, models: ok.length};
    }
    const r = await AI.hedge(cands, call, F.validate, {after: o.after == null ? 0 : o.after});
    return {cands: cleanCands(r.value.candidates, r.provider), clarify: r.value.clarify || [], used: {provider: r.provider, model: r.model}, models: 1};
  }
  F._ask = ask;
  // 7.0.3: fn(signal) gets its own signal, linked to the page's; the timeout ABORTS the AI calls (no paid call keeps running)
  const withTimeout = (fn, ms, signal) => new Promise((res, rej) => {
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const stop = () => { if (ac) { try { ac.abort(); } catch (e) { /* */ } } };
    const onAbort = () => { clearTimeout(t); stop(); rej(err('aborted')); };
    const t = setTimeout(() => { stop(); rej(err('timeout')); }, ms);
    if (signal) { if (signal.aborted) return onAbort(); signal.addEventListener('abort', onAbort, {once: true}); }
    const done = () => { clearTimeout(t); if (signal) signal.removeEventListener('abort', onAbort); };
    let p;
    try { p = Promise.resolve(fn(ac ? ac.signal : signal)); } catch (e) { p = Promise.reject(e); }
    p.then((v) => { done(); res(v); }, (e) => { done(); rej(e); });
  });
  F._withTimeout = withTimeout;

  // ------------------------------------------------------------ TMDb / Cinemeta checking
  async function tmdbGet(path, params, signal, st) {
    aborted(signal);
    const T = F._env.tmdb ? {tmdb: F._env.tmdb} : TN();
    for (let i = 0; i < 2; i++) {
      try { return await T.tmdb(path, params); } catch (e) {
        if (e && (e.code === 'need-key' || e.status === 401)) { if (st) st.dead = true; throw err('notmdb'); }
        if (e && e.status === 429 && i === 0) { await sleep(1000); continue; }
        throw e;
      }
    }
    return null;
  }
  F._tmdbGet = tmdbGet;
  const yearOf = (r) => { const y = parseInt(String(r.release_date || r.first_air_date || r.year || '').slice(0, 4), 10); return y > 1800 ? y : null; };
  const nameOf = (r) => r.title || r.name || '';
  const origOf = (r) => r.original_title || r.original_name || '';
  // design §6
  F.score = function (c, hit, o) {
    o = o || {};
    const sim = F.sim([c.title, c.original_title], [nameOf(hit), origOf(hit)]);
    const hy = yearOf(hit), d = c.year && hy ? Math.abs(c.year - hy) : null;
    const yr = c.year ? (d === 0 ? 1 : d === 1 ? 0.6 : 0) : 0.5;
    const conf = Math.max(0, Math.min(1, Number(c.conf) || 0));
    const pop = Math.min(1, Math.log10((Number(hit.vote_count) || 0) + 1) / 4);
    if (o.single) return (0.40 * sim + 0.15 * yr + 0.25 * conf + 0.10 * pop) / 0.9;
    const agree = o.agree ? 1 : 0;
    return 0.40 * sim + 0.15 * yr + 0.25 * conf + 0.10 * pop + 0.10 * agree;
  };
  const MIN_SIM = 0.5;
  function pickHit(c, rows) {
    let best = null, bs = 0;
    for (const r of (rows || []).slice(0, 8)) {
      const names = [nameOf(r), origOf(r)];
      const s = F.sim([c.title, c.original_title], names);
      if (s < MIN_SIM || !F.numsAgree([c.title, c.original_title].filter(Boolean), names.filter(Boolean))) continue;
      const hy = yearOf(r);
      if (c.year && hy && Math.abs(c.year - hy) > 2 && s < 0.95) continue;
      const v = s + (c.year && hy && Math.abs(c.year - hy) <= 1 ? 0.2 : 0) + Math.min(0.1, (Number(r.vote_count) || 0) / 1e5);
      if (v > bs) { bs = v; best = r; }
    }
    return best;
  }
  F.pickHit = pickHit;
  async function matchTmdb(c, type, signal, st) {
    const yk = type === 'tv' ? 'first_air_date_year' : 'year';
    const tries = [];
    if (c.year) tries.push([c.title, {[yk]: c.year}]);
    tries.push([c.title, {}]);
    if (c.original_title && norm(c.original_title) !== norm(c.title)) tries.push([c.original_title, {}]);
    for (const [q, extra] of tries) {
      const d = await tmdbGet('/search/' + type, Object.assign({query: q}, extra), signal, st);
      const hit = pickHit(c, (d && d.results) || []);
      if (hit) return hit;
    }
    return null;
  }
  async function matchCine(c, type, signal) {
    const cat = await getCat();
    if (!cat || !cat.cineSearch) return null;
    aborted(signal);
    let rows = [];
    try { rows = await cat.cineSearch(type, c.title); } catch (e) { rows = []; }
    if (c.year) rows = rows.filter((r) => { const y = yearOf(r); return !y || Math.abs(y - c.year) <= 1; });
    const hit = pickHit(c, rows);
    return hit ? Object.assign({}, hit, {cine: true}) : null;
  }
  // -> Result[] sorted by score; only matched ids (a hallucinated title cannot appear)
  F.verify = async function (cands, o) {
    o = o || {};
    const st = {dead: !hasTmdb() && !F._env.tmdbOn};
    const single = (o.models || 1) < 2;
    const out = new Map();
    let i = 0;
    const T = TN();
    const img = (r) => (r.cine ? r.poster || '' : r.poster_path ? (T && T.tmdbImg ? T.tmdbImg(r.poster_path, 'w342') : 'https://image.tmdb.org/t/p/w342' + r.poster_path) : '');
    const work = async () => {
      while (i < cands.length) {
        const c = cands[i++];
        const type = o.scope === 'movie' || o.scope === 'tv' ? o.scope : c.type;
        let hit = null;
        try {
          if (!st.dead) hit = await matchTmdb(c, type, o.signal, st);
        } catch (e) { if (e && e.code === 'aborted') throw e; if (!st.dead) continue; }
        if (!hit && st.dead) hit = await matchCine(c, type, o.signal);
        if (!hit) continue;
        const key = type + ':' + hit.id;
        const prev = out.get(key);
        const by = new Set([].concat(c.by || [], prev ? prev.by : []));
        const sc = F.score(c, hit, {single, agree: by.size > 1});
        const textOnly = by.size === 1 && by.has('text');   // 7.0.3: the plain-text fallback compares a row with itself
        if (prev && prev.score >= sc) { prev.by = Array.from(by); continue; }
        out.set(key, {media: type, id: hit.id, imdb: hit.imdb || (hit.cine ? hit.id : undefined), title: nameOf(hit) || c.title, year: yearOf(hit),
          poster: img(hit), score: Math.round(sc * 1000) / 1000, band: sc >= HI && !textOnly ? 'hi' : 'mid', why: c.evidence || '',
          season: type === 'tv' && c.type === 'tv' ? c.season || undefined : undefined, episode: type === 'tv' && c.type === 'tv' ? c.episode || undefined : undefined, src: hit.cine ? 'cinemeta' : 'tmdb', overview: String(hit.overview || '').slice(0, 300),
          vote_count: hit.vote_count || 0, by: Array.from(by)});
      }
    };
    await Promise.all(Array.from({length: Math.min(6, cands.length)}, work));
    aborted(o.signal);
    return Array.from(out.values()).sort((a, b) => b.score - a.score);
  };
  F.attachOpen = function (items) {
    return (items || []).map((it) => Object.assign(it, {open: () => {
      const T = TN();
      if (!T) return;
      if (it.media === 'person') return T.go('#/find/' + new URLSearchParams({m: 'actor', q: it.title, pid: String(it.id)}));
      if (it.src === 'cinemeta') return getCat().then((c) => c && c.openCine ? c.openCine({id: it.id, imdb: it.id, cine: true, media_type: it.media, title: it.title}) : null);
      if (it.media === 'tv' && it.season && it.episode && it.epOk && T.go) return T.go('#/catalog/' + new URLSearchParams({m: 'tv', v: 'episodes', id: String(it.id), s: String(it.season)}));
      return T.openTitle(it.media, it.id);
    }}));
  };
  // ambiguity chips (design §6): decade / movie-or-series, plus the model's clarify questions
  F.chipsFor = function (items, clarify, q) {
    const out = [];
    const top = items[0];
    if (top && top.score < HI && items.filter((x) => top.score - x.score <= 0.1).length >= 3) {
      const media = new Set(items.map((x) => x.media));
      if (media.has('movie') && media.has('tv')) out.push({kind: 'scope', label: 'movie', v: 'movie'}, {kind: 'scope', label: 'tv', v: 'tv'});
      const dec = Array.from(new Set(items.map((x) => (x.year ? Math.floor(x.year / 10) * 10 : 0)).filter(Boolean))).sort();
      if (dec.length > 1) dec.slice(0, 4).forEach((d) => out.push({kind: 'decade', label: d + 's', v: d}));
    }
    (clarify || []).slice(0, 3).forEach((c) => { const s = String(c || '').trim(); if (s) out.push({kind: 'ask', label: s, q: (q ? q + ' ' : '') + s}); });
    return out;
  };
  // series hit with a scene: rank the season's episodes by word overlap with the evidence
  F.rankEpisodes = function (episodes, text) {
    const w = new Set(words(text).filter((x) => x.length > 3));
    if (!w.size) return null;
    let best = null, bs = 0;
    for (const e of episodes || []) {
      const n = words((e.overview || '') + ' ' + (e.name || '')).filter((x) => w.has(x)).length;
      if (n > bs) { bs = n; best = e; }
    }
    return bs >= 2 ? best : null;
  };

  // ------------------------------------------------------------ fallbacks with no AI
  async function textFallback(q, scope, signal) {
    const out = [];
    if (hasTmdb() || F._env.tmdbOn) {
      try {
        const d = await tmdbGet('/search/multi', {query: q}, signal);
        for (const r of ((d && d.results) || []).filter((x) => x.media_type === 'movie' || x.media_type === 'tv')) {
          if (scope && scope !== 'all' && r.media_type !== scope) continue;
          out.push({title: nameOf(r), original_title: origOf(r), year: yearOf(r), type: r.media_type, conf: 0.4, evidence: '', by: ['text']});
        }
      } catch (e) { if (e && e.code === 'aborted') throw e; }
    }
    if (!out.length) {
      const cat = await getCat();
      if (cat && cat.cineSearch) {
        for (const m of scope === 'tv' ? ['tv'] : scope === 'movie' ? ['movie'] : ['movie', 'tv']) {
          try { (await cat.cineSearch(m, q)).slice(0, 6).forEach((r) => out.push({title: nameOf(r), year: yearOf(r), type: m, conf: 0.4, evidence: '', by: ['text']})); } catch (e) { /* none */ }
        }
      }
    }
    return out.slice(0, 10);
  }

  // ------------------------------------------------------------ helpers for the link mode
  async function helperFetch(url, signal) {
    const T = TN();
    let H = F._env.helper || G.TNHelper;
    if (!H && T && T.loadScript) { try { await T.loadScript('helper.js'); H = G.TNHelper; } catch (e) { H = null; } }
    if (H && H.fetch) return H.fetch(url, {via: 'try', orDirect: true, signal, timeout: 12000});
    return (F._env.fetch || G.fetch)(url, {credentials: 'omit', signal});
  }
  async function jsonOf(url, signal) {
    try { const r = await helperFetch(url, signal); return r && r.ok ? await r.json() : null; } catch (e) { if (signal && signal.aborted) throw err('aborted'); return null; }
  }
  const OEMBED = {
    youtube: (c) => 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(c.canon),
    tiktok: (c) => 'https://www.tiktok.com/oembed?url=' + encodeURIComponent(c.canon),
    x: (c) => 'https://publish.twitter.com/oembed?omit_script=1&url=' + encodeURIComponent(c.canon),
    vimeo: (c) => 'https://vimeo.com/api/oembed.json?url=' + encodeURIComponent(c.canon),
  };
  F.OEMBED = OEMBED;
  // the caption of a public post: title, author, tweet text (HTML stripped), hashtags removed
  F.captionOf = function (j) {
    if (!j) return '';
    const html = String(j.html || '').replace(/<a [^>]*>(pic\.twitter\.com|https?:)[^<]*<\/a>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');
    const txt = [j.title, j.net === 'x' ? html : '', j.description].filter(Boolean).join(' \n');
    return txt.replace(/#[\p{L}\p{N}_]+/gu, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
  };
  async function linkText(link, signal) {
    if (OEMBED[link.net]) {
      const j = await jsonOf(OEMBED[link.net](link), signal);
      return j ? {text: F.captionOf(Object.assign({net: link.net}, j)), thumb: j.thumbnail_url || ''} : null;
    }
    if (link.net === 'dailymotion') {
      const j = await jsonOf('https://api.dailymotion.com/video/' + encodeURIComponent(link.id) + '?fields=title,description,thumbnail_480_url', signal);
      return j ? {text: F.captionOf(j), thumb: j.thumbnail_480_url || ''} : null;
    }
    if (link.net === 'instagram' || link.net === 'facebook') {
      // only through the owner's Worker route (a Meta token kept there); no token -> 404 -> the upload path
      const T = TN();
      let base = '';
      try { base = T && T.settings && T.settings.helper ? T.settings.helper() : ''; } catch (e) { base = ''; }
      if (!base) return null;
      const j = await jsonOf(base + '/oembed/meta?url=' + encodeURIComponent(link.canon), signal);
      return j && (j.title || j.author_name) ? {text: F.captionOf(j), thumb: j.thumbnail_url || ''} : null;
    }
    return null;
  }

  // ------------------------------------------------------------ the pipelines
  function textCands(AI) { const c = AI.route('draft'); return c; }
  function mediaCands(AI) {
    const k = AI.keys(), out = [];
    const q = AI.route('quality').filter((c) => c.provider === 'gemini');
    if (k.gemini && q.length) out.push(q[0]);
    if (k.claude && AI.budget() !== 'free') out.push({provider: 'claude', model: AI.CLAUDE_WHOLE || 'claude-sonnet-5-5', effort: 'low'});
    return out;
  }
  async function aiTextMode(mode, q, o, AI) {
    let res = null, items = [];
    if (AI && AI.keys().any) {
      o.stage('ai');
      try {
        res = await withTimeout((sg) => ask(AI, {mode, q, cands: o.strong ? AI.route('quality') : textCands(AI), after: 0, strong: o.strong, signal: sg, timeout: 25000}), 25000, o.signal);
      } catch (e) { if (e && e.code === 'aborted') throw e; res = null; o.used.err = e && e.code; o.note = e && e.code === 'quota' ? 'ais_note_quota' : 'ais_note_aierr'; }   // 7.0.3: say why the AI gave nothing
      if (res) {
        o.stage('verify');
        items = await F.verify(res.cands, {scope: o.scope, signal: o.signal, models: res.models});
        o.used.provider = res.used.provider; o.used.model = res.used.model;
        if (!items.some((x) => x.score >= SHOW_MIN) && !o.strong) {
          o.stage('retry');
          try {
            const r2 = await withTimeout((sg) => ask(AI, {mode, q, cands: AI.route('quality'), after: 4000, signal: sg, timeout: 25000}), 25000, o.signal);
            const more = await F.verify(r2.cands, {scope: o.scope, signal: o.signal, models: 1});
            items = merge(items, more); res.clarify = (res.clarify || []).concat(r2.clarify || []);
            o.used.provider = r2.used.provider; o.used.model = r2.used.model;
          } catch (e) { if (e && e.code === 'aborted') throw e; }
        }
      }
    } else o.note = 'ais_note_nokey';
    if (!items.some((x) => x.score >= SHOW_MIN)) {
      o.stage('verify');
      const fb = await textFallback(q, o.scope, o.signal);
      if (fb.length) { items = merge(items, await F.verify(fb, {scope: o.scope, signal: o.signal, models: 1})); if (!o.note) o.note = 'ais_note_text'; }
    }
    return {items, clarify: res ? res.clarify : []};
  }
  function merge(a, b) {
    const m = new Map();
    a.concat(b).forEach((x) => { const k = x.media + ':' + x.id; const p = m.get(k); if (!p || p.score < x.score) m.set(k, x); });
    return Array.from(m.values()).sort((x, y) => y.score - x.score);
  }
  F.merge = merge;
  async function mediaMode(mode, q, parts, content, o, AI) {
    if (!AI || !AI.keys().any) throw err('nokey');
    o.stage('ai');
    let cands = mediaCands(AI);
    if (content === null) cands = cands.filter((c) => c.provider !== 'claude');
    if (!cands.length) throw err(content === null ? 'nogem' : 'nokey');
    const res = await withTimeout((sg) => ask(AI, {mode, q, parts, content, cands, after: 4000, strong: o.strong, signal: sg, timeout: 60000}), 60000, o.signal);
    o.used.provider = res.used.provider; o.used.model = res.used.model;
    o.stage('verify');
    let items = await F.verify(res.cands, {scope: o.scope, signal: o.signal, models: res.models});
    items = await episodeFix(items, res.cands, o.signal);
    return {items, clarify: res.clarify};
  }
  async function episodeFix(items, cands, signal) {
    // 7.0.3: the model's season/episode is shown only after TMDb confirms it (HANDOFF 4ז: no invented data)
    for (const it of items) { if (it.media !== 'tv' || it.src !== 'tmdb' || it !== items[0]) { it.season = undefined; it.episode = undefined; } }
    const top = items[0];
    if (!top || top.media !== 'tv' || top.src !== 'tmdb' || !top.season) return items;
    try {
      const d = await tmdbGet('/tv/' + top.id + '/season/' + top.season, {}, signal);
      const eps = (d && d.episodes) || [];
      if (!eps.length) throw err('none');
      if (top.episode && !eps.some((x) => x.episode_number === top.episode)) top.episode = undefined;
      if (!top.episode) {
        const ev = (cands.find((c) => c.season === top.season) || {}).evidence || top.why;
        const e = F.rankEpisodes(eps, ev);
        if (e) top.episode = e.episode_number;
      }
      top.epOk = !!top.episode;
    } catch (e) { if (e && e.code === 'aborted') throw e; top.season = undefined; top.episode = undefined; top.epOk = false; }
    return items;
  }

  async function runActor(q, o, AI) {
    if (!hasTmdb() && !F._env.tmdbOn) throw err('notmdb');
    o.stage('verify');
    const find = async (name) => ((await tmdbGet('/search/person', {query: name}, o.signal)) || {}).results || [];
    let people = o.pid ? [{id: Number(o.pid) || o.pid, name: q}] : await find(q);
    if (!people.length && AI && AI.keys().any) {
      o.stage('ai');
      try {
        const r = await AI.hedge(AI.route('draft'), {system: PROMPTS.actor, user: q, json: true, maxTokens: 200, signal: o.signal},
          (t) => { const j = F.parseJson(t); return j && typeof j.name === 'string' ? j : false; }, {after: 0});   // shape only (C4): "" = no match, not a broken model
        o.used.provider = r.provider; o.used.model = r.model;
        if (String(r.value.name).trim() && norm(r.value.name) !== norm(q)) people = await find(r.value.name);
      } catch (e) { if (e && e.code === 'aborted') throw e; }
    }
    if (!people.length) return {items: [], chips: []};
    const p = people[0];
    const chips = people.slice(1, 6).map((x) => ({kind: 'person', label: x.name, q: x.name, pid: x.id}));
    const cr = await tmdbGet('/person/' + p.id + '/combined_credits', {}, o.signal);
    const T = TN();
    const img = (path) => (path ? (T && T.tmdbImg ? T.tmdbImg(path, 'w342') : 'https://image.tmdb.org/t/p/w342' + path) : '');
    const seen = new Set();
    const pick = (list) => (list || []).filter((r) => (r.media_type === 'movie' || r.media_type === 'tv') && !seen.has(r.media_type + r.id) && seen.add(r.media_type + r.id));
    const rank = (r) => (Number(r.popularity) || 0) * Math.log((Number(r.vote_count) || 0) + 1);
    const cast = pick(cr && cr.cast).sort((a, b) => rank(b) - rank(a));
    const crew = pick(((cr && cr.crew) || []).filter((r) => r.job === 'Director' || r.job === 'Writer' || r.job === 'Screenplay'));
    const toItem = (r, why) => ({media: r.media_type, id: r.id, title: nameOf(r), year: yearOf(r), poster: img(r.poster_path), score: 1, band: 'hi',
      why: why || r.character || '', src: 'tmdb'});
    return {items: cast.map((r) => toItem(r)).concat(crew.map((r) => toItem(r, r.job))), chips,
      person: {id: p.id, name: p.name || q, photo: img(p.profile_path), known: p.known_for_department || ''}};
  }

  async function runSimilar(q, o) {
    if (!hasTmdb() && !F._env.tmdbOn) throw err('notmdb');
    o.stage('verify');
    const d = await tmdbGet('/search/multi', {query: q}, o.signal);
    const rows = (((d && d.results) || []).filter((r) => (r.media_type === 'movie' || r.media_type === 'tv') && (!o.scope || o.scope === 'all' || r.media_type === o.scope)));
    if (!rows.length) return {items: [], chips: []};
    const base = rows[0];
    const chips = rows.slice(1, 5).map((r) => ({kind: 'similar', label: nameOf(r) + (yearOf(r) ? ' (' + yearOf(r) + ')' : ''), q: nameOf(r)}));
    const m = base.media_type;
    const lists = await Promise.all(['recommendations', 'similar'].map((k) => tmdbGet('/' + m + '/' + base.id + '/' + k, {}, o.signal).catch(() => null)));
    const T = TN(), seen = new Set([base.id]), items = [];
    lists.forEach((l, li) => ((l && l.results) || []).forEach((r, i) => {
      if (seen.has(r.id)) return; seen.add(r.id);
      const sc = Math.max(0.36, Math.min(1, 0.95 - i * 0.02 - li * 0.1));
      items.push({media: m, id: r.id, title: nameOf(r), year: yearOf(r), poster: r.poster_path ? (T && T.tmdbImg ? T.tmdbImg(r.poster_path, 'w342') : 'https://image.tmdb.org/t/p/w342' + r.poster_path) : '',
        score: Math.round(sc * 1000) / 1000, band: sc >= HI ? 'hi' : 'mid', why: '', src: 'tmdb'});
    }));
    return {items: items.sort((a, b) => b.score - a.score).slice(0, 40), chips, base: {media: m, id: base.id, title: nameOf(base)}};
  }

  // mood: the AI's filters clamped to the real genre list
  const genreCache = {};
  async function genres(type, signal) {
    if (!genreCache[type]) {
      genreCache[type] = tmdbGet('/genre/' + type + '/list', {language: 'en-US'}, signal).then((d) => (d && d.genres) || []);
      genreCache[type].catch(() => { delete genreCache[type]; });
    }
    return genreCache[type];
  }
  F.clampMood = function (j, list) {
    j = j || {};
    const type = j.type === 'tv' ? 'tv' : 'movie';
    const byName = (n) => { const x = norm(n); const g = list.find((y) => norm(y.name) === x) || list.find((y) => norm(y.name).includes(x) && x.length > 3); return g ? g.id : null; };
    const ids = (a) => Array.from(new Set((Array.isArray(a) ? a : []).map((n) => (typeof n === 'number' ? (list.some((g) => g.id === n) ? n : null) : byName(n))).filter((x) => x != null)));
    const num = (v, lo, hi) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 10) / 10 : null; };
    const p = {sort_by: 'popularity.desc', 'vote_count.gte': 50};
    const wg = ids(j.with_genres), xg = ids(j.without_genres).filter((x) => !wg.includes(x));
    if (wg.length) p.with_genres = wg.join(',');
    if (xg.length) p.without_genres = xg.join(',');
    const rl = num(j.runtime_lte, 20, 400); if (rl) p['with_runtime.lte'] = rl;
    const yk = type === 'tv' ? 'first_air_date' : 'primary_release_date';
    const yg = num(j.year_gte, 1900, 2100); if (yg) p[yk + '.gte'] = Math.round(yg) + '-01-01';
    const yl = num(j.year_lte, 1900, 2100); if (yl) p[yk + '.lte'] = Math.round(yl) + '-12-31';
    const va = num(j.vote_average_gte, 0, 10); if (va) p['vote_average.gte'] = va;
    if (typeof j.original_language === 'string' && /^[a-z]{2}$/.test(j.original_language)) p.with_original_language = j.original_language;
    return {type, params: p};
  };
  async function runMood(q, o, AI) {
    if (!hasTmdb() && !F._env.tmdbOn) throw err('notmdb');
    let type = o.scope === 'tv' ? 'tv' : 'movie';
    let filt = null;
    if (AI && AI.keys().any) {
      o.stage('ai');
      try {
        const r = await withTimeout((sg) => AI.hedge(AI.route('draft'), {system: PROMPTS.mood, user: q, json: true, maxTokens: 400, signal: sg, timeout: 25000},
          (t) => F.parseJson(t) || false, {after: 0, signal: sg}), 25000, o.signal);
        o.used.provider = r.provider; o.used.model = r.model;
        if (o.scope === 'movie' || o.scope === 'tv') r.value.type = o.scope;
        type = r.value.type === 'tv' ? 'tv' : 'movie';
        filt = F.clampMood(r.value, await genres(type, o.signal));
      } catch (e) { if (e && e.code === 'aborted') throw e; }
    }
    const list = await genres(type, o.signal).catch(() => []);
    if (!filt) {
      // no AI: genre names found in the words; the chips let the viewer pick
      const w = new Set(words(q));
      const hit = list.filter((g) => words(g.name).some((x) => w.has(x)));
      filt = F.clampMood({type, with_genres: hit.map((g) => g.name)}, list);
      if (!o.note) o.note = 'ais_note_mood';
    }
    o.stage('verify');
    const d = await tmdbGet('/discover/' + filt.type, filt.params, o.signal);
    const T = TN();
    const items = ((d && d.results) || []).map((r, i) => {
      const sc = Math.max(0.4, 0.9 - i * 0.015);
      return {media: filt.type, id: r.id, title: nameOf(r), year: yearOf(r), poster: r.poster_path ? (T && T.tmdbImg ? T.tmdbImg(r.poster_path, 'w342') : 'https://image.tmdb.org/t/p/w342' + r.poster_path) : '',
        score: Math.round(sc * 1000) / 1000, band: sc >= HI ? 'hi' : 'mid', why: '', src: 'tmdb'};
    });
    const chips = list.slice(0, 19).map((g) => ({kind: 'genre', label: g.name, q: g.name}));
    return {items, chips, filters: filt};
  }

  // "on TV now": the EPG now/next of the viewer's channels, matched by words (phase B: text match only)
  async function runNow(q, o) {
    const T = TN();
    if (!T || !T.channels) throw err('none');
    o.stage('verify');
    let epg = null;
    try { epg = await T.provider('epg'); } catch (e) { epg = null; }
    const chans = (await T.channels(lang()).catch(() => [])) || [];
    const qw = words(q);
    const out = [];
    for (const c of chans.slice(0, 200)) {
      aborted(o.signal);
      let nn = null;
      try { nn = epg && epg.nowNext ? await epg.nowNext(c) : null; } catch (e) { nn = null; }
      const titles = [nn && nn.now && nn.now.title, nn && nn.next && nn.next.title].filter(Boolean);
      const hay = words(titles.join(' ') + ' ' + (c.name || '') + ' ' + (c.name_he || ''));
      const n = qw.filter((x) => hay.includes(x)).length;
      if (!qw.length || n) out.push({media: 'channel', id: c.url || c.key || c.name, title: (lang() === 'he' && c.name_he) || c.name, year: null,
        poster: c.logo || 'icon.png', score: qw.length ? n / qw.length : 0.5, band: qw.length && n === qw.length ? 'hi' : 'mid',
        why: titles[0] || '', src: 'epg', channel: c});
    }
    return {items: out.sort((a, b) => b.score - a.score).slice(0, 40), chips: []};
  }

  // ------------------------------------------------------------ run()
  F.run = async function (o) {
    o = Object.assign({mode: 'desc', q: '', scope: 'all', strong: false}, o || {});
    const mode = o.mode, q = String(o.q || '').trim();
    const st = {used: {provider: '', model: ''}, note: '', scope: o.scope, strong: !!o.strong, signal: o.signal, pid: o.pid,
      stage: (s) => { if (typeof o.onStage === 'function') { try { o.onStage(s); } catch (e) { /* the UI */ } } }};
    try {
      if (!MODES.includes(mode) || mode === 'text') throw err('none');
      aborted(o.signal);
      if (G.navigator && G.navigator.onLine === false) throw err('offline');
      st.stage('prep');
      const AI = await getAI();
      // input -> the cache key and the AI parts
      let file = null, prep = null, key = '', link = null;
      if (FILE_MODES.includes(mode) && o.id) {
        file = F.unstash(o.id);
        if (!file) throw err('lost');
      } else if (!q) throw err('none');
      if (mode === 'clip' && !file) {
        link = F.parseClipLink(q);
        if (!link) throw err('link_bad');
      }
      if (file) {
        // the key first: no file is decoded for a search that cannot run
        const k = AI && AI.keys ? AI.keys() : {any: false};
        if (mode === 'audio' && !k.gemini) throw err('nogem');
        if (!k.any) throw err('nokey');
        const Img = await getImg();
        prep = F.stashPrep(o.id) || null;
        if (!prep || prep.mode !== mode) {
          prep = mode === 'image' ? await Img.image(file) : mode === 'clip' ? await Img.video(file) : await Img.audio(file);
          prep.mode = mode;
          F.stashPrep(o.id, prep);
        }
        const fp = prep.jpeg ? prep.jpeg.b64 : prep.frames && prep.frames.length ? prep.frames.join('') : prep.wav || (prep.raw && prep.raw.b64) || '';
        key = await F.hash(fp.slice(0, 400000) + '|' + fp.length);
      } else key = await F.hash(norm(q) + '|' + (o.pid || ''));
      const ck = 'find:' + PROMPT_VER + ':' + mode + ':' + (o.scope || 'all') + ':' + (o.strong ? 's' : 'n') + ':' + key;
      const hit = await F.cacheGet(ck);
      if (hit) { st.stage('done'); return Object.assign({}, hit, {items: F.attachOpen(hit.items || []), cached: true}); }
      let r;
      if (mode === 'desc' || mode === 'quote') r = await aiTextMode(mode, q, st, AI);
      else if (mode === 'actor') r = await runActor(q, st, AI);
      else if (mode === 'similar') r = await runSimilar(q, st);
      else if (mode === 'mood') r = await runMood(q, st, AI);
      else if (mode === 'now') r = await runNow(q, st);
      else if (mode === 'image') {
        if (prep.codes && prep.codes.length) {
          const l = prep.codes.map(F.parseClipLink).find(Boolean);
          if (l) return F.run(Object.assign({}, o, {mode: 'clip', id: '', q: l.canon}));
        }
        const parts = prep.jpeg ? [{inline_data: {mime_type: 'image/jpeg', data: prep.jpeg.b64}}].concat((prep.extra || []).map((x) => ({inline_data: {mime_type: 'image/jpeg', data: x.b64}})))
          : [{inline_data: {mime_type: prep.raw.mime, data: prep.raw.b64}}];
        const content = prep.jpeg ? [{type: 'image', source: {type: 'base64', media_type: 'image/jpeg', data: prep.jpeg.b64}}] : null;
        if (!content && !(AI && AI.keys().gemini)) throw err('nodecode');
        r = await mediaMode('image', q, parts, content, st, AI);
      } else if (mode === 'audio') {
        if (!AI || !AI.keys().gemini) throw err('nogem');
        const parts = [{inline_data: {mime_type: prep.wav ? 'audio/wav' : prep.raw.mime, data: prep.wav || prep.raw.b64}}];
        r = await mediaMode('audio', q, parts, null, st, AI);
        st.note = st.note || 'ais_note_gem';
      } else if (mode === 'clip' && file) {
        const parts = (prep.frames || []).map((b) => ({inline_data: {mime_type: 'image/jpeg', data: b}}));
        if (prep.wav) parts.push({inline_data: {mime_type: 'audio/wav', data: prep.wav}});
        if (prep.raw) parts.push({inline_data: {mime_type: prep.raw.mime, data: prep.raw.b64}});
        const content = prep.frames && prep.frames.length ? prep.frames.slice(0, 6).map((b) => ({type: 'image', source: {type: 'base64', media_type: 'image/jpeg', data: b}})) : null;
        r = await mediaMode('clip', q, parts, content, st, AI);
      } else r = await runLink(link, q, st, AI, o);
      let items = (r.items || []).filter((x) => x.score >= SHOW_MIN);
      const chips = (r.chips || []).concat(F.chipsFor(items, r.clarify, q));
      if (!items.length && !r.person) throw err('none', {chips, note: st.note});   // 7.0.3: the note says why (quota / AI down)
      const out = {items, chips, note: st.note, used: st.used, person: r.person || null, base: r.base || null, filters: r.filters || null};
      F.cachePut(ck, JSON.parse(JSON.stringify(out)));
      st.stage('done');
      return Object.assign(out, {items: F.attachOpen(items), cached: false});
    } catch (e) {
      if (o.signal && o.signal.aborted) throw err('aborted');
      if (e && e.code && /^(nokey|nogem|notmdb|bad_file|too_big|fmt|nodecode|lost|link_bad|link_private|offline|aborted|none)$/.test(e.code)) throw e;
      if (e && e.provider) throw Object.assign(err('none'), {ai: e});          // a provider error: AI.explain(e.ai) in the UI
      throw Object.assign(err('none'), {cause: e});
    }
  };
  // 7.0.3: a direct media link is never read past LINK_MAX (Content-Length first, then a counted stream)
  const LINK_MAX = 100e6;
  F.cappedBlob = async function (r, max, signal) {
    const big = () => Object.assign(err('too_big'), {limit: max});
    const len = Number(r.headers && r.headers.get && r.headers.get('content-length')) || 0;
    if (len > max) { try { if (r.body && r.body.cancel) r.body.cancel(); } catch (e) { /* */ } throw big(); }
    if (!r.body || !r.body.getReader) { const b = await r.blob(); if (b.size > max) throw big(); return b; }
    const rd = r.body.getReader(), chunks = [];
    let n = 0;
    for (;;) {
      if (signal && signal.aborted) { try { rd.cancel(); } catch (e) { /* */ } throw err('aborted'); }
      const x = await rd.read();
      if (x.done) break;
      n += x.value.length;
      if (n > max) { try { rd.cancel(); } catch (e) { /* */ } throw big(); }
      chunks.push(x.value);
    }
    const type = (r.headers && r.headers.get && r.headers.get('content-type')) || '';
    return new Blob(chunks, {type: type.split(';')[0]});
  };
  async function runLink(link, q, st, AI, o) {
    if (link.net === 'file') {
      // a direct media address: fetched, then the file path
      let blob = null;
      try { const r = await helperFetch(link.canon, o.signal); blob = r && r.ok ? await F.cappedBlob(r, LINK_MAX, o.signal) : null; } catch (e) { if (e && e.code === 'too_big') throw e; blob = null; }
      if (!blob || !blob.size) throw err('link_private');
      const isAudio = /^audio\//.test(blob.type) || /\.(mp3|m4a|aac|ogg|opus|wav|flac)(\?|$)/i.test(link.canon);
      const id = F.stash(blob);
      return F.run(Object.assign({}, o, {mode: isAudio ? 'audio' : 'clip', id, q: ''})).then((x) => ({items: x.items, chips: x.chips}));
    }
    const meta = await linkText(link, st.signal).catch((e) => { if (e && e.code === 'aborted') throw e; return null; });
    if (link.net === 'youtube' && AI && AI.keys().gemini) {
      // Gemini reads public YouTube videos by address (file_data); the oEmbed title is context
      const parts = [{file_data: {file_uri: link.canon, mime_type: 'video/*'}}];
      try { return await mediaMode('clip', meta && meta.text ? 'Title: ' + meta.text : q, parts, null, st, AI); } catch (e) { if (e && e.code === 'aborted') throw e; }
    }
    if (!meta || !meta.text) throw err('link_private');
    // the caption is a description; a thumbnail (when readable) is a second opinion
    const r = await aiTextMode('desc', meta.text, st, AI);
    if (!r.items.some((x) => x.score >= HI) && meta.thumb && AI && AI.keys().any) {
      try {
        const b = await helperFetch(meta.thumb, st.signal);
        const blob = b && b.ok ? await b.blob() : null;
        if (blob && blob.size) {
          const Img = await getImg();
          const p = await Img.image(blob);
          if (p.jpeg) {
            const more = await mediaMode('image', meta.text, [{inline_data: {mime_type: 'image/jpeg', data: p.jpeg.b64}}],
              [{type: 'image', source: {type: 'base64', media_type: 'image/jpeg', data: p.jpeg.b64}}], st, AI);
            r.items = merge(r.items, more.items);
          }
        }
      } catch (e) { if (e && e.code === 'aborted') throw e; /* thumbnails behind CORS: skipped */ }
    }
    return r;
  }

  // ------------------------------------------------------------ shell registration
  F.mount = async function (form, opts) {
    const T = TN();
    try {
      if (!G.TNFindUI && T && T.loadScript) await T.loadScript('searchui.js');
      return G.TNFindUI ? G.TNFindUI.mount(form, opts || {}) : null;
    } catch (e) { return null; }
  };
  F._register = function () {
    const T = G.TN;
    if (!T || F._registered || typeof T.registerPage !== 'function') return;
    F._registered = true;
    try {
      T.registerProvider('aisearch', {kinds: ['service'], label: 'AI search', name: 'aisearch', find: F, mount: F.mount});
      T.registerPage('find', async (arg, ctx) => {
        if (!G.TNFindUI) await T.loadScript('searchui.js');
        return G.TNFindUI.page(arg, ctx);
      });
    } catch (e) { /* the text search keeps working */ }
  };
  return F;
});
