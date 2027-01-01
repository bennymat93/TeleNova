'use strict';
// node src/qa/web/t_suite_1113.js - 11.13.0 (QA round 19): the test suite itself.
//  1. every src/qa/web/t_*.js and src/qa/t_*.py is run by run_web_tests.py or .github/workflows/tests.yml, or is named
//     below with the reason it is not (a helper, a page loaded by a browser harness, a live test on the owner's Kodi /
//     devices / accounts). Before 11.13.0 forty tests existed that nothing ran; two of them failed on a clean checkout.
//  2. run_web_tests.run(): a test that printed a FAIL line but exited 0 is a failure, and a test that never ends is
//     stopped and counted as failed (it hung the whole run before).
//  3. src/qa/undef.py exits 1 when it finds an undefined name (it always exited 0: the CI step could not fail).
//  4. the Python tests that printed FAILED but exited 0 now exit 1 (t_ai_park942.py, t_profiles.py, t_config.py).
// No network. Ends with "t_suite_1113 OK (N checks)".
const fs = require('fs'), os = require('os'), path = require('path'), {spawnSync} = require('child_process');
const QA = path.join(__dirname, '..'), ROOT = path.join(QA, '..', '..');
const PY = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
let n = 0;
const bad = [];
const ok = (c, m) => { n++; if (!c) bad.push(m); };
const runner = fs.readFileSync(path.join(__dirname, 'run_web_tests.py'), 'utf8');
const ci = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'tests.yml'), 'utf8');
const named = (name) => [runner, ci].some((t) => new RegExp("'" + name + "'|\\b" + name + '\\.(js|py)\\b').test(t));

