'use strict';
// V9.4 (9.4.0): "System stats" - exact numbers of what the app holds, each tappable to a window listing the items by category.
// Two kinds of numbers, and the screen says which: SNAPSHOT counts of the open catalogue (exact as of its build time /
// the TMDB export date, from manifest.json) and LIVE counts on this device (computed when the screen opens, again on
// provider / settings / providers events). A number that cannot be known now shows "—" with the reason, never a guess.
// Settings tab 'stats' (provider('stats').settingsPanel(group)) and page #/stats. Credits and licences live here too.
// Provider 'stats': register(id, def), rows(), settingsPanel(group), openList(id), credits(into). Pure parts require()-able.
(function (G) {
  // ---- pure helpers
  // [{cat, items}] -> {cats: [[cat, n]], total}
  function tally(groups) {
    let total = 0;
    const cats = (groups || []).map((g) => { const n = (g.items || []).length; total += n; return [g.cat, n]; });
    return {cats, total};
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
  const pure = {tally, groupBy, aiModels, parseAddons, addonKind};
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
      st_browse: 'עיון', st_credits: 'קרדיטים ורישיונות', st_exact: 'כל המספרים מדויקים: קטלוג - נכון לזמן הבנייה; השאר - מחושב עכשיו במכשיר.', st_refresh: 'רענון'},
    en: {st_title: 'System stats', st_cat: 'Catalogue (snapshot)', st_live: 'On this device (live)', st_asof: 'as of %s', st_at: 'computed %s', st_partial: 'partial %s%',
      st_tmdb_movie: 'TMDB movies', st_tmdb_tv: 'TMDB series', st_tmdb_person: 'TMDB people', st_tmdb_collection: 'TMDB collections', st_tmdb_network: 'TMDB networks',
      st_tmdb_company: 'TMDB companies', st_tmdb_keyword: 'TMDB keywords', st_open_total: 'All titles in the open index', st_open_m: 'Open-index movies', st_open_s: 'Open-index series',
      st_open_a: 'Anime', st_open_p: 'Free classics', st_withHe: 'With a Hebrew name', st_withRu: 'With a Russian name', st_withImg: 'With a poster', st_eps: 'Episodes (TVmaze)',
      st_genres: 'Genres', st_countries: 'Countries', st_langs: 'Languages', st_channels: 'Live channels', st_radio_world: 'Radio stations in the world database', st_radio_own: 'My radio stations',
      st_mysrc: 'My sources', st_addons: 'Stremio add-ons', st_modules: 'Extensions (modules)', st_providers: 'Registered providers', st_tools: 'Tools', st_kodi: 'Kodi add-ons in the repository',
      st_ai: 'AI models', st_themes: 'Themes', st_help: 'Help topics', st_ui: 'UI languages', st_history: 'Watch history', st_favs: 'Favourites', st_searches: 'Searches',
      st_na_off: 'offline', st_na_key: 'needs a key', st_na_load: 'not loaded', st_na_build: 'index still building', st_filter: 'Filter...', st_close: 'Close', st_loaded: 'loaded', st_notloaded: 'not loaded',
      st_on: 'on', st_off: 'off', st_explain: 'The exact number from TMDB\'s public export file of %s (adult titles excluded). TMDB does not allow the list itself to be redistributed - browse it with your own key.',
      st_browse: 'Browse', st_credits: 'Credits and licences', st_exact: 'Every number is exact: the catalogue as of its build time; the rest computed now on this device.', st_refresh: 'Refresh'},
    ru: {st_title: 'Статистика', st_cat: 'Каталог (снимок)', st_live: 'На этом устройстве (сейчас)', st_asof: 'на %s', st_at: 'посчитано %s', st_partial: 'частично %s%',
      st_tmdb_movie: 'Фильмы в TMDB', st_tmdb_tv: 'Сериалы в TMDB', st_tmdb_person: 'Люди в TMDB', st_tmdb_collection: 'Коллекции в TMDB', st_tmdb_network: 'Телесети в TMDB',
      st_tmdb_company: 'Компании в TMDB', st_tmdb_keyword: 'Ключевые слова в TMDB', st_open_total: 'Все названия открытого индекса', st_open_m: 'Фильмы открытого индекса', st_open_s: 'Сериалы открытого индекса',
      st_open_a: 'Аниме', st_open_p: 'Свободная классика', st_withHe: 'С названием на иврите', st_withRu: 'С названием на русском', st_withImg: 'С постером', st_eps: 'Эпизоды (TVmaze)',
      st_genres: 'Жанры', st_countries: 'Страны', st_langs: 'Языки', st_channels: 'Телеканалы', st_radio_world: 'Радиостанции в мировой базе', st_radio_own: 'Мои радиостанции',
      st_mysrc: 'Мои источники', st_addons: 'Дополнения Stremio', st_modules: 'Расширения (модули)', st_providers: 'Зарегистрированные провайдеры', st_tools: 'Инструменты', st_kodi: 'Дополнения Kodi в репозитории',
      st_ai: 'Модели ИИ', st_themes: 'Темы', st_help: 'Разделы справки', st_ui: 'Языки интерфейса', st_history: 'История просмотра', st_favs: 'Избранное', st_searches: 'Поиски',
      st_na_off: 'нет связи', st_na_key: 'нужен ключ', st_na_load: 'не загружено', st_na_build: 'индекс ещё строится', st_filter: 'Фильтр...', st_close: 'Закрыть', st_loaded: 'загружен', st_notloaded: 'не загружен',
      st_on: 'вкл', st_off: 'выкл', st_explain: 'Точное число из публичного файла экспорта TMDB от %s (без контента для взрослых). TMDB не разрешает распространять сам список - смотрите его со своим ключом.',
      st_browse: 'Обзор', st_credits: 'Авторы и лицензии', st_exact: 'Все числа точные: каталог - на момент сборки; остальное посчитано сейчас на устройстве.', st_refresh: 'Обновить'},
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
  // group A: catalogue snapshot
  ['movie', 'tv', 'person', 'collection', 'network', 'company', 'keyword'].forEach((k) => register('tmdb.' + k, {group: 'cat', label: 'st_tmdb_' + k,
    async count() { const m = await man(); const v = m.tmdb && m.tmdb[k]; return v == null ? NA(t('st_na_build')) : {n: v, asOf: m.tmdb.date}; },
    async list() {
      const m = await man();
      const out = [{cat: 'TMDB', items: [{name: t('st_explain', (m.tmdb && m.tmdb.date) || '—'), sub: ''}]}];
      if (k === 'movie' || k === 'tv') {
        const P = await MI();
        const byG = (m.counts && m.counts.byGenre) || {};
        out.push({cat: t('st_genres'), items: Object.keys(byG).map((g) => ({name: P.genreLabel(g), sub: fmt(byG[g]) + ' · ' + t('st_open_total'), href: P.link({type: k === 'tv' ? 's' : 'm', g, src: TN.hasTmdbKey() ? 'tmdb' : ''})}))});
      }
      return out;
    }}));
  const facetList = async (type) => {
    const m = await man(), P = await MI(), c = m.counts || {};
    const mk = (obj, key, lab) => Object.keys(obj || {}).sort((a, b) => obj[b] - obj[a]).map((v) => { const f = {type}; f[key] = v; return {name: lab(v), sub: fmt(obj[v]), href: P.link(f)}; });
    return [{cat: t('st_genres'), items: mk(c.byGenre, 'g', P.genreLabel)}, {cat: t('st_countries'), items: mk(c.byCountry, 'c', P.countryLabel)},
      {cat: t('st_langs'), items: mk(c.byLang, 'l', P.langLabel)}, {cat: TN.t('mi_decade'), items: mk(c.byDecade, 'd', (d) => d + 's')}];
  };
  register('open.total', {group: 'cat', label: 'st_open_total', async count() { const m = await man(); return {n: m.total, asOf: m.build}; }, list: () => facetList('')});
  [['m', 'st_open_m'], ['s', 'st_open_s'], ['a', 'st_open_a'], ['p', 'st_open_p']].forEach(([k, lab]) => register('open.' + k, {group: 'cat', label: lab,
    async count() { const m = await man(); const v = m.counts && m.counts.open && m.counts.open[k]; return v == null ? NA(t('st_na_build')) : {n: v, asOf: m.build}; },
    async list() { const P = await MI(); const n = await P.count({type: k}); const L = await facetList(k); L.unshift({cat: TN.t('mi_all'), items: [{name: TN.t('mi_total', fmt(n)), sub: TN.t('st_browse'), href: P.link({type: k})}]}); return L; }}));
  [['withHe', 'st_withHe', {he: '1'}], ['withRu', 'st_withRu', null], ['withImg', 'st_withImg', null]].forEach(([k, lab, f]) => register('open.' + k, {group: 'cat', label: lab,
    async count() { const m = await man(); const v = m.counts && m.counts.open && m.counts.open[k]; return v == null ? NA(t('st_na_build')) : {n: v, asOf: m.build}; },
    async list() { const P = await MI(); return [{cat: TN.t('mi_title'), items: [{name: t(lab), sub: t('st_browse'), href: P.link(f || {})}]}]; }}));
  register('open.episodes', {group: 'cat', label: 'st_eps',
    async count() { const m = await man(); const o = (m.counts && m.counts.open) || {}; return o.episodes == null ? NA(t('st_na_build')) : {n: o.episodes, asOf: m.build, partial: o.episodesCoverage < 1 ? Math.floor(o.episodesCoverage * 100) : 0}; },
    async list() { const m = await man(); const o = (m.counts && m.counts.open) || {}; return [{cat: 'TVmaze', items: [{name: fmt(o.episodesShows || 0) + ' / ' + fmt(m.sources && m.sources.tvmaze ? m.sources.tvmaze.items : 0), sub: t('st_partial', Math.floor((o.episodesCoverage || 0) * 100))}]}]; }});
  [['genre', 'st_genres', 'byGenre', 'g'], ['country', 'st_countries', 'byCountry', 'c'], ['lang', 'st_langs', 'byLang', 'l']].forEach(([k, lab, by, fk]) => register('dict.' + k, {group: 'cat', label: lab,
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
    async list() { const d = await TN.fetchT(RB + '/countries', {}, 20000, (r) => r.json()); return [{cat: t('st_countries'), items: d.filter((c) => c.stationcount > 0).sort((a, b) => b.stationcount - a.stationcount).map((c) => ({name: c.name, sub: fmt(c.stationcount), href: '#/radio/' + encodeURIComponent(c.iso_3166_1 || '')}))}]; }});
  const ownRadio = () => (TN.get('radio_own', []) || []).filter((s) => s && s.name);
  register('live.radio_own', {label: 'st_radio_own', async count() { return {n: ownRadio().length}; }, async list() { return groupBy(ownRadio().map((s) => ({name: s.name, sub: s.url, cat: s.country || s.tags || 'BN'})), 'cat'); }});
  async function mysrc() { await TN.load('mysources').catch(() => null); const P = await TN.provider('mysrc'); if (!P || !P.list) throw new Error('not loaded'); return P.list() || []; }
  register('live.mysources', {label: 'st_mysrc', async count() { return {n: (await mysrc()).length}; },
    async list() { return groupBy((await mysrc()).map((s) => ({name: s.name || s.label || s.url, sub: (s.on === false ? t('st_off') : t('st_on')), cat: s.type || s.kind})), 'cat'); }});
  async function addons() { const P = await TN.provider('sources'); if (!P || !P.addons) throw new Error('not loaded'); return P.addons() || []; }
  register('live.addons', {label: 'st_addons', async count() { return {n: (await addons()).length}; },
    async list() {
      const rows = [];
      (await addons()).forEach((a) => { const m = a.manifest || a; const res = [].concat(m.resources || []).map((r) => (typeof r === 'string' ? r : r && r.name)).filter(Boolean); (res.length ? res : ['—']).forEach((r) => rows.push({name: m.name || a.name || a.url || '—', sub: m.version || '', cat: r})); });
      return groupBy(rows, 'cat');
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

  // ---- the list window: chips by category with exact counts, a filter box, rows drawn 200 at a time
  async function openList(id) {
    const row = ROWS.find((r) => r.id === id);
    if (!row || !row.list) return;
    const box = document.createElement('div');
    box.className = 'st-win';
    box.innerHTML = `<h2 dir="auto"></h2><p class="hint st-sum" role="status">…</p><div class="chips st-chips" role="toolbar"></div><input type="search" class="input st-filter" dir="auto"><ul class="st-list"></ul><div class="st-end"></div>`;
    box.querySelector('h2').textContent = t(row.label);
    const fi = box.querySelector('.st-filter');
    fi.placeholder = t('st_filter');
    fi.setAttribute('aria-label', t('st_filter'));
    TN.modal(box);
    let groups = [];
    try { groups = await row.list(); } catch (e) { box.querySelector('.st-sum').textContent = (why(e, row.group === 'cat').why || TN.t('core_load_fail')); return; }
    if (!box.isConnected) return;
    const tl = tally(groups);
    box.querySelector('.st-sum').textContent = t(row.label) + ': ' + fmt(tl.total) + ' · ' + fmt(groups.length) + ' ' + (TN.lang() === 'he' ? 'קטגוריות' : TN.lang() === 'ru' ? 'категорий' : 'categories');
    let cat = '', q = '';
    const chipBox = box.querySelector('.st-chips'), ul = box.querySelector('.st-list'), end = box.querySelector('.st-end');
    const chip = (k, label, n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (k === cat ? ' on' : '');
      b.setAttribute('aria-pressed', k === cat ? 'true' : 'false');
      b.textContent = label + ' · ' + fmt(n);
      b.onclick = () => { cat = k; draw(); };
      return b;
    };
    let pending = [], io = null;
    function more() {
      const frag = document.createDocumentFragment();
      pending.splice(0, 200).forEach((it) => {
        const li = document.createElement('li');
        const a = document.createElement(it.href ? 'a' : 'span');
        if (it.href) { a.href = it.href; a.onclick = () => { if (/^#\//.test(it.href)) TN.closeModal(); }; }
        a.className = 'st-item';
        a.setAttribute('dir', 'auto');
        a.innerHTML = `<b>${esc(it.name)}</b>` + (it.sub ? ` <small>${esc(it.sub)}</small>` : '') + (!cat && groups.length > 1 ? ` <i>${esc(it._cat)}</i>` : '');
        li.append(a);
        frag.append(li);
      });
      ul.append(frag);
      end.textContent = pending.length ? '…' : '';
    }
    function draw() {
      chipBox.replaceChildren(chip('', TN.t('mi_all'), tl.total), ...groups.map((g) => chip(g.cat, g.cat, g.items.length)));
      const ql = q.toLowerCase();
      pending = [];
      groups.forEach((g) => { if (cat && g.cat !== cat) return; g.items.forEach((it) => { if (!ql || (String(it.name) + ' ' + String(it.sub || '')).toLowerCase().includes(ql)) pending.push(Object.assign({_cat: g.cat}, it)); }); });
      ul.replaceChildren();
      more();
      if (!io && 'IntersectionObserver' in G) { io = new IntersectionObserver((es) => { if (!box.isConnected) return io.disconnect(); if (es.some((e) => e.isIntersecting) && pending.length) more(); }, {root: null, rootMargin: '400px'}); io.observe(end); }
    }
    let ft = 0;
    fi.oninput = () => { clearTimeout(ft); ft = setTimeout(() => { q = fi.value.trim(); draw(); }, 150); };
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
    for (const row of ROWS.filter((r) => r.group === group)) {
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
  function settingsPanel(group) {
    const box = document.createElement('div');
    box.className = 'st-panel';
    group.append(box);
    const draw = () => {
      box.replaceChildren();
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = t('st_exact');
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
    {name: 'TeleNova open index', href: 'https://bennymat93.github.io/TeleNova-catalog/v1/LICENSES.md', text: {he: 'האינדקס הפתוח: ODbL / CC BY-SA לחלקים הנגזרים, CC0 לחלקי Wikidata. אין בו תוכן של TMDB.', en: 'The open index: ODbL / CC BY-SA for derived parts, CC0 for Wikidata parts. It holds no TMDB content.', ru: 'Открытый индекс: ODbL / CC BY-SA для производных частей, CC0 для частей Wikidata. Контента TMDB в нём нет.'}},
  ];
  function credits(into) {
    const l = ['he', 'en', 'ru'].includes(TN.lang()) ? TN.lang() : 'en';
    const ul = document.createElement('ul');
    ul.className = 'st-credits';
    CREDITS.forEach((c) => {
      const li = document.createElement('li');
      li.innerHTML = (c.logo ? `<img src="${esc(c.logo)}" alt="TMDB" class="st-logo" width="96" height="14" loading="lazy"> ` : '') +
        `<a href="${esc(c.href)}" target="_blank" rel="noopener"><b>${esc(c.name)}</b></a> <span dir="auto">${esc(c.text[l])}</span>`;
      const im = li.querySelector('img');
      if (im) im.onerror = () => im.remove();   // the official logo file ships with the release (web/img/tmdb_logo.svg)
      ul.append(li);
    });
    (into || TN.view()).append(ul);
    return ul;
  }

  TN.registerPage('stats', () => { TN.page('stats', t('st_title')); settingsPanel(TN.view()); });
  TN.registerProvider('stats', {kinds: [], label: t('st_title'), register, rows: () => ROWS.slice(), settingsPanel, openList, credits, CREDITS});
})(typeof self !== 'undefined' ? self : globalThis);
