# -*- coding: utf-8 -*-
"""Tests of the V10 check harness (src/qa/v10/check.py, shotcache.mjs, shotdiff.mjs). No browser, no network.

  python src/qa/t_check_v10.py
"""
from __future__ import print_function


import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
V10 = os.path.join(HERE, 'v10')
sys.path.insert(0, V10)
import check  # noqa: E402

bad = []
NODE = shutil.which('node')


def ok(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


# 1. selection: module -> tests (table + live scan), touched tests run themselves, tooling is not a module
sel = check.tests_for('src/plugin.video.nova/resources/lib/sleepkodi.py')
ok('t_sleepkodi' in sel, 'sleepkodi.py selects t_sleepkodi (%s)' % sorted(sel))
ok(check.tests_for('src/qa/t_users.py') == {'t_users'}, 'a touched unit test selects itself only')
ok('t_check_v10' in check.tests_for('src/qa/v10/check.py'), 'check.py selects t_check_v10')
ok(not check.scan_tests('src/qa/v10/check.py'), 'test tooling is not scanned as a module ("check" is everywhere)')
ok('web/t_sw' in check.tests_for('web/sw.js'), 'web/sw.js selects web/t_sw')
ok(check.tests_for('docs/v10/CHECKS.md') == set(), 'a document selects nothing')
ok(all(isinstance(v, list) for v in check.MAP.values()) and len(check.MAP) > 50, 'MAP table present (%d modules)' % len(check.MAP))

# 2. the fast-tier steps on a fake tree: ast 3.8 for add-on code, undef.py, node --check, JSON
tmp = tempfile.mkdtemp(prefix='t_check_v10_')
real_root = check.ROOT
try:
    check.ROOT = tmp
    addon = os.path.join(tmp, 'src', 'plugin.video.x')
    os.makedirs(addon)
    good, newer, undef = (os.path.join(addon, n) for n in ('good.py', 'newer.py', 'undef.py'))
    open(good, 'w').write('def f(a):\n    return a + 1\n')
    open(newer, 'w').write('def f(a):\n    match a:\n        case 1:\n            return 2\n')   # 3.10 syntax
    open(undef, 'w').write('def f(a):\n    return a + nowhere\n')
    rep = check.Report(os.path.join(tmp, 'out'))
    check.step_ast(rep, [good])
    check.step_ast(rep, [newer])
    check.ROOT = real_root
    check.step_undef_files(rep, [good])
    check.step_undef_files(rep, [undef])
    st = [r['status'] for r in rep.rows]
    ok(st == ['OK', 'FAIL', 'OK', 'FAIL'], 'ast 3.8 rejects match, undef.py catches a free name (%s)' % st)
    if NODE:
        js_ok, js_bad = os.path.join(tmp, 'a.js'), os.path.join(tmp, 'b.js')
        open(js_ok, 'w').write('var a = 1;\n')
        open(js_bad, 'w').write('var a = ;\n')
        rep2 = check.Report(os.path.join(tmp, 'out2'))
        check.step_node_check(rep2, [js_ok])
        check.step_node_check(rep2, [js_ok, js_bad])
        ok([r['status'] for r in rep2.rows] == ['OK', 'FAIL'], 'node --check: good passes, broken fails')
    jf = os.path.join(tmp, 'x.json')
    open(jf, 'w').write('{"a": 1,}')
    rep3 = check.Report(os.path.join(tmp, 'out3'))
    check.step_json(rep3, [jf])
    ok(rep3.rows[0]['status'] == 'FAIL', 'broken JSON fails')
    code = rep3.finish('test', __import__('time').time())
    ok(code == 1 and os.path.isfile(os.path.join(tmp, 'out3', 'summary.json')), 'a FAIL row gives exit code 1 + summary.json')
finally:
    check.ROOT = real_root

# 3. the whole fast tier through the command line, on a test that passes
p = subprocess.run([sys.executable, os.path.join(V10, 'check.py'), 'fast', 'src/qa/t_p256.py', '--out', os.path.join(tmp, 'cli')],
                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
out = p.stdout.decode('utf-8', 'replace')
ok(p.returncode == 0 and 'GREEN' in out, 'check.py fast src/qa/t_p256.py is green (exit %d)' % p.returncode)

if NODE:
    # 4. shotcache: keys follow the route's inputs (plan / adopt, no browser)
    web = os.path.join(tmp, 'web')
    os.makedirs(web)
    open(os.path.join(web, 'index.html'), 'w').write('<link rel="stylesheet" href="style.css"><script src="app.js"></script>')
    open(os.path.join(web, 'app.js'), 'w').write("const MODULES = {\n  catalog: {pages: ['movies', 'tv'], kinds: []},\n};\n")
    open(os.path.join(web, 'catalog.js'), 'w').write('// v1\n')
    open(os.path.join(web, 'style.css'), 'w').write('body{}\n')
    routes = os.path.join(tmp, 'routes.json')
    json.dump([{'name': 'home', 'hash': '#/'}, {'name': 'movies', 'hash': '#/movies'}], open(routes, 'w'))
    cache = os.path.join(tmp, 'cache')
    base = [NODE, os.path.join(V10, 'shotcache.mjs'), '--web', web, '--routes', routes, '--out', cache, '--viewports', '360x800',
            '--shots', os.path.join(tmp, 'fake_shots.mjs')]

    def plan():
        o = subprocess.run(base + ['--plan'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT).stdout.decode()
        return sorted(l.split()[1] for l in o.splitlines() if l.startswith('capture '))

    ok(plan() == ['360x800/home', '360x800/movies'], 'empty cache: every shot is captured')
    os.makedirs(os.path.join(cache, '360x800'))
    for n in ('home', 'movies'):
        open(os.path.join(cache, '360x800', n + '.png'), 'wb').write(b'png')
    subprocess.run(base + ['--adopt'], stdout=subprocess.PIPE)
    ok(plan() == [], 'after --adopt nothing is captured')
    open(os.path.join(web, 'catalog.js'), 'a').write('// v2\n')
    ok(plan() == ['360x800/movies'], 'a change in catalog.js recaptures only the route of its page')
    subprocess.run(base + ['--adopt'], stdout=subprocess.PIPE)
    open(os.path.join(web, 'style.css'), 'a').write('a{}\n')
    ok(plan() == ['360x800/home', '360x800/movies'], 'a change in web/*.css recaptures every route')
    subprocess.run(base + ['--adopt'], stdout=subprocess.PIPE)
    json.dump([{'name': 'home', 'hash': '#/', 'wait': 9}, {'name': 'movies', 'hash': '#/movies'}], open(routes, 'w'))
    ok(plan() == ['360x800/home'], 'a changed route entry recaptures only that route')
    css = os.path.join(web, 'style.css')
    lf = open(css, 'rb').read().replace(b'\r\n', b'\n')
    for eol in (lf, lf.replace(b'\n', b'\r\n')):
        open(css, 'wb').write(eol)
        ok(plan() == ['360x800/home'], 'line endings alone (CRLF / LF) change no key')
    os.remove(os.path.join(cache, '360x800', 'movies.png'))
    ok(plan() == ['360x800/home', '360x800/movies'], 'a missing PNG is captured again')

    # 5. shotdiff: PNG round trip, a 2x2 change on a 10x10 image = 4 %, identical pair = 0
    js = r"""
import {encodePng, decodePng} from %s;
import fs from 'node:fs'; import path from 'node:path';
const [A, B] = process.argv.slice(2);
const img = (mark) => { const b = Buffer.alloc(10 * 10 * 4, 200); if (mark) for (const [x, y] of [[1,1],[2,1],[1,2],[2,2]]) b.fill(0, (y*10+x)*4, (y*10+x)*4+3); return b; };
for (const [d, m] of [[A, false], [B, true]]) { fs.mkdirSync(path.join(d, 'v'), {recursive: true});
  fs.writeFileSync(path.join(d, 'v', 'x.png'), encodePng(10, 10, img(m))); fs.writeFileSync(path.join(d, 'v', 'same.png'), encodePng(10, 10, img(false))); }
const back = decodePng(fs.readFileSync(path.join(B, 'v', 'x.png')));
console.log(back.w === 10 && back.h === 10 && back.data.equals(img(true)) ? 'ROUNDTRIP OK' : 'ROUNDTRIP BAD');
""" % json.dumps('file:///' + os.path.join(V10, 'shotdiff.mjs').replace('\\', '/'))
    mk = os.path.join(tmp, 'mk.mjs')
    open(mk, 'w').write(js)
    da, db, dd = os.path.join(tmp, 'A'), os.path.join(tmp, 'B'), os.path.join(tmp, 'D')
    o = subprocess.run([NODE, mk, da, db], stdout=subprocess.PIPE, stderr=subprocess.STDOUT).stdout.decode()
    ok('ROUNDTRIP OK' in o, 'PNG encode / decode round trip (%s)' % o.strip()[:80])
    p = subprocess.run([NODE, os.path.join(V10, 'shotdiff.mjs'), '--a', da, '--b', db, '--out', dd, '--fail', '1'], stdout=subprocess.PIPE)
    d = json.load(open(os.path.join(dd, 'diff.json')))
    rows = {r['r']: r for r in d['rows']}
    ok(rows['v/x.png']['changed'] == 4 and rows['v/x.png']['pct'] == 4 and rows['v/same.png']['changed'] == 0,
       'shotdiff counts 4 changed px = 4 %%, identical = 0 (%s)' % rows)
    ok(p.returncode == 1 and os.path.isfile(os.path.join(dd, 'index.html')) and os.path.isfile(os.path.join(dd, 'diff', 'v', 'x.png')),
       'over --fail 1 %: exit 1, index.html + diff image written')
else:
    print('skip shotcache / shotdiff parts: node not installed')

shutil.rmtree(tmp, ignore_errors=True)
print('CHECK V10 TESTS OK' if not bad else 'CHECK V10 TESTS: %d problems' % len(bad))
sys.exit(1 if bad else 0)
