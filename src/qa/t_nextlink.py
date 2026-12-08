# -*- coding: utf-8 -*-
"""6.7.4: a link that does not start is followed by the next good one (telescope nextlink.py + router._play_chain).
nextlink is pure; router._play_chain / playrd run here against fake Kodi modules and a fake engine.
Run: python t_nextlink.py"""
import importlib
import importlib.util
import io
import os
import sys
import types

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
ADDON = os.path.join(HERE, '..', 'plugin.video.telescope')
LIB = os.path.join(ADDON, 'resources', 'lib')
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


# ------------------------------------------------------------------ nextlink.py (pure)
spec = importlib.util.spec_from_file_location('nextlink_pure', os.path.join(LIB, 'nextlink.py'))
N = importlib.util.module_from_spec(spec)
spec.loader.exec_module(N)


def rd(n, **kw):
    return dict({'backend': 'rd', 'url': 'https://addon.example/rd/%d' % n, 'file': 'film.%d.mkv' % n, 'probe': 'rd'}, **kw)


def tg(n, **kw):
    return dict({'backend': 'tg', 'chat_id': -100, 'msg_id': n, 'file': 'tg.%d.mkv' % n, 'probe': 'ok'}, **kw)


rows = [tg(1), rd(1), rd(2), rd(3), rd(4), rd(5), rd(6), rd(7)]
check(N.CAP == 5, 'the cap is 5 links for one press')
check(N.chain(rows, 1) == [1, 2, 3, 4, 5], 'chain: the chosen row and the four after it')
check(N.chain(rows, 0) == [0, 1, 2, 3, 4], 'chain: from the top')
check(N.chain(rows, 6) == [6, 7], 'chain: never wraps to the rows above (no loop)')
check(N.chain(rows, 7) == [7], 'chain: the last row has nothing after it')
check(N.chain(rows, 8) == [] and N.chain(rows, -1) == [] and N.chain([], 0) == [] and N.chain(rows, None) == [],
      'chain: an index outside the list gives nothing')
check(N.chain(rows, 1, cap=2) == [1, 2] and N.chain(rows, 1, cap=0) == [1], 'chain: cap respected, the chosen row always tried')
mixed = [rd(1), rd(2, notgood=['trailer']), rd(3, probe='error'), rd(4, probe='mismatch'), rd(5, probe='bad-container'),
         rd(1), rd(6), {'backend': 'rd', 'file': 'no link'}, rd(7, probe='untested')]
check(N.chain(mixed, 0) == [0, 6, 8], 'chain: not-good rows, failed tests, the same link again and rows without a link are skipped')
check(N.chain(mixed, 1) == [1, 5, 6, 8], 'chain: the chosen row is tried even when it is marked not good')
check(len(set(N.chain(rows, 0))) == len(N.chain(rows, 0)) and N.chain(rows, 0) == sorted(N.chain(rows, 0)),
      'chain: every link once, always forward')
check(N.key(rd(3)) == 'u:https://addon.example/rd/3' and N.key(tg(9)) == 'tg:-100:9', 'key: address / Telegram message')
check(N.key({'rd': {'hash': 'ABC', 'idx': 2}}) == 'h:abc:2' and N.key({'rd': {'torrent': 'T1'}}) == 't:T1' and N.key({}) == ''
      and N.key(None) == '', 'key: account entries, and nothing for a row without a link')
check(N.find(rows, {'url': 'https://addon.example/rd/3', 'file': 'x'}) == 3 and N.find(rows, {'url': 'nope'}) == -1
      and N.find(rows, {}) == -1 and N.find(None, rd(1)) == -1, 'find: the played item is found in its list by its link')
check(N.good(rd(1)) and not N.good(rd(1, notgood=['year'])) and not N.good(rd(1, probe='error')) and N.good(tg(1)),
      'good: nothing against the row and its test did not fail')


class Boom(Exception):
    pass


def opener_for(fail):
    seen = []

    def opener(row):
        seen.append(row.get('file'))
        if row.get('file') in fail:
            raise Boom('refused ' + row['file'])
        return 'play://' + row['file']
    return opener, seen