// ------------------------------------------------------------------ 1. nothing exists that nothing runs
const NOT_RUN_JS = {
  t_channel_1200: 'drives a real Chrome with hls.js: run by the browser job of tests.yml (every file that reads CHROME_BIN)',
  t_mixed_browser: 'the browser half of t_mixed.py, started by it',
  t_player_dom_page: 'loaded into Chrome by t_player_dom.js',
  t_sources_dom_page: 'page script of t_sources_dom.html (opened by hand in a browser)',
  t_viewfix_dom_page: 'page script of t_viewfix_dom.html (opened by hand in a browser)',
  t_preview_isolation: 'drives a real Chrome on fixed local ports (SKIPPED without one); run by hand',
};
const NOT_RUN_PY = {
  // live: a running Kodi, the owner's devices, accounts or the real network
  t_bots_kodi: 'live Kodi', t_bots_live: 'live Telegram', t_cloud_live: 'live account', t_export_live: 'live Kodi',
  t_find_live: 'live search', t_il_audit: 'the build installed on this PC', t_kb_live: 'live Kodi', t_live_keys: 'live Kodi',
  t_pair_live: 'live devices', t_pair_ui_diag: 'live Kodi', t_paste_kodi: 'live Kodi', t_rd_live: 'live Real-Debrid account',
  t_subs_kodi: 'live Kodi', t_sync_live: 'live account', t_tv_rounds: 'live TV channels', t_users_live: 'live Kodi',
  t_view_live: 'live Kodi', t_quiet_live: 'live Telegram (never run by agents)',
  // tools of the owner's PC
  t_servercrash: 'a script for the PC subtitle server on the owner\'s PC (fixed C:\\ path)',
  t_subs: 'a one-off script on the owner\'s scratch folder (fixed C:\\ paths)',
  t_clean_build: 'runs Clean-Build.ps1 in PowerShell (hangs on the owner\'s PC, see its header)',
  t_clip: 'writes the real Windows clipboard',
};
const OTHERS = /^$/;                // 11.14.0: every test is registered now (was /_1113$/ while round 19 ran)
for (const f of fs.readdirSync(__dirname).filter((x) => /^t_\w+\.js$/.test(x)).sort()) {
  const name = f.slice(0, -3);
  if (name === 't_suite_1113' || OTHERS.test(name)) continue;
  ok(named(name) || NOT_RUN_JS[name], 'src/qa/web/' + f + ' is run by run_web_tests.py (or listed in NOT_RUN_JS with a reason)');
}
for (const f of fs.readdirSync(QA).filter((x) => /^t_\w+\.py$/.test(x)).sort()) {
  const name = f.slice(0, -3);
  if (OTHERS.test(name)) continue;
  ok(named(name) || NOT_RUN_PY[name], 'src/qa/' + f + ' is run by run_web_tests.py / tests.yml (or listed in NOT_RUN_PY with a reason)');
}
for (const name of Object.keys(NOT_RUN_JS)) ok(fs.existsSync(path.join(__dirname, name + '.js')), 'NOT_RUN_JS names a file that exists: ' + name);
for (const name of Object.keys(NOT_RUN_PY)) ok(fs.existsSync(path.join(QA, name + '.py')), 'NOT_RUN_PY names a file that exists: ' + name);
// every test the runner names exists (a renamed test must not vanish from the run unseen)
for (const m of runner.matchAll(/'(t_\w+)'/g)) {
  ok(fs.existsSync(path.join(__dirname, m[1] + '.js')) || fs.existsSync(path.join(QA, m[1] + '.py')), 'run_web_tests.py names ' + m[1] + ', which exists');
}
ok(/\[ -f "qa\/\$t\.py" \] \|\| \{ failed\+=\("\$t"\)/.test(ci), 'tests.yml: a missing unit test fails the job (it was a warning)');   // 11.14.0: bash

// ------------------------------------------------------------------ 2. the runner's verdict
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tn_suite_'));
try {
  fs.writeFileSync(path.join(tmp, 'printfail.js'), "console.log('FAIL something'); console.log('x OK');");
  fs.writeFileSync(path.join(tmp, 'indented.js'), "console.log('  FAIL  a row of a checker under test'); console.log('x OK');");
  fs.writeFileSync(path.join(tmp, 'good.js'), "console.log('x OK');");
  fs.writeFileSync(path.join(tmp, 'hang.js'), 'setInterval(() => {}, 1000);');
  const probe = [
    'import importlib.util, json, subprocess, sys',
    "spec = importlib.util.spec_from_file_location('rwt', sys.argv[1]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
    'node, d = sys.argv[2], sys.argv[3]',
    "out = [m.run('a', [node, d + '/printfail.js'], quiet=True), m.run('b', [node, d + '/indented.js'], quiet=True), m.run('c', [node, d + '/good.js'], quiet=True)]",
    'real = subprocess.run',
    "def short(*a, **k):\n    k['timeout'] = 2\n    return real(*a, **k)",
    'm.subprocess.run = short',
    "out.append(m.run('d', [node, d + '/hang.js'], quiet=True))",
    "print('RESULT ' + json.dumps([out, m.bad]))",
  ].join('\n');
  fs.writeFileSync(path.join(tmp, 'probe.py'), probe);
  const r = spawnSync(PY, [path.join(tmp, 'probe.py'), path.join(__dirname, 'run_web_tests.py'), process.execPath, tmp], {encoding: 'utf8', timeout: 60000});
  const line = String(r.stdout || '').split('\n').find((l) => l.indexOf('RESULT ') === 0);
  const res = line ? JSON.parse(line.slice(7)) : null;
  ok(res && JSON.stringify(res[0]) === '[false,true,true,false]', 'run(): FAIL line with exit 0 fails, an indented FAIL row does not, a clean test passes, a hang fails ' + JSON.stringify(res || r.stderr));
  ok(res && JSON.stringify(res[1]) === '["a","d"]', 'run(): the failed ones are listed');

  // ------------------------------------------------------------------ 3. undef.py's exit code
  const tree = path.join(tmp, 'src'), qa = path.join(tree, 'qa'), addon = path.join(tree, 'plugin.x');
  fs.mkdirSync(qa, {recursive: true}); fs.mkdirSync(addon, {recursive: true});
  fs.writeFileSync(path.join(addon, 'a.py'), 'def f():\n    return 1\n');
  fs.writeFileSync(path.join(qa, 'b.py'), 'print(free_in_qa)\n');                    // qa/ is skipped on every system
  const u1 = spawnSync(PY, [path.join(QA, 'undef.py'), tree], {encoding: 'utf8'});
  ok(u1.status === 0 && /checked/.test(u1.stdout), 'undef.py: a clean tree exits 0 (qa/ skipped on Linux / macOS too) ' + u1.stdout.trim());
  fs.writeFileSync(path.join(addon, 'c.py'), 'def g():\n    return nowhere\n');
  const u2 = spawnSync(PY, [path.join(QA, 'undef.py'), tree], {encoding: 'utf8'});
  ok(u2.status === 1 && /nowhere/.test(u2.stdout), 'undef.py: an undefined name exits 1 ' + u2.stdout.trim());
} finally {
  fs.rmSync(tmp, {recursive: true, force: true});
}

// ------------------------------------------------------------------ 4. the Python tests that hid their failures
const src = (f) => fs.readFileSync(path.join(QA, f), 'utf8');
ok(/sys\.exit\(1 if bad else 0\)/.test(src('t_ai_park942.py')), 't_ai_park942.py exits 1 on a failed check');
ok(/sys\.exit\(1 if bad else 0\)/.test(src('t_profiles.py')), 't_profiles.py exits 1 on a failed case');
ok(!/print\('FAIL/.test(src('t_config.py')), 't_config.py: a file that should be refused stops the test (no print-only FAIL)');
ok(!/C:\\My Projects/.test(src('t_config.py') + src('t_clip.py')), 't_config.py / t_clip.py find the add-on next to them (no owner path)');
ok(!/os\.environ\['APPDATA'\]/.test(src('t_skinxml.py')), 't_skinxml.py runs without APPDATA (Linux, macOS, a PC without Kodi)');
ok(!/ok\(\/\\r\\n\/\.test\(src\)/.test(fs.readFileSync(path.join(__dirname, 't_ytstream.js'), 'utf8')), 't_ytstream.js does not test how git checked the file out (CRLF)');
const rj = fs.readFileSync(path.join(__dirname, 't_rd_journal.js'), 'utf8');
ok(!/tries: 1\}\)\)\.catch\(\(e\) => eq\(/.test(rj), 't_rd_journal.js: the tries 1 check also fails when patient() resolves');

for (const b of bad) console.log('FAIL ' + b);
console.log(bad.length ? 't_suite_1113: ' + bad.length + ' of ' + n + ' failed' : 't_suite_1113 OK (' + n + ' checks)');
process.exit(bad.length ? 1 : 0);
