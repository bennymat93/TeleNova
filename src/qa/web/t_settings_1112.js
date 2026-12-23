'use strict';
// node src/qa/web/t_settings_1112.js - QA round 15 (11.12.0): Settings, Help and first run.
//  * help.js viewer: the first focus never lands on a Back button that the loaded topic disables, and Back / Forward
//    keep the focus inside the viewer when they disable themselves (TV remote)
//  * theme.js picker: the Kav card (V10) moves through the radio group with the arrows like the other cards
//  * device.js: the microphone button of the Android app is named in the page language, also after a change
//  * app.js: the zoom − / + keep the focus at 50 % / 200 %; a Home-row switch keeps the focus after the list redraws
//  * help texts: the Settings topic lists the real tabs, the torrent switch is where the app shows it, light/dark
//    names the real button; the sync texts say what really travels (TMDb key, language) and what stays
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..', '..'), WEB = path.join(ROOT, 'web');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

// ------------------------------------------------------------ a small DOM: enough for help.js / theme.js / device.js
function makeDom() {
  const byId = {};
  const doc = {activeElement: null};
  const match = (e, sel) => {
    let s = sel.trim(), notDis = false;
    if (/:not\(\[disabled\]\)$/.test(s)) { notDis = true; s = s.replace(/:not\(\[disabled\]\)$/, ''); }
    if (notDis && e.disabled) return false;
    let m;
    if ((m = /^\[([\w-]+)="([^"]*)"\]$/.exec(s))) return e.getAttribute(m[1]) === m[2];
    if (s[0] === '.') return e.classList.contains(s.slice(1));
    return e.tagName === s.toUpperCase();
  };
  function mk(tag) {
    const cls = new Set(), attrs = {}, listeners = {};
    let disabled = false;
    const e = {
      tagName: String(tag).toUpperCase(), children: [], parentNode: null, style: {}, textContent: '', offsetParent: {}, lang: '', dir: '',
      classList: {add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : !!f; if (on) cls.add(c); else cls.delete(c); return on; }},
      setAttribute(k, v) { attrs[k] = String(v); if (k === 'id') byId[v] = e; },
      getAttribute: (k) => (k in attrs ? attrs[k] : null),
      removeAttribute(k) { delete attrs[k]; },
      appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = e; e.children.push(c); return c; },
      removeChild(c) { const i = e.children.indexOf(c); if (i >= 0) e.children.splice(i, 1); c.parentNode = null; return c; },
      append(...cs) { cs.forEach((c) => e.appendChild(c)); },
      get firstChild() { return e.children[0] || null; },
      addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
      removeEventListener() {},
      fire(t, ev) { (listeners[t] || []).forEach((f) => f(ev || {preventDefault() {}, stopPropagation() {}})); },
      focus() { if (!disabled) doc.activeElement = e; },
      contains(x) { for (let p = x; p; p = p.parentNode) if (p === e) return true; return false; },
      querySelectorAll(sel) { const out = []; const walk = (p) => { for (const c of p.children) { if (!c.tagName) continue; if (sel.split(',').some((s) => match(c, s))) out.push(c); walk(c); } }; walk(e); return out; },
      querySelector(sel) { return e.querySelectorAll(sel)[0] || null; },
      getBoundingClientRect: () => ({left: 0, top: 0, width: 10, height: 10}),
      scrollIntoView() {},
    };
    Object.defineProperty(e, 'className', {set(v) { String(v).split(' ').filter(Boolean).forEach((c) => cls.add(c)); }, get() { return [...cls].join(' '); }});
    Object.defineProperty(e, 'id', {set(v) { e.setAttribute('id', v); }, get() { return attrs.id || ''; }});
    // a browser drops the focus of an element that gets disabled
    Object.defineProperty(e, 'disabled', {set(v) { disabled = !!v; if (disabled && doc.activeElement === e) doc.activeElement = doc.body; }, get() { return disabled; }});
    Object.defineProperty(e, 'tabIndex', {set(v) { attrs.tabindex = String(v); }, get() { return Number(attrs.tabindex || 0); }});
    return e;
  }
  doc.createElement = (t) => { const e = mk(t); e.ownerDocument = doc; return e; };
  doc.createElementNS = (ns, t) => doc.createElement(t);
  doc.createTextNode = (t) => ({textContent: t, children: []});
  doc.getElementById = (i) => byId[i] || null;
  doc.querySelectorAll = () => [];
  doc.documentElement = doc.createElement('html');
  doc.head = doc.createElement('head'); doc.body = doc.createElement('body');
  doc.documentElement.appendChild(doc.head); doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;
  doc.addEventListener = () => {}; doc.removeEventListener = () => {};
  doc.contains = (x) => doc.documentElement.contains(x);
  return doc;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // ---------------------------------------------------------- help.js viewer (side layout: a computer with a keyboard)
  {
    const document = makeDom(), helpEn = JSON.parse(rd('data/help/en.json'));
    document.documentElement.lang = 'en';
    const win = {document, innerWidth: 1280, pageYOffset: 0, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({matches: true}),
      history: {state: null, pushState() {}, back() {}, replaceState() {}}, location: {hash: ''},
      requestAnimationFrame: (f) => f(), scrollTo() {},
      // the help file arrives after open()'s first-focus timer (30 ms), as on a first visit
      fetch: () => wait(80).then(() => ({ok: true, json: () => Promise.resolve(helpEn)})),
      TN: {lang: () => 'en', shell: () => 'desktop', input: () => 'key'}};
    win.self = win;
    const ctx = Object.assign({}, win, {window: win, setTimeout, clearTimeout, Promise, Event: function () {}, console});
    ctx.self = ctx; ctx.TN = win.TN;
    vm.createContext(ctx);
    vm.runInContext(rd('help.js'), ctx);
    const H = ctx.TNHelp;
    ok(H && typeof H.open === 'function', 'help.js: the viewer runs on the small DOM');
    const ready = H.open('settings');
    await ready; await wait(10);
    const ibs = document.body.querySelectorAll('.tnh-ib');
    const back = ibs.find((b) => b.getAttribute('aria-label') === 'Previous topic'), fwd = ibs.find((b) => b.getAttribute('aria-label') === 'Next topic');
    ok(back && fwd && back.disabled && fwd.disabled, 'help: Back / Forward disabled on the first topic');
    const a = document.activeElement;
    ok(a && a !== document.body && !a.disabled && document.body.contains(a), 'help: the first focus stays on an enabled button of the viewer (was Back, then disabled under the focus)');
    // read a related topic, then go back with the Back button
    const rel = document.body.querySelectorAll('button').find((b) => b.textContent === helpEn.topics.themes.title);
    ok(rel, 'help: the Settings topic links to Themes');
    rel.fire('click');
    ok(!back.disabled && fwd.disabled, 'help: after a second topic Back is enabled');
    back.focus(); back.fire('click');
    ok(back.disabled && !fwd.disabled, 'help: Back reached the first topic');
    ok(document.activeElement === fwd, 'help: the focus moved to Forward when Back disabled itself');
    fwd.fire('click');
    ok(fwd.disabled && document.activeElement === back, 'help: and to Back when Forward disabled itself');
    H.close();
  }

  // ---------------------------------------------------------- theme.js: the Kav card answers the arrows (V10, keyboard)
  {
    const document = makeDom(), mem = {bn_ui_v10: '1'};
    document.documentElement.dir = 'ltr'; document.documentElement.lang = 'en';
    const win = {document, localStorage: {getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; }},
      location: {search: ''}, addEventListener() {}, dispatchEvent() {}, CustomEvent: function () {}, matchMedia: () => ({matches: false})};
    vm.runInNewContext(rd('theme.js'), {window: win, setTimeout: (f) => f(), JSON, Object, Array, String, Math, parseInt, module: undefined});
    const T = win.TNTheme;
    ok(T.uiOn() && T.kav(), 'theme: V10 on a new device shows Kav');
    const host = document.createElement('div'); document.body.appendChild(host);
    T.mountPicker(host);
    const grid = host.querySelector('.tp-grid'), kav = grid.children[0];
    ok(kav.getAttribute('data-theme-id') === 'kav' && kav.tabIndex === 0 && grid.children.slice(1).every((c) => c.tabIndex === -1),
      'theme: Kav is the one tab stop of the group (the other cards are reached with the arrows)');
    let prevented = false;
    kav.focus();
    kav.fire('keydown', {key: 'ArrowRight', preventDefault() { prevented = true; }});
    ok(prevented && document.activeElement === grid.children[1], 'theme: ArrowRight on Kav moves to the next theme');
    grid.children[1].fire('keydown', {key: 'ArrowLeft', preventDefault() {}});
    ok(document.activeElement === kav, 'theme: ArrowLeft comes back to Kav');
    kav.fire('keydown', {key: 'ArrowUp', preventDefault() {}});
    ok(document.activeElement === grid.children[grid.children.length - 1], 'theme: ArrowUp on Kav wraps to the last theme');
  }

  // ---------------------------------------------------------- device.js: the microphone button follows the page language
  {
    const document = makeDom();
    document.documentElement.lang = 'he';                 // index.html, before app.js runs
    const form = document.createElement('form'); form.id = 'search'; document.body.appendChild(form);
    form.insertBefore = (b) => form.appendChild(b);
    let obs = null;
    const G = {document, addEventListener() {}, TeleNovaNative: {voice: () => Promise.resolve('x')},
      MutationObserver: function (f) { this.observe = (el, o) => { obs = {f, el, o}; }; }};
    document.readyState = 'interactive';
    vm.runInNewContext(rd('device.js'), {self: G, globalThis: G, module: undefined});
    const b = document.getElementById('qvoice');
    ok(b && b.getAttribute('aria-label') === 'חיפוש בקול', 'device: the button is made at start (page still in Hebrew)');
    ok(obs && obs.el === document.documentElement && obs.o.attributeFilter.indexOf('lang') >= 0, 'device: the page language is watched');
    document.documentElement.lang = 'en'; obs.f();
    ok(b.title === 'Search by voice' && b.getAttribute('aria-label') === 'Search by voice', 'device: renamed in English when app.js sets the language');
    document.documentElement.lang = 'ru'; obs.f();
    ok(b.title === 'Голосовой поиск', 'device: and in Russian after Settings > Language');
  }

  // ---------------------------------------------------------- app.js: the zoom control keeps the focus at its limits
  {
    const app = rd('app.js');
    const src = app.slice(app.indexOf('function zoomControl() {'), app.indexOf('\nfunction pageMenu()'));
    ok(src.length > 200, 'app.js: zoomControl found');
    const document = makeDom();
    const cfg = {zoom: 190};
    const ctx = {document, cfg, V10: null, N: (k) => k, put() {}, applyZoom() {}, emit() {}, zoomWorks: () => true,      // (23/12: a browser with CSS zoom)
      fitRes: null, applyCfg() {}, shellName: 'desktop',      // (11.15: the size goes through applyCfg: web/fit.js decides shell + zoom)
      ZOOM_MIN: 50, ZOOM_MAX: 200, ZOOM_STEP: 10,
      zoomOf: (x) => { const v = Math.round(Number(String(x).replace('%', '').trim())); return v >= 50 && v <= 200 ? v : (v > 200 ? 200 : v > 0 ? 50 : 100); },
      focusEl: (el) => { el.focus(); return document.activeElement === el; }};
    vm.runInNewContext(src + '\nthis.box = zoomControl();', ctx);
    const [minus, inp, plus] = ctx.box.children;
    plus.focus(); plus.onclick();
    ok(cfg.zoom === 200 && plus.disabled && document.activeElement === minus, 'zoom: at 200 % the focus moves from the disabled + to −');
    cfg.zoom = 60; inp.onchange && (inp.value = '60'); minus.focus(); minus.onclick();
    ok(cfg.zoom === 50 && minus.disabled && document.activeElement === plus, 'zoom: at 50 % the focus moves from the disabled − to +');
    // a Home-row switch: the redrawn row's switch takes the focus
    ok(/sw\.onchange = \(\) => \{ save\(rows\.map\([^\n]*\); const b = hl\.children\[i\]; if \(b\) focusEl\(b\.querySelector\('input'\), true\); \};/.test(app),
      'home rows: the switch of the redrawn row takes the focus back');
  }

  // ---------------------------------------------------------- help and settings texts say what the screens do
  {
    const g = {}; g.self = g; vm.runInNewContext(rd('i18n.js'), g);
    const T = g.I18N.tables;
    const app = rd('app.js'), p2p = rd('p2p.js'), services = rd('services.js');
    const extra = {he: ['מקורות שלי', 'נתוני המערכת', 'מעקב ערנות', 'שלט מהטלפון'], en: ['My sources', 'System stats', 'Sleep watch', 'Phone remote'],
      ru: ['Мои источники', 'Статистика', 'Контроль сна', 'Пульт с телефона']};
    for (const l of ['he', 'en', 'ru']) {
      const raw = rd('data/help/' + l + '.json'), d = JSON.parse(raw), tp = d.topics;
      const tabs = ['general', 'playback', 'accounts', 'data'].map((k) => T[l]['set_' + k]).concat(extra[l], [T[l].set_app]);
      ok(tp.settings.options.map((o) => o[0]).join('|') === tabs.join('|'), l + ': the Settings topic lists the nine real tabs in their order');
      const p2pOn = (p2p.match(new RegExp("p2p_title: '[^']*', p2p_on: '([^']*)'", 'g')) || []).map((x) => x.split("p2p_on: '")[1].slice(0, -1));
      const advs = (services.match(/sv_adv: '([^']*)'/g) || []).map((x) => x.split("'")[1]);
      ok(p2pOn.some((s) => tp.torrents.steps[0].indexOf(s) >= 0) && advs.some((s) => tp.torrents.steps[0].indexOf(s) >= 0) && tp.torrents.steps[0].indexOf(T[l].m_services) >= 0,
        l + ': the torrent switch is named where the app shows it (Accounts & services > Real-Debrid)');
      const tAuto = (app.match(/t_auto: '([^']*)'/g) || []).map((x) => x.split("'")[1]);
      ok(tAuto.some((s) => tp.themes.steps[3].indexOf(s) >= 0), l + ': light/dark: the help names the real "follow the device" button');
      ok(fs.readFileSync(path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'help', 'web', l + '.json'), 'utf8') === raw, l + ': the add-on copy of the help is the same');
    }
    ok(!/The key stays in this browser only|The site language and the theme always stay/.test(app) && !/screen size and theme,/.test(app),
      'app.js: the sync texts no longer call the TMDb key, the language or the theme pack device-only');
    const tw = rd('twins.js');
    ok(/\['tmdb', NOVA, 'tmdb_key'/.test(tw) && /'zoom', 'theme'/.test(tw) && /if \(k === 'lang'\) return/.test(rd('websync.js')),
      'what the texts now say matches the sync tables (tmdb twin, zoom / theme LOCAL, lang in section web)');
  }
  console.log('t_settings_1112 OK (' + n + ' checks)');
})().catch((e) => { console.error('FAIL', e && e.stack || e); process.exit(1); });
