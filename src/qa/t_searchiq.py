# -*- coding: utf-8 -*-
"""11.2: resources/lib/searchiq.py (Kodi twin of web/searchiq.js) on the shared fixtures/searchiq_rows.json."""
import io, json, os, sys
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib'))
import searchiq as S  # noqa: E402

fails = [0]
n = [0]


def ok(c, m):
    n[0] += 1
    if not c:
        fails[0] += 1
        print('FAIL', m)


qi = S.understand('Breaking Bad S02E03')
ok(qi['show'] == 'Breaking Bad' and qi['season'] == 2 and qi['episode'] == 3, 'SxxEyy')
qi = S.understand(u'Брат 1997')
ok(qi['show'] == u'Брат' and qi['year'] == 1997, 'year')
ok(S.understand('2012')['year'] is None, 'year-only title')
ok(S.secs_of({'plot': u'Chan · 1:02:03'}) == 3723, 'secs')
fx = json.load(io.open(os.path.join(HERE, 'fixtures', 'searchiq_rows.json'), encoding='utf-8'))
for c in fx['cases']:
    q = S.understand(c['q'])
    rows = [{'label': r['title'], 'plot': r['sub'], 'x': r['x']} for r in c['rows']]
    for r in rows:
        j, _ = S.classify(r, q, True)
        ok((j or 'keep') == r['x'] or (r['x'] != 'keep' and j), '%s / %s -> %s' % (c['q'], r['label'], j or 'keep'))
    out, hid = S.refine(rows, q, True)
    if c.get('first'):
        ok(out and out[0]['label'] == c['first'], c['q'] + ' first ' + (out[0]['label'] if out else ''))
    if c.get('keepSome'):
        ok(out and all(r['x'] == 'clip' for r in out), c['q'] + ' keep some')
    else:
        ok(all(r['x'] == 'keep' for r in out), c['q'] + ' only full: ' + ' | '.join(r['label'] for r in out))
ok(len(S.refine([{'label': 'Trailer Park Boys'}], S.understand('x'), False)[0]) == 1, 'non-video untouched')
print('%d of %d FAILED' % (fails[0], n[0]) if fails[0] else 'searchiq.py: all %d passed' % n[0])
sys.exit(1 if fails[0] else 0)
