// 6.7.5 (P1): web/nativeplay.js - the app shells' player bridge. Inert without a bridge; with one, the same <video>
// properties and events as the built-in engine; an error from the native side falls through (code 4).
'use strict';
const path = require('path');
const assert = require('assert');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- a small page: window events, a document, a <video>
const win = new EventTarget();
globalThis.addEventListener = win.addEventListener.bind(win);
globalThis.removeEventListener = win.removeEventListener.bind(win);
const classes = new Set();
const made = [];
const doc = {
  documentElement: {classList: {add: (c) => classes.add(c), remove: (c) => classes.delete(c)}},
  createElement: () => { const e = {style: {}, setAttribute() {}, removed: false, remove() { this.removed = true; }, innerHTML: ''}; made.push(e); return e; },
};
globalThis.document = doc;
function video() {
  const v = new EventTarget();
  Object.assign(v, {ownerDocument: doc, style: {visibility: ''}, volume: 1, muted: false, textTracks: [], parentNode: {insertBefore() {}}, calls: [],
    pause() { this.calls.push('pause'); }, load() { this.calls.push('load'); }, removeAttribute(a) { this.calls.push('rm:' + a); }, play() { this.calls.push('play'); }});
  v.seen = [];
  for (const ev of ['durationchange', 'loadedmetadata', 'loadeddata', 'canplay', 'play', 'playing', 'pause', 'timeupdate', 'waiting', 'seeking', 'seeked', 'ended', 'error', 'volumechange', 'ratechange'])
    v.addEventListener(ev, () => v.seen.push(ev));
  return v;
}
const send = (detail) => win.dispatchEvent(new CustomEvent('tn-nplayer', {detail}));

const N = require(path.join(__dirname, '..', '..', '..', 'web', 'nativeplay.js'));

