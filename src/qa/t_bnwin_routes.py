# -*- coding: utf-8 -*-
"""V10 K1: the route table of the BN windows (resources/lib/bnwin_routes.py) and the router hook in default.py.
  1. decide(): a window opens by its own route (from a favourite / RunPlugin / the Videos window), never for a
     widget listing, never with ui_v10 off, never with a broken parameter;
  2. old plugin:// URLs keep resolving: default.router is run with fake Kodi modules for a list of 9.4.9 URLs and
     each reaches the same function as before; only a=bn reaches bnwin_routes;
  3. a=bn with ui_v10 off gives the 9.4.9 screen of that route (root / seasons / the link list).
Run: python src/qa/t_bnwin_routes.py"""
import ast
import os
import sys
from urllib.parse import parse_qsl

HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
sys.path.insert(0, os.path.join(NOVA, 'resources', 'lib'))
import bnwin_routes as R  # noqa: E402

fails = []


def check(name, got, want):
    if got != want:
        fails.append('%s: got %r want %r' % (name, got, want))


def q(u):
    return dict(parse_qsl(u.split('?', 1)[1]))


# ---- 1. decide()
D = R.decide
check('home from RunPlugin', D({'w': 'home'}, -1, True, False), ('window', 'home', {}))
check('home from a favourite in Videos', D({'w': 'home'}, 3, True, True), ('window', 'home', {}))
check('home asked by a widget', D({'w': 'home'}, 5, True, False), ('fallback', 'root', {}))
check('home with ui_v10 off', D({'w': 'home'}, -1, False, False), ('fallback', 'root', {}))
check('no w = home', D({'a': 'bn'}, -1, True, False), ('window', 'home', {}))
t = {'w': 'title', 'm': 'movie', 'id': '603'}
check('title movie', D(t, -1, True, False), ('window', 'title', {'m': 'movie', 'id': '603'}))
check('title off', D(t, -1, False, False), ('fallback', 'title', {'m': 'movie', 'id': '603'}))
check('title bad id', D({'w': 'title', 'm': 'movie', 'id': 'tt0133093'}, -1, True, False), ('fallback', 'root', {}))
check('title no m', D({'w': 'title', 'id': '603'}, -1, True, False), ('fallback', 'root', {}))
check('title bad m', D({'w': 'title', 'm': 'person', 'id': '1'}, -1, True, False), ('fallback', 'root', {}))
lad = {'w': 'ladder', 'm': 'episode', 'id': '1399', 's': '1', 'e': '2', 'q': 'Game of Thrones'}
check('ladder episode', D(lad, -1, True, False)[0:2], ('window', 'ladder'))
check('ladder episode without s/e', D({'w': 'ladder', 'm': 'episode', 'id': '1399'}, -1, True, False), ('fallback', 'root', {}))
check('ladder widget', D(lad, 4, True, False)[0:2], ('fallback', 'play'))
check('search', D({'w': 'search', 'q': 'x'}, -1, True, False), ('window', 'search', {'q': 'x'}))
check('strip off', D({'w': 'strip'}, -1, False, False), ('fallback', 'strip', {}))
check('unknown route', D({'w': 'player'}, -1, True, False), ('fallback', 'root', {}))
# a route URL built by url() decides to the same window
for route, kw in (('home', {}), ('title', {'m': 'tv', 'id': '1399', 'q': u'משחקי הכס'}),
                  ('ladder', {'m': 'movie', 'id': '603', 'q': 'The Matrix 1999'})):
    u = R.url(route, **kw)
    check('url %s base' % route, u.startswith('plugin://plugin.video.nova/?a=bn&w=' + route), True)
    p = q(u)
    check('url %s a' % route, p.pop('a'), 'bn')
    check('url %s decides' % route, D(p, -1, True, False), ('window', route, kw))
# every route of the table has a window module, an XML base and a fallback the hook knows
for route, r in R.ROUTES.items():
    check('route %s module file' % route, os.path.exists(os.path.join(NOVA, 'resources', 'lib', r['mod'] + '.py')), True)
    check('route %s xml' % route, os.path.exists(os.path.join(NOVA, 'resources', 'skins', 'Default', '1080i', r['xml'] + '.xml')), True)
    check('route %s fallback' % route, r['fallback'] in ('root', 'title', 'play', 'search', 'strip'), True)

