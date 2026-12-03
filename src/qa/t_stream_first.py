# -*- coding: utf-8 -*-
"""6.7.5 (D3, D4): the Telegram stream server of the engine (telescope stream.py).
 - ChunkStore.warm: chunk 0 and the last two chunks, once, at low priority
 - staged first read: a connection asks for its first chunk alone (with the tail at offset 0); the read-ahead
   starts after that chunk was written
 - the service's RPC warm(chat, msg)
A real server on 127.0.0.1 with a scripted Telegram behind it. Run: python t_stream_first.py"""
import http.client
import io
import os
import sys
import threading
import time
from concurrent.futures import Future

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tn_fakekodi  # noqa: E402
KODI = tn_fakekodi.install()
from resources.lib import stream  # noqa: E402

bad = []
CHUNK = stream.CHUNK
SIZE = 20 * CHUNK + 1234          # chunks 0..20, the last one short
LAST = (SIZE - 1) // CHUNK


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


class Telegram(object):
    """fetch(chat, msg, idx) -> Future; a chunk in `hold` is answered only when release() is called"""

    def __init__(self):
        self.calls, self.hold, self.waiting, self.lock = [], set(), {}, threading.Lock()
        self.log = []       # (msg, idx) of every request, never reset

    def of(self, msg):
        return sorted(set(i for m, i in self.log if m == msg))

    def data(self, idx):
        n = CHUNK if idx < LAST else SIZE - LAST * CHUNK
        return bytes(bytearray([idx % 251])) * n

    def fetch(self, chat, msg, idx):
        fut = Future()
        with self.lock:
            self.calls.append(idx)
            self.log.append((msg, idx))
            if idx in self.hold:
                self.waiting[idx] = fut
                return fut
        threading.Timer(0.02, lambda: fut.done() or fut.set_result(self.data(idx))).start()
        return fut

    def release(self, idx):
        with self.lock:
            self.hold.discard(idx)
            fut = self.waiting.pop(idx, None)
        if fut is not None and not fut.done():
            fut.set_result(self.data(idx))


def wait_for(cond, seconds=3.0):
    end = time.time() + seconds
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.02)
    return cond()


# ------------------------------------------------------------------ ChunkStore.warm
tg = Telegram()
store = stream.ChunkStore(tg.fetch, max_bytes=64 * CHUNK, parallel=4)
lows = []
store.on_low = lows.append
check(store.warm(1, 1, SIZE) == [0, LAST - 1, LAST], 'warm: chunk 0 and the last two chunks are asked for')
check(sorted(k[2] for k in lows) == [0, LAST - 1, LAST], 'warm: all three at low priority (a playing film goes first)')
check(store.warm(1, 1, SIZE) == [], 'warm: asked twice while on its way - nothing new')
check(wait_for(lambda: store.has(1, 1, 0) and store.has(1, 1, LAST)), 'warm: the chunks arrive in the cache')
check(store.warm(1, 1, SIZE) == [] and tg.calls == [0, LAST - 1, LAST], 'warm: asked again when cached - nothing is fetched twice')
check(store.warm(1, 2, SIZE, tail=False) == [0], 'warm(tail=False): the first chunk only (the link test of the top rows)')
check(store.warm(1, 3, 3 * CHUNK) == [0], 'warm: a small file has no separate tail')
check(store.warm(1, 4, 0) == [0], 'warm: an unknown size still warms the start')
check(store.sizes.get((1, 1)) == SIZE, 'warm: the size is noted (a short chunk in the middle is never cached)')

# ------------------------------------------------------------------ staged first read over HTTP
tg = Telegram()
PERF = []
app = stream.App(tg.fetch, lambda chat, msg: {'size': SIZE, 'file': 'film.mkv', 'mime': 'video/x-matroska'},
                 lambda m, p: None, lambda m: None, 'secret', cache_mb=64, parallel=8, readahead=8)
app.perf = lambda stage, extra='': PERF.append((stage, extra))
app.start_fail_s = 0            # 7.0.3: the 4 s start fail-fast changes the request order measured here (t_kodi703)
port = app.serve(0)


def get(msg, rng, agent='Kodi/21.0 (Windows NT 10.0)'):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
    path = '/stream/5/%d/%s/film.mkv' % (msg, stream.stream_token('secret', 5, msg))
    conn.request('GET', path, headers={'Range': rng, 'User-Agent': agent})
    return conn


tg.hold = set([0])
conn = get(10, 'bytes=0-')
check(wait_for(lambda: len(tg.calls) >= 3) and not wait_for(lambda: len(tg.calls) > 3, 0.4),
      'a cold start asks for 3 chunks and waits (was: 11 at once): %s' % tg.calls)
check(tg.calls[0] == 0 and sorted(tg.calls) == [0, LAST - 1, LAST],
      'the first chunk goes out first, then the tail of the file - no read-ahead yet: %s' % tg.calls)
