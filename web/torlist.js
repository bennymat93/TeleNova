'use strict';
// 11.16.0 (owner: "torrent files under a category of their own in the search results"): search provider 'torrents'.
//   What was typed -> the title that is really called so (names.js) -> the torrents of exactly that film or episode from
//   what the viewer connected: the Stremio add-ons they added, TorBox's own search, Real-Debrid's list. The app has no torrent
//   site and no index of its own: with nothing connected there is nothing to ask, and the chip leads to "My sources".
//   Magnets that Telegram and My sources find join the same category on the page (hub.js, class 'torrent').
//   A row opens through sources.play: Real-Debrid / TorBox when they have it, else this device's engine after the notice.
(function (G) {
  const HASH = /^[a-f0-9]{40}$/;
  const hashOf = (r) => { const h = String((r && (r.hash || r.ih)) || '').toLowerCase(); return HASH.test(h) ? h : ''; };
  // is a page's result a torrent? (a row of this provider, a magnet in a Telegram message, a magnet of My sources)
  const isTor = (it) => !!it && (!!it.torrent || !!(it.tg && it.tg.link && it.tg.link.kind === 'magnet') || /^magnet:/i.test(String(it.url || '')));
  // one row per file of a torrent; the copy that is ready, else the one with more seeds, stays
  function unique(rows) {
    const by = new Map();
    for (const r of rows || []) {
      const h = hashOf(r);
      if (!h || r.dead || r.lazy) continue;
      const fi = r.hash ? r.fileIdx : r.ihIdx, k = h + ':' + (fi == null ? -1 : fi), had = by.get(k);
      if (!had || (isReady(r) && !isReady(had)) || (isReady(r) === isReady(had) && (r.seeds || 0) > (had.seeds || 0))) by.set(k, r);
    }
    return Array.from(by.values());
  }
  const isReady = (r) => r.status === 'cached' || r.tbReady === true || (!!r.url && r.status === 'direct');
  // ready now first, then the picture (1080p before 4K: it plays everywhere), then the seeds
  const qRank = (q) => (q >= 2000 ? 1 : q >= 1000 ? 2 : q >= 700 ? 0 : -1);
  const order = (l) => l.map((x, i) => [x, i]).sort((a, b) => (b[0].ready ? 1 : 0) - (a[0].ready ? 1 : 0) || qRank(b[0].q) - qRank(a[0].q) || (b[0].seeds || 0) - (a[0].seeds || 0) || a[1] - b[1]).map((x) => x[0]);
  const pure = {isTor, unique, order, hashOf, isReady};
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }
  G.TNTorList = pure;
  const TN = G.TN;
  if (!TN) return;
  TN.i18n.add({he: {tl_name: 'טורנט'}, en: {tl_name: 'Torrent'}, ru: {tl_name: 'Торрент'}});
  const tb = () => { const v = TN.get('tb_enabled', false); return (v === true || v === 'true') && !!TN.get('tb_token', ''); };
  const own = () => [].concat(TN.get('sources_addons', []) || []).length > 0 || (TN.get('mysrc', []) || []).some((s) => s && s.on !== false && s.type === 'stremio');
  const provOn = (n) => !(TN.providerOn && TN.providerOn(n) === false);
  const rdOn = () => !!TN.get('rd_token', '') && provOn('rd');
  const gb = (b) => (!b ? '' : b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB');
  const LIMIT = 80;

  async function search(q, o) {
    o = o || {};
    if (!tb() && !own() && !rdOn()) return [];
    const S = await TN.provider('sources'), text = o.show || q;
    if (!G.TNNames) await Promise.resolve(TN.load('names')).catch(() => null);
    const N = G.TNNames ? await G.TNNames.of(text).catch(() => null) : null;
    if (!N || !N.type) return [];                    // no title is called that: a guess would bring another film's torrents
    const typed = G.TNNames.bareOf(text), tv = N.type === 'tv';
    if (!tv && (o.season != null || o.episode != null)) return [];
    const req = await S.complete({type: N.type, id: TN.hasTmdbKey && TN.hasTmdbKey() ? N.id : 0, title: (N.names || [])[0] || typed, year: N.year || '', season: tv ? o.season || 1 : null, episode: tv ? o.episode || 1 : null});
    if (o.signal && o.signal.aborted) return [];
    const T = tb() ? (G.TNTorBox || (await Promise.resolve(TN.loadScript('torbox.js')).catch(() => null), G.TNTorBox)) : null, B = T && T.on && T.on() ? T : null;
    const jobs = [];
    if (own()) S.addons().forEach((b) => jobs.push(S.addonRows(b, req, o.signal)));
    if (B) jobs.push(B.search(req, {signal: o.signal}));
    if (rdOn()) jobs.push(TN.provider('rd').then((p) => p.sources(req, {signal: o.signal})));
    const item = (r) => {
      const label = String(r.file || r.label || typed).split('\n')[0].trim();
      const ready = isReady(r) || !!(B && r.hash && B.cached(r.hash) === true);
      return {title: label, kind: 'torrent', torrent: r, img: '', seeds: r.seeds || 0, q: r.quality || 0, ready, size: r.size || 0,
        sub: [r.quality >= 2000 ? '4K' : r.quality ? r.quality + 'p' : '', gb(r.size), r.addon || r.from || ''].filter(Boolean).join(' · '),
        ep: tv && o.episode == null ? [req.season, req.episode] : null, open: () => S.play(r, req)};
    };
    let fails = 0;
    const parts = await Promise.all(jobs.map((p) => p.then(async (rows) => {
      const l = unique(rows);
      if (B && l.length) await Promise.race([Promise.resolve(B.warm(l)).catch(() => null), new Promise((r) => setTimeout(r, 4000))]);
      if (o.onLate && l.length && !(o.signal && o.signal.aborted)) o.onLate(order(unique(l).map(item)).slice(0, LIMIT));
      return l;
    }, (e) => { if (!/^SKIP_/.test(String(e && e.code))) fails++; return []; })));
    const all = order(unique([].concat.apply([], parts)).map(item)).slice(0, LIMIT);
    if (!all.length && jobs.length && fails === jobs.length) throw new Error('torrents');
    return all;
  }
  TN.registerProvider('torrents', {kinds: ['search'], label: TN.t('tl_name'), connected: () => tb() || own() || rdOn(), link: '#/mysources', search});
})(typeof self !== 'undefined' ? self : globalThis);
