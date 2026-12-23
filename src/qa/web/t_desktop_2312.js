'use strict';
// node src/qa/web/t_desktop_2312.js - 23/12 computers round (Windows / Mac / Linux; Chrome, Edge, Firefox, Safari; the
// Windows installer; the PC helper). Each check stands for a class of fault found on a computer. Ends with
// "t_desktop_2312 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const between = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, 'missing ' + a); const j = s.indexOf(b, i + a.length); assert.ok(j > i, 'no end for ' + a); return s.slice(i, j + b.length); };
const APP = read('web/app.js');

// 1. Linux desktops are computers: the first arrow before a click is no TV remote (no "Switch to the TV layout?", no
//    TV focus rules). Every user-agent test for "a computer" goes through computerUA().
{
  const src = between(APP, 'const computerUA = () => {', '\n};');
  const make = (ua, fine) => vm.runInNewContext(src + '; computerUA', {navigator: {userAgent: ua}, matchMedia: (q) => ({matches: /any-pointer:\s*fine/.test(q) ? fine : false})});
  const UA = {
    linuxChrome: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    linuxFirefox: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
    win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0',
    mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
    gtv: 'Mozilla/5.0 (Linux; Android 14; Google TV Streamer) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    tizen: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/538.1 (KHTML, like Gecko) Version/6.0 TV Safari/538.1',
  };
  ok(make(UA.linuxChrome, true)() === true, 'Linux Chrome with a mouse is a computer');
  ok(make(UA.linuxFirefox, true)() === true, 'Linux Firefox with a mouse is a computer');
  ok(make(UA.win, false)() === true && make(UA.mac, false)() === true, 'Windows / Mac stay computers');
  ok(make(UA.linuxChrome, false)() === false, 'X11 without a fine pointer (an Android box in desktop mode) may be a TV');
  ok(make(UA.gtv, true)() === false && make(UA.tizen, false)() === false, 'TV user agents are no computers');
  const uses = APP.split('computerUA()').length - 1;
  ok(uses >= 3, 'the remote detector (2x) and the TV offer ask computerUA() (' + uses + ')');
  ok(!/\/Windows\|Macintosh\|CrOS\/\.test\(navigator\.userAgent/.test(APP.replace(src, '')), 'no other Windows|Macintosh|CrOS-only computer test left in app.js');
}

// 2. CSS zoom: Firefox < 126 has none. --uiz (which divides the "in windows" heights) is set only where zoom works,
//    and the display-size row is hidden there.
{
  const src = between(APP, 'const zoomWorks = () =>', ';\n') + '\n' + between(APP, 'function applyZoom() {', '\n}\n');
  const run = (supports, w) => {
    const props = {};
    const HTML = {style: {zoom: '', setProperty: (k, v) => { props[k] = v; }, removeProperty: (k) => { delete props[k]; if (k === 'zoom') HTML.style.zoom = ''; }}};
    const ctx = {HTML, cfg: {zoom: 150}, V10: {}, shellName: 'desktop', fitRes: null, zoomOf: (x) => Number(x) || 100,
      window: {innerWidth: w}, CSS: {supports: (p) => p === 'zoom' && supports}};
    ctx.window.CSS = ctx.CSS;
    vm.runInNewContext(src + '; applyZoom();', ctx);
    return {zoom: HTML.style.zoom, uiz: props['--uiz']};
  };
  const chrome = run(true, 2560);
  ok(chrome.zoom === '2' && chrome.uiz === '2', 'with CSS zoom: 150 % x 2560/1920 = 2 (got ' + JSON.stringify(chrome) + ')');
  const ff115 = run(false, 2560);
  ok(!ff115.zoom && ff115.uiz === undefined, 'no CSS zoom (Firefox ESR 115): no zoom and no --uiz (got ' + JSON.stringify(ff115) + ')');
  ok(/if \(!zoomWorks\(\)( && shellName !== 'tv')?\) \{ box\.hidden = true;/.test(APP), 'the display-size control hides itself (and its row) where zoom does nothing (11.15: not on a TV, sized by rem)');
}

// 3. Printing the help page: one full-width column (the hidden tree's 30 % column took the topic)
{
  const H = read('web/help.js');
  const pr = (/'@media print\{[\s\S]*?\}\}',/.exec(H) || [''])[0];
  ok(/\.tnh-tree\{display:none\}/.test(pr.replace(/,\.tnh-[a-z]+/g, '')) || /\.tnh-tree\{display:none\}/.test(pr), 'print hides the tree');
  ok(/\.tnh-body\{display:block;overflow:visible\}/.test(pr), 'print: the body is no two-column grid');
  ok(/\.tnh-art\{overflow:visible/.test(pr) && /max-inline-size:none/.test(pr), 'print: the article runs the full width and is not clipped');
}

// 4. The keyboard bar (osk.js) is not shown on a computer whose window is tablet-sized; a TV box / tablet keep it
{
  const O = read('web/osk.js');
  const src = between(O, 'function wanted() {', '\n  }\n');
  const make = (shell, ua, touch, fine) => vm.runInNewContext(src + '; wanted', {
    TN: {shell: () => shell}, ls: {get: () => false},
    root: {navigator: {userAgent: ua, maxTouchPoints: touch}, matchMedia: (q) => ({matches: /any-pointer: fine/.test(q) ? fine : /coarse/.test(q) ? touch > 0 : false})},
  });
  const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  ok(make('tablet', WIN, 0, true)() === false, 'a 960 px Windows window (tablet shell): no bar');
  ok(make('tablet', 'Mozilla/5.0 (X11; Linux x86_64) Firefox/128.0', 0, true)() === false, 'same on Linux');
  ok(make('tablet', WIN, 10, true)() === true, 'a Windows touch screen keeps the bar');
  ok(make('tablet', 'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K) Chrome/120', 0, false)() === true, 'a TV box seen as a tablet keeps the bar');
  ok(make('tablet', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18 Safari/605', 5, false)() === true, 'an iPad (Macintosh + touch) keeps the bar');
  ok(make('tv', WIN, 0, true)() === true && make('phone', WIN, 0, true)() === true, 'TV / phone shells always have it');
}

// 5. Windows installer: the file's own path never inside a PowerShell '...' string (an apostrophe in a folder name)
{
  const raw = fs.readFileSync(path.join(ROOT, 'windows', 'TeleNova-Setup.cmd'));
  const s = raw.toString('latin1');
  ok(!/'%~f0'/.test(s), "no '%~f0' in the PowerShell command");
  ok(/set "TN_SETUP_SELF=%~f0"/.test(s) && /\$f=\$env:TN_SETUP_SELF;/.test(s), 'the path goes through an environment variable');
  ok(!/[^\r]\n/.test(s), 'CRLF line ends only (cmd.exe misreads LF-only batch files)');
  ok(!/[\x80-\xff]/.test(s), 'ASCII only (cmd reads the file in the console code page)');
}

// 6. PC helper: tools' output is read as UTF-8, never in the PC's code page (text=True: cp1255 / cp1252)
{
  for (const f of ['src/tools/pc_server/hafind.py', 'src/tools/pc_server/pcmedia.py']) {
    const py = read(f);
    ok(!/subprocess\.run\([^)]*text=True/.test(py.replace(/\n\s+/g, ' ')), f + ': no text=True on subprocess.run');
  }
}

console.log('t_desktop_2312 OK (' + n + ' checks)');
