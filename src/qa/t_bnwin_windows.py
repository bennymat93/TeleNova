# -*- coding: utf-8 -*-
"""V10 K1: the three BN windows driven with fake Kodi modules and fake controls (no Kodi, no network):
fill, right-to-left rails, presses -> the 9.4.9 entry points (RunPlugin a=play / fav_add, ActivateWindow of the old
screens, providers.play_item), the title -> ladder route, a failed start marked in place.
Run: python src/qa/t_bnwin_windows.py"""
import os
import sys
import types
from urllib.parse import parse_qsl

HERE = os.path.dirname(os.path.abspath(__file__))
NOVA = os.path.normpath(os.path.join(HERE, '..', 'plugin.video.nova'))
sys.path.insert(0, HERE)
import tn_fakekodi  # noqa: E402

st = tn_fakekodi.install()
sys.path[:] = [x for x in sys.path if 'plugin.video.telescope' not in x]
sys.path.insert(0, NOVA)
fails = []


def check(name, got, want):
    if got != want:
        fails.append('%s: got %r want %r' % (name, got, want))


st.Item.getProperty = lambda self, k: self.props.get(k, '')
st.Item.getLabel = lambda self: self.label


class Ctl(object):
    def __init__(self, cid):
        self.cid, self.items, self.sel, self.label, self.down = cid, [], -1, '', None
        self.visible, self.left, self.right, self.up = True, None, None, None

    def reset(self):
        self.items, self.sel = [], -1

    def addItems(self, items):
        self.items += list(items)

    def selectItem(self, i):
        self.sel = i

    def getSelectedPosition(self):
        return self.sel

    def setLabel(self, t):
        self.label = t

    def controlDown(self, c):
        self.down = c.cid

    def controlUp(self, c):
        self.up = c.cid

    def controlLeft(self, c):           # 11.14.1: the moves around a hidden Play
        self.left = c.cid

    def controlRight(self, c):
        self.right = c.cid

    def setVisible(self, v):
        self.visible = bool(v)

    def size(self):
        return len(self.items)


class WindowXML(object):
    def __init__(self, *a, **k):
        self.props, self.ctls, self.focus_id, self.closed = {}, {}, 0, False

    def setProperty(self, k, v):
        self.props[k] = v

    def getProperty(self, k):
        return self.props.get(k, '')

    def getControl(self, cid):
        return self.ctls.setdefault(cid, Ctl(cid))

    def setFocusId(self, cid):
        self.focus_id = cid

    def getFocusId(self):
        return self.focus_id

    def close(self):
        self.closed = True


xbmc, xbmcgui = sys.modules['xbmc'], sys.modules['xbmcgui']
xbmcgui.WindowXML = xbmcgui.WindowXMLDialog = WindowXML
xbmc.getSkinDir = lambda: 'skin.fentastic'
LANG = ['he']
xbmc.getLanguage = lambda *a, **k: LANG[0]

# fake data sources
MOVIES = {'results': [{'id': 603, 'title': 'The Matrix', 'release_date': '1999-03-30', 'poster_path': '/m.jpg',
                       'vote_average': 8.2, 'overview': 'Neo'}, {'id': 604, 'title': u'מטריקס 2', 'release_date': '2003'}]}
SHOW = {'name': 'Show', 'original_name': 'Show', 'first_air_date': '2011-04-17', 'number_of_seasons': 2,
        'seasons': [{'season_number': 0, 'episode_count': 3}, {'season_number': 1, 'episode_count': 10},
                    {'season_number': 2, 'episode_count': 10}]}
SEASON = {'episodes': [{'episode_number': n, 'name': 'Ep %d' % n, 'air_date': '2011-05-0%d' % n} for n in range(1, 6)]}
MOVIE = {'title': 'The Matrix', 'original_title': 'The Matrix', 'release_date': '1999-03-30', 'runtime': 136,
         'genres': [{'name': 'Action'}], 'recommendations': MOVIES}


def fake_tmdb(path, **k):
    if path.startswith('/movie/') and path.endswith('/recommendations'):
        return MOVIES
    if path.startswith('/tv/') and '/season/' in path:
        return SEASON
    if path.startswith('/tv/'):
        return SHOW
    if path.startswith('/movie/6'):
        return MOVIE
    return MOVIES


HIST = [{'key': 'tv:1399:1:3', 'label': 'Show S01E03', 'when': '01/12/2026 20:00', 'play':
         'plugin://plugin.video.nova/?a=play&m=episode&id=1399&s=1&e=3&q=Show', 'fanart': 'f.jpg'},
        {'key': 'movie:603', 'label': 'The Matrix', 'when': '30/11/2026', 'play': 'plugin://plugin.video.nova/?a=play&m=movie&id=603&q=The+Matrix'},
        {'key': 'movie:9', 'label': 'No route'}]

from resources.lib import bnwin_base as B, bnwin_home as H, bnwin_title as TT, bnwin_ladder as L, bnwin_routes as R  # noqa: E402


