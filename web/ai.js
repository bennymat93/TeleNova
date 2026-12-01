'use strict';
// 6.7: one AI layer for every text task of the page (subtitle translation in real time, plot translation, AI search):
// Google Gemini (synced gemini_key) and Anthropic Claude (synced claude_key), used the same way, each the fallback of
// the other. Hearing (aisubs.js, audio in) stays with Gemini: the Claude API takes text and images only.
//
// API (self.TNAI, also TN.AI once the shell exists; require()-able in node):
//   keys()                     -> {gemini, claude, any}   (this browser's setting first, else the account's synced value)
//   order(task)                -> ['gemini', 'claude'] etc.; task 'audio' -> ['gemini'] only. Setting ai_provider:
//                                 auto (Gemini first: free, and the one that hears) | gemini | claude. A key marked bad
//                                 this session is left out; a provider waiting out a 429 goes last.
//   text({system, user, maxTokens, json, fast, signal, timeout}) -> {text, provider}   tries the providers in order
//   translateLines(lines, lang, {fast, signal, context}) -> [string]  numbered "N|text" batches; refusal -> the other
//                                 provider; max_tokens -> the batch split in two; missing lines asked again once, then
//                                 Google's public translate (gtx), then the original line
//   claudeCall(o) / geminiCall(o)  one provider, raw HTTP (no SDK: plain browser script)
//   status() -> {bad: {provider: code}, paused: {provider: ms}}; reset()
// Keys travel in request headers only, never in an address, never in a message shown to the viewer.
// Claude request: POST /v1/messages, x-api-key, anthropic-version 2026-10-21, anthropic-dangerous-direct-browser-access
// (CORS from a page), system as one cached text block, output_config.effort low; no temperature / top_p / thinking /
// assistant prefill (refused by this API version).
(function (G) {
  if (G.TNAI) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNAI; return; }
  const CLAUDE_URL = 'https://api.anthropic.com/v1/messages', CLAUDE_VERSION = '2026-10-21';
  const CLAUDE_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
  const CLAUDE_FAST = 'claude-haiku-5-5';
  const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
  const LANG_NAME = {he: 'Hebrew', en: 'English', ru: 'Russian', ar: 'Arabic', fr: 'French', es: 'Spanish', de: 'German'};
  const TN = () => G.TN || null;

  const AI = {CLAUDE_MODELS, CLAUDE_FAST, LANG_NAME};
  // the settings: this browser's own value first, else the household's synced one. AI._cfg: tests override it.
  AI._cfg = function (k) {
    const T = TN();
    if (!T || !T.settings) return '';
    let v = '';
    try { v = T.settings.get(k, ''); } catch (e) { v = ''; }
    if (v === '' || v == null) { try { v = ((T.settings.synced && T.settings.synced()) || {})[k]; } catch (e) { v = ''; } }
    return v == null ? '' : v;
  };
  const cfg = (k) => String(AI._cfg(k) || '').trim();
  AI._sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  AI._backoff = [1000, 3000];                    // 500 / 529 / network: two more tries, then the other provider

  const bad = {}, paused = {};
  AI.status = () => ({bad: Object.assign({}, bad), paused: Object.assign({}, paused)});
  AI.reset = () => { for (const k of Object.keys(bad)) delete bad[k]; for (const k of Object.keys(paused)) delete paused[k]; };
  AI.keys = function () {
    const gemini = cfg('gemini_key'), claude = cfg('claude_key');
    return {gemini, claude, any: !!(gemini || claude)};
  };
  AI.pref = () => { const p = cfg('ai_provider'); return p === 'gemini' || p === 'claude' ? p : 'auto'; };
  AI.claudeModel = () => { const m = cfg('claude_model'); return CLAUDE_MODELS.includes(m) ? m : CLAUDE_MODELS[0]; };
  AI.order = function (task) {
    const k = AI.keys();
    const has = (p) => !!k[p] && !bad[p];
    if (task === 'audio') return has('gemini') ? ['gemini'] : [];
    const list = (AI.pref() === 'claude' ? ['claude', 'gemini'] : ['gemini', 'claude']).filter(has);
    const now = Date.now();
    return list.filter((p) => !(paused[p] > now)).concat(list.filter((p) => paused[p] > now));
  };

  // ------------------------------------------------------------ errors
  function aiErr(provider, code, message, extra) {
    return Object.assign(new Error(String(message || code).replace(/key=[^&\s]+/gi, 'key=***').replace(/sk-ant-[\w-]+/g, 'sk-ant-***')),
      {code, provider}, extra || {});
  }
  const RETRY = new Set(['overloaded', 'server', 'net', 'timeout']);
  const BADKEY = new Set(['badkey', 'denied', 'billing']);
  async function errorOf(provider, r) {
    let type = '', msg = '';
    try { const j = await r.json(); if (j && j.error) { type = String(j.error.type || j.error.status || ''); msg = String(j.error.message || ''); } } catch (e) { /* no body */ }
    const s = r.status;
    const code = s === 401 ? 'badkey' : s === 403 ? 'denied' : s === 402 ? 'billing' : s === 429 ? 'rate' : s === 529 ? 'overloaded'
      : s >= 500 ? 'server' : s === 404 ? 'model' : s === 400 ? 'invalid' : 'http';
    let retryAfter = 0;
    if (s === 429) {
      const h = r.headers && r.headers.get ? Number(r.headers.get('retry-after')) : NaN;
      retryAfter = isFinite(h) && h > 0 ? Math.min(h, 600) * 1000 : 30000;
    }
    const name = provider === 'claude' ? 'Claude' : 'Gemini';
    return aiErr(provider, code, `${name} ${s}${type ? ' ' + type : ''}${msg ? ': ' + msg.slice(0, 120) : ''}`, {status: s, retryAfter});
  }
  // one request with a time limit that also follows the caller's signal
  async function post(url, init, o) {
    const ctl = new AbortController();
    const outer = o.signal;
    const onAbort = () => ctl.abort();
    if (outer) { if (outer.aborted) ctl.abort(); else outer.addEventListener('abort', onAbort, {once: true}); }
    let timedOut = false;
    const tm = setTimeout(() => { timedOut = true; ctl.abort(); }, o.timeout || 45000);
    try { return await fetch(url, Object.assign({}, init, {signal: ctl.signal, credentials: 'omit'})); }
    catch (e) {
      if (outer && outer.aborted) throw e;
      throw aiErr(o.provider, timedOut ? 'timeout' : 'net', (o.provider === 'claude' ? 'Claude' : 'Gemini') + (timedOut ? ': no answer in time' : ': network'));
    } finally { clearTimeout(tm); if (outer) outer.removeEventListener('abort', onAbort); }
  }

  // ------------------------------------------------------------ Claude (Messages API, raw HTTP)
  AI.claudeBody = function (o) {
    const body = {
      model: o.model || (o.fast ? CLAUDE_FAST : AI.claudeModel()),
      max_tokens: o.maxTokens || 4096,
      system: [{type: 'text', text: String(o.system || 'You are a helpful assistant.'), cache_control: {type: 'ephemeral'}}],
      messages: [{role: 'user', content: String(o.user || '')}],
      output_config: {effort: 'low'},
    };
    if (o.stream) body.stream = true;
    return body;
  };
  AI.claudeHeaders = (key) => ({'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': CLAUDE_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true'});
  // the text of a reply: the "text" blocks joined, thinking blocks skipped
  AI.claudeText = (j) => ((j && j.content) || []).filter((b) => b && b.type === 'text').map((b) => b.text || '').join('');
  AI.claudeCall = async function (o) {
    const key = cfg('claude_key');
    if (!key) throw aiErr('claude', 'nokey', 'Claude: no key');
    const r = await post(CLAUDE_URL, {method: 'POST', headers: AI.claudeHeaders(key), body: JSON.stringify(AI.claudeBody(o))},
      {signal: o.signal, timeout: o.timeout || (o.fast ? 25000 : 60000), provider: 'claude'});
    if (!r.ok) throw await errorOf('claude', r);
    let j;
    try { j = await r.json(); } catch (e) { throw aiErr('claude', 'server', 'Claude: unreadable reply'); }
    const text = AI.claudeText(j);
    if (j.stop_reason === 'refusal') throw aiErr('claude', 'refusal', 'Claude declined this text');
    if (j.stop_reason === 'max_tokens') throw aiErr('claude', 'max_tokens', 'Claude: the answer was cut (max_tokens)', {partial: text});
    return text;
  };

  // ------------------------------------------------------------ Gemini (generateContent, raw HTTP; was subs.js S.translate)
  AI.geminiModels = (fast) => [...new Set((fast ? ['gemini-flash-lite-latest', cfg('gemini_model'), 'gemini-flash-latest']
    : [cfg('gemini_model'), 'gemini-flash-lite-latest', 'gemini-flash-latest']).filter(Boolean))];
  AI.geminiCall = async function (o) {
    const key = cfg('gemini_key');
    if (!key) throw aiErr('gemini', 'nokey', 'Gemini: no key');
    const gen = {maxOutputTokens: o.maxTokens || 8192, temperature: 0.2};
    if (o.json) gen.responseMimeType = 'application/json';
    const body = JSON.stringify({systemInstruction: o.system ? {parts: [{text: String(o.system)}]} : undefined,
      contents: [{role: 'user', parts: [{text: String(o.user || '')}]}], generationConfig: gen});
    let last = null;
    for (const model of AI.geminiModels(o.fast)) {
      const r = await post(GEMINI_BASE + encodeURIComponent(model) + ':generateContent',
        {method: 'POST', headers: {'Content-Type': 'application/json', 'x-goog-api-key': key}, body},
        {signal: o.signal, timeout: o.timeout || (o.fast ? 25000 : 60000), provider: 'gemini'});
      if (!r.ok) {
        const e = await errorOf('gemini', r);
        if (e.code === 'model' || (e.code === 'invalid' && !/API key/i.test(e.message))) { last = e; continue; }   // another model
        if (e.status === 400 && /API key/i.test(e.message)) e.code = 'badkey';
        throw e;
      }
      const j = await r.json().catch(() => null);
      const cand = j && j.candidates && j.candidates[0];
      const text = (((cand || {}).content || {}).parts || []).map((p) => p.text || '').join('');
      if (cand && cand.finishReason === 'MAX_TOKENS') throw aiErr('gemini', 'max_tokens', 'Gemini: the answer was cut', {partial: text});
      if (cand && /SAFETY|PROHIBITED|BLOCKLIST/.test(String(cand.finishReason || ''))) throw aiErr('gemini', 'refusal', 'Gemini declined this text');
      if (!text) { last = aiErr('gemini', 'server', 'Gemini: empty answer'); continue; }
      return text;
    }
    throw last || aiErr('gemini', 'server', 'Gemini');
  };

  // ------------------------------------------------------------ one provider with retries, then the providers in order
  async function withRetry(p, o) {
    const call = p === 'claude' ? AI.claudeCall : AI.geminiCall;
    for (let i = 0; ; i++) {
      try { return await call(o); } catch (e) {
        if (o.signal && o.signal.aborted) throw e;
        if (!RETRY.has(e.code) || i >= AI._backoff.length) throw e;
        await AI._sleep(AI._backoff[i]);
      }
    }
  }
  function note(p, e) {
    if (BADKEY.has(e.code)) bad[p] = e.code;                        // 401 / 402 / 403: not used again this session
    if (e.code === 'rate') paused[p] = Date.now() + (e.retryAfter || 30000);
  }
  AI.text = async function (o) {
    o = o || {};
    const order = AI.order(o.task || 'text');
    if (!order.length) {
      const k = AI.keys();
      throw aiErr('', k.any ? 'badkey' : 'nokey', k.any ? 'AI: the saved keys were refused' : 'AI: no key');
    }
    let last = null;
    for (const p of order) {
      if (paused[p] > Date.now() && order.length === 1) await AI._sleep(Math.min(paused[p] - Date.now(), 60000));   // the only provider: wait it out
      try { return {text: await withRetry(p, o), provider: p}; } catch (e) {
        if (o.signal && o.signal.aborted) throw e;
        if (e.code === 'max_tokens' && o.splitOnMax) throw e;           // the caller makes the batch smaller
        note(p, e);
        last = e;
      }
    }
    throw last;
  };
  // a short message for the viewer (the key never in it)
  AI.explain = function (e) {
    const L = (TN() && TN().lang && TN().lang()) || 'he';
    const who = e && e.provider === 'claude' ? 'Claude' : e && e.provider === 'gemini' ? 'Gemini' : 'AI';
    const M = {
      he: {badkey: '%s: המפתח נדחה (לא תקין או בוטל) - יש להחליף אותו בחשבונות ושירותים', denied: '%s: למפתח אין הרשאה לשירות הזה',
        billing: '%s: אין יתרה בחשבון (חיוב)', rate: '%s: יותר מדי בקשות - ממשיך בעוד רגע', nokey: 'צריך מפתח Gemini או Claude: חשבונות ושירותים'},
      en: {badkey: '%s: the key was refused (wrong or revoked) - replace it in Accounts & services', denied: '%s: the key has no permission for this',
        billing: '%s: no credit left on the account (billing)', rate: '%s: too many requests - going on in a moment', nokey: 'Needs a Gemini or Claude key: Accounts & services'},
      ru: {badkey: '%s: ключ отклонён (неверный или отозван) - замените его в «Аккаунты и сервисы»', denied: '%s: у ключа нет доступа к этому',
        billing: '%s: на счёте нет средств (оплата)', rate: '%s: слишком много запросов - продолжу через мгновение', nokey: 'Нужен ключ Gemini или Claude: «Аккаунты и сервисы»'},
    };
    const m = (M[L] || M.en)[e && e.code];
    return m ? m.replace('%s', who) : String((e && e.message) || e || who).slice(0, 160);
  };

  // ------------------------------------------------------------ subtitle lines: numbered batches
  AI.systemFor = (lang) => {
    const name = LANG_NAME[lang] || lang || 'Hebrew';
    return 'You are a professional film and TV subtitle translator. You get numbered subtitle lines, one per line, as ' +
      '"N|text". Translate each into natural, fluent, short ' + name + ' subtitles, faithful to the meaning and tone; ' +
      'keep names, places and numbers; translate idioms by meaning; keep the ¶ marks (line breaks inside a subtitle)' +
      (name === 'Hebrew' ? '; Hebrew: correct gender and number agreement, everyday spoken register, no niqqud' : '') +
      '. Answer with exactly one line per input line, in the same order, as "N|translation", and nothing else.';
  };
  AI.numbered = (lines, base) => lines.map((l, i) => (base + i + 1) + '|' + String(l).replace(/\r?\n/g, ' ¶ ').replace(/\|/g, '/')).join('\n');
  AI.parseNumbered = function (text, n, base) {
    const out = new Array(n).fill(null);
    for (const raw of String(text || '').split(/\r?\n/)) {
      const m = /^\s*(\d+)\s*[|:.)]\s?(.*)$/.exec(raw);
      if (!m) continue;
      const i = Number(m[1]) - base - 1;
      if (i >= 0 && i < n && out[i] == null && m[2].trim()) out[i] = m[2].trim().replace(/\s*¶\s*/g, '\n');
    }
    return out;
  };
  AI.gtx = async function (texts, lang, signal) {
    const tl = lang === 'he' ? 'iw' : lang || 'iw';
    const out = [];
    for (const text of texts) {
      try {
        const r = await fetch('https://translate.googleapis.com/translate_a/single?' + new URLSearchParams({client: 'gtx', sl: 'auto', tl, dt: 't', q: String(text).slice(0, 1800)}),
          {credentials: 'omit', signal});
        const j = r.ok ? await r.json() : null;
        out.push(((j && j[0]) || []).map((p) => (p && p[0]) || '').join('').trim() || null);
      } catch (e) { if (signal && signal.aborted) throw e; out.push(null); }
    }
    return out;
  };
  async function batch(lines, lang, o, depth) {
    const base = 0;
    const res = await AI.text({system: AI.systemFor(lang), user: AI.numbered(lines, base), maxTokens: Math.min(8192, 200 + lines.length * (o.perLine || 90)),
      fast: o.fast, signal: o.signal, splitOnMax: lines.length > 1 && depth < 4})
      .catch((e) => {
        if (e.code === 'max_tokens' && lines.length > 1 && depth < 4) return null;   // split below
        throw e;
      });
    if (!res) {
      const h = Math.ceil(lines.length / 2);
      const a = await batch(lines.slice(0, h), lang, o, depth + 1), b = await batch(lines.slice(h), lang, o, depth + 1);
      return {lines: a.lines.concat(b.lines), provider: a.provider || b.provider};
    }
    return {lines: AI.parseNumbered(res.text, lines.length, base), provider: res.provider};
  }
  AI.translateLines = async function (lines, lang, o) {
    o = o || {};
    lines = (lines || []).map((x) => String(x == null ? '' : x));
    if (!lines.length) return [];
    let got;
    try { got = await batch(lines, lang, o, 0); } catch (e) {
      if ((o.signal && o.signal.aborted) || e.code === 'nokey' || o.strict) throw e;
      if (o.onError) { try { o.onError(e); } catch (e2) { /* the caller's display */ } }
      got = {lines: new Array(lines.length).fill(null), provider: 'gtx', failed: true};   // every AI refused: gtx below
    }
    let out = got.lines;
    let miss = out.map((x, i) => (x == null && lines[i].trim() ? i : -1)).filter((i) => i >= 0);
    if (!got.failed && miss.length && miss.length < lines.length) {              // once more, only the lines that did not come back
      try {
        const again = (await batch(miss.map((i) => lines[i]), lang, o, 0)).lines;
        miss.forEach((i, k) => { if (again[k] != null) out[i] = again[k]; });
      } catch (e) { if (o.signal && o.signal.aborted) throw e; }
      miss = out.map((x, i) => (x == null && lines[i].trim() ? i : -1)).filter((i) => i >= 0);
    }
    if (miss.length) {
      const g = await AI.gtx(miss.map((i) => lines[i].replace(/\n/g, ' ')), lang, o.signal).catch(() => []);
      miss.forEach((i, k) => { out[i] = (g && g[k]) || lines[i]; });
    }
    out = out.map((x, i) => (x == null ? lines[i] : x));
    if (o.onProvider) o.onProvider(got.provider);
    return out;
  };

  G.TNAI = AI;
  if (G.TN && !G.TN.AI) G.TN.AI = AI;
  if (typeof module !== 'undefined' && module.exports) module.exports = AI;
})(typeof self !== 'undefined' ? self : globalThis);
