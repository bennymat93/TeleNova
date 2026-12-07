# -*- coding: utf-8 -*-
"""python src/qa/t_mysrc_registry.py - 9.4.8: My sources join Kodi like built-in sources. The registry (SURFACES, a
future type gets search + links), index search rows of every 'self' form, Jellyfin rows with the key in the Kodi
header part only, the sync reconcile plan (added / switched / deleted elsewhere), own radio in the hub radio group
and the providers.py wiring. Mocks only, no Kodi, no network. Python 3.8."""
import io
import os
import re
import sys

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
LIB = os.path.join(ROOT, 'src', 'plugin.video.nova', 'resources', 'lib')
sys.path.insert(0, LIB)
import mysources as M  # noqa: E402

n = [0]


def ok(name):
    n[0] += 1
    print('ok', n[0], name)


# 1. registry
assert M.surfaces_of('dir') == M.SELF_SURFACES and M.surfaces_of('webdav_future') == M.SELF_SURFACES
assert 'live' in M.surfaces_of('m3u') and 'radio' in M.surfaces_of('radio') and 'tg' in M.surfaces_of('tg')
assert all(M.surfaces_of(t) for t in M.TYPES)
web = io.open(os.path.join(ROOT, 'web', 'mysources.js'), encoding='utf-8').read()
js = re.search(r'const SURFACES = (\{[^;]+\});', web).group(1)
for t in M.TYPES:
    m = re.search(r"\b%s: \[([^\]]*)\]" % t, js)
    want = tuple(re.findall(r"'(\w+)'", m.group(1))) if m else M.SELF_SURFACES
    assert want == M.surfaces_of(t), (t, want, M.surfaces_of(t))
ok('one registry, same table as web; a future type gets search + links')

# 2. every 'self' form -> rows; off sources, broken links and non-http links left out
lst = [{'id': 'd1', 'type': 'direct', 'name': 'Direct', 'url': 'https://f.test/dune.mkv', 'on': True, 'content': 'movie'},
       {'id': 'r1', 'type': 'rss', 'name': 'Pod', 'url': 'https://p.test/f', 'on': True, 'content': 'mixed'},
       {'id': 'f1', 'type': 'dir', 'name': 'Folder', 'url': 'https://dir.test/', 'on': True, 'content': 'mixed'},
       {'id': 'l1', 'type': 'json_list', 'name': 'Json', 'url': 'https://j.test/', 'on': True, 'content': 'series'},
       {'id': 'x1', 'type': 'list', 'name': 'Off', 'url': 'https://o.test/', 'on': False, 'content': 'mixed'},
       {'id': 'm1', 'type': 'm3u', 'name': 'TV', 'url': 'https://tv.test/l.m3u', 'on': True, 'content': 'live'}]
idx = {'d1': [{'n': 'Dune 2021 1080p', 'u': 'https://f.test/dune.mkv', 'k': 'movie'}],
       'r1': [{'n': 'Dune talk', 'u': 'https://p.test/dune.mp3', 'k': 'radio'}, {'n': 'Dune broken', 'u': 'https://p.test/b.mp3', 'k': 'radio', 'b': 1}],
       'f1': M.index_of([{'name': 'Dune.Part.Two.2024.mkv', 'url': 'https://dir.test/Dune.Part.Two.2024.mkv', 'kind': 'movie'},
                         {'name': 'Dune magnet', 'url': 'magnet:?xt=urn:btih:abc', 'kind': 'movie'}]),
       'l1': [{'n': 'Dune Prophecy S01E01', 'u': 'https://j.test/dp101.mkv', 'k': 'series'}],
       'x1': [{'n': 'Dune off', 'u': 'https://o.test/d.mp4', 'k': 'movie'}],
       'm1': [{'n': 'Dune TV', 'u': 'https://tv.test/1.m3u8', 'k': 'live'}]}
rows = M.search_rows(lst, 'dune', idx)
by = {}
for r in rows:
    by[r['mysrc']] = by.get(r['mysrc'], 0) + 1
