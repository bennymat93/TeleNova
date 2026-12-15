# -*- coding: utf-8 -*-
"""6.7.5, the nova add-on (builder K2): the list opens on Telegram's early rows (D2), the subtitle check waits
on a local stream (D7), live sources one ahead + the remembered good one (D8), lazy modules (D9), Telegram rows
start with their details (D10), inputstream.adaptive without manifest_type on Kodi 21+ and clear DASH (D11),
[TN-PERF] lines, and the owner rules: a row that cannot play says why (no dead click), YouTube / Dailymotion
play inside Kodi, a paid service is information and nothing leaves Kodi.
Offline: fake Kodi (tn_fakekodi), no network.   Run: python t_nova675.py"""
import hashlib
import importlib
import importlib.util
import io
import os
import sys
import threading
import time

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
LIB = os.path.join(NOVA, 'resources', 'lib')
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


def read(*parts):
    return io.open(os.path.join(*parts), encoding='utf-8').read()


import tn_fakekodi  # noqa: E402
st = tn_fakekodi.install()
sys.path.insert(0, NOVA)
xbmc, xbmcgui = sys.modules['xbmc'], sys.modules['xbmcgui']
xbmc.sleep = lambda ms: time.sleep(ms / 1000.0)
st.Item.setMimeType = lambda self, m: self.props.__setitem__('mime', m)      # the shared fake has none

# ------------------------------------------------------------------ D9: default.py loads its modules on first use
EIGHT = ('accounts', 'iptv', 'radio', 'backup', 'libraries', 'providers', 'status', 'sysupdate')
argv = sys.argv
sys.argv = ['plugin://plugin.video.nova/', '-1', '?a=noop']
spec = importlib.util.spec_from_file_location('nova_default', os.path.join(NOVA, 'default.py'))
D = importlib.util.module_from_spec(spec)
spec.loader.exec_module(D)
sys.argv = argv
check(not [m for m in EIGHT if 'resources.lib.' + m in sys.modules], 'D9: loading default.py loads none of the eight modules')
D.router({'a': 'noop'})
check(not [m for m in EIGHT if 'resources.lib.' + m in sys.modules], 'D9: a small action (noop) still loads none of them')
check(D.providers.s('untested') and 'resources.lib.providers' in sys.modules and 'resources.lib.iptv' not in sys.modules,
      'D9: a module is loaded when one of its names is first used, and only that one')
src_default = read(NOVA, 'default.py')
check('from resources.lib import accounts, iptv' not in src_default, 'D9: no eager import line is left')
check("'dm_search':" in src_default and "'why':" in src_default, 'the router knows dm_search and why')

from resources.lib import hubwait as H, providers as P, dm, livefail, watchsvc as W, weblink  # noqa: E402

# ------------------------------------------------------------------ D2: when the list opens (pure)
check(H.step(0.5, False, 0, False, False) == 'wait', 'D2: nothing yet - wait')
check(H.step(1.0, True, 3, True, False) == 'open', 'D2: a tested Telegram row opens the list at once')
check(H.step(1.0, True, 3, False, False) == 'wait', 'D2: untested rows - the others get what is left of 6 s')
check(H.step(1.0, True, 3, False, True) == 'open', 'D2: untested rows and the others answered - open')
check(H.step(6.1, True, 3, False, False) == 'open', 'D2: untested rows, 6 s passed - open')
check(H.step(8.0, True, 0, False, False) == 'wait' and H.step(13.0, True, 0, False, False) == 'open',
      'D2: Telegram has nothing - the others get their 13 s')
check(H.step(13.9, False, 0, False, True) == 'wait' and H.step(14.0, False, 0, False, True) == 'giveup',
      'D2: Telegram silent - given up after 14 s (it was 45)')
check(H.OPEN_AFTER <= 15 and 'tth.join(45)' not in read(LIB, 'providers.py').replace('it was tth.join(45)', ''),
      'D2: the 45-second wait is gone from providers.py')
rows, good = H.split_tested([{'label': 'a', 'plot': 'f.mkv\nchat\ntested=0'}, {'label': 'b', 'plot': 'g.mkv\nchat'},
                             {'label': 'c'}])
check(good == 2 and rows[0]['tested'] is False and rows[0]['plot'] == 'f.mkv\nchat' and rows[1]['tested'] is True,
      'D2: the engine\'s "tested=0" line marks an early row and leaves the plot clean')

