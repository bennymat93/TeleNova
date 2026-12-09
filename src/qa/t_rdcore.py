# -*- coding: utf-8 -*-
"""V10 P3: the wiring of the Real-Debrid state machine (linkcore.rd_drive, flag `rdcore`) into realdebrid.py: resolve of
a hash row, the kept / account torrent, the request budget, the pause after a 429, the early token refresh. The machine
itself is in the shared vectors (t_linkcore). Fake HTTP session, no network.
Run: python src/qa/t_rdcore.py"""
import importlib
import io
import os
import sys
import time

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tn_fakekodi  # noqa: E402

tn_fakekodi.install()
RD = importlib.import_module('resources.lib.realdebrid')
LC = importlib.import_module('resources.lib.linkcore')
bad = []
n = [0]
HASH = 'c' * 40
FILM = [{'id': 1, 'path': '/Film.2024.1080p.mkv', 'bytes': 2 * 1024 ** 3}]
PACK = [{'id': i, 'path': '/Show.S01E0%d.1080p.mkv' % i, 'bytes': 1200 * 1048576 + i} for i in (1, 2, 3, 4)]


def check(c, m):
    n[0] += 1
    if not c:
        bad.append(m)
        print('FAIL ' + m)


class Answer(object):
    content = b'x'

    def __init__(self, status, body):
        self.status_code, self.body = status, body

    def json(self):
        return self.body


class Http(object):
    """the RD API behind requests.Session.request / .post (token)"""
    def __init__(self, mode='cached', files=FILM):
        self.t, self.next, self.log, self.mode, self.files, self.tokens = {}, 100, [], mode, files, 0
        self.headers = {}

    def post(self, url, data=None, timeout=None):
        self.tokens += 1
        return Answer(200, {'access_token': 'new', 'refresh_token': 'r', 'expires_in': 86400})

    def request(self, method, url, data=None, timeout=None, headers=None):
        p = url[len(RD.API):]
        self.log.append(method + ' ' + p.split('?')[0])
        if self.mode == 'rate':
            return Answer(429, {'error': 'too_many_requests', 'error_code': 34})
        if self.mode == 'infringing':
            return Answer(403, {'error': 'infringing_file', 'error_code': 35})
        if p.startswith('/torrents?'):
            return Answer(200, [{'id': k, 'hash': HASH, 'status': v['status']} for k, v in self.t.items()])
        if p == '/torrents/addMagnet':
            tid = str(self.next)
            self.next += 1
            self.t[tid] = {'status': 'waiting_files_selection', 'files': [dict(f, selected=0) for f in self.files], 'links': []}
            return Answer(201, {'id': tid})
        if p == '/unrestrict/link':
            return Answer(200, {'download': 'https://dl.example/' + data['link'].rsplit('/', 1)[-1]})
        tid = p.rsplit('/', 1)[-1]
        if tid not in self.t:
            return Answer(404, {'error': 'unknown_ressource', 'error_code': 7})
        t = self.t[tid]
        if method == 'DELETE':
            del self.t[tid]
            return Answer(204, {})
        if '/selectFiles/' in p:
            for f in t['files']:
                f['selected'] = int(str(f['id']) == data['files'])
            t['status'] = 'downloaded' if self.mode == 'cached' else 'queued'
            t['links'] = ['https://rd/l/%s_%s' % (tid, data['files'])] if self.mode == 'cached' else []
            return Answer(204, {})
        return Answer(200, dict(t, id=tid, hash=HASH))


def make(mode='cached', files=FILM, **kw):
    s = {'rd_token': 'test-token', 'rd_enabled': True, 'link_v10_rdcore': 'true'}
    s.update(kw)
    rd = RD.RealDebrid(s, lambda k, v: None, lambda m: None)
    rd.http = Http(mode, files)
    return rd, rd.http


def fails(rd, want=None):
    try:
        rd._resolve({'rd': {'hash': HASH}}, want)
        return ''
    except RD.RDError as exc:
        return str(exc)


