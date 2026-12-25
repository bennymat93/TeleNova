'use strict';
// 11.15.1 (owner): suggestions in every search box, also when the name is typed only roughly ("faudda", "משחקי הקס",
// a name typed with the keyboard in the other language). app.js loads this file at the first focus of a search box.
//   self.TNSuggest = {core, titles(text, {kind}) -> [{name, sub}], rows() (the same with id, img, names), attach(input)}
// A box is a form's <input type="search">; its data-sug = 'movie' | 'tv' (that kind only), 'radio' (stations), 'off'.
// The top bar draws its own list (app.js) and takes only titles() from here.
(function (G) {
  const str = (v) => (v == null ? '' : String(v));
  const FINAL = {'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ'};
  const norm = (s) => (str(s).normalize('NFKD').replace(/[\u0300-\u036f\u0591-\u05c7'"\u05f3\u05f4\u2019]/g, '').toLowerCase().replace(/[ךםןףץ]/g, (c) => FINAL[c]).match(/[\p{L}\p{N}]+/gu) || []).join(' ');
  // the least number of typing mistakes between a and the best beginning of b (a name is usually not typed to its end)
  function headDist(a, b) {
    let row = Array.from({length: b.length + 1}, (x, i) => i), prev2 = null;
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (prev2 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], prev2[j - 2] + 1);      // two letters swapped
      }
      prev2 = row; row = next;
    }
    return Math.min(...row);
  }
  // 0..1: how well the typed text fits a name, from its start or from the start of any of its words
  function like(typed, name) {
    const a = norm(typed), b = norm(name);
    if (!a || !b) return 0;
    if (b === a) return 1;
    if (b.startsWith(a)) return 0.98;
    if ((' ' + b).includes(' ' + a)) return 0.95;
    if (a.length < 3) return 0;
    let best = 0;
    const words = b.split(' ');
    for (let i = 0; i < words.length && i < 6; i++) best = Math.max(best, 1 - headDist(a, words.slice(i).join(' ').slice(0, a.length + 4)) / a.length - (i ? 0.05 : 0));
    return Math.max(0, Math.min(0.94, best));
  }
  // allowed mistakes: about one in four letters
  const near = (typed) => (norm(typed).length < 5 ? 0.7 : 0.72);
  const EN = "qwertyuiopasdfghjkl;'zxcvbnm,./", HE = "/'קראטוןםפשדגכעיחלךף,זסבהנמצתץ.";
  function swapKeys(s) {
    const he = /[\u05d0-\u05ea]/.test(s), from = he ? HE : EN, to = he ? EN : HE;
    return Array.from(str(s).toLowerCase()).map((c) => { const i = from.indexOf(c); return i < 0 ? c : to[i]; }).join('').trim();
  }
  // other wordings to ask the catalogue for when the typed one gives nothing close (it knows no typing mistakes, but
  // it does complete a beginning)
  function variants(text) {
    const q = str(text).trim().toLowerCase(), out = [], add = (x) => { x = x.replace(/\s+/g, ' ').trim(); if (Array.from(x).length >= 2 && x !== q && !out.includes(x)) out.push(x); };
    add(q.replace(/(.)\1+/gu, '$1'));
    add(swapKeys(q));
    const w = q.split(/\s+/), cut = (x, n) => Array.from(x).slice(0, n).join('');
    add(w.map((x) => (x.length > 4 ? cut(x, Math.ceil(x.length * 0.6)) : x)).join(' '));
    if (w.length > 1) { add(w[0].length > 2 ? w[0] : w.slice(0, 2).join(' ')); add(w.slice().sort((a, b) => b.length - a.length)[0]); } else if (q.length > 3) add(cut(q, 3));
    return out.slice(0, 5);
  }
  // rows [{names, year, kind, pop}] -> the ones that fit, best first, each name once. sure = found by the catalogue itself
  // under another of its names: kept after the close ones
  function pick(typed, rows, limit) {
    const by = new Map(), swap = swapKeys(typed);
    for (const r of rows) {
      let name = '', s = 0;
      for (const n of r.names) { const v = Math.max(like(typed, n), swap.length > 2 ? like(swap, n) - 0.04 : 0); if (v > s) { s = v; name = n; } }
      if (s < near(typed)) { if (!r.sure) continue; name = r.names[0]; s = 0.3; }
      if (!name) continue;
      const k = norm(name), score = s + Math.min(0.12, Math.log10(1 + (r.pop || 0)) * 0.04), old = by.get(k);
      if (!old || old.score < score) by.set(k, {name, score, close: s >= 0.6, year: r.year, kind: r.kind, id: r.tid, img: r.img, pop: r.pop || 0, names: r.names});
    }
    return [...by.values()].sort((a, b) => b.score - a.score).slice(0, limit || 9);
  }
  const core = {norm, headDist, like, swapKeys, variants, pick};
  if (typeof module === 'object' && module.exports) module.exports = core;
  const TN = G.TN;
  if (!TN || !TN.i18n || typeof document === 'undefined') return;

  TN.i18n.add({he: {sg_list: 'הצעות', sg_tv: 'סדרה', sg_movie: 'סרט', sg_person: 'שחקנים ויוצרים'}, en: {sg_list: 'Suggestions', sg_tv: 'Series', sg_movie: 'Film', sg_person: 'Actors and creators'}, ru: {sg_list: 'Подсказки', sg_tv: 'Сериал', sg_movie: 'Фильм', sg_person: 'Актёры и авторы'}});
  const t = TN.t;
  const rowOf = (x, kind) => {
    const k = kind || x.media_type;
    if (k === 'person') return x.name && (x.known_for || []).length ? {id: k + x.id, tid: x.id, img: x.profile_path ? TN.tmdbImg(x.profile_path, 'w185') : '', names: [str(x.name).trim()], year: '', kind: k, pop: x.popularity || 0} : null;
    if (k !== 'movie' && k !== 'tv') return null;
    const names = [x.title || x.name, x.original_title || x.original_name].map((n) => str(n).trim()).filter((n, i, l) => n && l.indexOf(n) === i);
    return names.length ? {id: k + x.id, tid: x.id, img: x.poster_path ? TN.tmdbImg(x.poster_path, 'w185') : x.poster || '', names, year: str(x.release_date || x.first_air_date).slice(0, 4), kind: k, pop: x.popularity || 0} : null;
  };
  // the well known titles, read once in three days: what a rough spelling is compared with
  let popular = null;
  function known() {
    if (popular) return popular;
    const lang = TN.lang(), kept = TN.get('sug_pop', null);
    if (kept && kept.lang === lang && Date.now() - kept.at < 3 * 864e5 && Array.isArray(kept.v)) return (popular = Promise.resolve(kept.v));
    const by = new Map(), jobs = [];
    for (const kind of ['movie', 'tv']) for (const l of ['', 'en-US']) for (const page of [1, 2, 3]) jobs.push([kind, l, page]);
    const run = async () => {
      while (jobs.length) {
        const [kind, l, page] = jobs.shift();
        const d = await TN.tmdb('/' + kind + '/popular', Object.assign({page}, l ? {language: l} : {})).catch(() => null);
        for (const x of (d && d.results) || []) { const r = rowOf(x, kind), o = r && by.get(r.id); if (o) r.names.forEach((n) => { if (!o.names.includes(n)) o.names.push(n); }); else if (r) by.set(r.id, r); }
      }
    };
    popular = Promise.all([run(), run(), run()]).then(() => { const v = [...by.values()]; if (v.length) TN.put('sug_pop', {at: Date.now(), lang, v}); else popular = null; return v; });
    return popular;
  }
  const cache = new Map();
  async function ask(q) {
    const k = TN.lang() + '|' + q.toLowerCase(), hit = cache.get(k);
    if (hit && Date.now() - hit.at < 600000) return hit.v;
    let v;
    if (TN.hasTmdbKey()) v = (((await TN.tmdb('/search/multi', {query: q, include_adult: 'false'})) || {}).results || []).map((x) => rowOf(x)).filter(Boolean);
    else {
      const C = await TN.provider('catalog').catch(() => null);
      v = !C || !C.cineSearch ? [] : [].concat(...await Promise.all(['movie', 'tv'].map((m) => C.cineSearch(m, q).then((l) => l.slice(0, 8).map((x) => rowOf(x, m)).filter(Boolean), () => []))));
    }
    cache.set(k, {at: Date.now(), v});
    if (cache.size > 80) cache.delete(cache.keys().next().value);
    return v;
  }
  // titles, and up to two actors / directors whose name begins this way (or whom the catalogue knows by the typed Hebrew name)
  const titles = async (text, o) => {
    const [l, who] = await Promise.all([rows(text, o), o && o.kind ? [] : ask(str(text).trim()).catch(() => [])]);
    const latin = /[a-z]/i.test(text), long = norm(text).length >= 4;
    const ppl = who.filter((x) => x.kind === 'person' && (latin ? like(text, x.names[0]) >= 0.95 : long)).sort((a, b) => b.pop - a.pop).slice(0, 2).map((x) => ({name: x.names[0], kind: 'person'}));
    const out = l.slice();
    out.splice(l.length && l[0].score >= 0.98 ? 2 : l.length && l[0].close && !latin ? 1 : 0, 0, ...ppl);
    return out.slice(0, 9).map((x) => ({name: x.name, sub: [t('sg_' + x.kind), x.year].filter(Boolean).join(' · ')}));
  };
  async function rows(text, o) {
    o = o || {};
    const q = str(text).trim();
    if (Array.from(q).length < 2) return [];
    const of = (l) => l.filter((r) => (o.kind ? r.kind === o.kind : r.kind !== 'person'));
    const first = of(await ask(q).catch(() => [])).map((r) => Object.assign({}, r, {sure: true}));
    let out = pick(q, first);
    if (out.filter((x) => x.close).length < 2 && norm(q).length > 2) {      // nothing close: the name may be typed roughly
      const more = await Promise.all((TN.hasTmdbKey() ? [known().catch(() => [])] : []).concat(variants(q).map((x) => ask(x).catch(() => []))));
      out = pick(q, first.concat(of([].concat(...more))));
    }
    return out;
  }

  let ids = 0;
  function attach(inp) {
    const f = inp.form || inp.closest('form'), mode = inp.getAttribute('data-sug') || f && f.getAttribute('data-sug') || '';
    if (!f || inp._sug || mode === 'off' || inp.id === 'q') return;
    inp._sug = true;
    const id = 'sug_l' + (++ids), box = document.createElement('div');
    box.className = 'sug sug_in'; box.hidden = true;
    if (getComputedStyle(f).position === 'static') f.style.position = 'relative';
    f.append(box);
    const set = (k, v) => inp.setAttribute(k, v);
    set('autocomplete', 'off'); set('role', 'combobox'); set('aria-autocomplete', 'list'); set('aria-expanded', 'false'); set('aria-controls', id);
    let seq = 0, timer = 0, at = -1;
    const items = () => Array.from(box.querySelectorAll('.sugitem'));
    const hide = () => { seq++; clearTimeout(timer); box.hidden = true; box.textContent = ''; f.style.zIndex = ''; at = -1; set('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); };
    const mark = (i) => {
      const l = items();
      at = l.length ? Math.max(-1, Math.min(i, l.length - 1)) : -1;
      l.forEach((b, n) => b.setAttribute('aria-selected', String(n === at)));
      if (at < 0) return inp.removeAttribute('aria-activedescendant');
      set('aria-activedescendant', l[at].id);
      try { l[at].scrollIntoView({block: 'nearest'}); } catch (e) { /* old browser */ }
    };
    const choose = (name) => {
      inp.value = name; hide();
      const b = f.querySelector('button[type="submit"],button:not([type]),.btn');
      if (f.requestSubmit) f.requestSubmit(); else if (b) b.click();
    };
    const draw = (rows) => {
      const had = at >= 0 && items()[at] ? items()[at].getAttribute('data-q') : '';
      box.textContent = '';
      const l = document.createElement('div');
      l.id = id; l.setAttribute('role', 'listbox'); l.setAttribute('aria-label', t('sg_list'));
      rows.forEach((r, i) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'sugitem'; b.id = id + '_' + i; b.tabIndex = -1;
        b.setAttribute('role', 'option'); b.setAttribute('aria-selected', 'false'); b.setAttribute('data-q', r.name);
        b.innerHTML = TN.icon(r.hist ? 'searchhist' : 'search') + '<span dir="auto">' + TN.esc(r.name) + '</span>' + (r.sub ? '<small>' + TN.esc(r.sub) + '</small>' : '');
        b.onmousedown = (e) => e.preventDefault();       // (the field keeps the focus until the click)
        b.onclick = () => choose(r.name);
        l.append(b);
      });
      if (rows.length) box.append(l);
      // as wide as the field; on a narrow page as wide as the whole form. Over what follows the form
      const slim = f.offsetWidth < 560;
      box.style.cssText = `top:${inp.offsetTop + inp.offsetHeight}px;left:${slim ? 0 : inp.offsetLeft}px;right:auto;width:${slim ? f.offsetWidth : inp.offsetWidth}px`;
      box.hidden = !rows.length;
      f.style.zIndex = rows.length ? '60' : '';
      set('aria-expanded', String(rows.length > 0));
      at = -1;
      const k = had ? rows.findIndex((r) => r.name === had) : -1;
      if (k >= 0) mark(k); else inp.removeAttribute('aria-activedescendant');
    };
    const refresh = () => {
      const typed = inp.value.trim(), my = ++seq;
      clearTimeout(timer);
      if (/^(?:https?:|www\.|t\.me\/|@)/i.test(typed)) return hide();
      const S = TN.store || {}, mine = mode === 'radio' || !S.match ? [] : S.match(S.searches(), typed, typed ? 3 : 8).map((name) => ({name, hist: true}));
      const merge = (l) => { const seen = new Set([norm(typed)]); return mine.concat(l).filter((r) => { const k = norm(r.name); return k && !seen.has(k) && seen.add(k); }).slice(0, 9); };
      draw(merge([]));
      if (Array.from(typed).length < 2) return;
      timer = setTimeout(async () => {
        let l = [];
        try {
          if (mode === 'radio') { const R = await TN.provider('radio'); l = (await R.search(typed, {limit: 9})).map((x) => ({name: x.title, sub: x.sub})); }
          else l = await titles(typed, {kind: mode === 'movie' || mode === 'tv' ? mode : ''});
        } catch (e) { l = []; }
        if (my === seq && inp.isConnected && document.activeElement === inp) draw(merge(l));
      }, 250);
    };
    inp.addEventListener('input', refresh);
    inp.addEventListener('click', () => { if (!inp.value && box.hidden) refresh(); });
    f.addEventListener('submit', hide);
    f.addEventListener('focusout', () => setTimeout(() => { if (!f.contains(document.activeElement)) hide(); }, 200));
    inp.addEventListener('keydown', (e) => {
      if (box.hidden) return;
      const n = items().length, stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (e.key === 'ArrowDown') { stop(); mark(Math.min(n - 1, at + 1)); }
      else if (e.key === 'ArrowUp') { if (at < 0) return hide(); stop(); mark(at - 1); }
      else if (e.key === 'Enter' && at >= 0) { stop(); items()[at].click(); }
      else if (e.key === 'Escape') { stop(); hide(); }
    });
    if (document.activeElement === inp && inp._sugTyped) refresh();
  }
  G.TNSuggest = {core, titles, rows, attach};
})(typeof self !== 'undefined' ? self : this);