class Done(object):
    def is_alive(self):
        return False


def sync(fn, *a):
    fn(*a)
    return Done()


B.run_bg = sync
opened = []
R.open_route = lambda route, args=None: opened.append((route, dict(args or {})))
for m in (H, TT):
    m.tmdb, m.load = fake_tmdb, (lambda name, default: HIST)
watch = []
B.watch_start = lambda *a: watch.append(a)
B.skin_has_bn_fonts = lambda: True


def builtins():
    return [e[1] for e in st.EVENTS if e[0] == 'builtin']


def args_of(cmd):
    return dict(parse_qsl(cmd.split('?', 1)[1].rstrip(')')))


# ---- Home, right-to-left
w = H.Home('bn_home.xml', NOVA, 'Default', '1080i', route='home', args={})
w.onInit()
check('xml variant he', B.xml_file('bn_home'), 'bn_home.xml')
check('brand', w.props.get('brand'), 'BN Stream')
check('deck title', w.props.get('deck.title'), u'‏Show S01E03')
check('focus on Play (deck)', w.focus_id, H.DECK)
check('resume rows (only entries with a route)', len(w.ctls[H.ROWS].items), 1)
menu = w.ctls[H.MENU]
check('menu reversed, Home at the right end', (menu.items[-1].label, menu.sel), (u'בית', 7))
rail = w.ctls[610]
check('rail reversed', [i.label for i in rail.items], [u'מטריקס 2', u'‏The Matrix'])
check('rail focus on item 1', rail.sel, 1)
check('peek', rail.items[1].getProperty('peek').startswith(u'‏1999'), True)
# web home rows (18/12): rails that stay empty hide and up / down skip them
check('because-you-watched title names the newest watched title', w.props.get('rail690'), u'בגלל שצפית בShow S01E03')
check('a series with no recommendations: rail empty', w.ctls[690].items, [])
check('favourites rail empty (no favourites)', w.ctls[660].items, [])
check('Israeli movies rail filled', len(w.ctls[640].items), 2)
check('deck down skips the empty rail', w.ctls[H.DECK].down, 610)
check('first filled rail up -> deck', w.ctls[610].up, H.DECK)
check('Israeli series up -> Israeli movies', w.ctls[650].up, 640)
check('popular down -> family', w.ctls[670].down, 680)
check('favourites skipped going down', w.ctls[650].down, 670)
check('last rail stays', w.ctls[630].down, 630)
check('play_target movie', H.play_target(HIST[1]['play']), ('movie', '603'))
check('play_target episode -> tv', H.play_target(HIST[0]['play']), ('tv', '1399'))
check('play_target no route', H.play_target(''), ('', ''))
_load_was = H.load
H.load = lambda name, default: ([{'kind': 'movie', 'id': '603', 'label': 'The Matrix'}, {'kind': 'tvch', 'id': 'x'}]
                                if name == 'favourites.json' else HIST[1:])
f = H.Home('bn_home.xml', NOVA, 'Default', '1080i', route='home', args={'y': '1'})
f.onInit()
check('favourites rail: movie favourite with TMDb art', [i.label for i in f.ctls[660].items], [u'\u200fThe Matrix'])
check('because rail from a watched movie', len(f.ctls[690].items), 2)
check('because rail cards carry the kind', f.ctls[690].items[0].getProperty('m'), 'movie')
H.load = _load_was
del st.EVENTS[:]
w.onClick(H.DECK)
check('deck press = remembered route', builtins(), ['RunPlugin(%s)' % HIST[0]['play']])
w.onClick(610)
check('card -> title route', opened[-1], ('title', {'m': 'movie', 'id': '603', 'q': 'The Matrix 1999'}))
del st.EVENTS[:]
menu.sel = 6                    # Movies (second from the right of eight)
w.onClick(H.MENU)
check('menu Movies -> 9.4.9 screen', builtins(), ['ActivateWindow(Videos,plugin://plugin.video.nova/?a=media_root&m=movie,return)'])
w.focus_id = H.MENU
w.onAction(types.SimpleNamespace(getId=lambda: 92))
check('Back closes', w.closed, True)
check('focus remembered', B._FOCUS['home|']['focus'], H.MENU)

H.load = lambda name, default: []
e = H.Home('bn_home.xml', NOVA, 'Default', '1080i', route='home', args={'x': '1'})
e.onInit()
check('empty history: entry focus on the first rail', (e.focus_id, e.ctls[H.MENU].down, e.ctls[610].up), (610, 610, H.MENU))
check('empty history: text', bool(e.props.get('deck.empty')), True)
check('empty history: no "because" placeholders (no rail hides above the focus)', e.ctls[690].items, [])

