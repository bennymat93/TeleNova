'use strict';
// node src/qa/web/t_aisubs_tv.js - 11.7.0: the AI that listens (web/aisubs.js, the path without the engine) opens no
// second <video> ("shadow") of the same file on a TV (html.tv: a TV box has one or two hardware decoders) nor under the
// app's own player (html.nplay): the sound is read ahead by Range requests (TNAudioFetch reader) instead.
// Fakes only: no network, no browser, no key (a made-up test value). Ends with "t_aisubs_tv OK".
const assert = require('assert');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms || 0));

const store = {};
globalThis.self = globalThis;
globalThis.localStorage = {getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }};
globalThis.VTTCue = class { constructor(s, e, t) { this.startTime = s; this.endTime = e; this.text = t; } };
globalThis.location = {href: 'http://127.0.0.1/', origin: 'http://127.0.0.1'};
globalThis.fetch = () => Promise.reject(new Error('no network in this test'));
const mkTrack = (label, lang) => ({kind: 'subtitles', label: label || '', language: lang || '', mode: 'disabled', cues: [],
  addCue(c) { this.cues.push(c); }, removeCue(c) { const i = this.cues.indexOf(c); if (i >= 0) this.cues.splice(i, 1); }});
const mkVideo = () => {
  const ev = {};
  return {textTracks: [], currentTime: 5, paused: false, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; },
    addEventListener(k, f) { (ev[k] = ev[k] || []).push(f); }, removeEventListener(k, f) { ev[k] = (ev[k] || []).filter((x) => x !== f); },
    addTextTrack(kind, label, lang) { const t = mkTrack(label, lang); this.textTracks.push(t); return t; }};
};
const classes = new Set();
const shadows = [];
globalThis.document = {
  documentElement: {classList: {contains: (c) => classes.has(c)}},
  head: {appendChild() {}}, body: {appendChild() {}}, getElementById: () => null,
  createElement(tag) {
    const el = {style: {}, setAttribute() {}, removeAttribute() {}, load() {}, remove() {}, addEventListener() {}, play: () => Promise.resolve(), pause() {}};
    if (tag === 'video') shadows.push(el);
    return el;
  }
};
const node = () => ({connect() {}, disconnect() {}, gain: {}});
globalThis.__tnAiCtx = {state: 'running', sampleRate: 48000, destination: {}, createMediaElementSource: node, createScriptProcessor: node, createGain: node};
globalThis.__tnAiTestKey = 'test-value-not-a-key';
globalThis.TN = {lang: () => 'en', settings: {synced: () => ({}), get: (k, d) => d, set() {}}, get: (k, d) => d, put() {}, t: (k) => k,
  i18n: {add() {}}, registerProvider() {}, on() {}, provider: async () => null};
const AF = require(path.join(WEB, 'audiofetch.js'));
require(path.join(WEB, 'aisubs.js'));
const A = globalThis.TNAISubs;

// a reader as audiofetch.js gives it, that records what was asked
let reads = [], closed = 0, readerHow = 'mp4';
AF.open = async (ctx) => (readerHow === 'none' ? {how: 'none', why: 'cors'} : {how: readerHow, duration: 600, ctx,
  async read(a, b) { reads.push([a, b]); return {mime: 'audio/aac', bytes: new Uint8Array(2048), start: a, dur: b - a}; }, close() { closed++; }});

(async () => {
  ok(A && typeof A.start === 'function', 'aisubs.js loads');
  // 1. a TV: the fetch path, no shadow copy
  classes.clear(); classes.add('tv'); reads = []; closed = 0;
  {
    const v = mkVideo();
    const run = await A.start({video: v, url: 'https://example.invalid/a.mp4', lang: 'en', onAi() {}});
    eq(run.how, 'fetch', 'TV: the sound is read by Range requests');
    eq(shadows.length, 0, 'TV: no second <video> of the file');
    await sleep(5);
    ok(reads.length >= 1 && reads[0][0] === 5 && reads[0][1] === 25, 'the first read starts at the picture (5 s) and takes 20 s');
    run.stop();
    eq(closed, 1, 'a stop closes the reader');
  }
  // 2. the app's own player (html.nplay, o.compat set by the player): the fetch path too
  classes.clear(); classes.add('nplay'); reads = [];
  {
    const run = await A.start({video: mkVideo(), url: 'https://example.invalid/b.mkv', compat: true, lang: 'en', onAi() {}});
    eq(run.how, 'fetch', 'app player: the fetch path');
    eq(shadows.length, 0, 'app player: no shadow');
    run.stop();
  }
  // 3. a TV and no reader for this file: 'cannot' in words, still no shadow
  classes.clear(); classes.add('tv'); readerHow = 'none';
  {
    let err = null;
    try { await A.start({video: mkVideo(), url: 'https://example.invalid/c.mp4', lang: 'en', onAi() {}}); } catch (e) { err = e; }
    eq(err && err.code, 'cannot', 'TV without a reader: cannot');
    eq(shadows.length, 0, 'TV without a reader: still no shadow');
  }
  // 4. the built-in engine on a TV keeps its own answer (cannot), the reader is not asked
  readerHow = 'mp4'; reads = [];
  {
    let err = null;
    try { await A.start({video: mkVideo(), url: 'https://example.invalid/d.mkv', compat: true, lang: 'en', onAi() {}}); } catch (e) { err = e; }
    eq(err && err.code, 'cannot', 'TV + built-in engine: cannot as before');
  }
  // 5. a phone / desktop browser: the shadow path as before
  classes.clear();
  {
    const run = await A.start({video: mkVideo(), url: 'blob:x', lang: 'en', onAi() {}});
    eq(run.how, 'shadow', 'not a TV: the shadow path as before');
    run.stop();
  }
  console.log('t_aisubs_tv OK (' + n + ' checks)');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
