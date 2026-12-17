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
        self.rows, self.chip, self.done, self.opened = [], 'all', False, []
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
                # 11.0.x: every source with every written form of the title, merged; what is missing says why (log)
                # 11.0.2: the year goes with the name ('Name (2019)' is split; an explicit year arg wins)
                tq, yr = providers._split_year(q, a.get('year') or '')
                found = providers.title_sources(tq or q, alt, s, e, per_timeout=8, year=yr or None)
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
        from . import providers
        pos, li = self.picked(ROWS)
        was = li.getProperty('file') if li else ''
        entries = core.ladder_view(rows, self.opened)       # 11.2: 2 best per group + "More <source> links (N)"
        # 11.8.0: a better link of the same source used to push the focused row behind "More <source> links" and the
        # focus fell on another row (gate_native_nav "ladder: late links"); its group now opens so the row stays put
        if was and pos > 0 and not was.startswith('ctl:') and not any(e[0] == 'row' and e[2]['file'] == was for e in entries):
            hid = next((r for r in rows if r['file'] == was), None)
            if hid is not None:
                from . import srcgroups
                kind = srcgroups.norm(hid.get('kind') or hid.get('src'))
                if kind not in srcgroups.parse(self.opened):
                    self.opened = srcgroups.toggle(self.opened, kind)
                    entries = core.ladder_view(rows, self.opened)
        items = []
        for what, kind, val in entries:
            if what != 'row':
                items.append(B.item(providers.group_text(what, kind, val), props={'ctl': what, 'kind': kind, 'file': 'ctl:' + kind}))
                continue
            r = val
            tex, word = core.READY[r['state']]
            audio = B.s('a_' + r['audio']) if r['audio'] else u''
            label = u'%s · %s' % (r['reason'], r['label']) if r['reason'] else r['label']
            items.append(B.item(label, props={
                'rank': str(r['rank']), 'mark': tex, 'word': B.T(B.s(word)), 'state': r['state'],
                'quality': QLABEL[r['quality']], 'size': core.size_text(r['size']), 'audio': audio,
                'source': B.T(r['src_name']), 'best': '1' if r['best'] else '', 'reason': B.T(r['reason']),
                'file': r['file']}))
        self.view = entries
        self.order = [e[2] for e in core.ladder_view(rows, [e[1] for e in entries]) if e[0] == 'row']    # every row, group by group
        # the same link stays under the focus when better ones arrive; on the untouched first row the best one stays
        keep = next((i for i, e in enumerate(entries) if (e[2]['file'] if e[0] == 'row' else 'ctl:' + e[1]) == was), pos) if was and pos > 0 else 0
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
            ents = getattr(self, 'view', [])
            if not 0 <= i < len(ents):
                return
            what, kind, val = ents[i]
            if what == 'row':
                self.start(val)
                return
            # "More Telegram links (N)" / "show fewer": the group opens in place, the focus on its first new row
            from . import srcgroups
            self.opened = srcgroups.toggle(self.opened, kind)
            self.render()
            at = srcgroups.focus_at(getattr(self, 'view', []), kind)
            if at >= 0:
                self.select(ROWS, at)

    def menu(self, cid):
        """the menu key on a row: the whole file name and the reason (the columns cut them)"""
        if cid != ROWS:
            return
        i, _li = self.picked(ROWS)
        ents = getattr(self, 'view', [])
        if 0 <= i < len(ents) and ents[i][0] == 'row':
            import xbmcgui
            r = ents[i][2]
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
        view = list(getattr(self, 'order', []))           # the next link is the next in the list, hidden ones too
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