# ---- 18/12: Kodi reloaded the skin (an add-on update) and showed the open window again with new, empty controls
# (its Python control objects still answer with the old items, so Kodi's own count of the list is what tells)
_info = xbmc.getInfoLabel
SHOWN = {'n': '8'}
xbmc.getInfoLabel = lambda k: SHOWN['n'] if k == 'Container(100).NumItems' else _info(k)
check('a window that kept its controls is not filled again', e.lost_controls(), False)
e.onInit()
check('a normal return leaves it open', (e.reopen, e.closed), (False, False))
SHOWN['n'] = '0'
e.onInit()
check('skin reload: the window closes untouched, to be opened fresh', (e.reopen, e.closing, e.closed), (True, True, True))
SHOWN['n'] = ''
check('no count from Kodi: not taken as a reload', e.lost_controls(), False)
xbmc.getInfoLabel = _info
OPENS = []


class Once(object):
    def __init__(self, *a, **k):
        OPENS.append(a[0])
        self.reopen = len(OPENS) == 1

    def doModal(self):
        pass


B.show(Once, 'bn_home', 'home', {})
check('show() opens a window again after a reload, once', len(OPENS), 2)

# ---- 18/12 shells: the side menu column, rows that go across, the setting
sd = H.Home('bn_home_side.xml', NOVA, 'Default', '1080i', route='home', args={'s': '1'}, shell='side')
sd.onInit()
check('side: empty history focus on the first rail', sd.focus_id, 610)
check('side: the menu column goes left (rtl) to the first rail', sd.ctls[H.MENU].left, 610)
check('side: first rail up stays put', sd.ctls[610].up, 610)
check('side: the menu never links down to a rail', sd.ctls[H.MENU].down != 610, True)
H.load = _load_was
cn = H.Home('bn_home_cinema.xml', NOVA, 'Default', '1080i', route='home', args={'c': '1'}, shell='cinema')
cn.onInit()
check('cinema: resume rows are a rail (reversed rtl)', H.ROWS in cn.RAILS, True)
check('cinema: rows down -> first filled rail', cn.ctls[H.ROWS].down, 610)
check('cinema: cards carry the facts line', cn.ctls[610].items[1].getProperty('facts').startswith(u'\u200f1999'), True)
check('cinema: Play label', cn.props.get('deck.play'), B.s('play'))
H.load = lambda name, default: []

# ---- Title of a series (left-to-right interface)
LANG[0] = 'en'
t = TT.Title('bn_title.xml', NOVA, 'Default', '1080i', route='title', args={'m': 'tv', 'id': '1399'})
t.onInit()
check('xml variant en', B.xml_file('bn_title'), 'bn_title_ltr.xml')
check('play label = next episode', t.ctls[TT.PLAY].label, 'Play S01E04')
check('buttons lead down to seasons', t.ctls[TT.PLAY].down, TT.SEASONS)
check('episodes listed', len(t.ctls[TT.EPISODES].items), 5)
check('next episode selected + marked', (t.ctls[TT.EPISODES].sel, t.ctls[TT.EPISODES].items[3].getProperty('mark')), (3, 'bn_rd_arc.png'))
check('watched episode says so (history S01E03)', t.ctls[TT.EPISODES].items[2].label2, u'2011-05-03 · ✓ ' + B.s('watched'))
check('unwatched episode: air date only', t.ctls[TT.EPISODES].items[0].label2, u'2011-05-01')
check('episode facts: length and rating', TT.episode_facts({'air_date': '2020-01-01', 'runtime': 52, 'vote_average': 8.25}),
      u'2020-01-01 · ' + B.s('minutes', 52) + u' · ★ 8.2')
check('watched_eps reads only that series and season', TT.watched_eps(
    [{'key': 'tv:1399:1:3'}, {'key': 'tv:1399:2:1'}, {'key': 'tv:13:1:5'}, {'key': 'movie:603'}, 'x'], 1399, 1), {3})
del st.EVENTS[:]
t.onClick(TT.PLAY)
a = args_of(builtins()[0])
check('play -> a=play episode', (a['a'], a['m'], a['id'], a['s'], a['e']), ('play', 'episode', '1399', '1', '4'))
t.onClick(TT.LINKS)
check('links -> ladder route', opened[-1], ('ladder', {'m': 'episode', 'id': '1399', 'q': 'Show', 's': '1', 'e': '4'}))
del st.EVENTS[:]
t.ctls[TT.EPISODES].sel = 1
t.onClick(TT.EPISODES)
check('episode press', args_of(builtins()[0])['e'], '2')
t.focus_id = TT.EPISODES
t.onAction(types.SimpleNamespace(getId=lambda: 117))
check('menu key on episode -> its ladder', opened[-1][1]['e'], '2')
del st.EVENTS[:]
t.onClick(TT.FAV)
check('favourite -> fav_add', args_of(builtins()[0])['a'], 'fav_add')