notes = []
op, seen = opener_for({'film.1.mkv', 'film.2.mkv'})
order = N.chain(rows, 1)
path, pos, failed = N.walk(rows, order, op, lambda n, total, exc: notes.append((n, total, str(exc))), errors=(Boom,))
check(path == 'play://film.3.mkv' and pos == 2 and len(failed) == 2, 'walk: the third link opens after two failures')
check(notes == [(2, 5, 'refused film.1.mkv'), (3, 5, 'refused film.2.mkv')], 'walk: the notice counts "link n of total"')
check(seen == ['film.1.mkv', 'film.2.mkv', 'film.3.mkv'], 'walk: every link asked once, nothing after the one that opened')
notes = []
op, seen = opener_for(set(r['file'] for r in rows))
path, pos, failed = N.walk(rows, order, op, lambda n, total, exc: notes.append(n), errors=(Boom,))
check(path is None and pos == 5 and len(failed) == 5 and len(seen) == 5, 'walk: five failures and it stops (cap, no loop)')
check(notes == [2, 3, 4, 5], 'walk: no "trying the next" after the last link')
op, seen = opener_for(set())
path, pos, failed = N.walk(rows, order, op, None, start=3, errors=(Boom,))
check(path == 'play://film.4.mkv' and pos == 3 and seen == ['film.4.mkv'], 'walk: goes on from a given place (after a playback error)')
path, pos, failed = N.walk(rows, order, lambda r: '', None, errors=(Boom,))
check(path is None and len(failed) == 5, 'walk: an empty address is a failure too')
try:
    N.walk(rows, order, lambda r: 1 // 0, None, errors=(Boom,))
    check(False, 'walk: an unexpected error is not swallowed')
except ZeroDivisionError:
    check(True, 'walk: an unexpected error is not swallowed')
path, pos, failed = N.walk(rows, order, opener_for({'film.1.mkv'})[0], lambda *a: 1 // 0, errors=(Boom,))
check(path == 'play://film.2.mkv', 'walk: a notice that fails never stops the next link')
check(N.walk(rows, [], op, None) == (None, 0, []), 'walk: nothing to try')

# ------------------------------------------------------------------ router._play_chain / playrd with a fake Kodi
EVENTS = []
STRINGS = {30987: 'Link failed - trying link %d of %d', 30988: 'None of the %d links tried could be played',
           30989: 'Kodi could not play it', 30172: 'Real-Debrid link failed, trying the next source'}


class FakeAddon(object):
    def __init__(self, *a, **k):
        pass

    def getAddonInfo(self, k):
        return {'id': 'plugin.video.telescope', 'name': 'TeleScope', 'path': ADDON, 'profile': ADDON, 'version': '0',
                'icon': '', 'fanart': ''}.get(k, '')

    def getSetting(self, k):
        return ''

    def getSettingBool(self, k):
        return False

    def getLocalizedString(self, i):
        return STRINGS.get(int(i), 'S%d' % int(i))

    def setSetting(self, k, v):
        pass


class FakeDialog(object):
    def notification(self, heading, msg, *a, **k):
        EVENTS.append(('note', msg))


class FakeBG(object):
    def create(self, *a, **k):
        pass

    def update(self, *a, **k):
        pass

    def close(self):
        pass


class FakeItem(object):
    def __init__(self, label='', label2='', path='', offscreen=True):
        self.label, self.path = label, path

    def setContentLookup(self, v):
        pass

    def setInfo(self, *a, **k):
        pass

    def setArt(self, *a, **k):
        pass

    def setProperty(self, *a, **k):
        pass

    def getVideoInfoTag(self):
        return types.SimpleNamespace(**dict((n, lambda *a, **k: None) for n in (
            'setTitle', 'setYear', 'setMediaType', 'setTvShowTitle', 'setSeason', 'setEpisode', 'setPlot',
            'setOriginalTitle', 'setDuration', 'setGenres', 'setRating', 'setPremiered', 'setIMDBNumber', 'setUniqueIDs')))


class FakeMonitor(object):
    def waitForAbort(self, t=0):
        return False

    def abortRequested(self):
        return False


class FakePlayer(object):
    def __init__(self, *a, **k):
        pass

    def play(self, path, item=None):
        EVENTS.append(('play', path))


xbmc = types.ModuleType('xbmc')
xbmc.Player, xbmc.Monitor = FakePlayer, FakeMonitor
xbmc.LOGDEBUG, xbmc.LOGINFO, xbmc.LOGWARNING, xbmc.LOGERROR, xbmc.ISO_639_1 = 0, 1, 2, 3, 0
xbmc.log = lambda *a, **k: None
xbmc.getInfoLabel = lambda k: '20.2' if 'BuildVersion' in k else ''
xbmc.getLanguage = lambda *a, **k: 'en'
xbmc.getCondVisibility = lambda k: False
xbmc.executebuiltin = lambda *a, **k: None
xbmc.sleep = lambda ms: None
xbmc.translatePath = lambda p: p
xbmcgui = types.ModuleType('xbmcgui')
xbmcgui.Dialog, xbmcgui.DialogProgressBG, xbmcgui.DialogProgress, xbmcgui.ListItem = FakeDialog, FakeBG, FakeBG, FakeItem
xbmcgui.WindowDialog = object
xbmcgui.Window = lambda *a: types.SimpleNamespace(getProperty=lambda k: '', setProperty=lambda k, v: None,
                                                  clearProperty=lambda k: None)
for n in ('NOTIFICATION_INFO', 'NOTIFICATION_WARNING', 'NOTIFICATION_ERROR'):
    setattr(xbmcgui, n, n)
xbmcplugin = types.ModuleType('xbmcplugin')
xbmcplugin.setResolvedUrl = lambda handle, ok, item: EVENTS.append(('resolved', ok, getattr(item, 'path', '')))
xbmcaddon = types.ModuleType('xbmcaddon')
xbmcaddon.Addon = FakeAddon
xbmcvfs = types.ModuleType('xbmcvfs')
xbmcvfs.translatePath = lambda p: p
xbmcvfs.exists = lambda p: os.path.exists(p)
xbmcvfs.mkdirs = lambda p: True
xbmcvfs.mkdir = lambda p: True
for m in (xbmc, xbmcgui, xbmcplugin, xbmcaddon, xbmcvfs):
    sys.modules[m.__name__] = m

sys.path.insert(0, ADDON)
sys.argv = ['plugin://plugin.video.telescope/', '7', '']
R = None
try:
    R = importlib.import_module('resources.lib.router')
except Exception as exc:            # the import needs more of Kodi than this fake has: the source checks below still run
    print('router not importable here: %s: %s' % (type(exc).__name__, exc))
check(R is not None, 'router imports against the fake Kodi')

if R is not None:
    rpc = R.rpc
    DEAD = set()
    JOBS = {}

    def fake_call(method, timeout=None, **p):
        if method == 'rd_resolve':
            u = p['cand'].get('url') or ''
            if u in DEAD:
                raise rpc.RPCError('placeholder video (add-on)' if u.endswith('/2') else 'not cached at Real-Debrid')
            return {'url': 'https://cdn.example/' + u.rsplit('/', 1)[-1]}
        if method == 'find_status':
            if p['job'] not in JOBS:
                raise rpc.RPCError('unknown job')
            return {'done': True, 'result': JOBS[p['job']]}
        raise rpc.RPCError('unexpected ' + method)
    rpc.call = fake_call
    rpc.stream_url = lambda chat, msg, name='': 'http://127.0.0.1:1/stream/%s/%s' % (chat, msg)
    R.START_WAIT = 0.05
    R.RANGE_CHECK_S = 0          # 7.0.3: the remote Range check is tested in t_kodi703.py (no network here)

    class Watch(object):
        """the Kodi player as the plugin sees it: `script` = what becomes of each started link, in order"""
        script = []

        def __init__(self):
            self.state = Watch.script.pop(0) if Watch.script else ''

        def play(self, path, item=None):
            EVENTS.append(('play', path))
            self.state = Watch.script.pop(0) if Watch.script else ''
    saved_state = {}

    class Watch2(Watch):
        # router clears .state before play(): the scripted answer of the new link is put back after it
        def play(self, path, item=None):
            Watch.play(self, path, item)
            saved_state['s'] = self.state

    def run(rows_, at, script=(), dead=()):
        del EVENTS[:]
        DEAD.clear()
        DEAD.update(dead)
        Watch.script = list(script)
        R._play_chain(rows_, at, {}, lambda path: FakeItem('t', path=path), watch_cls=Watch2)
        return list(EVENTS)

    def U(n):
        return 'https://addon.example/rd/%d' % n

    ev = run(rows, 1, ['ok'])
    check(ev == [('resolved', True, 'https://cdn.example/1')], 'a link that works: played, no notice, nothing else started')
    ev = run(rows, 1, ['ok'], dead=[U(1), U(2)])
    check([e for e in ev if e[0] == 'resolved'] == [('resolved', True, 'https://cdn.example/3')],
          'two dead Real-Debrid links (one a stand-in video): the third is played')
    notes = [e[1] for e in ev if e[0] == 'note']
    check(len(notes) == 2 and 'link 2 of 5' in notes[0] and 'link 3 of 5' in notes[1] and 'placeholder' in notes[1],
          'the notice says which link of how many, with the reason: %s' % notes)
    ev = run(rows, 1, [], dead=[U(n) for n in range(1, 8)])
    check(('resolved', False, '') in ev and not [e for e in ev if e[0] == 'play'], 'five dead links: playback fails cleanly')
    check(len([e for e in ev if e[0] == 'note']) == 5 and 'None of the 5' in ev[-2][1],
          'four "trying the next" notices and one closing notice, then it stops (no loop)')
    ev = run(rows, 7, [], dead=[U(7)])
    check(ev[-1] == ('resolved', False, '') and len([e for e in ev if e[0] == 'note']) == 1 and 'not cached' in ev[0][1],
          'a single dead link: its reason and a clean failure')
    ev = run(rows, 0, ['ok'])
    check(ev == [('resolved', True, 'http://127.0.0.1:1/stream/-100/1')], 'a Telegram row is played from the engine')
    # Kodi reports a playback error after the link was handed over: the next ones are started
    ev = run(rows, 1, ['error', 'error', 'ok'])
    check([e for e in ev if e[0] in ('resolved', 'play')] ==
          [('resolved', True, 'https://cdn.example/1'), ('play', 'https://cdn.example/2'), ('play', 'https://cdn.example/3')],
          'playback error twice: links 2 and 3 are started, the third plays')
    check([e[1] for e in ev if e[0] == 'note'][0].startswith('Link failed - trying link 2 of 5 - Kodi could not play it'),
          'the playback error has its own notice')
    ev = run(rows, 1, ['error'] * 9)
    check(len([e for e in ev if e[0] == 'play']) == 4 and 'cdn.example/5' in [e for e in ev if e[0] == 'play'][-1][1],
          'playback errors all the way: 5 links in all, then it stops (no loop)')
    check(ev[-1][0] == 'note' and 'None of the 5' in ev[-1][1] and 'Kodi could not play it' in ev[-1][1] and
          len([e for e in ev if e[0] == 'note' and 'None of the' in e[1]]) == 1,
          'the last link fails inside Kodi too: one closing notice')
    ev = run(rows, 6, ['error', 'error'])
    check([e for e in ev if e[0] == 'play'] == [('play', 'https://cdn.example/7')] and 'None of the 2' in ev[-1][1],
          'a chain of two, both fail inside Kodi: the closing notice')
    ev = run(rows, 6, ['error', 'ok'])
    check(ev[-1] == ('play', 'https://cdn.example/7'), 'the last link plays: no closing notice')

    class Late(Watch2):
        # "stopped" (the video before / the tail of the failed link) is reported first, the error a moment later
        def __init__(self):
            self.reads = 0
            Watch2.__init__(self)

        def _get(self):
            self.reads += 1
            return 'stopped' if self._s == 'late-error' and self.reads < 4 else                 ('error' if self._s == 'late-error' else self._s)

        def _set(self, v):
            self._s, self.reads = v, 0
        state = property(_get, _set)
    del EVENTS[:]
    DEAD.clear()
    Watch.script = ['late-error', 'ok']
    R.START_WAIT = 5
    R._play_chain(rows, 1, {}, lambda path: FakeItem('t', path=path), watch_cls=Late)
    R.START_WAIT = 0.05
    check([e for e in EVENTS if e[0] == 'play'] == [('play', 'https://cdn.example/2')],
          'a "stopped" that is followed by an error does not end the failover')
    ev = run(rows, 1, ['stopped', 'ok'])
    check(ev == [('resolved', True, 'https://cdn.example/1')], 'a link the viewer stopped is never replaced')
    ev = run(rows, 1, ['', 'ok'])
    check(ev == [('resolved', True, 'https://cdn.example/1')], 'no word from the player within the wait: hands off')
    ev = run(rows, 1, ['error', 'ok'], dead=[U(2), U(3)])
    check([e for e in ev if e[0] == 'play'] == [('play', 'https://cdn.example/4')] and
          len([e for e in ev if e[0] == 'note']) == 3, 'playback error, then two dead links: the fourth link is started')
    ev = run(rows, 6, ['error', 'error'], dead=[U(7)])
    check(not [e for e in ev if e[0] == 'play'] and 'None of the 2' in ev[-1][1], 'the list ended after a playback error: one closing notice')
    ev = run([rd(1)], 0, ['error'])
    check(ev == [('resolved', True, 'https://cdn.example/1')], 'one link only: no watcher, the plugin returns at once')

    # V10 P6: flag race - Kodi gets a slow link after RACE_LOOK_S; no byte for RACE_FB_S = the next link when it answers
    import time as _t
    calls = []
    old_call, old_rc = rpc.call, R.range_check

    def race_call(method, timeout=None, **p):
        calls.append(method)
        if method == 'rd_second':
            return {'ready': SECOND[0], 'mine': True}
        return True if method == 'rd_forget' else old_call(method, timeout, **p)
    SECOND, DELAY = [True], {}

    def race_rc(u, t=0, opener=None):
        d, v = DELAY.get(u.rsplit('/', 1)[-1], (0, 'ok'))
        _t.sleep(min(d, t))
        return 'slow' if d > t else v
    check(not R._race_on(), 'flag race ships off')
    rpc.call, R.range_check, R._race_on = race_call, race_rc, lambda: True
    FakeMonitor.waitForAbort = lambda self, t=0: _t.sleep(0.02) or False      # (a busy loop would starve the threads)
    R.RANGE_CHECK_S, R.RACE_LOOK_S, R.RACE_FB_S, R.START_WAIT = 2, 0.1, 0.6, 5
    DELAY['1'] = (9, '')
    t0 = _t.time()
    ev = run(rows, 1, ['', 'ok'])
    check([e for e in ev if e[0] in ('resolved', 'play')] == [('resolved', True, 'https://cdn.example/1'), ('play', 'https://cdn.example/2')] and
          'rd_forget' not in calls, 'race: no byte - the second link takes over, neither link is forgotten: %s %s' % (ev, calls))
    check(_t.time() - t0 < 4, 'race: at the first-byte deadline, not at the end of the wait')
    del calls[:]
    SECOND[0] = False
    ev = run(rows, 1, ['', 'ok'])
    check([e for e in ev if e[0] == 'play'] == [], 'race: the second link is not ready: the slow one is kept')
    SECOND[0] = True
    del calls[:]
    DELAY['1'] = (0.4, 'ok')
    ev = run(rows, 1, ['', 'ok'])
    check([e for e in ev if e[0] == 'play'] == [] and calls.count('rd_second') == 1 and calls.count('rd_forget') == 1, 'race: the pressed link answered: it stays, the second one is deleted: %s' % calls)
    del calls[:]
    DELAY['1'] = (0, 'dead: HTTP 404')
    ev = run(rows, 1, ['ok'])
    check(('resolved', True, 'https://cdn.example/2') in ev and 'rd_second' not in calls, 'race: a refusal is still caught before Kodi gets the link')
    DELAY.clear()
    rpc.call, R.range_check, R._race_on = old_call, old_rc, lambda: False
    FakeMonitor.waitForAbort = lambda self, t=0: False
    R.RANGE_CHECK_S, R.START_WAIT = 0, 0.05

    # playrd: the hub row finds its list through the job
    JOBS['j1'] = rows

    def playrd(params, script=(), dead=()):
        del EVENTS[:]
        DEAD.clear()
        DEAD.update(dead)
        Watch.script = list(script)
        old = R._StartWatch
        R._StartWatch = Watch2
        try:
            R.playrd(params)
        finally:
            R._StartWatch = old
        return list(EVENTS)
    import json
    s2 = json.dumps({'url': U(2), 'file': 'film.2.mkv'})
    ev = playrd({'s': s2, 'job': 'j1', 'name': 'x'}, ['ok'], dead=[U(2)])
    check(('resolved', True, 'https://cdn.example/3') in ev and 'link 2 of 5' in ev[0][1],
          'playrd: a dead hub row is followed by the next row of its list')
    ev = playrd({'s': s2, 'name': 'x'}, [], dead=[U(2)])
    check(ev[-1] == ('resolved', False, '') and len(ev) == 2, 'playrd without a list: this one link, as before')
    ev = playrd({'s': s2, 'job': 'gone', 'name': 'x'}, ['ok'])
    check(ev == [('resolved', True, 'https://cdn.example/2')], 'playrd: a forgotten search does not stop a good link')
    ev = playrd({'s': '{bad json', 'name': 'x'})
    check(ev[-1] == ('resolved', False, ''), 'playrd: a broken address fails cleanly')

# ------------------------------------------------------------------ the source
src = io.open(os.path.join(LIB, 'router.py'), encoding='utf-8').read()
play_part = src.split('\ndef play(p):')[1].split('\nclass _StartWatch')[0]
check('_play_chain(sources, choice, want, item)' in play_part and 'range(choice' not in play_part,
      'router.play hands the chosen row to _play_chain')
hub_part = src.split('\ndef hub(p):')[1].split('\nMODES = ')[0]
check("mode='playrd'" in hub_part and 'job=job' in hub_part, 'hub rows of Real-Debrid carry the search they came from')
chain_part = src.split('\ndef _play_chain(')[1].split('\nHIDDEN_WHY')[0]
check("watch.state != 'error'" in chain_part and 'nextlink.chain(rows, at)' in chain_part,
      '_play_chain: only a playback error starts the next link; the order comes from nextlink.chain')
for code in ('en_gb', 'he_il', 'ru_ru'):
    po = io.open(os.path.join(ADDON, 'resources', 'language', 'resource.language.' + code, 'strings.po'),
                 encoding='utf-8').read()
    blocks = dict((b.split('"', 1)[0], b) for b in po.split('msgctxt "#')[1:])
    ok = all(k in blocks for k in ('30987', '30988', '30989'))
    if ok and code != 'en_gb':
        ok = all('msgstr ""' not in blocks[k] for k in ('30987', '30988', '30989'))
    ok = ok and blocks['30987'].count('%d') == (2 if code == 'en_gb' else 4) and \
        blocks['30988'].count('%d') == (1 if code == 'en_gb' else 2)
    check(ok, 'strings 30987-30989 in %s, with their numbers' % code)

print('FAILED: %d' % len(bad) if bad else 'ALL OK (0 failed)')
sys.exit(1 if bad else 0)
