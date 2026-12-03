# -*- coding: utf-8 -*-
"""6.7.5 (D1, D3, D9): the list of links opens before the link test has finished.
 - nextlink.merge_tested: the early rows take the test's results when it is done by the time a row is pressed
 - router._wait_job(early) / router.play: the picker opens with the matched rows; auto-play still waits
 - router.hub with partial=1: untested rows, marked, the job left running, its id published for find_cancel
 - sources.Finder.start: the same request joins the running search
 - R3 on Kodi: nothing in the engine starts an outside app or a browser to play
Fake Kodi, fake engine, no network. Run: python t_partial_list.py"""
import importlib
import io
import os
import re
import sys
import threading

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tn_fakekodi  # noqa: E402

K = tn_fakekodi.install({30987: 'Link failed - trying link %d of %d', 30988: 'None of the %d links tried could be played',
                         30989: 'Kodi could not play it'})
LIB = os.path.join(tn_fakekodi.ADDON, 'resources', 'lib')
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


def tg(n, **kw):
    return dict({'backend': 'tg', 'chat_id': -100, 'msg_id': n, 'file': 'Film.2019.%d.mkv' % n, 'probe': 'untested',
                 'size': 2 * 1024 ** 3, 'quality': 1080, 'langs': [], 'score': 50.0 - n}, **kw)


def rd(n, **kw):
    return dict({'backend': 'rd', 'url': 'https://addon.example/rd/%d' % n, 'file': 'Film.2019.rd%d.mkv' % n,
                 'probe': 'rd', 'size': 3 * 1024 ** 3, 'quality': 1080, 'langs': [], 'score': 30.0 - n}, **kw)


# ------------------------------------------------------------------ nextlink.merge_tested (pure)
from resources.lib import nextlink as N  # noqa: E402

early = [tg(1), tg(2), tg(3), rd(1)]
final = [tg(3, probe='ok', speed=5000000), tg(1, probe='ok'), rd(1)]
m = N.merge_tested(early, final)
check([N.key(r) for r in m] == [N.key(r) for r in early], 'merge: the rows keep the order the viewer saw')
check(m[0]['probe'] == 'ok' and m[2].get('speed') == 5000000, 'merge: a tested row carries the result of its test')
check(m[1]['probe'] == 'error' and m[1].get('dropped') and early[1]['probe'] == 'untested',
      'merge: a row the test dropped is marked (the early list itself is not changed)')
check(N.chain(m, 1) == [1, 2, 3], 'merge: the pressed row is still tried first, even when the test dropped it')
check(N.chain(m, 0) == [0, 2, 3], 'merge: the chain does not walk into a dropped row by itself')
check(N.merge_tested(early, []) == early and N.merge_tested(early, None) == early and N.merge_tested(None, final) == [],
      'merge: no test result changes nothing')

# ------------------------------------------------------------------ router with a fake engine
sys.argv = ['plugin://plugin.video.telescope/', '7', '']
R = importlib.import_module('resources.lib.router')
rpc = R.rpc
CALLS = []
ENGINE = {'status': [], 'last': None}


def fake_call(method, timeout=None, **p):
    CALLS.append((method, p))
    if method == 'find_start':
        return 'JOB1'
    if method == 'find_status':
        if len(ENGINE['status']) > 1:
            ENGINE['last'] = ENGINE['status'].pop(0)
        else:
            ENGINE['last'] = ENGINE['status'][0]
        return dict(ENGINE['last'], id=p['job'])
    if method == 'find_cancel':
        return True
    if method == 'warm':
        return {'ok': True, 'started': True, 'why': ''}
    if method == 'rd_resolve':
        return {'url': 'https://cdn.example/' + p['cand']['url'].rsplit('/', 1)[-1]}
    if method == 'rd_forget':
        return True
    if method == 'status':
        return {'authorized': True, 'connected': True}
    raise rpc.RPCError('unexpected ' + method)


