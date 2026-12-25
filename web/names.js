'use strict';
// 11.15.4 (owner: every source, in full): the other names of a title, for every free-text search. A file is named in the
// language of whoever uploaded it: "פאודה" typed in Hebrew found nothing in a library that holds "Fauda.S01E01.mkv".
//   self.TNNames.of(text) -> Promise<{names, id, type, year} | null>   the names beside the typed one (English / original
//     first, then Hebrew, Russian, and the extra languages switched on in the Telegram settings), at most MAX
//   TMDb with a key (one search + one title, kept a week); without a key the open catalogue (metaindex.js).
//   Only a title that is really called what was typed gives names: a guess would bring another film's files.
(function (G) {
  const MAX = 6, KEEP = 7 * 864e5, CAP = 150, WAIT = 6000;
  const norm = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f\u0591-\u05c7'"`\u05f3\u05f4\u2019]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const bareOf = (s) => String(s || '').replace(/[\s(]+(?:19|20)\d{2}\)?\s*$/, '').trim() || String(s || '').trim();
  const yearOf = (s) => { const m = /[\s(]((?:19|20)\d{2})\)?\s*$/.exec(String(s || '')); return m ? +m[1] : 0; };
  const rankOf = (n) => (/[a-z]/i.test(n) ? 0 : /[\u0590-\u05ff]/.test(n) ? 1 : /[\u0400-\u04ff]/.test(n) ? 2 : 3);
  // the names worth asking: no copy of the typed one, Latin letters first (most files), at most MAX
  function clean(list, typed) {
    const had = new Set([norm(typed), norm(bareOf(typed))]), out = [];
    for (const n of list || []) { const k = norm(n); if (k.length > 1 && !had.has(k)) { had.add(k); out.push(String(n).trim()); } }
    return out.map((n, i) => [rankOf(n), i, n]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]).slice(0, MAX);
  }
  // the title that carries the typed name: the year asked first, then the best known
  function pickTitle(rows, bare, year, sim) {
    const like = (x) => [x.title, x.name, x.original_title, x.original_name].some((n) => n && (norm(n) === norm(bare) || (sim && sim(bare, n) >= 0.9)));
    const y = (x) => +String(x.release_date || x.first_air_date || '').slice(0, 4) || 0;
    const l = (rows || []).filter((x) => x && /^(movie|tv)$/.test(x.media_type)), fit = l.filter(like);
    if (!fit.length) return l.length === 1 ? l[0] : null;
    return fit.map((x, i) => [year && Math.abs(y(x) - year) > 1 ? 1 : 0, -(+x.vote_count || 0), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])[0][3];
  }
  const pure = {MAX, norm, bareOf, yearOf, clean, pickTitle};
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }
  const TN = G.TN;
  if (!TN) return;
  const KEY = 'title_names', mem = new Map(), flying = new Map();
  const langs = () => ['en', 'he', 'ru'].concat(['ar', 'es'].filter((l) => TN.settings && TN.settings.get('tg_lang_' + l, false) === true));
  async function viaTmdb(bare, year) {
    const M = G.TNMatcher, r = await TN.tmdb('/search/multi', {query: bare, include_adult: 'false'});
    const x = pickTitle(r && r.results, bare, year, M && M.titleSimilarity);
    if (!x) return {names: []};
    const names = [x.original_title || x.original_name, x.title || x.name], tv = x.media_type === 'tv', L = langs();
    try {
      const d = await TN.tmdb('/' + (tv ? 'tv' : 'movie') + '/' + x.id, {append_to_response: 'translations'});
      names.push(d.original_title || d.original_name, d.title || d.name);
      const tr = (d.translations && d.translations.translations) || [];
      L.forEach((l) => tr.filter((q) => q.iso_639_1 === l).forEach((q) => names.push((q.data || {}).title || (q.data || {}).name)));
    } catch (e) { /* the two names of the search */ }
    return {names, id: x.id, type: tv ? 'tv' : 'movie', year: +String(x.release_date || x.first_air_date || '').slice(0, 4) || null};
  }
  async function viaIndex(bare, year) {
    const I = TN.provider ? await TN.provider('metaindex').catch(() => null) : null;
    if (!I || !I.aliases || (I.active && !I.active().any)) return {names: []};
    const [m, s] = await Promise.all(['movie', 'tv'].map((type) => I.aliases({title: bare, year, type}).catch(() => null)));
    const x = m || s;
    return x ? {names: x.names || [], id: (x.ids && x.ids.tmdb) || 0, type: m ? 'movie' : 'tv', year: x.year || null} : {names: []};
  }
  function of(text) {
    const typed = String(text || '').trim(), bare = bareOf(typed), k = norm(typed);
    if (Array.from(k).length < 2) return Promise.resolve(null);
    const keyed = !!(TN.hasTmdbKey && TN.hasTmdbKey()), ck = (keyed ? 't:' : 'i:') + langs().join('') + ':' + k;
    if (mem.has(ck)) return Promise.resolve(mem.get(ck));
    const all = TN.get(KEY, {}) || {}, had = all[ck];
    if (had && Date.now() - had.t < KEEP) { mem.set(ck, had.v); return Promise.resolve(had.v); }
    if (flying.has(ck)) return flying.get(ck);
    const work = (keyed ? viaTmdb : viaIndex)(bare, yearOf(typed)).then((v) => {
      const out = Object.assign({}, v, {names: clean(v.names, typed)});
      mem.set(ck, out);
      const now = TN.get(KEY, {}) || {};
      now[ck] = {t: Date.now(), v: out};
      Object.keys(now).sort((a, b) => now[b].t - now[a].t).slice(CAP).forEach((x) => delete now[x]);
      TN.put(KEY, now);
      return out;
    }).catch(() => null).then((v) => { flying.delete(ck); return v; });
    const p = Promise.race([work, new Promise((r) => { const t = setTimeout(() => r(null), WAIT); work.then(() => clearTimeout(t)); })]);
    flying.set(ck, p);
    return p;
  }
  G.TNNames = Object.assign({of}, pure);
})(typeof self !== 'undefined' ? self : globalThis);
