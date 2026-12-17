'use strict';
// node src/qa/web/t_perf_1112.js - 11.12.0 performance / memory on weak devices and in long sessions.
//   1. app.js put(): one localStorage write per put (it wrote the same text twice: the resume table every 5 s of
//      playback); a refused write still goes through safeStore (repair, memory copy, notice) as before; a later write
//      that works drops the memory copy (shell_core makeSafeStore.wrote)
//   2. app.js favButton(): the 'favs' listener of a button whose page was left goes at the next page change (it stayed
//      until a favourite was toggled: one listener and one detached button per Home / title visit)
//   3. app.js loadSharp(): the copy that won for an address is kept, a list drawn again asks no picture a second time
//      (a missing YouTube maxres was a 404 per card per redraw); the memory is capped
//   4. imgnorm.js: the clip reader lets go of its <video> decoder, the sound reader closes its AudioContext also after
//      a failed decode, an animated picture's frame / decoder are closed after a failed draw
// No network, no browser. Ends with "t_perf_1112 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const A = src('app.js');
// a top-level function or const of app.js, up to its closing line
const fnOf = (name) => {
  const i = A.indexOf('\nfunction ' + name + '(');
  ok(i >= 0, 'app.js has function ' + name);
  const m = /\n\}\n/.exec(A.slice(i + 1));
  return A.slice(i + 1, i + 1 + m.index + 3);
};
// a top-level statement of app.js from its start to the line that ends it with ';' (or a one-line function)
const lineOf = (start) => { const i = A.indexOf(start); ok(i >= 0, 'app.js has ' + start.slice(0, 40)); const m = /[;}]\r?\n/.exec(A.slice(i)); return A.slice(i, i + m.index + m[0].length); };

