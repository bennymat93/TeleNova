# -*- coding: utf-8 -*-
"""V7.1 part R: resources/lib/supervisor.py without Kodi - fake monitor, fake clock, real threads (short waits)."""
import importlib.util, io, os, sys, threading, time

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('supervisor', os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib', 'supervisor.py'))
sup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sup)
bad = []
n = [0]


def check(cond, what):
    n[0] += 1
    if not cond:
        bad.append(what)
        print('FAIL', what)


class Mon(object):
    """waitForAbort sleeps only `scale` of the asked time; aborts after `limit` waits or when abort is set"""

    def __init__(self, limit=None, scale=0.0):
        self.abort, self.waits, self.limit, self.scale = False, [], limit, scale

    def abortRequested(self):
        return self.abort

    def waitForAbort(self, t=0):
        self.waits.append(t)
        if self.scale:
            time.sleep(t * self.scale)
        if self.limit is not None and len(self.waits) >= self.limit:
            self.abort = True
        return self.abort


logs = []
log = lambda m, lvl=None: logs.append(m)

# setting_num
get = {'a': '', 'b': 'x', 'c': '12.0', 'd': '6', 'e': None, 'f': '-3', 'g': '999'}.get
check([sup.setting_num(get, k, 12, 1, 168) for k in 'abcdefg'] == [12, 12, 12, 6, 12, 1, 168], 'setting_num never raises, clamps')
check(sup.setting_num(lambda k: 1 / 0, 'x', 7) == 7, 'setting_num: a getter that raises -> default')

# OnceLog
o = sup.OnceLog(log)
check(o('iptv', ValueError('bad')) and not o('iptv', ValueError('bad')) and o('iptv', ValueError('other')), 'OnceLog logs each message once')
check(len(logs) == 2, 'OnceLog wrote 2 lines')
check(sup.OnceLog(lambda m, l=None: 1 / 0)('x', 'y'), 'a broken log function never escapes')

# safe_call
check(sup.safe_call('x', lambda: 1 / 0, default='d', log=log) == 'd' and sup.safe_call('y', lambda a: a * 2, args=(4,)) == 8, 'safe_call')

# loop: the main() tail - a tick that raises (bad setting, iptv.sources() broken) keeps the loop alive
logs[:] = []
calls = [0]


def tick():
    calls[0] += 1
    if calls[0] in (2, 3, 4):
        raise ValueError("invalid literal for int() with base 10: 'x'")
    return 30


m = Mon(limit=6)
ran = sup.loop(m, tick, name='iptv', on_error_wait=60, log=log)
check(ran == 6 and m.waits == [30, 60, 60, 60, 30, 30], 'loop survives raising ticks, waits 60 s after an error: %r' % m.waits)
check(len(logs) == 1, 'loop logs the same error once (got %d)' % len(logs))
m2 = Mon(limit=3)
sup.loop(m2, lambda: None)
sup.loop(Mon(limit=2), lambda: float('nan'))
check(m2.waits == [30, 30, 30], 'a tick returning None / NaN never busy-loops')
m3 = Mon()
m3.abort = True
check(sup.loop(m3, tick) == 0, 'abort before start -> no tick')

# later: the job runs, an exception is logged, abort skips it
logs[:] = []
done = threading.Event()
sup.later(Mon(), 1, done.set).join(2)
check(done.is_set(), 'later runs the job')
sup.later(Mon(), 1, lambda: 1 / 0, name='clip', log=log).join(2)
check(any('clip' in x for x in logs), 'later logs a failing job by name')
skipped = threading.Event()
ma = Mon()
ma.abort = True
sup.later(ma, 1, skipped.set).join(2)
check(not skipped.is_set(), 'later: Kodi closing -> the job is skipped')

# Supervisor: restart with back-off, give up after max_restarts, done workers stay done, stale detection
logs[:] = []
runs = [0]


def flaky(beat):
    runs[0] += 1
    beat()
    if runs[0] < 3:
        raise RuntimeError('socket closed')


ms = Mon(scale=0.001)
s = sup.Supervisor(ms, log=log, backoff=(5, 15))
s.add('rpc', flaky)
deadline = time.time() + 3
while s.workers['rpc']['state'] != 'done' and time.time() < deadline:
    time.sleep(0.01)
check(runs[0] == 3 and s.workers['rpc']['state'] == 'done', 'a failing worker is restarted until it works (runs %d)' % runs[0])
check(ms.waits[:2] == [5, 15], 'restart back-off 5 s, 15 s: %r' % ms.waits)

always = [0]


def broken(beat):
    always[0] += 1
    raise RuntimeError('always')


s2 = sup.Supervisor(Mon(scale=0.0001), log=log, max_restarts=3)
s2.add('bad', broken)
deadline = time.time() + 3
while s2.workers['bad']['state'] not in ('gave_up', 'failed') and time.time() < deadline:
    time.sleep(0.01)
check(s2.workers['bad']['state'] == 'gave_up' and always[0] == 4, 'gives up after max_restarts in an hour (runs %d)' % always[0])

mq = Mon()
s3 = sup.Supervisor(mq, log=log)
s3.add('once', lambda beat: 1 / 0, restart=False)
time.sleep(0.05)
check(s3.status()['once']['state'] == 'failed' and 'division' in s3.status()['once']['error'], 'restart=False -> failed, error kept')

now = [1000.0]
gate = threading.Event()
s4 = sup.Supervisor(Mon(), clock=lambda: now[0])
s4.add('stuck', lambda beat: gate.wait(2))
now[0] += 120
check(s4.stale(60) == ['stuck'], 'a worker that stopped beating is reported stale')
s4.beat('stuck')
check(s4.stale(60) == [], 'a heartbeat clears it')
gate.set()

ab = Mon()
s5 = sup.Supervisor(ab, log=log)
ab.abort = True
s5.add('x', lambda beat: 1 / 0)
time.sleep(0.05)
check(s5.workers['x']['state'] == 'failed', 'Kodi closing -> no restart')

# the module never imports xbmc and stays Python 3.8 
src = open(os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib', 'supervisor.py'), encoding='utf-8').read()
check('import xbmc' not in src, 'supervisor.py does not import xbmc')
import ast
ast.parse(src, feature_version=(3, 8))
check(True, 'parses as Python 3.8')

print('t_supervisor: %s' % ('%d of %d FAILED' % (len(bad), n[0]) if bad else 'all %d passed' % n[0]))
sys.exit(1 if bad else 0)
