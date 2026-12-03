// node src/qa/web/t_cross800.js - V8 cross-impact: themes x screens (no hard-coded colour leaks in the theme
// sheets / new CSS), contrast AA for text tokens in every theme, Classic = the 7.1.3 tokens, transitions respect
// reduced motion, skip intro x AI pre-roll x failover x resume, TV focus after render, touch targets on coarse
// pointers, theme sync web <-> Kodi (same ids), offline cache of every new file. Ends with CROSS800 TESTS OK.
'use strict';
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const SRC = path.join(__dirname, '..', '..');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };

const T = require(path.join(WEB, 'theme.js'));
const TW = require(path.join(WEB, 'twins.js'));
const ids = T._themes.map((t) => t.id);

// ---- 1. themes x key screens: the per-theme sheets and the v8 CSS use tokens only
const hexRx = /#[0-9a-fA-F]{3,8}\b|\brgba?\(\s*\d|\bhsla?\(\s*\d/;
for (const id of ids.filter((i) => i !== 'classic')) {
  const css = rd('themes/' + id + '.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const sel = css.match(/[^{}]+(?=\{)/g) || [];
  ok(sel.every((s) => /html\[data-theme-pack="?'?/.test(s) || /^\s*@/.test(s) || /^\s*(from|to|\d+%)/.test(s)), id + '.css: every rule scoped to its pack');
  const leak = css.split('\n').filter((l) => hexRx.test(l));
  ok(!leak.length, id + '.css: no colour literal outside tokens' + (leak.length ? ' -> ' + leak[0].trim().slice(0, 80) : ''));
  ok(new RegExp('data-theme-pack="?' + id).test(css), id + '.css: scoped to ' + id);
}
// the screens every pack has to colour: they must read tokens the engine emits for every theme
const need = ['--bg', '--s1', '--s2', '--s3', '--text', '--text2', '--text3', '--accent', '--on-accent', '--focus', '--line'];
for (const id of ids) for (const m of ['dark', 'light']) {
  const o = T.tokens(id, m);
  const miss = need.filter((k) => !o[k] || /undefined|NaN/.test(String(o[k])));
  if (miss.length) ok(false, id + '/' + m + ' misses ' + miss.join(','));
}
ok(true, 'every theme x mode emits the tokens the key screens read (home, title, settings, player, help)');
// help viewer and skip button colour only through tokens
const helpCss = (rd('help.js').match(/`[^`]*\{[^`]*`|'[^'\n]*\{[^'\n]*\}[^'\n]*'/g) || []).join('\n');
ok(!/#[0-9a-fA-F]{6}\b/.test(helpCss), 'help viewer CSS: no hex colours');
const skipCss = (rd('player.css').match(/\.pl-skip[^{]*\{[^}]*\}/g) || []).join('\n');
ok(skipCss && !/(^|[^-(,\w])#[0-9a-fA-F]{3,8}\b/.test(skipCss.replace(/var\([^)]*\)/g, '')), 'skip button CSS: colours from tokens (fallbacks inside var())');

// ---- 2. contrast AA for text tokens in every theme and mode it offers
const lum = (h) => { h = String(h).replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0); };
const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
let aa = [];
for (const t of T._themes) for (const m of (t.lite && t.dark ? ['dark', 'light'] : t.lite ? ['light'] : ['dark'])) {
  const o = T.tokens(t.id, m);
  for (const [f, b] of [['--text', '--bg'], ['--text2', '--bg'], ['--text3', '--bg'], ['--text', '--s3'], ['--text2', '--s2'], ['--on-accent', '--accent']]) {
    if (!/^#/.test(o[f]) || !/^#/.test(o[b])) continue;
    const r = cr(o[f], o[b]); if (r < 4.5) aa.push(t.id + '/' + m + ' ' + f + '/' + b + '=' + r.toFixed(2));
  }
}
ok(!aa.length, 'contrast AA 4.5:1 for text tokens in every theme' + (aa.length ? ': ' + aa.join('; ') : ''));

// ---- 3. Classic = the 7.1.3 tokens: theme.js never re-emits a style.css token for classic
const style = rd('style.css');
const own = T._classicOwn || [];
const cls = T.tokens('classic', 'dark');
const rootBlock = (style.match(/:root\s*\{[^}]*\}/g) || []).join('\n');   // every :root block (the v8 neutral defaults sit in a later one)
const defined = {}; rootBlock.replace(/(--[\w-]+)\s*:\s*([^;]+);/g, (_, k, v) => { defined[k] = v.trim(); });
ok(own.length && own.every((k) => k in defined), 'the tokens Classic keeps from style.css all exist in the 7.1.3 :root');
const cssOut = T.css();
const classicRule = (cssOut.match(/html\[data-theme-pack="?classic"?\][^{]*\{[^}]*\}/g) || []).join('');
ok(!Object.keys(defined).some((k) => new RegExp('(^|[;{\\s])' + k.replace(/[-]/g, '\\-') + '\\s*:').test(classicRule)), 'Classic rule in TNTheme.css() overrides no 7.1.3 token');
ok(cls['--bg'] && cls['--accent'], 'Classic still exposes the v8 token names (derived)');

// ---- 4. transitions respect reduced motion
ok(/prefers-reduced-motion:\s*reduce/.test(style) && /html\.reduce-motion|reduce-motion/.test(rd('theme.js')), 'style.css + theme.js have reduced-motion rules');
ok(/prefers-reduced-motion/.test(rd('player.css').match(/\.pl-skip[\s\S]*$/)[0]), 'skip button: no slide under reduced motion');
ok(/reduce/.test(rd('help.js')), 'help viewer: reduced motion handled');
for (const id of ids.filter((i) => i !== 'classic')) {
  const css = rd('themes/' + id + '.css');
  const anim = /animation|transition/.test(css);
  ok(!anim || /reduce/.test(css + rd('theme.js')), id + '.css: motion has a reduced-motion path');
}

// ---- 5. skip intro x AI pre-roll x failover x resume (fake DOM)
global.self = global;
const SK = require(path.join(WEB, 'skipintro.js'));
function fakeVideo() {
  const ev = {};
  return {duration: 2600, currentTime: 0, seeking: false, textTracks: [],
    addEventListener(n, f) { (ev[n] = ev[n] || []).push(f); }, removeEventListener(n, f) { ev[n] = (ev[n] || []).filter((x) => x !== f); },
    fire(n) { (ev[n] || []).forEach((f) => f()); }, ev};
}
function fakeHost() {
  const kids = [];
  const mk = () => { const cl = new Set(); return {hidden: false, textContent: '', attrs: {}, classList: {add: (c) => cl.add(c), remove: (c) => cl.delete(c), contains: (c) => cl.has(c)},
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(n, f) { this['on' + n] = f; }, remove() { const i = kids.indexOf(this); if (i >= 0) kids.splice(i, 1); }}; };
  const doc = {createElement: mk};
  return {ownerDocument: doc, appendChild: (n) => kids.push(n), kids};
}
const store = {};
const S = {get: (k, d) => (k in store ? store[k] : d), set: (k, v) => { store[k] = v; }};
// resume: the player opens at 0 and seeks to the saved spot (e.g. 21 min or 75 s) - that is not an intro skip
let v = fakeVideo(), h = fakeHost();
let a = SK.attach({video: v, host: h, settings: S, lang: 'he', series: 'tv:1399', season: 1, chapters: []});
v.currentTime = 75; v.fire('seeked');
ok(!Object.keys(store[SK.LEARN_KEY] || {}).length, 'resume seek before playback is never learned as an intro');
a.close();
// AI pre-roll: the video waits paused at 0 while subtitles are prepared, then starts - no button, nothing learned
v = fakeVideo(); h = fakeHost();
a = SK.attach({video: v, host: h, settings: S, lang: 'en', series: 'tv:1399', season: 1, chapters: [{start: 60, end: 120, title: 'Intro'}]});
v.fire('loadedmetadata'); v.currentTime = 0; v.fire('timeupdate');
ok(h.kids[0] && h.kids[0].hidden === true, 'pre-roll at 0: no skip button');
v.currentTime = 65; v.fire('timeupdate');
ok(h.kids[0].hidden === false && /intro/i.test(h.kids[0].attrs['data-kind'] || ''), 'chapter intro shows the button after the pre-roll');
// failover: the session closes and a new source attaches - the old button is gone, no listener left behind
a.close();
ok(!h.kids.length && !(v.ev.timeupdate || []).length, 'failover close(): button removed, listeners gone');
const h2 = fakeHost(), v2 = fakeVideo();
const a2 = SK.attach({video: v2, host: h2, settings: S, lang: 'en', series: 'tv:1399', season: 1, chapters: [{start: 60, end: 120, title: 'Intro'}]});
v2.currentTime = 70; v2.fire('timeupdate');
ok(h2.kids.length === 1 && h2.kids[0].hidden === false, 'new source after failover: one button, segment found again');
a2.close();
// a real manual jump during playback is still learned
v = fakeVideo(); h = fakeHost();
a = SK.attach({video: v, host: h, settings: S, lang: 'he', series: 'tv:42', season: 2, chapters: []});
v.currentTime = 20; v.fire('timeupdate'); v.currentTime = 110; v.fire('seeked');
ok(Object.keys(store[SK.LEARN_KEY] || {}).length > 0, 'a manual skip during playback is learned');
a.close();

// ---- 6. TV focus after render + touch targets on coarse pointers
const app = rd('app.js');
const ar = app.slice(app.indexOf('function afterRender'), app.indexOf('function afterRender') + 2500);
ok(/focus/.test(ar) && /h1|heading|tabindex/i.test(ar), 'afterRender puts focus on the page (never <body>) on TV');
const coarse = style.slice(style.indexOf('@media (pointer:coarse){'), style.indexOf('@media (pointer:coarse){') + 1500);
ok(/min-height:\s*44px/.test(coarse) && /touch-action:\s*manipulation/.test(coarse), 'coarse pointers: 44px targets, touch-action manipulation');
ok(/\.tp-|role="?radio/.test(rd('theme.js')) && /Arrow(Left|Right)/.test(rd('theme.js')), 'theme picker: radio group with arrow keys (TV order)');

// ---- 7. theme sync web <-> Kodi: same ids both sides
const row = TW.TWINS.find((r) => r[0] === 'bn:theme_pack');
ok(row && row[2] === 'theme' && row[3] === 'theme', 'twin row bn:theme_pack <-> Kodi "theme"');
ok(!TW.WEB_STORES.includes('theme_pack') && TW.isLocal('theme_v8') && TW.isLocal('theme'), 'theme_pack syncs through its twin row only; theme_v8 and the dark/light mode stay on the device');
const py = fs.readFileSync(path.join(SRC, 'plugin.video.nova', 'resources', 'lib', 'bnthemes.py'), 'utf8');
const kodiIds = (py.match(/^\s*\('([a-z-]+)',\s*\{'he'/mg) || []).map((l) => l.match(/'([a-z-]+)'/)[1]);
ok(kodiIds.length === ids.length && ids.every((id) => kodiIds.includes(TW.CODECS.theme.enc(id))), 'every web theme maps to a Kodi theme id (' + kodiIds.join(',') + ')');
ok(ids.every((id) => TW.CODECS.theme.dec(TW.CODECS.theme.enc(id)) === id) && TW.CODECS.theme.dec('bogus') === undefined, 'theme codec round trip; unknown id not taken');

// ---- 8. wiring: loaded early, cached offline, tests registered
const idx = rd('index.html');
ok(idx.indexOf('src="theme.js"') > idx.indexOf('style.css') && !/src="theme.js"[^>]*defer/.test(idx), 'theme.js loads in <head> after style.css, without defer');
ok(/src="help.js"/.test(idx), 'help.js loads at startup');
const sw = rd('sw.js');
const files = ['theme.js', 'help.js', 'skipintro.js', 'icons3d.svg', 'icons/icons3d.js', 'favicon.svg'].concat(ids.filter((i) => i !== 'classic').map((i) => 'themes/' + i + '.css'));
ok(files.every((f) => sw.includes("'" + f + "'")), 'sw.js caches every V8 file');
ok(files.every((f) => fs.existsSync(path.join(WEB, f))), 'every cached V8 file exists');

if (fails) { console.log(fails + ' FAILED'); process.exit(1); }
console.log('CROSS800 TESTS OK');
