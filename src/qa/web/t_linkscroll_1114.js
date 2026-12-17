'use strict';
// node t_linkscroll_1114.js - 11.14.0 (owner: "fix the scrolling in the links, APK"): the links sheet under a finger
// (Android phone) and under a remote (Android TV).
//   app.js sheetSwipe   pull-down-to-close only from a list resting at its top, never a gesture that scrolled the list
//                       (a flick carried to the top + the next flick, down-and-back-up in one drag, sideways swipes)
//   sources.js endFocus the end of the search moves the focus (and the browser's scroll) to the first link only while
//                       the viewer has not touched the list
//   sources.js keySee   focus moved with preventScroll by the list itself is brought into view for keys / TV
// Ends with "t_linkscroll_1114 OK".
const assert = require('assert'), fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const APP = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
const SRC = fs.readFileSync(path.join(WEB, 'sources.js'), 'utf8');
let n = 0;
const ok = (c, m) => { n++; assert(c, m); };
const slice = (s, from, to) => { const a = s.indexOf(from), b = s.indexOf(to, a + 1); assert(a > 0 && b > a, 'found: ' + from); return s.slice(a, b); };

// ---- 1. sheetSwipe (the block between the "sheetswipe" markers)
const sheetSwipe = new Function(slice(APP, '// --- sheetswipe', '// --- end sheetswipe') + '\nreturn sheetSwipe;')();
const H = 800;                                        // the window's height: the pull needed is min(110, 160) = 110 px
{
  const s = sheetSwipe();
  s.start(200, 300, 0, 1, 10000);
  ok(s.end(205, 450, 0, H) === true, 'a list at rest at its top, pulled 150 px down: the sheet closes (as before)');
  s.start(200, 300, 0, 1, 20000);
  ok(s.end(200, 380, 0, H) === false, 'pulled 80 px: stays');
}
{
  const s = sheetSwipe();                             // a flick up the list that the momentum carried to the top
  s.scrolled(1000, 300); s.scrolled(1100, 40); s.scrolled(1150, 0);
  s.start(200, 300, 0, 1, 1400);                      // the next flick 250 ms after the list stopped there
  ok(s.end(200, 520, 0, H) === false, 'the flick right after the list reached its top does not close the sheet');
  s.start(200, 300, 0, 1, 1100 + 700);                // at rest for 600 ms and more: a real pull
  ok(s.end(200, 520, 0, H) === true, 'a pull after the list rested at its top closes it');
}
{
  const s = sheetSwipe();                             // one drag: down the list, then back up past its top
  s.start(200, 300, 0, 1, 50000);
  s.scrolled(50100, 120); s.scrolled(50200, 60); s.scrolled(50300, 0);
  ok(s.end(200, 460, 0, H) === false, 'a drag that scrolled the list never closes the sheet');
}
{
  const s = sheetSwipe();                             // iOS: the rubber band at the top (scrollTop <= 0) is not scrolling
  s.start(200, 300, 0, 1, 60000);
  s.scrolled(60050, -30); s.scrolled(60100, -60); s.scrolled(60300, 0);
  ok(s.end(200, 460, 0, H) === true, 'iOS rubber band during the pull: the sheet still closes');
}
{
  const s = sheetSwipe();
  s.start(100, 300, 0, 1, 70000);
  ok(s.end(330, 420, 0, H) === false, 'a mostly sideways swipe (the filter chips) does not close the sheet');
  s.start(100, 300, 0, 2, 71000);
  ok(s.end(100, 500, 0, H) === false, 'two fingers: no close');
  s.start(100, 300, 40, 1, 72000);
  ok(s.end(100, 500, 0, H) === false, 'started with the list scrolled: no close');
  s.start(100, 300, 0, 1, 73000);
  ok(s.end(100, 500, 25, H) === false, 'the list moved off its top by the end: no close');
  s.start(100, 300, 0, 1, 74000); s.cancel();
  ok(s.end(100, 500, 0, H) === false, 'cancelled (touchcancel / the player): no close');
  ok(s.end(100, 500, 0, H) === false, 'no gesture: no close');
}
// the listeners use it (and no longer the plain y0 check)
{
  const blk = slice(APP, '// --- end sheetswipe', 'function playerHost(');
  ok(/sheetEl\.addEventListener\('scroll', \(\) => sw\.scrolled\(Date\.now\(\), sheetEl\.scrollTop\), \{passive: true\}\)/.test(blk), 'the sheet\'s scroll is reported (passive)');
  ok(/sw\.start\(p\.clientX, p\.clientY, sheetEl\.scrollTop, e\.touches\.length, Date\.now\(\)\)/.test(blk), 'touchstart starts a gesture');
  ok(/sw\.end\(p\.clientX, p\.clientY, sheetEl\.scrollTop, window\.innerHeight\)\) closeModal\(\)/.test(blk), 'touchend closes only on sw.end');
  ok(/touchcancel', \(\) => sw\.cancel\(\)/.test(blk) && /sz-player'\)\) \{ sw\.cancel\(\)/.test(blk), 'touchcancel and the player sheet cancel the gesture');
  ok(!/passive: false/.test(blk), 'no blocking touch listener');
}

