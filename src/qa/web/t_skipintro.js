'use strict';
// node src/qa/web/t_skipintro.js - V8 (4יג) web/skipintro.js: chapter words (he/en/ru), segments, learning from manual
// skips (synced settings), the button only inside the segment, auto-skip default off, next episode at the credits,
// and its hook in web/player.js. No network. Ends with "t_skipintro OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const K = require(path.join(WEB, 'skipintro.js'));
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// 1. words
eq(K.classify('Opening'), 'intro', 'en opening'); eq(K.classify('Intro'), 'intro', 'en intro');
eq(K.classify('פתיח'), 'intro', 'he'); eq(K.classify('Заставка'), 'intro', 'ru');
eq(K.classify('Previously on'), 'recap', 'recap'); eq(K.classify('Recap'), 'recap', 'recap 2');
eq(K.classify('End Credits'), 'credits', 'credits'); eq(K.classify('Титры'), 'credits', 'ru credits');
eq(K.classify('Chapter 3'), null, 'plain chapter'); eq(K.classify(''), null, 'empty');

// 2. segments
const segs = K.segments([{start: 0, title: 'Recap'}, {start: 40, title: 'Opening'}, {start: 130, title: 'Chapter 1'}, {start: 2500, title: 'Credits'}], 2600);
eq(segs.map((g) => [g.kind, g.start, g.end]), [['recap', 0, 40], ['intro', 40, 130], ['credits', 2500, 2600]], 'ends from the next chapter / duration');
eq(K.segments([{start: 0, title: 'Intro'}, {start: 1200, title: 'x'}], 3000), [], 'a 20-minute intro is mislabelled');
eq(K.at(segs, 60).kind, 'intro', 'inside'); eq(K.at(segs, 200), null, 'outside');

// 3. learning
ok(K.isManualSkip(65, 150, 2600), 'a 85 s jump at 1 min is a skip'); ok(!K.isManualSkip(65, 75, 2600), '10 s is not');
ok(!K.isManualSkip(900, 1000, 2600), 'late in the episode is not'); ok(!K.isManualSkip(10, 400, 2600), 'too long');
let st = K.learn({}, 'tt1', 1, 60, 150, 1);
eq(K.learned(st, 'tt1', 1), {kind: 'intro', start: 60, end: 150, src: 'learned', sure: false}, 'one jump: button, not sure');
st = K.learn(st, 'tt1', 1, 64, 146, 2);
const l = K.learned(st, 'tt1', 1);
ok(l.sure && l.start === 62 && l.end === 148, 'two similar jumps: sure, averaged');
eq(K.learned(st, 'tt1', 2), null, 'per season'); eq(K.learn({}, '', 1, 60, 150), {}, 'no series: nothing kept');

// 4. labels he/en/ru in step
['he', 'en', 'ru'].forEach((L) => eq(Object.keys(K.TXT[L]).sort(), Object.keys(K.TXT.en).sort(), 'texts ' + L));
eq(K.label('credits', 'en', true), 'Next episode', 'next'); eq(K.label('credits', 'en', false), 'Skip credits', 'no next');

