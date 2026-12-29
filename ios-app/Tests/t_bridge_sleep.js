// 11.18.0: bridge.js TNNativeHR (web/sleep.js, contract src/qa/web/sleep/IOS.md) and TeleNovaNative.vpn (web/p2p.js) in
// node: the ops they post, samples and states back to the page, the reasons of a refusal. No browser, no Mac.
//   node ios-app/Tests/t_bridge_sleep.js [mac-app/Resources/bridge.js]
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'ios-app', 'Resources', 'bridge.js'), 'utf8');

const posted = [], answers = {};
const win = {
  webkit: {messageHandlers: {telenova: {postMessage(o) { posted.push(o); const a = answers[o.op]; return a ? a(o) : Promise.resolve(true); }}}},
  addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; }, open() { return null; }, fetch() { return Promise.resolve(null); }};
win.window = win; win.self = win;
const doc = {documentElement: {classList: {add() {}, remove() {}}, dataset: {}}, readyState: 'complete', head: {appendChild() {}}, getElementById() { return null; },
  createElement() { return {style: {}, setAttribute() {}, remove() {}}; }, addEventListener() {}, querySelector() { return null; }};
const ctx = {window: win, self: win, navigator: {}, document: doc, URL: {createObjectURL() { return 'blob:x'; }, revokeObjectURL() {}}, HTMLAnchorElement: function () {}, Blob: function () {},
  Map, Set, Promise, JSON, Object, Array, String, Number, Math, isFinite, Error, CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; }, Event: function (type) { this.type = type; },
  setInterval() { return 1; }, clearInterval() {}, setTimeout, btoa: (s) => Buffer.from(s, 'binary').toString('base64'), atob: (s) => Buffer.from(s, 'base64').toString('binary'), Uint8Array,
  DOMException: Error, Request: function () {}, Response: function () {}};
ctx.HTMLAnchorElement.prototype.click = function () {};
vm.createContext(ctx);
vm.runInContext('Object.keys(window).forEach(function(k){ if(!(k in this)) this[k]=window[k]; }, this);', ctx);
vm.runInContext(src, ctx);

(async () => {
  let n = 0;
  const is = (a, b, m) => { assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m); n++; };
  const H = win.TNNativeHR, ops = () => posted.map((o) => o.op).filter((o) => /^hr|^vpn/.test(o));
  is(H.available(), true, 'offered'); is(ops(), [], 'nothing is asked of Bluetooth before start()');
  win.__tnhr({hr: 1}); win.__tnhrs({connected: true});                            // before start: no listener, no error
  answers.hrStart = () => Promise.resolve({name: 'Polar H10', id: 'X'});
  const got = [], st = [];
  is(await H.start((s) => got.push(s), (s) => st.push(s)), {name: 'Polar H10', id: 'X'}, 'start answers the sensor');
  win.__tnhrs({connected: true}); win.__tnhr({hr: 61, contact: true, rr: [1000], battery: 80});
  is([got, st], [[{hr: 61, contact: true, rr: [1000], battery: 80}], [{connected: true}]], 'samples and states reach the page');
  H.stop(); win.__tnhr({hr: 62});
  is([got.length, ops()], [1, ['hrStart', 'hrStop']], 'stop: told to the app, no later sample');
  answers.hrStart = () => Promise.reject(new Error('bt_off'));
  is(await H.start(null, null).then(() => 'ok', (e) => e.message), 'bt_off', 'the reason arrives as it is');
  answers.vpn = () => Promise.resolve(true); is(await win.TeleNovaNative.vpn(), true);
  answers.vpn = () => Promise.resolve(false); is(await win.TeleNovaNative.vpn(), false);
  answers.vpn = () => Promise.reject(new Error('unknown op')); is(await win.TeleNovaNative.vpn(), null, 'not known');
  console.log('t_bridge_sleep: ' + n + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
