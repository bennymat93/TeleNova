'use strict';
// The cinema look (web/cinema.js, web/cinema.css): the plain logic, and what old engines / weak devices must be spared.
const fs = require('fs'), path = require('path');
const W = path.join(__dirname, '..', '..', '..', 'web');
const C = require(path.join(W, 'cinema.js'));
let n = 0, bad = 0;
const ok = (c, name) => { n++; if (!c) { bad++; console.log('FAIL ' + name); } };

// ---- the title's logo: the interface language, then English, then the original one, then one without a language
const L = (l, f, v) => ({iso_639_1: l, file_path: f, vote_average: v || 0});
ok(C.pickLogo([L('en', '/a.png', 9), L('he', '/b.png'), L(null, '/c.png')], 'he', 'ja').path === '/b.png', 'Hebrew logo first');
ok(C.pickLogo([L('ja', '/j.png', 9), L('en', '/a.png')], 'he', 'ja').path === '/a.png', 'then English');
ok(C.pickLogo([L('ja', '/j.png'), L(null, '/c.png', 9)], 'he', 'ja').path === '/j.png', 'then the original language');
ok(C.pickLogo([L('en', '/a.svg', 1), L('en', '/a.png', 0)], 'he', 'en').path === '/a.png', 'a PNG before an SVG');
ok(C.pickLogo([L('he', '/x.png?u=1'), L('he', 'https://evil/x.png')], 'he', 'en') === null, 'only a plain TMDb file name');
ok(C.pickLogo(null, 'he', 'en') === null && C.pickLogo([], 'he', 'en') === null, 'no list, no logo');

// ---- the picture's size
ok(C.artSize({width: 1920, dpr: 1, shell: 'tv', lite: true}) === 'w780', 'lite: w780');
ok(C.artSize({width: 1920, dpr: 1, shell: 'tv'}) === 'w1280', 'a strong TV: w1280');
ok(C.artSize({width: 1920, dpr: 1, shell: 'desktop'}) === 'original', 'a wide computer: the original');
ok(C.artSize({width: 1920, dpr: 2, shell: 'desktop', save: true}) === 'w780', 'data saver: w780');
ok(C.artSize({width: 390, dpr: 3, shell: 'phone'}) === 'w1280' && C.artSize({width: 360, dpr: 2, shell: 'phone'}) === 'w780', 'phones by their real pixels');
ok(C.resize('https://image.tmdb.org/t/p/w1280/a.jpg', 'w780') === 'https://image.tmdb.org/t/p/w780/a.jpg', 'a TMDb address changes size');
ok(C.resize('https://x.example/t/p/w1280/a.jpg', 'w780') === 'https://x.example/t/p/w1280/a.jpg', 'another address stays');

// ---- the plate of a channel logo
const S = 8, px = (f) => { const a = []; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) a.push.apply(a, f(x, y)); return a; };
const mid = (x, y) => x > 1 && x < 6 && y > 1 && y < 6;
ok(C.plateOf(px(() => [200, 10, 10, 255]), S).css === 'rgb(200,10,10)', 'a logo with its own background continues it');
ok(C.plateOf(px((x, y) => (mid(x, y) ? [10, 10, 10, 255] : [0, 0, 0, 0])), S).kind === 'light', 'a black logo stands on a light plate');
ok(C.plateOf(px((x, y) => (mid(x, y) ? [255, 255, 255, 255] : [0, 0, 0, 0])), S).kind === 'deep', 'a white logo stands on a deep plate');
ok(C.plateOf(px(() => [0, 0, 0, 0]), S) === null, 'an empty picture has no plate');

// ---- the tone of a title logo: only a flat one is redrawn black or white
ok(C.toneOf(px(() => [8, 8, 8, 255])) === 'inv', 'a black logo is drawn white on the dark look');
ok(C.toneOf(px(() => [250, 250, 250, 255])) === 'pale', 'a white logo is drawn black on the light look');
ok(C.toneOf(px((x) => (x < 6 ? [5, 5, 5, 255] : [190, 150, 90, 255]))) === 'dim', 'a dark logo with a drawing in it keeps its picture');
ok(C.toneOf(px((x) => (x < 3 ? [40, 40, 40, 255] : [240, 240, 240, 255]))) === '', 'a pale logo with a drawing in it keeps its picture');
ok(C.toneOf(px(() => [220, 40, 30, 255])) === '', 'a coloured logo stays');
ok(C.toneOf(px(() => [0, 0, 0, 0])) === '', 'an empty logo stays');

