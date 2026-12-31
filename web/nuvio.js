'use strict';
// Nuvio plugins (window.TNNuvio, source provider 'nuvio', its list on #/addons). A plugin list is a manifest.json with
// "scrapers": each is a JavaScript file that answers getStreams(tmdbId, 'movie' | 'tv', season, episode) with links. The app
// brings no list and suggests none: only what the viewer adds by its address.
//
// A plugin is somebody else's program, so it never runs in the page: web/nuviobox.html is a sandboxed frame with an origin of
// its own and no network, and each run is a throw-away worker inside it (web/nuviorun.js). It sees the title's id, season,
// episode and its own settings - no account, key, storage or page. Its requests come here (webFetch) and are made without
// cookies, only to public addresses, within limits. The TMDb key is a placeholder there: the real one is put in here, and only
// in requests to TMDb itself, and taken out of the address that goes back.
(function (G) {
  const str = (v) => String(v == null ? '' : v), DAY = 86400000;
  const LIM = {repos: 40, scrapers: 128, manifest: 1048576, code: 5242880, runMs: 60000, reqMs: 30000, reqs: 250, open: 10, body: 1048576, answer: 5242880, rows: 150};
  const TMDB_MARK = 'tmdb0000placeholder0000000000000';           // 32 characters, as a TMDb key is
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

  // ---- pure
  // what the viewer types -> the manifest's address: a full address, a GitHub page, or owner/repo
  function manifestUrl(input) {
    let s = str(input).trim();
    if (/^[\w.-]+\/[\w.-]+$/.test(s) && !/^[\w-]+(\.[\w-]+)+\//.test(s)) s = 'https://github.com/' + s;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
    s = s.replace(/^(?!https?:)[a-z][a-z0-9+.-]*:\/\//i, 'https://');
    let u;
    try { u = new URL(s); } catch (e) { return ''; }
    if (u.protocol !== 'https:' || u.username || u.password || isPrivate(u.hostname)) return '';
    u.hash = '';
    const gh = /^(?:www\.)?github\.com$/i.test(u.hostname) && /^\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob|raw)\/([^/]+)(\/.*)?)?\/?$/.exec(u.pathname);
    if (gh) { u = new URL('https://raw.githubusercontent.com/' + gh[1] + '/' + gh[2] + '/' + (gh[3] || 'HEAD') + (gh[4] || '')); }
    if (!/\.json$/i.test(u.pathname)) u.pathname = u.pathname.replace(/\/+$/, '') + '/manifest.json';
    return u.href;
  }
  // an address on this device or the home network (a plugin may never reach one): names without a dot, local endings, every
  // IPv6 literal and every address made of numbers that is not plainly public
  function isPrivate(host) {
    const h = str(host).toLowerCase().replace(/\.$/, '');
    if (!h || h.indexOf('[') === 0 || h.indexOf(':') >= 0 || h.indexOf('.') < 0) return true;
    if (/(^|\.)(localhost|local|localdomain|lan|home|internal|intranet|corp|private|test|invalid|example|onion|arpa|ts\.net)$/.test(h)) return true;
    if (!/^[\dx.]+$/.test(h) && !/\.(0x[\da-f]*|\d+)$/.test(h)) return false;
    const p = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
    if (!p) return true;
    const a = +p[1], b = +p[2];
    if ([1, 2, 3, 4].some((i) => +p[i] > 255)) return true;
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
  }
  const list = (v) => (Array.isArray(v) ? v.map((x) => str(x).trim().toLowerCase()).filter(Boolean).slice(0, 40) : []);
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
  // a manifest -> {name, desc, author, version, list: [plugin]} | {err}. One bad entry never costs the others
  function readManifest(j, url) {
    if (!j || typeof j !== 'object') return {err: 'bad'};
    if (Array.isArray(j.resources)) return {err: 'stremio'};
    const src = Array.isArray(j) ? null : Array.isArray(j.scrapers) ? j.scrapers : Array.isArray(j.providers) ? j.providers : null;
    if (!src) return {err: Array.isArray(j) || j.pluginLists || j.plugins ? 'cloudstream' : 'bad'};
    const seen = new Set(), out = [];
    src.slice(0, LIM.scrapers).forEach((x) => {
      if (!x || typeof x !== 'object') return;
      const id = str(x.id || x.name).trim().slice(0, 80), file = str(x.filename || x.file || x.url);
      if (!id || !file || seen.has(id.toLowerCase())) return;
      let code = '', logo = '';
      try { const u = new URL(file, url); if (u.protocol === 'https:' && !isPrivate(u.hostname)) code = u.href; } catch (e) { /* no address */ }
      try { if (x.logo) { const u = new URL(str(x.logo), url); if (u.protocol === 'https:') logo = u.href.slice(0, 1000); } } catch (e) { /* no picture */ }
      if (!code) return;
      seen.add(id.toLowerCase());
      const types = list(x.supportedTypes || x.supported_types || x.types);
      out.push({id, name: str(x.name || id).trim().slice(0, 60), desc: str(x.description).trim().slice(0, 240), version: str(x.version || '1').slice(0, 20), code, logo,
        types: types.length ? types : ['movie', 'tv'], langs: list(x.contentLanguage || x.content_language), formats: list(x.formats || x.supportedFormats), no: list(x.disabledPlatforms || x.disabled_platforms),
        only: list(x.supportedPlatforms || x.supported_platforms), on: x.enabled !== false, limited: x.limited === true});
    });
    if (!out.length) return {err: 'empty'};
    const o = (v, n) => str(v).trim().slice(0, n);
    return {name: o(j.name, 60), desc: o(j.description, 240), author: o(j.author, 60), version: o(j.version, 20), list: out};
  }
  const serves = (p, type) => (type === 'tv' ? ['tv', 'series', 'anime', 'show', 'shows'] : ['movie', 'movies', 'film']).some((x) => p.types.indexOf(x) >= 0);
  const runsOn = (p, plat) => { const all = plat === 'ios' ? ['ios', 'iphone'] : plat === 'android' ? ['android'] : plat === 'mac' ? ['macos', 'mac', 'desktop'] : ['web', 'browser', 'desktop']; return !p.no.some((x) => all.indexOf(x) >= 0) && (!p.only.length || plat === 'web' || p.only.some((x) => all.indexOf(x) >= 0)); };
  // the plugin's settings form, whatever shape it gives -> [{key, label, desc, type: text|password|number|bool|select, def, options}]
  function readForm(v) {
    const src = Array.isArray(v) ? v : v && Array.isArray(v.settings) ? v.settings : v && Array.isArray(v.fields) ? v.fields
      : v && typeof v === 'object' ? Object.keys(v).filter((k) => v[k] && typeof v[k] === 'object').map((k) => Object.assign({key: k}, v[k])) : [];
    const seen = new Set();
    return src.slice(0, 40).map((x) => {
      const key = str(x && (x.key || x.id || x.name)).slice(0, 80);
      if (!key || seen.has(key) || key === '__proto__') return null;
      seen.add(key);
      const k = str(x.type).toLowerCase(), raw = x.options || x.values || x.choices || x.entries;
      const options = Array.isArray(raw) ? raw.slice(0, 200).map((o) => (o && typeof o === 'object' ? {v: str(o.value != null ? o.value : o.id != null ? o.id : o.key), l: str(o.label || o.title || o.name || o.value)} : {v: str(o), l: str(o)})) : raw && typeof raw === 'object' ? Object.keys(raw).map((o) => ({v: o, l: str(raw[o])})) : [];
      const def = x.default !== undefined ? x.default : x.defaultValue !== undefined ? x.defaultValue : x.value;
      const type = /bool|switch|toggle|check/.test(k) || (!k && typeof def === 'boolean') ? 'bool' : options.length ? 'select' : /pass|secret/.test(k) || x.secure === true ? 'password' : /num|int|float/.test(k) ? 'number' : 'text';
      return {key, label: str(x.label || x.title || (x.key || x.id ? x.name : '') || key).slice(0, 120), desc: str(x.description || x.hint || x.subtitle || x.summary).slice(0, 240), hold: str(x.placeholder).slice(0, 80), type, def: def === undefined ? (type === 'bool' ? false : '') : def, options};
    }).filter(Boolean);
  }
  // one result of a plugin -> a Stremio stream object (sources.js parseStream makes the row of it); null = nothing to play
  function toStream(r, name) {
    if (!r || typeof r !== 'object') return null;
    const inner = r.url && typeof r.url === 'object' ? r.url : null, url = str(inner ? inner.url : r.url || r.link || r.externalUrl).trim();
    const ih = /^[a-f0-9]{40}$/i.test(str(r.infoHash || r.infohash)) ? str(r.infoHash || r.infohash).toLowerCase() : '';
    if (!ih && !/^(https?:\/\/|magnet:\?)/i.test(url)) return null;
    if (/^http/i.test(url)) { try { if (isPrivate(new URL(url).hostname)) return null; } catch (e) { return null; } }
    const h = {}, bh = r.behaviorHints || {}, from = r.headers || (inner && inner.headers) || (bh.proxyHeaders && bh.proxyHeaders.request);
    if (from && typeof from === 'object') Object.keys(from).slice(0, 24).forEach((k) => { const v = str(from[k]); if (/^[\w-]{1,60}$/.test(k) && v && v.length < 4096 && !/[\r\n\0]/.test(v) && !/^(host|content-length|connection|range|accept-encoding)$/i.test(k)) h[k] = v; });
    const q = str(r.quality).trim().slice(0, 30), size = typeof r.size === 'number' ? '' : str(r.size).trim().slice(0, 30);
    const title = str(r.title || r.description || r.name || name).slice(0, 600), nm = str(r.name || name).slice(0, 200);
    const extra = [q && title.indexOf(q) < 0 ? q : '', size && title.indexOf(size) < 0 ? size : '', str(r.language || r.lang).slice(0, 40)].filter(Boolean).join(' · ');
    const subs = (Array.isArray(r.subtitles) ? r.subtitles : []).slice(0, 16).map((x) => x && {id: str(x.id || x.label || x.lang), url: str(x.url || x.file), lang: str(x.lang || x.language || x.label)}).filter(Boolean);
    const s = {name: nm, title: title + (extra ? '\n' + extra : ''), subtitles: subs, behaviorHints: {filename: str(bh.filename || r.filename || '').slice(0, 300) || undefined}};
    if (typeof r.size === 'number' && r.size > 0) s.behaviorHints.videoSize = r.size;
    if (Object.keys(h).length) s.behaviorHints.proxyHeaders = {request: h};
    if (ih) { s.infoHash = ih; if (Number.isInteger(r.fileIdx)) s.fileIdx = r.fileIdx; if (Array.isArray(r.sources)) s.sources = r.sources.slice(0, 40).map(str); } else s.url = url;
    return s;
  }
  // a plugin's request headers: only what a request may carry
  const NOT_SENT = /^(host|content-length|connection|keep-alive|transfer-encoding|te|trailer|upgrade|expect|accept-encoding|proxy-.*|sec-.*|x-tn-.*)$/i;
  function cleanHeaders(h) {
    const o = {};
    Object.keys(h || {}).slice(0, 40).forEach((k) => { const v = str(h[k]); if (/^[!#$%&'*+.^_`|~\w-]{1,80}$/.test(k) && !NOT_SENT.test(k) && v.length < 8192 && !/[\r\n\0]/.test(v)) o[k] = v; });
    return o;
  }
  // the placeholder -> the viewer's TMDb key, in a request to TMDb alone; `hide` takes it out of whatever goes back
  function withKey(url, headers, key) {
    let u;
    try { u = new URL(url); } catch (e) { return {url, headers}; }
    const mark = u.href.indexOf(TMDB_MARK) >= 0 || Object.keys(headers).some((k) => str(headers[k]).indexOf(TMDB_MARK) >= 0);
    if (!mark || !key || u.protocol !== 'https:' || u.hostname !== 'api.themoviedb.org') return {url, headers};
    const h = {};
    Object.keys(headers).forEach((k) => { h[k] = str(headers[k]).split(TMDB_MARK).join(key); });
    if (key.length > 60) { u.searchParams.delete('api_key'); h.Authorization = 'Bearer ' + key; } else u.searchParams.set('api_key', key);
    return {url: u.href, headers: h, used: true};
  }
  const pure = {manifestUrl, isPrivate, readManifest, readForm, toStream, serves, runsOn, cleanHeaders, withKey, hash, LIM, TMDB_MARK};
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }
  const TN = G.TN;
  if (!TN) return;

  const X = {   // key: [he, en, ru]
    nv_name: ['Nuvio', 'Nuvio', 'Nuvio'], nv_title: ['פלאגינים של Nuvio', 'Nuvio plugins', 'Плагины Nuvio'],
    nv_sub: ['מוסיפים מאגר לפי כתובת, ובוחרים אילו פלאגינים ממנו פעילים.', 'Add a repository by its address and choose which of its plugins are on.', 'Добавьте репозиторий по адресу и выберите, какие его плагины включены.'],
    nv_web: ['באתר רוב הפלאגינים מוגבלים, כי הדפדפן חוסם פנייה לאתרים אחרים. באפליקציות המעודכנות אין את החסימה הזאת.', 'On the website most plugins are limited, because the browser blocks requests to other sites. The updated apps have no such block.', 'На сайте большинство плагинов ограничены: браузер блокирует запросы к другим сайтам. В обновлённых приложениях этого нет.'],
    nv_tmdb: ['הפלאגינים מזהים סרטים וסדרות לפי TMDb. בלי מפתח TMDb בהגדרות, חלק מהכותרים לא יימצאו.', 'Plugins identify films and series by TMDb. Without a TMDb key in Settings some titles will not be found.', 'Плагины определяют фильмы и сериалы по TMDb. Без ключа TMDb в настройках часть названий не найдётся.'],
    nv_none: ['עדיין אין כאן מאגרים.', 'No repositories here yet.', 'Репозиториев пока нет.'], nv_addr: ['כתובת המאגר (manifest.json או דף GitHub)', 'Repository address (manifest.json or a GitHub page)', 'Адрес репозитория (manifest.json или страница GitHub)'],
    nv_ask: ['להוסיף את %s?', 'Add %s?', 'Добавить %s?'],
    nv_ask_txt: ['%s פלאגינים. הם קוד של מישהו אחר, ולכן ירוצו בסביבה סגורה: בלי גישה לחשבונות, למפתחות ולהיסטוריה שלך. הם כן יידעו איזה סרט או פרק פתחת, ויפנו לאתרים שהם בוחרים. הוסיפו רק מאגר שאתם סומכים עליו.', '%s plugins. They are someone else\'s code, so they run in a closed box: no access to your accounts, keys or history. They do learn which film or episode you opened, and contact sites of their choice. Add only a repository you trust.', 'Плагинов: %s. Это чужой код, поэтому он работает в закрытой среде: без доступа к вашим аккаунтам, ключам и истории. Но он узнаёт, какой фильм или серию вы открыли, и обращается к сайтам по своему выбору. Добавляйте только репозиторий, которому доверяете.'],
    nv_e_bad: ['לא נמצא שם מאגר של Nuvio.', 'No Nuvio repository was found there.', 'Репозиторий Nuvio там не найден.'], nv_e_empty: ['במאגר הזה אין פלאגינים שאפשר להריץ.', 'This repository has no plugins that can run.', 'В этом репозитории нет плагинов, которые можно запустить.'],
    nv_e_cloudstream: ['זה מאגר של CloudStream. הוא לא רץ כאן, רק מאגרים של Nuvio.', 'This is a CloudStream repository. It does not run here, only Nuvio repositories do.', 'Это репозиторий CloudStream. Здесь работают только репозитории Nuvio.'],
    nv_e_net: ['המאגר לא ענה. בדקו את הכתובת ונסו שוב.', 'The repository did not answer. Check the address and try again.', 'Репозиторий не ответил. Проверьте адрес и попробуйте снова.'], nv_e_have: ['המאגר הזה כבר ברשימה.', 'This repository is already in the list.', 'Этот репозиторий уже в списке.'], nv_e_full: ['הרשימה מלאה (%s מאגרים).', 'The list is full (%s repositories).', 'Список заполнен (репозиториев: %s).'],
    nv_wait: ['קורא את המאגר...', 'Reading the repository...', 'Читаю репозиторий...'], nv_added: ['%s נוסף', '%s was added', '%s: добавлено'], nv_stremio: ['זו הרחבת Stremio, והיא נוספה לרשימה של Stremio.', 'This is a Stremio add-on; it was added to the Stremio list.', 'Это дополнение Stremio; оно добавлено в список Stremio.'],
    nv_on: ['%s פעילים מתוך %s', '%s of %s on', 'Включено %s из %s'], nv_upd: ['רענון', 'Refresh', 'Обновить'], nv_upd_ok: ['%s עודכן', '%s is up to date', '%s: обновлено'], nv_rm: ['הסרה', 'Remove', 'Удалить'], nv_show: ['הפלאגינים (%s)', 'Plugins (%s)', 'Плагины (%s)'], nv_all_on: ['להפעיל הכול', 'Turn all on', 'Включить все'], nv_all_off: ['לכבות הכול', 'Turn all off', 'Выключить все'],
    nv_set: ['הגדרות', 'Settings', 'Настройки'], nv_set_none: ['לפלאגין הזה אין הגדרות.', 'This plugin has no settings.', 'У этого плагина нет настроек.'], nv_save: ['שמירה', 'Save', 'Сохранить'], nv_saved: ['נשמר', 'Saved', 'Сохранено'], nv_plat: ['לא נתמך במכשיר הזה, לפי המאגר', 'Not supported on this device, says the repository', 'По данным репозитория, не поддерживается на этом устройстве'],
    nv_x_cors: ['הדפדפן חסם את הפנייה לאתר. באפליקציה זה עובד', 'The browser blocked the request; it works in the app', 'Браузер заблокировал запрос; в приложении работает'], nv_x_timeout: ['לא ענה בזמן', 'No answer in time', 'Нет ответа вовремя'], nv_x_code: ['קובץ הפלאגין לא נטען', 'The plugin file did not load', 'Файл плагина не загрузился'], nv_x_run: ['הפלאגין נעצר בשגיאה', 'The plugin stopped with an error', 'Плагин остановился с ошибкой'], nv_x_syntax: ['הפלאגין לא מתאים להרצה כאן', 'The plugin cannot run here', 'Плагин не может здесь работать'],
    nv_x_box: ['המכשיר הזה לא תומך בהרצת פלאגינים', 'This device cannot run plugins', 'Это устройство не поддерживает запуск плагинов'], nv_x_net: ['האתרים של הפלאגין לא ענו', 'The plugin\'s sites did not answer', 'Сайты плагина не ответили'], nv_x_id: ['לא נמצא מזהה TMDb לכותר הזה', 'No TMDb id was found for this title', 'Для этого названия не найден идентификатор TMDb'], nv_x_rest: ['לא ענה כמה פעמים ברצף, לכן דילגתי עליו לזמן קצר', 'Failed several times in a row, so it is skipped for a short while', 'Несколько раз подряд не ответил, поэтому ненадолго пропущен'],
    nv_fine: ['עבד בפעם האחרונה', 'Worked last time', 'В последний раз сработал'],
  };
  const pick = (i) => { const o = {}; Object.keys(X).forEach((k) => { o[k] = X[k][i]; }); return o; };
  TN.i18n.add({he: pick(0), en: pick(1), ru: pick(2)});
  const t = TN.t, A = () => G.TNAddons;
  const fail = (code, msg) => { const e = new Error(msg || code); e.code = code; return e; };
  const platform = () => { const n = G.TeleNovaNative; return n && n.platform ? str(n.platform) : 'web'; };

  // ------------------------------------------------------------ the list
  const REPOS = 'nuvio_repos', ON = 'nuvio_on', SET = 'nuvio_set', HEALTH = 'nuvio_health';
  const repos = () => [].concat(TN.get(REPOS, []) || []).filter((r) => r && r.url && Array.isArray(r.list));
  const keyOf = (r, p) => hash(r.url.toLowerCase()) + '_' + hash(p.id.toLowerCase());
  const isOn = (r, p) => { const v = (TN.get(ON, {}) || {})[keyOf(r, p)]; return v === undefined ? p.on : !!v; };
  function save(l) { TN.put(REPOS, l); sync(); }
  function changed() { sync(); try { if (TN.emit) TN.emit('sources'); } catch (e) { /* nobody listens */ } }
  function setOn(r, ps, on) { const m = TN.get(ON, {}) || {}; ps.forEach((p) => { m[keyOf(r, p)] = !!on; }); TN.put(ON, m); changed(); }
  const active = () => [].concat.apply([], repos().filter((r) => r.on !== false).map((r) => r.list.filter((p) => isOn(r, p) && runsOn(p, platform())).map((p) => ({r, p, k: keyOf(r, p)}))));
  // text of a file: the page itself, else the app's reader (a host without CORS)
  async function getText(url, max, signal) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 20000), off = () => ctl.abort();
    if (signal) signal.addEventListener('abort', off, {once: true});
    try {
      let r;
      try { r = await fetch(url, {credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache', signal: ctl.signal}); } catch (e) { if (ctl.signal.aborted || !(A() && A().native())) throw e; r = await A().nfetch(url, {signal: ctl.signal, max}); }
      if (!r.ok) throw fail('http_' + r.status);
      const x = await r.text();
      if (x.length > max) throw fail('too_large');
      return x;
    } finally { clearTimeout(tm); if (signal) signal.removeEventListener('abort', off); }
  }
  async function readRepo(url) {
    let j;
    try { j = JSON.parse(await getText(url, LIM.manifest)); } catch (e) { return {err: e instanceof SyntaxError ? 'bad' : 'net'}; }
    return readManifest(j, url);
  }
  async function add(input, o) {
    const url = manifestUrl(input);
    if (!url) return {ok: false, why: 'bad'};
    const l = repos();
    if (l.some((r) => r.url.toLowerCase() === url.toLowerCase())) return {ok: false, why: 'have'};
    if (l.length >= LIM.repos) return {ok: false, why: 'full'};
    const m = await readRepo(url);
    if (m.err === 'stremio') { const r = A() ? await A().add(url) : {ok: false}; if (r.ok) A().redraw(); return r.ok ? {ok: true, stremio: true} : {ok: false, why: 'bad'}; }
    if (m.err) return {ok: false, why: m.err};
    const name = m.name || new URL(url).pathname.split('/').filter(Boolean).slice(0, 2).join('/');
    if (!(o && o.quiet) && typeof TN.confirm === 'function' && !(await TN.confirm({title: t('nv_ask', name), text: t('nv_ask_txt', m.list.length), ok: t('ad_add')}))) return {ok: false, why: ''};
    save(repos().concat({url, name, desc: m.desc, author: m.author, version: m.version, at: Date.now(), on: true, list: m.list}));
    changed();
    return {ok: true, name};
  }
  function removeRepo(r) {
    const dead = r.list.map((p) => keyOf(r, p)), drop = (k) => { const m = TN.get(k, {}) || {}; dead.forEach((x) => { delete m[x]; }); TN.put(k, m); };
    save(repos().filter((x) => x.url !== r.url)); [ON, SET, HEALTH].forEach(drop);
    dead.forEach((k) => codeDrop(k)); changed();
  }
  // the manifest again: new and changed plugins; what the viewer switched stays (it is kept by the plugin's id)
  const refreshing = new Map();
  function refresh(r) {
    if (refreshing.has(r.url)) return refreshing.get(r.url);
    const p = (async () => {
      const m = await readRepo(r.url);
      save(repos().map((x) => (x.url !== r.url ? x : m.err ? Object.assign({}, x, {tried: Date.now()}) : Object.assign({}, x, {name: m.name || x.name, desc: m.desc, author: m.author, version: m.version, at: Date.now(), tried: 0, list: m.list}))));
      return !m.err;
    })();
    refreshing.set(r.url, p);
    const end = () => refreshing.delete(r.url); p.then(end, end);
    return p;
  }

  // ------------------------------------------------------------ the plugins' files: kept on this device, by version
  let dbp = null; const codeMem = new Map();
  const db = () => dbp || (dbp = new Promise((res) => { try { const q = indexedDB.open('bn_nuvio', 1); q.onupgradeneeded = () => q.result.createObjectStore('code'); q.onsuccess = () => res(q.result); q.onerror = () => res(null); q.onblocked = () => res(null); } catch (e) { res(null); } }));
  const idb = async (mode, fn) => { const d = await db(); if (!d) return null; return new Promise((res) => { try { const q = fn(d.transaction('code', mode).objectStore('code')); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } }); };
  const codeDrop = (k) => { codeMem.delete(k); idb('readwrite', (s) => s.delete(k)); };
  async function codeOf(x, signal) {
    const same = (c) => c && c.v === x.p.version && c.u === x.p.code;
    let c = codeMem.get(x.k);
    if (!same(c)) c = await idb('readonly', (s) => s.get(x.k));
    const load = async (sig) => { const code = await getText(x.p.code, LIM.code, sig), n = {v: x.p.version, u: x.p.code, at: Date.now(), code}; codeMem.set(x.k, n); idb('readwrite', (s) => s.put(n, x.k)); return n; };
    if (same(c)) { codeMem.set(x.k, c); if (Date.now() - c.at > DAY) { c.at = Date.now(); load().catch(() => null); } return c.code; }
    try { return (await load(signal)).code; } catch (e) { if (c && c.code && !(signal && signal.aborted)) return c.code; throw e && e.code === 'aborted' ? e : fail('code'); }
  }

  // ------------------------------------------------------------ the box
  let boxP = null;
  const jobs = new Map();
  function box() {
    if (boxP) return boxP;
    boxP = (async () => {
      const own = (f) => fetch(f, {credentials: 'omit'}).then((r) => { if (!r.ok) throw fail('box'); return r.text(); });
      const parts = await Promise.all([own('vendor/nuviolibs-1.js'), own('nuviorun.js')]);
      const f = document.createElement('iframe');
      f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1; f.title = ''; f.hidden = true; f.style.display = 'none';
      const up = new Promise((res, rej) => {
        const tm = setTimeout(() => rej(fail('box')), 10000);
        G.addEventListener('message', (e) => {
          if (e.source !== f.contentWindow) return;                     // only the box itself; what it says is still only {id, msg}
          const m = e.data || {};
          if (m.nv === 'up') f.contentWindow.postMessage({nv: 'src', parts: [parts[0], '\n', parts[1]]}, '*');
          else if (m.nv === 'ready') { clearTimeout(tm); res(f.contentWindow); }
          else if (m.nv === 'err' && jobs.has(m.id)) jobs.get(m.id)(m.msg === 'no_worker' ? 'box' : 'run');
        });
      });
      f.src = 'nuviobox.html';
      document.body.append(f);
      return up;
    })();
    boxP.catch(() => { boxP = null; });
    return boxP;
  }

  // ------------------------------------------------------------ a plugin's requests
  const tmdbKey = () => { try { const s = TN.settings, y = s.synced ? s.synced() || {} : {}; return str(s.get('tmdb', '') || y.tmdb_key || y.tmdb_token).trim(); } catch (e) { return ''; } };
  const helperHosts = () => ['telenova-helper.hmi-analyzer.workers.dev'].concat([TN.settings.helper ? TN.settings.helper() : '', location.origin].map((u) => { try { return new URL(u).hostname; } catch (e) { return ''; } })).filter(Boolean);
  let open = 0; const queue = [];
  const slot = () => (open < LIM.open ? (open++, Promise.resolve()) : new Promise((r) => queue.push(r)));
  const free = () => { const n = queue.shift(); if (n) n(); else open--; };
  async function webFetch(m, job) {
    if (++job.reqs > LIM.reqs) throw fail('limit');
    let u;
    try { u = new URL(str(m.url)); } catch (e) { throw fail('bad_url'); }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || str(m.url).length > 16384) throw fail('bad_url');
    // never the home network, this app or its helper (it answers to the app's own origin)
    if (isPrivate(u.hostname) || helperHosts().indexOf(u.hostname) >= 0) throw fail('blocked');
    const method = str(m.method || 'GET').toUpperCase();
    if (['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].indexOf(method) < 0) throw fail('bad_method');
    const body = m.body == null || method === 'GET' || method === 'HEAD' ? null : m.body instanceof ArrayBuffer ? new Uint8Array(m.body) : new TextEncoder().encode(str(m.body));
    if (body && body.length > LIM.body) throw fail('too_large');
    const k = withKey(u.href, cleanHeaders(m.headers), tmdbKey());
    await slot();
    const ctl = new AbortController(), ms = Math.min(LIM.runMs, Math.max(1000, Number(m.ms) || LIM.reqMs)), tm = setTimeout(() => ctl.abort(), ms), off = () => ctl.abort();
    if (job.signal.aborted) ctl.abort(); else job.signal.addEventListener('abort', off, {once: true});
    job.live.set(m.n, off);
    try {
      let r, heads = {};
      const nat = A() && A().native(), cors = u.hostname === 'api.themoviedb.org';
      if (nat && !cors) {
        const h = Object.assign({}, k.headers);
        if (!Object.keys(h).some((x) => x.toLowerCase() === 'user-agent')) h['User-Agent'] = UA;
        r = await A().nfetch(k.url, {method, headers: h, body, ms, max: LIM.answer, redirect: m.redirect, signal: ctl.signal});
        heads = r.tnHeaders;
      } else {
        const go = (h) => fetch(k.url, {method, headers: h, body: body || undefined, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'follow', signal: ctl.signal});
        try { r = await go(k.headers); } catch (e) {
          if (ctl.signal.aborted) throw e;
          // own headers make the browser ask first, and many hosts refuse only that: once more, plain
          const plain = {}; Object.keys(k.headers).forEach((x) => { if (/^(accept|accept-language)$/i.test(x)) plain[x] = k.headers[x]; });
          if (method !== 'GET' || Object.keys(plain).length === Object.keys(k.headers).length) { job.cors++; throw fail('cors'); }
          try { r = await go(plain); } catch (e2) { if (ctl.signal.aborted) throw e2; job.cors++; throw fail('cors'); }
        }
        r.headers.forEach((v, n) => { heads[n] = v; });
      }
      if (Number(r.headers.get('content-length')) > LIM.answer) throw fail('too_large');
      const buf = await r.arrayBuffer();
      if (buf.byteLength > LIM.answer) throw fail('too_large');
      job.got++;
      const at = k.used ? u.href : str(r.url || u.href);
      return {status: r.status, statusText: r.statusText || '', url: at, redirected: !k.used && at !== u.href, headers: heads, body: buf};
    } catch (e) { throw ctl.signal.aborted ? fail('timeout') : e; } finally { clearTimeout(tm); job.signal.removeEventListener('abort', off); job.live.delete(m.n); free(); }
  }

  // ------------------------------------------------------------ one run
  let seq = 0; const lastWhy = new Map();                                  // plugin -> why it brought nothing the last time (until the page closes)
  async function run(x, op, args, o) {
    o = o || {};
    const code = o.code || await codeOf(x, o.signal), win = await box().catch(() => { throw fail('box'); });
    if (o.signal && o.signal.aborted) throw fail('aborted');
    const id = ++seq, ch = new MessageChannel(), ctl = new AbortController(), job = {reqs: 0, got: 0, cors: 0, signal: ctl.signal, live: new Map()};
    return new Promise((res, rej) => {
      let over = false;
      const end = (f, v) => { if (over) return; over = true; clearTimeout(tm); jobs.delete(id); ctl.abort(); ch.port1.close(); win.postMessage({nv: 'end', id}, '*'); if (o.signal) o.signal.removeEventListener('abort', stop); f(v); };
      const bad = (c, msg) => end(rej, Object.assign(fail(c, msg), {cors: job.cors, got: job.got}));
      const stop = () => bad('aborted'), tm = setTimeout(() => bad('timeout'), o.ms || LIM.runMs);
      if (o.signal) o.signal.addEventListener('abort', stop, {once: true});
      jobs.set(id, (c) => bad(c));
      ch.port1.onmessage = (e) => {
        const m = e.data || {};
        if (over) return;
        if (m.t === 'fetch') webFetch(m, job).then((r) => { if (!over) ch.port1.postMessage({n: m.n, r}, [r.body]); }, (er) => { if (!over) ch.port1.postMessage({n: m.n, err: str((er && er.code) || 'net').slice(0, 30)}); });
        else if (m.t === 'abort') { const f = job.live.get(m.n); if (f) f(); }
        else if (m.t === 'done') end(res, {result: m.result, cors: job.cors, got: job.got});
        else if (m.t === 'fail') bad(m.code === 'syntax' || m.code === 'no_streams_fn' || m.code === 'start' ? 'syntax' : 'run', str(m.msg).slice(0, 300));
      };
      const form = (TN.get(SET, {}) || {})[x.k] || {};
      win.postMessage({nv: 'run', id, job: {op, args, code, id: x.p.id, settings: form, tmdb: tmdbKey() ? TMDB_MARK : ''}}, '*', [ch.port2]);
    });
  }

  // ------------------------------------------------------------ links for a title
  async function tmdbId(q) {
    if (/^\d+$/.test(str(q.id)) && Number(q.id) > 0) return str(q.id);
    if (q.imdb && TN.hasTmdbKey()) { const j = await TN.tmdb('/find/' + q.imdb, {external_source: 'imdb_id'}).catch(() => null), l = j && (q.type === 'tv' ? j.tv_results : j.movie_results); if (l && l[0]) return str(l[0].id); }
    const M = await Promise.resolve(TN.provider('metaindex')).catch(() => null);
    const g = M && M.aliases ? await M.aliases({title: q.title, original: q.original, year: parseInt(q.year, 10) || 0, type: q.type, imdb: q.imdb}).catch(() => null) : null;
    return g && g.ids && g.ids.tmdb ? str(g.ids.tmdb) : '';
  }
  function note(k, ok, ms, err) { const all = TN.get(HEALTH, {}) || {}; if (A()) all[k] = A().noteHealth(all[k], ok, ms, err, Date.now()); TN.put(HEALTH, all); }
  const small = () => { try { return document.documentElement.classList.contains('tv') || document.documentElement.classList.contains('lite') || (navigator.hardwareConcurrency || 4) <= 4; } catch (e) { return true; } };
  async function sources(q, o) {
    o = o || {};
    const type = q.type === 'tv' ? 'tv' : 'movie', all = active().filter((x) => serves(x.p, type)), health = TN.get(HEALTH, {}) || {}, skipped = [];
    if (!all.length) throw Object.assign(fail('SKIP_NO_TYPE'), {});
    const say = (x, code) => { lastWhy.set(x.k, code); return skipped.push({from: x.p.name, why: 'nv_' + code, text: x.p.name + ': ' + t(['nv_x', code].join('_'))}); };
    // the lists are read again behind the search, twice a day at most
    repos().forEach((r) => { if (r.on !== false && Date.now() - Math.max(r.at || 0, r.tried || 0) > DAY / 2) refresh(r).catch(() => null); });
    const id = await tmdbId(q);
    if (o.signal && o.signal.aborted) return [];
    if (!id) throw Object.assign(fail('SKIP_NV_ID'), {skipped: [{from: 'Nuvio', why: 'nv_id', text: t('nv_x_id')}]});
    const S = await TN.provider('sources'), seen = new Set(), rows = [];
    const args = [id, type, type === 'tv' ? Number(q.season) || 1 : null, type === 'tv' ? Number(q.episode) || 1 : null];
    // the ones that answered fastest go first, so links appear early and a slow one never holds the line
    const go = all.filter((x) => { if (A() && A().restLeft(health[x.k], Date.now())) { say(x, 'rest'); return false; } return true; })
      .sort((a, b) => ((health[a.k] || {}).n || 0) - ((health[b.k] || {}).n || 0) || ((health[a.k] || {}).ms || 5000) - ((health[b.k] || {}).ms || 5000));
    let last = '';
    const one = async (x) => {
      const t0 = Date.now();
      try {
        const r = await run(x, 'streams', args, {signal: o.signal}), l = Array.isArray(r.result) ? r.result : r.result && Array.isArray(r.result.streams) ? r.result.streams : [];
        let n = 0;
        l.slice(0, LIM.rows).forEach((s0) => {
          const s = toStream(s0, x.p.name); if (!s) return;
          const row = S.parseStream(s, x.p.name), k = row.url || (row.hash ? row.hash + ':' + row.fileIdx : row.ext);
          if (!k || seen.has(k)) return;
          seen.add(k); row.from = x.p.name; row.nuvio = x.k; rows.push(row); n++;
        });
        // an empty answer after every request was refused by the browser is not "nothing found"
        if (!n && r.cors && !r.got) { say(x, 'cors'); last = 'cors'; return; }
        note(x.k, true, Date.now() - t0); lastWhy.delete(x.k);
        if (n && o.onPartial) o.onPartial(rows.slice());
      } catch (e) {
        const c = str(e && e.code);
        if (c === 'aborted' || (o.signal && o.signal.aborted)) return;
        const why = e && e.cors && !e.got ? 'cors' : /^(timeout|code|syntax|box|run)$/.test(c) ? c : 'net';
        last = why; say(x, why);
        if (why !== 'cors' && why !== 'box') note(x.k, false, 0, why);
        if (TN.debug) try { console.warn('nuvio', x.p.name, c, e && e.message); } catch (e2) { /* no console */ }
      }
    };
    const line = go.slice();
    await Promise.all(Array.from({length: Math.min(line.length, small() ? 3 : 6)}, async () => { while (line.length && !(o.signal && o.signal.aborted)) await one(line.shift()); }));
    if (!rows.length && skipped.length) throw Object.assign(fail('SKIP_NV_' + (last || 'rest').toUpperCase()), {skipped});
    rows.skipped = skipped;
    return rows;
  }

  // ------------------------------------------------------------ the panel on #/addons
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  async function settingsForm(x) {
    TN.modal('<div class="src_box"><h3 id="nv_h" dir="auto"></h3><p class="hint" id="nv_m" role="status">…</p><form id="nv_f" class="src_set"></form></div>');
    document.getElementById('nv_h').textContent = x.p.name + ' · ' + t('nv_set');
    const msg = () => document.getElementById('nv_m');
    let form;
    try { form = readForm((await run(x, 'settings', [], {ms: 20000})).result); } catch (e) { if (msg()) msg().textContent = t(['nv_x', /^(timeout|code|syntax|box|run)$/.test(str(e && e.code)) ? e.code : 'net'].join('_')); return; }
    const f = document.getElementById('nv_f');
    if (!f) return;
    msg().textContent = form.length ? '' : t('nv_set_none');
    if (!form.length) return;
    const cur = (TN.get(SET, {}) || {})[x.k] || {}, ins = [];
    form.forEach((s) => {
      const lb = el('label', s.type === 'bool' ? 'sw' : 'sel'), v = cur[s.key] === undefined ? s.def : cur[s.key], tx = el('span', '', s.label);
      let i;
      if (s.type === 'select') { i = el('select'); s.options.forEach((o) => { const op = el('option', '', o.l); op.value = o.v; if (o.v === str(v)) op.selected = true; i.append(op); }); }
      else { i = el('input'); i.type = s.type === 'bool' ? 'checkbox' : s.type; if (s.type === 'bool') i.checked = v === true || v === 'true'; else { i.value = str(v); i.placeholder = s.hold; i.dir = 'auto'; i.autocomplete = 'off'; i.className = 'ad_in'; } }
      if (s.type === 'bool') lb.append(i, tx); else lb.append(tx, i);
      f.append(lb); if (s.desc) f.append(el('p', 'hint', s.desc));
      ins.push([s, i]);
    });
    const b = el('button', 'btn', t('nv_save')); b.type = 'submit'; f.append(b);
    f.onsubmit = (e) => {
      e.preventDefault();
      const all = TN.get(SET, {}) || {}, o = {};
      ins.forEach(([s, i]) => { o[s.key] = s.type === 'bool' ? i.checked : s.type === 'number' && i.value !== '' ? Number(i.value) : i.value; });
      all[x.k] = o; TN.put(SET, all); changed(); msg().textContent = t('nv_saved');
    };
  }
  let redraw = null;
  function panel(boxEl) {
    if (!boxEl || !A()) return;
    A().style();
    const wrap = el('div', 'ad_list'), msg = el('p', 'hint'), f = el('form', 'ad_f'), inp = el('input'), go = el('button', 'btn', t('ad_add')), opened = new Set();
    msg.setAttribute('role', 'status'); go.type = 'submit';
    inp.type = 'text'; inp.inputMode = 'url'; inp.dir = 'ltr'; inp.placeholder = 'https://.../manifest.json'; inp.setAttribute('aria-label', t('nv_addr')); inp.autocapitalize = 'off'; inp.autocomplete = 'off'; inp.spellcheck = false;
    f.append(inp, go);
    const plugin = (r, p) => {
      const x = {r, p, k: keyOf(r, p)}, h = (TN.get(HEALTH, {}) || {})[x.k], fits = runsOn(p, platform());
      return A().item({title: p.name, logo: p.logo, on: fits && r.on !== false && isOn(r, p), locked: !fits || r.on === false, onToggle: (v) => { setOn(r, [p], v); draw(x.k); },
        sub: ['v' + p.version, p.desc, !fits ? [t('nv_plat'), true] : lastWhy.has(x.k) ? [t(['nv_x', lastWhy.get(x.k)].join('_')), true] : h && h.n ? [t(['nv_x', /^(timeout|code|syntax|run)$/.test(str(h.err)) ? h.err : 'net'].join('_')), true] : h ? t('nv_fine') : ''],
        tags: p.langs.slice(0, 4).map((c) => c.toUpperCase()).concat(p.formats.slice(0, 3)), acts: [[t('nv_set'), () => settingsForm(x), p.name + ': ' + t('nv_set')]]});
    };
    redraw = () => { if (boxEl.isConnected) draw(); };
    function draw(focus) {
      const l = repos();
      wrap.replaceChildren();
      if (!l.length) wrap.append(el('p', 'hint', t('nv_none')));
      l.forEach((r) => {
        const on = r.list.filter((p) => isOn(r, p)).length, sec = el('div'), it = A().item({title: r.name, on: r.on !== false,
          onToggle: (v) => { save(repos().map((x) => (x.url === r.url ? Object.assign({}, x, {on: v}) : x))); changed(); draw(r.url); },
          sub: [[A().hostOf(r.url), r.author, r.version].filter(Boolean).join(' · '), r.desc, t('nv_on', on, r.list.length)],
          acts: [[t('nv_show', r.list.length), () => { if (opened.has(r.url)) opened.delete(r.url); else opened.add(r.url); draw(r.url); }],
            [t('nv_upd'), async () => { msg.textContent = t('nv_wait'); const ok = await refresh(r).catch(() => false); r.list.forEach((p) => codeDrop(keyOf(r, p))); msg.textContent = ok ? t('nv_upd_ok', r.name) : t('nv_e_net'); if (boxEl.isConnected) draw(r.url); }],
            [t('nv_rm'), async () => { if (typeof TN.confirm !== 'function' || await TN.confirm({title: t('ad_rm_q', r.name)})) { removeRepo(r); draw(); } }]]});
        it.dataset.k = r.url; it.querySelector('.ad_act button').setAttribute('aria-expanded', String(opened.has(r.url)));
        sec.append(it);
        if (opened.has(r.url)) {
          const q = el('div', 'ad_list'), a = el('div', 'links');
          a.append(TN.button('btn ghost', t('nv_all_on'), () => { setOn(r, r.list, true); draw(r.url); }), TN.button('btn ghost', t('nv_all_off'), () => { setOn(r, r.list, false); draw(r.url); }));
          q.append(a);
          r.list.forEach((p) => { const c = plugin(r, p); c.dataset.k = keyOf(r, p); q.append(c); });
          sec.append(q);
        }
        wrap.append(sec);
      });
      if (focus) { const x = [...wrap.querySelectorAll('.ad_it')].find((c) => c.dataset.k === focus), b = x && (focus.indexOf('http') === 0 ? x.querySelector('.ad_act button') : x.querySelector('input')); if (b) b.focus({preventScroll: true}); }
    }
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      go.disabled = true; msg.textContent = t('nv_wait'); inp.blur();                 // the phone's keyboard bar would cover the question
      const r = await add(inp.value).catch(() => ({ok: false, why: 'net'}));
      go.disabled = false;
      msg.textContent = r.ok ? (r.stremio ? t('nv_stremio') : t('nv_added', r.name)) : r.why ? (r.why === 'full' ? t('nv_e_full', LIM.repos) : t(['nv_e', r.why].join('_'))) : '';
      if (r.ok) { inp.value = ''; draw(); }
    };
    const kids = [el('h2', '', t('nv_title')), el('p', 'hint', t('nv_sub'))];
    if (!A().native()) kids.push(el('p', 'hint', t('nv_web')));
    if (!TN.hasTmdbKey()) kids.push(el('p', 'hint', t('nv_tmdb')));
    boxEl.replaceChildren.apply(boxEl, kids.concat(wrap, f, msg));
    draw();
  }

  // asked for links only when something is switched on: without plugins a search does not mention them
  const P = {kinds: ['service'], label: t('nv_name'), sources, panel, add, repos, active, refresh, redraw: () => { if (redraw) redraw(); }};
  function sync() { P.kinds = active().length ? ['source', 'service'] : ['service']; }
  G.TNNuvio = Object.assign({repos, add, removeRepo, setOn, isOn, active, sources, panel, refresh, run, changed: sync}, pure);
  TN.registerProvider('nuvio', P);
  sync();
  if (TN.on) TN.on('sources', sync);
})(typeof self !== 'undefined' ? self : globalThis);
