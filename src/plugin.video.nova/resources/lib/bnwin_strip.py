# -*- coding: utf-8 -*-
"""V10 K2: the player strip (route ?a=bn&w=strip) - PLAN I6: switch source inside the player. The film goes on behind it.

The rows are those of the list the film was started from (linkrun.load); a press starts the row at the current second
(linkrun.switch: the link must answer first, else the film just goes on and the card is marked).
Opened by "Switch source" in the player's settings menu (remote, touch, mouse) and Ctrl+L.
Controls: 400 cards, 120 all links (the ladder), 900 Back."""
from . import bnwin_base as B
from . import bnwin_core as core
from . import bnwin_routes as routes
from . import linkrun

CARDS, LINKS = 400, 120
QLABEL = {'2160': u'4K', '1080': u'1080p', '720': u'720p', '480': u'SD', '': u'-'}


class Strip(B.BNDialog):
    RAILS = (CARDS,)
    DEFAULT_FOCUS = CARDS

    def fill(self):
        self.run, self.busy, self.ladder = linkrun.load(), False, None
        if self.run and not linkrun.plays_run(self.run):
            self.run = None
        self.setProperty('head', linkrun.text('switch'))
        self.label(LINKS, B.s('links'))
        meta = (self.run or {}).get('meta') or {}
        if self.run:
            ep = meta.get('mediatype') not in (None, '', 'movie')
            self.target = {'m': 'episode' if ep else 'movie', 'id': str(meta.get('tmdb') or ''),
                           'q': (meta.get('show') if ep else '') or meta.get('title') or ''}
            if ep:
                self.target.update(s=str(meta.get('season') or ''), e=str(meta.get('episode') or ''))
        else:
            self.target = self.playing_title()
        if not routes.valid('ladder', self.target):
            self.target = None
        self.setProperty('links', '1' if self.target else '')
        if self.run:
            self.draw(first=True)
        else:
            self.setProperty('status', B.T(linkrun.text('none')))
            self.DEFAULT_FOCUS = LINKS if self.target else B.BACK_BUTTON

    @staticmethod
    def playing_title():
        from .kodi19 import uid
        from .player_menus import _pl
        try:
            tag = _pl().getVideoInfoTag()
            s, e = tag.getSeason(), tag.getEpisode()
            out = {'m': 'episode' if e > 0 else 'movie', 'id': str(uid(tag) or ''), 'q': tag.getTVShowTitle() or tag.getTitle() or ''}
            if e > 0:
                out.update(s=str(s), e=str(e))
            return out
        except RuntimeError:
            return {}

    def draw(self, first=False):
        items = []
        for i, r in enumerate(self.run['rows']):
            text = u'%s %s' % (r.get('label') or '', r.get('plot') or '')
            now = i == self.run['at']
            if now:
                state = 'ready'
            elif i in self.run['bad'] or r.get('blocked'):
                state = 'failed'
            elif r.get('src') != 'telescope':
                state = 'unknown'
            else:
                state = 'checking' if r.get('tested') is False else 'ready'
            audio = core.audio_of(text)
            facts = [core.size_text(core.size_of(text)), B.s('a_' + audio) if audio else '', B.s('rd_failed') if state == 'failed' else '']
            items.append(B.item(r.get('label') or '', props={
                'quality': QLABEL[core.quality_of(text)], 'state': state, 'sel': '1' if now else '',
                'facts': B.T(u' · '.join(x for x in facts if x)),
                'source': B.T(linkrun.text('now') if now else r.get('src_name') or '')}))
        self.set_rail(CARDS, items, select_first=not first, keep=not first)
        if first:
            try:
                self.getControl(CARDS).selectItem(core.feed_index(self.run['at'], len(items), self.rtl))
            except (RuntimeError, TypeError):
                pass
        self.setProperty('status', B.s('found', len(items)))

    def restore_focus(self):            # always the link that plays, never the place of an earlier film
        self.focus(self.DEFAULT_FOCUS)

    def click(self, cid):
        if cid == LINKS and self.target:
            self.ladder = self.target
            self.leave()
        elif cid == CARDS and self.run and not self.busy:
            i, li = self.picked(CARDS)
            if li:
                self.busy = True
                self.setProperty('status', B.s('starting'))
                B.run_bg(self.change, i)

    def change(self, i):
        try:
            if linkrun.switch(i, lambda: not self.closing):
                if not self.closing:
                    self.leave()
                return
            self.run = linkrun.load() or self.run
            if not self.closing:
                self.draw()
        finally:
            self.busy = False


def open_window(xml_base, route, args):
    w = Strip(B.xml_file(xml_base), B.ADDON_PATH, 'Default', '1080i', route=route, args=args)
    w.doModal()
    ladder = w.ladder
    del w
    if ladder:
        routes.open_route('ladder', ladder)