# ---- 2. default.py: the hook is one comparison, and no old action is called 'bn'
src = open(os.path.join(NOVA, 'default.py'), encoding='utf-8').read()
tree = ast.parse(src)
keys = set()
for n in ast.walk(tree):
    if isinstance(n, ast.Assign) and any(getattr(t, 'id', '') == 'simple' for t in n.targets) and isinstance(n.value, ast.Dict):
        keys |= set(k.value for k in n.value.keys if isinstance(k, ast.Constant))
check('router table read', len(keys) > 100, True)
check('no old route is named bn', 'bn' in keys, False)
check('hook present once', src.count("if a == 'bn':"), 1)
for k in R.STAYS['listing'] + R.STAYS['action']:
    check('documented route %r exists in 9.4.9' % k, k in keys or k in ('', 'list'), True)

# ---- run the real router with fake Kodi modules
import tn_fakekodi  # noqa: E402
st = tn_fakekodi.install()
sys.path[:] = [x for x in sys.path if 'plugin.video.telescope' not in x]
sys.path.insert(0, NOVA)
sys.argv = ['plugin://plugin.video.nova/', '7', '']
import default  # noqa: E402

calls = []


def spy(name):
    return lambda *a, **k: calls.append((name, a, k))


for fn in ('root', 'seasons', 'episodes', 'play', 'media_root', 'history', 'favs', 'list_', 'hub_search', 'genres'):
    setattr(default, fn, spy(fn))
default.tmdb = lambda path, **k: {'title': 'The Matrix', 'release_date': '1999-03-30', 'name': 'Show'}
import resources.lib.bnwin_routes as RR  # noqa: E402  (the copy default.py imports)
RR.open_route = spy('window')
OLD = [('', 'root'), ('?a=media_root&m=movie', 'media_root'), ('?a=seasons&id=1399', 'seasons'),
       ('?a=episodes&id=1399&s=1', 'episodes'), ('?a=play&m=movie&id=603&q=The+Matrix+1999', 'play'),
       ('?a=history', 'history'), ('?a=favs', 'favs'), ('?a=list&m=movie&path=%2Ftrending%2Fmovie%2Fweek', 'list_'),
       ('?a=genres&m=tv', 'genres'), ('?a=noopbuild_season_list&tmdb_id=1399', 'seasons')]


def run(u, handle=7, ui='false', videos=False):
    del calls[:]
    st.SETTINGS['ui_v10'] = ui
    default.HANDLE = handle
    sys.modules['xbmc'].getCondVisibility = lambda c: videos and c == 'Window.IsActive(videos)'
    default.router(dict(parse_qsl(u[1:])))
    return [c[0] for c in calls]


for ui in ('false', 'true'):
    for u, fn in OLD:
        check('old URL %s (ui_v10 %s)' % (u or '<root>', ui), run(u, ui=ui), [fn])
check('bn home off -> root', run('?a=bn&w=home', -1, 'false'), ['root'])
check('bn home on, RunPlugin -> window', run('?a=bn&w=home', -1, 'true'), ['window'])
check('bn home on, widget -> root rows', run('?a=bn&w=home', 7, 'true', videos=False), ['root'])
check('bn home on, Videos window -> window', run('?a=bn&w=home', 7, 'true', videos=True), ['window'])
check('bn title tv off -> seasons', run('?a=bn&w=title&m=tv&id=1399', -1, 'false'), ['seasons'])
check('bn title movie off -> link list', run('?a=bn&w=title&m=movie&id=603', -1, 'false'), ['play'])
check('bn title movie off query from TMDb', calls[0][2].get('q'), 'The Matrix 1999')
check('bn ladder episode off -> link list', run('?a=bn&w=ladder&m=episode&id=1399&s=1&e=2&q=Show', -1, 'false'), ['play'])
check('bn ladder episode args', (calls[0][2].get('m'), calls[0][2].get('s'), calls[0][2].get('e')), ('episode', 1, 2))
check('bn title on -> window args', (run('?a=bn&w=title&m=movie&id=603', -1, 'true'), calls[0][1]),
      (['window'], ('title', {'m': 'movie', 'id': '603'})))
check('bn broken -> root', run('?a=bn&w=title&m=movie&id=abc', -1, 'true'), ['root'])

if fails:
    print('\n'.join('FAIL ' + f for f in fails))
    sys.exit(1)
print('BNWIN ROUTES OK')
