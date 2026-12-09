# -*- coding: utf-8 -*-
"""V10 K1: BN link ladder (route ?a=bn&w=ladder&m=movie|episode&id=<tmdb>&q=<name>[&s=&e=&alt=]) - PLAN I4, I5.

One ranked list with fixed columns (rank, readiness shape + word, quality, size, audio, source, file), filter chips
with counts, the kav under the recommended row. The links come from the 9.4.9 entry points, unchanged:
providers.telegram_sources (TeleScope, matched by TMDb id) and providers.run_search + exact for the other sources;
a press plays the row the way providers._pick does (telegram_cancel, why / folder / play_item / PlayMedia).
A row whose start stops before AV start stays in the list, marked failed with its reason (K0 G4). Starting the
next row by itself, the probe-first rule and mid-film failover are linkrun.py (K2, flags novatile / midfail; without
them the window asks before it tries the next row).
Controls (bn_ladder*.xml): 300 chips, 400 rows, labels by window property: head, sub, status."""
import time

from . import bnwin_base as B
from . import bnwin_core as core
from .common import log

CHIPS, ROWS = 300, 400
QLABEL = {'2160': u'4K', '1080': u'1080p', '720': u'720p', '480': u'SD', '': u''}


class Ladder(B.BNWindow):
    RAILS = (CHIPS,)
    DEFAULT_FOCUS = ROWS

    def fill(self):
        self.rows, self.chip, self.done = [], 'all', False
        a = self.args
        self.m = 'movie' if a.get('m') == 'movie' else 'episode'
        self.s, self.e = a.get('s'), a.get('e')
        sub = core.se_code(self.s, self.e) if self.m != 'movie' else ''
        self.setProperty('head', B.T(a.get('q') or ''))
        self.setProperty('sub', B.T(sub))
        self.setProperty('status', B.s('searching'))
        self.setProperty('busy', '1')
        for k in ('rank', 'ready', 'quality', 'size', 'audio', 'source', 'file'):
            self.setProperty('col_' + k, B.s('col_' + k))
        self.set_rail(ROWS, B.placeholders(7), select_first=False)
        B.run_bg(self.search)

    # --- the links (existing entry points)
    def search(self):
        from . import providers
        a = self.args
        tid, q, alt = a.get('id'), a.get('q') or '', a.get('alt') or ''
        s, e = (int(self.s), int(self.e)) if self.m != 'movie' else (None, None)
        groups = {}
        t0 = time.time()

        def tg():
            try:
                for p, items in providers.telegram_sources(self.m, tid, s, e, q, partial=True):
                    groups[0] = (p[0], providers.name_of(p), items)
            except Exception as ex:
                log('BN ladder telegram: %s' % ex)

        def other():
            try:
                from . import epmatch
                others = [p for p in providers.search_targets() if p[0] != 'telescope']
                want = (s, e) if s is not None else (None, None)
                query = epmatch.query_for(q, s, e) if s is not None else q
                found = providers.exact(providers.run_search(query, others, per_timeout=7), want, q if s is not None else '')
                if not found and alt and alt.lower() != q.lower():
                    aq = epmatch.query_for(alt, s, e) if s is not None else alt
                    found = providers.exact(providers.run_search(aq, others, per_timeout=5), want, alt if s is not None else '')
                for i, (p, items) in enumerate(found or []):
                    groups[1 + i] = (p[0], providers.name_of(p), items)
            except Exception as ex:
                log('BN ladder other sources: %s' % ex)

        ths = [B.run_bg(tg), B.run_bg(other)]
        shown = -1
        while any(t.is_alive() for t in ths):
            if B.nap(0.3) or self.closing:
                providers.telegram_cancel()
                return
            n = sum(len(g[2] or []) for g in groups.values())
            if n != shown:
                shown = n
                self.show_rows(groups)
        self.done = True
        self.setProperty('busy', '')
        self.show_rows(groups)
        log('BN ladder: %d rows in %.1fs' % (len(self.rows), time.time() - t0))

    def show_rows(self, groups):
        self.rows = core.ladder_rows([groups[k] for k in sorted(groups)])
        self.render()

    # --- drawing
    def render(self):
        rows = core.filter_rows(self.rows, self.chip)
        if self.rows:
            self.setProperty('status', B.s('found', len(self.rows)) + ('' if self.done else u' · ' + B.s('searching')))
        elif self.done:
            self.setProperty('status', B.s('none'))
        chips = []
        for c, k in core.chip_counts(self.rows):
            name = B.s('c_all') if c == 'all' else (B.s('c_dub') if c == 'dub' else QLABEL[c])
            chips.append(B.item(u'%s (%d)' % (name, k), props={'chip': c, 'sel': '1' if c == self.chip else ''}))
        view = [c for c, _k in core.chip_counts(self.rows)]
        if self.getFocusId() == CHIPS:                      # the viewer walks on the chips: stay on that one
            _i, li = self.picked(CHIPS)
            at = li.getProperty('chip') if li else self.chip
        else:
            at = self.chip
        self.set_rail(CHIPS, chips, select_first=False)
        self.chip_view = view
        self.select(CHIPS, core.feed_index(view.index(at) if at in view else 0, len(view), self.rtl))
        items = []
        for r in rows:
            tex, word = core.READY[r['state']]
            audio = B.s('a_' + r['audio']) if r['audio'] else u''
            label = u'%s · %s' % (r['reason'], r['label']) if r['reason'] else r['label']
            items.append(B.item(label, props={
                'rank': str(r['rank']), 'mark': tex, 'word': B.T(B.s(word)), 'state': r['state'],
                'quality': QLABEL[r['quality']], 'size': core.size_text(r['size']), 'audio': audio,
                'source': B.T(r['src_name']), 'best': '1' if r['best'] else '', 'reason': B.T(r['reason']),
                'file': r['file']}))
        self.view = rows
        pos, li = self.picked(ROWS)
        was = li.getProperty('file') if li else ''
        # the same link stays under the focus when better ones arrive; on the untouched first row the best one stays
        keep = next((i for i, r in enumerate(rows) if r['file'] == was), pos) if was and pos > 0 else 0
        self.set_rail(ROWS, items, select_first=False)
        if keep > 0 and items:
            self.select(ROWS, min(keep, len(items) - 1))

    def select(self, cid, pos):
        try:
            self.getControl(cid).selectItem(pos)
        except (RuntimeError, TypeError):
            pass

    # --- presses
    def click(self, cid):
        if cid == CHIPS:
            _i, li = self.picked(CHIPS)
            if li and li.getProperty('chip'):
                self.chip = li.getProperty('chip')
                self.render()
            return
        if cid == ROWS:
            i, _li = self.picked(ROWS)
            rows = getattr(self, 'view', [])
            if 0 <= i < len(rows):
                self.start(rows[i])

    def menu(self, cid):
        """the menu key on a row: the whole file name and the reason (the columns cut them)"""
        if cid != ROWS:
            return
        i, _li = self.picked(ROWS)
        rows = getattr(self, 'view', [])
        if 0 <= i < len(rows):
            import xbmcgui
            r = rows[i]
            facts = [B.s(core.READY[r['state']][1]), QLABEL[r['quality']], core.size_text(r['size']), r['src_name'], r['reason']]
            text = u'%s\n\n%s' % (r['label'], u' · '.join(x for x in facts if x))
            xbmcgui.Dialog().textviewer(self.args.get('q') or B.s('links'), text)

    def start(self, r):
        """the tail of providers._pick, unchanged in behaviour; then the window listens (K0 G)"""
        import xbmc
        from . import providers
        from . import linkrun
        it = r['item']
        auto = linkrun.on('novatile')
        if not auto:
            providers.telegram_cancel()
        if it.get('blocked'):
            providers.why(it['blocked'])
            return
        if it.get('filetype') == 'directory':
            B.open_listing(it['file'])
            return
        a = self.args
        meta = {'tmdb': a.get('id'), 'mediatype': self.m, 'title': a.get('q') or '', 'show': a.get('q') or '',
                'season': self.s, 'episode': self.e}
        self.setProperty('status', B.s('starting'))
        view = list(self.view)
        rows = [dict(x['item'], src=x['src'], src_name=x['src_name']) for x in view]
        at = next((i for i, x in enumerate(view) if x is r), 0)

        def failed(_what):
            core.mark_failed(self.rows, r['file'], B.s('no_start'))
            nxt = next((x for x in view[at + 1:] if x['state'] != 'failed' and x['item'].get('filetype') != 'directory'), None)
            self.render()
            if not auto and nxt and not self.closing:
                from . import bnwin_prompt
                if bnwin_prompt.ask(self.args.get('q') or '', B.s('failed_ask'), [B.s('try_next'), B.s('to_list')]) == 0:
                    self.start(nxt)

        def run():
            # K2: a Real-Debrid address is resolved here (seconds), so never in the window's own thread
            if not linkrun.press(rows, at, meta) and not (r['src'] == 'telescope' and providers.play_item(it, meta)):
                xbmc.executebuiltin('PlayMedia(%s)' % it['file'])
            B.watch_start(r['file'], 90.0, failed, None)
        B.run_bg(run)


def open_window(xml_base, route, args):
    B.show(Ladder, xml_base, route, args)
