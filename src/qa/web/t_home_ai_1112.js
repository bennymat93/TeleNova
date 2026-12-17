'use strict';
// 11.12.0: round 16 fixes on the smart-home page, the sleep watch and the AI pages, in plain node:
// a refused Home Assistant sign-in (401 on the states) stops the 8 s polling and offers the sign-in; the sign-in form
// keeps its button focusable (aria-busy, not disabled) and a second OK does not start a second sign-in; numbers show
// in the app's language ("21,5" in Russian); the sleep prompt / explain boxes use no `inset` / flex `gap` (old Android
// TV WebViews); the new sleep texts exist in he/en/ru; the AI helper forms ignore a second submit while busy; the AI
// cost uses the app's language.      node src/qa/web/t_home_ai_1112.js
const path = require('path'), fs = require('fs'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const SRC = fs.readFileSync(path.join(WEB, 'ha.js'), 'utf8');
const SLEEP = fs.readFileSync(path.join(WEB, 'sleep.js'), 'utf8');
const AIO = fs.readFileSync(path.join(WEB, 'aio.js'), 'utf8');
const SERV = fs.readFileSync(path.join(WEB, 'services.js'), 'utf8');
let n = 0; const bad = [];
const ok = (c, m) => { n++; if (!c) bad.push(m); };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b));
const tick = (ms) => new Promise((r) => setTimeout(r, ms || 0));

// ---- a very small DOM (as in t_ha_page.js)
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

function world(o) {
  const doc = makeDoc(), set = Object.assign({}, o.settings || {}), intervals = [];
  const view = doc.createElement('main'); doc.body.append(view);
  const TN = {
    i18n: {add() {}}, t: (k, a) => String(EN[k] == null ? k : EN[k]).replace('%s', a == null ? '' : a),
    settings: {get: (k, d) => (k in set ? set[k] : d), set: (k, v) => { set[k] = v; }},
    registerPage: (k, f) => { TN.pages[k] = f; }, pages: {}, page() {}, view: () => { view.textContent = ''; return view; },
    button: (cls, txt, fn) => { const b = doc.createElement('button'); b.className = cls; b.textContent = txt; b.onclick = fn; return b; },
    go() {}, toast() {},
  };
  if (o.locale) TN.locale = () => o.locale;
  const sb = {TN, document: doc, console, URL, AbortController, setTimeout, clearTimeout, location: {hostname: 'bennymat93.github.io', href: ''},
    setInterval: (f, ms) => { const id = setInterval(f, ms); intervals.push(id); return id; }, clearInterval: (id) => { clearInterval(id); intervals.splice(intervals.indexOf(id) >>> 0, 1); },
    fetch: o.fetch, btoa: (s) => Buffer.from(s, 'binary').toString('base64')};
  sb.self = sb;
  sb.TeleNovaNative = {helper: 'https://helper.telenova.invalid', official() {}};
  sb.open = () => null;
  vm.createContext(sb);
  vm.runInContext(SRC, sb);
  return {doc, set, intervals, TN, sb, view, render: (arg) => TN.pages.ha(arg, {current: () => true})};
}
const res = (status, body, hd) => ({status, ok: status >= 200 && status < 300, headers: {get: (k) => (hd || {})[k.toLowerCase()] || null}, json: async () => body, clone() { return this; }});
const UP = 'http://100.80.34.24:8123';
const SIGNED = {ha_url: UP, ha_refresh_token: 'R'.repeat(40), ha_access_token: 'A'.repeat(40), ha_access_exp: String(Date.now() + 3600e3)};
function home(states, statesStatus) {
  const calls = [];
  const f = async (url, opt) => {
    const tgt = (opt && opt.headers && opt.headers['X-TN-Target']) || url;
    calls.push(tgt);
    if (tgt.indexOf(UP + '/') === 0) {
      const p = tgt.slice(UP.length);
      if (p === '/manifest.json') return res(200, {name: 'Home Assistant'});
      if (p === '/api/states') return res(statesStatus || 200, statesStatus ? {} : states);
      if (p === '/api/') return res(401, {});
      if (p === '/auth/token') return res(200, {access_token: 'B'.repeat(40), expires_in: 1800});   // a fresh pass, refused all the same
      return res(200, {});
    }
    return res(502, {error: 'upstream'});
  };
  return {f, calls};
}

