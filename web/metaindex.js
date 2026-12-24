'use strict';
// V9.4 (9.4.0): the open metadata index (TeleNova/catalog/v1, schema in src/tools/catalog/SCHEMA.md) - browse, search,
// exact counts and a keyless detail sheet over ~500k open titles (Wikidata CC0, TVmaze CC BY-SA, anime-offline-database
// ODbL, Internet Archive). The index holds NO TMDB content (TMDB terms: no shared cached data sets); with the viewer's own
// TMDB key the cards are upgraded live (poster + localised name) and #/browse can walk all of TMDB /discover instead.
// Page: #/browse/<type=m|s|a|p&g=<genre>&c=<ISO2>&l=<lang>&d=<decade>&y=<year>&he=1&q=<text>&src=open|tmdb>
// Provider 'metaindex' (kinds ['search']): manifest(), part(p), cursor(filter), filter(filter) (async iterator), search(q),
// count(filter), details(row), imgUrl(row), norm(s), base(). Pure helpers are require()-able in node (tests).
(function (G) {
  const BASE = 'https://bennymat93.github.io/TeleNova/catalog/v1/';   // 9.4.3: inside the TeleNova site (cat_base overrides)
  const REC = 16;
  const TYPES = {m: 1, movie: 1, s: 2, tv: 2, series: 2, a: 3, anime: 3, p: 4, pd: 4};
  const FINAL = {'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ'};

  // ---- pure helpers (the same normalisation as src/tools/catalog and Kodi catindex.py)
  function norm(s) {
    let x = String(s == null ? '' : s).normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
    x = x.replace(/[ךםןףץ]/g, (c) => FINAL[c]).replace(/ё/g, 'е');
    return x.replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter((t) => Array.from(t).length >= 2);
  }
  const hex = (cps) => cps.map((c) => c.codePointAt(0).toString(16).padStart(4, '0')).join('');
  function keyOf(token) {
    const cps = Array.from(token);
    return cps.length === 2 ? hex(cps) + '_' : hex(cps.slice(0, 3));
  }
  const pad = (p) => 'p' + String(p).padStart(3, '0');
  function decode(buf, i) {
    const v = new DataView(buf, i * REC, REC);
    const y = v.getUint8(1);
    return {type: v.getUint8(0), year: y ? 1870 + y : 0, genres: v.getUint32(2, true), country: v.getUint16(6, true), country2: v.getUint16(8, true),
      lang: v.getUint16(10, true), flags: v.getUint8(12), imgKind: v.getUint8(13)};
  }
  // filter -> compiled test (indices against the manifest's dictionaries); null = the filter cannot match anything
  function compile(f, man) {
    f = f || {};
    const d = (man && man.dict) || {genre: [], country: [], lang: []};
    const c = {type: f.type ? TYPES[f.type] || 0 : 0, gbit: -1, ci: 0, li: 0, y0: 0, y1: 0, he: !!f.hasHe || f.he === '1' || f.he === true};
    if (f.type && !c.type) return null;
    if (f.genre || f.g) { const i = d.genre.indexOf(f.genre || f.g); if (i < 0) return null; c.gbit = i; }
    if (f.country || f.c) { const i = d.country.indexOf(String(f.country || f.c).toUpperCase()); if (i < 0) return null; c.ci = i + 1; }
    if (f.lang || f.l) { const i = d.lang.indexOf(f.lang || f.l); if (i < 0) return null; c.li = i + 1; }
    const yr = +(f.year || f.y || 0), dec = +(f.decade || f.d || 0);
    if (yr) { c.y0 = c.y1 = yr; } else if (dec) { c.y0 = dec; c.y1 = dec + 9; }
    c.flag = (+f.flag || 0) & 255;   // 9.4.1: record flags that must all be set (1 he, 2 ru, 4 img, 8 tmdb, 16 imdb, 32 hewiki, 64 series with counted episodes)
    return c;
  }
  // ---- 9.4.1 (4יז): the Global catalogue switches. Master 'gcat_on' + one per part; the same ids in Kodi (nova
  // settings.xml) and in twins.js, so they sync. Off = the app as before 9.4 (TMDB / Cinemeta only).
  const OPEN_PARTS = ['wikidata', 'tvmaze', 'animedb', 'archive'];
  const GC_PARTS = OPEN_PARTS.concat(['tmdb']);
  // the sources a record comes from: its key (primary source) plus every source id it carries
  function srcsOf(ids) {
    ids = ids || [];
    const k = String(ids[0] || ''), out = [];
    if (/^wQ\d/.test(k)) out.push('wikidata');
    if (/^t\d/.test(k) || +ids[3]) out.push('tvmaze');
    if (/^n[mk]?\d/.test(k) || +ids[4]) out.push('animedb');
    if (/^i./.test(k) || ids[5]) out.push('archive');
    return out;
  }
  // get(k, default) -> {on, parts: {wikidata: bool, ...}, all: every open part on}
  function activeParts(get) {
    const on = get('gcat_on', true) !== false && get('gcat_on', true) !== 'false';
    const parts = {};
    GC_PARTS.forEach((p) => { const v = get('gcat_' + p, true); parts[p] = on && v !== false && v !== 'false'; });
    return {on, parts, all: on && OPEN_PARTS.every((p) => parts[p]), any: on && OPEN_PARTS.some((p) => parts[p])};
  }
  // a record is shown when at least one of its sources is on (a record no source claims follows the master)
  function allowIds(ids, act) {
    if (!act || act.all) return true;
    if (!act.any) return false;
    const s = srcsOf(ids);
    return !s.length || s.some((p) => act.parts[p]);
  }
  function test(rec, c) {
    if (c.type && rec.type !== c.type) return false;
    if (c.gbit >= 0 && !((rec.genres >>> c.gbit) & 1)) return false;
    if (c.ci && rec.country !== c.ci && rec.country2 !== c.ci) return false;
    if (c.li && rec.lang !== c.li) return false;
    if (c.y0 && (rec.year < c.y0 || rec.year > c.y1)) return false;
    if (c.he && !(rec.flags & 1)) return false;
    if (c.flag && (rec.flags & c.flag) !== c.flag) return false;
    return true;
  }
  // which parts may hold matches (manifest.facetParts); all parts when the manifest has no list for that facet
  function partsFor(f, man) {
    f = f || {};
    let all = [];
    for (let i = 0; i < ((man && man.parts) || 0); i++) all.push(i);
    const fp = (man && man.facetParts) || {};
    const want = [['g', f.genre || f.g], ['c', f.country ? String(f.country).toUpperCase() : f.c ? String(f.c).toUpperCase() : ''], ['l', f.lang || f.l],
      ['d', f.decade || f.d || (f.year || f.y ? String(Math.floor(+(f.year || f.y) / 10) * 10) : '')]];
    for (const [k, v] of want) {
      if (!v || !fp[k] || !Object.keys(fp[k]).length) continue;
      const ok = new Set(fp[k][String(v)] || []);
      all = all.filter((p) => ok.has(p));
    }
    return all;
  }
  function imgUrl(ids, rec) {
    if (!ids || !rec) return '';
    const tt = ids[2], ia = ids[5], path = String(ids[7] || '');
    const abs = /^https:\/\//.test(path) ? path : '';
    switch (rec.imgKind) {
      case 1: return /^tt\d+$/.test(tt) ? 'https://images.metahub.space/poster/medium/' + tt + '/img' : '';
      case 2: return abs || (path ? 'https://static.tvmaze.com' + (path[0] === '/' ? '' : '/') + path : '');
      case 3: return abs || (path ? 'https://cdn.myanimelist.net' + (path[0] === '/' ? '' : '/') + path : '');
      case 4: return ia ? 'https://archive.org/services/img/' + encodeURIComponent(ia) : '';
      default: return '';
    }
  }
  // sorted ascending rank lists -> intersection
  // search file path: flat search/<key>.json, or (manifest.search.nest) search/<c1>/<c2>/<c3 or _>.json + ?o=<order>
  function searchPath(k, man) {
    const s = (man && man.search) || {};
    const rel = s.nest ? 'search/' + k.slice(0, 4) + '/' + k.slice(4, 8) + '/' + (k.slice(8) || '_') + '.json' : 'search/' + k + '.json';
    return rel + (man && man.order ? '?o=' + encodeURIComponent(man.order) : '');
  }
  function intersect(lists) {
    if (!lists.length) return [];
    lists = lists.slice().sort((a, b) => a.length - b.length);
    let out = lists[0];
    for (let k = 1; k < lists.length; k++) { const s = new Set(lists[k]); out = out.filter((r) => s.has(r)); }
    return out;
  }
  // index core over an io {json(url, o), bin(url)} (the browser's fetch, or a fixture in the tests)
  function makeIndex(io, base, actFn) {
    const act = () => (actFn ? actFn() : null);
    let manP = null;
    const partP = new Map(), nameP = new Map(), searchP = new Map();
    const url = (p) => base() + p;
    function manifest(fresh) {
      if (!manP || fresh) {
        const p = io.json(url('manifest.json'), {fresh: true});
        manP = p;
        p.catch(() => { if (manP === p) manP = null; });
      }
      return manP;
    }
    function once(map, k, mk) { if (!map.has(k)) { const p = mk(); map.set(k, p); p.catch(() => map.delete(k)); } return map.get(k); }
    // 9.4.3: part URLs carry the file hash from manifest.files (a cached URL never mixes two orders); none = plain URL
    const purl = (m, rel) => url(rel) + (m && m.files && m.files[rel] ? '?h=' + m.files[rel] : '');
    const core = (p) => once(partP, p, () => manifest().then((m) => Promise.all([io.bin(purl(m, 'core/' + pad(p) + '.bin')), io.json(purl(m, 'ids/' + pad(p) + '.json'))])).then(([b, ids]) => ({b, ids})));
    // 11.13.0: a part that is not there (404) is kept as empty; any other failure (offline, a timeout, a 5xx) is not kept:
    // names and search answered [] from then on for the whole visit - titles without a name, a search that found nothing
    // even after the network came back
    const gone = (e) => /\b404\b/.test(String((e && e.message) || ''));
    const orEmpty = (v) => (e) => { if (gone(e)) return v; throw e; };
    const names = (lang, p) => once(nameP, lang + p, () => manifest().then((m) => io.json(purl(m, 'names/' + lang + '/' + pad(p) + '.json'))).catch(orEmpty([]))).catch(() => []);
    async function part(p, lang) {
      const langs = [lang || 'en', 'en', 'o', 'he', 'ru'].filter((x, i, a) => a.indexOf(x) === i);
      const [c, ...ns] = await Promise.all([core(p)].concat(langs.map((l) => names(l, p))));
      return {buf: c.b, ids: c.ids, names: ns};
    }
    function rowAt(P, i, partSize, p) {
      const rec = decode(P.buf, i), ids = P.ids[i] || [];
      let name = '';
      for (const ns of P.names) if (ns[i]) { name = ns[i]; break; }
      return {r: p * partSize + i, key: ids[0] || '', type: rec.type, year: rec.year, name, img: imgUrl(ids, rec), rec,
        ids: {tmdb: ids[1] || 0, imdb: ids[2] || '', tvmaze: ids[3] || 0, anilist: ids[4] || 0, ia: ids[5] || '', hewiki: ids[6] || '', wd: /^wQ\d+$/.test(ids[0] || '') ? ids[0].slice(1) : ''}};
    }
    // a resumable scan: next(n) -> up to n rows in rank order
    function cursor(filter, lang) {
      let parts = null, pi = 0, off = 0, c = null, done = false, man = null;
      return {
        get done() { return done; },
        async next(n) {
          n = n || 60;
          const A = act();
          if (!parts) { man = await manifest(); c = compile(filter, man); parts = c && (!A || A.any) ? partsFor(filter, man) : []; }
          const out = [];
          while (out.length < n && pi < parts.length) {
            const p = parts[pi], P = await part(p, lang), cnt = P.buf.byteLength / REC;
            for (; off < cnt && out.length < n; off++) if (test(decode(P.buf, off), c) && allowIds(P.ids[off], A)) out.push(rowAt(P, off, man.partSize, p));
            if (off >= cnt) { pi++; off = 0; }
          }
          if (pi >= parts.length) done = true;
          return out;
        },
      };
    }
    async function count(filter) {
      const man = await manifest();
      const f = filter || {}, keys = Object.keys(f).filter((k) => f[k] && !['q', 'src'].includes(k));
      const o = (man.counts && man.counts.open) || {};
      const A = act();
      if (A && !A.any) return 0;
      const whole = !A || A.all;
      if (whole && !keys.length) return man.total;
      if (whole && keys.length === 1 && keys[0] === 'type') { const k = {1: 'm', 2: 's', 3: 'a', 4: 'p'}[TYPES[f.type]]; if (k && o[k] != null) return o[k]; }
      const c = compile(f, man);
      if (!c) return 0;
      let n = 0;
      for (const p of partsFor(f, man)) {
        const C = await core(p), cnt = C.b.byteLength / REC;
        for (let i = 0; i < cnt; i++) if (test(decode(C.b, i), c) && (whole || allowIds(C.ids[i], A))) n++;
      }
      return n;
    }
    async function search(q, lang, limit) {
      const toks = norm(q).slice(0, 6);
      const A = act();
      if (!toks.length || (A && !A.any)) return [];
      const man = await manifest();
      const cap = (man.search && man.search.cap) || 3000;
      const lists = await Promise.all(toks.map(async (tk) => {
        const k = keyOf(tk);
        const d = await once(searchP, k, () => io.json(url(searchPath(k, man))).catch(orEmpty({t: [], r: []}))).catch(() => ({t: [], r: []}));   // 11.13.0
        const two = Array.from(tk).length === 2, set = new Set();
        (d.t || []).forEach((t, i) => { if (two ? t === tk : t.indexOf(tk) === 0) (d.r[i] || []).forEach((r) => set.add(r)); });
        return Array.from(set).sort((a, b) => a - b).slice(0, cap);
      }));
      const ranks = intersect(lists).slice(0, limit || 120);
      const byPart = new Map();
      for (const r of ranks) { const p = Math.floor(r / man.partSize); if (!byPart.has(p)) byPart.set(p, []); byPart.get(p).push(r % man.partSize); }
      const rows = [];
      await Promise.all(Array.from(byPart).map(async ([p, is]) => { const P = await part(p, lang); is.forEach((i) => { if (allowIds(P.ids[i], A)) rows.push(rowAt(P, i, man.partSize, p)); }); }));
      const first = toks[0];
      const pre = (row) => (norm(row.name)[0] || '').indexOf(first) === 0 ? 0 : 1;
      return rows.sort((a, b) => pre(a) - pre(b) || a.r - b.r);
    }
    async function* filterIt(filter, lang) { const cur = cursor(filter, lang); while (!cur.done) { const rows = await cur.next(60); if (rows.length) yield rows; } }
    // 11.0.1: the names of one title in every language of the index (he / en / ru / original), for the link search
    // when there is no TMDB key. q = {title, original, year, type: 'movie'|'tv', tmdb, imdb}. The title is found by its
    // ids first; by name only when the name is the same word for word, the year is within one and the kind fits.
    // -> {names: [...], year, ids} | null
    async function aliases(q) {
      q = q || {};
      const man = await manifest();
      const tv = q.type === 'tv' || q.type === 'series';
      const kindOk = (ty) => (tv ? ty === 2 || ty === 3 : ty === 1 || ty === 3 || ty === 4);
      const same = (a, b) => { const x = norm(a).join(' '); return !!x && x === norm(b).join(' '); };
      // every name of an index row (en, original, he, ru), Hebrew points dropped: file names never carry them
      const rowNames = async (r) => {
        const p = Math.floor(r.r / man.partSize), i = r.r % man.partSize, out = [];
        const all = await Promise.all(['en', 'o', 'he', 'ru'].map((l) => names(l, p).catch(() => [])));
        all.forEach((ns) => { const v = String((ns && ns[i]) || '').replace(/[\u0591-\u05c7]/g, '').trim(); if (v && !out.some((x) => same(x, v))) out.push(v); });
        return out;
      };
      const idOk = (r) => !(q.tmdb && r.ids.tmdb && +r.ids.tmdb !== +q.tmdb) && !(q.imdb && r.ids.imdb && r.ids.imdb !== q.imdb);
      for (const name of [q.title, q.original].filter((x, i, a) => x && a.indexOf(x) === i)) {
        const rows = (await search(name, 'en', 60).catch(() => [])).filter((r) => kindOk(r.type));
        const byId = rows.find((r) => (q.tmdb && +r.ids.tmdb === +q.tmdb) || (q.imdb && r.ids.imdb === q.imdb));
        if (byId) return {names: await rowNames(byId), year: byId.year || 0, ids: byId.ids};
        for (const r of rows.filter((x) => idOk(x) && (!q.year || !x.year || Math.abs(x.year - q.year) <= 1)).slice(0, 12)) {
          const ns = await rowNames(r);
          if (ns.some((x) => same(x, name))) return {names: ns, year: r.year || 0, ids: r.ids};
        }
      }
      return null;
    }
    return {manifest, part, cursor, filter: filterIt, count, search, aliases};
  }
  // 9.4.9 (0ה) WebKit hardening. viewH: innerHeight is 0 / stale in some iOS standalone starts and while the URL bar
  // moves - the largest of innerHeight, the document's clientHeight and the visual viewport. nearView: is the marker
  // close enough to the screen to load more (a marker under display:none has a zero rect at 0,0: that is NOT near,
  // or a hidden page would load for ever).
  function viewH(G2) {
    const d = G2.document && G2.document.documentElement, vv = G2.visualViewport;
    return Math.max(+G2.innerHeight || 0, (d && +d.clientHeight) || 0, (vv && +vv.height) || 0) || 800;
  }
  function nearView(rect, vh, rendered, margin) {
    if (!rect || rendered === false) return false;
    return rect.top < vh + (margin == null ? 900 : margin) && rect.bottom > -200;
  }
  // autoMore(G, marker, step, alive, label): calls step() (-> promise; false = no more) whenever the marker is near the
  // screen. Four independent triggers, because each one alone has failed on iPhone WebKit: (1) IntersectionObserver
  // (root = the viewport; its rootMargin is ignored through a nested scroller there, and it fires only on a CHANGE),
  // (2) capture-phase scroll / touchend on the document (the scroll of a sheet does not bubble) plus resize,
  // orientationchange, pageshow (back-forward cache) and the visual viewport's own scroll / resize - all passive,
  // (3) a slow poll while the list is alive (momentum scrolling can hold events back), (4) an optional button.
  // After every step the marker is checked again (a short page on a tall screen keeps filling). Returns stop().
  function autoMore(G2, marker, step, alive, label) {
    let busy = false, io = null, stopped = false, tm = 0, poll = 0;
    const doc = G2.document, later = G2.setTimeout || setTimeout, unlater = G2.clearTimeout || clearTimeout;
    const near = () => { try { return nearView(marker.getBoundingClientRect(), viewH(G2), typeof marker.getClientRects === 'function' ? marker.getClientRects().length > 0 : undefined); } catch (e) { return false; } };
    const EV = [[doc, 'scroll', true], [doc, 'touchend', true], [G2, 'resize', false], [G2, 'orientationchange', false], [G2, 'pageshow', false],
      [G2.visualViewport, 'scroll', false], [G2.visualViewport, 'resize', false]].filter((x) => x[0] && typeof x[0].addEventListener === 'function');
    function stop() {
      if (stopped) return;
      stopped = true;
      if (io) { try { io.disconnect(); } catch (e) {} }
      if (tm) unlater(tm);
      if (poll) (G2.clearInterval || clearInterval)(poll);
      EV.forEach(([o, ev, cap]) => { try { o.removeEventListener(ev, onScroll, cap); } catch (e) {} });
    }
    function go() {
      if (stopped || busy) return;
      if (!alive() || !marker.isConnected) { stop(); return; }
      busy = true;
      Promise.resolve().then(step).catch(() => null).then((more) => { busy = false; if (more === false) stop(); else if (!stopped && near()) later(go, 0); });
    }
    function check() { if (stopped) return; if (!alive() || !marker.isConnected) { stop(); return; } if (near()) go(); }
    function onScroll() { if (tm || stopped) return; tm = later(() => { tm = 0; check(); }, 120); }
    if (typeof G2.IntersectionObserver === 'function') {
      try { io = new G2.IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) go(); }, {rootMargin: '900px'}); io.observe(marker); } catch (e) { io = null; }
    }
    EV.forEach(([o, ev, cap]) => { try { o.addEventListener(ev, onScroll, {capture: cap, passive: true}); } catch (e) { try { o.addEventListener(ev, onScroll, cap); } catch (e2) {} } });
    try { poll = (G2.setInterval || setInterval)(check, 1500); } catch (e) { poll = 0; }
    if (label && doc && marker.append) { const b = doc.createElement('button'); b.type = 'button'; b.className = 'btn ghost mi-morebtn'; b.textContent = label; b.onclick = () => go(); marker.append(b); }
    go();
    return stop;
  }
  const pure = {BASE, REC, searchPath, TYPES, OPEN_PARTS, GC_PARTS, norm, keyOf, decode, compile, test, partsFor, imgUrl, intersect, makeIndex, pad, srcsOf, activeParts, allowIds, autoMore, viewH, nearView};
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }

  const TN = G.TN;
  if (!TN) return;
  const esc = TN.esc, t = (k, ...a) => TN.t(k, ...a);
  TN.i18n.add({
    he: {mi_title: 'קטלוג פתוח', mi_all: 'הכול', mi_m: 'סרטים', mi_s: 'סדרות', mi_a: 'אנימה', mi_p: 'קלאסיקות חופשיות', mi_genre: 'ז\'אנר', mi_country: 'מדינה',
      mi_lang: 'שפה', mi_decade: 'עשור', mi_year: 'שנה', mi_he: 'עם שם בעברית', mi_total: '%s כותרים', mi_asof: 'נכון ל-%s', mi_atleast: 'לפחות %s',
      mi_src_open: 'אינדקס פתוח', mi_src_tmdb: 'TMDB', mi_by_year: 'המשך לפי שנה', mi_top10k: 'TMDB מציג רק 10,000 תוצאות לפי פופולריות. ממשיכים לפי שנה, מהחדש לישן.',
      mi_none: 'אין תוצאות לסינון הזה', mi_off: 'הקטלוג הפתוח לא זמין כרגע (אין חיבור או שהמאגר עוד נבנה).', mi_q: 'חיפוש בקטלוג הפתוח...',
      mi_translate: 'תרגם', mi_auto_tr: 'תרגום אוטומטי', mi_from: 'מקור: %s', mi_full: 'עמוד מלא', mi_find: 'חיפוש מקורות', mi_eps: 'פרקים', mi_cast: 'שחקנים',
      mi_season: 'עונה %s', mi_no_plot: 'אין תקציר במקורות הפתוחים.', mi_tmdb_cards: 'שמות ופוסטרים מ-TMDB בכרטיסים', mi_label: 'קטלוג פתוח', mi_more: 'טוען עוד...',
      mi_browse: 'עיון בקטלוג הפתוח (מאות אלפי כותרים)',
      gc_master: 'מאגר תוכן גלובלי', gc_master_txt: 'כבוי - האפליקציה עובדת כמו קודם (TMDB / Cinemeta בלבד). מסונכרן לכל המכשירים ול-Kodi.',
      gc_parts: 'חלקי המאגר', gc_wikidata: 'Wikidata (סרטים וסדרות, CC0)', gc_tvmaze: 'TVmaze (סדרות ופרקים)', gc_animedb: 'אנימה (anime-offline-database)',
      gc_archive: 'Internet Archive (נחלת הכלל)', gc_tmdb: 'TMDB (ספירות הייצוא ועיון במפתח שלך)', gc_off: 'המאגר הגלובלי כבוי בהגדרות.', gc_open_set: 'פתיחת ההגדרות'},
    en: {mi_title: 'Open catalogue', mi_all: 'All', mi_m: 'Movies', mi_s: 'Series', mi_a: 'Anime', mi_p: 'Free classics', mi_genre: 'Genre', mi_country: 'Country',
      mi_lang: 'Language', mi_decade: 'Decade', mi_year: 'Year', mi_he: 'With a Hebrew name', mi_total: '%s titles', mi_asof: 'as of %s', mi_atleast: 'at least %s',
      mi_src_open: 'Open index', mi_src_tmdb: 'TMDB', mi_by_year: 'Continue by year', mi_top10k: 'TMDB shows only 10,000 results by popularity. Continuing by year, newest first.',
      mi_none: 'No results for this filter', mi_off: 'The open catalogue is not available right now (offline, or the index is still being built).', mi_q: 'Search the open catalogue...',
      mi_translate: 'Translate', mi_auto_tr: 'Auto-translation', mi_from: 'Source: %s', mi_full: 'Full page', mi_find: 'Find sources', mi_eps: 'Episodes', mi_cast: 'Cast',
      mi_season: 'Season %s', mi_no_plot: 'No synopsis in the open sources.', mi_tmdb_cards: 'Names and posters from TMDB on cards', mi_label: 'Open catalogue', mi_more: 'Loading more...',
      mi_browse: 'Browse the open catalogue (hundreds of thousands of titles)',
      gc_master: 'Global catalogue', gc_master_txt: 'Off - the app works as before (TMDB / Cinemeta only). Synced to all your devices and Kodi.',
      gc_parts: 'Parts of the catalogue', gc_wikidata: 'Wikidata (films and series, CC0)', gc_tvmaze: 'TVmaze (series and episodes)', gc_animedb: 'Anime (anime-offline-database)',
      gc_archive: 'Internet Archive (public domain)', gc_tmdb: 'TMDB (export counts and browsing with your key)', gc_off: 'The global catalogue is off in Settings.', gc_open_set: 'Open settings'},
    ru: {mi_title: 'Открытый каталог', mi_all: 'Все', mi_m: 'Фильмы', mi_s: 'Сериалы', mi_a: 'Аниме', mi_p: 'Свободная классика', mi_genre: 'Жанр', mi_country: 'Страна',
      // 11.10.0: a count as 'label: n' - the Russian noun after a number changes with it (21 названий, 22 оценок were wrong)
      mi_lang: 'Язык', mi_decade: 'Десятилетие', mi_year: 'Год', mi_he: 'С названием на иврите', mi_total: 'Названий: %s', mi_asof: 'на %s', mi_atleast: 'не менее %s',
      mi_src_open: 'Открытый индекс', mi_src_tmdb: 'TMDB', mi_by_year: 'Продолжить по годам', mi_top10k: 'TMDB показывает только 10 000 результатов по популярности. Продолжаем по годам, от новых к старым.',
      mi_none: 'Ничего не найдено', mi_off: 'Открытый каталог сейчас недоступен (нет связи или индекс ещё строится).', mi_q: 'Поиск в открытом каталоге...',
      mi_translate: 'Перевести', mi_auto_tr: 'Автоперевод', mi_from: 'Источник: %s', mi_full: 'Полная страница', mi_find: 'Найти источники', mi_eps: 'Эпизоды', mi_cast: 'Актёры',
      mi_season: 'Сезон %s', mi_no_plot: 'В открытых источниках нет описания.', mi_tmdb_cards: 'Названия и постеры из TMDB на карточках', mi_label: 'Открытый каталог', mi_more: 'Загружаем ещё...',
      mi_browse: 'Открытый каталог (сотни тысяч названий)',
      gc_master: 'Глобальный каталог', gc_master_txt: 'Выключено - приложение работает как раньше (только TMDB / Cinemeta). Синхронизируется со всеми устройствами и Kodi.',
      gc_parts: 'Части каталога', gc_wikidata: 'Wikidata (фильмы и сериалы, CC0)', gc_tvmaze: 'TVmaze (сериалы и эпизоды)', gc_animedb: 'Аниме (anime-offline-database)',
      gc_archive: 'Internet Archive (общественное достояние)', gc_tmdb: 'TMDB (счётчики экспорта и просмотр с вашим ключом)', gc_off: 'Глобальный каталог выключен в настройках.', gc_open_set: 'Открыть настройки'},
  });

  const base = () => { const b = String(TN.settings.get('cat_base', '') || BASE); return /\/$/.test(b) ? b : b + '/'; };
  const M = () => G.TN && G.TN.meta;
  // one network path: TN.meta.json (shared in-flight + IndexedDB) when meta.js is there, plain fetch otherwise
  const mem = new Map();
  async function getJson(u, o) {
    o = o || {};
    if (M() && M().json) return M().json(u, {ttl: o.fresh ? 0 : o.ttl || 7 * 864e5, timeout: 20000, fresh: !!o.fresh});
    if (!o.fresh && mem.has(u)) return mem.get(u);
    const p = TN.fetchT(u, o.fresh ? {cache: 'no-store'} : {}, 20000, (r) => { if (!r.ok) throw new Error('catalog ' + r.status); return r.json(); });
    if (!o.fresh) { mem.set(u, p); p.catch(() => mem.delete(u)); }
    return p;
  }
  const io = {json: getJson, bin: (u) => TN.fetchT(u, {}, 30000, (r) => { if (!r.ok) throw new Error('catalog ' + r.status); return r.arrayBuffer(); })};
  const act = () => activeParts((k, d) => TN.settings.get(k, d));
  const IX = makeIndex(io, base, act);
  const lang = () => (['he', 'en', 'ru'].includes(TN.lang()) ? TN.lang() : 'en');

  // ---- TMDB (viewer's own key) - through TN.meta.tmdb when present
  const tmdb = (path, params) => (M() && M().tmdb ? M().tmdb(path, params) : TN.tmdb(path, params));
  const tmdbCards = () => TN.hasTmdbKey() && TN.settings.get('mi_tmdb_cards', true) !== false;
  // lazy card upgrade: visible cards only, 4 at a time
  let upQ = [], upRun = 0, upIO = null;
  function upgrade(cardEl, row) {
    if (!((row.ids.tmdb && tmdbCards()) || (!row.img && (row.ids.tvmaze || row.ids.imdb))) || !('IntersectionObserver' in G)) return;
    cardEl._row = row;
    if (!upIO) upIO = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { upIO.unobserve(e.target); upQ.push(e.target); pump(); } }), {rootMargin: '200px'});
    upIO.observe(cardEl);
  }
  function pump() {
    while (upRun < 4 && upQ.length) {
      const el = upQ.shift(), row = el._row;
      if (!el.isConnected) continue;
      upRun++;
      if (!(row.ids.tmdb && tmdbCards())) { poster(row).then((u) => { if (u && el.isConnected) TN.paint(el.querySelector('.img'), u); }).catch(() => {}).then(() => { upRun--; pump(); }); continue; }
      tmdb('/' + (row.type === 2 || row.type === 3 ? 'tv' : 'movie') + '/' + row.ids.tmdb).then((d) => {
        if (!el.isConnected || !d) return;
        const nm = d.title || d.name;
        if (nm) { const tt = el.querySelector('.t'); if (tt) tt.textContent = nm; el.title = nm; }
        if (d.poster_path) TN.paint(el.querySelector('.img'), TN.tmdbImg(d.poster_path, 'w342'));
      }).catch(() => {}).then(() => { upRun--; pump(); });
    }
  }
  const typeName = (ty) => t(['', 'mi_m', 'mi_s', 'mi_a', 'mi_p'][ty] || 'mi_all');
  function cardOf(row) {
    const c = TN.card(row.img || 'icon.png', row.name || '—', [row.year || '', typeName(row.type)].filter(Boolean).join(' · '), () => details(row), '', '', {key: 'mi' + row.key, mono: !row.img});
    upgrade(c, row);
    return c;
  }

  // ---- detail sheet: synopsis by the fallback order (design 1.5), credits per block
  const strip = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  async function wikiTitle(row, l) {
    if (l === 'he' && row.ids.hewiki) return row.ids.hewiki;
    if (!row.ids.wd) return '';
    const d = await getJson('https://www.wikidata.org/w/api.php?' + new URLSearchParams({action: 'wbgetentities', ids: row.ids.wd, props: 'sitelinks', sitefilter: l + 'wiki', format: 'json', origin: '*'}), {ttl: 30 * 864e5});
    const e = d && d.entities && d.entities[row.ids.wd], s = e && e.sitelinks && e.sitelinks[l + 'wiki'];
    return s ? s.title : '';
  }
  async function synopsis(row, l) {
    const tries = [];
    const isTv = row.type === 2 || row.type === 3;
    if (row.ids.tmdb && TN.hasTmdbKey()) tries.push(async () => { const d = await tmdb('/' + (isTv ? 'tv' : 'movie') + '/' + row.ids.tmdb); return d && d.overview ? {text: d.overview, src: 'TMDB', lang: l, tmdb: d} : null; });
    tries.push(async () => {
      const ti = await wikiTitle(row, l);
      if (!ti) return null;
      const d = await getJson('https://' + l + '.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(ti.replace(/ /g, '_')), {ttl: 30 * 864e5});
      return d && d.extract ? {text: d.extract, src: (l === 'he' ? 'ויקיפדיה' : 'Wikipedia') + ' · CC BY-SA 4.0', href: d.content_urls && d.content_urls.desktop && d.content_urls.desktop.page, lang: l} : null;
    });
    if (row.ids.tvmaze) tries.push(async () => { const d = await getJson('https://api.tvmaze.com/shows/' + row.ids.tvmaze, {ttl: 14 * 864e5}); return d && d.summary ? {text: strip(d.summary), src: 'TVmaze · CC BY-SA', href: d.url, lang: 'en'} : null; });
    if (row.ids.anilist) tries.push(async () => {
      const r = await TN.fetchT('https://graphql.anilist.co', {method: 'POST', headers: {'Content-Type': 'application/json', Accept: 'application/json'},
        body: JSON.stringify({query: 'query($id:Int){Media(id:$id){description(asHtml:false)}}', variables: {id: +row.ids.anilist}})}, 15000, (x) => x.json());
      const s = r && r.data && r.data.Media && r.data.Media.description;
      return s ? {text: strip(s), src: 'AniList', href: 'https://anilist.co/anime/' + row.ids.anilist, lang: 'en'} : null;
    });
    if (row.ids.ia) tries.push(async () => {
      const d = await getJson('https://archive.org/metadata/' + encodeURIComponent(row.ids.ia) + '/metadata', {ttl: 30 * 864e5});
      const m = d && d.result, s = m && [].concat(m.description || '')[0];
      return s ? {text: strip(s), src: 'Internet Archive', href: [].concat(m.licenseurl || 'https://archive.org/details/' + row.ids.ia)[0], lang: 'en'} : null;
    });
    if (l !== 'en') tries.push(async () => { const r = await synopsisEn(row); return r; });
    if (row.ids.imdb) tries.push(async () => { const d = await getJson('https://v3-cinemeta.strem.io/meta/' + (isTv ? 'series' : 'movie') + '/' + row.ids.imdb + '.json', {ttl: 14 * 864e5}); return d && d.meta && d.meta.description ? {text: d.meta.description, src: 'Cinemeta', lang: 'en'} : null; });
    for (const f of tries) { try { const r = await f(); if (r && r.text) return r; } catch (e) { /* next source */ } }
    return null;
  }
  async function synopsisEn(row) {
    if (row.ids.tmdb && TN.hasTmdbKey()) { try { const d = await tmdb('/' + (row.type === 2 || row.type === 3 ? 'tv' : 'movie') + '/' + row.ids.tmdb, {language: 'en-US'}); if (d && d.overview) return {text: d.overview, src: 'TMDB', lang: 'en'}; } catch (e) {} }
    try { const ti = await wikiTitle(row, 'en'); if (ti) { const d = await getJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(ti.replace(/ /g, '_')), {ttl: 30 * 864e5}); if (d && d.extract) return {text: d.extract, src: 'Wikipedia · CC BY-SA 4.0', href: d.content_urls && d.content_urls.desktop && d.content_urls.desktop.page, lang: 'en'}; } } catch (e) {}
    return null;
  }
  // AI translation of a synopsis (the app's own AI keys), cached on this device, always labelled
  const TRK = 'bn_mi_tr';
  function trGet(k) { try { return (JSON.parse(localStorage.getItem(TRK) || '{}') || {})[k] || ''; } catch (e) { return ''; } }
  function trPut(k, v) { try { const o = JSON.parse(localStorage.getItem(TRK) || '{}') || {}; o[k] = v; const ks = Object.keys(o); if (ks.length > 300) delete o[ks[0]]; localStorage.setItem(TRK, JSON.stringify(o)); } catch (e) {} }
  async function translate(text, l) {
    const AI = G.TNAI || (TN.loadAi ? await TN.loadAi() : null) || G.TNAI;
    if (!AI) throw new Error('no ai');
    if (AI.translateLines) { const out = await AI.translateLines([text], l, {fast: true}); if (out && out[0]) return out[0]; }
    const r = await AI.text({system: 'Translate the film synopsis into ' + ({he: 'Hebrew', ru: 'Russian', en: 'English'})[l] + '. Reply with the translation only.', user: text, fast: true, maxTokens: 800});
    return r && r.text ? r.text.trim() : '';
  }
  async function details(row) {
    const l = lang();
    const box = document.createElement('div');
    box.className = 'cat-sheet mi-sheet';
    box.innerHTML = `<div class="img"></div><div class="cat-txt"><div class="cat-head"><h2 dir="auto"></h2></div><p class="hint mi-meta" dir="auto"></p>` +
      `<p class="mi-plot" dir="auto" aria-live="polite">…</p><p class="mi-cred hint"></p><div class="actions mi-acts"></div><div class="mi-extra"></div></div>`;
    box.querySelector('h2').textContent = row.name || '—';
    TN.modal(box);
    TN.paint(box.querySelector('.img'), row.img || 'icon.png');
    if (!row.img) poster(row).then((u) => { if (u && box.isConnected) TN.paint(box.querySelector('.img'), u); }).catch(() => {});
    let man = null;
    try { man = await IX.manifest(); } catch (e) {}
    const d = (man && man.dict) || {genre: [], country: [], lang: []};
    const gs = [];
    for (let i = 0; i < 32; i++) if ((row.rec.genres >>> i) & 1 && d.genre[i]) gs.push(genreLabel(d.genre[i]));
    box.querySelector('.mi-meta').textContent = [row.year || '', typeName(row.type), gs.join(', '), d.country[row.rec.country - 1] || '', d.lang[row.rec.lang - 1] || ''].filter(Boolean).join(' · ');
    const acts = box.querySelector('.mi-acts');
    if (row.ids.tmdb && TN.hasTmdbKey()) acts.append(TN.button('btn', t('mi_full'), () => { TN.closeModal(); TN.openTitle(row.type === 2 || row.type === 3 ? 'tv' : 'movie', row.ids.tmdb); }));
    else if (row.ids.ia) acts.append(TN.button('btn', '▶ ' + t('mi_full'), () => { TN.closeModal(); TN.openArchive({identifier: row.ids.ia, title: row.name, year: row.year}); }));
    acts.append(TN.button('btn ghost', t('mi_find'), () => { TN.closeModal(); TN.go('#/search/' + encodeURIComponent(row.name)); }));
    const plotEl = box.querySelector('.mi-plot'), credEl = box.querySelector('.mi-cred');
    const s = await synopsis(row, l).catch(() => null);
    if (!box.isConnected) return;
    if (!s) { plotEl.textContent = t('mi_no_plot'); credEl.textContent = ''; }
    else {
      plotEl.textContent = s.text;
      // 11.8.0: the link is the source's own data (an Internet Archive uploader writes licenseurl): http(s) only, never javascript: / data:
      credEl.innerHTML = s.href && /^https?:\/\//i.test(String(s.href)) ? `<a href="${esc(s.href)}" target="_blank" rel="noopener">${esc(t('mi_from', s.src))}</a>` : esc(t('mi_from', s.src));
      if (s.lang !== l) {
        const k = row.key + '|' + l, have = trGet(k);
        const show = (tx) => { plotEl.textContent = tx; credEl.insertAdjacentHTML('beforeend', ' · <b>' + esc(t('mi_auto_tr')) + '</b>'); };
        if (have) show(have);
        else acts.append(TN.button('btn ghost', t('mi_translate'), async (e) => {
          const b = e && e.currentTarget; if (b) b.disabled = true;
          try { const tx = await translate(s.text, l); if (tx && box.isConnected) { trPut(k, tx); show(tx); if (b) b.remove(); } } catch (er) { TN.toast(TN.t('core_load_fail')); if (b) b.disabled = false; }
        }));
      }
    }
    if (row.ids.tvmaze && (row.type === 2 || row.type === 3) && !(row.ids.tmdb && TN.hasTmdbKey())) extraTvmaze(row, box.querySelector('.mi-extra'));
  }
  // 9.4.1 (0ה): a title with no picture in the index (often a Wikidata series) - TMDB with the viewer's key, then
  // TVmaze, then Cinemeta's poster by IMDb id
  async function poster(row) {
    const isTv = row.type === 2 || row.type === 3;
    if (row.ids.tmdb && TN.hasTmdbKey()) { try { const d = await tmdb('/' + (isTv ? 'tv' : 'movie') + '/' + row.ids.tmdb); if (d && d.poster_path) return TN.tmdbImg(d.poster_path, 'w342'); } catch (e) {} }
    if (row.ids.tvmaze) { try { const d = await getJson('https://api.tvmaze.com/shows/' + row.ids.tvmaze, {ttl: 14 * 864e5}); const im = d && d.image && (d.image.medium || d.image.original); if (im) return String(im).replace(/^http:/, 'https:'); } catch (e) {} }
    if (row.ids.imdb) { try { const d = await getJson('https://v3-cinemeta.strem.io/meta/' + (isTv ? 'series' : 'movie') + '/' + row.ids.imdb + '.json', {ttl: 14 * 864e5}); if (d && d.meta && d.meta.poster) return d.meta.poster; } catch (e) {} }
    return '';
  }
  async function extraTvmaze(row, el) {
    try {
      const [eps, cast] = await Promise.all([getJson('https://api.tvmaze.com/shows/' + row.ids.tvmaze + '/episodes', {ttl: 7 * 864e5}), getJson('https://api.tvmaze.com/shows/' + row.ids.tvmaze + '/cast', {ttl: 30 * 864e5}).catch(() => [])]);
      if (!el.isConnected) return;
      if (cast && cast.length) el.insertAdjacentHTML('beforeend', `<h3>${esc(t('mi_cast'))}</h3><p dir="auto">${esc(cast.slice(0, 12).map((c) => c.person && c.person.name).filter(Boolean).join(', '))}</p>`);
      if (eps && eps.length) {
        const bySeason = new Map();
        eps.forEach((e) => { if (!bySeason.has(e.season)) bySeason.set(e.season, []); bySeason.get(e.season).push(e); });
        let html = `<h3>${esc(t('mi_eps'))} (${esc(TN.fmtNum(eps.length))})</h3>`;
        for (const [sn, list] of bySeason) html += `<details><summary>${esc(t('mi_season', sn))} · ${esc(TN.fmtNum(list.length))}</summary><ol class="mi-eps">` +
          list.map((e) => `<li dir="auto">${esc((e.number || '') + '. ' + (e.name || ''))}${e.airdate ? ' <small>' + esc(e.airdate) + '</small>' : ''}</li>`).join('') + '</ol></details>';
        el.insertAdjacentHTML('beforeend', html + '<p class="hint">TVmaze · CC BY-SA</p>');
      }
    } catch (e) { /* the sheet stays as it is */ }
  }

  // ---- labels for facets
  const GENRE_L = {he: {action: 'אקשן', adventure: 'הרפתקאות', animation: 'אנימציה', comedy: 'קומדיה', crime: 'פשע', documentary: 'תעודה', drama: 'דרמה', family: 'משפחה',
    fantasy: 'פנטזיה', history: 'היסטוריה', horror: 'אימה', music: 'מוזיקה', mystery: 'מסתורין', romance: 'רומנטיקה', 'science fiction': 'מדע בדיוני', thriller: 'מתח', war: 'מלחמה',
    western: 'מערבון', kids: 'ילדים', reality: 'ריאליטי', news: 'חדשות', talk: 'אירוח', soap: 'אופרת סבון', biography: 'ביוגרפיה', sport: 'ספורט', musical: 'מחזמר', short: 'קצר', 'tv movie': 'סרט טלוויזיה', anime: 'אנימה', 'film noir': 'פילם נואר', superhero: 'גיבורי על', martial: 'אומנויות לחימה',
    // 11.11.0: the index's own codes (genre_map.json: scifi, martial_arts, disaster) showed in English in Hebrew / Russian
    scifi: 'מדע בדיוני', 'martial arts': 'אומנויות לחימה', disaster: 'אסון'},
  ru: {action: 'Боевик', adventure: 'Приключения', animation: 'Мультфильм', comedy: 'Комедия', crime: 'Криминал', documentary: 'Документальный', drama: 'Драма', family: 'Семейный',
    fantasy: 'Фэнтези', history: 'История', horror: 'Ужасы', music: 'Музыка', mystery: 'Детектив', romance: 'Мелодрама', 'science fiction': 'Фантастика', thriller: 'Триллер', war: 'Военный',
    western: 'Вестерн', kids: 'Детский', reality: 'Реалити', news: 'Новости', talk: 'Ток-шоу', soap: 'Мыльная опера', biography: 'Биография', sport: 'Спорт', musical: 'Мюзикл', short: 'Короткометражка', 'tv movie': 'Телефильм', anime: 'Аниме', 'film noir': 'Нуар', superhero: 'Супергерои', martial: 'Боевые искусства', scifi: 'Фантастика', 'martial arts': 'Боевые искусства', disaster: 'Фильм-катастрофа'}};
  function genreLabel(code) {
    const k = String(code || '').toLowerCase().replace(/_/g, ' ');
    const m = GENRE_L[lang()];
    return (m && m[k]) || k.charAt(0).toUpperCase() + k.slice(1);
  }
  function countryLabel(cc) { try { return new Intl.DisplayNames([TN.locale()], {type: 'region'}).of(cc) || cc; } catch (e) { return cc; } }
  function langLabel(lc) { try { return new Intl.DisplayNames([TN.locale()], {type: 'language'}).of(lc) || lc; } catch (e) { return lc; } }

  // ---- #/browse
  const parse = (arg) => { const o = {}; new URLSearchParams(arg || '').forEach((v, k) => { o[k] = v; }); return o; };
  const linkOf = (f) => '#/browse/' + new URLSearchParams(Object.keys(f).filter((k) => f[k]).reduce((o, k) => { o[k] = f[k]; return o; }, {})).toString();
  function chipRow(label, items, cur, key, f) {
    const wrap = document.createElement('div');
    wrap.className = 'mi-facet';
    const sel = document.createElement('select');
    sel.className = 'input';
    sel.setAttribute('aria-label', label);
    sel.innerHTML = `<option value="">${esc(label)}: ${esc(t('mi_all'))}</option>` + items.map(([v, n]) => `<option value="${esc(v)}"${String(v) === String(cur || '') ? ' selected' : ''}>${esc(n)}</option>`).join('');
    sel.onchange = () => { const nf = Object.assign({}, f); nf[key] = sel.value; delete nf.y; if (key === 'y') nf.y = sel.value; TN.go(linkOf(nf)); };
    wrap.append(sel);
    return wrap;
  }
  async function pageBrowse(arg, ctx) {
    const f = parse(arg);
    TN.page('browse', t('mi_title'));
    const view = TN.view();
    const A = act();
    if (!A.any && !(A.parts.tmdb && TN.hasTmdbKey())) {   // 9.4.1 (4יז): switched off in Settings
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = t('gc_off') + ' ';
      const a = document.createElement('a');
      a.href = '#/settings/stats';
      a.textContent = t('gc_open_set');
      p.append(a);
      view.append(p);
      return;
    }
    if (!A.any) f.src = 'tmdb';
    if (!A.parts.tmdb) f.src = '';
    const form = document.createElement('form');
    form.className = 'hubform cat-form';
    form.setAttribute('role', 'search');
    // V10 U3 (defect D3): TN.t answers the key itself when catalog.js (its owner) is not loaded - the raw key showed
    let goLbl = TN.t('cat_search') || 'Search';
    if (goLbl === 'cat_search' && document.documentElement.getAttribute('data-ui') === 'v10') goLbl = TN.t('nav_search') !== 'nav_search' ? TN.t('nav_search') : 'Search';
    form.innerHTML = `<input type="search" dir="auto" class="input" autocomplete="off" enterkeyhint="search" aria-label="${esc(t('mi_q'))}" placeholder="${esc(t('mi_q'))}"><button class="btn">${esc(goLbl)}</button>`;
    form.querySelector('input').value = f.q || '';
    form.onsubmit = (e) => { e.preventDefault(); TN.go(linkOf({q: form.querySelector('input').value.trim(), src: f.src})); };
    view.append(form);
    const types = [['', t('mi_all')], ['m', t('mi_m')], ['s', t('mi_s')], ['a', t('mi_a')], ['p', t('mi_p')]];
    view.append(TN.chips(types, f.type || '', (k) => TN.go(linkOf(Object.assign({}, f, {type: k, q: ''}))), null));
    const facets = document.createElement('div');
    facets.className = 'mi-facets';
    view.append(facets);
    const headEl = document.createElement('p');
    headEl.className = 'hint mi-total';
    headEl.setAttribute('role', 'status');
    view.append(headEl);
    let man = null;
    try { man = await IX.manifest(); } catch (e) { man = null; }
    if (!ctx.current()) return;
    const useTmdb = TN.hasTmdbKey() && f.src === 'tmdb' && !f.q;
    if (TN.hasTmdbKey() && !f.q && A.parts.tmdb && A.any) view.insertBefore(TN.chips([['open', t('mi_src_open')], ['tmdb', t('mi_src_tmdb')]], useTmdb ? 'tmdb' : 'open', (k) => TN.go(linkOf(Object.assign({}, f, {src: k === 'tmdb' ? 'tmdb' : ''}))), null), facets);
    if (!man && !useTmdb) { TN.state(null, {kind: navigator.onLine === false ? 'offline' : 'error', text: t('mi_off')}); return; }
    if (man) {
      const by = man.counts || {};
      const opt = (dict, cnt, lab) => (dict || []).map((v) => [v, lab(v) + (cnt && cnt[v] != null ? ' (' + TN.fmtNum(cnt[v]) + ')' : '')]);
      facets.append(chipRow(t('mi_genre'), opt(man.dict.genre, by.byGenre, genreLabel).sort((a, b) => a[1].localeCompare(b[1])), f.g, 'g', f));
      facets.append(chipRow(t('mi_country'), opt(man.dict.country, by.byCountry, countryLabel).sort((a, b) => a[1].localeCompare(b[1])), f.c, 'c', f));
      facets.append(chipRow(t('mi_lang'), opt(man.dict.lang, by.byLang, langLabel).sort((a, b) => a[1].localeCompare(b[1])), f.l, 'l', f));
      const decs = [];
      for (let y = Math.floor(new Date().getFullYear() / 10) * 10; y >= 1870; y -= 10) decs.push([String(y), y + 's' + (by.byDecade && by.byDecade[y] != null ? ' (' + TN.fmtNum(by.byDecade[y]) + ')' : '')]);
      facets.append(chipRow(t('mi_decade'), decs, f.d, 'd', f));
      if (f.d) { const ys = []; for (let y = +f.d + 9; y >= +f.d; y--) ys.push([String(y), String(y)]); facets.append(chipRow(t('mi_year'), ys, f.y, 'y', f)); }
      const he = document.createElement('label');
      he.className = 'mi-he';
      he.innerHTML = `<input type="checkbox"${f.he ? ' checked' : ''}> ${esc(t('mi_he'))}`;
      he.querySelector('input').onchange = (e) => TN.go(linkOf(Object.assign({}, f, {he: e.target.checked ? '1' : ''})));
      facets.append(he);
    }
    const grid = TN.section(t('mi_title'));
    const more = document.createElement('p');
    more.className = 'hint mi-more';
    more.textContent = t('mi_more');
    view.append(more);
    const asof = man ? t('mi_asof', TN.fmtDate ? TN.fmtDate(man.build) : man.build) : '';
    let next;
    if (f.q) {
      const rows = await IX.search(f.q, lang(), 300).catch(() => []);
      if (!ctx.current()) return;
      headEl.textContent = t('mi_total', TN.fmtNum(rows.length)) + (asof ? ' · ' + asof : '');
      rows.forEach((r) => grid.append(cardOf(r)));
      if (!rows.length) TN.empty(grid, t('mi_none'));
      more.remove();
      return;
    }
    if (useTmdb) next = tmdbWalker(f, headEl, view);
    else {
      const cur = IX.cursor(f, lang());
      next = async () => { const rows = await cur.next(60); return {rows, done: cur.done}; };
      IX.count(f).then((n) => { if (headEl.isConnected) headEl.textContent = t('mi_total', TN.fmtNum(n)) + ' · ' + asof; }).catch(() => {});
    }
    let busy = false, finished = false, failed = false, shown = 0;
    const seen = new Set();
    async function step() {
      if (busy || finished || !ctx.current()) return;
      busy = true;
      try {
        const r = await next();
        r.rows.forEach((row) => { if (seen.has(row.key)) return; seen.add(row.key); grid.append(row.el || cardOf(row)); shown++; });
        if (r.done) { finished = true; more.remove(); if (!shown) TN.empty(grid, t('mi_none')); }
      } catch (e) { failed = true; more.textContent = TN.t('core_load_fail') + ' ↻'; }   // 9.4.9: a network blip is not the end: tap to go on
      busy = false;
      return !finished && !failed;
    }
    // IntersectionObserver + scroll fallback + a "more" button (iPhone WebKit)
    const start = () => autoMore(G, more, step, () => ctx.current() && !finished, null);
    more.onclick = () => { if (failed) { failed = false; more.textContent = t('mi_more'); start(); } else step(); };
    start();
  }
  // 11.11.0: an index genre code (genre_map.json codes) -> the TMDB genre id of a film / a series ('' = TMDB has none)
  const TMDB_G = {movie: {action: 28, adventure: 12, animation: 16, comedy: 35, crime: 80, documentary: 99, drama: 18, family: 10751, fantasy: 14,
    history: 36, horror: 27, music: 10402, mystery: 9648, romance: 10749, scifi: 878, thriller: 53, war: 10752, western: 37, tv_movie: 10770},
  tv: {action: 10759, adventure: 10759, animation: 16, comedy: 35, crime: 80, documentary: 99, drama: 18, family: 10751, fantasy: 10765, mystery: 9648,
    scifi: 10765, war: 10768, western: 37, kids: 10762, news: 10763, reality: 10764, soap: 10766, talk: 10767}};
  const tmdbGenre = (code, m) => String((TMDB_G[m === 'tv' ? 'tv' : 'movie'] || {})[String(code || '')] || '');
  // TMDB /discover with the viewer's key: popularity (500 pages), then year by year, newest first
  function tmdbWalker(f, headEl, view) {
    const m = f.type === 's' || f.type === 'a' ? 'tv' : 'movie';
    const dateK = m === 'tv' ? 'first_air_date' : 'primary_release_date';
    const base = {sort_by: 'popularity.desc', include_adult: 'false'};
    if (f.c) base.with_origin_country = String(f.c).toUpperCase();
    if (f.l) base.with_original_language = f.l;
    if (f.type === 'a') { base.with_genres = '16'; base.with_original_language = 'ja'; }
    if (f.y) { base[dateK + '.gte'] = f.y + '-01-01'; base[dateK + '.lte'] = f.y + '-12-31'; }
    else if (f.d) { base[dateK + '.gte'] = f.d + '-01-01'; base[dateK + '.lte'] = (+f.d + 9) + '-12-31'; }
    // 11.11.0: the genre picked in the facets was left out of the TMDB walk (the list did not change)
    const tg = tmdbGenre(f.g, m);
    if (tg) base.with_genres = f.type === 'a' ? '16,' + tg : tg;
    if (M() && M().walk) {
      const it = M().walk(m, base);
      return async () => { const r = await it.next(); const rows = (r.value || []).map((x) => tmRow(x, m)); return {rows, done: !!r.done}; };
    }
    // 11.11.0: past TMDB's 10,000 results the walk went on year by year from this year down to 1870 - a decade picked
    // (1990s) showed this year's titles; the years stay inside the decade now
    const lastY = f.d ? +f.d + 9 : new Date().getFullYear(), firstY = f.d ? +f.d : 1870;
    let page = 0, pages = 1, year = 0, yearMode = false, total = null;
    return async () => {
      page++;
      if (page > Math.min(pages, 500)) {
        if (!yearMode && pages > 500 && !f.y) { yearMode = true; year = lastY + 1; headEl.insertAdjacentHTML('beforeend', ' · ' + esc(t('mi_top10k'))); }
        if (!yearMode) return {rows: [], done: true};
        year--; page = 1; pages = 1;
        if (year < firstY) return {rows: [], done: true};
      }
      const p = Object.assign({}, base, {page});
      if (yearMode) { p[dateK + '.gte'] = year + '-01-01'; p[dateK + '.lte'] = year + '-12-31'; }
      const d = await tmdb('/discover/' + m, p);
      pages = d.total_pages || 1;
      if (total == null) { total = d.total_results || 0; headEl.textContent = t('mi_total', TN.fmtNum(total)) + ' · TMDB'; }
      return {rows: (d.results || []).map((x) => tmRow(x, m)), done: false};
    };
  }
  function tmRow(x, m) {
    const name = x.title || x.name || '', y = String(x.release_date || x.first_air_date || '').slice(0, 4);
    const el = TN.card(x.poster_path ? TN.tmdbImg(x.poster_path, 'w342') : 'icon.png', name, y, () => TN.openTitle(m, x.id), '', '', {key: 'tm' + m + x.id});
    return {key: 'tm' + m + x.id, el};
  }

  TN.registerPage('browse', (arg, ctx) => pageBrowse(arg, ctx));
  TN.registerProvider('metaindex', {
    kinds: ['search'], label: t('mi_label'),
    async search(q, o) {
      o = o || {};
      if (!act().any) return [];
      // 11.6.0: an episode search ("Fauda S01E10", "פאודה עונה 2 פרק 3") asks the index for the show's name (the hub's
      // parsed want.show, as the TMDb provider does): the SxxEyy word matched no title, so the series was never found
      const text = (o.want && o.want.show) || q;
      const rows = await IX.search(text, lang(), o.limit || 20).catch(() => []);
      // 24/12: meta for the hub's grouped page (one card per title with TMDb's row, ranked by kind / year / rank); with a
      // TMDb key and the title's TMDb id a press opens the title page itself (description, every season), not the sheet
      return rows.slice(0, o.limit || 20).map((r) => {
        const tv = r.type === 2 || r.type === 3, page = r.ids && r.ids.tmdb && TN.hasTmdbKey && TN.hasTmdbKey() ? '#/title/' + (tv ? 'tv' : 'movie') + '/' + r.ids.tmdb : '';
        return {title: r.name, sub: [r.year || '', typeName(r.type), t('mi_label')].filter(Boolean).join(' · '), img: r.img || '', kind: '',
          score: norm(r.name).join(' ') === norm(text).join(' ') ? 0.9 : 0.4, open: page ? () => TN.go(page) : () => details(r), ids: r.ids, href: page || undefined,
          meta: {type: tv ? 'tv' : 'movie', year: r.year || null, tmdb: (r.ids && r.ids.tmdb) || 0, imdb: (r.ids && r.ids.imdb) || '', rank: r.r, names: [r.name].filter(Boolean)}};
      });
    },
    manifest: IX.manifest, part: IX.part, cursor: IX.cursor, filter: IX.filter, count: IX.count, find: IX.search, aliases: IX.aliases, details, imgUrl, norm, base, genreLabel, countryLabel, langLabel, link: linkOf,
    active: act, parts: GC_PARTS.slice(), openParts: OPEN_PARTS.slice(), tmdbWalker, tmdbGenre, autoMore: (marker, step, alive, label) => autoMore(G, marker, step, alive, label), lang, typeName, cardOf,
  });
  // the switches change what the index shows: drop nothing cached (the data is the same), just redraw an open browse page
  if (TN.on) TN.on('settings', (k) => { if (/^gcat_/.test(String(k || '')) && /^#\/browse/.test(location.hash)) TN.go(location.hash); });
})(typeof self !== 'undefined' ? self : globalThis);
