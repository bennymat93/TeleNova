'use strict';
// node src/qa/web/t_regress118.js - 11.8.0 regression: every owner request of 11.6.0 is still wired after the audit
// rounds 5-8 (11.7.0). One block per request; the pure parts run, the rest is checked in the source (the deep tests of
// each request stay where they are: t_v10, t_shell, t_nav117, t_marks, t_link_subs116, t_heb_embedded, t_ai_countdown,
// t_subreuse, t_subsync, t_tmem, t_ha_design). No network, no browser. Ends with "t_regress118 OK".
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
const src = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m); n++; };
// the body of `function name(` up to the next line that closes a block at the given indent
const fnBody = (s, name, indent) => { const i = s.indexOf('function ' + name + '('); assert.ok(i > 0, name + ' exists'); return s.slice(i, s.indexOf('\n' + indent + '}\n', i)); };

const PL = src('player.js'), SJ = src('sources.js'), LL = src('linklist.js'), HUB = src('hub.js'), CSS = src('style.css');
const SE = src('subengine.js'), SUBS = src('subs.js'), SRT = src('srt.js'), AI = src('ai.js'), AC = src('aicache.js'), SW = src('sw.js');

// ---- 1. Favourites right under Series in the side menu (new shell) and beside it in the old one
{
  const V = require(path.join(WEB, 'v10.js'));
  const v10 = src('v10.js');
  const nav = /const NAV = (\[[^\n]*\]);/.exec(v10);
  ok(nav, 'v10.js NAV table');
  const keys = JSON.parse(nav[1].replace(/'/g, '"')).map((x) => x[0]);
  ok(keys.indexOf('favs') === keys.indexOf('tv') + 1, 'v10 side menu: Favourites right under Series');
  ok(typeof V === 'object' && V, 'v10.js loads in node');
  const SC = src('shell_core.js');
  const rail = /const RAIL = (\[[\s\S]*?\]);/.exec(SC)[1];
  ok(/\['favs', 'heart'\], \['continue', 'mine'\], \['history', 'history'\]/.test(rail), 'old shell rail: Favourites, Continue watching, History together');
}

// ---- 2. Continue watching right after Favourites, with its own History
{
  const v10 = src('v10.js');
  const keys = JSON.parse(/const NAV = (\[[^\n]*\]);/.exec(v10)[1].replace(/'/g, '"')).map((x) => x[0]);
  ok(keys.indexOf('continue') === keys.indexOf('favs') + 1, 'v10 side menu: Continue watching right after Favourites');
  ok(/mine: \[\['favs', 'heart'\], \['continue', 'mine'\], \['history', 'history'\]/.test(v10), 'More > Mine: Favourites, Continue watching, History');
  const M = require(path.join(WEB, 'marks.js'));
  ok(M && typeof M === 'object', 'marks.js loads');
  const MK = src('marks.js');
  ok(/continue\/history/.test(MK), 'marks.js: the History page of Continue watching (#/continue/history)');
  const SC = require(path.join(WEB, 'shell_core.js'));
  ok(typeof SC === 'object', 'shell_core.js loads');
  ok(/if \(key === 'continue'\) return !arg \? '' : \/\^history\\\/\.\/\.test\(String\(arg\)\) \? 'continue\/history' : 'continue';/.test(src('shell_core.js')), 'Back from the History leads to Continue watching');
  ok(/'marks\.js'/.test(/const MODULES = \[([\s\S]*?)\];/.exec(SW)[1]), 'sw.js precaches marks.js (opens offline)');
}

// ---- 3. the Mark button left of Links in the player (the bottom row is LTR)
{
  ok(/ze\.append\(markB, otherB, guideB, chansB, nextB, fullB\);/.test(PL), 'Mark is placed right before Links (otherB)');
  ok(/bottom\.dir = 'ltr';/.test(PL), 'the bottom bar is LTR, so "before" is "left of"');
  ok(/const otherB = btn\('pl-other', 'list', t\('pl_other'\)/.test(PL), 'otherB is the Links button');
  ok(/markB\.hidden = !s\.key \|\| s\.live;/.test(PL) && /TN\.load\('marks'\)\.then\(markShow/.test(PL), 'Mark shows for a video with a place once marks.js is there');
}

// ---- 4. the general search page: the open catalogue first, then the rows with Hebrew subtitles inside the file
{
  const S = require(path.join(WEB, 'sources.js'));
  const TN = {i18n: {add() {}}, addHistoryHandler() {}, registerProvider() {}, registerPage() {}, esc: (x) => x, t: (k) => k};
  const sb = {TN, self: null, document: {}, console, URLSearchParams, setTimeout, clearTimeout};
  sb.self = sb;
  vm.runInNewContext(HUB, sb, {filename: 'hub.js'});
  const H = sb.TNHub;
  eq(H.srcOrder(S, ['tmdb', 'tgsearch', 'metaindex']), ['metaindex', 'tgsearch', 'tmdb'], 'hub: the open catalogue\'s section first');
  const it = (title, raw) => ({title, raw});
  const groups = [{name: 'tgsearch', items: [it('Fauda', 'Fauda.S01E01.720p'), it('Fauda 2', 'Fauda.S01E02.HebSub')]}, {name: 'metaindex', items: [it('Fauda Catalogue')]}];
  eq(H.bestOf(groups, 'fauda', 12, S.heEmbedded).map((x) => x.title), ['Fauda Catalogue', 'Fauda 2', 'Fauda'], 'best matches: catalogue, then Hebrew subtitles inside, then the rest');
  // 24/12: no mixed "best matches" row any more; in the single-files group a file with Hebrew subtitles inside leads its title's files
  ok(/he: !!\(heSub && heSub\(it\)\)/.test(HUB) && /\(b\.he \? 1 : 0\) - \(a\.he \? 1 : 0\)/.test(HUB), 'single files: Hebrew subtitles inside first');
  eq(S.heFirst([{label: 'A.1080p'}, {label: 'B.HebSub'}]).map((r) => r.label), ['B.HebSub', 'A.1080p'], 'a title\'s link list: Hebrew subtitles inside first');
  ok(/d\[0\] = heFirst\(d\[0\]\);/.test(SJ), 'sources.js arrange uses heFirst');
}

// ---- 5. a link row: the mark of the file's subtitles, a separator, then the size
{
  const S = require(path.join(WEB, 'sources.js'));
  const row = '<span class="lk_z"><bdi dir="ltr">1.1 GB</bdi></span>';
  eq(S.putMark(row, '<M>'), '<span class="lk_z"><M><i class="lk_sep" aria-hidden="true"></i><bdi dir="ltr">1.1 GB</bdi></span>', 'mark + separator beside the size');
  ok(LL.indexOf('<span class="lk_z"><bdi dir="ltr">${esc(size(r.size) || r.dur || \'\')}</bdi></span>') > 0, 'linklist.js draws the size cell the mark goes into');
  ok(/if \(listUi\) return withSubs\(listUi\.html\(r\), r\);/.test(SJ), 'every row of the list gets the mark');
  ok(/\.lk_sep\{/.test(CSS) && /\.lk_sb\{/.test(CSS), 'style.css styles the separator and the mark');
}

// ---- 6. Hebrew subtitles inside the file keep the AI translation fully off
{
  ok(/if \(d === 'he' && \(m\.embeddedHe \|\| \(sn\.subs && sn\.he\)\)\) return true;/.test(PL), 'the row\'s promise / the link test say: a Hebrew track inside');
  ok(/wantSubHere\(\)\) return false;\s*if \(embNoAi\(\)\) \{ embWatch\(\); return false; \}/.test(PL), 'no pre-roll card / hold / engine over such a track');
  ok(/s\.aiAuto === s\.pickSeq && !s\.emb\.man && \(embNoAi\(\) \|\| biNow\(\) === 'wait'\)\) return false;/.test(fnBody(PL, 'engStart', '    ')), 'no engine start by itself (a link switch too)');   // 24/12: nor before the file's tracks were read
  ok(/wantSubHere\(\) \|\| embNoAi\(\)\) return;/.test(fnBody(PL, 'aiLate', '    ')), 'nor on the fly');
  ok(!/subImprove\(showingTrack\(\)\)/.test(PL), 'a track of the file is never "improved"');
  ok(/\(o\.meta \|\| \{\}\)\.embeddedHe\) return;/.test(PL), 'no free translator either');
}

// ---- 7. the AI countdown: continuous, says "seconds", the film starts when the whole video is translated
{
  ok(/s\.preCd = setInterval\(step, 1000\);/.test(PL), 'the countdown has its own 1 s clock');
  ok(/unit = t\(vw\.sec > 60 \? 'pl_ai_u_min' : 'pl_ai_u_sec'\)/.test(PL), 'the number carries its unit (seconds / minutes)');
  ['he', 'en', 'ru'].forEach((l) => ok(new RegExp(l + ': \\{pl_ai_u_sec: \'[^\']+\', pl_ai_u_min: \'[^\']+\'').test(PL), 'the unit texts in ' + l));
  ok(/hold: \{maxMs: PRE_MS, full: !!\(s\.preMain && s\.pre && s\.pre\.active\(\)\), fullMaxMs: FULL_MS\}/.test(PL), 'the first pre-roll asks the engine for the whole video');
  ok(/if \(s\.preFull && pg\.ready && x\.phase === 'error'\) pg\.ready = false;/.test(PL), 'a whole-video hold that fails never starts the film by itself');
  ok(/full/.test(SE) && /fullMaxMs/.test(SE), 'subengine.js knows the whole-video hold');
  ok(/s\.cleanup\.push\(\(\) => \{ clearInterval\(s\.preCd\); s\.preCd = 0; \}\)/.test(PL), 'the countdown timer goes with the session');
}

// ---- 8. partial translation reuse after a link switch; the automatic reset of a stuck run
{
  ok(/cache: \(\) => deps\.cache \|\| G\.TNAiCache \|\| null/.test(SE) && /C\.match\(/.test(SE), 'the engine checks cached lines of another link against this video (aicache match)');
  ok(/C\.match = function \(cached, heard, o\)/.test(AC) && /G\.TNAiCache = C;/.test(AC), 'aicache.js offers match() (another link\'s lines checked against this video)');
  ok(/const STALL_MS = 90000, AUTO_MAX = 2, AUTO_GAP = 30000;/.test(SE), 'a run with no finished unit for 90 s resets itself (twice at most)');
  ok(/log\(r, 'stall', 'reset', tx\('autoreset', \{n: auto\.n\}\)\);/.test(SE), 'the reset is logged');
}

// ---- 9. a downloaded subtitle: checked, improved, synced again after a seek
{
  ok(/\baudit, fixLocal\}/.test(SRT), 'srt.js exports audit / fixLocal');
  ok(/T\.audit\(parsed, \{lang, dur: opts\.dur\}\)/.test(SUBS), 'subs.js checks a downloaded subtitle in the viewer\'s language');
  ok(/function subImprove\(track\) \{\s*if \(!S \|\| typeof S\.improve !== 'function' \|\| s\.live\) return;/.test(PL), 'the player improves it (subs.js S.improve)');
  ok(/improve/.test(SUBS) && /const near = async \(pos\) => \{/.test(SUBS), 'subs.js: improve + autoSync.near');
  ok(/s\.autoSync\.near\(v\.currentTime\)/.test(PL), 'the player asks for a sync after a seek');
}

// ---- 10. the translation memory
{
  ok(/const tmem = \(o\) => \{ const T = G\.TNTMem;/.test(AI) && /await tmemLoad\(o\);/.test(AI), 'ai.js asks the translation memory first (loaded on the first translation)');
  ok(/'tmem\.js'/.test(/const MODULES = \[([\s\S]*?)\];/.exec(SW)[1]), 'sw.js precaches tmem.js');
  const TM = src('tmem.js');
  ok(/openDb\('tn_tmem', true\)/.test(TM) && /const MAX_E = opts\.maxEntries \|\| 50000, MAX_B = opts\.maxBytes \|\| 20e6;/.test(TM), 'tmem.js: its own store, with a size limit');
  ok(!/<script src="tmem\.js"/.test(src('index.html')), 'tmem.js is not a start-up script');
}

// ---- 11. the slim player bar on a TV (Android TV runs the web shell with data-shell="tv")
{
  const at = CSS.indexOf('/* 11.6.0: a compact player bar on a TV');
  ok(at > 0, 'style.css: the compact TV bar block');
  const blk = CSS.slice(at, at + 6000);
  ok(/html\[data-shell="tv"\] body \.pl-root \.pl-bottom,html\.tv body \.pl-root \.pl-bottom\{padding:2\.5rem 4vw/.test(blk), 'a short bottom panel (gradient, small padding)');
  ok(/\.pl-seek,html\.tv body \.pl-root \.pl-seek\{height:2\.5rem\}/.test(blk), 'one slim seek bar');
  const iStyle = src('index.html').indexOf('href="style.css"'), iPlayer = src('index.html').indexOf('href="player.css"');
  ok(iStyle > 0 && iPlayer > 0, 'style.css and player.css are both start-up styles (the higher specificity wins either way)');
}

// ---- 12. the smart home design
{
  const H = require(path.join(WEB, 'ha.js'));
  ['glyphOf', 'controls', 'ctlAction', 'stepBri', 'stepTemp', 'summary', 'sections'].forEach((k) => ok(typeof H[k] === 'function', 'ha.js design part ' + k));
  ok(/\['ha', 'smarthome'\]/.test(src('v10.js')) && /\['ha', 'smarthome'/.test(src('shell_core.js')), 'Smart home in both menus');
  ok(/'ha\.js'/.test(/const MODULES = \[([\s\S]*?)\];/.exec(SW)[1]), 'sw.js precaches ha.js');
}

// ---- 13. 11.8.0 fixes of this round that keep the above working offline / per profile
{
  const mods = /const MODULES = \[([\s\S]*?)\];/.exec(SW)[1];
  ['gdrive_cb.js', 'data/help/guide.json', 'data/help/trouble.json'].forEach((f) => ok(mods.includes("'" + f + "'") && fs.existsSync(path.join(WEB, f)), f + ' precached'));
  ok(/const cached = \(\) => caches\.open\(CACHE\)\.then/.test(SW), 'the offline fallback reads this version\'s cache only');
  ok(/async function syncNow\(\) \{\s*if \(!TN\.store\.current\(\)\) return \[0, 0\];/.test(src('gdrive.js')), 'Google Drive sync does nothing without an active profile');
  ok(/root\.addEventListener\('online', \(\) => \{ suspect = true; if \(state === 'on'\) round\('online'\);/.test(src('tg.js')), 'the account sync runs again as soon as the network is back');
}

console.log('t_regress118 OK (' + n + ' checks)');