// ---- old engines and weak devices
const js = fs.readFileSync(path.join(W, 'cinema.js'), 'utf8').replace(/^\s*\/\/.*$/gm, ''), css = fs.readFileSync(path.join(W, 'cinema.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
ok(!/\?\.[a-zA-Z(\[]|\?\?|\(\?<[=!]/.test(js), 'cinema.js: no ES2020 syntax');
ok(!/:has\(|:is\(|:where\(|(^|[;{\s])inset:|[;{\s]aspect-ratio:|clamp\(|color-mix|@container|@layer/.test(css), 'cinema.css: nothing an old engine drops');
let depth = 0, sel = true;
css.replace(/@font-face\{[^}]*\}/g, '').replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*\}/g, '').split(/[{}]/).forEach((x) => { const s = x.trim(); if (/^html|^\.|^#|^\$/.test(s) && !/^[a-z-]+\s*:/.test(s)) s.split(/,(?![^(]*\))/).forEach((y) => { if (y.trim() && !/^html:root:root:root:root\[data-ui="v10"\]/.test(y.trim())) sel = y; }); });
ok(sel === true, 'every rule is limited to the V10 interface: ' + sel);
ok(!/:focus-visible[^,{]*,|,[^,{]*[^(]:focus-visible/.test(css.replace(/:not\(:focus-visible\)/g, '')), ':focus-visible is in no selector list');
(css.match(/[^{}]*\{[^{}]*backdrop-filter:blur[^{}]*\}/g) || []).forEach((r) => ok(/:not\(\.lite\):not\(\[data-shell="tv"\]\)/.test(r), 'blur never on the lite look or a TV: ' + r.slice(0, 80)));
ok(/\.immersive \.cine-dots i::before\{animation:none/.test(css) && /doc\.hidden \|\| H\.classList\.contains\('cine-off'\)/.test(js), 'the banner stands still under an open player');
ok(/\.cine-off #cine/.test(css) && /e\.id === 'pl-root'/.test(js), 'the open player (a layer on <body>) stops the picture');
ok(/\.nplay #cine/.test(css) && /\.immersive #cine/.test(css), 'the picture is not drawn while a video plays');
const sw = fs.readFileSync(path.join(W, 'sw.js'), 'utf8');
['cinema.css', 'cinema.js', 'fonts/Heebo-he.woff2', 'fonts/Heebo-latin.woff2'].forEach((f) => ok(sw.indexOf(f) > 0 && fs.existsSync(path.join(W, f)), f + ' is kept for offline'));

// ---- the packs that are colourings of the look (theme.js tintCss): every text readable on every plane, dark and light
const T = require(path.join(W, 'theme.js')), tcss = T.tintCss();
const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
T.TINTS.forEach((id) => {
  const blocks = tcss.split('\n').filter((l) => l.indexOf('data-tint="' + id + '"') > 0 && l.indexOf('{--bn-bg') > 0);
  ok(blocks.length === 3 && blocks.every((b) => /data-ui="v10"/.test(b)), id + ': dark, light and the system\'s light, only with V10');
  blocks.forEach((b) => {
    const v = (k) => (new RegExp('--bn-' + k + ':(#[0-9a-fA-F]{6})').exec(b) || [])[1];
    ['bg', 's1', 's2'].forEach((p) => ['text', 'text2', 'text3', 'accent-text'].forEach((t) => ok(ratio(v(t), v(p)) >= 4.5, id + ' ' + t + ' on ' + p + ' ' + ratio(v(t), v(p)).toFixed(2))));
    ok(ratio(v('on-accent'), v('accent')) >= 4.5 && ratio(v('on-focus'), v('focus')) >= 4.5, id + ': the ink of a gold and of a focused button');
  });
});
ok(/has-qvoice/.test(fs.readFileSync(path.join(W, 'device.js'), 'utf8')) && /\.has-qvoice \.top \.ais-voice\{display:none\}/.test(css), 'one microphone in the top bar');
console.log((bad ? 'FAILED ' + bad + ' of ' : 'OK ') + n + ' cinema');
process.exit(bad ? 1 : 0);
