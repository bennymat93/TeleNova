// 6.7.5 (owner requirement R3): ALL playback is internal. A static scan of web/*.js (not vendor/): no file may open
// something to play outside the app - no window.open, no target=_blank, no location change, no other player's
// address scheme (vlc://, intent://, ...). What is not playback is named in ALLOW below, one entry per use with its
// reason: sign-in pop-ups and their return page, setup / help pages of a key, information pages about a title, the
// download of the Kodi build, and the app shells' bridge to their in-app official player.
// A new use must either stay inside the app or be added to ALLOW with a reason a reviewer accepts.
//   node t_noexternal.js            scan web/
//   node t_noexternal.js --list     print every hit with its verdict (for a report)
'use strict';
const fs = require('fs');
const path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');

// what counts as "leaves the app"
const HITS = [
  ['window.open', /\bwindow\s*\.\s*open\s*\(/],
  ['_blank', /_blank/],
  ['location change', /\blocation\s*\.\s*(?:assign|replace)\s*\(|\blocation(?:\s*\.\s*href)?\s*=(?!=)/],
  ['another player\'s scheme', /['"`](?:vlc|intent|kodi|potplayer|infuse|mxplayer|nplayer-https?|vlc-x-callback):\/\//i],
];
// file -> [[pattern, reason]]. The pattern is looked for in the hit line and the two lines above it (a link is often
// built on one line and given its target on the next). '*' = the whole file.
const ALLOW = {
  'ha.js': [[/w\.open\(url, '_blank', 'noopener'\)/, 'Home Assistant UI in a plain browser (the home server, not a player)']],
  'remote_agent.js': [[/root\.location\.href = u/, 'the phone remote page served by the TV on the home network (not a player)']],
  'app.js': [
    [/themoviedb\.org\/\$\{type\}|imdb\.com\/title\//, 'information pages about a title (TMDb / IMDb), not a player'],
    [/releases\/latest/, 'the download of the Kodi build'],
    // V10 INPUT (audit item "Open in a new tab is lost"): the right-click menu of a card that is a link (card()
    // opts.href = a page of this app, #/title/...) offers the browser's own "new tab" again; mouse only
    [/core_new_tab/, 'the right-click menu of a card link: the app\'s own page in a new tab (not a player)'],
  ],
  'gdrive.js': [
    [/authUrl\(/, 'the Google sign-in window / redirect'],
    [/gd_console/, 'the setup page of the viewer\'s own Google key'],
  ],
  'drives.js': [[/window\.open\(consent/, 'the Google sign-in window (read only), shown only when an OAuth client for it is set'],
    [/a\.target = '_blank'; a\.rel = 'noopener noreferrer'; ls\.append/, 'the how-to links of the drives page (the sites of the drives and setup docs, not a player)']],
  'gdrive_cb.js': [['*', 'the return page of the Google sign-in (no playback)']],
  // V9.4: attribution links the data licences require (TMDB notice, CC BY-SA / ODbL credits) - information pages, not players
  'metaindex.js': [[/mi_from/, 'the credit link of a synopsis (Wikipedia / TVmaze / AniList / Internet Archive licence page)']],
  'stats.js': [[/c\.href/, 'Credits and licences: each data source and its licence page']],
  'addons.js': [[/b \+ '\/configure'/, 'the settings page of the viewer\'s own Stremio add-on (its own form, not a player)']],
  'services.js': [
    [/\/\^https:\/\.test\(href\)/, 'linkBtn: the setup pages of the services\' keys'],
  ],
  // 11.0.2: the free / premium sources pages - the setup button and the "site" link of each service (its own sign-up /
  // key page, like services.js linkBtn); app routes (#/...) stay inside; nothing here plays
  'srcpages.js': [[/\/\^https:\/\.test\(href\)/, 'srcpages link(): the sites / key pages of the sources (not a player)']],
  'rd.js': [[/rd_open_site/, 'the Real-Debrid device sign-in page']],
  'telegram.js': [[/tgm_open_tg/, 'opens a chat in Telegram (the chat itself, not a file to play)']],
  'watch.js': [
    [/kind: 'intent'/,'the address the shell\'s official-player bridge is given (built only when the shell says intents: true)'],
  ],
};

function scan(name, text) {
  const out = [];
  const lines = String(text).split(/\r?\n/);
  const allow = ALLOW[name] || [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(\/\/|\*)/.test(line)) continue;                       // a comment line
    const code = line.replace(/(^|[^:'"`\\])\/\/.*$/, '$1');        // a trailing comment
    const kinds = HITS.filter((h) => h[1].test(code)).map((h) => h[0]);
    if (!kinds.length) continue;
    const around = lines.slice(Math.max(0, i - 2), i + 1).join('\n');
    const why = allow.find((a) => a[0] === '*' || a[0].test(around));
    out.push({file: name, line: i + 1, kinds, ok: !!why, why: why ? why[1] : '', text: line.trim().slice(0, 160)});
  }
  return out;
}

// ---- the scanner itself
let n = 0;
const ok = (c, m) => { if (!c) { console.log('FAIL t_noexternal (self-test): ' + m); process.exit(1); } n++; };
const one = (src, file) => scan(file || 'x.js', src);
ok(one("window.open(u, '_blank', 'noopener');").length === 1 && !one("window.open(u, '_blank', 'noopener');")[0].ok, 'window.open is a hit');
ok(one("a.target = '_blank';").length === 1 && one('<a target="_blank" href="x">').length === 1, 'target=_blank is a hit');
ok(one('location.href = u;').length === 1 && one('location = u;').length === 1 && one('location.assign(u)').length === 1 && one('window.location.replace(u)').length === 1, 'a location change is a hit');
ok(one('location.hash = h;').length === 0 && one('if (location.href === u) x();').length === 0 && one('location.reload();').length === 0 && one('const u = location.href;').length === 0, 'the hash, a comparison, a reload and a read are not');
ok(one("link('vlc://' + url)").length === 1 && one("return 'intent://' + m[2];").length === 1 && one('const u = `intent://${x}`;').length === 1, 'another player\'s scheme is a hit');
ok(one("// window.open(u, '_blank')").length === 0 && one("x(); // opens '_blank'").length === 0 && one(" * target=_blank").length === 0, 'comments are not read');
ok(one("const u = 'https://a.example/x'; open(u);").length === 0 && one('modal.open(x)').length === 0, 'an address in a string and other open() calls are not hits');
ok(one("const w = window.open(authUrl(cid), 'tn_gdrive');", 'gdrive.js')[0].ok && !one("window.open(f.webViewLink, '_blank');", 'gdrive.js')[0].ok, 'the allow list is per use, not per file');
ok(one("if (/^https:/.test(href)) { a.target = '_blank'; }", 'srcpages.js')[0].ok && !one("window.open(r.url, '_blank');", 'srcpages.js')[0].ok, 'srcpages: only the setup-link helper is allowed');
ok(one("const a = el('a', 'btn', t('tgm_open_tg'));\na.href = u; a.target = '_blank';", 'telegram.js')[0].ok, 'a reason may sit on the line above');
ok(one("location.replace('./#/gdrive');", 'gdrive_cb.js')[0].ok, 'a whole-file entry');

// ---- web/
const files = fs.readdirSync(WEB).filter((f) => f.endsWith('.js')).sort();
let hits = [];
for (const f of files) hits = hits.concat(scan(f, fs.readFileSync(path.join(WEB, f), 'utf8')));
const bad = hits.filter((h) => !h.ok);
if (process.argv.includes('--list')) for (const h of hits) console.log((h.ok ? 'allowed  ' : 'OFFENDER ') + h.file + ':' + h.line + ' [' + h.kinds.join(', ') + '] ' + (h.ok ? '(' + h.why + ') ' : '') + h.text);
// an allow entry nothing uses any more is removed, so the list stays honest
const stale = [];
for (const f of Object.keys(ALLOW)) for (const a of ALLOW[f]) if (!hits.some((h) => h.file === f && h.ok && h.why === a[1])) stale.push(f + ': ' + a[1]);
for (const h of bad) console.log('OUTSIDE THE APP ' + h.file + ':' + h.line + ' [' + h.kinds.join(', ') + '] ' + h.text);
for (const s of stale) console.log('STALE ALLOW ENTRY ' + s);
if (bad.length || stale.length) {
  console.log('t_noexternal: ' + bad.length + ' use(s) that leave the app' + (stale.length ? ', ' + stale.length + ' stale allow entr' + (stale.length > 1 ? 'ies' : 'y') : '') +
    ' (R3: everything plays inside the app; see ALLOW in this file)');
  process.exit(1);
}
console.log('t_noexternal: %d files, %d allowed non-playback uses, nothing plays outside the app (%d self-checks)', files.length, hits.length, n);
