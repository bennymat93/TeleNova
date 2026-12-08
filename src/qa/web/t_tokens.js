// V10 U1: web/tokens.css (generated from src/design/bn.tokens.json) is loaded, declares only --bn-* custom properties
// and the "BN Rubik" faces, and changes nothing that 9.4.9 draws: the alias block is behind html:root[data-ui="v10"].
// node src/qa/web/t_tokens.js
'use strict';
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const cp = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

const css = rd('tokens.css'), idx = rd('index.html'), sw = rd('sw.js'), style = rd('style.css');

// ---- 1. wiring: one <link>, before style.css (removing it is the whole rollback); precached tolerantly
ok(idx.split('href="tokens.css"').length === 2, 'index.html links tokens.css once');
ok(/<link rel="stylesheet" href="tokens\.css">\r?\n<link rel="stylesheet" href="style\.css">\r?\n<link rel="stylesheet" href="player\.css">/.test(idx), 'order: tokens.css, style.css, player.css');
const shellTxt = /const SHELL = \[([\s\S]*?)\];/.exec(sw)[1], modTxt = /const MODULES = \[([\s\S]*?)\];/.exec(sw)[1];
ok(modTxt.includes("'tokens.css'") && !shellTxt.includes("'tokens.css'"), 'sw.js: tokens.css in MODULES (a miss cannot fail the install), not in SHELL');

// ---- 2. the rules: split into {selector, body}, media blocks flattened
const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [];
(function walk(s) {
  let i = 0;
  while (i < s.length) {
    const o = s.indexOf('{', i);
    if (o < 0) break;
    let d = 1, j = o + 1;
    while (j < s.length && d) { if (s[j] === '{') d++; else if (s[j] === '}') d--; j++; }
    const sel = s.slice(i, o).trim(), body = s.slice(o + 1, j - 1);
    if (/^@media/.test(sel)) walk(body); else rules.push({sel, body});
    i = j;
  }
})(flat);
const ALIAS = 'html:root[data-ui="v10"]:not([data-theme-pack])';   // U2: an old theme pack keeps every old value
const ALLOWED = ['@font-face', ':root', ':root[data-theme="light"]', ':root:not([data-theme="dark"])', ':root[data-shell="tv"]', 'html.reduce-motion', ALIAS];
ok(rules.length >= 8 && rules.every((r) => ALLOWED.includes(r.sel)), 'only the root element and @font-face are addressed: ' + rules.map((r) => r.sel).filter((s) => !ALLOWED.includes(s)).join(' | '));
const decls = (r) => r.body.split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const k = d.indexOf(':'); return [d.slice(0, k).trim(), d.slice(k + 1).trim()]; });
const plain = rules.filter((r) => r.sel !== '@font-face' && r.sel !== ALIAS);
ok(plain.every((r) => decls(r).every(([k]) => /^--bn-[a-z0-9-]+$/.test(k))), 'outside the alias block every declaration is a --bn-* custom property (no element is styled, no color-scheme)');
ok(!/--bn-[a-z0-9-]+\s*:/.test(style) && !/--bn-[a-z0-9-]+\s*:/.test(rd('player.css')), 'style.css / player.css declare no --bn-* name (one writer: the generator)');