(async () => {
  // ---- no bridge / an old bridge: nothing
  ok(N.supported() === false && globalThis.TNNPlay === N, 'no bridge: not supported; self.TNNPlay is the module');
  ok(await N.caps() === null, 'no bridge: no caps');
  let err = null;
  try { await N.attach(video(), 'https://a.example/f.mkv', {}); } catch (e) { err = e; }
  ok(err && err.code === 'unsupported', 'no bridge: attach refuses');
  globalThis.TeleNovaNative = {player: {v: 0, open() {}, cmd() {}}};
  ok(N.supported() === false && await N.caps() === null, 'a bridge with v:0 is not used');
  globalThis.TeleNovaNative = {player: {v: 1}};
  ok(N.supported() === false, 'a bridge without open / cmd is not used');
  globalThis.TeleNovaNative = {};
  ok(N.supported() === false, 'a shell without a player is not used');

  // ---- a bridge
  const cmds = [], opens = [];
  let nextOpen = () => ({id: 7});
  let capsCalls = 0;
  globalThis.TeleNovaNative = {player: {v: 1,
    caps: async () => { capsCalls++; return {v: 1, engine: 'media3', containers: ['MKV', 'avi', 'ts'], video: ['hevc'], audio: ['ac3', 'dts'], tg: true, pip: 1}; },
    open: async (o) => { opens.push(o); return nextOpen(o); },
    cmd: async (id, name, value) => { cmds.push([id, name, value]); }}};
  ok(N.supported() === true, 'a v1 bridge is supported');
  const caps = await N.caps();
  eq(caps, {v: 1, engine: 'media3', containers: ['mkv', 'avi', 'ts'], video: ['hevc'], audio: ['ac3', 'dts'], tg: true, pip: true}, 'caps, lower case');
  await N.caps();
  ok(capsCalls === 1, 'caps are asked once');
  ok(N.takes(caps, 'MKV') && !N.takes(caps, 'mp4') && !N.takes(null, 'mkv') && !N.takes(caps, ''), 'takes()');

  // ---- attach: the same element, the same events
  const v = video();
  const h = await N.attach(v, 'https://a.example/f.mkv', {at: 42, title: 'T', langs: ['he', 'en'], mime: 'video/x-matroska'});
  eq(opens[0], {url: 'https://a.example/f.mkv', at: 42, live: false, mime: 'video/x-matroska', headers: null, title: 'T', langs: ['he', 'en'], tg: null}, 'open() gets the address and the resume point');
  ok(h.engine === 'nshell' && typeof h.detach === 'function' && typeof h.subtitles === 'function' && typeof h.selectAudio === 'function' && h.suspended() === false, 'the handle has the engine handle\'s shape');
  ok(classes.has('nplay') && v.style.visibility === 'hidden' && v.calls.includes('pause') && v.calls.includes('rm:src'), 'the element goes quiet, html.nplay is set');
  eq([v.currentTime, v.readyState, v.paused, isNaN(v.duration)], [42, 0, false, true], 'before ready: the resume point, no duration');
  send({id: 99, ev: 'ready', dur: 5});
  ok(v.readyState === 0, 'an event of another player is ignored');
  send({id: 7, ev: 'ready', dur: 3600, w: 1920, h: 1080, tracks: [{id: 1, type: 'audio', lang: 'en', title: 'AC3 5.1', on: true}, {id: 2, type: 'audio', lang: 'he'}, {id: 3, type: 'sub', lang: 'he', title: 'Hebrew'}]});
  eq([v.duration, v.videoWidth, v.videoHeight, v.readyState], [3600, 1920, 1080, 1], 'ready: duration and size');
  ok(v.seen.includes('durationchange') && v.seen.includes('loadedmetadata'), 'ready fires loadedmetadata');
  eq(h.audios(), [{id: 1, lang: 'en', title: 'AC3 5.1', on: true}, {id: 2, lang: 'he', title: '', on: false}], 'audio tracks');
  eq(h.subtitles(), [{id: 3, lang: 'he', title: 'Hebrew', on: false}], 'subtitle tracks');
  send({id: 7, ev: 'firstframe', ms: 380});
  ok(v.readyState === 4 && v.seen.includes('canplay') && v.seen.includes('playing'), 'firstframe: canplay and playing');
  // events move the clock
  send({id: 7, ev: 'time', pos: 43.5, buffered: 60, playing: true});
  eq([v.currentTime, v.buffered.length, v.buffered.end(0), v.paused], [43.5, 1, 60, false], 'time moves the clock and the buffer');
  ok(v.seen.includes('timeupdate'), 'timeupdate fired');
  send({id: 7, ev: 'time', pos: 44, buffered: 61, playing: false});
  ok(v.paused === true && v.seen.includes('pause'), 'the native side paused: the element says so');
  v.seen.length = 0;
  v.play();
  ok(v.paused === false && v.seen.includes('play') && cmds.some((c) => c[1] === 'play'), 'play() goes to the bridge');
  v.pause();
  ok(v.paused === true && cmds.some((c) => c[1] === 'pause'), 'pause() goes to the bridge');
  // seek
  v.currentTime = 600;
  ok(v.seeking === true && v.currentTime === 600 && cmds.some((c) => c[1] === 'seek' && c[2] === 600), 'a jump goes to the bridge');
  send({id: 7, ev: 'time', pos: 44.2, playing: false});
  ok(v.currentTime === 600, 'the old place does not come back while the jump is in flight');
  send({id: 7, ev: 'state', state: 'seeked'});
  ok(v.seeking === false && v.seen.includes('seeked'), 'seeked');
  send({id: 7, ev: 'state', state: 'buffering'});
  ok(v.seen.includes('waiting'), 'buffering fires waiting');
  // 11.7.0: two jumps in a row: the backstop timer of the FIRST one does not end the second one early
  {
    const timers = new Map(); let tid = 0;
    const st0 = globalThis.setTimeout, ct0 = globalThis.clearTimeout;
    globalThis.setTimeout = (f) => { timers.set(++tid, f); return tid; };
    globalThis.clearTimeout = (id) => { timers.delete(id); };
    try {
      v.currentTime = 100;
      const first = tid;
      v.currentTime = 200;
      ok(!timers.has(first) && timers.size === 1, 'a new jump replaces the old backstop timer');
      send({id: 7, ev: 'state', state: 'seeked'});
      ok(timers.size === 0 && v.seeking === false, 'a real seeked clears the backstop');
      v.currentTime = 300;
      [...timers.values()].forEach((f) => f());
      ok(v.seeking === false, 'without a seeked the backstop still ends the jump');
    } finally { globalThis.setTimeout = st0; globalThis.clearTimeout = ct0; }
  }
  // volume, mute, rate, tracks
  v.volume = 0.4; v.muted = true; v.playbackRate = 1.5;
  eq([v.volume, v.muted, v.playbackRate], [0.4, true, 1.5], 'volume, mute and rate read back');
  ok(cmds.some((c) => c[1] === 'volume' && c[2] === 0.4) && cmds.some((c) => c[1] === 'mute' && c[2] === true) && cmds.some((c) => c[1] === 'rate' && c[2] === 1.5), 'and go to the bridge');
  await h.selectAudio(2); await h.selectSubtitle(3);
  ok(h.audios()[1].on && !h.audios()[0].on && h.subtitles()[0].on && cmds.some((c) => c[1] === 'audio' && c[2] === 2) && cmds.some((c) => c[1] === 'sub' && c[2] === 3), 'track choice');
  // cues: native text lines are drawn by the page, escaped; the page's own subtitle wins
  const cueEl = made[made.length - 1];
  send({id: 7, ev: 'cues', lines: ['<i>Hello</i> <script>x</script>']});
  ok(/<i>Hello<\/i>/.test(cueEl.innerHTML) && !/<script/.test(cueEl.innerHTML), 'native text cues are drawn safely: ' + cueEl.innerHTML);
  v.textTracks = [{mode: 'showing', cues: [{startTime: 590, endTime: 610, text: 'שלום'}]}];
  send({id: 7, ev: 'time', pos: 600.5, playing: true});
  send({id: 7, ev: 'state', state: 'seeked'});
  ok(/שלום/.test(cueEl.innerHTML) && !/Hello/.test(cueEl.innerHTML), 'an external subtitle of the page is drawn instead');
  // ended
  send({id: 7, ev: 'ended'});
  ok(v.ended === true && v.paused === true && v.seen.includes('ended'), 'ended');
  // an error falls through: MediaError-like code 4, an 'error' event, no address in the message
  v.seen.length = 0;
  send({id: 7, ev: 'error', code: 'decoder', detail: 'cannot open https://a.example/f.mkv?token=abc now'});
  ok(v.error && v.error.code === 4 && v.seen.includes('error') && !/a\.example|token/.test(v.error.message), 'a native error falls through as code 4: ' + (v.error && v.error.message));
  // detach: everything back
  h.detach();
  ok(!classes.has('nplay') && v.style.visibility === '' && cueEl.removed && cmds.some((c) => c[0] === 7 && c[1] === 'close'), 'detach closes the native player and restores the page');
  ok(v.volume === 1 && v.muted === false && typeof v.play === 'function', 'the element\'s own properties are back');
  const before = v.seen.length;
  send({id: 7, ev: 'time', pos: 1, playing: true});
  ok(v.seen.length === before, 'no event after detach');
  h.detach();
  ok(true, 'detach twice is harmless');

  // ---- a refused open: the element is not touched
  nextOpen = () => ({error: 'unsupported'});
  const v2 = video();
  err = null;
  try { await N.attach(v2, 'https://a.example/x.rm', {}); } catch (e) { err = e; }
  ok(err && err.code === 'unsupported' && v2.calls.length === 0 && !classes.has('nplay') && v2.style.visibility === '', 'a refused open leaves the element as it was');
  nextOpen = () => { throw new Error('boom https://secret.example/x'); };
  err = null;
  try { await N.attach(video(), 'https://a.example/x.mkv', {}); } catch (e) { err = e; }
  ok(err && err.code === 'source' && !/secret/.test(err.message), 'a bridge that throws reads as "source"');
  nextOpen = () => ({error: 'weird'});
  err = null;
  try { await N.attach(video(), 'u', {}); } catch (e) { err = e; }
  ok(err && err.code === 'source', 'an unknown refusal reads as "source"');

  // ---- a Telegram stream goes by key, never by address
  nextOpen = () => ({id: 8});
  const v3 = video();
  const h3 = await N.attach(v3, '/tgstream/abc', {live: false, tg: {key: 'abc', size: 1000, mime: 'video/x-matroska', name: 'f.mkv'}});
  eq([opens[opens.length - 1].url, opens[opens.length - 1].tg], ['', {key: 'abc', size: 1000, mime: 'video/x-matroska', name: 'f.mkv'}], 'a Telegram stream is opened by key');
  h3.detach();

  // ---- 11.17.0: the lines' clock runs on between two words of the app; currentTime stays the app's word
  {
    nextOpen = () => ({id: 21});
    const w = video(), hw = await N.attach(w, 'https://x.example/c.mkv', {});
    const say = (d) => win.dispatchEvent(new CustomEvent('tn-nplayer', {detail: Object.assign({id: 21}, d)}));
    say({ev: 'ready', dur: 100, w: 1, h: 1, tracks: []}); say({ev: 'firstframe'});
    say({ev: 'time', pos: 10, playing: true});
    await new Promise((r) => setTimeout(r, 220));
    const a = hw.cueTime();
    ok(a > 10.15 && a < 10.6 && w.currentTime === 10, 'the cue clock runs on (' + a.toFixed(2) + '), currentTime does not');
    say({ev: 'time', pos: 10.5, playing: true});
    ok(hw.cueTime() >= a && hw.cueTime() <= 10.55, 'a small difference is smoothed, never backwards');
    say({ev: 'time', pos: 40, playing: true});
    ok(Math.abs(hw.cueTime() - 40) < 0.1, 'a jump is taken at once');
    say({ev: 'state', state: 'paused'});
    await new Promise((r) => setTimeout(r, 120));
    eq(hw.cueTime(), 40, 'held: the clock stands');
    hw.detach();
  }

  // ---- TNNPlay.tgInfo / tgRead
  const bytes = new Uint8Array(3000).map((_, i) => i % 251);
  const reads = [];
  const posts = [];
  globalThis.TN = {provider: async (name) => (name === 'tgplay' ? {
    bridgeInfo: (k) => (k === 'abc' ? {size: 3000, mime: 'video/mp4', name: 'f.mp4'} : null),
    bridgeRead: async (k, s, e) => { reads.push([k, s, e]); return bytes.subarray(s, e + 1); }} : null)};
  globalThis.fetch = async (u, o) => { posts.push([u, o.method, o.body.length]); return {ok: true}; };
  eq(await N.tgInfo('abc'), {size: 3000, mime: 'video/mp4', name: 'f.mp4'}, 'tgInfo');
  err = null;
  try { await N.tgInfo('nope'); } catch (e) { err = e; }
  ok(err && err.code === 'source', 'tgInfo of an unknown key rejects');
  const s64 = await N.tgRead('abc', 10, 19, {b64: true});
  eq(Array.from(Buffer.from(s64, 'base64')), Array.from(bytes.subarray(10, 20)), 'tgRead as base64');
  await N.tgRead('abc', 0, 5000000, {b64: true});
  eq(reads[reads.length - 1], ['abc', 0, 1048575], 'a base64 read is capped at 1 MiB');
  ok(await N.tgRead('abc', 0, 99, {push: 'http://127.0.0.1:38211/tg/abc?t=tok'}) === true && posts.length === 1 && posts[0][1] === 'POST' && posts[0][2] === 100, 'tgRead pushes to the shell\'s loopback server');
  for (const bad of ['https://evil.example/x', 'http://127.0.0.1.evil.example/x', 'http://10.0.0.5:80/x', 'http://127.0.0.1@evil.example/x']) {
    err = null;
    try { await N.tgRead('abc', 0, 9, {push: bad}); } catch (e) { err = e; }
    ok(err && err.code === 'source' && posts.length === 1, 'bytes are never pushed anywhere but this device: ' + bad);
  }
  console.log('t_nativeplay: %d checks ok', n);
})().catch((e) => { console.log('FAIL t_nativeplay', e && e.stack || e); process.exit(1); });
