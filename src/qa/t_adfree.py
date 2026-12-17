# -*- coding: utf-8 -*-
"""Unit test for src/tools/pc_server/adfree.py (PC server ad-free YouTube / Dailymotion route). Offline by default;
--live also resolves a real YouTube video from this PC and reads its master + one segment through the relay."""
import json
import os
import sys
import threading
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'tools', 'pc_server'))
import adfree as A  # noqa: E402

fails = 0


def ok(c, m):
    global fails
    print(('ok   ' if c else 'FAIL ') + m)
    fails += 0 if c else 1


# signing / hosts
u = 'https://manifest.googlevideo.com/api/x.m3u8'
ok(A.host_ok(u) and A.host_ok('https://a.dmcdn.net/s.ts') and not A.host_ok('https://evil.com/x') and not A.host_ok('http://r1.googlevideo.com/'), 'host allow-list')
ok(A.host_ok('https://googlevideo.com.evil.com/') is False, 'suffix trick refused')
ok(A.relay_path(u).endswith('&k=' + A.sign(u)), 'relay path signed')

# playlist rewrite
pl = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,URI="https://r1.googlevideo.com/a.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv/1.m3u8\n'
rw = A.rewrite_m3u8(pl, 'https://manifest.googlevideo.com/api/m.m3u8')
ok('relay?u=https%3A%2F%2Fmanifest.googlevideo.com%2Fapi%2Fv%2F1.m3u8&k=' in rw, 'relative line -> relay')
ok('URI="relay?u=https%3A%2F%2Fr1.googlevideo.com%2Fa.m3u8&k=' in rw, 'URI attribute -> relay')

# youtube parse
try:
    A.yt_parse({'playabilityStatus': {'status': 'LOGIN_REQUIRED'}}); ok(False, 'login')
except A.Fail as e:
    ok(e.code == 'login', 'login refused')
try:
    A.yt_parse({'streamingData': {'licenseInfos': [1]}}); ok(False, 'drm')
except A.Fail as e:
    ok(e.code == 'protected', 'DRM never worked around')
r = A.yt_parse({'streamingData': {'hlsManifestUrl': u}, 'videoDetails': {'title': 'T', 'lengthSeconds': '9'}})
ok(r['direct'] == u and r['mime'] == 'application/vnd.apple.mpegurl' and r['duration'] == 9, 'hls picked')
r = A.yt_parse({'streamingData': {'formats': [{'itag': 18, 'url': 'https://r2.googlevideo.com/v'}]}})
ok(r['mime'] == 'video/mp4', 'progressive mp4 when no hls')
try:
    A.yt_parse({'streamingData': {}}); ok(False, 'no stream')
except A.Fail as e:
    ok(e.code == 'no_stream' and e.status == 404, 'no stream -> 404')

# dailymotion parse
try:
    A.dm_parse({'error': {'code': 'DM007'}}); ok(False, 'geo')
except A.Fail as e:
    ok(e.code == 'geo', 'dm geo')
r = A.dm_parse({'title': 'x', 'qualities': {'auto': [{'url': 'https://cdndirector.dailymotion.com/m.m3u8'}]}})
ok(r['direct'].startswith('https://cdndirector') and r['via'] == 'dm-meta', 'dm master')


class FakeHttp:
    def post(self, *a, **k):
        class R:
            def json(self):
                return {'streamingData': {'hlsManifestUrl': u}}
        return R()


A._cache.clear()
r = A.resolve('yt', 'abcdefghijk', FakeHttp())
ok(r['url'].startswith('adfree/relay?u=') and r['via'] == 'innertube', 'resolve -> relay url')
# 11.8.0: an ended cache entry is dropped when a new one is stored
A._cache['yt:old00000000'] = (0, {'x': 1})
A.resolve('yt', 'abcdefghij2', FakeHttp())
ok('yt:old00000000' not in A._cache and 'yt:abcdefghij2' in A._cache, 'resolve cache drops ended entries')


# 11.8.0: the Dailymotion master retry closes the refused first answer (stream=True keeps its connection otherwise)
class FakeResp:
    def __init__(self, code):
        self.status_code, self.closed, self.headers, self.url = code, False, {'Content-Type': 'video/mp2t'}, ''

    def close(self):
        self.closed = True

    def iter_content(self, n):
        return [b'x']


class FakeReq:
    def __init__(self):
        self.sent = []

    def send_response(self, c):
        self.code = c

    def send_header(self, k, v):
        pass

    def end_headers(self):
        pass

    def _cors(self):
        pass

    @property
    def wfile(self):
        return self

    def write(self, d):
        self.sent.append(d)


_got = [FakeResp(503), FakeResp(200)]
_real_get = A.requests.get
_queue = list(_got)
A.requests.get = lambda *a, **k: _queue.pop(0)
fr = FakeReq()
fr.headers = {}
_mu = 'https://cdndirector.dailymotion.com/cdn/manifest/video/x.ts'
A._relay(fr, {'u': [_mu], 'k': [A.sign(_mu)]})
A.requests.get = _real_get
ok(_got[0].closed and fr.code == 200, 'relay retry closes the refused first answer')


# HTTP: relay refuses an unsigned URL
class H(BaseHTTPRequestHandler):
    def _guard(self):
        return True

    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')

    def _send(self, code, body):
        d = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Length', str(len(d)))
        self._cors()
        self.end_headers()
        self.wfile.write(d)

    def log_message(self, *a):
        pass

    def do_GET(self):
        A.handle(self)


srv = ThreadingHTTPServer(('127.0.0.1', 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = 'http://127.0.0.1:%d/' % srv.server_address[1]
try:
    urllib.request.urlopen(base + 'adfree/relay?u=' + urllib.request.quote('https://evil.com/', safe='') + '&k=00')
    ok(False, 'open proxy refused')
except urllib.error.HTTPError as e:
    ok(e.code == 403, 'unsigned / foreign URL refused (403)')

if '--live' in sys.argv:
    A._cache.clear()
    j = json.loads(urllib.request.urlopen(base + 'adfree/yt/dQw4w9WgXcQ', timeout=30).read())
    ok(j.get('url', '').startswith('adfree/relay'), 'live: youtube resolved via ' + str(j.get('via')))
    m = urllib.request.urlopen(base + j['url'], timeout=30).read().decode()
    ok(m.startswith('#EXTM3U') and 'relay?u=' in m, 'live: master rewritten')
    v = [x for x in m.splitlines() if x and not x.startswith('#')][0]
    p = urllib.request.urlopen(base + 'adfree/' + v, timeout=30).read().decode()
    s = [x for x in p.splitlines() if x and not x.startswith('#')][0]
    seg = urllib.request.urlopen(base + 'adfree/' + s, timeout=30).read()
    ok(len(seg) > 1000, 'live: segment bytes through relay (%d)' % len(seg))
srv.shutdown()
print('FAILED %d' % fails if fails else 'ALL OK')
sys.exit(1 if fails else 0)