// ---- 3. themes and shells cover the same names
const names = (sel) => { const s = new Set(); rules.filter((r) => r.sel === sel).forEach((r) => decls(r).forEach(([k]) => s.add(k))); return s; };
const root = names(':root'), light = names(':root[data-theme="light"]'), sys = names(':root:not([data-theme="dark"])'), tv = names(':root[data-shell="tv"]');
ok(light.size === 19 && [...light].every((k) => root.has(k)) && [...light].join() === [...sys].join(), 'light: 19 colours, the same list for the switch and for the system preference');
ok([...root].filter((k) => /^--bn-(fs-|ring|radius|kav|gap|ctl|safe-)/.test(k)).every((k) => tv.has(k)) && [...tv].every((k) => root.has(k)), 'TV shell: every size and font size has a rem value');
ok(rules.filter((r) => r.sel === ':root[data-shell="tv"]').every((r) => decls(r).every(([, v]) => /^[\d.]+rem$/.test(v))), 'TV sizes are rem (1rem = 16 px of the 1920 canvas, style.css)');
const still = names('html.reduce-motion');
ok(['--bn-dur-fast', '--bn-dur-mid', '--bn-dur-slow', '--bn-focus-scale'].every((k) => still.has(k)) && /@media \(prefers-reduced-motion:reduce\)\{:root\{--bn-dur-fast:0ms/.test(css), 'reduced motion: the system setting and the app switch (html.reduce-motion) zero the durations');
// values the design table states (docs/v10/phase2/21 section 3)
const val = (sel, k) => { let v; rules.filter((r) => r.sel === sel).forEach((r) => decls(r).forEach(([a, b]) => { if (a === k) v = b; })); return v; };
ok(val(':root', '--bn-bg') === '#0b0f19' && val(':root', '--bn-accent') === '#edb345' && val(':root', '--bn-focus') === '#f8f0da' && val(':root[data-theme="light"]', '--bn-bg') === '#f5f3ef' && val(':root[data-theme="light"]', '--bn-accent-text') === '#7b5100', 'colours = the design table');

// ---- 4. the alias block is inert until the V10 interface sets data-ui
const al = rules.filter((r) => r.sel === ALIAS);
ok(al.length === 1 && rules.indexOf(al[0]) === rules.length - 1, 'one alias block, last');
const amap = decls(al[0]);
ok(amap.length >= 30 && amap.every(([k, v]) => /^--[a-z0-9-]+$/.test(k) && !/^--bn-/.test(k) && /^var\(--bn-[a-z0-9-]+\)$/.test(v) && root.has(v.slice(4, -1))), 'alias: old name -> an existing token');
ok(amap.every(([k]) => new RegExp('[{;\\s]' + k + ':').test(style)), 'alias: every old name exists in style.css');
// (step U2 sets data-ui from the ui_v10 flag; this file only proves that the block cannot apply without it)
ok(al[0].sel.indexOf('[data-ui="v10"]') > 0 && !/<html[^>]*data-ui/.test(idx), 'the alias block needs data-ui="v10", which index.html does not carry: flag off = the 9.4.9 values');

// ---- 5. fonts: bundled under their own family name, so the "Rubik" that style.css already names resolves as before
const faces = rules.filter((r) => r.sel === '@font-face').map((r) => { const o = {}; decls(r).forEach(([k, v]) => { o[k] = v; }); return o; });
ok(faces.length === 3 && faces.map((f) => f['font-weight']).join() === '400,500,700', 'three static faces: 400 / 500 / 700');
ok(faces.every((f) => f['font-family'] === '"BN Rubik"' && f['font-display'] === 'swap' && f['font-style'] === 'normal'), 'family "BN Rubik" (not "Rubik"), font-display:swap');
ok(/^"BN Rubik",Rubik,/.test(val(':root', '--bn-font')), '--bn-font starts with the bundled family');
for (const f of faces) {
  const m = /^url\((fonts\/Rubik-(Regular|Medium|Bold)\.woff2)\) format\("woff2"\)$/.exec(f.src);
  ok(m, 'face source is a local woff2: ' + f.src);
  const b = fs.readFileSync(path.join(WEB, m[1]));
  ok(b.toString('latin1', 0, 4) === 'wOF2' && b.readUInt32BE(8) === b.length && b.length < 100 * 1024, m[1] + ' is a WOFF2 file of the stated length, under 100 KB');
  const ttf = fs.readFileSync(path.join(ROOT, 'src', 'design', 'fonts', 'Rubik-' + m[2] + '.ttf'));
  ok(ttf.readUInt32BE(0) === 0x00010000 && b.readUInt32BE(4) === 0x00010000, 'TrueType source kept in src/design/fonts');
}
ok(/SIL OPEN FONT LICENSE Version 1\.1/.test(fs.readFileSync(path.join(ROOT, 'src', 'design', 'fonts', 'OFL.txt'), 'utf8')), 'the font licence travels with the files');

// ---- 6. engine floor (style.css header: Chromium 73 / Safari 12.1 / Firefox 67): nothing newer in this file
ok(!/clamp\(|min\(|max\(|:has\(|:is\(|:where\(|inset|color-mix|oklch\(|oklab\(|@layer|@container|@property|aspect-ratio|dvh/.test(flat), 'no syntax above the 9.4.9 floor (hex colours, px / rem / ms only)');
ok(!/#[0-9a-f]{3,8}/i.test(al[0].body), 'alias block carries no literal colour');

// ---- 7. the generated files are up to date and the contrast gate holds (the release gate)
const py = process.platform === 'win32' ? 'python' : 'python3';
const r = cp.spawnSync(py, [path.join(ROOT, 'src', 'tools', 'tokens_build.py'), '--check'], {encoding: 'utf8'});
ok(r.status === 0 && / 0 failures/.test(r.stdout), 'tokens_build.py --check: ' + String(r.stdout || r.stderr || r.error).trim().split('\n').slice(-3).join(' / '));

console.log('t_tokens OK (' + n + ' checks)');
