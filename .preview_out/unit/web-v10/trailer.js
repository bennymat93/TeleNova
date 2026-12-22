'use strict';
// TeleNova web 11.2: trailers for every title (film, series, episode; Home banner).
// Where the trailer comes from, in order:
//   1. TMDb videos (only when a TMDb key is set): YouTube only; Trailer before Teaser; official before fan-made; the
//      viewer's language before English before any other.
//   2. else a YouTube search "<title> <year> trailer" through yt.js (needs the YouTube key or the helper Worker);
//      the first video of 20 s - 6 min whose title names the film and says trailer / teaser / טריילר / трейлер.
// Playing: TN.trailer(key, title) -> app.js openTrailer -> our player with {embed: youtube}; player.js tries the
// ad-free direct stream (ytstream.js, TNYtStream) first and falls back to YouTube's embedded player (its own rule).
// Nothing is asked of TMDb / YouTube before the viewer presses Trailer (button({lazy:true})) or the title page loads.
// self.TNTrailer = {pick(videos, lang), pickYt(list, title), query(t), find(meta), button(meta, opts), play(meta)}
(function (G) {
  const RANK = {Trailer: 0, Teaser: 1, Clip: 3, Featurette: 4};
  const ID = /^[A-Za-z0-9_-]{11}$/;
  // TMDb videos.results -> the best YouTube key, or ''
  function pick(videos, lang) {
    const list = (Array.isArray(videos) ? videos : []).filter((v) => v && v.site === 'YouTube' && ID.test(String(v.key || '')) && (v.type in RANK));
    const lr = (v) => (v.iso_639_1 === lang ? 0 : v.iso_639_1 === 'en' ? 1 : 2);
    list.sort((a, b) => (RANK[a.type] - RANK[b.type]) || ((b.official ? 1 : 0) - (a.official ? 1 : 0)) || (lr(a) - lr(b)) ||
      String(b.published_at || '').localeCompare(String(a.published_at || '')));
    return list.length ? list[0].key : '';
  }
  const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const WORD = /trailer|teaser|טריילר|טיזר|трейлер|тизер/i;
  // yt.js videos ({id, title, secs, short}) -> the best key, or ''
  function pickYt(list, title) {
    const want = norm(title).split(' ').filter((w) => w.length > 1);
    const ok = (Array.isArray(list) ? list : []).filter((v) => v && ID.test(String(v.id || '')) && !v.short && !v.live && WORD.test(v.title || '') &&
      (!v.secs || (v.secs >= 20 && v.secs <= 360)));
    const named = ok.filter((v) => { const n = ' ' + norm(v.title) + ' '; return !want.length || want.every((w) => n.indexOf(' ' + w + ' ') >= 0); });
    const best = named[0] || null;
    return best ? best.id : '';
  }
  function query(m) {
    const se = m.season != null ? ' season ' + m.season : '';
    return [m.title, m.season != null ? '' : m.year].filter(Boolean).join(' ') + se + ' trailer';
  }
  const cache = new Map();
  // meta {type: 'movie'|'tv', id (TMDb), title, year, season} -> Promise<{key, from: 'tmdb'|'yt'} | null>
  function find(m) {
    const TN = G.TN;
    m = m || {};
    const ck = [m.type, m.id, m.season, m.title].join('|');
    if (cache.has(ck)) return cache.get(ck);
    let failed = false;                // 11.13.0: a lookup that failed on the network is not "no trailer"
    const p = (async () => {
      if (m.videos) { const k = pick(m.videos, TN && TN.lang()); if (k) return {key: k, from: 'tmdb'}; }
      if (TN && m.id && /^\d+$/.test(String(m.id)) && TN.hasTmdbKey && TN.hasTmdbKey() && !m.videos) {
        try {
          const path = '/' + (m.type === 'tv' ? 'tv' : 'movie') + '/' + m.id + (m.type === 'tv' && m.season != null ? '/season/' + m.season : '') + '/videos';
          const d = await TN.tmdb(path, {include_video_language: TN.lang() + ',en,null'});
          const k = pick(d && d.results, TN.lang());
          if (k) return {key: k, from: 'tmdb'};
        } catch (e) { failed = true; /* the search below */ }
      }
      if (!TN || !m.title) return null;
      try {
        const yt = await TN.provider('yt');
        if (!yt || !yt.videos || (yt.ready && !yt.ready())) return null;
        let k = pickYt(await yt.videos(query(m)), m.title);
        // 11.8.0: a title in the viewer's language (Hebrew / Russian TMDb names) rarely names the film the way the
        // trailers on YouTube do (their titles are mostly the original name): no trailer was found. The original
        // title (meta.original, when the caller has it) is tried next
        const orig = String(m.original || '').trim();
        if (!k && orig && norm(orig) !== norm(m.title)) k = pickYt(await yt.videos(query(Object.assign({}, m, {title: orig}))), orig);
        return k ? {key: k, from: 'yt'} : null;
      } catch (e) { failed = true; return null; }
    })();
    cache.set(ck, p);
    // 11.13.0: a failure on the network is forgotten at once (it was kept a minute: back online, the button still said
    // "no trailer"); a real "none" is kept a minute
    p.then((r) => { if (!r) { if (failed) { if (cache.get(ck) === p) cache.delete(ck); } else setTimeout(() => cache.delete(ck), 60000); } });
    return p;
  }
  async function play(m) {
    const TN = G.TN, r = await find(m);
    if (r && TN && TN.trailer) { TN.trailer(r.key, m.title); return true; }
    // 11.13.0: offline the toast said "No trailer found for this title"
    const off = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (TN && TN.toast) TN.toast(TN.t(off ? 'core_offline' : 'trailer_none'), {kind: 'warn'});
    return false;
  }
  // a "Trailer" button. opts.lazy: drawn at once, looked up on press (Home banner); else drawn only when one exists
  // (title page: it calls find() itself and appends the button when the promise gives a key). Returns the element.
  function button(m, opts) {
    const TN = G.TN;
    opts = opts || {};
    const b = document.createElement('button');
    b.type = 'button';
    b.className = opts.cls || 'btn ghost';
    b.setAttribute('data-trailer', '');
    const label = TN ? TN.t('trailer') : 'Trailer';
    b.innerHTML = (TN && TN.icon ? TN.icon('play') : '') + '<span></span>';
    b.lastChild.textContent = label;
    b.setAttribute('aria-label', label + (m.title ? ': ' + m.title : ''));
    b.onclick = async () => {
      if (b.getAttribute('aria-busy') === 'true') return;
      b.setAttribute('aria-busy', 'true');
      try { await play(m); if (opts.onPlay) opts.onPlay(); } finally { b.removeAttribute('aria-busy'); }
    };
    return b;
  }
  G.TNTrailer = {pick, pickYt, query, find, play, button, _cache: cache};
  const TN = G.TN;
  if (TN && TN.i18n && TN.i18n.add) {
    TN.i18n.add({he: {trailer: 'טריילר', trailer_none: 'לא נמצא טריילר לכותר הזה'}, en: {trailer: 'Trailer', trailer_none: 'No trailer found for this title'}, ru: {trailer: 'Трейлер', trailer_none: 'Трейлер для этого названия не найден'}});
  }
})(typeof self !== 'undefined' ? self : globalThis);
