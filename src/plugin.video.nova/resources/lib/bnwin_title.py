# -*- coding: utf-8 -*-
"""V10 K1: BN title page (route ?a=bn&w=title&m=movie|tv&id=<tmdb>) - phase2/21 section 6, PLAN I3.

Controls (bn_title*.xml): 301 Play (the one amber action), 302 All links (opens the ladder route), 303 favourite;
series: 400 seasons (chips, right-to-left), 410 episodes (resume / next marked); movies: 420 "more like this".
Play calls the 9.4.9 entry point unchanged (RunPlugin ?a=play ..., the resolver's own link list); the window stays
open under the video (K0 G1). The page runs no source search in K1 (the pipeline steps own that, K2)."""
try:
    from urllib.parse import urlencode
except ImportError:                     # pragma: no cover
    from urllib import urlencode

from . import bnwin_base as B
from . import bnwin_core as core
from . import bnwin_routes as routes
from . import unaired
from .common import load, tmdb, art, IMG

PLAY, LINKS, FAV, TRAILER = 301, 302, 303, 304
SEASONS, EPISODES, MORE = 400, 410, 420
N = 'plugin://plugin.video.nova/'


def play_url(m, tid, q, s=None, e=None, alt=''):
    kw = [('a', 'play'), ('m', 'movie' if m == 'movie' else 'episode'), ('id', tid), ('q', q)]
    if m != 'movie':
        kw += [('s', s), ('e', e)]
    if alt:
        kw.append(('alt', alt))
    return N + '?' + urlencode(kw)


def path_lang_en():
    from .common import tmdb_lang
    return tmdb_lang().startswith('en')


def watched_eps(history, tid, s):
    """episode numbers of season s that history holds (keys 'tv:<id>:<s>:<e>')"""
    out = set()
    for h in history or []:
        k = (h.get('key') or '').split(':') if isinstance(h, dict) else []
        if len(k) == 4 and k[0] == 'tv' and k[1] == str(tid) and k[2] == str(s) and k[3].isdigit():
            out.add(int(k[3]))
    return out


def episode_facts(ep, seen=False):
    """the line under an episode's name, like the web: air date · length · rating · watched"""
    facts = [ep.get('air_date') or '']
    if ep.get('runtime'):
        facts.append(B.s('minutes', int(ep['runtime'])))
    if ep.get('vote_average'):
        facts.append(u'★ %.1f' % float(ep['vote_average']))
    if seen:
        facts.append(u'✓ ' + B.s('watched'))
    return u' · '.join(x for x in facts if x)


def certification(d, countries=('IL', 'US')):
    """the age rating TMDb keeps for Israel, else the US one ('' when none)"""
    rows = {}
    for r in (d.get('release_dates') or {}).get('results') or []:
        c = next((x.get('certification') for x in r.get('release_dates') or [] if x.get('certification')), '')
        if c:
            rows[r.get('iso_3166_1')] = c
    for r in (d.get('content_ratings') or {}).get('results') or []:
        if r.get('rating'):
            rows[r.get('iso_3166_1')] = r['rating']
    return next((rows[c] for c in countries if rows.get(c)), '')


def people_line(d, m, n=5):
    """'Cast: A, B, C · Director: D' (series: the creators)"""
    credits = d.get('credits') or {}
    cast = [c.get('name') for c in (credits.get('cast') or [])[:n] if c.get('name')]
    if m == 'movie':
        lead = [c.get('name') for c in credits.get('crew') or [] if c.get('job') == 'Director' and c.get('name')][:2]
        key = 'director'
    else:
        lead = [c.get('name') for c in d.get('created_by') or [] if c.get('name')][:2]
        key = 'creators'
    parts = []
    if cast:
        parts.append(B.s('cast', u', '.join(cast)))
    if lead:
        parts.append(B.s(key, u', '.join(lead)))
    return u' · '.join(parts)