# ------------------------------------------------------------------ D11: inputstream.adaptive
check(H.kodi_major('21.2 (21.2.0) Git:20250101-x') == 21 and H.kodi_major('20.5') == 20 and H.kodi_major('') == 0,
      'D11: Kodi\'s main version')
a21, a20 = H.adaptive('https://h/x.m3u8|User-Agent=k', 21), H.adaptive('https://h/x.m3u8', 20)
check(a21 == {'props': {'inputstream': 'inputstream.adaptive'}, 'mime': 'application/vnd.apple.mpegurl', 'kind': 'hls'},
      'D11: Kodi 21 - no manifest_type property')
check(a20['props'].get('inputstream.adaptive.manifest_type') == 'hls', 'D11: Kodi 20 keeps manifest_type')
mpd = H.adaptive('https://h/a/clear.mpd?x=1', 21)
check(mpd and mpd['mime'] == 'application/dash+xml' and mpd['props'] == {'inputstream': 'inputstream.adaptive'},
      'D11: a clear .mpd plays through inputstream.adaptive')
check(H.adaptive('https://h/f.mp4', 21) is None and H.adaptive('plugin://x/?u=a.m3u8', 21) is None and
      H.adaptive('https://h/x.m3u8', 21, isa=False) is None, 'D11: a plain file / a plugin address / no add-on - untouched')
check(H.m3u_props('https://h/x.m3u8', 21) == ['#KODIPROP:inputstream=inputstream.adaptive'] and
      H.m3u_props('https://h/x.m3u8', 20) == ['#KODIPROP:inputstream=inputstream.adaptive',
                                             '#KODIPROP:inputstream.adaptive.manifest_type=hls'] and
      H.m3u_props('https://h/x.mpd', 21) == ['#KODIPROP:inputstream=inputstream.adaptive'] and
      H.m3u_props('https://h/x.ts', 21) == [], 'D11: the TV playlist lines')
for name in ('hubwait.py', 'livefail.py', 'providers.py', 'dm.py'):
    low = read(LIB, name).lower()
    check('license_type' not in low and 'license_key' not in low and 'widevine' not in low and 'playready' not in low,
          'clear streams only: no licence / DRM property in ' + name)
check('manifest_type=hls' not in read(LIB, 'iptv.py'), 'D11: iptv.py no longer writes manifest_type itself')

# ------------------------------------------------------------------ D7: the subtitle check and a local stream
check(H.probe_delay('http://127.0.0.1:5005/stream/1/2', 3) == 7 and H.probe_delay('http://localhost:1/s', 0) == 10,
      'D7: a local Telegram stream waits for 10 s of playback')
check(H.probe_delay('http://127.0.0.1:5005/s', 10) == 0 and H.probe_delay('http://127.0.0.1:5005/s', 25) == 0,
      'D7: after 10 s it is read')
check(H.probe_delay('https://cdn.example/f.mkv', 0) == 0 and H.probe_delay('C:\\films\\f.mkv', 0) == 0,
      'D7: any other file is read at once')
check(H.probe_delay('http://127.0.0.1:5005/s', 0, waited=H.PROBE_WAIT_MAX) == 0 and
      H.probe_delay('http://127.0.0.1:5005/s', 0, waited=H.PROBE_WAIT_MAX - 2) == 2,
      'D7: a paused video never holds the verdict past the limit')
svc = read(NOVA, 'service.py')
check('hubwait.probe_delay(self.file' in svc and svc.index('hubwait.probe_delay(self.file') < svc.index('subprobe.probe(read, size'),
      'D7: verify_embedded waits before it reads')

# ------------------------------------------------------------------ D8: live sources
calls = []


def slow_check(u):
    calls.append((u, time.time()))
    time.sleep(0.3)
    return u.endswith('ok')


ah = H.Ahead(slow_check)
t = time.time()
first = ah.ok('http://a/dead', 'http://b/ok')
second = ah.ok('http://b/ok', None)
took = time.time() - t
check(first is False and second is True and took < 0.5, 'D8: the second source was checked beside the first (%.2fs, not 0.6)' % took)
check(len(calls) == 2, 'D8: each source is asked once')
check(H.Ahead(lambda u: 1 / 0).ok('http://x') is False, 'D8: a check that raises is a dead source')
check(H.next_checkable(['yt:UCx', 'http://a', 'plugin://p', 'http://b'], 1) == 'http://b' and
      H.next_checkable(['http://a'], 0) is None, 'D8: the next plain address')
