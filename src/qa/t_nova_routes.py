# -*- coding: utf-8 -*-
"""11.9.0 (QA round 3): the routes of plugin.video.nova/default.py as a Kodi user reaches them, with fake Kodi
modules, a temporary profile and no network.
  1. every route of the router table, called with no parameters, ends as a listing, an action or the quiet
     "bad link" path (KeyError / TypeError / ValueError / IndexError) - never another exception;
  2. a stored play link (History, Favourites, Fell asleep, Next episode) searches by the title's own names:
     an episode by the show's name and original name (not "<show> <episode title>"), a movie by its name + year
     and its original name; without a TMDb id or offline the link's own text stays;
  3. History / Favourites / an episode list with a malformed row (no time, no name, not a dict) still list the
     good rows (the whole screen used to fail silently).
Run: python src/qa/t_nova_routes.py"""
import ast
import os
import shutil
import socket
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
sys.path.insert(0, HERE)


def _nonet(*a, **k):
    raise OSError('no network in this test')


socket.socket.connect = _nonet
socket.create_connection = _nonet
socket.getaddrinfo = _nonet
for k in ('HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'):
    os.environ.pop(k, None)

import tn_fakekodi  # noqa: E402

st = tn_fakekodi.install()
PROF = tempfile.mkdtemp(prefix='nova_routes_')
_info = sys.modules['xbmcaddon'].Addon.getAddonInfo
sys.modules['xbmcaddon'].Addon.getAddonInfo = lambda self, k: {'profile': PROF, 'path': NOVA, 'id': 'plugin.video.nova'}.get(k, _info(self, k))
sys.path[:] = [x for x in sys.path if 'plugin.video.telescope' not in x]
sys.path.insert(0, NOVA)
xbmc, xbmcgui, xbmcplugin = sys.modules['xbmc'], sys.modules['xbmcgui'], sys.modules['xbmcplugin']
# special:// paths land in the temporary folder, never in the working directory
_sp = lambda p: os.path.join(PROF, 'special', p[len('special://'):]) if str(p).startswith('special://') else p
xbmc.translatePath = sys.modules['xbmcvfs'].translatePath = _sp
xbmcplugin.addSortMethod = lambda *a, **k: None
for n in ('SORT_METHOD_UNSORTED', 'SORT_METHOD_LABEL', 'SORT_METHOD_VIDEO_YEAR', 'SORT_METHOD_VIDEO_RATING'):
    setattr(xbmcplugin, n, 0)
for n in ('INPUT_ALPHANUM', 'INPUT_NUMERIC', 'INPUT_PASSWORD', 'ALPHANUM_HIDE_INPUT', 'INPUT_IPADDRESS'):
    setattr(xbmcgui, n, 0)
D_ = xbmcgui.Dialog
D_.input = lambda self, *a, **k: ''
D_.textviewer = lambda self, *a, **k: None
D_.yesnocustom = lambda self, *a, **k: -1
D_.multiselect = lambda self, *a, **k: None
D_.contextmenu = lambda self, *a, **k: -1
xbmc.getSkinDir = lambda: 'skin.estuary'
xbmc.executeJSONRPC = lambda q: '{"result":{}}'
xbmc.getUserAgent = lambda: 'Kodi'
P = xbmc.Player
for n, v in (('isPlayingVideo', False), ('isPlayingAudio', False), ('getTime', 0.0), ('getTotalTime', 0.0), ('getPlayingFile', '')):
    setattr(P, n, (lambda v: lambda self, *a: v)(v))
P.seekTime = lambda self, t: None
I_ = st.Item
I_.setLabel2 = lambda self, v: None
I_.setLabel = lambda self, v: setattr(self, 'label', v)
I_.getLabel = lambda self: self.label
I_.getProperty = lambda self, k: self.props.get(k, '')
I_.addContextMenuItems = lambda self, items, *a, **k: self.props.__setitem__('_ctx', [x[0] for x in items])


class _Tag(object):
    def __init__(self, item):
        self.__dict__['item'] = item

    def __getattr__(self, n):
        if n.startswith('set'):
            return lambda *a, **k: self.item.info.__setitem__(n[3:].lower(), a[0] if a else None)
        raise AttributeError(n)


I_.getVideoInfoTag = lambda self: _Tag(self)
I_.getMusicInfoTag = lambda self: _Tag(self)
sys.argv = ['plugin://plugin.video.nova/', '7', '']
import default as D  # noqa: E402
from resources.lib import common as C  # noqa: E402

fails = []


def check(name, got, want):
    if got != want:
        fails.append('%s: got %r want %r' % (name, got, want))


ONLINE = {'on': True}


def tmdb(path, **k):
    if not ONLINE['on']:
        raise OSError('offline')
    if path.startswith('/tv/') and '/season/' in path:
        return {'episodes': [{'episode_number': 1, 'name': 'Pilot', 'air_date': '2020-01-01'},
                             {'episode_number': 2, 'name': 'Two', 'air_date': '2020-01-08'}]}
    if path.startswith('/tv/'):
        d = {'id': 1399, 'name': u'משחקי הכס', 'original_name': 'Game of Thrones',
             'seasons': [{'season_number': 1, 'episode_count': 2}], 'last_episode_to_air': {'season_number': 1, 'episode_number': 2}}
        if (k.get('append_to_response') or '').startswith('season/'):
            d[k['append_to_response']] = tmdb('/tv/1/season/1')
        return d
    if path.startswith('/movie/'):
        return {'id': 603, 'title': u'מטריקס', 'original_title': 'The Matrix', 'release_date': '1999-03-30'}
    return {'results': [], 'total_pages': 1}


