# -*- coding: utf-8 -*-
"""V10 P2: the Kodi twin of the Real-Debrid journal (realdebrid.py _j_*, sweep, cancel, forget; flag `journal`).
Every exit of a hash press that does not play deletes what it added; the one that plays is in_use; the one before is
ready; readyCap; the sweep reads again first; rd_cancel stops a running press; forget() deletes the torrent of a dead
address; the journal file survives a restart. Flag off = 9.4.9. Fake RD account, no network.
Run: python src/qa/t_rd_journal.py"""
import importlib
import io
import json
import os
import sys
import tempfile
import threading
import time

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tn_fakekodi  # noqa: E402

tn_fakekodi.install()
RD = importlib.import_module('resources.lib.realdebrid')
LC = importlib.import_module('resources.lib.linkcore')
bad = []
n = [0]


def check(c, m):
    n[0] += 1
    if not c:
        bad.append(m)
        print('FAIL ' + m)


HASH = 'c' * 40
FILM = [{'id': 1, 'path': '/Film.2024.1080p.mkv', 'bytes': 2 * 1024 ** 3}]


class Account(object):
    def __init__(self, mode='cached', slow=0):
        self.t, self.next, self.calls, self.mode, self.slow = {}, 100, [], mode, slow

    def api(self, method, path, data=None, retry=True):
        self.calls.append((method, path))
        if self.slow:
            time.sleep(self.slow)
        if path == '/torrents/addMagnet':
            tid = str(self.next)
            self.next += 1
            self.t[tid] = {'hash': HASH, 'status': 'waiting_files_selection', 'files': list(FILM)}
            return {'id': tid}
        tid = path.rsplit('/', 1)[-1]
        if path.startswith('/torrents/info/'):
            if tid not in self.t:
                raise RD.RDError('rd torrents: unknown_ressource')
            t = dict(self.t[tid])
            if t['status'] == 'downloaded':
                t['links'] = ['https://rd/l/' + tid]
            return t
        if path.startswith('/torrents/selectFiles/'):
            self.t[tid]['status'] = {'cached': 'downloaded', 'dead': 'magnet_error', 'uncached': 'queued'}[self.mode]
            return {}
        if path.startswith('/torrents/delete/'):
            if tid not in self.t:
                raise RD.RDError('rd torrents: unknown_ressource')
            del self.t[tid]
            return {}
        if path == '/unrestrict/link':
            return {'download': 'https://dl.example/f.mkv'}
        return {}


def make(flag=None, mode='cached', path=None, slow=0):
    s = {'rd_token': 'test-token', 'rd_enabled': True, 'link_v10_journal': flag}
    if path:
        s['rd_journal_file'] = path
    rd = RD.RealDebrid(s, lambda k, v: None, lambda m: None)
    acc = Account(mode, slow)
    rd.api = acc.api
    rd.unrestrict = lambda link: 'https://dl.example/' + link.rsplit('/', 1)[-1] + '.mkv'
    rd.NOT_CACHED_S = 0.05
    rd.POLL = (0.01,)
    return rd, acc