kept = H.remember('http://a/x.m3u8', now=1000)
check(H.remembered(kept, ['http://z', 'http://a/x.m3u8'], now=1000 + 299) == 'http://a/x.m3u8', 'D8: remembered for 5 minutes')
check(H.remembered(kept, ['http://a/x.m3u8'], now=1000 + 301) is None and H.remembered(kept, ['http://z'], now=1001) is None
      and H.remembered('', ['http://a']) is None and H.remembered('x|y', ['y']) is None,
      'D8: not after 5 minutes, not a source the channel no longer has, not a broken note')

asked = []
livefail._alive_url = lambda u, timeout=None: (asked.append(u), u.endswith('good.m3u8'))[1]
livefail.CHANNELS['__t'] = (['Test'], ['https://a/dead.m3u8', 'https://b/good.m3u8', 'https://c/other.m3u8'], [])
xbmc.getCondVisibility = lambda k: 'inputstream.adaptive' in k
xbmc.getInfoLabel = lambda k: '21.2 (21.2.0)' if 'BuildVersion' in k else ''
del st.EVENTS[:]
livefail.live(1, '__t')
check(('resolved', True, 'https://b/good.m3u8') in st.EVENTS and set(asked[:2]) == set(['https://a/dead.m3u8', 'https://b/good.m3u8'])
      and len(asked) == len(set(asked)), 'D8: the first source that works is resolved; the first two were asked together, each once')
check(st.PROPS.get('TN.live.good.__t', '').endswith('|https://b/good.m3u8'), 'D8: it is remembered for the channel')
time.sleep(0.2)                 # the look-ahead check of the first start has ended
del asked[:], st.EVENTS[:]
livefail.live(1, '__t')
check(('resolved', True, 'https://b/good.m3u8') in st.EVENTS and not asked, 'D8: the next start within 5 minutes asks nobody')
check('timeout=(2, 3)' in read(LIB, 'livefail.py'), 'D8: 2 s to connect, 3 s to answer')
st.PROPS.clear()
del livefail.CHANNELS['__t']

# ------------------------------------------------------------------ YouTube / Dailymotion inside Kodi, no dead click
check(H.embed_of('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3') == ('youtube', 'dQw4w9WgXcQ') and
      H.embed_of('https://youtu.be/dQw4w9WgXcQ') == ('youtube', 'dQw4w9WgXcQ') and
      H.embed_of('plugin://plugin.video.youtube/play/?video_id=dQw4w9WgXcQ') == ('youtube', 'dQw4w9WgXcQ') and
      H.embed_of('https://www.dailymotion.com/video/x8abc12') == ('dailymotion', 'x8abc12') and
      H.embed_of('https://example.com/a.mp4') is None, 'embed_of: YouTube / Dailymotion addresses')
check(H.kodi_play_url('youtube', 'dQw4w9WgXcQ').startswith('plugin://plugin.video.youtube/play/') and
      H.kodi_play_url('dailymotion', 'x8abc12').startswith('plugin://plugin.video.telescope/?mode=playdm&id='),
      'both play through a Kodi add-on - inside Kodi\'s player, no browser, no outside app')
yt = 'plugin://plugin.video.youtube/play/?video_id=dQw4w9WgXcQ'
check(H.blocked(yt, lambda a: True) == '' and H.blocked(yt, lambda a: a != H.ISA) == 'nv_yt_isa' and
      H.blocked(yt, lambda a: False) == 'nv_yt_addon' and H.blocked(dm.PLAY % 'x8abc12', lambda a: False) == 'nv_dm_addon'
      and H.blocked(dm.PLAY % 'x8abc12', lambda a: a == H.DM_ADDON) == '' and H.blocked('http://h/f.mkv', lambda a: False) == '',
      'blocked(): the reason a row cannot play on this device')
vids = [{'id': 'dQw4w9WgXcQ', 'title': 'Clip', 'thumb': 't', 'channel': 'Ch', 'duration': '3:33'}]
P._has = lambda a: True
ok_rows = P.yt_rows(vids)
check(ok_rows[0]['file'] == yt and 'blocked' not in ok_rows[0] and ok_rows[0]['label'] == 'Clip', 'a YouTube row that can play is untouched')
P._has = lambda a: a != H.ISA
no_rows = P.yt_rows(vids)
check(no_rows[0].get('blocked') == 'nv_yt_isa' and no_rows[0]['file'].startswith('plugin://plugin.video.nova/?a=why') and
      P.s('nv_cant') in no_rows[0]['label'], 'a YouTube row that cannot play: marked, its press opens the reason')
