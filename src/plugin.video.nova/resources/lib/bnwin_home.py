# -*- coding: utf-8 -*-
"""V10 K1: BN Home (route ?a=bn&w=home) - phase2/21 "Kav", PLAN section 3 I1, I10, I11.

Controls (bn_home*.xml, generated from skins/Default/_tpl/bn_home.xml):
  100 the 6-entry menu (Home, Movies, Series, Live, Search, More) - entries other than Home open the 9.4.9 screens
  201 resume card (Play focused on entry: one press resumes with the remembered link, history 'play')
  210 three more resume rows
  600 grouplist of rails: 610 trending movies, 620 trending series, 630 top rated movies
  Peek line: one label per rail bound to Container(<rail>).ListItem.Property(peek) (no Python per move).
Readiness marks on Home only where a verdict is already kept (PLAN 2): resume cards (history), never per card."""
from . import bnwin_base as B
from . import bnwin_core as core
from . import bnwin_routes as routes
from .common import load, tmdb, art, IMG
import time
import xbmc
import xbmcgui

MENU, DECK, ROWS, RAILS_GROUP = 100, 201, 210, 600
RAIL_IDS = (610, 620, 630)
N = 'plugin://plugin.video.nova/'
# the web's top menu (v10.js NAV) without Smart home: Favourites and Continue watching added 18/12
MENU_ITEMS = [('m_home', ''), ('m_movies', N + '?a=media_root&m=movie'), ('m_series', N + '?a=media_root&m=tv'),
              ('m_favs', N + '?a=favs'), ('m_continue', N + '?a=history'),
              ('m_live', N + '?a=tv_root'), ('m_search', N + '?a=hub_search'), ('m_more', N)]
MENU_TARGET = dict(MENU_ITEMS)
RAILS = [(610, 'r_movies', 'movie', '/trending/movie/week'), (620, 'r_series', 'tv', '/trending/tv/week'),
         (630, 'r_top', 'movie', '/movie/top_rated')]


BN_SKIN = 'skin.bnstream'


def in_bn_app():
    """the BN Stream app (Kodi with the BN skin): this window is its root, Kodi's own screens sit under More"""
    return xbmc.getSkinDir() == BN_SKIN and not xbmc.getCondVisibility('Skin.HasSetting(bn_classic_home)')


ALIVE = 'bn_home_wid'          # Window(home) property: the id of the BN home window that is open now ("p<time>" while it opens)


def live_home():
    """the id of the BN home window that is already open (or about to be), else 0. One home window for the life of the
    app: the skin's Home runs ?a=bn&w=home every time it is shown, and a second modal window on top of the first kept
    both alive (python, threads, art) and crashed small 32-bit streamers after a few visits."""
    v = B.HOME.getProperty(ALIVE)
    if not v:
        return 0
    if v.startswith('p'):
        try:
            return -1 if time.time() - float(v[1:]) < 15 else 0     # opening: never a second one meanwhile
        except ValueError:
            return 0
    try:
        wid = int(v)
        xbmcgui.Window(wid)                         # RuntimeError when that window is gone
        return wid
    except (ValueError, RuntimeError, TypeError):
        B.HOME.clearProperty(ALIVE)
        return 0


def history_deck(n=4):
    """the newest history entries that can be started again (they carry the remembered 'play' route)"""
    return [h for h in load('history.json', []) if isinstance(h, dict) and h.get('play')][:n]