# ---- Title of a movie
m = TT.Title('bn_title.xml', NOVA, 'Default', '1080i', route='title', args={'m': 'movie', 'id': '603'})
m.onInit()
check('movie meta', m.props.get('meta'), u'1999 · 2:16 · Action')
check('movie remembered link marked', m.props.get('mark'), 'bn_rd_dot.png')
check('more like this', len(m.ctls[TT.MORE].items), 2)
del st.EVENTS[:]
m.onClick(TT.PLAY)
check('movie play', args_of(builtins()[0])['q'], 'The Matrix 1999')
check('released film: Play and All links shown', (m.off, m.ctls[TT.PLAY].visible, m.ctls[TT.LINKS].visible), (False, True, True))

# ---- 18/12: certification, cast and director / creators (the web's details)
check('no credits: no people line', m.props.get('people'), '')
DET = dict(MOVIE, credits={'cast': [{'name': 'Keanu Reeves'}, {'name': 'Carrie-Anne Moss'}, {'name': ''}],
                           'crew': [{'job': 'Producer', 'name': 'Joel Silver'}, {'job': 'Director', 'name': 'Lana Wachowski'}]},
           release_dates={'results': [{'iso_3166_1': 'US', 'release_dates': [{'certification': ''}, {'certification': 'R'}]}]})
check('certification falls back to the US one', TT.certification(DET), 'R')
check('Israeli certification first', TT.certification({'content_ratings': {'results': [
    {'iso_3166_1': 'US', 'rating': 'TV-MA'}, {'iso_3166_1': 'IL', 'rating': '16'}]}}), '16')
check('people line (movie)', TT.people_line(DET, 'movie'),
      B.s('cast', 'Keanu Reeves, Carrie-Anne Moss') + u' · ' + B.s('director', 'Lana Wachowski'))
check('people line (series: creators)', TT.people_line({'created_by': [{'name': 'D. Benioff'}]}, 'tv'), B.s('creators', 'D. Benioff'))
_tm = TT.tmdb
TT.tmdb = lambda path, **k: DET
md = TT.Title('bn_title.xml', NOVA, 'Default', '1080i', route='title', args={'m': 'movie', 'id': '603', 'z': '1'})
md.onInit()
check('movie meta starts with the rating', md.props.get('meta'), u'R · 1999 · 2:16 · Action')
check('people shown', md.props.get('people'), B.T(TT.people_line(DET, 'movie')))
TT.tmdb = _tm

# ---- 18/12 (web parity): English plot when TMDb has none in the viewer's language, favourite shows and flips, Trailer
_tmdb_was0, _load_was0 = TT.tmdb, TT.load
TT.path_lang_en = lambda: False
TT.tmdb = lambda path, **k: dict(MOVIE, overview='Neo wakes' if k.get('language') == 'en-US' else '')
FAVS = [{'kind': 'movie', 'id': '607', 'label': 'x'}]
TT.load = lambda name, default: FAVS if name == 'favourites.json' else default
pe = TT.Title('bn_title.xml', NOVA, 'Default', '1080i', route='title', args={'m': 'movie', 'id': '607'})
pe.onInit()
check('plot: the English one when the Hebrew one is empty', pe.props.get('overview'), 'Neo wakes')
check('favourite shown as on', pe.ctls[TT.FAV].label, B.s('fav_on'))
del st.EVENTS[:]
pe.onClick(TT.FAV)
check('favourite on -> fav_rm', args_of(builtins()[0])['a'], 'fav_rm')
del st.EVENTS[:]
pe.onClick(TT.TRAILER)
check('trailer button', (args_of(builtins()[0])['a'], args_of(builtins()[0])['id']), ('trailer', '607'))
TT.tmdb, TT.load = _tmdb_was0, _load_was0

# ---- 11.14.1 (owner: "If the video does not exist anywhere yet, there is no need for a search button.")
# a film not out yet: no Play / All links (hidden), the moves that led there go to the favourite, no search on a press
_tmdb_was = TT.tmdb
TT.tmdb = lambda path, **k: dict(MOVIE, release_date='2099-05-01') if path.startswith('/movie/') else _tmdb_was(path, **k)
ua = TT.Title('bn_title.xml', NOVA, 'Default', '1080i', route='title', args={'m': 'movie', 'id': '605'})
ua.onInit()
check('unreleased film: Play and All links hidden', (ua.off, ua.ctls[TT.PLAY].visible, ua.ctls[TT.LINKS].visible), (True, False, False))
check('unreleased film: the focus on the favourite', ua.focus_id, TT.FAV)
uside = 'right' if ua.rtl else 'left'
check('unreleased film: Back / the rail / the favourite move to the favourite',
      (ua.ctls[B.BACK_BUTTON].down, getattr(ua.ctls[B.BACK_BUTTON], uside), ua.ctls[TT.MORE].up, getattr(ua.ctls[TT.FAV], uside)), (TT.FAV, TT.FAV, TT.FAV, TT.FAV))
