# -*- coding: utf-8 -*-
"""V10 P1: plugin.video.telescope/resources/lib/linkcore.py against the shared vectors
(src/qa/v10/linkcore/vectors/*.json) and the pinned full answers (golden.json, written by
`node src/qa/web/t_linkcore.js --write`). The JS twin is checked against the same golden file, so equal here = the
twins are equal. Also: the linkspec copies are current, and the add-on code keeps Python 3.8 grammar.
    python src/qa/t_linkcore.py
"""
import ast
import importlib.util
import io
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
LIB = os.path.join(ROOT, 'src', 'plugin.video.telescope', 'resources', 'lib')
DIR = os.path.join(HERE, 'v10', 'linkcore')
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

spec = importlib.util.spec_from_file_location('linkcore', os.path.join(LIB, 'linkcore.py'))
LC = importlib.util.module_from_spec(spec)
spec.loader.exec_module(LC)

FN = {'matchFile': LC.match_file, 'parseName': LC.parse_name, 'wantOf': LC.want_of, 'hintCheck': LC.hint_check,
      'sizeOk': LC.size_ok, 'flag': LC.flag, 'rdError': LC.rd_error, 'statusError': LC.status_error,
      'errInfo': LC.err_info, 'rank': LC.rank, 'isEpisode': LC.is_episode, 'rdRun': LC.rd_run, 'bucketRun': LC.bucket_run}
bad = [0]
n = [0]


def ok(c, m):
    n[0] += 1
    if not c:
        bad[0] += 1
        print('FAIL ' + m)


def canon(v):
    return json.dumps(v, sort_keys=True, ensure_ascii=False, separators=(',', ':'))


def subset(got, exp):
    if isinstance(exp, dict):
        return isinstance(got, dict) and all(canon(got.get(k)) == canon(v) for k, v in exp.items())
    return canon(got) == canon(exp)


def load(p):
    with io.open(p, encoding='utf-8') as f:
        return json.load(f)


src = load(os.path.join(ROOT, 'src', 'shared', 'linkspec.json'))
ok(LC.SPEC == src, 'the telescope linkspec.json is a current copy of src/shared/linkspec.json')
ok(subprocess.call([sys.executable, os.path.join(ROOT, 'src', 'tools', 'linkspec_build.py'), '--check'],
                   stdout=subprocess.DEVNULL) == 0, 'linkspec_build.py --check')
ok(sorted(LC.ERRORS) == sorted(src['errors'].keys()), 'ERRORS is the linkspec list')
for name in ('linkcore.py', 'realdebrid.py', 'torrent.py'):
    with io.open(os.path.join(LIB, name), encoding='utf-8') as f:
        try:
            ast.parse(f.read(), feature_version=(3, 8))
            fine = True
        except SyntaxError:
            fine = False
    ok(fine, name + ' is Python 3.8 grammar')

files = sorted(f for f in os.listdir(os.path.join(DIR, 'vectors')) if f.endswith('.json'))
ok(len(files) >= 3, 'vector files found')
gold = load(os.path.join(DIR, 'golden.json'))
ok(sorted(gold.keys()) == files, 'golden.json covers every vector file and nothing else')
for file in files:
    v = load(os.path.join(DIR, 'vectors', file))
    ok(len(gold.get(file) or []) == len(v['cases']), 'golden %s has one answer per case' % file)
    for i, c in enumerate(v['cases']):
        fn = c.get('fn') or v.get('fn')
        if fn == 'matchFile' and isinstance(c.get('files'), str):
            args = [(v.get('sets') or {}).get(c['files']) or [], c.get('want'), c.get('hint')]
        else:
            args = c['args']
        got = FN[fn](*json.loads(json.dumps(args)))
        tag = '%s #%d %s %s' % (file, i, fn, c.get('name') or json.dumps(c.get('args'), ensure_ascii=False))
        if 'expect' in c:
            if fn == 'rdRun':                       # V10 P3: action by action, each expect object = the fields that must be equal
                ok(len(got) == len(c['expect']) and all(subset(g, e) for g, e in zip(got, c['expect'])), tag + ': got ' + canon(got))
            else:
                ok(subset(got, c['expect']), tag + ': got ' + canon(got))
        if c.get('order') is not None:
            ok([r['key'] for r in got] == c['order'], tag + ': order %s' % [r['key'] for r in got])
        if c.get('top'):
            ok(subset(got[0], c['top']), tag + ': top ' + canon(got[0]))
        want = (gold.get(file) or [None] * (i + 1))[i] if i < len(gold.get(file) or []) else None
        ok(canon(got) == canon(want), tag + ': Python answers ' + canon(got) + ' / golden (JS) ' + canon(want))

print('T_LINKCORE PY FAILED (%d of %d)' % (bad[0], n[0]) if bad[0] else 'T_LINKCORE PY OK (%d checks, %d vector files)' % (n[0], len(files)))
sys.exit(1 if bad[0] else 0)