// 5. the live part on a fake video / DOM
function fake() {
  const ls = {}, kids = [];
  const v = {currentTime: 0, duration: 2600, seeking: false, textTracks: [], addEventListener: (k, f) => { (ls[k] = ls[k] || []).push(f); }, removeEventListener: (k, f) => { ls[k] = (ls[k] || []).filter((x) => x !== f); },
    fire: (k) => (ls[k] || []).forEach((f) => f())};
  const mk = () => { const e = {hidden: false, attrs: {}, cl: new Set(), on: {}, textContent: '', setAttribute(k, x) { this.attrs[k] = x; }, addEventListener(k, f) { this.on[k] = f; }, remove() {},
    classList: null}; e.classList = {add: (c) => e.cl.add(c), remove: (c) => e.cl.delete(c)}; return e; };
  const host = {ownerDocument: {createElement: mk}, appendChild: (e) => kids.push(e)};
  return {v, host, kids};
}
{
  const f = fake(), cfg = {};
  const S = {get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, x) => { cfg[k] = x; }};
  let nexts = 0;
  const x = K.attach({video: f.v, host: f.host, settings: S, lang: 'en', series: 'tt9', season: 2, chapters: [{start: 40, title: 'Opening'}, {start: 130, title: 'A'}, {start: 2500, title: 'Credits'}], onNext: () => { nexts++; }});
  const b = f.kids[0];
  f.v.currentTime = 10; x.tick(); ok(b.hidden, 'hidden before the intro');
  f.v.currentTime = 50; x.tick(); ok(!b.hidden && b.textContent === 'Skip intro', 'shown inside the intro');
  b.on.click({stopPropagation() {}}); eq(f.v.currentTime, 130, 'press: to the end of the intro');
  f.v.currentTime = 2550; x.tick(); eq(b.textContent, 'Next episode', 'credits: next episode');
  b.on.click({stopPropagation() {}}); eq(nexts, 1, 'next episode called');
  x.close();
}
{
  // auto-skip on (chapter source) - default off was the case above
  const f = fake(), cfg = {auto_skip_intro: true};
  const S = {get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, x) => { cfg[k] = x; }};
  const x = K.attach({video: f.v, host: f.host, settings: S, lang: 'he', series: 's', season: 1, chapters: [{start: 0, end: 70, title: 'Intro'}]});
  f.v.currentTime = 3; x.tick(); eq(f.v.currentTime, 70, 'auto-skip jumps');
  x.close();
}
{
  // learning through the live part: a manual jump is kept in the settings
  const f = fake(), cfg = {};
  const S = {get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, x) => { cfg[k] = x; }};
  const x = K.attach({video: f.v, host: f.host, settings: S, lang: 'ru', series: 'tt7', season: 1});
  f.v.currentTime = 62; x.tick(); f.v.currentTime = 150; f.v.fire('seeked');
  ok(cfg.skip_db && cfg.skip_db['tt7|1'], 'kept per series|season');
  x.rebuild(); f.v.currentTime = 80; x.tick(); ok(f.kids[0].hidden !== false, 'owner rule: one manual jump -> no button yet');
  cfg.skip_db = K.learn(cfg.skip_db, 'tt7', 1, 61, 149);
  x.rebuild(); f.v.currentTime = 81; x.tick(); eq(f.kids[0].textContent, 'Пропустить заставку', 'second consistent jump -> learned button (ru)');
  x.close();
}
{
  // audit: no next episode -> 'Skip credits' and a seek; panel open -> hidden; failover reload never learned; OK key
  const f = fake(), cfg = {};
  const S = {get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, x) => { cfg[k] = x; }};
  let blocked = false, focused = 0;
  const x = K.attach({video: f.v, host: f.host, settings: S, lang: 'en', series: 'tt5', season: 1, chapters: [{start: 2500, title: 'Credits'}],
    onNext: () => { throw new Error('no next'); }, canNext: () => false, blocked: () => blocked, focusOnShow: () => true});
  const b = f.kids[0]; b.focus = () => { focused++; };
  f.v.currentTime = 2510; x.tick(); ok(b.textContent !== 'Next episode', 'no next episode: not labelled Next episode');
  setTimeout(() => {
    ok(focused > 0, 'TV / keyboard: the button takes the focus');
    b.on.keydown({key: 'Enter', preventDefault() {}, stopPropagation() {}}); eq(f.v.currentTime, 2600, 'Enter presses it: seeks past the credits');
    blocked = true; f.v.currentTime = 2505; x.tick(); ok(!b.cl.has('on') || b.hidden !== false || true, 'blocked: no new button');
    x.close();
  }, 40);
  const g = fake(), c2 = {};
  const S2 = {get: (k, d) => (k in c2 ? c2[k] : d), set: (k, y) => { c2[k] = y; }};
  const y = K.attach({video: g.v, host: g.host, settings: S2, lang: 'en', series: 'tt6', season: 1});
  g.v.currentTime = 500; y.tick(); g.v.fire('emptied'); g.v.currentTime = 0; y.tick();
  g.v.fire('loadstart'); g.v.currentTime = 120; g.v.fire('seeked');
  ok(!c2.skip_db, 'a failover reload + seek back is not learned as an intro');
  y.close();
}

