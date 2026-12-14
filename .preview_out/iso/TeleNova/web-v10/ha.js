// 11.0: Home Assistant - the viewer's smart home inside BN Stream (#/ha) and a "Smart home" row on Home.
// The page speaks to Home Assistant's own REST API (https://developers.home-assistant.io/docs/api/rest/) with the
// viewer's long-lived access token: GET /api/states, POST /api/services/<domain>/<service>. Nothing goes through any
// other server. The address and the token are kept on this device only (settings ha_url / ha_token, never synced).
// The browser needs Home Assistant to answer over https (Nabu Casa or a reverse proxy) and to allow this site in
// http: cors_allowed_origins (configuration.yaml); the page says so when the connection fails.
// Look (owner's pictures, 14/12): a dark navy blueprint grid, every device a line drawing standing on a glowing
// isometric platform, its value in a neon badge at the end of a thin callout line, name + unit + entity on the side.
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
  // "https://home.example.org:8123/lovelace/0" -> "https://home.example.org:8123"; '' = not an https address
  function normUrl(u) {
    let s = str(u).trim();
    if (!s) return '';
    if (!/^[a-z]+:\/\//i.test(s)) s = 'https://' + s;
    let x;
    try { x = new URL(s); } catch (e) { return ''; }
    if (x.protocol !== 'https:' || x.username || x.password || !x.hostname) return '';
    return x.origin;
  }
  const tokenOk = (t) => /^[A-Za-z0-9._-]{30,600}$/.test(str(t).trim());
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
  function client(url, token, fetchFn) {
    const base = normUrl(url), f = fetchFn || (typeof fetch === 'function' ? fetch.bind(root) : null);
    const req = async (path, opt) => {
      if (!base || !tokenOk(token) || !f) throw Object.assign(new Error('setup'), {code: 'setup'});
      let r;
      try {
        r = await f(base + path, Object.assign({headers: {Authorization: 'Bearer ' + str(token).trim(), 'Content-Type': 'application/json'}, cache: 'no-store'}, opt || {}));
      } catch (e) { throw Object.assign(new Error('network'), {code: 'network'}); }      // offline, no CORS, not https
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error('token'), {code: 'token'});
      if (!r.ok) throw Object.assign(new Error('http ' + r.status), {code: 'http', status: r.status});
      return r.json();
    };
    return {
      ping: () => req('/api/'),
      states: () => req('/api/states'),
      call: (domain, service, data) => req('/api/services/' + encodeURIComponent(domain) + '/' + encodeURIComponent(service), {method: 'POST', body: JSON.stringify(data || {})}),
    };
  }
  const core = {DOMAINS, GROUPS, normUrl, tokenOk, view, pick, groups, action, client, domainOf};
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
    ha_unlock_q: ['לפתוח את המנעול "%s"?', 'Unlock "%s"?', 'Открыть замок «%s»?'],
  };
  const texts = (i) => Object.keys(T).reduce((o, k) => { o[k] = T[k][i]; return o; }, {});
  TN.i18n.add({he: texts(0), en: texts(1), ru: texts(2)});
  const t = TN.t, S = TN.settings;
  const sget = (k) => str(S.get(k, '')).trim();
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const ha = () => client(sget('ha_url'), sget('ha_token'));
  const ready = () => !!(normUrl(sget('ha_url')) && tokenOk(sget('ha_token')));
  const pins = () => sget('ha_pins').split(',').filter(Boolean);
  const errText = (e) => (e && e.code === 'token' ? t('ha_e_token') : e && e.code === 'http' ? t('ha_e_http', e.status) : t('ha_e_network'));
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

  function setupForm(box, after) {
    const msg = el('p', 'ha-msg'); msg.setAttribute('role', 'status');
    const f = el('form', 'ha-form');
    const u = el('input'); u.type = 'url'; u.placeholder = 'https://xxxx.ui.nabu.casa'; u.value = sget('ha_url'); u.autocomplete = 'off'; u.setAttribute('aria-label', t('ha_url'));
    const k = el('input'); k.type = 'password'; k.placeholder = sget('ha_token') ? t('ha_kept') : t('ha_token'); k.autocomplete = 'off'; k.setAttribute('aria-label', t('ha_token'));
    const go = el('button', 'btn', t('ha_connect')); go.type = 'submit';
    f.noValidate = true;
    f.append(el('label', 'hint', t('ha_url')), u, el('label', 'hint', t('ha_token')), k, go);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const url = normUrl(u.value), tok = k.value.trim() || (url === normUrl(sget('ha_url')) ? sget('ha_token') : '');
      if (!url) { msg.textContent = t('ha_bad_url'); u.focus(); return; }
      if (!tokenOk(tok)) { msg.textContent = t('ha_bad_token'); k.focus(); return; }
      msg.className = 'ha-msg'; msg.textContent = t('ha_wait'); go.disabled = true;
      try { await client(url, tok).ping(); } catch (er) { msg.textContent = errText(er); go.disabled = false; return; }
      S.set('ha_url', url); S.set('ha_token', tok);
      msg.className = 'ha-msg ok'; msg.textContent = t('ha_ok');
      after();
    };
    const how = el('details', 'ha-how');
    const origin = (location.origin && location.origin !== 'null') ? location.origin : 'https://bennymat93.github.io';
    how.append(el('summary', '', t('ha_how')), el('p', '', '1. ' + t('ha_how_1')), el('p', '', '2. ' + t('ha_how_2')),
      el('pre', '', 'http:\n  cors_allowed_origins:\n    - ' + origin), el('p', '', '3. ' + t('ha_how_3')));
    if (!ready()) how.open = true;
    box.append(f, msg, how);
  }

  let timer = 0;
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
      setupForm(body, () => TN.go('#/ha'));
      if (ready()) acts.append(TN.button('btn ghost', t('ha_forget'), () => { ['ha_url', 'ha_token', 'ha_pins'].forEach((x) => S.set(x, '')); TN.go('#/ha'); }));
      return;
    }
    acts.append(TN.button('btn ghost', t('ha_refresh'), () => draw()), TN.button('btn ghost', t('ha_change'), () => TN.go('#/ha/setup')));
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