del st.EVENTS[:]
n_open = len(opened)
ua.onClick(TT.PLAY)
ua.onClick(TT.LINKS)
check('unreleased film: a stale press searches nothing', (builtins(), len(opened) - n_open), ([], 0))
ua.focus(TT.PLAY)
check('unreleased film: focus never on a hidden button', ua.focus_id, TT.FAV)
check('unreleased film: the page keeps its meta', ua.props.get('meta'), u'2099 · 2:16 · Action')
for d in ('2099', ''):          # a bare year / no date: unknown = out
    TT.tmdb = lambda path, **k: dict(MOVIE, release_date=d) if path.startswith('/movie/') else _tmdb_was(path, **k)
    ud = TT.Title('bn_title.xml', NOVA, 'Default', '1080i', route='title', args={'m': 'movie', 'id': '606'})
    ud.onInit()
    check('film with date %r: Play shown' % d, (ud.off, ud.ctls[TT.PLAY].visible), (False, True))
# a series whose Play target (the next episode) has not aired: hidden; its row's menu key opens no ladder
SEASON3 = {'episodes': [{'episode_number': 1, 'name': 'A', 'air_date': '2011-05-01'}, {'episode_number': 2, 'name': 'B', 'air_date': '2011-05-08'},
                        {'episode_number': 3, 'name': 'C', 'air_date': '2099-05-15'}]}
SHOW3 = dict(SHOW, seasons=[{'season_number': 1, 'episode_count': 3}])
TT.tmdb = lambda path, **k: SEASON3 if '/season/' in path else SHOW3
_load_was = TT.load
TT.load = lambda name, default: [{'key': 'tv:77:1:2', 'pct': 100}]
ub = TT.Title('bn_title.xml', NOVA, 'Default', '1080i', route='title', args={'m': 'tv', 'id': '77'})
ub.onInit()
check('series, next episode not aired: target', ub.target, (1, 3, 'next'))
check('series, next episode not aired: Play / All links hidden, focus on the favourite',
      (ub.off, ub.ctls[TT.PLAY].visible, ub.ctls[TT.LINKS].visible, ub.focus_id), (True, False, False, TT.FAV))
check('series: the not-aired row is marked', ub.ctls[TT.EPISODES].items[2].getProperty('unaired'), '1')
del st.EVENTS[:]
n_open = len(opened)
ub.ctls[TT.EPISODES].sel = 2
ub.focus_id = TT.EPISODES
ub.onAction(types.SimpleNamespace(getId=lambda: 117))
ub.onClick(TT.EPISODES)
check('series: menu key / press on a not-aired row: a note, no ladder, no play',
      (len(opened) - n_open, builtins(), [e[0] for e in st.EVENTS]), (0, [], ['note', 'note']))
del st.EVENTS[:]
ub.ctls[TT.EPISODES].sel = 1
ub.onClick(TT.EPISODES)
check('series: an aired row still plays', args_of(builtins()[0])['e'], '2')
# the same series once the episode is out (a day in the past): shown again, the moves lead to Play
SEASON3['episodes'][2]['air_date'] = '2011-05-15'
uc = TT.Title('bn_title.xml', NOVA, 'Default', '1080i', route='title', args={'m': 'tv', 'id': '77'})
uc.onInit()
check('series, next episode aired: Play shown, Back leads to it', (uc.off, uc.ctls[TT.PLAY].visible, uc.ctls[B.BACK_BUTTON].down), (False, True, TT.PLAY))
TT.tmdb, TT.load = _tmdb_was, _load_was

# ---- Ladder
prov = types.ModuleType('resources.lib.providers')
played = []
prov.telegram_sources = lambda *a, **k: [(('telescope',), [{'label': 'M 1080p 2GB', 'file': 'http://t/1', 'tested': True},
                                                            {'label': 'M 720p', 'file': 'http://t/2', 'tested': False}])]
prov.name_of = lambda p: {'telescope': 'Telegram', 'youtube': 'YouTube'}[p[0]]
prov.search_targets = lambda: [('telescope',), ('youtube',)]
prov.run_search = lambda q, ps, per_timeout=0: [(('youtube',), [{'label': 'M trailer', 'file': 'plugin://yt/1'}])]
prov.exact = lambda found, want, show='': found
prov.title_sources = lambda q, alt='', s=None, e=None, per_timeout=0, year=None, report=None: prov.run_search(q, None)     # 11.1.0 entry point
prov.group_name = lambda kind, p=None: {'tg': 'Telegram', 'youtube': 'YouTube', 'telescope': 'Telegram'}.get(kind, kind)
prov.telegram_on = lambda: True
prov.PROVIDERS, prov.TELESCOPE = [('telescope',), ('youtube',)], 'plugin.video.telescope'
prov.is_on = prov.installed = lambda x: True
prov._split_year = lambda q, y='': (q, y)
prov.group_text = lambda what, kind, n, p=None: '+ %s %s' % (kind, n) if what == 'more' else '- %s' % kind
prov.telegram_cancel = lambda *a, **k: None
prov.play_item = lambda it, meta=None: played.append((it['file'], meta['mediatype'])) or True
prov.why = lambda r: None
ep = types.ModuleType('resources.lib.epmatch')
ep.query_for = lambda q, s, e: '%s S%02dE%02d' % (q, s, e)
sys.modules['resources.lib.providers'], sys.modules['resources.lib.epmatch'] = prov, ep
import resources.lib as RL  # noqa: E402
RL.providers, RL.epmatch = prov, ep
LANG[0] = 'he'
lad = L.Ladder('bn_ladder.xml', NOVA, 'Default', '1080i', route='ladder', args={'m': 'movie', 'id': '603', 'q': 'The Matrix 1999'})
lad.onInit()
rows = lad.ctls[L.ROWS].items
check('ladder rows (+ "Choose several sources" under them)', [r.getProperty('rank') or r.getProperty('ctl') for r in rows], ['1', '2', '3', 'many'])
check('ladder columns row 1', (rows[0].getProperty('quality'), rows[0].getProperty('size'), rows[0].getProperty('state'),
                               rows[0].getProperty('best')), ('1080p', '2.0 GB', 'ready', '1'))
