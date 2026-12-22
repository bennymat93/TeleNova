# -*- coding: utf-8 -*-
"""V10 K1: BN Home (route ?a=bn&w=home) - phase2/21 "Kav", PLAN section 3 I1, I10, I11.

Controls (bn_home*.xml, generated from skins/Default/_tpl/bn_home.xml):
  100 the 6-entry menu (Home, Movies, Series, Live, Search, More) - entries other than Home open the 9.4.9 screens
  201 resume card (Play focused on entry: one press resumes with the remembered link, history 'play')
  210 three more resume rows
  600 grouplist of rails in the web's home order (shell_core HOME_ROWS): 685 Continue watching that I marked (11.15,
      web app.js marksRow: the marks of marks.py, under the deck), 690 because you watched, 610 trending movies,
      620 trending series, 640 Israeli movies, 650 Israeli series, 660 favourites, 670 popular, 680 family,
      630 top rated movies. A rail that stays empty hides, and up / down skip it.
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
MARKED = 685
RAIL_IDS = (MARKED, 690, 610, 620, 640, 650, 660, 670, 680, 630)     # top to bottom
N = 'plugin://plugin.video.nova/'
# the web's top menu (v10.js NAV) without Smart home: Favourites and Continue watching added 18/12
MENU_ITEMS = [('m_home', ''), ('m_movies', N + '?a=media_root&m=movie'), ('m_series', N + '?a=media_root&m=tv'),
              ('m_favs', N + '?a=favs'), ('m_continue', N + '?a=continue'),     # 11.15: the web's #/continue (marks)
              ('m_live', N + '?a=tv_root'), ('m_search', N + '?a=hub_search'), ('m_more', N)]
MENU_TARGET = dict(MENU_ITEMS)
# (control, title key, kind, TMDb path or 'because' / 'favs', TMDb params)
RAILS = [(690, 'r_because', '', 'because', {}),
         (610, 'r_movies', 'movie', '/trending/movie/week', {}),
         (620, 'r_series', 'tv', '/trending/tv/week', {}),
         (640, 'r_il_movies', 'movie', '/discover/movie', {'with_original_language': 'he', 'sort_by': 'popularity.desc'}),
         (650, 'r_il_series', 'tv', '/discover/tv', {'with_original_language': 'he', 'sort_by': 'popularity.desc'}),
         (660, 'r_favs', '', 'favs', {}),
         (670, 'r_popular', 'movie', '/movie/popular', {}),
         (680, 'r_family', 'movie', '/discover/movie', {'with_genres': '10751', 'sort_by': 'popularity.desc'}),
         (630, 'r_top', 'movie', '/movie/top_rated', {})]


def play_target(play):
    """(kind, TMDb id) of a history 'play' route, ('', '') when it names none"""
    try:
        from urllib.parse import parse_qsl
        q = dict(parse_qsl((play or '').split('?', 1)[1]))
    except (IndexError, ValueError):
        return '', ''
    m = q.get('m') or q.get('mediatype') or ''
    tid = q.get('id') or q.get('tmdb_id') or ''
    m = 'tv' if m in ('tv', 'episode', 'show', 'series') else ('movie' if m == 'movie' else '')
    return (m, tid) if m and str(tid).isdigit() else ('', '')


def because_source():
    """the newest watched title with a TMDb id: (kind, id, label) or None"""
    for h in load('history.json', []):
        if isinstance(h, dict):
            m, tid = play_target(h.get('play'))
            if tid:
                return m, tid, h.get('label') or ''
    return None


def rail_rows(source, m, params):
    """[(kind, TMDb result)] for one rail"""
    if source == 'because':
        b = because_source()
        if not b:
            return []
        res = tmdb('/%s/%s/recommendations' % (b[0], b[1])).get('results', [])
        return [(b[0], it) for it in res if it.get('id')][:20]
    if source == 'favs':
        out = []
        for f in load('favourites.json', [])[:20]:
            if not isinstance(f, dict) or f.get('kind') not in ('movie', 'series') or not str(f.get('id', '')).isdigit():
                continue
            k = 'movie' if f['kind'] == 'movie' else 'tv'
            try:
                it = tmdb('/%s/%s' % (k, f['id']))
            except Exception:
                it = {'id': int(f['id']), 'title': f.get('label') or ''}
            it = dict(it)
            it.setdefault('id', int(f['id']))
            out.append((k, it))
        return out
    return [(m, it) for it in tmdb(source, **params).get('results', []) if it.get('id')][:20]


def marked_rows(n=20):
    """11.15 (web app.js marksFill): the Continue watching items of the active user, newest first, each at its locked
    place (the lock, else its last stop) -> [(item, place seconds, length seconds)]"""
    from . import markkodi, marks
    out = []
    for it in marks.items(markkodi.read())[:n]:
        lock = it.get('lock') if marks.num(it.get('lock')) > 0 else marks.num(it.get('t'))
        out.append((it, marks.num(lock), marks.num(it.get('d'))))
    return out


BN_SKIN = 'skin.bnstream'


def in_bn_app():
    """the BN Stream app (Kodi with the BN skin): this window is its root, Kodi's own screens sit under More"""
    return xbmc.getSkinDir() == BN_SKIN and not xbmc.getCondVisibility('Skin.HasSetting(bn_classic_home)')