cand = {'rd': {'hash': HASH}}
check(LC.SPEC['flags'].get('rdcore') is False and not make(link_v10_rdcore='')[0]._core_on(), 'flag rdcore ships off')
check(not make(link_v10_match='false')[0]._core_on(), 'it needs the flag match')

rd, h = make()
u = rd._resolve(dict(cand))
check(len(h.log) == 5 and u.startswith('https://dl.example/'), 'cold press: 5 requests (%s)' % h.log)
h.log[:] = []
check(rd._resolve(dict(cand)) == u and h.log[1:] == ['POST /unrestrict/link'] and len(h.t) == 1, 'the kept torrent is used again: 2 requests')
h.t.clear()
check(rd._resolve(dict(cand)) and len(h.t) == 1, 'the kept torrent is gone: added anew')

# the account's own torrent: used, never deleted; a dead address is not served from it again
rd, h = make()
rd2 = make()[0]
rd2.http = h
rd2._resolve(dict(cand))
rd._owned_refresh().join(3)
h.log[:] = []
check(rd.resolve(dict(cand)) and len(h.log) == 2 and rd._j_load() == {}, 'a torrent of the account (another device added it): 2 requests, not in this journal')
rd.forget(dict(cand))
check(len(h.t) == 1 and rd._have(HASH) == '', 'forget: not deleted (not ours), not used again')

rd, h = make(files=PACK)
check(rd._resolve(dict(cand), {'season': 1, 'episode': 3}).endswith('_3'), 'E03 of a pack')
check(rd._resolve(dict(cand), {'season': 1, 'episode': 4}).endswith('_4'), 'then E04: added anew, never E03')
check(rd._resolve({'rd': {'hash': HASH, 'idx': 1}}).endswith('_2'), 'the row index counts over all files')
left = len(h.t)
check('pack_no_match' in fails(rd, {'season': 1, 'episode': 9}) and len(h.t) == left, 'E09 is not in the pack')

for jon in ('true', 'false'):
    rd, h = make('uncached', link_v10_journal=jon)
    t0 = time.time()
    msg = fails(rd)
    check('not cached' in msg and time.time() - t0 < 4.3 and h.t == {}, 'not cached: told within 4.3 s (RD start: 3.5 s after the choice), deleted (journal %s)' % jon)
rd, h = make('infringing')
check(RD.RealDebrid.dead_for(fails(rd)) == RD.RealDebrid.DEAD_REFUSED, "RD's own refusal is kept (remembered 30 days)")

# 429: a press asks once more, then fails (RD start: a press is never refused by the pause; background checks are); says nothing about the link
rd, h = make('rate')
a, b = fails(rd), fails(rd)
check('too_many_requests' in a and 'too_many_requests' in b and len(h.log) == 4, '429: each press asks twice, then fails')
check(RD.RealDebrid.dead_for(a) == 0 and RD.RealDebrid.dead_for(b) == 0, '429 does not mark the link')
until = rd._pause_until
check(25000 < until - time.time() * 1000 <= 30000, 'paused for 30 s')
rd._j_drop('5')
check(h.log[-1].startswith('DELETE') and rd._pause_until == until, 'a delete goes out during the pause and does not lengthen it')
check(rd._pre_one(HASH) == '' and len(h.log) == 5 and rd._pre_state()['stop_until'] == 0, 'a pre-check during the pause sends nothing')
rd._pause_until = time.time() * 1000 - 1
fails(rd)
check(rd._pause_until - time.time() * 1000 > 55000, 'refused again right after the pause: 60 s')

# RD start: a press survives one lost answer and one 503 (asked once more, quietly); a ready torrent gets 3.5 s
rd, h = make()
real, hit = h.request, {'n': 0}
def flaky(method, url, data=None, timeout=None, headers=None):
    hit['n'] += 1
    if hit['n'] == 2:
        raise RD.requests.ConnectionError('lost')
    if hit['n'] == 4:
        return Answer(503, {})
    return real(method, url, data, timeout, headers)
