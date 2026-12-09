# -*- coding: utf-8 -*-
"""V10 K2: linkrun.py - the nova-tile path (P7), the next link at the start and in mid-film, switch source.
Pure rules, then the real press() / follow() / switch() with fake Kodi modules, a fake player and a real local HTTP
server (one live address, one 404). No Kodi, no network, no account.   Run: python src/qa/t_linkrun.py"""
import http.server
import json
import os
import sys
import threading
import time
from urllib.parse import urlencode

HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
sys.path.insert(0, HERE)
import tn_fakekodi  # noqa: E402

st = tn_fakekodi.install()
sys.path[:] = [x for x in sys.path if 'plugin.video.telescope' not in x]
sys.path.insert(0, NOVA)
from resources.lib import linkrun as R, providers, player_menus  # noqa: E402

fails = []


def check(name, got, want):
    if got != want:
        fails.append('%s: got %r want %r' % (name, got, want))


# ---- pure
rd = R.TELE + '?' + urlencode({'mode': 'playrd', 's': json.dumps({'url': 'http://a/x', 'rd': {'hash': 'ab'}, 'file': 'f'}),
                               'season': 1, 'episode': 2, 'name': 'n'})
check('parse_rd', R.parse_rd(rd), ({'url': 'http://a/x', 'rd': {'hash': 'ab'}, 'file': 'f'}, {'season': 1, 'episode': 2}))
check('parse_rd other', [R.parse_rd(x) for x in ('', 'http://x', R.TELE + '?mode=play', R.TELE + '?mode=playrd&s=%7B')], [None] * 4)
T = {'src': 'telescope', 'file': 'http://x/1'}
check('can_auto', [R.can_auto(x) for x in (T, dict(T, file=rd), dict(T, blocked='x'), dict(T, src='youtube'),
                                           dict(T, file='plugin://plugin.video.youtube/1'))], [True, True, False, False, False])
run = R.make([dict(T, file='http://x/%d' % i) for i in range(100)], 60, {}, 5)
check('long list: the part around the press', (len(run['rows']), run['rows'][run['at']]['file']), (40, 'http://x/60'))

W = R.Watch
w = W(0)
check('error before the picture', w.feed(1, [('error', 0)]), 'start')
w = W(0)
check('stopped, no box yet', w.feed(1, [('stopped', 0)]), '')
check('Kodi failure box = failed', w.feed(1.5, box=True), 'start')
w = W(0)
w.feed(1, [('stopped', 0)])
check('the viewer stopped it', w.feed(4), 'done')
w = W(0, busy=True)
check('the stop of the film before is not ours', (w.feed(1, [('stopped', 0)]), w.feed(5, box=True)), ('', ''))
w = W(0)
check('late once per LATE', (w.feed(14), w.feed(16), w.feed(17), w.feed(32)), ('', 'late', '', 'late'))


def film(pos=1000, total=6000):
    x = W(0)
    x.feed(1, [('av', 0)], 'ours', 1, total)
    x.feed(2, [], 'ours', pos, total)
    return x


check('ended far from the end', film().feed(3, [('ended', 0)]), 'mid')
check('error in the film', film().feed(3, [('error', 0)]), 'mid')
check('ended at the end', film(5900).feed(3, [('ended', 0)]), 'done')
check('viewer stop in the film', film().feed(3, [('stopped', 0)]), 'done')
check('jump to the end, then ended', film().feed(3, [('seek', 5990), ('ended', 0)]), 'done')
check('jump into the film, then dead', film().feed(3, [('seek', 3000), ('ended', 0)]), 'mid')
check('something else plays', film().feed(3, [], 'other', 5, 100), 'done')
check('next item of a playlist', film().feed(3, [('ended', 0)], 'other'), 'done')
x = film()
check('stall after 20 s, not before', [x.feed(t, [], 'ours', 1000, 6000, caching=True) for t in (10, 25, 30, 31)], ['', '', 'stall', ''])
x = film()
check('paused is no stall', [x.feed(t, [], 'ours', 1000, 6000, caching=True, paused=True) for t in (10, 31, 60)], [''] * 3)
check('live stream (no length) ending', film(total=0).feed(3, [('ended', 0)]), 'done')