// ---- 2. sources.js endFocus (pure)
const P = require(path.join(WEB, 'sources.js'));
ok(typeof P.endFocus === 'function', 'endFocus exported');
ok(P.endFocus(false, false, false) === true, 'untouched, focus outside the sheet: the first link takes it (as before)');
ok(P.endFocus(false, true, true) === true, 'untouched, focus on the close button: the first link takes it (as before)');
ok(P.endFocus(false, true, false) === false, 'untouched, focus already in the list: stays');
ok(P.endFocus(true, false, false) === false, 'touched (a finger scrolled the list, focus left the sheet): no focus move, no scroll back');
ok(P.endFocus(true, true, true) === false, 'touched, focus on close: stays');
{
  const end = slice(SRC, 'const out = opts && opts.seed ? opts.seed', 'return out;');
  ok(/endFocus\(touched, !!sh && sh\.contains\(document\.activeElement\), document\.activeElement && document\.activeElement\.classList\.contains\('close'\)\)\) first\.focus\(\)/.test(end), 'pick() asks endFocus before first.focus()');
}

// ---- 3. sources.js keySee: the list's own preventScroll focus moves are brought into view for keys / TV
{
  const ks = slice(SRC, 'const keySee = (el) => {', '};');
  ok(/data-input'\) !== 'key' && d\.getAttribute\('data-shell'\) !== 'tv'\)\) return/.test(ks), 'keySee: keys / TV only (a finger keeps its place)');
  ok(/scrollIntoView\(\{block: 'nearest'\}\)/.test(ks), 'keySee: nearest (the rows\' scroll-margin keeps them below the sticky head)');
  const tg = slice(SRC, 'const toggleGroup = (name) =>', '// back from the player');
  ok(/first\.focus\(\{preventScroll: true\}\); \} catch \(e\) \{ first\.focus\(\); \} keySee\(first\);/.test(tg), '"show more" opened by a key: the first new row is brought into view');
  const rv = slice(SRC, 'function restoreView(s, fresh)', 'const listAt = ()');
  ok(/if \(!seen\(to\) && !\(head && head\.contains\(to\)\)\) keySee\(to\);/.test(rv), 'a replaced focused row: its stand-in is brought into view (keys / TV), never a sticky-head button');
}

// ---- 4. keySee in a fake DOM: called for TV / keys, not for touch
{
  const body = slice(SRC, 'const keySee = (el) => {', '\n    };') + '\n    };';
  const mk = (attrs) => {
    const calls = [];
    const document = {documentElement: {getAttribute: (k) => attrs[k] || null}};
    const keySee = new Function('document', body + '\nreturn keySee;')(document);
    const el = {scrollIntoView: (o) => calls.push(o)};
    keySee(el); keySee(null);
    return calls;
  };
  ok(mk({'data-shell': 'tv'}).length === 1 && mk({'data-shell': 'tv'})[0].block === 'nearest', 'TV: scrolled into view');
  ok(mk({'data-shell': 'phone', 'data-input': 'key'}).length === 1, 'keys on a phone / desktop: scrolled into view');
  ok(mk({'data-shell': 'phone', 'data-input': 'touch'}).length === 0, 'touch: never moved');
}

console.log('t_linkscroll_1114 OK (' + n + ' checks)');
