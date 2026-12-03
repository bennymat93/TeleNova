# -*- coding: utf-8 -*-
"""V7.1 part R: the service supervisor. Small, dependency-free helpers that keep the TeleNova service alive when a
single job fails: one exception must never end main() (that silently drops the Player callbacks - history, AI - for
the whole Kodi session), a bad setting must never stop the IPTV loop, and a worker thread that dies is restarted with
a back-off, a bounded number of times. Python 3.8, no xbmc import: the caller passes its monitor and log function
(src/qa/t_supervisor.py runs it with fakes). Wiring into service.py: src/qa/web/safe/HOOKS.md, items K1-K5."""
import threading
import time

BACKOFF = (5, 15, 45, 120, 300)


def _noop_log(msg, level=None):
    return None


class OnceLog(object):
    """logs each distinct (name, message) once, so a job failing every 30 s does not flood kodi.log"""

    def __init__(self, log=None, cap=200):
        self._log = log or _noop_log
        self._seen = set()
        self._cap = cap
        self._lock = threading.Lock()

    def __call__(self, name, err, level=None):
        msg = '%s: %s' % (name, str(err)[:200])
        with self._lock:
            if msg in self._seen:
                return False
            if len(self._seen) >= self._cap:
                self._seen.clear()
            self._seen.add(msg)
        try:
            self._log('supervisor %s' % msg, level)
        except Exception:
            pass
        return True


def setting_num(get, key, default, lo=None, hi=None):
    """a numeric setting that can never raise: '', 'x', '12.0', None -> a sane number within [lo, hi]"""
    try:
        v = int(float(get(key)))
    except Exception:
        return default
    if lo is not None and v < lo:
        return lo
    if hi is not None and v > hi:
        return hi
    return v


def safe_call(name, fn, default=None, log=None, args=(), kwargs=None):
    """fn(*args) or default when it raises; the failure is logged once per distinct message"""
    try:
        return fn(*args, **(kwargs or {}))
    except Exception as e:
        (log or OnceLog())(name, e)
        return default


def loop(mon, tick, name='loop', on_error_wait=60, log=None):
    """while Kodi runs: wait = tick(); an exception inside tick logs once and waits on_error_wait seconds.
    Returns the number of ticks run. A tick that returns nonsense (None, negative, NaN) waits 30 s."""
    once = log if isinstance(log, OnceLog) else OnceLog(log)
    n = 0
    while not mon.abortRequested():
        n += 1
        try:
            wait = tick()
        except Exception as e:
            once(name, e)
            wait = on_error_wait
        try:
            wait = float(wait)
        except Exception:
            wait = 30.0
        if not (wait == wait) or wait < 0.05:           # NaN, None or too small: never a busy loop
            wait = 30.0
        if mon.waitForAbort(wait):
            break
    return n


def later(mon, delay, job, name='job', log=None):
    """run job after delay in a daemon thread (never keeps Kodi from quitting); an exception is logged, not lost"""
    once = log if isinstance(log, OnceLog) else OnceLog(log)

    def run():
        try:
            if not mon.waitForAbort(delay):
                job()
        except Exception as e:
            once(name, e)
    th = threading.Thread(target=run, name='tn-later-' + name, daemon=True)
    th.start()
    return th


class Supervisor(object):
    """keeps named worker functions running. target(beat) gets a heartbeat function to call while it works.
    A worker that returns normally is done; one that raises is restarted after BACKOFF[i] seconds, at most
    max_restarts times per hour. stale(max_age) lists workers that stopped beating (stuck in a call)."""

    def __init__(self, mon, log=None, clock=None, backoff=BACKOFF, max_restarts=5):
        self.mon = mon
        self.once = log if isinstance(log, OnceLog) else OnceLog(log)
        self.clock = clock or time.time
        self.backoff = tuple(backoff)
        self.max_restarts = max_restarts
        self.workers = {}
        self._lock = threading.Lock()

    def beat(self, name):
        w = self.workers.get(name)
        if w is not None:
            w['beat'] = self.clock()

    def add(self, name, target, restart=True):
        w = {'name': name, 'target': target, 'restart': restart, 'starts': [], 'fails': 0, 'beat': self.clock(),
             'state': 'new', 'thread': None, 'last_error': ''}
        with self._lock:
            self.workers[name] = w
        self._start(w)
        return w

    def _start(self, w):
        w['starts'] = [t for t in w['starts'] if self.clock() - t < 3600] + [self.clock()]
        w['state'] = 'running'
        w['beat'] = self.clock()
        th = threading.Thread(target=self._run, args=(w,), name='tn-sup-' + w['name'], daemon=True)
        w['thread'] = th
        th.start()

    def _run(self, w):
        try:
            w['target'](lambda: self.beat(w['name']))
            w['state'] = 'done'
            return
        except Exception as e:
            w['fails'] += 1
            w['last_error'] = str(e)[:200]
            self.once(w['name'], e)
        if not w['restart'] or self.mon.abortRequested():
            w['state'] = 'failed'
            return
        if len(w['starts']) > self.max_restarts:
            w['state'] = 'gave_up'
            self.once(w['name'], 'gave up after %d restarts in an hour' % self.max_restarts)
            return
        w['state'] = 'waiting'
        delay = self.backoff[min(w['fails'] - 1, len(self.backoff) - 1)]
        if self.mon.waitForAbort(delay):
            w['state'] = 'failed'
            return
        self._start(w)

    def stale(self, max_age):
        now = self.clock()
        return sorted(n for n, w in self.workers.items() if w['state'] == 'running' and now - w['beat'] > max_age)

    def status(self):
        return dict((n, {'state': w['state'], 'fails': w['fails'], 'error': w['last_error']}) for n, w in self.workers.items())