del st.EVENTS[:]
P.list_rows(1, no_rows)
item = [e for e in st.EVENTS if e[0] == 'row'][0][2]
check(item.props.get('IsPlayable') == 'false', 'such a row is not handed to the player')
del st.EVENTS[:]
P.why('nv_yt_isa')
P.why('../../x')
check(st.EVENTS == [('ok', P.s('nv_yt_isa')), ('ok', P.s('nv_cant'))], 'why: the reason is said; an unknown reason gets the general line')
for k, v in list(P.S.items()) + list(W.TEXT.items()):
    check(len(v) == 3 and all(v), 'he / en / ru: ' + k) if k.startswith(('nv_', 'untested', 'w_info', 'w_app')) else None

got = dm.parse({'list': [{'id': 'x8abc12', 'title': ' A film ', 'thumbnail_large_url': 'https://s/t.jpg', 'duration': 3725,
                          'owner.screenname': 'Studio', 'description': 'd'},
                         {'id': '../bad', 'title': 'x'}, {'id': 'x1', 'title': ''}, 'junk']})
check(len(got) == 1 and got[0]['title'] == 'A film' and got[0]['duration'] == '1:02:05' and got[0]['channel'] == 'Studio',
      'Dailymotion: the public API answer -> rows; bad ids and empty titles are dropped')
check(dm.parse({}) == [] and dm.parse(None) == [], 'Dailymotion: an empty answer is an empty list')
dmsrc = read(LIB, 'dm.py')
check('api.dailymotion.com' in dmsrc and 'family_filter' in dmsrc and '/player/metadata' not in dmsrc and 'm3u8' not in dmsrc,
      'Dailymotion: only the public list API (family filter on) - no stream address is extracted')
dmp = next(p for p in P.PROVIDERS if p[0] == 'dailymotion')
check(dmp[4] == 'internal:dm' and P.build_url(dmp, 'a b') == 'plugin://plugin.video.nova/?a=dm_search&q=a+b',
      'Dailymotion is a hub source searched by TeleNova itself')
xbmc.getCondVisibility = lambda k: False
P.forget()
check(dmp not in P.search_targets(), 'Dailymotion without its add-on is not searched (no row that cannot play)')
P._has = lambda a: a == H.DM_ADDON
check('blocked' not in P.dm_rows(got)[0] and P.dm_rows(got)[0]['file'] == dm.PLAY % 'x8abc12', 'a Dailymotion row plays through the add-on')

# ------------------------------------------------------------------ D2 + D10 end to end (fake engine)
TG = next(p for p in P.PROVIDERS if p[0] == 'telescope')
YTP = next(p for p in P.PROVIDERS if p[0] == 'youtube')
rpc_calls = []
P.telegram_rpc = lambda method, timeout=4, **params: rpc_calls.append((method, params))
P.telegram_on = lambda: True
P.search_targets = lambda: [YTP]
P._has = lambda a: True
STREAM = 'http://127.0.0.1:5005/stream/7/9/Film.2020.mkv'


def fake_tg(delay, items, job='job-1', partial='1'):
    def run(mediatype, tmdb_id, season=None, episode=None, title='', partial_=False, **kw):
        time.sleep(delay)
        st.PROPS[P.HUB_JOB], st.PROPS[P.HUB_PARTIAL] = job, partial
        return [(TG, H.split_tested([dict(i) for i in items])[0])] if items else []
    return lambda mediatype, tmdb_id, season=None, episode=None, title='', partial=False, **kw: run(mediatype, tmdb_id, season, episode, title, partial)


def others(delay, items):
    def run(q, providers=None, per_timeout=12):
        time.sleep(delay)
        return [(YTP, items)] if items else []
    return run