RESHELL = 'bn_home_reshell'     # set by a home window that closed itself to come back in another shell
ALIVE = 'bn_home_wid'
MARKS_REV = 'bn_marks_rev'     # markkodi.REV: changed at every write of Continue watching          # Window(home) property: the id of the BN home window that is open now ("p<time>" while it opens)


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

    def __init__(self, *a, **kw):
        B.BNWindow.__init__(self, *a, **kw)
        if self.shell in core.SHELL_ROWS_ACROSS:
            self.RAILS = self.RAILS + (ROWS,)

    def onInit(self):
        B.HOME.clearProperty('bn_stay')             # the skin's "classic home" entry sets it to keep this window shut
        if self.ready and B.shell() != self.shell:  # 18/12: another shell was picked while this window stayed open:
            B.HOME.setProperty(RESHELL, '1')        # open_window opens home again with the new shell's XML
            self.closing = True
            self.close()
            return
        B.HOME.setProperty(ALIVE, str(xbmcgui.getCurrentWindowId()))
        again = self.ready
        B.BNWindow.onInit(self)
        if again and not self.closing and B.HOME.getProperty(MARKS_REV) != getattr(self, 'marks_rev', ''):
            self.fill_marked()                      # 11.15: a mark / stop / end while this window stayed open
            self.link_rails()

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
        b = because_source()
        for cid, key, _m, _p, _q in RAILS:
            title = B.s(key, b[2]) if cid == 690 and b else B.s(key)
            self.setProperty('rail%d' % cid, B.T(title))
            # 18/12: no watched title, no "because" rail: no placeholders there either. A placeholder rail that empties
            # later hides above the focused one and leaves the rail list scrolled past its first rail (seen in the shells)
            self.set_rail(cid, [] if cid == 690 and not b else B.placeholders(8))
        self.setProperty('rail%d' % MARKED, B.T(B.s('home_marked')))
        self.fill_marked()
        self.fill_deck()
        B.run_bg(self.fill_rails)

    def fill_marked(self):
        """11.15: the rail of Continue watching that I marked (web marksRow); none when it is empty"""
        self.marks_rev = B.HOME.getProperty(MARKS_REV)
        try:
            rows = marked_rows()
        except Exception as e:
            B.log('BN home marks: %s' % e)
            rows = []
        from . import marks
        self.marked = [r[0] for r in rows]
        items = []
        for it, lock, d in rows:
            ent = it.get('entry') if isinstance(it.get('entry'), dict) else {}
            pic = it.get('poster') or ent.get('thumb') or ''
            sub = ' · '.join(x for x in (it.get('sub') or '', marks.ltr(marks.clock(lock) + (' / ' + marks.clock(d) if d else ''))) if x)
            items.append(B.item(it.get('title') or it.get('key') or '',
                                art={'poster': pic, 'thumb': pic, 'landscape': ent.get('fanart') or pic},
                                props={'peek': B.T(sub), 'mk': str(it.get('key') or ''),
                                       'pct': str(int(min(100, lock * 100.0 / d))) if d else '2'}))
        self.set_rail(MARKED, items, keep=True)

    def fill_deck(self):
        deck = history_deck()
        self.deck = deck
        if not deck:
            self.setProperty('deck.empty', B.T(B.s('nothing_resume')))
            # the deck is hidden: the first rail takes the entry focus. "Because you watched" needs a watched title
            # with a route too, so with no deck it stays empty and trending movies is the first rail
            first = MARKED if self.data.get(MARKED) else 610
            self.DEFAULT_FOCUS = first
            if not self.side_menu():
                try:                                    # and menu <-> first rail skip the hidden deck
                    self.getControl(MENU).controlDown(self.getControl(first))
                    self.getControl(first).controlUp(self.getControl(MENU))
                except (RuntimeError, TypeError):
                    pass
            return
        h = deck[0]
        self.setProperty('deck.title', B.T(h.get('label') or ''))
        self.setProperty('deck.art', h.get('fanart') or h.get('thumb') or '')
        self.setProperty('deck.when', B.T(h.get('when') or ''))
        self.setProperty('deck.mark', 'bn_rd_dot.png')                # the remembered link already played here
        self.setProperty('deck.word', B.s('rd_ready'))
        self.setProperty('deck.play', B.s('play'))                    # the Play button of the shells that have one
        if h.get('pct'):
            self.setProperty('deck.pct', str(int(float(h['pct']))))
        rows = [B.item(x.get('label') or '', x.get('when') or '', art={'thumb': x.get('thumb') or x.get('fanart') or ''},
                       props={'play': x.get('play') or ''}) for x in deck[1:4]]
        self.set_rail(ROWS, rows)

    def fill_rails(self):
        for cid, _key, m, source, params in RAILS:
            if self.closing:
                return
            try:
                rows = rail_rows(source, m, params)
            except Exception as e:
                B.log('BN home rail %s: %s' % (source, e))
                rows = []
            items = []
            for k, it in rows:
                a = art(it)
                if it.get('poster_path'):
                    a['poster'] = IMG + 'w342' + it['poster_path']
                if it.get('backdrop_path'):             # the wide cards of the big-screen shell (smaller than fanart)
                    a['landscape'] = IMG + 'w780' + it['backdrop_path']
                name = it.get('title') or it.get('name') or ''
                year = (it.get('release_date') or it.get('first_air_date') or '')[:4]
                items.append(B.item(name, art=a,
                                    props={'peek': core.peek(it, 'he' if self.rtl else 'en'), 'id': str(it['id']),
                                           'm': k, 'q': ('%s %s' % (name, year)).strip(),
                                           'plot': B.T(it.get('overview') or ''),
                                           'facts': core.facts(it, 'he' if self.rtl else 'en')}))
            self.set_rail(cid, items, keep=True)
        if self.closing:
            return
        self.link_rails()
        if self.getFocusId() in RAIL_IDS + (0,):
            fid = self.getFocusId()
            if fid == 0 or not self.data.get(fid):      # nothing came (offline): the focus never sits on an empty rail
                filled = [c for c in RAIL_IDS if self.data.get(c)]
                self.focus(filled[0] if filled else MENU)

    def side_menu(self):
        """the menu is a column at the side (shell 'side'): it never links up / down to the rails"""
        return core.SHELL_MENU.get(self.shell) == 'side'

    def link_rails(self):
        """up / down between the rails that have posters (an empty rail is hidden and skipped)"""
        filled = [c for c in RAIL_IDS if self.data.get(c)]
        above = DECK if getattr(self, 'deck', None) else MENU
        if above == MENU:
            self.DEFAULT_FOCUS = filled[0] if filled else MENU
            if self.side_menu() and filled:         # nothing above the first rail in that shell: Up stays put
                above = filled[0]
        if self.side_menu():                        # the column's "towards the content" key: the deck, else the 1st rail
            try:
                menu, target = self.getControl(MENU), self.getControl(above if above == DECK else (filled or [MENU])[0])
                (menu.controlLeft if self.rtl else menu.controlRight)(target)
            except (RuntimeError, TypeError):
                pass
        try:
            if filled and above != filled[0]:
                self.getControl(above).controlDown(self.getControl(filled[0]))
                if above == DECK:                       # the resume rows beside the deck go down to the same rail
                    self.getControl(ROWS).controlDown(self.getControl(filled[0]))
            for i, c in enumerate(filled):
                ctl = self.getControl(c)
                ctl.controlUp(self.getControl(filled[i - 1] if i else above))
                ctl.controlDown(self.getControl(filled[i + 1] if i + 1 < len(filled) else c))
        except (RuntimeError, TypeError) as e:
            B.log('BN home rails: %s' % e)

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
        if cid == MARKED:                           # 11.15: marks.js reopen: the link list, starting at the lock
            i, _li = self.picked(MARKED)
            its = getattr(self, 'marked', [])
            if 0 <= i < len(its):
                from . import markkodi
                markkodi.open_rec(its[i])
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
    try:
        while True:
            B.HOME.setProperty(ALIVE, 'p%f' % time.time())
            B.HOME.clearProperty(RESHELL)
            B.show(Home, xml_base, route, args)
            if not B.HOME.getProperty(RESHELL) or B.monitor().abortRequested():
                break
    finally:
        B.HOME.clearProperty(ALIVE)
        B.HOME.clearProperty(RESHELL)