cand = {'rd': {'hash': HASH}}
spec = json.load(open(os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib', 'linkspec.json'), encoding='utf-8'))
check(spec['flags'].get('journal') is True and spec['journal']['inUseMin'] == 240, 'linkspec copy: flag journal on, limits present')

# ------------------------------------------------------------------ a press that plays
rd, acc = make()
u1 = rd._resolve(dict(cand), None)
j = rd._j_load()
check(u1.startswith('https://') and len(acc.t) == 1 and list(j.values())[0]['st'] == 'in_use', 'played: the torrent stays, in_use in the journal')
check(list(j.values())[0]['key'] == rd.link_key(cand), 'the journal row carries the link key (forget finds it)')
first = list(j)[0]
rd._resolve(dict(cand), None)
j = rd._j_load()
check(j[first]['st'] == 'ready' and sorted(r['st'] for r in j.values()) == ['in_use', 'ready'], 'the next press: the one before is ready')
for _ in range(8):
    rd._resolve(dict(cand), None)
st = [r['st'] for r in rd._j_load().values()]
check(st.count('in_use') == 1 and st.count('ready') == 6 and len(acc.t) == 7, 'readyCap 6: the oldest ready ones are deleted')

# ------------------------------------------------------------------ presses that do not play leave nothing
for mode, why in (('dead', 'magnet_error'), ('uncached', 'not cached')):
    rd, acc = make(mode=mode)
    try:
        rd._resolve(dict(cand), None, wait=0.2)
        check(False, mode + ' must fail')
    except RD.RDError as exc:
        check(why in str(exc) or 'not cached' in str(exc), mode + ': fails (%s)' % exc)
    check(acc.t == {} and rd._j_load() == {}, mode + ': nothing left in the account or the journal')

# a pack without the wanted episode (flag match): deleted, not kept
rd, acc = make()
acc.t_files = None
FILM_PACK = [{'id': i, 'path': '/Show.S01E0%d.1080p.mkv' % i, 'bytes': 1200 * 1048576} for i in (1, 2)]
orig = acc.api


def pack_api(method, path, data=None, retry=True):
    r = orig(method, path, data, retry)
    if path == '/torrents/addMagnet':
        acc.t[r['id']]['files'] = list(FILM_PACK)
    return r


rd.api = pack_api
try:
    rd._resolve(dict(cand), {'season': 1, 'episode': 5})
    check(False, 'pack without E05 must fail')
except RD.RDError:
    check(acc.t == {} and rd._j_load() == {}, 'pack_no_match: nothing left')

# ------------------------------------------------------------------ rd_cancel stops a running press
rd, acc = make(mode='uncached', slow=0.02)
err = []


def run():
    try:
        rd._resolve(dict(cand), None, wait=5.0)
    except Exception as exc:  # noqa: BLE001
        err.append(str(exc))


rd.NOT_CACHED_S = 5.0
th = threading.Thread(target=run)
th.start()
time.sleep(0.15)
rd.cancel()
th.join(3)
check(not th.is_alive() and err and 'aborted' in err[0], 'rd_cancel: the press stops (%s)' % (err[:1],))
check(acc.t == {} and rd._j_load() == {}, 'rd_cancel: what it added is deleted')
rd2, acc2 = make()
rd2.cancel()
time.sleep(0.01)
check(rd2._resolve(dict(cand), None).startswith('https://'), 'a cancel before the press does not stop a later press')

# ------------------------------------------------------------------ forget: the address did not play -> its torrent goes
rd, acc = make()
rd.resolve(dict(cand), None)
check(len(acc.t) == 1, 'played, kept')
rd.forget(dict(cand))
check(acc.t == {} and rd._j_load() == {}, 'forget: the torrent of a dead address is deleted (router: range_check dead / play error)')

# ------------------------------------------------------------------ the sweep
rd, acc = make()
rd._resolve(dict(cand), None)
check(rd.sweep() == 0 and len(acc.t) == 1, 'sweep: nothing past its time')
calls = len(acc.calls)
check(rd.sweep(ahead=241 * 60) == 1 and acc.t == {} and rd._j_load() == {}, 'sweep after 4 h: read again, deleted')
check([c[0] for c in acc.calls[calls:]] == ['GET', 'DELETE'], 'sweep reads /torrents/info first')
rd, acc = make()
rd._resolve(dict(cand), None)
tid = list(acc.t)[0]
acc.t[tid]['hash'] = 'd' * 40                     # the id now names another torrent
check(rd.sweep(ahead=241 * 60) == 0 and tid in acc.t and rd._j_load() == {}, 'sweep: an id that changed is forgotten, not deleted')
rd, acc = make()
rd._resolve(dict(cand), None)
acc.t.clear()
check(rd.sweep(ahead=241 * 60) == 0 and rd._j_load() == {}, 'sweep: gone already = forgotten')
rd, acc = make()
rd._j_write(lambda j: j.__setitem__('77', {'hash': HASH, 'st': 'borrowed', 'ts': 0, 'until': 0}))
rd._j_write(lambda j: j.__setitem__('78', {'hash': HASH, 'st': 'kept_by_user', 'ts': 0, 'until': 0}))
acc.t['77'] = acc.t['78'] = {'hash': HASH, 'status': 'downloaded'}
rd.sweep(ahead=10 ** 6)
check('77' in acc.t and '78' in acc.t and list(rd._j_load()) == ['78'], 'borrowed: forgotten, never deleted; kept_by_user: never touched')

# ------------------------------------------------------------------ the journal file survives a restart
tmp = tempfile.mkdtemp()
path = os.path.join(tmp, 'rd_journal.json')
rd, acc = make(path=path)
rd._resolve(dict(cand), None)
rd_b = make(path=path)[0]
check(len(rd_b._j_load()) == 1 and list(rd_b._j_load().values())[0]['st'] == 'in_use', 'journal file read back after a restart')

# ------------------------------------------------------------------ flag off = 9.4.9
rd, acc = make(flag='false')
rd._resolve(dict(cand), None)
check(len(acc.t) == 1 and rd.journal_ids() == [] and rd.sweep(ahead=10 ** 6) == 0, 'flag off: no journal, no sweep (the played torrent stays, as in 9.4.9)')
rd, acc = make(flag='false', mode='dead')
try:
    rd._resolve(dict(cand), None, wait=0.2)
except RD.RDError:
    pass
check(acc.t == {}, 'flag off: a failed press still deletes (9.4.9 rule)')

# ------------------------------------------------------------------ service / router wiring (source)
src = os.path.join(HERE, '..', 'plugin.video.telescope', 'resources', 'lib')
svc = io.open(os.path.join(src, 'service.py'), encoding='utf-8').read()
rtr = io.open(os.path.join(src, 'router.py'), encoding='utf-8').read()
check("method == 'rd_cancel'" in svc and 'rd.cancel()' in svc, 'service: rd_cancel RPC')
check("'rd_journal_file'" in svc and '_rd_sweep' in svc, 'service: journal file + sweep tick')
check("rpc.call('rd_cancel'" in rtr, 'router: a timed-out rd_resolve calls rd_cancel')
check(rtr.count("rpc.call('rd_forget'") >= 2, 'router: a dead RD address (range_check) calls rd_forget')

# review: an add whose answer was lost (the 5 s limit) is remembered by its hash; the sweep deletes that torrent only
import tn_fakekodi as _tk  # noqa: E402,F401
rdl = RD.RealDebrid.__new__(RD.RealDebrid)
rdl.s, rdl.log = {'rd_token': 'x'}, (lambda m: None)
dels = []


def lost_api(method, path, data=None, retry=True, prio='press'):
    if path == '/torrents/addMagnet':
        raise RD.RDError('network: timeout')
    if path.startswith('/torrents?'):
        return [{'id': 'A', 'hash': HASH, 'status': 'downloaded'}, {'id': 'B', 'hash': HASH, 'status': 'waiting_files_selection'}]
    dels.append(path.rsplit('/', 1)[-1])
    return {}


rdl.api = lost_api
try:
    rdl._add('magnet:?xt=urn:btih:' + HASH, HASH)
except RD.RDError:
    pass
check(list(rdl._j_load()) == ['p:' + HASH] and rdl.journal_ids() == [], 'a lost add leaves its hash')
check(rdl.sweep() == 0 and rdl.sweep(ahead=61) == 1 and dels == ['B'] and not rdl._j_load(), 'the sweep deletes the lost torrent only')
# 11.11.0: a sign-out drops the addresses resolved with that login (5 min memory): none is handed out afterwards
rdo = RD.RealDebrid({'rd_token': 'T' * 30}, lambda k, v: None, lambda m: None)
rdo._resolved_put('k|1|2', 'https://x.download.real-debrid.com/d/AAA/a.mkv')
check(rdo._resolved_get('k|1|2'), 'an address is kept for a moment')
rdo.logout()
check(rdo._resolved_get('k|1|2') is None, '11.11.0: the sign-out forgets the addresses of that login')
W = LC.want_from({'season': None, 'episode': None, 'year': '2001'}, True)
check(W['type'] == 'movie' and W['year'] == 2001, 'a film press says its year')
print('t_rd_journal.py: %d checks, %d failed' % (n[0], len(bad)))
print('ALL OK' if not bad else 'FAILED')
sys.exit(1 if bad else 0)