early = [{'label': 'Film 2020 1080p', 'file': STREAM, 'filetype': 'file', 'plot': 'Film.2020.mkv\nChat\ntested=0'}]
P.telegram_sources = fake_tg(0.2, early)
P.run_search = others(0.3, [{'label': 'Film trailer', 'file': yt, 'filetype': 'file'}])
del st.EVENTS[:], st.DIALOGS[:], rpc_calls[:], st.LOG[:]
st.SELECT[:] = [0]
t = time.time()
res = P.fallback_pick('Film 2020', tmdb_id=603, mediatype='movie', title='Film')
took = time.time() - t
check(res is True and took < 2.0, 'D2: early Telegram rows + the others answered - the list opened in %.1fs' % took)
labels = st.DIALOGS[-1][1]
check(len(labels) == 2 and P.s('untested') in labels[0] and P.s('untested') not in labels[1],
      'D2: the early row says "not tested yet", the other row does not')
plays = [e for e in st.EVENTS if e[0] == 'play']
check(plays == [('play', STREAM)] and not [e for e in st.EVENTS if e[0] == 'builtin'],
      'D10: the Telegram row is started by the player with a list item, not by PlayMedia')
check(('find_cancel', {'job': 'job-1'}) in rpc_calls, 'S7: the engine\'s search is cancelled once the list is no longer waited for')
perf = [m for m in st.LOG if m.startswith('[TN-PERF]')]
check([m.split()[1] for m in perf] == ['stage=click', 'stage=list_partial', 'stage=picked'], 'TN-PERF: click, list_partial, picked (%s)' % perf)
check(not any('http' in m or 'Film' in m for m in perf), 'TN-PERF: no address and no title in a line')

# the details the player gets
seen = {}
real_play = P.play_item


class Pl(object):
    def play(self, path, item=None):
        seen['path'], seen['item'] = path, item


import resources.lib.player_menus as PM  # noqa: E402
PM._PL = Pl()
check(P.play_item({'label': 'Show S02E05 720p', 'file': STREAM, 'plot': 'x'},
                  {'tmdb': 1399, 'mediatype': 'episode', 'title': 'Show', 'show': 'Show', 'season': 2, 'episode': '5'}) is True,
      'D10: play_item starts a stream address')
info = seen['item'].info
check(seen['path'] == STREAM and info.get('mediatype') == 'episode' and info.get('tvshowtitle') == 'Show' and
      info.get('season') == 2 and info.get('episode') == 5 and info.get('uniqueids') == {'tmdb': '1399'} and
      info.get('title') == 'Show', 'D10: title, kind, season / episode and the TMDb number go with it (%s)' % info)
check(P.play_item({'label': 'x', 'file': 'plugin://plugin.video.telescope/?mode=playrd'}, {}) is False,
      'D10: a plugin address (Real-Debrid row) keeps its own path')
PM._PL = None

# a tested list: opens at once, nothing to cancel
tested = [{'label': 'Film 2020 1080p', 'file': STREAM, 'filetype': 'file', 'plot': 'Film.2020.mkv\nChat'}]
P.telegram_sources = fake_tg(0.1, tested, job='job-2', partial='0')
P.run_search = others(5.0, [{'label': 'late', 'file': yt, 'filetype': 'file'}])
del st.EVENTS[:], st.DIALOGS[:], rpc_calls[:], st.LOG[:]
st.SELECT[:] = [-1]
t = time.time()
res = P.fallback_pick('Film 2020', tmdb_id=603, mediatype='movie', title='Film')
took = time.time() - t
check(res is False and took < 1.5 and len(st.DIALOGS[-1][1]) == 1, 'D2: a tested Telegram row opens the list at once (%.1fs), slow sources are not waited for' % took)
check(not rpc_calls, 'S7: a finished search is not cancelled')
check(any('stage=list_full' in m for m in st.LOG), 'TN-PERF: list_full for a tested list')

# Telegram silent: given up, cancelled, the others shown
H.OPEN_AFTER, keep = 0.6, H.OPEN_AFTER
gate = threading.Event()


def stuck(mediatype, tmdb_id, season=None, episode=None, title='', partial=False, **kw):
    st.PROPS[P.HUB_JOB], st.PROPS[P.HUB_PARTIAL] = 'job-3', ''
    gate.wait(5)
    return [(TG, [dict(tested[0])])]