# ---- a real local server: /ok* answers, /dead* is 404
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        ok = '/ok' in self.path
        self.send_response(206 if ok else 404)
        self.end_headers()
        self.wfile.write(b'ab' if ok else b'')

    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
U = 'http://localhost:%d/' % srv.server_port
check('probe', [R.probe(U + 'ok', 3), R.probe(U + 'ok|User-Agent=x', 3), R.probe(U + 'dead', 3), R.probe('plugin://x')],
      [True, True, False, False])

# ---- Kodi side: properties, flags, a fake player
import xbmc  # noqa: E402
import xbmcgui  # noqa: E402

PROPS, FLAGS, UI, NOTES, PLAYED, RPC, COND = {}, set(), [False], [], [], [], set()


class Home(object):
    def getProperty(self, k):
        return PROPS.get(k, '')

    def setProperty(self, k, v):
        PROPS[k] = v

    def clearProperty(self, k):
        PROPS.pop(k, None)


R._home = lambda: Home()
R.on = lambda n: n in FLAGS
R.ui_on = lambda: UI[0]
R.note = lambda k, *a: NOTES.append(k)
xbmcgui.DialogProgressBG = type('BG', (), {'create': lambda *a: None, 'close': lambda *a: None, 'update': lambda *a, **k: None})
xbmc.getCondVisibility = lambda c: c in COND
EARS = []


class Player(object):
    now = {'file': '', 't': 0.0, 'total': 6000.0}

    def __init__(self):
        EARS.append(self)

    def isPlaying(self):
        return bool(self.now['file'])
    isPlayingVideo = isPlaying

    def getPlayingFile(self):
        return self.now['file']

    def getTime(self):
        return self.now['t']

    def getTotalTime(self):
        return self.now['total']


xbmc.Player = Player
player_menus._pl = lambda: Player.__new__(Player)


def play_item(it, meta=None):
    PLAYED.append((it['file'].replace(U, ''), (meta or {}).get('resume')))
    return True


RDURL = ['ok-rd']


def rpc(method, timeout=4, **p):
    RPC.append(method)
    return {'url': U + RDURL[0]} if method == 'rd_resolve' and RDURL[0] else None


providers.play_item, providers.telegram_rpc = play_item, rpc
rows = [dict(T, file=U + 'dead0', label='a 1080p'), dict(T, file=rd, label='b'), dict(T, file=U + 'ok2', label='c'),
        {'src': 'youtube', 'file': 'plugin://yt/1', 'label': 'd'}, dict(T, file=U + 'ok4', label='e')]
META = {'tmdb': '603', 'mediatype': 'movie', 'title': 'M'}

check('flags off: the old path, nothing kept', (R.press(rows, 0, META), PLAYED, R.load()), (False, [], None))
UI[0] = True
check('ui_v10 only: kept for the strip, old path plays', (R.press(rows, 2, META), PLAYED, R.load()['at']), (False, [], 2))
FLAGS.add('novatile')
check('another add-on row: the old path', (R.press(rows, 3, META), PLAYED), (False, []))
check('dead first link -> RD link, resolved here', (R.press(rows, 0, META), PLAYED, NOTES, R.load()['bad'], R.load()['at']),
      (True, [('ok-rd', 0)], ['next'], [0], 1))
check('single local Telegram link waits', R.resolve({'file': 'http://127.0.0.1:9/stream/1/2/t/f.mkv'}, False)[-7:], '?wait=1')
check('a local link of a chain does not', R.resolve({'file': 'http://127.0.0.1:9/stream/1/2/t/f.mkv'}, True)[-4:], '.mkv')


