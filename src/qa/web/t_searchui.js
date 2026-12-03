'use strict';
// node src/qa/web/t_searchui.js - V7.1 (4ז): web/searchui.js (TNFindUI) on a small fake DOM: the picker on the same
// row before the input, the listbox (keyboard / D-pad, Escape), the box changing per type, each box's type list,
// a pasted social link switching to clip with Undo, the description hint, the submit routing (text keeps the box's own
// handler), mic / camera hidden in the app shells, the results page, and every ais_* string in he / en / ru.
const path = require('path');
const assert = require('assert');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0;
const ok = (name) => { n++; console.log('ok', n, name); };

// ------------------------------------------------------------ fake DOM (only what searchui.js uses)
class Ev { constructor(type, o) { this.type = type; Object.assign(this, o || {}); this.defaultPrevented = false; } preventDefault() { this.defaultPrevented = true; } stopPropagation() {} }
class Node_ {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase(); this.children = []; this.parentNode = null; this.attrs = {}; this.listeners = {}; this._text = '';
    this.hidden = false; this.style = {}; this.value = ''; this.disabled = false;
    const self = this;
    this.classList = {add: (...c) => { const s = new Set(self.className.split(' ').filter(Boolean)); c.forEach((x) => s.add(x)); self.className = Array.from(s).join(' '); },
      remove: (...c) => { self.className = self.className.split(' ').filter((x) => x && !c.includes(x)).join(' '); },
      contains: (c) => self.className.split(' ').includes(c), toggle: (c, on) => { if (on === undefined ? !self.classList.contains(c) : on) self.classList.add(c); else self.classList.remove(c); }};
    this.className = '';
  }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this._text = String(v); this.children.forEach((c) => { c.parentNode = null; }); this.children = []; }
  get nextSibling() { if (!this.parentNode) return null; const s = this.parentNode.children; return s[s.indexOf(this) + 1] || null; }
  get firstChild() { return this.children[0] || null; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'type') this.type = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  hasAttribute(k) { return k in this.attrs; }
  appendChild(c) { if (typeof c === 'string') { this._text += c; return c; } if (c.parentNode) c.remove(); c.parentNode = this; this.children.push(c); return c; }
  append(...cs) { cs.forEach((c) => this.appendChild(c)); }
  insertBefore(c, ref) { if (c.parentNode) c.remove(); c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
  remove() { if (this.parentNode) { const s = this.parentNode.children; s.splice(s.indexOf(this), 1); this.parentNode = null; } }
  contains(x) { for (let p = x; p; p = p.parentNode) if (p === this) return true; return false; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter((x) => x !== f); }
  dispatchEvent(e) { (this.listeners[e.type] || []).slice().forEach((f) => f(e)); if (e.type === 'click' && this.onclick) this.onclick(e); return !e.defaultPrevented; }
  click() { this.dispatchEvent(new Ev('click')); }
  focus() { doc.activeElement = this; }
  all() { return this.children.reduce((a, c) => a.concat([c], c.all()), []); }
  querySelector(sel) {
    const m = (e) => (sel[0] === '.' ? e.classList.contains(sel.slice(1)) : sel[0] === '#' ? e.id === sel.slice(1) : e.tagName === sel.toUpperCase());
    return this.all().find(m) || null;
  }
}
const doc = {activeElement: null, head: new Node_('head'), body: new Node_('body'), createElement: (t) => new Node_(t),
  getElementById: (id) => doc.head.all().concat(doc.body.all()).find((e) => e.id === id) || null};
globalThis.document = doc;
globalThis.Event = Ev;
const store = {};
globalThis.localStorage = {getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }};
Object.defineProperty(globalThis, 'navigator', {value: {onLine: true, userAgent: 'Mozilla/5.0 Chrome', maxTouchPoints: 0}, configurable: true, writable: true});
const toasts = [], went = [], searched = [];
const TN = {lang: () => 'he', t: (k) => k, shell: () => 'desktop', toast: (txt, o) => { toasts.push([txt, o]); }, go: (h) => went.push(h),
  hasTmdbKey: () => true, store: {addSearch: (q) => searched.push(q)}, i18n: {add: (o) => { TN.added = o; }}};