class Home(B.BNWindow):
    RAILS = (MENU,) + RAIL_IDS
    DEFAULT_FOCUS = DECK

    def onInit(self):
        B.HOME.clearProperty('bn_stay')             # the skin's "classic home" entry sets it to keep this window shut
        B.HOME.setProperty(ALIVE, str(xbmcgui.getCurrentWindowId()))
        B.BNWindow.onInit(self)

    def leave(self):
        if in_bn_app():                             # the root of the app: Back offers Exit / Power instead of an empty Kodi home
            xbmc.executebuiltin('ActivateWindow(shutdownmenu)')
            return
        B.BNWindow.leave(self)

    def fill(self):
        menu = [B.item(B.s(k), props={'sel': '1' if i == 0 else '', 'target': t}) for i, (k, t) in enumerate(MENU_ITEMS)]
        self.set_rail(MENU, menu)
        self.setProperty('brand', B.s('brand'))
        self.setProperty('resume_head', B.s('resume'))
        for cid, key, _m, _p in RAILS:
            self.setProperty('rail%d' % cid, B.T(B.s(key)))
            self.set_rail(cid, B.placeholders(8))
        self.fill_deck()
        B.run_bg(self.fill_rails)

    def fill_deck(self):
        deck = history_deck()
        self.deck = deck
        if not deck:
            self.setProperty('deck.empty', B.T(B.s('nothing_resume')))
            self.DEFAULT_FOCUS = RAIL_IDS[0]            # the deck is hidden: the first rail takes the entry focus
            try:                                        # and menu <-> first rail skip the hidden deck
                self.getControl(MENU).controlDown(self.getControl(RAIL_IDS[0]))
                self.getControl(RAIL_IDS[0]).controlUp(self.getControl(MENU))
            except (RuntimeError, TypeError):
                pass
            return
        h = deck[0]
        self.setProperty('deck.title', B.T(h.get('label') or ''))
        self.setProperty('deck.art', h.get('fanart') or h.get('thumb') or '')
        self.setProperty('deck.when', B.T(h.get('when') or ''))
        self.setProperty('deck.mark', 'bn_rd_dot.png')                # the remembered link already played here
        self.setProperty('deck.word', B.s('rd_ready'))
        if h.get('pct'):
            self.setProperty('deck.pct', str(int(float(h['pct']))))
        rows = [B.item(x.get('label') or '', x.get('when') or '', art={'thumb': x.get('thumb') or x.get('fanart') or ''},
                       props={'play': x.get('play') or ''}) for x in deck[1:4]]
        self.set_rail(ROWS, rows)

    def fill_rails(self):
        for cid, _key, m, path in RAILS:
            if self.closing:
                return
            try:
                rows = [it for it in tmdb(path).get('results', []) if it.get('id')][:20]
            except Exception as e:
                B.log('BN home rail %s: %s' % (path, e))
                rows = []
            items = []
            for it in rows:
                a = art(it)
                if it.get('poster_path'):
                    a['poster'] = IMG + 'w342' + it['poster_path']
                items.append(B.item(it.get('title') or it.get('name') or '', art=a,
                                    props={'peek': core.peek(it, 'he' if self.rtl else 'en'), 'id': str(it['id']),
                                           'm': m, 'q': ('%s %s' % (it.get('title') or it.get('name') or '',
                                                                    (it.get('release_date') or it.get('first_air_date') or '')[:4])).strip()}))
            self.set_rail(cid, items, keep=True)
        if not self.closing and self.getFocusId() in RAIL_IDS + (0,):
            fid = self.getFocusId()
            if fid == 0 or not self.data.get(fid):      # nothing came (offline): the focus never sits on an empty rail
                filled = [c for c in RAIL_IDS if self.data.get(c)]
                self.focus(filled[0] if filled else MENU)

    def click(self, cid):
        if cid == MENU:
            _i, li = self.picked(MENU)
            target = li.getProperty('target') if li else ''
            if target == MENU_TARGET['m_more'] and in_bn_app():
                xbmc.executebuiltin('ActivateWindow(1150)')     # the skin's More: TeleNova menu and Kodi's screens
                return
            if target == MENU_TARGET['m_search']:              # K2: the BN search (its "all sources" is the 9.4.9 screen)
                routes.open_route('search')
                return
            if target:
                B.open_listing(target)
            return
        if cid == DECK and getattr(self, 'deck', None):
            B.run_url(self.deck[0].get('play'))
            return
        if cid == ROWS:
            _i, li = self.picked(ROWS)
            if li:
                B.run_url(li.getProperty('play'))
            return
        if cid in RAIL_IDS:
            _i, li = self.picked(cid)
            if li and li.getProperty('id'):
                routes.open_route('title', {'m': li.getProperty('m'), 'id': li.getProperty('id'), 'q': li.getProperty('q')})


    def menu(self, cid):
        """the menu key on a poster: straight to the links of a film, the page of a series"""
        if cid in RAIL_IDS:
            _i, li = self.picked(cid)
            if li and li.getProperty('id') and li.getProperty('m') == 'movie':
                routes.open_route('ladder', {'m': 'movie', 'id': li.getProperty('id'), 'q': li.getProperty('q')})
                return
        if cid in RAIL_IDS + (ROWS, DECK):
            self.click(cid)


def open_window(xml_base, route, args):
    wid = live_home()
    if wid:
        if wid > 0:                                 # brought back, not opened again
            xbmc.executebuiltin('ActivateWindow(%d)' % wid)
        return
    B.HOME.setProperty(ALIVE, 'p%f' % time.time())
    try:
        B.show(Home, xml_base, route, args)
    finally:
        B.HOME.clearProperty(ALIVE)
