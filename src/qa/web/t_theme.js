// node src/qa/web/t_theme.js - v8 web/theme.js (TNTheme): 7+ packs, full token sets, WCAG AA contrast, Classic =
// the exact style.css tokens, per-theme stylesheets use tokens only, migration to Nova Night once, set/on('change'),
// mountPicker / preview on a tiny fake DOM, he/en/ru names. Ends with THEME TESTS OK.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const SRC = fs.readFileSync(path.join(WEB, 'theme.js'), 'utf8');
const T = require(path.join(WEB, 'theme.js'));
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };

// ---- registry
const th = T._themes, ids = th.map((t) => t.id);
ok(th.length >= 7 && new Set(ids).size === ids.length, 'at least 7 unique themes (' + ids.join(', ') + ')');
ok(T.DEFAULT === 'nova' && ids.includes('classic') && ids.filter((i) => i !== 'nova' && i !== 'classic').length >= 5, 'Nova Night default, Classic kept, 5+ more');
ok(th.every((t) => ['he', 'en', 'ru'].every((l) => t.name[l] && t.desc[l])), 'every name and description in he / en / ru');

// ---- full token sets
const keys = Object.keys(T.tokens('nova', 'dark'));
const need = ['--bg', '--s1', '--s4', '--text', '--accent', '--focus', '--e1', '--e5', '--glass', '--blur', '--r-card', '--font', '--rt-teal', '--m-enter', '--i3d-top', '--alt'];
ok(need.every((k) => keys.includes(k)), 'token set has colours, surfaces, e1-e5, glass, radii, focus, accent, rating, motion, 3D icon');
let full = true;
for (const t of th) for (const m of ['dark', 'light']) {
  const o = T.tokens(t.id, m);
  if (keys.some((k) => o[k] === undefined || o[k] === '' || /undefined|NaN/.test(String(o[k])))) { full = false; console.log('  missing in', t.id, m); }
}
ok(full, 'every theme x mode has the full token set');

// ---- contrast (WCAG 2.2 AA)
const lum = (h) => { h = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0); };
const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
let aa = true;
for (const t of th) for (const m of (t.lite && t.dark ? ['dark', 'light'] : t.lite ? ['light'] : ['dark'])) {
  const o = T.tokens(t.id, m);
  const pairs = [['--text', '--bg', 4.5], ['--text2', '--bg', 4.5], ['--text3', '--bg', 4.5], ['--text', '--s2', 4.5], ['--text2', '--s2', 4.5], ['--text3', '--s1', 4.5],
    ['--on-accent', '--accent', 4.5], ['--accent-text', '--bg', 4.5], ['--accent-text', '--s1', 4.5], ['--focus', '--bg', 3], ['--focus', '--s2', 3]];
  for (const [f, b, min] of pairs) { const r = cr(o[f], o[b]); if (!(r >= min)) { aa = false; console.log('  ' + t.id + '/' + m + ' ' + f + ' on ' + b + ' = ' + r.toFixed(2)); } }
}
ok(aa, 'contrast AA: text 4.5:1 on bg / surfaces, text on accent, focus ring 3:1');

