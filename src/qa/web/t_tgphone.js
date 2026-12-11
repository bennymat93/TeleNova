'use strict';
// node t_tgphone.js - 10.0.5: the phone sign-in on a television and the reasons Telegram cannot be reached.
//   1. the phone normaliser of web/tg.js: every digit set, invisible marks, 05X / 5X / +972 / 00972, other countries,
//      the placeholder / label example, what is wrong (empty | chars | short | long | example)
//   2. the phone tab of web/tglogin.js on a TV, with a small fake DOM: the number the IME commits late (no input
//      event), Hebrew digits, "05X-XXXXXXX" (the placeholder) left in the box, empty box; the number is read live on press
//      and sent as +972...; the preview line under the box; the TV hint + QR first
//   3. diagnose(): old browser / wrong clock / blocked network / all fine, and the sentence for each
// No network, no real number: Telegram is never asked.
const fs = require('fs'), path = require('path'), vm = require('vm');
const W = path.join(__dirname, '..', '..', '..', 'web');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const eq = (a, b, m) => ok(a === b, m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');

function loadTG(g) {
  const box = Object.assign({console, Promise, Error, Object, JSON, Number, String, Array, Uint8Array, Map, Math, Boolean, RegExp, Date, setTimeout, clearTimeout,
    navigator: {onLine: true, language: 'he-IL', languages: ['he-IL', 'en']}, location: {protocol: 'https:', hostname: 'example.test', href: 'https://example.test/web/', hash: ''}}, g || {});
  box.globalThis = box;
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(W, 'tg.js'), 'utf8'), box);
  return box;
}

// ---- 1. the normaliser
{
  const TG = loadTG().TG, P = (s, cc) => TG.normalizePhone(s, cc);
  eq(P('0521234568'), '+972521234568', '05X local');
  eq(P('052-123 4568'), '+972521234568', 'dashes and spaces');
  eq(P('521234568'), '+972521234568', '5X without the 0');
  eq(P('+972 52 123 4568'), '+972521234568', '+972 with spaces');
  eq(P('00972521234568'), '+972521234568', '00972');
  eq(P('972521234568'), '+972521234568', '972 without plus');
  eq(P('+9720521234568'), '+972521234568', '+972 0 52 (trunk zero after the code)');
  eq(P('‏+972‎ 52‏-123-4568‎'), '+972521234568', 'invisible direction marks');
  eq(P('ניד'), '', 'letters are no number');
  eq(P('٠٥٢١٢٣٤٥٦٨'), '+972521234568', 'Arabic-Indic digits');
  eq(P('۰۵۲۱۲۳۴۵۶۸'), '+972521234568', 'Persian digits');
  eq(P('０５２１２３４５６８'), '+972521234568', 'full-width digits');
  eq(P('＋972521234568'), '+972521234568', 'full-width plus');
  eq(P('tel:+972521234568'), '+972521234568', 'tel: prefix');
  eq(P('(052) 123-4568'), '+972521234568', 'brackets');
  eq(P('+1 (415) 555-2671'), '+14155552671', 'a US number keeps its code');
  eq(P('4155552671', '1'), '+14155552671', 'US default country, no trunk 0');
  eq(P('07911 123456', '44'), '+447911123456', 'UK default country drops the trunk 0');
  eq(TG.checkPhone('').why, 'empty', 'empty');
  eq(TG.checkPhone('  ‏ ').why, 'empty', 'only blanks and marks');
  eq(TG.checkPhone('05X-XXXXXXX').why, 'chars', 'the placeholder left in the box');
  eq(TG.checkPhone('052-12').why, 'short', 'too short');
  eq(TG.checkPhone('+9725212345678901234').why, 'long', 'too long');
  eq(TG.checkPhone('0521234567').why, 'example', 'the example number of the old label');
  eq(TG.formatPhone('+972521234568'), '+972 52 123 4568', 'shown as it will be sent');
  // the default country follows the browser's region
  eq(loadTG({navigator: {language: 'en-US', languages: ['en-US']}}).TG.normalizePhone('4155552671'), '+14155552671', 'en-US -> +1');
  eq(loadTG({navigator: {language: 'en-US', languages: ['en-US']}}).TG.normalizePhone('052-123-4568'), '+972521234568', 'en-US device, Israeli 05X number: Israel, not +105...');
  eq(loadTG({navigator: {language: 'en-US', languages: ['en-US']}, TN: {lang: () => 'he'}}).TG.normalizePhone('521234568'), '+972521234568', 'Hebrew UI: the default country is Israel');
  eq(loadTG({navigator: {language: 'he', languages: ['he']}}).TG.normalizePhone('0521234568'), '+972521234568', 'no region -> Israel');
  eq(loadTG({navigator: {language: 'ru-RU', languages: ['ru-RU']}}).TG.normalizePhone('9161234567'), '+79161234567', 'ru-RU -> +7');
}

