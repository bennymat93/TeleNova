'use strict';
// 11.6.0: the smart home design upgrade (web/ha.js): the pure parts (brightness / temperature steps, the controls a
// device offers and the service each one calls, the home summary, favourites first, drawings by device class), and
// the page in a tiny stand-in DOM: the header (greeting, connection, summary pills, icon buttons), sections with
// counts, every focusable part of a device side by side with its own data-key (nothing focusable inside the tile, so
// the remote's arrows reach each part), the controls' service calls (five presses = one call), loading skeleton, empty
// state, the Home strip, he / en / ru for every text, and the CSS / syntax limits of old TV engines.
//      node src/qa/web/t_ha_design.js
const path = require('path'), fs = require('fs'), vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'ha.js'), 'utf8');
const H = require(path.join(__dirname, '..', '..', '..', 'web', 'ha.js'));
let n = 0; const bad = [];
const ok = (c, m) => { n++; if (!c) bad.push(m); };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b));
const tick = (ms) => new Promise((r) => setTimeout(r, ms || 0));

// ---- a very small DOM
function makeDoc() {
  const doc = {activeElement: null, hidden: false};
  class El {
    constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.parentNode = null; this.attrs = {}; this._text = ''; this.className = '';
      this.style = {setProperty() {}}; this.hidden = false; this.disabled = false; this.value = ''; }
    get classList() { const me = this; return {contains: (c) => me.className.split(/\s+/).indexOf(c) >= 0, add: (c) => { me.className += ' ' + c; }, remove() {}}; }
    set textContent(v) { this.children.forEach((c) => { c.parentNode = null; }); this.children = []; this._text = String(v); }
    get textContent() { return this._text + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
    set innerHTML(v) { this.textContent = ''; this._html = String(v); }
    get innerHTML() { return this._html || ''; }
    get firstChild() { return this.children[0] || null; }
    get nextSibling() { const p = this.parentNode; if (!p) return null; return p.children[p.children.indexOf(this) + 1] || null; }
    get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === doc.body; }
    append(...xs) { for (const x of xs) { if (typeof x === 'string') { this.children.push(x); continue; } if (x.parentNode) x.remove(); x.parentNode = this; this.children.push(x); } }
    after(x) { const p = this.parentNode; if (x.parentNode) x.remove(); x.parentNode = p; p.children.splice(p.children.indexOf(this) + 1, 0, x); }
    remove() { const p = this.parentNode; if (p) { p.children.splice(p.children.indexOf(this), 1); this.parentNode = null; } }
    setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; } removeAttribute(k) { delete this.attrs[k]; }
    focus() { doc.activeElement = this; }
    contains(x) { while (x) { if (x === this) return true; x = x.parentNode; } return false; }
    closest(sel) { let x = this; while (x && x.matches) { if (x.matches(sel)) return x; x = x.parentNode; } return null; }
    matches(sel) {
      let m = /^\[data-key(?:="([^"]*)")?\]$/.exec(sel); if (m) return this.getAttribute('data-key') != null && (m[1] == null || this.getAttribute('data-key') === m[1]);
      m = /^\.([\w-]+)$/.exec(sel); if (m) return this.classList.contains(m[1]);
      return false;
    }
    all() { const out = []; const walk = (e) => { for (const c of e.children) if (typeof c !== 'string') { out.push(c); walk(c); } }; walk(this); return out; }
    querySelector(sel) { return this.all().find((e) => e.matches(sel)) || null; }
    querySelectorAll(sel) { return this.all().filter((e) => e.matches(sel)); }
  }
  doc.createElement = (t) => new El(t);
  doc.body = new El('body'); doc.head = new El('head');
  doc.getElementById = (id) => doc.head.all().find((e) => e.id === id) || null;
  doc.findText = (txt) => doc.body.all().find((e) => e.tagName === 'BUTTON' && e.textContent === txt) || null;
  return doc;
}

