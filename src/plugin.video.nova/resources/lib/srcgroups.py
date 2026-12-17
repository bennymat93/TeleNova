# -*- coding: utf-8 -*-
"""6.7.6: one tidy order for every list of links (owner rule).

  1. the links are grouped by source, always in this order: Telegram, Real-Debrid, TorBox, YouTube, torrents, every
     other source in the order it first appears in the list, Dailymotion last (11.2);
  2. a group shows its TOP (2; 3 before 11.2) best links - "best" is the order the list already has (tested links first, then the
     recommendation number), nothing is re-ranked here;
  3. the rest of a group is one press away: a "More <source> links (N)" row right after the best ones; an opened
     group ends with a "show fewer" row. Which groups are open travels as a short text ("rd,tg") in the address of
     the list, so a refresh of the list (the link test ended) keeps them open.

Pure Python, no Kodi imports: the same file in plugin.video.telescope and plugin.video.nova (qa/t_srcgroups.py
checks they are byte-identical) - the web has the same rule in its own code."""

TOP = 2
FIRST = ('tg', 'rd', 'torbox', 'youtube', 'torrent')
LAST = ('dailymotion',)
ALIAS = {'telegram': 'tg', 'telemedia': 'tg', 'telescope': 'tg', 'realdebrid': 'rd', 'real-debrid': 'rd',
         'real_debrid': 'rd', 'yt': 'youtube', 'dm': 'dailymotion', 'torrents': 'torrent', 'p2p': 'torrent',
         'magnet': 'torrent', 'elementum': 'torrent'}
NAMES = {'tg': 'Telegram', 'rd': 'Real-Debrid', 'youtube': 'YouTube', 'dailymotion': 'Dailymotion',
         'stremio': 'Stremio', 'torbox': 'TorBox', 'torrent': 'Torrents', 'archive': 'Internet Archive', 'idanplus': 'Idan+'}


# 11.14.0: the switch "Telegram first" (setting tg_first of plugin.video.nova, settings > Sources). Each add-on's
# common.py hands in a callable that reads it; without one (tests, a plain import) Telegram leads as always.
_TG_FIRST = [None]


def tg_first_from(getter):
    """getter() -> bool, asked at every order(); None = Telegram first"""
    _TG_FIRST[0] = getter


def lead():
    """the sources that open a list, in order: FIRST while "Telegram first" is on (the default), Real-Debrid then
    Telegram when it is off (the rest of the order is unchanged)"""
    get = _TG_FIRST[0]
    try:
        on = True if get is None else bool(get())
    except Exception:
        on = True
    return FIRST if on else ('rd', 'tg') + tuple(k for k in FIRST if k not in ('rd', 'tg'))


def norm(kind):
    """one name per source: 'Telemedia' -> 'tg', None -> 'tg' (a row without a source is a Telegram row)"""
    k = str(kind or 'tg').strip().lower()
    return ALIAS.get(k, k) or 'tg'


def name(kind):
    k = norm(kind)
    return NAMES.get(k) or k.replace('_', ' ').capitalize()


def order(kinds):
    """the sources of a list in the fixed order; each once"""
    seen = []
    for k in kinds or []:
        k = norm(k)
        if k not in seen:
            seen.append(k)
    first = lead()                  # 11.14.0: was FIRST - "Telegram first" off puts Real-Debrid before Telegram
    head = [k for k in first if k in seen]
    tail = [k for k in LAST if k in seen]
    return head + [k for k in seen if k not in first and k not in LAST] + tail


def groups(rows, kind_of):
    """[(source, [rows])] in the fixed order; inside a source the rows keep the order they came in"""
    by = {}
    for r in rows or []:
        by.setdefault(norm(kind_of(r)), []).append(r)
    return [(k, by[k]) for k in order([norm(kind_of(r)) for r in rows or []])]


def ordered(rows, kind_of):
    """every row, group after group (what a "next link" walks through)"""
    return [r for _k, g in groups(rows, kind_of) for r in g]


def parse(text):
    """'rd, tg' / ['rd'] / None -> the open groups, sorted, each once"""
    if isinstance(text, (list, tuple, set, frozenset)):
        parts = list(text)
    else:
        parts = str(text or '').split(',')
    return sorted(set(norm(x) for x in parts if str(x or '').strip()))


def dump(kinds):
    return ','.join(parse(kinds))


def toggle(expanded, kind):
    """the open groups after a press on the "more" / "fewer" row of `kind`"""
    cur, k = parse(expanded), norm(kind)
    return [x for x in cur if x != k] if k in cur else sorted(cur + [k])


def view(rows, kind_of, expanded=(), top=TOP):
    """what is drawn, top to bottom: [(what, source, value)]
         ('row',  source, the row)
         ('more', source, how many more rows the source has)     - the group is closed
         ('less', source, how many rows go when it closes)       - the group is open
       A source with `top` rows or fewer has neither control row."""
    top = max(1, int(top or TOP))
    opened = set(parse(expanded))
    out = []
    for k, g in groups(rows, kind_of):
        extra = len(g) - top
        if extra <= 0:
            out.extend(('row', k, r) for r in g)
        elif k in opened:
            out.extend(('row', k, r) for r in g)
            out.append(('less', k, extra))
        else:
            out.extend(('row', k, r) for r in g[:top])
            out.append(('more', k, extra))
    return out


def counts(rows, kind_of):
    """[(source, how many)] in the fixed order"""
    return [(k, len(g)) for k, g in groups(rows, kind_of)]


def focus_at(entries, kind, top=TOP):
    """where the focus belongs after a press on a control row of `kind`; entries = view() after the press.
    The group was opened: its first new row (the place the "more" row had). It was closed: its "more" row.
    -> index in entries, or -1 when the source is not in the list any more."""
    k = norm(kind)
    first = next((i for i, e in enumerate(entries) if e[1] == k), -1)
    if first < 0:
        return -1
    for i, e in enumerate(entries):
        if e[1] == k and e[0] == 'more':
            return i
    mine = [i for i, e in enumerate(entries) if e[1] == k and e[0] == 'row']
    top = max(1, int(top or TOP))
    return mine[top] if len(mine) > top else mine[-1]
