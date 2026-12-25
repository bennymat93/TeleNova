'use strict';
// 11.15.1 (owner): "did you mean one or more of these?" - the words of a search are read by the AI in their context (a
// wrong, translated or half remembered name, a nickname, a few words about the plot). What was typed is still searched
// everywhere as it is; the names found here are searched beside it (research: replacing the typed words loses results,
// adding to them gains). A title that the catalogue does not know is never shown (aisearch.js verify).
//   self.TNMeant = {
//     ask(q, {signal}) -> {exact, items: [{title, media, year, poster, score, why}]}   exact: a well known title has this name
//     names(r) -> the titles sure enough to be searched beside the typed words (two at most)
//     join(titles) / split(q)   several chosen titles in one search: 'A | B'
//     show(q, {current, holder, go(q)}) -> promise of ask()'s answer; draws the line in holder and opens the window once}
// Without an AI key the names come from suggest.js alone (typing mistakes, the wrong keyboard).
(function (G) {
  const SEP = ' | ';
  const split = (q) => String(q || '').split(/\s\|\s/).map((x) => x.trim()).filter(Boolean).slice(0, 6);
  const join = (l) => l.map((x) => String(x).replace(/\s*\|\s*/g, ' ').trim()).filter(Boolean).join(SEP);
  const SURE = 0.7, SHOW = 0.45;
  const names = (r) => (!r || r.exact ? [] : r.items.filter((x) => x.score >= SURE).slice(0, 2).map((x) => x.title));
  const core = {split, join, names};
  if (typeof module === 'object' && module.exports) module.exports = core;
  const TN = G.TN;
  if (!TN || !TN.i18n || typeof document === 'undefined') return;

  TN.i18n.add({
    he: {mn_title: 'האם התכוונת לאחד או יותר מאלה?', mn_typed: 'חיפשת: %s', mn_hint: 'לחיצה על שם מציגה את כל הקישורים שלו. אפשר גם לסמן כמה שמות יחד.', mn_pick: 'סימון', mn_go: 'הצגת הקישורים של המסומנים (%s)', mn_stay: 'להישאר עם מה שכתבתי', mn_line: 'האם התכוונת ל:', mn_all: 'כל האפשרויות', mn_tv: 'סדרה', mn_movie: 'סרט'},
    en: {mn_title: 'Did you mean one or more of these?', mn_typed: 'You searched: %s', mn_hint: 'Press a name to see all its links. You can also mark several names together.', mn_pick: 'Mark', mn_go: 'Show the links of the marked (%s)', mn_stay: 'Stay with what I typed', mn_line: 'Did you mean:', mn_all: 'All the options', mn_tv: 'Series', mn_movie: 'Film'},
    ru: {mn_title: 'Возможно, вы имели в виду одно или несколько из этого?', mn_typed: 'Вы искали: %s', mn_hint: 'Нажмите на название, чтобы увидеть все его ссылки. Можно отметить несколько названий.', mn_pick: 'Отметить', mn_go: 'Показать ссылки отмеченных (%s)', mn_stay: 'Оставить мой запрос', mn_line: 'Возможно, вы искали:', mn_all: 'Все варианты', mn_tv: 'Сериал', mn_movie: 'Фильм'},
  });
  const t = TN.t;
  const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };
  const lib = async (name, file) => { if (!G[name]) await TN.loadScript(file).catch(() => {}); return G[name] || null; };

  const mem = new Map(), shown = new Set();
  function ask(q, o) {
    const k = TN.lang() + '|' + String(q).toLowerCase().trim();
    if (!mem.has(k)) { const p = work(String(q).trim(), o || {}); mem.set(k, p); p.then((r) => { if (r.failed) mem.delete(k); }, () => mem.delete(k)); if (mem.size > 40) mem.delete(mem.keys().next().value); }
    return mem.get(k);
  }
  // a known title begins with these words or is called exactly so: nothing to ask. (An unknown one with that name does not count)
  const near = async (q) => { const S = await lib('TNSuggest', 'suggest.js'); return S ? S.rows(q).catch(() => []) : []; };
  const isKnown = (q, rows) => !!G.TNSuggest && rows.some((x) => x.pop >= 2 && x.names.some((n) => G.TNSuggest.core.like(q, n) >= 0.95));
  const known = async (q) => isKnown(q, await near(q));
  async function work(q, o) {
    if (Array.from(q).length < 3 || /^(?:https?:|www\.|t\.me\/|@)/i.test(q)) return {exact: true, items: []};
    const l = await near(q);
    if (isKnown(q, l)) return {exact: true, items: []};
    const typo = l.filter((x) => x.close).slice(0, 4).map((x) => ({media: x.kind, id: x.id, title: x.name, year: x.year, poster: x.img, score: Math.min(0.9, x.score * 0.8), why: ''}));
    const M = await lib('TNSmart', 'smart.js'), r = M ? await M.read(q, o) : null;      // (the same one AI call as the page's own answer)
    const items = (r && r.items) || [], failed = !!(r && r.failed);
    const had = new Set(), all = items.concat(typo).filter((x) => x.score >= SHOW && !had.has(x.media + x.id) && had.add(x.media + x.id)).sort((a, b) => b.score - a.score).slice(0, 8);
    return {exact: false, items: all, failed};
  }

  function css() {
    if (document.getElementById('mn_css')) return;
    const s = document.createElement('style');
    s.id = 'mn_css';
    s.textContent = '.mn{padding:18px 16px 16px}.mn h2{margin:0 0 6px;padding-inline-end:56px}.mn .hint{margin:4px 0}.mn_l{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr));gap:10px;margin:12px 0}.mn_r{display:flex;align-items:stretch;border:1px solid var(--line,rgba(127,127,127,.3));border-radius:12px;overflow:hidden;background:var(--panel,rgba(127,127,127,.07))}' +
      '.mn_r.on{border-color:var(--accent,#ffc857);box-shadow:0 0 0 1px var(--accent,#ffc857)}.mn_b{flex:1;min-width:0;display:flex;gap:12px;align-items:center;padding:8px;border:0;background:none;color:inherit;font:inherit;text-align:start;cursor:pointer}' +
      '.mn_p{flex:none;width:52px;height:78px;border-radius:6px;background:var(--s2,rgba(127,127,127,.2)) center/cover no-repeat}.mn_t{min-width:0;display:flex;flex-direction:column;gap:3px}.mn_t b,.mn_t small{overflow-wrap:anywhere}html[dir="rtl"] .mn_t>*{text-align:right}.mn_t small{opacity:.8}' +
      '.mn_c{flex:none;width:52px;border:0;border-inline-start:1px solid var(--line,rgba(127,127,127,.3));background:none;color:inherit;font-size:20px;cursor:pointer}.mn_b:focus-visible,.mn_c:focus-visible,html[data-shell="tv"] .mn_b:focus,html[data-shell="tv"] .mn_c:focus{outline:3px solid var(--focus,#ffc857);outline-offset:-3px}' +
      '.mn_a{display:flex;flex-wrap:wrap;gap:8px}.mn_line{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}.mn_line[hidden]{display:none}';
    document.head.append(s);
  }
  function openWindow(q, items, go) {
    css();
    const box = el('div', 'mn'), l = el('div', 'mn_l'), a = el('div', 'mn_a'), on = new Set();
    const ask1 = el('p', 'hint', t('mn_typed', '\u2068' + q + '\u2069'));
    const leave = (v) => { TN.closeModal(); go(v); };
    const many = TN.button('btn', '', () => leave(join(items.filter((x) => on.has(x)).map((x) => x.title))));
    const count = () => { many.hidden = !on.size; many.textContent = t('mn_go', on.size); };
    for (const x of items) {
      const r = el('div', 'mn_r'), b = el('button', 'mn_b'), p = el('span', 'mn_p'), tx = el('span', 'mn_t'), n = el('b', '', x.title), c = el('button', 'mn_c', '☐');
      b.type = c.type = 'button'; n.dir = 'auto'; p.setAttribute('aria-hidden', 'true');
      if (x.poster) TN.paint(p, x.poster);
      tx.append(n, el('small', '', [t('mn_' + x.media), x.year].filter(Boolean).join(' · ')));
      if (x.why) { const w = el('small', '', x.why); w.dir = 'auto'; tx.append(w); }
      b.append(p, tx);
      b.onclick = () => leave(x.title);
      c.setAttribute('role', 'checkbox'); c.setAttribute('aria-checked', 'false'); c.setAttribute('aria-label', t('mn_pick') + ': ' + x.title);
      c.onclick = () => { if (on.has(x)) on.delete(x); else on.add(x); const y = on.has(x); r.classList.toggle('on', y); c.textContent = y ? '☑' : '☐'; c.setAttribute('aria-checked', String(y)); count(); };
      r.append(b, c); l.append(r);
    }
    a.append(many, TN.button('btn ghost', t('mn_stay'), () => TN.closeModal()));
    count();
    box.append(el('h2', '', t('mn_title')), ask1, el('p', 'hint', t('mn_hint')), l, a);
    TN.modal(box, {size: 'l'});
  }
  // did the viewer press anything since the search began? (the page may start it before it calls show)
  function watch() {
    const w = {busy: false}, mark = () => { w.busy = true; }, ev = ['pointerdown', 'keydown', 'wheel'];
    ev.forEach((x) => document.addEventListener(x, mark, {capture: true, passive: true}));
    w.end = () => ev.forEach((x) => document.removeEventListener(x, mark, {capture: true}));
    return w;
  }
  async function show(q, o) {
    // the window opens by itself once for a search, and not over something the viewer already began to do
    const w = o.watch || watch();
    let r;
    try { r = await ask(q, {signal: o.signal}); } catch (e) { r = {exact: false, items: []}; }
    w.end();
    if (!o.current() || r.exact || !r.items.length) return r;
    css();
    const line = el('p', 'mn_line');
    line.append(el('span', '', t('mn_line')));
    r.items.slice(0, 3).forEach((x) => { const b = TN.button('chip', x.title, () => o.go(x.title)); b.dir = 'auto'; line.append(b); });
    line.append(TN.button('chip', t('mn_all'), () => openWindow(q, r.items, o.go)));
    o.holder.replaceChildren(line);
    const sheet = document.getElementById('modal');
    if (!w.busy && !shown.has(q) && (!sheet || sheet.hidden)) { shown.add(q); openWindow(q, r.items, o.go); }
    return r;
  }
  G.TNMeant = {core, known, watch, ask, names, join, split, show};
})(typeof self !== 'undefined' ? self : this);
