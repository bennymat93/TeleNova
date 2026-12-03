# -*- coding: utf-8 -*-
"""6.7.4: a link that does not start is followed by the next good one.

The viewer picks a row; when it cannot be opened (Real-Debrid refuses it, the add-on answers with its stand-in
video, Kodi reports that the file could not be played) the rows after it are tried, in the order of the list.
Never more than CAP links for one press, every link once, never backwards - so it cannot loop.

Pure Python (no Kodi imports): unit-tested in qa/t_nextlink.py. router.py does the talking to Kodi."""

CAP = 5
BAD_PROBE = ('error', 'bad-container', 'mismatch')      # the link test already said the row does not play / is another film


def key(row):
    """one name per link, the same for the row of the list and for the item that is played"""
    row = row or {}
    if row.get('url'):
        return 'u:%s' % row['url']
    ref = row.get('rd') or row.get('torrent') or {}       # 7.2: a torrent row has the same key as on web
    if ref.get('hash'):
        return 'h:%s:%s' % (str(ref['hash']).lower(), ref.get('idx'))
    if ref.get('torrent'):
        return 't:%s' % ref['torrent']
    if row.get('chat_id') is not None and row.get('msg_id') is not None:
        return 'tg:%s:%s' % (row['chat_id'], row['msg_id'])
    return ''


def good(row):
    """a row worth trying by itself: nothing against it ("only good links") and its link test did not fail"""
    row = row or {}
    if row.get('backend') == 'torrent' and ((row.get('p2p') or {}).get('state')) != 'verified':
        return False            # 7.2: only a P2P-verified torrent is walked into by itself
    return not row.get('notgood') and row.get('probe') not in BAD_PROBE


def route(row):
    """7.2: the route a link-memory entry is about ('p2p' / 'rd' / ''): a P2P failure never marks RD bad"""
    b = (row or {}).get('backend')
    return 'p2p' if b == 'torrent' else 'rd' if b == 'rd' else ''


def mem_entry(row, ok, why=''):
    """7.2: what is remembered of one play: {key, route, ok, why}; None when nothing may be remembered
    (no_browser_peers / engine_missing describe this device, not the link)"""
    k = key(row)
    if not k or why in ('no_browser_peers', 'engine_missing'):
        return None
    return {'key': k, 'route': route(row), 'ok': bool(ok), 'why': why or ''}


def find(rows, row):
    """where `row` is in `rows` (by its link), or -1"""
    k = key(row)
    if not k:
        return -1
    for i, r in enumerate(rows or []):
        if key(r) == k:
            return i
    return -1


def merge_tested(early, final):
    """6.7.5: the list was shown before the link test (early) and the test has finished since (final).
    -> the early rows in their order (the viewer's choice keeps its place), each replaced by its tested twin;
    a row the test dropped (dead, another film, not for this device) is marked probe='error', so the chain
    does not walk into it by itself. An empty `final` says nothing: the early rows come back as they are."""
    early = list(early or [])
    if not final:
        return early
    by = {}
    for r in final:
        k = key(r)
        if k and k not in by:
            by[k] = r
    out = []
    for r in early:
        k = key(r)
        if k and k in by:
            out.append(by[k])
        else:
            out.append(dict(r, probe='error', dropped=True))
    return out


def chain(rows, start, cap=CAP):
    """the indexes to try: the chosen row first (whatever it is - the viewer pressed it), then the good rows after
    it. At most `cap`, each link once, always forward."""
    rows = rows or []
    try:
        start = int(start)
    except (TypeError, ValueError):
        return []
    if not 0 <= start < len(rows):
        return []
    out, seen = [start], set([key(rows[start])])
    for i in range(start + 1, len(rows)):
        if len(out) >= max(1, int(cap)):
            break
        k = key(rows[i])
        if not k or k in seen or not good(rows[i]):
            continue
        seen.add(k)
        out.append(i)
    return out


def walk(rows, order, opener, note=None, start=0, errors=(Exception,)):
    """opens order[start], order[start + 1], ... until one gives an address.
    opener(row) -> address, or raises one of `errors`; note(n, total, error) is told before the n-th link (1-based)
    is tried because the one before it failed.
    -> (address, position in order, [errors]); (None, len(order), [errors]) when none opened."""
    failed = []
    for pos in range(max(0, int(start)), len(order)):
        try:
            path = opener(rows[order[pos]])
        except errors as exc:
            path = None
            failed.append(exc)
        else:
            if path:
                return path, pos, failed
            failed.append(ValueError('no address'))
        if pos + 1 < len(order) and note:
            try:
                note(pos + 2, len(order), failed[-1])
            except Exception:
                pass
    return None, len(order), failed