// ---- Classic == style.css
const css0 = fs.readFileSync(path.join(WEB, 'style.css'), 'utf8');
const rootBlock = (sel) => { const i = css0.indexOf(sel + '{'); const j = css0.indexOf('}', i); const o = {}; css0.slice(i, j).replace(/(--[\w-]+):([^;]+)/g, (_, k, v) => { o[k] = v.trim(); }); return o; };
const sd = rootBlock(':root'), sl = rootBlock(':root[data-theme="light"]');
const map = [['--bg', '--bg'], ['--s1', '--s1'], ['--s2', '--s2'], ['--s3', '--s3'], ['--text', '--text'], ['--text2', '--text2'], ['--text3', '--text3'], ['--accent-text', '--accent-text'], ['--focus', '--focus'], ['--danger', '--danger'], ['--ok', '--ok']];
const cd = T.tokens('classic', 'dark'), cl = T.tokens('classic', 'light');
ok(map.every(([a, b]) => sd[b] && cd[a].toLowerCase() === sd[b].toLowerCase()) && cd['--accent'] === sd['--accent'] && cd['--on-accent'] === sd['--on-accent'] && cd['--live'] === sd['--live'], 'Classic dark = style.css :root');
ok(map.every(([a, b]) => !sl[b] || cl[a].toLowerCase() === sl[b].toLowerCase()), 'Classic light = style.css light');
const gen = T.css();
const classicBlocks = gen.split('\n').filter((l) => l.startsWith('html:root[data-theme-pack="classic"]'));
ok(classicBlocks.length && classicBlocks.every((l) => !/[{;]--(bg|s1|text|accent|e1|r):/.test(l)), 'Classic never re-emits a style.css token (looks exactly as before)');
ok(ids.every((i) => gen.includes('html:root[data-theme-pack="' + i + '"]') && gen.includes('[data-tp-preview="' + i + '"]')), 'generated CSS: page + preview selectors for every pack');
ok(/prefers-reduced-motion:reduce/.test(gen) && /html\[data-theme-pack\]\.lite/.test(gen) && /data-shell="tv"\]\{--glass:var\(--glass-solid\)/.test(gen), 'reduced-motion and TV-lite variants');
ok(/data-shell="tv"\],\[data-tp-preview\][^{]*\{--fs-display:4.5rem/.test(gen) && /data-shell="phone"\][^{]*\{--fs-display:32px/.test(gen), 'typography scale per device');

// ---- per-theme stylesheets: tokens only
let tok = true;
for (const i of ids.filter((x) => x !== 'classic')) {
  const f = path.join(WEB, 'themes', i + '.css');
  if (!fs.existsSync(f)) { tok = false; console.log('  missing', f); continue; }
  const s = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  if (/#[0-9a-f]{3,8}\b|rgba?\(/i.test(s)) { tok = false; console.log('  hard-coded colour in', i + '.css'); }
  if (!s.includes('[data-theme-pack="' + i + '"]')) { tok = false; console.log('  not scoped', i); }
}
ok(tok, 'web/themes/<id>.css exist for every pack, scoped, no hard-coded colours');
ok(!/\?\.|\?\?|\bclass\s+\w+\s*\{[^}]*#/.test(SRC), 'ES2019 (no ?. / ??)');

// ---- runtime on a fake DOM
function fakeDom() {
  const byId = {};
  const mk = (tag) => {
    const e = {tagName: tag.toUpperCase(), children: [], attrs: {}, parentNode: null, ownerDocument: null, listeners: {}, textContent: '', isConnected: true,
      classList: {s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, contains(c) { return this.s.has(c); }},
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') byId[v] = this; }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; }, removeChild(c) { this.children.splice(this.children.indexOf(c), 1); c.parentNode = null; return c; },
      get firstChild() { return this.children[0] || null; }, addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
      focus() {}, querySelector(sel) { const m = /data-theme-id="(\w+)"/.exec(sel); const walk = (n) => { for (const c of n.children) { if (m && c.attrs['data-theme-id'] === m[1]) return c; const r = walk(c); if (r) return r; } return null; }; return walk(this); }};
    Object.defineProperty(e, 'className', {set(v) { v.split(' ').filter(Boolean).forEach((c) => e.classList.add(c)); }, get() { return [...e.classList.s].join(' '); }});
    Object.defineProperty(e, 'id', {set(v) { e.setAttribute('id', v); }, get() { return e.attrs.id || ''; }});
    return e;
  };
  const doc = {createElement: (t) => { const e = mk(t); e.ownerDocument = doc; return e; }, createTextNode: (t) => ({textContent: t, attrs: {}, children: []}), getElementById: (i) => byId[i] || null, querySelectorAll: () => []};
  doc.documentElement = doc.createElement('html'); doc.documentElement.lang = 'he'; doc.documentElement.dir = 'rtl';
  doc.head = doc.createElement('head'); doc.documentElement.appendChild(doc.head);
  return doc;
}
function boot(stored) {
  const mem = Object.assign({bn_ui_v10: '0'}, stored), helpCalls = [];
  const win = {document: fakeDom(), localStorage: {getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; }},
    addEventListener() {}, dispatchEvent() {}, CustomEvent: function () {}, matchMedia: () => ({matches: false}), setTimeout: (f) => f(),
    TNHelp: {button: (id, o) => { helpCalls.push(id); const b = win.document.createElement('button'); b.className = 'help-q'; return b; }}};
  vm.runInNewContext(SRC, {window: win, setTimeout: (f) => f(), JSON, Object, Array, String, Math, parseInt, module: undefined});
  return {win, mem, helpCalls};
}
let b = boot({});
ok(b.win.TNTheme.current() === 'nova' && b.mem.bn_theme_v8 === '1' && b.win.document.documentElement.getAttribute('data-theme-pack') === 'nova', 'new device: Nova Night, migration marked');
ok(!!b.win.document.getElementById('tn-theme-tokens') && b.win.document.getElementById('tn-theme-css').getAttribute('href') === 'themes/nova.css', 'tokens <style> + themes/nova.css linked');
b = boot({bn_theme_pack: '"classic"'});
ok(b.win.TNTheme.current() === 'classic', 'a pack already synced in before the migration is kept');
b = boot({bn_theme_pack: '"classic"', bn_theme_v8: '1'});
ok(b.win.TNTheme.current() === 'classic' && !b.win.document.getElementById('tn-theme-css'), 'switched back to Classic: stays, no extra stylesheet');
b = boot({});
let seen = null; b.win.TNTheme.on('change', (id, prev) => { seen = [id, prev]; });
ok(b.win.TNTheme.set('neon') && seen && seen[0] === 'neon' && seen[1] === 'nova' && b.mem.bn_theme_pack === '"neon"', 'set(id) stores, applies and fires on(change)');
ok(!b.win.TNTheme.set('nope') && b.win.TNTheme.current() === 'neon', 'unknown id refused');
ok(b.win.document.getElementById('tn-theme-css').getAttribute('href') === 'themes/neon.css', 'stylesheet follows the pack');
const host = b.win.document.createElement('div');
b.win.TNTheme.mountPicker(host);
const grid = host.children.find((c) => c.classList.contains('tp-grid'));
ok(grid && grid.getAttribute('role') === 'radiogroup' && grid.children.length === ids.length, 'picker: one radio per theme');
ok(grid.children.filter((c) => c.getAttribute('aria-checked') === 'true').map((c) => c.attrs['data-theme-id']).join() === 'neon', 'picker marks the current theme');
ok(grid.children.every((c) => c.children[0].getAttribute('data-tp-preview') === c.attrs['data-theme-id']), 'each card has a live preview of its own pack');
ok(b.helpCalls.includes('themes'), 'TNHelp.button("themes") next to the picker title');
grid.children.find((c) => c.attrs['data-theme-id'] === 'velvet').listeners.click[0]();
ok(b.win.TNTheme.current() === 'velvet', 'click on a card switches the theme');
ok(b.win.TNTheme.list().length === ids.length && b.win.TNTheme.list()[0].name === 'לילה נובה', 'list() localised (he)');
const k = T.kodiColors('nova');
ok(k.accent === 'FFF2B84B' && k.bg === 'FF0A0B14', 'kodiColors: AARRGGBB for the Kodi skin settings');

// ---- audit fixes (v8 review)
const CSS = T.css(), WEBF = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
ok(th.every((t) => /^inset 0 1px 0 /.test(T.tokens(t.id, 'dark')['--rim']) && !/inset/.test(T.tokens(t.id, 'dark')['--rim-c'])), '--rim is a shadow layer, --rim-c the colour');
ok(!/var\(--rim\)/.test(['neon', 'velvet', 'aurora', 'ocean', 'frost', 'tiles', 'nova'].map((p) => WEBF('themes/' + p + '.css')).join('')), 'pack css never uses --rim as a colour');
ok(th.filter((t) => t.glass).every((t) => /^blur\(/.test(T.tokens(t.id, 'dark')['--glass-blur'])), 'every glass pack emits --glass-blur');
const clsBlock = (CSS.match(/html:root\[data-theme-pack="classic"\]\{[^}]*\}/) || [''])[0];
ok(clsBlock && ['--accent-hi', '--glow-accent', '--sheen', '--glass', '--glass-blur', '--rim'].every((n) => clsBlock.indexOf(n + ':') < 0), 'Classic emits none of the v8-only looks');
ok(!/tp-switching \*/.test(CSS) && /tp-switching:not\(\.lite\):not\(\.reduce-motion\):not\(\[data-shell="tv"\]\)/.test(CSS) && !/tp-switching[^{]*\{[^}]*!important/.test(CSS), 'switch cross-fade: big surfaces only, not on TV / lite / reduced motion, no !important');
const tiles = T.tokens('tiles', 'dark');
ok(['--hue-live', '--hue-radio', '--hue-sports', '--hue-links', '--hue-ai'].every((h) => cr(tiles['--on-hue-ink'], tiles[h]) >= 4.5) && cr(tiles['--on-hue'], tiles['--hue-series']) >= 4.5, 'Tile Grid tile text AA on every hue');
{ const tc = WEBF('themes/tiles.css');
  ok(!/nth-child\(6n/.test(tc) && !/var\(--hue-/.test(tc), 'Tile Grid: no colour by position any more (11.18.1, owner: one colour)');
  ok(/\.tile:nth-child\(n\)\{background:linear-gradient\(/.test(tc) && /\.tile:nth-child\(n\) \.ic\{background:linear-gradient\(135deg,var\(--accent-hi\)/.test(tc), 'Tile Grid: one gradient on every tile and its icon plate');
  ok(/\.tile:nth-child\(n\) small\{color:var\(--text2\)\}/.test(tc), 'Tile Grid subtitle in the second text colour'); }
ok(cr(T.tokens('frost', 'light')['--on-accent'], T.tokens('frost', 'light')['--accent']) >= 4.5 && /\.btn:not\(\.ghost\)\{background-image:none/.test(WEBF('themes/frost.css')), 'Frost buttons flat accent (AA)');
ok(/not\(\[data-theme-pack="classic"\]\)\[data-shell="phone"\]:not\(\.lite\) \.tabs\{background:var\(--glass-solid\)/.test(WEBF('style.css')), 'phone tab bar: packs use their own surface');
b = boot({});
ok(b.mem.bn_theme_pack_seeded === '1' && b.win.TNTheme.seeded(), 'migration marks the default as seeded (not a choice)');
b.win.TNTheme.set('ocean');
ok(!('bn_theme_pack_seeded' in b.mem) || b.mem.bn_theme_pack_seeded == null, 'a real choice clears the seed mark');
b = boot({}); b.mem.bn_theme_pack = '"velvet"'; b.win.TNTheme.sync();
ok(b.win.document.documentElement.getAttribute('data-theme-pack') === 'velvet', 'sync(): a pack written in this tab (sync pull) is applied');
const APP = WEBF('app.js'), WS = WEBF('websync.js');
ok(/k === 'theme_pack'[^\n]*TNTheme\.sync\(\)/.test(APP), 'TN.put(theme_pack) re-applies the theme at once');
ok(/seededDefault \? 0 : stampNow/.test(WS), 'websync stamps a seeded default 0 (account wins)');
ok(/TNTheme\.apply\(TNTheme\.current\(\), \{instant: true\}\)/.test(APP), 'applyCfg leaves theme-color to the pack');
ok(!/\{0\}/.test(APP), 'no {0} placeholders (I18N.t replaces %s)');
const HJ = WEBF('help.js');
ok(/ALIAS = \{theme: 'themes'/.test(HJ) && /'page_'/.test(HJ), 'help: page_* / theme / settings_general resolve to topics');
ok(/pushState/.test(HJ) && /'popstate', onPop/.test(HJ) && /position = 'fixed'/.test(HJ), 'help overlay: Back closes it, iOS scroll lock');
ok(/set_autoskip/.test(APP) && /auto_skip_intro/.test(APP), 'Settings > Playback has the auto skip switch');

console.log(fails ? 'THEME TESTS FAILED ' + fails : 'THEME TESTS OK');
process.exit(fails ? 1 : 0);
