'use strict';
// 11.15.1 (owner): search results as an ordered list, not loose files. Every file goes to ONE folder: a series (its
// seasons and episodes inside, one row per episode), a film (its versions inside), "not identified" or "short clips"
// (both closed, at the end). A folder carries the title's picture, year, rating and description from the catalogue.
//   pure (self.TNResGroup.core, tested by t_resgroup.js): infoOf, build, episodes, isClip
//   mount(box, o) -> {add(items), rematch(), count()}   used by the Telegram search and the search page (hub.js)
//     item = {raw, caption, secs, size, sub, play()}; o = {row(item, label) -> element, match(info) -> title | null,
//     lookup: false to ask no catalogue, on() after every drawing}
(function (G) {
  const str = (v) => (v == null ? '' : String(v));
  const CLIP_S = 12 * 60, CLIP_B = 60e6;
  const keyOf = (s) => (str(s).normalize('NFKD').replace(/[\u0300-\u036f\u0591-\u05c7'"\u05f3\u05f4\u2019]/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).join(' ').replace(/^(?:the|a|an) (?=.)/, '');
  const num = (v) => (v == null || v === '' || !isFinite(v) ? null : +v);
  // names a phone or an app gives by itself: never asked in a catalogue
  const NONAME = /^(?:vid|video|img|mov|movie|film|clip|file|document|screen ?record(?:ing)?|whatsapp video|telegram video|rec|sample|part|סרטון|וידאו|סרט|видео|фильм)?[\s\d._:()-]*$/i;

  // a file -> {name, year, season, episode, pack, q}
  function infoOf(it, M) {
    const raw = str(it.raw).trim();
    let p = null;
    try { p = M && M.parse ? M.parse(/\.[a-z0-9]{2,4}$/i.test(raw) ? raw : raw + '.mkv', str(it.caption)) : null; } catch (e) { p = null; }
    if (!p) return {name: raw, year: null, season: null, episode: null, pack: false, q: 0};
    const s = num(p.season != null ? p.season : p.season_hint), e = num(p.episode);
    return {name: str(p.title).trim() || (p.titles && str(p.titles[0]).trim()) || '', year: num(p.year), season: s, episode: e, pack: !!p.season_pack, q: num(p.quality) || num(it.q) || 0};
  }
  // too short to be a film; an episode is judged by its number, not its length (children's series have 7 minutes)
  function isClip(it, i) {
    if (i.season != null || i.episode != null || i.pack) return false;
    const s = +it.secs || 0, b = +it.size || 0;
    return s > 0 ? s < CLIP_S : b > 0 && b < CLIP_B;
  }
  const longFilm = (it) => (+it.secs || 0) >= 40 * 60 || (!(+it.secs > 0) && (+it.size || 0) >= 5e8);
  // -> the folder a file starts in, before a catalogue was asked
  function placeOf(it, i) {
    if (isClip(it, i)) return {k: 'clips', kind: 'clips', name: ''};
    const nk = keyOf(i.name), tv = i.season != null || i.episode != null || i.pack;
    if (!nk || NONAME.test(i.name)) return {k: 'other', kind: 'other', name: ''};
    return tv ? {k: 'tv:' + nk, kind: 'tv', name: i.name, year: null} : {k: 'movie:' + nk + ':' + (i.year || ''), kind: 'movie', name: i.name, year: i.year};
  }
  // files -> [{k, kind, name, year, items: [{it, i}]}], first seen first
  function build(items, M) {
    const by = new Map();
    for (const it of items || []) {
      const i = infoOf(it, M), p = placeOf(it, i);
      if (!by.has(p.k)) by.set(p.k, Object.assign({items: []}, p));
      by.get(p.k).items.push({it, i});
    }
    return [...by.values()];
  }
  const better = (a, b) => (b.it.he ? 1 : 0) - (a.it.he ? 1 : 0) || b.i.q - a.i.q || (+b.it.size || 0) - (+a.it.size || 0);
  // the files of a series -> [{season, eps: [{episode, files}]}]; whole seasons (episode null) first in their season, no season last
  function episodes(list) {
    const S = new Map();
    for (const x of list) {
      const s = x.i.season == null ? -1 : x.i.season, e = x.i.episode == null ? -1 : x.i.episode;
      if (!S.has(s)) S.set(s, new Map());
      if (!S.get(s).has(e)) S.get(s).set(e, []);
      S.get(s).get(e).push(x);
    }
    const last = (n) => (n < 0 ? 1e6 : n);
    return [...S.entries()].sort((a, b) => last(a[0]) - last(b[0])).map(([s, m]) => ({season: s < 0 ? null : s,
      eps: [...m.entries()].sort((a, b) => a[0] - b[0]).map(([e, f]) => ({episode: e < 0 ? null : e, files: f.sort(better)}))}));
  }
  const core = {infoOf, isClip, placeOf, build, episodes, keyOf, longFilm};
  if (typeof module === 'object' && module.exports) module.exports = core;
  const TN = G.TN;
  if (!TN || !TN.i18n) return;

  TN.i18n.add({
    he: {rg_tv: 'סדרות', rg_movie: 'סרטים', rg_other: 'סרטונים שלא זוהו', rg_clips: 'סרטונים קצרים', rg_k_tv: 'סדרה', rg_k_movie: 'סרט', rg_files: 'קבצים: %s', rg_eps: 'פרקים: %s', rg_seasons: 'עונות: %s',
      rg_season: 'עונה %s', rg_noseason: 'פרקים בלי מספר עונה', rg_ep: 'פרק %s', rg_pack: 'עונה שלמה או כמה פרקים', rg_more: 'גרסאות נוספות: %s', rg_less: 'הסתרת הגרסאות', rg_page_tv: 'לעמוד הסדרה', rg_page_movie: 'לעמוד הסרט', rg_nodesc: 'אין תיאור.'},
    en: {rg_tv: 'Series', rg_movie: 'Films', rg_other: 'Videos not identified', rg_clips: 'Short clips', rg_k_tv: 'Series', rg_k_movie: 'Film', rg_files: 'Files: %s', rg_eps: 'Episodes: %s', rg_seasons: 'Seasons: %s',
      rg_season: 'Season %s', rg_noseason: 'Episodes without a season number', rg_ep: 'Episode %s', rg_pack: 'A whole season or several episodes', rg_more: 'More versions: %s', rg_less: 'Hide the versions', rg_page_tv: 'Open the series page', rg_page_movie: 'Open the film page', rg_nodesc: 'No description.'},
    ru: {rg_tv: 'Сериалы', rg_movie: 'Фильмы', rg_other: 'Неопознанные видео', rg_clips: 'Короткие ролики', rg_k_tv: 'Сериал', rg_k_movie: 'Фильм', rg_files: 'Файлов: %s', rg_eps: 'Серий: %s', rg_seasons: 'Сезонов: %s',
      rg_season: 'Сезон %s', rg_noseason: 'Серии без номера сезона', rg_ep: 'Серия %s', rg_pack: 'Весь сезон или несколько серий', rg_more: 'Другие версии: %s', rg_less: 'Скрыть версии', rg_page_tv: 'Страница сериала', rg_page_movie: 'Страница фильма', rg_nodesc: 'Нет описания.'},
  });
  const t = TN.t;
  const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };

  // ------------------------------------------------------------ the catalogue: name -> title. Kept for this visit.
  const found = new Map(), waiting = [];
  let running = 0;
  const pooled = (fn) => new Promise((ok) => { waiting.push(() => fn().catch(() => null).then((v) => { running--; ok(v); next(); })); next(); });
  function next() { while (running < 3 && waiting.length) { running++; waiting.shift()(); } }
  const fits = (names, name, M) => names.some((x) => x && (keyOf(x) === keyOf(name) || (M && M.titleSimilarity && M.titleSimilarity(name, x) >= 0.9)));
  function lookup(kind, name, year, M) {
    const k = [TN.lang(), kind, keyOf(name), year || ''].join('|');
    if (!found.has(k)) {
      const p = pooled(() => ask(kind, name, year, M));
      found.set(k, p);
      p.then((v) => { if (!v) found.delete(k); });          // a miss may be the network: asked again by the next search
    }
    return found.get(k);
  }
  async function ask(kind, name, year, M) {
    const tv = kind === 'tv', dateOf = (x) => +str(x.release_date || x.first_air_date).slice(0, 4) || null;
    const near = (x) => tv || !year || !dateOf(x) || Math.abs(dateOf(x) - year) <= 1;
    if (!TN.hasTmdbKey()) {
      const C = await TN.provider('catalog'), l = C && C.cineSearch ? await C.cineSearch(kind, name) : [];
      const x = (l || []).find((y) => near(y) && fits([y.title || y.name], name, M));
      return x ? {key: kind + ':' + x.id, kind, title: x.title || x.name, year: dateOf(x), img: x.poster || '', overview: x.overview || '', rating: +x.vote_average || 0, open: () => (tv ? TN.go(C.link({m: 'tv', v: 'cseasons', id: x.id})) : C.openCine(x))} : null;
    }
    const get = async (o) => ((await TN.tmdb('/search/' + kind, Object.assign({query: name, include_adult: 'false'}, o))) || {}).results || [];
    const l = await get();
    if (!l.length) return null;
    let x = l.find((y) => near(y) && fits([y.title || y.name, y.original_title || y.original_name], name, M)), en = null;
    if (!x || !x.overview) {                                 // the English names (a Hebrew interface gets Hebrew ones) and the English description
      en = await get({language: 'en-US'}).catch(() => []);
      const y = x ? en.find((z) => z.id === x.id) : en.find((z) => near(z) && fits([z.title || z.name], name, M));
      if (!x && y) x = l.find((z) => z.id === y.id) || y;
      en = y || null;
    }
    if (!x) return null;
    return {key: kind + ':' + x.id, kind, title: x.title || x.name, year: dateOf(x), img: x.poster_path ? TN.tmdbImg(x.poster_path, 'w342') : '', overview: x.overview || (en && en.overview) || '', rating: +x.vote_average || 0, open: () => TN.go('#/title/' + kind + '/' + x.id)};
  }

  function css() {
    if (document.getElementById('rg_css')) return;
    const s = document.createElement('style');
    s.id = 'rg_css';
    s.textContent = '.rg h2{margin:18px 0 8px}.rg_l{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:12px;align-items:start}.rg_f{min-width:0;border:1px solid var(--line,rgba(127,127,127,.3));border-radius:var(--r,14px);background:var(--panel,rgba(127,127,127,.07));overflow:hidden}' +
      '.rg_f.open{grid-column:1/-1}.rg_h{display:flex;gap:12px;width:100%;padding:10px;border:0;background:none;color:inherit;font:inherit;text-align:start;cursor:pointer;min-height:64px}.rg_h:hover{background:var(--panel-hi,rgba(127,127,127,.14))}' +
      '.rg_h:focus-visible,html[data-shell="tv"] .rg_h:focus{outline:3px solid var(--focus,#ffc857);outline-offset:-3px}.rg_p{flex:none;width:84px;height:126px;border-radius:8px;background:var(--s2,rgba(127,127,127,.2)) center/cover no-repeat;display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:700}' +
      '.rg_f.plain .rg_p{width:44px;height:44px;font-size:20px}.rg_t{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:4px}.rg_t b{font-size:var(--fs-3,16px);overflow-wrap:anywhere}.rg_t small{opacity:.8}' +
      '.rg_o{font-size:var(--fs-2,14px);opacity:.85;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}.rg_f.open .rg_o{-webkit-line-clamp:12}.rg_a{flex:none;align-self:center;opacity:.6;transition:transform .15s}.rg_f.open .rg_a{transform:rotate(180deg)}' +
      '.rg_b{padding:0 10px 10px;display:flex;flex-direction:column;gap:6px}.rg_b[hidden]{display:none}.rg_b h3{margin:10px 0 2px;font-size:var(--fs-2,15px)}.rg_v{display:flex;flex-direction:column;gap:6px;margin-inline-start:18px}.rg_s{align-self:flex-start}' +
      'html[dir="rtl"] .rg_t>*{text-align:right}html[data-shell="tv"] .rg_p{width:6rem;height:9rem}html[data-shell="tv"] .rg_l{grid-template-columns:repeat(auto-fill,minmax(26rem,1fr))}';
    document.head.append(s);
  }

  function mount(box, o) {
    css();
    const M = G.TNMatcher || null, groups = new Map(), secs = {};
    const root = el('div', 'rg');
    box.append(root);
    for (const k of ['tv', 'movie', 'other', 'clips']) {
      const s = el('section'), h = el('h2'), l = el('div', 'rg_l');
      s.hidden = true;
      if (k === 'tv' || k === 'movie') s.append(h);
      s.append(l); root.append(s);
      secs[k] = {s, h, l};
    }
    const alive = () => root.isConnected;
    function counts() {
      for (const k of ['tv', 'movie', 'other', 'clips']) {
        const n = secs[k].l.childElementCount;
        secs[k].s.hidden = !n;
        secs[k].h.innerHTML = `<span dir="auto">${TN.esc(t('rg_' + k))}</span> <small>${n}</small>`;
      }
      if (o.on) o.on();
    }
    function open(g, on) {
      g.open = on;
      g.el.classList.toggle('open', on);
      g.head.setAttribute('aria-expanded', String(on));
      g.body.hidden = !on;
      if (on) fill(g); else g.body.textContent = '';
    }
    function make(g) {
      g.el = el('div', 'rg_f'); g.head = el('button', 'rg_h'); g.head.type = 'button';
      g.pic = el('span', 'rg_p'); g.pic.setAttribute('aria-hidden', 'true');
      const tx = el('span', 'rg_t'), a = el('span', 'rg_a', '▾');
      a.setAttribute('aria-hidden', 'true');
      g.ttl = el('b'); g.ttl.dir = 'auto'; g.info = el('small'); g.info.dir = 'auto'; g.desc = el('span', 'rg_o'); g.desc.dir = 'auto';
      tx.append(g.ttl, g.info, g.desc);
      g.head.append(g.pic, tx, a);
      g.head.setAttribute('data-key', 'rg:' + g.k);
      g.head.onclick = () => open(g, !g.open);
      g.body = el('div', 'rg_b'); g.body.hidden = true;
      g.el.append(g.head, g.body);
      g.head.setAttribute('aria-expanded', 'false');
    }
    function paint(g) {
      if (!g.el) make(g);
      const m = g.meta, plain = g.kind === 'other' || g.kind === 'clips', eps = g.kind === 'tv' ? episodes(g.items) : [];
      g.el.classList.toggle('plain', plain);
      const title = plain ? t('rg_' + g.kind) : m ? m.title : g.name;
      g.ttl.textContent = title;
      const nEp = eps.reduce((n, s) => n + s.eps.filter((e) => e.episode != null).length, 0), nS = eps.filter((s) => s.season != null).length;
      g.info.textContent = (plain ? [] : [t('rg_k_' + g.kind), (m && m.year) || g.year || '', m && m.rating > 0 ? '★ ' + m.rating.toFixed(1) : '', nS ? t('rg_seasons', nS) : '', nEp ? t('rg_eps', nEp) : '']).concat(t('rg_files', g.items.length)).filter(Boolean).map((x) => str(x).replace(/: /, ':\u00a0')).join(' · ');
      g.desc.textContent = plain || !g.asked ? '' : (m && m.overview) || t('rg_nodesc');
      const img = m && m.img && m.img !== 'icon.png' ? m.img : '';
      if (img) { g.pic.textContent = ''; if (g.img !== img) { g.img = img; TN.paint(g.pic, img); } } else if (!img) g.pic.textContent = plain ? (g.kind === 'clips' ? '✂' : '🎞') : (Array.from(title)[0] || '').toUpperCase();
      const home = secs[g.kind].l;
      if (g.el.parentNode !== home) { const f = g.el.contains(document.activeElement) ? document.activeElement : null; home.append(g.el); if (f) f.focus({preventScroll: true}); }
    }
    function rows(into, list, label) {
      list.forEach((x) => into.append(o.row(x.it, label ? label(x) : '')));
    }
    function fill(g) {
      const b = g.body;
      b.textContent = '';
      if (g.meta && g.meta.open && (g.kind === 'tv' || g.kind === 'movie')) { const p = TN.button('btn ghost rg_s', t('rg_page_' + g.kind), () => g.meta.open()); b.append(p); }
      if (g.kind !== 'tv') return rows(b, g.items.slice().sort(better));
      const S = episodes(g.items);
      for (const s of S) {
        if (S.length > 1 || s.season != null) b.append(el('h3', '', s.season == null ? t('rg_noseason') : t('rg_season', s.season)));
        for (const e of s.eps) {
          const label = e.episode == null ? t('rg_pack') : t('rg_ep', e.episode);
          if (e.episode == null) { rows(b, e.files); continue; }          // packs differ by their own names
          b.append(o.row(e.files[0].it, label));
          if (e.files.length < 2) continue;
          const v = el('div', 'rg_v'), m = TN.button('chip rg_s', t('rg_more', e.files.length - 1), () => {
            const on = !v.childElementCount;
            v.textContent = '';
            if (on) rows(v, e.files.slice(1), () => label);
            m.textContent = on ? t('rg_less') : t('rg_more', e.files.length - 1);
            m.setAttribute('aria-expanded', String(on));
          });
          m.setAttribute('aria-expanded', 'false');
          b.append(m, v);
        }
      }
    }
    // a folder whose title is known: the folders of one title become one ("Fauda" and "פאודה")
    function settle(g, meta) {
      g.asked = true;
      // a "film" no catalogue knows stays a film only when it is as long as one
      const lost = !meta && g.kind === 'movie' && !g.items.some((x) => longFilm(x.it));
      if (lost && !groups.has('other')) { const r = {k: 'other', kind: 'other', name: '', items: [], asked: true}; groups.set('other', r); }
      if (meta || lost) {
        g.meta = meta;
        const twin = lost ? groups.get('other') : [...groups.values()].find((x) => x !== g && x.meta && x.meta.key === meta.key);
        if (twin) {
          const had = g.el && g.el.contains(document.activeElement);
          twin.items.push(...g.items); twin.asked = true;
          groups.delete(g.k); groups.set(g.k, twin);
          if (g.el) g.el.remove();
          paint(twin);
          if (twin.open && !twin.body.contains(document.activeElement)) fill(twin);
          if (had) twin.head.focus({preventScroll: true});
          return;
        }
      }
      paint(g);
    }
    const uniq = () => [...new Set(groups.values())];
    function known(g) {
      const T = o.match && g.kind !== 'other' && g.kind !== 'clips' ? o.match(g.items[0].i) : null, m = T && T.meta;
      if (!T) return null;
      const kind = m && m.type === 'tv' ? 'tv' : 'movie';
      return {key: kind + ':' + ((m && (m.tmdb || m.imdb)) || T.k), kind, title: T.title, year: (m && m.year) || null, img: T.img || '', overview: (m && m.overview) || '', rating: +(m && m.rating) || 0, open: () => T.open()};
    }
    function identify(g) {
      if (g.kind !== 'tv' && g.kind !== 'movie') { g.asked = true; return; }
      const k = known(g);
      if (k) return settle(g, k);
      if (o.lookup === false || g.busy) return;
      g.busy = true;
      lookup(g.kind, g.name, g.year, M).then((m) => {
        g.busy = false;
        if (!alive() || g.meta || !groups.has(g.k)) return;
        settle(g, m); counts();
      });
    }
    function add(items) {
      const fresh = [];
      for (const n of build(items, M)) {
        const g = groups.get(n.k);
        if (!g) { groups.set(n.k, n); fresh.push(n); paint(n); continue; }
        g.items.push(...n.items);
        paint(g);
        if (g.open) {                                    // an open folder: redrawn only when the focus is not inside it
          if (!g.body.contains(document.activeElement)) fill(g); else g.stale = true;
        }
      }
      fresh.forEach(identify);
      counts();
    }
    root.addEventListener('focusout', () => setTimeout(() => uniq().forEach((g) => { if (g.stale && g.open && !g.body.contains(document.activeElement)) { g.stale = false; fill(g); } }), 0));
    return {add, count: () => uniq().length, rematch() { uniq().forEach((g) => { if (!g.meta) { const k = known(g); if (k) settle(g, k); } }); counts(); }};
  }
  G.TNResGroup = {core, mount};
})(typeof self !== 'undefined' ? self : this);
