// 11.5 phone remote: bridge.js TeleNovaNative.remote (iOS, or the Mac app's with a path argument) in node - the ops
// it posts to webkit.messageHandlers.tnRemote (RemoteHost.fromPage) and the agent's string path. No browser, no Mac.
//   node ios-app/Tests/t_bridge_remote.js [mac-app/Resources/bridge.js]
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'ios-app', 'Resources', 'bridge.js'), 'utf8');

function page(withRemote) {
  const posted = [], remote = [], listeners = {};
  const handlers = {telenova: {postMessage(o) { posted.push(o); return Promise.resolve(true); }}};
  if (withRemote) handlers.tnRemote = {postMessage(o) { remote.push(o); return Promise.resolve(typeof o === 'string' ? true : {on: o.op === 'start', op: o.op}); }};
  const win = {
    webkit: {messageHandlers: handlers},
    addEventListener(n, f) { (listeners[n] = listeners[n] || []).push(f); }, removeEventListener() {},
    dispatchEvent(e) { (listeners[e.type] || []).forEach((f) => f(e)); return true; },
    open() { return null; }, fetch() { return Promise.resolve(null); }
  };
  win.window = win; win.self = win;
  const doc = {documentElement: {classList: {add() {}, remove() {}}, dataset: {}}, readyState: 'complete', head: {appendChild() {}},
    getElementById() { return null; }, createElement() { return {style: {}, setAttribute() {}, remove() {}}; }, addEventListener() {},
    querySelector() { return null; }};
  const ctx = {window: win, self: win, navigator: {}, document: doc, URL: {createObjectURL() { return 'blob:x'; }, revokeObjectURL() {}},
    HTMLAnchorElement: function () {}, Blob: function () {}, Map, Set, Promise, JSON, Object, Array, String, Number, Math, isFinite, Error,
    CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; }, Event: function (type) { this.type = type; },
    setInterval() { return 1; }, clearInterval() {}, setTimeout, btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'), Uint8Array, DOMException: Error, Request: function () {}, Response: function () {}};
  ctx.HTMLAnchorElement.prototype.click = function () {};
  vm.createContext(ctx);
  vm.runInContext('Object.keys(window).forEach(function(k){ if(!(k in this)) this[k]=window[k]; }, this);', ctx);
  vm.runInContext(src, ctx);
  return {win, remote, posted};
}

const eq = (a, b) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b);

(async () => {
  let n = 0;
  const old = page(false);
  assert.ok(old.win.TeleNovaNative && !old.win.TeleNovaNative.remote, 'an app without the tnRemote handler offers no remote'); n++;

  const p = page(true);
  const R = p.win.TeleNovaNative.remote;
  assert.ok(R && R.v === 1, 'TeleNovaNative.remote v1'); n++;
  eq(await R.start({always: true}), {on: true, op: 'start'}); n++;
  eq(p.remote.pop(), {op: 'start', always: true}); n++;
  await R.start(); eq(p.remote.pop(), {op: 'start', always: false}); n++;
  await R.info(); eq(p.remote.pop(), {op: 'info'}); n++;
  await R.renew(); eq(p.remote.pop(), {op: 'renew'}); n++;
  await R.revoke('ab12'); eq(p.remote.pop(), {op: 'revoke', id: 'ab12'}); n++;
  await R.stop(); eq(p.remote.pop(), {op: 'stop'}); n++;
  await R.out({t: 'toast', s: 'x'}); assert.strictEqual(p.remote.pop(), '{"t":"toast","s":"x"}'); n++;
  await R.out('{"t":"cursor","x":0.5,"y":0.5,"visible":true}'); assert.strictEqual(typeof p.remote.pop(), 'string'); n++;
  assert.strictEqual(p.posted.filter((o) => String(o.op || '').indexOf('remote') >= 0).length, 0, 'nothing on the telenova handler'); n++;
  console.log('t_bridge_remote: ' + n + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
