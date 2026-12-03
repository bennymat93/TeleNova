'use strict';
// node src/qa/web/aisearch/live_aisearch.js [desc|quote|actor|similar|mood ...] - V7.1 (4ז) accuracy run against the
// REAL services (manual only; never in run_web_tests). Keys come from the environment: TN_GEMINI_KEY, TN_CLAUDE_KEY,
// TN_TMDB_KEY. They are never printed or written; the output is the score table only.
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', '..', 'web');
const gold = require(path.join(__dirname, 'gold.json'));
Object.defineProperty(globalThis, 'navigator', {value: {onLine: true, userAgent: 'node'}, configurable: true});
const AI = require(path.join(WEB, 'ai.js'));
const F = require(path.join(WEB, 'aisearch.js'));
const env = (k) => String(process.env[k] || '').trim();
const KEYS = {gemini_key: env('TN_GEMINI_KEY'), claude_key: env('TN_CLAUDE_KEY')};
const TMDB = env('TN_TMDB_KEY');
if (!TMDB || !(KEYS.gemini_key || KEYS.claude_key)) { console.log('set TN_TMDB_KEY and TN_GEMINI_KEY and/or TN_CLAUDE_KEY'); process.exit(2); }
AI._cfg = (k) => KEYS[k] || '';
const scrub = (s) => { let x = String(s); for (const k of [KEYS.gemini_key, KEYS.claude_key, TMDB]) if (k) x = x.split(k).join('***'); return x; };
const T = {
  lang: () => 'en', hasTmdbKey: () => true, tmdbImg: (p) => p,
  async tmdb(p, params) {
    const qs = new URLSearchParams(Object.assign({language: 'en-US'}, params || {}));
    const bearer = TMDB.length > 40;
    if (!bearer) qs.set('api_key', TMDB);
    const r = await fetch('https://api.themoviedb.org/3' + p + '?' + qs, bearer ? {headers: {Authorization: 'Bearer ' + TMDB}} : {});
    if (!r.ok) { const e = new Error('TMDb ' + r.status); e.status = r.status; throw e; }
    return r.json();
  },
};
F._env = {TN: T, AI};
const want = process.argv.slice(2).length ? process.argv.slice(2) : ['desc', 'quote', 'actor', 'similar', 'mood'];
(async () => {
  const table = [];
  for (const mode of want) {
    const cases = gold[mode] || [];
    let top1 = 0, top5 = 0, okn = 0;
    for (const c of cases) {
      let r = null;
      try { r = await F.run({mode, q: c.q}); } catch (e) { r = {items: [], err: e.code}; }
      const ids = (r.items || []).map((x) => x.id);
      if (mode === 'actor') { if (r.person && r.person.id === c.person) top1++; continue; }
      if (mode === 'similar') { if (ids.some((x) => c.expect_any.includes(x))) okn++; continue; }
      if (mode === 'mood') { const g = String((r.filters && r.filters.params.with_genres) || ''); if (c.genres.every((x) => g.split(',').includes(String(x)))) okn++; continue; }
      if (ids[0] === c.id) top1++;
      if (ids.slice(0, c.top || 5).includes(c.id)) top5++;
      if (ids[0] !== c.id) console.log(scrub('  miss ' + mode + ': ' + c.q.slice(0, 50) + ' -> ' + ((r.items || [])[0] || {}).title + (r.err ? ' [' + r.err + ']' : '')));
    }
    const n = cases.length || 1;
    table.push({mode, cases: cases.length, top1: (top1 / n).toFixed(2), top5: (top5 / n).toFixed(2), ok: (okn / n).toFixed(2)});
  }
  console.table(table);
})().catch((e) => { console.error(scrub(e && e.message)); process.exit(1); });
