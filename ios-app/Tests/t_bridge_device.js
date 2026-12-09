// V10 (track I): runs ios-app/Resources/bridge.js in a fake page (node, no browser, no Mac) and checks the device
// profile part: TeleNovaNative.device from window.__tnDevInit, window.__tnDev -> 'tn-device' (only on a change),
// deviceNow() through the message handler, and that the rest of the bridge still installs.
//   node ios-app/Tests/t_bridge_device.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '..', 'Resources', 'bridge.js'), 'utf8');
const sample = JSON.parse(fs.readFileSync(path.join(__dirname, 'device_sample.json'), 'utf8'));

function page(init) {
  const events = [], posted = [];
  const listeners = {};
  const docEl = {classList: {add() {}}, dataset: {}};
  const win = {
    __tnDevInit: init,
    webkit: {messageHandlers: {telenova: {postMessage(o) {
      posted.push(o);
      if (o.op === 'device') return Promise.resolve(Object.assign({}, sample, {form: 'wide'}));
      return Promise.resolve(true);
    }}}},
    addEventListener(n, f) { (listeners[n] = listeners[n] || []).push(f); },
    dispatchEvent(e) { events.push(e); (listeners[e.type] || []).forEach((f) => f(e)); return true; },
    open() { return null; },
    fetch() { return Promise.resolve(null); }
  };
  win.window = win; win.self = win;
  const ctx = {
    window: win, self: win, navigator: {}, URL: {createObjectURL() { return 'blob:x'; }, revokeObjectURL() {}},
    document: {documentElement: docEl, readyState: 'complete', head: {appendChild() {}}, getElementById() { return null; },
      createElement() { return {}; }, addEventListener() {}},
    HTMLAnchorElement: function () {}, Blob: function () {}, Map, Set, Promise, JSON, Object, Array, String, Number,
    CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; },
    setInterval() { return 0; }, clearInterval() {}, setTimeout, btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'), Uint8Array, DOMException: Error, Request: function () {},
    Response: function () {}
  };
  ctx.HTMLAnchorElement.prototype.click = function () {};
  vm.createContext(ctx);
  // the page's globals are the window's own properties
  vm.runInContext('Object.keys(window).forEach(function(k){ if(!(k in this)) this[k]=window[k]; }, this);', ctx);
  vm.runInContext(src, ctx);
  return {win: ctx.window.TeleNovaNative ? ctx.window : ctx, ctx, events, posted};
}

(async () => {
  let n = 0;
  // 1. profile at document start
  let p = page(sample);
  const N = p.ctx.window.TeleNovaNative || p.ctx.TeleNovaNative;
  assert.ok(N, 'TeleNovaNative installed');
  assert.strictEqual(N.platform, 'ios');
  assert.strictEqual(N.device.v, 1); n++;
  assert.strictEqual(N.device.cls, 'phone'); n++;
  assert.ok(Object.keys(N).indexOf('device') >= 0, 'device is enumerable'); n++;
  // 2. the same profile again: no event; a changed one: one event with it
  const push = p.ctx.window.__tnDev || p.ctx.__tnDev;
  push(JSON.parse(JSON.stringify(sample)));
  assert.strictEqual(p.events.length, 0, 'unchanged profile sends no event'); n++;
  push(Object.assign({}, sample, {form: 'wide'}));
  assert.strictEqual(p.events.length, 1); n++;
  assert.strictEqual(p.events[0].type, 'tn-device'); n++;
  assert.strictEqual(p.events[0].detail.form, 'wide'); n++;
  assert.strictEqual(N.device.form, 'wide'); n++;
  // 3. garbage is ignored
  push(null); push({v: 2}); push('x');
  assert.strictEqual(N.device.form, 'wide'); n++;
  assert.strictEqual(p.events.length, 1); n++;
  // 4. no init (or a wrong version): null until the first push
  p = page({v: 9});
  const N2 = p.ctx.window.TeleNovaNative || p.ctx.TeleNovaNative;
  assert.strictEqual(N2.device, null); n++;
  const d = await N2.deviceNow();
  assert.ok(p.posted.some((o) => o.op === 'device'), 'deviceNow asks the app'); n++;
  assert.strictEqual(d.form, 'wide'); n++;
  assert.strictEqual(N2.device.form, 'wide'); n++;
  assert.strictEqual(p.events.length, 1); n++;
  // 5. the sample has every field the Android profile has (same contract), plus "ios"
  const keys = ['v', 'type', 'cls', 'tv', 'confidence', 'input', 'inputs', 'form', 'folded', 'scale', 'touchMin', 'screen',
    'safe', 'insets', 'policy', 'reasons', 'build', 'ios'];
  keys.forEach((k) => assert.ok(k in sample, 'sample has ' + k));
  ['wDp', 'hDp', 'swDp', 'density', 'dpi', 'pxW', 'pxH', 'inches', 'ratio'].forEach((k) => assert.ok(k in sample.screen, 'screen.' + k));
  ['orientation', 'pip', 'immersive', 'dpad'].forEach((k) => assert.ok(k in sample.policy, 'policy.' + k));
  n++;
  console.log('t_bridge_device: ' + n + ' checks OK');
})().catch((e) => { console.error('t_bridge_device FAILED:', e && e.stack || e); process.exit(1); });
