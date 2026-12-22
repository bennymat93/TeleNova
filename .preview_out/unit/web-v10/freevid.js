'use strict';
// 11.5.0: free and legal video libraries as play sources (and search results), no account and no key:
//   PeerTube  - the open federated video network, searched through Sepia Search (the PeerTube project's own index of
//               every public instance); a row plays the instance's own MP4 file or HLS playlist.
//   Wikimedia - Wikimedia Commons, public-domain and freely licensed films (WebM / Ogg, with Commons' own transcodes).
// Both answer browsers directly (CORS), so the web version, the Android app and the iPhone app ask them the same way.
// Provider 'freevid': sources(req, {signal}) -> rows for the links screen (group 'freevid'); search(q) -> cards.
// Nothing here logs a URL; nothing is extracted from a page - only the services' public JSON APIs.
(function (G) {
  const SEPIA = 'https://sepiasearch.org/api/v1/search/videos';
  const COMMONS = 'https://commons.wikimedia.org/w/api.php';
  const okUrl = (u) => /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?\//i.test(String(u || ''));
  const hostOf = (u) => { const m = /^https:\/\/([^/:?#]+)/i.exec(String(u || '')); return m ? m[1].toLowerCase() : ''; };

  // ------------------------------------------------------------ pure (node: src/qa/web/t_freevid.js)
  // the search words for a title: "Title 1999" for a film, "Title S01E02" for an episode (the full name first)
  function terms(q) {
    const t = String((q && (q.title || q.original)) || '').trim();
    if (!t) return [];
    const out = [];
    const add = (x) => { x = String(x || '').trim(); if (x && !out.includes(x)) out.push(x); };
    if (q.season != null && q.episode != null) add(t + ' S' + String(q.season).padStart(2, '0') + 'E' + String(q.episode).padStart(2, '0'));
    else if (q.year) add(t + ' ' + q.year);
    add(t);
    if (q.original && q.original !== t && /^[\x20-\x7e]+$/.test(q.original)) add(q.original);
    return out.slice(0, 3);
  }
  // Sepia Search answer -> [{uuid, host, name, secs, url, thumb}] (lives, NSFW and foreign addresses left out)
  function parseSepia(j) {
    const out = [];
    for (const d of (j && j.data) || []) {
      if (!d || d.isLive || d.nsfw || !d.uuid || !okUrl(d.url)) continue;
      const host = hostOf(d.url);
      const thumb = d.thumbnailUrl && okUrl(d.thumbnailUrl) ? d.thumbnailUrl : (d.thumbnailPath ? 'https://' + host + d.thumbnailPath : '');
      out.push({uuid: String(d.uuid), host, name: String(d.name || ''), secs: Number(d.duration) || 0, url: d.url, thumb,
        lang: d.language && d.language.id ? String(d.language.id).slice(0, 2) : ''});
    }
    return out;
  }
  // a PeerTube video's details -> the best file this device can open: {url, height, size, kind: 'mp4'|'hls'} | null
  function bestPeerFile(v, maxH) {
    maxH = maxH || 1080;
    const files = [].concat((v && v.files) || []);
    const lists = (v && v.streamingPlaylists) || [];
    lists.forEach((p) => (p.files || []).forEach((f) => files.push(f)));
    const mp4 = files.filter((f) => f && okUrl(f.fileUrl) && !/\.(mp3|m4a|ogg)$/i.test(f.fileUrl))
      .map((f) => ({url: f.fileUrl, height: Number(f.resolution && f.resolution.id) || 0, size: Number(f.size) || 0, kind: 'mp4'}))
      .filter((f) => f.height > 0);
    const fit = mp4.filter((f) => f.height <= maxH).sort((a, b) => b.height - a.height);
    if (fit.length) return fit[0];
    const hls = lists.find((p) => p && okUrl(p.playlistUrl));
    if (hls) return {url: hls.playlistUrl, height: Math.max(0, ...((hls.files || []).map((f) => Number(f.resolution && f.resolution.id) || 0))), size: 0, kind: 'hls'};
    return mp4.sort((a, b) => a.height - b.height)[0] || null;
  }
  // Commons answer (generator=search, prop=imageinfo) -> [{title, url, mime, size, height, secs, page}]
  function parseCommons(j) {
    const pages = (j && j.query && j.query.pages) || {};
    const out = [];
    for (const k of Object.keys(pages)) {
      const p = pages[k], ii = p && p.imageinfo && p.imageinfo[0];
      if (!ii || !okUrl(ii.url) || !/^video\//i.test(String(ii.mime || ''))) continue;
      const meta = {};
      (ii.metadata || []).forEach((m) => { if (m && m.name) meta[m.name] = m.value; });
      const secs = Number(meta.playtime_seconds || meta.length || ii.duration) || 0;
      out.push({title: String(p.title || '').replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' '),
        url: ii.url, mime: String(ii.mime), size: Number(ii.size) || 0, height: Number(ii.height) || 0, secs: Math.round(secs),
        page: okUrl(ii.descriptionurl) ? ii.descriptionurl : '', index: Number(p.index) || 0});
    }
    return out.sort((a, b) => a.index - b.index);
  }
  const clock = (s) => { s = Math.round(Number(s) || 0); if (!s) return ''; const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  const core = {terms, parseSepia, bestPeerFile, parseCommons, clock, SEPIA, COMMONS};
  if (typeof module === 'object' && module.exports) { module.exports = core; return; }

  const TN = G.TN;
  if (!TN) return;
  G.TNFreeVid = core;
  // the network: fetch with a time limit and the search's own signal
  async function getJson(url, signal, ms) {
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const stop = () => { try { ac && ac.abort(); } catch (e) { /* gone */ } };
    const tm = setTimeout(stop, ms || 9000);
    if (signal) { if (signal.aborted) stop(); else signal.addEventListener('abort', stop, {once: true}); }
    try {
      const r = await fetch(url, {signal: ac ? ac.signal : undefined, credentials: 'omit', headers: {Accept: 'application/json'}});
      if (!r.ok) { const e = new Error(hostOf(url) + ' ' + r.status); e.status = r.status; throw e; }
      return await r.json();
    } finally { clearTimeout(tm); }
  }
  async function peertube(q, signal) {
    const tv = q.season != null;
    const minSecs = q.runtime ? Math.round(Number(q.runtime) * 60 * 0.6) : (tv ? 15 * 60 : 40 * 60);
    const seen = new Set(), vids = [];
    const lists = await Promise.all(terms(q).map((x) => getJson(SEPIA + '?search=' + encodeURIComponent(x) + '&count=20&nsfw=false&durationMin=' + minSecs + '&sort=-match', signal).then(parseSepia, (e) => ({e}))));
    // 11.6.0: every query failed -> this service failed (each failure was an empty list, so sources() never said it)
    if (lists.length && lists.every((l) => l && l.e)) throw lists[0].e;
    lists.forEach((l) => (Array.isArray(l) ? l : []).forEach((v) => { if (!seen.has(v.uuid)) { seen.add(v.uuid); vids.push(v); } }));
    return vids.slice(0, 12);
  }
  async function commons(q, signal) {
    const tv = q.season != null;
    if (tv) return [];                              // Commons holds films and documentaries, not episodes
    const minSecs = q.runtime ? Math.round(Number(q.runtime) * 60 * 0.6) : 40 * 60;
    const t = terms(q).slice(-2);
    const lists = await Promise.all(t.map((x) => getJson(COMMONS + '?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=15&gsrsearch=' +
      encodeURIComponent(x + ' filetype:video') + '&prop=imageinfo&iiprop=url|size|mime|metadata', signal).then(parseCommons, (e) => ({e}))));
    if (lists.length && lists.every((l) => l && l.e)) throw lists[0].e;     // 11.6.0: as peertube()
    const seen = new Set(), out = [];
    lists.forEach((l) => (Array.isArray(l) ? l : []).forEach((v) => { if (!seen.has(v.url) && (!v.secs || v.secs >= minSecs)) { seen.add(v.url); out.push(v); } }));
    return out.slice(0, 8);
  }
  async function srcPlay(row, q) {
    const S = await Promise.resolve(TN.provider('sources')).catch(() => null);
    if (S && S.play) return S.play(row, q);
    return null;
  }
  async function sources(q, o) {
    const signal = o && o.signal;
    if (!q || !(q.title || q.original)) return [];
    const [pt, cm] = await Promise.all([peertube(q, signal).catch((e) => ({e})), commons(q, signal).catch((e) => ({e}))]);
    // 11.5.2: both down -> the error box, not an empty source (11.6.0: for an episode Commons is not asked: PeerTube alone decides)
    if (pt && pt.e && ((cm && cm.e) || q.season != null)) throw pt.e;
    const ptL = Array.isArray(pt) ? pt : [], cmL = Array.isArray(cm) ? cm : [];
    const rows = [];
    ptL.forEach((v) => {
      const row = {label: [v.name, 'PeerTube · ' + v.host].join(' · '), quality: 0, lang: v.lang, size: 0, dur: v.secs, status: 'direct',
        from: 'PeerTube', key: 'pt:' + v.host + ':' + v.uuid, ext: v.url, thumb: v.thumb};
      row.open = async () => {
        const d = await getJson('https://' + v.host + '/api/v1/videos/' + encodeURIComponent(v.uuid), null, 12000).catch(() => null);
        const f = d && bestPeerFile(d);
        if (!f) { if (TN.toast) TN.toast(TN.t('fv_fail')); return null; }
        return srcPlay(Object.assign({}, row, {url: f.url, size: f.size, quality: f.height, open: null}), q);
      };
      rows.push(row);
    });
    cmL.forEach((v) => rows.push({label: v.title + ' · Wikimedia Commons', quality: v.height, lang: '', size: v.size, dur: v.secs, status: 'direct',
      from: 'Wikimedia', key: 'wm:' + v.url, url: v.url, ext: v.page}));
    return rows;
  }
  // the hub search: a card for each video (plays the same way)
  async function search(text, o) {
    const q = {title: String(text || '').trim(), runtime: 2};      // any length from about a minute up
    if (!q.title) return [];
    const rows = await sources(q, o);      // 11.6.0: a failure reaches the hub (its chip says "no answer"), not "nothing"
    return rows.slice(0, 20).map((r) => ({title: r.label.split(' · ')[0], sub: [r.from, clock(r.dur)].filter(Boolean).join(' · '), img: r.thumb || '', kind: 'wide',
      open: () => (r.open ? r.open() : srcPlay(r, q))}));
  }
  TN.i18n.add({
    he: {fv_label: 'וידאו חופשי (PeerTube · Wikimedia)', fv_fail: 'הסרטון לא זמין כרגע בשרת שלו.'},
    en: {fv_label: 'Free video (PeerTube · Wikimedia)', fv_fail: 'This video is not available on its server right now.'},
    ru: {fv_label: 'Свободное видео (PeerTube · Wikimedia)', fv_fail: 'Это видео сейчас недоступно на его сервере.'},
  });
  TN.registerProvider('freevid', {kinds: ['source', 'search'], label: TN.t('fv_label'), name: 'freevid', sources, search, core});
})(typeof window !== 'undefined' ? window : globalThis);