check('ladder search line when done', lad.props.get('line'), u'קישורים שנמצאו: 3')
check('chips (reversed)', [c.label for c in lad.ctls[L.CHIPS].items], [u'‏720p (1)', u'‏1080p (1)', u'הכול (3)'])
lad.ctls[L.ROWS].sel = 0
lad.onClick(L.ROWS)
check('row press -> play_item', played, [('http://t/1', 'movie')])
check('window listens after the start', watch[-1][0], 'http://t/1')
watch[-1][2]('failed')                  # the start stopped before AV start
rows = lad.ctls[L.ROWS].items
check('failed row stays, marked', (len(rows), [r.getProperty('state') for r in rows].count('failed')), (4, 1))
check('failed reason shown (the readiness words)', any(u'לא התחיל לנגן' in r.getProperty('word') for r in rows), True)
check('failed row pressed last: "Played last" (web: the pressed row first)', [r.getProperty('tag') for r in rows if r.getProperty('state') == 'failed'], [u'נוגן לאחרונה'])
lad.picked_file = 'http://t/other'
lad.render()
rows = lad.ctls[L.ROWS].items
check('failed row: tried mark', [r.getProperty('tag') for r in rows if r.getProperty('state') == 'failed'], [u'נוסה ולא עבד'])
lad.ctls[L.CHIPS].sel = 1               # 1080p (feed reversed)
lad.onClick(L.CHIPS)
check('chip filters', len([r for r in lad.ctls[L.ROWS].items if r.getProperty('rank')]), 1)

# 11.15: the link list like the web's - the best card, the search line, the row words, the notes under the list
lad = L.Ladder('bn_ladder.xml', NOVA, 'Default', '1080i', route='ladder', args={'m': 'movie', 'id': '603', 'q': 'The Matrix 1999'})
lad.onInit()
_bare = lambda t: t.replace(u'\u2068', u'').replace(u'\u2069', u'')       # the isolates of each part (web <bdi>)
check('card: best link, its words, Play shown', (lad.props.get('card_small'), _bare(lad.props.get('card_big')), _bare(lad.props.get('card_line')),
                                                 lad.props.get('best_on'), lad.ctls[L.PLAY].label),
      (u'הכי מתאים למכשיר הזה', u'\u200f1080p', u'\u200fמתחיל מיד · 2.0 GB · Telegram', '1', u'נגן'))
check('card: every part isolated (a size or a Latin name keeps its order in a Hebrew line)', lad.props.get('card_line').count(u'\u2068'), 3)
check('card: Play is the first stop until the viewer presses something', lad.focus_id, L.PLAY)
r0 = lad.ctls[L.ROWS].items[0]
check('row words', {k: _bare(r0.getProperty(k)) for k in ('word', 'quality', 'size', 'facts', 'tag', 'hdr')},
      {'word': u'מתחיל מיד', 'quality': '1080p', 'size': '2.0 GB', 'facts': u'\u200fשפה לא ידועה', 'tag': '', 'hdr': ''})
