'use strict';
// V9.4 (9.4.0): "System stats" - exact numbers of what the app holds, each tappable to a window listing the items by category.
// Two kinds of numbers, and the screen says which: SNAPSHOT counts of the open catalogue (exact as of its build time /
// the TMDB export date, from manifest.json) and LIVE counts on this device (computed when the screen opens, again on
// provider / settings / providers events). A number that cannot be known now shows "—" with the reason, never a guess.
// Settings tab 'stats' (provider('stats').settingsPanel(group)) and page #/stats. Credits and licences live here too.
// Provider 'stats': register(id, def), rows(), settingsPanel(group), openList(id), credits(into). Pure parts require()-able.
(function (G) {
  // ---- pure helpers
  // 9.4.9 (0ג) "number = window": n = the number on the row, total = what the window lists, declared = what the row's
  // list says about itself: 'counts' (only the number exists - no list), 'sample' (the window lists other, related
  // items), 'grouped' (it lists groups of the counted things). Nothing declared and the sizes differ -> 'partial'.
  // -> {mode, key, args}: key / args = the summary sentence (i18n key + numbers); 'full' has none.
  const MODES = ['counts', 'sample', 'grouped'];
  function describe(n, total, declared) {
    if (MODES.indexOf(declared) >= 0) return {mode: declared, key: 'st_sum_' + declared, args: declared === 'counts' ? [] : [total]};
    if (n == null || total == null || n === total) return {mode: 'full', key: '', args: []};
    return {mode: 'partial', key: 'st_sum_partial', args: [total, n]};
  }
  // [{cat, items}] -> {cats: [[cat, n]], total}
  function tally(groups) {
    let total = 0;
    // 9.4.1: a paged group carries its exact size in n (its items arrive while scrolling); an 'all' group is the
    // whole list itself (radio, titles): it is the total, not one more category
    const all = (groups || []).find((g) => g.all);
    const cats = (groups || []).filter((g) => !g.all).map((g) => { const n = g.n != null ? g.n : (g.items || []).length; total += n; return [g.cat, n]; });
    if (all) total = all.n != null ? all.n : (all.items || []).length;
    return {cats, total};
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
    if (label && doc && marker.append) { const b = doc.createElement('button'); b.type = 'button'; b.className = 'btn ghost st-morebtn'; b.textContent = label; b.onclick = () => go(); marker.append(b); }
    go();
    return stop;
  }
  // 9.4.1 (4יז): the Global catalogue switches as metaindex.js reads them (get(k, d) = TN.settings.get)
  const OPEN_PARTS = ['wikidata', 'tvmaze', 'animedb', 'archive'];
  function gcState(get) {
    const yes = (k) => { const v = get(k, true); return v !== false && v !== 'false'; };
    const on = yes('gcat_on'), parts = {};
    OPEN_PARTS.concat(['tmdb']).forEach((p) => { parts[p] = on && yes('gcat_' + p); });
    return {on, parts, all: on && OPEN_PARTS.every((p) => parts[p]), any: on && OPEN_PARTS.some((p) => parts[p])};
  }
  // which catalogue rows show: 'open' needs a part of the open index, 'tmdb' / 'tvmaze' that part, no part = always
  function rowVisible(row, st) {
    if (!row || !row.part) return true;
    if (!st.on) return false;
    return row.part === 'open' ? st.any : !!st.parts[row.part];
  }
  // items [{..., <field>}] -> [{cat, items}] sorted by size, then name
  function groupBy(items, field, other) {
    const m = new Map();
    for (const it of items || []) {
      const k = String((typeof field === 'function' ? field(it) : it[field]) || other || '—');
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(it);
    }
    return Array.from(m, ([cat, its]) => ({cat, items: its})).sort((a, b) => b.items.length - a.items.length || a.cat.localeCompare(b.cat));
  }
  // every distinct model id in data/ai_models.json
  function aiModels(d) {
    const res = [];
    for (const prov of Object.keys(d || {})) {
      if (prov === '_doc') continue;
      const s = new Set();
      (function walk(v) {
        if (typeof v === 'string') { if (/^(claude|gemini)[\w.:-]*\d/i.test(v)) s.add(v); } else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') Object.keys(v).forEach((k) => { if (k !== 'price') walk(v[k]); });
      })(d[prov]);
      s.forEach((id) => res.push({name: id, cat: prov}));
    }
    return res;
  }
  // repo/addons.xml -> [{id, name, version}]
  function parseAddons(xml) {
    const out = [];
    const re = /<addon\b([^>]*)>/g;
    let m;
    while ((m = re.exec(String(xml || '')))) {
      const a = {};
      m[1].replace(/(\w+)="([^"]*)"/g, (s, k, v) => { a[k] = v; return s; });
      if (a.id) out.push({id: a.id, name: a.name || a.id, version: a.version || ''});
    }
    return out;
  }
  const addonKind = (id) => (/^repository\./.test(id) ? 'repository' : /^plugin\.video\./.test(id) ? 'video' : /^script\.module\./.test(id) ? 'module' : /^service\./.test(id) ? 'service' : /^script\./.test(id) ? 'script' : 'other');
  const pure = {tally, describe, groupBy, aiModels, parseAddons, addonKind, autoMore, viewH, nearView, gcState, rowVisible, OPEN_PARTS};
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }

  const TN = G.TN;
  if (!TN) return;
  const esc = TN.esc, t = (k, ...a) => TN.t(k, ...a);
  TN.i18n.add({
    he: {st_title: 'נתוני המערכת', st_cat: 'קטלוג (תמונת מצב)', st_live: 'במכשיר הזה (חי)', st_asof: 'נכון ל-%s', st_at: 'חושב ב-%s', st_partial: 'חלקי %s%',
      st_tmdb_movie: 'סרטים ב-TMDB', st_tmdb_tv: 'סדרות ב-TMDB', st_tmdb_person: 'אנשים ב-TMDB', st_tmdb_collection: 'אוספים ב-TMDB', st_tmdb_network: 'רשתות ב-TMDB',
      st_tmdb_company: 'חברות הפקה ב-TMDB', st_tmdb_keyword: 'מילות מפתח ב-TMDB', st_open_total: 'כל הכותרים באינדקס הפתוח', st_open_m: 'סרטים באינדקס הפתוח', st_open_s: 'סדרות באינדקס הפתוח',
      st_open_a: 'אנימה', st_open_p: 'קלאסיקות חופשיות', st_withHe: 'עם שם בעברית', st_withRu: 'עם שם ברוסית', st_withImg: 'עם פוסטר', st_eps: 'פרקים (TVmaze)',
      st_genres: 'ז\'אנרים', st_countries: 'מדינות', st_langs: 'שפות', st_channels: 'ערוצים חיים', st_radio_world: 'תחנות רדיו במאגר העולמי', st_radio_own: 'תחנות רדיו שלי',
      st_mysrc: 'מקורות שלי', st_addons: 'תוספי Stremio', st_modules: 'הרחבות (מודולים)', st_providers: 'ספקים רשומים', st_tools: 'כלים', st_kodi: 'תוספי Kodi במאגר',
      st_ai: 'מודלי AI', st_themes: 'ערכות נושא', st_help: 'נושאי עזרה', st_ui: 'שפות ממשק', st_history: 'היסטוריית צפייה', st_favs: 'מועדפים', st_searches: 'חיפושים',
      st_na_off: 'אין חיבור', st_na_key: 'צריך מפתח', st_na_load: 'לא נטען', st_na_build: 'המאגר עוד נבנה', st_filter: 'סינון...', st_close: 'סגירה', st_loaded: 'טעון', st_notloaded: 'לא טעון',
      st_on: 'פעיל', st_off: 'כבוי', st_explain: 'המספר המדויק מקובץ הייצוא הציבורי של TMDB מתאריך %s (ללא תוכן למבוגרים). TMDB לא מתיר להפיץ את הרשימה עצמה - היא נגישה רק דרך המפתח שלך בעיון.',
      st_browse: 'עיון', st_credits: 'קרדיטים ורישיונות', st_exact: 'כל המספרים מדויקים: קטלוג - נכון לזמן הבנייה; השאר - מחושב עכשיו במכשיר.', st_refresh: 'רענון',
      st_mode_counts: 'מספר בלבד', st_mode_sample: 'דוגמה', st_mode_grouped: 'מקובץ לפי %s', st_mode_partial: 'רשימה חלקית', st_by_series: 'סדרות',
      st_sum_counts: 'מספר בלבד - אין רשימה להציג כאן.', st_sum_sample: 'החלון מציג %s פריטים מהאינדקס הפתוח - לא את כל הרשימה.',
      st_sum_grouped: 'החלון מציג %s קבוצות, לא כל פריט בנפרד.', st_sum_partial: 'ברשימה %s מתוך %s.', st_listed: 'נטענו %s', st_browse_all: 'לרשימה המלאה - עיון',
      st_all_addons: 'כל התוספים',
      st_more: 'עוד', st_gc_none: 'המאגר הגלובלי (או כל חלקיו) כבוי - אין נתוני קטלוג להציג.', st_tmdb_list: 'הרשימה: כותרי האינדקס הפתוח ש-TMDB מכיר (%s). מספר TMDB המלא הוא מקובץ הייצוא שלו.',
      st_tmdb_only: 'TMDB לא מתיר להפיץ את הרשימה הזאת - רק את המספר.', st_eps_list: 'הפרקים עצמם - בגיליון של כל סדרה (TVmaze).'},
    en: {st_title: 'System stats', st_cat: 'Catalogue (snapshot)', st_live: 'On this device (live)', st_asof: 'as of %s', st_at: 'computed %s', st_partial: 'partial %s%',
      st_tmdb_movie: 'TMDB movies', st_tmdb_tv: 'TMDB series', st_tmdb_person: 'TMDB people', st_tmdb_collection: 'TMDB collections', st_tmdb_network: 'TMDB networks',
      st_tmdb_company: 'TMDB companies', st_tmdb_keyword: 'TMDB keywords', st_open_total: 'All titles in the open index', st_open_m: 'Open-index movies', st_open_s: 'Open-index series',
      st_open_a: 'Anime', st_open_p: 'Free classics', st_withHe: 'With a Hebrew name', st_withRu: 'With a Russian name', st_withImg: 'With a poster', st_eps: 'Episodes (TVmaze)',
      st_genres: 'Genres', st_countries: 'Countries', st_langs: 'Languages', st_channels: 'Live channels', st_radio_world: 'Radio stations in the world database', st_radio_own: 'My radio stations',
      st_mysrc: 'My sources', st_addons: 'Stremio add-ons', st_modules: 'Extensions (modules)', st_providers: 'Registered providers', st_tools: 'Tools', st_kodi: 'Kodi add-ons in the repository',
      st_ai: 'AI models', st_themes: 'Themes', st_help: 'Help topics', st_ui: 'UI languages', st_history: 'Watch history', st_favs: 'Favourites', st_searches: 'Searches',
      st_na_off: 'offline', st_na_key: 'needs a key', st_na_load: 'not loaded', st_na_build: 'index still building', st_filter: 'Filter...', st_close: 'Close', st_loaded: 'loaded', st_notloaded: 'not loaded',
      st_on: 'on', st_off: 'off', st_explain: 'The exact number from TMDB\'s public export file of %s (adult titles excluded). TMDB does not allow the list itself to be redistributed - browse it with your own key.',
      st_browse: 'Browse', st_credits: 'Credits and licences', st_exact: 'Every number is exact: the catalogue as of its build time; the rest computed now on this device.', st_refresh: 'Refresh',
      st_mode_counts: 'counts only', st_mode_sample: 'sample', st_mode_grouped: 'grouped by %s', st_mode_partial: 'partial list', st_by_series: 'series',
      st_sum_counts: 'A count only - there is no list to show here.', st_sum_sample: 'This window shows %s items of the open index - not the whole list.',
      st_sum_grouped: 'This window shows %s groups, not every item.', st_sum_partial: 'The list holds %s of %s.', st_listed: '%s listed', st_browse_all: 'Full list - Browse',
      st_all_addons: 'All add-ons',
      st_more: 'More', st_gc_none: 'The global catalogue (or every part of it) is off - no catalogue numbers to show.', st_tmdb_list: 'The list: titles of the open index that TMDB also knows (%s). TMDB\'s full number comes from its export file.',
      st_tmdb_only: 'TMDB does not allow this list to be redistributed - only the number.', st_eps_list: 'The episodes themselves are in each series\' sheet (TVmaze).'},
    ru: {st_title: 'Статистика', st_cat: 'Каталог (снимок)', st_live: 'На этом устройстве (сейчас)', st_asof: 'на %s', st_at: 'посчитано %s', st_partial: 'частично %s%',
      st_tmdb_movie: 'Фильмы в TMDB', st_tmdb_tv: 'Сериалы в TMDB', st_tmdb_person: 'Люди в TMDB', st_tmdb_collection: 'Коллекции в TMDB', st_tmdb_network: 'Телесети в TMDB',
      st_tmdb_company: 'Компании в TMDB', st_tmdb_keyword: 'Ключевые слова в TMDB', st_open_total: 'Все названия открытого индекса', st_open_m: 'Фильмы открытого индекса', st_open_s: 'Сериалы открытого индекса',
      st_open_a: 'Аниме', st_open_p: 'Свободная классика', st_withHe: 'С названием на иврите', st_withRu: 'С названием на русском', st_withImg: 'С постером', st_eps: 'Эпизоды (TVmaze)',
      st_genres: 'Жанры', st_countries: 'Страны', st_langs: 'Языки', st_channels: 'Телеканалы', st_radio_world: 'Радиостанции в мировой базе', st_radio_own: 'Мои радиостанции',
      st_mysrc: 'Мои источники', st_addons: 'Дополнения Stremio', st_modules: 'Расширения (модули)', st_providers: 'Зарегистрированные провайдеры', st_tools: 'Инструменты', st_kodi: 'Дополнения Kodi в репозитории',
      st_ai: 'Модели ИИ', st_themes: 'Темы', st_help: 'Разделы справки', st_ui: 'Языки интерфейса', st_history: 'История просмотра', st_favs: 'Избранное', st_searches: 'Поиски',
      st_na_off: 'нет связи', st_na_key: 'нужен ключ', st_na_load: 'не загружено', st_na_build: 'индекс ещё строится', st_filter: 'Фильтр...', st_close: 'Закрыть', st_loaded: 'загружен', st_notloaded: 'не загружен',
      st_on: 'вкл', st_off: 'выкл', st_explain: 'Точное число из публичного файла экспорта TMDB от %s (без контента для взрослых). TMDB не разрешает распространять сам список - смотрите его со своим ключом.',
      st_browse: 'Обзор', st_credits: 'Авторы и лицензии', st_exact: 'Все числа точные: каталог - на момент сборки; остальное посчитано сейчас на устройстве.', st_refresh: 'Обновить',
      st_mode_counts: 'только число', st_mode_sample: 'выборка', st_mode_grouped: 'сгруппировано: %s', st_mode_partial: 'неполный список', st_by_series: 'сериалы',
      // 11.10.0: a count as 'label: n' - the Russian noun after a number changes with it (21 названий, 22 оценок were wrong)
      st_sum_counts: 'Только число - списка здесь нет.', st_sum_sample: 'Элементов открытого индекса в окне: %s - не весь список.',
      // 11.10.0: a count as 'label: n' - the Russian noun after a number changes with it (21 названий, 22 оценок were wrong)
      st_sum_grouped: 'Групп в окне: %s, а не каждый элемент.', st_sum_partial: 'В списке %s из %s.', st_listed: 'загружено %s', st_browse_all: 'Полный список - Обзор',
      st_all_addons: 'Все дополнения',
      st_more: 'Ещё', st_gc_none: 'Глобальный каталог (или все его части) выключен - числа каталога не показываются.', st_tmdb_list: 'Список: названия открытого индекса, известные TMDB (%s). Полное число TMDB - из его файла экспорта.',
      st_tmdb_only: 'TMDB не разрешает распространять этот список - только число.', st_eps_list: 'Сами эпизоды - в карточке каждого сериала (TVmaze).'},
  });
  const NA = (why) => ({n: null, why});
  const why = (e, cat) => (navigator.onLine === false ? NA(t('st_na_off')) : e && e.code === 'need-key' ? NA(t('st_na_key')) : NA(t(cat ? 'st_na_build' : 'st_na_load')));
  const fmt = (n) => TN.fmtNum(n);

  // ---- registry
  const ROWS = [];
  function register(id, def) {
    if (!/^[a-z][a-zA-Z0-9_.]*$/.test(id) || !def || typeof def.count !== 'function') throw new Error('stats.register: bad id or def');
    const i = ROWS.findIndex((r) => r.id === id);
    const row = Object.assign({id, group: 'live'}, def);
    if (i >= 0) ROWS[i] = row; else ROWS.push(row);
  }
  const MI = () => TN.provider('metaindex');
  const man = async () => { const P = await MI(); if (!P) throw new Error('no metaindex'); return P.manifest(); };
  // group A: catalogue snapshot. 9.4.1: each row says which part of the Global catalogue it needs (row.part), and a
  // number counts only the parts that are on (the build's own counts when all are on, an exact scan otherwise).
  const gc = () => gcState((k, d) => TN.settings.get(k, d));
  const TYN = {m: 1, s: 2, a: 3, p: 4};
  // a paged list of index titles for filter f: {next(n)} -> {items, done}; with a filter text, the index search
  function titleStream(f) {
    return (q) => {
      let cur = null, done = false;
      return {async next(n) {
        const P = await MI();
        if (!P) throw new Error('no metaindex');
        const item = (r) => ({name: r.name || '—', sub: [r.year || '', P.typeName(r.type)].filter(Boolean).join(' · '), open: () => P.details(r)});
        if (q) {
          if (done) return {items: [], done: true};
          done = true;
          const rows = (await P.find(q, P.lang(), 1000)).filter((r) => (!f.type || r.type === TYN[f.type]) && (!f.flag || (r.rec.flags & f.flag) === f.flag));
          return {items: rows.map(item), done: true};
        }
        if (!cur) cur = P.cursor(f, P.lang());
        const rows = await cur.next(n);
        return {items: rows.map(item), done: cur.done};
      }};
    };
  }
  const openCount = async (f, k) => {
    const m = await man();
    if (gc().all) { const v = k ? m.counts && m.counts.open && m.counts.open[k] : m.total; if (v == null) return NA(t('st_na_build')); return {n: v, asOf: m.build}; }
    const P = await MI();
    return {n: await P.count(f), asOf: m.build};
  };
  const typeGroups = async () => {
    const P = await MI(), m = await man(), o = (m.counts && m.counts.open) || {}, all = gc().all;
    return Promise.all(['m', 's', 'a', 'p'].map(async (k) => ({cat: P.typeName(TYN[k]), n: all && o[k] != null ? o[k] : await P.count({type: k}), stream: titleStream({type: k})})));
  };
  ['movie', 'tv', 'person', 'collection', 'network', 'company', 'keyword'].forEach((k) => register('tmdb.' + k, {group: 'cat', part: 'tmdb', label: 'st_tmdb_' + k,
    async count() { const m = await man(); const v = m.tmdb && m.tmdb[k]; return v == null ? NA(t('st_na_build')) : {n: v, asOf: m.tmdb.date}; },
    async list() {
      const m = await man();
      const out = [];
      out.mode = 'counts';                       // 9.4.9 (0ג): TMDB's export gives the number only - the window says so
      // (no out.browse: #/browse lists titles - there is no list of people / collections / networks / companies / keywords)
      if (k === 'movie' || k === 'tv') {
        // TMDB's own list may not be redistributed: the window lists every title of the open index TMDB knows
        const P = await MI(), f = {type: k === 'tv' ? 's' : 'm', flag: 8};
        const n = await P.count(f);
        const L = [{cat: t(k === 'tv' ? 'st_open_s' : 'st_open_m') + ' · TMDB', all: true, n, stream: titleStream(f)}];
        L.note = t('st_tmdb_list', fmt(n)) + ' ' + t('st_explain', (m.tmdb && m.tmdb.date) || '—');
        L.mode = 'sample';                       // the open-index titles TMDB knows, not TMDB's own list
        L.browse = P.link({type: f.type});
        return L;
      }
      out.note = t('st_tmdb_only') + ' ' + t('st_explain', (m.tmdb && m.tmdb.date) || '—');
      return out;
    }}));
  // every title, by type (the categories), paged while scrolling
  register('open.total', {group: 'cat', part: 'open', label: 'st_open_total', count: () => openCount({}, ''),
    async list() { const r = await openCount({}, ''); const L = await typeGroups(); L.unshift({cat: TN.t('mi_all'), all: true, n: r.n, stream: titleStream({})}); return L; }});
  [['m', 'st_open_m'], ['s', 'st_open_s'], ['a', 'st_open_a'], ['p', 'st_open_p']].forEach(([k, lab]) => register('open.' + k, {group: 'cat', part: 'open', label: lab,
    count: () => openCount({type: k}, k),
    async list() {
      const P = await MI(), r = await openCount({type: k}, k);
      const L = [{cat: TN.t('mi_all'), all: true, n: r.n, stream: titleStream({type: k})}];
      // the genres of this type as categories, each paged too
      const m = await man();
      (m.dict.genre || []).forEach((gn) => { const f = {type: k, g: gn}; L.push({cat: P.genreLabel(gn), n: null, stream: titleStream(f), f}); });
      await Promise.all(L.slice(1).map(async (g) => { g.n = await P.count(g.f); }));
      return L.filter((g, i) => !i || g.n > 0);
    }}));
  [['withHe', 'st_withHe', 1], ['withRu', 'st_withRu', 2], ['withImg', 'st_withImg', 4]].forEach(([k, lab, flag]) => register('open.' + k, {group: 'cat', part: 'open', label: lab,
    count: () => openCount({flag}, k),
    async list() { const r = await openCount({flag}, k); const L = await Promise.all(['m', 's', 'a', 'p'].map(async (ty) => { const P = await MI(); const f = {type: ty, flag}; return {cat: P.typeName(TYN[ty]), n: await P.count(f), stream: titleStream(f)}; }));
      L.unshift({cat: TN.t('mi_all'), all: true, n: r.n, stream: titleStream({flag})}); return L.filter((g) => g.all || g.n > 0); }}));
  register('open.episodes', {group: 'cat', part: 'tvmaze', label: 'st_eps',
    async count() { const m = await man(); const o = (m.counts && m.counts.open) || {}; return o.episodes == null ? NA(t('st_na_build')) : {n: o.episodes, asOf: m.build, partial: o.episodesCoverage < 1 ? Math.floor(o.episodesCoverage * 100) : 0}; },
    async list() {
      const m = await man(), o = (m.counts && m.counts.open) || {};
      // the series that carry episodes (each opens its sheet with the seasons and episodes)
      // 9.4.1: packs with the per-record flag 64 list exactly the counted series (header == list); older packs show the number only
      const L = o.withEps != null ? [{cat: TN.t('mi_s'), all: true, n: o.withEps, stream: titleStream({flag: 64})}]
        : [{cat: TN.t('mi_s'), all: true, n: o.episodesShows || 0, items: []}];
      L.mode = 'grouped';                        // 9.4.9 (0ג): the number counts episodes, the window lists their series
      L.by = t('st_by_series');
      L.browse = '#/browse/type=s';
      L.note = t('st_eps_list') + ' ' + fmt(o.withEps != null ? o.withEps : (o.episodesShows || 0)) + ' / ' + fmt(m.sources && m.sources.tvmaze ? m.sources.tvmaze.items : 0) + ' · ' + t('st_partial', Math.floor((o.episodesCoverage || 0) * 100));
      return L;
    }});
  [['genre', 'st_genres', 'byGenre', 'g'], ['country', 'st_countries', 'byCountry', 'c'], ['lang', 'st_langs', 'byLang', 'l']].forEach(([k, lab, by, fk]) => register('dict.' + k, {group: 'cat', part: 'open', label: lab,
    async count() { const m = await man(); return {n: ((m.dict && m.dict[k]) || []).length, asOf: m.build}; },
    async list() { const m = await man(), P = await MI(), cnt = (m.counts && m.counts[by]) || {}; const lb = k === 'genre' ? P.genreLabel : k === 'country' ? P.countryLabel : P.langLabel;
      return [{cat: t(lab), items: (m.dict[k] || []).map((v) => { const f = {}; f[fk] = v; return {name: lb(v), sub: cnt[v] != null ? fmt(cnt[v]) : '', href: P.link(f)}; })}]; }}));

  // group B: live on this device
  async function channelItems() {
    const P = await TN.provider('iptv');
    if (!P || !P.load) throw new Error('not loaded');
    const lists = await Promise.all(['tn', 'il'].map((l) => P.load(l).catch(() => ({items: []}))));
    const seen = new Set(), out = [];
    lists.forEach((d, i) => (d.items || []).forEach((c) => { const k = String(c.name || '').toLowerCase().trim(); if (!k || seen.has(k)) return; seen.add(k); out.push({name: c.name_he && TN.lang() === 'he' ? c.name_he : c.name, sub: c.kodi_only ? 'Kodi' : '', cat: c.group || c.category || (i ? 'iptv-org IL' : 'BN Stream')}); }));
    return out;
  }
  register('live.channels', {label: 'st_channels', async count() { return {n: (await channelItems()).length}; }, async list() { return groupBy(await channelItems(), 'cat'); }});
  const RB = 'https://de1.api.radio-browser.info/json';
  register('live.radio_world', {label: 'st_radio_world',
    async count() { const d = await TN.fetchT(RB + '/stats', {cache: 'no-store'}, 15000, (r) => r.json()); return {n: d.stations, asOf: new Date().toISOString()}; },
    // 9.4.1 (0ג): the window lists every station it counts, paged from radio-browser while scrolling, by country
    // 9.4.9: /stats counts the working stations, so the list and the country chips leave the broken ones out too
    async list() {
      const [st, d] = await Promise.all([TN.fetchT(RB + '/stats', {cache: 'no-store'}, 15000, (r) => r.json()), TN.fetchT(RB + '/countries?hidebroken=true', {}, 20000, (r) => r.json())]);
      const L = [{cat: TN.t('mi_all'), all: true, n: st.stations, stream: radioStream('')}];
      d.filter((c) => c.stationcount > 0 && c.iso_3166_1).sort((a, b) => b.stationcount - a.stationcount).forEach((c) => L.push({cat: c.name, n: c.stationcount, stream: radioStream(c.iso_3166_1)}));
      return L;
    }});
  // a paged station list (all, or one country), name order; a filter text searches by name on the server
  function radioStream(cc) {
    return (q) => {
      let off = 0;
      return {async next(n) {
        const p = new URLSearchParams({limit: String(n), offset: String(off), order: 'name', hidebroken: 'true'});
        if (cc) { p.set('countrycode', cc); }
        if (q) p.set('name', q);
        const d = await TN.fetchT(RB + '/stations/search?' + p.toString(), {}, 20000, (r) => { if (!r.ok) throw new Error('radio ' + r.status); return r.json(); });
        off += d.length;
        return {items: d.map((s) => ({name: s.name || '—', sub: [s.countrycode, s.codec, s.bitrate ? s.bitrate + 'k' : '', s.tags ? String(s.tags).split(',').slice(0, 2).join(', ') : ''].filter(Boolean).join(' · ')})), done: d.length < n};
      }};
    };
  }
  const ownRadio = () => (TN.get('radio_own', []) || []).filter((s) => s && s.name);
  register('live.radio_own', {label: 'st_radio_own', async count() { return {n: ownRadio().length}; }, async list() { return groupBy(ownRadio().map((s) => ({name: s.name, sub: s.url, cat: s.country || s.tags || 'BN'})), 'cat'); }});
  async function mysrc() { await TN.load('mysources').catch(() => null); const P = await TN.provider('mysrc'); if (!P || !P.list) throw new Error('not loaded'); return P.list() || []; }
  register('live.mysources', {label: 'st_mysrc', async count() { return {n: (await mysrc()).length}; },
    async list() { return groupBy((await mysrc()).map((s) => ({name: s.name || s.label || s.url, sub: (s.on === false ? t('st_off') : t('st_on')), cat: s.type || s.kind})), 'cat'); }});
  async function addons() { const P = await TN.provider('sources'); if (!P || !P.addons) throw new Error('not loaded'); return P.addons() || []; }
  register('live.addons', {label: 'st_addons', async count() { return {n: (await addons()).length}; },
    async list() {
      const rows = [], all = [];
      (await addons()).forEach((a) => { const m = a.manifest || a; const res = [].concat(m.resources || []).map((r) => (typeof r === 'string' ? r : r && r.name)).filter(Boolean);
        all.push({name: m.name || a.name || a.url || '—', sub: [m.version || '', res.join(', ')].filter(Boolean).join(' · ')});
        (res.length ? res : ['—']).forEach((r) => rows.push({name: m.name || a.name || a.url || '—', sub: m.version || '', cat: r})); });
      // 9.4.9 (0ג): an add-on with three resources was listed three times (number 4, window 11)
      return [{cat: t('st_all_addons'), all: true, items: all}].concat(groupBy(rows, 'cat'));
    }});
  const KIND_OF = (d) => (d.kinds.length ? d.kinds.join(' + ') : d.pages.length ? 'pages' : 'library');
  const loaded = (m) => !!document.querySelector('script[src="' + m + '.js"],script[src$="/' + m + '.js"]');
  function modules() { const M = TN.modules ? TN.modules() : {}; return Object.keys(M).map((m) => ({name: m, sub: (loaded(m) ? t('st_loaded') : t('st_notloaded')) + (M[m].pages.length ? ' · #/' + M[m].pages.join(', #/') : ''), cat: KIND_OF(M[m])})); }
  register('live.modules', {label: 'st_modules', async count() { if (!TN.modules) return NA(t('st_na_load')); return {n: Object.keys(TN.modules()).length}; }, async list() { return groupBy(modules(), 'cat'); }});
  function provs() {
    const M = TN.modules ? TN.modules() : {}, out = [];
    Object.keys(M).forEach((m) => M[m].kinds.forEach((k) => out.push({name: m, sub: TN.providerOn(m) ? t('st_on') : t('st_off'), cat: k})));
    return out;
  }
  register('live.providers', {label: 'st_providers', async count() { if (!TN.modules) return NA(t('st_na_load')); return {n: provs().length}; }, async list() { return groupBy(provs(), 'cat'); }});
  // the tool pages (one row per screen that does a job rather than show content)
  const TOOLS = [['backup', 'data'], ['transfer', 'data'], ['gdrive', 'data'], ['status', 'system'], ['aio', 'sources'], ['srcedit', 'sources'], ['mysources', 'sources'], ['services', 'system'],
    ['device', 'system'], ['find', 'search'], ['searchhist', 'search'], ['browse', 'search'], ['stats', 'system'], ['help', 'system'], ['sleep', 'playback'], ['watch', 'search'], ['users', 'data'], ['tglogin', 'accounts']];
  function tools() {
    const M = TN.modules ? TN.modules() : {}, pages = new Set(['searchhist', 'users', 'settings']);
    Object.keys(M).forEach((m) => M[m].pages.forEach((p) => pages.add(p)));
    return TOOLS.filter(([p]) => pages.has(p) || p === 'transfer').map(([p, area]) => ({name: TN.t('m_' + p) !== 'm_' + p ? TN.t('m_' + p) : p, sub: '#/' + p, href: p === 'transfer' ? '#/settings/data' : '#/' + p, cat: area}));
  }
  register('live.tools', {label: 'st_tools', async count() { return {n: tools().length}; }, async list() { return groupBy(tools(), 'cat'); }});
  const KODI_XML = 'https://bennymat93.github.io/TeleNova/repo/addons.xml';
  const kodiAddons = async () => parseAddons(await TN.fetchT(KODI_XML, {cache: 'no-store'}, 15000, (r) => { if (!r.ok) throw new Error('addons ' + r.status); return r.text(); }));
  register('live.kodi', {label: 'st_kodi', async count() { return {n: (await kodiAddons()).length, asOf: new Date().toISOString()}; },
    async list() { return groupBy((await kodiAddons()).map((a) => ({name: a.name, sub: a.id + ' ' + a.version, cat: addonKind(a.id)})), 'cat'); }});
  const aiList = async () => aiModels(await TN.fetchT('data/ai_models.json', {}, 15000, (r) => r.json()));
  register('live.ai', {label: 'st_ai', async count() { return {n: (await aiList()).length}; }, async list() { return groupBy(await aiList(), 'cat'); }});
  const themes = () => (G.TNTheme && G.TNTheme.list ? G.TNTheme.list() : null);
  register('live.themes', {label: 'st_themes', async count() { const l = themes(); return l ? {n: l.length} : NA(t('st_na_load')); },
    async list() { return groupBy((themes() || []).map((x) => ({name: x.name, sub: x.desc, cat: (x.modes || []).join(' / ') || '—'})), 'cat'); }});
  async function helpIds() { if (!G.TNHelp) await TN.load('help').catch(() => null); if (!G.TNHelp) throw new Error('not loaded'); return G.TNHelp.topics(); }
  register('live.help', {label: 'st_help', async count() { return {n: (await helpIds()).length}; },
    async list() { return groupBy((await helpIds()).map((id) => ({name: id, href: '#/help/' + id, cat: id.split('.')[0]})), 'cat'); }});
  register('live.ui', {label: 'st_ui', async count() { return {n: 3}; }, async list() { return [{cat: t('st_ui'), items: [{name: 'עברית', sub: 'he'}, {name: 'English', sub: 'en'}, {name: 'Русский', sub: 'ru'}]}]; }});
  const lib = (k) => { try { const s = TN.store; const v = k === 'history' ? s.history() : k === 'favs' ? s.favs() : s.searches(); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  [['history', 'st_history'], ['favs', 'st_favs'], ['searches', 'st_searches']].forEach(([k, lab]) => register('lib.' + k, {label: lab, async count() { return {n: lib(k).length}; },
    async list() { return groupBy(lib(k).map((x) => (typeof x === 'string' ? {name: x, cat: '—'} : {name: x.label || x.title || x.q || x.id || '—', sub: x.extra && typeof x.extra === 'string' && !/^https?:/.test(x.extra) ? x.extra : '', cat: x.kind || '—'})), 'cat'); }}));

  // ---- the list window: chips by category with exact counts, a filter box, rows drawn 200 at a time.
  // 9.4.1 (0ג): a group may be paged ({n, stream(q) -> {next(n)}}) - the window then lists the FULL set it counts
  // (66,936 stations, every title) while scrolling; an 'all' group is the whole list behind the "All" chip.
  async function openList(id) {
    const row = ROWS.find((r) => r.id === id);
    if (!row || !row.list) return;
    const box = document.createElement('div');
    box.className = 'st-win';
    box.innerHTML = `<h2 dir="auto"></h2><p class="hint st-sum" role="status">…</p><p class="hint st-note" dir="auto"></p><div class="chips st-chips" role="toolbar"></div><input type="search" class="input st-filter" dir="auto"><ul class="st-list"></ul><div class="st-end"></div>`;
    box.querySelector('h2').textContent = t(row.label);
    const fi = box.querySelector('.st-filter');
    fi.placeholder = t('st_filter');
    fi.setAttribute('aria-label', t('st_filter'));
    TN.modal(box);
    let groups = [], shown = null;
    // 9.4.9 (0ג): the number that opened the window (counted again now, so both sides are of the same moment)
    const counted = Promise.resolve().then(() => row.count()).then((r) => (r && r.n != null ? r.n : null)).catch(() => null);
    try { groups = await row.list(); shown = await counted; } catch (e) { box.querySelector('.st-sum').textContent = (why(e, row.group === 'cat').why || TN.t('core_load_fail')); return; }
    if (!box.isConnected) return;
    const tl = tally(groups);
    const allG = groups.find((g) => g.all), cats = groups.filter((g) => !g.all);
    const nOf = (g) => (g.n != null ? g.n : (g.items || []).length);
    // "number = window": the heading carries the row's own number; a window that lists something else (a sample, groups,
    // nothing at all, or fewer items) says so in its title and in the summary line - never silently
    const ds = describe(shown, tl.total, groups.mode);
    const sumEl = box.querySelector('.st-sum');
    const catsTxt = fmt(cats.length) + ' ' + (TN.lang() === 'he' ? 'קטגוריות' : TN.lang() === 'ru' ? 'категорий' : 'categories');
    const sumBase = t(row.label) + ': ' + fmt(shown != null ? shown : tl.total) + ' · ' + (ds.key ? t(ds.key, ...ds.args.map(fmt)) : catsTxt);
    sumEl.textContent = sumBase;
    if (ds.mode !== 'full') box.querySelector('h2').textContent = t(row.label) + ' – ' + t('st_mode_' + ds.mode, groups.by || '');
    box.setAttribute('data-mode', ds.mode);
    box.querySelector('.st-note').textContent = groups.note || '';
    if (groups.browse) {
      const a = document.createElement('a');
      a.className = 'btn ghost st-browse';
      a.href = groups.browse;
      a.textContent = t('st_browse_all');
      a.onclick = () => TN.closeModal();
      box.querySelector('.st-note').after(a);
    }
    if (ds.mode === 'counts') { ['.st-chips', '.st-filter', '.st-list', '.st-end'].forEach((q1) => { box.querySelector(q1).hidden = true; }); return; }
    let cat = '', q = '', gen = 0, stop = null;
    const chipBox = box.querySelector('.st-chips'), ul = box.querySelector('.st-list'), end = box.querySelector('.st-end');
    const chip = (k, label, n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (k === cat ? ' on' : '');
      b.setAttribute('aria-pressed', k === cat ? 'true' : 'false');
      b.textContent = label + (n != null ? ' · ' + fmt(n) : '');
      b.onclick = () => { cat = k; draw(); };
      return b;
    };
    function render(items) {
      const frag = document.createDocumentFragment();
      items.forEach((it) => {
        const li = document.createElement('li');
        const a = document.createElement(it.href ? 'a' : it.open ? 'button' : 'span');
        if (it.href) { a.href = it.href; a.onclick = () => { if (/^#\//.test(it.href)) TN.closeModal(); }; }
        else if (it.open) { a.type = 'button'; a.onclick = () => it.open(); }
        a.className = 'st-item';
        a.setAttribute('dir', 'auto');
        a.innerHTML = `<b>${esc(it.name)}</b>` + (it.sub ? ` <small>${esc(it.sub)}</small>` : '') + (!cat && it._cat && cats.length > 1 ? ` <i>${esc(it._cat)}</i>` : '');
        li.append(a);
        frag.append(li);
      });
      ul.append(frag);
    }
    function source() {
      const src = cat ? cats.find((g) => g.cat === cat) : allG;
      if (src && src.stream) return src.stream(q);
      const ql = q.toLowerCase(), pending = [];
      (src ? [src] : cats).forEach((g) => (g.items || []).forEach((it) => { if (!ql || (String(it.name) + ' ' + String(it.sub || '')).toLowerCase().includes(ql)) pending.push(Object.assign({_cat: g.cat}, it)); }));
      return {next: async (n) => ({items: pending.splice(0, n), done: !pending.length})};
    }
    function draw() {
      chipBox.replaceChildren(chip('', TN.t('mi_all'), tl.total), ...cats.map((g) => chip(g.cat, g.cat, nOf(g))));
      ul.replaceChildren();
      end.replaceChildren();
      if (stop) stop();
      const my = ++gen, it = source();
      let loaded = 0;
      end.textContent = '…';
      const step = async () => {
        if (my !== gen) return false;
        let r;
        try { r = await it.next(200); } catch (e) { if (my === gen) end.textContent = TN.t('core_load_fail'); return false; }
        if (my !== gen) return false;
        render(r.items || []);
        loaded += (r.items || []).length;
        if (r.done) {
          end.replaceChildren();
          if (!ul.firstChild) end.textContent = '—';
          // the whole list is on screen and it is not the size the heading gave (a live source moved meanwhile): say it
          if (!q && !cat && ds.mode === 'full' && loaded !== tl.total) sumEl.textContent = sumBase + ' · ' + t('st_listed', fmt(loaded));
          return false;
        }
        return true;
      };
      stop = autoMore(G, end, step, () => box.isConnected && my === gen, t('st_more'));
    }
    let ft = 0;
    fi.oninput = () => { clearTimeout(ft); ft = setTimeout(() => { q = fi.value.trim(); draw(); }, 250); };
    draw();
  }

  // ---- the panel
  async function fill(li, row) {
    const v = li.querySelector('.st-n'), s = li.querySelector('.st-s');
    let r;
    try { r = await row.count(); } catch (e) { r = why(e, row.group === 'cat'); }
    if (!li.isConnected) return;
    li._n = r.n;
    if (r.n == null) { v.textContent = '—'; s.textContent = r.why || ''; li.classList.add('na'); return; }
    v.textContent = fmt(r.n);
    const bits = [];
    if (r.partial) bits.push(t('st_partial', r.partial));
    if (r.asOf) bits.push((row.group === 'cat' ? t('st_asof', TN.fmtDate(r.asOf)) : t('st_at', TN.fmtTime ? TN.fmtTime(new Date()) : '')));
    else bits.push(t('st_at', TN.fmtTime ? TN.fmtTime(new Date()) : new Date().toLocaleTimeString()));
    s.textContent = bits.join(' · ');
  }
  function section(into, title, group) {
    const h = document.createElement('h2');
    h.textContent = title;
    const ul = document.createElement('ul');
    ul.className = 'st-rows';
    into.append(h, ul);
    const st = gc();
    const rows = ROWS.filter((r) => r.group === group && rowVisible(r, st));
    if (!rows.length) { const li = document.createElement('li'); li.className = 'hint'; li.textContent = t('st_gc_none'); ul.append(li); }
    for (const row of rows) {
      const li = document.createElement('li');
      li.innerHTML = `<button type="button" class="st-row"><span class="st-l" dir="auto"></span><span class="st-n">…</span><span class="st-s hint"></span></button>`;
      li.querySelector('.st-l').textContent = t(row.label);
      li.querySelector('button').onclick = () => openList(row.id);
      li.setAttribute('data-id', row.id);
      ul.append(li);
      fill(li, row);
    }
    return ul;
  }
  // 9.4.1 (4יז): the Global catalogue switches - a master and one per part, synced (twins.js gcat_* <-> Kodi nova
  // settings.xml, the same ids). The labels live in metaindex.js (gc_*); English fallbacks until it is loaded.
  const GC_LABEL = {gc_master: 'Global catalogue', gc_master_txt: 'Off - the app works as before (TMDB / Cinemeta only).', gc_parts: 'Parts of the catalogue',
    gc_wikidata: 'Wikidata', gc_tvmaze: 'TVmaze', gc_animedb: 'Anime (anime-offline-database)', gc_archive: 'Internet Archive', gc_tmdb: 'TMDB'};
  const gt = (k) => { const v = TN.t(k); return v && v !== k ? v : GC_LABEL[k] || k; };
  function switches(into, redraw) {
    const st = gc();
    const wrap = document.createElement('div');
    wrap.className = 'st-gc';
    const mk = (key, label, hint, on, disabled, sub) => {
      const lab = document.createElement('label');
      lab.className = 'st-gcrow' + (sub ? ' sub' : '');
      const sw = document.createElement('input');
      sw.type = 'checkbox'; sw.className = 'switch'; sw.setAttribute('role', 'switch'); sw.checked = on; sw.disabled = !!disabled;
      sw.setAttribute('aria-label', label); sw.setAttribute('data-key', key);
      sw.onchange = () => { TN.settings.set(key, sw.checked); redraw(); };
      const tx = document.createElement('span');
      tx.setAttribute('dir', 'auto');
      tx.innerHTML = `<b>${esc(label)}</b>` + (hint ? `<small class="hint">${esc(hint)}</small>` : '');
      lab.append(tx, sw);
      return lab;
    };
    const yes = (k) => { const v = TN.settings.get(k, true); return v !== false && v !== 'false'; };
    wrap.append(mk('gcat_on', gt('gc_master'), gt('gc_master_txt'), st.on, false, false));
    const h = document.createElement('p');
    h.className = 'hint st-gcparts';
    h.textContent = gt('gc_parts');
    wrap.append(h);
    OPEN_PARTS.concat(['tmdb']).forEach((p) => wrap.append(mk('gcat_' + p, gt('gc_' + p), '', yes('gcat_' + p), !st.on, true)));
    into.append(wrap);
    // the labels arrive with metaindex.js: load it once and redraw if they were missing
    if (TN.t('gc_master') === 'gc_master') TN.provider('metaindex').then(() => { if (wrap.isConnected && TN.t('gc_master') !== 'gc_master') redraw(); }).catch(() => {});
    return wrap;
  }
  function settingsPanel(group) {
    const box = document.createElement('div');
    box.className = 'st-panel';
    group.append(box);
    const draw = () => {
      box.replaceChildren();
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = t('st_exact');
      switches(box, draw);
      box.append(p, TN.button('btn ghost', t('st_refresh'), () => { TN.provider('metaindex').then((P) => P && P.manifest(true)).catch(() => {}).then(draw); }));
      section(box, t('st_cat'), 'cat');
      section(box, t('st_live'), 'live');
      const h = document.createElement('h2');
      h.textContent = t('st_credits');
      box.append(h);
      credits(box);
    };
    draw();
    // live rows again when the registry or the settings change (debounced)
    let tm = 0;
    const again = () => { clearTimeout(tm); tm = setTimeout(() => { if (!box.isConnected) return offs.forEach((f) => f()); box.querySelectorAll('.st-rows li').forEach((li) => { const r = ROWS.find((x) => x.id === li.getAttribute('data-id')); if (r && r.group !== 'cat') fill(li, r); }); }, 400); };
    const offs = ['provider', 'settings', 'providers', 'sources'].map((ev) => TN.on(ev, again));
    // a switch changed here, on another device (sync) or in Kodi: the catalogue rows follow (only the active parts)
    let gcSeen = JSON.stringify(gc());
    offs.push(TN.on('settings', () => { if (!box.isConnected) return; const now = JSON.stringify(gc()); if (now !== gcSeen) { gcSeen = now; draw(); } }));
    return box;
  }

  // ---- credits and licences (design section 3)
  const CREDITS = [
    {name: 'TMDB', href: 'https://www.themoviedb.org/', logo: 'img/tmdb_logo.svg',
      text: {he: 'מוצר זה משתמש ב-API של TMDB אך אינו מאושר או מוסמך על ידי TMDB. (This product uses the TMDB API but is not endorsed or certified by TMDB.) מטא-דאטה בלבד, במפתח האישי שלך, לשימוש לא מסחרי.',
        en: 'This product uses the TMDB API but is not endorsed or certified by TMDB. Metadata only, with your own key, non-commercial use.',
        ru: 'Этот продукт использует API TMDB, но не одобрен и не сертифицирован TMDB. (This product uses the TMDB API but is not endorsed or certified by TMDB.) Только метаданные, с вашим ключом, некоммерческое использование.'}},
    {name: 'JustWatch', href: 'https://www.justwatch.com/', text: {he: 'נתוני "איפה לצפות" מ-JustWatch (דרך TMDB).', en: 'Watch-provider data by JustWatch (via TMDB).', ru: 'Данные «где смотреть» от JustWatch (через TMDB).'}},
    {name: 'Wikidata', href: 'https://www.wikidata.org/', text: {he: 'נתונים פתוחים, CC0.', en: 'Open data, CC0.', ru: 'Открытые данные, CC0.'}},
    {name: 'Wikipedia', href: 'https://creativecommons.org/licenses/by-sa/4.0/', text: {he: 'תקצירים מוויקיפדיה, CC BY-SA 4.0 - קרדיט וקישור ליד כל קטע.', en: 'Synopses from Wikipedia, CC BY-SA 4.0 - credited and linked next to each excerpt.', ru: 'Описания из Википедии, CC BY-SA 4.0 - с указанием и ссылкой у каждого фрагмента.'}},
    {name: 'TVmaze', href: 'https://www.tvmaze.com/', text: {he: 'סדרות, פרקים ושחקנים, CC BY-SA 4.0.', en: 'Shows, episodes and cast, CC BY-SA 4.0.', ru: 'Сериалы, эпизоды и актёры, CC BY-SA 4.0.'}},
    {name: 'anime-offline-database', href: 'https://github.com/manami-project/anime-offline-database', text: {he: 'ODbL 1.0. וגם AniList ו-Kitsu.', en: 'ODbL 1.0. Also AniList and Kitsu.', ru: 'ODbL 1.0. А также AniList и Kitsu.'}},
    {name: 'Internet Archive', href: 'https://archive.org/', text: {he: 'רישיון לכל פריט בעמוד שלו.', en: 'Each item\'s licence on its page.', ru: 'Лицензия каждого элемента - на его странице.'}},
    {name: 'iptv-org · radio-browser', href: 'https://github.com/iptv-org/iptv', text: {he: 'רשימות ערוצים ותחנות ציבוריות.', en: 'Public channel and station lists.', ru: 'Публичные списки каналов и станций.'}},
    {name: 'Cinemeta · metahub', href: 'https://www.stremio.com/', text: {he: 'ה-API הציבורי של Stremio.', en: 'Stremio\'s public API.', ru: 'Публичный API Stremio.'}},
    {name: 'TeleNova open index', href: 'https://bennymat93.github.io/TeleNova/catalog/v1/LICENSES.md', text: {he: 'האינדקס הפתוח: ODbL / CC BY-SA לחלקים הנגזרים, CC0 לחלקי Wikidata. אין בו תוכן של TMDB.', en: 'The open index: ODbL / CC BY-SA for derived parts, CC0 for Wikidata parts. It holds no TMDB content.', ru: 'Открытый индекс: ODbL / CC BY-SA для производных частей, CC0 для частей Wikidata. Контента TMDB в нём нет.'}},
  ];
  function credits(into) {
    const l = ['he', 'en', 'ru'].includes(TN.lang()) ? TN.lang() : 'en';
    const ul = document.createElement('ul');
    ul.className = 'st-credits';
    CREDITS.forEach((c) => {
      const li = document.createElement('li');
      li.innerHTML = (c.logo ? `<img src="${esc(c.logo)}" alt="TMDB" class="st-logo" width="92" height="12" loading="lazy"> ` : '') +
        `<a href="${esc(c.href)}" target="_blank" rel="noopener"><b>${esc(c.name)}</b></a> <span dir="auto">${esc(c.text[l])}</span>`;
      const im = li.querySelector('img');
      if (im) im.onerror = () => im.remove();   // the official logo file ships with the release (web/img/tmdb_logo.svg)
      ul.append(li);
    });
    (into || TN.view()).append(ul);
    return ul;
  }

  TN.registerPage('stats', () => { TN.page('stats', t('st_title')); settingsPanel(TN.view()); });
  TN.registerProvider('stats', {kinds: [], label: t('st_title'), register, rows: () => ROWS.slice(), visibleRows: () => ROWS.filter((r) => rowVisible(r, gc())), settingsPanel, openList, credits, CREDITS, switches});
})(typeof self !== 'undefined' ? self : globalThis);