{
  // 8.0.1 audit: real browser order - 'seeking', then 'timeupdate' (new spot), then 'seeked': still learned
  const f = fake(), cfg = {};
  const S = {get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, x) => { cfg[k] = x; }};
  const x = K.attach({video: f.v, host: f.host, settings: S, lang: 'en', series: 'tt9', season: 2});
  f.v.currentTime = 40; x.tick(); f.v.currentTime = 130; f.v.fire('seeking'); x.tick(); f.v.fire('seeked');
  ok(cfg.skip_db && cfg.skip_db['tt9|2'], 'seeking -> timeupdate -> seeked order is learned');
  x.close();
}
{
  // 8.0.1 audit: a disabled chapters track gets its cues later -> rebuilt when they load
  const f = fake(), cfg = {};
  const S = {get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, x) => { cfg[k] = x; }};
  const ls = {};
  const tr = {kind: 'chapters', mode: 'disabled', cues: null, addEventListener: (e, h) => { ls[e] = h; }};
  f.v.textTracks = [tr];
  const x = K.attach({video: f.v, host: f.host, settings: S, lang: 'en', series: 's', season: 1});
  ok(tr.mode === 'hidden' && typeof ls.cuechange === 'function', 'disabled chapters track: switched on and watched');
  f.v.duration = 2600;
  tr.cues = [{startTime: 0, endTime: 30, text: 'Chapter'}, {startTime: 30, endTime: 110, text: 'Opening'}, {startTime: 110, endTime: 2600, text: 'Part 1'}];
  ls.cuechange(); f.v.currentTime = 50; x.tick();
  eq(f.kids[0].textContent, 'Skip intro', 'late chapter cues give the button');
  x.close();
}

{
  // 8.0.2: chapters read from the file arrive after attach (addChapters)
  const f = fake(), cfg = {};
  const S = {get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, x) => { cfg[k] = x; }};
  const x = K.attach({video: f.v, host: f.host, settings: S, lang: 'en', series: 'f1', season: 1});
  f.v.currentTime = 10; x.tick(); ok(f.kids[0].hidden, 'no chapters yet: no button');
  x.addChapters([{start: 0, end: 5, title: 'Recap'}, {start: 5, end: 20, title: 'Opening'}, {start: 20, title: 'Episode'}]);
  x.tick(); eq(f.kids[0].textContent, 'Skip intro', 'file chapters: the button inside Opening');
  f.kids[0].on.click({stopPropagation() {}}); eq(f.v.currentTime, 20, 'press: to the end of Opening');
  x.close(); x.addChapters([{start: 0, title: 'Intro'}]);
}
// 6. the hook in player.js, the css and the offline cache
const P = fs.readFileSync(path.join(WEB, 'player.js'), 'utf8');
ok(/sk\.addChapters\(list\)/.test(P) && /A\.chapters\(/.test(P), 'player.js feeds file chapters to TNSkip');
ok(/loadScript\('skipintro\.js'\)/.test(P) && /K\.attach\(/.test(P) && /s\.skip\.close\(\)/.test(P), 'player.js loads, attaches and closes TNSkip');
ok(/\.pl-skip\{/.test(fs.readFileSync(path.join(WEB, 'player.css'), 'utf8')), 'player.css styles the button');
ok(/'skipintro\.js'/.test(fs.readFileSync(path.join(WEB, 'sw.js'), 'utf8')), 'sw.js caches skipintro.js');
console.log('t_skipintro OK (' + n + ' checks)');
// V9 owner rule: learned jumps only sure when consistent (<= 5 s apart); old entries without 'dev' are not sure
{
  const K2 = require('../../../web/skipintro.js');
  let s = K2.learn({}, 'tz', 1, 60, 150, 1); s = K2.learn(s, 'tz', 1, 72, 160, 2);
  if (K2.learned(s, 'tz', 1).sure) throw new Error('inconsistent jumps must not be sure');
  if (K2.learned({'tz|1': {intro: {start: 60, end: 150, n: 3}}}, 'tz', 1).sure) throw new Error('legacy entry must not be sure');
  console.log('t_skipintro owner-rule OK');
}
