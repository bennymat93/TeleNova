// freetr.js - automatic subtitles WITHOUT AI (11.2): translate any text subtitle with free public translators.
//   FT.translateLines(lines, to, {src, signal, onProgress}) -> {lines, provider}   never throws for a provider failure:
//       Google gtx (batched, ~4500 chars a request, joined by a marker line) -> MyMemory -> Lingva; a line no one could
//       translate stays the original line. Rate limits: 429/503 back off (1 s, 2 s, 4 s) and the next provider is tried.
//   FT.translateVtt(vtt, to, opts) -> VTT text            (srt.js parses; cues keep their times)
//   FT.cacheKey(lines, to) -> string                      (FNV-1a of the lines + language; memory + localStorage cache)
//   FT.ytCaptions(videoId, {lang}) -> {lang, kind, vtt} | null   YouTube's own captions (real or auto, e.g. Russian auto)
//       through innertube captionTracks / timedtext fmt=vtt; best effort: a browser page only gets them where CORS allows
//       (the apps' WebView, the helper); null otherwise.
//   FT.pickSource(list, to) -> the best subtitle in ANOTHER language to translate from (en first, then any)
// ES2019, no dependencies; works in node for the tests (fetch injected through FT._fetch).
(function (G) {
  'use strict';
  const FT = {};
  const SEP = '\n⁣⁣\n';                 // a marker line gtx keeps as-is between the joined lines
  const MAX = 4500;
  const mem = new Map();
  FT._fetch = (u, o) => G.fetch(u, o);
  // 11.8.0: the abort listener goes when the wait ends (each 429 / 503 back-off left one on the caller's run-long signal),
  // and a signal already aborted ends the wait at once (an 'abort' listener added then never fires: it slept on)
  const sleep = (ms, signal) => new Promise((ok, no) => {
    if (signal && signal.aborted) { no(new Error('aborted')); return; }
    const ab = () => { clearTimeout(tm); no(new Error('aborted')); };
    const tm = setTimeout(() => { if (signal) signal.removeEventListener('abort', ab); ok(); }, ms);
    if (signal) signal.addEventListener('abort', ab, {once: true});
  });
  FT._sleep = sleep;                                  // tests
  const tl = (l) => { l = String(l || 'he').toLowerCase().slice(0, 2); return l === 'he' ? 'iw' : l; };
  const iso = (l) => { l = String(l || '').toLowerCase().slice(0, 2); return l === 'iw' ? 'he' : l; };
  FT.cacheKey = function (lines, to) {
    let h = 0x811c9dc5;
    const s = lines.join('\n') + '|' + tl(to);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return 'ft_' + h.toString(16) + '_' + lines.length;
  };
  // batches of whole lines, each under MAX characters when joined
  FT.batches = function (lines, max) {
    max = max || MAX;
    const out = [];
    let cur = [], len = 0;
    lines.forEach((l, i) => {
      const n = String(l).length + SEP.length;
      if (cur.length && len + n > max) { out.push(cur); cur = []; len = 0; }
      cur.push(i); len += n;
    });
    if (cur.length) out.push(cur);
    return out;
  };
  // 11.13.0: one request at most FT.TIMEOUT ms (none had a limit: a translator that stopped answering held its batch -
  // and with both workers on such batches the whole subtitle - at "translating…" for ever); past it the next
  // translator is tried. The caller's signal still stops it at once.
  FT.TIMEOUT = 20000;
  // runs fn(signal) with a signal that ends at FT.TIMEOUT or with the caller's own
  async function timed(signal, fn) {
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    if (!ac) return fn(signal);
    const stop = () => ac.abort(), tm = setTimeout(stop, FT.TIMEOUT);
    if (signal) { if (signal.aborted) ac.abort(); else signal.addEventListener('abort', stop, {once: true}); }
    try { return await fn(ac.signal); } finally { clearTimeout(tm); if (signal) signal.removeEventListener('abort', stop); }
  }
  async function getJson(url, signal, init) {
    for (let k = 0; k < 3; k++) {
      const r = await timed(signal, async (sg) => {
        const x = await FT._fetch(url, Object.assign({signal: sg}, init || {}));
        return x.status === 429 || x.status === 503 ? 'wait' : !x.ok ? new Error('http ' + x.status) : {j: await x.json()};
      });
      if (r === 'wait') { await sleep(1000 << k, signal); continue; }
      if (r instanceof Error) throw r;
      return r.j;
    }
    throw new Error('rate limit');
  }
  const P = {
    async gtx(texts, to, src, signal) {
      const q = texts.join(SEP);
      const body = new URLSearchParams({q});
      const u = 'https://translate.googleapis.com/translate_a/single?' + new URLSearchParams({client: 'gtx', sl: src ? tl(src) : 'auto', tl: tl(to), dt: 't'});
      const j = await getJson(u, signal, {method: 'POST', body, headers: {'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'}});
      const all = ((j && j[0]) || []).map((x) => (x && x[0]) || '').join('');
      const parts = all.split(/\s*⁣\s*⁣\s*/).map((x) => x.replace(/^\n+|\n+$/g, ''));
      if (parts.length !== texts.length) throw new Error('gtx split');
      return parts;
    },
    async mymemory(texts, to, src, signal) {
      const out = [];
      for (const x of texts) {
        const j = await getJson('https://api.mymemory.translated.net/get?' + new URLSearchParams({q: String(x).slice(0, 480), langpair: (src ? iso(src) : 'en') + '|' + iso(to)}), signal);
        const tr = j && j.responseData && j.responseData.translatedText;
        if (!tr || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(tr)) throw new Error('mymemory quota');
        out.push(String(tr));
      }
      return out;
    },
    async lingva(texts, to, src, signal) {
      const out = [];
      for (const x of texts) {
        const j = await getJson('https://lingva.ml/api/v1/' + (src ? iso(src) : 'auto') + '/' + iso(to) + '/' + encodeURIComponent(String(x).slice(0, 900)), signal);
        if (!j || typeof j.translation !== 'string') throw new Error('lingva');
        out.push(j.translation);
      }
      return out;
    },
  };
  FT.providers = ['gtx', 'mymemory', 'lingva'];
  FT._p = P;
  function store() { try { return G.localStorage || null; } catch (e) { return null; } }
  // 11.8.0: both caches had no limit. Each entry is a whole subtitle's translation (tens of KB): the in-memory map grew
  // with every film of a session, and the "ft_*" keys filled localStorage (about 5 MB) after a few dozen films - they are
  // not among the caches the app drops when the storage is full (safe.js), so every later settings / sync write failed.
  const MEM_MAX = 8, LS_MAX = 20;
  function memPut(key, v) {
    mem.delete(key); mem.set(key, v);
    while (mem.size > MEM_MAX) mem.delete(mem.keys().next().value);
  }
  function lsTrim(ls, keep) {
    const ks = [];
    for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k && k.indexOf('ft_') === 0 && k !== keep) ks.push(k); }
    ks.slice(0, Math.max(0, ks.length - (LS_MAX - 1))).forEach((k) => { try { ls.removeItem(k); } catch (e) { /* gone */ } });
  }
  FT._limits = {MEM_MAX, LS_MAX, mem: () => mem.size};
  FT.translateLines = async function (lines, to, o) {
    o = o || {};
    lines = (lines || []).map((x) => String(x == null ? '' : x));
    const key = FT.cacheKey(lines, to), ls = store();
    if (mem.has(key)) return {lines: mem.get(key).slice(), provider: 'cache'};
    try { const c = ls && JSON.parse(ls.getItem(key) || 'null'); if (c && c.length === lines.length) { memPut(key, c); return {lines: c.slice(), provider: 'cache'}; } } catch (e) { /* none */ }
    const res = lines.slice(), done = new Array(lines.length).fill(false);
    let used = '', n = 0;
    // 11.6.0: the translation memory (tmem.js) first: a line the store holds a safe translation for (made by the AI or
    // by a human translator) is better than a free machine translation and costs no request. Nothing a free translator
    // makes goes into the store.
    const TM = G.TNTMem;
    let todo = lines.map((x, i) => i);
    if (TM && o.tm !== false && typeof TM.prepare === 'function') {
      try {
        if (TM.enabled()) {
          const p = await TM.prepare(lines, to, {src: o.src, probe: false});
          p.direct.forEach((d, i) => { res[i] = TM.retag(lines[i], d.text); done[i] = true; });
          if (p.direct.size) { used = 'tm'; todo = todo.filter((i) => !done[i]); }
          if (typeof TM.done === 'function') TM.done(p, [], {learn: false});
        }
      } catch (e) { /* the free translators below */ }
      n = lines.length - todo.length;
      if (n && o.onProgress) { try { o.onProgress(Math.round(n / lines.length * 100)); } catch (e) { /* display */ } }
    }
    const groups = FT.batches(todo.map((i) => lines[i].replace(/\n/g, ' '))).map((g) => g.map((k) => todo[k]));
    // two batches in flight: the first lines come back fast, the rest follow
    let next = 0;
    const worker = async () => {
      while (next < groups.length) {
        const g = groups[next++], texts = g.map((i) => lines[i].replace(/\n/g, ' '));
        for (const name of (o.providers || FT.providers)) {
          if (o.signal && o.signal.aborted) return;
          try {
            const tr = await P[name](texts, to, o.src || '', o.signal);
            g.forEach((i, k) => { if (tr[k]) { res[i] = tr[k]; done[i] = true; } });
            used = used && used !== 'tm' ? used : name; break;
          } catch (e) { /* the next provider */ }
        }
        n += g.length;
        if (o.onProgress) { try { o.onProgress(Math.round(n / lines.length * 100)); } catch (e) { /* display */ } }
      }
    };
    await Promise.all([worker(), worker()]);
    if (done.every(Boolean) && lines.length) {
      memPut(key, res.slice());
      try { if (ls) { lsTrim(ls, key); ls.setItem(key, JSON.stringify(res)); } } catch (e) { /* full */ }
    }
    // 11.6.0: when every translator failed, nothing was translated - say so (throw) instead of returning the original
    // lines: the player then showed the untranslated English as "automatic subtitles are on" and stopped looking
    if (!(o.signal && o.signal.aborted) && !done.some((d, i) => d && lines[i].trim()) && lines.some((x) => x.trim())) {
      throw Object.assign(new Error('free translation failed'), {code: 'free_none'});
    }
    return {lines: res, provider: used || 'none', partial: !done.every(Boolean)};
  };
  const SRT = () => G.TNSrt || (typeof require === 'function' ? (() => { try { return require('./srt.js'); } catch (e) { return null; } })() : null);
  FT.translateVtt = async function (vtt, to, o) {
    const T = SRT();
    const cues = T.repair ? T.repair(T.parse(String(vtt || ''))) : T.parse(String(vtt || ''));
    const r = await FT.translateLines(cues.map((c) => c.text), to, o);
    return T.toVtt(cues.map((c, i) => ({start: c.start, end: c.end, text: T.cleanText ? T.cleanText(r.lines[i]) : r.lines[i]})));
  };
  FT.pickSource = function (list, to) {
    const want = iso(to);
    const other = (list || []).filter((x) => x && iso(x.lang) && iso(x.lang) !== want && x.source !== 'subs_ai');
    other.sort((a, b) => (iso(b.lang) === 'en') - (iso(a.lang) === 'en') || (b.score || 0) - (a.score || 0));
    return other[0] || null;
  };
  // YouTube captions: innertube player (ANDROID client answers without a key/page) -> captionTracks -> fmt=vtt
  FT.ytCaptions = async function (id, o) {
    o = o || {};
    if (!/^[\w-]{11}$/.test(String(id || ''))) return null;
    try {
      // 11.13.0: each of the two requests within FT.TIMEOUT
      const j = await timed(o.signal, async (sg) => {
        const r = await FT._fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {method: 'POST', signal: sg,
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({videoId: id, context: {client: {clientName: 'ANDROID', clientVersion: '19.09.37', androidSdkVersion: 30, hl: 'en'}}})});
        return r.ok ? r.json() : null;
      });
      if (!j) return null;
      const tr = (((j || {}).captions || {}).playerCaptionsTracklistRenderer || {}).captionTracks || [];
      if (!tr.length) return null;
      const want = iso(o.lang);
      const pick = tr.find((x) => iso(x.languageCode) === want && x.kind !== 'asr') || tr.find((x) => iso(x.languageCode) === want)
        || tr.find((x) => x.kind !== 'asr') || tr[0];
      const u = String(pick.baseUrl || '').replace(/&fmt=[^&]*/, '') + '&fmt=vtt';
      const vtt = await timed(o.signal, async (sg) => { const v = await FT._fetch(u, {signal: sg}); return v.ok ? v.text() : null; });
      if (vtt == null) return null;
      return /-->/.test(vtt) ? {lang: iso(pick.languageCode), kind: pick.kind === 'asr' ? 'auto' : 'real', vtt} : null;
    } catch (e) { return null; }
  };
  G.TNFreeTr = FT;
  if (typeof module !== 'undefined' && module.exports) module.exports = FT;
})(typeof window !== 'undefined' ? window : globalThis);
