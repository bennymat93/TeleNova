# -*- coding: utf-8 -*-
"""7.0.2 Kodi parity: common.update() lock file (harmony F) + realdebrid.api() reads error_code before the status
(design_rd B8). No network, no keys. Run: python t_kodi702.py"""
import io
import os
import shutil
import sys
import tempfile
import threading
import time

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
bad = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


# --- realdebrid.api ---
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.telescope'))
from resources.lib import realdebrid as RD  # noqa: E402


class Resp(object):
    def __init__(self, status, data):
        self.status_code, self._d, self.content = status, data, b'x'

    def json(self):
        if self._d is None:
            raise ValueError('no json')
        return self._d


class Http(object):
    def __init__(self, resp):
        self.resp = resp

    def request(self, *a, **k):
        return self.resp


def err_of(status, data):
    rd = RD.RealDebrid({'rd_token': 'test-token', 'rd_enabled': True}, lambda k, v: None, lambda m: None)
    rd.http = Http(Resp(status, data))
    rd._refresh = lambda: False
    try:
        rd.api('POST', '/torrents/addMagnet', {})
    except RD.RDError as e:
        return str(e)
    return ''


m = err_of(403, {'error': 'infringing_file', 'error_code': 35})
check(RD.RealDebrid.dead_for(m) == RD.RealDebrid.DEAD_REFUSED, '403 + error_code 35 -> remembered 30 days (%s)' % m)
m = err_of(403, {'error': 'virus', 'error_code': 28})
check(RD.RealDebrid.dead_for(m) == RD.RealDebrid.DEAD_REFUSED, '403 + error_code 28 -> 30 days')
m = err_of(503, {'error': 'unavailable_file', 'error_code': 24})
check(RD.RealDebrid.dead_for(m) == RD.RealDebrid.DEAD_GONE, 'error_code 24 -> 6 h')
m = err_of(403, {'error': 'permission_denied', 'error_code': 9})
check(m == 'not_premium' and RD.RealDebrid.dead_for(m) == 0, 'plain 403 stays not_premium, not remembered')
check(RD.RealDebrid.dead_for('network: account stand-in (limit)') == 0, '10.0.5: an account stand-in (limits_exceeded / blocked_access) is not a dead link')
check(RD.RealDebrid.dead_for('not cached (add-on stand-in)') == RD.RealDebrid.DEAD_GONE, '10.0.5: a "still downloading" stand-in is not cached (6 h), not a 3-day placeholder')
m = err_of(403, None)
check(m == 'not_premium', '403 without json body -> not_premium')
m = err_of(401, {'error': 'bad_token', 'error_code': 8})
check(m == 'bad_token', '401 -> bad_token')

# --- common.update ---
for k in list(sys.modules):
    if k == 'resources' or k.startswith('resources.'):
        del sys.modules[k]
sys.path.remove(os.path.join(HERE, '..', 'plugin.video.telescope'))
import tn_fakekodi  # noqa: E402
tn_fakekodi.install()
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.nova'))
from resources.lib import common as C  # noqa: E402

tmp = tempfile.mkdtemp()
C._path = lambda name: os.path.join(tmp, name)
try:
    def bump(d):
        d['n'] = d.get('n', 0) + 1
        time.sleep(0.002)
        return d
    ths = [threading.Thread(target=lambda: [C.update('cnt.json', bump, {}) for _ in range(10)]) for _ in range(6)]
    [t.start() for t in ths]
    [t.join() for t in ths]
    check(C.load('cnt.json', {}).get('n') == 60, 'update: 60 parallel increments, none lost (%s)' % C.load('cnt.json', {}))
    check(not os.path.exists(os.path.join(tmp, 'cnt.json.lock')), 'update: lock file removed')
    # a stale lock (older than 10 s) is taken over
    lk = os.path.join(tmp, 'x.json.lock')
    open(lk, 'w').close()
    os.utime(lk, (time.time() - 60, time.time() - 60))
    t0 = time.time()
    C.update('x.json', lambda d: d + [1], [])
    check(C.load('x.json', []) == [1] and time.time() - t0 < 1, 'update: stale lock taken over at once')
    # a fresh foreign lock: waits ~2 s then saves anyway (never blocks the UI)
    open(lk, 'w').close()
    t0 = time.time()
    C.update('x.json', lambda d: None if d.append(2) else None, [])
    dt = time.time() - t0
    check(C.load('x.json', []) == [1, 2] and 1.5 < dt < 4, 'update: held lock -> waits 2 s, then saves (%.1fs)' % dt)
finally:
    shutil.rmtree(tmp, ignore_errors=True)


class LI(object):
    m = c = None

    def setMimeType(self, m):
        self.m = m

    def setContentLookup(self, v):
        self.c = v


li = C.no_lookup(LI(), 'https://h/a.MKV?x=1')
check(li.m == 'video/x-matroska' and li.c is False, 'K5 no_lookup: mkv mime + lookup off')
li = C.no_lookup(LI(), 'film')
check(li.m is None and li.c is False, 'K5 no_lookup: unknown name -> lookup off only')

print('\n%s' % ('ALL OK' if not bad else 'FAILED: %d' % len(bad)))
sys.exit(1 if bad else 0)
