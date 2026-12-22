# -*- coding: utf-8 -*-
"""V10 K1: BN link ladder (route ?a=bn&w=ladder&m=movie|episode&id=<tmdb>&q=<name>[&s=&e=&alt=]) - PLAN I4, I5.

One ranked list with fixed columns (rank, readiness shape + word, quality, size, audio, source, file), filter chips
with counts, the kav under the recommended row. The links come from the 9.4.9 entry points, unchanged:
providers.telegram_sources (TeleScope, matched by TMDb id) and providers.run_search + exact for the other sources;
a press plays the row the way providers._pick does (telegram_cancel, why / folder / play_item / PlayMedia).
A row whose start stops before AV start stays in the list, marked failed with its reason (K0 G4). Starting the
next row by itself, the probe-first rule and mid-film failover are linkrun.py (K2, flags novatile / midfail; without
them the window asks before it tries the next row).
11.15 (owner: the link list like the web's, web/linklist.js ui() and sources.js): the best card with Play / "Resume
from X" / "From start", the search line naming the sources still searching, two-line rows (readiness, quality + HDR,
size or length, language / Hebrew subtitles / length / "N sources", the marks playing now / played last / tried /
new, where it was found and the short file name), the same release from two places folded into one row, the
sources that did not search / did not answer, "Choose several sources", and the web's automatic play of the best
link after a short count (setting sources_auto, off by default as on the web).
Controls (bn_ladder*.xml): 300 chips, 400 rows, 410 Play, 411 From start; labels by window property: head, sub,
status, line, card_small / card_big / card_line, best_on, resume_on, from_start."""
import json
import re
import time

from . import bnwin_base as B
from . import bnwin_core as core
from .common import log

CHIPS, ROWS, PLAY, FROM = 300, 400, 410, 411
QLABEL = {'2160': u'4K', '1080': u'1080p', '720': u'720p', '480': u'SD', '': u''}
MOUSE_MOVE = (107, 0)               # a mouse that only moves is no "touch" (web: pointerdown / keydown / wheel)
NEW_AFTER, NEW_FOR = 0.8, 20.0      # web sources.js isNew: came 800 ms after the first rows, for 20 s
# a reason a source did not search -> its words (web sources.js skipInfo; off / not_installed are Kodi's own)
SKIP_KEY = {'flood': 'src_skip_flood', 'time_budget': 'src_skip_time_budget', 'no_access': 'src_skip_no_access',
            'off': 'src_skip_off', 'not_installed': 'src_skip_not_installed'}


def _addon_setting(key, value=None):
    try:
        import xbmcaddon
        a = xbmcaddon.Addon('plugin.video.nova')
        if value is None:
            return a.getSetting(key) or ''
        a.setSetting(key, value)
    except Exception as e:
        log('BN ladder setting %s: %s' % (key, e))
    return ''


def hidden_sources():
    """web sources_hidden: the sources the viewer switched off in "Choose several sources" (a JSON list of kinds)"""
    try:
        v = json.loads(_addon_setting('sources_hidden') or '[]')
        return [str(x) for x in v] if isinstance(v, list) else []
    except ValueError:
        return []


def tg_skips(text):
    """TeleScope.hub.skipped ('3 skipped: flood 1, no_access 2', tglinks.Budget.text) -> [(why, n)]"""
    m = re.match(r'\s*(\d+) skipped: (.+)$', text or '')
    out = []
    if m and int(m.group(1)):
        for bit in m.group(2).split(','):
            k = bit.strip().rsplit(' ', 1)
            if len(k) == 2 and k[1].isdigit() and int(k[1]):
                out.append((k[0], int(k[1])))
    return out


