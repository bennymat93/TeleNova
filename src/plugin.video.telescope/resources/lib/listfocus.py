# -*- coding: utf-8 -*-
"""6.7.3: Container.Refresh that keeps the viewer's place in the list.

A list shown before its link tests is refreshed when the tests end. Kodi puts the focus back only when the focused
row still has exactly the same address at the same place; rows that moved (re-ordered by the test results) or a
list that grew sent the focus to the top. Here the focused row is remembered (its address and its position), and
after the refresh the same row is focused again wherever it is now - or, when it is gone, the row at the old place.

target() is pure (unit-tested in qa/t_listfocus.py); refresh_keep() talks to Kodi."""


def target(key, pos, after, label=''):
    """the raw index to focus after the refresh.
    key / label = address and label of the row that was focused, pos = its raw index before,
    after = [(address, label)] of the list as it is now. -> index, or -1 when the list is empty."""
    n = len(after or [])
    if n <= 0:
        return -1
    if key:
        hits = [i for i, row in enumerate(after) if row[0] == key]
        if hits:
            # the same address twice (rare): the one nearest to where the viewer was
            return min(hits, key=lambda i: abs(i - (pos if pos is not None else 0)))
    if label:
        hits = [i for i, row in enumerate(after) if row[1] == label]
        if len(hits) == 1:
            return hits[0]
    try:
        pos = int(pos)
    except (TypeError, ValueError):
        pos = 0
    return max(0, min(pos, n - 1))


def _rows(xbmc, cid, limit=400):
    """[(address, label)] of the container, raw order (the ".." row included when the skin shows it)"""
    out = []
    try:
        n = int(xbmc.getInfoLabel('Container(%d).NumAllItems' % cid) or 0)
    except ValueError:
        n = 0
    for i in range(min(n, limit)):
        out.append((xbmc.getInfoLabel('Container(%d).ListItemAbsolute(%d).FileNameAndPath' % (cid, i)),
                    xbmc.getInfoLabel('Container(%d).ListItemAbsolute(%d).Label' % (cid, i))))
    return out


def refresh_keep(mon=None, wait=8.0):
    """Container.Refresh, then the focus back on the row the viewer was on. Never raises; when the focus is not in a
    list (side menu, a dialog) it is a plain refresh."""
    import time
    import xbmc
    import xbmcgui
    cid, key, label, pos = 0, '', '', None
    try:
        win_id = xbmcgui.getCurrentWindowId()
        cid = int(xbmcgui.Window(win_id).getFocusId() or 0)
        if cid and xbmc.getCondVisibility('Control.HasFocus(%d)' % cid) and \
                xbmc.getInfoLabel('Container(%d).NumAllItems' % cid):
            key = xbmc.getInfoLabel('Container(%d).ListItem.FileNameAndPath' % cid)
            label = xbmc.getInfoLabel('Container(%d).ListItem.Label' % cid)
            before = _rows(xbmc, cid)
            pos = next((i for i, row in enumerate(before) if row == (key, label)), None)
            if pos is None:
                pos = next((i for i, row in enumerate(before) if row[0] == key), None)
        else:
            cid = 0
    except Exception:
        cid = 0
    xbmc.executebuiltin('Container.Refresh')
    if not cid or pos is None:
        return False
    mon = mon or xbmc.Monitor()
    end_at = time.time() + wait
    if mon.waitForAbort(0.3):                    # the refresh needs a moment before the list says it is updating
        return False
    while time.time() < end_at:
        if not xbmc.getCondVisibility('Container(%d).IsUpdating' % cid):
            break
        if mon.waitForAbort(0.1):
            return False
    try:
        if xbmcgui.getCurrentWindowId() != win_id or xbmc.getCondVisibility('Window.IsActive(busydialog)'):
            return False                         # the viewer went elsewhere meanwhile: nothing is moved
        after = _rows(xbmc, cid)
        at = target(key, pos, after, label)
        if at < 0:
            return False
        if xbmc.getInfoLabel('Container(%d).ListItem.FileNameAndPath' % cid) == after[at][0] and \
                xbmc.getInfoLabel('Container(%d).ListItem.Label' % cid) == after[at][1]:
            return True                          # Kodi kept the place itself
        cur = xbmc.getInfoLabel('Container(%d).ListItem.FileNameAndPath' % cid)
        if cur != key and cur not in [row[0] for row in after[:2]]:
            return False                         # neither thrown to the top nor left alone: the viewer moved meanwhile
        xbmc.executebuiltin('SetFocus(%d,%d,absolute)' % (cid, at))
        return True
    except Exception:
        return False