check('row line 2: source · short name (a name of one letter stays whole, web shortName)', _bare(r0.label), u'\u200fTelegram · M 1080p 2GB')
lad.live, lad.done = ['Telegram', 'YouTube', 'Archive'], False
lad.render()
check('search line while searching', _bare(lad.props.get('line')), u'נמצאו 3 · מחפש ב-Telegram, YouTube ועוד 1')
lad.live, lad.done = [], True
lad.onAction(types.SimpleNamespace(getId=lambda: 3))       # a key: the viewer took over
lad.focus_id = L.ROWS
lad.render()
check('after a key the focus is the viewer\'s', lad.focus_id, L.ROWS)
# the sources that did not search / did not answer (title_sources report, TeleScope.hub.skipped)
lad.notes({'youtube': 'timeout', 'archive': 'off', 'ia2': 'nothing', 'mysrc:My list': 'no_title'}, 'Telegram')
lad.render()
check('notes under the list: skips, many, errs', [i.getProperty('ctl') for i in lad.ctls[L.ROWS].items if i.getProperty('ctl')], ['skips', 'many', 'errs'])
check('skip lines', lad.note_lines('skips'), (u'מקורות שלא חיפשו (2)', [u'archive: כבוי בהגדרות המקורות', u'My list: לא רץ לכותר הזה']))
check('error lines', lad.note_lines('errs'), (u'מקורות שלא ענו: 1', [u'YouTube: שגיאה (לא ענה בזמן)']))
check('telegram chats not read', L.source_notes({}, 'Telegram', '3 skipped: flood 1, no_access 2', {})[0],
      [('Telegram', 'src_skip_flood', 1), ('Telegram', 'src_skip_no_access', 2)])
check('telegram off', L.source_notes({}, '', '', {'telescope': 'Telegram'}, 'off')[0], [('Telegram', 'src_skip_off', 1)])
# "Choose several sources": the ticked ones are shown, the choice kept (sources_hidden)
asked = []
xbmcgui.Dialog.multiselect = lambda self, head, names, preselect=None: asked.append((head, names, preselect)) or [0]
i = [x.getProperty('ctl') for x in lad.ctls[L.ROWS].items].index('many')
lad.ctls[L.ROWS].sel = i
lad.onClick(L.ROWS)
check('many: the sources with counts, all ticked', asked[-1], (u'בחירת כמה מקורות', [u'Telegram (2)', u'YouTube (1)'], [0, 1]))
check('many: YouTube hidden, kept', ([r['kind'] for r in lad.rows], st.SETTINGS.get('sources_hidden')), (['tg', 'tg'], '["youtube"]'))
xbmcgui.Dialog.multiselect = lambda self, head, names, preselect=None: []
lad.ctls[L.ROWS].sel = [x.getProperty('ctl') for x in lad.ctls[L.ROWS].items].index('many')
lad.onClick(L.ROWS)
check('many: none ticked = all', (len(lad.rows), st.SETTINGS.get('sources_hidden')), (3, '[]'))
# the resume point: Play says from where, every press goes on from it, "From start" drops it
HIST_R = [{'key': 'movie:603', 'progress': {'t': 3600, 'd': 8000}}]
import resources.lib.common as CM  # noqa: E402
_load_cm, CM.load = CM.load, (lambda name, default: HIST_R if name == 'history.json' else default)
try:
    lad = L.Ladder('bn_ladder.xml', NOVA, 'Default', '1080i', route='ladder', args={'m': 'movie', 'id': '603', 'q': 'The Matrix'})
    lad.onInit()
finally:
    CM.load = _load_cm
check('resume: Play label, From start shown', (lad.ctls[L.PLAY].label, lad.props.get('resume_on'), lad.props.get('from_start')),
      (u'המשך מ-1:00:00', '1', u'מההתחלה'))
del played[:]
metas = []
prov.play_item = lambda it, meta=None: metas.append(dict(meta)) or played.append((it['file'], meta['mediatype'])) or True
lad.onClick(L.PLAY)
check('resume: the press goes on from the point', (played[-1][0], metas[-1].get('resume')), ('http://t/1', 3600))
check('the pressed row: "Opening…", marked "Played last" (no video yet)', (lad.ctls[L.ROWS].items[0].getProperty('word'),
      lad.ctls[L.ROWS].items[0].getProperty('tag')), (u'פותח…', u'נוגן לאחרונה'))
lad.onClick(L.FROM)
check('From start: Play plays from the beginning', (lad.ctls[L.PLAY].label, lad.props.get('resume_on'), lad.resume), (u'נגן', '', 0))
# automatic play (setting sources_auto, off by default): the tested best link after the count
st.SETTINGS['sources_auto'] = 'true'
del played[:]
lad = L.Ladder('bn_ladder.xml', NOVA, 'Default', '1080i', route='ladder', args={'m': 'movie', 'id': '603', 'q': 'The Matrix'})
lad.onInit()
check('auto: the best link starts after the count', (played, lad.props.get('auto'), lad.auto_done), ([('http://t/1', 'movie')], '', True))
del played[:]
st.SETTINGS['sources_auto'] = ''
lad = L.Ladder('bn_ladder.xml', NOVA, 'Default', '1080i', route='ladder', args={'m': 'movie', 'id': '603', 'q': 'The Matrix'})
lad.onInit()
check('auto off (default): nothing starts', played, [])