const EN = {};
{ const re = /(ha_\w+): \[('(?:[^'\\]|\\.)*'), ('(?:[^'\\]|\\.)*')/g; let m; while ((m = re.exec(SRC))) EN[m[1]] = eval(m[3]); }

// a page world: settings, TN, shell; fetchFn answers the relay / direct fetches
function world(o) {
  const doc = makeDoc(), set = Object.assign({}, o.settings || {}), opened = [], intervals = [], went = [];
  const view = doc.createElement('main'); doc.body.append(view);
  const TN = {
    i18n: {add() {}}, t: (k, a) => String(EN[k] == null ? k : EN[k]).replace('%s', a == null ? '' : a),
    settings: {get: (k, d) => (k in set ? set[k] : d), set: (k, v) => { set[k] = v; }},
    registerPage: (k, f) => { TN.pages[k] = f; }, pages: {}, page() {}, view: () => { view.textContent = ''; return view; },
    button: (cls, txt, fn) => { const b = doc.createElement('button'); b.className = cls; b.textContent = txt; b.onclick = fn; return b; },
    go: (h) => went.push(h), toast() {},
  };
  const sb = {TN, document: doc, console, URL, AbortController, setTimeout, clearTimeout, location: {hostname: 'bennymat93.github.io', href: ''},
    setInterval: (f, ms) => { const id = setInterval(f, ms); intervals.push(id); return id; }, clearInterval: (id) => { clearInterval(id); intervals.splice(intervals.indexOf(id) >>> 0, 1); },
    fetch: o.fetch, btoa: (s) => Buffer.from(s, 'binary').toString('base64')};
  sb.self = sb;
  if (o.app) sb.TeleNovaNative = {helper: 'https://helper.telenova.invalid', official: (x) => opened.push(x.url)};
  sb.open = (u) => { opened.push(u); return null; };
  vm.createContext(sb);
  vm.runInContext(SRC, sb);
  const ctx = {current: () => true};
  return {doc, set, opened, intervals, went, TN, sb, view, render: (arg) => TN.pages.ha(arg, ctx), ctx};
}
const res = (status, body, hd) => ({status, ok: status >= 200 && status < 300, headers: {get: (k) => (hd || {})[k.toLowerCase()] || null}, json: async () => body, clone() { return this; }});
const SIGNED = {ha_url: 'http://100.80.34.24:8123', ha_refresh_token: 'R'.repeat(40), ha_access_token: 'A'.repeat(40), ha_access_exp: String(Date.now() + 3600e3)};
const STATES = [{entity_id: 'light.k', state: 'on', attributes: {friendly_name: 'Kitchen'}}];
// a home where Home Assistant answers only at `up` (relay or direct); everything else = relay "upstream" error
function home(up, extra) {
  const calls = [];
  const f = async (url, opt) => {
    const tgt = (opt && opt.headers && opt.headers['X-TN-Target']) || url;
    calls.push(tgt);
    if (extra) { const r = extra(tgt, opt); if (r) return r; }
    if (up && tgt.indexOf(up + '/') === 0) {
      const p = tgt.slice(up.length);
      if (p === '/manifest.json') return res(200, {name: 'Home Assistant'});
      if (p === '/api/states') return res(200, STATES);
      if (p === '/api/') return res(401, {});
      return res(200, {});
    }
    return res(502, {error: 'upstream'});
  };
  return {f, calls};
}


const st = (id, state, a) => ({entity_id: id, state, attributes: a || {}});
const HOME = [
  st('light.k', 'on', {friendly_name: 'Kitchen', brightness: 102, supported_color_modes: ['brightness']}),
  st('light.h', 'off', {friendly_name: 'Hall', supported_color_modes: ['onoff']}),
  st('climate.ac', 'cool', {friendly_name: 'AC', current_temperature: 24, temperature: 22, target_temp_step: 0.5, min_temp: 16, max_temp: 30, hvac_action: 'cooling'}),
  st('cover.s', 'open', {friendly_name: 'Shutter', current_position: 60, supported_features: 15}),
  st('media_player.tv', 'playing', {friendly_name: 'TV', media_title: 'News', supported_features: 16384 | 1 | 32}),
  st('switch.p', 'on', {friendly_name: 'Plug', device_class: 'outlet'}),
  st('sensor.t', '21.456', {friendly_name: 'Living temp', device_class: 'temperature', unit_of_measurement: '°C'}),
  st('sensor.h', '48', {friendly_name: 'Living hum', device_class: 'humidity', unit_of_measurement: '%'}),
  st('binary_sensor.d', 'on', {friendly_name: 'Front door', device_class: 'door'}),
  st('scene.movie', '2026-12-16T20:00:00', {friendly_name: 'Movie'}),
];
(async () => {
  // ---- pure parts
  const V = {}; for (const v of H.pick(HOME)) V[v.id] = v;
  eq([V['light.k'].bri, V['light.k'].dim, V['light.h'].dim, V['light.h'].bri], [40, true, false, 0], 'light: brightness %, dimmable only with a brightness mode');
  eq([V['climate.ac'].cur, V['climate.ac'].tgt, V['climate.ac'].step, V['climate.ac'].tunit], [24, 22, 0.5, '°C'], 'climate: current / target / step / unit');
  eq(V['cover.s'].pos, 60, 'cover position');
  eq([V['light.k'].value, V['light.k'].unit], ['40', '%'], 'the old value / unit fields stay');
  eq(H.controls(V['light.k']), ['down', 'level', 'up'], 'dimmable light: dimmer / level / brighter');
  eq(H.controls(V['light.h']), [], 'on/off light: no controls (OK toggles)');
  eq(H.controls(V['climate.ac']), ['down', 'temp', 'up'], 'thermostat: down / target / up');
  eq(H.controls(V['cover.s']), ['open', 'stop', 'close'], 'cover with open + close + stop');
  eq(H.controls(H.view(st('cover.x', 'closed', {supported_features: 3}))), ['open', 'close'], 'cover without stop: no stop button');
  eq(H.controls(H.view(st('cover.y', 'closed'))), ['open', 'stop', 'close'], 'cover that names no features: all three');
  eq(H.controls(V['media_player.tv']), ['play', 'next'], 'media: as its features allow (no previous)');
  eq(H.controls(H.view(st('media_player.o', 'off', {}))), [], 'media that is off: no controls');
  eq(H.controls(H.view(st('light.z', 'unavailable', {supported_color_modes: ['brightness']}))), [], 'a dead device has no controls');
  eq(H.ctlAction(V['light.k'], 'level', 50), ['light', 'turn_on', {entity_id: 'light.k', brightness_pct: 50}], 'brightness -> light.turn_on brightness_pct');
  eq(H.ctlAction(V['light.k'], 'level', 0), ['light', 'turn_off', {entity_id: 'light.k'}], 'brightness 0 -> light.turn_off');
  eq(H.ctlAction(V['climate.ac'], 'temp', 22.5), ['climate', 'set_temperature', {entity_id: 'climate.ac', temperature: 22.5}], 'climate.set_temperature');
  eq(['open', 'stop', 'close'].map((k) => H.ctlAction(V['cover.s'], k)[1]), ['open_cover', 'stop_cover', 'close_cover'], 'cover services');
  eq(['prev', 'play', 'next'].map((k) => H.ctlAction(V['media_player.tv'], k)[1]), ['media_previous_track', 'media_play_pause', 'media_next_track'], 'media services');
  eq([H.stepBri(40, 1), H.stepBri(40, -1), H.stepBri(43, 1), H.stepBri(43, -1), H.stepBri(100, 1), H.stepBri(0, -1), H.stepBri(null, 1)], [50, 30, 50, 40, 100, 0, 10], 'brightness steps of 10, clamped');
  eq([H.stepTemp(V['climate.ac'], 22, 1), H.stepTemp(V['climate.ac'], 22, -1), H.stepTemp(V['climate.ac'], 30, 1), H.stepTemp(V['climate.ac'], 16, -1)], [22.5, 21.5, 30, 16], 'temperature steps inside min / max');
  eq(H.stepTemp(H.view(st('climate.f', 'heat', {temperature: 70, temperature_unit: '°F'})), 70, 1), 71, '°F steps by 1');
  const S0 = H.summary(H.pick(HOME), []);
  eq([S0.lights, S0.power, S0.open, S0.temp && S0.temp.value, S0.hum && S0.hum.value], [1, 1, 2, '21.46', '48'], 'summary: lights on, devices on, open door + cover, temperature, humidity');
  eq(H.summary([], []), {lights: null, power: null, open: null, temp: null, hum: null}, 'summary of nothing: nothing');
  const twoT = H.pick(HOME.concat([st('sensor.b', '18', {friendly_name: 'Bedroom', device_class: 'temperature', unit_of_measurement: '°C'})]));
  eq(H.summary(twoT, ['sensor.t']).temp.id, 'sensor.t', 'a pinned temperature sensor is the main one');
  eq(H.summary(twoT, ['sensor.b']).temp.id, 'sensor.b', '... whichever is pinned');
  eq(H.sections(H.pick(HOME), ['sensor.t', 'light.k']).map((x) => x[0]), ['fav', 'lights', 'climate', 'covers', 'media', 'power', 'sensors', 'scenes'], 'favourites first, then the kinds');
  eq(H.sections(H.pick(HOME), ['sensor.t', 'light.k'])[0][1].map((v) => v.id), ['sensor.t', 'light.k'], 'favourites in pin order');
  eq(H.sections(H.pick(HOME), ['gone.x']).map((x) => x[0])[0], 'lights', 'a pin of a device that is gone: no empty Favourites');
  eq([H.glyphOf(V['switch.p']), H.glyphOf(V['binary_sensor.d']), H.glyphOf(V['sensor.t']), H.glyphOf(V['sensor.h']), H.glyphOf(V['light.k'])], ['plug', 'door', 'thermo', 'drop', 'light'], 'drawings by device class');

  // ---- the page
  const calls = [];
  const f = async (url, opt) => {
    const tgt = (opt && opt.headers && opt.headers['X-TN-Target']) || url;
    if (/\/api\/services\//.test(tgt)) { calls.push([tgt.replace(/^.*\/api\/services\//, ''), JSON.parse(opt.body)]); return res(200, []); }
    if (/\/api\/states$/.test(tgt)) return res(200, HOME);
    if (/\/manifest\.json$/.test(tgt)) return res(200, {name: 'Home Assistant'});
    return res(404, {});
  };
  {
    let release; const gate = new Promise((r) => { release = r; });
    const slow = async (u, o) => { if (/\/api\/states/.test((o && o.headers && o.headers['X-TN-Target']) || u)) await gate; return f(u, o); };
    const W = world({app: true, settings: Object.assign({}, SIGNED, {ha_pins: 'sensor.t'}), fetch: slow});
    const p = W.render('');
    await tick(5);
    ok(W.doc.body.querySelectorAll('.ha-sk').length >= 3, 'loading: skeleton tiles, not a bare spinner');
    ok(W.doc.body.querySelector('.ha-conn').className.indexOf('wait') >= 0, 'loading: the connection line says connecting');
    release(); await p; await tick(5);
    ok(!W.doc.body.querySelector('.ha-sk'), 'loaded: the skeleton is gone');
    const hero = W.doc.body.querySelector('.ha-hero');
    ok(hero && ['ha_hi_m', 'ha_hi_a', 'ha_hi_e', 'ha_hi_n'].some((k) => hero.textContent.indexOf(EN[k]) >= 0), 'header: a greeting');
    ok(W.doc.body.querySelector('.ha-conn').className.indexOf('ok') >= 0 && hero.textContent.indexOf(EN.ha_ok) >= 0, 'header: connected');
    const pills = W.doc.body.querySelectorAll('.ha-pill').map((x) => x.textContent);
    eq(pills, ['Lights on: 1', 'Devices on: 1', 'Open: 2', '21.46 °C', '48%'], 'header: the home at a glance');
    for (const k of ['ha_openui', 'ha_refresh', 'ha_change']) {
      const b = W.doc.findText(EN[k]);
      ok(b && b.className.indexOf('ha-ib') >= 0 && /<svg/.test(b.innerHTML) && b.getAttribute('aria-label') === EN[k], 'header: ' + k + ' is an icon button with its name');
    }
    const heads = W.doc.body.querySelectorAll('.ha-g').map((h) => h.textContent);
    eq(heads, ['Favourites1', 'Lights2', 'Climate1', 'Covers & locks1', 'Media1', 'Power & devices1', 'Sensors3', 'Scenes & automations1'], 'sections with their counts, favourites first');
    // every device: tile + pin (+ controls), side by side, each with its own key; nothing focusable inside the tile
    const tiles = W.doc.body.querySelectorAll('.ha-tile');
    eq(tiles.length, HOME.length + 1, 'one tile per device (+ the favourite copy)');
    ok(tiles.every((x) => !x.all().some((c) => c.tagName === 'BUTTON' || c.tabIndex >= 0)), 'nothing focusable inside a tile (the arrows reach the pin and controls)');
    const keys = W.doc.body.all().map((e) => e.getAttribute('data-key')).filter(Boolean);
    eq(keys.length, new Set(keys).size, 'every data-key is unique');
    ok(keys.indexOf('ha:f:sensor.t') >= 0 && keys.indexOf('ha:sensor.t') >= 0, 'the favourite copy has its own key');
    const cardOf = (id) => W.doc.body.querySelector('[data-key="ha:' + id + '"]').parentNode;
    eq(cardOf('light.k').querySelectorAll('.ha-b').map((b) => b.getAttribute('data-key')), ['ha:light.k:down', 'ha:light.k:up'], 'light: dimmer / brighter buttons');
    ok(cardOf('light.k').className.indexOf('on') >= 0 && cardOf('light.k').className.indexOf('hk-warm') >= 0, 'a light that is on glows warm');
    ok(cardOf('light.h').className.indexOf(' on') < 0, 'a light that is off does not glow');
    ok(cardOf('climate.ac').className.indexOf('hk-cool') >= 0, 'cooling = cyan');
    ok(cardOf('light.k').querySelector('.ha-lv').textContent === '40%', 'light: the level shows 40%');
    ok(cardOf('climate.ac').querySelector('.ha-big').textContent === '24°C' && cardOf('climate.ac').textContent.indexOf('Target 22°C') >= 0, 'climate: room temperature large, the target beside the mode');
    ok(cardOf('media_player.tv').textContent.indexOf('News') >= 0, 'media: the title');
    ok(cardOf('binary_sensor.d').textContent.indexOf(EN.ha_open) >= 0, 'a door sensor says Open');
    ok(/brightness|Kitchen: On · 40%/.test(W.doc.body.querySelector('[data-key="ha:light.k"]').getAttribute('aria-label')), 'tile label: name, state, brightness');
    // brightness: three presses of Brighter = one call with the last value
    const up = W.doc.body.querySelector('[data-key="ha:light.k:up"]');
    up.onclick({stopPropagation() {}}); up.onclick({stopPropagation() {}}); up.onclick({stopPropagation() {}});
    eq(cardOf('light.k').querySelector('.ha-lv').textContent, '70%', 'brightness shows at once');
    await tick(300);
    eq(calls.length, 0, 'nothing sent while the presses go on');
    await tick(400);
    eq(calls, [['light/turn_on', {entity_id: 'light.k', brightness_pct: 70}]], 'one light.turn_on with brightness_pct 70');
    calls.length = 0;
    W.doc.body.querySelector('[data-key="ha:climate.ac:up"]').onclick({});
    await tick(500);
    eq(calls, [['climate/set_temperature', {entity_id: 'climate.ac', temperature: 22.5}]], 'Warmer = climate.set_temperature 22.5');
    calls.length = 0;
    W.doc.body.querySelector('[data-key="ha:cover.s:stop"]').onclick({});
    W.doc.body.querySelector('[data-key="ha:media_player.tv:next"]').onclick({});
    await tick(20);
    eq(calls.map((c) => c[0]).sort(), ['cover/stop_cover', 'media_player/media_next_track'], 'cover stop and media next');
    calls.length = 0;
    // OK on the tile still toggles (the controls did not take it over); the focus survives the redraw
    const tile = W.doc.body.querySelector('[data-key="ha:light.k"]');
    tile.focus();
    tile.onkeydown({key: 'Enter', target: tile, preventDefault() {}});
    await tick(800);
    eq(calls.map((c) => c[0]), ['light/toggle'], 'OK on the tile = toggle');
    ok(W.doc.activeElement !== tile && W.doc.activeElement.getAttribute('data-key') === 'ha:light.k' && W.doc.activeElement.isConnected, 'after the redraw the focus is on the same tile');
    const dn = W.doc.body.querySelector('[data-key="ha:light.k:down"]');
    dn.focus(); W.doc.body.querySelector('[data-key="ha:cover.s:open"]').onclick({}); await tick(700);
    ok(W.doc.activeElement !== dn && W.doc.activeElement.getAttribute('data-key') === 'ha:light.k:down', 'after the redraw the focus is on the same control');
    const pinB = W.doc.body.querySelector('[data-key="ha:light.k:pin"]');
    pinB.focus(); pinB.onclick({stopPropagation() {}}); await tick(20);
    ok(W.doc.activeElement && W.doc.activeElement.getAttribute('data-key') === 'ha:light.k:pin' && W.doc.activeElement.isConnected, 'after pinning, the focus is on the same pin');
    eq(W.set.ha_pins, 'light.k,sensor.t', 'pinned first');
    W.intervals.slice().forEach((id) => W.sb.clearInterval(id));
  }
  // empty home: a designed empty state
  {
    const W = world({app: true, settings: SIGNED, fetch: async () => res(200, [])});
    await W.render(''); await tick(5);
    const s = W.doc.body.querySelector('.ha-state');
    ok(s && s.textContent.indexOf(EN.ha_empty) >= 0 && s.textContent.indexOf(EN.ha_empty_tip) >= 0 && /<svg/.test(s.querySelector('.ha-art').innerHTML), 'empty: picture, title, one line');
    ok(!W.doc.body.querySelector('.ha-sk'), 'empty: no skeleton left');
    W.intervals.slice().forEach((id) => W.sb.clearInterval(id));
  }
  // signed out: the sign-in card
  {
    const W = world({app: true, settings: {}, fetch: f});
    await W.render('');
    const c = W.doc.body.querySelector('.ha-setup');
    ok(c && c.textContent.indexOf(EN.ha_setup) >= 0 && c.textContent.indexOf(EN.ha_setup_tip) >= 0 && !!c.all().find((e) => e.tagName === 'FORM'), 'signed out: the sign-in card with the form');
  }
  // the Home strip
  {
    const W = world({app: true, settings: Object.assign({}, SIGNED, {ha_pins: 'light.k,climate.ac'}), fetch: f});
    const sc = W.doc.createElement('div');
    let o = null;
    await W.sb.TNHa.homeRow(W.doc.createElement('div'), (title, opts) => { o = opts; });
    await o.load(sc);
    const ms = sc.children;
    eq(ms.map((b) => b.getAttribute('data-key')), ['hah:light.k', 'hah:climate.ac'], 'Home strip: the pinned devices in pin order');
    ok(ms[0].className.indexOf('ha-mini') >= 0 && ms[0].className.indexOf('on') >= 0 && ms[0].className.indexOf('hk-warm') >= 0 && /class="ha-ic"/.test(ms[0].innerHTML), 'Home strip: the same look (icon chip, warm glow)');
    ok(ms[1].textContent.indexOf('24') >= 0, 'Home strip: climate shows its temperature');
  }

  // ---- texts: every ha_ text the code asks for exists, in he / en / ru, none empty
  const T = {}; { const re = /(ha_\w+): \[('(?:[^'\\]|\\.)*'), ('(?:[^'\\]|\\.)*'), ('(?:[^'\\]|\\.)*')\]/g; let m; while ((m = re.exec(SRC))) T[m[1]] = [eval(m[2]), eval(m[3]), eval(m[4])]; }
  const asked = new Set(); { const re = /\bt\('(ha_\w*[a-z0-9])'/g; let m; while ((m = re.exec(SRC))) asked.add(m[1]); }
  // every 'ha_...' word in the code that is not a setting is a text (tables such as HVAC / CTL_TX / STATE_TX included)
  const SETTINGS = ['ha_pins', 'ha_refresh_token', 'ha_access_token', 'ha_access_exp'];
  { const re = /'(ha_[a-z0-9_]*[a-z0-9])'/g; let m; while ((m = re.exec(SRC))) if (SETTINGS.indexOf(m[1]) < 0) asked.add(m[1]); }
  for (const g of H.GROUPS.map((x) => x[0]).concat('fav')) asked.add('ha_g_' + g);
  for (const k of asked) ok(T[k] && T[k].every((x) => x && x.trim()), 'text ' + k + ' in he / en / ru');
  ok(/[\u0590-\u05ff]/.test(T.ha_hi_e[0]) && /[\u0400-\u04ff]/.test(T.ha_hi_e[2]), 'Hebrew and Russian are really Hebrew and Russian');

  // ---- old engines: syntax and CSS limits (style.css baseline)
  const code = SRC.replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
  ok(!/\?\.[^\d]/.test(code) && !/\?\?/.test(code) && !/(\|\||&&|\?\?)=/.test(code), 'ES2019: no ?. ?? or logical assignment');
  const css = /const CSS = `([\s\S]*?)`;/.exec(SRC)[1];
  ok(css.indexOf(':has(') < 0, 'CSS: no :has()');
  ok(!/[{;]inset:/.test(css), 'CSS: no inset shorthand');
  ok(!/inset-inline|aspect-ratio|clamp\(/.test(css), 'CSS: no inset-inline / aspect-ratio / clamp()');
  const rules = css.split('}').map((r) => r.split('{').pop());
  ok(rules.every((r) => !/(^|;)gap:/.test(r) || /grid-gap:/.test(r)), 'CSS: gap only beside grid-gap (no flex gap)');
  ok(/prefers-reduced-motion:reduce/.test(css) && /html\.reduce-motion/.test(css), 'CSS: reduced motion respected');
  ok(!/transition:[^;}]*\b(width|height|left|right|top|margin|padding)\b/.test(css), 'CSS: transitions on transform / opacity only');
  const hexes = css.split('\n').filter((l) => /#[0-9a-f]{3,6}\b/i.test(l) && !/\.hk-/.test(l));
  eq(hexes, [], 'CSS: no hard-coded colours outside the per-kind palette (theme colours come from the app variables)');
  ok(/data-shell="tv"\] \.ha-card:focus-within\{transform:scale/.test(css) && /calc\(var\(--focus-w\) \+ 1px\)/.test(css), 'CSS: thick focus ring and TV scale');

  if (bad.length) { bad.forEach((b) => console.log('FAIL ' + b)); console.log('t_ha_design: ' + bad.length + ' problems of ' + n); process.exit(1); }
  console.log('t_ha_design OK (' + n + ' checks)');
  process.exit(0);
})().catch((e) => { console.log('FAIL t_ha_design crashed: ' + (e && e.stack)); process.exit(1); });