h.request = flaky
check(rd._resolve({'rd': {'hash': HASH, 'idx': 0}}).startswith('https://'), 'a lost answer and a 503 on a press: asked again, plays')
check(RD.RealDebrid.NOT_CACHED_S >= 3.0, 'a torrent is not called "not cached" before 3 s')

rd, h = make()
for _ in range(50):
    rd._budget('pre')
try:
    rd._budget('pre')
    check(False, 'a pre-check stops at half the budget')
except RD.RDError:
    rd._budget('press')
    check(True, 'a press still goes out')

# the token is renewed before it ends, once
rd, h = make(rd_client_id='c', rd_client_secret='s', rd_refresh='r')
rd._tok_exp = time.time() + 200
rd.api('GET', '/torrents?limit=1')
rd.api('GET', '/torrents?limit=1')
check(h.tokens == 1 and rd.token == 'new', 'a token that ends in less than 5 minutes is renewed once')

# V10 P5: the first row of a finished list, resolved ahead (flag preresolve)
check(LC.SPEC['flags'].get('preresolve') is False and not make(link_v10_preresolve='')[0].prepare(dict(cand, rd_cached=True)), 'flag preresolve ships off')
P5 = {'link_v10_preresolve': 'true'}
film = {'url': 'https://addon.example/resolve/realdebrid/K/%s/null/0/Film.mkv' % HASH, 'rd_cached': True}
WANT = {'season': None, 'episode': None}
rd, h = make(**P5)
check(rd.prepare(dict(film), WANT) and [r['st'] for r in rd._j_load().values()] == ['ready'], 'prepared: kept as ready')
h.log[:] = []
u = rd.resolve({'url': film['url'], 'rd': None, 'file': 'x'}, WANT)
check(u.startswith('https://dl.example/') and not h.log and [r['st'] for r in rd._j_load().values()] == ['in_use'], 'the press: no request, the torrent is in use')
rd, h = make(**P5)
check(not rd.prepare(dict(cand), WANT) and not h.log, 'a row not called cached is never added ahead')
rd, h = make('uncached', **P5)
check(not rd.prepare(dict(film), WANT) and h.t == {} and not rd.is_dead(rd.link_key(film)), 'not cached after all: nothing stays')
rd, h = make(**P5)
rd.prepare(dict(film), WANT)
rd.sweep(ahead=31 * 60)
check(h.t == {}, 'after 30 minutes it is deleted')
# V10 P6: the second link of a press (flag race): prepare()'s rules without the flag preresolve; the loser is deleted
rd, h = make(link_v10_preresolve='')
check(rd.second(dict(film), WANT) == {'ready': True, 'mine': True} and rd.second(dict(film), WANT) == {'ready': True, 'mine': False}, 'second: ready, and whose work it was')
rd.forget(dict(film))
check(h.t == {}, 'second: the loser leaves nothing in the account')
rd, h = make(link_v10_preresolve='')
check(not rd.second(dict(cand), WANT)['ready'] and not h.log, 'second: a row not called cached is never added')
import threading  # noqa: E402
for same in (True, False):
    rd, h = make(**P5)
    real = h.request
    h.request = lambda *a, **k: (time.sleep(0.05), real(*a, **k))[1]
    th = threading.Thread(target=rd.prepare, args=(dict(film), WANT))
    th.start()
    time.sleep(0.08)
    got = rd.resolve(dict(film) if same else dict(cand), WANT)
    th.join(5)
    adds = len([x for x in h.log if 'addMagnet' in x])
    check(got and len(h.t) == 1 and adds == (1 if same else 2), 'a press on %s row while it runs: it plays, one torrent left' % ('the same' if same else 'another'))

print('t_rdcore.py: %d checks, %d failed' % (n[0], len(bad)))
print('ALL OK' if not bad else 'FAILED')
sys.exit(1 if bad else 0)