class Title(B.BNWindow):
    RAILS = (SEASONS, MORE)
    DEFAULT_FOCUS = PLAY
    off = False                 # 11.14.1: the film / the series' target episode is not out yet (Play and All links hidden)

    def fill(self):
        self.m = 'movie' if self.args.get('m') == 'movie' else 'tv'
        self.tid = self.args.get('id')
        self.d = {}
        self.target = (1, 1, 'first')
        self.setProperty('kind', self.m)
        self.label(PLAY, B.s('play'))
        self.label(LINKS, B.s('links'))
        self.label(FAV, B.s('fav'))
        self.label(TRAILER, B.s('trailer'))
        self.setProperty('name', B.T(self.args.get('q') or ''))
        self.setProperty('more_head', B.s('more_like') if self.m == 'movie' else B.s('seasons'))
        below = MORE if self.m == 'movie' else SEASONS      # the buttons lead down to the part this kind shows
        for cid in (PLAY, LINKS, FAV, TRAILER):
            try:
                self.getControl(cid).controlDown(self.getControl(below))
            except (RuntimeError, TypeError):
                pass
        if self.m == 'movie':
            self.set_rail(MORE, B.placeholders(8))
        else:
            self.set_rail(SEASONS, B.placeholders(6))
            self.set_rail(EPISODES, B.placeholders(6), select_first=False)
        B.run_bg(self.load)

    # --- data
    def load(self):
        path = '/movie/%s' % self.tid if self.m == 'movie' else '/tv/%s' % self.tid
        d = tmdb(path, append_to_response='recommendations,credits,release_dates' if self.m == 'movie'
                 else 'credits,content_ratings')
        self.d = d or {}
        name = d.get('title') or d.get('name') or self.args.get('q') or ''
        self.name = name
        self.alt = d.get('original_title') or d.get('original_name') or ''
        if self.alt == name:
            self.alt = ''
        year = (d.get('release_date') or d.get('first_air_date') or '')[:4]
        self.q = ('%s %s' % (name, year)).strip() if self.m == 'movie' else name
        a = art(d)
        self.setProperty('name', B.T(name))
        self.setProperty('fanart', a.get('fanart', ''))
        self.setProperty('poster', IMG + 'w500' + d['poster_path'] if d.get('poster_path') else '')
        plot = d.get('overview') or ''
        if not plot and not path_lang_en():     # like the web (11.11.0): the English plot when there is none in Hebrew
            try:
                plot = (tmdb(path, language='en-US') or {}).get('overview') or ''
            except Exception:
                plot = ''
        self.setProperty('overview', B.T(plot))
        self.show_fav()
        meta = [certification(d)] + [year]
        if d.get('runtime'):
            meta.append(u'%d:%02d' % (int(d['runtime']) // 60, int(d['runtime']) % 60))
        if d.get('number_of_seasons'):
            meta.append(B.s('seasons') + u' %d' % int(d['number_of_seasons']))
        if d.get('vote_average'):
            meta.append(u'★ %.1f' % float(d['vote_average']))
        meta += [g.get('name') for g in (d.get('genres') or [])[:3] if g.get('name')]
        self.setProperty('meta', B.T(u' · '.join(x for x in meta if x)))
        self.setProperty('people', B.T(people_line(d, self.m)))
        if self.m == 'movie':
            self.set_off(unaired.future(d.get('release_date'), unaired.today())[0])     # 11.14.1: a film not out yet
            self.fill_more(d)
        else:
            self.fill_series(d)

    def fill_more(self, d):
        rows = ((d.get('recommendations') or {}).get('results') or [])[:20]
        items = []
        for it in rows:
            a = art(it)
            if it.get('poster_path'):
                a['poster'] = IMG + 'w342' + it['poster_path']
            items.append(B.item(it.get('title') or it.get('name') or '', art=a,
                                props={'peek': core.peek(it, 'he' if self.rtl else 'en'), 'id': str(it['id']), 'm': 'movie'}))
        self.set_rail(MORE, items, keep=True)
        h = [x for x in load('history.json', []) if isinstance(x, dict) and x.get('key') == 'movie:%s' % self.tid]
        if h:                                         # a verdict already kept on the device (PLAN 2): the remembered link
            self.setProperty('mark', 'bn_rd_dot.png')
            self.setProperty('word', B.T(u'%s · %s' % (B.s('rd_ready'), h[0].get('when') or '')))

    def fill_series(self, d):
        seasons = [(x.get('season_number'), x.get('episode_count') or 0) for x in d.get('seasons') or []
                   if x.get('season_number') is not None]
        self.seasons = [x for x in seasons if x[0] and x[1]] or seasons[:1]
        s, e, why = core.next_episode(load('history.json', []), self.tid, self.seasons)
        self.target = (s, e, why)
        code = core.se_code(s, e)
        self.label(PLAY, B.s('resume_ep' if why == 'resume' else 'play_ep', code))
        if why != 'first':
            self.setProperty('mark', 'bn_rd_dot.png' if why == 'resume' else 'bn_rd_arc.png')
            self.setProperty('word', B.T(B.s('resume_ep' if why == 'resume' else 'next_ep', code)))
        chips = [B.item(B.s('season', sn), props={'s': str(sn)}) for sn, _c in self.seasons]
        self.set_rail(SEASONS, chips)
        idx = next((i for i, (sn, _c) in enumerate(self.seasons) if sn == s), 0)
        try:
            self.getControl(SEASONS).selectItem(core.feed_index(idx, len(chips), self.rtl))
        except (RuntimeError, TypeError):
            pass
        self.fill_episodes(s)

    def fill_episodes(self, s):
        self.season = s
        try:
            season = tmdb('/tv/%s/season/%s' % (self.tid, s)) or {}
        except Exception as e:
            B.log('BN title season: %s' % e)
            season = {}
        ts, te, why = self.target
        rows = []
        # 11.8.1: episodes that have not aired yet: grey by the dimming setting, "(Airs <day>)", a press says so
        from .common import ADDON as _A, ui_lang
        eps = season.get('episodes') or []
        td = unaired.today()
        last = unaired.last_of(getattr(self, 'd', None) or {}, td)
        pairs = [(ep.get('episode_number'), ep.get('air_date')) for ep in eps]
        air = unaired.marks(pairs, td, s, last)
        if ts == s:                     # 11.14.1: the Play target (resume / next / first) by the same rule
            self.set_off(unaired.off_at(pairs, td, s, te, last)[0])
        dim_on, dim_lvl = _A.getSetting('unaired_dim') != 'false', _A.getSetting('unaired_dim_lvl')
        seen = watched_eps(load('history.json', []), self.tid, s)
        for ep, (off, aday) in zip(eps, air):
            n = ep.get('episode_number')
            mark = ''
            if ts == s and te == n and why in ('resume', 'next'):
                mark = 'bn_rd_dot.png' if why == 'resume' else 'bn_rd_arc.png'
            a = art(ep)
            text = u'%s · %s' % (core.se_code(s, n), ep.get('name') or '')
            rows.append(B.item(unaired.label(text, aday, ui_lang(), dim_on, dim_lvl) if off else text,
                               B.T(episode_facts(ep, n in seen)), art={'thumb': a.get('thumb', '')},
                               props={'e': str(n), 'mark': mark, 'unaired': '1' if off else '', 'aday': aday,
                                      'plot': B.T((ep.get('overview') or '')[:200])}))
        self.set_rail(EPISODES, rows, select_first=False)
        if ts == s:
            try:
                self.getControl(EPISODES).selectItem(max(0, te - 1))
            except (RuntimeError, TypeError):
                pass

    # --- 11.14.1 (owner): "If the video does not exist anywhere yet, there is no need for a search button."
    def set_off(self, off):
        """a film, or the series' Play target, that is not out yet: Play (301) and All links (302) are hidden, whatever
        the dimming setting; the page keeps its name, plot, meta and episodes. The moves that led to them (Back 900,
        the rails' Up, the favourite's sideways move) go to the favourite (303) instead, and back when it is out"""
        self.off = bool(off)
        for cid in (PLAY, LINKS):
            try:
                self.getControl(cid).setVisible(not self.off)
            except (RuntimeError, TypeError, AttributeError):
                pass
        side = 'controlRight' if self.rtl else 'controlLeft'        # towards Play (bn_title.xml / bn_title_ltr.xml)
        to = FAV if self.off else PLAY
        for cid, how, dest in ((B.BACK_BUTTON, 'controlDown', to), (B.BACK_BUTTON, side, to), (MORE, 'controlUp', to),
                               (SEASONS, 'controlUp', to), (FAV, side, FAV if self.off else LINKS)):
            try:
                getattr(self.getControl(cid), how)(self.getControl(dest))
            except (RuntimeError, TypeError, AttributeError):
                pass
        if self.off and self.getFocusId() in (PLAY, LINKS):
            self.focus(FAV)

    def focus(self, cid):
        B.BNWindow.focus(self, FAV if self.off and cid in (PLAY, LINKS) else cid)   # 11.14.1: never a hidden button

    def toast_off(self, d, kind='episode'):
        from .common import ui_lang
        import xbmcgui
        xbmcgui.Dialog().notification('BN Stream', unaired.toast(d, ui_lang(), kind), xbmcgui.NOTIFICATION_INFO, 4000)

    # --- favourite (the state is read from favourites.json, the list default.py fav_add / fav_rm keep)
    def fav_kind(self):
        return 'movie' if self.m == 'movie' else 'series'

    def is_fav(self):
        kind = self.fav_kind()
        return any(isinstance(f, dict) and f.get('kind') == kind and str(f.get('id')) == str(self.tid)
                   for f in load('favourites.json', []))

    def show_fav(self, wait=0):
        if wait and B.nap(wait):
            return
        self.label(FAV, B.s('fav_on') if self.is_fav() else B.s('fav'))

    # --- presses
    def click(self, cid):
        if cid in (PLAY, LINKS) and self.off:       # 11.14.1: hidden (a stale touch / mouse press): no search
            return
        if cid == PLAY:
            self.play_target()
        elif cid == LINKS:
            self.open_ladder()
        elif cid == FAV:                                # like the web: one button that shows and flips the state
            kind = self.fav_kind()
            if self.is_fav():
                B.run_url(N + '?' + urlencode([('a', 'fav_rm'), ('kind', kind), ('id', self.tid)]))
            else:
                B.run_url(N + '?' + urlencode([('a', 'fav_add'), ('kind', kind), ('id', self.tid),
                                               ('label', getattr(self, 'name', '') or self.args.get('q') or '')]))
            B.run_bg(self.show_fav, 1.5)
        elif cid == TRAILER:
            d = self.d or {}
            B.run_url(N + '?' + urlencode([('a', 'trailer'), ('kind', 'movie' if self.m == 'movie' else 'tv'),
                                           ('id', self.tid), ('title', getattr(self, 'name', '') or ''),
                                           ('y', (d.get('release_date') or d.get('first_air_date') or '')[:4])]))
        elif cid == SEASONS:
            _i, li = self.picked(SEASONS)
            if li and li.getProperty('s'):
                B.run_bg(self.fill_episodes, int(li.getProperty('s')))
        elif cid == EPISODES:
            _i, li = self.picked(EPISODES)
            if li and li.getProperty('unaired') == '1':       # 11.8.1: not out yet - say so, no search
                self.toast_off(li.getProperty('aday'))
            elif li and li.getProperty('e'):
                B.run_url(play_url('tv', self.tid, getattr(self, 'q', ''), self.season, int(li.getProperty('e')),
                                   getattr(self, 'alt', '')))
        elif cid == MORE:
            _i, li = self.picked(MORE)
            if li and li.getProperty('id'):
                routes.open_route('title', {'m': 'movie', 'id': li.getProperty('id')})

    def menu(self, cid):
        """the menu key on an episode: its ladder"""
        if cid == EPISODES:
            _i, li = self.picked(EPISODES)
            if li and li.getProperty('unaired') == '1':       # 11.14.1: not out yet - its ladder (a search) neither
                self.toast_off(li.getProperty('aday'))
            elif li and li.getProperty('e'):
                self.open_ladder(self.season, int(li.getProperty('e')))

    def play_target(self):
        q = getattr(self, 'q', '') or self.args.get('q') or ''
        if self.m == 'movie':
            B.run_url(play_url('movie', self.tid, q, alt=getattr(self, 'alt', '')))
        else:
            s, e, _why = self.target
            B.run_url(play_url('tv', self.tid, q, s, e, getattr(self, 'alt', '')))

    def open_ladder(self, s=None, e=None):
        q = getattr(self, 'q', '') or self.args.get('q') or ''
        args = {'m': 'movie' if self.m == 'movie' else 'episode', 'id': self.tid, 'q': q}
        if getattr(self, 'alt', ''):
            args['alt'] = self.alt
        if self.m != 'movie':
            ts, te, _w = self.target
            args.update(s=str(s or ts), e=str(e or te))
        routes.open_route('ladder', args)


def open_window(xml_base, route, args):
    B.show(Title, xml_base, route, args)
