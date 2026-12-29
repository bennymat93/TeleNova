'use strict';
// node t_oldengine.js - 11.7.0: the web app also runs in the iOS app (WKWebView, iOS 15.0 and up), the Mac app
// (macOS 12 - 13 WebKit) and old Android WebViews (Chrome 69 - 72, see web/polyfill.js). One pattern or call those
// engines do not know stops a whole file (a regex literal is a syntax error) or a whole flow, so web/*.js must not use:
//   - look-behind in a regex: Safari before 16.4 (matcher.js / epmatch.js had 33, the whole matcher was missing on
//     iOS 15 - 16.3); also in web/vendor bundles (KNOWN lists one that still has it, until it is rebuilt)
//   - the 'd' (Chrome 90) and 'v' (Safari 17) regex flags, match.indices
//   - Array/String .at(), Object.hasOwn, structuredClone, findLast, toSorted & co (Safari 15.4 / Chrome 92+),
//     Promise.any (Chrome 85), Promise.withResolvers, Object.groupBy, AbortSignal.any, Array.fromAsync, crypto.randomUUID
// String.replaceAll, String.matchAll, AbortSignal.timeout, Object.fromEntries, Promise.allSettled are allowed: polyfill.js
// supplies them (checked below).
const path = require('path'), fs = require('fs');
const WEB = path.join(__dirname, '..', '..', '..', 'web');
let n = 0, fails = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log('FAIL', m); } }
const LOOKBEHIND = /\(\?<[=!]/;
// a vendor bundle that still holds a look-behind: fixed only by a rebuild under a NEW file name (sw.js caches vendor/
// forever), so it is listed here; the test fails once it is gone, so the list cannot go stale
const KNOWN = {};   // 11.8.0: gramjs-2.26.21-c69-nlb2.min.js replaced the -c69 bundle (build_gramjs.py postprocess())
const files = fs.readdirSync(WEB).filter((f) => f.endsWith('.js')).sort();
ok(files.length > 50, 'web/*.js found (' + files.length + ')');
// 23/12: the phone remote page (web/remote, opened in the phone's own browser - an iPhone's Safari too), web/icons and
// the scripts the iOS / Mac apps inject at document start (before polyfill.js: none of its calls either) were not read
const BRIDGES = ['../ios-app/Resources/bridge.js', '../mac-app/Resources/bridge.js'];
for (const d of ['remote', 'icons']) files.push(...fs.readdirSync(path.join(WEB, d)).filter((f) => f.endsWith('.js')).map((f) => d + '/' + f));
files.push(...BRIDGES);
for (const b of BRIDGES) {
  const src = fs.readFileSync(path.join(WEB, b), 'utf8');
  const m = /\.replaceAll\(|\.matchAll\(|Object\.fromEntries|Promise\.allSettled|AbortSignal\.timeout/.exec(src);
  ok(!m, `web/${b}: ${m && m[0]} runs before polyfill.js (AbortSignal.timeout is Safari 16)`);
}
for (const f of files) {
  const src = fs.readFileSync(path.join(WEB, f), 'utf8');
  const lines = src.split('\n');
  lines.forEach((line, i) => { if (LOOKBEHIND.test(line)) ok(false, `web/${f}:${i + 1}: look-behind ${line.trim().slice(0, 100)}`); });
  // code only: whole-line comments and the end-of-line // comments that follow a ; { } or ) are left out
  const code = lines.map((l) => (/^\s*(\/\/|\/?\*)/.test(l) ? '' : l.replace(/([;{}),])\s+\/\/ .*$/, '$1'))).join('\n');
  const rules = [
    [/new RegExp\([^;\n]*,\s*['"`][a-z]*[dv][a-z]*['"`]\s*\)/, "the 'd' / 'v' regex flag"],
    [/\.indices\b|\.hasIndices\b/, 'match.indices'],
    [/\.at\(\s*-?\s*[\w.]*\s*\)/, '.at() (Safari 15.4)'],
    [/Object\.hasOwn\(/, 'Object.hasOwn (Safari 15.4)'],
    [/\bstructuredClone\(/, 'structuredClone (Safari 15.4)'],
    [/\.findLast(Index)?\(/, 'findLast (Safari 15.4)'],
    [/\.to(Sorted|Reversed|Spliced)\(/, 'toSorted & co (Safari 16)'],
    [/Promise\.(any|withResolvers)\b/, 'Promise.any / withResolvers'],
    [/\b(Object|Map)\.groupBy\(/, 'groupBy'],
    [/AbortSignal\.any\(/, 'AbortSignal.any'],
    [/Array\.fromAsync\(/, 'Array.fromAsync'],
    [/\.randomUUID\(/, 'crypto.randomUUID (Safari 15.4)'],
    // 22/12: syntax that stops the whole file on the old WebViews of TV boxes (Android 9 ships Chrome 66-69): a BigInt
    // literal (Chrome 67; syncdoc.js had 0n and every Android 9 box showed only the "browser too old" panel), optional
    // chaining / ?? (80), logical assignment (85)
    [/[^\w.$'"]\d+n\b/, 'a BigInt literal like 0n (Chrome 67)'],
    [/[\w)\]]\?\.[\w$[(]/, 'optional chaining ?. (Chrome 80)'],
    [/[\w)\]'"] *\?\? *[\w$('"[{!-]/, 'nullish ?? (Chrome 80)'],
    [/(\|\||&&|\?\?)=/, 'logical assignment ||= &&= ??= (Chrome 85)'],
  ];
  for (const [rx, what] of rules) {
    const m = rx.exec(code);
    ok(!m, `web/${f}: ${what}: ${m ? code.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, ' ') : ''}`);
  }
}
// vendor bundles: look-behind only (a bundle's own feature checks guard its newer calls)
const walk = (d) => fs.readdirSync(d, {withFileTypes: true}).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const p of walk(path.join(WEB, 'vendor')).filter((x) => /\.m?js$/.test(x))) {
  const name = path.basename(p), has = LOOKBEHIND.test(fs.readFileSync(p, 'utf8'));
  if (KNOWN[name]) ok(has, `web/vendor ${name} no longer has a look-behind: drop it from KNOWN`);
  else ok(!has, `web/vendor ${path.relative(WEB, p)}: look-behind`);
}
// 22/12: a selector list that mixes :focus-visible with other selectors: an engine without :focus-visible (Chrome < 86,
// the WebView of many TV boxes) drops the whole rule, so the other selectors lost their focus mark too
for (const f of fs.readdirSync(WEB).filter((x) => /\.(js|css)$/.test(x))) {
  const s = fs.readFileSync(path.join(WEB, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rx = /([^{}'"`]+)\{/g;
  let m;
  while ((m = rx.exec(s))) {
    const parts = m[1].split(','), fv = parts.filter((p) => p.includes(':focus-visible'));
    ok(!fv.length || fv.length === parts.length, `web/${f}:${s.slice(0, m.index).split('\n').length}: :focus-visible in a mixed list: ${m[1].trim().slice(0, 100)}`);
  }
}
// what the rules above allow because polyfill.js supplies it
{
  const pf = fs.readFileSync(path.join(WEB, 'polyfill.js'), 'utf8');
  for (const k of ["'matchAll'", "'replaceAll'", "'fromEntries'", 'Promise.allSettled', 'AbortSignal.timeout']) ok(pf.includes(k), 'polyfill.js supplies ' + k);
  const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  const first = /<script src="([^"]+)" defer>/.exec(html);
  ok(first && first[1] === 'polyfill.js', 'index.html: polyfill.js is the first deferred script');
}
console.log(fails ? `t_oldengine: ${fails} of ${n} FAILED` : `t_oldengine OK (${n} checks)`);
process.exit(fails ? 1 : 0);