(async () => {
  // 1. Home Assistant refuses the access token on the states (401): no polling every 8 s, a sign-in is offered
  {
    const hm = home([], 401);
    const W = world({settings: SIGNED, fetch: hm.f});
    await W.render('');
    await tick(30);
    ok(W.doc.body.textContent.indexOf(EN.ha_e_token) >= 0, 'refused: says the sign-in was refused');
    ok(!/token/i.test(EN.ha_e_token), 'refused: the text does not ask for a token (there is no token field)');
    eq(W.intervals.length, 0, 'refused: no polling timer left');
    ok(!!W.doc.findText(EN.ha_signin), 'refused: a Sign in button');
  }
  // 2. the sign-in form: the button stays focusable while busy, a second OK starts nothing
  {
    let flows = 0, release;
    const hold = new Promise((r) => { release = r; });
    const f = async (url, opt) => {
      const tgt = (opt && opt.headers && opt.headers['X-TN-Target']) || url;
      if (/\/manifest\.json$/.test(tgt)) return res(200, {name: 'Home Assistant'});
      if (/\/auth\/login_flow$/.test(tgt)) { flows++; await hold; return res(200, {type: 'abort', reason: 'unknown'}); }
      if (/\/api\/$/.test(tgt)) return res(401, {});
      return res(404, {});
    };
    const W = world({settings: {ha_url: UP}, fetch: f});
    await W.render('setup');
    const form = W.doc.body.all().find((e) => e.tagName === 'FORM');
    ok(!!form, 'sign-in form drawn');
    if (form) {
      const inputs = form.all().filter((e) => e.tagName === 'INPUT');
      const urlIn = inputs.find((e) => /^https?:/.test(e.value));
      const rest = inputs.filter((e) => e !== urlIn);
      rest[0].value = 'me'; rest[1].value = 'pw';
      const p1 = form.onsubmit({preventDefault() {}});
      await tick(30);
      const go = form.all().find((e) => e.tagName === 'BUTTON' && e.getAttribute('aria-busy') === 'true');
      ok(!!go, 'busy: the sign-in button is marked aria-busy');
      ok(go && !go.disabled, 'busy: the button is not disabled (the remote keeps its focus)');
      const p2 = form.onsubmit({preventDefault() {}});
      await tick(30);
      release();
      await Promise.all([p1, p2]);
      await tick(10);
      ok(flows <= 1, 'a second OK while busy starts no second sign-in (' + flows + ')');
      ok(!form.all().some((e) => e.getAttribute('aria-busy') === 'true'), 'not busy after the answer');
    }
    W.intervals.slice().forEach((id) => W.sb.clearInterval(id));
  }
  // 3. numbers in the app's language
  {
    const STATES = [{entity_id: 'sensor.t', state: '21.5', attributes: {friendly_name: 'Hall', unit_of_measurement: '°C', device_class: 'temperature'}},
      {entity_id: 'climate.ac', state: 'cool', attributes: {friendly_name: 'AC', current_temperature: 23.4, temperature: 22.5}}];
    const W = world({settings: SIGNED, fetch: home(STATES).f, locale: 'ru-RU'});
    await W.render('');
    await tick(30);
    const txt = W.doc.body.textContent;
    ok(txt.indexOf('21,5') >= 0, 'Russian: the sensor shows 21,5');
    ok(txt.indexOf('23,4') >= 0, 'Russian: the climate current temperature shows 23,4');
    ok(txt.indexOf('21.5') < 0, 'Russian: no 21.5 left');
    W.intervals.slice().forEach((id) => W.sb.clearInterval(id));
    const W2 = world({settings: SIGNED, fetch: home(STATES).f, locale: 'en-US'});
    await W2.render('');
    await tick(30);
    ok(W2.doc.body.textContent.indexOf('21.5') >= 0, 'English: 21.5 stays');
    W2.intervals.slice().forEach((id) => W2.sb.clearInterval(id));
  }
  // 4. the sleep watch: the prompt / explain boxes on old WebViews, the new texts in every language
  {
    const from = SLEEP.indexOf('function showPrompt'), to = SLEEP.indexOf('function explain');
    const end = SLEEP.indexOf('\n    }\n', to);
    ok(from > 0 && to > from && end > to, 'sleep: prompt and explain found');
    const box = SLEEP.slice(from, end);
    ok(!/inset\s*:|inset-inline\s*:/.test(box), 'sleep: the prompt / explain boxes use no inset');
    ok(!/[;'"]gap\s*:/.test(box), 'sleep: the prompt / explain buttons use no flex gap');
    ok(/top:0;right:0;bottom:0;left:0/.test(box), 'sleep: the prompt covers the player with top/right/bottom/left');
    ok(/t\('sec_left'\)/.test(box), 'sleep: the countdown uses the sec_left text');
    for (const k of ['sec_left', 'cal_min', 'hub_bad']) {
      const c = (SLEEP.match(new RegExp('\\b' + k + ': \'', 'g')) || []).length;
      eq(c, 3, 'sleep: ' + k + ' in he/en/ru');
    }
    ok(!/toast\('\?'/.test(SLEEP), 'sleep: no bare "?" toast');
    ok(/cb\.textContent = t\('cal_stop'\)/.test(SLEEP), 'sleep: calibration button says Stop while running');
    ok(/stat\.isConnected\) root\.TN\.route\(\)/.test(SLEEP), 'sleep: calibration end redraws only its own page');
  }
  // 5. the AI helper forms: one connect / one save at a time
  {
    const c = AIO.match(/if \(f\.busy\) return;[\s\S]*?finally \{ f\.busy = false; \}/);
    ok(!!c, 'aio: the connect form ignores a second submit while busy');
    const s = AIO.match(/if \(f2\.busy\) return;[\s\S]*?finally \{ f2\.busy = false; \}/);
    ok(!!s, 'aio: the save form ignores a second submit while busy');
  }
  // 6. the AI usage cost in the app's language
  {
    ok(/s\.usd\.toLocaleString\(/.test(SERV), 'services: the AI cost uses toLocaleString');
    eq((0.42).toLocaleString('ru-RU', {minimumFractionDigits: 2, maximumFractionDigits: 2}), '0,42', 'ICU: Russian cost 0,42');
  }
  // 7. ES2019 only in the new code paths
  for (const [name, s] of [['ha.js', SRC], ['sleep.js', SLEEP], ['aio.js', AIO]]) {
    const lines = s.split('\n').filter((l) => l.indexOf('11.12.0') >= 0);
    ok(!lines.some((l) => /\?\.|\?\?|\|\|=|&&=/.test(l.replace(/\/\/.*$/, ''))), name + ': no ES2020 syntax on the 11.12.0 lines');
  }
  if (bad.length) { bad.forEach((b) => console.log('FAIL ' + b)); console.log('t_home_ai_1112: ' + bad.length + ' problems of ' + n); process.exit(1); }
  console.log('t_home_ai_1112 OK (' + n + ' checks)');
  process.exit(0);
})().catch((e) => { console.log('FAIL t_home_ai_1112 crashed: ' + (e && e.stack)); process.exit(1); });
