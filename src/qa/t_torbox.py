# -*- coding: utf-8 -*-
"""V10 TORBOX, Kodi side: torbox.py (the vectors of the web twin, a press against the local mock TorBox, the choice between
two accounts), the router wiring and p2pfast.py. Needs node for the mock. No network, no account. python t_torbox.py"""
import importlib.util
import io
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'plugin.video.telescope'))
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
import tn_fakekodi  # noqa: E402
tn_fakekodi.install()
from resources.lib import torbox as T, p2pfast, torengine, router as R  # noqa: E402

N = [0]


def eq(a, b, msg):
    N[0] += 1
    if a != b:
        raise SystemExit('FAIL %s\n  got  %r\n  want %r' % (msg, a, b))


H = lambda x: ('0' * 40 + '%x' % x)[-40:]  # noqa: E731
gold = json.load(open(os.path.join(HERE, 'v10', 'torbox', 'golden.json'), encoding='utf-8'))
for i, c in enumerate(gold['run']):
    eq(json.loads(json.dumps(T.tb_run(c['in'][0], c['in'][1], c['in'][2]))), c['out'], 'vector %d' % i)
for c in gold['err']:
    eq(T.tb_error(*c['in']), c['out'], 'error %r' % c['in'])
j, out = {}, []
for i in range(1, 9):
    T.j_add(j, str(i), H(i % 3), i * 1000)
    out.append(T.j_mark(j, str(i), 'in_use' if i % 2 else 'ready', i * 1000))
T.j_add(j, '9', H(1), 9000)
out += [T.j_mark(j, '10', 'in_use', 10000), T.j_find(j, H(1), 10000), T.j_find(j, H(5), 10000), T.j_due(j, 31 * 60000), j]
eq(json.loads(json.dumps(out)), gold['journal'], 'journal rules')

PACK = [{'id': e, 'name': 'Show.S01/Show.S01E0%d.1080p.mkv' % e, 'size': 10 ** 9} for e in (1, 2, 3)]
mock = subprocess.Popen(['node', os.path.join(HERE, 'v10', 'torbox', 'mock_tb.js')], stdout=subprocess.PIPE)
logs = []
try:
    base = 'http://127.0.0.1:%s' % mock.stdout.readline().decode().strip().split('=')[1]
    T.API = base + '/v1/api'

    def ctl(cfg=None):
        data = json.dumps(cfg).encode() if cfg is not None else None
        return json.loads(urllib.request.urlopen(urllib.request.Request(base + '/v1/api/_ctl', data=data), timeout=5).read().decode())
    state = os.path.join(tempfile.mkdtemp(), 'tb.json')
    KEY = 'TEST0000-not-a-real-key-0000'
    new = lambda: T.TorBox(KEY, state, log=logs.append)  # noqa: E731
    W = lambda e: {'season': 1, 'episode': e}  # noqa: E731

    ctl({'cached': {H(1): PACK}})
    eq(new().resolve(H(1), None, '', W(3)).endswith('Show.S01E03.1080p.mkv'), True, 'a cold press')
    eq(sorted(ctl()['log']), ['checkcached', 'createtorrent', 'mylist', 'requestdl'], '4 requests, no download started')
    new().resolve(H(1), None, '', W(2))
    eq(ctl()['log'][4:], ['requestdl'], 'the next episode, another process: the link alone')
    eq([new().sweep(), new().sweep(241 * 60000), ctl()['items'], new().journal()], [0, 1, [], {}], 'deleted 4 h after its last use')
    ctl({'cached': {H(1): PACK}, 'own': [{'id': 70, 'hash': H(1), 'files': PACK}]})
    new().resolve(H(1), None, '', W(1))
    eq([new().journal(), new().sweep(10 ** 12), ctl()['items']], [{}, 0, ['70']], "the viewer's own torrent is used and never deleted")

    def code(fn):
        try:
            return fn()
        except T.TBError as exc:
            return exc.code
    ctl({'cached': {H(1): PACK}, 'fail': {'requestdl': [429, 'MONTHLY_LIMIT']}})
    eq([code(lambda: new().resolve(H(1), None, '', W(1))), ctl()['items'], new().journal()], ['tb_limit', [], {}], 'a limit: what was added is gone')
    ctl({'fail': {'checkcached': [429, 'RATE_LIMIT_EXCEEDED']}})
    code(lambda: new().resolve(H(1), None, '', W(1)))
    n429 = len(ctl()['log'])
    eq([code(lambda: new().resolve(H(1), None, '', W(1))), len(ctl()['log']) - n429], ['tb_rate', 0], '429: the next link (a new object) does not ask either')
    os.remove(state)
    ctl({})
    eq([code(lambda: new().resolve(H(1), None, '', W(1))), code(lambda: T.TorBox('x' * 5, state).check([H(1)]))], ['tb_notcached', 'tb_auth'], 'plain errors')

    # ---------------------------------------------------------------- two accounts
    class Fake(object):
        def __init__(self, has=False, known='', late=0, err=''):
            self.has, self.k, self.late, self.err, self.log_ = has, known, late, err, []

        def log(self, m):
            pass

        def sweep(self):
            pass

        def known(self, h):
            return self.k

        def won(self, h, by):
            self.log_.append('won:' + by)

        def look(self, h):
            self.log_.append('look')
            time.sleep(self.late)
            return {'cached': self.has}

        def resolve(self, *a, **k):
            self.log_.append('tb')
            if self.err:
                raise T.TBError(self.err)
            return 't'

    def two(f, rd_err='', **k):
        def rd():
            f.log_.append('rd')
            if rd_err:
                raise R.rpc.RPCError(rd_err)
            return 'r'
        try:
            f.log_.append(T.both(f, H(1), None, '', {}, rd, **k)[1])
        except Exception as exc:
            f.log_.append(str(exc))
        return ' '.join(f.log_)
    eq(two(Fake(True)), 'look tb won:tb tb', 'TorBox has it')
    eq(two(Fake()), 'look rd won:rd rd', 'TorBox has not')
    eq(two(Fake(True), rd_known=True), 'rd won:rd rd', 'known at Real-Debrid: one account is asked')
    eq(two(Fake(True), 'gone', rd_known=True), 'rd look tb won:tb tb', 'Real-Debrid lost it')
    eq(two(Fake(True, late=0.4)), 'look rd won:rd rd', 'a slow TorBox does not hold the press')
    eq(two(Fake(True, 'tb', err='tb_limit'), 'no'), 'tb rd no', "both fail: Real-Debrid's reason")

    # ---------------------------------------------------------------- the router
    row = {'backend': 'torrent', 'file': 'Pack.mkv', 'torrent': {'hash': H(1), 'idx': 2, 'trackers': []}}
    p2p = lambda s, w: 'p2p'  # noqa: E731
    ctl({'cached': {H(1): PACK}})
    eq([R._torrent_route(row, W(2), rd_on=False, p2p=p2p), ctl()['log']], ['p2p', []], 'switch off: TorBox is not asked')
    R._tb, R._tb_on = new, lambda: True
    eq(R._torrent_route(row, W(2), rd_on=False, p2p=p2p).endswith('S01E02.1080p.mkv'), True, 'TorBox alone plays a torrent row')
    eq(R._torrent_route(row, W(9), rd_on=False, p2p=p2p), 'p2p', 'TorBox cannot: the P2P route with its own consent')
    R._tb = lambda: Fake(False)
    eq(R._torrent_route(row, W(2), rd_on=True, rd=lambda s, w: 'rd', p2p=p2p), 'rd', 'both accounts, only Real-Debrid can')
    eq(any(KEY in m or 'token=' in m for m in logs), False, 'the key is in no log line')
    sp = importlib.util.spec_from_file_location('syncseal', os.path.join(HERE, '..', 'plugin.video.nova', 'resources', 'lib', 'syncseal.py'))
    seal = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(seal)
    eq(seal.take_secrets({'a': {'tb_token': 1, 'tb_enabled': 2}}), {'a': {'tb_token': 1}}, 'the key syncs sealed only')