rpc.call = fake_call
rpc.stream_url = lambda chat, msg, name='': 'http://127.0.0.1:1/stream/%s/%s' % (chat, msg)
R.START_WAIT = 0.05
R.RANGE_CHECK_S = 0          # 7.0.3: no network Range check in this test (t_kodi703.py tests it)


def n_calls(method):
    return len([c for c in CALLS if c[0] == method])


def reset(status, select=(), settings=None):
    del CALLS[:]
    del K.EVENTS[:]
    del K.DIALOGS[:]
    del K.LOG[:]
    K.PROPS.clear()
    K.SELECT[:] = list(select)
    K.SETTINGS.clear()
    K.SETTINGS.update(settings or {})
    ENGINE['status'] = list(status)


PART = {'done': False, 'progress': 70, 'stage': 'probe', 'partial': [tg(1), tg(2), tg(3), rd(1)], 'stats': {'raw': 9}}
BUSY = {'done': False, 'progress': 30, 'stage': 'telegram_search', 'partial': None, 'stats': {}}
DONE = {'done': True, 'progress': 100, 'stage': 'done', 'partial': None, 'stats': {'checks': {'tested': 3, 'ok': 2, 'dead': 1}},
        'result': [tg(3, probe='ok'), tg(1, probe='ok'), rd(1)]}

# _wait_job
reset([BUSY, BUSY, PART, DONE])
rows = R._wait_job('JOB1', 'Film', early=True)
check(rows == PART['partial'] and R.LAST_EARLY == 'JOB1' and n_calls('find_status') == 3,
      '_wait_job(early): returns the matched rows as soon as the engine has them')
reset([BUSY, PART, PART, DONE])
rows = R._wait_job('JOB1', 'Film')
check(rows == DONE['result'] and R.LAST_EARLY is None and n_calls('find_status') == 4,
      '_wait_job: without early it waits for the tested list')
src = io.open(os.path.join(LIB, 'router.py'), encoding='utf-8').read()
wait_src = src.split('def _wait_job(', 1)[1].split('\ndef ', 1)[0]
check('xbmc.sleep(100)' in wait_src and 'xbmc.sleep(200)' not in wait_src, '_wait_job asks every 100 ms (D9)')

# play(): the picker opens on the early rows; the pressed row plays
P = {'type': 'movie', 'title': 'Film', 'year': '2019', 'tmdb': '1'}
# (two kinds of source are listed, so the picker's first line is the source filter: row 2 is line 3)
reset([BUSY, PART, PART], select=[2])          # the test is still running when row 2 is pressed
R.play(dict(P))
labels = [it.label2 for it in K.DIALOGS[0][1]] if K.DIALOGS else []
check(len(K.DIALOGS) == 1 and len(K.DIALOGS[0][1]) == 5 and 'Film.2019.2.mkv' in labels[2],
      'play: the picker opens with the 4 matched rows before the link test ended')
check(('resolved', True, 'http://127.0.0.1:1/stream/-100/2') in K.EVENTS, 'play: the pressed (untested) row is played')
warm = [c[1] for c in CALLS if c[0] == 'warm']
check(warm[:1] == [{'chat': -100, 'msg': 1}] and {'chat': -100, 'msg': 2} in warm,
      'play: the first Telegram row is warmed when the list opens, the pressed row when it is pressed (D3): %s' % warm)
check(n_calls('find_cancel') == 0, 'play: the search is not cancelled - it goes on testing')
perf = [ln.split(' ')[1] for ln in K.LOG if ln.startswith('[TN-PERF]')]
check(perf == ['stage=click', 'stage=list_partial', 'stage=picked', 'stage=resolved'], 'play: the timing lines: %s' % perf)
check(not any('http' in ln or 'Film' in ln for ln in K.LOG if ln.startswith('[TN-PERF]')), 'no address or name in a timing line')

# play(): the test finished while the viewer was reading - the chain uses its results
seen = {}
real_chain = R._play_chain


