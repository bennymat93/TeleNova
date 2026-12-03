'use strict';
// V9 (4טז): TheIntroDB lookup (self.TNIntroDB) - exact per-episode timestamps by TMDB id.
//   Endpoint (seen live 03/12): https://api.theintrodb.org/v2/media?tmdb_id=&season=&episode= ->
//   {intro: [{start_ms, end_ms}], recap: [...], credits: [{start_ms, end_ms|null}]}.
//   TERMS: the site's terms of use for third-party apps could NOT be verified (no terms / API page found on 03/12), so
//   the lookup is OFF (ENABLED = false) until the owner confirms the terms; parse() is ready and tested.
//   An exact DB match counts as sure (owner rule 03/12) - conf 0.95; a segment shorter than 5 s or an intro > 10 min
//   is dropped.
// ES2019.
(function (root) {
  const URL = 'https://api.theintrodb.org/v2/media?tmdb_id=%t&season=%s&episode=%e';
  const api = {ENABLED: false};
  function parse(data, duration) {
    const d = Number(duration) || 0, out = [];
    if (!data || typeof data !== 'object') return out;
    if (data.data && typeof data.data === 'object') return parse(data.data, duration);
    ['recap', 'intro', 'credits'].forEach((kind) => {
      let list = data[kind];
      if (!list) return;
      if (!Array.isArray(list)) list = [list];
      const g = list[0];
      if (!g) return;
      const s = g.start_ms != null ? g.start_ms / 1000 : Number(g.start);
      let e = g.end_ms != null ? g.end_ms / 1000 : g.end != null ? Number(g.end) : NaN;
      if (!isFinite(e) && kind === 'credits' && d) e = d;
      if (!isFinite(s) || !isFinite(e) || e - s < 5 || (kind !== 'credits' && e - s > 600)) return;
      out.push({kind, start: s, end: d ? Math.min(e, d) : e, conf: 0.95, sure: true, src: 'introdb'});
    });
    return out;
  }
  async function lookup(tmdb, season, episode, o) {
    const opt = o || {};
    if (!(api.ENABLED || opt.force) || !tmdb || season == null || episode == null) return [];
    const f = opt.fetch || root.fetch;
    if (typeof f !== 'function') return [];
    try {
      const r = await f(URL.replace('%t', encodeURIComponent(tmdb)).replace('%s', String(Number(season))).replace('%e', String(Number(episode))), {signal: opt.signal});
      if (!r || !r.ok) return [];
      return parse(await r.json(), opt.duration);
    } catch (e) { return []; }
  }
  api.parse = parse; api.lookup = lookup;
  root.TNIntroDB = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