# ---- follow(): the service loop, one step per waitForAbort
class Mon(object):
    """script = functions run one per look; the loop ends after the last"""

    def __init__(self, script):
        self.script = list(script)

    def waitForAbort(self, _s):
        if not self.script:
            return True
        self.script.pop(0)()
        return False


def ev(name, *a):
    return lambda: getattr(EARS[-1], name)(*a)


def playing(f, t=1.0):
    return lambda: Player.now.update(file=f, t=t)


def follow(*script):
    del PLAYED[:], NOTES[:], RPC[:]
    R.follow(Mon(script + (lambda: None,)), lambda m: LOG.append(m))
    Player.now['file'] = ''


def both(*fs):
    return lambda: [f() for f in fs]


LOG = []
nop = lambda: None  # noqa: E731
cur = U + 'ok-rd'
FLAGS.add('midfail')


def fresh(at=0, **kw):
    del PLAYED[:], NOTES[:], RPC[:]
    R.press(rows, at, META)
    del PLAYED[:], NOTES[:], RPC[:]


fresh()
follow(nop, both(playing(cur), ev('onPlayBackStarted'), ev('onAVStarted')), playing(cur, 1234.0), both(playing(''), ev('onPlayBackEnded')))
check('mid-film: the same RD link anew, same second', (PLAYED, NOTES, RPC), ([('ok-rd', 1234.0)], ['mid'], ['rd_forget', 'rd_resolve']))
fresh()
RDURL[0] = 'dead-rd'
follow(nop, both(playing(cur), ev('onAVStarted')), playing(cur, 1234.0), both(playing(''), ev('onPlayBackError')))
check('mid-film: RD dead -> the next link, same second', (PLAYED, NOTES), ([('ok2', 1234.0)], ['mid']))
RDURL[0] = 'ok-rd'
fresh()
follow(nop, both(playing(cur), ev('onAVStarted')), playing(cur, 1234.0), both(playing(''), ev('onPlayBackStopped')))
check('mid-film: the viewer stops - nothing starts', (PLAYED, NOTES), ([], []))
fresh()
follow(nop, ev('onPlayBackError'))
check('start failed inside Kodi -> the next link', (PLAYED, NOTES), ([('ok2', 0.0)], ['next']))
FLAGS.discard('novatile')
fresh()
check('midfail only: the pressed link, no chain', R.load()['url'], U + 'dead0')
follow(nop, ev('onPlayBackError'))
check('midfail only: a failed start is left to the viewer', PLAYED, [])
FLAGS.add('novatile')
fresh(4)
follow(nop, both(playing(U + 'ok4'), ev('onAVStarted')), playing(U + 'ok4', 99.0), both(playing(''), ev('onPlayBackError')))
check('last link: says so', (PLAYED, NOTES), ([], ['gave_up']))
check('no address in the log', [m for m in LOG if 'http' in m or 'plugin:' in m], [])

# ---- switch source
fresh(2)
Player.now.update(file=U + 'ok2', t=700.0)
check('the strip knows its film', R.plays_run(), True)
check('switch to a live link at the same second', (R.switch(4), PLAYED), (True, [('ok4', 700.0)]))
del PLAYED[:], NOTES[:]
check('switch to a dead link: the film goes on, marked', (R.switch(0), PLAYED, NOTES, R.load()['bad'], R.load()['at']),
      (False, [], ['dead'], [0], 4))
check('closed while the link was asked', (R.switch(2, lambda: False), PLAYED), (False, []))
Player.now['file'] = 'http://other/film'
check('another film: not its links', R.plays_run(), False)

spec = json.load(open(os.path.join(HERE, '..', 'shared', 'linkspec.json'), encoding='utf-8'))['flags']
check('flags committed off', (spec['novatile'], spec['midfail']), (False, False))
srv.shutdown()
if fails:
    print('\n'.join('FAIL ' + f for f in fails).encode('ascii', 'backslashreplace').decode())
    sys.exit(1)
print('LINKRUN OK')