finally:
    mock.kill()

# -------------------------------------------------------------------- p2pfast: a fake Torrest whose metadata takes 250 ms
t0 = [0]


def http(method, url, body=None, timeout=5):
    if '/add/magnet' in url:
        t0[0], seen[0] = time.time(), url
    if url.endswith('/status') and slow[0]:
        time.sleep(slow[0])
        raise IOError('down')
    if url.endswith('/files'):
        return [{'name': 'a.mkv', 'length': 5}] if time.time() - t0[0] >= 0.25 else []
    return {}


seen, slow = [''], [0]
row = {'file': 'a.mkv', 'torrent': {'hash': H(7), 'idx': None, 'name': 'a', 'trackers': []}}
ms = {}
for name, det in (('before', torengine.detect), ('after', p2pfast.detect)):
    eng = det('torrest', lambda i: True, lambda i, k: '1', '', http)
    a = time.time()
    eng.open(row)
    ms[name] = int((time.time() - a) * 1000)
eq([ms['before'] >= 480, ms['after'] < 420, 'tr%3D' in seen[0]], [True, True, True], 'Torrest open %r' % ms)
slow[0] = 0.6
for name, det in (('find before', torengine.detect), ('find after', p2pfast.detect)):
    a = time.time()
    eng = det('auto', lambda i: True, lambda i, k: '1', 'http://127.0.0.1:8090', http)
    ms[name] = int((time.time() - a) * 1000)
    eq(eng.name, 'torrserver', 'the order of the engines stays')
u = eng.open(row)
eq(['link=magnet' in u and 'tr%3D' in u, u.endswith('&index=1&play')], [True, True], 'TorrServer gets the trackers')
eq('&tr=' in urllib.parse.unquote(p2pfast.detect('elementum', lambda i: True).open(row)), True, 'Elementum gets the trackers')
eq(p2pfast.detect('auto', lambda i: False), None, 'no engine')
print('t_torbox.py: %d checks ok; fake engine ms: %s' % (N[0], ms))
