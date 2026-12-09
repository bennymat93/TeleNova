# -*- coding: utf-8 -*-
"""V10 K2: BN search (route ?a=bn&w=search[&q=<text>]): the text, the recent searches, one rail of movies and one of series.

A card opens its title page. "All sources" is the 9.4.9 search of every source for the same text and "Image / AI" its
picker of search kinds, so nothing the old screen can do is lost. The keyboard is searchhist.ask (history +
completions; the text goes into the synced history).
Controls: 110 text, 120 all sources, 130 image / AI, 300 recent searches, 610 movies, 620 series, 900 Back."""
from . import bnwin_base as B
from . import bnwin_core as core
from . import bnwin_routes as routes
from .common import tmdb, tmdb_lang, art, IMG

TEXT, ALL, WAYS, RECENT = 110, 120, 130, 300
RAIL_IDS = (610, 620)
KINDS = ((610, 'm_movies', 'movie'), (620, 'm_series', 'tv'))
HUB = 'plugin://plugin.video.nova/?a=hub_search'


class Search(B.BNWindow):
    RAILS = (RECENT,) + RAIL_IDS
    DEFAULT_FOCUS = TEXT

    def fill(self):
        self.q, self.gen = '', 0
        self.label(ALL, B.s('all_sources'))
        self.label(WAYS, B.s('more_ways'))
        for cid, key, _m in KINDS:
            self.setProperty('rail%d' % cid, B.s(key))
        self.fill_recent()
        self.search(self.args.get('q') or '')

    def fill_recent(self):
        from . import searchhist
        self.set_rail(RECENT, [B.item(q, props={'q': q}) for q in searchhist.match(searchhist.load(), '', 8)])

    def search(self, q):
        self.q = q
        self.gen += 1
        self.label(TEXT, q or B.s('k_search'))
        self.setProperty('status', '')
        self.setProperty('hits', '1' if q else '')
        for cid in RAIL_IDS:
            self.set_rail(cid, B.placeholders(7) if q else [])
        if q:
            B.run_bg(self.work, q, self.gen)

    def work(self, q, gen):
        total = 0
        for cid, _key, m in KINDS:
            try:
                rows = tmdb('/search/' + m, query=q, language=tmdb_lang(), include_adult='false').get('results') or []
            except Exception as e:
                B.log('BN search %s: %s' % (m, type(e).__name__))
                rows = []
            if gen != self.gen or self.closing:         # a newer text was typed
                return
            items = []
            for it in [r for r in rows if r.get('id')][:20]:
                a = art(it)
                if it.get('poster_path'):
                    a['poster'] = IMG + 'w342' + it['poster_path']
                name = it.get('title') or it.get('name') or ''
                year = (it.get('release_date') or it.get('first_air_date') or '')[:4]
                items.append(B.item(name, art=a, props={'peek': core.peek(it, 'he' if self.rtl else 'en'), 'id': str(it['id']),
                                                        'm': m, 'q': ('%s %s' % (name, year)).strip()}))
            first = items and not total
            total += len(items)
            self.set_rail(cid, items, keep=True)
            if first and self.getFocusId() in (TEXT, RECENT):
                self.focus(cid)                         # the first rail with a hit takes the focus, once
        self.setProperty('status', '' if total else B.T(B.s('no_hits')))
        if not total:
            self.focus(ALL)

    def click(self, cid):
        if cid == TEXT:
            from . import searchhist
            q = searchhist.ask(B.s('k_search'), self.q)
            if q:
                self.fill_recent()
                self.search(q)
        elif cid == ALL:
            from urllib.parse import quote_plus
            B.open_listing(HUB + ('&q=' + quote_plus(self.q) if self.q else ''))
        elif cid == WAYS:
            B.open_listing(HUB)
        elif cid == RECENT:
            _i, li = self.picked(RECENT)
            if li and li.getProperty('q'):
                self.search(li.getProperty('q'))
        elif cid in RAIL_IDS:
            _i, li = self.picked(cid)
            if li and li.getProperty('id'):
                routes.open_route('title', {k: li.getProperty(k) for k in ('m', 'id', 'q')})

    def menu(self, cid):
        """the menu key: a film -> its links; a recent search -> taken off the list"""
        _i, li = self.picked(cid) if cid in self.RAILS else (-1, None)
        if not li:
            return
        if cid == RECENT:
            from . import searchhist
            searchhist.forget(li.getProperty('q'))
            self.fill_recent()
            if not self.data.get(RECENT):
                self.focus(TEXT)
        elif li.getProperty('id') and li.getProperty('m') == 'movie':
            routes.open_route('ladder', {k: li.getProperty(k) for k in ('m', 'id', 'q')})
        else:
            self.click(cid)


def open_window(xml_base, route, args):
    B.show(Search, xml_base, route, args)
