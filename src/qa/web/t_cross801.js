// node src/qa/web/t_cross801.js - 8.0.1 cross-impact: YouTube embed x AI subtitles (text path) x resume x skip intro
// x failover; themes x the new player CSS; Asian series rows x he/en/ru x sources; phone tab bar on short pages.
// Static checks over the shipped files (no browser). Ends with CROSS801 TESTS OK.
'use strict';
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8').replace(/\r/g, '');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const es2019 = (src) => !/\?\.[a-zA-Z_(\[]|\?\?/.test(src.replace(/'[^'\n]*'/g, "''").replace(/\/\/[^\n]*/g, ''));

const pl = rd('player.js'), se = rd('subengine.js'), css = rd('player.css'), cat = rd('catalog.js'), st = rd('style.css');

// ---- 1. YouTube embed x AI: the text path is wired, and an embed without text does not loop the guardian
ok(/textFallback:\s*aiTextCues/.test(pl), 'player: AI ctx passes textFallback (4ב5 text path)');
ok(/function vttCues\(/.test(pl) && /async function aiTextCues\(/.test(pl), 'player: vttCues + aiTextCues exist');
ok(/typeof tf !== 'function'/.test(se) && /r\.ctx\.textCues = prepCues\(cues\)/.test(se), 'subengine: textInstead uses ctx.textFallback');
ok(/code === 'embed' && !r\.ctx\.textFallback/.test(se), 'subengine: embed without text -> guardian stays off');
ok(es2019(pl) && es2019(se) && es2019(cat), 'ES2019: player / subengine / catalog');
// AI x resume x skip intro x failover: the AI pre-roll hold still yields to the player state
ok(/playing:\s*\(\)\s*=>/.test(pl) && /s\.pre && s\.pre\.active\(\)/.test(pl), 'AI hold respects the pre-roll (skip intro / resume)');
ok(/pl-aistat2/.test(pl), 'AI panel: status line still present (error shown once)');

// ---- 2. themes x new player CSS: the YouTube frame rules use no colour literals and keep LTR
const emb = (css.match(/[^}]*\.pl-embed[^{]*\{[^}]*\}/g) || []).join('\n');
ok(emb.length > 0, 'player.css: .pl-embed rules found');
ok(!/#[0-9a-fA-F]{3,8}\b|\brgba?\(\s*\d/.test(emb.replace(/var\([^)]*\)/g, '').replace(/background:#000/g, '')), 'player.css .pl-embed: no colour literals (themes)');
ok(/\.pl-embed\{[^}]*direction:ltr/.test(css), 'YouTube frame: direction ltr against the RTL strip');
ok(!/\.pl-embed iframe\{[^}]*transform/.test(css), 'YouTube frame: no translate on the iframe (inline top/left 0 would shift it off-box)');
ok(/\.pl-embed>\*,\.pl-embed iframe\{position:absolute;top:0;left:0;width:100%;height:100%/.test(css), 'YouTube frame: fills the box');
// 8.0.1 audit: the AI text path skips the AI's own track and target-language tracks; the red box takes a newer reason
ok(/tr\.__tnAi \|\| tr === v\.__tnAiTrack/.test(pl), 'aiTextCues: skips the AI track');
ok(/toLowerCase\(\)\.slice\(0, 2\) === dst\)\) continue/.test(pl), 'aiTextCues: skips tracks in the target language');
ok(/querySelector\('\.pl-aierr-t'\)[\s\S]{0,200}bt\.textContent = String\(eErr\.text\)/.test(pl), 'AI panel: red box updated with the newer reason');
ok(/@media[^{]*600px/.test(css), 'phone AI sheet: under-600px rules present');

// ---- 3. Asian series rows x he/en/ru x sources (same tv discover flow -> title page -> all sources)
for (const k of ['cat_ko', 'cat_cn', 'cat_jp', 'cat_anime']) {
  const n = (cat.match(new RegExp('\\b' + k + ':', 'g')) || []).length;
  ok(n >= 3, k + ': named in he/en/ru (' + n + ')');
}
ok(/\['cat_ko',[^\]]*with_origin_country: 'KR'/.test(cat), 'Korean row: by origin country KR');
ok(/\['cat_cn',[^\]]*with_origin_country: 'CN'/.test(cat) && /\['cat_jp',[^\]]*with_origin_country: 'JP'/.test(cat), 'Chinese + Japanese rows');
ok(/\['cat_anime',[^\]]*with_genres: '16'/.test(cat), 'Anime row: JP + animation genre');
ok(/\} else \{\s*r\.push\(\['cat_il_series'[\s\S]{0,1500}cat_anime/.test(cat), 'Asian rows sit in the tv list (title page -> seasons -> sources)');

// ---- 4. phone tab bar on short pages
ok(/html\[data-shell="phone"\] \.tabs\{[^}]*position:fixed[^}]*bottom:0/.test(st), 'tab bar fixed to the bottom');
ok(/padding-bottom:var\(--safe-b\)/.test(st), 'tab bar keeps the safe-area inset');
ok(/html\{[^}]*min-height:100dvh/.test(st), 'html fills the dynamic viewport (no gap under the bar)');
ok(/\.tabs\{[^}]*translateZ\(0\)/.test(st), 'tab bar on its own layer (iOS short-page jump)');
ok(/apple-mobile-web-app-status-bar-style" content="black"/.test(rd('index.html')) || /apple-mobile-web-app-status-bar-style/.test(rd('index.html')), 'status-bar meta present');

// ---- 5. iOS Safari / WKWebView: every full-height vh rule has a dvh partner for the same selector (100vh runs under the toolbar)
for (const f of ['style.css', 'player.css', 'v10.css']) {
  const css = rd(f).replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{}]+)\{([^{}]*\b(?:100|[89]0)vh[^{}]*)\}/g;
  for (let m; (m = re.exec(css));) {
    if (/min-height:100vh/.test(m[2]) && /dvh/.test(m[2])) continue;
    if (/data-shell="tv"/.test(m[1])) continue;   // a TV has no browser toolbar
    const sel = m[1].trim(), esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    ok(/dvh/.test(m[2]) || new RegExp(esc + '\\{[^}]*dvh').test(css), f + ': ' + sel.slice(-60) + ' has a dvh partner');
  }
}

console.log(fails ? 't_cross801: ' + fails + ' FAILED' : 'CROSS801 TESTS OK');
process.exit(fails ? 1 : 0);
