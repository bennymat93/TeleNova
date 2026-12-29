'use strict';
// 11.15.4 (owner: "every source, everything"): the libraries of the viewer that the general search passed over.
//   tblib   - every video file of the TorBox account: torrents, Usenet, web downloads (torbox.js library())
//   gdfiles - the video files in Google Drive this app may see (gdrive.js search())
//   shelf   - what the viewer put on the Telegram shelf: channels shown as a series, files tied to a title (tgshelf.js)
// Each is an ordinary 'search' provider with its own chip; connected() false = the chip says so and links to the place
// that connects it, idle() = nothing there at all, no chip.
(function (G) {
  const norm = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f\u0591-\u05c7'"`\u05f3\u05f4\u2019]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // every typed word begins a word of the name (or of the folder it is in); the files whose own name fits come first
  function match(list, q, nameOf, max) {
    const w = norm(q).split(' ').filter((x) => x.length > 1 || /\d/.test(x));
    if (!w.length) return [];
    const has = (s) => { const n = ' ' + norm(s); return w.every((x) => n.includes(' ' + x)); }, a = [], b = [];
    for (const x of list || []) { const n = nameOf(x); if (has(n[0])) a.push(x); else if (n[1] && has(n[0] + ' ' + n[1])) b.push(x); }
    return a.concat(b).slice(0, max || 120);
  }
  // a file of a pack named only by its number ("S01E03.mkv", "03.mkv") carries the pack's name
  const fullName = (name, pack) => (pack && norm(String(name).replace(/\.[a-z0-9]{2,4}$/i, '')).split(' ').filter((x) => /[^\d]/.test(x) && !/^(?:s\d+(?:e\d+)?|e\d+|ep|episode|season|\d+p|x26[45])$/.test(x)).length < 1
    ? String(pack).replace(/[\s._-]*(?:s\d{1,2}(?:[\s._-]*-?[\s._-]*s\d{1,2})?|season[\s._-]*\d+|complete)\b.*$/i, '') + ' ' + name : name);
  // does a file name say this episode? ("S02E05", "2x05", "S02E05E06", a span "S02E04-E06", "Season 2 Episode 5", "עונה 2 פרק 5");
  // q = {season, episode}. pack: the name of the folder it is in: "05.mkv" of "Show S02" is episode 5 of season 2
  const SEASON = /(?:^|[^\p{L}\p{N}])(?:s|season|עונה|сезон)[\s._-]*(\d{1,2})(?!\d)/giu;
  const isEpisode = (name, q, pack) => {
    const s = String(name), S = +q.season, E = +q.episode;
    let said = false;
    for (const m of s.matchAll(/(?:^|[^a-z0-9])s(\d{1,2})[ ._-]{0,3}e(\d{1,3})((?:[ ._-]?e\d{1,3}(?!\d))*)(?:[ ._]{0,2}-[ ._]{0,2}(\d{1,3})(?!\d|p))?/gi)) {
      said = true;
      const more = (m[3].match(/\d+/g) || []).map(Number).concat(m[4] ? [+m[4]] : []);
      if (+m[1] === S && E >= +m[2] && E <= Math.max(+m[2], ...more)) return true;
    }
    for (const m of s.matchAll(/(?:^|[^a-z0-9])(\d{1,2})x(\d{2,3})(?![a-z0-9])/gi)) { said = true; if (+m[1] === S && +m[2] === E) return true; }
    for (const m of s.matchAll(/(?:^|[^\p{L}\p{N}])(?:season|עונה|сезон)[\s._-]*(\d{1,2})[\s._,-]+(?:episode|ep|פרק|серия)[\s._-]*(\d{1,3})(?!\d)/giu)) { said = true; if (+m[1] === S && +m[2] === E) return true; }
    if (said || !pack) return false;
    if (isEpisode(pack, q)) return true;             // (Usenet: the release is named, the file in it is not)
    // only the episode is in the name: the season comes from the pack, when the pack says exactly one
    const inPack = Array.from(new Set(Array.from(String(pack).matchAll(SEASON), (m) => +m[1])));
    if (inPack.length !== 1 || inPack[0] !== S || /s\d{1,2}[\s._]*-[\s._]*s?\d{1,2}(?!\d)/i.test(pack)) return false;
    const base = s.split('/').pop(), e = /^\s*(?:e|ep|episode|פרק|серия)?[\s._-]*(\d{1,3})(?=[\s._-]|$)/iu.exec(base) || /(?:^|[^\p{L}\p{N}])(?:e|ep|episode|פרק|серия)[\s._-]*(\d{1,3})(?!\d)/iu.exec(base);
    return !!e && +e[1] === E;
  };
  const pure = {norm, match, fullName, isEpisode};
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }
  const TN = G.TN;
  if (!TN) return;
  TN.i18n.add({he: {ml_shelf: 'מדף הטלגרם'}, en: {ml_shelf: 'Telegram shelf'}, ru: {ml_shelf: 'Полка Telegram'}});
  const sizeOf = (b) => (!b ? '' : b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB');
  const said = (e) => { if (TN.toast) TN.toast((e && e.message) || TN.t('core_load_fail'), {kind: 'error'}); };

  // ---- TorBox
  const tbOn = () => { const v = TN.get('tb_enabled', false); return (v === true || v === 'true') && !!TN.get('tb_token', ''); };
  TN.registerProvider('tblib', {
    kinds: ['search'], label: 'TorBox', connected: tbOn, link: '#/services',
    async search(q, o) {
      if (!tbOn()) return [];
      const T = await TN.provider('torbox');
      if (!T || !T.library) return [];
      const all = await T.library({signal: o && o.signal});
      return match(all, q, (x) => [x.title, x.pack], o && o.limit).map((x) => {
        const title = fullName(x.title, x.pack);
        return {title, sub: [sizeOf(x.size), x.kind === 'usenet' ? 'Usenet' : x.kind === 'webdl' ? 'Web' : ''].filter(Boolean).join(' · '), kind: x.kind === 'torrents' ? 'torrent' : 'download', size: x.size, hash: x.hash, ready: true, open: async () => {
          try {
            const url = await T.libUrl(x), S = await TN.provider('sources');
            await S.play({label: title, url, quality: 0, lang: '', size: x.size, status: 'direct', from: 'TorBox', group: 'torbox'}, {title});
          } catch (e) { said(e); }
        }};
      });
    },
  });

  // ---- Google Drive (a signed-in browser holds a refresh token or a token that did not run out; nothing is loaded for others)
  const gd = () => TN.provider('gdrive').catch(() => null);
  const gdOn = () => { try { return !!localStorage.getItem('tn_gd_rt') || (JSON.parse(localStorage.getItem('tn_gd_tok') || 'null') || {}).until > Date.now() + 30000; } catch (e) { return false; } };
  TN.registerProvider('gdfiles', {
    kinds: ['search'], label: 'Google Drive', connected: gdOn, link: '#/gdrive',
    async search(q, o) {
      if (!gdOn()) return [];
      const D = await gd();
      if (!D || !D.search) return [];
      return (await D.search(q, o && o.signal)).map((f) => ({title: String(f.name || ''), sub: sizeOf(Number(f.size) || 0), kind: 'download', size: Number(f.size) || 0, open: () => Promise.resolve(D.play(f)).catch(said)}));
    },
  });

  // ---- the Telegram shelf (kept on this device: no request)
  const items = (p) => { const s = (TN.get('tg_shelf', null) || {}).items || {}; return Object.keys(s).filter((k) => k.slice(0, 2) === p + ':').map((k) => Object.assign({key: k}, s[k])); };
  TN.registerProvider('shelf', {
    kinds: ['search'], label: TN.t('ml_shelf'), idle: () => !items('s').length && !items('t').length,
    async search(q) {
      const out = match(items('s'), q, (s) => [s.name, [].concat(s.kw || []).join(' ')]).map((s) => {
        const href = TN.link('shelf', {v: 'series', id: s.key.slice(2)}), tm = Number(s.tm) || 0;
        // (a series tied to a catalogue title is one card with it; its own page holds the channel's episodes)
        return {title: s.name, sub: s.ct || '', img: s.po ? TN.tmdbImg(s.po, 'w342') : '', kind: '', href, open: () => TN.go(href), meta: {type: 'tv', tmdb: tm ? 'sh' + tm : 0, year: null, names: [s.name], shelf: true}};
      });
      const tied = match(items('t'), q, (x) => [x.n, x.f]);
      if (!tied.length) return out;
      const Sh = await TN.provider('tgshelf').catch(() => null);
      if (!Sh || !Sh.tagRowOf) return out;
      return out.concat(tied.map((x) => { const r = Sh.tagRowOf(x.key, x); return {title: r.file || x.n, sub: [sizeOf(r.size), r.chat_title].filter(Boolean).join(' · '), kind: 'tg', tg: r, open: async () => { const S = await TN.provider('tgsearch'); if (S) S.play(r, x.n || '', {rows: [r]}); }}; }));
    },
  });
  G.TNMyLib = pure;
})(typeof self !== 'undefined' ? self : globalThis);