# ---- K2: search
from resources.lib import bnwin_search as SS, bnwin_strip as ST, bnwin_prompt as P, searchhist, linkrun  # noqa: E402
SS.tmdb = lambda path, **k: {'results': []} if k['query'] == 'zzz' else MOVIES if path == '/search/movie' else {'results': [dict(SHOW, id=1399)]}
searchhist.load = lambda: [{'q': 'matrix', 'ts': 2}, {'q': u'פאודה', 'ts': 1}]
se = SS.Search('bn_search.xml', NOVA, 'Default', '1080i', route='search', args={})
se.onInit()
check('search: focus on the text, history reversed', (se.focus_id, [i.getProperty('q') for i in se.ctls[300].items]), (SS.TEXT, [u'פאודה', 'matrix']))
searchhist.ask = lambda h, d='': 'the matrix'
se.onClick(SS.TEXT)
check('search: both rails, focus on the first', (len(se.ctls[610].items), len(se.ctls[620].items), se.focus_id), (2, 1, 610))
se.onClick(610)
check('search card -> title', opened[-1], ('title', {'m': 'movie', 'id': '603', 'q': 'The Matrix 1999'}))
del st.EVENTS[:]
se.onClick(SS.ALL)
check('all sources -> the 9.4.9 search', builtins(), ['ActivateWindow(Videos,plugin://plugin.video.nova/?a=hub_search&q=the+matrix,return)'])
se.search('zzz')
check('no hits: said, focus on all sources', (bool(se.props['status']), se.focus_id), (True, SS.ALL))
H.load = lambda name, default: HIST
w.ctls[H.MENU].sel = 1
w.onClick(H.MENU)
check('home menu Search -> BN search', opened[-1], ('search', {}))

# ---- K2: player strip
RUN = linkrun.make([{'src': 'telescope', 'src_name': 'Telegram', 'file': 'http://t/%d' % i, 'label': 'M %s 2GB' % q} for i, q in
                    enumerate(('2160p', '1080p', '720p'))], 1, {'tmdb': '603', 'mediatype': 'movie', 'title': 'The Matrix'})
linkrun.load, linkrun.plays_run = (lambda: RUN), (lambda r=None: True)
sp = ST.Strip('bn_strip.xml', NOVA, 'Default', '1080i', route='strip', args={})
sp.onInit()
check('strip: cards, the playing one marked and focused', ([i.getProperty('sel') for i in sp.ctls[400].items], sp.ctls[400].sel, sp.focus_id), (['', '1', ''], 1, 400))
pressed = []
linkrun.switch = lambda i, still=None: pressed.append(i) or i == 2
sp.ctls[400].sel = 2                     # right-to-left: the right end = link 1
sp.onClick(400)
check('strip: a dead link keeps the strip open', (pressed, sp.closed), ([0], False))
sp.ctls[400].sel = 0
sp.onClick(400)
check('strip: a live link closes it', (pressed, sp.closed), ([0, 2], True))
sp.onClick(ST.LINKS)
check('strip: all links', sp.ladder, {'m': 'movie', 'id': '603', 'q': 'The Matrix'})
linkrun.load = lambda: None
ST.Strip.playing_title = staticmethod(lambda: {})
sp = ST.Strip('bn_strip.xml', NOVA, 'Default', '1080i', route='strip', args={})
sp.onInit()
check('strip without links: Back has the focus', (sp.focus_id, bool(sp.props['status'])), (B.BACK_BUTTON, True))

# ---- K2: prompt
R.enabled = lambda: True
WindowXML.doModal = lambda self: (self.onInit(), self.onClick(202))
check('prompt: second button', P.ask('t', 'x', ['a', 'b']), 1)
WindowXML.doModal = lambda self: (self.onInit(), self.onClick(203), self.onAction(types.SimpleNamespace(getId=lambda: 92)))
check('prompt: Back', P.ask('t', 'x', ['a', 'b']), -1)

# ---- 18/12: one BN home window (the skin's Home runs ?a=bn&w=home on every visit; a second one piled up and crashed)
home_opened, home_inner = [], []


def fake_show(cls, xml, route, args):        # doModal: the window is open while this runs; a Home visit comes meanwhile
    home_opened.append(route)
    B.HOME.setProperty(H.ALIVE, '13000')
    n0 = len(builtins())
    H.open_window('bn_home', 'home', {})
    home_inner.extend(builtins()[n0:])


_show = B.show
B.show = fake_show
B.HOME.clearProperty(H.ALIVE)
H.open_window('bn_home', 'home', {})
check('home: opened once, a second call brings it back', (home_opened, home_inner, B.HOME.getProperty(H.ALIVE)),
      (['home'], ['ActivateWindow(13000)'], ''))
B.HOME.setProperty(H.ALIVE, 'p%f' % __import__('time').time())
check('home: while it opens, no second one', (H.live_home(), home_opened), (-1, ['home']))
B.HOME.setProperty(H.ALIVE, 'p1')
check('home: an old opening mark is ignored', H.live_home(), 0)
B.show = _show
B.HOME.clearProperty(H.ALIVE)

if fails:
    print('\n'.join('FAIL ' + f for f in fails).encode('ascii', 'backslashreplace').decode())
    sys.exit(1)
print('BNWIN WINDOWS OK')
