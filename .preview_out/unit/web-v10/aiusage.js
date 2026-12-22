'use strict';
// 6.7.1: the AI usage meter - tokens per month, provider and model, and an estimated cost (Claude), kept in this
// browser (localStorage "ai_usage:YYYY-MM"). ai.js calls add() after every answer; services.js shows summary().
// Prices: web/data/ai_models.json (list prices known to the build - an estimate, not a bill).
// API (self.TNAIUSAGE; require()-able in node): add(provider, model, {input, output, cache_read, cache_write})
//   month(ym?) -> {provider: {model: {input, output, cache_read, cache_write, calls}}}
//   summary(ym?) -> {tokens, usd, cacheHit (0..1), calls, byProvider: {claude: {tokens, usd}, gemini: {tokens}}}
//   setPrices(json) / reset(ym?) / budgetState(capUsd, ym?) -> 'ok' | 'fast' | 'free'  (6.7.2)
//   11.6.0: tm({direct, hint, api, probe, saved}) - the translation memory's month (localStorage "ai_tm:YYYY-MM"): lines
//   served from the store, lines sent with a hint, lines sent to the AI, probes, estimated tokens saved; tmMonth(ym?);
//   summary().tm
(function (G) {
  if (G.TNAIUSAGE) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNAIUSAGE; return; }
  let PRICE = {
    'claude-opus-5-5': {in: 4, out: 20}, 'claude-sonnet-5-5': {in: 2, out: 10}, 'claude-haiku-5-5': {in: 0.1, out: 0.5},   // 6.7.2: list prices
  };
  let CACHE_READ = 0.05, CACHE_WRITE = 1.25;                // V7.0: cache reads are 0.05x input (Opus $0.20/M, Sonnet $0.10/M)
  const mem = {};
  const ym = (d) => { const t = d || new Date(); return t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0'); };
  const read = (k) => {
    try { const v = G.localStorage && G.localStorage.getItem(k); if (v) return JSON.parse(v); } catch (e) { /* blocked storage */ }
    return mem[k] || {};
  };
  const write = (k, v) => { mem[k] = v; try { if (G.localStorage) G.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* blocked */ } };
  const U = {};
  U.setPrices = function (j) {
    const c = j && j.claude;
    if (c && c.price) PRICE = Object.assign({}, PRICE, c.price);
    if (c && c.cache_read != null) CACHE_READ = Number(c.cache_read);
    if (c && c.cache_write != null) CACHE_WRITE = Number(c.cache_write);
  };
  U.add = function (provider, model, u) {
    if (!u) return;
    const k = 'ai_usage:' + ym(), all = read(k);
    const p = all[provider] = all[provider] || {};
    const m = p[model || '?'] = p[model || '?'] || {input: 0, output: 0, cache_read: 0, cache_write: 0, calls: 0};
    for (const f of ['input', 'output', 'cache_read', 'cache_write']) m[f] += Math.max(0, Number(u[f]) || 0);
    m.calls++;
    write(k, all);
  };
  U.month = (when) => read('ai_usage:' + (when || ym()));
  U.tm = function (d) {
    if (!d) return;
    const k = 'ai_tm:' + ym(), all = read(k);
    for (const f of ['direct', 'hint', 'api', 'probe', 'saved']) all[f] = (Number(all[f]) || 0) + Math.max(0, Number(d[f]) || 0);
    write(k, all);
  };
  U.tmMonth = (when) => Object.assign({direct: 0, hint: 0, api: 0, probe: 0, saved: 0}, read('ai_tm:' + (when || ym())));
  U.cost = function (model, m) {
    const pr = PRICE[model];
    if (!pr) return 0;
    return (m.input * pr.in + m.cache_read * pr.in * CACHE_READ + m.cache_write * pr.in * CACHE_WRITE + m.output * pr.out) / 1e6;
  };
  U.summary = function (when) {
    const all = U.month(when), s = {tokens: 0, usd: 0, cacheHit: 0, calls: 0, byProvider: {}};
    let inTok = 0, cached = 0;
    for (const [prov, models] of Object.entries(all)) {
      const b = s.byProvider[prov] = {tokens: 0, usd: 0};
      for (const [model, m] of Object.entries(models)) {
        const t = m.input + m.output + m.cache_read + m.cache_write;
        b.tokens += t; s.tokens += t; s.calls += m.calls;
        const c = prov === 'claude' ? U.cost(model, m) : 0;
        b.usd += c; s.usd += c;
        inTok += m.input + m.cache_read + m.cache_write; cached += m.cache_read;
      }
    }
    s.cacheHit = inTok ? cached / inTok : 0;
    s.tm = U.tmMonth(when);                                   // 11.6.0: the translation memory's share
    return s;
  };
  // 6.7.2: the optional monthly cap (USD; 0 / empty = off): 'ok' below 80%, 'fast' from 80% (the fast model only),
  // 'free' from 100% (no paid AI - the free path)
  U.budgetState = function (limit, when) {
    const cap = Number(limit) || 0;
    if (cap <= 0) return 'ok';
    const used = U.summary(when).usd;
    return used >= cap ? 'free' : used >= 0.8 * cap ? 'fast' : 'ok';
  };
  U.reset = (when) => write('ai_usage:' + (when || ym()), {});
  G.TNAIUSAGE = U;
  if (typeof module !== 'undefined' && module.exports) module.exports = U;
})(typeof self !== 'undefined' ? self : globalThis);