globalThis.TN = TN;
const F = require(path.join(WEB, 'aisearch.js'));
F._env = {TN, AI: {keys: () => ({gemini: 'x', claude: '', any: true})}};
globalThis.TNFind = F;
const UI = require(path.join(WEB, 'searchui.js'));
UI._env = {TN, Find: F, document: doc};

function form(submit) {
  const f = new Node_('form');
  const inp = new Node_('input'); inp.setAttribute('type', 'search'); inp.setAttribute('placeholder', 'Search');
  f.append(inp, new Node_('button'));
  f.onsubmit = submit || null;
  doc.body.appendChild(f);
  return {f, inp};
}
const submit = (f) => { const e = new Ev('submit'); f.onsubmit(e); return e; };

(async () => {
  // ---- strings: every ais_* key in he / en / ru, same key set, placeholders %s kept
  const keys = Object.keys(UI.STR.en);
  for (const l of ['he', 'ru']) assert.deepStrictEqual(Object.keys(UI.STR[l]).sort(), keys.slice().sort(), l);
  for (const k of keys) for (const l of ['he', 'en', 'ru']) {
    assert.ok(UI.STR[l][k] && UI.STR[l][k].trim(), l + ' ' + k);
    assert.strictEqual((UI.STR[l][k].match(/%s/g) || []).length, (UI.STR.en[k].match(/%s/g) || []).length, 'placeholders ' + l + ' ' + k);
  }
  for (const m of F.MODES) assert.ok(UI.STR.en['ais_m_' + m], 'mode label ' + m);
  for (const c of Object.values(UI.ERR_KEY)) assert.ok(UI.STR.en[c], c);
  ok('strings: ' + keys.length + ' ais_* keys in he / en / ru, %s counts agree');

  // ---- mount: the button sits right before the input, a listbox of the box's types
  let own = 0;
  const a = form((e) => { e.preventDefault(); own++; });
  const c = UI.mount(a.f, {box: 'hub'});
  assert.ok(c && TN.added && doc.getElementById('ais-css'), 'mounted, strings added, one style');
  const kids = a.f.children;
  assert.strictEqual(kids[kids.indexOf(a.inp) - 1], c.button, 'picker on the same row, before the input');
  assert.strictEqual(c.button.getAttribute('aria-haspopup'), 'listbox');
  assert.strictEqual(c.menu.getAttribute('role'), 'listbox');
  assert.strictEqual(c.menu.children.length, 10);
  assert.ok(c.menu.children.every((b) => b.tagName === 'BUTTON' && b.getAttribute('role') === 'option'));
  assert.strictEqual(UI.mount(a.f, {box: 'hub'}), c, 'mount twice -> the same controller');
  assert.strictEqual(c.mode(), 'text');
  ok('mount: button before the input, 10 options, real buttons');

  // ---- open / keyboard / Escape / choose
  c.button.click();
  assert.strictEqual(c.menu.hidden, false); assert.strictEqual(c.button.getAttribute('aria-expanded'), 'true');
  assert.strictEqual(doc.activeElement, c.menu.children[0], 'focus on the current type');
  c.menu.dispatchEvent(new Ev('keydown', {key: 'ArrowDown'}));
  assert.strictEqual(doc.activeElement, c.menu.children[1]);
  c.menu.dispatchEvent(new Ev('keydown', {key: 'ArrowUp'})); c.menu.dispatchEvent(new Ev('keydown', {key: 'ArrowUp'}));
  assert.strictEqual(doc.activeElement, c.menu.children[9], 'wraps');
  c.menu.dispatchEvent(new Ev('keydown', {key: 'Escape'}));
  assert.strictEqual(c.menu.hidden, true); assert.strictEqual(doc.activeElement, c.button, 'Escape: back to the button');
  c.button.click(); c.menu.dispatchEvent(new Ev('keydown', {keyCode: 10009, key: ''}));
  assert.strictEqual(c.menu.hidden, true, 'TV Back key closes');
  c.button.click(); c.menu.children[1].click();
  assert.strictEqual(c.mode(), 'desc'); assert.strictEqual(c.menu.hidden, true);
  assert.strictEqual(doc.activeElement, a.inp, 'focus moves into the box');
  assert.strictEqual(a.inp.getAttribute('placeholder'), UI.STR.he.ais_ph_desc);
  assert.strictEqual(JSON.parse(store.tn_ais_mode).hub, 'desc', 'the type is remembered per box (not synced)');
  ok('listbox: arrows wrap, Escape / Back close, a choice morphs the box and moves the focus');

  // ---- morph per type
  c.setMode('image', {focus: true});
  const dz = c.dropZone();
  assert.ok(dz && !dz.hidden && a.inp.hidden, 'image: a drop zone instead of the text');
  assert.strictEqual(doc.activeElement, dz._p.choose);
  assert.ok(dz._p.cam.hidden, 'no camera without touch');
  assert.ok(dz._p.rec.hidden, 'no recording for an image');
  c.setMode('clip');
  assert.ok(!dz.hidden && !a.inp.hidden && a.inp.getAttribute('type') === 'url', 'clip: link field + drop zone');
  c.setMode('mood');
  assert.ok(dz.hidden && !a.inp.hidden && a.inp.getAttribute('type') === 'search');
  c.setMode('text');
  assert.strictEqual(a.inp.getAttribute('placeholder'), 'Search', 'text: the box\'s own placeholder back');
  ok('morph: image -> drop zone, clip -> link + drop zone, text types -> the input');

  // ---- submit routing
  a.inp.value = 'matrix';
  submit(a.f);
  assert.strictEqual(own, 1, 'text keeps the box\'s own submit');
  c.setMode('desc'); a.inp.value = 'astronaut on mars grows potatoes';
  submit(a.f);
  assert.strictEqual(own, 1); assert.strictEqual(went.pop(), '#/find/m=desc&q=astronaut+on+mars+grows+potatoes');
  assert.strictEqual(searched.pop(), 'astronaut on mars grows potatoes');
  c.setMode('image');
  submit(a.f);
  assert.strictEqual(went.length, 0, 'image without a file: no navigation');
  assert.strictEqual(dz._p.st.textContent, UI.STR.he.ais_need_file);
  const fid = F.stash({size: 5, name: 'a.png'});
  c.useFile(fid);
  submit(a.f);
  assert.strictEqual(went.pop(), '#/find/m=image&id=' + fid);
  c.setMode('desc'); a.inp.value = '  ';
  submit(a.f);
  assert.strictEqual(went.length, 0); assert.ok(toasts.pop()[0] === UI.STR.he.ais_need_text);
  ok('submit: text -> own handler; desc -> #/find; image needs a file; empty -> a note');

  // ---- paste of a social link in text mode -> clip, Undo goes back; the description hint
  c.setMode('text');
  a.inp.dispatchEvent(new Ev('paste', {clipboardData: {getData: () => 'https://vm.tiktok.com/ZMabcdEF/', files: [], items: []}}));
  await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(c.mode(), 'clip');
  const [txt, o] = toasts.pop();
  assert.strictEqual(txt, UI.STR.he.ais_switched); assert.strictEqual(o.action.label, UI.STR.he.ais_undo);
  o.action.onClick();
  assert.strictEqual(c.mode(), 'text');
  a.inp.dispatchEvent(new Ev('paste', {clipboardData: {getData: () => 'just words', files: [], items: []}}));
  await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(c.mode(), 'text', 'plain text stays');
  a.inp.value = 'a sad movie about a dog waiting at a station';
  a.inp.dispatchEvent(new Ev('input'));
  assert.strictEqual(c.hint.hidden, false);
  c.hint.click();
  assert.strictEqual(c.mode(), 'desc');
  ok('paste a social link -> clip with Undo; six words -> "search by description?"');

  // ---- per-box lists, scope, TV top bar starts in text
  const y = form(() => {}), cy = UI.mount(y.f, {box: 'youtube'});
  assert.deepStrictEqual(cy.menu.children.map((b) => b.getAttribute('data-mode')), ['text', 'desc']);
  const r = form(() => {}), cr = UI.mount(r.f, {box: 'radio'});
  assert.strictEqual(cr.menu.children.length, 1, 'radio: the picker is there, text only');
  const k = form(() => {}), ck = UI.mount(k.f, {box: 'catalog', scope: 'tv'});
  assert.ok(ck.menu.children.map((b) => b.getAttribute('data-mode')).includes('actor'));
  ck.setMode('desc'); k.inp.value = 'chemistry teacher cooks meth in a desert';
  submit(k.f);
  assert.strictEqual(went.pop(), '#/find/m=desc&q=chemistry+teacher+cooks+meth+in+a+desert&s=tv');
  store.tn_ais_mode = JSON.stringify({top: 'image'});
  TN.shell = () => 'tv';
  const tvf = form(() => {}), ct = UI.mount(tvf.f, {box: 'top'});
  assert.strictEqual(ct.mode(), 'text', 'TV top bar starts in text');
  ct.setMode('image');
  assert.ok(ct.dropZone()._p.paste.hidden && ct.dropZone()._p.cam.hidden, 'TV: choose file only');
  TN.shell = () => 'desktop';
  ok('boxes: YouTube text+desc, radio text, catalog scope -> &s=tv, TV top bar text and choose-file only');

  // ---- app shells: no mic, no camera, no voice typing
  globalThis.SpeechRecognition = function () {};
  navigator.maxTouchPoints = 5;
  navigator.mediaDevices = {getUserMedia: () => Promise.reject(new Error('x'))};
  globalThis.MediaRecorder = function () {};
  const web = form(() => {}), cw = UI.mount(web.f, {box: 'hub'});
  assert.ok(web.f.querySelector('.ais-voice'), 'voice typing in a browser');
  cw.setMode('image'); assert.ok(!cw.dropZone()._p.cam.hidden, 'camera on a touch browser');
  cw.setMode('audio'); assert.ok(!cw.dropZone()._p.rec.hidden, 'record in a browser');
  navigator.userAgent = 'Mozilla/5.0 TeleNovaApp/7.0.1 Android';
  const app = form(() => {}), ca = UI.mount(app.f, {box: 'hub'});
  assert.ok(!app.f.querySelector('.ais-voice'), 'no voice typing in the app');
  ca.setMode('image'); assert.ok(ca.dropZone()._p.cam.hidden, 'no camera in the app');
  ca.setMode('audio'); assert.ok(ca.dropZone()._p.rec.hidden, 'no mic in the app');
  assert.ok(!ca.dropZone()._p.choose.hidden, 'choose file stays');
  navigator.userAgent = 'Mozilla/5.0 Chrome';
  ok('app shells (TeleNovaApp/): mic, camera and voice typing hidden, choose file kept');

  // ---- inline results (Telegram box): a chosen title goes back through onText
  const got = [];
  F.run = async () => ({items: [{title: 'The Martian', year: 2015}, {title: 'Gravity', year: 2013}], chips: []});
  const tg = form(() => {}), ctg = UI.mount(tg.f, {box: 'telegram', onText: (s) => got.push(s)});
  ctg.setMode('desc'); tg.inp.value = 'mars potatoes';
  submit(tg.f);
  await new Promise((r2) => setTimeout(r2, 5));
  const inl = tg.f.nextSibling;
  assert.strictEqual(inl.children.length, 2);
  inl.children[0].click();
  assert.deepStrictEqual(got, ['The Martian']); assert.strictEqual(ctg.mode(), 'text');
  ok('Telegram box: AI titles inline, a pick runs the box\'s own search');

  // ---- error texts
  TN.t = undefined;
  assert.ok(UI.errorText({code: 'fmt', kind: 'exr'}).includes('EXR'));
  assert.ok(UI.errorText({code: 'too_big', limit: 50e6}).includes('50 MB'));
  assert.strictEqual(UI.errorText({code: 'nogem'}), UI.STR.he.ais_need_gem);
  assert.strictEqual(UI.errorText({code: 'weird'}), UI.STR.he.ais_none);
  ok('error texts: type and size named, unknown -> "no confident match"');
  console.log('all ' + n + ' passed');
})().catch((e) => { console.error('FAIL', e && e.stack || e); process.exit(1); });
