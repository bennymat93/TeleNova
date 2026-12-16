// Phone remote: the in-page agent (web/remote_agent.js, docs/PHONE_REMOTE.md 1.9) in node with a small fake DOM -
// no jsdom, no browser. Checks the contract only (entry, text insert / replace with input events, edit ops,
// clip.get answer, password masking, unknown t ignored), so the agent's inner design may change freely.
//   node tests/remote/agent.test.mjs          (skips with exit 0 while web/remote_agent.js does not exist yet)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const AGENT = path.join(ROOT, 'web', 'remote_agent.js');
if (!fs.existsSync(AGENT)) { console.log('skip: web/remote_agent.js not written yet'); process.exit(0); }

const noop = () => {};
function listeners() {
  const L = {};
  return {
    addEventListener(t, f) { (L[t] = L[t] || []).push(f); },
    removeEventListener(t, f) { L[t] = (L[t] || []).filter((x) => x !== f); },
    dispatchEvent(e) { e.target = e.target || this; (L[e.type] || []).slice().forEach((f) => f.call(this, e)); return !e.defaultPrevented; },
    _L: L
  };
}
function el(tag, props = {}) {
  const e = Object.assign(listeners(), {
    tagName: tag.toUpperCase(), nodeName: tag.toUpperCase(), nodeType: 1, style: {}, dataset: {}, children: [], childNodes: [],
    attributes: {}, classList: {add: noop, remove: noop, contains: () => false, toggle: noop}, isContentEditable: false,
    getAttribute(n) { return n in this.attributes ? this.attributes[n] : null; },
    setAttribute(n, v) { this.attributes[n] = String(v); }, removeAttribute(n) { delete this.attributes[n]; },
    hasAttribute(n) { return n in this.attributes; },
    getBoundingClientRect() { return {x: 100, y: 50, left: 100, top: 50, width: 800, height: 60, right: 900, bottom: 110}; },
    focus() { doc.activeElement = this; }, blur() { if (doc.activeElement === this) doc.activeElement = doc.body; },
    click: noop, appendChild(c) { this.children.push(c); return c; }, removeChild: noop, remove: noop, contains: () => false,
    closest: () => null, querySelector: () => null, querySelectorAll: () => [], scrollBy: noop, scrollIntoView: noop, matches: () => false,
    textContent: '', innerText: '', parentElement: null, parentNode: null, ownerDocument: null
  }, props);
  if (tag === 'input' || tag === 'textarea') {
    Object.assign(e, {
      value: e.value || '', selectionStart: 0, selectionEnd: 0, disabled: false, readOnly: false,
      setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; },
      select() { this.selectionStart = 0; this.selectionEnd = this.value.length; },
      setRangeText(s, a, b, mode) {
        if (a == null) { a = this.selectionStart; b = this.selectionEnd; }
        this.value = this.value.slice(0, a) + s + this.value.slice(b);
        const end = a + s.length;
        if (mode === 'end') { this.selectionStart = this.selectionEnd = end; }
        else if (mode === 'select') { this.selectionStart = a; this.selectionEnd = end; }
      }
    });
    if (!e.type) e.type = 'text';
  }
  return e;
}

const posted = [];
const doc = Object.assign(listeners(), {readyState: 'complete', documentElement: el('html'), body: el('body'), head: el('head'),
  hidden: false, visibilityState: 'visible', title: 'BN Stream'});