// ---- 2. the phone tab on a TV (fake DOM)
class Node_ {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.attrs = {}; this.listeners = {}; this.className = ''; this.textContent = ''; this.value = ''; this.name = ''; this.type = ''; this.parent = null; this._focus = false; }
  get isConnected() { return true; }
  append(...c) { for (const x of c) { if (x == null) continue; if (typeof x === 'string') { const t = new Node_('#text'); t.textContent = x; this.children.push(t); } else { x.parent = this; this.children.push(x); } } }
  replaceChildren(...c) { this.children = []; this.append(...c); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'inputmode') this.inputmode = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  removeEventListener() {}
  dispatch(t, ev) { for (const f of (this.listeners[t] || [])) f(ev || {}); if (this['on' + t]) this['on' + t](ev || {preventDefault() {}}); }
  focus() { this._focus = true; }
  get classList() { const s = this; return {contains: (c) => (' ' + s.className + ' ').includes(' ' + c + ' '), add: (c) => { s.className += ' ' + c; }, remove() {}, toggle() {}}; }
  all(out) { out = out || []; for (const c of this.children) { out.push(c); c.all(out); } return out; }
  matches(sel) {
    return sel.split(',').some((q) => {
      q = q.trim();
      let m;
      if ((m = /^\.([\w-]+)$/.exec(q))) return this.classList.contains(m[1]);
      if ((m = /^\[([\w-]+)=(\w+)\]$/.exec(q))) return this.attrs[m[1]] === m[2];
      if (q === 'input:not([type=checkbox])') return this.tagName === 'INPUT' && this.type !== 'checkbox';
      if (q === 'textarea') return this.tagName === 'TEXTAREA';
      return this.tagName === q.toUpperCase();
    });
  }
  querySelector(sel) { return this.all().find((x) => x.matches(sel)) || null; }
  querySelectorAll(sel) { return this.all().filter((x) => x.matches(sel)); }
  get elements() { const o = {}; for (const x of this.all()) if (x.name && /^(INPUT|TEXTAREA)$/.test(x.tagName)) o[x.name] = x; return o; }
  text() { return this.textContent + this.children.map((c) => c.text()).join(' '); }
}
async function tab(opt) {
  opt = opt || {};
  const html = new Node_('html'), docEl = html;
  if (opt.tv) { html.className = 'tv'; html.attrs['data-shell'] = 'tv'; }
  const doc = {documentElement: docEl, head: new Node_('head'), getElementById: () => null, createElement: (t) => new Node_(t)};
  const realTG = loadTG().TG;
  const calls = {login: [], answer: []};
  const TG = Object.assign({}, realTG, {
    state: () => 'off', hasApi: () => true, step: () => null, error: () => '', note: () => '', on: () => () => {}, localCopy: () => false,
    login: (how, keep, num) => { calls.login.push({how, keep, num}); return Promise.resolve(); }, answer: (v) => { calls.answer.push(v); },
    hasSession: () => false, apiId: () => '1', cancel: async () => {},
  });
  const view = new Node_('div');
  const TN = {
    i18n: {add() {}}, t: (k, a) => k + (a == null ? '' : ':' + a), page() {}, view: () => view, on: () => () => {}, params: () => ({}),
    registerPage(name, fn) { TN.render = fn; }, tg: async () => TG,
    button: (cls, label, fn) => { const b = new Node_('button'); b.className = cls; b.textContent = label; b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; },
  };
  const g = {TN, document: doc, window: {navigator: {userAgent: opt.ua || 'Mozilla/5.0 (Linux; Android 9; BRAVIA 4K) AppleWebKit/537.36'}, matchMedia: () => ({matches: false})}, sessionStorage: {getItem: () => '', removeItem() {}}, setInterval() { return 1; }, clearInterval() {}, setTimeout, console, alert() {}, location: {reload() {}}};
  g.self = g; g.globalThis = g;
  vm.createContext(g);
  vm.runInContext(fs.readFileSync(path.join(W, 'tglogin.js'), 'utf8'), g);
  await TN.render('', {current: () => true});
  const box = view.children[0];
  return {box, view, TG, calls, press: (b) => b.dispatch('click'), TN};
}
(async () => {
  {
    const t = await tab({tv: true});
    // a TV opens on the QR tab first
    ok(/tgl_qr_start/.test(t.box.text()), 'TV: the QR tab opens first');
    ok(/tgl_diag_btn/.test(t.box.text()), 'the connection check is on the QR tab');
    // switch to the phone tab
    const chips = t.box.querySelectorAll('button').filter((b) => /tgl_tab_phone/.test(b.textContent));
    ok(chips.length === 1, 'a phone tab exists');
    t.press(chips[0]);
    const txt = () => t.box.text();
    ok(/tgl_tv_qr/.test(txt()), 'TV: the phone tab suggests the QR code');
    const inp = () => t.box.querySelector('input:not([type=checkbox])');
    const form = () => t.box.querySelector('form');
    ok(inp().type === 'tel' && inp().inputmode === 'tel' && inp().dir === 'ltr', 'the box is type=tel, inputmode=tel, dir=ltr');
    ok(!/\d{7}/.test(inp().placeholder) && /X/.test(inp().placeholder), 'the placeholder is no number that could be taken for a value: ' + inp().placeholder);
    const err = () => (t.box.querySelector('.tgerr') || {}).textContent;
    const go = () => form().dispatch('submit', {preventDefault() {}});
    // empty box: its own message, no request
    go();
    ok(t.calls.login.length === 0, 'empty box: nothing sent');
    ok(/e_phone_empty/.test(err()), 'empty box: says no number was typed (not "invalid"): ' + err());
    // the placeholder text itself
    inp().value = '05X-XXXXXXX'; go();
    ok(t.calls.login.length === 0 && /e_phone_chars/.test(err()), 'the placeholder text typed back is "not digits": ' + err());
    // the example of the old label
    inp().value = '0521234567'; go();
    ok(t.calls.login.length === 0 && /e_phone_example/.test(err()), 'the old example number is told to be an example: ' + err());
    // an IME that commits with no input event: the value is read live on press
    inp().value = '052-123-4568'; go();
    ok(t.calls.login.length === 1 && t.calls.login[0].how === 'phone' && t.calls.login[0].num === '+972521234568', 'read live on press and sent as +972...: ' + JSON.stringify(t.calls.login));
  }
  {
    const t = await tab({tv: true});
    t.press(t.box.querySelectorAll('button').filter((b) => /tgl_tab_phone/.test(b.textContent))[0]);
    const inp = () => t.box.querySelector('input:not([type=checkbox])');
    // Hebrew-keyboard / Arabic-Indic digits + marks from a TV keyboard
    inp().value = '‎٠٥٢-١٢٣٤٥٦٨'; t.box.querySelector('form').dispatch('submit', {preventDefault() {}});
    ok(t.calls.login.length === 1 && t.calls.login[0].num === '+972521234568', 'Arabic-Indic digits with a mark: ' + JSON.stringify(t.calls.login));
    // the preview line follows the box, also after compositionend
    const t2 = await tab({tv: true});
    t2.press(t2.box.querySelectorAll('button').filter((b) => /tgl_tab_phone/.test(b.textContent))[0]);
    const i2 = t2.box.querySelector('input:not([type=checkbox])');
    i2.value = '0521234568'; i2.dispatch('compositionend', {});
    await new Promise((r) => setTimeout(r, 5));
    ok(/tgl_will:\+972 52 123 4568/.test(t2.box.text()), 'preview shows the number as it will be sent: ' + t2.box.text().slice(0, 200));
    // QR button of the TV hint goes back to the QR tab
    const hint = t2.box.querySelectorAll('button').filter((b) => /tgl_tv_qr_go/.test(b.textContent))[0];
    ok(!!hint, 'TV hint has a button to the QR code');
    t2.press(hint);
    ok(/tgl_qr_start/.test(t2.box.text()), 'the hint button switches to the QR tab');
  }
  {
    const t = await tab({tv: false, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120'});
    t.press(t.box.querySelectorAll('button').filter((b) => /tgl_tab_phone/.test(b.textContent))[0]);
    ok(!/tgl_tv_qr/.test(t.box.text()), 'not a TV: no QR-first hint');
  }
  {
    // a TV browser that is not our shell: recognised by its user agent
    const t = await tab({tv: false, ua: 'Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7233) AppleWebKit/537.36 Silk/90'});
    ok(/tgl_qr_start/.test(t.box.text()), 'Fire TV browser by user agent: QR tab first');
  }

  // ---- 3. diagnose
  const ws = (behaviour) => function WS(url) {
    const self = this; this.url = url; this.close = () => {};
    setTimeout(() => { const b = behaviour(url); if (b === 'open') self.onopen && self.onopen(); else if (b === 'error') { self.onerror && self.onerror(); } }, 1);
  };
  const resp = (date) => ({headers: {get: (k) => (k === 'date' ? date : null)}});
  const base = () => ({WebSocket: ws(() => 'open'), BigInt, crypto: {getRandomValues() {}}, TextDecoder, TextEncoder,
    fetch: async () => resp(new Date().toUTCString()), AbortController});
  {
    const g = loadTG(base()), d = await g.TG.diagnose({ms: 300});
    ok(d.reason === null && d.reachable.length === 5, 'all fine: no reason, five DCs answer');
  }
  {
    const b = base(); b.BigInt = undefined;
    const g = loadTG(b), d = await g.TG.diagnose({ms: 300});
    ok(d.reason && d.reason.why === 'old' && d.reason.missing.includes('BigInt'), 'no BigInt: old browser');
    ok(/tge_old:BigInt/.test(g.TG.reasonText(d.reason)), 'old browser sentence');
  }
  {
    const b = base(); b.fetch = async () => resp(new Date(Date.now() + 3 * 86400000).toUTCString());
    const g = loadTG(b), d = await g.TG.diagnose({ms: 300});
    ok(d.reason && d.reason.why === 'clock', 'a clock 3 days off: wrong clock');
    ok(/tge_clock/.test(g.TG.reasonText(d.reason)), 'clock sentence');
  }
  {
    const b = base(); b.WebSocket = ws(() => 'error');
    const g = loadTG(b), d = await g.TG.diagnose({ms: 300});
    ok(d.reason && d.reason.why === 'blocked' && !d.reachable.length, 'site loads, every DC refuses: blocked network');
    ok(/tge_blocked/.test(g.TG.reasonText(d.reason)), 'blocked sentence');
  }
  {
    // a TV that boots with its factory date: the site's HTTPS fails too, the date alone tells
    class OldDate extends Date { static now() { return Date.UTC(2026, 6, 19); } }
    const b = base(); b.WebSocket = ws(() => 'error'); b.fetch = async () => { throw new Error('tls'); }; b.Date = OldDate;
    const g = loadTG(b), d = await g.TG.diagnose({ms: 300});
    ok(d.reason && d.reason.why === 'clock', 'clock before the build date: wrong clock even when nothing loads (' + JSON.stringify(d.reason) + ')');
  }
  {
    const b = base(); b.WebSocket = ws(() => 'error'); b.fetch = async () => { throw new Error('offline'); };
    const g = loadTG(b), d = await g.TG.diagnose({ms: 300});
    ok(d.reason && d.reason.why === 'offline', 'nothing reachable at all: no internet');
  }
  {
    const b = base(); b.WebSocket = ws((u) => (/venus|flora/.test(u) ? 'open' : 'error'));
    const g = loadTG(b), d = await g.TG.diagnose({ms: 300});
    ok(d.reason === null && d.reachable.slice().sort().join() === '2,5', 'only some DCs answer: no reason, they are listed: ' + d.reachable);
  }
  console.log(fails ? 't_tgphone: ' + fails + ' FAILED of ' + n : 't_tgphone OK (' + n + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('t_tgphone crashed', e && e.stack || e); process.exit(1); });