def spy(rows_, at, want, item, watch_cls=None):
    seen['rows'], seen['at'] = rows_, at
    return real_chain(rows_, at, want, item, watch_cls)


R._play_chain = spy
reset([PART, DONE], select=[2])
R.play(dict(P))
check(seen['at'] == 1 and [r.get('probe') for r in seen['rows']] == ['ok', 'error', 'ok', 'rd'],
      'play: by the press the test was done - the rows of the chain carry its verdicts: %s' % [r.get('probe') for r in seen['rows']])
check(('resolved', True, 'http://127.0.0.1:1/stream/-100/2') in K.EVENTS, 'play: the pressed row is still the one that is tried first')
reset([PART, PART], select=[1])
R.play(dict(P))
check([r.get('probe') for r in seen['rows']] == ['untested', 'untested', 'untested', 'rd'],
      'play: a test that is still running leaves the early rows as they are')

# play(): closing the picker
reset([PART, PART], select=[-1])
R.play(dict(P))
check(K.EVENTS[-1] == ('resolved', False, ''), 'play: closing the picker ends cleanly (nothing is played)')

# play(): auto-play needs a tested first row - it waits for the full list
reset([BUSY, PART, PART, DONE], select=[], settings={'autoplay': 'true'})
R.play(dict(P))
check(not K.DIALOGS and ('resolved', True, 'http://127.0.0.1:1/stream/-100/3') in K.EVENTS,
      'auto-play: waits for the link test and plays the best tested row, no picker')
perf = [ln.split(' ')[1] for ln in K.LOG if ln.startswith('[TN-PERF]')]
check('stage=list_full' in perf and 'stage=list_partial' not in perf, 'auto-play: the full list is what it timed: %s' % perf)
R._play_chain = real_chain

# a Real-Debrid link Kodi could not play: its resolved address is dropped for the next press


class Watch(object):
    script = []

    def __init__(self):
        self.state = Watch.script.pop(0) if Watch.script else ''

    def isPlaying(self):
        return False

    def play(self, path, item=None):
        K.EVENTS.append(('play', path))
        Watch.keep = Watch.script.pop(0) if Watch.script else ''


class Watch2(Watch):
    def play(self, path, item=None):
        Watch.play(self, path, item)


reset([DONE])
Watch.script = ['error', 'ok']
R._play_chain([rd(1), rd(2)], 0, {}, lambda path: K.Item('t', path=path), watch_cls=Watch2)
forgot = [c[1] for c in CALLS if c[0] == 'rd_forget']
check(len(forgot) == 1 and forgot[0]['cand']['url'].endswith('/rd/1') and ('play', 'https://cdn.example/2') in K.EVENTS,
      'a Real-Debrid link Kodi could not play is forgotten, the next link starts')

# ------------------------------------------------------------------ hub: partial=1
HP = {'type': 'movie', 'tmdb': '1', 'title': 'Film', 'year': '2019', 'fast': '1'}
reset([BUSY, PART, PART, DONE])
R.hub(dict(HP, partial='1'))
rows_ = [e for e in K.EVENTS if e[0] == 'row']
check(len(rows_) == 4 and n_calls('find_status') == 2, 'hub partial=1: the 4 matched rows, as soon as the engine has them')
check(all(e[2].info.get('plot', '').endswith('\ntested=0') for e in rows_) and
      [e[2].props.get('tested') for e in rows_] == ['0', '0', '0', '1'],
      'hub partial=1: every row says tested=0 in its plot; the item property is 0 for the untested Telegram rows')
check(n_calls('find_cancel') == 0, 'hub partial=1: the job is left running (it goes on testing)')
check(K.PROPS.get(R.HUB_JOB) == 'JOB1' and K.PROPS.get(R.HUB_PARTIAL) == '1',
      'hub partial=1: the job id and "partial" are published for the reader (find_cancel)')