doc.activeElement = doc.body;
let all = [];
Object.assign(doc, {
  createElement: (t) => el(t), createElementNS: (_, t) => el(t), createTextNode: (s) => ({nodeType: 3, textContent: s}),
  getElementById: (id) => all.find((x) => x.id === id) || null,
  querySelector: (s) => (/input|search|textarea/.test(s) ? all.find((x) => x.tagName === 'INPUT') || null : null),
  querySelectorAll: (s) => (/input|textarea/.test(s) ? all.filter((x) => x.tagName === 'INPUT' || x.tagName === 'TEXTAREA') : []),
  elementFromPoint: () => doc.body, execCommand: () => false, hasFocus: () => true, getSelection: () => ({toString: () => ''})
});
const field = el('input', {id: 'q', type: 'search', placeholder: 'Search'});
const pass = el('input', {id: 'pw', type: 'password', value: 'secret123'});
all = [field, pass];
const win = Object.assign(listeners(), {
  document: doc, navigator: {userAgent: 'node', clipboard: {readText: () => Promise.resolve(''), writeText: () => Promise.resolve()}},
  location: {hash: '#/search', href: 'https://example.invalid/#/search', origin: 'https://example.invalid'},
  innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1,
  webkit: {messageHandlers: {tnRemote: {postMessage(m) { posted.push(typeof m === 'string' ? JSON.parse(m) : m); return Promise.resolve(true); }}}},
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval: noop,
  requestAnimationFrame: (f) => setTimeout(() => f(Date.now()), 0), cancelAnimationFrame: noop,
  getComputedStyle: () => ({display: 'block', visibility: 'visible', overflowY: 'visible', getPropertyValue: () => ''}),
  matchMedia: () => ({matches: false, addListener: noop, addEventListener: noop}),
  localStorage: {getItem: () => null, setItem: noop, removeItem: noop}, sessionStorage: {getItem: () => null, setItem: noop, removeItem: noop},
  MutationObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} disconnect() {} },
  performance: {now: () => Date.now()}, console, JSON, Math, Date, Promise, Object, Array, String, Number
});
class Ev { constructor(type, o = {}) { Object.assign(this, o); this.type = type; this.defaultPrevented = false; } preventDefault() { this.defaultPrevented = true; } stopPropagation() {} stopImmediatePropagation() {} }
Object.assign(win, {Event: Ev, CustomEvent: Ev, KeyboardEvent: Ev, InputEvent: Ev, MouseEvent: Ev, PointerEvent: Ev, WheelEvent: Ev,
  FocusEvent: Ev, CompositionEvent: Ev, HTMLElement: Object, HTMLInputElement: Object, HTMLTextAreaElement: Object, Element: Object, Node: Object});
win.window = win; win.self = win; win.globalThis = win;

const ctx = vm.createContext(win);
vm.runInContext(fs.readFileSync(AGENT, 'utf8'), ctx, {filename: 'remote_agent.js'});
const A = win.TNRemoteAgent;
assert.ok(A && typeof A.onMsg === 'function', 'window.TNRemoteAgent.onMsg');
const tick = () => new Promise((r) => setTimeout(r, 60));
const send = async (m) => { A.onMsg(JSON.stringify(m)); await tick(); };

let n = 0;
const ok = (w) => { n++; console.log('ok  ' + w); };
ok('agent loads in a page, TNRemoteAgent.onMsg present');
await send({t: 'hello', name: 'Pixel 8', n: 1});

let inputs = 0;
field.addEventListener('input', () => inputs++);
field.focus();
await send({t: 'text', s: 'שלום', mode: 'insert'});
assert.equal(field.value, 'שלום'); assert.ok(inputs >= 1, 'input event fired'); ok('text insert into the focused field + input event');
await send({t: 'text', s: ' world', mode: 'insert'});
assert.equal(field.value, 'שלום world'); ok('insert at the caret');
await send({t: 'text', s: 'The Office', mode: 'replace'});
assert.equal(field.value, 'The Office'); ok('replace the whole field');

posted.length = 0;
await send({t: 'clip.get', id: 9});
const clip = posted.find((m) => m.t === 'clip');
assert.ok(clip && clip.id === 9 && clip.s === 'The Office', 'clip answer ' + JSON.stringify(clip)); ok('clip.get -> clip with the same id');

await send({t: 'edit', op: 'clear'});
assert.equal(field.value, ''); ok('edit clear');

await send({t: 'no-such-type'});
ok('unknown t ignored (no throw)');

posted.length = 0;
pass.focus();
pass.dispatchEvent(new Ev('focusin', {target: pass}));
doc.dispatchEvent(new Ev('focusin', {target: pass}));
await tick(); await tick();
const leak = posted.find((m) => JSON.stringify(m).includes('secret123'));
assert.ok(!leak, 'password value never leaves the page'); ok('password field masked');

console.log(n + ' checks passed');
