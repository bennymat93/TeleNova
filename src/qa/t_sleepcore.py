# -*- coding: utf-8 -*-
"""V9.0 (4יד): the Kodi twin resources/lib/sleepcore.py replays the SAME vectors as web/sleepcore.js
(src/qa/web/sleep/traces/*.json): every trace to identical events, every unit vector to the identical output.
Ends with SLEEPCORE PY OK."""
import importlib, io, json, os, sys
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.nova'))
S = importlib.import_module('resources.lib.sleepcore')
DIR = os.path.join(HERE, 'web', 'sleep', 'traces')
bad = []


def ok(c, m):
    print(('ok   ' if c else 'FAIL ') + m)
    if not c:
        bad.append(m)


def same(a, b):
    """JSON equality (ints and floats compare by value, like JS numbers)"""
    if isinstance(a, bool) or isinstance(b, bool):
        return a is b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b
    if isinstance(a, dict) and isinstance(b, dict):
        return set(a) == set(b) and all(same(a[k], b[k]) for k in a)
    if isinstance(a, (list, tuple)) and isinstance(b, (list, tuple)):
        return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b))
    return a == b


def norm(x):
    """what JSON.stringify keeps: dict keys with value None stay (null) - same in both; tuples -> lists"""
    return json.loads(json.dumps(x))


files = sorted(f for f in os.listdir(DIR) if f.endswith('.json') and f != 'unit_vectors.json')
ok(len(files) >= 12, 'trace files present (%d)' % len(files))
for f in files:
    with open(os.path.join(DIR, f), encoding='utf-8') as fh:
        tr = json.load(fh)
    r = S.replay(tr)
    ev = norm(r['events'])
    if not same(ev, tr['events']):
        for i, (a, b) in enumerate(zip(ev, tr['events'])):
            if not same(a, b):
                print('  first difference at event %d: py %s js %s' % (i, json.dumps(a)[:160], json.dumps(b)[:160]))
                break
        else:
            print('  event count py %d js %d' % (len(ev), len(tr['events'])))
    ok(same(ev, tr['events']), f + ': events identical to the JS vector')
    ok((r['detected'] is not None) == tr['expect']['detect'], f + ': detect=%s' % tr['expect']['detect'])
    ok((r['acted'] is not None) == tr['expect']['act'], f + ': act=%s' % tr['expect']['act'])

with open(os.path.join(DIR, 'unit_vectors.json'), encoding='utf-8') as fh:
    U = json.load(fh)['unit']
FN = {'parse2A37': S.parse2A37, 'calibrate': S.calibrate, 'validateCalibration': S.validateCalibration,
      'thresholds': S.thresholds, 'cleanRR': S.cleanRR, 'rmssd': S.rmssd, 'inHours': S.inHours, 'night': S.night,
      'posAt': S.posAt, 'resume': S.resume, 'learn': S.learn, 'buildRow': S.buildRow, 'accuracy': S.accuracy}
ubad = 0
for c in U:
    out = norm(FN[c['fn']](*json.loads(json.dumps(c['args']))))
    if not same(out, c['out']):
        ubad += 1
        print('  differs: %s -> py %s js %s' % (c['fn'], json.dumps(out)[:200], json.dumps(c['out'])[:200]))
ok(ubad == 0, 'unit vectors (%d) identical to JS' % len(U))

# Kodi-side checks of the never-trigger gates on the same baseline
with open(os.path.join(DIR, 'falling_asleep.json'), encoding='utf-8') as fh:
    base = json.load(fh)


def variant(fn):
    t = json.loads(json.dumps(base))
    fn(t)
    return S.replay(t)


ok(S.replay(base)['acted'] is not None, 'baseline: asleep + unanswered prompt -> pause')
ok(variant(lambda t: t['meta']['cfg'].update(learning=True))['acted'] is None, 'learning mode never pauses')
ok(variant(lambda t: t['meta'].update(viewer='awake'))['acted'] is None, 'answered prompt never pauses')
ok(variant(lambda t: t['meta']['ctx'][0][1].update(live=True))['detected'] is None, 'live content never detects')
ok(variant(lambda t: t['meta'].update(promptVisible=False))['acted'] is None, 'prompt not shown never pauses')

print('SLEEPCORE PY OK' if not bad else 'SLEEPCORE PY: %d failed' % len(bad))
sys.exit(1 if bad else 0)