check(rows_[0][1] == 'http://127.0.0.1:1/stream/-100/1' and 'mode=playrd' in rows_[3][1] and 'job=JOB1' in rows_[3][1],
      'hub partial=1: the rows are playable inside Kodi (engine stream / playrd with its list)')
check(n_calls('warm') == 0, 'hub partial=1: nothing is warmed for an untested list')

reset([BUSY, PART, PART, DONE])
R.hub(dict(HP))
rows_ = [e for e in K.EVENTS if e[0] == 'row']
check(len(rows_) == 3 and n_calls('find_status') == 4 and K.PROPS.get(R.HUB_PARTIAL) == '0',
      'hub without partial: waits for the tested list, as before')
check(not any('tested=0' in e[2].info.get('plot', '') for e in rows_) and
      [e[2].props.get('tested') for e in rows_] == ['1', '1', '1'], 'hub without partial: no row is marked untested')
check([c[1] for c in CALLS if c[0] == 'warm'] == [{'chat': -100, 'msg': 3}], 'hub: the first Telegram row of the tested list is warmed')

reset([BUSY, BUSY, DONE])
R.hub(dict(HP, partial='1'))
check(len([e for e in K.EVENTS if e[0] == 'row']) == 3 and K.PROPS.get(R.HUB_PARTIAL) == '0',
      'hub partial=1 when the test finished first: the tested list, marked as such')

# ------------------------------------------------------------------ the same request joins the running search
from resources.lib import sources as S  # noqa: E402

f = S.Finder.__new__(S.Finder)
f.jobs = {}
gate = threading.Event()
ran = []


def slow_find(target, job):
    ran.append(target)
    gate.wait(5)
    return []


f.find = slow_find
f.log = lambda *a: None
T = {'type': 'movie', 'tmdb': '1', 'title': 'Film', 'opts': {'probe_count': 6}}
a = f.start(dict(T))
b = f.start(dict(T))
c = f.start(dict(T, tmdb='2'))
d = f.start(dict(T, refresh=True))
check(a == b, 'Finder.start: the same request while the search runs joins it (one search, not two)')
check(c != a and d != a, 'Finder.start: another title, or "search again", is its own search')
f.jobs[a].cancel = True
e = f.start(dict(T))
check(e != a, 'Finder.start: a cancelled search is never joined')
gate.set()
for j in list(f.jobs.values()):
    for _ in range(200):
        if j.done:
            break
        threading.Event().wait(0.01)
g = f.start(dict(T))
check(g not in (a, e), 'Finder.start: a finished search is not joined (the cache answers the new one)')
gate.set()

# ------------------------------------------------------------------ R1 / R3 on Kodi: playback stays inside Kodi
hits = []
for name in sorted(os.listdir(LIB)):
    if not name.endswith('.py'):
        continue
    text = io.open(os.path.join(LIB, name), encoding='utf-8').read()
    for rx in (r'StartAndroidActivity', r'\bwebbrowser\b', r'os\.startfile', r'System\.Exec', r'subprocess\.(Popen|call|run)\([^)]*(vlc|mxplayer|browser)'):
        if re.search(rx, text, re.I):
            hits.append('%s: %s' % (name, rx))
check(not hits, 'the engine never starts an outside app or a browser to play: %s' % hits)
play_src = src.split('def _play_chain(', 1)[1].split('\nHIDDEN_WHY', 1)[0]
check('setResolvedUrl' in play_src and 'watch.play(path, item(path))' in play_src and 'executebuiltin' not in play_src,
      'a picked link is handed to Kodi\'s own player (setResolvedUrl / xbmc.Player.play)')
bad_rows = [r for r in (tg(1, probe='bad-container'), tg(2, probe='error'), tg(3, probe='mismatch')) if N.good(r)]
check(not bad_rows, 'a row whose test said "cannot be played" is never chosen by itself (R1)')

print('FAILED: %d' % len(bad) if bad else 'ALL OK (0 failed)')
sys.exit(1 if bad else 0)
