// Phone remote, host side (web/remote_agent.js) in a small fake DOM: text insertion at the caret / over a selection /
// whole replace (Hebrew, emoji, maxlength), the events the app's search-as-you-type needs, Backspace, edit ops, copy
// from the TV, password masking, keys -> the app's key events, the fallback cursor, state + patches, pairing panel.
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL ' + m); } };

// ---------- fake DOM ----------
class Ev { constructor(type, init) { this.type = type; Object.assign(this, init || {}); this.defaultPrevented = false; } preventDefault() { this.defaultPrevented = true; } }
class Node_ {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.listeners = {}; this.attrs = {}; this.style = {}; this.classList = {contains: () => false}; this.textContent = ''; this.parentElement = null; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  removeEventListener() {}
  dispatchEvent(e) { e.target = e.target || this; (this.listeners[e.type] || []).forEach((f) => f(e)); if (this.parentElement) this.parentElement.dispatchEvent(e); else if (this !== doc && doc) doc.dispatchEvent(e); return !e.defaultPrevented; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  appendChild(c) { c.parentElement = this; this.children.push(c); return c; }
  append(...cs) { cs.forEach((c) => (typeof c === 'string' ? (this.textContent += c) : this.appendChild(c))); }
  getBoundingClientRect() { return {left: 100, top: 50, width: 200, height: 40}; }
  focus() { doc.activeElement = this; }
  closest() { return this.form || null; }
  get isConnected() { return true; }
}
class Input extends Node_ {
  constructor(type, value) { super(type === 'textarea' ? 'textarea' : 'input'); if (type !== 'textarea') this.type = type; this.value = value || ''; this.selectionStart = this.selectionEnd = this.value.length; this.maxLength = -1; this.offsetParent = {}; }
  setRangeText(s, a, b) { this.value = this.value.slice(0, a) + s + this.value.slice(b); this.selectionStart = this.selectionEnd = a + s.length; }
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  select() { this.selectionStart = 0; this.selectionEnd = this.value.length; }
}
const outMsgs = [];
var doc = null;
doc = new Node_('#document');
doc.body = new Node_('body'); doc.head = new Node_('head');
doc.documentElement = {lang: 'en'};
doc.activeElement = doc.body;
doc.createElement = (t) => new Node_(t);
doc.querySelector = (s) => (/search/.test(s) ? searchBox : null);
doc.querySelectorAll = () => [];
doc.elementFromPoint = (x, y) => { lastPoint = [x, y]; return target; };
doc.execCommand = () => false;
let lastPoint = null;
const target = new Node_('button'); target.click = () => { target.clicked = (target.clicked || 0) + 1; };
const searchBox = new Input('search', '');
const loc = {hash: '#/', search: ''};
global.window = global;
Object.assign(global, {document: doc, location: loc, innerWidth: 1000, innerHeight: 500, Event: Ev, KeyboardEvent: Ev, MouseEvent: Ev, CustomEvent: Ev,
  getComputedStyle: () => ({overflowY: 'visible', overflowX: 'visible'}), TNShell: {remoteOut: (s) => outMsgs.push(JSON.parse(s))}, cfg: {lang: 'en'}});
global.self = global;
global.addEventListener = (t, f) => { (global._l = global._l || {})[t] = (global._l[t] || []).concat(f); };
global.removeEventListener = () => {};
global.dispatchEvent = (e) => { ((global._l || {})[e.type] || []).forEach((f) => f(e)); return true; };
require(path.join(WEB, 'remote_agent.js'));
const A = global.TNRemoteAgent, send = (m) => A.onMsg(JSON.stringify(m));
ok(A && typeof A.onMsg === 'function' && A.native, 'agent installed, native bridge seen');

// ---------- text ----------
const f = new Input('text', 'hello'); f.focus();
const seen = [];
['input', 'change', 'compositionend'].forEach((t) => f.addEventListener(t, () => seen.push(t)));
send({t: 'text', s: ' world', mode: 'insert'});
ok(f.value === 'hello world' && f.selectionStart === 11, 'insert at the caret');
ok(seen.includes('input') && seen.includes('change') && seen.includes('compositionend'), 'input / change / compositionend fired');
f.setSelectionRange(0, 5);
send({t: 'text', s: 'שלום', mode: 'insert'});
ok(f.value === 'שלום world', 'insert over a selection (Hebrew)');
send({t: 'text', s: '😀 ok', mode: 'replace'});
ok(f.value === '😀 ok' && f.selectionStart === f.value.length, 'replace whole value (emoji)');
f.maxLength = 6; send({t: 'text', s: 'abcdef', mode: 'insert'});
ok(f.value.length === 6, 'maxlength respected: ' + f.value); f.maxLength = -1;
send({t: 'text', s: 'abc', mode: 'replace'});
f.setSelectionRange(3, 3); send({t: 'key', k: 'Backspace'});
ok(f.value === 'ab' && f.selectionStart === 2, 'Backspace deletes before the caret');
f.setSelectionRange(0, 0); send({t: 'key', k: 'Delete'});
ok(f.value === 'b', 'Delete deletes after the caret');
f.setSelectionRange(0, 0); send({t: 'key', k: 'Backspace'});
ok(f.value === 'b', 'Backspace at the start does nothing');

// ---------- edit ops / clipboard ----------
send({t: 'text', s: 'copy me', mode: 'replace'});
send({t: 'edit', op: 'selectAll'});
ok(f.selectionStart === 0 && f.selectionEnd === 7, 'selectAll');
outMsgs.length = 0; send({t: 'clip.get', id: 7});
ok(outMsgs.some((m) => m.t === 'clip' && m.id === 7 && m.s === 'copy me'), 'clip.get returns the field text');
f.setSelectionRange(5, 7); outMsgs.length = 0; send({t: 'edit', op: 'cut', id: 8});
ok(f.value === 'copy ' && outMsgs.some((m) => m.t === 'clip' && m.s === 'me'), 'cut: removed and sent');
send({t: 'edit', op: 'clear'}); ok(f.value === '', 'clear');
let entered = 0; f.addEventListener('keydown', (e) => { if (e.key === 'Enter') entered++; });
send({t: 'edit', op: 'submit'}); ok(entered === 1, 'submit = Enter on the field');

// ---------- password never leaves ----------
const pw = new Input('password', 'secret'); pw.focus();
outMsgs.length = 0; send({t: 'clip.get', id: 9});
ok(outMsgs.some((m) => m.t === 'clip' && m.s === ''), 'clip.get of a password is empty');
send({t: 'state.get'});
const full = outMsgs.filter((m) => m.t === 'state').pop();
ok(full && full.field && full.field.kind === 'password' && full.field.value === '•••' && !JSON.stringify(full).includes('secret'), 'state masks the password');

// ---------- text with no field: the search box ----------
doc.activeElement = doc.body;
send({t: 'text', s: 'matrix', mode: 'insert'});
ok(searchBox.value === 'matrix' && doc.activeElement === searchBox, 'no focused field: goes to the search box');

// ---------- keys -> the app's key events ----------
const keys = []; doc.addEventListener('keydown', (e) => keys.push(e.key));
doc.activeElement = doc.body;
['Up', 'Enter', 'Back', 'PlayPause', 'ChannelUp', 'Red'].forEach((k) => send({t: 'key', k: k}));
ok(JSON.stringify(keys.slice(-6)) === '["ArrowUp","Enter","GoBack","MediaPlayPause","ChannelUp","ColorF0Red"]', 'keys dispatched: ' + keys.slice(-6));
send({t: 'key', k: 'Home'}); ok(loc.hash === '#/', 'Home = the home screen');
{ const n = keys.length; send({t: 'key', k: 'NotAKey'}); ok(keys.length === n, 'unknown key ignored'); }
send({t: 'nav', to: 'live'}); ok(loc.hash === '#/live', 'nav live');
send({t: 'nav', to: 'javascript:alert(1)'}); ok(loc.hash === '#/live', 'nav refuses anything else');
send({t: 'search', q: 'שלום עולם'}); ok(loc.hash === '#/search/' + encodeURIComponent('שלום עולם'), 'search');
let opened = null; global.addEventListener('tn-open-link', (e) => { opened = e.detail; });
send({t: 'open', url: 'magnet:?xt=urn:btih:abc'}); ok(opened && opened.kind === 'magnet', 'open magnet');
opened = null; send({t: 'open', url: 'javascript:alert(1)'}); ok(opened === null, 'open refuses other schemes');

// ---------- fallback cursor + click ----------
outMsgs.length = 0;
send({t: 'ptrAbs', x: 0.5, y: 0.5});
send({t: 'ptr', dx: 100, dy: -50});
const c = outMsgs.filter((m) => m.t === 'cursor').pop();
ok(c && Math.abs(c.x - 0.6) < 1e-9 && Math.abs(c.y - 0.4) < 1e-9 && c.visible, 'cursor moves by device pixels: ' + JSON.stringify(c));
send({t: 'ptr', dx: -99999, dy: 99999});
const c2 = outMsgs.filter((m) => m.t === 'cursor').pop();
ok(c2.x === 0 && c2.y === 1, 'cursor clamped to the screen');
send({t: 'ptrAbs', x: 0.25, y: 0.5}); send({t: 'click', b: 'left', n: 1});
ok(target.clicked === 1 && lastPoint[0] === 250 && lastPoint[1] === 250, 'click at the cursor');

// ---------- state patches ----------
doc.activeElement = f; outMsgs.length = 0;
send({t: 'state.get'});
f.value = 'x'; outMsgs.length = 0;
A.onMsg('{"t":"bye"}');
// report() is throttled: wait past 33 ms
setTimeout(() => {
  send({t: 'focusNext', dir: 'next'});
  setTimeout(() => {
    const p = outMsgs.filter((m) => m.t === 'statePatch').pop();
    ok(p && p.field && p.field.value === 'x' && !('screen' in p), 'statePatch carries only what changed');
    send({t: 'controllers', n: 0}); ok(!A.active(), 'no controllers: reports stop');
    A.onMsg('not json'); A.onMsg('{"no":"t"}'); ok(true, 'bad input ignored');
    // ---------- settings panel ----------
    TNShell.remoteInfo = () => JSON.stringify({enabled: true, ip: '192.168.1.20', port: 47900, token: 'tok', pin: '482913', name: 'TV', trusted: [{id: 'a', name: 'Pixel 8'}]});
    global.TNQR = require(path.join(WEB, 'remote', 'qr.js'));
    const g = new Node_('div');
    A.settingsPanel(g);
    setTimeout(() => {
      const txt = JSON.stringify(g, (k, v) => (k === 'parentElement' || k === 'listeners' ? undefined : v));
      ok(txt.includes('482913') && txt.includes('Pixel 8') && txt.includes('http://192.168.1.20:47900/r/'), 'settings panel: code, address, trusted phone');
      ok(/<svg/.test(txt), 'settings panel: QR drawn');
      // 29/12: a magnet shared to the app with no TV known plays here instead of being dropped
      { const RA = require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'remote_agent.js'), 'utf8');
        ok(/if \(u\) \{ root\.location\.href = u \+ '\?share='/.test(RA) && /S\.playMagnet\(link\)/.test(RA), 'share target: no TV -> a shared magnet plays in the app'); }
      console.log(fails ? 'PHONE REMOTE AGENT TESTS FAILED ' + fails : 'PHONE REMOTE AGENT TESTS OK');
      process.exit(fails ? 1 : 0);
    }, 20);
  }, 60);
}, 60);