def source_notes(skipped, tg_name, tg_text, names, tg_state=''):
    """web out.skipped / out.errors -> (skips [(source, words key, n)], errs [(source, message key or '')]).
    skipped = title_sources' report: off / not_installed = not searched; timeout / error = no answer; nothing /
    no_exact = it answered (not listed, as on the web); 'mysrc:<from>' = a My sources entry with its own reason.
    tg_text = TeleScope.hub.skipped (the chats not read); tg_state = 'off' / 'not_installed' for Telegram itself"""
    skips, errs = [], []
    if tg_state in ('off', 'not_installed'):
        skips.append((names.get('telescope') or 'Telegram', SKIP_KEY[tg_state], 1))
    for why, n in tg_skips(tg_text if tg_name else ''):
        skips.append((tg_name, SKIP_KEY.get(why, 'src_skip_other'), n))
    for pid, why in (skipped or {}).items():
        if pid.startswith('mysrc:'):
            skips.append((pid[6:], SKIP_KEY.get(why, 'src_skip_other'), 1))
        elif why in ('timeout', 'error'):
            errs.append((names.get(pid, pid), 'src_e_slow' if why == 'timeout' else ''))
        elif why in ('off', 'not_installed'):
            skips.append((names.get(pid, pid), SKIP_KEY[why], 1))
    return skips, errs


