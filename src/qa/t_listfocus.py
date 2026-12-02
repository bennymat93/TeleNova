# -*- coding: utf-8 -*-
"""6.7.3: the link list keeps the focused row when it refreshes after the background link tests (telescope
listfocus.py). target() is pure; refresh_keep() runs here against a fake Kodi (info labels, built-ins).
Run: python t_listfocus.py"""
import importlib.util
import io
import os
import sys
import types

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib')
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


class Kodi(object):
    """one list (control 50): rows = [(address, label)], focus = raw index; Container.Refresh swaps in `next_rows`
    and - like Kodi when the focused address moved - throws the focus to the top"""

    def __init__(self, rows, focus, next_rows, focus_in_list=True, jump=True):
        self.rows, self.focus, self.next_rows = rows, focus, next_rows
        self.in_list, self.jump, self.calls, self.window = focus_in_list, jump, [], 10025

    def label(self, k):
        import re
        if k == 'Container(50).NumAllItems':
            return str(len(self.rows))
        m = re.match(r'Container\(50\)\.ListItemAbsolute\((\d+)\)\.(FileNameAndPath|Label)$', k)
        if m:
            return self.rows[int(m.group(1))][0 if m.group(2) == 'FileNameAndPath' else 1]
        m = re.match(r'Container\(50\)\.ListItem\.(FileNameAndPath|Label)$', k)
        if m and self.rows:
            return self.rows[self.focus][0 if m.group(1) == 'FileNameAndPath' else 1]
        return ''

    def cond(self, k):
        if k == 'Control.HasFocus(50)':
            return self.in_list
        return False

    def builtin(self, cmd):
        self.calls.append(cmd)
        if cmd == 'Container.Refresh':
            old = self.rows[self.focus] if self.rows else None
            self.rows = self.next_rows
            same = old is not None and self.focus < len(self.rows) and self.rows[self.focus] == old
            if self.jump and not same:
                self.focus = 0
            self.focus = min(self.focus, max(0, len(self.rows) - 1))
        elif cmd.startswith('SetFocus(50,'):
            self.focus = int(cmd.split(',')[1])


class Mon(object):
    def waitForAbort(self, t):
        return False


def run(kodi):
    xbmc = types.ModuleType('xbmc')
    xbmc.getInfoLabel, xbmc.getCondVisibility, xbmc.executebuiltin = kodi.label, kodi.cond, kodi.builtin
    xbmc.Monitor = Mon
    gui = types.ModuleType('xbmcgui')
    gui.getCurrentWindowId = lambda: kodi.window
    gui.Window = lambda _id: types.SimpleNamespace(getFocusId=lambda: 50)
    sys.modules['xbmc'], sys.modules['xbmcgui'] = xbmc, gui
    return F.refresh_keep(Mon(), wait=0.2)


spec = importlib.util.spec_from_file_location('listfocus', os.path.join(LIB, 'listfocus.py'))
F = importlib.util.module_from_spec(spec)
spec.loader.exec_module(F)

rows = [('..', '..')] + [('plugin://t/?msg=%d' % i, 'file %d' % i) for i in range(1, 9)]
t = F.target
check(t('plugin://t/?msg=5', 5, rows) == 5, 'the same row at the same place')
moved = [rows[0], rows[5], rows[1], rows[2], rows[3], rows[4]] + rows[6:]
check(t('plugin://t/?msg=5', 5, moved) == 1 and t('plugin://t/?msg=4', 4, moved) == 5, 'the row moved: it is followed')
check(t('plugin://t/?msg=5', 5, rows[:3]) == 2, 'the row is gone and the list is shorter: the last row')
check(t('plugin://t/?msg=99', 4, rows) == 4, 'the row is gone: the same place')
check(t('plugin://t/?msg=99', 4, [('plugin://t/?msg=1&v=2', 'file 1'), ('plugin://t/?msg=4&v=2', 'file 4')], 'file 4') == 1,
      'the address changed but the label is the same row')
check(t('a', 3, [('a', 'x'), ('b', 'y'), ('a', 'x'), ('c', 'z')]) == 2, 'the same address twice: the nearest')
check(t('a', 2, []) == -1 and t('', None, rows) == 0 and t('', 'x', rows) == 0, 'empty list / nothing known')

k = Kodi(rows, 5, moved)
check(run(k) is True and k.focus == 1 and k.rows[k.focus][1] == 'file 5', 'refresh after the tests: the focus follows the row (was thrown to the top)')
check(k.calls[0] == 'Container.Refresh' and k.calls[-1] == 'SetFocus(50,1,absolute)', 'one refresh, then one SetFocus')
k = Kodi(rows, 6, list(rows))
check(run(k) is True and k.focus == 6 and k.calls == ['Container.Refresh'], 'Kodi kept the place itself: nothing more is done')
k = Kodi(rows, 6, list(rows), jump=True)
k.next_rows = [rows[0]] + [(a + '&t=1', l) for a, l in rows[1:]]
check(run(k) is True and k.focus == 6, 'every address changed (test results in it): back to the same row by its label')
k = Kodi(rows, 7, rows[:4])
check(run(k) is True and k.focus == 3, 'a shorter list: the last row, not the top')
k = Kodi(rows, 4, moved, focus_in_list=False)
check(run(k) is False and k.calls == ['Container.Refresh'], 'focus outside the list (side menu): a plain refresh')
k = Kodi(rows, 4, [])
check(run(k) is False and k.calls == ['Container.Refresh'], 'the list came back empty: nothing to focus')


class Walk(Kodi):
    def builtin(self, cmd):
        Kodi.builtin(self, cmd)
        if cmd == 'Container.Refresh':
            self.focus = 7                       # the viewer walked down while the list was refreshing


k = Walk(rows, 3, moved)
check(run(k) is False and k.focus == 7 and len(k.calls) == 1, 'the viewer moved during the refresh: the focus is left alone')

router = io.open(os.path.join(LIB, 'router.py'), encoding='utf-8').read()
part = router.split('def _refresh_when_done')[1].split('\ndef ')[0]
check('listfocus.refresh_keep(mon)' in part and "executebuiltin('Container.Refresh')" not in part,
      'router: the refresh after the background tests goes through listfocus')

print('\n%s (%d failed)' % ('ALL OK' if not bad else 'FAILED', len(bad)))
sys.exit(1 if bad else 0)