P.telegram_sources = stuck
P.run_search = others(0.1, [{'label': 'Film trailer', 'file': yt, 'filetype': 'file'}])
del st.EVENTS[:], st.DIALOGS[:], rpc_calls[:]
st.SELECT[:] = [0]
t = time.time()
res = P.fallback_pick('Film 2020', tmdb_id=603, mediatype='movie', title='Film')
took = time.time() - t
gate.set()
H.OPEN_AFTER = keep
check(res is True and 0.5 < took < 2.0 and len(st.DIALOGS[-1][1]) == 1, 'D2: a silent Telegram search is given up (%.1fs) and the other sources are listed' % took)
check(('find_cancel', {'job': 'job-3'}) in rpc_calls, 'D2: giving up cancels the engine\'s search (find_cancel)')
check(('builtin', 'PlayMedia(%s)' % yt) in st.EVENTS, 'a YouTube row plays inside Kodi (PlayMedia of the add-on address)')

# a row that cannot play, picked from the list: the reason, nothing is started
P._has = lambda a: False
P.telegram_sources = lambda *a, **k: []
P.run_search = others(0.0, P.yt_rows(vids))
del st.EVENTS[:], st.DIALOGS[:]
st.SELECT[:] = [0]
res = P.fallback_pick('Clip', tmdb_id=None, mediatype='movie', title='Clip')
check(res is False and ('ok', P.s('nv_yt_addon')) in st.EVENTS and not [e for e in st.EVENTS if e[0] in ('play', 'builtin')],
      'picked row that cannot play here: the reason is shown, nothing is started')

# ------------------------------------------------------------------ nothing leaves Kodi: a service row is information
shown = []
weblink.show = lambda u, title='TeleNova', launch=True, note='': shown.append((u, title, launch, note))
del st.EVENTS[:]
W.open_app('paid', 'netflix', 'Film')
check(len(shown) == 1 and shown[0][2] is False and 'Netflix' in shown[0][3] and shown[0][0].startswith('https://'),
      'a paid service: an information window (address + code), launch=False')
check(not [e for e in st.EVENTS if e[0] == 'builtin'], 'no StartAndroidActivity, no builtin at all')
body = read(LIB, 'watchsvc.py').split('def open_app', 1)[1].split('\ndef ', 1)[0]
code = '\n'.join(l for l in body.split('"""', 2)[2].splitlines())
check('executebuiltin' not in code and 'android_command(' not in code and 'launch=False' in code,
      'open_app: no app start and no browser in its code')
wsrc = read(LIB, 'weblink.py')
check('opened = open_url(url) if launch else False' in wsrc, 'weblink.show(launch=False) never opens the browser')
check(W.info_text('paid', 'Netflix', True, 'en').startswith('Netflix plays only in its own official app') and
      'Netflix' in W.info_text('paid', 'Netflix', False, 'he') and 'Kan' in W.info_text('bc_vod', 'Kan', True, 'ru'),
      'the information line names the service (he / en / ru)')
check('Open in the app' not in read(LIB, 'watchsvc.py'), 'the row no longer says "open in the app"')
xbmc.getCondVisibility = lambda k: 'inputstream.adaptive' not in k
check(W.has_youtube() is False, 'where-to-watch: official YouTube rows only when YouTube can really play here')
xbmc.getCondVisibility = lambda k: True
check(W.has_youtube() is True, '... and shown when it can')
for name in os.listdir(LIB):
    if name.endswith('.py') and name not in ('weblink.py',):
        txt = read(LIB, name)
        check('webbrowser' not in txt and 'os.startfile' not in txt, 'no browser / outside program in ' + name) \
            if ('webbrowser' in txt or 'os.startfile' in txt) else None

# ------------------------------------------------------------------ files that must stay as they are
web = os.path.join(HERE, '..', '..', 'web', 'data', 'watch_services.json')
sha = lambda q: hashlib.sha256(open(q, 'rb').read()).hexdigest()  # noqa: E731
check(sha(web) == sha(W.DATA), 'watch_services.json: the Kodi copy equals the web one, byte for byte')
tele = os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib', 'tnperf.py')
check(sha(tele) == sha(os.path.join(LIB, 'tnperf.py')), 'tnperf.py: the same file in both add-ons')
prov = read(LIB, 'providers.py')
for stage in ('click', 'list_partial', 'list_full', 'picked'):
    check(("_perf('%s'" % stage in prov) or ("'%s' if" % stage in prov) or ("else '%s'" % stage in prov), 'providers marks ' + stage)

print('FAILED: %d' % len(bad) if bad else 'ALL OK (0 failed)')
sys.exit(1 if bad else 0)
