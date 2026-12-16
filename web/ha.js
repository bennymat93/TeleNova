// 11.0: Home Assistant - the viewer's smart home inside BN Stream (#/ha) and a "Smart home" row on Home.
// The page speaks to Home Assistant's own REST API (https://developers.home-assistant.io/docs/api/rest/) with the
// viewer's long-lived access token: GET /api/states, POST /api/services/<domain>/<service>. Nothing goes through any
// other server. The address and the token are kept on this device only (settings ha_url / ha_token, never synced).
// The browser needs Home Assistant to answer over https (Nabu Casa or a reverse proxy) and to allow this site in
// http: cors_allowed_origins (configuration.yaml); the page says so when the connection fails.
// Look (owner's pictures, 14/12): a dark navy blueprint grid, every device a line drawing standing on a glowing
// isometric platform, its value in a neon badge at the end of a thin callout line, name + unit + entity on the side.
// 11.5: sign-in with the Home Assistant user name + password only (HA's own auth API: login_flow -> code -> tokens; the
// password is never kept, the refresh token is). The address is found by itself over Tailscale / the home network
// (candidates()); in the apps every call goes through the built-in relay (HelperRelay homeTarget), so nothing has to be
// set up in Home Assistant. "Open Home Assistant" shows its whole interface (in-app view, or a new tab on the web).
// Syntax: ES2019 only (TV browsers).
(function (root) {
  'use strict';
  const str = (v) => (v == null ? '' : String(v));

  // ------------------------------------------------------------ core (no DOM; node tests)
  // the domains the page shows, in this order; act = what a tap does ('' = nothing to press)
  const DOMAINS = {
    light: {glyph: 'light', act: 'toggle'}, switch: {glyph: 'switch', act: 'toggle'}, fan: {glyph: 'fan', act: 'toggle'},
    input_boolean: {glyph: 'switch', act: 'toggle'}, water_heater: {glyph: 'boiler', act: ''}, climate: {glyph: 'climate', act: ''},
    cover: {glyph: 'cover', act: 'cover'}, lock: {glyph: 'lock', act: 'lock'}, media_player: {glyph: 'media', act: 'media'},
    vacuum: {glyph: 'vacuum', act: 'vacuum'}, scene: {glyph: 'scene', act: 'scene'}, script: {glyph: 'script', act: 'scene'},
    automation: {glyph: 'auto', act: 'toggle'}, sensor: {glyph: 'sensor', act: ''}, binary_sensor: {glyph: 'binary', act: ''},
    weather: {glyph: 'weather', act: ''}, person: {glyph: 'person', act: ''}, camera: {glyph: 'camera', act: ''},
  };
  const ORDER = Object.keys(DOMAINS);
  const GROUPS = [['lights', ['light']], ['power', ['switch', 'input_boolean', 'fan', 'water_heater']], ['climate', ['climate', 'weather']],
    ['covers', ['cover', 'lock']], ['media', ['media_player', 'vacuum', 'camera']], ['scenes', ['scene', 'script', 'automation']],
    ['sensors', ['sensor', 'binary_sensor', 'person']]];
  const domainOf = (id) => str(id).split('.')[0];
  // 11.5: a home address - Tailscale (100.64/10, *.ts.net, a one-word MagicDNS name), the LAN (10/8, 172.16/12,
  // 192.168/16, *.local). The apps relay Home Assistant's /auth/ and /api/ to these only (HelperRelay homeHost).
  function homeHost(h) {
    h = str(h).toLowerCase();
    if (!h) return false;
    if (/\.ts\.net$/.test(h) || /\.local$/.test(h)) return true;
    if (/^[a-z0-9-]{1,63}$/.test(h)) return !/^\d+$/.test(h);
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
    if (!m || m.slice(1).some((x) => Number(x) > 255)) return false;
    const a = Number(m[1]), b = Number(m[2]);
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  // "https://home.example.org:8123/lovelace/0" -> "https://home.example.org:8123"; http only for a home address; '' = not valid
  function normUrl(u) {
    let s = str(u).trim();
    if (!s) return '';
    if (!/^[a-z]+:\/\//i.test(s)) s = (/^[\d.]+(:\d+)?$/.test(s) || /^[a-z0-9-]+(:\d+)?$/i.test(s) ? 'http://' : 'https://') + s;
    let x;
    try { x = new URL(s); } catch (e) { return ''; }
    if (x.username || x.password || !x.hostname) return '';
    if (x.protocol !== 'https:' && !(x.protocol === 'http:' && homeHost(x.hostname))) return '';
    return x.origin;
  }
  const tokenOk = (t) => /^[A-Za-z0-9._-]{30,2000}$/.test(str(t).trim());
  // ---- 11.5: sign-in with the Home Assistant user name + password (HA auth API, no long-lived token, no setup in HA)
  // client_id is this site; HA accepts a redirect_uri on the same host as client_id without fetching anything.
  const CLIENT_ID = 'https://bennymat93.github.io/TeleNova/web/';
  // the Tailscale tailnet named in any setting ("https://my-pc.tail1234.ts.net" -> "tail1234"), '' = none
  function tailnetOf(values) {
    for (const v of values || []) { const m = /([a-z0-9-]+)\.([a-z0-9-]+)\.ts\.net\b/i.exec(str(v)); if (m) return m[2].toLowerCase(); }
    return '';
  }
  // where Home Assistant may answer, in the order they are tried (no question to the viewer)
  // extra = addresses the PC server found on the tailnet (pcFind), tried right after the remembered one
  // 11.5.0: the same home address under the other scheme and the usual port. Home Assistant serves plain http on
  // 8123 unless TLS was set up, so "https://100.80.34.24:8123" typed by the owner must also try http (and the reverse).
  // Only home addresses get the extra tries; a public name stays as typed (https only).
  function variants(u) {
    const n = normUrl(u), out = [];
    if (!n) return out;
    const add = (x) => { const m = normUrl(x); if (m && out.indexOf(m) < 0) out.push(m); };
    add(n);
    let x;
    try { x = new URL(n); } catch (e) { return out; }
    if (!homeHost(x.hostname)) return out;
    const other = x.protocol === 'https:' ? 'http:' : 'https:';
    add(other + '//' + x.host);
    if (!x.port) { add('http://' + x.hostname + ':8123'); add('https://' + x.hostname + ':8123'); }
    return out;
  }
  // where Home Assistant may answer, in the order they are tried (no question to the viewer)
  // extra = addresses the PC server found on the tailnet (pcFind), tried right after the remembered one
  function candidates(known, values, extra) {
    const out = [], add = (u) => { const n = normUrl(u); if (n && out.indexOf(n) < 0) out.push(n); };
    add(known);
    for (const u of extra || []) add(u);
    for (const u of variants(known)) add(u);              // 11.5.0: the remembered / typed address under http and https
    const tn = tailnetOf(values);
    if (tn) add('https://homeassistant.' + tn + '.ts.net');
    add('http://homeassistant:8123');
    add('http://homeassistant.local:8123');
    for (const v of values || []) {                         // the PC server's own ts.net name: HA on the same PC
      const m = /\b([a-z0-9-]+\.[a-z0-9-]+\.ts\.net)\b/i.exec(str(v));
      if (m) { add('http://' + m[1].toLowerCase() + ':8123'); add('https://' + m[1].toLowerCase() + ':8123'); }
    }
    return out;
  }
  const fail = (code, more) => Object.assign(new Error(code), {code}, more || {});
  // the way to Home Assistant: inside the apps the built-in relay (no CORS / mixed-content limits), else fetch itself
  function transport(fetchFn, relay) {
    const f = fetchFn || (typeof fetch === 'function' ? fetch.bind(root) : null);
    return async (url, opt, ms) => {
      if (!f) throw fail('network');
      opt = Object.assign({cache: 'no-store'}, opt || {});
      let to = 0, ac = null;
      if (ms && typeof AbortController === 'function') { ac = new AbortController(); opt.signal = ac.signal; to = setTimeout(() => ac.abort(), ms); }
      try {
        if (relay) {
          const h = Object.assign({}, opt.headers || {}, {'X-TN-Target': url});
          return await f(relay.replace(/\/+$/, '') + '/p', Object.assign({}, opt, {headers: h}));
        }
        return await f(url, opt);
      } catch (e) { throw fail('network'); }
      finally { if (to) clearTimeout(to); }
    };
  }
  // does Home Assistant answer at base? (manifest.json is public; /api/ answers 401 without a token)
  // log (optional array) gets {url, r: 'ok' | 'no' (answered, not Home Assistant) | 'net' (no answer at all)}
  // 11.5.0: an answer made by the app's relay itself ({"error": "upstream" | "host" | ...}, status 403 / 413 / 502)
  // means the address was not reached at all; it is not "answered, not Home Assistant"
  async function relayFail(r) {
    if (!r || [403, 405, 413, 502].indexOf(r.status) < 0) return false;
    const j = await r.clone().json().catch(() => null);
    return !!(j && typeof j.error === 'string' && Object.keys(j).length === 1);
  }
  async function probe(base, xf, ms, log) {
    let r = 'net';
    try {
      const r1 = await xf(base + '/manifest.json', {}, ms || 6000);
      if (!(await relayFail(r1))) {
        r = 'no';
        if (r1.ok) { const j = await r1.json().catch(() => null); if (j && /home assistant/i.test(str(j.name) + str(j.short_name))) r = 'ok'; }
        if (r !== 'ok') { const r2 = await xf(base + '/api/', {}, ms || 6000); if (r2.status === 401 || r2.ok) r = 'ok'; }
      }
    } catch (e) { /* r stays */ }
    if (log) log.push({url: base, r});
    return r === 'ok';
  }
  // 11.5.0: every address at once (was one after another): the first in list order that answers wins, so the whole
  // search takes as long as the slowest needed probe instead of the sum of all of them
  async function discover(list, xf, ms, log) {
    const rows = [], jobs = list.map((b) => { const l = []; rows.push(l); return probe(b, xf, ms, l); });
    let hit = '';
    for (let i = 0; i < jobs.length && !hit; i++) if (await jobs[i]) hit = list[i];
    if (log) { if (!hit) await Promise.all(jobs); for (const l of rows) for (const x of l) log.push(x); }
    return hit;
  }
  // 11.4.4: ask the owner's PC server (GET /ha/find, src/tools/pc_server/hafind.py) where Home Assistant answers on the
  // tailnet. servers = [{url, token}]; direct fetch first, then through the app relay. -> [urls], MagicDNS name first.
  async function pcFind(servers, fetchFn, relay, ms) {
    const f = fetchFn || (typeof fetch === 'function' ? fetch.bind(root) : null);
    if (!f) return [];
    const call = async (url, hd) => {
      let ac = null, to = 0;
      const opt = {cache: 'no-store', credentials: 'omit', headers: hd};
      if (typeof AbortController === 'function') { ac = new AbortController(); opt.signal = ac.signal; to = setTimeout(() => ac.abort(), ms || 12000); }
      try { const r = await f(url, opt); return r && r.ok ? await r.json() : null; } catch (e) { return null; } finally { if (to) clearTimeout(to); }
    };
    for (const s of servers || []) {
      const base = str(s && s.url).replace(/\/+$/, '');
      if (!/^https?:\/\//i.test(base)) continue;
      const hd = s.token ? {'X-TN-Token': s.token} : {};
      let j = await call(base + '/ha/find', hd);
      if (!j && relay) j = await call(relay.replace(/\/+$/, '') + '/p', Object.assign({'X-TN-Target': base + '/ha/find'}, hd));
      if (j && Array.isArray(j.found)) {
        const out = [];
        for (const x of j.found) for (const u of [x && x.url_dns, x && x.url_ip]) { const n = normUrl(u); if (n && out.indexOf(n) < 0) out.push(n); }
        return out;
      }
    }
    return [];
  }
  const jpost = (xf, url, body) => xf(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}, 15000);
  async function readFlow(r) {
    if (r.status === 429 || r.status === 403) throw fail('banned');
    if (!r.ok) throw fail('http', {status: r.status});
    return r.json();
  }
  // a flow answer -> {code} | {mfa: flowId} | throws
  function flowStep(j) {
    if (j && j.type === 'create_entry' && j.result) return {code: str(j.result)};
    if (j && j.type === 'form' && j.errors && j.errors.base) throw fail(j.errors.base === 'invalid_code' ? 'bad_code' : 'bad_login', {flowId: j.flow_id});
    if (j && j.type === 'form' && j.step_id === 'mfa') return {mfa: str(j.flow_id)};
    if (j && j.type === 'form' && j.step_id === 'select_mfa_module') return {select: str(j.flow_id), modules: Object.keys((j.data_schema && j.data_schema[0] && j.data_schema[0].options) || {})};
    throw fail(j && j.type === 'abort' ? 'abort' : 'flow');
  }
  // user + password -> {code} or {mfa: flowId}; the password is used once and never kept
  async function login(base, user, pass, xf) {
    const j = await readFlow(await jpost(xf, base + '/auth/login_flow', {client_id: CLIENT_ID, handler: ['homeassistant', null], redirect_uri: CLIENT_ID}));
    if (!j || !j.flow_id) throw fail('flow');
    let s = flowStep(await readFlow(await jpost(xf, base + '/auth/login_flow/' + encodeURIComponent(j.flow_id), {username: str(user), password: str(pass), client_id: CLIENT_ID})));
    if (s.select) s = flowStep(await readFlow(await jpost(xf, base + '/auth/login_flow/' + encodeURIComponent(s.select), {multi_factor_auth_module: s.modules[0] || 'totp', client_id: CLIENT_ID})));
    return s;
  }
  async function mfaStep(base, flowId, code, xf) {
    return flowStep(await readFlow(await jpost(xf, base + '/auth/login_flow/' + encodeURIComponent(flowId), {code: str(code).trim(), client_id: CLIENT_ID})));
  }
  async function grant(base, form, xf) {
    const body = Object.keys(form).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(form[k])).join('&');
    const r = await xf(base + '/auth/token', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body}, 15000);
    if (r.status === 400 || r.status === 401 || r.status === 403) throw fail('token');
    if (!r.ok) throw fail('http', {status: r.status});
    const j = await r.json();
    if (!j || !j.access_token) throw fail('token');
    return {access: str(j.access_token), refresh: str(j.refresh_token), exp: Date.now() + (Number(j.expires_in) || 1800) * 1000};
  }
  const fromCode = (base, code, xf) => grant(base, {grant_type: 'authorization_code', code, client_id: CLIENT_ID}, xf);
  const renew = (base, rt, xf) => grant(base, {grant_type: 'refresh_token', refresh_token: rt, client_id: CLIENT_ID}, xf);
  // the full Home Assistant page, signed in by a fresh code (its own frontend swaps the code for its own tokens)
  function uiUrl(base, code) {
    if (!code) return base + '/';
    const st = {hassUrl: base, clientId: CLIENT_ID};
    const b64 = typeof btoa === 'function' ? btoa(JSON.stringify(st)) : Buffer.from(JSON.stringify(st)).toString('base64');
    return base + '/?auth_callback=1&code=' + encodeURIComponent(code) + '&state=' + encodeURIComponent(b64);
  }
  const OFF = ['off', 'closed', 'locked', 'idle', 'standby', 'paused', 'docked', 'not_home', 'unavailable', 'unknown'];
  // one state object -> {id, domain, name, on, value, unit, sub, act, glyph}
  function view(s) {
    const id = str(s && s.entity_id), domain = domainOf(id), d = DOMAINS[domain];
    if (!d) return null;
    const a = (s && s.attributes) || {}, st = str(s.state);
    let value = st, unit = str(a.unit_of_measurement);
    if (domain === 'climate' || domain === 'water_heater') {
      const cur = a.current_temperature, tgt = a.temperature;
      value = cur != null ? String(cur) : tgt != null ? String(tgt) : st;
      unit = cur != null || tgt != null ? (str(a.temperature_unit) || '°C') : '';
    } else if (domain === 'light' && st === 'on' && a.brightness != null) { value = Math.round(Number(a.brightness) / 2.55) + ''; unit = '%'; }
    else if (domain === 'cover' && a.current_position != null) { value = String(a.current_position); unit = '%'; }
    else if (domain === 'weather' && a.temperature != null) { value = String(a.temperature); unit = str(a.temperature_unit) || '°C'; }
    else if (domain === 'media_player' && a.media_title) value = str(a.media_title);
    if (/^-?\d+\.\d{3,}$/.test(value)) value = String(Math.round(Number(value) * 100) / 100);
    const on = OFF.indexOf(st) < 0 && !(domain === 'sensor' && st === '');
    return {id, domain, name: str(a.friendly_name) || id, on, state: st, value, unit, sub: str(a.device_class), act: d.act, glyph: d.glyph,
            dead: st === 'unavailable' || st === 'unknown'};
  }
  // the states worth showing: known domains, no hidden ones, grouped and sorted by name
  function pick(states) {
    const out = [];
    for (const s of Array.isArray(states) ? states : []) {
      const v = view(s);
      if (!v || (s.attributes && s.attributes.hidden)) continue;
      out.push(v);
    }
    out.sort((a, b) => ORDER.indexOf(a.domain) - ORDER.indexOf(b.domain) || a.name.localeCompare(b.name));
    return out;
  }
  function groups(list) {
    return GROUPS.map(([g, ds]) => [g, list.filter((v) => ds.indexOf(v.domain) >= 0)]).filter((x) => x[1].length);
  }
  // what a tap sends: [domain, service, data] or null
  function action(v) {
    if (!v || v.dead) return null;
    const e = {entity_id: v.id};
    switch (v.act) {
      case 'toggle': return [v.domain, 'toggle', e];
      case 'cover': return ['cover', v.state === 'open' || v.state === 'opening' ? 'close_cover' : 'open_cover', e];
      case 'lock': return ['lock', v.state === 'locked' ? 'unlock' : 'lock', e];
      case 'media': return ['media_player', 'media_play_pause', e];
      case 'vacuum': return ['vacuum', v.state === 'cleaning' ? 'return_to_base' : 'start', e];
      case 'scene': return [v.domain, 'turn_on', e];
      default: return null;
    }
  }
  // token: a string (long-lived token, 11.0) or async () => access token; renewTok: async () => a new one after a 401
  function client(url, token, fetchFn, opts) {
    const base = normUrl(url), o = opts || {};
    const xf = o.xf || transport(fetchFn, o.relay);
    const tok = async (fresh) => (typeof token === 'function' ? token(fresh) : str(token).trim());
    const req = async (path, opt, again) => {
      const t = await tok(!!again);
      if (!base || !tokenOk(t)) throw fail('setup');
      const r = await xf(base + path, Object.assign({headers: {Authorization: 'Bearer ' + t, 'Content-Type': 'application/json'}}, opt || {}), 20000);
      if ((r.status === 401 || r.status === 403) && typeof token === 'function' && !again) return req(path, opt, true);
      if (r.status === 401 || r.status === 403) throw fail('token');
      if (!r.ok) throw fail('http', {status: r.status});
      return r.json();
    };
    return {
      ping: () => req('/api/'),
      states: () => req('/api/states'),
      call: (domain, service, data) => req('/api/services/' + encodeURIComponent(domain) + '/' + encodeURIComponent(service), {method: 'POST', body: JSON.stringify(data || {})}),
    };
  }
  const core = {DOMAINS, GROUPS, normUrl, tokenOk, view, pick, groups, action, client, domainOf,
    homeHost, tailnetOf, variants, candidates, transport, probe, discover, pcFind, login, mfaStep, fromCode, renew, uiUrl, CLIENT_ID};
  if (typeof module === 'object' && module.exports) { module.exports = core; return; }
  root.TNHa = core;
  const TN = root.TN;
  if (!TN || !TN.i18n || !TN.registerPage) return;

  // ------------------------------------------------------------ texts (he / en / ru)
  const T = {
    ha_title: ['הבית החכם', 'Smart home', 'Умный дом'],
    ha_sub: ['Home Assistant', 'Home Assistant', 'Home Assistant'],
    ha_setup: ['חיבור Home Assistant', 'Connect Home Assistant', 'Подключение Home Assistant'],
    ha_url: ['כתובת Home Assistant (https)', 'Home Assistant address (https)', 'Адрес Home Assistant (https)'],
    ha_token: ['Long-lived access token', 'Long-lived access token', 'Long-lived access token'],
    ha_kept: ['שמור במכשיר', 'kept on this device', 'сохранено на устройстве'],
    ha_connect: ['חיבור', 'Connect', 'Подключить'], ha_change: ['הגדרות חיבור', 'Connection settings', 'Настройки подключения'],
    ha_forget: ['ניתוק', 'Disconnect', 'Отключить'], ha_refresh: ['רענון', 'Refresh', 'Обновить'],
    ha_bad_url: ['הכתובת לא תקינה. צריך כתובת https (למשל Nabu Casa או reverse proxy).', 'Not a valid address. An https address is needed (for example Nabu Casa or a reverse proxy).', 'Неверный адрес. Нужен адрес https (например Nabu Casa или reverse proxy).'],
    ha_bad_token: ['זה לא נראה כמו token של Home Assistant', 'This does not look like a Home Assistant token', 'Это не похоже на токен Home Assistant'],
    ha_e_token: ['Home Assistant דחה את ה-token. צרו token חדש והדביקו אותו שוב.', 'Home Assistant refused the token. Create a new token and paste it again.', 'Home Assistant отклонил токен. Создайте новый токен и вставьте его снова.'],
    ha_e_network: ['אין תשובה מ-Home Assistant. בדקו שהכתובת נפתחת בדפדפן, שהיא https, ושהאתר הזה מאושר ב-cors_allowed_origins (ההסבר למטה).', 'No answer from Home Assistant. Check that the address opens in a browser, that it is https, and that this site is allowed in cors_allowed_origins (steps below).', 'Нет ответа от Home Assistant. Проверьте, что адрес открывается в браузере, что это https и что этот сайт разрешён в cors_allowed_origins (шаги ниже).'],
    ha_e_http: ['Home Assistant ענה בשגיאה (%s)', 'Home Assistant answered with an error (%s)', 'Home Assistant ответил ошибкой (%s)'],
    ha_ok: ['מחובר', 'Connected', 'Подключено'], ha_wait: ['מתחבר...', 'Connecting...', 'Подключение...'],
    ha_empty: ['לא נמצאו מכשירים להצגה', 'No devices to show', 'Нет устройств для показа'],
    ha_pin: ['הצמדה למסך הבית', 'Pin to Home', 'Закрепить на главном'], ha_unpin: ['הסרה ממסך הבית', 'Remove from Home', 'Убрать с главного'],
    ha_pinned: ['הוצמד למסך הבית', 'Pinned to Home', 'Закреплено на главном'],
    ha_done: ['בוצע', 'Done', 'Готово'], ha_fail: ['הפעולה לא בוצעה', 'It did not work', 'Не получилось'],
    ha_how: ['איך מחברים? (3 צעדים)', 'How to connect (3 steps)', 'Как подключить (3 шага)'],
    ha_how_1: ['ב-Home Assistant: לוחצים על שם המשתמש (פרופיל) > לשונית "אבטחה" > Long-lived access tokens > Create token, נותנים שם (BN Stream) ומעתיקים.', 'In Home Assistant: your user name (profile) > the "Security" tab > Long-lived access tokens > Create token, name it (BN Stream) and copy it.', 'В Home Assistant: имя пользователя (профиль) > вкладка «Безопасность» > Long-lived access tokens > Create token, назовите (BN Stream) и скопируйте.'],
    ha_how_2: ['ב-configuration.yaml מוסיפים (ומפעילים מחדש את Home Assistant):', 'In configuration.yaml add (then restart Home Assistant):', 'В configuration.yaml добавьте (и перезапустите Home Assistant):'],
    ha_how_3: ['מדביקים כאן את הכתובת החיצונית (https, למשל של Nabu Casa) ואת ה-token ולוחצים "חיבור". הם נשמרים רק במכשיר הזה.', 'Paste the outside address (https, for example Nabu Casa\'s) and the token here and press "Connect". Both stay on this device only.', 'Вставьте внешний адрес (https, например Nabu Casa) и токен и нажмите «Подключить». Они хранятся только на этом устройстве.'],
    ha_g_lights: ['תאורה', 'Lights', 'Свет'], ha_g_power: ['חשמל ומכשירים', 'Power & devices', 'Питание и устройства'], ha_g_climate: ['אקלים', 'Climate', 'Климат'],
    ha_g_covers: ['תריסים ומנעולים', 'Covers & locks', 'Шторы и замки'], ha_g_media: ['מדיה', 'Media', 'Медиа'], ha_g_scenes: ['סצנות ואוטומציות', 'Scenes & automations', 'Сцены и автоматизации'],
    ha_g_sensors: ['חיישנים', 'Sensors', 'Датчики'],
    ha_on: ['פועל', 'On', 'Вкл.'], ha_off: ['כבוי', 'Off', 'Выкл.'], ha_open: ['פתוח', 'Open', 'Открыто'], ha_closed: ['סגור', 'Closed', 'Закрыто'],
    ha_locked: ['נעול', 'Locked', 'Заперто'], ha_unlocked: ['לא נעול', 'Unlocked', 'Не заперто'], ha_home: ['בבית', 'Home', 'Дома'], ha_away: ['לא בבית', 'Away', 'Не дома'],
    ha_playing: ['מנגן', 'Playing', 'Играет'], ha_na: ['לא זמין', 'Unavailable', 'Недоступно'], ha_run: ['הפעלה', 'Run', 'Запуск'],
    ha_user: ['שם משתמש ב-Home Assistant', 'Home Assistant user name', 'Имя пользователя Home Assistant'],
    ha_pass: ['סיסמה', 'Password', 'Пароль'],
    ha_pass_note: ['הסיסמה לא נשמרת: היא נשלחת פעם אחת ל-Home Assistant שלכם, ונשמר רק אישור כניסה במכשיר הזה.', 'The password is not kept: it goes once to your own Home Assistant, and only a sign-in pass stays on this device.', 'Пароль не сохраняется: он один раз уходит в ваш Home Assistant, на устройстве остаётся только пропуск входа.'],
    ha_signin: ['כניסה', 'Sign in', 'Войти'],
    ha_find: ['מחפש את Home Assistant ברשת הביתית וב-Tailscale...', 'Looking for Home Assistant on the home network and Tailscale...', 'Ищу Home Assistant в домашней сети и Tailscale...'],
    ha_found: ['נמצא: %s', 'Found: %s', 'Найден: %s'],
    ha_notfound: ['Home Assistant לא נמצא. בדקו ש-Tailscale מחובר בטלפון/במכשיר הזה, או רשמו את הכתובת בשדה "כתובת" למטה.', 'Home Assistant was not found. Check that Tailscale is connected on this device, or type the address in "Address" below.', 'Home Assistant не найден. Проверьте, что Tailscale подключён на этом устройстве, или введите адрес в поле «Адрес» ниже.'],
    ha_adv: ['מתקדם: כתובת', 'Advanced: address', 'Дополнительно: адрес'],
    ha_addr: ['כתובת Home Assistant (למשל http://100.x.x.x:8123)', 'Home Assistant address (for example http://100.x.x.x:8123)', 'Адрес Home Assistant (например http://100.x.x.x:8123)'],
    ha_mfa: ['קוד אימות דו-שלבי (מאפליקציית האימות)', 'Two-step code (from your authenticator app)', 'Код двухэтапной проверки (из приложения-аутентификатора)'],
    ha_e_login: ['שם המשתמש או הסיסמה שגויים', 'Wrong user name or password', 'Неверное имя пользователя или пароль'],
    ha_e_code: ['הקוד שגוי, נסו שוב', 'Wrong code, try again', 'Неверный код, попробуйте снова'],
    ha_e_banned: ['Home Assistant חסם זמנית ניסיונות כניסה. נסו שוב בעוד כמה דקות.', 'Home Assistant blocked sign-in attempts for now. Try again in a few minutes.', 'Home Assistant временно заблокировал попытки входа. Повторите через несколько минут.'],
    ha_e_flow: ['Home Assistant לא אפשר כניסה כזו (בדקו שמשתמש וסיסמה מופעלים אצלכם).', 'Home Assistant did not allow this sign-in (check that user + password sign-in is on).', 'Home Assistant не разрешил такой вход (проверьте, что вход по паролю включён).'],
    ha_e_expired: ['הכניסה פגה. היכנסו שוב עם שם משתמש וסיסמה.', 'The sign-in expired. Sign in again with your user name and password.', 'Вход истёк. Войдите снова с именем и паролем.'],
    ha_e_relay: ['האפליקציה לא הצליחה לפנות לאף כתובת (החיבור הפנימי של האפליקציה נכשל, לא "לא נמצא"). עדכנו את האפליקציה, או פתחו את Home Assistant בלשונית.', 'The app could not reach any address at all (the app\'s built-in connection failed, not "not found"). Update the app, or open Home Assistant in a tab.', 'Приложение не смогло обратиться ни к одному адресу (сбой встроенного соединения приложения, а не «не найден»). Обновите приложение или откройте Home Assistant во вкладке.'],
    ha_tried: ['כתובות שנבדקו', 'Addresses tried', 'Проверенные адреса'],
    ha_tried_no: ['ענה, אבל לא Home Assistant', 'answered, not Home Assistant', 'ответил, но не Home Assistant'],
    ha_tried_net: ['אין תשובה', 'no answer', 'нет ответа'],
    ha_tried_pc: ['שרת המחשב מצא: %s', 'The PC server found: %s', 'Сервер ПК нашёл: %s'],
    ha_e_web: ['בדפדפן רגיל האתר לא יכול לדבר עם Home Assistant שבבית. באפליקציה זה עובד ישירות; כאן אפשר לפתוח את Home Assistant בלשונית חדשה.', 'In a plain browser this site cannot talk to the Home Assistant at home. In the app it works directly; here Home Assistant can open in a new tab.', 'В обычном браузере сайт не может связаться с домашним Home Assistant. В приложении это работает напрямую; здесь Home Assistant можно открыть в новой вкладке.'],
    ha_openui: ['פתיחת Home Assistant', 'Open Home Assistant', 'Открыть Home Assistant'],
    ha_unlock_q: ['לפתוח את המנעול "%s"?', 'Unlock "%s"?', 'Открыть замок «%s»?'],
  };
  const texts = (i) => Object.keys(T).reduce((o, k) => { o[k] = T[k][i]; return o; }, {});
  TN.i18n.add({he: texts(0), en: texts(1), ru: texts(2)});
  const t = TN.t, S = TN.settings;
  const sget = (k) => str(S.get(k, '')).trim();
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  // 11.5: in the apps the built-in relay reaches the home address (no CORS / mixed content); '' on the plain web
  const relayUrl = () => { const n = root.TNShell || root.TeleNovaNative; return n && /^https:\/\//.test(str(n.helper)) ? str(n.helper) : ''; };
  const xf = () => transport(null, relayUrl());
  const signedIn = () => !!(normUrl(sget('ha_url')) && tokenOk(sget('ha_refresh_token')));
  // the access token, renewed with the refresh token when old (or after a 401)
  let renewing = null;
  async function access(fresh) {
    const exp = Number(sget('ha_access_exp')) || 0, at = sget('ha_access_token');
    if (!fresh && tokenOk(at) && exp - Date.now() > 60000) return at;
    if (!renewing) {
      renewing = renew(normUrl(sget('ha_url')), sget('ha_refresh_token'), xf()).then((tk) => {
        S.set('ha_access_token', tk.access); S.set('ha_access_exp', String(tk.exp)); return tk.access;
      }).catch((e) => { if (e && e.code === 'token') { S.set('ha_refresh_token', ''); S.set('ha_access_token', ''); throw fail('expired'); } throw e; })
        .then((v) => { renewing = null; return v; }, (e) => { renewing = null; throw e; });
    }
    return renewing;
  }
  const ha = () => (signedIn() ? client(sget('ha_url'), access, null, {xf: xf()}) : client(sget('ha_url'), sget('ha_token'), null, {xf: xf()}));
  const ready = () => !!(normUrl(sget('ha_url')) && (signedIn() || tokenOk(sget('ha_token'))));
  // the whole Home Assistant interface: inside the apps in the full-screen in-app view, else a new tab
  function openUi(code) {
    const base = normUrl(sget('ha_url'));
    if (!base) { TN.go('#/ha/setup'); return; }
    const url = uiUrl(base, code), w = root, n = w.TeleNovaNative, sh = w.TNShell, a = w.TNAndroid;
    const o = {url, title: t('ha_title'), service: 'ha'};
    try {
      if (n && typeof n.official === 'function') { n.official(o); return; }
      if (sh && typeof sh.official === 'function') { sh.official(o); return; }
      if (sh && sh.android === true && a && typeof a.postMessage === 'function') { a.postMessage(JSON.stringify({op: 'official', url, title: o.title, service: 'ha'})); return; }
    } catch (e) { /* the tab below */ }
    try { w.open(url, '_blank', 'noopener'); } catch (e) { location.href = url; }
  }
  core.openUi = openUi;
  const pins = () => sget('ha_pins').split(',').filter(Boolean);
  const ERR = {token: 'ha_e_token', bad_login: 'ha_e_login', bad_code: 'ha_e_code', banned: 'ha_e_banned', flow: 'ha_e_flow', abort: 'ha_e_flow', expired: 'ha_e_expired'};
  const errText = (e) => (e && e.code === 'http' ? t('ha_e_http', e.status) : e && ERR[e.code] ? t(ERR[e.code]) : relayUrl() ? t('ha_notfound') : t('ha_e_web'));
  const STATE_TX = {on: 'ha_on', off: 'ha_off', open: 'ha_open', closed: 'ha_closed', locked: 'ha_locked', unlocked: 'ha_unlocked', home: 'ha_home', not_home: 'ha_away',
    playing: 'ha_playing', unavailable: 'ha_na', unknown: 'ha_na'};
  const valueText = (v) => (v.unit ? v.value : STATE_TX[v.value] ? t(STATE_TX[v.value]) : v.domain === 'scene' || v.domain === 'script' ? t('ha_run') : v.value);

  // ------------------------------------------------------------ the drawings (line art, 64 x 64, currentColor)
  const P = {
    light: '<path d="M32 10a14 14 0 0 0-8 25.5V42h16v-6.5A14 14 0 0 0 32 10z"/><path d="M26 47h12M28 52h8"/><path d="M32 2v3M14 9l2 2M50 9l-2 2M6 24h3M55 24h3" class="ray"/>',
    switch: '<rect x="12" y="20" width="40" height="24" rx="12"/><circle cx="40" cy="32" r="8" class="knob"/>',
    fan: '<circle cx="32" cy="32" r="4"/><path d="M32 28c-2-9 2-17 9-17 4 0 4 6-1 9zM36 32c9-2 17 2 17 9 0 4-6 4-9-1zM32 36c2 9-2 17-9 17-4 0-4-6 1-9zM28 32c-9 2-17-2-17-9 0-4 6-4 9 1z" class="spin"/>',
    boiler: '<rect x="18" y="8" width="28" height="44" rx="8"/><path d="M24 52v6M40 52v6M26 20h12"/><path d="M28 40c0-4 4-5 4-9 2 3 4 5 4 9a4 4 0 0 1-8 0z" class="flame"/>',
    climate: '<circle cx="32" cy="32" r="20"/><circle cx="32" cy="32" r="13" class="dim"/><path d="M32 32l8-8"/><path d="M32 8v4M32 52v4M8 32h4M52 32h4"/>',
    cover: '<rect x="12" y="8" width="40" height="46" rx="2"/><path d="M12 16h40M12 23h40M12 30h40M12 37h40"/><path d="M32 54v4"/>',
    lock: '<rect x="16" y="28" width="32" height="26" rx="4"/><path d="M22 28v-8a10 10 0 0 1 20 0v8"/><circle cx="32" cy="40" r="3"/><path d="M32 43v5"/>',
    media: '<rect x="6" y="12" width="52" height="32" rx="3"/><path d="M26 22l12 6-12 6z" class="fill"/><path d="M22 52h20M32 44v8"/>',
    vacuum: '<circle cx="32" cy="34" r="20"/><circle cx="32" cy="34" r="6"/><path d="M18 22l6 4M46 22l-6 4"/>',
    scene: '<path d="M32 6l5 14 14 5-14 5-5 14-5-14-14-5 14-5z"/><path d="M50 42l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" class="dim"/>',
    script: '<rect x="10" y="10" width="44" height="44" rx="10"/><path d="M27 22l14 10-14 10z" class="fill"/>',
    auto: '<circle cx="24" cy="26" r="9"/><circle cx="42" cy="40" r="7"/><path d="M24 13v4M24 35v4M11 26h4M33 26h4M42 29v4M42 47v4M31 40h4M49 40h4"/>',
    sensor: '<path d="M10 42a22 22 0 0 1 44 0"/><path d="M32 42l10-14" class="needle"/><circle cx="32" cy="42" r="3"/><path d="M16 42h-4M52 42h-4M18 27l-3-2M46 27l3-2M32 20v-4"/>',
    binary: '<circle cx="32" cy="32" r="18"/><circle cx="32" cy="32" r="7" class="fill"/>',
    weather: '<circle cx="24" cy="24" r="9"/><path d="M24 8v4M10 24h4M13 13l3 3M35 13l-3 3"/><path d="M22 50h26a9 9 0 0 0 0-18 12 12 0 0 0-23 3 8 8 0 0 0-3 15z"/>',
    person: '<circle cx="32" cy="22" r="10"/><path d="M14 54c2-11 9-17 18-17s16 6 18 17"/>',
    camera: '<rect x="8" y="18" width="38" height="28" rx="4"/><path d="M46 28l10-6v20l-10-6"/><circle cx="27" cy="32" r="7"/>',
  };
  const svg = (g) => '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[g] || P.sensor) + '</svg>';

  // ------------------------------------------------------------ style (inline: one module, no extra file)
  const CSS = `
.ha{--ha-bg:#0a1424;--ha-line:rgba(120,170,230,.09);--ha-line2:rgba(120,170,230,.18);--ha-txt:#e8eef8;--ha-mute:#8aa0bd;--ha-on:#ffb547;--ha-cool:#43d3ff;--ha-off:#5f7491;
  position:relative;margin:0 calc(-1*var(--gut,16px));padding:18px var(--gut,16px) 40px;color:var(--ha-txt);min-height:70vh;border-radius:0;
  background:radial-gradient(120% 70% at 50% 0%,#132642 0%,rgba(10,20,36,0) 70%),
    linear-gradient(var(--ha-line) 1px,transparent 1px) 0 0/24px 24px,linear-gradient(90deg,var(--ha-line) 1px,transparent 1px) 0 0/24px 24px,
    linear-gradient(var(--ha-line2) 1px,transparent 1px) 0 0/120px 120px,linear-gradient(90deg,var(--ha-line2) 1px,transparent 1px) 0 0/120px 120px,var(--ha-bg)}
.ha-head{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:6px}
.ha-head h1{margin:0;font-size:clamp(22px,5.5vw,34px);font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#fff}
.ha-head small{display:block;color:var(--ha-mute);font-size:13px;letter-spacing:.06em}
.ha-acts{display:flex;gap:8px}.ha .btn{background:rgba(67,211,255,.08);border:1px solid rgba(67,211,255,.45);color:#cdefff}
.ha .btn.ghost{background:transparent;border-color:rgba(138,160,189,.4);color:var(--ha-mute)}
.ha h2.ha-g{margin:26px 0 4px;font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--ha-mute);display:flex;align-items:center;gap:10px}
.ha h2.ha-g:after{content:"";flex:1;height:1px;background:linear-gradient(90deg,var(--ha-line2),transparent)}
[dir=rtl] .ha h2.ha-g:after{background:linear-gradient(270deg,var(--ha-line2),transparent)}
.ha-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:6px 18px}
.ha-tile{position:relative;height:214px;border:0;background:none;color:inherit;font:inherit;text-align:start;padding:0;cursor:pointer;-webkit-tap-highlight-color:transparent;border-radius:14px}
.ha-tile:focus-visible{outline:2px solid var(--ha-cool);outline-offset:2px}
.ha-tile .lab{position:absolute;inset-inline-start:4px;top:12px;max-width:52%;z-index:3}
.ha-tile .lab b{display:block;font-size:15px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;line-height:1.15;color:#fff;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.ha-tile .lab span{display:block;font-size:12px;color:var(--ha-mute);margin-top:3px;unicode-bidi:plaintext;text-align:start;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ha-stage{position:absolute;inset:34px 0 0;display:flex;align-items:flex-end;justify-content:center}
.ha-plat{position:absolute;bottom:26px;left:50%;width:150px;height:150px;margin-left:-75px;transform:rotateX(60deg) rotateZ(45deg);border-radius:14px;
  background:linear-gradient(135deg,#3a4a60,#1a2536 55%,#121b29);box-shadow:0 0 0 1px rgba(255,255,255,.08) inset,6px 6px 0 #0d1520,9px 9px 22px rgba(0,0,0,.6);transition:box-shadow .35s}
.ha-plat:before,.ha-plat:after{content:"";position:absolute;border-radius:3px;background:var(--glow,var(--ha-off));opacity:.55;transition:opacity .35s,background .35s}
.ha-plat:before{left:14%;right:14%;bottom:-3px;height:4px}.ha-plat:after{top:14%;bottom:14%;right:-3px;width:4px}
.ha-tile.on .ha-plat{box-shadow:0 0 0 1px rgba(255,255,255,.1) inset,6px 6px 0 #0d1520,0 0 34px -4px var(--glow)}
.ha-tile.on .ha-plat:before,.ha-tile.on .ha-plat:after{opacity:1;box-shadow:0 0 14px var(--glow)}
.ha-dev{position:relative;z-index:2;width:96px;height:96px;margin-bottom:58px;color:#c9d5e6;filter:drop-shadow(0 8px 6px rgba(0,0,0,.55));transition:color .35s,filter .35s,transform .2s}
.ha-dev svg{width:100%;height:100%}.ha-dev .fill{fill:currentColor}.ha-dev .dim{opacity:.45}
.ha-tile.on .ha-dev{color:var(--glow);filter:drop-shadow(0 0 10px var(--glow)) drop-shadow(0 8px 6px rgba(0,0,0,.5))}
.ha-tile:active .ha-dev{transform:scale(.94)}
.ha-tile.on .ha-dev .spin{transform-origin:32px 32px;animation:haspin 1.6s linear infinite}
@keyframes haspin{to{transform:rotate(360deg)}}
.ha-tile:not(.on) .ha-dev .ray{opacity:0}
.ha-badge{position:absolute;inset-inline-end:6px;top:46px;z-index:3;padding:4px 10px;border-radius:7px;border:1.5px solid var(--glow,var(--ha-off));color:var(--glow,var(--ha-mute));
  background:rgba(8,14,26,.85);font:700 15px/1.2 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:nowrap;max-width:46%;overflow:hidden;text-overflow:ellipsis;
  box-shadow:0 0 12px -2px var(--glow,transparent),inset 0 0 10px -4px var(--glow,transparent);unicode-bidi:plaintext}
.ha-badge small{font-size:12px;font-weight:600;opacity:.85;margin-inline-start:3px}
.ha-call{position:absolute;z-index:1;top:60px;left:56%;right:100px;height:40px;border-top:1px solid rgba(201,213,230,.5);border-left:1px solid rgba(201,213,230,.5)}
.ha-call:after{content:"";position:absolute;width:5px;height:5px;border-radius:50%;background:#c9d5e6;bottom:-3px;left:-3px}
[dir=rtl] .ha-call{left:100px;right:56%;border-left:0;border-right:1px solid rgba(201,213,230,.5)}
[dir=rtl] .ha-call:after{left:auto;right:-3px}
.ha-pin{position:absolute;inset-inline-end:4px;bottom:6px;z-index:4;width:34px;height:34px;border-radius:50%;border:1px solid rgba(138,160,189,.35);background:rgba(8,14,26,.7);color:var(--ha-mute);display:grid;place-items:center;font-size:16px;cursor:pointer}
.ha-pin.on{color:var(--ha-on);border-color:var(--ha-on)}
.ha-tile.dead{opacity:.45}
.ha-form{max-width:560px;margin-top:10px;display:grid;gap:10px}
.ha-form input{background:rgba(8,14,26,.8);border:1px solid rgba(138,160,189,.4);color:#fff;border-radius:10px;padding:12px;font-size:16px;direction:ltr}
.ha-msg{color:#ffd28a;min-height:1.2em;margin:8px 0}.ha-msg.ok{color:var(--ha-cool)}
.ha-how{max-width:640px;margin-top:18px;color:var(--ha-mute);font-size:14px;line-height:1.55}
.ha-how summary{cursor:pointer;color:#cdefff;font-weight:700}
.ha-how pre{direction:ltr;text-align:left;background:rgba(8,14,26,.9);border:1px solid var(--ha-line2);border-radius:8px;padding:10px;color:#cdefff;overflow:auto;font-size:13px}
.ha-empty{color:var(--ha-mute);margin-top:24px}
.ha-row{display:flex;gap:12px;overflow-x:auto;padding:4px 2px 10px;scrollbar-width:none}
.ha-row::-webkit-scrollbar{display:none}
.ha-mini{--glow:var(--ha-off);flex:0 0 auto;width:132px;height:112px;border-radius:16px;border:1px solid rgba(120,170,230,.22);color:#c9d5e6;cursor:pointer;position:relative;padding:10px;text-align:start;font:inherit;
  background:linear-gradient(var(--ha-line) 1px,transparent 1px) 0 0/16px 16px,linear-gradient(90deg,var(--ha-line) 1px,transparent 1px) 0 0/16px 16px,linear-gradient(160deg,#16294a,#0a1424);--ha-line:rgba(120,170,230,.1);--ha-off:#5f7491}
.ha-mini .ic{width:40px;height:40px;display:block;transition:color .3s,filter .3s}.ha-mini .ic svg{width:100%;height:100%}
.ha-mini b{position:absolute;bottom:26px;inset-inline:10px;font-size:13px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ha-mini small{position:absolute;bottom:9px;inset-inline:10px;font:700 12px ui-monospace,Menlo,monospace;color:var(--glow);direction:ltr;text-align:start;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[dir=rtl] .ha-mini small{text-align:right}
.ha-mini.on{border-color:var(--glow);box-shadow:0 0 18px -6px var(--glow)}.ha-mini.on .ic{color:var(--glow);filter:drop-shadow(0 0 6px var(--glow))}
@media (prefers-reduced-motion:reduce){.ha-tile.on .ha-dev .spin{animation:none}}
`;
  function style() {
    if (document.getElementById('ha-css')) return;
    const s = el('style'); s.id = 'ha-css'; s.textContent = CSS; document.head.append(s);
  }
  const GLOW = {light: '#ffb547', switch: '#ffb547', fan: '#43d3ff', input_boolean: '#ffb547', water_heater: '#ff6b4a', climate: '#43d3ff', cover: '#7cf0b5', lock: '#7cf0b5',
    media_player: '#b48cff', vacuum: '#43d3ff', scene: '#ffd447', script: '#ffd447', automation: '#43d3ff', sensor: '#43d3ff', binary_sensor: '#ff6b4a', weather: '#43d3ff', person: '#7cf0b5', camera: '#b48cff'};
  const glowOf = (v) => (v.domain === 'climate' && /heat/.test(v.state) ? '#ff6b4a' : GLOW[v.domain] || '#43d3ff');
  // sensors and climate always "glow" (they show a live value), the rest only when on
  const lit = (v) => !v.dead && (v.on || v.domain === 'sensor' || v.domain === 'climate' || v.domain === 'weather');

  async function press(v, after) {
    const a = action(v);
    if (!a) return;
    if (a[0] === 'lock' && a[1] === 'unlock') {
      const ok = TN.confirm ? await TN.confirm({title: t('ha_unlock_q', v.name), ok: t('ha_open')}) : true;
      if (!ok) return;
    }
    try { await ha().call(a[0], a[1], a[2]); if (TN.toast && (v.act === 'scene')) TN.toast(t('ha_done'), {kind: 'ok'}); }
    catch (e) { if (TN.toast) TN.toast(t('ha_fail') + ': ' + errText(e), {kind: 'error'}); }
    setTimeout(after, 600);
  }
  function tile(v, redraw) {
    const b = el('div', 'ha-tile' + (lit(v) ? ' on' : '') + (v.dead ? ' dead' : ''));
    b.setAttribute('role', action(v) ? 'button' : 'group');
    b.tabIndex = 0;
    b.setAttribute('data-key', 'ha:' + v.id);
    b.style.setProperty('--glow', glowOf(v));
    const lab = el('div', 'lab');
    lab.append(el('b', '', v.name), el('span', '', v.sub ? (v.unit ? v.unit + ' · ' : '') + v.sub : v.id));
    const stage = el('div', 'ha-stage');
    const plat = el('div', 'ha-plat'), dev = el('div', 'ha-dev');
    dev.innerHTML = svg(v.glyph);
    stage.append(plat, dev);
    const badge = el('div', 'ha-badge');
    badge.textContent = valueText(v);
    if (v.unit) badge.append(el('small', '', v.unit));
    badge.title = v.value + (v.unit ? ' ' + v.unit : '');
    const isPin = pins().indexOf(v.id) >= 0;
    const pin = el('button', 'ha-pin' + (isPin ? ' on' : ''), isPin ? '★' : '☆');
    pin.type = 'button';
    pin.setAttribute('aria-label', isPin ? t('ha_unpin') : t('ha_pin'));
    pin.onclick = (e) => {
      e.stopPropagation();
      const p = pins().filter((x) => x !== v.id);
      if (!isPin) p.unshift(v.id);
      S.set('ha_pins', p.slice(0, 24).join(','));
      if (!isPin && TN.toast) TN.toast(t('ha_pinned'), {kind: 'ok'});
      redraw();
    };
    b.append(lab, el('div', 'ha-call'), badge, stage, pin);
    b.setAttribute('aria-label', v.name + ': ' + valueText(v) + (v.unit ? ' ' + v.unit : ''));
    const go = () => press(v, redraw);
    if (action(v)) { b.onclick = go; b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }; }
    return b;
  }

  // 11.5: user name + password only. The address is found by itself (remembered, then Tailscale / home names);
  // the "Advanced: address" field is the only fallback. The password is sent once and never kept.
  function setupForm(box, after) {
    const msg = el('p', 'ha-msg'); msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite');
    const f = el('form', 'ha-form');
    const field = (type, label, ac) => { const i = el('input'); i.type = type; i.autocomplete = ac; i.setAttribute('aria-label', label); return i; };
    const u = field('text', t('ha_user'), 'username'); u.value = sget('ha_user'); u.autocapitalize = 'none'; u.spellcheck = false;
    const p = field('password', t('ha_pass'), 'current-password');
    const code = field('text', t('ha_mfa'), 'one-time-code'); code.inputMode = 'numeric';
    const codeLab = el('label', 'hint', t('ha_mfa'));
    code.hidden = true; codeLab.hidden = true;
    const adv = el('details', 'ha-how'), addr = field('url', t('ha_addr'), 'off');
    addr.placeholder = 'http://100.x.x.x:8123'; addr.value = sget('ha_url');
    adv.append(el('summary', '', t('ha_adv')), el('label', 'hint', t('ha_addr')), addr);
    const go = el('button', 'btn', t('ha_signin')); go.type = 'submit';
    f.noValidate = true;
    f.append(el('label', 'hint', t('ha_user')), u, el('label', 'hint', t('ha_pass')), p, codeLab, code, go, el('p', 'hint', t('ha_pass_note')));
    let base = '', flowId = '';
    const say = (k, ok) => { msg.className = 'ha-msg' + (ok ? ' ok' : ''); msg.textContent = k; };
    const done = async (step, user, pass) => {
      const tk = await fromCode(base, step.code, xf());
      S.set('ha_url', base); S.set('ha_user', user); S.set('ha_refresh_token', tk.refresh); S.set('ha_access_token', tk.access);
      S.set('ha_access_exp', String(tk.exp)); S.set('ha_token', '');
      say(t('ha_ok'), true);
      // a second code for the full interface: its own page signs in with it once and keeps its own pass
      let uiCode = '';
      if (pass) { try { const s2 = await login(base, user, pass, xf()); if (s2.code) uiCode = s2.code; } catch (e) { /* the page asks itself */ } }
      after(uiCode);
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const xt = xf(), user = u.value.trim(), pass = p.value;
      go.disabled = true;
      try {
        if (flowId) {                                           // the two-step code
          const st = await mfaStep(base, flowId, code.value, xt);
          p.value = '';
          await done(st, user, '');
          return;
        }
        if (!user) { say(t('ha_e_login')); u.focus(); return; }
        if (!pass) { p.focus(); return; }
        say(t('ha_find'));
        const typed = normUrl(addr.value);
        base = typed && typed !== normUrl(sget('ha_url')) ? await discover(variants(typed), xt, 6000) : '';
        const tried = [];
        if (!base) {
          const pcs = await pcServers(), found = await pcFind(pcs, null, relayUrl());
          base = await discover(candidates(typed || sget('ha_url'), [sget('subs_server_url'), sget('pc_server_url'), sget('helper')].concat(pcs.map((x) => x.url)), found), xt, 6000, tried);
          if (!base) tried.pcFound = found;
        }
        if (!base) {
          const relayDown = relayUrl() && tried.length && tried.every((x) => x.r === 'net') && !(tried.pcFound || []).length;
          say(relayDown ? t('ha_e_relay') : errText(relayUrl() ? null : {code: 'web'})); adv.open = true; addr.focus();
          if (tried.length) msg.append(triedList(tried));
          if (!relayUrl() && typed && !msg.nextSibling) msg.after(TN.button('btn ghost', t('ha_openui'), () => { S.set('ha_url', typed); openUi(''); }));
          return;
        }
        say(t('ha_found', base));
        const st = await login(base, user, pass, xt);
        if (st.mfa) { flowId = st.mfa; codeLab.hidden = false; code.hidden = false; say(t('ha_mfa')); code.focus(); return; }
        await done(st, user, pass);
      } catch (er) {
        if (er && er.code === 'bad_code') { say(errText(er)); code.value = ''; code.focus(); }
        else { flowId = ''; codeLab.hidden = true; code.hidden = true; say(errText(er)); if (er && er.code === 'bad_login') { p.value = ''; p.focus(); } }
        if (!relayUrl() && normUrl(addr.value || sget('ha_url')) && (!er || er.code === 'network') && !msg.nextSibling) {
          const b = TN.button('btn ghost', t('ha_openui'), () => { S.set('ha_url', normUrl(addr.value || sget('ha_url'))); openUi(''); });
          msg.after(b);
        }
      } finally { go.disabled = false; }
    };
    box.append(f, msg, adv);
    setTimeout(() => { try { (u.value ? p : u).focus(); } catch (e) { /* none */ } }, 0);
  }

  let timer = 0;
  // the PC server(s) to ask /ha/find: the address the viewer typed, else the one the helper knows (subs.js lookup)
  async function pcServers() {
    const out = [], add = (url, token) => { url = str(url).replace(/\/+$/, ''); if (/^https?:\/\//i.test(url) && !out.some((x) => x.url === url)) out.push({url, token: str(token)}); };
    add(sget('subs_server_url'), '');
    try { const L = root.TNSubs && root.TNSubs._internal && root.TNSubs._internal.subsrv; const s = L && await L.lookup(false); if (s) add(s.url, s.token); } catch (e) { /* none */ }
    if (!relayUrl() && /^(localhost|127\.0\.0\.1)$/.test(str(root.location && root.location.hostname))) add('http://127.0.0.1:8765', '');
    return out;
  }
  // what was tried, collapsed, so the owner sees why nothing was found
  function triedList(tried) {
    const d = el('details', 'ha_tried'), s = el('summary', '', t('ha_tried') + ' (' + tried.length + ')');
    d.append(s);
    const pc = tried.pcFound || [];
    if (pc.length) d.append(el('div', '', t('ha_tried_pc', pc.join(', '))));
    for (const x of tried) d.append(el('div', '', x.url + ' - ' + (x.r === 'no' ? t('ha_tried_no') : t('ha_tried_net'))));
    return d;
  }
  async function pageHa(arg, ctx) {
    style();
    TN.page('ha', t('ha_title'));
    const view = TN.view();
    const wrap = el('div', 'ha');
    const head = el('div', 'ha-head'), h = el('div');
    h.append(el('h1', '', t('ha_title')), el('small', '', t('ha_sub')));
    const acts = el('div', 'ha-acts');
    head.append(h, acts);
    const body = el('div');
    wrap.append(head, body);
    view.append(wrap);
    const live = () => ctx.current() && wrap.isConnected;
    if (arg === 'setup' || !ready()) {
      h.firstChild.textContent = t('ha_setup');
      setupForm(body, (uiCode) => { TN.go('#/ha'); if (uiCode) openUi(uiCode); });
      if (ready()) acts.append(TN.button('btn ghost', t('ha_forget'), () => { ['ha_url', 'ha_token', 'ha_pins', 'ha_refresh_token', 'ha_access_token', 'ha_access_exp'].forEach((x) => S.set(x, '')); TN.go('#/ha'); }));
      return;
    }
    const openB = TN.button('btn', t('ha_openui'), () => openUi(''));
    acts.append(openB, TN.button('btn ghost', t('ha_refresh'), () => draw()), TN.button('btn ghost', t('ha_change'), () => TN.go('#/ha/setup')));
    const msg = el('p', 'ha-msg'); msg.setAttribute('role', 'status');
    body.append(msg);
    const grid = el('div');
    body.append(grid);
    let keyNow = '';
    async function draw() {
      if (!live()) { clearInterval(timer); return; }
      let list;
      try { list = pick(await ha().states()); }
      catch (e) { if (!live()) return; msg.textContent = errText(e); return; }
      if (!live()) return;
      msg.textContent = '';
      const focusKey = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-key');
      const sig = JSON.stringify(list.map((v) => [v.id, v.state, v.value]));
      if (sig === keyNow && !draw.force) return;
      keyNow = sig; draw.force = false;
      grid.innerHTML = '';
      if (!list.length) { grid.append(el('p', 'ha-empty', t('ha_empty'))); return; }
      for (const [g, items] of groups(list)) {
        grid.append(el('h2', 'ha-g', t('ha_g_' + g)));
        const box = el('div', 'ha-grid');
        items.forEach((v) => box.append(tile(v, () => { draw.force = true; draw(); })));
        grid.append(box);
      }
      if (focusKey) { const f = grid.querySelector('[data-key="' + focusKey.replace(/"/g, '') + '"]'); if (f) f.focus({preventScroll: true}); }
    }
    draw.force = true;
    msg.textContent = t('ha_wait');
    await draw();
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) draw(); }, 8000);
  }
  TN.registerPage('ha', pageHa);

  // the Home row: the pinned devices (none pinned: the first lights / switches), tap = toggle
  async function homeRow(rootEl, rowFn) {
    if (!ready()) return;
    style();
    rowFn(t('ha_title'), {into: rootEl, more: '#/ha', load: async (sc) => {
      const list = pick(await ha().states());
      const p = pins();
      let mine = p.length ? p.map((id) => list.find((v) => v.id === id)).filter(Boolean) : list.filter((v) => v.act === 'toggle' && v.domain !== 'automation').slice(0, 10);
      if (!mine.length) mine = list.slice(0, 10);
      const strip = el('div', 'ha-row');
      const paint = (b, v) => {
        b.className = 'ha-mini' + (lit(v) ? ' on' : '');
        b.style.setProperty('--glow', glowOf(v));
        b.innerHTML = '<span class="ic">' + svg(v.glyph) + '</span>';
        b.append(el('b', '', v.name), el('small', '', valueText(v) + (v.unit ? ' ' + v.unit : '')));
        b.setAttribute('aria-label', v.name + ': ' + valueText(v));
      };
      mine.forEach((v) => {
        const b = el('button', 'ha-mini card');
        b.type = 'button';
        b.setAttribute('data-key', 'hah:' + v.id);
        paint(b, v);
        b.onclick = () => press(v, async () => { try { const nv = pick(await ha().states()).find((x) => x.id === v.id); if (nv) { v = nv; paint(b, nv); } } catch (e) { /* stays */ } });
        sc.append(b);
      });
    }, shape: 'wide'});
  }
  core.homeRow = homeRow;
})(typeof self !== 'undefined' ? self : globalThis);