assert by == {'d1': 1, 'r1': 1, 'f1': 1, 'l1': 1}, by
assert all(r['source'] and r['file'].startswith('https://') and r['filetype'] == 'file' for r in rows)
assert [r['mysrc'] for r in M.search_rows(lst, 'dune', idx, 'series')] == ['l1']
assert len(M.search_rows(lst, '', idx)) == 4           # browse ('' = the whole source)
ok('every self form gives rows with its own source; off / broken / non-http / live (PVR) are left out')

# 3. Jellyfin: the key rides in the Kodi header part, never elsewhere
jr = M.remote_rows({'id': 'jf', 'url': 'https://jf.test/', 'name': 'Home'}, [{'Name': 'Dune', 'Id': 'a', 'Type': 'Movie'},
                   {'Name': 'Pilot', 'Id': 'b', 'Type': 'Episode', 'SeriesName': 'Dune Prophecy', 'ParentIndexNumber': 1, 'IndexNumber': 1},
                   {'Name': 'Folder', 'Id': 'c', 'Type': 'Folder'}], {'token': 'K'})
assert [r['label'] for r in jr] == ['Dune', 'Dune Prophecy S01E01 Pilot']
assert all(r['file'].split('|')[1] == 'X-Emby-Token=K' and 'K' not in r['file'].split('|')[0] for r in jr)
ok('Jellyfin / Emby rows play with the key as a request header')

# 4. sync reconcile plan
a = [{'id': 'm', 'type': 'm3u', 'url': 'https://tv.test/l.m3u', 'on': True}, {'id': 'r', 'type': 'radio', 'url': 'https://r.test/s', 'on': False},
     {'id': 'f', 'type': 'dir', 'url': 'https://dir.test/', 'on': True}]
todo, applied = M.facade_plan(a, {})
assert [(s['id'], on) for s, on in todo] == [('m', True), ('r', False)] and set(applied) == {'m', 'r'}
assert M.facade_plan(a, applied)[0] == []                       # nothing changed -> nothing written
b = [dict(a[0], on=False)]
todo, applied2 = M.facade_plan(b, applied)
assert [(s['id'], on) for s, on in todo] == [('m', False)]      # switched off elsewhere; 'r' deleted (was off)
todo, _ = M.facade_plan([], {'m': ['m3u', 'https://tv.test/l.m3u', True]})
assert [(s['id'], s['type'], on) for s, on in todo] == [('m', 'm3u', False)]   # deleted elsewhere -> taken out here
todo, _ = M.facade_plan([dict(a[0], url='https://tv2.test/l.m3u')], {'m': ['m3u', 'https://tv.test/l.m3u', True]})
assert [(s['url'], on) for s, on in todo] == [('https://tv.test/l.m3u', False), ('https://tv2.test/l.m3u', True)]
iptv, radio, pins, st = M.facade_apply(a[0], True, {}, {}, [])
assert iptv['m3u'][0]['url'] == 'https://tv.test/l.m3u'
ok('rows added / switched / edited / deleted on another device reach this device\'s live TV / radio / Telegram stores')

# 5. providers.py wiring (source text: the module needs Kodi)
pv = io.open(os.path.join(LIB, 'providers.py'), encoding='utf-8').read()
assert "'internal:mysrc')," in pv and "results[p[0]] = mysources.search(q)" in pv and "'internal:mysrc') or installed" in pv
assert 'return own + ' in pv and "'mysrc'}" in pv
asy = io.open(os.path.join(LIB, 'autosync.py'), encoding='utf-8').read()
assert 'mysources.reconcile()' in asy
dp = io.open(os.path.join(ROOT, 'src', 'plugin.video.nova', 'default.py'), encoding='utf-8').read()
assert "'mysrc_open'" in dp
ok('Kodi: My sources is a search source (hub, title links, episodes), own radio in the radio group, sync reconcile')

import ast  # noqa: E402
for f in ('mysources.py', 'providers.py', 'autosync.py'):
    ast.parse(io.open(os.path.join(LIB, f), encoding='utf-8').read(), feature_version=(3, 8))
ok('py3.8 syntax')
print('MYSRC REGISTRY KODI OK (%d)' % n[0])