class Ladder(B.BNWindow):
    RAILS = (CHIPS,)
    DEFAULT_FOCUS = ROWS

    def fill(self):
        self.rows, self.chip, self.done, self.opened = [], 'all', False, []
        self.groups, self.kinds, self.live, self.skips, self.errs = {}, [], [], [], []
        self.touched, self.auto_done, self.picked_file, self.best_file, self.opening = False, False, '', '', ''
        self.seen, self.first_paint, self.hidden = {}, 0.0, hidden_sources()
        a = self.args
        self.m = 'movie' if a.get('m') == 'movie' else 'episode'
        self.s, self.e = a.get('s'), a.get('e')
        sub = core.se_code(self.s, self.e) if self.m != 'movie' else ''
        self.setProperty('head', B.T(a.get('q') or ''))
        self.setProperty('sub', B.T(sub))
        self.setProperty('status', '')
        self.setProperty('busy', '1')
        self.setProperty('from_start', B.s('src_start_s'))
        for k in ('rank', 'ready', 'quality', 'size'):
            self.setProperty('col_' + k, B.s('col_' + k))
        self.setProperty('col_lang', B.s('ll_lang'))
        self.resume = self.resume_point()
        self.card(None)
        self.set_rail(ROWS, B.placeholders(7), select_first=False)
        B.run_bg(self.search)

    def resume_point(self):
        """web player.js: markEv(s, 'start') || resumeOf(keyOf(q)) - a History row's play-from, else the lock of
        Continue watching (unless the synced resume point is a newer stop), else the synced resume point of this
        title / episode (seconds, 0 = none)"""
        tid = self.args.get('id')
        if not tid:
            return 0
        key = 'movie:%s' % tid if self.m == 'movie' else 'tv:%s:%s:%s' % (tid, self.s, self.e)
        try:
            from .common import load
            hist = load('history.json', [])
        except Exception as e:
            log('BN ladder resume: %s' % e)
            return 0
        try:
            from . import markkodi
            return markkodi.start_place(key, hist)
        except Exception as e:
            log('BN ladder continue watching: %s' % e)
        return core.resume_point(hist, key)

    def onInit(self):
        again = self.ready
        B.BNWindow.onInit(self)
        if again and not self.closing and self.rows:      # back from the player: "Playing now" -> "Played last"
            self.render()

    def onAction(self, action):
        if action.getId() not in MOUSE_MOVE:    # web onTouch: the viewer uses the list - no automatic play, no focus moves
            self.touched = True
            if self.getProperty('auto'):
                self.setProperty('auto', '')
                self.card(self.best_row())
        B.BNWindow.onAction(self, action)

    def restore_focus(self):
        B.BNWindow.restore_focus(self)
        if self.getProperty('best_on') and not self.touched and not self.picked_file:
            B.BNWindow.focus(self, PLAY)            # web firstLive: the card's Play is the first stop

    def focus(self, cid):
        """never a hidden button: Play / From start before a best link exists -> the rows"""
        if cid in (PLAY, FROM) and not self.getProperty('best_on'):
            cid = ROWS
        B.BNWindow.focus(self, cid)

    # --- the links (existing entry points)
    def source_names(self):
        """-> (Telegram's name or '', [the names of the other sources searched]) for the search line"""
        from . import providers
        tg, other = '', []
        try:
            tg = providers.group_name('tg') if providers.telegram_on() else ''
        except Exception:
            tg = ''
        try:
            for p in providers.search_targets():
                if p[0] != 'telescope':
                    other.append(providers.group_name(p[0], p))
        except Exception as e:
            log('BN ladder source names: %s' % e)
        return tg, other

    def search(self):
        from . import providers
        a = self.args
        tid, q, alt = a.get('id'), a.get('q') or '', a.get('alt') or ''
        s, e = (int(self.s), int(self.e)) if self.m != 'movie' else (None, None)
        groups, report = {}, {}
        t0 = time.time()
        tg_name, other_names = self.source_names()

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
                found = providers.title_sources(tq or q, alt, s, e, per_timeout=8, year=yr or None, report=report)
                for i, (p, items) in enumerate(found or []):
                    groups[1 + i] = (p[0], providers.name_of(p), items)
            except Exception as ex:
                log('BN ladder other sources: %s' % ex)

        ths = [B.run_bg(tg), B.run_bg(other)]
        shown, live = -1, None
        while any(t.is_alive() for t in ths):
            if B.nap(0.3) or self.closing:
                providers.telegram_cancel()
                return
            n = sum(len(g[2] or []) for g in groups.values())
            now = ([tg_name] if tg_name and ths[0].is_alive() else []) + (other_names if ths[1].is_alive() else [])
            if n != shown or now != live:
                shown, live = n, now
                self.live = now
                self.show_rows(groups)
        self.done = True
        self.live = []
        self.notes(report.get('skipped') or {}, tg_name)
        self.setProperty('busy', '')
        self.show_rows(groups)
        log('BN ladder: %d rows in %.1fs' % (len(self.rows), time.time() - t0))

    def notes(self, skipped, tg_name):
        from . import providers
        names, tg_state = {}, ''
        try:
            for p in providers.PROVIDERS:
                names[p[0]] = providers.group_name(p[0], p)
            if not providers.is_on('telescope'):
                tg_state = 'off'
            elif not providers.installed(providers.TELESCOPE):
                tg_state = 'not_installed'
        except Exception as e:
            log('BN ladder notes: %s' % e)
        self.skips, self.errs = source_notes(skipped, tg_name, B.HOME.getProperty('TeleScope.hub.skipped'), names, tg_state)

    def show_rows(self, groups):
        self.groups = groups
        glist = [groups[k] for k in sorted(groups)]
        from . import srcgroups
        count, now = {}, time.time()
        for sid, _n, items in glist:
            for it in items or []:
                if isinstance(it, dict) and it.get('file'):
                    k = srcgroups.norm(core.ladder_kind(sid, it))
                    count[k] = count.get(k, 0) + 1
                    self.seen.setdefault(it['file'], now)   # web firstSeen: when the search brought it, hidden or not
        self.kinds = [(k, count[k]) for k in srcgroups.order(list(count))]
        hide = [k for k in count if k in self.hidden]
        if len(hide) == len(count):             # every source of this list switched off: all are shown (web)
            hide = []
        failed = dict((r['file'], r['reason']) for r in self.rows if r.get('tried'))
        self.rows = core.ladder_rows(glist, hide=hide)
        for f, why in failed.items():           # a start that failed stays marked when new links arrive
            core.mark_failed(self.rows, f, why)
        if self.rows and not self.first_paint:
            self.first_paint = now
        self.render()

    # --- drawing
    def group_label(self, r):
        """web host.group(r.group): the source's short name (Telegram, Real-Debrid, YouTube ...)"""
        from . import providers
        try:
            if r['src'] == 'telescope' or r['kind'] == 'torrent':
                return providers.group_name(r['kind'])
        except Exception:
            pass
        return (r['src_name'] or u'').split(u' – ')[0]

    def word(self, r):
        """the readiness in words (web stText): a tested Telegram row starts at once, one in its test is being checked,
        a failed one says why; a link nothing checked keeps the Kodi word "not checked\""""
        if r['file'] == self.opening:
            return B.s('ll_open')
        if r['state'] == 'failed':
            return r['reason'] or B.s('rd_failed')
        return B.s({'ready': 'll_s_now', 'checking': 'll_s_check'}.get(r['state'], core.READY[r['state']][1]))

    def lang_word(self, x):
        return B.s('lang_he') if x == '@he' else x

    def mark(self, r):
        """web html(): the row played (now / last), tried and failed, or new"""
        if self.picked_file and r['file'] == self.picked_file:
            import xbmc
            return B.s('ll_playing' if xbmc.getCondVisibility('Player.HasVideo') else 'll_last')
        if r.get('tried') and r['state'] == 'failed':
            return B.s('ll_tried')
        at = self.seen.get(r['file'], 0)
        if self.first_paint and at > self.first_paint + NEW_AFTER and time.time() - at < NEW_FOR:
            return B.s('src_new')
        return u''

    def facts(self, r):
        """web html() .lk_a: the language (or "Language unknown"), Hebrew subtitles, the length beside a size, N sources
        -> [words]"""
        bits = [core.lang_line(r['langs'], self.lang_word) or B.s('ll_lang_no')]
        if r['hesub']:
            bits.append(B.s('ll_sub'))
        if r['size'] and r['dur']:
            bits.append(r['dur'])
        if r['also']:
            bits.append(B.s('ll_src_n', len(r['also']) + 1))
        return bits

    def bidi(self, parts, sep=u' · '):
        """web <bdi>: every part keeps its own direction (U+2068 .. U+2069: "2.1 GB", a Hebrew chat name in an English
        line), the line runs in the interface's direction (U+200F in front, right-to-left)"""
        text = sep.join(core.isolate(p) for p in parts if p)
        return core.RLM + text if self.rtl and text else text

    def best_row(self):
        """web: the best link; after the first touch the card keeps its link while it still works (held)"""
        if self.touched and self.best_file:
            held = next((r for r in self.rows if r['file'] == self.best_file and r['state'] != 'failed'), None)
            if held is not None:
                return held
        return next((r for r in self.rows if r['best']), None)

    def card(self, r):
        """web linklist.js best(): the card - r = the best link (None: "Looking for the best link…", Play hidden)"""
        if r is None:
            self.best_file = ''
            for k in ('best_on', 'card_big', 'card_line', 'resume_on'):
                self.setProperty(k, '')
            self.setProperty('card_small', B.s('ll_look'))
            if self.getFocusId() in (PLAY, FROM):
                B.BNWindow.focus(self, ROWS)
            return
        self.best_file = r['file']
        big = [x for x in (QLABEL[r['quality']], core.lang_line(r['langs'], self.lang_word),
                           B.s('ll_sub') if r['hesub'] else u'') if x]
        line = [x for x in (self.word(r), core.size_text(r['size']), self.group_label(r)) if x]
        self.setProperty('card_small', self.getProperty('auto') or B.s('ll_best'))
        self.setProperty('card_big', self.bidi(big or [core.short_name(r['name'])]))
        self.setProperty('card_line', self.bidi(line))
        self.label(PLAY, B.s('ll_resume', core.clock(self.resume)) if self.resume else B.s('ll_play'))
        self.setProperty('resume_on', '1' if self.resume else '')
        self.setProperty('best_on', '1')
        # web firstLive: until the viewer presses something, the card's Play is the first stop (not after a start:
        # back from the player the focus stays on the row that was chosen)
        if not self.touched and not self.picked_file and self.getFocusId() != PLAY:
            B.BNWindow.focus(self, PLAY)

    def render(self):
        if self.closing:
            return
        from . import providers
        rows = core.filter_rows(self.rows, self.chip)
        n = len(self.rows)
        self.setProperty('line', B.s('none') if self.done and not n else B.T(core.search_line([core.isolate(x) for x in self.live], n, self.done, B.s)))
        self.card(self.best_row())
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
        self.order = []                                     # every row, group by group, a row's copies right after it
        for e in core.ladder_view(rows, [e[1] for e in entries]):
            if e[0] == 'row':
                self.order += [e[2]] + list(e[2].get('alts') or [])
        # web: under the list the sources that did not search, "Choose several sources", those that did not answer
        if self.done and self.skips:
            entries.append(('skips', 'skips', len(self.skips)))
        if len(self.kinds) > 1:
            entries.append(('many', 'many', len(self.kinds)))
        if self.done and self.errs:
            entries.append(('errs', 'errs', len(self.errs)))
        items = []
        for what, kind, val in entries:
            if what != 'row':
                if what in ('more', 'less'):
                    text = providers.group_text(what, kind, val)
                else:
                    text = B.s('ll_many') if what == 'many' else B.s('src_skip_n' if what == 'skips' else 'src_errs_n', val)
                items.append(B.item(text, props={'ctl': what, 'kind': kind, 'file': 'ctl:' + kind}))
                continue
            r = val
            frm = r['from'] or self.group_label(r)
            items.append(B.item(self.bidi([frm, core.short_name(r['name'] or frm)]), props={
                'rank': str(r['rank']), 'mark': core.READY[r['state']][0], 'word': B.T(self.word(r)), 'state': r['state'],
                'quality': QLABEL[r['quality']], 'hdr': r['hdr'], 'size': core.size_text(r['size']) or r['dur'],
                'facts': self.bidi(self.facts(r), u'  ·  '), 'tag': B.T(self.mark(r)), 'source': B.T(r['src_name']),
                'best': '1' if r['best'] else '', 'reason': B.T(r['reason']), 'file': r['file']}))
        self.view = entries
        # the same link stays under the focus when better ones arrive; on the untouched first row the best one stays
        keep = next((i for i, e in enumerate(entries) if (e[2]['file'] if e[0] == 'row' else 'ctl:' + e[1]) == was), pos) if was and pos > 0 else 0
        self.set_rail(ROWS, items, select_first=False)
        if keep > 0 and items:
            self.select(ROWS, min(keep, len(items) - 1))
        self.maybe_auto()

    def select(self, cid, pos):
        try:
            self.getControl(cid).selectItem(pos)
        except (RuntimeError, TypeError):
            pass

    # --- automatic play (web sources.js startAuto, setting sources_auto)
    def maybe_auto(self):
        if self.auto_done or self.touched or self.closing or self.picked_file:
            return
        if _addon_setting('sources_auto') != 'true':
            return
        go = core.auto_pick(self.rows, self.done)
        if go is not None:
            self.auto_done = True
            B.run_bg(self.count_down, go)

    def count_down(self, row):
        """three half-seconds ("Playing the best link in 2… / 1…"), then the row; any key stops it (web startAuto)"""
        n = 3
        while n > 0:
            if self.touched or self.closing:
                return
            self.setProperty('auto', B.s('src_auto_in', (n + 1) // 2))
            self.card(self.best_row())
            if B.nap(0.5):
                return
            n -= 1
        was = self.getProperty('auto')
        self.setProperty('auto', '')
        r = next((x for x in self.rows if x['file'] == row['file'] and x['state'] != 'failed'), None)
        if self.closing:
            return
        self.card(self.best_row())
        if was and r is not None and not self.touched and _addon_setting('sources_auto') == 'true':
            self.start(r)

    # --- presses
    def click(self, cid):
        if cid in (PLAY, FROM) and self.getProperty('auto'):     # the count's own button: plays now (web "now")
            self.setProperty('auto', '')
        if cid == PLAY:
            r = self.best_row()
            if r is not None and self.getProperty('best_on'):
                self.start(r)
            return
        if cid == FROM:                     # web dropResume: Play starts at the beginning
            self.resume = 0
            self.card(self.best_row())
            B.BNWindow.focus(self, PLAY)
            return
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
            elif what in ('skips', 'errs'):
                self.show_notes(what)
            elif what == 'many':
                self.pick_sources()
            else:
                # "More Telegram links (N)" / "show fewer": the group opens in place, the focus on its first new row
                from . import srcgroups
                self.opened = srcgroups.toggle(self.opened, kind)
                self.render()
                at = srcgroups.focus_at(getattr(self, 'view', []), kind)
                if at >= 0:
                    self.select(ROWS, at)

    def note_lines(self, what):
        """web src_skip / src_errs: one line per source -> (heading, [lines])"""
        if what == 'skips':
            return B.s('src_skip_n', len(self.skips)), [
                u'%s: %s%s' % (frm, B.s(key), u' (%d)' % n if n > 1 else u'') for frm, key, n in self.skips]
        return B.s('src_errs_n', len(self.errs)), [
            u'%s: %s%s' % (frm, B.s('src_err'), u' (%s)' % B.s(msg) if msg else u'') for frm, msg in self.errs]

    def show_notes(self, what):
        import xbmcgui
        head, lines = self.note_lines(what)
        xbmcgui.Dialog().textviewer(head, u'\n'.join(lines))

    def pick_sources(self):
        """web "Choose several sources" (sources_hidden): the sources ticked are shown; none or all ticked = all"""
        import xbmcgui
        from . import providers
        names = []
        for k, n in self.kinds:
            try:
                names.append(u'%s (%d)' % (providers.group_name(k), n))
            except Exception:
                names.append(u'%s (%d)' % (k, n))
        on = [i for i, (k, _n) in enumerate(self.kinds) if k not in self.hidden]
        got = xbmcgui.Dialog().multiselect(B.s('ll_many'), names, preselect=on)
        if got is None:
            return
        keep = set(self.kinds[i][0] for i in got if 0 <= i < len(self.kinds))
        off = [k for k, _n in self.kinds if k not in keep] if keep and len(keep) < len(self.kinds) else []
        have = set(k for k, _n in self.kinds)       # a source this list does not have keeps its choice
        self.hidden = [k for k in self.hidden if k not in have] + off
        _addon_setting('sources_hidden', json.dumps(self.hidden))
        self.show_rows(self.groups)

    def menu(self, cid):
        """the menu key on a row: the whole file name and the reason (the columns cut them)"""
        if cid != ROWS:
            return
        i, _li = self.picked(ROWS)
        ents = getattr(self, 'view', [])
        if 0 <= i < len(ents) and ents[i][0] == 'row':
            import xbmcgui
            r = ents[i][2]
            facts = [self.word(r), QLABEL[r['quality']], r['hdr'], core.size_text(r['size'])] + self.facts(r) + [
                r['from'], (r['src_name'] or u'').split(u' – ')[0]]
            text = u'%s\n\n%s' % (r['name'] or r['label'], u' · '.join(x for x in facts if x))
            also = [x for x in r.get('also') or [] if x]
            if also:
                text += u'\n\n+ ' + u', '.join(also)
            xbmcgui.Dialog().textviewer(self.args.get('q') or B.s('links'), text)

    def start(self, r):
        """the tail of providers._pick, unchanged in behaviour; then the window listens (K0 G)"""
        import xbmc
        from . import providers
        from . import linkrun
        it = r['item']
        self.auto_done = True                       # a start: no automatic play after it (web quiet())
        self.setProperty('auto', '')
        auto = linkrun.on('novatile')
        if not auto:
            providers.telegram_cancel()
        if it.get('blocked'):
            providers.why(it['blocked'])
            return
        if it.get('filetype') == 'directory':
            B.open_listing(it['file'])
            return
        self.picked_file = r['file']
        a = self.args
        meta = {'tmdb': a.get('id'), 'mediatype': self.m, 'title': a.get('q') or '', 'show': a.get('q') or '',
                'season': self.s, 'episode': self.e}
        pos = self.resume
        if pos:
            meta['resume'] = pos            # web: every press goes on from the resume point ("From start" drops it)
        self.setProperty('status', B.s('starting'))
        self.opening = r['file']            # web busy(): the pressed row says "Opening…" until it plays or fails
        self.render()
        view = list(getattr(self, 'order', []))           # the next link is the next in the list, hidden ones too
        if not any(x is r for x in view):
            view = [r] + view
        rows = [dict(x['item'], src=x['src'], src_name=x['src_name']) for x in view]
        at = next((i for i, x in enumerate(view) if x is r), 0)

        def failed(_what):
            self.setProperty('status', '')
            self.opening = ''
            core.mark_failed(self.rows, r['file'], B.s('no_start'))
            nxt = next((x for x in view[at + 1:] if x['state'] != 'failed' and x['item'].get('filetype') != 'directory'), None)
            self.render()
            if not auto and nxt and not self.closing:
                from . import bnwin_prompt
                if bnwin_prompt.ask(self.args.get('q') or '', B.s('failed_ask'), [B.s('try_next'), B.s('to_list')]) == 0:
                    self.start(nxt)

        def started():
            self.setProperty('status', '')
            self.opening = ''
            if not self.closing:
                self.render()               # the mark "Playing now"

        def run():
            # K2: a Real-Debrid address is resolved here (seconds), so never in the window's own thread
            if not linkrun.press(rows, at, meta, pos=pos) and not (r['src'] == 'telescope' and providers.play_item(it, meta)):
                xbmc.executebuiltin('PlayMedia(%s)' % it['file'])
            B.watch_start(r['file'], 90.0, failed, started)
        B.run_bg(run)


def open_window(xml_base, route, args):
    B.show(Ladder, xml_base, route, args)