D.tmdb = tmdb


def rows():
    return [(e[1], e[2].label) for e in st.EVENTS if e[0] == 'row']


def run(p, handle=7):
    del st.EVENTS[:]
    D.HANDLE = handle
    D.router(dict(p))
    return rows()


# ---- 1. every route with no parameters
src = open(os.path.join(NOVA, 'default.py'), encoding='utf-8').read()
keys = []
for n in ast.walk(ast.parse(src)):
    if isinstance(n, ast.Assign) and any(getattr(t, 'id', '') == 'simple' for t in n.targets) and isinstance(n.value, ast.Dict):
        keys = [k.value for k in n.value.keys if isinstance(k, ast.Constant)]
check('router table read', len(keys) > 100, True)
# long waits by design (a QR answer, a whole system update, a download) and the network-only screens
SKIP = {'pair_receive', 'pair_send', 'sysupdate', 'sysfix', 'speedtest', 'web_pair', 'xfer', 'sync_screen', 'gd', 'bk_do',
        'bk_restore', 'bk_auto', 'prov_install_all', 'lib_install', 'live_subs_start', 'profile_pick', 'tv_do', 'svc', 'acc'}
from resources.lib.netfix import is_net_error  # noqa: E402
for k in keys:
    if k in SKIP:
        continue
    try:
        run({'a': k})
    except (KeyError, TypeError, ValueError, IndexError):
        pass                                    # the "bad link" path of default.py: logged, no message
    except Exception as e:                      # noqa: BLE001
        if not is_net_error(e) and not (k == 'sysrollback' and isinstance(e, OSError)):
            fails.append('route %s with no parameters: %s %s' % (k, type(e).__name__, e))

# ---- 2. stored play links search by the title's own names
got = []
D.providers.play_with_fallback = lambda *a, **k: got.append((a, k))


def play(p):
    del got[:]
    run(dict(p, a='play'), handle=-1)
    return got[0] if got else None


a, k = play({'m': 'episode', 'id': '1399', 's': '1', 'e': '2', 'q': u'משחקי הכס The Kingsroad'})        # History
check('history episode: show name', (k['show'], k['alt_show'], k['title']), (u'משחקי הכס', 'Game of Thrones', u'משחקי הכס'))
check('history episode: queries', a[1:], (u'משחקי הכס עונה 1 פרק 2', 'Game of Thrones S01E02'))
a, k = play({'m': 'episode', 'id': '1399', 's': '1', 'e': '3', 'q': u'משחקי הכס S01E03'})                # Next episode
check('next episode: no doubled code', a[1], u'משחקי הכס עונה 1 פרק 3')
a, k = play({'m': 'episode', 'id': '1399', 's': '1', 'e': '1', 'q': 'X', 'alt': 'Own alt'})
check('an alt that came with the link stays', k['alt_show'], 'Own alt')
a, k = play({'m': 'movie', 'id': '603', 'q': u'מטריקס'})                                                  # Favourites
check('favourite movie: name + year, original', (a[1], a[2], k['title']), (u'מטריקס 1999', 'The Matrix 1999', u'מטריקס'))
a, k = play({'m': 'episode', 'id': '', 's': '1', 'e': '2', 'q': 'Asia show'})
check('no TMDb id: the link text stays', (k['show'], a[1]), ('Asia show', 'Asia show S01E02'))
ONLINE['on'] = False
a, k = play({'m': 'episode', 'id': '1399', 's': '1', 'e': '2', 'q': 'Stored label'})
check('offline: the link text stays', (k['show'], k['alt_show']), ('Stored label', ''))
ONLINE['on'] = True

# ---- 3. malformed rows
C.save('history.json', [{'key': 'movie:603', 'label': 'Good', 'when': '01/01 10:00', 'play': ''}, 'junk', {'key': 'x'},
                        {'key': 'tv:1399:1:1', 'label': 'No time'}])
r = run({'a': 'history'})
check('history: good rows listed', [x[1].split('  ', 1)[-1] for x in r if 'noop' in x[0]], ['Good', 'No time'])
check('history: clear row', any('history_clear' in x[0] for x in r), True)
C.save('favourites.json', [{'kind': 'movie', 'id': 603, 'label': 'M'}, 'junk', {'kind': 'movie'}, {'kind': 'movie', 'id': 7}])
check('favourites: counts', run({'a': 'favs'})[0][1], 'Movies (2)')
check('favourites: rows', [x[1] for x in run({'a': 'favs', 'kind': 'movie'})], ['M', '7'])
C.save('history.json', ['junk', {'key': 'tv:1399:1:1'}])
r = run({'a': 'episodes', 'id': '1399', 's': '1'})
check('episodes with a malformed history', len(r), 2)
check('episodes: the watched mark', u'●' in r[0][1], True)

shutil.rmtree(PROF, ignore_errors=True)
if fails:
    print('\n'.join('FAIL ' + f for f in fails))
    sys.exit(1)
print('NOVA ROUTES OK')
