'use strict';
// V9 (4טז): TheIntroDB lookup (self.TNIntroDB) - exact per-episode timestamps by TMDB id.
//   Verified live 03/12/2026: GET https://api.theintrodb.org/v2/media?tmdb_id=&season=&episode= (public, no key for
//   reads, CORS open, x-ratelimit-limit 30 / 10 s) -> {tmdb_id, type, season, episode,
//   intro: [{start_ms, end_ms}], recap: [...], credits: [{start_ms, end_ms|null}]}; start_ms null = media start,
//   end_ms null = media end, a kind with no data is omitted. Owner approved use 03/12 -> ENABLED.
//   Owner certainty rule: only an exact TMDB id + season + episode answer counts (an answer naming another id /
//   season / episode, or several candidates, gives nothing); intro / recap must be 15-180 s. conf 0.95, sure.
//   Results are cached per episode; the request times out after 2 s and never throws.
// ES2019.
(function (root) {
  const URL = 'https://api.theintrodb.org/v2/media?tmdb_id=%t&season=%s&episode=%e';
  const api = {ENABLED: true, TIMEOUT: 2000, MIN: 15, MAX: 180};
  const cache = new Map();
  function same(v, want) { return v == null || want == null || String(Number(v)) === String(Number(want)) || String(v) === String(want); }
  function parse(data, duration, want) {
    const d = Number(duration) || 0, out = [], w = want || {};
    if (Array.isArray(data)) { if (data.length !== 1) return out; data = data[0]; }
    if (!data || typeof data !== 'object') return out;
    if (data.data && typeof data.data === 'object') return parse(data.data, duration, want);
    if (!same(data.tmdb_id, w.tmdb) || !same(data.season, w.season) || !same(data.episode, w.episode)) return out;
    if (w.episode != null && 'episode' in data && data.episode == null) return out;
    ['recap', 'intro', 'credits'].forEach((kind) => {
      let list = data[kind];
      if (!list) return;
      if (!Array.isArray(list)) list = [list];
      const g = list[0];
      if (!g || typeof g !== 'object') return;
      const ms = ('start_ms' in g) || ('end_ms' in g);
      const s = ms ? (g.start_ms == null ? 0 : g.start_ms / 1000) : Number(g.start);
      let e = ms ? (g.end_ms == null ? NaN : g.end_ms / 1000) : g.end != null ? Number(g.end) : NaN;
      if (!isFinite(e) && kind === 'credits' && d) e = d;
      if (!isFinite(s) || !isFinite(e) || s < 0 || e <= s) return;
      if (kind !== 'credits' && (e - s < api.MIN || e - s > api.MAX)) return;
      if (kind === 'credits' && (e - s < 5 || (d && s >= d))) return;
      out.push({kind, start: s, end: d ? Math.min(e, d) : e, conf: 0.95, sure: true, src: 'introdb'});
    });
    return out;
  }
  async function lookup(tmdb, season, episode, o) {
    const opt = o || {};
    if (!(api.ENABLED || opt.force) || !tmdb || season == null || episode == null) return [];
    const f = opt.fetch || root.fetch;
    if (typeof f !== 'function') return [];
    const key = tmdb + ':' + Number(season) + ':' + Number(episode);
    let raw;
    if (cache.has(key)) raw = cache.get(key);
    else {
      let timer = null, ac = null; const T = {};
      try {
        ac = typeof AbortController === 'function' ? new AbortController() : null;
        if (ac && opt.signal) { if (opt.signal.aborted) ac.abort(); else opt.signal.addEventListener('abort', () => ac.abort()); }
        const req = f(URL.replace('%t', encodeURIComponent(tmdb)).replace('%s', String(Number(season))).replace('%e', String(Number(episode))), {signal: ac ? ac.signal : opt.signal});
        const to = new Promise((res) => { timer = setTimeout(() => { if (ac) ac.abort(); res(T); }, opt.timeout || api.TIMEOUT); });
        const r = await Promise.race([req, to]);
        if (!r || r === T) return [];              // timed out: not cached
        if (r.status === 404) raw = null;          // no entry for this episode: cache the miss
        else if (!r.ok) return [];
        else raw = await Promise.race([r.json(), to]);
        if (raw === T || raw === undefined) return [];
        cache.set(key, raw);
      } catch (e) { return []; } finally { if (timer) clearTimeout(timer); }
    }
    return parse(raw, opt.duration, {tmdb, season: Number(season), episode: Number(episode)});
  }
  api.clearCache = () => cache.clear();
  api.parse = parse; api.lookup = lookup;
  root.TNIntroDB = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
