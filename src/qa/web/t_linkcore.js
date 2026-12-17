'use strict';
// V10 P1: web/linkcore.js against the shared vectors (src/qa/v10/linkcore/vectors/*.json) and the pinned full answers
// (src/qa/v10/linkcore/golden.json). src/qa/t_linkcore.py runs the Python twin on the same files: both must equal
// the golden file, so the twins are equal to each other.
//   node src/qa/web/t_linkcore.js            check
//   node src/qa/web/t_linkcore.js --write    write golden.json from the JS answers (then run the Python test)
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..', '..');
const WEB = path.join(ROOT, 'web');
const DIR = path.join(ROOT, 'src', 'qa', 'v10', 'linkcore');
const LC = require(path.join(WEB, 'linkcore.js'));
let bad = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL ' + m); } };
const canon = (v) => (Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v === undefined ? null : v));
const subset = (got, exp) => (exp && typeof exp === 'object' && !Array.isArray(exp) ? !!got && Object.keys(exp).every((k) => canon(got[k]) === canon(exp[k])) : canon(got) === canon(exp));

// ---- the data file: the copies are current, the regexes stay in the common subset of JS and Python
const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'shared', 'linkspec.json'), 'utf8'));
ok(canon(require(path.join(WEB, 'linkspec.js'))) === canon(spec), 'web/linkspec.js is a current copy of src/shared/linkspec.json');
ok(canon(JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'plugin.video.telescope', 'resources', 'lib', 'linkspec.json'), 'utf8'))) === canon(spec), 'the telescope linkspec.json is a current copy');
Object.keys(spec.rx).forEach((k) => {
  const s = spec.rx[k];
  // 11.6.0: \uXXXX (4 hex digits) is shared (Python re since 3.3): the Hebrew / Russian forms are written with it
  ok(!/\(\?<|\(\?P|\(\?[a-zA-Z]+[):]|\\[pPkKAZzGhHRXUxN]|\\u(?![0-9a-fA-F]{4})|\[\[:|[*+?}]\+|\(\?>|\\[1-9]/.test(s), 'rx.' + k + ' uses only syntax JS and Python share');
  ok(!/[^\x00-\x7f]/.test(s), 'rx.' + k + ' is ASCII');
  // 11.6.0: Python (re.I | re.A) ignores case only for ASCII letters: a Russian letter must stand in a class with its other case
  const cyr = (x) => { const c = parseInt(x, 16); return c >= 0x410 && c <= 0x44f; };
  const pair = (x) => { const c = parseInt(x, 16); return (c < 0x430 ? c + 0x20 : c - 0x20).toString(16).padStart(4, '0'); };
  const classes = s.match(/\[(?:\\.|[^\]\\])*\]/g) || [];
  const outside = s.replace(/\[(?:\\.|[^\]\\])*\]/g, '');
  const lone = (outside.match(/\\u([0-9a-fA-F]{4})/g) || []).map((x) => x.slice(2)).filter(cyr);
  const unpaired = classes.some((c) => { const L = (c.replace(/\\u[0-9a-fA-F]{4}-\\u[0-9a-fA-F]{4}/g, '').match(/\\u([0-9a-fA-F]{4})/g) || []).map((x) => x.slice(2).toLowerCase());
    return L.some((x) => cyr(x) && L.indexOf(pair(x)) < 0); });
  ok(!lone.length && !unpaired, 'rx.' + k + ': every Russian letter is a class of both cases');
  let fine = true; try { new RegExp(s, 'i'); } catch (e) { fine = false; }
  ok(fine, 'rx.' + k + ' compiles');
});
const src = fs.readFileSync(path.join(WEB, 'linkcore.js'), 'utf8');
ok(!/\?\.|\?\?|\.matchAll\(|\.flatMap\(|\.at\(|\(\?<[=!]/.test(src), 'linkcore.js keeps the engine floor (no ?. ?? matchAll flatMap at lookbehind)');
ok(!/[^.\w](\d{2,})\b(?![^\n]*\/\/)/.test(src.replace(/^\s*\/\/.*$/gm, '').replace(/parseInt\(v, 10\)|\* 8 \* 100|\* 100\b|>= 2160|= 2160|\{2,\}/g, '')), 'linkcore.js holds no numbers of its own');
ok(canon(LC.ERRORS.slice().sort()) === canon(Object.keys(spec.errors).sort()), 'ERRORS is the linkspec list');
ok(['rd_notcached', 'rd_dead', 'rd_removed', 'rd_rate', 'rd_auth', 'rd_account', 'pack_no_match', 'file_mismatch', 'placeholder', 'http_404', 'http_expired', 'slow_first_byte',
  'p2p_no_peers', 'p2p_no_metadata', 'p2p_gate', 'engine_missing', 'tg_flood', 'timeout', 'aborted'].every((c) => spec.errors[c]), 'the error list of the plan (phase2/22 4.2) is complete');

// ---- the vectors
const files = fs.readdirSync(path.join(DIR, 'vectors')).filter((f) => /\.json$/.test(f)).sort();
ok(files.length >= 3, 'vector files found');
const out = {};
files.forEach((file) => {
  const v = JSON.parse(fs.readFileSync(path.join(DIR, 'vectors', file), 'utf8'));
  out[file] = v.cases.map((c, i) => {
    const fn = c.fn || v.fn;
    const args = fn === 'matchFile' && typeof c.files === 'string' ? [(v.sets || {})[c.files] || [], c.want, c.hint] : c.args;
    const got = LC[fn].apply(null, JSON.parse(JSON.stringify(args)));
    const tag = file + ' #' + i + ' ' + fn + ' ' + (c.name || JSON.stringify(c.args));
    // V10 P3: a run of the RD machine is checked action by action (each expect object = the fields that must be equal)
    if ('expect' in c) ok(fn === 'rdRun' ? got.length === c.expect.length && c.expect.every((e, k) => subset(got[k], e)) : subset(got, c.expect), tag + ': got ' + canon(got));
    if (c.order) ok(canon(got.map((r) => r.key)) === canon(c.order), tag + ': order ' + canon(got.map((r) => r.key)));
    if (c.top) ok(subset(got[0], c.top), tag + ': top ' + canon(got[0]));
    return got === undefined ? null : got;
  });
});
const GOLD = path.join(DIR, 'golden.json');
if (process.argv.includes('--write')) {
  fs.writeFileSync(GOLD, '{\n' + files.map((f) => JSON.stringify(f) + ': [\n' + out[f].map((x) => '  ' + canon(x)).join(',\n') + '\n]').join(',\n') + '\n}\n');
  console.log('wrote golden.json');
}
const gold = fs.existsSync(GOLD) ? JSON.parse(fs.readFileSync(GOLD, 'utf8')) : {};
ok(canon(Object.keys(gold).sort()) === canon(files), 'golden.json covers every vector file and nothing else');
files.forEach((f) => (out[f] || []).forEach((x, i) => ok(gold[f] && canon(gold[f][i]) === canon(x), 'golden ' + f + ' #' + i + ': JS answers ' + canon(x))));
files.forEach((f) => ok(gold[f] && gold[f].length === out[f].length, 'golden ' + f + ' has one answer per case'));

// ---- never the largest file for an episode request (property over the vector sets)
const sets = JSON.parse(fs.readFileSync(path.join(DIR, 'vectors', 'match.json'), 'utf8')).sets;
Object.keys(sets).forEach((name) => {
  for (let s = 1; s <= 3; s++) for (let e = 1; e <= 12; e++) {
    const m = LC.matchFile(sets[name], {season: s, episode: e}, null);
    if (m.error) continue;
    const P = LC.parseName(m.name);
    const named = (P.eps.indexOf(e) >= 0 && (P.s === s || P.s == null)) || (P.abs === e && (P.dirS == null ? s === 1 : P.dirS === s));
    ok(named || m.why === 'single', 'set ' + name + ' S' + s + 'E' + e + ': the chosen file names the episode (' + m.name + ', ' + m.why + ')');
  }
});

// ---- the browser shape: linkspec.js then linkcore.js as plain scripts -> self.TNLink
const box = {}; box.self = box; box.globalThis = box;
vm.createContext(box);
['linkspec.js', 'linkcore.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(WEB, f), 'utf8'), box, {filename: f}));
ok(box.TNLink && box.TNLinkSpec && box.TNLink.matchFile(sets.pack, {season: 1, episode: 3}).fileId === 3, 'as page scripts: self.TNLink works');
const lone = {}; lone.self = lone; vm.createContext(lone);
vm.runInContext(fs.readFileSync(path.join(WEB, 'linkcore.js'), 'utf8'), lone, {filename: 'linkcore.js'});
ok(!lone.TNLink, 'without linkspec.js the core stays out (the callers keep the old pickers)');

console.log(bad ? 'T_LINKCORE FAILED (' + bad + ' of ' + n + ')' : 'T_LINKCORE OK (' + n + ' checks, ' + files.length + ' vector files)');
process.exit(bad ? 1 : 0);
