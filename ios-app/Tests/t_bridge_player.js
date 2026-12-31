// 11.2.x: the app's own player bridge (ios-app/Resources/bridge.js TeleNovaNative.player) against the page's side of
// the contract (web/nativeplay.js), in node - no browser, no Mac: caps, open (url, headers, tg, paused), the events the
// app sends ('tn-nplayer') moving the <video> stand-in, seek / fit / close commands (12.0: no cue mirror).
//   node ios-app/Tests/t_bridge_player.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
const bridgeSrc = fs.readFileSync(process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'ios-app', 'Resources', 'bridge.js'), 'utf8');   // 11.4.0: or the Mac app's
const npSrc = fs.readFileSync(path.join(ROOT, 'web', 'nativeplay.js'), 'utf8');

const CAPS = {v: 1, engine: 'vlc', containers: ['mp4', 'mkv', 'avi', 'wmv'], video: ['h264', 'hevc'], audio: ['aac', 'ac3', 'dts', 'truehd'],
  subs: ['srt', 'pgs'], tenbit: true, tg: true, pip: false};

function page() {
  const posted = [], intervals = [], listeners = {};
  const cueEl = {innerHTML: ''};
  const docEl = {classList: {add() {}, remove() {}}, dataset: {}};
  const win = {
    webkit: {messageHandlers: {telenova: {postMessage(o) {
      posted.push(o);
      if (o.op === 'npCaps') return Promise.resolve(CAPS);
      if (o.op === 'npOpen') return Promise.resolve(o.url || (o.tg && o.tg.key) ? {id: 7} : {error: 'source'});
      return Promise.resolve(true);
    }}}},
    addEventListener(n, f) { (listeners[n] = listeners[n] || []).push(f); },
    removeEventListener(n, f) { listeners[n] = (listeners[n] || []).filter((x) => x !== f); },
    dispatchEvent(e) { (listeners[e.type] || []).forEach((f) => f(e)); return true; },
    open() { return null; }, setTimeout, clearTimeout, btoa:   // 11.10.0: nativeplay.js (11.7.0) clears its seek timer through G.clearTimeout
      (s) => Buffer.from(s, "binary").toString("base64"),
    fetch() { return Promise.resolve(null); }
  };
  win.window = win; win.self = win;
  const doc = {documentElement: docEl, readyState: 'complete', head: {appendChild() {}}, getElementById() { return null; },
    createElement() { return {style: {}, setAttribute() {}, remove() {}}; }, addEventListener() {},
    querySelector(q) { return q === '.np-cues' ? cueEl : null; }};
  const ctx = {
    window: win, self: win, navigator: {}, document: doc, URL: {createObjectURL() { return 'blob:x'; }, revokeObjectURL() {}},
    HTMLAnchorElement: function () {}, Blob: function () {}, Map, Set, Promise, JSON, Object, Array, String, Number, Math, isFinite, Error,
    CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; },
    Event: function (type) { this.type = type; },
    setInterval(f) { intervals.push(f); return intervals.length; }, clearInterval() {}, setTimeout, clearTimeout, btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'), Uint8Array, DOMException: Error, Request: function () {}, Response: function () {}
  };
  ctx.HTMLAnchorElement.prototype.click = function () {};
  vm.createContext(ctx);
  vm.runInContext('Object.keys(window).forEach(function(k){ if(!(k in this)) this[k]=window[k]; }, this);', ctx);
  vm.runInContext(bridgeSrc, ctx);
  // nativeplay.js reads self.TeleNovaNative: the bridge put it on window (= self)
  vm.runInContext(npSrc, ctx);
  const send = (detail) => win.dispatchEvent(new ctx.CustomEvent('tn-nplayer', {detail}));
  return {ctx, win, posted, intervals, cueEl, send};
}

function video(doc) {
  const ev = [];
  return {
    ev, ownerDocument: doc, parentNode: {insertBefore() {}}, nextSibling: null, style: {visibility: ''}, volume: 1, muted: false,
    textTracks: [], pause() {}, load() {}, removeAttribute() {},
    dispatchEvent(e) { ev.push(e.type); return true; }
  };
}

