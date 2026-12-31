'use strict';
// node t_applink.js - 10.0.2: a link that reached the app from outside (event 'tn-open-link') is played / added for real:
// web/services.js openAppLink (magnet -> Real-Debrid, stremio:// -> asks, then adds the server) and the wiring in app.js,
// player.js (Telegram stream in the app's own player, app PiP / cast) and tgplay.js (TNShell.saveStream).
const fs = require('fs'), path = require('path'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');

(async () => {
  const toasts = [], saved = [], played = [];
  let list = [], asked = null, answer = true, provs = {};
  const noop = () => {}, kv = {};
  const TN = new Proxy({
    i18n: {add: noop}, registerPage: noop, settings: {get: () => '', set: noop},
    get: (k, d) => (k === 'sources_addons' ? list.slice() : k in kv ? kv[k] : d), put: (k, v) => { kv[k] = v; },
    t: (k) => k, toast: (m) => toasts.push(m),
    registerProvider: (name, o) => { provs[name] = o; },
    provider: async (name) => {
      if (name === 'sources') return {addonBase: (u) => { const s = String(u).replace(/^stremio:\/\//i, 'https://').replace(/\/manifest\.json$/i, ''); return /^https:\/\/[^\s/]+/.test(s) ? s : ''; },
        addons: () => list.slice(), setAddons: (l) => { list = l.slice(); saved.push(l); }};
      if (name === 'addons') return provs.addons;
      if (name === 'rd') return {hasToken: () => true, magnet: async (u) => { played.push(u); }};
      if (name === 'drives') return {play: noop};
      throw new Error('no ' + name);
    },
    confirm: async (o) => { asked = o; return answer; },
  }, {get: (t, k) => (k in t ? t[k] : noop)});
  const fetch = async (u) => (/example\.com\/manifest\.json$/.test(u) ? {ok: true, status: 200, headers: {get: () => null}, text: async () => JSON.stringify({id: 'x', name: 'Ex', resources: ['stream']})} : Promise.reject(new Error('net')));
  const ctx = {TN, document: {}, window: {}, self: {}, URL, fetch, AbortController, setTimeout, clearTimeout};
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(src('services.js').replace('if (typeof module === \'object\' && module.exports) { module.exports = core; return; }', ''), ctx);
  vm.runInContext(src('addons.js'), ctx);          // the list of add-ons: what a stremio:// link is added to
  const S = provs.services;
  ok(S && typeof S.openAppLink === 'function', 'services provider has openAppLink');
  ok(await S.openAppLink('stremio://example.com/manifest.json', 'stremio') === true, 'stremio link handled');
  ok(asked && asked.text === 'https://example.com', 'the viewer is asked with the server address');
  ok(list.length === 1 && list[0] === 'https://example.com' && toasts.includes('sv_addon_added'), 'accepted: the server is added');
  toasts.length = 0;
  await S.openAppLink('stremio://example.com/manifest.json', 'stremio');
  ok(list.length === 1 && toasts.includes('sv_addon_have'), 'a second time: already in the list');
  answer = false; asked = null;
  await S.openAppLink('stremio://other.example/manifest.json', 'stremio');
  ok(list.length === 1, 'declined: nothing added');
  toasts.length = 0;
  ok(await S.openAppLink('stremio://', 'stremio') === true && toasts.includes('sv_addon_bad'), 'a broken stremio link says so');
  ok(await S.openAppLink('magnet:?xt=urn:btih:' + 'a'.repeat(40), 'magnet') === true && played.length === 1, 'a magnet goes to Real-Debrid');
  ok(await S.openAppLink('', 'magnet') === false, 'empty link: not handled');
  ok(await S.openAppLink('https://x.example/page', 'other') === false, 'other kinds are left to the page');

  const app = src('app.js'), pj = src('player.js'), tg = src('tgplay.js'), sw = src('sw.js'), ix = src('index.html');
  ok(/addEventListener\('tn-open-link'/.test(app) && /S\.openAppLink\(/.test(app), 'app.js listens for tn-open-link');
  ok(/native: nat\.caps, compat: false/.test(pj) && /caps\.tg/.test(pj) && /tg: th/.test(pj), 'player.js: Telegram file -> the app player only when caps.tg');
  ok(/natPip\(\)/.test(pj) && /natCast\(\)/.test(pj), 'player.js: the app PiP / cast buttons');
  ok(/saveStream\(nm, src\.size/.test(tg) && /canSaveBig = \(\) => typeof window\.showSaveFilePicker === 'function' \|\| !!shellSink\(\)/.test(tg), 'tgplay.js: TNShell.saveStream branch');
  ok(/'device\.js'/.test(sw) && /src="device\.js"/.test(ix), 'device.js is in the page and the service worker cache');
  console.log(bad ? 't_applink FAILED' : 't_applink OK (' + n + ' checks)');
  process.exit(bad ? 1 : 0);
})();
