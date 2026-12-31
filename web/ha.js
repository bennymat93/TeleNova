// 11.0: Home Assistant - the viewer's smart home inside BN Stream (#/ha) and a "Smart home" row on Home.
// The page speaks to Home Assistant's own REST API (https://developers.home-assistant.io/docs/api/rest/) with the
// viewer's long-lived access token: GET /api/states, POST /api/services/<domain>/<service>. Nothing goes through any
// other server. The address and the token are kept on this device only (settings ha_url / ha_token, never synced).
// The browser needs Home Assistant to answer over https (Nabu Casa or a reverse proxy) and to allow this site in
// http: cors_allowed_origins (configuration.yaml); the page says so when the connection fails.
// Look (owner's pictures, 14/12): a dark navy blueprint grid, every device a line drawing standing on a glowing
// isometric platform, its value in a neon badge at the end of a thin callout line, name + unit + entity on the side.
// 11.6.0: design upgrade - a header with the home at a glance, sections by kind (favourites first), cards in the app's
// own colours (tokens) whose line drawing glows per kind when on, controls (brightness, target temperature, cover,
// media) reachable with a remote, skeleton / empty / sign-in states. The blueprint grid stays as the header's texture.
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
  // 11.6.0: the sections in the order the page shows them (design upgrade: climate and covers next to the lights)
  const GROUPS = [['lights', ['light']], ['climate', ['climate', 'weather']], ['covers', ['cover', 'lock']], ['media', ['media_player', 'vacuum', 'camera']],
    ['power', ['switch', 'input_boolean', 'fan', 'water_heater']], ['sensors', ['sensor', 'binary_sensor', 'person']], ['scenes', ['scene', 'script', 'automation']]];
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
          const r = await f(relay.replace(/\/+$/, '') + '/p', Object.assign({}, opt, {headers: h}));
          // 11.6.0: the app relay answers an upstream redirect itself (200 + x-tn-status + {"redirect"}); that 200 made
          // probe() take any http address that redirects (e.g. a proxy sending http to https) for Home Assistant
          const rs = r && r.headers && typeof r.headers.get === 'function' ? Number(r.headers.get('x-tn-status')) || 0 : 0;
          if (rs) return {status: rs, ok: false, headers: r.headers, json: () => r.json(), clone() { return this; }};
          return r;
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
    if (!r || [403, 405, 413, 499, 502, 504].indexOf(r.status) < 0) return false;   // 11.6.0: + 499 aborted / 504 timeout (Android relay)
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
  // 11.6.0: does Home Assistant answer at the saved address (or the same host under the other scheme / port 8123)?
  // -> the address that answers, '' = none. Used before the full interface opens, so a dead address is not opened.
  const reach = (base, xf, ms) => discover(variants(base), xf, ms || 4000);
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
    if (await relayFail(r)) throw fail('network');          // 11.6.0: the app relay's own 403 / 502 is not "banned" / "error 502"
    if (r.status === 429 || r.status === 403) throw fail('banned');
    if (!r.ok) throw fail('http', {status: r.status});
    return r.json();
  }
  // 11.6.0: the module ids of the "select_mfa_module" form. Home Assistant (voluptuous_serialize of vol.In(dict)) sends
  // options as [[id, label], ...]; Object.keys of that list gave '0', '1' and the step failed for every such account
  function mfaModules(schema) {
    const f = (Array.isArray(schema) ? schema : []).filter((x) => x && x.options)[0];
    const o = f ? f.options : null;
    if (Array.isArray(o)) return o.map((x) => str(Array.isArray(x) ? x[0] : x)).filter(Boolean);
    return o && typeof o === 'object' ? Object.keys(o) : [];
  }
  // a flow answer -> {code} | {mfa: flowId} | throws
  function flowStep(j) {
    if (j && j.type === 'create_entry' && j.result) return {code: str(j.result)};
    if (j && j.type === 'form' && j.errors && j.errors.base) throw fail(j.errors.base === 'invalid_code' ? 'bad_code' : 'bad_login', {flowId: j.flow_id});
    if (j && j.type === 'form' && j.step_id === 'mfa') return {mfa: str(j.flow_id)};
    if (j && j.type === 'form' && j.step_id === 'select_mfa_module') return {select: str(j.flow_id), modules: mfaModules(j.data_schema)};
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
    if (await relayFail(r)) throw fail('network');          // 11.6.0: not reached (relay's own answer), keep the refresh token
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
    // 11.6.0: the extra facts the richer tiles show and their controls need (brightness, target temperature, cover
    // position, media title, supported features)
    const light = domain === 'light', heat = domain === 'climate' || domain === 'water_heater';
    const modes = Array.isArray(a.supported_color_modes) ? a.supported_color_modes : [];
    const tu = str(a.temperature_unit) || (heat ? '°C' : '');
    return {id, domain, name: str(a.friendly_name) || id, on, state: st, value, unit, sub: str(a.device_class), act: d.act, glyph: d.glyph,
            dead: st === 'unavailable' || st === 'unknown',
            bri: light ? (st === 'on' ? (num(a.brightness) != null ? Math.round(num(a.brightness) / 2.55) : null) : 0) : null,
            dim: light && (num(a.brightness) != null || modes.some((m) => m && m !== 'onoff') || !!(Number(a.supported_features) & 1)),
            cur: heat ? num(a.current_temperature) : null, tgt: heat ? num(a.temperature) : null, tunit: tu,
            step: num(a.target_temp_step) || (/F/.test(tu) ? 1 : 0.5), tmin: num(a.min_temp), tmax: num(a.max_temp),
            mode: domain === 'climate' ? str(a.hvac_action) : '', pos: domain === 'cover' ? num(a.current_position) : null,
            feat: Number(a.supported_features) || 0, hasFeat: a.supported_features != null,
            title: str(a.media_title), artist: str(a.media_artist || a.media_series_title || a.app_name),
            hum: domain === 'weather' ? num(a.humidity) : null};
  }
  // 11.6.0: a number from a Home Assistant attribute or state, null when it is not one
  function num(x) { if (x == null || x === '' || typeof x === 'boolean') return null; const n = Number(x); return isFinite(n) ? n : null; }
  // 11.6.0: the drawing of a device, by its device class where one fits better than the domain's
  function glyphOf(v) {
    const dc = v.sub;
    if (v.domain === 'switch' && dc === 'outlet') return 'plug';
    if (v.domain === 'binary_sensor') {
      if (/^(door|garage_door|opening)$/.test(dc)) return 'door';
      if (dc === 'window') return 'window';
      if (/^(motion|occupancy|presence)$/.test(dc)) return 'motion';
      if (dc === 'moisture') return 'drop';
    }
    if (v.domain === 'sensor') {
      if (dc === 'temperature') return 'thermo';
      if (dc === 'humidity' || dc === 'moisture') return 'drop';
      if (/^(power|energy|current|voltage)$/.test(dc)) return 'bolt';
    }
    return v.glyph;
  }
  // 11.6.0: the controls a tile offers besides its own OK (each one a button a remote reaches):
  // a dimmable light: down / level / up; a thermostat with a target: down / temp / up; a cover: open / stop / close
  // (as its supported_features allow); a media player that is not off: prev / play / next
  function controls(v) {
    if (!v || v.dead) return [];
    const has = (bit) => !v.hasFeat || !!(v.feat & bit);
    if (v.domain === 'light' && v.dim) return ['down', 'level', 'up'];
    if (v.domain === 'climate' && v.tgt != null) return ['down', 'temp', 'up'];
    if (v.domain === 'cover') return [['open', 1], ['stop', 8], ['close', 2]].filter((x) => has(x[1])).map((x) => x[0]);
    if (v.domain === 'media_player' && v.state !== 'off' && v.state !== 'standby') {
      const out = [];
      if (has(16)) out.push('prev');
      if (has(1 | 16384)) out.push('play');
      if (has(32)) out.push('next');
      return out;
    }
    return [];
  }
  // 11.6.0: what a control sends: [domain, service, data] or null. n = the new brightness % / target temperature
  function ctlAction(v, k, n) {
    if (!v || v.dead) return null;
    const e = {entity_id: v.id};
    if (v.domain === 'light') return n > 0 ? ['light', 'turn_on', {entity_id: v.id, brightness_pct: Math.min(100, Math.round(n))}] : ['light', 'turn_off', e];
    if (v.domain === 'climate') return n == null ? null : ['climate', 'set_temperature', {entity_id: v.id, temperature: n}];
    const svc = {cover: {open: 'open_cover', stop: 'stop_cover', close: 'close_cover'},
      media_player: {prev: 'media_previous_track', play: 'media_play_pause', next: 'media_next_track'}}[v.domain];
    return svc && svc[k] ? [v.domain, svc[k], e] : null;
  }
  // 11.6.0: brightness steps of 10 % (an odd value snaps to the next step); 0 = off
  function stepBri(b, dir) {
    b = Number(b) || 0;
    return dir > 0 ? Math.min(100, Math.floor(b / 10) * 10 + 10) : Math.max(0, Math.ceil(b / 10) * 10 - 10);
  }
  // 11.6.0: one step of the thermostat's own size, inside its min / max
  function stepTemp(v, from, dir) {
    const s = v.step > 0 ? v.step : 0.5, dec = (String(s).split('.')[1] || '').length;
    let x = (from != null ? from : v.tgt != null ? v.tgt : v.cur != null ? v.cur : 20) + (dir > 0 ? s : -s);
    x = Math.round(x / s) * s;
    if (v.tmin != null) x = Math.max(v.tmin, x);
    if (v.tmax != null) x = Math.min(v.tmax, x);
    return Number(x.toFixed(dec));
  }
  // 11.6.0: the home at a glance: lights / devices on, open doors / windows / covers, the main temperature and humidity
  // (a pinned sensor first). null = no device of that kind
  function summary(list, pinIds) {
    const live = (list || []).filter((v) => !v.dead), p = pinIds || [];
    const count = (ds) => { const xs = live.filter((v) => ds.indexOf(v.domain) >= 0); return xs.length ? xs.filter((v) => v.on).length : null; };
    const opens = live.filter((v) => v.domain === 'cover' || (v.domain === 'binary_sensor' && /^(door|window|garage_door|opening)$/.test(v.sub)));
    const best = (dc) => {
      const xs = live.filter((v) => v.domain === 'sensor' && v.sub === dc && num(v.state) != null);
      xs.sort((a, b) => (p.indexOf(a.id) < 0 ? 1e3 : p.indexOf(a.id)) - (p.indexOf(b.id) < 0 ? 1e3 : p.indexOf(b.id)));
      return xs[0] ? {value: xs[0].value, unit: xs[0].unit, name: xs[0].name, id: xs[0].id} : null;
    };
    let temp = best('temperature');
    if (!temp) { const c = live.filter((v) => v.domain === 'climate' && v.cur != null)[0]; if (c) temp = {value: String(c.cur), unit: c.tunit, name: c.name, id: c.id}; }
    return {lights: count(['light']), power: count(['switch', 'input_boolean', 'fan']),
      open: opens.length ? opens.filter((v) => v.domain === 'cover' ? /^(open|opening)$/.test(v.state) : v.state === 'on').length : null,
      temp, hum: best('humidity')};
  }
  // 11.6.0: the page's sections: the pinned devices first (in pin order), then by kind
  function sections(list, pinIds) {
    const fav = (pinIds || []).map((id) => list.filter((v) => v.id === id)[0]).filter(Boolean);
    return (fav.length ? [['fav', fav]] : []).concat(groups(list));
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
      // 11.6.0: Home Assistant not reached through the app relay (its own {"error": "upstream"} 502 etc.) = no answer;
      // it was shown as "Home Assistant answered with an error (502)" and a relay 403 as a refused token
      if (await relayFail(r)) throw fail('network');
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
    homeHost, tailnetOf, variants, candidates, transport, probe, discover, reach, mfaModules, pcFind, login, mfaStep, fromCode, renew, uiUrl, CLIENT_ID,
    glyphOf, controls, ctlAction, stepBri, stepTemp, summary, sections};   // 11.6.0: + the design upgrade's pure parts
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
    // 11.12.0: there is no token field since 11.5 (sign-in with user + password): the old text asked to paste a new token
    ha_e_token: ['Home Assistant דחה את הכניסה. היכנסו שוב עם שם משתמש וסיסמה.', 'Home Assistant refused the sign-in. Sign in again with your user name and password.', 'Home Assistant отклонил вход. Войдите снова с именем и паролем.'],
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
    ha_e_offnet: ['המחשב מצא את Home Assistant, אבל המכשיר הזה לא מגיע אליו: Tailscale לא מחובר כאן. פתחו את אפליקציית Tailscale, ודאו שהיא מראה Connected, ונסו שוב.', 'Your PC found Home Assistant, but this device cannot reach it: Tailscale is not connected here. Open the Tailscale app, make sure it shows Connected, and try again.', 'ПК нашёл Home Assistant, но это устройство до него не достаёт: Tailscale здесь не подключён. Откройте приложение Tailscale, убедитесь, что оно показывает Connected, и повторите.'],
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
    // 11.6.0: the saved address does not answer from this device (checked before the full interface opens)
    ha_e_unreach: ['Home Assistant לא עונה מהמכשיר הזה (%s). אם מגיעים אליו דרך Tailscale: פתחו כאן את אפליקציית Tailscale וודאו שהיא מראה Connected. אם הוא ברשת הביתית: חברו את המכשיר ל-Wi-Fi של הבית. ואז נסו שוב.', 'Home Assistant does not answer from this device (%s). If you reach it over Tailscale, open the Tailscale app here and make sure it shows Connected; if it is on the home network, connect this device to the home Wi-Fi. Then try again.', 'Home Assistant не отвечает с этого устройства (%s). Если он доступен через Tailscale, откройте здесь приложение Tailscale и убедитесь, что оно показывает Connected; если он в домашней сети, подключите устройство к домашнему Wi-Fi. Затем повторите.'],
    ha_open_anyway: ['לפתוח בכל זאת', 'Open anyway', 'Всё равно открыть'],
    // 11.6.0: the design upgrade (greeting, the home at a glance, sections, controls, empty / sign-in states)
    ha_hi_m: ['בוקר טוב', 'Good morning', 'Доброе утро'], ha_hi_a: ['צהריים טובים', 'Good afternoon', 'Добрый день'],
    ha_hi_e: ['ערב טוב', 'Good evening', 'Добрый вечер'], ha_hi_n: ['לילה טוב', 'Good night', 'Доброй ночи'],
    ha_s_lights: ['אורות דולקים: %s', 'Lights on: %s', 'Включено ламп: %s'],
    ha_s_power: ['מכשירים פועלים: %s', 'Devices on: %s', 'Включено устройств: %s'],
    ha_s_open: ['פתוחים: %s', 'Open: %s', 'Открыто: %s'], ha_s_closed: ['הכול סגור', 'All closed', 'Всё закрыто'],
    ha_temp: ['טמפרטורה', 'Temperature', 'Температура'], ha_hum: ['לחות', 'Humidity', 'Влажность'],
    ha_status_err: ['אין חיבור', 'Not connected', 'Нет подключения'],
    ha_g_fav: ['מועדפים', 'Favourites', 'Избранное'],
    ha_bri_down: ['פחות אור', 'Dimmer', 'Темнее'], ha_bri_up: ['יותר אור', 'Brighter', 'Ярче'],
    ha_t_down: ['להוריד טמפרטורה', 'Lower the temperature', 'Понизить температуру'], ha_t_up: ['להעלות טמפרטורה', 'Raise the temperature', 'Повысить температуру'],
    ha_target: ['יעד %s', 'Target %s', 'Цель %s'],
    ha_c_open: ['פתיחה', 'Open', 'Открыть'], ha_c_stop: ['עצירה', 'Stop', 'Стоп'], ha_c_close: ['סגירה', 'Close', 'Закрыть'],
    ha_m_prev: ['הקודם', 'Previous', 'Предыдущий'], ha_m_play: ['ניגון / השהיה', 'Play / pause', 'Воспроизведение / пауза'], ha_m_next: ['הבא', 'Next', 'Следующий'],
    ha_paused: ['מושהה', 'Paused', 'Пауза'], ha_idle: ['ממתין', 'Idle', 'Ожидание'], ha_detected: ['זוהה', 'Detected', 'Обнаружено'],
    ha_clear: ['אין זיהוי', 'Clear', 'Не обнаружено'], ha_cleaning: ['מנקה', 'Cleaning', 'Уборка'], ha_docked: ['בעמדה', 'Docked', 'На базе'],
    ha_heat: ['חימום', 'Heating', 'Нагрев'], ha_cool: ['קירור', 'Cooling', 'Охлаждение'], ha_auto: ['אוטומטי', 'Auto', 'Авто'],
    ha_dry: ['ייבוש', 'Drying', 'Осушение'], ha_fan: ['אוורור', 'Fan', 'Вентиляция'],
    ha_empty_tip: ['מכשירים שמוגדרים ב-Home Assistant יופיעו כאן.', 'Devices set up in Home Assistant show up here.', 'Здесь появятся устройства, настроенные в Home Assistant.'],
    ha_setup_tip: ['נכנסים עם המשתמש של Home Assistant. הכתובת נמצאת לבד.', 'Sign in with your Home Assistant user. The address is found by itself.', 'Войдите с пользователем Home Assistant. Адрес найдётся сам.'],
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
  function openUrl(url) {
    const w = root, n = w.TeleNovaNative, sh = w.TNShell, a = w.TNAndroid;
    const o = {url, title: t('ha_title'), service: 'ha'};
    const tab = () => { try { w.open(url, '_blank', 'noopener'); } catch (e) { location.href = url; } };
    try {
      if (n && typeof n.official === 'function') {
        // 11.10.0: the iOS / Mac app answers false for an address it refuses; nothing opened then
        const r = n.official(o);
        if (r && typeof r.then === 'function') r.then((ok) => { if (ok === false) tab(); }, () => {});
        return;
      }
      if (sh && typeof sh.official === 'function') { sh.official(o); return; }
      if (sh && sh.android === true && a && typeof a.postMessage === 'function') { a.postMessage(JSON.stringify({op: 'official', url, title: o.title, service: 'ha'})); return; }
    } catch (e) { /* the tab below */ }
    tab();
  }
  // 11.6.0: in the apps the saved address is probed first (through the app relay, as at sign-in). It was opened
  // unchecked: off the tailnet the view showed Home Assistant's own cached page "Unable to connect to Home Assistant.
  // Retrying". When it does not answer, onDead(base) tells the page and nothing opens (force = open anyway). When the
  // same host answers under the other scheme / port (http <-> https) that address is kept. Right after a sign-in (code)
  // the address has just answered. The plain web cannot probe (CORS / mixed content) and must open within the tap
  // (pop-up blockers): it opens at once, with no await before it. -> true = opened.
  async function openUi(code, onDead, force) {
    let base = normUrl(sget('ha_url'));
    if (!base) { TN.go('#/ha/setup'); return false; }
    if (relayUrl() && !code && !force) {
      const hit = await reach(base, xf(), 4000);
      if (!hit) { if (onDead) onDead(base); return false; }
      if (hit !== base) { if (normUrl(sget('ha_url')) === base) S.set('ha_url', hit); base = hit; }
    }
    openUrl(uiUrl(base, code));
    return true;
  }
  core.openUi = openUi;
  const pins = () => sget('ha_pins').split(',').filter(Boolean);
  const ERR = {token: 'ha_e_token', bad_login: 'ha_e_login', bad_code: 'ha_e_code', banned: 'ha_e_banned', flow: 'ha_e_flow', abort: 'ha_e_flow', expired: 'ha_e_expired'};
  const errText = (e) => (e && e.code === 'http' ? t('ha_e_http', e.status) : e && ERR[e.code] ? t(ERR[e.code]) : relayUrl() ? t('ha_notfound') : t('ha_e_web'));
  const STATE_TX = {on: 'ha_on', off: 'ha_off', open: 'ha_open', closed: 'ha_closed', locked: 'ha_locked', unlocked: 'ha_unlocked', home: 'ha_home', not_home: 'ha_away',
    playing: 'ha_playing', unavailable: 'ha_na', unknown: 'ha_na',
    paused: 'ha_paused', idle: 'ha_idle', cleaning: 'ha_cleaning', docked: 'ha_docked', opening: 'ha_open', closing: 'ha_closed'};   // 11.6.0: + the usual media / vacuum / cover words
  // 11.6.0: the words of a state ("not_home" -> Away, an unknown word stays as Home Assistant sends it, without "_")
  const stateWord = (s) => (STATE_TX[s] ? t(STATE_TX[s]) : str(s).replace(/_/g, ' '));
  const HVAC = {heat: 'ha_heat', heating: 'ha_heat', cool: 'ha_cool', cooling: 'ha_cool', heat_cool: 'ha_auto', auto: 'ha_auto', dry: 'ha_dry', drying: 'ha_dry',
    fan_only: 'ha_fan', fan: 'ha_fan', off: 'ha_off', idle: 'ha_idle'};
  // 11.12.0: a plain number in the app's language ("21,5" in Russian; it showed Home Assistant's "21.5" everywhere).
  // Only a bare decimal number changes, with no thousands grouping (a year, a code or a count of steps stays as it is)
  const nf = (x) => {
    const s = str(x);
    if (!/^-?\d+(\.\d+)?$/.test(s)) return s;
    try { return Number(s).toLocaleString(TN.locale ? TN.locale() : undefined, {useGrouping: false, maximumFractionDigits: 3}); } catch (e) { return s; }
  };
  const fmtT = (n) => nf(String(Math.round(Number(n) * 10) / 10));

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
    // 11.6.0: drawings by device class (an outlet, a door / window / motion sensor, temperature, humidity, power)
    plug: '<path d="M24 8v12M40 8v12"/><path d="M16 20h32v10a16 16 0 0 1-32 0z"/><path d="M32 46v12"/>',
    door: '<path d="M16 58V8h32v50"/><path d="M10 58h44"/><circle cx="40" cy="34" r="2.5" class="fill"/>',
    window: '<rect x="12" y="8" width="40" height="48" rx="3"/><path d="M32 8v48M12 32h40"/>',
    motion: '<circle cx="37" cy="10" r="5"/><path d="M31 22l-9 9M31 22l8 7 9 2M31 22l-3 17 9 9 2 11M28 39l-8 7-6 11"/>',
    thermo: '<path d="M26 12a6 6 0 0 1 12 0v26a12 12 0 1 1-12 0z"/><path d="M32 24v22"/><circle cx="32" cy="46" r="5" class="fill"/>',
    drop: '<path d="M32 6c10 13 18 23 18 33a18 18 0 0 1-36 0c0-10 8-20 18-33z"/><path d="M24 40a8 8 0 0 0 8 8"/>',
    bolt: '<path d="M36 4L14 36h16l-4 24 22-32H32z"/>',
  };
  // 11.6.0: stroke 4 (was 2.4): the drawings now sit in a 42 px chip, where 2.4 drew a 1 px hairline
  const svg = (g) => '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (P[g] || P.sensor) + '</svg>';
  // 11.6.0: the page's own small icons (24 x 24): actions, controls, the summary line
  const U = {
    star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
    minus: '<path d="M6 12h12"/>', plus: '<path d="M12 6v12M6 12h12"/>',
    up: '<path d="M6 15l6-6 6 6"/>', down: '<path d="M6 9l6 6 6-6"/>', stop: '<rect x="7" y="7" width="10" height="10" rx="1.5"/>',
    prev: '<path d="M7 6v12M18 6l-8 6 8 6z"/>', next: '<path d="M17 6v12M6 6l8 6-8 6z"/>', play: '<path d="M5 6l7 6-7 6zM15 6v12M19 6v12"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/>',
    tune: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    open: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z"/>',
    plug: '<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5"/>',
    door: '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3 21h18"/><path d="M14.5 12h.01"/>',
    thermo: '<path d="M10 4.5a2 2 0 0 1 4 0v9.3a4 4 0 1 1-4 0z"/>',
    drop: '<path d="M12 3.5c3.5 4.2 6 7.4 6 10.5a6 6 0 0 1-12 0c0-3.1 2.5-6.3 6-10.5z"/>',
    warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  };
  const ui = (g) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (U[g] || '') + '</svg>';
  // 11.6.0: the empty / signed-out picture: a house drawn in the same line art, its window lit
  const HOUSE = '<svg viewBox="0 0 120 96" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="M14 46L60 10l46 36"/><path d="M24 38v48h72V38"/><path d="M50 86V62h20v24"/><path d="M84 22V12h8v16"/>' +
    '<rect x="32" y="48" width="12" height="12" rx="2" class="lit"/><rect x="76" y="48" width="12" height="12" rx="2"/><path d="M6 86h108"/></svg>';
  const GROUP_ICON = {lights: 'light', climate: 'climate', covers: 'cover', media: 'media', power: 'switch', sensors: 'sensor', scenes: 'scene'};

  // ------------------------------------------------------------ style (inline: one module, no extra file)
  // 11.6.0: the design upgrade. Built on the app's own variables (style.css / tokens.css: --s1 --s2 --text --text2 --line
  // --accent --focus --r --sp-* --fs-* --t --ease --focus-w --ctl), so dark / light / a theme pack all paint it. The
  // colours per kind of device (the "on" glow) have no token: they are set here, with a darker ink for light themes.
  // Old engines (style.css baseline): no :has(), no inset shorthand, no flex gap (margins), grid gaps as grid-gap + gap.
  // Motion: transform / opacity only; prefers-reduced-motion (style.css) and html.reduce-motion stop it.
  const CSS = `
.ha,.ha-mini{--ha-hit:44px;--ha-chip:42px;--ha-w:228px}
html[data-shell="tablet"] .ha{--ha-w:200px}
html[data-shell="tv"] .ha,html[data-shell="tv"] .ha-mini{--ha-hit:3.75rem;--ha-chip:3.5rem;--ha-w:21rem}
html[data-shell="phone"] .ha-mini{--ha-chip:36px}
.ha-card,.ha-mini,.ha-pill{--k:var(--text3);--ki:var(--text2)}
.hk-warm{--k:var(--accent);--ki:var(--accent-text)}
.hk-power{--k:#3ddbb0;--ki:#3ddbb0}.hk-cool{--k:#43d3ff;--ki:#43d3ff}.hk-heat{--k:#ff8a3d;--ki:#ff8a3d}
.hk-green{--k:var(--ok);--ki:var(--ok)}.hk-purple{--k:#b48cff;--ki:#b48cff}.hk-gold{--k:#ffd447;--ki:#ffd447}.hk-alert{--k:var(--danger);--ki:var(--danger)}
:root[data-theme="light"] .hk-power{--ki:#00775a}:root[data-theme="light"] .hk-cool{--ki:#00708f}:root[data-theme="light"] .hk-heat{--ki:#a84400}
:root[data-theme="light"] .hk-purple{--ki:#6b3fc2}:root[data-theme="light"] .hk-gold{--ki:#7a5f00}
@media (prefers-color-scheme:light){:root:not([data-theme="dark"]) .hk-power{--ki:#00775a}:root:not([data-theme="dark"]) .hk-cool{--ki:#00708f}
  :root:not([data-theme="dark"]) .hk-heat{--ki:#a84400}:root:not([data-theme="dark"]) .hk-purple{--ki:#6b3fc2}:root:not([data-theme="dark"]) .hk-gold{--ki:#7a5f00}}
.ha{position:relative;padding-bottom:var(--sp-7)}
.ha svg{display:block}
/* the header: the home at a glance */
.ha-hero{position:relative;overflow:hidden;display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;
  margin:var(--sp-2) 0 var(--sp-4);padding:var(--sp-5);border-radius:var(--r-l);background:var(--s1)}
.ha-hero:before{content:"";position:absolute;top:0;right:0;bottom:0;left:0;pointer-events:none;opacity:.35;
  background:linear-gradient(var(--line) 1px,transparent 1px) 0 0/24px 24px,linear-gradient(90deg,var(--line) 1px,transparent 1px) 0 0/24px 24px}
html.lite .ha-hero:before{display:none}
.ha-hero>*{position:relative}
.ha-ht{flex:1 1 18em;min-width:0}
.ha-hi{display:block;margin:0;font-size:var(--fs-5);font-weight:700;line-height:1.2;color:var(--text)}
.ha-conn{display:flex;align-items:center;margin-top:var(--sp-1);color:var(--text2);font-size:var(--fs-2)}
.ha-dot{flex:none;width:.6em;height:.6em;border-radius:50%;background:var(--text3);margin-inline-end:.5em}
.ha-conn.ok .ha-dot{background:var(--ok)}
.ha-conn.err .ha-dot{background:var(--danger)}
.ha-conn.wait .ha-dot{background:var(--accent);animation:hapulse 1.2s ease-in-out infinite}
.ha-sum{display:flex;flex-wrap:wrap;margin-top:var(--sp-3)}
.ha-pill{display:inline-flex;align-items:center;margin:var(--sp-2) var(--sp-2) 0 0;padding:.3em .85em .3em .65em;border-radius:var(--r-pill,999px);background:var(--s2);color:var(--text);font-size:var(--fs-2);font-weight:500;white-space:nowrap;unicode-bidi:isolate}
[dir=rtl] .ha-pill{margin:var(--sp-2) 0 0 var(--sp-2);padding:.3em .65em .3em .85em}
.ha-pill svg{width:1.15em;height:1.15em;margin-inline-end:.4em;color:var(--text3)}
.ha-pill.on svg{color:var(--ki)}
.ha-acts{display:flex;flex-wrap:wrap;align-items:center}
.ha-hero .ha-acts{flex:none;margin-top:var(--sp-3)}
.ha-acts>*+*{margin-inline-start:var(--sp-2)}
.ha-ib{display:inline-flex;align-items:center;justify-content:center;min-width:var(--ha-hit);min-height:var(--ha-hit);padding:0 1em;border:0;border-radius:var(--r-pill,999px);
  background:var(--s2);color:var(--text);font:inherit;font-size:var(--fs-2);font-weight:600;cursor:pointer;transition:transform var(--t-fast) var(--ease)}
.ha-ib svg{flex:none;width:1.35em;height:1.35em}
.ha-ib span{margin-inline-start:.5em;white-space:nowrap}
.ha-ib.pri{background:var(--accent);color:var(--on-accent)}
.ha-ib[aria-busy="true"]{opacity:.6}
.ha-ib:active{transform:scale(.95)}
html[data-shell="phone"] .ha-ib{padding:0}
html[data-shell="phone"] .ha-ib span{display:none}
/* a message (no answer, sign-in expired) with its actions */
.ha-note{display:flex;align-items:flex-start;margin:0 0 var(--sp-4);padding:var(--sp-3) var(--sp-4);border-radius:var(--r);background:var(--s1);box-shadow:inset var(--bn-kav,3px) 0 0 var(--danger)}
[dir=rtl] .ha-note{box-shadow:inset calc(-1 * var(--bn-kav,3px)) 0 0 var(--danger)}
.ha-note>svg{flex:none;width:1.5em;height:1.5em;color:var(--danger);margin-inline-end:var(--sp-3);margin-top:.1em}
.ha-nb{flex:1;min-width:0}
.ha .ha-note .ha-msg{margin:0;color:var(--text);line-height:1.45}
.ha-note .ha-acts{margin-top:var(--sp-2)}
.ha-note .ha-acts:empty{display:none}
/* sections */
.ha h2.ha-g{display:flex;align-items:center;justify-content:flex-start;margin:var(--sp-5) 0 var(--sp-3);font-size:var(--fs-3);font-weight:700;color:var(--text)}
.ha-g svg{width:1.3em;height:1.3em;margin-inline-end:.5em;color:var(--text3)}
.ha h2.ha-g small{margin-inline-start:.6em;min-width:1.7em;padding:0 .5em;border-radius:var(--r-pill,999px);background:var(--s2);color:var(--text2);font-size:var(--fs-1);font-weight:600;line-height:1.7;text-align:center}
.ha-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--ha-w),1fr));grid-gap:var(--sp-3);gap:var(--sp-3);align-items:start}
html[data-shell="phone"] .ha-grid{grid-template-columns:repeat(2,minmax(0,1fr));grid-gap:10px;gap:10px}
@media (max-width:339px){html[data-shell="phone"] .ha-grid{grid-template-columns:minmax(0,1fr)}}
html[data-shell="tv"] .ha-grid{grid-gap:1.5rem;gap:1.5rem}
html[data-shell="phone"] .ha-ctl{padding:0 8px 8px}
html[data-shell="phone"] .ha-ctl>*+*{margin-inline-start:6px}
/* a device: the tile (OK = its action), the pin, and a line of controls - side by side, never on top of each other,
   so the remote's arrows reach each one */
.ha-card{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;border-radius:var(--r);background:var(--s1);color:var(--text);
  transition:transform var(--t) var(--ease)}
.ha-card:before,.ha-card:after{content:"";position:absolute;top:0;right:0;bottom:0;left:0;border-radius:inherit;pointer-events:none;opacity:0;transition:opacity var(--t) var(--ease)}
.ha-card:before{background:var(--k)}
.ha-card:after{box-shadow:inset 0 0 0 1px var(--k)}
.ha-card.on:before{opacity:.13}
.ha-card.on:after{opacity:.55}
html:not(.lite) .ha-card.on{box-shadow:0 10px 28px -18px var(--k)}
.ha-card.dead{opacity:.5}
.ha-tile{grid-column:1;grid-row:1;position:relative;z-index:1;display:block;min-width:0;min-height:var(--ha-hit);padding:var(--sp-3);padding-inline-end:var(--sp-1);
  border-radius:var(--r);color:inherit;cursor:pointer;text-align:start;-webkit-tap-highlight-color:transparent;transition:transform var(--t-fast) var(--ease)}
.ha-tile[role="group"]{cursor:default}
.ha-tile[role="button"]:active{transform:scale(.97)}
.ha-ic{position:relative;display:flex;align-items:center;justify-content:center;width:var(--ha-chip);height:var(--ha-chip);margin-bottom:var(--sp-2);border-radius:50%;background:var(--s2);color:var(--text2)}
.ha-ic:before{content:"";position:absolute;top:0;right:0;bottom:0;left:0;border-radius:50%;background:var(--k);opacity:0;transition:opacity var(--t) var(--ease)}
.ha-ic svg{position:relative;width:60%;height:60%}
.on>.ha-tile .ha-ic,.on>.ha-ic,.live>.ha-tile .ha-ic,.live>.ha-ic{color:var(--ki)}
.on>.ha-tile .ha-ic:before,.on>.ha-ic:before{opacity:.24}
html:not(.lite) .on>.ha-tile .ha-ic,html:not(.lite) .on>.ha-ic{box-shadow:0 0 18px -3px var(--k)}
.ha-ic .fill{fill:currentColor}.ha-ic .dim{opacity:.45}
.ha-card:not(.on) .ray,.ha-mini:not(.on) .ray{opacity:0}
.on .ha-ic .spin{transform-origin:32px 32px;animation:haspin 1.6s linear infinite}
.ha-tx{display:block;min-width:0}
.ha-n{display:block;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-weight:600;line-height:1.25;overflow-wrap:anywhere;text-align:start}
.ha-big{display:block;margin-top:.15em;font-size:var(--fs-4);font-weight:700;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ha-big small{margin-inline-start:.2em;font-size:.6em;font-weight:600;color:var(--text2)}
.ha-st{display:block;margin-top:.15em;color:var(--text2);font-size:var(--fs-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:start}
.on>.ha-tile .ha-st{color:var(--text)}
.ha-pin{grid-column:2;grid-row:1;position:relative;z-index:1;display:flex;align-items:center;justify-content:center;width:var(--ha-hit);height:var(--ha-hit);margin:var(--sp-1);padding:0;
  border:0;border-radius:50%;background:transparent;color:var(--text3);cursor:pointer;transition:transform var(--t-fast) var(--ease)}
.ha-pin svg{width:48%;height:48%}
.ha-pin.on{color:var(--accent-text)}.ha-pin.on svg{fill:currentColor}
.ha-pin:active{transform:scale(.9)}
.ha-ctl{grid-column:1 / -1;grid-row:2;position:relative;z-index:1;display:flex;align-items:center;padding:0 var(--sp-3) var(--sp-3)}
.ha-ctl>*+*{margin-inline-start:var(--sp-2)}
.ha-b{flex:none;display:flex;align-items:center;justify-content:center;width:var(--ha-hit);height:var(--ha-hit);padding:0;border:0;border-radius:var(--r-s);
  background:var(--s2);color:var(--text);cursor:pointer;transition:transform var(--t-fast) var(--ease)}
.ha-b svg{width:50%;height:50%}
.ha-b:active{transform:scale(.9)}
.ha-ctl.spread .ha-b{flex:1 1 0;width:auto;min-width:0}
.ha-lv{position:relative;flex:1 1 auto;min-width:0;height:var(--ha-hit);border-radius:var(--r-s);background:var(--s2);overflow:hidden;cursor:pointer}
.ha-lv i{position:absolute;top:0;bottom:0;left:0;width:100%;background:var(--k);opacity:.5;transform-origin:0 50%;transition:transform var(--t) var(--ease)}
[dir=rtl] .ha-lv i{left:auto;right:0;transform-origin:100% 50%}
.ha-lv b{position:relative;display:flex;align-items:center;justify-content:center;height:100%;font-size:var(--fs-2);font-weight:700;unicode-bidi:isolate}
.ha-lv.t{cursor:default}
/* focus: a thick ring on what has it, and on a television the whole device comes forward */
.ha-tile:focus,.ha-pin:focus,.ha-b:focus,.ha-ib:focus,.ha-mini:focus{outline:calc(var(--focus-w) + 1px) solid var(--focus);outline-offset:2px}
html:not([data-shell="tv"]) .ha-tile:focus:not(:focus-visible),html:not([data-shell="tv"]) .ha-pin:focus:not(:focus-visible),
html:not([data-shell="tv"]) .ha-b:focus:not(:focus-visible),html:not([data-shell="tv"]) .ha-ib:focus:not(:focus-visible),html:not([data-shell="tv"]) .ha-mini:focus:not(:focus-visible){outline:none}
html[data-shell="tv"] .ha-card:focus-within{transform:scale(1.04);z-index:2}
html[data-shell="tv"] .ha-b:focus,html[data-shell="tv"] .ha-pin:focus,html[data-shell="tv"] .ha-ib:focus{transform:scale(1.1)}
html[data-shell="tv"] .ha .ha-tile:focus,html[data-shell="tv"] .ha .ha-b:focus,html[data-shell="tv"] .ha .ha-pin:focus,html[data-shell="tv"] .ha .ha-ib:focus,
html[data-shell="tv"] .row>.ha-mini:focus{outline:calc(var(--focus-w) + 2px) solid var(--focus);outline-offset:3px}
html[data-ui="v10"]:not([data-theme-pack]) .ha-tile:focus,html[data-ui="v10"]:not([data-theme-pack]) .ha-b:focus,html[data-ui="v10"]:not([data-theme-pack]) .ha-pin:focus,
html[data-ui="v10"]:not([data-theme-pack]) .ha-ib:focus,html[data-ui="v10"]:not([data-theme-pack]) .ha-mini:focus{background:var(--focus);color:var(--v-on-focus)}
html[data-ui="v10"]:not([data-theme-pack]) .ha-tile:focus .ha-st,html[data-ui="v10"]:not([data-theme-pack]) .ha-tile:focus .ha-big small,
html[data-ui="v10"]:not([data-theme-pack]) .ha-mini:focus .ha-st{color:inherit}
html[data-ui="v10"]:not([data-theme-pack]):not([data-shell="tv"]) .ha-tile:focus:not(:focus-visible),html[data-ui="v10"]:not([data-theme-pack]):not([data-shell="tv"]) .ha-pin:focus:not(:focus-visible){background:transparent;color:inherit}
html[data-ui="v10"]:not([data-theme-pack]):not([data-shell="tv"]) .ha-b:focus:not(:focus-visible),html[data-ui="v10"]:not([data-theme-pack]):not([data-shell="tv"]) .ha-ib:focus:not(:focus-visible){background:var(--s2);color:var(--text)}
html[data-ui="v10"]:not([data-theme-pack]):not([data-shell="tv"]) .ha-ib.pri:focus:not(:focus-visible){background:var(--accent);color:var(--on-accent)}
html[data-ui="v10"]:not([data-theme-pack]):not([data-shell="tv"]) .ha-mini:focus:not(:focus-visible){background:var(--s1);color:var(--text)}
html[data-input="pointer"] .ha-b:hover,html[data-input="pointer"] .ha-ib:not(.pri):hover,html[data-input="pointer"] .ha-pin:hover{background:var(--s3)}
/* loading: the shape of the tiles, breathing */
.ha-sk{min-height:7.5em;animation:hapulse 1.4s ease-in-out infinite;pointer-events:none}
.ha-sk .ha-n,.ha-sk .ha-st{height:.9em;border-radius:var(--r-xs);background:var(--s2)}
.ha-sk .ha-n{width:70%}.ha-sk .ha-st{width:45%;margin-top:.6em}
.ha-skh{width:9em;height:1.1em;margin:var(--sp-5) 0 var(--sp-3);border-radius:var(--r-xs);background:var(--s1);animation:hapulse 1.4s ease-in-out infinite}
/* empty and signed-out */
.ha-state{max-width:520px;margin:var(--sp-6) auto 0;padding:var(--sp-5);text-align:center;color:var(--text2)}
.ha-art{width:132px;margin:0 auto var(--sp-3);color:var(--text3)}
html[data-shell="tv"] .ha-art{width:11rem}
.ha-art svg{width:100%;height:auto}
.ha-art .lit{fill:var(--accent);stroke:var(--accent)}
html:not(.lite) .ha-art .lit{filter:drop-shadow(0 0 6px var(--accent))}
.ha-state h2,.ha-setup h2{display:block;margin:0 0 var(--sp-2);font-size:var(--fs-4);color:var(--text)}
.ha-state p,.ha-setup-h p{margin:0;color:var(--text2)}
.ha-setup{max-width:560px;margin:var(--sp-4) auto 0;padding:var(--sp-5);border-radius:var(--r-l);background:var(--s1)}
.ha-setup-h{text-align:center;margin-bottom:var(--sp-4)}
.ha-setup>.ha-acts{justify-content:center;margin-top:var(--sp-4)}
.ha-form{display:grid;grid-gap:10px;gap:10px}
.ha-form input{min-height:var(--ha-hit);padding:10px 12px;border:1px solid var(--line-strong);border-radius:var(--r-s);background:var(--bg);color:var(--text);font-size:16px;direction:ltr;text-align:left}
html[data-shell="tv"] .ha-form input{font-size:var(--fs-3)}
.ha-form .btn{min-height:var(--ha-hit)}
.ha-form .btn[aria-busy="true"]{opacity:.6}
.ha-form .hint{color:var(--text2);font-size:var(--fs-2)}
.ha-msg{min-height:1.2em;margin:var(--sp-2) 0;color:var(--accent-text)}.ha-msg.ok{color:var(--ok)}
.ha-how{margin-top:var(--sp-4);color:var(--text2);font-size:var(--fs-2);line-height:1.55}
.ha-how summary{cursor:pointer;color:var(--text);font-weight:600;min-height:var(--ha-hit);display:flex;align-items:center}
.ha-how input{width:100%;margin-top:6px;min-height:var(--ha-hit);padding:10px 12px;border:1px solid var(--line-strong);border-radius:var(--r-s);background:var(--bg);color:var(--text);font-size:16px;direction:ltr;text-align:left}
.ha_tried{margin-top:var(--sp-2);color:var(--text2);font-size:var(--fs-1);direction:ltr;text-align:left}
/* the Home screen's strip (the app's own row; one button per device) */
.ha-mini{position:relative;display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;min-height:calc(var(--ha-chip) + 2 * var(--sp-3));padding:var(--sp-3);
  border:0;border-radius:var(--r);background:var(--s1);color:var(--text);font:inherit;text-align:start;cursor:pointer;overflow:hidden;transition:transform var(--t) var(--ease)}
.ha-mini:before{content:"";position:absolute;top:0;right:0;bottom:0;left:0;border-radius:inherit;background:var(--k);opacity:0;pointer-events:none;transition:opacity var(--t) var(--ease)}
.ha-mini.on:before{opacity:.14}
.ha-mini .ha-ic{margin:0;margin-inline-end:var(--sp-2)}
.ha-mini .ha-tx{position:relative}
.ha-mini .ha-n{-webkit-line-clamp:1;font-size:var(--fs-2)}
.ha-mini .ha-st{font-size:var(--fs-1)}
.ha-mini .ha-big{font-size:var(--fs-3)}
.ha-mini.on .ha-st{color:var(--text)}
.ha-mini.dead{opacity:.5}
.ha-mini:active{transform:scale(.97)}
@keyframes haspin{to{transform:rotate(360deg)}}
@keyframes hapulse{50%{opacity:.55}}
@media (prefers-reduced-motion:reduce){.ha *,.ha-mini,.ha-mini *{animation:none!important;transition:none!important}}
html.reduce-motion .ha *,html.reduce-motion .ha-mini,html.reduce-motion .ha-mini *{animation:none!important;transition:none!important}
`;
  function style() {
    if (document.getElementById('ha-css')) return;
    const s = el('style'); s.id = 'ha-css'; s.textContent = CSS; document.head.append(s);
  }
  // 11.6.0: the colour family of a device (lights warm, climate cyan / orange when heating, covers green, media
  // purple, scenes gold, an open door or an unlocked lock red)
  const KIND = {light: 'warm', switch: 'power', input_boolean: 'power', fan: 'cool', cover: 'green', media_player: 'purple', vacuum: 'cool', scene: 'gold',
    script: 'gold', automation: 'cool', sensor: 'cool', binary_sensor: 'alert', weather: 'cool', person: 'green', camera: 'purple'};
  function kindOf(v) {
    if (v.domain === 'water_heater') return 'heat';
    if (v.domain === 'climate') return /^heat(ing)?$/.test(v.mode || v.state) ? 'heat' : 'cool';
    if (v.domain === 'lock') return v.state === 'locked' ? 'green' : 'alert';
    return KIND[v.domain] || 'cool';
  }
  // "on": the tile glows (the device is on / open / playing); "live": a value, only the drawing takes the colour
  const TINT = ['light', 'switch', 'input_boolean', 'fan', 'water_heater', 'climate', 'cover', 'lock', 'media_player', 'vacuum', 'automation', 'binary_sensor', 'person'];
  const tinted = (v) => !v.dead && TINT.indexOf(v.domain) >= 0 && (v.domain === 'climate' ? v.state !== 'off' : v.on);
  const LIVE = ['sensor', 'weather', 'scene', 'script', 'camera', 'lock'];
  const look = (v) => 'hk-' + kindOf(v) + (tinted(v) ? ' on' : !v.dead && LIVE.indexOf(v.domain) >= 0 ? ' live' : '') + (v.dead ? ' dead' : '');
  // 11.6.0: what a tile says: {big: a large value (sensors, climate, weather), unit, line: [text | [number]]}
  // ([x] = a number or a name that keeps its own direction inside Hebrew)
  function describe(v) {
    const sw = stateWord(v.state);
    if (v.dead) return {line: [t('ha_na')]};
    switch (v.domain) {
      case 'light': return {line: v.on && v.bri != null ? [t('ha_on'), ' · ', [v.bri + '%']] : [v.on ? t('ha_on') : t('ha_off')]};
      case 'climate': case 'water_heater': {
        const md = HVAC[v.state] ? t(HVAC[v.state]) : sw;
        const big = v.cur != null ? fmtT(v.cur) : v.tgt != null ? fmtT(v.tgt) : '';
        return {big, unit: big ? v.tunit : '', line: v.tgt != null && v.cur != null ? [md, ' · ', [t('ha_target', fmtT(v.tgt) + v.tunit)]] : [md]};
      }
      case 'cover': return {line: v.pos != null && v.state !== 'closed' ? [sw, ' · ', [v.pos + '%']] : [sw]};
      case 'media_player': return {line: v.title ? [[v.title + (v.artist ? ' · ' + v.artist : '')]] : [sw]};
      case 'sensor': return v.unit || /^-?\d/.test(v.value) ? {big: nf(v.value), unit: v.unit} : {line: [[v.value]]};   // 11.12.0: nf
      case 'weather': return {big: v.unit ? nf(v.value) : '', unit: v.unit, line: [[sw + (v.hum != null ? ' · ' + nf(v.hum) + '%' : '')]]};
      case 'binary_sensor': {
        const dc = v.sub, on = v.state === 'on';
        if (/^(door|window|garage_door|opening)$/.test(dc)) return {line: [t(on ? 'ha_open' : 'ha_closed')]};
        if (/^(motion|occupancy|presence)$/.test(dc)) return {line: [t(on ? 'ha_detected' : 'ha_clear')]};
        return {line: [t(on ? 'ha_on' : 'ha_off')]};
      }
      case 'scene': case 'script': return {line: [t('ha_run')]};
      case 'person': return {line: STATE_TX[v.state] ? [sw] : [[sw]]};
      default: return {line: [sw]};
    }
  }
  const plain = (d) => (d.big ? d.big + (d.unit ? ' ' + d.unit : '') + (d.line ? ', ' : '') : '') + (d.line || []).map((x) => (Array.isArray(x) ? x[0] : x)).join('');
  function lineEl(parts, cls) {
    const s = el('span', cls || 'ha-st');
    for (const x of parts) s.append(Array.isArray(x) ? el('bdi', '', x[0]) : x);
    return s;
  }
  // 11.6.0: the text block of a tile / a Home-strip button: name, a large value, the state line
  function tileText(v) {
    const tx = el('span', 'ha-tx'), n = el('b', 'ha-n', v.name), d = describe(v);
    n.dir = 'auto';
    tx.append(n);
    if (d.big) { const g = el('span', 'ha-big'); g.append(el('bdi', '', d.big)); if (d.unit) g.append(el('small', '', d.unit)); tx.append(g); }
    if (d.line) tx.append(lineEl(d.line));
    return {tx, label: v.name + ': ' + plain(d)};
  }

  // 11.6.0: one service call, shared by a tile's OK, the controls and the Home strip. done() runs right before the redraw
  async function run(a, v, after, done) {
    if (!a) return;
    if (a[0] === 'lock' && a[1] === 'unlock') {
      const ok = TN.confirm ? await TN.confirm({title: t('ha_unlock_q', v.name), ok: t('ha_open')}) : true;
      if (!ok) return;
    }
    try { await ha().call(a[0], a[1], a[2]); if (TN.toast && v.act === 'scene' && a[1] === 'turn_on') TN.toast(t('ha_done'), {kind: 'ok'}); }
    catch (e) {
      // 11.6.0: in the apps "no answer" is "not reachable from this device", not "not found ... type the address below"
      const why = e && e.code === 'network' && relayUrl() ? t('ha_e_unreach', normUrl(sget('ha_url'))) : errText(e);
      if (TN.toast) TN.toast(t('ha_fail') + ': ' + why, {kind: 'error'});
    }
    setTimeout(() => { if (done) done(); after(); }, 600);
  }
  const press = (v, after) => run(action(v), v, after);
  // 11.6.0: brightness / temperature steps: shown at once, sent once the presses stop (one call for five presses)
  function later(v, cx, val, a) {
    let p = cx.pend[v.id];
    if (!p || p.sent) p = cx.pend[v.id] = {val: 0, t: 0, a: null, sent: false};   // a press after the send: a new call
    p.val = val; p.a = a;
    clearTimeout(p.t);
    p.t = setTimeout(() => { p.sent = true; run(p.a, v, cx.redraw, () => { if (cx.pend[v.id] === p) delete cx.pend[v.id]; }); }, 450);
  }
  const CTL = {down: 'minus', up: 'plus', open: 'up', stop: 'stop', close: 'down', prev: 'prev', play: 'play', next: 'next'};
  const CTL_TX = {open: 'ha_c_open', stop: 'ha_c_stop', close: 'ha_c_close', prev: 'ha_m_prev', play: 'ha_m_play', next: 'ha_m_next'};
  function ctlRow(v, ids, key, cx) {
    const level = ids.indexOf('level') >= 0, temp = ids.indexOf('temp') >= 0;
    const row = el('div', 'ha-ctl' + (level || temp ? '' : ' spread'));
    const btn = (id, label, fn) => {
      const x = el('button', 'ha-b'); x.type = 'button'; x.innerHTML = ui(CTL[id]);
      x.setAttribute('aria-label', label); x.title = label; x.setAttribute('data-key', key + ':' + id);
      x.onclick = (e) => { if (e && e.stopPropagation) e.stopPropagation(); fn(); };
      return x;
    };
    if (level || temp) {
      const lv = el('span', 'ha-lv' + (temp ? ' t' : '')), bar = el('i'), n = el('b');
      lv.setAttribute('aria-hidden', 'true');
      const cur = () => (cx.pend[v.id] ? cx.pend[v.id].val : level ? v.bri || 0 : v.tgt);
      const show = (x) => {
        if (level) { bar.style.transform = 'scaleX(' + Math.max(0, Math.min(100, x)) / 100 + ')'; n.textContent = x + '%'; }
        else n.textContent = fmtT(x) + v.tunit;
      };
      const set = (x) => { if (x == null || x === cur()) return; show(x); later(v, cx, x, ctlAction(v, 'level', x)); };
      if (level) lv.append(bar);
      lv.append(n);
      show(cur());
      // a pointer / finger can also tap a point of the bar (the remote has Dimmer / Brighter)
      if (level) lv.onclick = (e) => {
        const r = lv.getBoundingClientRect && lv.getBoundingClientRect();
        if (!r || !r.width || !e || e.clientX == null) return;
        let f = (e.clientX - r.left) / r.width;
        if (document.documentElement && document.documentElement.dir === 'rtl') f = 1 - f;
        set(Math.max(0, Math.min(100, Math.round(f * 20) * 5)));
      };
      const dn = level ? () => set(stepBri(cur(), -1)) : () => set(stepTemp(v, cur(), -1));
      const up = level ? () => set(stepBri(cur(), 1)) : () => set(stepTemp(v, cur(), 1));
      row.append(btn('down', t(level ? 'ha_bri_down' : 'ha_t_down'), dn), lv, btn('up', t(level ? 'ha_bri_up' : 'ha_t_up'), up));
      return row;
    }
    for (const id of ids) row.append(btn(id, t(CTL_TX[id]), () => run(ctlAction(v, id), v, cx.redraw)));
    return row;
  }
  // 11.6.0: a device = a card holding three kinds of focusable parts side by side: the tile (OK = toggle / run / open
  // the cover ...), the pin, and the controls. Each has its own data-key, so a redraw (and the app's TV focus guard)
  // puts the focus back on the very same part. pre = 'f:' for the copy in Favourites.
  function card(v, cx, pre) {
    const key = 'ha:' + (pre || '') + v.id, act = action(v);
    const c = el('div', 'ha-card ' + look(v));
    const b = el('div', 'ha-tile');
    b.setAttribute('role', act ? 'button' : 'group');
    b.tabIndex = 0;
    b.setAttribute('data-key', key);
    const ic = el('span', 'ha-ic'); ic.innerHTML = svg(glyphOf(v));
    const tx = tileText(v);
    b.append(ic, tx.tx);
    b.setAttribute('aria-label', tx.label);
    const isPin = pins().indexOf(v.id) >= 0;
    const pin = el('button', 'ha-pin' + (isPin ? ' on' : ''));
    pin.type = 'button';
    pin.innerHTML = ui('star');
    pin.setAttribute('aria-label', isPin ? t('ha_unpin') : t('ha_pin'));
    pin.title = isPin ? t('ha_unpin') : t('ha_pin');
    pin.setAttribute('aria-pressed', isPin ? 'true' : 'false');
    pin.setAttribute('data-key', key + ':pin');
    pin.onclick = (e) => {
      if (e && e.stopPropagation) e.stopPropagation();
      const p = pins().filter((x) => x !== v.id);
      if (!isPin) p.unshift(v.id);
      S.set('ha_pins', p.slice(0, 24).join(','));
      if (!isPin && TN.toast) TN.toast(t('ha_pinned'), {kind: 'ok'});
      cx.redraw();
    };
    c.append(b, pin);
    const ids = controls(v);
    if (ids.length) c.append(ctlRow(v, ids, key, cx));
    const go = () => press(v, cx.redraw);
    // 11.6.0: only a key on the tile itself. OK on the pin (a child) bubbled here: it toggled the device and the
    // preventDefault cancelled the pin's own click, so the remote could never pin
    if (act) { b.onclick = go; b.onkeydown = (e) => { if (e.target !== b) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }; }
    return c;
  }
  // 11.6.0: what a device's display depends on (a change of any of these redraws the page)
  const sigOf = (list) => JSON.stringify(list.map((v) => [v.id, v.state, v.value, v.tgt, v.pos, v.title, v.dim]));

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
    let base = '', flowId = '', webOpen = null;
    const say = (k, ok) => { msg.className = 'ha-msg' + (ok ? ' ok' : ''); msg.textContent = k; };
    // 11.6.0: the plain web's "Open Home Assistant" after a failed search. It was added only when !msg.nextSibling, but
    // msg is always followed by the "Advanced" box, so it never showed
    const offerOpen = () => {
      if (relayUrl() || webOpen || !(normUrl(addr.value) || normUrl(sget('ha_url')))) return;
      webOpen = TN.button('btn ghost', t('ha_openui'), () => { const x = normUrl(addr.value) || normUrl(sget('ha_url')); if (x) { S.set('ha_url', x); openUi(''); } });
      msg.after(webOpen);
    };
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
      // 11.12.0: busy, not disabled - a disabled button that has the focus (OK pressed on "Sign in" with a remote) drops
      // it to the page, and a failed try left the TV remote nowhere; a second OK meanwhile started a second sign-in
      if (go.getAttribute('aria-busy') === 'true') return;
      go.setAttribute('aria-busy', 'true');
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
          const allNet = tried.length && tried.every((x) => x.r === 'net'), pcSaw = (tried.pcFound || []).length;
          const relayDown = relayUrl() && allNet && !pcSaw;
          // 11.5.3: the PC (on the tailnet) sees Home Assistant but this device reaches none of its addresses: this
          // device is not on the tailnet (Tailscale off here) - say that, not "not found"
          // 11.6.0: off-tailnet only in the apps: on the plain web every probe fails anyway (CORS / mixed content)
          say(relayDown ? t('ha_e_relay') : relayUrl() && allNet && pcSaw ? t('ha_e_offnet') : errText(relayUrl() ? null : {code: 'web'})); adv.open = true; addr.focus();
          if (tried.length) msg.append(triedList(tried));
          if (typed) offerOpen();
          return;
        }
        say(t('ha_found', base));
        const st = await login(base, user, pass, xt);
        if (st.mfa) { flowId = st.mfa; codeLab.hidden = false; code.hidden = false; say(t('ha_mfa')); code.focus(); return; }
        await done(st, user, pass);
      } catch (er) {
        if (er && er.code === 'bad_code') { say(errText(er)); code.value = ''; code.focus(); }
        else { flowId = ''; codeLab.hidden = true; code.hidden = true; say(errText(er)); if (er && er.code === 'bad_login') { p.value = ''; p.focus(); } }
        if (!er || er.code === 'network') offerOpen();
      } finally { go.removeAttribute('aria-busy'); }
    };
    box.append(f, msg, adv);
    // 12.0: not under a finger - the keyboard covered half the page before anything was read
    if ((TN.input && TN.input()) !== 'touch') setTimeout(() => { try { (u.value ? p : u).focus(); } catch (e) { /* none */ } }, 0);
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
  // 11.6.0: a button of the page header: an icon with its word beside it (a phone shows the icon only; the word stays
  // its name for a screen reader and its tooltip)
  function iconBtn(ic, label, fn, pri) {
    const b = el('button', 'ha-ib' + (pri ? ' pri' : ''));
    b.type = 'button';
    b.innerHTML = ui(ic);
    b.append(el('span', '', label));
    b.setAttribute('aria-label', label); b.title = label;
    b.onclick = fn;
    return b;
  }
  const greeting = () => { const hr = new Date().getHours(); return t(hr >= 5 && hr < 12 ? 'ha_hi_m' : hr >= 12 && hr < 17 ? 'ha_hi_a' : hr >= 17 && hr < 22 ? 'ha_hi_e' : 'ha_hi_n'); };
  // 11.6.0: the home at a glance, as pills (information, not stops for the remote)
  function paintSum(box, list) {
    const s = summary(list, pins());
    box.textContent = '';
    const pill = (ic, text, cls, label) => {
      const p = el('span', 'ha-pill' + (cls ? ' ' + cls : ''));
      p.innerHTML = ui(ic);
      p.append(el('bdi', '', text));
      if (label) { p.setAttribute('aria-label', label); p.title = label; }
      box.append(p);
    };
    if (s.lights != null) pill('bulb', t('ha_s_lights', s.lights), s.lights ? 'hk-warm on' : '');
    if (s.power != null) pill('plug', t('ha_s_power', s.power), s.power ? 'hk-power on' : '');
    if (s.open != null) pill('door', s.open ? t('ha_s_open', s.open) : t('ha_s_closed'), s.open ? 'hk-alert on' : 'hk-green on');
    if (s.temp) pill('thermo', nf(s.temp.value) + (s.temp.unit ? ' ' + s.temp.unit : ''), 'hk-cool on', t('ha_temp') + ' · ' + s.temp.name);   // 11.12.0: nf
    if (s.hum) pill('drop', nf(s.hum.value) + (s.hum.unit || '%'), 'hk-cool on', t('ha_hum') + ' · ' + s.hum.name);
  }
  // 11.6.0: the loading shape: two section titles and six tiles, breathing (no bare "Connecting...")
  function skeletonInto(grid) {
    grid.textContent = '';
    for (let s = 0; s < 2; s++) {
      grid.append(el('div', 'ha-skh'));
      const g = el('div', 'ha-grid');
      g.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 3; i++) {
        const c = el('div', 'ha-card ha-sk');
        c.innerHTML = '<span class="ha-tile"><span class="ha-ic"></span><span class="ha-tx"><span class="ha-n"></span><span class="ha-st"></span></span></span>';
        g.append(c);
      }
      grid.append(g);
    }
  }
  function stateBox(title, text) {
    const b = el('div', 'ha-state'), art = el('div', 'ha-art');
    art.innerHTML = HOUSE;
    b.append(art, el('h2', '', title));
    if (text) b.append(el('p', '', text));
    return b;
  }
  async function pageHa(arg, ctx) {
    style();
    TN.page('ha', t('ha_title'));
    const view = TN.view();
    const wrap = el('div', 'ha');
    view.append(wrap);
    const live = () => ctx.current() && wrap.isConnected;
    if (arg === 'setup' || !ready()) {
      // 11.6.0: the sign-in as one card: the house picture, a title, one line on what happens, the form
      const box = el('div', 'ha-setup'), art = el('div', 'ha-art'), hd = el('div', 'ha-setup-h'), body = el('div');
      art.innerHTML = HOUSE;
      hd.append(el('h2', '', t('ha_setup')), el('p', '', t('ha_setup_tip')));
      box.append(art, hd, body);
      wrap.append(box);
      setupForm(body, (uiCode) => { TN.go('#/ha'); if (uiCode) openUi(uiCode); });
      if (ready()) {
        const acts = el('div', 'ha-acts');
        acts.append(TN.button('btn ghost', t('ha_forget'), () => { ['ha_url', 'ha_token', 'ha_pins', 'ha_refresh_token', 'ha_access_token', 'ha_access_exp'].forEach((x) => S.set(x, '')); TN.go('#/ha'); }));
        box.append(acts);
      }
      return;
    }
    // 11.6.0: the header - greeting, connection, the home at a glance, and the three actions as icon buttons
    const hero = el('div', 'ha-hero'), ht = el('div', 'ha-ht'), conn = el('div', 'ha-conn wait'), connTx = el('span', '', t('ha_wait')), sum = el('div', 'ha-sum');
    conn.append(el('span', 'ha-dot'), connTx);
    conn.setAttribute('role', 'status');
    ht.append(el('h2', 'ha-hi', greeting()), conn, sum);
    const acts = el('div', 'ha-acts');
    hero.append(ht, acts);
    const setConn = (k) => { conn.className = 'ha-conn ' + k; connTx.textContent = t(k === 'ok' ? 'ha_ok' : k === 'err' ? 'ha_status_err' : 'ha_wait'); };
    // the message line (no answer, sign-in expired) with its buttons, hidden while there is nothing to say
    const note = el('div', 'ha-note'), nb = el('div', 'ha-nb');
    note.innerHTML = ui('warn');
    const msg = el('p', 'ha-msg'); msg.setAttribute('role', 'status');
    const more = el('div', 'ha-acts');
    nb.append(msg, more); note.append(nb);
    note.hidden = true;
    const say = (s) => { msg.textContent = s; note.hidden = !s; };
    let my = 0, busy = false, retried = false, dead = null, again = null, halted = false;   // 11.12.0: halted = polling stopped (sign-in needed)
    // 11.6.0: the saved address does not answer here: say so (not "type the address below", there is no such field
    // on this page) and keep a way to open the interface anyway
    const unreach = (b) => {
      say(t('ha_e_unreach', b)); setConn('err');
      if (!dead) { dead = TN.button('btn ghost', t('ha_open_anyway'), () => openUi('', null, true)); more.append(dead); }
    };
    const clearMore = () => { if (dead) { const had = document.activeElement === dead; dead.remove(); dead = null; if (had) openB.focus(); } };
    const openB = iconBtn('open', t('ha_openui'), async () => {
      if (busy) return;                                     // not disabled: a disabled focused button drops remote focus
      busy = true; openB.setAttribute('aria-busy', 'true');
      try { if (await openUi('', (b) => { if (live()) unreach(b); }) && dead) { say(''); clearMore(); } }
      finally { busy = false; openB.removeAttribute('aria-busy'); }
    }, true);
    acts.append(openB, iconBtn('refresh', t('ha_refresh'), () => draw()), iconBtn('tune', t('ha_change'), () => TN.go('#/ha/setup')));
    const grid = el('div', 'ha-body');
    wrap.append(hero, note, grid);
    let keyNow = '';
    const cx = {pend: {}, redraw: () => { draw.force = true; draw(); }};
    async function draw() {
      if (!live()) { clearInterval(my); return; }             // 11.6.0: this page's own timer (was the shared one)
      let list;
      try { list = pick(await ha().states()); }
      catch (e) {
        if (!live()) return;
        setConn('err');
        if (!keyNow) grid.textContent = '';                   // 11.6.0: no skeleton left under a message
        // 11.6.0: the sign-in expired (refresh token refused and cleared): stop polling and offer the sign-in. The next
        // tick used to replace "sign-in expired" with "not found" (the client fell back to an empty long-lived token)
        // 11.12.0: + a refused pass (401 / 403 even after a fresh one, or an old long-lived token): the page kept asking
        // every 8 s with it - Home Assistant counts each as a failed login (ip_ban) - and offered no way to sign in
        const refused = e && e.code === 'token';
        if ((e && e.code === 'expired') || refused || !ready()) {
          clearInterval(my); halted = true; say(t(refused ? 'ha_e_token' : 'ha_e_expired'));
          if (!again) { again = TN.button('btn', t('ha_signin'), () => TN.go('#/ha/setup')); more.append(again); }
          return;
        }
        if (e && e.code === 'network' && relayUrl()) {
          const b = normUrl(sget('ha_url'));
          if (!retried) {                                     // once per page: the same host under the other scheme
            retried = true;
            const hit = await reach(b, xf(), 4000);
            if (!live()) return;
            if (hit && hit !== b && normUrl(sget('ha_url')) === b) { S.set('ha_url', hit); draw.force = true; return draw(); }
          }
          unreach(b);
          return;
        }
        say(errText(e));
        return;
      }
      if (!live()) return;
      say('');
      setConn('ok');
      clearMore();
      // 11.6.0: every focusable part of a device has its own data-key (tile, pin, each control): the focus goes back
      // to the same part after the redraw (a pin press redraws the grid and the focus fell to the page: the remote
      // lost its place)
      const ae = document.activeElement;
      const focusKey = ae && ae.getAttribute && grid.contains(ae) ? ae.getAttribute('data-key') || '' : '';
      const sig = sigOf(list) + '|' + sget('ha_pins');
      if (sig === keyNow && !draw.force) return;
      keyNow = sig; draw.force = false;
      paintSum(sum, list);
      grid.innerHTML = '';
      if (!list.length) { grid.append(stateBox(t('ha_empty'), t('ha_empty_tip'))); return; }
      for (const [g, items] of sections(list, pins())) {
        const h = el('h2', 'ha-g');
        h.innerHTML = g === 'fav' ? ui('star') : svg(GROUP_ICON[g]);
        h.append(el('span', '', t('ha_g_' + g)), el('small', '', String(items.length)));
        const box = el('div', 'ha-grid');
        items.forEach((v) => box.append(card(v, cx, g === 'fav' ? 'f:' : '')));
        grid.append(h, box);
      }
      if (focusKey) {
        const f = grid.querySelector('[data-key="' + focusKey.replace(/"/g, '') + '"]');
        if (f) f.focus({preventScroll: true});
      }
    }
    skeletonInto(grid);
    draw.force = true;
    await draw();
    if (!live() || !ready() || halted) return;   // 11.12.0: + halted (a refused pass is not asked again every 8 s)
    clearInterval(timer);
    my = timer = setInterval(() => { if (!document.hidden) draw(); }, 8000);
  }
  TN.registerPage('ha', pageHa);

  // the Home row: the pinned devices (none pinned: the first lights / switches), tap = toggle
  // 11.6.0: the same look as the page's tiles (icon chip that glows per kind, name, state line)
  async function homeRow(rootEl, rowFn) {
    if (!ready()) return;
    style();
    rowFn(t('ha_title'), {into: rootEl, more: '#/ha', load: async (sc) => {
      const list = pick(await ha().states());
      const p = pins();
      let mine = p.length ? p.map((id) => list.find((v) => v.id === id)).filter(Boolean) : list.filter((v) => v.act === 'toggle' && v.domain !== 'automation').slice(0, 10);
      if (!mine.length) mine = list.slice(0, 10);
      const paint = (b, v) => {
        b.className = 'ha-mini card ' + look(v);
        b.innerHTML = '<span class="ha-ic">' + svg(glyphOf(v)) + '</span>';
        const tx = tileText(v);
        b.append(tx.tx);
        b.setAttribute('aria-label', tx.label);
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