(async () => {
  let n = 0;
  const p = page();
  const TNN = p.win.TeleNovaNative;
  const NP = p.win.TNNPlay;
  assert.ok(TNN && TNN.player, 'bridge installs TeleNovaNative.player'); n++;
  assert.ok(Number(TNN.player.v) >= 1, 'player.v >= 1'); n++;
  assert.ok(NP && NP.supported(), 'nativeplay.js sees the bridge'); n++;
  const caps = await NP.caps();
  assert.strictEqual(caps.engine, 'vlc'); n++;
  assert.ok(NP.takes(caps, 'MKV') && NP.takes(caps, 'avi') && !NP.takes(caps, 'xyz')); n++;
  assert.ok(caps.tg, 'tg advertised'); n++;

  // open: url + headers + start position, paused (AI pre-roll)
  const v = video(p.ctx.document);
  const h = await NP.attach(v, 'https://example.com/a.mkv', {at: 125, headers: {Authorization: 'Bearer x', 'User-Agent': 'UA'}, title: 'T', paused: true});
  const open = p.posted.filter((o) => o.op === 'npOpen').pop();
  assert.strictEqual(open.url, 'https://example.com/a.mkv'); n++;
  assert.strictEqual(open.at, 125); n++;
  assert.strictEqual(open.paused, true); n++;
  assert.strictEqual(open.headers.Authorization, 'Bearer x'); n++;
  assert.strictEqual(open.title, 'T'); n++;
  assert.strictEqual(h.engine, 'nshell'); n++;
  assert.ok(p.posted.some((o) => o.op === 'npCmd' && o.id === 7 && o.name === 'pause'), 'paused open: pause sent'); n++;

  // the app's events move the stand-in
  p.send({id: 7, ev: 'ready', dur: 5400.5, w: 3840, h: 2160, tracks: [{id: 1, type: 'audio', lang: 'eng', title: 'English DTS', on: true},
    {id: 2, type: 'sub', lang: 'heb', title: 'Hebrew PGS', on: false}]});
  assert.strictEqual(v.duration, 5400.5); n++;
  assert.strictEqual(v.videoWidth, 3840); n++;
  assert.strictEqual(h.audios()[0].title, 'English DTS'); n++;
  assert.strictEqual(h.subtitles()[0].id, 2); n++;
  p.send({id: 7, ev: 'firstframe', ms: 900});
  p.send({id: 7, ev: 'time', pos: 130.25, buffered: 140, playing: true});
  assert.strictEqual(v.currentTime, 130.25, 'playhead reaches the page (AI subtitles keep sync)'); n++;
  assert.strictEqual(v.paused, false); n++;
  assert.ok(v.ev.indexOf('timeupdate') >= 0); n++;
  p.send({id: 99, ev: 'time', pos: 1});
  assert.strictEqual(v.currentTime, 130.25, 'events of another id are ignored'); n++;

  // commands
  v.currentTime = 600;
  assert.ok(p.posted.some((o) => o.op === 'npCmd' && o.name === 'seek' && o.value === 600)); n++;
  p.send({id: 7, ev: 'state', state: 'seeked'});
  assert.strictEqual(v.seeking, false); n++;
  await h.selectSubtitle(2);
  assert.ok(p.posted.some((o) => o.op === 'npCmd' && o.name === 'sub' && o.value === 2)); n++;
  await TNN.player.cmd(7, 'subUrl', 'https://example.com/he.srt');
  assert.ok(p.posted.some((o) => o.op === 'npCmd' && o.name === 'subUrl' && o.value === 'https://example.com/he.srt')); n++;

  // 12.0: the picture lies under the page: nothing of the page is copied to the app any more (no cue line, no popup), and
  // the page's own next-episode card is used (web/player.js appNext looks for player.next)
  p.cueEl.innerHTML = '<span dir="auto">שלום</span>';
  p.intervals.forEach((f) => { try { f(); } catch (e) { /* other timers */ } });
  p.win.dispatchEvent(new p.ctx.Event('tn-np-cue'));
  assert.strictEqual(p.posted.filter((o) => o.op === 'npCues' || o.op === 'npNext').length, 0); n++;
  assert.strictEqual(typeof TNN.player.next, 'undefined'); n++;
  assert.strictEqual(typeof TNN.fill, 'function', 'the app gives the player the whole screen'); n++;
  await TNN.fill(true);
  assert.ok(p.posted.some((o) => o.op === 'fill' && o.on === true)); n++;
  h.fit(true);
  assert.ok(p.posted.some((o) => o.op === 'npCmd' && o.name === 'fit' && o.value === 'cover'), 'fill the screen reaches the picture'); n++;

  // the end of the file and the close
  p.send({id: 7, ev: 'ended'});
  assert.strictEqual(v.ended, true); n++;
  h.detach();
  assert.ok(p.posted.some((o) => o.op === 'npCmd' && o.id === 7 && o.name === 'close')); n++;

  // a Telegram stream of the page: the key goes to the app, no url
  const v2 = video(p.ctx.document);
  await NP.attach(v2, '', {tg: {key: 'k1', size: 1000, mime: 'video/x-matroska', name: 'a.mkv'}});
  const o2 = p.posted.filter((o) => o.op === 'npOpen').pop();
  assert.strictEqual(o2.tg.key, 'k1'); n++;
  assert.strictEqual(o2.tg.size, 1000); n++;
  assert.strictEqual(o2.url, ''); n++;

  // an error of the app's player: code 4 on the stand-in (the page falls through to the next engine / the card)
  p.send({id: 7, ev: 'error', code: 'vlc', detail: 'x'});
  assert.strictEqual(v2.error.code, 4); n++;
  console.log('t_bridge_player: ' + n + ' checks OK');
})().catch((e) => { console.error('t_bridge_player FAILED:', e && e.stack || e); process.exit(1); });