tg.release(0)
resp = conn.getresponse()
head = resp.read(CHUNK)
check(resp.status == 206 and head == tg.data(0), 'the first MiB arrives, the right bytes')
check(wait_for(lambda: set(range(1, 9)) <= set(tg.calls)), 'after it was written the read-ahead starts: %s' % sorted(set(tg.calls)))
check(tg.calls.count(0) == 1, 'chunk 0 was asked for once')
check(PERF and PERF[0][0] == 'first_byte' and 'chunk=0' in PERF[0][1], '[TN-PERF] first_byte is reported for the player: %s' % PERF[:1])
conn.close()

# a seek: a new connection in the middle of the file - its chunk alone first, no tail
wait_for(lambda: not app.store.inflight)
tg.calls = []
tg.hold = set([12])
conn = get(14, 'bytes=%d-' % (12 * CHUNK + 5))
check(wait_for(lambda: tg.of(14) == [12]) and not wait_for(lambda: len(tg.of(14)) > 1, 0.4),
      'a jump asks for the chunk it lands on alone: %s' % tg.of(14))
tg.release(12)
resp = conn.getresponse()
got = resp.read(1000)
check(got == tg.data(12)[5:1005], 'the jump gets its bytes')
check(wait_for(lambda: 13 in tg.of(14) and 14 in tg.of(14)), 'and the read-ahead follows')
conn.close()

# a start whose first chunk is already in memory (warmed): the read-ahead does not wait
wait_for(lambda: not app.store.inflight)       # the read-ahead budget is shared: the jump's requests are done first
tg.calls = []
tg.hold = set()
app.store.put(5, 11, 0, tg.data(0))
conn = get(11, 'bytes=0-')
resp = conn.getresponse()
check(resp.read(4096) == tg.data(0)[:4096] and 0 not in tg.of(11), 'a warmed file starts from memory (chunk 0 is not fetched)')
check(wait_for(lambda: set(range(1, 9)) <= set(tg.of(11))), 'and its read-ahead starts at once')
conn.close()

# TeleNova's own short reads keep their bounded read; they are not the player (no first_byte line)
n_perf = len(PERF)
tg.calls = []
conn = get(12, 'bytes=0-%d' % (2 * CHUNK - 1), agent='TeleNova-subprobe')
resp = conn.getresponse()
body = resp.read()
check(len(body) == 2 * CHUNK and tg.of(12) == [0, 1, LAST - 1, LAST],
      'a bounded helper read fetches what it asked for (and the tail): %s' % tg.of(12))
check(len(PERF) == n_perf, 'a helper read is not counted as the first byte of the film')
conn.close()

# a closed range of the player (bytes=a-b) is served whole
tg.calls = []
conn = get(13, 'bytes=%d-%d' % (CHUNK - 10, 2 * CHUNK + 9))
resp = conn.getresponse()
body = resp.read()
check(len(body) == CHUNK + 20 and body[:10] == tg.data(0)[-10:] and body[10:20] == tg.data(1)[:10] and
      body[-10:] == tg.data(2)[:10], 'a closed range across three chunks gets every byte asked for')
conn.close()
app.shutdown()

# ------------------------------------------------------------------ the service's RPC warm(chat, msg)
src = io.open(os.path.join(tn_fakekodi.ADDON, 'resources', 'lib', 'service.py'), encoding='utf-8').read()
check("if method == 'warm':" in src and 'def _warm(self, chat, msg):' in src, 'service: RPC warm exists')
try:
    from resources.lib import service as SV
except Exception as exc:
    SV = None
    print('service not importable here (%s: %s) - the RPC is checked in the source only' % (type(exc).__name__, exc))
if SV is not None:
    tg = Telegram()
    infos = []

    def file_info(chat, msg):
        infos.append((chat, msg))
        if msg == 99:
            raise IOError('gone')
        return {'size': SIZE, 'file': 'film.mkv'}
    svc = SV.Service.__new__(SV.Service)
    svc.app = stream.App(tg.fetch, file_info, lambda m, p: None, lambda m: None, 'secret')
    svc.tg = object()
    r = svc._warm('7', '8')
    check(r == {'ok': True, 'started': True, 'why': ''}, 'warm: answers at once: %s' % r)
    check(wait_for(lambda: svc.app.store.has(7, 8, 0) and svc.app.store.has(7, 8, LAST)),
          'warm: the first and the last chunks of the file end up in the stream cache')
    check(wait_for(lambda: not svc._warming), 'warm: the file is free again when done')
    n = len(tg.calls)
    r = svc._warm(7, 8)
    check(r['ok'] and wait_for(lambda: not svc._warming) and len(tg.calls) == n and infos == [(7, 8)],
          'warm twice: nothing is fetched again, the file is not looked up again')
    check(svc._warm(7, 99)['ok'] and wait_for(lambda: not svc._warming), 'warm: a file that cannot be found does not raise')
    check(svc._warm(None, 'x') == {'ok': False, 'started': False, 'why': 'bad_ref'}, 'warm: a bad reference is refused')
    svc.tg = None
    check(svc._warm(7, 8)['why'] == 'not_ready', 'warm: without Telegram it says so')

print('FAILED: %d' % len(bad) if bad else 'ALL OK (0 failed)')
sys.exit(1 if bad else 0)
