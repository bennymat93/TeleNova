'use strict';
// node src/qa/web/t_player_1160.js - 11.6.0 audit of the player area: skipintro close() takes off every listener,
// the progress dock follows full screen / the open player, and the player.js fixes (next episode once, the play ladder's
// tried steps, the engine's abort on leave, the sleep watch hears the remote, network retries per drop) are in place.
// No network, no DOM library. Ends with "t_player_1160 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

// 1. skipintro: close() leaves no listener on the <video>
{
  const K = require(path.join(WEB, 'skipintro.js'));
  const ls = {};
  const v = {currentTime: 0, duration: 2600, seeking: false, textTracks: [], addEventListener: (k, f) => { (ls[k] = ls[k] || []).push(f); },
    removeEventListener: (k, f) => { ls[k] = (ls[k] || []).filter((x) => x !== f); }};
  const mk = () => { const e = {hidden: false, attrs: {}, setAttribute(k, x) { this.attrs[k] = x; }, addEventListener() {}, remove() {}, classList: {add() {}, remove() {}}}; return e; };
  const host = {ownerDocument: {createElement: mk}, appendChild() {}};
  const x = K.attach({video: v, host, settings: {get: (k, d) => d, set() {}}, lang: 'en', series: 's', season: 1});
  ok((ls.seeking || []).length === 1, 'skipintro listens to seeking');
  x.close();
  ok(Object.keys(ls).every((k) => ls[k].length === 0), 'skipintro close(): no listener left (' + Object.keys(ls).filter((k) => ls[k].length).join(',') + ')');
}

// 2. progress: the dock goes into the full-screen element / the open player, else the body
{
  const mkEl = (tag) => ({tagName: tag || 'DIV', children: [], parentNode: null, style: {}, id: '', className: '',
    appendChild(c) { if (c.parentNode) c.parentNode.children = c.parentNode.children.filter((y) => y !== c); this.children.push(c); c.parentNode = this; return c; },
    removeChild(c) { this.children = this.children.filter((y) => y !== c); c.parentNode = null; },
    setAttribute() {}, querySelector() { return {textContent: '', style: {}, classList: {toggle() {}, add() {}, remove() {}}, appendChild() {}}; },
    classList: {add() {}, remove() {}, toggle() {}}, set innerHTML(x) { /* not parsed */ }});
  const body = mkEl('BODY'), head = mkEl('HEAD'), plRoot = mkEl('DIV');
  const byId = {};
  const doc = {body, head, documentElement: {lang: 'en'}, fullscreenElement: null, createElement: (t) => mkEl(String(t).toUpperCase()),
    getElementById: (id) => {
      if (id === 'pl-root') return byId.plOpen ? plRoot : null;
      const find = (e) => { if (e.id === id) return e; for (const c of e.children) { const r = find(c); if (r) return r; } return null; };
      return find(body) || find(plRoot) || (doc.fullscreenElement ? find(doc.fullscreenElement) : null);
    }};
  const keep = {window: global.window, document: global.document};
  global.window = global; global.document = doc;
  delete require.cache[require.resolve(path.join(WEB, 'progress.js'))];
  const P = require(path.join(WEB, 'progress.js'));
  const dockOf = () => doc.getElementById('tnp_dock');
  P.open({title: 'a'});
  ok(dockOf() && dockOf().parentNode === body, 'no player, no full screen: the dock is in the body');
  byId.plOpen = true;
  P.open({title: 'b'});
  ok(dockOf().parentNode === plRoot, 'the player is open: the dock is inside it (its focus trap lets a remote reach Cancel)');
  const fsEl = mkEl('DIV');
  doc.fullscreenElement = fsEl;
  P.open({title: 'c'});
  ok(dockOf().parentNode === fsEl, 'full screen: the dock is inside the full-screen element (drawn at all)');
  doc.fullscreenElement = mkEl('VIDEO');
  P.open({title: 'd'});
  ok(dockOf().parentNode === plRoot, 'a <video> in full screen cannot hold it: the player again');
  global.window = keep.window; global.document = keep.document;
  if (keep.window === undefined) delete global.window;
  if (keep.document === undefined) delete global.document;
}

// 3. player.js: the fixes stay in place (the code runs inside open(); t_player_dom.js covers it in a browser)
{
  const src = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
  const fn = (name) => { const i = src.indexOf('function ' + name + '('); ok(i > 0, name + ' exists'); return src.slice(i, src.indexOf('\n    }\n', i)); };
  const gn = fn('goNext');
  ok(/s\.nexting\)\s*return;\s*s\.nexting = true;/.test(gn), 'goNext runs once per player (N twice / countdown + button)');
  ok(/await TN\.provider\('sources'\)[^\n]*\n\s*if \(!alive\(\)\) return;/.test(gn), 'goNext: a Back while the module loads opens nothing');
  const lad = fn('tryLadder');
  ok(/s\.ladFrom\.to === url/.test(lad), 'the ladder keeps its tried steps for an address it produced');
  ok(/s\.compat\.engine === 'nshell'\) tried\.native = true/.test(lad), 'the app player that failed is not tried again on the same file');
  ok(/if \(nat && here\(\)\) \{ dropCompat\(\);/.test(lad), 'the failed engine is detached before the app player opens');
  const tc = fn('tryCompat');
  ok(/aopt\.signal = ac\.signal; s\.cleanup\.push\(/.test(tc), 'the engine start is aborted when the player is left');
  ok(tc.indexOf('if (s.compat) dropCompat();') > 0 && tc.indexOf('if (s.compat) dropCompat();') < tc.indexOf('cp.attach('), 'a failed engine is detached before compat attaches');
  ok(/s\.failed \|\| s\.embed \|\| s\.compat \|\| v\.paused/.test(fn('softCheck')), 'no "half a film" check while an engine draws the picture');
  ok(/FRAG_BUFFERED, \(\) => \{ netTries = 0;/.test(src), 'hls.js network retries are counted per drop');
  ok(/on\(v, 'playing', \(\) => \{ s\.netWait = false; s\.netTries = 0;/.test(src), 'plain-file network retries are counted per drop');
  const ok1 = fn('onKey');
  ok(/s\.sleep\.input\(e\)\) \{ e\.stopImmediatePropagation\(\); return; \}/.test(ok1), 'the sleep watch hears the remote first');
  ok(!/\?\.|\?\?|\|\|=|&&=/.test(src.replace(/'[^'\n]*'/g, "''").replace(/\/\/[^\n]*/g, '')), 'ES2019: no ?. ?? ||= &&=');
}

console.log('t_player_1160 OK (' + n + ' checks)');