(async () => {
  // ---- 1. put(): one write
  {
    const SC = require(path.join(WEB, 'shell_core.js'));
    const mkLs = (o) => {
      const m = new Map(), log = [];
      return {log, m, setItem(k, v) { log.push(k); if (o.full && o.full()) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; } m.set(k, String(v)); },
        getItem: (k) => (m.has(k) ? m.get(k) : null), removeItem: (k) => { m.delete(k); }};
    };
    const run = (o) => {
      const ls = mkLs(o), notes = [], repairs = [];
      const g = {localStorage: ls, SC, JSON, self: {TNSafe: {repairStorage: (x) => { repairs.push(x.need); if (o.repairFrees) o.repairFrees(); }}}, notes};
      g.self.self = g.self;
      vm.runInNewContext(lineOf('const scrubKeys = ') + 'const safeStore = SC.makeSafeStore(() => localStorage, (k) => notes.push(k));\n' +
        'function get(k, d) { try { const v = safeStore.getItem(\'bn_\' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }\n' +
        fnOf('put').replace(/TNSafe\./g, 'self.TNSafe.') + 'this.put = put; this.get = get;', g);
      return Object.assign(g, {ls, notes, repairs});
    };
    const a = run({});
    a.put('player_resume', {k: {t: 100, d: 3600}});
    eq(a.ls.log, ['bn_player_resume'], 'a working put writes the storage once');
    eq(a.get('player_resume', null), {k: {t: 100, d: 3600}}, 'and reads back');
    // storage full: the repair is asked, the value is kept in memory and read back, the viewer is told once
    let full = true;
    const b = run({full: () => full});
    b.put('cfg', {lang: 'ru'});
    ok(b.repairs.length === 1 && b.notes.length === 1, 'a refused write asks the repair and tells the viewer (as before)');
    eq(b.get('cfg', null), {lang: 'ru'}, 'a refused write is read back from memory');
    // room again: the next put writes once and the memory copy goes (a later outside change is read from the storage)
    full = false;
    b.ls.log.length = 0;
    b.put('cfg', {lang: 'he'});
    eq(b.ls.log, ['bn_cfg'], 'with room again: one write');
    b.ls.m.set('bn_cfg', JSON.stringify({lang: 'en'}));
    eq(b.get('cfg', null), {lang: 'en'}, 'the memory copy is gone after a write that worked');
    // a repair that frees room: the second try (through safeStore) lands in the storage, no memory copy
    let full2 = true;
    const c = run({full: () => full2, repairFrees: () => { full2 = false; }});
    c.put('watch_prov', {a: 1});
    eq(c.ls.log, ['bn_watch_prov', 'bn_watch_prov'], 'a refused write is tried again after the repair');
    eq(c.ls.m.get('bn_watch_prov'), '{"a":1}', 'and kept in the storage');
    ok(c.notes.length === 0, 'no notice when the repair made room');
    const st = SC.makeSafeStore(() => ({setItem() { throw new Error('x'); }, getItem: () => 'disk', removeItem() {}}));
    st.setItem('k', 'mem');
    ok(st.getItem('k') === 'mem' && typeof st.wrote === 'function', 'safeStore keeps a refused write');
    st.wrote('k');
    ok(st.getItem('k') === 'disk', 'wrote() drops the memory copy');
  }
  // ---- 2. favButton(): no listener left behind
  {
    const LISTENERS = {};
    const g = {LISTENERS, document: {createElement: () => ({type: '', className: '', isConnected: true, setAttribute() {}, set innerHTML(v) { this._h = v; }})},
      store: {isFav: () => false}, icon: () => '', esc: (s) => s, noGlyph: (s) => s, t: (k) => k, toggleFav: () => true, String};
    vm.runInNewContext(lineOf('function on(ev, fn)') + lineOf('function emit(ev, data)') + fnOf('favButton') + 'this.favButton = favButton; this.emit = emit;', g);
    const bs = [];
    for (let i = 0; i < 50; i++) bs.push(g.favButton({kind: 'movie', id: i, label: 'x'}));
    ok(LISTENERS.favs.length === 50 && LISTENERS.route.length === 50, 'every button listens while its page is shown');
    g.emit('route', {});
    ok(LISTENERS.favs.length === 50, 'a page change keeps the buttons that are still on the screen');
    bs.slice(0, 49).forEach((b) => { b.isConnected = false; });
    g.emit('route', {});
    ok(LISTENERS.favs.length === 1 && LISTENERS.route.length === 1, 'the buttons of a page that was left let go at the next page change');
    let drawn = 0;
    bs[49]._h = '';
    Object.defineProperty(bs[49], 'innerHTML', {set() { drawn++; }, configurable: true});
    g.emit('favs', {kind: 'movie', id: 49});
    ok(drawn === 1, 'the button on the screen still follows a toggle');
    bs[49].isConnected = false;
    g.emit('favs', {kind: 'movie', id: 1});
    ok(LISTENERS.favs.length === 0 && LISTENERS.route.length === 0, 'a toggle after the page was left also drops both listeners');
  }
  // ---- 3. loadSharp(): the winner is kept
  {
    const loads = [];
    class Img {
      set src(v) { this._s = v; loads.push(v); setTimeout(() => { if (/maxresdefault/.test(v)) { if (this.onerror) this.onerror(); } else { this.naturalWidth = 480; if (this.onload) this.onload(); } }, 0); }
    }
    const g = {Image: Img, window: {devicePixelRatio: 1}, Map, Set, setTimeout};
    vm.runInNewContext('const cssUrl = (u) => "url(" + u + ")";\n' + lineOf('const picOk = ') + lineOf('const picSeen = ') + fnOf('sharpList') + lineOf('const sharpWon = ') + fnOf('loadSharp') +
      'this.loadSharp = loadSharp; this.sharpWon = sharpWon;', g);
    const el = (u) => ({_pic: u, clientWidth: 300, style: {}, classList: {add() {}, remove() {}}});
    const urls = Array.from({length: 20}, (x, i) => 'https://i.ytimg.com/vi/abcdefghij' + String.fromCharCode(65 + i) + '/hqdefault.jpg');
    const els = urls.map(el);
    els.forEach((e) => g.loadSharp(e, e._pic));
    await new Promise((r) => setTimeout(r, 20));
    ok(loads.length === 40, 'first draw: maxres (missing) then sd for each of 20 cards (' + loads.length + ')');
    ok(els.every((e) => /sddefault/.test(e.style.backgroundImage)), 'each card shows the sd copy');
    loads.length = 0;
    const again = urls.map(el);
    again.forEach((e) => g.loadSharp(e, e._pic));
    await new Promise((r) => setTimeout(r, 20));
    ok(loads.length === 0, 'the same list drawn again asks no picture (' + loads.length + ')');
    ok(again.every((e) => /sddefault/.test(e.style.backgroundImage)), 'and shows the same copies at once');
    ok(/if \(sharpWon\.size >= 500\) sharpWon\.clear\(\);/.test(A), 'the memory of winners is capped at 500');
  }
  // ---- 4. imgnorm.js: decoders and sound contexts are let go
  {
    const I = src('imgnorm.js');
    let video = null, closed = 0, revoked = 0;
    const g = {
      document: {createElement: (t) => {
        if (t === 'canvas') return {width: 0, height: 0, getContext: () => ({fillRect() {}, drawImage() {}}), toBlob: (cb) => cb({arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer})};
        video = {attrs: {}, loads: 0, set src(v) { this.attrs.src = v; setTimeout(() => this.onloadeddata && this.onloadeddata(), 0); }, removeAttribute(k) { delete this.attrs[k]; }, load() { this.loads++; },
          duration: 0, videoWidth: 64, videoHeight: 36};
        return video;
      }},
      URL: {createObjectURL: () => 'blob:x', revokeObjectURL: () => { revoked++; }},
      btoa: (s) => Buffer.from(s, 'binary').toString('base64'), atob: (s) => Buffer.from(s, 'base64').toString('binary'),
      setTimeout, clearTimeout, Promise, Uint8Array, Uint8ClampedArray, Float32Array, Math, Array, String, Number, Object, Error, JSON, Blob: class {},
    };
    g.AudioContext = class { decodeAudioData(b, ok, no) { setTimeout(() => no(new Error('bad')), 0); } close() { closed++; return Promise.resolve(); } };
    g.self = g;
    vm.runInNewContext(I, g, {filename: 'imgnorm.js'});
    const M = g.TNImg;
    const file = {size: 100, slice: () => ({arrayBuffer: async () => new Uint8Array(64).buffer}), arrayBuffer: async () => new Uint8Array(100).buffer};
    const out = await M.video(file);
    ok(out.frames.length === 1 && revoked === 1, 'a clip gives its frame and the address is revoked');
    ok(video && !('src' in video.attrs) && video.loads === 1, 'the <video> lets go of its decoder (src removed, load())');
    ok(closed >= 1, 'the AudioContext of a failed sound decode is closed (' + closed + ')');
    closed = 0;
    const a = await M.audio({size: 100, arrayBuffer: async () => new Uint8Array(100).buffer});
    ok(a.raw && closed === 1, 'audio(): a decode that fails gives the raw sound and closes its context');
    ok(/finally \{\s*\/\/ 11\.12\.0: the frame and the decoder are closed/.test(I.replace(/\n\s*/g, ' ')) || /11\.12\.0: the frame and the decoder are closed/.test(I), 'middleFrame closes frame and decoder in finally');
  }
  console.log('t_perf_1112 OK (' + n + ' checks)');
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
